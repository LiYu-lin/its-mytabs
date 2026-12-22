/**
 * SourceAdapter (M4): the pluggable contract for online tab sources plus the
 * shared plumbing every adapter needs (safe-URL validation with basic SSRF
 * protection, timeout-bounded fetching, and candidate ranking helpers).
 *
 * All unit tests run against injected `fetchImpl` functions with offline
 * fixtures — no adapter may ever perform a live network call in tests.
 */

import type { DetectedFormat } from "../../../music-core/src/parsers/autoDetect.ts";
import type { SongIR } from "../../../music-core/src/ir/types.ts";

export interface AdapterFetchPreview {
    url: string;
    song: SongIR;
    format: DetectedFormat;
    warnings: string[];
    completenessScore: number;
    alphaTex: string;
    fetchedAt: string;
    cached: boolean;
    sourceTitle?: string;
    sourceArtist?: string;
}

export interface SearchCandidate {
    title: string;
    artist: string;
    /** Provider/adapter id that produced the candidate. */
    source: string;
    url: string;
    /** 0..100 ranking score (metadata completeness heuristics). */
    score: number;
    previewMeta: Record<string, unknown>;
}

export interface SearchResult {
    candidates: SearchCandidate[];
    warnings: string[];
}

export interface SourceAdapterRuntime {
    /** Injectable fetch for tests; defaults to the global fetch. */
    fetchImpl?: typeof fetch;
    /** Hard timeout for network calls, default 10s per the M4 contract. */
    timeoutMs?: number;
    /** Extra request headers (e.g. GitHub Authorization). */
    headers?: Record<string, string>;
    /** Injectable clock. */
    now?: () => Date;
    /**
     * Optional DNS resolver used by adapters to double-check that a hostname
     * does not resolve into a private network (SSRF hardening for production).
     */
    resolveHost?: (hostname: string) => Promise<string[]>;
}

export interface SourceAdapter {
    readonly id: string;
    fetchUrl(url: string, runtime?: SourceAdapterRuntime): Promise<AdapterFetchPreview>;
    search(query: string, runtime?: SourceAdapterRuntime): Promise<SearchResult>;
}

export const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

/** http/https only; hostname must not be local/private/link-local (SSRF guard). */
export function assertSafeHttpUrl(rawUrl: string): URL {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new Error(`Invalid URL: "${rawUrl}"`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`Only http/https URLs are supported, got "${url.protocol}"`);
    }
    if (url.username || url.password) {
        throw new Error("URLs with embedded credentials are not allowed");
    }
    const hostname = url.hostname.toLowerCase();
    if (!hostname) {
        throw new Error("URL has no hostname");
    }
    if (isPrivateHostname(hostname)) {
        throw new Error(`Refusing to fetch a local/private address: "${hostname}"`);
    }
    return url;
}

export function isPrivateHostname(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "0.0.0.0") {
        return true;
    }
    if (host.includes(":")) {
        // IPv6 literal: loopback, link-local and unique-local ranges.
        if (host === "::1" || host === "::") {
            return true;
        }
        if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb")) {
            return true;
        }
        const mapped = host.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
        if (mapped) {
            return isPrivateIpv4(mapped[1]);
        }
        return false;
    }
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
        return isPrivateIpv4(host);
    }
    return false;
}

function isPrivateIpv4(ip: string): boolean {
    const octets = ip.split(".").map((o) => Number.parseInt(o, 10));
    if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
        return true; // Malformed literal: refuse.
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) {
        return true;
    }
    if (a === 169 && b === 254) {
        return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
        return true;
    }
    if (a === 192 && b === 168) {
        return true;
    }
    if (a === 100 && b >= 64 && b <= 127) {
        return true;
    }
    return false;
}

/**
 * Fetch with the M4 contract's hard timeout (default 10s). The signal is
 * aborted via `AbortController`; mock fetchers in tests simply ignore it.
 */
export async function fetchWithTimeout(url: string, runtime: SourceAdapterRuntime = {}): Promise<Response> {
    const timeoutMs = runtime.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await (runtime.fetchImpl ?? fetch)(url, {
            signal: controller.signal,
            redirect: "follow",
            ...(runtime.headers ? { headers: runtime.headers } : {}),
        });
    } finally {
        clearTimeout(timer);
    }
}

export function emptySearchResult(warning?: string): SearchResult {
    return {
        candidates: [],
        warnings: warning ? [warning] : [],
    };
}

/**
 * Deterministic completeness-style score for search candidates: metadata
 * presence + query match strength, clamped to 0..100.
 */
export function scoreSearchCandidate(candidate: {
    title: string;
    artist: string;
    query: string;
    extras?: number;
}): number {
    let score = 30;
    const query = candidate.query.trim().toLowerCase();
    if (query.length > 0) {
        const title = candidate.title.toLowerCase();
        if (title === query) {
            score += 30;
        } else if (title.includes(query) || query.includes(title)) {
            score += 20;
        }
        if (candidate.artist.trim().length > 0 && candidate.artist.toLowerCase() !== "unknown") {
            score += 15;
        }
        if (candidate.artist.toLowerCase().includes(query) || query.includes(candidate.artist.toLowerCase())) {
            score += 10;
        }
    }
    score += candidate.extras ?? 0;
    return Math.max(0, Math.min(100, score));
}
