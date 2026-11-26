// Chords under the melody: block chords of two to four notes with the melody
// on top, held in the measure's position. This pass runs after the melody,
// draws from its own random stream, and never changes a melody note: with
// chords on, a study has the same melody as with chords off.
// Rules and their reasons are in docs/music-generation.md, "Chords".
import { chordAt, chordBySymbol, ROLES } from './harmony.js';
import { LETTERS, diatonicIndex, spellOnLetter } from './pitch.js';
import { pick, weightedPick } from './rng.js';
import { PHRASE_LENGTH } from './theory.js';

export const TUNING = {
  // Chance of a chord on a note that starts a beat, before the weights below.
  // Musical mode's is higher because only a tone of the sounding chord can
  // carry one; Random mode's note can top any triad. Both come to about one
  // chord a measure.
  rate: { musical: 0.5, random: 0.34 },
  downbeat: 1.6,        // ... on beat 1
  midbeat: 1,           // ... on beat 3
  offbeat: 0.5,         // ... on beats 2 and 4
  cadence: 2.5,         // ... on the note a phrase ends on (Musical mode)
  // Frets from the lowest fretted note to the highest: three frets in all, or
  // the position's whole four when only two fingers are down (index and
  // little finger, as in an octave from the D string to the B string).
  maxFretSpan: 2,
  maxFretSpanTwoFingers: 3,
  rootInBass: 5,        // the root in the bass against the third, where a position offers both
  complete: 1.5,        // three or more notes holding root, third and fifth
  doubledRoot: 1.2,     // the doubled note is the root (the usual choice)
  doubledThird: 0.6,
  openString: 1.3,      // per open string: nothing to hold down
  narrowSpan: [1.2, 1.1, 1, 0.8],   // by fret span 0, 1, 2, 3
  // Two-note chords, by the interval from the lower note to the melody.
  dyad: { third: 1.4, sixth: 1.4, octave: 0.8, fifth: 0.6 }
};

// The most notes a chord may have, by the length of the note it falls on: a
// sixteenth is too short to read and place four.
const MAX_SIZE = { 4: 4, 2: 3, 1: 2 };

const letterFrom = (letter, steps) => LETTERS[(LETTERS.indexOf(letter) + steps + 70) % 7];
const SHAPES = { major: [0, 4, 7], minor: [0, 3, 7] };

// How far apart, in strings, two fingers may reach: one string more than they
// are apart as fingers. Index and middle may be on the D and high E strings
// (an open D chord), index and ring on the B and A strings (an open C chord).
// That keeps the shapes of the open chords a beginner learns and leaves out
// wide ones: middle and ring finger on the two E strings at one fret, or
// index and little finger on the two E strings three frets apart.
const reachable = (a, b) => Math.abs(a.string - b.string) <= Math.abs(a.finger - b.finger) + 1;

// Whether a hand can hold these notes, each { string, fret }, in the position.
// Returns the finger of each (0 for an open string), or null. The rules: no
// more than four fretted notes, all within three neighbouring frets (four
// with only two fingers down), each on its own finger (no barres), the
// fingers rising with the frets (on one fret, from the low string to the high
// one), every finger at most one fret from where it sits in the position
// (fret - position + 1), and no two fingers spread wider across the strings
// than `reachable` allows. Of the ways that fit, the one closest to the
// hand's resting shape is chosen, counting double any pair of neighbouring
// fingers spread over more frets than they are apart; between equals, the
// higher fingers, which leave the index free.
export function fitsHand(notes, position) {
  const fretted = notes.map((n, index) => ({ ...n, index })).filter(n => n.fret > 0);
  if (fretted.length > 4) return null;
  if (fretted.length) {
    const frets = fretted.map(n => n.fret);
    const limit = fretted.length <= 2 ? TUNING.maxFretSpanTwoFingers : TUNING.maxFretSpan;
    if (Math.max(...frets) - Math.min(...frets) > limit) return null;
  }
  fretted.sort((a, b) => a.fret - b.fret || b.string - a.string);
  const home = fret => fret - Math.max(position, 1) + 1;

  let best = null;
  let bestCost = Infinity;
  const assign = (i, from, chosen, cost) => {
    if (i === fretted.length) {
      if (cost <= bestCost) {
        best = [...chosen];
        bestCost = cost;
      }
      return;
    }
    for (let finger = from; finger <= 4; finger++) {
      const off = Math.abs(finger - home(fretted[i].fret));
      if (off > 1) continue;
      const placed = { ...fretted[i], finger };
      if (!chosen.every((f, k) => reachable({ ...fretted[k], finger: f }, placed))) continue;
      const spread = i === 0 ? 0
        : Math.max(0, (fretted[i].fret - fretted[i - 1].fret) - (finger - chosen[i - 1]));
      chosen.push(finger);
      assign(i + 1, finger + 1, chosen, cost + off + 2 * spread);
      chosen.pop();
    }
  };
  assign(0, 1, [], 0);
  if (!best) return null;
  const fingers = notes.map(() => 0);
  fretted.forEach((n, k) => { fingers[n.index] = best[k]; });
  return fingers;
}

