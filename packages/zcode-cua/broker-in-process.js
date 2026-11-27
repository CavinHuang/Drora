// 进程内 broker 入口公共出口（契约见 ./broker-in-process.d.ts；实现：src/broker/in-process.ts）。
// 入口形状来自官方 4.0.0 发行物 inProcessBroker.js（server.js 字节 4990281–4992006）；
// 上游开源 0.6.6 同名文件为恒抛占位，本包实现为引擎端口（裁定 D1，2026-11-27 收窄）。
// 引擎装配待办见 specs/drora-divergence-ledger.md 台账 66。
export {
  registerInProcessComputerUseBrokerEngine,
  startInProcessComputerUseBroker,
} from "./broker/in-process.js";
