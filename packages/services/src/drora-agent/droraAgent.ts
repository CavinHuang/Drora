import type {
  V4SessionDeletionParams,
  V4SessionDeletionExecuteParams,
  V4SessionDeletionPreview,
  V4SessionDeletionPreviewBatchParams,
  V4SessionDeletionPreviewBatchResult,
  V4SessionDeletionResult,
} from "@drora/shared/drora-protocol-v4";
import type { PluginUiToolResultNotification } from "@drora/shared/mcp-apps";
import type {
  ContextComposition,
  ContextCompositionChangedEvent,
  ModelRequestMetricsFact,
} from "@drora/shared/drora-protocol-v4";
import type { DroraAgentContextCompositionParams } from "#src/drora-agent/contextCompositionClient.js";
import type {
  DroraAgentPluginMentionItemsParams,
  DroraAgentPluginMentionItemsResult,
} from "#src/drora-agent/pluginHostQueriesClient.js";
import type {
  BackgroundBashOutputResult,
  SessionDebugSnapshot,
  DroraSessionContentProfile,
} from "@drora/shared";
/* eslint-disable max-lines -- Drora agent service 接口集中声明 protocol/session/workspace 方法，拆分会增加 service descriptor 迁移成本。 */
import type { RemoteConversationTelemetryEvent } from "@drora/shared/conversation-telemetry";
import type { Event, IDisposable } from "@drora/rpc";
import { ServiceChannels } from "@drora/shared";
import type { AppUsageRange, AppUsageSnapshot, DroraTaskTokenUsageResult } from "@drora/shared";
import type { DynamicWorkflowMode } from "@drora/shared";
import type { DroraAutomation, DroraAutomationRun } from "@drora/shared";
import type {
  DroraStorageStartupState,
  DroraDeliveryKind,
  DroraAgentMcpServer,
  DroraBackgroundTurnAttribution,
  TraceId,
  DroraSessionCompactResult,
  DroraSessionGoalAction,
  DroraSessionGoalResult,
  DroraMessageWithParts,
  ModelSelection,
  DroraSessionImportHistory,
  DroraPermissionRequestParams,
  AgentLaneResourceSample,
  DroraMcpTelemetryEvent,
  DroraMcpResourceSample,
  DroraToolExecResource,
  DroraProcessChildProcess,
  DroraMcpListResult,
  WorkspaceMcpTrustDecision,
  DroraWorkspaceMcpTrustResult,
  DroraPluginsListResult,
  DroraPluginsOverviewResult,
  DroraPersonaCoreResult,
  DroraPersonaGetApplicationResult,
  DroraPersonaInitializeResult,
  DroraPersonaOverviewResult,
  DroraPersonaPreviewResult,
  DroraPersonaAllowLearningResult,
  DroraPersonaCoreMutationResult,
  DroraPersonaForgetPreferenceResult,
  DroraPersonaGetLearningOverviewResult,
  DroraPersonaListPreferencesResult,
  DroraPersonaPrepareExportResult,
  DroraPersonaSavePreferenceResult,
  DroraPersonaSetPolicyResult,
  DroraPluginsMarketplaceMutationResult,
  DroraPluginsInstallResult,
  DroraPluginsReferenceCatalogResult,
  DroraSkillsReferenceCatalogResult,
  DroraMcpReadResourceResult,
  DroraMcpUiCallToolResult,
  DroraMcpUiCancelCallResult,
  DroraMcpUiReadResourceResult,
  DroraMcpUiListResourcesResult,
  DroraMcpUiAppToolAcceptedResult,
  DroraMcpUiRegisterAppToolsResult,
  DroraMcpUiUnregisterAppToolsResult,
  DroraMcpUiListResourceTemplatesResult,
  DroraPluginsListUiSurfacesResult,
  DroraWorkflowsDeleteResult,
  DroraWorkflowsForRunResult,
  DroraWorkflowsGetResult,
  DroraWorkflowsListResult,
  DroraWorkflowsMoveResult,
  DroraWorkflowsRunsResult,
  DroraWorkflowsSaveResult,
  DroraWorkflowsUpdateMetaResult,
  DroraPluginsUninstallResult,
  DroraPluginsRestoreBuiltinResult,
  DroraPluginsConfigureResult,
  DroraPluginsDescribeResult,
  DroraPluginsValidateResult,
  DroraPluginsSetEnabledResult,
  DroraPluginsSetHostComponentsEnabledResult,
  DroraPluginsWorkspaceTrustResult,
  DroraPluginsCancelOperationResult,
  DroraPluginOperationProgressNotification,
  DroraProviderRuntimeHeadersRequestParams,
  RequestVerificationConfig,
  DroraProviderRuntimeHeadersCancelled,
  DroraProviderTestModelConnectivityParams,
  DroraProviderTestModelConnectivityResult,
  DroraUserInputRequestParams,
  DroraUserInputResponse,
  DroraSessionEvent,
  DroraSessionInfo,
  DroraSessionMode,
  DroraSessionPersistence,
  DroraSessionSendResult,
  DroraSessionRequestRuntimePreferencesParams,
  DroraSessionRuntimePreferencesResult,
  DroraSessionStateSnapshot,
  DroraSessionSubagentsResult,
  DroraStateUpdatedNotification,
  DroraTaskClientMode,
  DroraBrowserAmbientContext,
  DroraWorkspacePresentation,
  DroraWorkspaceGenerateTextResult,
  DroraWorkspaceGenerateTextParams,
  DroraWorkspaceHookTrustGrantResult,
  DroraAutomationBotDeliveryTarget,
} from "@drora/shared";
import type {
  ClientHello,
  CommandAck,
  CommandEnvelope,
  CommandKey,
  CommandsQueryResult,
  ConversationTopicWireCandidate,
  ConversationTelemetryInput,
  CuaPermissionObservation,
  ConversationRowTarget,
  HelloMessage,
  SessionsIndexTopicWireCandidate,
  SessionsIndexReconcileResult,
  V4AttachmentBeginResult,
  V4AttachmentChunkResult,
  V4AttachmentCommitResult,
  V4AttachmentPreviewSourceResult,
  V4AttachmentReadResult,
  V4ConversationAttachmentReadResult,
  V4ConversationAttachmentStatResult,
  V4ConnectionFlowState,
  V4ConversationFileChangesResult,
  V4ConversationFileRewindPreviewResult,
  V4ConversationInputPredictionResult,
  V4ConversationPlansResult,
  V4ConversationWorkflowRunEventsResult,
  V4ConversationWorkflowRunArtifactDataResult,
  V4ConversationWorkflowRunArtifactReadResult,
  V4ConversationWorkflowRunArtifactsResult,
  V4ConversationWorkflowRunNodeResultResult,
  V4ConversationWorkflowRunWorkspaceResult,
  V4ConversationWorkflowRunsResult,
  V4ConversationRowsRangeResult,
  V4ConversationResyncResult,
  V4ConversationSubscribeResult,
  V4SessionsIndexSubscribeResult,
  V4WorkspaceConfigSubscribeResult,
  WorkspaceConfigTopicWireCandidate,
} from "@drora/shared/drora-protocol-v4";
import type {
  V4SessionDataMeasureResult,
  V4SessionDataParams,
  V4SessionDataPurgeResult,
} from "@drora/shared/drora-protocol-v4";
import { createServiceDescriptor } from "../descriptors.js";

