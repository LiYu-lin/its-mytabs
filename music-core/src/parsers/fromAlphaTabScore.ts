import type { BarIR, ChordToken, NoteName, SectionIR, SongIR, TimeSignature } from "../ir/types.ts";
import { pitchClassToSharpNote, STANDARD_TUNING } from "../music/notes.ts";
import { parseChord } from "../music/chords.ts";
import { clampCapo, slugify } from "./common.ts";

export interface AlphaTabChordDTO {
    name?: string | null;
    root?: string | null;
    quality?: string | null;
    bass?: string | null;
}

export interface AlphaTabBeatDTO {
    /** Chord object or chord name attached to the beat. */
    chord?: AlphaTabChordDTO | string | null;
    chordName?: string | null;
    /** Always-on-top / optional text flag if provided by the caller. */
    isRest?: boolean;
    duration?: number;
    /** Optional quarter-note beat offset within the bar, supplied by native-score bridges. */
    beatOffset?: number;
}

export interface AlphaTabBarDTO {
    index?: number;
    timeSignature?: Partial<TimeSignature> | null;
    beats?: AlphaTabBeatDTO[];
    /** Real alphaTab Bar objects keep beats under voices[i].beats. */
    voices?: Array<{ beats?: AlphaTabBeatDTO[] }>;
    /** Section marker associated with the bar. */
    section?: { text?: string | null; title?: string; name?: string } | string | null;
    /** Per-bar chord names (simpler alternative for scores without beat chords). */
    chords?: string[];
}

export interface AlphaTabStaffDTO {
    tuning?: number[] | null;
    capo?: number | null;
    bars?: AlphaTabBarDTO[];
}

export interface AlphaTabScoreDTO {
    title?: string | null;
    artist?: string | null;
    tempo?: number | null;
    capo?: number | null;
    tuning?: number[] | null;
    timeSignature?: Partial<TimeSignature> | number | null;
    masterBars?: Array<{ timeSignatureNumerator?: number; timeSignatureDenominator?: number; section?: { text?: string | null; title?: string } | string | null }>;
    bars?: AlphaTabBarDTO[];
    staves?: AlphaTabStaffDTO[];
    tracks?: Array<{ name?: string; staves?: AlphaTabStaffDTO[] }>;
}

export interface FromAlphaTabScoreOptions {
    id?: string;
    defaultPatternId?: string;
    /** Existing its-mytabs tab id to link back via meta.source.nativeTabId. */
    nativeTabId?: string;
    tempo?: number;
}

const DEFAULT_TIME_SIGNATURE: TimeSignature = { numerator: 4, denominator: 4 };

function toTimeSignature(value: Partial<TimeSignature> | number | null | undefined, fallback: TimeSignature): TimeSignature {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return { numerator: Math.max(1, Math.round(value)), denominator: 4 };
    }
    if (value && typeof value === "object") {
        const numerator = typeof value.numerator === "number" && value.numerator > 0 ? Math.round(value.numerator) : fallback.numerator;
        const denominator = typeof value.denominator === "number" && value.denominator > 0 ? Math.round(value.denominator) : fallback.denominator;
        return { numerator, denominator };
    }
    return { ...fallback };
}

function pickTuning(candidates: Array<number[] | null | undefined>): [number, number, number, number, number, number] {
    for (const candidate of candidates) {
        if (Array.isArray(candidate) && candidate.length === 6 && candidate.every((n) => Number.isFinite(n))) {
            return [...candidate] as [number, number, number, number, number, number];
        }
    }
    return [...STANDARD_TUNING] as [number, number, number, number, number, number];
}

function chordNameFromBeat(beat: AlphaTabBeatDTO | undefined): string | null {
    if (!beat) {
        return null;
    }
    if (typeof beat.chord === "string" && beat.chord.trim()) {
        return beat.chord.trim();
    }
    if (beat.chord && typeof beat.chord === "object") {
        const chord = beat.chord;
        if (chord.name && chord.name.trim()) {
            return chord.name.trim();
        }
        if (chord.root) {
            return `${chord.root}${chord.quality ?? ""}${chord.bass ? `/${chord.bass}` : ""}`;
        }
    }
    if (beat.chordName && beat.chordName.trim()) {
        return beat.chordName.trim();
    }
    return null;
}

function toChordToken(name: string, beatOffset: number, durationBeats?: number): ChordToken | null {
    const parsed = parseChord(name);
    if (!parsed) {
        return null;
    }
    return {
        raw: parsed.raw,
        root: parsed.root,
        quality: parsed.quality,
        ...(parsed.bass ? { bass: parsed.bass } : {}),
        beatOffset,
        ...(durationBeats !== undefined ? { durationBeats } : {}),
    };
}

