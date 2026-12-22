import { describe, expect, it } from "vitest";
import type { AlphaTabApiLike, AlphaTabPositionArgs, AlphaTabScoreLike, AlphaTabTrackLike, BridgeBarInfo, EventEmitterLike } from "./AlphaTabCoachBridge.ts";
import { AlphaTabCoachBridge, extractScoreDTO, findMasterBarIndex, isPercussionTrack, pickMelodyStaff } from "./AlphaTabCoachBridge.ts";

function makeEmitter<T>(): EventEmitterLike<T> & { emit: (value: T) => void; handlers: Array<(arg: T) => void> } {
    const handlers: Array<(arg: T) => void> = [];
    return {
        handlers,
        on: (handler) => {
            handlers.push(handler);
            return () => {
                const index = handlers.indexOf(handler);
                if (index >= 0) handlers.splice(index, 1);
            };
        },
        off: (handler) => {
            const index = handlers.indexOf(handler);
            if (index >= 0) handlers.splice(index, 1);
        },
        emit: (value) => {
            for (const handler of [...handlers]) handler(value);
        },
    };
}

function makeScore(): AlphaTabScoreLike {
    const chords = new Map([
        ["c0", { name: "Em" }],
        ["c15", { name: "C" }],
        ["c30", { name: "G" }],
    ]);
    const guitarTrack: AlphaTabTrackLike = {
        index: 0,
        name: "Guitar",
        playbackInfo: { program: 29 },
        staves: [
            {
                capo: 2,
                tuning: [64, 59, 55, 50, 45, 40],
                chords,
                bars: [
                    {
                        voices: [
                            {
                                beats: [
                                    { absolutePlaybackStart: 0, chordId: "c0" },
                                    { absolutePlaybackStart: 960, chordId: "c15" },
                                    { absolutePlaybackStart: 1920 },
                                    { absolutePlaybackStart: 2880 },
                                ],
                            },
                        ],
                    },
                    { voices: [{ beats: [{ absolutePlaybackStart: 3840, chordId: "c30" }, { absolutePlaybackStart: 4800 }] }] },
                    { voices: [{ beats: [{ absolutePlaybackStart: 7680 }] }] },
                    { voices: [{ beats: [{ absolutePlaybackStart: 11520 }] }] },
                ],
            },
        ],
    };
    const drumTrack: AlphaTabTrackLike = {
        index: 1,
        name: "Drums",
        isPercussion: true,
        playbackInfo: { program: 0 },
        staves: [],
    };
    return {
        title: "Native GP Song",
        artist: "GPer",
        tempo: 96,
        masterBars: [
            { index: 0, start: 0, timeSignatureNumerator: 4, timeSignatureDenominator: 4 },
            { index: 1, start: 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4 },
            { index: 2, start: 7680, timeSignatureNumerator: 4, timeSignatureDenominator: 4 },
            { index: 3, start: 11520, timeSignatureNumerator: 4, timeSignatureDenominator: 4, section: { text: "Chorus" } },
        ],
        tracks: [guitarTrack, drumTrack],
    };
}

function makeApi(score: AlphaTabScoreLike) {
    const positionChanged = makeEmitter<AlphaTabPositionArgs>();
    const volumeCalls: Array<{ tracks: number[]; volume: number }> = [];
    const api: AlphaTabApiLike = {
        score,
        playerPositionChanged: positionChanged,
        playbackSpeed: 1,
        metronomeVolume: 0,
        isLooping: true,
        changeTrackVolume: (tracks, volume) => {
            volumeCalls.push({ tracks: tracks.map((track) => track.index), volume });
        },
    };
    return { api, positionChanged, volumeCalls };
}

describe("alphaTab score extraction", () => {
    it("maps Score fields into the music-core DTO", () => {
        const dto = extractScoreDTO(makeScore());
        expect(dto.title).toBe("Native GP Song");
        expect(dto.artist).toBe("GPer");
        expect(dto.tempo).toBe(96);
        expect(dto.capo).toBe(2);
        // alphaTab tunings are high->low; SongIR wants low->high.
        expect(dto.tuning).toEqual([40, 45, 50, 55, 59, 64]);
        expect(dto.masterBars).toHaveLength(4);
        expect(dto.masterBars![3].section).toEqual({ text: "Chorus" });
        expect(dto.bars?.[0].beats?.[0]).toEqual({ chord: "Em", beatOffset: 0 });
        expect(dto.bars?.[0].beats?.[1]).toEqual({ chord: "C", beatOffset: 1 });
        expect(dto.bars?.[1].beats?.[0]).toEqual({ chord: "G", beatOffset: 0 });
    });

    it("prefers non-percussion stringed staves", () => {
        const score = makeScore();
        expect(isPercussionTrack(score.tracks[1])).toBe(true);
        expect(isPercussionTrack(score.tracks[0])).toBe(false);
        expect(pickMelodyStaff(score)?.capo).toBe(2);
    });

    it("locates the master bar for arbitrary tick positions", () => {
        const masterBars = makeScore().masterBars;
        expect(findMasterBarIndex(masterBars, 0)).toBe(0);
        expect(findMasterBarIndex(masterBars, 3839)).toBe(0);
        expect(findMasterBarIndex(masterBars, 3840)).toBe(1);
        expect(findMasterBarIndex(masterBars, 99999)).toBe(3);
    });
});

