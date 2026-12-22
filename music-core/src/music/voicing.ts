import type { ChordToken, NoteName } from "../ir/types.ts";
import { noteToPitchClass, pitchClassToNote } from "./notes.ts";
import { normalizeQuality, parseChord } from "./chords.ts";

export interface ChordVoicing {
    name: string;
    frets: [number, number, number, number, number, number]; // [s6..s1], -1=muted, 0=open
    fingers: [number, number, number, number, number, number]; // 0=open/muted, 1..4=index..pinky
    baseFret: number;
    bassString: 4 | 5 | 6;
    isBarre: boolean;
}

export interface RetentionFinger {
    string: 1 | 2 | 3 | 4 | 5 | 6;
    fret: number;
    fingerA: number;
    fingerB: number;
}

type Six = [number, number, number, number, number, number];

interface VoicingDef {
    frets: Six;
    fingers: Six;
    isBarre?: boolean;
    beginner?: { frets: Six; fingers: Six; isBarre?: boolean };
}

function bassStringOf(frets: Six): 4 | 5 | 6 {
    for (let i = 0; i < 3; i++) {
        if (frets[i] !== -1) {
            return (6 - i) as 4 | 5 | 6;
        }
    }
    return 6;
}

function baseFretOf(frets: Six, isBarre: boolean): number {
    const positive = frets.filter((f) => f > 0);
    const minPositive = positive.length > 0 ? Math.min(...positive) : 1;
    if (isBarre) {
        return minPositive;
    }
    return frets.some((f) => f === 0) ? 1 : minPositive;
}

function buildVoicing(name: string, def: VoicingDef, beginner = false): ChordVoicing {
    const source = beginner && def.beginner ? def.beginner : def;
    const isBarre = source.isBarre ?? def.isBarre ?? false;
    return {
        name,
        frets: [...source.frets] as Six,
        fingers: [...source.fingers] as Six,
        baseFret: baseFretOf(source.frets, isBarre),
        bassString: bassStringOf(source.frets),
        isBarre,
    };
}

const voicingDefs = new Map<string, VoicingDef>();
const beginnerOnly = new Map<string, { frets: Six; fingers: Six; isBarre?: boolean }>();

function register(root: NoteName, quality: string, frets: Six, fingers: Six, options: { isBarre?: boolean; beginner?: { frets: Six; fingers: Six; isBarre?: boolean } } = {}): void {
    const key = `${root}${quality}`;
    voicingDefs.set(key, { frets, fingers, isBarre: options.isBarre, beginner: options.beginner });
    if (options.beginner) {
        beginnerOnly.set(key, options.beginner);
    }
}

// Major triads
register("C", "", [-1, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]);
register("C#", "", [-1, 4, 6, 6, 6, 4], [0, 1, 3, 3, 3, 1], { isBarre: true });
register("D", "", [-1, -1, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]);
register("D#", "", [-1, 6, 5, 3, 4, 3], [0, 3, 2, 1, 4, 1]);
register("E", "", [0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]);
register("F", "", [1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1], {
    isBarre: true,
    beginner: { frets: [-1, -1, 3, 2, 1, 1], fingers: [0, 0, 3, 2, 1, 1], isBarre: false },
});
register("F#", "", [2, 4, 4, 3, 2, 2], [1, 3, 4, 2, 1, 1], { isBarre: true });
register("G", "", [3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3]);
register("G#", "", [4, 6, 6, 5, 4, 4], [1, 3, 4, 2, 1, 1], { isBarre: true });
register("A", "", [-1, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]);
register("A#", "", [-1, 1, 3, 3, 3, 1], [0, 1, 2, 3, 4, 1], {
    isBarre: true,
    beginner: { frets: [-1, 1, 3, 3, 3, -1], fingers: [0, 1, 3, 3, 4, 0], isBarre: false },
});
register("B", "", [-1, 2, 4, 4, 4, 2], [0, 1, 3, 3, 3, 1], {
    isBarre: true,
    beginner: { frets: [-1, 2, 4, 4, 4, -1], fingers: [0, 1, 3, 3, 4, 0], isBarre: false },
});

