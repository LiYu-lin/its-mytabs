/**
 * M4 acceptance tests for PublicSourceAdapter: ranked candidate search over
 * pluggable providers with graceful degradation. Zero live network calls —
 * the Songsterr / GitHub endpoints are answered by a mock fetcher.
 */

import { assertEquals, assertStringIncludes } from "jsr:@std/assert@^1.0.17";
import { PublicSourceAdapter, songsterrProvider } from "../adapters/PublicSourceAdapter.ts";
import { assertSafeHttpUrl } from "../adapters/SourceAdapter.ts";
import { mockFetcher } from "./helpers.ts";

const SONGSTERR_URL = "https://www.songsterr.com/a/ra/songs.json?pattern=north%20wind";
const songsterrJson = JSON.stringify([
    { id: 101, title: "North Wind", artist: { name: "The Gales" }, tabs: [{ tabId: 9001, instrument: "guitar" }] },
    { id: 102, title: "North Wind Blues", artist: { name: "Storm Line" }, tabs: [{ tabId: 9002, instrument: "guitar" }] },
    { id: 103, title: "Completely Unrelated", artist: { name: "Other Band" }, tabs: [] },
]);

Deno.test("songsterr provider ranks candidates by completeness score", async () => {
    const adapter = new PublicSourceAdapter({ providers: [songsterrProvider] });
    const result = await adapter.search("north wind", {
        fetchImpl: mockFetcher({ [SONGSTERR_URL]: { body: songsterrJson, contentType: "application/json" } }),
    });

    assertEquals(result.candidates.length, 3);
    // Exact-title match must outrank partial/unrelated matches.
    assertEquals(result.candidates[0].title, "North Wind");
    for (const candidate of result.candidates) {
        assertStringIncludes(candidate.source, "public-source/songsterr");
        assertEquals(candidate.previewMeta.format, "guitarpro");
        assertEquals(typeof candidate.url, "string");
        assertEquals(candidate.score >= 0 && candidate.score <= 100, true);
    }
    // Descending score order.
    assertEquals(result.candidates[0].score >= result.candidates[1].score, true);
    assertEquals(result.candidates[1].score >= result.candidates[2].score, true);
    // Candidate URLs must be previewable http/https targets.
    assertEquals(assertSafeHttpUrl(result.candidates[0].url).hostname, "www.songsterr.com");
});

Deno.test("PublicSourceAdapter degrades gracefully when the provider fails", async () => {
    const adapter = new PublicSourceAdapter({ providers: [songsterrProvider] });

    // Network exception.
    const failing = (_url: Request | URL | string) => Promise.reject(new Error("network down"));
    const degraded = await adapter.search("anything", { fetchImpl: failing as typeof fetch });
    assertEquals(degraded.candidates, []);
    assertEquals(degraded.warnings.length, 1);
    assertStringIncludes(degraded.warnings[0], "songsterr");

    // HTTP error.
    const httpError = await adapter.search("anything", {
        fetchImpl: mockFetcher({ "https://www.songsterr.com/a/ra/songs.json?pattern=anything": { body: "", status: 503 } }),
    });
    assertEquals(httpError.candidates, []);
    assertStringIncludes(httpError.warnings.join(" "), "HTTP 503");

    // Broken JSON body.
    const brokenJson = await adapter.search("anything", {
        fetchImpl: mockFetcher({ [SONGSTERR_URL]: { body: "{not json", contentType: "application/json" } }),
    });
    assertEquals(brokenJson.candidates, []);
    assertEquals(brokenJson.warnings.length, 1);
});

Deno.test("PublicSourceAdapter keeps searching when one provider fails but another works", async () => {
    const goodProvider = {
        id: "fixture-provider",
        async search(query: string) {
            return [{
                title: query,
                artist: "Fixture Artist",
                source: "fixture-provider",
                url: `https://raw.example.com/${encodeURIComponent(query)}.cho`,
                score: 80,
                previewMeta: { format: "chordpro-text" },
            }];
        },
    };
    const adapter = new PublicSourceAdapter({ providers: [songsterrProvider, goodProvider] });
    const result = await adapter.search("north wind", {
        fetchImpl: mockFetcher({ [SONGSTERR_URL]: { body: "", status: 429 } }),
    });
    assertEquals(result.candidates.length, 1);
    assertEquals(result.candidates[0].title, "north wind");
    assertStringIncludes(result.warnings.join(" "), "songsterr");
});

Deno.test("PublicSourceAdapter github-chordpro provider maps code-search items to raw URLs", async () => {
    const { githubChordProProvider } = await import("../adapters/PublicSourceAdapter.ts");
    const withGithub = new PublicSourceAdapter({ providers: [githubChordProProvider("test-token")] });

    const result = await withGithub.search("rainy day", {
        fetchImpl: mockFetcher({
            "https://api.github.com/search/code?q=rainy%20day%20(extension%3Acho%20OR%20extension%3Achordpro%20OR%20extension%3Apro%20OR%20extension%3Acrd)&per_page=10": {
                body: JSON.stringify({
                    items: [
                        {
                            name: "rainy-day.cho",
                            path: "songs/rainy-day.cho",
                            html_url: "https://github.com/open-corpus/chords/blob/main/songs/rainy-day.cho",
                            repository: { full_name: "open-corpus/chords" },
                        },
                    ],
                }),
                contentType: "application/json",
            },
        }),
    });

    assertEquals(result.candidates.length, 1);
    assertEquals(result.candidates[0].title, "rainy day");
    assertEquals(result.candidates[0].url, "https://raw.githubusercontent.com/open-corpus/chords/main/songs/rainy-day.cho");
    assertEquals(result.candidates[0].previewMeta.format, "chordpro-text");
    assertStringIncludes(result.candidates[0].source, "github-chordpro");
});

Deno.test("PublicSourceAdapter github provider degrades without a token", async () => {
    const { githubChordProProvider } = await import("../adapters/PublicSourceAdapter.ts");
    const adapter = new PublicSourceAdapter({ providers: [githubChordProProvider(undefined)] });
    const result = await adapter.search("rainy day", { fetchImpl: mockFetcher({}) });
    assertEquals(result.candidates, []);
    assertStringIncludes(result.warnings.join(" "), "MYTABS_GITHUB_TOKEN");
});

Deno.test("PublicSourceAdapter handles empty and whitespace-only queries", async () => {
    const adapter = new PublicSourceAdapter({ providers: [songsterrProvider] });
    const empty = await adapter.search("", { fetchImpl: mockFetcher({}) });
    assertEquals(empty.candidates, []);
    assertStringIncludes(empty.warnings.join(" "), "empty");

    const blank = await adapter.search("   ", { fetchImpl: mockFetcher({}) });
    assertEquals(blank.candidates, []);
    assertStringIncludes(blank.warnings.join(" "), "empty");
});
