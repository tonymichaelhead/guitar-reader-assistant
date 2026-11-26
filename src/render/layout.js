// Engraving geometry. Pure functions: a Score goes in, coordinates come out,
// and nothing here touches the DOM (so it can be unit-tested in Node).
// Rules and sources are written up in docs/engraving.md.
import { FLAT_ORDER, SHARP_ORDER, signatureAlter, staffStep } from '../music/pitch.js';
import { keyById, signatureOf } from '../music/theory.js';
import { METRICS, SPACE as S } from './glyphs.js';

export const PAGE = {
  left: 16,
  right: 16,
  clefWidth: 3.7 * S,
  timeWidth: 2.5 * S,
  systemTop: 8.5 * S,      // headroom above the first staff for ledger notes and markings
  systemGap: 17 * S,       // from one staff's top line to the next
  bottom: 6.5 * S,
  minWidth: 480,
  maxWidth: 960
};

// Horizontal space a note takes, by duration in sixteenths (Gould's table).
const ADVANCE = { 1: 2.0 * S, 2: 2.5 * S, 4: 3.5 * S };
const BAR_LEAD = 1.4 * S;          // barline to the centre of the first notehead
const FINAL_BAR_EXTRA = 0.9 * S;   // room for the thin-thick final barline
const ACCIDENTAL_FIRST = 0.8 * S;  // extra room for an accidental on a measure's first note
const ACCIDENTAL_TIGHT = 0.85 * S; // ... or after an eighth or sixteenth
const ACCIDENTAL_GAP = 0.25 * S;   // notehead to the nearest accidental
const COLUMN_GAP = 0.2 * S;        // between columns of accidentals in a chord
// Signs this many steps apart or more stand in one column without touching:
// a seventh, three spaces, clears even a flat's tall stem.
const COLUMN_CLEARANCE = 6;
const SIGN_WIDTH = { sharp: METRICS.sharpWidth * S, flat: METRICS.flatWidth * S, natural: METRICS.naturalWidth * S };
const MIN_STRETCH = 0.8;           // how far note spacing may be squeezed to fit a system
const SHORT_SYSTEM_STRETCH = 1.25; // a short last system is not stretched to full width

const CLEF_INSET = 0.45 * S;       // left end of the staff to the clef
// Key signature. The octave each sign is written in on a treble staff, in the
// order a signature adds them: sharps F5 C5 G5 D5 A4 E5 B4, flats B4 E5 A4 D5
// G4 C5 F4.
const KEY_SIGN_OCTAVES = { sharp: [5, 5, 5, 5, 4, 5, 4], flat: [4, 5, 4, 5, 4, 5, 4] };
const KEY_SIGN_WIDTH = { sharp: METRICS.sharpWidth * S, flat: METRICS.flatWidth * S };
const KEY_AFTER_CLEF = 1.0 * S;    // right edge of the clef to the first sign
const KEY_SIGN_GAP = 0;            // between signs: they stand edge to edge
const KEY_TRAIL = 1.0 * S;         // last sign to the time signature's room, or to the first measure
// Left end of the staff to the first sign.
const KEY_START = CLEF_INSET + METRICS.gClefWidth * S + KEY_AFTER_CLEF;

const HEAD = METRICS.noteheadWidth * S;
const STEM = METRICS.stem * S;
const STEM_LENGTH = 3.5 * S;
const BEAMED_STEM = 3.25 * S;      // shortest stem in a group of eighths
const BEAMED_STEM_16 = 3.75 * S;   // ... and in a group with sixteenths (2.5 to the inner beam)
const MAX_SLANT = 1 * S;
const MIDDLE_STEP = 4;             // the middle staff line, in steps above the bottom line

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Layout width (in SVG units) for a container of the given pixel width: full
// size on wide screens, fewer and larger measures per line on narrow ones.
export const viewWidthFor = containerPx =>
  clamp(Math.round(containerPx * 1.1), PAGE.minWidth, PAGE.maxWidth);

// The sign that writes an alteration.
export const accidentalSign = alter => (alter === 1 ? 'sharp' : alter === -1 ? 'flat' : 'natural');

