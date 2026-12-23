// The changes people make to the decks on their phone, and how they are saved. No DOM.
// The built-in files stay as they are: only what was added and removed is kept, so that updates to a
// file still arrive. Changes are never made in place: each rule returns new data.
// Bad or missing saved data reads as no changes, and nothing here throws.
import { wordKey } from './words.js';

export const DECKS_KEY = 'emilys-charades:decks';
export const BACKUP_KEY = 'emilys-charades:decks-backup';
export const LIMITS = { deck: 40, word: 80, detail: 120 }; // characters

// Own decks have ids that no built-in deck and no mix can have. They do not depend on the name.
const OWN_ID = /^own-[a-z0-9]+$/;
export const isOwnDeck = (deckId) => OWN_ID.test(deckId);

const isObject = (value) => typeof value === 'object' && value !== null;
const listOf = (value) => (Array.isArray(value) ? value : []);

/** Tidies a typed text. One without anything to see is ''. */
export function cleanText(raw, limit) {
  if (typeof raw !== 'string' || !/[^\s\p{C}\p{Default_Ignorable_Code_Point}]/u.test(raw)) return '';
  const text = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return [...text].slice(0, limit).join('').trimEnd();
}

/** What a search compares: no capitals, no accents. */
export const searchText = (text) => wordKey(text.normalize('NFD').replace(/\p{M}/gu, '')).replaceAll('ø', 'o');

/** Every word of the query has to be somewhere in `text`, which comes from searchText(). */
export const matches = (text, query) => searchText(query).split(/\s+/).every((part) => text.includes(part));

const has = (cards, key) => cards.some((card) => wordKey(card.name) === key);
const without = (cards, key) => cards.filter((card) => wordKey(card.name) !== key);

// ---------------------------------------------------------------- reading

/** Cards that are safe to use, whatever `raw` is: without empty names, and no name twice. */
export function cleanCards(raw) {
  const cards = new Map();
  for (const card of listOf(raw)) {
    const name = cleanText(card?.name, LIMITS.word);
    const key = wordKey(name);
    if (name && !cards.has(key)) cards.set(key, { name, detail: cleanText(card.detail, LIMITS.detail) || null });
  }
  return [...cards.values()];
}

/**
 * `own` has the decks made here: { id, name, cards }. `changes` is a Map of the id of a built-in deck
 * to { added, removed }: the cards added to it, and the names of the words taken out.
 */
function clean(raw) {
  const { own, changes } = isObject(raw) ? raw : {};
  const decks = new Map();
  for (const deck of listOf(own)) {
    const name = cleanText(deck?.name, LIMITS.deck);
    if (name && isOwnDeck(deck.id) && !decks.has(deck.id)) {
      decks.set(deck.id, { id: deck.id, name, cards: cleanCards(deck.cards) });
    }
  }
  const entries = Object.entries(isObject(changes) ? changes : {}).map(([id, change]) => [id, {
    added: cleanCards(change?.added),
    removed: listOf(change?.removed).filter((name) => typeof name === 'string' && name),
  }]);
  return { own: [...decks.values()], changes: new Map(entries.filter(([, change]) => isChange(change))) };
}

const isChange = ({ added, removed }) => added.length > 0 || removed.length > 0;
const changeOf = (data, deckId) => data.changes.get(deckId) ?? { added: [], removed: [] };
const ownDeck = (data, deckId) => data.own.find((deck) => deck.id === deckId);

/**
 * The words of a deck as { cards, added, removed }: all cards to play with, those of them that were added
 * by hand (the latest last), and the cards of the file that were taken out. `file` has the cards of the
 * built-in file, and is not used for an own deck. Null if there is no such deck.
 */
export function wordsOf(data, deckId, file) {
  if (isOwnDeck(deckId)) {
    const deck = ownDeck(data, deckId);
    return deck ? { cards: deck.cards, added: deck.cards, removed: [] } : null;
  }
  if (!file) return null;
  const change = data.changes.get(deckId);
  if (!change) return { cards: file, added: [], removed: [] };
  const gone = new Set(change.removed.map(wordKey));
  const isGone = (card) => gone.has(wordKey(card.name));
  const inFile = new Set(file.map((card) => wordKey(card.name)));
  // A word that was added by hand may have come into the file since.
  const added = change.added.filter((card) => !inFile.has(wordKey(card.name)));
  return { cards: [...file.filter((card) => !isGone(card)), ...added], added, removed: file.filter(isGone) };
}

// ---------------------------------------------------------------- changing

function withCards(data, deckId, cards) {
  return { ...data, own: data.own.map((deck) => (deck.id === deckId ? { ...deck, cards } : deck)) };
}

function withChange(data, deckId, change) {
  const changes = new Map(data.changes);
  if (isChange(change)) changes.set(deckId, change);
  else changes.delete(deckId);
  return { ...data, changes };
}

const notRemoved = (removed, key) => removed.filter((name) => wordKey(name) !== key);

// Each of these gets the data and returns { data, ...what happened }, without `data` if nothing changed.

