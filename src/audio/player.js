// Plays a Score through Web Audio. No DOM: the transport (src/ui/transport.js)
// owns the page and tells the player what to do.
//
// Scheduling follows the look-ahead pattern: a timer wakes every few
// milliseconds and hands the audio clock every event due within a short window,
// so the timing comes from the audio clock and not from the timer. Source:
// Chris Wilson, "A Tale of Two Clocks" (web.dev, 2013).
import { mulberry32 } from '../music/rng.js';
import { clickSamples, pluckSamples } from './pluck.js';
import { frequencyOf, playbackEvents, secondsPerSixteenth } from './timeline.js';

const TICK_MS = 25;
// How far ahead events are handed to the audio clock. A tempo change takes
// effect after this. While the page is hidden its timers are slowed to about
// once a second, so the window is widened to outlast them.
const AHEAD = 0.12;
const AHEAD_HIDDEN = 2;
// The first event is placed a little after "now", so it is never late.
const START_DELAY = 0.1;
// A note is damped over this long after its written end.
const RELEASE = 0.06;
// A guitarist's fingers never pluck a chord's strings at exactly the same
// instant: the notes are spread by this much each, lowest first.
const SPREAD = 0.005;
const MELODY_LEVEL = 0.5;
const INNER_LEVEL = 0.32; // the chord's notes under the melody, a little softer
const FADE = 0.015;       // time constant of the fade when playback is stopped

// The slider is linear and hearing is not: squaring makes its steps sound even.
const gainOf = volume => (volume / 100) ** 2;

