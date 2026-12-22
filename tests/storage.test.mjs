import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/storage.js';

const KEY = 'emilys-charades:v1';

function fakeBackend(initial) {
  const items = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

const DEFAULTS = { deckId: null, seconds: 60, theme: null };

function assertEmpty(store) {
  assert.deepEqual(store.getSeen('movies'), []);
  assert.equal(store.getHighScore(), 0);
  assert.deepEqual(store.getSettings(), DEFAULTS);
}

test('everything survives a restart, under one key in the agreed shape', () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  store.markSeen('movies', 'Jaws');
  store.markSeen('movies', 'Jaws');
  store.submitScore('movies', 60, 7);
  store.saveSettings({ deckId: 'movies' });
  store.saveSettings({ seconds: 90 });
  assert.deepEqual([...backend.items.keys()], [KEY]);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)), {
    version: 1, seen: { movies: ['Jaws'] }, highScore: 7, best: { movies: { 60: 7 } },
    settings: { deckId: 'movies', seconds: 90, theme: null },
  });

  const reopened = createStore(backend);
  assert.deepEqual(reopened.getSeen('movies'), ['Jaws']);
  assert.equal(reopened.getHighScore(), 7);
  assert.equal(reopened.getBest('movies', 60), 7);
  assert.deepEqual(reopened.getSettings(), { deckId: 'movies', seconds: 90, theme: null });
});

test('unseen keeps order, and resetSeen clears one deck or all of them', () => {
  const store = createStore(fakeBackend());
  store.markSeen('a', 'two');
  store.markSeen('b', 'one');
  store.submitScore('a', 60, 3);
  assert.deepEqual(store.unseen('a', ['one', 'two', 'three']), ['one', 'three']);
  store.resetSeen('a');
  assert.deepEqual(store.getSeen('a'), []);
  assert.deepEqual(store.getSeen('b'), ['one']);
  store.resetSeen();
  assert.deepEqual(store.getSeen('b'), []);
  assert.equal(store.getHighScore(), 3);
  assert.equal(store.getBest('a', 60), 3);
});

const NOTHING = { best: null, bestEver: false };

test('best scores are kept per deck and time, next to the best ever', () => {
  const store = createStore(fakeBackend());
  assert.equal(store.getBest('movies', 60), 0);
  assert.deepEqual(store.submitScore('movies', 60, 0), NOTHING);
  assert.deepEqual(store.submitScore('movies', 60, 5), { best: 'first', bestEver: true });
  assert.deepEqual(store.submitScore('movies', 60, 5), NOTHING);
  assert.deepEqual(store.submitScore('movies', 60, 4), NOTHING);
  assert.deepEqual(store.submitScore('movies', 60, 6), { best: 'new', bestEver: true });
  assert.deepEqual(store.submitScore('movies', 30, 2), { best: 'first', bestEver: false });
  assert.deepEqual(store.submitScore('movies', 30, 3), { best: 'new', bestEver: false });
  assert.deepEqual(store.submitScore('animals', 60, 9), { best: 'first', bestEver: true });
  const best = (id) => [30, 60, 90].map((seconds) => store.getBest(id, seconds));
  assert.deepEqual(best('movies'), [3, 6, 0]);
  assert.deepEqual(best('animals'), [0, 9, 0]);
  assert.equal(store.getHighScore(), 9);
});

test('bad scores, decks and times never throw or make a best', () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  for (const bad of [NaN, Infinity, '9', null, undefined, -1, 1.5]) {
    assert.deepEqual(store.submitScore('movies', 60, bad), NOTHING);
  }
  assert.equal(backend.items.size, 0);
  // A real score still counts as best ever.
  assert.deepEqual(store.submitScore(null, 60, 3), { best: null, bestEver: true });
  for (const seconds of [45, '60', 'toString', undefined]) {
    assert.deepEqual(store.submitScore('movies', seconds, 3), NOTHING);
    assert.equal(store.getBest('movies', seconds), 0);
  }
  assert.equal(store.getBest(undefined, undefined), 0);
  assert.equal(store.getHighScore(), 3);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).best, {});
});

