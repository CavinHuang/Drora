// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperLauncher.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { join } from "node:path";
import { CUA_HELPER_INSTALL_VARIANTS, CUA_HELPER_INSTALL_VARIANT_ENV, DEV_HELPER_APP_NAME, HELPER_ALLOW_EXTERNAL_BROKER_CLIENT_LOCAL_DEV_ARG, HELPER_ALLOW_UNSIGNED_LAUNCHER_LOCAL_DEV_ARG, HELPER_APP_NAME, HELPER_BACKGROUND_MODE_ARG, HELPER_CONTROLLER_VARIANT_ARG, HELPER_DISABLE_CPS_ACTIVATION_ARG, HELPER_DISABLE_MULTI_CURSOR_OVERLAY_ARG, HELPER_GHOST_CURSOR_CAPTURE_ARG, HELPER_GHOST_CURSOR_OVERLAY_ARG, HELPER_PIP_LIVE_PROBE_ARG, HELPER_PIP_MODE_ARG, LAUNCHER_PID_ENV } from "../helperConstants.js";
import { CuaHelperError } from "../helperErrors.js";
import { HELPER_BROKER_LAUNCH_CANCEL_FILE_ARG, HELPER_BROKER_LAUNCH_DEADLINE_ARG, isSafeCuaHelperBrokerLaunchGuard } from "./helperLaunchGuard.js";
import { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";
import { isCuaDevModeRequested } from "../shared/cua-env.js";
export function isDevMode(env) {
    if (!isCuaLocalDevelopmentRuntime(env))
        return false;
    const v = env.ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL?.trim().toLowerCase();
    return v === "1" || v === "true" || v === "on" || isCuaDevModeRequested(env);
}
export function resolveHelperAppName(env = process.env) {
    return isDevMode(env) ? DEV_HELPER_APP_NAME : HELPER_APP_NAME;
}
export function resolveLauncherPid(env = process.env) {
    const raw = env[LAUNCHER_PID_ENV];
    if (typeof raw === "string") {
        const pid = Number.parseInt(raw.trim(), 10);
        if (Number.isInteger(pid) && pid > 1)
            return pid;
    }
    return process.pid;
}
export function buildHelperOpenArgs(spec, launcherPid) {
    const args = ["-n", "-g", spec.appPath, "--args", "--socket", spec.socketPath];
    const version22 = spec.version?.trim();
    if (version22) {
        args.push("--version", version22);
    }
    const expectedAppBundlePath = spec.expectedAppBundlePath?.trim();
    if (expectedAppBundlePath) {
        args.push("--expected-app-bundle-path", expectedAppBundlePath);
    }
    if (spec.controllerVariant) {
        args.push(HELPER_CONTROLLER_VARIANT_ARG, spec.controllerVariant);
    }
    if (spec.disableCpsActivation) {
        args.push(HELPER_DISABLE_CPS_ACTIVATION_ARG, "1");
    }
    if (spec.disableMultiCursorOverlay) {
        args.push(HELPER_DISABLE_MULTI_CURSOR_OVERLAY_ARG, "1");
    }
    if (spec.brokerLaunchGuard) {
        if (!isSafeCuaHelperBrokerLaunchGuard(spec.socketPath, spec.brokerLaunchGuard)) {
            throw new CuaHelperError("launch_failed", "Refusing to pass an unsafe Computer Use Helper broker launch guard to LaunchServices");
        }
        args.push(HELPER_BROKER_LAUNCH_DEADLINE_ARG, String(spec.brokerLaunchGuard.deadlineEpochMs), HELPER_BROKER_LAUNCH_CANCEL_FILE_ARG, spec.brokerLaunchGuard.cancelFilePath);
    }
    args.push("--exit-log", spec.exitLogPath?.trim() || `${spec.socketPath}.exit.log`);
    if (typeof launcherPid === "number" && Number.isInteger(launcherPid) && launcherPid > 0) {
        args.push("--launcher-pid", String(launcherPid));
    }
    if (spec.allowUnsignedLauncherLocalDev === true) {
        args.push(HELPER_ALLOW_UNSIGNED_LAUNCHER_LOCAL_DEV_ARG);
    }
    if (spec.allowExternalBrokerClientLocalDev === true) {
        args.push(HELPER_ALLOW_EXTERNAL_BROKER_CLIENT_LOCAL_DEV_ARG);
    }
    if (spec.ghostCursorOverlay === true) {
        args.push(HELPER_GHOST_CURSOR_OVERLAY_ARG);
    }
    if (spec.backgroundMode === true) {
        args.push(HELPER_BACKGROUND_MODE_ARG);
    }
    if (spec.pipMode === true) {
        args.push(HELPER_PIP_MODE_ARG);
    }
    if (spec.pipLiveProbe === true) {
        args.push(HELPER_PIP_LIVE_PROBE_ARG);
    }
    if (spec.ghostCursorCapture === true) {
        args.push(HELPER_GHOST_CURSOR_CAPTURE_ARG);
    }
    return args;
}
export function resolveZcodeHome(env) {
    return env.ZCODE_HOME?.trim() || (env.HOME?.trim() ? join(env.HOME.trim(), ".drora") : null);
}
export function resolveCuaHelperInstallVariant(env) {
    const requested = env[CUA_HELPER_INSTALL_VARIANT_ENV]?.trim();
    if (requested && CUA_HELPER_INSTALL_VARIANTS.includes(requested)) {
        return requested;
    }
    if (requested)
        return null;
    if (isCuaLocalDevelopmentRuntime(env))
        return "dev-desktop";
    return env.ZCODE_ENV?.trim().toLowerCase() === "test" ? "preview" : "stable";
}
export function resolveCuaHelperInstallRoot(env) {
    const zcodeHome = resolveZcodeHome(env);
    if (!zcodeHome)
        return null;
    const baseRoot = join(zcodeHome, "computer-use");
    const variant = resolveCuaHelperInstallVariant(env);
    if (!variant)
        return null;
    if (variant === "dev-desktop" || resolveHelperAppName(env) === DEV_HELPER_APP_NAME) {
        return join(baseRoot, "dev");
    }
    return variant === "preview" ? join(baseRoot, "preview") : baseRoot;
}
export function standaloneHelperCandidatePaths(env = process.env) {
    const installRoot = resolveCuaHelperInstallRoot(env);
    return installRoot ? [join(installRoot, resolveHelperAppName(env))] : [];
}
