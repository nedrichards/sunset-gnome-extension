import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {SunsetAppearanceController} from '../shell/controller.js';
import {saveLocation} from '../lib/location.js';

if (GLib.getenv('GSETTINGS_BACKEND') !== 'memory')
    throw new Error('Controller tests require the memory GSettings backend');

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

const settings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.sunset-appearance'});
const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const scheme = () => desktop.get_string('color-scheme');
const override = () => settings.get_string('temporary-override');
const choose = value => settings.set_string('temporary-override', value);
const automate = enabled => settings.set_boolean('automatic-switching', enabled);
const timers = new Map();
const requests = [];
let animations = 0;
let resume = null;
let nextId = 0;
let time = '2026-12-21T20:00Z';
const now = () => new Date(time);
const options = {
    now, desktop, nightLight: null, privacy: null,
    animate() {
        animations++;
    },
    schedule(name, delay, callback) {
        check(delay > 0, 'Timers must be in the future');
        timers.set(++nextId, {name, callback});
        return nextId;
    },
    remove(id) {
        if (id)
            check(timers.delete(id), 'Attempted double removal');
        return 0;
    },
    loginManager: () => ({
        connect(signal, handler) {
            check(signal === 'prepare-for-sleep' && !resume, 'Duplicate sleep subscription');
            resume = () => handler(null, false);
            return 1;
        },
        disconnect() {
            resume = null;
        },
    }),
    provider: () => ({
        request() {
            return new Promise(resolve => {
                requests.push({resolve, provider: this});
            });
        },
        destroy() {
            this.cancelled = true;
        },
    }),
};

function fire(name) {
    const [id, timer] = [...timers].find(([, t]) => t.name === name);
    timers.delete(id);
    timer.callback();
}

function start(extra = {}) {
    return new SunsetAppearanceController(settings, {...options, ...extra});
}

function cycle(controller) {
    const previous = controller.destroy({temporary: true});
    check(!resume && timers.size === 0, 'Temporary stop must release every resource');
    return start(previous);
}

function cache(latitude, longitude) {
    saveLocation(settings, {latitude, longitude, source: 'portal', timestamp: now().getTime() / 1000});
}

automate(false);
let app = start();
check(!resume && !requests.length && !timers.size, 'Off at startup must be idle');
cache(51.5, -0.12);
automate(true);
check(scheme() === 'prefer-dark' && animations === 1, 'Apply at night');
check(requests.length === 1 && timers.size === 2, 'Initial refresh and schedule');
for (let i = 0; i < 10; i++)
    app = cycle(app);
check(animations === 1 && requests.length === 1, 'Locks must not churn appearance or location');
check(requests[0].provider.cancelled, 'Pending request cancelled on lock');
requests[0].resolve({latitude: 0, longitude: 120, source: 'portal', timestamp: 1});
await Promise.resolve();
check(settings.get_double('cached-latitude') === 51.5, 'Late fix must be ignored');
app.destroy();
check(scheme() === 'default', 'Explicit disable restores original baseline after lock');

app = start();
desktop.set_string('color-scheme', 'prefer-light');
desktop.set_string('color-scheme', 'prefer-dark');
check(override() === 'dark', 'Switching back to the last automatic scheme must be observed');
desktop.set_string('color-scheme', 'prefer-light');
app = cycle(app);
check(scheme() === 'prefer-light' && override() === 'light', 'Manual preference survives unlock');
app.destroy();
check(scheme() === 'prefer-light', 'Disable preserves manual preference');
app = start();
choose('dark');
time = '2026-12-22T12:00Z';
resume();
check(override() === 'none' && scheme() === 'default', 'Resume must catch missed dawn');
choose('dark');
time = '2026-12-23T12:00Z';
app = cycle(app);
check(override() === 'none' && scheme() === 'default', 'Unlock must catch multiple crossings');
check(requests.length === 2, 'Refresh once when overdue');
automate(false);
check(!resume && !timers.size && requests[1].provider.cancelled, 'Switching off releases resources');
desktop.set_string('color-scheme', 'prefer-dark');
app.destroy();
check(scheme() === 'prefer-dark', 'No restoration from an inactive controller');

time = '2026-06-21T20:00Z';
cache(80, 0);
automate(true);
app = start();
choose('dark');
const until = settings.get_int64('override-until');
check(until > now().getTime() + 86400000, 'Polar expiry needs an actual crossing');
time = '2026-06-22T00:00Z';
fire('next transition');
check(override() === 'dark' && scheme() === 'prefer-dark', 'Polar midnight is only a recheck');
time = new Date(until).toISOString();
resume();
check(override() === 'none', 'Override ends at the first actual polar crossing');
app.destroy();

