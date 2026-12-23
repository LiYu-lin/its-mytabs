<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import type { SongIR } from "@music-core/ir/types.ts";
import { AlphaTabCoachBridge } from "../audio/AlphaTabCoachBridge.ts";
import type { CoachTabApi } from "../tabApiTypes.ts";
import { getSharedCoachPlayer } from "../player/CoachPlayer.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";
import ImportFetchModal from "./ImportFetchModal.vue";
import FunctionalChart from "./FunctionalChart.vue";
import PracticeControlDock from "./PracticeControlDock.vue";
import RhythmStepGrid from "./RhythmStepGrid.vue";

/**
 * DualWorkspace (双视图工作台): view-mode switcher (Split | 功能谱 | 六线谱),
 * the built-in 3 Demo song loader and the coach panels. It wraps the existing
 * Tab.vue player page additively: the native `.gp` flow stays untouched and
 * the coach renders its own alphaTex into the same alphaTab container when a
 * demo/SongIR song is active (audio from the Web Audio coach, never both).
 */
const props = defineProps<{
    /** The live alphaTab API (or undefined before the player page finishes loading). */
    tabApi?: CoachTabApi;
    /** Recreate the native .gp view (exits demo/coach mode). */
    reloadNative?: () => Promise<void> | void;
    /** Native transport bridge (wired to Tab.vue's own player state). */
    nativeControls?: {
        playPause(): void;
        stop(): void;
        setSpeed(bpm: number): void;
    };
}>();

const store = useCoachStore();
const player = getSharedCoachPlayer();

const source = computed(() => store.state.source);
const viewMode = computed(() => store.state.viewMode);
const isCoachAudio = computed(() => store.isCoachAudioSource.value);

const showChart = computed(() => viewMode.value !== "tab" && store.functionalChart.value !== null);
const showRhythmPanels = computed(() => isCoachAudio.value);

let nativeBridge: AlphaTabCoachBridge | null = null;
/** Config snapshot of the currently built bridge; guards against rebuild loops. */
let nativeBridgeKey = "";
let texTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncedBar: number | null = null;
let scoreReadyOff: (() => void) | null = null;
const showImportModal = ref(false);

function nativePracticeKey(): string {
    const ab = store.state.abLoop;
    const st = store.state.speedTrainer;
    const md = store.state.muteDrop;
    // BPM is excluded: native speed is applied live via api.playbackSpeed and
    // rebuilding the bridge here would reset the Mute-Drop phase needlessly.
    return [ab.enabled, ab.startBar, ab.endBar, st.enabled, st.startBpm, st.targetBpm, st.stepBpm, st.loopsPerStep, md.enabled, md.playBars, md.muteBars].join("|");
}

// ---------------------------------------------------------------------------
// Native (.gp) mode: AlphaTabCoachBridge drives chart highlight, Speed Trainer
// and Mute-Drop; native alphaTab audio remains the single sound source.
// ---------------------------------------------------------------------------

function buildNativeBridge(api: CoachTabApi): void {
    detachNativeBridge();
    nativeBridge = new AlphaTabCoachBridge(api, {
        bpm: store.state.bpm,
        onBarChange: (info) => {
            store.setCursor({
                barIndex: info.barIndex,
                stepIndex: 0,
                beatInBar: 0,
                isCountIn: info.isCountIn,
                isGapMuted: info.isGapMuted,
                currentBpm: info.currentBpm,
                loopCount: info.loopCount,
            });
        },
    });
    nativeBridgeKey = nativePracticeKey();
    // Only (re)load the SongIR when the underlying song actually changed, so
    // config-change rebuilds never reset the user's practice controls.
    if (store.state.song?.meta.id !== nativeBridge.songIR.meta.id) {
        store.loadSong(nativeBridge.songIR, "native");
    }
    nativeBridge.attach();
}

function detachNativeBridge(): void {
    nativeBridge?.detach();
    nativeBridge = null;
}

function detachScoreReady(): void {
    scoreReadyOff?.();
    scoreReadyOff = null;
}

// Recreate the bridge when A-B loop / Speed Trainer / Mute-Drop / BPM change.
watch(nativePracticeKey, () => {
    const api = props.tabApi;
    if (source.value !== "native" || !api) return;
    if (nativePracticeKey() === nativeBridgeKey) return;
    buildNativeBridge(api);
    applyNativeLoop(api);
});

function applyNativeLoop(api: CoachTabApi): void {
    if (!store.state.abLoop.enabled) {
        // Leave alphaTab's own playback-range selection untouched.
        return;
    }
    const bars = api.score?.masterBars ?? [];
    const total = bars.length;
    if (total === 0) return;
    const start = Math.max(0, Math.min(store.state.abLoop.startBar, total - 1));
    const end = Math.max(start, Math.min(store.state.abLoop.endBar, total - 1));
    api.playbackRange = { startTick: bars[start].start, endTick: bars[end + 1]?.start ?? bars[end].start + 1 };
}

