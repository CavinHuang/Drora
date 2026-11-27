import { resolve } from "node:path";
import { resolveWorkspaceHookTrustIdentityForWorkspace } from "@drora/adapters/config";
import type { SessionId } from "@drora/contracts";
import {
  sessionLifecycleActivationParamsSchema,
  sessionLifecycleParamsSchema,
  sessionLifecycleSnapshotSchema,
  type DroraWorkspaceRef,
} from "@drora/shared";
import { querySessionDebug } from "./session-debug.js";
import { offPeakControlParamsSchema, offPeakControlResultSchema } from "@drora/shared";
import { getConversationContextComposition } from "./context-composition/index.js";
import { createNodeNetworkCapture } from "@drora/shared/node";
import {
  PERSONA_PROTOCOL_CAPABILITY_CONTROL_V1,
  networkCaptureControlSchema,
  droraProtocolNotifications,
} from "@drora/shared";
import {
  droraPluginsCancelOperationParamsSchema,
  droraProtocolMethods,
  droraRuntimeCapabilitiesParamsSchema,
  droraWorkspaceCancelGenerateTextParamsSchema,
  droraWorkspaceHookTrustGrantParamsSchema,
} from "@drora/shared";
import type { BrowserControlPort } from "@drora/contracts";
import type {
  McpElicitationRequest,
  McpElicitationResult,
  McpServerNotification,
} from "@drora/contracts";
import { requestMcpElicitation } from "./interaction-broker.js";
import { InMemoryWorkspaceHookPolicyProvider } from "@drora/core";
import {
  V4_METHODS,
  V4_NOTIFICATIONS,
  parseConversationTopic,
  parseSessionsIndexTopic,
  parseWorkspaceConfigTopic,
} from "@drora/shared/drora-protocol-v4";
import type {
  DroraProtocolError,
  DroraProtocolMessage,
  DroraProtocolMethod,
  DroraProtocolNotification,
  DroraProtocolRequest,
  DroraProtocolRequestId,
  DroraProtocolResponse,
} from "@drora/shared";
import {
  cancelBackgroundTask,
  allowLearningForKeyOp,
  closeSession,
  releaseSessionsUnderDirectory,
  compactSession,
  createSession,
  forkSession,
  generateWorkspaceText,
  getPersonaApplicationOp,
  getPersonaCoreOp,
  getPersonaLearningOverviewOp,
  getPersonaOverviewOp,
  forgetPreferenceOp,
  goalSession,
  getTaskTokenUsage,
  getUsageStats,
  initializePersonaOp,
  listPreferencesOp,
  listSessions,
  listSessionSubagents,
  preparePersonaExportOp,
  previewPersonaOp,
  readEvents,
  readMessages,
  readSession,
  resetPersonaCoreOp,
  resumeSession,
  savePreferenceOp,
  sendPrompt,
  setMode,
  setModel,
  setPersonalPolicyOp,
  setThoughtLevel,
  stopSession,
  subscribeSession,
  updatePersonaCoreOp,
} from "./server-operations.js";
import { listChildProcesses } from "./process-child-processes.js";
import { ProtocolRuntimeResources } from "./runtime-resources.js";
import {
  ConversationInputPredictionHandler,
  createInputPredictionSessionLoader,
} from "./input-prediction-handler.js";
import {
  readWorkspacePresentation,
  testProviderModelConnectivity,
} from "./workspace-model-runtime.js";
import {
  addPluginMarketplace,
  configurePlugin,
  describePlugin,
  getPluginsOverview,
  installPlugin,
  listPlugins,
  removePluginMarketplace,
  resetPluginConfig,
  restoreBuiltinPlugin,
  setHostComponentsEnabled,
  setPluginEnabled,
  setPluginWorkspaceTrust,
  uninstallPlugin,
  updatePlugin,
  updatePluginMarketplace,
  validatePlugin,
} from "./plugins.js";
import {
  getPluginReferenceCatalog,
  resolveSuggestedPluginReference,
} from "./plugin-reference-catalog.js";
import { getSkillReferenceCatalog } from "./skill-reference-catalog.js";
import { readPluginUserOptions } from "./plugin-user-options.js";
import { getPluginMentionItems } from "./plugin-mention-items.js";
import {
  deleteSavedWorkflowOp,
  getSavedWorkflowOp,
  listSavedWorkflowRunsOp,
  listSavedWorkflowsOp,
  moveSavedWorkflowOp,
  updateSavedWorkflowMetaOp,
} from "./saved-workflows.js";
import { findSavedWorkflowForRunOp, saveSavedWorkflowFromRunOp } from "./saved-workflows-run.js";
import { listMcpServers, setWorkspaceMcpTrust } from "./mcp.js";
import {
  callMcpUiTool,
  sampleMcpUi,
  cancelMcpUiSampling,
  cancelMcpUiToolCall,
  listMcpUiResourceTemplates,
  listMcpUiResources,
  claimMcpUiAppToolCall,
  registerMcpUiAppTools,
  resolveMcpUiAppToolCall,
  unregisterMcpUiAppTools,
  readMcpUiResource,
  readMcpUiResourceForUi,
  routeMcpServerNotification,
  subscribeMcpUiResource,
  unsubscribeMcpUiResource,
} from "./mcp-ui/index.js";
import { listPluginUiSurfaces } from "./plugin-ui-surfaces.js";
import { updateInteractionPreferences } from "./interaction-preferences.js";
import { refreshProviderRegistry, updateAccountProviderConfig } from "./account-provider-config.js";
import { updateModelIoPreferences } from "./model-io-preferences.js";
import { updateOffPeakToolPolicy } from "./off-peak-tool-policy.js";
import { updateDynamicWorkflowPolicy } from "./dynamic-workflow-policy.js";
import { grantWorkspaceHookTrustForProtocol } from "./workspace-hook-trust.js";
import {
  V4InteractionRegistry,
  resolveV4InteractionRegistryOptionsFromEnv,
} from "../drora-protocol-v4/interaction-registry.js";
import { createConversationV4Gateway } from "./v4-bridge.js";
import {
  createSessionResidentPoolHost,
  getSessionLifecycle,
  shutdownSessionRuntime,
} from "./session-residency.js";
import {
  measureSessionData,
  purgeSessionData,
  previewSessionDeletion,
  previewSessionDeletions,
  executeSessionDeletion,
} from "./session-data/index.js";
import {
  DEFAULT_SESSION_RESIDENT_HIGH_WATER_COUNT,
  SessionResidentPool,
} from "./session-resident-pool.js";
import { createProtocolBrowserControlBroker } from "./browser-control-broker.js";
import {
  createProtocolLogger,
  isErrorResponse,
  isNotification,
  isRequest,
  isResponse,
  PROTOCOL_CLIENT_REQUEST_ERROR_CODES,
  ProtocolRequestError,
  type ParamsSchema,
  parseParams,
  toProtocolError,
  type DroraProtocolClientRequestOptions,
  type DroraProtocolAgentDependencies,
  type DroraProtocolAgentServerContext,
  type DroraProtocolSessionRecord,
} from "./server-types.js";
import { createInMemorySessionEventStore } from "@drora/contracts";

export type { DroraProtocolAgentDependencies, DroraProtocolSessionRecord };

