# MyTabs Guitar Coach — Product & Feature Specification

## 1. Product Goal
Extend the forked **`its-mytabs`** application so that for **any guitar song** (uploaded `.gp*` tab, imported ChordPro/text sheet, built-in demo, or online-fetched sheet), the user gets:

1. **Functional Chart View (功能谱)**: Key-agnostic harmonic progression (`NNS` e.g. `6- 4 1 5`, `Roman` e.g. `vi IV I V`, or concrete chords `Em C G D`), section headers, lyrics alignment, Capo/Key controls, and beginner voicing hints.
2. **Six-String Tablature View (六线谱)**: Powered by `its-mytabs`'s existing `alphaTab` engine — displaying either the native `.gp*` score OR a newly compiled `alphaTex` tablature generated from `SongIR` chords + selected rhythm pattern.
3. **Interactive Rhythm Coach (带弹教练)**: Visual step-grid rhythm breakdown + real-time synced audio playback + deliberate practice modes designed specifically to help beginners lock into guitar grooves and strumming patterns.
4. **Online Tab Fetcher & Importer (联网抓谱入库)**: Pluggable backend adapters to search public text/ChordPro tab sources or fetch a user-pasted tab URL, score metadata completeness, preview both views, and save straight into `its-mytabs`'s local library.

---

## 2. Core User Workflows

### 2.1 Song Sources & Built-in Practice Seeds
1. **3 Built-in Copyright-Safe Demo Songs** (accessible via a one-click "Demo / Seed Songs" button or seeded into the library without overwriting user songs):
   - **Demo 1 — Folk-Pop Strum (4/4)**: Sounding Key `A Major`, `Capo 2` (played in G shapes: `Em - C - G - D`), `100 BPM`, classic syncopated strum (`↓ — ↓ ↑ — ↑ ↓ ↑`).
   - **Demo 2 — Melancholic Arpeggio (4/4)**: Sounding Key `A Minor`, `Capo 0` (`Am - G - F - C - Dm - E7`), `72 BPM`, fingerpicking pattern (`p-i-m-a`), showcasing the Beginner Simplify toggle (3-finger `F` + retention fingers).
   - **Demo 3 — Waltz Triplet Arpeggio (3/4)**: Sounding Key `E Minor`, `Capo 0` (`Em - Am - B7 - Em`), `84 BPM`, 9-step triplet arpeggio (`p-a-m-i` feel).
2. **Existing `its-mytabs` `.gp` / `.gpx` / `.musicxml` Files**:
   - Continue to render and play natively via `alphaTab`.
   - Additionally, extract bar/tempo/time-signature/chord metadata from `alphaTab`'s loaded `Score` object so native `.gp` songs also unlock the **Functional Chart** panel (and if a `.gp` file lacks chord annotations, allow quick chord tagging per bar or fallback display of bar structure/harmony hints).
3. **Text / ChordPro Import**:
   - Drag-and-drop or paste `.cho`, `.chordpro`, `.txt` (chords-over-lyrics), or `.song.json`.
   - Auto-detect Key, Capo, BPM, Time Signature, and Sections; preview before saving to library.
4. **Online Search & URL Fetch**:
   - Paste any clean text/HTML tab URL OR search via enabled `SourceAdapter`s.
   - Rank candidates by metadata completeness score (Key / Capo / Chords / Sections present).
   - Preview compiled Functional Chart + generated Six-String Tab before clicking "Save to MyTabs Library".

---

## 2.2 Dual-View Workspace (功能谱 + 六线谱双向联动)
Inside the `its-mytabs` song player page, add a clean view switcher:
- **Split View (Default for chord/SongIR songs; optional toggle for `.gp` songs)**: Functional Chart + Six-String Tab visible together (Top/Bottom or Left/Right toggle).
- **Functional Only**: Clean chord/degree chart for singing & strumming.
- **Tab Only**: Classic full-width `its-mytabs` alphaTab view.
- **Rhythm Lab (独立节奏实验室)**: Accessible from the main nav bar without opening any song, for testing and hearing any strumming/arpeggio pattern on demand.

