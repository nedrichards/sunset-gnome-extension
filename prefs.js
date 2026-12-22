import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {appearancePicker} from './lib/appearance-picker.js';
import {readLocation, readManualLocation} from './lib/location.js';
import {automaticLocationName, showLocationPicker} from './lib/location-picker.js';
import {classifySolarState, SCHEME_DARK} from './lib/solar.js';
import {addTimeoutSeconds, removeSource} from './shell/timers.js';

function formatTime(date, desktop) {
    const twelve = desktop.get_string('clock-format') === '12h';
    return date.toLocaleTimeString(undefined, {
        hourCycle: twelve ? 'h12' : 'h23', hour: twelve ? 'numeric' : '2-digit', minute: '2-digit',
    });
}

function when(date, now, desktop) {
    const time = formatTime(date, desktop);
    if (date.toDateString() === now.toDateString())
        return `at ${time}`;

    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const day = date.toDateString() === tomorrow.toDateString() ? 'tomorrow'
        : date.toLocaleDateString(undefined, {day: 'numeric', month: 'long'});
    return `${day} at ${time}`;
}

function describeSchedule(state, choice, until, now, desktop) {
    const period = state.isNight ? 'Night' : 'Day';
    const polar = state.period.startsWith('always-');
    if (choice !== 'none' && until > now.getTime())
        return `${period} · Schedule resumes ${when(new Date(until), now, desktop)}`;
    if (!state.nextTransition)
        return polar ? `Polar ${period.toLowerCase()} · Checking again at midnight` : `${period} · No change before midnight`;

    const next = state.isNight ? 'Light' : 'Dark';
    return `${period} · ${next} ${when(state.nextTransition, now, desktop)}`;
}

export default class SunsetAppearancePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        window.set_default_size(480, 576);
        window.search_enabled = false;
        const page = new Adw.PreferencesPage({title: 'Sunset Appearance'});
        window.add(page);

        const appearance = new Adw.PreferencesGroup();
        page.add(appearance);
        const title = new Gtk.Label({css_classes: ['title-1']});
        const status = new Gtk.Label({wrap: true, justify: Gtk.Justification.CENTER, margin_top: 4});
        const picker = appearancePicker(settings);
        picker.box.margin_top = 18;
        const hint = new Gtk.Label({
            wrap: true, justify: Gtk.Justification.CENTER, margin_top: 10,
            css_classes: ['dim-label', 'caption'],
        });
        for (const widget of [title, status, picker.box, hint])
            appearance.add(widget);

        const schedule = new Adw.PreferencesGroup();
        page.add(schedule);
        const automatic = new Adw.SwitchRow({
            title: 'Automatic switching',
            subtitle: 'Light at civil dawn, dark at civil dusk',
        });
        settings.bind('automatic-switching', automatic, 'active', Gio.SettingsBindFlags.DEFAULT);
        automatic.add_prefix(new Gtk.Image({icon_name: 'preferences-system-time-symbolic'}));
        schedule.add(automatic);
        const events = new Gtk.Box({homogeneous: true, margin_top: 10, margin_bottom: 10});
        const times = new Adw.PreferencesRow({child: events, activatable: false, focusable: false});
        function timeColumn(label, icon) {
            const column = new Gtk.Box({spacing: 10, halign: Gtk.Align.CENTER});
            column.append(new Gtk.Image({icon_name: icon, pixel_size: 22}));
            const text = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
            text.append(new Gtk.Label({label, xalign: 0, css_classes: ['caption', 'dim-label']}));
            const value = new Gtk.Label({xalign: 0, css_classes: ['numeric', 'heading']});
            text.append(value);
            column.append(text);
            events.append(column);
            return value;
        }
        const dawn = timeColumn('Civil dawn', 'daytime-sunrise-symbolic');
        const dusk = timeColumn('Civil dusk', 'daytime-sunset-symbolic');
        schedule.add(times);

        const locationRow = new Adw.ActionRow({title: 'Location', activatable: true, use_markup: false});
        locationRow.add_prefix(new Gtk.Image({icon_name: 'mark-location-symbolic'}));
        locationRow.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
        locationRow.connect('activated', () => showLocationPicker(window, settings));
        schedule.add(locationRow);

        const advanced = new Adw.PreferencesGroup();
        page.add(advanced);
        const more = new Adw.ExpanderRow({title: 'Advanced'});
        advanced.add(more);
        const debug = new Adw.SwitchRow({
            title: 'Debug logging',
            subtitle: 'Write diagnostic messages to the GNOME Shell log',
        });
        settings.bind('debug-logging', debug, 'active', Gio.SettingsBindFlags.DEFAULT);
        more.add_row(debug);

        let refreshId = 0;
        function refresh() {
            refreshId = removeSource(refreshId);
            if (!page.get_mapped())
                return;

            const enabled = settings.get_boolean('automatic-switching');
            const manual = readManualLocation(settings);
            const location = manual.enabled ? manual.place : readLocation(settings);
            const dark = desktop.get_string('color-scheme') === SCHEME_DARK;
            title.label = dark ? 'Dark appearance' : 'Light appearance';
            locationRow.subtitle = manual.enabled
                ? location?.name ?? 'Choose a place'
                : `Automatic · ${automaticLocationName(location)}`;
            const choice = settings.get_string('temporary-override');
            picker.select(choice);
            picker.box.sensitive = enabled && Boolean(location);
            times.visible = Boolean(location);
            times.sensitive = enabled;
            if (!enabled) {
                status.label = 'Automatic switching is off';
                hint.label = 'Your current appearance will stay in place.';
            } else if (!location) {
                status.label = 'Waiting for a location';
                hint.label = 'Choose a city or use GNOME Location Services.';
            } else {
                hint.label = choice === 'none' ? 'Light and Dark last until the next civil dawn or dusk.'
                    : 'Choose Schedule to resume automatic switching now.';
            }
            if (!location)
                return;

            const now = new Date();
            const state = classifySolarState(now, location.latitude, location.longitude);
            dawn.label = state.dawn ? formatTime(state.dawn, desktop) : 'None today';
            dusk.label = state.dusk ? formatTime(state.dusk, desktop) : 'None today';
            const until = Number(settings.get_int64('override-until'));
            if (enabled)
                status.label = describeSchedule(state, choice, until, now, desktop);

            // Refresh the calendar day even if the next crossing is tomorrow.
            const midnight = new Date(now).setHours(24, 0, 0, 0);
            const deadline = Math.min(midnight, state.nextCheck.getTime(), until > now ? until : Infinity);
            refreshId = addTimeoutSeconds('visible preferences', (deadline - now) / 1000, () => {
                refreshId = 0;
                refresh();
            });
        }

        const signals = [
            [settings, settings.connect('changed', refresh)],
            [desktop, desktop.connect('changed::color-scheme', refresh)],
            [desktop, desktop.connect('changed::clock-format', refresh)],
            [page, page.connect('map', refresh)],
            [page, page.connect('unmap', () => {
                refreshId = removeSource(refreshId);
            })],
        ];
        window.connect('close-request', () => {
            for (const [object, id] of signals)
                object.disconnect(id);
            refreshId = removeSource(refreshId);
            return false;
        });
    }
}
