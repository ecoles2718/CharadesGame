import test from 'node:test';
import assert from 'node:assert/strict';
import { createRatings, hashNames, isRatingsLink, readLink } from '../js/ratings.js';

const KEY = 'emilys-charades:ratings';
const DECK = 'claude-movies';

// Made-up films and numbers: real ratings must never be in this repo.
const NAMES = ['Film A', 'Café “B”', '__proto__', 'Film D'];
const link = (digits, { names = NAMES, date = '20300102' } = {}) => `#ratings=${date}.${hashNames(names)}.${digits}`;

function fakeBackend(initial) {
  const items = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

test('hashNames is FNV-1a over UTF-8, always 8 digits', () => {
  assert.equal(hashNames([]), '811c9dc5');
  assert.equal(hashNames(['a']), 'e40c292c');
  assert.equal(hashNames(['foobar']), 'bf9cf968');
  assert.notEqual(hashNames(['a', 'b']), hashNames(['b', 'a']));
  assert.notEqual(hashNames(['é']), hashNames(['e']));
  for (let i = 0; i < 500; i++) assert.match(hashNames([`Film ${i}`]), /^[0-9a-f]{8}$/);
});

test('readLink gives each film its rating, and 00 is none', () => {
  const { date, ratings } = readLink(link('11002299'), NAMES);
  assert.equal(date, '20300102');
  assert.deepEqual([...ratings], [['Film A', 1.1], ['__proto__', 2.2], ['Film D', 9.9]]);
});

test('readLink refuses a damaged link or another version of the deck', () => {
  const good = link('11223344');
  assert.ok(readLink(good, NAMES));
  for (const bad of [
    '', '#', '#ratings=', '#other=1', good.slice(1), good.slice(0, -1), good.slice(0, -2), `${good}55`, `${good}.`, `${good} `,
    good.replace('11223344', '1122334x'), link('11223344', { date: '2030-1-2' }), good.toUpperCase(),
    `#ratings=20300102.00000000.11223344`,
  ]) assert.equal(readLink(bad, NAMES), null, bad);
  assert.equal(readLink(good, [...NAMES].reverse()), null);
  assert.equal(readLink(good, NAMES.slice(1)), null);
  assert.equal(readLink(good, []), null);
});

test('isRatingsLink knows only our own fragment', () => {
  assert.ok(isRatingsLink('#ratings=nonsense'));
  assert.ok(!isRatingsLink('#rating') && !isRatingsLink(''));
});

test('ratings survive a restart, in the agreed shape', () => {
  const backend = fakeBackend();
  assert.equal(createRatings(backend).useLink(link('11220033'), NAMES), true);
  assert.deepEqual([...backend.items.keys()], [KEY]);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)), {
    version: 1, deckId: DECK, date: '20300102', ratings: { 'Film A': 1.1, 'Café “B”': 2.2, 'Film D': 3.3 },
  });
  const ratings = createRatings(backend);
  assert.ok(ratings.has(DECK));
  assert.equal(ratings.get(DECK, 'Film A'), 1.1);
  assert.equal(ratings.get(DECK, '__proto__'), null);
  assert.equal(ratings.get(DECK, 'Unknown'), null);
  assert.equal(ratings.get('movies', 'Film A'), null);
  assert.ok(!ratings.has('movies'));
});

test('the films by level and with directors have the same ratings, and other decks have none', () => {
  const ratings = createRatings(fakeBackend());
  ratings.useLink(link('11220033'), NAMES);
  for (const id of ['claude-movies-easy', 'claude-movies-medium', 'claude-movies-hard', 'claude-movies-directors']) {
    assert.ok(ratings.has(id), id);
    assert.equal(ratings.get(id, 'Film A'), 1.1, id);
  }
  for (const id of ['movies', 'claude-dnd-easy', undefined]) {
    assert.ok(!ratings.has(id));
    assert.equal(ratings.get(id, 'Film A'), null);
  }
});

test('a new link replaces the old ratings, and a bad one changes nothing', () => {
  const backend = fakeBackend();
  const ratings = createRatings(backend);
  ratings.useLink(link('11223344'), NAMES);
  ratings.useLink(link('00550000'), NAMES);
  assert.equal(ratings.get(DECK, 'Film A'), null);
  assert.equal(ratings.get(DECK, 'Café “B”'), 5.5);
  const before = backend.items.get(KEY);
  assert.equal(ratings.useLink(link('11223344', { names: ['Film A'] }), NAMES), false);
  assert.equal(backend.items.get(KEY), before);
});

test('bad saved data reads as no ratings', () => {
  for (const bad of ['{', 'null', '5', '[]', '{}', '{"ratings":{"Film A":1.1}}',
    '{"deckId":"movies","ratings":{"Film A":1.1}}', '{"deckId":"claude-movies","ratings":null}']) {
    const ratings = createRatings(fakeBackend(bad));
    assert.ok(!ratings.has(DECK), bad);
    assert.equal(ratings.get(DECK, 'Film A'), null, bad);
  }
  const mixed = createRatings(fakeBackend('{"deckId":"claude-movies","ratings":{"A":"1.1","B":0,"C":10,"D":-1,"E":null,"F":1.1}}'));
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F'].map((name) => mixed.get(DECK, name)), [null, null, null, null, null, 1.1]);
});

test('blocked storage keeps the ratings for the session', () => {
  const full = { getItem: () => null, setItem() { throw new Error('full'); } };
  for (const backend of [null, full]) {
    const ratings = createRatings(backend);
    assert.ok(!ratings.has(DECK));
    assert.equal(ratings.useLink(link('11223344'), NAMES), true);
    assert.equal(ratings.get(DECK, 'Film A'), 1.1);
  }
});
