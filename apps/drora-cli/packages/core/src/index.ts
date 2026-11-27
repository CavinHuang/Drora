// ============================================================
// Core package exports
// ============================================================

// Agent components
export * from "./agent/index.js";

// Context Builder
export * from "./context/index.js";

// Compact helpers
export * from "./compact/index.js";

// Memory paths
export { resolveProjectMemoryRoot } from "./memory/project-root.js";

// Tool components
export { ToolScheduler, defaultToolScheduler, READ_ONLY_TOOLS } from "./tool/scheduler.js";
export type { ToolSchedule, ToolScheduleItem, ToolDependency } from "./tool/scheduler.js";
export { createToolRegistry, ToolRegistry, ToolRegistryImpl } from "./tool/registry.js";
export { createToolExecutor, ToolExecutor, ToolExecutorImpl } from "./tool/executor.js";
export { builtInTools, registerBuiltInTools } from "./tool/handlers/index.js";
export {
  supportsBackgroundTaskWaiter,
  supportsBashBackgroundLifecycle,
  type BackgroundTaskWaiterExecutionPort,
  type BashBackgroundLifecycleExecutionPort,
} from "./tool/handlers/bash-background-lifecycle.js";
// dwf driver 的 submit profile 运行时守卫要把 typed 声明换回通用声明。
export {
  createSubmitResultToolEntry,
  submitResultToolEntry,
} from "./tool/handlers/submit-result.js";
// 已保存工作流的 store / codec：GUI 中枢的协议处理器住在
// bootstrap，但解析器与序列化器只能有一份——写侧与读侧各自演化的症状是「刚保存的 workflow
// 列不出来」，所以从这里导出而不是让 bootstrap 再抄一份。
export {
  SAVED_WORKFLOW_SENTINEL,
  findSavedWorkflowShadowing,
  listSavedWorkflows,
  moveSavedWorkflow,
  parseSavedWorkflow,
  resolveSavedWorkflow,
  saveSavedWorkflow,
  savedWorkflowExists,
  savedWorkflowFileName,
  savedWorkflowPath,
  savedWorkflowRoot,
  savedWorkflowRoots,
  serializeSavedWorkflow,
  validateWorkflowArgs,
} from "./tool/handlers/saved-workflows/index.js";
// 同一个类型检查器（docs/dynamic-workflow/launch.md「`SaveWorkflow`」）：GUI 从一次 run 直接
// 保存时走的也必须是它——「存得下来却跑不起来」是这个特性最难解释的一种坏掉方式，而两个入口
// 各编译一次就是它的标准产地。
export { analyzeScript } from "./tool/handlers/workflow-script-analysis.js";
// 草稿铸名规则只此一份（docs/dynamic-workflow/launch.md「The draft after a fill」）：bootstrap 的 run
// service 经注入拿它给启动时没写成草稿的 run 在补全时补铸一份，而不是把 slug / `-2` / `wx` 再抄一遍。
export {
  writeWorkflowDraft,
  type WriteWorkflowDraftInput,
} from "./tool/handlers/workflow-drafts.js";
export type {
  ResolvedSavedWorkflow,
  SavedWorkflowListResult,
  SavedWorkflowMoveResult,
  SavedWorkflowParseErrorReason,
  SavedWorkflowParseResult,
  SavedWorkflowResolveFailure,
  SavedWorkflowResolveResult,
  SavedWorkflowRoot,
  SavedWorkflowRootsOptions,
  WorkflowArgsValidation,
} from "./tool/handlers/saved-workflows/index.js";
export {
  DEFAULT_BASH_MAX_TIMEOUT_MS,
  DEFAULT_BASH_TIMEOUT_MS,
  DEFAULT_BASH_TIMEOUT_POLICY,
  resolveBashTimeoutMs,
  resolveBashTimeoutPolicy,
} from "./tool/bash-timeout-policy.js";
export type { BashTimeoutPolicy } from "./tool/bash-timeout-policy.js";
export type {
  ToolMetadata,
  ToolHandler,
  ToolExecutionContext,
  ToolEntry,
  ToolExecutionResult,
  ToolResultSerialization,
  ToolBatchResult,
  ExecutableToolCall,
  ToolBatchEvent,
} from "./tool/types.js";

