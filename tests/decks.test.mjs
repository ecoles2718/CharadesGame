import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BACKUP_KEY, DECKS_KEY, LIMITS, addDeck, addWord, cleanText, createDeckStore, deleteDeck, isOwnDeck, matches, newDeck, putBack,
  removeWord, renameDeck, searchText, wordsOf,
} from '../js/decks.js';
import { familyOf } from '../js/words.js';

const card = (name, detail = null) => ({ name, detail });
const FILE = [card('Jaws', 'Directed by S'), card('Up'), card('Amélie', 'France')];
const names = (cards) => cards.map(({ name }) => name).join();
const ID = 'own-test1';

function backend(start = {}) {
  const map = new Map(Object.entries(start));
  return { map, full: false, getItem: (key) => map.get(key) ?? null, setItem(key, value) { if (this.full) throw new Error('full'); map.set(key, value); } };
}
const setup = (start) => {
  const saved = backend(start);
  return { saved, store: createDeckStore(saved) };
};
const read = (saved) => JSON.parse(saved.map.get(DECKS_KEY));
const inMovies = (store, file = FILE) => wordsOf(store.load(), 'movies', file);

test('nothing changed: the cards of the file as they are', () => {
  const { saved, store } = setup();
  assert.equal(inMovies(store).cards, FILE);
  assert.equal(wordsOf(store.load(), 'movies', undefined), null, 'not loaded');
  assert.equal(wordsOf(store.load(), ID), null, 'no such deck');
  assert.equal(saved.map.size, 0);
});

test('words are added to and removed from a built-in deck, and only the changes are saved', () => {
  const { saved, store } = setup();
  assert.deepEqual(store.change(addWord, 'movies', FILE, '  My   film\n', ' a | b '), { result: 'added', name: 'My film' });
  store.change(removeWord, 'movies', FILE, 'up');
  const words = inMovies(store);
  assert.equal(names(words.cards), 'Jaws,Amélie,My film');
  assert.deepEqual(words.added, [card('My film', 'a | b')]);
  assert.equal(names(words.removed), 'Up');
  assert.deepEqual(read(saved), { version: 1, own: [], changes: { movies: { added: [card('My film', 'a | b')], removed: ['Up'] } } });
  assert.equal(names(FILE), 'Jaws,Up,Amélie', 'the file is not touched');
});

test('a word that is already there is refused, whatever its capitals and accents are made of', () => {
  const { saved, store } = setup();
  assert.deepEqual(store.change(addWord, 'movies', FILE, 'JAWS', ''), { result: 'double', name: 'Jaws' });
  assert.equal(store.change(addWord, 'movies', FILE, 'Ame\u0301lie', '').result, 'double');
  for (const blank of ['', '  \n', '\u200b\u202e', undefined]) assert.equal(store.change(addWord, 'movies', FILE, blank, 'x').result, 'blank');
  assert.equal(store.change(addWord, 'own-none', undefined, 'x', '').result, 'gone');
  assert.equal(saved.map.size, 0);
});

test('adding a removed word restores the one of the file', () => {
  const { saved, store } = setup();
  store.change(removeWord, 'movies', FILE, 'Jaws');
  assert.deepEqual(store.change(addWord, 'movies', FILE, 'jaws', 'mine'), { result: 'restored', name: 'Jaws' });
  assert.deepEqual(inMovies(store).cards, FILE);
  assert.deepEqual(read(saved).changes, {}, 'no trace left');
});

test('updates to the file arrive', () => {
  const { store } = setup();
  store.change(addWord, 'movies', FILE, 'Alien', 'mine');
  store.change(removeWord, 'movies', FILE, 'Up');
  const update = [card('Up'), card('ALIEN', 'Directed by R'), card('Heat')];
  let words = inMovies(store, update);
  assert.equal(names(words.cards), 'ALIEN,Heat', 'the added word is not there twice');
  assert.deepEqual(words.added, []);
  store.change(removeWord, 'movies', update, 'Alien');
  words = inMovies(store, update);
  assert.equal(names(words.cards), 'Heat');
  assert.equal(names(inMovies(store, FILE).cards), 'Jaws,Amélie', 'also gone if the file drops it again');
  // Removed, then dropped from the file, then added by hand.
  const later = [card('Heat')];
  assert.equal(store.change(addWord, 'movies', later, 'Up', '').result, 'added');
  assert.equal(names(inMovies(store, later).cards), 'Heat,Up');
  assert.equal(names(inMovies(store, FILE).cards), 'Jaws,Up,Amélie', 'and stays when the file has it again');
});

