import type { TimeSignature } from "../ir/types.ts";

export interface SpeedTrainerConfig {
    enabled: boolean;
    startBpm: number;
    targetBpm: number;
    stepBpm: number;
    loopsPerStep: number;
}

export interface MuteDropConfig {
    enabled: boolean;
    playBars: number;
    muteBars: number;
}

export interface PracticeConfig {
    bpm: number;
    timeSignature: TimeSignature;
    /** Total number of bars in the song; loopEndBar is clamped to totalBars - 1. */
    totalBars: number;
    loopStartBar?: number;
    loopEndBar?: number;
    /** 0 disables the count-in; defaults to 1 bar. */
    countInBars?: number;
    speedTrainer?: Partial<SpeedTrainerConfig>;
    muteDrop?: Partial<MuteDropConfig>;
}

export type PracticePhase = "idle" | "countIn" | "playing" | "stopped";

export interface PracticeState {
    phase: PracticePhase;
    /** Global bar index currently sounding (during count-in this is the upcoming loopStartBar). */
    barIndex: number;
    /** 0-indexed beat inside the current bar. */
    beatInBar: number;
    /** Global beats elapsed since start(), including count-in beats. */
    absoluteBeat: number;
    isCountIn: boolean;
    countInBeatIndex: number;
    countInBeatsTotal: number;
    isGapMuted: boolean;
    metronomeActive: boolean;
    guitarActive: boolean;
    currentBpm: number;
    /** Number of completed A-B loop cycles. */
    loopCount: number;
    /** Bar offset relative to loopStartBar (0-based). */
    barLoopIndex: number;
    loopStartBar: number;
    loopEndBar: number;
    beatsPerBar: number;
}

export interface ResolvedPracticeConfig {
    bpm: number;
    timeSignature: TimeSignature;
    totalBars: number;
    loopStartBar: number;
    loopEndBar: number;
    countInBars: number;
    speedTrainer: SpeedTrainerConfig;
    muteDrop: MuteDropConfig;
    beatsPerBar: number;
    beatsPerLoop: number;
}

function beatsPerBarFor(timeSignature: TimeSignature): number {
    return (timeSignature.numerator * 4) / timeSignature.denominator;
}

function clampInt(value: number, min: number, max: number): number {
    const rounded = Math.round(value);
    if (!Number.isFinite(rounded)) return min;
    return Math.max(min, Math.min(max, rounded));
}

function resolveConfig(config: PracticeConfig): ResolvedPracticeConfig {
    const totalBars = Math.max(1, Math.round(config.totalBars));
    const loopStartBar = clampInt(config.loopStartBar ?? 0, 0, totalBars - 1);
    const loopEndBar = clampInt(config.loopEndBar ?? totalBars - 1, loopStartBar, totalBars - 1);
    const beatsPerBar = beatsPerBarFor(config.timeSignature);
    const countInBars = Math.max(0, Math.round(config.countInBars ?? 1));

    const st = config.speedTrainer ?? {};
    const speedTrainer: SpeedTrainerConfig = {
        enabled: st.enabled ?? false,
        startBpm: st.startBpm ?? config.bpm,
        targetBpm: st.targetBpm ?? config.bpm,
        stepBpm: st.stepBpm ?? 4,
        loopsPerStep: Math.max(1, Math.round(st.loopsPerStep ?? 1)),
    };

    const md = config.muteDrop ?? {};
    const muteDrop: MuteDropConfig = {
        enabled: md.enabled ?? false,
        playBars: Math.max(1, Math.round(md.playBars ?? 1)),
        muteBars: Math.max(1, Math.round(md.muteBars ?? 1)),
    };

    return {
        bpm: config.bpm,
        timeSignature: { ...config.timeSignature },
        totalBars,
        loopStartBar,
        loopEndBar,
        countInBars,
        speedTrainer,
        muteDrop,
        beatsPerBar,
        beatsPerLoop: (loopEndBar - loopStartBar + 1) * beatsPerBar,
    };
}

