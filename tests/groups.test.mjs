import test from 'node:test';
import assert from 'node:assert/strict';
import { groupDecks, howOf } from '../js/groups.js';

const deck = (id, group, how) => ({ id, group, how });
const shape = (decks) => groupDecks(decks).map(({ name, decks: list }) => `${name}: ${list.map(({ id }) => id).join()}`);

test('groups and the decks in them keep the order of the list', () => {
  assert.deepEqual(shape([deck('a', 'One'), deck('b', 'Two'), deck('c', 'One')]), ['One: a,c', 'Two: b']);
  assert.deepEqual(groupDecks([]), []);
});

test('a deck without a group is still in the menu', () => {
  assert.deepEqual(shape([deck('a'), deck('b', 'Two'), deck('c', ''), deck('d', 7)]), [': a,c,d', 'Two: b']);
});

test('several decks have a rule of play only if it is the same for all', () => {
  assert.equal(howOf([deck('a', 'One', 'Hum it.')]), 'Hum it.');
  assert.equal(howOf([deck('a', 'One', 'Hum it.'), deck('b', 'One', 'Hum it.')]), 'Hum it.');
  assert.equal(howOf([deck('a', 'One', 'Hum it.'), deck('b', 'One', 'Act it.')]), '');
  assert.equal(howOf([deck('a', 'One', 'Hum it.'), deck('b')]), '', 'one has none');
  assert.equal(howOf([deck('a')]), '');
  assert.equal(howOf([]), '');
});
