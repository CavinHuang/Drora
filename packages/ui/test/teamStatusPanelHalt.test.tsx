// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { TeamProjectionState } from "@drora/shared/drora-protocol-v4";
import { DroraIntlProvider } from "@/i18n/IntlProvider.js";
import zhCN from "@/i18n/locales/zh-CN.js";
import { ComposerStatusRow, ConversationStatusPanel } from "../src/v4/ConversationStatusPanel.js";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import type { TeamCommandOutcome } from "../src/team/commands.js";

// §10 增补（2026-10-26）：状态面板 team 分区行的一键停止——确认门、haltTeam 单一通道、
// 失败行内 role=alert、halted 不出钮。宿主注入 onHaltTeam（SessionPane → haltTeam 命令）。

vi.mock("@/hooks/useConfirmDialog.js", () => ({
  useConfirmDialog: () => () => Promise.resolve(true),
}));

function activeTeam(status: TeamProjectionState["status"] = "active"): TeamProjectionState {
  return {
    teamId: "team_1",
    name: "调研队",
    status,
    members: [
      { agentId: "agent_alice", memberName: "alice", state: "working" },
      { agentId: "agent_bob", memberName: "bob", state: "working" },
    ],
    board: {
      tasks: [
        {
          taskId: "t1",
          title: "t1",
          status: "in_progress",
          attempt: 1,
          dependsOn: [],
          artifactRefs: [],
          createdAt: "",
          updatedAt: "",
        },
        {
          taskId: "t2",
          title: "t2",
          status: "completed",
          attempt: 1,
          dependsOn: [],
          artifactRefs: [],
          createdAt: "",
          updatedAt: "",
        },
      ],
      limit: 100,
    },
    mailboxTail: [],
  } as unknown as TeamProjectionState;
}

function renderPanel({
  team,
  onHaltTeam,
  onResumeTeam,
}: {
  team: TeamProjectionState;
  onHaltTeam?: () => Promise<TeamCommandOutcome>;
  onResumeTeam?: (reason: string) => Promise<TeamCommandOutcome>;
}): ReturnType<typeof render> {
  // S6 对齐（上游 v4.0.0）：状态面板改为输入框上方的胶囊行（ComposerStatusRow + StatusCapsule），
  // 停止/恢复操作与失败提示在 team 胶囊浮层内呈现；测试按真实宿主结构包裹 ComposerStatusRow 并展开胶囊。
  const result = render(
    createElement(
      DroraIntlProvider,
      { initialLocale: "zh-CN" },
      createElement(
        TooltipProvider,
        null,
        createElement(
          ComposerStatusRow,
          null,
          createElement(ConversationStatusPanel, {
            team,
            ...(onHaltTeam === undefined ? {} : { onHaltTeam }),
            ...(onResumeTeam === undefined ? {} : { onResumeTeam }),
          }),
        ),
      ),
    ),
  );
  const capsuleTrigger = result.container.querySelector('[data-status-capsule="team"]');
  if (capsuleTrigger) {
    fireEvent.click(capsuleTrigger);
  }
  return result;
}