// Minor triads
register("C", "m", [-1, 3, 5, 5, 4, 3], [0, 1, 3, 4, 2, 1], { isBarre: true });
register("C#", "m", [-1, 4, 6, 6, 5, 4], [0, 1, 3, 4, 2, 1], {
    isBarre: true,
    beginner: { frets: [-1, -1, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], isBarre: false },
});
register("D", "m", [-1, -1, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1]);
register("D#", "m", [-1, 6, 8, 8, 7, 6], [0, 1, 3, 4, 2, 1], { isBarre: true });
register("E", "m", [0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]);
register("F", "m", [1, 3, 3, 1, 1, 1], [1, 3, 4, 1, 1, 1], {
    isBarre: true,
    beginner: { frets: [-1, -1, 3, 1, 1, 1], fingers: [0, 0, 3, 1, 1, 1], isBarre: false },
});
register("F#", "m", [2, 4, 4, 2, 2, 2], [1, 3, 4, 1, 1, 1], {
    isBarre: true,
    beginner: { frets: [-1, -1, 4, 2, 2, 2], fingers: [0, 0, 4, 1, 2, 3], isBarre: false },
});
register("G", "m", [3, 5, 5, 3, 3, 3], [1, 3, 4, 1, 1, 1], { isBarre: true });
register("G#", "m", [4, 6, 6, 4, 4, 4], [1, 3, 4, 1, 1, 1], { isBarre: true });
register("A", "m", [-1, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]);
register("A#", "m", [-1, 1, 3, 3, 2, 1], [0, 1, 3, 4, 2, 1], {
    isBarre: true,
    beginner: { frets: [-1, 1, 3, 3, 2, -1], fingers: [0, 1, 3, 4, 2, 0], isBarre: false },
});
register("B", "m", [-1, 2, 4, 4, 3, 2], [0, 1, 3, 4, 2, 1], {
    isBarre: true,
    beginner: { frets: [-1, 2, 4, 4, 3, -1], fingers: [0, 1, 3, 4, 2, 0], isBarre: false },
});

// Dominant 7th
register("C", "7", [-1, 3, 2, 3, 1, 0], [0, 3, 2, 4, 1, 0]);
register("C#", "7", [-1, 4, 6, 4, 6, 4], [0, 1, 3, 1, 4, 1], { isBarre: true });
register("D", "7", [-1, -1, 0, 2, 1, 2], [0, 0, 0, 1, 2, 3]);
register("D#", "7", [-1, 6, 5, 6, 1, 0], [0, 3, 2, 4, 1, 0]);
register("E", "7", [0, 2, 0, 1, 0, 0], [0, 2, 0, 1, 0, 0]);
register("F", "7", [1, 3, 1, 2, 1, 1], [1, 3, 1, 2, 1, 1], { isBarre: true });
register("F#", "7", [2, 4, 2, 3, 2, 2], [1, 3, 1, 2, 1, 1], { isBarre: true });
register("G", "7", [3, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 1]);
register("G#", "7", [4, 6, 4, 5, 4, 4], [1, 3, 1, 2, 1, 1], { isBarre: true });
register("A", "7", [-1, 0, 2, 0, 2, 0], [0, 0, 2, 0, 3, 0]);
register("A#", "7", [-1, 1, 3, 1, 3, 1], [0, 1, 3, 1, 4, 1], { isBarre: true });
register("B", "7", [-1, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4]);

