// The rules for playing several decks at once. No DOM and no saved data.
import { shuffle } from './engine.js';
import { familyOf, wordKey } from './words.js';

/** The choice "a mix" in the deck list and in the settings, where a deck has its id. No deck may have this id. */
export const MIX = 'mix';
export const MIN_DECKS = 2;

/** A saved or ticked list of deck ids without repeats, or null if it is no mix. With `known`, only those ids count. */
export function cleanMix(raw, known) {
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw)].filter((id) => typeof id === 'string' && id && (!known || known.includes(id)));
  return ids.length >= MIN_DECKS ? ids : null;
}

/** Does this game, with its `deckIds`, have more than one deck? */
export const isMix = (game) => game?.deckIds.length > 1;

/**
 * What the high scores of a game are kept under: the id of its deck, or for a mix something like
 * "mix:dnd+movies", the same in whatever order the decks were chosen.
 */
export function gameKey(deckIds) {
  const ids = [...new Set(deckIds)].sort();
  return ids.length === 1 ? ids[0] : `mix:${ids.map(encodeURIComponent).join('+')}`;
}

/** Is this the key of a mix with that deck in it? */
export const isMixWith = (key, deckId) => key.startsWith('mix:')
  && key.slice(4).split('+').includes(encodeURIComponent(deckId));

/**
 * Shuffles the cards of one or more decks. Each next card comes from a random deck of those that have cards
 * left, so a big deck does not drown a small one. A name that is in several decks comes up once, and if a deck
 * of the same family has it with small text, it comes with that.
 */
export function drawEvenly(cards, random = Math.random) {
  const byDeck = new Map();
  for (const card of cards) {
    if (!byDeck.has(card.deckId)) byDeck.set(card.deckId, []);
    byDeck.get(card.deckId).push(card);
  }
  let piles = [...byDeck.values()].map((pile) => shuffle(pile, random));
  const withDetail = new Map(cards.filter((card) => card.detail).map((card) => [`${card.deckId} ${wordKey(card.name)}`, card]));
  const best = (card) => (card.detail ? card : familyOf(card.deckId)
    .map((deckId) => withDetail.get(`${deckId} ${wordKey(card.name)}`)).find(Boolean) ?? card);
  const used = new Set();
  const drawn = [];
  while (piles.length) {
    const pile = piles[Math.floor(random() * piles.length)];
    let card = pile.shift();
    while (card && used.has(wordKey(card.name))) card = pile.shift();
    if (card) {
      used.add(wordKey(card.name));
      drawn.push(best(card));
    }
    if (!pile.length) piles = piles.filter((other) => other !== pile);
  }
  return drawn;
}
