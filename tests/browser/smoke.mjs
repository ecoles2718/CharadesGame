// Plays the real game in Chromium: a round, the back button, a picture, offline play and updates.
//   node tests/browser/smoke.mjs
// It needs Playwright, which is not a part of this project: see .github/workflows/test.yml.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { withVersion } from '../../tools/update-version.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../../', import.meta.url);
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf',
};

// ---------------------------------------------------------------- a server on which the game can be changed

let changed = {}; // path -> text, in the place of the file
let slow = {}; // path -> ms
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).slice(1) || 'index.html';
  try {
    const body = changed[path] ?? await readFile(new URL(path, root));
    if (slow[path]) await sleep(slow[path]);
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const home = `http://localhost:${server.address().port}/`;

const read = (path) => readFileSync(new URL(path, root), 'utf8');
/** Another version of the game, in which app.js needs something new from another module. */
function release(number) {
  const files = {
    'js/words.js': `${read('js/words.js')}\nexport const release${number} = ${number};\n`,
    'js/app.js': `import { release${number} } from './words.js';\n${read('js/app.js')}\ndocument.body.dataset.release = release${number};\n`,
  };
  const readChanged = (path) => files[path] ?? readFileSync(new URL(path, root));
  return { ...files, 'sw.js': withVersion(read('sw.js'), readChanged) };
}
const cacheOf = (sw) => /PREFIX \+ '(v.*?)'/.exec(sw)[1];

// ---------------------------------------------------------------- the phone

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true });
context.setDefaultTimeout(15000);
const errors = [];
context.on('weberror', (error) => errors.push(error.error().message));

/** An own deck with three words, so that a round is soon over. */
const saved = {
  'emilys-charades:decks': { version: 1, own: [{ id: 'own-smoke', name: 'Smoke', cards: ['One', 'Two', 'Three'].map((name) => ({ name, detail: null })) }], changes: {} },
  'emilys-charades:v1': { version: 1, seen: {}, highScore: 0, best: {}, settings: { deckId: 'own-smoke', mix: null, seconds: 30, theme: null } },
};
await context.addInitScript((items) => {
  if (!location.protocol.startsWith('http') || localStorage.length) return;
  for (const [key, value] of Object.entries(items)) localStorage.setItem(key, JSON.stringify(value));
}, saved);

let page = null;
const isReady = () => page.waitForFunction(() => document.querySelector('#start')?.disabled === false);
async function open() {
  await page?.close();
  page = await context.newPage();
  await page.goto(home);
  await isReady();
}
const isOn = (id) => page.waitForSelector(`#${id}`, { state: 'visible' });
const wordIs = (test) => page.waitForFunction(`(${test})(document.querySelector('#word').textContent)`);
/** Chooses a deck as people do, starting from home. */
async function choose(group, deck) {
  await page.tap('#deck-open');
  await isOn('picker');
  await page.getByRole('tab', { name: group, exact: true }).tap();
  await sleep(450); // a double tap on the button does not choose a deck
  await page.locator('.picker-deck', { has: page.getByText(deck, { exact: true }) }).tap();
  await page.waitForSelector('#picker', { state: 'hidden' });
  assert.equal(await page.textContent('#deck-open-name'), deck);
  await sleep(TAP_GUARD);
}
const isPlaying = () => wordIs((text) => text !== '' && !['3', '2', '1', 'Go!'].includes(text));
const TAP_GUARD = 800; // a tap just after a screen appeared does not count
const hasCache = (name) => page.waitForFunction(async (wanted) => {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.active?.state === 'activated' && (await caches.keys()).some((key) => key.endsWith(wanted));
}, name);

