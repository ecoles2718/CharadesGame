import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, recordsAfter } from '../js/storage.js';

const KEY = 'emilys-charades:v1';

function fakeBackend(initial) {
  const items = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

const DEFAULTS = { deckId: null, mix: null, seconds: 60, theme: null };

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
    settings: { deckId: 'movies', mix: null, seconds: 90, theme: null },
  });

  const reopened = createStore(backend);
  assert.deepEqual(reopened.getSeen('movies'), ['Jaws']);
  assert.equal(reopened.getHighScore(), 7);
  assert.equal(reopened.getBest('movies', 60), 7);
  assert.deepEqual(reopened.getSettings(), { deckId: 'movies', mix: null, seconds: 90, theme: null });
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
    assert.deepEqual(store.getSettings(), { deckId: 'movies', mix: null, seconds: 90, theme: null });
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
    assert.deepEqual(store.getSettings(), { deckId: 'movies', mix: null, seconds: 30, theme: null });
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
  assert.deepEqual(store.getSettings(), { deckId: 'movies', mix: null, seconds: 30, theme: null });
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
    assert.deepEqual(store.getSettings(), { deckId: 'characters', mix: null, seconds: 90, theme: null });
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
  assert.deepEqual(store.getSettings(), { deckId: 'characters', mix: null, seconds: 90, theme: null });
  assert.equal(store.getHighScore(), 13);
  store.resetSeen();
  assert.deepEqual(JSON.parse(backend.items.get(KEY)), {
    version: 1, seen: {}, highScore: 13, best: { characters: { 60: 6, 90: 13 }, movies: { 30: 4 } },
    settings: { deckId: 'characters', mix: null, seconds: 90, theme: null },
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
    assert.deepEqual(store.getSettings(), { deckId: 'characters', mix: null, seconds: 30, theme: null });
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
    assert.deepEqual(JSON.parse(backend.items.get(KEY)), { ...old, settings: { ...old.settings, mix: null, theme } });
  }
  createStore(backend).saveSettings({ theme: 'dark' });
  createStore(backend).saveSettings({ deckId: 'dnd', seconds: 30 });
  assert.deepEqual(createStore(backend).getSettings(), { deckId: 'dnd', mix: null, seconds: 30, theme: 'dark' });
});

test('a damaged saved theme follows the phone', () => {
  for (const theme of ['Dark', 1, true, {}, ['dark'], null]) {
    const store = createStore(fakeBackend(JSON.stringify({ highScore: 3, settings: { deckId: 'movies', seconds: 30, theme } })));
    assert.deepEqual(store.getSettings(), { deckId: 'movies', mix: null, seconds: 30, theme: null });
    assert.equal(store.getHighScore(), 3);
  }
});

test('the theme works for the session when storage is blocked', () => {
  const store = createStore(null);
  store.saveSettings({ theme: 'dark' });
  assert.equal(store.getSettings().theme, 'dark');
});

// --- Correcting a round

test('the records after a round depend only on those before it and the score', () => {
  const before = { best: 5, bestEver: 8 };
  assert.deepEqual(recordsAfter(before, 9), { best: 9, bestEver: 9 });
  assert.deepEqual(recordsAfter(before, 6), { best: 6, bestEver: 8 });
  assert.deepEqual(recordsAfter(before, 5), before);
  assert.deepEqual(recordsAfter(before, 0), before);
  assert.deepEqual(recordsAfter({ best: 0, bestEver: 0 }, 0), { best: 0, bestEver: 0 });
  assert.deepEqual(before, { best: 5, bestEver: 8 });
});

