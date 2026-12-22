# Song IR & Compilation Pipeline Specification

All modules specified here live inside the pure TypeScript `music-core` module (ZERO DOM/Browser dependencies).

## 1. Canonical Data Model (`music-core/src/ir/types.ts`)

```ts
export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11; // 0=C .. 11=B
export type NoteName =
  | 'C' | 'C#' | 'Db' | 'D' | 'D#' | 'Eb' | 'E' | 'F'
  | 'F#' | 'Gb' | 'G' | 'G#' | 'Ab' | 'A' | 'A#' | 'Bb' | 'B';
export type KeyMode = 'major' | 'minor';

export interface TimeSignature {
  numerator: number;   // e.g., 4, 3, 6
  denominator: number; // e.g., 4, 8
}

export interface SongMeta {
  id: string;
  title: string;
  artist: string;
  originalKey: { root: NoteName; mode: KeyMode }; // Sounding key
  capo: number;                                   // 0..12
  bpm: number;                                    // 30..240
  timeSignature: TimeSignature;
  tuning: [number, number, number, number, number, number]; // MIDI low->high, standard=[40,45,50,55,59,64]
  source?: {
    adapter: string;
    url?: string;
    fetchedAt?: string;
    nativeTabId?: string; // Links to an existing its-mytabs .gp tab if derived from one
  };
}

export interface ChordToken {
  raw: string;            // e.g., "Em7", "G/B", "Cadd9"
  root: NoteName;
  quality: string;        // "", "m", "7", "maj7", "m7", "sus2", "sus4", "add9", "dim", "aug", "5"
  bass?: NoteName;        // Optional slash bass
  beatOffset: number;     // 0-indexed beat within bar (e.g., 0, 2, 1.5)
  durationBeats?: number; // Computed automatically if omitted
}

export interface TabNoteEvent {
  string: 1 | 2 | 3 | 4 | 5 | 6; // 1 = high E, 6 = low E
  fret: number | 'x';            // 'x' = dead/muted note
  beatOffset: number;
  durationBeats: number;
  technique?: 'normal' | 'hammer' | 'pull' | 'slide' | 'harmonic';
}

export interface LyricFragment {
  beatOffset: number;
  text: string;
}

export interface BarIR {
  index: number;                 // 0-indexed global bar number
  timeSignature?: TimeSignature; // Optional per-bar override
  chords: ChordToken[];
  lyrics: LyricFragment[];
  tabNotes?: TabNoteEvent[];     // Optional explicit notes; otherwise synthesized by AccompanimentLowerPass
  rhythmPatternId?: string;      // Optional per-bar pattern override
}

export interface SectionIR {
  id: string;
  name: string; // "Intro", "Verse 1", "Chorus", "Bridge", "Outro"
  bars: BarIR[];
}

export type RhythmAction =
  | { kind: 'strum'; direction: 'down' | 'up'; accent: 'heavy' | 'normal' | 'light'; strings?: 'all' | 'bass' | 'treble' }
  | { kind: 'mute'; direction: 'down' | 'up' }
  | { kind: 'pluck'; strings: Array<1 | 2 | 3 | 4 | 5 | 6 | 'bass'>; finger?: 'p' | 'i' | 'm' | 'a' }
  | { kind: 'sustain' }
  | { kind: 'rest' };

export interface RhythmPattern {
  id: string;
  name: string;
  category: 'strum' | 'arpeggio';
  timeSignature: TimeSignature;
  subdivisionPerBeat: 2 | 3 | 4; // 2=8th, 3=triplet, 4=16th
  steps: RhythmAction[];         // Length MUST equal timeSignature.numerator * subdivisionPerBeat
}

export interface SongIR {
  version: '1.0';
  meta: SongMeta;
  defaultPatternId: string;
  customPatterns?: RhythmPattern[];
  sections: SectionIR[];
}
```

---

## 2. Input Frontends (`music-core/src/parsers/`)

1. **`chordpro.ts`**: Parse ChordPro format (`{title: ...}`, `{key: ...}`, `{capo: ...}`, `{tempo: ...}`, `[Em]lyrics`) via `chordsheetjs` or deterministic parser -> `SongIR`.
2. **`textTab.ts`**: Parse classic two-line chords-over-lyrics sheets (handling full-width CJK characters and variable spacing), stripping metadata headers (`Key:`, `Capo:`, `原调:`, `选调:`, `变调夹:`), mapping chord column positions to beat offsets inside bars.
3. **`autoDetect.ts`**: Detect input format (`songir-json` | `chordpro` | `chords-over-lyrics`) and return `{ song: SongIR, warnings: string[], completenessScore: number }`.
4. **`fromAlphaTabScore.ts`** *(Bridge for existing `its-mytabs` `.gp*` files)*:
   - Accept a plain structural DTO extracted from `alphaTab`'s `Score` object (so `music-core` stays decoupled from browser globals).
   - Extract `title`, `artist`, `tempo`, `capo`, `tuning`, bar count, per-bar time signatures, section markers, and beat chord annotations (`beat.chord?.name`) into a valid `SongIR`.
   - If a `.gp` file has no chord annotations, still emit all bars and section markers cleanly so the Functional Chart renders bar cards synced to playback and lets the user annotate or inspect bar structure.

---

## 3. Middle-end Compiler Passes (`music-core/src/passes/`)