export function createPlayer({ onPosition = () => {}, onEnd = () => {} } = {}) {
  let ctx = null;
  let master = null;
  const noteBuffers = new Map(); // value -> AudioBuffer
  const clickBuffers = new Map(); // accent -> AudioBuffer
  const state = { tempo: 60, volume: 80, metronome: false, loop: false, ahead: AHEAD };
  let run = null;

  function context() {
    if (ctx) return ctx;
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return null;
    // iOS mutes Web Audio under the silent switch unless the page says it is
    // playing media, as a music app would.
    try {
      if (globalThis.navigator?.audioSession) globalThis.navigator.audioSession.type = 'playback';
    } catch {
      // Not supported: nothing to do.
    }
    ctx = new Context({ latencyHint: 'interactive' });
    // Four strings at once must never clip.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    master = ctx.createGain();
    master.gain.value = gainOf(state.volume);
    master.connect(limiter).connect(ctx.destination);
    return ctx;
  }

  const toBuffer = samples => {
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.copyToChannel(samples, 0);
    return buffer;
  };

  function noteBuffer(value) {
    if (!noteBuffers.has(value)) {
      noteBuffers.set(value, toBuffer(pluckSamples(
        { frequency: frequencyOf(value), sampleRate: ctx.sampleRate }, mulberry32(value))));
    }
    return noteBuffers.get(value);
  }

  function clickBuffer(accent) {
    if (!clickBuffers.has(accent)) {
      clickBuffers.set(accent, toBuffer(clickSamples({ accent, sampleRate: ctx.sampleRate }, mulberry32(accent ? 2 : 1))));
    }
    return clickBuffers.get(accent);
  }

  // ---- Time ---------------------------------------------------------------
  // Sixteenths become seconds from an anchor, a point where both are known. A
  // tempo change moves the anchor to the last event already handed over, so
  // the music carries on from there at the new speed.
  const timeOf = sixteenth => run.anchorTime + (sixteenth - run.anchorSixteenth) * secondsPerSixteenth(state.tempo);

  // Where an event of the sequence falls in the current pass: the count-in
  // comes once, the music again on every pass of a loop.
  const sixteenthOf = event => (event.kind === 'count' ? event.at : event.at + run.pass * run.events.length);

  // The moment the listener hears: what the context renders now reaches the
  // speakers only after the output latency.
  const heard = () => ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);

  // ---- Sounding -----------------------------------------------------------
  function voice(buffer, level, at, until) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, at);
    if (until !== undefined) {
      gain.gain.setValueAtTime(level, until);
      gain.gain.linearRampToValueAtTime(0, until + RELEASE);
    }
    source.connect(gain).connect(run.bus);
    source.start(at);
    if (until !== undefined) source.stop(until + RELEASE + 0.01);
    const voices = run.voices;
    voices.add(source);
    source.onended = () => voices.delete(source);
  }

  function sound(event, at) {
    if (event.kind === 'note') {
      const until = at + event.dur * secondsPerSixteenth(state.tempo);
      const top = event.values.length - 1;
      event.values.forEach((value, i) => {
        voice(noteBuffer(value), i === top ? MELODY_LEVEL : INNER_LEVEL, at + i * SPREAD, until);
      });
      run.queue.push({ time: at, bar: event.bar, start: event.start });
    } else if (event.kind === 'count') {
      voice(clickBuffer(event.accent), 1, at);
      run.queue.push({ time: at, bar: 0, beat: event.beat });
    } else if (state.metronome) {
      voice(clickBuffer(event.accent), 1, at);
    }
  }

  // ---- The two loops ------------------------------------------------------
  function tick() {
    if (!run) return;
    const horizon = ctx.currentTime + state.ahead;
    while (!run.ending) {
      if (run.index === run.sequence.length) {
        if (state.loop) {
          run.pass++;
          run.index = run.musicStart;
          continue;
        }
        // The end of the last bar, and the last note's release after it.
        run.ending = timeOf(run.events.offset + (run.pass + 1) * run.events.length) + RELEASE;
        run.queue.push({ time: run.ending, end: true });
        break;
      }
      const event = run.sequence[run.index];
      const sixteenth = sixteenthOf(event);
      const at = timeOf(sixteenth);
      if (at > horizon) break;
      sound(event, at);
      run.lastSixteenth = sixteenth;
      run.lastTime = at;
      run.index++;
    }
    // While the page is hidden there are no animation frames to notice the end.
    if (run.ending && ctx.currentTime > run.ending) finish();
  }

  function frame() {
    if (!run) return;
    const now = heard();
    let latest = null;
    while (run.queue.length && run.queue[0].time <= now) {
      const item = run.queue.shift();
      if (item.end) {
        finish();
        return;
      }
      latest = item;
    }
    if (latest) onPosition(latest);
    run.frame = globalThis.requestAnimationFrame(frame);
  }

  function finish() {
    stop();
    onEnd();
  }

  // ---- Controls -----------------------------------------------------------
  // Returns false where the browser has no Web Audio.
  function play(score, { fromBar = 1, countIn = false } = {}) {
    stop();
    if (!context()) return false;
    if (ctx.state !== 'running') ctx.resume();

    const events = playbackEvents(score, { fromBar, countIn });
    for (const note of events.notes) for (const value of note.values) noteBuffer(value);
    clickBuffer(true);
    clickBuffer(false);

    // One sequence in time order. At the same moment a click comes before a note.
    const sequence = [
      ...events.countIn.map((c, i) => ({ kind: 'count', ...c, beat: i + 1 })),
      ...events.beats.map(b => ({ kind: 'beat', ...b })),
      ...events.notes.map(n => ({ kind: 'note', ...n }))
    ].sort((a, b) => a.at - b.at || (a.kind === 'note') - (b.kind === 'note'));

    const bus = ctx.createGain();
    bus.connect(master);
    const now = ctx.currentTime + START_DELAY;
    run = {
      events,
      sequence,
      musicStart: events.countIn.length,
      index: 0,
      pass: 0,
      anchorTime: now,
      anchorSixteenth: 0,
      lastTime: now,
      lastSixteenth: 0,
      ending: 0,
      queue: [],
      voices: new Set(),
      bus,
      timer: 0,
      frame: 0
    };
    tick();
    run.timer = setInterval(tick, TICK_MS);
    run.frame = globalThis.requestAnimationFrame(frame);
    return true;
  }

  function stop() {
    if (!run) return;
    const { timer, frame: pending, bus, voices } = run;
    run = null;
    clearInterval(timer);
    globalThis.cancelAnimationFrame(pending);
    // Fade rather than cut, which would click.
    bus.gain.setTargetAtTime(0, ctx.currentTime, FADE);
    setTimeout(() => {
      for (const source of voices) {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      }
      bus.disconnect();
    }, 10 * FADE * 1000);
  }

  function setTempo(bpm) {
    if (run) {
      run.anchorTime = run.lastTime;
      run.anchorSixteenth = run.lastSixteenth;
    }
    state.tempo = bpm;
  }

  function setVolume(volume) {
    state.volume = volume;
    if (master) master.gain.setTargetAtTime(gainOf(volume), ctx.currentTime, 0.02);
  }

  return {
    play,
    stop,
    setTempo,
    setVolume,
    setMetronome: on => { state.metronome = on; },
    setLoop: on => { state.loop = on; },
    setHidden: hidden => { state.ahead = hidden ? AHEAD_HIDDEN : AHEAD; },
    get playing() { return run !== null; }
  };
}
