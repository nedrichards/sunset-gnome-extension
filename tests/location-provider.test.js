import GLib from 'gi://GLib';

import {LocationProvider} from '../shell/location-provider.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

async function rejects(promise, pattern) {
    try {
        await promise;
    } catch (error) {
        assert(pattern.test(error.message), `Unexpected error: ${error.message}`);
        return;
    }
    throw new Error(`Expected failure matching ${pattern}`);
}

const PORTAL = 'org.freedesktop.portal.Desktop';
const DESKTOP = '/org/freedesktop/portal/desktop';
const LOCATION = 'org.freedesktop.portal.Location';

// A fake private connection lets us delay each method reply independently of
// signals, including delivering callbacks already queued during cancellation.
class Portal {
    constructor(id = 1) {
        this._id = id;
        this._signals = new Map();
        this._next = 1;
        this.closed = 0;
        this.created = new Promise(resolve => {
            this._created = resolve;
        });
        this.started = new Promise(resolve => {
            this._started = resolve;
        });
    }

    get_unique_name() {
        return `:1.${this._id}`;
    }

    call(bus, path, iface, method, params, type, _flags, timeout, cancellable, reply) {
        assert(bus === PORTAL && path === DESKTOP && iface === LOCATION, 'Wrong portal');
        assert(type.dup_string() === '(o)' && timeout > 0, 'Expected bounded handle call');
        assert(!cancellable.is_cancelled() && !this.closed, 'Call after cleanup');
        const sender = `1_${this._id}`;
        if (method === 'CreateSession') {
            const [options] = params.recursiveUnpack();
            assert(options.accuracy === 2, 'Expected city accuracy');
            this.session = `${DESKTOP}/session/${sender}/${options.session_handle_token}`;
            this._created((handle = this.session) => reply(this, handle));
        } else {
            const [session, parent, options] = params.recursiveUnpack();
            assert(method === 'Start' && session === this.session && parent === '', 'Invalid Start');
            this.request = `${DESKTOP}/request/${sender}/${options.handle_token}`;
            this._started((handle = this.request) => reply(this, handle));
        }
    }

    call_finish(result) {
        if (result instanceof Error)
            throw result;
        return new GLib.Variant('(o)', [result]);
    }

    signal_subscribe(bus, iface, signal, path, _arg, _flags, callback) {
        assert(bus === PORTAL, 'Unfiltered signal sender');
        const id = this._next++;
        this._signals.set(id, {iface, signal, path, callback});
        return id;
    }

    signal_unsubscribe(id) {
        assert(this._signals.delete(id), 'Unsubscribed twice');
    }

    close(cancellable, callback) {
        assert(!cancellable, 'Cleanup must run after cancellation');
        this.closed++;
        callback(this);
    }

    close_finish() {}

    checkClosed() {
        assert(this.closed === 1 && this._signals.size === 0, 'Leaked connection or signals');
    }

    callback(iface, signal, path) {
        const match = [...this._signals.values()].find(item =>
            item.iface === iface && item.signal === signal && item.path === path);
        assert(match, `Missing subscription to ${signal} at ${path}`);
        return params => match.callback(this, PORTAL, path, iface, signal, params);
    }

    response(code) {
        this.callback('org.freedesktop.portal.Request', 'Response', this.request)(
            new GLib.Variant('(ua{sv})', [code, {}]));
    }

    update(latitude = 51, session = this.session, timestamp = null) {
        const location = {
            Latitude: new GLib.Variant('d', latitude),
            Longitude: new GLib.Variant('d', -1),
        };
        if (timestamp)
            location.Timestamp = new GLib.Variant('(tt)', timestamp);
        this.callback(LOCATION, 'LocationUpdated', DESKTOP)(
            new GLib.Variant('(oa{sv})', [session, location]));
    }

    async start() {
        (await this.created)();
        return this.started;
    }
}

function providerFor(...portals) {
    return new LocationProvider(print, {connect: () => portals.shift()});
}

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    const reply = await portal.start();
    portal.update(23, '/other');
    portal.update(51, portal.session, [1700000000, 123456]);
    portal.response(0);
    reply();
    const fix = await result;
    assert(fix.latitude === 51 && fix.longitude === -1 && fix.source === 'portal', 'Wrong fix');
    assert(fix.timestamp === 1700000000, 'Expected the fix time in Unix seconds');
    portal.checkClosed();
}

async function checkUnknownTime(timestamp) {
    const portal = new Portal();
    const result = providerFor(portal).request();
    (await portal.start())();
    portal.response(0);
    portal.update(51, portal.session, timestamp);
    assert((await result).timestamp === 0, 'Unknown fix time treated as fresh');
    portal.checkClosed();
}

await checkUnknownTime(null);
await checkUnknownTime([Math.floor(Date.now() / 1000) + 3600, 0]);
await checkUnknownTime([1700000000, 1000000]);

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    (await portal.start())();
    portal.update();
    portal.response(1);
    await rejects(result, /denied/);
    portal.checkClosed();
}

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    (await portal.start())();
    portal.response(0);
    portal.update(NaN);
    await rejects(result, /invalid coordinates/);
    portal.checkClosed();
}

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    const reply = await portal.start();
    portal.response(0);
    portal.update();
    reply('/unexpected');
    await rejects(result, /request handle/);
    portal.checkClosed();
}

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    (await portal.created)(new Error('Portal unavailable'));
    await rejects(result, /unavailable/);
    portal.checkClosed();
}

{
    const portal = new Portal();
    const result = providerFor(portal).request();
    (await portal.start())();
    portal.callback('org.freedesktop.portal.Session', 'Closed', portal.session)(
        new GLib.Variant('(a{sv})', [{}]));
    await rejects(result, /session closed/);
    portal.checkClosed();
}

{
    const first = new Portal();
    const second = new Portal(2);
    const provider = providerFor(first, second);
    const stale = provider.request();
    const lateReply = await first.start();
    const lateSignal = first.callback(LOCATION, 'LocationUpdated', DESKTOP);
    const result = provider.request();
    await rejects(stale, /cancelled/);
    first.checkClosed();
    (await second.start())();
    lateReply();
    lateSignal(new GLib.Variant('(oa{sv})', [first.session, {}]));
    second.response(0);
    second.update(30);
    assert((await result).latitude === 30, 'Stale request affected fresh result');
    second.checkClosed();
    first.checkClosed();
}

{
    const portal = new Portal();
    const provider = providerFor(portal);
    const result = provider.request();
    provider.destroy();
    await rejects(result, /cancelled/);
    portal.checkClosed();
}

{
    const portal = new Portal();
    const provider = providerFor(portal);
    const result = provider.request();
    const reply = await portal.created;
    provider.destroy();
    provider.destroy();
    reply();
    await rejects(result, /cancelled/);
    assert(!portal.request, 'Started a cancelled session');
    portal.checkClosed();
}

{
    const portal = new Portal();
    const provider = new LocationProvider(print, {connect: () => portal, timeoutMs: 10});
    const result = provider.request();
    const reply = await portal.created;
    await rejects(result, /timed out/);
    reply();
    portal.checkClosed();
}

print('location provider tests passed');
