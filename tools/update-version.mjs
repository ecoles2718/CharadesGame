// Gives the game a new version, so that phones fetch it. Run it after every change:  node tools/update-version.mjs
// It writes two things:
// - pictures/list.json, with a short hash of every picture, by which phones notice new and changed ones
// - the hash of all files that the game needs into the name of the cache in sw.js
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const pictures = new URL('pictures/', root);
const readFile = (path) => readFileSync(new URL(path, root));

/** The first 10 hex digits of the SHA-256. */
const shortHash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 10);

/** { 'flags/france.webp': its hash } for every .webp in a folder of pictures/. */
export function makeList() {
  const list = {};
  const folders = readdirSync(pictures, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  for (const folder of folders) {
    for (const file of readdirSync(new URL(`${folder}/`, pictures)).filter((name) => name.endsWith('.webp')).sort()) {
      list[`${folder}/${file}`] = shortHash(readFile(`pictures/${folder}/${file}`));
    }
  }
  return list;
}

export const toText = (list) => `${JSON.stringify(list, null, 1)}\n`;

/** The FILES in the text of sw.js. */
export const filesIn = (sw) => [...sw.match(/const FILES = \[(.*?)\];/s)[1].matchAll(/'(.*?)'/g)].map((match) => match[1]);

/** The text of sw.js with the hash of all its FILES in it. sw.js works out the same one while it installs them. */
export function withVersion(sw, read = readFile) {
  const all = filesIn(sw).map((file) => `${file} ${shortHash(read(file === './' ? 'index.html' : file))}\n`).join('');
  return sw.replace(/^(const CACHE = PREFIX \+ 'v\d+-)[0-9a-f]{10}(';)$/m, `$1${shortHash(all)}$2`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = makeList();
  writeFileSync(new URL('list.json', pictures), toText(list)); // first, as it is one of the files
  const sw = withVersion(readFile('sw.js').toString());
  writeFileSync(new URL('sw.js', root), sw);
  console.log(`${Object.keys(list).length} pictures, version ${/PREFIX \+ '(v.*?)'/.exec(sw)[1]}`);
}
