<script setup lang="ts">
import { computed, onMounted, onUnmounted } from "vue";
import { useCoachStore } from "../stores/useCoachStore.ts";

/**
 * Practice control dock (练习控制台): transport with Space shortcut, BPM
 * slider, count-in, A-B loop pickers, Speed Trainer & Mute-Drop popovers and
 * the 2-stem mixer (metronome beat/subdivision + guitar volume/mute).
 * `mode="native"` routes transport/speed to the alphaTab player instead.
 */
const props = defineProps<{
    mode: "coach" | "native";
    nativeControls?: {
        playPause(): void;
        stop(): void;
        setSpeed(bpm: number): void;
    };
    enableSpaceShortcut?: boolean;
}>();

const store = useCoachStore();

const totalBars = computed(() => store.totalBars.value);
const barOptions = computed(() => Array.from({ length: totalBars.value }, (_, i) => i));
const playing = computed(() => store.state.playState === "playing");
const paused = computed(() => store.state.playState === "paused");
const cursor = computed(() => store.state.cursor);

const displayBpm = computed<number>(() => {
    if (props.mode === "native") return store.state.bpm;
    return cursor.value?.currentBpm ?? store.state.bpm;
});

function onPlayPause(): void {
    if (props.mode === "native") {
        props.nativeControls?.playPause();
        return;
    }
    store.togglePlay();
}

function onStop(): void {
    if (props.mode === "native") {
        props.nativeControls?.stop();
        return;
    }
    store.stop();
}

function onBpmInput(event: Event): void {
    const bpm = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(bpm)) return;
    if (props.mode === "native") {
        store.setBpm(bpm);
        props.nativeControls?.setSpeed(store.state.bpm);
        return;
    }
    store.setBpm(bpm);
}

function onCountIn(event: Event): void {
    store.setCountInBars(Number((event.target as HTMLSelectElement).value));
}

function toggleAbLoop(event: Event): void {
    store.setAbLoop((event.target as HTMLInputElement).checked);
}

function onAbStart(event: Event): void {
    store.setAbLoop(store.state.abLoop.enabled, Number((event.target as HTMLSelectElement).value), store.state.abLoop.endBar);
}

function onAbEnd(event: Event): void {
    store.setAbLoop(store.state.abLoop.enabled, store.state.abLoop.startBar, Number((event.target as HTMLSelectElement).value));
}

function onSpeedTrainer(field: "enabled" | "startBpm" | "targetBpm" | "stepBpm" | "loopsPerStep", event: Event): void {
    const target = event.target as HTMLInputElement;
    if (field === "enabled") {
        store.setSpeedTrainer({ enabled: target.checked });
        return;
    }
    const value = Number(target.value);
    if (Number.isFinite(value)) {
        store.setSpeedTrainer({ [field]: value });
    }
}

function onMuteDrop(field: "enabled" | "playBars" | "muteBars", event: Event): void {
    const target = event.target as HTMLInputElement;
    if (field === "enabled") {
        store.setMuteDrop({ enabled: target.checked });
        return;
    }
    const value = Number(target.value);
    if (Number.isFinite(value)) {
        store.setMuteDrop({ [field]: value });
    }
}

// -- Space shortcut (used standalone in the Rhythm Lab; the Tab page already
//    has its own global handler wired through the store).

function isInputTarget(target: EventTarget | null): boolean {
    const el = target as { tagName?: string; isContentEditable?: boolean } | null;
    if (!el) return false;
    return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable === true;
}

function onKeydown(event: KeyboardEvent): void {
    if (event.code !== "Space") return;
    if (isInputTarget(event.target)) return;
    event.preventDefault();
    if (props.mode === "native") {
        props.nativeControls?.playPause();
    } else {
        store.togglePlay();
    }
}

onMounted(() => {
    if (props.enableSpaceShortcut) {
        window.addEventListener("keydown", onKeydown);
    }
});

onUnmounted(() => {
    if (props.enableSpaceShortcut) {
        window.removeEventListener("keydown", onKeydown);
    }
});
</script>

