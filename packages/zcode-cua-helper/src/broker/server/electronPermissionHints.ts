// 还原自官方 4.0.0 Helper SEA electronPermissionHints.js（@85337875，二进制 df1923cb…2b97）。
// 2026-11-26 用户裁定「全部跟随官方的实现」：权限指引文案由 3.17.2 staging 的中文改回官方现行
// 4.0.0 的英文原文（两个官方版本在该模块只有文案语言不同，见 specs/mac-cua-helper-app-alignment.md §九）。
import { authorizationSubjectKind } from "./nativeBackend.js";

function authorizationSubjectActionName(brokerInfo) {
  switch (authorizationSubjectKind(brokerInfo)) {
    case "zcode_helper":
      return "zcode_cua_helper";
    case "zcode_app":
      return "zcode";
    default:
      return "authorization_subject";
  }
}
function authorizationSubjectDisplayName(brokerInfo) {
  switch (authorizationSubjectKind(brokerInfo)) {
    case "zcode_helper":
      return "Drora Computer Use.app";
    case "zcode_app":
      return "ZCode.app";
    default:
      return brokerInfo.display_name || brokerInfo.bundle_id || "the ZCode authorization subject";
  }
}
function restartInstruction(brokerInfo) {
  return authorizationSubjectKind(brokerInfo) === "zcode_helper"
    ? "fully quit and reopen ZCode so it can restart the Helper"
    : "fully quit and restart ZCode";
}
export function accessibilityActionRequired(brokerInfo) {
  return `grant_accessibility_to_${authorizationSubjectActionName(brokerInfo)}`;
}
export function screenRecordingActionRequired(brokerInfo) {
  return `grant_screen_recording_to_${authorizationSubjectActionName(brokerInfo)}_and_restart`;
}
export function automationActionRequired(status, brokerInfo) {
  if (status === "granted") return null;
  const subject = authorizationSubjectActionName(brokerInfo);
  if (status === "denied") return `grant_automation_to_${subject}_for_system_events`;
  return `retry_request_access_or_grant_automation_to_${subject}_for_system_events`;
}
export function permissionGuideMessage(args) {
  const { brokerInfo, accessibility, screenRecording } = args;
  const appName = authorizationSubjectDisplayName(brokerInfo);
  const line = (label, perm, purpose, status) => {
    const mark =
      status === "granted"
        ? "\u2705 granted"
        : status === "not_required"
          ? "\u2014 not required this time"
          : "\u26A0\uFE0F missing, turn it on in System Settings";
    return `  \u2022 ${label} (${perm}) \u2014 ${purpose}: ${mark}`;
  };
  const anyMissing =
    (accessibility !== "granted" && accessibility !== "not_required") ||
    (screenRecording !== "granted" && screenRecording !== "not_required");
  if (brokerInfo.platform === "win32") {
    const winAppName = appName.replace(/\.app$/u, "");
    const winLine = (label, probe, status) => {
      const mark =
        status === "granted"
          ? "\u2705 available"
          : status === "not_required"
            ? "\u2014 not required this time"
            : "\u26A0\uFE0F unavailable";
      return `  \u2022 ${label} (${probe}) \u2014 ${mark}`;
    };
    const winHead = anyMissing
      ? `${winAppName} needs no system permission on Windows, but the capabilities below are unavailable. Common causes: the target process runs as administrator (UIPI blocks a non-elevated ZCode from driving it; restart ZCode as administrator), ZCode runs in a non-interactive session (Session 0 / service / SSH login), or the target has no visible top-level window:`
      : `${winAppName} needs no system permission on Windows, and all required capabilities are available.`;
    return [
      winHead,
      winLine("Input and accessibility tree (UI Automation)", "accessibility probe", accessibility),
      winLine("Screen capture (WGC/DXGI)", "screen capture probe", screenRecording),
    ].join("\n");
  }
  const head = anyMissing
    ? `${appName} needs the two macOS permissions below to control the computer. macOS is showing a system permission dialog for each missing item. Click "Allow" / "Open System Settings", turn on "${appName}" in System Settings \u25B8 Privacy & Security, then **fully quit (\u2318Q) and reopen ZCode** (the Helper process must restart to read the new permission):`
    : `${appName} has both required macOS permissions.`;
  const tail = anyMissing
    ? `
Note: the permission must be granted to "${appName}". If the list also shows the ZCode main app, make sure the Helper entry is the one turned on. Granting the main app instead is the most common cause of "permission granted but no effect, dialog keeps returning".`
    : "";
  return [
    head,
    line(
      "Accessibility",
      "Accessibility",
      "read and drive UI elements / synthesize keyboard and mouse",
      accessibility,
    ),
    line("Screen Recording", "Screen Recording", "take screenshots", screenRecording),
    tail,
  ].join("\n");
}
export function authorizationSubject(brokerInfo) {
  const diagnostics = brokerInfo.authorization_subject;
  return {
    kind: diagnostics?.kind ?? authorizationSubjectKind(brokerInfo),
    bundle_id: diagnostics?.bundle_id ?? brokerInfo.bundle_id,
    display_name: diagnostics?.display_name ?? brokerInfo.display_name,
    version: diagnostics?.version ?? brokerInfo.version,
    ...(diagnostics?.pid !== void 0 ? { pid: diagnostics.pid } : {}),
    ...(diagnostics?.app_bundle_path !== void 0
      ? { app_bundle_path: diagnostics.app_bundle_path }
      : {}),
    ...(diagnostics?.code_signing_identifier !== void 0
      ? { code_signing_identifier: diagnostics.code_signing_identifier }
      : {}),
    ...(diagnostics?.team_identifier !== void 0
      ? { team_identifier: diagnostics.team_identifier }
      : {}),
    ...(diagnostics?.signature !== void 0 ? { signature: diagnostics.signature } : {}),
    stable_identity: diagnostics?.stable_identity ?? true,
    warnings: diagnostics?.warnings ?? [],
    ...(diagnostics ? { diagnostics } : {}),
  };
}
function nonDarwinAuthorizationSubjectHint(brokerInfo, permissionName) {
  const diagnostics = brokerInfo.authorization_subject;
  const subjectPath = diagnostics?.app_bundle_path ?? diagnostics?.executable_path ?? null;
  const subject = subjectPath ? `Current ZCode authorization subject is ${subjectPath}. ` : "";
  const head = `${permissionName} is a macOS privacy permission; on ${brokerInfo.platform} there is no per-app ${permissionName} switch to grant, so a missing privacy grant is not what blocks this call.`;
  const causes =
    brokerInfo.platform === "win32"
      ? " Check instead: the target process runs elevated (Windows UIPI blocks UI Automation from a non-elevated ZCode \u2014 restart ZCode elevated to reach it), the target has no visible top-level window, or ZCode runs in a non-interactive session (Session 0, a service, or an SSH login)."
      : " Check instead: the accessibility bus is reachable (AT-SPI enabled under a real desktop session, not headless), and the target toolkit actually exposes an accessibility tree.";
  return `${subject}${head}${causes}`;
}
export function authorizationSubjectHint(brokerInfo, permissionName) {
  if (brokerInfo.platform !== "darwin") {
    return nonDarwinAuthorizationSubjectHint(brokerInfo, permissionName);
  }
  const diagnostics = brokerInfo.authorization_subject;
  const subjectName = authorizationSubjectDisplayName(brokerInfo);
  const generic = `Grant ${permissionName} to ${subjectName} in System Settings > Privacy & Security, then ${restartInstruction(brokerInfo)}.`;
  if (!diagnostics) return generic;
  const subjectPath =
    diagnostics.app_bundle_path ?? diagnostics.executable_path ?? `current ${subjectName} process`;
  const signing = diagnostics.code_signing_identifier ?? "unknown";
  const team = diagnostics.team_identifier ?? "none";
  const signature = diagnostics.signature ?? "unknown";
  const details = `Current ZCode authorization subject is ${subjectPath} (signing_identifier=${signing}, team=${team}, signature=${signature}).`;
  const warnings =
    diagnostics.warnings.length > 0 ? ` Warnings: ${diagnostics.warnings.join("; ")}.` : "";
  if (!diagnostics.stable_identity) {
    return `${details}${warnings} This is not a stable signed ${brokerInfo.bundle_id} identity, so grants for a different ${subjectName} copy may not apply. Grant ${permissionName} to this exact app copy and ${restartInstruction(brokerInfo)}.`;
  }
  return `${details}${warnings} ${generic}`;
}
