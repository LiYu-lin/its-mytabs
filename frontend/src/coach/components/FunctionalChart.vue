<script setup lang="ts">
import { computed } from "vue";
import type { FunctionalBar, FunctionalChord, FunctionalSection } from "@music-core/passes/functional.ts";
import type { ChordToken } from "@music-core/ir/types.ts";
import { type ChordVoicing, findRetentionFingers, getVoicing, type RetentionFinger } from "@music-core/music/voicing.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";
import ChordDiagramSvg from "./ChordDiagramSvg.vue";

/**
 * Functional chart (功能谱): sectioned bar cards with NNS/Roman/chord names,
 * lyric alignment, clickable seek, live active-bar highlight and the
 * Next-Chord Look-ahead banner (下个和弦提前亮灯) shown on the last beat of
 * each bar with green retention-finger dots.
 */
const emit = defineEmits<{ (event: "seek", barIndex: number): void }>();

const store = useCoachStore();

interface FlatBar {
    section: FunctionalSection;
    bar: FunctionalBar;
    /** Global position (0-based) inside the flattened bar list. */
    flatIndex: number;
}

const flatBars = computed<FlatBar[]>(() => {
    const chart = store.functionalChart.value;
    if (!chart) return [];
    const list: FlatBar[] = [];
    let flatIndex = 0;
    for (const section of chart.sections) {
        for (const bar of section.bars) {
            list.push({ section, bar, flatIndex });
            flatIndex += 1;
        }
    }
    return list;
});

const cursor = computed(() => store.state.cursor);
const playing = computed(() => store.state.playState === "playing");
const beatsPerBar = computed(() => store.beatsPerBar.value);

function isActive(barIndex: number): boolean {
    return cursor.value !== null && cursor.value.barIndex === barIndex;
}

function isPast(barIndex: number): boolean {
    return cursor.value !== null && cursor.value.barIndex > barIndex;
}

/** Look-ahead fires during the last beat of the active bar. */
function showLookAhead(barIndex: number): boolean {
    const c = cursor.value;
    if (!c || !playing.value || c.barIndex !== barIndex || c.isCountIn) return false;
    return c.beatInBar >= beatsPerBar.value - 1;
}

function primaryChord(bar: FunctionalBar): FunctionalChord | null {
    return bar.chords[0] ?? null;
}

function nextFlat(flatIndex: number): FlatBar | null {
    return flatBars.value[flatIndex + 1] ?? null;
}

function voicingFor(chord: ChordToken | null, beginner: boolean): ChordVoicing | undefined {
    if (!chord) return undefined;
    return getVoicing(chord, beginner);
}

/** Retention fingers (保留指) between the currently sounding chord and the next. */
function retentionFor(current: ChordToken | null, next: ChordToken | null, beginner: boolean): RetentionFinger[] {
    const a = voicingFor(current, beginner);
    const b = voicingFor(next, beginner);
    if (!a || !b) return [];
    return findRetentionFingers(a, b);
}

/** Chord sounding right now inside the bar (for retention comparison). */
function activeChordToken(bar: FunctionalBar): ChordToken | null {
    const c = cursor.value;
    const beat = c ? Math.floor(c.beatInBar) : 0;
    return resolveChordToken(bar.chords, beat);
}

function resolveChordToken(chords: FunctionalChord[], beat: number): ChordToken | null {
    let found: ChordToken | null = null;
    for (const c of chords) {
        if (c.chord.beatOffset <= beat + 1e-6) {
            found = c.chord;
        }
    }
    return found ?? chords[0]?.chord ?? null;
}

function seek(barIndex: number): void {
    emit("seek", barIndex);
}

function sortedLyrics(bar: FunctionalBar): string {
    return [...bar.lyrics].sort((a, b) => a.beatOffset - b.beatOffset).map((l) => l.text).join(" ");
}

/** Look-ahead preview data for the currently active bar (last beat only). */
const lookahead = computed(() => {
    const c = cursor.value;
    if (!c || !playing.value || c.isCountIn) return null;
    const flat = flatBars.value.find((f) => f.bar.index === c.barIndex);
    if (!flat || c.beatInBar < beatsPerBar.value - 1) return null;
    const next = nextFlat(flat.flatIndex);
    const nextChord = next ? primaryChord(next.bar) : null;
    const voicing = voicingFor(nextChord?.chord ?? null, store.state.beginnerSimplify);
    if (!nextChord || !voicing) return null;
    return {
        barIndex: flat.bar.index,
        display: nextChord.display,
        voicing,
        retention: retentionFor(activeChordToken(flat.bar), nextChord.chord, store.state.beginnerSimplify),
    };
});
</script>