test('a corrected round leaves exactly what a round that ended that way leaves', () => {
  const starts = [undefined, '{"version":1,"seen":{},"highScore":3,"settings":{}}',
    '{"version":1,"seen":{"movies":["Jaws"]},"highScore":4,"best":{"movies":{"60":2}},"settings":{"seconds":30}}',
    '{"version":1,"seen":{},"highScore":9,"best":{"movies":{"30":9,"60":4},"dnd":{"60":3}},"settings":{}}'];
  for (const start of starts) {
    const corrected = createStore(fakeBackend(start));
    const before = corrected.getRecords('movies', 60);
    for (const score of [3, 4, 5, 4, 3, 2, 1, 0, 1, 12, 0, 10, 0, 5, 5, 2, 9, 0]) {
      const result = corrected.submitScore('movies', 60, score, before);
      const fresh = createStore(fakeBackend(start));
      assert.deepEqual(result, fresh.submitScore('movies', 60, score), `${start} ${score}`);
      for (const id of ['movies', 'dnd']) {
        for (const seconds of [30, 60, 90]) {
          assert.deepEqual(corrected.getRecords(id, seconds), fresh.getRecords(id, seconds), `${start} ${score}`);
        }
      }
    }
  }
});

test('a first score corrected to 0 leaves no entry behind', () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  const before = store.getRecords('movies', 60);
  store.submitScore('movies', 60, 1);
  assert.deepEqual(store.submitScore('movies', 60, 0, before), NOTHING);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).best, {});
  assert.equal(store.getHighScore(), 0);

  store.submitScore('movies', 30, 2);
  const at60 = store.getRecords('movies', 60);
  store.submitScore('movies', 60, 5);
  store.submitScore('movies', 60, 0, at60);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).best, { movies: { 30: 2 } });
  assert.equal(store.getHighScore(), 2);
});

test('corrections work for the session when storage is blocked', () => {
  const store = createStore(null);
  store.submitScore('movies', 60, 3);
  const before = store.getRecords('movies', 60);
  assert.equal(store.submitScore('movies', 60, 4, before).best, 'new');
  assert.deepEqual(store.submitScore('movies', 60, 2, before), NOTHING);
  assert.deepEqual(store.getRecords('movies', 60), { best: 3, bestEver: 3 });
  store.markSeen('movies', 'Jaws');
  store.unmarkSeen('movies', 'Jaws');
  assert.deepEqual(store.getSeen('movies'), []);
});

// --- Seen words, taken back and shared by a family of decks

test('unmarkSeen takes back one word, and an unknown one is ignored', () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  store.markSeen('movies', 'Jaws');
  store.markSeen('movies', 'Up');
  store.unmarkSeen('movies', 'Jaws');
  store.unmarkSeen('movies', 'Alien');
  store.unmarkSeen('dnd', 'Jaws');
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).seen, { movies: ['Up'] });
  store.unmarkSeen('movies', 'Up');
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).seen, {});
});

test('a word seen in one deck of a family counts in all of it, but not in any other deck', () => {
  const backend = fakeBackend();
  const store = createStore(backend);
  store.markSeen('movies', 'Ocean’s Eleven');
  store.markSeen('claude-movies', 'GHOST');
  store.markSeen('claude-movies-hard', 'Alien');
  const words = ["Ocean's Eleven", 'Ghost', 'Alien', 'Jaws'];
  for (const id of ['movies', 'claude-movies', 'claude-movies-easy', 'claude-movies-medium', 'claude-movies-hard']) {
    assert.deepEqual(store.unseen(id, words), ['Jaws'], id);
  }
  for (const id of ['dnd', 'claude-dnd', 'claude-dnd-easy']) assert.deepEqual(store.unseen(id, words), words);
  assert.deepEqual(JSON.parse(backend.items.get(KEY)).seen, {
    movies: ['Ocean’s Eleven'], 'claude-movies': ['GHOST'], 'claude-movies-hard': ['Alien'],
  }, 'saved under the deck that was played');
});

test('resetting a finished deck frees all its words and leaves the other words of its family', () => {
  const store = createStore(fakeBackend());
  const small = ['Jaws', 'Ghost'];
  store.markSeen('movies', 'Jaws');
  for (const word of ['ghost', 'Alien', 'Up']) store.markSeen('claude-movies', word);
  for (const word of ['GHOST', 'Heat']) store.markSeen('claude-movies-easy', word);
  store.markSeen('dnd', 'Ghost');
  assert.deepEqual(store.unseen('movies', small), []);
  store.resetSeen('movies', small);
  assert.deepEqual(store.unseen('movies', small), small);
  assert.deepEqual(store.getSeen('claude-movies'), ['Alien', 'Up']);
  assert.deepEqual(store.getSeen('claude-movies-easy'), ['Heat']);
  store.resetSeen('claude-movies-easy', ['Heat', 'Up']);
  assert.deepEqual(store.getSeen('claude-movies'), ['Alien']);
  assert.deepEqual(store.getSeen('dnd'), ['Ghost']);
});

