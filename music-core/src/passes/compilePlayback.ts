import type { RhythmAction, RhythmPattern, SongIR, TabNoteEvent, TimeSignature } from "../ir/types.ts";
import { barBeats, barTimeSignature, lowerBarToTab, resolvePatternForBar } from "./lowerToTab.ts";

export type ClickKind = "accent" | "beat" | "subdivision";

export interface ClickEvent {
    /** Global beat offset from the start of the song. */
    beat: number;
    barIndex: number;
    beatInBar: number;
    kind: ClickKind;
    subdivisionIndex: number;
}

export type GuitarEventType = "strum" | "pluck" | "mute";

export interface GuitarNote {
    string: 1 | 2 | 3 | 4 | 5 | 6;
    fret: number | "x";
    /** Sounding MIDI note (tuning + fret + capo); omitted for dead/muted notes. */
    midi?: number;
}

export interface GuitarEvent {
    /** Global beat offset from the start of the song. */
    beat: number;
    barIndex: number;
    stepIndex: number;
    type: GuitarEventType;
    direction?: "down" | "up";
    accent?: "heavy" | "normal" | "light";
    finger?: "p" | "i" | "m" | "a";
    midiNotes: number[];
    notes: GuitarNote[];
    /** Stagger between adjacent strings in seconds (0 for plucks / mutes). */
    strumSpreadSec: number;
    /** MIDI velocity 0..1. */
    velocity: number;
    durationBeats: number;
}

export interface TimelineBar {
    index: number;
    startBeat: number;
    beats: number;
    timeSignature: TimeSignature;
    patternId: string;
    subdivisionPerBeat: 2 | 3 | 4;
}

export interface PlaybackTimeline {
    bpm: number;
    capo: number;
    tuning: [number, number, number, number, number, number];
    totalBeats: number;
    bars: TimelineBar[];
    clickEvents: ClickEvent[];
    guitarEvents: GuitarEvent[];
}

export interface CompilePlaybackOptions {
    beginnerSimplify?: boolean;
    pattern?: RhythmPattern;
    /** Override the subdivision click resolution (defaults to the pattern's subdivisionPerBeat). */
    clickSubdivisionPerBeat?: 2 | 3 | 4;
}

const STRUM_SPREAD_SEC = {
    heavyDown: 0.022,
    lightDown: 0.016,
    up: 0.014,
};

function strumSpread(action: Extract<RhythmAction, { kind: "strum" }>): number {
    if (action.direction === "up") return STRUM_SPREAD_SEC.up;
    return action.accent === "heavy" ? STRUM_SPREAD_SEC.heavyDown : STRUM_SPREAD_SEC.lightDown;
}

function strumVelocity(action: Extract<RhythmAction, { kind: "strum" }>): number {
    const base = action.accent === "heavy" ? 1 : action.accent === "light" ? 0.65 : 0.85;
    return action.direction === "up" ? Math.round(base * 0.75 * 100) / 100 : base;
}

/** Sounding MIDI pitch: tuning is ordered [s6..s1] low->high, indexed by (6 - string). */
export function soundingMidi(
    tuning: [number, number, number, number, number, number],
    string: 1 | 2 | 3 | 4 | 5 | 6,
    fret: number,
    capo: number,
): number {
    return tuning[6 - string] + fret + capo;
}

function groupStartingNotes(notes: TabNoteEvent[], beatOffset: number): TabNoteEvent[] {
    return notes.filter((n) => Math.abs(n.beatOffset - beatOffset) < 1e-6);
}

function toGuitarNote(
    note: TabNoteEvent,
    tuning: [number, number, number, number, number, number],
    capo: number,
): GuitarNote {
    if (note.fret === "x") {
        return { string: note.string, fret: "x" };
    }
    return {
        string: note.string,
        fret: note.fret,
        midi: soundingMidi(tuning, note.string, note.fret, capo),
    };
}

function defaultVelocity(action: RhythmAction): number {
    switch (action.kind) {
        case "strum":
            return strumVelocity(action);
        case "pluck":
            return 0.75;
        case "mute":
            return 0.6;
        default:
            return 0.5;
    }
}

