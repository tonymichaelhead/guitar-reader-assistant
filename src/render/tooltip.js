// Fingering tooltip: hover with a mouse, tap on a touch screen.
import { pitchName } from '../music/pitch.js';

const FINGERS = ['open', 'index (1)', 'middle (2)', 'ring (3)', 'pinky (4)'];
const CIRCLED_STRING = ['', '①', '②', '③', '④', '⑤', '⑥'];
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];

const tooltip = document.getElementById('tooltip');

const fingeringText = f =>
  `${CIRCLED_STRING[f.string]} ${ORDINAL[f.string]} string · fret ${f.fret} · ${FINGERS[f.finger]}`;

// One note: its name, and every way the position plays it. A chord, top note
// first: each note's name with the one way the chord is held.
function fill(pitches) {
  if (pitches.length === 1) {
    const [pitch] = pitches;
    const name = document.createElement('strong');
    name.textContent = pitchName(pitch);
    const lines = pitch.fingerings.map(f => {
      const row = document.createElement('div');
      row.textContent = fingeringText(f);
      return row;
    });
    tooltip.replaceChildren(name, ...lines);
    return;
  }
  const heading = document.createElement('strong');
  heading.textContent = `Chord of ${pitches.length} notes`;
  const rows = pitches.map(pitch => {
    const row = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = pitchName(pitch);
    row.append(name, ` ${fingeringText(pitch.fingerings[0])}`);
    return row;
  });
  tooltip.replaceChildren(heading, ...rows);
}

function moveTo(event) {
  const pad = 14;
  const box = tooltip.getBoundingClientRect();
  let left = event.clientX + pad;
  let top = event.clientY + pad;
  if (left + box.width > window.innerWidth - 8) left = event.clientX - pad - box.width;
  if (top + box.height > window.innerHeight - 8) top = event.clientY - pad - box.height;
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
}

function show(event, pitches) {
  fill(pitches);
  tooltip.hidden = false;
  moveTo(event);
}

export function hideTooltip() {
  tooltip.hidden = true;
}

// `pitches` holds the note's pitch, or a chord's pitches from the top down.
export function attachTooltip(target, pitches) {
  target.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') show(event, pitches);
  });
  target.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && !tooltip.hidden) moveTo(event);
  });
  target.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') hideTooltip();
  });
  // Touch and pen have no hover: a tap shows the tooltip until the next tap elsewhere.
  target.addEventListener('click', event => show(event, pitches));
}

document.addEventListener('pointerdown', event => {
  if (!(event.target instanceof Element) || !event.target.closest('.note')) hideTooltip();
});
window.addEventListener('scroll', hideTooltip, { passive: true });
