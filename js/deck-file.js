// A deck as a file, to give it to another phone: { "app", "version", "deck": { "name", "cards": [{ "name", "detail", "photo" }] } }
// The small text and the photo, a data: address, are left out if a card has none. A file can come from anyone, so
// reading one trusts nothing in it. No DOM.
import { cleanCards, cleanText, LIMITS } from './decks.js';
import { keyOf } from './words.js';

const APP = 'emilys-charades';
const VERSION = 1;
export const MAX_FILE_BYTES = 48 * 1024 * 1024; // Chrome on Android shares at most 50 MB
export const MAX_CARDS = 2000;
export const MAX_PHOTO_SIDE = 4096; // px. The photos that the game makes are much smaller: see photos.js
const MAX_TEXT = 1000; // characters of a name or small text that are looked at. The rest would be cut off anyway.

/** Chrome refuses to share a .json file, but not a .txt: see share_service_impl.cc in Chromium. */
export const FILE_TYPE = 'text/plain';
const EXTENSION = '.charades.txt';

/** A name for the file that every phone and computer accepts. */
export function fileNameOf(deckName) {
  const safe = deckName.replace(/[\\/:*?"<>|%#\p{Cc}\p{Default_Ignorable_Code_Point}]+/gu, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s.]+/, '').trim();
  return `${safe || 'Deck'}${EXTENSION}`;
}

// ---------------------------------------------------------------- writing

async function toDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return `data:${blob.type};base64,${btoa(binary)}`;
}

/**
 * Gives { text, photos, missing }: what goes in the file, how many photos are in it, and how many are not, because
 * they can't be read or make the file too big. Or { problem: 'large' }. `photoOf(name)` gives a promise of a Blob,
 * or null. `onCard(n)` is called after each card; if it gives false, this stops and gives null.
 */
export async function writeDeck({ name, cards }, photoOf = () => null, onCard = () => {}, maxBytes = MAX_FILE_BYTES) {
  if (cards.length > MAX_CARDS) return { problem: 'large' };
  const file = {
    app: APP,
    version: VERSION,
    deck: { name, cards: cards.map((card) => ({ name: card.name, ...(card.detail && { detail: card.detail }) })) },
  };
  let bytes = new Blob([JSON.stringify(file)]).size;
  let photos = 0;
  let missing = 0;
  for (const [i, card] of file.deck.cards.entries()) {
    const wanted = photoOf(card.name);
    if (wanted) {
      const blob = await wanted.catch(() => null);
      const photo = blob && await toDataUrl(blob).catch(() => null);
      const more = photo ? photo.length + ',"photo":""'.length : Infinity;
      if (bytes + more <= maxBytes) {
        card.photo = photo;
        bytes += more;
        photos++;
      } else {
        missing++;
      }
    }
    if (onCard(i + 1) === false) return null;
  }
  return { text: JSON.stringify(file), photos, missing };
}

// ---------------------------------------------------------------- reading

/**
 * Gives { name, cards, photos }, with `photos` as [{ name, data }] for photoIn(), or { problem }:
 * 'large', 'newer' (made by a later version of the game), 'empty' (no words) or 'bad' (not a deck).
 */
export function readDeck(text) {
  let file = null;
  try {
    file = JSON.parse(text);
  } catch {
    return { problem: 'bad' };
  }
  if (file?.app !== APP || !Number.isInteger(file.version) || file.version < 1) return { problem: 'bad' };
  if (file.version > VERSION) return { problem: 'newer' };
  const cut = (value) => (typeof value === 'string' ? value.slice(0, MAX_TEXT) : '');
  const name = cleanText(cut(file.deck?.name), LIMITS.deck);
  const raw = file.deck?.cards;
  if (!name || !Array.isArray(raw)) return { problem: 'bad' };
  if (raw.length > MAX_CARDS) return { problem: 'large' };
  const cards = new Map();
  const photos = [];
  for (const item of raw) {
    const [card] = cleanCards([{ name: cut(item?.name), detail: cut(item?.detail) }]);
    if (!card || cards.has(keyOf(card))) continue;
    cards.set(keyOf(card), card);
    if (typeof item.photo === 'string') photos.push({ name: card.name, data: item.photo });
  }
  return cards.size ? { name, cards: [...cards.values()], photos } : { problem: 'empty' };
}

const PHOTO = /^data:image\/(?:webp|jpeg|png);base64,/;

/** The photo in a file as a Blob, or null if it is not one that is safe to open. It can still turn out to be broken. */
export function photoIn(data) {
  const start = PHOTO.exec(data.slice(0, 40))?.[0];
  if (!start) return null;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(data.slice(start.length)), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
  const info = pictureInfo(bytes);
  if (!info || Math.min(info.width, info.height) < 1 || Math.max(info.width, info.height) > MAX_PHOTO_SIDE) return null;
  return new Blob([bytes], { type: info.type });
}

/**
 * The type and size that a WebP, JPEG or PNG says it has, or null for anything else. A tiny file can hold a picture
 * that needs more memory than the phone has, so this is looked at before it is opened.
 */
export function pictureInfo(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textAt = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  try {
    if (view.getUint32(0) === 0x89504E47 && textAt(12) === 'IHDR') {
      return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (textAt(0) === 'RIFF' && textAt(8) === 'WEBP') {
      const type = 'image/webp';
      const kind = textAt(12);
      if (kind === 'VP8 ') return { type, width: view.getUint16(26, true) & 0x3FFF, height: view.getUint16(28, true) & 0x3FFF };
      if (kind === 'VP8L') {
        const bits = view.getUint32(21, true);
        return { type, width: (bits & 0x3FFF) + 1, height: ((bits >>> 14) & 0x3FFF) + 1 };
      }
      const uint24 = (at) => view.getUint16(at, true) + view.getUint8(at + 2) * 0x10000;
      return kind === 'VP8X' ? { type, width: uint24(24) + 1, height: uint24(27) + 1 } : null;
    }
    if (view.getUint16(0) === 0xFFD8) {
      for (let at = 2; view.getUint8(at) === 0xFF; at += 2 + view.getUint16(at + 2)) {
        const marker = view.getUint8(at + 1);
        const hasSize = marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker);
        if (hasSize) return { type: 'image/jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      }
    }
  } catch { /* it ends too soon */ }
  return null;
}