<template>
    <div v-if="flatBars.length > 0" class="functional-chart">
        <div v-for="group in flatBars" :key="`bar-${group.bar.index}`">
            <template v-if="group.flatIndex === 0 || flatBars[group.flatIndex - 1].section.id !== group.section.id">
                <div class="section-header">
                    <span class="section-name">{{ group.section.name }}</span>
                    <span class="section-key">{{ store.functionalChart.value?.key.root }} {{ store.functionalChart.value?.key.mode }}</span>
                </div>
            </template>
            <div
                class="bar-card"
                :class="{
                    'bar-active': isActive(group.bar.index),
                    'bar-past': isPast(group.bar.index) && !isActive(group.bar.index),
                    'has-lookahead': showLookAhead(group.bar.index),
                }"
                @click="seek(group.bar.index)"
            >
                <div class="bar-number">{{ group.bar.index + 1 }}</div>
                <div class="bar-chords">
                    <span v-for="(chord, i) in group.bar.chords" :key="i" class="bar-chord" :class="{ 'chord-secondary': i > 0 }">
                        {{ chord.display }}
                    </span>
                </div>
                <div v-if="group.bar.lyrics.length > 0" class="bar-lyrics">{{ sortedLyrics(group.bar) }}</div>

                <!-- Next-chord look-ahead banner on the last beat -->
                <div
                    v-if="lookahead && lookahead.barIndex === group.bar.index"
                    class="lookahead-banner"
                >
                    <span class="lookahead-label">下一和弦 →</span>
                    <ChordDiagramSvg
                        :name="lookahead.display"
                        :voicing="lookahead.voicing"
                        :retention="lookahead.retention"
                        :size="0.85"
                    />
                </div>
            </div>
        </div>
    </div>
    <div v-else class="functional-chart-empty">暂无可展示的和弦数据</div>
</template>

<style scoped lang="scss">
.functional-chart {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 2px;
    color: #d6d6d6;

    .section-header {
        display: flex;
        align-items: baseline;
        gap: 10px;
        margin: 10px 2px 4px;

        .section-name {
            font-weight: 700;
            font-size: 0.95rem;
            letter-spacing: 0.04em;
            color: #ffd66b;
        }

        .section-key {
            font-size: 0.72rem;
            color: #8f8f98;
        }
    }

    .bar-card {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 118px;
        padding: 6px 10px;
        border: 1px solid #3c3b40;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.02);
        cursor: pointer;
        transition: border-color 0.15s, background 0.15s, transform 0.1s;

        &:hover {
            border-color: #6f6f78;
        }

        &.bar-active {
            border-color: #4ea1ff;
            background: rgba(78, 161, 255, 0.12);
            transform: translateY(-1px);
            box-shadow: 0 0 0 2px rgba(78, 161, 255, 0.25);
            animation: bar-pulse 1s ease-in-out infinite alternate;
        }

        &.bar-past {
            opacity: 0.55;
        }

        .bar-number {
            font-size: 0.68rem;
            color: #8f8f98;
            min-width: 20px;
            text-align: right;
        }

        .bar-chords {
            display: flex;
            flex-direction: column;
            gap: 2px;

            .bar-chord {
                font-size: 1.15rem;
                font-weight: 700;
                line-height: 1.2;
                white-space: nowrap;

                &.chord-secondary {
                    font-size: 0.85rem;
                    color: #a9c4e0;
                }
            }
        }

        .bar-lyrics {
            font-size: 0.72rem;
            color: #9a9aa2;
            max-width: 160px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .lookahead-banner {
            position: absolute;
        }
    }

    .bar-card.has-lookahead {
        position: relative;

        .lookahead-banner {
            position: absolute;
            left: 50%;
            bottom: calc(100% + 4px);
            transform: translateX(-50%);
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 5px 9px;
            border-radius: 10px;
            background: rgba(30, 38, 48, 0.96);
            border: 1px solid #34c463;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
            z-index: 20;

            .lookahead-label {
                font-size: 0.7rem;
                color: #34c463;
                white-space: nowrap;
            }
        }
    }

    .functional-chart-empty,
    .functional-chart > .functional-chart-empty {
        color: #8f8f98;
        font-size: 0.85rem;
        padding: 12px;
    }
}

@keyframes bar-pulse {
    from {
        box-shadow: 0 0 0 2px rgba(78, 161, 255, 0.2);
    }
    to {
        box-shadow: 0 0 0 4px rgba(78, 161, 255, 0.38);
    }
}
</style>
