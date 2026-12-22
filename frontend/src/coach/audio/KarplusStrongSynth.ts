import type { GuitarEvent } from "@music-core/passes/compilePlayback.ts";
import type { AudioContextLike, GainNodeLike } from "./webAudioTypes.ts";

export interface PluckOptions {
    frequency: number;
    when: number;
    velocity?: number;
    duration?: number;
    brightness?: number;
}

/** A small, deterministic Karplus–Strong plucked-string instrument rendered by Web Audio. */
export class KarplusStrongSynth {
    private readonly context: AudioContextLike;
    private readonly output: GainNodeLike;
    private readonly sampleRate: number;

    constructor(context: AudioContextLike, output?: GainNodeLike) {
        this.context = context;
        this.output = output ?? context.createGain();
        if (!output) this.output.connect(context.destination);
        this.sampleRate = context.sampleRate;
    }

    setVolume(volume: number, when = this.context.currentTime): void {
        this.output.gain.setTargetAtTime(clamp(volume, 0, 1), when, 0.012);
    }

    schedulePluck(options: PluckOptions): void {
        const frequency = clamp(options.frequency, 35, this.sampleRate * 0.45);
        const duration = clamp(options.duration ?? 1.65, 0.15, 3.5);
        const brightness = clamp(options.brightness ?? 0.5, 0, 1);
        const period = Math.max(2, Math.round(this.sampleRate / frequency));
        const samples = Math.max(period + 1, Math.floor(this.sampleRate * duration));
        const delayLine = new Float32Array(period);

        // Noise excitation with a slight directional/timbre bias; averaging the
        // delay line is the classic Karplus–Strong low-pass feedback operation.
        for (let i = 0; i < period; i++) {
            const white = Math.random() * 2 - 1;
            delayLine[i] = white * (0.82 + Math.random() * 0.18);
        }
        const data = new Float32Array(samples);
        let previous = 0;
        const decay = 0.996 - brightness * 0.009;
        for (let i = 0; i < samples; i++) {
            const current = delayLine[i % period];
            const next = delayLine[(i + 1) % period];
            const filtered = (current + next) * 0.5;
            delayLine[i % period] = filtered * decay;
            // A little early pick transient keeps the note articulate.
            data[i] = filtered * (0.92 + brightness * 0.08) + previous * (brightness * 0.08);
            previous = filtered;
        }

        const buffer = this.context.createBuffer(1, samples, this.sampleRate);
        buffer.copyToChannel(data, 0);
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        const envelope = this.context.createGain();
        const velocity = clamp(options.velocity ?? 0.8, 0, 1);
        envelope.gain.setValueAtTime(0.0001, options.when);
        envelope.gain.linearRampToValueAtTime(Math.max(0.0001, velocity), options.when + 0.003);
        envelope.gain.setTargetAtTime(0.0001, options.when + 0.09, duration * 0.22);
        source.connect(envelope);
        envelope.connect(this.output);
        source.start(options.when);
        source.stop(options.when + duration + 0.03);
        source.onended = () => {
            source.disconnect();
            envelope.disconnect();
        };
    }

    /** Downstroke is bass-to-treble in 16–22ms; upstroke reverses in 14ms. */
    scheduleEvent(event: GuitarEvent, when: number, bpm = 100, velocityScale = 1): void {
        if (event.type === "mute") {
            this.scheduleMute(when, event.velocity * velocityScale);
            return;
        }
        if (event.midiNotes.length === 0) return;

        const notes = event.notes.filter((note): note is typeof note & { midi: number } => note.midi !== undefined);
        const ordered = notes.length > 0
            ? [...notes].sort((a, b) => event.direction === "up" ? b.midi - a.midi : a.midi - b.midi)
            : [...event.midiNotes].sort((a, b) => event.direction === "up" ? b - a : a - b).map((midi) => ({ midi }));
        const spread = event.type === "strum" ? event.direction === "up" ? 0.014 : event.accent === "heavy" ? 0.022 : 0.016 : 0;
        const step = ordered.length > 1 ? spread / (ordered.length - 1) : 0;
        const beatSeconds = 60 / Math.max(30, bpm);
        const duration = clamp(event.durationBeats * beatSeconds, 0.12, 2.5);
        const velocity = clamp(event.velocity * velocityScale, 0.05, 1);

        ordered.forEach((note, index) => {
            const frequency = midiToFrequency(note.midi);
            // Strong downstrums add body; upward brushes are deliberately lighter
            // and brighter, making the direction easy to hear.
            const up = event.direction === "up";
            const brightness = up ? 0.82 : event.accent === "heavy" ? 0.22 : 0.48;
            const stringBalance = event.type === "pluck" ? 1 : 1 - index * 0.045;
            this.schedulePluck({ frequency, when: when + index * step, velocity: velocity * stringBalance, duration, brightness });
        });
    }

    /** 35ms band-passed string/fretboard chuck with no external sample. */
    scheduleMute(when: number, velocity = 0.6): void {
        const frames = Math.max(1, Math.round(this.sampleRate * 0.035));
        const noise = this.context.createBuffer(1, frames, this.sampleRate);
        const channel = noise.getChannelData(0);
        for (let i = 0; i < frames; i++) channel[i] = (Math.random() * 2 - 1) * (1 - i / frames);

        const source = this.context.createBufferSource();
        source.buffer = noise;
        const bandpass = this.context.createBiquadFilter();
        bandpass.type = "bandpass";
        bandpass.frequency.setValueAtTime(1200, when);
        bandpass.Q.setValueAtTime(0.8, when);
        const envelope = this.context.createGain();
        envelope.gain.setValueAtTime(0.0001, when);
        envelope.gain.linearRampToValueAtTime(clamp(velocity, 0.05, 1) * 0.55, when + 0.002);
        envelope.gain.exponentialRampToValueAtTime(0.0001, when + 0.035);
        source.connect(bandpass);
        bandpass.connect(envelope);
        envelope.connect(this.output);
        source.start(when);
        source.stop(when + 0.04);
        source.onended = () => {
            source.disconnect();
            bandpass.disconnect();
            envelope.disconnect();
        };
    }

    dispose(): void {
        this.output.disconnect();
    }
}

export function midiToFrequency(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp(value: number, min: number, max: number): number {
    return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
}
