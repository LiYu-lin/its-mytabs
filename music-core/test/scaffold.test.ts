import { describe, expect, it } from "vitest";

describe("music-core scaffold (M0)", () => {
    it("runs under Node with strict TypeScript and resolves installed dependencies", async () => {
        expect(typeof (globalThis as Record<string, unknown>).window).toBe("undefined");
        expect(typeof (globalThis as Record<string, unknown>).document).toBe("undefined");
        const chordsheetjs = await import("chordsheetjs");
        expect(typeof chordsheetjs.ChordProParser).toBe("function");
        const alphaTab = await import("@coderline/alphatab");
        expect(typeof alphaTab.importer.AlphaTexImporter).toBe("function");
        expect(typeof alphaTab.importer.ScoreLoader.loadAlphaTex).toBe("function");
    });
});