async function step(name, work) {
  const start = Date.now();
  try {
    await work();
    assert.deepEqual(errors, [], 'errors on the page');
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
  console.log(`ok - ${name} (${Date.now() - start} ms)`);
}

try {
  await step('it loads', async () => {
    await open();
    assert.equal(await page.textContent('#start'), 'Start Game');
    assert.ok(await page.locator('#deck option').count() > 60);
  });

  await step('a round with the keys, to the last word', async () => {
    await page.tap('#start');
    await isPlaying();
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowDown']) {
      const before = await page.textContent('#word');
      await page.keyboard.press(key);
      if (await page.isVisible('#results')) break;
      await page.waitForFunction((old) => document.querySelector('#word').textContent !== old, before);
      await sleep(650); // two marks within 600 ms count as one
    }
    await isOn('results');
    assert.equal(await page.textContent('#result-score'), '2');
    assert.deepEqual(await page.locator('.recap-mark').allTextContents(), ['Correct', 'Skipped', 'Correct']);
    await sleep(TAP_GUARD);
    await page.tap('#menu');
    await isOn('home');
  });

  await step('back pauses the round, and again goes home', async () => {
    await sleep(TAP_GUARD);
    await page.tap('#start');
    await isOn('game');
    await sleep(600); // two back presses within half a second count as one
    await page.goBack();
    await isOn('pause-overlay');
    await sleep(600);
    await page.goBack();
    await isOn('home');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'home-title');
  });

  await step('a double tap on Quit to Menu stays on the menu', async () => {
    await sleep(TAP_GUARD);
    await page.tap('#start');
    await page.tap('#pause');
    await isOn('pause-overlay');
    await page.evaluate(() => { // at once, so that a slow computer makes no difference
      document.querySelector('#quit').click();
      document.querySelector('#start').click(); // which is then under the finger
    });
    await sleep(200);
    assert.ok(await page.isVisible('#home'));
    assert.ok(await page.isHidden('#game'));
  });

  await step('the deck picker: it shows the present deck, Escape closes it, and a surprise is another deck', async () => {
    await sleep(TAP_GUARD);
    await page.tap('#deck-open');
    assert.equal(await page.textContent('[role="tab"][aria-selected="true"]'), 'Your decks');
    assert.equal(await page.textContent('.picker-deck[aria-current] .deck-name'), 'Smoke');
    await page.keyboard.press('Escape');
    assert.ok(await page.isHidden('#picker'));
    await page.tap('#deck-open');
    await sleep(450);
    await page.tap('#picker-surprise');
    assert.ok(await page.isHidden('#picker'));
    assert.notEqual(await page.textContent('#deck-open-name'), 'Smoke');
  });

  await step('a card with a picture', async () => {
    await choose('Pictures', 'Flags');
    await page.tap('#start');
    await page.waitForFunction(() => document.querySelector('#card .picture img')?.naturalWidth > 0);
    assert.ok(await page.locator('#card .picture').evaluate((el) => el.clientWidth > 200 && el.clientHeight > 150));
  });

  await step('offline: it loads and starts', async () => {
    await hasCache(cacheOf(read('sw.js')));
    await context.setOffline(true);
    await open();
    await choose('Claude: Hard', 'Claude Movies (Hard)');
    await page.tap('#start');
    await isPlaying();
    await context.setOffline(false);
  });

  const MODULE_MS = 4000;
  await step('an update with one slow file: the old version starts at once, then the whole new one', async () => {
    changed = release(2);
    slow = { 'js/words.js': MODULE_MS };
    const start = Date.now();
    await open();
    assert.equal(await page.evaluate(() => document.body.dataset.release), undefined);
    assert.ok(Date.now() - start < MODULE_MS, 'it did not wait for the slow file');
    await page.waitForFunction(() => document.body.dataset.release === '2');
    await isReady();
    slow = {};
  });

  await step('files of two versions on the server: nothing changes', async () => {
    const next = release(3);
    changed = { ...changed, 'sw.js': next['sw.js'], 'js/app.js': next['js/app.js'] }; // js/words.js is still the old one
    const isRefused = page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
      const worker = registration.installing;
      return new Promise((resolve) => {
        const check = () => { if (worker.state !== 'installing') resolve(worker.state); };
        worker.addEventListener('statechange', check);
        check();
      });
    });
    assert.equal(await isRefused, 'redundant');
    await open();
    assert.equal(await page.evaluate(() => document.body.dataset.release), '2');
  });

  await step('an update during a round waits until that is over', async () => {
    await page.tap('#start');
    await isOn('game');
    changed = release(3);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // back from another app
    await hasCache(cacheOf(changed['sw.js']));
    await sleep(300);
    assert.equal(await page.evaluate(() => document.body.dataset.release), '2');
    assert.ok(await page.isVisible('#game'));
    await page.tap('#pause');
    await page.tap('#quit');
    await page.waitForFunction(() => document.body.dataset.release === '3');
    await isReady();
    await context.setOffline(true);
    await open();
    assert.equal(await page.evaluate(() => document.body.dataset.release), '3');
  });
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