export function compilePlayback(song: SongIR, options: CompilePlaybackOptions = {}): PlaybackTimeline {
    const tuning = song.meta.tuning;
    const capo = song.meta.capo;
    const clickEvents: ClickEvent[] = [];
    const guitarEvents: GuitarEvent[] = [];
    const bars: TimelineBar[] = [];
    let cursorBeat = 0;

    for (const section of song.sections) {
        for (const bar of section.bars) {
            const ts = barTimeSignature(bar, song);
            const barBeatsValue = barBeats(bar, song);
            const pattern = resolvePatternForBar(song, bar, options);
            const lowered = lowerBarToTab(bar, song, options);
            const startBeat = cursorBeat;

            bars.push({
                index: bar.index,
                startBeat,
                beats: barBeatsValue,
                timeSignature: ts,
                patternId: pattern.id,
                subdivisionPerBeat: pattern.subdivisionPerBeat,
            });

            // Clicks: every beat, plus subdivision ticks inside each beat.
            const clickSub = options.clickSubdivisionPerBeat ?? pattern.subdivisionPerBeat;
            for (let beatInBar = 0; beatInBar < barBeatsValue; beatInBar++) {
                const beat = startBeat + beatInBar;
                clickEvents.push({
                    beat,
                    barIndex: bar.index,
                    beatInBar,
                    kind: beatInBar === 0 ? "accent" : "beat",
                    subdivisionIndex: 0,
                });
                for (let sub = 1; sub < clickSub; sub++) {
                    clickEvents.push({
                        beat: startBeat + beatInBar + sub / clickSub,
                        barIndex: bar.index,
                        beatInBar,
                        kind: "subdivision",
                        subdivisionIndex: sub,
                    });
                }
            }

            // Guitar events mirror the pattern steps that actually sound.
            const stepDuration = lowered.stepDurationBeats;
            pattern.steps.forEach((action, stepIndex) => {
                const beatOffset = Math.round(stepIndex * stepDuration * 1e6) / 1e6;
                if (beatOffset >= barBeatsValue - 1e-9) {
                    return;
                }
                if (action.kind === "rest" || action.kind === "sustain") {
                    return;
                }
                const starting = groupStartingNotes(lowered.notes, beatOffset);
                if (starting.length === 0) {
                    return;
                }
                const notes = starting.map((n) => toGuitarNote(n, tuning, capo));
                const midiNotes = notes
                    .filter((n): n is GuitarNote & { midi: number } => n.midi !== undefined)
                    .map((n) => n.midi)
                    .sort((a, b) => a - b);

                let type: GuitarEventType;
                let direction: "down" | "up" | undefined;
                let accent: "heavy" | "normal" | "light" | undefined;
                let finger: "p" | "i" | "m" | "a" | undefined;
                let spread = 0;

                if (action.kind === "strum") {
                    type = "strum";
                    direction = action.direction;
                    accent = action.accent;
                    spread = strumSpread(action);
                } else if (action.kind === "pluck") {
                    type = "pluck";
                    finger = action.finger;
                } else {
                    type = "mute";
                    direction = action.direction;
                }

                const durationBeats = Math.max(...starting.map((n) => n.durationBeats));
                guitarEvents.push({
                    beat: startBeat + beatOffset,
                    barIndex: bar.index,
                    stepIndex,
                    type,
                    ...(direction ? { direction } : {}),
                    ...(accent ? { accent } : {}),
                    ...(finger ? { finger } : {}),
                    midiNotes,
                    notes,
                    strumSpreadSec: spread,
                    velocity: defaultVelocity(action),
                    durationBeats: Math.round(durationBeats * 1e6) / 1e6,
                });
            });

            cursorBeat += barBeatsValue;
        }
    }

    clickEvents.sort((a, b) => a.beat - b.beat);
    guitarEvents.sort((a, b) => a.beat - b.beat || a.stepIndex - b.stepIndex);

    return {
        bpm: song.meta.bpm,
        capo,
        tuning,
        totalBeats: cursorBeat,
        bars,
        clickEvents,
        guitarEvents,
    };
}

export class PlaybackCompiler {
    static compile(song: SongIR, options: CompilePlaybackOptions = {}): PlaybackTimeline {
        return compilePlayback(song, options);
    }
}
