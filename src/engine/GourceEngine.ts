import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
  type SimulationLinkDatum,
} from 'd3-force';
import type {
  FileChangeType,
  GraphLink,
  GraphNode,
  RepoCommit,
  RepoDataset,
  RepoMilestone,
} from '../types/repo';
import {
  DIR_NODE_COLOR,
  ROOT_NODE_COLOR,
  getColorForExt,
  getExtension,
} from './colors';

interface AuthorAgent {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  lastActiveMs: number;
}

interface LaserBeam {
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

interface NodeHistoryMeta {
  touchCount: number;
  lastCommitSha: string;
  lastCommitDate: string;
  lastCommitMessage: string;
  lastAuthorName: string;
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
  fileCount: number;
  dirCount: number;
  authorCount: number;
}

export interface GourceEngineOptions {
  onSnapshot?: (snapshot: EngineSnapshot) => void;
  /** 基础提交播放速率（每秒推进多少个 commit） */
  baseCommitsPerSecond?: number;
}

export class GourceEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onSnapshot?: (snapshot: EngineSnapshot) => void;
  private baseCommitsPerSecond: number;

  private dataset: RepoDataset | null = null;
  private simulation: Simulation<GraphNode, SimulationLinkDatum<GraphNode>>;
  private nodesMap = new Map<string, GraphNode>();
  private linksMap = new Map<string, GraphLink>();
  private authorsMap = new Map<string, AuthorAgent>();
  private nodeHistory = new Map<string, NodeHistoryMeta>();

  private beams: LaserBeam[] = [];
  private pulses: PulseRing[] = [];
  private sparks: SparkParticle[] = [];
  private stars: Star[] = [];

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

