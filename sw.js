// Offline support. Each version of the app is stored as a whole and served from there, online too, so that files of
// two versions never run together. A new version is stored in the background, and js/updates.js switches to it.
// Other projects can share this github.io origin, so only touch caches with our prefix.
const PREFIX = 'emilys-charades-';
// Ends with a hash of all FILES. Phones only get a new version if it changes: run tools/update-version.mjs.
const CACHE = PREFIX + 'v11-fbb1692291';
// The pictures of the decks. They stay when the app is updated, and js/picture-cache.js keeps them up to date.
const PICTURES = PREFIX + 'pictures';
const TIMEOUT_MS = 2000;

// Every file the app needs, except the pictures. Add new decks here. Everything else comes from the network.
const FILES = [
  './',
  'css/style.css',
  'js/app.js',
  'js/card-view.js',
  'js/deck-file.js',
  'js/deck-ui.js',
  'js/decks.js',
  'js/dom.js',
  'js/engine.js',
  'js/groups.js',
  'js/match.js',
  'js/match-ui.js',
  'js/mix.js',
  'js/mix-ui.js',
  'js/photo-ui.js',
  'js/photos.js',
  'js/picker-ui.js',
  'js/picture-cache.js',
  'js/picture-loader.js',
  'js/pictures.js',
  'js/ratings.js',
  'js/results-ui.js',
  'js/share-ui.js',
  'js/sound.js',
  'js/storage.js',
  'js/updates.js',
  'js/words.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'sounds/correct.mp3',
  'sounds/pass.mp3',
  'sounds/tick.mp3',
  'fonts/Montserrat-Regular.ttf',
  'decks/index.json',
  'decks/characters.txt',
  'decks/dnd.txt',
  'decks/harder-science.txt',
  'decks/movies.txt',
  'decks/science.txt',
  'decks/tv-shows.txt',
  'decks/video-game-characters.txt',
  'decks/video-games.txt',
  'decks/claude-characters.txt',
  'decks/claude-dnd.txt',
  'decks/claude-harder-science.txt',
  'decks/claude-movies.txt',
  'decks/claude-movies-directors.txt',
  'decks/claude-science.txt',
  'decks/claude-tv-shows.txt',
  'decks/claude-video-game-characters.txt',
  'decks/claude-video-games.txt',
  'decks/levels/claude-characters.txt',
  'decks/levels/claude-dnd.txt',
  'decks/levels/claude-harder-science.txt',
  'decks/levels/claude-movies.txt',
  'decks/levels/claude-science.txt',
  'decks/levels/claude-tv-shows.txt',
  'decks/levels/claude-video-game-characters.txt',
  'decks/levels/claude-video-games.txt',
  'decks/movie-scenes.txt',
  'decks/game-scenes.txt',
  'decks/emoji-movies.txt',
  'decks/book-covers.txt',
  'decks/silly-scenes.txt',
  'decks/flags.txt',
  'decks/famous-art.txt',
  'decks/act-it-out.txt',
  'decks/do-it-like.txt',
  'decks/dont-say-it.txt',
  'decks/sounds-only.txt',
  'decks/hum-it.txt',
  'decks/finish-the-quote.txt',
  'decks/animals.txt',
  'decks/food-and-drink.txt',
  'decks/music-stars.txt',
  'decks/famous-people.txt',
  'decks/animated-films.txt',
  'decks/myths-and-monsters.txt',
  'decks/superheroes.txt',
  'decks/places.txt',
  'decks/jobs.txt',
  'decks/board-games-and-toys.txt',
  'decks/around-the-house.txt',
  'decks/christmas.txt',
  'pictures/list.json',
];

/** The first 10 hex digits of the SHA-256. */
async function shortHash(data) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...digest.slice(0, 5)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await Promise.all(FILES.map(async (file) => {
      const response = await fetch(file, { cache: 'reload' });
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      return { file, response, hash: await shortHash(await response.clone().arrayBuffer()) };
    }));
    // Just after an update the server can still give some of the old files, and a wifi with a login page gives that
    // for all of them. Then this fails, the version before it stays, and it is tried again later.
    const all = files.map(({ file, hash }) => `${file} ${hash}\n`).join(''); // the same in tools/update-version.mjs
    if (!CACHE.endsWith(await shortHash(new TextEncoder().encode(all)))) throw new Error('These files are not of one version');
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(({ file, response }) => cache.put(file, response)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim(); // first, as the worker before this one still needs its cache
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE && name !== PICTURES)
      .map((name) => caches.delete(name)));
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  if (url.pathname.startsWith(`${scope.pathname}pictures/`) && url.pathname.endsWith('.webp')) {
    if (!request.headers.has('x-fill')) event.respondWith(picture(request, (work) => event.waitUntil(work)));
    return; // else js/picture-cache.js stores it
  }

  url.search = '';
  url.hash = '';
  if (url.pathname === scope.pathname + 'index.html') url.pathname = scope.pathname;
  const range = request.headers.get('range');
  const answer = respond(request, url.href);
  // A range request (media playback) is answered by slicing the whole file.
  event.respondWith(range ? answer.then((response) => slice(response, range)) : answer);
});

/** What was stored when this version was installed. Other files come from the network. */
async function respond(request, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, { ignoreVary: true });
  if (cached) return cached;
  if (request.mode !== 'navigate') return fetch(request);
  const response = await fetch(request).catch(() => null);
  if (response?.ok || response?.type === 'opaqueredirect') return response;
  return await cache.match(self.registration.scope, { ignoreVary: true }) ?? response ?? Response.error();
}

/** The answer of the network, or what is in the cache if that takes too long or fails. */
async function firstOf(network, cached) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, TIMEOUT_MS); });
  const response = await Promise.race([network.catch(() => null), timeout]);
  clearTimeout(timer);
  return response?.ok ? response : cached;
}

/** A picture is cached for good: its address has its hash in it, `?v=...`, so a changed one is another address. */
async function picture(request, keepAlive) {
  const cache = await caches.open(PICTURES);
  const options = { ignoreVary: true };
  const cached = await cache.match(request.url, options);
  if (cached) return cached;
  const network = fetch(request, { cache: 'no-cache' });
  keepAlive(network.then((response) => keepPicture(cache, request.url, response.clone())).catch(() => {}));
  const older = await cache.match(request.url, { ...options, ignoreSearch: true });
  return older ? firstOf(network, older) : network;
}

/** Only if it is the right one: just after an update, the server can still give the picture from before it. */
async function keepPicture(cache, address, response) {
  const wanted = new URL(address).searchParams.get('v');
  if (response.status !== 200) return;
  if (await shortHash(await response.clone().arrayBuffer()) === wanted) await cache.put(address, response);
}

async function slice(response, range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (response.status !== 200 || !match || (!match[1] && !match[2])) return response;
  const body = await response.blob();
  const size = body.size;
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const headers = new Headers(response.headers);
  headers.delete('Content-Encoding');
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}
