// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";
import { usePaneEscapeStopGeneration } from "./paneEscapeStopGeneration.js";

/**
 * 窗口级 Esc 监听守护：注册条件不带 canStop 前置（无任务态也注册）；停生成分支按
 * canStop 现值守卫（无任务态无消费者 → Esc 无动作）。
 */

function mountPaneEscape(params: { canStop?: boolean; handleStop?: (source: "escape") => void }) {
  const canStop = params.canStop ?? false;
  const handleStop: (source: "escape") => void = params.handleStop ?? (() => undefined);
  const canStopRef = () => canStop;
  const wrapper = renderHook(() => {
    const paneRef = useRef<HTMLDivElement>(document.createElement("div"));
    usePaneEscapeStopGeneration({
      focused: true,
      readOnly: false,
      sessionId: "sess-1",
      canStopRef,
      paneRef,
      // 测试无真实 pane DOM：授权对话外 Esc 直通（绕过 composedPath 归属检查）。
      allowEscapeStopOutsidePane: true,
      handleStop,
    });
    return handleStop;
  });
  return { harness: wrapper, handleStop };
}

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

afterEach(() => {
  cleanup();
});

describe("usePaneEscapeStopGeneration", () => {
  it("无任务态：Esc 零动作零 preventDefault", () => {
    const handleStop = vi.fn();
    mountPaneEscape({ canStop: false, handleStop });
    const event = pressEscape();
    expect(handleStop).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("canStop=true：Esc 停生成（既有路径回归，preventDefault）", () => {
    const handleStop = vi.fn();
    mountPaneEscape({ canStop: true, handleStop });
    const event = pressEscape();
    expect(handleStop).toHaveBeenCalledWith("escape");
    expect(handleStop).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});
