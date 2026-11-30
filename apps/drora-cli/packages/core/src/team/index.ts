/**
 * Agents Team 内核的公开出口（specs/agents-team.md；v2 组装根集中制——bootstrap 经
 * `@drora/core/team` 装配，上游镜像文件零编辑）。
 *
 * 分歧台账 90：这些导出原先追加在 core 根出口 src/index.ts 末尾，现原样移到本子路径入口，
 * 根出口回到上游原文（与同包 `./persona`、`./session-control` 子路径同一做法）。
 */
// Agents Team（specs/agents-team.md；v2 组装根集中制——bootstrap 经这些入口装配，上游镜像文件零编辑）
export { TeamHub } from "./hub.js";
export { readTeamHistoryPage } from "./history.js";
export { createTeamMemberPort } from "./member-port.js";
export {
  createTeamCollabToolEntries,
  createTeamLeadToolEntries,
  createTeamManagerToolEntries,
} from "./team-tools.js";
// 2026-10-21 缺口8（spec §14）：成员消息 sink（subagent_reply_steer 禁令承载），测试直连断言 presentation。
export { createTeamMemberMessageSink } from "./member-sink.js";
export { MEMBER_STEER_PRESENTATION } from "./message-format.js";
export { teamPortError } from "./errors.js";
export { TEAM_KERNEL_LIMITS } from "./types.js";
export type { TeamInternalLimits, TeamMailboxEntry } from "./types.js";
// PR-2.3a：hub 内部态 → v4 wire 投影的纯函数（bootstrap 投影桥经此消费；β 帧装配挂 PR-2.3b）。
export {
  DEFAULT_TEAM_PROJECTION_LIMITS,
  mailboxTailWindowOf,
  projectTeam,
  trimBoardTasks,
} from "./projection.js";
export type {
  TeamProjectionArtifactsInput,
  TeamProjectionLimits,
  TeamProjectionMailboxInput,
  TeamProjectionMemberInput,
  TeamProjectionRecordInput,
  TeamProjectionTaskInput,
} from "./projection.js";
// M3 PR-3.1：journal 持久化与 lead resume 恢复（install.ts 经这些入口接线 journal 通道）。
// TEAM_MAILBOX_ENTRY_TYPE/readPersistedMailboxEntries：§21 A13 B 案冷恢复对账读取面
//（写入方 bootstrap install persistMailboxEntry，读取方 install 冷恢复建态后对账）。
export {
  createTeamJournalSessionStoreSink,
  parseTeamJournalEntries,
  readPersistedMailboxEntries,
  readTeamJournalEvents,
  replayTeamJournal,
  restoreAgentsTeamFromJournal,
  taskJournalFactOf,
  TEAM_JOURNAL_ENTRY_TYPE,
  TEAM_MAILBOX_ENTRY_TYPE,
} from "./journal.js";
export type {
  TeamJournalEvent,
  TeamJournalEventDraft,
  TeamJournalPayload,
  TeamJournalReplayResult,
  TeamJournalRestoreOutcome,
  TeamJournalSessionStoreSink,
  TeamJournalTaskFact,
  TeamJournalWriter,
} from "./journal.js";
export type { AgentRuntimeInternal } from "../runtime/internal.js";
