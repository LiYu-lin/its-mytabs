import { describe, expect, it } from "vitest";
import { compilePlayback } from "@music-core/passes/compilePlayback.ts";
import { createDemoFolkPopStrum } from "@music-core/ir/seeds.ts";
import type { SongIR } from "@music-core/ir/types.ts";
import { LookaheadScheduler } from "./LookaheadScheduler.ts";
import { createMockAudioContext, type MockAudioContext } from "./mockAudioContext.ts";

const FOUR_FOUR = { numerator: 4, denominator: 4 };

function singleBarSong(patternId: string): SongIR {
    const song = createDemoFolkPopStrum();
    song.defaultPatternId = patternId;
    song.sections = [song.sections[0]];
    song.sections[0].bars = [song.sections[0].bars[0]];
    return song;
}

interface Harness {
    context: MockAudioContext;
    scheduler: LookaheadScheduler;
    poll: () => void;
    intervals: number[];
}

function makeScheduler(song: SongIR, practiceOverrides: Record<string, unknown> = {}, initialTime = 100): Harness {
    const context = createMockAudioContext(initialTime);
    const intervals: number[] = [];
    let callback: (() => void) | null = null;
    const scheduler = new LookaheadScheduler({
        context,
        timeline: compilePlayback(song),
        practice: {
            bpm: song.meta.bpm,
            timeSignature: FOUR_FOUR,
            totalBars: song.sections.reduce((acc, section) => acc + section.bars.length, 0),
            countInBars: 0,
            ...practiceOverrides,
        },
        lookaheadSeconds: 0.1,
        pollIntervalMs: 25,
        setIntervalFn: (cb, ms) => {
            callback = cb;
            intervals.push(ms);
            return intervals.length as unknown as ReturnType<typeof setInterval>;
        },
        clearIntervalFn: () => {
            callback = null;
        },
    });
    return {
        context,
        scheduler,
        intervals,
        poll: () => {
            if (!callback) throw new Error("scheduler interval not registered");
            callback();
        },
    };
}

function oscillatorTimes(context: MockAudioContext): number[] {
    return context.events.filter((event) => event.kind === "oscillator").map((event) => event.when);
}

/** Main beat clicks render two oscillators; dedupe into click onsets. */
function clickOnsets(context: MockAudioContext): number[] {
    return [...new Set(oscillatorTimes(context))];
}

function bufferTimes(context: MockAudioContext): number[] {
    return context.events.filter((event) => event.kind === "buffer").map((event) => event.when);
}

