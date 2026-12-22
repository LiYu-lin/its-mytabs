import { describe, expect, it } from "vitest";
import type { SongIR } from "../src/ir/types.ts";
import { parseChord } from "../src/music/chords.ts";
import { noteToPitchClass } from "../src/music/notes.ts";
import { getWrittenKey, transposeKey, withCapo } from "../src/passes/capo.ts";
import { FunctionalDegreePass, detectKey } from "../src/passes/functional.ts";

function makeSong(): SongIR {
    return {
        version: "1.0",
        meta: {
            id: "capo-demo",
            title: "Capo Demo",
            artist: "Test",
            originalKey: { root: "A", mode: "major" },
            capo: 2,
            bpm: 100,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [40, 45, 50, 55, 59, 64],
        },
        defaultPatternId: "folk-pop-syncopation",
        sections: [
            {
                id: "s1",
                name: "Verse",
                bars: ["Em", "C", "G", "D"].map((name, index) => {
                    const parsed = parseChord(name)!;
                    return { index, chords: [{ ...parsed, beatOffset: 0 }], lyrics: [] };
                }),
            },
        ],
    };
}

function soundingPcs(song: SongIR): number[] {
    return song.sections.flatMap((s) =>
        s.bars.flatMap((b) => b.chords.map((c) => (noteToPitchClass(c.root) + song.meta.capo) % 12)),
    );
}

describe("CapoPass / withCapo", () => {
    it("capo 2 -> 0 on A Major shifts written shapes up 2 semitones and preserves sounding pitch", () => {
        const song = makeSong();
        const before = soundingPcs(song);
        // Em->6, C->2, G->9, D->4: (shapePc + capo 2) mod 12.
        expect(before).toEqual([6, 2, 9, 4]);

        const changed = withCapo(song, 0);
        expect(changed.meta.originalKey).toEqual({ root: "A", mode: "major" });
        expect(changed.meta.capo).toBe(0);
        const names = changed.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.root + c.quality)));
        expect(names).toEqual(["F#m", "D", "A", "E"]);
        // Sounding pitch classes are unchanged.
        expect(soundingPcs(changed)).toEqual(before);
    });

    it("keeps NNS and Roman degrees 100% invariant when changing capo", () => {
        const song = makeSong();
        const before = FunctionalDegreePass.process(song, "nns");
        const changed = withCapo(song, 0);
        const after = FunctionalDegreePass.process(changed, "nns");

        const beforeNns = before.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.nns)));
        const afterNns = after.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.nns)));
        expect(beforeNns).toEqual(["6-", "4", "1", "5"]);
        expect(afterNns).toEqual(beforeNns);

        const beforeRoman = before.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.roman)));
        const afterRoman = after.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.roman)));
        expect(afterRoman).toEqual(beforeRoman);
    });

    it("shifts slash bass chords together with roots", () => {
        const song = makeSong();
        const parsed = parseChord("G/B")!;
        song.sections[0].bars[0].chords = [{ ...parsed, beatOffset: 0 }];
        const changed = withCapo(song, 0);
        const chord = changed.sections[0].bars[0].chords[0];
        expect(chord.root).toBe("A");
        expect(chord.bass).toBe("C#");
        expect(chord.raw).toBe("A/C#");
    });

    it("clamps capo to 0..12 and treats a no-op change as a copy", () => {
        const song = makeSong();
        expect(withCapo(song, 20).meta.capo).toBe(12);
        expect(withCapo(song, -5).meta.capo).toBe(0);
        const same = withCapo(song, 2);
        expect(same).not.toBe(song);
        expect(same.sections).toEqual(song.sections);
    });

    it("computes the written key as sounding key minus capo", () => {
        const song = makeSong();
        expect(getWrittenKey(song)).toEqual({ root: "G", mode: "major" });
        expect(getWrittenKey(withCapo(song, 0))).toEqual({ root: "A", mode: "major" });
    });
});

describe("TransposePass / transposeKey", () => {
    it("shifts sounding key and chords together while keeping functional degrees invariant", () => {
        const song = makeSong();
        const beforeChart = FunctionalDegreePass.process(song, "nns");
        const beforeNns = beforeChart.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.nns)));

        const up = transposeKey(song, 2);
        expect(up.meta.originalKey).toEqual({ root: "B", mode: "major" });
        expect(up.meta.capo).toBe(2);
        const names = up.sections[0].bars.map((b) => b.chords[0].root + b.chords[0].quality);
        expect(names).toEqual(["F#m", "D", "A", "E"]);
        const afterChart = FunctionalDegreePass.process(up, "nns");
        const afterNns = afterChart.sections.flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.nns)));
        expect(afterNns).toEqual(beforeNns);

        const down = transposeKey(song, -2);
        expect(down.meta.originalKey).toEqual({ root: "G", mode: "major" });
        const downNames = down.sections[0].bars.map((b) => b.chords[0].root + b.chords[0].quality);
        expect(downNames).toEqual(["Dm", "Bb", "F", "C"]);
        expect(
            FunctionalDegreePass.process(down, "nns").sections[0].bars.map((b) => b.chords[0].nns),
        ).toEqual(beforeNns);
    });

    it("keeps sounding/key degree invariance across combined capo + transpose", () => {
        const song = makeSong();
        const shifted = transposeKey(withCapo(song, 0), 3);
        const nns = FunctionalDegreePass.process(shifted, "nns").sections[0].bars.map((b) => b.chords[0].nns);
        expect(nns).toEqual(["6-", "4", "1", "5"]);
        // Em C G D in A major -> capo 0 (F#m D A E) -> +3 semitones -> Am F C G (sounding key C).
        expect(soundingPcs(shifted)).toEqual([9, 5, 0, 7]);
    });

    it("returns an equal copy for 0 semitones", () => {
        const song = makeSong();
        const same = transposeKey(song, 0);
        expect(same).not.toBe(song);
        expect(same).toEqual(song);
    });

    it("detected key follows a transposed song", () => {
        const song = makeSong();
        expect(detectKey(song.sections[0].bars.map((b) => b.chords[0]))).toMatchObject({ root: "G", mode: "major" });
        const up = transposeKey(song, 2);
        expect(detectKey(up.sections[0].bars.map((b) => b.chords[0]))).toMatchObject({ root: "A", mode: "major" });
    });
});
