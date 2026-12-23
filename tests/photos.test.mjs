import test from 'node:test';
import assert from 'node:assert/strict';
import { DECKS_KEY, addWord, createDeckStore, newDeck, putBack, removeWord, renameDeck } from '../js/decks.js';
import { createPhotoDb, createPhotoStore } from '../js/photos.js';

/** Does what createPhotoDb() does, without a browser. */
function memory() {
  const map = new Map();
  const id = (key) => JSON.stringify(key);
  return {
    map,
    error: null,
    async keys() { return [...map.keys()].map((key) => JSON.parse(key)); },
    async get(key) { return map.get(id(key)); },
    async put(key, photo) { if (this.error) throw this.error; map.set(id(key), photo); },
    async remove(key) { map.delete(id(key)); },
    async removeDeck(deckId) { for (const key of map.keys()) if (JSON.parse(key)[0] === deckId) map.delete(key); },
  };
}
const photo = (text) => new Blob([text], { type: 'image/webp' });
const read = async (url) => (url ? (await fetch(url)).text() : null);

test('a photo is found by deck and word, after a restart too', async () => {
  const backend = memory();
  assert.equal(await createPhotoStore(backend).save('own-a', 'Our Dog', photo('dog')), null);
  const photos = createPhotoStore(backend);
  assert.equal(photos.has('own-a', 'Our Dog'), false, 'not loaded yet');
  assert.equal(await photos.load(), true);
  assert.ok(photos.has('own-a', 'our dog'), 'words are compared as everywhere');
  assert.ok(!photos.has('own-b', 'Our Dog'));
  assert.equal(await read(await photos.url('own-a', 'Our Dog')), 'dog');
  assert.equal(await photos.url('own-a', 'cat'), null);
  assert.equal(await (await photos.get('own-a', 'our dog')).text(), 'dog');
  assert.equal(await photos.get('own-a', 'cat'), null);
});

test('a changed photo replaces the old one', async () => {
  const photos = createPhotoStore(memory());
  await photos.save('own-a', 'dog', photo('one'));
  const first = await photos.url('own-a', 'dog');
  await photos.save('own-a', 'dog', photo('two'));
  const second = await photos.url('own-a', 'dog');
  assert.notEqual(first, second);
  assert.equal(await read(second), 'two');
});

test('a removed photo is gone, and undo brings it back, however fast it is', async () => {
  const backend = memory();
  const photos = createPhotoStore(backend);
  await photos.save('own-a', 'dog', photo('dog'));
  const taken = photos.take('own-a', 'dog');
  assert.ok(!photos.has('own-a', 'dog'), 'at once');
  assert.equal(await (await taken).text(), 'dog');
  assert.equal(backend.map.size, 0);
  await photos.save('own-a', 'dog', await taken);
  assert.equal(await read(await photos.url('own-a', 'dog')), 'dog');
  photos.take('own-a', 'dog');
  await photos.save('own-a', 'dog', photo('new')); // not waiting for the removal
  assert.equal(await read(await photos.url('own-a', 'dog')), 'new');
  assert.equal(await photos.take('own-a', 'cat'), null);
});

test('deleting a deck deletes only its photos', async () => {
  const backend = memory();
  const photos = createPhotoStore(backend);
  await photos.save('own-a', 'dog', photo('1'));
  await photos.save('own-a', 'cat', photo('2'));
  await photos.save('own-ab', 'dog', photo('3'));
  await photos.removeDeck('own-a');
  assert.deepEqual([...backend.map.keys()], ['["own-ab","dog"]']);
  assert.ok(!photos.has('own-a', 'dog') && photos.has('own-ab', 'dog'));
});

test('a full or missing database is reported and never throws', async () => {
  const backend = memory();
  const photos = createPhotoStore(backend);
  backend.error = new DOMException('no room', 'QuotaExceededError');
  assert.equal(await photos.save('own-a', 'dog', photo('1')), 'full');
  assert.ok(!photos.has('own-a', 'dog'));
  backend.error = null;
  assert.equal(await photos.save('own-a', 'dog', photo('1')), null, 'it goes on after that');

  const none = createPhotoStore(createPhotoDb(undefined));
  assert.equal(await none.load(), false);
  assert.equal(await none.save('own-a', 'dog', photo('1')), 'failed');
  assert.equal(await none.url('own-a', 'dog'), null);
  assert.equal(await none.take('own-a', 'dog'), null);
  await none.removeDeck('own-a');
});

test('photos leave the saved decks as they were, so every version of the game can read them', async () => {
  const map = new Map();
  const store = createDeckStore({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) });
  const photos = createPhotoStore(memory());
  const { id } = store.change(newDeck, 'Trips', []);
  store.change(addWord, id, undefined, 'Paris', 'France');
  const before = map.get(DECKS_KEY);
  assert.deepEqual(JSON.parse(before), { version: 1, own: [{ id, name: 'Trips', cards: [{ name: 'Paris', detail: 'France' }] }], changes: {} });
  await photos.save(id, 'Paris', photo('tower'));
  assert.equal(map.get(DECKS_KEY), before);
  store.change(renameDeck, id, 'Journeys', []);
  assert.ok(photos.has(id, 'Paris'), 'a renamed deck keeps them');
  store.change(renameDeck, id, 'Trips', []);
  const { undo } = store.change(removeWord, id, undefined, 'Paris');
  store.change(putBack, id, { ...undo, photo: photos.take(id, 'Paris') });
  assert.equal(map.get(DECKS_KEY), before);
  assert.deepEqual([...map.keys()], [DECKS_KEY], 'no backup was needed');
});

test('a photo that is removed while the list is loading is gone from the list too', async () => {
  const backend = memory();
  const photos = createPhotoStore(backend);
  await photos.save('own-a', 'dog', photo('dog'));
  await photos.save('own-a', 'cat', photo('cat'));
  const { keys } = backend;
  backend.keys = async () => {
    const found = await keys();
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    return found;
  };
  const loading = photos.load();
  await Promise.resolve();
  assert.ok(photos.isBusy());
  const taken = photos.take('own-a', 'dog');
  await loading;
  assert.ok(!photos.has('own-a', 'dog'));
  assert.ok(photos.has('own-a', 'cat'));
  assert.equal(await (await taken).text(), 'dog');
  assert.ok(!photos.isBusy());
  await photos.save('own-a', 'dog', await taken);
  await photos.load();
  assert.ok(photos.has('own-a', 'dog'), 'and back after an undo');
});
