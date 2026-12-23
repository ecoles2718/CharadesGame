// The screen on which a deck is chosen: a button on home in the place of the list of the browser, and the dialog
// that it opens. The choice itself stays in that list, which is hidden.
import { $, element, now } from './dom.js';
import { groupDecks, leftText, surpriseOf } from './groups.js';
import { MIX } from './mix.js';

// A double tap on the button must not also choose the deck that came under the finger.
const TAP_GUARD_MS = 400;

/** False if an old copy of index.html was cached: then the list of the browser is used. */
export const hasPicker = () => ['deck-open', 'picker', 'picker-tabs', 'picker-decks'].every($);

/**
 * What it needs from the app:
 * - decks(): all decks { id, name, group, tag }; builtIn(): those of them that come with the game
 * - countOf(deckId): { left, total } words, or null if it is not loaded; isLoading()
 * - openDialog(id); openMix(): opens the dialog for a mix, or null
 * - choose(deckId)
 */
export function createPickerUi(app) {
  const list = $('deck');
  const button = $('deck-open');
  const dialog = $('picker');
  const tabs = $('picker-tabs');
  const panel = $('picker-decks');
  const sideways = window.matchMedia('(orientation: landscape) and (min-width: 561px)'); // as in style.css
  let group = null; // the name of the group that is shown
  let shown = ''; // which decks there were when the dialog was drawn
  let cards = []; // { id, el, noteEl } for each deck shown
  let openedAt = -Infinity;

  list.hidden = true;
  button.hidden = false;
  document.querySelector('label[for="deck"]').htmlFor = 'deck-open';

  function open() {
    const groups = groupDecks(app.decks());
    if (!groups.length) return;
    group = (groups.find(({ decks }) => decks.some((deck) => deck.id === list.value)) ?? groups[0]).name;
    $('picker-mix').hidden = !app.openMix;
    $('picker-mix').textContent = list.value === MIX ? list.selectedOptions[0].text : 'Mix decks';
    $('picker-mix').classList.toggle('is-chosen', list.value === MIX);
    $('picker-status').textContent = '';
    drawTabs(groups);
    openedAt = now();
    app.openDialog('picker');
    drawDecks();
    const chosen = cards.find((card) => card.id === list.value)?.el ?? tabs.querySelector('[aria-selected="true"]');
    chosen.focus({ preventScroll: true });
    chosen.scrollIntoView({ block: 'nearest' });
  }

  const signature = () => JSON.stringify(app.decks().map(({ id, name, group: of }) => [id, name, of]));

  function drawTabs(groups) {
    shown = signature();
    tabs.setAttribute('aria-orientation', sideways.matches ? 'vertical' : 'horizontal');
    tabs.replaceChildren(...groups.map(({ name }, i) => {
      const tab = element('button', 'picker-tab', name || 'Other decks');
      Object.assign(tab, { type: 'button', id: `picker-tab-${i}` });
      tab.dataset.group = name;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', 'picker-decks');
      tab.addEventListener('click', () => showGroup(name));
      return tab;
    }));
    markTab();
  }

  function markTab() {
    for (const tab of tabs.children) {
      const isOn = tab.dataset.group === group;
      tab.setAttribute('aria-selected', String(isOn));
      tab.tabIndex = isOn ? 0 : -1;
      if (!isOn) continue;
      panel.setAttribute('aria-labelledby', tab.id);
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function showGroup(name) {
    group = name;
    markTab();
    drawDecks();
    panel.scrollTop = 0;
  }

  function drawDecks() {
    const decks = groupDecks(app.decks()).find(({ name }) => name === group)?.decks ?? [];
    cards = decks.map(({ id, name, tag }) => {
      const el = element('button', 'deck-button picker-deck', '');
      el.type = 'button';
      if (id === list.value) el.setAttribute('aria-current', 'true');
      const noteEl = element('span', 'deck-note', '');
      el.append(element('span', 'deck-name', name), ' ');
      if (typeof tag === 'string' && tag) el.append(element('span', 'deck-tag', tag), ' ');
      el.append(noteEl);
      el.addEventListener('click', () => { if (now() - openedAt > TAP_GUARD_MS) choose(id); });
      return { id, el, noteEl };
    });
    panel.replaceChildren(...cards.map(({ el }) => el));
    showCounts();
  }

  function showCounts() {
    for (const { id, el, noteEl } of cards) {
      const count = app.countOf(id);
      let text = app.isLoading() ? 'Loading…' : 'Not loaded';
      if (count) text = leftText(count);
      if (noteEl.textContent !== text) noteEl.textContent = text;
    }
  }

  function choose(id) {
    dialog.close();
    app.choose(id);
  }

  tabs.addEventListener('keydown', (event) => {
    const all = [...tabs.children];
    const at = all.indexOf(document.activeElement);
    const to = {
      ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1,
    }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    const tab = all[(to + all.length) % all.length];
    tab.focus();
    showGroup(tab.dataset.group);
  });

  button.addEventListener('click', open);
  $('picker-surprise').addEventListener('click', () => {
    if (now() - openedAt < TAP_GUARD_MS) return;
    const deck = surpriseOf(app.builtIn(), list.value, (id) => app.countOf(id)?.left ?? 0);
    if (deck) choose(deck.id);
    else $('picker-status').textContent = 'No other deck has words left.';
  });
  $('picker-mix').addEventListener('click', () => {
    dialog.close();
    app.openMix();
  });

  return {
    /** Called when the chosen deck or the decks change, and while they are loading. */
    update() {
      $('deck-open-name').textContent = list.selectedOptions[0]?.text ?? '';
      button.disabled = list.disabled;
      if (!dialog.open) return;
      if (shown === signature()) {
        showCounts(); // nothing is drawn again under a finger
        return;
      }
      const groups = groupDecks(app.decks()); // changed in another window
      if (!groups.some(({ name }) => name === group)) group = groups[0].name;
      drawTabs(groups);
      drawDecks();
      if (!dialog.contains(document.activeElement)) tabs.querySelector('[aria-selected="true"]').focus();
    },
  };
}