beforeEach(() => {
  // jsdom 无 ResizeObserver / Range.prototype.getBoundingClientRect（上游 v4.0.0
  // ComposerStatusRow / StatusCapsuleTitle 观测文本溢出）。
  window.ResizeObserver =
    window.ResizeObserver ??
    (class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver);
  if (typeof Range !== "undefined" && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        width: 0,
        height: 0,
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
});

afterEach(cleanup);

describe("状态面板 team 分区一键停止（specs/agents-team.md §10 增补）", () => {
  it("active：停止钮在场——点击（自动确认）→ 调用 onHaltTeam；成功零出显", async () => {
    const onHaltTeam = vi.fn().mockResolvedValue({ ok: true });
    renderPanel({ team: activeTeam(), onHaltTeam });
    fireEvent.click(screen.getByTestId("status-panel-team-halt"));
    await waitFor(() => expect(onHaltTeam).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("status-panel-team-halt-error")).toBeNull();
  });

  it("拒绝（team_not_present）→ 行内 role=alert 出映射文案", async () => {
    const onHaltTeam = vi.fn().mockResolvedValue({
      ok: false,
      ack: { status: "failed", reasonCode: "fault.command.teamRejected.team_not_present" },
    });
    renderPanel({ team: activeTeam(), onHaltTeam });
    fireEvent.click(screen.getByTestId("status-panel-team-halt"));
    const alert = await screen.findByTestId("status-panel-team-halt-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(zhCN["team.stagedEditor.failure.teamNotPresent"] ?? "");
  });

  it("halted：不出停止钮（已停无可停）；onHaltTeam 缺席：同样不渲染", () => {
    const { rerender } = renderPanel({ team: activeTeam("halted"), onHaltTeam: vi.fn() });
    expect(screen.queryByTestId("status-panel-team-halt")).toBeNull();
    rerender(
      createElement(
        DroraIntlProvider,
        { initialLocale: "zh-CN" },
        createElement(
          TooltipProvider,
          null,
          createElement(
            ComposerStatusRow,
            null,
            createElement(ConversationStatusPanel, { team: activeTeam() }),
          ),
        ),
      ),
    );
    expect(screen.queryByTestId("status-panel-team-halt")).toBeNull();
  });
});

describe("状态面板 team 分区一键恢复（specs/agents-team.md §10 增补二）", () => {
  it("halted：恢复钮在场——点开输入理由并提交 → onResumeTeam(reason)；成功零出显", async () => {
    const onResumeTeam = vi.fn().mockResolvedValue({ ok: true });
    renderPanel({ team: activeTeam("halted"), onHaltTeam: vi.fn(), onResumeTeam });
    fireEvent.click(screen.getByTestId("status-panel-team-resume"));
    const input = screen.getByTestId("status-panel-team-resume-reason") as HTMLInputElement;
    // 空理由禁提交（spec §1 理由必填的本地门）。
    expect(
      (screen.getByTestId("status-panel-team-resume-submit") as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(input, { target: { value: "排查完毕继续跑" } });
    fireEvent.click(screen.getByTestId("status-panel-team-resume-submit"));
    await waitFor(() => expect(onResumeTeam).toHaveBeenCalledWith("排查完毕继续跑"));
    expect(screen.queryByTestId("status-panel-team-halt-error")).toBeNull();
  });

  it("恢复被拒（team_halted 反例：非 halted 态被 hub 拒）→ 行内 role=alert；输入保留", async () => {
    const onResumeTeam = vi.fn().mockResolvedValue({
      ok: false,
      ack: { status: "failed", reasonCode: "fault.command.teamRejected.team_lead_only" },
    });
    renderPanel({ team: activeTeam("halted"), onResumeTeam });
    fireEvent.click(screen.getByTestId("status-panel-team-resume"));
    fireEvent.change(screen.getByTestId("status-panel-team-resume-reason"), {
      target: { value: "再试一次" },
    });
    fireEvent.click(screen.getByTestId("status-panel-team-resume-submit"));
    const alert = await screen.findByTestId("status-panel-team-halt-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(zhCN["team.stagedEditor.failure.teamLeadOnly"] ?? "");
    // 理由草稿不丢（失败后输入保留）。
    expect((screen.getByTestId("status-panel-team-resume-reason") as HTMLInputElement).value).toBe(
      "再试一次",
    );
  });

  it("active：不出恢复钮（与停止钮互斥）", () => {
    renderPanel({ team: activeTeam(), onHaltTeam: vi.fn(), onResumeTeam: vi.fn() });
    expect(screen.queryByTestId("status-panel-team-resume")).toBeNull();
    expect(screen.getByTestId("status-panel-team-halt")).toBeTruthy();
  });
});
