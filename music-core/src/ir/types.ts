export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11; // 0=C .. 11=B

export type NoteName =
    | "C"
    | "C#"
    | "Db"
    | "D"
    | "D#"
    | "Eb"
    | "E"
    | "F"
    | "F#"
    | "Gb"
    | "G"
    | "G#"
    | "Ab"
    | "A"
    | "A#"
    | "Bb"
    | "B";

export type KeyMode = "major" | "minor";

export interface TimeSignature {
    numerator: number;
    denominator: number;
}

export interface SongMeta {
    id: string;
    title: string;
    artist: string;
    originalKey: { root: NoteName; mode: KeyMode };
    capo: number;
    bpm: number;
    timeSignature: TimeSignature;
    tuning: [number, number, number, number, number, number];
    source?: {
        adapter: string;
        url?: string;
        fetchedAt?: string;
        nativeTabId?: string;
    };
}

export interface ChordToken {
    raw: string;
    root: NoteName;
    quality: string;
    bass?: NoteName;
    beatOffset: number;
    durationBeats?: number;
}

export interface TabNoteEvent {
    string: 1 | 2 | 3 | 4 | 5 | 6;
    fret: number | "x";
    beatOffset: number;
    durationBeats: number;
    technique?: "normal" | "hammer" | "pull" | "slide" | "harmonic";
}

export interface LyricFragment {
    beatOffset: number;
    text: string;
}

export interface BarIR {
    index: number;
    timeSignature?: TimeSignature;
    chords: ChordToken[];
    lyrics: LyricFragment[];
    tabNotes?: TabNoteEvent[];
    rhythmPatternId?: string;
}

export interface SectionIR {
    id: string;
    name: string;
    bars: BarIR[];
}

export type RhythmAction =
    | {
        kind: "strum";
        direction: "down" | "up";
        accent: "heavy" | "normal" | "light";
        strings?: "all" | "bass" | "treble";
    }
    | { kind: "mute"; direction: "down" | "up" }
    | { kind: "pluck"; strings: Array<1 | 2 | 3 | 4 | 5 | 6 | "bass">; finger?: "p" | "i" | "m" | "a" }
    | { kind: "sustain" }
    | { kind: "rest" };

export interface RhythmPattern {
    id: string;
    name: string;
    category: "strum" | "arpeggio";
    timeSignature: TimeSignature;
    subdivisionPerBeat: 2 | 3 | 4;
    steps: RhythmAction[];
}

export interface SongIR {
    version: "1.0";
    meta: SongMeta;
    defaultPatternId: string;
    customPatterns?: RhythmPattern[];
    sections: SectionIR[];
}
