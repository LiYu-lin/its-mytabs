import { describe, expect, it } from "vitest";
import type { BarIR, RhythmPattern, SongIR } from "../src/ir/types.ts";
import { parseChord } from "../src/music/chords.ts";
import { BUILT_IN_PATTERNS } from "../src/music/patterns.ts";
import { AccompanimentLowerPass, lowerBarToTab, lowerSongToTab } from "../src/passes/lowerToTab.ts";
import { getVoicing } from "../src/music/voicing.ts";

function makeSong(overrides: Partial<SongIR["meta"]> = {}, defaultPatternId = "basic-4-4-down"): SongIR {
    const parsed = parseChord("C")!;
    return {
        version: "1.0",
        meta: {
            id: "lower-demo",
            title: "Lower Demo",
            artist: "Test",
            originalKey: { root: "C", mode: "major" },
            capo: 0,
            bpm: 100,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [40, 45, 50, 55, 59, 64],
            ...overrides,
        },
        defaultPatternId,
        sections: [
            {
                id: "s1",
                name: "Verse",
                bars: [{ index: 0, chords: [{ ...parsed, beatOffset: 0 }], lyrics: [] }],
            },
        ],
    };
}

describe("AccompanimentLowerPass", () => {
    it("extends note durations on sustain steps (4/4 down-strum pattern)", () => {
        const song = makeSong();
        const bar = song.sections[0].bars[0];
        const lowered = lowerBarToTab(bar, song);
        // basic-4-4-down: D S D S D S D S -> 4 quarter-note attacks, each sustained for 2 eighths.
        const attacks = lowered.notes.filter((n) => n.beatOffset === 0);
        expect(attacks.length).toBe(5); // C major: strings 5,4,3,2,1 (s6 muted)
        for (const note of attacks) {
            expect(note.durationBeats).toBe(1);
        }
        const beats = Array.from(new Set(lowered.notes.map((n) => n.beatOffset)));
        expect(beats).toEqual([0, 1, 2, 3]);
    });

    it("extends a whole-bar sustain across the bar (whole-note anchor)", () => {
        const song = makeSong({}, "whole-note-anchor");
        const lowered = lowerBarToTab(song.sections[0].bars[0], song);
        const first = lowered.notes.find((n) => n.beatOffset === 0)!;
        expect(first.durationBeats).toBe(4);
        expect(lowered.notes.every((n) => n.beatOffset === 0)).toBe(true);
    });

    it("compiles 3/4 triplet (9 steps/bar) without beat overflow", () => {
        const song = makeSong({ timeSignature: { numerator: 3, denominator: 4 } }, "waltz-triplet-arpeggio");
        const bar: BarIR = {
            index: 0,
            chords: [{ ...parseChord("Em")!, beatOffset: 0 }],
            lyrics: [],
        };
        song.sections[0].bars = [bar];
        const pattern = BUILT_IN_PATTERNS.find((p) => p.id === "waltz-triplet-arpeggio")!;
        expect(pattern.steps).toHaveLength(9);
        const lowered = lowerBarToTab(bar, song);
        expect(lowered.stepCount).toBe(9);
        expect(lowered.barBeats).toBe(3);
        expect(lowered.stepDurationBeats).toBeCloseTo(1 / 3, 10);
        for (const note of lowered.notes) {
            expect(note.durationBeats).toBeGreaterThan(0);
            expect(note.beatOffset).toBeGreaterThanOrEqual(0);
            expect(note.beatOffset + note.durationBeats).toBeLessThanOrEqual(3 + 1e-9);
        }
        const em = getVoicing("Em")!;
        // First step plucks the bass string (s6 open = fret 0).
        expect(lowered.notes[0]).toMatchObject({ string: em.bassString, fret: 0, beatOffset: 0 });
    });

    it("clips a 9-step triplet pattern on a 3/4 bar and never writes notes beyond bar end", () => {
        const pattern = BUILT_IN_PATTERNS.find((p) => p.id === "waltz-triplet-arpeggio")!;
        const song = makeSong({ timeSignature: { numerator: 3, denominator: 4 } });
        const bar: BarIR = { index: 0, chords: [{ ...parseChord("C")!, beatOffset: 0 }], lyrics: [] };
        const lowered = lowerBarToTab(bar, song, { pattern });
        expect(lowered.stepCount).toBe(9);
        expect(Math.max(...lowered.notes.map((n) => n.beatOffset + n.durationBeats))).toBeLessThanOrEqual(3);
    });

    it("emits dead notes ('x') for mute steps", () => {
        const song = makeSong({}, "percussive-chuck-pop");
        const lowered = lowerBarToTab(song.sections[0].bars[0], song);
        const dead = lowered.notes.filter((n) => n.fret === "x");
        expect(dead.length).toBeGreaterThan(0);
        // percussive-chuck-pop mutes at steps 2 (beat 1) and 6 (beat 3).
        expect(new Set(dead.map((n) => n.beatOffset))).toEqual(new Set([1, 3]));
    });

    it("emits nothing on rest steps and skips muted strings in plucks", () => {
        const restPattern: RhythmPattern = {
            id: "all-rest",
            name: "All Rest",
            category: "strum",
            timeSignature: { numerator: 4, denominator: 4 },
            subdivisionPerBeat: 2,
            steps: Array.from({ length: 8 }, () => ({ kind: "rest" as const })),
        };
        const song = makeSong({}, restPattern.id);
        const lowered = lowerBarToTab(song.sections[0].bars[0], song, { pattern: restPattern });
        expect(lowered.notes).toEqual([]);

        // Pluck on a string muted in the C voicing (s6 = -1) is skipped gracefully.
        const pluckMuted: RhythmPattern = {
            id: "pluck-muted",
            name: "Pluck Muted",
            category: "arpeggio",
            timeSignature: { numerator: 4, denominator: 4 },
            subdivisionPerBeat: 2,
            steps: [
                { kind: "pluck", strings: [6, 5], finger: "p" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
            ],
        };
        const loweredPluck = lowerBarToTab(song.sections[0].bars[0], song, { pattern: pluckMuted });
        expect(loweredPluck.notes).toHaveLength(1);
        expect(loweredPluck.notes[0].string).toBe(5);
    });

    it("respects beginnerSimplify when looking up chord voicings", () => {
        const song = makeSong();
        song.sections[0].bars[0].chords = [{ ...parseChord("F")!, beatOffset: 0 }];
        const pattern: RhythmPattern = {
            id: "one-down",
            name: "One Down",
            category: "strum",
            timeSignature: { numerator: 4, denominator: 4 },
            subdivisionPerBeat: 2,
            steps: [
                { kind: "strum", direction: "down", accent: "heavy" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
            ],
        };
        const standard = lowerBarToTab(song.sections[0].bars[0], song, { pattern });
        const beginner = lowerBarToTab(song.sections[0].bars[0], song, { pattern, beginnerSimplify: true });
        // Standard F barre includes s6 fret 1; beginner F mutes s6.
        expect(standard.notes.find((n) => n.string === 6)?.fret).toBe(1);
        expect(beginner.notes.find((n) => n.string === 6)).toBeUndefined();
        // Beginner F shape [-1,-1,3,2,1,1]: s4 = fret 3, s3 = fret 2.
        expect(beginner.notes.find((n) => n.string === 4)?.fret).toBe(3);
        expect(beginner.notes.find((n) => n.string === 3)?.fret).toBe(2);
    });

    it("supports strum bass/treble subsets", () => {
        const song = makeSong();
        const pattern: RhythmPattern = {
            id: "subsets",
            name: "Subsets",
            category: "strum",
            timeSignature: { numerator: 4, denominator: 4 },
            subdivisionPerBeat: 2,
            steps: [
                { kind: "strum", direction: "down", accent: "normal", strings: "bass" },
                { kind: "strum", direction: "up", accent: "light", strings: "treble" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
                { kind: "rest" },
            ],
        };
        const lowered = lowerBarToTab(song.sections[0].bars[0], song, { pattern });
        const bass = lowered.notes.filter((n) => n.beatOffset === 0);
        const treble = lowered.notes.filter((n) => n.beatOffset === 0.5);
        expect(bass.map((n) => n.string)).toEqual([5]); // C's bassString = 5
        expect(treble.map((n) => n.string).sort()).toEqual([1, 2, 3]);
    });

    it("lowerSongToTab and applyAccompanimentLower lower every bar", () => {
        const song = makeSong();
        song.sections[0].bars = ["C", "G", "Am", "F"].map((name, index) => ({
            index,
            chords: [{ ...parseChord(name)!, beatOffset: 0 }],
            lyrics: [],
        }));
        const lowered = lowerSongToTab(song);
        expect(lowered.barResults).toHaveLength(4);
        const applied = AccompanimentLowerPass.apply(song);
        expect(applied.sections[0].bars.every((b) => (b.tabNotes?.length ?? 0) > 0)).toBe(true);
        // Original song is not mutated.
        expect(song.sections[0].bars.every((b) => b.tabNotes === undefined)).toBe(true);
    });

    it("handles chord changes within a bar", () => {
        const song = makeSong();
        song.sections[0].bars[0].chords = [
            { ...parseChord("C")!, beatOffset: 0, durationBeats: 2 },
            { ...parseChord("G")!, beatOffset: 2, durationBeats: 2 },
        ];
        const lowered = lowerBarToTab(song.sections[0].bars[0], song);
        const beat0 = lowered.notes.filter((n) => n.beatOffset === 0);
        const beat2 = lowered.notes.filter((n) => n.beatOffset === 2);
        // C frets [s6=-1,s5=3]; G frets [s6=3,s5=2].
        expect(beat0.some((n) => n.string === 6)).toBe(false);
        expect(beat2.some((n) => n.string === 6 && n.fret === 3)).toBe(true);
    });
});
