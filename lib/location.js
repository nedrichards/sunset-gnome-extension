import {isValidCoordinate} from './solar.js';

export const REFRESH_SECONDS = 24 * 60 * 60;

export function readManualLocation(settings) {
    const [enabled, name, latitude, longitude] = settings.get_value('manual-location').deep_unpack();
    const place = name && isValidCoordinate(latitude, longitude)
        ? {name, latitude, longitude, source: 'manual', timestamp: 0}
        : null;
    return {enabled, place};
}

export function parseCoordinates(text) {
    const parts = text.split(',').map(part => part.trim());
    if (parts.length !== 2 || !parts.every(part => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(part)))
        return null;

    const [latitude, longitude] = parts.map(Number);
    return isValidCoordinate(latitude, longitude) ? {latitude, longitude} : null;
}

function searchKey(text) {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function indexCity({city, english, country, code, region, timezone, latitude, longitude}) {
    const names = [city, english].filter(Boolean).map(searchKey);
    const terms = [...names, region, country, code, code === 'GB' ? 'UK' : ''];
    return {
        name: [city, country].filter(Boolean).join(', '),
        key: searchKey(terms.join(' ')), names, code, region, timezone, latitude, longitude,
    };
}

export function findCities(entries, query, timezone, countryCode) {
    const words = searchKey(query).split(/[\s,]+/).filter(Boolean);
    const key = words.join(' ');
    if (!words.length)
        return [];

    // Prefer a city name over a region. Break ties using the desktop
    // time zone, then the locale's country when travelling or using UTC.
    function rank(place) {
        if (place.names.includes(key))
            return 0;
        if (place.names.some(name => key.startsWith(`${name} `)))
            return 1;
        return place.names.some(name => name.startsWith(words[0])) ? 2 : 3;
    }
    return entries.filter(place => words.every(word => place.key.includes(word)))
        .sort((a, b) => rank(a) - rank(b) ||
            Number(b.timezone === timezone) - Number(a.timezone === timezone) ||
            Number(b.code === countryCode) - Number(a.code === countryCode) ||
            a.name.localeCompare(b.name));
}

export function readLocation(settings) {
    const latitude = settings.get_double('cached-latitude');
    const longitude = settings.get_double('cached-longitude');
    const source = settings.get_string('cached-location-source');
    const timestamp = Number(settings.get_int64('cached-location-timestamp'));
    if ((!source && !timestamp) || !isValidCoordinate(latitude, longitude))
        return null;

    // Version 1.0 stamped Night Light values with the time of retrieval.
    // Without provenance, the actual fix time is unknown.
    return {latitude, longitude, source: source || 'legacy', timestamp: source ? timestamp : 0};
}

export function saveLocation(settings, location) {
    const previous = readLocation(settings);
    const {latitude, longitude, source, timestamp} = location;
    if (previous?.latitude !== latitude)
        settings.set_double('cached-latitude', latitude);
    if (previous?.longitude !== longitude)
        settings.set_double('cached-longitude', longitude);
    if (previous?.timestamp !== timestamp || previous?.source === 'legacy')
        settings.set_int64('cached-location-timestamp', timestamp);
    if (previous?.source !== source)
        settings.set_string('cached-location-source', source);
}

export function nightLightLocation(coordinates, cached, nowSeconds, changed = false) {
    if (!coordinates)
        return null;

    const [latitude, longitude] = coordinates;
    if (!isValidCoordinate(latitude, longitude) || (latitude === 0 && longitude === 0))
        return null;

    // Night Light has no timestamp. An old saved value should never
    // displace a known fix just because a portal refresh failed.
    if (cached?.source === 'portal' &&
        (!changed || nowSeconds - cached.timestamp < REFRESH_SECONDS))
        return null;

    return {latitude, longitude, source: 'night-light', timestamp: 0};
}

export function secondsUntilRefresh(lastAttempt, nowSeconds) {
    const age = nowSeconds - lastAttempt;
    if (!lastAttempt || age < 0)
        return 0;

    return Math.max(0, REFRESH_SECONDS - age);
}
