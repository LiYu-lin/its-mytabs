import type { BarIR, ChordToken, RhythmAction, RhythmPattern, SongIR, TabNoteEvent, TimeSignature } from "../ir/types.ts";
import { findRhythmPattern, getBuiltInPattern } from "../music/patterns.ts";
import { VoicingLibrary, defaultVoicingLibrary, type ChordVoicing } from "../music/voicing.ts";
import { beatsPerBarFor } from "../parsers/common.ts";

export interface LowerToTabOptions {
    beginnerSimplify?: boolean;
    pattern?: RhythmPattern;
    patternId?: string;
    voicingLibrary?: VoicingLibrary;
}

export function barTimeSignature(bar: BarIR, song: Pick<SongIR, "meta">): TimeSignature {
    return bar.timeSignature ?? song.meta.timeSignature;
}

export function barBeats(bar: BarIR, song: Pick<SongIR, "meta">): number {
    return beatsPerBarFor(barTimeSignature(bar, song));
}

export function resolvePatternForBar(
    song: Pick<SongIR, "defaultPatternId" | "customPatterns">,
    bar: BarIR,
    options: LowerToTabOptions = {},
): RhythmPattern {
    if (options.pattern) {
        return options.pattern;
    }
    if (options.patternId) {
        return findRhythmPattern(options.patternId, song.customPatterns);
    }
    if (bar.rhythmPatternId) {
        const custom = song.customPatterns?.find((p) => p.id === bar.rhythmPatternId);
        if (custom) return custom;
        const builtIn = getBuiltInPattern(bar.rhythmPatternId);
        if (builtIn) return builtIn;
    }
    return findRhythmPattern(song.defaultPatternId, song.customPatterns);
}

export function resolveChordAtBeat(bar: BarIR, beatOffset: number, barBeatsValue: number): ChordToken | undefined {
    if (bar.chords.length === 0) {
        return undefined;
    }
    const sorted = [...bar.chords].sort((a, b) => a.beatOffset - b.beatOffset);
    let active: ChordToken | undefined;
    for (const chord of sorted) {
        if (chord.beatOffset <= beatOffset + 1e-9) {
            active = chord;
        } else {
            break;
        }
    }
    return active ?? sorted[0];
}

/** IR string numbering: 1 = high E (s1), 6 = low E (s6). Voicing frets are [s6..s1]. */
function fretForString(voicing: ChordVoicing, string: 1 | 2 | 3 | 4 | 5 | 6): number {
    return voicing.frets[6 - string];
}

function allUnmutedStrings(voicing: ChordVoicing): Array<1 | 2 | 3 | 4 | 5 | 6> {
    const strings: Array<1 | 2 | 3 | 4 | 5 | 6> = [];
    for (let string = 6; string >= 1; string--) {
        if (fretForString(voicing, string as 1 | 2 | 3 | 4 | 5 | 6) !== -1) {
            strings.push(string as 1 | 2 | 3 | 4 | 5 | 6);
        }
    }
    return strings;
}

function stringsForStrum(voicing: ChordVoicing, action: Extract<RhythmAction, { kind: "strum" }>): Array<1 | 2 | 3 | 4 | 5 | 6> {
    const unmuted = allUnmutedStrings(voicing);
    if (action.strings === "bass") {
        return unmuted.includes(voicing.bassString as 1 | 2 | 3 | 4 | 5 | 6) ? [voicing.bassString as 1 | 2 | 3 | 4 | 5 | 6] : unmuted.slice(0, 1);
    }
    if (action.strings === "treble") {
        const treble = unmuted.filter((s) => s <= 3);
        return treble.length > 0 ? treble : unmuted;
    }
    return unmuted;
}

function roundBeat(value: number): number {
    return Math.round(value * 1e6) / 1e6;
}

export interface LoweredBar {
    notes: TabNoteEvent[];
    barBeats: number;
    stepDurationBeats: number;
    stepCount: number;
    pattern: RhythmPattern;
}