// Major 7th
register("C", "maj7", [-1, 3, 2, 0, 0, 0], [0, 3, 2, 0, 0, 0]);
register("C#", "maj7", [-1, 4, 6, 5, 6, 4], [0, 1, 3, 2, 4, 1]);
register("D", "maj7", [-1, -1, 0, 2, 2, 2], [0, 0, 0, 1, 2, 3]);
register("D#", "maj7", [-1, 6, 8, 7, 8, 6], [0, 1, 3, 2, 4, 1]);
register("E", "maj7", [0, 2, 1, 1, 0, 0], [0, 3, 1, 2, 0, 0]);
register("F", "maj7", [1, 3, 3, 2, 1, 0], [1, 3, 4, 2, 1, 0]);
register("F#", "maj7", [2, 4, 4, 3, 2, 1], [1, 3, 4, 2, 1, 1]);
register("G", "maj7", [3, 2, 0, 0, 0, 2], [3, 2, 0, 0, 0, 1]);
register("G#", "maj7", [4, 6, 6, 5, 4, 3], [1, 3, 4, 2, 1, 1]);
register("A", "maj7", [-1, 0, 2, 1, 2, 0], [0, 0, 2, 1, 3, 0]);
register("A#", "maj7", [-1, 1, 3, 2, 3, 1], [0, 1, 3, 2, 4, 1]);
register("B", "maj7", [-1, 2, 4, 3, 4, 2], [0, 1, 3, 2, 4, 1]);

// Minor 7th
register("C", "m7", [-1, 3, 5, 3, 4, 3], [0, 1, 3, 1, 2, 1], { isBarre: true });
register("C#", "m7", [-1, 4, 6, 4, 5, 4], [0, 1, 3, 1, 2, 1], { isBarre: true });
register("D", "m7", [-1, -1, 0, 2, 1, 1], [0, 0, 0, 2, 1, 1]);
register("D#", "m7", [-1, 6, 8, 6, 7, 6], [0, 1, 3, 1, 2, 1], { isBarre: true });
register("E", "m7", [0, 2, 2, 0, 3, 0], [0, 2, 3, 0, 4, 0]);
register("F", "m7", [1, 3, 1, 1, 1, 1], [1, 3, 1, 1, 1, 1], { isBarre: true });
register("F#", "m7", [2, 4, 2, 2, 2, 2], [1, 3, 1, 1, 1, 1], { isBarre: true });
register("G", "m7", [3, 5, 3, 3, 3, 3], [1, 3, 1, 1, 1, 1], { isBarre: true });
register("G#", "m7", [4, 6, 4, 4, 4, 4], [1, 3, 1, 1, 1, 1], { isBarre: true });
register("A", "m7", [-1, 0, 2, 0, 1, 0], [0, 0, 2, 0, 1, 0]);
register("A#", "m7", [-1, 1, 3, 1, 2, 1], [0, 1, 3, 1, 2, 1], { isBarre: true });
register("B", "m7", [-1, 2, 4, 2, 3, 2], [0, 1, 3, 1, 2, 1], { isBarre: true });

// sus2 / sus4 / add9
register("C", "sus2", [-1, 3, 0, 0, 3, 3], [0, 2, 0, 0, 3, 4]);
register("D", "sus2", [-1, -1, 0, 2, 3, 0], [0, 0, 0, 1, 3, 0]);
register("E", "sus2", [0, 2, 4, 4, 0, 0], [0, 1, 3, 4, 0, 0]);
register("F", "sus2", [1, 3, 3, 0, 1, 1], [1, 3, 4, 0, 1, 1]);
register("G", "sus2", [3, 0, 0, 0, 3, 3], [1, 0, 0, 0, 3, 4]);
register("A", "sus2", [-1, 0, 2, 2, 0, 0], [0, 0, 1, 2, 0, 0]);
register("B", "sus2", [-1, 2, 4, 4, 2, 2], [0, 1, 3, 4, 2, 1]);

register("C", "sus4", [-1, 3, 3, 0, 1, 1], [0, 2, 3, 0, 1, 1]);
register("D", "sus4", [-1, -1, 0, 2, 3, 3], [0, 0, 0, 1, 3, 4]);
register("E", "sus4", [0, 2, 2, 2, 0, 0], [0, 2, 3, 4, 0, 0]);
register("F", "sus4", [1, 3, 3, 3, 1, 1], [1, 2, 3, 4, 1, 1], { isBarre: true });
register("G", "sus4", [3, 3, 0, 0, 1, 3], [2, 1, 0, 0, 3, 4]);
register("A", "sus4", [-1, 0, 2, 2, 3, 0], [0, 0, 1, 2, 3, 0]);
register("B", "sus4", [-1, 2, 4, 4, 5, 2], [0, 1, 3, 4, 4, 1]);

