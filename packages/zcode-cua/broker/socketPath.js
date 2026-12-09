// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/socketPath.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
export const BROKER_SOCKET_ENV = "ZCODE_CUA_PERMISSION_BROKER_SOCKET";
export const BROKER_SOCKET_FILENAME = "broker.sock";
export const WINDOWS_NAMED_PIPE_PREFIX = "\\\\.\\pipe\\zcode-cua-helper-";
export const STALE_SOCKET_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
export function resolveBrokerSocketPath(options = {}) {
    const env = options.env ?? process.env;
    const explicit = env[BROKER_SOCKET_ENV];
    if (typeof explicit === "string" && explicit.trim().length > 0) {
        return explicit;
    }
    if (process.platform === "win32") {
        return `${WINDOWS_NAMED_PIPE_PREFIX}default`;
    }
    if (options.dir) {
        return join(options.dir, BROKER_SOCKET_FILENAME);
    }
    return join(brokerRuntimeDir(env), BROKER_SOCKET_FILENAME);
}
export function brokerRuntimeDir(env) {
    const xdg = env.XDG_RUNTIME_DIR;
    if (typeof xdg === "string" && xdg.trim().length > 0) {
        return join(xdg, "zcode-cua");
    }
    if (process.platform === "win32") {
        const localAppData = env.LOCALAPPDATA;
        if (typeof localAppData === "string" && localAppData.trim().length > 0) {
            return join(localAppData, "zcode", "cua-broker");
        }
        return join(homedir(), "AppData", "Local", "zcode", "cua-broker");
    }
    if (process.platform === "darwin") {
        const uid = typeof process.getuid === "function" ? process.getuid() : "nouid";
        return join("/tmp", `zcode-cua-${uid}`);
    }
    return join(homedir(), ".zcode", "cua-broker");
}
export function isWindowsNamedPipePath(path) {
    return path.startsWith("\\\\.\\pipe\\");
}
