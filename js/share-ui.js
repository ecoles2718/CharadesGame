// Giving an own deck to another phone as a file, and adding a deck from one. The rules live in deck-file.js.
import { FILE_TYPE, MAX_FILE_BYTES, fileNameOf, photoIn, readDeck, writeDeck } from './deck-file.js';
import { $ } from './dom.js';
import { PROBLEMS, shrink } from './photo-ui.js';

/** False if an old copy of index.html was cached: then decks can't be shared. */
export const hasShareParts = () => ['deck-share', 'deck-import', 'deck-file', 'file-dialog'].every($);

const FILE_PROBLEMS = {
  bad: 'is not a deck from this game',
  empty: 'has no words in it',
  large: 'is too big',
  newer: 'comes from a newer version of the game. Update this one first: open it while you are online',
  unreadable: 'could not be read',
};

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const sizeOf = (bytes) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} kB` : `${(bytes / 1e6).toFixed(1)} MB`);
/** Lets the browser draw what has changed, before work that keeps it busy. */
const drawn = () => new Promise((resolve) => { setTimeout(resolve, 50); });

/**
 * What it needs from the editor:
 * - photos: comes from createPhotoStore(); openDialog(id); say(text) shows a message
 * - deck(): the own deck that is open, as { id, name, cards }, or null
 * - add(name, cards): adds a deck, opens it and gives { id, name }. Null if there is no room to save it
 * - hasWord(deckId, name): is this deck still there, with this word?
 * - refresh(): draws the open deck again
 */
export function createShareUi({ photos, openDialog, say, deck, add, hasWord, refresh }) {
  const input = $('deck-file');
  const dialog = $('file-dialog');
  let job = 0; // changes when the dialog closes, so that work that is no longer wanted stops
  let file = null; // ready to be shared

  function begin(title, text) {
    $('file-title').textContent = title;
    showWork(text);
    $('file-help').hidden = true;
    $('file-save').hidden = true;
    $('file-send').hidden = true;
    openDialog('file-dialog');
    return ++job;
  }

  function showWork(text, done = 0, total = 0) {
    $('file-status').textContent = text;
    $('file-progress').hidden = false;
    if (total) Object.assign($('file-progress'), { max: total, value: done });
    else $('file-progress').removeAttribute('value');
  }

  dialog.addEventListener('close', () => {
    job++;
    file = null;
  });

  // -------------------------------------------------------------- to a file

  const canSend = () => {
    try {
      return Boolean(navigator.canShare?.({ files: [file] }));
    } catch {
      return false;
    }
  };

  $('deck-share').addEventListener('click', async () => {
    const chosen = deck();
    if (!chosen) return;
    if (!chosen.cards.length) {
      say('Add a word before you share this deck.');
      return;
    }
    const mine = begin(`Share “${chosen.name}”`, 'Making the file…');
    await drawn();
    const { length } = chosen.cards;
    const made = mine === job && await writeDeck(
      chosen,
      (name) => (photos.has(chosen.id, name) ? photos.get(chosen.id, name) : null),
      (done) => {
        if (mine !== job) return false;
        showWork('Making the file…', done, length);
        return true;
      },
    );
    if (!made || mine !== job) return;
    $('file-progress').hidden = true;
    if (made.problem) {
      $('file-status').textContent = 'This deck has too many words to share.';
      return;
    }
    file = new File([made.text], fileNameOf(chosen.name), { type: FILE_TYPE });
    const parts = count(length, 'word') + (made.photos ? ` and ${count(made.photos, 'photo')}` : '');
    const left = made.missing ? ` ${count(made.missing, 'photo')} did not fit or could not be read, and will be missing.` : '';
    $('file-status').textContent = `The file is ready: ${parts}, ${sizeOf(file.size)}.${left}`;
    $('file-help').hidden = false;
    $('file-save').hidden = false;
    $('file-send').hidden = !canSend();
    $(canSend() ? 'file-send' : 'file-save').focus({ preventScroll: true });
  });

  // A tap of its own: the browser does not allow sharing when making the file took a while.
  $('file-send').addEventListener('click', async () => {
    if (!file) return;
    const mine = job;
    try {
      await navigator.share({ files: [file] }); // with a text too, some apps send only that
      if (mine === job) dialog.close();
    } catch (error) {
      if (error?.name === 'AbortError' || mine !== job) return; // changed their mind
      $('file-status').textContent = 'The phone could not share the file. Save it, and send it from your files.';
    }
  });

  $('file-save').addEventListener('click', () => {
    if (!file) return;
    const { name } = file;
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    dialog.close();
    say(`“${name}” is in your downloads.`);
  });

  // -------------------------------------------------------------- from a file

  $('deck-import').addEventListener('click', () => {
    input.value = ''; // else choosing the same file again does nothing
    input.click();
  });
  input.addEventListener('change', () => { if (input.files.length) read(input.files[0]); });

  async function read(chosen) {
    const mine = begin('Add shared deck', 'Reading the file…');
    const fail = (problem) => {
      if (mine !== job) return;
      dialog.close();
      say(`“${chosen.name}” ${FILE_PROBLEMS[problem]}.`);
    };
    await drawn();
    if (chosen.size > MAX_FILE_BYTES) {
      fail('large');
      return;
    }
    const text = await chosen.text().catch(() => null);
    if (mine !== job) return;
    const found = text === null ? { problem: 'unreadable' } : readDeck(text);
    if (found.problem) {
      fail(found.problem);
      return;
    }

    const ready = [];
    for (const [i, photo] of found.photos.entries()) {
      showWork(`Checking photo ${i + 1} of ${found.photos.length}…`, i, found.photos.length);
      const blob = photoIn(photo.data);
      const small = blob && await shrink(blob); // draws it again, so nothing else in the file gets through
      if (mine !== job) return;
      if (small) ready.push({ name: photo.name, blob: small });
      else await drawn(); // a file full of bad ones must not keep the page from answering either
      if (mine !== job) return;
    }

    dialog.close();
    const added = add(found.name, found.cards);
    if (!added) {
      say(`“${found.name}” could not be added: ${PROBLEMS.full}.`);
      return;
    }
    const message = `Added “${added.name}” with ${count(found.cards.length, 'word')}`;
    say(`${message}.${ready.length ? ' Saving its photos…' : ''}`);
    await savePhotos(added.id, ready, found.photos.length - ready.length, message);
  }

  /** The deck can be used in the meantime, or be deleted. */
  async function savePhotos(id, ready, bad, message) {
    const isOpen = () => deck()?.id === id;
    let saved = 0;
    let problem = null;
    for (const { name, blob } of ready) {
      if (!hasWord(id, name)) continue;
      problem = await photos.save(id, name, blob);
      if (problem) break;
      saved++;
    }
    if (!isOpen()) return;
    const notes = [];
    if (saved) refresh();
    if (bad) notes.push(`${count(bad, 'photo')} could not be read.`);
    if (problem) notes.push(`${count(ready.length - saved, 'photo')} could not be saved: ${PROBLEMS[problem]}.`);
    if (ready.length || bad) say([`${message}${saved ? ` and ${count(saved, 'photo')}` : ''}.`, ...notes].join(' '));
  }
}
