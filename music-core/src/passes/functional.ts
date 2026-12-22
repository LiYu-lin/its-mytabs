import type { BarIR, ChordToken, KeyMode, LyricFragment, NoteName, SongIR, TimeSignature } from "../ir/types.ts";
import { noteToPitchClass, pitchClassToNote, preferFlatsForKey } from "../music/notes.ts";
import { normalizeQuality } from "../music/chords.ts";
import { getWrittenKey } from "./capo.ts";

export type NotationMode = "nns" | "roman" | "chord";

export interface FunctionalDegreeOptions {
    key: { root: NoteName; mode: KeyMode };
    notation?: "nns" | "roman";
}

export interface FunctionalChord {
    chord: ChordToken;
    nns: string;
    roman: string;
    display: string;
}

export interface FunctionalBar {
    index: number;
    timeSignature: TimeSignature;
    chords: FunctionalChord[];
    lyrics: LyricFragment[];
}

export interface FunctionalSection {
    id: string;
    name: string;
    bars: FunctionalBar[];
}

export interface FunctionalChart {
    key: { root: NoteName; mode: KeyMode };
    writtenKey: { root: NoteName; mode: KeyMode };
    notation: NotationMode;
    sections: FunctionalSection[];
}

const NNS_DEGREES = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"];
const ROMAN_DEGREES = ["I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"];

const MAJOR_SCALE = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE = new Set([0, 2, 3, 5, 7, 8, 10]);

const MAJOR_DIATONIC_TRIADS: Record<number, QualityInfo["kind"]> = {
    0: "major",
    2: "minor",
    4: "minor",
    5: "major",
    7: "major",
    9: "minor",
    11: "dim",
};
const MINOR_DIATONIC_TRIADS: Record<number, QualityInfo["kind"]> = {
    0: "minor",
    2: "dim",
    3: "major",
    5: "minor",
    7: "minor",
    8: "major",
    10: "major",
};

interface QualityInfo {
    kind: "major" | "minor" | "dim" | "aug";
    nnsSuffix: string;
    romanSuffix: string;
}

function classifyQuality(quality: string): QualityInfo {
    const q = normalizeQuality(quality);
    if (q.startsWith("m") && !q.startsWith("maj")) {
        return { kind: "minor", nnsSuffix: `-${q.slice(1)}`, romanSuffix: q.slice(1) };
    }
    if (q.startsWith("dim")) {
        return { kind: "dim", nnsSuffix: `°${q.slice(3)}`, romanSuffix: `°${q.slice(3)}` };
    }
    if (q.startsWith("aug")) {
        return { kind: "aug", nnsSuffix: `+${q.slice(3)}`, romanSuffix: `+${q.slice(3)}` };
    }
    return { kind: "major", nnsSuffix: q, romanSuffix: q };
}

function intervalFromKey(root: NoteName, keyRoot: NoteName): number {
    return (noteToPitchClass(root) - noteToPitchClass(keyRoot) + 12) % 12;
}

function formatDegreeToken(chord: ChordToken, key: FunctionalDegreeOptions["key"], notation: "nns" | "roman"): string {
    const semitones = intervalFromKey(chord.root, key.root);
    const info = classifyQuality(chord.quality);
    const degree = notation === "nns" ? NNS_DEGREES[semitones] : ROMAN_DEGREES[semitones];

    let main: string;
    if (notation === "nns") {
        main = `${degree}${info.nnsSuffix}`;
    } else {
        let numeral = degree;
        if (info.kind === "minor" || info.kind === "dim") {
            numeral = numeral.toLowerCase();
        }
        main = `${numeral}${info.romanSuffix}`;
    }

    if (chord.bass && noteToPitchClass(chord.bass) !== noteToPitchClass(chord.root)) {
        const bassInterval = intervalFromKey(chord.bass, key.root);
        // Bass notes are always expressed as scale-degree numbers (e.g. I/3, I/5).
        main = `${main}/${NNS_DEGREES[bassInterval]}`;
    }
    return main;
}

export function toNNS(chord: ChordToken, key: FunctionalDegreeOptions["key"]): string {
    return formatDegreeToken(chord, key, "nns");
}

export function toRoman(chord: ChordToken, key: FunctionalDegreeOptions["key"]): string {
    return formatDegreeToken(chord, key, "roman");
}

export function functionalDegree(chord: ChordToken, key: FunctionalDegreeOptions["key"], notation: "nns" | "roman"): string {
    return formatDegreeToken(chord, key, notation);
}

function chordDisplayName(chord: ChordToken): string {
    return `${chord.root}${chord.quality}${chord.bass ? `/${chord.bass}` : ""}`;
}

function isMajorQuality(quality: string): boolean {
    return classifyQuality(quality).kind === "major";
}

export interface DetectedKey {
    root: NoteName;
    mode: KeyMode;
    score: number;
}

/**
 * Score all 24 keys (12 major + 12 natural minor) by diatonic root matches,
 * diatonic triad-quality compatibility, tonic prominence on the first/last
 * chords, presence of the tonic triad and the dominant (including the harmonic
 * major V in minor keys).
 */
