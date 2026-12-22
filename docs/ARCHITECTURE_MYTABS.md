# Architecture & Integration Guide for `its-mytabs` Fork

## 1. Integration Strategy (Inspect First, Plug In Cleanly)
Because this project starts from your forked **`louislam/its-mytabs`** repository, M0 MUST inspect the exact runtime/build configuration (`deno.json` vs `package.json`, backend framework, Vue 3 frontend setup, and database/file storage) and write `docs/REPO_MAP.md`.

Regardless of minor repo layout variations, keep our additions cleanly separated into **4 bounded modules**:

```text
<its-mytabs-root>/
├── AGENTS.md
├── SPEC.md
├── docs/
│   ├── REPO_MAP.md              # Generated in M0 after inspecting actual fork files
│   ├── SONG_IR_SPEC.md
│   ├── ARCHITECTURE_MYTABS.md
│   ├── MILESTONES.md
│   └── DSH_PROMPTS.md
├── music-core/                  # Module 1: Pure TS compiler, parsers, PracticeEngine (zero DOM)
│   ├── src/
│   │   ├── ir/                  # types.ts, seeds.ts (3 built-in demo songs)
│   │   ├── music/               # notes.ts, chords.ts, voicings.ts, patterns.ts (8+ presets)
│   │   ├── parsers/             # chordpro.ts, textTab.ts, autoDetect.ts, fromAlphaTabScore.ts
│   │   ├── passes/              # functional.ts, capo.ts, lowerToTab.ts, emitAlphaTex.ts, compilePlayback.ts
│   │   ├── practice/            # PracticeEngine.ts (pure state machine for Count-in, Loop, Speed, Mute-Drop)
│   │   └── index.ts
│   └── test/                    # Vitest (or native test runner) unit tests
├── <frontend>/src/coach/        # Module 2 & 3: Vue 3 components + Web Audio Coach engine
│   ├── audio/
│   │   ├── KarplusStrongSynth.ts
│   │   ├── ClickSynth.ts
│   │   ├── LookaheadScheduler.ts
│   │   └── AlphaTabCoachBridge.ts   # Bridges PracticeEngine to native alphaTab for .gp files
│   ├── stores/
│   │   └── useCoachStore.ts         # Pinia or Vue reactive store
│   └── components/
│       ├── DualWorkspace.vue        # Split / Functional / Tab view wrapper around existing player
│       ├── FunctionalChart.vue      # NNS/Roman/Chord bar grid + Next-Chord Look-ahead Banner
│       ├── ChordDiagramSvg.vue      # Compact SVG fretboard with green retention-finger highlights
│       ├── RhythmStepGrid.vue       # Clickable step rhythm editor + preset switcher
│       ├── PracticeControlDock.vue  # Play/Pause, BPM, Count-in, A-B Loop, Speed Trainer, Mute-Drop, Mixer
│       ├── RhythmLabPage.vue        # Standalone Rhythm Lab route/view
│       └── ImportFetchModal.vue     # Drop .cho/.txt/.song.json, paste text, search/fetch URL
└── <backend>/fetcher/           # Module 4: Online tab fetcher + sidecar SongIR storage
    ├── adapters/
    │   ├── SourceAdapter.ts
    │   ├── GenericUrlAdapter.ts     # Fetches clean HTML URLs via cheerio/DOM parser
    │   └── PublicSourceAdapter.ts   # Searches open public text/ChordPro sources
    ├── cache/
    │   └── FetchDiskCache.ts        # SHA-256 keyed disk cache with TTL
    ├── storage/
    │   └── SongIRStore.ts           # Stores .song.json sidecars alongside its-mytabs data dir
    └── test/fixtures/               # Saved offline HTML/text fixtures
```

---

## 2. Dual Audio & Sync Architecture

We support **two playback engines** driven by the **exact same `PracticeEngine` state machine**:

