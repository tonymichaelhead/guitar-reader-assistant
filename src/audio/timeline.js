// What to sound and when: a Score turned into timed events. Pure, so it runs in
// Node. Time is counted in sixteenths, as in the Score, so the tempo only
// enters when the player turns sixteenths into seconds.

const BAR = 16;  // sixteenths in a 4/4 measure
const BEAT = 4;

// Guitar sounds an octave below its written pitch, and a pitch's `value` counts
// written semitones from C0 with C4 = 48: so `value` is already the MIDI number
// of the note that sounds (written C4 sounds C3, MIDI 48).
export const frequencyOf = value => 440 * 2 ** ((value - 69) / 12);

// Tempo is in quarter notes a minute, and a quarter is four sixteenths.
export const secondsPerSixteenth = bpm => 15 / bpm;

const clicksOver = (from, bars) =>
  Array.from({ length: bars * (BAR / BEAT) }, (_, i) => ({ at: from + i * BEAT, accent: i % (BAR / BEAT) === 0 }));

// One pass of the study from bar `fromBar` to the end.
//   notes:   [{ at, dur, bar, start, values }], `values` every sounding note
//            lowest first (a chord's notes, then the melody note on top)
//   beats:   a click for every beat of the bars played, downbeats accented; the
//            player sounds them only while the metronome is on
//   countIn: one bar of clicks before the first note, when asked for
//   offset:  where the music starts (16 after a count-in, else 0)
//   length:  the span of the music, from offset to the end of the last bar
export function playbackEvents(score, { fromBar = 1, countIn = false } = {}) {
  const total = score.measures.length;
  const first = Math.min(Math.max(1, Math.floor(fromBar) || 1), total);
  const offset = countIn ? BAR : 0;
  const played = score.measures.slice(first - 1);

  const notes = played.flatMap((measure, i) => measure.notes.map(note => ({
    at: offset + i * BAR + note.start,
    dur: note.dur,
    bar: measure.number,
    start: note.start,
    values: [...(note.chord || []), note.pitch].map(p => p.value)
  })));

  return {
    fromBar: first,
    notes,
    beats: clicksOver(offset, played.length),
    countIn: countIn ? clicksOver(0, 1) : [],
    offset,
    length: played.length * BAR
  };
}
