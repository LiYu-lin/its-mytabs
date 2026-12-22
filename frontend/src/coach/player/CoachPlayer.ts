/**
 * CoachPlayer (M3): browser-side playback orchestration on top of the M2
 * LookaheadScheduler engine. Owns the AudioContext lifecycle (created lazily on
 * the first user gesture and resumed there), rebuilds the scheduler whenever
 * the timeline or practice config changes, keeps the metronome/guitar mixer in
 * sync with the store and streams the live cursor into the store via RAF.
 */
import type { ClickEvent } from "@music-core/passes/compilePlayback.ts";
import type { PracticeConfig } from "@music-core/practice/PracticeEngine.ts";
import { watch } from "vue";
import { LookaheadScheduler } from "../audio/LookaheadScheduler.ts";
import type { AudioContextLike } from "../audio/webAudioTypes.ts";
import { type CoachPlayerBridge, type CoachStore, useCoachStore } from "../stores/useCoachStore.ts";

function createAudioContext(): AudioContextLike {
    const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
        throw new Error("Web Audio is not supported in this browser");
    }
    return new Ctor() as unknown as AudioContextLike;
}

export class CoachPlayer implements CoachPlayerBridge {
    private readonly store: CoachStore;
    private context: (AudioContextLike & { close?: () => Promise<void> }) | null = null;
    private scheduler: LookaheadScheduler | null = null;
    private rafHandle: number | null = null;
    /** Bar the player paused on (resume target); null = start from loop start. */
    private pausedBar: number | null = null;
    private pausedBpm: number | null = null;
    private lastClickMode: "beat" | "subdivision" = "subdivision";
    private readonly stopWatches: (() => void)[] = [];

    constructor(store: CoachStore = useCoachStore()) {
        this.store = store;
        this.stopWatches.push(
            watch(
                () => this.store.state.bpm,
                (bpm) => {
                    // Slider BPM is a live override; no timeline recompile.
                    this.scheduler?.engine.setBpm(bpm);
                },
            ),
        );
    }

    /** Idempotent registration as the store's playback bridge. */
    attach(): void {
        this.store.registerCoachPlayer(this);
    }

    detach(): void {
        this.store.unregisterCoachPlayer(this);
    }

    dispose(): void {
        this.detach();
        this.teardownScheduler();
        for (const stop of this.stopWatches) stop();
        this.stopWatches.length = 0;
        void this.context?.close?.();
        this.context = null;
    }

    // -- CoachPlayerBridge ----------------------------------------------------

    onPlay(fromBar: number | null): void {
        let startBar: number | undefined;
        let bpmOverride: number | undefined;
        if (fromBar !== null) {
            startBar = fromBar;
        } else if (this.pausedBar !== null) {
            startBar = this.pausedBar;
            const trainer = this.store.state.speedTrainer;
            if (trainer.enabled && this.pausedBpm !== null) {
                // Resume keeps the Speed Trainer tempo reached so far.
                bpmOverride = this.pausedBpm;
            }
        }
        this.pausedBar = null;
        this.pausedBpm = null;
        this.startScheduler(startBar, bpmOverride);
    }

    onPause(): void {
        const scheduler = this.scheduler;
        if (!scheduler) return;
        const cursor = scheduler.getPlaybackCursor();
        this.pausedBar = cursor.barIndex;
        this.pausedBpm = cursor.currentBpm;
        this.teardownScheduler();
    }

    onStop(): void {
        this.pausedBar = null;
        this.pausedBpm = null;
        this.teardownScheduler();
    }

    onSeek(bar: number): void {
        if (this.scheduler) {
            this.restartAt(bar);
        }
        // While stopped the store arms `pendingSeekBar`; play() picks it up.
    }

    onPracticeConfigChange(): void {
        if (!this.scheduler) return;
        const cursor = this.scheduler.getPlaybackCursor();
        this.restartAt(cursor.barIndex, cursor.currentBpm);
    }

