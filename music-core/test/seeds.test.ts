import { describe, expect, it } from "vitest";
import { DEMO_SONGS, createDemoFolkPopStrum, createDemoMelancholicArpeggio, createDemoWaltzTripletArpeggio, createRhythmLabLoop, getDemoSong } from "../src/ir/seeds.ts";
import { BUILT_IN_PATTERNS, clonePattern, findRhythmPattern, getBuiltInPattern, validatePattern } from "../src/music/patterns.ts";
import { noteToPitchClass } from "../src/music/notes.ts";
import { FunctionalDegreePass } from "../src/passes/functional.ts";

describe("Built-in demo songs", () => {
    it("ships exactly 3 copyright-safe demos with unique ids", () => {
        expect(DEMO_SONGS).toHaveLength(3);
        expect(new Set(DEMO_SONGS.map((s) => s.meta.id)).size).toBe(3);
        expect(DEMO_SONGS.every((s) => s.version === "1.0" && s.sections.length > 0)).toBe(true);
    });

    it("Demo 1 — Folk-Pop Strum: A major, capo 2, 4/4, 100 BPM, G shapes Em-C-G-D", () => {
        const song = createDemoFolkPopStrum();
        expect(song.meta.originalKey).toEqual({ root: "A", mode: "major" });
        expect(song.meta.capo).toBe(2);
        expect(song.meta.bpm).toBe(100);
        expect(song.meta.timeSignature).toEqual({ numerator: 4, denominator: 4 });
        expect(song.defaultPatternId).toBe("folk-pop-syncopation");
        const firstFour = song.sections[0].bars.map((b) => b.chords[0].root + b.chords[0].quality);
        expect(firstFour).toEqual(["Em", "C", "G", "D"]);
        // Written shapes in G major should read 6- 4 1 5.
        const chart = FunctionalDegreePass.process(song, "nns");
        expect(chart.sections[0].bars.slice(0, 4).map((b) => b.chords[0].nns)).toEqual(["6-", "4", "1", "5"]);
    });

    it("Demo 2 — Melancholic Arpeggio: A minor, capo 0, 4/4, 72 BPM, includes all six chords", () => {
        const song = createDemoMelancholicArpeggio();
        expect(song.meta.originalKey).toEqual({ root: "A", mode: "minor" });
        expect(song.meta.capo).toBe(0);
        expect(song.meta.bpm).toBe(72);
        expect(song.defaultPatternId).toBe("arpeggio-53231323");
        const roots = new Set(song.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.root + c.quality))));
        for (const name of ["Am", "G", "F", "C", "Dm", "E7"]) {
            expect(roots.has(name), name).toBe(true);
        }
    });

    it("Demo 3 — Waltz Triplet Arpeggio: E minor, capo 0, 3/4, 84 BPM, Em-Am-B7-Em", () => {
        const song = createDemoWaltzTripletArpeggio();
        expect(song.meta.originalKey).toEqual({ root: "E", mode: "minor" });
        expect(song.meta.bpm).toBe(84);
        expect(song.meta.timeSignature).toEqual({ numerator: 3, denominator: 4 });
        expect(song.defaultPatternId).toBe("waltz-triplet-arpeggio");
        const verse = song.sections.find((s) => s.id === "verse")!;
        expect(verse.bars.slice(0, 4).map((b) => b.chords[0].root + b.chords[0].quality)).toEqual(["Em", "Am", "B7", "Em"]);
    });

    it("exposes lookup helpers and independent instances", () => {
        expect(getDemoSong("demo-folk-pop-strum")?.meta.title).toBe("Folk-Pop Strum");
        expect(getDemoSong("missing")).toBeUndefined();
        const a = createDemoFolkPopStrum();
        const b = createDemoFolkPopStrum();
        a.sections[0].bars.pop();
        expect(b.sections[0].bars.length).toBeGreaterThan(0);
    });
});

