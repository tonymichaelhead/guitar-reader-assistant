// The sound of a plucked nylon string, synthesized: Karplus-Strong, a burst of
// noise circulating in a delay line one period long, losing its highs a little
// on every pass the way a string does. Pure, so it runs in Node; the noise
// comes from the `rng` argument, so a note always renders the same samples.
//
// Sources: Karplus & Strong, "Digital Synthesis of Plucked-String and Drum
// Timbres" (1983); Jaffe & Smith, "Extensions of the Karplus-Strong
// Plucked-String Algorithm" (1983), for the tuning allpass, the pluck position
// and the decay.

export const SOUND = Object.freeze({
  // Length of a rendered note. The longest note the app writes, a quarter at
  // the slowest tempo (40), lasts 1.5 s, and the player cuts every note at its
  // written end.
  seconds: 2,
  // One-pole low-pass over the pluck's noise, 0..1: higher is darker. A nylon
  // string plucked with the flesh of the finger has little top end.
  softness: 0.6,
  // Where the string is plucked, as a fraction of its length from the bridge.
  // Plucking there cancels the harmonics that have a node at that point.
  pluckPosition: 0.14,
  // Time for a note to die away by 60 dB, at a low and a high pitch, and
  // between them on a log-frequency line: bass strings ring longer.
  ring: Object.freeze({ low: 82, lowSeconds: 3.5, high: 660, highSeconds: 1.1 }),
  // One-pole low-pass over the output, 0..1, standing in for the guitar's body.
  tone: 0.3,
  peak: 0.8,
  // A short fade at the end of the buffer, so a note played to its end never clicks.
  fadeOut: 0.02,
  // The count-in and metronome click: a short, woody tick.
  click: Object.freeze({ seconds: 0.06, frequency: 1600, accentFrequency: 2200, decay: 0.012, peak: 0.45, accentPeak: 0.75 })
});

// The averaging filter in the loop delays the signal by half a sample. The
// allpass makes up the fractional rest of the period, and stays accurate only
// for delays of about 0.1 to 1.1 samples.
const LOOP_FILTER_DELAY = 0.5;
const MIN_ALLPASS_DELAY = 0.1;

function ringSeconds(frequency) {
  const { low, lowSeconds, high, highSeconds } = SOUND.ring;
  const t = Math.min(1, Math.max(0, Math.log(frequency / low) / Math.log(high / low)));
  return lowSeconds * (highSeconds / lowSeconds) ** t;
}

function normalise(out, peak) {
  let max = 0;
  for (const s of out) max = Math.max(max, Math.abs(s));
  if (max > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / max;
  return out;
}

export function pluckSamples({ frequency, sampleRate, seconds = SOUND.seconds }, rng) {
  const period = sampleRate / frequency;
  const length = Math.floor(period - LOOP_FILTER_DELAY - MIN_ALLPASS_DELAY);
  const fraction = period - LOOP_FILTER_DELAY - length;
  const allpass = (1 - fraction) / (1 + fraction);
  // Gain per trip round the loop, so that the note falls 60 dB in its ring time.
  const gain = 10 ** (-3 / (ringSeconds(frequency) * frequency));

  // The pluck: softened noise, minus itself a pluck position later (a comb),
  // with its average taken out so the string does not start off centre.
  const line = new Float32Array(length);
  let soft = 0;
  for (let i = 0; i < length; i++) {
    soft += (1 - SOUND.softness) * ((2 * rng() - 1) - soft);
    line[i] = soft;
  }
  const comb = Math.max(1, Math.round(SOUND.pluckPosition * length));
  for (let i = length - 1; i >= comb; i--) line[i] -= line[i - comb];
  const mean = line.reduce((sum, s) => sum + s, 0) / length;
  for (let i = 0; i < length; i++) line[i] -= mean;

  const out = new Float32Array(Math.round(seconds * sampleRate));
  let at = 0;
  let previous = 0;    // last sample out of the line, for the averaging filter
  let apIn = 0;        // last input and output of the allpass
  let apOut = 0;
  let body = 0;
  for (let n = 0; n < out.length; n++) {
    const x = line[at];
    body += (1 - SOUND.tone) * (x - body);
    out[n] = body;
    const averaged = 0.5 * (x + previous);
    previous = x;
    const tuned = allpass * averaged + apIn - allpass * apOut;
    apIn = averaged;
    apOut = tuned;
    line[at] = gain * tuned;
    at = at + 1 === length ? 0 : at + 1;
  }

  const fade = Math.min(out.length, Math.round(SOUND.fadeOut * sampleRate));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return normalise(out, SOUND.peak);
}

// A woodblock-like tick: a high sine that dies in a few milliseconds, with a
// touch of noise for the strike. The downbeat is higher and louder.
export function clickSamples({ accent = false, sampleRate }, rng) {
  const { seconds, frequency, accentFrequency, decay, peak, accentPeak } = SOUND.click;
  const pitch = accent ? accentFrequency : frequency;
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let n = 0; n < out.length; n++) {
    const t = n / sampleRate;
    const envelope = Math.exp(-t / decay);
    const strike = t < 0.002 ? 0.3 * (2 * rng() - 1) : 0;
    out[n] = envelope * (Math.sin(2 * Math.PI * pitch * t) + strike);
  }
  return normalise(out, accent ? accentPeak : peak);
}
