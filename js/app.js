// Screens, input, sound and phone features. The rules of a round live in engine.js.
import { createRound, createTilt, parseDeck, shuffle } from './engine.js';
import { createMatchUi, hasMatchScreens } from './match-ui.js';
import { RATED_DECK, createRatings, isRatingsLink } from './ratings.js';
import { createStore } from './storage.js';
import { putLast } from './words.js';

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

const storage = attempt(() => window.localStorage) ?? null;
const store = createStore(storage);
const ratings = createRatings(storage);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const screens = { home: $('home'), game: $('game'), results: $('results') };
if (hasMatchScreens()) Object.assign(screens, { turn: $('turn'), winner: $('winner') });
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
let decks = [];
const deckCards = new Map(); // deck id -> its cards: { name, detail or null, deckId }
let loadingDecks = false;

const namesIn = (deckId) => deckCards.get(deckId).map((card) => card.name);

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
    if (!decks.length) {
      const index = await (await fetchOk('decks/index.json')).json();
      decks = index.filter((deck) => deck && deck.id && deck.name && deck.file);
      fillDeckSelect();
    }
    await Promise.all(decks.filter((deck) => !deckCards.has(deck.id)).map(async (deck) => {
      try {
        const cards = parseDeck(await (await fetchOk(`decks/${encodeURIComponent(deck.file)}`)).text());
        if (cards.length) deckCards.set(deck.id, cards.map((card) => ({ ...card, deckId: deck.id })));
        updateStart();
        if (deck.id === RATED_DECK) useRatingsLink();
      } catch { /* updateStart() below reports a deck that is still missing */ }
    }));
  } catch { /* no deck list: reported below */ }
  loadingDecks = false;
  updateStart();
  if (ratingsLink) $('home-status').textContent = 'The film ratings could not be loaded. Check your connection, then open the link again.';
}

function fillDeckSelect() {
  if (!decks.length) return;
  deckSelect.replaceChildren(...decks.map((deck) => new Option(deck.name, deck.id)));
  const saved = store.getSettings().deckId;
  deckSelect.value = decks.some((deck) => deck.id === saved) ? saved : decks[0].id;
  deckSelect.disabled = false;
  showHighScores();
}

function updateStart() {
  const ready = decks.length > 0 && deckCards.has(deckSelect.value);
  const failed = !ready && !loadingDecks;
  startButton.disabled = !ready;
  startButton.textContent = ready || failed ? 'Start Game' : 'Loading…';
  if (failed) {
    if (!decks.length) deckSelect.replaceChildren(new Option('No decks'));
    $('deck-error-text').textContent = decks.length
      ? 'This deck could not be loaded. Check your connection, or pick another deck.'
      : 'The word decks could not be loaded. Check your connection.';
  }
  $('deck-error').hidden = !failed;
  matchUi?.update(decks.length > 0);
}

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
  if (deckCards.has(RATED_DECK)) useRatingsLink();
  else loadDecks();
  return true;
}

function useRatingsLink() {
  if (!ratingsLink) return;
  const loaded = ratings.useLink(ratingsLink, namesIn(RATED_DECK));
  ratingsLink = null;
  $('home-status').textContent = loaded
    ? 'Film ratings loaded for Claude Movies.'
    : 'These ratings are for another version of the deck.';
  showCredit();
}