// The chords a Random-mode note may top: a major or minor triad holding it as
// root, third or fifth, written in stacked thirds the way the pool writes its
// notes. With sharps, C sharp, E, G sharp is one; D flat, F, A flat written
// as C sharp, F, G sharp is not, since F is not on the letter a third above C.
function randomTriads(melody, pool) {
  const spelled = new Map();
  for (const p of pool) spelled.set(p.value % 12, p);
  const triads = [];
  ROLES.slice(0, 3).forEach((_, role) => {
    const rootLetter = letterFrom(melody.letter, -2 * role);
    for (const quality of ['major', 'minor']) {
      const rootPc = (((melody.value - SHAPES[quality][role]) % 12) + 12) % 12;
      const tones = SHAPES[quality].map((semis, i) => {
        const pc = (rootPc + semis) % 12;
        const letter = letterFrom(rootLetter, 2 * i);
        const written = spelled.get(pc);
        return { pc, letter, sign: written ? written.alter : null, written, role: ROLES[i], alter: 0 };
      });
      // Every tone the pool has must sit on its own letter.
      if (tones.every(t => !t.written || t.written.letter === t.letter)) {
        triads.push({ symbol: null, dominant: false, quality, tones });
      }
    }
  });
  return triads;
}

// A Musical-mode chord as this pass uses it: its tones, and whether its third
// is a leading note that must not be doubled.
const fromHarmony = chord => ({
  symbol: chord.symbol,
  quality: chord.quality,
  dominant: chord.symbol === 'V' || chord.symbol === 'V7' || Boolean(chord.resolves),
  tones: chord.tones
});

// The tone of the chord a pitch is, written as the chord writes it, or null.
const toneOf = (chord, pitch) => chord.tones.find(t =>
  t.letter === pitch.letter && t.sign === pitch.alter && t.pc === ((pitch.value % 12) + 12) % 12) || null;

// Notes of the pool below the melody that belong to the chord, each written on
// its tone's letter (merged over the pool note, so its fingerings stay).
function notesBelow(melody, chord, pool) {
  const out = [];
  for (const p of pool) {
    if (p.value >= melody.value) continue;
    const tone = chord.tones.find(t => t.pc === p.value % 12);
    if (!tone) continue;
    const spelling = spellOnLetter(p.value, tone.letter);
    if (!spelling || spelling.alter !== tone.sign) continue;
    out.push({ pitch: { ...p, ...spelling }, tone });
  }
  return out;
}

// True when the notes (lowest first, melody last) make a chord worth reading:
// no two a step apart on the staff, the root or third in the bass, the third
// present in three or more notes (and the seventh in a full four-note seventh
// chord), upper notes within an octave of each other, and no doubled leading
// note, altered note or seventh.
function soundVoicing(notes, chord) {
  for (let i = 1; i < notes.length; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.abs(diatonicIndex(notes[i].pitch) - diatonicIndex(notes[j].pitch)) <= 1) return false;
    }
  }
  const roles = notes.map(n => n.tone.role);
  if (roles[0] !== 'root' && roles[0] !== 'third') return false;
  if (notes.length >= 3 && !roles.includes('third')) return false;
  if (notes.length === 4 && chord.tones.length === 4 && !roles.includes('seventh')) return false;
  for (let i = 2; i < notes.length; i++) {
    if (notes[i].pitch.value - notes[i - 1].pitch.value > 12) return false;
  }
  const count = new Map();
  for (const n of notes) count.set(n.tone, (count.get(n.tone) || 0) + 1);
  for (const [tone, times] of count) {
    if (times < 2) continue;
    if (tone.role === 'seventh' || tone.alter !== 0) return false;
    if (tone.role === 'third' && chord.dominant) return false;
  }
  return true;
}

function voicingWeight(notes, fingerings) {
  const roles = notes.map(n => n.tone.role);
  let w = 1;
  if (notes.length >= 3 && ['root', 'third', 'fifth'].every(r => roles.includes(r))) w *= TUNING.complete;
  const doubled = notes.filter((n, i) => notes.findIndex(m => m.tone === n.tone) !== i);
  for (const n of doubled) {
    if (n.tone.role === 'root') w *= TUNING.doubledRoot;
    if (n.tone.role === 'third') w *= TUNING.doubledThird;
  }
  if (notes.length === 2) {
    const semis = (notes[1].pitch.value - notes[0].pitch.value) % 12;
    if (semis === 3 || semis === 4) w *= TUNING.dyad.third;
    else if (semis === 8 || semis === 9) w *= TUNING.dyad.sixth;
    else if (semis === 0) w *= TUNING.dyad.octave;
    else if (semis === 7) w *= TUNING.dyad.fifth;
  }
  const fretted = fingerings.filter(f => f.fret > 0).map(f => f.fret);
  w *= TUNING.openString ** (fingerings.length - fretted.length);
  const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
  return w * TUNING.narrowSpan[span];
}

