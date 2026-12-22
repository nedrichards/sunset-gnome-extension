import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {findCities, indexCity, parseCoordinates, readLocation, readManualLocation} from './location.js';
import {describeLocationAge} from './solar.js';
import {addTimeoutSeconds, removeSource} from '../shell/timers.js';

const {default: GWeather} = await import('gi://GWeather?version=4.0').catch(() => ({}));

function sourceName(location) {
    return {
        'night-light': 'Night Light',
        portal: 'Location Services',
    }[location.source] ?? 'Saved location';
}

export function automaticLocationName(location) {
    if (!location)
        return 'No location yet';

    const {latitude, longitude} = location;
    const city = GWeather?.Location.get_world().find_nearest_city(latitude, longitude);
    // The city is a label only. Always calculate twilight at the actual fix.
    if (city && GWeather.Location.new_detached('', null, latitude, longitude).get_distance(city) <= 50)
        return `Near ${city.get_name()}`;

    return sourceName(location);
}

function coordinates({latitude, longitude}) {
    return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

// Only index the offline GNOME city database when choosing a place.
// Keep plain values, not the entire tree of GWeather objects.
let cities;
function loadCities() {
    if (cities)
        return cities;

    const entries = [];
    if (!GWeather)
        return entries;

    function visit(node) {
        if (node.get_level() !== GWeather.LocationLevel.CITY) {
            for (let child = node.next_child(null); child; child = node.next_child(child))
                visit(child);
            return;
        }
        if (!node.has_coords())
            return;

        const [latitude, longitude] = node.get_coords();
        const parent = node.get_parent();
        const region = parent.get_level() === GWeather.LocationLevel.ADM1
            ? parent.get_name() : null;
        entries.push(indexCity({
            city: node.get_name(),
            english: node.get_english_name(),
            country: node.get_country_name(),
            code: node.get_country(),
            timezone: node.get_timezone_str(),
            region, latitude, longitude,
        }));
    }
    visit(GWeather.Location.get_world());
    cities = entries;
    return cities;
}

export function showLocationPicker(window, settings) {
    const entries = loadCities();
    const timezone = GLib.TimeZone.new_local().get_identifier();
    const {region} = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
    const page = new Adw.PreferencesPage();
    const view = new Adw.ToolbarView({content: page});
    view.add_top_bar(new Adw.HeaderBar());
    const search = new Gtk.SearchEntry({
        placeholder_text: entries.length ? 'City or coordinates' : 'Latitude, longitude',
        margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 6,
    });
    view.add_top_bar(search);
    const navigation = new Adw.NavigationPage({title: 'Location', child: view});
    const choices = new Adw.PreferencesGroup();
    page.add(choices);
    const rows = [];
    let ageId = 0;
    let settingsId = 0;

    function addChoice(title, subtitle, place, selected = false) {
        const row = new Adw.ActionRow({title, subtitle, use_markup: false, activatable: true});
        if (selected)
            row.add_suffix(new Gtk.Image({icon_name: 'object-select-symbolic', accessible_role: Gtk.AccessibleRole.PRESENTATION}));
        row.update_state([Gtk.AccessibleState.SELECTED], [selected]);
        row.connect('activated', () => {
            const saved = place ?? readManualLocation(settings).place;
            const selection = new GLib.Variant('(bsdd)', [
                Boolean(place), saved?.name ?? '', saved?.latitude ?? 0, saved?.longitude ?? 0,
            ]);
            if (settings.set_value('manual-location', selection))
                window.pop_subpage();
            else
                window.add_toast(new Adw.Toast({title: 'Could not save location'}));
        });
        choices.add(row);
        rows.push(row);
        return row;
    }

    function updateAutomatic(row) {
        ageId = removeSource(ageId);
        const cached = readLocation(settings);
        if (!cached) {
            row.subtitle = 'Use Location Services or Night Light’s saved location';
            return;
        }
        const age = cached.timestamp ? describeLocationAge(cached.timestamp) : 'Age unknown';
        const name = automaticLocationName(cached);
        const source = sourceName(cached);
        const place = name === source ? coordinates(cached) : `${name} · ${coordinates(cached)}`;
        row.subtitle = `${source} · ${age}\n${place}`;
        if (cached.timestamp) {
            const delay = Date.now() / 1000 - cached.timestamp < 7200 ? 60 : 3600;
            ageId = addTimeoutSeconds('visible location age', delay, () => {
                ageId = 0;
                updateAutomatic(row);
            });
        }
    }

    function update() {
        ageId = removeSource(ageId);
        for (const row of rows)
            choices.remove(row);
        rows.length = 0;
        const query = search.text.trim();
        if (!query) {
            const manual = readManualLocation(settings);
            updateAutomatic(addChoice('Automatic', '', null, !manual.enabled));
            if (manual.place)
                addChoice(manual.place.name, manual.place.name === coordinates(manual.place)
                    ? 'Custom coordinates' : coordinates(manual.place), manual.place, manual.enabled);
            choices.description = entries.length
                ? 'Search for a city or enter coordinates such as 51.5, -0.12. A fixed location stops location requests.'
                : 'Enter latitude and longitude, for example 51.5, -0.12. Choosing a place stops location requests.';
            return;
        }

        const point = parseCoordinates(query);
        if (point) {
            choices.description = '';
            addChoice('Use these coordinates', coordinates(point), {...point, name: coordinates(point)});
            return;
        }
        const results = findCities(entries, query, timezone, region);
        if (!results.length) {
            choices.description = /^[+\d.,\s-]+$/.test(query) || !entries.length
                ? 'Enter latitude (−90 to 90), then longitude (−180 to 180), separated by a comma.'
                : 'No matching cities. Try another name or enter coordinates, for example 51.5, -0.12.';
            return;
        }
        choices.description = results.length > 12 ? 'Type more to narrow the results.' : '';
        for (const place of results.slice(0, 12)) {
            const detail = [place.region, coordinates(place)].filter(Boolean).join(' · ');
            addChoice(place.name, detail, place);
        }
    }

    search.connect('changed', update);
    search.connect('activate', () => {
        if (search.text.trim() && rows.length === 1)
            rows[0].activate();
        else
            rows[0]?.grab_focus();
    });
    search.connect('stop-search', () => {
        if (search.text)
            search.text = '';
        else
            window.pop_subpage();
    });
    navigation.connect('map', () => {
        settingsId = settings.connect('changed', (_settings, key) => {
            if (search.text.trim())
                return;
            if (key === 'manual-location')
                update();
            else if (key.startsWith('cached-'))
                updateAutomatic(rows[0]);
        });
        update();
    });
    navigation.connect('unmap', () => {
        settings.disconnect(settingsId);
        ageId = removeSource(ageId);
    });
    navigation.connect('shown', () => search.grab_focus());
    window.push_subpage(navigation);
}
