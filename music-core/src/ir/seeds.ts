import type { ChordToken, NoteName, RhythmPattern, SectionIR, SongIR } from "./types.ts";
import { STANDARD_TUNING } from "../music/notes.ts";
import { parseChord, chordToToken } from "../music/chords.ts";

function chord(raw: string, beatOffset: number, durationBeats: number): ChordToken {
    const parsed = parseChord(raw);
    if (!parsed) {
        throw new Error(`Invalid seed chord: ${raw}`);
    }
    return chordToToken(parsed, beatOffset, durationBeats);
}

function section(id: string, name: string, startIndex: number, chordNames: string[], beatsPerBar: number): SectionIR {
    let index = startIndex;
    const bars = chordNames.map((name) => ({
        index: index++,
        chords: [chord(name, 0, beatsPerBar)],
        lyrics: [],
    }));
    return { id, name, bars };
}

export function createDemoFolkPopStrum(): SongIR {
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[]) => {
        const sec = section(id, name, nextIndex, chords, 4);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };

    add("intro", "Intro", ["Em", "C", "G", "D"]);
    add("verse", "Verse 1", ["Em", "C", "G", "D", "Em", "C", "G", "D"]);
    add("chorus", "Chorus", ["C", "G", "D", "Em", "C", "G", "D", "D"]);
    add("outro", "Outro", ["G"]);

    return {
        version: "1.0",
        meta: {
            id: "demo-folk-pop-strum",
            title: "Folk-Pop Strum",
            artist: "MyTabs Coach",
            originalKey: { root: "A", mode: "major" },
            capo: 2,
            bpm: 100,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "folk-pop-syncopation",
        sections,
    };
}

export function createDemoMelancholicArpeggio(): SongIR {
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[]) => {
        const sec = section(id, name, nextIndex, chords, 4);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };

    add("intro", "Intro", ["Am", "G", "F", "C"]);
    add("verse", "Verse 1", ["Am", "G", "F", "C", "Am", "G", "F", "C"]);
    add("chorus", "Chorus", ["Dm", "E7", "Am", "G", "Dm", "E7", "Am", "Am"]);
    add("outro", "Outro", ["F", "C"]);

    return {
        version: "1.0",
        meta: {
            id: "demo-melancholic-arpeggio",
            title: "Melancholic Arpeggio",
            artist: "MyTabs Coach",
            originalKey: { root: "A", mode: "minor" },
            capo: 0,
            bpm: 72,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "arpeggio-53231323",
        sections,
    };
}

export function createDemoWaltzTripletArpeggio(): SongIR {
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[]) => {
        const sec = section(id, name, nextIndex, chords, 3);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };

    add("intro", "Intro", ["Em", "Em"]);
    add("verse", "Verse 1", ["Em", "Am", "B7", "Em", "Em", "Am", "B7", "Em"]);
    add("outro", "Outro", ["Em"]);

    return {
        version: "1.0",
        meta: {
            id: "demo-waltz-triplet-arpeggio",
            title: "Waltz Triplet Arpeggio",
            artist: "MyTabs Coach",
            originalKey: { root: "E", mode: "minor" },
            capo: 0,
            bpm: 84,
            timeSignature: { numerator: 3, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "waltz-triplet-arpeggio",
        sections,
    };
}

export function createDemoScarboroughFair(): SongIR {
    // Traditional English ballad (public domain) — D Dorian / A minor feel.
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[], beatsPerBar = 4) => {
        const sec = section(id, name, nextIndex, chords, beatsPerBar);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };
    add("intro", "Intro", ["Am", "G", "Am", "G"]);
    add("verse", "Verse 1", ["Am", "G", "Am", "C", "Dm", "Am", "G", "Am"]);
    add("chorus", "Refrain", ["C", "G", "Am", "F", "C", "G", "Am", "Am"]);
    return {
        version: "1.0",
        meta: {
            id: "demo-scarborough-fair",
            title: "Scarborough Fair (traditional)",
            artist: "Traditional English Ballad",
            originalKey: { root: "A", mode: "minor" },
            capo: 0,
            bpm: 88,
            timeSignature: { numerator: 3, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "waltz-strum-3-4",
        sections,
    };
}

export function createDemoDannyBoy(): SongIR {
    // Traditional Irish melody (public domain) — slow 4/4 in G.
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[]) => {
        const sec = section(id, name, nextIndex, chords, 4);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };
    add("intro", "Intro", ["G", "G", "C", "G"]);
    add("verse", "Verse 1", ["G", "Em", "C", "G", "D", "G", "Em", "Am", "D", "G"]);
    add("chorus", "Refrain", ["G", "C", "G", "Em", "Am", "D", "G", "G"]);
    return {
        version: "1.0",
        meta: {
            id: "demo-danny-boy",
            title: "Danny Boy (traditional)",
            artist: "Traditional Irish Melody",
            originalKey: { root: "G", mode: "major" },
            capo: 0,
            bpm: 68,
            timeSignature: { numerator: 4, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "arpeggio-53231323",
        sections,
    };
}

export function createDemoAmazingGrace(): SongIR {
    // Traditional hymn (public domain) — 3/4 in G, gentle triplets.
    const sections: SectionIR[] = [];
    let nextIndex = 0;
    const add = (id: string, name: string, chords: string[]) => {
        const sec = section(id, name, nextIndex, chords, 3);
        nextIndex += sec.bars.length;
        sections.push(sec);
    };
    add("intro", "Intro", ["G", "C", "G"]);
    add("verse", "Verse 1", ["G", "C", "G", "G", "D", "G", "Em", "C", "G", "G", "C", "G"]);
    return {
        version: "1.0",
        meta: {
            id: "demo-amazing-grace",
            title: "Amazing Grace (traditional)",
            artist: "Traditional Hymn",
            originalKey: { root: "G", mode: "major" },
            capo: 0,
            bpm: 90,
            timeSignature: { numerator: 3, denominator: 4 },
            tuning: [...STANDARD_TUNING] as [number, number, number, number, number, number],
        },
        defaultPatternId: "waltz-triplet-arpeggio",
        sections,
    };
}

export const DEMO_SONGS: SongIR[] = [
    createDemoFolkPopStrum(),
    createDemoMelancholicArpeggio(),
    createDemoWaltzTripletArpeggio(),
    createDemoScarboroughFair(),
    createDemoDannyBoy(),
    createDemoAmazingGrace(),
];

/**
 * A tiny chord loop for the standalone Rhythm Lab: the user edits rhythm
 * patterns without opening any song. 4 bars of Em C G D in G major, 4/4.
 */
export function createRhythmLabLoop(): SongIR {
    const lab = createDemoFolkPopStrum();
    lab.meta = {
        ...lab.meta,
        id: "rhythm-lab-loop",
        title: "Rhythm Lab Loop",
        artist: "MyTabs Coach",
        bpm: 92,
    };
    // Keep only the 4-bar Em C G D intro as a standalone loop.
    lab.sections = lab.sections.slice(0, 1);
    let nextIndex = 0;
    for (const section of lab.sections) {
        for (const bar of section.bars) {
            bar.index = nextIndex++;
        }
    }
    lab.defaultPatternId = "driving-8th-strum";
    return lab;
}

export function getDemoSong(id: string): SongIR | undefined {
    return DEMO_SONGS.find((s) => s.meta.id === id);
}

export function cloneSong(song: SongIR): SongIR {
    return structuredClone(song);
}

export type { NoteName, RhythmPattern };
