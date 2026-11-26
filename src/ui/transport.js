// The playback row above the score: Play / Stop, tempo, volume, the bar to
// start from and the practice switches. It drives the player and shows on the
// score which note is sounding.
import { createPlayer } from '../audio/player.js';
import { GLYPH } from '../render/glyphs.js';
import { el as svgEl } from '../render/svg.js';
import { loadPlayback, savePlayback } from '../state/playback.js';

const byId = id => document.getElementById(id);

// A reader typing a number must not set off a keyboard shortcut.
export const isTyping = target =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(target.type)));

const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// `getScore` returns the study on screen; `announce` writes the page's status line.
export function initTransport({ getScore, announce }) {
  const sheet = byId('sheet');
  const playButton = byId('playButton');
  const tempo = byId('tempo');
  const tempoValue = byId('tempoValue');
  const volume = byId('volume');
  const fromInput = byId('fromBar');
  const switches = { countIn: byId('countIn'), metronome: byId('metronome'), loop: byId('loop') };

  const prefs = loadPlayback();
  let fromBar = 1;
  let sounding = null; // { bar, start } of the note now sounding
  let followed = null; // the system last scrolled to

  // ---- The score ------------------------------------------------------------
  function mark() {
    for (const node of sheet.querySelectorAll('.note--playing')) node.classList.remove('note--playing');
    for (const node of sheet.querySelectorAll('.bar-hit--start')) node.classList.remove('bar-hit--start');
    // The start bar is shown only when it is not simply the beginning.
    if (fromBar > 1) sheet.querySelector(`.bar-hit[data-bar="${fromBar}"]`)?.classList.add('bar-hit--start');
    if (!sounding) return null;
    const note = sheet.querySelector(`.note[data-bar="${sounding.bar}"][data-start="${sounding.start}"]`);
    note?.classList.add('note--playing');
    return note;
  }

  // Keep the line being played on screen: when it runs off the bottom (or the
  // reader has scrolled away), bring it to the top, with the lines after it.
  function follow(note) {
    const system = note?.closest('svg');
    if (!system || system === followed) return;
    followed = system;
    const box = system.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) {
      system.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  function showPosition(position) {
    // During the count-in nothing is sounding yet.
    sounding = position.bar === 0 ? null : { bar: position.bar, start: position.start };
    follow(mark());
  }

  // ---- Playing --------------------------------------------------------------
  const player = createPlayer({
    onPosition: showPosition,
    onEnd() {
      stopped();
      announce('');
    }
  });
  player.setTempo(prefs.tempo);
  player.setVolume(prefs.volume);
  player.setMetronome(prefs.metronome);
  player.setLoop(prefs.loop);

  function stopped() {
    sounding = null;
    followed = null;
    playButton.textContent = 'Play';
    playButton.title = 'Play (P)';
    mark();
  }

  function start() {
    const score = getScore();
    if (!score) return;
    if (!player.play(score, { fromBar, countIn: prefs.countIn })) {
      announce('This browser cannot play sound.');
      return;
    }
    playButton.textContent = 'Stop';
    playButton.title = 'Stop (P)';
    announce(`Playing from bar ${fromBar} at ${prefs.tempo} beats a minute.`);
  }

  // Stopped by something else on the page (a new study, the note map): quietly.
  function stop() {
    if (!player.playing) return;
    player.stop();
    stopped();
  }

  function toggle() {
    if (player.playing) {
      stop();
      announce('Stopped.');
    } else {
      start();
    }
  }

  // ---- The bar to start from ------------------------------------------------
  function setFromBar(bar, { say = false } = {}) {
    const count = getScore()?.measures.length ?? 1;
    fromBar = Math.min(count, Math.max(1, Math.round(bar) || 1));
    fromInput.value = String(fromBar);
    mark();
    if (player.playing) start();
    else if (say) announce(`Playback will start at bar ${fromBar}.`);
  }

  fromInput.addEventListener('change', () => setFromBar(Number(fromInput.value)));

  // A press on a bar, away from its notes (a note shows its fingering).
  sheet.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.note')) return;
    const hit = target.closest('.bar-hit');
    if (hit) setFromBar(Number(hit.getAttribute('data-bar')), { say: true });
  });

  // ---- Preferences ----------------------------------------------------------
  const tempoIcon = svgEl('svg', { class: 'slider__note', viewBox: '0 0 22 34', 'aria-hidden': 'true' });
  tempoIcon.appendChild(svgEl('text', { x: 4, y: 29, 'font-size': 26 }, GLYPH.noteQuarterUp));

  function showTempo() {
    tempo.value = String(prefs.tempo);
    tempo.setAttribute('aria-valuetext', `${prefs.tempo} beats a minute`);
    tempoValue.replaceChildren(tempoIcon, ` = ${prefs.tempo}`);
  }
  function showVolume() {
    volume.value = String(prefs.volume);
    volume.setAttribute('aria-valuetext', `${prefs.volume} percent`);
  }

  tempo.addEventListener('input', () => {
    prefs.tempo = Number(tempo.value);
    player.setTempo(prefs.tempo);
    showTempo();
  });
  volume.addEventListener('input', () => {
    prefs.volume = Number(volume.value);
    player.setVolume(prefs.volume);
    showVolume();
  });
  // Stored once the slider is let go, not at every step of a drag.
  tempo.addEventListener('change', () => savePlayback(prefs));
  volume.addEventListener('change', () => savePlayback(prefs));

  for (const [name, input] of Object.entries(switches)) {
    input.checked = prefs[name];
    input.addEventListener('change', () => {
      prefs[name] = input.checked;
      if (name === 'metronome') player.setMetronome(input.checked);
      if (name === 'loop') player.setLoop(input.checked);
      savePlayback(prefs);
    });
  }

  playButton.addEventListener('click', toggle);
  // Hidden pages get their timers slowed down; the player looks further ahead.
  document.addEventListener('visibilitychange', () => player.setHidden(document.hidden));

  showTempo();
  showVolume();

  return {
    toggle,
    stop,
    // A new study is on screen: it starts from its first bar.
    reset(barCount) {
      stop();
      fromBar = 1;
      fromInput.value = '1';
      fromInput.max = String(barCount);
    },
    // The score was drawn again (a new width): put the marks back on it.
    refresh() {
      followed = null;
      mark();
    }
  };
}
