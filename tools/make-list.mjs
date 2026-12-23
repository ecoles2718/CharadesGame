// Writes pictures/list.json: a short hash of every picture, by which phones notice new and changed ones.
// Run it after every change in pictures/:  node tools/make-list.mjs
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../pictures/', import.meta.url);

/** { 'flags/france.webp': the first 10 hex digits of its SHA-256 } for every .webp in a folder of pictures/. */
export function makeList() {
  const list = {};
  const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  for (const folder of folders) {
    for (const file of readdirSync(new URL(`${folder}/`, root)).filter((name) => name.endsWith('.webp')).sort()) {
      const data = readFileSync(new URL(`${folder}/${file}`, root));
      list[`${folder}/${file}`] = createHash('sha256').update(data).digest('hex').slice(0, 10);
    }
  }
  return list;
}

export const toText = (list) => `${JSON.stringify(list, null, 1)}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = makeList();
  writeFileSync(new URL('list.json', root), toText(list));
  console.log(`${Object.keys(list).length} pictures in pictures/list.json`);
}
