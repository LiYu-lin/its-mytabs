/**
 * GenericUrlAdapter (M4): fetches a user-supplied http/https URL (10s timeout,
 * basic SSRF guards, optional disk cache), denoises the HTML, extracts the
 * best text sheet (<pre> blocks / chords-over-lyrics / ChordPro), and compiles
 * it into a SongIR preview with a completeness score and alphaTex output.
 */

import * as cheerio from "cheerio";
import type { SongIR } from "../../../music-core/src/ir/types.ts";
import { autoDetect, type DetectedFormat, detectFormat, scoreCompleteness } from "../../../music-core/src/parsers/autoDetect.ts";
import { isChordProContent } from "../../../music-core/src/parsers/chordpro.ts";
import { slugify } from "../../../music-core/src/parsers/common.ts";
import { parseChord } from "../../../music-core/src/music/chords.ts";
import { emitAlphaTex } from "../../../music-core/src/passes/emitAlphaTex.ts";
import type { CachedResponse } from "../cache/FetchDiskCache.ts";
import { FetchDiskCache } from "../cache/FetchDiskCache.ts";
import { type AdapterFetchPreview, assertSafeHttpUrl, fetchWithTimeout, type SourceAdapter, type SourceAdapterRuntime } from "./SourceAdapter.ts";

export const MAX_PAGE_BYTES = 2_000_000;

const BOILERPLATE_SELECTOR =
    "script, style, noscript, iframe, svg, img, form, button, select, textarea, nav, header, footer, aside, .ads, .ad, #ads, .advertisement, .social-share, .share-buttons, .comments, .related-posts, .sidebar, .cookie-notice";

const CHORD_TOKEN_LIKE = /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|\d|[#b]|\/)*$/;

export interface ExtractedSheet {
    text: string;
    format: "chordpro" | "chords-over-lyrics" | "unknown";
    title?: string;
    artist?: string;
    warnings: string[];
}

export interface GenericUrlAdapterOptions {
    /** Optional disk cache; when present, repeat fetches hit the cache. */
    cache?: FetchDiskCache;
    cacheTtlMs?: number;
}

export class GenericUrlAdapter implements SourceAdapter {
    readonly id = "generic-url";

    constructor(private readonly options: GenericUrlAdapterOptions = {}) {}

    async fetchUrl(url: string, runtime: SourceAdapterRuntime = {}): Promise<AdapterFetchPreview> {
        const safeUrl = assertSafeHttpUrl(url);
        const now = runtime.now ?? (() => new Date());

        let cached: CachedResponse | null = null;
        if (this.options.cache) {
            cached = await this.options.cache.get(safeUrl.href);
        }
        if (cached) {
            return this.buildPreview(safeUrl.href, cached.body, cached.contentType, true, now());
        }

        const res = await fetchWithTimeout(safeUrl.href, runtime);
        if (!res.ok) {
            throw new Error(`Fetch failed with HTTP ${res.status} for ${safeUrl.href}`);
        }
        const contentType = res.headers.get("content-type") ?? "";
        if (!isSupportedContentType(contentType)) {
            throw new Error(`Unsupported content type "${contentType || "unknown"}" at ${safeUrl.href}`);
        }
        const body = await readBodyCapped(res);

        // Extract first: failed extractions must not pollute the disk cache.
        const preview = this.buildPreview(safeUrl.href, body, contentType, false, now());

        if (this.options.cache) {
            await this.options.cache.set(safeUrl.href, { status: res.status, contentType, body }, this.options.cacheTtlMs);
        }
        return preview;
    }

    async search(): Promise<{ candidates: never[]; warnings: string[] }> {
        return { candidates: [], warnings: ["generic-url adapter does not support keyword search"] };
    }

    private buildPreview(url: string, body: string, contentType: string, cached: boolean, fetchedAt: Date): AdapterFetchPreview {
        const extracted = extractSheet(body, contentType);
        if (extracted.text.trim().length === 0) {
            throw new Error(`No usable chord/tab content found at ${url}`);
        }

        const isHtml = looksLikeHtml(body, contentType);
        const format: DetectedFormat = isHtml ? (isChordProContent(extracted.text) ? "chordpro" : "chords-over-lyrics") : detectFormat(extracted.text);

        const id = `fetched-${slugify(extracted.title ?? "song").slice(0, 40)}`;
        const detected = autoDetect(extracted.text, {
            format: format === "chords-over-lyrics" ? "text" : format,
            // SongIR JSON payloads keep their embedded meta.id; text sheets
            // get a stable derived id so repeat saves update in place.
            id: format === "songir-json" ? undefined : id,
        });
        const warnings = [...extracted.warnings, ...detected.warnings];

        const song = fillSourceMeta(detected.song, extracted, url);
        const completenessScore = scoreCompleteness(song, warnings);
        if (song.sections.every((section) => section.bars.every((bar) => bar.chords.length === 0))) {
            throw new Error(`No chords could be parsed from the page at ${url}`);
        }

        return {
            url,
            song,
            format,
            warnings,
            completenessScore,
            alphaTex: emitAlphaTex(song),
            fetchedAt: fetchedAt.toISOString(),
            cached,
            sourceTitle: extracted.title,
            sourceArtist: extracted.artist,
        };
    }
}

export function isSupportedContentType(contentType: string): boolean {
    const lower = contentType.toLowerCase();
    if (lower.includes("json")) {
        return true; // .song.json endpoints
    }
    return lower.startsWith("text/") || lower.length === 0;
}

export async function readBodyCapped(res: Response): Promise<string> {
    const declared = Number.parseInt(res.headers.get("content-length") ?? "", 10);
    if (!Number.isNaN(declared) && declared > MAX_PAGE_BYTES) {
        throw new Error(`Page too large (${declared} bytes, limit ${MAX_PAGE_BYTES})`);
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_PAGE_BYTES) {
        throw new Error(`Page too large (${buffer.byteLength} bytes, limit ${MAX_PAGE_BYTES})`);
    }
    return new TextDecoder("utf-8").decode(buffer);
}

export function looksLikeHtml(body: string, contentType: string): boolean {
    if (contentType.toLowerCase().includes("html")) {
        return true;
    }
    if (contentType.toLowerCase().includes("json")) {
        return false;
    }
    return /<\s*(html|body|div|p|pre|article|h1|br)[\s>]/i.test(body.slice(0, 4000));
}

/**
 * Main extraction entry: HTML pages are denoised and the highest-scoring
 * sheet block wins; plain-text pages (e.g. .cho files) are returned as-is.
 */
export function extractSheet(body: string, contentType: string): ExtractedSheet {
    if (looksLikeHtml(body, contentType)) {
        return extractFromHtml(body);
    }
    return {
        text: body,
        format: "unknown",
        warnings: [],
    };
}

export function extractFromHtml(body: string): ExtractedSheet {
    const warnings: string[] = [];
    const $ = cheerio.load(body);

    const { title, artist } = extractHtmlMeta($, warnings);

    $("br").replaceWith("\n");
    $(BOILERPLATE_SELECTOR).remove();

    const candidates: Array<{ text: string; score: number }> = [];
    $("pre").each((_, el) => {
        const text = normalizeSheetText($(el).text() ?? "");
        if (!text.trim()) {
            return;
        }
        const score = scoreSheetText(text);
        if (score.chordLineCount > 0 || isChordProContent(text)) {
            candidates.push({ text, score: score.chordLineCount * 3 + score.chordTokenCount + (isChordProContent(text) ? 25 : 0) });
        }
    });

    let text: string | null = null;
    if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        text = candidates[0].text;
        if (candidates.length > 1) {
            warnings.push(`Found ${candidates.length} sheet blocks on the page; used the most complete one`);
        }
    } else {
        // Fallback: whole denoised body text (block elements already get \n).
        $("p, div, h1, h2, h3, h4, h5, h6, li, tr, td, th, section, article, table").each((_, el) => {
            $(el).after("\n");
        });
        text = normalizeSheetText($("body").text() || $.root().text());
        warnings.push("No <pre> block found; extracted sheet from the page body text");
    }

    return {
        text: text ?? "",
        format: isChordProContent(text ?? "") ? "chordpro" : "chords-over-lyrics",
        title,
        artist,
        warnings,
    };
}

