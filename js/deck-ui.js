// The screen for editing decks: first the list of all decks, then the words of one. The rules live in decks.js.
import {
  LIMITS, addDeck, addWord, deleteDeck, isOwnDeck, matches, newDeck, putBack, removeWord, renameDeck, searchText, wordsOf,
} from './decks.js';
import { $, element, now } from './dom.js';
import { OWN_GROUP, groupDecks } from './groups.js';
import { PROBLEMS, createPhotoUi, hasPhotoParts } from './photo-ui.js';
import { createShareUi, hasShareParts } from './share-ui.js';

const count = (n) => `${n} ${n === 1 ? 'word' : 'words'}`;
const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

// A double tap must not also press what came under the finger: a button of the next page, or the next word.
const TAP_GUARD_MS = 400;
// px. Less than this is only left with the keyboard open, on a phone held sideways or a narrow one.
const SHORT = 300;
const SHORT_IF_NARROW = 360;

const BIN = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

/** False if an old copy of index.html was cached: then decks can be played but not changed. */
export const hasDeckScreen = () => ['edit', 'edit-decks', 'name-dialog', 'delete-dialog', 'empty-dialog'].every($);

/**
 * `store` comes from createDeckStore(). What it needs from the app:
 * - fileDecks(): the built-in decks { id, name, group }; fileCards(deckId): the cards in the file, if it is loaded
 * - isLoading(); loadDecks() tries again
 * - show(): shows this screen; goHome(); openDialog(id)
 * - changed(): called after each change
 * - wordAdded(deckId, name); deckDeleted(deckId)
 * - photos: comes from createPhotoStore()
 */
