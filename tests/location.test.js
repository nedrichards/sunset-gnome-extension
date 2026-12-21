import assert from 'node:assert/strict';
import {
    nightLightLocation,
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
console.log('Location cache tests passed');
