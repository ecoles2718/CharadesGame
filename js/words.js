// How words are compared, and which decks share them. No DOM and no saved data.

/** Two names with the same key are the same word. */
export const wordKey = (name) => name.normalize().toLowerCase().replaceAll('’', "'");
export const keyOf = (card) => wordKey(card.name);

export const LEVELS = ['easy', 'medium', 'hard'];
const BIGGER = 'claude-';
/** The films of Claude Movies again, with the director as small text. */
export const DIRECTORS_DECK = 'claude-movies-directors';
const LEVEL_AT_END = new RegExp(`-(${LEVELS.join('|')})$`);

/**
 * `x`, `claude-x` and `claude-x-easy`, `-medium` and `-hard` are a family: a word seen in one counts as seen in all.
 * The deck with directors is in the family of the movies.
 */
export function familyOf(deckId) {
  if (deckId === DIRECTORS_DECK) return familyOf('movies');
  const original = deckId.startsWith(BIGGER) ? deckId.slice(BIGGER.length).replace(LEVEL_AT_END, '') : deckId;
  const bigger = BIGGER + original;
  const more = original === 'movies' ? [DIRECTORS_DECK] : [];
  return [original, bigger, ...LEVELS.map((level) => `${bigger}-${level}`), ...more];
}

/**
 * The cards of a big deck that are in one of its level decks. `levels` comes from its file in decks/levels/,
 * read as a deck: the small text of a word is its level, or two of them, such as "easy medium".
 */
export function ofLevel(cards, levels, level) {
  const keys = new Set(levels.filter(({ detail }) => detail?.split(/\s+/).includes(level)).map(({ name }) => wordKey(name)));
  return cards.filter(({ name }) => keys.has(wordKey(name)));
}

/** Moves the cards that `isLate` picks to the end. `arrange` orders each of the two parts. */
export const putLast = (cards, isLate, arrange = (part) => part) => [
  ...arrange(cards.filter((card) => !isLate(card))),
  ...arrange(cards.filter(isLate)),
];
