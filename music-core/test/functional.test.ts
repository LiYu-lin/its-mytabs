import { describe, expect, it } from "vitest";
import type { ChordToken } from "../src/ir/types.ts";
import { parseChord } from "../src/music/chords.ts";
import { detectKey, FunctionalDegreePass, toNNS, toRoman } from "../src/passes/functional.ts";

function chord(raw: string): ChordToken {
    const parsed = parseChord(raw);
    if (!parsed) throw new Error(`bad chord ${raw}`);
    return { ...parsed, beatOffset: 0 };
}

const G_MAJOR = { root: "G" as const, mode: "major" as const };
const C_MAJOR = { root: "C" as const, mode: "major" as const };

describe("FunctionalDegreePass — NNS & Roman", () => {
    it("Em, C, G, D in G Major -> NNS 6-, 4, 1, 5 and Roman vi, IV, I, V", () => {
        const chords = [chord("Em"), chord("C"), chord("G"), chord("D")];
        expect(chords.map((c) => toNNS(c, G_MAJOR))).toEqual(["6-", "4", "1", "5"]);
        expect(chords.map((c) => toRoman(c, G_MAJOR))).toEqual(["vi", "IV", "I", "V"]);
    });

    it("formats slash chords and seventh chords", () => {
        expect(toNNS(chord("G/B"), G_MAJOR)).toBe("1/3");
        expect(toRoman(chord("G/B"), G_MAJOR)).toBe("I/3");
        expect(toNNS(chord("Am7"), C_MAJOR)).toBe("6-7");
        expect(toRoman(chord("Am7"), C_MAJOR)).toBe("vi7");
    });

    it("handles diminished, augmented, sus and extensions", () => {
        expect(toNNS(chord("Bdim"), C_MAJOR)).toBe("7°");
        expect(toRoman(chord("Bdim"), C_MAJOR)).toBe("vii°");
        expect(toNNS(chord("Cmaj7"), C_MAJOR)).toBe("1maj7");
        expect(toRoman(chord("Cmaj7"), C_MAJOR)).toBe("Imaj7");
        expect(toNNS(chord("Gsus4"), G_MAJOR)).toBe("1sus4");
        expect(toNNS(chord("Gadd9"), G_MAJOR)).toBe("1add9");
        expect(toNNS(chord("Caug"), C_MAJOR)).toBe("1+");
        expect(toRoman(chord("Caug"), C_MAJOR)).toBe("I+");
    });

    it("formats chromatic degrees with accidentals", () => {
        // In C major: F# root is #4, Bb root is b7.
        expect(toNNS(chord("F#"), C_MAJOR)).toBe("#4");
        expect(toRoman(chord("F#"), C_MAJOR)).toBe("#IV");
        expect(toNNS(chord("Bb"), C_MAJOR)).toBe("b7");
        expect(toRoman(chord("Bb"), C_MAJOR)).toBe("bVII");
        expect(toNNS(chord("Ebm"), C_MAJOR)).toBe("b3-");
        expect(toRoman(chord("Ebm"), C_MAJOR)).toBe("biii");
    });

    it("does not emit a slash degree when bass equals root", () => {
        expect(toNNS(chord("C/C"), C_MAJOR)).toBe("1");
        expect(toRoman(chord("C/C"), C_MAJOR)).toBe("I");
    });

    it("processes a full SongIR into a functional chart", () => {
        const song = {
            version: "1.0" as const,
            meta: {
                id: "t",
                title: "T",
                artist: "A",
                originalKey: { root: "A" as const, mode: "major" as const },
                capo: 2,
                bpm: 100,
                timeSignature: { numerator: 4, denominator: 4 },
                tuning: [40, 45, 50, 55, 59, 64] as [number, number, number, number, number, number],
            },
            defaultPatternId: "folk-pop-syncopation",
            sections: [
                {
                    id: "s1",
                    name: "Verse",
                    bars: [
                        {
                            index: 0,
                            chords: [chord("Em"), { ...chord("C"), beatOffset: 2 }],
                            lyrics: [{ beatOffset: 0, text: "hi" }],
                        },
                    ],
                },
            ],
        };
        const chart = FunctionalDegreePass.process(song, "nns");
        expect(chart.writtenKey).toEqual({ root: "G", mode: "major" });
        expect(chart.sections[0].bars[0].chords.map((c) => c.display)).toEqual(["6-", "4"]);
        expect(chart.sections[0].bars[0].chords.map((c) => c.nns)).toEqual(["6-", "4"]);
        expect(chart.sections[0].bars[0].chords.map((c) => c.roman)).toEqual(["vi", "IV"]);
        const romanChart = FunctionalDegreePass.process(song, "roman");
        expect(romanChart.sections[0].bars[0].chords.map((c) => c.display)).toEqual(["vi", "IV"]);
    });
});

describe("detectKey", () => {
    it("detects G major from a diatonic progression", () => {
        const key = detectKey([chord("G"), chord("Em"), chord("C"), chord("D")]);
        expect(key.root).toBe("G");
        expect(key.mode).toBe("major");
    });

    it("detects A minor from Am-G-F-C-Dm-E7", () => {
        const key = detectKey([
            chord("Am"), chord("G"), chord("F"), chord("C"), chord("Dm"), chord("E7"),
        ]);
        expect(key.root).toBe("A");
        expect(key.mode).toBe("minor");
    });

    it("detects E minor from Em-Am-B7-Em", () => {
        const key = detectKey([chord("Em"), chord("Am"), chord("B7"), chord("Em")]);
        expect(key.root).toBe("E");
        expect(key.mode).toBe("minor");
    });

    it("detects C major and falls back on empty input", () => {
        const key = detectKey([chord("C"), chord("F"), chord("G"), chord("C")]);
        expect(key.root).toBe("C");
        expect(key.mode).toBe("major");
        expect(detectKey([])).toEqual({ root: "C", mode: "major", score: 0 });
    });

    it("prefers flat spellings for flat keys", () => {
        const key = detectKey([chord("Bb"), chord("Eb"), chord("F"), chord("Bb")]);
        expect(key.root).toBe("Bb");
        expect(key.mode).toBe("major");
    });
});
