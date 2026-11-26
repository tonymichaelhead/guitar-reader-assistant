// Score <-> a compact JSON-safe form. A saved study must still open after the
// generator has changed, so the notes themselves are written out; the seed
// alone would not bring them back.
//
// Encoded = {
//   v, seed, tonality, key, settings,
//   measures: [{ p: position, n: [note, ...], h?: [[start, symbol], ...] }]
// }
// A note is [value, alter, dur], or for the top note of a chord
// [value, alter, dur, string, finger, [[value, alter, string, finger], ...]],
// its own string and finger and then the chord's other notes, lowest first.
// What can be worked out again is left out: a note's start is the running sum
// of the durations before it, a measure's number is its place in the list,
// a note's letter and octave follow from its value and alteration, and its
// fingerings come from the fretboard (a chord's from its string, which also
// gives the fret).
//
// Only the newest version is written, and every older one stays readable:
// people's saved studies are in it. A change of format is a new version with
// a reader of its own; the reader of an old version is never loosened or
// tightened, because either would change what an old study opens as.
//   1  From before a study could be in a key. There is no `key`, and a note
//      is a white key written plain or a black key written as a sharp or a
//      flat.
//   2  Adds `key`: a key id from theory.js, or null for a study without one.
//      A note is any letter its alteration lands on, so that a key can write
//      E sharp or C flat.
//   3  Adds `h` to a measure of a study in a key: its chords, each the start
//      (0, or 8 for a second chord at beat 3) and the symbol of a chord of
//      that key (harmony.js). A measure without `h` has no harmony recorded.
//      And adds chords: a note may carry one to three notes below it, each on
//      a string of its own, all held with one fingering each. Whether the
//      hand can hold them is the generator's business, not checked here.
import { OPEN_STRINGS, POSITION_NUMBERS, poolFor } from './fretboard.js';
import { chordBySymbol } from './harmony.js';
import { respell, spellWithAlter } from './pitch.js';
import { BAR, BEAT } from './rhythm.js';
import { keyById } from './theory.js';

export const CODEC_VERSION = 3;

const DURATIONS = [1, 2, 4];
const ALTERS = [-1, 0, 1];

export function encodeScore(score) {
  return {
    v: CODEC_VERSION,
    seed: score.seed,
    tonality: score.tonality,
    key: score.key,
    settings: structuredClone(score.settings),
    measures: score.measures.map(measure => ({
      p: measure.position,
      n: measure.notes.map(encodeNote),
      ...(measure.harmony ? { h: measure.harmony.map(({ start, symbol }) => [start, symbol]) } : {})
    }))
  };
}

function encodeNote({ pitch, dur, chord }) {
  if (!chord) return [pitch.value, pitch.alter, dur];
  const [{ string, finger }] = pitch.fingerings;
  return [pitch.value, pitch.alter, dur, string, finger,
    chord.map(p => [p.value, p.alter, p.fingerings[0].string, p.fingerings[0].finger])];
}

// The Score an encoding stands for, or null when it is not a valid encoding.
// Stored data can be stale, hand-edited or hostile, so this never throws.
export function decodeScore(data) {
  try {
    return decode(data);
  } catch {
    // Reading a hostile object can throw by itself (a getter, a proxy).
    return null;
  }
}

// JSON.parse only ever makes plain objects; anything else is not an encoding.
const isPlainObject = value => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

// How each version writes a note. Both take the entry of the measure's pool
// that has the stored value, and the stored alteration; both answer with the
// pitch, or with null when the version has no such spelling. The fingerings
// come with the pool entry, never from the stored data.

// Version 1: a white key is written plain and a black key as a sharp or a
// flat; there is no other spelling (no E sharp, no C flat). The pool spells
// with sharps, so its entry is plain exactly on a white key.
function spellVersion1(entry, alter) {
  if ((entry.alter === 0) !== (alter === 0)) return null;
  return respell(entry, alter === -1 ? 'flat' : 'sharp');
}

// Version 2: the alteration decides the letter, E sharp, B sharp, C flat and
// F flat included. An alteration the value cannot carry (a plain black key, a
// sharpened D) is no spelling at all.
function spellVersion2(entry, alter) {
  // JSON can hold -0, which passes for 0 in every comparison made here. The
  // pitch gets a true 0, or it would not equal the pitch that was saved.
  const spelling = spellWithAlter(entry.value, alter === 0 ? 0 : alter);
  return spelling && { ...entry, ...spelling };
}

// Everything the versions differ in. A version missing here is refused whole:
// a later one may mean something else by the same fields.
const READERS = new Map([
  [1, { hasKey: false, hasHarmony: false, hasChords: false, spellNote: spellVersion1 }],
  [2, { hasKey: true, hasHarmony: false, hasChords: false, spellNote: spellVersion2 }],
  [3, { hasKey: true, hasHarmony: true, hasChords: true, spellNote: spellVersion2 }]
]);

// The loops below are for...of on purpose: it visits the holes of a sparse
// array (as undefined), which every() and map() would silently skip.

function validStrings(strings) {
  if (!Array.isArray(strings) || strings.length === 0) return false;
  for (const string of strings) {
    if (!Number.isInteger(string) || string < 1 || string > OPEN_STRINGS.length) return false;
  }
  return new Set(strings).size === strings.length;
}

