import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILL_HEADER, PICTURE_CACHE, cleanList, fillCache, pictureUrl, planFill, shortHash } from '../js/picture-cache.js';

const BASE = 'https://example.com/game/';
const at = (path, hash) => `${BASE}pictures/${path}?v=${hash}`;
const bytes = (text) => new TextEncoder().encode(text);

function fakeCache(start = {}) {
  const map = new Map(Object.entries(start));
  return {
    map,
    async keys() { return [...map.keys()].map((url) => ({ url })); },
    async put(url, response) { map.set(url, await response.text()); },
    async delete(url) { return map.delete(url); },
  };
}
/** A server with files as { path: text }, which counts what is asked of it. */
function server(files) {
  const asked = [];
  return {
    asked,
    fetch: async (url) => {
      const path = new URL(url).pathname.replace('/game/pictures/', '');
      asked.push(path);
      if (files[path] === Error) throw new TypeError('offline');
      return path in files ? new Response(files[path]) : new Response('', { status: 404 });
    },
  };
}
const listOf = async (files) => Object.fromEntries(await Promise.all(Object.entries(files)
  .map(async ([path, text]) => [path, await shortHash(bytes(text))])));

test('only well-formed entries of the list count, and an empty list is none', () => {
  assert.deepEqual(cleanList({ 'flags/a.webp': '0123456789', 'flags/b.webp': 7, '../x.webp': '0123456789' }), { 'flags/a.webp': '0123456789' });
  for (const bad of [null, [], {}, 'x', { a: 'b' }]) assert.equal(cleanList(bad), null);
});

test('the address has the hash in it, where that is known', () => {
  assert.equal(pictureUrl('flags/a.webp', { 'flags/a.webp': '0123456789' }), 'pictures/flags/a.webp?v=0123456789');
  assert.equal(pictureUrl('flags/a.webp', null), 'pictures/flags/a.webp');
  assert.equal(pictureUrl('flags/b.webp', { 'flags/a.webp': '0123456789' }), 'pictures/flags/b.webp');
});

test('only what is new or changed is fetched, and an old version stays until then', () => {
  const list = { 'f/same.webp': 'a', 'f/new.webp': 'b', 'f/changed.webp': 'c2' };
  const cached = [at('f/same.webp', 'a'), at('f/changed.webp', 'c1'), at('f/removed.webp', 'd')];
  assert.deepEqual(planFill(list, cached, BASE), {
    missing: [at('f/new.webp', 'b'), at('f/changed.webp', 'c2')],
    gone: [at('f/removed.webp', 'd')],
  });
  assert.deepEqual(planFill(list, [...cached, at('f/changed.webp', 'c2')], BASE).gone, [at('f/changed.webp', 'c1'), at('f/removed.webp', 'd')]);
});

test('filling: everything once, then nothing, then only the changes', async () => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f/p${i}.webp`, `picture ${i}`]));
  const cache = fakeCache();
  let { asked, fetch } = server(files);
  assert.equal(await fillCache({ list: await listOf(files), cache, base: BASE, fetch }), 0);
  assert.equal(asked.length, 20);
  assert.equal(cache.map.size, 20);

  ({ asked, fetch } = server(files));
  await fillCache({ list: await listOf(files), cache, base: BASE, fetch });
  assert.deepEqual(asked, []);

  files['f/p3.webp'] = 'another picture';
  delete files['f/p4.webp'];
  const list = await listOf(files);
  await fillCache({ list, cache, base: BASE, fetch });
  assert.deepEqual(asked, ['f/p3.webp']);
  assert.deepEqual([...cache.map.keys()].sort(), Object.entries(list).map(([path, hash]) => at(path, hash)).sort());
});

test('when the network fails it stops, and goes on from there the next time', async () => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f/p${i}.webp`, `picture ${i}`]));
  const list = await listOf(files);
  const cache = fakeCache();
  const bad = server({ ...files, 'f/p5.webp': Error });
  const left = await fillCache({ list, cache, base: BASE, fetch: bad.fetch });
  assert.ok(left >= 13 && bad.asked.length < 10, `${left} left, ${bad.asked.length} asked`);
  const good = server(files);
  assert.equal(await fillCache({ list, cache, base: BASE, fetch: good.fetch }), 0);
  assert.equal(good.asked.length, left);
});

test('a missing file, or one that is not (yet) the one on the list, does not stop the rest and is not kept', async () => {
  const files = { 'f/a.webp': 'a', 'f/b.webp': 'new', 'f/c.webp': 'c' };
  const list = await listOf(files);
  const old = at('f/b.webp', '0000000000');
  const cache = fakeCache({ [old]: 'old' });
  assert.equal(await fillCache({ list, cache, base: BASE, fetch: server({ 'f/b.webp': 'old', 'f/c.webp': 'c' }).fetch }), 2);
  assert.deepEqual([...cache.map.keys()].sort(), [old, at('f/c.webp', list['f/c.webp'])].sort());
});

test('with data saving on nothing is fetched, but what was removed goes', async () => {
  const cache = fakeCache({ [at('f/gone.webp', '0000000000')]: 'x' });
  const { asked, fetch } = server({ 'f/a.webp': 'a' });
  assert.equal(await fillCache({ list: await listOf({ 'f/a.webp': 'a' }), cache, base: BASE, mayFetch: false, fetch }), 1);
  assert.deepEqual(asked, []);
  assert.equal(cache.map.size, 0);
});

test('sw.js uses the same cache and header, and keeps that cache when the app is updated', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const prefix = /const PREFIX = '(.*)'/.exec(sw)[1];
  assert.equal(prefix + /const PICTURES = PREFIX \+ '(.*)'/.exec(sw)[1], PICTURE_CACHE);
  assert.ok(sw.includes("name !== PICTURES"));
  assert.ok(sw.includes(`headers.has('${FILL_HEADER}')`));
});
