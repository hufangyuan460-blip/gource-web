import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
  type SimulationLinkDatum,
} from 'd3-force';
import type { CommitSoundEvent } from '../audio/soundEngine';
import type {
  FileChangeType,
  GraphLink,
  GraphNode,
  RepoCommit,
  RepoDataset,
  RepoMilestone,
} from '../types/repo';
import { getExtension } from './colors';
import { resolveDatasetMilestones } from './milestones';
import {
  VISUAL_THEMES,
  getThemeAuthorColor,
  getThemeFileColor,
  type VisualThemeConfig,
  type VisualThemeId,
} from './themes';

interface AuthorAgent {
  id: string;
  name: string;
  baseColor: string;
  color: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  lastActiveMs: number;
  trail: Array<{ x: number; y: number }>;
}

interface DirectorShot {
  x: number;
  y: number;
  zoom: number;
  untilMs: number;
}

interface BranchFlow {
  fromNodeId: string;
  toNodeId: string;
  color: string;
  bornMs: number;
  delayMs: number;
  durationMs: number;
}

interface Shockwave {
  x: number;
  y: number;
  color: string;
  bornMs: number;
  durationMs: number;
  maxRadius: number;
  lineWidth: number;
}

interface LaserBeam {
  authorId: string;
  fromX: number;
  fromY: number;
  toNodeId: string;
  fallbackToX: number;
  fallbackToY: number;
  color: string;
  action: FileChangeType;
  bornMs: number;
  durationMs: number;
}

interface PulseRing {
  nodeId: string;
  fallbackX: number;
  fallbackY: number;
  color: string;
  bornMs: number;
  durationMs: number;
  maxRadius: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  bornMs: number;
  lifeMs: number;
  size: number;
}

interface Star {
  nx: number;
  ny: number;
  r: number;
  alpha: number;
  depth: number;
  phase: number;
  twinkleSpeed: number;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  bornMs: number;
  durationMs: number;
}

export interface SelectedNodeInfo {
  id: string;
  name: string;
  kind: 'root' | 'dir' | 'file';
  ext: string;
  color: string;
  touchCount: number;
  lastCommitSha?: string;
  lastCommitDate?: string;
  lastCommitMessage?: string;
  lastAuthorName?: string;
  childCount?: number;
}

export interface SearchNodeMatch {
  id: string;
  name: string;
  kind: 'root' | 'dir' | 'file';
  ext: string;
  color: string;
  touchCount: number;
  lastTouchedAt: number;
}

export type AnalysisMode = 'language' | 'heatmap' | 'ownership';

export interface AuthorStat {
  id: string;
  name: string;
  color: string;
  commits: number;
  filesOwned: number;
}

export interface HotspotStat {
  id: string;
  name: string;
  ext: string;
  color: string;
  touchCount: number;
  primaryAuthorName: string;
}

interface NodeHistoryMeta {
  touchCount: number;
  lastCommitSha: string;
  lastCommitDate: string;
  lastCommitMessage: string;
  lastAuthorId?: string;
  lastAuthorName: string;
  authorTouches: Record<string, number>;
  primaryAuthorId: string;
}

type LabelSlot =
  | 'top'
  | 'bottom'
  | 'right'
  | 'left'
  | 'top-right'
  | 'top-left'
  | 'bottom-right'
  | 'bottom-left';

interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface LabelObstacle {
  id: string;
  x: number;
  y: number;
  r: number;
  kind: 'author' | 'dir' | 'file';
}

interface LabelCandidate {
  id: string;
  kind: 'author' | 'dir' | 'file';
  text: string;
  compactText: string;
  screenX: number;
  screenY: number;
  anchorRadius: number;
  priority: number;
  alpha: number;
  color: string;
  accentColor?: string;
  pillBg?: boolean;
  mustShow?: boolean;
  fullFont: string;
  fullHeight: number;
  compactFont: string;
  compactHeight: number;
  preferredSlots: LabelSlot[];
}

export interface ExtensionStat {
  ext: string;
  color: string;
  count: number;
}

export interface EngineSnapshot {
  isPlaying: boolean;
  speed: number;
  commitIndex: number;
  totalCommits: number;
  currentCommit: RepoCommit | null;
  activeMilestone: RepoMilestone | null;
  selectedNode: SelectedNodeInfo | null;
  topExtensions: ExtensionStat[];
  topAuthors: AuthorStat[];
  topHotspots: HotspotStat[];
  theme: VisualThemeId;
  analysisMode: AnalysisMode;
  highlightedAuthorId: string | null;
  directorMode: boolean;
  directorActive: boolean;
  fileCount: number;
  dirCount: number;
  authorCount: number;
}

export interface GourceEngineOptions {
  onSnapshot?: (snapshot: EngineSnapshot) => void;
  onCommitVisualized?: (event: CommitSoundEvent) => void;
  getAudioSpectrum?: (out: Float32Array) => boolean;
  /** 基础提交播放速率（每秒推进多少个 commit） */
  baseCommitsPerSecond?: number;
}

