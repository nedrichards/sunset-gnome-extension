export const CIVIL_ZENITH_DEGREES = 96;
export const SCHEME_DARK = 'prefer-dark';
export const SCHEME_DEFAULT = 'default';

const DAY_MS = 24 * 60 * 60 * 1000;

function toRadians(degrees) {
    return degrees * Math.PI / 180;
}

function toDegrees(radians) {
    return radians * 180 / Math.PI;
}

function sinDegrees(degrees) {
    return Math.sin(toRadians(degrees));
}

function cosDegrees(degrees) {
    return Math.cos(toRadians(degrees));
}

function tanDegrees(degrees) {
    return Math.tan(toRadians(degrees));
}

function atanDegrees(value) {
    return toDegrees(Math.atan(value));
}

function normalizeDegrees(degrees) {
    return ((degrees % 360) + 360) % 360;
}

function normalizeHours(hours) {
    return ((hours % 24) + 24) % 24;
}

function addLocalDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12, 0, 0, 0);
}

function nextLocalMidnight(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0);
}

export function isValidCoordinate(latitude, longitude) {
    return Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180;
}

// Evaluate the almanac formula at an instant. Keeping the UTC date attached
// to the hour avoids moving an event by a day when it crosses midnight.
function solarPosition(timestamp, latitude, longitude, zenith) {
    const year = new Date(timestamp).getUTCFullYear();
    const approximateTime = (timestamp - Date.UTC(year, 0, 0)) / DAY_MS;
    const meanAnomaly = (0.9856 * approximateTime) - 3.289;

    let trueLongitude = meanAnomaly +
        (1.916 * sinDegrees(meanAnomaly)) +
        (0.020 * sinDegrees(2 * meanAnomaly)) +
        282.634;
    trueLongitude = normalizeDegrees(trueLongitude);

    let rightAscension = atanDegrees(0.91764 * tanDegrees(trueLongitude));
    rightAscension = normalizeDegrees(rightAscension);

    const longitudeQuadrant = Math.floor(trueLongitude / 90) * 90;
    const rightAscensionQuadrant = Math.floor(rightAscension / 90) * 90;
    rightAscension += longitudeQuadrant - rightAscensionQuadrant;
    rightAscension /= 15;

    const sinDeclination = 0.39782 * sinDegrees(trueLongitude);
    const cosDeclination = Math.cos(Math.asin(sinDeclination));

    const solarNoon = normalizeHours(rightAscension - (0.06571 * approximateTime) - 6.622);
    const utcHour = (timestamp % DAY_MS) * 24 / DAY_MS;
    const hourAngle = (utcHour + longitude / 15 - solarNoon) * 15;
    const cosZenith = sinDeclination * sinDegrees(latitude) +
        cosDeclination * cosDegrees(latitude) * cosDegrees(hourAngle);
    return {isNight: cosZenith < cosDegrees(zenith), solarNoon};
}

function localSolarEvents(date, latitude, longitude, zenith) {
    if (!isValidCoordinate(latitude, longitude))
        throw new Error(`Invalid coordinates: ${latitude}, ${longitude}`);

    const position = time => solarPosition(time, latitude, longitude, zenith);
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const end = nextLocalMidnight(date).getTime();

    // Split the local date at solar noon and solar midnight. Even a very
    // short polar twilight can straddle either, and a clock change can put
    // two dawns or two dusks on the same date.
    const halfDay = DAY_MS / 2;
    const offset = longitude / 360 * DAY_MS;
    const boundaries = [];
    for (let time = Math.floor((start + offset) / halfDay) * halfDay - offset;
        time <= end + halfDay; time += halfDay) {
        const transit = Math.round(time + (position(time).solarNoon - 12) * DAY_MS / 24);
        if (transit >= start && transit < end)
            boundaries.push(transit);
    }
    boundaries.push(end - 1);

    // Include a crossing exactly at the beginning of this date, never the next.
    let left = start - 1;
    const startsDark = position(left).isNight;
    let dark = startsDark;
    const events = [];
    for (const boundary of boundaries) {
        const endsDark = position(boundary).isNight;
        if (endsDark !== dark) {
            let right = boundary;
            while (right - left > 1) {
                const middle = Math.floor((left + right) / 2);
                if (position(middle).isNight === dark)
                    left = middle;
                else
                    right = middle;
            }
            events.push({type: endsDark ? 'dusk' : 'dawn', date: new Date(right)});
        }
        left = boundary;
        dark = endsDark;
    }

    return {startsDark, events};
}

