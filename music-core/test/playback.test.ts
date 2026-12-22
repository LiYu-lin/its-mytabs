import { describe, expect, it } from "vitest";
import { createDemoFolkPopStrum } from "../src/ir/seeds.ts";
import { compilePlayback, soundingMidi } from "../src/passes/compilePlayback.ts";
import type { SongIR } from "../src/ir/types.ts";

function singleBarSong(capo: number): SongIR {
    const song = createDemoFolkPopStrum();
    song.meta.capo = capo;
    song.sections = [song.sections[0]];
    song.sections[0].bars = [song.sections[0].bars[0]];
    return song;
}

describe("PlaybackCompiler", () => {
    it("places Beat 2 & at exact beat offset 1.5", () => {
        const song = singleBarSong(2);
        const timeline = compilePlayback(song);
        const click = timeline.clickEvents.find((c) => Math.abs(c.beat - 1.5) < 1e-9);
        expect(click).toBeDefined();
        expect(click).toMatchObject({ beat: 1.5, barIndex: 0, beatInBar: 1, kind: "subdivision", subdivisionIndex: 1 });

        // folk-pop-syncopation step 3 (Beat 2 &) is an up-strum on beat 1.5.
        const guitar = timeline.guitarEvents.find((g) => Math.abs(g.beat - 1.5) < 1e-9);
        expect(guitar).toBeDefined();
        expect(guitar).toMatchObject({ barIndex: 0, stepIndex: 3, type: "strum", direction: "up" });
    });

    it("places clicks for every beat and subdivision in 4/4", () => {
        const song = singleBarSong(0);
        const timeline = compilePlayback(song);
        const firstBarClicks = timeline.clickEvents.filter((c) => c.barIndex === 0);
        expect(firstBarClicks).toHaveLength(8);
        expect(firstBarClicks.map((c) => c.beat)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
        expect(firstBarClicks.filter((c) => c.kind === "accent")).toHaveLength(1);
        expect(firstBarClicks[0]).toMatchObject({ kind: "accent", beatInBar: 0 });
    });

    it("applies +capo to emitted MIDI note pitches", () => {
        // Standard tuning low->high [40,45,50,55,59,64]; Em open shape [s6=0,s5=2,s4=2,s3=0,s2=0,s1=0].
        const song = singleBarSong(2);
        const timeline = compilePlayback(song);
        const first = timeline.guitarEvents.find((g) => Math.abs(g.beat - 0) < 1e-9)!;
        // s6 open: 40 + 0 + 2 = 42 (F#2); s5 fret 2: 45 + 2 + 2 = 49 (C#3).
        expect(first.midiNotes).toContain(42);
        expect(first.midiNotes).toContain(49);
        expect(first.notes.find((n) => n.string === 6)).toMatchObject({ fret: 0, midi: 42 });
        expect(first.notes.find((n) => n.string === 5)).toMatchObject({ fret: 2, midi: 49 });

        const noCapo = compilePlayback(singleBarSong(0));
        const firstNoCapo = noCapo.guitarEvents.find((g) => Math.abs(g.beat - 0) < 1e-9)!;
        expect(firstNoCapo.midiNotes).toContain(40);
        expect(firstNoCapo.midiNotes).toContain(47);
        // Every pitch is exactly +2 semitones with the capo.
        expect(first.midiNotes).toEqual(firstNoCapo.midiNotes.map((m) => m + 2));
    });

    it("stays beat-based so BPM changes need no recompile", () => {
        const song = singleBarSong(0);
        const timeline = compilePlayback(song);
        expect(timeline.totalBeats).toBe(4);
        expect(timeline.bpm).toBe(100);
        const faster = { ...song, meta: { ...song.meta, bpm: 200 } };
        const fasterTimeline = compilePlayback(faster);
        expect(fasterTimeline.guitarEvents.map((g) => g.beat)).toEqual(timeline.guitarEvents.map((g) => g.beat));
    });

    it("emits accent/velocity/spread metadata for strum events", () => {
        const song = singleBarSong(0);
        const timeline = compilePlayback(song);
        const down = timeline.guitarEvents.find((g) => g.beat === 0)!;
        const up = timeline.guitarEvents.find((g) => Math.abs(g.beat - 1.5) < 1e-9)!;
        expect(down.strumSpreadSec).toBeGreaterThan(0);
        expect(up.strumSpreadSec).toBeGreaterThan(0);
        expect(down.velocity).toBeGreaterThan(up.velocity);
    });

    it("tracks global beat offsets across bars and sections", () => {
        const song = createDemoFolkPopStrum();
        const timeline = compilePlayback(song);
        const barCount = song.sections.reduce((acc, s) => acc + s.bars.length, 0);
        expect(timeline.bars).toHaveLength(barCount);
        expect(timeline.totalBeats).toBe(barCount * 4);
        expect(timeline.bars[1].startBeat).toBe(4);
        // Events are sorted by beat.
        const beats = timeline.guitarEvents.map((g) => g.beat);
        expect([...beats].sort((a, b) => a - b)).toEqual(beats);
    });

    it("computes arpeggio plucks with finger labels instead of strums", () => {
        const song = singleBarSong(0);
        song.defaultPatternId = "arpeggio-53231323";
        const timeline = compilePlayback(song);
        expect(timeline.guitarEvents.every((g) => g.type === "pluck")).toBe(true);
        expect(timeline.guitarEvents[0].finger).toBe("p");
        // 53231323 step 0 plucks string 5; Em has s5 fret 2.
        expect(timeline.guitarEvents[0].notes[0].string).toBe(5);
        expect(timeline.guitarEvents[0].notes[0].fret).toBe(2);
    });

    it("soundingMidi indexes tuning low->high using 6 - string", () => {
        const tuning: [number, number, number, number, number, number] = [40, 45, 50, 55, 59, 64];
        expect(soundingMidi(tuning, 6, 0, 0)).toBe(40);
        expect(soundingMidi(tuning, 1, 0, 0)).toBe(64);
        expect(soundingMidi(tuning, 1, 5, 2)).toBe(71);
    });
});
