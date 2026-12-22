import type { ClickEvent, GuitarEvent, PlaybackTimeline } from "@music-core/passes/compilePlayback.ts";
import { type PracticeConfig, PracticeEngine, type PracticeState } from "@music-core/practice/PracticeEngine.ts";
import { ClickSynth } from "./ClickSynth.ts";
import { KarplusStrongSynth } from "./KarplusStrongSynth.ts";
import type { AudioContextLike } from "./webAudioTypes.ts";

export interface PlaybackCursor {
    barIndex: number;
    stepIndex: number;
    beatInBar: number;
    isCountIn: boolean;
    isGapMuted: boolean;
    currentBpm: number;
    loopCount: number;
}

export interface LookaheadSchedulerOptions {
    context: AudioContextLike;
    timeline: PlaybackTimeline;
    practice: PracticeConfig;
    guitarSynth?: KarplusStrongSynth;
    clickSynth?: ClickSynth;
    lookaheadSeconds?: number;
    pollIntervalMs?: number;
    /** Optional live metronome filter (e.g. Beat-Only mode drops subdivisions). */
    clickFilter?: (event: ClickEvent) => boolean;
    setIntervalFn?: (callback: () => void, milliseconds: number) => ReturnType<typeof setInterval>;
    clearIntervalFn?: (handle: ReturnType<typeof setInterval>) => void;
    onCursor?: (cursor: PlaybackCursor) => void;
}

interface ScheduledBeat {
    when: number;
    beatSeconds: number;
    state: PracticeState;
}

/** Two-clock scheduler: wall-clock polling only fills the AudioContext queue. */
export class LookaheadScheduler {
    static readonly POLL_INTERVAL_MS = 25;
    static readonly LOOKAHEAD_SECONDS = 0.1;

    readonly engine: PracticeEngine;
    private readonly context: AudioContextLike;
    private readonly timeline: PlaybackTimeline;
    private readonly guitar: KarplusStrongSynth;
    private readonly click: ClickSynth;
    private readonly lookaheadSeconds: number;
    private readonly pollIntervalMs: number;
    private readonly clickFilter?: (event: ClickEvent) => boolean;
    private readonly setIntervalFn: NonNullable<LookaheadSchedulerOptions["setIntervalFn"]>;
    private readonly clearIntervalFn: NonNullable<LookaheadSchedulerOptions["clearIntervalFn"]>;
    private readonly onCursor?: (cursor: PlaybackCursor) => void;
    private timer: ReturnType<typeof setInterval> | null = null;
    private nextBeatTime = 0;
    private history: ScheduledBeat[] = [];
    private lastScheduledState: PracticeState | null = null;

    constructor(options: LookaheadSchedulerOptions) {
        this.context = options.context;
        this.timeline = options.timeline;
        this.engine = new PracticeEngine(options.practice);
        this.guitar = options.guitarSynth ?? new KarplusStrongSynth(options.context);
        this.click = options.clickSynth ?? new ClickSynth(options.context);
        this.lookaheadSeconds = options.lookaheadSeconds ?? LookaheadScheduler.LOOKAHEAD_SECONDS;
        this.pollIntervalMs = options.pollIntervalMs ?? LookaheadScheduler.POLL_INTERVAL_MS;
        this.clickFilter = options.clickFilter;
        this.setIntervalFn = options.setIntervalFn ?? ((callback, ms) => globalThis.setInterval(callback, ms));
        this.clearIntervalFn = options.clearIntervalFn ?? ((handle) => globalThis.clearInterval(handle));
        this.onCursor = options.onCursor;
    }

    get isRunning(): boolean {
        return this.timer !== null;
    }

    get engineState() {
        return this.engine.state;
    }

    /**
     * Start playback. `fromBar` (optional) jumps straight to a bar inside the
     * loop at beat 0 and skips the count-in — used by pause/resume and chart
     * click seeks. `bpmOverride` restores a mid-run Speed Trainer tempo after
     * a resume without discarding accumulated steps.
     */
    start(fromBar?: number, bpmOverride?: number): void {
        this.stopTimer();
        this.history = [];
        let state = this.engine.start();
        if (fromBar !== undefined && fromBar > this.engine.config.loopStartBar) {
            state = this.engine.seekToBar(fromBar);
        }
        if (bpmOverride !== undefined) {
            this.engine.setBpm(bpmOverride);
            state = this.engine.state;
        }
        this.nextBeatTime = this.context.currentTime;
        this.lastScheduledState = state;
        void this.context.resume?.();
        this.scheduleAhead();
        this.timer = this.setIntervalFn(() => this.scheduleAhead(), this.pollIntervalMs);
        this.onCursor?.(this.getPlaybackCursor());
    }

