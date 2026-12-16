import { options } from "preact";

/**
 * Preact runs a component's effects, and the cleanups of one that was unmounted, after the next paint, which it approximates with
 * a timer of up to 35 ms. A test file that ends sooner than that tears the jsdom environment down first, and the timer then runs
 * against a window that no longer exists ("window is not defined", reported against whichever file was running). Running that
 * work in a microtask instead keeps it inside the test that caused it.
 */
options.requestAnimationFrame = (callback) => { queueMicrotask(callback); };
