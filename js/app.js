// Screens, input, sound and phone features. The rules of a round live in engine.js.
import { createDeckUi, hasDeckScreen } from './deck-ui.js';
import { DECKS_KEY, createDeckStore, wordsOf } from './decks.js';
import { createRound, createTilt, parseDeck } from './engine.js';
import { OWN_GROUP, groupDecks, howOf } from './groups.js';
import { createMatchUi, hasMatchScreens } from './match-ui.js';
import { MIX, cleanMix, drawEvenly, gameKey } from './mix.js';
import { createMixUi, hasMixDialog } from './mix-ui.js';
import { createPhotoDb, createPhotoStore } from './photos.js';
import { PICTURE_CACHE, cleanList, fillCache, pictureUrl } from './picture-cache.js';
import { createPictureLoader } from './picture-loader.js';
import { layOut, picturePath } from './pictures.js';
import { RATED_DECK, createRatings, isRatingsLink } from './ratings.js';
import { createStore } from './storage.js';
import { putLast, wordKey } from './words.js';

const $ = (id) => document.getElementById(id);
const now = () => performance.now();
const ignore = () => {};
/** Runs an optional browser feature; a missing or refused one is never an error. */
const attempt = (fn) => {
  try {
    const result = fn();
    result?.catch?.(ignore);
    return result;
  } catch {
    return undefined;
  }
};

const HINT_DELAY_MS = 700;
const TAP_GUARD_MS = 700;
const FLASH_MS = 350;
const READY_AHEAD = 4; // cards whose pictures are loaded, with the one that is showing

const storage = attempt(() => window.localStorage) ?? null;
const store = createStore(storage);
const ratings = createRatings(storage);
const deckStore = createDeckStore(storage);
const photos = createPhotoStore(createPhotoDb(attempt(() => window.indexedDB)));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const screens = { home: $('home'), game: $('game'), results: $('results') };
if (hasMatchScreens()) Object.assign(screens, { turn: $('turn'), winner: $('winner') });
if (hasDeckScreen()) screens.edit = $('edit');
let view = 'home';
let shownAt = -Infinity;

function show(name) {
  view = name;
  shownAt = now();
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  window.scrollTo(0, 0);
}

// A tap meant for the last word, or a double tap, must not press anything on the screen that just appeared.
const isMeantTap = () => now() - shownAt > TAP_GUARD_MS;

// ---------------------------------------------------------------- light and dark

const themeSwitch = $('theme');
const phoneIsDark = window.matchMedia('(prefers-color-scheme: dark)');
let isDark = false;

function showTheme() {
  isDark = window.setTheme?.(store.getSettings().theme) ?? false; // defined in index.html; missing only if an old copy of it was cached
  themeSwitch.setAttribute('aria-checked', String(isDark));
}

themeSwitch.addEventListener('click', () => {
  store.saveSettings({ theme: isDark ? 'light' : 'dark' });
  showTheme();
});
phoneIsDark.addEventListener?.('change', showTheme);
showTheme();

// ---------------------------------------------------------------- decks

const deckSelect = $('deck');
const startButton = $('start');
let fileDecks = []; // the built-in decks: { id, name, file } and some of { group, how, pictures }
const fileCards = new Map(); // id of a built-in deck -> the cards in its file: { name, detail or null, deckId, picture or null }
let decks = []; // the built-in decks and the own ones
const deckCards = new Map(); // deck id -> its cards, with the changes made on this phone
let loadingDecks = false;

const cardsIn = (deckId) => deckCards.get(deckId) ?? []; // none if it was deleted in another window
const namesIn = (deckId) => cardsIn(deckId).map((card) => card.name);

/** Called when a file has loaded, and after each change to the decks. */
function applyChanges() {
  const data = deckStore.load();
  decks = [...fileDecks, ...data.own.map(({ id, name }) => ({ id, name, group: OWN_GROUP }))];
  deckCards.clear();
  for (const { id } of decks) {
    const words = wordsOf(data, id, fileCards.get(id));
    if (words) deckCards.set(id, words.cards.map((card) => (card.deckId ? card : { ...card, deckId: id })));
  }
}