function showCredit() {
  const credit = $('credit');
  if (credit) credit.hidden = !ratings.has(deckSelect.value); // missing only if an old copy of index.html was cached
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
const cardEl = $('card'); // the word and the small text under it, sized and moved as one
const wordEl = $('word');
const detailEl = $('detail');
let wordAnimations = [];
let ghost = null;

/** Largest font size at which the word and its detail both fit in the box. */
function fitWord() {
  const width = wordBox.clientWidth;
  const height = wordBox.clientHeight;
  if (!width || !height || !wordEl.textContent) return;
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

function stopWordAnimation() {
  for (const animation of wordAnimations) animation.cancel();
  wordAnimations = [];
  ghost?.remove();
  ghost = null;
}

/** The real card holds the new word at once; only a copy of the old one slides away. */
function showWord(text, detail, rating, slide) {
  stopWordAnimation();
  const animate = slide && !reducedMotion.matches && typeof cardEl.animate === 'function';
  if (animate) {
    ghost = cardEl.cloneNode(true);
    for (const el of [ghost, ...ghost.children]) el.removeAttribute('id');
    ghost.setAttribute('aria-hidden', 'true');
    wordBox.append(ghost);
  }
  wordEl.textContent = text;
  detailEl.textContent = (detail ?? '').replace(/ ([·/]) /g, '\u00A0$1 '); // no line starts with a separator
  detailEl.classList.toggle('has-rating', Boolean(rating));
  if (rating) {
    const pill = ratingPill(rating);
    pill.append(element('small', '', 'IMDb'));
    detailEl.append(pill);
  }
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
  attempt(() => {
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
let finished = null; // what the "Deck finished!" dialog is about: { game, turn }
let game = null; // what the round is played with, see gameOf()
let matchTurn = null; // the turn of the match that the round is, or null for a normal round
let recap = []; // every word shown: { card, mark, miss }, see MARKS; `miss` is the mark if it is not correct
const lastRecaps = new Map(); // game key -> recap of its latest round since the app was opened
let frame = 0;
let starting = null; // an object of its own for each start, while the phone asks about the tilt sensor
let shown = {};

const isPaused = () => Boolean(round?.state.paused);

/**
 * What a round is played with, or null if there is no such deck. High scores are kept under `key`.
 * Today a game always has one deck, and its key is the id of that deck.
 */
function gameOf(deckIds, seconds) {
  const deck = deckIds.length === 1 && decks.find((item) => item.id === deckIds[0]);
  return deck ? { key: deck.id, name: deck.name, deckIds: [deck.id], seconds } : null;
}

/** The deck and time chosen on home. */
const chosenGame = () => gameOf([deckSelect.value], store.getSettings().seconds);

const isLoaded = ({ deckIds }) => deckIds.every((id) => deckCards.has(id));

function cardsLeft({ deckIds }) {
  return deckIds.flatMap((deckId) => {
    const unseen = new Set(store.unseen(deckId, namesIn(deckId)));
    return deckCards.get(deckId).filter((card) => unseen.has(card.name));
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
  finished = { game: wanted, turn };
  $('finished-deck').textContent = wanted.name;
  openDialog('finished-dialog');
}

/** Words shown but not guessed in the latest round come up last, not straight away again. */
function deal(key, cards) {
  const missed = new Set((lastRecaps.get(key) ?? []).filter((entry) => entry.mark !== 'correct')
    .map((entry) => entry.card));
  return putLast(shuffle(cards), (card) => missed.has(card));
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
  let words = deal(game.key, cards);
  if (matchTurn !== null) words = matchUi.order(words);
  round = createRound({ words, durationMs: game.seconds * 1000 });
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
      lastRecaps.set(game.key, recap);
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
    if (counting) showWord(text, null, null, false);
    else showWord(text, card.detail, ratings.get(card.deckId, text), true);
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
  if (best === 'first') notes.push(`First high score for ${game.name} at ${game.seconds} seconds.`);
  else if (!best && recordsBefore.best) notes.push(`Score to beat: ${recordsBefore.best}`);
  if (bestEver && recordsBefore.bestEver) notes.push('Your best ever!');
  const left = cardsLeft(game).length;
  if (!left) notes.push("That's every word in this deck!");
  else if (endReason === 'words') notes.push(left === 1 ? 'Only the word you skipped is left.' : `Only the ${left} words you skipped are left.`);
  $('result-note').textContent = notes.join('\n');
  screens.results.classList.toggle('is-high', isHigh);
  if (matchTurn !== null) matchUi.showScore(matchTurn, score);
  return score;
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
  matchUi?.update(decks.length > 0);
  show('home');
  backGuard.disarm();
}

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

/** The score for the chosen deck and time. Blank until the deck list is here. */
function showHighScores() {
  const { seconds } = store.getSettings();
  const best = store.getBest(deckSelect.value, seconds);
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
loadDecks();

if ('serviceWorker' in navigator) attempt(() => navigator.serviceWorker.register('sw.js'));
