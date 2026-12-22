import { describe, expect, it } from "vitest";
import {
    defaultVoicingLibrary,
    findRetentionFingers,
    getVoicing,
    isBeginnerFriendly,
    VoicingLibrary,
} from "../src/music/voicing.ts";

describe("VoicingLibrary", () => {
    it("findRetentionFingers(C, Am) returns string 2 fret 1 and string 4 fret 2", () => {
        const c = getVoicing("C")!;
        const am = getVoicing("Am")!;
        const retention = findRetentionFingers(c, am);
        expect(retention).toContainEqual({ string: 2, fret: 1, fingerA: 1, fingerB: 1 });
        expect(retention).toContainEqual({ string: 4, fret: 2, fingerA: 2, fingerB: 2 });
        expect(retention).toHaveLength(2);
    });

    it("returns no retention fingers when nothing is shared", () => {
        const c = getVoicing("C")!;
        const d = getVoicing("D")!;
        expect(findRetentionFingers(c, d)).toEqual([]);
    });

    it("ignores open (-0) and muted (-1) strings for retention", () => {
        const e = getVoicing("E")!; // [0,2,2,1,0,0]
        const em = getVoicing("Em")!; // [0,2,2,0,0,0]
        const retention = findRetentionFingers(e, em);
        expect(retention.every((r) => r.fret > 0)).toBe(true);
        expect(retention.map((r) => `${r.string}:${r.fret}`)).toEqual(["4:2", "5:2"]);
    });

    it("covers common qualities for all 12 roots", () => {
        const roots = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
        for (const root of roots) {
            for (const quality of ["", "m", "7", "maj7", "m7", "sus2", "sus4", "add9"]) {
                expect(defaultVoicingLibrary.has(`${root}${quality}`), `${root}${quality}`).toBe(true);
            }
        }
    });

    it("provides beginner alternatives for barre-heavy chords", () => {
        for (const name of ["F", "Fm", "Bm", "B", "F#m", "C#m", "Bb", "Bbm"]) {
            expect(isBeginnerFriendly(name), name).toBe(true);
            const standard = getVoicing(name)!;
            const beginner = getVoicing(name, true)!;
            expect(beginner).toBeDefined();
            if (standard.isBarre) {
                expect(beginner.isBarre).toBe(false);
                expect(beginner.frets).not.toEqual(standard.frets);
            }
        }
        // F beginner shape from the spec: [-1,-1,3,2,1,0] or [-1,-1,3,2,1,1]
        const beginnerF = getVoicing("F", true)!;
        expect([[-1, -1, 3, 2, 1, 0], [-1, -1, 3, 2, 1, 1]]).toContainEqual(beginnerF.frets);
    });

    it("enharmonic chord names resolve to the same voicing", () => {
        const sharp = getVoicing("C#m")!;
        const flat = getVoicing("Dbm")!;
        expect(flat.frets).toEqual(sharp.frets);
        const bb = getVoicing("Bb")!;
        const asharp = getVoicing("A#")!;
        expect(bb.frets).toEqual(asharp.frets);
    });

    it("resolves slash bass voicings explicitly and by borrowed shape", () => {
        const gOverB = getVoicing("G/B")!;
        expect(gOverB.frets).toEqual([-1, 2, 0, 0, 0, 3]);
        expect(gOverB.bassString).toBe(5);

        const cOverE = getVoicing("C/E")!;
        expect(cOverE.bassString).toBe(6);
        const cOverG = getVoicing("C/G")!;
        expect(cOverG.bassString).toBe(6);
    });

    it("computes bassString from frets and baseFret for barre chords", () => {
        const d = getVoicing("D")!;
        expect(d.bassString).toBe(4);
        expect(d.baseFret).toBe(1);
        const f = getVoicing("F")!;
        expect(f.isBarre).toBe(true);
        expect(f.baseFret).toBe(1);
        const fsharp = getVoicing("F#")!;
        expect(fsharp.isBarre).toBe(true);
        expect(fsharp.baseFret).toBe(2);
    });

    it("caches voicings and accepts ChordToken inputs", () => {
        const library = new VoicingLibrary();
        const first = library.get("Em")!;
        const second = library.get({ raw: "Em", root: "E", quality: "m", beatOffset: 0 })!;
        expect(second).toEqual(first);
        expect(library.has("nonsense")).toBe(false);
    });

    it("returns valid fret/finger arrays of length 6 for every registered voicing", () => {
        for (const name of defaultVoicingLibrary.listNames()) {
            for (const beginner of [false, true]) {
                const voicing = defaultVoicingLibrary.get(name, { beginner })!;
                expect(voicing.frets).toHaveLength(6);
                expect(voicing.fingers).toHaveLength(6);
                expect(voicing.frets.every((f) => f >= -1)).toBe(true);
                expect(voicing.fingers.every((f) => f >= 0 && f <= 4)).toBe(true);
                expect([4, 5, 6]).toContain(voicing.bassString);
            }
        }
    });
});