async function fetchOk(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout?.(15000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

async function loadDecks() {
  if (loadingDecks) return;
  loadingDecks = true;
  updateStart();
  try {
    if (!fileDecks.length) {
      const index = await (await fetchOk('decks/index.json')).json();
      fileDecks = index.filter((deck) => deck && deck.id && deck.name && deck.file);
      applyChanges();
      fillDeckSelect();
    }
    await Promise.all(fileDecks.filter((deck) => !fileCards.has(deck.id)).map(async (deck) => {
      try {
        const cards = parseDeck(await (await fetchOk(`decks/${encodeURIComponent(deck.file)}`)).text());
        if (cards.length) {
          fileCards.set(deck.id, cards.map((card) => ({ ...card, deckId: deck.id, picture: picturePath(deck.pictures, card.name) })));
        }
        applyChanges();
        updateStart();
        deckUi?.refresh();
        if (deck.id === RATED_DECK) useRatingsLink();
      } catch { /* updateStart() below reports a deck that is still missing */ }
    }));
  } catch { /* no deck list: reported below */ }
  loadingDecks = false;
  if (!fileDecks.length) { // the own decks can still be played
    applyChanges();
    fillDeckSelect();
  }
  updateStart();
  deckUi?.refresh();
  if (ratingsLink) $('home-status').textContent = 'The film ratings could not be loaded. Check your connection, then open the link again.';
}

/** After a change made in the editor or in another window. */
function showChangedDecks() {
  if (loadingDecks && !fileDecks.length) return; // it is done when they are here
  applyChanges();
  fillDeckSelect();
  updateStart();
}

window.addEventListener('storage', (event) => {
  if (event.key !== DECKS_KEY && event.key !== null) return;
  showChangedDecks();
  photos.load().then(() => deckUi?.refresh());
});

function fillDeckSelect() {
  if (!decks.length) return;
  deckSelect.replaceChildren(...groupDecks(decks).flatMap(({ name, decks: list }) => {
    const options = list.map((deck) => new Option(deck.name, deck.id));
    if (!name) return options;
    const group = Object.assign(document.createElement('optgroup'), { label: name });
    group.append(...options);
    return [group];
  }));
  const mix = savedMix();
  if (mixUi) deckSelect.add(new Option(mix ? `Mix: ${mix.length} decks` : 'Mix decks…', MIX));
  selectSavedDeck();
  deckSelect.disabled = false;
  showHighScores();
}

/** The decks last mixed that still exist, or null if that is no mix (any more). */
const savedMix = () => cleanMix(store.getSettings().mix, decks.map((deck) => deck.id));

function selectSavedDeck() {
  const saved = store.getSettings().deckId;
  const exists = saved === MIX ? mixUi && savedMix() : decks.some((deck) => deck.id === saved);
  deckSelect.value = exists ? saved : decks[0].id;
}

function updateStart() {
  const chosen = chosenGame();
  const ready = Boolean(chosen) && isLoaded(chosen);
  const failed = !ready && !loadingDecks;
  startButton.disabled = !ready;
  startButton.textContent = ready || failed ? 'Start Game' : 'Loading…';
  const isListMissing = !fileDecks.length && !loadingDecks;
  if (failed || isListMissing) {
    if (!decks.length) deckSelect.replaceChildren(new Option('No decks'));
    let text = 'This deck could not be loaded. Check your connection, or pick another deck.';
    if (!decks.length) text = 'The word decks could not be loaded. Check your connection.';
    else if (isListMissing) text = 'Only your own decks could be loaded. Check your connection.';
    else if (isMix(chosen)) text = 'A deck of this mix could not be loaded. Check your connection.';
    $('deck-error-text').textContent = text;
  }
  $('deck-error').hidden = !failed && !isListMissing;
  showHow(chosen);
  mixUi?.update(isMix(chosen));
  matchUi?.update(fileDecks.length > 0);
}

function showHow(chosen) {
  const how = $('deck-how');
  if (how) how.textContent = chosen?.how ?? ''; // missing only if an old copy of index.html was cached
}

// ---------------------------------------------------------------- pictures

let pictureList = null; // pictures/list.json: which version of each picture there is, for its address

const pictures = createPictureLoader({
  hasPicture: (card) => Boolean(card.picture) || photos.has(card.deckId, card.name),
  urlOf: pictureOf,
});

/** The address of the picture of a card, or null: the photo that was added here, or the one that comes with the deck. */
async function pictureOf({ deckId, name, picture }) {
  const photo = photos.has(deckId, name) ? await photos.url(deckId, name) : null;
  return photo ?? (picture && pictureUrl(picture, pictureList));
}

/** Gets all pictures for offline play, in the background. What is missing after that comes when it is played. */
async function keepPictures() {
  if (!pictureList || !window.caches || !('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  await registration.update().catch(ignore);
  await isActive(registration.installing ?? registration.waiting); // an old one would store all of them for nothing
  const cache = await window.caches.open(PICTURE_CACHE);
  await fillCache({ list: pictureList, cache, base: location.href, mayFetch: !navigator.connection?.saveData });
}

const isActive = (worker) => new Promise((resolve) => {
  const check = () => { if (!worker || ['activated', 'redundant'].includes(worker.state)) resolve(); };
  worker?.addEventListener('statechange', check);
  check();
});

let isKeeping = false;
async function loadPictures() {
  if (isKeeping) return;
  isKeeping = true;
  try {
    pictureList = cleanList(await (await fetchOk('pictures/list.json')).json()) ?? pictureList;
    await keepPictures();
  } catch { /* offline: it goes on the next time */ }
  isKeeping = false;
}
window.addEventListener('online', loadPictures);

// ---------------------------------------------------------------- film ratings

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.6l3.2 6.6 7.2 1-5.2 5.1 1.2 7.2-6.4-3.4-6.4 3.4 1.2-7.2L1.6 9.2l7.2-1z"/></svg>';
let ratingsLink = null; // waits here until the deck is loaded

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });

function ratingPill(rating) {
  const pill = element('span', 'rating', rating.toFixed(1));
  pill.insertAdjacentHTML('afterbegin', STAR);
  return pill;
}

/** Takes a ratings link out of the address, so it is used once. True if there was one. */
function takeRatingsLink(state) {
  if (!isRatingsLink(location.hash)) return false;
  ratingsLink = location.hash;
  attempt(() => history.replaceState(state, '', location.pathname + location.search));
  if (fileCards.has(RATED_DECK)) useRatingsLink();
  else loadDecks();
  return true;
}

function useRatingsLink() {
  if (!ratingsLink) return;
  // The link fits the file. What was changed on this phone does not matter: the ratings go by name.
  const loaded = ratings.useLink(ratingsLink, fileCards.get(RATED_DECK).map((card) => card.name));
  ratingsLink = null;
  $('home-status').textContent = loaded
    ? 'Film ratings loaded for Claude Movies.'
    : 'These ratings are for another version of the deck.';
  showCredit();
}

function showCredit() {
  const credit = $('credit');
  if (credit) credit.hidden = !chosenGame()?.deckIds.some(ratings.has); // missing only if an old copy of index.html was cached
}

// ---------------------------------------------------------------- sound

const sound = (() => {
  const names = ['correct', 'pass', 'tick'];
  const files = {};
  const buffers = {};
  const playing = new Map(); // source -> name
  let context = null;

  const download = (name) => fetch(`sounds/${name}.mp3`)
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .catch(() => null);

  async function prepare(name) {
    const data = await (files[name] ?? download(name));
    files[name] = undefined; // decoding empties the data, and a failed download may be retried
    if (data) buffers[name] = await context.decodeAudioData(data);
  }

  return {
    preload() { for (const name of names) files[name] = download(name); },
    /** Must run inside a tap. Safe to call again. */
    unlock() {
      attempt(() => {
        context ??= new (window.AudioContext || window.webkitAudioContext)();
        attempt(() => context.resume());
        for (const name of names) if (!buffers[name]) prepare(name).catch(ignore);
      });
    },
    play(name) {
      attempt(() => {
        if (!context || !buffers[name]) return;
        if (context.state !== 'running') {
          attempt(() => context.resume());
          return;
        }
        const source = context.createBufferSource();
        source.buffer = buffers[name];
        source.connect(context.destination);
        source.onended = () => playing.delete(source);
        playing.set(source, name);
        source.start();
      });
    },
    stop(name) {
      for (const [source, playingName] of playing) {
        if (name && playingName !== name) continue;
        playing.delete(source);
        attempt(() => source.stop());
      }
    },
  };
})();

// ---------------------------------------------------------------- screen wake lock

const wake = (() => {
  let wanted = false;
  let lock = null;
  async function request() {
    if (!wanted || document.hidden || !navigator.wakeLock || (lock && !lock.released)) return;
    try {
      const fresh = await navigator.wakeLock.request('screen');
      if (wanted && (!lock || lock.released)) lock = fresh;
      else fresh.release().catch(ignore);
    } catch { /* refused: the game still works */ }
  }
  return {
    request,
    on() { wanted = true; request(); },
    off() {
      wanted = false;
      attempt(() => lock?.release());
      lock = null;
    },
  };
})();

// ---------------------------------------------------------------- fullscreen and landscape

let inFullscreen = false;
let visibilityChangedAt = -Infinity;

function enterFullscreen() {
  const root = document.documentElement;
  const lockLandscape = () => attempt(() => screen.orientation.lock('landscape'));
  if (!document.fullscreenElement && root.requestFullscreen && !window.matchMedia('(display-mode: fullscreen)').matches) {
    attempt(() => root.requestFullscreen({ navigationUI: 'hide' }).then(() => {
      if (view === 'home' && !starting) leaveFullscreen(); // already quit
      else lockLandscape();
    }, lockLandscape));
  } else {
    lockLandscape();
  }
}

function leaveFullscreen() {
  inFullscreen = false; // our own exit is not a back press
  attempt(() => screen.orientation.unlock());
  if (document.fullscreenElement) attempt(() => document.exitFullscreen());
}

// Android's back button leaves fullscreen first and the page gets no other sign of it.
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) {
    inFullscreen = view !== 'home' || starting;
    return;
  }
  if (!inFullscreen) return;
  inFullscreen = false;
  if (view === 'game' && !isPaused()) {
    onBack();
    return;
  }
  // Switching away can also end fullscreen. Wait to see that the page stayed visible before going home.
  const leftAt = now();
  setTimeout(() => {
    if (!document.hidden && visibilityChangedAt < leftAt - 1000 && !document.fullscreenElement) onBack();
  }, 400);
});

