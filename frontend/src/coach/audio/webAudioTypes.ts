/**
 * Structural Web Audio types: real browser AudioContext satisfies these and so
 * do unit-test doubles, keeping the coach engine free of hard DOM coupling.
 */
export interface AudioParamLike {
    value: number;
    setValueAtTime(value: number, when: number): void;
    linearRampToValueAtTime(value: number, when: number): void;
    exponentialRampToValueAtTime(value: number, when: number): void;
    setTargetAtTime(value: number, when: number, timeConstant: number): void;
}

export interface AudioNodeLike {
    connect(target: unknown): void;
    disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
    gain: AudioParamLike;
}

export interface AudioBufferLike {
    getChannelData(channel: number): Float32Array;
    copyToChannel(data: Float32Array, channel: number): void;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
    buffer: AudioBufferLike | null;
    onended: (() => void) | null;
    start(when?: number): void;
    stop(when?: number): void;
}

export interface OscillatorNodeLike extends AudioNodeLike {
    type: string;
    frequency: AudioParamLike;
    onended: (() => void) | null;
    start(when?: number): void;
    stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
    type: string;
    frequency: AudioParamLike;
    Q: AudioParamLike;
}

export interface AudioDestinationLike {
    connect(target: unknown): void;
}

export interface AudioContextLike {
    /** Writable so unit-test doubles can move the clock. */
    currentTime: number;
    readonly sampleRate: number;
    readonly destination: AudioDestinationLike;
    resume(): Promise<void> | void;
    createGain(): GainNodeLike;
    createBuffer(channels: number, frames: number, sampleRate: number): AudioBufferLike;
    createBufferSource(): AudioBufferSourceNodeLike;
    createOscillator(): OscillatorNodeLike;
    createBiquadFilter(): BiquadFilterNodeLike;
}