### Mode A: FretIR Web Audio Coach (For SongIR / ChordPro / Fetched Songs / Rhythm Lab)
- **Scheduler (`LookaheadScheduler.ts`)**:
  - `25ms` JS polling timer schedules audio events `100ms` ahead onto `AudioContext.currentTime`.
  - Reads live BPM from `PracticeEngine` so Speed Trainer increments smoothly at loop boundaries.
  - Exposes `getPlaybackCursor(audioCtx.currentTime)` returning `{ barIndex, stepIndex, beatInBar, isCountIn, isGapMuted, currentBpm, loopCount }` consumed by Vue's `requestAnimationFrame` loop.
- **Acoustic Guitar Synth (`KarplusStrongSynth.ts`)**:
  - Pure Web Audio plucked string physical model (short filtered noise excitation into delay line + low-pass damping feedback), requiring ZERO external audio assets and working 100% offline.
  - Downstroke: low-to-high string stagger (`22ms` heavy / `16ms` light), fuller low-mid body.
  - Upstroke: high-to-low string stagger (`14ms`), brighter tone, `0.75x` velocity.
  - Percussive Mute (`×`): `35ms` bandpass-filtered noise burst (`~1200Hz`).
- **Metronome (`ClickSynth.ts`)**:
  - Accent Beat 1: crisp high woodblock (`~1100Hz` short sine+triangle decay).
  - Main Beats (`2, 3, 4`): mid woodblock (`~780Hz`).
  - Subdivisions (`&`, `e`, `a`, triplets): crisp closed hi-hat / soft tick (`~4500Hz` highpass noise `18ms`).
- **Visual Sync to `alphaTab`**:
  - Feed compiled `alphaTex` into `its-mytabs`'s `alphaTab` API (`api.tex(alphaTexString)`).
  - Highlight the active bar in `alphaTab` (or sync its tick position without double-playing audio by keeping `alphaTab` muted while Mode A is active).

### Mode B: Native `alphaTab` Coach Bridge (For Uploaded `.gp/.gpx/.musicxml` Files)
- Keep `its-mytabs`'s original `alphaTab` SoundFont playback untouched when user plays a native `.gp` file.
- `AlphaTabCoachBridge.ts` subscribes to `alphaTab`'s `playerPositionChanged` / `playedBeatChanged` events:
  - Drives the **Functional Chart** active bar highlight & **Next-Chord Look-ahead Banner**.
  - Implements **Speed Trainer** by detecting A-B loop wrap and updating `api.playbackSpeed`.
  - Implements **Mute-Drop (留白抽考)** by calling `api.changeTrackVolume(guitarTracks, 0)` during muted bars while keeping `api.metronomeVolume > 0`, then restoring volume on play bars.

---

## 3. Backend API Contract (Mount Under `/api/coach/*`)
Mount new routes under a clean `/api/coach/*` namespace so they never collide with `its-mytabs`'s existing endpoints. Every endpoint returns `{ ok: true, data: ... }` or `{ ok: false, error: string }`:

- `GET /api/coach/health` -> `{ status: "ok", version: "1.0" }`
- `GET /api/coach/songs` -> List saved `SongIR` summaries + 3 built-in demo songs.
- `GET /api/coach/songs/:id` -> Fetch full `SongIR` JSON (plus compiled `alphaTex`).
- `POST /api/coach/songs` -> Validate and persist `SongIR` into `SongIRStore` (and optionally register an `alphaTex` entry into `its-mytabs` library if appropriate).
- `DELETE /api/coach/songs/:id` -> Delete a saved `SongIR`.
- `POST /api/coach/parse` -> Body `{ format?: "auto" | "chordpro" | "text", content: string }` -> Returns `{ song, alphaTex, warnings, completenessScore }`.
- `POST /api/coach/fetch/url` -> Body `{ url: string }` -> Fetches URL (10s timeout + disk cache), extracts chords/lyrics via `GenericUrlAdapter`, compiles to `SongIR` preview.
- `GET /api/coach/fetch/search?q=<query>` -> Runs enabled `SourceAdapter`s, returns ranked candidates `Array<{ title, artist, source, url, score, previewMeta }>`.