test('the mix is saved with the settings, and choosing one deck keeps it for later', () => {
  const backend = fakeBackend();
  createStore(backend).saveSettings({ deckId: 'mix', mix: ['movies', 'dnd', 'movies'] });
  assert.deepEqual(createStore(backend).getSettings(), { deckId: 'mix', mix: ['movies', 'dnd'], seconds: 60, theme: null });
  createStore(backend).saveSettings({ deckId: 'science', seconds: 30 });
  assert.deepEqual(createStore(backend).getSettings(), { deckId: 'science', mix: ['movies', 'dnd'], seconds: 30, theme: null });
  createStore(backend).saveSettings({ mix: ['movies'] }); // no mix: the saved one stays
  assert.deepEqual(createStore(backend).getSettings().mix, ['movies', 'dnd']);
  createStore(backend).saveSettings({ mix: null });
  assert.equal(createStore(backend).getSettings().mix, null);
});

test('a damaged mix reads as no mix and loses nothing else', () => {
  for (const mix of [undefined, null, 5, 'movies', {}, [], ['movies'], ['movies', 'movies'], ['movies', 5, null, '']]) {
    const store = createStore(fakeBackend(JSON.stringify({ highScore: 3, settings: { deckId: 'movies', mix, seconds: 30 } })));
    assert.deepEqual(store.getSettings(), { deckId: 'movies', mix: null, seconds: 30, theme: null });
    assert.equal(store.getHighScore(), 3);
  }
});

test('a mix has its own best scores', () => {
  const backend = fakeBackend();
  createStore(backend).submitScore('mix:dnd+movies', 60, 7);
  assert.equal(createStore(backend).getBest('mix:dnd+movies', 60), 7);
  assert.equal(createStore(backend).getBest('movies', 60), 0);
});

test('forgetting a deleted deck leaves no trace of it, and nothing else changes', () => {
  const best = {
    'own-a': { 60: 3 }, 'own-ab': { 60: 4 }, movies: { 30: 5 }, 'mix:movies+own-a': { 60: 6 }, 'mix:own-a+own-ab': { 90: 7 }, 'mix:movies+own-ab': { 60: 8 },
  };
  const start = (settings) => fakeBackend(JSON.stringify({
    version: 1, seen: { 'own-a': ['x'], 'own-ab': ['x'], movies: ['Jaws'] }, highScore: 9, best, settings: { seconds: 30, theme: 'dark', ...settings },
  }));
  const after = (settings) => {
    const backend = start(settings);
    createStore(backend).forgetDeck('own-a');
    return JSON.parse(backend.items.get(KEY));
  };
  const data = after({ deckId: 'mix', mix: ['movies', 'own-a', 'own-ab'] });
  assert.deepEqual(data.seen, { 'own-ab': ['x'], movies: ['Jaws'] });
  assert.deepEqual(data.best, { 'own-ab': { 60: 4 }, movies: { 30: 5 }, 'mix:movies+own-ab': { 60: 8 } });
  assert.equal(data.highScore, 9);
  assert.deepEqual(data.settings, { deckId: 'mix', mix: ['movies', 'own-ab'], seconds: 30, theme: 'dark' });
  const small = { mix: null, seconds: 30, theme: 'dark' };
  assert.deepEqual(after({ deckId: 'mix', mix: ['movies', 'own-a'] }).settings, { deckId: null, ...small });
  assert.deepEqual(after({ deckId: 'movies', mix: ['movies', 'own-a'] }).settings, { deckId: 'movies', ...small });
  assert.deepEqual(after({ deckId: 'own-a', mix: null }).settings, { deckId: null, ...small });
});