export * from "./droraAgentPluginParams.js";
export * from "./droraAgentWorkflowParams.js";
export type { DroraAgentContextCompositionParams } from "#src/drora-agent/contextCompositionClient.js";
export type {
  DroraAgentPluginMentionItemsParams,
  DroraAgentPluginMentionItemsResult,
} from "#src/drora-agent/pluginHostQueriesClient.js";
import type {
  DroraAgentAddPluginMarketplaceParams,
  DroraAgentAutomationIdParams,
  DroraAgentCancelPluginOperationParams,
  DroraAgentConfigurePluginParams,
  DroraAgentResetPluginConfigParams,
  DroraAgentCreateAutomationParams,
  DroraAgentDeleteAutomationRunParams,
  DroraAgentDescribePluginParams,
  DroraAgentInstallPluginParams,
  DroraAgentListMcpServerStatusesParams,
  DroraAgentPluginViewParams,
  DroraAgentPluginReferenceCatalogParams,
  DroraAgentSkillReferenceCatalogParams,
  DroraAgentReadMcpResourceParams,
  DroraAgentReadMcpResourceForUiParams,
  DroraAgentListMcpResourcesForUiParams,
  DroraAgentAppToolCallForUiParams,
  DroraAgentAppToolInstanceForUiParams,
  DroraAgentRegisterAppToolsForUiParams,
  DroraAgentResolveAppToolCallForUiParams,
  DroraAgentMcpResourceSubscriptionForUiParams,
  DroraAgentCallMcpToolForUiParams,
  DroraAgentCancelMcpToolCallForUiParams,
  DroraAgentResolveSuggestedPluginReferenceParams,
  DroraAgentRemovePluginMarketplaceParams,
  DroraAgentRestoreBuiltinPluginParams,
  DroraAgentSetPluginEnabledParams,
  DroraAgentSetHostComponentsEnabledParams,
  DroraAgentSetWorkspacePluginTrustParams,
  DroraAgentSetAutomationEnabledParams,
  DroraAgentUninstallPluginParams,
  DroraAgentUpdatePluginMarketplaceParams,
  DroraAgentUpdatePluginParams,
  DroraAgentUpdateAutomationParams,
  DroraAgentValidatePluginParams,
  DroraAgentWorkspaceTarget,
} from "./droraAgentPluginParams.js";
import type {
  DroraAgentDeleteSavedWorkflowParams,
  DroraAgentFindSavedWorkflowForRunParams,
  DroraAgentGetSavedWorkflowParams,
  DroraAgentListSavedWorkflowRunsParams,
  DroraAgentListSavedWorkflowsParams,
  DroraAgentMoveSavedWorkflowParams,
  DroraAgentSaveSavedWorkflowFromRunParams,
  DroraAgentUpdateSavedWorkflowMetaParams,
} from "./droraAgentWorkflowParams.js";

export interface DroraAgentSessionTarget extends DroraAgentWorkspaceTarget {
  sessionId: string;
}

export interface DroraAgentResumeSessionParams extends DroraAgentSessionTarget {
  additionalDirectories?: string[];
  model?: ModelSelection;
  thoughtLevel?: string;
  mcpServers?: DroraAgentMcpServer[];
  // 冷恢复会重建 runtime，工具面隔离必须和 create 保持同一安全边界（CUA 只放行 drora-cua 工具、
  // 禁 Bash 等）。否则 resume 后模型可见工具面/执行权限会比创建时更宽。
  toolAllowlist?: string[];
  toolDenylist?: string[];
}

export interface DroraAgentInitializeResult {
  available: boolean;
  workspaceKey: string;
  protocolName?: string;
  protocolVersion?: number;
  transportKind?: "stdio" | "websocket";
  reason?: string;
  reasonCode?: "provider_not_ready";
}

export interface DroraAgentRunAutomationNowResult {
  status: "queued" | "duplicate";
}

export interface DroraAgentWorkspaceRuntimeIdentity {
  generation: number;
  identity: string;
  processId?: number;
  workspaceKey: string;
}

export const DRORA_AGENT_RUNTIME_UNAVAILABLE_CODE = "DRORA_AGENT_RUNTIME_UNAVAILABLE";

export type DroraAgentRuntimePolicy = "start-if-needed" | "existing-only";

export interface DroraAgentRuntimeLifecycleEvent extends DroraAgentWorkspaceTarget {
  workspaceKey: string;
  runtimeIdentity: DroraAgentWorkspaceRuntimeIdentity;
  state: "available" | "unavailable";
}

/**
 * runtime 进程意外退出（晚于同一进程的 unavailable，退出码已知）。只用于向用户说明原因；
 * 回合、子代理的收口由 CLI 投影在重连后给出，界面不据此改写会话状态。
 */
export interface DroraAgentRuntimeExitedEvent extends DroraAgentWorkspaceTarget {
  workspaceKey: string;
  runtimeIdentity: DroraAgentWorkspaceRuntimeIdentity;
  exitCode: number | null;
  signal: string | null;
  /** `native_out_of_memory`：Windows 0xE0000008，系统可提交内存耗尽。 */
  cause?: "native_out_of_memory";
  exitedAt: number;
}

export type DroraAgentCuaPermissionObservation = CuaPermissionObservation &
  DroraAgentWorkspaceTarget;

export interface DroraAgentCreateSessionParams extends DroraAgentWorkspaceTarget {
  projectId?: string | null;
  additionalDirectories?: string[];
  sessionId?: string;
  sessionTraceId?: TraceId;
  parentSessionId?: string;
  mode?: DroraSessionMode;
  model?: ModelSelection;
  persistence?: DroraSessionPersistence;
  thoughtLevel?: string;
  /** automation 执行会话关闭模型二次命名，保持首条用户 query 作为稳定标题。 */
  titleGenerationEnabled?: boolean;
  mcpServers?: DroraAgentMcpServer[];
  toolAllowlist?: string[];
  toolDenylist?: string[];
  importedHistory?: DroraSessionImportHistory;
}

export interface DroraAgentListSessionsParams extends DroraAgentWorkspaceTarget {
  sessionIds?: string[];
  runtimePolicy?: DroraAgentRuntimePolicy;
  limit?: number;
}

export interface DroraAgentListSessionSubagentsParams extends DroraAgentSessionTarget {
  endedCursor?: string;
  endedLimit?: number;
  /** 远程 workspace 的宿主连接身份；只用于选择现有 Host，不进入 CLI wire query。 */
  remoteSessionId?: string;
}

export interface DroraAgentAppUsageParams {
  range: AppUsageRange;
  timeZone?: string;
}

export interface DroraAgentTaskTokenUsageParams extends DroraAgentSessionTarget {}

export interface DroraAgentReadSessionParams extends DroraAgentSessionTarget {
  deliveryKind?: DroraDeliveryKind;
  messageLimit?: number;
  afterSeq?: number;
  /** 被动索引/观察者只能读取现有 runtime，禁止为了读快照拉起 session。 */
  runtimePolicy?: DroraAgentRuntimePolicy;
  /** "index" 仅供 task index：返回剥离大载荷的同结构 snapshot，禁止回写 UI 状态。 */
  contentProfile?: DroraSessionContentProfile;
}

export interface DroraAgentReadSessionMessagesParams extends DroraAgentSessionTarget {
  afterMessageId?: string;
  limit?: number;
  direction?: "forward" | "backward";
}

export interface DroraAgentReadSessionEventsParams extends DroraAgentSessionTarget {
  afterSeq?: number;
  limit?: number;
  /** App 后台状态读取只观察现有 CLI，不因 runtime 消失重启。 */
  runtimePolicy?: DroraAgentRuntimePolicy;
}

export type DroraAgentReadWorkspacePresentationParams = DroraAgentWorkspaceTarget;

export interface DroraAgentGrantWorkspaceHookTrustParams extends DroraAgentWorkspaceTarget {
  bundleDigest: string;
  hookDeclarationDigest: string;
}

export interface DroraAgentSendPromptParamsBase extends DroraAgentSessionTarget {
  modelSelection?: ModelSelection;
  modelSelectionBasis?: ModelSelection;
  modelExecution?: import("@drora/shared/drora-protocol-v4").CommandPayloadMap["sendText"]["modelExecution"];
  inputId?: string;
  queryId?: string;
  messageId?: string;
  sessionTraceId?: TraceId;
  content: string;
  attachments?: Record<string, unknown>[];
  /** provider-only 的当前 IAB 状态；UI/session persistence 仍使用 content 原文。 */
  browserAmbientContext?: DroraBrowserAmbientContext;
  clientMode?: DroraTaskClientMode;
  expectedRevision?: number;
  expectedProviderRevision?: string;
  runtimeProviderHeaders?: Record<string, string>;
  toolDenylist?: string[];
  /** Bot 来源 turn 的稳定回推地址；只在当前 turn 内供 CronCreate 读取。 */
  botDeliveryTarget?: DroraAutomationBotDeliveryTarget;
}

export type DroraAgentSendPromptParams = DroraAgentSendPromptParamsBase &
  DroraBackgroundTurnAttribution;

export interface DroraAgentCompactParams extends DroraAgentSessionTarget {
  inputId?: string;
  instructions?: string;
  expectedRevision?: number;
}

