<div align="center" width="100%">
    <img src="./frontend/public/icon.png" width="128" alt="MyTabs Studio" />
</div>

# MyTabs Studio

<a target="_blank" href="https://github.com/LiYu-lin/its-mytabs"><img src="https://img.shields.io/github/last-commit/LiYu-lin/its-mytabs?label=last%20commit" /></a>
<a target="_blank" href="https://github.com/LiYu-lin/its-mytabs/blob/master/LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" /></a>

自托管、开源的吉他/贝斯谱查看器与播放器，并在其基础上内置了一套 **Guitar Coach** 练习工作室：中文弹唱谱功能谱 + 六线谱双视图带弹练习、节奏实验室、联网抓谱入库。

> **关于来源**：本项目基于 [louislam/its-mytabs](https://github.com/louislam/its-mytabs)（MIT License, © Louis Lam）v1.8.0 分支深度改进而来，原项目的 .gp
> 播放、音频同步等核心流程全部保留并正常工作。感谢原作者的优秀工作 🙏

## Features（继承自原版）

- Free and open source (MIT License)
- Supports guitar tabs and bass tabs
- Sync your tabs with audio files (.mp3, .ogg) or Youtube videos
- MIDI Synth - able to mute tracks and solo tracks
- Supports .gp, .gpx, .gp3, .gp4, .gp5, .musicxml, .capx formats
- Simple UI/UX, Mobile friendly
- Offer different cursor modes: No cursor (auto scroll) / Highlight current bar / Follow cursor
- Notes coloring, Dark/Light tab colors, Score view instead of tab view
- Able to share tabs with others with a link

## Guitar Coach（本项目新增）

- **谱房独立入口**：顶部导航「Guitar Coach」或直接访问 `/coach`，无需预先上传任何 .gp 文件。
  - 内置 6 首 Demo：民谣扫弦 / 忧郁琶音 / 三拍子琶音 + 传统曲目 Scarborough Fair / Danny Boy / Amazing Grace，一键加载即弹。
  - 「导入 / 抓谱」：拖入 `.cho/.chordpro/.txt/.song.json`、粘贴文本谱、按 URL 抓取（10s 超时 + 10 分钟磁盘缓存）、联网搜索公开谱源、本地谱库管理（保存/加载/删除）。
  - 中文弹唱文本谱解析：支持 `原调: 1=A`、`选调: 1=G`、`变调夹夹2品`（含 "第2品/第２品" 写法）、`[前奏][主歌][副歌][间奏][导歌]` 段落标记、竖线小节线 `(Em)` `Em -> C`
    等写法、全角空格对齐与中英文混排。
- **双视图工作台**：功能谱（NNS/罗马数字/和弦名 + 歌词 + 下一和弦预告灯 + 保留指图）与 alphaTex 编译的六线谱并排/单独切换。
- **带弹练习工具**：节拍器（正拍/细分）、预备拍（0/1/2 小节）、A-B 循环、阶梯提速 Speed Trainer（到目标 BPM 自动封顶）、留白抽考 Mute-Drop（静音小节仅保留节拍器）、双轨音量混音。音频为 Web Audio
  双时钟 lookahead 调度，GUI 光标走 RAF。
- **节奏实验室（Rhythm Lab）**：不依赖任何歌曲，点击步进格子编辑节奏型并即时试听（顶部导航「Rhythm Lab」）。
- **原生 .gp 页面集成**：打开任一 .gp 曲目后，页面内同样嵌入 Coach 工作台，可为原谱叠加 A-B 循环/提速/抽考，并提供内置 Demo/导入谱切换（「返回原谱」随时回到原生播放）。
- **music-core 纯 TypeScript 内核**：SongIR 单一事实源，功能谱/六线谱/播放时间轴全部由它编译，零 DOM 依赖、全量单测覆盖。

## Installation

Requirements: [Deno](https://deno.land/) 2.4.4+, Git

```bash
git clone https://github.com/LiYu-lin/its-mytabs.git
cd its-mytabs
deno task setup      # 安装前后端依赖并构建前端
deno task start      # 生产模式，端口 47777
```

Go to `http://localhost:47777` to access the web UI.

> Docker / Windows exe：本仓库未发布独立镜像与安装包。如需使用官方构建产物，请参考原项目 [louislam/its-mytabs Releases](https://github.com/louislam/its-mytabs/releases/latest)（镜像
> `louislam/its-mytabs`），或将本仓库 fork 到你的账号后使用其 Release workflow 自行构建。

### Environment Variables

You can create a `.env` file to use these env vars.

```ini
# (string) Server Host (Default: not set, bind to all interfaces)
MYTABS_HOST=

# (string) Server Port (Default: 47777)
MYTABS_PORT=47777

# (boolean) Whether to launch the browser when starting the app (Desktop only) (Default: true)
MYTABS_LAUNCH_BROWSER=true
```

## Keyboard Shortcuts

Tab Player Keyboard Shortcuts:

| Key         | Description                                            |
| ----------- | ------------------------------------------------------ |
| Space       | Toggle Play / Pause                                    |
| Arrow Left  | Move cursor to the previous bar                        |
| Arrow Right | Move cursor to the next bar                            |
| Arrow Up    | Restart - Play from the start of the highlighted range |
| S           | Play from the first bar containing notes (-2 offset)   |

## Free Resources

- [Ultimate Guitar](https://www.ultimate-guitar.com/) - Some free tabs in *.gp format
- [911Tabs](https://www.911tabs.com/) - Search engine for tabs
- [MuseScore (Free Download filtered)](https://musescore.com/sheetmusic?instrument=72%2C73&recording_type=free-download) - Some free tabs in MusicXML format
- [GProTab](https://gprotab.net/) - Free Guitar Pro tabs in *.gp format

## Special Thanks

- **[louislam/its-mytabs](https://github.com/louislam/its-mytabs)** by **Louis Lam** - 本项目的基础：.gp 播放器、音频同步与整体架构
- [AlphaTab](https://github.com/CoderLine/alphaTab) by [Daniel Kuschny](https://github.com/Danielku15) - The tab rendering engine
- 原版 Live Demo / Motivation / Side Notes 请见 [原项目 README](https://github.com/louislam/its-mytabs#readme)

## Development

- Install Deno from https://deno.land/
- Install dependencies:

```bash
# Install backend dependencies
deno install

# Install frontend dependencies
cd frontend && deno install
cd ..

# Start development server (Hot Reload enabled)
deno task dev
```

### 验证命令

```bash
cd music-core && npm test && npm run typecheck   # 理论核心(解析/编译/练习引擎)
cd frontend  && npm test && npm run typecheck    # 音频引擎与生命周期单测
deno task check      # fmt + lint + typecheck(后端)
deno task test       # 后端 Deno 测试(含 /api/coach/* 合约测试)
deno task build-frontend
```

## License

本项目沿用 **MIT License**（见 [LICENSE](./LICENSE)，原版权归属 Louis Lam；本项目在原版基础上的改进部分同样以 MIT 发布）。