// Which accidental sign each note of a measure needs. When the measure begins
// the key signature (a count: sharps when positive, flats when negative) is in
// force for every octave of its letters. A sign beside a note then holds for
// that line or space, in that octave only, until the barline. A note is marked
// exactly when its alteration differs from what is in force, with the sign of
// its own alteration: repeats are not re-marked, leaving the signature takes a
// natural, and coming back to it in the same measure takes the sharp or flat
// again. There are no courtesy accidentals.
export function resolveAccidentals(notes, signature = 0) {
  const inForce = new Map();
  return notes.map(({ pitch }) => {
    const place = pitch.letter + pitch.octave;
    const current = inForce.has(place) ? inForce.get(place) : signatureAlter(signature, pitch.letter);
    if (pitch.alter === current) return null;
    inForce.set(place, pitch.alter);
    return accidentalSign(pitch.alter);
  });
}

// The signs of a key signature on a staff whose bottom line is at `bottom`,
// the first with its left edge at `x`. Each is { sign, x, y }: its left edge
// and its line or space, as for an accidental beside a note.
export function placeKeySignature(signature, x, bottom) {
  const sign = signature > 0 ? 'sharp' : 'flat';
  const letters = signature > 0 ? SHARP_ORDER : FLAT_ORDER;
  return letters.slice(0, Math.abs(signature)).map((letter, i) => ({
    sign,
    x: x + i * (KEY_SIGN_WIDTH[sign] + KEY_SIGN_GAP),
    y: bottom - staffStep({ letter, octave: KEY_SIGN_OCTAVES[sign][i] }) * (S / 2)
  }));
}

// The room a key signature takes out of a system, between the clef's room and
// whatever follows: the time signature or the first measure. Without a
// signature it takes none, and the system is laid out as it was before keys.
function keySignatureWidth(signature) {
  const count = Math.abs(signature);
  if (count === 0) return 0;
  const signs = count * KEY_SIGN_WIDTH[signature > 0 ? 'sharp' : 'flat'] + (count - 1) * KEY_SIGN_GAP;
  return KEY_START + signs + KEY_TRAIL - PAGE.clefWidth;
}

// A notehead on a staff whose bottom line is at `bottom`: its height and the
// ledger lines it needs. `heads` lists it as the one notehead of the note,
// with where its accidental ends on the right (x being the notehead's centre).
export function placeNote(pitch, x, bottom, accidental = null) {
  const steps = staffStep(pitch);
  const ledgers = [];
  for (let k = -2; k >= steps; k -= 2) ledgers.push(bottom - k * (S / 2));
  for (let k = 10; k <= steps; k += 2) ledgers.push(bottom - k * (S / 2));
  const y = bottom - steps * (S / 2);
  const head = { pitch, accidental, y, steps, accidentalX: x - HEAD / 2 - ACCIDENTAL_GAP };
  return { pitch, accidental, x, y, steps, ledgers, heads: [head] };
}

// The column each accidental of a chord stands in, 0 being the nearest to the
// noteheads: in turn the highest sign, the lowest, the next highest, the next
// lowest and so on, each in the nearest column where it clears every sign
// already there by a seventh (Gould, Behind Bars, "Accidentals on chords").
// `steps` lists the staff step of each notehead that carries a sign.
export function accidentalColumns(steps) {
  const order = [...steps.keys()].sort((a, b) => steps[b] - steps[a]);
  const turns = [];
  for (let lo = 0, hi = order.length - 1; lo <= hi; lo++, hi--) {
    turns.push(order[lo]);
    if (hi !== lo) turns.push(order[hi]);
  }
  const columns = [];
  const placed = [];
  for (const i of turns) {
    let column = 0;
    while ((placed[column] || []).some(j => Math.abs(steps[j] - steps[i]) < COLUMN_CLEARANCE)) column++;
    (placed[column] = placed[column] || []).push(i);
    columns[i] = column;
  }
  return columns;
}