register("C", "add9", [-1, 3, 2, 0, 3, 3], [0, 2, 1, 0, 3, 4]);
register("D", "add9", [-1, 5, 4, 2, 3, 0], [0, 4, 3, 1, 2, 0]);
register("E", "add9", [0, 2, 4, 1, 0, 0], [0, 1, 4, 2, 0, 0]);
register("F", "add9", [1, 3, 3, 2, 1, 3], [1, 3, 4, 2, 1, 4]);
register("G", "add9", [3, 2, 0, 2, 0, 3], [3, 1, 0, 2, 0, 4]);
register("A", "add9", [-1, 0, 2, 4, 2, 0], [0, 0, 1, 4, 2, 0]);
register("B", "add9", [-1, 2, 4, 4, 2, 2], [0, 1, 3, 4, 2, 1]);

// A few explicit slash-bass voicings
register("G", "/B", [-1, 2, 0, 0, 0, 3], [0, 1, 0, 0, 0, 2]);
register("C", "/E", [0, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]);
register("C", "/G", [3, 3, 2, 0, 1, 0], [3, 4, 2, 0, 1, 0]);
register("D", "/F#", [2, 0, 0, 2, 3, 2], [1, 0, 0, 2, 4, 3]);

// Fill sus2 / sus4 / add9 for every root using movable A-shape barre templates.
{
    const sharpRoots: NoteName[] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    // Root pitch class on the open A string (s5) is A (9), so k = (pc - 9 + 12) % 12.
    for (let pc = 0; pc < 12; pc++) {
        const root = sharpRoots[pc];
        const k = (pc - 9 + 12) % 12;
        if (!voicingDefs.has(`${root}sus2`)) {
            register(root, "sus2", [-1, k, k + 2, k + 2, k, k], [0, 1, 3, 4, 1, 1]);
        }
        if (!voicingDefs.has(`${root}sus4`)) {
            register(root, "sus4", [-1, k, k + 2, k + 2, k + 3, k], [0, 1, 3, 4, 4, 1]);
        }
        if (!voicingDefs.has(`${root}add9`)) {
            register(root, "add9", [-1, k, k + 2, k + 4, k + 2, k], [0, 1, 2, 4, 3, 1]);
        }
    }
}

const ENHARMONIC: Record<string, NoteName> = {
    Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#",
    "C#": "C#", "D#": "D#", "F#": "F#", "G#": "G#", "A#": "A#",
    C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", B: "B",
};

function canonicalRoot(root: string): NoteName | null {
    return ENHARMONIC[root] ?? null;
}

function canonicalQuality(quality: string): string {
    const q = normalizeQuality(quality);
    if (q === "maj") return "";
    if (q === "min") return "m";
    if (q === "m7b5") return "m7";
    return q;
}

export class VoicingLibrary {
    private readonly standardCache = new Map<string, ChordVoicing>();
    private readonly beginnerCache = new Map<string, ChordVoicing>();

    private lookupKey(key: string): { defKey: string; def: VoicingDef } | null {
        const direct = voicingDefs.get(key);
        if (direct) {
            return { defKey: key, def: direct };
        }
        return null;
    }

    private resolveName(input: string | ChordToken): { mainKey: string; bass?: NoteName; exactKey?: string } | null {
        let raw: string;
        if (typeof input === "string") {
            raw = input.trim();
        } else {
            raw = `${input.root}${input.quality}${input.bass ? `/${input.bass}` : ""}`;
        }
        const parsed = parseChord(raw);
        if (!parsed) {
            return null;
        }
        const root = canonicalRoot(parsed.root);
        if (!root) return null;
        const bass = parsed.bass ? canonicalRoot(parsed.bass) ?? undefined : undefined;
        const quality = canonicalQuality(parsed.quality);
        const mainKey = `${root}${quality}`;
        const exactKey = bass ? `${root}${quality}/${bass}` : mainKey;
        return { mainKey, bass, exactKey };
    }