// Hooks
export * from "./hooks/index.js";

// MCP components
export * from "./mcp/index.js";

// Plugin 对话引用（@ Plugin capability hint）
export * from "./plugin-reference/index.js";

// Node REPL/browser-use plugin runtime primitives
export { NodeReplSession } from "./repl/node-repl-session.js";
export type {
  NodeReplCuaAppIdentity,
  NodeReplImage,
  NodeReplRequestMeta,
  NodeReplRunResult,
  NodeReplStructuredResult,
  NodeReplSessionOptions,
} from "./repl/node-repl-session.js";
export { setupBrowserRuntime } from "./browser-client/index.js";
export type { BrowserClientTransport } from "./browser-client/index.js";

// Subagent components
export * from "./subagent/index.js";

// Runtime task components
export * from "./runtime-task/index.js";

// Workflow components
export * from "./workflow/definition.js";
export * from "./workflow/expert.js";
export * from "./workflow/lifecycle.js";
export * from "./workflow/scheduler.js";

// Permission components
export {
  DenyPermissionBroker,
  ManualPermissionBroker,
  PermissionService,
  createDenyPermissionBroker,
  createManualPermissionBroker,
  defaultPermissionConfig,
} from "./permission/index.js";
export type {
  ManualPermissionBrokerOptions,
  PermissionBehavior,
  PermissionContext,
  PermissionDecisionResult,
  PermissionToolCapability,
} from "./permission/index.js";
export type { PermissionConfig } from "./permission/index.js";

// Runtime
export { AgentRuntime } from "./runtime.js";
export { createExternalTurnFaultError } from "./runtime/helpers/turn-errors.js";
export { repairPersistedRemoteSessionPaths } from "./runtime/helpers/persisted-remote-session-path-repair.js";
// 「按值把一段转录复制进另一个会话」的克隆器。fork 之外的第二个消费者是 dwf 的 amend-resume
// 转录截断（bootstrap 的 workflow-actor-transcript.ts）：同一个动作——新会话用本地 id 续写，
// parentID / part 内嵌锚点随之重映射。导出而不是让它再写一份，是因为漏掉任何一处重映射的症状
// （悬空 parentID、指向父会话的锚点）离成因都很远。
export { cloneMessageForFork, clonePartForFork } from "./runtime/helpers/steering.js";
// context 组成：bootstrap 的 v4 contextComposition 处理器消费查询结果类型。
export type {
  ContextCompositionChangeListener,
  ContextCompositionChangeReason,
  ContextCompositionMeasurement,
  ContextCompositionQuery,
} from "./runtime/context-composition/index.js";
// 手机远控输入预测：bootstrap 的 v4 inputPrediction 处理器直接消费这些纯函数。
export {
  decideInputPrediction,
  generateInputPredictionCandidates,
  normalizeInputPredictionDraft,
  inputPredictionMinTurns,
  INPUT_PREDICTION_QUERY_SOURCE,
} from "./runtime/methods/input-prediction-sidecar.js";
export type {
  InputPredictionCandidate,
  InputPredictionModelCall,
  InputPredictionOutcome,
  InputPredictionTurnContext,
} from "./runtime/methods/input-prediction-sidecar.js";
export type {
  ChildClientPortsContext,
  ClientFacingPorts,
} from "./runtime/helpers/child-client-ports.js";
export type {
  ActiveTurnInfo,
  AgentRuntimeConfig,
  AgentRuntimeDeps,
  ConversationRewindResult,
  EditPendingInputOptions,
  EditPendingInputResult,
  ExecuteTurnOptions,
  LockPendingInputEditResult,
  McpStartupPolicy,
  ModelExecutionContext,
  PromptAdmissionOptions,
  PromptAdmissionReceipt,
  ProviderRuntimeHeadersPort,
  ResumeSessionOptions,
  ResumeSessionResult,
  StartSavedWorkflowRunResult,
  StableConversationForkTargetCwd,
  AmendWorkflowRunSettingsInput,
  AmendWorkflowRunSettingsResult,
  TurnResult,
  WorkspaceGenerateTextInput,
  WorkspaceGenerateTextResult,
  WorkspaceForkResult,
  WorkspaceCheckpointSummary,
  WorkspaceFileRewindApplyResult,
  WorkspaceFileRewindPreview,
  WorkspaceRewindRestoredFile,
  WorkspaceRewindResult,
  RuntimeFactory,
} from "./runtime.js";

