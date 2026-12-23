// How the decks are grouped in the menu, and which rule of play goes with them. No DOM.

export const OWN_GROUP = 'Your decks';

const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

/** [{ name, decks }] in the order in which the groups first appear. Decks without a group are in one with the name ''. */
export function groupDecks(decks) {
  const groups = new Map();
  for (const deck of decks) {
    const name = textOf(deck.group);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(deck);
  }
  return [...groups].map(([name, list]) => ({ name, decks: list }));
}

/** How to play these decks: the rule they all have, or '' if there is none or it is not the same for all. */
export function howOf(decks) {
  const rules = new Set(decks.map((deck) => textOf(deck.how)));
  return rules.size === 1 ? [...rules][0] : '';
}