// ---------------------------------------------------------------- back button

let backAt = -Infinity;

function onBack() {
  if (now() - backAt < 500) return; // the same press reported twice
  backAt = now();
  const dialog = document.querySelector('dialog[open]');
  if (view !== 'home' && dialog) dialog.close(); // on browsers where a dialog does not close itself
  else if (view === 'game' && !isPaused()) pauseRound();
  else if (view === 'edit' && deckUi.back()) return; // from a deck to the list of decks
  else if (view !== 'home') goHome();
}

// Away from home there is exactly one extra history entry, taken off again on the way home.
// CloseWatcher, where it exists, gets the back press before the history does.
const backGuard = (() => {
  let wanted = false;
  let onGuard = Boolean(history.state?.guard); // true after a reload during a round
  let popping = false;
  let watcher = null;

  function sync() {
    if (wanted && !watcher && 'CloseWatcher' in window) {
      attempt(() => {
        watcher = new window.CloseWatcher();
        watcher.onclose = () => {
          watcher = null;
          onBack();
          sync();
        };
      });
    } else if (!wanted && watcher) {
      watcher.destroy();
      watcher = null;
    }
    if (popping) return;
    if (wanted && !onGuard) {
      history.pushState({ guard: true }, '');
      onGuard = true;
    } else if (!wanted && onGuard) {
      popping = true;
      history.back();
    }
  }

  // A ratings link opened while the app is running adds a history entry. It is not a back press:
  // the new entry takes the place of the one we were on, and is a guard if that was one.
  const tookLink = () => takeRatingsLink(onGuard ? { guard: true } : null);
  window.addEventListener('hashchange', tookLink);

  window.addEventListener('popstate', (event) => {
    if (tookLink()) return;
    const wasOnGuard = onGuard;
    onGuard = Boolean(event.state?.guard);
    if (popping) popping = false;
    else if (!onGuard || wasOnGuard) onBack(); // from one guard to another: a link had added the second
    sync();
  });

  return {
    sync,
    tookLink,
    arm() { wanted = true; sync(); },
    disarm() { wanted = false; sync(); },
  };
})();

// ---------------------------------------------------------------- the big word

