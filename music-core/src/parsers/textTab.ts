import type { SongIR, TimeSignature } from "../ir/types.ts";
import { parseChord } from "../music/chords.ts";
import { noteToPitchClass, pitchClassToNote, preferFlatsForKey } from "../music/notes.ts";
import {
    buildSong,
    displayWidth,
    parseKeyString,
    parseTimeSignature,
    type ChartLine,
    type ChordEntry,
    type ParsedMeta,
} from "./common.ts";

export interface TextTabParseOptions {
    id?: string;
    defaultPatternId?: string;
}

export interface TextTabParseResult {
    song: SongIR;
    warnings: string[];
}

const CHORD_TOKEN = /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|\d|[#b]|\/)*$/;
const SECTION_LINE = /^\[?\s*(intro|verse|chorus|bridge|outro|pre-chorus|prechorus|interlude|solo|主歌|副歌|前奏|间奏|尾奏|桥段)\s*(\d+)?\s*\]?\s*[:：]?$/i;

type MetaField = "title" | "artist" | "key" | "capo" | "bpm" | "timeSignature";

const HEADER_KEYS: Record<string, MetaField> = {
    title: "title",
    song: "title",
    "歌名": "title",
    "曲名": "title",
    "名称": "title",
    artist: "artist",
    "歌手": "artist",
    "演唱": "artist",
    "艺人": "artist",
    key: "key",
    "调": "key",
    "选调": "key",
    capo: "capo",
    "变调夹": "capo",
    tempo: "bpm",
    bpm: "bpm",
    speed: "bpm",
    time: "timeSignature",
    "拍号": "timeSignature",
};

const SOUNDING_KEY_ALIASES = new Set(["原调", "originalkey", "original_key", "original key"]);
const WRITTEN_KEY_ALIASES = new Set(["选调", "playkey", "play_key", "play key", "playedkey", "key"]);

function keyStringFrom(value: string): string | null {
    const parsed = parseKeyString(value);
    if (!parsed) return null;
    return `${parsed.root}${parsed.mode === "minor" ? "m" : ""}`;
}

function isHeaderLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed) {
        return false;
    }
    const match = trimmed.match(/^([A-Za-z\u4e00-\u9fff_ ]+?)\s*[:：]\s*(.+)$/);
    if (!match) {
        return false;
    }
    const key = match[1].trim();
    return key in HEADER_KEYS || SOUNDING_KEY_ALIASES.has(key.toLowerCase()) || WRITTEN_KEY_ALIASES.has(key.toLowerCase());
}

function isChordLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed) {
        return false;
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return tokens.length > 0 && tokens.some((t) => parseChord(t) !== null) && tokens.every((t) => CHORD_TOKEN.test(t) && parseChord(t) !== null);
}

function parseSectionLine(line: string): string | null {
    const trimmed = line.trim();
    const match = trimmed.match(SECTION_LINE);
    if (match) {
        return normalizeSectionName(match[1], match[2]);
    }
    const bracket = trimmed.match(/^\[([^\]]{1,40})\]$/);
    if (bracket && !parseChord(bracket[1].trim())) {
        return bracket[1].trim();
    }
    return null;
}

function normalizeSectionName(name: string, suffix?: string): string {
    const lower = name.toLowerCase();
    const pretty =
        lower === "主歌" ? "Verse"
            : lower === "副歌" ? "Chorus"
            : lower === "前奏" ? "Intro"
            : lower === "间奏" ? "Interlude"
            : lower === "尾奏" ? "Outro"
            : lower === "桥段" ? "Bridge"
            : name.charAt(0).toUpperCase() + name.slice(1);
    return suffix ? `${pretty} ${suffix}` : pretty;
}

function findChordColumns(chordLine: string): ChordEntry[] {
    const entries: ChordEntry[] = [];
    const regex = /\S+/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(chordLine)) !== null) {
        entries.push({
            name: match[0],
            column: displayWidth(chordLine.slice(0, match.index)),
        });
    }
    return entries;
}

export function isChordsOverLyricsContent(content: string): boolean {
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        if (!line.trim() || isHeaderLine(line)) {
            continue;
        }
        if (!isChordLine(line) || parseSectionLine(line)) {
            continue;
        }
        const next = lines[i + 1];
        if (next.trim() && !isChordLine(next) && !isHeaderLine(next) && !parseSectionLine(next)) {
            return true;
        }
    }
    return false;
}

