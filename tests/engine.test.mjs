import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeck, shuffle, createRound, createTilt } from '../js/engine.js';

const WORDS = ['ant', 'bee', 'cat', 'dog'];
const PLAY = 3500; // when play begins
const newRound = (options) => createRound({ words: WORDS, durationMs: 60000, ...options });
const FULL_ROUND = [
  ...['3', '2', '1', 'Go!'].map((label) => ({ type: 'countdown', label })),
  { type: 'word', word: 'ant' },
  ...[5, 4, 3, 2, 1].map((secondsLeft) => ({ type: 'tick', secondsLeft })),
  { type: 'end', reason: 'time' },
];

function playing(options) {
  const round = newRound(options);
  round.start(0);
  round.tick(PLAY);
  return round;
}

// --- Decks

test('parseDeck cleans lines and drops repeats, keeping the first', () => {
  const text = '\uFEFFJaws\r\n  Up \n\n \t\nJAWS\nSchindler’s List\rschindler\'s list\nup\nToy Story';
  assert.deepEqual(parseDeck(text).map((card) => card.name), ['Jaws', 'Up', 'Schindler’s List', 'Toy Story']);
  assert.deepEqual(parseDeck(''), []);
});

test('parseDeck splits each line at the first " | " into a name and a detail', () => {
  const card = (name, detail = null) => [{ name, detail }];
  assert.deepEqual(parseDeck('\uFEFF Dobby  |  Harry Potter · Toby Jones \r\n'), card('Dobby', 'Harry Potter · Toby Jones'));
  assert.deepEqual(parseDeck('A | b | c'), card('A', 'b | c'));
  for (const line of ['A', 'A |', 'A | ', 'A |  \t']) assert.deepEqual(parseDeck(line), card('A'));
  assert.deepEqual(parseDeck('A|B'), card('A|B'));
  assert.deepEqual(parseDeck('| no name\n|\n | '), []);
  assert.deepEqual(parseDeck('Lae\'zel | one\nLAE’ZEL | two\nlae\'zel'), card("Lae'zel", 'one'));
  assert.deepEqual(parseDeck('a\u2028b'), card('a\u2028b'));
});

