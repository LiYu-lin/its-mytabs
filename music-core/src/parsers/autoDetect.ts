import type { SongIR } from "../ir/types.ts";
import { isChordProContent, parseChordPro } from "./chordpro.ts";
import { isChordsOverLyricsContent, parseTextTab } from "./textTab.ts";

export type DetectedFormat = "songir-json" | "chordpro" | "chords-over-lyrics";

export interface AutoDetectResult {
    song: SongIR;
    format: DetectedFormat;
    warnings: string[];
    completenessScore: number;
}

export interface AutoDetectOptions {
    format?: "auto" | "songir-json" | "chordpro" | "text";
    id?: string;
    defaultPatternId?: string;
}

function isValidSongIR(value: unknown): value is SongIR {
    if (!value || typeof value !== "object") {
        return false;
    }
    const candidate = value as Partial<SongIR>;
    return (
        candidate.version === "1.0" &&
        typeof candidate.meta === "object" &&
        candidate.meta !== null &&
        typeof candidate.meta.title === "string" &&
        Array.isArray(candidate.sections)
    );
}

export function detectFormat(content: string): DetectedFormat {
    const trimmed = content.trim();
    if (trimmed.startsWith("{")) {
        try {
            const parsed = JSON.parse(trimmed);
            if (isValidSongIR(parsed)) {
                return "songir-json";
            }
        } catch {
            // Not valid JSON; fall through to text formats.
        }
    }

    if (isChordProContent(content)) {
        return "chordpro";
    }
    if (isChordsOverLyricsContent(content)) {
        return "chords-over-lyrics";
    }
    // ChordPro directives are the stronger signal when both look plausible.
    if (/\{[a-zA-Z_]+:\s*[^}]*\}/.test(content)) {
        return "chordpro";
    }
    return "chords-over-lyrics";
}

export function scoreCompleteness(song: SongIR, warnings: string[]): number {
    let score = 0;
    const hasTitle = song.meta.title.trim().length > 0 && song.meta.title !== "Untitled";
    const hasArtist = song.meta.artist.trim().length > 0 && song.meta.artist !== "Unknown";
    const chords = song.sections.flatMap((s) => s.bars.flatMap((b) => b.chords));
    const hasChords = chords.length > 0;
    const hasSections = song.sections.filter((s) => s.name && s.name !== "Section 1").length > 0;
    const hasExplicitKey = song.meta.originalKey.root !== "C" || song.meta.originalKey.mode !== "major";
    const hasLyrics = song.sections.some((s) => s.bars.some((b) => b.lyrics.length > 0));

    if (hasTitle) score += 20;
    if (hasArtist) score += 15;
    if (hasChords) score += 25;
    if (hasSections) score += 15;
    if (hasExplicitKey) score += 10;
    if (hasLyrics) score += 10;
    if (song.meta.capo > 0) score += 5;
    score -= Math.min(20, warnings.length * 5);
    return Math.max(0, Math.min(100, score));
}

export function autoDetect(content: string, options: AutoDetectOptions = {}): AutoDetectResult {
    const format = options.format && options.format !== "auto" ? normalizeFormatOption(options.format) : detectFormat(content);
    let song: SongIR;
    let warnings: string[] = [];

    if (format === "songir-json") {
        try {
            const parsed = JSON.parse(content.trim());
            if (!isValidSongIR(parsed)) {
                throw new Error("JSON does not conform to the SongIR 1.0 shape");
            }
            song = parsed;
            if (options.id) {
                song = { ...song, meta: { ...song.meta, id: options.id } };
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            warnings = [`Failed to parse SongIR JSON: ${message}`];
            song = emptySong(options.id ?? "invalid-json");
        }
    } else if (format === "chordpro") {
        const result = parseChordPro(content, { id: options.id, defaultPatternId: options.defaultPatternId });
        song = result.song;
        warnings = result.warnings;
    } else {
        const result = parseTextTab(content, { id: options.id, defaultPatternId: options.defaultPatternId });
        song = result.song;
        warnings = result.warnings;
    }

    return {
        song,
        format,
        warnings,
        completenessScore: scoreCompleteness(song, warnings),
    };
}

function normalizeFormatOption(format: "songir-json" | "chordpro" | "text"): DetectedFormat {
    return format === "text" ? "chords-over-lyrics" : format;
}

function emptySong(id: string): SongIR {
    return {
        version: "1.0",
        meta: {
            id,
            title: "Untitled",
            artist: "Unknown",
            originalKey: { root: "C", mode: "major" },
            capo: 0,
            bpm: 100,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [40, 45, 50, 55, 59, 64],
        },
        defaultPatternId: "folk-pop-syncopation",
        sections: [{ id: "section-1", name: "Section 1", bars: [{ index: 0, chords: [], lyrics: [] }] }],
    };
}
