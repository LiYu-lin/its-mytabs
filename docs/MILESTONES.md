# Development Milestones & Automated Acceptance Gates

Every milestone MUST pass typecheck, automated tests, and production build before advancing.

---

## M0: Fork Audit, Toolchain Alignment & `music-core` Scaffolding
- Inspect the forked `its-mytabs` repo thoroughly:
  - Runtime (Deno vs Node), package manager, frontend framework (Vue 3 / Vite), backend routes, storage layer, and how `@coderline/alphatab` is currently instantiated.
- Document findings in `docs/REPO_MAP.md` (exact dev/test/build commands, entry files, and chosen integration hook points).
- Scaffold `music-core/` with TypeScript strict mode and an automated test runner (Vitest or repo's native test runner) + install `chordsheetjs` (and `cheerio` on backend if needed).
- **Acceptance Gate**: Existing `its-mytabs` build/dev still works untouched; `music-core` smoke test passes.

---

## M1: `music-core` — SongIR, Music Theory Passes, Parsers & `PracticeEngine`
Implement and unit-test in `music-core/`:
1. `SongIR` schema + **3 built-in Demo Songs** + **8 built-in `RhythmPattern` presets**.
2. Parsers: `ChordPro`, `ChordsOverLyrics`, `autoDetect`, and `fromAlphaTabScore` DTO extractor.
3. Passes: `FunctionalDegreePass` (NNS & Roman) + `detectKey`, `CapoPass` & `TransposePass`, `VoicingLibrary` (standard + beginner simplified) + `findRetentionFingers`, `AccompanimentLowerPass`, `AlphaTexEmitter`, `PlaybackCompiler`.
4. Pure `PracticeEngine` state machine (Count-in, A-B Loop, Speed Trainer, Mute-Drop Gap Practice).

- **Mandatory Automated Test Assertions (ALL MUST PASS)**:
  1. `Em, C, G, D` in G Major -> NNS `6-, 4, 1, 5` and Roman `vi, IV, I, V`.
  2. `G/B` in G Major -> NNS `1/3`; `Am7` in C Major -> `6-7`.
  3. Changing Capo from `2` to `0` on A Major (G-shape `Em-C-G-D`) shifts written shapes up 2 semitones (`F#m-D-A-E`), preserves sounding pitch classes, and keeps NNS `6-, 4, 1, 5` 100% invariant.
  4. `findRetentionFingers(C, Am)` returns `{ string: 2, fret: 1 }` and `{ string: 4, fret: 2 }`.
  5. `AccompanimentLowerPass` extends note durations on `sustain` steps and compiles `3/4` triplet (9 steps/bar) without beat overflow.
  6. `AlphaTexEmitter` output for all 3 demo songs and all 8 rhythm presets parses cleanly through `@coderline/alphatab`'s `AlphaTexImporter` with ZERO errors.
  7. `PlaybackCompiler` places Beat `2 &` at exact beat offset `1.5`, and applies `+capo` to emitted MIDI note pitches.
  8. `PracticeEngine`:
     - Emits exact 1-bar count-in before `loopStartBar`.
     - Wraps A-B loop cleanly from `loopEndBar` to `loopStartBar`.
     - Increments BPM strictly at loop boundaries and clamps at `targetBpm`.
     - Mute-Drop (`playBars=1, muteBars=1`) yields `isGapMuted=false` on bar 0, `true` on bar 1, `false` on bar 2 while metronome stays active.

---

## M2: Web Audio Coach Engine & `alphaTab` Bridge (`<frontend>/src/coach/audio/`)
Implement:
1. `KarplusStrongSynth.ts` (plucked acoustic tone, directional down/up strum spread, percussive mute scratch).
2. `ClickSynth.ts` (Beat 1 accent, main beats, subdivision hi-hat/tick).
3. `LookaheadScheduler.ts` (`25ms` polling + `100ms` look-ahead on `AudioContext.currentTime`, driven by `PracticeEngine`).
4. `AlphaTabCoachBridge.ts` (hooks into `its-mytabs`'s existing `alphaTab` API for native `.gp` files: extracts `Score` DTO for Functional Chart, syncs bar highlight, and implements Speed Trainer + Mute-Drop track volume toggling).

- **Acceptance Gate**: Typecheck + unit tests for scheduler math/mocked AudioContext + frontend build pass with 0 errors.

---

## M3: Vue Dual-View Workspace, Rhythm Step Grid & Standalone Rhythm Lab
Integrate into `its-mytabs`'s Vue 3 frontend without breaking existing pages:
1. `useCoachStore.ts` managing current `SongIR`, notation mode (`NNS`/`Roman`/`Chord`), Capo, Key transpose, Beginner Simplify, active `RhythmPattern`, A-B loop, Speed Trainer, Mute-Drop, and Mixer volumes.
2. `DualWorkspace.vue`: Enhances the song player view with `Split | Functional | Tab` toggle + quick Demo song switcher.
3. `FunctionalChart.vue` + `ChordDiagramSvg.vue`: Sectioned bar cards, lyric lines, clickable seek, active bar pulse, and **Next-Chord Look-ahead Banner** with green retention-finger dots.
4. `RhythmStepGrid.vue`: Visual step grid (`1 & 2 & 3 & 4 &` / 16th / 3/4 triplet), click-to-edit actions, 8 preset picker, live step cursor, and real-time recompilation of both audio and `alphaTex`.
5. `PracticeControlDock.vue`: Play/Pause/Stop (plus Spacebar shortcut), BPM slider, Count-in, A-B Loop pickers, Speed Trainer & Mute-Drop popovers, and 2-stem mixer (Metronome Beat/Subdivision toggle + Guitar volume/mute).
6. `RhythmLabPage.vue`: Dedicated route/tab in `its-mytabs` navigation so the user can practice any rhythm pattern standalone.

- **Acceptance Gate**: Frontend builds cleanly (`0` TypeScript errors); existing `.gp` player still loads; switching all 3 Demo songs renders Functional Chart + `alphaTab` SVG + playable Web Audio without console errors.

---

## M4: Backend `/api/coach/*`, Pluggable Web Fetcher & Library Modal
Implement in backend + wire to Vue UI:
1. `SongIRStore.ts` (JSON persistence alongside `its-mytabs` data directory) + `FetchDiskCache.ts` (SHA-256 keyed cache with TTL).
2. `SourceAdapter` interface + `GenericUrlAdapter` (fetch URL with 10s timeout, strip boilerplate, extract `<pre>` / chords-over-lyrics / ChordPro, score completeness, compile to `SongIR`) + `PublicSourceAdapter` (search open public text/ChordPro sources with graceful error handling).
3. Mount `/api/coach/*` routes on the existing `its-mytabs` server.
4. `ImportFetchModal.vue`: Drag-and-drop `.cho`/`.txt`/`.song.json`, paste raw text with live preview, paste URL or search online -> ranked candidate list -> preview Functional + Tab views -> Save to library.

- **Mandatory Automated Test Assertions**:
  1. `SongIRStore` CRUD endpoints pass using an isolated temp directory.
  2. `GenericUrlAdapter` parses at least 3 offline fixtures under `test/fixtures/` (clean `<pre>` tab, embedded ChordPro page, malformed/empty page returning graceful error).
  3. `FetchDiskCache` hits disk cache on repeat requests without re-invoking the mock HTTP fetcher.
  4. Zero live network calls during test execution.
