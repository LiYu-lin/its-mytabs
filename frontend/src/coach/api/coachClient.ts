/**
 * Coach API client (M4): typed fetch helpers for the /api/coach/* backend
 * contract (`{ ok: true, data }` / `{ ok: false, error }`). All UI code talks
 * to the backend exclusively through this module.
 */

import { baseURL } from "../../baseURL.ts";
import type { SongIR } from "@music-core/ir/types.ts";

const COACH_BASE = `${baseURL}/api/coach`;

export interface CoachEnvelope<T> {
    ok: boolean;
    data?: T;
    error?: string;
}

export interface CoachSongSummary {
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

export interface CoachParseResult {
    song: SongIR;
    format: string;
    warnings: string[];
    completenessScore: number;
    alphaTex: string;
}

export interface CoachFetchUrlResult extends CoachParseResult {
    url: string;
    cached: boolean;
    fetchedAt: string;
    sourceTitle?: string;
    sourceArtist?: string;
}

export interface CoachSearchCandidate {
    title: string;
    artist: string;
    source: string;
    url: string;
    score: number;
    previewMeta: Record<string, unknown>;
}

export interface CoachSearchResult {
    query: string;
    candidates: CoachSearchCandidate[];
    warnings: string[];
}

async function coachRequest<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
        res = await fetch(`${COACH_BASE}${path}`, init);
    } catch (e) {
        throw new Error(`无法连接 Coach 后端: ${e instanceof Error ? e.message : String(e)}`);
    }
    let envelope: CoachEnvelope<T> | null = null;
    try {
        envelope = (await res.json()) as CoachEnvelope<T>;
    } catch {
        // Non-JSON response (proxy error page etc.) — fall through below.
    }
    if (!envelope) {
        throw new Error(`Coach API 返回非 JSON 响应 (HTTP ${res.status})`);
    }
    if (!envelope.ok || envelope.data === undefined) {
        throw new Error(envelope.error ?? `Coach API 请求失败 (HTTP ${res.status})`);
    }
    return envelope.data;
}

export function coachHealth(): Promise<{ status: string; version: string; adapters: string[] }> {
    return coachRequest("/health");
}

export function listCoachSongs(): Promise<{ songs: CoachSongSummary[]; demos: CoachSongSummary[] }> {
    return coachRequest("/songs");
}

export function getCoachSong(id: string): Promise<{ song: SongIR; alphaTex: string; completenessScore: number }> {
    return coachRequest(`/songs/${encodeURIComponent(id)}`);
}

export function saveCoachSong(song: SongIR): Promise<{ song: CoachSongSummary }> {
    return coachRequest("/songs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(song),
    });
}

export function deleteCoachSong(id: string): Promise<{ deleted: boolean }> {
    return coachRequest(`/songs/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function parseCoachContent(content: string, format: "auto" | "chordpro" | "text" = "auto"): Promise<CoachParseResult> {
    return coachRequest("/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, format }),
    });
}

export function fetchCoachUrl(url: string): Promise<CoachFetchUrlResult> {
    return coachRequest("/fetch/url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
    });
}

export function searchCoachSources(query: string): Promise<CoachSearchResult> {
    return coachRequest(`/fetch/search?q=${encodeURIComponent(query)}`);
}

/**
 * Client-side reader for drag-dropped files: `.song.json` is validated as a
 * SongIR locally, `.cho/.txt/...` sheets go through the /parse endpoint.
 */
export async function readSheetFile(file: File): Promise<{ song: SongIR; warnings: string[]; completenessScore: number; alphaTex: string; format: string }> {
    const content = await file.text();
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".song.json") || lowerName.endsWith(".json")) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(content);
        } catch (e) {
            throw new Error(`SongIR JSON 解析失败: ${e instanceof Error ? e.message : String(e)}`);
        }
        const candidate = parsed as Partial<SongIR> | null;
        if (!candidate || candidate.version !== "1.0" || !candidate.meta || !Array.isArray(candidate.sections)) {
            throw new Error("JSON 文件不是合法的 SongIR (需要 version 1.0 + meta + sections)");
        }
        return {
            song: candidate as SongIR,
            warnings: [],
            completenessScore: 100,
            alphaTex: "",
            format: "songir-json",
        };
    }
    const format = lowerName.endsWith(".cho") || lowerName.endsWith(".chordpro") || lowerName.endsWith(".pro") || lowerName.endsWith(".crd") ? "chordpro" : "auto";
    return await parseCoachContent(content, format);
}
