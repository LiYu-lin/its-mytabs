<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import type { SongIR } from "@music-core/ir/types.ts";
import {
    type CoachParseResult,
    type CoachSearchCandidate,
    type CoachSongSummary,
    deleteCoachSong,
    fetchCoachUrl,
    getCoachSong,
    listCoachSongs,
    parseCoachContent,
    readSheetFile,
    saveCoachSong,
    searchCoachSources,
} from "../api/coachClient.ts";

/**
 * ImportFetchModal (M4): import or fetch sheets into the coach library.
 * Tabs: file drag-drop (.cho/.txt/.song.json) · paste text with live parse
 * preview · URL fetch (10s backend timeout + disk cache) · keyword search
 * over public text/ChordPro sources (ranked by completeness) · saved library
 * management (load into the DualWorkspace / delete).
 */
const emit = defineEmits<{ close: []; load: [song: SongIR] }>();

type TabId = "file" | "paste" | "url" | "search" | "library";
const tabs: Array<{ id: TabId; label: string }> = [
    { id: "file", label: "文件" },
    { id: "paste", label: "粘贴" },
    { id: "url", label: "网页 URL" },
    { id: "search", label: "联网搜索" },
    { id: "library", label: "本地谱库" },
];

interface PreviewState extends CoachParseResult {
    cached?: boolean;
    url?: string;
}

const activeTab = ref<TabId>("file");
const busy = ref(false);
const error = ref("");
const notice = ref("");
const preview = ref<PreviewState | null>(null);
const showTex = ref(false);

// file tab state
const dragging = ref(false);
const pickedFileName = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

// paste tab state
const pasteText = ref("");
let pasteTimer: ReturnType<typeof setTimeout> | null = null;

// url tab state
const urlInput = ref("");

// search tab state
const searchQuery = ref("");
const searchCandidates = ref<CoachSearchCandidate[]>([]);
const searchWarnings = ref<string[]>([]);

// library tab state
const library = ref<CoachSongSummary[]>([]);
const libraryLoading = ref(false);

async function withBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
    busy.value = true;
    error.value = "";
    notice.value = "";
    try {
        return await fn();
    } catch (e) {
        error.value = e instanceof Error ? e.message : String(e);
        return undefined;
    } finally {
        busy.value = false;
    }
}

function applyParseResult(result: CoachParseResult, extra: { cached?: boolean; url?: string } = {}): void {
    preview.value = { ...result, ...extra };
    notice.value = "";
}

function clearPreview(): void {
    preview.value = null;
    showTex.value = false;
}

// ---------------------------------------------------------------------------
// File tab
// ---------------------------------------------------------------------------

async function importFile(file: File): Promise<void> {
    const result = await withBusy(() => readSheetFile(file));
    if (result) {
        pickedFileName.value = file.name;
        applyParseResult(result);
    }
}

function onPickFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
        void importFile(file);
    }
    input.value = "";
}

function onDragOver(event: DragEvent): void {
    event.preventDefault();
    dragging.value = true;
}

function onDragLeave(): void {
    dragging.value = false;
}

function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragging.value = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) {
        void importFile(file);
    }
}

// ---------------------------------------------------------------------------
// Paste tab (live, debounced parse preview)
// ---------------------------------------------------------------------------

watch(pasteText, (text) => {
    if (pasteTimer !== null) {
        clearTimeout(pasteTimer);
    }
    pasteTimer = setTimeout(() => {
        pasteTimer = null;
        void runPasteParse();
    }, 350);
});

async function runPasteParse(): Promise<void> {
    const text = pasteText.value.trim();
    if (text.length === 0) {
        clearPreview();
        error.value = "";
        return;
    }
    const result = await withBusy(() => parseCoachContent(text, "auto"));
    if (result) {
        applyParseResult(result);
    } else {
        clearPreview();
    }
}

// ---------------------------------------------------------------------------
// URL tab
// ---------------------------------------------------------------------------

