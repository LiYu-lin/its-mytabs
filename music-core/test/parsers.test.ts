import { describe, expect, it } from "vitest";
import { parseChordPro } from "../src/parsers/chordpro.ts";
import { parseTextTab } from "../src/parsers/textTab.ts";
import { autoDetect, detectFormat, scoreCompleteness } from "../src/parsers/autoDetect.ts";
import { fromAlphaTabScore } from "../src/parsers/fromAlphaTabScore.ts";

const CHORDPRO = `{title: Test Song}
{artist: Coach}
{key: G}
{capo: 2}
{tempo: 110}
{time: 4/4}
{start_of_verse: Verse 1}
[Em]Hello [C]world [G]again [D]now
{end_of_verse}
{start_of_chorus}
[C]Chorus [G]line [D]here
{end_of_chorus}`;

describe("ChordPro parser", () => {
    it("parses metadata, sections and chords with lyrics", () => {
        const { song, warnings } = parseChordPro(CHORDPRO);
        expect(warnings).toEqual([]);
        expect(song.meta.title).toBe("Test Song");
        expect(song.meta.artist).toBe("Coach");
        // Sounding key = written key (G) + capo (2) = A.
        expect(song.meta.originalKey).toEqual({ root: "A", mode: "major" });
        expect(song.meta.capo).toBe(2);
        expect(song.meta.bpm).toBe(110);
        expect(song.meta.timeSignature).toEqual({ numerator: 4, denominator: 4 });
        expect(song.sections.map((s) => s.name)).toEqual(["Verse 1", "Chorus"]);
        const verse = song.sections[0].bars[0];
        expect(verse.chords.map((c) => c.root + c.quality)).toEqual(["Em", "C", "G", "D"]);
        expect(verse.lyrics[0].text).toBe("Hello world again now");
        // Chord columns proportional to lyric width land within the 4-beat bar and in order.
        expect(verse.chords.map((c) => c.beatOffset)).toEqual([0, 1.25, 2.25, 3.5]);
    });

    it("handles ChordPro without metadata or sections", () => {
        const { song, warnings } = parseChordPro("[Am]One [F]two [C]three [G]four");
        expect(warnings).toEqual([]);
        expect(song.meta.title).toBe("Untitled");
        expect(song.sections).toHaveLength(1);
        expect(song.sections[0].bars[0].chords).toHaveLength(4);
    });

    it("warns about invalid metadata values and unknown chords", () => {
        const result = parseChordPro("{key: H}\n{capo: abc}\n{time: nope}\n[C]ok [Xyz]bad");
        expect(result.warnings.some((w) => w.includes("Invalid key"))).toBe(true);
        expect(result.warnings.some((w) => w.includes("Invalid capo"))).toBe(true);
        expect(result.warnings.some((w) => w.includes("Invalid time signature"))).toBe(true);
        expect(result.warnings.some((w) => w.includes("Unrecognized chord"))).toBe(true);
    });

    it("handles empty input gracefully", () => {
        const { song, warnings } = parseChordPro("");
        expect(song.sections[0].bars).toHaveLength(1);
        expect(warnings.length).toBeGreaterThan(0);
    });
});

