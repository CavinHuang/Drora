import type {
  ModelSelection,
  DroraAgentMcpServer,
  DroraAutomationScheduleRule,
  DroraMcpListMode,
} from "@drora/shared";
import type { McpAppsAppToolCallResult, McpAppsAppToolDescriptor } from "@drora/shared/mcp-apps";

export interface DroraAgentWorkspaceTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 远程 workspace 的运行时会话身份；只用于隔离/路由，不能替代 workspacePath。 */
  remoteSessionId?: string;
}

export interface DroraAgentPluginMutationTarget extends DroraAgentWorkspaceTarget {
  /** 仅 Host 观测使用；不会传给 CLI。 */
  telemetry?: {
    entry?:
      | "store_list"
      | "store_detail"
      | "side_pane_market"
      | "recommended_prompt"
      | "recommended_ui"
      | "component_settings";
    client_kind?: "desktop" | "mobile";
    trigger?: "user" | "automatic" | "dependency" | "restore" | "sync";
  };
}

export interface DroraAgentPluginViewParams extends DroraAgentWorkspaceTarget {
  configScope?: "user" | "workspace";
}

export interface DroraAgentListMcpServerStatusesParams extends DroraAgentWorkspaceTarget {
  mcpServers?: DroraAgentMcpServer[];
  mode?: DroraMcpListMode;
}

export interface DroraAgentAddPluginMarketplaceParams extends DroraAgentPluginMutationTarget {
  dryRun?: boolean;
  operationId?: string;
  source: string;
}

export interface DroraAgentRemovePluginMarketplaceParams extends DroraAgentPluginMutationTarget {
  marketplace: string;
}

export interface DroraAgentUpdatePluginMarketplaceParams extends DroraAgentPluginMutationTarget {
  marketplace?: string;
  operationId?: string;
}

export interface DroraAgentInstallPluginParams extends DroraAgentPluginMutationTarget {
  dryRun?: boolean;
  marketplace: string;
  operationId?: string;
  pluginName: string;
  scope?: "user" | "workspace";
}

export interface DroraAgentCancelPluginOperationParams {
  operationId: string;
}

export interface DroraAgentUninstallPluginParams extends DroraAgentPluginMutationTarget {
  marketplace?: string;
  pluginId?: string;
  pluginName?: string;
  removeCache?: boolean;
}

export interface DroraAgentUpdatePluginParams extends DroraAgentPluginMutationTarget {
  pluginId?: string;
  marketplace?: string;
}

export interface DroraAgentRestoreBuiltinPluginParams extends DroraAgentPluginMutationTarget {
  pluginId: string;
}

export interface DroraAgentConfigurePluginParams extends DroraAgentPluginMutationTarget {
  clearOptionKeys?: string[];
  dryRun?: boolean;
  options: Record<string, unknown>;
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface DroraAgentResetPluginConfigParams extends DroraAgentPluginMutationTarget {
  pluginId: string;
  scope?: "user" | "workspace";
}

export interface DroraAgentValidatePluginParams extends DroraAgentWorkspaceTarget {
  marketplace?: string;
  pluginName?: string;
  source?: string;
}

export interface DroraAgentDescribePluginParams extends DroraAgentWorkspaceTarget {
  marketplace: string;
  pluginName: string;
}

export interface DroraAgentSetPluginEnabledParams extends DroraAgentPluginMutationTarget {
  enabled: boolean;
  operationId?: string;
  pluginId: string;
  scope?: "user" | "workspace";
}

/**
 * 宿主能力独立开关（specs/obsidian-vault-plugin-extraction.md §3 D1a，B1）：
 * 全局单开关、user 级配置原子写、重启生效（无插件粒度寻址，故无 pluginId/scope）。
 */
export interface DroraAgentSetHostComponentsEnabledParams
  extends DroraAgentPluginMutationTarget {
  enabled: boolean;
}

/** 信任或撤销项目 `plugins.dirs` 声明的目录插件（docs/plugins/workspace-plugin-dir-trust.md）。 */
export interface DroraAgentSetWorkspacePluginTrustParams extends DroraAgentWorkspaceTarget {
  pluginRoot: string;
  declarationDigest: string;
  trusted: boolean;
}

// Plugin 对话引用 catalog：
// 带 sessionId → session-owned 冻结 catalog（必须路由到持有该 session 的 workspace client）；
// 不带 → workspace 当前 catalog（新建草稿 Picker）。
export interface DroraAgentPluginReferenceCatalogParams extends DroraAgentWorkspaceTarget {
  sessionId?: string;
}

// Composer Skill catalog：与 Plugin 引用相同，以 sessionId 区分 workspace 当前目录和
// resident Session runtime 快照；不参与 Settings 管理目录。
export interface DroraAgentSkillReferenceCatalogParams extends DroraAgentWorkspaceTarget {
  sessionId?: string;
}

/** 插件 UI：UI 发起的 `ui://` 资源读取。 */
export interface DroraAgentReadMcpResourceParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  uri: string;
}

