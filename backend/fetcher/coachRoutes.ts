/**
 * Coach routes (M4): the /api/coach/* Hono sub-app.
 *
 * Contract (docs/ARCHITECTURE_MYTABS.md §3): every endpoint responds with
 * `{ ok: true, data: ... }` or `{ ok: false, error: string }`. The sub-app is
 * mounted by backend/main.ts before the static fallback and never touches the
 * existing its-mytabs tab/database flows.
 */

import { type Context, Hono } from "@hono/hono";
import * as path from "@std/path";
import { z } from "zod";
import { DEMO_SONGS } from "../../music-core/src/ir/seeds.ts";
import { autoDetect, scoreCompleteness } from "../../music-core/src/parsers/autoDetect.ts";
import { emitAlphaTex } from "../../music-core/src/passes/emitAlphaTex.ts";
import { GenericUrlAdapter } from "./adapters/GenericUrlAdapter.ts";
import { PublicSourceAdapter } from "./adapters/PublicSourceAdapter.ts";
import type { SourceAdapterRuntime } from "./adapters/SourceAdapter.ts";
import { DEFAULT_CACHE_TTL_MS, FetchDiskCache } from "./cache/FetchDiskCache.ts";
import { SongIdError, SongIRStore, SongValidationError, summarizeSong, validateSongIR } from "./storage/SongIRStore.ts";

export const COACH_API_VERSION = "1.0";

export interface CoachAppOptions {
    /** Defaults to `DATA_DIR/coach/songs`. */
    songDir?: string;
    /** Defaults to `DATA_DIR/coach/cache`. */
    cacheDir?: string;
    cacheTtlMs?: number;
    /** Injectable fetch for tests (no live network in tests). */
    fetchImpl?: typeof fetch;
    /** Optional GitHub token for the github-chordpro search provider. */
    githubToken?: string;
}

function defaultCoachDir(kind: "songs" | "cache"): string {
    const dataDir = Deno.env.get("DATA_DIR") || "./data";
    return path.join(dataDir, "coach", kind);
}

export function createCoachApp(options: CoachAppOptions = {}) {
    const store = new SongIRStore(options.songDir ?? defaultCoachDir("songs"));
    const cache = new FetchDiskCache(options.cacheDir ?? defaultCoachDir("cache"));
    const urlAdapter = new GenericUrlAdapter({ cache, cacheTtlMs: options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS });
    const publicAdapter = new PublicSourceAdapter({
        githubToken: options.githubToken ?? Deno.env.get("MYTABS_GITHUB_TOKEN") ?? undefined,
    });

    const runtime: SourceAdapterRuntime = options.fetchImpl ? { fetchImpl: options.fetchImpl } : {};

    const app = new Hono();

    app.get("/health", (c) => {
        return ok(c, {
            status: "ok",
            version: COACH_API_VERSION,
            adapters: [urlAdapter.id, publicAdapter.id],
        });
    });

    // List saved songs + the 3 built-in demo songs.
    app.get("/songs", async (c) => {
        try {
            const songs = await store.list();
            return ok(c, {
                songs,
                demos: DEMO_SONGS.map((demo) => summarizeSong(demo, "")),
            });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    // Full SongIR + compiled alphaTex preview.
    app.get("/songs/:id", async (c) => {
        try {
            const song = await store.getOrThrow(c.req.param("id"));
            return ok(c, {
                song,
                alphaTex: emitAlphaTex(song),
                completenessScore: scoreCompleteness(song, []),
            });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    // Validate and persist a SongIR (accepts a bare SongIR or { song: ... }).
    app.post("/songs", async (c) => {
        try {
            const body = await c.req.json();
            const raw = unwrapSong(body);
            const song = validateSongIR(raw);
            const saved = await store.save(song);
            return ok(c, { song: saved });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    app.delete("/songs/:id", async (c) => {
        try {
            const deleted = await store.delete(c.req.param("id"));
            if (!deleted) {
                return fail(c, `Song "${c.req.param("id")}" not found`, 404);
            }
            return ok(c, { deleted: true });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    // Parse raw content (ChordPro / chords-over-lyrics / SongIR JSON) into a
    // SongIR preview without saving anything.
    app.post("/parse", async (c) => {
        try {
            const body = ParseRequestSchema.parse(await c.req.json());
            const detected = autoDetect(body.content, {
                format: body.format,
                id: body.id,
            });
            const song = detected.song;
            if (song.sections.every((section) => section.bars.every((bar) => bar.chords.length === 0))) {
                return fail(c, "No chords could be parsed from the provided content");
            }
            return ok(c, {
                song,
                format: detected.format,
                warnings: detected.warnings,
                completenessScore: detected.completenessScore,
                alphaTex: emitAlphaTex(song),
            });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    // Fetch a URL (10s timeout + disk cache) and compile a SongIR preview.
    app.post("/fetch/url", async (c) => {
        try {
            const body = FetchUrlRequestSchema.parse(await c.req.json());
            const preview = await urlAdapter.fetchUrl(body.url, runtime);
            return ok(c, preview);
        } catch (e) {
            return failFrom(c, e);
        }
    });

    // Keyword search over enabled public source providers.
    app.get("/fetch/search", async (c) => {
        try {
            const q = c.req.query("q") ?? "";
            const result = await publicAdapter.search(q, runtime);
            return ok(c, { query: q, ...result });
        } catch (e) {
            return failFrom(c, e);
        }
    });

    app.notFound((c) => {
        return fail(c, "Coach route not found", 404);
    });

    app.onError((error, c) => {
        console.error(`[coach] ${c.req.method} ${c.req.url} failed:`, error);
        return fail(c, error instanceof Error ? error.message : "Unknown error", 500);
    });

    return app;
}

const ParseRequestSchema = z.object({
    format: z.enum(["auto", "songir-json", "chordpro", "text"]).optional(),
    content: z.string().min(1, "content is required"),
    id: z.string().optional(),
});

const FetchUrlRequestSchema = z.object({
    url: z.string().min(1, "url is required"),
});

function unwrapSong(body: unknown): unknown {
    if (body && typeof body === "object" && !Array.isArray(body) && "song" in body) {
        return (body as { song: unknown }).song;
    }
    return body;
}

function ok(c: Context, data: unknown): Response {
    return c.json({ ok: true, data });
}

function fail(c: Context, error: string, status: 400 | 404 | 500 = 400): Response {
    return c.json({ ok: false, error }, status);
}

/** Unified error mapping for route handlers. */
function failFrom(c: Context, e: unknown): Response {
    if (e instanceof SongIdError) {
        const message = e.message.includes("not found") ? e.message : `Invalid song id: ${e.message}`;
        return fail(c, message, e.message.includes("not found") ? 404 : 400);
    }
    if (e instanceof SongValidationError) {
        return fail(c, e.message, 400);
    }
    if (e instanceof z.ZodError) {
        return fail(c, e.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "), 400);
    }
    if (e instanceof Error) {
        return fail(c, e.message, 400);
    }
    return fail(c, "Unknown error", 400);
}