const wordBox = $('word-box');
const hudEl = wordBox.parentElement;
const cardEl = $('card'); // the picture, the word and the small text under it, moved as one
const textEl = element('div', 'card-text', ''); // the word and the small text, sized as one
const wordEl = $('word');
const detailEl = $('detail');
textEl.append(wordEl, detailEl);
cardEl.append(textEl);
let pictureEl = null; // the box around the <img> of the card, or null
let wordAnimations = [];
let ghost = null;

function fitWord() {
  if (!wordBox.clientWidth || !wordBox.clientHeight || !wordEl.textContent) return;
  if (pictureEl && fitPicture()) return;
  setPicture(null); // there is none, or no room for it
  fitText();
}

/** Largest font size at which the word and its detail both fit in the box. */
function fitText() {
  const width = wordBox.clientWidth;
  const height = wordBox.clientHeight;
  const fits = (size) => {
    cardEl.style.fontSize = `${size}px`;
    return cardEl.scrollWidth <= width && cardEl.offsetHeight <= height;
  };
  const largest = () => {
    let low = 8;
    let high = Math.min(260, Math.floor(height * 0.85));
    if (!fits(low)) return 0;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  cardEl.classList.remove('break', 'beside');
  let size = largest();
  if (detailEl.classList.contains('has-rating')) {
    // The rating goes under the detail, or beside it where that leaves room for a clearly bigger word.
    const under = size;
    cardEl.classList.add('beside');
    size = largest();
    if (size < under * 1.12) {
      cardEl.classList.remove('beside');
      size = under;
    }
  }
  if (size < 14) { // one enormous word: allow it to wrap anywhere
    cardEl.classList.add('break');
    size = largest() || 8;
  }
  cardEl.style.fontSize = `${size}px`;
}

const COLUMN = 168; // px, room for the timer beside the pause button
const PICTURE_GAP = 12;

/** The picture as large as possible, with the text beside or under it. False if there is no room for it. */
function fitPicture() {
  const image = pictureEl.querySelector('img');
  const { style } = textEl;
  const heightOf = (width, size) => {
    style.width = `${width}px`;
    style.fontSize = `${size}px`;
    return textEl.scrollWidth > Math.ceil(width) ? Infinity : textEl.offsetHeight;
  };
  const short = Math.min(window.innerWidth, window.innerHeight);
  cardEl.classList.remove('break', 'beside');
  Object.assign(style, { left: '', top: '' });
  const place = () => layOut({
    width: wordBox.clientWidth,
    height: wordBox.clientHeight,
    ratio: image.naturalWidth / image.naturalHeight,
    top: $('timer').parentElement.offsetHeight + 4,
    bottom: scoreEl.parentElement.offsetHeight + 6,
    column: COLUMN,
    gap: PICTURE_GAP,
    size: Math.min(40, Math.max(24, Math.round(short * 0.085))), // can be read from about two metres
    maxSize: Math.max(24, Math.round(short * 0.16)),
    heightOf,
  });
  let layout = place();
  if (!layout) { // one enormous word: allow it to wrap anywhere
    cardEl.classList.add('break');
    layout = place();
  }
  if (!layout) return false;
  const px = (rect) => Object.fromEntries(Object.entries(rect).map(([side, value]) => [side, `${value}px`]));
  Object.assign(pictureEl.style, px(layout.picture));
  Object.assign(style, { ...px(layout.text), height: '', fontSize: `${layout.size}px` });
  const isBeside = layout.side === 'beside';
  hudEl.classList.toggle('text-beside', isBeside);
  hudEl.style.setProperty('--column', isBeside ? `${layout.text.width}px` : '');
  return true;
}

/** Gives the card a picture, or takes it away: then it is a normal word card. */
function setPicture(image) {
  if (!image && !pictureEl) return;
  pictureEl?.remove();
  pictureEl = null;
  if (image) {
    pictureEl = element('div', 'picture', '');
    pictureEl.append(image, element('span', 'tint', ''));
    cardEl.prepend(pictureEl);
    cardEl.style.fontSize = '';
  } else {
    textEl.removeAttribute('style');
    hudEl.classList.remove('text-beside');
  }
  hudEl.classList.toggle('with-picture', Boolean(image));
  cardEl.classList.toggle('has-picture', Boolean(image));
}

function stopWordAnimation() {
  for (const animation of wordAnimations) animation.cancel();
  wordAnimations = [];
  ghost?.remove();
  ghost = null;
}

/** A copy of the card at the same place. It takes the picture along: a copied one could be empty at first. */
function copyCard() {
  const copy = cardEl.cloneNode(true);
  for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.querySelector('img')?.replaceWith(pictureEl.querySelector('img'));
  const { left, top, width, height } = cardEl.getBoundingClientRect();
  const hud = hudEl.getBoundingClientRect();
  Object.assign(copy.style, {
    left: `${left - hud.left}px`, top: `${top - hud.top}px`, right: 'auto', bottom: 'auto', width: `${width}px`, height: `${height}px`, translate: 'none',
  });
  return copy;
}

/** The real card holds the new word at once; only a copy of the old one slides away. */
function showWord({ text, detail, rating, image }, slide) {
  stopWordAnimation();
  const animate = slide && !reducedMotion.matches && typeof cardEl.animate === 'function';
  if (animate) {
    ghost = copyCard();
    hudEl.append(ghost);
  }
  wordEl.textContent = text;
  detailEl.textContent = (detail ?? '').replace(/ ([·/]) /g, '\u00A0$1 '); // no line starts with a separator
  detailEl.classList.toggle('has-rating', Boolean(rating));
  if (rating) {
    const pill = ratingPill(rating);
    pill.append(element('small', '', 'IMDb'));
    detailEl.append(pill);
  }
  setPicture(image ?? null);
  fitWord();
  if (!animate) return;
  const timing = { duration: 260, easing: 'ease-out' };
  const leaving = ghost;
  const out = leaving.animate([{ transform: 'none' }, { transform: 'translateX(100vw)' }], { ...timing, fill: 'forwards' });
  out.onfinish = () => leaving.remove();
  wordAnimations = [out, cardEl.animate([{ transform: 'translateX(-100vw)' }, { transform: 'none' }], timing)];
}

if ('ResizeObserver' in window) new ResizeObserver(fitWord).observe(wordBox);
else window.addEventListener('resize', fitWord);
document.fonts?.ready.then(fitWord);

// ---------------------------------------------------------------- flash and buzz

const flashEl = $('flash'); // behind the word, so the next word can be read at once
const BUZZ = { correct: 80, skip: [40, 60, 40] };
let flashes = [];

function buzz(kind) {
  attempt(() => navigator.vibrate?.(BUZZ[kind]));
}

function showFlash(kind) {
  stopFlash();
  flashEl.className = `flash is-${kind}`;
  // A picture covers most of that colour, so it gets a layer of it too.
  const tints = [...hudEl.querySelectorAll('.tint')];
  for (const tint of tints) tint.className = `tint is-${kind}`;
  attempt(() => {
    const isSteady = isDark || reducedMotion.matches;
    for (const tint of tints) flashes.push(tint.animate({ opacity: isSteady ? [0.5, 0.5] : [0.6, 0.6, 0] }, FLASH_MS));
    if (isDark) {
      // Light text can't be read on the bright colour, nor dark text on a half faded one:
      // the text is dark while the colour is full, and both end at the same moment.
      const ink = getComputedStyle(flashEl).getPropertyValue('--ink').trim();
      flashes.push(flashEl.animate({ opacity: [1, 1] }, FLASH_MS), $('stage').animate({ color: [ink, ink] }, FLASH_MS));
    } else {
      flashes.push(flashEl.animate(reducedMotion.matches ? { opacity: [0.6, 0.6] } : { opacity: [1, 1, 0] }, FLASH_MS));
    }
  });
}

function stopFlash() {
  for (const animation of flashes) animation.cancel();
  flashes = [];
}

function stopFlashAndBuzz() {
  stopFlash();
  attempt(() => navigator.vibrate?.(0));
}

// ---------------------------------------------------------------- tilt

const isApple = /iP(hone|ad|od)/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const tilt = createTilt();
let tiltSeenAt = -Infinity;
let unarmedSince = null;

function onMotion(event) {
  const z = event.accelerationIncludingGravity?.z;
  if (!round || isPaused() || !Number.isFinite(z)) return;
  const time = now();
  tiltSeenAt = time;
  const gesture = tilt.sample(isApple ? -z : z, time);
  if (gesture) act(gesture);
}

function resetTilt() {
  tilt.reset();
  tiltSeenAt = -Infinity;
  unarmedSince = null;
}

function updateHint(time) {
  const waiting = time - tiltSeenAt < 1000 && !tilt.armed;
  if (!waiting) unarmedSince = null;
  else unarmedSince ??= time;
  $('tilt-hint').hidden = !(waiting && time - unarmedSince > HINT_DELAY_MS);
}

// ---------------------------------------------------------------- a round

const timerEl = $('timer');
const scoreEl = $('score');
let round = null;
let dealt = []; // the cards of the round, in the order in which they come up
let finished = null; // what the "Deck finished!" dialog is about: { game, turn }
let game = null; // what the round is played with, see gameOf()
let matchTurn = null; // the turn of the match that the round is, or null for a normal round
let recap = []; // every word shown: { card, mark, miss }, see MARKS; `miss` is the mark if it is not correct
const lastRecaps = new Map(); // deck id -> recap of the latest round with that deck since the app was opened
let frame = 0;
let starting = null; // an object of its own for each start, while the phone asks about the tilt sensor
let shown = {};

const isPaused = () => Boolean(round?.state.paused);

/**
 * What a round is played with: one deck or a mix. High scores are kept under `key`.
 * Decks that do not exist (any more) are left out; null if there are no others.
 */
function gameOf(deckIds, seconds) {
  const found = decks.filter((deck) => deckIds.includes(deck.id));
  if (!found.length) return null;
  const ids = found.map((deck) => deck.id);
  const isOne = found.length === 1;
  return {
    key: gameKey(ids),
    name: isOne ? found[0].name : `Mix of ${found.length} decks`,
    nameInText: isOne ? found[0].name : `this mix of ${found.length} decks`,
    how: howOf(found),
    deckIds: ids,
    seconds,
  };
}

const isMix = (wanted) => wanted?.deckIds.length > 1;

/** The deck or mix and the time chosen on home. */
function chosenGame() {
  const deckIds = deckSelect.value === MIX ? savedMix() ?? [] : [deckSelect.value];
  return gameOf(deckIds, store.getSettings().seconds);
}

const isLoaded = ({ deckIds }) => deckIds.every((id) => deckCards.has(id));

/** In a mix, a name can be in it more than once: see drawEvenly(). */
function cardsLeft({ deckIds }) {
  return deckIds.flatMap((deckId) => {
    const unseen = new Set(store.unseen(deckId, namesIn(deckId)));
    return cardsIn(deckId).filter((card) => unseen.has(card.name));
  });
}

/** `turn` is given if the round is a turn of the match. */
function startGame(wanted, turn = null) {
  if (!wanted || !isLoaded(wanted) || starting || view === 'game') return;
  const cards = cardsLeft(wanted);
  if (cards.length) {
    beginRound(wanted, turn, cards);
    return;
  }
  if (!wanted.deckIds.some((id) => cardsIn(id).length)) {
    showNoWords(wanted);
    return;
  }
  finished = { game: wanted, turn };
  $('finished-title').textContent = isMix(wanted) ? 'Mix finished!' : 'Deck finished!';
  $('finished-deck').textContent = wanted.nameInText;
  const ask = $('finished-ask'); // missing only if an old copy of index.html was cached
  if (ask) ask.textContent = isMix(wanted) ? 'Reset these decks and play them again?' : 'Reset this deck and play it again?';
  openDialog('finished-dialog');
}

/** Every word was removed from the deck, or it is a new one. */
function showNoWords(wanted) {
  const text = isMix(wanted) ? 'The decks in this mix have no words.' : `${wanted.name} has no words.`;
  if (!deckUi) { // an old copy of index.html was cached
    $('home-status').textContent = text;
    return;
  }
  $('empty-text').textContent = text;
  $('empty-edit').onclick = () => {
    $('empty-dialog').close();
    deckUi.open(isMix(wanted) ? null : wanted.deckIds[0]);
  };
  openDialog('empty-dialog');
}

const isMissed = (entry) => entry.mark !== 'correct';
const keyOf = (card) => wordKey(card.name);

/**
 * Words shown but not guessed in the latest round with a deck come up last, not straight away again.
 * In a match, the words already shown in it come even after those.
 */
function deal({ deckIds }, turn, cards) {
  const missed = new Set(deckIds.flatMap((id) => lastRecaps.get(id) ?? []).filter(isMissed)
    .map((entry) => keyOf(entry.card)));
  const draw = (part) => putLast(part, (card) => missed.has(keyOf(card)), (half) => drawEvenly(half));
  return turn === null ? draw(cards) : matchUi.order(cards, draw);
}

/** Everything that needs the tap itself happens before the first await. */
async function beginRound(wanted, turn, cards) {
  const start = starting = {};
  sound.unlock();
  const askTilt = window.DeviceMotionEvent?.requestPermission;
  const permission = typeof askTilt === 'function'
    ? attempt(() => askTilt.call(window.DeviceMotionEvent))
    : null;
  enterFullscreen();
  if (permission) await permission.catch(ignore);
  if (starting !== start) return; // gone to the menu in the meantime
  starting = null;

  game = wanted;
  matchTurn = turn;
  recap = [];
  dealt = deal(game, matchTurn, cards);
  pictures.prepare(dealt.slice(0, READY_AHEAD));
  round = createRound({ words: dealt, durationMs: game.seconds * 1000 });
  shown = {};
  resetTilt();
  $('pause-overlay').hidden = true;
  $('stage').inert = false;
  $('home-status').textContent = '';
  show('game');
  backGuard.arm();
  wake.on();
  window.addEventListener('devicemotion', onMotion);
  handle(round.start(now()));
  if (document.hidden) pauseRound();
  else runLoop();
}

function runLoop() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    if (!round || isPaused()) return;
    const time = now();
    handle(round.tick(time));
    if (!round) return;
    updateHint(time);
    runLoop();
  });
}

