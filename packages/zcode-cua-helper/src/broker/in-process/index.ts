import { helperRuntimeLogger } from "./helperRuntimeLogger.js";
import { startInProcessComputerUseBroker } from "./inProcessBroker.js";

export interface InProcessEngineLogger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface CreateInProcessComputerUseBrokerEngineOptions {
  logger?: InProcessEngineLogger;
}

export interface StartInProcessComputerUseBrokerOptions {
  socketPath?: string;
  addonPath?: string;
  env?: NodeJS.ProcessEnv;
}

export interface InProcessComputerUseBroker {
  readonly socketPath: string;
  stop(): Promise<void>;
}

export interface InProcessComputerUseBrokerEngine {
  start(
    options?: StartInProcessComputerUseBrokerOptions,
  ): Promise<InProcessComputerUseBroker>;
}

export function createInProcessComputerUseBrokerEngine(
  options?: CreateInProcessComputerUseBrokerEngineOptions,
): InProcessComputerUseBrokerEngine {
  // 日志发射器随引擎创建，同一进程中的启动重试复用同一个实例。
  const logger = options?.logger ?? helperRuntimeLogger();
  return {
    start: (startOptions) =>
      startInProcessComputerUseBroker({ ...startOptions, logger }),
  };
}