export function parseTextTab(content: string, options: TextTabParseOptions = {}): TextTabParseResult {
    const warnings: string[] = [];
    const rawLines = content.replace(/\r\n?/g, "\n").split("\n");
    const meta: ParsedMeta = {};
    const chartLines: ChartLine[] = [];
    let currentSection: string | undefined;
    let writtenKey: string | undefined;
    let soundingKey: string | undefined;

    for (let i = 0; i < rawLines.length; i++) {
        const rawLine = rawLines[i];
        const trimmed = rawLine.trim();
        if (!trimmed) {
            continue;
        }

        const headerMatch = trimmed.match(/^([A-Za-z\u4e00-\u9fff_ ]+?)\s*[:：]\s*(.+)$/);
        if (headerMatch) {
            const rawKey = headerMatch[1].trim();
            const keyLower = rawKey.toLowerCase();
            const value = headerMatch[2].trim();
            const isSounding = SOUNDING_KEY_ALIASES.has(keyLower);
            const isWritten = WRITTEN_KEY_ALIASES.has(keyLower);
            const mapped = HEADER_KEYS[rawKey] ?? HEADER_KEYS[keyLower];

            if (isSounding) {
                const key = keyStringFrom(value);
                if (key) soundingKey = key;
                else warnings.push(`Invalid key "${value}"`);
                continue;
            }
            if (isWritten && mapped === "key") {
                const key = keyStringFrom(value);
                if (key) writtenKey = key;
                else warnings.push(`Invalid key "${value}"`);
                continue;
            }
            if (mapped === undefined) {
                // Unknown "key: value" text (e.g. a lyric with a colon). Fall through as content.
            } else {
                if (mapped === "capo") {
                    const capo = Number.parseInt(value, 10);
                    if (Number.isNaN(capo)) warnings.push(`Invalid capo "${value}"`);
                    else meta.capo = capo;
                } else if (mapped === "bpm") {
                    const bpm = Number.parseFloat(value);
                    if (Number.isNaN(bpm)) warnings.push(`Invalid tempo "${value}"`);
                    else meta.bpm = bpm;
                } else if (mapped === "timeSignature") {
                    const ts: TimeSignature | null = parseTimeSignature(value);
                    if (!ts) warnings.push(`Invalid time signature "${value}"`);
                    else meta.timeSignature = ts;
                } else if (mapped === "key") {
                    const key = keyStringFrom(value);
                    if (key) writtenKey = key;
                    else warnings.push(`Invalid key "${value}"`);
                } else {
                    meta[mapped] = value;
                }
                continue;
            }
        }

        const section = parseSectionLine(rawLine);
        if (section) {
            currentSection = section;
            continue;
        }

        if (isChordLine(rawLine)) {
            const chords = findChordColumns(rawLine);
            const nextLine = rawLines[i + 1];
            if (nextLine !== undefined && nextLine.trim() && !isChordLine(nextLine) && !isHeaderLine(nextLine) && !parseSectionLine(nextLine)) {
                chartLines.push({ chords, lyrics: nextLine, sectionName: currentSection });
                i++;
            } else {
                chartLines.push({ chords, lyrics: "", sectionName: currentSection });
            }
            continue;
        }

        chartLines.push({ chords: [], lyrics: trimmed, sectionName: currentSection });
    }

    const capo = meta.capo ?? 0;
    const parsedWritten = writtenKey ? parseKeyString(writtenKey) : null;
    const parsedSounding = soundingKey ? parseKeyString(soundingKey) : null;

    if (parsedSounding) {
        // meta.key passed to buildSong is the written key; buildSong adds capo back.
        const writtenRootPc = noteToPitchClass(parsedSounding.root) - capo;
        const writtenRoot = pitchClassToNote(writtenRootPc, preferFlatsForKey(parsedSounding.root, parsedSounding.mode));
        meta.key = `${writtenRoot}${parsedSounding.mode === "minor" ? "m" : ""}`;
    } else if (parsedWritten) {
        meta.key = `${parsedWritten.root}${parsedWritten.mode === "minor" ? "m" : ""}`;
    }

    if (chartLines.length === 0) {
        warnings.push("No chord or lyric lines were found in the text tab");
    }

    return buildSong({
        id: options.id,
        meta,
        lines: chartLines,
        warnings,
        defaultPatternId: options.defaultPatternId,
    });
}