function act(kind) {
  if (view !== 'game' || !round || isPaused()) return;
  handle(round[kind](now()));
}

/** Applies what the engine reports, then draws its current state. */
function handle(events) {
  let ended = null;
  let action = null;
  for (const event of events) {
    if (event.type === 'word') {
      recap.push({ card: event.word, mark: null, miss: null });
      for (const deckId of game.deckIds) lastRecaps.set(deckId, recap);
      if (matchTurn !== null) matchUi.wordShown(event.word.name);
    } else if (event.type === 'correct' || event.type === 'skip') {
      action = event.type;
      Object.assign(recap.at(-1), { mark: action, miss: 'skip' });
      if (action === 'correct') store.markSeen(event.word.deckId, event.word.name);
      sound.play(action === 'correct' ? 'correct' : 'pass');
      if (action === 'correct') bumpScore();
    } else if (event.type === 'tick') {
      sound.stop('tick');
      sound.play('tick');
    } else if (event.type === 'end') ended = event.reason;
  }
  if (ended) endRound(ended);
  else draw();
  if (action) {
    buzz(action); // also for the word that ends the round
    if (!ended) showFlash(action);
  }
}

function draw() {
  const state = round.state;
  const counting = state.phase === 'countdown';
  const card = state.word;
  const text = counting ? state.countdownLabel : card?.name;
  const key = counting ? `countdown ${text}` : `word ${state.wordIndex}`;
  if (text && shown.key !== key) {
    shown.key = key;
    if (counting) showWord({ text }, false);
    else showCard(card, state.wordIndex);
  }
  if (shown.seconds !== state.secondsLeft) {
    shown.seconds = state.secondsLeft;
    timerEl.textContent = `Time: ${state.secondsLeft}`;
    timerEl.classList.toggle('low', !counting && state.secondsLeft <= 5);
  }
  if (shown.score !== state.score) {
    shown.score = state.score;
    scoreEl.textContent = `Score: ${state.score}`;
  }
}