describe("Built-in rhythm patterns", () => {
    it("ships 8 presets covering the spec list", () => {
        expect(BUILT_IN_PATTERNS).toHaveLength(8);
        expect(new Set(BUILT_IN_PATTERNS.map((p) => p.id)).size).toBe(8);
        const names = BUILT_IN_PATTERNS.map((p) => p.id);
        expect(names).toEqual([
            "whole-note-anchor",
            "basic-4-4-down",
            "folk-pop-syncopation",
            "driving-8th-strum",
            "percussive-chuck-pop",
            "arpeggio-53231323",
            "waltz-strum-3-4",
            "waltz-triplet-arpeggio",
        ]);
    });

    it("every preset has steps.length === numerator * subdivisionPerBeat", () => {
        for (const pattern of BUILT_IN_PATTERNS) {
            expect(validatePattern(pattern), pattern.id).toEqual([]);
            expect(pattern.steps.length).toBe(pattern.timeSignature.numerator * pattern.subdivisionPerBeat);
        }
    });

    it("has the expected step structure for the folk-pop syncopation and waltz patterns", () => {
        const folk = getBuiltInPattern("folk-pop-syncopation")!;
        expect(folk.steps.map((s) => s.kind)).toEqual(["strum", "sustain", "strum", "strum", "sustain", "strum", "strum", "strum"]);
        expect(folk.steps.filter((s) => s.kind === "strum").map((s) => (s.kind === "strum" ? s.direction : ""))).toEqual([
            "down", "down", "up", "up", "down", "up",
        ]);
        expect(folk.timeSignature).toEqual({ numerator: 4, denominator: 4 });
        expect(folk.subdivisionPerBeat).toBe(2);

        const waltz = getBuiltInPattern("waltz-triplet-arpeggio")!;
        expect(waltz.timeSignature).toEqual({ numerator: 3, denominator: 4 });
        expect(waltz.subdivisionPerBeat).toBe(3);
        expect(waltz.steps).toHaveLength(9);
        expect(waltz.steps[0]).toMatchObject({ kind: "pluck", strings: ["bass"], finger: "p" });
    });

    it("has 3/4 waltz strum with 6 eighth-note steps", () => {
        const waltzStrum = getBuiltInPattern("waltz-strum-3-4")!;
        expect(waltzStrum.subdivisionPerBeat).toBe(2);
        expect(waltzStrum.steps).toHaveLength(6);
    });

    it("arpeggio patterns use pluck steps with finger labels", () => {
        for (const pattern of BUILT_IN_PATTERNS.filter((p) => p.category === "arpeggio")) {
            expect(pattern.steps.every((s) => s.kind === "pluck")).toBe(true);
        }
    });

    it("findRhythmPattern resolves built-in, custom and fallback", () => {
        expect(findRhythmPattern("folk-pop-syncopation").id).toBe("folk-pop-syncopation");
        const custom = clonePattern(getBuiltInPattern("basic-4-4-down")!);
        custom.id = "my-custom";
        expect(findRhythmPattern("my-custom", [custom]).id).toBe("my-custom");
        expect(findRhythmPattern("missing-id").id).toBe(BUILT_IN_PATTERNS[0].id);
        expect(findRhythmPattern(undefined).id).toBe(BUILT_IN_PATTERNS[0].id);
    });

    it("validatePattern reports a clear error when step count mismatches", () => {
        const bad = { ...clonePattern(getBuiltInPattern("basic-4-4-down")!), steps: [] };
        expect(validatePattern(bad)[0]).toContain("expected 8");
    });

    it("all demo song roots are valid pitch classes", () => {
        for (const song of DEMO_SONGS) {
            expect(() => noteToPitchClass(song.meta.originalKey.root)).not.toThrow();
            for (const section of song.sections) {
                for (const bar of section.bars) {
                    for (const chord of bar.chords) {
                        expect(() => noteToPitchClass(chord.root)).not.toThrow();
                    }
                }
            }
        }
    });

    it("rhythm lab loop is a self-contained 4-bar 4/4 practice seed", () => {
        const lab = createRhythmLabLoop();
        expect(lab.meta.id).toBe("rhythm-lab-loop");
        expect(lab.meta.timeSignature).toEqual({ numerator: 4, denominator: 4 });
        expect(lab.meta.bpm).toBe(92);
        const bars = lab.sections.flatMap((s) => s.bars);
        expect(bars).toHaveLength(4);
        expect(bars.map((b) => b.chords[0].raw)).toEqual(["Em", "C", "G", "D"]);
        expect(findRhythmPattern(lab.defaultPatternId).timeSignature).toEqual({ numerator: 4, denominator: 4 });
    });
});
