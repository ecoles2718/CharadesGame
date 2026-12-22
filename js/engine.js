// Game rules with no DOM, clock or timers: the caller passes the time in (ms).
import { wordKey } from './words.js';

const ACTION_GAP_MS = 600;
const COUNTDOWN = [[0, '3'], [1000, '2'], [2000, '1'], [3000, 'Go!']];
const LAST_SECONDS = [5, 4, 3, 2, 1];

/** Lines are `Name` or `Name | detail`; the first ` | ` splits them. */
export function parseDeck(text) {
  const cards = new Map();
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [, name, detail] = line.replace(/\uFEFF/g, '').trim().match(/^(.*?)(?:(?:^|\s+)\|(?:\s+(.*))?)?$/s);
    const key = wordKey(name);
    if (name && !cards.has(key)) cards.set(key, { name, detail: detail || null });
  }
  return [...cards.values()];
}

export function shuffle(words, random = Math.random) {
  const result = [...words];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** `words` can be anything, such as cards: the round only counts them and hands them back. */
export function createRound({ words, durationMs, countdownMs = 3500 }) {
  const deck = [...words];
  let phase = 'idle';
  let paused = false;
  let endReason = null;
  let wordIndex = 0;
  let score = 0;

  // Everything is measured in "elapsed" ms since start(), not counting pauses.
  let startedAt = 0; // the time at which elapsed was 0; moves forward on resume
  let elapsed = 0;
  let lastActionAt = -Infinity;

  // Timed events still to come, in order. Each is removed as it happens, so
  // a late tick catches up on all of them and none can happen twice.
  const timeline = [
    ...COUNTDOWN.filter(([at]) => at < countdownMs).map(([at, label]) => ({ at, type: 'countdown', label })),
    { at: countdownMs, type: 'play' },
    ...LAST_SECONDS.filter((s) => s * 1000 <= durationMs)
      .map((s) => ({ at: countdownMs + durationMs - s * 1000, type: 'tick', secondsLeft: s })),
    { at: countdownMs + durationMs, type: 'timeUp' },
  ];
  let countdownLabel = null;

  const isRunning = () => !paused && (phase === 'countdown' || phase === 'play');

  function end(reason) {
    phase = 'done';
    endReason = reason;
    return { type: 'end', reason };
  }

  function showWord() {
    return wordIndex < deck.length ? { type: 'word', word: deck[wordIndex] } : end('words');
  }

  function happen({ at, ...event }) {
    if (event.type === 'countdown') {
      countdownLabel = event.label;
      return event;
    }
    if (event.type === 'play') {
      phase = 'play';
      countdownLabel = null;
      return showWord();
    }
    return event.type === 'timeUp' ? end('time') : event;
  }

  // Moves the clock to `now` and returns the timed events that were due.
  function advance(now) {
    const events = [];
    if (!isRunning()) return events;
    elapsed = Math.min(Math.max(elapsed, now - startedAt), countdownMs + durationMs);
    while (isRunning() && timeline.length && timeline[0].at <= elapsed) {
      events.push(happen(timeline.shift()));
    }
    return events;
  }

  function act(type, now) {
    // A word that first appears in this very call has not been seen by anyone.
    const wordWasShowing = phase === 'play';
    const events = advance(now);
    if (!wordWasShowing || !isRunning() || elapsed - lastActionAt < ACTION_GAP_MS) return events;
    lastActionAt = elapsed;
    events.push({ type, word: deck[wordIndex] });
    if (type === 'correct') score++;
    wordIndex++;
    events.push(showWord());
    return events;
  }

  return {
    start(now) {
      if (phase !== 'idle') return [];
      phase = 'countdown';
      startedAt = now;
      return advance(now);
    },
    tick: advance,
    pause(now) {
      const events = advance(now);
      if (isRunning()) paused = true;
      return events;
    },
    resume(now) {
      if (!paused) return advance(now);
      paused = false;
      startedAt = now - elapsed;
      return [];
    },
    correct: (now) => act('correct', now),
    skip: (now) => act('skip', now),
    get state() {
      const left = durationMs - Math.max(0, elapsed - countdownMs);
      return {
        phase,
        paused,
        countdownLabel,
        word: phase === 'play' ? deck[wordIndex] : null,
        wordIndex,
        score,
        secondsLeft: Math.ceil(left / 1000),
        endReason,
      };
    },
  };
}

const SMOOTHING_MS = 100;
const FIRE_AT = 5; // m/s^2, about 30 degrees from upright
const UPRIGHT_BELOW = 3.5;
const UPRIGHT_FOR_MS = 250; // long enough that swinging back past upright is not a second gesture
const MAX_SAMPLE_GAP_MS = 500;

export function createTilt() {
  let armed, smoothed, lastAt, uprightSince;

  function reset() {
    armed = false;
    smoothed = lastAt = uprightSince = null;
  }
  reset();

  return {
    reset,
    get armed() {
      return armed;
    },
    sample(z, now) {
      if (!Number.isFinite(z)) return null;
      const gap = now - lastAt;
      if (lastAt !== null && (gap > MAX_SAMPLE_GAP_MS || gap < 0)) reset();
      smoothed = lastAt === null ? z : smoothed + (z - smoothed) * (1 - Math.exp(-gap / SMOOTHING_MS));
      lastAt = now;

      if (Math.abs(smoothed) < UPRIGHT_BELOW) {
        uprightSince ??= now;
        if (now - uprightSince >= UPRIGHT_FOR_MS) armed = true;
      } else {
        uprightSince = null;
      }

      if (!armed || Math.abs(smoothed) <= FIRE_AT) return null;
      armed = false;
      return smoothed < 0 ? 'correct' : 'skip';
    },
  };
}
