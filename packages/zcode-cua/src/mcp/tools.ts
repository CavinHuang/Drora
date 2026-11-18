import {
  attachAppAssociationsMeta,
  runWithPipToolRequestContext,
  runWithTargetAppDisplayContext,
} from "./client.js";
import {
  brokerCancelSignalFromAbortSignal,
  isBrokerUnavailableException,
  notReadyResultForException,
  runWithBrokerCancelSignal,
} from "./errors.js";
import {
  ActionTier,
  appRefFromInput,
  appIdFromAppRef,
  classifyTier,
  displayActionTools,
  getAppStateSchema,
  keySchema,
  keyboardRuntimeTools,
  leftClickDragSchema,
  leftClickSchema,
  listAppsSchema,
  listWindowsSchema,
  observationTools,
  pasteSchema,
  performActionSchema,
  pointerTools,
  requestAccessSchema,
  runWithSession,
  scrollSchema,
  selectTextSchema,
  settleTargetKey,
  setValueSchema,
  stopComputerControlSchema,
  toolAnnotationsFor,
  toolKillSwitch,
  toolSettler,
  typeSchema,
} from "./session.js";
// 还原自 0.6.5 切段 :40407-40428（R4.3，方案 specs/cua-gap-remediation-2026-11-09.md）：
// TOOL_NAMES 按官方 0.6.5 十四工具面刷新——新增 paste，剔除 17 个非官方项
// （open_application/screenshot/zoom/list_displays/switch_display/cursor_position/
// double_click/triple_click/right_click/middle_click/mouse_move/left_mouse_down/
// left_mouse_up/hold_key/wait/read_clipboard/write_clipboard）。
// 被剔除项的 ToolDef 仍保留在 session.ts 各数组（经包入口导出），只是不再注册为
// MCP 工具；SCHEMA_BY_NAME/APP_ASSOCIATION_MODE_BY_TOOL 同步按切段 :40429-40465 对齐。
var TOOL_NAMES = [
  // OBSERVATION (3)
  "list_apps",
  "list_windows",
  "get_app_state",
  // POINTER (3)
  "left_click",
  "scroll",
  "left_click_drag",
  // KEYBOARD (4)
  "type",
  "set_value",
  "select_text",
  "key",
  // SEMANTIC (1)
  "perform_action",
  // PASTE (1)
  "paste",
  // RUNTIME (2)
  "request_access",
  "stop_computer_control",
];
var APP_ASSOCIATION_MODE_BY_TOOL = {
  list_apps: "items",
  list_windows: "primary",
  get_app_state: "primary",
  left_click: "primary",
  scroll: "primary",
  left_click_drag: "primary",
  type: "primary",
  set_value: "primary",
  select_text: "primary",
  key: "primary",
  perform_action: "primary",
  paste: "primary",
  request_access: "none",
  stop_computer_control: "none",
};
var SCHEMA_BY_NAME = {
  // observation
  list_apps: listAppsSchema,
  list_windows: listWindowsSchema,
  get_app_state: getAppStateSchema,
  // pointer
  left_click: leftClickSchema,
  scroll: scrollSchema,
  left_click_drag: leftClickDragSchema,
  // keyboard
  type: typeSchema,
  set_value: setValueSchema,
  select_text: selectTextSchema,
  key: keySchema,
  // semantic
  perform_action: performActionSchema,
  paste: pasteSchema,
  // runtime
  request_access: requestAccessSchema,
  stop_computer_control: stopComputerControlSchema,
};
var TOOL_REGISTRY = TOOL_NAMES.map((name) => ({
  name,
  schema: SCHEMA_BY_NAME[name],
  annotations: toolAnnotationsFor(name),
}));
var TOOL_REGISTRY_MAP = new Map(TOOL_REGISTRY.map((t: any): [string, any] => [t.name, t]));
var TOOL_DEF_BY_NAME = new Map([
  ...observationTools.map((t: any): [string, any] => [t.name, t]),
  ...displayActionTools.map((t: any): [string, any] => [t.name, t]),
  ...pointerTools.map((t: any): [string, any] => [t.name, t]),
  ...keyboardRuntimeTools.map((t: any): [string, any] => [t.name, t]),
]);
var KILL_SWITCH_EXEMPT = /* @__PURE__ */ new Set(["request_access", "stop_computer_control"]);
var REQUEST_CONTEXT_META_KEY = "com.zcode/request-context";
var SUBAGENT_RUNTIME_SCOPE = "subagent";
var SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE = "SUBAGENT_COMPUTER_USE_UNAVAILABLE";
function isSubagentRequestContext(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    value.runtime_scope === SUBAGENT_RUNTIME_SCOPE
  );
}
var SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE = "Computer Use is not available in subagent";
function withKillSwitchPreflight(name, handler, deps) {
  return (input, extra) =>
    runWithTargetAppDisplayContext(async () => {
      const requestContext = extra?._meta?.[REQUEST_CONTEXT_META_KEY];
      if (
        typeof requestContext === "object" &&
        requestContext !== null &&
        !Array.isArray(requestContext) &&
        requestContext.runtime_scope === SUBAGENT_RUNTIME_SCOPE
      ) {
        return {
          isError: true,
          content: [{ type: "text", text: SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE }],
          structuredContent: { code: SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE },
        };
      }
      const invoke = async () => {
        if (!KILL_SWITCH_EXEMPT.has(name)) {
          try {
            toolKillSwitch(deps).ensureRunning();
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            return { isError: true, content: [{ type: "text", text: message }] };
          }
        }
        try {
          return await handler(input);
        } catch (e) {
          if (isBrokerUnavailableException(e)) {
            const payload = notReadyResultForException(name, e);
            return { content: [{ type: "text", text: JSON.stringify(payload) }] };
          }
          throw e;
        }
      };
      const runInSession = () =>
        runWithPipToolRequestContext(requestContext, () =>
          deps.session ? runWithSession(deps.session, invoke) : invoke(),
        );
      const lifecycleSignal = deps.requestLifecycle?.signal;
      const signal =
        extra?.signal && lifecycleSignal
          ? AbortSignal.any([extra.signal, lifecycleSignal])
          : (extra?.signal ?? lifecycleSignal);
      const operation = signal
        ? runWithBrokerCancelSignal(brokerCancelSignalFromAbortSignal(signal), runInSession)
        : runInSession();
      const tracked = deps.requestLifecycle?.track(operation) ?? operation;
      return attachAppAssociationsMeta(await tracked, APP_ASSOCIATION_MODE_BY_TOOL[name]);
    });
}
// 还原自官方 dist server.js:117284-117370（2026-11-18）：官方 znrc runtime 与 stdio 面
// 统一挂载的策略层（:121714 全 dist 唯一挂载点）。相对上方 withKillSwitchPreflight
// （切段还原的子集）补齐：telemetry 位（官方 optional、node_repl 装配不传，保位不接线）、
// controllerLease（同 optional 不装配）、settler.wait 前置与 T1 动作成功后 defer
// （ActionSettler，session.ts 已按 dist:115598-115729 还原）。
function withActionPolicy(name, handler, deps) {
  const associationMode = APP_ASSOCIATION_MODE_BY_TOOL[name];
  const mutating = classifyTier(name) === ActionTier.T1_INPUT;
  return async (input, extra) => {
    const startedAt = Date.now();
    const appRef = appRefFromInput(input);
    const appId = appIdFromAppRef(appRef);
    const emit = (terminalStatus) => {
      if (!deps.telemetry) return;
      try {
        deps.telemetry({
          toolName: name,
          durationMs: Date.now() - startedAt,
          terminalStatus,
          appId,
        });
      } catch {}
    };
    const requestContext = extra?._meta?.[REQUEST_CONTEXT_META_KEY];
    if (isSubagentRequestContext(requestContext)) {
      emit("subagent_unavailable");
      return {
        isError: true,
        content: [{ type: "text", text: SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE }],
        structuredContent: { code: SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE },
      };
    }
    if (!KILL_SWITCH_EXEMPT.has(name)) {
      try {
        toolKillSwitch(deps).ensureRunning();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        emit("kill_switch_latched");
        return { isError: true, content: [{ type: "text", text: message }] };
      }
    }
    return runWithTargetAppDisplayContext(async () => {
      const settler = toolSettler(deps);
      const settleKey = settleTargetKey(appRef);
      let controllerBusy = false;
      const invoke = async () => {
        try {
          await deps.controllerLease?.ensure({ toolName: name, appId });
        } catch (e) {
          controllerBusy = true;
          return {
            isError: true,
            content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }],
          };
        }
        await settler.wait(settleKey);
        let result;
        try {
          result = await handler(input);
        } catch (e) {
          if (isBrokerUnavailableException(e)) {
            const payload = notReadyResultForException(name, e);
            return { content: [{ type: "text", text: JSON.stringify(payload) }] };
          }
          throw e;
        }
        if (mutating && result.isError !== true) settler.defer(settleKey);
        return result;
      };
      const runInSession = () =>
        runWithPipToolRequestContext(
          requestContext,
          () => (deps.session ? runWithSession(deps.session, invoke) : invoke()),
        );
      const lifecycleSignal = deps.requestLifecycle?.signal;
      const signal =
        extra?.signal && lifecycleSignal
          ? AbortSignal.any([extra.signal, lifecycleSignal])
          : (extra?.signal ?? lifecycleSignal);
      const operation = signal
        ? runWithBrokerCancelSignal(brokerCancelSignalFromAbortSignal(signal), runInSession)
        : runInSession();
      const tracked = deps.requestLifecycle?.track(operation) ?? operation;
      let settled;
      try {
        settled = attachAppAssociationsMeta(await tracked, associationMode);
      } catch (e) {
        emit("exception");
        throw e;
      }
      emit(controllerBusy ? "controller_busy" : settled.isError === true ? "error" : "ok");
      return settled;
    });
  };
}

export {
  APP_ASSOCIATION_MODE_BY_TOOL,
  KILL_SWITCH_EXEMPT,
  REQUEST_CONTEXT_META_KEY,
  SCHEMA_BY_NAME,
  SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE,
  SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE,
  SUBAGENT_RUNTIME_SCOPE,
  TOOL_DEF_BY_NAME,
  TOOL_NAMES,
  TOOL_REGISTRY,
  TOOL_REGISTRY_MAP,
  withActionPolicy,
  withKillSwitchPreflight,
};
