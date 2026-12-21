import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {isValidCoordinate} from '../lib/solar.js';
import {removeSource} from './timers.js';

const PORTAL = 'org.freedesktop.portal.Desktop';
const DESKTOP = '/org/freedesktop/portal/desktop';
const LOCATION = 'org.freedesktop.portal.Location';
const CITY = 2; // Portal accuracy levels differ from GeoClue's.
const TIMEOUT_MS = 10000;

function fixTime(timestamp) {
    if (!Array.isArray(timestamp) || timestamp.length !== 2)
        return 0;

    const [seconds, microseconds] = timestamp;
    if (!Number.isSafeInteger(seconds) || seconds <= 0 ||
        !Number.isInteger(microseconds) || microseconds < 0 || microseconds >= 1000000)
        return 0;

    return seconds <= Math.floor(Date.now() / 1000) ? seconds : 0;
}

// The portal identifies the caller. A private connection gives each request
// its own sender. Disconnecting closes all of that sender's requests and
// sessions, even if cancellation raced the reply to CreateSession or Start.
function openConnection(cancellable) {
    return new Promise((resolve, reject) => {
        const address = GLib.getenv('DBUS_SESSION_BUS_ADDRESS');
        if (!address)
            throw new Error('Session bus unavailable');

        Gio.DBusConnection.new_for_address(address,
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT |
            Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            null, cancellable, (_source, result) => {
                try {
                    resolve(Gio.DBusConnection.new_for_address_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

function call(connection, method, parameters, cancellable) {
    return new Promise((resolve, reject) => {
        connection.call(PORTAL, DESKTOP, LOCATION, method, parameters,
            new GLib.VariantType('(o)'), Gio.DBusCallFlags.NONE, TIMEOUT_MS,
            cancellable, (source, result) => {
                try {
                    const [path] = source.call_finish(result).deepUnpack();
                    resolve(path);
                } catch (error) {
                    reject(error);
                }
            });
    });
}

function closeConnection(connection, debug) {
    connection.close(null, (source, result) => {
        try {
            source.close_finish(result);
        } catch (error) {
            debug(`Location connection close failed: ${error.message}`);
        }
    });
}

class LocationRequest {
    constructor(debug) {
        this._debug = debug;
        this._cancellable = new Gio.Cancellable();
        this._subscriptions = [];
        this._connection = null;
        this._started = false;
        this._authorized = false;
        this._fix = null;
    }

    run(connect, timeoutMs) {
        return new Promise((resolve, reject) => {
            this._resolve = resolve;
            this._reject = reject;
            this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
                this._timeout = 0;
                this.cancel(new Error('Location portal timed out'));
                return GLib.SOURCE_REMOVE;
            });
            GLib.Source.set_name_by_id(this._timeout, '[sunset-appearance] location timeout');
            this._start(connect).catch(error => this.cancel(error));
        });
    }

    async _start(connect) {
        const connection = await connect(this._cancellable);
        if (this._cancellable.is_cancelled()) {
            closeConnection(connection, this._debug);
            return;
        }

        this._connection = connection;
        const token = `sunset_${GLib.uuid_string_random().replaceAll('-', '')}`;
        const sender = connection.get_unique_name().slice(1).replaceAll('.', '_');
        const session = `${DESKTOP}/session/${sender}/${token}`;
        const request = `${DESKTOP}/request/${sender}/${token}`;

        this._subscribe('org.freedesktop.portal.Session', 'Closed', session, () => {
            this.cancel(new Error('Location session closed'));
        });
        const handle = await call(connection, 'CreateSession', new GLib.Variant('(a{sv})', [{
            session_handle_token: new GLib.Variant('s', token),
            accuracy: new GLib.Variant('u', CITY),
        }]), this._cancellable);
        if (this._cancellable.is_cancelled())
            return;
        if (handle !== session)
            throw new Error('Unexpected location session handle');

        // Either signal can arrive before the Start reply. Require all three.
        this._subscribe('org.freedesktop.portal.Request', 'Response', request, ([response]) => {
            if (response !== 0) {
                this.cancel(new Error('Location request denied or failed'));
                return;
            }
            this._authorized = true;
            this._maybeResolve();
        });
        this._subscribe(LOCATION, 'LocationUpdated', DESKTOP, ([path, location]) => {
            if (path !== session || this._fix)
                return;

            const {Latitude: latitude, Longitude: longitude} = location;
            if (!isValidCoordinate(latitude, longitude)) {
                this.cancel(new Error('Location portal returned invalid coordinates'));
                return;
            }

            this._fix = {
                latitude,
                longitude,
                timestamp: fixTime(location.Timestamp),
                source: 'portal',
            };
            this._maybeResolve();
        });

        const path = await call(connection, 'Start', new GLib.Variant('(osa{sv})', [
            session, '', {handle_token: new GLib.Variant('s', token)},
        ]), this._cancellable);
        if (path !== request)
            throw new Error('Unexpected location request handle');
        this._started = true;
        this._maybeResolve();
    }

    _subscribe(iface, signal, path, callback) {
        const id = this._connection.signal_subscribe(PORTAL, iface, signal, path,
            null, Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) => {
                if (this._cancellable.is_cancelled())
                    return;
                try {
                    callback(params.recursiveUnpack());
                } catch (error) {
                    this.cancel(error);
                }
            });
        this._subscriptions.push(id);
    }

    _maybeResolve() {
        if (this._started && this._authorized && this._fix && !this._cancellable.is_cancelled()) {
            this._cleanup();
            this._resolve(this._fix);
        }
    }

    cancel(error = new Error('Location request cancelled')) {
        if (this._cancellable.is_cancelled())
            return;

        this._cleanup();
        this._reject(error);
    }

    _cleanup() {
        this._timeout = removeSource(this._timeout);
        this._cancellable.cancel();
        if (this._connection) {
            for (const id of this._subscriptions)
                this._connection.signal_unsubscribe(id);
            closeConnection(this._connection, this._debug);
            this._connection = null;
        }
    }
}

export class LocationProvider {
    constructor(debug, {connect = openConnection, timeoutMs = TIMEOUT_MS} = {}) {
        this._debug = debug;
        this._connect = connect;
        this._timeoutMs = timeoutMs;
        this._activeRequest = null;
    }

    request() {
        this._activeRequest?.cancel();

        const request = new LocationRequest(this._debug);
        this._activeRequest = request;

        return request.run(this._connect, this._timeoutMs).finally(() => {
            if (this._activeRequest === request)
                this._activeRequest = null;
        });
    }

    destroy() {
        this._activeRequest?.cancel();
        this._activeRequest = null;
    }
}
