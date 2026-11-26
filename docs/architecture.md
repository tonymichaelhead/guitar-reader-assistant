# Architecture

The app turns settings into a score and a score into a picture. Those two steps are kept apart, and the first one is kept free of the browser.

```
settings ──► generateScore(settings, seed) ──► Score ──► layoutScore(score, width) ──► coordinates ──► SVG
  state/           music/  (pure)                          render/layout.js (pure)       render/draw.js, score.js
```

`src/main.js` is the only module that knows about all of them. It loads the settings, picks a seed, asks for a score, and asks for it to be drawn. It redraws when a setting changes, when the view changes, and when the page width changes.

A Score can leave the page two ways, and both start from the Score itself, never from the picture:

```
Score ──► encodeScore ──► localStorage ──► decodeScore ──► Score          (the library)
Score ──► layoutScore(score, 960) ──► scoreToPdf ──► bytes ──► download   (the PDF)
```

And it can be heard. Here too everything starts from the Score:

```
Score ──► playbackEvents(score, { fromBar, countIn }) ──► createPlayer().play ──► Web Audio   (playback)
            audio/timeline.js (pure)                        audio/player.js
```

## Modules

| Directory | Job | May use |
|---|---|---|
| `src/music/` | Decide which notes are in a study | Nothing outside itself |
| `src/state/` | Defaults, validation and storage of settings; the saved-studies library | `music/` for the lists of valid values and the score codec |
| `src/render/` | Geometry (`layout.js`), then drawing | `music/` for pitch and fretboard helpers |
| `src/export/` | The PDF: a second renderer, and the file download | `music/`, `render/glyphs.js`, `render/layout.js` |
| `src/audio/` | Playback: the events of a Score in time, the synthesized guitar, and the player | `music/` |
| `src/ui/` | The settings panel, the library dialog and the words around the score | `music/`, `render/glyphs.js`, `render/svg.js` |
| `src/main.js` | Wiring | Everything |

Dependencies point one way: `music/` imports nothing from the other directories, and nothing imports `main.js`.

### `src/music/`

- `pitch.js` — the pitch model, spelling (with sharps, with flats, on a given letter), what a key signature does to a letter, staff steps.
- `fretboard.js` — which pitches each position offers on which strings, with fingerings: `poolFor` for Random mode, `keyPool` spelled for a key, and `notePool`, the notes a study with given settings can contain.
- `rng.js` — the seeded generator (`mulberry32`) and `pick`, `weightedPick`, `shuffle`.
- `positions.js` — which position each measure is in.
- `rhythm.js` — beat cells and measure rhythms for both melody modes.
- `theory.js` — the keys on offer, how a key spells a note inside and outside its scale, and the scale-degree weights of Musical mode.
- `harmony.js` — the chords of each key, which may follow which, and the progression under each phrase of Musical mode (`planHarmony`).
- `random-melody.js`, `musical-melody.js` — the two melody generators.
- `chords.js` — the chords under the melody when chords are on (`addChords`), and the rule for what a left hand can hold in a position (`fitsHand`). It runs after the melody on a random stream of its own and never changes a melody note.
- `generate.js` — the entry point that calls the others in order.
- `score-codec.js` — packs a Score into a small JSON-safe form and rebuilds it (`encodeScore`, `decodeScore`).

### `src/render/`

- `glyphs.js` — SMuFL code points and Bravura metrics.
- `layout.js` — the key signature, accidentals in force against it, chords and their columns of accidentals, spacing, system breaks, stems and beams. Pure.
- `draw.js` — primitives that draw one thing each: staff, clef, key signature, time signature, note, beam, barline.
- `score.js`, `note-map.js` — the two views.
- `tooltip.js` — the fingering tooltip.
- `svg.js` — `el()`, the one helper that creates SVG nodes.

### `src/audio/`

- `timeline.js` — `playbackEvents(score, { fromBar, countIn })`: the notes (each with every sounding value, lowest first), the metronome's beats and the count-in, all in sixteenths. Also `frequencyOf(value)` and `secondsPerSixteenth(bpm)`. Pure.
- `pluck.js` — the samples of a plucked nylon string (Karplus-Strong) and of the metronome's click. Its tone is set by the `SOUND` object. Pure: its noise comes from an `rng`. See `docs/decisions/0008`.
- `player.js` — `createPlayer({ onPosition, onEnd })`. It turns sixteenths into seconds at the current tempo, schedules notes and clicks on the audio clock a little ahead, and reports which note is being heard. It uses Web Audio but never the DOM.