test('shuffle returns a new array with the same words, each order equally likely', () => {
  const input = Object.freeze(['a', 'b', 'c']);
  const counts = {};
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 6000; i++) {
    const key = shuffle(input, random).join('');
    counts[key] = (counts[key] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(counts).sort(), ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']);
  for (const count of Object.values(counts)) assert.ok(count > 850 && count < 1150, `${count}`);
  assert.deepEqual(shuffle([]), []);
});

test('a parsed, shuffled deck never shows a word twice in a round', () => {
  const round = playing({ words: shuffle(parseDeck('a\nb\nA\nc\nb \nd').map((card) => card.name)) });
  const shown = [round.state.word];
  for (let t = PLAY + 1000; round.state.phase === 'play'; t += 1000) {
    shown.push(...round.skip(t).filter((e) => e.type === 'word').map((e) => e.word));
  }
  assert.deepEqual(shown.sort(), ['a', 'b', 'c', 'd']);
  assert.equal(round.state.endReason, 'words');
});

// --- Round: clock

test('countdown runs 3, 2, 1, Go! and then play', () => {
  const round = newRound();
  assert.equal(round.state.phase, 'idle');
  assert.deepEqual(round.tick(50), []);
  assert.deepEqual(round.start(100), [{ type: 'countdown', label: '3' }]);
  assert.deepEqual(round.start(100), []);
  assert.deepEqual(round.tick(1099), []);
  assert.deepEqual(round.tick(1100), [{ type: 'countdown', label: '2' }]);
  assert.deepEqual(round.tick(2100), [{ type: 'countdown', label: '1' }]);
  assert.deepEqual(round.tick(3100), [{ type: 'countdown', label: 'Go!' }]);
  assert.deepEqual(round.tick(3599), []);
  assert.deepEqual(round.state, {
    phase: 'countdown', paused: false, countdownLabel: 'Go!', word: null, wordIndex: 0, score: 0, secondsLeft: 60, endReason: null,
  });
  assert.deepEqual(round.tick(3600), [{ type: 'word', word: 'ant' }]);
  assert.deepEqual(round.state, {
    phase: 'play', paused: false, countdownLabel: null, word: 'ant', wordIndex: 0, score: 0, secondsLeft: 60, endReason: null,
  });
});

test('any tick spacing, even one huge jump, gives the same events once each', () => {
  for (const step of [7, 16.67, 250, 999, 1000, 10000, 1e6]) {
    const round = newRound();
    const events = round.start(0);
    for (let t = step; round.state.phase !== 'done'; t += step) events.push(...round.tick(t));
    assert.deepEqual(events, FULL_ROUND, `step ${step}`);
    assert.deepEqual(round.tick(1e9), []);
    assert.equal(round.state.secondsLeft, 0);
    assert.equal(round.state.word, null);
  }
});

test('secondsLeft rounds up', () => {
  const round = playing();
  assert.equal(round.state.secondsLeft, 60);
  round.tick(PLAY + 1);
  assert.equal(round.state.secondsLeft, 60);
  round.tick(PLAY + 1000);
  assert.equal(round.state.secondsLeft, 59);
  round.tick(PLAY + 59999);
  assert.equal(round.state.secondsLeft, 1);
});

test('a clock that steps backwards changes nothing', () => {
  const round = playing();
  round.tick(PLAY + 10000);
  assert.deepEqual(round.tick(PLAY), []);
  assert.equal(round.state.secondsLeft, 50);
});

// --- Round: pause

test('pausing at any moment freezes the round and loses or repeats nothing', () => {
  const AWAY = 12345;
  for (let pauseAt = 0; pauseAt < PLAY + 60000; pauseAt += 50) {
    const round = newRound();
    const events = [...round.start(0), ...round.pause(pauseAt)];
    const frozen = round.state;
    assert.equal(frozen.paused, true);
    for (const call of ['tick', 'pause', 'correct', 'skip', 'start']) {
      assert.deepEqual(round[call](pauseAt + 9999), [], call);
    }
    assert.deepEqual(round.state, frozen);
    assert.deepEqual(round.resume(pauseAt + AWAY), []);
    events.push(...round.tick(PLAY + 60000 + AWAY - 1));
    assert.equal(round.state.phase, 'play');
    events.push(...round.tick(PLAY + 60000 + AWAY));
    assert.deepEqual(events, FULL_ROUND, `paused at ${pauseAt}`);
  }
});

test('many pauses do not make the clock run faster', () => {
  const round = newRound();
  round.start(0);
  let now = 0;
  let played = 0;
  while (round.state.phase !== 'done') {
    played += 100;
    now += 100;
    round.pause(now);
    round.pause(now + 10);
    now += 700;
    round.resume(now);
    round.resume(now);
  }
  assert.equal(played, PLAY + 60000);
});

test('pause and resume do nothing when idle or done', () => {
  const round = newRound();
  assert.deepEqual([...round.pause(0), ...round.resume(5)], []);
  assert.equal(round.state.phase, 'idle');
  assert.equal(round.state.paused, false);
  round.start(10);
  round.tick(1e6);
  round.pause(1e6);
  assert.equal(round.state.paused, false);
  assert.deepEqual(round.start(2e6), []);
  assert.equal(round.state.phase, 'done');
});

test('a pause that arrives at the deadline ends the round', () => {
  const round = playing();
  assert.deepEqual(round.pause(PLAY + 60000).at(-1), { type: 'end', reason: 'time' });
  assert.equal(round.state.paused, false);
});

test('a round that was quit does not go on by itself or affect the next one', async () => {
  const old = playing();
  old.pause(PLAY + 100);
  const frozen = old.state;
  const next = playing();
  next.correct(PLAY + 1000);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(old.state, frozen);
  assert.deepEqual(old.tick(1e6), []);
  assert.equal(next.state.score, 1);
});

// --- Round: actions

test('correct scores, skip does not, both move on', () => {
  const round = playing();
  assert.deepEqual(round.correct(PLAY + 1000), [{ type: 'correct', word: 'ant' }, { type: 'word', word: 'bee' }]);
  assert.deepEqual(round.skip(PLAY + 2000), [{ type: 'skip', word: 'bee' }, { type: 'word', word: 'cat' }]);
  assert.equal(round.state.score, 1);
  assert.equal(round.state.wordIndex, 2);
  assert.equal(round.state.word, 'cat');
});

test('actions closer than 600 ms are ignored, and ignored ones do not extend the gap', () => {
  const round = playing();
  round.correct(PLAY + 1000);
  assert.deepEqual(round.correct(PLAY + 1300), []);
  assert.deepEqual(round.skip(PLAY + 1599), []);
  assert.equal(round.correct(PLAY + 1600).length, 2);
  assert.equal(round.state.score, 2);
});

test('the action gap is frozen by a pause', () => {
  const round = playing();
  round.correct(PLAY + 1000);
  round.pause(PLAY + 1100);
  round.resume(PLAY + 9000);
  assert.deepEqual(round.correct(PLAY + 9499), []);
  assert.equal(round.correct(PLAY + 9500).length, 2);
});

test('actions are ignored when idle, counting down or done', () => {
  const round = newRound();
  assert.deepEqual(round.correct(0), []);
  round.start(0);
  assert.deepEqual(round.correct(500), []);
  // The word appears in this call, so nobody can have answered it yet.
  assert.deepEqual(round.correct(PLAY).at(-1), { type: 'word', word: 'ant' });
  round.tick(1e6);
  assert.deepEqual(round.skip(1e6), []);
  assert.equal(round.state.score, 0);
});

test('time up beats an action at or after the deadline, but not one just before', () => {
  for (const late of [0, 1, 5000]) {
    const round = playing();
    assert.deepEqual(round.correct(PLAY + 60000 + late), FULL_ROUND.slice(5));
    assert.equal(round.state.score, 0);
  }
  const round = playing();
  assert.deepEqual(round.correct(PLAY + 59999).slice(-2), [{ type: 'correct', word: 'ant' }, { type: 'word', word: 'bee' }]);
  assert.equal(round.state.score, 1);
});

test('an ignored action still reports the timed events that were due', () => {
  const round = playing();
  round.correct(PLAY + 54900);
  assert.deepEqual(round.correct(PLAY + 55000), [{ type: 'tick', secondsLeft: 5 }]);
  assert.deepEqual(round.tick(PLAY + 55001), []);
});

test('running out of words ends the round', () => {
  const round = playing({ words: ['ant'] });
  assert.deepEqual(round.correct(PLAY + 1000), [{ type: 'correct', word: 'ant' }, { type: 'end', reason: 'words' }]);
  assert.equal(round.state.phase, 'done');
  assert.equal(round.state.score, 1);
  assert.deepEqual(round.tick(1e6), []);

  const empty = newRound({ words: [] });
  empty.start(0);
  assert.deepEqual(empty.tick(PLAY).at(-1), { type: 'end', reason: 'words' });
});

// --- Tilt

const RATES = [10, 20, 30, 60, 100, 200];

// Plays a list of [ms, z] points, joined by straight lines, into a tilt detector.
function runTilt(points, { hz = 60, noise = 0, tilt = createTilt(), from = 0 } = {}) {
  const fired = [];
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t <= points.at(-1)[0]; t += 1000 / hz) {
    const next = Math.max(1, points.findIndex(([at]) => at >= t));
    const [[t0, z0], [t1, z1]] = [points[next - 1], points[next]];
    const z = z0 + ((z1 - z0) * (t - t0)) / (t1 - t0);
    const result = tilt.sample(z + noise * (random() * 2 - 1), from + t);
    if (result) fired.push(result);
  }
  return fired;
}

