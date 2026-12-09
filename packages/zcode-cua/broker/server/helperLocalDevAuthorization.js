// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperLocalDevAuthorization.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { DEV_CUA_HELPER_BUNDLE_ID, HELPER_BUNDLE_ID } from "../helperConstants.js";
import { isCuaLocalDevelopmentRuntime } from "./helperRuntimeTrustPolicy.js";
import { isCuaDevModeRequested } from "../shared/cua-env.js";
export function resolveExpectedCuaHelperBundleId(env = process.env) {
    const localDevelopmentRuntime = isCuaLocalDevelopmentRuntime(env);
    const explicit = localDevelopmentRuntime ? env.ZCODE_CUA_HELPER_BUNDLE_ID?.trim() : void 0;
    if (explicit)
        return explicit;
    return localDevelopmentRuntime && isUnsignedHelperLocalDevRequested(env) ? DEV_CUA_HELPER_BUNDLE_ID : HELPER_BUNDLE_ID;
}
export function isExplicitLocalDevOptIn(value) {
    const normalized = value?.trim().toLowerCase();
    return normalized === "1" || normalized === "true" || normalized === "on";
}
export function isUnsignedHelperLocalDevRequested(env = process.env) {
    if (!isCuaLocalDevelopmentRuntime(env))
        return false;
    return isExplicitLocalDevOptIn(env.ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL) || isCuaDevModeRequested(env);
}
