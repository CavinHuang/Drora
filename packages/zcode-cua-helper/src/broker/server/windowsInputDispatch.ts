// @ts-nocheck
// 还原自官方 4.0.0 Helper SEA（packages/zcode-cua/dist/broker/server/windowsInputDispatch.js）：由 tools/port-official-helper-module.mjs 整模块转写，
// 正文逐字保留官方 bundle 原文（仅 Helper 身份串按 specs/drora-rename.md 豁免区 2 的 2026-09-28 修订换成 Drora），
// 逐 token 对照见 tools/parity-helper-js.mjs（specs/mac-cua-helper-app-alignment.md §九）。
// 正文是无类型标注的 JavaScript，与其它模块里本仓补写的类型标注只是猜出的重建稿：按那些标注检查官方调用
// 形状只会出假错（实参数量、字面量联合），所以整文件跳过类型检查；正确性由逐 token 相等与本工具的未解析名字检查保证。
import { appendAttempt, finalizeDelivery } from "./windowsDeliveryReceipt.js";
import { BrokerError, elementUnavailable, permissionDenied } from "../types.js";

export function createWindowsPhysicalLane() {
  let tail = Promise.resolve();
  let active = false;
  return {
    get busy() {
      return active;
    },
    run(action, body) {
      void action;
      const runOnce = async () => {
        active = true;
        try {
          return await body();
        } finally {
          active = false;
        }
      };
      const result = tail.then(runOnce, runOnce);
      tail = result.then(() => void 0, () => void 0);
      return result;
    }
  };
}
export async function windowsForegroundWindowGate(options) {
  const { axSource, activateWindow, target, method } = options;
  const context = options.windowContext?.(target.windowId);
  if (context?.is_menu || context?.operation_foreground_host_window_id) {
    const identity = context.window_id === target.windowId && context.pid === target.pid && context.bundle_id.replaceAll("/", "\\").toLowerCase() === target.bundleId.replaceAll("/", "\\").toLowerCase();
    const host = context.menu_foreground_host_window_id || context.operation_foreground_host_window_id;
    if (!identity || !context.visible || !context.enabled || !host) {
      throw elementUnavailable(`${method}: the menu's proven host is not foreground; re-observe before sending.`, { action_sent: false, reason: "menu_host_not_foreground" });
    }
    return { previousForegroundWindowId: host };
  }
  if (!axSource || typeof axSource.listWindows !== "function") {
    throw elementUnavailable(`${method}: window-scoped foreground input requires a live window source; action_sent=false. Re-observe the application and retry.`, { action_sent: false, reason: "window_source_unavailable" });
  }
  const windows = await axSource.listWindows({ pid: target.pid });
  if (!Array.isArray(windows)) {
    throw elementUnavailable(`${method}: live window identity for pid ${target.pid} could not be read; action_sent=false. Re-observe the application and retry.`, { action_sent: false, reason: "window_identity_unverified" });
  }
  const live = windows;
  const target_ = live.find((w) => w.window_id === target.windowId);
  if (!target_) {
    throw elementUnavailable(`${method}: window ${target.windowId} of pid ${target.pid} is no longer in the live window list. action_sent=false. Re-observe from a fresh get_app_state.`, { action_sent: false, reason: "window_gone" });
  }
  const previousFocused = live.find((w) => w.focused === true);
  const previousForegroundWindowId = previousFocused?.window_id ?? null;
  if (target_.focused) {
    return { previousForegroundWindowId };
  }
  if (!activateWindow(target.pid, target.bundleId, target.windowId)) {
    throw permissionDenied(`${method}: target window ${target.windowId} could not be brought to the foreground, so nothing was sent. action_sent=false.`, { action_sent: false, reason: "activation_failed" });
  }
  return { previousForegroundWindowId };
}
export async function dispatchWindowsClick(native, request) {
  const { windowId, pid, x, y, button, clicks, modifiers, forceForeground, isChromiumHost, classify, dispatchForeground, method } = request;
  let delivery = null;
  try {
    const plainSingleLeftOrMiddle = (button === "left" || button === "middle") && clicks === 1 && !modifiers;
    if (forceForeground || modifiers) {
      delivery = appendAttempt(delivery, {
        path: "foreground_send_input",
        dispatch_status: "not_sent",
        reason: forceForeground ? "explicit_event" : "modifiers_require_send_input"
      });
      await dispatchForeground();
      delivery = appendAttempt(delivery, {
        path: "foreground_send_input",
        dispatch_status: "sent"
      });
      return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
    }
    const host = classify(windowId, "mouse_click").host;
    if (host === "winui3_exempt" && (button !== "left" || clicks > 1) || host === "embedded_chromium_wpf" && button === "right") {
      delivery = appendAttempt(delivery, {
        path: "post_message",
        dispatch_status: "not_sent",
        reason: "background_gesture_unreachable"
      });
      await dispatchForeground();
      delivery = appendAttempt(delivery, {
        path: "foreground_send_input",
        dispatch_status: "sent"
      });
      return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
    }
    if (isChromiumHost && button === "left" && clicks === 1) {
      const posted2 = await postMessageLevel(native, { windowId, pid, x, y, button, clicks }, (attempt) => {
        delivery = appendAttempt(delivery, attempt);
      });
      if (posted2.terminal) {
        return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
      }
      await dispatchForeground();
      delivery = appendAttempt(delivery, {
        path: "foreground_send_input",
        dispatch_status: "sent"
      });
      return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
    }
    if (plainSingleLeftOrMiddle && native.hitTestInvokeAtPointAsync) {
      delivery = appendAttempt(delivery, {
        path: "ax",
        dispatch_status: "not_sent",
        reason: "hit_test_entry"
      });
      let hit;
      try {
        hit = await native.hitTestInvokeAtPointAsync(windowId, pid, x, y);
      } catch {
        hit = { ok: false, result: "possibly_sent" };
      }
      if (hit.result === "invoked") {
        delivery = appendAttempt(delivery, { path: "ax", dispatch_status: "sent" });
        return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
      }
      if (hit.result === "miss") {
        delivery = appendAttempt(delivery, {
          path: "ax",
          dispatch_status: "not_sent",
          reason: "miss"
        });
      } else {
        delivery = appendAttempt(delivery, {
          path: "ax",
          dispatch_status: ["timeout", "possibly_sent"].includes(hit.result) ? "possibly_sent" : "not_sent",
          reason: hit.result
        });
        throw elementUnavailable(`${method}: the accessibility hit-test could not complete (${hit.result}); action_sent=${["timeout", "possibly_sent"].includes(hit.result) ? "possibly" : "false"}. Retry after the current job settles or re-observe the target.`, {
          action_sent: ["timeout", "possibly_sent"].includes(hit.result),
          delivery: finalizeDelivery(delivery) ?? void 0,
          reason: `uia_${hit.result}`
        });
      }
    }
    const matrix = classify(windowId, "mouse_click");
    if (matrix.delivery === "dropped") {
      delivery = appendAttempt(delivery, {
        path: "post_message",
        dispatch_status: "not_sent",
        reason: `droppable_${matrix.host}`
      });
      await dispatchForeground();
      delivery = appendAttempt(delivery, {
        path: "foreground_send_input",
        dispatch_status: "sent"
      });
      return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
    }
    const posted = await postMessageLevel(native, { windowId, pid, x, y, button, clicks }, (attempt) => {
      delivery = appendAttempt(delivery, attempt);
    });
    if (posted.terminal) {
      return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
    }
    await dispatchForeground();
    delivery = appendAttempt(delivery, {
      path: "foreground_send_input",
      dispatch_status: "sent"
    });
    return { result: { method: "click" }, delivery: finalizeDelivery(delivery) };
  } catch (error62) {
    if (error62 instanceof BrokerError) {
      if (error62.details.action_sent !== false && !delivery?.attempts.some((attempt) => attempt.dispatch_status !== "not_sent")) {
        delivery = appendAttempt(delivery, {
          path: "foreground_send_input",
          dispatch_status: "possibly_sent",
          reason: "native_input_interrupted"
        });
      }
      throw new BrokerError(error62.code, error62.message, {
        ...error62.details,
        delivery: finalizeDelivery(delivery)
      });
    }
    throw error62;
  }
}
async function postMessageLevel(native, target, record2) {
  record2({ path: "post_message", dispatch_status: "not_sent", reason: "entry" });
  if (!native.postMessageClickAsync) {
    record2({ path: "post_message", dispatch_status: "not_sent", reason: "capability_unavailable" });
    return { terminal: false };
  }
  let outcome;
  try {
    outcome = await native.postMessageClickAsync(target.windowId, target.pid, target.x, target.y, target.button, target.clicks);
  } catch {
    const attempt = {
      path: "post_message",
      dispatch_status: "possibly_sent",
      reason: "threw"
    };
    record2(attempt);
    throw elementUnavailable("delivery is unknown; re-observe before retrying.", {
      action_sent: true,
      delivery: finalizeDelivery(appendAttempt(null, attempt))
    });
  }
  if (outcome.ok && !outcome.error) {
    record2({ path: "post_message", dispatch_status: "sent" });
    return { terminal: true };
  }
  const error62 = outcome.error ?? "unknown";
  if (!["failed"].includes(error62) && !error62.startsWith("possibly")) {
    const unknown2 = error62 === "worker_failed" || error62 === "unknown";
    const attempt = {
      path: "post_message",
      dispatch_status: unknown2 ? "possibly_sent" : "not_sent",
      reason: error62
    };
    record2(attempt);
    throw elementUnavailable(`background delivery was refused: ${error62}. action_sent=${unknown2 ? "possibly" : "false"}.`, {
      action_sent: unknown2,
      reason: error62,
      delivery: finalizeDelivery(appendAttempt(null, attempt))
    });
  }
  if (error62.startsWith("possibly")) {
    const attempt = {
      path: "post_message",
      dispatch_status: "possibly_sent",
      reason: error62
    };
    record2(attempt);
    throw elementUnavailable(`${target.button} click possibly landed (${error62}); do not replay. Re-observe before retrying.`, {
      action_sent: true,
      reason: error62,
      delivery: finalizeDelivery(appendAttempt(null, attempt))
    });
  }
  record2({ path: "post_message", dispatch_status: "not_sent", reason: error62 });
  return { terminal: false };
}