// Output helpers
export { color, formatJson, supportsColor } from "./output.js";

// Environment helpers
export { getRuntimeInfo } from "./environment.js";
export type { RuntimeInfo } from "./environment.js";

export type {
  Logger,
  LoggerFactory,
  LogContext,
  LogEntry,
  SessionEvent,
  SessionEventSink,
} from "@drora/contracts";
export { LogLevel, SessionEventType } from "@drora/contracts";

// Agents Team（specs/agents-team.md；v2 组装根集中制——bootstrap 经这些入口装配，上游镜像文件零编辑）
export { TeamHub } from "./team/hub.js";
export { readTeamHistoryPage } from "./team/history.js";
export { createTeamMemberPort } from "./team/member-port.js";
export {
  createTeamCollabToolEntries,
  createTeamLeadToolEntries,
  createTeamManagerToolEntries,
} from "./team/team-tools.js";
// 2026-10-21 缺口8（spec §14）：成员消息 sink（subagent_reply_steer 禁令承载），测试直连断言 presentation。
export { createTeamMemberMessageSink } from "./team/member-sink.js";
export { MEMBER_STEER_PRESENTATION } from "./team/message-format.js";
export { teamPortError } from "./team/errors.js";
export { TEAM_KERNEL_LIMITS } from "./team/types.js";
export type { TeamInternalLimits, TeamMailboxEntry } from "./team/types.js";
// PR-2.3a：hub 内部态 → v4 wire 投影的纯函数（bootstrap 投影桥经此消费；β 帧装配挂 PR-2.3b）。
export {
  DEFAULT_TEAM_PROJECTION_LIMITS,
  mailboxTailWindowOf,
  projectTeam,
  trimBoardTasks,
} from "./team/projection.js";
export type {
  TeamProjectionArtifactsInput,
  TeamProjectionLimits,
  TeamProjectionMailboxInput,
  TeamProjectionMemberInput,
  TeamProjectionRecordInput,
  TeamProjectionTaskInput,
} from "./team/projection.js";
// M3 PR-3.1：journal 持久化与 lead resume 恢复（install.ts 经这些入口接线 journal 通道）。
// TEAM_MAILBOX_ENTRY_TYPE/readPersistedMailboxEntries：§21 A13 B 案冷恢复对账读取面
//（写入方 bootstrap install persistMailboxEntry，读取方 install 冷恢复建态后对账）。
export {
  createTeamJournalSessionStoreSink,
  parseTeamJournalEntries,
  readPersistedMailboxEntries,
  readTeamJournalEvents,
  replayTeamJournal,
  restoreAgentsTeamFromJournal,
  taskJournalFactOf,
  TEAM_JOURNAL_ENTRY_TYPE,
  TEAM_MAILBOX_ENTRY_TYPE,
} from "./team/journal.js";
export type {
  TeamJournalEvent,
  TeamJournalEventDraft,
  TeamJournalPayload,
  TeamJournalReplayResult,
  TeamJournalRestoreOutcome,
  TeamJournalSessionStoreSink,
  TeamJournalTaskFact,
  TeamJournalWriter,
} from "./team/journal.js";
export type { AgentRuntimeInternal } from "./runtime/internal.js";

export { normalizeGenUiInput } from "./agent/message-history.js";