settings.reset('cached-location-source');
settings.reset('cached-location-timestamp');
app = start();
choose('light');
check(override() === 'none' && timers.size === 1, 'No indefinite overrides without a location');
app.destroy();

cache(51.5, 0);
time = '2026-12-21T20:00Z';
desktop.set_string('color-scheme', 'default');
let attempts = 0;
const failing = {
    connect: () => 1,
    disconnect() {},
    get_string: scheme,
    is_writable: () => true,
    set_string() {
        attempts++;
        return false;
    },
};
app = start({desktop: failing});
check(app.destroy().lastApplied === null && attempts === 1, 'Failed write must not be recorded');
app = start({desktop: {...failing, is_writable: () => false}});
app.destroy();
check(attempts === 1 && !timers.size && !resume, 'Locked keys and cleanup');
// React to Night Light without a portal request when location is disabled.
settings.reset('cached-location-source');
settings.reset('cached-location-timestamp');
settings.reset('last-location-request');
const privacy = new Gio.Settings({schema_id: 'org.gnome.system.location'});
privacy.set_boolean('enabled', false);
const nightLight = {
    connect(_signal, callback) {
        this.changed = callback;
        return 1;
    },
    disconnect() {
        this.changed = null;
    },
    coordinates: [91, 181],
    get_value() {
        return new GLib.Variant('(dd)', this.coordinates);
    },
};
const before = requests.length;
app = start({privacy, nightLight});
nightLight.coordinates = [51, 1];
nightLight.changed();
check(scheme() === 'prefer-dark' && requests.length === before, 'Respect location services');
check(settings.get_int64('cached-location-timestamp') === 0, 'Never stamp Night Light');
privacy.set_boolean('enabled', true);
check(requests.length === before + 1, 'A newly enabled location service can supply a fix');
requests.at(-1).resolve({latitude: 52, longitude: 2, timestamp: now().getTime() / 1000, source: 'portal'});
await Promise.resolve();
nightLight.changed();
check(settings.get_double('cached-latitude') === 52, 'Fresh portal fix takes priority');
time = '2026-12-22T20:00Z';
fire('daily resync');
check(requests.length === before + 2, 'Daily refresh after a full day');
privacy.set_boolean('enabled', false);
check(requests.at(-1).provider.cancelled, 'Privacy change cancels pending request');
app.destroy();
check(!nightLight.changed && !resume && !timers.size, 'Release listeners');
print('Controller lifecycle tests passed');

function selectPlace(enabled, latitude = 35.68, longitude = 139.69) {
    settings.set_value('manual-location', new GLib.Variant('(bsdd)', [enabled, 'Tokyo', latitude, longitude]));
}
time = '2026-12-24T01:00Z';
cache(51.5, 0);
settings.reset('last-location-request');
privacy.set_boolean('enabled', true);
nightLight.coordinates = [51.5, 0];
app = start({privacy, nightLight});
const pending = requests.at(-1);
const requestCount = requests.length;
check(scheme() === 'prefer-dark', 'Night in London');
choose('dark');
const londonExpiry = settings.get_int64('override-until');
selectPlace(true);
check(pending.provider.cancelled && !nightLight.changed, 'Choosing a city stops automatic location');
check(settings.get_int64('override-until') > londonExpiry, 'Temporary choice now ends at Tokyo dusk');
check(override() === 'dark', 'Keep an active choice across a location change');
choose('none');
check(scheme() === 'default', 'Day in Tokyo');
pending.resolve({latitude: 50, longitude: 1, timestamp: now().getTime() / 1000, source: 'portal'});
await Promise.resolve();
check(settings.get_double('cached-latitude') === 51.5, 'A late fix must not replace the automatic cache');
time = '2026-12-25T01:00Z';
resume();
app = cycle(app);
check(timers.size === 1 && requests.length === requestCount, 'Manual location needs only solar transitions');
check(scheme() === 'default', 'Manual location survives sleep and unlock');
selectPlace(false);
check(requests.length === requestCount + 1 && scheme() === 'prefer-dark', 'Restore automatic cache and refresh');
selectPlace(true, 95, 0);
check(!timers.size && requests.at(-1).provider.cancelled, 'Invalid fixed location must not enable tracking');
automate(false);
selectPlace(true);
check(!timers.size && scheme() === 'prefer-dark', 'Choosing a place while paused has no side effects');
automate(true);
check(scheme() === 'default' && timers.size === 1, 'Resume at the selected location');
app.destroy();
check(!timers.size && !resume, 'Release manual schedule');
print('Manual location tests passed');
