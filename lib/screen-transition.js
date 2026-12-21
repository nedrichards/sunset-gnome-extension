// Probe both locations because Shell builds can expose different APIs.
export function runScreenTransition(shellMain) {
    try {
        const direct = shellMain?.screenTransition;
        const transition = typeof direct?.run === 'function'
            ? direct
            : shellMain?.layoutManager?.screenTransition;
        if (typeof transition?.run === 'function')
            transition.run();
    } catch {
        // Animation is optional. Let the caller apply the appearance anyway.
    }
}
