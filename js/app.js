// The screens, a round with its input, and the phone features. The rules of a round live in engine.js.
import * as cardView from './card-view.js';
import { createDeckUi, hasDeckScreen } from './deck-ui.js';
import { DECKS_KEY, createDeckStore, wordsOf } from './decks.js';
import { $, attempt, ignore, keepData, now, reducedMotion } from './dom.js';
import { createRound, createTilt, parseDeck } from './engine.js';
import { OWN_GROUP, groupDecks, howOf, labelsOf } from './groups.js';
import { createMatchUi, hasMatchScreens } from './match-ui.js';
import { MIX, cleanMix, drawEvenly, gameKey, isMix } from './mix.js';
import { createMixUi, hasMixDialog } from './mix-ui.js';
import { createPhotoDb, createPhotoStore } from './photos.js';
import { PICTURE_CACHE, cleanList, fillCache, pictureUrl } from './picture-cache.js';
import { createPickerUi, hasPicker } from './picker-ui.js';
import { createPictureLoader } from './picture-loader.js';
import { picturePath } from './pictures.js';
import { RATED_DECK, createRatings, isRatingsLink } from './ratings.js';
import { createResultsUi, isMissed } from './results-ui.js';
import { sound, wake } from './sound.js';
import { createStore } from './storage.js';
import { createUpdates } from './updates.js';
import { keyOf, ofLevel, putLast } from './words.js';

const HINT_DELAY_MS = 700;
const TAP_GUARD_MS = 700;
const FLASH_MS = 350;
const RELOAD_DELAY_MS = 400; // the history is back at home by then, and nothing could be tapped yet
const READY_AHEAD = 4; // cards whose pictures are loaded, with the one that is showing

const storage = attempt(() => window.localStorage) ?? null;
const store = createStore(storage);
const ratings = createRatings(storage);
const deckStore = createDeckStore(storage);
const photos = createPhotoStore(createPhotoDb(attempt(() => window.indexedDB)));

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
let fileDecks = []; // the built-in decks: { id, name, file } and some of { group, level, how, tag, pictures }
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

const files = new Map(); // path in decks/ -> a promise of the cards in it. Several decks can share a file.

function loadFile(path) {
  if (!files.has(path)) {
    const url = `decks/${path.split('/').map(encodeURIComponent).join('/')}`;
    const cards = fetchOk(url).then((response) => response.text()).then(parseDeck);
    cards.catch(() => files.delete(path)); // it can be tried again
    files.set(path, cards);
  }
  return files.get(path);
}

/** The words of a built-in deck. One with a level has some of those in the file: see decks/levels/. */
async function loadCards({ file, level }) {
  if (!level) return loadFile(file);
  const [cards, levels] = await Promise.all([loadFile(file), loadFile(`levels/${file}`)]);
  return ofLevel(cards, levels, level);
}

let isShowing = false;
/** Many files arrive at about the same time: what they change is worked out once for all of those. */
function showLoaded() {
  if (isShowing) return;
  isShowing = true;
  setTimeout(() => {
    isShowing = false;
    applyChanges();
    updateStart();
    deckUi?.refresh();
  });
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
        const cards = await loadCards(deck);
        if (cards.length) {
          fileCards.set(deck.id, cards.map((card) => ({ ...card, deckId: deck.id, picture: picturePath(deck.pictures, card.name) })));
        }
        showLoaded();
        if (deck.id === RATED_DECK) useRatingsLink();
      } catch { /* updateStart() below reports a deck that is still missing */ }
    }));
  } catch { /* no deck list: reported below */ }
  loadingDecks = false;
  applyChanges();
  if (!fileDecks.length) fillDeckSelect(); // the own decks can still be played
  updateStart();
  deckUi?.refresh();
  if (ratingsLink) say('The film ratings could not be loaded. Check your connection, then open the link again.');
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
  pickerUi?.update();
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
  pickerUi?.update();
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

let ratingsLink = null; // waits here until the deck is loaded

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
  say(loaded ? 'Film ratings loaded for Claude Movies.' : 'These ratings are for another version of the deck.');
  showCredit();
}

