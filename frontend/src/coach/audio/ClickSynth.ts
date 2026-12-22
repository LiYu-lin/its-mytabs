import type { ClickEvent } from "@music-core/passes/compilePlayback.ts";
import type { AudioContextLike, GainNodeLike } from "./webAudioTypes.ts";

/** Crisp synthesized woodblock beats and short high-passed subdivision ticks. */
export class ClickSynth {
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
        this.output.gain.setTargetAtTime(clamp(volume, 0, 1), when, 0.01);
    }

    schedule(event: Pick<ClickEvent, "kind" | "beatInBar" | "subdivisionIndex">, when: number): void {
        if (event.kind === "subdivision") {
            this.scheduleHat(when, event.subdivisionIndex === 0 ? 0.12 : 0.17);
            return;
        }
        const accent = event.kind === "accent" || event.beatInBar === 0;
        const oscillator = this.context.createOscillator();
        const secondary = this.context.createOscillator();
        const envelope = this.context.createGain();
        const frequency = accent ? 1100 : 780;
        oscillator.type = accent ? "triangle" : "sine";
        oscillator.frequency.setValueAtTime(frequency, when);
        secondary.type = "sine";
        secondary.frequency.setValueAtTime(frequency * 2.03, when);
        const peak = accent ? 0.72 : 0.45;
        envelope.gain.setValueAtTime(0.0001, when);
        envelope.gain.linearRampToValueAtTime(peak, when + 0.0015);
        envelope.gain.exponentialRampToValueAtTime(0.0001, when + (accent ? 0.075 : 0.055));
        oscillator.connect(envelope);
        secondary.connect(envelope);
        envelope.connect(this.output);
        oscillator.start(when);
        secondary.start(when);
        oscillator.stop(when + 0.08);
        secondary.stop(when + 0.08);
        oscillator.onended = () => {
            oscillator.disconnect();
            secondary.disconnect();
            envelope.disconnect();
        };
    }

    private scheduleHat(when: number, peak: number): void {
        const frames = Math.max(1, Math.round(this.sampleRate * 0.018));
        const buffer = this.context.createBuffer(1, frames, this.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        const highpass = this.context.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.setValueAtTime(4500, when);
        const envelope = this.context.createGain();
        envelope.gain.setValueAtTime(peak, when);
        envelope.gain.exponentialRampToValueAtTime(0.0001, when + 0.018);
        source.connect(highpass);
        highpass.connect(envelope);
        envelope.connect(this.output);
        source.start(when);
        source.stop(when + 0.02);
        source.onended = () => {
            source.disconnect();
            highpass.disconnect();
            envelope.disconnect();
        };
    }

    dispose(): void {
        this.output.disconnect();
    }
}

function clamp(value: number, min: number, max: number): number {
    return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
}
