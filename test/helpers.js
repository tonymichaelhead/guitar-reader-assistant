// Shared helpers for the tests.
import { generateScore } from '../src/music/generate.js';
import { chordAt, chordBySymbol } from '../src/music/harmony.js';
import { keyById } from '../src/music/theory.js';
import { sanitize } from '../src/state/settings.js';

export const settingsWith = overrides => ({ ...sanitize(null), ...overrides });

export const scoreWith = (overrides, seed) => generateScore(settingsWith(overrides), seed);

// Every note of a score in playing order, tagged with its measure.
export const allNotes = score =>
  score.measures.flatMap(m => m.notes.map(n => ({ ...n, measure: m.number, position: m.position })));

export const seeds = count => Array.from({ length: count }, (_, i) => i + 1);

// The chord sounding under a note of a Musical study (a note from allNotes).
export function chordUnder(score, note) {
  const key = keyById(score.key);
  const chords = score.measures[note.measure - 1].harmony.map(h => chordBySymbol(key, h.symbol));
  return chordAt(chords, note.start);
}

export const DURATION = { quarter: 4, eighth: 2, sixteenth: 1 };
