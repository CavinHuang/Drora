// 进程内 broker 入口契约：两接口与 startInProcessComputerUseBroker 签名逐字取上游 0.6.6
// broker-in-process.d.ts；InProcessComputerUseBrokerEngine 与 register 函数是本仓引擎端口加法
// （裁定 D1，2026-11-27 收窄：只落契约与端口，引擎装配待办见 specs/drora-divergence-ledger.md 台账 66）。
export interface StartInProcessComputerUseBrokerOptions {
  socketPath?: string;
  addonPath?: string;
  env?: NodeJS.ProcessEnv;
}

export interface InProcessComputerUseBroker {
  readonly socketPath: string;
  stop(): Promise<void>;
}

export declare function startInProcessComputerUseBroker(
  options?: StartInProcessComputerUseBrokerOptions,
): Promise<InProcessComputerUseBroker>;

export interface InProcessComputerUseBrokerEngine {
  start(options?: StartInProcessComputerUseBrokerOptions): Promise<InProcessComputerUseBroker>;
}

export declare function registerInProcessComputerUseBrokerEngine(
  engine: InProcessComputerUseBrokerEngine,
): void;
