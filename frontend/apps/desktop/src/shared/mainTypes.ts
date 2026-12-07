// 纯类型声明：从上游 Electron 主进程模块（src/main/skillhub、src/main/usage）原样摘出，
// 供 preload / renderer 的类型引用使用。Tauri 版已不含主进程代码，这里不含任何运行时逻辑。

import type { PiRuntimeCapabilityStatus } from '@cindy/maker-core';
import type { LearnProvenance } from './learnTypes';
import type { SkillhubCatalogScope } from './skillhubCatalog';
import type { RegionalMoney } from './regionalMoney';

export interface StoredInstall {
  /** 市场版本号字符串。注意:与 server latestVersion 类型对齐(string,非 number)。
   *  install 流程内部 String(info.version) 转换。空字符串视作"未知版本"。 */
  version: string;
  /** 该 skill 在 server 上记录的作者 userId。设备级事实，与登录用户无关。
   *  install/sync/publish 时由 server 数据写入；老 manifest 缺失时 IO 层兜底为空串。
   *  空串视作"未知作者"——任何 currentUserId 都不会与之匹配。 */
  authorId: string;
  /** sha256 hex(64 字符,无前缀),沿用 folderHash 算法。 */
  folderHash: string;
  /** unix seconds(非毫秒)。 */
  installedAt: number;
  /** unix seconds。update / publish 同步时刷新。 */
  updatedAt: number;
  /** 本地来源：'installed' = 从市场安装,'published' = 本地创建后发布,
   *  'learned' = /learn 蒸馏产物(经 diff 审查确认后落盘),
   *  'imported' = 用户从本地 zip / SKILL.md 导入。
   *  影响 UI 是否显示"卸载"按钮（installed / imported 可卸载）。
   *  历史遗留数据可能缺此字段；读取层不强制补默认值。
   *  renderer 会结合 server isMine 做保守推断：明确是别人的历史 registry 才视作
   *  installed，自己的会通过 reconcile 回填为 published，本地手写 / 市场不存在的 skill
   *  不因此显示卸载。 */
  origin?: 'installed' | 'published' | 'learned' | 'imported';
  /** 是否由产品自动同步流程安装。用于区分普通市场安装与用户可 opt-out 的自动同步安装。 */
  autoSynced?: boolean;
  /** Catalog used for detail/download; absent on older registry entries. */
  catalogScope?: SkillhubCatalogScope;
  /** This entry has resolved the pre-Cindy-Hub missing-scope migration. */
  catalogScopeMigrated?: true;
  /** /learn 蒸馏产物的溯源(仅 origin='learned' 时存在)。
   *  provenance.personal=true ⇒ 含本地会话衍生内容。当前不拦截发布 ——
   *  作为将来「发布前泛化」流程(另行独立 PR)的判定依据保留。 */
  provenance?: LearnProvenance;
}

export type SkillKind = 'skill' | 'command' | 'agent';

export type SkillScope = 'global' | 'project';

export interface SkillFileEntry {
  /** filename or sub-folder name (one level only, no recursion) */
  name: string;
  /** 'file' | 'dir' — for icon selection in the FILES panel */
  kind: 'file' | 'dir';
}

