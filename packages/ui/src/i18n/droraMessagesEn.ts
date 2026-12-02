/**
 * Drora 自研文案表（v3.18.0 合并保留块）。上游语言包没有这些键，键集与顺序取自合并前 HEAD，
 * 勿手工增删——上游合并时按本表整体对账。
 *
 * 分歧台账 90：本表原先内联在 en-US.ts／zh-CN.ts 末尾，现原样外移到本文件，官方语言包只在
 * 原位置保留一行展开（`...droraMessagesEn`），键的优先级与原先内联时相同。
 * Agents Team 的文案另见 teamMessages.ts（同一做法）。
 *
 * 按语言各一个文件（单文件行数上限 800）：en 见 droraMessagesEn.ts，zh 见 droraMessagesZh.ts。
 */

export const droraMessagesEn: Record<string, string> = {
  "chat.composer.addTeam": "Build team",
  "chat.selections.openVerifiedSource": "Verify and open source",
  "chat.statusPanel.team": "Team",
  "chat.statusPanel.teamBlocked": "{count} blocked",
  "chat.statusPanel.teamRowWords": "members {working}/{members} · tasks {completed}/{total}",
  "chat.statusPanel.teamWorking": "{count} working",
  // drora.error.modelSuspiciousEmpty：上游 v3.18.0 的 requestSecurityMessagesEnUS 已导出该键，
  // 尾部 spread 会覆盖此处置写的同键——直接交给 spread 提供，避免 TS2783 重复键。
  "remote.serverWorkspacesTitle": "Server workspaces",
  "settings.agentsTeamEnabled": "Agents Team (experimental)",
  "settings.agentsTeamEnabledDescription":
    "Enable /team multi-agent collaboration and the team panel (off by default). The gate is snapshotted when an agent process is created: new sessions inside already-open windows stay disabled — restart the app or open a new window; an explicit CLI agentsTeam.enabled value still takes precedence.",
  "settings.desktopPet": "Desktop pet",
  "settings.desktopPet.compatibility":
    "Every pet uses the Codex format. Import pet.json (v1/v2), legacy avatar.json or a spritesheet directly; v2 adds 16-direction pointer following. Built-ins also export as standard pet packs.",
  "settings.desktopPet.create": "Create pet",
  "settings.desktopPet.delete": "Delete",
  "settings.desktopPet.error":
    "Pet operation failed. Check the artwork format, dimensions and file permissions, then retry.",
  "settings.desktopPet.export": "Export",
  "settings.desktopPet.folder": "Open folder",
  "settings.desktopPet.guide": "Creation guide",
  "settings.desktopPet.importImage": "Import spritesheet",
  "settings.desktopPet.importPack": "Import pet folder",
  "settings.desktopPet.invalid":
    "{count} pet folders could not be loaded. Check their manifests and spritesheets.",
  "settings.desktopPet.refresh": "Refresh",
  "settings.desktopPet.reset": "Reset",
  "settings.desktopPet.size": "Pet size",
  "settings.desktopPet.unavailable": "Pet unavailable",
  "settings.desktopPet.upgrade": "Upgrade to v2",
  "settings.desktopPetCharacter": "Pet character",
  "settings.desktopPetCharacterDescription":
    "Choose a built-in character or a Codex-compatible custom pet.",
  "settings.desktopPetDescription":
    "Follow task activity on the desktop. Click to view tasks, drag to move, or right-click for options.",
  "settings.drora.advanced.hint": "Preview · Application · Export · Restore defaults",
  "settings.drora.advanced.title": "Advanced",
  "settings.drora.application.applied": "Applied",
  "settings.drora.application.noWorkspace":
    "Open a local workspace to check session application status.",
  "settings.drora.application.notApplied": "Not applied (no available execution record)",
  "settings.drora.application.omittedReasonCompileFailed":
    "Stored persona failed to compile (this turn used the built-in product persona)",
  "settings.drora.application.omittedReasonPermission": "Execution permission not granted",
  "settings.drora.application.omittedReasonUninitialized": "Persona not initialized",
  "settings.drora.application.omittedReasonUnknown": "Unknown reason",
  "settings.drora.application.omittedWithReason": "Omitted: {reason}",
  "settings.drora.application.query": "Check",
  "settings.drora.application.queryFailed": "Query failed: {message}",
  "settings.drora.application.savedVersion":
    "Saved version: revision {revision} (template v{template})",
  "settings.drora.application.savedVersionHint":
    "Saving only updates the material; sessions apply it when a new turn is captured. Turns already frozen stay unchanged.",
  "settings.drora.application.sessionPlaceholder": "Session ID",
  "settings.drora.application.title": "Application status",
  "settings.drora.application.turnDescription":
    "Check whether the specified session and turn applied the Drora persona while executing. Execution records exist only at runtime and show as not applied after a restart.",
  "settings.drora.application.turnPlaceholder": "Turn ID",
  "settings.drora.application.turnTitle": "Application status of a specific session/turn",
  "settings.drora.application.uninitialized":
    "Not initialized yet; sessions use the built-in product persona while executing.",
  "settings.drora.divergence.description":
    "The saved version is revision {latest}; your draft is based on revision {base}. Keep editing the draft, or discard it and load the latest.",
  "settings.drora.divergence.discardDraft": "Discard draft and load latest",
  "settings.drora.divergence.draftValue": "Draft",
  "settings.drora.divergence.keepDraft": "Keep draft and continue editing",
  "settings.drora.divergence.savedValue": "Saved",
  "settings.drora.divergence.title": "The service has a newer version",
  "settings.drora.execution.description":
    "Applies to new or truly reloaded sessions. Sessions already open keep the permission they were started with and are not changed by this switch.",
  "settings.drora.execution.label": "Enable Drora persona in sessions",
  "settings.drora.execution.privacy":
    "When enabled, Drora's personalized content is sent to the currently selected model and may be retained with the original diagnostics.",
  "settings.drora.export.action": "Export JSON",
  "settings.drora.export.canceled": "Canceled; no file was saved.",
  "settings.drora.export.code": "Export failed ({code}).",
  "settings.drora.export.description":
    "Creates a read-only JSON snapshot (current core, communication defaults, format version and omission counts) without chat transcripts, learning evidence or credentials; saved through the system save dialog, 256 KiB max. Importing is not supported.",
  "settings.drora.export.failed": "Saving the file failed: {message}",
  "settings.drora.export.failedPlain": "Saving the file failed.",
  "settings.drora.export.noData":
    "No data yet: the persona is not initialized, so no export was created. Exporting never initializes the persona.",
  "settings.drora.export.pending": "Exporting…",
  "settings.drora.export.saved": "Saved.",
  "settings.drora.export.savedPath": "Saved: {path}",
  "settings.drora.export.title": "Export persona",
  "settings.drora.export.unsupported": "This platform cannot save files, so export is unavailable.",
  "settings.drora.forget.confirmDescription":
    "This is a logical undo: it clears the app-accessible saved value and candidates for this key. It does not delete chat history, project memory, or diagnostics, and it is not a media-level erase; turns already frozen stay unchanged.",
  "settings.drora.forget.confirmTitle": 'Forget "{key}"?',
  "settings.drora.identity.cancel": "Discard changes",
  "settings.drora.identity.counter": "{count}/{max}",
  "settings.drora.identity.description":
    "Name, self-description and three expression options, saved automatically: selects commit on change, text commits on blur. Identity, principles and boundaries come from the product template and can be reviewed under Advanced; free-form prompt editing is not available.",
  "settings.drora.identity.directness": "Directness",
  "settings.drora.identity.directness.balanced": "Balanced",
  "settings.drora.identity.directness.direct": "Direct",
  "settings.drora.identity.directness.gentle": "Gentle",
  "settings.drora.identity.directnessDescription":
    "How directly conclusions and disagreements are stated.",
  "settings.drora.identity.displayName": "Name",
  "settings.drora.identity.displayNameDescription":
    "The name Drora uses for itself in conversations.",
  "settings.drora.identity.humor": "Humor",
  "settings.drora.identity.humor.light": "Light",
  "settings.drora.identity.humor.off": "Off",
  "settings.drora.identity.humorDescription": "How much light-hearted expression is allowed.",
  "settings.drora.identity.initialize": "Initialize persona",
  "settings.drora.identity.initializeHint":
    "Custom fields can be saved after initialization. Opening this page alone neither initializes nor enables execution.",
  "settings.drora.identity.initializing": "Initializing…",
  "settings.drora.identity.resetDefaults": "Restore product defaults",
  "settings.drora.identity.resetting": "Restoring…",
  "settings.drora.identity.save": "Save",
  "settings.drora.identity.savedRevision": "Saved version: revision {revision}",
  "settings.drora.identity.saving": "Saving…",
  "settings.drora.identity.selfDescription": "Self description",
  "settings.drora.identity.selfDescriptionDescription":
    "Used as material, not instructions: describe how you want Drora to position itself. Leave empty to use the template's self positioning.",
  "settings.drora.identity.title": "Who Drora is",
  "settings.drora.identity.uninitialized":
    "Not initialized yet; the built-in product persona is in use",
  "settings.drora.identity.warmth": "Warmth",
  "settings.drora.identity.warmth.balanced": "Balanced",
  "settings.drora.identity.warmth.restrained": "Restrained",
  "settings.drora.identity.warmth.warm": "Warm",
  "settings.drora.identity.warmthDescription": "How close the conversation feels.",
  "settings.drora.learning.budget":
    "Today's learning budget (UTC): {attempts}/{attemptsMax} model attempts · input {input}/{inputMax} · output {output}/{outputMax} tokens",
  "settings.drora.learning.counters":
    "Learning activity in this process: received {received} · dropped (queue full) {dropped} · applied {applied} · no change {noChange} · rejected {rejected}",
  "settings.drora.learning.description":
    "When on, Drora gets bounded learning opportunities from ordinary successful turns and only infers the four communication defaults above. It creates no experiences or memory pages and never changes the core identity, tool permissions, or execution scope. Learning has a daily budget cap; turning it off stops new intake and submission and revokes unfinished learning work.",
  "settings.drora.learning.disable": "Turn off",
  "settings.drora.learning.disabling": "Turning off…",
  "settings.drora.learning.enable": "Turn on",
  "settings.drora.learning.enabling": "Turning on…",
  "settings.drora.learning.sourcesCount": "Merged sources: {count}",
  "settings.drora.learning.title": "Automatic learning",
  "settings.drora.loading": "Loading Drora persona…",
  "settings.drora.notice.code": "Operation failed ({code}).",
  "settings.drora.notice.conflict":
    "Save conflict: the service already has a newer version. Your draft was kept; compare and choose to keep or discard it.",
  "settings.drora.notice.initialized": "Persona initialized.",
  "settings.drora.notice.outcomeUnknown":
    "Save outcome is unknown (outcome_unknown): the result was not confirmed. Saving again reuses the same mutation id for an idempotent replay instead of writing twice; edit the content first if you want to abandon it.",
  "settings.drora.notice.rpc": "Operation failed: {message}",
  "settings.drora.notice.saved":
    "Saved. Takes effect on the next new turn; turns already in progress are not rewritten.",
  "settings.drora.notice.unchanged": "Content unchanged; no new revision was created.",
  "settings.drora.notice.uninitialized":
    "The persona is not initialized yet. Initialize it before saving.",
  "settings.drora.policy.cascade.action": "Turn off usage permission",
  "settings.drora.policy.cascade.description":
    "Turning off the usage permission also turns off automatic learning in the same transaction: new learning intake and submission stop immediately, all learning leases are revoked, and uncommitted learning candidates and workloads are cleared. Explicitly saved communication defaults are kept; turns already frozen stay unchanged. Turning the permission back on does not restore automatic learning.",
  "settings.drora.policy.cascade.title": "Turn off usage permission?",
  "settings.drora.policy.description":
    "Communication defaults are only injected into new turns while this permission is on. A switch takes effect on the next new turn; turns already frozen stay unchanged. The current value is read from the service; changes made in other windows appear after a refresh.",
  "settings.drora.policy.disable": "Turn off",
  "settings.drora.policy.disabling": "Turning off…",
  "settings.drora.policy.enable": "Turn on",
  "settings.drora.policy.enabling": "Turning on…",
  "settings.drora.policy.notice.conflict":
    "The usage permission was changed in another window: the revision has been re-read; click again to apply your choice.",
  "settings.drora.policy.notice.saved":
    "Submitted. The switch takes effect on the next new turn; turns already frozen stay unchanged.",
  "settings.drora.policy.notice.unchanged":
    "The service already has this state; no new revision was created.",
  "settings.drora.policy.notice.uninitialized":
    "The persona is not initialized yet. Initialize it before changing the usage permission.",
  "settings.drora.policy.state.off": "Currently off (read from the service)",
  "settings.drora.policy.state.on": "Currently on (read from the service)",
  "settings.drora.policy.state.savedOff": "Submitted in this session: off (applies to new turns)",
  "settings.drora.policy.state.savedOn": "Submitted in this session: on (applies to new turns)",
  "settings.drora.policy.state.unchangedOff":
    "The service is already off (this submission had no content change)",
  "settings.drora.policy.state.unchangedOn":
    "The service is already on (this submission had no content change)",
  "settings.drora.policy.state.unknown":
    "Current effective value unknown (read failed; the service is authoritative)",
  "settings.drora.policy.title": "Preference injection",
  "settings.drora.preferences.allowLearning": "Allow learning",
  "settings.drora.preferences.allowing": "Allowing…",
  "settings.drora.preferences.collaborationStyle": "Collaboration style",
  "settings.drora.preferences.collaborationStyle.direct_answer": "Answer first",
  "settings.drora.preferences.collaborationStyle.explain_tradeoffs": "Explain trade-offs",
  "settings.drora.preferences.collaborationStyle.step_by_step": "Step by step",
  "settings.drora.preferences.collaborationStyleDescription": "How answers are organized.",
  "settings.drora.preferences.currentValue": "Current value: {value}",
  "settings.drora.preferences.description":
    "Four communication defaults saved automatically: selects commit on change, the address commits on blur; forgetting stays explicit. They take effect on the next new turn, and turns already frozen stay unchanged. The concrete request at hand always takes precedence over these defaults.",
  "settings.drora.preferences.disputedBadge":
    "Conflicting inferred values; injection paused for this key",
  "settings.drora.preferences.disputedHint":
    'Resolve the conflict via "Save" or "Forget": both clear the dispute and advance the revision; the automatic value itself is not kept.',
  "settings.drora.preferences.epistemic.explicit": "Explicit",
  "settings.drora.preferences.epistemic.inferred": "Inferred",
  "settings.drora.preferences.explanationDetail": "Explanation detail",
  "settings.drora.preferences.explanationDetail.balanced": "Balanced",
  "settings.drora.preferences.explanationDetail.concise": "Concise",
  "settings.drora.preferences.explanationDetail.detailed": "Detailed",
  "settings.drora.preferences.explanationDetailDescription": "How detailed explanations are.",
  "settings.drora.preferences.forget": "Forget",
  "settings.drora.preferences.forgetting": "Forgetting…",
  "settings.drora.preferences.forgottenValue": "Forgotten (can be set again)",
  "settings.drora.preferences.loadFailed": "Failed to load communication defaults ({code}).",
  "settings.drora.preferences.notSet": "Not set",
  "settings.drora.preferences.notice.forgotten":
    "Preference forgotten (a logical undo). Only later turns are affected; turns already frozen, chat history and project memory stay unchanged.",
  "settings.drora.preferences.pendingCandidate":
    "One suggestion awaits confirmation: {value} (resolve via Save or Forget; automatic content is only kept after your confirmation)",
  "settings.drora.preferences.preferredAddress": "Preferred address",
  "settings.drora.preferences.preferredAddressDescription":
    "How Drora addresses you; 1–40 characters (Unicode code points).",
  "settings.drora.preferences.preferredAddressInvalid":
    "The address cannot be empty. Use Forget to clear it.",
  "settings.drora.preferences.preferredAddressPlaceholder": "Not set",
  "settings.drora.preferences.provenance.extraction": "Source: automatic extraction",
  "settings.drora.preferences.provenance.settings": "Source: saved in settings",
  "settings.drora.preferences.replyLanguage": "Reply language",
  "settings.drora.preferences.replyLanguage.en-US": "English",
  "settings.drora.preferences.replyLanguage.follow_user": "Follow the user's message",
  "settings.drora.preferences.replyLanguage.zh-CN": "中文",
  "settings.drora.preferences.replyLanguageDescription": "The language Drora replies in.",
  "settings.drora.preferences.save": "Save",
  "settings.drora.preferences.saving": "Saving…",
  "settings.drora.preferences.suppressedBadge": "Automatic learning suppressed for this key",
  "settings.drora.preferences.title": "How it talks",
  "settings.drora.preferences.uninitializedHint":
    "The persona is not initialized yet; initialize it before saving or forgetting communication defaults, or changing the usage permission.",
  "settings.drora.presets.active": "Active",
  "settings.drora.presets.confirmAction": "Switch",
  "settings.drora.presets.confirmDescription":
    "This replaces the five persona core fields with “{name}” and explicitly overwrites all four communication preferences (auto-learning stops for overwritten keys; change them below anytime).",
  "settings.drora.presets.confirmTitle": "Switch persona preset",
  "settings.drora.presets.description":
    "Six built-in persona starting points, one click to switch; keep customizing below after applying",
  "settings.drora.presets.overwriteHint":
    "Applying overwrites the persona core and the four communication preferences; takes effect on the next turn (no restart needed).",
  "settings.drora.presets.result.applied": "Applied “{name}”; effective on the next turn.",
  "settings.drora.presets.result.failed":
    "Apply failed: please retry later; unfinished steps are safe to retry.",
  "settings.drora.presets.result.failedWithCode":
    "Apply failed ({code}). Please retry later; unfinished steps are safe to retry.",
  "settings.drora.presets.result.partial":
    "Partially applied: persona core updated; failed preference keys: {keys} (retry below)",
  "settings.drora.presets.title": "Persona presets",
  "settings.drora.preview.disclaimer":
    "Deterministic compilation of the local template; no model requests. The preview is not a guarantee of actual output.",
  "settings.drora.preview.empty": "Generating preview…",
  "settings.drora.preview.failed": "Preview failed ({code}).",
  "settings.drora.preview.title": "Preview",
  "settings.drora.refresh": "Reload",
  "settings.drora.reset.confirmAction": "Restore defaults",
  "settings.drora.reset.confirmDescription":
    "The five fields will be reset to the product defaults and a new revision is created. This does not change the execution permission, communication defaults or other settings.",
  "settings.drora.reset.confirmTitle": "Restore product defaults?",
  "settings.drora.reset.description":
    "Resets the five identity fields to the product defaults and creates a new revision. This does not change the execution permission, communication defaults or other settings.",
  "settings.drora.reset.title": "Restore product defaults",
  "settings.drora.retry": "Retry",
  "settings.drora.revert": "Revert to the saved value",
  "settings.drora.title": "Drora Persona",
  "settings.drora.unavailable": "Persona management is not supported on this connection.",
  "sidePane.team": "Team",
  "team.board.completed": "Completed",
  "team.board.inProgress": "In progress",
  "team.board.pending": "Pending",
  "team.commandFailure.nameRedirect": "The member was renamed; retry with the new name",
  "team.commandFailure.persistFailed": "Mailbox persistence failed; the message was not delivered",
  "team.commandFailure.targetRetired":
    "The target member was removed; the message cannot be delivered",
  "team.commandFailure.teamHalted": "The team is halted; resume it before delivering messages",
  "team.history.kind.final_report_delivered": "Final report delivered to the lead session",
  "team.history.kind.final_report_dispatched": "Final report dispatched to the manager",
  "team.history.kind.message_dropped": "Message dropped (sender no longer on the team)",
  "team.member.state.removed": "Removed",
  "team.member.state.spawning": "Starting",
  "team.member.state.terminal": "Idle",
  "team.member.state.working": "Working",
  "team.memberPane.back": "Back to team",
  "team.memberPane.inputPending": "Message sending is not wired up yet; coming soon",
  "team.memberPane.inputPlaceholder": "Message {name} (delivered via the lead's team mailbox)",
  "team.memberPane.inputReady": "Press Enter to send; delivered via the lead's team mailbox",
  "team.memberPane.memberAbsent.body":
    "{name} is no longer on the team roster and has no transcript to review.",
  "team.memberPane.memberAbsent.title": "Member session not found",
  "team.memberPane.notStarted.body":
    "{name}'s session has not appeared yet; the transcript will attach automatically once it does.",
  "team.memberPane.notStarted.title": "Member has not started",
  "team.memberPane.send": "Send",
  "team.memberPane.sendFailed.fallback":
    "The request was rejected (unknown reason). Your input is kept — try again later",
  "team.memberPane.sendFailed.line": "Message not delivered: {reason}",
  "team.memberPane.sendFailed.transport":
    "The connection is unavailable and the message was not sent. Your input is kept — resend once reconnected",
  "team.memberPane.teamAbsent.body":
    "This conversation has no team projection, so the member session cannot be located.",
  "team.memberPane.teamAbsent.title": "Team projection unavailable",
  "team.panel.action.halt": "Stop team",
  "team.panel.action.resume": "Resume team",
  "team.panel.action.stop": "Remove member",
  "team.panel.aria": "Agents Team {teamId}",
  "team.panel.commandFailure.fallback": "The action did not complete (unknown reason). Try again",
  "team.panel.commandFailure.line": '"{action}" did not complete: {reason}',
  "team.panel.commandFailure.transport":
    "The command could not be sent: the connection is unavailable. Reconnect and try again",
  "team.panel.empty.body":
    "This conversation has no team projection. Assemble one with /team and its status will show up here.",
  "team.panel.empty.title": "No team yet",
  "team.panel.escalationBody":
    "The team hit a situation that needs a human decision and is paused: resume it with a reason, or halt the team.",
  "team.panel.escalationTitle": "The team escalated and needs you",
  "team.panel.halt": "Halt team",
  "team.panel.haltConfirmBody":
    "This cancels the lead's current turn, interrupts every member and freezes task scheduling; the team is not deleted and can be resumed explicitly afterwards.",
  "team.panel.haltConfirmLabel": "Confirm halt",
  "team.panel.haltConfirmTitle": "Halt this team?",
  "team.panel.haltHint":
    "Interrupts all members and freezes scheduling; the team is kept and can be resumed with a reason",
  "team.panel.leadAssignee": "lead",
  "team.panel.mailboxNoSummary": "(no summary)",
  "team.panel.mailboxTitle": "Recent team messages",
  "team.panel.memberMessage": "Message {name}",
  "team.panel.memberOpen": "Open {name}'s session",
  "team.panel.memberProgress": "{members} members · {done}/{total} tasks",
  "team.panel.membersAria": "Team members",
  "team.panel.permission": "Permission {mode}",
  "team.panel.resume": "Resume team",
  "team.panel.resumeHint":
    "The team is halted; scheduling continues only after an explicit resume with a reason.",
  "team.panel.resumeReasonLabel": "Resume reason (required)",
  "team.panel.resumeReasonPlaceholder":
    "Why resume now? The reason is recorded in the team journal",
  "team.panel.stagedReadonlyFeedback": "(revision requested)",
  "team.panel.stagedReadonlySummary":
    "Team plan draft: {members} members / {tasks} tasks, awaiting approval",
  "team.panel.taskAttempt": "attempt {attempt}",
  "team.permission.mode.auto": "Auto",
  "team.permission.mode.build": "Ask before changes",
  "team.permission.mode.edit": "Edit automatically",
  "team.permission.mode.guarded": "Autonomous",
  "team.permission.mode.yolo": "Full access",
  "team.revise.prefillPrompt": "What would you like to adjust?",
  "team.stagedDock.title": "Team plan pending approval",
  "team.stagedEditor.abandon": "Abandon",
  "team.stagedEditor.abandonConfirmBody":
    "The draft will be archived and cannot be recovered, and the model will not rebuild it automatically; forming a team again requires a new /team.",
  "team.stagedEditor.abandonConfirmLabel": "Confirm abandon",
  "team.stagedEditor.abandonConfirmTitle": "Abandon this team draft?",
  "team.stagedEditor.approve": "Allow",
  "team.stagedEditor.approveDescription": "Just this once",
  "team.stagedEditor.approveSession": "Always allow for this session",
  "team.stagedEditor.approveSessionDescription": "Launching teams won't ask again this session",
  "team.stagedEditor.assigneeNone": "Unassigned",
  "team.stagedEditor.awaitingFeedback":
    "Revision requested: describe the adjustments in the conversation and the model will update this draft",
  "team.stagedEditor.confirm": "Confirm",
  "team.stagedEditor.dependsOnLabel": "Depends on",
  "team.stagedEditor.dependsOnNone": "No dependencies",
  "team.stagedEditor.dependsOnSeparator": ", ",
  "team.stagedEditor.failure.draftInvalid":
    "Draft validation failed: fix member names, task ids, or dependencies and retry",
  "team.stagedEditor.failure.fallback":
    "The action did not complete (unknown reason). Try again, or check the team status in the conversation",
  "team.stagedEditor.failure.hubUnavailable":
    "The team runtime is not ready: it may be disabled or restarting. Try again shortly",
  "team.stagedEditor.failure.line": "{action} failed: {reason}",
  "team.stagedEditor.failure.memberSpawnFailed":
    "Spawning members failed: the draft is intact with zero members. Fix the cause and approve again",
  "team.stagedEditor.failure.teamLeadOnly":
    "This action can only be run in the session that planned the team",
  "team.stagedEditor.failure.teamNotPresent":
    "The draft is gone: it may already be approved or abandoned. Refresh and try again",
  "team.stagedEditor.failure.transport":
    "The command could not be sent: the connection is unavailable. Reconnect and try again",
  "team.stagedEditor.membersHeading": "Members",
  "team.stagedEditor.noteLabel": "Revision notes (optional)",
  "team.stagedEditor.notePlaceholder": "Describe how this team should change…",
  "team.stagedEditor.noteSuppressedHint":
    "Revision notes can't be attached here: state the direction in the conversation",
  "team.stagedEditor.optionsAria": "Approval actions",
  "team.stagedEditor.pendingAbandon": "Archiving…",
  "team.stagedEditor.pendingApprove": "Starting members…",
  "team.stagedEditor.pendingApproveSession": "Allowing and launching members…",
  "team.stagedEditor.pendingRevise": "Sending…",
  "team.stagedEditor.question": "Launch this team?",
  "team.stagedEditor.rename": "Rename",
  "team.stagedEditor.revise": "Suggest changes",
  "team.stagedEditor.roleNone": "No role",
  "team.stagedEditor.routingLabel": "Routing",
  "team.stagedEditor.routingNone": "No routing",
  "team.stagedEditor.stagedSummary": "{members} members · {tasks} tasks",
  "team.stagedEditor.tasksHeading": "Tasks",
  "team.stagedEditor.title": "Team plan draft",
  "team.status.active": "Active",
  "team.status.archived": "Archived",
  "team.status.cancelled": "Cancelled",
  "team.status.completed": "Completed",
  "team.status.escalated": "Needs attention",
  "team.status.halted": "Halted",
  "team.status.idle": "Idle",
  "team.status.staged": "Pending approval",
  "team.tab.statusDot": "Team status: {status}",
  "team.task.status.cancelled": "cancelled",
  "team.task.status.failed": "failed",
  "team.ui.managerBadge": "Manager",
  "webRemoteControl.qr.renderFailed": "Failed to render QR code",
  "webRemoteControl.relay.description":
    "Connects through the official cloud relay — your phone does not need to be on the same network. Phone page hosted by z.ai.",
  "webRemoteControl.relaySource.applied": "Relay source switched. Reconnecting.",
  "webRemoteControl.relaySource.apply": "Save and reconnect",
  "webRemoteControl.relaySource.applyFailed": "Failed to switch relay source: {error}",
  "webRemoteControl.relaySource.custom": "Self-hosted",
  "webRemoteControl.relaySource.customDescription":
    "Connect through a self-hosted relay (defaults to https://drora.zukmb.cn; customizable).",
  "webRemoteControl.relaySource.official": "Official direct",
  "webRemoteControl.relaySource.officialDescription":
    "Connect through the official zcode.z.ai relay. No extra setup needed.",
  "webRemoteControl.relaySource.originInvalid":
    "Invalid origin. Use a full URL starting with http(s)://.",
  "webRemoteControl.relaySource.originPlaceholder": "https://drora.zukmb.cn",
  "webRemoteControl.relaySource.originRequired": "Enter your self-hosted relay origin.",
  "webRemoteControl.relaySource.switching": "Switching relay and regenerating link...",
  "webRemoteControl.relaySource.title": "Relay service",
  "webRemoteControl.transport.lan": "LAN",
  "webRemoteControl.transport.relay": "Cloud relay",
};
