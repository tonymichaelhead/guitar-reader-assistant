import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ROLES, chordBySymbol, chordsInUse, isChordTone, planHarmony, progressions
} from '../src/music/harmony.js';
import { LETTERS, NATURAL_PC } from '../src/music/pitch.js';
import { mulberry32 } from '../src/music/rng.js';
import { KEYS, keyById } from '../src/music/theory.js';
import { scoreWith, seeds } from './helpers.js';

const symbols = list => list.map(c => c.symbol);
const DOMINANTS = ['V', 'V7', 'v'];
const TONIC = { major: 'I', minor: 'i' };
const flat = progression => progression.measures.flat();

// Every chord of every key, chromatic ones included.
const everyChord = key => [...chordsInUse(key, true), ...chordsInUse(key, false), chordBySymbol(key, 'I')]
  .filter(Boolean);

test('every chord is spelled in stacked thirds with the intervals of its quality', () => {
  const SHAPES = { major: [0, 4, 7], minor: [0, 3, 7], dom7: [0, 4, 7, 10] };
  for (const key of KEYS) {
    for (const chord of everyChord(key)) {
      const where = `${key.label} ${chord.symbol}`;
      const root = chord.tones[0];
      chord.tones.forEach((tone, i) => {
        assert.equal(tone.role, ROLES[i], where);
        // Its letter is two letters above the previous tone's.
        assert.equal(tone.letter, LETTERS[(LETTERS.indexOf(root.letter) + 2 * i) % 7], where);
        assert.equal(tone.pc, (NATURAL_PC[tone.letter] + tone.sign + 12) % 12, where);
        assert.equal((tone.pc - root.pc + 12) % 12, SHAPES[chord.quality][i], where);
        // Never a double sharp or flat.
        assert.ok(Math.abs(tone.sign) <= 1, where);
      });
      assert.equal(chord.chromatic, chord.tones.some(t => t.alter !== 0), where);
    }
  }
});

test('the chords of each key: diatonic ones always, chromatic ones only with notes outside the key on', () => {
  const DIATONIC = { major: 'I ii iii IV V V7 vi', minor: 'i III iv v VI VII' };
  const CHROMATIC = {
    major: 'I ii iii IV V V7 vi V7/V V7/vi V7/ii V7/IV iv ♭VI ♭VII',
    minor: 'i III iv VI VII V V7 IV V7/iv V7/V'
  };
  for (const key of KEYS) {
    const off = chordsInUse(key, false);
    assert.equal(symbols(off).join(' '), DIATONIC[key.mode], key.label);
    assert.ok(off.every(c => !c.chromatic), key.label);
    // V7/V in C sharp minor would need F double sharp: it is the only chord a key loses.
    const expected = key.id === 'C#m' ? CHROMATIC.minor.replace(' V7/V', '') : CHROMATIC[key.mode];
    assert.equal(symbols(chordsInUse(key, true)).join(' '), expected, key.label);
  }
  assert.equal(chordBySymbol(keyById('C#m'), 'V7/V'), null);
});

test('chords are spelled as the key needs: F sharp in V7/V of C, G sharp in the dominant of A minor', () => {
  const tones = (id, symbol) => chordBySymbol(keyById(id), symbol).tones
    .map(t => t.letter + (t.sign === 1 ? '♯' : t.sign === -1 ? '♭' : '')).join(' ');
  assert.equal(tones('C', 'V7/V'), 'D F♯ A C');
  assert.equal(tones('C', '♭VI'), 'A♭ C E♭');
  assert.equal(tones('C', 'iv'), 'F A♭ C');
  assert.equal(tones('F', 'V7/IV'), 'F A C E♭');
  assert.equal(tones('E', 'V7/vi'), 'G♯ B♯ D♯ F♯');
  assert.equal(tones('Am', 'V'), 'E G♯ B');
  assert.equal(tones('Am', 'v'), 'E G B');
  assert.equal(tones('Am', 'IV'), 'D F♯ A');
  assert.equal(tones('F#m', 'V7'), 'C♯ E♯ G♯ B');
  assert.equal(tones('Gm', 'I'), 'G B D');
  // A pitch is a chord tone only as the chord writes it.
  const c = chordBySymbol(keyById('C'), 'V7/V');
  assert.ok(isChordTone(c, { letter: 'F', alter: 1 }));
  assert.ok(!isChordTone(c, { letter: 'F', alter: 0 }));
  assert.ok(!isChordTone(c, { letter: 'G', alter: -1 }));
});

test('every progression follows the phrase model', () => {
  for (const key of KEYS) {
    for (const chromatic of [false, true]) {
      for (const closed of [false, true]) {
        for (const p of progressions(key, { closed, chromatic })) {
          const chords = flat(p);
          const where = `${key.label} ${closed ? 'closed' : 'open'}: ${p.measures.map(m => symbols(m).join(' ')).join(' | ')}`;
          assert.equal(p.measures.length, 4, where);
          // One chord in the first and last measures, at most two in the others.
          assert.equal(p.measures[0].length, 1, where);
          assert.equal(p.measures[3].length, 1, where);
          assert.ok(p.measures.every(m => m.length >= 1 && m.length <= 2), where);
          assert.equal(chords[0].symbol, TONIC[key.mode], where);
          const last = chords.at(-1).symbol;
          if (closed) {
            assert.equal(last, TONIC[key.mode], where);
            assert.ok(DOMINANTS.includes(chords.at(-2).symbol), where);
          } else {
            assert.equal(last, chromatic || key.mode === 'major' ? 'V' : 'v', where);
          }
          for (let i = 1; i < chords.length; i++) {
            const before = chords[i - 1];
            // A secondary dominant goes straight to the chord it is named after.
            if (before.resolves) assert.equal(chords[i].symbol, before.resolves, where);
            // Only the tonic repeats, and only from one measure to the next.
            if (chords[i] === before) {
              assert.equal(before.symbol, TONIC[key.mode], where);
              assert.ok(p.measures.some(m => m[0] === chords[i] && m.length === 1), where);
            }
            // The dominant never moves back to a predominant chord: only home,
            // or to the deceptive vi (VI in minor), perhaps through its own
            // dominant.
            if (DOMINANTS.includes(before.symbol)) {
              const goal = chords[i].resolves || chords[i].symbol;
              assert.ok(['I', 'i', 'vi', 'VI'].includes(goal), where);
            }
          }
          assert.ok(chords.every(c => chromatic || !c.chromatic), where);
          assert.ok(chords.every(c => !c.finalOnly), where);
          assert.ok(p.weight > 0, where);
        }
      }
    }
  }
});

