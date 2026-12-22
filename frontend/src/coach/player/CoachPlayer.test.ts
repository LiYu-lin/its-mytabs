import { afterEach, describe, expect, it } from "vitest";
import { CoachPlayer, disposeSharedCoachPlayer, getSharedCoachPlayer } from "./CoachPlayer.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";
import { createMockAudioContext, type MockAudioContext } from "../audio/mockAudioContext.ts";

/**
 * Lifecycle regression tests (final audit): AudioContext is created/resumed on
 * the first user gesture, rapid play/stop/switch-song never double-schedules
 * audio or leaks the scheduler's polling timer, and dispose releases
 * everything the player owns.
 */

type RafCallback = (time: number) => void;

interface TimerHarness {
    created: number;
    cleared: number;
}

const timers: TimerHarness = { created: 0, cleared: 0 };
const rafQueue: Map<number, RafCallback> = new Map();
let rafNextId = 1;

const contextInstances: MockAudioContext[] = [];
let resumeCalls = 0;

// Node has no Web Audio / RAF / timer realism here; install deterministic
// doubles for the whole file (CoachPlayer and LookaheadScheduler both read
// globalThis).
const FakeAudioContext = function (): MockAudioContext {
    const context = createMockAudioContext(100);
    context.resume = () => {
        resumeCalls += 1;
        return Promise.resolve();
    };
    contextInstances.push(context);
    return context;
} as unknown as typeof AudioContext;

const originalAudioContext = globalThis.AudioContext;
const originalRaf = globalThis.requestAnimationFrame;
const originalCancelRaf = globalThis.cancelAnimationFrame;
const originalSetInterval = globalThis.setInterval;
const originalClearInterval = globalThis.clearInterval;

globalThis.AudioContext = FakeAudioContext;
globalThis.requestAnimationFrame = ((cb: RafCallback) => {
    const id = rafNextId++;
    rafQueue.set(id, cb);
    return id as unknown as number;
}) as typeof requestAnimationFrame;
globalThis.cancelAnimationFrame = ((handle: number) => {
    rafQueue.delete(handle);
}) as typeof cancelAnimationFrame;
globalThis.setInterval = ((_cb: () => void, _ms: number) => {
    timers.created += 1;
    return timers.created as unknown as ReturnType<typeof setInterval>;
}) as typeof setInterval;
globalThis.clearInterval = ((_handle: ReturnType<typeof setInterval>) => {
    timers.cleared += 1;
}) as typeof clearInterval;

function resetState(): void {
    timers.created = 0;
    timers.cleared = 0;
    rafQueue.clear();
    rafNextId = 1;
    contextInstances.length = 0;
    resumeCalls = 0;
    disposeSharedCoachPlayer();
    useCoachStore().clearSong();
}

afterEach(() => {
    disposeSharedCoachPlayer();
});

describe("CoachPlayer lifecycle", () => {
    it("creates and resumes the AudioContext lazily on the first play", () => {
        resetState();
        const store = useCoachStore();
        const player = getSharedCoachPlayer();
        // No song, no gesture: nothing is created.
        store.play();
        expect(contextInstances).toHaveLength(0);
        expect(timers.created).toBe(0);

        store.loadDemo("demo-folk-pop-strum");
        store.play();
        expect(contextInstances).toHaveLength(1);
        expect(resumeCalls).toBeGreaterThanOrEqual(1);
        expect(timers.created).toBe(1);
        expect(timers.cleared).toBe(0);

        store.stop();
        expect(timers.cleared).toBe(1);
        void player;
    });

    it("rapid play/pause/stop toggling never double-schedules audio", () => {
        resetState();
        const store = useCoachStore();
        store.loadDemo("demo-folk-pop-strum");

        const player = getSharedCoachPlayer();
        expect(player).toBeInstanceOf(CoachPlayer);

        store.play();
        store.play(); // no-op while playing
        store.pause();
        store.play(); // resume restarts exactly one scheduler
        store.stop();
        store.play(); // stopped -> fresh start
        store.stop();

        // Every scheduler start owns exactly one polling interval and every
        // stop/dispose releases it: no timer, no double audio source.
        expect(timers.created).toBe(timers.cleared);
        expect(timers.created).toBeGreaterThanOrEqual(3);
        expect(contextInstances).toHaveLength(1);
        expect(store.state.playState).toBe("stopped");
        expect(store.state.cursor).toBeNull();
    });

    it("switching songs while playing stops the previous scheduler without leaking", () => {
        resetState();
        const store = useCoachStore();
        getSharedCoachPlayer();
        store.loadDemo("demo-folk-pop-strum");
        store.play();
        expect(timers.created).toBe(1);

        // Switching songs mid-play must stop audio before loading the new one.
        store.loadDemo("demo-melancholic-arpeggio");
        expect(timers.cleared).toBe(1);
        expect(store.state.playState).toBe("stopped");

        store.play();
        expect(timers.created).toBe(2);
        expect(timers.cleared).toBe(1);
        store.stop();
        expect(timers.created).toBe(timers.cleared);
        expect(contextInstances).toHaveLength(1);
    });

    it("dispose releases the scheduler, mixer watches and detaches from the store", () => {
        resetState();
        const store = useCoachStore();
        store.loadDemo("demo-folk-pop-strum");
        const player = getSharedCoachPlayer();
        store.play();
        expect(timers.created).toBe(1);

        disposeSharedCoachPlayer();
        expect(timers.cleared).toBe(1);
        // The player no longer reacts to store changes.
        store.setBpm(150);
        expect(timers.created).toBe(1);
        expect(timers.cleared).toBe(1);
        void player;
    });
});
