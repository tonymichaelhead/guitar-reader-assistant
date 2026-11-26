import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frequencyOf, playbackEvents, secondsPerSixteenth } from '../src/audio/timeline.js';
import { allNotes, scoreWith, seeds } from './helpers.js';

const near = (a, b, tolerance = 1e-9) => Math.abs(a - b) <= tolerance;

const STUDIES = [
  {},
  { noteValues: ['quarter', 'eighth', 'sixteenth'] },
  { noteValues: ['quarter', 'eighth'], melody: 'musical', key: 'D', accidentals: 'sharps' },
  { chords: true, noteValues: ['quarter', 'eighth'] },
  { chords: true, melody: 'musical', key: 'Am' }
];

test('every note is played once, in order, at its place in the bar', () => {
  for (const overrides of STUDIES) {
    for (const seed of seeds(10)) {
      const score = scoreWith(overrides, seed);
      const { notes, offset, length } = playbackEvents(score);
      const written = allNotes(score);
      assert.equal(offset, 0);
      assert.equal(length, score.measures.length * 16);
      assert.equal(notes.length, written.length);
      notes.forEach((event, i) => {
        const note = written[i];
        assert.equal(event.bar, note.measure);
        assert.equal(event.start, note.start);
        assert.equal(event.dur, note.dur);
        assert.equal(event.at, (note.measure - 1) * 16 + note.start);
        if (i > 0) assert.ok(event.at >= notes[i - 1].at + notes[i - 1].dur);
      });
    }
  }
});

test('a chord sounds all its notes, lowest first, with the melody note on top', () => {
  let chords = 0;
  for (const seed of seeds(20)) {
    const score = scoreWith({ chords: true }, seed);
    const written = allNotes(score);
    playbackEvents(score).notes.forEach((event, i) => {
      const note = written[i];
      assert.equal(event.values.at(-1), note.pitch.value);
      assert.equal(event.values.length, 1 + (note.chord ? note.chord.length : 0));
      for (let j = 1; j < event.values.length; j++) assert.ok(event.values[j] > event.values[j - 1]);
      if (note.chord) chords++;
    });
  }
  assert.ok(chords > 0, 'the studies had chords to check');
});

test('starting from a later bar leaves out the bars before it', () => {
  const score = scoreWith({ noteValues: ['quarter', 'eighth'] }, 7);
  const { notes, beats, length, fromBar } = playbackEvents(score, { fromBar: 5 });
  assert.equal(fromBar, 5);
  assert.equal(length, (score.measures.length - 4) * 16);
  assert.equal(notes[0].bar, 5);
  assert.equal(notes[0].at, 0);
  assert.equal(notes.length, allNotes(score).filter(n => n.measure >= 5).length);
  for (const event of notes) assert.equal(event.at, (event.bar - 5) * 16 + event.start);
  assert.equal(beats.length, (score.measures.length - 4) * 4);
});

test('a start bar out of range is brought into it', () => {
  const score = scoreWith({}, 3);
  assert.equal(playbackEvents(score, { fromBar: 0 }).fromBar, 1);
  assert.equal(playbackEvents(score, { fromBar: -4 }).fromBar, 1);
  assert.equal(playbackEvents(score, { fromBar: 99 }).fromBar, score.measures.length);
  assert.equal(playbackEvents(score, { fromBar: 'x' }).fromBar, 1);
});

test('a count-in is one bar of four clicks, the first accented, and the music waits for it', () => {
  const score = scoreWith({}, 11);
  const plain = playbackEvents(score);
  const counted = playbackEvents(score, { countIn: true });
  assert.equal(counted.offset, 16);
  assert.deepEqual(counted.countIn, [
    { at: 0, accent: true }, { at: 4, accent: false }, { at: 8, accent: false }, { at: 12, accent: false }
  ]);
  assert.deepEqual(plain.countIn, []);
  counted.notes.forEach((event, i) => assert.equal(event.at, plain.notes[i].at + 16));
  assert.equal(counted.beats[0].at, 16);
  assert.equal(counted.length, plain.length);
});

test('the metronome beats every quarter, with the downbeat of each bar accented', () => {
  const score = scoreWith({}, 2);
  const { beats } = playbackEvents(score);
  assert.equal(beats.length, score.measures.length * 4);
  beats.forEach((beat, i) => {
    assert.equal(beat.at, i * 4);
    assert.equal(beat.accent, i % 4 === 0);
  });
});

test('a value is the MIDI number of the note that sounds, an octave below the written one', () => {
  assert.ok(near(frequencyOf(69), 440));
  // The open low E string, written E3 (value 40), sounds E2.
  assert.ok(near(frequencyOf(40), 82.4069, 1e-3));
  // Written C4 (value 48) sounds C3.
  assert.ok(near(frequencyOf(48), 130.8128, 1e-3));
});

test('a sixteenth lasts a quarter of a beat', () => {
  assert.equal(secondsPerSixteenth(60), 0.25);
  assert.equal(secondsPerSixteenth(120), 0.125);
});