async function fetchFromUrl(): Promise<void> {
    const url = urlInput.value.trim();
    if (url.length === 0) {
        error.value = "请输入要抓取的网页 URL";
        return;
    }
    const result = await withBusy(() => fetchCoachUrl(url));
    if (result) {
        applyParseResult(result, { cached: result.cached, url: result.url });
        notice.value = result.cached ? "命中磁盘缓存（10 分钟内重复抓取不再联网）" : "";
    }
}

// ---------------------------------------------------------------------------
// Search tab
// ---------------------------------------------------------------------------

async function runSearch(): Promise<void> {
    const query = searchQuery.value.trim();
    if (query.length === 0) {
        error.value = "请输入歌名或歌手关键词";
        return;
    }
    const result = await withBusy(() => searchCoachSources(query));
    if (result) {
        searchCandidates.value = result.candidates;
        searchWarnings.value = result.warnings;
    }
}

const candidatePreviewable = (candidate: CoachSearchCandidate): boolean => candidate.previewMeta.format === "chordpro-text" || candidate.previewMeta.format === "chords-over-lyrics";

async function previewCandidate(candidate: CoachSearchCandidate): Promise<void> {
    if (!candidatePreviewable(candidate)) {
        notice.value = "该候选为原生 .gp 曲目，请在 its-mytabs 曲库中以上传方式加载";
        return;
    }
    const result = await withBusy(() => fetchCoachUrl(candidate.url));
    if (result) {
        applyParseResult(result, { url: result.url });
    }
}

function scoreClass(score: number): string {
    if (score >= 70) return "score-good";
    if (score >= 40) return "score-mid";
    return "score-low";
}

function formatLabel(format: string): string {
    switch (format) {
        case "chordpro":
            return "ChordPro";
        case "chords-over-lyrics":
            return "上下行和弦谱";
        case "songir-json":
            return "SongIR JSON";
        default:
            return format;
    }
}

// ---------------------------------------------------------------------------
// Save / library management
// ---------------------------------------------------------------------------

async function savePreviewToLibrary(): Promise<void> {
    if (!preview.value) return;
    const result = await withBusy(() => saveCoachSong(preview.value!.song));
    if (result) {
        notice.value = `已保存到本地谱库：${result.song.title}`;
        await refreshLibrary();
    }
}

function loadPreviewIntoWorkspace(): void {
    if (!preview.value) return;
    emit("load", preview.value.song);
}

async function refreshLibrary(): Promise<void> {
    libraryLoading.value = true;
    const result = await withBusy(() => listCoachSongs());
    libraryLoading.value = false;
    if (result) {
        library.value = result.songs;
    }
}

async function loadFromLibrary(id: string): Promise<void> {
    const result = await withBusy(() => getCoachSong(id));
    if (result) {
        emit("load", result.song);
    }
}

async function removeFromLibrary(id: string): Promise<void> {
    const result = await withBusy(() => deleteCoachSong(id));
    if (result) {
        notice.value = "已删除";
        await refreshLibrary();
    }
}

function switchTab(tab: TabId): void {
    activeTab.value = tab;
    error.value = "";
    notice.value = "";
    if (tab === "library" && library.value.length === 0) {
        void refreshLibrary();
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
        emit("close");
    }
}

onMounted(() => {
    document.addEventListener("keydown", onKeydown);
});

onUnmounted(() => {
    document.removeEventListener("keydown", onKeydown);
    if (pasteTimer !== null) {
        clearTimeout(pasteTimer);
    }
});
</script>