for (const hz of RATES) {
  test(`${hz} Hz: one held tilt gives exactly one result`, () => {
    for (const noise of [0, 1.5]) {
      assert.deepEqual(runTilt([[0, 0], [600, 0], [800, -9.8], [10000, -9.8]], { hz, noise }), ['correct']);
      assert.deepEqual(runTilt([[0, 0], [600, 0], [800, 9.8], [10000, 9.8]], { hz, noise }), ['skip']);
    }
  });

  test(`${hz} Hz: returning upright allows the next tilt`, () => {
    const points = [[0, 0], [600, 0], [800, -9], [1200, -9], [1400, 0], [2000, 0], [2200, 9], [2600, 9], [2800, 0], [3400, 0], [3600, -9], [4000, -9]];
    assert.deepEqual(runTilt(points, { hz, noise: 1 }), ['correct', 'skip', 'correct']);
  });

  test(`${hz} Hz: a strong tilt that rebounds past upright counts once`, () => {
    for (const side of [1, -1]) {
      const points = [[0, 0], [600, 0], [750, -9.8], [950, -9.8], [1200, 9], [1400, 9], [1650, 0], [3000, 0]];
      assert.deepEqual(runTilt(points.map(([t, z]) => [t, z * side]), { hz }), [side === 1 ? 'correct' : 'skip']);
    }
  });
}