export function lowerBarToTab(
    bar: BarIR,
    song: Pick<SongIR, "defaultPatternId" | "customPatterns" | "meta">,
    options: LowerToTabOptions = {},
): LoweredBar {
    const pattern = resolvePatternForBar(song, bar, options);
    const beats = barBeats(bar, song);
    const stepDuration = 1 / pattern.subdivisionPerBeat;
    const library = options.voicingLibrary ?? defaultVoicingLibrary;
    const beginner = options.beginnerSimplify ?? false;
    const notes: TabNoteEvent[] = [];
    let lastAttackEvents: TabNoteEvent[] = [];

    const voicingCache = new Map<string, ChordVoicing | undefined>();
    const voicingAt = (beatOffset: number): ChordVoicing | undefined => {
        const chord = resolveChordAtBeat(bar, beatOffset, beats);
        if (!chord) return undefined;
        const key = `${chord.root}${chord.quality}${chord.bass ?? ""}`;
        if (!voicingCache.has(key)) {
            voicingCache.set(key, library.get(chord, { beginner }));
        }
        return voicingCache.get(key);
    };

    pattern.steps.forEach((action, stepIndex) => {
        const beatOffset = roundBeat(stepIndex * stepDuration);
        if (beatOffset >= beats - 1e-9) {
            return;
        }
        // Never let a step extend beyond the bar end.
        const duration = roundBeat(Math.min(stepDuration, beats - beatOffset));

        if (action.kind === "rest") {
            lastAttackEvents = [];
            return;
        }

        if (action.kind === "sustain") {
            if (lastAttackEvents.length > 0) {
                for (const event of lastAttackEvents) {
                    const extending = Math.min(stepDuration, beats - (event.beatOffset + event.durationBeats));
                    if (extending > 0) {
                        event.durationBeats = roundBeat(event.durationBeats + extending);
                    }
                }
                return;
            }
            // No prior attack to sustain: treat as silence.
            return;
        }

        if (action.kind === "mute") {
            const voicing = voicingAt(beatOffset);
            const strings: Array<1 | 2 | 3 | 4 | 5 | 6> = voicing ? allUnmutedStrings(voicing) : [6, 5, 4, 3, 2, 1];
            const events: TabNoteEvent[] = strings.map((string) => ({
                string,
                fret: "x" as const,
                beatOffset,
                durationBeats: duration,
                technique: "normal",
            }));
            notes.push(...events);
            lastAttackEvents = events;
            return;
        }

        if (action.kind === "strum") {
            const voicing = voicingAt(beatOffset);
            if (!voicing) {
                lastAttackEvents = [];
                return;
            }
            const strings = stringsForStrum(voicing, action);
            const events: TabNoteEvent[] = [];
            for (const string of strings) {
                const fret = fretForString(voicing, string);
                if (fret === -1) continue;
                events.push({
                    string,
                    fret,
                    beatOffset,
                    durationBeats: duration,
                    technique: "normal",
                });
            }
            notes.push(...events);
            lastAttackEvents = events;
            return;
        }

        if (action.kind === "pluck") {
            const voicing = voicingAt(beatOffset);
            if (!voicing) {
                lastAttackEvents = [];
                return;
            }
            const events: TabNoteEvent[] = [];
            for (const spec of action.strings) {
                const string = spec === "bass" ? (voicing.bassString as 1 | 2 | 3 | 4 | 5 | 6) : spec;
                const fret = fretForString(voicing, string);
                if (fret === -1) continue;
                events.push({
                    string,
                    fret,
                    beatOffset,
                    durationBeats: duration,
                    technique: "normal",
                });
            }
            notes.push(...events);
            lastAttackEvents = events;
        }
    });

    notes.sort((a, b) => a.beatOffset - b.beatOffset || b.string - a.string);
    return { notes, barBeats: beats, stepDurationBeats: stepDuration, stepCount: pattern.steps.length, pattern };
}

export interface LowerSongResult {
    notes: TabNoteEvent[];
    barResults: LoweredBar[];
}

export function lowerSongToTab(song: SongIR, options: LowerToTabOptions = {}): LowerSongResult {
    const notes: TabNoteEvent[] = [];
    const barResults: LoweredBar[] = [];
    for (const section of song.sections) {
        for (const bar of section.bars) {
            const lowered = lowerBarToTab(bar, song, options);
            barResults.push(lowered);
            notes.push(...lowered.notes);
        }
    }
    return { notes, barResults };
}

/**
 * Populate `bar.tabNotes` for every bar in a song, returning a new SongIR.
 */
export function applyAccompanimentLower(song: SongIR, options: LowerToTabOptions = {}): SongIR {
    const clone: SongIR = structuredClone(song);
    for (const section of clone.sections) {
        for (const bar of section.bars) {
            const lowered = lowerBarToTab(bar, clone, options);
            bar.tabNotes = lowered.notes;
        }
    }
    return clone;
}

export class AccompanimentLowerPass {
    static lowerBar(bar: BarIR, song: Pick<SongIR, "defaultPatternId" | "customPatterns" | "meta">, options: LowerToTabOptions = {}): TabNoteEvent[] {
        return lowerBarToTab(bar, song, options).notes;
    }

    static lowerSong(song: SongIR, options: LowerToTabOptions = {}): TabNoteEvent[] {
        return lowerSongToTab(song, options).notes;
    }

    static apply(song: SongIR, options: LowerToTabOptions = {}): SongIR {
        return applyAccompanimentLower(song, options);
    }
}