    /** Schedules all beat events falling inside the AudioContext horizon. */
    scheduleAhead(): void {
        const horizon = this.context.currentTime + this.lookaheadSeconds;
        let scheduled = 0;
        // A bounded guard protects against malformed configs and frozen test clocks.
        while (this.nextBeatTime <= horizon && scheduled < 512) {
            const state = this.lastScheduledState ?? this.engine.state;
            if (state.phase !== "playing" && state.phase !== "countIn") break;

            const bpm = state.currentBpm;
            const beatSeconds = 60 / bpm;
            this.history.push({ when: this.nextBeatTime, beatSeconds, state });
            this.scheduleBeat(state, this.nextBeatTime, beatSeconds);

            this.lastScheduledState = this.engine.advanceBeat();
            const next = this.lastScheduledState;
            const nextActive = next.phase === "playing" || next.phase === "countIn";
            // The upcoming beat is spaced by the tempo it will actually play
            // at, so a Speed Trainer step at the loop wrap takes effect on the
            // very first beat of the new loop.
            this.nextBeatTime += 60 / (nextActive ? next.currentBpm : bpm);
            scheduled++;
        }
        // Keep recent history available for RAF cursor interpolation without growth.
        const cutoff = this.context.currentTime - 3;
        while (this.history.length > 2 && this.history[1].when < cutoff) this.history.shift();
        this.onCursor?.(this.getPlaybackCursor());
    }

    getPlaybackCursor(audioTime = this.context.currentTime): PlaybackCursor {
        let beat: ScheduledBeat | undefined;
        for (let i = this.history.length - 1; i >= 0; i--) {
            if (this.history[i].when <= audioTime) {
                beat = this.history[i];
                break;
            }
        }
        beat ??= this.history[0];
        const state = beat?.state ?? this.engine.state;
        const elapsed = beat ? Math.max(0, audioTime - beat.when) : 0;
        const beatFraction = beat ? Math.min(0.999999, elapsed / beat.beatSeconds) : 0;
        const currentBar = this.timeline.bars.find((bar) => bar.index === state.barIndex);
        const stepsPerBeat = currentBar?.subdivisionPerBeat ?? 2;
        const stepIndex = Math.floor((state.beatInBar + beatFraction) * stepsPerBeat);
        return {
            barIndex: state.barIndex,
            stepIndex,
            beatInBar: state.beatInBar + beatFraction,
            isCountIn: state.isCountIn,
            isGapMuted: state.isGapMuted,
            currentBpm: state.currentBpm,
            loopCount: state.loopCount,
        };
    }

    setGuitarVolume(volume: number): void {
        this.guitar.setVolume(volume);
    }

    setClickVolume(volume: number): void {
        this.click.setVolume(volume);
    }

    stop(): void {
        this.stopTimer();
        this.engine.stop();
        this.lastScheduledState = this.engine.state;
        this.onCursor?.(this.getPlaybackCursor());
    }

    dispose(): void {
        this.stopTimer();
        this.guitar.dispose();
        this.click.dispose();
        this.history = [];
    }

    private scheduleBeat(state: PracticeState, when: number, beatSeconds: number): void {
        if (state.isCountIn) {
            this.click.schedule({ kind: state.beatInBar === 0 ? "accent" : "beat", beatInBar: state.beatInBar, subdivisionIndex: 0 }, when);
            return;
        }

        // The engine advances on the integer beat grid; every timeline event
        // whose absolute beat falls in [barBeat, barBeat+1) is queued relative
        // to `when`, which also lands offbeat "&" strums and subdivision ticks.
        const bar = this.timeline.bars.find((b) => b.index === state.barIndex);
        if (!bar) return;
        const rangeStart = bar.startBeat + state.beatInBar;
        const rangeEnd = rangeStart + 1;

        for (const event of this.timeline.clickEvents) {
            if (event.beat < rangeStart || event.beat >= rangeEnd) continue;
            if (this.clickFilter && !this.clickFilter(event)) continue;
            this.click.schedule(event, when + (event.beat - rangeStart) * beatSeconds);
        }

        if (!state.guitarActive) return;
        for (const event of this.timeline.guitarEvents) {
            if (event.beat < rangeStart || event.beat >= rangeEnd) continue;
            this.guitar.scheduleEvent(event, when + (event.beat - rangeStart) * beatSeconds, state.currentBpm);
        }
    }

    private stopTimer(): void {
        if (this.timer !== null) {
            this.clearIntervalFn(this.timer);
            this.timer = null;
        }
    }
}