### `src/state/`

- `settings.js` — every setting, its default, its validation (`sanitize`) and its storage.
- `library.js` — the saved studies in localStorage: `loadLibrary`, `addToLibrary`, `removeFromLibrary`.
- `playback.js` — tempo, volume and the playback switches, kept apart from the settings: `loadPlayback`, `savePlayback`.

### `src/export/`

- `score-pdf.js` — `scoreToPdf(score, { text, pageSize })` returns the bytes of a PDF. It draws the output of `layoutScore` element for element, as `draw.js` does, so the two renderers must be changed together. Pure: it runs in Node, which is how it is tested.
- `pdf-writer.js` — a minimal PDF 1.4 writer: lines, polygons, reusable outlines and text in the built-in Times faces.
- `times-metrics.js` — the advance widths of those faces, for centring and right-aligning text.
- `glyph-outlines.js` — the outlines of the six Bravura glyphs the score uses. Generated by `scripts/extract-glyph-outlines.mjs`; never edited by hand.
- `download.js` — hands the bytes to the browser as a file, and chooses Letter or A4 from the reader's region. The only module here that touches the DOM.

### `src/ui/`

- `controls.js` — the settings panel.
- `describe.js` — every sentence about a study: title, the lines under it, plate number, library row, file name. Pure text, shared by the page, the library and the PDF so they cannot drift apart.
- `title-block.js` — writes those sentences into the page.
- `library-dialog.js` — the list of saved studies.
- `transport.js` — the playback row: Play / Stop, tempo, volume, the bar to start from, the count-in, click and loop switches, and the mark on the note that is sounding.

## Data

**Settings** (`src/state/settings.js`): `positions`, `rotatePositions`, `strings`, `noteValues`, `melody`, `key` (a key id; only Musical mode uses it), `accidentals` (`'none'`, `'sharps'` or `'flats'`; Random mode uses all three, Musical mode only asks whether it is `'none'`), `chords` (on or off) and `chordSizes` (some of 2, 3 and 4: how many notes a chord may have, melody included), plus two that the interface does not expose yet, `measures` and `maxLeapSteps`. Until keys were added `accidentals` was stored as true or false; `sanitize` still reads that, with true as `'sharps'`. `sanitize` turns any stored value into valid settings, and no list is ever empty.

**Playback preferences** (`src/state/playback.js`, localStorage key `guitar-reading-assistant.playback.v1`): `{ tempo, volume, countIn, metronome, loop }`. `tempo` is in quarter notes a minute, 40–208, and `volume` is 0–100. They are kept apart from the settings, so a change of tempo neither makes a new study nor goes into `score.settings` and the library. The bar to start from is not stored: every study shown starts from its first bar.

**Score** (`src/music/generate.js`):

```js
{
  seed,                    // the study's number
  settings,                // a copy of the settings it was generated with
  key,                     // a key id from theory.js ("D", "F#m") in Musical mode; null in
                           // Random mode and in a study saved before keys existed
  tonality,                // the key's label ("D major"), null in Random mode; a study saved
                           // before keys existed keeps the label it had ("G Mixolydian")
  measures: [{
    number,                // from 1
    position,              // 1-12
    notes: [{ pitch, start, dur, chord }],  // start and dur in sixteenths within the measure;
                           // chord (only on a note that has one) lists the chord's other
                           // pitches, lowest first, all below pitch
    harmony                // Musical mode only: [{ start, symbol }], the measure's one or two
                           // chords ("I", "V7/V", "♭VII"), the second from beat 3 (start 8)
  }]
}
```

A **pitch** is `{ letter, octave, alter, value, fingerings }`. `value` is what sounds, in semitones, with C4 = 48; `letter`, `octave` and `alter` (-1, 0 or +1) are how it is written. For most notes `value` is `octave * 12 + pitch class`, but the octave belongs to the letter: B♯3 has the value of C4. A pitch's `alter` is its spelling, not whether a sign is drawn: that is decided against the key signature in `layout.js`. `fingerings` is a list of `{ string, fret, finger }`, already narrowed to the enabled strings: every way the position plays that pitch. In a chord, the top pitch and the others carry exactly one, the way the chord is held.

**Saved study** (`src/state/library.js`, localStorage key `guitar-reading-assistant.library.v1`): a JSON array of `{ id, savedAt, data }`, where `data` is the encoded Score:

