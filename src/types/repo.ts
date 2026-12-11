/**
 * Gource Web 核心数据协议
 * 统一约束：离线 Demo JSON、GitHub API 实时拉取结果、以及前端渲染引擎的数据格式。
 */

/** 文件变更动作：A=新增, M=修改, D=删除 */
export type FileChangeType = 'A' | 'M' | 'D';

/** 单条文件变更记录 */
export interface FileChange {
  /** 仓库内相对路径，使用正斜杠，例如 "src/core/engine.ts" */
  path: string;
  /** 变更类型 */
  action: FileChangeType;
  /** 可选：代码改动行数，用于控制发光脉冲强度 */
  changes?: number;
}

/** 贡献者信息 */
export interface RepoAuthor {
  /** 唯一标识（优先 GitHub login，回退为 name） */
  id: string;
  /** 显示名称 */
  name: string;
  /** 头像 URL（离线或匿名提交时可为空） */
  avatarUrl?: string;
  /** 分配给该开发者的主题色（Hex），渲染光点与激光束时使用 */
  color: string;
}

/** 单条提交记录（按时间升序排列） */
export interface RepoCommit {
  /** 7 位短 SHA 或完整 SHA */
  sha: string;
  /** Unix 毫秒时间戳 */
  timestamp: number;
  /** ISO 日期字符串，方便调试与字幕展示，例如 "2025-11-02T14:20:00Z" */
  date: string;
  /** 对应 RepoAuthor.id */
  authorId: string;
  /** 提交信息首行（截断至合适长度作为纪录片字幕） */
  message: string;
  /** 本次提交涉及的文件变更列表 */
  files: FileChange[];
}

/** 纪录片关键里程碑（时间轴打点 + 高光字幕） */
export interface RepoMilestone {
  /** 触发时间戳（对应某条 commit 的 timestamp） */
  timestamp: number;
  /** 里程碑标题，例如 "v1.0.0 发布" 或 "单日提交峰值" */
  title: string;
  /** 补充说明 */
  description?: string;
  /** 里程碑分类，用于时间轴不同图标/颜色标记 */
  kind: 'release' | 'burst' | 'contributor' | 'custom';
}

/** 完整的仓库演化数据集（public/demos/*.json 的顶层结构） */
export interface RepoDataset {
  /** 协议版本，便于后续演进 */
  schemaVersion: 1;
  /** 仓库元信息 */
  repo: {
    owner: string;
    name: string;
    fullName: string;
    description?: string;
    stars?: number;
    defaultBranch?: string;
    url: string;
  };
  /** 抓取或生成时间（ISO 字符串） */
  generatedAt: string;
  /** 所有参与的贡献者映射表（key 为 RepoAuthor.id） */
  authors: Record<string, RepoAuthor>;
  /** 按时间从早到晚排序的提交列表 */
  commits: RepoCommit[];
  /** 可选：自动提取或人工标注的纪录片高光里程碑 */
  milestones: RepoMilestone[];
}

/**
 * 渲染引擎内部使用的图节点（兼容 d3-force SimulationNodeDatum）
 */
export interface GraphNode {
  /** 路径作为唯一 ID，根目录为 "" */
  id: string;
  /** 展示名（文件名或目录名） */
  name: string;
  /** 节点类型 */
  kind: 'root' | 'dir' | 'file';
  /** 父目录 ID */
  parentId: string | null;
  /** 文件扩展名（小写，不含点，例如 "ts"），目录为空 */
  ext: string;
  /** 节点显示颜色 */
  color: string;
  /** 首次出现时间戳 */
  createdAt: number;
  /** 最近一次被修改的时间戳（用于衰减发光亮度） */
  lastTouchedAt: number;
  /** 节点半径 */
  radius: number;
  /** d3-force 坐标与速度 */
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

/** 目录树连线（兼容 d3-force SimulationLinkDatum） */
export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
}

/** 播放器状态 */
export interface PlaybackState {
  isPlaying: boolean;
  /** 播放倍速：0.5 / 1 / 2 / 5 */
  speed: number;
  /** 当前播放到的 commit 下标 */
  commitIndex: number;
  /** 当前虚拟时间（Unix 毫秒） */
  currentTime: number;
  /** 是否正在录制 .webm 视频 */
  isRecording: boolean;
}