describe("ChordsOverLyrics parser", () => {
    it("parses metadata headers, chord lines and maps columns to beats", () => {
        const text = `Title: My Sheet
Artist: Someone
Key: G
Capo: 2
Tempo: 96
Time: 4/4

Verse 1:
Em      C       G       D
Hello world again now`;
        const { song, warnings } = parseTextTab(text);
        expect(warnings).toEqual([]);
        expect(song.meta.title).toBe("My Sheet");
        expect(song.meta.artist).toBe("Someone");
        expect(song.meta.capo).toBe(2);
        expect(song.meta.bpm).toBe(96);
        // Written G + capo 2 = sounding A.
        expect(song.meta.originalKey).toEqual({ root: "A", mode: "major" });
        const bar = song.sections[0].bars[0];
        expect(bar.chords.map((c) => c.root + c.quality)).toEqual(["Em", "C", "G", "D"]);
        expect(bar.chords[0].beatOffset).toBe(0);
        // Em@0, C@8, G@16, D@24 against width max(21 lyric, 25) = 25 -> 0, 1.25, 2.5, 3.75.
        expect(bar.chords.map((c) => c.beatOffset)).toEqual([0, 1.25, 2.5, 3.75]);
        expect(bar.chords.every((c) => c.beatOffset < 4)).toBe(true);
        expect(bar.lyrics[0].text).toBe("Hello world again now");
    });

    it("handles CJK full-width characters when mapping columns", () => {
        const text = `主歌：
Em      C
你好世界`;
        const { song } = parseTextTab(text);
        const bar = song.sections[0].bars[0];
        expect(bar.chords).toHaveLength(2);
        expect(bar.chords[0].root).toBe("E");
        // "Em" starts at display column 0, "C" at column 8; lyric width = 8 (4 CJK chars * 2) -> beat 4 clamped to 3.5? (4 beats, ratio 1 => 4)
        expect(bar.chords[1].beatOffset).toBeGreaterThan(0);
        expect(bar.lyrics[0].text).toBe("你好世界");
    });

    it("strips Chinese metadata headers and maps 原调/选调/变调夹", () => {
        const text = `歌名：测试歌
原调：A
选调：G
变调夹：2
拍号：4/4
前奏：
G       D
啦啦啦啦啦`;
        const { song } = parseTextTab(text);
        expect(song.meta.title).toBe("测试歌");
        // 原调 A is the sounding key; 选调 G + capo 2 also equals A.
        expect(song.meta.originalKey).toEqual({ root: "A", mode: "major" });
        expect(song.meta.capo).toBe(2);
        expect(song.sections[0].name).toBe("Intro");
    });

    it("auto-detects plain text tab lines and section headers", () => {
        const text = `Intro:
C   G
la la
Chorus:
Am   F
ha ha`;
        const { song } = parseTextTab(text);
        expect(song.sections.map((s) => s.name)).toEqual(["Intro", "Chorus"]);
    });

    it("returns a single empty bar for an empty input with warnings", () => {
        const { song, warnings } = parseTextTab("");
        expect(warnings.some((w) => w.includes("No chord or lyric lines"))).toBe(true);
        expect(song.sections).toHaveLength(1);
        expect(song.sections[0].bars).toHaveLength(1);
    });
});

describe("autoDetect", () => {
    it("detects ChordPro content", () => {
        expect(detectFormat(CHORDPRO)).toBe("chordpro");
        const result = autoDetect(CHORDPRO);
        expect(result.format).toBe("chordpro");
        expect(result.song.meta.title).toBe("Test Song");
        expect(result.completenessScore).toBeGreaterThan(60);
    });

    it("detects chords-over-lyrics content", () => {
        const text = `Title: T\n\nEm      C      G      D\nHello world again now`;
        expect(detectFormat(text)).toBe("chords-over-lyrics");
        const result = autoDetect(text);
        expect(result.format).toBe("chords-over-lyrics");
        expect(result.song.sections[0].bars[0].chords).toHaveLength(4);
    });

    it("detects valid SongIR JSON and rejects malformed JSON", () => {
        const base = autoDetect(CHORDPRO).song;
        const json = JSON.stringify(base);
        expect(detectFormat(json)).toBe("songir-json");
        const result = autoDetect(json);
        expect(result.format).toBe("songir-json");
        expect(result.warnings).toEqual([]);
        expect(result.completenessScore).toBeGreaterThanOrEqual(60);

        const broken = autoDetect("{not valid json");
        expect(broken.completenessScore).toBeLessThan(20);
    });

    it("honours explicit format overrides", () => {
        const result = autoDetect("C  G\nla la", { format: "text" });
        expect(result.format).toBe("chords-over-lyrics");
        const empty = autoDetect("   ");
        expect(empty.warnings.length).toBeGreaterThan(0);
    });

    it("scores completeness lower when metadata is missing", () => {
        const rich = parseChordPro(CHORDPRO).song;
        const plain = autoDetect("C G\nla la").song;
        expect(scoreCompleteness(rich, [])).toBeGreaterThan(scoreCompleteness(plain, []));
        expect(scoreCompleteness(rich, ["warn1", "warn2"])).toBeLessThan(scoreCompleteness(rich, []));
    });
});

