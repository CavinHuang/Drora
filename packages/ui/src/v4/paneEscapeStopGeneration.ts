/**
 * SessionPane 窗口级 Esc 停止生成监听（Drora 自研面，specs/upstream-v3.18.0-migration.md
 * §1 例外 3；提取自语音接入时期的 SessionPane.tsx，语音面撤销后保留——分歧台账 83）。
 *
 * 从 SessionPane.tsx 提取（可测性：注册条件与 handler 守卫的覆盖缺口需要组件外断言）。
 * 注册条件为 focused && !readOnly && sessionId（不带 canStop 前置）；停生成分支的 canStop
 * 在 handler 内按现值守卫（经 canStopRef 读，注册不随快照抖动重挂）：canStop=false 时
 * 原样 return（不 preventDefault、不 handleStop），即无任务态下 Esc 无动作。
 */
import { useEffect } from "react";
import { shouldIgnoreEscapeForStopGeneration } from "@/v4/composer/escapeStop.js";

export interface PaneEscapeStopGenerationParams {
  focused: boolean;
  readOnly: boolean;
  sessionId: string | null;
  /** canStop 现值读取（经 ref；undefined 视为 false——快照未就绪）。 */
  canStopRef: () => boolean | undefined;
  /** 本 pane DOM 归属（面板打开时按 DOM 隔离窗口 Esc）。 */
  paneRef: React.RefObject<HTMLElement | null>;
  /** Shell 授权主区接收对话外 Esc 时为 true。 */
  allowEscapeStopOutsidePane: boolean;
  handleStop: (source: "escape") => void;
}

export function usePaneEscapeStopGeneration({
  focused,
  readOnly,
  sessionId,
  canStopRef,
  paneRef,
  allowEscapeStopOutsidePane,
  handleStop,
}: PaneEscapeStopGenerationParams): void {
  useEffect(() => {
    if (!focused || readOnly) return;
    if (!sessionId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!paneRef.current) return;
      if (!allowEscapeStopOutsidePane && !event.composedPath().includes(paneRef.current)) return;
      if (shouldIgnoreEscapeForStopGeneration(event)) return;
      // 停生成分支 canStop 现值守卫——无任务态原样 return（不 preventDefault、不 handleStop）。
      // mention/dialog 优先消费者已由上方 defaultPrevented 检查排除。
      if (!canStopRef()) {
        return;
      }
      event.preventDefault();
      handleStop("escape");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // canStop 经 ref 读：注册不随快照抖动重挂（旧 deps 含 snapshot?.control.canStop）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowEscapeStopOutsidePane, focused, readOnly, sessionId, canStopRef, paneRef]);
}
