// Harmony for Musical mode: the chords a key offers, the order they may come
// in, and the progression under each phrase. Rules and sources are written up
// in docs/music-generation.md, "Harmony".
//
// Progressions follow the phrase model of tonal music: a phrase opens on the
// tonic, may prolong it, moves through a predominant chord to the dominant,
// and in a closed phrase comes home to the tonic. Every progression of a given
// shape that obeys the table of moves below is listed once, and each phrase
// draws one of them by weight.
import { LETTERS, NATURAL_PC } from './pitch.js';
import { weightedPick } from './rng.js';
import { PHRASE_LENGTH, keyAlter } from './theory.js';

export const TUNING = {
  split: 0.25,          // weight of a rhythm per measure that holds two chords (one chord each: 1)
  chromaticChord: 0.6,  // weight of a progression per secondary dominant or borrowed chord in it
  picardy: 0.35         // chance that a minor study ends on a major tonic (accidentals on)
};

// Semitones above the tonic of each scale degree. Minor is the natural minor,
// the scale its key signature gives.
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

// Semitones above the root of each chord member, by quality.
const QUALITY = { major: [0, 4, 7], minor: [0, 3, 7], dom7: [0, 4, 7, 10] };
export const ROLES = ['root', 'third', 'fifth', 'seventh'];

// The chords on offer. `root` is a scale degree (0 = the tonic); `flat` lowers
// it by a semitone (the borrowed flat sixth and seventh). A secondary dominant
// `resolves` to the one chord it is named after. `diatonicOnly` chords give way
// to their chromatic form when notes outside the key are on: the minor key's
// dominant becomes major, and that major dominant is `usual`, not a colour to
// be used sparingly. `finalOnly` marks the Picardy third, which is only ever
// the last chord of a study. Diminished triads are left out: in root
// position, the only position used here, they are rare and awkward to voice.
const CHORDS = {
  major: [
    { symbol: 'I', root: 0, quality: 'major' },
    { symbol: 'ii', root: 1, quality: 'minor' },
    { symbol: 'iii', root: 2, quality: 'minor' },
    { symbol: 'IV', root: 3, quality: 'major' },
    { symbol: 'V', root: 4, quality: 'major' },
    { symbol: 'V7', root: 4, quality: 'dom7' },
    { symbol: 'vi', root: 5, quality: 'minor' },
    { symbol: 'V7/V', root: 1, quality: 'dom7', resolves: 'V' },
    { symbol: 'V7/vi', root: 2, quality: 'dom7', resolves: 'vi' },
    { symbol: 'V7/ii', root: 5, quality: 'dom7', resolves: 'ii' },
    { symbol: 'V7/IV', root: 0, quality: 'dom7', resolves: 'IV' },
    { symbol: 'iv', root: 3, quality: 'minor' },
    { symbol: '♭VI', root: 5, flat: true, quality: 'major' },
    { symbol: '♭VII', root: 6, flat: true, quality: 'major' }
  ],
  minor: [
    { symbol: 'i', root: 0, quality: 'minor' },
    { symbol: 'III', root: 2, quality: 'major' },
    { symbol: 'iv', root: 3, quality: 'minor' },
    { symbol: 'v', root: 4, quality: 'minor', diatonicOnly: true },
    { symbol: 'VI', root: 5, quality: 'major' },
    { symbol: 'VII', root: 6, quality: 'major' },
    { symbol: 'V', root: 4, quality: 'major', usual: true },
    { symbol: 'V7', root: 4, quality: 'dom7', usual: true },
    { symbol: 'IV', root: 3, quality: 'major' },
    { symbol: 'V7/iv', root: 0, quality: 'dom7', resolves: 'iv' },
    { symbol: 'V7/V', root: 1, quality: 'dom7', resolves: 'V' },
    { symbol: 'I', root: 0, quality: 'major', finalOnly: true }
  ]
};

const TONIC = { major: 'I', minor: 'i' };

