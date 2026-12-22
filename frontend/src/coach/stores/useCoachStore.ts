/**
 * Coach store (M3): a plain Vue `reactive` singleton (the repo does not use
 * Pinia) holding the current SongIR plus every practice control. All musical
 * transforms live in music-core; this module never parses theory strings.
 */
import { computed, reactive } from "vue";
import type { NotationMode } from "@music-core/passes/functional.ts";
import { FunctionalDegreePass } from "@music-core/passes/functional.ts";
import type { FunctionalChart } from "@music-core/passes/functional.ts";
import { emitAlphaTex } from "@music-core/passes/emitAlphaTex.ts";
import { compilePlayback, type PlaybackTimeline } from "@music-core/passes/compilePlayback.ts";
import { transposeKey, withCapo } from "@music-core/passes/capo.ts";
import { createRhythmLabLoop, DEMO_SONGS, getDemoSong } from "@music-core/ir/seeds.ts";
import type { RhythmAction, RhythmPattern, SongIR } from "@music-core/ir/types.ts";
import { cloneSong } from "@music-core/ir/seeds.ts";
import { findRhythmPattern } from "@music-core/music/patterns.ts";
import { clonePattern } from "@music-core/music/patterns.ts";
import type { MuteDropConfig, SpeedTrainerConfig } from "@music-core/practice/PracticeEngine.ts";

export type CoachSource = "demo" | "songir" | "native" | "lab" | null;
export type CoachViewMode = "split" | "functional" | "tab";
export type CoachPlayState = "stopped" | "playing" | "paused";

export interface CoachCursor {
    barIndex: number;
    stepIndex: number;
    beatInBar: number;
    isCountIn: boolean;
    isGapMuted: boolean;
    currentBpm: number;
    loopCount: number;
}

/** Implemented by CoachPlayer; the store only talks to it through this seam. */
export interface CoachPlayerBridge {
    /** Start playback; `fromBar` null = loop start with count-in. */
    onPlay(fromBar: number | null): void;
    onPause(): void;
    onStop(): void;
    /** Restart playback at a bar inside the loop (chart click while playing). */
    onSeek(bar: number): void;
    /** Count-in / loop / Speed Trainer / Mute-Drop config changed. */
    onPracticeConfigChange(): void;
    /** Timeline (pattern, capo, transpose, beginner, song) changed. */
    onTimelineChange(): void;
    /** Metronome/guitar mixer changed. */
    onMixerChange(): void;
}

interface CoachState {
    source: CoachSource;
    song: SongIR | null;
    displayMode: NotationMode;
    capo: number;
    transpose: number;
    beginnerSimplify: boolean;
    patternId: string | null;
    editedSteps: RhythmAction[] | null;
    bpm: number;
    countInBars: number;
    abLoop: { enabled: boolean; startBar: number; endBar: number };
    speedTrainer: SpeedTrainerConfig;
    muteDrop: MuteDropConfig;
    metronome: { enabled: boolean; mode: "beat" | "subdivision"; volume: number };
    guitar: { volume: number; muted: boolean };
    playState: CoachPlayState;
    cursor: CoachCursor | null;
    viewMode: CoachViewMode;
    /** Monotonic bump whenever audio/alphaTex need recompiling. */
    compileTick: number;
    /** Chart click while stopped: play starts from this bar. */
    pendingSeekBar: number | null;
}

function defaultSpeedTrainer(bpm: number): SpeedTrainerConfig {
    return { enabled: false, startBpm: Math.max(40, bpm - 20), targetBpm: bpm, stepBpm: 4, loopsPerStep: 2 };
}

function clampBar(value: number, total: number): number {
    return Math.max(0, Math.min(Math.max(0, total - 1), Math.round(value)));
}

const state = reactive<CoachState>({
    source: null,
    song: null,
    displayMode: "nns",
    capo: 0,
    transpose: 0,
    beginnerSimplify: false,
    patternId: null,
    editedSteps: null,
    bpm: 100,
    countInBars: 1,
    abLoop: { enabled: false, startBar: 0, endBar: 0 },
    speedTrainer: defaultSpeedTrainer(100),
    muteDrop: { enabled: false, playBars: 1, muteBars: 1 },
    metronome: { enabled: true, mode: "subdivision", volume: 0.8 },
    guitar: { volume: 0.85, muted: false },
    playState: "stopped",
    cursor: null,
    viewMode: "split",
    compileTick: 0,
    pendingSeekBar: null,
});

let player: CoachPlayerBridge | null = null;

// ---------------------------------------------------------------------------
// Derived compilations (single source of truth: SongIR)
// ---------------------------------------------------------------------------

