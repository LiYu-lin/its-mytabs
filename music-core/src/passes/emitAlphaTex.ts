import type { BarIR, RhythmPattern, SongIR, TabNoteEvent, TimeSignature } from "../ir/types.ts";
import { barBeats, barTimeSignature, lowerBarToTab, resolvePatternForBar, type LowerToTabOptions } from "./lowerToTab.ts";

export interface AlphaTexOptions extends LowerToTabOptions {
    /** Emit the chord annotation on the beat where the chord starts. Default true. */
    includeChords?: boolean;
    /** Emit `\section "..."` bar metadata for section starts. Default true. */
    includeSections?: boolean;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function midiToAlphaTexTuningName(midi: number): string {
    const rounded = Math.round(midi);
    const pc = ((rounded % 12) + 12) % 12;
    const octave = Math.floor(rounded / 12) - 1;
    return `${NOTE_NAMES[pc]}${octave}`;
}

function quote(text: string): string {
    return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
}

function durationToken(pattern: RhythmPattern): string {
    switch (pattern.subdivisionPerBeat) {
        case 2:
            return ":8";
        case 3:
            return ":8{tu 3}";
        case 4:
            return ":16";
        default:
            return ":8";
    }
}

/** alphaTex string numbers run 1 = low E (6th) … 6 = high E (1st); IR is 1 = high E. */
function alphaTexString(irString: 1 | 2 | 3 | 4 | 5 | 6): number {
    return 7 - irString;
}

function formatNoteForAlphaTex(note: TabNoteEvent): string {
    const str = alphaTexString(note.string);
    if (note.fret === "x") {
        return `x.${str}`;
    }
    return `${note.fret}.${str}`;
}

function noteCoversStep(note: TabNoteEvent, stepOffset: number): boolean {
    const start = note.beatOffset;
    const end = note.beatOffset + note.durationBeats;
    return stepOffset >= start - 1e-9 && stepOffset < end - 1e-9;
}

function emitBar(
    song: SongIR,
    sectionName: string | undefined,
    bar: BarIR,
    options: AlphaTexOptions,
    lines: string[],
    prevTimeSignature?: TimeSignature,
): void {
    const ts = barTimeSignature(bar, song);
    const beats = barBeats(bar, song);
    const pattern = resolvePatternForBar(song, bar, options);
    const lowered = lowerBarToTab(bar, song, options);
    const stepDuration = lowered.stepDurationBeats;
    const token = durationToken(pattern);
    const includeChords = options.includeChords !== false;

    if (sectionName) {
        lines.push(`\\section ${quote(sectionName)}`);
    }
    // Only re-emit \ts when the time signature actually changes; repeating it
    // on every bar stacks redundant text on the first beat of each bar.
    if (!prevTimeSignature || ts.numerator !== prevTimeSignature.numerator || ts.denominator !== prevTimeSignature.denominator) {
        lines.push(`\\ts (${ts.numerator} ${ts.denominator})`);
    }

    const chordAtBeat = new Map<number, string>();
    for (const chord of bar.chords) {
        const name = `${chord.root}${chord.quality}${chord.bass ? `/${chord.bass}` : ""}`;
        chordAtBeat.set(Math.round(chord.beatOffset * 1e6) / 1e6, name);
    }
    const emittedChordBeats = new Set<number>();

    const chordAnnotationFor = (stepIndex: number, beatOffset: number): string => {
        if (!includeChords) return "";
        const exact = chordAtBeat.get(beatOffset);
        if (exact) {
            emittedChordBeats.add(beatOffset);
            return `{ch ${quote(exact)}}`;
        }
        // Attach a chord that falls on a non-step boundary (or a step with no attack) to this beat.
        for (const chord of bar.chords) {
            const rounded = Math.round(chord.beatOffset * 1e6) / 1e6;
            if (!emittedChordBeats.has(rounded) && chord.beatOffset <= beatOffset + 1e-9) {
                emittedChordBeats.add(rounded);
                return `{ch ${quote(`${chord.root}${chord.quality}${chord.bass ? `/${chord.bass}` : ""}`)}}`;
            }
        }
        return "";
    };

    const totalSteps = Math.max(pattern.steps.length, Math.ceil(beats / stepDuration - 1e-9));
    for (let stepIndex = 0; stepIndex < totalSteps; stepIndex++) {
        const beatOffset = Math.round(stepIndex * stepDuration * 1e6) / 1e6;
        if (beatOffset >= beats - 1e-9) {
            break;
        }
        const starting = lowered.notes.filter((n) => Math.abs(n.beatOffset - beatOffset) < 1e-6);
        const sustaining = lowered.notes.filter((n) => !starting.includes(n) && noteCoversStep(n, beatOffset));

        if (starting.length > 0) {
            // Mute events are emitted as dead notes (x) — alphaTex only allows `x` with a string or a bare `x`.
            const dead = starting.some((n) => n.fret === "x");
            if (dead) {
                const deadNotes = starting.filter((n) => n.fret === "x");
                const notesText = deadNotes.map((n) => formatNoteForAlphaTex(n)).join(" ");
                const ch = chordAnnotationFor(stepIndex, beatOffset);
                lines.push(`${token} (${notesText})${ch}`);
            } else {
                const notesText = starting
                    .slice()
                    .sort((a, b) => a.string - b.string)
                    .map((n) => formatNoteForAlphaTex(n))
                    .join(" ");
                const ch = chordAnnotationFor(stepIndex, beatOffset);
                lines.push(`${token} (${notesText})${ch}`);
            }
            continue;
        }

        if (sustaining.length > 0) {
            const tieNotes = sustaining
                .slice()
                .sort((a, b) => a.string - b.string)
                .map((n) => `-.${alphaTexString(n.string)}`)
                .join(" ");
            lines.push(`${token} (${tieNotes})`);
            continue;
        }

        const ch = chordAnnotationFor(stepIndex, beatOffset);
        lines.push(`${token} r${ch}`);
    }

    lines.push("|");
}

export function emitAlphaTex(song: SongIR, options: AlphaTexOptions = {}): string {
    const lines: string[] = [];
    const meta = song.meta;
    lines.push(`\\title ${quote(meta.title)}`);
    lines.push(`\\artist ${quote(meta.artist)}`);
    lines.push(`\\tempo ${Math.round(meta.bpm)}`);
    lines.push(`\\capo ${meta.capo}`);
    // meta.tuning is MIDI low->high (s6..s1); alphaTex tuning list is s1..s6 (high->low).
    const tuningList = [5, 4, 3, 2, 1, 0].map((idx) => midiToAlphaTexTuningName(meta.tuning[idx]));
    lines.push(`\\tuning (${tuningList.join(" ")})`);
    lines.push(`\\ts (${meta.timeSignature.numerator} ${meta.timeSignature.denominator})`);

    let prevTs: TimeSignature | undefined = meta.timeSignature;
    for (const section of song.sections) {
        let first = true;
        for (const bar of section.bars) {
            const sectionName = first && options.includeSections !== false ? section.name : undefined;
            emitBar(song, sectionName, bar, options, lines, prevTs);
            prevTs = barTimeSignature(bar, song);
            first = false;
        }
    }

    return lines.join("\n") + "\n";
}

export class AlphaTexEmitter {
    static emit(song: SongIR, options: AlphaTexOptions = {}): string {
        return emitAlphaTex(song, options);
    }
}
