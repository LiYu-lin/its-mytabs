import { describe, expect, it } from "vitest";
import { PracticeEngine } from "../src/practice/PracticeEngine.ts";

const FOUR_FOUR = { numerator: 4, denominator: 4 };

describe("PracticeEngine", () => {
    it("emits exact 1-bar count-in before loopStartBar", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 8,
            loopStartBar: 2,
            loopEndBar: 3,
            countInBars: 1,
        });
        const start = engine.start();
        expect(start.phase).toBe("countIn");
        expect(start.isCountIn).toBe(true);
        expect(start.countInBeatIndex).toBe(0);
        expect(start.countInBeatsTotal).toBe(4);
        expect(start.barIndex).toBe(2);
        expect(start.metronomeActive).toBe(true);
        expect(start.guitarActive).toBe(false);

        for (let i = 0; i < 3; i++) {
            const s = engine.advanceBeat();
            expect(s.isCountIn).toBe(true);
            expect(s.phase).toBe("countIn");
            expect(s.countInBeatIndex).toBe(i + 1);
            expect(s.barIndex).toBe(2);
        }
        // 4th beat completes the 1-bar count-in and lands on loopStartBar beat 0.
        const playing = engine.advanceBeat();
        expect(playing.isCountIn).toBe(false);
        expect(playing.phase).toBe("playing");
        expect(playing.barIndex).toBe(2);
        expect(playing.beatInBar).toBe(0);
        expect(playing.guitarActive).toBe(true);
        expect(playing.absoluteBeat).toBe(4);
    });

    it("counts exactly 4 count-in beats before playback with 4/4 and 1 count-in bar", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            loopStartBar: 0,
            loopEndBar: 3,
            countInBars: 1,
        });
        engine.start();
        const snapshots = [];
        for (let beat = 0; beat < 4; beat++) {
            snapshots.push(engine.advanceBeat());
        }
        expect(snapshots.slice(0, 3).every((s) => s.isCountIn)).toBe(true);
        expect(snapshots[3].isCountIn).toBe(false);
        expect(snapshots[3].barIndex).toBe(0);
    });

    it("supports disabling the count-in", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            countInBars: 0,
        });
        const start = engine.start();
        expect(start.phase).toBe("playing");
        expect(start.isCountIn).toBe(false);
        expect(start.guitarActive).toBe(true);
    });

    it("wraps A-B loop cleanly from loopEndBar to loopStartBar", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 8,
            loopStartBar: 2,
            loopEndBar: 3,
            countInBars: 0,
        });
        engine.start();
        // 2 bars * 4 beats = 8 beats before the wrap.
        let state = engine.state;
        for (let i = 0; i < 7; i++) {
            state = engine.advanceBeat();
            expect(state.barIndex).toBe(i < 3 ? 2 : 3);
            expect(state.loopCount).toBe(0);
        }
        // The 7th advance above lands on bar 3 beat 3 (last beat of the loop).
        expect(state.barIndex).toBe(3);
        expect(state.beatInBar).toBe(3);
        expect(state.loopCount).toBe(0);
        // Next beat wraps to loopStartBar beat 0 and bumps loopCount.
        state = engine.advanceBeat();
        expect(state.barIndex).toBe(2);
        expect(state.beatInBar).toBe(0);
        expect(state.loopCount).toBe(1);
    });

    it("wraps a single-bar A-B loop after exactly barsPerLoop beats", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: { numerator: 3, denominator: 4 },
            totalBars: 4,
            loopStartBar: 1,
            loopEndBar: 1,
            countInBars: 0,
        });
        engine.start();
        expect(engine.barsPerLoop).toBe(1);
        expect(engine.beatsPerBar).toBe(3);
        // Beats 0->1, 1->2 stay inside the bar; the 3rd advance wraps.
        for (let i = 0; i < 2; i++) {
            const s = engine.advanceBeat();
            expect(s.barIndex).toBe(1);
            expect(s.loopCount).toBe(0);
        }
        const wrapped = engine.advanceBeat();
        expect(wrapped.barIndex).toBe(1);
        expect(wrapped.beatInBar).toBe(0);
        expect(wrapped.loopCount).toBe(1);
    });

    it("increments BPM strictly at loop boundaries and clamps at targetBpm", () => {
        const engine = new PracticeEngine({
            bpm: 80,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            loopStartBar: 0,
            loopEndBar: 0,
            countInBars: 0,
            speedTrainer: { enabled: true, startBpm: 80, targetBpm: 88, stepBpm: 4, loopsPerStep: 1 },
        });
        engine.start();
        expect(engine.currentBpm).toBe(80);
        // Mid-loop beats must not change BPM.
        for (let i = 0; i < 3; i++) {
            engine.advanceBeat();
            expect(engine.currentBpm).toBe(80);
            expect(engine.state.loopCount).toBe(0);
        }
        const wrap1 = engine.advanceBeat();
        expect(wrap1.currentBpm).toBe(84);
        expect(wrap1.loopCount).toBe(1);
        expect(engine.state.loopCount).toBe(1);
        // Another full loop -> 88 (target).
        let s = engine.state;
        for (let i = 0; i < 4; i++) {
            s = engine.advanceBeat();
        }
        expect(s.currentBpm).toBe(88);
        expect(s.loopCount).toBe(2);
        // Clamped at target (never 92).
        for (let i = 0; i < 8; i++) {
            s = engine.advanceBeat();
        }
        expect(s.currentBpm).toBe(88);
        expect(s.loopCount).toBe(4);
    });

    it("only steps every loopsPerStep loops", () => {
        const engine = new PracticeEngine({
            bpm: 70,
            timeSignature: FOUR_FOUR,
            totalBars: 2,
            countInBars: 0,
            speedTrainer: { enabled: true, startBpm: 70, targetBpm: 90, stepBpm: 5, loopsPerStep: 2 },
        });
        engine.start();
        // 2 bars * 4 beats = 8 beats per loop.
        for (let i = 0; i < 8; i++) engine.advanceBeat(); // loop 1
        expect(engine.currentBpm).toBe(70);
        for (let i = 0; i < 8; i++) engine.advanceBeat(); // loop 2
        expect(engine.currentBpm).toBe(75);
    });

    it("does not change BPM when speed trainer is disabled", () => {
        const engine = new PracticeEngine({ bpm: 100, timeSignature: FOUR_FOUR, totalBars: 2, countInBars: 0 });
        engine.start();
        for (let i = 0; i < 16; i++) engine.advanceBeat();
        expect(engine.currentBpm).toBe(100);
    });

    it("Mute-Drop (playBars=1, muteBars=1) mutes bar 1, plays bar 0 and bar 2, metronome stays active", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            loopStartBar: 0,
            loopEndBar: 3,
            countInBars: 0,
            muteDrop: { enabled: true, playBars: 1, muteBars: 1 },
        });
        const start = engine.start();
        expect(start.barIndex).toBe(0);
        expect(start.isGapMuted).toBe(false);
        expect(start.guitarActive).toBe(true);
        expect(start.metronomeActive).toBe(true);

        // Advance to bar 1.
        let s = engine.state;
        for (let i = 0; i < 4; i++) s = engine.advanceBeat();
        expect(s.barIndex).toBe(1);
        expect(s.isGapMuted).toBe(true);
        expect(s.guitarActive).toBe(false);
        expect(s.metronomeActive).toBe(true);

        // Advance to bar 2.
        for (let i = 0; i < 4; i++) s = engine.advanceBeat();
        expect(s.barIndex).toBe(2);
        expect(s.isGapMuted).toBe(false);
        expect(s.guitarActive).toBe(true);
        expect(s.metronomeActive).toBe(true);

        // Bar 3 is muted again, then the loop wraps back to bar 1 (the next
        // bar in the loop) which is still in its play window.
        for (let i = 0; i < 4; i++) s = engine.advanceBeat();
        expect(s.barIndex).toBe(3);
        expect(s.isGapMuted).toBe(true);
        for (let i = 0; i < 4; i++) s = engine.advanceBeat();
        expect(s.barIndex).toBe(0);
        expect(s.loopCount).toBe(1);
        expect(s.isGapMuted).toBe(false);
    });

    it("Mute-Drop playBars=2, muteBars=1 toggles correctly", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 3,
            countInBars: 0,
            muteDrop: { enabled: true, playBars: 2, muteBars: 1 },
        });
        engine.start();
        const mutedByBar: boolean[] = [engine.state.isGapMuted];
        let s = engine.state;
        for (let bar = 1; bar < 3; bar++) {
            for (let i = 0; i < 4; i++) s = engine.advanceBeat();
            mutedByBar.push(s.isGapMuted);
        }
        expect(mutedByBar).toEqual([false, false, true]);
    });

    it("combines count-in, speed trainer and mute-drop", () => {
        const engine = new PracticeEngine({
            bpm: 80,
            timeSignature: FOUR_FOUR,
            totalBars: 2,
            loopStartBar: 0,
            loopEndBar: 1,
            countInBars: 1,
            speedTrainer: { enabled: true, startBpm: 80, targetBpm: 84, stepBpm: 4, loopsPerStep: 1 },
            muteDrop: { enabled: true, playBars: 1, muteBars: 1 },
        });
        engine.start();
        // 4 count-in beats.
        for (let i = 0; i < 4; i++) engine.advanceBeat();
        expect(engine.state.isCountIn).toBe(false);
        expect(engine.state.barIndex).toBe(0);
        expect(engine.state.isGapMuted).toBe(false);
        // Bar 1 is muted.
        for (let i = 0; i < 4; i++) engine.advanceBeat();
        expect(engine.state.barIndex).toBe(1);
        expect(engine.state.isGapMuted).toBe(true);
        // Wrap bumps BPM.
        for (let i = 0; i < 4; i++) engine.advanceBeat();
        expect(engine.state.barIndex).toBe(0);
        expect(engine.state.currentBpm).toBe(84);
    });

    it("single-bar loop + Speed Trainer at target + Mute-Drop stays consistent", () => {
        const engine = new PracticeEngine({
            bpm: 70,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            loopStartBar: 1,
            loopEndBar: 1,
            countInBars: 0,
            speedTrainer: { enabled: true, startBpm: 70, targetBpm: 78, stepBpm: 4, loopsPerStep: 1 },
            muteDrop: { enabled: true, playBars: 1, muteBars: 2 },
        });
        let s = engine.start();
        expect(s.barIndex).toBe(1);
        expect(s.currentBpm).toBe(70);
        // A single-bar loop always restarts the mute cycle, so the gap never
        // triggers (barLoopIndex 0 is always inside the play window).
        const bpms: number[] = [];
        for (let loop = 0; loop < 6; loop++) {
            for (let beat = 0; beat < 4; beat++) s = engine.advanceBeat();
            bpms.push(s.currentBpm);
            expect(s.barIndex).toBe(1);
            expect(s.beatInBar).toBe(0);
            expect(s.loopCount).toBe(loop + 1);
            expect(s.isGapMuted).toBe(false);
            expect(s.guitarActive).toBe(true);
            expect(s.metronomeActive).toBe(true);
        }
        // Speed Trainer stepped every loop and clamped exactly at targetBpm.
        expect(bpms).toEqual([74, 78, 78, 78, 78, 78]);
        // Seeks and stop/reset remain well-defined at the clamp ceiling.
        expect(engine.seekToBar(1).currentBpm).toBe(78);
        engine.setLoop(1, 1);
        expect(engine.start().currentBpm).toBe(70);
    });

    it("clamps loop bounds and handles stop/reset/setLoop", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 5,
            loopStartBar: 99,
            loopEndBar: -3,
            countInBars: 0,
        });
        expect(engine.state.loopStartBar).toBe(4);
        expect(engine.state.loopEndBar).toBe(4);

        engine.start();
        engine.advanceBeat();
        const stopped = engine.stop();
        expect(stopped.phase).toBe("stopped");
        expect(stopped.metronomeActive).toBe(false);
        expect(stopped.guitarActive).toBe(false);
        // Advancing while stopped is a no-op.
        expect(engine.advanceBeat()).toEqual(stopped);

        engine.setLoop(1, 2);
        expect(engine.state.phase).toBe("idle");
        expect(engine.state.loopStartBar).toBe(1);
        expect(engine.state.loopEndBar).toBe(2);
        const restarted = engine.start();
        expect(restarted.barIndex).toBe(1);

        engine.setLoop(2, 1); // end < start clamps to start
        expect(engine.state.loopEndBar).toBe(2);
    });

    it("reports beat/bar durations from the current BPM", () => {
        const engine = new PracticeEngine({ bpm: 120, timeSignature: FOUR_FOUR, totalBars: 2, countInBars: 0 });
        expect(engine.beatDurationSec).toBeCloseTo(0.5, 10);
        expect(engine.barDurationSec).toBeCloseTo(2, 10);
        engine.setBpm(60);
        expect(engine.beatDurationSec).toBeCloseTo(1, 10);
        expect(engine.barDurationSec).toBeCloseTo(4, 10);
    });

    it("seeks to any bar inside the loop and skips the count-in", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 6,
            loopStartBar: 1,
            loopEndBar: 4,
            countInBars: 1,
        });
        engine.start();
        const seeked = engine.seekToBar(3);
        expect(seeked.phase).toBe("playing");
        expect(seeked.isCountIn).toBe(false);
        expect(seeked.barIndex).toBe(3);
        expect(seeked.beatInBar).toBe(0);
        expect(seeked.guitarActive).toBe(true);
        // Playback continues from the seeked bar and wraps into the loop start.
        for (let i = 0; i < 4; i++) engine.advanceBeat();
        expect(engine.state.barIndex).toBe(4);
        for (let i = 0; i < 4; i++) engine.advanceBeat();
        expect(engine.state.barIndex).toBe(1);
        expect(engine.state.loopCount).toBe(1);
    });

    it("clamps seek targets to the loop and is a no-op while stopped", () => {
        const engine = new PracticeEngine({
            bpm: 100,
            timeSignature: FOUR_FOUR,
            totalBars: 4,
            loopStartBar: 0,
            loopEndBar: 3,
            countInBars: 0,
        });
        // Still idle: seek does nothing.
        expect(engine.seekToBar(2).phase).toBe("idle");
        engine.start();
        expect(engine.seekToBar(99).barIndex).toBe(3);
        expect(engine.seekToBar(-5).barIndex).toBe(0);
        engine.stop();
        expect(engine.seekToBar(1).phase).toBe("stopped");
    });
});
