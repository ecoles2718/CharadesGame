import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_CARDS, MAX_PHOTO_SIDE, fileNameOf, photoIn, pictureInfo, readDeck, writeDeck } from '../js/deck-file.js';
import { LIMITS } from '../js/decks.js';

const bytesOf = (path) => new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
const webp = bytesOf('pictures/flags/france.webp');
const png = bytesOf('icons/icon-192.png');
const dataUrl = (bytes, type) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const deck = {
  id: 'own-secret',
  name: 'Ours “é”',
  cards: [{ name: 'Our Dog', detail: 'Rex · 犬 🐕' }, { name: 'Aunt', detail: null }, { name: 'Lake', detail: null }],
};
const file = (cards, more = {}) => JSON.stringify({ app: 'emilys-charades', version: 1, deck: { name: 'A', cards }, ...more });

test('a deck comes out of a file as it went in', async () => {
  const photos = { 'Our Dog': new Blob([webp], { type: 'image/webp' }), Lake: new Blob([png], { type: 'image/png' }) };
  const made = await writeDeck(deck, (name) => (photos[name] ? Promise.resolve(photos[name]) : null));
  assert.equal(made.photos, 2);
  assert.equal(made.missing, 0);
  assert.ok(!made.text.includes('own-secret'));
  const read = readDeck(made.text);
  assert.equal(read.name, deck.name);
  assert.deepEqual(read.cards, deck.cards);
  assert.deepEqual(read.photos.map(({ name }) => name), ['Our Dog', 'Lake']);
  const [dog, lake] = read.photos.map(({ data }) => photoIn(data));
  assert.equal(dog.type, 'image/webp');
  assert.deepEqual(new Uint8Array(await dog.arrayBuffer()), webp);
  assert.deepEqual(new Uint8Array(await lake.arrayBuffer()), png);
});

test('the format stays the same, so that older files keep working', async () => {
  const { text } = await writeDeck({ name: 'A', cards: [{ name: 'One', detail: 'small' }, { name: 'Two', detail: null }] });
  assert.equal(text, '{"app":"emilys-charades","version":1,"deck":{"name":"A","cards":[{"name":"One","detail":"small"},{"name":"Two"}]}}');
});

test('photos that do not fit or can not be read are counted, and the words are there', async () => {
  const photoOf = async (name) => {
    if (name === 'Aunt') throw new Error('gone');
    return name === 'Lake' ? null : new Blob([webp], { type: 'image/webp' });
  };
  const all = await writeDeck(deck, photoOf);
  assert.deepEqual([all.photos, all.missing], [1, 2]);
  const size = new Blob([all.text]).size;
  assert.equal((await writeDeck(deck, photoOf, undefined, size)).photos, 1);
  const small = await writeDeck(deck, photoOf, undefined, size - 1);
  assert.deepEqual([small.photos, small.missing], [0, 3]);
  assert.equal(readDeck(small.text).cards.length, 3);
});

test('making a file can be stopped, and a deck that could not be read back is not made', async () => {
  assert.equal(await writeDeck(deck, undefined, (n) => n < 2), null);
  const cards = Array.from({ length: MAX_CARDS + 1 }, (_, i) => ({ name: `${i}`, detail: null }));
  assert.deepEqual(await writeDeck({ name: 'A', cards }), { problem: 'large' });
  assert.deepEqual(readDeck(file(cards)), { problem: 'large' });
  assert.equal(readDeck(file(cards.slice(1))).cards.length, MAX_CARDS);
});

test('anything that is not a deck is refused', () => {
  const bad = ['', 'null', '5', '[]', '"a"', '{}', '{', '\u0000', '<html>', '['.repeat(100000),
    file([], { app: 'other' }), file([], { version: 0 }), file([], { version: '1' }), file([], { version: 1.5 }),
    file([], { deck: null }), file([], { deck: { name: '', cards: [] } }), file([], { deck: { name: 5, cards: [] } }),
    file([], { deck: { name: 'A' } }), file([], { deck: { name: 'A', cards: { length: 3 } } })];
  for (const text of bad) assert.deepEqual(readDeck(text), { problem: 'bad' }, text.slice(0, 80));
  assert.deepEqual(readDeck(file([{ name: 'One' }], { version: 2 })), { problem: 'newer' });
  for (const cards of [[], [null, 5, 'x', [], {}, { name: ' ' }, { name: {} }]]) {
    assert.deepEqual(readDeck(file(cards)), { problem: 'empty' });
  }
});