// The noteheads of a note, chord or single, lowest first, on one stem at `x`.
// `signs` gives each its accidental or null. The note keeps the fields of its
// top notehead, the melody, as a single note has them; `heads` holds every
// notehead with its accidental's right edge, the signs of a chord stacked in
// columns; `ledgers` serves them all.
export function placeChord(pitches, x, bottom, signs) {
  const heads = pitches.map((pitch, i) => placeNote(pitch, x, bottom, signs[i]));
  const withSigns = heads.map((h, i) => i).filter(i => signs[i]);
  const columns = accidentalColumns(withSigns.map(i => heads[i].steps));
  const widths = [];
  withSigns.forEach((i, k) => {
    widths[columns[k]] = Math.max(widths[columns[k]] || 0, SIGN_WIDTH[signs[i]]);
  });
  const offsets = [0];
  for (let c = 1; c < widths.length; c++) offsets[c] = offsets[c - 1] + widths[c - 1] + COLUMN_GAP;
  const placed = heads.map(h => h.heads[0]);
  withSigns.forEach((i, k) => {
    placed[i] = { ...placed[i], accidentalX: placed[i].accidentalX - offsets[columns[k]] };
  });
  const top = heads[heads.length - 1];
  return {
    ...top,
    heads: placed,
    ledgers: [...new Set(heads.flatMap(h => h.ledgers))].sort((a, b) => a - b)
  };
}

// The room a note's accidentals take beyond the first column, which a note
// already has room for.
function extraColumnsWidth(signs, pitches) {
  const withSigns = signs.map((s, i) => i).filter(i => signs[i]);
  if (withSigns.length < 2) return 0;
  const columns = accidentalColumns(withSigns.map(i => staffStep(pitches[i])));
  const widths = [];
  withSigns.forEach((i, k) => {
    widths[columns[k]] = Math.max(widths[columns[k]] || 0, SIGN_WIDTH[signs[i]]);
  });
  return widths.slice(1).reduce((sum, w) => sum + w + COLUMN_GAP, 0);
}

const stemX = (note, up) => note.x + (up ? 1 : -1) * (HEAD / 2 - STEM / 2);
const headsOf = note => note.heads || [note];
// The notehead a stem starts from: the one furthest from its tip. And the one
// nearest its tip, which a beam or the stem's length is measured from.
const farHead = (note, up) => {
  const heads = headsOf(note);
  return up ? heads[0] : heads[heads.length - 1];
};
const nearHead = (note, up) => {
  const heads = headsOf(note);
  return up ? heads[heads.length - 1] : heads[0];
};
const stemStart = (note, up) => farHead(note, up).y + (up ? -1 : 1) * METRICS.stemAttachY * S;

// Stem for an unbeamed note: up when its notehead furthest from the middle
// line lies below it, down otherwise; an octave beyond the notehead nearest
// its tip, and reaching at least the middle line for ledger notes.
export function singleStem(note, bottom) {
  const middle = bottom - MIDDLE_STEP * (S / 2);
  const heads = headsOf(note);
  const below = MIDDLE_STEP - heads[0].steps;
  const above = heads[heads.length - 1].steps - MIDDLE_STEP;
  const up = below > above;
  const near = nearHead(note, up);
  const tip = up ? Math.min(near.y - STEM_LENGTH, middle) : Math.max(near.y + STEM_LENGTH, middle);
  return { up, x: stemX(note, up), y1: stemStart(note, up), y2: tip };
}

// Notes that share a beam: the eighths and sixteenths of one beat.
export function beamGroups(notes) {
  const groups = new Map();
  for (const note of notes) {
    if (note.dur >= 4) continue;
    const beat = Math.floor(note.start / 4);
    if (!groups.has(beat)) groups.set(beat, []);
    groups.get(beat).push(note);
  }
  return [...groups.values()].filter(g => g.length > 1);
}

