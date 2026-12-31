// Checks the files of the game themselves: the decks, the pictures and what is saved for offline play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { parseDeck } from '../js/engine.js';
import { isOwnDeck } from '../js/decks.js';
import { picturePath, pictureSlug } from '../js/pictures.js';
import { DIRECTORS_DECK, LEVELS, ofLevel, wordKey } from '../js/words.js';
import { filesIn, makeList, toText, withVersion } from '../tools/update-version.mjs';

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8');
const list = (path) => (existsSync(at(path)) ? readdirSync(at(path)) : []);

const decks = JSON.parse(read('decks/index.json'));
const cardsOf = (deck) => (existsSync(at(`decks/${deck.file}`)) ? parseDeck(read(`decks/${deck.file}`)) : []);
const levelDecks = decks.filter((deck) => deck.level);
const bigDecks = decks.filter((deck) => !deck.level); // each has a file of its own
const cached = filesIn(read('sw.js'));
const MAX_KB = 90;

test('every deck in the menu is complete and has its own id, name and file', () => {
  for (const [key, list] of [['id', decks], ['name', decks], ['file', bigDecks]]) {
    assert.ok(decks.every((deck) => typeof deck[key] === 'string' && deck[key]), key);
    assert.equal(new Set(list.map((deck) => deck[key].toLowerCase())).size, list.length, key);
  }
  for (const { id, group, how, tag } of decks) {
    assert.ok(group, `${id} has a group`);
    assert.ok(how === undefined || (how && how.length <= 90), `${id}: how`);
    assert.ok(how === undefined ? tag === undefined : tag && tag.length <= 25, `${id}: tag`);
    assert.ok(id !== 'mix' && !isOwnDeck(id), id);
  }
  assert.equal(decks[0].id, 'characters', 'the deck of a first visit');
  assert.deepEqual(readdirSync(at('decks/')).filter((file) => file.endsWith('.txt')).sort(), bigDecks.map((deck) => deck.file).sort());
});

for (const deck of bigDecks) {
  test(`decks/${deck.file}: words, and no name twice`, () => {
    const lines = read(`decks/${deck.file}`).replace(/\r?\n$/, '').split(/\r?\n/);
    const cards = parseDeck(lines.join('\n'));
    assert.ok(cards.length >= 2);
    const seen = new Set();
    const lost = lines.filter((line) => {
      const name = parseDeck(line)[0]?.name.toLowerCase();
      if (name && !seen.has(name)) return !seen.add(name);
      return true;
    });
    assert.deepEqual(lost, [], 'empty lines or names that are there twice');
    assert.equal(cards.length, lines.length);
  });
}

test('the big Claude decks each have an easy, a medium and a hard one', () => {
  const claude = decks.filter((deck) => deck.group === 'Claude versions' && deck.id !== DIRECTORS_DECK);
  assert.equal(claude.length, 8);
  assert.deepEqual(levelDecks, LEVELS.flatMap((level) => {
    const label = `${level[0].toUpperCase()}${level.slice(1)}`;
    return claude.map(({ id, name, file }) => ({
      id: `${id}-${level}`, name: `${name} (${label})`, file, level, group: `Claude: ${label}`,
    }));
  }));
  assert.deepEqual(list('decks/levels/').sort(), claude.map((deck) => deck.file).sort());
});

test('Claude Movies has only titles, and the deck with directors has the same films in the same order', () => {
  const films = cardsOf(decks.find((deck) => deck.id === 'claude-movies'));
  const directed = cardsOf(decks.find((deck) => deck.id === DIRECTORS_DECK));
  assert.deepEqual(films.filter((card) => card.detail), []);
  assert.deepEqual(directed.filter((card) => !/^Directed by \S/.test(card.detail)), []);
  assert.deepEqual(directed.map((card) => card.name), films.map((card) => card.name));
});

for (const file of new Set(levelDecks.map((deck) => deck.file))) {
  test(`decks/levels/${file}: one line for each word, in the same order, and enough words in each level`, () => {
    const cards = parseDeck(read(`decks/${file}`));
    const lines = read(`decks/levels/${file}`).replace(/\r?\n$/, '').split(/\r?\n/);
    const levels = parseDeck(lines.join('\n'));
    assert.equal(levels.length, lines.length, 'no empty lines, and no name twice');
    assert.deepEqual(levels.map((card) => wordKey(card.name)), cards.map((card) => wordKey(card.name)));
    const known = ['easy', 'medium', 'hard', 'easy medium', 'medium hard'];
    assert.deepEqual(levels.filter((card) => !known.includes(card.detail)), [], `each is one of: ${known.join(', ')}`);
    for (const level of LEVELS) assert.ok(ofLevel(cards, levels, level).length >= 80, level);
  });
}

for (const deck of decks.filter((other) => other.pictures)) {
  test(`pictures/${deck.pictures}/: one picture for each card, and no others`, () => {
    const cards = cardsOf(deck);
    assert.ok(cards.length, 'the deck has cards');
    assert.equal(new Set(cards.map((card) => pictureSlug(card.name))).size, cards.length, 'each name has its own file name');
    const wanted = cards.map((card) => picturePath(deck.pictures, card.name).split('/')[1]);
    const files = list(`pictures/${deck.pictures}/`);
    assert.deepEqual(wanted.filter((file) => !files.includes(file)), [], 'cards without a picture');
    assert.deepEqual(files.filter((file) => !wanted.includes(file)), [], 'pictures without a card');
    const big = files.filter((file) => statSync(at(`pictures/${deck.pictures}/${file}`)).size > MAX_KB * 1024);
    assert.deepEqual(big, [], `over ${MAX_KB} KB`);
  });
}

test('there are no folders of pictures without a deck', () => {
  const folders = readdirSync(at('pictures/'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  assert.deepEqual(folders.filter((name) => !decks.some((deck) => deck.pictures === name)), []);
});

test('pictures/list.json is up to date', () => {
  assert.ok(read('pictures/list.json') === toText(makeList()), 'run: node tools/update-version.mjs');
});

test('sw.js has the version of the files as they are now', () => {
  assert.ok(read('sw.js') === withVersion(read('sw.js')), 'run: node tools/update-version.mjs');
  const changed = withVersion(read('sw.js'), (file) => `${read(file)} `);
  assert.notEqual(changed, read('sw.js'), 'every change makes another version');
});

test('everything the game needs is saved for offline play', () => {
  assert.deepEqual(cached.filter((file) => file !== './' && !existsSync(at(file))), [], 'in sw.js but not there');
  assert.equal(new Set(cached).size, cached.length);
  const needed = [
    ...bigDecks.map((deck) => `decks/${deck.file}`),
    ...list('decks/levels/').map((file) => `decks/levels/${file}`),
    ...list('js/').map((file) => `js/${file}`),
    ...list('css/').map((file) => `css/${file}`),
    'decks/index.json',
    'pictures/list.json',
  ];
  assert.deepEqual(needed.filter((file) => !cached.includes(file)), [], 'missing in sw.js');
  assert.deepEqual(cached.filter((file) => file.endsWith('.webp')), [], 'pictures have a cache of their own');
});