describe("AlphaTabCoachBridge", () => {
    it("builds a SongIR and identifies guitar tracks from the live score", () => {
        const { api } = makeApi(makeScore());
        const bridge = new AlphaTabCoachBridge(api);
        expect(bridge.songIR.meta.title).toBe("Native GP Song");
        expect(bridge.songIR.meta.capo).toBe(2);
        expect(bridge.songIR.meta.bpm).toBe(96);
        expect(bridge.songIR.meta.tuning).toEqual([40, 45, 50, 55, 59, 64]);
        expect(bridge.songIR.sections.map((section) => section.name)).toEqual(["Section 1", "Chorus"]);
        expect(bridge.songIR.sections[0].bars[0].chords.map((chord) => chord.raw)).toEqual(["Em", "C"]);
        expect(bridge.guitarTracks.map((track) => track.index)).toEqual([0]);
    });

    it("drives Speed Trainer playbackSpeed at loop wrap", () => {
        const { api, positionChanged } = makeApi(makeScore());
        const changes: BridgeBarInfo[] = [];
        const bridge = new AlphaTabCoachBridge(api, {
            loopStartBar: 0,
            loopEndBar: 1,
            bpm: 96,
            speedTrainer: { enabled: true, startBpm: 96, targetBpm: 100, stepBpm: 4, loopsPerStep: 1 },
            onBarChange: (info) => changes.push(info),
        });
        bridge.attach();

        positionChanged.emit({ currentTick: 0 });
        positionChanged.emit({ currentTick: 4000 }); // bar 1
        positionChanged.emit({ currentTick: 9000 }); // bar 2 (outside loop)
        positionChanged.emit({ currentTick: 14000 }); // bar 3 (outside loop)
        expect(api.playbackSpeed).toBe(1);

        positionChanged.emit({ currentTick: 100 }); // wrap back to bar 0
        expect(api.playbackSpeed).toBeCloseTo(100 / 96, 6);
        expect(bridge.engineState.currentBpm).toBe(100);
        expect(bridge.engineState.loopCount).toBe(1);
        const last = changes.at(-1)!;
        expect(last.barIndex).toBe(0);
        expect(last.loopCount).toBe(1);
        expect(last.currentBpm).toBe(100);
    });

    it("toggles guitar track volume for Mute-Drop while keeping the metronome", () => {
        const { api, positionChanged, volumeCalls } = makeApi(makeScore());
        const bridge = new AlphaTabCoachBridge(api, {
            loopStartBar: 0,
            loopEndBar: 3,
            bpm: 100,
            muteDrop: { enabled: true, playBars: 1, muteBars: 1 },
            guitarVolume: 1,
            metronomeVolume: 0.5,
        });
        bridge.attach();
        expect(api.metronomeVolume).toBe(0.5);

        const emitBar = (bar: number, isSeek = false) => positionChanged.emit({ currentTick: bar * 3840 + 10, isSeek });

        emitBar(0);
        expect(volumeCalls).toEqual([{ tracks: [0], volume: 1 }]);
        emitBar(1);
        expect(volumeCalls.at(-1)).toEqual({ tracks: [0], volume: 0 });
        expect(bridge.engineState.isGapMuted).toBe(true);
        emitBar(2);
        expect(volumeCalls.at(-1)).toEqual({ tracks: [0], volume: 1 });
        emitBar(3);
        expect(volumeCalls.at(-1)).toEqual({ tracks: [0], volume: 0 });
        emitBar(0); // loop wrap
        expect(volumeCalls.at(-1)).toEqual({ tracks: [0], volume: 1 });

        // Repeated events inside the same bar do not re-issue volume calls.
        const before = volumeCalls.length;
        positionChanged.emit({ currentTick: 2000 });
        expect(volumeCalls.length).toBe(before);
        // The percussion track is never touched.
        expect(volumeCalls.every((call) => call.tracks.every((index) => index === 0))).toBe(true);
    });

    it("resyncs on seeks and reports bar changes to the chart", () => {
        const { api, positionChanged } = makeApi(makeScore());
        const changes: BridgeBarInfo[] = [];
        const bridge = new AlphaTabCoachBridge(api, {
            loopStartBar: 0,
            loopEndBar: 3,
            bpm: 100,
            onBarChange: (info) => changes.push(info),
        });
        bridge.attach();
        positionChanged.emit({ currentTick: 0 });
        positionChanged.emit({ currentTick: 8000, isSeek: true });

        expect(changes.at(-1)!.barIndex).toBe(2);
        expect(bridge.engineState.barIndex).toBe(2);
        expect(bridge.engineState.loopCount).toBe(0);

        bridge.seekToBar(1);
        expect(bridge.engineState.barIndex).toBe(1);
        expect(changes.at(-1)!.barIndex).toBe(1);
    });

    it("detaches handlers and ignores duplicate attach calls", () => {
        const { api, positionChanged, volumeCalls } = makeApi(makeScore());
        const bridge = new AlphaTabCoachBridge(api, { loopStartBar: 0, loopEndBar: 3 });
        bridge.attach();
        expect(positionChanged.handlers).toHaveLength(1);
        bridge.attach();
        expect(positionChanged.handlers).toHaveLength(1);

        bridge.detach();
        expect(positionChanged.handlers).toHaveLength(0);
        positionChanged.emit({ currentTick: 9000 });
        expect(volumeCalls).toHaveLength(0);
    });

    it("clamps out-of-range seek targets into the loop", () => {
        const { api } = makeApi(makeScore());
        const bridge = new AlphaTabCoachBridge(api, { loopStartBar: 1, loopEndBar: 2 });
        bridge.seekToBar(99);
        expect(bridge.engineState.barIndex).toBe(2);
        bridge.seekToBar(-5);
        expect(bridge.engineState.barIndex).toBe(1);
    });
});