/** 插件 UI 页面发起的 `resources/read`；参数与 readMcpResource 同形，结果受 8 MiB 与 mimeType 白名单约束。 */
export type DroraAgentReadMcpResourceForUiParams = DroraAgentReadMcpResourceParams;

/** 插件 UI：UI 回调本插件工具；不进审批流，归属由 agent 侧 catalog fail closed。 */
export interface DroraAgentCallMcpToolForUiParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  toolName: string;
  arguments?: Record<string, unknown>;
  /** 宿主生成的调用 id，配合 cancelMcpToolCallForUi。 */
  callId: string;
}
/** 插件 UI 页面发起的 resources/list、resources/templates/list、subscribe、unsubscribe。 */
export interface DroraAgentListMcpResourcesForUiParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  cursor?: string;
}
/** App-Provided Tools：实例身份 = 会话 + 沙箱作用域 + 代际。 */
export interface DroraAgentAppToolInstanceForUiParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  scopeId: string;
  generation: number;
}
export interface DroraAgentRegisterAppToolsForUiParams extends DroraAgentAppToolInstanceForUiParams {
  tools: McpAppsAppToolDescriptor[];
}
export interface DroraAgentAppToolCallForUiParams extends DroraAgentAppToolInstanceForUiParams {
  callId: string;
}
export interface DroraAgentResolveAppToolCallForUiParams extends DroraAgentAppToolCallForUiParams {
  result?: McpAppsAppToolCallResult;
  error?: { message: string };
}
export interface DroraAgentMcpResourceSubscriptionForUiParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  scopeId: string;
  generation: number;
  uri: string;
}
export interface DroraAgentCancelMcpToolCallForUiParams extends DroraAgentWorkspaceTarget {
  instance: import("@drora/shared/mcp-apps").McpAppInstance;
  sessionId: string;
  pluginId: string;
  serverName: string;
  callId: string;
}
export interface DroraAgentResolveSuggestedPluginReferenceParams extends DroraAgentWorkspaceTarget {
  stableId: string;
  operationId: string;
  clientMode: "desktop-continuous" | "web-remote-replayable";
  deliveryKind: "desktop-continuous" | "web-remote-replayable";
}

// ---- 定时任务(automation)管理参数 ----

export interface DroraAgentCreateAutomationParams extends DroraAgentWorkspaceTarget {
  projectId?: string | null;
  title: string;
  cronExpr: string;
  relativeDelayMinutes?: number;
  prompt: string;
  modelSelection?: ModelSelection;
  mode?: string;
  recurring?: boolean;
  maxRuns?: number;
  endAt?: number;
  scheduleRule?: DroraAutomationScheduleRule;
}

export interface DroraAgentUpdateAutomationParams extends DroraAgentWorkspaceTarget {
  automationId: string;
  title?: string;
  cronExpr?: string;
  prompt?: string;
  modelSelection?: ModelSelection | null;
  mode?: string | null;
  recurring?: boolean;
  maxRuns?: number | null;
  endAt?: number | null;
  scheduleRule?: DroraAutomationScheduleRule | null;
  scheduleEditedByUser?: boolean;
}

export interface DroraAgentAutomationIdParams extends DroraAgentWorkspaceTarget {
  automationId: string;
}

export interface DroraAgentSetAutomationEnabledParams extends DroraAgentWorkspaceTarget {
  automationId: string;
  enabled: boolean;
}

export interface DroraAgentDeleteAutomationRunParams extends DroraAgentWorkspaceTarget {
  runId: string;
}
