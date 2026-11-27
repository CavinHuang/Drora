import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

// Node 的 tsx loader 使用 classic JSX transform；Vite 运行时使用 automatic transform。
Object.assign(globalThis, { React });

test("远控页复用窗口外壳与会话状态面板", async () => {
  const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({
    configFile: false,
    root: packageRoot,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "@": resolve(packageRoot, "../ui/src") } },
    plugins: [react()],
  });
  try {
    const { DesktopWindowFrame } = await server.ssrLoadModule("@drora/ui/remote-frame");
    const html = renderToStaticMarkup(
      React.createElement(
        DesktopWindowFrame,
        { title: "Drora Remote", isDesktop: false },
        React.createElement("main", null, "task surface"),
      ),
    );
    assert.match(html, /data-desktop-window-frame="true"/);
    assert.match(html, /class="[^"]*h-dvh[^"]*"/);
    assert.match(html, /<main>task surface<\/main>/);

    const { RemoteConversationTimeline } = await server.ssrLoadModule("@drora/ui/remote-timeline");
    const base = {
      rows: [],
      totalCount: 0,
      sessionKey: "task-1",
      workspacePath: "C:/repo",
      locale: "zh-CN",
      theme: "light",
    };
    const render = (statusSnapshot?: unknown, actions: Record<string, unknown> = {}) =>
      renderToStaticMarkup(
        React.createElement(RemoteConversationTimeline, { ...base, statusSnapshot, ...actions }),
      );
    // S6 对齐（上游 v4.0.0）：状态面板从旧的 chat-summary-panel 改为输入框上方的胶囊行
    // （ComposerStatusRow + StatusCapsule）；无状态快照时不渲染任何状态胶囊。
    assert.doesNotMatch(render(), /data-status-capsule="/);
    assert.doesNotMatch(render(), /data-testid="team-conversation-summary"/);
    const teamHtml = render({
      goal: null,
      plan: null,
      backgroundWorks: [],
      subagents: { revision: 0, childSessionIds: [], running: [], endedTotal: 0 },
      team: {
        teamId: "team-mobile",
        name: "Mobile team",
        status: "idle",
        members: [],
        board: { limit: 100, tasks: [] },
        mailboxTail: [],
      },
    });
    // §21 A4（packages/ui/src/v4/RemoteConversationTimeline.tsx）与上游 v4.0.0 胶囊行对齐：
    // 手机远端 timeline 在 SSR 初始闭合态下渲染 ComposerStatusRow 内的 team 胶囊触发器
    // （展开后的浮层内容 data-status-section="team" / status-panel-team-row 仅在点击胶囊后挂载，
    // 交互态由 packages/ui/test/teamStatusPanelHalt.test.tsx 与 teamStatusPanelOpenTarget.test.ts 锁定）。
    assert.match(teamHtml, /data-testid="composer-status-row"/);
    assert.match(teamHtml, /data-status-capsule="team"/);
    assert.match(teamHtml, /Mobile team/);
    assert.match(teamHtml, /data-status-capsule-secondary="true"[^>]*>0\/0</);
    const taskHtml = render({
      goal: null,
      plan: {
        items: [{ id: "step-1", content: "检查项目", status: "inProgress" }],
        updatedAt: Date.now(),
      },
      backgroundWorks: [],
      subagents: { revision: 0, childSessionIds: [], running: [], endedTotal: 0 },
    });
    assert.match(taskHtml, /data-testid="composer-status-row"/);
    assert.match(taskHtml, /data-status-capsule="todo"/);
    assert.match(taskHtml, /data-status-capsule-secondary="true"[^>]*>0\/1</);
    assert.match(taskHtml, /data-v4-timeline-scroll="true"/);
    assert.match(taskHtml, /@container\/conversation/);

    const activeGoal = {
      goal: {
        targetId: "g1",
        objective: "完成任务",
        summaryTitle: null,
        timeUsedSeconds: 0,
        activeRunStartedAtMs: null,
        status: "active",
        iteration: 1,
        verifications: [],
        iterations: [],
      },
      plan: null,
      backgroundWorks: [],
      availability: { pauseGoal: { allowed: true }, resumeGoal: { allowed: false } },
    };
    // 上游 v4.0.0 把 GoalStatusSection（含 data-goal-action="pause"）收进 goal 胶囊浮层，
    // SSR 闭合态仅挂载 goal 胶囊触发器（展示目标标题与状态）。
    const goalHtml = render(activeGoal);
    assert.match(goalHtml, /data-status-capsule="goal"/);
    assert.match(goalHtml, /完成任务/);
    const enabled = render(activeGoal, { onPauseGoal: () => {} });
    assert.match(enabled, /data-status-capsule="goal"/);
    assert.match(enabled, /完成任务/);
  } finally {
    await server.close();
  }
});
