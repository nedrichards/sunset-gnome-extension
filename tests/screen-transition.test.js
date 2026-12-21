import {runScreenTransition} from '../lib/screen-transition.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

function makeTransition() {
    return {
        runs: 0,
        run() {
            this.runs++;
        },
    };
}

{
    const direct = makeTransition();
    const fallback = makeTransition();
    runScreenTransition({
        screenTransition: direct,
        layoutManager: {screenTransition: fallback},
    });
    assert(direct.runs === 1, 'Should use Main.screenTransition when available');
    assert(fallback.runs === 0, 'Should only animate once');
}

for (const screenTransition of [undefined, null, {}, {run: false}]) {
    const fallback = makeTransition();
    runScreenTransition({
        screenTransition,
        layoutManager: {screenTransition: fallback},
    });
    assert(fallback.runs === 1, 'Should use the layout manager when Main lacks run()');
}

// Missing or failing Shell APIs must never interrupt an appearance change.
runScreenTransition({});
runScreenTransition({layoutManager: {}});
runScreenTransition({layoutManager: {screenTransition: {run: false}}});
runScreenTransition({
    get screenTransition() {
        throw new Error('Shell is shutting down');
    },
});
const failing = {
    run() {
        throw new Error('Animation unavailable');
    },
};
runScreenTransition({screenTransition: failing});
runScreenTransition({layoutManager: {screenTransition: failing}});

(globalThis.print ?? console.log)('screen transition tests passed');
