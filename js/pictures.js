// Which picture a card has, and where it goes on the screen. No DOM.

/** The file name of a picture, without its extension: "Amélie's Café" is `amelies-cafe`. */
export const pictureSlug = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The path in pictures/ of the picture of a card, or null. `folder` comes from decks/index.json. */
export function picturePath(folder, name) {
  if (typeof folder !== 'string' || !/^[a-z0-9-]+$/.test(folder)) return null;
  const slug = pictureSlug(name);
  return slug ? `${folder}/${slug}.webp` : null;
}

/** The size of a picture made to fit in a square of `max`. It is never made bigger. */
export function shrunkSize(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const SMALLEST = 12; // px, for the name

/** The smallest whole number from `low` to `high` for which `isGood`, or null. It has to stay good above that. */
function firstGood(low, high, isGood) {
  let from = Math.ceil(low);
  let to = Math.floor(high);
  if (from > to || !isGood(to)) return null;
  while (from < to) {
    const middle = Math.floor((from + to) / 2);
    if (isGood(middle)) to = middle;
    else from = middle + 1;
  }
  return to;
}

/**
 * Places a picture and its text in a box of `width` by `height`, with the text beside or under the picture:
 * whichever gives the bigger picture. All numbers are px.
 * - ratio: the width of the picture divided by its height
 * - top, bottom: what the timer and the score need. They are above and below the text if it is beside the
 *   picture, which then has the full height. Else they are above and below everything.
 * - column: the narrowest that the text beside the picture can be, because of the timer and the pause button
 * - gap: between the picture and the text
 * - size, maxSize: the font size that the name gets at least if there is any room for it, and at most
 * - heightOf(width, size): the height of the text, or Infinity if a word of it is wider than that
 * Gives { side: 'beside' or 'under', size, picture, text }, the last two as { left, top, width, height }.
 */
export function layOut({ width, height, ratio, top, bottom, column, gap, size, maxSize, heightOf }) {
  const room = height - top - bottom;

  function beside(fontSize) {
    const textWidth = firstGood(column, width * 0.7, (w) => heightOf(w, fontSize) <= room);
    if (textWidth === null) return null;
    const pictureWidth = Math.min(width - textWidth - gap, height * ratio);
    return { side: 'beside', size: fontSize, width: pictureWidth, height: pictureWidth / ratio };
  }
  function under(fontSize) {
    const pictureHeight = Math.min(room - heightOf(width, fontSize) - gap, width / ratio);
    if (!(pictureHeight > 0)) return null;
    return { side: 'under', size: fontSize, width: pictureHeight * ratio, height: pictureHeight };
  }
  const area = (option) => (option && option.width > 0 ? option.width * option.height : 0);
  const best = (fontSize) => {
    const options = [beside(fontSize), under(fontSize)];
    return area(options[0]) >= area(options[1]) ? options[0] : options[1];
  };

  // A long text gets smaller letters where it would take most of the picture's room.
  const alone = Math.max(area({ width: Math.min(width - column - gap, height * ratio), height: Math.min((width - column - gap) / ratio, height) }),
    area({ width: Math.min(width, room * ratio), height: Math.min(width / ratio, room) }));
  let chosen = best(size);
  for (let smaller = size * 0.85; area(chosen) < alone * 0.55 && smaller >= SMALLEST; smaller *= 0.85) {
    const other = best(smaller);
    if (area(other) > area(chosen)) chosen = other;
  }
  if (!area(chosen)) return null;

  // The text can use all the room that the picture leaves.
  const { side } = chosen;
  const picture = { left: 0, top: 0, width: Math.floor(chosen.width), height: Math.floor(chosen.height) };
  const text = side === 'beside'
    ? { left: picture.width + gap, width: width - picture.width - gap, height: room }
    : { left: 0, width, height: room - picture.height - gap };
  let fontSize = chosen.size;
  while (fontSize < maxSize && heightOf(text.width, fontSize + 1) <= text.height) fontSize++;
  const textHeight = Math.min(Math.ceil(heightOf(text.width, fontSize)), text.height);
  if (side === 'beside') {
    picture.top = Math.floor((height - picture.height) / 2);
    text.top = top + Math.floor((room - textHeight) / 2);
  } else {
    picture.left = Math.floor((width - picture.width) / 2);
    picture.top = top + Math.floor((room - picture.height - gap - textHeight) / 2);
    text.top = picture.top + picture.height + gap;
  }
  return { side, size: fontSize, picture, text: { ...text, height: textHeight } };
}
