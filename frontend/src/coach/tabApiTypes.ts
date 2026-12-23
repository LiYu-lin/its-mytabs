/**
 * Structural typing for the alphaTab API consumed by the coach workspace.
 * Declared here so both the embedded (Tab.vue) and standalone (CoachPage)
 * workspaces share one definition without importing alphaTab statically.
 */
import type { AlphaTabApiLike, EventEmitterLike } from "./audio/AlphaTabCoachBridge.ts";

/** alphaTab declares PlaybackRange locally; a plain {startTick,endTick} object is accepted. */
export interface CoachPlaybackRange {
    startTick: number;
    endTick: number;
}

/** Minimal slice of alphaTab Settings used by the coach workspace. */
export interface CoachTabSettingsLike {
    notation?: {
        elements?: Map<number, boolean> | Record<string, boolean>;
    };
}

export type CoachTabApi = AlphaTabApiLike & {
    tex(tex: string, tracks?: number[] | "all"): void;
    pause(): void;
    stop(): void;
    destroy(): void;
    tickPosition: number;
    playbackRange: CoachPlaybackRange | null;
    /** Present on real alphaTab API instances; absent in test mocks. */
    settings?: CoachTabSettingsLike;
    updateSettings?: () => void;
    /** Fired once a tex/score load finished (used to defer native bridging). */
    playerReady?: EventEmitterLike<unknown>;
};
