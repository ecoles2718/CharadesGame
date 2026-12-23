// The photos that people add to their own words. They are kept in this browser's IndexedDB and go nowhere else.
// They are found by deck and word: nothing about them is saved with the decks, so any version can read those.
// The id of an own deck stays when it is renamed, so its photos do too. Nothing here throws. No DOM.
import { wordKey } from './words.js';

export const PHOTOS_DB = 'emilys-charades-photos';
export const MAX_SIDE = 1280; // px

const keyOf = (deckId, name) => [deckId, wordKey(name)];
const idOf = (key) => JSON.stringify(key);

/** `backend` comes from createPhotoDb(). */
export function createPhotoStore(backend) {
  const known = new Set(); // the words that have a photo
  const urls = new Map(); // of the photos looked at so far
  const leaving = new Set(); // words whose photo is about to be removed, which a list that is loading still has
  let waiting = 0; // how much there is still to do
  let queue = Promise.resolve();

  /** One at a time and in order: a photo that is put back right after it was removed has to stay. */
  function inOrder(work) {
    waiting++;
    const result = queue.then(work).finally(() => { waiting--; });
    queue = result.catch(() => {});
    return result;
  }

  function forget(id) {
    known.delete(id);
    if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
  }

  return {
    /** False once everything that was asked for is done. */
    isBusy: () => waiting > 0,

    /** Finds out which words have a photo. False if that is not possible. */
    load: () => inOrder(async () => {
      const keys = await backend.keys();
      known.clear();
      for (const id of keys.map(idOf)) if (!leaving.has(id)) known.add(id);
      return true;
    }).catch(() => false),

    has: (deckId, name) => known.has(idOf(keyOf(deckId, name))),

    /** An address for an <img>, or null. */
    url: (deckId, name) => inOrder(async () => {
      const id = idOf(keyOf(deckId, name));
      if (!urls.has(id)) {
        const photo = await backend.get(keyOf(deckId, name));
        if (!photo) return null;
        urls.set(id, URL.createObjectURL(photo));
      }
      return urls.get(id);
    }).catch(() => null),

    /** The photo itself, or null. */
    get: (deckId, name) => inOrder(async () => (await backend.get(keyOf(deckId, name))) ?? null).catch(() => null),

    /** Adds a photo, or puts it in the place of the old one. The problem: 'full', 'failed' or null. */
    save: (deckId, name, photo) => inOrder(async () => {
      const key = keyOf(deckId, name);
      await backend.put(key, photo);
      forget(idOf(key));
      known.add(idOf(key));
      return null;
    }).catch((error) => (error?.name === 'QuotaExceededError' ? 'full' : 'failed')),

    /** Removes a photo and gives it back, for if the word is put back. Null if there is none. */
    take(deckId, name) {
      const key = keyOf(deckId, name);
      const id = idOf(key);
      forget(id);
      leaving.add(id);
      return inOrder(async () => {
        leaving.delete(id);
        const photo = await backend.get(key);
        if (!photo) return null;
        const copy = new Blob([await photo.arrayBuffer()], { type: photo.type }); // the other one goes with the file
        await backend.remove(key);
        return copy;
      }).catch(() => null);
    },

    /** Deletes the photos of a deck. */
    removeDeck(deckId) {
      for (const id of [...known]) if (JSON.parse(id)[0] === deckId) forget(id);
      return inOrder(() => backend.removeDeck(deckId)).catch(() => {});
    },
  };
}

/** What createPhotoStore() needs, on top of `factory`, the browser's indexedDB. These do reject. */
export function createPhotoDb(factory) {
  const STORE = 'photos';
  let opening = null;

  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      const request = factory.open(PHOTOS_DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        const close = () => {
          db.close();
          opening = null; // opened again when it is needed
        };
        db.onversionchange = close;
        db.onclose = close;
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      opening = null;
      throw error;
    });
    return opening;
  };

  /** Runs one request, and waits until its outcome is on the disk. */
  async function run(mode, ask) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = ask(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  }

  return {
    keys: () => run('readonly', (store) => store.getAllKeys()),
    get: (key) => run('readonly', (store) => store.get(key)),
    put: (key, photo) => run('readwrite', (store) => store.put(photo, key)),
    remove: (key) => run('readwrite', (store) => store.delete(key)),
    removeDeck: (deckId) => run('readwrite', (store) => store.delete(IDBKeyRange.bound([deckId], [deckId, []]))),
  };
}