// ---------------------------------------------------------------------------
// Coach audio (demo / SongIR) mode
// ---------------------------------------------------------------------------

/**
 * alphaTab 1.8.4 NotationElement ids for labels that stack above bar 1 in
 * the compact coach view: GuitarTuning (8), EffectCapo (15), EffectTempo (33).
 * The coach controls already show BPM/capo/tuning, so the staff-side copies
 * are hidden here too (covers the embedded Tab.vue coach view).
 */
const COACH_HIDDEN_ELEMENTS = [8, 15, 33];

function hideCoachHeaderMarkers(api: CoachTabApi): void {
    const elements = api.settings?.notation?.elements;
    if (!elements || !(elements instanceof Map)) return;
    let changed = false;
    for (const id of COACH_HIDDEN_ELEMENTS) {
        if (elements.get(id) !== false) {
            elements.set(id, false);
            changed = true;
        }
    }
    if (changed) {
        api.updateSettings?.();
    }
}

function renderTexNow(): void {
    const api = props.tabApi;
    if (!api) return;
    const tex = store.alphaTex.value;
    if (!tex) return;
    try {
        hideCoachHeaderMarkers(api);
        api.tex(tex);
        lastSyncedBar = null;
    } catch (error) {
        console.error("Failed to render coach alphaTex", error);
    }
}

function scheduleTexRender(): void {
    if (texTimer !== null) {
        clearTimeout(texTimer);
    }
    texTimer = setTimeout(() => {
        texTimer = null;
        renderTexNow();
    }, 120);
}

// alphaTab follow: move its cursor to the active bar (visual only — we never
// call api.play() in coach mode, so no double audio).
watch(
    () => store.state.cursor?.barIndex,
    (barIndex) => {
        const api = props.tabApi;
        if (!api || barIndex === undefined || barIndex === null) return;
        if (!isCoachAudio.value) return;
        if (barIndex === lastSyncedBar) return;
        lastSyncedBar = barIndex;
        const bar = api.score?.masterBars[barIndex];
        if (bar) {
            api.tickPosition = bar.start;
        }
    },
);

async function onDemoSelect(demoId: string): Promise<void> {
    // Stop the native bridge highlight reactions and any native playback.
    detachNativeBridge();
    props.tabApi?.pause();
    store.loadDemo(demoId);
    store.setViewMode("split");
    renderTexNow();
}

/** ImportFetchModal hands us a parsed SongIR (imported/fetched/saved). */
function onLoadImportedSong(song: SongIR): void {
    showImportModal.value = false;
    detachNativeBridge();
    props.tabApi?.pause();
    store.loadSong(song, "songir");
    store.setViewMode("split");
    renderTexNow();
}

async function onBackToNative(): Promise<void> {
    store.clearSong();
    if (props.reloadNative) {
        await props.reloadNative();
    }
}

function onChartSeek(barIndex: number): void {
    if (isCoachAudio.value) {
        store.seekToBar(barIndex);
        return;
    }
    if (source.value === "native" && props.tabApi) {
        const bar = props.tabApi.score?.masterBars[barIndex];
        if (bar) {
            props.tabApi.tickPosition = bar.start;
        }
        nativeBridge?.seekToBar(barIndex);
    }
}

// ---------------------------------------------------------------------------
// Lifecycle wiring
// ---------------------------------------------------------------------------

// Attach when the alphaTab API appears / changes (demo songs re-render into
// the new container, otherwise the native bridge takes over).
/** Standalone CoachPage: wait for the first tex render before native work. */
function waitForScoreReady(api: CoachTabApi): void {
    detachScoreReady();
    if (!api.playerReady) return;
    const off = api.playerReady.on(() => {
        detachScoreReady();
        if (props.tabApi !== api || isCoachAudio.value || !api.score) return;
        buildNativeBridge(api);
        applyNativeLoop(api);
    });
    scoreReadyOff = off;
}

watch(
    () => props.tabApi,
    (api) => {
        if (!api) {
            detachScoreReady();
            detachNativeBridge();
            return;
        }
        if (isCoachAudio.value) {
            detachScoreReady();
            renderTexNow();
            return;
        }
        if (!api.score) {
            // No native score loaded yet (standalone CoachPage): stand by
            // until the first tex render fires playerReady.
            waitForScoreReady(api);
            return;
        }
        buildNativeBridge(api);
        applyNativeLoop(api);
    },
    { immediate: true },
);

// Live re-render of the compiled alphaTex on pattern/capo/transpose edits.
watch(
    () => store.alphaTex.value,
    () => {
        if (isCoachAudio.value) {
            scheduleTexRender();
        }
    },
);

