// Playback preferences: tempo, volume and the practice switches. Kept apart
// from the study settings, so changing them never makes a new study and never
// goes into a saved one. The bar to start from is not stored: it belongs to the
// study on screen.

const STORAGE_KEY = 'guitar-reading-assistant.playback.v1';

// The range of a mechanical metronome.
export const TEMPO = Object.freeze({ min: 40, max: 208 });

export const DEFAULTS = Object.freeze({
  tempo: 60,          // quarter notes a minute
  volume: 80,         // 0-100
  countIn: true,      // a bar of clicks before the music
  metronome: false,   // a click on every beat while it plays
  loop: false         // start again from the start bar at the end
});

const whole = (value, min, max, fallback) =>
  (typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback);

const flag = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

export function sanitize(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    tempo: whole(source.tempo, TEMPO.min, TEMPO.max, DEFAULTS.tempo),
    volume: whole(source.volume, 0, 100, DEFAULTS.volume),
    countIn: flag(source.countIn, DEFAULTS.countIn),
    metronome: flag(source.metronome, DEFAULTS.metronome),
    loop: flag(source.loop, DEFAULTS.loop)
  };
}

// Best-effort both ways, like the settings: where storage is blocked, merely
// reading the localStorage global can throw.
const resolve = storage => (storage === undefined ? globalThis.localStorage : storage);

export function loadPlayback(storage) {
  try {
    return sanitize(JSON.parse(resolve(storage).getItem(STORAGE_KEY)));
  } catch {
    return sanitize(null);
  }
}

export function savePlayback(prefs, storage) {
  try {
    resolve(storage).setItem(STORAGE_KEY, JSON.stringify(sanitize(prefs)));
  } catch {
    // Nothing to do: the preferences simply will not be remembered.
  }
}