export interface Skill {
  /** Local Cindy override, independent of each engine's native availability. */
  cindyEnabled?: boolean;
  canUninstall?: boolean;
  managedByPlugin?: boolean;
  builtIn?: boolean;
  uninstallLinkOnly?: boolean;
  /** All lexical discovery aliases; Main owns their validation. */
  discoveryPaths?: string[];
  /**
   * Stable id — React key，含 engine 前缀防跨引擎同名冲突。同一 engine 下
   * 若 URL 基键重复，会再追加 canonical source path 的不可逆 hash。
   *   global  → `${engine}:${kind}:global:${name}`
   *   project → `${engine}:${kind}:project:${projectHash}:${name}`
   */
  id: string;
  /**
   * URL 匹配键 — 不含 engine，和路由格式一致，用于侧栏选中高亮。
   *   global  → `${kind}:global:${name}`
   *   project → `${kind}:project:${projectHash}:${name}`
   */
  urlKey: string;
  /** Pi customization 的 canonical physical source hash；Pi 条目始终提供。 */
  sourceKey?: string;
  /** 同一 URL 基键存在多个来源时，详情路由必须携带 sourceKey。 */
  requiresSourceKey?: boolean;
  /** 来自哪个 agent 引擎。 */
  engine: 'claude-code' | 'codex' | 'pi';
  /** 发现该 skill 的所有引擎专属路径（去重后）。~/.agents/ 通用路径不算引擎。 */
  linkedEngines: Array<{
    engine: 'claude-code' | 'codex' | 'pi';
    label: string;
    runtimeStatus?: PiRuntimeCapabilityStatus;
  }>;
  kind: SkillKind;
  scope: SkillScope;
  /** Folder name for kind=skill; basename without `.md` for kind=command/agent. */
  name: string;
  /** Frontmatter `description` (string), trimmed and capped at 500 chars. */
  description?: string;
  /**
   * Absolute path to the entity:
   *   - skill:   folder containing SKILL.md
   *   - command: the .md file itself
   *   - agent:   the .md file itself
   * The renderer uses this for the toolbar path display and as the
   * MarkdownRenderer workingDir (for skill: the folder; for command/agent:
   * the file's parent dir, computed renderer-side via path utilities).
   */
  absolutePath: string;
  /** Lexical path reported by discovery before canonical realpath deduplication. */
  discoveredPath: string;
  /** Full path to the .md file we render (SKILL.md for skill, the file itself for command/agent). */
  mdPath: string;
  /** Sibling files / subfolders inside the skill folder. Always empty for command/agent. */
  files: SkillFileEntry[];
  /** Full frontmatter object (raw parse output) — for the FRONTMATTER panel. */
  frontmatter?: Record<string, unknown>;
  /** Set when frontmatter parsing failed; UI surfaces a hint without crashing. */
  parseError?: string;
  /** 仅 project scope：项目资产归属根目录，不等同于 session 的运行 cwd。 */
  projectRoot?: string;
  /** 仅 project scope：调用方提供的项目 URL hash。 */
  projectHash?: string;
  /**
   * Registry 记录（来自 <userData>/skillhub/manifests/<name>.json）。
   * 市场装的 skill 且目录存在 → 非 null；本地手写或旧版 xdt-manifest 的 → null。
   * 仅 kind=skill 才会填；command/agent 始终 null。
   */
  registryEntry: StoredInstall | null;
  /** Original market slug from the registry joined by physical path. */
  registrySkillName?: string;
}

export type SourceStatus =
  | { state: 'ok'; count: number }
  | { state: 'missing' }
  | { state: 'error'; message: string };

export interface SourceReport {
  kind: SkillKind;
  scope: SkillScope;
  /** project source 对应的项目资产归属根目录；global source 不填。 */
  projectRoot?: string;
  /** Absolute path that was probed (informational). */
  path: string;
  status: SourceStatus;
}

/** 调用方传入的项目描述；hash 留在 renderer 侧生成。 */
export interface ProjectInput {
  /** 项目资产归属根目录，来自会话分组后的 project root，不是 agent 的运行 cwd。 */
  projectRoot: string;
  /** 来自 `lib/projectHash.ts` 的稳定 URL hash，原样写入 Skill.projectHash。 */
  hash: string;
}

export type SkillUsageAgentKind = 'claude-code' | 'codex' | 'pi';

export type SkillUsageExposureSource =
  | 'claude_skill_tool'
  | 'claude_invoked_skill_attachment'
  | 'claude_skill_content_injection'
  | 'claude_skill_file_read'
  | 'codex_skill_injection'
  | 'codex_skill_file_read';

export type SkillDocumentHashSource = 'transcript_skill_content' | 'transcript_file_read' | 'unavailable';

export interface SkillUsageObservation {
  toolCallCount: number;
  repeatedToolCallCount: number;
  toolErrorCount: number;
  commandCallCount: number;
  commandFailureCount: number;
}

export interface SkillUsageSourceRecord {
  rawFilePath: string;
  analyzerVersion: string;
  agentKind: SkillUsageAgentKind;
  sessionId: string;
  sdkSessionId: string;
  mtimeMs: number;
  sizeBytes: number;
  scannedAt: number;
}

export interface SkillUsageFailedSourceRecord {
  rawFilePath: string;
  analyzerVersion: string;
  agentKind: SkillUsageAgentKind;
  sessionId: string;
  sdkSessionId: string;
  mtimeMs: number;
  sizeBytes: number;
  scannedAt: number;
  error: string;
}