export interface DroraAgentGoalParams extends DroraAgentSessionTarget {
  inputId?: string;
  action: DroraSessionGoalAction;
  objective?: string;
  expectedRevision?: number;
}

export interface DroraAgentSetModelParams extends DroraAgentSessionTarget {
  model: ModelSelection;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface DroraAgentSetThoughtLevelParams extends DroraAgentSessionTarget {
  thoughtLevel?: string;
  expectedRevision?: number;
  persistAsWorkspaceLastUsed?: boolean;
}

export interface DroraAgentSetModeParams extends DroraAgentSessionTarget {
  mode: DroraSessionMode;
  expectedRevision?: number;
}

export interface DroraAgentGenerateWorkspaceTextParams extends DroraAgentWorkspaceTarget {
  selection: DroraWorkspaceGenerateTextParams["selection"];
  prompt?: string;
  messages?: DroraWorkspaceGenerateTextParams["messages"];
  tools?: DroraWorkspaceGenerateTextParams["tools"];
  querySource: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  /**
   * 协议层 RPC 超时。thinking 模型的长请求会超过协议 client 默认的
   * 3 分钟；调用方必须把自身 deadline 透传到这里，否则默认超时先触发、
   * 还会被 onRequestTimeout 误判 stale 杀进程。
   */
  requestTimeoutMs?: number;
}

export interface DroraAgentTestModelConnectivityParams extends DroraAgentWorkspaceTarget {
  selection: DroraProviderTestModelConnectivityParams["selection"];
  signal?: AbortSignal;
}

// 合并时曾混用 Agent 完整鉴权响应；UI 只能回传请求校验，账号鉴权必须由 Host 合成。
export type ProviderRuntimeHeadersUiResponse =
  | { headersApplied: true; runtimeProviderHeaders: Record<string, string>; errorMessage?: string }
  | { headersApplied: false; errorMessage?: string };

export interface DroraAgentRespondProviderRuntimeHeadersParams extends DroraAgentSessionTarget {
  requestId: string;
  response: ProviderRuntimeHeadersUiResponse;
}

export interface DroraAgentSessionRuntimePreferencesRequest extends DroraSessionRequestRuntimePreferencesParams {
  requestId: string;
}

export interface DroraAgentRespondSessionRuntimePreferencesParams {
  requestId: string;
  resolution:
    | { status: "resolved"; preferences: DroraSessionRuntimePreferencesResult }
    | { status: "failed"; message: string };
}

export interface DroraAgentSessionSubscribeParams extends DroraAgentSessionTarget {
  deliveryKind: DroraDeliveryKind;
  afterSeq?: number;
  includeSnapshot?: boolean;
  eventCoalescing?: {
    mode: "background-summary";
    intervalMs?: number;
  };
}

// ── v4 conversation 通道（竖切）──
// host 只做转发：subscribe/unsubscribe/command 透传给 CLI v4 gateway，
// v4/conversation/frame 通知按 workspace fan-out 给 renderer。

export interface DroraAgentConversationSubscribeParams extends DroraAgentSessionTarget {
  retryInitialization?: string;
  /** 水位不变量：仅当客户端真持有该时刻一致状态才允许带。 */
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
}

export interface DroraAgentConversationUnsubscribeParams extends DroraAgentWorkspaceTarget {
  subscriptionId: string;
  runtimePolicy?: DroraAgentRuntimePolicy;
}

export interface DroraAgentConversationResyncParams extends DroraAgentWorkspaceTarget {
  subscriptionId: string;
  base: { logEpoch: string; seq: number } | null;
  forceSnapshot?: boolean;
  runtimePolicy?: DroraAgentRuntimePolicy;
}

/** 行分页 query（rows/range）：按游标向上取一窗历史行。 */
export interface DroraAgentConversationRowsRangeParams extends DroraAgentSessionTarget {
  /** 取 rowId < beforeRowId 的行；缺省 = 从当前尾部向前。 */
  beforeRowId?: number;
  /** 1..rowsRangeMaxLimit（200）。 */
  limit: number;
  /**
   * 手机预加载：只读热会话。工作区 CLI 未运行、执行端不支持、会话不在内存都报
   * proto.sessionNotResident，不拉起进程、不冷恢复。
   */
  residency?: "resident-only";
}

/** 当前有效分支里的终态 ExitPlanMode 目录。 */
export type DroraAgentConversationPlansParams = DroraAgentSessionTarget;

/** 手机远控输入预测（ghost hint）；线格式见 docs/web-remote-control/mobile-input-prediction.md。 */
export interface DroraAgentConversationInputPredictionParams extends DroraAgentSessionTarget {
  /** 手机当前看到的会话 revision；参与 CLI 侧缓存键，回包据此丢弃过期结果。 */
  revision: number;
  /** 当前草稿；缺省/空 = 预测下一条输入，非空 = 续写草稿。 */
  draft?: string;
  /** 手机侧请求 id，原样回声，用于丢弃过期回包。 */
  requestId?: string;
}

/** workflow run 的事件日志分页（详情页审计面）；cursor = journal sequence。 */
export interface DroraAgentConversationWorkflowRunEventsParams extends DroraAgentSessionTarget {
  runId: string;
  afterSequence?: number;
  limit?: number;
}

/** dwf run 的枚举（重启后的发现查询）。 */
export interface DroraAgentConversationWorkflowRunsParams extends DroraAgentSessionTarget {
  limit?: number;
}

// ── dwf 用户面产物──
// ⚠ 术语：artifact = 脚本经 `artifact.*` 发布给**用户**看的产出（文件 / markdown / 预置看板），
// 不是 run 的顶层返回值（引擎内部对后者的同名叫法）。

/** 产物清单；UI 冷恢复与中枢详情的 durable 读法。 */
export interface DroraAgentConversationWorkflowRunArtifactsParams extends DroraAgentSessionTarget {
  runId: string;
}

/** 预置看板的取数面；cursor = journal sequence（严格大于）。 */
export interface DroraAgentConversationWorkflowRunArtifactDataParams extends DroraAgentSessionTarget {
  runId: string;
  artifactId: string;
  afterSequence?: number;
  limit?: number;
}

/** 内容产物的字节，一次一块（≤ 512 KiB，形状逐字照 attachmentRead）。 */
export interface DroraAgentConversationWorkflowRunArtifactReadParams extends DroraAgentSessionTarget {
  runId: string;
  artifactId: string;
  version: number;
  offset: number;
  limit: number;
}

// ── dwf 工作区 transcript──
/** 轻行清单：一个 run 的 files.* / git.* / world.run 行，不带正文。 */
export interface DroraAgentConversationWorkflowRunWorkspaceParams extends DroraAgentSessionTarget {
  runId: string;
}

/** 一个工作区节点的正文，按 maxBytes 保形有界化（缺省与上限在 CLI 网关侧）。 */
export interface DroraAgentConversationWorkflowRunNodeResultParams extends DroraAgentSessionTarget {
  runId: string;
  siteId: string;
  ordinal: number;
  maxBytes?: number;
}

export interface DroraAgentBackgroundBashOutputParams extends DroraAgentSessionTarget {
  workId: string;
}

export interface DroraAgentConversationFileChangesParams extends DroraAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

export interface DroraAgentConversationFileRewindPreviewParams extends DroraAgentSessionTarget {
  target: ConversationRowTarget;
  baseRevision: number;
  baseLogEpoch: string;
}

/**
 * Host 进程内的受管 worktree 服务发送命令时设置的标记。只有带此标记的命令可以携带
 * createSession.cwd / worktreeCreation 与 forkAssistant.targetCwd；Symbol 键无法经 RPC 序列化伪造。
 */
export const HOST_WORKTREE_COMMAND: unique symbol = Symbol("drora.hostWorktreeCommand");

export interface DroraAgentConversationCommandParams extends DroraAgentWorkspaceTarget {
  /** 仅 Host 消费；显式 NULL 表示全局任务，不向 CLI 发送项目概念。 */
  projectId?: string | null;
  envelope: CommandEnvelope;
  /** 只有 Host 进程内的受管 worktree 服务设置（见 HOST_WORKTREE_COMMAND）。 */
  [HOST_WORKTREE_COMMAND]?: true;
  /** 仅 host 内部用于 Browser Use runtime 边界，不进入 v4 wire envelope。 */
  clientMode?: DroraTaskClientMode;
}

export interface DroraAgentCommandsQueryParams extends DroraAgentWorkspaceTarget {
  clock?: true;
  commands: CommandKey[];
}

/** UI 不携带 connectionId；connection scope 以 trusted carrier 注入 wire identity。 */
export interface DroraAgentAttachmentBeginParams extends DroraAgentSessionTarget {
  uploadId: string;
  fileName: string;
  mime: string;
  totalBytes: number;
  totalChunks: number;
  checksum: string;
}

export interface DroraAgentAttachmentChunkParams extends DroraAgentSessionTarget {
  uploadId: string;
  chunkIndex: number;
  dataBase64: string;
}

export interface DroraAgentAttachmentTerminalParams extends DroraAgentSessionTarget {
  uploadId: string;
}

export interface DroraAgentAttachmentReadParams extends DroraAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
  offset: number;
  limit: number;
}

