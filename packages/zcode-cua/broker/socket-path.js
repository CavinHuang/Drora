// socketPath 的公共出口（契约见 ./broker-socket-path.d.ts）。
// 官方 4.0.0 引擎 bundle 的 src/broker/socketPath.ts（常量与 resolveBrokerSocketPath／brokerRuntimeDir／
// isWindowsNamedPipePath）逐声明还原在同目录 socketPath.ts，这里原样再导出。
// 本文件只保留开源占位包契约（a4b444514 broker.js）与桌面宿主那一份 SDK（app.asar /out/host）才有、
// node-repl-host 内嵌 bundle 里没有的面：mintBrokerSocketPath 与它的过期 socket 回收。
// specs/cua-engine-alignment.md §二、§四.3。
import { randomBytes } from "node:crypto";
import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { STALE_SOCKET_MAX_AGE_MS, WINDOWS_NAMED_PIPE_PREFIX, brokerRuntimeDir } from "./socketPath.js";
export { BROKER_SOCKET_ENV, BROKER_SOCKET_FILENAME, STALE_SOCKET_MAX_AGE_MS, WINDOWS_NAMED_PIPE_PREFIX, brokerRuntimeDir, isWindowsNamedPipePath, resolveBrokerSocketPath, } from "./socketPath.js";
/** 刷新窗口内 16 位 hex（mint 唯一 socket 名） */
function randomHexId() {
    return randomBytes(8).toString("hex");
}
/**
 * 回收 runtime 目录下超过 24h 的 `broker-*.sock` 残留。
 * 任何读目录/Stat 失败都静默吞掉：清淤是尽力而为，不允许影响 mint 主路径。
 */
export function pruneStaleBrokerSockets(dir) {
    try {
        const cutoffMs = Date.now() - STALE_SOCKET_MAX_AGE_MS;
        for (const entry of readdirSync(dir)) {
            if (!/^broker-[0-9a-f]{16}\.sock$/u.test(entry))
                continue;
            const socketPath = join(dir, entry);
            try {
                if (statSync(socketPath).mtimeMs >= cutoffMs)
                    continue;
                unlinkSync(socketPath);
            }
            catch {
                // 单个条目回收失败不阻断其余条目。
            }
        }
    }
    catch {
        // 目录不存在或不可读时直接放弃。
    }
}
/** 每次调用铸造全新 socket 名（临时 transport 用），并顺手回收过期残留。 */
export function mintBrokerSocketPath(options = {}) {
    const env = options.env ?? process.env;
    if (process.platform === "win32") {
        return `${WINDOWS_NAMED_PIPE_PREFIX}${randomHexId()}`;
    }
    const dir = options.dir ?? brokerRuntimeDir(env);
    pruneStaleBrokerSockets(dir);
    return join(dir, `broker-${randomHexId()}.sock`);
}
export const BROKER_UNAVAILABLE_ENV_NAME = "ZCODE_CUA_PERMISSION_BROKER_UNAVAILABLE";
/** 进程内 broker 的固定 socket 标识（对齐上游 0.6.6，官方 dist/broker/socketPath.js 同值）；
 *  S4 的 node-repl-host server.ts 静态导入，经根 broker-socket-path.js 公共出口再导出。 */
export const IN_PROCESS_BROKER_SOCKET = "in-process";