test('data exactly as the version before best scores wrote it loads intact', () => {
  const text = '{"version":1,"seen":{"movies":["Jaws","Up"],"characters":["Dobby"]},"highScore":12,'
    + '"settings":{"deckId":"movies","seconds":90}}';
  const backend = fakeBackend(text);
  const check = (store) => {
    assert.deepEqual(store.getSeen('movies'), ['Jaws', 'Up']);
    assert.deepEqual(store.getSeen('characters'), ['Dobby']);
    assert.deepEqual(store.getSettings(), { deckId: 'movies', seconds: 90, theme: null });
  };
  const store = createStore(backend);
  check(store);
  assert.equal(store.getHighScore(), 12);
  assert.equal(store.getBest('movies', 90), 0);
  assert.equal(backend.items.get(KEY), text); // reading changes nothing
  assert.deepEqual(store.submitScore('movies', 90, 8), { best: 'first', bestEver: false });
  assert.deepEqual(store.submitScore('movies', 90, 13), { best: 'new', bestEver: true });
  const reopened = createStore(backend);
  check(reopened);
  assert.equal(reopened.getHighScore(), 13);
  assert.equal(reopened.getBest('movies', 90), 13);
});

test('corrupt best scores are dropped without losing the rest', () => {
  const load = (best) => createStore(fakeBackend(
    `{"version":1,"seen":{"movies":["Jaws"]},"highScore":12,"best":${best},"settings":{"deckId":"movies","seconds":30}}`));
  const intact = (store) => {
    assert.deepEqual(store.getSeen('movies'), ['Jaws']);
    assert.equal(store.getHighScore(), 12);
    assert.deepEqual(store.getSettings(), { deckId: 'movies', seconds: 30, theme: null });
  };
  for (const best of ['null', '5', '"x"', '[]', '[[1]]', '{"movies":null}', '{"movies":7}', '{"movies":"7"}',
    '{"movies":[7]}', '{"movies":{}}', ...['"7"', '-7', '0', '1.5', '1e999', 'null', '{}', '[7]', 'true']
      .map((n) => `{"movies":{"60":${n}}}`)]) {
    const store = load(best);
    intact(store);
    assert.equal(store.getBest('movies', 60), 0, best);
    assert.deepEqual(store.submitScore('movies', 60, 4), { best: 'first', bestEver: false }, best);
    assert.equal(store.getBest('movies', 60), 4);
    intact(store);
  }
  const partly = load('{"movies":{"30":3,"60":"x","45":9},"animals":0,"food":{"90":6}}');
  intact(partly);
  assert.equal(partly.getBest('movies', 30), 3);
  assert.equal(partly.getBest('movies', 60), 0);
  assert.equal(partly.getBest('movies', 45), 0);
  assert.equal(partly.getBest('food', 90), 6);
});

test('invalid settings leave the saved ones alone', () => {
  const store = createStore(fakeBackend());
  store.saveSettings({ deckId: 'movies', seconds: 30 });
  for (const bad of [{ seconds: 45 }, { seconds: '60' }, { deckId: 5 }, null, undefined]) store.saveSettings(bad);
  assert.deepEqual(store.getSettings(), { deckId: 'movies', seconds: 30, theme: null });
  store.saveSettings({ deckId: null });
  assert.equal(store.getSettings().deckId, null);
});

test('deck ids that are special object names are ordinary keys', () => {
  const backend = fakeBackend();
  const ids = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
  for (const id of ids) {
    assert.deepEqual(createStore(backend).getSeen(id), []);
    createStore(backend).markSeen(id, id);
    assert.equal(createStore(backend).getBest(id, 60), 0);
    assert.equal(createStore(backend).submitScore(id, 60, 4).best, 'first');
  }
  for (const id of ids) {
    assert.deepEqual(createStore(backend).getSeen(id), [id]);
    assert.deepEqual(createStore(backend).unseen(id, [id, 'new']), ['new']);
    assert.equal(createStore(backend).getBest(id, 60), 4);
  }
  assert.equal({}.seen, undefined);
  assert.equal({}[60], undefined);
  createStore(backend).resetSeen('__proto__');
  assert.deepEqual(createStore(backend).getSeen('__proto__'), []);
  assert.deepEqual(createStore(backend).getSeen('constructor'), ['constructor']);
});

test('corrupt data reads as empty and can be written over', () => {
  const corrupt = ['', '{', 'null', '5', '"x"', '[]', '{}', '{"seen":null,"settings":[],"highScore":"9"}',
    '{"seen":{"movies":"Jaws"},"highScore":-4,"settings":{"deckId":1,"seconds":7}}', '{"highScore":1e999}'];
  for (const text of corrupt) {
    const store = createStore(fakeBackend(text));
    assertEmpty(store);
    store.markSeen('movies', 'Jaws');
    assert.deepEqual(store.getSeen('movies'), ['Jaws']);
  }
});

