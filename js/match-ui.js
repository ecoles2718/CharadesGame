// The screens of a match: setting it up, handing over the phone, the running score and the winner.
// The rules live in match.js, and the turns themselves are normal rounds, played by app.js.
import {
  createMatchStore, currentTurn, isOver, newMatch, newWordsFirst, playerOf, rematch, roundOf, scoresOf, totals,
  winnerOf, withScore, withShown,
} from './match.js';

const $ = (id) => document.getElementById(id);
const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });

/** False if an old copy of index.html was cached: then there are no matches, only normal rounds. */
export const hasMatchScreens = () => Boolean($('match') && $('turn') && $('winner') && $('match-dialog'));

/**
 * What it needs from the app:
 * - chosenGame(), and gameOf(deckIds, seconds), which is null if none of the decks exists (any more)
 * - deckState(game): 'ready', 'loading' or 'failed'; loadDecks() tries again
 * - show(view), openDialog(id), goHome()
 * - isMeantTap(): false just after a screen appeared, when a tap was meant for the one before
 * - startTurn(game, turn): plays a round that belongs to the match
 * A match keeps going when a deck is deleted, as long as one of its decks is left.
 */
export function createMatchUi(storage, app) {
  const store = createMatchStore(storage);
  let ended = null; // the match on the last screen: no longer saved, but it can be played again

  function player(match, index, isOn = false) {
    const item = element('span', isOn ? 'player is-on' : 'player', '');
    item.append(element('span', 'player-name', match.names[index]), ' ', element('b', '', String(totals(match)[index])));
    return item;
  }

  const showBoard = (el, match, on) => el.replaceChildren(player(match, 0, on === 0), ' ', player(match, 1, on === 1));

  // -------------------------------------------------------------- home

  /** Called whenever home appears or the decks change. Until the whole deck list is here, `hasDecks` is false. */
  function update(hasDecks) {
    let match = store.getMatch();
    const game = match && hasDecks ? app.gameOf(match.deckIds, match.seconds) : null;
    if (match && hasDecks && !game) {
      store.setMatch(null); // its decks are gone
      match = null;
    }
    const chosen = hasDecks && app.chosenGame();
    $('match').hidden = false;
    $('match').disabled = !chosen || app.deckState(chosen) !== 'ready';
    $('continue').hidden = !game;
    $('home').classList.toggle('has-match', Boolean(game));
    if (!game) return;
    const [a, b] = totals(match);
    $('continue-score').replaceChildren(
      element('span', 'player-name', match.names[0]),
      element('span', 'continue-points', ` ${a} – ${b} `),
      element('span', 'player-name', match.names[1]),
    );
    updateTurnStart(app.deckState(game));
  }

  // -------------------------------------------------------------- setting up

  function openSetup() {
    const { names, turns } = store.getSetup();
    const { nameInText, seconds } = app.chosenGame();
    names.forEach((value, i) => { $(`name-${i + 1}`).value = value; });
    for (const radio of document.querySelectorAll('input[name="turns"]')) radio.checked = Number(radio.value) === turns;
    $('match-deck').textContent = nameInText;
    $('match-seconds').textContent = String(seconds);
    app.openDialog('match-dialog');
  }

  $('match').addEventListener('click', () => {
    const match = store.getMatch();
    if (!match) {
      openSetup();
      return;
    }
    $('new-match-names').textContent = match.names.join(' and ');
    $('new-match-score').textContent = totals(match).join(' – ');
    app.openDialog('new-match-dialog');
  });
  $('new-match-yes').addEventListener('click', () => {
    $('new-match-dialog').close();
    openSetup();
  });

  $('name-1').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault(); // the match does not start before the second name
    $('name-2').focus();
  });

  $('match-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const setup = {
      names: [$('name-1').value, $('name-2').value],
      turns: Number(document.querySelector('input[name="turns"]:checked').value),
    };
    const { deckIds, seconds } = app.chosenGame();
    $('match-dialog').close();
    store.setSetup(setup);
    store.setMatch(newMatch({ ...setup, deckIds, seconds }));
    showNext();
  });

  // -------------------------------------------------------------- handing over the phone

  /** The next turn, or the winner after the last one. */
  function showNext() {
    const match = store.getMatch();
    const game = match && app.gameOf(match.deckIds, match.seconds);
    if (match && isOver(match)) {
      showWinner(match);
    } else if (!game) { // changed in another window
      app.goHome();
    } else {
      const name = match.names[playerOf(match)];
      $('turn-count').textContent = `Turn ${roundOf(match)} of ${match.turns}`;
      $('turn-game').textContent = `${game.name}, ${game.seconds} seconds`;
      if ($('turn-how')) $('turn-how').textContent = game.how; // missing only if an old copy of index.html was cached
      setBigName($('turn-name'), `${name}'s turn`);
      showBoard($('turn-board'), match, playerOf(match));
      updateTurnStart(app.deckState(game));
      app.show('turn');
      $('turn-name').focus({ preventScroll: true });
    }
  }

  /** The style sheet makes a short text bigger than a long one. */
  function setBigName(el, text) {
    el.textContent = text;
    el.style.setProperty('--length', String(Math.max(8, [...text].length)));
  }

  function updateTurnStart(state) {
    const button = $('turn-start');
    button.disabled = state === 'loading';
    button.textContent = { ready: 'Start', loading: 'Loading…', failed: 'Try again' }[state];
    $('turn-status').textContent = state === 'failed' ? 'The words could not be loaded. Check your connection.' : '';
  }

  $('continue').addEventListener('click', showNext);
  $('turn-start').addEventListener('click', () => {
    if (!app.isMeantTap()) return;
    const match = store.getMatch();
    const game = match && app.gameOf(match.deckIds, match.seconds);
    if (!game) app.goHome(); // changed in another window
    else if (app.deckState(game) === 'failed') app.loadDecks();
    else app.startTurn(game, currentTurn(match));
  });

  // -------------------------------------------------------------- the winner

  function showWinner(match) {
    ended = match;
    store.setMatch(null);
    const winner = winnerOf(match);
    setBigName($('winner-name'), winner === null ? "It's a draw!" : `${match.names[winner]} wins!`);
    const cell = (tag, text, scope) => {
      const el = element(tag, '', text);
      if (scope) el.scope = scope;
      return el;
    };
    const head = element('tr', '', '');
    head.append(cell('td', ''), ...scoresOf(match, 0).map((_, i) => {
      const turn = cell('th', String(i + 1), 'col');
      turn.setAttribute('aria-label', `Turn ${i + 1}`);
      return turn;
    }), cell('th', 'Total', 'col'));
    const rows = match.names.map((name, i) => {
      const row = element('tr', i === winner ? 'is-winner' : '', '');
      const total = cell('td', '');
      total.className = 'total';
      total.append(element('b', '', String(totals(match)[i])));
      const label = cell('th', '', 'row');
      label.append(element('span', 'player-name', name));
      row.append(label, ...scoresOf(match, i).map((score) => cell('td', String(score))), total);
      return row;
    });
    $('winner-scores').replaceChildren(head, ...rows);
    app.show('winner');
    $('winner-name').focus({ preventScroll: true });
  }

  $('rematch').addEventListener('click', () => {
    if (!ended || !app.isMeantTap()) return;
    store.setMatch(rematch(ended));
    ended = null;
    showNext();
  });

  for (const id of ['turn-menu', 'winner-menu']) {
    $(id).addEventListener('click', () => {
      if (app.isMeantTap()) app.goHome();
    });
  }

  // -------------------------------------------------------------- during and after a turn

  // In all of these the match can be gone, if the app is also open in another window.
  return {
    update,
    showNext,
    /** Words that were not yet shown in the match first, ordered by `arrange`. */
    order(cards, arrange) {
      const match = store.getMatch();
      return match ? newWordsFirst(match, cards, arrange) : arrange(cards);
    },
    /** Saved at once, so the word stays out of the match even if the app is closed now. */
    wordShown(name) {
      const match = store.getMatch();
      if (match) store.setMatch(withShown(match, name));
    },
    /** Called at the end of a turn, and again after each corrected mark. */
    showScore(turn, score) {
      const saved = store.getMatch();
      if (!saved) return;
      const match = withScore(saved, turn, score);
      store.setMatch(match);
      showBoard($('result-board'), match);
      const next = element('span', 'next-name', isOver(match) ? 'See who won' : match.names[playerOf(match)]);
      $('again').replaceChildren(...(isOver(match) ? [next] : ['Next: ', next]));
    },
  };
}