<template>
    <Teleport to="body">
        <div class="ifm-overlay" @click.self="emit('close')">
            <div class="ifm-modal">
                <header class="ifm-header">
                    <h3>导入 / 抓谱</h3>
                    <button class="ifm-close" title="关闭 (Esc)" @click="emit('close')">✕</button>
                </header>

                <nav class="ifm-tabs">
                    <button
                        v-for="tab in tabs"
                        :key="tab.id"
                        class="ifm-tab"
                        :class="{ active: activeTab === tab.id }"
                        @click="switchTab(tab.id)"
                    >
                        {{ tab.label }}
                    </button>
                </nav>

                <div v-if="busy" class="ifm-busy">处理中…</div>
                <div v-if="error" class="ifm-error">{{ error }}</div>
                <div v-if="notice" class="ifm-notice">{{ notice }}</div>

                <section v-if="activeTab === 'file'" class="ifm-body">
                    <div
                        class="ifm-dropzone"
                        :class="{ dragging }"
                        @dragover="onDragOver"
                        @dragleave="onDragLeave"
                        @drop="onDrop"
                        @click="fileInput?.click()"
                    >
                        <p><strong>拖入或点击选择谱面文件</strong></p>
                        <p class="hint">支持 .cho / .chordpro / .txt / .song.json（JSON 直接校验入库）</p>
                        <p v-if="pickedFileName" class="picked">已读取：{{ pickedFileName }}</p>
                    </div>
                    <input ref="fileInput" type="file" accept=".cho,.chordpro,.pro,.crd,.txt,.song.json,.json" hidden @change="onPickFiles">
                </section>

                <section v-else-if="activeTab === 'paste'" class="ifm-body">
                    <p class="hint">粘贴文本和弦谱（和弦行 + 歌词行）或 ChordPro 源码，松开输入后自动解析预览。</p>
                    <textarea v-model="pasteText" class="ifm-textarea" rows="10"
                        placeholder="{title: 歌名}&#10;{artist: 歌手}&#10;&#10;[Am]歌词 [F]示例…&#10;&#10;或：&#10;Am      F      C      G&#10;和弦行下的歌词行"></textarea>
                </section>

                <section v-else-if="activeTab === 'url'" class="ifm-body">
                    <p class="hint">粘贴公开的纯文本 / ChordPro / 和弦谱网页地址（仅 http/https，10 秒超时，结果缓存 10 分钟）。</p>
                    <div class="ifm-row">
                        <input v-model="urlInput" class="ifm-input" type="text" placeholder="https://example.com/song.cho" @keydown.enter="fetchFromUrl">
                        <button class="ifm-btn primary" :disabled="busy" @click="fetchFromUrl">抓取</button>
                    </div>
                </section>

                <section v-else-if="activeTab === 'search'" class="ifm-body">
                    <p class="hint">按关键词搜索公开谱源，候选按完整度评分排序；文本谱可直接预览，.gp 候选需原生流程加载。</p>
                    <div class="ifm-row">
                        <input v-model="searchQuery" class="ifm-input" type="text" placeholder="歌名 / 歌手" @keydown.enter="runSearch">
                        <button class="ifm-btn primary" :disabled="busy" @click="runSearch">搜索</button>
                    </div>
                    <ul v-if="searchWarnings.length" class="ifm-warnings">
                        <li v-for="w in searchWarnings" :key="w">{{ w }}</li>
                    </ul>
                    <ul class="ifm-candidates">
                        <li v-for="candidate in searchCandidates" :key="candidate.source + candidate.url" class="ifm-candidate">
                            <div class="cand-info">
                                <span class="cand-title">{{ candidate.title }}</span>
                                <span class="cand-artist">{{ candidate.artist }}</span>
                                <span class="cand-source">{{ candidate.source }}</span>
                            </div>
                            <span class="ifm-score" :class="scoreClass(candidate.score)">{{ candidate.score }}</span>
                            <button v-if="candidatePreviewable(candidate)" class="ifm-btn" @click="previewCandidate(candidate)">预览</button>
                            <span v-else class="cand-hint">.gp</span>
                        </li>
                    </ul>
                    <p v-if="!busy && searchCandidates.length === 0" class="hint">尚无候选，先执行一次搜索。</p>
                </section>

                <section v-else class="ifm-body">
                    <div class="ifm-row">
                        <span class="hint">已保存 {{ library.length }} 首（含抓谱导入）</span>
                        <button class="ifm-btn" :disabled="libraryLoading" @click="refreshLibrary">刷新</button>
                    </div>
                    <ul class="ifm-candidates">
                        <li v-for="entry in library" :key="entry.id" class="ifm-candidate">
                            <div class="cand-info">
                                <span class="cand-title">{{ entry.title }}</span>
                                <span class="cand-artist">{{ entry.artist }} · {{ entry.key }} · {{ entry.bpm }} BPM · {{ entry.barCount }} 小节</span>
                            </div>
                            <span class="ifm-score" :class="scoreClass(Math.min(100, entry.chordCount * 5))">{{ entry.chordCount }} 和弦</span>
                            <button class="ifm-btn" @click="loadFromLibrary(entry.id)">加载</button>
                            <button class="ifm-btn danger" @click="removeFromLibrary(entry.id)">删除</button>
                        </li>
                    </ul>
                    <p v-if="library.length === 0 && !libraryLoading" class="hint">谱库为空：在上方任意标签页解析后保存，即可在这里加载。</p>
                </section>

                <section v-if="preview" class="ifm-preview">
                    <div class="pv-head">
                        <span class="pv-title">{{ preview.song.meta.title }}</span>
                        <span class="pv-artist">{{ preview.song.meta.artist }}</span>
                        <span
                            class="pv-meta">{{ preview.song.meta.originalKey.root }}{{ preview.song.meta.originalKey.mode === "minor" ? "m" : "" }} · Capo {{ preview.song.meta.capo }} · {{ preview.song.meta.bpm }} BPM · {{ formatLabel(preview.format) }}</span>
                        <span v-if="preview.cached" class="pv-cached">缓存命中</span>
                    </div>
                    <div class="pv-score">
                        完整度 <strong :class="scoreClass(preview.completenessScore)">{{ preview.completenessScore }}</strong>/100
                    </div>
                    <ul v-if="preview.warnings.length" class="ifm-warnings">
                        <li v-for="w in preview.warnings" :key="w">{{ w }}</li>
                    </ul>
                    <details class="pv-tex" :open="showTex">
                        <summary @click.prevent="showTex = !showTex">预览 alphaTex 六线谱源码</summary>
                        <pre v-if="showTex">{{ preview.alphaTex }}</pre>
                    </details>
                    <div class="pv-actions">
                        <button class="ifm-btn" @click="loadPreviewIntoWorkspace">直接加载到工作台</button>
                        <button class="ifm-btn primary" :disabled="busy" @click="savePreviewToLibrary">保存到本地谱库</button>
                    </div>
                </section>
            </div>
        </div>
    </Teleport>