export function createDeckUi(store, app) {
  let deckId = null; // the deck whose words are shown, or null for the list of decks
  let typedFor = null; // the deck that the typed text is for
  let showsRemoved = false;
  let undos = []; // for the words removed one after the other, the latest last
  let rows = []; // { item, text } for each word shown
  let guardedUntil = 0;

  const { photos } = app;
  const sayNew = (text) => {
    undos = [];
    say(text);
  };
  const photoUi = hasPhotoParts() ? createPhotoUi({ photos, openDialog: app.openDialog, say: sayNew }) : null;

  const guard = () => { guardedUntil = now() + TAP_GUARD_MS; };
  const isGuarded = () => now() < guardedUntil;
  const fileNames = () => app.fileDecks().map((deck) => deck.name);
  const words = (data = store.load()) => wordsOf(data, deckId, app.fileCards(deckId));
  const nameOf = (id) => [...app.fileDecks(), ...store.load().own].find((deck) => deck.id === id)?.name;

  function changed() {
    app.changed();
    $('edit-unsaved').hidden = store.isSaved();
  }

  // -------------------------------------------------------------- the two pages

  function showPage(id, focusOn = $('edit-title')) {
    deckId = id;
    showsRemoved = false;
    undos = [];
    say('');
    $('word-search').value = '';
    if (id && typedFor !== id) {
      $('word-form').reset();
      photoUi?.reset();
    }
    if (id) typedFor = id;
    $('edit-unsaved').hidden = store.isSaved();
    guard();
    app.show();
    render();
    $('words').scrollTop = 0;
    focusOn.focus({ preventScroll: true });
  }

  function render() {
    const own = deckId !== null && isOwnDeck(deckId);
    $('edit').classList.toggle('has-deck', deckId !== null);
    $('edit-title').textContent = deckId === null ? 'Edit decks' : nameOf(deckId);
    $('edit-back').textContent = deckId === null ? 'Menu' : 'Decks';
    $('deck-new').hidden = deckId !== null;
    if (shares) {
      $('deck-import').hidden = deckId !== null;
      $('deck-share').hidden = !own;
    }
    $('deck-rename').hidden = !own;
    $('deck-delete').hidden = !own;
    $('deck-list').hidden = deckId !== null;
    $('deck-words').hidden = deckId === null;
    if (deckId === null) renderDecks();
    else renderWords();
  }

  function open(id = null) {
    if (app.fileDecks().some((deck) => !app.fileCards(deck.id)) || !app.fileDecks().length) app.loadDecks();
    showPage(id !== null && wordsOf(store.load(), id, app.fileCards(id)) ? id : null);
  }

  /** The back button. False if there is nothing to go back to here. */
  function back() {
    if (deckId === null) return false;
    const from = deckId;
    showPage(null);
    const button = [...$('deck-list').querySelectorAll('button')].find((other) => other.dataset.deck === from);
    button?.scrollIntoView({ block: 'nearest' });
    button?.focus({ preventScroll: true });
    return true;
  }

  // -------------------------------------------------------------- the list of decks

  function renderDecks() {
    const data = store.load();
    const button = (deck, note, isOff = false) => {
      const el = element('button', 'deck-button', '');
      Object.assign(el, { type: 'button', disabled: isOff });
      el.dataset.deck = deck.id;
      el.append(element('span', 'deck-name', deck.name), ' ', element('span', 'deck-note', note));
      el.addEventListener('click', () => { if (!isGuarded()) showPage(deck.id); });
      const item = element('li', '', '');
      item.append(el);
      return item;
    };
    const heading = (name) => {
      const item = element('li', 'group-item', '');
      item.append(element('h3', 'group-name', name));
      return item;
    };
    const scrolled = $('deck-list').scrollTop;
    const focused = document.activeElement?.dataset.deck;
    $('deck-list').replaceChildren(
      ...(data.own.length ? [heading(OWN_GROUP)] : []),
      ...data.own.map((deck) => button(deck, count(deck.cards.length))),
      ...groupDecks(app.fileDecks()).flatMap(({ name, decks }) => [...(name ? [heading(name)] : []), ...decks.map((deck) => {
        const found = wordsOf(data, deck.id, app.fileCards(deck.id));
        if (!found) return button(deck, app.isLoading() ? 'Loading…' : 'Not loaded', true);
        const notes = [count(found.cards.length)];
        if (found.added.length) notes.push(`${found.added.length} added`);
        if (found.removed.length) notes.push(`${found.removed.length} removed`);
        return button(deck, notes.join(', '));
      })]),
    );
    if (!$('deck-list').children.length) $('deck-list').append(element('li', 'no-words', 'The decks could not be loaded.'));
    $('deck-list').scrollTop = scrolled;
    if (focused) [...$('deck-list').querySelectorAll('button')].find((el) => el.dataset.deck === focused)?.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------- the words of a deck

  /** What was added by hand comes first, the latest on top. The words of the file follow by name. */
  function renderWords() {
    const { cards, added, removed } = words();
    if (!removed.length) showsRemoved = false;
    const isAdded = new Set(added);
    let list = [...removed].sort((a, b) => byName.compare(a.name, b.name));
    if (!showsRemoved) {
      list = [...added].reverse().concat(cards.filter((card) => !isAdded.has(card)).sort((a, b) => byName.compare(a.name, b.name)));
    }
    rows = list.map((card) => wordRow(card, isAdded.has(card)));
    const scrolled = $('words').scrollTop;
    $('words').replaceChildren(...rows.map((row) => row.item));
    $('words').setAttribute('aria-label', showsRemoved ? 'Removed words' : 'Words in this deck');
    search();
    $('words').scrollTop = scrolled;
    showCounts(removed.length);
  }

  function showCounts(removed) {
    $('word-search').placeholder = `Search ${count(rows.length)}`;
    $('show-removed').hidden = !removed;
    $('show-removed').textContent = showsRemoved ? 'Back to words' : `Removed (${removed})`;
  }

  function wordRow(card, isAdded) {
    const { name, detail } = card;
    const item = element('li', 'word-row', '');
    const text = element('div', 'word-text', '');
    text.append(element('span', 'word-name', name));
    if (detail) text.append(' ', element('span', 'word-detail', detail));
    const button = element('button', showsRemoved ? 'btn plain put-back' : 'word-remove', showsRemoved ? 'Put back' : '');
    button.type = 'button';
    button.setAttribute('aria-label', `${showsRemoved ? 'Put back' : 'Remove'} ${name}`);
    const row = { item, text: searchText(`${name} ${detail ?? ''}`), card };
    if (!showsRemoved) button.insertAdjacentHTML('afterbegin', BIN);
    button.addEventListener('click', () => {
      if (isGuarded()) return;
      guard();
      if (showsRemoved) restore(row);
      else remove(row);
    });
    item.append(text);
    if (photoUi && !showsRemoved && (isAdded || photos.has(deckId, name))) {
      const photo = photoUi.rowButton(deckId, name);
      row.showPhoto = photo.showPhoto;
      item.append(photo.button);
    }
    item.append(button);
    return row;
  }

  function search() {
    const query = $('word-search').value;
    let found = 0;
    for (const { item, text } of rows) {
      const isFound = matches(text, query);
      if (item.hidden === isFound) item.hidden = !isFound;
      if (isFound) found++;
    }
    let text = '';
    if (rows.length && !found) text = `Nothing found for “${query.trim()}”.`;
    else if (!rows.length && isOwnDeck(deckId)) text = 'No words yet. Add the first one!';
    else if (!rows.length) text = 'Every word of this deck is removed.';
    $('no-words').textContent = text;
    $('no-words').hidden = !text;
    return found;
  }

  /** Takes one row out without drawing the others again, so the list stays where it is. */
  function dropRow(row) {
    const shown = rows.filter((other) => !other.item.hidden);
    const at = shown.indexOf(row);
    const next = shown[at + 1] ?? shown[at - 1];
    const hadFocus = row.item.contains(document.activeElement);
    rows = rows.filter((other) => other !== row);
    row.item.remove();
    search();
    if (hadFocus) (next?.item.querySelector('button') ?? $('edit-title')).focus({ preventScroll: true });
  }

  function remove(row) {
    const { undo } = store.change(removeWord, deckId, app.fileCards(deckId), row.card.name);
    if (undo) undos.push({ ...undo, photo: photos.take(deckId, row.card.name) }); // its photo comes back with it
    dropRow(row);
    showCounts(words()?.removed.length ?? 0);
    if (undo) say(`Removed “${row.card.name}”.`, true);
    changed();
  }

  function restore(row) {
    store.change(putBack, deckId, { card: row.card });
    say(`“${row.card.name}” is back in the deck.`);
    dropRow(row);
    const { removed } = words();
    if (removed.length) showCounts(removed.length);
    else renderWords(); // nothing left to put back
    if (!removed.length) $('edit-title').focus({ preventScroll: true });
    changed();
  }

  /** `photo` is one, or null, or a promise of that. */
  async function savePhoto(id, name, photo) {
    const blob = await photo;
    if (!blob) return;
    const problem = photoUi ? await photoUi.save(id, name, blob) : await photos.save(id, name, blob);
    if (id !== deckId) return;
    if (problem) say(`“${name}” is in the deck, but its photo could not be saved: ${PROBLEMS[problem]}.`);
    else rows.find((row) => row.card.name === name)?.showPhoto?.();
  }

  $('undo').addEventListener('click', () => {
    const undo = undos.pop();
    if (!undo) return;
    store.change(putBack, deckId, undo);
    savePhoto(deckId, undo.card.name, undo.photo);
    renderWords();
    const before = undos.at(-1);
    // The one removed before it can be undone next.
    say(`“${undo.card.name}” is back.${before ? ` Removed before: “${before.card.name}”.` : ''}`, Boolean(before));
    const row = rows.find((other) => other.card.name === undo.card.name);
    row?.item.scrollIntoView({ block: 'nearest' });
    if (!before) (row?.item.querySelector('button') ?? $('edit-title')).focus({ preventScroll: true });
    changed();
  });

  function say(text, canUndo = false) {
    $('edit-status').textContent = text;
    $('undo').hidden = !canUndo;
    $('edit-message').classList.toggle('is-empty', !text);
  }

  $('word-form').addEventListener('input', () => {
    if (!undos.length) say(''); // it was about the word before
  });
  $('word-search').addEventListener('input', () => {
    search();
    $('words').scrollTop = 0;
  });
  $('word-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) event.target.blur(); // closes the keyboard
  });
  $('show-removed').addEventListener('click', () => {
    showsRemoved = !showsRemoved;
    undos = [];
    say('');
    $('word-search').value = '';
    guard();
    renderWords();
    $('words').scrollTop = 0;
  });

  // The focus stays in the form, so the keyboard stays open for the next word.
  $('word-add').addEventListener('pointerdown', (event) => {
    if ($('word-form').contains(document.activeElement)) event.preventDefault();
  });
  $('word-add').addEventListener('mousedown', (event) => event.preventDefault());

  $('word-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (photoUi?.isBusy()) {
      say('The photo is not ready yet. Try again in a moment.');
      return;
    }
    const { result, name } = store.change(addWord, deckId, app.fileCards(deckId), $('word-name').value, $('word-detail').value);
    if (result === 'gone') return;
    if (result === 'blank' || result === 'double') {
      undos = [];
      say(result === 'blank' ? 'Type a word first.' : `“${name}” is already in this deck.`);
      $('word-name').focus();
      return;
    }
    if (result === 'added') app.wordAdded(deckId, name);
    const photo = photoUi?.chosen();
    if (photo) savePhoto(deckId, name, photo);
    else if (result === 'added' && photos.has(deckId, name)) photos.take(deckId, name); // left over from an earlier word
    undos = [];
    $('word-form').reset();
    showsRemoved = false;
    if (!matches(searchText(name), $('word-search').value)) $('word-search').value = '';
    renderWords();
    const row = rows.find((other) => other.card.name === name);
    row.item.scrollIntoView({ block: 'nearest' });
    row.item.classList.add('is-new');
    const message = result === 'added' ? `Added “${name}”.` : `“${name}” was removed before. It is back now.`;
    say(message);
    if (photo) photoUi.used(message);
    $('word-name').focus({ preventScroll: true });
    changed();
  });

  // -------------------------------------------------------------- making, naming and deleting a deck

  let renames = false;

  function openName(isRename) {
    renames = isRename;
    $('name-title').textContent = isRename ? 'Rename deck' : 'New deck';
    $('name-done').textContent = isRename ? 'Rename' : 'Make deck';
    $('deck-name').value = isRename ? nameOf(deckId) : '';
    $('name-problem').textContent = '';
    app.openDialog('name-dialog');
    $('deck-name').select();
  }

  $('deck-new').addEventListener('click', () => { if (!isGuarded()) openName(false); });
  $('deck-rename').addEventListener('click', () => { if (!isGuarded()) openName(true); });

  $('name-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('deck-name').value;
    const { problem, id } = renames
      ? store.change(renameDeck, deckId, name, fileNames())
      : store.change(newDeck, name, fileNames());
    if (problem) {
      $('name-problem').textContent = problem === 'blank' ? 'Type a name first.' : 'There is already a deck with this name.';
      $('deck-name').focus();
      return;
    }
    $('name-dialog').close();
    if (renames) render();
    else showPage(id, $('word-name')); // ready for the first word
    changed();
  });

  $('deck-delete').addEventListener('click', () => {
    if (isGuarded()) return;
    const n = words().cards.length;
    $('delete-name').textContent = nameOf(deckId);
    $('delete-count').textContent = n ? ` with ${n === 1 ? 'its 1 word' : `its ${n} words`}` : '';
    app.openDialog('delete-dialog');
  });
  $('delete-yes').addEventListener('click', () => {
    const id = deckId;
    const name = nameOf(id);
    $('delete-dialog').close();
    if (!isOwnDeck(id)) return;
    store.change(deleteDeck, id);
    app.deckDeleted(id);
    photos.removeDeck(id);
    showPage(null);
    say(`Deleted “${name}”.`);
    changed();
  });

  // -------------------------------------------------------------- sharing a deck

  /** Adds a shared deck and opens it. Null, with nothing changed, if there is no room for it. */
  function addShared(rawName, cards) {
    const wasSaved = store.isSaved();
    const { id, name } = store.change(addDeck, rawName, cards, fileNames());
    if (wasSaved && !store.isSaved()) {
      store.change(deleteDeck, id); // what was there before does fit
      return null;
    }
    showPage(id);
    changed();
    return { id, name };
  }

  const shares = hasShareParts();
  if (shares) {
    createShareUi({
      photos,
      openDialog: app.openDialog,
      say: sayNew,
      deck: () => (deckId !== null && isOwnDeck(deckId) && words() ? { id: deckId, name: nameOf(deckId), cards: words().cards } : null),
      add: addShared,
      hasWord: (id, name) => Boolean(wordsOf(store.load(), id)?.cards.some((card) => card.name === name)),
      refresh: renderWords,
    });
  }

  // -------------------------------------------------------------- the screen

  $('edit-decks').addEventListener('click', () => open());
  $('edit-back').addEventListener('click', () => {
    if (back()) return;
    app.goHome();
    $('edit-decks').focus({ preventScroll: true });
  });

  for (const [id, limit] of [['word-name', LIMITS.word], ['word-detail', LIMITS.detail], ['deck-name', LIMITS.deck]]) {
    $(id).maxLength = limit;
  }

  // The keyboard covers a part of the page and most browsers say so only here. Nothing is drawn
  // again when that changes or the phone turns, so typed text stays.
  const seen = window.visualViewport;
  function fitScreen() {
    const isZoomed = seen && seen.scale > 1.01;
    const height = seen && !isZoomed ? seen.height : window.innerHeight;
    $('edit').style.setProperty('--height', `${height}px`);
    $('edit').style.setProperty('--top', `${seen && !isZoomed ? seen.offsetTop : 0}px`);
    $('edit').classList.toggle('is-short', height < (window.innerWidth <= 560 ? SHORT_IF_NARROW : SHORT));
  }
  for (const type of ['resize', 'scroll']) seen?.addEventListener(type, fitScreen);
  window.addEventListener('resize', fitScreen);
  fitScreen();

  return {
    open,
    back,
    /** True while something typed or a photo would be lost if the app was closed. */
    isBusy: () => Boolean($('word-name').value || $('word-detail').value || photoUi?.chosen() || photoUi?.isWorking()),
    /** Shows changes from elsewhere: decks that have loaded, or another window. */
    refresh() {
      if ($('edit').hidden) return;
      if (deckId !== null && !words()) {
        $('delete-dialog').close();
        $('name-dialog').close();
        showPage(null); // deleted
      } else {
        render();
      }
    },
  };
}
