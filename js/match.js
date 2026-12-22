// The rules of a match between two players, and how it is saved. No DOM. A match is never changed:
// each rule returns a new one. Bad or missing saved data reads as no match, and nothing here throws.
import { SECONDS } from './storage.js';
import { wordKey } from './words.js';

export const TURNS = [1, 2, 3, 5]; // for each player
export const NAME_LENGTH = 20;
const DEFAULT_TURNS = 3;
const KEY = 'emilys-charades:match';

const isObject = (value) => typeof value === 'object' && value !== null;
const isText = (value) => typeof value === 'string' && value !== '';
const isScore = (value) => Number.isSafeInteger(value) && value >= 0;

/** Tidies a typed name. Blank is ''. */
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const name = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return [...name].slice(0, NAME_LENGTH).join('').trimEnd();
}

const playerName = (raw, player) => cleanName(raw) || `Player ${player + 1}`;

/**
 * `first` is the player (0 or 1) who starts. `deckIds` and `seconds` are what the turns are played with.
 * `scores` has one entry for each finished turn, in the order played.
 * `shown` has the key of every word shown, the latest last.
 */
export const newMatch = ({ names, turns, deckIds, seconds, first = 0 }) => ({
  names: [0, 1].map((player) => playerName(names[player], player)),
  turns,
  first,
  deckIds: [...deckIds],
  seconds,
  scores: [],
  shown: [],
});

/** The same match again, started by the other player. */
export const rematch = (match) => newMatch({ ...match, first: 1 - match.first });

/** The number of the turn to play now, from 0. Quitting a turn does not change it. */
export const currentTurn = (match) => match.scores.length;
export const isOver = (match) => currentTurn(match) >= match.turns * 2;
export const playerOf = (match, turn = currentTurn(match)) => (match.first + turn) % 2;
/** Which of their own turns this is for the player, from 1. */
export const roundOf = (match, turn = currentTurn(match)) => Math.floor(turn / 2) + 1;

export const scoresOf = (match, player) => match.scores.filter((_, turn) => playerOf(match, turn) === player);
export const totals = (match) => [0, 1].map((player) => scoresOf(match, player).reduce((sum, n) => sum + n, 0));

/** 0, 1, or null for a draw. */
export function winnerOf(match) {
  const [a, b] = totals(match);
  if (a === b) return null;
  return a > b ? 0 : 1;
}

/** Finishes a turn, or corrects the score of one that is finished. */
export function withScore(match, turn, score) {
  if (turn > currentTurn(match) || turn >= match.turns * 2) return match;
  const scores = [...match.scores];
  scores[turn] = score;
  return { ...match, scores };
}

export function withShown(match, name) {
  const key = wordKey(name);
  return { ...match, shown: [...match.shown.filter((other) => other !== key), key] };
}

/**
 * Words already shown in the match come up only after all others, the one shown longest ago first
 * and none of them twice. `arrange` orders the others.
 */
export function newWordsFirst(match, cards, arrange = (part) => part) {
  const shownAt = new Map(match.shown.map((key, i) => [key, i]));
  const at = (card) => shownAt.get(wordKey(card.name));
  const fresh = (card) => at(card) === undefined;
  const shown = cards.filter((card) => !fresh(card)).sort((a, b) => at(a) - at(b));
  const once = shown.filter((card, i) => i === 0 || at(card) !== at(shown[i - 1]));
  return [...arrange(cards.filter(fresh)), ...once];
}

// ---------------------------------------------------------------- saving

export function cleanMatch(raw) {
  const { names, turns, first, deckIds, seconds, scores, shown } = isObject(raw) ? raw : {};
  const isGood = Array.isArray(names) && names.length === 2 && names.every(isText)
    && TURNS.includes(turns) && [0, 1].includes(first) && SECONDS.includes(seconds)
    && Array.isArray(deckIds) && deckIds.length > 0 && deckIds.every(isText)
    && Array.isArray(scores) && scores.length <= turns * 2 && scores.every(isScore);
  if (!isGood) return null;
  return {
    ...newMatch({ names, turns, deckIds, seconds, first }),
    scores: [...scores],
    shown: Array.isArray(shown) ? shown.filter(isText) : [],
  };
}

const cleanSetup = ({ names, turns }) => ({
  names: [0, 1].map((player) => cleanName(Array.isArray(names) ? names[player] : '')),
  turns: TURNS.includes(turns) ? turns : DEFAULT_TURNS,
});

/** Keeps the match being played (or null), and what was last filled in to start one. */
export function createMatchStore(backend) {
  let unsaved = null; // latest data while writes are failing, so this session still works

  function load() {
    if (unsaved) return unsaved;
    let raw = null;
    try {
      raw = JSON.parse(backend.getItem(KEY));
    } catch { /* read as nothing saved */ }
    const data = isObject(raw) ? raw : {};
    return { ...cleanSetup(data), match: cleanMatch(data.match) };
  }

  function save(data) {
    try {
      backend.setItem(KEY, JSON.stringify({ version: 1, ...data }));
      unsaved = null;
    } catch {
      unsaved = data;
    }
  }

  return {
    getMatch: () => load().match,
    setMatch: (match) => save({ ...load(), match }),
    /** The names as typed ('' = blank) and the turns each. */
    getSetup() {
      const { names, turns } = load();
      return { names, turns };
    },
    setSetup: (setup) => save({ ...load(), ...cleanSetup(setup) }),
  };
}