export function detectKey(chords: ChordToken[]): DetectedKey {
    if (chords.length === 0) {
        return { root: "C", mode: "major", score: 0 };
    }

    const rootPcs = chords.map((c) => noteToPitchClass(c.root));
    const firstPc = rootPcs[0];
    const lastPc = rootPcs[rootPcs.length - 1];

    let best: DetectedKey | null = null;
    let bestFirstTonic = false;
    let bestLastTonic = false;

    for (let rootPc = 0; rootPc < 12; rootPc++) {
        for (const mode of ["major", "minor"] as const) {
            const scale = mode === "major" ? MAJOR_SCALE : MINOR_SCALE;
            const triads = mode === "major" ? MAJOR_DIATONIC_TRIADS : MINOR_DIATONIC_TRIADS;
            let score = 0;
            for (const chord of chords) {
                const pc = noteToPitchClass(chord.root);
                const degree = ((pc - rootPc) % 12 + 12) % 12;
                if (!scale.has(degree)) {
                    continue;
                }
                score += 1;
                const expected = triads[degree];
                const actual = classifyQuality(chord.quality).kind;
                if (expected && actual === expected) {
                    score += 0.5;
                } else if (mode === "minor" && degree === 7 && (actual === "major" || actual === "aug")) {
                    // Harmonic-minor V (e.g. E7 in A minor).
                    score += 0.5;
                }
            }
            if (firstPc === rootPc) {
                score += 1;
            }
            if (lastPc === rootPc) {
                score += 1;
            }
            const hasTonicTriad = chords.some((c) => {
                if (noteToPitchClass(c.root) !== rootPc) {
                    return false;
                }
                const info = classifyQuality(c.quality);
                return mode === "major" ? info.kind === "major" : info.kind === "minor";
            });
            if (hasTonicTriad) {
                score += 1;
            }
            const hasDominant = chords.some((c) => {
                const pc = noteToPitchClass(c.root);
                const degree = ((pc - rootPc) % 12 + 12) % 12;
                if (degree !== 7) {
                    return false;
                }
                const kind = classifyQuality(c.quality).kind;
                return mode === "major" ? kind === "major" : kind === "major" || kind === "aug";
            });
            if (hasDominant) {
                score += 1.5;
            }

            const flatPref = preferFlatsForKey(pitchClassToNote(rootPc, true), mode);
            const candidate: DetectedKey = { root: pitchClassToNote(rootPc, flatPref), mode, score };

            const firstTonic = firstPc === rootPc;
            const lastTonic = lastPc === rootPc;
            if (
                !best ||
                candidate.score > best.score ||
                (candidate.score === best.score &&
                    ((firstTonic && !bestFirstTonic) ||
                        (firstTonic === bestFirstTonic && lastTonic && !bestLastTonic) ||
                        (firstTonic === bestFirstTonic && lastTonic === bestLastTonic && mode === "major" && best.mode === "minor")))
            ) {
                best = candidate;
                bestFirstTonic = firstTonic;
                bestLastTonic = lastTonic;
            }
        }
    }

    return best ?? { root: "C", mode: "major", score: 0 };
}

export function detectKeyFromSong(song: SongIR): DetectedKey {
    const chords = song.sections.flatMap((s) => s.bars.flatMap((b) => b.chords));
    return detectKey(chords);
}

function formatChord(chord: ChordToken, writtenKey: { root: NoteName; mode: KeyMode }, notation: NotationMode): FunctionalChord {
    const nns = toNNS(chord, writtenKey);
    const roman = toRoman(chord, writtenKey);
    const display = notation === "nns" ? nns : notation === "roman" ? roman : chordDisplayName(chord);
    return { chord, nns, roman, display };
}

export class FunctionalDegreePass {
    static process(song: SongIR, notation: NotationMode = "nns"): FunctionalChart {
        const writtenKey = getWrittenKey(song);
        const normalizedKey = {
            root: writtenKey.root,
            mode: writtenKey.mode,
        };
        const sections: FunctionalSection[] = song.sections.map((section) => ({
            id: section.id,
            name: section.name,
            bars: section.bars.map((bar) => ({
                index: bar.index,
                timeSignature: bar.timeSignature ?? song.meta.timeSignature,
                chords: bar.chords.map((chord) => formatChord(chord, normalizedKey, notation)),
                lyrics: bar.lyrics.map((l) => ({ ...l })),
            })),
        }));
        return {
            key: song.meta.originalKey,
            writtenKey: normalizedKey,
            notation,
            sections,
        };
    }

    static degree(chord: ChordToken, key: { root: NoteName; mode: KeyMode }, notation: "nns" | "roman"): string {
        return functionalDegree(chord, key, notation);
    }
}

export function annotateBarDegrees(bar: BarIR, key: { root: NoteName; mode: KeyMode }, notation: "nns" | "roman"): string[] {
    return bar.chords.map((chord) => functionalDegree(chord, key, notation));
}

export { classifyQuality };