test('a slow swing back past upright is not a second gesture', () => {
  assert.deepEqual(runTilt([[0, 0], [600, 0], [800, -9.8], [1100, -9.8], [1600, 9], [1800, 9], [2100, 0], [3000, 0]]), ['correct']);
});

test('noise around a threshold does not fire again', () => {
  const points = [[0, 0], [600, 0], [900, -5], [8000, -5]];
  assert.deepEqual(runTilt(points, { hz: 100, noise: 4 }), ['correct']);
});

test('noise, a short jolt and a slight lean do not fire', () => {
  assert.deepEqual(runTilt([[0, 0], [20000, 0]], { hz: 100, noise: 5 }), []);
  assert.deepEqual(runTilt([[0, 0], [600, 0], [610, 15], [630, 15], [640, 0], [2000, 0]], { hz: 200 }), []);
  assert.deepEqual(runTilt([[0, 0], [600, 0], [1000, 4.5], [5000, 4.5]]), []);
});

test('starts disarmed: a phone already tilted does not fire until it has been upright', () => {
  assert.deepEqual(runTilt([[0, -9.8], [3000, -9.8]]), []);
  assert.deepEqual(runTilt([[0, -9.8], [1000, -9.8], [1200, 0], [1800, 0], [2000, -9.8], [3000, -9.8]]), ['correct']);
});

test('arms only after 250 ms upright without a break', () => {
  const tilt = createTilt();
  tilt.sample(0, 0);
  tilt.sample(0, 249);
  assert.equal(tilt.armed, false);
  tilt.sample(0, 250);
  assert.equal(tilt.armed, true);
  tilt.reset();
  assert.equal(tilt.armed, false);
  tilt.sample(0, 251);
  assert.equal(tilt.armed, false);
});

test('missing readings are ignored', () => {
  const tilt = createTilt();
  for (let t = 0; t <= 300; t += 20) {
    tilt.sample(0, t);
    for (const bad of [null, undefined, NaN, Infinity]) assert.equal(tilt.sample(bad, t + 5), null);
  }
  assert.equal(tilt.armed, true);
});

test('a gap over 500 ms, or a clock step backwards, disarms and forgets the old reading', () => {
  for (const [at, armed] of [[700, true], [701, false], [100, false]]) {
    const tilt = createTilt();
    for (let t = 0; t <= 200; t += 20) tilt.sample(0, t);
    tilt.sample(0, at);
    assert.equal(tilt.armed, armed, `next sample at ${at}`);
  }
  const tilt = createTilt();
  runTilt([[0, 0], [600, 0]], { tilt });
  assert.deepEqual(runTilt([[0, -9.8], [2000, -9.8]], { tilt, from: 2000 }), []);
});

test('a tilt held through the whole round scores one point', () => {
  const tilt = createTilt();
  const round = playing({ words: Array.from({ length: 99 }, (_, i) => `w${i}`) });
  for (let t = 0; round.state.phase === 'play'; t += 20) {
    const action = tilt.sample(t < 500 ? 0 : -9.8, PLAY + t);
    if (action) round[action](PLAY + t);
    else round.tick(PLAY + t);
  }
  assert.equal(round.state.score, 1);
});
