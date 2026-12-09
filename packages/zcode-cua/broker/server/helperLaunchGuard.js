// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/helperLaunchGuard.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { brokerRuntimeDir, isWindowsNamedPipePath } from "../socketPath.js";
export const HELPER_BROKER_LAUNCH_DEADLINE_ARG = "--broker-launch-deadline-epoch-ms";
export const HELPER_BROKER_LAUNCH_CANCEL_FILE_ARG = "--broker-launch-cancel-file";
export const LAUNCH_CANCEL_DIR_NAME = ".launch-cancel";
export const LAUNCH_CANCEL_FILE_PATTERN = /^\.broker-launch-cancel-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.sentinel$/u;
export function guardAnchorDirectory(socketPath) {
    return isWindowsNamedPipePath(socketPath) ? brokerRuntimeDir(process.env) : dirname(resolve(socketPath));
}
export function hasAnchorableSocketPath(socketPath) {
    return isWindowsNamedPipePath(socketPath) || isAbsolute(socketPath);
}
export function canonicalGuardDirectoryForSocket(socketPath) {
    if (!hasAnchorableSocketPath(socketPath))
        return null;
    try {
        return join(realpathSync(guardAnchorDirectory(socketPath)), LAUNCH_CANCEL_DIR_NAME);
    }
    catch {
        return null;
    }
}
export function isSafeCuaHelperBrokerLaunchGuard(socketPath, guard) {
    if (!Number.isSafeInteger(guard.deadlineEpochMs) || guard.deadlineEpochMs <= 0 || !isAbsolute(guard.cancelFilePath) || !LAUNCH_CANCEL_FILE_PATTERN.test(basename(guard.cancelFilePath))) {
        return false;
    }
    const expectedDirectory = canonicalGuardDirectoryForSocket(socketPath);
    if (!expectedDirectory)
        return false;
    try {
        return realpathSync(dirname(resolve(guard.cancelFilePath))) === expectedDirectory;
    }
    catch {
        return false;
    }
}
