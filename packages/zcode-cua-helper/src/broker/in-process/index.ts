// 进程内 Computer Use broker 的库入口（分歧台账 87）。导出面与官方 SDK 子路径 ./broker/in-process
// 的公开声明逐字相同（上游开源 packages/zcode-cua/broker-in-process.d.ts）：只导出
// startInProcessComputerUseBroker 与两个接口。装配本体在 ./inProcessBroker.ts（逐字还原自官方 4.0.0
// 发行 bundle）；logger / loadNative 是它的内部注入点，不公开。
//
// 宿主拿到真装配的方式（与官方发行包同形）：node-repl-host 打包时把 SDK 子路径
// @drora/drora-cua/broker/in-process 指到本文件（apps/drora-cli/packages/node-repl-host/scripts/build.mjs）。
// SDK 包自身不 import Helper（台账 66 的依赖方向不变）。
import { startInProcessComputerUseBroker } from "./inProcessBroker.js";

export interface StartInProcessComputerUseBrokerOptions {
  socketPath?: string;
  addonPath?: string;
  env?: NodeJS.ProcessEnv;
}

export interface InProcessComputerUseBroker {
  readonly socketPath: string;
  stop(): Promise<void>;
}

export { startInProcessComputerUseBroker };
