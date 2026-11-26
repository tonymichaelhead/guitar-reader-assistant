import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOUND, clickSamples, pluckSamples } from '../src/audio/pluck.js';
import { frequencyOf } from '../src/audio/timeline.js';
import { mulberry32 } from '../src/music/rng.js';

const RATE = 48000;
// Sounding pitches across the guitar: the low E string, the open G string, and
// B4 high on the first string.
const NOTES = [40, 55, 71];

const render = (value, seed = value) =>
  pluckSamples({ frequency: frequencyOf(value), sampleRate: RATE }, mulberry32(seed));

const rms = (samples, from, to) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / (to - from));
};

// The period, in samples, at which the signal best matches itself, refined
// between samples by fitting a parabola through the peak.
function measuredPeriod(samples, expected) {
  const from = Math.round(0.1 * RATE);
  const span = Math.round(0.3 * RATE);
  const correlate = lag => {
    let sum = 0;
    for (let i = from; i < from + span; i++) sum += samples[i] * samples[i + lag];
    return sum;
  };
  let best = 0;
  let bestLag = 0;
  for (let lag = Math.floor(expected * 0.8); lag <= Math.ceil(expected * 1.2); lag++) {
    const c = correlate(lag);
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  const [a, b, c] = [correlate(bestLag - 1), best, correlate(bestLag + 1)];
  return bestLag + (a - c) / (2 * (a - 2 * b + c));
}

test('a note renders the same samples from the same seed', () => {
  assert.deepEqual(render(52, 9), render(52, 9));
  assert.notDeepEqual(render(52, 9), render(52, 10));
});

test('a note lasts the asked length, stays within full scale and contains no NaN', () => {
  for (const value of NOTES) {
    const samples = render(value);
    assert.equal(samples.length, SOUND.seconds * RATE);
    let peak = 0;
    for (const s of samples) {
      assert.ok(Number.isFinite(s));
      peak = Math.max(peak, Math.abs(s));
    }
    assert.ok(peak <= 1);
    assert.ok(Math.abs(peak - SOUND.peak) < 1e-6);
  }
});

test('a note dies away, and ends in silence', () => {
  const tenth = RATE / 10;
  for (const value of NOTES) {
    const samples = render(value);
    const end = samples.length - Math.round(SOUND.fadeOut * RATE) - 1;
    assert.ok(rms(samples, end - tenth, end) < rms(samples, 0, tenth) / 4, `value ${value} decays`);
    assert.equal(Math.abs(samples.at(-1)), 0);
  }
});

test('a bass note rings longer than a treble note', () => {
  const tenth = RATE / 10;
  const kept = value => {
    const samples = render(value);
    return rms(samples, RATE, RATE + tenth) / rms(samples, 0, tenth);
  };
  assert.ok(kept(40) > kept(71));
});

test('a note sounds at its pitch, within a tenth of a percent', () => {
  for (const value of NOTES) {
    const expected = RATE / frequencyOf(value);
    const period = measuredPeriod(render(value), expected);
    assert.ok(Math.abs(period / expected - 1) < 0.001, `value ${value}: ${period} samples, expected ${expected}`);
  }
});

test('a click is short, in full scale, and the accented one is louder', () => {
  const plain = clickSamples({ sampleRate: RATE }, mulberry32(1));
  const accent = clickSamples({ accent: true, sampleRate: RATE }, mulberry32(1));
  assert.equal(plain.length, Math.round(SOUND.click.seconds * RATE));
  const peak = samples => samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
  assert.ok(peak(accent) > peak(plain));
  assert.ok(peak(accent) <= 1);
});
