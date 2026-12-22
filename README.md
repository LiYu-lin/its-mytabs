<div align="center" width="100%">
    <img src="./frontend/public/icon.png" width="128" alt="It's MyTabs" />
</div>

# It's MyTabs

<a target="_blank" href="https://github.com/louislam/its-mytabs"><img src="https://img.shields.io/github/stars/louislam/its-mytabs?style=flat" /></a>
<a target="_blank" href="https://hub.docker.com/r/louislam/its-mytabs"><img src="https://img.shields.io/docker/pulls/louislam/its-mytabs" /></a>
<a target="_blank" href="https://hub.docker.com/r/louislam/its-mytabs"><img src="https://img.shields.io/docker/v/louislam/its-mytabs/latest?label=docker%20image%20ver." /></a>
<a target="_blank" href="https://github.com/louislam/its-mytabs"><img src="https://img.shields.io/github/last-commit/louislam/its-mytabs" /></a>

Open source, web based, self hostable guitar/bass tab viewer and player, similar to Songsterr.

<img width="600" alt="image" src="https://github.com/user-attachments/assets/d7859f4a-8ae0-41e2-bdeb-93b900cc0220" />
<img width="200"  alt="image" src="https://github.com/user-attachments/assets/c980d516-8f6d-4cca-8a59-4a1a4cc75b1b" />

## Live Demo

https://its-mytabs.kuma.pet/tab/1?audio=youtube-VuKSlOT__9s&track=2

## Features

- Free and open source (MIT License)
- Supports guitar tabs and bass tabs
- Sync your tabs with audio files (.mp3, .ogg) or Youtube videos
- MIDI Synth - able to mute tracks and solo tracks
- Supports .gp, .gpx, .gp3, .gp4, .gp5, .musicxml, .capx formats
- Simple UI/UX
- Mobile friendly
- Offer different cursor modes:
  - No cursor (just auto scroll the tab) - You can use it to learn to coop with drums, not just following the cursor
  - Highlight the current bar
  - Follow cursor
- Notes coloring
- Dark/Light tab colors
- Able to show the score view instead of tab view
- Able to share tabs with others with a link

## Installation

Support: x64, ARM64

Tip: Youtube videos may not work on a private ip address (e.g. 192.168.x.x), use `localhost` or a public ip/domain instead.

### Windows (exe)