<template>
    <div class="practice-dock">
        <!-- Transport -->
        <div class="dock-group transport">
            <button class="btn btn-primary dock-btn" :class="{ active: playing }" @click="onPlayPause">
                {{ playing ? "⏸ 暂停" : paused ? "▶ 继续" : "▶ 播放" }}
            </button>
            <button class="btn btn-secondary dock-btn" @click="onStop">⏹ 停止</button>
            <span class="dock-hint">空格 = 播放/暂停</span>
        </div>

        <!-- BPM -->
        <div class="dock-group">
            <label class="dock-label">BPM</label>
            <input
                type="range"
                class="bpm-slider"
                min="30"
                max="240"
                step="1"
                :value="store.state.bpm"
                @change="onBpmInput"
            />
            <span class="bpm-value">{{ displayBpm }}</span>
        </div>

        <!-- Status badges -->
        <div class="dock-group badges">
            <span v-if="cursor?.isCountIn" class="badge badge-info">预备拍 {{ (cursor?.beatInBar ?? 0) + 1 }}</span>
            <span v-if="cursor?.isGapMuted" class="badge badge-warning">你的回合！盲弹抽考</span>
            <span v-if="store.state.speedTrainer.enabled && mode === 'coach'" class="badge badge-info">提速中 → {{ store.state.speedTrainer.targetBpm }}</span>
        </div>

        <!-- Count-in (coach mode) -->
        <div v-if="mode === 'coach'" class="dock-group">
            <label class="dock-label">预备拍</label>
            <select class="dock-select" :value="store.state.countInBars" @change="onCountIn">
                <option :value="0">关</option>
                <option :value="1">1 小节</option>
                <option :value="2">2 小节</option>
            </select>
        </div>

        <!-- A-B Loop -->
        <div class="dock-group loop">
            <label class="dock-label">
                <input type="checkbox" :checked="store.state.abLoop.enabled" @change="toggleAbLoop" />
                A-B 循环
            </label>
            <select
                class="dock-select"
                :value="store.state.abLoop.startBar"
                :disabled="!store.state.abLoop.enabled"
                @change="onAbStart"
            >
                <option v-for="b in barOptions" :key="`a-${b}`" :value="b">第 {{ b + 1 }} 小节</option>
            </select>
            <span class="dock-label">至</span>
            <select
                class="dock-select"
                :value="store.state.abLoop.endBar"
                :disabled="!store.state.abLoop.enabled"
                @change="onAbEnd"
            >
                <option v-for="b in barOptions" :key="`b-${b}`" :value="b">第 {{ b + 1 }} 小节</option>
            </select>
        </div>

        <!-- Speed Trainer -->
        <details class="dock-popover">
            <summary>阶梯提速</summary>
            <div class="popover-body">
                <label class="dock-label">
                    <input
                        type="checkbox"
                        :checked="store.state.speedTrainer.enabled"
                        @change="onSpeedTrainer('enabled', $event)"
                    />
                    启用
                </label>
                <label>起始 <input type="number" min="30" max="240" :value="store.state.speedTrainer.startBpm" @change="onSpeedTrainer('startBpm', $event)" /></label>
                <label>目标 <input type="number" min="30" max="240" :value="store.state.speedTrainer.targetBpm" @change="onSpeedTrainer('targetBpm', $event)" /></label>
                <label>步长 <input type="number" min="1" max="20" :value="store.state.speedTrainer.stepBpm" @change="onSpeedTrainer('stepBpm', $event)" /></label>
                <label>每 N 循环 <input type="number" min="1" max="10" :value="store.state.speedTrainer.loopsPerStep" @change="onSpeedTrainer('loopsPerStep', $event)" /></label>
            </div>
        </details>

        <!-- Mute-Drop -->
        <details class="dock-popover">
            <summary>留白抽考</summary>
            <div class="popover-body">
                <label class="dock-label">
                    <input type="checkbox" :checked="store.state.muteDrop.enabled" @change="onMuteDrop('enabled', $event)" />
                    启用
                </label>
                <label>弹 <input type="number" min="1" max="8" :value="store.state.muteDrop.playBars" @change="onMuteDrop('playBars', $event)" /> 小节</label>
                <label>静 <input type="number" min="1" max="8" :value="store.state.muteDrop.muteBars" @change="onMuteDrop('muteBars', $event)" /> 小节</label>
                <p class="popover-hint">静音小节仅保留节拍器，考验你是否抢拍/拖拍。</p>
            </div>
        </details>

        <!-- 2-stem mixer (coach audio only) -->
        <div v-if="mode === 'coach'" class="dock-group mixer">
            <div class="mixer-stem">
                <label class="dock-label">
                    <input
                        type="checkbox"
                        :checked="store.state.metronome.enabled"
                        @change="store.setMetronome({ enabled: ($event.target as HTMLInputElement).checked })"
                    />
                    节拍器
                </label>
                <div class="btn-group btn-group-sm" role="group">
                    <button
                        class="btn"
                        :class="store.state.metronome.mode === 'beat' ? 'btn-light' : 'btn-outline-secondary'"
                        @click="store.setMetronome({ mode: 'beat' })"
                    >
                        正拍
                    </button>
                    <button
                        class="btn"
                        :class="store.state.metronome.mode === 'subdivision' ? 'btn-light' : 'btn-outline-secondary'"
                        @click="store.setMetronome({ mode: 'subdivision' })"
                    >
                        细分
                    </button>
                </div>
                <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    :value="store.state.metronome.volume"
                    @change="store.setMetronome({ volume: Number(($event.target as HTMLInputElement).value) })"
                />
            </div>
            <div class="mixer-stem">
                <label class="dock-label">
                    <input
                        type="checkbox"
                        :checked="!store.state.guitar.muted"
                        @change="store.setGuitar({ muted: !($event.target as HTMLInputElement).checked })"
                    />
                    吉他
                </label>
                <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    :value="store.state.guitar.volume"
                    @change="store.setGuitar({ volume: Number(($event.target as HTMLInputElement).value) })"
                />
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.practice-dock {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border: 1px solid #3c3b40;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.02);
    color: #d6d6d6;

    .dock-group {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .dock-btn {
        min-width: 88px;
    }

    .dock-hint {
        font-size: 0.68rem;
        color: #7c7c85;
    }

    .dock-label {
        font-size: 0.76rem;
        color: #b9b9c2;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;

        input[type="number"] {
            width: 58px;
            background: #23262c;
            color: #d6d6d6;
            border: 1px solid #3c3b40;
            border-radius: 5px;
            padding: 2px 4px;
        }
    }

    .dock-select {
        background: #23262c;
        color: #d6d6d6;
        border: 1px solid #3c3b40;
        border-radius: 6px;
        font-size: 0.76rem;
        padding: 3px 6px;
    }

    .bpm-slider {
        width: 150px;
    }

    .bpm-value {
        font-size: 0.85rem;
        font-weight: 700;
        color: #ffd66b;
        min-width: 34px;
    }

    .badges {
        gap: 6px;

        .badge-warning {
            background: #b8860b;
            color: #1a1a1a;
            animation: badge-flash 0.9s ease-in-out infinite alternate;
        }
    }

    .dock-popover {
        position: relative;

        summary {
            cursor: pointer;
            font-size: 0.78rem;
            color: #a9c4e0;
            border: 1px solid #3c3b40;
            border-radius: 8px;
            padding: 4px 10px;
            list-style: none;

            &::marker,
            &::-webkit-details-marker {
                display: none;
            }
        }

        &[open] summary {
            border-color: #6f6f78;
        }

        .popover-body {
            position: absolute;
            margin-top: 6px;
            z-index: 30;
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 10px 12px;
            min-width: 210px;
            background: #23262c;
            border: 1px solid #4a4a52;
            border-radius: 10px;
            box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);

            label {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                font-size: 0.76rem;
                color: #b9b9c2;

                input[type="number"] {
                    width: 62px;
                    background: #17191d;
                    color: #d6d6d6;
                    border: 1px solid #3c3b40;
                    border-radius: 5px;
                    padding: 2px 4px;
                }
            }

            .popover-hint {
                font-size: 0.68rem;
                color: #8f8f98;
                margin: 0;
            }
        }
    }

    .mixer {
        flex-direction: column;
        align-items: stretch;
        gap: 4px;

        .mixer-stem {
            display: flex;
            align-items: center;
            gap: 8px;

            input[type="range"] {
                width: 90px;
            }
        }
    }
}

// Narrow laptops / split windows: keep every control reachable without
// horizontal scrolling and let the two mixer stems span the row.
@media (max-width: 991.98px) {
    .practice-dock {
        gap: 8px;

        .bpm-slider {
            width: 110px;
        }

        .dock-btn {
            min-width: 74px;
        }

        .mixer {
            width: 100%;
        }
    }
}

@keyframes badge-flash {
    from {
        opacity: 0.65;
    }
    to {
        opacity: 1;
    }
}
</style>
