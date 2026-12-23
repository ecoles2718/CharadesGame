// The card on the game screen: the word as big as fits, the small text and the picture, and how it slides in.
import { $, element, reducedMotion } from './dom.js';
import { layOut } from './pictures.js';

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.6l3.2 6.6 7.2 1-5.2 5.1 1.2 7.2-6.4-3.4-6.4 3.4 1.2-7.2L1.6 9.2l7.2-1z"/></svg>';

export function ratingPill(rating) {
  const pill = element('span', 'rating', rating.toFixed(1));
  pill.insertAdjacentHTML('afterbegin', STAR);
  return pill;
}

const wordBox = $('word-box');
const hudEl = wordBox.parentElement;
const cardEl = $('card'); // the picture, the word and the small text under it, moved as one
const textEl = element('div', 'card-text', ''); // the word and the small text, sized as one
const wordEl = $('word');
const detailEl = $('detail');
const labelEl = element('div', 'card-label', ''); // in a mix: how to play the card, and its deck
const topEl = $('timer').parentElement;
textEl.append(wordEl, detailEl);
topEl.prepend(labelEl);
labelEl.hidden = true;
cardEl.append(textEl);
let pictureEl = null; // the box around the <img> of the card, or null
let wordAnimations = [];
let ghost = null; // the old card, while it slides away

function fitWord() {
  if (!wordBox.clientWidth || !wordBox.clientHeight || !wordEl.textContent) return;
  if (pictureEl && fitPicture()) return;
  setPicture(null); // there is none, or no room for it
  fitText();
}

