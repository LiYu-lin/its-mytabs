import type { NoteName, PitchClass } from "../ir/types.ts";

const SHARP_NAMES: NoteName[] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES: NoteName[] = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export const STANDARD_TUNING: [number, number, number, number, number, number] = [40, 45, 50, 55, 59, 64];

const NOTE_TO_PC: Record<string, number> = {
    C: 0, "B#": 0,
    "C#": 1, Db: 1,
    D: 2,
    "D#": 3, Eb: 3,
    E: 4, Fb: 4,
    F: 5, "E#": 5,
    "F#": 6, Gb: 6,
    G: 7,
    "G#": 8, Ab: 8,
    A: 9,
    "A#": 10, Bb: 10,
    B: 11, Cb: 11,
};

export function noteToPitchClass(note: string): PitchClass {
    const cleaned = note.trim().replace("♯", "#").replace("♭", "b");
    const pc = NOTE_TO_PC[cleaned];
    if (pc === undefined) {
        throw new Error(`Unknown note name: ${note}`);
    }
    return pc as PitchClass;
}

export function pitchClassToNote(pc: number, preferFlats = false): NoteName {
    const normalized = ((Math.round(pc) % 12) + 12) % 12;
    return (preferFlats ? FLAT_NAMES : SHARP_NAMES)[normalized];
}

export function pitchClassToSharpNote(pc: number): NoteName {
    return pitchClassToNote(pc, false);
}

export function pitchClassToFlatNote(pc: number): NoteName {
    return pitchClassToNote(pc, true);
}

export function transposeNote(note: NoteName, semitones: number, preferFlats = false): NoteName {
    return pitchClassToNote(noteToPitchClass(note) + semitones, preferFlats);
}

export function intervalSemitones(from: NoteName, to: NoteName): number {
    return (noteToPitchClass(to) - noteToPitchClass(from) + 12) % 12;
}

export function midiToFrequency(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
}

export const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;
export const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;

export function isDiatonic(pc: number, keyRootPc: number, mode: "major" | "minor"): boolean {
    const intervals = mode === "major" ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
    const degree = ((Math.round(pc - keyRootPc) % 12) + 12) % 12;
    return (intervals as readonly number[]).includes(degree);
}

export type KeySignaturePreference = "sharps" | "flats" | "auto";

const FLAT_MAJOR_PCS = new Set([1, 3, 5, 6, 8, 10]); // Db, Eb, F, Gb, Ab, Bb

export function preferFlatsForKey(root: NoteName, mode: "major" | "minor"): boolean {
    if (root.includes("b")) {
        return true;
    }
    if (root.includes("#")) {
        return false;
    }
    const pc = noteToPitchClass(root);
    const majorRootPc = mode === "major" ? pc : (pc + 3) % 12;
    return FLAT_MAJOR_PCS.has(majorRootPc);
}
