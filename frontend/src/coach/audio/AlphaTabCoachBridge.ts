/**
 * Mode B bridge: hooks the existing its-mytabs alphaTab instance for native
 * `.gp*` files. It extracts a plain structural DTO from the loaded Score for
 * `fromAlphaTabScore` (music-core stays alphaTab-free), then reacts to
 * `playerPositionChanged` to drive the Functional Chart highlight, Speed
 * Trainer (`playbackSpeed`) and Mute-Drop track volume toggling while the
 * metronome keeps ticking.
 */
import { fromAlphaTabScore } from "@music-core/parsers/fromAlphaTabScore.ts";
import type { AlphaTabScoreDTO } from "@music-core/parsers/fromAlphaTabScore.ts";
import type { SongIR } from "@music-core/ir/types.ts";
import { type MuteDropConfig, PracticeEngine, type SpeedTrainerConfig } from "@music-core/practice/PracticeEngine.ts";

/** alphaTab ticks per quarter note (MidiUtils.QuarterTime). */
const TICKS_PER_QUARTER = 960;

export interface EventEmitterLike<T> {
    on(handler: (arg: T) => void): () => void;
    off(handler: (arg: T) => void): void;
}

export interface AlphaTabBeatLike {
    absolutePlaybackStart: number;
    chordId?: string | null;
}

export interface AlphaTabBarLike {
    voices?: Array<{ beats?: AlphaTabBeatLike[] }>;
}

export interface AlphaTabChordLike {
    name?: string | null;
}

export interface AlphaTabStaffLike {
    capo?: number | null;
    tuning?: number[] | null;
    chords?: Map<string, AlphaTabChordLike> | null;
    bars?: AlphaTabBarLike[];
}

export interface AlphaTabTrackLike {
    index: number;
    name?: string | null;
    isPercussion?: boolean;
    playbackInfo?: { program?: number } | null;
    staves?: AlphaTabStaffLike[];
}

export interface AlphaTabMasterBarLike {
    index: number;
    start: number;
    timeSignatureNumerator?: number;
    timeSignatureDenominator?: number;
    section?: { text?: string; marker?: string } | null;
}

export interface AlphaTabScoreLike {
    title?: string | null;
    artist?: string | null;
    tempo?: number | null;
    masterBars: AlphaTabMasterBarLike[];
    tracks: AlphaTabTrackLike[];
}

export interface AlphaTabPositionArgs {
    currentTick: number;
    isSeek?: boolean;
}

/** Structural subset of alphaTab.AlphaTabApi used by the bridge (mockable). */
export interface AlphaTabApiLike {
    score: AlphaTabScoreLike | null;
    playerPositionChanged: EventEmitterLike<AlphaTabPositionArgs>;
    playbackSpeed: number;
    metronomeVolume?: number;
    isLooping?: boolean;
    changeTrackVolume(tracks: AlphaTabTrackLike[], volume: number): void;
}

export interface BridgeBarInfo {
    barIndex: number;
    isGapMuted: boolean;
    isCountIn: boolean;
    currentBpm: number;
    loopCount: number;
}

export interface AlphaTabCoachBridgeOptions {
    loopStartBar?: number;
    loopEndBar?: number;
    bpm?: number;
    speedTrainer?: Partial<SpeedTrainerConfig>;
    muteDrop?: Partial<MuteDropConfig>;
    /** Guitar track volume restored when a mute-drop gap ends (default 1). */
    guitarVolume?: number;
    /** Applied when api.metronomeVolume is 0 so the metronome survives gaps. */
    metronomeVolume?: number;
    nativeTabId?: string;
    onBarChange?: (info: BridgeBarInfo) => void;
}

export function isPercussionTrack(track: AlphaTabTrackLike): boolean {
    if (track.isPercussion === true) return true;
    return track.isPercussion === undefined && track.playbackInfo?.program === 0;
}

/** First non-percussion staff, preferring six-string tunings. */
export function pickMelodyStaff(score: AlphaTabScoreLike): AlphaTabStaffLike | null {
    const tracks = score.tracks.filter((track) => !isPercussionTrack(track));
    const candidates: AlphaTabStaffLike[] = [];
    for (const track of tracks) for (const staff of track.staves ?? []) candidates.push(staff);
    return candidates.find((staff) => staff.tuning?.length === 6) ?? candidates[0] ?? null;
}

