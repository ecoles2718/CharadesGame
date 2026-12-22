import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMatch, cleanName, createMatchStore, currentTurn, isOver, newMatch, newWordsFirst, playerOf, rematch, roundOf,
  scoresOf, totals, winnerOf, withScore, withShown,
} from '../js/match.js';

const KEY = 'emilys-charades:match';
const start = (more) => newMatch({ names: ['Ann', 'Bob'], turns: 2, deckIds: ['movies'], seconds: 60, ...more });
const play = (match, ...scores) => scores.reduce((m, score) => withScore(m, currentTurn(m), score), match);
const cards = (...names) => names.map((name) => ({ name }));

function fakeBackend(initial) {
  const items = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

test('names are trimmed, cut at 20 characters, and blank ones get a default', () => {
  assert.equal(cleanName('  Ann \n\t Lee '), 'Ann Lee');
  assert.equal(cleanName('x'.repeat(30)), 'x'.repeat(20));
  assert.equal(cleanName('😀'.repeat(30)), '😀'.repeat(20)); // never half an emoji
  assert.equal(cleanName(`${'x'.repeat(19)} y`), 'x'.repeat(19));
  for (const bad of [undefined, null, 5, {}, '', '  ', '\u0000']) assert.equal(cleanName(bad), '');
  assert.deepEqual(start({ names: [' ', 'Bob'] }).names, ['Player 1', 'Bob']);
  assert.deepEqual(start({ names: ['Ann', ''] }).names, ['Ann', 'Player 2']);
});

test('players take turns until each has had theirs', () => {
  let match = start();
  const order = [];
  while (!isOver(match)) {
    order.push([playerOf(match), roundOf(match)]);
    match = play(match, 1);
  }
  assert.deepEqual(order, [[0, 1], [1, 1], [0, 2], [1, 2]]);
  assert.equal(withScore(match, 4, 9), match); // no extra turn
});

test('totals, scores per turn and the winner', () => {
  const match = play(start(), 3, 5, 4, 0);
  assert.deepEqual(scoresOf(match, 0), [3, 4]);
  assert.deepEqual(scoresOf(match, 1), [5, 0]);
  assert.deepEqual(totals(match), [7, 5]);
  assert.equal(winnerOf(match), 0);
  assert.equal(winnerOf(play(start(), 1, 2, 1, 2)), 1);
  assert.equal(winnerOf(play(start(), 1, 2, 2, 1)), null);
  assert.equal(winnerOf(play(start(), 0, 0, 0, 0)), null);
});

test('a corrected score replaces the turn, any number of times, and changes nothing else', () => {
  const before = play(start(), 3, 5);
  let match = before;
  for (const score of [6, 5, 6, 4]) match = withScore(match, 1, score);
  assert.deepEqual(match.scores, [3, 4]);
  assert.deepEqual(before.scores, [3, 5]);
  assert.equal(currentTurn(match), 2);
  assert.equal(withScore(match, 3, 9), match); // a turn that has not come yet
});

test('a rematch keeps the settings, and the other player starts', () => {
  const first = withShown(play(start(), 3, 5, 4, 0), 'Alpha');
  const second = rematch(first);
  assert.deepEqual(second, { ...start(), first: 1 });
  assert.deepEqual([0, 1, 2, 3].map((turn) => playerOf(second, turn)), [1, 0, 1, 0]);
  assert.deepEqual(scoresOf(play(second, 7, 2, 8, 1), 0), [2, 1]);
  assert.deepEqual(rematch(second), start());
});

test('words shown in the match come after all others, the one shown longest ago first', () => {
  let match = start();
  for (const name of ['Alpha', 'Ocean’s Eleven', 'Gamma', 'ALPHA']) match = withShown(match, name);
  assert.equal(match.shown.length, 3);
  const names = newWordsFirst(match, cards('Gamma', 'New 1', 'Alpha', "Ocean's Eleven", 'New 2')).map((card) => card.name);
  assert.deepEqual(names, ['New 1', 'New 2', "Ocean's Eleven", 'Gamma', 'Alpha']);
  assert.deepEqual(newWordsFirst(match, []), []);
});

test('only the words not yet shown are arranged, and a shown name of two decks comes up once', () => {
  const match = withShown(withShown(start(), 'Alpha'), 'Beta');
  const mixed = cards('Beta', 'New 1', 'ALPHA', 'New 2', 'Alpha', 'beta');
  const names = newWordsFirst(match, mixed, (part) => part.toReversed()).map((card) => card.name);
  assert.deepEqual(names, ['New 2', 'New 1', 'ALPHA', 'Beta']);
});

test('a saved match comes back the same', () => {
  const backend = fakeBackend();
  const match = withShown(play(start({ first: 1, deckIds: ['movies', 'dnd'] }), 3), '__proto__');
  createMatchStore(backend).setMatch(match);
  assert.deepEqual(createMatchStore(backend).getMatch(), match);
  createMatchStore(backend).setMatch(null);
  assert.equal(createMatchStore(backend).getMatch(), null);
});

test('a damaged match reads as no match', () => {
  const good = play(start(), 3, 5);
  assert.deepEqual(cleanMatch(good), good);
  for (const bad of [
    null, undefined, 5, 'x', [], {}, { ...good, names: ['Ann'] }, { ...good, names: ['Ann', 5] }, { ...good, turns: 4 },
    { ...good, turns: '2' }, { ...good, first: 2 }, { ...good, deckIds: [] }, { ...good, deckIds: [null] },
    { ...good, deckIds: 'movies' }, { ...good, seconds: 61 }, { ...good, scores: null }, { ...good, scores: [1, -1] },
    { ...good, scores: [1.5] }, { ...good, scores: [1, 2, 3, 4, 5] },
  ]) assert.equal(cleanMatch(bad), null, JSON.stringify(bad));
  assert.deepEqual(cleanMatch({ ...good, shown: ['a', 5, null] }).shown, ['a']);
  assert.deepEqual(cleanMatch({ ...good, shown: 'a' }).shown, []);
});

test('names and turns are remembered apart from the match', () => {
  const backend = fakeBackend();
  const store = createMatchStore(backend);
  assert.deepEqual(store.getSetup(), { names: ['', ''], turns: 3 });
  store.setSetup({ names: [' Ann ', ''], turns: 5 });
  store.setMatch(start());
  store.setMatch(null);
  assert.deepEqual(createMatchStore(backend).getSetup(), { names: ['Ann', ''], turns: 5 });
  store.setSetup({ names: [], turns: 4 });
  assert.deepEqual(store.getSetup(), { names: ['', ''], turns: 3 });
});

test('a store that is missing, blocked, full or corrupt never throws', () => {
  for (const text of ['{', 'null', '5', '[]', '"x"', '{"names":5,"turns":{},"match":[]}']) {
    const store = createMatchStore(fakeBackend(text));
    assert.equal(store.getMatch(), null);
    assert.deepEqual(store.getSetup(), { names: ['', ''], turns: 3 });
  }
  const refuse = () => { throw new Error('blocked'); };
  for (const backend of [null, { getItem: refuse, setItem: refuse }, { ...fakeBackend(), setItem: refuse }]) {
    const store = createMatchStore(backend);
    store.setSetup({ names: ['Ann', 'Bob'], turns: 1 });
    store.setMatch(play(start(), 3)); // still kept for this session
    assert.deepEqual(store.getMatch().scores, [3]);
    assert.deepEqual(store.getSetup(), { names: ['Ann', 'Bob'], turns: 1 });
    store.setMatch(null);
    assert.equal(store.getMatch(), null);
  }
});
