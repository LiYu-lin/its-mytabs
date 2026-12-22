/**
 * PublicSourceAdapter (M4): keyword search over pluggable public text/ChordPro
 * tab providers, returning candidates ranked by completeness-style score.
 *
 * Every provider failure (timeout, HTTP error, parse error, rate limit) is
 * caught and downgraded to a warning — the adapter never throws for a failing
 * network backend, so the UI always gets a usable (possibly empty) list.
 *
 * Built-in providers:
 * - `songsterr`: the open Songsterr JSON search API (no auth); candidates are
 *   native `.gp`-based, so previewMeta carries that hint for the UI.
 * - `github-chordpro`: GitHub code search restricted to ChordPro/text files
 *   (.cho/.chordpro/.pro/.crd); requires an optional API token, degrades to a
 *   warning when none is configured.
 */

import { fetchWithTimeout, scoreSearchCandidate, type SearchCandidate, type SearchResult, type SourceAdapter, type SourceAdapterRuntime } from "./SourceAdapter.ts";

export interface ProviderFetchContext {
    fetchImpl: typeof fetch;
    timeoutMs: number;
}

export interface SearchProvider {
    readonly id: string;
    search(query: string, ctx: ProviderFetchContext): Promise<SearchCandidate[]>;
}

export interface PublicSourceAdapterOptions {
    providers?: SearchProvider[];
    githubToken?: string;
}

export class PublicSourceAdapter implements SourceAdapter {
    readonly id = "public-source";

    private readonly providers: SearchProvider[];
    private readonly githubToken?: string;

    constructor(options: PublicSourceAdapterOptions = {}) {
        this.providers = options.providers ?? defaultProviders();
        this.githubToken = options.githubToken;
    }

    async fetchUrl(): Promise<never> {
        throw new Error("public-source adapter does not fetch URLs directly; use generic-url for previews");
    }

    async search(query: string, runtime: SourceAdapterRuntime = {}): Promise<SearchResult> {
        const trimmed = query.trim();
        if (trimmed.length === 0) {
            return { candidates: [], warnings: ["Search query is empty"] };
        }

        const ctx: ProviderFetchContext = {
            fetchImpl: runtime.fetchImpl ?? fetch,
            timeoutMs: runtime.timeoutMs ?? 10_000,
        };

        const candidates: SearchCandidate[] = [];
        const warnings: string[] = [];
        for (const provider of this.providers) {
            try {
                const found = await provider.search(trimmed, ctx);
                const ranked = found.map((candidate) => ({
                    ...candidate,
                    source: `${this.id}/${provider.id}`,
                    score: Math.max(0, Math.min(100, candidate.score)),
                }));
                candidates.push(...ranked);
            } catch (e) {
                // Graceful degradation: one broken provider never kills search.
                warnings.push(`Provider "${provider.id}" failed: ${e instanceof Error ? e.message : String(e)}`);
            }
        }

        candidates.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
        return { candidates, warnings };
    }
}

/**
 * Provider 1: Songsterr's open JSON search endpoint (unauthenticated).
 * `GET https://www.songsterr.com/a/ra/songs.json?pattern=<q>`
 */
export const songsterrProvider: SearchProvider = {
    id: "songsterr",
    async search(query, ctx): Promise<SearchCandidate[]> {
        const res = await fetchWithTimeout(`https://www.songsterr.com/a/ra/songs.json?pattern=${encodeURIComponent(query)}`, {
            fetchImpl: ctx.fetchImpl,
            timeoutMs: ctx.timeoutMs,
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const rows = JSON.parse(await res.text()) as SongsterrRow[];
        if (!Array.isArray(rows)) {
            throw new Error("Unexpected response shape");
        }
        return rows.slice(0, 20).map((row) => {
            const tab = row.tabs?.find((t) => t.instrument === "guitar") ?? row.tabs?.[0];
            const extras = (tab ? 10 : 0) + (row.artist?.name ? 5 : 0);
            return {
                title: row.title ?? "Unknown title",
                artist: row.artist?.name ?? "Unknown",
                source: "songsterr",
                url: `https://www.songsterr.com/a/wa/song?id=${row.id}`,
                score: scoreSearchCandidate({ title: row.title ?? "", artist: row.artist?.name ?? "", query, extras }),
                previewMeta: {
                    format: "guitarpro",
                    songsterrSongId: row.id,
                    tabId: tab?.tabId ?? null,
                    instrument: tab?.instrument ?? null,
                    note: "Native .gp source: play via its-mytabs native alphaTab flow",
                },
            };
        });
    },
};

interface SongsterrRow {
    id: number;
    title?: string;
    artist?: { name?: string };
    tabs?: Array<{ tabId?: number; instrument?: string }>;
}

/**
 * Provider 2: GitHub code search over open ChordPro/text corpora. Optional
 * token (MYTABS_GITHUB_TOKEN); without it the provider degrades gracefully.
 */
export function githubChordProProvider(githubToken?: string): SearchProvider {
    return {
        id: "github-chordpro",
        async search(query, ctx): Promise<SearchCandidate[]> {
            const token = githubToken;
            if (!token) {
                throw new Error("No MYTABS_GITHUB_TOKEN configured; provider disabled");
            }
            const q = encodeURIComponent(`${query} (extension:cho OR extension:chordpro OR extension:pro OR extension:crd)`);
            const res = await fetchWithTimeout(`https://api.github.com/search/code?q=${q}&per_page=10`, {
                fetchImpl: ctx.fetchImpl,
                timeoutMs: ctx.timeoutMs,
                headers: {
                    "Accept": "application/vnd.github+json",
                    "Authorization": `Bearer ${token}`,
                },
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const payload = JSON.parse(await res.text()) as GitHubCodeSearch;
            const items = Array.isArray(payload.items) ? payload.items : [];
            return items.map((item) => {
                const name = item.name ?? "untitled.cho";
                const stem = name.replace(/\.(cho|chordpro|pro|crd)$/i, "");
                const url = (item.html_url ?? "").replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/");
                return {
                    title: stem.replace(/[-_]+/g, " ").trim() || name,
                    artist: item.repository?.full_name ?? "Unknown",
                    source: "github-chordpro",
                    url,
                    score: scoreSearchCandidate({ title: stem, artist: item.repository?.full_name ?? "", query, extras: url ? 10 : 0 }),
                    previewMeta: {
                        format: "chordpro-text",
                        path: item.path,
                        repository: item.repository?.full_name,
                        note: "Raw ChordPro/text file: preview and save via /api/coach/fetch/url",
                    },
                };
            });
        },
    };
}

interface GitHubCodeSearch {
    items?: Array<{
        name?: string;
        path?: string;
        html_url?: string;
        url?: string;
        repository?: { full_name?: string };
    }>;
}

export function defaultProviders(githubToken?: string): SearchProvider[] {
    const providers: SearchProvider[] = [songsterrProvider];
    if (githubToken) {
        providers.push(githubChordProProvider(githubToken));
    }
    return providers;
}
