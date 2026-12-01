export { HELPER_ADDON_ENV } from "../helperConstants.js";
export { createCuaHelperInstaller } from "./helperInstaller.js";
export { defaultCuaHelperVerifierDependencies } from "./helperVerifier.js";
export { buildHelperOpenArgs } from "./helperLauncher.js";
export { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";
export { cuaBrokerRefreshMarkerPath, publishCuaBrokerRefreshMarker } from "./refresh-marker.js";
export { reapOrphanedHelpers, ROLE_TO_NAME as ROLE_TO_KIND } from "./orphan-reaper.js";
export declare function roleToKind(role: string): string | undefined;
export { CuaHelperHost, isScreenCaptureProbeSuccess } from "./helper-host.js";
export { createProductCuaHelperHost, createCuaProductMcpServerResolver, CuaHelperLifecycleManager, waitForCuaHelperStartup, markCuaProductHelperAgentEnvUnavailable, hasCuaProductHelperAgentEnvUnavailable, clearCuaProductHelperAgentEnvUnavailable, } from "./product-helper-host.js";
export { isPotentialZCodeCuaAgentMcpServer, injectPermissionBrokerConfig, injectPermissionBrokerAgentMcpServers, isAuthorizedOfficialZCodeCuaPluginServer, omitUnbrokeredZCodeCuaAgentMcpServers, } from "./permission-broker-config.js";
export { isOfficialCuaPluginEnabledForWorkspace } from "./permission-broker-client.js";
/** Windows 开发态 helper 控制协议（原发行物按平台条件提供；本包当前不启用）。 */
export declare const WINDOWS_DEV_CONTROL_PROTOCOL = "zcode-cua-windows-dev/v1";
export declare function resolveHelperPermissionSubjectIdentity(appPath: string): Promise<{
    appPath: string;
    executablePath: string;
    displayName: string;
    bundleId: string;
}>;
export declare function loadRealNativeAddon(_options?: unknown): never;
export declare function resolvePackagedNativeAddonPath(_options?: unknown): string | undefined;
export declare function resolveInTreeAddonPath(_options?: unknown): string | undefined;
export declare function createAxReadOnlyMethods(_source: unknown, _registry?: unknown, _options?: unknown): Record<string, unknown>;
export declare function requestHelperAccessibilityPermissionViaLaunchServices(_options?: unknown): Promise<{
    ok: false;
    reason: string;
}>;
export declare function requestHelperScreenRecordingPermissionViaLaunchServices(_options?: unknown): Promise<{
    ok: false;
    reason: string;
}>;