export interface DroraAgentConversationAttachmentReadParams extends DroraAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
  offset: number;
  limit: number;
}

export interface DroraAgentConversationAttachmentStatParams extends DroraAgentSessionTarget {
  ref: string;
  target: ConversationRowTarget;
  attachmentIndex: number;
}

export interface DroraAgentAttachmentPreviewSourceParams extends DroraAgentSessionTarget {
  ref: string;
  target?: ConversationRowTarget;
  attachmentIndex?: number;
}

/** host scope 内部 transport 控制面；connectionId 只能经 trusted carrier 注入。 */
export interface DroraAgentConnectionFlowParams extends DroraAgentWorkspaceTarget {
  state: V4ConnectionFlowState;
}

/** sessions-index：workspace 级列表订阅（无 sessionId 维度）。 */
export interface DroraAgentSessionsIndexSubscribeParams extends DroraAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  /**
   * 订阅者作用域后缀：CLI 侧重订阅替换按 (connectionId, topic) 判定，
   * host 进程内多个独立消费者（renderer 侧栏 / task-index syncer）订阅同一 topic 时
   * 必须用不同 connectionId，否则互相替换对方的订阅代际。缺省共享 host 连接 id。
   */
  subscriberScope?: string;
  /**
   * task-list 等被动观察者必须使用 existing-only；runtime 不存在时返回稳定 unavailable，
   * 禁止为了建立列表订阅而启动 Agent。缺省保持显式会话入口的旧行为。
   */
  runtimePolicy?: DroraAgentRuntimePolicy;
}

/** workspace-config：workspace 级配置目录订阅（config options + slash 目录）。 */
export interface DroraAgentWorkspaceConfigSubscribeParams extends DroraAgentWorkspaceTarget {
  base?: { logEpoch: string; seq: number };
  visibility?: "foreground" | "background";
  subscriberScope?: string;
  runtimePolicy?: DroraAgentRuntimePolicy;
}

/** Host 为 App 应答方绑定的本次配置；不扩展 Agent wire 协议。 */
export type DroraAgentProviderRuntimeHeadersRequest = DroraProviderRuntimeHeadersRequestParams & {
  requestVerificationConfig?: RequestVerificationConfig;
};

export type DroraAgentServiceEvent =
  | { type: "session.event"; event: DroraSessionEvent }
  | { type: "state.updated"; notification: DroraStateUpdatedNotification }
  | { type: "permission.request"; request: DroraPermissionRequestParams }
  | { type: "userInput.request"; request: DroraUserInputRequestParams }
  | {
      type: "userInput.response";
      requestId: string;
      response: DroraUserInputResponse;
    }
  | { type: "providerRuntimeHeaders.request"; request: DroraAgentProviderRuntimeHeadersRequest }
  | { type: "snapshot"; snapshot: DroraSessionStateSnapshot };

export interface DroraAgentAppRuntimePreferences {
  askUserQuestionAutoResolutionEnabled: boolean;
  modelIoFullRetentionEnabled?: boolean;
  pluginAutoRecommendationEnabled?: boolean;
}

export interface DroraAgentLocalRuntimeChildProcesses {
  pid: number;
  provider: string;
  workspacePath: string;
  lane?: string;
  children: DroraProcessChildProcess[];
}

export interface DroraAgentStorageStartupSnapshot {
  generation: number;
  state: DroraStorageStartupState | null;
}