    get(input: string | ChordToken, options: { beginner?: boolean } = {}): ChordVoicing | undefined {
        const resolved = this.resolveName(input);
        if (!resolved) {
            return undefined;
        }
        const displayName = typeof input === "string" ? input.trim() : `${input.root}${input.quality}${input.bass ? `/${input.bass}` : ""}`;

        // Borrow the main voicing when a slash bass is not specifically registered.
        const defEntry = (resolved.exactKey ? this.lookupKey(resolved.exactKey) : null) ?? this.lookupKey(resolved.mainKey);
        if (!defEntry) {
            const baseKey = `${resolved.mainKey}`;
            const alt = voicingDefs.get(baseKey);
            if (!alt) return undefined;
            return this.build(displayName, alt, options.beginner ?? false, resolved.bass);
        }
        return this.build(displayName, defEntry.def, options.beginner ?? false, resolved.bass);
    }

    private build(displayName: string, def: VoicingDef, beginner: boolean, bass?: NoteName): ChordVoicing {
        const useBeginner = beginner && def.beginner !== undefined;
        const cache = useBeginner ? this.beginnerCache : this.standardCache;
        const cacheKey = displayName;
        const cached = cache.get(cacheKey);
        if (cached) {
            return cached;
        }
        const voicing = buildVoicing(displayName, def, useBeginner);
        if (bass) {
            const bassPc = noteToPitchClass(bass);
            for (let string = 6; string >= 4; string--) {
                const fret = voicing.frets[6 - string];
                if (fret < 0) continue;
                const openMidi = [40, 45, 50, 55, 59, 64][string - 1];
                if ((openMidi + fret) % 12 === bassPc) {
                    voicing.bassString = string as 4 | 5 | 6;
                    break;
                }
            }
        }
        cache.set(cacheKey, voicing);
        return voicing;
    }

    has(input: string | ChordToken): boolean {
        return this.get(input) !== undefined;
    }

    listNames(): string[] {
        return Array.from(voicingDefs.keys());
    }

    static get(input: string | ChordToken, options: { beginner?: boolean } = {}): ChordVoicing | undefined {
        return defaultVoicingLibrary.get(input, options);
    }
}

export const defaultVoicingLibrary = new VoicingLibrary();

export function getVoicing(input: string | ChordToken, beginner = false): ChordVoicing | undefined {
    return defaultVoicingLibrary.get(input, { beginner });
}

/**
 * Return every string where both voicings fret the same positive fret, so the
 * finger can stay planted across the chord change.
 */
export function findRetentionFingers(voicingA: ChordVoicing, voicingB: ChordVoicing): RetentionFinger[] {
    const result: RetentionFinger[] = [];
    // frets are ordered [s6..s1]; iterate from s1 to s6 for ascending string order.
    for (let index = 5; index >= 0; index--) {
        const fretA = voicingA.frets[index];
        const fretB = voicingB.frets[index];
        const string = (6 - index) as 1 | 2 | 3 | 4 | 5 | 6;
        if (fretA === fretB && fretA > 0) {
            result.push({
                string,
                fret: fretA,
                fingerA: voicingA.fingers[index],
                fingerB: voicingB.fingers[index],
            });
        }
    }
    return result;
}

export function isBeginnerFriendly(name: string): boolean {
    if (beginnerOnly.has(name)) {
        return true;
    }
    const parsed = parseChord(name);
    if (!parsed) return false;
    const root = canonicalRoot(parsed.root);
    if (!root) return false;
    return beginnerOnly.has(`${root}${canonicalQuality(parsed.quality)}`);
}

export { pitchClassToNote };
