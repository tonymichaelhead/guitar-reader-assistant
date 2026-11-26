# 8. Playback with a guitar synthesized in Web Audio

Date: 2026-11-26
Status: Accepted

## Context

A reader should be able to hear a study: to check their reading against it, or to learn a rhythm before playing it. It should play at a practice tempo the reader chooses and at a volume they choose. Record 1 still holds: no dependencies, no build step and no server, so the sound has to come from the browser and the files in `src/`.

The options considered:

- **Web MIDI out.** Send the notes to a synthesizer or a DAW. Exact, and it sounds like whatever the reader owns. But nothing sounds without an external instrument, and Safari and Firefox on iOS have no Web MIDI.
- **Recorded guitar samples**, or a SoundFont. The most lifelike. But it adds one to three megabytes of audio to the repository and to the first play, their licences have to be checked, and a SoundFont needs a parser: a dependency or a lot of code.
- **Oscillators.** A sine or triangle wave with an envelope. Tiny, but it sounds like an electronic beep, not a guitar.
- **Karplus-Strong synthesis.** A burst of noise circulates in a delay line one period long and loses a little treble on every pass, the way a plucked string does. It is about a hundred lines of arithmetic, needs no files, and sounds recognisably like a plucked string.

## Decision

Synthesize the guitar with Karplus-Strong and play it through Web Audio.

- `src/audio/pluck.js` renders each pitch's samples. It extends the algorithm with:
  - an allpass filter that tunes each note to its exact frequency;
  - a pluck-position comb;
  - a softened attack for a nylon string;
  - a decay that lets bass notes ring longer.

  It is pure and takes its noise from a seeded `rng`, so it is tested in Node like the music core.
- `src/audio/timeline.js` turns a Score into timed events, in sixteenths, so a change of tempo only changes how sixteenths become seconds.
- `src/audio/player.js` schedules the events on the audio clock with a short look-ahead, as Chris Wilson describes in "A Tale of Two Clocks". The timing does not depend on how busy the page is.

## Consequences

- No dependency and no audio files. Playback works offline and on GitHub Pages, and the first note sounds at once.
- It sounds like a plucked nylon string, but not like a recording of one. The numbers that shape the tone are in `SOUND` in `pluck.js`, so they can be tuned by ear.
- Each pitch is rendered once, about 2 seconds of samples, when a study starts playing. A position offers about twenty-five pitches, which takes a few milliseconds and a few megabytes of memory.
- The written durations are played: each note is damped at its written end instead of ringing on. That is less like a guitarist, who lets strings ring, but it lets the reader hear the rhythm on the page.
- Web MIDI out could be added later as a second output, fed by the same timeline.