describe("fromAlphaTabScore", () => {
    it("extracts metadata, bars, time signatures, sections and beat chords", () => {
        const song = fromAlphaTabScore(
            {
                title: "GP Song",
                artist: "GPer",
                tempo: 95,
                capo: 3,
                tuning: [38, 45, 50, 55, 59, 64],
                timeSignature: { numerator: 4, denominator: 4 },
                masterBars: [
                    { timeSignatureNumerator: 4, timeSignatureDenominator: 4, section: { text: "Intro" } },
                    { timeSignatureNumerator: 4, timeSignatureDenominator: 4 },
                    { timeSignatureNumerator: 3, timeSignatureDenominator: 4, section: { text: "Verse" } },
                ],
                bars: [
                    {
                        beats: [
                            { chord: { name: "G" } },
                            { chord: { name: "D/F#" } },
                            { chord: null },
                            { chord: null },
                        ],
                    },
                    { chords: ["Em", "C"] },
                    { beats: [] },
                ],
            },
            { nativeTabId: "42" },
        );
        expect(song.meta.title).toBe("GP Song");
        expect(song.meta.artist).toBe("GPer");
        expect(song.meta.bpm).toBe(95);
        expect(song.meta.capo).toBe(3);
        expect(song.meta.tuning).toEqual([38, 45, 50, 55, 59, 64]);
        expect(song.meta.source).toEqual({ adapter: "alphatab", nativeTabId: "42" });
        expect(song.sections.map((s) => s.name)).toEqual(["Intro", "Verse"]);
        expect(song.sections[0].bars).toHaveLength(2);
        expect(song.sections[1].bars).toHaveLength(1);
        expect(song.sections[1].bars[0].timeSignature).toEqual({ numerator: 3, denominator: 4 });

        const introBar = song.sections[0].bars[0];
        expect(introBar.chords.map((c) => c.root + c.quality + (c.bass ? `/${c.bass}` : ""))).toEqual(["G", "D/F#"]);
        expect(introBar.chords.map((c) => c.beatOffset)).toEqual([0, 1]);
        const secondBar = song.sections[0].bars[1];
        expect(secondBar.chords.map((c) => c.raw)).toEqual(["Em", "C"]);
    });

    it("emits all bars even without chord annotations", () => {
        const song = fromAlphaTabScore({
            title: "",
            bars: [{ beats: [] }, { beats: [] }, { beats: [] }],
        });
        expect(song.meta.title).toBe("Untitled");
        expect(song.sections.flatMap((s) => s.bars)).toHaveLength(3);
        expect(song.sections[0].bars.every((b) => b.chords.length === 0)).toBe(true);
    });

    it("supports staves and track fallbacks", () => {
        const song = fromAlphaTabScore({
            title: "Track Fallback",
            tracks: [
                {
                    name: "Guitar",
                    staves: [
                        {
                            capo: 1,
                            tuning: [40, 45, 50, 55, 59, 64],
                            bars: [{ beats: [{ chord: "Am" }, { chord: "F" }] }],
                        },
                    ],
                },
            ],
        });
        expect(song.meta.capo).toBe(1);
        expect(song.sections[0].bars[0].chords.map((c) => c.raw)).toEqual(["Am", "F"]);
    });

    it("reads beats nested under real alphaTab voices[0].beats", () => {
        const song = fromAlphaTabScore({
            title: "Voice Nested",
            bars: [
                {
                    voices: [
                        { beats: [{ chord: { name: "C" } }, { chord: { name: "G" } }] },
                        { beats: [{ chord: { name: "F" } }] },
                    ],
                },
            ],
        });
        expect(song.sections[0].bars[0].chords.map((c) => c.raw)).toEqual(["C", "G"]);
    });

    it("honors explicit beatOffset quarter positions from the alphaTab bridge", () => {
        const song = fromAlphaTabScore({
            title: "Syncopated GP",
            timeSignature: { numerator: 4, denominator: 4 },
            bars: [
                {
                    beats: [
                        { chord: { name: "Em" }, beatOffset: 0 },
                        { chord: { name: "C" }, beatOffset: 1.5 },
                        { chord: { name: "G" }, beatOffset: 2.5 },
                    ],
                },
            ],
        });
        const bar = song.sections[0].bars[0];
        expect(bar.chords.map((c) => c.beatOffset)).toEqual([0, 1.5, 2.5]);
        // Duration falls back to the uniform beat spacing when unset.
        expect(bar.chords[1].durationBeats).toBeCloseTo(4 / 3, 6);
    });

    it("defaults tuning, tempo and key safely", () => {
        const song = fromAlphaTabScore({}, { tempo: 88 });
        expect(song.meta.tuning).toEqual([40, 45, 50, 55, 59, 64]);
        expect(song.meta.bpm).toBe(88);
        expect(song.meta.capo).toBe(0);
        expect(song.sections).toHaveLength(1);
    });
});