**Functional Chart Controls**:
- **Notation Toggle**: `NNS (1, 2-, 4, 5, 6-)` | `Roman (I, ii, IV, V, vi)` | `Chord Name (Em, C, G, D)`.
- **Capo Control (`0..12`)**: Changes displayed chord shapes and compiled tablature frets while keeping **sounding pitch** and **functional degrees** 100% invariant.
- **Target Key Transpose**: Shifts sounding pitch and chord shapes together while keeping **functional degrees** 100% invariant.
- **Beginner Simplify Toggle**: Swaps difficult full-barre chords (`F`, `Fm`, `Bm`, `B`, `F#m`, `Bb`) for beginner-friendly voicings and displays **Retention Finger (保留指)** indicators on chord transitions.
- **Bidirectional Bar Sync**:
  - Clicking any bar in the Functional Chart highlights and seeks the `alphaTab` view (and audio player) to that bar.
  - During playback, active bar and beat highlight simultaneously across Functional Chart, Rhythm Step Grid, and `alphaTab`.

---

## 2.3 Rhythm Coach & 带弹教学 (Signature Feature)

### A. Visual Step Rhythm Grid (步进节奏格子)
Break every bar into concrete, clickable beat subdivisions so beginners immediately see where every strum or pluck lands relative to the beat:
- `4/4` eighth-note = 8 steps (`1 & 2 & 3 & 4 &`)
- `4/4` sixteenth-note = 16 steps (`1 e & a 2 e & a ...`)
- `3/4` eighth-note = 6 steps (`1 & 2 & 3 &`)
- `3/4` triplet = 9 steps (`1 trip let 2 trip let 3 trip let`)

Interactive features:
- **Click-to-Edit**: Clicking a step cycles actions:
  - Strum mode: `↓` (Down Heavy) -> `↓` (Down Light) -> `↑` (Up) -> `×` (Percussive Mute/Chuck) -> `—` (Sustain/Tie) -> `○` (Rest).
  - Arpeggio mode: Select string (`Bass`, `6..1`) and right-hand finger label (`p / i / m / a`).
- **Live Compilation**: Editing a step immediately updates both the synthesized带弹 audio and (for SongIR songs) the compiled `alphaTex` six-string tab.
- **8+ Built-in Pattern Presets**:
  1. Whole-note Anchor (`↓ — — — — — — —`)
  2. Basic 4/4 Down-Strum (`↓ — ↓ — ↓ — ↓ —`)
  3. Classic Folk-Pop Syncopation (`↓ — ↓ ↑ — ↑ ↓ ↑`)
  4. Driving 8th-Note Strum (`↓ ↑ ↓ ↑ ↓ ↑ ↓ ↑`)
  5. Percussive Chuck Pop (`↓ — × ↑ — ↑ × ↑`)
  6. 4/4 Classic Arpeggio 53231323 (`p-i-m-i-a-i-m-i`)
  7. 3/4 Waltz Strum (`Bass — ↓ — ↓ —`)
  8. 3/4 Triplet Arpeggio (`p-a-m-i` 9-step classical feel)

### B. Multi-Stem Audio Mixer (分层混音)
- **Stem 1 — Metronome / Subdivision Click**: Toggle between `Beat Only (1-2-3-4)` and `Subdivision (1-&-2-& / triplets)` using crisp woodblock/hi-hat timbres + independent volume & mute.
- **Stem 2 — Guitar Coach Track**: Realistic plucked/strummed acoustic guitar with directional strum spread (`15–35ms`), clear downstroke (heavy/warm) vs upstroke (light/bright) velocity & EQ contrast, and short bandpass noise for percussive mute (`×`) + independent volume & mute.
- **Stem 3 — Beat 1 Accent / Visual Count Pulse**: Clear visual downbeat flash and distinct pitched click on Beat 1.

### C. 4 Deliberate Practice Modes (带弹训练模式)
1. **Count-in + A-B Bar Loop**: Mandatory 1-bar (or 2-bar) audio+visual count-in before bar `A`; select any start bar `A` and end bar `B` to loop cleanly.
2. **Speed Trainer (阶梯自动提速)**: Configure `startBpm`, `targetBpm`, `stepBpm` (e.g., `+4 BPM`), and `loopsPerStep` (e.g., every 2 loops). Automatically steps BPM up at the loop wrap boundary with an unobtrusive status badge.
3. **Mute-Drop / Gap Practice (留白抽考)**: Configure `playBars` (e.g., 1 or 2) and `muteBars` (e.g., 1 or 2). On muted bars, the Guitar track automatically drops to silence while the Metronome keeps ticking and the UI shows a "Your Turn! / 盲弹抽考" badge — then guitar returns on the next cycle so the learner hears immediately if they rushed or dragged.
4. **Next-Chord Look-ahead Preview (换和弦提前亮灯)**: On the final beat of the current bar, highlight the upcoming bar's chord name, compact SVG fretboard diagram, and green dots on **retention fingers (保留指)** that do not need to lift during the switch.
