# Gource Web — 开源项目纪录片生成器

[![Live Demo](https://img.shields.io/badge/Live%20Demo-在线体验-06b6d4?style=for-the-badge&logo=githubpages&logoColor=white)](https://hufangyuan460-blip.github.io/gource-web/)
[![Tech Stack](https://img.shields.io/badge/React%2019%20%2B%20Canvas%202D%20%2B%20D3--force-0f172a?style=for-the-badge)](https://hufangyuan460-blip.github.io/gource-web/)

> **在线体验**：[https://hufangyuan460-blip.github.io/gource-web/](https://hufangyuan460-blip.github.io/gource-web/)（打开即自动播放 `pmndrs/zustand` 演化纪录片，0 API 消耗）
>
> 快捷直达：[pmndrs/zustand](https://hufangyuan460-blip.github.io/gource-web/?demo=zustand) · [colinhacks/zod](https://hufangyuan460-blip.github.io/gource-web/?demo=zod) · [preactjs/preact](https://hufangyuan460-blip.github.io/gource-web/?demo=preact)

<!-- 演示动图展示位：录制 .webm 后转为 GIF 保存到 docs/demo.gif，或直接粘贴 GitHub 上传的视频/动图链接 -->
<!-- ![Gource Web Demo](./docs/demo.gif) -->

> 把任意 GitHub 仓库的提交历史，在浏览器里实时渲染成一部暗黑霓虹演化树纪录片 —— **零后端、开箱即播、支持一键导出 60fps `.webm` 片花**。
>
> Merry Shipmas 黑客松作品。

---

## 核心亮点

* **Canvas 2D + D3-force 星际神经网络引擎**：采用**有机贝塞尔曲线树枝 + 目录星云光域**，支持 **Nebula（深空星云）/ Matrix（黑客终端，含 CRT 扫描线）/ Solar（日珥熔岩）** 三套主题无缝换装；内置**3D 视差闪烁星空、偶发流星、开发者彗星拖尾、沿曲流奔涌的树枝能量光珠、热点文件呼吸光晕、大提交/里程碑扩散冲击波与微震屏**。
* **代码库洞察驾驶舱（快捷键 `I` / `V`）**：不止是演化动画，更是实用的代码分析工具：
  * **三大着色模式一键切换**：**语言（Language）** / **热力图（Heatmap，高频改动文件渐变为琥珀与炽红）** / **作者领地（Ownership，按核心维护者着色）**。
  * **作者聚光灯**：点击任意贡献者，画布仅高亮其参与过的所有文件与沿途目录树枝，其余节点优雅压暗，直观呈现个人代码版图。
  * **高频热点榜**：实时统计改动最频繁的核心文件，点击一键飞往聚焦定位。
* **Web Audio 五声音阶程序化配乐 + 32 柱音频星环**：零音频文件依赖，实时将新增/修改/删除文件与里程碑合成为 D 小调五声音阶宇宙氛围电子乐，驱动根节点外围 32 柱实时频谱星环跳动，并在导出 `.webm` 时**自动混入视频音轨**。
* **电影感自动导演运镜 + 片头片尾闭环**：加载即播 2.4 秒纪录片片头，高能提交与里程碑时自动平滑推近特写再缓缓拉远；播完自动拉回全景并淡入**片尾致谢与 Top 3 贡献者榜单**。
* **三数据源支持（离线 / GitHub / 本地私有库）**：
  * **离线秒开（0 API 消耗）**：内置演示剧本 + `public/demos/` 预置经典开源仓库快照（`pmndrs/zustand`、`colinhacks/zod`、`preactjs/preact`）。
  * **实时拉取任意 GitHub 仓库**：输入 `owner/repo` 或完整链接即可解析提交树，自动 4 并发控制、`localStorage` 6 小时缓存，支持本地配置可选 Token（解锁 5000 次/小时）。
  * **本地 / 私有库 `git log` 拖拽导入**：执行一行 `git log` 命令生成日志文件，直接拖入画布或粘贴即可 100% 浏览器本地解析、零数据上传、无限流。
* **活跃度波形时间轴 + 交互探索**：时间轴上方内置 **Commit 活跃度面积波形图（Sparkline）** 与里程碑高光菱形打点，点击波峰或里程碑直达高潮；支持悬停祖先链路高亮、单击查看详情与 **`Ctrl+K` / `/`** 模糊搜索飞往定位。
* **一键导出 `.webm` 纪录片 & 高清 `.png` 架构海报**：支持纯本地 60fps 视频+音轨混录（自带片头、字幕、水印与片尾榜单），也可随时点击右上角「快照」保存高清 PNG 架构海报。
* **链接直达参数**：支持通过 `?demo=zustand`、`?repo=owner/repo`、`?theme=matrix|solar` 直接分享指定视图。

---

## 快捷键一览

| 快捷键 | 功能 |
| :--- | :--- |
| `Space` | 播放 / 暂停演化动画 |
| `←` / `→` | 逐条回退 / 前进 Commit（前进一步保留激光特效） |
| `Ctrl+K` / `Cmd+K` / `/` | 打开节点模糊搜索面板，一键飞往定位 |
| `I` | 打开 / 收起代码库洞察驾驶舱（热力图、作者领地、热点榜） |
| `V` | 循环切换着色模式（语言 / 热力图 / 作者领地） |
| `T` | 循环切换 Nebula / Matrix / Solar 视觉主题 |
| `D` | 开启 / 关闭电影感自动导演运镜 |
| `M` | 开启 / 静音五声音阶程序化配乐 |
| `R` | 从头重播当前仓库纪录片 |
| `Esc` | 关闭弹窗或取消当前节点选中 |
| 滚轮 / 拖拽 / 双击空白 | 缩放画布 / 平移视角 / 恢复自动镜头追踪 |

---

## 本地运行

```bash
npm install
npm run dev
```

打开浏览器访问 `http://localhost:5173`。

### 抓取最新离线演示仓库

使用内置脚本（零额外依赖，基于 Node 18+ `fetch`）可将任意 GitHub 仓库抓取为离线 JSON 到 `public/demos/` 并自动更新 `manifest.json`：

```bash
# 刷新默认 3 个经典开源仓库（配置 GITHUB_TOKEN 可拉取更多条数）
npm run fetch:demos

# 或抓取指定仓库并合并到离线切换列表
GITHUB_TOKEN=<your_token> node scripts/fetch-demo.mjs vuejs/core --limit=50
```

---

## 构建与部署

项目已配置 `base: './'` 相对路径，同时兼容 **GitHub Pages** 与 **Vercel** 纯静态部署：

```bash
npm run build
```

* **GitHub Pages**：已内置 `.github/workflows/deploy.yml`。推送至 `main` 分支后，在仓库 `Settings → Pages → Source` 中选择 **GitHub Actions** 即可自动构建上线。
* **Vercel**：直接导入仓库，保持默认 Vite 构建配置（`npm run build`，输出目录 `dist`）即可一键部署。

---

## 目录结构

```text
├── .github/workflows/deploy.yml   # GitHub Pages 自动构建与部署工作流
├── public/demos/                  # 离线演示数据集与 manifest 索引
├── scripts/fetch-demo.mjs         # GitHub 仓库离线抓取脚本
└── src/
    ├── audio/
    │   └── soundEngine.ts         # Web Audio D 小调五声音阶合成器与实时 FFT 频谱分析
    ├── engine/
    │   ├── GourceEngine.ts        # Canvas 2D + D3-force 核心渲染、曲线树枝、星云光域、运镜与片头片尾
    │   ├── themes.ts              # Nebula / Matrix / Solar 三套视觉主题配置
    │   └── colors.ts              # 文件扩展名霓虹配色映射
    ├── components/
    │   ├── InsightsDrawer.tsx     # 代码库洞察驾驶舱（热力图、作者领地、聚光灯与热点榜）
    │   ├── TimelineBar.tsx        # Commit 活跃度波形图、里程碑打点时间轴与单步控制条
    │   ├── NodeSearchPalette.tsx  # Ctrl+K 节点模糊搜索面板
    │   └── RepoLoaderModal.tsx    # 离线切换 + GitHub 实时加载 + 本地 git log 拖拽导入弹窗
    ├── services/
    │   ├── github.ts              # GitHub REST API 拉取、限流保护与 localStorage 缓存
    │   ├── gitLogParser.ts        # 本地 git log / RepoDataset JSON 纯前端离线解析器
    │   └── offlineDemos.ts        # 离线 Demo 清单与按需加载
    ├── recorder/
    │   └── webmRecorder.ts        # Canvas captureStream + 音轨混录 MediaRecorder 导出封装
    ├── data/mockDemo.ts           # 首屏零依赖内置演示剧本
    └── types/repo.ts              # 统一数据协议
```

## 技术栈

React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · HTML5 Canvas 2D · `d3-force` · `lucide-react`