describe("LookaheadScheduler", () => {
    it("uses the two-clock contract: 25ms polling and 100ms look-ahead", () => {
        const { scheduler, intervals } = makeScheduler(singleBarSong("basic-4-4-down"));
        scheduler.start();
        expect(LookaheadScheduler.POLL_INTERVAL_MS).toBe(25);
        expect(LookaheadScheduler.LOOKAHEAD_SECONDS).toBe(0.1);
        expect(intervals).toEqual([25]);
        scheduler.dispose();
    });

    it("enqueues beat-aligned timestamps on AudioContext.currentTime", () => {
        const harness = makeScheduler(singleBarSong("folk-pop-syncopation"));
        const { context, scheduler, poll } = harness;
        scheduler.start();

        // First beat starts exactly at the current audio clock time.
        expect(clickOnsets(context)).toEqual([100]);
        // Down-strum strings land within the 22ms spread right at the beat.
        const downStrums = bufferTimes(context).filter((when) => when < 100.05);
        expect(downStrums.length).toBeGreaterThan(3);
        expect(Math.min(...downStrums)).toBe(100);
        // The "&" subdivision click of beat 1 is queued relative to the beat.
        expect(bufferTimes(context)).toContain(100.3);

        // Move the wall clock forward and poll again: next beat is queued at
        // its exact audio-clock position, including the offbeat up-strum.
        context.events.length = 0;
        context.currentTime = 100.55;
        poll();
        expect(clickOnsets(context)).toEqual([100.6]);
        expect(bufferTimes(context).some((when) => Math.abs(when - 100.9) < 0.02)).toBe(true);
        scheduler.dispose();
    });

    it("keeps the guitar silent during the count-in but clicks every beat", () => {
        const harness = makeScheduler(singleBarSong("basic-4-4-down"), { countInBars: 1 });
        const { context, scheduler, poll } = harness;
        scheduler.start();
        expect(clickOnsets(context)).toEqual([100]);
        expect(bufferTimes(context)).toHaveLength(0);

        for (let beat = 1; beat < 4; beat++) {
            context.events.length = 0;
            context.currentTime = 100 + beat * 0.6 - 0.05;
            poll();
            const times = clickOnsets(context);
            expect(times).toHaveLength(1);
            expect(times[0]).toBeCloseTo(100 + beat * 0.6, 6);
            expect(bufferTimes(context)).toHaveLength(0);
        }

        // Count-in finished: the first playing beat now carries guitar audio.
        context.events.length = 0;
        context.currentTime = 102.4 - 0.05;
        poll();
        expect(clickOnsets(context)[0]).toBeCloseTo(102.4, 6);
        expect(bufferTimes(context).length).toBeGreaterThan(0);
        scheduler.dispose();
    });

    it("steps Speed Trainer BPM exactly at loop boundaries", () => {
        const harness = makeScheduler(singleBarSong("basic-4-4-down"), {
            countInBars: 0,
            speedTrainer: { enabled: true, startBpm: 80, targetBpm: 84, stepBpm: 4, loopsPerStep: 1 },
        });
        const { context, scheduler, poll } = harness;
        scheduler.start();

        const onsets: number[] = [];
        // start() already queued beat 0 at t=100; schedule beats 1..7.
        let nextOnset = 100.75;
        for (let beat = 1; beat < 8; beat++) {
            context.events.length = 0;
            context.currentTime = nextOnset - 0.05;
            poll();
            const times = clickOnsets(context);
            expect(times).toHaveLength(1);
            onsets.push(times[0]);
            nextOnset = times[0] + (beat < 3 ? 0.75 : 60 / 84);
        }

        // 1-bar 4/4 loop: four beats at 80 BPM, then the wrap raises the tempo.
        expect(onsets[0]).toBeCloseTo(100.75, 6);
        expect(onsets[1] - onsets[0]).toBeCloseTo(0.75, 6);
        expect(onsets[2] - onsets[1]).toBeCloseTo(0.75, 6);
        expect(onsets[3] - onsets[2]).toBeCloseTo(60 / 84, 6);
        expect(onsets[4] - onsets[3]).toBeCloseTo(60 / 84, 6);
        expect(scheduler.engine.currentBpm).toBe(84);
        scheduler.dispose();
    });

    it("drops the guitar during Mute-Drop gaps while the metronome keeps ticking", () => {
        const song = createDemoFolkPopStrum();
        const harness = makeScheduler(song, {
            countInBars: 0,
            loopStartBar: 0,
            loopEndBar: 3,
            muteDrop: { enabled: true, playBars: 1, muteBars: 1 },
        });
        const { context, scheduler, poll } = harness;
        scheduler.start();

        // Guitar strums all attack within ~22ms of the beat onset; hats land
        // +300ms later, so windowing on [onset, onset+50ms] isolates the guitar.
        // (A 1e-6 epsilon absorbs float drift from repeated += beatSeconds.)
        const inWindow = (when: number, onset: number) => when >= onset - 1e-6 && when < onset + 0.05;
        const guitarAttacksPerBar: number[] = [];
        const clickOnsetsPerBar: number[] = [];
        const onsetFor = (bar: number) => 100 + bar * 4 * 0.6;
        // start() already queued bar 0's first beat.
        guitarAttacksPerBar.push(bufferTimes(context).filter((when) => inWindow(when, onsetFor(0))).length);
        clickOnsetsPerBar.push(clickOnsets(context).filter((when) => inWindow(when, onsetFor(0))).length);
        for (let bar = 1; bar < 4; bar++) {
            context.events.length = 0;
            const onset = onsetFor(bar);
            context.currentTime = onset - 0.05;
            poll();
            guitarAttacksPerBar.push(bufferTimes(context).filter((when) => inWindow(when, onset)).length);
            clickOnsetsPerBar.push(clickOnsets(context).filter((when) => inWindow(when, onset)).length);
        }

        expect(guitarAttacksPerBar).toEqual([expect.any(Number), 0, expect.any(Number), 0]);
        expect(guitarAttacksPerBar[0]).toBeGreaterThan(3);
        expect(guitarAttacksPerBar[2]).toBeGreaterThan(3);
        expect(clickOnsetsPerBar).toEqual([1, 1, 1, 1]);
        scheduler.dispose();
    });

    it("exposes a live RAF cursor over bar/beat/gap state", () => {
        const song = createDemoFolkPopStrum();
        const harness = makeScheduler(song, {
            countInBars: 0,
            loopStartBar: 0,
            loopEndBar: 3,
            muteDrop: { enabled: true, playBars: 1, muteBars: 1 },
        });
        const { context, scheduler, poll } = harness;
        scheduler.start();

        for (let bar = 0; bar < 2; bar++) {
            context.currentTime = 100 + bar * 4 * 0.6 - 0.05;
            poll();
        }

        context.currentTime = 100 + 0.15;
        let cursor = scheduler.getPlaybackCursor();
        expect(cursor.barIndex).toBe(0);
        expect(cursor.beatInBar).toBeCloseTo(0.25, 5);
        expect(cursor.stepIndex).toBe(0);
        expect(cursor.isGapMuted).toBe(false);
        expect(cursor.isCountIn).toBe(false);
        expect(cursor.currentBpm).toBe(100);

        context.currentTime = 100 + 4 * 0.6 + 0.3;
        cursor = scheduler.getPlaybackCursor();
        expect(cursor.barIndex).toBe(1);
        expect(cursor.beatInBar).toBeCloseTo(0.5, 5);
        expect(cursor.stepIndex).toBe(1);
        expect(cursor.isGapMuted).toBe(true);
        expect(cursor.loopCount).toBe(0);
        scheduler.dispose();
    });

    it("stops cleanly and releases its polling timer", () => {
        const { scheduler, poll } = makeScheduler(singleBarSong("basic-4-4-down"));
        scheduler.start();
        expect(scheduler.isRunning).toBe(true);
        scheduler.stop();
        expect(scheduler.isRunning).toBe(false);
        expect(() => poll()).toThrow("scheduler interval not registered");
        expect(scheduler.engineState.phase).toBe("stopped");
        scheduler.dispose();
    });
});