/**
 * Pure state machine driving Count-in, A-B Loop, Speed Trainer and Mute-Drop
 * Gap Practice. It never touches timers or audio APIs: callers advance it beat
 * by beat and read `state` (or the returned snapshot) at each step.
 */
export class PracticeEngine {
    readonly config: ResolvedPracticeConfig;
    private phase: PracticePhase = "idle";
    private barIndex = 0;
    private beatInBar = 0;
    private absoluteBeat = 0;
    private countingIn = false;
    private countInBeatIndex = -1;
    private countInBeatsTotal = 0;
    private loopCount = 0;
    private bpm: number;

    constructor(config: PracticeConfig) {
        this.config = resolveConfig(config);
        this.bpm = this.config.speedTrainer.enabled ? this.config.speedTrainer.startBpm : this.config.bpm;
        this.barIndex = this.config.loopStartBar;
    }

    get state(): PracticeState {
        return this.snapshot();
    }

    get isCountIn(): boolean { return this.countingIn; }

    get isGapMuted(): boolean {
        return this.computeGapMuted();
    }

    get currentBpm(): number {
        return this.bpm;
    }

    get beatsPerBar(): number {
        return this.config.beatsPerBar;
    }

    get barsPerLoop(): number {
        return this.config.loopEndBar - this.config.loopStartBar + 1;
    }

    /** Convenience: current bar duration in seconds at the current BPM. */
    get barDurationSec(): number {
        return (this.config.beatsPerBar * 60) / this.bpm;
    }

    /** Convenience: current beat duration in seconds at the current BPM. */
    get beatDurationSec(): number {
        return 60 / this.bpm;
    }

    /**
     * Enter the practice run. With count-in enabled this lands on the first
     * count-in beat (isCountIn=true, countInBeatIndex=0), so exactly
     * `countInBars * beatsPerBar` count-in beats precede bar `loopStartBar`.
     */
    start(): PracticeState {
        this.bpm = this.config.speedTrainer.enabled ? this.config.speedTrainer.startBpm : this.config.bpm;
        this.loopCount = 0;
        this.absoluteBeat = 0;
        this.barIndex = this.config.loopStartBar;
        this.beatInBar = 0;

        if (this.config.countInBars > 0) {
            this.phase = "countIn";
            this.countingIn = true;
            this.countInBeatIndex = 0;
            this.countInBeatsTotal = this.config.countInBars * this.config.beatsPerBar;
        } else {
            this.phase = "playing";
            this.countingIn = false;
            this.countInBeatIndex = -1;
            this.countInBeatsTotal = 0;
        }
        return this.snapshot();
    }

    stop(): PracticeState {
        this.phase = "stopped";
        this.countingIn = false;
        this.countInBeatIndex = -1;
        return this.snapshot();
    }

    reset(): PracticeState {
        this.phase = "idle";
        this.barIndex = this.config.loopStartBar;
        this.beatInBar = 0;
        this.absoluteBeat = 0;
        this.countingIn = false;
        this.countInBeatIndex = -1;
        this.countInBeatsTotal = 0;
        this.loopCount = 0;
        this.bpm = this.config.speedTrainer.enabled ? this.config.speedTrainer.startBpm : this.config.bpm;
        return this.snapshot();
    }

    /** Start (or restart) playback from a given bar, re-running count-in if enabled. */
    setLoop(startBar: number, endBar: number): PracticeState {
        const totalBars = this.config.totalBars;
        const start = clampInt(startBar, 0, totalBars - 1);
        const end = clampInt(endBar, start, totalBars - 1);
        (this.config as ResolvedPracticeConfig).loopStartBar = start;
        (this.config as ResolvedPracticeConfig).loopEndBar = end;
        (this.config as ResolvedPracticeConfig).beatsPerLoop = (end - start + 1) * this.config.beatsPerBar;
        return this.reset();
    }

    /** Manual BPM override (e.g. from a UI slider). */
    setBpm(bpm: number): void {
        this.bpm = Math.max(30, Math.min(240, Math.round(bpm)));
    }

