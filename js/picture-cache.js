// Keeps the pictures of the decks on the phone for offline play. They have a cache of their own that stays when
// the app is updated: only new and changed pictures are fetched. sw.js reads from it. No DOM.

export const PICTURE_CACHE = 'emilys-charades-pictures'; // the same in sw.js
/** Tells sw.js that the answer is stored here, and need not be stored there too. */
export const FILL_HEADER = 'x-fill';
const AT_ONCE = 3;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** pictures/list.json as { path: hash }, or null if there is nothing usable in it. */
export function cleanList(raw) {
  const entries = Object.entries(isObject(raw) ? raw : {})
    .filter(([path, hash]) => /^[a-z0-9-]+\/[a-z0-9-]+\.webp$/.test(path) && /^[0-9a-f]{10}$/.test(hash));
  return entries.length ? Object.fromEntries(entries) : null;
}

/** The address of a picture. With its hash in it, a changed picture has another one. */
export const pictureUrl = (path, list) => `pictures/${path}${list && Object.hasOwn(list, path) ? `?v=${list[path]}` : ''}`;

const withoutHash = (url) => url.split('?')[0];

/** What has to happen to the cache: `missing` are to be fetched, `gone` can go. Full addresses. */
export function planFill(list, cachedUrls, base) {
  const wanted = Object.keys(list).map((path) => new URL(pictureUrl(path, list), base).href);
  const cached = new Set(cachedUrls);
  const missing = wanted.filter((url) => !cached.has(url));
  // The old version of a changed picture is still used until the new one is here.
  const waiting = new Set(missing.map(withoutHash));
  const isWanted = new Set(wanted);
  const gone = [...cached].filter((url) => !isWanted.has(url) && !waiting.has(withoutHash(url)));
  return { missing, gone };
}

/** The first 10 hex digits of the SHA-256, as in tools/update-version.mjs. */
export async function shortHash(data) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...digest.slice(0, 5)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Brings the cache in line with the list. It stops when the network or the storage fails: what is there stays,
 * and the next time it goes on with the rest. With `mayFetch` false it only tidies up.
 * Gives the number of pictures that are still missing.
 */
export async function fillCache({ list, cache, base, mayFetch = true, fetch = globalThis.fetch }) {
  const cached = (await cache.keys()).map((request) => request.url);
  const { missing, gone } = planFill(list, cached, base);
  for (const url of gone) await cache.delete(url);
  if (!mayFetch) return missing.length;
  const todo = [...missing];
  let left = missing.length;
  let stopped = false;

  async function work() {
    while (!stopped && todo.length) {
      const url = todo.shift();
      try {
        const response = await fetch(url, { cache: 'no-cache', priority: 'low', headers: { [FILL_HEADER]: '1' } });
        if (!response.ok) continue; // tried again next time, and so is a file that is not the one on the list yet
        const data = await response.arrayBuffer();
        if (await shortHash(data) !== url.split('?v=')[1]) continue;
        await cache.put(url, new Response(data, { headers: { 'Content-Type': 'image/webp' } }));
        for (const old of cached) if (old !== url && withoutHash(old) === withoutHash(url)) await cache.delete(old);
        left--;
      } catch {
        stopped = true;
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return left;
}
