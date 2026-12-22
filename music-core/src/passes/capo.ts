import type { ChordToken, KeyMode, NoteName, SongIR } from "../ir/types.ts";
import { noteToPitchClass, pitchClassToNote, preferFlatsForKey, transposeNote } from "../music/notes.ts";
import { parseChord, transposeChord } from "../music/chords.ts";
import { clampCapo } from "../parsers/common.ts";

export interface KeyRef {
    root: NoteName;
    mode: KeyMode;
}

/**
 * The written (shape) key is the sounding key shifted down by the capo:
 * writtenKeyPc = (soundingKeyPc - capo) mod 12.
 */
export function getWrittenKey(song: Pick<SongIR, "meta">): KeyRef {
    const { root, mode } = song.meta.originalKey;
    const writtenRoot = pitchClassToNote(noteToPitchClass(root) - song.meta.capo, preferFlatsForKey(root, mode));
    return { root: writtenRoot, mode };
}

/**
 * Keep the sounding key fixed while moving the capo. Every written chord shape
 * (root and slash bass) shifts by (oldCapo - newCapo) semitones so that
 * writtenShapePitchClass + capo stays invariant.
 */
export function withCapo(song: SongIR, newCapo: number): SongIR {
    const clamped = clampCapo(newCapo);
    const oldCapo = song.meta.capo;
    const delta = oldCapo - clamped;
    const clone: SongIR = structuredClone(song);
    clone.meta.capo = clamped;

    if (delta === 0) {
        return clone;
    }

    const newWritten = getWrittenKey(clone);
    const preferFlats = preferFlatsForKey(newWritten.root, newWritten.mode);
    for (const section of clone.sections) {
        for (const bar of section.bars) {
            bar.chords = bar.chords.map((chord) => transposeChord(chord, delta, preferFlats));
            if (bar.tabNotes) {
                delete bar.tabNotes;
            }
        }
    }
    return clone;
}

/**
 * Shift the sounding key and every written chord by the same number of
 * semitones, keeping the capo unchanged. Functional degrees stay invariant.
 */
export function transposeKey(song: SongIR, semitones: number): SongIR {
    const clone: SongIR = structuredClone(song);
    const steps = Math.round(semitones);
    if (steps === 0) {
        return clone;
    }

    const oldRoot = clone.meta.originalKey.root;
    const mode = clone.meta.originalKey.mode;
    const oldKeyPc = noteToPitchClass(oldRoot);
    const newKeyPc = oldKeyPc + steps;
    const newRoot = pitchClassToNote(newKeyPc, preferFlatsForKey(pitchClassToNote(newKeyPc, true), mode));
    clone.meta.originalKey = { root: newRoot, mode };

    const newWritten = getWrittenKey(clone);
    const preferFlats = preferFlatsForKey(newWritten.root, newWritten.mode);
    for (const section of clone.sections) {
        for (const bar of section.bars) {
            bar.chords = bar.chords.map((chord) => transposeChord(chord, steps, preferFlats));
            if (bar.tabNotes) {
                delete bar.tabNotes;
            }
        }
    }
    return clone;
}

/** Convenience: transpose a single chord token by semitones. */
export function transposeChordToken(chord: ChordToken, semitones: number, preferFlats = false): ChordToken {
    return transposeChord(chord, semitones, preferFlats);
}

export function shiftChordForCapo(chord: ChordToken, oldCapo: number, newCapo: number, writtenKey: KeyRef): ChordToken {
    return transposeChord(chord, oldCapo - newCapo, preferFlatsForKey(writtenKey.root, writtenKey.mode));
}

export function transposeChordByName(raw: string, semitones: number, preferFlats = false): string | null {
    const parsed = parseChord(raw);
    if (!parsed) {
        return null;
    }
    const token = transposeChord(
        {
            raw: parsed.raw,
            root: parsed.root,
            quality: parsed.quality,
            ...(parsed.bass ? { bass: parsed.bass } : {}),
            beatOffset: 0,
        },
        semitones,
        preferFlats,
    );
    return token.raw;
}

export { transposeNote };

export class CapoPass {
    static withCapo(song: SongIR, newCapo: number): SongIR {
        return withCapo(song, newCapo);
    }

    static getWrittenKey(song: Pick<SongIR, "meta">): KeyRef {
        return getWrittenKey(song);
    }
}

export class TransposePass {
    static transposeKey(song: SongIR, semitones: number): SongIR {
        return transposeKey(song, semitones);
    }
}