const displaySong = computed<SongIR | null>(() => {
    const song = state.song;
    if (!song) return null;
    let result = song;
    if (state.capo !== song.meta.capo) {
        result = withCapo(result, state.capo);
    }
    if (state.transpose !== 0) {
        result = transposeKey(result, state.transpose);
    }
    return result;
});

const basePattern = computed<RhythmPattern | null>(() => {
    const song = state.song;
    if (!song) return null;
    return findRhythmPattern(state.patternId ?? song.defaultPatternId, song.customPatterns);
});

const activePattern = computed<RhythmPattern | null>(() => {
    const base = basePattern.value;
    if (!base) return null;
    if (!state.editedSteps || state.editedSteps.length !== base.steps.length) {
        return base;
    }
    return { ...base, steps: state.editedSteps.map((step) => ({ ...step })) };
});

const functionalChart = computed<FunctionalChart | null>(() => {
    const song = displaySong.value;
    if (!song) return null;
    return FunctionalDegreePass.process(song, state.displayMode);
});

const alphaTex = computed<string>(() => {
    const song = displaySong.value;
    if (!song) return "";
    return emitAlphaTex(song, {
        pattern: activePattern.value ?? undefined,
        beginnerSimplify: state.beginnerSimplify,
    });
});

const timeline = computed<PlaybackTimeline | null>(() => {
    const song = displaySong.value;
    if (!song) return null;
    return compilePlayback(song, {
        pattern: activePattern.value ?? undefined,
        beginnerSimplify: state.beginnerSimplify,
    });
});

const totalBars = computed<number>(() => {
    const song = state.song;
    if (!song) return 0;
    return song.sections.reduce((acc, section) => acc + section.bars.length, 0);
});

const beatsPerBar = computed<number>(() => {
    const song = displaySong.value;
    if (!song) return 4;
    return (song.meta.timeSignature.numerator * 4) / song.meta.timeSignature.denominator;
});

const isCoachAudioSource = computed<boolean>(() => state.source === "demo" || state.source === "songir" || state.source === "lab");

