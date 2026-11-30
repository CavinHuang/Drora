/**
 * Team 状态胶囊（ConversationStatusPanel 的 Team 分区）。
 *
 * 分歧台账 90：组件原先内联在 v4/ConversationStatusPanel.tsx，现原样外移到 team 模块；面板只留
 * 导入与渲染位。胶囊外壳 StatusCapsule 仍是面板模块的导出；胶囊展开上下文不导出，由面板经属性传入。
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import { PlayIcon, SquareIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useDroraIntl } from "@/i18n/IntlProvider.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { StatusCapsule } from "@/v4/ConversationStatusPanel.js";
import { TEAM_STATUS_I18N_KEYS } from "@/team/team-status-presentation.js";
import { teamRejectionReasonI18nKeyOrUndefined } from "@/team/TeamStagedEditor.js";
import type { TeamCommandOutcome } from "@/team/commands.js";
import type { ConversationStatusPanelTeam } from "@/v4/conversationStatusPanelModel.js";

/** 与面板内 StatusCapsuleContext 同形的最小面：只需重开指定胶囊。 */
interface StatusCapsuleOpenControl {
  setOpen: Dispatch<SetStateAction<string | null>>;
}

export /**
 * Team 胶囊（台账 28：agentsTeamEnabled 五面之一；specs/agents-team.md §19 契约 6、§10 增补）。
 * 上游 v4.0.0 把状态面板改成胶囊行（goal / todo / git / activity），本仓 Team 分区按同一形态
 * 并入：一个会话至多一个团队（§0 team 键单例），模型层只收在途状态（staged 有 timeline
 * bottom dock 钉底、终态由会话流摘要卡与任务列表徽标承载）。
 *
 * 状态归属：停止 / 恢复的失败与理由草稿放在本组件（胶囊常驻，浮层内容仅在打开时挂载），
 * 避免确认弹窗抢走焦点关闭浮层后失败出显丢失；失败时经共享展开身份重新展开 team 胶囊。
 * 行点击经 onOpenTeamPanel 打开 team 侧栏（与摘要卡「打开面板」同一 TeamNavigation 路径，
 * 不造第二条导航）；宿主缺席（手机远控未接线）时行退化为不可点的事实行。
 */
