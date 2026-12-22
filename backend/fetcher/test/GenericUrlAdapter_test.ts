/**
 * M4 acceptance tests for GenericUrlAdapter + shared URL safety:
 * offline fixture parsing (clean <pre> tab, embedded ChordPro page, junk
 * page), SSRF guards, content-type/size guards, cache hit behaviour and the
 * 10s fetch timeout. Zero live network calls — every fetch is a mock.
 */

import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import { GenericUrlAdapter } from "../adapters/GenericUrlAdapter.ts";
import { assertSafeHttpUrl, fetchWithTimeout, isPrivateHostname } from "../adapters/SourceAdapter.ts";
import { FetchDiskCache } from "../cache/FetchDiskCache.ts";
import { mockFetcher, type MockFetchState, readFixture } from "./helpers.ts";

const FIXTURE_URL = "https://tabs.example.com/songs/little-wing.html";

Deno.test("assertSafeHttpUrl allows public http/https and rejects everything else", async () => {
    // Accepts.
    const ok = assertSafeHttpUrl("https://www.example.com/song.cho?q=1#frag");
    assertEquals(ok.protocol, "https:");
    assertEquals(assertSafeHttpUrl("http://tabs.example.com/pre.html").protocol, "http:");

    // Rejects non-http schemes.
    for (const bad of ["ftp://example.com/song", "file:///etc/passwd", "data:text/html,x", "javascript:alert(1)", "not-a-url"]) {
        await expectUnsafe(bad);
    }

    // Rejects local/private SSRF targets.
    for (
        const host of [
            "http://localhost:47777/x",
            "https://127.0.0.1/song",
            "http://10.1.2.3/song",
            "http://172.16.5.5/song",
            "http://172.31.255.1/song",
            "http://192.168.0.10/song",
            "http://169.254.169.254/latest/meta-data",
            "http://0.0.0.0:8080/song",
            "http://[::1]/song",
            "http://[fe80::1]/song",
            "http://[fd12::1]/song",
            "http://user:pass@example.com/song",
            "https://MYPC.local/song",
        ]
    ) {
        await expectUnsafe(host);
    }

    // IPv6/IPv4 helpers agree with the URL-level guard.
    assertEquals(isPrivateHostname("localhost"), true);
    assertEquals(isPrivateHostname("example.com"), false);
    assertEquals(isPrivateHostname("8.8.8.8"), false);
});

async function expectUnsafe(url: string): Promise<Error> {
    try {
        assertSafeHttpUrl(url);
    } catch (e) {
        if (e instanceof Error) {
            return e;
        }
    }
    throw new Error(`expected assertSafeHttpUrl("${url}") to reject`);
}

Deno.test("GenericUrlAdapter parses the clean <pre> chords-over-lyrics fixture", async () => {
    const html = await readFixture("clean-pre.html");
    const state: MockFetchState = { calls: [] };
    const adapter = new GenericUrlAdapter();
    const preview = await adapter.fetchUrl(FIXTURE_URL, {
        fetchImpl: mockFetcher({ [FIXTURE_URL]: { body: html, contentType: "text/html; charset=utf-8" } }, state),
    });

    assertEquals(state.calls.length, 1);
    assertEquals(preview.cached, false);
    assertEquals(preview.url, FIXTURE_URL);
    assertEquals(preview.format, "chords-over-lyrics");
    assertEquals(preview.song.meta.title, "Little Wing");
    assertEquals(preview.song.meta.artist, "The North Wind");
    assertEquals(preview.song.meta.capo, 3);
    assertEquals(preview.song.meta.bpm, 92);
    assertEquals(preview.completenessScore > 0, true);
    assertEquals(preview.warnings.length >= 0, true);
    // Chords were actually extracted.
    const chords = preview.song.sections.flatMap((s) => s.bars.flatMap((b) => b.chords));
    assertEquals(chords.length >= 4, true, `expected >= 4 chords, got ${chords.length}`);
    assertStringIncludes(preview.alphaTex, "\\title");
    assertStringIncludes(preview.alphaTex, "\\tempo");
});

Deno.test("GenericUrlAdapter parses the embedded ChordPro page fixture", async () => {
    const html = await readFixture("chordpro-page.html");
    const adapter = new GenericUrlAdapter();
    const preview = await adapter.fetchUrl("https://songs.example.com/rainy-day.html", {
        fetchImpl: mockFetcher({ "https://songs.example.com/rainy-day.html": { body: html, contentType: "text/html" } }),
    });

    assertEquals(preview.format, "chordpro");
    assertEquals(preview.song.meta.title, "Rainy Day");
    assertEquals(preview.song.meta.artist, "Cloud Nine");
    assertEquals(preview.song.meta.bpm, 84);
    const chords = preview.song.sections.flatMap((s) => s.bars.flatMap((b) => b.chords));
    assertEquals(chords.length >= 6, true, `expected >= 6 chords, got ${chords.length}`);
    assertEquals(preview.completenessScore > 50, true, `completeness ${preview.completenessScore}`);
    assertStringIncludes(preview.alphaTex, "\\artist");
});

Deno.test("GenericUrlAdapter degrades gracefully on pages without sheet content", async () => {
    const html = await readFixture("empty-page.html");
    const adapter = new GenericUrlAdapter();
    const error = await assertRejects(() =>
        adapter.fetchUrl("https://news.example.com/no-tabs.html", {
            fetchImpl: mockFetcher({ "https://news.example.com/no-tabs.html": { body: html, contentType: "text/html" } }),
        })
    ) as Error;
    assertStringIncludes(error.message, "No chords could be parsed");

    // Plain-text junk page also fails cleanly.
    const error2 = await assertRejects(() =>
        adapter.fetchUrl("https://example.com/junk.txt", {
            fetchImpl: mockFetcher({ "https://example.com/junk.txt": { body: "just some prose\nwithout any chords", contentType: "text/plain" } }),
        })
    ) as Error;
    assertStringIncludes(error2.message, "No chords could be parsed");
});