export interface IDroraAgentService {
  /** 控制面不需要账号或模型，且不发送普通协议请求。 */
  prepareStorage(params: DroraAgentWorkspaceTarget): Promise<void>;
  getStorageStartupState(
    params: DroraAgentWorkspaceTarget,
  ): Promise<DroraAgentStorageStartupSnapshot | null>;
  onDynamicStorageStartupState(
    params: DroraAgentWorkspaceTarget,
  ): Event<DroraAgentStorageStartupSnapshot>;
  initialize(params: DroraAgentWorkspaceTarget): Promise<DroraAgentInitializeResult>;
  /**
   * 同步 App 全局运行时偏好到所有已活动 workspace；不得为此启动空闲 Agent。
   */
  syncAppRuntimePreferences(preferences: DroraAgentAppRuntimePreferences): Promise<void>;
  /**
   * 动态工作流用户选择变化的信号（docs/dynamic-workflow/launch.md「The user's choice」）：Host 重新计算
   * 生效模式并串行重发 workspace/updateDynamicWorkflowPolicy。有本机设置权威的 Host 以设置文件为准；
   * desktop-attached remote Host 以传入值为准（缺席 = 跟随服务端）。不得为此启动空闲 Agent。
   * Host 记下选择即返回，不等 CLI 应答；返回后重读的可用性快照已是新模式。
   */
  syncDynamicWorkflowUserMode(params: { mode?: DynamicWorkflowMode }): Promise<void>;
  getWorkspaceRuntimeIdentity(
    params: DroraAgentWorkspaceTarget,
  ): Promise<DroraAgentWorkspaceRuntimeIdentity>;
  createSession(params: DroraAgentCreateSessionParams): Promise<DroraSessionStateSnapshot>;
  resumeSession(params: DroraAgentResumeSessionParams): Promise<DroraSessionStateSnapshot>;
  listSessions(params: DroraAgentListSessionsParams): Promise<DroraSessionInfo[]>;
  listSessionSubagents(
    params: DroraAgentListSessionSubagentsParams,
  ): Promise<DroraSessionSubagentsResult>;
  getAppUsageStats(params: DroraAgentAppUsageParams): Promise<AppUsageSnapshot>;
  previewSessionDeletion?(params: V4SessionDeletionParams): Promise<V4SessionDeletionPreview>;
  /** 批量预检：按 workspace 分组，每组整批一次 CLI 扫描；结果按 items 顺序逐项返回。 */
  previewSessionDeletions?(
    params: V4SessionDeletionPreviewBatchParams,
  ): Promise<V4SessionDeletionPreviewBatchResult>;
  executeSessionDeletion?(params: V4SessionDeletionExecuteParams): Promise<V4SessionDeletionResult>;
  /** 项目数据删除前的测量：只读，用本机已有 runtime 或管理面进程，不为某个项目拉起 Agent。 */
  measureSessionData?(params: V4SessionDataParams): Promise<V4SessionDataMeasureResult>;
  /**
   * 彻底删除会话与目录记忆。workspace 已有 Agent 进程时交给它（它持有会话运行态，能判断运行中
   * 并释放已加载会话）；否则交给管理面进程。只用于本机。
   */
  purgeSessionData?(
    params: V4SessionDataParams & { workspace: DroraAgentWorkspaceTarget },
  ): Promise<V4SessionDataPurgeResult>;
  /** 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 worktreeCwd（只供 Host 进程内调用）。 */
  supportsWorktreeCwd?(target: DroraAgentWorkspaceTarget): Promise<boolean>;
  /**
   * 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 extensionInputSource（只供 Host 进程内调用）。
   * 代扩展发消息前必须确认；false 时调用方报 unavailable，不去掉来源后发送
   * （apps/drora-cli/docs/design/v2/conversation-input-source.md §7）。
   */
  supportsExtensionInputSource?(target: DroraAgentWorkspaceTarget): Promise<boolean>;
  /**
   * 该 workspace 的 CLI 是否在 runtime/capabilities 中声明 conversationQuoteComment。
   * renderer 据此决定是否提供选区“批注”入口；未实现（旧 Host / 远端）按不支持处理。
   */
  supportsConversationQuoteComment?(target: DroraAgentWorkspaceTarget): Promise<boolean>;
  getTaskTokenUsage(params: DroraAgentTaskTokenUsageParams): Promise<DroraTaskTokenUsageResult>;
  readSession(params: DroraAgentReadSessionParams): Promise<DroraSessionStateSnapshot>;
  readSessionMessages(
    params: DroraAgentReadSessionMessagesParams,
  ): Promise<DroraMessageWithParts[]>;
  readSessionDebug(params: DroraAgentSessionTarget): Promise<SessionDebugSnapshot>;
  readSessionEvents(params: DroraAgentReadSessionEventsParams): Promise<DroraSessionEvent[]>;
  readWorkspacePresentation(
    params: DroraAgentReadWorkspacePresentationParams,
  ): Promise<DroraWorkspacePresentation>;
  /** 无 task/session 的 Settings 预信任；Agent 会重新发现并校验 canonical snapshot。 */
  grantWorkspaceHookTrust(
    params: DroraAgentGrantWorkspaceHookTrustParams,
  ): Promise<DroraWorkspaceHookTrustGrantResult>;
  setWorkspaceMcpTrust(params: WorkspaceMcpTrustDecision): Promise<DroraWorkspaceMcpTrustResult>;
  listMcpServerStatuses(params: DroraAgentListMcpServerStatusesParams): Promise<DroraMcpListResult>;
  listPlugins(params: DroraAgentPluginViewParams): Promise<DroraPluginsListResult>;
  /**
   * Plugin 对话引用 catalog：session-scoped 只读投影。
   * 走 workspace 级 agent client（session 记录只存在于该进程），不走独立插件管理进程。
   */
  getPluginReferenceCatalog(
    params: DroraAgentPluginReferenceCatalogParams,
  ): Promise<DroraPluginsReferenceCatalogResult>;
  /** Composer Skill 引用 catalog；带 sessionId 时读取该 runtime 的冻结快照。 */
  getSkillReferenceCatalog(
    params: DroraAgentSkillReferenceCatalogParams,
  ): Promise<DroraSkillsReferenceCatalogResult>;
  /** 插件 UI：读取插件 MCP 的 `ui://` 资源；走 session 所在 workspace agent 进程。 */
  openMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPrepareSandboxParams & {
      accountContext?: string;
    },
  ): Promise<import("@drora/shared/mcp-apps").McpAppInstance>;
  validateMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<void>;
  recycleMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<boolean>;
  closeMcpUiInstance(
    params: import("../plugin-ui-bridge/contract.js").PluginUiPluginScope,
  ): Promise<void>;
  readMcpResource(params: DroraAgentReadMcpResourceParams): Promise<DroraMcpReadResourceResult>;
  /** 插件 UI：UI 发起的工具调用；复用既有权限审批，不产生 transcript row。 */
  sampleMcpApp(
    params: import("../plugin-ui-bridge/samplingContract.js").PluginUiSamplingParams,
  ): Promise<import("@drora/shared/mcp-apps").McpAppsSamplingResult>;
  cancelMcpAppSampling(
    params: import("../plugin-ui-bridge/samplingContract.js").PluginUiCancelSamplingParams,
  ): Promise<{ cancelled: boolean }>;
  callMcpToolForUi(params: DroraAgentCallMcpToolForUiParams): Promise<DroraMcpUiCallToolResult>;
  /** 插件 UI 取消带 callId 的进行中 UI 工具调用；agent 侧 abort 到 MCP client。 */
  cancelMcpToolCallForUi(
    params: DroraAgentCancelMcpToolCallForUiParams,
  ): Promise<DroraMcpUiCancelCallResult>;
  /** 插件 UI 页面发起的 `resources/read`，agent 侧限同插件服务器、8 MiB、mimeType 白名单。 */
  readMcpResourceForUi(
    params: DroraAgentReadMcpResourceForUiParams,
  ): Promise<DroraMcpUiReadResourceResult>;
  /** 插件 UI 页面发起的 resources/list、resources/templates/list、subscribe、unsubscribe 代理。 */
  listMcpResourcesForUi(
    params: DroraAgentListMcpResourcesForUiParams,
  ): Promise<DroraMcpUiListResourcesResult>;
  listMcpResourceTemplatesForUi(
    params: DroraAgentListMcpResourcesForUiParams,
  ): Promise<DroraMcpUiListResourceTemplatesResult>;
  subscribeMcpResourceForUi(params: DroraAgentMcpResourceSubscriptionForUiParams): Promise<void>;
  unsubscribeMcpResourceForUi(params: DroraAgentMcpResourceSubscriptionForUiParams): Promise<void>;
  /** App-Provided Tools：页面工具登记 / 注销与模型调用的认领 / 回传（信箱投递走 v4 live 增量）。 */
  registerAppToolsForUi(
    params: DroraAgentRegisterAppToolsForUiParams,
  ): Promise<DroraMcpUiRegisterAppToolsResult>;
  unregisterAppToolsForUi(
    params: DroraAgentAppToolInstanceForUiParams,
  ): Promise<DroraMcpUiUnregisterAppToolsResult>;
  claimAppToolCallForUi(
    params: DroraAgentAppToolCallForUiParams,
  ): Promise<DroraMcpUiAppToolAcceptedResult>;
  resolveAppToolCallForUi(
    params: DroraAgentResolveAppToolCallForUiParams,
  ): Promise<DroraMcpUiAppToolAcceptedResult>;
  /** 插件 UI 工作区级面板入口（已启用插件清单 `ui.surfaces[]`）。 */
  listPluginUiSurfaces(
    params: DroraAgentWorkspaceTarget,
  ): Promise<DroraPluginsListUiSurfacesResult>;
  // 已保存工作流的 GUI 中枢：workspace 级、无会话，每次调用现扫 `<cwd>/.drora/workflows/`。
  // 全局档传 `scope: "global"`：带 workspace 就用它当载体，不带则由 services 层自选本机载体运行时。
  listSavedWorkflows(params: DroraAgentListSavedWorkflowsParams): Promise<DroraWorkflowsListResult>;
  getSavedWorkflow(params: DroraAgentGetSavedWorkflowParams): Promise<DroraWorkflowsGetResult>;
  updateSavedWorkflowMeta(
    params: DroraAgentUpdateSavedWorkflowMetaParams,
  ): Promise<DroraWorkflowsUpdateMetaResult>;
  deleteSavedWorkflow(
    params: DroraAgentDeleteSavedWorkflowParams,
  ): Promise<DroraWorkflowsDeleteResult>;
  listSavedWorkflowRuns(
    params: DroraAgentListSavedWorkflowRunsParams,
  ): Promise<DroraWorkflowsRunsResult>;
  // 在项目档 / 全局档之间移动同名文件：
  // `workspace` 是载体（移到项目传目标项目、移到全局传源项目），`to` 是落点档；不覆盖已存在的目标。
  moveSavedWorkflow(params: DroraAgentMoveSavedWorkflowParams): Promise<DroraWorkflowsMoveResult>;
  // 完成卡的「直接保存」（docs/dynamic-workflow/transcript-and-notifications.md）：按 runId 从
  // journal 取这次 run 实际跑过的脚本落盘，不经模型回合。两者都必带 workspace（journal 在那里）。
  saveSavedWorkflowFromRun(
    params: DroraAgentSaveSavedWorkflowFromRunParams,
  ): Promise<DroraWorkflowsSaveResult>;
  /** 这次 run 对应哪个已保存工作流（推导，不记忆）；顺带回 run 的实参供「再次运行」预填。 */
  findSavedWorkflowForRun(
    params: DroraAgentFindSavedWorkflowForRunParams,
  ): Promise<DroraWorkflowsForRunResult>;
  resolveSuggestedPluginReference(
    params: DroraAgentResolveSuggestedPluginReferenceParams,
  ): Promise<import("@drora/shared").DroraPluginsResolveSuggestedReferenceResult>;
  /** 推荐项 Plugin 首次本地检查缺失后的 operation-scoped 刷新进度。 */
  onDynamicPluginOperationProgress(
    operationId: string,
  ): Event<DroraPluginOperationProgressNotification>;
  getPluginsOverview(params: DroraAgentPluginViewParams): Promise<DroraPluginsOverviewResult>;
  // Persona P0 无会话管理代理（spec §10、合同 §3/§4.1）：走本机 CLI 控制连接；
  // 控制域由 CLI 服务绑定，UI 先经 hello.capabilities.personaControlV1 判断再调用。
  getPersonaOverview(): Promise<DroraPersonaOverviewResult>;
  initializePersona(params: { mutationId: string }): Promise<DroraPersonaInitializeResult>;
  getPersonaCore(): Promise<DroraPersonaCoreResult>;
  updatePersonaCore(params: {
    expectedRevision: number;
    patch: Record<string, unknown>;
    mutationId: string;
  }): Promise<DroraPersonaCoreMutationResult>;
  resetPersonaCore(params: {
    expectedRevision: number;
    mutationId: string;
  }): Promise<DroraPersonaCoreMutationResult>;
  previewPersona(params: {
    draft: Record<string, unknown>;
    situationId?: string;
  }): Promise<DroraPersonaPreviewResult>;
  /** 独立应用状态查询（合同 §3）：随目标会话所在 CLI 连接代理；重启后 CLI 如实 not_available。 */
  getPersonaApplication(
    params: DroraAgentSessionTarget & { turnId: string },
  ): Promise<DroraPersonaGetApplicationResult>;
  // P1a 使用策略/交流默认/导出（合同 §1.2/§3/§4.2/§7）：同一本机 CLI 控制连接代理；
  // 错误码语义由 CLI 服务层给出，本层只透传。P1b（合同 §3）：autoLearn 是 L patch
  //（缺省＝保持当前值；关 U 的级联由 CLI 存储侧执行），allowLearningForKey 解除该键
  // 抑制，getPersonaLearningOverview 读侧概览。
  setPersonalPolicy(params: {
    expectedPolicyRevision: number;
    usePreferences: boolean;
    autoLearn?: boolean;
    mutationId: string;
  }): Promise<DroraPersonaSetPolicyResult>;
  savePreference(params: {
    key: string;
    value: string;
    expectedRevision: number;
    mutationId: string;
  }): Promise<DroraPersonaSavePreferenceResult>;
  forgetPreference(params: {
    key: string;
    expectedRevision: number;
    mutationId: string;
  }): Promise<DroraPersonaForgetPreferenceResult>;
  listPreferences(): Promise<DroraPersonaListPreferencesResult>;
  preparePersonaExport(): Promise<DroraPersonaPrepareExportResult>;
  /** P1b（合同 §3 allowLearningForKey）：解除该键自动学习抑制（generation++ 屏障）。 */
  allowLearningForKey(params: {
    key: string;
    expectedGeneration: number;
    mutationId: string;
  }): Promise<DroraPersonaAllowLearningResult>;
  /** P1b 读侧概览（persona/getPersonaLearningOverview）：策略事实/预算台账/来源定位/进程计数。 */
  getPersonaLearningOverview(): Promise<DroraPersonaGetLearningOverviewResult>;
  /**
   * 资源管理器：枚举本 Host 内全部本地 Agent 进程（含 plugin / mcp-status 泳道），
   * 并向每个存活 runtime 请求 `process/childProcesses`；单个 runtime 失败只让它的 children 为空。
   */
  collectLocalRuntimeChildProcesses(
    signal?: AbortSignal,
  ): Promise<DroraAgentLocalRuntimeChildProcesses[]>;
  addPluginMarketplace(
    params: DroraAgentAddPluginMarketplaceParams,
  ): Promise<DroraPluginsMarketplaceMutationResult>;
  removePluginMarketplace(
    params: DroraAgentRemovePluginMarketplaceParams,
  ): Promise<DroraPluginsMarketplaceMutationResult>;
  updatePluginMarketplace(
    params: DroraAgentUpdatePluginMarketplaceParams,
  ): Promise<DroraPluginsMarketplaceMutationResult>;
  installPlugin(params: DroraAgentInstallPluginParams): Promise<DroraPluginsInstallResult>;
  cancelPluginOperation(
    params: DroraAgentCancelPluginOperationParams,
  ): Promise<DroraPluginsCancelOperationResult>;
  uninstallPlugin(params: DroraAgentUninstallPluginParams): Promise<DroraPluginsUninstallResult>;
  updatePlugin(params: DroraAgentUpdatePluginParams): Promise<DroraPluginsInstallResult>;
  restoreBuiltinPlugin(
    params: DroraAgentRestoreBuiltinPluginParams,
  ): Promise<DroraPluginsRestoreBuiltinResult>;
  configurePlugin(params: DroraAgentConfigurePluginParams): Promise<DroraPluginsConfigureResult>;
  resetPluginConfig(
    params: DroraAgentResetPluginConfigParams,
  ): Promise<DroraPluginsConfigureResult>;
  validatePlugin(params: DroraAgentValidatePluginParams): Promise<DroraPluginsValidateResult>;
  describePlugin(params: DroraAgentDescribePluginParams): Promise<DroraPluginsDescribeResult>;
  setPluginEnabled(params: DroraAgentSetPluginEnabledParams): Promise<DroraPluginsSetEnabledResult>;
  setHostComponentsEnabled(
    params: DroraAgentSetHostComponentsEnabledParams,
  ): Promise<DroraPluginsSetHostComponentsEnabledResult>;
  setWorkspacePluginTrust(
    params: DroraAgentSetWorkspacePluginTrustParams,
  ): Promise<DroraPluginsWorkspaceTrustResult>;
  // ---- 定时任务(automation)管理 ----
  listAutomations(params: DroraAgentWorkspaceTarget): Promise<DroraAutomation[]>;
  listAllAutomations(): Promise<DroraAutomation[]>;
  createAutomation(params: DroraAgentCreateAutomationParams): Promise<DroraAutomation>;
  updateAutomation(params: DroraAgentUpdateAutomationParams): Promise<DroraAutomation | null>;
  deleteAutomation(params: DroraAgentAutomationIdParams): Promise<void>;
  setAutomationEnabled(params: DroraAgentSetAutomationEnabledParams): Promise<void>;
  restartAutomation(params: DroraAgentAutomationIdParams): Promise<void>;
  runAutomationNow(params: DroraAgentAutomationIdParams): Promise<DroraAgentRunAutomationNowResult>;
  listAutomationRuns(params: DroraAgentAutomationIdParams): Promise<DroraAutomationRun[]>;
  deleteAutomationRun(params: DroraAgentDeleteAutomationRunParams): Promise<void>;
  generateWorkspaceText(
    params: DroraAgentGenerateWorkspaceTextParams,
  ): Promise<DroraWorkspaceGenerateTextResult>;
  testModelConnectivity(
    params: DroraAgentTestModelConnectivityParams,
  ): Promise<DroraProviderTestModelConnectivityResult>;
  /**
   * @deprecated：send 主路径已收敛 v4 sendText 命令。仅剩两个消费点——
   * adapter 带附件输入回退（待附件命令面落地后移除）与 droraSessionService
   * pass-through；新代码禁止回用。
   */
  sendPrompt(params: DroraAgentSendPromptParams): Promise<DroraSessionSendResult>;
  compactSession(params: DroraAgentCompactParams): Promise<DroraSessionCompactResult>;
  goalSession(params: DroraAgentGoalParams): Promise<DroraSessionGoalResult>;
  closeSession(
    params: DroraAgentSessionTarget & { expectedPersistence?: "deferred" | "immediate" },
  ): Promise<boolean>;
  /**
   * 卸载 cwd 位于 directory 内的全部驻留会话（session/releaseUnderDirectory，docs/git/worktree.md §8.3）。
   * 会话选择与忙闲由 CLI 判断，任一会话忙时全部不卸载。只使用已存在的进程；没有进程时没有驻留会话。
   */
  releaseSessionsUnderDirectory?(
    params: DroraAgentWorkspaceTarget & { directory: string },
  ): Promise<{ released: string[]; busy: string[] }>;
  /**
   * 按 commandId 查询 CLI 对一条命令的裁决（commands/query）；Host 内部用于确认失败的会话命令
   * 是否实际执行（docs/git/worktree.md §3.5）。CLI 没有记录时返回 "unknown"。
   */
  queryCommandResult?(
    params: DroraAgentWorkspaceTarget & { key: CommandKey },
  ): Promise<CommandAck | "unknown">;
  setModel(params: DroraAgentSetModelParams): Promise<DroraSessionStateSnapshot>;
  setThoughtLevel(params: DroraAgentSetThoughtLevelParams): Promise<DroraSessionStateSnapshot>;
  setMode(params: DroraAgentSetModeParams): Promise<DroraSessionStateSnapshot>;
  respondProviderRuntimeHeaders(
    params: DroraAgentRespondProviderRuntimeHeadersParams,
  ): Promise<void>;
  respondSessionRuntimePreferences(
    params: DroraAgentRespondSessionRuntimePreferencesParams,
  ): Promise<void>;
  /**
   * v4 UI 的 Start Plan runtime-auth bridge 只需要本地 pending request 事件，
   * 不能为此额外打开旧 `session/subscribe`，否则会把旧 replay/continuous 读路径
   * 重新带回 v4 pane。
   */
  onDynamicProviderRuntimeHeadersRequest(
    params: DroraAgentSessionTarget,
  ): Event<DroraAgentProviderRuntimeHeadersRequest>;
  /**
   * Start Plan runtime headers 的 workspace 级订阅入口（生产应答方使用）。
   * Bug 原因（2026-08-16 web 远控卡死）：session 级入口只随桌面 pane 挂载订阅，
   * web 远控新建会话在桌面没有 pane、web 端无应答方，请求校验请求滞留 pending，
   * 任务永久「工作中」。桌面窗口用本入口为每个打开的 workspace tab 维持常驻应答方；
   * 订阅时先注册 live listener 再按 workspaceKey 前缀补投 pending，与 session 级同语义。
   */
  onDynamicWorkspaceProviderRuntimeHeadersRequest(
    params: DroraAgentWorkspaceTarget,
  ): Event<DroraAgentProviderRuntimeHeadersRequest>;
  /** 只投递本 workspace 的校验取消，不属于 conversation stream。 */
  onDynamicWorkspaceProviderRuntimeHeadersCancelled(
    params: DroraAgentWorkspaceTarget,
  ): Event<DroraProviderRuntimeHeadersCancelled>;
  onDynamicSessionRuntimePreferencesRequest(): Event<DroraAgentSessionRuntimePreferencesRequest>;
  /**
   * CLI 进程级资源样本，带 services 打的 lane 标签（CLI 自己不知道 lane）。
   * 使用 dynamic event 避免 RPC 服务在无人订阅时缓冲周期事件；
   * 该事件不属于 session/conversation continuous 或 replayable 状态。
   */
  onDynamicProcessResourceSample(): Event<AgentLaneResourceSample>;
  /** 插件启动超时的工作区提示；订阅时补投当前进程的降级事实。 */
  onDynamicPluginStartupDegraded(params: DroraAgentWorkspaceTarget): Event<void>;
  /** MCP 进程生命周期与低频内存事件，仅供可信 Host relay 上报 ARMS。 */
  /** 仅 trusted Host relay 订阅；手机统计不依赖 renderer 生命周期。 */
  onDynamicRemoteConversationTelemetry(): Event<RemoteConversationTelemetryEvent>;

  onDynamicMcpTelemetry(): Event<DroraMcpTelemetryEvent>;
  /** MCP 进程树资源事实，只供可信 Host 汇总上报。 */
  onDynamicMcpResourceSamples(): Event<DroraMcpResourceSample[]>;
  /** Bash 完成事实，仅可信 Host 资源旁路订阅。 */
  onDynamicToolExecResource(): Event<DroraToolExecResource>;
  /**
   * @deprecated 旧协议订阅面（session/subscribe + session/event + state.updated）。
   * task-index syncer 已迁 v4 sessions-index/workspace-config 帧；
   * 仅剩 droraTaskServiceAdapter.onDynamicTaskEvent（replayable 读路径）消费。
   * 写路径已收敛 v4 命令面；本订阅是读路径投影源。
   */
  onDynamicSessionEvent(params: DroraAgentSessionSubscribeParams): Event<DroraAgentServiceEvent>;
  // ── v4 conversation 通道（竖切）──
  /** RPC attachment 建立后先读取 host 可信 hello。 */
  helloConversationV4(): Promise<HelloMessage>;
  /** hello 校验后回送 clientHello；metadata 不能覆盖 connection mode/profile。 */
  initializeConversationV4(clientHello: ClientHello): Promise<void>;
  /** 仅供 trusted host relay/facade；terminal RPC caller 必须被 connection scope 拒绝。 */
  setConnectionFlowStateV4(params: DroraAgentConnectionFlowParams): Promise<void>;
  subscribeConversationV4(
    params: DroraAgentConversationSubscribeParams,
  ): Promise<V4ConversationSubscribeResult>;
  resyncConversationV4(
    params: DroraAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeConversationV4(params: DroraAgentConversationUnsubscribeParams): Promise<void>;
  /** rows/range 行分页 query（loadOlder 游标向上补历史）。 */
  conversationRowsRangeV4(
    params: DroraAgentConversationRowsRangeParams,
  ): Promise<V4ConversationRowsRangeResult>;
  conversationPlansV4(
    params: DroraAgentConversationPlansParams,
  ): Promise<V4ConversationPlansResult>;
  /** 输入预测：只读、无状态；Host 开关关闭 / 无运行时 / 失败一律回空结果，不抛错。 */
  conversationInputPredictionV4(
    params: DroraAgentConversationInputPredictionParams,
  ): Promise<V4ConversationInputPredictionResult>;
  /** workflow run 事件日志分页；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunEventsV4(
    params: DroraAgentConversationWorkflowRunEventsParams,
  ): Promise<V4ConversationWorkflowRunEventsResult>;
  /** workflow run 枚举；journal-backed 的重启后发现面。 */
  conversationWorkflowRunsV4(
    params: DroraAgentConversationWorkflowRunsParams,
  ): Promise<V4ConversationWorkflowRunsResult>;
  /** workflow run 的用户面产物清单；与 plans 同族（只读、无状态、超时重发安全）。 */
  conversationWorkflowRunArtifactsV4(
    params: DroraAgentConversationWorkflowRunArtifactsParams,
  ): Promise<V4ConversationWorkflowRunArtifactsResult>;
  /** 预置看板的条目分页；hook 以 itemCount 变化为信号增量拉取。 */
  conversationWorkflowRunArtifactDataV4(
    params: DroraAgentConversationWorkflowRunArtifactDataParams,
  ): Promise<V4ConversationWorkflowRunArtifactDataResult>;
  /** 内容产物的字节，一次一块；授权在 CLI 侧（journal 行才是取字节的依据）。 */
  conversationWorkflowRunArtifactReadV4(
    params: DroraAgentConversationWorkflowRunArtifactReadParams,
  ): Promise<V4ConversationWorkflowRunArtifactReadResult>;
  /** dwf 工作区 transcript 的清单。 */
  conversationWorkflowRunWorkspaceV4(
    params: DroraAgentConversationWorkflowRunWorkspaceParams,
  ): Promise<V4ConversationWorkflowRunWorkspaceResult>;
  /** 一个工作区节点的有界正文。 */
  conversationWorkflowRunNodeResultV4(
    params: DroraAgentConversationWorkflowRunNodeResultParams,
  ): Promise<V4ConversationWorkflowRunNodeResultResult>;
  backgroundBashOutputV4(
    params: DroraAgentBackgroundBashOutputParams,
  ): Promise<BackgroundBashOutputResult>;
  conversationFileChangesV4(
    params: DroraAgentConversationFileChangesParams,
  ): Promise<V4ConversationFileChangesResult>;
  conversationFileRewindPreviewV4(
    params: DroraAgentConversationFileRewindPreviewParams,
  ): Promise<V4ConversationFileRewindPreviewResult>;
  sendConversationCommandV4(params: DroraAgentConversationCommandParams): Promise<CommandAck>;
  queryConversationCommandsV4(params: DroraAgentCommandsQueryParams): Promise<CommandsQueryResult>;
  attachmentBeginV4(params: DroraAgentAttachmentBeginParams): Promise<V4AttachmentBeginResult>;
  attachmentChunkV4(params: DroraAgentAttachmentChunkParams): Promise<V4AttachmentChunkResult>;
  attachmentCommitV4(params: DroraAgentAttachmentTerminalParams): Promise<V4AttachmentCommitResult>;
  attachmentAbortV4(params: DroraAgentAttachmentTerminalParams): Promise<void>;
  /** Desktop local 已发送视频 source query；远端与 Web 返回 chunked。 */
  attachmentPreviewSourceV4(
    params: DroraAgentAttachmentPreviewSourceParams,
  ): Promise<V4AttachmentPreviewSourceResult>;
  /** 已发送 image/video 只读分块查询；connection scope 注入可信 workspace 连接。 */
  attachmentReadV4(params: DroraAgentAttachmentReadParams): Promise<V4AttachmentReadResult>;
  /** Share 读取 userInput 附件，允许 text/plain 等非媒体类型。 */
  conversationAttachmentReadV4(
    params: DroraAgentConversationAttachmentReadParams,
  ): Promise<V4ConversationAttachmentReadResult>;
  /** Share 选择阶段只读 userInput 附件元数据，不读取完整内容。 */
  conversationAttachmentStatV4(
    params: DroraAgentConversationAttachmentStatParams,
  ): Promise<V4ConversationAttachmentStatResult>;
  getSessionLifecycle(
    params: DroraAgentSessionTarget,
  ): Promise<import("@drora/shared").SessionLifecycleSnapshot | null>;
  ensureSessionReady(params: DroraAgentSessionTarget): Promise<void>;
  stopSessionRuntime(params: DroraAgentSessionTarget): Promise<void>;
  restartSessionRuntime(params: DroraAgentSessionTarget): Promise<void>;
  /** 独立于可被释放的 conversation publisher 的生命周期事实。 */
  onDynamicSessionLifecycle(
    params: DroraAgentWorkspaceTarget,
  ): Event<import("@drora/shared").SessionLifecycleSnapshot>;
  /** workspace 级下行帧流（v4/conversation/frame），renderer 侧按 topic 自行路由。 */
  onDynamicConversationFrame(
    params: DroraAgentWorkspaceTarget,
  ): Event<ConversationTopicWireCandidate>;
  /** workspace 级 live telemetry 事实；connection facade 仅向可信 desktop-continuous 下游暴露。 */
  onDynamicLocalTtftFacts(
    params: DroraAgentWorkspaceTarget,
  ): Event<import("@drora/shared").LocalTtftFacts>;
  onDynamicConversationTelemetryFact(
    params: DroraAgentWorkspaceTarget,
  ): Event<ConversationTelemetryInput>;
  /**
   * context 组成（apps/drora-cli/docs/design/v2/model/context-composition.md §3.6）。
   * existing-only：工作区没有运行中的 CLI、会话不在内存、旧 CLI（method-not-found）都返回 null，不启动 CLI。
   */
  getContextComposition?(
    params: DroraAgentContextCompositionParams,
  ): Promise<ContextComposition | null>;
  // 注意：读本插件 user 层设置（含敏感值）的 readPluginUserOptions 故意不在本接口上。本服务整个
  // DroraAgent 频道经 RPC 暴露（桌面 Renderer；手机远控 allowlist 也含它），挂在这里就会被任意客户端调到。
  // Window Host 经 node.ts 的 getPluginUserOptionsReader(services) 在进程内取得（见 pluginHostQueriesClient.ts）。
  /**
   * 输入框 `@` 面板 `tool` target 的候选项（docs/plugins/extension-host.md §16.6）。existing-only：
   * 没有运行中的 CLI 抛 runtime-unavailable；会话不在 CLI 内存抛 -32004；其他失败的 `data.code` 是
   * `plugin_mention_*`。工具调用走会话的 MCP App 授权链，首次可能在会话里等待用户审批。
   * 旧 CLI（method-not-found）→ `{ supported: false }`。不设计取消，调用方只采用最新一次结果。
   */
  getPluginMentionItems?(
    params: DroraAgentPluginMentionItemsParams,
  ): Promise<DroraAgentPluginMentionItemsResult>;
  /** context 组成变更：只带修订号，live-only；收到后按需调 getContextComposition。 */
  onDynamicContextCompositionChanged?(
    target: DroraAgentWorkspaceTarget,
  ): Event<ContextCompositionChangedEvent>;
  /**
   * 模型请求指标（docs/monitoring/conversation-telemetry-v4.md「模型请求指标」）：每个完成的请求一条，
   * 带 usage 与首内容时间；按 querySource 区分主轮与旁路。旧 CLI 不发。
   */
  onDynamicModelRequestMetrics?(target: DroraAgentWorkspaceTarget): Event<ModelRequestMetricsFact>;
  /** Host 消费驻留 CLI 的闲时生命周期；不参与聊天快照恢复。 */
  onDynamicOffPeakLifecycle(
    params: DroraAgentWorkspaceTarget,
  ): Event<import("@drora/shared").OffPeakLifecycleNotification>;
  controlOffPeakExecutionV4(
    params: DroraAgentWorkspaceTarget & { control: import("@drora/shared").OffPeakControlParams },
  ): Promise<import("@drora/shared").OffPeakControlResult>;
  /** 当前窗口全部本地 live task 的 CUA 权限观察；历史、远程与 replayable 不在此事件面。 */
  onDynamicCuaPermissionObservation(): Event<DroraAgentCuaPermissionObservation>;
  /** 本地桌面窗口创建插件页面，不依赖 conversation 订阅。 */
  onDynamicPluginUiToolResult(): Event<
    PluginUiToolResultNotification & { workspacePath: string; workspaceIdentity?: string }
  >;
  /** 只读 CLI 持久事实；不恢复会话运行实例。旧远端可以不提供此能力。 */
  reconcileSessionsIndexV4?(
    params: DroraAgentWorkspaceTarget & { sessionIds: string[] },
  ): Promise<SessionsIndexReconcileResult>;
  // ── M5 sessions-index 通道（列表活性）──
  subscribeSessionsIndexV4(
    params: DroraAgentSessionsIndexSubscribeParams,
  ): Promise<V4SessionsIndexSubscribeResult>;
  resyncSessionsIndexV4(
    params: DroraAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeSessionsIndexV4(params: DroraAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 sessions-index 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicSessionsIndexFrame(
    params: DroraAgentWorkspaceTarget,
  ): Event<SessionsIndexTopicWireCandidate>;
  // ── workspace-config 通道（配置目录活性；task-index syncer 消费）──
  subscribeWorkspaceConfigV4(
    params: DroraAgentWorkspaceConfigSubscribeParams,
  ): Promise<V4WorkspaceConfigSubscribeResult>;
  resyncWorkspaceConfigV4(
    params: DroraAgentConversationResyncParams,
  ): Promise<V4ConversationResyncResult>;
  unsubscribeWorkspaceConfigV4(params: DroraAgentConversationUnsubscribeParams): Promise<void>;
  /** workspace 级 workspace-config 下行帧流（与 conversation 同一通知，按 topic 前缀分流）。 */
  onDynamicWorkspaceConfigFrame(
    params: DroraAgentWorkspaceTarget,
  ): Event<WorkspaceConfigTopicWireCandidate>;
  /**
   * （CLI 重连重订）：agent 进程换代通知（超时回收/崩溃后重新拉起）。
   * v4 订阅活在 CLI 进程内存，进程换代即失效；订阅方（task-index syncer 等）
   * 收到后必须对该 workspaceKey 重发 subscribe，否则帧流静默中断。
   */
  onAgentRuntimeRestarted(listener: (event: { workspaceKey: string }) => void): IDisposable;
  /**
   * Agent client 在 service 内完成登记后发布 available，当前 client 关闭后发布 unavailable。
   * 这是被动 observer attach/detach 的唯一生命周期信号，不表达用户使用租约。
   */
  onAgentRuntimeLifecycle?: (
    listener: (event: DroraAgentRuntimeLifecycleEvent) => void,
  ) => IDisposable;
  /** 当前 runtime 进程意外退出；界面据此提示原因并提供重新连接。 */
  onAgentRuntimeExited?: (listener: (event: DroraAgentRuntimeExitedEvent) => void) => IDisposable;
  /** 当前 desktop-local CUA turn 是否仍在执行，用于 Helper recovery 避免中途回收 Agent。 */
  hasActiveCuaOperationTurn(): boolean;
  disposeWorkspace(
    params: DroraAgentWorkspaceTarget & { releasePreparation?: boolean },
  ): Promise<void>;
  disposeAll(): void;
}

export const IDroraAgentService = createServiceDescriptor<IDroraAgentService>(
  ServiceChannels.DroraAgent,
);
