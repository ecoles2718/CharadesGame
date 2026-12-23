// Checks the files of the game themselves: the decks, the pictures and what is saved for offline play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { parseDeck } from '../js/engine.js';
import { isOwnDeck } from '../js/decks.js';
import { picturePath, pictureSlug } from '../js/pictures.js';
import { makeList, toText } from '../tools/make-list.mjs';

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8');
const list = (path) => (existsSync(at(path)) ? readdirSync(at(path)) : []);

const decks = JSON.parse(read('decks/index.json'));
const cardsOf = (deck) => (existsSync(at(`decks/${deck.file}`)) ? parseDeck(read(`decks/${deck.file}`)) : []);
const cached = [...read('sw.js').match(/const FILES = \[(.*?)\];/s)[1].matchAll(/'(.*?)'/g)].map((match) => match[1]);
const MAX_KB = 90;

test('every deck in the menu is complete and has its own id, name and file', () => {
  for (const key of ['id', 'name', 'file']) {
    assert.ok(decks.every((deck) => typeof deck[key] === 'string' && deck[key]), key);
    assert.equal(new Set(decks.map((deck) => deck[key].toLowerCase())).size, decks.length, key);
  }
  for (const { id, group, how } of decks) {
    assert.ok(group, `${id} has a group`);
    assert.ok(how === undefined || (how && how.length <= 90), `${id}: how`);
    assert.ok(id !== 'mix' && !isOwnDeck(id), id);
  }
  assert.equal(decks[0].id, 'characters', 'the deck of a first visit');
  assert.deepEqual(readdirSync(at('decks/')).filter((file) => file.endsWith('.txt')).sort(), decks.map((deck) => deck.file).sort());
});

for (const deck of decks) {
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
  assert.ok(read('pictures/list.json') === toText(makeList()), 'run: node tools/make-list.mjs');
});

test('everything the game needs is saved for offline play', () => {
  assert.deepEqual(cached.filter((file) => file !== './' && !existsSync(at(file))), [], 'in sw.js but not there');
  assert.equal(new Set(cached).size, cached.length);
  const needed = [
    ...decks.map((deck) => `decks/${deck.file}`),
    ...list('js/').map((file) => `js/${file}`),
    ...list('css/').map((file) => `css/${file}`),
    'decks/index.json',
    'pictures/list.json',
  ];
  assert.deepEqual(needed.filter((file) => !cached.includes(file)), [], 'missing in sw.js');
  assert.deepEqual(cached.filter((file) => file.endsWith('.webp')), [], 'pictures have a cache of their own');
});
