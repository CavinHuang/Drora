// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperRuntimeTrustPolicy.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
export const COMPILED_LOCAL_DEVELOPMENT_RUNTIME = typeof __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__ !== "undefined" ? __ZCODE_LOCAL_DEVELOPMENT_RUNTIME__ : process.env.NODE_ENV !== "production";
export function isCuaLocalDevelopmentRuntime(env = process.env, compiledLocalDevelopmentRuntime = COMPILED_LOCAL_DEVELOPMENT_RUNTIME) {
    return compiledLocalDevelopmentRuntime && env.ZCODE_RUNTIME_ENV?.trim().toLowerCase() !== "production";
}
