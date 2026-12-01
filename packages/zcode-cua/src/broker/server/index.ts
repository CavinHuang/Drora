// oxlint-disable-file
// broker/server 公共出口（契约见 ./broker-server.d.ts，来源是开源占位包 a4b444514 的 broker-server.js）。
// Helper 安装／拉起／校验这一块按官方 4.0.0 引擎 bundle 的模块原样导出（官方原名，
// specs/cua-engine-alignment.md §四.2）；宿主侧模块（CuaHelperHost、生命周期、MCP server resolver、
// 权限 broker 配置注入、orphan reaper、refresh marker）来自桌面主进程那份压缩 bundle 的还原稿，
// 仍以压缩名映射到契约名。原发行物里同样 fail-closed 的面（ax 原生插件加载、LaunchServices 权限请求等）
// 保留 fail-closed 语义，见 restored-drafts/README.md 的「无法还原」一节。

// —— 常量 ——
export { HELPER_ADDON_ENV } from "../helperConstants.js";

// —— installer / verifier / launcher（官方模块，真名导出） ——
export { createCuaHelperInstaller } from "./helperInstaller.js";
export { defaultCuaHelperVerifierDependencies } from "./helperVerifier.js";
export { buildHelperOpenArgs } from "./helperLauncher.js";
export { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";

// —— refresh marker（宿主侧还原稿，压缩名映射契约名） ——
export {
  Bu as cuaBrokerRefreshMarkerPath,
  XU as publishCuaBrokerRefreshMarker,
} from "./refresh-marker.js";
// —— orphan reaper / AX 角色表 ——
export { oW as reapOrphanedHelpers, Ooe as ROLE_TO_KIND } from "./orphan-reaper.js";
import { Ooe } from "./orphan-reaper.js";
export function roleToKind(role: string): string | undefined {
  return Ooe[role];
}

// —— helper host（macOS 产品 host）——
export { CuaHelperHost, FW as isScreenCaptureProbeSuccess } from "./helper-host.js";

// —— 产品级 helper host / resolver / 生命周期 ——
export {
  JW as createProductCuaHelperHost,
  QW as createCuaProductMcpServerResolver,
  // CuaProductHelperWorkspaceRegistry（Vh）已退役：官方 0.6.3/0.6.5/3.18.2 均无该类、
  // 本仓零消费者，用户终裁按死面退役，证据与时间线见 specs/drora-divergence-ledger.md。
  Jh as CuaHelperLifecycleManager,
  Vu as waitForCuaHelperStartup,
  zi as markCuaProductHelperAgentEnvUnavailable,
  Rr as hasCuaProductHelperAgentEnvUnavailable,
  XW as clearCuaProductHelperAgentEnvUnavailable,
} from "./product-helper-host.js";

// —— agent MCP server 识别 / 权限 broker 配置注入 ——
export {
  ga as isPotentialZCodeCuaAgentMcpServer,
  sz as injectPermissionBrokerConfig,
  cz as injectPermissionBrokerAgentMcpServers,
  ZC as isAuthorizedOfficialZCodeCuaPluginServer,
  dz as omitUnbrokeredZCodeCuaAgentMcpServers,
} from "./permission-broker-config.js";
export { n$ as isOfficialCuaPluginEnabledForWorkspace } from "./permission-broker-client.js";

// —— fail-closed 残面（与原发行物一致） ——
import { CuaHelperError } from "../client.js";

const UNAVAILABLE = "Computer Use is not available in this build.";

/** Windows 开发态 helper 控制协议（原发行物按平台条件提供；本包当前不启用）。 */
export const WINDOWS_DEV_CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";

// 第五十五轮：由 fail-closed 桩恢复为真身（Info.plist 四元组：appPath/
// executablePath/displayName/bundleId）——授权引导（onboarding/拖拽浮窗）以它为
// TCC 授权主体与会话协调 key，恒抛 unavailable 会让设置页点击授权在安装成功后
// 必死在身份解析。plist 缺失/键不全维持 fail-closed。
export async function resolveHelperPermissionSubjectIdentity(appPath: string): Promise<{
  appPath: string;
  executablePath: string;
  displayName: string;
  bundleId: string;
}> {
  const { spawnSync } = await import("node:child_process");
  const { existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const plistPath = join(appPath, "Contents", "Info.plist");
  if (!appPath?.trim() || !existsSync(plistPath)) {
    throw new CuaHelperError("unavailable", `${UNAVAILABLE} (missing Helper bundle: ${appPath})`);
  }
  const readKey = (key: string) => {
    const result = spawnSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plistPath], {
      encoding: "utf8",
      timeout: 2000,
      maxBuffer: 64 * 1024,
    });
    const value = (result.stdout ?? "").trim();
    return result.status === 0 && value ? value : undefined;
  };
  const bundleId = readKey("CFBundleIdentifier");
  const displayName = readKey("CFBundleDisplayName") ?? readKey("CFBundleName");
  const executableName = readKey("CFBundleExecutable");
  if (!bundleId || !displayName || !executableName) {
    throw new CuaHelperError("unavailable", `${UNAVAILABLE} (incomplete Info.plist identity)`);
  }
  return {
    appPath,
    executablePath: join(appPath, "Contents", "MacOS", executableName),
    displayName,
    bundleId,
  };
}

export function loadRealNativeAddon(_options?: unknown): never {
  throw new CuaHelperError("unavailable", UNAVAILABLE);
}

export function resolvePackagedNativeAddonPath(_options?: unknown): string | undefined {
  return undefined;
}

export function resolveInTreeAddonPath(_options?: unknown): string | undefined {
  return undefined;
}

export function createAxReadOnlyMethods(
  _source: unknown,
  _registry?: unknown,
  _options?: unknown,
): Record<string, unknown> {
  return {};
}

export async function requestHelperAccessibilityPermissionViaLaunchServices(
  _options?: unknown,
): Promise<{
  ok: false;
  reason: string;
}> {
  return { ok: false, reason: UNAVAILABLE };
}

export async function requestHelperScreenRecordingPermissionViaLaunchServices(
  _options?: unknown,
): Promise<{
  ok: false;
  reason: string;
}> {
  return { ok: false, reason: UNAVAILABLE };
}
