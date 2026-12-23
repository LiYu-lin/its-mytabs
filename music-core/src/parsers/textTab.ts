import type { SongIR, TimeSignature } from "../ir/types.ts";
import { parseChord } from "../music/chords.ts";
import { noteToPitchClass, pitchClassToNote, preferFlatsForKey } from "../music/notes.ts";
import {
    buildSong,
    displayWidth,
    normalizeFullWidthDigits,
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
const SECTION_LINE = /^\[?\s*(intro|verse|chorus|bridge|outro|pre-chorus|prechorus|interlude|solo|主歌|副歌|前奏|间奏|尾奏|桥段|导歌)\s*(\d+)?\s*\]?\s*[:：]?$/i;
/** Tokens that carry no chord meaning: bar lines, arrows, dashes, comma separators. */
const SEPARATOR_TOKEN = /^[|｜\-–—>→~,，;；]+$/;
/** Repeat markers such as "x2", "×2", "*2" or a bare repeat count. */
const REPEAT_TOKEN = /^[x×*]?\d+$/i;

/** Strip decorative wrappers from a chord token: "(Em)", "|C|", "Em,", "Em(x2)". */
function cleanChordToken(raw: string): string {
    return raw
        .replace(/[（(][xX×*]?\d+[)）]$/, "")
        .replace(/^[|｜\[(（【"'`]+/, "")
        .replace(/[|｜\])）】"'`,、;；]+$/, "")
        .replace(/->|→|⟶/g, "")
        .replace(/^[-–—~]+/, "")
        .replace(/[-–—~]+$/, "");
}

function isChordToken(token: string): boolean {
    return token.length > 0 && CHORD_TOKEN.test(token) && parseChord(token) !== null;
}

/** Split "(Em)(C)(G)" or "【Em】【C】" into individual chord tokens. */
function splitGroupedChords(raw: string): string[] {
    if (!/[)）】\]][(（【\[]/.test(raw)) {
        return [raw];
    }
    return raw.match(/[（(【\[][^)）】\]]*[)）】\]]|(?:->|→|⟶)+|[^（(【\[)）】\]]+/g)?.filter(Boolean) ?? [raw];
}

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
    "节拍": "timeSignature",
    "调式": "key",
    "速度": "bpm",
};

const SOUNDING_KEY_ALIASES = new Set(["原调", "调号", "originalkey", "original_key", "original key"]);
const WRITTEN_KEY_ALIASES = new Set(["选调", "playkey", "play_key", "play key", "playedkey", "key"]);

/** Chinese metadata lines that carry no playable content and must not become bars. */
const SKIP_META_LINE = /^(节奏型|节奏|风格|难度|类型|伴奏|扫弦|记谱)\s*[:：]/;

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

/** Extract a capo fret from values like "2", "夹2品", "第２品" (full-width digits). */
function capoFrom(value: string): number | null {
    const match = normalizeFullWidthDigits(value).match(/\d+/);
    if (!match) return null;
    const capo = Number.parseInt(match[0], 10);
    return Number.isNaN(capo) ? null : capo;
}

function isChordLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed) {
        return false;
    }
    const rawTokens = trimmed.split(/\s+/).filter(Boolean);
    if (rawTokens.length === 0) {
        return false;
    }
    let chordCount = 0;
    for (const raw of rawTokens) {
        if (SEPARATOR_TOKEN.test(raw) || REPEAT_TOKEN.test(raw)) {
            continue;
        }
        for (const part of splitGroupedChords(raw)) {
            if (SEPARATOR_TOKEN.test(part) || REPEAT_TOKEN.test(part)) {
                continue;
            }
            const name = cleanChordToken(part);
            if (name && isChordToken(name)) {
                chordCount++;
                continue;
            }
            return false;
        }
    }
    return chordCount > 0;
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
            : lower === "导歌" ? "Pre-Chorus"
            : lower === "尾奏" ? "Outro"
            : lower === "桥段" ? "Bridge"
            : name.charAt(0).toUpperCase() + name.slice(1);
    return suffix ? `${pretty} ${suffix}` : pretty;
}

function findChordColumns(chordLine: string): ChordEntry[] {
    const entries: ChordEntry[] = [];
    const tokenRegex = /\S+/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(chordLine)) !== null) {
        const raw = match[0];
        if (SEPARATOR_TOKEN.test(raw) || REPEAT_TOKEN.test(raw)) {
            continue;
        }
        let offset = 0;
        for (const part of splitGroupedChords(raw)) {
            const column = displayWidth(chordLine.slice(0, match.index + offset));
            offset += part.length;
            if (SEPARATOR_TOKEN.test(part) || REPEAT_TOKEN.test(part)) {
                continue;
            }
            const name = cleanChordToken(part);
            if (!name || !isChordToken(name)) {
                continue;
            }
            entries.push({ name, column });
        }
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

        if (SKIP_META_LINE.test(trimmed)) {
            continue;
        }

        // Colon-less Chinese capo lines such as "变调夹夹2品" / "变调夹在3品".
        const capoLine = normalizeFullWidthDigits(trimmed).match(/^变调夹[夹在]?\s*(\d+)\s*品?$/);
        if (capoLine) {
            meta.capo = Number.parseInt(capoLine[1], 10);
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
                    const capo = capoFrom(value);
                    if (capo === null) warnings.push(`Invalid capo "${value}"`);
                    else meta.capo = capo;
                } else if (mapped === "bpm") {
                    const bpm = Number.parseFloat(normalizeFullWidthDigits(value));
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