/** Largest font size at which the word and its detail both fit in the box. */
function fitText() {
  const width = wordBox.clientWidth;
  const height = wordBox.clientHeight;
  const fits = (size) => {
    cardEl.style.fontSize = `${size}px`;
    return cardEl.scrollWidth <= width && cardEl.offsetHeight <= height;
  };
  const largest = () => {
    let low = 8;
    let high = Math.min(260, Math.floor(height * 0.85));
    if (!fits(low)) return 0;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  cardEl.classList.remove('break', 'beside');
  let size = largest();
  if (detailEl.classList.contains('has-rating')) {
    // The rating goes under the detail, or beside it where that leaves room for a clearly bigger word.
    const under = size;
    cardEl.classList.add('beside');
    size = largest();
    if (size < under * 1.12) {
      cardEl.classList.remove('beside');
      size = under;
    }
  }
  if (size < 14) { // one enormous word: allow it to wrap anywhere
    cardEl.classList.add('break');
    size = largest() || 8;
  }
  cardEl.style.fontSize = `${size}px`;
}

const COLUMN = 168; // px, room for the timer beside the pause button
const PICTURE_GAP = 12;

/** The picture as large as possible, with the text beside or under it. False if there is no room for it. */
function fitPicture() {
  const image = pictureEl.querySelector('img');
  const { style } = textEl;
  const heightOf = (width, size) => {
    style.width = `${width}px`;
    style.fontSize = `${size}px`;
    return textEl.scrollWidth > Math.ceil(width) ? Infinity : textEl.offsetHeight;
  };
  const short = Math.min(window.innerWidth, window.innerHeight);
  cardEl.classList.remove('break', 'beside');
  Object.assign(style, { left: '', top: '' });
  const place = () => layOut({
    width: wordBox.clientWidth,
    height: wordBox.clientHeight,
    ratio: image.naturalWidth / image.naturalHeight,
    top: $('timer').parentElement.offsetHeight + 4,
    bottom: $('score').parentElement.offsetHeight + 6,
    column: COLUMN,
    gap: PICTURE_GAP,
    size: Math.min(40, Math.max(24, Math.round(short * 0.085))), // can be read from about two metres
    maxSize: Math.max(24, Math.round(short * 0.16)),
    heightOf,
  });
  let layout = place();
  if (!layout) { // one enormous word: allow it to wrap anywhere
    cardEl.classList.add('break');
    layout = place();
  }
  if (!layout) return false;
  const px = (rect) => Object.fromEntries(Object.entries(rect).map(([side, value]) => [side, `${value}px`]));
  Object.assign(pictureEl.style, px(layout.picture));
  Object.assign(style, { ...px(layout.text), height: '', fontSize: `${layout.size}px` });
  const isBeside = layout.side === 'beside';
  hudEl.classList.toggle('text-beside', isBeside);
  hudEl.style.setProperty('--column', isBeside ? `${layout.text.width}px` : '');
  return true;
}

/** Gives the card a picture, or takes it away: then it is a normal word card. */
function setPicture(image) {
  if (!image && !pictureEl) return;
  pictureEl?.remove();
  pictureEl = null;
  if (image) {
    pictureEl = element('div', 'picture', '');
    pictureEl.append(image, element('span', 'tint', ''));
    cardEl.prepend(pictureEl);
    cardEl.style.fontSize = '';
  } else {
    textEl.removeAttribute('style');
    hudEl.classList.remove('text-beside');
  }
  (image ? textEl : topEl).prepend(labelEl); // beside the timer, but a picture can take that place
  hudEl.classList.toggle('with-picture', Boolean(image));
  cardEl.classList.toggle('has-picture', Boolean(image));
}

function stopWordAnimation() {
  for (const animation of wordAnimations) animation.cancel();
  wordAnimations = [];
  ghost?.remove();
  ghost = null;
}

/** A copy of the card at the same place. It takes the picture along: a copied one could be empty at first. */
function copyCard() {
  const copy = cardEl.cloneNode(true);
  for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.querySelector('img')?.replaceWith(pictureEl.querySelector('img'));
  const { left, top, width, height } = cardEl.getBoundingClientRect();
  const hud = hudEl.getBoundingClientRect();
  Object.assign(copy.style, {
    left: `${left - hud.left}px`, top: `${top - hud.top}px`, right: 'auto', bottom: 'auto', width: `${width}px`, height: `${height}px`, translate: 'none',
  });
  return copy;
}

function setLabel(label) {
  labelEl.hidden = !label;
  if (!label) return;
  const { name, rule } = label;
  labelEl.replaceChildren(...(rule ? [element('b', 'card-rule', rule)] : []), element('span', 'card-deck', name));
  labelEl.style.setProperty('--length', String(rule.length)); // the style sheet makes a short rule bigger
}

/**
 * Shows a card: its word, and maybe its small text, its rating and an <img>, and in a mix its label { name, rule }.
 * The real card holds the new word at once; only a copy of the old one slides away.
 */
export function showWord({ text, detail, rating, image, label }, slide) {
  stopWordAnimation();
  const animate = slide && !reducedMotion.matches && typeof cardEl.animate === 'function';
  if (animate) {
    ghost = copyCard();
    hudEl.append(ghost);
  }
  wordEl.textContent = text;
  detailEl.textContent = (detail ?? '').replace(/ ([·/]) /g, '\u00A0$1 '); // no line starts with a separator
  detailEl.classList.toggle('has-rating', Boolean(rating));
  if (rating) {
    const pill = ratingPill(rating);
    pill.append(element('small', '', 'IMDb'));
    detailEl.append(pill);
  }
  setLabel(label);
  setPicture(image ?? null);
  fitWord();
  if (!animate) return;
  const timing = { duration: 260, easing: 'ease-out' };
  const leaving = ghost;
  const out = leaving.animate([{ transform: 'none' }, { transform: 'translateX(100vw)' }], { ...timing, fill: 'forwards' });
  out.onfinish = () => leaving.remove();
  wordAnimations = [out, cardEl.animate([{ transform: 'translateX(-100vw)' }, { transform: 'none' }], timing)];
}

/** Gives the card that is showing its picture, if that is ready only now. */
export function showPicture(image) {
  setPicture(image);
  fitWord();
}

export function clear() {
  stopWordAnimation();
  wordEl.textContent = '';
  detailEl.textContent = '';
  setLabel(null);
  setPicture(null);
}

/** The layers over the pictures that take the colour of the flash. */
export const tints = () => [...hudEl.querySelectorAll('.tint')];

if ('ResizeObserver' in window) new ResizeObserver(fitWord).observe(wordBox);
else window.addEventListener('resize', fitWord);
document.fonts?.ready.then(fitWord);
