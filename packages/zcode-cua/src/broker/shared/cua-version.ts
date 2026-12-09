// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/shared/cua-version.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。

// Drora 有意分歧（build-id）：官方 bundle 里这里是构建期 define 折叠后的字面量；本仓由宿主构建注入同名 define，dev 构建为空串。
export const ZCODE_CUA_HELPER_BUILD_ID = typeof __ZCODE_CUA_HELPER_BUILD_ID__ < "u" ? __ZCODE_CUA_HELPER_BUILD_ID__ : "";
