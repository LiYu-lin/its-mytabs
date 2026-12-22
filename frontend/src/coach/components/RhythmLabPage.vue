<script setup lang="ts">
import { computed, onMounted, onUnmounted } from "vue";
import { getSharedCoachPlayer } from "../player/CoachPlayer.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";
import FunctionalChart from "./FunctionalChart.vue";
import PracticeControlDock from "./PracticeControlDock.vue";
import RhythmStepGrid from "./RhythmStepGrid.vue";

/**
 * Rhythm Lab (节奏实验室): a dedicated nav entry where the user can edit and
 * audition any rhythm pattern without opening any song. Runs entirely on the
 * shared CoachPlayer + store with a small built-in chord loop.
 */
const store = useCoachStore();
const player = getSharedCoachPlayer();

onMounted(() => {
    player.attach();
    if (store.state.source !== "lab") {
        store.loadRhythmLab();
    }
});

onUnmounted(() => {
    store.forceStopAll();
});

const alphaTexPreview = computed(() => store.alphaTex.value);
const hasChart = computed(() => store.functionalChart.value !== null);

function onSeek(barIndex: number): void {
    store.seekToBar(barIndex);
}
</script>

<template>
    <div class="rhythm-lab">
        <div class="lab-header">
            <h3>节奏实验室</h3>
            <p class="lab-hint">
                无需打开任何歌曲：点击格子编辑节奏型，即可试听带弹音频并查看同步编译的 alphaTex 六线谱。
                左键切换动作，右键（扫弦为范围 / 琶音为琴弦）切换附加属性。
            </p>
        </div>

        <RhythmStepGrid />

        <PracticeControlDock mode="coach" :enable-space-shortcut="true" />

        <div v-if="hasChart" class="lab-chart">
            <FunctionalChart @seek="onSeek" />
        </div>

        <details class="lab-tex">
            <summary>查看同步编译的 alphaTex 六线谱</summary>
            <pre>{{ alphaTexPreview }}</pre>
        </details>
    </div>
</template>

<style scoped lang="scss">
.rhythm-lab {
    max-width: 1000px;
    margin: 0 auto;
    padding: 8px 4px 30px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: #d6d6d6;

    .lab-header {
        h3 {
            margin: 0 0 4px;
            color: #ffd66b;
            font-weight: 700;
        }

        .lab-hint {
            font-size: 0.78rem;
            color: #9a9aa2;
            margin: 0;
        }
    }

    .lab-chart {
        border: 1px solid #3c3b40;
        border-radius: 10px;
        padding: 4px 8px;
    }

    .lab-tex {
        summary {
            cursor: pointer;
            font-size: 0.78rem;
            color: #a9c4e0;
        }

        pre {
            margin-top: 8px;
            padding: 10px;
            max-height: 320px;
            overflow: auto;
            background: #17191d;
            border: 1px solid #3c3b40;
            border-radius: 8px;
            font-size: 0.68rem;
            color: #b9d4b9;
            white-space: pre-wrap;
        }
    }
}
</style>
