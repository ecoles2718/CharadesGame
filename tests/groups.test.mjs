import test from 'node:test';
import assert from 'node:assert/strict';
import { NORMAL_TAG, groupDecks, howOf, labelsOf } from '../js/groups.js';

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

test('in a mix, every card says its deck, and how to play it if that is not the same for all', () => {
  const hum = { id: 'hum', name: 'Hum It', how: 'Hum the tune. No lyrics!', tag: 'Hum only' };
  const act = { id: 'act', name: 'Act It', how: 'Just act.' };
  const plain = { id: 'plain', name: 'Animals' };
  const other = { id: 'other', name: 'Jobs' };
  assert.deepEqual([...labelsOf([hum, act, plain])], [
    ['hum', { name: 'Hum It', rule: 'Hum only' }],
    ['act', { name: 'Act It', rule: 'Just act.' }],
    ['plain', { name: 'Animals', rule: NORMAL_TAG }],
  ]);
  assert.deepEqual([...labelsOf([plain, other])], [['plain', { name: 'Animals', rule: '' }], ['other', { name: 'Jobs', rule: '' }]]);
  assert.equal(labelsOf([hum, { ...hum, id: 'hum2' }]).get('hum2').rule, '');
  assert.equal(labelsOf([hum]).size, 0, 'one deck: its rule is on the menu');
});
