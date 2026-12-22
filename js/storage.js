// Saved progress. Bad or missing data reads as empty, and nothing here throws.

const KEY = 'emilys-charades:v1';
const SECONDS = [30, 60, 90];
const THEMES = ['light', 'dark', null]; // null = follow the phone

const isObject = (value) => typeof value === 'object' && value !== null;

function cleanSettings(raw, fallback = { deckId: null, seconds: 60, theme: null }) {
  const { deckId, seconds, theme } = isObject(raw) ? raw : {};
  return {
    deckId: typeof deckId === 'string' || deckId === null ? deckId : fallback.deckId,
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
    resetSeen(deckId) {
      const data = load();
      if (deckId === undefined) data.seen.clear();
      else data.seen.delete(deckId);
      save(data);
    },
    unseen(deckId, words) {
      const seen = new Set(getSeen(deckId));
      return words.filter((word) => !seen.has(word));
    },
    getHighScore: () => load().highScore,
    getBest: (deckId, seconds) => (SECONDS.includes(seconds) && load().best.get(deckId)?.[seconds]) || 0,
    // best: 'first' score for this deck and time, 'new' when it beats an earlier one, else null.
    submitScore(deckId, seconds, n) {
      const result = { best: null, bestEver: false };
      if (!cleanScore(n)) return result;
      const data = load();
      if (typeof deckId === 'string' && SECONDS.includes(seconds)) {
        const scores = data.best.get(deckId) ?? {};
        const previous = scores[seconds] ?? 0;
        if (n > previous) {
          data.best.set(deckId, { ...scores, [seconds]: n });
          result.best = previous ? 'new' : 'first';
        }
      }
      if (n > data.highScore) {
        data.highScore = n;
        result.bestEver = true;
      }
      if (result.best || result.bestEver) save(data);
      return result;
    },
    getSettings: () => ({ ...load().settings }),
    saveSettings(partial) {
      const data = load();
      data.settings = cleanSettings(partial, data.settings);
      save(data);
    },
  };
}