function showCard(card, index) {
  pictures.prepare(dealt.slice(index, index + READY_AHEAD));
  const { name: text, detail, deckId } = card;
  showWord({ text, detail, rating: ratings.get(deckId, text), image: pictures.get(card) }, true);
  pictures.whenReady(card, (image) => {
    if (!round || dealt[round.state.wordIndex] !== card) return;
    setPicture(image);
    fitWord();
  });
}

function bumpScore() {
  if (reducedMotion.matches) return;
  scoreEl.animate?.([{ transform: 'none' }, { transform: 'scale(1.35)' }, { transform: 'none' }], 200);
}

function pauseRound() {
  if (view !== 'game' || !round || isPaused()) return;
  handle(round.pause(now()));
  if (!round) return; // the time ran out just before the pause
  cancelAnimationFrame(frame);
  sound.stop();
  stopFlashAndBuzz();
  $('tilt-hint').hidden = true;
  $('stage').inert = true;
  $('pause-overlay').hidden = false;
  $('resume').focus({ preventScroll: true });
}

function resumeRound() {
  if (!round || !isPaused()) return;
  sound.unlock();
  enterFullscreen();
  $('pause-overlay').hidden = true;
  $('stage').inert = false;
  resetTilt();
  wake.request();
  handle(round.resume(now()));
  if (round) runLoop();
}

