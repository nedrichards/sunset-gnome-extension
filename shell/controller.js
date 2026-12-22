import Gio from 'gi://Gio';

import {
    SCHEME_DARK, SCHEME_DEFAULT, classifySolarState, nextSolarTransition,
} from '../lib/solar.js';
import {
    nightLightLocation, readLocation, readManualLocation, saveLocation, secondsUntilRefresh, REFRESH_SECONDS,
} from '../lib/location.js';
import {
    schemeForTemporaryOverride, shouldRestoreOnDisable,
} from '../lib/appearance-policy.js';
import {LocationProvider} from './location-provider.js';
import {addTimeoutSeconds, removeSource} from './timers.js';

const SCHEME = 'color-scheme';
const NIGHT_LIGHT = 'night-light-last-coordinates';

function optionalSettings(schemaId, key) {
    const schema = Gio.SettingsSchemaSource.get_default().lookup(schemaId, true);
    return schema?.has_key(key) ? new Gio.Settings({settings_schema: schema}) : null;
}

export class SunsetAppearanceController {
    constructor(settings, {
        loginManager, animate, baseline, lastApplied,
        desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}),
        nightLight = optionalSettings('org.gnome.settings-daemon.plugins.color', NIGHT_LIGHT),
        privacy = optionalSettings('org.gnome.system.location', 'enabled'),
        provider = () => new LocationProvider(message => this._debug(message)),
        now = () => new Date(),
        schedule = addTimeoutSeconds, remove = removeSource,
    }) {
        this._settings = settings;
        this._desktop = desktop;
        this._nightLight = nightLight;
        this._privacy = privacy;
        this._loginManager = loginManager;
        this._createProvider = provider;
        this._animate = animate;
        this._now = now;
        this._schedule = schedule;
        this._remove = remove;
        this._baseline = baseline ?? desktop.get_string(SCHEME);
        this._lastApplied = lastApplied ?? null;
        this._transitionId = 0;
        this._refreshId = 0;
        this._signals = [];
        this._override = settings.get_string('temporary-override');
        this._autoId = settings.connect('changed::automatic-switching', () => this._syncAutomation());
        this._syncAutomation();
    }

    destroy({temporary = false} = {}) {
        this._settings.disconnect(this._autoId);
        this._stop();
        if (!temporary && shouldRestoreOnDisable({
            manualOverride: this._override !== 'none',
            lastAppliedScheme: this._lastApplied,
            baselineScheme: this._baseline,
            currentScheme: this._desktop.get_string(SCHEME),
        }))
            this._writeScheme(this._baseline);

        return {baseline: this._baseline, lastApplied: this._lastApplied};
    }

    _listen(object, signal, callback) {
        if (object)
            this._signals.push([object, object.connect(signal, callback)]);
    }

    _stop() {
        this._transitionId = this._remove(this._transitionId);
        this._refreshId = this._remove(this._refreshId);
        for (const [object, id] of this._signals)
            object.disconnect(id);
        this._signals = [];
        this._cancelLocation();
    }

    _syncAutomation(locationChanged = false) {
        this._stop();
        if (!this._settings.get_boolean('automatic-switching')) {
            this._setOverride('none', 0);
            this._lastApplied = null;
            this._baseline = null;
            return;
        }

        this._baseline ??= this._desktop.get_string(SCHEME);
        const manual = readManualLocation(this._settings);
        this._location = manual.enabled ? manual.place : readLocation(this._settings);
        this._listen(this._settings, 'changed::manual-location', () => this._syncAutomation(true));
        this._override = this._settings.get_string('temporary-override');
        this._until = Number(this._settings.get_int64('override-until'));
        this._listen(this._settings, 'changed::temporary-override', () => {
            const choice = this._settings.get_string('temporary-override');
            if (choice !== this._override)
                this._chooseOverride(choice);
        });
        this._listen(this._desktop, 'changed::color-scheme', () => {
            const scheme = this._desktop.get_string(SCHEME);
            if (this._writing || scheme === this._observed)
                return;

            this._observed = scheme;
            this._lastApplied = null;
            if (this._location)
                this._chooseOverride(scheme === SCHEME_DARK ? 'dark' : 'light');
            else
                this._baseline = scheme;
        });
        this._observed = this._desktop.get_string(SCHEME);
        const resume = manual.enabled ? () => this._recompute() : () => this._resync();
        this._listen(this._loginManager(), 'prepare-for-sleep', (_manager, asleep) => {
            if (!asleep)
                resume();
        });
        // A deliberate move changes the next crossing, including the end
        // of an active override. Never revive an already expired choice.
        if (locationChanged && this._until > this._now().getTime())
            this._updateOverride(this._override);
        if (manual.enabled) {
            this._recompute();
            return;
        }
        this._listen(this._nightLight, `changed::${NIGHT_LIGHT}`, () => {
            if (this._useNightLight(true))
                this._recompute();
        });
        this._listen(this._privacy, 'changed::enabled', () => {
            this._cancelLocation();
            this._resync();
        });
        this._resync();
    }

    _seconds() {
        return Math.floor(this._now().getTime() / 1000);
    }

    _resync() {
        this._refreshId = this._remove(this._refreshId);
        const now = this._seconds();
        const lastAttempt = Number(this._settings.get_int64('last-location-request'));
        const wait = secondsUntilRefresh(lastAttempt, now);
        const allowed = !this._privacy || this._privacy.get_boolean('enabled');
        this._useNightLight(false);
        this._recompute();

        if (allowed && !wait && !this._provider) {
            this._settings.set_int64('last-location-request', now);
            this._refreshLocation();
        }
        this._refreshId = this._schedule('daily resync', allowed && wait ? wait : REFRESH_SECONDS, () => {
            this._refreshId = 0;
            this._resync();
        });
    }

    _useNightLight(changed) {
        const coordinates = this._nightLight?.get_value(NIGHT_LIGHT).deep_unpack();
        const fallback = nightLightLocation(coordinates, this._location, this._seconds(), changed);
        if (!fallback)
            return false;

        this._location = fallback;
        saveLocation(this._settings, fallback);
        return true;
    }

    _cancelLocation() {
        const provider = this._provider;
        this._provider = null;
        provider?.destroy();
    }

    async _refreshLocation() {
        const provider = this._createProvider();
        this._provider = provider;
        try {
            const location = await provider.request();
            if (this._provider !== provider)
                return;

            this._location = location;
            saveLocation(this._settings, location);
            this._recompute();
        } catch (error) {
            if (this._provider === provider)
                this._debug(`Location unavailable: ${error.message}`);
        } finally {
            if (this._provider === provider)
                this._cancelLocation();
        }
    }

    _setOverride(choice, until) {
        this._override = choice;
        this._until = until;
        if (Number(this._settings.get_int64('override-until')) !== until)
            this._settings.set_int64('override-until', until);
        if (this._settings.get_string('temporary-override') !== choice)
            this._settings.set_string('temporary-override', choice);
    }

    _updateOverride(choice) {
        let until = 0;
        if (choice !== 'none' && this._location) {
            const {latitude, longitude} = this._location;
            until = nextSolarTransition(this._now(), latitude, longitude)?.getTime() ?? 0;
        }
        this._setOverride(until ? choice : 'none', until);
    }

    _chooseOverride(choice) {
        this._updateOverride(choice);
        this._recompute();
    }

    _recompute() {
        this._transitionId = this._remove(this._transitionId);
        const now = this._now();
        if (!this._location || this._until <= now.getTime() || this._override === 'none')
            this._setOverride('none', 0);
        if (!this._location)
            return;

        const {latitude, longitude} = this._location;
        const state = classifySolarState(now, latitude, longitude);
        const override = schemeForTemporaryOverride(this._override, SCHEME_DEFAULT, SCHEME_DARK);
        const scheme = override ?? state.scheme;
        const current = this._desktop.get_string(SCHEME);
        if (current !== scheme && !(override === SCHEME_DEFAULT && current === 'prefer-light'))
            this._writeScheme(scheme);

        // A polar midnight recheck is not the end of an override. Resume
        // and unlock also pass through here, even if the timer never ran.
        const deadline = Math.min(state.nextCheck.getTime(), this._until || Infinity);
        this._transitionId = this._schedule('next transition', (deadline - now.getTime()) / 1000, () => {
            this._transitionId = 0;
            this._recompute();
        });
    }

    _writeScheme(scheme) {
        if (!this._desktop.is_writable(SCHEME))
            return;
        this._writing = true;
        try {
            this._animate();
            if (this._desktop.set_string(SCHEME, scheme)) {
                this._observed = scheme;
                this._lastApplied = scheme;
                this._debug(`Set appearance to ${scheme}`);
            }
        } finally {
            this._writing = false;
        }
    }

    _debug(message) {
        if (this._settings.get_boolean('debug-logging'))
            console.debug(`[sunset-appearance] ${message}`);
    }
}
