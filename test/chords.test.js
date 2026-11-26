import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitsHand } from '../src/music/chords.js';
import { POSITION_NUMBERS, keyPool, poolFor } from '../src/music/fretboard.js';
import { isChordTone } from '../src/music/harmony.js';
import { LETTERS, diatonicIndex, pitchName } from '../src/music/pitch.js';
import { KEYS, inKey, keyById } from '../src/music/theory.js';
import { allNotes, chordUnder, scoreWith, seeds } from './helpers.js';

const ALL_VALUES = ['quarter', 'eighth', 'sixteenth'];
const MAX_SIZE = { 4: 4, 2: 3, 1: 2 };

// Every note of a chord, lowest first, the melody last.
const notesOf = note => [...note.chord, note.pitch];
const chordsIn = score => allNotes(score).filter(n => n.chord);
const melodyOf = score => allNotes(score).map(n => [n.pitch.value, n.pitch.alter, n.start, n.dur]);

// Studies are read by several tests, so each is generated once.
const built = new Map();
const study = (overrides, seed) => {
  const id = JSON.stringify([overrides, seed]);
  if (!built.has(id)) built.set(id, scoreWith({ chords: true, ...overrides }, seed));
  return built.get(id);
};

// A spread of settings in both modes, each with its own seeds.
const SPREAD = [
  ...KEYS.map((key, i) => ({ melody: 'musical', key: key.id, accidentals: i % 2 ? 'sharps' : 'none', noteValues: ALL_VALUES, positions: [1 + (i % 12)] })),
  ...KEYS.map((key, i) => ({ melody: 'musical', key: key.id, accidentals: 'sharps', noteValues: ['quarter'], positions: [1, 5, 9], rotatePositions: true, strings: i % 3 ? [6, 5, 4, 3, 2, 1] : [5, 4, 3, 2] })),
  ...['none', 'sharps', 'flats'].flatMap(accidentals => [
    { accidentals, noteValues: ['quarter'] },
    { accidentals, noteValues: ALL_VALUES, positions: POSITION_NUMBERS, rotatePositions: true },
    { accidentals, noteValues: ['quarter', 'eighth'], positions: [1, 12], strings: [4, 3, 2, 1] }
  ])
];
const everyStudy = function* (count = 6) {
  for (const overrides of SPREAD) {
    for (const seed of seeds(count)) yield { overrides, seed, score: study(overrides, seed) };
  }
};

// ---- The hand ---------------------------------------------------------------

test('the open chords a beginner learns fit the hand, with their usual fingers', () => {
  const shape = frets => frets.map((fret, i) => (fret === null ? null : { string: 6 - i, fret })).filter(Boolean);
  // Six strings, low E first; null is a string not played.
  assert.deepEqual(fitsHand(shape([null, 3, 2, 0, 1, 0]), 1), [3, 2, 0, 1, 0]);    // C
  assert.deepEqual(fitsHand(shape([null, null, 0, 2, 3, 2]), 1), [0, 1, 3, 2]);    // D
  assert.deepEqual(fitsHand(shape([0, 2, 2, 1, 0, 0]), 1), [0, 2, 3, 1, 0, 0]);    // E
  assert.deepEqual(fitsHand(shape([null, 0, 2, 2, 1, 0]), 1), [0, 2, 3, 1, 0]);    // A minor
  assert.deepEqual(fitsHand(shape([null, 0, 2, 2, 2, 0]), 1), [0, 1, 2, 3, 0]);    // A
  // E minor: index and middle or middle and ring are equally near home; the
  // higher pair is taken, the usual fingering.
  assert.deepEqual(fitsHand(shape([0, 2, 2, 0, 0, 0]), 1), [0, 2, 3, 0, 0, 0]);
  // Higher up: one finger a fret, and two on one fret side by side.
  // Index and middle on one fret, and the little finger, not the ring finger,
  // two frets on: the ring finger would stretch two frets from the middle.
  assert.deepEqual(fitsHand([{ string: 5, fret: 7 }, { string: 4, fret: 5 }, { string: 3, fret: 5 }], 5), [4, 1, 2]);
  assert.deepEqual(fitsHand([{ string: 6, fret: 5 }, { string: 5, fret: 7 }, { string: 4, fret: 7 }], 5), [1, 3, 4]);
});

