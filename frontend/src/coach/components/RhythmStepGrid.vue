<script setup lang="ts">
import { computed } from "vue";
import type { RhythmAction, RhythmPattern } from "@music-core/ir/types.ts";
import { BUILT_IN_PATTERNS } from "@music-core/music/patterns.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";

/**
 * Interactive step rhythm grid (步进节奏格子): adapts to the active pattern's
 * time signature/subdivision (4/4 eighth & sixteenth, 3/4 eighth & triplet),
 * click cycles the step action, right-click cycles strum subset / arpeggio
 * string, preset picker for the 8 built-in patterns and a live step cursor.
 */
const store = useCoachStore();

const pattern = computed<RhythmPattern | null>(() => store.activePattern.value);
const cursor = computed(() => store.state.cursor);
const playing = computed(() => store.state.playState === "playing");

const stepLabels = computed<string[]>(() => {
    const p = pattern.value;
    if (!p) return [];
    const labels: string[] = [];
    const sub = p.subdivisionPerBeat;
    const posLabels = sub === 3 ? ["", "trip", "let"] : sub === 4 ? ["", "e", "&", "a"] : ["", "&"];
    for (let beat = 0; beat < p.timeSignature.numerator; beat++) {
        for (let pos = 0; pos < sub; pos++) {
            labels.push(pos === 0 ? String(beat + 1) : posLabels[pos]);
        }
    }
    return labels;
});

function activeStepFor(barIndex: number): number | null {
    const c = cursor.value;
    if (!playing.value || !c || c.barIndex !== barIndex || c.isCountIn) return null;
    return c.stepIndex;
}

// -- editing -----------------------------------------------------------------

function labelOfAction(step: RhythmAction): { text: string; kind: string } {
    switch (step.kind) {
        case "strum":
            return step.direction === "up" ? { text: "↑", kind: "up" } : { text: "↓", kind: step.accent === "heavy" ? "down-heavy" : "down-light" };
        case "mute":
            return { text: "×", kind: "mute" };
        case "sustain":
            return { text: "—", kind: "sustain" };
        case "rest":
            return { text: "○", kind: "rest" };
        case "pluck": {
            const stringLabel = step.strings[0] === "bass" ? "B" : String(step.strings[0]);
            return { text: `${step.finger ?? "p"}·${stringLabel}`, kind: "pluck" };
        }
        default:
            return { text: "?", kind: "rest" };
    }
}

const STRUM_CYCLE: RhythmAction[] = [
    { kind: "strum", direction: "down", accent: "heavy" },
    { kind: "strum", direction: "down", accent: "light" },
    { kind: "strum", direction: "up", accent: "light" },
    { kind: "mute", direction: "down" },
    { kind: "sustain" },
    { kind: "rest" },
];

function strumIndex(step: RhythmAction): number {
    if (step.kind === "sustain") return 4;
    if (step.kind === "rest") return 5;
    if (step.kind === "mute") return 3;
    if (step.kind === "strum") {
        if (step.direction === "up") return 2;
        return step.accent === "heavy" ? 0 : 1;
    }
    return -1;
}

const FINGERS = ["p", "i", "m", "a"] as const;
const STRING_CYCLE: Array<1 | 2 | 3 | 4 | 5 | 6 | "bass"> = ["bass", 6, 5, 4, 3, 2, 1];

function cycleStep(step: RhythmAction, index: number, pattern_: RhythmPattern): RhythmAction {
    if (pattern_.category === "arpeggio") {
        if (step.kind === "pluck") {
            const finger = FINGERS[(FINGERS.indexOf(step.finger ?? "p") + 1) % FINGERS.length];
            return { ...step, finger };
        }
        return { kind: "pluck", strings: ["bass"], finger: "p" };
    }
    const current = strumIndex(step);
    const next = STRUM_CYCLE[(current + 1) % STRUM_CYCLE.length];
    // Keep an existing per-step string subset when cycling back to a strum.
    if (next.kind === "strum" && step.kind === "strum" && step.strings) {
        return { ...next, strings: step.strings };
    }
    return next;
}

function cycleSecondary(step: RhythmAction, pattern_: RhythmPattern): RhythmAction {
    if (pattern_.category === "arpeggio" && step.kind === "pluck") {
        const current = STRING_CYCLE.indexOf(step.strings[0]);
        const next = STRING_CYCLE[(current + 1) % STRING_CYCLE.length];
        return { ...step, strings: [next] };
    }
    if (step.kind === "strum") {
        const subsets = ["all", "bass", "treble"] as const;
        const current = subsets.indexOf(step.strings ?? "all");
        return { ...step, strings: subsets[(current + 1) % subsets.length] };
    }
    return step;
}