### Pass 1: Key Detection & Functional Degree Pass (`functional.ts`)
- Given `ChordToken` (written shape) and the **written key** `(soundingKey - capo)`:
  - Compute chromatic interval `semitones = (chordRootPC - writtenKeyRootPC + 12) % 12`.
  - **Major reference scale**: `0->1, 2->2, 4->3, 5->4, 7->5, 9->6, 11->7`; accidentals: `1->b2, 3->b3, 6->#4, 8->b6, 10->b7`.
  - **NNS formatting**:
    - Major triad -> `1`, `4`, `5`
    - Minor triad -> append `-` (`2-`, `3-`, `6-`, e.g., `Em` in G Major -> `6-`)
    - Diminished -> append `°` (`7°`)
    - Preserve extensions (`Em7` in G -> `6-7`) and slash bass intervals (`G/B` in G -> `1/3`).
  - **Roman Numeral formatting**:
    - Uppercase for major/dom/aug (`I`, `IV`, `V7`), lowercase for minor/dim (`ii`, `vi`, `vii°`).
  - **`detectKey(chords)`**: Score all 24 keys (12 major + 12 minor) by diatonic match count + tonic bonus on first/last chords.

### Pass 2: Transposition & Capo Invariance Pass (`capo.ts`)
- Enforce the fundamental pitch invariant:
  - `soundingPitchClass === (writtenShapePitchClass + capo) % 12`
- **`withCapo(song, newCapo)`**:
  - Keep `meta.originalKey` (sounding pitch) FIXED.
  - Shift every chord's written root (and slash bass) by `(oldCapo - newCapo)` semitones.
  - Result: **Functional degrees (`NNS` / `Roman`) MUST remain 100% unchanged.**
- **`transposeKey(song, semitones)`**:
  - Shift `meta.originalKey` AND every written chord by `semitones` (keeping `capo` unchanged).
  - Result: **Functional degrees (`NNS` / `Roman`) MUST remain 100% unchanged.**

### Pass 3: Voicing Dictionary & Beginner Simplify Pass (`voicing.ts`)
- Chord voicing shape:
  ```ts
  export interface ChordVoicing {
    name: string;
    frets: [number, number, number, number, number, number]; // [s6..s1], -1=muted, 0=open
    fingers: [number, number, number, number, number, number]; // 0=open/muted, 1..4=index..pinky
    baseFret: number;
    bassString: 4 | 5 | 6;
    isBarre: boolean;
  }
  ```
- Cover all common major, minor, 7, maj7, m7, sus2, sus4, add9 shapes plus explicit **`beginner`** ergonomic alternatives for `F` (`[-1,-1,3,2,1,0]` or `[-1,-1,3,2,1,1]`), `Fm`, `Bm`, `B`, `F#m`, `C#m`, `Bb`.
- **`findRetentionFingers(voicingA, voicingB)`**:
  - Return `{ string, fret, fingerA, fingerB }[]` for every string where `voicingA.frets[i] === voicingB.frets[i] && voicingA.frets[i] > 0`.

### Pass 4: Accompaniment Lowering Pass (`lowerToTab.ts`)
- Lower any `BarIR` (with `chords` + resolved `RhythmPattern`) into `TabNoteEvent[]`:
  - Step duration = `1 / pattern.subdivisionPerBeat` beats.
  - Resolve active chord at `beatOffset = stepIndex * stepDuration`.
  - Lookup voicing (respecting `beginnerSimplify` flag).
  - `strum`: emit `TabNoteEvent` on all unmuted strings (or `bass`/`treble` subset).
  - `pluck`: map `'bass'` -> `voicing.bassString`, or explicit string `1..6` -> its voicing fret (skip muted strings gracefully).
  - `mute`: emit dead notes (`fret: 'x'`).
  - `sustain`: extend `durationBeats` of the immediately preceding note(s) in the same bar instead of emitting new attacks.
  - `rest`: emit nothing (silence gap).

### Pass 5: `alphaTex` Backend (`emitAlphaTex.ts`)
- Emit valid `alphaTex` consumed by `its-mytabs`'s `@coderline/alphatab` instance:
  - Include `	itle`, `rtist`, `	empo`, `\capo`, `	uning`, time signature `	s`, chord annotations `{ch "Em"}`, notes/chords, rests, muted notes (`x`), dotted durations, and triplet markers (`{tu 3}` where applicable).
  - **CRITICAL**: Inspect `@coderline/alphatab`'s `AlphaTexImporter` in `node_modules` and write unit tests that actually parse the emitted string through `AlphaTexImporter` for every demo song and rhythm pattern (including 4/4 syncopated sustain and 3/4 triplets).

### Pass 6: Playback Timeline Compiler (`compilePlayback.ts`)
- Pure function `compilePlayback(song, options) -> PlaybackTimeline`:
  - Keep all timestamps in **beats** (converted to seconds via `60 / currentBpm` at scheduling time so Speed Trainer changes BPM seamlessly without recompiling).
  - Output sorted `clickEvents` (`accent` | `beat` | `subdivision`) and `guitarEvents` (`type`, `direction`, `midiNotes`, `strumSpreadSec`, `velocity`, `durationBeats`).
  - Compute each note's sounding MIDI pitch as `meta.tuning[6 - string] + fret + meta.capo`.