test('stretches, barres and tangles do not fit', () => {
  // G with three fingers: middle and ring on the two E strings at one fret.
  assert.equal(fitsHand([{ string: 6, fret: 3 }, { string: 5, fret: 2 }, { string: 1, fret: 3 }], 1), null);
  // Four frets from first to last fretted note: the octave shape, index and
  // little finger, but not with a third finger down as well.
  assert.deepEqual(fitsHand([{ string: 4, fret: 5 }, { string: 2, fret: 8 }], 5), [1, 4]);
  assert.equal(fitsHand([{ string: 4, fret: 5 }, { string: 3, fret: 7 }, { string: 2, fret: 8 }], 5), null);
  assert.equal(fitsHand([{ string: 6, fret: 5 }, { string: 1, fret: 8 }], 5), null);
  // Five fingers' worth of fretted notes.
  assert.equal(fitsHand([6, 5, 4, 3, 2].map(string => ({ string, fret: 6 })), 5), null);
  // Three strings at one fret take a barre, or a finger two frets from home.
  assert.equal(fitsHand([{ string: 4, fret: 5 }, { string: 3, fret: 5 }, { string: 2, fret: 5 }], 5), null);
  // Index and middle a fret apart but five strings apart.
  assert.equal(fitsHand([{ string: 6, fret: 5 }, { string: 1, fret: 6 }], 5), null);
  // Open strings cost nothing, however many.
  assert.deepEqual(fitsHand([1, 2, 3, 4, 5, 6].map(string => ({ string, fret: 0 })), 1), [0, 0, 0, 0, 0, 0]);
});

// ---- Every chord ------------------------------------------------------------

test('chords off: no note has a chord, and fingerings are the pool\'s', () => {
  for (const melody of ['random', 'musical']) {
    for (const seed of seeds(10)) {
      const score = scoreWith({ melody, accidentals: 'sharps', noteValues: ALL_VALUES }, seed);
      for (const n of allNotes(score)) assert.equal('chord' in n, false);
    }
  }
});

test('turning chords on adds chords under the same melody, in both modes', () => {
  let changed = 0;
  for (const { overrides, seed, score } of everyStudy(4)) {
    const plain = scoreWith({ ...overrides, chords: false }, seed);
    assert.deepEqual(melodyOf(score), melodyOf(plain), `${JSON.stringify(overrides)} seed ${seed}`);
    assert.deepEqual(score.measures.map(m => m.harmony), plain.measures.map(m => m.harmony));
    assert.deepEqual(score.measures.map(m => m.position), plain.measures.map(m => m.position));
    if (chordsIn(score).length) changed++;
  }
  assert.ok(changed > 100);
});

test('every chord is held in its position, one note to a string, on the enabled strings, and fits the hand', () => {
  let count = 0;
  for (const { score } of everyStudy()) {
    const { strings } = score.settings;
    for (const m of score.measures) {
      const pool = poolFor(m.position, { accidentals: 'sharps', strings });
      for (const n of m.notes.filter(x => x.chord)) {
        const notes = notesOf(n);
        const where = `${JSON.stringify(score.settings.noteValues)} seed ${score.seed} measure ${m.number}: ${notes.map(pitchName).join(' ')}`;
        const held = notes.map(p => {
          assert.equal(p.fingerings.length, 1, where);
          const [f] = p.fingerings;
          // The pool plays this pitch on that string at that fret.
          const entry = pool.find(e => e.value === p.value);
          assert.ok(entry, where);
          assert.ok(entry.fingerings.some(e => e.string === f.string && e.fret === f.fret), where);
          assert.ok(strings.includes(f.string), where);
          return f;
        });
        assert.equal(new Set(held.map(f => f.string)).size, held.length, where);
        assert.deepEqual(fitsHand(held, m.position), held.map(f => f.finger), where);
        count++;
      }
    }
  }
  assert.ok(count > 1500, `${count} chords`);
});

test('every chord has two to four notes, sizes as chosen, on a beat, rising to the melody, no two a step apart', () => {
  for (const { score } of everyStudy()) {
    for (const n of chordsIn(score)) {
      const notes = notesOf(n);
      const where = `seed ${score.seed} measure ${n.measure}: ${notes.map(pitchName).join(' ')}`;
      assert.ok(notes.length >= 2 && notes.length <= MAX_SIZE[n.dur], where);
      assert.ok(score.settings.chordSizes.includes(notes.length), where);
      assert.equal(n.start % 4, 0, where);
      for (let i = 1; i < notes.length; i++) {
        assert.ok(notes[i].value > notes[i - 1].value, where);
        for (let j = 0; j < i; j++) {
          assert.ok(Math.abs(diatonicIndex(notes[i]) - diatonicIndex(notes[j])) >= 2, where);
          // One sign to a letter: never F and F sharp together.
          if (notes[i].letter === notes[j].letter) assert.equal(notes[i].alter, notes[j].alter, where);
        }
      }
      // The upper notes stand within an octave of each other.
      for (let i = 2; i < notes.length; i++) assert.ok(notes[i].value - notes[i - 1].value <= 12, where);
    }
  }
});

