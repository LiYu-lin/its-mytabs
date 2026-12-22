# AGENTS.md — MyTabs Guitar Coach Autonomous Engineering Contract

You are extending an existing fork of **`louislam/its-mytabs`** into a local-first **Guitar Functional Chart + Tablature + Interactive Rhythm Coach** studio.

Before modifying ANY code, read:
1. `SPEC.md`
2. `docs/SONG_IR_SPEC.md`
3. `docs/ARCHITECTURE_MYTABS.md`
4. `docs/MILESTONES.md`

## 1. Golden Rule for Working Inside an Existing Fork
- **Inspect Before Assuming**: In M0, inspect the actual `its-mytabs` repository layout (`package.json`, `deno.json` if present, backend entrypoints, frontend Vue views/components, existing `@coderline/alphatab` wrapper, database/storage layer, and dev/build scripts). Write your findings to `docs/REPO_MAP.md` before writing feature code.
- **Additive, Low-Invasive Integration**: Do NOT break or rewrite existing `its-mytabs` `.gp`/`.gpx`/`.musicxml` upload, library browsing, audio sync, or playback flows. Mount new features as modular components, dedicated API endpoints, and a clean pure-TypeScript core module (`packages/music-core` or `shared/music-core`, matched to the repo's actual module resolution).
- **Respect the Existing Toolchain**: Follow the fork's native frontend framework (Vue 3 + TypeScript + Vite) and backend runtime (Deno or Node, whichever the repo actually uses). Do NOT introduce React or replace the backend server framework unnecessarily.

## 2. Core Architecture Principles
- **Single Source of Truth (`SongIR`)**: Functional Chart view, generated `alphaTex` tablature, and Rhythm Coach playback timelines MUST all compile from `SongIR`. Never scatter music-theory string regexes inside `.vue` templates.
- **Pure Core, Thin Shell**: Keep all music theory, key detection, Nashville Number System (NNS) / Roman numeral conversion, Capo/transpose invariance, voicing lookup, accompaniment lowering, `alphaTex` emission, and `PracticeEngine` loop/speed/gap math in pure TypeScript with ZERO DOM/Browser API dependencies so every rule is unit-tested cleanly.
- **Self-Verifying `alphaTex` Output**: Verify every emitted `alphaTex` string in automated unit tests by parsing it with the installed `@coderline/alphatab` `AlphaTexImporter` (check its exact `.d.ts` definitions in `node_modules` first) to guarantee zero parser errors.

## 3. Hard Forbidden Anti-Patterns
1. **NO `setInterval` / `setTimeout` direct audio triggering**: Custom Web Audio playback MUST use the two-clock look-ahead scheduler (`25ms` polling interval scheduling events `100ms` ahead on `AudioContext.currentTime`). UI cursors MUST update via `requestAnimationFrame` reading the audio clock or `alphaTab` position events.
2. **NO skipping or weakening tests**: Never mark failing tests `.skip` or relax assertions to force green CI. Fix the implementation.
3. **NO live internet calls in unit tests**: All online tab fetcher `SourceAdapter` tests MUST run against saved offline HTML/text fixtures under `tests/fixtures/` (or `server/test/fixtures/`).
4. **NO image OCR or anti-bot / CAPTCHA bypassing**: Never attempt to scrape image-based tabs or bypass protected sites. Support structured files (`.gp*`, `.cho`, `.txt`, `.song.json`), clean public text/HTML pages, and user-pasted URLs/text.
5. **NO blind API guessing**: Inspect installed TypeScript declarations (`.d.ts`) for `@coderline/alphatab`, `chordsheetjs`, and existing `its-mytabs` utilities before writing code against them.

## 4. Verification & Git Discipline
- Complete strictly one milestone (or cohesive sub-task) at a time following `docs/MILESTONES.md`.
- Before every commit, run the repository's typecheck, unit test suite, and build commands (documented in `docs/REPO_MAP.md`).
- Commit ONLY when typecheck, tests, and build all exit with code `0`. Use clear conventional commits (e.g., `feat(music-core): add NNS pass and alphaTex emitter`).
- Keep files focused and modular (aim for < 350 lines per file).
