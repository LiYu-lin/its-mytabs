<script setup lang="ts">
import { computed } from "vue";
import type { ChordVoicing, RetentionFinger } from "@music-core/music/voicing.ts";

/**
 * Compact SVG fretboard diagram with optional green retention-finger rings
 * (保留指) for the Next-Chord Look-ahead preview.
 */
const props = defineProps<{
    name?: string;
    voicing: ChordVoicing;
    retention?: RetentionFinger[];
    size?: number;
}>();

const WIDTH = 92;
const TOP = 26;
const BOTTOM = 10;
const STRING_GAP = 13.5;
const FRET_GAP = 19;
const FRET_ROWS = 5;

const height = computed(() => TOP + FRET_ROWS * FRET_GAP + BOTTOM);
const width = computed(() => (props.size ?? 1) * WIDTH);

// frets/fingers are [s6..s1]; draw left column = low E (6th string).
const strings = computed(() => [0, 1, 2, 3, 4, 5].map((i) => ({ x: 14 + i * STRING_GAP, index: i })));

const displayBase = computed(() => (props.voicing.baseFret > 1 ? props.voicing.baseFret : 1));
const showNut = computed(() => props.voicing.baseFret <= 1);

function fretY(fret: number): number {
    return TOP + (fret - displayBase.value + 0.5) * FRET_GAP;
}

function inRange(fret: number): boolean {
    return fret - displayBase.value >= 0 && fret - displayBase.value < FRET_ROWS;
}

interface Dot {
    x: number;
    y: number;
    finger: number;
    fret: number;
    stringIndex: number;
}

const dots = computed<Dot[]>(() => {
    const list: Dot[] = [];
    for (const s of strings.value) {
        const fret = props.voicing.frets[s.index];
        if (fret <= 0 || !inRange(fret)) continue;
        list.push({
            x: s.x,
            y: fretY(fret),
            finger: props.voicing.fingers[s.index],
            fret,
            stringIndex: s.index,
        });
    }
    return list;
});

const openStrings = computed(() => strings.value.filter((s) => props.voicing.frets[s.index] === 0));
const mutedStrings = computed(() => strings.value.filter((s) => props.voicing.frets[s.index] === -1));

/** Retention positions arrive as IR strings (1 = high E); index 0 = s6. */
const retentionPositions = computed(() => {
    const list = new Set<string>();
    for (const finger of props.retention ?? []) {
        list.add(`${6 - finger.string}:${finger.fret}`);
    }
    return list;
});

function isRetention(dot: Dot): boolean {
    return retentionPositions.value.has(`${dot.stringIndex}:${dot.fret}`);
}
</script>

<template>
    <div class="chord-diagram">
        <svg :width="width" :height="height" :viewBox="`0 0 ${WIDTH} ${height}`" role="img" :aria-label="`Chord ${name ?? voicing.name}`">
            <text v-if="name" class="diagram-name" :x="WIDTH / 2" y="14" text-anchor="middle">{{ name }}</text>
            <text v-if="!showNut" class="diagram-base" x="4" :y="TOP + 4">{{ displayBase }}</text>

            <!-- frets -->
            <line
                v-for="row in FRET_ROWS + 1"
                :key="`fret-${row}`"
                :x1="14 - STRING_GAP / 2"
                :x2="14 + 5 * STRING_GAP + STRING_GAP / 2"
                :y1="TOP + (row - 1) * FRET_GAP"
                :y2="TOP + (row - 1) * FRET_GAP"
                class="diagram-fret"
            />
            <!-- strings -->
            <line
                v-for="s in strings"
                :key="`string-${s.index}`"
                :x1="s.x"
                :x2="s.x"
                :y1="TOP"
                :y2="TOP + FRET_ROWS * FRET_GAP"
                class="diagram-string"
            />
            <!-- nut -->
            <line
                v-if="showNut"
                :x1="14 - STRING_GAP / 2"
                :x2="14 + 5 * STRING_GAP + STRING_GAP / 2"
                :y1="TOP"
                :y2="TOP"
                class="diagram-nut"
            />

            <!-- open / muted markers -->
            <circle v-for="s in openStrings" :key="`open-${s.index}`" :cx="s.x" :cy="TOP - 7" r="3.2" class="diagram-open" />
            <text v-for="s in mutedStrings" :key="`mute-${s.index}`" :x="s.x" :y="TOP - 3" text-anchor="middle" class="diagram-muted">×</text>

            <!-- finger dots -->
            <g v-for="dot in dots" :key="`dot-${dot.stringIndex}`">
                <circle v-if="isRetention(dot)" :cx="dot.x" :cy="dot.y" r="7.4" class="diagram-retention-ring" />
                <circle :cx="dot.x" :cy="dot.y" r="5.6" class="diagram-dot" />
                <text v-if="dot.finger > 0" :x="dot.x" :y="dot.y + 3" text-anchor="middle" class="diagram-finger">{{ dot.finger }}</text>
            </g>
        </svg>
        <div class="diagram-caption">{{ voicing.name }}</div>
    </div>
</template>

<style scoped lang="scss">
.chord-diagram {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    color: #d6d6d6;

    svg {
        display: block;
    }

    .diagram-name {
        fill: currentColor;
        font-size: 12px;
        font-weight: 600;
    }

    .diagram-base {
        fill: #9a9a9a;
        font-size: 9px;
    }

    .diagram-fret {
        stroke: #6f6f78;
        stroke-width: 1;
    }

    .diagram-string {
        stroke: #b9b9c2;
        stroke-width: 1.1;
    }

    .diagram-nut {
        stroke: #e8e8ee;
        stroke-width: 4;
    }

    .diagram-open {
        fill: none;
        stroke: #d6d6d6;
        stroke-width: 1.4;
    }

    .diagram-muted {
        fill: #9a9aa2;
        font-size: 11px;
    }

    .diagram-dot {
        fill: #35424e;
        stroke: #dfe6ee;
        stroke-width: 1;
    }

    .diagram-finger {
        fill: #f2f5f8;
        font-size: 8px;
        pointer-events: none;
    }

    .diagram-retention-ring {
        fill: none;
        stroke: #34c463;
        stroke-width: 2.4;
    }

    .diagram-caption {
        font-size: 0.72rem;
        color: #9a9aa2;
        margin-top: 2px;
        max-width: 110px;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
}
</style>
