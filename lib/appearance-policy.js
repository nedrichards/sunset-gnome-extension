export function schemeForTemporaryOverride(temporaryOverride, lightScheme, darkScheme) {
    if (temporaryOverride === 'light')
        return lightScheme;

    if (temporaryOverride === 'dark')
        return darkScheme;

    return null;
}

export function shouldRestoreOnDisable({
    manualOverride,
    lastAppliedScheme,
    baselineScheme,
    currentScheme,
}) {
    return !manualOverride &&
        Boolean(lastAppliedScheme) &&
        currentScheme === lastAppliedScheme &&
        baselineScheme !== currentScheme;
}
