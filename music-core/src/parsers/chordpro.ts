import { ChordLyricsPair, ChordProParser, Tag } from "chordsheetjs";
import type { SongIR, TimeSignature } from "../ir/types.ts";
import { buildSong, displayWidth, parseKeyString, parseTimeSignature, type ChartLine, type ChordEntry, type ParsedMeta } from "./common.ts";

export interface ChordProParseOptions {
    id?: string;
    defaultPatternId?: string;
}

export interface ParseResult {
    song: SongIR;
    warnings: string[];
}

export function isChordProContent(content: string): boolean {
    if (/^\s*\{[a-zA-Z_][a-zA-Z0-9_]*\s*(?::[^}]*)?\}\s*$/m.test(content)) {
        return true;
    }
    if (/\[[A-G][#b]?(?:m|maj|min|dim|aug|sus|add|\d|\/)*[^\]]*\]/.test(content)) {
        return true;
    }
    return false;
}

export function parseChordPro(content: string, options: ChordProParseOptions = {}): ParseResult {
    const warnings: string[] = [];
    const parser = new ChordProParser();
    const parsed = parser.parse(content);
    for (const warning of parser.warnings ?? []) {
        warnings.push(warning.message);
    }

    const metaValue = (name: string): string | undefined => {
        const value = parsed.getSingleMetadataValue(name);
        if (value === null || value === undefined) {
            return undefined;
        }
        const stringValue = String(value).trim();
        return stringValue.length > 0 ? stringValue : undefined;
    };

    const timeValue = metaValue("time");
    const timeSignature: TimeSignature | undefined = timeValue ? parseTimeSignature(timeValue) ?? undefined : undefined;
    if (timeValue && !timeSignature) {
        warnings.push(`Invalid time signature "${timeValue}"`);
    }

    const tempoRaw = metaValue("tempo");
    const capoRaw = metaValue("capo");
    const meta: ParsedMeta = {
        title: metaValue("title"),
        artist: metaValue("artist") ?? metaValue("subtitle"),
        key: metaValue("key"),
        capo: capoRaw !== undefined ? Number.parseInt(capoRaw, 10) : undefined,
        bpm: tempoRaw !== undefined ? Number.parseFloat(tempoRaw) : undefined,
        timeSignature,
    };
    if (meta.capo !== undefined && Number.isNaN(meta.capo)) {
        warnings.push(`Invalid capo "${capoRaw}"`);
        meta.capo = undefined;
    }
    if (meta.bpm !== undefined && Number.isNaN(meta.bpm)) {
        warnings.push(`Invalid tempo "${tempoRaw}"`);
        meta.bpm = undefined;
    }

    const lines: ChartLine[] = [];
    let currentSection: string | undefined;

    for (const paragraph of parsed.paragraphs) {
        const sectionLabel = paragraph.label ?? sectionNameFromType(paragraph.type);
        if (sectionLabel) {
            currentSection = sectionLabel;
        } else if (paragraph.type && paragraph.type !== "none" && paragraph.type !== "indeterminate") {
            currentSection = sectionNameFromType(paragraph.type);
        }

        for (const line of paragraph.lines) {
            let hasContent = false;
            let chordColumn = 0;
            let lyricText = "";
            const chordEntries: ChordEntry[] = [];

            for (const item of line.items) {
                if (item instanceof ChordLyricsPair) {
                    const chordsPart = (item.chords ?? "").trim();
                    const lyricsPart = item.lyrics ?? "";
                    if (chordsPart) {
                        chordEntries.push({ name: chordsPart, column: chordColumn });
                        hasContent = true;
                    }
                    if (lyricsPart) {
                        lyricText += lyricsPart;
                        chordColumn += displayWidth(lyricsPart);
                        hasContent = true;
                    }
                } else if (item instanceof Tag) {
                    if (item.name === "start_of_verse" || item.name === "start_of_chorus" || item.name === "start_of_bridge") {
                        const label = item.value?.trim();
                        currentSection = label || sectionNameFromType(item.name.replace("start_of_", ""));
                    }
                }
            }

            if (!hasContent) {
                continue;
            }
            lines.push({
                chords: chordEntries,
                lyrics: lyricText,
                sectionName: currentSection,
            });
        }
    }

    if (lines.length === 0) {
        warnings.push("ChordPro input contained no chord or lyric lines");
    }

    const keyMeta = meta.key;
    if (keyMeta && !parseKeyString(keyMeta)) {
        warnings.push(`Invalid key "${keyMeta}"`);
        meta.key = undefined;
    }

    const built = buildSong({
        id: options.id,
        meta,
        lines,
        warnings,
        defaultPatternId: options.defaultPatternId,
    });
    return built;
}

function sectionNameFromType(type: string | null | undefined): string | undefined {
    if (!type) {
        return undefined;
    }
    const normalized = type.toLowerCase();
    if (normalized === "none" || normalized === "indeterminate") {
        return undefined;
    }
    if (normalized === "verse") return "Verse";
    if (normalized === "chorus") return "Chorus";
    if (normalized === "bridge") return "Bridge";
    if (normalized === "part") return "Part";
    if (normalized === "intro") return "Intro";
    if (normalized === "outro") return "Outro";
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}
