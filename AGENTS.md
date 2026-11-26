# Guitar Reading Assistant

A browser app that generates sight-reading studies for classical guitar and engraves them as SVG. It is a static site: no build step, no runtime dependencies, no framework.

## Commands

- `npm start` — serve the app at http://localhost:5173. ES modules do not load from `file://`, so opening `index.html` directly does not work.
- `npm test` — run every unit test (Node's built-in runner; needs Node 22 or newer).
- `node --test test/musical-melody.test.js` — run one test file.
- `node --test --test-name-pattern="cadence" "test/*.test.js"` — run tests by name.

There is no lint, type-check or build command.

**Deployment:** GitHub Pages serves the root of the `main` branch at https://tonymichaelhead.github.io/guitar-reader-assistant/. Pushing to `main` publishes, usually within a couple of minutes. The empty `.nojekyll` file tells Pages to serve the files exactly as they are.

## Hard constraints

- **No dependencies, bundler, framework or TypeScript.** The browser loads the files in `src/` as they are. See `docs/decisions/0001`.
- **`src/music/` is pure.** No DOM, no `Math.random`, no clock. All randomness comes through the `rng` argument, so a seed reproduces a score. See `docs/decisions/0003`.
- **`src/audio/timeline.js` and `pluck.js` are pure as well**, so they run in Node; `pluck.js` takes its noise from an `rng`. `player.js` uses Web Audio but not the DOM.
- **`src/render/layout.js` is pure too.** It turns a Score into coordinates. Only `svg.js`, `draw.js`, `score.js`, `note-map.js` and `tooltip.js` touch the DOM.
- **Notation is drawn by hand with Bravura glyphs.** Do not add a notation library. See `docs/decisions/0002`.
- **Fonts in `assets/fonts/` ship unmodified, with their licence texts.** Bravura and Playfair Display have Reserved Font Names: do not subset, convert or rename them.

## Where things are

- `src/music/generate.js` — the single entry point of the music core: `generateScore(settings, seed)` returns a Score. The Score shape is documented at the top of that file.
- `src/main.js` — the only place a seed is chosen, and the only module that connects settings, score and page.
- `src/state/settings.js` — every setting, its default and its validation. A new setting starts here.
- `src/render/glyphs.js` — every SMuFL code point and Bravura metric the renderer uses.
- `src/music/score-codec.js` and `src/state/library.js` — how a Score is packed for storage, and the saved-studies list in localStorage.
- `src/export/` — the PDF export. `score-pdf.js` is a second renderer: it draws the same `layoutScore` output as `src/render/draw.js`, into a PDF instead of SVG.
- `src/audio/` — playback. `timeline.js` turns a Score into timed events, `pluck.js` synthesizes the guitar (Karplus-Strong), and `player.js` schedules them in Web Audio. `src/ui/transport.js` is the row of controls that drives it. See `docs/decisions/0008`.
- `src/ui/describe.js` — every sentence shown about a study (title, lines under it, plate number). The page, the library and the PDF all take their wording from it.

Units, which are easy to get wrong:

- Durations are counted in sixteenths: quarter 4, eighth 2, sixteenth 1.
- A pitch `value` counts semitones of the *written* pitch, so C4 is 48: `octave * 12 + pitch class` for all but the rare spellings that cross an octave (B♯3 has the value of C4). Guitar music sounds an octave lower than written.
- Layout lengths are SVG units; `SPACE` (12) is one staff space. Write sizes as multiples of `SPACE`, not as bare numbers.
- For playback, a pitch's `value` is the MIDI number of the note that *sounds*. Written C4 (48) sounds C3, which is MIDI 48. Tempo is in quarter notes a minute, so a sixteenth lasts `15 / bpm` seconds.

## Conventions

Generators take their inputs as one object and the `rng` last, and never reach for global state:

```js
export function randomMelody({ pools, rhythm, maxLeapSteps }, rng) {
  // ...
  choice = pick(rng, pool); // never Math.random()
}
```

- Comments say why, or state a musical or engraving rule; they do not restate the code.
- Tunable numbers of the musical generator live in the exported `TUNING` object, not inline.
- Controls are native inputs (`checkbox`, `radio`) styled with CSS. Do not rebuild them from `div`s.
- Colours, fonts and sizes come from the custom properties in `styles/tokens.css`.
- Commit messages are one short imperative sentence, like the existing history ("Add toggle for individual strings").

## Boundaries

**Always**

- Run `npm test` before calling a change done.
- Add or adjust a test with any change under `src/music/` or to `src/render/layout.js`.
- Look at the result in a browser (`npm start`) for anything visual. Tests cannot see the page.
- Update the doc that describes a behaviour in the same change that alters it.

**Ask first**

- Adding a dependency, a build step or a new top-level directory.
- Changing the Score shape, or a localStorage key or stored format (`settings.js`, `library.js`, `score-codec.js`). People's saved studies must keep opening: a format change needs a new codec version that still reads the old one. The same goes for removing a note from a position in `fretboard.js` (a stored study is checked against those pools when it is read) and for renaming or removing a key id in `theory.js` (a study is stored under the id of its key) or a chord symbol in `harmony.js` (a study stores its chords by symbol).
- Changing what Random mode produces. It is deliberately the original algorithm.
- Replacing or adding fonts.

**Never**

- Call `Math.random` under `src/music/`, or touch the DOM there or in `layout.js`.
- Put a notation glyph or metric anywhere but `glyphs.js`.
- Edit `src/export/glyph-outlines.js` by hand. It is generated by `scripts/extract-glyph-outlines.mjs`.
- Weaken a test's threshold to make it pass without saying so.

## Docs

Read the one that matches the work; none is needed for a small fix.

- `docs/architecture.md` — before moving code between modules or changing how data flows.
- `docs/music-generation.md` — before touching any generator. Every rule, weight and source is there.
- `docs/engraving.md` — before touching `layout.js` or `draw.js`. SMuFL conventions and the engraving rules followed.
- `docs/design-system.md` — before touching CSS or the controls. Tokens, contrast ratios and component rules.
- `docs/decisions/` — why the large choices were made. Add a new record to change one; do not rewrite an old one.

`src/music/AGENTS.md` and `src/render/AGENTS.md` hold the few rules specific to those directories.

## Gotchas

- Position I covers five frets (open strings plus frets 1–4). Every other position covers four.
- A pitch object carries its fingerings. To change a spelling use `respell`, which keeps them. `spell` and, in a key, `spellToward` return a bare spelling: merge it over the pool note (`{ ...pitch, ...spelling }`).
- Musical mode is always given the full chromatic pool, spelled for its key (`keyPool`), and decides for itself whether to use the notes outside the key. Random mode is given the pool already filtered and spelled by the accidentals setting (`poolFor`).
- "Accidental" means two things, so say which. `pitch.alter` is how a note is spelled (F♯ has alter 1 in any key). Whether a sign is drawn beside it is decided in `layout.js` against the key signature: in D major an F♯ gets no sign and an F♮ gets a natural. And a note is chromatic when it is outside the key (`inKey`), not when its alter is non-zero.
- `settings.accidentals` is `'none'`, `'sharps'` or `'flats'`. Random mode uses all three. Musical mode only asks whether it is `'none'`: the key does the spelling.
- The octave of a pitch belongs to its letter: B♯3 has the value of C4. Never derive the octave from `value` alone; use the spelling helpers in `pitch.js`.
- Only files matching `test/*.test.js` are tests. `test/helpers.js` is shared code.
- Settings persist in localStorage under `guitar-reading-assistant.settings.v1`. Remove that key to see the defaults again. Saved studies are under `guitar-reading-assistant.library.v1`, and tempo, volume and the playback switches under `guitar-reading-assistant.playback.v1`.
- There are two renderers. A change to how something is drawn in `src/render/draw.js` or `score.js` almost always needs the same change in `src/export/score-pdf.js`, and the other way round.
- A saved study is described and exported from `score.settings`, the settings it was generated with, not from the settings panel, which may have changed since.
- Several musical-mode tests assert statistics over many seeds (share of steps, share of chromatic notes). If you retune `TUNING`, expect to revisit them and the figures quoted in `docs/music-generation.md`.
