// The screen after a round: the score, and the recap of its words, where a wrong mark can be fixed.
import { ratingPill } from './card-view.js';
import { $, element } from './dom.js';
import { isMix } from './mix.js';
import { keyOf } from './words.js';

// The recap of a round has an entry for every word shown: { card, mark, miss }. `mark` is one of these, and `miss`
// is the mark that the word has if it is not correct.
const MARKS = {
  correct: ['Correct', 'is-correct'],
  skip: ['Skipped', 'is-skip'],
  null: ['Time ran out', 'is-time'],
};

export const isMissed = (entry) => entry.mark !== 'correct';

/**
 * What it needs from the app:
 * - store: comes from createStore(); ratings: comes from createRatings()
 * - pictureOf(card): a promise of the address of its picture, or of null
 * - cardsLeft(game): the cards that can still come up
 * - canChange(): false if a tap is not meant for a mark
 * - show(): shows this screen
 * - scoreChanged(turn, score): called at the end of the round, and after each corrected mark
 */
export function createResultsUi({ store, ratings, ...app }) {
  let round = null;
  let before = null; // the records this round had to beat

  /** `shown` is { game, turn, recap, reason }: what was played, and why it ended. `turn` is null outside a match. */
  function show(shown) {
    round = shown;
    before = store.getRecords(round.game.key, round.game.seconds);
    $('again').textContent = 'Play Again';
    if ($('result-board')) $('result-board').hidden = round.turn === null; // missing only if an old copy of index.html was cached
    $('results').classList.toggle('in-match', round.turn !== null);
    saveAndShowScore();
    $('recap').replaceChildren(...round.recap.map(recapItem));
    ($('recap-panel') ?? $('recap')).hidden = !round.recap.length; // no panel only if an old copy of index.html was cached
    announceMark('');
    app.show();
    $('recap').scrollTop = 0;
    $('result-message').focus({ preventScroll: true });
  }

  /** Works out the whole result from the marks, so it can run again after each change of a mark. */
  function saveAndShowScore() {
    const { game, turn, recap, reason } = round;
    const score = recap.filter((entry) => entry.mark === 'correct').length;
    const { best, bestEver } = store.submitScore(game.key, game.seconds, score, before);
    const isHigh = best === 'new';
    let message = "Incredible! You're a star! 🌟\nYour amazing score is:";
    if (isHigh) message = 'NEW HIGH SCORE!';
    else if (score === 0) message = 'A valiant effort!\nYour score was:';
    else if (score < 10) message = 'Nice one!\nYour final score is:';
    else if (score < 20) message = 'Wow, great job!\nYour score:';
    $('result-message').textContent = message;
    $('result-score').textContent = String(score);
    const notes = [];
    if (best === 'first') notes.push(`First high score for ${game.nameInText} at ${game.seconds} seconds.`);
    else if (!best && before.best) notes.push(`Score to beat: ${before.best}`);
    if (bestEver && before.bestEver) notes.push('Your best ever!');
    const left = new Set(app.cardsLeft(game).map(keyOf));
    if (!left.size) notes.push(`That's every word in this ${isMix(game) ? 'mix' : 'deck'}!`);
    else if (reason === 'words') notes.push(wordsLeftNote(left));
    $('result-note').textContent = notes.join('\n');
    $('results').classList.toggle('is-high', isHigh);
    app.scoreChanged(turn, score);
    return score;
  }

  /** Every word was shown. Those left were skipped, or a mix has another word of the same name in a second deck. */
  function wordsLeftNote(left) {
    const skipped = new Set(round.recap.filter(isMissed).map((entry) => keyOf(entry.card)));
    const isOne = left.size === 1;
    if ([...left].every((key) => skipped.has(key))) {
      return isOne ? 'Only the word you skipped is left.' : `Only the ${left.size} words you skipped are left.`;
    }
    return isOne ? 'Only 1 word is left.' : `Only ${left.size} words are left.`;
  }

  function recapItem(entry) {
    const { name, detail, deckId } = entry.card;
    const row = element('button', 'recap-item', '');
    row.type = 'button';
    app.pictureOf(entry.card).then((url) => {
      if (!url) return;
      const image = Object.assign(element('img', 'recap-picture', ''), { alt: '', decoding: 'async', draggable: false });
      image.onerror = () => {
        image.remove();
        row.classList.remove('has-picture');
      };
      image.src = url;
      row.prepend(image);
      row.classList.add('has-picture');
    });
    row.append(element('span', 'recap-word', name));
    const rating = ratings.get(deckId, name);
    if (detail || rating) row.append(element('span', 'recap-detail', detail ?? ''));
    if (rating) row.lastChild.prepend(ratingPill(rating));
    const markEl = element('span', '', '');
    row.append(markEl);
    const showMark = () => {
      const [label, colour] = MARKS[entry.mark];
      markEl.textContent = label;
      markEl.className = `recap-mark ${colour}${entry.miss ? '' : ' was-time'}`;
      return label;
    };
    showMark();
    row.addEventListener('click', () => {
      if (!app.canChange()) return;
      entry.mark = entry.mark === 'correct' ? entry.miss : 'correct';
      if (entry.mark === 'correct') store.markSeen(deckId, name);
      else store.unmarkSeen(deckId, name);
      const label = showMark();
      announceMark(`${name}: ${label}. Score: ${saveAndShowScore()}`);
    });
    const item = element('li', '', '');
    item.append(row);
    return item;
  }

  function announceMark(text) {
    const status = $('recap-status');
    if (status) status.textContent = text; // missing only if an old copy of index.html was cached
  }

  return { show };
}