function sectionName(value: AlphaTabBarDTO["section"]): string | null {
    if (!value) {
        return null;
    }
    if (typeof value === "string") {
        return value.trim() || null;
    }
    const name = value.text ?? value.title ?? value.name;
    return name && name.trim() ? name.trim() : null;
}

/**
 * Extract a canonical SongIR from a plain structural DTO derived from an alphaTab
 * Score object. Keeping this module free of alphaTab imports keeps music-core
 * independent of browser globals.
 */
export function fromAlphaTabScore(score: AlphaTabScoreDTO, options: FromAlphaTabScoreOptions = {}): SongIR {
    const staves = score.staves ?? score.tracks?.[0]?.staves ?? [];
    const firstStaff = staves[0];
    const bars: AlphaTabBarDTO[] = firstStaff?.bars ?? score.bars ?? [];
    const capo = clampCapo(score.capo ?? firstStaff?.capo ?? 0);
    const tuning = pickTuning([score.tuning, firstStaff?.tuning]);

    const defaultTs = toTimeSignature(score.timeSignature, DEFAULT_TIME_SIGNATURE);
    const tempo = typeof score.tempo === "number" && score.tempo > 0 ? score.tempo : options.tempo ?? 100;

    const sections: SectionIR[] = [];
    let currentSection: SectionIR | null = null;
    let currentSectionName = "Section 1";

    const ensureSection = (name: string): SectionIR => {
        if (!currentSection || currentSection.name !== name) {
            currentSection = {
                id: `section-${sections.length + 1}`,
                name,
                bars: [],
            };
            currentSectionName = name;
            sections.push(currentSection);
        }
        return currentSection;
    };

    let globalIndex = 0;
    const totalBars = Math.max(bars.length, score.masterBars?.length ?? 0);

    for (let i = 0; i < totalBars; i++) {
        const barDto = bars[i] ?? {};
        const masterBar = score.masterBars?.[i];
        const explicitTs = toTimeSignature(
            barDto.timeSignature ??
                (masterBar?.timeSignatureNumerator ? { numerator: masterBar.timeSignatureNumerator, denominator: masterBar.timeSignatureDenominator ?? 4 } : undefined),
            defaultTs,
        );
        const hasExplicitTs = Boolean(barDto.timeSignature || masterBar?.timeSignatureNumerator);
        const ts = explicitTs;
        const barBeats = (ts.numerator * 4) / ts.denominator;

        const sectionMarker = sectionName(barDto.section ?? masterBar?.section ?? null);
        if (sectionMarker) {
            ensureSection(sectionMarker);
        } else if (!currentSection) {
            ensureSection(currentSectionName);
        }

        const chords: ChordToken[] = [];
        const beats = barDto.beats ?? barDto.voices?.[0]?.beats ?? [];
        if (beats.length > 0) {
            const beatDuration = barBeats / beats.length;
            beats.forEach((beat, beatIndex) => {
                const name = chordNameFromBeat(beat);
                if (name) {
                    const offset = Number.isFinite(beat.beatOffset) ? beat.beatOffset! : beatIndex * beatDuration;
                    const token = toChordToken(name, offset, beat.duration ?? beatDuration);
                    if (token) {
                        chords.push(token);
                    }
                }
            });
        }
        if (chords.length === 0 && Array.isArray(barDto.chords) && barDto.chords.length > 0) {
            const step = barBeats / barDto.chords.length;
            barDto.chords.forEach((name, idx) => {
                const token = toChordToken(name, idx * step, step);
                if (token) {
                    chords.push(token);
                }
            });
        }

        const bar: BarIR = {
            index: globalIndex++,
            ...(hasExplicitTs ? { timeSignature: ts } : {}),
            chords,
            lyrics: [],
        };
        ensureSection(currentSectionName).bars.push(bar);
    }

    if (sections.length === 0) {
        sections.push({
            id: "section-1",
            name: "Section 1",
            bars: [{ index: 0, chords: [], lyrics: [] }],
        });
    }

    const title = score.title?.trim() || "Untitled";
    const id = options.id ?? `gp-${slugify(title)}`;

    return {
        version: "1.0",
        meta: {
            id,
            title,
            artist: score.artist?.trim() || "Unknown",
            originalKey: { root: "C" as NoteName, mode: "major" },
            capo,
            bpm: tempo,
            timeSignature: defaultTs,
            tuning,
            ...(options.nativeTabId ? { source: { adapter: "alphatab", nativeTabId: options.nativeTabId } } : { source: { adapter: "alphatab" } }),
        },
        defaultPatternId: options.defaultPatternId ?? "folk-pop-syncopation",
        sections,
    };
}

export const __testing = { toTimeSignature, chordNameFromBeat, pitchClassToSharpNote };
