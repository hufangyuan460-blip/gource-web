# Gource Web — 开源项目纪录片生成器

> 把任意 GitHub 仓库的提交历史，在浏览器里实时渲染成一部暗黑霓虹演化树纪录片 —— **零后端、开箱即播、支持一键导出 60fps `.webm` 片花**。
>
> Merry Shipmas 黑客松作品。

---

## 核心亮点

* **Canvas 2D + D3-force 高帧率演化引擎**：目录树随 Commit 时间线动态生长与裁剪，按文件后缀自动分配霓虹配色，贡献者光点平滑飞向目标文件并触发激光束、扩散脉冲与火花粒子。
* **双数据源 + 三层防限流保障**：
  * **离线秒开（0 API 消耗）**：内置演示剧本 + `public/demos/` 预置经典开源仓库快照（`pmndrs/zustand`、`colinhacks/zod`、`preactjs/preact`），断网或无 Token 也能 1 秒开播。
  * **实时拉取任意 GitHub 仓库**：输入 `owner/repo` 或完整链接即可实时解析提交树，自动 4 并发控制、`localStorage` 6 小时缓存，并支持本地配置可选 GitHub Token（解锁 5000 次/小时配额）。
* **电影级交互与探索**：
  * 鼠标悬停节点高亮从文件到根目录的整条祖先链路，并显示不随缩放模糊的完整路径 Tooltip。
  * 单击任意节点平滑推近聚焦并弹出详情卡片（支持一键复制路径、查看改动次数与最近 Commit、直达 GitHub 文件页）。
  * **`Ctrl+K` / `/`** 命令面板支持按文件名或路径多级模糊搜索，一键飞往目标节点。
* **里程碑时间轴与单步控制**：时间轴自动标注版本发布与代码爆发高光点，悬停预览、点击跳转；支持倍速（`0.5x / 1x / 2x / 5x`）与逐条 Commit 步进。
* **纯本地 60fps `.webm` 导出**：基于原生 `canvas.captureStream(60)` + `MediaRecorder`（自适应 VP9/VP8），录制期间自动在画布内嵌仓库标题、日期、里程碑与实时字幕，播完自动留白 1.2 秒并触发下载。
* **链接直达参数**：支持通过 `?demo=zustand` 或 `?repo=owner/repo` 直接分享指定仓库的演化视图。

---

## 快捷键一览

| 快捷键 | 功能 |
| :--- | :--- |
| `Space` | 播放 / 暂停演化动画 |
| `←` / `→` | 逐条回退 / 前进 Commit（前进一步保留激光特效） |
| `Ctrl+K` / `Cmd+K` / `/` | 打开节点模糊搜索面板，一键飞往定位 |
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
    ├── engine/
    │   ├── GourceEngine.ts        # Canvas 2D + D3-force 核心渲染、相机、命中检测与录制字幕层
    │   └── colors.ts              # 文件扩展名霓虹配色映射
    ├── components/
    │   ├── TimelineBar.tsx        # 里程碑打点时间轴与单步控制条
    │   ├── NodeSearchPalette.tsx  # Ctrl+K 节点模糊搜索面板
    │   └── RepoLoaderModal.tsx    # 离线切换 + 实时 GitHub 仓库加载弹窗
    ├── services/
    │   ├── github.ts              # GitHub REST API 拉取、限流保护与 localStorage 缓存
    │   └── offlineDemos.ts        # 离线 Demo 清单与按需加载
    ├── recorder/
    │   └── webmRecorder.ts        # Canvas captureStream + MediaRecorder 导出封装
    ├── data/mockDemo.ts           # 首屏零依赖内置演示剧本
    └── types/repo.ts              # 统一数据协议
```

## 技术栈

React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · HTML5 Canvas 2D · `d3-force` · `lucide-react`