// Every way to play a chord of `size` notes topped by `melody`: its notes,
// and the string, fret and finger of each. Lowest note first, melody last.
function voicings(melody, chord, pool, size, position) {
  const top = toneOf(chord, melody);
  if (!top) return [];
  const below = notesBelow(melody, chord, pool);
  const out = [];
  const choose = (from, picked) => {
    if (picked.length === size - 1) {
      const notes = [...picked, { pitch: melody, tone: top }];
      if (!soundVoicing(notes, chord)) return;
      // One fingering per note, each on its own string.
      const place = (i, used, placed) => {
        if (i === notes.length) {
          const fingers = fitsHand(placed, position);
          if (!fingers) return;
          const fingerings = placed.map((f, k) => ({ string: f.string, fret: f.fret, finger: fingers[k] }));
          out.push({ notes, fingerings, weight: voicingWeight(notes, fingerings) });
          return;
        }
        for (const f of notes[i].pitch.fingerings) {
          if (used.has(f.string)) continue;
          used.add(f.string);
          place(i + 1, used, [...placed, f]);
          used.delete(f.string);
        }
      };
      place(0, new Set(), []);
      return;
    }
    for (let k = from; k < below.length; k++) choose(k + 1, [...picked, below[k]]);
  };
  choose(0, []);
  return out;
}

const beatWeight = start =>
  (start === 0 ? TUNING.downbeat : start === 8 ? TUNING.midbeat : TUNING.offbeat);

// Adds chords to the notes of each measure. `bars` holds each measure's
// notes, `pools` its pool (as the melody was drawn from it), `positions` its
// position. In Musical mode `harmony` holds each measure's chords as stored in
// the Score ([{ start, symbol }]) and `key` the key; in Random mode both are
// null and a chord is any triad that fits. `sizes` lists the chord sizes on
// offer. Returns new measures; a note that gets a chord has `chord`, its other
// notes lowest first, and it and they have the one fingering of the chord.
export function addChords({ bars, pools, positions, harmony, key, sizes }, rng) {
  const last = bars.length - 1;
  return bars.map((notes, b) => {
    const chords = harmony ? harmony[b].map(h => chordBySymbol(key, h.symbol)) : null;
    return notes.map((note, i) => {
      if (note.start % 4 !== 0) return note;
      const fits = sizes.filter(s => s <= MAX_SIZE[note.dur]).sort((x, y) => y - x);
      if (!fits.length) return note;
      const endsPhrase = i === notes.length - 1 && (b % PHRASE_LENGTH === PHRASE_LENGTH - 1 || b === last);
      const final = Boolean(harmony) && b === last && i === notes.length - 1;
      const chance = TUNING.rate[harmony ? 'musical' : 'random'] * beatWeight(note.start) *
        (harmony && endsPhrase ? TUNING.cadence : 1);
      if (!final && rng() >= chance) return note;

      const candidates = chords
        ? [fromHarmony(chordAt(chords, note.start))]
        : randomTriads(note.pitch, pools[b]);
      // Any chord takes a size at random, and where that size has no voicing
      // the next smaller one is tried. The final chord, a cadence, wants its
      // root in the bass more than it wants notes: it takes the largest size
      // that has a root-position voicing, and only failing every size one
      // with the third in the bass.
      const first = final ? 0 : fits.indexOf(pick(rng, fits));
      for (const rootOnly of final ? [true, false] : [false]) {
        for (const size of fits.slice(first)) {
          let options = candidates.flatMap(chord => voicings(note.pitch, chord, pools[b], size, positions[b]));
          if (rootOnly) options = options.filter(o => o.notes[0].tone.role === 'root');
          if (!options.length) continue;
          // The bass first, then a voicing over it: a position often offers
          // more voicings with the third in the bass than with the root, and
          // the bass should not depend on how many there happen to be.
          const basses = [...new Set(options.map(o => o.notes[0].tone.role))];
          const bass = weightedPick(rng, basses, basses.map(r => (r === 'root' ? TUNING.rootInBass : 1)));
          options = options.filter(o => o.notes[0].tone.role === bass);
          const chosen = weightedPick(rng, options, options.map(o => o.weight));
          const pitches = chosen.notes.map((n, k) => ({ ...n.pitch, fingerings: [chosen.fingerings[k]] }));
          return { ...note, pitch: pitches[pitches.length - 1], chord: pitches.slice(0, -1) };
        }
      }
      return note;
    });
  });
}