/**
 * Convert the alphaTab Score into the plain DTO consumed by
 * `fromAlphaTabScore`. alphaTab tuning arrays are high->low, SongIR wants
 * low->high, so they are reversed here.
 */
export function extractScoreDTO(score: AlphaTabScoreLike): AlphaTabScoreDTO {
    const staff = pickMelodyStaff(score);
    const tuning = staff?.tuning?.length === 6 ? [...staff.tuning].reverse() : null;
    return {
        title: score.title ?? null,
        artist: score.artist ?? null,
        tempo: score.tempo ?? null,
        capo: staff?.capo ?? 0,
        tuning,
        masterBars: score.masterBars.map((masterBar) => ({
            timeSignatureNumerator: masterBar.timeSignatureNumerator,
            timeSignatureDenominator: masterBar.timeSignatureDenominator,
            section: masterBar.section ? { text: masterBar.section.text || masterBar.section.marker || null } : null,
        })),
        bars: score.masterBars.map((masterBar, barIndex) => {
            const staffBar = staff?.bars?.[barIndex];
            const beats = staffBar?.voices?.find((voice) => (voice.beats?.length ?? 0) > 0)?.beats ?? [];
            return {
                beats: beats.map((beat) => {
                    const name = beat.chordId ? staff?.chords?.get(beat.chordId)?.name ?? null : null;
                    const beatOffset = (beat.absolutePlaybackStart - masterBar.start) / TICKS_PER_QUARTER;
                    return { chord: name, beatOffset };
                }),
            };
        }),
    };
}

export function findMasterBarIndex(masterBars: AlphaTabMasterBarLike[], tick: number): number | null {
    if (masterBars.length === 0) return null;
    let found = 0;
    for (const masterBar of masterBars) {
        if (masterBar.start <= tick) found = masterBar.index;
        else break;
    }
    return found;
}

/**
 * Drives the pure PracticeEngine from alphaTab playback events and translates
 * Speed Trainer / Mute-Drop results back onto the alphaTab API.
 */
export class AlphaTabCoachBridge {
    readonly songIR: SongIR;
    readonly guitarTracks: AlphaTabTrackLike[];
    private readonly api: AlphaTabApiLike;
    private readonly options: AlphaTabCoachBridgeOptions;
    private readonly baseTempo: number;
    private engine: PracticeEngine;
    private lastBarIndex: number | null = null;
    private lastMuted = false;
    private unsubscribe: (() => void) | null = null;

    constructor(api: AlphaTabApiLike, options: AlphaTabCoachBridgeOptions = {}) {
        this.api = api;
        this.options = options;
        if (!api.score) {
            throw new Error("AlphaTabCoachBridge requires a loaded alphaTab score");
        }
        const dto = extractScoreDTO(api.score);
        this.songIR = fromAlphaTabScore(dto, { nativeTabId: options.nativeTabId });
        this.guitarTracks = api.score.tracks.filter((track) => !isPercussionTrack(track));
        this.baseTempo = api.score.tempo && api.score.tempo > 0 ? api.score.tempo : this.songIR.meta.bpm;
        this.engine = this.createEngine();
    }

    /** Subscribe to playback events; safe to call once per instance. */
    attach(): void {
        if (this.unsubscribe) return;
        const metronome = this.options.metronomeVolume;
        if (metronome !== undefined && metronome > 0 && (this.api.metronomeVolume ?? 0) === 0) {
            this.api.metronomeVolume = metronome;
        }
        const handler = (args: AlphaTabPositionArgs) => this.handlePosition(args);
        this.api.playerPositionChanged.on(handler);
        this.unsubscribe = () => this.api.playerPositionChanged.off(handler);
    }

    detach(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.lastBarIndex = null;
        this.lastMuted = false;
    }

    get engineState() {
        return this.engine.state;
    }

    /** Re-anchor the practice loop and playback position (e.g. chart click). */
    seekToBar(barIndex: number): void {
        const clamped = Math.max(0, Math.min(this.api.score?.masterBars.length ?? 1, Math.round(barIndex)));
        this.resyncToBar(clamped);
    }

