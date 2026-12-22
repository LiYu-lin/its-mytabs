/**
 * FetchDiskCache (M4): a small TTL disk cache for fetched tab pages.
 *
 * Cache keys are the SHA-256 hex digest of the request URL (or any caller
 * string), stored as `<key>.cache.json` files under a dedicated directory.
 * Expired entries are deleted on read and treated as misses, so a fetcher
 * using this cache transparently re-downloads stale pages.
 */

import * as fs from "@std/fs";
import * as path from "@std/path";

export const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
export const CACHE_FILE_SUFFIX = ".cache.json";

export interface CachedResponse {
    key: string;
    url: string;
    status: number;
    contentType: string;
    body: string;
    fetchedAt: string;
    expiresAt: string;
}

export interface CacheSetPayload {
    status: number;
    contentType: string;
    body: string;
}

export class FetchDiskCache {
    constructor(readonly dir: string) {}

    /** SHA-256 hex digest of the cache key string (URL by convention). */
    static async keyFor(key: string): Promise<string> {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }

    private async filePathFor(url: string): Promise<{ key: string; file: string }> {
        const key = await FetchDiskCache.keyFor(url);
        const file = path.join(this.dir, `${key}${CACHE_FILE_SUFFIX}`);
        return { key, file };
    }

    private parseEntry(raw: string): CachedResponse | null {
        try {
            const entry = JSON.parse(raw) as Partial<CachedResponse>;
            if (
                typeof entry.key !== "string" ||
                typeof entry.url !== "string" ||
                typeof entry.status !== "number" ||
                typeof entry.contentType !== "string" ||
                typeof entry.body !== "string" ||
                typeof entry.fetchedAt !== "string" ||
                typeof entry.expiresAt !== "string"
            ) {
                return null;
            }
            return entry as CachedResponse;
        } catch {
            return null;
        }
    }

    /** Returns the cached entry for `url`, or null on miss/expiry/corruption. */
    async get(url: string): Promise<CachedResponse | null> {
        const { key, file } = await this.filePathFor(url);
        if (!await fs.exists(file)) {
            return null;
        }
        let entry: CachedResponse | null;
        try {
            entry = this.parseEntry(await Deno.readTextFile(file));
        } catch {
            entry = null;
        }
        if (!entry) {
            // A corrupt cache file is simply discarded.
            await Deno.remove(file).catch(() => {});
            return null;
        }
        if (Date.now() >= Date.parse(entry.expiresAt)) {
            await Deno.remove(file).catch(() => {});
            return null;
        }
        return { ...entry, key };
    }

    async set(url: string, payload: CacheSetPayload, ttlMs: number = DEFAULT_CACHE_TTL_MS): Promise<CachedResponse> {
        await fs.ensureDir(this.dir);
        const { key, file } = await this.filePathFor(url);
        const now = Date.now();
        const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_CACHE_TTL_MS;
        const entry: CachedResponse = {
            key,
            url,
            status: payload.status,
            contentType: payload.contentType,
            body: payload.body,
            fetchedAt: new Date(now).toISOString(),
            expiresAt: new Date(now + ttl).toISOString(),
        };
        await Deno.writeTextFile(file, JSON.stringify(entry));
        return entry;
    }

    /** Remove the entry for `url` if present (never throws on a miss). */
    async remove(url: string): Promise<void> {
        const { file } = await this.filePathFor(url);
        await Deno.remove(file).catch(() => {});
    }

    /** Drop every cache file; returns the number of entries removed. */
    async clear(): Promise<number> {
        await fs.ensureDir(this.dir);
        let removed = 0;
        for await (const entry of Deno.readDir(this.dir)) {
            if (entry.isFile && entry.name.endsWith(CACHE_FILE_SUFFIX)) {
                await Deno.remove(path.join(this.dir, entry.name)).catch(() => {});
                removed += 1;
            }
        }
        return removed;
    }
}
