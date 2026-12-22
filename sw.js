// Offline support: network first (so updates show up), cache when offline or slow.
// Other projects can share this github.io origin, so only touch caches with our prefix.
const PREFIX = 'emilys-charades-';
const CACHE = PREFIX + 'v9';
const TIMEOUT_MS = 2000;

// Every file the app needs. Add new decks here.
const FILES = [
  './',
  'css/style.css',
  'js/app.js',
  'js/deck-ui.js',
  'js/decks.js',
  'js/engine.js',
  'js/match.js',
  'js/match-ui.js',
  'js/mix.js',
  'js/mix-ui.js',
  'js/ratings.js',
  'js/storage.js',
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
  'decks/claude-science.txt',
  'decks/claude-tv-shows.txt',
  'decks/claude-video-game-characters.txt',
  'decks/claude-video-games.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (file) => {
      const response = await fetch(file, { cache: 'reload' });
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      await cache.put(file, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  url.search = '';
  url.hash = '';
  if (url.pathname === scope.pathname + 'index.html') url.pathname = scope.pathname;
  const key = url.href;

  // A range request (media playback) is answered by slicing the whole file.
  const range = request.headers.get('range');
  const network = fetch(range ? request.url : request, { cache: 'no-cache' });

  // Keep the cache current, even if this answer arrives after we gave up waiting.
  event.waitUntil(network.then(async (response) => {
    if (response.status !== 200 || response.redirected) return;
    const copy = response.clone();
    const cache = await caches.open(CACHE);
    await cache.put(key, copy);
  }).catch(() => {}));

  const answer = respond(request, key, network);
  event.respondWith(range ? answer.then((response) => slice(response, range)) : answer);
});

async function respond(request, key, network) {
  const cache = await caches.open(CACHE);
  let cached = await cache.match(key, { ignoreVary: true });
  if (!cached && request.mode === 'navigate') {
    cached = await cache.match(self.registration.scope, { ignoreVary: true });
  }
  if (!cached) return network;

  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, TIMEOUT_MS); });
  const response = await Promise.race([network.catch(() => null), timeout]);
  clearTimeout(timer);
  if (response && (response.ok || response.type === 'opaqueredirect')) return response;
  return cached;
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
