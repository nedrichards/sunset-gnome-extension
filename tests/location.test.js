import assert from 'node:assert/strict';
import {
    findCities,
    indexCity,
    nightLightLocation,
    parseCoordinates,
    readLocation,
    saveLocation,
    secondsUntilRefresh,
    REFRESH_SECONDS,
} from '../lib/location.js';

const data = new Map([
    ['cached-latitude', 51],
    ['cached-longitude', -1],
    ['cached-location-timestamp', 1000],
    ['cached-location-source', ''],
]);
let writes = 0;
function set(key, value) {
    writes++;
    data.set(key, value);
}
const get = key => data.get(key);
const settings = {
    get_double: get, get_int64: get, get_string: get,
    set_double: set, set_int64: set, set_string: set,
};

const legacy = readLocation(settings);
assert.equal(legacy.timestamp, 0);
const fallback = nightLightLocation([51, -1], legacy, 1000);
saveLocation(settings, fallback);
assert.deepEqual(readLocation(settings), fallback);
assert.equal(data.get('cached-location-timestamp'), 0);
writes = 0;
saveLocation(settings, nightLightLocation([51, -1], fallback, 1000 + REFRESH_SECONDS));
assert.equal(writes, 0);
for (const invalid of [null, [91, 181], [0, 0], [NaN, 1]])
    assert.equal(nightLightLocation(invalid, null, 1000), null);

const fix = {latitude: 52, longitude: 2, source: 'portal', timestamp: 1000};
saveLocation(settings, fix);
assert.deepEqual(readLocation(settings), fix);
assert.equal(nightLightLocation([51, -1], fix, 2000, true), null);
assert.equal(nightLightLocation([51, -1], fix, 100000), null);
assert.deepEqual(nightLightLocation([51, -1], fix, 100000, true), fallback);
assert.equal(secondsUntilRefresh(1000, 2000), REFRESH_SECONDS - 1000);
assert.equal(secondsUntilRefresh(1000, 900), 0);
assert.equal(secondsUntilRefresh(1000, 100000), 0);
for (const text of ['', ',', '1,', '10, 20, 30', '0x10, 2', '1e2, 0', '5, NaN', '91, 0', '0, -181'])
    assert.equal(parseCoordinates(text), null, text);
assert.deepEqual(parseCoordinates(' 51.5, -.12 '), {latitude: 51.5, longitude: -0.12});
assert.deepEqual(parseCoordinates('+90, -180'), {latitude: 90, longitude: -180});
assert.deepEqual(parseCoordinates('0, 0'), {latitude: 0, longitude: 0});
const cities = [
    {city: 'London', country: 'Canada', code: 'CA', timezone: 'America/Toronto'},
    {city: 'London', country: 'Kiribati', code: 'KI', timezone: 'Pacific/Tarawa'},
    {city: 'London', country: 'United States', code: 'US', timezone: 'America/New_York'},
    {city: 'London', country: 'United Kingdom', code: 'GB', timezone: 'Europe/London'},
    {city: 'London Colney', country: 'United Kingdom', code: 'GB', timezone: 'Europe/London'},
    {city: 'Köln', english: 'Cologne', country: 'Germany', code: 'DE', timezone: 'Europe/Berlin'},
].map(indexCity);
const firstMatch = (query, timezone, code) => findCities(cities, query, timezone, code)[0].name;
assert.equal(firstMatch('london', 'Europe/London', 'US'), 'London, United Kingdom');
assert.equal(firstMatch(' LONDON ', 'UTC', 'GB'), 'London, United Kingdom');
assert.equal(firstMatch('London', 'America/Toronto', 'CA'), 'London, Canada');
assert.equal(firstMatch('London, UK', 'America/Toronto', 'CA'), 'London, United Kingdom');
assert.equal(firstMatch('London Canada', 'Europe/London', 'GB'), 'London, Canada');
for (const query of ['koln', 'Cologne'])
    assert.equal(firstMatch(query, 'Europe/London', 'GB'), 'Köln, Germany');
console.log('Location cache, coordinate and city search tests passed');