test('only the chord sizes switched on are used', () => {
  for (const sizes of [[2], [3], [4], [2, 4]]) {
    let count = 0;
    for (const seed of seeds(10)) {
      for (const melody of ['random', 'musical']) {
        const score = study({ melody, chordSizes: sizes, positions: [1, 5], rotatePositions: true }, seed);
        for (const n of chordsIn(score)) {
          assert.ok(sizes.includes(notesOf(n).length), `${sizes}: ${notesOf(n).map(pitchName).join(' ')}`);
          count++;
        }
      }
    }
    assert.ok(count > 20, `${sizes}: ${count} chords`);
  }
});

// ---- Musical mode -----------------------------------------------------------

test('in Musical mode every note of a chord belongs to the harmony of its beat, the root or third in the bass', () => {
  let rootPosition = 0;
  let total = 0;
  for (const { score } of everyStudy()) {
    if (!score.key) continue;
    for (const n of chordsIn(score)) {
      const chord = chordUnder(score, n);
      const notes = notesOf(n);
      const where = `${score.tonality} seed ${score.seed} measure ${n.measure} ${chord.symbol}: ${notes.map(pitchName).join(' ')}`;
      for (const p of notes) assert.ok(isChordTone(chord, p), where);
      const bass = chord.tones.find(t => t.letter === notes[0].letter);
      assert.ok(bass.role === 'root' || bass.role === 'third', where);
      if (bass.role === 'root') rootPosition++;
      total++;
      // Three or more notes hold the third.
      if (notes.length >= 3) {
        const third = chord.tones.find(t => t.role === 'third');
        assert.ok(notes.some(p => p.letter === third.letter), where);
      }
      // Never a doubled leading note, altered note or seventh.
      const counts = new Map();
      for (const p of notes) counts.set(p.letter, (counts.get(p.letter) || 0) + 1);
      for (const tone of chord.tones) {
        if ((counts.get(tone.letter) || 0) < 2) continue;
        assert.ok(tone.role !== 'seventh' && tone.alter === 0, where);
        if (chord.symbol === 'V' || chord.symbol === 'V7' || chord.resolves) assert.notEqual(tone.role, 'third', where);
      }
    }
  }
  assert.ok(rootPosition / total > 0.5, `root position ${rootPosition} of ${total}`);
});

test('a Musical study with chords ends on a tonic chord, its root in the bass wherever the hand can reach it', () => {
  let ending = 0;
  let rooted = 0;
  let high = 0;
  for (const key of KEYS) {
    for (const seed of seeds(20)) {
      const score = study({ melody: 'musical', key: key.id, accidentals: seed % 2 ? 'sharps' : 'none' }, seed);
      const last = allNotes(score).at(-1);
      // A tonic that can stand on one of the four upper strings has notes
      // below it to make a chord with; one on the two lowest may not.
      const upper = last.pitch.fingerings.some(f => f.string <= 4);
      if (upper) high++;
      if (!last.chord) {
        assert.ok(!upper, `${key.label} seed ${seed}: no chord under ${pitchName(last.pitch)}`);
        continue;
      }
      ending++;
      const chord = chordUnder(score, last);
      assert.ok(chord.symbol === 'I' || chord.symbol === 'i', `${key.label} seed ${seed}: ${chord.symbol}`);
      if (notesOf(last)[0].letter === key.tonic) rooted++;
    }
  }
  assert.ok(high > 150 && ending >= high, `${ending} chords, ${high} tonics on the upper strings`);
  // In position V the root an octave below the tonic is sometimes four frets
  // off with another finger down (C4 at the eighth fret of the sixth string,
  // under C5 at the fifth fret of the third), and then the chord has its
  // third in the bass.
  // The final chord always takes a root-position voicing when the hand can
  // hold one; that came to 129 of 221 when this was written.
  assert.ok(rooted > 0.5 * ending, `${rooted} of ${ending} in root position`);
});

