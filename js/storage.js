// Saved progress. Bad or missing data reads as empty, and nothing here throws.

const KEY = 'emilys-charades:v1';
const SECONDS = [30, 60, 90];

const isObject = (value) => typeof value === 'object' && value !== null;

function cleanSettings(raw, fallback = { deckId: null, seconds: 60 }) {
  const { deckId, seconds } = isObject(raw) ? raw : {};
  return {
    deckId: typeof deckId === 'string' || deckId === null ? deckId : fallback.deckId,
    seconds: SECONDS.includes(seconds) ? seconds : fallback.seconds,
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

// `seen` is a Map, so that a deck id such as "__proto__" is only a key.
function clean(raw) {
  const { seen, highScore, settings } = isObject(raw) ? raw : {};
  const data = {
    seen: new Map(Object.entries(isObject(seen) ? seen : {})
      .filter(([, words]) => Array.isArray(words))
      .map(([id, words]) => [id, words.filter((word) => typeof word === 'string')])),
    highScore: Number.isSafeInteger(highScore) && highScore > 0 ? highScore : 0,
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
      backend.setItem(KEY, JSON.stringify({ version: 1, ...data, seen }));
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
    submitScore(n) {
      const data = load();
      if (!Number.isSafeInteger(n) || n <= data.highScore) return false;
      data.highScore = n;
      save(data);
      return true;
    },
    getSettings: () => ({ ...load().settings }),
    saveSettings(partial) {
      const data = load();
      data.settings = cleanSettings(partial, data.settings);
      save(data);
    },
  };
}