export class GourceEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onSnapshot?: (snapshot: EngineSnapshot) => void;
  private onCommitVisualized?: (event: CommitSoundEvent) => void;
  private getAudioSpectrum?: (out: Float32Array) => boolean;
  private baseCommitsPerSecond: number;

  private dataset: RepoDataset | null = null;
  private milestoneByCommitIdx = new Map<number, RepoMilestone>();
  private simulation: Simulation<GraphNode, SimulationLinkDatum<GraphNode>>;
  private nodesMap = new Map<string, GraphNode>();
  private linksMap = new Map<string, GraphLink>();
  private authorsMap = new Map<string, AuthorAgent>();
  private authorCommitCounts = new Map<string, number>();
  private nodeHistory = new Map<string, NodeHistoryMeta>();

  private beams: LaserBeam[] = [];
  private pulses: PulseRing[] = [];
  private sparks: SparkParticle[] = [];
  private branchFlows: BranchFlow[] = [];
  private shockwaves: Shockwave[] = [];
  private stars: Star[] = [];
  private shootingStars: ShootingStar[] = [];
  private nextShootingStarMs = 0;

  // 音频可视化与电影感开场片头 / 片尾致谢
  private spectrumBuf = new Float32Array(32);
  private smoothSpectrum = new Float32Array(32);
  private commitEnergy = 0;
  private introBornMs = 0;
  private readonly introDurationMs = 2400;
  private outroBornMs = 0;
  private outroDismissed = false;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  // 相机状态（世界坐标原点在画布中心）
  private camX = 0;
  private camY = 0;
  private camZoom = 1;
  private targetCamX = 0;
  private targetCamY = 0;
  private targetCamZoom = 1;
  private userControlledCamera = false;
  private shakeIntensity = 0;

  // 视觉主题、分析视图模式、作者聚光灯与自动导演运镜
  private themeId: VisualThemeId = 'nebula';
  private analysisMode: AnalysisMode = 'language';
  private highlightedAuthorId: string | null = null;
  private directorMode = true;
  private directorShot: DirectorShot | null = null;

  // 悬停与点击定位状态
  private hoveredNodeId: string | null = null;
  private hoveredAuthorId: string | null = null;
  private selectedNodeId: string | null = null;
  private focusedNodeId: string | null = null;
  private recordingOverlayEnabled = false;

  // 拖拽交互状态
  private isDragging = false;
  private hasDragged = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private camStartX = 0;
  private camStartY = 0;

  // 播放状态
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private isPlaying = false;
  private speed = 1;
  private commitIndex = -1;
  private commitAccumulator = 0;
  private nextCommitCost = 1;
  private activeMilestone: RepoMilestone | null = null;
  private milestoneUntilMs = 0;
  private lastSnapshotEmitMs = 0;

  constructor(canvas: HTMLCanvasElement, options: GourceEngineOptions = {}) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context');
    }

    this.canvas = canvas;
    this.ctx = ctx;
    this.onSnapshot = options.onSnapshot;
    this.onCommitVisualized = options.onCommitVisualized;
    this.getAudioSpectrum = options.getAudioSpectrum;
    this.baseCommitsPerSecond = options.baseCommitsPerSecond ?? 1.4;

    this.initStars();

    this.simulation = forceSimulation<GraphNode>([])
      .force(
        'link',
        forceLink<GraphNode, GraphLink>([])
          .id((d) => d.id)
          .distance((link) => {
            const target = link.target as GraphNode;
            return target.kind === 'dir' ? 62 : 34;
          })
          .strength(0.85)
      )
      .force(
        'charge',
        forceManyBody<GraphNode>().strength((d) => {
          if (d.kind === 'root') return -240;
          if (d.kind === 'dir') return -120;
          return -38;
        })
      )
      .force('center', forceCenter(0, 0).strength(0.05))
      .force(
        'collide',
        forceCollide<GraphNode>().radius((d) => d.radius + 7).iterations(2)
      )
      .alphaDecay(0.025)
      .velocityDecay(0.36);

    // 停掉 d3 内置 timer，统一在自己的 rAF 中驱动 tick，保证画帧和录制同步
    this.simulation.stop();

    this.bindPointerEvents();
    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    this.startLoop();
  }

  private initStars() {
    this.stars = Array.from({ length: 120 }, () => ({
      nx: Math.random(),
      ny: Math.random(),
      r: 0.55 + Math.random() * 1.35,
      alpha: 0.14 + Math.random() * 0.34,
      depth: 0.25 + Math.random() * 0.75,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.0012 + Math.random() * 0.0024,
    }));
    this.nextShootingStarMs = performance.now() + 2600 + Math.random() * 2600;
  }

  public loadDataset(dataset: RepoDataset, autoPlay = true) {
    this.dataset = dataset;
    this.milestoneByCommitIdx.clear();
    for (const item of resolveDatasetMilestones(dataset)) {
      this.milestoneByCommitIdx.set(item.commitIndex, item.milestone);
    }
    this.resetGraph();
    this.userControlledCamera = false;
    this.isPlaying = autoPlay;
    this.introBornMs = performance.now();
    this.emitSnapshot(true);
  }

  public play() {
    if (!this.dataset) return;
    if (this.commitIndex >= this.dataset.commits.length - 1) {
      this.resetGraph();
      this.introBornMs = performance.now();
    }
    this.outroBornMs = 0;
    this.outroDismissed = false;
    this.isPlaying = true;
    this.emitSnapshot(true);
  }

  public pause() {
    this.isPlaying = false;
    this.emitSnapshot(true);
  }

  public togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public restart() {
    if (!this.dataset) return;
    this.resetGraph();
    this.userControlledCamera = false;
    this.isPlaying = true;
    this.introBornMs = performance.now();
    this.emitSnapshot(true);
  }

  public setSpeed(speed: number) {
    this.speed = speed;
    this.emitSnapshot(true);
  }

  private get theme(): VisualThemeConfig {
    return VISUAL_THEMES[this.themeId];
  }

  public setTheme(nextTheme: VisualThemeId) {
    if (this.themeId === nextTheme) return;
    this.themeId = nextTheme;
    const theme = this.theme;

    // 实时重算所有现存节点与开发者的配色，实现零延迟无缝换装
    for (const node of this.nodesMap.values()) {
      if (node.kind === 'root') {
        node.color = theme.rootColor;
      } else if (node.kind === 'dir') {
        node.color = theme.dirColor;
      } else {
        node.color = getThemeFileColor(nextTheme, node.ext);
      }
    }
    for (const agent of this.authorsMap.values()) {
      agent.color = getThemeAuthorColor(nextTheme, agent.id, agent.baseColor);
    }

    this.emitSnapshot(true);
  }

  public setDirectorMode(enabled: boolean) {
    this.directorMode = enabled;
    if (!enabled) {
      this.directorShot = null;
    } else {
      this.userControlledCamera = false;
      this.focusedNodeId = null;
    }
    this.emitSnapshot(true);
  }

  public toggleDirectorMode(): boolean {
    this.setDirectorMode(!this.directorMode);
    return this.directorMode;
  }

  public setAnalysisMode(mode: AnalysisMode) {
    if (this.analysisMode === mode) return;
    this.analysisMode = mode;
    this.emitSnapshot(true);
  }

  public cycleAnalysisMode(): AnalysisMode {
    const order: AnalysisMode[] = ['language', 'heatmap', 'ownership'];
    const next = order[(order.indexOf(this.analysisMode) + 1) % order.length];
    this.setAnalysisMode(next);
    return next;
  }

  public setHighlightedAuthor(authorId: string | null) {
    if (this.highlightedAuthorId === authorId) return;
    this.highlightedAuthorId = authorId;
    this.emitSnapshot(true);
  }

  /** 导出当前演化星图为高清 PNG 架构快照（自带仓库标题、指标与当前视图模式水印） */
  public captureSnapshotPng(): Promise<Blob> {
    const prevOverlay = this.recordingOverlayEnabled;
    const prevDismissed = this.outroDismissed;
    this.recordingOverlayEnabled = true;
    this.outroDismissed = true;
    this.render(performance.now());
    this.recordingOverlayEnabled = prevOverlay;
    this.outroDismissed = prevDismissed;

    return new Promise<Blob>((resolve, reject) => {
      this.canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to generate PNG snapshot. Please try again.'));
        }
      }, 'image/png');
    });
  }

  public resetCamera() {
    this.userControlledCamera = false;
    this.focusedNodeId = null;
    this.directorShot = null;
    this.emitSnapshot(true);
  }

  /** 开启/关闭录制时的 Canvas 内嵌纪录片字幕与水印层 */
  public setRecordingOverlay(enabled: boolean) {
    this.recordingOverlayEnabled = enabled;
  }

  /** 聚焦并平滑缩放定位到指定节点 */
  public focusNode(nodeId: string) {
    const node = this.nodesMap.get(nodeId);
    if (!node) return;
    this.selectedNodeId = nodeId;
    this.focusedNodeId = nodeId;
    this.userControlledCamera = true;
    this.targetCamX = node.x ?? 0;
    this.targetCamY = node.y ?? 0;
    this.targetCamZoom = Math.max(this.targetCamZoom, node.kind === 'root' ? 1.2 : 1.75);

    // 触发一圈聚焦脉冲反馈
    this.pulses.push({
      nodeId,
      fallbackX: node.x ?? 0,
      fallbackY: node.y ?? 0,
      color: node.kind === 'file' ? node.color : '#38bdf8',
      bornMs: performance.now(),
      durationMs: 750,
      maxRadius: 28,
    });
    this.emitSnapshot(true);
  }

  public clearSelection() {
    this.outroDismissed = true;
    if (!this.selectedNodeId && !this.focusedNodeId) return;
    this.selectedNodeId = null;
    this.focusedNodeId = null;
    this.emitSnapshot(true);
  }

  public dismissOutro() {
    this.outroDismissed = true;
  }

  /** 按文件名或路径模糊搜索当前演化树中的节点；空查询时返回最近活跃节点 */
  public searchNodes(rawQuery: string, limit = 20): SearchNodeMatch[] {
    const query = rawQuery.trim().toLowerCase();
    const candidates: Array<{ item: SearchNodeMatch; score: number }> = [];

    for (const node of this.nodesMap.values()) {
      if (node.kind === 'root' && !query) continue;

      const history = this.nodeHistory.get(node.id);
      const touchCount = history?.touchCount ?? 0;

      if (!query) {
        candidates.push({
          item: {
            id: node.id,
            name: node.name,
            kind: node.kind,
            ext: node.ext,
            color: node.color,
            touchCount,
            lastTouchedAt: node.lastTouchedAt,
          },
          score: node.kind === 'file' ? 10 : 5,
        });
        continue;
      }

      const nameLower = node.name.toLowerCase();
      const pathLower = (node.kind === 'root' ? node.name : node.id).toLowerCase();
      const score = this.scoreFuzzyMatch(query, nameLower, pathLower, node.kind);
      if (score > 0) {
        candidates.push({
          item: {
            id: node.id,
            name: node.name,
            kind: node.kind,
            ext: node.ext,
            color: node.color,
            touchCount,
            lastTouchedAt: node.lastTouchedAt,
          },
          score,
        });
      }
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.item.lastTouchedAt !== a.item.lastTouchedAt) {
        return b.item.lastTouchedAt - a.item.lastTouchedAt;
      }
      return a.item.id.length - b.item.id.length;
    });

    return candidates.slice(0, limit).map((c) => c.item);
  }

  private scoreFuzzyMatch(
    query: string,
    nameLower: string,
    pathLower: string,
    kind: GraphNode['kind']
  ): number {
    const kindBoost = kind === 'file' ? 6 : 0;

    if (nameLower === query) return 1000 + kindBoost;
    if (nameLower.startsWith(query)) return 800 + kindBoost;

    const nameIdx = nameLower.indexOf(query);
    if (nameIdx !== -1) {
      return 620 - nameIdx * 4 + kindBoost;
    }

    const pathIdx = pathLower.indexOf(query);
    if (pathIdx !== -1) {
      return 440 - Math.min(200, pathIdx * 2) + kindBoost;
    }

    // 子序列模糊匹配（按顺序匹配字符，连续命中和分隔符后命中加分）
    let qi = 0;
    let score = 0;
    let consecutive = 0;
    for (let i = 0; i < pathLower.length && qi < query.length; i += 1) {
      if (pathLower[i] === query[qi]) {
        qi += 1;
        consecutive += 1;
        score += 12 + consecutive * 6;
        if (i === 0 || '/._-'.includes(pathLower[i - 1])) {
          score += 18;
        }
      } else {
        consecutive = 0;
      }
    }

    if (qi < query.length) return 0;
    return score + kindBoost;
  }

  /** 跳转到指定 commit 下标（静默重建图结构，不爆发过多历史特效） */
  public seekToCommit(targetIndex: number) {
    if (!this.dataset) return;
    const clamped = Math.max(-1, Math.min(targetIndex, this.dataset.commits.length - 1));
    this.resetGraph();

    const now = performance.now();
    for (let i = 0; i <= clamped; i += 1) {
      this.applyCommit(this.dataset.commits[i], now, i === clamped, i);
      if (i % 4 === 0) {
        this.simulation.tick(2);
      }
    }
    this.commitIndex = clamped;
    this.commitAccumulator = 0;
    this.nextCommitCost = 1;
    this.simulation.alpha(0.35);
    this.emitSnapshot(true);
  }

  /** 逐条步进 Commit（delta = +1 前进一步并保留激光特效；delta = -1 回退一步） */
  public stepCommit(delta: number) {
    if (!this.dataset || this.dataset.commits.length === 0 || delta === 0) return;
    this.isPlaying = false;
    this.commitAccumulator = 0;
    this.nextCommitCost = 1;

    if (delta === 1) {
      const nextIdx = this.commitIndex + 1;
      if (nextIdx >= this.dataset.commits.length) {
        this.emitSnapshot(true);
        return;
      }
      this.commitIndex = nextIdx;
      this.applyCommit(this.dataset.commits[nextIdx], performance.now(), true, nextIdx);
      this.emitSnapshot(true);
      return;
    }

    const target = Math.max(0, Math.min(this.dataset.commits.length - 1, this.commitIndex + delta));
    if (target === this.commitIndex) {
      this.emitSnapshot(true);
      return;
    }
    this.seekToCommit(target);
  }

  public resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(width * this.dpr);
    this.canvas.height = Math.floor(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  public destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindPointerEvents();
  }

  private resetGraph() {
    this.nodesMap.clear();
    this.linksMap.clear();
    this.authorsMap.clear();
    this.authorCommitCounts.clear();
    this.nodeHistory.clear();
    this.beams = [];
    this.pulses = [];
    this.sparks = [];
    this.branchFlows = [];
    this.shockwaves = [];
    this.shakeIntensity = 0;
    this.directorShot = null;
    this.commitIndex = -1;
    // 预填充一部分累加器，让开场首条提交在 ~160ms 内自然萌芽，避免片头空等
    this.commitAccumulator = 0.78;
    this.nextCommitCost = 1;
    this.activeMilestone = null;
    this.milestoneUntilMs = 0;
    this.outroBornMs = 0;
    this.outroDismissed = false;
    this.highlightedAuthorId = null;
    this.hoveredNodeId = null;
    this.hoveredAuthorId = null;
    this.selectedNodeId = null;
    this.focusedNodeId = null;

    // 放入根节点
    const rootNode: GraphNode = {
      id: '',
      name: this.dataset?.repo.name ?? 'root',
      kind: 'root',
      parentId: null,
      ext: '',
      color: this.theme.rootColor,
      createdAt: performance.now(),
      lastTouchedAt: performance.now(),
      radius: 7,
      x: 0,
      y: 0,
      fx: 0,
      fy: 0,
    };
    this.nodesMap.set('', rootNode);
    this.syncSimulation();
  }

  private syncSimulation() {
    const nodes = Array.from(this.nodesMap.values());
    const links = Array.from(this.linksMap.values());

    this.simulation.nodes(nodes);
    const linkForce = this.simulation.force('link') as ReturnType<
      typeof forceLink<GraphNode, GraphLink>
    >;
    if (linkForce) {
      linkForce.links(links);
    }
  }

  private ensureDirectory(dirPath: string, nowMs: number, isHistorical = false): GraphNode {
    const existing = this.nodesMap.get(dirPath);
    if (existing) {
      if (!isHistorical) {
        existing.lastTouchedAt = nowMs;
      }
      return existing;
    }

    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const parentId = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    const parentNode =
      parentId === '' ? this.nodesMap.get('')! : this.ensureDirectory(parentId, nowMs, isHistorical);

    const angle = Math.random() * Math.PI * 2;
    const dist = 28 + Math.random() * 18;
    const dirNode: GraphNode = {
      id: dirPath,
      name,
      kind: 'dir',
      parentId,
      ext: '',
      color: this.theme.dirColor,
      createdAt: isHistorical ? nowMs - 2000 : nowMs,
      lastTouchedAt: isHistorical ? nowMs - 2600 : nowMs,
      radius: 5,
      x: (parentNode.x ?? 0) + Math.cos(angle) * dist,
      y: (parentNode.y ?? 0) + Math.sin(angle) * dist,
    };

    this.nodesMap.set(dirPath, dirNode);
    this.linksMap.set(`${parentId}->${dirPath}`, {
      source: parentId,
      target: dirPath,
    });
    return dirNode;
  }

  private applyCommit(
    commit: RepoCommit,
    nowMs: number,
    spawnEffects: boolean,
    commitIdx: number
  ): boolean {
    if (!this.dataset) return false;

    const authorMeta = this.dataset.authors[commit.authorId] ?? {
      id: commit.authorId,
      name: commit.authorId,
      color: '#38bdf8',
    };

    let agent = this.authorsMap.get(authorMeta.id);
    if (!agent) {
      const spawnAngle = Math.random() * Math.PI * 2;
      agent = {
        id: authorMeta.id,
        name: authorMeta.name,
        baseColor: authorMeta.color,
        color: getThemeAuthorColor(this.themeId, authorMeta.id, authorMeta.color),
        x: Math.cos(spawnAngle) * 160,
        y: Math.sin(spawnAngle) * 160,
        targetX: 0,
        targetY: 0,
        lastActiveMs: nowMs,
        trail: [],
      };
      this.authorsMap.set(authorMeta.id, agent);
    }
    agent.lastActiveMs = nowMs;
    this.authorCommitCounts.set(
      authorMeta.id,
      (this.authorCommitCounts.get(authorMeta.id) ?? 0) + 1
    );

    let graphChanged = false;
    let sumX = 0;
    let sumY = 0;
    let touchedCount = 0;
    let addedCount = 0;
    let modifiedCount = 0;
    let deletedCount = 0;
    let maxDepth = 1;
    let branchFlowSpawned = 0;
    let commitBeamsSpawned = 0;
    let commitSparksSpawned = 0;
    const totalFilesInCommit = commit.files.length;
    // 大提交按均匀步长采样发射激光与粒子，避免 60~87 文件提交在叠加模式下白屏糊成一片
    const maxBeamsPerCommit = 12;
    const effectStride = Math.max(1, Math.ceil(totalFilesInCommit / maxBeamsPerCommit));
    let fileLoopIdx = 0;

    for (const file of commit.files) {
      const currentFileIdx = fileLoopIdx;
      fileLoopIdx += 1;
      const cleanPath = file.path.replace(/^\/+/, '');
      if (!cleanPath) continue;

      const parts = cleanPath.split('/');
      const fileName = parts[parts.length - 1];
      const parentId = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
      if (parts.length > maxDepth) {
        maxDepth = parts.length;
      }

      const shouldEmitEffect =
        spawnEffects &&
        commitBeamsSpawned < maxBeamsPerCommit &&
        currentFileIdx % effectStride === 0;

      if (file.action === 'D') {
        deletedCount += 1;
        const target = this.nodesMap.get(cleanPath);
        if (target) {
          const tx = target.x ?? 0;
          const ty = target.y ?? 0;
          sumX += tx;
          sumY += ty;
          touchedCount += 1;

          if (shouldEmitEffect) {
            const sparkBudget = Math.max(0, 24 - commitSparksSpawned);
            commitSparksSpawned += this.spawnEditEffects(
              agent,
              cleanPath,
              tx,
              ty,
              '#fb7185',
              'D',
              nowMs,
              sparkBudget
            );
            commitBeamsSpawned += 1;
          }
          this.nodesMap.delete(cleanPath);
          this.linksMap.delete(`${parentId}->${cleanPath}`);
          if (this.hoveredNodeId === cleanPath) this.hoveredNodeId = null;
          if (this.selectedNodeId === cleanPath) this.selectedNodeId = null;
          if (this.focusedNodeId === cleanPath) this.focusedNodeId = null;
          graphChanged = true;
        }
        continue;
      }

      const isHistorical = !spawnEffects;
      const parentNode =
        parentId === '' ? this.nodesMap.get('')! : this.ensureDirectory(parentId, nowMs, isHistorical);

      let fileNode = this.nodesMap.get(cleanPath);
      if (!fileNode) {
        const ext = getExtension(cleanPath);
        const angle = Math.random() * Math.PI * 2;
        const dist = 20 + Math.random() * 14;
        fileNode = {
          id: cleanPath,
          name: fileName,
          kind: 'file',
          parentId,
          ext,
          color: getThemeFileColor(this.themeId, ext),
          createdAt: isHistorical ? nowMs - 2000 : nowMs,
          lastTouchedAt: isHistorical ? nowMs - 2600 : nowMs,
          radius: 4.2,
          x: (parentNode.x ?? 0) + Math.cos(angle) * dist,
          y: (parentNode.y ?? 0) + Math.sin(angle) * dist,
        };
        this.nodesMap.set(cleanPath, fileNode);
        this.linksMap.set(`${parentId}->${cleanPath}`, {
          source: parentId,
          target: cleanPath,
        });
        graphChanged = true;
      } else if (!isHistorical) {
        fileNode.lastTouchedAt = nowMs;
      }

      const prevHistory = this.nodeHistory.get(cleanPath);
      const nextAuthorTouches: Record<string, number> = {
        ...(prevHistory?.authorTouches ?? {}),
        [authorMeta.id]: (prevHistory?.authorTouches?.[authorMeta.id] ?? 0) + 1,
      };
      let primaryAuthorId = authorMeta.id;
      let maxAuthorCount = -1;
      for (const [aid, cnt] of Object.entries(nextAuthorTouches)) {
        if (cnt > maxAuthorCount) {
          maxAuthorCount = cnt;
          primaryAuthorId = aid;
        }
      }

      this.nodeHistory.set(cleanPath, {
        touchCount: (prevHistory?.touchCount ?? 0) + 1,
        lastCommitSha: commit.sha,
        lastCommitDate: commit.date,
        lastCommitMessage: commit.message,
        lastAuthorId: authorMeta.id,
        lastAuthorName: authorMeta.name,
        authorTouches: nextAuthorTouches,
        primaryAuthorId,
      });

      const fx = fileNode.x ?? 0;
      const fy = fileNode.y ?? 0;
      sumX += fx;
      sumY += fy;
      touchedCount += 1;

      if (file.action === 'A') {
        addedCount += 1;
      } else {
        modifiedCount += 1;
      }

      if (shouldEmitEffect) {
        const sparkBudget = Math.max(0, 24 - commitSparksSpawned);
        commitSparksSpawned += this.spawnEditEffects(
          agent,
          cleanPath,
          fx,
          fy,
          fileNode.color,
          file.action,
          nowMs,
          sparkBudget
        );
        commitBeamsSpawned += 1;
        if (branchFlowSpawned < 2) {
          this.spawnBranchFlow(cleanPath, fileNode.color, nowMs);
          branchFlowSpawned += 1;
        }
      }
    }

    const avgX = touchedCount > 0 ? sumX / touchedCount : 0;
    const avgY = touchedCount > 0 ? sumY / touchedCount : 0;

    if (touchedCount > 0) {
      // 开发者停在目标点附近一点偏移，避免完全盖住文件节点
      const offsetAngle = Math.atan2(agent.y - avgY, agent.x - avgX);
      agent.targetX = avgX + Math.cos(offsetAngle) * 42;
      agent.targetY = avgY + Math.sin(offsetAngle) * 42;
    }

    if (graphChanged) {
      this.syncSimulation();
      this.simulation.alpha(0.45);
    }

    // 检查是否命中里程碑（基于统一解析的 commitIndex 精确触发，覆盖大版本发布与代码暴增日）
    let hitMilestone = false;
    if (spawnEffects) {
      const hit = this.milestoneByCommitIdx.get(commitIdx);
      if (hit) {
        this.activeMilestone = hit;
        this.milestoneUntilMs = nowMs + 4400;
        hitMilestone = true;
      }
    }

    const isBurst = commit.files.length >= 5;

    // 大提交或里程碑：触发全屏扩散冲击波 + 轻微震屏 + 导演模式特写运镜
    if (spawnEffects && (hitMilestone || isBurst)) {
      const milestoneColor =
        this.activeMilestone?.kind === 'burst' ? '#fb7185' : this.theme.milestonePrimary;
      this.shakeIntensity = Math.min(11, Math.max(this.shakeIntensity, hitMilestone ? 8.5 : 4.8));
      this.shockwaves.push({
        x: avgX,
        y: avgY,
        color: hitMilestone ? milestoneColor : agent.color,
        bornMs: nowMs,
        durationMs: hitMilestone ? 1250 : 900,
        maxRadius: hitMilestone ? 340 : 210,
        lineWidth: hitMilestone ? 2.8 : 2,
      });
      if (hitMilestone) {
        this.shockwaves.push({
          x: avgX,
          y: avgY,
          color: this.theme.milestoneSecondary,
          bornMs: nowMs + 110,
          durationMs: 1100,
          maxRadius: 260,
          lineWidth: 1.8,
        });
      }

      if (
        this.directorMode &&
        !this.userControlledCamera &&
        this.focusedNodeId === null &&
        touchedCount > 0
      ) {
        this.directorShot = {
          x: avgX,
          y: avgY,
          zoom: hitMilestone ? 1.72 : 1.46,
          untilMs: nowMs + (hitMilestone ? 2800 : 2100),
        };
      }
    }

    // 触发五声音阶程序化音效回调并注入视觉脉冲能量
    if (spawnEffects) {
      this.nextCommitCost = this.computeCommitStepWeight(commit, hitMilestone);
    }

    if (spawnEffects && touchedCount > 0) {
      this.commitEnergy = Math.min(1, this.commitEnergy + (hitMilestone ? 0.95 : isBurst ? 0.65 : 0.35));
      this.onCommitVisualized?.({
        addedCount,
        modifiedCount,
        deletedCount,
        maxDepth,
        isBurst,
        isMilestone: hitMilestone,
      });
    }
    return hitMilestone;
  }

  /**
   * 按提交体量微调下一条提交的停留权重：
   * 普通提交保持平稳 1.0 节拍，大提交与里程碑略多留出呼吸时间，确保 100 条提交 1x 约 70-76 秒播完。
   */
  private computeCommitStepWeight(commit: RepoCommit, isMilestone: boolean): number {
    const fileCount = commit.files.length;
    let weight = 1.0;
    if (fileCount >= 15) {
      weight = 1.28;
    } else if (fileCount >= 5) {
      weight = 1.12;
    }
    if (isMilestone) {
      weight = Math.max(weight, 1.35);
    }
    return weight;
  }

  private spawnBranchFlow(targetNodeId: string, color: string, nowMs: number) {
    // 沿祖先链收集从根到目标节点的边，逐段发射能量光珠
    const edges: Array<{ from: string; to: string }> = [];
    let curr = this.nodesMap.get(targetNodeId);
    while (curr && curr.parentId !== null && edges.length < 5) {
      edges.push({ from: curr.parentId, to: curr.id });
      curr = this.nodesMap.get(curr.parentId);
    }
    edges.reverse();

    edges.forEach((edge, idx) => {
      this.branchFlows.push({
        fromNodeId: edge.from,
        toNodeId: edge.to,
        color,
        bornMs: nowMs,
        delayMs: idx * 95,
        durationMs: 260,
      });
    });

    if (this.branchFlows.length > 90) {
      this.branchFlows.splice(0, this.branchFlows.length - 90);
    }
  }

  private spawnEditEffects(
    agent: AuthorAgent,
    nodeId: string,
    x: number,
    y: number,
    color: string,
    action: FileChangeType,
    nowMs: number,
    sparkBudget = 6
  ): number {
    const speedScale = Math.pow(Math.max(0.5, this.speed), 0.35);

    this.beams.push({
      authorId: agent.id,
      fromX: agent.x,
      fromY: agent.y,
      toNodeId: nodeId,
      fallbackToX: x,
      fallbackToY: y,
      color: action === 'D' ? '#fb7185' : agent.color,
      action,
      bornMs: nowMs,
      durationMs: Math.max(240, Math.round(460 / speedScale)),
    });
    if (this.beams.length > 42) {
      this.beams.splice(0, this.beams.length - 42);
    }

    this.pulses.push({
      nodeId,
      fallbackX: x,
      fallbackY: y,
      color,
      bornMs: nowMs,
      durationMs: Math.max(360, Math.round(680 / speedScale)),
      maxRadius: action === 'A' ? 18 : 14,
    });
    if (this.pulses.length > 48) {
      this.pulses.splice(0, this.pulses.length - 48);
    }

    const desiredSparks = action === 'A' ? 4 : 3;
    const sparkCount = Math.min(desiredSparks, sparkBudget);
    for (let i = 0; i < sparkCount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = 0.75 + Math.random() * 1.55;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        color,
        bornMs: nowMs,
        lifeMs: Math.max(220, Math.round((340 + Math.random() * 260) / speedScale)),
        size: 0.85 + Math.random() * 0.8,
      });
    }
    if (this.sparks.length > 140) {
      this.sparks.splice(0, this.sparks.length - 140);
    }
    return sparkCount;
  }

  private startLoop() {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      const dtMs = Math.min(nowMs - this.lastFrameMs, 50);
      this.lastFrameMs = nowMs;

      this.update(nowMs, dtMs);
      this.render(nowMs);

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(nowMs: number, dtMs: number) {
    // 1. 推进提交时间轴（结合提交体量权重，1x/2x/5x 严格成比例且不卡顿）
    if (this.isPlaying && this.dataset && this.dataset.commits.length > 0) {
      this.commitAccumulator += (dtMs / 1000) * this.baseCommitsPerSecond * this.speed;
      let stepsThisFrame = 0;
      while (this.commitAccumulator >= this.nextCommitCost && stepsThisFrame < 4) {
        this.commitAccumulator -= this.nextCommitCost;
        stepsThisFrame += 1;
        const nextIdx = this.commitIndex + 1;
        if (nextIdx >= this.dataset.commits.length) {
          this.isPlaying = false;
          this.commitAccumulator = 0;
          this.nextCommitCost = 1;
          this.directorShot = null;
          this.outroBornMs = nowMs;
          this.outroDismissed = false;
          // 播完时触发一道柔和全景收尾光环，镜头同步拉远
          this.shockwaves.push({
            x: 0,
            y: 0,
            color: this.theme.accent,
            bornMs: nowMs,
            durationMs: 1400,
            maxRadius: 360,
            lineWidth: 2,
          });
          this.emitSnapshot(true);
          break;
        }
        this.commitIndex = nextIdx;
        const hitMilestone = this.applyCommit(
          this.dataset.commits[nextIdx],
          nowMs,
          true,
          nextIdx
        );
        this.emitSnapshot(hitMilestone);
      }
    }

    // 2. 驱动力导向物理模拟
    if (this.simulation.alpha() > 0.008) {
      this.simulation.tick(1);
    }

    // 3. 平滑移动开发者光点并更新彗星拖尾（随倍速适度提速，避免 5x 时追不上文件）
    const speedMoveScale = Math.pow(Math.max(0.5, this.speed), 0.35);
    const lerp = Math.min(1, (dtMs / 1000) * 5.8 * speedMoveScale);
    for (const agent of this.authorsMap.values()) {
      const prevX = agent.x;
      const prevY = agent.y;
      agent.x += (agent.targetX - agent.x) * lerp;
      agent.y += (agent.targetY - agent.y) * lerp;

      const moved = Math.hypot(agent.x - prevX, agent.y - prevY);
      if (moved > 1.6) {
        agent.trail.push({ x: agent.x, y: agent.y });
        if (agent.trail.length > 10) {
          agent.trail.shift();
        }
      } else if (agent.trail.length > 0) {
        // 停靠减速时干脆利落地收回拖尾，避免糊成一团
        agent.trail.splice(0, Math.min(2, agent.trail.length));
      }
    }

    // 4. 更新粒子、能量流光、冲击波与震屏衰减
    this.beams = this.beams.filter((b) => nowMs - b.bornMs < b.durationMs);
    this.pulses = this.pulses.filter((p) => nowMs - p.bornMs < p.durationMs);
    this.branchFlows = this.branchFlows.filter(
      (f) => nowMs - f.bornMs < f.delayMs + f.durationMs
    );
    this.shockwaves = this.shockwaves.filter(
      (w) => nowMs - w.bornMs < w.durationMs
    );

    if (this.shakeIntensity > 0) {
      this.shakeIntensity *= Math.pow(0.012, dtMs / 1000);
      if (this.shakeIntensity < 0.08) {
        this.shakeIntensity = 0;
      }
    }

    // 更新偶发深空流星
    if (nowMs >= this.nextShootingStarMs && this.width > 0 && this.height > 0) {
      const fromLeft = Math.random() > 0.35;
      const startX = fromLeft
        ? Math.random() * this.width * 0.65
        : this.width * (0.35 + Math.random() * 0.65);
      const startY = Math.random() * this.height * 0.45;
      const angle = fromLeft ? 0.32 + Math.random() * 0.38 : Math.PI - (0.32 + Math.random() * 0.38);
      const speed = 520 + Math.random() * 340;
      this.shootingStars.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        length: 68 + Math.random() * 64,
        bornMs: nowMs,
        durationMs: 650 + Math.random() * 420,
      });
      this.nextShootingStarMs = nowMs + 3600 + Math.random() * 4200;
    }
    this.shootingStars = this.shootingStars.filter((m) => nowMs - m.bornMs < m.durationMs);

    // 更新实时音频频谱与提交能量衰减（用于根节点音频星环）
    this.commitEnergy *= Math.pow(0.08, dtMs / 1000);
    if (this.commitEnergy < 0.005) this.commitEnergy = 0;

    const hasLiveAudio = this.getAudioSpectrum?.(this.spectrumBuf) ?? false;
    const specLerp = Math.min(1, (dtMs / 1000) * 14);
    for (let i = 0; i < this.smoothSpectrum.length; i += 1) {
      const fallbackWave =
        this.commitEnergy > 0.01
          ? this.commitEnergy * (0.45 + 0.55 * Math.abs(Math.sin(nowMs * 0.006 + i * 0.55)))
          : 0.04 + 0.03 * Math.sin(nowMs * 0.002 + i * 0.4);
      const target = hasLiveAudio
        ? Math.max(this.spectrumBuf[i], fallbackWave * 0.45)
        : fallbackWave;
      this.smoothSpectrum[i] += (target - this.smoothSpectrum[i]) * specLerp;
    }

    for (const s of this.sparks) {
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.945;
      s.vy *= 0.945;
    }
    this.sparks = this.sparks.filter((s) => nowMs - s.bornMs < s.lifeMs);

    if (this.activeMilestone && nowMs > this.milestoneUntilMs) {
      this.activeMilestone = null;
      this.emitSnapshot(true);
    }

    // 5. 自动镜头适配 / 导演特写运镜 / 聚焦节点追踪
    if (this.directorShot && nowMs > this.directorShot.untilMs) {
      this.directorShot = null;
      this.emitSnapshot(true);
    }

    if (this.focusedNodeId !== null) {
      const target = this.nodesMap.get(this.focusedNodeId);
      if (target) {
        this.targetCamX = target.x ?? 0;
        this.targetCamY = target.y ?? 0;
      } else {
        this.focusedNodeId = null;
      }
    } else if (!this.userControlledCamera) {
      if (this.directorMode && this.directorShot) {
        this.targetCamX = this.directorShot.x;
        this.targetCamY = this.directorShot.y;
        this.targetCamZoom = this.directorShot.zoom;
      } else {
        this.computeAutoCamera();
      }
    }
    const isDirectorTracking = Boolean(
      this.directorMode && this.directorShot && !this.userControlledCamera && this.focusedNodeId === null
    );
    const camLerp = Math.min(1, (dtMs / 1000) * (isDirectorTracking ? 2.6 : 4.2));
    this.camX += (this.targetCamX - this.camX) * camLerp;
    this.camY += (this.targetCamY - this.camY) * camLerp;
    this.camZoom += (this.targetCamZoom - this.camZoom) * camLerp;
  }

  private computeAutoCamera() {
    if (this.nodesMap.size <= 1) {
      this.targetCamX = 0;
      this.targetCamY = 0;
      this.targetCamZoom = 1.15;
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const node of this.nodesMap.values()) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    const padX = 180;
    const padY = 180;
    const spanX = Math.max(260, maxX - minX + padX * 2);
    const spanY = Math.max(220, maxY - minY + padY * 2);

    this.targetCamX = (minX + maxX) / 2;
    this.targetCamY = (minY + maxY) / 2;
    const fitZoom = Math.min(this.width / spanX, this.height / spanY);
    this.targetCamZoom = Math.max(0.42, Math.min(1.35, fitZoom));
  }

  private render(nowMs: number) {
    const ctx = this.ctx;
    const theme = this.theme;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 背景
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 柔和中心径向微光
    const bgGrad = ctx.createRadialGradient(
      this.width / 2,
      this.height / 2,
      10,
      this.width / 2,
      this.height / 2,
      Math.max(this.width, this.height) * 0.65
    );
    bgGrad.addColorStop(0, theme.radialInner);
    bgGrad.addColorStop(1, theme.radialOuter);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 3D 视差闪烁星空点阵
    for (const star of this.stars) {
      const parallax = star.depth * 0.06;
      const sx = (((star.nx * this.width - this.camX * parallax) % this.width) + this.width) % this.width;
      const sy = (((star.ny * this.height - this.camY * parallax) % this.height) + this.height) % this.height;
      const twinkle = 0.65 + 0.35 * Math.sin(nowMs * star.twinkleSpeed + star.phase);
      ctx.fillStyle = `rgba(${theme.starRgb}, ${star.alpha * twinkle})`;
      ctx.beginPath();
      ctx.arc(sx, sy, star.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 偶发深空流星划过
    if (this.shootingStars.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const m of this.shootingStars) {
        const elapsedSec = (nowMs - m.bornMs) / 1000;
        const progress = (nowMs - m.bornMs) / m.durationMs;
        const headX = m.x + m.vx * elapsedSec;
        const headY = m.y + m.vy * elapsedSec;
        const speedLen = Math.hypot(m.vx, m.vy) || 1;
        const tailX = headX - (m.vx / speedLen) * m.length;
        const tailY = headY - (m.vy / speedLen) * m.length;
        const alpha = Math.sin(progress * Math.PI) * 0.65;

        const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
        grad.addColorStop(0, `${theme.accent}00`);
        grad.addColorStop(0.75, theme.accent);
        grad.addColorStop(1, '#ffffff');
        ctx.strokeStyle = grad;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Matrix 主题专属极细 CRT 扫描线纹理
    if (theme.scanlines) {
      ctx.fillStyle = 'rgba(34, 197, 94, 0.032)';
      for (let y = 0; y < this.height; y += 4) {
        ctx.fillRect(0, y, this.width, 1);
      }
    }

    // 进入世界坐标系（叠加轻微震屏偏移）
    const shakeX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * 2 * this.shakeIntensity : 0;
    const shakeY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * 2 * this.shakeIntensity : 0;
    ctx.translate(this.width / 2 + shakeX, this.height / 2 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    const worldToScreen = (wx: number, wy: number) => ({
      x: (wx - this.camX) * this.camZoom + this.width / 2 + shakeX,
      y: (wy - this.camY) * this.camZoom + this.height / 2 + shakeY,
    });

    // 当前提交上下文（优先保住当前提交的作者名与文件名）
    const currentCommit =
      this.dataset && this.commitIndex >= 0 && this.commitIndex < this.dataset.commits.length
        ? this.dataset.commits[this.commitIndex]
        : null;
    const currentCommitAuthorId = currentCommit?.authorId ?? null;
    const currentCommitFileSet = new Set<string>();
    const currentCommitDirSet = new Set<string>();
    if (currentCommit) {
      for (const file of currentCommit.files) {
        const cleanPath = file.path.replace(/^\/+/, '');
        if (!cleanPath) continue;
        currentCommitFileSet.add(cleanPath);
        const parts = cleanPath.split('/');
        for (let i = 1; i < parts.length; i += 1) {
          currentCommitDirSet.add(parts.slice(0, i).join('/'));
        }
      }
    }

    const labelCandidates: LabelCandidate[] = [];
    const labelObstacles: LabelObstacle[] = [];

    // 收集悬停或选中节点的祖先链路，用于高亮路径
    const activeNodeId = this.hoveredNodeId ?? this.selectedNodeId;
    const highlightedNodeIds = new Set<string>();
    const highlightedLinkKeys = new Set<string>();
    if (activeNodeId !== null) {
      let curr: GraphNode | undefined = this.nodesMap.get(activeNodeId);
      while (curr) {
        highlightedNodeIds.add(curr.id);
        if (curr.parentId !== null) {
          highlightedLinkKeys.add(`${curr.parentId}->${curr.id}`);
          curr = this.nodesMap.get(curr.parentId);
        } else {
          break;
        }
      }
    }

    // 计算热力图归一化上限与当前作者聚光灯高亮集合
    let maxTouchCount = 1;
    const authorSpotlightNodes = new Set<string>();
    const authorSpotlightLinks = new Set<string>();
    const hasAuthorSpotlight = this.highlightedAuthorId !== null;

    for (const [nodeId, meta] of this.nodeHistory.entries()) {
      if (meta.touchCount > maxTouchCount) {
        maxTouchCount = meta.touchCount;
      }
      if (hasAuthorSpotlight && this.highlightedAuthorId && meta.authorTouches[this.highlightedAuthorId]) {
        let curr: GraphNode | undefined = this.nodesMap.get(nodeId);
        while (curr) {
          authorSpotlightNodes.add(curr.id);
          if (curr.parentId !== null) {
            authorSpotlightLinks.add(`${curr.parentId}->${curr.id}`);
            curr = this.nodesMap.get(curr.parentId);
          } else {
            break;
          }
        }
      }
    }

    // 0. 目录星云光域（为包含多个子文件的目录绘制极柔和的星云聚合氛围）
    const dirClusterCounts = new Map<string, number>();
    const dirClusterColor = new Map<string, string>();
    for (const node of this.nodesMap.values()) {
      if (node.kind === 'file' && node.parentId) {
        dirClusterCounts.set(node.parentId, (dirClusterCounts.get(node.parentId) ?? 0) + 1);
        if (!dirClusterColor.has(node.parentId)) {
          dirClusterColor.set(
            node.parentId,
            this.resolveFileDisplayColor(node, maxTouchCount)
          );
        }
      }
    }

    ctx.save();
    for (const [dirId, childFiles] of dirClusterCounts.entries()) {
      if (childFiles < 2) continue;
      const dirNode = this.nodesMap.get(dirId);
      if (!dirNode) continue;
      const dimmed = hasAuthorSpotlight && !authorSpotlightNodes.has(dirId);
      const dx = dirNode.x ?? 0;
      const dy = dirNode.y ?? 0;
      const haloR = Math.min(105, 32 + Math.sqrt(childFiles) * 18);
      const tint = dirClusterColor.get(dirId) ?? theme.accent;
      const grad = ctx.createRadialGradient(dx, dy, 4, dx, dy, haloR);
      grad.addColorStop(0, `${tint}${dimmed ? '07' : '1c'}`);
      grad.addColorStop(0.65, `${tint}${dimmed ? '03' : '0a'}`);
      grad.addColorStop(1, `${tint}00`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(dx, dy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 1. 绘制有机贝塞尔曲线树枝连线（新长出的枝干沿曲线自然伸展，发光随倍速自适应衰减）
    const glowSpeedDecay = Math.pow(Math.max(0.5, this.speed), 0.45);
    const growSpeedScale = Math.pow(Math.max(0.5, this.speed), 0.35);

    for (const [linkKey, link] of this.linksMap.entries()) {
      const src = typeof link.source === 'string' ? this.nodesMap.get(link.source) : link.source;
      const dst = typeof link.target === 'string' ? this.nodesMap.get(link.target) : link.target;
      if (!src || !dst) continue;

      const sx = src.x ?? 0;
      const sy = src.y ?? 0;
      const dx = dst.x ?? 0;
      const dy = dst.y ?? 0;
      const { cx, cy } = this.getCurveControlPoint(sx, sy, dx, dy, linkKey);

      const growth = this.getNodeGrowth(dst, nowMs, growSpeedScale);
      const isPathHighlighted = highlightedLinkKeys.has(linkKey);
      const isAuthorLink = hasAuthorSpotlight && authorSpotlightLinks.has(linkKey);
      const isDimmed = hasAuthorSpotlight && !isAuthorLink && !isPathHighlighted;
      const age = Math.max(0, nowMs - dst.lastTouchedAt);
      const glow = Math.pow(Math.max(0, 1 - (age * glowSpeedDecay) / 2000), 1.5);

      if (isPathHighlighted) {
        ctx.lineWidth = 2.2 / Math.max(0.7, this.camZoom * 0.75);
        ctx.strokeStyle = theme.accentGlow;
      } else if (isAuthorLink) {
        const spotlightAuthor = this.highlightedAuthorId
          ? this.authorsMap.get(this.highlightedAuthorId)
          : undefined;
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = `${spotlightAuthor?.color ?? theme.accent}b8`;
      } else {
        ctx.lineWidth = dst.kind === 'dir' ? 1.25 : 1.05;
        const baseAlpha = dst.kind === 'dir' ? 0.2 + glow * 0.3 : 0.14 + glow * 0.36;
        const sproutBoost = growth.birthGlow * 0.22;
        const alpha = Math.min(0.85, baseAlpha + sproutBoost);
        ctx.strokeStyle = `rgba(${theme.linkRgb}, ${isDimmed ? alpha * 0.2 : alpha})`;
      }

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      if (growth.branchProgress < 0.995) {
        // De Casteljau 子曲线细分：枝条从父节点沿贝塞尔轨迹平滑生长到子节点
        const u = growth.branchProgress;
        const qx = sx + (cx - sx) * u;
        const qy = sy + (cy - sy) * u;
        const tip = this.evalQuadBezier(sx, sy, cx, cy, dx, dy, u);
        ctx.quadraticCurveTo(qx, qy, tip.x, tip.y);
      } else {
        ctx.quadraticCurveTo(cx, cy, dx, dy);
      }
      ctx.stroke();
    }

    // 2. 绘制节点（目录与文件，附带弹性萌芽动画与倍速自适应发光衰减）
    for (const node of this.nodesMap.values()) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const age = Math.max(0, nowMs - node.lastTouchedAt);
      const glow = Math.pow(Math.max(0, 1 - (age * glowSpeedDecay) / 2300), 1.5);
      const growth = this.getNodeGrowth(node, nowMs, growSpeedScale);
      const isHovered = this.hoveredNodeId === node.id;
      const isSelected = this.selectedNodeId === node.id;
      const isInChain = highlightedNodeIds.has(node.id);

      if (node.kind === 'root') {
        // 根节点实时音频律动星环（随 Web Audio 频谱或提交能量呼吸旋转）
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const bars = this.smoothSpectrum.length;
        const baseRingR = 16;
        const rotOffset = nowMs * 0.00035;
        ctx.lineCap = 'round';
        for (let i = 0; i < bars; i += 1) {
          const amp = this.smoothSpectrum[i];
          const angle = rotOffset + (i / bars) * Math.PI * 2;
          const barLen = 3 + amp * 24;
          const r0 = baseRingR;
          const r1 = baseRingR + barLen;
          ctx.strokeStyle = i % 3 === 0 ? theme.milestoneSecondary : theme.accent;
          ctx.globalAlpha = 0.22 + amp * 0.68;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(angle) * r0, y + Math.sin(angle) * r0);
          ctx.lineTo(x + Math.cos(angle) * r1, y + Math.sin(angle) * r1);
          ctx.stroke();
        }
        ctx.restore();

        ctx.fillStyle = isHovered || isSelected ? `${theme.accent}55` : `${theme.accent}24`;
        ctx.beginPath();
        ctx.arc(x, y, isHovered || isSelected ? 17 : 14, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = node.color;
        ctx.beginPath();
        ctx.arc(x, y, node.radius, 0, Math.PI * 2);
        ctx.fill();

        const rootSp = worldToScreen(x, y);
        labelObstacles.push({
          id: node.id,
          x: rootSp.x,
          y: rootSp.y,
          r: Math.max(10, node.radius * this.camZoom + 4),
          kind: 'dir',
        });
        continue;
      }

      if (node.kind === 'dir') {
        const dirRadius = node.radius * growth.scale;
        ctx.save();
        ctx.globalAlpha = growth.alpha;
        ctx.fillStyle = isInChain
          ? `${theme.accent}66`
          : `rgba(${theme.linkRgb}, ${0.22 + glow * 0.3})`;
        ctx.beginPath();
        ctx.arc(x, y, dirRadius + (isHovered || isSelected ? 4 : 2.4), 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isInChain
          ? theme.accent
          : `rgba(${theme.dirStrokeRgb}, ${0.42 + glow * 0.38})`;
        ctx.lineWidth = isHovered || isSelected ? 1.8 : 1;
        ctx.beginPath();
        ctx.arc(x, y, dirRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        const dirSp = worldToScreen(x, y);
        const dirScreenR = Math.max(6, dirRadius * this.camZoom);
        if (
          dirSp.x >= -60 &&
          dirSp.x <= this.width + 60 &&
          dirSp.y >= -60 &&
          dirSp.y <= this.height + 60
        ) {
          labelObstacles.push({
            id: node.id,
            x: dirSp.x,
            y: dirSp.y,
            r: dirScreenR + 3.5,
            kind: 'dir',
          });

          const isCurrentCommitDir = currentCommitDirSet.has(node.id);
          if (!isHovered && (this.camZoom > 0.5 || isInChain || isSelected || isCurrentCommitDir)) {
            const depth = node.id ? node.id.split('/').length : 0;
            const priority = isSelected
              ? 930
              : isInChain
                ? 680
                : isCurrentCommitDir
                  ? 620 - Math.min(20, depth * 4)
                  : 500 + Math.min(75, glow * 65) - Math.min(36, depth * 9);
            const dirCompact =
              node.name.length > 14 ? `${node.name.slice(0, 12)}…` : node.name;
            labelCandidates.push({
              id: `dir:${node.id}`,
              kind: 'dir',
              text: node.name,
              compactText: dirCompact,
              screenX: dirSp.x,
              screenY: dirSp.y,
              anchorRadius: dirScreenR,
              priority,
              alpha: growth.alpha * (isInChain || isSelected ? 0.96 : 0.65 + glow * 0.3),
              color: isInChain || isSelected ? '#ffffff' : `rgb(${theme.dirLabelRgb})`,
              pillBg: isInChain || isSelected || isCurrentCommitDir,
              fullFont:
                isInChain || isSelected
                  ? '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace'
                  : '500 10px ui-monospace, SFMono-Regular, Menlo, monospace',
              fullHeight: 12,
              compactFont: '500 9px ui-monospace, SFMono-Regular, Menlo, monospace',
              compactHeight: 10,
              preferredSlots: ['top', 'bottom', 'right', 'left', 'top-right', 'top-left'],
            });
          }
        }
        continue;
      }

      // 热点文件：按历史改动次数轻微放大并附加缓慢呼吸光晕，并按当前分析视图模式着色
      const touchCount = this.nodeHistory.get(node.id)?.touchCount ?? 1;
      const displayColor = this.resolveFileDisplayColor(node, maxTouchCount);
      const isAuthorHit = hasAuthorSpotlight && authorSpotlightNodes.has(node.id);
      const isDimmed = hasAuthorSpotlight && !isAuthorHit && !isHovered && !isSelected;
      const hotspotBoost = touchCount >= 2 ? Math.min(3.2, Math.log2(touchCount) * 1.25) : 0;
      const breathPhase = ((x * 0.03 + y * 0.03) % (Math.PI * 2)) + nowMs * 0.0024;
      const breath = touchCount >= 2 ? 0.5 + 0.5 * Math.sin(breathPhase) : 0;
      const effectiveRadius = (node.radius + hotspotBoost) * growth.scale;

      // 文件节点：外圈柔和光晕 + 热点呼吸光晕 + 实心亮点 + 新生高光核
      if (!isDimmed && (glow > 0.02 || growth.birthGlow > 0.02 || isHovered || isSelected || isAuthorHit || touchCount >= 2)) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = displayColor;
        const ambientAlpha =
          touchCount >= 2
            ? (this.analysisMode === 'heatmap' ? 0.2 : 0.1) + breath * 0.14
            : isAuthorHit
              ? 0.2
              : 0;
        const glowAlpha = Math.max(ambientAlpha, glow * 0.36 + growth.birthGlow * 0.22);
        ctx.globalAlpha = (isHovered || isSelected ? 0.65 : glowAlpha) * growth.alpha;
        ctx.beginPath();
        ctx.arc(
          x,
          y,
          effectiveRadius + (isHovered || isSelected ? 8.5 : 3.6 + glow * 4.2 + breath * 2.6 + growth.birthGlow * 3.2),
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = displayColor;
      ctx.globalAlpha = (isDimmed ? 0.16 : isHovered || isSelected || isAuthorHit ? 1 : 0.78 + glow * 0.22) * growth.alpha;
      ctx.beginPath();
      ctx.arc(x, y, effectiveRadius + (isHovered || isSelected ? 1.8 : glow * 1.15), 0, Math.PI * 2);
      ctx.fill();

      // 刚被触达或刚萌芽的节点叠加极轻盈的白热内核，在 1x/2x/5x 下都清晰辨识活跃点
      if (!isDimmed && (glow > 0.12 || growth.birthGlow > 0.1)) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = Math.min(0.7, (glow * 0.42 + growth.birthGlow * 0.35) * growth.alpha);
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.2, effectiveRadius * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 悬停或选中外圈高亮环
      if (isHovered || isSelected) {
        ctx.strokeStyle = isSelected ? '#ffffff' : theme.accent;
        ctx.lineWidth = isSelected ? 1.8 : 1.4;
        ctx.beginPath();
        ctx.arc(x, y, effectiveRadius + 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 收集屏幕空间节点障碍与文件名标签候选（绘制在所有节点之上，避免文件名被节点遮挡）
      const fileSp = worldToScreen(x, y);
      const fileScreenR = Math.max(
        4.5,
        (effectiveRadius + (isHovered || isSelected ? 1.8 : glow * 1.15)) * this.camZoom
      );
      if (
        fileSp.x >= -60 &&
        fileSp.x <= this.width + 60 &&
        fileSp.y >= -60 &&
        fileSp.y <= this.height + 60
      ) {
        labelObstacles.push({
          id: node.id,
          x: fileSp.x,
          y: fileSp.y,
          r: fileScreenR + 3,
          kind: 'file',
        });

        const isCurrentCommitFile = currentCommitFileSet.has(node.id);
        const shouldConsiderLabel =
          !isDimmed &&
          !isHovered &&
          (isSelected ||
            (isCurrentCommitFile && this.camZoom > 0.38) ||
            (glow > 0.3 && this.camZoom > 0.58));

        if (shouldConsiderLabel) {
          const priority = isSelected
            ? 960
            : isCurrentCommitFile
              ? 820 + Math.min(35, glow * 35)
              : 360 + Math.min(115, glow * 115);
          const fileCompact =
            node.name.length > 18 ? `${node.name.slice(0, 15)}…` : node.name;
          labelCandidates.push({
            id: `file:${node.id}`,
            kind: 'file',
            text: node.name,
            compactText: fileCompact,
            screenX: fileSp.x,
            screenY: fileSp.y,
            anchorRadius: Math.max(5.5, fileScreenR),
            priority,
            alpha: isSelected
              ? 1
              : isCurrentCommitFile
                ? Math.max(0.88, Math.min(0.98, 0.74 + glow * 0.24))
                : Math.min(0.88, glow * 0.95),
            color: isSelected || isCurrentCommitFile ? '#f8fafc' : '#e2e8f0',
            accentColor: isCurrentCommitFile ? displayColor : undefined,
            pillBg: isSelected || isCurrentCommitFile,
            fullFont:
              isSelected || isCurrentCommitFile
                ? '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace'
                : '500 10px ui-monospace, SFMono-Regular, Menlo, monospace',
            fullHeight: 12,
            compactFont: '500 9px ui-monospace, SFMono-Regular, Menlo, monospace',
            compactHeight: 10,
            preferredSlots: [
              'right',
              'top',
              'left',
              'bottom',
              'top-right',
              'bottom-right',
              'top-left',
              'bottom-left',
            ],
          });
        }
      }
    }

    // 3. 霓虹叠加层：树枝能量流光、大提交冲击波、激光束、扩散光环、火花粒子
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 树枝能量流光（光珠顺着树枝从根流向改动文件）
    for (const flow of this.branchFlows) {
      const elapsed = nowMs - flow.bornMs - flow.delayMs;
      if (elapsed < 0 || elapsed > flow.durationMs) continue;
      const fromNode = this.nodesMap.get(flow.fromNodeId);
      const toNode = this.nodesMap.get(flow.toNodeId);
      if (!fromNode || !toNode) continue;

      const t = elapsed / flow.durationMs;
      const fx = fromNode.x ?? 0;
      const fy = fromNode.y ?? 0;
      const tx = toNode.x ?? 0;
      const ty = toNode.y ?? 0;
      const { cx, cy } = this.getCurveControlPoint(fx, fy, tx, ty, `${flow.fromNodeId}->${flow.toNodeId}`);
      const head = this.evalQuadBezier(fx, fy, cx, cy, tx, ty, t);
      const tail = this.evalQuadBezier(fx, fy, cx, cy, tx, ty, Math.max(0, t - 0.32));
      const headX = head.x;
      const headY = head.y;
      const tailX = tail.x;
      const tailY = tail.y;

      const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
      grad.addColorStop(0, `${flow.color}00`);
      grad.addColorStop(1, '#ffffff');
      ctx.strokeStyle = grad;
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.72;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(headX, headY);
      ctx.stroke();

      ctx.fillStyle = flow.color;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(headX, headY, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // 大提交 & 里程碑扩散冲击波
    for (const wave of this.shockwaves) {
      const elapsed = nowMs - wave.bornMs;
      if (elapsed < 0 || elapsed > wave.durationMs) continue;
      const progress = elapsed / wave.durationMs;
      const eased = 1 - Math.pow(1 - progress, 3);
      const alpha = Math.max(0, 1 - progress);
      const radius = 12 + wave.maxRadius * eased;

      ctx.strokeStyle = wave.color;
      ctx.globalAlpha = alpha * 0.55;
      ctx.lineWidth = wave.lineWidth * (1 - progress * 0.5);
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 激光束：实时锚定开发者当前位置，细锐双层光束（柔光外晕 + 利落细芯 + 落点火花）
    ctx.lineCap = 'round';
    for (const beam of this.beams) {
      const progress = Math.min(1, Math.max(0, (nowMs - beam.bornMs) / beam.durationMs));
      const fade = Math.pow(1 - progress, 1.35);
      const author = this.authorsMap.get(beam.authorId);
      const fx = author?.x ?? beam.fromX;
      const fy = author?.y ?? beam.fromY;
      const targetNode = this.nodesMap.get(beam.toNodeId);
      const tx = targetNode?.x ?? beam.fallbackToX;
      const ty = targetNode?.y ?? beam.fallbackToY;
      const taper = 1 - progress * 0.45;

      // 外层极轻光晕
      ctx.strokeStyle = beam.color;
      ctx.globalAlpha = fade * 0.24;
      ctx.lineWidth = 1.65 * taper;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      // 内层纤细激光束
      const grad = ctx.createLinearGradient(fx, fy, tx, ty);
      grad.addColorStop(0, `${beam.color}18`);
      grad.addColorStop(0.55, beam.color);
      grad.addColorStop(1, '#ffffff');
      ctx.strokeStyle = grad;
      ctx.globalAlpha = fade * 0.78;
      ctx.lineWidth = 0.85 * taper;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      // 落点瞬时亮斑
      if (progress < 0.65) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = fade * 0.65;
        ctx.beginPath();
        ctx.arc(tx, ty, 1.6 * taper, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const pulse of this.pulses) {
      const progress = (nowMs - pulse.bornMs) / pulse.durationMs;
      const alpha = Math.pow(Math.max(0, 1 - progress), 1.25);
      const targetNode = this.nodesMap.get(pulse.nodeId);
      const px = targetNode?.x ?? pulse.fallbackX;
      const py = targetNode?.y ?? pulse.fallbackY;

      ctx.strokeStyle = pulse.color;
      ctx.globalAlpha = alpha * 0.52;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.arc(px, py, 3.5 + pulse.maxRadius * (1 - Math.pow(1 - progress, 2)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 细腻火星微粒（带极短速度尾迹，不糊成大圆斑）
    for (const spark of this.sparks) {
      const progress = (nowMs - spark.bornMs) / spark.lifeMs;
      const alpha = Math.pow(Math.max(0, 1 - progress), 1.3);
      const r = spark.size * (1 - progress * 0.45);

      ctx.strokeStyle = spark.color;
      ctx.globalAlpha = alpha * 0.65;
      ctx.lineWidth = Math.max(0.6, r * 0.9);
      ctx.beginPath();
      ctx.moveTo(spark.x - spark.vx * 1.9, spark.y - spark.vy * 1.9);
      ctx.lineTo(spark.x, spark.y);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = alpha * 0.72;
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, Math.max(0.55, r * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 4. 开发者彗星拖尾、光点与名称标签
    for (const agent of this.authorsMap.values()) {
      const idleMs = nowMs - agent.lastActiveMs;
      const visibility = Math.max(0.18, 1 - idleMs / 7500);

      // 纤细彗星流光尾迹（控制宽度与叠加透明度，清晰不糊）
      if (agent.trail.length >= 2) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let i = 1; i < agent.trail.length; i += 1) {
          const p0 = agent.trail[i - 1];
          const p1 = agent.trail[i];
          const ratio = i / agent.trail.length;
          const ease = ratio * ratio;

          ctx.strokeStyle = agent.color;
          ctx.globalAlpha = ease * visibility * 0.38;
          ctx.lineWidth = 0.45 + ratio * 1.85;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          if (ratio > 0.45) {
            ctx.strokeStyle = '#ffffff';
            ctx.globalAlpha = ease * visibility * 0.24;
            ctx.lineWidth = 0.65;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = visibility;

      // 柔和光晕
      const aura = ctx.createRadialGradient(agent.x, agent.y, 2, agent.x, agent.y, 20);
      aura.addColorStop(0, agent.color);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(agent.x, agent.y, 20, 0, Math.PI * 2);
      ctx.fill();

      // 中心内核
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(agent.x, agent.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = agent.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(agent.x, agent.y, 7, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();

      const agentSp = worldToScreen(agent.x, agent.y);
      const agentScreenR = Math.max(8, 7.5 * this.camZoom);
      if (
        agentSp.x >= -80 &&
        agentSp.x <= this.width + 80 &&
        agentSp.y >= -80 &&
        agentSp.y <= this.height + 80
      ) {
        labelObstacles.push({
          id: `author:${agent.id}`,
          x: agentSp.x,
          y: agentSp.y,
          r: agentScreenR + 4,
          kind: 'author',
        });

        if (this.hoveredAuthorId !== agent.id) {
          const isCurrentAuthor = currentCommitAuthorId === agent.id;
          const isHighlighted = this.highlightedAuthorId === agent.id;
          const priority = isCurrentAuthor
            ? 1000
            : isHighlighted
              ? 900
              : 700 + Math.min(90, visibility * 90);
          const compactAuthor =
            agent.name.length > 15 ? `${agent.name.slice(0, 13)}…` : agent.name;
          labelCandidates.push({
            id: `author:${agent.id}`,
            kind: 'author',
            text: agent.name,
            compactText: compactAuthor,
            screenX: agentSp.x,
            screenY: agentSp.y,
            anchorRadius: agentScreenR,
            priority,
            alpha: isCurrentAuthor || isHighlighted ? 0.98 : Math.max(0.45, visibility),
            color: '#f8fafc',
            accentColor: agent.color,
            pillBg: true,
            mustShow: isCurrentAuthor || isHighlighted,
            fullFont: isCurrentAuthor
              ? '600 11.5px system-ui, -apple-system, sans-serif'
              : '600 11px system-ui, -apple-system, sans-serif',
            fullHeight: 13,
            compactFont: '600 9.5px system-ui, -apple-system, sans-serif',
            compactHeight: 11,
            preferredSlots: [
              'top',
              'bottom',
              'right',
              'left',
              'top-right',
              'top-left',
              'bottom-right',
              'bottom-left',
            ],
          });
        }
      }
    }

    ctx.restore();

    // 4.5 屏幕空间统一绘制防重叠避让标签（作者名 > 选中/当前提交文件 > 次要作者/目录/文件，永不被节点遮挡）
    this.renderResolvedLabels(labelCandidates, labelObstacles);

    // 5. 屏幕空间绘制悬停节点或悬停作者的完整信息 Tooltip（不随缩放模糊）
    if (this.hoveredNodeId !== null) {
      const hovered = this.nodesMap.get(this.hoveredNodeId);
      if (hovered) {
        this.renderHoverTooltip(hovered);
      }
    } else if (this.hoveredAuthorId !== null) {
      const hoveredAuthor = this.authorsMap.get(this.hoveredAuthorId);
      if (hoveredAuthor) {
        this.renderAuthorHoverTooltip(hoveredAuthor);
      }
    }

    // 6. 录制模式下在 Canvas 内嵌纪录片标题、日期与实时字幕，确保导出的 .webm 自带完整观感
    if (this.recordingOverlayEnabled && this.dataset) {
      this.renderRecordingOverlay();
    }

    // 7. 电影感开场片头字幕（2.4 秒，自动录进 .webm，不阻塞背后演化树生长）
    if (this.dataset && this.introBornMs > 0) {
      const introElapsed = nowMs - this.introBornMs;
      if (introElapsed >= 0 && introElapsed < this.introDurationMs) {
        this.renderIntroTitleCard(introElapsed);
      }
    }

    // 8. 电影感片尾致谢与 Top 3 贡献者榜单（播完自然浮现，自动录进 .webm 结尾）
    if (
      this.dataset &&
      !this.isPlaying &&
      !this.outroDismissed &&
      this.outroBornMs > 0 &&
      this.commitIndex >= this.dataset.commits.length - 1
    ) {
      const outroElapsed = nowMs - this.outroBornMs;
      if (outroElapsed >= 180) {
        this.renderOutroCreditsCard(outroElapsed - 180);
      }
    }
  }

  private renderOutroCreditsCard(elapsedMs: number) {
    if (!this.dataset) return;
    const t = Math.min(1, elapsedMs / 750);
    const eased = 1 - Math.pow(1 - t, 3);
    if (eased <= 0.01) return;

    const ctx = this.ctx;
    const theme = this.theme;

    let fileCount = 0;
    for (const node of this.nodesMap.values()) {
      if (node.kind === 'file') fileCount += 1;
    }

    const totalCommits = this.dataset.commits.length;
    const topAuthors = Array.from(this.authorCommitCounts.entries())
      .map(([id, count]) => {
        const agent = this.authorsMap.get(id);
        const meta = this.dataset?.authors[id];
        return {
          id,
          name: agent?.name ?? meta?.name ?? id,
          color: agent?.color ?? meta?.color ?? theme.accent,
          count,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    const maxAuthorCommits = topAuthors[0]?.count ?? 1;
    const cardW = Math.min(430, this.width - 40);
    const cardH = 196 + topAuthors.length * 30;
    const cx = this.width / 2;
    const cy = Math.max(cardH / 2 + 24, this.height * 0.44);
    const bx = cx - cardW / 2;
    const by = cy - cardH / 2 + (1 - eased) * 16;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.globalAlpha = eased;

    // 卡片背景（毛玻璃质感深色层）
    ctx.beginPath();
    ctx.roundRect(bx, by, cardW, cardH, 18);
    ctx.fillStyle = 'rgba(7, 11, 22, 0.86)';
    ctx.fill();
    ctx.strokeStyle = `${theme.accent}66`;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 顶部霓虹高光条
    const topGrad = ctx.createLinearGradient(bx + 24, by, bx + cardW - 24, by);
    topGrad.addColorStop(0, `${theme.accent}00`);
    topGrad.addColorStop(0.5, theme.accent);
    topGrad.addColorStop(1, `${theme.accent}00`);
    ctx.strokeStyle = topGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx + 24, by + 1);
    ctx.lineTo(bx + cardW - 24, by + 1);
    ctx.stroke();

    // 眉标与主标题
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = theme.accent;
    ctx.fillText('DOCUMENTARY COMPLETE', cx, by + 26);

    ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(this.dataset.repo.fullName, cx, by + 52, cardW - 40);

    // 三项核心指标
    const stats = [
      { label: 'COMMITS', value: String(totalCommits) },
      { label: 'FILES', value: String(fileCount) },
      { label: 'AUTHORS', value: String(this.authorsMap.size) },
    ];
    const colW = (cardW - 48) / 3;
    const statY = by + 92;
    stats.forEach((item, idx) => {
      const sx = bx + 24 + colW * idx + colW / 2;
      ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(item.value, sx, statY);

      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.fillText(item.label, sx, statY + 18);
    });

    // 分割线
    const divY = by + 128;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 24, divY);
    ctx.lineTo(bx + cardW - 24, divY);
    ctx.stroke();

    // Top Contributors 标题
    ctx.textAlign = 'left';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.fillText('TOP CONTRIBUTORS', bx + 24, divY + 18);

    // Top 3 贡献者条目与比例能量条
    const barMaxW = cardW - 48;
    topAuthors.forEach((author, idx) => {
      const rowY = divY + 42 + idx * 30;
      const ratio = Math.max(0.08, author.count / maxAuthorCommits);

      // 颜色圆点
      ctx.fillStyle = author.color;
      ctx.beginPath();
      ctx.arc(bx + 30, rowY, 4, 0, Math.PI * 2);
      ctx.fill();

      // 名称与提交数
      ctx.textAlign = 'left';
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(`${idx + 1}. ${author.name}`, bx + 42, rowY, cardW - 140);

      ctx.textAlign = 'right';
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
      ctx.fillText(`${author.count} commits`, bx + cardW - 24, rowY);

      // 底部能量进度条
      const barY = rowY + 10;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.beginPath();
      ctx.roundRect(bx + 24, barY, barMaxW, 3.5, 2);
      ctx.fill();

      ctx.fillStyle = author.color;
      ctx.beginPath();
      ctx.roundRect(bx + 24, barY, barMaxW * ratio * eased, 3.5, 2);
      ctx.fill();
    });

    // 底部提示（录制时仅保留品牌标识，非录制时提示操作）
    ctx.textAlign = 'center';
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    const footerText = this.recordingOverlayEnabled
      ? 'DIRECTED BY GOURCE WEB'
      : 'SPACE to replay  ·  Click canvas to explore';
    ctx.fillText(footerText, cx, by + cardH - 18);

    ctx.restore();
  }

  private renderIntroTitleCard(elapsedMs: number) {
    if (!this.dataset) return;
    const progress = elapsedMs / this.introDurationMs;

    // 0~0.18 淡入，0.18~0.72 停留，0.72~1 淡出
    let alpha = 1;
    if (progress < 0.18) {
      alpha = progress / 0.18;
    } else if (progress > 0.72) {
      alpha = Math.max(0, (1 - progress) / 0.28);
    }
    const easedAlpha = alpha * alpha * (3 - 2 * alpha);
    if (easedAlpha <= 0.01) return;

    const ctx = this.ctx;
    const theme = this.theme;
    const cx = this.width / 2;
    const cy = this.height * 0.44;
    const slideY = (1 - easedAlpha) * 14;

    const commits = this.dataset.commits;
    const firstDate = commits[0]?.date.slice(0, 7).replace('-', '.') ?? '';
    const lastDate = commits[commits.length - 1]?.date.slice(0, 7).replace('-', '.') ?? '';
    const spanText = firstDate && lastDate
      ? firstDate === lastDate
        ? firstDate
        : `${firstDate} — ${lastDate}`
      : '';
    const stars = this.dataset.repo.stars;
    const starText = stars && stars > 0
      ? `★ ${stars >= 1000 ? `${(stars / 1000).toFixed(1)}k` : stars}`
      : '';
    const metaParts = [spanText, `${commits.length} Commits`, starText].filter(Boolean);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.globalAlpha = easedAlpha;

    // 柔和暗角渐变衬底
    const vignette = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(this.width, this.height) * 0.55);
    vignette.addColorStop(0, 'rgba(5, 8, 17, 0.62)');
    vignette.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, this.width, this.height);

    // 顶部眉标
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = theme.accent;
    ctx.fillText('OPEN SOURCE DOCUMENTARY', cx, cy - 42 + slideY);

    // 主标题：owner / repo
    const titleSize = Math.max(24, Math.min(44, this.width * 0.04));
    ctx.font = `700 ${titleSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#f8fafc';
    ctx.shadowColor = theme.accent;
    ctx.shadowBlur = 18;
    ctx.fillText(this.dataset.repo.fullName, cx, cy + slideY, this.width - 80);
    ctx.shadowBlur = 0;

    // 霓虹扫描分割线
    const lineHalfW = Math.min(160, this.width * 0.2) * Math.min(1, progress * 3.2);
    const lineGrad = ctx.createLinearGradient(cx - lineHalfW, cy + 32, cx + lineHalfW, cy + 32);
    lineGrad.addColorStop(0, `${theme.accent}00`);
    lineGrad.addColorStop(0.5, theme.accent);
    lineGrad.addColorStop(1, `${theme.accent}00`);
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - lineHalfW, cy + 32 + slideY);
    ctx.lineTo(cx + lineHalfW, cy + 32 + slideY);
    ctx.stroke();

    // 副标题指标
    if (metaParts.length > 0) {
      ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
      ctx.fillText(metaParts.join('  ·  '), cx, cy + 54 + slideY);
    }

    ctx.restore();
  }

  private renderRecordingOverlay() {
    if (!this.dataset) return;
    const ctx = this.ctx;
    const currentCommit =
      this.commitIndex >= 0 ? (this.dataset.commits[this.commitIndex] ?? null) : null;
    const currentAuthor = currentCommit ? this.dataset.authors[currentCommit.authorId] : null;
    const displayDate = currentCommit ? currentCommit.date.slice(0, 10) : '----/--/--';

    let fileCount = 0;
    for (const node of this.nodesMap.values()) {
      if (node.kind === 'file') fileCount += 1;
    }

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 左上角：仓库名 + 日期 + 统计
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.fillText(this.dataset.repo.fullName, 24, 22);

    ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = this.theme.accent;
    ctx.fillText(displayDate, 24, 44);

    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.fillText(
      `Commits ${Math.max(0, this.commitIndex + 1)}/${this.dataset.commits.length}  ·  Files ${fileCount}  ·  Authors ${this.authorsMap.size}`,
      24,
      68
    );

    // 顶部居中：里程碑高光字幕（按发布/暴增类型区分配色）
    if (this.activeMilestone) {
      const isBurstMilestone = this.activeMilestone.kind === 'burst';
      const prefix = isBurstMilestone
        ? 'SURGE'
        : this.activeMilestone.kind === 'release'
          ? 'RELEASE'
          : 'MILESTONE';
      const text = this.activeMilestone.description
        ? `[${prefix}] ${this.activeMilestone.title} — ${this.activeMilestone.description}`
        : `[${prefix}] ${this.activeMilestone.title}`;
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      const tw = Math.min(this.width - 80, ctx.measureText(text).width + 36);
      const bx = (this.width - tw) / 2;
      const by = 24;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 32, 16);
      ctx.fillStyle = isBurstMilestone ? 'rgba(244, 63, 94, 0.2)' : 'rgba(245, 158, 11, 0.2)';
      ctx.fill();
      ctx.strokeStyle = isBurstMilestone ? 'rgba(251, 113, 133, 0.52)' : 'rgba(251, 191, 36, 0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isBurstMilestone ? '#fecdd3' : '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, this.width / 2, by + 16, tw - 24);
    }

    // 底部居中：当前 Commit 字幕
    if (currentCommit) {
      const authorLabel = currentAuthor?.name ?? currentCommit.authorId;
      const subtitle = `${authorLabel}: ${currentCommit.message}`;
      ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
      ctx.fillText(subtitle, this.width / 2, this.height - 26, this.width - 80);
    }

    // 右下角：极简品牌水印
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.fillText('GOURCE WEB', this.width - 24, this.height - 20);

    ctx.restore();
  }

  private computeLabelSlotBox(
    cx: number,
    cy: number,
    offset: number,
    width: number,
    height: number,
    slot: LabelSlot
  ): LabelBox {
    const diag = offset * 0.78;
    switch (slot) {
      case 'top':
        return { x0: cx - width / 2, y0: cy - offset - height, x1: cx + width / 2, y1: cy - offset };
      case 'bottom':
        return { x0: cx - width / 2, y0: cy + offset, x1: cx + width / 2, y1: cy + offset + height };
      case 'right':
        return { x0: cx + offset, y0: cy - height / 2, x1: cx + offset + width, y1: cy + height / 2 };
      case 'left':
        return { x0: cx - offset - width, y0: cy - height / 2, x1: cx - offset, y1: cy + height / 2 };
      case 'top-right':
        return { x0: cx + diag, y0: cy - diag - height, x1: cx + diag + width, y1: cy - diag };
      case 'top-left':
        return { x0: cx - diag - width, y0: cy - diag - height, x1: cx - diag, y1: cy - diag };
      case 'bottom-right':
        return { x0: cx + diag, y0: cy + diag, x1: cx + diag + width, y1: cy + diag + height };
      case 'bottom-left':
        return { x0: cx - diag - width, y0: cy + diag, x1: cx - diag, y1: cy + diag + height };
    }
  }

  private boxesOverlap(a: LabelBox, b: LabelBox, marginX: number, marginY: number): boolean {
    return !(
      a.x1 + marginX <= b.x0 ||
      b.x1 + marginX <= a.x0 ||
      a.y1 + marginY <= b.y0 ||
      b.y1 + marginY <= a.y0
    );
  }

  private boxIntersectsObstacle(box: LabelBox, obs: LabelObstacle): boolean {
    const nearestX = Math.max(box.x0, Math.min(obs.x, box.x1));
    const nearestY = Math.max(box.y0, Math.min(obs.y, box.y1));
    const dx = obs.x - nearestX;
    const dy = obs.y - nearestY;
    return dx * dx + dy * dy < obs.r * obs.r;
  }

  private renderResolvedLabels(
    candidates: LabelCandidate[],
    obstacles: LabelObstacle[]
  ) {
    if (candidates.length === 0) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const minX = 12;
    const maxX = this.width - 12;
    const minY = this.recordingOverlayEnabled ? 64 : 56;
    const maxY = this.recordingOverlayEnabled ? this.height - 58 : this.height - 96;

    // 按优先级降序：当前提交作者 > 选中节点 > 聚光灯作者 > 当前提交文件 > 其余作者 > 目录 > 次要文件
    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const placedBoxes: LabelBox[] = [];

    const checkPlacement = (
      box: LabelBox,
      obstacleMode: 'all' | 'major' | 'none'
    ): boolean => {
      if (box.x0 < minX || box.x1 > maxX || box.y0 < minY || box.y1 > maxY) {
        return false;
      }
      for (const existing of placedBoxes) {
        if (this.boxesOverlap(box, existing, 5, 4)) {
          return false;
        }
      }
      if (obstacleMode === 'none') return true;
      for (const obs of obstacles) {
        if (obstacleMode === 'major' && obs.kind === 'file') continue;
        if (this.boxIntersectsObstacle(box, obs)) {
          return false;
        }
      }
      return true;
    };

    const trySlots = (
      cand: LabelCandidate,
      text: string,
      font: string,
      textHeight: number,
      obstacleMode: 'all' | 'major' | 'none',
      extraOffset = 0
    ): { box: LabelBox; font: string; text: string; hasDot: boolean } | null => {
      ctx.font = font;
      const textWidth = ctx.measureText(text).width;
      const hasDot = cand.kind === 'author' && Boolean(cand.accentColor);
      const padX = cand.pillBg ? 6 : 2;
      const padY = cand.pillBg ? 3 : 1;
      const dotExtra = hasDot ? 9 : 0;
      const w = textWidth + padX * 2 + dotExtra;
      const h = textHeight + padY * 2;
      const gap = cand.kind === 'author' ? 10 : 8;
      const offset = cand.anchorRadius + gap + extraOffset;

      for (const slot of cand.preferredSlots) {
        const box = this.computeLabelSlotBox(cand.screenX, cand.screenY, offset, w, h, slot);
        if (checkPlacement(box, obstacleMode)) {
          return { box, font, text, hasDot };
        }
      }
      return null;
    };

    for (const cand of candidates) {
      if (
        cand.screenX < -32 ||
        cand.screenX > this.width + 32 ||
        cand.screenY < -32 ||
        cand.screenY > this.height + 32
      ) {
        continue;
      }

      // 阶段 1：完整字号 + 严格避开所有已放置标签与所有节点圆心
      let chosen = trySlots(cand, cand.text, cand.fullFont, cand.fullHeight, 'all');

      // 阶段 2：当前提交作者 / 当前提交文件 / 选中节点在极密簇中可仅避开作者球与目录圆心（但严禁与任何标签重叠）
      if (!chosen && cand.priority >= 800) {
        chosen = trySlots(cand, cand.text, cand.fullFont, cand.fullHeight, 'major');
      }

      // 阶段 3：标签密集区自动缩小为紧凑字号再尝试空槽；只在仍冲突时隐藏次要标签
      if (!chosen) {
        const compactMode = cand.priority >= 700 ? 'major' : 'all';
        chosen = trySlots(cand, cand.compactText, cand.compactFont, cand.compactHeight, compactMode);
      }

      // 阶段 4：当前提交主作者（mustShow）即使在边缘也保底显示，且始终避开已放置标签与自身圆心
      if (!chosen && cand.mustShow) {
        chosen =
          trySlots(cand, cand.text, cand.fullFont, cand.fullHeight, 'none', 0) ??
          trySlots(cand, cand.text, cand.fullFont, cand.fullHeight, 'none', 12);
        if (!chosen && cand.priority >= 1000) {
          ctx.font = cand.fullFont;
          const hasDot = cand.kind === 'author' && Boolean(cand.accentColor);
          const padX = cand.pillBg ? 6 : 2;
          const padY = cand.pillBg ? 3 : 1;
          const w = ctx.measureText(cand.text).width + padX * 2 + (hasDot ? 9 : 0);
          const h = cand.fullHeight + padY * 2;
          const offset = cand.anchorRadius + 10;
          const raw = this.computeLabelSlotBox(cand.screenX, cand.screenY, offset, w, h, 'top');
          const clampedX0 = Math.max(minX, Math.min(maxX - w, raw.x0));
          let clampedY0 = raw.y0;
          if (clampedY0 < minY) {
            clampedY0 = Math.min(maxY - h, cand.screenY + offset);
          } else if (clampedY0 + h > maxY) {
            clampedY0 = Math.max(minY, cand.screenY - offset - h);
          }
          chosen = {
            box: { x0: clampedX0, y0: clampedY0, x1: clampedX0 + w, y1: clampedY0 + h },
            font: cand.fullFont,
            text: cand.text,
            hasDot,
          };
        }
      }

      if (!chosen) continue;

      placedBoxes.push(chosen.box);
      const { box, font, text, hasDot } = chosen;
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      const midY = (box.y0 + box.y1) / 2;

      ctx.save();
      ctx.globalAlpha = cand.alpha;

      if (cand.pillBg) {
        ctx.beginPath();
        ctx.roundRect(box.x0, box.y0, bw, bh, 5);
        ctx.fillStyle =
          cand.kind === 'author' ? 'rgba(8, 13, 28, 0.84)' : 'rgba(8, 13, 28, 0.74)';
        ctx.fill();
        ctx.strokeStyle =
          cand.mustShow && cand.accentColor
            ? `${cand.accentColor}a8`
            : cand.accentColor
              ? `${cand.accentColor}58`
              : 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = cand.mustShow ? 1.1 : 0.8;
        ctx.stroke();
      }

      const padX = cand.pillBg ? 6 : 2;
      let textX = box.x0 + padX;
      if (hasDot && cand.accentColor) {
        ctx.fillStyle = cand.accentColor;
        ctx.beginPath();
        ctx.arc(textX + 2.8, midY, 2.6, 0, Math.PI * 2);
        ctx.fill();
        textX += 9;
      }

      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      if (!cand.pillBg) {
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(4, 8, 20, 0.85)';
        ctx.lineJoin = 'round';
        ctx.strokeText(text, textX, midY + 0.5);
      }
      ctx.fillStyle = cand.color;
      ctx.fillText(text, textX, midY + 0.5);

      ctx.restore();
    }

    ctx.restore();
  }

  private resolveNodeHoverAuthor(node: GraphNode): {
    authorName: string;
    authorColor: string;
    lastDate?: string;
    touchCount?: number;
  } | null {
    const direct = this.nodeHistory.get(node.id);
    if (direct) {
      const aid = direct.lastAuthorId ?? direct.primaryAuthorId;
      const agent = this.authorsMap.get(aid);
      const meta = this.dataset?.authors[aid];
      return {
        authorName: direct.lastAuthorName,
        authorColor: agent?.color ?? meta?.color ?? this.theme.accent,
        lastDate: direct.lastCommitDate.slice(0, 10),
        touchCount: direct.touchCount,
      };
    }

    // 目录与根节点：查找其子树内最近一次修改的文件作者
    const prefix = node.kind === 'root' ? '' : `${node.id}/`;
    let latestMeta: NodeHistoryMeta | null = null;
    let totalTouches = 0;
    for (const [pathId, meta] of this.nodeHistory.entries()) {
      if (prefix && !pathId.startsWith(prefix)) continue;
      totalTouches += meta.touchCount;
      if (!latestMeta || meta.lastCommitDate >= latestMeta.lastCommitDate) {
        latestMeta = meta;
      }
    }

    if (latestMeta) {
      const aid = latestMeta.lastAuthorId ?? latestMeta.primaryAuthorId;
      const agent = this.authorsMap.get(aid);
      const authorMeta = this.dataset?.authors[aid];
      return {
        authorName: latestMeta.lastAuthorName,
        authorColor: agent?.color ?? authorMeta?.color ?? this.theme.accent,
        lastDate: latestMeta.lastCommitDate.slice(0, 10),
        touchCount: totalTouches,
      };
    }

    if (this.dataset && this.commitIndex >= 0 && this.commitIndex < this.dataset.commits.length) {
      const c = this.dataset.commits[this.commitIndex];
      const author = this.authorsMap.get(c.authorId);
      const authorMeta = this.dataset.authors[c.authorId];
      return {
        authorName: author?.name ?? authorMeta?.name ?? c.authorId,
        authorColor: author?.color ?? authorMeta?.color ?? this.theme.accent,
        lastDate: c.date.slice(0, 10),
      };
    }
    return null;
  }

  private renderHoverTooltip(node: GraphNode) {
    const ctx = this.ctx;
    const screenX = ((node.x ?? 0) - this.camX) * this.camZoom + this.width / 2;
    const screenY = ((node.y ?? 0) - this.camY) * this.camZoom + this.height / 2;

    const fullPath = node.kind === 'root' ? `${node.name}/` : node.id;
    const badge = node.kind === 'root' ? 'ROOT' : node.kind === 'dir' ? 'DIR' : node.ext ? `.${node.ext}` : 'FILE';
    const authorInfo = this.resolveNodeHoverAuthor(node);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const badgeTextWidth = ctx.measureText(badge).width;
    const badgeWidth = badgeTextWidth + 10;

    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const pathWidth = ctx.measureText(fullPath).width;
    const row1Width = badgeWidth + 8 + pathWidth;

    let row2Width = 0;
    let authorLine = '';
    let metaLine = '';
    if (authorInfo) {
      authorLine = authorInfo.authorName;
      const metaParts: string[] = [];
      if (authorInfo.lastDate) metaParts.push(authorInfo.lastDate);
      if (authorInfo.touchCount && authorInfo.touchCount > 0) {
        metaParts.push(`${authorInfo.touchCount} ${authorInfo.touchCount === 1 ? 'edit' : 'edits'}`);
      }
      metaLine = metaParts.length > 0 ? ` · ${metaParts.join(' · ')}` : '';
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      const authorNameW = ctx.measureText(authorLine).width;
      ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const metaW = metaLine ? ctx.measureText(metaLine).width : 0;
      row2Width = 12 + authorNameW + metaW;
    }

    const padX = 11;
    const padY = 8;
    const boxWidth = Math.min(this.width - 24, padX * 2 + Math.max(row1Width, row2Width));
    const boxHeight = authorInfo ? 48 : 30;
    const offsetY = Math.max(10, node.radius * this.camZoom) + 16;

    let bx = screenX - boxWidth / 2;
    let by = screenY - offsetY - boxHeight;

    // 防止超出画布左右、顶部与底部时间轴区域
    bx = Math.max(12, Math.min(this.width - boxWidth - 12, bx));
    if (by < 56) {
      by = Math.min(this.height - 96 - boxHeight, screenY + offsetY);
    }

    // 圆角背景胶囊
    const r = 9;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxWidth, boxHeight, r);
    ctx.fillStyle = 'rgba(8, 13, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle = node.kind === 'file' ? `${node.color}aa` : 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 第一行：类型徽标 + 完整路径/文件名
    const row1CenterY = authorInfo ? by + padY + 9 : by + boxHeight / 2;
    const badgeX = bx + padX;
    const badgeY = row1CenterY - 9;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeWidth, 18, 4);
    ctx.fillStyle = node.kind === 'file' ? `${node.color}26` : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = node.kind === 'file' ? node.color : '#38bdf8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, badgeX + badgeWidth / 2, row1CenterY + 0.5);

    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      fullPath,
      badgeX + badgeWidth + 8,
      row1CenterY + 0.5,
      boxWidth - padX * 2 - badgeWidth - 8
    );

    // 第二行：完整作者名 + 最近修改日期与次数
    if (authorInfo) {
      const row2CenterY = by + padY + 26;
      ctx.fillStyle = authorInfo.authorColor;
      ctx.beginPath();
      ctx.arc(badgeX + 4, row2CenterY, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const authorX = badgeX + 12;
      ctx.fillText(authorLine, authorX, row2CenterY + 0.5);

      if (metaLine) {
        const authorW = ctx.measureText(authorLine).width;
        ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          metaLine,
          authorX + authorW,
          row2CenterY + 0.5,
          Math.max(0, bx + boxWidth - padX - (authorX + authorW))
        );
      }
    }

    ctx.restore();
  }

  private renderAuthorHoverTooltip(agent: AuthorAgent) {
    const ctx = this.ctx;
    const screenX = (agent.x - this.camX) * this.camZoom + this.width / 2;
    const screenY = (agent.y - this.camY) * this.camZoom + this.height / 2;
    const commitCount = this.authorCommitCounts.get(agent.id) ?? 0;

    let latestFilePath: string | null = null;
    let latestDate = '';
    for (const [pathId, meta] of this.nodeHistory.entries()) {
      const aid = meta.lastAuthorId ?? meta.primaryAuthorId;
      if (aid === agent.id && meta.lastCommitDate >= latestDate) {
        latestDate = meta.lastCommitDate;
        latestFilePath = pathId;
      }
    }

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const badge = 'AUTHOR';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const badgeWidth = ctx.measureText(badge).width + 10;

    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    const nameWidth = ctx.measureText(agent.name).width;

    const countText = ` · ${commitCount} ${commitCount === 1 ? 'commit' : 'commits'}`;
    ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const countWidth = ctx.measureText(countText).width;
    const row1Width = badgeWidth + 8 + nameWidth + countWidth;

    const fileLine = latestFilePath ? `Latest: ${latestFilePath}` : '';
    const row2Width = fileLine ? ctx.measureText(fileLine).width : 0;

    const padX = 11;
    const padY = 8;
    const boxWidth = Math.min(this.width - 24, padX * 2 + Math.max(row1Width, row2Width));
    const boxHeight = fileLine ? 46 : 30;
    const offsetY = Math.max(10, 8 * this.camZoom) + 16;

    let bx = screenX - boxWidth / 2;
    let by = screenY - offsetY - boxHeight;
    bx = Math.max(12, Math.min(this.width - boxWidth - 12, bx));
    if (by < 56) {
      by = Math.min(this.height - 96 - boxHeight, screenY + offsetY);
    }

    ctx.beginPath();
    ctx.roundRect(bx, by, boxWidth, boxHeight, 9);
    ctx.fillStyle = 'rgba(8, 13, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle = `${agent.color}b8`;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const row1CenterY = fileLine ? by + padY + 9 : by + boxHeight / 2;
    const badgeX = bx + padX;
    ctx.beginPath();
    ctx.roundRect(badgeX, row1CenterY - 9, badgeWidth, 18, 4);
    ctx.fillStyle = `${agent.color}28`;
    ctx.fill();

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = agent.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, badgeX + badgeWidth / 2, row1CenterY + 0.5);

    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText(agent.name, badgeX + badgeWidth + 8, row1CenterY + 0.5);

    ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(countText, badgeX + badgeWidth + 8 + nameWidth, row1CenterY + 0.5);

    if (fileLine) {
      const row2CenterY = by + padY + 25;
      ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(fileLine, badgeX, row2CenterY + 0.5, boxWidth - padX * 2);
    }

    ctx.restore();
  }

  private buildSelectedNodeInfo(): SelectedNodeInfo | null {
    if (this.selectedNodeId === null) return null;
    const node = this.nodesMap.get(this.selectedNodeId);
    if (!node) return null;

    const history = this.nodeHistory.get(node.id);
    let childCount: number | undefined;
    if (node.kind === 'dir' || node.kind === 'root') {
      let count = 0;
      for (const n of this.nodesMap.values()) {
        if (n.parentId === node.id) count += 1;
      }
      childCount = count;
    }

    return {
      id: node.id,
      name: node.name,
      kind: node.kind,
      ext: node.ext,
      color: node.color,
      touchCount: history?.touchCount ?? 0,
      lastCommitSha: history?.lastCommitSha,
      lastCommitDate: history?.lastCommitDate,
      lastCommitMessage: history?.lastCommitMessage,
      lastAuthorName: history?.lastAuthorName,
      childCount,
    };
  }

  private emitSnapshot(force: boolean) {
    if (!this.onSnapshot) return;
    const now = performance.now();
    if (!force && now - this.lastSnapshotEmitMs < 80) return;
    this.lastSnapshotEmitMs = now;

    let fileCount = 0;
    let dirCount = 0;
    const extCounts = new Map<string, { color: string; count: number }>();

    for (const node of this.nodesMap.values()) {
      if (node.kind === 'file') {
        fileCount += 1;
        const label = node.ext || 'other';
        const prev = extCounts.get(label);
        if (prev) {
          prev.count += 1;
        } else {
          extCounts.set(label, { color: node.color, count: 1 });
        }
      } else if (node.kind === 'dir') {
        dirCount += 1;
      }
    }

    const topExtensions: ExtensionStat[] = Array.from(extCounts.entries())
      .map(([ext, meta]) => ({ ext, color: meta.color, count: meta.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    // 统计各作者当前主导的文件数与提交数（驱动领地洞察面板）
    const ownedCounts = new Map<string, number>();
    const hotspots: HotspotStat[] = [];
    for (const node of this.nodesMap.values()) {
      if (node.kind !== 'file') continue;
      const meta = this.nodeHistory.get(node.id);
      if (!meta) continue;
      ownedCounts.set(meta.primaryAuthorId, (ownedCounts.get(meta.primaryAuthorId) ?? 0) + 1);
      const primaryAuthor = this.authorsMap.get(meta.primaryAuthorId);
      hotspots.push({
        id: node.id,
        name: node.name,
        ext: node.ext,
        color: node.color,
        touchCount: meta.touchCount,
        primaryAuthorName: primaryAuthor?.name ?? meta.lastAuthorName,
      });
    }

    const topAuthors: AuthorStat[] = Array.from(this.authorCommitCounts.entries())
      .map(([id, commits]) => {
        const agent = this.authorsMap.get(id);
        const meta = this.dataset?.authors[id];
        return {
          id,
          name: agent?.name ?? meta?.name ?? id,
          color: agent?.color ?? meta?.color ?? this.theme.accent,
          commits,
          filesOwned: ownedCounts.get(id) ?? 0,
        };
      })
      .sort((a, b) => b.commits - a.commits)
      .slice(0, 8);

    const topHotspots = hotspots
      .sort((a, b) => b.touchCount - a.touchCount || a.id.length - b.id.length)
      .slice(0, 8);

    const currentCommit =
      this.dataset && this.commitIndex >= 0
        ? this.dataset.commits[this.commitIndex] ?? null
        : null;

    this.onSnapshot({
      isPlaying: this.isPlaying,
      speed: this.speed,
      commitIndex: this.commitIndex,
      totalCommits: this.dataset?.commits.length ?? 0,
      currentCommit,
      activeMilestone: this.activeMilestone,
      selectedNode: this.buildSelectedNodeInfo(),
      topExtensions,
      topAuthors,
      topHotspots,
      theme: this.themeId,
      analysisMode: this.analysisMode,
      highlightedAuthorId: this.highlightedAuthorId,
      directorMode: this.directorMode,
      directorActive: Boolean(
        this.directorMode &&
          this.directorShot &&
          !this.userControlledCamera &&
          this.focusedNodeId === null
      ),
      fileCount,
      dirCount,
      authorCount: this.authorsMap.size,
    });
  }

  private getNodeGrowth(
    node: GraphNode,
    nowMs: number,
    growSpeedScale: number
  ): { scale: number; alpha: number; branchProgress: number; birthGlow: number } {
    if (node.kind === 'root') {
      return { scale: 1, alpha: 1, branchProgress: 1, birthGlow: 0 };
    }
    const baseDuration = node.kind === 'dir' ? 360 : 420;
    const durationMs = baseDuration / growSpeedScale;
    const age = nowMs - node.createdAt;
    if (age >= durationMs) {
      return { scale: 1, alpha: 1, branchProgress: 1, birthGlow: 0 };
    }
    const t = Math.max(0, age / durationMs);
    const ease = 1 - Math.pow(1 - t, 3);
    const pop = Math.sin(t * Math.PI) * 0.14;
    const bt = Math.min(1, t / 0.72);
    return {
      scale: 0.16 + 0.84 * ease + pop,
      alpha: Math.min(1, 0.25 + ease * 0.75),
      branchProgress: 1 - Math.pow(1 - bt, 3),
      birthGlow: Math.sin(t * Math.PI),
    };
  }

  private resolveFileDisplayColor(node: GraphNode, maxTouchCount: number): string {
    if (this.analysisMode === 'language') {
      return node.color;
    }

    const meta = this.nodeHistory.get(node.id);
    if (this.analysisMode === 'ownership') {
      if (!meta) return node.color;
      return this.authorsMap.get(meta.primaryAuthorId)?.color ?? node.color;
    }

    // heatmap 模式：按改动频次从冷蓝 → 青 → 琥珀 → 炽红渐变
    const count = meta?.touchCount ?? 1;
    const ratio = maxTouchCount <= 1 ? 0 : Math.min(1, (count - 1) / Math.max(1, maxTouchCount - 1));
    if (ratio < 0.25) return '#38bdf8';
    if (ratio < 0.5) return '#2dd4bf';
    if (ratio < 0.78) return '#fbbf24';
    return '#f43f5e';
  }

  private getCurveControlPoint(
    sx: number,
    sy: number,
    dx: number,
    dy: number,
    key: string
  ): { cx: number; cy: number } {
    const mx = (sx + dx) * 0.5;
    const my = (sy + dy) * 0.5;
    const vx = dx - sx;
    const vy = dy - sy;
    const len = Math.hypot(vx, vy) || 1;
    // 用边 key 确定稳定弯曲方向，避免帧间抖动
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0;
    }
    const sign = (hash & 1) === 0 ? 1 : -1;
    const bend = Math.min(18, len * 0.16) * sign;
    return {
      cx: mx + (-vy / len) * bend,
      cy: my + (vx / len) * bend,
    };
  }

  private evalQuadBezier(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    t: number
  ): { x: number; y: number } {
    const inv = 1 - t;
    return {
      x: inv * inv * x0 + 2 * inv * t * cx + t * t * x1,
      y: inv * inv * y0 + 2 * inv * t * cy + t * t * y1,
    };
  }

  // ===== 鼠标悬停、点击定位、拖拽平移与滚轮缩放 =====

  private screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return {
      x: (screenX - this.width / 2) / this.camZoom + this.camX,
      y: (screenY - this.height / 2) / this.camZoom + this.camY,
    };
  }

  private pickNodeAtClient(clientX: number, clientY: number): GraphNode | null {
    const rect = this.canvas.getBoundingClientRect();
    const { x: wx, y: wy } = this.screenToWorld(clientX - rect.left, clientY - rect.top);

    let closest: GraphNode | null = null;
    let closestDistSq = Infinity;

    for (const node of this.nodesMap.values()) {
      const nx = node.x ?? 0;
      const ny = node.y ?? 0;
      const hitRadius = Math.max(node.radius + 6, 13 / this.camZoom);
      const dx = wx - nx;
      const dy = wy - ny;
      const distSq = dx * dx + dy * dy;
      if (distSq <= hitRadius * hitRadius && distSq < closestDistSq) {
        closest = node;
        closestDistSq = distSq;
      }
    }
    return closest;
  }

  private pickAuthorAtClient(
    clientX: number,
    clientY: number
  ): { agent: AuthorAgent; distSq: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const { x: wx, y: wy } = this.screenToWorld(clientX - rect.left, clientY - rect.top);

    let closest: AuthorAgent | null = null;
    let closestDistSq = Infinity;
    const hitRadius = Math.max(12, 16 / this.camZoom);

    for (const agent of this.authorsMap.values()) {
      const dx = wx - agent.x;
      const dy = wy - agent.y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= hitRadius * hitRadius && distSq < closestDistSq) {
        closest = agent;
        closestDistSq = distSq;
      }
    }
    return closest ? { agent: closest, distSq: closestDistSq } : null;
  }

  private updateHoverTarget(clientX: number, clientY: number) {
    const nodeHit = this.pickNodeAtClient(clientX, clientY);
    const authorHit = this.pickAuthorAtClient(clientX, clientY);

    if (nodeHit && authorHit) {
      const rect = this.canvas.getBoundingClientRect();
      const { x: wx, y: wy } = this.screenToWorld(clientX - rect.left, clientY - rect.top);
      const ndx = wx - (nodeHit.x ?? 0);
      const ndy = wy - (nodeHit.y ?? 0);
      const nodeDistSq = ndx * ndx + ndy * ndy;
      if (authorHit.distSq < nodeDistSq) {
        this.hoveredNodeId = null;
        this.hoveredAuthorId = authorHit.agent.id;
      } else {
        this.hoveredNodeId = nodeHit.id;
        this.hoveredAuthorId = null;
      }
    } else if (nodeHit) {
      this.hoveredNodeId = nodeHit.id;
      this.hoveredAuthorId = null;
    } else if (authorHit) {
      this.hoveredNodeId = null;
      this.hoveredAuthorId = authorHit.agent.id;
    } else {
      this.hoveredNodeId = null;
      this.hoveredAuthorId = null;
    }

    this.canvas.style.cursor = this.hoveredNodeId || this.hoveredAuthorId ? 'pointer' : 'grab';
  }

  private handlePointerDown = (e: PointerEvent) => {
    this.outroDismissed = true;
    this.isDragging = true;
    this.hasDragged = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.camStartX = this.targetCamX;
    this.camStartY = this.targetCamY;
    this.canvas.setPointerCapture(e.pointerId);
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (this.isDragging) {
      const movedX = e.clientX - this.dragStartX;
      const movedY = e.clientY - this.dragStartY;
      if (!this.hasDragged && Math.hypot(movedX, movedY) > 4) {
        this.hasDragged = true;
        this.userControlledCamera = true;
        this.focusedNodeId = null;
        this.directorShot = null;
        this.hoveredNodeId = null;
        this.hoveredAuthorId = null;
        this.canvas.style.cursor = 'grabbing';
      }
      if (this.hasDragged) {
        this.targetCamX = this.camStartX - movedX / this.camZoom;
        this.targetCamY = this.camStartY - movedY / this.camZoom;
      }
      return;
    }

    this.updateHoverTarget(e.clientX, e.clientY);
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const wasClick = !this.hasDragged;
    this.isDragging = false;
    this.hasDragged = false;

    if (this.canvas.hasPointerCapture(e.pointerId)) {
      this.canvas.releasePointerCapture(e.pointerId);
    }

    if (wasClick) {
      const hit = this.pickNodeAtClient(e.clientX, e.clientY);
      if (hit) {
        this.focusNode(hit.id);
      } else {
        this.clearSelection();
      }
    }

    this.updateHoverTarget(e.clientX, e.clientY);
  };

  private handlePointerLeave = () => {
    if (!this.isDragging) {
      this.hoveredNodeId = null;
      this.hoveredAuthorId = null;
      this.canvas.style.cursor = 'grab';
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.userControlledCamera = true;
    this.directorShot = null;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.targetCamZoom = Math.max(0.25, Math.min(3.5, this.targetCamZoom * factor));
  };

  private handleDoubleClick = (e: MouseEvent) => {
    const hit = this.pickNodeAtClient(e.clientX, e.clientY);
    if (!hit) {
      this.resetCamera();
    }
  };

  private bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this.handleDoubleClick);
  }

  private unbindPointerEvents() {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
  }
}
