// Entry point of the music core: settings + seed -> Score.
//
// Score = {
//   seed, settings,
//   key (a key id from theory.js, or null: Random mode has no key),
//   tonality (the key's label, or null),
//   measures: [{ number, position, notes: [{ pitch, start, dur }], harmony? }]
// }
// `start` and `dur` are in sixteenths from the start of the measure; `pitch`
// is { letter, octave, alter, value, fingerings } (see pitch.js, fretboard.js).
// `harmony`, in Musical mode only, is the measure's chords: [{ start, symbol }],
// one from the start and perhaps a second from beat 3 (start 8), each symbol
// a chord of the key (harmony.js).
// `chord`, on a note that has one (chords on), lists the chord's other notes,
// lowest first, all below `pitch`. Then `pitch` and each of them carry exactly
// one fingering: the string, fret and finger the chord is held with.
import { addChords } from './chords.js';
import { keyPool, poolFor } from './fretboard.js';
import { musicalMelody } from './musical-melody.js';
import { planPositions } from './positions.js';
import { randomMelody } from './random-melody.js';
import { randomRhythm } from './rhythm.js';
import { deriveSeed, mulberry32 } from './rng.js';
import { DEFAULT_KEY, keyById } from './theory.js';

const CHORD_SIZES = [2, 3, 4];
// The random stream of the chords, apart from the melody's (see deriveSeed).
const CHORD_STREAM = 1;

export function generateScore(settings, seed) {
  const rng = mulberry32(seed);
  const count = settings.measures;
  const positions = planPositions(settings, count, rng);
  const musical = settings.melody === 'musical';
  // Settings that name no key on offer (they did not come through `sanitize`)
  // get the default one, so Musical mode is never without a key.
  const key = musical ? keyById(settings.key) || keyById(DEFAULT_KEY) : null;

  // Musical mode is given every note of the position, spelled for the key, and
  // decides for itself whether to leave the scale. Random mode draws straight
  // from the pool its accidentals setting describes.
  const { strings, accidentals } = settings;
  const byPosition = new Map();
  const pools = positions.map(position => {
    if (!byPosition.has(position)) {
      byPosition.set(position, musical
        ? keyPool(position, { strings }, key)
        : poolFor(position, { accidentals, strings }));
    }
    return byPosition.get(position);
  });

  let bars;
  let harmony = null;
  if (musical) {
    ({ bars, harmony } = musicalMelody({ pools, positions, settings, key }, rng));
  } else {
    const rhythm = randomRhythm(settings.noteValues, count, rng);
    bars = randomMelody({ pools, rhythm, maxLeapSteps: settings.maxLeapSteps }, rng);
  }

  if (settings.chords === true) {
    const sizes = Array.isArray(settings.chordSizes) && settings.chordSizes.length
      ? CHORD_SIZES.filter(s => settings.chordSizes.includes(s))
      : CHORD_SIZES;
    bars = addChords({ bars, pools, positions, harmony, key, sizes }, mulberry32(deriveSeed(seed, CHORD_STREAM)));
  }

  return {
    seed,
    settings: structuredClone(settings),
    key: key ? key.id : null,
    tonality: key ? key.label : null,
    measures: positions.map((position, i) => ({
      number: i + 1,
      position,
      notes: bars[i],
      ...(harmony ? { harmony: harmony[i] } : {})
    }))
  };
}