test('undo puts a word back in its place', () => {
  const { saved, store } = setup();
  store.change(newDeck, 'Mine', [], ID);
  for (const name of ['a', 'b', 'c']) {
    store.change(addWord, ID, undefined, name, `${name}!`);
    store.change(addWord, 'movies', FILE, name, '');
  }
  for (const [id, file] of [[ID, undefined], ['movies', FILE]]) {
    const before = saved.map.get(DECKS_KEY);
    const first = store.change(removeWord, id, file, 'b').undo;
    const second = store.change(removeWord, id, file, 'a').undo;
    assert.equal(names(wordsOf(store.load(), id, file).added), 'c');
    store.change(putBack, id, second);
    store.change(putBack, id, first);
    store.change(putBack, id, first);
    assert.equal(saved.map.get(DECKS_KEY), before, id);
  }
  const { undo } = store.change(removeWord, 'movies', FILE, 'Jaws');
  store.change(putBack, 'movies', undo);
  assert.equal(inMovies(store).removed.length, 0);
  assert.deepEqual(store.change(removeWord, 'movies', FILE, 'none'), {});
  store.change(deleteDeck, ID);
  assert.deepEqual(store.change(putBack, ID, undo), {});
});

test('own decks: made, renamed and deleted, with an id that stays and fits no other deck', () => {
  const { store } = setup();
  const builtIn = JSON.parse(readFileSync(new URL('../decks/index.json', import.meta.url)));
  const taken = builtIn.map((deck) => deck.name);
  const ids = new Set();
  for (let i = 0; i < 200; i++) ids.add(store.change(newDeck, `Deck ${i}`, taken).id);
  assert.equal(ids.size, 200);
  for (const id of ids) {
    assert.ok(isOwnDeck(id), id);
    assert.ok(id !== 'mix' && !builtIn.some((deck) => deck.id === id || familyOf(deck.id).includes(id)));
    assert.equal(familyOf(id).filter((other) => ids.has(other)).length, 1);
  }
  assert.ok(builtIn.every((deck) => !isOwnDeck(deck.id)));
  const [id] = ids;
  assert.deepEqual(store.change(newDeck, ' movies ', taken), { problem: 'taken' });
  assert.deepEqual(store.change(newDeck, 'deck 7', taken), { problem: 'taken' });
  assert.deepEqual(store.change(newDeck, ' \u200b', taken), { problem: 'blank' });
  assert.deepEqual(store.change(renameDeck, id, 'Deck 7', taken), { problem: 'taken' });
  assert.deepEqual(store.change(renameDeck, id, 'DECK 0', taken), {}, 'its own name in capitals');
  assert.equal(store.load().own[0].id, id);
  assert.equal(store.load().own[0].name, 'DECK 0');
  store.change(deleteDeck, id);
  assert.equal(store.load().own.length, 199);
});

test('texts are cut at their limits, not in the middle of an emoji', () => {
  assert.equal(cleanText('😀'.repeat(50), LIMITS.deck), '😀'.repeat(40));
  assert.equal(cleanText(` ${'x'.repeat(200)}`, LIMITS.word).length, 80);
  assert.equal(cleanText('a\u0000\t\r\nb', 80), 'a b');
  assert.equal(cleanText('👨‍👩‍👧', 80), '👨‍👩‍👧');
  assert.equal(cleanText('<b>x</b> | y', 80), '<b>x</b> | y');
});

test('names that mean something to JavaScript are only names', () => {
  const { store } = setup();
  for (const name of ['__proto__', 'constructor']) assert.equal(store.change(addWord, 'movies', FILE, name, '').result, 'added');
  store.change(removeWord, '__proto__', FILE, 'Up');
  assert.equal(names(inMovies(store).added), '__proto__,constructor');
  assert.equal(names(wordsOf(store.load(), '__proto__', FILE).removed), 'Up');
});

test('the search does not look at capitals and accents', () => {
  const text = searchText('Amélie’s Café Øresund');
  for (const query of ['', '  ', 'AMELIE', 'café', "amelie's", 'ORES', 'cafe amelie']) assert.ok(matches(text, query), query);
  for (const query of ['amelia', 'cafe x']) assert.ok(!matches(text, query), query);
});