function summarizeDay({startsDark, events}) {
    const dawn = events.find(event => event.type === 'dawn')?.date ?? null;
    const dusk = events.findLast(event => event.type === 'dusk')?.date ?? null;
    return {
        kind: events.length ? 'normal' : (startsDark ? 'always-night' : 'always-day'),
        dawn,
        dusk,
    };
}

export function calculateSolarEvent(date, latitude, longitude, event, zenith = CIVIL_ZENITH_DEGREES) {
    if (event !== 'dawn' && event !== 'dusk')
        throw new Error(`Unknown solar event: ${event}`);

    const day = calculateSolarDay(date, latitude, longitude, zenith);
    if (day[event])
        return {kind: 'event', date: day[event]};

    const neverRises = day.kind === 'always-night' || day.dusk !== null;
    return {kind: neverRises ? 'never-rises' : 'never-sets', date: null};
}

export function calculateSolarDay(date, latitude, longitude, zenith = CIVIL_ZENITH_DEGREES) {
    return summarizeDay(localSolarEvents(date, latitude, longitude, zenith));
}

export function classifySolarState(now, latitude, longitude, zenith = CIVIL_ZENITH_DEGREES) {
    const today = localSolarEvents(now, latitude, longitude, zenith);
    const {kind, dawn, dusk} = summarizeDay(today);
    const next = today.events.find(event => event.date > now);
    let nextTransition = next?.date ?? null;
    let isNight = today.startsDark;
    let period = kind;
    if (kind === 'normal') {
        if (!next) {
            const tomorrow = localSolarEvents(addLocalDays(now, 1), latitude, longitude, zenith);
            nextTransition = tomorrow.events[0]?.date ?? null;
        }
        isNight = next ? next.type === 'dawn' : today.events.at(-1).type === 'dusk';
        period = isNight ? (next ? 'before-dawn' : 'after-dusk') : 'daytime';
    }

    return {
        isNight,
        scheme: isNight ? SCHEME_DARK : SCHEME_DEFAULT,
        period,
        dawn,
        dusk,
        nextTransition,
        nextCheck: nextTransition ?? nextLocalMidnight(now),
    };
}

// Overrides need a real expiry even during polar day or night. Keep this
// bounded search off the routine scheduler path, which rechecks at midnight.
export function nextSolarTransition(now, latitude, longitude, zenith = CIVIL_ZENITH_DEGREES) {
    for (let offset = 0; offset <= 370; offset++) {
        const {events} = localSolarEvents(addLocalDays(now, offset), latitude, longitude, zenith);
        const next = events.find(event => event.date > now);
        if (next)
            return next.date;
    }

    return null;
}

export function describeLocationAge(timestampSeconds, nowSeconds = Math.floor(Date.now() / 1000)) {
    const ageSeconds = Math.max(0, nowSeconds - timestampSeconds);

    if (ageSeconds < 90)
        return 'location age under 2 minutes';

    const ageMinutes = Math.round(ageSeconds / 60);
    if (ageMinutes < 120)
        return `location age ${ageMinutes} minutes`;

    const ageHours = Math.round(ageMinutes / 60);
    if (ageHours < 72)
        return `location age ${ageHours} hours`;

    const ageDays = Math.round(ageHours / 24);
    return `location age ${ageDays} days`;
}
