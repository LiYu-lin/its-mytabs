import type { AudioBufferLike, AudioBufferSourceNodeLike, AudioContextLike, BiquadFilterNodeLike, OscillatorNodeLike } from "./webAudioTypes.ts";

/**
 * Minimal offline AudioContext double for unit tests: records every scheduled
 * source start so tests can assert exact AudioContext.currentTime timestamps
 * without any audio hardware.
 */
export interface MockAudioEvent {
    kind: "oscillator" | "buffer";
    when: number;
}

export type MockAudioContext = AudioContextLike & {
    events: MockAudioEvent[];
    createBufferSource: () => RecordingBufferSourceNode;
    createOscillator: () => RecordingOscillatorNode;
};

type RecordingBufferSourceNode = AudioBufferSourceNodeLike;
type RecordingOscillatorNode = OscillatorNodeLike;

export function createMockAudioContext(initialTime = 100): MockAudioContext {
    const events: MockAudioEvent[] = [];
    const context: MockAudioContext = {
        currentTime: initialTime,
        sampleRate: 48000,
        destination: { connect: () => {} },
        events,
        resume: () => Promise.resolve(),
        createGain: () => ({
            gain: {
                value: 1,
                setValueAtTime: () => {},
                linearRampToValueAtTime: () => {},
                exponentialRampToValueAtTime: () => {},
                setTargetAtTime: () => {},
            },
            connect: () => {},
            disconnect: () => {},
        }),
        createBuffer: (_channels: number, frames: number, _sampleRate: number) => ({
            getChannelData: () => new Float32Array(frames),
            copyToChannel: () => {},
        }),
        createBufferSource: () => ({
            buffer: null,
            onended: null,
            connect: () => {},
            disconnect: () => {},
            start: (when?: number) => {
                events.push({ kind: "buffer", when: when ?? context.currentTime });
            },
            stop: () => {},
        }),
        createOscillator: () => ({
            type: "sine",
            frequency: {
                value: 440,
                setValueAtTime: () => {},
                linearRampToValueAtTime: () => {},
                exponentialRampToValueAtTime: () => {},
                setTargetAtTime: () => {},
            },
            connect: () => {},
            disconnect: () => {},
            start: (when?: number) => {
                events.push({ kind: "oscillator", when: when ?? context.currentTime });
            },
            stop: () => {},
            onended: null,
        }),
        createBiquadFilter: () => ({
            type: "lowpass",
            frequency: {
                value: 440,
                setValueAtTime: () => {},
                linearRampToValueAtTime: () => {},
                exponentialRampToValueAtTime: () => {},
                setTargetAtTime: () => {},
            },
            Q: {
                value: 1,
                setValueAtTime: () => {},
                linearRampToValueAtTime: () => {},
                exponentialRampToValueAtTime: () => {},
                setTargetAtTime: () => {},
            },
            connect: () => {},
            disconnect: () => {},
        }),
    };
    return context;
}