    private createEngine(): PracticeEngine {
        const totalBars = Math.max(1, this.api.score?.masterBars.length ?? 1);
        const loopStartBar = Math.max(0, Math.min(this.options.loopStartBar ?? 0, totalBars - 1));
        const loopEndBar = Math.max(loopStartBar, Math.min(this.options.loopEndBar ?? totalBars - 1, totalBars - 1));
        return new PracticeEngine({
            bpm: this.options.bpm ?? this.baseTempo,
            timeSignature: this.songIR.meta.timeSignature,
            totalBars,
            loopStartBar,
            loopEndBar,
            countInBars: 0,
            speedTrainer: this.options.speedTrainer,
            muteDrop: this.options.muteDrop,
        });
    }

    private handlePosition(args: AlphaTabPositionArgs): void {
        const score = this.api.score;
        if (!score) return;
        const barIndex = findMasterBarIndex(score.masterBars, args.currentTick);
        if (barIndex === null || barIndex === this.lastBarIndex) return;
        this.handleBarChange(barIndex, args.isSeek === true);
    }

    private handleBarChange(target: number, isSeek: boolean): void {
        const previous = this.lastBarIndex;
        this.lastBarIndex = target;
        const { loopStartBar, loopEndBar } = this.engine.config;

        if (target < loopStartBar || target > loopEndBar) {
            // Leaving the A-B range re-anchors the engine when playback returns.
            this.resyncToBar(target);
            return;
        }

        const isWrap = previous !== null && previous >= loopEndBar && target === loopStartBar;
        const isSequential = previous !== null && target === previous + 1;
        if (previous === null || isSeek || (!isSequential && !isWrap)) {
            this.resyncToBar(target);
            return;
        }

        // One uniform engine bar per real bar transition keeps barIndex,
        // loop wrap, mute phase and speed steps aligned even when a bar has a
        // different written meter than the song default.
        const beats = this.engine.config.beatsPerBar;
        const before = this.engine.state;
        const after = this.engine.advanceBeats(beats);
        this.applyPracticeEffects(before, after);
        this.emitBar(target, after);
    }

    private applyPracticeEffects(
        before: ReturnType<PracticeEngine["state"]["valueOf"]>,
        after: ReturnType<PracticeEngine["state"]["valueOf"]>,
    ): void {
        if (after.loopCount > before.loopCount) {
            // Speed Trainer stepped at the loop boundary: mirror it in alphaTab.
            this.api.playbackSpeed = after.currentBpm / this.baseTempo;
        }
        this.applyMuted(after.isGapMuted);
        this.lastKnownBpm = after.currentBpm;
    }

    private lastKnownBpm: number | null = null;

    private applyMuted(muted: boolean, force = false): void {
        if (!force && muted === this.lastMuted) return;
        this.lastMuted = muted;
        if (this.guitarTracks.length > 0) {
            this.api.changeTrackVolume(this.guitarTracks, muted ? 0 : this.options.guitarVolume ?? 1);
        }
    }

    private resyncToBar(target: number): void {
        const { loopStartBar, loopEndBar } = this.engine.config;
        const targetBar = Math.max(loopStartBar, Math.min(target, loopEndBar));
        const savedBpm = this.lastKnownBpm ?? this.engine.state.currentBpm;
        this.engine = this.createEngine();
        this.engine.start();
        if (this.engine.state.currentBpm !== savedBpm) {
            this.engine.setBpm(savedBpm);
        }
        // Fast-forward the fresh engine inside the loop to the target bar.
        for (let guard = 0; guard < this.engine.config.totalBars && this.engine.state.barIndex < targetBar; guard++) {
            this.engine.advanceBeats(this.engine.config.beatsPerBar);
        }
        this.lastKnownBpm = this.engine.state.currentBpm;
        if (this.options.speedTrainer?.enabled && this.engine.state.currentBpm !== (this.options.bpm ?? this.baseTempo)) {
            this.api.playbackSpeed = this.engine.state.currentBpm / this.baseTempo;
        }
        this.applyMuted(this.engine.state.isGapMuted, true);
        this.emitBar(targetBar, this.engine.state);
    }

    private emitBar(barIndex: number, state: ReturnType<PracticeEngine["state"]["valueOf"]>): void {
        this.options.onBarChange?.({
            barIndex,
            isGapMuted: state.isGapMuted,
            isCountIn: state.isCountIn,
            currentBpm: state.currentBpm,
            loopCount: state.loopCount,
        });
    }
}