function stopRound() {
  round = null;
  cancelAnimationFrame(frame);
  window.removeEventListener('devicemotion', onMotion);
  resetTilt();
  stopWordAnimation();
  stopFlashAndBuzz();
  wordEl.textContent = '';
  detailEl.textContent = '';
  setPicture(null);
  pictures.prepare([]);
  wake.off();
  $('tilt-hint').hidden = true;
  $('pause-overlay').hidden = true;
  $('stage').inert = false;
}

// ---------------------------------------------------------------- results

let endReason = null;
let recordsBefore = null; // the records this round had to beat

function endRound(reason) {
  endReason = reason;
  recordsBefore = store.getRecords(game.key, game.seconds);
  stopRound();
  sound.stop('tick');
  $('again').textContent = 'Play Again';
  if ($('result-board')) $('result-board').hidden = matchTurn === null; // missing only if an old copy of index.html was cached
  screens.results.classList.toggle('in-match', matchTurn !== null);
  saveAndShowScore();
  $('recap').replaceChildren(...recap.map(recapItem));
  ($('recap-panel') ?? $('recap')).hidden = !recap.length; // no panel only if an old copy of index.html was cached
  announceMark('');
  show('results');
  $('recap').scrollTop = 0;
  $('result-message').focus({ preventScroll: true });
}

/** Works out the whole result from the marks, so it can run again after each change of a mark. */
function saveAndShowScore() {
  const score = recap.filter((entry) => entry.mark === 'correct').length;
  const { best, bestEver } = store.submitScore(game.key, game.seconds, score, recordsBefore);
  const isHigh = best === 'new';
  let message = "Incredible! You're a star! 🌟\nYour amazing score is:";
  if (isHigh) message = 'NEW HIGH SCORE!';
  else if (score === 0) message = 'A valiant effort!\nYour score was:';
  else if (score < 10) message = 'Nice one!\nYour final score is:';
  else if (score < 20) message = 'Wow, great job!\nYour score:';
  $('result-message').textContent = message;
  $('result-score').textContent = String(score);
  const notes = [];
  if (best === 'first') notes.push(`First high score for ${game.nameInText} at ${game.seconds} seconds.`);
  else if (!best && recordsBefore.best) notes.push(`Score to beat: ${recordsBefore.best}`);
  if (bestEver && recordsBefore.bestEver) notes.push('Your best ever!');
  const left = new Set(cardsLeft(game).map(keyOf));
  if (!left.size) notes.push(`That's every word in this ${isMix(game) ? 'mix' : 'deck'}!`);
  else if (endReason === 'words') notes.push(wordsLeftNote(left));
  $('result-note').textContent = notes.join('\n');
  screens.results.classList.toggle('is-high', isHigh);
  if (matchTurn !== null) matchUi.showScore(matchTurn, score);
  return score;
}

/** Every word was shown. Those left were skipped, or a mix has another word of the same name in a second deck. */
function wordsLeftNote(left) {
  const skipped = new Set(recap.filter(isMissed).map((entry) => keyOf(entry.card)));
  const isOne = left.size === 1;
  if ([...left].every((key) => skipped.has(key))) {
    return isOne ? 'Only the word you skipped is left.' : `Only the ${left.size} words you skipped are left.`;
  }
  return isOne ? 'Only 1 word is left.' : `Only ${left.size} words are left.`;
}

const MARKS = {
  correct: ['Correct', 'is-correct'],
  skip: ['Skipped', 'is-skip'],
  null: ['Time ran out', 'is-time'],
};

function recapItem(entry) {
  const { name, detail, deckId } = entry.card;
  const row = element('button', 'recap-item', '');
  row.type = 'button';
  pictureOf(entry.card).then((url) => {
    if (!url) return;
    const image = Object.assign(element('img', 'recap-picture', ''), { alt: '', decoding: 'async', draggable: false });
    image.onerror = () => {
      image.remove();
      row.classList.remove('has-picture');
    };
    image.src = url;
    row.prepend(image);
    row.classList.add('has-picture');
  });
  row.append(element('span', 'recap-word', name));
  const rating = ratings.get(deckId, name);
  if (detail || rating) row.append(element('span', 'recap-detail', detail ?? ''));
  if (rating) row.lastChild.prepend(ratingPill(rating));
  const markEl = element('span', '', '');
  row.append(markEl);
  const showMark = () => {
    const [label, colour] = MARKS[entry.mark];
    markEl.textContent = label;
    markEl.className = `recap-mark ${colour}${entry.miss ? '' : ' was-time'}`;
    return label;
  };
  showMark();
  row.addEventListener('click', () => {
    if (starting || !isMeantTap()) return;
    entry.mark = entry.mark === 'correct' ? entry.miss : 'correct';
    if (entry.mark === 'correct') store.markSeen(deckId, name);
    else store.unmarkSeen(deckId, name);
    const label = showMark();
    announceMark(`${name}: ${label}. Score: ${saveAndShowScore()}`);
  });
  const item = element('li', '', '');
  item.append(row);
  return item;
}

function announceMark(text) {
  const status = $('recap-status');
  if (status) status.textContent = text; // missing only if an old copy of index.html was cached
}