export interface SkillUsageRecentSourceRecord {
  rawFilePath: string;
  agentKind: SkillUsageAgentKind;
  sessionId: string;
  sdkSessionId: string;
}

export interface SkillUsageSourceBreakdown {
  strongActive: number;
  semiActive: number;
  passive: number;
}

export interface SkillUsageAgentBreakdown {
  claude: number;
  codex: number;
}

export interface SkillUsageReadObservation {
  fileReadCount: number;
  sessionsWithFileRead: number;
  averageFileReadsPerSession: number;
  extraFileReadCount: number;
  shortWindowRereadSessionCount: number;
  shortWindowRereadRate: number | null;
}

export interface SkillUsageDocumentSize {
  characterCount: number;
  byteCount: number;
  estimatedTokenCount: number;
}

export interface SkillUsageDocumentVersionSummary {
  skillDocumentHash: string;
  useCount: number;
  firstSeenAt: number;
  latestSeenAt: number;
  agentBreakdown: SkillUsageAgentBreakdown;
  sourceBreakdown: SkillUsageSourceBreakdown;
  readObservation: SkillUsageReadObservation;
  toolCallCount: number;
  repeatedToolCallCount: number;
  toolErrorCount: number;
  commandCallCount: number;
  commandFailureCount: number;
  averageToolCalls: number;
  averageRepeatedToolCalls: number;
  commandFailureRate: number | null;
}

export interface SkillUsageTrendPoint {
  day: string;
  useCount: number;
  averageToolCalls: number;
  averageRepeatedToolCalls: number;
  commandFailureRate: number | null;
}

export interface SkillUsageSummary {
  skillName: string;
  currentDocumentHash: string | null;
  totalUseCount: number;
  currentDocumentVersionUseCount: number;
  unversionedUseCount: number;
  documentVersionCoverageRate: number | null;
  latestSeenAt: number | null;
  agentBreakdown: SkillUsageAgentBreakdown;
  sourceBreakdown: SkillUsageSourceBreakdown;
  readObservation: SkillUsageReadObservation;
  currentDocumentSize: SkillUsageDocumentSize | null;
  documentVersions: SkillUsageDocumentVersionSummary[];
  currentDocumentVersion: SkillUsageDocumentVersionSummary | null;
  trend: SkillUsageTrendPoint[];
}

export interface SkillUsageQueryScope {
  skillName: string;
  currentDocumentHash?: string | null;
  currentDocumentContent?: string | null;
  analyzerVersion?: string | null;
  nowMs?: number;
}

export type SkillUsageEvidenceBucket =
  | 'tool_failed'
  | 'command_failed'
  | 'repeated_calls'
  | 'recent';

export interface SkillUsageEvidenceIndex {
  id: string;
  bucket: SkillUsageEvidenceBucket;
  rawFilePath: string;
  rawLineNo: number;
  sessionId: string;
  sdkSessionId: string;
  agentKind: SkillUsageAgentKind;
  skillName: string;
  skillPath: string | null;
  skillDocumentHash: string | null;
  exposureContentHash: string;
  documentHashSource: SkillDocumentHashSource | string;
  source: SkillUsageExposureSource | string;
  toolUseId: string | null;
  seenAt: number;
  observation: SkillUsageObservation;
}

export interface SkillUsageDiagnosisContext {
  skillName: string;
  skillPath: string | null;
  currentDocumentHash: string | null;
  summary: SkillUsageSummary;
  evidence: SkillUsageEvidenceIndex[];
  prompt: string;
}

export interface UsageHistoryDay {
  day: string;
  money: RegionalMoney;
  /** 当日 token 合计 (daily_model_usage 口径, 表上线前的历史日为 0)。 */
  tokens: number;
}

export interface UsageHistoryModel {
  agentKind: 'claude-code' | 'codex' | 'pi' | 'media';
  model: string;
  /** SDK 实报美元 (Claude); Codex 恒 0。 */
  money: RegionalMoney;
  /** Codex: token × 价格表估算; 模型无价格条目或价格表不可用时 null。Claude 恒 null。 */
  estimatedMoney: RegionalMoney | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreateTokens: number;
}

/** 每日 × 模型的一行明细 — 右栏堆叠柱状图的分段数据。 */
export interface UsageHistoryModelDay {
  day: string;
  agentKind: 'claude-code' | 'codex' | 'pi' | 'media';
  model: string;
  /** 可比金额: Claude 实报 $; Codex 为价格表估算 (无价格 → 0, 只出现在图例 token 行)。 */
  money: RegionalMoney;
  /** 实际 API / gateway 计费金额。 */
  apiMoney: RegionalMoney;
  /** 订阅 token 价值估算金额。 */
  subscriptionEstimateMoney: RegionalMoney;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreateTokens: number;
}