    /**
     * Jump playback to a bar inside the loop at beat 0, skipping any count-in
     * (used by pause/resume and chart click seeks). Playback must have been
     * started before; a seek while idle/stopped is a no-op.
     */
    seekToBar(barIndex: number): PracticeState {
        if (this.phase === "idle" || this.phase === "stopped") {
            return this.snapshot();
        }
        const target = clampInt(barIndex, this.config.loopStartBar, this.config.loopEndBar);
        this.phase = "playing";
        this.countingIn = false;
        this.countInBeatIndex = -1;
        this.barIndex = target;
        this.beatInBar = 0;
        return this.snapshot();
    }

    advanceBeat(): PracticeState {
        return this.advanceBeats(1);
    }

    /**
     * Advance the state machine by `beats` beats, returning the resulting
     * snapshot. Loop wraps, speed-trainer steps and mute-drop gaps are all
     * resolved as part of this transition.
     */
    advanceBeats(beats = 1): PracticeState {
        let remaining = Math.round(beats);
        if (remaining <= 0 || this.phase === "idle" || this.phase === "stopped") {
            return this.snapshot();
        }

        while (remaining > 0) {
            this.absoluteBeat += 1;
            remaining -= 1;

            if (this.phase === "countIn") {
                this.countInBeatIndex += 1;
                if (this.countInBeatIndex >= this.countInBeatsTotal) {
                    this.phase = "playing";
                    this.countingIn = false;
                    this.countInBeatIndex = -1;
                    this.barIndex = this.config.loopStartBar;
                    this.beatInBar = 0;
                } else {
                    this.beatInBar = this.countInBeatIndex % this.config.beatsPerBar;
                }
                continue;
            }

            if (this.phase !== "playing") {
                continue;
            }

            this.beatInBar += 1;
            if (this.beatInBar < this.config.beatsPerBar) {
                continue;
            }

            // End of bar reached: move to next bar or wrap the A-B loop.
            this.beatInBar = 0;
            this.barIndex += 1;
            if (this.barIndex > this.config.loopEndBar) {
                this.barIndex = this.config.loopStartBar;
                this.loopCount += 1;
                this.applySpeedTrainer(this.loopCount);
            }
        }

        return this.snapshot();
    }

    private applySpeedTrainer(completedLoops: number): void {
        const st = this.config.speedTrainer;
        if (!st.enabled || st.stepBpm <= 0) {
            return;
        }
        if (completedLoops % st.loopsPerStep !== 0) {
            return;
        }
        const next = Math.min(st.targetBpm, this.bpm + st.stepBpm);
        this.bpm = Math.max(30, Math.min(240, next));
    }

    private computeGapMuted(): boolean {
        if (!this.isGapMutedEnabled()) return false;
        const md = this.config.muteDrop;
        const barLoopIndex = this.barIndex - this.config.loopStartBar;
        const cycle = md.playBars + md.muteBars;
        return barLoopIndex % cycle >= md.playBars;
    }

    private isGapMutedEnabled(): boolean {
        return this.config.muteDrop.enabled;
    }

    private snapshot(): PracticeState {
        const active = this.phase === "playing" || this.phase === "countIn";
        const gapMuted = this.computeGapMuted();
        return {
            phase: this.phase,
            barIndex: this.barIndex,
            beatInBar: this.beatInBar,
            absoluteBeat: this.absoluteBeat,
            isCountIn: this.countingIn,
            countInBeatIndex: this.countInBeatIndex,
            countInBeatsTotal: this.countInBeatsTotal,
            isGapMuted: gapMuted,
            metronomeActive: active,
            guitarActive: active && !this.countingIn && !gapMuted,
            currentBpm: this.bpm,
            loopCount: this.loopCount,
            barLoopIndex: this.barIndex - this.config.loopStartBar,
            loopStartBar: this.config.loopStartBar,
            loopEndBar: this.config.loopEndBar,
            beatsPerBar: this.config.beatsPerBar,
        };
    }
}