```js
{ v: 3, seed, tonality, key, settings, measures: [{ p: position, n: [note, ...], h: [[start, symbol], ...] }] }
// note: [value, alter, dur], or for the top of a chord
//       [value, alter, dur, string, finger, [[value, alter, string, finger], ...]]
```

The notes are stored, not just the seed, so a saved study still opens unchanged after the generators have been retuned. What can be worked out again is left out: a note's start, a measure's number, each pitch's letter and octave, which follow from `value` and `alter` (53 with a sharp is E sharp), and its fingerings, which `decodeScore` takes from the fretboard. That makes `fretboard.js` part of the stored format: every stored note must still be in the pool of its measure's position when the study is read, so taking a note out of a position would make the saved studies that use it stop appearing. The key ids in `theory.js` are part of it for the same reason: a study is stored under the id of its key, so renaming or withdrawing a key would hide the studies saved in it.

The format has versions, and `v` says which. Only the newest is written. Every older one stays readable, because people's saved studies are in it, and its reader is never changed: an old study has to open exactly as it did. A change of format is a new version with a reader of its own.

- **Version 1** (the format of the first release with a library) is from before a study could be in a key. It has no `key`, and a note in it is a white key written plain or a black key written as a sharp or a flat, nothing else. It decodes to a Score whose `key` is `null`, with the `tonality` it was saved with, which may be a mode no longer on offer ("G Mixolydian"). Its stored settings have no `key` either and hold `accidentals` as `true` or `false`; `sanitize` brings them up to date when the library loads the study, but the study's key is the Score's `key`, never `settings.key`.
- **Version 2** adds `key`: a key id, or `null` for a study without one. A note is whatever letter its `alter` lands on, so a key can write E sharp, B sharp, C flat or F flat.
- **Version 3** adds `h` to a measure of a study in a key: its chords, each `[start, symbol]`, the first at 0 and a second, if any, at 8; every symbol a chord the key has (`chordBySymbol` in `harmony.js`). A measure without `h` has no harmony. That makes the chord symbols part of the stored format, like the key ids: renaming one would hide the studies that use it. Versions 1 and 2 never read `h`. Version 3 also stores chords: a note may carry one to three notes below it, each with its string and finger, and the top note its own. The fret follows from the string. Each must be a fingering the pool offers, finger 0 exactly on an open string, one note to a string, rising; whether a hand can hold the chord is not checked, since that rule belongs to the generator and may change.

`decodeScore` returns `null` for anything it cannot read and never throws: a version or a key id it does not know, a note that is not in its position, a spelling its version does not have. Entries it cannot read are left in storage untouched, so a newer version's studies survive an older one. A study stored in an old version is not rewritten either: it stays as it is until it is deleted, and only a study saved now is written as version 3. A study in quarter notes takes about 1 KB.

Every save and delete re-reads the stored list first, so two tabs of the app never overwrite each other's studies, and `main.js` listens for the `storage` event so that a change made in another tab shows up in this one.

**Layout** (`layoutScore`): systems, each with its staff position, its key signature (a list of `{ sign, x, y }`, empty without a key), its measures (each with its `number`, its edges `x0` and `x1`, its notes and beams), and for every note its `x`, `y`, ledger lines, accidental sign and stem, plus the beams of each measure. A note also has `heads`, every notehead lowest first with its `y`, sign and the sign's right edge: one for a single note, two to four for a chord, whose `x`, `y` and sign are those of its top notehead.

## Rules that hold everywhere

- A note's pitch always comes from the pool of its measure's position, so it always has a fingering there.
- A measure always lasts sixteen sixteenths, and no note crosses a beat.
- The same settings and seed always give the same Score.
- Layout never changes the music, and drawing never changes the layout.
- A saved or exported study is described by `score.settings`, the settings it was generated with, not by the settings panel.
- Storage is best-effort: the library and the settings never throw when localStorage is missing, blocked or full, and the app carries on. A study that cannot be saved or deleted is reported in the status line. Settings that cannot be stored are simply not remembered, and a library that cannot be read shows as empty.

## How a change usually travels

A new setting: `settings.js` (default and validation) → the control in `index.html` and `ui/controls.js` → the generator or renderer that reads it → a test → the relevant doc.

A new notation element (a rest, a tie): the Score shape in `generate.js` → the codec in `score-codec.js`, as a new version that still reads the old one → geometry in `layout.js` with a test → a primitive in `draw.js` and the same one in `export/score-pdf.js` → `docs/engraving.md`.