test('texts are tidied and cut, and only the known fields are kept', () => {
  const read = readDeck(file([
    { name: `  a\n\tb ${'x'.repeat(5e6)}`, detail: 'y'.repeat(5000), evil: 1, id: 'movies', deckId: 'movies' },
    { name: 'One', detail: { toString: 1 }, photo: 7 },
    { name: 'ONE', photo: 'data:late' },
    { name: '__proto__', detail: '<img src=x onerror=alert(1)>' },
  ]));
  assert.deepEqual(read.cards.map((card) => [...card.name].length), [LIMITS.word, 3, 9]);
  assert.ok(read.cards[0].name.startsWith('a b xxx'));
  assert.equal(read.cards[0].detail.length, LIMITS.detail);
  assert.deepEqual(Object.keys(read.cards[0]), ['name', 'detail']);
  assert.deepEqual(read.cards[1], { name: 'One', detail: null });
  assert.deepEqual(read.photos, [], 'a word that is there twice, and what is no text');
  assert.equal(readDeck(file([{ name: 'One' }], { deck: { name: 'n'.repeat(99), cards: [{ name: 'One' }] } })).name.length, LIMITS.deck);
});

test('only a WebP, JPEG or PNG of a sensible size counts as a photo, whatever it says it is', () => {
  assert.equal(photoIn(dataUrl(png, 'image/webp')).type, 'image/png', 'the type of what is really in it');
  const bad = ['', 'https://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,', 'data:image/png;base64,%%%',
    dataUrl(png, 'image/svg+xml'), dataUrl(png, 'text/html'), dataUrl(Buffer.from('<svg onload="x"/>'), 'image/png'),
    dataUrl(Buffer.from('GIF89a, and then some more of it'), 'image/png'), dataUrl(png.slice(0, 18), 'image/png')];
  for (const data of bad) assert.equal(photoIn(data), null, data.slice(0, 40));
  const sized = (width, height) => {
    const bytes = Buffer.from(png);
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    return photoIn(dataUrl(bytes, 'image/png'));
  };
  assert.ok(sized(MAX_PHOTO_SIDE, MAX_PHOTO_SIDE));
  assert.equal(sized(MAX_PHOTO_SIDE + 1, 10), null);
  assert.equal(sized(10, 0xFFFFFFFF), null);
  assert.equal(sized(0, 10), null);
});

test('the size is read from each kind of picture, also from one that ends too soon', () => {
  const jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xC4, 0, 2, 0xFF, 0xC2, 0, 8, 8, 1, 0x2C, 2, 0x58, 3];
  const riff = (kind, ...rest) => [...Buffer.from(`RIFF....WEBP${kind}....`), ...rest];
  const info = (bytes) => pictureInfo(new Uint8Array(bytes));
  assert.deepEqual(info(png), { type: 'image/png', width: 192, height: 192 });
  assert.deepEqual(info(jpeg), { type: 'image/jpeg', width: 600, height: 300 });
  assert.deepEqual(info(riff('VP8X', 0, 0, 0, 0, 0xFF, 0, 1, 9, 0, 0)), { type: 'image/webp', width: 65792, height: 10 });
  assert.deepEqual(info(riff('VP8L', 0x2F, 0x63, 0x40, 0x0C, 0)), { type: 'image/webp', width: 100, height: 50 });
  const { type, width, height } = info(webp);
  assert.ok(type === 'image/webp' && width > 100 && width <= 960 && height > 100 && height <= 640);
  for (let end = 0; end < 20; end++) {
    for (const bytes of [jpeg, png, webp]) assert.equal(info(bytes.slice(0, end)), null);
  }
  assert.equal(info([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0xFF, 0xFF]), null);
});

test('a file has a name that can be saved everywhere, and one that Chrome shares', () => {
  assert.equal(fileNameOf('Our Pets'), 'Our Pets.charades.txt');
  assert.equal(fileNameOf('../a/b: "50%"?'), 'a b 50.charades.txt');
  assert.equal(fileNameOf('Été 🎉'), 'Été 🎉.charades.txt');
  assert.equal(fileNameOf('???'), 'Deck.charades.txt');
});
