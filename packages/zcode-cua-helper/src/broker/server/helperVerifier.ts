// oxlint-disable-file
// 还原自原版 helper SEA payload（官方 3.17.2 / 4.0.0 helperVerifier.js @85324555，未混淆可读）。
// launcher / peer / presentation 三道签名门的 requirement 与资格判定单一出处。
import { HELPER_TEAM_ID } from "../helperConstants.js";
import { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";

var DEFAULT_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app";
var PREVIEW_CUA_LAUNCHER_BUNDLE_ID = "dev.zcode.app.preview";
export var DEFAULT_CUA_LAUNCHER_BUNDLE_IDS = Object.freeze([
  DEFAULT_CUA_LAUNCHER_BUNDLE_ID,
  PREVIEW_CUA_LAUNCHER_BUNDLE_ID,
]);
var SAFE_CODESIGN_TOKEN = /^[A-Za-z0-9.-]+$/;

// launcher 代码签名要求（dev 可用 env 覆盖 bundle id / team id，产品用固定 team）。
export function resolveZCodeLauncherCodeRequirement(env = process.env) {
  const localDevelopmentRuntime = isCuaLocalDevelopmentRuntime(env);
  const bundleOverride = localDevelopmentRuntime
    ? env.ZCODE_CUA_LAUNCHER_BUNDLE_ID?.trim()
    : void 0;
  const teamOverride = localDevelopmentRuntime ? env.ZCODE_CUA_HELPER_TEAM_ID?.trim() : void 0;
  const safeBundleOverride =
    bundleOverride && SAFE_CODESIGN_TOKEN.test(bundleOverride) ? bundleOverride : null;
  const teamId =
    teamOverride && SAFE_CODESIGN_TOKEN.test(teamOverride) ? teamOverride : HELPER_TEAM_ID;
  const identifierRequirement = safeBundleOverride
    ? `identifier "${safeBundleOverride}"`
    : `(${DEFAULT_CUA_LAUNCHER_BUNDLE_IDS.map((id) => `identifier "${id}"`).join(" or ")})`;
  return `anchor apple generic and ${identifierRequirement} and certificate leaf[subject.OU] = "${teamId}"`;
}

function resolvePinnedTeamId(env) {
  const teamOverride = isCuaLocalDevelopmentRuntime(env) ? env.ZCODE_CUA_HELPER_TEAM_ID?.trim() : void 0;
  return teamOverride && SAFE_CODESIGN_TOKEN.test(teamOverride) ? teamOverride : HELPER_TEAM_ID;
}

// peer 签名门 requirement（官方 SEA resolveCuaPeerTeamRequirement @85325970 逐字，2026-11-10 R10）：
// 与 launcher 门不同——纯 team 锚（无 identifier 约束），用于 verifyPeer 的
// audit_token/父进程双签名门（任何同 Team 签名进程可作 peer，presentation 角色
// 资格另由 isPresentationPeerEligible 把关）。
export function resolveCuaPeerTeamRequirement(env = process.env) {
  return `anchor apple generic and certificate leaf[subject.OU] = "${resolvePinnedTeamId(env)}"`;
}

// —— presentation 角色资格（官方 helperVerifier.js @85326040-85326600 逐字）——
// 资格三路：identifier 白名单（宿主主进程 bundle id 族）＞ 双 dev 逃生并开 ＞
// launcher 世系回溯（PRESENTATION_LINEAGE_MAX_DEPTH=8 防环/深链）。verdict.identifier
// 依赖 addon 的 peerCodeSigningSummary——缺导出时 verdict 无 identifier，自动落到世系回溯路。
// 修复还原错位（2026-11-26）：这三件原先落在 peerVerifier.ts，且白名单覆盖的安全字符集
// 用了 `/^[A-Za-z0-9._*-]+$/u`——官方（@85324856 / @85326144）与 team/bundle 覆盖同一个
// `SAFE_CODESIGN_TOKEN = /^[A-Za-z0-9.-]+$/`，含 `_` `*` 的 ZCODE_CUA_LAUNCHER_BUNDLE_ID
// 覆盖官方不认。按官方归位到本模块并统一字符集。
export function resolveCuaPresentationPeerIdentifiers(env = process.env) {
  const override = isCuaLocalDevelopmentRuntime(env)
    ? env.ZCODE_CUA_LAUNCHER_BUNDLE_ID?.trim()
    : void 0;
  const ids = [...DEFAULT_CUA_LAUNCHER_BUNDLE_IDS];
  if (override && SAFE_CODESIGN_TOKEN.test(override) && !ids.includes(override))
    ids.push(override);
  return ids;
}
var PRESENTATION_LINEAGE_MAX_DEPTH = 8;
export function isPresentationPeerEligible(options) {
  const { verdict, allowedIdentifiers, unsignedLauncherLocalDev, launcherPid } = options;
  const sameUidExternalPeerLocalDev = options.sameUidExternalPeerLocalDev === true;
  if (typeof verdict.identifier === "string" && allowedIdentifiers.includes(verdict.identifier)) {
    return true;
  }
  if (unsignedLauncherLocalDev && sameUidExternalPeerLocalDev)
    return true;
  if (launcherPid === null)
    return false;
  if (verdict.pid === launcherPid || verdict.parentPid === launcherPid)
    return true;
  const resolve = options.resolveResponsibleOrParentPid;
  if (!resolve)
    return false;
  const seen = /* @__PURE__ */ new Set([verdict.pid]);
  let current = verdict.pid;
  for (let depth = 0; depth < PRESENTATION_LINEAGE_MAX_DEPTH; depth += 1) {
    const parent = resolve(current);
    if (parent === null || parent <= 1 || seen.has(parent))
      return false;
    if (parent === launcherPid)
      return true;
    seen.add(parent);
    current = parent;
  }
  return false;
}
