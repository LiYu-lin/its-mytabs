<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import type { NotationElement } from "@coderline/alphatab";
import DualWorkspace from "./DualWorkspace.vue";
import type { CoachTabApi } from "../tabApiTypes.ts";
import { useCoachStore } from "../stores/useCoachStore.ts";

/**
 * CoachPage (Guitar Coach 独立入口, /coach): mounts the DualWorkspace with its
 * own alphaTab container so users can practice built-in demo songs, the saved
 * coach library and imported/fetched sheets without first uploading or opening
 * a native `.gp` file. The existing Tab.vue player page keeps its own
 * workspace and `.gp` playback flow untouched.
 */
const store = useCoachStore();

const containerRef = ref<HTMLElement | null>(null);
const tabApi = shallowRef<CoachTabApi | undefined>(undefined);
let api: CoachTabApi | null = null;
let disposed = false;

/** Mirror Tab.vue: functional-only view hides the tablature container. */
const tabHidden = computed(() => store.state.viewMode === "functional" && store.state.source !== null);

onMounted(async () => {
    if (!(containerRef.value instanceof HTMLElement)) return;
    const alphaTab = await import("@coderline/alphatab");
    if (disposed || !(containerRef.value instanceof HTMLElement)) return;
    const { ScrollMode, PlayerMode } = alphaTab;
    const notationElements = new Map<NotationElement, boolean>([
        [alphaTab.NotationElement.ScoreTitle, false],
        [alphaTab.NotationElement.ScoreSubTitle, false],
        [alphaTab.NotationElement.ScoreArtist, false],
        [alphaTab.NotationElement.ScoreAlbum, false],
        [alphaTab.NotationElement.ScoreWords, false],
        [alphaTab.NotationElement.ScoreMusic, false],
        [alphaTab.NotationElement.ScoreWordsAndMusic, false],
        [alphaTab.NotationElement.ScoreCopyright, false],
        // These all render on top of bar 1 and overlap each other in the
        // compact embedded coach view (tempo "= 92", "Capo. fret 2",
        // "Guitar Standard Tuning"). The coach UI shows BPM/capo/tuning in
        // its own controls, so hide the duplicated staff-side labels.
        [alphaTab.NotationElement.EffectTempo, false],
        [alphaTab.NotationElement.EffectCapo, false],
        [alphaTab.NotationElement.GuitarTuning, false],
    ]);
    const created = new alphaTab.AlphaTabApi(containerRef.value, {
        notation: {
            elements: notationElements,
        },
        core: {
            fontDirectory: "/font/",
            engine: "html5",
        },
        player: {
            enablePlayer: true,
            enableCursor: true,
            // Chart clicks / seeks run through the coach store; alphaTab is
            // display + cursor only here (audio comes from the Web Audio coach).
            enableUserInteraction: false,
            soundFont: "/soundfont/sonivox.sf2",
            scrollMode: ScrollMode.Off,
            playerMode: PlayerMode.EnabledSynthesizer,
        },
        display: {
            resources: {
                tablatureFont: "bold 14px Arial",
                barNumberColor: "#6D6D6D",
            },
        },
    });
    api = created as unknown as CoachTabApi;
    tabApi.value = api;
});

onUnmounted(() => {
    disposed = true;
    tabApi.value = undefined;
    api?.destroy();
    api = null;
});
</script>

<template>
    <div class="coach-page">
        <div class="coach-hero">
            <h3>Guitar Coach 谱房</h3>
            <p class="coach-hero-hint">
                无需上传 .gp：选内置 Demo、从本地谱库加载或直接导入/抓取中文弹唱谱，即可在
                功能谱 + 六线谱双视图下带弹练习（节拍器、预备拍、A-B 循环、阶梯提速、留白抽考）。
            </p>
        </div>

        <DualWorkspace :tab-api="tabApi" />

        <div v-show="!tabHidden" class="coach-tabwrap">
            <div ref="containerRef" class="coach-tab-container"></div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.coach-page {
    max-width: 1180px;
    margin: 0 auto;
    padding: 4px 10px 30px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: #d6d6d6;

    .coach-hero {
        h3 {
            margin: 0 0 4px;
            color: #ffd66b;
            font-weight: 700;
        }

        .coach-hero-hint {
            font-size: 0.8rem;
            color: #9a9aa2;
            margin: 0;
        }
    }

    .coach-tabwrap {
        border: 1px solid #3c3b40;
        border-radius: 10px;
        padding: 8px;
        overflow: hidden;

        .coach-tab-container {
            min-height: 320px;
        }
    }
}
</style>
