// Saved progress. Bad or missing data reads as empty, and nothing here throws.
import { MIX, cleanMix, isMixWith } from './mix.js';
import { partnerOf, wordKey } from './words.js';

const KEY = 'emilys-charades:v1';
export const SECONDS = [30, 60, 90];
const THEMES = ['light', 'dark', null]; // null = follow the phone

const isObject = (value) => typeof value === 'object' && value !== null;

function cleanSettings(raw, fallback = { deckId: null, mix: null, seconds: 60, theme: null }) {
  const { deckId, mix, seconds, theme } = isObject(raw) ? raw : {};
  return {
    deckId: typeof deckId === 'string' || deckId === null ? deckId : fallback.deckId,
    mix: mix === null ? null : cleanMix(mix) ?? fallback.mix, // the decks last mixed; played if deckId is MIX
    seconds: SECONDS.includes(seconds) ? seconds : fallback.seconds,
    theme: THEMES.includes(theme) ? theme : fallback.theme,
  };
}

// Two old decks became "characters". Their seen words were whole lines, such as
// "Red (Ellis Redding) – The Shawshank Redemption – Morgan Freeman"; now only the name is kept.
const CHARACTERS = 'characters';
const OLD_DECKS = {
  'characters-with-actors': (line) => line.replace(/\s+\([^()]*\)$/, ''),
  'movies-new': (line) => line.split(/\s+[–-]\s+/)[0],
};
// Characters that have another name in the merged deck.
const RENAMED = new Map([
  ['Tony Stark / Iron Man', 'Iron Man'],
  ['Gollum / Sméagol', 'Gollum'],
  ['Master Chief (John-117)', 'Master Chief'],
  ['Arthur Fleck', 'The Joker'],
  ['Paddington Brown', 'Paddington Bear'],
  ['Lisabeth Salander', 'Lisbeth Salander'],
  ['Toronaga', 'Toranaga'],
]);

function mergeOldDecks({ seen, settings }) {
  for (const [id, toName] of Object.entries(OLD_DECKS)) {
    if (settings.deckId === id) settings.deckId = CHARACTERS;
    if (!seen.has(id)) continue;
    const names = seen.get(id).map((line) => toName(line.trim())).filter(Boolean)
      .map((name) => RENAMED.get(name) ?? name);
    seen.set(CHARACTERS, [...new Set([...(seen.get(CHARACTERS) ?? []), ...names])]);
    seen.delete(id);
  }
}

const cleanScore = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

// Best scores as deck id -> { 30: n, 60: n, 90: n }, with only the times that have a score.
function cleanBest(raw) {
  const best = new Map();
  for (const [id, scores] of Object.entries(isObject(raw) ? raw : {})) {
    if (!isObject(scores)) continue;
    const kept = SECONDS.filter((seconds) => cleanScore(scores[seconds]))
      .map((seconds) => [seconds, scores[seconds]]);
    if (kept.length) best.set(id, Object.fromEntries(kept));
  }
  return best;
}

// `seen` and `best` are Maps, so that a deck id such as "__proto__" is only a key.
function clean(raw) {
  const { seen, highScore, best, settings } = isObject(raw) ? raw : {};
  const data = {
    seen: new Map(Object.entries(isObject(seen) ? seen : {})
      .filter(([, words]) => Array.isArray(words))
      .map(([id, words]) => [id, words.filter((word) => typeof word === 'string')])),
    highScore: cleanScore(highScore), // best ever, over all decks and times
    best: cleanBest(best),
    settings: cleanSettings(settings),
  };
  mergeOldDecks(data);
  return data;
}

/**
 * The records after a round that ended with score `n`, worked out only from the records before it,
 * so the score of a round can be corrected any number of times. Both are { best, bestEver }, 0 = none.
 */
export function recordsAfter(before, n) {
  const score = cleanScore(n);
  return { best: Math.max(before.best, score), bestEver: Math.max(before.bestEver, score) };
}

const readRecords = (data, deckId, seconds) => ({
  best: (SECONDS.includes(seconds) && data.best.get(deckId)?.[seconds]) || 0,
  bestEver: data.highScore,
});

