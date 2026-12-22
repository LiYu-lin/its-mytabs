import type { BarIR, ChordToken, KeyMode, LyricFragment, NoteName, SectionIR, SongIR, TimeSignature } from "../ir/types.ts";
import { STANDARD_TUNING, noteToPitchClass, pitchClassToNote } from "../music/notes.ts";
import { parseChord } from "../music/chords.ts";

export interface ParsedMeta {
    title?: string;
    artist?: string;
    key?: string;
    capo?: number;
    bpm?: number;
    timeSignature?: TimeSignature;
}

export interface ChordEntry {
    name: string;
    column: number;
}

export interface ChartLine {
    chords: ChordEntry[];
    lyrics: string;
    sectionName?: string;
}

export interface BuildSongInput {
    id?: string;
    meta: ParsedMeta;
    lines: ChartLine[];
    warnings: string[];
    defaultPatternId?: string;
}

export function displayWidth(text: string): number {
    let width = 0;
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        if (
            (code >= 0x1100 && code <= 0x115f) ||
            (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
            (code >= 0xac00 && code <= 0xd7a3) ||
            (code >= 0xf900 && code <= 0xfaff) ||
            (code >= 0xfe30 && code <= 0xfe6f) ||
            (code >= 0xff00 && code <= 0xff60) ||
            (code >= 0xffe0 && code <= 0xffe6) ||
            (code >= 0x1f300 && code <= 0x1faff)
        ) {
            width += 2;
        } else {
            width += 1;
        }
    }
    return width;
}