// Stems and beams for one group. Mutates each note's `stem`; returns the beams
// as { x1, y1, x2, y2, thickness } where thickness is signed toward the heads.
function beamGroup(notes, bottom) {
  const middle = bottom - MIDDLE_STEP * (S / 2);
  const heads = notes.flatMap(headsOf);
  const above = Math.max(...heads.map(h => h.steps - MIDDLE_STEP));
  const below = Math.max(...heads.map(h => MIDDLE_STEP - h.steps));
  const up = below > above; // the notehead furthest from the middle line decides; ties go down
  const first = notes[0];
  const last = notes[notes.length - 1];
  const x1 = stemX(first, up);
  const x2 = stemX(last, up);
  // Of a chord, the notehead nearest the beam is the one that counts here.
  const near = n => nearHead(n, up).y;

  // Slant follows the outer notes, gently, and goes flat when an inner note
  // pokes closer to the beam than both ends.
  let slant = clamp((near(last) - near(first)) / 2, -MAX_SLANT, MAX_SLANT);
  const inner = notes.slice(1, -1);
  const concave = inner.some(n =>
    (up ? near(n) < Math.min(near(first), near(last)) : near(n) > Math.max(near(first), near(last))));
  if (concave) slant = 0;
  const slope = slant / (x2 - x1);

  // Put the beam as close as the shortest allowed stem permits, and no nearer
  // to far ledger notes than the middle line.
  const shortest = notes.some(n => n.dur === 1) ? BEAMED_STEM_16 : BEAMED_STEM;
  const limits = notes.flatMap(n => {
    const run = slope * (stemX(n, up) - x1);
    return up ? [near(n) - shortest - run, middle - run] : [near(n) + shortest - run, middle - run];
  });
  const base = up ? Math.min(...limits) : Math.max(...limits);
  const beamY = x => base + slope * (x - x1);

  for (const n of notes) {
    const x = stemX(n, up);
    n.stem = { up, x, y1: stemStart(n, up), y2: beamY(x) };
  }

  const toward = up ? 1 : -1; // beams thicken, and stack, toward the noteheads
  const thickness = toward * METRICS.beam * S;
  const beams = [{
    x1: x1 - STEM / 2, y1: beamY(x1 - STEM / 2),
    x2: x2 + STEM / 2, y2: beamY(x2 + STEM / 2),
    thickness
  }];

  // Secondary beam over each run of sixteenths; a lone sixteenth gets a stub
  // pointing into the group.
  const offset = toward * (METRICS.beam + METRICS.beamGap) * S;
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].dur !== 1) continue;
    let j = i;
    while (j + 1 < notes.length && notes[j + 1].dur === 1) j++;
    let from = stemX(notes[i], up) - STEM / 2;
    let to = stemX(notes[j], up) + STEM / 2;
    if (i === j) {
      if (i === notes.length - 1) from = to - 1.2 * S;
      else to = from + 1.2 * S;
    }
    beams.push({ x1: from, y1: beamY(from) + offset, x2: to, y2: beamY(to) + offset, thickness });
    i = j;
  }
  return beams;
}

// The pitches of a note, lowest first: a chord's, or the one.
const pitchesOf = note => (note.chord ? [...note.chord, note.pitch] : [note.pitch]);

// Natural (unstretched) spacing of one measure: `fixed` space that never
// stretches, `flex` space that does, and each note's share of both. The key
// signature decides which notes carry a sign, and a sign takes room; a chord
// whose signs stand in more than one column takes room for each.
function measureSpacing(measure, isFinal, signature) {
  // Every notehead of the measure in turn, a chord's from the bottom up. The
  // notes of a chord never share a line or space, so their order does not
  // change which of them carry a sign.
  const pitches = measure.notes.map(pitchesOf);
  const resolved = resolveAccidentals(pitches.flat().map(pitch => ({ pitch })), signature);
  let at = 0;
  const signs = pitches.map(p => resolved.slice(at, (at += p.length)));
  let fixed = BAR_LEAD;
  let flex = 0;
  const marks = measure.notes.map((note, i) => {
    if (signs[i].some(Boolean)) {
      if (i === 0) fixed += ACCIDENTAL_FIRST;
      else if (measure.notes[i - 1].dur < 4) fixed += ACCIDENTAL_TIGHT;
      fixed += extraColumnsWidth(signs[i], pitches[i]);
    }
    const mark = { note, pitches: pitches[i], signs: signs[i], accidental: signs[i].at(-1), fixed, flex };
    flex += ADVANCE[note.dur];
    return mark;
  });
  if (isFinal) fixed += FINAL_BAR_EXTRA;
  return { measure, marks, fixed, flex };
}

// What is left for the measures of a system after the clef, the key signature
// and, on the first system, the time signature.
const availableWidth = (viewWidth, systemIndex, keyWidth) =>
  viewWidth - PAGE.left - PAGE.right - PAGE.clefWidth - keyWidth - (systemIndex === 0 ? PAGE.timeWidth : 0);