/** `result` is 'added', 'restored' (it is back from the removed ones), 'blank', 'double' or 'gone' (no such deck). */
export function addWord(data, deckId, file, rawName, rawDetail) {
  const words = wordsOf(data, deckId, file);
  if (!words) return { result: 'gone' };
  const card = { name: cleanText(rawName, LIMITS.word), detail: cleanText(rawDetail, LIMITS.detail) || null };
  if (!card.name) return { result: 'blank' };
  const key = wordKey(card.name);
  const isSame = (other) => wordKey(other.name) === key;
  const double = words.cards.find(isSame);
  if (double) return { result: 'double', name: double.name };
  if (isOwnDeck(deckId)) {
    return { result: 'added', name: card.name, data: withCards(data, deckId, [...words.cards, card]) };
  }
  const { added, removed } = changeOf(data, deckId);
  const old = words.removed.find(isSame);
  return {
    result: old ? 'restored' : 'added',
    name: (old ?? card).name,
    data: withChange(data, deckId, {
      added: old ? added : [...without(added, key), card],
      removed: notRemoved(removed, key),
    }),
  };
}

/** `undo` is for putBack(). */
export function removeWord(data, deckId, file, name) {
  const words = wordsOf(data, deckId, file);
  const key = wordKey(name);
  const card = words?.cards.find((other) => wordKey(other.name) === key);
  if (!card) return {};
  const own = isOwnDeck(deckId);
  const { added, removed } = own ? { added: words.cards } : changeOf(data, deckId);
  const at = added.findIndex((other) => wordKey(other.name) === key);
  const undo = { card, at };
  if (own) return { undo, data: withCards(data, deckId, without(added, key)) };
  return {
    undo,
    data: withChange(data, deckId, {
      added: without(added, key),
      removed: has(file, key) ? [...notRemoved(removed, key), card.name] : removed,
    }),
  };
}

/** Puts a word back where it was. `at` is its place among the added words, or -1 if it is one of the file. */
export function putBack(data, deckId, { card, at = -1 }) {
  const key = wordKey(card.name);
  const own = isOwnDeck(deckId);
  if (own && !ownDeck(data, deckId)) return {};
  const { added, removed } = own ? { added: ownDeck(data, deckId).cards } : changeOf(data, deckId);
  const back = at < 0 || has(added, key) ? added : [...added.slice(0, at), card, ...added.slice(at)];
  if (own) return { data: withCards(data, deckId, back) };
  return { data: withChange(data, deckId, { added: back, removed: notRemoved(removed, key) }) };
}

/** `others` are the names of the other decks. The problem with a deck name: 'blank', 'taken' or null. */
function nameProblem(name, others) {
  if (!name) return 'blank';
  return others.some((other) => wordKey(other) === wordKey(name)) ? 'taken' : null;
}

const newId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** `builtInNames` are taken too. `id` is only given in tests. */
export function newDeck(data, rawName, builtInNames, id = newId()) {
  const name = cleanText(rawName, LIMITS.deck);
  const problem = nameProblem(name, [...builtInNames, ...data.own.map((deck) => deck.name)]);
  if (problem) return { problem };
  return { id, data: { ...data, own: [...data.own, { id, name, cards: [] }] } };
}

/** Adds a deck that comes from someone else, always as a new one. If its name is taken, it gets a number: "Name (2)". */
export function addDeck(data, rawName, rawCards, builtInNames, id = newId()) {
  const wanted = cleanText(rawName, LIMITS.deck);
  if (!wanted) return { problem: 'blank' };
  const others = [...builtInNames, ...data.own.map((deck) => deck.name)];
  let name = wanted;
  for (let n = 2; nameProblem(name, others); n++) {
    const number = ` (${n})`;
    name = cleanText(wanted, LIMITS.deck - number.length) + number;
  }
  return { id, name, data: { ...data, own: [...data.own, { id, name, cards: cleanCards(rawCards) }] } };
}

export function renameDeck(data, deckId, rawName, builtInNames) {
  const name = cleanText(rawName, LIMITS.deck);
  const others = data.own.filter((deck) => deck.id !== deckId);
  const problem = nameProblem(name, [...builtInNames, ...others.map((deck) => deck.name)]);
  if (problem) return { problem };
  return { data: { ...data, own: data.own.map((deck) => (deck.id === deckId ? { ...deck, name } : deck)) } };
}

export const deleteDeck = (data, deckId) => ({ data: { ...data, own: data.own.filter((deck) => deck.id !== deckId) } });

// ---------------------------------------------------------------- saving

const toText = ({ own, changes }) => JSON.stringify({ version: 1, own, changes: Object.fromEntries(changes) });

function fromText(text) {
  try {
    return clean(JSON.parse(text));
  } catch {
    return clean(null);
  }
}

export function createDeckStore(backend) {
  let unsaved = null; // latest data while writes are failing, so this session still has it

  function load() {
    if (unsaved) return unsaved;
    try {
      return fromText(backend.getItem(DECKS_KEY));
    } catch {
      return clean(null);
    }
  }

  function save(data) {
    try {
      // Something in there that this version does not know would be lost, so it is kept aside.
      const old = backend.getItem(DECKS_KEY);
      if (old && toText(fromText(old)) !== old) backend.setItem(BACKUP_KEY, old);
      backend.setItem(DECKS_KEY, toText(data));
      unsaved = null;
    } catch {
      unsaved = data;
    }
  }

  return {
    load,
    /** Runs one of the rules above on what is saved now, saves the outcome and returns the rest of its answer. */
    change(rule, ...args) {
      const { data, ...answer } = rule(load(), ...args);
      if (data) save(data);
      return answer;
    },
    /** False if the last change could not be saved, and so lasts only until the app is closed. */
    isSaved: () => !unsaved,
  };
}