function decode(data) {
  if (!isPlainObject(data)) return null;
  // Each field is read once. A getter may answer differently the second time,
  // and what was checked has to be what is used.
  const { v: version } = data;
  const reader = READERS.get(version);
  if (!reader) return null;
  const { seed, tonality, settings: stored, measures } = data;
  if (!Number.isSafeInteger(seed) || seed < 0) return null;
  if (tonality !== null && typeof tonality !== 'string') return null;
  // A version without keys does not look for one: whatever sits under `key`
  // there is an extra field like any other. An id this version does not know
  // (a key added later) is refused, not read as "no key": the study would
  // open without its key signature.
  const key = reader.hasKey ? data.key : null;
  if (key !== null && !keyById(key)) return null;
  if (!isPlainObject(stored)) return null;
  // Validate the copy that is handed back, not the object it was made from.
  const settings = structuredClone(stored);
  if (!validStrings(settings.strings)) return null;
  if (!Array.isArray(measures)) return null;

  const decoded = [];
  const keyObject = key === null ? null : keyById(key);
  for (const raw of measures) {
    const measure = decodeMeasure(raw, decoded.length + 1, settings.strings, reader, keyObject);
    if (!measure) return null;
    decoded.push(measure);
  }
  // Counted after the walk, for the same reason: it is the list handed back
  // that must not be empty, whatever length the stored one claimed.
  if (decoded.length === 0) return null;
  return { seed, settings, key, tonality, measures: decoded };
}

function decodeMeasure(raw, number, strings, { spellNote, hasHarmony, hasChords }, key) {
  if (!isPlainObject(raw)) return null;
  // `h` is read only by a version that has it, and only if it is there: a
  // measure of Random mode, or of an older study, has none.
  const { p: position, n: triples } = raw;
  const stored = hasHarmony && Object.hasOwn(raw, 'h') ? { h: raw.h } : null;
  if (!POSITION_NUMBERS.includes(position)) return null;
  if (!Array.isArray(triples) || triples.length === 0) return null;

  // The whole chromatic pool: whether accidentals were allowed is the
  // generator's business, here a note only has to be playable in the position.
  const pool = poolFor(position, { accidentals: 'sharps', strings });
  const notes = [];
  let start = 0;
  for (const triple of triples) {
    const note = decodeNote(triple, start, pool, spellNote, hasChords);
    if (!note) return null;
    notes.push(note);
    start += note.dur;
  }
  if (start !== BAR) return null;
  if (!stored) return { number, position, notes };
  const harmony = decodeHarmony(stored.h, key);
  return harmony && { number, position, notes, harmony };
}

// One chord from the start of the measure, or two with the second at beat 3,
// each a chord the study's key has. A study without a key has no harmony.
function decodeHarmony(entries, key) {
  if (!key || !Array.isArray(entries) || entries.length < 1 || entries.length > 2) return null;
  const harmony = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [start, symbol] = entry;
    if (start !== harmony.length * 8 || typeof symbol !== 'string' || !chordBySymbol(key, symbol)) return null;
    harmony.push({ start, symbol });
  }
  return harmony.length === entries.length ? harmony : null;
}

function decodeNote(stored, start, pool, spellNote, hasChords) {
  if (!Array.isArray(stored)) return null;
  const { length } = stored;
  if (length !== 3 && !(hasChords && length === 6)) return null;
  const [value, alter, dur, string, finger, lower] = stored;
  if (!DURATIONS.includes(dur)) return null;
  // A note stays inside its beat, and the beats inside the measure.
  const lastSixteenth = start + dur - 1;
  if (lastSixteenth >= BAR || Math.floor(start / BEAT) !== Math.floor(lastSixteenth / BEAT)) return null;

  const pitch = decodePitch(value, alter, pool, spellNote);
  if (!pitch) return null;
  if (length === 3) return { pitch, start, dur };
  return decodeChord(pitch, string, finger, lower, pool, spellNote, start, dur);
}

// A pitch of the pool written with the stored alteration, or null. Never
// invent a pitch: one the pool lacks has no fingering in this position.
function decodePitch(value, alter, pool, spellNote) {
  if (!Number.isInteger(value) || !ALTERS.includes(alter)) return null;
  const entry = pool.find(p => p.value === value);
  return entry ? spellNote(entry, alter) : null;
}

// The pitch held on one string with one finger: the string must be one the
// pool plays it on, and the finger 0 exactly when that is an open string.
function heldOn(pitch, string, finger) {
  if (!Number.isInteger(string) || !Number.isInteger(finger) || finger < 0 || finger > 4) return null;
  const fingering = pitch.fingerings.find(f => f.string === string);
  if (!fingering || (fingering.fret === 0) !== (finger === 0)) return null;
  return { ...pitch, fingerings: [{ string, fret: fingering.fret, finger }] };
}

// A chord: the top note and one to three notes below it, rising, each on a
// string of its own.
function decodeChord(top, string, finger, lower, pool, spellNote, start, dur) {
  const pitch = heldOn(top, string, finger);
  if (!pitch || !Array.isArray(lower) || lower.length < 1 || lower.length > 3) return null;
  const chord = [];
  const strings = new Set([string]);
  for (const stored of lower) {
    if (!Array.isArray(stored) || stored.length !== 4) return null;
    const [value, alter, onString, withFinger] = stored;
    const below = decodePitch(value, alter, pool, spellNote);
    const held = below && heldOn(below, onString, withFinger);
    if (!held || strings.has(onString)) return null;
    if (chord.length && held.value <= chord[chord.length - 1].value) return null;
    strings.add(onString);
    chord.push(held);
  }
  if (chord.length !== lower.length || chord[chord.length - 1].value >= pitch.value) return null;
  return { pitch, start, dur, chord };
}