test('one damaged part does not lose the rest', () => {
  const store = createStore(fakeBackend('{"seen":{"movies":["Jaws",null,3],"x":7},"highScore":8,"settings":0}'));
  assert.deepEqual(store.getSeen('movies'), ['Jaws']);
  assert.equal(store.getHighScore(), 8);
  assert.deepEqual(store.getSettings(), DEFAULTS);
});

test('blocked or absent storage never throws and still works for the session', () => {
  const blocked = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('SecurityError'); },
  };
  for (const backend of [null, undefined, blocked]) {
    const store = createStore(backend);
    assertEmpty(store);
    store.markSeen('movies', 'Jaws');
    store.saveSettings({ seconds: 30 });
    assert.deepEqual(store.submitScore('movies', 30, 2), { best: 'first', bestEver: true });
    assert.deepEqual(store.submitScore('movies', 30, 2), NOTHING);
    assert.equal(store.getBest('movies', 30), 2);
    assert.deepEqual(store.getSeen('movies'), ['Jaws']);
    assert.equal(store.getSettings().seconds, 30);
    store.resetSeen();
    assert.deepEqual(store.getSeen('movies'), []);
  }
});

test('data from a failed write is saved by the next write that works', () => {
  const backend = fakeBackend();
  const { setItem } = backend;
  const store = createStore(backend);
  store.submitScore('movies', 60, 4);
  backend.setItem = () => { throw new Error('QuotaExceededError'); };
  store.submitScore('movies', 60, 6);
  store.markSeen('movies', 'Jaws');
  backend.setItem = setItem;
  store.markSeen('movies', 'Up');
  assert.deepEqual(createStore(backend).getSeen('movies'), ['Jaws', 'Up']);
  assert.equal(createStore(backend).getHighScore(), 6);
  assert.equal(createStore(backend).getBest('movies', 60), 6);
});

test('returned values are copies', () => {
  const store = createStore(null);
  store.markSeen('movies', 'Jaws');
  store.getSeen('movies').push('Up');
  store.getSettings().seconds = 90;
  assert.deepEqual(store.getSeen('movies'), ['Jaws']);
  assert.equal(store.getSettings().seconds, 60);
});

// --- The decks "characters-with-actors" and "movies-new" became "characters"

const OLD_DATA = {
  version: 1,
  seen: {
    characters: ['Dobby', 'Harry Potter'],
    'characters-with-actors': [
      'Harry Potter (Harry Potter, Daniel Radcliffe)',
      'Spider-Man (Spider-Man, Tom Holland / Tobey Maguire / Andrew Garfield)',
      'Miles "Tails" Prower (Sonic, Colleen O’Shaughnessey voice)',
      'Wall-E (Wall-E, Ben Burtt sounds)',
    ],
    'movies-new': [
      'Forrest Gump – Forrest Gump – Tom Hanks',
      'Tony Stark / Iron Man – Marvel Cinematic Universe – Robert Downey Jr.',
      'The Joker – The Dark Knight – Heath Ledger; Joker – Joaquin Phoenix',
      'Master Chief (John-117) – Halo series – Voice by Steve Downes',
      'Beatrix Kiddo / The Bride – Kill Bill – Uma Thurman',
      'Red (Ellis Redding) – The Shawshank Redemption – Morgan Freeman',
      'Nicholas Angel - Hot Fuzz - Simon Pegg',
      'Obi-Wan Kenobi – Star Wars – Ewan McGregor/Alec Guinness',
      'Chihiro Ogino – Spirited Away –  Rumi Hiiragi (Japanese), Daveigh Chase (English)',
    ],
    movies: ['Jaws', 'Spider-Man (2002)', 'Dune - Part Two'],
  },
  highScore: 12,
  settings: { deckId: 'movies-new', seconds: 90 },
};
const MIGRATED = ['Dobby', 'Harry Potter', 'Spider-Man', 'Miles "Tails" Prower', 'Wall-E', 'Forrest Gump',
  'Iron Man', 'The Joker', 'Master Chief', 'Beatrix Kiddo / The Bride', 'Red (Ellis Redding)', 'Nicholas Angel',
  'Obi-Wan Kenobi', 'Chihiro Ogino'];

test('seen words of the two old character decks become names in "characters"', () => {
  const backend = fakeBackend(JSON.stringify(OLD_DATA));
  const check = () => {
    const store = createStore(backend);
    assert.deepEqual(store.getSeen('characters'), MIGRATED);
    assert.deepEqual(store.getSeen('movies'), OLD_DATA.seen.movies);
    assert.deepEqual(store.getSeen('movies-new'), []);
    assert.deepEqual(store.getSeen('characters-with-actors'), []);
    assert.equal(store.getHighScore(), 12);
    assert.deepEqual(store.getSettings(), { deckId: 'characters', seconds: 90, theme: null });
  };
  check();
  check();
  createStore(backend).saveSettings({}); // writes the migrated data
  assert.deepEqual(Object.keys(JSON.parse(backend.items.get(KEY)).seen), ['characters', 'movies']);
  check();
});

