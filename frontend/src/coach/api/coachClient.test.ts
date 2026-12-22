/**
 * Unit tests for the coach API client (M4): envelope handling, error paths
 * and the .song.json / .cho file readers — all against a mocked fetch, with
 * no real backend or network involved.
 */

import { afterEach, describe, expect, it } from "vitest";
import { coachHealth, deleteCoachSong, fetchCoachUrl, listCoachSongs, parseCoachContent, readSheetFile, saveCoachSong, searchCoachSources } from "./coachClient.ts";
import type { SongIR } from "@music-core/ir/types.ts";

const fetchCalls: string[] = [];
const originalFetch = globalThis.fetch;

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): void {
    globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        fetchCalls.push(url);
        return await handler(url, init);
    }) as typeof fetch;
}

afterEach(() => {
    globalThis.fetch = originalFetch;
    fetchCalls.length = 0;
});

const song: SongIR = {
    version: "1.0",
    meta: {
        id: "test-song",
        title: "Test Song",
        artist: "Tester",
        originalKey: { root: "G", mode: "major" },
        capo: 2,
        bpm: 96,
        timeSignature: { numerator: 4, denominator: 4 },
        tuning: [40, 45, 50, 55, 59, 64],
    },
    defaultPatternId: "folk-pop-syncopation",
    sections: [{ id: "s1", name: "Verse", bars: [{ index: 0, chords: [{ raw: "G", root: "G", quality: "", beatOffset: 0 }], lyrics: [] }] }],
};

describe("coach API client envelope handling", () => {
    it("unwraps { ok: true, data } responses and hits /api/coach/* paths", async () => {
        mockFetch(() => new Response(JSON.stringify({ ok: true, data: { status: "ok" } }), { status: 200 }));
        expect(await coachHealth()).toEqual({ status: "ok" });
        expect(fetchCalls[0]).toContain("/api/coach/health");
    });

    it("throws the backend error string for { ok: false, error }", async () => {
        mockFetch(() => new Response(JSON.stringify({ ok: false, error: "No chords could be parsed" }), { status: 400 }));
        await expect(parseCoachContent("nope")).rejects.toThrow("No chords could be parsed");
    });

    it("throws a readable error for non-JSON responses", async () => {
        mockFetch(() => new Response("<html>proxy error</html>", { status: 502 }));
        await expect(listCoachSongs()).rejects.toThrow("非 JSON 响应");
    });

    it("saves and deletes songs with the right methods", async () => {
        const bodies: string[] = [];
        mockFetch((_url, init) => {
            bodies.push(String(init?.body ?? ""));
            return new Response(JSON.stringify({ ok: true, data: { song: { id: "test-song" }, deleted: true } }), { status: 200 });
        });
        await saveCoachSong(song);
        await deleteCoachSong("test/song");
        expect(bodies[0]).toContain("Test Song");
        expect(fetchCalls[1]).toContain(encodeURIComponent("test/song"));
    });

    it("sends the url payload for /fetch/url and q for /fetch/search", async () => {
        const bodies: string[] = [];
        mockFetch((_url, init) => {
            bodies.push(String(init?.body ?? ""));
            return new Response(
                JSON.stringify({
                    ok: true,
                    data: init?.body && String(init.body).includes("url")
                        ? { song, warnings: [], completenessScore: 80, alphaTex: "", format: "chordpro", url: "x", cached: false, fetchedAt: "" }
                        : { query: "north", candidates: [{ title: "North", artist: "A", source: "s", url: "u", score: 90, previewMeta: {} }], warnings: [] },
                }),
                { status: 200 },
            );
        });
        const fetched = await fetchCoachUrl("https://example.com/x");
        expect(fetched.cached).toBe(false);
        const searched = await searchCoachSources("north wind");
        expect(searched.candidates[0].score).toBe(90);
        expect(bodies[0]).toContain("example.com");
    });
});

describe("readSheetFile", () => {
    function makeFile(name: string, content: string): File {
        return new File([content], name, { type: "text/plain" });
    }

    it("accepts a valid .song.json without any network call", async () => {
        mockFetch(() => new Response("{}", { status: 500 }));
        const result = await readSheetFile(makeFile("demo.song.json", JSON.stringify(song)));
        expect(result.song.meta.id).toBe("test-song");
        expect(result.format).toBe("songir-json");
        expect(fetchCalls.length).toBe(0); // .song.json must be validated locally
    });

    it("rejects a broken SongIR json file", async () => {
        mockFetch(() => new Response("{}", { status: 500 }));
        await expect(readSheetFile(makeFile("bad.song.json", "{version:'9'}"))).rejects.toThrow("SongIR");
    });

    it("routes .cho files through /parse as ChordPro", async () => {
        mockFetch((_url, init) => {
            const body = String(init?.body ?? "");
            expect(body).toContain('"format":"chordpro"');
            return new Response(
                JSON.stringify({ ok: true, data: { song, format: "chordpro", warnings: [], completenessScore: 90, alphaTex: "tex" } }),
                { status: 200 },
            );
        });
        const result = await readSheetFile(makeFile("rainy.cho", "{title: Rainy Day}"));
        expect(result.completenessScore).toBe(90);
    });

    it("routes .txt files through /parse with auto detection", async () => {
        mockFetch((_url, init) => {
            const body = String(init?.body ?? "");
            expect(body).toContain('"format":"auto"');
            return new Response(
                JSON.stringify({ ok: true, data: { song, format: "chords-over-lyrics", warnings: [], completenessScore: 70, alphaTex: "tex" } }),
                { status: 200 },
            );
        });
        const result = await readSheetFile(makeFile("sheet.txt", "C\nlyrics"));
        expect(result.format).toBe("chords-over-lyrics");
    });
});
