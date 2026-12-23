// Draws the picture decks and writes decks/<deck>.txt with them.
//   npm i @iconify-json/fluent-emoji playwright      (in any folder outside the repo)
//   SCENES_MODULES=/that/folder/node_modules node tools/scenes/render.mjs [deck ...] [--only slug,slug] [--force] [--sheets folder]
// Decks live in tools/scenes/<deck>.mjs. Only pictures whose drawing changed are drawn again.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setArt } from './lib.mjs';
import { deck, slug } from './deck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '../..');
const mods = process.env.SCENES_MODULES;
const req = createRequire(mods ? path.join(mods, 'x.js') : import.meta.url);
const load = (n) => { try { return req(n); } catch { return createRequire(import.meta.url)(process.env.PLAYWRIGHT_DIR || n); } };
const args = process.argv.slice(2), opt = (n) => { const k = args.indexOf(n); return k < 0 ? null : args.splice(k, 2)[1]; };
const only = opt('--only')?.split(','), sheets = opt('--sheets'), force = args.includes('--force');
const ALL = ['movie-scenes', 'game-scenes', 'emoji-movies', 'book-covers', 'silly-scenes'];
const ids = args.filter((a) => !a.startsWith('--')); if (!ids.length) ids.push(...ALL);

const raw = load('@iconify-json/fluent-emoji/icons.json').icons;
const { chromium } = load('playwright');
const browser = await chromium.launch(), page = await browser.newPage();
await page.setContent('<canvas></canvas>');
await page.evaluate(() => {
  window.img = (svg) => new Promise((ok, no) => { const im = new Image(), u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => no(new Error('bad svg')); im.src = u; });
  window.box = async (body) => { const im = await img(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="128" height="128" viewBox="0 0 32 32">${body}</svg>`), c = new OffscreenCanvas(128, 128), g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 128, 128).data; let a = 128, b = 128, e = 0, f = 0; for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (d[(y * 128 + x) * 4 + 3] > 60) { a = Math.min(a, x); b = Math.min(b, y); e = Math.max(e, x + 1); f = Math.max(f, y + 1); } return [a / 4, b / 4, (e - a) / 4, (f - b) / 4]; };
  window.shot = async (svg, w, h, max) => { const im = await img(svg), c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(im, 0, 0); let q = .84, b; do { b = await c.convertToBlob({ type: 'image/webp', quality: q }); q -= .07; } while (b.size > max && q > .4); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let k = 0; k < u.length; k += 8192) s += String.fromCharCode(...u.subarray(k, k + 8192)); return btoa(s); };
});

// Visible bounds of all artwork named in the sources, kept in the temp folder.
const cache = path.join(os.tmpdir(), 'scene-art-boxes.json'), hashes = path.join(os.tmpdir(), 'scene-hashes.json');
const read = (p) => { try { return JSON.parse(fs.readFileSync(p)); } catch { return {}; } };
const boxes = read(cache), done = read(hashes);
const src = fs.readdirSync(here).map((n) => fs.readFileSync(path.join(here, n), 'utf8')).join('\n');
for (const w of new Set(src.match(/[a-z0-9]+(-[a-z0-9]+)*/g))) if (raw[w] && !boxes[w]) boxes[w] = await page.evaluate((b) => box(b), raw[w].body);
fs.writeFileSync(cache, JSON.stringify(boxes));
setArt(Object.fromEntries(Object.keys(boxes).map((k) => [k, raw[k].body])), boxes);

for (const id of ids) {
  deck.start(id);
  await import(pathToFileURL(path.join(here, id + '.mjs')));
  const cards = deck.take(id), dir = path.join(repo, 'pictures', id), names = new Set();
  fs.mkdirSync(dir, { recursive: true });
  let drawn = 0, total = 0, big = 0;
  for (const c of cards) {
    const s = slug(c.name), file = path.join(dir, s + '.webp');
    if (names.has(s)) throw new Error('twice: ' + c.name); names.add(s);
    const h = createHash('sha1').update(c.svg.replace(/\bg\d+\b/g, 'g')).digest('hex');
    if ((!only || only.includes(s)) && (force || only || done[file] !== h || !fs.existsSync(file))) {
      try { fs.writeFileSync(file, Buffer.from(await page.evaluate(([v, w, q, m]) => shot(v, w, q, m), [c.svg, c.w, c.h, 48000]), 'base64')); } catch (e) { console.error('FAILED', s, e.message.slice(0, 200)); fs.writeFileSync(path.join(os.tmpdir(), 'bad.svg'), c.svg); continue; }
      done[file] = h; drawn++;
    }
    if (fs.existsSync(file)) { const z = fs.statSync(file).size; total += z; big = Math.max(big, z); }
  }
  for (const n of fs.readdirSync(dir)) if (!names.has(n.replace('.webp', ''))) fs.unlinkSync(path.join(dir, n));
  fs.writeFileSync(path.join(repo, 'decks', id + '.txt'), cards.map((c) => c.name + (c.small ? ' | ' + c.small : '')).join('\n') + '\n');
  fs.writeFileSync(hashes, JSON.stringify(done));
  console.log(`${id}: ${cards.length} cards, ${drawn} drawn, ${(total / 1024 / 1024).toFixed(2)} MB, biggest ${(big / 1024).toFixed(0)} KB`);
  if (sheets) {
    fs.mkdirSync(sheets, { recursive: true });
    const list = only ? cards.filter((c) => only.includes(slug(c.name))) : cards, tall = cards[0].h > cards[0].w, cols = tall ? 6 : 3, per = tall ? 12 : cards[0].h < 450 ? 15 : 12, w = tall ? 300 : 620;
    await page.setViewportSize({ width: cols * (w + 10), height: 400 });
    for (let k = 0; k * per < list.length; k++) {
      await page.setContent(`<body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:10px;font:bold 17px Arial">` + list.slice(k * per, k * per + per).map((c) => `<div><img style="width:100%;border-radius:12px;display:block" src="data:image/webp;base64,${fs.readFileSync(path.join(dir, slug(c.name) + '.webp')).toString('base64')}">${c.name}</div>`).join(''));
      await page.screenshot({ path: path.join(sheets, `${id}-${only ? 'x' : ''}${k + 1}.png`), fullPage: true });
    }
  }
}
await browser.close();