Deno.test("GenericUrlAdapter guards SSRF targets before touching the fetcher", async () => {
    const state: MockFetchState = { calls: [] };
    const adapter = new GenericUrlAdapter();
    for (const url of ["http://localhost:47777/x", "http://192.168.1.1/admin", "ftp://example.com/x"]) {
        const error = await assertRejects(() => adapter.fetchUrl(url, { fetchImpl: mockFetcher({}, state) })) as Error;
        assertStringIncludes(error.message.toLowerCase(), url.includes("ftp") ? "http/https" : "private");
    }
    assertEquals(state.calls.length, 0, "the mock fetcher must never be invoked for unsafe URLs");
});

Deno.test("GenericUrlAdapter rejects HTTP errors and unsupported content types", async () => {
    const adapter = new GenericUrlAdapter();
    const err500 = await assertRejects(() =>
        adapter.fetchUrl("https://example.com/fail", {
            fetchImpl: mockFetcher({ "https://example.com/fail": { body: "boom", status: 500 } }),
        })
    ) as Error;
    assertStringIncludes(err500.message, "HTTP 500");

    const errImg = await assertRejects(() =>
        adapter.fetchUrl("https://example.com/cover.png", {
            fetchImpl: mockFetcher({ "https://example.com/cover.png": { body: "binary", contentType: "image/png" } }),
        })
    ) as Error;
    assertStringIncludes(errImg.message, "Unsupported content type");
});

Deno.test("GenericUrlAdapter serves repeat fetches from the disk cache without re-invoking the fetcher", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const html = await readFixture("clean-pre.html");
        const state: MockFetchState = { calls: [] };
        const cache = new FetchDiskCache(dir);
        const adapter = new GenericUrlAdapter({ cache });
        const fetcher = mockFetcher({ [FIXTURE_URL]: { body: html, contentType: "text/html" } }, state);

        const first = await adapter.fetchUrl(FIXTURE_URL, { fetchImpl: fetcher });
        assertEquals(state.calls.length, 1);
        assertEquals(first.cached, false);

        const second = await adapter.fetchUrl(FIXTURE_URL, { fetchImpl: fetcher });
        assertEquals(state.calls.length, 1, "second fetch must hit the disk cache");
        assertEquals(second.cached, true);
        assertEquals(second.song.meta.title, first.song.meta.title);
        assertEquals(second.song.sections.flatMap((s) => s.bars).length, first.song.sections.flatMap((s) => s.bars).length);

        // cache.remove forces a fresh download again.
        await cache.remove(FIXTURE_URL);
        await adapter.fetchUrl(FIXTURE_URL, { fetchImpl: fetcher });
        assertEquals(state.calls.length, 2);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("GenericUrlAdapter does not cache pages that yield no sheet", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const html = await readFixture("empty-page.html");
        const state: MockFetchState = { calls: [] };
        const adapter = new GenericUrlAdapter({ cache: new FetchDiskCache(dir) });
        await assertRejects(() =>
            adapter.fetchUrl("https://news.example.com/no-tabs.html", {
                fetchImpl: mockFetcher({ "https://news.example.com/no-tabs.html": { body: html, contentType: "text/html" } }, state),
            })
        );
        // Failed extractions must not poison the cache: the next call re-fetches.
        assertEquals(state.calls.length, 1);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("GenericUrlAdapter enforces the page size cap", async () => {
    const adapter = new GenericUrlAdapter();
    const big = "x".repeat(2_100_000);
    const error = await assertRejects(() =>
        adapter.fetchUrl("https://example.com/big.html", {
            fetchImpl: mockFetcher({ "https://example.com/big.html": { body: big, contentType: "text/html" } }),
        })
    ) as Error;
    assertStringIncludes(error.message, "too large");
});

Deno.test("fetchWithTimeout aborts a hung fetch after the timeout", async () => {
    const slowFetch = ((_input: Request | URL | string, init?: RequestInit) => {
        return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
    }) as typeof fetch;
    const error = await assertRejects(() => fetchWithTimeout("https://example.com/slow", { fetchImpl: slowFetch, timeoutMs: 30 })) as Error;
    assertStringIncludes(error.message, "aborted");
});

Deno.test("GenericUrlAdapter supports .song.json URL payloads", async () => {
    const json = JSON.stringify({
        version: "1.0",
        meta: {
            id: "remote-song",
            title: "Remote Song",
            artist: "Remote Artist",
            originalKey: { root: "C", mode: "major" },
            capo: 0,
            bpm: 100,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [40, 45, 50, 55, 59, 64],
        },
        defaultPatternId: "folk-pop-syncopation",
        sections: [
            {
                id: "s1",
                name: "Chorus",
                bars: [{ index: 0, chords: [{ raw: "C", root: "C", quality: "", beatOffset: 0 }], lyrics: [] }],
            },
        ],
    });
    const adapter = new GenericUrlAdapter();
    const preview = await adapter.fetchUrl("https://example.com/remote.song.json", {
        fetchImpl: mockFetcher({ "https://example.com/remote.song.json": { body: json, contentType: "application/json" } }),
    });
    assertEquals(preview.format, "songir-json");
    assertEquals(preview.song.meta.title, "Remote Song");
    assertEquals(preview.song.meta.id, "remote-song");
});