test('data this version cannot read is kept aside before the first save', () => {
  const good = JSON.stringify({ version: 1, own: [{ id: ID, name: 'Mine', cards: [card('a')] }], changes: {} });
  for (const odd of [
    '{broken', '[]', '5', '{"version":2,"decks":[]}',
    JSON.stringify({ version: 1, own: [{ id: ID, name: 'Mine', cards: [card('a')], colour: 'red' }], changes: {} }),
    JSON.stringify({ version: 1, own: [{ id: 'movies', name: 'Bad id', cards: [] }], changes: {} }),
  ]) {
    const { saved, store } = setup({ [DECKS_KEY]: odd });
    store.load();
    assert.equal(saved.map.size, 1, 'reading changes nothing');
    store.change(removeWord, 'movies', FILE, 'Up');
    assert.equal(saved.map.get(BACKUP_KEY), odd);
    store.change(removeWord, 'movies', FILE, 'Jaws');
    assert.equal(saved.map.get(BACKUP_KEY), odd, 'and not replaced by good data');
    assert.equal(names(inMovies(store).cards), 'Amélie');
  }
  const { saved, store } = setup({ [DECKS_KEY]: good });
  store.change(removeWord, 'movies', FILE, 'Up');
  assert.ok(!saved.map.has(BACKUP_KEY), 'no copy of data that was read whole');
  assert.equal(names(wordsOf(store.load(), ID).cards), 'a');
});

test('what can be read of damaged data is used', () => {
  const { store } = setup({ [DECKS_KEY]: JSON.stringify({
    own: [null, { id: ID, name: 'Mine', cards: [card('a'), card('A'), null, card(5), { name: 'b', detail: 7 }] }, { id: ID, name: 'Same id', cards: [] }, { id: 'own-x', name: '' }],
    changes: { movies: { added: 'x', removed: ['Up', 3, ''] }, dnd: null },
  }) });
  assert.deepEqual(wordsOf(store.load(), ID).cards, [card('a'), card('b')]);
  assert.equal(store.load().own.length, 1);
  assert.equal(names(inMovies(store).cards), 'Jaws,Amélie');
});

test('if saving fails, the change stays for the session and is saved with a later one', () => {
  const { saved, store } = setup({ [DECKS_KEY]: '{broken' });
  assert.equal(store.isSaved(), true);
  saved.full = true;
  store.change(removeWord, 'movies', FILE, 'Up');
  assert.equal(store.isSaved(), false);
  assert.equal(names(inMovies(store).cards), 'Jaws,Amélie');
  assert.equal(saved.map.get(DECKS_KEY), '{broken');
  saved.full = false;
  store.change(removeWord, 'movies', FILE, 'Jaws');
  assert.equal(store.isSaved(), true);
  assert.deepEqual(read(saved).changes.movies.removed, ['Up', 'Jaws']);
  assert.equal(saved.map.get(BACKUP_KEY), '{broken');
  const blocked = createDeckStore(null);
  assert.equal(blocked.load().own.length, 0);
  const { id } = blocked.change(newDeck, 'Mine', []);
  assert.equal(blocked.change(addWord, id, undefined, 'a', '').result, 'added');
  assert.equal(blocked.isSaved(), false);
});

test('two open windows keep each other’s changes', () => {
  const saved = backend();
  const [one, two] = [createDeckStore(saved), createDeckStore(saved)];
  one.load();
  two.change(newDeck, 'Two', [], 'own-two');
  one.change(newDeck, 'One', [], 'own-one');
  two.change(addWord, 'own-one', undefined, 'x', '');
  assert.equal(one.load().own.map((deck) => `${deck.name}${deck.cards.length}`).join(), 'Two0,One1');
});

test('a shared deck is always added as a new one, with a number if its name is taken', () => {
  const card = { name: 'Dog', detail: null };
  let data = { own: [], changes: new Map() };
  const add = (name, id) => {
    const answer = addDeck(data, name, [card, { name: ' dog ' }, { name: '' }, null], ['Movies'], id);
    data = answer.data;
    return answer.name;
  };
  assert.equal(add('Pets', 'own-a'), 'Pets');
  assert.equal(add('pets', 'own-b'), 'pets (2)');
  assert.equal(add('Pets', 'own-c'), 'Pets (3)');
  assert.equal(add('Movies', 'own-d'), 'Movies (2)');
  assert.deepEqual(data.own.map(({ id }) => id), ['own-a', 'own-b', 'own-c', 'own-d']);
  assert.deepEqual(data.own[0], { id: 'own-a', name: 'Pets', cards: [card] }, 'untouched, and only good words');
  const long = 'x'.repeat(LIMITS.deck);
  assert.equal(add(long, 'own-e'), long);
  assert.equal(add(long, 'own-f'), `${'x'.repeat(LIMITS.deck - 4)} (2)`);
  assert.deepEqual(addDeck(data, ' ', [card], []), { problem: 'blank' });
  assert.match(addDeck(data, 'New', [card], []).id, /^own-/);
});
