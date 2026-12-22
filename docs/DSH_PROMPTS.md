# DSH 分会话派单提示词（面向 `its-mytabs` Fork）

> 使用建议：每个 Milestone 开一个 **全新短会话**，避免单会话过长导致注意力稀释。每轮跑完后可自己启动本地服务点开听 2 分钟，把任何听感/UI 调整建议直接贴在下一轮提示词最前面。

---

## 会话 1：M0（仓库体检）+ M1（`music-core` 纯编译内核与单测）

```text
请先完整阅读仓库根目录的 `AGENTS.md`、`SPEC.md`、`docs/SONG_IR_SPEC.md`、`docs/ARCHITECTURE_MYTABS.md` 和 `docs/MILESTONES.md`。

注意：当前仓库是我已经 fork 的 `louislam/its-mytabs`。

本次会话目标：完成 **M0（仓库体检与脚手架对齐）** 与 **M1（`music-core` 全部音乐学 Pass、解析器、alphaTex 编译器与 PracticeEngine 状态机）**。

执行要求：
1. 【M0】先检查本仓库实际的文件结构、运行时环境（Deno/Node/包管理器）、前端 Vue 架构、后端入口和 `@coderline/alphatab` 的调用方式，把准确的架构梳理与 dev/test/build 命令写入 `docs/REPO_MAP.md`。严禁破坏现有 `its-mytabs` 功能。
2. 搭建 `music-core/`（纯 TypeScript，零 DOM 依赖）并配置自动化单元测试；安装 `chordsheetjs`（如需）后，先查看 `node_modules` 里 `@coderline/alphatab`（重点查 `AlphaTexImporter`）和 `chordsheetjs` 的 `.d.ts` 类型声明，严禁盲猜 API。
3. 【M1】严格按 `docs/SONG_IR_SPEC.md` 实现：
   - `SongIR` 类型 + 3 首内置 Demo 曲目 + 8 套内置 `RhythmPattern` 预设；
   - `ChordPro`、`ChordsOverLyrics`、`autoDetect` 解析器，以及 `fromAlphaTabScore` DTO 提取器；
   - `FunctionalDegreePass`（NNS 与 Roman）+ `detectKey`、`CapoPass` / `TransposePass`、`VoicingLibrary`（含标准与新手简化指法）+ `findRetentionFingers`、`AccompanimentLowerPass`、`AlphaTexEmitter`、`PlaybackCompiler`；
   - 纯 TS 的 `PracticeEngine` 状态机（Count-in、A-B Loop、Speed Trainer、Mute-Drop）。
4. 编写覆盖 `docs/MILESTONES.md` 中 M1 全部 8 条强制断言（外加边界用例）的单元测试，特别确保 `AlphaTexEmitter` 对所有 Demo 和节奏型的输出都能无报错通过 `AlphaTexImporter` 校验。
5. 跑通 typecheck、全部单测和原仓库构建，分模块干净提交（至少拆成 M0 和 M1 两次 `git commit`），最后输出简短验收报告。
```

---

## 会话 2：M2（Web Audio 带弹引擎 + `alphaTab` 教练桥接层）

```text
请先阅读 `AGENTS.md`、`docs/REPO_MAP.md`、`docs/ARCHITECTURE_MYTABS.md`（第 2 节）和 `docs/MILESTONES.md` 的 **M2** 部分，并检查 `music-core` 已导出的 `PlaybackTimeline`、`PracticeEngine` 和 `SongIR` 接口。

本次会话目标：完成 **M2（前端 Web Audio 带弹音频引擎与 `alphaTab` 桥接层）**。

执行要求：
1. 在前端 `src/coach/audio/` 下实现：
   - `KarplusStrongSynth.ts`：纯 Web Audio 木吉他物理建模拨弦合成器，支持下扫（低音到高音 16-22ms 时差、厚重强音）与上扫（高音到低音 14ms、明亮轻扫）明显对比，以及切音/闷音 `×` 的短促带通噪音，零外部音频文件依赖。
   - `ClickSynth.ts`：清脆的木鱼/踩镲节拍合成器，区分第 1 拍重音、正拍和细分拍点（`&` / 三连音）。
   - `LookaheadScheduler.ts`：严格实现双时钟前瞻调度（`25ms` 轮询，提前 `100ms` 写入 `AudioContext.currentTime`），由 `PracticeEngine` 驱动，并暴露供 Vue `requestAnimationFrame` 读取的实时指针（`barIndex`, `stepIndex`, `beatInBar`, `isCountIn`, `isGapMuted`, `currentBpm`, `loopCount`）。
   - `AlphaTabCoachBridge.ts`：对接 `its-mytabs` 现有的 `alphaTab` 实例，用于原生 `.gp*` 文件——将 `alphaTab` 加载的 `Score` 提取为 DTO 喂给 `fromAlphaTabScore`，并把播放事件同步给功能谱高亮、Speed Trainer 变速和 Mute-Drop（在留白小节静音吉他轨但保留节拍器）。
2. 为调度器和桥接层补齐不依赖真实音频硬件的单元测试（mock `AudioContext` / mock `alphaTab` API），验证时间前瞻入队与 Mute-Drop 轨音量切换逻辑。
3. 运行 typecheck、全部测试和前端构建，全部通过后 `git commit`。
```

---

## 会话 3：M3（Vue 双视图工作台 + 步进节奏格子 + 独立节奏实验室）

