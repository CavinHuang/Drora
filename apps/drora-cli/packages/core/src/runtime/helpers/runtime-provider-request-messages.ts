import { buildToolExposure } from "../../tool/search/exposure.js";
import type { ToolSearchMcpState, ModelToolContract } from "@drora/contracts";
// 本仓（Persona 轮内捕获，specs/drora-persona-system.md §6）：投影层应用 persona 贡献。
import { applyPersonaContribution, type PersonaContribution } from "../../persona/index.js";
import type { RuntimeMessageEntry } from "../../agent/message-history.js";
import type { ToolRegistry } from "../../tool/registry.js";
import type { Model } from "../deps.js";
import type { AgentRuntimeConfig } from "../types.js";
import {
  buildProviderRequestMessages,
  type ProviderRequestMessageProjectionResult,
} from "./provider-request-messages.js";

/** 本次请求是否走 MCS 的唯一判断：provider 投影与 system prompt 的 Harness 文案共用。 */
export function shouldUseMidConversationSystem(
  config: Pick<AgentRuntimeConfig, "midConversationSystem">,
  model: Pick<Model, "properties">,
): boolean {
  return (
    config.midConversationSystem?.mode === "force" || model.properties.supportsMidConversationSystem
  );
}

/** 模型请求能力到投影参数的唯一推导。 */
function requestCapabilityProjectionOptions(model: Pick<Model, "requestCapabilities">) {
  const capabilities = model.requestCapabilities;
  return {
    foldRemindersIntoToolResults: capabilities?.foldRemindersIntoToolResults === true,
    dropReasoningOnlyOrBlankAssistants: capabilities?.dropReasoningOnlyOrBlankAssistants === true,
  };
}

type RequestRuntime = {
  readonly mcpServerStatusFacts?: ToolSearchMcpState;
  readonly config: Pick<AgentRuntimeConfig, "midConversationSystem" | "toolSearch">;
};

interface MessageProjectionInput {
  entries: readonly RuntimeMessageEntry[];
  /** Explicit main-request contribution; omitted by auxiliary requests. */
  contribution?: PersonaContribution;
  applyCacheControl?: boolean;
  skipCacheWrite?: boolean;
  model: Model;
  loadedToolCallIds?: ReadonlySet<string>;
}

// Bug 根因：辅助请求分别组装历史和 tools 时，曾按模型能力保留引用却发送 tools: []。
// 请求准备必须先用完整作用域目录做一次 ToolSearch 决策，再向投影和发送方提供配套结果。
export function prepareRuntimeProviderRequest(
  runtime: RequestRuntime,
  input: MessageProjectionInput & {
    tools: readonly ModelToolContract[];
    registry?: Pick<ToolRegistry, "get">;
    prompt?: string;
  },
) {
  const exposure = buildToolExposure({
    model: input.model,
    mode: runtime.config.toolSearch?.mode,
    tools: input.tools,
    registry: input.registry,
    entries: input.entries,
    mcp: runtime.mcpServerStatusFacts,
  });
  const projection = buildRuntimeProviderRequestMessages(runtime, {
    contribution: input.contribution,
    entries:
      input.prompt === undefined
        ? exposure.entries
        : [...exposure.entries, { message: { role: "user", content: input.prompt } }],
    model: input.model,
    loadedToolCallIds: exposure.loadedToolCallIds,
    applyCacheControl: input.applyCacheControl,
    skipCacheWrite: input.skipCacheWrite,
  });
  return {
    request: {
      messages: projection.messages,
      tools: exposure.tools,
      toolSearchEnabled: exposure.context.mode === "native",
    },
    delivery: exposure.delivery,
    projection,
    entries: exposure.entries,
    // 本次请求里有效的搜索结果 callID：只有 Native 会据此派生成功提示。
    loadedToolCallIds: exposure.loadedToolCallIds,
    toolSearch: exposure.context,
    reason: exposure.reason,
  };
}

// 仅渲染消息，供已准备请求的记录投影和历史估算复用；不重新猜测工具启用状态。
export function buildRuntimeProviderRequestMessages(
  runtime: RequestRuntime,
  input: MessageProjectionInput,
): ProviderRequestMessageProjectionResult {
  // 上游 v3.17.1：midConversationSystem 与 reminder 折叠判定收敛到模型能力 helper；
  // v3.18.0：折叠面并入 requestCapabilityProjectionOptions。Drora persona 贡献注入
  // （applyPersonaContribution）保持最外层包装不变。
  const projected = applyPersonaContribution(
    buildProviderRequestMessages({
      ...input,
      useMidConversationSystem: shouldUseMidConversationSystem(runtime.config, input.model),
      ...requestCapabilityProjectionOptions(input.model),
    }),
    input.contribution,
  );
  // v3.18.0：上游投影结果新增必填 originEntries；persona 侧声明为可选（兼容无该字段的
  // 投影面），此处投影源恒带该字段（贡献缺席时原样透传），收敛回必填返回类型。
  return { ...projected, originEntries: projected.originEntries ?? [] };
}
