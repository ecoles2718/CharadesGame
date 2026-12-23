import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIX, cleanMix, drawEvenly, gameKey, isMix } from '../js/mix.js';
import { putLast } from '../js/words.js';

const deck = (deckId, ...names) => names.map((name) => ({ name, detail: null, deckId }));
const many = (deckId, n) => deck(deckId, ...Array.from({ length: n }, (_, i) => `${deckId} ${i}`));
const names = (cards) => cards.map((card) => card.name);

/** The same "random" numbers on every run. */
function seeded(seed = 1) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

test('a mix has at least two different decks', () => {
  assert.deepEqual(cleanMix(['b', 'a', 'b']), ['b', 'a']);
  for (const bad of [undefined, null, 5, 'ab', {}, [], ['a'], ['a', 'a'], ['a', '', 5, null]]) assert.equal(cleanMix(bad), null);
});

test('decks that no longer exist fall out of a mix', () => {
  assert.deepEqual(cleanMix(['a', 'gone', 'b'], ['a', 'b', 'c']), ['a', 'b']);
  assert.equal(cleanMix(['a', 'gone'], ['a', 'b', 'c']), null);
  assert.equal(cleanMix(['a', 'b'], []), null);
});

test('the high-score key does not depend on the order, and one deck keeps its own', () => {
  assert.equal(gameKey(['movies']), 'movies');
  assert.equal(gameKey(['movies', 'movies']), 'movies');
  assert.equal(gameKey(['movies', 'dnd', 'claude-dnd']), 'mix:claude-dnd+dnd+movies');
  assert.equal(gameKey(['dnd', 'claude-dnd', 'movies']), gameKey(['movies', 'dnd', 'claude-dnd']));
  assert.notEqual(gameKey(['a+b', 'c']), gameKey(['a', 'b+c']));
  const ids = ['b', 'a'];
  gameKey(ids);
  assert.deepEqual(ids, ['b', 'a']);
});

test('a game with several decks is a mix', () => {
  assert.equal(isMix({ deckIds: ['a', 'b'] }), true);
  assert.equal(isMix({ deckIds: ['a'] }), false);
  assert.equal(isMix(null), false);
});

test('no deck in the list has the id that stands for a mix', () => {
  const ids = JSON.parse(readFileSync(new URL('../decks/index.json', import.meta.url), 'utf8')).map((item) => item.id);
  assert.ok(!ids.includes(MIX));
  assert.ok(!ids.some((id) => id.startsWith('mix:')));
});

test('a draw has every card once, and leaves the given list alone', () => {
  const cards = [...many('a', 50), ...many('b', 7)];
  const before = [...cards];
  const drawn = drawEvenly(cards);
  assert.deepEqual(new Set(drawn), new Set(cards));
  assert.equal(drawn.length, cards.length);
  assert.deepEqual(cards, before);
  assert.deepEqual(drawEvenly([]), []);
});

test('a small deck comes up as often as a big one until it is empty', () => {
  const random = seeded();
  let small = 0;
  for (let i = 0; i < 400; i++) {
    const first = drawEvenly([...many('big', 1000), ...many('small', 20), ...many('mid', 100)], random).slice(0, 15);
    small += first.filter((card) => card.deckId === 'small').length;
  }
  const share = small / (400 * 15);
  assert.ok(share > 0.3 && share < 0.37, String(share));
});

test('cards of one deck are fully shuffled', () => {
  const random = seeded(7);
  const firsts = new Map();
  for (let i = 0; i < 3000; i++) {
    const [{ name }] = drawEvenly(many('a', 3), random);
    firsts.set(name, (firsts.get(name) ?? 0) + 1);
  }
  for (const count of firsts.values()) assert.ok(count > 880 && count < 1120, String(count));
  assert.equal(firsts.size, 3);
});

test('a name that is in several decks comes up once, from any of them', () => {
  const cards = [...deck('a', 'Ocean’s Eleven', 'Ghost'), ...deck('b', "OCEAN'S ELEVEN", 'Other'), ...deck('c', "Ocean's Eleven")];
  const random = seeded(3);
  const from = new Set();
  for (let i = 0; i < 100; i++) {
    const drawn = drawEvenly(cards, random);
    assert.deepEqual(names(drawn).map((name) => name.toLowerCase().replace('’', "'")).sort(), ['ghost', "ocean's eleven", 'other']);
    from.add(drawn.find((card) => /ocean/i.test(card.name)).deckId);
  }
  assert.deepEqual([...from].sort(), ['a', 'b', 'c']);
});

test('late cards come after all others, and both parts are drawn evenly', () => {
  const cards = [...many('big', 300), ...many('small', 30)];
  const isLate = (card) => Number(card.name.split(' ')[1]) % 2 === 1;
  const random = seeded(5);
  let small = 0;
  for (let i = 0; i < 200; i++) {
    const drawn = putLast(cards, isLate, (part) => drawEvenly(part, random));
    assert.ok(!drawn.slice(0, 165).some(isLate));
    assert.ok(drawn.slice(165).every(isLate));
    small += [...drawn.slice(0, 10), ...drawn.slice(165, 175)].filter((card) => card.deckId === 'small').length;
  }
  const share = small / (200 * 20);
  assert.ok(share > 0.46 && share < 0.54, String(share));
});

test('a word of two decks of one family comes with its small text, whichever deck it is drawn from', () => {
  const plain = { name: 'Alpha', detail: null, deckId: 'films' };
  const full = { name: 'ALPHA', detail: 'Directed by A', deckId: 'claude-films' };
  const other = { name: 'Alpha', detail: 'A letter', deckId: 'letters' };
  for (const random of [() => 0, () => 0.99]) {
    assert.deepEqual(drawEvenly([plain, full], random), [full]);
  }
  const easy = { ...plain, deckId: 'claude-films-easy' };
  assert.deepEqual(drawEvenly([easy, full], () => 0), [full]);
  assert.deepEqual(drawEvenly([plain, { ...full, deckId: 'claude-films-hard' }], () => 0)[0].detail, 'Directed by A');
  assert.deepEqual(drawEvenly([plain, other], () => 0), [plain]); // not the same family: another meaning
});