export function parseKeyString(value: string): { root: NoteName; mode: KeyMode } | null {
    // Chinese sheets often use numbered notation for the key ("原调: 1=A",
    // "选调：1 = bB"), so the "1=" prefix is stripped before matching.
    let trimmed = value.trim().replace("♯", "#").replace("♭", "b");
    trimmed = trimmed.replace(/^1\s*[=＝]\s*/, "");
    const match = trimmed.match(/^([A-G][#b]?)\s*(m|min|minor|小调|major|大调)?/i);
    if (!match) {
        return null;
    }
    const root = match[1] as NoteName;
    const modeRaw = (match[2] ?? "").toLowerCase();
    const mode: KeyMode = modeRaw === "m" || modeRaw === "min" || modeRaw === "minor" || modeRaw === "小调" ? "minor" : "major";
    try {
        noteToPitchClass(root);
    } catch {
        return null;
    }
    return { root, mode };
}

export function parseTimeSignature(value: string): TimeSignature | null {
    const match = value.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
    if (!match) {
        return null;
    }
    const numerator = parseInt(match[1], 10);
    const denominator = parseInt(match[2], 10);
    if (numerator < 1 || denominator < 1) {
        return null;
    }
    return { numerator, denominator };
}

export function beatsPerBarFor(timeSignature: TimeSignature): number {
    return (timeSignature.numerator * 4) / timeSignature.denominator;
}

export function mapColumnsToBeatOffsets(entries: ChordEntry[], totalWidth: number, barBeats: number): Array<{ entry: ChordEntry; beatOffset: number }> {
    if (entries.length === 0) {
        return [];
    }
    if (totalWidth <= 0) {
        const step = barBeats / entries.length;
        return entries.map((entry, i) => ({ entry, beatOffset: roundBeat(i * step) }));
    }
    const maxColumn = Math.max(...entries.map((e) => e.column));
    const width = Math.max(totalWidth, maxColumn + 1);
    return entries.map((entry, i) => {
        const ratio = Math.max(0, Math.min(1, entry.column / width));
        const beat = i === 0 && entry.column === 0 ? 0 : ratio * barBeats;
        // Never place a chord on or past the end of the bar.
        const clamped = Math.min(barBeats - 0.25, beat);
        return { entry, beatOffset: roundBeat(Math.max(0, clamped)) };
    });
}

function roundBeat(beat: number): number {
    return Math.round(beat * 4) / 4;
}

export function buildBarsFromLines(lines: ChartLine[], meta: ParsedMeta, warnings: string[]): SectionIR[] {
    const timeSignature = meta.timeSignature ?? { numerator: 4, denominator: 4 };
    const barBeats = beatsPerBarFor(timeSignature);
    const sections: SectionIR[] = [];
    let currentSection: SectionIR | null = null;
    let globalBarIndex = 0;

    const ensureSection = (name: string): SectionIR => {
        if (!currentSection || currentSection.name !== name) {
            currentSection = {
                id: `section-${sections.length + 1}`,
                name,
                bars: [],
            };
            sections.push(currentSection);
        }
        return currentSection;
    };

    for (const line of lines) {
        const section = ensureSection(line.sectionName?.trim() || "Section 1");
        const lyricWidth = displayWidth(line.lyrics);
        const mapped = mapColumnsToBeatOffsets(line.chords, lyricWidth, barBeats);
        const chords: ChordToken[] = [];
        for (const { entry, beatOffset } of mapped) {
            const parsed = parseChord(entry.name);
            if (!parsed) {
                warnings.push(`Unrecognized chord "${entry.name}" in line "${line.lyrics.slice(0, 30)}"`);
                continue;
            }
            chords.push({
                raw: parsed.raw,
                root: parsed.root,
                quality: parsed.quality,
                ...(parsed.bass ? { bass: parsed.bass } : {}),
                beatOffset,
            });
        }
        const lyrics: LyricFragment[] = [];
        if (line.lyrics.trim()) {
            lyrics.push({ beatOffset: 0, text: line.lyrics.trim() });
        }
        section.bars.push({
            index: globalBarIndex++,
            chords,
            lyrics,
        });
    }

    return sections;
}

export function buildSong(input: BuildSongInput): { song: SongIR; warnings: string[] } {
    const warnings = [...input.warnings];
    const meta = input.meta;
    const timeSignature = meta.timeSignature ?? { numerator: 4, denominator: 4 };
    const sections = buildBarsFromLines(input.lines, meta, warnings);
    if (sections.length === 0) {
        warnings.push("No bars were extracted from the input");
        sections.push({
            id: "section-1",
            name: "Section 1",
            bars: [{ index: 0, chords: [], lyrics: [] }],
        });
    }
    const parsedKey = meta.key ? parseKeyString(meta.key) : null;
    const capo = clampCapo(meta.capo ?? 0);
    const rootPc = parsedKey ? noteToPitchClass(parsedKey.root) : 0;
    const soundingRoot = pitchClassToNote(rootPc + capo);
    const bpm = clampBpm(meta.bpm ?? 100);
    const allBars = sections.flatMap((s) => s.bars);
    allBars.forEach((bar, idx) => {
        bar.index = idx;
    });
    const id = input.id ?? `parsed-${slugify(meta.title ?? "untitled")}`;
    const song: SongIR = {
        version: "1.0",
        meta: {
            id,
            title: meta.title?.trim() || "Untitled",
            artist: meta.artist?.trim() || "Unknown",
            originalKey: parsedKey
                ? { root: soundingRoot, mode: parsedKey.mode }
                : { root: "C", mode: "major" },
            capo,
            bpm,
            timeSignature,
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: input.defaultPatternId ?? "folk-pop-syncopation",
        sections,
    };
    return { song, warnings };
}

export function clampCapo(capo: number): number {
    return Math.max(0, Math.min(12, Math.round(capo)));
}

export function clampBpm(bpm: number): number {
    return Math.max(30, Math.min(240, Math.round(bpm)));
}

export function slugify(text: string): string {
    const slug = text
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return slug || "song";
}

/** Convert full-width digits (０-９) to ASCII digits (0-9). */
export function normalizeFullWidthDigits(text: string): string {
    return text.replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}
