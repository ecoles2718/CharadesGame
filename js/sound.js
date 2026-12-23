// The sounds, and the lock that keeps the screen on.
import { attempt, ignore } from './dom.js';

/** The three sounds of a round. */
export const sound = (() => {
  const names = ['correct', 'pass', 'tick'];
  const files = {};
  const buffers = {};
  const playing = new Map(); // source -> name
  let context = null;

  const download = (name) => fetch(`sounds/${name}.mp3`)
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .catch(() => null);

  async function prepare(name) {
    const data = await (files[name] ?? download(name));
    files[name] = undefined; // decoding empties the data, and a failed download may be retried
    if (data) buffers[name] = await context.decodeAudioData(data);
  }

  return {
    preload() { for (const name of names) files[name] = download(name); },
    /** Must run inside a tap. Safe to call again. */
    unlock() {
      attempt(() => {
        context ??= new (window.AudioContext || window.webkitAudioContext)();
        attempt(() => context.resume());
        for (const name of names) if (!buffers[name]) prepare(name).catch(ignore);
      });
    },
    play(name) {
      attempt(() => {
        if (!context || !buffers[name]) return;
        if (context.state !== 'running') {
          attempt(() => context.resume());
          return;
        }
        const source = context.createBufferSource();
        source.buffer = buffers[name];
        source.connect(context.destination);
        source.onended = () => playing.delete(source);
        playing.set(source, name);
        source.start();
      });
    },
    stop(name) {
      for (const [source, playingName] of playing) {
        if (name && playingName !== name) continue;
        playing.delete(source);
        attempt(() => source.stop());
      }
    },
  };
})();

/** Keeps the screen on during a round. */
export const wake = (() => {
  let wanted = false;
  let lock = null;
  async function request() {
    if (!wanted || document.hidden || !navigator.wakeLock || (lock && !lock.released)) return;
    try {
      const fresh = await navigator.wakeLock.request('screen');
      if (wanted && (!lock || lock.released)) lock = fresh;
      else fresh.release().catch(ignore);
    } catch { /* refused: the game still works */ }
  }
  return {
    request,
    on() { wanted = true; request(); },
    off() {
      wanted = false;
      attempt(() => lock?.release());
      lock = null;
    },
  };
})();