test('each kind of phrase has many progressions to draw from', () => {
  const count = (id, closed, chromatic) => progressions(keyById(id), { closed, chromatic }).length;
  // Exact for one key of each mode: a change here is a change to the grammar.
  assert.deepEqual(
    [count('C', false, false), count('C', true, false), count('C', false, true), count('C', true, true)],
    [242, 150, 792, 342]);
  assert.deepEqual(
    [count('Am', false, false), count('Am', true, false), count('Am', false, true), count('Am', true, true)],
    [105, 42, 324, 169]);
  for (const key of KEYS) {
    for (const closed of [false, true]) {
      for (const chromatic of [false, true]) assert.ok(count(key.id, closed, chromatic) >= 40, key.label);
    }
  }
});

test('the weights favour one chord per measure, and colour chords stay occasional', () => {
  for (const id of ['C', 'Am']) {
    for (const closed of [false, true]) {
      const list = progressions(keyById(id), { closed, chromatic: true });
      const total = list.reduce((s, p) => s + p.weight, 0);
      const share = test => list.filter(test).reduce((s, p) => s + p.weight, 0) / total;
      const single = share(p => p.measures.every(m => m.length === 1));
      const colour = share(p => flat(p).some(c => c.colour));
      assert.ok(single > 0.55 && single < 0.75, `${id}: one chord per measure ${single.toFixed(2)}`);
      assert.ok(colour > 0.15 && colour < 0.5, `${id}: colour chords ${colour.toFixed(2)}`);
    }
  }
});

test('planHarmony alternates open and closed phrases and copes with any length', () => {
  const key = keyById('G');
  for (const barCount of [1, 2, 3, 4, 5, 7, 16]) {
    for (const seed of seeds(10)) {
      const phrases = planHarmony({ barCount, key, chromatic: seed % 2 === 0 }, mulberry32(seed));
      assert.equal(phrases.reduce((n, p) => n + p.measures.length, 0), barCount);
      phrases.forEach((phrase, i) => {
        assert.equal(phrase.closed, i === phrases.length - 1 || i % 2 === 1);
        const chords = phrase.measures.flat();
        if (phrase.closed) assert.equal(chords.at(-1).symbol, 'I', `${barCount} measures`);
        else assert.equal(chords.at(-1).symbol, 'V', `${barCount} measures`);
      });
    }
  }
});

test('a study records its harmony, and it is one of the listed progressions', () => {
  for (const key of KEYS) {
    for (const accidentals of ['none', 'sharps']) {
      for (const seed of seeds(8)) {
        const score = scoreWith({ melody: 'musical', key: key.id, accidentals }, seed);
        const chromatic = accidentals !== 'none';
        for (let first = 0; first < 16; first += 4) {
          const measures = score.measures.slice(first, first + 4).map(m => m.harmony);
          for (const harmony of measures) {
            assert.ok(harmony.length === 1 || harmony.length === 2);
            assert.deepEqual(harmony.map(h => h.start), harmony.length === 1 ? [0] : [0, 8]);
          }
          const written = measures.map(h => h.map(c => c.symbol).join(' ')).join(' | ');
          const closed = first === 12 || first === 4;
          const listed = progressions(key, { closed, chromatic })
            .map(p => p.measures.map(m => symbols(m).join(' ')).join(' | '));
          // The Picardy third may replace the very last tonic.
          const asListed = first === 12 ? written.replace(/I$/, 'i') : written;
          assert.ok(listed.includes(written) || (key.mode === 'minor' && listed.includes(asListed)),
            `${key.label} seed ${seed}: ${written}`);
        }
      }
    }
  }
});

test('a minor study with notes outside the key sometimes ends on a major tonic, and only then', () => {
  let picardy = 0;
  for (const key of KEYS) {
    for (const accidentals of ['none', 'sharps']) {
      for (const seed of seeds(20)) {
        const score = scoreWith({ melody: 'musical', key: key.id, accidentals }, seed);
        score.measures.forEach((m, i) => {
          for (const { symbol } of m.harmony) {
            if (symbol !== 'I' || key.mode === 'major') continue;
            assert.equal(accidentals, 'sharps');
            assert.equal(i, 15);
            picardy++;
          }
        });
      }
    }
  }
  assert.ok(picardy > 0);
});

test('many different progressions turn up across studies', () => {
  const seen = new Set();
  for (const seed of seeds(60)) {
    const score = scoreWith({ melody: 'musical', key: 'D', accidentals: 'sharps' }, seed);
    for (let first = 0; first < 16; first += 4) {
      seen.add(score.measures.slice(first, first + 4).map(m => m.harmony.map(h => h.symbol).join(' ')).join('|'));
    }
  }
  assert.ok(seen.size >= 60, `${seen.size} different progressions in 240 phrases`);
});
