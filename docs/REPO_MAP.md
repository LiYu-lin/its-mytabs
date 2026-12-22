# REPO_MAP — `its-mytabs` Guitar Coach Fork (Final State, M0–M4)

Base audit was made in M0 against fork `LiYu-lin/its-mytabs` (upstream `louislam/its-mytabs` v1.8.0, commit `92611c8`); this document reflects the final post-M4 state including the final-audit pass.

## 1. Runtime & Toolchain

| Concern | Finding |
| --- | --- |
| Backend runtime | **Deno 2.x** (`deno.jsonc`, `"unstable": ["fmt-component", "kv"]`). Deno `2.4.4+` required by README; verified with Deno 2.9.9. |
| Package manager | **`deno install`** (Deno's npm/JSR resolver), not npm/pnpm/yarn. `nodeModulesDir: "none"`, `lock: false` in root `deno.jsonc`. Frontend gets its own `frontend/node_modules`. |
| Node | Not required for the app itself. Node.js `/ npm` are only used for ad-hoc tooling. |
| Frontend framework | **Vue 3.5** (`<script>`/`<script setup>` mix) + **vue-router 4** + **bootstrap-vue-next 0.40** + **vue-i18n 11** + **Pinia not installed** (use a Vue `reactive` store or add Pinia if needed). |
| Bundler | **Vite 7** driven by `deno run build` (`frontend/package.json`). Output goes to repo-root `dist/`. `frontend/vite.config.ts` is evaluated by Deno and imports `jsr:@std/jsonc` to read `deno.jsonc`. |
| Styling | SCSS (`frontend/src/styles/main.scss`, `vars.scss`); Bootstrap 5 classes. |
| Tests | Backend/extension: `deno test --allow-all` (Deno built-in runner, files `*_test.ts`). Frontend e2e: Playwright (`frontend/e2e`). No existing frontend unit-test runner. |
| Lint/format | `deno fmt` + `deno lint` via `deno task check`. Windows checkouts need LF line endings (`core.autocrlf=false`), otherwise `deno fmt --check` reports CRLF diffs. |

## 2. Commands

Run from the repo root (`its-mytabs/`):

```bash
# Install backend deps (root deno.jsonc)
deno install

# Install frontend deps
deno task install-deps            # cd frontend && deno install

# Build frontend -> ./dist
deno task build-frontend          # cd frontend && deno run build

# Start production server (requires ./dist)
deno task start                   # deno run --allow-all backend/main.ts   (port 47777)

# Development (builds frontend, then backend watch + Vite dev server)
deno task dev                     # requires Unix `NODE_ENV=...`; on Windows run parts separately:
deno task backend-dev             # may need $env:NODE_ENV="development"
deno task frontend-dev

# Tests & checks
deno task test                    # deno test --allow-all  (43 tests at baseline; 79 at final state)
deno task check                   # fmt --check + lint + check + frontend fmt --check
deno check backend/main.ts frontend/src/main.ts

# music-core (added in M0)
cd music-core && npm test         # vitest run
cd music-core && npm run typecheck # tsc --noEmit

# Frontend coach audio/lifecycle unit tests (added in M2, mocked AudioContext / alphaTab)
cd frontend && npm test           # vitest run (frontend/vitest.config.ts; 33 tests at final state)

# Frontend SFC typecheck (added in M4; vue-tsc lives in frontend/package.json devDependencies)
cd frontend && npm run typecheck  # vue-tsc --noEmit
```

Note: `backend-dev` / `dev` use POSIX `NODE_ENV=development` inline syntax; on Windows set `$env:NODE_ENV="development"` before invoking.

## 3. Directory Map

```text
its-mytabs/
├── deno.jsonc                 # Root config: tasks, imports map (Hono, std, zod, cheerio, ...)
├── backend/
│   ├── main.ts                # Hono app + @hono/node-server, all /api/* routes, static serving
│   ├── fetcher/               # M4: coach fetcher backend
│   │   ├── coachRoutes.ts     # /api/coach/* Hono sub-app ({ ok, data|error } contract)
│   │   ├── adapters/          # SourceAdapter interface + GenericUrlAdapter + PublicSourceAdapter
│   │   ├── cache/FetchDiskCache.ts   # SHA-256 URL-keyed disk cache with TTL
│   │   ├── storage/SongIRStore.ts    # DATA_DIR/coach/songs/*.song.json CRUD (traversal-safe)
│   │   └── test/              # Deno tests + offline fixtures (zero live network)
│   ├── auth.ts                # better-auth session helpers
│   ├── common.ts              # supported format/audio lists, MIDI program name table
│   ├── converter.ts           # tab conversion helpers
│   ├── db.ts                  # node:sqlite (config.db) + Deno.openKv; legacy KV -> config.json migration
│   ├── separate.ts            # stem separation job queue / worker
│   ├── socket.ts              # socket.io server
│   ├── tab.ts                 # tab CRUD over filesystem: data/tabs/<id>/{config.json, tab.*, audio}
│   ├── util.ts                # paths (DATA_DIR env, default ./data), version, ffmpeg helpers, format checks
│   ├── zod.ts                 # request/config schemas
│   └── *_test.ts              # Deno tests (main_test, tab_test, separate_test, container_test)
├── frontend/
│   ├── deno.jsonc
│   ├── package.json           # deps: @coderline/alphatab 1.8.4, @coderline/alphatab-vite, vue 3.5, vite 7
│   ├── vite.config.ts         # vue() + alphaTab() + gzip + visualizer; outDir ../dist
│   ├── tsconfig.json          # module esnext, moduleResolution nodenext, allowImportingTsExtensions
│   ├── public/font, soundfont # Bravura font + sonivox soundfont served as static assets
│   └── src/
│       ├── main.ts            # createApp(App), router, i18n, bootstrap, FontAwesomeIcon
│       ├── router.ts          # /, /tab/:id, /new-tab, /settings, /login, /register, /rhythm-lab, /coach (demo-mode guard updated)
│       ├── App.vue            # <router-view />
│       ├── layouts/Layout.vue # router-view + footer + notifications
│       ├── pages/             # Home, Dashboard, Tab (2216 lines, the player), TabConfig, TabNew, Settings, Login, Register
│       ├── components/        # TabItem, SyncOptions, Logo
│       ├── app.ts             # baseURL, socket.io client, fetch helpers, preferred instrument
│       ├── count-in.ts        # custom count-in for external audio players (@foleyjs/core)
│       ├── selection.ts       # alphaTab selection handles/cursor logic
│       ├── coach/             # M1–M4: Guitar Coach (music-core via @music-core alias)
│       │   ├── audio/         # KarplusStrongSynth, ClickSynth, LookaheadScheduler, AlphaTabCoachBridge, mockAudioContext (+ tests)
│       │   ├── player/        # CoachPlayer (AudioContext lifecycle + scheduler rebuilds, + lifecycle tests)
│       │   ├── stores/        # useCoachStore (Vue reactive singleton: song, practice controls, derived SongIR compilations)
│       │   ├── components/    # DualWorkspace (embedded + standalone), CoachPage (/coach), FunctionalChart, RhythmStepGrid,
│       │   │                  #   PracticeControlDock, ChordDiagramSvg, ImportFetchModal, RhythmLabPage
│       │   ├── tabApiTypes.ts # Structural alphaTab API typing shared by embedded/standalone workspaces
│       │   ├── api/           # M4: typed /api/coach/* client (coachClient.ts + vitest tests)
│       ├── util.ts            # bar key signatures etc. (imports @coderline/alphatab)
│       ├── auth-client.ts, i18n.ts, icon.ts, zod.ts, styles/
│       └── vite-env.d.ts      # window.api typing
├── extra/                     # demo-tab.gp, config-template.db, binary/release scripts, mpchc controller
├── test/                      # Deno tests: count-in_test.ts, release_test.ts
└── docs/                      # SONG_IR_SPEC, ARCHITECTURE_MYTABS, MILESTONES, DSH_PROMPTS, REPO_MAP
```

## 4. Storage & Backend Routes

- **Data dir**: `DATA_DIR` env or `./data` (resolved in `backend/util.ts`).
  - `data/tabs/<id>/config.json` — `{ tab, audio[], youtube[] }` (Zod-validated in `backend/zod.ts`).
  - `data/tabs/<id>/tab.gp|gpx|...` — uploaded score file.
  - `data/tabs/<id>/*.mp3|ogg|flac` — audio files (muxed metadata in `config.json`).
  - `data/tabs/<id>/<audio>.stem.*` — separated stems.
  - `data/config.db` — SQLite (`node:sqlite`) + Deno KV; initialised from `extra/config-template.db`.
- **Routes** (`backend/main.ts`): `/api/is-finish-setup`, `/register`, `/api/new-tab`, `/api/new-tab/template/:type`, `/api/tabs`, `/api/tab/:id` (GET/POST/DELETE), `/api/tab/:id/fav`, `/api/tab/:id/replace`, `/api/tab/:id/file`, `/api/tab/:id/temp-token`, `/api/tab/:id/audio...`, `/api/tab/:id/youtube...`, `/api/tab/:id/open-folder`, `/api/tab/:id/open-external`, `/api/separate/status`, `/api/settings`, static `/` → `./dist`. Auth via better-auth (`/api/auth/*`).
- **Integration hook for M4**: add a Hono sub-app (`/api/coach/*`) and register it on the `Hono` instance in `backend/main.ts` before the static fallback; store sidecars under `path.join(dataDir, "coach", "songs")`.

## 5. `@coderline/alphatab` Usage

- Version `1.8.4`, declared in `frontend/package.json` as devDependency (bundled by Vite through `@coderline/alphatab-vite`'s `alphaTab()` plugin which handles worker/worklet assets).
- **Player page** (`frontend/src/pages/Tab.vue`): dynamically imports `@coderline/alphatab`, constructs `new alphaTab.AlphaTabApi(container, settings)` with:
  - `core.file = getFileURL(tempToken)` (loads `.gp*`/`.musicxml` from backend `/api/tab/:id/file`),
  - `player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer | EnabledExternalMedia | EnabledBackingTrack`,
  - `soundFont: "/soundfont/sonivox.sf2"`, `fontDirectory: "/font/"`, `engine: "html5"`.
  - Exposes `window.api` for debugging. Uses `api.playbackRange`, `api.tickPosition`, `api.beatMouseDown`, `api.playerReady`, `api.changeTrackVolume` etc.
- **Headless score loading** (`frontend/src/pages/TabConfig.vue`, `TabNew.vue`): `await import("@coderline/alphatab")` then `alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings())`.
- **`alphaTex` support**: the installed build includes `alphaTab.importer.AlphaTexImporter` (extends `ScoreImporter`):
  - `initFromString(tex: string, settings: Settings): void`
  - `readScore(): Score` (throws `UnsupportedFormatError` / `AlphaTexErrorWithDiagnostics` on lexer/parser/semantic errors, which are also inspectable via `lexerDiagnostics`, `parserDiagnostics`, `semanticDiagnostics` — each an `AlphaTexDiagnosticBag` with `.items` / `.hasErrors`).
  - Verified alphaTex 1.8.4 syntax (see `music-core/test`): metadata args need parentheses when multiple (`\ts (4 4)`, `\tuning (E4 B3 G3 D3 A2 E2)`); beats are `:duration (fret.string ...)` where string is numbered **1 = low string (6th) … 6 = high string (1st)** in alphaTex (`note.string` becomes `6 - (alphaTexString - 1)`, so alphaTex `(.1)` = 6th/low E string, `(.6)` = 1st/high E string); chords `:4 (2.5 2.4 ...){ch "Em"}`; tuplets `:8{tu 3}`; dotted `{d}`; rests `:4 r`; dead notes `x`; ties `-.string`.
- **Node/Vitest caveat**: `npm:@coderline/alphatab` main entry (`dist/alphaTab.mjs`) calls `Environment.initializeMain` and references `window`/`Element`; in **Node** it imports fine (verified via `frontend/node_modules/@coderline/alphatab/dist/alphaTab.mjs`), while **Deno** throws `window is not defined`. Therefore M1 unit tests run with **Vitest on Node** (Node 23 installed), resolving `@coderline/alphatab` from `frontend/node_modules`.

## 6. Chosen Integration Points (M1–M4)

- **`music-core/`** at repo root: pure TS, zero DOM. Own `package.json` + `tsconfig.json` (strict) + Vitest tests (`music-core/test/*.test.ts`). Standalone npm-run; no changes to root `deno.jsonc` imports needed for M1.
- **Frontend (M2/M3)**: `frontend/src/coach/{audio,player,stores,components}`; route additions in `frontend/src/router.ts` (`/rhythm-lab`, `/coach`, both allowed in demo mode); embedded in `Tab.vue` via a dual-view wrapper without touching existing `.gp` flow, plus the standalone `CoachPage.vue` (own alphaTab container, no upload required) linked from the Dashboard navbar as "Guitar Coach".
- **Backend (M4)**: `backend/fetcher/` and `/api/coach/*` sub-app in `backend/main.ts`; `SongIR` sidecars under `DATA_DIR/coach/songs`, fetch cache under `DATA_DIR/coach/cache`. music-core is consumed directly from `backend/` via relative TS imports; the bare `chordsheetjs` specifier is mapped in the root `deno.jsonc` imports (`npm:chordsheetjs@^18.0.0`), so `deno task check/test` type-check and run the shared music-core sources under Deno 2 while `music-core npm test` keeps running on Node/Vitest.
- **Existing features must stay untouched**: no edits to `Tab.vue` core playback, backend tab routes, or storage formats in M0/M1.

## 7. Baseline Verification (M0)

- `deno task test`: **43 passed, 0 failed**.
- `deno task build-frontend` (`cd frontend && deno run build`): **✓ built** (Vite 7.3.8), output to `../dist`.
- `deno task check`: backend typecheck/lint pass; `deno fmt --check` fails only on CRLF line endings in a fresh Windows checkout unless the repo is checked out with LF (`git config core.autocrlf false`).

## 8. Final Verification (post-M4 audit)

- `music-core`: `npm test` **111 passed** (+2 中文弹唱谱 cases, +1 single-bar loop × Speed Trainer × Mute-Drop combo case), `npm run typecheck` clean.
- `frontend`: `npm test` **33 passed** (adds `CoachPlayer` lifecycle tests: lazy AudioContext creation/auto-resume, rapid play/stop/switch without double-scheduling or timer leaks, dispose), `vue-tsc --noEmit` clean.
- `deno task check` / `deno task test` / `deno task build-frontend`: green (the flaky `FetchDiskCache` TTL test was made deterministic by rewriting `expiresAt` instead of sleeping over a 10 ms TTL).
- Entry audit: `/coach` (standalone谱房: Demo / 谱库 / 导入抓谱 / 双视图带弹), `/rhythm-lab`, embedded workspace in `Tab.vue`; demo-mode route guard allows `/coach`; navbar "Guitar Coach" link visible without login.
