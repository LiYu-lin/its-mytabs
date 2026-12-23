import { ChordLyricsPair, ChordProParser, Tag } from "chordsheetjs";
import type { SongIR, TimeSignature } from "../ir/types.ts";
import { parseChord } from "../music/chords.ts";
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
                        for (const token of parseChordProChordTokens(chordsPart)) {
                            if (token.kind === "section") {
                                currentSection = token.name;
                                continue;
                            }
                            if (token.kind === "chord") {
                                chordEntries.push({ name: token.name, column: chordColumn });
                                hasContent = true;
                            }
                        }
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

const CHORD_NAME_TOKEN = /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|\d|[#b]|\/)*$/;
const SECTION_BRACKET_LABEL = /^(intro|verse|chorus|bridge|outro|pre-chorus|prechorus|interlude|solo|主歌|副歌|前奏|间奏|尾奏|桥段|导歌)\s*(\d+)?$/i;

type ChordProToken =
    | { kind: "chord"; name: string }
    | { kind: "section"; name: string };

const CN_SECTION_NAMES: Record<string, string> = {
    主歌: "Verse",
    副歌: "Chorus",
    前奏: "Intro",
    间奏: "Interlude",
    尾奏: "Outro",
    桥段: "Bridge",
    导歌: "Pre-Chorus",
};

/**
 * Chinese sheets often write section names as bracket chords, e.g.
 * "[前奏] [Em] [C] [G] [D]" or "[主歌] [Em]故事[ C]开始". Split such chunks
 * into chord tokens, section markers and leftover lyric text.
 */
function parseChordProChordTokens(chunk: string): ChordProToken[] {
    const tokens: ChordProToken[] = [];
    for (const raw of chunk.split(/\s+/).filter(Boolean)) {
        const name = raw.replace(/^[（(【\["'`]+/, "").replace(/[)）】\]"'`,、;；]+$/, "").trim();
        if (!name) continue;
        const sectionMatch = name.match(SECTION_BRACKET_LABEL);
        if (sectionMatch) {
            const base = sectionMatch[1].toLowerCase();
            const pretty = CN_SECTION_NAMES[base] ?? base.charAt(0).toUpperCase() + base.slice(1);
            tokens.push({ kind: "section", name: sectionMatch[2] ? `${pretty} ${sectionMatch[2]}` : pretty });
            continue;
        }
        if (CHORD_NAME_TOKEN.test(name) && parseChord(name) !== null) {
            tokens.push({ kind: "chord", name });
            continue;
        }
        // Unknown bracket chunks still flow to buildSong so the existing
        // "Unrecognized chord" warning is preserved.
        tokens.push({ kind: "chord", name });
    }
    return tokens;
}