import { closeMcpUiInstance, openMcpUiInstance, validateMcpUiInstance } from "./mcp-ui/index.js";
const PLUGIN_PREPARATION_MUTATION_METHODS = new Set<string>([
  droraProtocolMethods.pluginsSetEnabled,
  droraProtocolMethods.pluginsInstall,
  droraProtocolMethods.pluginsUninstall,
  droraProtocolMethods.pluginsUpdate,
  droraProtocolMethods.pluginsRestoreBuiltin,
  droraProtocolMethods.pluginsConfigure,
  droraProtocolMethods.pluginsMarketplaceAdd,
  droraProtocolMethods.pluginsMarketplaceRemove,
  droraProtocolMethods.pluginsMarketplaceUpdate,
]);

const MAX_CLIENT_REQUEST_REANNOUNCE_INTERVAL_MS = 10_000;

type DroraProtocolOutboundMessage = DroraProtocolNotification | DroraProtocolRequest;

/**
 * Trust store 落盘后各 session 的 coordinator
 * 内存镜像（仅创建时 load）不会自动更新，已信任 Hook 继续被拒、banner pendingCount
 * 停留旧值。pretrust 授权成功后按 workspaceKey 通知所有匹配的活跃 session 重载。
 * 独立导出为纯调度函数（不触网、不发事件），便于回归测试直接构造 sessions Map。
 */
export async function notifyWorkspaceHookTrustGrantSessions(input: {
  grantedWorkspace?: DroraWorkspaceRef;
  sessions: Map<string, DroraProtocolSessionRecord>;
}): Promise<void> {
  if (!input.grantedWorkspace) return;
  // Trust record 按 Trust identity 共享（D23）：源仓库授予后，同进程内它的受管 worktree
  // session 也必须重载；按 workspaceKey 过滤会漏掉 worktree。跨进程的通知由 Host 负责。
  const trustIdentityOf = (workspace: DroraWorkspaceRef) =>
    resolveWorkspaceHookTrustIdentityForWorkspace({
      workspacePath: resolve(workspace.workspacePath),
      ...(workspace.workspaceIdentity?.trim()
        ? { workspaceIdentity: workspace.workspaceIdentity.trim() }
        : {}),
    });
  const granted = await trustIdentityOf(input.grantedWorkspace);
  const records = [...input.sessions.values()];
  const identities = await Promise.all(records.map((record) => trustIdentityOf(record.workspace)));
  await Promise.all(
    records
      .filter((_record, index) => identities[index] === granted)
      .map((record) => record.app.reloadWorkspaceHookTrust()),
  );
}

function collectResidencySessionIds(params: unknown): string[] {
  if (!params || typeof params !== "object") return [];
  const candidate = params as {
    commands?: unknown;
    sessionId?: unknown;
    topic?: unknown;
  };
  const sessionIds = new Set<string>();
  if (typeof candidate.sessionId === "string" && candidate.sessionId.length > 0) {
    sessionIds.add(candidate.sessionId);
  }
  if (typeof candidate.topic === "string") {
    const topicSessionId = parseConversationTopic(candidate.topic);
    if (topicSessionId) sessionIds.add(topicSessionId);
  }
  if (Array.isArray(candidate.commands)) {
    for (const command of candidate.commands) {
      if (!command || typeof command !== "object") continue;
      const sessionId = (command as { sessionId?: unknown }).sessionId;
      if (typeof sessionId === "string" && sessionId.length > 0) {
        sessionIds.add(sessionId);
      }
    }
  }
  return [...sessionIds];
}

function getPluginOperationId(params: unknown): string | undefined {
  if (!params || typeof params !== "object") return undefined;
  const operationId = (params as { operationId?: unknown }).operationId;
  return typeof operationId === "string" && operationId.trim().length > 0
    ? operationId.trim()
    : undefined;
}

function getOperationId(params: unknown): string | undefined {
  if (!params || typeof params !== "object") return undefined;
  const operationId = (params as { operationId?: unknown }).operationId;
  return typeof operationId === "string" && operationId.trim().length > 0
    ? operationId.trim()
    : undefined;
}

export interface DroraProtocolPostResponseBatch {
  readonly messages: readonly DroraProtocolOutboundMessage[];
  commit(): boolean;
}

interface PendingClientRequest<T> {
  method: string;
  reject: (error: Error) => void;
  resolve: (value: T) => void;
  resultSchema: ParamsSchema<T>;
  requestKeys: Set<string>;
  signal?: AbortSignal;
  timeout?: ReturnType<typeof setTimeout>;
  reannounceTimer?: ReturnType<typeof setTimeout>;
  abortHandler?: () => void;
}

export class DroraProtocolAgentServer {
  private readonly networkCapture = createNodeNetworkCapture("cli", (batch) => {
    this.messageSink?.({
      method: droraProtocolNotifications.processNetworkRequests,
      params: batch,
    });
  });
  private readonly runtimeResources: ProtocolRuntimeResources;
  private shutdownPromise?: Promise<void>;
  readonly browserControlPort: BrowserControlPort;
  /**
   * 官方 MCP 身份头端口所需的最小上下文。
   * MCP 连接池的构造早于 server，需要在 server 就绪后回填闭包持有的引用——
   * 与 v4Gateway 同样的构造顺序收口方式。只暴露 requestClient，不外泄整个 context。
   */
  /** MCP server 发起的 elicitation/create → 用户提问。 */
  requestMcpElicitation(
    request: McpElicitationRequest,
    options?: { signal?: AbortSignal },
  ): Promise<McpElicitationResult> {
    return requestMcpElicitation(this.context, request, options);
  }

  /** MCP server 通知 → 会话 live 事件 / agent 日志。 */
  handleMcpNotification(notification: McpServerNotification): void {
    routeMcpServerNotification(this.context, notification);
  }

  get officialMcpAuthRequestContext(): Pick<DroraProtocolAgentServerContext, "requestClient"> {
    return this.context;
  }

  private messageSink?: (message: DroraProtocolOutboundMessage) => void;
  private clientDisconnectError?: Error;
  private readonly context: DroraProtocolAgentServerContext;
  private readonly logger;
  private readonly pendingClientRequests = new Map<string, PendingClientRequest<unknown>>();
  private readonly pluginOperationControllers = new Map<string, AbortController>();
  private readonly workspaceGenerateTextControllers = new Map<string, AbortController>();
  private readonly inputPrediction: ConversationInputPredictionHandler;
  /**
   * subscribe initial frame 按 JSON-RPC request id 隔离。connection 必须先 take，
   * 再写 response line，最后按数组顺序写 notification，不能靠 microtask 猜时序。
   */
  private readonly postResponseOutbox = new Map<
    DroraProtocolRequestId,
    DroraProtocolPostResponseBatch
  >();
  private nextClientRequestId = 1;

