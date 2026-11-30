/**
 * Agents Team 的侧栏 tab 类型（specs/agents-team.md §10 及增补四）：一条对话的 team 面板 tab 与
 * 成员 transcript tab 的形状与打开请求。
 *
 * 分歧台账 90：这些声明原先内联在 lib/workspaceSidePane.ts，现原样外移；上游文件与消费方经类型导入引用。
 */

/**
 * 一条对话的 team 面板 tab（specs/agents-team.md §10：TeamPanel 是 team 的专属显示面）。
 *
 * 身份是**对话**（`parentSessionId`）：一条对话只有一个 team 视图，所以重复打开幂等地
 * 聚焦同一个 tab——与 `workflow-directory` 同构。tab **不携带任何 team 数据**：面板自己读
 * 父会话投影的 team 键（conversation snapshot.team，唯一数据通道，spec §10「不走第二条
 * 真相通道」），因此冷恢复 / 断线 resync 后自动跟随最新投影，不存在冻结的过期名单可显示。
 *
 * GC：同 `workflow-run`，**没有**——team 投影缺席（旧 CLI / 灰度关 / 归档出投影）时面板
 * 显示诚实空态而不是自动消失；可见性已按 `parentSessionId` 收窄，不会泄漏到别的对话里。
 */
export interface TeamSidePaneTab {
  id: string;
  type: "team";
  ownerTaskId?: string | null;
  openedAt?: number;
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  parentSessionId: string;
}

/**
 * 一个团队成员的 transcript tab（specs/agents-team.md §10 增补四，2026-10-26；照
 * workflow-actor-session 先例）。身份 = (workspace, lead 会话, memberName)——重复点击
 * 同一成员幂等聚焦；`childSessionId` 是打开时刻已知值，缺席由面板按实时投影自愈
 * （actorSessionId 同款 slot 语义）。GC 与 team tab 同门（按 parentSessionId）。
 */
export interface TeamMemberSidePaneTab {
  id: string;
  type: "team-member";
  ownerTaskId?: string | null;
  openedAt?: number;
  workspaceKey: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  parentSessionId: string;
  /** 成员显示名：tab 身份与标题；同时是花名册联接键与 sendTeamMessage 的 to。 */
  memberName: string;
  /** 打开时刻已知的成员会话 id；缺席时面板从实时投影自愈（照 actorSessionId）。 */
  childSessionId?: string;
}

export interface OpenTeamSideTabRequest {
  parentSessionId: string;
}

export interface OpenScopedTeamSideTabRequest extends OpenTeamSideTabRequest {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
}

export interface OpenTeamMemberSideTabRequest {
  parentSessionId: string;
  memberName: string;
  childSessionId?: string;
}

export interface OpenScopedTeamMemberSideTabRequest extends OpenTeamMemberSideTabRequest {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
}