function showCredit() {
  const credit = $('credit');
  if (credit) credit.hidden = !chosenGame()?.deckIds.some(ratings.has); // missing only if an old copy of index.html was cached
}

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
  const tints = cardView.tints();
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
let recap = []; // every word shown, see results-ui.js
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
    labels: labelsOf(found), // what the cards say in a mix
    deckIds: ids,
    seconds,
  };
}

/** The deck or mix and the time chosen on home, as it shows them: another window can have saved other ones. */
function chosenGame() {
  const deckIds = deckSelect.value === MIX ? savedMix() ?? [] : [deckSelect.value];
  return gameOf(deckIds, Number(document.querySelector('input[name="seconds"]:checked').value));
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
    say(text);
    return;
  }
  $('empty-text').textContent = text;
  $('empty-edit').onclick = () => {
    $('empty-dialog').close();
    deckUi.open(isMix(wanted) ? null : wanted.deckIds[0]);
  };
  openDialog('empty-dialog');
}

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
    if (counting) cardView.showWord({ text }, false);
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
  const label = game.labels.get(deckId);
  cardView.showWord({ text, detail, rating: ratings.get(deckId, text), image: pictures.get(card), label }, true);
  pictures.whenReady(card, (image) => {
    if (round && dealt[round.state.wordIndex] === card) cardView.showPicture(image);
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
  cardView.clear();
  stopFlashAndBuzz();
  pictures.prepare([]);
  wake.off();
  $('tilt-hint').hidden = true;
  $('pause-overlay').hidden = true;
  $('stage').inert = false;
}

// ---------------------------------------------------------------- results

const resultsUi = createResultsUi({
  store,
  ratings,
  pictureOf,
  cardsLeft,
  canChange: () => !starting && isMeantTap(),
  show: () => show('results'),
  scoreChanged(turn, score) {
    if (turn !== null) matchUi.showScore(turn, score);
  },
});

function endRound(reason) {
  stopRound();
  sound.stop('tick');
  resultsUi.show({ game, turn: matchTurn, recap, reason });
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
  $('home-title')?.focus({ preventScroll: true }); // missing only if an old copy of index.html was cached
  backGuard.disarm();
  setTimeout(updates.apply, RELOAD_DELAY_MS);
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

// ---------------------------------------------------------------- choosing a deck

function chooseDeck(id) {
  deckSelect.value = id;
  store.saveSettings({ deckId: id });
  updateStart();
  showHighScores();
}

const pickerUi = hasPicker() ? createPickerUi({
  decks: () => decks,
  builtIn: () => fileDecks,
  countOf: (deckId) => (deckCards.has(deckId) ? { left: cardsLeft({ deckIds: [deckId] }).length, total: cardsIn(deckId).length } : null),
  isLoading: () => loadingDecks,
  openDialog,
  openMix: mixUi && mixUi.open,
  choose(id) {
    chooseDeck(id);
    shownAt = now(); // a double tap must not start the game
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
  changed() {
    keepData();
    showChangedDecks();
  },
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
  if (document.hidden) {
    pauseRound();
  } else {
    wake.request();
    updates.check();
  }
});

// ---------------------------------------------------------------- updates

const updates = createUpdates({
  /** Nothing would be lost if the page was loaded again now, and nobody is reading a message. */
  isIdle: () => view === 'home' && !starting && !ratingsLink && !document.querySelector('dialog[open]')
    && !$('home-status').textContent && !deckUi?.isBusy() && !photos.isBusy(),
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

/** A message on home. It is under the buttons, which on a small phone is below the edge of the screen. */
function say(text) {
  const status = $('home-status');
  status.textContent = text;
  status.scrollIntoView({ block: 'nearest' });
}

function openDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

startButton.addEventListener('click', () => {
  if (isMeantTap()) startGame(chosenGame());
});
$('how').addEventListener('click', () => openDialog('how-dialog'));
$('reset').addEventListener('click', () => openDialog('reset-dialog'));
$('reset-yes').addEventListener('click', () => {
  store.resetSeen();
  $('reset-dialog').close();
  say('Done! All words can come up again.');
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
  chooseDeck(deckSelect.value);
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
updates.check();
loadDecks().then(loadPictures);
window.hasStarted = true; // see index.html
