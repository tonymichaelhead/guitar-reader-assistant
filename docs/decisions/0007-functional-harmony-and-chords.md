# 7. Musical mode follows a functional progression, and may add chords

Date: 2026-11-26
Status: Accepted. Amends record 6 on spelling.

## Context

Musical mode set one chord per measure from a fixed list of fourteen progressions (eight in major, six in minor) and steered the melody by it. The owner asked for many progressions, all logical by the rules of tonal harmony, for the melody to follow them whether or not chords are shown, and for accidentals to be possible inside chords.

## Decision

- **A grammar, not a list.** Progressions come from the phrase model (tonic, predominant, dominant, tonic, never backwards) and a table of which chord may follow which, a simplified form of Piston's table of usual root progressions. Every progression a phrase shape allows is listed once per key and drawn by weight. That gives hundreds per key, each of which a theory student would accept, and a test can check every one of them against the rules. A curated list would have been easier to read but short, and each new entry would have been a matter of taste.
- **Harmonic rhythm.** A measure holds one chord or two (changing at beat 3), never more, and the first and last measures of a phrase hold one.
- **Chromatic chords come from the accidentals setting.** With notes outside the key on, a minor key's dominant is major, and secondary dominants and chords borrowed from the parallel minor (iv, ♭VI, ♭VII in major; the major IV and the Picardy third in minor) may appear. With it off, harmony stays inside the key.
- **Chord letters are strict.** A chord is written in stacked thirds on its own letters, so V7/vi in E major is G♯–B♯–D♯–F♯, not G♯–C–D♯–F♯. Record 6 avoids E♯, B♯, C♭ and F♭ for chromatic passing notes, because there the letter is a matter of direction and the easier one reads as well. In a chord the letter shows the chord's shape, and a wrong one hides it. A chord that would need a double sharp or flat is simply not used in that key; of the fourteen keys only C♯ minor loses one (V7/V).
- **The melody serves the harmony.** It takes up the altered tone of a chromatic chord as a chord tone, which may stand on a strong beat, and never sounds the scale note that the chord alters.
- **The harmony is stored.** Each measure of a Musical study records its chords as Roman-numeral symbols, in version 3 of the stored format. Versions 1 and 2 are read exactly as before. Recording the harmony lets the tests check the melody against it, and keeps the chords of a saved study once the generator has moved on.

## Consequences

- Every Musical study with a given seed has changed. Saved studies have not: they store their notes.
- Chord symbols are part of the stored format, like key ids: renaming or removing one hides the studies that use it.
- The melody's statistics barely moved (see `docs/music-generation.md`); chromatic notes rose by about a point, from chord tones.
- Inversions, diminished chords, augmented sixths and modulation are not generated.
