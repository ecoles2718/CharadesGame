import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDeck } from '../js/engine.js';
import { DIRECTORS_DECK, LEVELS, familyOf, ofLevel, putLast, wordKey } from '../js/words.js';

test('case, curly quotes and the way accents are stored make no difference to a word', () => {
  assert.equal(wordKey('Ocean’s Eleven'), wordKey("OCEAN'S eleven"));
  assert.equal(wordKey('Amélie'), wordKey('Ame\u0301lie'));
  assert.notEqual(wordKey('Amelie'), wordKey('Amélie'));
  assert.equal(parseDeck('Ocean’s Eleven\nocean\'s eleven').length, 1); // the same rule
});

test('a deck, its bigger one and the three levels of that are one family, with the directors for movies, whichever you start from', () => {
  const family = ['movies', 'claude-movies', 'claude-movies-easy', 'claude-movies-medium', 'claude-movies-hard', DIRECTORS_DECK];
  for (const id of family) assert.deepEqual(familyOf(id), family, id);
  assert.ok(familyOf('claude-harder-science-hard').includes('harder-science'));
  for (const id of ['science', 'harder-science', 'own-a1', '__proto__']) {
    assert.ok(familyOf(id).includes(id), id);
    assert.ok(!familyOf(id).some((other) => family.includes(other)), id);
  }
  assert.ok(!familyOf('science').some((id) => familyOf('harder-science').includes(id)));
});

test('a level deck has the words of its level, in the order and with the small text of the big deck', () => {
  const cards = parseDeck('One | a\nTwo\nThree | c\nOcean’s | d\nNew');
  const levels = parseDeck("one | easy\nTwo | easy medium\nThree | hard\nOcean's | medium  hard\nGone | easy");
  const names = (level) => ofLevel(cards, levels, level).map((card) => card.name).join();
  assert.deepEqual(LEVELS.map(names), ['One,Two', 'Two,Ocean’s', 'Three,Ocean’s']);
  assert.equal(ofLevel(cards, levels, 'easy')[0], cards[0]);
  assert.equal(names('expert') + names(undefined), '');
});

test('every original deck and Claude version in the list has its whole family in the list', () => {
  const decks = JSON.parse(readFileSync(new URL('../decks/index.json', import.meta.url), 'utf8'));
  const ids = decks.map((deck) => deck.id);
  const paired = decks.filter((deck) => ['Your originals', 'Claude versions'].includes(deck.group));
  assert.equal(paired.length, 17); // two of each, and the movies with directors
  for (const { id } of paired) assert.ok(familyOf(id).every((other) => ids.includes(other)), id);
});

test('putLast keeps every card and the order within both parts', () => {
  assert.deepEqual(putLast([1, 2, 3, 4, 5, 6], (n) => n % 2), [2, 4, 6, 1, 3, 5]);
  assert.deepEqual(putLast([1, 2], () => true), [1, 2]);
  assert.deepEqual(putLast([1, 2], () => false), [1, 2]);
  assert.deepEqual(putLast([], () => true), []);
  assert.deepEqual(putLast([1, 2, 3, 4], (n) => n % 2, (part) => part.toReversed()), [4, 2, 3, 1]);
});