// Stop everything when leaving the page or unmounting the workspace.
onUnmounted(() => {
    if (texTimer !== null) {
        clearTimeout(texTimer);
        texTimer = null;
    }
    detachScoreReady();
    store.forceStopAll();
    detachNativeBridge();
    store.clearSong();
});

// Keep the shared player registered while mounted.
player.attach();
</script>

<template>
    <div class="dual-workspace">
        <div class="dw-toolbar">
            <div class="btn-group btn-group-sm" role="group" aria-label="视图切换">
                <button class="btn" :class="viewMode === 'split' ? 'btn-light' : 'btn-outline-secondary'" @click="store.setViewMode('split')">
                    双视图
                </button>
                <button class="btn" :class="viewMode === 'functional' ? 'btn-light' : 'btn-outline-secondary'" @click="store.setViewMode('functional')">
                    纯功能谱
                </button>
                <button class="btn" :class="viewMode === 'tab' ? 'btn-light' : 'btn-outline-secondary'" @click="store.setViewMode('tab')">
                    纯六线谱
                </button>
            </div>

            <div class="dw-demo">
                <details class="dw-menu">
                    <summary>内置 Demo 曲目 ▾</summary>
                    <div class="dw-menu-body">
                        <button v-for="demo in store.demoSongs" :key="demo.meta.id" class="dw-menu-item" @click="onDemoSelect(demo.meta.id)">
                            <span class="dw-demo-name">{{ demo.meta.title }}</span>
                            <span class="dw-demo-meta">{{ demo.meta.bpm }} BPM · Capo {{ demo.meta.capo }}</span>
                        </button>
                    </div>
                </details>
            </div>

            <button class="dw-import-btn" title="导入 .cho/.txt/.song.json、粘贴谱面、抓取网页或联网搜索" @click="showImportModal = true">
                导入 / 抓谱
            </button>

            <div v-if="isCoachAudio" class="dw-active">
                <span class="dw-song-name">{{ store.state.song?.meta.title }}</span>
                <button v-if="props.reloadNative" class="btn btn-outline-secondary btn-sm" @click="onBackToNative">返回原谱</button>
            </div>
        </div>

        <div v-if="!store.state.song" class="dw-empty">
            选择上方「内置 Demo 曲目」或「导入 / 抓谱」加载一首歌，即可开始双视图带弹练习；也可以先去
            <router-link to="/rhythm-lab">节奏实验室</router-link> 单独练节奏型。
        </div>

        <div class="dw-panels">
            <FunctionalChart v-if="showChart" @seek="onChartSeek" />

            <template v-if="showRhythmPanels">
                <RhythmStepGrid />
                <PracticeControlDock mode="coach" />
            </template>

            <PracticeControlDock v-else-if="source === 'native'" mode="native" :native-controls="props.nativeControls" />
        </div>

        <ImportFetchModal v-if="showImportModal" @close="showImportModal = false" @load="onLoadImportedSong" />
    </div>
</template>

<style scoped lang="scss">
.dual-workspace {
    margin: 8px 0 14px;

    .dw-toolbar {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 8px;
    }

    .dw-menu {
        position: relative;

        summary {
            cursor: pointer;
            list-style: none;
            border: 1px solid #4a4a52;
            border-radius: 8px;
            padding: 4px 12px;
            font-size: 0.8rem;
            color: #a9c4e0;

            &::-webkit-details-marker {
                display: none;
            }
        }

        &[open] summary {
            border-color: #6f6f78;
        }

        .dw-menu-body {
            position: absolute;
            z-index: 40;
            margin-top: 6px;
            min-width: 250px;
            background: #23262c;
            border: 1px solid #4a4a52;
            border-radius: 10px;
            box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
            padding: 6px;
        }

        .dw-menu-item {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            width: 100%;
            padding: 6px 10px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: #d6d6d6;
            text-align: left;
            cursor: pointer;

            &:hover {
                background: rgba(255, 255, 255, 0.06);
            }

            .dw-demo-name {
                font-weight: 700;
                font-size: 0.84rem;
            }

            .dw-demo-meta {
                font-size: 0.7rem;
                color: #8f8f98;
            }
        }
    }

    .dw-active {
        display: flex;
        align-items: center;
        gap: 10px;

        .dw-song-name {
            font-size: 0.84rem;
            color: #ffd66b;
            font-weight: 600;
        }
    }

    .dw-import-btn {
        border: 1px solid #4a4a52;
        border-radius: 8px;
        padding: 4px 12px;
        font-size: 0.8rem;
        color: #ffd66b;
        background: transparent;
        cursor: pointer;

        &:hover {
            border-color: #6f6f78;
        }
    }

    .dw-panels {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .dw-empty {
        margin: 4px 0 10px;
        padding: 14px 16px;
        border: 1px dashed #4a4a52;
        border-radius: 10px;
        color: #9a9aa2;
        font-size: 0.84rem;

        a {
            color: #a9c4e0;
        }
    }
}
</style>
