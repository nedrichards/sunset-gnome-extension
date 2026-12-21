import {isValidCoordinate} from './solar.js';

export const REFRESH_SECONDS = 24 * 60 * 60;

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
