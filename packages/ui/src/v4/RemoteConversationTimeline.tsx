// 远控展示适配层：复用 v4 实时消息列表，不在 UI 包里持有 relay 或会话状态。
import { useMemo, type ReactNode } from "react";
import type { Locale } from "@drora/shared";
import type {
  CommandAck,
  ConversationRow,
  ConversationRowTarget,
  ConversationSnapshot,
  SessionPhase,
  V4ConversationFileRewindPreviewResult,
} from "@drora/shared/drora-protocol-v4";
import type { ModelSelectionView } from "@drora/services";
import { TooltipProvider } from "@/components/ui/tooltip.js";
import { DroraIntlProvider } from "@/i18n/IntlProvider.js";
import { DEFAULT_CODE_PREVIEW_SETTINGS } from "@/lib/codePreviewSettings.js";
import { ComposerStatusRow, ConversationStatusPanel } from "@/v4/ConversationStatusPanel.js";
import { ConversationTimeline } from "@/v4/ConversationTimeline.js";
import { TeamConversationSummary } from "@/team/index.js";
import { useRemoteTeamHistoryConnection } from "@/hooks/useRemoteTeamHistoryConnection.js";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";
import { PluginReferenceIconProvider } from "@/v4/pluginReferenceIconContext.js";
import type { AssistantFeedbackHandler } from "@/v4/ConversationRowView.js";

export type RemoteStatusSnapshot = Pick<
  ConversationSnapshot,
  "goal" | "plan" | "backgroundWorks" | "subagents" | "availability" | "team" | "activityAvatarDismissed"
>;

export interface RemoteConversationTimelineProps {
  rows: readonly ConversationRow[];
  totalCount: number;
  sessionKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  locale: Locale;
  theme: "light" | "dark";
  sessionPhase?: SessionPhase;
  modelSelectionView?: ModelSelectionView | null;
  statusSnapshot?: RemoteStatusSnapshot | null;
  // 适配原因（上游 v4.2.0）：状态面板删掉了 gitSummary / gitDirtyFileCount / gitWorktreeChangeSummary /
  // onRefreshGit / onOpenGitReview 这组属性，Git 概览并入「文件变更」胶囊，由快照的 latestFileChanges 加
  // fileChangesContext 驱动。本适配层在工作区服务 Provider 之外渲染（见文件头），而那个胶囊一挂载就读
  // 工作区服务（useWorkspaceServices），所以这里既不收这组属性、也不传 fileChangesContext：面板据此不渲染
  // 变更胶囊，而不是在没有服务的地方抛错。
  onPauseGoal?: () => void;
  onResumeGoal?: () => void;
  onCancelBackgroundWork?: (workId: string) => void;
  headerSlot?: ReactNode;
  bottomDock?: ReactNode;
  canLoadOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => Promise<void> | void;
  /** 助手消息赞/踩（v4 setAssistantFeedback；缺省不渲染 feedback 按钮——capability 降级）。 */
  onFeedbackChange?: AssistantFeedbackHandler;
  /** 从 assistant 消息分叉（v4 forkAssistant；缺省不渲染 fork 按钮）。 */
  onFork?: (target: ConversationRowTarget) => void;
  /** user 行「进入编辑」入口（缺省不渲染编辑入口。§33.18.13）。
   *  修复原因：上游 v3.18.0 把行内编辑迁入 composer-edit-mode——ConversationRowView 的
   *  onEdit 回调只携带 target（begin-edit 语义），newText/attachments/rewind 由编辑会话
   *  承接，不再经行级回调透传；本远端回放组件对齐该契约，旧的多参签名无人能再触达。 */
  onEdit?: (target: ConversationRowTarget) => Promise<void> | void;
  /** 撤销预览（v4 conversationFileRewindPreviewV4；缺省=撤销钮不渲染。§33.18.13）。 */
  previewFileRewind?: (
    target: ConversationRowTarget,
  ) => Promise<V4ConversationFileRewindPreviewResult>;
  /** 撤销应用（v4 applyFileRewind 命令；workspace-only 不截断历史。§33.18.13）。 */
  applyFileRewind?: (target: ConversationRowTarget) => Promise<CommandAck>;
}

