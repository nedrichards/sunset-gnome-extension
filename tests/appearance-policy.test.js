import {
    schemeForTemporaryOverride,
    shouldRestoreOnDisable,
} from '../lib/appearance-policy.js';
import {
    SCHEME_DARK,
    SCHEME_DEFAULT,
} from '../lib/solar.js';

const log = globalThis.print ?? console.log;

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

{
    assert(schemeForTemporaryOverride('light', SCHEME_DEFAULT, SCHEME_DARK) === SCHEME_DEFAULT,
        'Light temporary override should choose the light scheme');
    assert(schemeForTemporaryOverride('dark', SCHEME_DEFAULT, SCHEME_DARK) === SCHEME_DARK,
        'Dark temporary override should choose the dark scheme');
    assert(schemeForTemporaryOverride('none', SCHEME_DEFAULT, SCHEME_DARK) === null,
        'No temporary override should not choose a scheme');
    assert(schemeForTemporaryOverride('unknown', SCHEME_DEFAULT, SCHEME_DARK) === null,
        'Unknown temporary override should not choose a scheme');
}

{
    assert(shouldRestoreOnDisable({
        manualOverride: false,
        lastAppliedScheme: SCHEME_DARK,
        baselineScheme: SCHEME_DEFAULT,
        currentScheme: SCHEME_DARK,
    }), 'Disable should restore baseline when current scheme is still extension-applied');

    assert(!shouldRestoreOnDisable({
        manualOverride: true,
        lastAppliedScheme: SCHEME_DARK,
        baselineScheme: SCHEME_DEFAULT,
        currentScheme: SCHEME_DARK,
    }), 'Disable should not restore after manual override');

    assert(!shouldRestoreOnDisable({
        manualOverride: false,
        lastAppliedScheme: SCHEME_DARK,
        baselineScheme: SCHEME_DEFAULT,
        currentScheme: SCHEME_DEFAULT,
    }), 'Disable should not restore if user already changed current scheme');

    assert(!shouldRestoreOnDisable({
        manualOverride: false,
        lastAppliedScheme: SCHEME_DARK,
        baselineScheme: SCHEME_DARK,
        currentScheme: SCHEME_DARK,
    }), 'Disable should not restore when baseline and current scheme already match');
}

log('appearance policy tests passed');