function extractHtmlMeta($: cheerio.CheerioAPI, warnings: string[]): { title?: string; artist?: string } {
    const rawTitle = cleanText($('meta[property="og:title"]').attr("content")) ||
        cleanText($("h1").first().text()) ||
        cleanText($("title").first().text());
    let artist = cleanText($('meta[property="og:audio:artist"]').attr("content")) ||
        cleanText($('meta[name="artist"]').attr("content")) ||
        cleanText($('meta[name="author"]').attr("content"));

    let title: string | undefined;
    if (rawTitle) {
        const cleaned = rawTitle
            // Drop common tab-site suffixes: "| Ultimate-Guitar.com", " - Chords ...", etc.
            .replace(/\s*[|·]\s*[^|·]*(chords?|tabs?|tab|guitar|lyrics?)[^|·]*$/i, "")
            .replace(/\s*[-–—]\s*(?:song|guitar\s*)?(?:chords?|tabs?|tab|lyrics?)[^–—]*$/i, "")
            .replace(/\s*\((?:chords?|tabs?|tab|ver(?:sion)?\.?\s*\d*)\)\s*$/i, "")
            .trim();
        title = cleaned.length > 0 ? cleaned : undefined;

        // "Artist - Title" page titles are very common; use the left part as artist.
        if (!artist && title) {
            const split = title.split(/\s+[-–—]\s+/);
            if (split.length === 2 && split[0].length > 0 && split[0].split(/\s+/).length <= 4) {
                artist = split[0];
                title = split[1];
            }
        }
    }
    if (!title) {
        warnings.push("Page title could not be detected");
    }
    return { title, artist };
}

function cleanText(value: string | undefined): string | undefined {
    const text = (value ?? "").replace(/\s+/g, " ").trim();
    return text.length > 0 ? text : undefined;
}

function normalizeSheetText(text: string): string {
    return text
        .replace(/\r\n?/g, "\n")
        .replace(/\u00a0/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{4,}/g, "\n\n\n")
        .trim();
}

interface SheetTextScore {
    chordLineCount: number;
    chordTokenCount: number;
}

export function scoreSheetText(text: string): SheetTextScore {
    let chordLineCount = 0;
    let chordTokenCount = 0;
    for (const line of text.split("\n")) {
        const tokens = line.trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) {
            continue;
        }
        const parsed = tokens.filter((t) => CHORD_TOKEN_LIKE.test(t) && parseChord(t) !== null);
        if (parsed.length === tokens.length && parsed.length > 0) {
            chordLineCount += 1;
            chordTokenCount += parsed.length;
        }
    }
    return { chordLineCount, chordTokenCount };
}

/** Fill title/artist from the page metadata and stamp the fetch provenance. */
function fillSourceMeta(song: SongIR, extracted: ExtractedSheet, url: string): SongIR {
    const meta = { ...song.meta };
    if (meta.title === "Untitled" && extracted.title) {
        meta.title = extracted.title;
    }
    if (meta.artist === "Unknown" && extracted.artist) {
        meta.artist = extracted.artist;
    }
    return {
        ...song,
        meta: {
            ...meta,
            source: {
                adapter: "generic-url",
                url,
                fetchedAt: new Date().toISOString(),
            },
        },
    };
}
