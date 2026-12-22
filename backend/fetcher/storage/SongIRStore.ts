/**
 * SongIRStore (M4): persists parsed SongIR documents as `<id>.song.json`
 * sidecars under the its-mytabs data directory (`DATA_DIR/coach/songs`).
 *
 * Safety rules enforced here:
 * - Song ids are validated against a strict allow-list pattern; path
 *   separators, "..", leading dots and empty ids are rejected *before* any
 *   filesystem access, and the resolved path must stay inside the store dir.
 * - Every stored file is re-validated against the SongIR 1.0 shape on read;
 *   corrupt or tampered files raise `SongValidationError` instead of leaking
 *   garbage into the coach UI.
 */

import * as fs from "@std/fs";
import * as path from "@std/path";
import type { KeyMode, NoteName, SongIR } from "../../../music-core/src/ir/types.ts";
import { noteToPitchClass } from "../../../music-core/src/music/notes.ts";

export const SONG_FILE_SUFFIX = ".song.json";

export class SongIdError extends Error {}

export class SongValidationError extends Error {}

export interface SongSummary {
    id: string;
    title: string;
    artist: string;
    key: string;
    capo: number;
    bpm: number;
    timeSignature: { numerator: number; denominator: number };
    sectionCount: number;
    barCount: number;
    chordCount: number;
    modifiedAt: string;
}

/** Ids must be short filesystem-safe slugs; "." / ".." / separators fail fast. */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

const NOTE_NAMES: readonly NoteName[] = [
    "C",
    "C#",
    "Db",
    "D",
    "D#",
    "Eb",
    "E",
    "F",
    "F#",
    "Gb",
    "G",
    "G#",
    "Ab",
    "A",
    "A#",
    "Bb",
    "B",
];

export function validateSongId(id: unknown): string {
    if (typeof id !== "string" || id.length === 0) {
        throw new SongIdError("Song id is required");
    }
    if (id.includes("/") || id.includes("\\") || id.includes("..") || id.includes("\0")) {
        throw new SongIdError(`Invalid song id "${id}"`);
    }
    if (!ID_PATTERN.test(id)) {
        throw new SongIdError(`Invalid song id "${id}"`);
    }
    return id;
}

export function isValidSongIR(value: unknown): value is SongIR {
    const problems = songIRProblems(value);
    return problems.length === 0;
}

/** Structural validation for the SongIR 1.0 JSON shape. Returns problems. */
export function songIRProblems(value: unknown): string[] {
    const problems: string[] = [];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return ["Song must be a JSON object"];
    }
    const song = value as Partial<SongIR>;
    if (song.version !== "1.0") {
        problems.push(`Unsupported SongIR version "${String(song.version)}"`);
    }
    if (!song.meta || typeof song.meta !== "object") {
        return [...problems, "meta object is required"];
    }
    const meta = song.meta as Partial<SongIR["meta"]>;
    if (typeof meta.id !== "string" || meta.id.length === 0) {
        problems.push("meta.id must be a non-empty string");
    }
    if (typeof meta.title !== "string") {
        problems.push("meta.title must be a string");
    }
    if (typeof meta.artist !== "string") {
        problems.push("meta.artist must be a string");
    }
    const key = meta.originalKey as { root?: unknown; mode?: unknown } | undefined;
    if (
        !key || typeof key !== "object" ||
        typeof key.root !== "string" || !NOTE_NAMES.includes(key.root as NoteName) ||
        (key.mode !== "major" && key.mode !== "minor")
    ) {
        problems.push("meta.originalKey must be { root: NoteName, mode: major|minor }");
    }
    if (typeof meta.capo !== "number" || !Number.isInteger(meta.capo) || meta.capo < 0 || meta.capo > 12) {
        problems.push("meta.capo must be an integer in 0..12");
    }
    if (typeof meta.bpm !== "number" || !Number.isFinite(meta.bpm) || meta.bpm < 20 || meta.bpm > 400) {
        problems.push("meta.bpm must be a number in 20..400");
    }
    const ts = meta.timeSignature as { numerator?: unknown; denominator?: unknown } | undefined;
    if (
        !ts || typeof ts !== "object" ||
        typeof ts.numerator !== "number" || ts.numerator < 1 ||
        typeof ts.denominator !== "number" || ts.denominator < 1
    ) {
        problems.push("meta.timeSignature must be { numerator, denominator }");
    }
    if (!Array.isArray(meta.tuning) || meta.tuning.length !== 6 || !meta.tuning.every((n) => typeof n === "number" && Number.isFinite(n))) {
        problems.push("meta.tuning must be an array of 6 MIDI note numbers");
    }
    if (typeof song.defaultPatternId !== "string" || song.defaultPatternId.length === 0) {
        problems.push("defaultPatternId must be a non-empty string");
    }
    if (!Array.isArray(song.sections) || song.sections.length === 0) {
        problems.push("sections must be a non-empty array");
        return problems;
    }
    song.sections.forEach((section, sIndex) => {
        if (!section || typeof section !== "object") {
            problems.push(`sections[${sIndex}] must be an object`);
            return;
        }
        if (typeof section.id !== "string" || typeof section.name !== "string") {
            problems.push(`sections[${sIndex}].id/.name must be strings`);
        }
        if (!Array.isArray(section.bars)) {
            problems.push(`sections[${sIndex}].bars must be an array`);
            return;
        }
        section.bars.forEach((bar, bIndex) => {
            const label = `sections[${sIndex}].bars[${bIndex}]`;
            if (!bar || typeof bar !== "object") {
                problems.push(`${label} must be an object`);
                return;
            }
            if (typeof bar.index !== "number" || !Number.isInteger(bar.index) || bar.index < 0) {
                problems.push(`${label}.index must be a non-negative integer`);
            }
            if (!Array.isArray(bar.chords)) {
                problems.push(`${label}.chords must be an array`);
            } else {
                bar.chords.forEach((chord, cIndex) => {
                    if (!chord || typeof chord.raw !== "string" || typeof chord.quality !== "string") {
                        problems.push(`${label}.chords[${cIndex}].raw/.quality must be strings`);
                        return;
                    }
                    try {
                        noteToPitchClass(chord.root as NoteName);
                    } catch {
                        problems.push(`${label}.chords[${cIndex}].root "${String(chord.root)}" is not a valid note`);
                    }
                    if (typeof chord.beatOffset !== "number" || !Number.isFinite(chord.beatOffset) || chord.beatOffset < 0) {
                        problems.push(`${label}.chords[${cIndex}].beatOffset must be a non-negative number`);
                    }
                });
            }
            if (!Array.isArray(bar.lyrics)) {
                problems.push(`${label}.lyrics must be an array`);
            } else {
                bar.lyrics.forEach((lyric, lIndex) => {
                    if (!lyric || typeof lyric.text !== "string" || typeof lyric.beatOffset !== "number") {
                        problems.push(`${label}.lyrics[${lIndex}] must be { beatOffset, text }`);
                    }
                });
            }
        });
    });
    return problems;
}