  // 悬停与点击定位状态
  private hoveredNodeId: string | null = null;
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
    this.baseCommitsPerSecond = options.baseCommitsPerSecond ?? 1.6;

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
    this.stars = Array.from({ length: 90 }, () => ({
      nx: Math.random(),
      ny: Math.random(),
      r: 0.6 + Math.random() * 1.2,
      alpha: 0.12 + Math.random() * 0.28,
    }));
  }

  public loadDataset(dataset: RepoDataset, autoPlay = true) {
    this.dataset = dataset;
    this.resetGraph();
    this.userControlledCamera = false;
    this.isPlaying = autoPlay;
    this.emitSnapshot(true);
  }

  public play() {
    if (!this.dataset) return;
    if (this.commitIndex >= this.dataset.commits.length - 1) {
      this.resetGraph();
    }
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
    this.emitSnapshot(true);
  }

  public setSpeed(speed: number) {
    this.speed = speed;
    this.emitSnapshot(true);
  }

  public resetCamera() {
    this.userControlledCamera = false;
    this.focusedNodeId = null;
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
    if (!this.selectedNodeId && !this.focusedNodeId) return;
    this.selectedNodeId = null;
    this.focusedNodeId = null;
    this.emitSnapshot(true);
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
      this.applyCommit(this.dataset.commits[i], now, i === clamped);
      if (i % 4 === 0) {
        this.simulation.tick(2);
      }
    }
    this.commitIndex = clamped;
    this.simulation.alpha(0.35);
    this.emitSnapshot(true);
  }

  /** 逐条步进 Commit（delta = +1 前进一步并保留激光特效；delta = -1 回退一步） */
  public stepCommit(delta: number) {
    if (!this.dataset || this.dataset.commits.length === 0 || delta === 0) return;
    this.isPlaying = false;
    this.commitAccumulator = 0;

    if (delta === 1) {
      const nextIdx = this.commitIndex + 1;
      if (nextIdx >= this.dataset.commits.length) {
        this.emitSnapshot(true);
        return;
      }
      this.commitIndex = nextIdx;
      this.applyCommit(this.dataset.commits[nextIdx], performance.now(), true);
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
    this.nodeHistory.clear();
    this.beams = [];
    this.pulses = [];
    this.sparks = [];
    this.commitIndex = -1;
    this.commitAccumulator = 0;
    this.activeMilestone = null;
    this.milestoneUntilMs = 0;
    this.hoveredNodeId = null;
    this.selectedNodeId = null;
    this.focusedNodeId = null;

    // 放入根节点
    const rootNode: GraphNode = {
      id: '',
      name: this.dataset?.repo.name ?? 'root',
      kind: 'root',
      parentId: null,
      ext: '',
      color: ROOT_NODE_COLOR,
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

  private ensureDirectory(dirPath: string, nowMs: number): GraphNode {
    const existing = this.nodesMap.get(dirPath);
    if (existing) {
      existing.lastTouchedAt = nowMs;
      return existing;
    }

    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const parentId = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    const parentNode = parentId === '' ? this.nodesMap.get('')! : this.ensureDirectory(parentId, nowMs);

    const angle = Math.random() * Math.PI * 2;
    const dist = 28 + Math.random() * 18;
    const dirNode: GraphNode = {
      id: dirPath,
      name,
      kind: 'dir',
      parentId,
      ext: '',
      color: DIR_NODE_COLOR,
      createdAt: nowMs,
      lastTouchedAt: nowMs,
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

  private applyCommit(commit: RepoCommit, nowMs: number, spawnEffects: boolean) {
    if (!this.dataset) return;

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
        color: authorMeta.color,
        x: Math.cos(spawnAngle) * 160,
        y: Math.sin(spawnAngle) * 160,
        targetX: 0,
        targetY: 0,
        lastActiveMs: nowMs,
      };
      this.authorsMap.set(authorMeta.id, agent);
    }
    agent.lastActiveMs = nowMs;

    let graphChanged = false;
    let sumX = 0;
    let sumY = 0;
    let touchedCount = 0;

    for (const file of commit.files) {
      const cleanPath = file.path.replace(/^\/+/, '');
      if (!cleanPath) continue;

      const parts = cleanPath.split('/');
      const fileName = parts[parts.length - 1];
      const parentId = parts.length > 1 ? parts.slice(0, -1).join('/') : '';

      if (file.action === 'D') {
        const target = this.nodesMap.get(cleanPath);
        if (target) {
          const tx = target.x ?? 0;
          const ty = target.y ?? 0;
          sumX += tx;
          sumY += ty;
          touchedCount += 1;

          if (spawnEffects) {
            this.spawnEditEffects(agent, cleanPath, tx, ty, '#fb7185', 'D', nowMs);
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

      const parentNode =
        parentId === '' ? this.nodesMap.get('')! : this.ensureDirectory(parentId, nowMs);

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
          color: getColorForExt(ext),
          createdAt: nowMs,
          lastTouchedAt: nowMs,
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
      } else {
        fileNode.lastTouchedAt = nowMs;
      }

      const prevHistory = this.nodeHistory.get(cleanPath);
      this.nodeHistory.set(cleanPath, {
        touchCount: (prevHistory?.touchCount ?? 0) + 1,
        lastCommitSha: commit.sha,
        lastCommitDate: commit.date,
        lastCommitMessage: commit.message,
        lastAuthorName: authorMeta.name,
      });

      const fx = fileNode.x ?? 0;
      const fy = fileNode.y ?? 0;
      sumX += fx;
      sumY += fy;
      touchedCount += 1;

      if (spawnEffects) {
        this.spawnEditEffects(agent, cleanPath, fx, fy, fileNode.color, file.action, nowMs);
      }
    }

    if (touchedCount > 0) {
      const avgX = sumX / touchedCount;
      const avgY = sumY / touchedCount;
      // 开发者停在目标点附近一点偏移，避免完全盖住文件节点
      const offsetAngle = Math.atan2(agent.y - avgY, agent.x - avgX);
      agent.targetX = avgX + Math.cos(offsetAngle) * 42;
      agent.targetY = avgY + Math.sin(offsetAngle) * 42;
    }

    if (graphChanged) {
      this.syncSimulation();
      this.simulation.alpha(0.45);
    }

    // 检查是否命中里程碑
    if (spawnEffects && this.dataset.milestones.length > 0) {
      const hit = this.dataset.milestones.find((m) => m.timestamp === commit.timestamp);
      if (hit) {
        this.activeMilestone = hit;
        this.milestoneUntilMs = nowMs + 4200;
      }
    }
  }

  private spawnEditEffects(
    agent: AuthorAgent,
    nodeId: string,
    x: number,
    y: number,
    color: string,
    action: FileChangeType,
    nowMs: number
  ) {
    this.beams.push({
      fromX: agent.x,
      fromY: agent.y,
      toNodeId: nodeId,
      fallbackToX: x,
      fallbackToY: y,
      color: action === 'D' ? '#fb7185' : agent.color,
      action,
      bornMs: nowMs,
      durationMs: 650,
    });

    this.pulses.push({
      nodeId,
      fallbackX: x,
      fallbackY: y,
      color,
      bornMs: nowMs,
      durationMs: 900,
      maxRadius: action === 'A' ? 24 : 18,
    });

    const sparkCount = action === 'A' ? 6 : 4;
    for (let i = 0; i < sparkCount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.8;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        color,
        bornMs: nowMs,
        lifeMs: 500 + Math.random() * 400,
        size: 1.2 + Math.random() * 1.4,
      });
    }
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
    // 1. 推进提交时间轴
    if (this.isPlaying && this.dataset && this.dataset.commits.length > 0) {
      this.commitAccumulator += (dtMs / 1000) * this.baseCommitsPerSecond * this.speed;
      while (this.commitAccumulator >= 1) {
        this.commitAccumulator -= 1;
        const nextIdx = this.commitIndex + 1;
        if (nextIdx >= this.dataset.commits.length) {
          this.isPlaying = false;
          this.commitAccumulator = 0;
          this.emitSnapshot(true);
          break;
        }
        this.commitIndex = nextIdx;
        this.applyCommit(this.dataset.commits[nextIdx], nowMs, true);
        this.emitSnapshot(false);
      }
    }

    // 2. 驱动力导向物理模拟
    if (this.simulation.alpha() > 0.008) {
      this.simulation.tick(1);
    }

    // 3. 平滑移动开发者光点
    const lerp = Math.min(1, (dtMs / 1000) * 5.5);
    for (const agent of this.authorsMap.values()) {
      agent.x += (agent.targetX - agent.x) * lerp;
      agent.y += (agent.targetY - agent.y) * lerp;
    }

    // 4. 更新粒子与清理过期特效
    this.beams = this.beams.filter((b) => nowMs - b.bornMs < b.durationMs);
    this.pulses = this.pulses.filter((p) => nowMs - p.bornMs < p.durationMs);
    for (const s of this.sparks) {
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.96;
      s.vy *= 0.96;
    }
    this.sparks = this.sparks.filter((s) => nowMs - s.bornMs < s.lifeMs);

    if (this.activeMilestone && nowMs > this.milestoneUntilMs) {
      this.activeMilestone = null;
      this.emitSnapshot(true);
    }

    // 5. 自动镜头适配或聚焦节点追踪
    if (this.focusedNodeId !== null) {
      const target = this.nodesMap.get(this.focusedNodeId);
      if (target) {
        this.targetCamX = target.x ?? 0;
        this.targetCamY = target.y ?? 0;
      } else {
        this.focusedNodeId = null;
      }
    } else if (!this.userControlledCamera) {
      this.computeAutoCamera();
    }
    const camLerp = Math.min(1, (dtMs / 1000) * 4.2);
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
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 背景
    ctx.fillStyle = '#050811';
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
    bgGrad.addColorStop(0, 'rgba(30, 58, 138, 0.14)');
    bgGrad.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 星空点阵
    for (const star of this.stars) {
      ctx.fillStyle = `rgba(148, 163, 184, ${star.alpha})`;
      ctx.beginPath();
      ctx.arc(star.nx * this.width, star.ny * this.height, star.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 进入世界坐标系
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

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

    // 1. 绘制树枝连线
    for (const [linkKey, link] of this.linksMap.entries()) {
      const src = typeof link.source === 'string' ? this.nodesMap.get(link.source) : link.source;
      const dst = typeof link.target === 'string' ? this.nodesMap.get(link.target) : link.target;
      if (!src || !dst) continue;

      const sx = src.x ?? 0;
      const sy = src.y ?? 0;
      const dx = dst.x ?? 0;
      const dy = dst.y ?? 0;

      const isPathHighlighted = highlightedLinkKeys.has(linkKey);
      const age = nowMs - dst.lastTouchedAt;
      const glow = Math.max(0, 1 - age / 2400);

      if (isPathHighlighted) {
        ctx.lineWidth = 2.2 / Math.max(0.7, this.camZoom * 0.75);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      } else {
        ctx.lineWidth = 1.1;
        ctx.strokeStyle =
          dst.kind === 'dir'
            ? `rgba(148, 163, 184, ${0.18 + glow * 0.25})`
            : `rgba(148, 163, 184, ${0.12 + glow * 0.35})`;
      }
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(dx, dy);
      ctx.stroke();
    }

    // 2. 绘制节点（目录与文件）
    for (const node of this.nodesMap.values()) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const age = nowMs - node.lastTouchedAt;
      const glow = Math.max(0, 1 - age / 2600);
      const isHovered = this.hoveredNodeId === node.id;
      const isSelected = this.selectedNodeId === node.id;
      const isInChain = highlightedNodeIds.has(node.id);

      if (node.kind === 'root') {
        ctx.fillStyle = isHovered || isSelected ? 'rgba(56, 189, 248, 0.35)' : 'rgba(226, 232, 240, 0.22)';
        ctx.beginPath();
        ctx.arc(x, y, isHovered || isSelected ? 16 : 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = node.color;
        ctx.beginPath();
        ctx.arc(x, y, node.radius, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      if (node.kind === 'dir') {
        ctx.fillStyle = isInChain
          ? 'rgba(56, 189, 248, 0.4)'
          : `rgba(100, 116, 139, ${0.25 + glow * 0.35})`;
        ctx.beginPath();
        ctx.arc(x, y, node.radius + (isHovered || isSelected ? 4 : 2.5), 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isInChain
          ? '#38bdf8'
          : `rgba(203, 213, 225, ${0.4 + glow * 0.4})`;
        ctx.lineWidth = isHovered || isSelected ? 1.8 : 1;
        ctx.beginPath();
        ctx.arc(x, y, node.radius, 0, Math.PI * 2);
        ctx.stroke();

        // 目录名称标注
        if (this.camZoom > 0.55 || isInChain) {
          ctx.font = isInChain
            ? '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace'
            : '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillStyle = isInChain
            ? '#e0f2fe'
            : `rgba(203, 213, 225, ${0.48 + glow * 0.4})`;
          ctx.textAlign = 'center';
          ctx.fillText(node.name, x, y - node.radius - 6);
        }
        continue;
      }

      // 文件节点：外圈柔和光晕 + 实心亮点
      if (glow > 0.02 || isHovered || isSelected) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = node.color;
        ctx.globalAlpha = isHovered || isSelected ? 0.65 : glow * 0.42;
        ctx.beginPath();
        ctx.arc(
          x,
          y,
          node.radius + (isHovered || isSelected ? 9 : 5 + glow * 4),
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = node.color;
      ctx.globalAlpha = isHovered || isSelected ? 1 : 0.72 + glow * 0.28;
      ctx.beginPath();
      ctx.arc(x, y, node.radius + (isHovered || isSelected ? 2 : glow * 1.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 悬停或选中外圈高亮环
      if (isHovered || isSelected) {
        ctx.strokeStyle = isSelected ? '#ffffff' : '#38bdf8';
        ctx.lineWidth = isSelected ? 1.8 : 1.4;
        ctx.beginPath();
        ctx.arc(x, y, node.radius + 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 最近刚改动的文件显示文件名（悬停时由顶部悬浮 Tooltip 展示完整路径，避免重影）
      if (!isHovered && (glow > 0.35 || isSelected) && this.camZoom > 0.65) {
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = isSelected
          ? '#ffffff'
          : `rgba(241, 245, 249, ${Math.min(0.9, glow)})`;
        ctx.textAlign = 'left';
        ctx.fillText(node.name, x + node.radius + 5, y + 3);
      }
    }

    // 3. 霓虹叠加层：激光束、扩散光环、火花粒子
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const beam of this.beams) {
      const progress = (nowMs - beam.bornMs) / beam.durationMs;
      const alpha = Math.max(0, 1 - progress);
      const targetNode = this.nodesMap.get(beam.toNodeId);
      const tx = targetNode?.x ?? beam.fallbackToX;
      const ty = targetNode?.y ?? beam.fallbackToY;

      const grad = ctx.createLinearGradient(beam.fromX, beam.fromY, tx, ty);
      grad.addColorStop(0, `${beam.color}00`);
      grad.addColorStop(0.5, beam.color);
      grad.addColorStop(1, '#ffffff');

      ctx.strokeStyle = grad;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 1.8 * (1 - progress * 0.5);
      ctx.beginPath();
      ctx.moveTo(beam.fromX, beam.fromY);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }

    for (const pulse of this.pulses) {
      const progress = (nowMs - pulse.bornMs) / pulse.durationMs;
      const alpha = Math.max(0, 1 - progress);
      const targetNode = this.nodesMap.get(pulse.nodeId);
      const px = targetNode?.x ?? pulse.fallbackX;
      const py = targetNode?.y ?? pulse.fallbackY;

      ctx.strokeStyle = pulse.color;
      ctx.globalAlpha = alpha * 0.7;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 4 + pulse.maxRadius * progress, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const spark of this.sparks) {
      const progress = (nowMs - spark.bornMs) / spark.lifeMs;
      const alpha = Math.max(0, 1 - progress);
      ctx.fillStyle = spark.color;
      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, spark.size * (1 - progress * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 4. 开发者光点与名称标签
    for (const agent of this.authorsMap.values()) {
      const idleMs = nowMs - agent.lastActiveMs;
      const visibility = Math.max(0.18, 1 - idleMs / 7500);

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

      // 开发者名字
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(agent.name, agent.x, agent.y - 13);

      ctx.restore();
    }

    ctx.restore();

    // 5. 屏幕空间绘制悬停节点的完整文件路径 Tooltip（不随缩放模糊）
    if (this.hoveredNodeId !== null) {
      const hovered = this.nodesMap.get(this.hoveredNodeId);
      if (hovered) {
        this.renderHoverTooltip(hovered);
      }
    }

    // 6. 录制模式下在 Canvas 内嵌纪录片标题、日期与实时字幕，确保导出的 .webm 自带完整观感
    if (this.recordingOverlayEnabled && this.dataset) {
      this.renderRecordingOverlay();
    }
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
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(displayDate, 24, 44);

    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.fillText(
      `Commits ${Math.max(0, this.commitIndex + 1)}/${this.dataset.commits.length}  ·  Files ${fileCount}  ·  Authors ${this.authorsMap.size}`,
      24,
      68
    );

    // 顶部居中：里程碑高光字幕
    if (this.activeMilestone) {
      const text = this.activeMilestone.description
        ? `${this.activeMilestone.title} — ${this.activeMilestone.description}`
        : this.activeMilestone.title;
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      const tw = Math.min(this.width - 80, ctx.measureText(text).width + 32);
      const bx = (this.width - tw) / 2;
      const by = 24;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 30, 15);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, this.width / 2, by + 15, tw - 20);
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

  private renderHoverTooltip(node: GraphNode) {
    const ctx = this.ctx;
    const screenX = ((node.x ?? 0) - this.camX) * this.camZoom + this.width / 2;
    const screenY = ((node.y ?? 0) - this.camY) * this.camZoom + this.height / 2;

    const fullPath = node.kind === 'root' ? `${node.name}/` : node.id;
    const badge = node.kind === 'root' ? 'ROOT' : node.kind === 'dir' ? 'DIR' : node.ext ? `.${node.ext}` : 'FILE';

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const badgeTextWidth = ctx.measureText(badge).width;
    const badgeWidth = badgeTextWidth + 10;

    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const pathWidth = ctx.measureText(fullPath).width;

    const padX = 10;
    const gap = 8;
    const boxWidth = padX * 2 + badgeWidth + gap + pathWidth;
    const boxHeight = 30;
    const offsetY = node.radius * this.camZoom + 16;

    let bx = screenX - boxWidth / 2;
    let by = screenY - offsetY - boxHeight;

    // 防止超出画布左右和顶部边界
    bx = Math.max(12, Math.min(this.width - boxWidth - 12, bx));
    if (by < 12) {
      by = screenY + offsetY;
    }

    // 圆角背景胶囊
    const r = 8;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxWidth, boxHeight, r);
    ctx.fillStyle = 'rgba(8, 13, 28, 0.92)';
    ctx.fill();
    ctx.strokeStyle = node.kind === 'file' ? `${node.color}99` : 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 类型徽标
    const badgeX = bx + padX;
    const badgeY = by + 6;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeWidth, 18, 4);
    ctx.fillStyle = node.kind === 'file' ? `${node.color}26` : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = node.kind === 'file' ? node.color : '#38bdf8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, badgeX + badgeWidth / 2, by + boxHeight / 2 + 0.5);

    // 完整路径文本
    ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullPath, badgeX + badgeWidth + gap, by + boxHeight / 2 + 0.5);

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
      fileCount,
      dirCount,
      authorCount: this.authorsMap.size,
    });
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

  private handlePointerDown = (e: PointerEvent) => {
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
        this.hoveredNodeId = null;
        this.canvas.style.cursor = 'grabbing';
      }
      if (this.hasDragged) {
        this.targetCamX = this.camStartX - movedX / this.camZoom;
        this.targetCamY = this.camStartY - movedY / this.camZoom;
      }
      return;
    }

    const hit = this.pickNodeAtClient(e.clientX, e.clientY);
    this.hoveredNodeId = hit?.id ?? null;
    this.canvas.style.cursor = hit ? 'pointer' : 'grab';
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

    const hoverAfter = this.pickNodeAtClient(e.clientX, e.clientY);
    this.hoveredNodeId = hoverAfter?.id ?? null;
    this.canvas.style.cursor = hoverAfter ? 'pointer' : 'grab';
  };

  private handlePointerLeave = () => {
    if (!this.isDragging) {
      this.hoveredNodeId = null;
      this.canvas.style.cursor = 'grab';
    }
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.userControlledCamera = true;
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
