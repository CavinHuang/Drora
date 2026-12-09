// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/helperConstants.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。

export const HELPER_APP_NAME = "Drora Computer Use.app";
export const DEV_HELPER_APP_NAME = "Drora Computer Use Dev.app";
export const HELPER_BUNDLE_ID = "dev.drora.cua-helper";
export const DEV_CUA_HELPER_BUNDLE_ID = "dev.drora.cua-helper.dev";
export const HELPER_TEAM_ID = "8A5X4JJ39T";
export const LAUNCHER_PID_ENV = "ZCODE_CUA_LAUNCHER_PID";
export const CUA_HELPER_INSTALL_VARIANT_ENV = "ZCODE_CUA_HELPER_INSTALL_VARIANT";
export const CUA_HELPER_INSTALL_VARIANTS = [
      "stable",
      "preview",
      "dev-desktop",
      "standalone"
    ];
export const HELPER_CONTROLLER_VARIANT_ARG = "--controller-variant";
export const HELPER_DISABLE_CPS_ACTIVATION_ARG = "--disable-cps-activation";
export const HELPER_DISABLE_MULTI_CURSOR_OVERLAY_ARG = "--disable-multi-cursor-overlay";
export const HELPER_ALLOW_UNSIGNED_LAUNCHER_LOCAL_DEV_ARG = "--allow-unsigned-launcher-local-dev";
export const HELPER_ALLOW_EXTERNAL_BROKER_CLIENT_LOCAL_DEV_ARG = "--allow-external-broker-client-local-dev";
export const HELPER_GHOST_CURSOR_OVERLAY_ARG = "--ghost-cursor-overlay";
export const HELPER_BACKGROUND_MODE_ARG = "--background-mode";
export const HELPER_PIP_MODE_ARG = "--pip-mode";
export const HELPER_PIP_LIVE_PROBE_ARG = "--pip-live-probe";
export const HELPER_ADDON_ENV = "ZCODE_CUA_HELPER_ADDON";
export const ZCODE_CUA_WIN_HELPER_RECIPE_ENV = "ZCODE_CUA_WIN_HELPER_RECIPE";
export const HELPER_GHOST_CURSOR_CAPTURE_ARG = "--ghost-cursor-capture";
export function cpsActivationDisableRequested(env = process.env) {
  const raw = env.ZCODE_CUA_DISABLE_CPS_ACTIVATION?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}
export function multiCursorOverlayDisableRequested(env = process.env) {
  const raw = env.ZCODE_CUA_DISABLE_MULTI_CURSOR_OVERLAY?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}
