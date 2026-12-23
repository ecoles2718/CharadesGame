// Gets the pictures of the next cards ready, so that a card appears together with its picture.

/**
 * - hasPicture(card): whether the card should have one
 * - urlOf(card): a promise of its address, or of null
 */
export function createPictureLoader({ hasPicture, urlOf }) {
  let entries = new Map(); // card -> { image, isReady, done }

  function load(card) {
    const image = Object.assign(new Image(), { alt: '', draggable: false, decoding: 'sync' });
    const entry = { image, isReady: false };
    entry.done = (async () => {
      const url = await urlOf(card);
      if (!url) return;
      image.src = url;
      await image.decode();
      entry.isReady = image.naturalWidth > 0 && image.naturalHeight > 0;
    })().catch(() => {}); // the card is then played without its picture
    return entry;
  }

  return {
    /** Loads the pictures of these cards, the first of them first, and lets go of all others. */
    prepare(cards) {
      entries = new Map(cards.filter(hasPicture).map((card) => [card, entries.get(card) ?? load(card)]));
    },
    /** The picture of a prepared card as an <img>, or null if it is not ready. */
    get: (card) => (entries.get(card)?.isReady ? entries.get(card).image : null),
    /** Calls back with the picture if it is ready later. */
    whenReady(card, callback) {
      const entry = entries.get(card);
      if (entry && !entry.isReady) entry.done.then(() => { if (entry.isReady) callback(entry.image); });
    },
  };
}
