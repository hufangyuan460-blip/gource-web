# Merry Shipmas 2026 · 参赛材料

> 赛事规则：https://merryshipmas.com/rules ｜ 截止：2026-12-19 23:59 PT（北京时间 12-20 15:59）

## 一句话简介

**EN** — Turn any GitHub repo into an open-source documentary: a live neon evolution tree of its commit history rendered in the browser, with 60fps `.webm` export. Zero backend, zero API key needed.

**中** — 把任意 GitHub 仓库变成一部开源纪录片：浏览器里实时渲染的暗黑霓虹演化树，可一键导出 60fps `.webm`。零后端、零 API 消耗。

## 项目说明（提交用短文 / 约 120 词）

Gource is a beloved tool, but it needs a local install, a GPU-ish desktop and a lot of patience. Gource Web does the same thing in a browser tab: paste `owner/repo` or drop a `git log` file, and you get a living tree of the project's history — branches growing, files glowing, authors' names drifting along the edges, commits scrolling underneath.

It reads three data sources (bundled offline snapshots, live GitHub API, or a local `git log` for private repos that never leaves your machine), renders in Canvas 2D + d3-force, generates its own five-note soundtrack with Web Audio, and records a finished 60fps video with audio in-browser.

For maintainers it doubles as an analysis tool: heat-map the most-churned files, spotlight a contributor's territory, or search any path and fly to it.

Try it: https://hufangyuan460-blip.github.io/gource-web/

## 90 秒演示脚本（录制走「导出 .webm」或屏幕录制）

| 时间 | 画面 | 旁白 |
| --- | --- | --- |
| 0–10s | 打开首页，`pmndrs/zustand` 自动播放片头，树开始长 | "Every repo has a story. Most of it is invisible." |
| 10–25s | 按 `I` 打开洞察，切 Heatmap，高频文件泛红 | "This is zustand's history — the files that keep changing glow hot." |
| 25–40s | 点一个作者做聚光灯，其余节点压暗 | "Click a contributor and its territory lights up." |
| 40–52s | `Ctrl+K` 搜索路径，镜头飞过去 | "Any path in the tree, one keystroke away." |
| 52–66s | 地址栏换成 `?repo=colinhacks/zod`，实时拉取 | "Point it at any repo. No backend, no API key." |
| 66–78s | 拖入本地 `git log` 文件，秒出树 | "Private repo? It parses the log in your browser and never leaves." |
| 78–90s | 点「导出 .webm」，回放刚录好的片子收尾 | "And it films itself. 60fps, with sound. Link in description." |

## 提交清单

- [ ] 主赛道选 **Open build**（通用开发工具，不是 AI agent）
- [ ] 公开可用链接，不能有密码墙：`https://hufangyuan460-blip.github.io/gource-web/`
- [ ] 通过 2/2/1 反馈门：给两个别人的项目各写 ≥2 分钟实测反馈 → 收到 2 条反馈 → 按反馈改 1 处并说明
- [ ] README 里能跑通：`npm install` / `npm run build` / `npm run test`（测试已补，9 个用例）
- [ ] 演示视频：直接导出 60fps `.webm`，够用；若需公开发布再转 mp4
- [ ] 赛前在 `?repo=` 传一个**评委熟悉**的仓库（zustand Zod Preact 三选一已内置）
- [ ] 记录真人使用（评分 20 分看「有没有真人用」，peer tester 不算）

## 评分对照（40 / 20 / 20 / 20）

| 维度 | 现状 | 还能做什么 |
| --- | --- | --- |
| 从起点走了多远（40） | 一周里持续在推，有 2/2/1 可讲的改动 | 每次反馈改动单独一个 commit，提交时贴出来 |
| 能不能用（20） | 已上线 GitHub Pages，构建 7 秒 | 手机端再过一遍 Safari，`webm` 导出加一行提示 |
| 有没有真人用（20） | 只有自己测 | 发到社区/比赛群里拉 5 个真实试用 |
| 记不记得住（20） | 星云主题 + 片头片尾 + 音轨 | 演示视频前 3 秒直接上热力爆炸的高潮帧 |

## 已知短板（有时间就补）

- 没有浏览器端回归测试，只有解析器单测
- GitHub token 存在 localStorage，建议只用只读细粒度 token
- 移动端导出 `.webm` 在 Safari 上未验证
