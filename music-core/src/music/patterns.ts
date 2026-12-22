import type { RhythmAction, RhythmPattern } from "../ir/types.ts";

type PluckStrings = Array<1 | 2 | 3 | 4 | 5 | 6 | "bass">;

const D: RhythmAction = { kind: "strum", direction: "down", accent: "normal" };
const DL: RhythmAction = { kind: "strum", direction: "down", accent: "light" };
const DH: RhythmAction = { kind: "strum", direction: "down", accent: "heavy" };
const U: RhythmAction = { kind: "strum", direction: "up", accent: "light" };
const M: RhythmAction = { kind: "mute", direction: "down" };
const S: RhythmAction = { kind: "sustain" };
const R: RhythmAction = { kind: "rest" };
const pluck = (strings: PluckStrings, finger?: "p" | "i" | "m" | "a"): RhythmAction =>
    ({ kind: "pluck", strings, ...(finger ? { finger } : {}) });

export const BUILT_IN_PATTERNS: RhythmPattern[] = [
    {
        id: "whole-note-anchor",
        name: "Whole-note Anchor",
        category: "strum",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [D, S, S, S, S, S, S, S],
    },
    {
        id: "basic-4-4-down",
        name: "Basic 4/4 Down-Strum",
        category: "strum",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [D, S, D, S, D, S, D, S],
    },
    {
        id: "folk-pop-syncopation",
        name: "Classic Folk-Pop Syncopation",
        category: "strum",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [D, S, DL, U, S, U, DL, U],
    },
    {
        id: "driving-8th-strum",
        name: "Driving 8th-Note Strum",
        category: "strum",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [D, U, D, U, D, U, D, U],
    },
    {
        id: "percussive-chuck-pop",
        name: "Percussive Chuck Pop",
        category: "strum",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [D, S, M, U, S, U, M, U],
    },
    {
        id: "arpeggio-53231323",
        name: "4/4 Classic Arpeggio 53231323",
        category: "arpeggio",
        timeSignature: { numerator: 4, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [
            pluck([5], "p"),
            pluck([3], "i"),
            pluck([2], "m"),
            pluck([3], "i"),
            pluck([1], "a"),
            pluck([3], "i"),
            pluck([2], "m"),
            pluck([3], "i"),
        ],
    },
    {
        id: "waltz-strum-3-4",
        name: "3/4 Waltz Strum",
        category: "strum",
        timeSignature: { numerator: 3, denominator: 4 },
        subdivisionPerBeat: 2,
        steps: [pluck(["bass"], "p"), S, D, S, D, S],
    },
    {
        id: "waltz-triplet-arpeggio",
        name: "3/4 Triplet Arpeggio",
        category: "arpeggio",
        timeSignature: { numerator: 3, denominator: 4 },
        subdivisionPerBeat: 3,
        steps: [
            pluck(["bass"], "p"),
            pluck([3], "a"),
            pluck([2], "m"),
            pluck([1], "i"),
            pluck([2], "m"),
            pluck([3], "a"),
            pluck([3], "a"),
            pluck([2], "m"),
            pluck([1], "i"),
        ],
    },
];

export const BUILT_IN_PATTERN_IDS = BUILT_IN_PATTERNS.map((p) => p.id);

export function getBuiltInPattern(id: string): RhythmPattern | undefined {
    return BUILT_IN_PATTERNS.find((p) => p.id === id);
}

export function findRhythmPattern(id: string | undefined, customPatterns?: RhythmPattern[]): RhythmPattern {
    if (id) {
        const custom = customPatterns?.find((p) => p.id === id);
        if (custom) {
            return custom;
        }
        const builtIn = getBuiltInPattern(id);
        if (builtIn) {
            return builtIn;
        }
    }
    return BUILT_IN_PATTERNS[0];
}

export function validatePattern(pattern: RhythmPattern): string[] {
    const errors: string[] = [];
    const expected = pattern.timeSignature.numerator * pattern.subdivisionPerBeat;
    if (pattern.steps.length !== expected) {
        errors.push(
            `Pattern "${pattern.id}" has ${pattern.steps.length} steps, expected ${expected} (${pattern.timeSignature.numerator} * ${pattern.subdivisionPerBeat})`,
        );
    }
    return errors;
}

export function clonePattern(pattern: RhythmPattern): RhythmPattern {
    return {
        ...pattern,
        timeSignature: { ...pattern.timeSignature },
        steps: pattern.steps.map((s) => ({ ...s } as RhythmAction)),
    };
}

export { DH };