test('the old decks move over together with scores', () => {
  const backend = fakeBackend(JSON.stringify({ ...OLD_DATA, best: { characters: { 60: 5 }, movies: { 30: 4 } } }));
  assert.deepEqual(createStore(backend).submitScore('characters', 60, 6), { best: 'new', bestEver: false });
  assert.deepEqual(createStore(backend).submitScore('characters', 90, 13), { best: 'first', bestEver: true });
  const store = createStore(backend);
  assert.deepEqual(store.getSeen('characters'), MIGRATED);
  assert.deepEqual(store.getSettings(), { deckId: 'characters', seconds: 90, theme: null });
  assert.equal(store.getHighScore(), 13);
  store.resetSeen();
  assert.deepEqual(JSON.parse(backend.items.get(KEY)), {
    version: 1, seen: {}, highScore: 13, best: { characters: { 60: 6, 90: 13 }, movies: { 30: 4 } },
    settings: { deckId: 'characters', seconds: 90, theme: null },
  });
});

test('old seen words do not come back after a reset', () => {
  for (const deckId of ['characters', undefined]) {
    const backend = fakeBackend(JSON.stringify(OLD_DATA));
    createStore(backend).resetSeen(deckId);
    assert.deepEqual(createStore(backend).getSeen('characters'), []);
    assert.equal(createStore(backend).getHighScore(), 12);
  }
});

test('either old deck id in the settings becomes "characters"', () => {
  for (const deckId of ['characters-with-actors', 'movies-new']) {
    const store = createStore(fakeBackend(JSON.stringify({ settings: { deckId, seconds: 30 } })));
    assert.deepEqual(store.getSettings(), { deckId: 'characters', seconds: 30, theme: null });
    assert.deepEqual(store.getSeen('characters'), []);
  }
});

test('damaged data of the old decks does not lose the rest', () => {
  const store = createStore(fakeBackend(JSON.stringify({
    seen: {
      characters: 'x',
      'characters-with-actors': { 0: 'a' },
      'movies-new': [null, 7, '', ' ', 'Plain', ['q'], 'Jaws –', 'Dobby – Harry Potter – Toby Jones'],
      movies: ['Up'],
    },
    highScore: 5,
    settings: { deckId: ['movies-new'] },
  })));
  assert.deepEqual(store.getSeen('characters'), ['Plain', 'Jaws –', 'Dobby']);
  assert.deepEqual(store.getSeen('movies'), ['Up']);
  assert.equal(store.getHighScore(), 5);
});

test('the theme is saved without touching anything else, and a bad one is ignored', () => {
  // Written by the version before dark mode: no theme.
  const old = {
    version: 1,
    seen: { movies: ['Jaws'] },
    highScore: 12,
    best: { movies: { 60: 9 } },
    settings: { deckId: 'movies', seconds: 90 },
  };
  const backend = fakeBackend(JSON.stringify(old));
  assert.equal(createStore(backend).getSettings().theme, null);
  for (const theme of ['dark', 'light', null]) {
    createStore(backend).saveSettings({ theme });
    for (const bad of [{ theme: 'blue' }, { theme: true }, { theme: ['dark'] }, {}]) createStore(backend).saveSettings(bad);
    assert.deepEqual(JSON.parse(backend.items.get(KEY)), { ...old, settings: { ...old.settings, theme } });
  }
  createStore(backend).saveSettings({ theme: 'dark' });
  createStore(backend).saveSettings({ deckId: 'dnd', seconds: 30 });
  assert.deepEqual(createStore(backend).getSettings(), { deckId: 'dnd', seconds: 30, theme: 'dark' });
});

test('a damaged saved theme follows the phone', () => {
  for (const theme of ['Dark', 1, true, {}, ['dark'], null]) {
    const store = createStore(fakeBackend(JSON.stringify({ highScore: 3, settings: { deckId: 'movies', seconds: 30, theme } })));
    assert.deepEqual(store.getSettings(), { deckId: 'movies', seconds: 30, theme: null });
    assert.equal(store.getHighScore(), 3);
  }
});

test('the theme works for the session when storage is blocked', () => {
  const store = createStore(null);
  store.saveSettings({ theme: 'dark' });
  assert.equal(store.getSettings().theme, 'dark');
});