    onTimelineChange(): void {
        if (!this.scheduler) return;
        const cursor = this.scheduler.getPlaybackCursor();
        this.restartAt(cursor.barIndex, cursor.currentBpm);
    }

    onMixerChange(): void {
        if (this.scheduler) {
            this.applyMixer();
            const mode = this.store.state.metronome.mode;
            if (mode !== this.lastClickMode) {
                // Filter changes take effect for the events of the next beats.
                const cursor = this.scheduler.getPlaybackCursor();
                this.restartAt(cursor.barIndex, cursor.currentBpm);
            }
        }
        this.lastClickMode = this.store.state.metronome.mode;
    }

    // -- internals ------------------------------------------------------------

    private ensureContext(): AudioContextLike {
        if (!this.context) {
            this.context = createAudioContext();
        }
        void this.context.resume();
        return this.context;
    }

    private startScheduler(startBar: number | undefined, bpmOverride: number | undefined): void {
        this.teardownScheduler();
        const timeline = this.store.timeline.value;
        if (!timeline) return;
        const context = this.ensureContext();
        const practice = this.buildPracticeConfig(startBar !== undefined);
        this.scheduler = new LookaheadScheduler({
            context,
            timeline,
            practice,
            clickFilter: (event: ClickEvent) => !(this.store.state.metronome.mode === "beat" && event.kind === "subdivision"),
            onCursor: (cursor) => this.store.setCursor(cursor),
        });
        this.lastClickMode = this.store.state.metronome.mode;
        this.applyMixer();
        this.scheduler.start(startBar, bpmOverride);
        this.startRaf();
    }

    private buildPracticeConfig(skipCountIn: boolean): PracticeConfig {
        const config = this.store.practiceConfig.value;
        return {
            bpm: config.bpm,
            timeSignature: config.timeSignature,
            totalBars: config.totalBars,
            ...(config.loopStartBar !== undefined ? { loopStartBar: config.loopStartBar } : {}),
            ...(config.loopEndBar !== undefined ? { loopEndBar: config.loopEndBar } : {}),
            countInBars: skipCountIn ? 0 : config.countInBars,
            ...(config.speedTrainer ? { speedTrainer: config.speedTrainer } : {}),
            ...(config.muteDrop ? { muteDrop: config.muteDrop } : {}),
        };
    }

    private restartAt(bar: number, bpm?: number): void {
        const timeline = this.store.timeline.value;
        if (!timeline) return;
        // Fresh scheduler from the current store state (new timeline, config).
        this.startScheduler(bar, bpm);
    }

    private applyMixer(): void {
        if (!this.scheduler) return;
        const metronome = this.store.state.metronome;
        const guitar = this.store.state.guitar;
        this.scheduler.setClickVolume(metronome.enabled ? metronome.volume : 0);
        this.scheduler.setGuitarVolume(guitar.muted ? 0 : guitar.volume);
    }

    private startRaf(): void {
        this.stopRaf();
        this.rafHandle = requestAnimationFrame(this.rafTick);
    }

    private stopRaf(): void {
        if (this.rafHandle !== null) {
            cancelAnimationFrame(this.rafHandle);
            this.rafHandle = null;
        }
    }

    private readonly rafTick = (): void => {
        if (!this.scheduler) return;
        this.store.setCursor(this.scheduler.getPlaybackCursor());
        this.rafHandle = requestAnimationFrame(this.rafTick);
    };

    private teardownScheduler(): void {
        this.stopRaf();
        if (this.scheduler) {
            this.scheduler.dispose();
            this.scheduler = null;
        }
    }
}

/** Module singleton so every component talks to the same engine. */
let sharedPlayer: CoachPlayer | null = null;

export function getSharedCoachPlayer(): CoachPlayer {
    if (!sharedPlayer) {
        sharedPlayer = new CoachPlayer();
        sharedPlayer.attach();
    }
    return sharedPlayer;
}

export function disposeSharedCoachPlayer(): void {
    sharedPlayer?.dispose();
    sharedPlayer = null;
}
