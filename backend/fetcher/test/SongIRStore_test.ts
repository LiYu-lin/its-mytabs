/**
 * M4 acceptance tests for SongIRStore (temp-directory isolated CRUD,
 * traversal protection, JSON validation). Zero network access.
 */

import { assertEquals, assertExists, assertRejects, assertStringIncludes } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import * as path from "@std/path";
import { SongIdError, SongIRStore, SongValidationError, validateSongId } from "../storage/SongIRStore.ts";
import { makeSong } from "./helpers.ts";

Deno.test("validateSongId rejects traversal and unsafe ids", () => {
    for (const bad of ["", "../evil", "..\\evil", "a/b", "a\\b", "..", ".", ".hidden", "id with space", "x".repeat(200)]) {
        const error = assertThrowsSongId(bad);
        assertExists(error);
    }
    // Safe ids pass validation and are returned unchanged.
    assertEquals(validateSongId("demo-folk-pop"), "demo-folk-pop");
    assertEquals(validateSongId("Song_01"), "Song_01");
});

function assertThrowsSongId(id: string): SongIdError {
    try {
        validateSongId(id);
    } catch (e) {
        if (e instanceof SongIdError) {
            return e;
        }
        throw e;
    }
    throw new Error(`expected SongIdError for "${id}"`);
}

Deno.test("SongIRStore save/get/list/delete CRUD roundtrip in a temp dir", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const store = new SongIRStore(dir);
        const song = makeSong("roundtrip-song");

        const summary = await store.save(song);
        assertEquals(summary.id, "roundtrip-song");
        assertEquals(summary.title, "Test Song");
        assertEquals(summary.capo, 2);
        assertEquals(summary.barCount, 2);
        assertEquals(summary.chordCount, 3);
        assertEquals(summary.key, "G");

        // File is stored as <id>.song.json inside the store dir.
        const file = path.join(dir, "roundtrip-song.song.json");
        assertEquals(await fs.exists(file), true);

        const loaded = await store.get("roundtrip-song");
        assertExists(loaded);
        assertEquals(loaded, song);

        // List shows the summary with a modification timestamp.
        const list = await store.list();
        assertEquals(list.length, 1);
        assertEquals(list[0].id, "roundtrip-song");
        assertEquals(list[0].modifiedAt.length > 0, true);

        // Overwrite keeps a single entry.
        const updated = makeSong("roundtrip-song", { defaultPatternId: "basic-4-strum" });
        await store.save(updated);
        const after = await store.list();
        assertEquals(after.length, 1);
        const reloaded = await store.get("roundtrip-song");
        assertEquals(reloaded?.defaultPatternId, "basic-4-strum");

        // Delete removes the file and reports missing afterwards.
        assertEquals(await store.delete("roundtrip-song"), true);
        assertEquals(await store.delete("roundtrip-song"), false);
        assertEquals(await store.get("roundtrip-song"), null);
        assertEquals(await store.list().then((l) => l.length), 0);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("SongIRStore refuses traversal ids and paths outside the store", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const store = new SongIRStore(dir);
        await assertRejects(
            () => store.get("../coach-songs-test"),
            SongIdError,
        );
        await assertRejects(
            () => store.get("..\\evil"),
            SongIdError,
        );
        await assertRejects(
            () => store.delete("../coach-songs-test"),
            SongIdError,
        );
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("SongIRStore validates the SongIR JSON shape on save and read", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const store = new SongIRStore(dir);

        // Missing sections / wrong version must fail validation.
        const broken = { ...makeSong("broken-song"), version: "2.0" };
        await assertRejects(
            () => store.save(broken as unknown as Parameters<typeof store.save>[0]),
            SongValidationError,
        );
        await assertRejects(
            () => store.save({} as Parameters<typeof store.save>[0]),
            SongValidationError,
        );

        // A corrupt sidecar surfaces as a validation error on read...
        const file = path.join(dir, "corrupt-song.song.json");
        await Deno.writeTextFile(file, "{ definitely not json");
        await assertRejects(
            () => store.get("corrupt-song"),
            SongValidationError,
        );

        // ...and list() skips corrupt files instead of throwing.
        await store.save(makeSong("healthy-song"));
        const list = await store.list();
        assertEquals(list.map((s) => s.id), ["healthy-song"]);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("SongIRStore rejects saving a song whose meta.id is not filesystem-safe", async () => {
    const dir = await Deno.makeTempDir();
    try {
        const store = new SongIRStore(dir);
        await assertRejects(
            () => store.save(makeSong("../escape")),
            SongIdError,
        );
        // Nothing may have been written outside the dir.
        const siblings = [];
        for await (const entry of Deno.readDir(path.resolve(dir, ".."))) {
            siblings.push(entry.name);
        }
        assertEquals(siblings.some((n) => n.includes("escape")), false);
    } finally {
        await fs.emptyDir(dir);
        await Deno.remove(dir);
    }
});

Deno.test("SongIRStore error messages stay readable", async () => {
    const store = new SongIRStore(await Deno.makeTempDir());
    const err = await assertRejects(() => store.getOrThrow("ghost-song")) as unknown;
    assertStringIncludes(String(err), "not found");
});
