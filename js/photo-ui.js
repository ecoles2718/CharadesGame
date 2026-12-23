// Adding photos to words: choosing and shrinking them, and the dialog that shows one. The rules live in photos.js.
import { MAX_SIDE } from './photos.js';
import { shrunkSize } from './pictures.js';

const $ = (id) => document.getElementById(id);
const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });

const QUALITY = 0.85;
const CAMERA = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** False if an old copy of index.html was cached: then photos are shown but can't be added. */
export const hasPhotoParts = () => ['photo-input', 'word-photo', 'photo-dialog'].every($);

export const PROBLEMS = {
  full: "the phone's storage is full",
  failed: "photos can't be saved in this browser",
};

const toBlob = (canvas, type) => new Promise((resolve) => { canvas.toBlob(resolve, type, QUALITY); });

/** A smaller copy, the right way up and without the place and time that a camera adds. Null if it is no picture. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) return null;
    const canvas = Object.assign(document.createElement('canvas'), shrunkSize(image.naturalWidth, image.naturalHeight, MAX_SIDE));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const webp = await toBlob(canvas, 'image/webp');
    if (webp?.type === 'image/webp') return webp;
    context.globalCompositeOperation = 'destination-over'; // a JPEG has no see-through parts
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return await toBlob(canvas, 'image/jpeg');
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * What it needs from the editor:
 * - photos: comes from createPhotoStore(); say(text) shows a message; openDialog(id)
 */
export function createPhotoUi({ photos, say, openDialog }) {
  const input = $('photo-input');
  const formButton = $('word-photo');
  let onPick = null;
  let onDialog = null; // { change, remove } for the photo in the dialog
  let hasAsked = false;

  function pick(isMany, callback) {
    onPick = callback;
    input.multiple = isMany;
    input.value = ''; // else choosing the same photo again does nothing
    input.click();
  }
  input.addEventListener('change', () => {
    const files = [...input.files];
    if (files.length) onPick?.(files);
  });

  function openPhoto(title, src, actions) {
    onDialog = actions;
    $('photo-title').textContent = title;
    $('photo-large').src = src;
    openDialog('photo-dialog');
  }
  for (const [id, kind] of [['photo-change', 'change'], ['photo-remove', 'remove']]) {
    $(id).addEventListener('click', () => {
      $('photo-dialog').close();
      onDialog?.[kind]();
    });
  }
  $('photo-dialog').addEventListener('close', () => $('photo-large').removeAttribute('src'));

  /** Saves a photo and tells the browser that what is stored here matters. Gives the problem, or null. */
  async function save(deckId, name, photo) {
    const problem = await photos.save(deckId, name, photo);
    if (!problem && !hasAsked) {
      hasAsked = true;
      try {
        await navigator.storage?.persist?.();
      } catch { /* refused: it is still saved */ }
    }
    return problem;
  }

  // -------------------------------------------------------------- the photo for a new word

  let queue = []; // chosen files still to get a name, after the one that is shown
  let current = null; // { photo, url } of the one shown
  let isBusy = false;
  let turn = 0; // changes when the form is emptied, so that a photo that is late is dropped

  function showForm() {
    if (current) {
      formButton.replaceChildren(Object.assign(element('img', '', ''), { src: current.url, alt: '' }));
      if (queue.length) formButton.append(element('span', 'photo-count', `+${queue.length}`));
    } else {
      formButton.innerHTML = CAMERA;
    }
    formButton.classList.toggle('is-busy', isBusy);
    formButton.setAttribute('aria-label', current ? 'Photo for the new word' : 'Add photos');
  }

  function drop() {
    if (current) URL.revokeObjectURL(current.url);
    current = null;
  }

  /** Shows the next chosen file that is a picture. */
  async function next(message = '') {
    drop();
    const mine = ++turn;
    const bad = [];
    isBusy = queue.length > 0;
    showForm();
    while (queue.length && !current) {
      const file = queue.shift();
      const photo = await shrink(file);
      if (mine !== turn) return;
      if (photo) current = { photo, url: URL.createObjectURL(photo) };
      else bad.push(file.name);
    }
    isBusy = false;
    showForm();
    const problem = bad.length ? `${bad.map((name) => `“${name}”`).join(', ')} can't be read as a picture.` : '';
    const ask = current ? `Now type ${message ? 'the next name' : 'its name'}.` : '';
    say([message, problem, ask].filter(Boolean).join(' '));
    if (current) $('word-name').focus({ preventScroll: true });
  }

  function reset() {
    turn++;
    queue = [];
    isBusy = false;
    drop();
    showForm();
  }

  formButton.addEventListener('click', () => {
    if (isBusy) return;
    const choose = () => pick(true, (files) => {
      queue = [...files, ...queue];
      next();
    });
    if (!current) {
      choose();
      return;
    }
    openPhoto('Photo for the new word', current.url, {
      change: choose,
      remove() {
        next(queue.length ? 'Photo left out.' : '');
      },
    });
  });
  // The keyboard stays open, as with the Add button.
  formButton.addEventListener('mousedown', (event) => event.preventDefault());
  showForm();

  // -------------------------------------------------------------- the photo of a word in the list

  function rowButton(deckId, name) {
    const button = element('button', 'word-photo', '');
    button.type = 'button';

    async function showPhoto() {
      const has = photos.has(deckId, name);
      button.setAttribute('aria-label', has ? `Photo of ${name}` : `Add a photo to ${name}`);
      button.innerHTML = has ? '' : CAMERA;
      const src = has && await photos.url(deckId, name);
      if (src) button.replaceChildren(Object.assign(element('img', '', ''), { src, alt: '', loading: 'lazy', decoding: 'async' }));
    }

    const choose = () => pick(false, async ([file]) => {
      button.classList.add('is-busy');
      const photo = await shrink(file);
      const problem = photo && await save(deckId, name, photo);
      button.classList.remove('is-busy');
      if (!photo) say(`“${file.name}” can't be read as a picture.`);
      else say(problem ? `The photo could not be saved: ${PROBLEMS[problem]}.` : `“${name}” has a photo now.`);
      showPhoto();
    });

    button.addEventListener('click', async () => {
      const src = photos.has(deckId, name) && await photos.url(deckId, name);
      if (!src) {
        choose();
        return;
      }
      openPhoto(name, src, {
        change: choose,
        async remove() {
          await photos.take(deckId, name);
          say(`The photo of “${name}” is removed.`);
          showPhoto();
        },
      });
    });
    showPhoto();
    return { button, showPhoto };
  }

  return {
    rowButton,
    save,
    /** The photo chosen for the new word, or null. */
    chosen: () => current?.photo ?? null,
    isBusy: () => isBusy,
    /** The word was added: on to the next photo, if more were chosen. */
    used: next,
    reset,
  };
}
