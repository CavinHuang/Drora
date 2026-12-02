export { BROKER_SOCKET_ENV, BROKER_SOCKET_FILENAME, STALE_SOCKET_MAX_AGE_MS, WINDOWS_NAMED_PIPE_PREFIX, brokerRuntimeDir, isWindowsNamedPipePath, resolveBrokerSocketPath, } from "./socketPath.js";
/**
 * 回收 runtime 目录下超过 24h 的 `broker-*.sock` 残留。
 * 任何读目录/Stat 失败都静默吞掉：清淤是尽力而为，不允许影响 mint 主路径。
 */
export declare function pruneStaleBrokerSockets(dir: string): void;
/** 每次调用铸造全新 socket 名（临时 transport 用），并顺手回收过期残留。 */
export declare function mintBrokerSocketPath(options?: {
    dir?: string;
    env?: NodeJS.ProcessEnv;
}): string;
export declare const BROKER_UNAVAILABLE_ENV_NAME = "ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE";
/** 进程内 broker 的固定 socket 标识（对齐上游 0.6.6，官方 dist/broker/socketPath.js 同值）；
 *  S4 的 node-repl-host server.ts 静态导入，经根 broker-socket-path.js 公共出口再导出。 */
export declare const IN_PROCESS_BROKER_SOCKET = "in-process";
