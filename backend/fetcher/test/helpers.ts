/**
 * Shared helpers for the M4 fetcher tests (offline fixtures, mock fetchers
 * and a minimal valid SongIR factory). No test in this directory may touch
 * the real network: every fetch is served from `mockFetcher` routes.
 */

import * as path from "@std/path";
import type { SongIR } from "../../../music-core/src/ir/types.ts";

const THIS_DIR = path.dirname(path.fromFileUrl(import.meta.url));

export async function readFixture(name: string): Promise<string> {
    return await Deno.readTextFile(path.join(THIS_DIR, "fixtures", name));
}

export interface MockRoute {
    body: string;
    contentType?: string;
    status?: number;
}

export interface MockFetchState {
    calls: string[];
}

/** Build a `typeof fetch` replacement that answers from in-memory routes. */
export function mockFetcher(routes: Record<string, MockRoute>, state?: MockFetchState): typeof fetch {
    return async (input: Request | URL | string): Promise<Response> => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        state?.calls.push(url);
        const route = routes[url];
        if (!route) {
            return new Response(`mock 404 for ${url}`, { status: 404 });
        }
        return new Response(route.body, {
            status: route.status ?? 200,
            headers: { "content-type": route.contentType ?? "text/plain; charset=utf-8" },
        });
    };
}

export function makeSong(id: string, overrides: Partial<SongIR> = {}): SongIR {
    return {
        version: "1.0",
        meta: {
            id,
            title: "Test Song",
            artist: "Test Artist",
            originalKey: { root: "G", mode: "major" },
            capo: 2,
            bpm: 96,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [40, 45, 50, 55, 59, 64],
        },
        defaultPatternId: "folk-pop-syncopation",
        sections: [
            {
                id: "section-1",
                name: "Verse",
                bars: [
                    {
                        index: 0,
                        chords: [
                            { raw: "G", root: "G", quality: "", beatOffset: 0 },
                            { raw: "D", root: "D", quality: "", beatOffset: 2 },
                        ],
                        lyrics: [{ beatOffset: 0, text: "hello world" }],
                    },
                    {
                        index: 1,
                        chords: [{ raw: "C", root: "C", quality: "", beatOffset: 0 }],
                        lyrics: [{ beatOffset: 0, text: "second bar" }],
                    },
                ],
            },
        ],
        ...overrides,
    };
}