export function validateSongIR(value: unknown): SongIR {
    const problems = songIRProblems(value);
    if (problems.length > 0) {
        throw new SongValidationError(`Invalid SongIR: ${problems.join("; ")}`);
    }
    return value as SongIR;
}

export function songKeyLabel(song: SongIR): string {
    const { root, mode } = song.meta.originalKey;
    return `${root}${mode === ("minor" satisfies KeyMode) ? "m" : ""}`;
}

export class SongIRStore {
    constructor(readonly dir: string) {}

    /** Id -> file path; re-checks containment after resolution (defence in depth). */
    private filePathFor(id: string): string {
        validateSongId(id);
        const file = path.join(this.dir, `${id}${SONG_FILE_SUFFIX}`);
        const resolvedFile = path.resolve(file);
        const resolvedDir = path.resolve(this.dir);
        if (resolvedFile !== resolvedDir && !resolvedFile.startsWith(resolvedDir + path.SEPARATOR)) {
            throw new SongIdError(`Song id "${id}" escapes the song store directory`);
        }
        return resolvedFile;
    }

    /** Insert or update a song; writes atomically via a temp file + rename. */
    async save(song: SongIR): Promise<SongSummary> {
        validateSongIR(song);
        const id = validateSongId(song.meta.id);
        await fs.ensureDir(this.dir);
        const file = this.filePathFor(id);
        const tmp = path.join(this.dir, `.${id}.${crypto.randomUUID()}.tmp`);
        await Deno.writeTextFile(tmp, JSON.stringify(song, null, 2) + "\n");
        try {
            await Deno.rename(tmp, file);
        } catch (e) {
            await Deno.remove(tmp).catch(() => {});
            throw e;
        }
        return summarizeSong(song, new Date().toISOString());
    }

    async get(id: string): Promise<SongIR | null> {
        const file = this.filePathFor(id);
        if (!await fs.exists(file)) {
            return null;
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(await Deno.readTextFile(file));
        } catch (e) {
            throw new SongValidationError(`Song file for "${id}" is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
        }
        const problems = songIRProblems(parsed);
        if (problems.length > 0) {
            throw new SongValidationError(`Song file for "${id}" is not a valid SongIR: ${problems.join("; ")}`);
        }
        return parsed as SongIR;
    }

    async getOrThrow(id: string): Promise<SongIR> {
        const song = await this.get(id);
        if (!song) {
            throw new SongIdError(`Song "${id}" not found`);
        }
        return song;
    }

    /** Summaries of every stored song, newest-modified first. */
    async list(): Promise<SongSummary[]> {
        await fs.ensureDir(this.dir);
        const summaries: SongSummary[] = [];
        for await (const entry of Deno.readDir(this.dir)) {
            if (!entry.isFile || !entry.name.endsWith(SONG_FILE_SUFFIX)) {
                continue;
            }
            const id = entry.name.slice(0, -SONG_FILE_SUFFIX.length);
            try {
                const song = await this.get(id);
                if (song) {
                    const stat = await Deno.stat(path.join(this.dir, entry.name));
                    summaries.push(summarizeSong(song, stat.mtime?.toISOString() ?? new Date().toISOString()));
                }
            } catch (e) {
                // A corrupt sidecar must never take the whole library down.
                console.warn(`[coach] skipping unreadable song file ${entry.name}:`, e instanceof Error ? e.message : e);
            }
        }
        return summaries.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || a.title.localeCompare(b.title));
    }

    /** Delete by id; returns false when the song did not exist. */
    async delete(id: string): Promise<boolean> {
        const file = this.filePathFor(id);
        if (!await fs.exists(file)) {
            return false;
        }
        await Deno.remove(file);
        return true;
    }
}

export function summarizeSong(song: SongIR, modifiedAt: string): SongSummary {
    const bars = song.sections.flatMap((section) => section.bars);
    return {
        id: song.meta.id,
        title: song.meta.title,
        artist: song.meta.artist,
        key: songKeyLabel(song),
        capo: song.meta.capo,
        bpm: song.meta.bpm,
        timeSignature: { ...song.meta.timeSignature },
        sectionCount: song.sections.length,
        barCount: bars.length,
        chordCount: bars.reduce((acc, bar) => acc + bar.chords.length, 0),
        modifiedAt,
    };
}