// The same number of measures on every system - four, two or one - so that
// systems line up with phrases. The largest count that fits everywhere wins.
function measuresPerSystem(spacings, viewWidth, keyWidth) {
  for (const count of [4, 2]) {
    let fits = true;
    for (let i = 0, s = 0; i < spacings.length; i += count, s++) {
      const chunk = spacings.slice(i, i + count);
      const fixed = chunk.reduce((sum, b) => sum + b.fixed, 0);
      const flex = chunk.reduce((sum, b) => sum + b.flex, 0);
      if (fixed + MIN_STRETCH * flex > availableWidth(viewWidth, s, keyWidth)) fits = false;
    }
    if (fits) return count;
  }
  return 1;
}

export function layoutScore(score, requestedWidth) {
  const total = score.measures.length;
  // A study without a key (Random mode, or saved before keys existed) has no
  // signature and is laid out as it always was.
  const signature = signatureOf(keyById(score.key));
  const keyWidth = keySignatureWidth(signature);
  const spacings = score.measures.map((m, i) => measureSpacing(m, i === total - 1, signature));
  // If even one measure per system would be squeezed past the limit (dense
  // sixteenths on a phone), widen the drawing instead: the notation renders
  // smaller, but notes never collide.
  const widest = Math.max(...spacings.map(b => b.fixed + MIN_STRETCH * b.flex));
  const viewWidth = Math.max(
    requestedWidth,
    Math.ceil(widest + PAGE.left + PAGE.right + PAGE.clefWidth + keyWidth + PAGE.timeWidth));
  const perSystem = measuresPerSystem(spacings, viewWidth, keyWidth);
  const systems = [];
  let previousPosition = null;

  for (let i = 0, s = 0; i < total; i += perSystem, s++) {
    const chunk = spacings.slice(i, i + perSystem);
    const top = PAGE.systemTop + s * PAGE.systemGap;
    const bottom = top + 4 * S;
    const startX = PAGE.left + PAGE.clefWidth + keyWidth + (s === 0 ? PAGE.timeWidth : 0);
    const fixed = chunk.reduce((sum, b) => sum + b.fixed, 0);
    const flex = chunk.reduce((sum, b) => sum + b.flex, 0);
    let stretch = (availableWidth(viewWidth, s, keyWidth) - fixed) / flex;
    if (chunk.length < perSystem) stretch = Math.min(stretch, SHORT_SYSTEM_STRETCH);

    let cursor = startX;
    let highest = top; // topmost ink of the system, to keep markings clear of it
    const bars = chunk.map(({ measure, marks, fixed: barFixed, flex: barFlex }) => {
      const x0 = cursor;
      const notes = marks.map(mark => ({
        ...placeChord(mark.pitches, x0 + mark.fixed + stretch * mark.flex, bottom, mark.signs),
        start: mark.note.start,
        dur: mark.note.dur
      }));
      const beams = beamGroups(notes).flatMap(group => beamGroup(group, bottom));
      for (const n of notes) {
        if (!n.stem) n.stem = singleStem(n, bottom);
        for (const h of n.heads) highest = Math.min(highest, h.y - (h.accidental ? 1.5 * S : 0.6 * S));
        highest = Math.min(highest, n.stem.y2);
      }
      cursor += barFixed + stretch * barFlex;
      const showPosition = measure.position !== previousPosition;
      previousPosition = measure.position;
      return {
        number: measure.number,
        position: measure.position,
        showPosition,
        final: measure.number === total,
        x0,
        x1: cursor,
        markX: notes[0].x,
        notes,
        beams
      };
    });

    systems.push({
      top,
      bottom,
      staffStart: PAGE.left,
      staffEnd: cursor,
      clefX: PAGE.left + CLEF_INSET,
      // Every system repeats the signature; only the first has the time signature.
      keySignature: placeKeySignature(signature, PAGE.left + KEY_START, bottom),
      timeX: s === 0 ? PAGE.left + PAGE.clefWidth + keyWidth + 0.9 * S : null,
      measureNumber: s === 0 ? null : chunk[0].measure.number,
      markY: Math.min(top - 2 * S, highest - 0.9 * S),
      bars
    });
  }

  const lastTop = systems[systems.length - 1].top;
  return { width: viewWidth, height: lastTop + 4 * S + PAGE.bottom, perSystem, systems };
}