// Which chord may follow which, and how readily: a simplified form of
// Piston's table of usual root progressions. A chord repeats only across a
// barline, and only the tonic. A secondary dominant (not listed) may stand
// wherever its target could, and goes only to its target.
const MOVES = {
  major: {
    I: { I: 0.3, ii: 0.6, iii: 0.3, IV: 1, V: 0.8, V7: 0.5, vi: 0.8, iv: 0.5, '♭VI': 0.4, '♭VII': 0.4 },
    ii: { V: 1, V7: 1 },
    iii: { IV: 0.6, vi: 1 },
    IV: { I: 0.5, ii: 0.5, V: 1, V7: 0.8, iv: 0.5 },
    V: { I: 1, vi: 0.3 },
    V7: { I: 1, vi: 0.3 },
    vi: { ii: 1, IV: 1, V: 0.5, V7: 0.3 },
    iv: { I: 0.6, V: 1, V7: 0.8 },
    '♭VI': { iv: 0.6, V: 1, V7: 0.6 },
    '♭VII': { I: 1, IV: 0.5 }
  },
  minor: {
    i: { i: 0.3, III: 0.5, iv: 1, v: 0.6, V: 0.8, V7: 0.5, VI: 0.8, VII: 0.3, IV: 0.5 },
    III: { iv: 0.6, VI: 1 },
    iv: { i: 0.5, v: 1, V: 1, V7: 0.8 },
    v: { i: 1, VI: 0.3 },
    V: { i: 1, VI: 0.3 },
    V7: { i: 1, VI: 0.3 },
    VI: { iv: 1, v: 0.5, V: 0.6, V7: 0.4 },
    VII: { III: 1 },
    IV: { V: 1, V7: 0.8 }
  }
};

const letterFrom = (letter, steps) => LETTERS[(LETTERS.indexOf(letter) + steps + 70) % 7];
// An interval in semitones, folded into -6..5.
const fold = semis => ((semis % 12) + 18) % 12 - 6;

// A chord as one key writes it. Each tone is on its own letter, so a triad is
// always three stacked thirds on the staff; `alter` is what the chord does to
// the scale note of that letter (+1 raised, -1 lowered), `sign` the alteration
// written beside it. Returns null when a tone would need a double sharp or a
// double flat: that chord is not used in that key.
function spellChord(def, key) {
  const scale = SCALE[key.mode];
  const tones = [];
  QUALITY[def.quality].forEach((above, i) => {
    const degree = (def.root + 2 * i) % 7;
    const alter = fold(scale[def.root] - (def.flat ? 1 : 0) + above - scale[degree]);
    const letter = letterFrom(key.tonic, degree);
    const sign = keyAlter(key, letter) + alter;
    tones.push({ degree, alter, role: ROLES[i], letter, sign, pc: (NATURAL_PC[letter] + sign + 12) % 12 });
  });
  if (tones.some(t => Math.abs(t.sign) > 1)) return null;
  return {
    symbol: def.symbol,
    root: def.root,
    quality: def.quality,
    resolves: def.resolves || null,
    diatonicOnly: Boolean(def.diatonicOnly),
    finalOnly: Boolean(def.finalOnly),
    chromatic: tones.some(t => t.alter !== 0),
    colour: tones.some(t => t.alter !== 0) && !def.usual,
    tones
  };
}

// Every chord a key can write, by symbol.
const byKey = new Map();
function keyChords(key) {
  if (!byKey.has(key.id)) {
    const chords = new Map();
    for (const def of CHORDS[key.mode]) {
      const chord = spellChord(def, key);
      if (chord) chords.set(chord.symbol, chord);
    }
    byKey.set(key.id, chords);
  }
  return byKey.get(key.id);
}

// The chord with this symbol in this key, or null when the key has none.
export const chordBySymbol = (key, symbol) => keyChords(key).get(symbol) || null;

// The chords a progression in this key may use: the chromatic ones only when
// notes outside the key are on, and never the Picardy third, which is chosen
// separately for the last chord of a study.
export function chordsInUse(key, chromatic) {
  return [...keyChords(key).values()].filter(chord =>
    !chord.finalOnly && (chromatic ? !chord.diatonicOnly : !chord.chromatic));
}

// True when the pitch is a tone of the chord, spelled as the chord spells it.
export const isChordTone = (chord, pitch) =>
  chord.tones.some(t => t.letter === pitch.letter && t.sign === pitch.alter);

// The tone of the chord written on this pitch's letter, if any.
export const toneOnLetter = (chord, letter) => chord.tones.find(t => t.letter === letter) || null;

// The chord sounding at `start` (in sixteenths) in a measure of one or two
// chords. A second chord takes over at beat 3.
export const chordAt = (measureChords, start) =>
  measureChords[measureChords.length > 1 && start >= 8 ? 1 : 0];

// Ways to spread a phrase's chords over its measures: how many chords each
// measure holds. The first and last measures hold one; in a phrase of three
// or four measures, up to two of the others may hold two. A phrase of one
// measure is all cadence: two chords if it closes, one if it does not.
function rhythmPatterns(length, closed) {
  if (length === 1) return [{ counts: [closed ? 2 : 1], weight: 1 }];
  const patterns = [];
  const inner = length - 2;
  for (let mask = 0; mask < 1 << inner; mask++) {
    const counts = [1];
    let splits = 0;
    for (let i = 0; i < inner; i++) {
      const two = (mask >> i) & 1;
      counts.push(1 + two);
      splits += two;
    }
    counts.push(1);
    if (splits <= 2) patterns.push({ counts, weight: TUNING.split ** splits });
  }
  return patterns;
}