Download the latest release (its-mytabs-v1.x.x-windows.zip) from [Releases](https://github.com/louislam/its-mytabs/releases/latest) page, unzip it, and run `its-mytabs.exe`.

### Docker Compose

Download the [compose.yaml]() file and put it in an empty folder.

```yaml
services:
    app:
        image: louislam/its-mytabs:1
        ports:
            # Host Port:Container Port
            - "47777:47777"
        volumes:
            # Host Path:Container Path
            - ./data:/app/data
        restart: unless-stopped
```

```bash
docker compose up  # Run in foreground
# or
docker compose up -d  # Run in background
```

Go to `http://localhost:47777` to access the web UI.

### Docker

```bash
docker run -d --name its-mytabs -p 47777:47777 -v its-mytabs:/app/data --restart unless-stopped louislam/its-mytabs:1
```

Go to `http://localhost:47777` to access the web UI.

### Deno (Non Docker) (Linux/Windows/MacOS)

Requirements:

- [Deno](https://deno.land/) 2.4.4 or above
- Git

```bash
git clone https://github.com/louislam/its-mytabs.git
cd its-mytabs

# Check out the latest version from Release page
git checkout 1.X.X --force
deno task setup
deno task start
```

Go to `http://localhost:47777` to access the web UI.

## Screenshots

<img width="300"  alt="image" src="https://github.com/user-attachments/assets/266c6c5a-ae86-4b88-8305-3ae120cf4dd8" />

<img width="300"  alt="image" src="https://github.com/user-attachments/assets/a57293a4-5399-4a76-a14d-da026d0c4a7a" />

<img width="300" alt="image" src="https://github.com/user-attachments/assets/972aa28a-1235-465a-be47-ed2bc9bb3035" />

<img width="300" alt="image" src="https://github.com/user-attachments/assets/a617af33-ba33-4022-b9d2-6fe96e11e85d" />

## Environment Variables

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

| Key         | Description                                            | Since Version |
| ----------- | ------------------------------------------------------ | ------------- |
| Space       | Toggle Play / Pause                                    | Initial       |
| Arrow Left  | Move cursor to the previous bar                        | 1.5.0         |
| Arrow Right | Move cursor to the next bar                            | 1.5.0         |
| Arrow Up    | Restart - Play from the start of the highlighted range | 1.5.0         |
| S           | Play from the first bar containing notes (-2 offset)   | 1.5.0         |

## Motivation

A few months ago, I saw a music game called Rocksmith 2014 Remastered on sale on Steam. I bought it, grabbed my brother's abandoned bass, and started playing.

I had 100+ hours in the game, and I loved it. However, I started to realize that I was just following the screen and hitting notes, I cannot actually do anything outside the game. So I decided to
actually learn to play bass, learn how to read the tab.

So I found many tools online such as `MuseScore`, `Soundslice`. Eventually, I subscribed to `Songsterr`, I absolutely love it, especial for its UI/UX. However, it is not perfect, many songs don't sync
with youtube/audio source correctly, the cursor is confusing due to out-fo-sync issues. There is no manual sync feature. I have also looked into other tools like Soundslice, Guitar Pro 8, which offer
sync tools, but they are hard to use. Since most of my favourite songs follow the bpm perfectly, I just want something that able to sync the first bar, and good to go.

Plus, I am not a fan of subscription models.

After searching, I could not find any open source projects that is similar to `Songsterr`, so I decided to make one for myself to learn bass.

Don't forget to ⭐ this repo if you like it!

## Side Notes

The demo tab Hare no Hi ni (ハレの日に) by Reira Ushio (汐れいら), which is the ending song from the anime "The Fragrant Flower Blooms with Dignity" (薫る花は凛と咲く).

Beautiful song, and I love the bass line.

It was AI generated on Songsterr, and the bass tab was inaccurate, so I fixed it by my ear.

Since I am a beginner, I re-arranged some parts (fewer slide) to make it easier to play. Hope you enjoy it too.

Reddit post: https://www.reddit.com/r/selfhosted/comments/1nuisjc/i_built_a_selfhosted_guitarbass_tab_player

## Free Resources

- [Ultimate Guitar](https://www.ultimate-guitar.com/) - Some free tabs in *.gp format

- [911Tabs](https://www.911tabs.com/) - Search engine for tabs
- [MuseScore (Free Download filtered)](https://musescore.com/sheetmusic?instrument=72%2C73&recording_type=free-download) - Some free tabs in MusicXML format
- [GProTab](https://gprotab.net/) - Free Guitar Pro tabs in *.gp format

## Special Thanks

- [AlphaTab](https://github.com/CoderLine/alphaTab) by [Daniel Kuschny](https://github.com/Danielku15) - The tab rendering engine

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

## Release (Maintainers)

Use the [Release workflow](https://github.com/louislam/its-mytabs/actions/workflows/release.yml) with a semver version greater than the latest one, or run the same script locally when Actions is
unavailable:

```bash
# Everything: Windows zip, Docker image, tag and GitHub release
deno task release 1.8.0

# Or one step at a time
deno task release 1.8.0 --check
deno task release 1.8.0 --windows
deno task release 1.8.0 --docker
deno task release 1.8.0 --publish
```

Local runs need `docker login` for Docker Hub and ghcr.io, plus an authenticated `gh` CLI.

## Guitar Coach 扩展功能说明与启动方式

在原 its-mytabs(上传 .gp/.gpx/.musicxml → 播放练习)之外,本 fork 额外内置了一套 **Guitar Coach**(中文弹唱谱功能谱 + 六线谱双视图带弹练习),核心逻辑全部在纯 TypeScript 模块 `music-core`
中,原曲库/播放流程不受影响。

### 功能一览

- **Guitar Coach 谱房(独立入口)**:顶部导航栏「Guitar Coach」或直接访问 `/coach`,无需预先上传任何 .gp 文件。
  - 内置 3 首 Demo(民谣扫弦 / 忧郁琶音 / 三拍子琶音),一键加载即弹。
  - 「导入 / 抓谱」:拖入 `.cho/.chordpro/.txt/.song.json`、粘贴文本谱、按 URL 抓取(10s 超时 + 10 分钟磁盘缓存)、联网搜索公开谱源、本地谱库管理(保存/加载/删除)。
  - 中文弹唱文本谱解析:支持 `原调: 1=A`、`选调: 1=G`、`变调夹夹2品`(含"第2品/第２品"写法)、`[前奏][主歌][副歌][间奏][导歌]` 段落标记、全角空格对齐与中英文混排。
- **双视图工作台**:功能谱(NNS/罗马数字/和弦名 + 歌词 + 下一和弦预告灯 + 保留指图)与 alphaTex 编译的六线谱并排/单独切换。
- **带弹练习工具**:节拍器(正拍/细分)、预备拍(0/1/2 小节)、A-B 循环、阶梯提速 Speed Trainer(到目标 BPM 自动封顶)、留白抽考 Mute-Drop(静音小节仅保留节拍器)、双轨音量混音。音频为 Web Audio 双时钟
  lookahead 调度,GUI 光标走 RAF。
- **节奏实验室(Rhythm Lab)**:不依赖任何歌曲,点击步进格子编辑节奏型并即时试听(顶部导航「Rhythm Lab」)。
- **原生 .gp 页面集成**:打开任一 .gp 曲目后,页面内同样嵌入 Coach 工作台,可为原谱叠加 A-B 循环/提速/抽考,并提供内置 Demo/导入谱切换(「返回原谱」随时回到原生播放)。

### 启动方式

```bash
# 常规安装与启动(与原项目一致)
deno install
deno task install-deps
deno task start        # 生产模式,端口 47777

# 开发模式
deno task dev
```

启动后访问 `http://<host>:47777/`,点击顶部导航「Guitar Coach」进入谱房,或直接打开 `/coach`、`/rhythm-lab`。

### 相关验证命令

```bash
cd music-core && npm test && npm run typecheck   # 理论核心(解析/编译/练习引擎)
cd frontend  && npm test && npm run typecheck    # 音频引擎与生命周期单测
deno task check      # fmt + lint + typecheck(后端)
deno task test       # 后端 Deno 测试(含 /api/coach/* 合约测试)
deno task build-frontend
```

### 已知限制

- 联网抓谱仅支持公开纯文本/ChordPro/和弦谱页面;不抓取图片谱,不绕过任何反爬/验证码。
- 速度滑杆与 Speed Trainer 原生模式作用于 alphaTab playbackSpeed,Demo/导入谱模式作用于 Web Audio 引擎,两者不会同时发声。
- Coach 音频为内置合成音色(Karplus-Strong 扫弦 + 节拍器),不替代 .gp 原谱的 MIDI 音源。
