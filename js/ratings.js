// Film ratings for Claude Movies. They are private: a link brings them to the phone and they stay there,
// so no rating is ever in this repo. Bad or missing data reads as none, and nothing here throws.
import { DIRECTORS_DECK, LEVELS } from './words.js';

/** The deck that a link is made for. */
export const RATED_DECK = 'claude-movies';
/** The decks that show them: that one, and the same films by level and with directors. */
const SHOWN_IN = [RATED_DECK, ...LEVELS.map((level) => `${RATED_DECK}-${level}`), DIRECTORS_DECK];

const KEY = 'emilys-charades:ratings';
const PREFIX = '#ratings=';

const isObject = (value) => typeof value === 'object' && value !== null;
const isRating = (value) => typeof value === 'number' && value > 0 && value < 10;
const isDate = (value) => typeof value === 'string' && /^\d{8}$/.test(value);

export const isRatingsLink = (fragment) => fragment.startsWith(PREFIX);

/** FNV-1a (32 bits) of the names, as 8 hex digits. It tells one version of a deck from another. */
export function hashNames(names) {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(names.join('\n'))) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Reads `#ratings=<date>.<check>.<digits>`, with two digits for each film in deck order:
 * 88 is 8.8 and 00 is no rating. Null if it is damaged or made for other names.
 */
export function readLink(fragment, names) {
  if (!isRatingsLink(fragment)) return null;
  const [, date, check, digits] = /^(\d{8})\.([0-9a-f]{8})\.(\d+)$/.exec(fragment.slice(PREFIX.length)) ?? [];
  if (!date || digits.length !== names.length * 2 || check !== hashNames(names)) return null;
  const ratings = names.map((name, i) => [name, Number(digits.slice(i * 2, i * 2 + 2)) / 10]);
  return { date, ratings: new Map(ratings.filter(([, rating]) => rating)) };
}

// `ratings` is a Map, so that a film called "__proto__" is only a key.
function clean(raw) {
  const { deckId, date, ratings } = isObject(raw) ? raw : {};
  if (deckId !== RATED_DECK || !isObject(ratings)) return { date: null, ratings: new Map() };
  return {
    date: isDate(date) ? date : null,
    ratings: new Map(Object.entries(ratings).filter(([, rating]) => isRating(rating))),
  };
}

export function createRatings(backend) {
  let unsaved = null; // the latest ratings if they can't be saved, so this session still has them

  function load() {
    if (unsaved) return unsaved;
    try {
      return clean(JSON.parse(backend.getItem(KEY)));
    } catch {
      return clean(null);
    }
  }

  return {
    /** Replaces the ratings with those in the link. False, and no change, if it does not fit the deck. */
    useLink(fragment, names) {
      const data = readLink(fragment, names);
      if (!data) return false;
      try {
        const ratings = Object.fromEntries(data.ratings);
        backend.setItem(KEY, JSON.stringify({ version: 1, deckId: RATED_DECK, date: data.date, ratings }));
        unsaved = null;
      } catch {
        unsaved = data;
      }
      return true;
    },
    has: (deckId) => SHOWN_IN.includes(deckId) && load().ratings.size > 0,
    get: (deckId, name) => (SHOWN_IN.includes(deckId) && load().ratings.get(name)) || null,
  };
}
