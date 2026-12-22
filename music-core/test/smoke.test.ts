import { describe, expect, it } from "vitest";
import * as core from "../src/index.ts";

describe("music-core smoke test", () => {
    it("exports the public API surface", () => {
        expect(typeof core.emitAlphaTex).toBe("function");
        expect(typeof core.compilePlayback).toBe("function");
        expect(typeof core.withCapo).toBe("function");
        expect(typeof core.transposeKey).toBe("function");
        expect(typeof core.parseChordPro).toBe("function");
        expect(typeof core.parseTextTab).toBe("function");
        expect(typeof core.autoDetect).toBe("function");
        expect(typeof core.fromAlphaTabScore).toBe("function");
        expect(typeof core.findRetentionFingers).toBe("function");
        expect(typeof core.detectKey).toBe("function");
        expect(typeof core.PracticeEngine).toBe("function");
        expect(core.DEMO_SONGS).toHaveLength(3);
        expect(core.BUILT_IN_PATTERNS).toHaveLength(8);
    });

    it("has zero DOM dependencies: compiles a demo end-to-end without window/document", () => {
        expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");
        expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined");

        const song = core.createDemoFolkPopStrum();
        const chart = core.FunctionalDegreePass.process(song, "nns");
        expect(chart.sections.length).toBeGreaterThan(0);
        const tex = core.emitAlphaTex(song);
        expect(tex.length).toBeGreaterThan(100);
        const timeline = core.compilePlayback(song);
        expect(timeline.guitarEvents.length).toBeGreaterThan(0);
        const lowered = core.AccompanimentLowerPass.lowerSong(song);
        expect(lowered.length).toBeGreaterThan(0);
        const engine = new core.PracticeEngine({
            bpm: song.meta.bpm,
            timeSignature: song.meta.timeSignature,
            totalBars: chart.sections.reduce((acc, s) => acc + s.bars.length, 0),
            loopStartBar: 0,
            loopEndBar: 1,
        });
        expect(engine.start().phase).toBe("countIn");
    });

    it("keeps core modules free of DOM/global references", () => {
        // A quick grep-style guard: no source file should reference window/document/setTimeout.
        const fs = require("node:fs");
        const path = require("node:path");
        const srcDir = path.join(__dirname, "..", "src");
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) walk(full);
                else if (entry.name.endsWith(".ts")) files.push(full);
            }
        };
        walk(srcDir);
        expect(files.length).toBeGreaterThan(10);
        for (const file of files) {
            const text = fs.readFileSync(file, "utf8");
            expect(text, `${file} references window`).not.toMatch(/\bwindow\./);
            expect(text, `${file} references document`).not.toMatch(/\bdocument\./);
            expect(text, `${file} references setTimeout`).not.toMatch(/\bsetTimeout\s*\(/);
            expect(text, `${file} references setInterval`).not.toMatch(/\bsetInterval\s*\(/);
        }
    });
});