export function RemoteConversationTimeline({
  rows,
  totalCount,
  sessionKey,
  workspacePath,
  workspaceIdentity,
  locale,
  theme,
  sessionPhase,
  modelSelectionView,
  statusSnapshot,
  onPauseGoal,
  onResumeGoal,
  onCancelBackgroundWork,
  headerSlot,
  bottomDock,
  canLoadOlder,
  loadingOlder,
  onLoadOlder,
  onFeedbackChange,
  onFork,
  onEdit,
  previewFileRewind,
  applyFileRewind,
}: RemoteConversationTimelineProps) {
  const teamHistoryConnection = useRemoteTeamHistoryConnection({
    workspacePath,
    workspaceIdentity,
    sessionId: sessionKey,
  });
  // 修复原因（上游 v4.0.0 适配）：上游把状态面板改成输入框上方的胶囊行，删掉了
  // layoutMode / summaryPanelVariantOverride / onVariantChange 与 ConversationTimeline 的
  // summaryPanelLayout，摘要变体状态随之作废；胶囊只在有内容时渲染，不再需要先用
  // buildConversationStatusPanelModel().hasContent 判空。本远端回放组件照上游
  // SessionPane 的只读形态，把状态胶囊包进 ComposerStatusRow（同一输入框一次只开一个详情）。
  const rowContext = useMemo<ConversationRowRenderContext>(
    () => ({
      workspacePath,
      workspaceIdentity,
      sessionId: sessionKey,
      theme,
      codePreviewSettings: DEFAULT_CODE_PREVIEW_SETTINGS,
      modelSelectionView,
      // §32.51 本组件即手机远控页时间线：操作行常显（官方 compactForRemoteControl）。
      compactForRemoteControl: true,
      // §33.18.13 撤销钩子经行上下文注入（ConversationFileSummaryPanel 按
      // applyFileRewind && previewFileRewind 门控撤销钮；与桌面 SessionPane 同模式）。
      previewFileRewind,
      applyFileRewind,
    }),
    [
      workspacePath,
      workspaceIdentity,
      sessionKey,
      theme,
      modelSelectionView,
      previewFileRewind,
      applyFileRewind,
    ],
  );

  return (
    <DroraIntlProvider initialLocale={locale}>
      <TooltipProvider delayDuration={0}>
        <PluginReferenceIconProvider value={null}>
          <div className="@container/conversation relative flex min-h-0 flex-1 flex-col">
            <ComposerStatusRow key={sessionKey}>
              <ConversationStatusPanel
                workspacePath={workspacePath}
                workspaceIdentity={workspaceIdentity}
                goal={statusSnapshot?.goal ?? null}
                plan={statusSnapshot?.plan ?? null}
                backgroundWorks={statusSnapshot?.backgroundWorks ?? []}
                // 与上游 SessionPane 的接线一致：活动头像的「已收起」状态随快照下发。
                activityAvatarDismissed={statusSnapshot?.activityAvatarDismissed}
                runningSubagents={statusSnapshot?.subagents?.running ?? []}
                // §21 A4（2026-10-24，specs/agents-team.md）：手机远控状态面此前漏传 team
                // prop——team 分区整体缺席，与 §19 契约 6B 登记的「不可点事实行」退化形态
                // 不符。数据面就绪（RemoteStatusSnapshot 的 Pick 含 "team"）；不传
                // onOpenTeamPanel（手机远端 timeline 无 shell 导航端口），即得不可点退化
                // 事实行——模型层既有过滤照常（TEAM_LIVE_STATUSES 只收在途）。
                team={statusSnapshot?.team ?? null}
                onPauseGoal={
                  statusSnapshot?.availability?.pauseGoal.allowed ? onPauseGoal : undefined
                }
                onResumeGoal={
                  statusSnapshot?.availability?.resumeGoal.allowed ? onResumeGoal : undefined
                }
                onCancelBackgroundWork={onCancelBackgroundWork}
              />
            </ComposerStatusRow>
            <ConversationTimeline
              footerSlot={
                statusSnapshot?.team ? (
                  <TeamConversationSummary
                    key={`${sessionKey}:${statusSnapshot.team.teamId}`}
                    team={statusSnapshot.team}
                    connection={teamHistoryConnection}
                    target={{ workspacePath, workspaceIdentity, parentSessionId: sessionKey }}
                  />
                ) : null
              }
              rows={rows}
              totalCount={totalCount}
              sessionKey={sessionKey}
              rowContext={rowContext}
              sessionPhase={sessionPhase}
              headerSlot={headerSlot}
              bottomDock={bottomDock}
              onFeedbackChange={onFeedbackChange}
              onFork={onFork}
              onEdit={onEdit}
              canLoadOlder={canLoadOlder}
              loadingOlder={loadingOlder}
              onLoadOlder={onLoadOlder}
            />
          </div>
        </PluginReferenceIconProvider>
      </TooltipProvider>
    </DroraIntlProvider>
  );
}
