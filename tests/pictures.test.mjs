import test from 'node:test';
import assert from 'node:assert/strict';
import { layOut, picturePath, pictureSlug, shrunkSize } from '../js/pictures.js';

test('the slug of a name has only a-z, 0-9 and single dashes', () => {
  const slugs = {
    Jaws: 'jaws',
    "Amélie's Café": 'amelies-cafe',
    'Ocean’s Eleven': 'oceans-eleven',
    'E.T. the Extra-Terrestrial': 'e-t-the-extra-terrestrial',
    "  Don't -- Stop!  ": 'dont-stop',
    'Côte d’Ivoire': 'cote-divoire',
    'Ame\u0301lie': 'amelie',
    '2001: A Space Odyssey': '2001-a-space-odyssey',
    '???': '',
  };
  for (const [name, slug] of Object.entries(slugs)) assert.equal(pictureSlug(name), slug);
});

test('a card has a picture only in a deck with pictures', () => {
  assert.equal(picturePath('flags', 'São Tomé'), 'flags/sao-tome.webp');
  for (const folder of [undefined, null, '', 7, '../decks', 'a/b', {}]) assert.equal(picturePath(folder, 'France'), null);
  assert.equal(picturePath('flags', '!!'), null);
});

test('a photo is shrunk to fit, keeps its shape and is never made bigger', () => {
  assert.deepEqual(shrunkSize(4000, 3000, 1280), { width: 1280, height: 960 });
  assert.deepEqual(shrunkSize(3000, 4000, 1280), { width: 960, height: 1280 });
  assert.deepEqual(shrunkSize(640, 480, 1280), { width: 640, height: 480 });
  assert.deepEqual(shrunkSize(10000, 2, 1280), { width: 1280, height: 1 });
});

// Letters of 0.6 by 1.12 of the font size, wrapped between words.
const measure = (text) => (width, size) => {
  const letters = Math.floor(width / (size * 0.6));
  let lines = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    if (word.length > letters) return Infinity;
    if (used && used + 1 + word.length > letters) {
      lines++;
      used = 0;
    }
    used += (used ? 1 : 0) + word.length;
  }
  return lines * size * 1.12;
};
const SCREENS = [[720, 344], [895, 396], [620, 304], [340, 660], [300, 490]];
const RATIOS = { tall: 0.6, square: 1, flag: 1.5, scene: 16 / 9, panorama: 4 };
const NAMES = ['Up', 'The Lord of the Rings: The Fellowship of the Ring', 'Honorificabilitudinitatibus', 'x '.repeat(40).trim()];
const place = (width, height, ratio, name) => layOut({
  width, height, ratio, top: 56, bottom: 46, column: 168, gap: 12, size: 28, maxSize: 58, heightOf: measure(name),
});

test('the picture and the text fit on every screen, apart from each other and from the timer and score', () => {
  for (const [width, height] of SCREENS) {
    for (const [shape, ratio] of Object.entries(RATIOS)) {
      for (const name of NAMES) {
        const at = `${width}x${height} ${shape} ${name}`;
        const { side, size, picture, text } = place(width, height, ratio, name);
        assert.ok(Math.abs(picture.width / picture.height - ratio) < ratio * 0.03, `${at}: keeps its shape`);
        assert.ok(measure(name)(text.width, size) <= text.height + 1, `${at}: the text fits`);
        for (const box of [picture, text]) {
          assert.ok(box.left >= 0 && box.top >= 0 && box.left + box.width <= width && box.top + box.height <= height, `${at}: on the screen`);
        }
        assert.ok(text.top >= 56 && text.top + text.height <= height - 46, `${at}: the text is clear of the timer and score`);
        if (side === 'beside') {
          assert.ok(picture.left + picture.width + 12 <= text.left && text.width >= 168, at);
        } else {
          assert.ok(picture.top >= 56 && picture.top + picture.height + 12 <= text.top, at);
        }
      }
    }
  }
});

test('the text goes where it leaves the bigger picture', () => {
  assert.equal(place(720, 344, RATIOS.tall, 'Up').side, 'beside');
  assert.equal(place(720, 344, RATIOS.scene, 'Up').side, 'beside');
  assert.equal(place(720, 344, RATIOS.panorama, 'Up').side, 'under');
  for (const ratio of [RATIOS.tall, RATIOS.flag, RATIOS.scene]) assert.equal(place(340, 660, ratio, 'Up').side, 'under');
  assert.equal(place(720, 344, RATIOS.tall, 'Up').picture.height, 344, 'as high as the screen');
});

test('letters are large, and only smaller for a text that would take the room of the picture', () => {
  assert.equal(place(720, 344, RATIOS.tall, 'Up').size, 58);
  assert.ok(place(620, 304, RATIOS.scene, 'The Wizard of Oz').size >= 28);
});

test('no room for a picture gives null', () => {
  assert.equal(place(300, 90, 1, 'Up'), null);
  assert.equal(layOut({ width: 700, height: 340, ratio: 1, top: 50, bottom: 40, column: 160, gap: 12, size: 28, maxSize: 50, heightOf: () => Infinity }), null);
});