function bump(): void {
    state.compileTick += 1;
    // Pattern/capo/transpose edits must recompile the running audio live.
    if (state.playState === "playing") {
        player?.onTimelineChange();
    }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function resetPracticeControls(song: SongIR): void {
    const bars = song.sections.reduce((acc, section) => acc + section.bars.length, 0);
    state.capo = song.meta.capo;
    state.transpose = 0;
    state.beginnerSimplify = false;
    state.patternId = song.defaultPatternId;
    state.editedSteps = null;
    state.bpm = song.meta.bpm;
    state.countInBars = 1;
    state.abLoop = { enabled: false, startBar: 0, endBar: clampBar(bars - 1, bars) };
    state.speedTrainer = defaultSpeedTrainer(song.meta.bpm);
    state.muteDrop = { enabled: false, playBars: 1, muteBars: 1 };
    state.pendingSeekBar = null;
}

function loadSong(song: SongIR, source: Exclude<CoachSource, null>): void {
    stopAll();
    state.song = cloneSong(song);
    state.source = source;
    resetPracticeControls(state.song);
    state.playState = "stopped";
    state.cursor = null;
    state.viewMode = source === "native" ? "tab" : "split";
    bump();
}

function loadDemo(id: string): void {
    const demo = getDemoSong(id);
    if (demo) {
        loadSong(demo, "demo");
    }
}

function loadRhythmLab(): void {
    loadSong(createRhythmLabLoop(), "lab");
}

function clearSong(): void {
    stopAll();
    state.song = null;
    state.source = null;
    state.cursor = null;
    state.pendingSeekBar = null;
    bump();
}

function setDisplayMode(mode: NotationMode): void {
    state.displayMode = mode;
}

function setCapo(capo: number): void {
    state.capo = Math.max(0, Math.min(12, Math.round(capo) || 0));
    bump();
}

function setTranspose(semitones: number): void {
    const value = Math.round(semitones) || 0;
    state.transpose = Math.max(-11, Math.min(11, value));
    bump();
}

function toggleBeginnerSimplify(): void {
    state.beginnerSimplify = !state.beginnerSimplify;
    bump();
}

function setPattern(id: string): void {
    state.patternId = id;
    state.editedSteps = null;
    bump();
}

/** Replace the pattern's steps from the step grid (live recompiles audio+tex). */
function applySteps(steps: RhythmAction[]): void {
    const base = basePattern.value;
    if (!base) return;
    state.editedSteps = steps.map((step) => ({ ...step }));
    bump();
}

function setBpm(bpm: number): void {
    state.bpm = Math.max(30, Math.min(240, Math.round(bpm) || 100));
}

function setCountInBars(bars: number): void {
    state.countInBars = Math.max(0, Math.min(2, Math.round(bars) || 0));
    if (state.playState === "playing") {
        player?.onPracticeConfigChange();
    }
}

function setAbLoop(enabled: boolean, startBar?: number, endBar?: number): void {
    const total = totalBars.value;
    const start = startBar !== undefined ? clampBar(startBar, total) : state.abLoop.startBar;
    const end = endBar !== undefined ? clampBar(endBar, total) : state.abLoop.endBar;
    state.abLoop = {
        enabled,
        startBar: Math.min(start, end),
        endBar: Math.max(start, end),
    };
    if (state.playState === "playing") {
        player?.onPracticeConfigChange();
    }
}

function setSpeedTrainer(config: Partial<SpeedTrainerConfig>): void {
    state.speedTrainer = { ...state.speedTrainer, ...config };
    if (state.playState === "playing") {
        player?.onPracticeConfigChange();
    }
}

function setMuteDrop(config: Partial<MuteDropConfig>): void {
    state.muteDrop = { ...state.muteDrop, ...config };
    if (state.playState === "playing") {
        player?.onPracticeConfigChange();
    }
}

function setMetronome(config: Partial<CoachState["metronome"]>): void {
    Object.assign(state.metronome, config);
    player?.onMixerChange();
}

function setGuitar(config: Partial<CoachState["guitar"]>): void {
    Object.assign(state.guitar, config);
    player?.onMixerChange();
}

function setViewMode(mode: CoachViewMode): void {
    state.viewMode = mode;
}

function setCursor(cursor: CoachCursor | null): void {
    state.cursor = cursor;
}

function play(): void {
    if (!state.song) return;
    if (state.playState === "playing") return;
    const fromBar = state.pendingSeekBar;
    state.pendingSeekBar = null;
    state.playState = "playing";
    player?.onPlay(fromBar);
}

function pause(): void {
    if (state.playState !== "playing") return;
    state.playState = "paused";
    player?.onPause();
}

function togglePlay(): void {
    if (state.playState === "playing") {
        pause();
    } else {
        play();
    }
}

function stop(): void {
    state.playState = "stopped";
    player?.onStop();
    state.cursor = null;
    state.pendingSeekBar = null;
}

function stopAll(): void {
    if (state.playState === "playing") {
        state.playState = "stopped";
        player?.onStop();
    }
    state.playState = "stopped";
    state.cursor = null;
    state.pendingSeekBar = null;
}

/** Chart click seek: while playing restart at the bar; while stopped arm it. */
function seekToBar(barIndex: number): void {
    if (!state.song) return;
    const bar = clampBar(barIndex, totalBars.value);
    if (state.playState === "playing") {
        player?.onSeek(bar);
        return;
    }
    state.pendingSeekBar = bar;
    state.cursor = null;
}

function registerCoachPlayer(bridge: CoachPlayerBridge): void {
    player = bridge;
}

function unregisterCoachPlayer(bridge: CoachPlayerBridge): void {
    if (player === bridge) {
        player = null;
    }
}

/** Route teardown: nothing may survive a song/route switch. */
function forceStopAll(): void {
    stopAll();
}

const practiceConfig = computed(() => {
    const total = totalBars.value;
    const loopEnabled = state.abLoop.enabled;
    return {
        bpm: state.bpm,
        timeSignature: displaySong.value?.meta.timeSignature ?? { numerator: 4, denominator: 4 },
        totalBars: Math.max(1, total),
        loopStartBar: loopEnabled ? clampBar(state.abLoop.startBar, total) : undefined,
        loopEndBar: loopEnabled ? clampBar(state.abLoop.endBar, total) : undefined,
        countInBars: state.countInBars,
        speedTrainer: state.speedTrainer.enabled ? state.speedTrainer : undefined,
        muteDrop: state.muteDrop.enabled ? state.muteDrop : undefined,
    };
});

export const coachStore = {
    state,
    displaySong,
    basePattern,
    activePattern,
    functionalChart,
    alphaTex,
    timeline,
    totalBars,
    beatsPerBar,
    practiceConfig,
    isCoachAudioSource,
    demoSongs: DEMO_SONGS,
    loadSong,
    loadDemo,
    loadRhythmLab,
    clearSong,
    setDisplayMode,
    setCapo,
    setTranspose,
    toggleBeginnerSimplify,
    setPattern,
    applySteps,
    setBpm,
    setCountInBars,
    setAbLoop,
    setSpeedTrainer,
    setMuteDrop,
    setMetronome,
    setGuitar,
    setViewMode,
    setCursor,
    play,
    pause,
    togglePlay,
    stop,
    seekToBar,
    registerCoachPlayer,
    unregisterCoachPlayer,
    forceStopAll,
    bump,
};

export type CoachStore = typeof coachStore;

/** Accessor matching the repo's no-Pinia convention. */
export function useCoachStore(): CoachStore {
    return coachStore;
}
