import { describe, expect, it } from "vitest";
import type { AudioBufferLike, AudioContextLike, GainNodeLike } from "./webAudioTypes.ts";
import { KarplusStrongSynth, midiToFrequency } from "./KarplusStrongSynth.ts";

/**
 * Regression guard for the 1st-string high register: the synth renders
 * Karplus-Strong OFFLINE into a Float32Array and writes it into an AudioBuffer
 * (never a live DelayNode feedback loop, which has a hard 128-sample minimum
 * delay that would flatten high notes). These tests capture the rendered
 * buffer and assert the actual oscillation period matches E4/G4/A4.
 */
interface CapturedBuffer extends AudioBufferLike {
    frames: number;
    channels: Float32Array[];
}

function createRecordingAudioContext(sampleRate = 48000): AudioContextLike & { buffers: CapturedBuffer[] } {
    const buffers: CapturedBuffer[] = [];
    const context = {
        currentTime: 100,
        sampleRate,
        destination: { connect: () => {} },
        resume: () => Promise.resolve(),
        createGain: (): GainNodeLike => ({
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
        createBuffer: (_channels: number, frames: number, rate: number): AudioBufferLike => {
            const channels = [new Float32Array(frames)];
            const buffer: CapturedBuffer = {
                frames,
                channels,
                getChannelData: (index: number) => channels[index] ?? channels[0],
                copyToChannel: (source: Float32Array, channel: number) => {
                    channels[channel]?.set(source);
                },
            };
            buffers.push(buffer);
            return buffer;
        },
        createBufferSource: () => ({
            buffer: null,
            onended: null,
            connect: () => {},
            disconnect: () => {},
            start: () => {},
            stop: () => {},
        }),
        buffers,
    };
    return context as unknown as AudioContextLike & { buffers: CapturedBuffer[] };
}

/** Dominant period via normalized autocorrelation peak over the stable mid part of the decay. */
function dominantPeriod(data: Float32Array, expectedPeriod: number): number {
    const start = Math.floor(data.length * 0.2);
    const end = Math.floor(data.length * 0.8);
    const window = data.subarray(start, end);
    const minLag = Math.max(2, Math.round(expectedPeriod) - 6);
    const maxLag = Math.min(Math.floor(window.length / 2), Math.round(expectedPeriod) + 6);
    let bestLag = expectedPeriod;
    let bestScore = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
        let sum = 0;
        let energy = 0;
        let laggedEnergy = 0;
        for (let i = 0; i + lag < window.length; i++) {
            sum += window[i] * window[i + lag];
            energy += window[i] * window[i];
            laggedEnergy += window[i + lag] * window[i + lag];
        }
        // Normalized autocorrelation: the amplitude decay must not bias the
        // peak towards shorter lags.
        const score = sum / Math.max(1e-12, Math.sqrt(energy * laggedEnergy));
        if (score > bestScore) {
            bestScore = score;
            bestLag = lag;
        }
    }
    return bestLag;
}

const HIGH_NOTES = [
    { name: "E4", midi: 64 },
    { name: "G4", midi: 67 },
    { name: "A4", midi: 69 },
] as const;

describe("KarplusStrongSynth high-register pitch accuracy", () => {
    for (const note of HIGH_NOTES) {
        it(`renders ${note.name} (${note.midi}) with accurate pitch and full buffer length`, () => {
            const context = createRecordingAudioContext();
            const synth = new KarplusStrongSynth(context);
            const frequency = midiToFrequency(note.midi);
            const duration = 1.2;
            synth.schedulePluck({ frequency, when: context.currentTime, duration, velocity: 0.8 });

            expect(context.buffers).toHaveLength(1);
            const buffer = context.buffers[0];
            const data = buffer.channels[0];

            // Offline synthesis: buffer covers the requested duration plus tail.
            expect(buffer.frames).toBeGreaterThanOrEqual(Math.floor(context.sampleRate * duration));
            const expectedPeriod = context.sampleRate / frequency;

            // Peak must be sharp (a real periodic waveform, not noise mush).
            const period = dominantPeriod(data, expectedPeriod);
            const measuredFrequency = context.sampleRate / period;
            const cents = 1200 * Math.log2(measuredFrequency / frequency);
            expect(Math.abs(cents)).toBeLessThan(10);
        });
    }

    it("rounds the delay line period, not the frequency, for A4 at 48kHz", () => {
        // 48000 / 440 = 109.09 -> period 109 samples = 440.37Hz (~1.4 cents).
        const context = createRecordingAudioContext();
        const synth = new KarplusStrongSynth(context);
        synth.schedulePluck({ frequency: midiToFrequency(69), when: context.currentTime, duration: 1.0 });
        const expectedPeriod = Math.round(context.sampleRate / 440);
        expect(dominantPeriod(context.buffers[0].channels[0], expectedPeriod)).toBe(expectedPeriod);
    });
});