  constructor(deps: DroraProtocolAgentDependencies) {
    this.runtimeResources = new ProtocolRuntimeResources((options) =>
      deps.createDroraApp({
        ...options,
        ...(deps.pluginPreparation ? { pluginPreparation: deps.pluginPreparation } : {}),
        ...(deps.pluginDiscovery ? { pluginDiscovery: deps.pluginDiscovery } : {}),
      }),
    );
    const resolvedDeps = {
      ...deps,
      createDroraApp: this.runtimeResources.create,
      // 默认 turn 窗口保留策略。
      createSessionEventStore:
        deps.createSessionEventStore ?? (() => createInMemorySessionEventStore()),
      workspaceHookPolicyProvider:
        deps.workspaceHookPolicyProvider ?? new InMemoryWorkspaceHookPolicyProvider(),
    };
    this.logger = createProtocolLogger(resolvedDeps);
    this.context = {
      assertServing: () => this.runtimeResources.assertServing(),
      deps: resolvedDeps,
      logger: this.logger,
      appRuntimePreferences: {
        askUserQuestionAutoResolutionEnabled: true,
        modelIoFullRetentionEnabled: false,
        offPeakToolEnabled: false,
        // 动态工作流灰度门 fail-closed：Host 必须显式 workspace/updateDynamicWorkflowPolicy
        // 才开启。
        dynamicWorkflowEnabled: false,
      },
      notify: (notification) => this.messageSink?.(notification),
      requestClient: (method, params, resultSchema, options) =>
        this.requestClient(method, params, resultSchema, options),
      sessions: new Map<string, DroraProtocolSessionRecord>(),
      // 交互应答登记表（broker 反向请求 × v4 resolveInteraction 命令的汇合点）。
      v4Interactions: new V4InteractionRegistry(
        resolveV4InteractionRegistryOptionsFromEnv(deps.env ?? process.env),
      ),
    };
    // v4 通道：gateway 闭包持有 context 做帧出口与命令副作用，构造完立即挂回。
    this.context.v4Gateway = createConversationV4Gateway(this.context);
    this.inputPrediction = new ConversationInputPredictionHandler({
      loadSession: createInputPredictionSessionLoader({
        sessions: this.context.sessions,
        sessionStore: resolvedDeps.sessionStore,
      }),
      logger: this.logger,
    });
    this.browserControlPort = createProtocolBrowserControlBroker(this.context);
    const sessionResidentTargetCount =
      deps.sessionResidentPoolOptions?.targetCount ?? deps.sessionResidentTargetCount;
    const sessionResidentHighWaterCount =
      deps.sessionResidentPoolOptions?.highWaterCount ??
      (sessionResidentTargetCount === undefined
        ? undefined
        : Math.max(DEFAULT_SESSION_RESIDENT_HIGH_WATER_COUNT, sessionResidentTargetCount));
    // 单 CLI resident session 池：协议 request release 主动收敛，资源 sampler 只作兜底。
    this.context.sessionResidentPool = new SessionResidentPool(
      createSessionResidentPoolHost(this.context),
      {
        ...deps.sessionResidentPoolOptions,
        // legacy target 曾同时覆盖 high/low，导致迟滞窗口塌为 0；只覆盖 low。
        // 仅配置 target 且超过默认 high 时抬升隐式 high，显式非法组合仍由 pool 拒绝。
        highWaterCount: sessionResidentHighWaterCount,
        targetCount: sessionResidentTargetCount,
      },
    );
  }

  /** 低频 sampler 兜底入口；正常收敛由每个协议 request 的 operation lease 释放触发。 */
  rebalanceResidentSessions(): void {
    this.context.sessionResidentPool?.rebalance();
  }

  /**
   * 借同一 60s 节拍做 event store 的时间兜底淘汰：
   * subagent 子 session 只有一个 turn，等不到下一个 turn_started，只能按时间清。返回淘汰条数。
   */
  pruneSessionEventStores(nowMs: number = Date.now()): number {
    let evicted = 0;
    for (const record of this.context.sessions.values()) {
      evicted += record.eventStore.pruneTransientEvents?.(nowMs) ?? 0;
    }
    return evicted;
  }

  /** 同一 60s 节拍：释放已终态、无订阅者、无 record 的 detached subagent child publisher。 */
  pruneDetachedChildPublishers(nowMs: number = Date.now()): number {
    return this.context.v4Gateway?.pruneDetachedChildPublishers(nowMs) ?? 0;
  }

  /**
   * 内存诊断计数器；完整事件统计沿用 60s 周期，不触碰 session 状态。
   * getStats 会扫描历史事件，15s 分配诊断必须跳过，避免长对话因采集增加 CPU 开销。
   */
  collectMemoryDiagnostics(options?: { includeEventStats?: boolean }): Record<string, number> {
    const counters: Record<string, number> = {
      sessions: this.context.sessions.size,
    };
    if (options?.includeEventStats !== false) {
      counters.eventRows = 0;
      counters.eventEvicted = 0;
      counters.eventTransientRetained = 0;
      for (const record of this.context.sessions.values()) {
        const stats = record.eventStore.getStats?.();
        counters.eventRows += stats?.events ?? 0;
        counters.eventEvicted += stats?.evictedEvents ?? 0;
        counters.eventTransientRetained += stats?.retainedTransient ?? 0;
      }
    }
    const v4 = this.context.v4Gateway?.collectMemoryDiagnostics();
    if (v4) {
      for (const [key, value] of Object.entries(v4)) {
        counters[`v4.${key}`] = value;
      }
    }
    return counters;
  }

  setNotificationSink(sink: (message: DroraProtocolOutboundMessage) => void): void {
    this.runtimeResources.assertServing();
    this.clientDisconnectError = undefined;
    this.messageSink = sink;
  }

  disconnectClient(error: Error): void {
    this.networkCapture.setCaptureId(null);
    this.clientDisconnectError = error;
    // 连接关闭后反向请求已不可能收到响应，必须先结束 pending，
    // 否则正在物化 Session 的 handler 会阻塞 connection 的关闭流程。
    const pendingRequests = new Set(this.pendingClientRequests.values());
    for (const pending of pendingRequests) {
      this.cleanupClientRequest(pending);
      pending.reject(error);
    }
    // Bug 原因：Server Core 被 SIGKILL 后，Agent 的 stdin 虽然收到 EOF，但连接关闭
    // 只拒绝了反向请求，没有打断已经进入 Bash/工具循环的前台执行。transport 会继续
    // 等待该请求自然结束，旧 Agent 因而成为 PPID 1 的孤儿并在新 Core generation 之外
    // 继续写文件。协议 owner 消失就是本进程全部前台执行的终止边界，必须同步取消。
    for (const record of this.context.sessions.values()) {
      try {
        record.app.runtime.stopActiveForegroundExecution?.({
          reason: "Drora Protocol owner disconnected",
        });
      } catch (cause) {
        this.logger?.warn("Failed to stop foreground execution after protocol disconnect", {
          errorType: cause instanceof Error ? cause.name : typeof cause,
          sessionId: record.app.sessionId,
        });
      }
      record.activeAbortController?.abort(error);
    }
    for (const controller of this.workspaceGenerateTextControllers.values()) {
      controller.abort(error);
    }
    this.workspaceGenerateTextControllers.clear();
    this.inputPrediction.dispose(error);
    for (const controller of this.pluginOperationControllers.values()) {
      controller.abort(error);
    }
    this.pluginOperationControllers.clear();
  }

