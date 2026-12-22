import type { ChordToken, NoteName, PitchClass } from "../ir/types.ts";
import { noteToPitchClass, pitchClassToNote, preferFlatsForKey, transposeNote } from "./notes.ts";

export interface ParsedChord {
    raw: string;
    root: NoteName;
    quality: string;
    bass?: NoteName;
}

const ROOT_PATTERN = /^([A-G][#b]?)/;
const BASS_PATTERN = /\/\s*([A-G][#b]?)\s*$/;

const SUPPORTED_QUALITIES = new Set([
    "",
    "m",
    "7",
    "maj7",
    "m7",
    "maj",
    "mmaj7",
    "dim",
    "dim7",
    "aug",
    "sus2",
    "sus4",
    "add9",
    "5",
    "6",
    "m6",
    "9",
    "m9",
    "maj9",
    "11",
    "13",
]);

export function normalizeQuality(quality: string): string {
    const q = quality.trim();
    if (q === "M" || q === "maj") {
        return "";
    }
    if (q === "min" || q === "mi") {
        return "m";
    }
    if (q === "M7" || q === "Maj7" || q === "Δ7") {
        return "maj7";
    }
    if (q === "m7b5" || q === "ø" || q === "ø7") {
        return "m7b5";
    }
    return q;
}

export function parseChord(rawInput: string): ParsedChord | null {
    const raw = rawInput.trim();
    if (!raw) {
        return null;
    }

    const bassMatch = raw.match(BASS_PATTERN);
    const bass = bassMatch ? (bassMatch[1] as NoteName) : undefined;
    const main = bassMatch ? raw.slice(0, bassMatch.index).trim() : raw;

    const rootMatch = main.match(ROOT_PATTERN);
    if (!rootMatch) {
        return null;
    }

    const root = rootMatch[1] as NoteName;
    const quality = normalizeQuality(main.slice(rootMatch[1].length));
    return { raw, root, quality, ...(bass ? { bass } : {}) };
}

export function chordToToken(parsed: ParsedChord, beatOffset = 0, durationBeats?: number): ChordToken {
    return {
        raw: parsed.raw,
        root: parsed.root,
        quality: parsed.quality,
        ...(parsed.bass ? { bass: parsed.bass } : {}),
        beatOffset,
        ...(durationBeats !== undefined ? { durationBeats } : {}),
    };
}

export function formatChord(root: NoteName, quality: string, bass?: NoteName): string {
    return `${root}${quality}${bass ? `/${bass}` : ""}`;
}

export function transposeChord(chord: ChordToken, semitones: number, preferFlats = false): ChordToken {
    const newRoot = transposeNote(chord.root, semitones, preferFlats);
    const newBass = chord.bass ? transposeNote(chord.bass, semitones, preferFlats) : undefined;
    return {
        ...chord,
        raw: formatChord(newRoot, chord.quality, newBass),
        root: newRoot,
        ...(newBass ? { bass: newBass } : {}),
    };
}

export function transposeChordInPlace(chord: ChordToken, semitones: number, preferFlats = false): ChordToken {
    return transposeChord(chord, semitones, preferFlats);
}

export function shiftChordByKey(chord: ChordToken, keyRoot: NoteName, keyMode: "major" | "minor", semitones: number): ChordToken {
    return transposeChord(chord, semitones, preferFlatsForKey(keyRoot, keyMode));
}

export function chordRootPitchClass(chord: ChordToken): PitchClass {
    return noteToPitchClass(chord.root);
}

export function chordBassPitchClass(chord: ChordToken): PitchClass {
    return noteToPitchClass(chord.bass ?? chord.root);
}

export function chordNotes(chord: ChordToken): NoteName[] {
    const root = noteToPitchClass(chord.root);
    const quality = normalizeQuality(chord.quality);
    const intervals: number[] = [0];
    if (quality.startsWith("m") && !quality.startsWith("maj")) {
        intervals.push(3, 7);
    } else if (quality.startsWith("dim")) {
        intervals.push(3, 6);
    } else if (quality.startsWith("aug")) {
        intervals.push(4, 8);
    } else if (quality.startsWith("sus2")) {
        intervals.push(2, 7);
    } else if (quality.startsWith("sus4")) {
        intervals.push(5, 7);
    } else if (quality === "5") {
        intervals.push(7);
    } else {
        intervals.push(4, 7);
    }
    if (quality.includes("7")) {
        intervals.push(quality.startsWith("maj") ? 11 : 10);
    }
    if (quality.includes("add9")) {
        intervals.push(14);
    } else if (quality.includes("9")) {
        intervals.push(14);
    }
    const unique = Array.from(new Set(intervals.map((i) => (root + i) % 12)));
    return unique.map((pc) => pitchClassToNote(pc));
}

export function isChordQualityKnown(quality: string): boolean {
    return SUPPORTED_QUALITIES.has(normalizeQuality(quality));
}

export function canonicalChordName(chord: ChordToken): string {
    return `${chord.root}${chord.quality}${chord.bass ? `/${chord.bass}` : ""}`;
}
