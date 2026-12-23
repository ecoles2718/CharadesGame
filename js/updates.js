// Keeps the app up to date. sw.js gets a new version in the background, as a whole. When that is in use, the page is
// loaded again, but only when nothing is lost by it.
import { attempt } from './dom.js';

/** `isIdle()` tells whether the page can be loaded again now. */
export function createUpdates({ isIdle }) {
  const workers = attempt(() => navigator.serviceWorker); // missing or refused: then the game works, but only online
  let isOld = false; // this page is of the version before the one that is in use now
  let hasWorker = Boolean(workers?.controller); // the first one is no update

  /** Loads the page again if there is a new version and this is a good moment. */
  function apply() {
    if (!isOld || !isIdle()) return;
    isOld = false; // once for each new version
    location.reload();
  }

  async function lookForUpdate() {
    const registration = await workers?.register('sw.js');
    await registration?.update();
  }

  /** Looks for a new version. To be called when the app starts, and whenever it comes back to the front. */
  function check() {
    attempt(lookForUpdate);
    apply();
  }

  workers?.addEventListener('controllerchange', () => {
    isOld = hasWorker;
    hasWorker = true;
    apply();
  });

  return { check, apply };
}
