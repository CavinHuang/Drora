/**
 * Vault 面板宿主桥（specs/obsidian-vault-phase2-true-extraction.md §2/§10-P5）。
 *
 * 单一 App 连接（ext-apps 官方 SDK，drora-site/office 同款纪律）：
 * - 数据通道：`resources/read`（mcp/uiReadResource，无审批、8 MiB、MIME 白名单）——
 *   只读面板全部数据经此，见 src/mcp/uiResources.ts 文件头论证；
 * - 草稿：`ui/set-widget-state` 落宿主内存，重建时经 hostContext 下发（后台回收草稿
 *   保护的服务端持久化形态随写操作面另批，D13 保守缺省）；
 * - 主题与语言读 hostContext 标准位（theme / locale）。
 *
 * 分歧台账 80（2026-11-29）：宿主侧的 g9 双向动作桥与 g4 只读扩展键已撤销，本文件只依赖
 * 官方 MCP Apps 契约。面板→宿主的会话交接、目录选择与宿主→面板的 openWith 在这里显式
 * 降级：能力宣告恒为 undefined（面板据此隐藏「交给 Agent」），两个动作直接返回不可用，
 * 不向宿主发会被 -32601 拒绝的请求。
 */
import { EmptyResultSchema } from "@modelcontextprotocol/core";
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { MCP_APPS_WIDGET_STATE_CONTEXT_KEY } from "@drora/shared/mcp-apps";
import type { UiDataResult } from "./model.js";

/** 面板数据端点前缀（与 server src/mcp/uiResources.ts 同值；URI 空间两侧共用的部署副本）。 */
const UI_DATA_PREFIX = "ui://obsidian/data/";

/** 宿主不提供会话交接 / 目录选择时的错误文案（面板原样展示在失败提示里）。 */
export const HOST_ACTION_UNAVAILABLE_MESSAGE = "This action needs host support that is not available.";

export type OpenWithListener = (payload: unknown) => void;

export interface VaultPanelHost {
  context(): McpUiHostContext | undefined;
  /** 宿主动作能力宣告；当前宿主不宣告任何动作，恒为 undefined。 */
  hostActionNames(): readonly string[] | undefined;
  readData<T>(endpoint: string, params?: Record<string, string | number>): Promise<UiDataResult<T>>;
  /** 握手下发的初始 widgetState（含草稿；旧宿主 / 首次为 undefined）。 */
  initialWidgetState(): unknown;
  /** 草稿写宿主内存 store（ui/set-widget-state）；旧宿主不认时静默丢弃（site 同款回退）。 */
  saveDraft(draft: unknown): void;
  /** 当前宿主没有目录选择动作，恒返回 error。 */
  selectDirectory(title: string): Promise<{ path: string | null } | { error: string }>;
  /** 当前宿主没有会话交接动作，恒 reject。 */
  openConversationHandoff(text: string): Promise<void>;
  /** 宿主→面板 openWith 的注册口；当前宿主不投递该通知，监听不会被触发。 */
  onOpenWith(listener: OpenWithListener): void;
  theme(): "light" | "dark" | undefined;
  locale(): string | undefined;
}

export async function connectPanelHost(onContextChange: () => void): Promise<VaultPanelHost> {
  // §2 display modes：面板型页面只声明 fullscreen（inline 不适用）。不声明 tools
  // 能力——面板不提供 app-provided tools（office capture_view 先例是另一形态）。
  const app = new App(
    { name: "obsidian-vault-panel", version: "1" },
    { availableDisplayModes: ["fullscreen"] },
    { autoResize: false },
  );

  app.onhostcontextchanged = () => {
    applyContext(app.getHostContext());
    onContextChange();
  };
  await app.connect();
  applyContext(app.getHostContext());

  return {
    context: () => app.getHostContext(),
    hostActionNames: () => undefined,
    async readData<T>(endpoint: string, params?: Record<string, string | number>) {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params ?? {})) {
        search.set(key, String(value));
      }
      const suffix = search.size > 0 ? `?${search.toString()}` : "";
      try {
        const result = await app.readServerResource({ uri: `${UI_DATA_PREFIX}${endpoint}${suffix}` });
        const content = result.contents[0];
        const parsed: unknown =
          content && "text" in content ? JSON.parse(content.text) : undefined;
        if (isUiDataResult(parsed)) return parsed as UiDataResult<T>;
      } catch {
        // 统一按网络错误封套：页面走重试/降级呈现（site read 同款纪律）。
      }
      return { ok: false, error: { code: "network", message: "resource read failed" } };
    },
    initialWidgetState: () => app.getHostContext()?.[MCP_APPS_WIDGET_STATE_CONTEXT_KEY],
    saveDraft(draft) {
      void app
        .request({ method: "ui/set-widget-state", params: { widgetState: draft } }, EmptyResultSchema)
        .catch(() => {
          /* 旧宿主不认扩展方法：草稿仅存活于页面内存（重开回到默认视图）。 */
        });
    },
    async selectDirectory() {
      return { error: HOST_ACTION_UNAVAILABLE_MESSAGE };
    },
    async openConversationHandoff() {
      throw new Error(HOST_ACTION_UNAVAILABLE_MESSAGE);
    },
    onOpenWith() {
      // 当前宿主不投递 openWith；保留空实现以维持面板的启动期注册顺序。
    },
    theme() {
      return app.getHostContext()?.theme ?? undefined;
    },
    locale() {
      return app.getHostContext()?.locale ?? undefined;
    },
  };
}

/** server uiResources 统一封套判形（ok 布尔 + data/error 二选一）。 */
function isUiDataResult(value: unknown): value is UiDataResult<unknown> {
  return typeof value === "object" && value !== null && "ok" in value;
}

function applyContext(context: McpUiHostContext | undefined): void {
  if (!context) return;
  if (context.theme) applyDocumentTheme(context.theme);
  if (context.styles?.variables) applyHostStyleVariables(context.styles.variables);
}