```text
请先阅读 `AGENTS.md`、`SPEC.md`、`docs/REPO_MAP.md` 和 `docs/MILESTONES.md` 的 **M3** 部分，检查现有 Vue 3 路由、样式体系、播放器页面以及 `src/coach/audio/` 接口。

本次会话目标：完成 **M3（无缝融入 `its-mytabs` 的双视图工作台、步进节奏格子与独立节奏实验室）**。

执行要求：
1. 建立 `src/coach/stores/useCoachStore.ts`（贴合原仓库风格，用 Pinia 或 Vue reactive store），管理当前 `SongIR`、显示模式（NNS / Roman / Chord）、Capo、移调、新手简化指法开关、节奏型、A-B 循环、Speed Trainer、Mute-Drop 与双轨混音音量。
2. 实现清爽易读的 Vue 3 组件（与 `its-mytabs` 现有主题和谐统一，谱面字号清晰不拥挤）：
   - `DualWorkspace.vue`：包裹/增强现有播放器页面，提供 `双视图 Split | 纯功能谱 | 纯六线谱` 切换以及「内置 3 首 Demo 曲目」一键加载入口。
   - `FunctionalChart.vue` + `ChordDiagramSvg.vue`：按段落渲染小节卡片、和弦级数/名称与歌词对齐、点击小节跳转、播放实时高亮，以及当前小节最后一拍触发的**下个和弦提前亮灯预览条**（SVG 和弦图 + 绿色保留指圆点）。
   - `RhythmStepGrid.vue`：交互式步进节奏格子（自动适配 4/4 八分/十六分、3/4 六分/三连音），支持点击循环切换动作、切换 8 套内置预设、播放时实时亮格，并即时重新编译带弹音频与 `alphaTex` 六线谱。
   - `PracticeControlDock.vue`：播放/暂停/停止（支持空格快捷键，输入框聚焦时屏蔽）、BPM 滑块、预备拍、A-B 循环起止小节选择、Speed Trainer 与 Mute-Drop 配置弹窗、以及分层混音器（节拍器正拍/细分切换 + 吉他独立音量与静音）。
   - `RhythmLabPage.vue`：在导航栏增加「节奏实验室」入口，不打开任何歌曲也能随时编排并试听节奏型。
3. 确认以下联动全部打通：
   - 切换内置 3 首 Demo 曲目，点击播放即可发声，功能谱、节奏格子、`alphaTab` 六线谱同步跟随；
   - 调整 Capo / 移调 / 新手简化指法时，功能谱与六线谱实时同步刷新；
   - 原有 `.gp` 文件播放不受影响，且可展开侧边/上方功能谱视图并开启 Speed Trainer / Mute-Drop。
4. 运行 typecheck、测试与构建，全部通过后 `git commit`。
```

---

## 会话 4：M4（后端 `/api/coach/*`、联网抓谱适配器与导入弹窗联调）

```text
请先阅读 `AGENTS.md`、`docs/REPO_MAP.md`、`docs/ARCHITECTURE_MYTABS.md`（第 3 节 API 契约）和 `docs/MILESTONES.md` 的 **M4** 部分。

本次会话目标：完成 **M4（后端 `/api/coach/*` 路由、本地 `SongIR` 持久化、可插拔联网抓谱适配器与前端导入弹窗联调）**。

执行要求：
1. 在后端新增模块化目录 `fetcher/`（不破坏原仓库已有路由和数据库），实现：
   - `SongIRStore.ts`：在 `its-mytabs` 数据目录下安全持久化 `.song.json`，支持 CRUD；
   - `FetchDiskCache.ts`：基于 URL/查询串 SHA-256 的磁盘缓存（带 TTL）；
   - `SourceAdapter.ts` 接口 + `GenericUrlAdapter.ts`（10 秒超时、HTML 去噪、抽取 `<pre>` / 上下行文本和弦谱 / ChordPro、计算字段完整度评分、编译为 `SongIR`）+ `PublicSourceAdapter.ts`（支持按关键词搜索公开文本/ChordPro 谱源并返回按完整度排序的候选列表，网络异常时优雅降级）。
2. 在现有后端挂载 `/api/coach/*` 路由（`/health`, `/songs`, `/songs/:id`, `/parse`, `/fetch/url`, `/fetch/search`）。
3. 构造至少 3 份离线 HTML/文本样本放入 `test/fixtures/`，编写自动化测试验证 CRUD、`GenericUrlAdapter` 解析与异常容错、以及缓存命中（测试中严禁发起真实外网请求）。
4. 实现并接入前端 `ImportFetchModal.vue`：支持拖入 `.cho`/`.txt`/`.song.json`、粘贴文本谱实时预览、粘贴 URL 抓取或关键词搜索 -> 候选列表预览功能谱与六线谱 -> 一键保存到本地谱库。
5. 运行 typecheck、全部单测和前后端构建，全部通过后 `git commit`。
```

---

## 会话 5（收尾打磨与端到端自查）

```text
请作为代码审计员对当前仓库的新增功能进行全面自查与打磨：
1. 运行完整的 typecheck、全部单元测试和生产构建，清零所有 TypeScript 警告和未使用的导入。
2. 逐项核对边界场景并补齐缺失单测：
   - 浏览器 `AudioContext` 首次点击自动 `resume()` 策略，防止静音；
   - 切换歌曲或切换 `Split/Tab/RhythmLab` 视图时正确停止旧音频调度，避免双重发声或内存泄漏；
   - 节奏格子修改任意步后，生成的 `alphaTex` 仍能无报错渲染；
   - 单小节 A-B 循环 + Speed Trainer 到达上限 + Mute-Drop 叠加工作正常；
   - 窄屏/笔记本屏幕下双视图不溢出，保留指提示在无共享手指时优雅隐藏。
3. 在 `README.md` 末尾补充一节简洁的「Guitar Coach 扩展功能说明与启动方式」（保留 `its-mytabs` 原作者说明与许可证信息）。
4. 全部验收通过后提交最终 `git commit`，输出最终功能清单与已知限制说明。
```