function writeBest(data, deckId, seconds, best) {
  const scores = { ...data.best.get(deckId), [seconds]: best };
  if (!best) delete scores[seconds];
  if (Object.keys(scores).length) data.best.set(deckId, scores);
  else data.best.delete(deckId);
}

export function createStore(backend) {
  let unsaved = null; // latest data while writes are failing, so this session still works

  function load() {
    if (unsaved) return unsaved;
    try {
      return clean(JSON.parse(backend.getItem(KEY)));
    } catch {
      return clean(null);
    }
  }

  function save(data) {
    try {
      const seen = Object.fromEntries(data.seen);
      const best = Object.fromEntries(data.best);
      backend.setItem(KEY, JSON.stringify({ version: 1, ...data, seen, best }));
      unsaved = null;
    } catch {
      unsaved = data;
    }
  }

  function removeSeen(data, deckId, words) {
    if (!data.seen.has(deckId)) return;
    const keys = new Set(words.map(wordKey));
    const left = data.seen.get(deckId).filter((word) => !keys.has(wordKey(word)));
    if (left.length) data.seen.set(deckId, left);
    else data.seen.delete(deckId);
  }

  const getSeen = (deckId) => [...(load().seen.get(deckId) ?? [])];

  return {
    getSeen,
    markSeen(deckId, word) {
      const data = load();
      const words = data.seen.get(deckId) ?? [];
      if (words.includes(word)) return;
      data.seen.set(deckId, [...words, word]);
      save(data);
    },
    /** Takes back markSeen. */
    unmarkSeen(deckId, word) {
      const data = load();
      removeSeen(data, deckId, [word]);
      save(data);
    },
    /** All decks, or one: then `words`, the words of that deck, are freed in its partner too. */
    resetSeen(deckId, words = []) {
      const data = load();
      if (deckId === undefined) data.seen.clear();
      else {
        data.seen.delete(deckId);
        removeSeen(data, partnerOf(deckId), words);
      }
      save(data);
    },
    /** Forgets a deck that is deleted: its seen words, its scores alone and in mixes, and that it was chosen. */
    forgetDeck(deckId) {
      const data = load();
      data.seen.delete(deckId);
      for (const key of data.best.keys()) if (key === deckId || isMixWith(key, deckId)) data.best.delete(key);
      const { settings } = data;
      settings.mix = cleanMix(settings.mix?.filter((id) => id !== deckId));
      if (settings.deckId === deckId || (settings.deckId === MIX && !settings.mix)) settings.deckId = null;
      save(data);
    },
    /** The words seen neither in this deck nor in its partner. */
    unseen(deckId, words) {
      const { seen } = load();
      const keys = new Set([deckId, partnerOf(deckId)].flatMap((id) => seen.get(id) ?? []).map(wordKey));
      return words.filter((word) => !keys.has(wordKey(word)));
    },
    getHighScore: () => load().highScore,
    getBest: (deckId, seconds) => readRecords(load(), deckId, seconds).best,
    /** What a round can beat: the best for its deck and time, and the best ever. */
    getRecords: (deckId, seconds) => readRecords(load(), deckId, seconds),
    // best: 'first' score for this deck and time, 'new' when it beats an earlier one, else null.
    // To correct the score of a round, pass the records from before that round again.
    submitScore(deckId, seconds, n, before) {
      const data = load();
      const now = readRecords(data, deckId, seconds);
      const old = before ?? now;
      const after = recordsAfter(old, n);
      const hasBest = typeof deckId === 'string' && SECONDS.includes(seconds);
      if (!hasBest) after.best = old.best;
      if (after.best !== now.best || after.bestEver !== now.bestEver) {
        if (hasBest) writeBest(data, deckId, seconds, after.best);
        data.highScore = after.bestEver;
        save(data);
      }
      let best = null;
      if (after.best > old.best) best = old.best ? 'new' : 'first';
      return { best, bestEver: after.bestEver > old.bestEver };
    },
    getSettings: () => ({ ...load().settings }),
    saveSettings(partial) {
      const data = load();
      data.settings = cleanSettings(partial, data.settings);
      save(data);
    },
  };
}
