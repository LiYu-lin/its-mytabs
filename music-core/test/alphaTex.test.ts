import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import { DEMO_SONGS, createDemoFolkPopStrum, createDemoWaltzTripletArpeggio } from "../src/ir/seeds.ts";
import { BUILT_IN_PATTERNS } from "../src/music/patterns.ts";
import { emitAlphaTex } from "../src/passes/emitAlphaTex.ts";

function parseWithAlphaTab(tex: string): {
    score: alphaTab.model.Score;
    errorMessages: string[];
} {
    const importer = new alphaTab.importer.AlphaTexImporter();
    const settings = new alphaTab.Settings();
    importer.initFromString(tex, settings);
    const score = importer.readScore();
    const diagnostics = [
        ...importer.lexerDiagnostics.items,
        ...importer.parserDiagnostics.items,
        ...importer.semanticDiagnostics.items,
    ];
    // AlphaTexDiagnosticsSeverity.Error === 2 (the enum is not re-exported by the package root).
    const errors = diagnostics.filter((d) => d.severity === 2);
    return { score, errorMessages: errors.map((d) => d.message) };
}

describe("AlphaTexEmitter", () => {
    it("emits all 3 demo songs that parse cleanly through AlphaTexImporter with zero errors", () => {
        expect(DEMO_SONGS).toHaveLength(3);
        for (const song of DEMO_SONGS) {
            const tex = emitAlphaTex(song);
            expect(tex).toContain("\\title");
            expect(tex).toContain("\\tempo");
            expect(tex).toContain("\\capo");
            expect(tex).toContain("\\tuning");
            const { score, errorMessages } = parseWithAlphaTab(tex);
            expect(errorMessages, `errors for ${song.meta.id}:\n${errorMessages.join("\n")}\n${tex}`).toEqual([]);
            expect(score.title).toBe(song.meta.title);
            expect(score.artist).toBe(song.meta.artist);
            expect(score.tempo).toBe(song.meta.bpm);
            const staff = score.tracks[0].staves[0];
            expect(staff.capo).toBe(song.meta.capo);
            const expectedBars = song.sections.reduce((acc, s) => acc + s.bars.length, 0);
            expect(staff.bars.length).toBe(expectedBars);
        }
    });

    it("emits every rhythm pattern paired with a demo song and parses with zero errors", () => {
        // Use the 4/4 demo for 4/4 patterns and the 3/4 demo for 3/4 patterns.
        for (const pattern of BUILT_IN_PATTERNS) {
            const song = pattern.timeSignature.numerator === 3 ? createDemoWaltzTripletArpeggio() : createDemoFolkPopStrum();
            for (const beginnerSimplify of [false, true]) {
                const tex = emitAlphaTex(song, { pattern, beginnerSimplify });
                const { score, errorMessages } = parseWithAlphaTab(tex);
                expect(
                    errorMessages,
                    `errors for pattern ${pattern.id} (beginner=${beginnerSimplify}):\n${errorMessages.join("\n")}\n${tex}`,
                ).toEqual([]);
                expect(score.tracks[0].staves[0].bars.length).toBeGreaterThan(0);
            }
        }
    });

    it("4/4 syncopated sustain emits tie destinations and dotted/half durations correctly", () => {
        const song = createDemoFolkPopStrum();
        song.sections = [song.sections[0]];
        const tex = emitAlphaTex(song);
        expect(tex).toContain("-.5");
        const { score, errorMessages } = parseWithAlphaTab(tex);
        expect(errorMessages).toEqual([]);
        // Ensure enough notes survived in the first bar (6-string Em voicing).
        const firstBar = score.tracks[0].staves[0].bars[0];
        expect(firstBar.voices[0].beats[0].notes.length).toBe(6);
    });

    it("3/4 triplet arpeggio emits tuplet markers and parses cleanly", () => {
        const song = createDemoWaltzTripletArpeggio();
        song.sections = [song.sections[0]];
        const tex = emitAlphaTex(song);
        expect(tex).toContain("{tu 3}");
        const { score, errorMessages } = parseWithAlphaTab(tex);
        expect(errorMessages).toEqual([]);
        const bars = score.tracks[0].staves[0].bars;
        expect(bars.length).toBe(2);
        const firstBeat = bars[0].voices[0].beats[0];
        expect(firstBeat.tupletNumerator).toBe(3);
        expect(bars[0].masterBar.timeSignatureNumerator).toBe(3);
    });

    it("emits muted dead notes and section markers", () => {
        const song = createDemoFolkPopStrum();
        song.sections = [song.sections[0]];
        const tex = emitAlphaTex(song, { pattern: BUILT_IN_PATTERNS.find((p) => p.id === "percussive-chuck-pop") });
        expect(tex).toContain("x.");
        expect(tex).toContain("\\section");
        const { score, errorMessages } = parseWithAlphaTab(tex);
        expect(errorMessages).toEqual([]);
    });

    it("handles a chord-less song (e.g. .gp without chord annotations) without errors", () => {
        const song = createDemoFolkPopStrum();
        song.sections = [
            {
                id: "s1",
                name: "Section 1",
                bars: [{ index: 0, chords: [], lyrics: [] }, { index: 1, chords: [], lyrics: [] }],
            },
        ];
        const tex = emitAlphaTex(song);
        const { score, errorMessages } = parseWithAlphaTab(tex);
        expect(errorMessages).toEqual([]);
        expect(score.tracks[0].staves[0].bars.length).toBe(2);
        // With no chords there are no sounding notes: every step is a rest.
        const firstBar = score.tracks[0].staves[0].bars[0];
        expect(firstBar.voices[0].beats.every((b) => b.isRest)).toBe(true);
    });

    it("can be parsed by ScoreLoader.loadAlphaTex as well", () => {
        const song = createDemoFolkPopStrum();
        const tex = emitAlphaTex(song);
        const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings());
        expect(score.title).toBe(song.meta.title);
    });

    it("supports per-bar time signature overrides", () => {
        const song = createDemoFolkPopStrum();
        song.sections = [
            {
                id: "s1",
                name: "Mixed",
                bars: [
                    { index: 0, chords: song.sections[0].bars[0].chords.map((c) => ({ ...c })), lyrics: [] },
                    {
                        index: 1,
                        timeSignature: { numerator: 3, denominator: 4 },
                        chords: song.sections[0].bars[1].chords.map((c) => ({ ...c })),
                        lyrics: [],
                    },
                ],
            },
        ];
        const tex = emitAlphaTex(song);
        const { score, errorMessages } = parseWithAlphaTab(tex);
        expect(errorMessages).toEqual([]);
        expect(score.tracks[0].staves[0].bars[1].masterBar.timeSignatureNumerator).toBe(3);
    });
});
