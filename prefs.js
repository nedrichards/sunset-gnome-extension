import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {readLocation} from './lib/location.js';
import {addTimeoutSeconds, removeSource} from './shell/timers.js';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    classifySolarState,
    describeLocationAge,
    SCHEME_DARK,
} from './lib/solar.js';

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const COLOR_SCHEME_KEY = 'color-scheme';
const timeFormat = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
});

function formatScheme(scheme) {
    return scheme === SCHEME_DARK ? 'Dark' : 'Light or system default';
}

function statusLabel() {
    return new Gtk.Label({
        halign: Gtk.Align.END,
        valign: Gtk.Align.CENTER,
        xalign: 1,
        wrap: true,
        max_width_chars: 24,
    });
}

export default class SunsetAppearancePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const interfaceSettings = new Gio.Settings({schema_id: INTERFACE_SCHEMA});

        const statusPage = new Adw.PreferencesPage({
            title: 'Status',
            icon_name: 'dialog-information-symbolic',
        });
        window.add(statusPage);

        const scheduleGroup = new Adw.PreferencesGroup({
            title: 'Schedule',
        });
        statusPage.add(scheduleGroup);

        const currentAppearanceRow = new Adw.ActionRow({
            title: 'Current appearance',
        });
        const currentAppearanceLabel = statusLabel();
        currentAppearanceRow.add_suffix(currentAppearanceLabel);
        scheduleGroup.add(currentAppearanceRow);

        const currentPeriodRow = new Adw.ActionRow({
            title: 'Current solar period',
        });
        const currentPeriodLabel = statusLabel();
        currentPeriodRow.add_suffix(currentPeriodLabel);
        scheduleGroup.add(currentPeriodRow);

        const nextSwitchRow = new Adw.ActionRow({
            title: 'Next switch',
        });
        const nextSwitchLabel = statusLabel();
        nextSwitchRow.add_suffix(nextSwitchLabel);
        scheduleGroup.add(nextSwitchRow);

        const overrideRow = new Adw.ActionRow({
            title: 'Temporary override',
        });
        const overrideLabel = statusLabel();
        overrideRow.add_suffix(overrideLabel);
        scheduleGroup.add(overrideRow);

        const statusLocationGroup = new Adw.PreferencesGroup({
            title: 'Location',
        });
        statusPage.add(statusLocationGroup);

        const statusCoordinatesRow = new Adw.ActionRow({
            title: 'Cached coordinates',
        });
        const statusCoordinatesLabel = statusLabel();
        statusCoordinatesRow.add_suffix(statusCoordinatesLabel);
        statusLocationGroup.add(statusCoordinatesRow);

        const locationAgeRow = new Adw.ActionRow({
            title: 'Location age',
        });
        const locationAgeLabel = statusLabel();
        locationAgeRow.add_suffix(locationAgeLabel);
        statusLocationGroup.add(locationAgeRow);

        const page = new Adw.PreferencesPage({
            title: 'Settings',
            icon_name: 'emblem-system-symbolic',
        });
        window.add(page);

        const automationGroup = new Adw.PreferencesGroup({
            title: 'Automation',
        });
        page.add(automationGroup);

        const automaticRow = new Adw.SwitchRow({
            title: 'Automatic switching',
        });
        settings.bind('automatic-switching', automaticRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        automationGroup.add(automaticRow);

        const overrideModel = new Gtk.StringList();
        // Keep the selected value short: ComboRow gives the suffix only a
        // narrow column in the compact preferences window. The row subtitle
        // supplies the shared expiry detail instead of repeating it in every
        // option.
        overrideModel.append('Scheduled');
        overrideModel.append('Light');
        overrideModel.append('Dark');
        const overrideValues = ['none', 'light', 'dark'];
        const overrideControl = new Adw.ComboRow({
            title: 'Temporary appearance',
            subtitle: 'Ends at the next civil dawn or dusk',
            model: overrideModel,
            selected: overrideValues.indexOf(settings.get_string('temporary-override')),
        });
        overrideControl.connect('notify::selected', () => {
            settings.set_string('temporary-override', overrideValues[overrideControl.selected]);
        });
        const overrideSignalId = settings.connect('changed::temporary-override', () => {
            const selected = overrideValues.indexOf(settings.get_string('temporary-override'));
            if (selected >= 0 && overrideControl.selected !== selected)
                overrideControl.selected = selected;
        });
        automationGroup.add(overrideControl);

        const debugRow = new Adw.SwitchRow({
            title: 'Debug logging',
        });
        settings.bind('debug-logging', debugRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        automationGroup.add(debugRow);

        let refreshId = 0;
        let state = null;
        const refreshStatus = () => {
            refreshId = removeSource(refreshId);
            const automatic = settings.get_boolean('automatic-switching');
            const location = readLocation(settings);
            overrideControl.sensitive = automatic && Boolean(location);
            if (!statusPage.get_mapped())
                return;

            const choice = settings.get_string('temporary-override');
            overrideLabel.label = choice === 'none'
                ? 'None'
                : `${choice === 'dark' ? 'Dark' : 'Light'} until next switch`;
            currentAppearanceLabel.label = formatScheme(interfaceSettings.get_string(COLOR_SCHEME_KEY));
            if (!location) {
                statusCoordinatesLabel.label = 'No cached location';
                locationAgeLabel.label = 'Unknown';
                currentPeriodLabel.label = automatic ? 'Waiting for a location' : 'Unavailable';
                nextSwitchLabel.label = automatic ? 'Unavailable' : 'Automatic switching is off';
                return;
            }

            const {latitude, longitude, timestamp, source} = location;
            statusCoordinatesLabel.label = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
            locationAgeLabel.label = timestamp ? describeLocationAge(timestamp) : 'Unknown';
            statusCoordinatesRow.subtitle = {
                'night-light': 'Night Light',
                portal: 'Location portal',
            }[source] ?? 'Previous location';

            const now = new Date();
            if (!state || now >= state.nextCheck)
                state = classifySolarState(now, latitude, longitude);
            const period = state.isNight ? 'Night' : 'Day';
            currentPeriodLabel.label = state.period.startsWith('always-')
                ? `${period} (polar conditions)`
                : period;
            if (!automatic)
                nextSwitchLabel.label = 'Automatic switching is off';
            else if (state.nextTransition)
                nextSwitchLabel.label = `${state.isNight ? 'Light' : 'Dark'} at ${timeFormat.format(state.nextTransition)}`;
            else
                nextSwitchLabel.label = 'Rechecking at midnight';

            // Only a recent, timestamped fix needs a minute-by-minute age.
            const age = now.getTime() / 1000 - timestamp;
            const ageInterval = age < 7200 ? 60 : 3600;
            const delay = Math.min((state.nextCheck - now) / 1000, timestamp ? ageInterval : Infinity);
            refreshId = addTimeoutSeconds('visible status', delay, () => {
                refreshId = 0;
                refreshStatus();
            });
        };
        function invalidateStatus() {
            state = null;
            refreshStatus();
        }

        const statusSignalIds = [
            overrideSignalId,
            settings.connect('changed::automatic-switching', refreshStatus),
            settings.connect('changed::cached-latitude', invalidateStatus),
            settings.connect('changed::cached-longitude', invalidateStatus),
            settings.connect('changed::cached-location-timestamp', invalidateStatus),
            settings.connect('changed::cached-location-source', invalidateStatus),
            settings.connect('changed::temporary-override', refreshStatus),
        ];
        const interfaceSignalId = interfaceSettings.connect(`changed::${COLOR_SCHEME_KEY}`, refreshStatus);
        const mapId = statusPage.connect('map', invalidateStatus);
        const unmapId = statusPage.connect('unmap', () => {
            refreshId = removeSource(refreshId);
        });
        window.connect('close-request', () => {
            for (const signalId of statusSignalIds)
                settings.disconnect(signalId);
            interfaceSettings.disconnect(interfaceSignalId);
            statusPage.disconnect(mapId);
            statusPage.disconnect(unmapId);
            refreshId = removeSource(refreshId);
            return false;
        });
        refreshStatus();

        window.set_default_size(460, 360);
    }
}