// The chords that may follow `from`, with their weights.
function movesFrom(from, available, moves) {
  if (from.resolves) {
    const target = available.get(from.resolves);
    return target ? [[target, 1]] : [];
  }
  const out = [];
  const table = moves[from.symbol] || {};
  for (const [symbol, weight] of Object.entries(table)) {
    const to = available.get(symbol);
    if (to) out.push([to, weight]);
  }
  // A secondary dominant may stand wherever its target could.
  for (const chord of available.values()) {
    if (chord.resolves && chord.symbol !== from.symbol && table[chord.resolves] && available.has(chord.resolves)) {
      out.push([chord, table[chord.resolves]]);
    }
  }
  return out;
}

// Every progression for a phrase of `length` measures in this key, with its
// weight. Each is a list of measures, each measure a list of one or two
// chords. Listed once per key and setting, then kept.
//
// A rhythm with more chords allows many more progressions, so the weights are
// shared out per rhythm: each rhythm keeps its own weight in total, and its
// progressions divide that by the weights of their moves.
const listed = new Map();
export function progressions(key, { closed, chromatic, length = PHRASE_LENGTH }) {
  const id = [key.id, closed, chromatic, length].join('|');
  if (listed.has(id)) return listed.get(id);

  const available = new Map(chordsInUse(key, chromatic).map(c => [c.symbol, c]));
  const moves = MOVES[key.mode];
  const tonic = available.get(TONIC[key.mode]);
  const dominant = available.get(chromatic || key.mode === 'major' ? 'V' : 'v');
  const out = [];

  for (const { counts, weight: patternWeight } of rhythmPatterns(length, closed)) {
    const total = counts.reduce((a, b) => a + b, 0);
    // Where each measure begins, counted in chords.
    const barStarts = new Set();
    counts.reduce((at, count) => (barStarts.add(at), at + count), 0);

    const fits = (index, chord) => {
      if (index === total - 1) return closed ? chord === tonic : chord === dominant;
      if (closed && index === total - 2) return chord.symbol === 'V' || chord.symbol === 'V7' || chord.symbol === 'v';
      return true;
    };

    const found = [];
    const walk = (chords, weight) => {
      const index = chords.length;
      if (index === total) {
        const measures = [];
        let at = 0;
        for (const count of counts) {
          measures.push(chords.slice(at, at + count));
          at += count;
        }
        found.push({ measures, weight });
        return;
      }
      const options = index === 0
        ? (length >= 3 ? [[tonic, 1]] : [...available.values()].map(c => [c, 1]))
        : movesFrom(chords[index - 1], available, moves);
      for (const [chord, w] of options) {
        if (!fits(index, chord)) continue;
        // A chord repeats only across a barline (and the table allows that
        // only for the tonic).
        if (index > 0 && chord === chords[index - 1] && !barStarts.has(index)) continue;
        walk([...chords, chord], weight * w * (chord.colour ? TUNING.chromaticChord : 1));
      }
    };
    walk([], 1);
    const sum = found.reduce((s, p) => s + p.weight, 0);
    for (const p of found) out.push({ measures: p.measures, weight: patternWeight * p.weight / sum });
  }

  listed.set(id, out);
  return out;
}

// The harmony of a study: four-measure phrases with open and closed cadences
// alternating (the last phrase always closes), each on a progression drawn by
// weight. In a minor key with notes outside the key on, the very last chord
// may be a Picardy third, but only when `tonicAtEnd` says the last measure can
// play the tonic: without it the melody would end on the chord's third, which
// the major tonic contradicts. Returns [{ firstBar, closed, measures }], where
// `measures` holds the chords of each of the phrase's measures.
export function planHarmony({ barCount, key, chromatic, tonicAtEnd = true }, rng) {
  const phrases = [];
  for (let firstBar = 0; firstBar < barCount; firstBar += PHRASE_LENGTH) {
    const length = Math.min(PHRASE_LENGTH, barCount - firstBar);
    const last = firstBar + length >= barCount;
    const closed = last || phrases.length % 2 === 1;
    const options = progressions(key, { closed, chromatic, length });
    const chosen = weightedPick(rng, options, options.map(o => o.weight));
    let measures = chosen.measures.map(chords => [...chords]);
    if (last && chromatic && key.mode === 'minor' && rng() < TUNING.picardy && tonicAtEnd) {
      const picardy = chordBySymbol(key, 'I');
      if (picardy) {
        measures = measures.map((chords, b) =>
          (b === measures.length - 1 ? [...chords.slice(0, -1), picardy] : chords));
      }
    }
    phrases.push({ firstBar, closed, measures });
  }
  return phrases;
}
