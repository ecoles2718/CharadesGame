import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDeck } from '../js/engine.js';
import { partnerOf, putLast, wordKey } from '../js/words.js';

test('case, curly quotes and the way accents are stored make no difference to a word', () => {
  assert.equal(wordKey('Ocean’s Eleven'), wordKey("OCEAN'S eleven"));
  assert.equal(wordKey('Amélie'), wordKey('Ame\u0301lie'));
  assert.notEqual(wordKey('Amelie'), wordKey('Amélie'));
  assert.equal(parseDeck('Ocean’s Eleven\nocean\'s eleven').length, 1); // the same rule
});

test('a deck and its bigger one are partners of each other', () => {
  assert.equal(partnerOf('movies'), 'claude-movies');
  assert.equal(partnerOf('claude-movies'), 'movies');
});

test('every original deck and Claude version in the list has its partner in the list', () => {
  const decks = JSON.parse(readFileSync(new URL('../decks/index.json', import.meta.url), 'utf8'));
  const ids = decks.map((deck) => deck.id);
  const paired = decks.filter((deck) => ['Your originals', 'Claude versions'].includes(deck.group));
  assert.equal(paired.length, 16);
  for (const { id } of paired) assert.ok(ids.includes(partnerOf(id)), id);
});

test('putLast keeps every card and the order within both parts', () => {
  assert.deepEqual(putLast([1, 2, 3, 4, 5, 6], (n) => n % 2), [2, 4, 6, 1, 3, 5]);
  assert.deepEqual(putLast([1, 2], () => true), [1, 2]);
  assert.deepEqual(putLast([1, 2], () => false), [1, 2]);
  assert.deepEqual(putLast([], () => true), []);
  assert.deepEqual(putLast([1, 2, 3, 4], (n) => n % 2, (part) => part.toReversed()), [4, 2, 3, 1]);
});
