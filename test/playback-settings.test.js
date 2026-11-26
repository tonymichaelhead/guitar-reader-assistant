import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULTS, TEMPO, loadPlayback, sanitize, savePlayback } from '../src/state/playback.js';

const KEY = 'guitar-reading-assistant.playback.v1';

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  };
};

test('defaults: a slow practice tempo, most of the volume, a count-in, no click, no loop', () => {
  assert.deepEqual(sanitize(null), { tempo: 60, volume: 80, countIn: true, metronome: false, loop: false });
  assert.deepEqual(sanitize(null), { ...DEFAULTS });
});

test('tempo stays within a metronome’s range and is a whole number', () => {
  assert.equal(sanitize({ tempo: 96 }).tempo, 96);
  assert.equal(sanitize({ tempo: 10 }).tempo, TEMPO.min);
  assert.equal(sanitize({ tempo: 400 }).tempo, TEMPO.max);
  assert.equal(sanitize({ tempo: 72.6 }).tempo, 73);
  for (const value of ['90', NaN, Infinity, null, undefined, [90], {}]) {
    assert.equal(sanitize({ tempo: value }).tempo, DEFAULTS.tempo);
  }
});

test('volume stays between 0 and 100', () => {
  assert.equal(sanitize({ volume: 0 }).volume, 0);
  assert.equal(sanitize({ volume: 100 }).volume, 100);
  assert.equal(sanitize({ volume: -5 }).volume, 0);
  assert.equal(sanitize({ volume: 250 }).volume, 100);
  assert.equal(sanitize({ volume: 'loud' }).volume, DEFAULTS.volume);
});

test('the switches accept only real booleans', () => {
  const on = sanitize({ countIn: false, metronome: true, loop: true });
  assert.deepEqual([on.countIn, on.metronome, on.loop], [false, true, true]);
  for (const value of [1, 0, 'true', null, {}]) {
    const s = sanitize({ countIn: value, metronome: value, loop: value });
    assert.deepEqual([s.countIn, s.metronome, s.loop], [DEFAULTS.countIn, DEFAULTS.metronome, DEFAULTS.loop]);
  }
});

test('preferences survive a save and load, under their own key', () => {
  const storage = memoryStorage();
  const prefs = { tempo: 132, volume: 35, countIn: false, metronome: true, loop: true };
  savePlayback(prefs, storage);
  assert.deepEqual(loadPlayback(storage), prefs);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)), prefs);
});

test('missing, corrupt or blocked storage falls back to the defaults', () => {
  assert.deepEqual(loadPlayback(memoryStorage()), sanitize(null));
  const corrupt = memoryStorage();
  corrupt.setItem(KEY, '{not json');
  assert.deepEqual(loadPlayback(corrupt), sanitize(null));
  const blocked = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); }
  };
  assert.deepEqual(loadPlayback(blocked), sanitize(null));
  assert.doesNotThrow(() => savePlayback(sanitize(null), blocked));
});

test('a browser that refuses even a look at localStorage still gets the defaults', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('The operation is insecure.'); }
  });
  try {
    assert.deepEqual(loadPlayback(), sanitize(null));
    assert.doesNotThrow(() => savePlayback(sanitize(null)));
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});