</template>

<style scoped lang="scss">
$panel: #23262c;
$border: #4a4a52;
$text: #d6d6d6;
$muted: #9a9aa2;

.ifm-overlay {
    position: fixed;
    inset: 0;
    z-index: 1050;
    background: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
}

.ifm-modal {
    width: min(760px, 100%);
    max-height: 88vh;
    overflow: auto;
    background: $panel;
    border: 1px solid $border;
    border-radius: 12px;
    padding: 14px 16px;
    color: $text;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.ifm-header {
    display: flex;
    align-items: center;
    justify-content: space-between;

    h3 {
        margin: 0;
        color: #ffd66b;
        font-weight: 700;
    }

    .ifm-close {
        background: transparent;
        border: 1px solid $border;
        border-radius: 8px;
        color: $muted;
        padding: 2px 10px;
        cursor: pointer;
    }
}

.ifm-tabs {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;

    .ifm-tab {
        border: 1px solid $border;
        background: transparent;
        color: $muted;
        border-radius: 8px;
        padding: 4px 12px;
        font-size: 0.8rem;
        cursor: pointer;

        &.active {
            background: #3a3f48;
            color: #fff;
        }
    }
}

.ifm-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.hint {
    font-size: 0.78rem;
    color: $muted;
    margin: 0;
}

.ifm-dropzone {
    border: 2px dashed $border;
    border-radius: 10px;
    padding: 26px 12px;
    text-align: center;
    cursor: pointer;
    transition: border-color 0.15s;

    &.dragging {
        border-color: #7fb2e5;
        background: rgba(127, 178, 229, 0.08);
    }

    p {
        margin: 4px 0;
    }

    .picked {
        color: #ffd66b;
        font-size: 0.8rem;
    }
}

.ifm-textarea,
.ifm-input {
    width: 100%;
    background: #17191d;
    border: 1px solid $border;
    border-radius: 8px;
    color: $text;
    padding: 8px;
    font-size: 0.82rem;
    font-family: monospace;

    &:focus {
        outline: none;
        border-color: #7fb2e5;
    }
}

.ifm-row {
    display: flex;
    gap: 8px;
    align-items: center;

    .ifm-input {
        flex: 1;
    }
}

.ifm-btn {
    border: 1px solid $border;
    background: #2e3238;
    color: $text;
    border-radius: 8px;
    padding: 5px 14px;
    font-size: 0.8rem;
    cursor: pointer;
    white-space: nowrap;

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    &.primary {
        background: #3d6ea5;
        border-color: #3d6ea5;
        color: #fff;
    }

    &.danger {
        color: #ff9c9c;
    }
}

.ifm-candidates {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ifm-candidate {
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid $border;
    border-radius: 8px;
    padding: 6px 10px;

    .cand-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;

        .cand-title {
            font-weight: 700;
            font-size: 0.84rem;
        }

        .cand-artist,
        .cand-source {
            font-size: 0.72rem;
            color: $muted;
        }
    }

    .cand-hint {
        font-size: 0.7rem;
        color: $muted;
    }
}

.ifm-score {
    font-size: 0.78rem;
    font-weight: 700;

    &.score-good {
        color: #8fd68f;
    }

    &.score-mid {
        color: #ffd66b;
    }

    &.score-low {
        color: #ff9c9c;
    }
}

.ifm-warnings {
    list-style: none;
    margin: 0;
    padding: 6px 10px;
    border: 1px solid #5c5537;
    background: rgba(255, 214, 107, 0.06);
    border-radius: 8px;
    font-size: 0.74rem;
    color: #ffd66b;

    li {
        margin: 2px 0;
    }
}

.ifm-busy {
    font-size: 0.78rem;
    color: #7fb2e5;
}

.ifm-error {
    font-size: 0.78rem;
    color: #ff9c9c;
    border: 1px solid #6a3a3a;
    border-radius: 8px;
    padding: 6px 10px;
}

.ifm-notice {
    font-size: 0.78rem;
    color: #8fd68f;
    border: 1px solid #3d5c3d;
    border-radius: 8px;
    padding: 6px 10px;
}

.ifm-preview {
    border: 1px solid $border;
    border-radius: 10px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;

    .pv-head {
        display: flex;
        align-items: baseline;
        gap: 10px;
        flex-wrap: wrap;

        .pv-title {
            font-weight: 700;
            color: #fff;
        }

        .pv-artist {
            color: $muted;
            font-size: 0.8rem;
        }

        .pv-meta {
            font-size: 0.74rem;
            color: #a9c4e0;
        }

        .pv-cached {
            font-size: 0.7rem;
            color: #8fd68f;
        }
    }

    .pv-score {
        font-size: 0.8rem;

        .score-good {
            color: #8fd68f;
        }

        .score-mid {
            color: #ffd66b;
        }

        .score-low {
            color: #ff9c9c;
        }
    }

    .pv-tex {
        summary {
            cursor: pointer;
            font-size: 0.76rem;
            color: #a9c4e0;
        }

        pre {
            margin-top: 6px;
            max-height: 240px;
            overflow: auto;
            background: #17191d;
            border: 1px solid $border;
            border-radius: 8px;
            padding: 8px;
            font-size: 0.66rem;
            white-space: pre-wrap;
        }
    }

    .pv-actions {
        display: flex;
        gap: 8px;
    }
}
</style>