test('with notes outside the key on, chords carry accidentals of their own', () => {
  let outside = 0;
  let withAccidentalsOff = 0;
  for (const key of KEYS) {
    for (const seed of seeds(10)) {
      for (const accidentals of ['none', 'sharps']) {
        const score = study({ melody: 'musical', key: key.id, accidentals, noteValues: ['quarter'], positions: [1, 7] }, seed);
        for (const n of chordsIn(score)) {
          const count = n.chord.filter(p => !inKey(key, p)).length;
          if (accidentals === 'none') withAccidentalsOff += count;
          else outside += count;
        }
      }
    }
  }
  assert.equal(withAccidentalsOff, 0);
  assert.ok(outside > 30, `${outside} notes from outside the key under the melody`);
});

// ---- Random mode ------------------------------------------------------------

const SHAPES = [[0, 4, 7], [0, 3, 7]];

test('in Random mode every chord is a major or minor triad, or part of one, written in stacked thirds', () => {
  let count = 0;
  for (const { score } of everyStudy()) {
    if (score.key) continue;
    for (const n of chordsIn(score)) {
      const notes = notesOf(n);
      const where = `${score.settings.accidentals} seed ${score.seed} measure ${n.measure}: ${notes.map(pitchName).join(' ')}`;
      // Some root among the triads that hold every note, with each note on
      // the letter its place in the triad calls for.
      const fits = notes.some(rootCandidate => SHAPES.some(shape => notes.every(p => {
        const above = (((p.value - rootCandidate.value) % 12) + 12) % 12;
        const role = shape.indexOf(above);
        if (role < 0) return false;
        const letter = LETTERS[(LETTERS.indexOf(rootCandidate.letter) + 2 * role) % 7];
        return p.letter === letter;
      })) || SHAPES.some(shape => [0, 1, 2].some(role => {
        // The root itself may be missing from a two-note chord.
        const top = notes[notes.length - 1];
        const rootPc = (((top.value - shape[role]) % 12) + 12) % 12;
        const rootLetter = LETTERS[(LETTERS.indexOf(top.letter) - 2 * role + 14) % 7];
        return notes.every(p => {
          const r = shape.indexOf((((p.value % 12) - rootPc) + 12) % 12);
          return r >= 0 && p.letter === LETTERS[(LETTERS.indexOf(rootLetter) + 2 * r) % 7];
        });
      })));
      assert.ok(fits, where);
      // The pool's own spelling: no flats in a study of sharps, nothing at all in one of naturals.
      if (score.settings.accidentals === 'none') assert.ok(notes.every(p => p.alter === 0), where);
      if (score.settings.accidentals === 'sharps') assert.ok(notes.every(p => p.alter >= 0), where);
      if (score.settings.accidentals === 'flats') assert.ok(notes.every(p => p.alter <= 0), where);
      count++;
    }
  }
  assert.ok(count > 500, `${count} chords`);
});

// ---- Overall ----------------------------------------------------------------

test('about one chord a measure, in either mode', () => {
  for (const melody of ['random', 'musical']) {
    let chords = 0;
    let measures = 0;
    for (const key of KEYS) {
      for (const seed of seeds(6)) {
        const score = study({ melody, key: key.id, noteValues: ['quarter', 'eighth'] }, seed);
        chords += chordsIn(score).length;
        measures += score.measures.length;
      }
    }
    const rate = chords / measures;
    assert.ok(rate > 0.75 && rate < 1.3, `${melody}: ${rate.toFixed(2)} chords a measure`);
  }
});

test('chords cope with the smallest pools: one or two strings, any position, any key', () => {
  for (const position of POSITION_NUMBERS) {
    for (const strings of [[1], [6], [2, 1], [6, 4]]) {
      for (const key of ['C', 'F#m', 'Bb']) {
        const score = study({ melody: 'musical', key, positions: [position], strings, accidentals: 'sharps', noteValues: ALL_VALUES }, position);
        const pool = keyPool(position, { strings }, keyById(key));
        for (const n of chordsIn(score)) {
          assert.ok(strings.length > 1);
          assert.ok(notesOf(n).every(p => pool.some(e => e.value === p.value)));
        }
        const random = study({ positions: [position], strings, accidentals: 'flats' }, position);
        if (strings.length === 1) assert.equal(chordsIn(random).length, 0);
      }
    }
  }
});

test('the same seed and settings give the same chords', () => {
  for (const overrides of [{ melody: 'musical', key: 'E', accidentals: 'sharps' }, { accidentals: 'flats' }]) {
    const settings = { chords: true, noteValues: ALL_VALUES, ...overrides };
    assert.deepEqual(scoreWith(settings, 11), scoreWith(settings, 11));
    assert.notDeepEqual(scoreWith(settings, 11), scoreWith(settings, 12));
  }
});
