// Small helpers that every screen uses.

export const $ = (id) => document.getElementById(id);
export const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });
export const now = () => performance.now();
export const ignore = () => {};

/** Runs an optional browser feature; a missing or refused one is never an error. */
export const attempt = (fn) => {
  try {
    const result = fn();
    result?.catch?.(ignore);
    return result;
  } catch {
    return undefined;
  }
};

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let hasAsked = false;
/** Tells the browser, once, that what is saved here matters: then it is not cleared to make room. */
export function keepData() {
  if (hasAsked) return;
  hasAsked = true;
  attempt(() => navigator.storage?.persist?.());
}
