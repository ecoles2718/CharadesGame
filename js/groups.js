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

/** What a deck says about its words that can still come up. */
export function leftText({ left, total }) {
  if (!total) return 'No words yet';
  return left ? `${left} left` : 'All done';
}

/** A random deck with words left, other than the present one, or null. `leftOf(deckId)` gives how many it has. */
export function surpriseOf(decks, presentId, leftOf, random = Math.random) {
  const good = decks.filter(({ id }) => id !== presentId && leftOf(id) > 0);
  return good[Math.floor(random() * good.length)] ?? null;
}

/** How to play these decks: the rule they all have, or '' if there is none or it is not the same for all. */
export function howOf(decks) {
  const rules = new Set(decks.map((deck) => textOf(deck.how)));
  return rules.size === 1 ? [...rules][0] : '';
}

/** The rule on the card of a deck without one, in a mix with decks that have one. */
export const NORMAL_TAG = 'Act or describe';

/**
 * What the cards say in a mix: a Map of deck id to { name, rule }. `rule` is the short tag of the deck, or '' if
 * all decks are played the same way. Nothing for one deck.
 */
export function labelsOf(decks) {
  if (decks.length < 2) return new Map();
  const isSame = new Set(decks.map((deck) => textOf(deck.how))).size === 1;
  const ruleOf = (deck) => textOf(deck.tag) || textOf(deck.how) || NORMAL_TAG;
  return new Map(decks.map((deck) => [deck.id, { name: deck.name, rule: isSame ? '' : ruleOf(deck) }]));
}
