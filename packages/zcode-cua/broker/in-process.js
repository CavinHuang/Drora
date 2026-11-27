// 还原自发行 bundle 的进程内 broker 入口（官方 4.0.0：
// /Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js
// 字节 4990281–4992006 的 // ../../../../packages/zcode-cua/dist/broker/server/inProcessBroker.js 段）。
// 入口形状（StartInProcessComputerUseBrokerOptions、InProcessComputerUseBroker 两接口与
// startInProcessComputerUseBroker 函数签名）逐字取上游开源 packages/zcode-cua/broker-in-process.d.ts；
// 上游开源 0.6.6 的同名 .js 是恒抛「Computer Use is not available in this build.」的占位，
// 官方 4.0.0 发行物才是真实现。裁定 D1（2026-11-27 收窄）：本包只落契约与引擎端口，不移植引擎——
// 官方 inProcessBroker.js 组合的 runHelper、createCuaControllerCoordinator、
// createCuaControllerLease、createNodeSystemSurface、loadRealNativeAddon 等 Helper 引擎
// 在本仓位于 packages/zcode-cua-helper/src/broker/server/，依赖方向 Helper → SDK，
// SDK 不能反向 import，故本文件不 import Helper、不复制引擎模块、不新增依赖。
// 引擎装配待办：Helper 引擎可作为库被 node-repl-host 内嵌之日接回，
// 见 specs/drora-divergence-ledger.md 台账 66。
import { CuaHelperError } from "./client.js";
// 不可用文案与 broker/server/index.ts 的 UNAVAILABLE 同文（官方措辞；该常量未导出，这里就地声明）。
// 这条报错会经 CLI 直接呈现给用户：沿用官方英文措辞并在括号里说明原因，不用中文或内部台账编号
// （2026-11-27 S9 检查点修正：原稿是带台账编号的中文文案）。
const UNAVAILABLE = "Computer Use is not available in this build.";
/** 模块级唯一引擎注册项：后注册覆盖先注册；仅供装配侧在启动期调用。 */
let registeredEngine;
/** 注册进程内 Computer Use 引擎（引擎端口；装配待办见 specs/drora-divergence-ledger.md 台账 66）。 */
export function registerInProcessComputerUseBrokerEngine(engine) {
    registeredEngine = engine;
}
/** 进程内 broker 入口：形状逐字取上游（options 可省）；未注册引擎时以 CuaHelperError("unavailable") fail-closed。 */
export async function startInProcessComputerUseBroker(options) {
    const engine = registeredEngine;
    if (!engine) {
        throw new CuaHelperError("unavailable", `${UNAVAILABLE} (in-process Computer Use engine is not assembled in this build)`);
    }
    return engine.start(options);
}