function onStepClick(index: number, alt: boolean): void {
    const p = pattern.value;
    if (!p) return;
    const steps = p.steps.map((s) => ({ ...s }) as RhythmAction);
    steps[index] = alt ? cycleSecondary(steps[index], p) : cycleStep(steps[index], index, p);
    store.applySteps(steps);
}

function onPresetChange(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    if (id) {
        store.setPattern(id);
    }
}

function patternMatchesSong(p: RhythmPattern): boolean {
    const song = store.displaySong.value;
    if (!song) return true;
    return p.timeSignature.numerator === song.meta.timeSignature.numerator && p.timeSignature.denominator === song.meta.timeSignature.denominator;
}
</script>

<template>
    <div v-if="pattern" class="rhythm-grid">
        <div class="grid-toolbar">
            <span class="grid-title">{{ pattern.name }}</span>
            <span class="grid-meter">{{ pattern.timeSignature.numerator }}/{{ pattern.timeSignature.denominator }} ·
                {{ pattern.subdivisionPerBeat === 3 ? "三连音" : pattern.subdivisionPerBeat === 4 ? "十六分" : "八分" }}</span>
            <select class="preset-select" :value="pattern.id" @change="onPresetChange">
                <option v-for="p in BUILT_IN_PATTERNS" :key="p.id" :value="p.id">
                    {{ p.name }}{{ patternMatchesSong(p) ? "" : ` (${p.timeSignature.numerator}/${p.timeSignature.denominator})` }}
                </option>
            </select>
        </div>

        <div class="step-row">
            <div
                v-for="(step, index) in pattern.steps"
                :key="index"
                class="step-cell"
                :class="[
                    labelOfAction(step).kind,
                    {
                        'step-active': activeStepFor(cursor?.barIndex ?? -1) === index,
                        'step-beat-start': index % pattern.subdivisionPerBeat === 0,
                    },
                ]"
                :title="'左键切换动作' + (pattern.category === 'arpeggio' ? '，右键换琴弦' : '，右键换扫弦范围')"
                @click.left.prevent="onStepClick(index, false)"
                @click.alt.prevent="onStepClick(index, true)"
                @contextmenu.prevent="onStepClick(index, true)"
            >
                <span class="step-label">{{ stepLabels[index] }}</span>
                <span class="step-action" :class="'action-' + labelOfAction(step).kind">{{ labelOfAction(step).text }}</span>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.rhythm-grid {
    padding: 6px 2px;
    color: #d6d6d6;

    .grid-toolbar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 8px;

        .grid-title {
            font-weight: 700;
            font-size: 0.92rem;
            color: #ffd66b;
        }

        .grid-meter {
            font-size: 0.72rem;
            color: #8f8f98;
        }

        .preset-select {
            margin-left: auto;
            background: #23262c;
            color: #d6d6d6;
            border: 1px solid #3c3b40;
            border-radius: 6px;
            font-size: 0.78rem;
            padding: 3px 6px;
            max-width: 240px;
        }
    }

    .step-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }

    .step-cell {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 52px;
        height: 52px;
        border: 1px solid #3c3b40;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.02);
        cursor: pointer;
        user-select: none;
        transition: border-color 0.12s, background 0.12s;

        &:hover {
            border-color: #6f6f78;
        }

        &.step-beat-start {
            border-left-width: 3px;
            border-left-color: #57575f;
        }

        &.step-active {
            border-color: #ffd66b;
            background: rgba(255, 214, 107, 0.16);
            box-shadow: 0 0 0 2px rgba(255, 214, 107, 0.3);
        }

        .step-label {
            font-size: 0.66rem;
            color: #8f8f98;
            line-height: 1;
        }

        .step-action {
            font-size: 1.05rem;
            font-weight: 700;
            line-height: 1.2;

            &.action-down-heavy {
                color: #ff9d5c;
                font-size: 1.25rem;
            }

            &.action-down-light {
                color: #d0a27a;
            }

            &.action-up {
                color: #7fd0ff;
            }

            &.action-mute {
                color: #ff7a7a;
            }

            &.action-sustain {
                color: #9ad09a;
            }

            &.action-rest {
                color: #7c7c85;
            }

            &.action-pluck {
                color: #c8b6ff;
                font-size: 0.9rem;
                font-weight: 600;
            }
        }
    }
}
</style>