  /** 进程资源关闭，不使用会删除产品会话/发布 session.removed 的 session/close。 */
  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    // abort listener 可以同步重入；在通知任何 owner 前先占有同一个关闭结果。
    const shutdown = Promise.withResolvers<void>();
    this.shutdownPromise = shutdown.promise;
    const closingResources = this.runtimeResources.close();
    const closingSessions: Promise<void>[] = [];
    const error = new Error("Drora Protocol runtime stopping");
    this.disconnectClient(error);
    this.messageSink = undefined;
    this.clearPostResponseMessages();
    for (const controller of this.pluginOperationControllers.values()) controller.abort(error);
    for (const controller of this.workspaceGenerateTextControllers.values())
      controller.abort(error);
    for (const record of this.context.sessions.values()) {
      record.activeAbortController?.abort(error);
      if (getSessionLifecycle(this.context).isReady(record.app.sessionId)) {
        closingSessions.push(shutdownSessionRuntime(this.context, record.app.sessionId));
        continue;
      }
      try {
        record.unsubscribe?.();
      } catch {
        this.logger?.warn("Session unsubscribe failed during protocol shutdown", {
          event: "drora_protocol.session.unsubscribe.failed",
        });
      }
    }
    void Promise.allSettled([closingResources, ...closingSessions]).then((results) => {
      const errors = results.flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      );
      if (errors.length)
        shutdown.reject(new AggregateError(errors, "Protocol runtime shutdown failed"));
      else shutdown.resolve();
    });
    return this.shutdownPromise;
  }

  /** app drain 有界结束后释放投影；即使某个 app.close 挂起也必须执行。 */
  disposeProjections(): void {
    this.context.v4Gateway?.dispose();
    this.context.sessions.clear();
  }

  /** 一次性取走某 request 的 post-response messages；重复 take 返回空数组。 */
  takePostResponseMessages(requestId: DroraProtocolRequestId): DroraProtocolOutboundMessage[] {
    const batch = this.takePostResponseBatch(requestId);
    batch?.commit();
    return [...(batch?.messages ?? [])];
  }

  /** production NDJSON 取完整 batch；只有全部 write 成功后才调 commit。 */
  takePostResponseBatch(requestId: DroraProtocolRequestId): DroraProtocolPostResponseBatch | null {
    const batch = this.postResponseOutbox.get(requestId) ?? null;
    this.postResponseOutbox.delete(requestId);
    return batch;
  }

  /** connection close / server dispose 时释放尚未写出的 initial frame 引用。 */
  clearPostResponseMessages(): void {
    this.postResponseOutbox.clear();
  }

  async handleMessage(
    message: DroraProtocolMessage,
  ): Promise<DroraProtocolError | DroraProtocolResponse | undefined> {
    this.runtimeResources.assertServing();
    if (isResponse(message)) {
      this.resolveClientRequest(message.id, message.result);
      return undefined;
    }
    if (isErrorResponse(message)) {
      this.rejectClientRequest(
        message.id,
        new ProtocolRequestError(message.error.code, message.error.message, message.error.data),
      );
      return undefined;
    }
    if (isRequest(message)) {
      return await this.handleRequest(message);
    }
    if (isNotification(message)) {
      if (message.method === droraProtocolMethods.processNetworkCapture) {
        const control = networkCaptureControlSchema.safeParse(message.params);
        if (control.success) this.networkCapture.setCaptureId(control.data.captureId);
        return undefined;
      }
      this.logger?.debug("Drora Protocol notification ignored", {
        event: "drora_protocol.notification.ignored",
        method: message.method,
        module: "bootstrap.drora_protocol",
      });
    }
    return undefined;
  }

  private async handleRequest(
    request: DroraProtocolRequest,
  ): Promise<DroraProtocolError | DroraProtocolResponse> {
    // request id 可在前一请求完成后复用；新请求不能继承未消费的旧 outbox。
    this.postResponseOutbox.delete(request.id);
    let releaseResidencyOperation: (() => void) | undefined;
    const deletionRequest =
      request.method === V4_METHODS.sessionDeletionPreview ||
      request.method === V4_METHODS.sessionDeletionPreviewBatch ||
      request.method === V4_METHODS.sessionDeletionExecute;
    const requestSessionIds = deletionRequest ? [] : collectResidencySessionIds(request.params);
    const requestCounts = (this.context.sessionRequestCounts ??= new Map<string, number>());
    // 运行态还未进入 busy 的异步请求也必须阻止删除，避免确认期间恢复与删除交错。
    for (const id of requestSessionIds) requestCounts.set(id, (requestCounts.get(id) ?? 0) + 1);
    const changesPlugins = PLUGIN_PREPARATION_MUTATION_METHODS.has(request.method);
    // 变更前仍按源元数据校验；只在完成后失效，避免一次写入反复打断并发读。
    try {
      // subscribe hydration、workspace 配置与 resume 都可能跨 await。若只看
      // session 当前状态，sampler 会在 handler 持有旧 record 时把它关闭。进程级 lease
      // 覆盖整个 request；能识别的 sessionIds 额外用于冷恢复闸门与 LRU touch。
      const lifecycleQuery = request.method === droraProtocolMethods.sessionLifecycleGetState;
      const lifecycleMutation =
        request.method === droraProtocolMethods.sessionLifecycleEnsureReady ||
        request.method === droraProtocolMethods.sessionLifecycleStop ||
        request.method === droraProtocolMethods.sessionLifecycleRestart;
      // 查询不能续期或触发回收。生命周期变更使用进程 lease，按 session 的互斥由 owner 管理。
      const sessionIds = lifecycleMutation ? [] : collectResidencySessionIds(request.params);
      if (!lifecycleQuery) {
        // 若先一步取得自动重载资格，新请求等新实例就绪才获取租约，不能在旧 Inbox 留下输入。
        for (const id of sessionIds) {
          const flight = this.context.sessionLifecycle?.idleRestartInProgress(id);
          if (flight) await flight;
        }
        releaseResidencyOperation =
          await this.context.sessionResidentPool?.acquireOperation(sessionIds);
      }
      if (!deletionRequest)
        for (const id of collectResidencySessionIds(request.params))
          await this.context.deps.sessionStore?.assertSessionNotDeleting?.(id as SessionId);
      const result = await this.dispatchRequest(request);
      return this.ok(request.id, result);
    } catch (error) {
      this.postResponseOutbox.delete(request.id);
      const protocolError = toProtocolError(error);
      return this.fail(request.id, protocolError.code, protocolError.message, protocolError.data);
    } finally {
      if (changesPlugins) {
        this.context.deps?.pluginPreparation?.invalidate();
        this.context.deps?.pluginDiscovery?.invalidate?.();
      }
      releaseResidencyOperation?.();
      for (const id of requestSessionIds) {
        const remaining = (requestCounts.get(id) ?? 1) - 1;
        if (remaining) requestCounts.set(id, remaining);
        else requestCounts.delete(id);
      }
    }
  }

  private async dispatchRequest(request: DroraProtocolRequest) {
    switch (request.method) {
      // ── v4 conversation 通道（竖切，与旧 session/* 并存）──
      case V4_METHODS.connectionFlow: {
        this.requireV4Gateway().setConnectionFlowState(request.params);
        return {};
      }
      case V4_METHODS.conversationSubscribe: {
        // 同一 subscribe 方法按 topic 前缀分派：
        // sessions-index/* → 列表订阅；workspace-config/* → 配置目录订阅；否则 conversation。
        const gateway = this.requireV4Gateway();
        const topic = (request.params as { topic?: unknown } | null)?.topic;
        let dispatch;
        if (typeof topic === "string" && parseSessionsIndexTopic(topic) !== null) {
          dispatch = await gateway.subscribeSessionsIndexReserved(request.params);
        } else if (typeof topic === "string" && parseWorkspaceConfigTopic(topic) !== null) {
          dispatch = await gateway.subscribeWorkspaceConfigReserved(request.params);
        } else {
          dispatch = await gateway.subscribeReserved(request.params);
        }
        if (dispatch.initialWires.length > 0) {
          this.postResponseOutbox.set(request.id, {
            messages: dispatch.initialWires.map((wire) => ({
              method: V4_NOTIFICATIONS.conversationFrame,
              params: wire,
            })),
            commit: dispatch.commit,
          });
        }
        return { ack: dispatch.ack };
      }
      case V4_METHODS.conversationResync: {
        // same-sub recovery 与 subscribe 共用确定性 post-response outbox；公共
        // response 仍 strict ACK-only，physical recovery 只能在 ACK line 后发送。
        const dispatch = this.requireV4Gateway().resyncReserved(request.params);
        if (dispatch.initialWires.length > 0) {
          this.postResponseOutbox.set(request.id, {
            messages: dispatch.initialWires.map((wire) => ({
              method: V4_NOTIFICATIONS.conversationFrame,
              params: wire,
            })),
            commit: dispatch.commit,
          });
        }
        return { ack: dispatch.ack };
      }
      case V4_METHODS.conversationUnsubscribe: {
        // topic + subscriptionId + connectionId 精确命中唯一 publisher；禁止按裸
        // subId 对 conversation/sessions-index/workspace-config 广撒网。
        this.requireV4Gateway().unsubscribe(request.params);
        return {};
      }
      // ── 行分页 query（独立分支，便于与帧分派改动合并）──
      case V4_METHODS.conversationRowsRange:
        return await this.requireV4Gateway().rowsRange(request.params);
      // 手机输入预测：只读、无状态；同会话新请求替代旧请求。
      case V4_METHODS.conversationInputPrediction:
        return await this.inputPrediction.handle(request.params);
      case V4_METHODS.conversationPlans:
        return await this.requireV4Gateway().plans(request.params);
      case V4_METHODS.backgroundBashOutput:
        return await this.requireV4Gateway().backgroundBashOutput(request.params);
      case V4_METHODS.offPeakControl: {
        const params = offPeakControlParamsSchema.parse(request.params);
        const record = this.context.sessions.get(params.sessionId);
        // 生命周期只存在于驻留 runtime；换票不能恢复冷会话或重放原始输入。
        return offPeakControlResultSchema.parse(
          record ? await record.app.runtime.controlOffPeakExecution(params) : { accepted: false },
        );
      }
      case V4_METHODS.conversationFileChanges:
        return await this.requireV4Gateway().fileChanges(request.params);
      case V4_METHODS.conversationFileRewindPreview:
        return await this.requireV4Gateway().fileRewindPreview(request.params);
      // workflow run 事件日志分页（只读、无状态、超时重发安全；新方法天然偏斜安全）。
      case V4_METHODS.conversationWorkflowRunEvents:
        return await this.requireV4Gateway().workflowRunEvents(request.params);
      // dwf run 枚举（重启后的发现查询）。
      case V4_METHODS.conversationWorkflowRuns:
        return await this.requireV4Gateway().workflowRuns(request.params);
      // dwf 用户面产物的三个读面。同族：只读、无状态、
      // 超时重发安全；ArtifactRead 的授权在宿主端口侧，网关只校参数与分块。
      case V4_METHODS.conversationWorkflowRunArtifacts:
        return await this.requireV4Gateway().workflowRunArtifacts(request.params);
      case V4_METHODS.conversationWorkflowRunArtifactData:
        return await this.requireV4Gateway().workflowRunArtifactData(request.params);
      case V4_METHODS.conversationWorkflowRunArtifactRead:
        return await this.requireV4Gateway().workflowRunArtifactRead(request.params);
      // dwf 工作区 transcript 的两个读面。同族。
      case V4_METHODS.conversationWorkflowRunWorkspace:
        return await this.requireV4Gateway().workflowRunWorkspace(request.params);
      case V4_METHODS.conversationWorkflowRunNodeResult:
        return await this.requireV4Gateway().workflowRunNodeResult(request.params);
      // 附件只能走小 RPC transaction，禁止 full-data attachment/put 单行。
      case V4_METHODS.attachmentBegin:
        return await this.requireV4Gateway().attachmentBegin(request.params);
      case V4_METHODS.attachmentChunk:
        return await this.requireV4Gateway().attachmentChunk(request.params);
      case V4_METHODS.attachmentCommit:
        return await this.requireV4Gateway().attachmentCommit(request.params);
      case V4_METHODS.attachmentAbort:
        await this.requireV4Gateway().attachmentAbort(request.params);
        return {};
      case V4_METHODS.attachmentRead:
        return await this.requireV4Gateway().attachmentRead(request.params);
      case V4_METHODS.conversationAttachmentRead:
        return await this.requireV4Gateway().conversationAttachmentRead(request.params);
      case V4_METHODS.conversationAttachmentStat:
        return await this.requireV4Gateway().conversationAttachmentStat(request.params);
      case V4_METHODS.attachmentPreviewSource:
        return await this.requireV4Gateway().attachmentPreviewSource(request.params);
      // ── usage query（additive）：与旧 usage/stats、session/usage 同一数据访问
      // 层（usage store 聚合），仅换 v4 名字空间——不经 v4Gateway（无会话投影依赖），
      // 也不经旧 op 分派（无桥）。旧 case 保留到旧词删除（老 host 版本兼容）。──
      case V4_METHODS.usageStats:
        return await getUsageStats(this.context, request.params);
      case V4_METHODS.conversationUsage:
        return await getTaskTokenUsage(this.context, request.params);
      case V4_METHODS.conversationContextComposition:
        return await getConversationContextComposition(this.context, request.params);
      // 项目数据彻底删除：不经 v4Gateway 会话投影，直接操作本进程的 store 与会话注册表。
      case V4_METHODS.sessionDeletionPreview:
        return previewSessionDeletion(this.context, request.params);
      case V4_METHODS.sessionDeletionPreviewBatch:
        return previewSessionDeletions(this.context, request.params);
      case V4_METHODS.sessionDeletionExecute:
        return executeSessionDeletion(this.context, request.params);
      case V4_METHODS.sessionDataMeasure:
        return await measureSessionData(this.context, request.params);
      case V4_METHODS.sessionDataPurge:
        return await purgeSessionData(this.context, request.params);
      case V4_METHODS.command:
        return this.requireV4Gateway().handleCommand(request.params);
      case V4_METHODS.commandsQuery:
        return this.requireV4Gateway().queryCommands(request.params);
      case V4_METHODS.sessionsIndexReconcile:
        return this.requireV4Gateway().reconcileSessions(request.params);
      case droraProtocolMethods.sessionCreate:
        return await createSession(this.context, request.params, request.trace);
      case droraProtocolMethods.sessionLifecycleGetState: {
        const { sessionId } = parseParams(sessionLifecycleParamsSchema, request.params);
        return sessionLifecycleSnapshotSchema.parse(
          await getSessionLifecycle(this.context).getState(sessionId),
        );
      }
      case droraProtocolMethods.sessionLifecycleStop: {
        const { sessionId } = parseParams(sessionLifecycleParamsSchema, request.params);
        await getSessionLifecycle(this.context).stop(sessionId);
        return { completed: true as const };
      }
      case droraProtocolMethods.sessionLifecycleEnsureReady:
      case droraProtocolMethods.sessionLifecycleRestart: {
        const { sessionId, workspace } = parseParams(
          sessionLifecycleActivationParamsSchema,
          request.params,
        );
        const lifecycle = getSessionLifecycle(this.context);
        if (request.method === droraProtocolMethods.sessionLifecycleEnsureReady)
          await lifecycle.ensureReady(sessionId, workspace);
        else await lifecycle.restart(sessionId, workspace);
        return { completed: true as const };
      }
      case droraProtocolMethods.sessionResume:
        return await resumeSession(this.context, request.params);
      case droraProtocolMethods.sessionList:
        return await listSessions(this.context, request.params);
      case droraProtocolMethods.sessionSubagents:
        return await listSessionSubagents(this.context, request.params);
      case droraProtocolMethods.sessionRead:
        return await readSession(this.context, request.params);
      case droraProtocolMethods.sessionMessages:
        return await readMessages(this.context, request.params);
      case droraProtocolMethods.sessionEvents:
        return await readEvents(this.context, request.params);
      case droraProtocolMethods.sessionSubscribe:
        return await subscribeSession(this.context, request.params);
      case droraProtocolMethods.sessionSend:
        return await sendPrompt(this.context, request.params);
      case droraProtocolMethods.sessionStop:
        return await stopSession(this.context, request.params);
      case droraProtocolMethods.sessionCancelBackgroundTask:
        return await cancelBackgroundTask(this.context, request.params);
      case droraProtocolMethods.sessionFork:
        return await forkSession(this.context, request.params);
      case droraProtocolMethods.sessionCompact:
        return await compactSession(this.context, request.params);
      case droraProtocolMethods.sessionGoal:
        return await goalSession(this.context, request.params);
      case droraProtocolMethods.sessionSetModel:
        return await setModel(this.context, request.params);
      case droraProtocolMethods.sessionSetThoughtLevel:
        return await setThoughtLevel(this.context, request.params);
      case droraProtocolMethods.sessionSetMode:
        return await setMode(this.context, request.params);
      case droraProtocolMethods.sessionClose:
        return await closeSession(this.context, request.params);
      case droraProtocolMethods.sessionReleaseUnderDirectory:
        return await releaseSessionsUnderDirectory(this.context, request.params);
      case droraProtocolMethods.workspaceReadPresentation:
        return await readWorkspacePresentation(this.context, request.params);
      case droraProtocolMethods.workspaceHookTrustGrant: {
        const grantResult = await grantWorkspaceHookTrustForProtocol(request.params, {
          appVersion: this.context.deps.version,
          policyProvider: this.context.deps.workspaceHookPolicyProvider,
        });
        if (grantResult.accepted) {
          const grantedParams = droraWorkspaceHookTrustGrantParamsSchema.safeParse(request.params);
          await notifyWorkspaceHookTrustGrantSessions({
            // dispatch 层的 params 是弱类型；grant 内部已用同一 schema parse 过，这里
            // safeParse 只为取出 workspace 做匹配，失败即跳过通知（防御，正常必成功）。
            grantedWorkspace: grantedParams.success ? grantedParams.data.workspace : undefined,
            sessions: this.context.sessions,
          });
        }
        return grantResult;
      }
      case droraProtocolMethods.providerUpdateAccountConfig:
        return await updateAccountProviderConfig(this.context, request.params);
      case droraProtocolMethods.providerRefreshRegistry:
        return await refreshProviderRegistry(this.context, request.params);
      case droraProtocolMethods.workspaceUpdateInteractionPreferences:
        return await updateInteractionPreferences(this.context, request.params);
      case droraProtocolMethods.workspaceUpdateModelIoPreferences:
        return await updateModelIoPreferences(this.context, request.params);
      case droraProtocolMethods.workspaceUpdateOffPeakToolPolicy:
        return await updateOffPeakToolPolicy(this.context, request.params);
      case droraProtocolMethods.workspaceUpdateDynamicWorkflowPolicy:
        return await updateDynamicWorkflowPolicy(this.context, request.params);
      case droraProtocolMethods.workspaceGenerateText:
        return await this.withWorkspaceGenerateTextSignal(request, (signal) =>
          generateWorkspaceText(this.context, request.params, signal),
        );
      case droraProtocolMethods.workspaceCancelGenerateText:
        return this.cancelWorkspaceGenerateText(request.params);
      case droraProtocolMethods.providerTestModelConnectivity:
        return await testProviderModelConnectivity(this.context, request.params);
      case droraProtocolMethods.workspaceMcpTrust:
        return await setWorkspaceMcpTrust(this.context, request.params);
      case droraProtocolMethods.mcpList:
        return await listMcpServers(this.context, request.params);
      case droraProtocolMethods.mcpReadResource:
        return await readMcpUiResource(this.context, request.params);
      case droraProtocolMethods.mcpUiOpenInstance:
        return openMcpUiInstance(this.context, request.params);
      case droraProtocolMethods.mcpUiValidateInstance:
        return validateMcpUiInstance(this.context, request.params);
      case droraProtocolMethods.mcpUiCloseInstance:
        return closeMcpUiInstance(this.context, request.params);
      case droraProtocolMethods.mcpUiSampling:
        return sampleMcpUi(this.context, request.params);
      case droraProtocolMethods.mcpUiCancelSampling:
        return cancelMcpUiSampling(this.context, request.params);
      case droraProtocolMethods.mcpUiCallTool:
        return await callMcpUiTool(this.context, request.params);
      case droraProtocolMethods.mcpUiCancelCall:
        return await cancelMcpUiToolCall(this.context, request.params);
      case droraProtocolMethods.mcpUiReadResource:
        return await readMcpUiResourceForUi(this.context, request.params);
      case droraProtocolMethods.mcpUiListResources:
        return await listMcpUiResources(this.context, request.params);
      case droraProtocolMethods.mcpUiListResourceTemplates:
        return await listMcpUiResourceTemplates(this.context, request.params);
      case droraProtocolMethods.mcpUiSubscribeResource:
        return await subscribeMcpUiResource(this.context, request.params);
      case droraProtocolMethods.mcpUiUnsubscribeResource:
        return await unsubscribeMcpUiResource(this.context, request.params);
      case droraProtocolMethods.mcpUiRegisterAppTools:
        return await registerMcpUiAppTools(this.context, request.params);
      case droraProtocolMethods.mcpUiUnregisterAppTools:
        return await unregisterMcpUiAppTools(this.context, request.params);
      case droraProtocolMethods.mcpUiClaimAppToolCall:
        return await claimMcpUiAppToolCall(this.context, request.params);
      case droraProtocolMethods.mcpUiResolveAppToolCall:
        return await resolveMcpUiAppToolCall(this.context, request.params);
      case droraProtocolMethods.pluginsList:
        return await listPlugins(this.context, request.params);
      case droraProtocolMethods.pluginsReferenceCatalogWithCategory:
        return await getPluginReferenceCatalog(this.context, request.params, true);
      case droraProtocolMethods.pluginsReferenceCatalog:
        return await getPluginReferenceCatalog(this.context, request.params);
      case droraProtocolMethods.pluginsListUiSurfaces:
        return await listPluginUiSurfaces(this.context, request.params);
      case droraProtocolMethods.skillsReferenceCatalog:
        return await getSkillReferenceCatalog(this.context, request.params);
      case droraProtocolMethods.workflowsList:
        return await listSavedWorkflowsOp(this.context, request.params);
      case droraProtocolMethods.workflowsGet:
        return await getSavedWorkflowOp(this.context, request.params);
      case droraProtocolMethods.workflowsUpdateMeta:
        return await updateSavedWorkflowMetaOp(this.context, request.params);
      case droraProtocolMethods.workflowsDelete:
        return await deleteSavedWorkflowOp(this.context, request.params);
      case droraProtocolMethods.workflowsRuns:
        return await listSavedWorkflowRunsOp(this.context, request.params);
      case droraProtocolMethods.workflowsMove:
        return await moveSavedWorkflowOp(this.context, request.params);
      case droraProtocolMethods.workflowsSave:
        return await saveSavedWorkflowFromRunOp(this.context, request.params);
      case droraProtocolMethods.workflowsForRun:
        return await findSavedWorkflowForRunOp(this.context, request.params);
      case droraProtocolMethods.pluginsResolveSuggestedReference:
        return await this.withPluginOperationSignal(request, (signal) =>
          resolveSuggestedPluginReference(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsSetEnabled:
        return await this.withPluginOperationSignal(request, (signal) =>
          setPluginEnabled(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsWorkspaceTrust:
        return await setPluginWorkspaceTrust(this.context, request.params);
      // 本仓（Obsidian D1a hostComponents 独立开关，specs/obsidian-vault-phase2-true-extraction.md）：
      case droraProtocolMethods.pluginsSetHostComponentsEnabled:
        return await this.withPluginOperationSignal(request, (signal) =>
          setHostComponentsEnabled(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsOverview:
        return await getPluginsOverview(this.context, request.params);
      case droraProtocolMethods.processChildProcesses:
        return listChildProcesses(this.context.deps.mcpTelemetry?.listProcesses() ?? []);
      case droraProtocolMethods.runtimeCapabilities: {
        const params = droraRuntimeCapabilitiesParamsSchema.parse(request.params ?? {});
        // 旧 Host 的严格 schema 不接收新增字段；先协商，再发布目录来源。
        this.context.sessionDirectorySourceEnabled ||=
          params.hostCapabilities?.sessionDirectorySource === true;
        this.context.sessionWorkspaceRoutingEnabled ||=
          params.hostCapabilities?.sessionWorkspaceRouting === true;
        return {
          sessionLifecycleWorkspace: true,
          sessionWorkspaceRouting: true,
          independentPlanState: true,
          highspeedCardOwner: true,
          historyFirst: true,
          pluginDiscoveryUi: true,
          sessionDirectorySource: true,
          residentRowsRange: true,
          genUiContext: true,
          // Persona 控制位（合同 §4.1）：仅在本 server 已注册 persona 控制路由
          // （deps.personaControl 端口在装配层注入）时为 true；缺席即整个键缺席，
          // 旧 Host 视角等价于「无该能力」。键引用 shared contracts 常量（契约键单一
          // 出处，AGENTS.md）：schema 侧（droraRuntimeCapabilitiesSchema 计算键）与本
          // 生产点引用同一字面量，手写第二份会在拼错时被非 strict schema 静默剥键。
          ...(this.context.deps.personaControl
            ? { [PERSONA_PROTOCOL_CAPABILITY_CONTROL_V1]: true }
            : {}),
          // 会话 cwd 可与 workspace 不同（受管 worktree）：createSession.cwd / worktreeCreation、
          // forkAssistant.targetCwd、按 Host workspace key 冷恢复。旧 Host 的结果 schema 非 strict。
          worktreeCwd: true,
          // 认识 {kind:"extension"} 输入来源（sendText / createSession.firstInput）。旧 CLI 会拒绝或
          // 静默剥掉它，Host 据此决定能否代扩展发消息（docs/design/v2/conversation-input-source.md §7）。
          extensionInputSource: true,
          // 对话引用的 comment / agent 字段会进入模型输入（选区批注）；旧 CLI 会静默剥掉。
          conversationQuoteComment: true,
          // plugins/overview 认识 includeExtensionSummary，并按它在商店信息里带扩展摘要
          // （docs/design/v2/plugin-compat.md「Extension summary」）。
          pluginExtensionSummary: true,
        };
      }
      // ── Persona P0 无会话管理（spec §4/§10）：不触碰会话表，控制域由服务绑定 ──
      case droraProtocolMethods.personaGetOverview:
        return await getPersonaOverviewOp(this.context);
      case droraProtocolMethods.personaInitialize:
        return await initializePersonaOp(this.context, request.params);
      case droraProtocolMethods.personaGetCore:
        return await getPersonaCoreOp(this.context, request.params);
      case droraProtocolMethods.personaUpdateCore:
        return await updatePersonaCoreOp(this.context, request.params);
      case droraProtocolMethods.personaResetCore:
        return await resetPersonaCoreOp(this.context, request.params);
      case droraProtocolMethods.personaPreview:
        return await previewPersonaOp(this.context, request.params);
      case droraProtocolMethods.personaGetApplication:
        return await getPersonaApplicationOp(this.context, request.params);
      // ── P1a 使用策略/交流默认/导出（合同 §3/§4.2/§7）：同一无会话控制端口 ──
      case droraProtocolMethods.personaSetPolicy:
        return await setPersonalPolicyOp(this.context, request.params);
      case droraProtocolMethods.personaSavePreference:
        return await savePreferenceOp(this.context, request.params);
      case droraProtocolMethods.personaForgetPreference:
        return await forgetPreferenceOp(this.context, request.params);
      case droraProtocolMethods.personaListPreferences:
        return await listPreferencesOp(this.context, request.params);
      case droraProtocolMethods.personaPrepareExport:
        return await preparePersonaExportOp(this.context, request.params);
      // ── P1b 有限学习管理（合同 §3 allowLearningForKey＋读侧概览；spec §5/§8/§10）──
      case droraProtocolMethods.personaAllowLearningForKey:
        return await allowLearningForKeyOp(this.context, request.params);
      case droraProtocolMethods.personaGetLearningOverview:
        return await getPersonaLearningOverviewOp(this.context, request.params);
      case droraProtocolMethods.pluginsMarketplaceAdd:
        return await this.withPluginOperationSignal(request, (signal) =>
          addPluginMarketplace(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsMarketplaceRemove:
        return await removePluginMarketplace(this.context, request.params);
      case droraProtocolMethods.pluginsMarketplaceUpdate:
        return await this.withPluginOperationSignal(request, (signal) =>
          updatePluginMarketplace(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsInstall:
        return await this.withPluginOperationSignal(request, (signal) =>
          installPlugin(this.context, request.params, signal),
        );
      case droraProtocolMethods.pluginsCancelOperation:
        return this.cancelPluginOperation(request.params);
      case droraProtocolMethods.pluginsUninstall:
        return await uninstallPlugin(this.context, request.params);
      case droraProtocolMethods.pluginsUpdate:
        return await updatePlugin(this.context, request.params);
      case droraProtocolMethods.pluginsRestoreBuiltin:
        return await restoreBuiltinPlugin(this.context, request.params);
      case droraProtocolMethods.pluginsConfigure:
        return await configurePlugin(this.context, request.params);
      case droraProtocolMethods.pluginsResetConfig:
        return await resetPluginConfig(this.context, request.params);
      case droraProtocolMethods.pluginsValidate:
        return await validatePlugin(this.context, request.params);
      case droraProtocolMethods.pluginsDescribe:
        return await describePlugin(this.context, request.params);
      case droraProtocolMethods.pluginsReadUserOptions:
        return await readPluginUserOptions(this.context, request.params);
      case droraProtocolMethods.pluginsMentionItems:
        return await getPluginMentionItems(this.context, request.params);
      case droraProtocolMethods.usageStats:
        return await getUsageStats(this.context, request.params);
      case droraProtocolMethods.sessionDebug:
        return querySessionDebug(this.context, request.params);
      case droraProtocolMethods.sessionUsage:
        return await getTaskTokenUsage(this.context, request.params);
      default:
        throw new ProtocolRequestError(-32601, `Method not found: ${request.method}`);
    }
  }

  private requireV4Gateway() {
    if (!this.context.v4Gateway) {
      throw new ProtocolRequestError(-32603, "v4 gateway is not initialized");
    }
    return this.context.v4Gateway;
  }

  private async withPluginOperationSignal<T>(
    request: DroraProtocolRequest,
    run: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const operationId = getPluginOperationId(request.params);
    if (!operationId) return await run();

    const controller = new AbortController();
    this.pluginOperationControllers.set(operationId, controller);
    try {
      return await run(controller.signal);
    } finally {
      if (this.pluginOperationControllers.get(operationId) === controller) {
        this.pluginOperationControllers.delete(operationId);
      }
    }
  }

  private cancelPluginOperation(rawParams: unknown) {
    const params = parseParams(droraPluginsCancelOperationParamsSchema, rawParams);
    const controller = this.pluginOperationControllers.get(params.operationId);
    if (!controller) return { operationId: params.operationId, cancelled: false };
    // 插件同步的可取消能力必须保留在 V4 server；仅按 operationId 中止对应链路。
    controller.abort();
    this.pluginOperationControllers.delete(params.operationId);
    return { operationId: params.operationId, cancelled: true };
  }

  private async withWorkspaceGenerateTextSignal<T>(
    request: DroraProtocolRequest,
    run: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const operationId = getOperationId(request.params);
    if (!operationId) return await run();

    if (this.workspaceGenerateTextControllers.has(operationId)) {
      // 重复 operationId 会覆盖首个请求的 AbortController，导致首个请求失去取消能力。
      // 活跃 operationId 必须保持唯一；请求结束后 finally 会释放，之后才允许复用。
      throw new ProtocolRequestError(
        -32600,
        `Workspace generate operation is already active: ${operationId}`,
      );
    }

    const controller = new AbortController();
    this.workspaceGenerateTextControllers.set(operationId, controller);
    try {
      return await run(controller.signal);
    } finally {
      if (this.workspaceGenerateTextControllers.get(operationId) === controller) {
        this.workspaceGenerateTextControllers.delete(operationId);
      }
    }
  }

  private cancelWorkspaceGenerateText(rawParams: unknown) {
    const params = parseParams(droraWorkspaceCancelGenerateTextParamsSchema, rawParams);
    const controller = this.workspaceGenerateTextControllers.get(params.operationId);
    if (!controller) return { operationId: params.operationId, cancelled: false };
    controller.abort(new DOMException("Workspace model request cancelled", "AbortError"));
    this.workspaceGenerateTextControllers.delete(params.operationId);
    return { operationId: params.operationId, cancelled: true };
  }

  private ok(id: DroraProtocolRequestId, result: unknown): DroraProtocolResponse {
    return { id, result };
  }

  private fail(
    id: DroraProtocolRequestId,
    code: number,
    message: string,
    data?: unknown,
  ): DroraProtocolError {
    return { error: { code, data, message }, id };
  }

  private requestClient<T>(
    method: DroraProtocolMethod,
    params: unknown,
    resultSchema: ParamsSchema<T>,
    options?: DroraProtocolClientRequestOptions,
  ): Promise<T> {
    if (this.clientDisconnectError) {
      throw this.clientDisconnectError;
    }
    if (!this.messageSink) {
      throw new ProtocolRequestError(
        PROTOCOL_CLIENT_REQUEST_ERROR_CODES.noClientAttached,
        `No Drora Protocol client is attached for ${method}`,
      );
    }

    return new Promise<T>((resolve, reject) => {
      let active = true;
      const pending: PendingClientRequest<T> = {
        method,
        reject,
        resolve,
        resultSchema,
        requestKeys: new Set(),
        signal: options?.signal,
      };
      const cleanup = () => {
        active = false;
        this.cleanupClientRequest(pending);
      };
      pending.abortHandler = () => {
        cleanup();
        reject(
          new ProtocolRequestError(
            PROTOCOL_CLIENT_REQUEST_ERROR_CODES.cancelled,
            `Client request cancelled: ${method}`,
          ),
        );
      };
      if (options?.signal?.aborted) {
        pending.abortHandler();
        return;
      }
      if (options?.timeoutMs !== undefined) {
        pending.timeout = setTimeout(() => {
          cleanup();
          reject(
            new ProtocolRequestError(
              PROTOCOL_CLIENT_REQUEST_ERROR_CODES.timedOut,
              `Client request timed out: ${method}`,
              {
                timeoutMs: options.timeoutMs,
              },
            ),
          );
        }, options.timeoutMs);
      }
      options?.signal?.addEventListener("abort", pending.abortHandler, { once: true });
      const sendClientRequest = () => {
        if (!active) {
          return;
        }
        const id = `server-${this.nextClientRequestId++}`;
        const key = String(id);
        pending.requestKeys.add(key);
        this.pendingClientRequests.set(key, pending as PendingClientRequest<unknown>);
        this.messageSink?.({
          id,
          method,
          params,
          ...(options?.trace ? { trace: options.trace } : {}),
        });
      };
      sendClientRequest();
      const reannounceIntervalMs =
        options?.reannounceIntervalMs !== undefined &&
        Number.isFinite(options.reannounceIntervalMs) &&
        options.reannounceIntervalMs > 0
          ? Math.floor(options.reannounceIntervalMs)
          : undefined;
      if (reannounceIntervalMs !== undefined) {
        let nextReannounceIntervalMs = reannounceIntervalMs;
        const scheduleReannounce = () => {
          pending.reannounceTimer = setTimeout(() => {
            if (!active) {
              return;
            }
            sendClientRequest();
            nextReannounceIntervalMs = Math.min(
              nextReannounceIntervalMs * 2,
              MAX_CLIENT_REQUEST_REANNOUNCE_INTERVAL_MS,
            );
            scheduleReannounce();
          }, nextReannounceIntervalMs);
        };
        scheduleReannounce();
      }
    });
  }

  private resolveClientRequest(id: DroraProtocolRequestId, result: unknown): void {
    const key = String(id);
    const pending = this.pendingClientRequests.get(key);
    if (!pending) {
      return;
    }
    this.cleanupClientRequest(pending);
    try {
      pending.resolve(pending.resultSchema.parse(result));
    } catch (error) {
      pending.reject(
        error instanceof Error ? error : new Error(`Invalid response: ${pending.method}`),
      );
    }
  }

  private rejectClientRequest(id: DroraProtocolRequestId, error: Error): void {
    const key = String(id);
    const pending = this.pendingClientRequests.get(key);
    if (!pending) {
      return;
    }
    this.cleanupClientRequest(pending);
    pending.reject(error);
  }

  private cleanupClientRequest<T>(pending: PendingClientRequest<T>): void {
    if (pending.timeout) {
      clearTimeout(pending.timeout);
    }
    if (pending.reannounceTimer) {
      clearTimeout(pending.reannounceTimer);
    }
    if (pending.abortHandler) {
      pending.signal?.removeEventListener("abort", pending.abortHandler);
    }
    for (const requestKey of pending.requestKeys) {
      this.pendingClientRequests.delete(requestKey);
    }
    pending.requestKeys.clear();
  }
}
