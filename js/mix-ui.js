// The dialog in which the decks of a mix are chosen. The rules live in mix.js.
import { groupDecks } from './groups.js';
import { MIN_DECKS, cleanMix } from './mix.js';

const $ = (id) => document.getElementById(id);
const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });

/** False if an old copy of index.html was cached: then only one deck at a time can be played. */
export const hasMixDialog = () => Boolean($('mix-dialog') && $('edit-mix'));

/**
 * What it needs from the app:
 * - decks(): all decks { id, name, group }; savedMix(): the ids of the mix so far, or null
 * - wordsLeft(deckId): the keys of its words that can still come up, or null if it is not loaded; isLoading()
 * - openDialog(id)
 * - choose(ids): called when a mix is made or changed
 */
export function createMixUi(app) {
  const form = $('mix-form');
  let rows = []; // { id, label, box, countEl, words } for each deck

  function open() {
    const mix = app.savedMix() ?? [];
    const rowOf = ({ id, name }) => {
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: mix.includes(id) });
      const countEl = element('span', 'mix-left', '');
      const label = element('label', 'mix-deck', '');
      label.append(box, element('span', 'mix-name', name), ' ', countEl);
      return { id, label, box, countEl };
    };
    rows = [];
    form.replaceChildren(...groupDecks(app.decks()).flatMap(({ name, decks }) => {
      const some = decks.map(rowOf);
      rows.push(...some);
      const labels = some.map((row) => row.label);
      if (!name) return labels;
      const group = element('div', 'mix-group', '');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', name);
      group.append(element('h3', 'group-name', name), ...labels);
      return [group];
    }));
    if (rows.length) rows[0].box.autofocus = true; // else the dialog gives the focus to the list as a whole
    showCounts();
    app.openDialog('mix-dialog');
    form.scrollTop = 0;
  }

  function showCounts() {
    for (const row of rows) {
      row.words = app.wordsLeft(row.id);
      if (row.words) row.countEl.textContent = `${row.words.length} left`;
      else row.countEl.textContent = app.isLoading() ? 'Loading…' : 'Not loaded';
    }
    showStatus();
  }

  function showStatus() {
    const ticked = rows.filter((row) => row.box.checked);
    const isEnough = ticked.length >= MIN_DECKS;
    $('mix-done').disabled = !isEnough;
    let text = `Choose at least ${MIN_DECKS} decks.`;
    if (isEnough) {
      text = `${ticked.length} decks`;
      // A word that is in several of the decks counts once, as it comes up once.
      if (ticked.every((row) => row.words)) text += `, ${new Set(ticked.flatMap((row) => row.words)).size} words left`;
    }
    if ($('mix-status').textContent !== text) $('mix-status').textContent = text;
  }

  form.addEventListener('change', showStatus);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const mix = cleanMix(rows.filter((row) => row.box.checked).map((row) => row.id));
    if (!mix) return;
    app.choose(mix);
    $('mix-dialog').close();
  });
  $('edit-mix').addEventListener('click', open);

  return {
    open,
    /** Called when the chosen deck changes, and while the decks are loading. */
    update(isMix) {
      $('edit-mix').hidden = !isMix;
      if ($('mix-dialog').open) showCounts();
    },
  };
}