function TeamStatusCapsule({
  team,
  onOpenTeamPanel,
  onHaltTeam,
  onResumeTeam,
  capsuleContext,
}: {
  team: ConversationStatusPanelTeam;
  /**
   * 胶囊展开上下文（面板根 ComposerStatusRow 的 Provider 值，由面板实例传入）。失败出显后要重新展开
   * team 胶囊；面板缺席该 Provider（独立渲染）时为 null，退化为不重开。
   */
  capsuleContext: StatusCapsuleOpenControl | null;
  onOpenTeamPanel?: () => void;
  /**
   * 一键停止（specs/agents-team.md §10 增补，2026-10-26）：宿主注入的 haltTeam 发送
   * （返回 TeamCommandOutcome）。缺席（手机远控/只读）= 不渲染停止钮。二次确认在本组件
   * 内完成（复用侧栏同款文案）；失败经行内 role=alert 出显（§19 契约 5 同款纪律）。
   */
  onHaltTeam?: () => Promise<TeamCommandOutcome>;
  /**
   * 一键恢复（§10 增补二，2026-10-26）：reason 必填（spec §1 产品规则，不因对齐
   * workflow 放松）。缺席 = 不渲染恢复钮；失败出显与停止同一行内 alert。
   */
  onResumeTeam?: (reason: string) => Promise<TeamCommandOutcome>;
}) {
  const { intl } = useDroraIntl();
  const requestConfirmation = useConfirmDialog();
  const [haltFailure, setHaltFailure] = useState<{
    action: "halt" | "resume";
    reasonCode?: string;
  } | null>(null);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeReason, setResumeReason] = useState("");
  const [resumeSending, setResumeSending] = useState(false);
  const statusLabel = intl.formatMessage({ id: TEAM_STATUS_I18N_KEYS[team.status] });
  const reportFailure = (action: "halt" | "resume", reasonCode: string | undefined) => {
    setHaltFailure({ action, ...(reasonCode ? { reasonCode } : {}) });
    // 确认弹窗会让浮层失焦关闭；失败必须可见，重新展开 team 胶囊。
    capsuleContext?.setOpen("team");
  };
  // 二次确认 + 发送 + 失败出显（照 TeamPanel HaltTeamButton 的确认语义；失败文案复用
  // team.panel.commandFailure.* 族，reasonCode 查表兜底同侧栏）。
  const handleHalt = async () => {
    if (onHaltTeam === undefined) return;
    setHaltFailure(null);
    const confirmed = await requestConfirmation({
      title: intl.formatMessage({ id: "team.panel.haltConfirmTitle" }),
      description: intl.formatMessage({ id: "team.panel.haltConfirmBody" }),
      confirmLabel: intl.formatMessage({ id: "team.panel.haltConfirmLabel" }),
      confirmVariant: "destructive",
    });
    if (!confirmed) return;
    const outcome = await onHaltTeam();
    if (outcome.ok) return;
    reportFailure("halt", outcome.ack?.reasonCode);
  };
  // 一键恢复（§10 增补二）：理由必填本地门 + 发送 + 在途防双击；失败与停止共用
  // 行内 alert（action 标签按来源区分），失败后理由输入保留。
  const handleResume = async () => {
    if (onResumeTeam === undefined || resumeSending) return;
    const trimmed = resumeReason.trim();
    if (trimmed === "") return;
    setHaltFailure(null);
    setResumeSending(true);
    const outcome = await onResumeTeam(trimmed);
    setResumeSending(false);
    if (outcome.ok) return;
    reportFailure("resume", outcome.ack?.reasonCode);
  };
  const words = intl.formatMessage(
    { id: "chat.statusPanel.teamRowWords" },
    {
      working: String(team.workingCount),
      members: String(team.memberCount),
      completed: String(team.completed),
      total: String(team.total),
    },
  );
  return (
    <StatusCapsule
      id="team"
      icon={<UsersIcon className="size-4" />}
      label={team.name ?? intl.formatMessage({ id: "chat.statusPanel.team" })}
      secondary={
        team.workingCount > 0
          ? intl.formatMessage(
              { id: "chat.statusPanel.teamWorking" },
              { count: String(team.workingCount) },
            )
          : `${team.completed}/${team.total}`
      }
      tone={team.blockedCount > 0 ? "warning" : undefined}
    >
      <div data-status-section="team" className="px-0.5 pb-1">
        {haltFailure === null ? null : (
          <p
            role="alert"
            className="mb-1 text-ui-caption text-destructive"
            data-testid="status-panel-team-halt-error"
          >
            {intl.formatMessage(
              { id: "team.panel.commandFailure.line" },
              {
                action: intl.formatMessage({ id: `team.panel.action.${haltFailure.action}` }),
                reason: intl.formatMessage({
                  id:
                    haltFailure.reasonCode === undefined
                      ? "team.panel.commandFailure.transport"
                      : (teamRejectionReasonI18nKeyOrUndefined(haltFailure.reasonCode) ??
                        "team.panel.commandFailure.fallback"),
                }),
              },
            )}
          </p>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenTeamPanel}
            disabled={onOpenTeamPanel === undefined}
            data-testid="status-panel-team-row"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-hover disabled:hover:bg-transparent disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <UsersIcon className="size-4 shrink-0 text-foreground-subtle" />
            <span className="min-w-0 flex-1 truncate text-ui-sm text-foreground">
              {team.name ?? intl.formatMessage({ id: "team.ui.title" })}
            </span>
            <span className="shrink-0 text-ui-caption text-foreground-subtle">{statusLabel}</span>
            <span className="shrink-0 text-ui-caption text-foreground-subtlest tabular-nums">
              {words}
            </span>
            {team.blockedCount > 0 ? (
              <span className="shrink-0 text-ui-caption text-warning">
                {intl.formatMessage(
                  { id: "chat.statusPanel.teamBlocked" },
                  { count: String(team.blockedCount) },
                )}
              </span>
            ) : null}
          </button>
          {onHaltTeam === undefined || team.status === "halted" ? null : (
            // 一键停止（§10 增补）：图标钮；pointer-coarse ≥44px 同面板纪律。
            <button
              type="button"
              aria-label={intl.formatMessage({ id: "team.panel.halt" })}
              title={intl.formatMessage({ id: "team.panel.halt" })}
              data-testid="status-panel-team-halt"
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle hover:bg-hover hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              onClick={() => {
                void handleHalt();
              }}
            >
              <SquareIcon className="size-3.5" />
            </button>
          )}
          {onResumeTeam === undefined || team.status !== "halted" ? null : (
            // 一键恢复（§10 增补二）：停止钮的对称位；点开理由输入行（理由必填，
            // spec §1）。active/escalated 不出（与停止钮互斥呈现）。
            <button
              type="button"
              aria-label={intl.formatMessage({ id: "team.panel.resume" })}
              title={intl.formatMessage({ id: "team.panel.resume" })}
              aria-expanded={resumeOpen}
              data-testid="status-panel-team-resume"
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              onClick={() => setResumeOpen((value) => !value)}
            >
              <PlayIcon className="size-3.5" />
            </button>
          )}
        </div>
        {resumeOpen && onResumeTeam !== undefined && team.status === "halted" ? (
          // 恢复理由行（§10 增补二）：输入 + 提交，空白禁提交、在途防双击；失败后
          // 输入保留。成功后投影翻 active，本行随 halted 消失自然卸载。
          <div className="mt-1 flex items-center gap-2">
            <input
              type="text"
              value={resumeReason}
              onChange={(event) => setResumeReason(event.target.value)}
              disabled={resumeSending}
              aria-label={intl.formatMessage({ id: "team.panel.resumeReasonLabel" })}
              placeholder={intl.formatMessage({ id: "team.panel.resumeReasonPlaceholder" })}
              data-testid="status-panel-team-resume-reason"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void handleResume();
                }
              }}
              className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 text-ui-sm text-foreground placeholder:text-foreground-subtlest focus-visible:border-ring focus-visible:outline-none pointer-coarse:min-h-11"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={resumeSending || resumeReason.trim() === ""}
              onClick={() => {
                void handleResume();
              }}
              data-testid="status-panel-team-resume-submit"
              className="pointer-coarse:min-h-11"
            >
              {intl.formatMessage({ id: "team.panel.resume" })}
            </Button>
          </div>
        ) : null}
      </div>
    </StatusCapsule>
  );
}