export interface UsageHistoryPayload {
  generatedAt: number;
  /** 本地时区今日 key — renderer 所有日期推算以此为锚。 */
  todayKey: string;
  /**
   * true = 来自 main 侧持久化缓存, 后台正在刷新。
   * renderer 应先展示这份数据, 同时保留"更新中"状态并短延迟重拉。
   */
  stale?: boolean;
  /**
   * true = 本次聚合遇到 Codex 用量, 但价格表尚未就绪。
   * renderer 应延迟重拉, 避免先显示不含订阅估算的误导性 30 日图表。
   */
  estimatesPending: boolean;
  /** day >= today-windowDays 的日总额 (稀疏, 无消费日无行; renderer 补格)。 */
  days: UsageHistoryDay[];
  /** 按 modelDays 窗口返回的每日 × 模型明细 (堆叠柱状图分段用)。 */
  modelDaily: UsageHistoryModelDay[];
  /** 按 modelDays 窗口聚合的 (agentKind, model), 按可比金额降序。 */
  models: UsageHistoryModel[];
  streak: { current: number; longest: number };
  totals: {
    today: RegionalMoney;
    last30Days: RegionalMoney;
    /**
     * 近 30 天展示口径: 实际 API / gateway spend + Codex OAuth 订阅 token 价值估算。
     * 订阅估算按模型明细单独叠加, 不会把已计入 API spend 的模型行重复算入。
     */
    last30DaysWithEstimatedValue: RegionalMoney;
    /** last30DaysWithEstimatedValue - last30Days, 用于 UI 标注"含估算"。 */
    last30DaysEstimatedValue: RegionalMoney;
    /** 今日 token 合计 (input+output+cacheRead+cacheCreate, daily_model_usage 口径; 表上线后才有)。 */
    todayTokens: number;
    /** 近 30 天 token 合计 (同上口径; 0 = 还没积累出数据, renderer 据此隐藏 token 段)。 */
    last30DaysTokens: number;
  };
  anomaly: { isAnomalous: boolean; trailing7DayAvg: RegionalMoney | null };
  /**
   * 多设备范围才有: 参与合并的电脑 (含本机), 供设备选择器与「数据截至」标注。
   * 'local' 范围与旧快照缺省。
   */
  devices?: UsageDeviceSummary[];
  /** true = 正在从其它电脑读取, 结果可能还不含它们的最新数据。 */
  devicesSyncing?: boolean;
  /** 聚合时使用的跨设备数据版本 (main 内部新鲜度判断用)。 */
  peerVersion?: number;
  /** 按 modelDays 窗口返回的每日 × 任务 token (「最耗 token 的任务」按范围统计)。 */
  taskDaily?: UsageHistoryTaskDay[];
  /** taskDaily 涉及任务的元数据。 */
  tasks?: UsageHistoryTask[];
}

/** 「最耗 token 的任务」的每日 × 任务一行。taskKey = `${deviceId}:${sessionId}`。 */
export interface UsageHistoryTaskDay {
  day: string;
  taskKey: string;
  tokens: number;
}

export interface UsageHistoryTask {
  taskKey: string;
  /** LOCAL_TASK_DEVICE 或其它电脑的 deviceId。 */
  deviceId: string;
  sessionId: string;
  title: string;
  model: string;
  providerId: string | null;
  source?: string | null;
  contextTokens: number;
  contextWindow: number;
  /** unix ms */
  lastActiveAt: number;
}

export type UsageDeviceStatus =
  /** 本次或最近一次已成功读取。 */
  | 'ok'
  /** 正在读取。 */
  | 'syncing'
  | 'offline'
  /** 对方未开启远程控制,或本机关闭了对它的控制。 */
  | 'remote-disabled'
  /** 对方版本不支持读取用量。 */
  | 'unsupported'
  | 'error';

export interface UsageDeviceSummary {
  deviceId: string;
  name: string;
  platform: string | null;
  isSelf: boolean;
  /** 最近一次成功读取的时间;本机与从未读到的设备为 null。 */
  syncedAt: number | null;
  status: UsageDeviceStatus;
}
