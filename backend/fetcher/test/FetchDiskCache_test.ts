/**
 * M4 acceptance tests for FetchDiskCache (SHA-256 keying, TTL expiry,
 * corruption tolerance). Zero network access.
 */

import { assertEquals } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import * as path from "@std/path";
import { CACHE_FILE_SUFFIX, FetchDiskCache } from "../cache/FetchDiskCache.ts";

Deno.test("FetchDiskCache keys are deterministic SHA-256 hex digests", async () => {
    const key1 = await FetchDiskCache.keyFor("https://example.com/song.cho");
    const key2 = await FetchDiskCache.keyFor("https://example.com/song.cho");
    const key3 = await FetchDiskCache.keyFor("https://example.com/song.cho?ver=2");
    assertEquals(key1, key2);
    assertEquals(key1.length, 64);
    assertEquals(/^[0-9a-f]{64}$/.test(key1), true);
    assertEquals(key1 !== key3, true, "different URLs must map to different keys");
});

Deno.test("FetchDiskCache set/get roundtrip stores payload and timestamps", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const cache = new FetchDiskCache(dir);
        await cache.set("https://example.com/a", { status: 200, contentType: "text/html", body: "<pre>C G</pre>" }, 60_000);
        const entry = await cache.get("https://example.com/a");
        assertEquals(entry?.body, "<pre>C G</pre>");
        assertEquals(entry?.contentType, "text/html");
        assertEquals(entry?.status, 200);
        assertEquals(Date.parse(entry!.fetchedAt) <= Date.now(), true);
        assertEquals(Date.parse(entry!.expiresAt) > Date.now(), true);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("FetchDiskCache expires entries after the TTL", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const cache = new FetchDiskCache(dir);
        await cache.set("https://example.com/short", { status: 200, contentType: "text/plain", body: "sheet" }, 60_000);
        const fresh = await cache.get("https://example.com/short");
        assertEquals(fresh?.body, "sheet");
        // Force expiry deterministically (a real 10ms TTL can elapse during
        // slow disk I/O between set() and get(), so we rewrite the timestamp).
        const key = await FetchDiskCache.keyFor("https://example.com/short");
        const file = path.join(dir, `${key}${CACHE_FILE_SUFFIX}`);
        const entry = JSON.parse(await Deno.readTextFile(file));
        entry.expiresAt = new Date(Date.now() - 1000).toISOString();
        await Deno.writeTextFile(file, JSON.stringify(entry));
        assertEquals(await cache.get("https://example.com/short"), null, "expired entry is a miss");
        // The expired file was removed from disk.
        const remaining = [];
        for await (const f of Deno.readDir(dir)) {
            remaining.push(f.name);
        }
        assertEquals(remaining.length, 0);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("FetchDiskCache tolerates corrupt files and unknown keys", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const cache = new FetchDiskCache(dir);
        assertEquals(await cache.get("https://example.com/missing"), null);

        const key = await FetchDiskCache.keyFor("https://example.com/corrupt");
        await Deno.writeTextFile(path.join(dir, `${key}.cache.json`), "{broken");
        assertEquals(await cache.get("https://example.com/corrupt"), null);
        // The corrupt file is discarded instead of poisoning later reads.
        const files = [];
        for await (const f of Deno.readDir(dir)) {
            files.push(f.name);
        }
        assertEquals(files.length, 0);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("FetchDiskCache remove() and clear() manage files", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const cache = new FetchDiskCache(dir);
        await cache.set("https://example.com/x", { status: 200, contentType: "text/plain", body: "1" });
        await cache.set("https://example.com/y", { status: 200, contentType: "text/plain", body: "2" });
        await cache.remove("https://example.com/x");
        assertEquals(await cache.get("https://example.com/x"), null);
        assertEquals((await cache.get("https://example.com/y"))?.body, "2");
        assertEquals(await cache.clear(), 1);
        assertEquals(await cache.get("https://example.com/y"), null);
        // remove on a miss must not throw.
        await cache.remove("https://example.com/x");
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("FetchDiskCache rejects non-finite TTL by falling back to the default", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const cache = new FetchDiskCache(dir);
        await cache.set("https://example.com/t", { status: 200, contentType: "text/plain", body: "x" }, -5);
        const entry = await cache.get("https://example.com/t");
        assertEquals(entry?.body, "x");
        // Expires well within the default window (not immediately).
        assertEquals(Date.parse(entry!.expiresAt) - Date.parse(entry!.fetchedAt), 10 * 60 * 1000);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("FetchDiskCache get() never throws even if dir was deleted underneath", async () => {
    const dir = await Deno.makeTempDir();
    const cache = new FetchDiskCache(dir);
    await fs.emptyDir(dir);
    await Deno.remove(dir);
    assertEquals(await cache.get("https://example.com/none"), null);
});
