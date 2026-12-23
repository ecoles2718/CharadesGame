// Collects the cards of the deck that is being loaded.
import { takeDefs, vig, W, H } from './lib.mjs';
const decks = {}; let cur;
export const deck = { start: (id) => { cur = id; decks[id] = []; takeDefs(); }, take: (id) => decks[id] };
export const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const card = (name, small, w, h, body) => decks[cur].push({ name, small, w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${takeDefs()}</defs>${body}</svg>` });
// S(name, small, ...pieces): one 960 x 540 scene with a light vignette.
export const S = (name, small, ...k) => { const v = vig(.3); card(name, small, W, H, k.flat(9).filter(Boolean).join('') + v); };
