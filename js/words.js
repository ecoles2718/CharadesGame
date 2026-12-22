// How words are compared, and which decks share them. No DOM and no saved data.

/** Two names with the same key are the same word. */
export const wordKey = (name) => name.normalize().toLowerCase().replaceAll('’', "'");

/** `x` and `claude-x` are a pair: a word seen in one counts as seen in the other. */
const BIGGER = 'claude-';
export const partnerOf = (deckId) => (deckId.startsWith(BIGGER) ? deckId.slice(BIGGER.length) : BIGGER + deckId);

/** Moves the cards that `isLate` picks to the end; the order is otherwise kept. */
export const putLast = (cards, isLate) => [...cards.filter((card) => !isLate(card)), ...cards.filter(isLate)];