function playAgain() {
  if (!isMeantTap()) return;
  if (matchTurn !== null) matchUi.showNext();
  else if ($('menu')) startGame(game);
  else goHome(); // an old copy of index.html was cached, with no other way to the menu
}

function goHome() {
  starting = null;
  stopRound();
  sound.stop();
  leaveFullscreen();
  showHighScores();
  matchUi?.update(fileDecks.length > 0);
  show('home');
  backGuard.disarm();
}

// ---------------------------------------------------------------- a mix of decks

const mixUi = hasMixDialog() ? createMixUi({
  decks: () => decks,
  savedMix,
  /** The keys of the words that can still come up, or null if the deck is not loaded. */
  wordsLeft: (deckId) => (deckCards.has(deckId) ? cardsLeft({ deckIds: [deckId] }).map(keyOf) : null),
  isLoading: () => loadingDecks,
  openDialog,
  choose(mix) {
    store.saveSettings({ deckId: MIX, mix });
    fillDeckSelect();
    updateStart();
  },
}) : null;

// ---------------------------------------------------------------- editing the decks

const deckUi = hasDeckScreen() ? createDeckUi(deckStore, {
  fileDecks: () => fileDecks,
  fileCards: (deckId) => fileCards.get(deckId),
  isLoading: () => loadingDecks,
  loadDecks,
  openDialog,
  goHome,
  photos,
  changed: showChangedDecks,
  wordAdded: (deckId, name) => store.unmarkSeen(deckId, name),
  deckDeleted: (deckId) => store.forgetDeck(deckId),
  show() {
    show('edit');
    backGuard.arm();
  },
}) : null;

// ---------------------------------------------------------------- a match

function deckState(wanted) {
  if (isLoaded(wanted)) return 'ready';
  return loadingDecks ? 'loading' : 'failed';
}

const matchUi = hasMatchScreens() ? createMatchUi(storage, {
  chosenGame,
  gameOf,
  deckState,
  loadDecks,
  openDialog,
  goHome,
  isMeantTap,
  startTurn: startGame,
  show(name) {
    show(name);
    backGuard.arm();
  },
}) : null;

// ---------------------------------------------------------------- game input

for (const [id, kind] of [['skip-zone', 'skip'], ['correct-zone', 'correct']]) {
  const zone = $(id);
  let usesPointer = false;
  zone.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    usesPointer = true;
    act(kind);
  });
  // The click that follows a touch is ignored; one from a keyboard or screen reader counts.
  zone.addEventListener('click', (event) => {
    if (event.detail === 0 || !usesPointer) act(kind);
  });
}
screens.game.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', (event) => {
  if (view !== 'game' || isPaused()) return;
  const kind = { ArrowUp: 'skip', ArrowDown: 'correct' }[event.key];
  if (kind || event.repeat) event.preventDefault(); // a held key counts once
  if (kind && !event.repeat) act(kind);
});

$('pause').addEventListener('click', pauseRound);
$('resume').addEventListener('click', resumeRound);
$('quit').addEventListener('click', goHome);
$('again').addEventListener('click', playAgain);
$('menu')?.addEventListener('click', () => {
  if (isMeantTap()) goHome();
});

document.addEventListener('visibilitychange', () => {
  visibilityChangedAt = now();
  if (document.hidden) pauseRound();
  else wake.request();
});

// ---------------------------------------------------------------- home

/** The score for the chosen deck or mix and the time. Blank until the deck list is here. */
function showHighScores() {
  const chosen = chosenGame();
  const best = chosen ? store.getBest(chosen.key, chosen.seconds) : 0;
  if (decks.length) $('high-score').textContent = best ? `High Score: ${best}` : 'No score yet';
  const bestEver = store.getHighScore();
  $('best-ever').textContent = `Best ever: ${bestEver}`;
  $('best-ever').hidden = !bestEver;
  showCredit();
}

function openDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

startButton.addEventListener('click', () => startGame(chosenGame()));
$('how').addEventListener('click', () => openDialog('how-dialog'));
$('reset').addEventListener('click', () => openDialog('reset-dialog'));
$('reset-yes').addEventListener('click', () => {
  store.resetSeen();
  $('reset-dialog').close();
  $('home-status').textContent = 'Done! All words can come up again.';
});
$('finished-yes').addEventListener('click', () => {
  $('finished-dialog').close();
  for (const deckId of finished.game.deckIds) store.resetSeen(deckId, namesIn(deckId));
  startGame(finished.game, finished.turn);
});
$('deck-retry').addEventListener('click', loadDecks);
deckSelect.addEventListener('change', () => {
  if (deckSelect.value === MIX && !savedMix()) {
    selectSavedDeck(); // the earlier choice stays until a mix is made
    mixUi.open();
    return;
  }
  store.saveSettings({ deckId: deckSelect.value });
  updateStart();
  showHighScores();
});

for (const radio of document.querySelectorAll('input[name="seconds"]')) {
  radio.checked = Number(radio.value) === store.getSettings().seconds;
  radio.addEventListener('change', () => {
    store.saveSettings({ seconds: Number(radio.value) });
    showHighScores();
  });
}

const installButton = $('install');
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
window.addEventListener('appinstalled', () => { installButton.hidden = true; });
installButton.addEventListener('click', () => {
  installButton.hidden = true; // a prompt can be used only once
  attempt(() => installPrompt?.prompt());
  installPrompt = null;
});

showHighScores();
backGuard.tookLink();
backGuard.sync();
sound.preload();
photos.load().then(() => deckUi?.refresh());
if ('serviceWorker' in navigator) attempt(() => navigator.serviceWorker.register('sw.js'));
loadDecks().then(loadPictures);
