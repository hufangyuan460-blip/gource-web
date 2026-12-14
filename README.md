# Gource Web — Open-Source Repository Documentary Generator

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Launch-06b6d4?style=for-the-badge&logo=githubpages&logoColor=white)](https://hufangyuan460-blip.github.io/gource-web/)
[![Tech Stack](https://img.shields.io/badge/React%2019%20%2B%20Canvas%202D%20%2B%20D3--force-0f172a?style=for-the-badge)](https://hufangyuan460-blip.github.io/gource-web/)

> **Live Demo**: [https://hufangyuan460-blip.github.io/gource-web/](https://hufangyuan460-blip.github.io/gource-web/) (auto-plays `pmndrs/zustand` evolution documentary with 0 API usage)
>
> Quick Links: [pmndrs/zustand](https://hufangyuan460-blip.github.io/gource-web/?demo=zustand) · [colinhacks/zod](https://hufangyuan460-blip.github.io/gource-web/?demo=zod) · [preactjs/preact](https://hufangyuan460-blip.github.io/gource-web/?demo=preact)

![Gource Web Demo](./docs/demo.gif)

> Turn any GitHub repository's commit history into a real-time dark-neon evolution tree documentary right in your browser — **zero backend, instant playback, and one-click 60fps `.webm` video export**.
>
> Built for the Merry Shipmas Hackathon.

---

## Key Features

* **Canvas 2D + D3-force Cosmic Neural Tree Engine**: Organic Bézier branches + directory nebula halos with 3 switchable themes — **Nebula**, **Matrix** (with subtle CRT scanlines), and **Solar**. Includes a **3D parallax twinkling starfield, shooting stars, developer comet trails, energy pulses flowing along branches, hotspot breathing halos, shockwaves, and subtle screen shake**.
* **Codebase Insights Cockpit (Shortcuts `I` / `V`)**: More than an animation — a practical codebase exploration tool:
  * **Three Color Modes**: **Language** (by file extension), **Heatmap** (high-churn files glow amber to crimson), and **Ownership** (colored by primary author).
  * **Author Spotlight**: Click any contributor to illuminate every file and branch they touched while dimming the rest of the tree.
  * **Hotspot Ranking**: Tracks the most frequently modified files in real time; click any entry to fly straight to it.
* **Web Audio Pentatonic Procedural Soundtrack + 32-Bar Audio Ring**: Zero audio asset dependencies — synthesizes D-minor pentatonic ambient tones in real time from file additions, edits, deletions, and milestones, drives a 32-bar FFT spectrum ring around the root node, and **automatically mixes audio into `.webm` exports**.
* **Cinematic Auto-Director Camera + Intro & Outro**: Opens with a 2.4s documentary title card, smoothly zooms in for close-ups on major commits and milestones, then pulls back to an overview with **end credits & Top 3 Contributors** when playback finishes.
* **Three Data Sources (Offline / Live GitHub / Local Private Repos)**:
  * **Instant Offline Demos (0 API cost)**: Built-in script + pre-fetched snapshots in `public/demos/` (`pmndrs/zustand`, `colinhacks/zod`, `preactjs/preact`).
  * **Live GitHub Repo Loader**: Paste `owner/repo` or a full URL to fetch commits with 4-way concurrency control, 6-hour `localStorage` caching, and optional personal GitHub Token support (5,000 req/hr).
  * **Local / Private `git log` Drag & Drop**: Run a one-line `git log` command and drop or paste the output for 100% local in-browser parsing with zero data uploaded.
* **Activity Sparkline Timeline & Interactive Exploration**: Commit activity waveform sparkline + clickable milestone diamonds on the timeline, hover ancestor-chain highlighting, click-to-inspect detail cards, and **`Ctrl+K` / `/`** fuzzy node search.
* **One-Click `.webm` Video & HD `.png` Snapshot Export**: Pure local 60fps video + audio recording (with baked-in intro, subtitles, watermark, and outro), plus instant HD PNG architecture posters.
* **Deep-Link Query Params**: Share specific views via `?demo=zustand`, `?repo=owner/repo`, and `?theme=matrix|solar`.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / pause evolution playback |
| `←` / `→` | Step backward / forward one commit |
| `Ctrl+K` / `Cmd+K` / `/` | Open fuzzy node search palette & fly to node |
| `I` | Toggle Codebase Insights drawer (heatmap, ownership, hotspots) |
| `V` | Cycle color mode (Language / Heatmap / Ownership) |
| `T` | Cycle visual theme (Nebula / Matrix / Solar) |
| `D` | Toggle Cinematic Auto-Director camera |
| `M` | Toggle procedural pentatonic audio |
| `R` | Restart documentary from the beginning |
| `Esc` | Close modal or clear node selection |
| Wheel / Drag / Double-click canvas | Zoom / pan / reset automatic camera tracking |

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### Refreshing Offline Demo Snapshots

Use the zero-dependency script (Node 18+ `fetch`) to fetch any GitHub repo into `public/demos/` and update `manifest.json`:

```bash
# Refresh the 3 default repos (set GITHUB_TOKEN for more commits)
npm run fetch:demos

# Or fetch a custom repo and merge into the offline switcher
GITHUB_TOKEN=<your_token> node scripts/fetch-demo.mjs vuejs/core --limit=50
```

---

## Build & Deployment

Configured with `base: './'` for static deployment on both **GitHub Pages** and **Vercel**:

```bash
npm run build
```

* **GitHub Pages**: Includes `.github/workflows/deploy.yml`. Push to `main` and set `Settings → Pages → Source` to **GitHub Actions**.
* **Vercel**: Import the repo with default Vite settings (`npm run build`, output `dist`).

### GitHub API Modes: Direct vs. Proxy

Live repo loading calls the GitHub REST API. Anonymous requests are capped at **60 requests/hour per IP**, and one repo load costs about 27 requests (meta + commit list + 25 commit details). Without help, a visitor hits `API rate limit exceeded` after switching only 2–3 repos.

| Mode | How to enable | Anonymous requests go to | Requests with a user Token go to |
| --- | --- | --- | --- |
| **Direct** (default) | leave `VITE_GITHUB_API_BASE` unset | `https://api.github.com` (60 req/hr per visitor IP) | `https://api.github.com` |
| **Proxy** | `VITE_GITHUB_API_BASE=https://<worker>/gh` at build time | Cloudflare Worker → GitHub (KV cache for 5 min, plus an optional server-side Token for 5,000 req/hr) | `https://api.github.com` (**a user Token is never sent to the proxy**) |

The local 6-hour `localStorage` cache and the rate-limit display work the same way in both modes.

**Setting up proxy mode**

1. Deploy the `gource-web-proxy` Cloudflare Worker project, which lives in a separate directory next to this repo. Its README covers `wrangler login`, `wrangler kv namespace create CACHE`, the KV binding, `wrangler secret put GITHUB_TOKEN`, and `wrangler deploy`.
2. Point the frontend at the Worker. Vite reads `VITE_*` variables at build time:
   * **Local**: put `VITE_GITHUB_API_BASE=https://gource-web-proxy.<subdomain>.workers.dev/gh` in `.env.local` (git-ignored).
   * **GitHub Pages**: the committed [`.env.production`](./.env.production) sets the Worker URL. The existing workflow picks it up automatically, so `deploy.yml` doesn't need changes. To go back to direct mode, delete the line or set it to `https://api.github.com`.
   * **Vercel**: add `VITE_GITHUB_API_BASE` under Project → Settings → Environment Variables.
3. Check it works: `curl -I https://<worker>/gh/repos/facebook/react` twice. The second response should include `X-Proxy-Cache: HIT`.

> The Worker URL is public configuration, not a secret. Never commit GitHub Tokens. Store the server-side Token only with `wrangler secret put`.

---

## Project Structure

```text
├── .github/workflows/deploy.yml   # GitHub Pages build & deploy workflow
├── public/demos/                  # Offline demo datasets & manifest index
├── scripts/fetch-demo.mjs         # GitHub offline dataset fetcher script
└── src/
    ├── audio/
    │   └── soundEngine.ts         # Web Audio D-minor pentatonic synth & realtime FFT
    ├── engine/
    │   ├── GourceEngine.ts        # Canvas 2D + D3-force renderer, bezier branches, camera & credits
    │   ├── themes.ts              # Nebula / Matrix / Solar visual themes
    │   └── colors.ts              # File extension neon color mapping
    ├── components/
    │   ├── InsightsDrawer.tsx     # Codebase Insights (heatmap, ownership, spotlight, hotspots)
    │   ├── TimelineBar.tsx        # Activity sparkline, milestone markers & playback controls
    │   ├── NodeSearchPalette.tsx  # Ctrl+K fuzzy node search palette
    │   └── RepoLoaderModal.tsx    # Offline demos, live GitHub loader & local git log import
    ├── services/
    │   ├── github.ts              # GitHub REST API client, rate-limit guard & localStorage cache
    │   ├── gitLogParser.ts        # In-browser local git log / RepoDataset JSON parser
    │   └── offlineDemos.ts        # Offline demo manifest & loader
    ├── recorder/
    │   └── webmRecorder.ts        # Canvas captureStream + audio MediaRecorder wrapper
    ├── data/mockDemo.ts           # Zero-dependency built-in fallback demo dataset
    └── types/repo.ts              # Unified repository dataset schema
```

## Tech Stack

React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · HTML5 Canvas 2D · `d3-force` · `lucide-react`
