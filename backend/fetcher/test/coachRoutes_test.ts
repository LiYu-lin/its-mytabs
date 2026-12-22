/**
 * M4 acceptance tests for the /api/coach/* Hono sub-app (contract shape,
 * SongIR library CRUD, parse, fetch/url with cache, fetch/search, 404s and
 * path-prefix mounting). Zero network and zero real server sockets: requests
 * go straight through Hono's `app.request`.
 */

import { assertEquals, assertExists, assertStringIncludes } from "jsr:@std/assert@^1.0.17";
import { Hono } from "@hono/hono";
import * as fs from "@std/fs";
import { createCoachApp } from "../coachRoutes.ts";
import { makeSong, mockFetcher, type MockFetchState, readFixture } from "./helpers.ts";

const SONGSTERR_URL = "https://www.songsterr.com/a/ra/songs.json?pattern=north";

Deno.test("coach sub-app: health, unknown routes and mount prefix contract", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const app = createCoachApp({ songDir: `${dir}/songs`, cacheDir: `${dir}/cache` });

        const health = await app.request("/health");
        assertEquals(health.status, 200);
        const healthJson = await health.json();
        assertEquals(healthJson.ok, true);
        assertEquals(healthJson.data.status, "ok");
        assertEquals(healthJson.data.version, "1.0");

        const notFound = await app.request("/nope");
        assertEquals(notFound.status, 404);
        assertEquals((await notFound.json()).ok, false);

        // Mounted under /api/coach the same routes answer on the full prefix.
        const parent = new Hono();
        parent.route("/api/coach", app);
        const mounted = await parent.request("/api/coach/health");
        assertEquals(mounted.status, 200);
        assertEquals((await mounted.json()).data.status, "ok");
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("coach sub-app: songs library CRUD roundtrip", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const app = createCoachApp({ songDir: `${dir}/songs`, cacheDir: `${dir}/cache` });
        const song = makeSong("crud-song");

        // POST /songs
        const post = await app.request("/songs", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(song),
        });
        assertEquals(post.status, 200);
        const postJson = await post.json();
        assertEquals(postJson.ok, true);
        assertEquals(postJson.data.song.id, "crud-song");
        assertEquals(postJson.data.song.title, "Test Song");

        // GET /songs lists it.
        const list = await app.request("/songs");
        const listJson = await list.json();
        assertEquals(listJson.ok, true);
        assertEquals(listJson.data.songs.map((s: { id: string }) => s.id).includes("crud-song"), true);
        // The 3 built-in demo songs are always advertised.
        assertEquals(listJson.data.demos.length, 3);

        // GET /songs/:id returns full SongIR + compiled alphaTex.
        const get = await app.request("/songs/crud-song");
        assertEquals(get.status, 200);
        const getJson = await get.json();
        assertEquals(getJson.ok, true);
        assertEquals(getJson.data.song, song);
        assertExists(getJson.data.alphaTex);
        assertStringIncludes(getJson.data.alphaTex, "\\title");
        assertEquals(typeof getJson.data.completenessScore, "number");

        // GET missing song -> 404 { ok: false, error }.
        const missing = await app.request("/songs/ghost-song");
        assertEquals(missing.status, 404);
        assertEquals((await missing.json()).ok, false);

        // DELETE /songs/:id then 404 on repeat.
        const del = await app.request("/songs/crud-song", { method: "DELETE" });
        assertEquals((await del.json()).ok, true);
        const delAgain = await app.request("/songs/crud-song", { method: "DELETE" });
        assertEquals(delAgain.status, 404);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("coach sub-app: rejects invalid SongIR payloads and unsafe ids", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const app = createCoachApp({ songDir: `${dir}/songs`, cacheDir: `${dir}/cache` });

        const bad = await app.request("/songs", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ version: "9.9", meta: {} }),
        });
        assertEquals(bad.status, 400);
        const badJson = await bad.json();
        assertEquals(badJson.ok, false);
        assertStringIncludes(badJson.error, "Invalid SongIR");

        // Accepts the { song: ... } wrapper too.
        const wrapped = await app.request("/songs", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ song: makeSong("wrapped-song") }),
        });
        assertEquals((await wrapped.json()).ok, true);

        // A traversal id must never reach the filesystem.
        const traversal = await app.request("/songs/..%2Fescape", { method: "DELETE" });
        assertEquals(traversal.status, 400);
        assertStringIncludes((await traversal.json()).error, "Invalid song id");
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("coach sub-app: /parse compiles text and ChordPro content", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const app = createCoachApp({ songDir: `${dir}/songs`, cacheDir: `${dir}/cache` });

        const textContent = "Title: Demo Flow\nArtist: Tester\n\nAm\nfirst lyric line\nF\nsecond lyric line\nG\nthird lyric line\nC\nfourth lyric line";
        const parsed = await app.request("/parse", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ format: "auto", content: textContent }),
        });
        const parsedJson = await parsed.json();
        assertEquals(parsedJson.ok, true);
        assertEquals(parsedJson.data.song.meta.title, "Demo Flow");
        assertEquals(typeof parsedJson.data.completenessScore, "number");
        assertEquals(Array.isArray(parsedJson.data.warnings), true);
        assertStringIncludes(parsedJson.data.alphaTex, "\\tempo");

        // Content without any chords is rejected cleanly.
        const junk = await app.request("/parse", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ content: "no chords here, just words" }),
        });
        assertEquals(junk.status, 400);
        assertEquals((await junk.json()).ok, false);

        // Malformed request body -> { ok: false, error }.
        const invalid = await app.request("/parse", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ content: "" }),
        });
        assertEquals(invalid.status, 400);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("coach sub-app: /fetch/url compiles fixtures and caches repeat fetches", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const html = await readFixture("chordpro-page.html");
        const state: MockFetchState = { calls: [] };
        const app = createCoachApp({
            songDir: `${dir}/songs`,
            cacheDir: `${dir}/cache`,
            fetchImpl: mockFetcher({ "https://songs.example.com/rainy-day.html": { body: html, contentType: "text/html" } }, state),
        });

        const first = await app.request("/fetch/url", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ url: "https://songs.example.com/rainy-day.html" }),
        });
        assertEquals(first.status, 200);
        const firstJson = await first.json();
        assertEquals(firstJson.ok, true);
        assertEquals(firstJson.data.song.meta.title, "Rainy Day");
        assertEquals(firstJson.data.cached, false);
        assertExists(firstJson.data.alphaTex);
        assertEquals(state.calls.length, 1);

        const second = await app.request("/fetch/url", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ url: "https://songs.example.com/rainy-day.html" }),
        });
        const secondJson = await second.json();
        assertEquals(secondJson.ok, true);
        assertEquals(secondJson.data.cached, true);
        assertEquals(state.calls.length, 1, "cache hit must not re-invoke the mock fetcher");

        // SSRF target -> { ok: false, error } without touching the fetcher.
        const ssrf = await app.request("/fetch/url", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ url: "http://127.0.0.1:47777/x" }),
        });
        assertEquals(ssrf.status, 400);
        assertStringIncludes((await ssrf.json()).error.toLowerCase(), "private");
        assertEquals(state.calls.length, 1);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("coach sub-app: /fetch/search returns ranked candidates from mock providers", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const app = createCoachApp({
            songDir: `${dir}/songs`,
            cacheDir: `${dir}/cache`,
            fetchImpl: mockFetcher({
                [SONGSTERR_URL]: {
                    body: JSON.stringify([
                        { id: 5, title: "North", artist: { name: "Band A" }, tabs: [{ tabId: 7, instrument: "guitar" }] },
                    ]),
                    contentType: "application/json",
                },
            }),
        });

        const search = await app.request("/fetch/search?q=north");
        assertEquals(search.status, 200);
        const searchJson = await search.json();
        assertEquals(searchJson.ok, true);
        assertEquals(searchJson.data.query, "north");
        assertEquals(searchJson.data.candidates.length, 1);
        assertEquals(searchJson.data.candidates[0].title, "North");
        assertEquals(Array.isArray(searchJson.data.warnings), true);

        // Empty query still responds with the contract shape and a warning.
        const empty = await app.request("/fetch/search");
        const emptyJson = await empty.json();
        assertEquals(emptyJson.ok, true);
        assertEquals(emptyJson.data.candidates, []);
        assertEquals(emptyJson.data.warnings.length > 0, true);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});
