// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/vendor-shared/intranetDefaults.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
export const DEFAULT_INTRANET_MACHINE_HOST = "studio.zcode-ai.com";
export const INTRANET_MACHINE_HOST = resolveIntranetMachineHost();
export const INTRANET_ASSET_SERVICE_PORT = 12345;
export const INTRANET_ASSET_BASE_URL = `http://${INTRANET_MACHINE_HOST}:${INTRANET_ASSET_SERVICE_PORT}/zcode`;
export const INTRANET_DEPS_BASE_URL = `${INTRANET_ASSET_BASE_URL}/deps`;
export const INTRANET_PROBE_SERVICE_PORT = 3850;
export const INTRANET_PROBE_SERVICE_PATH = "/api/intranet/probe";
export const INTRANET_PROBE_SERVICE_URL = `http://${INTRANET_MACHINE_HOST}:${INTRANET_PROBE_SERVICE_PORT}${INTRANET_PROBE_SERVICE_PATH}`;
export function readProcessEnv() {
    const maybeProcess = globalThis.process;
    return maybeProcess?.env ?? {};
}
export function resolveIntranetMachineHost(env = readProcessEnv()) {
    return env.INTRANET_MACHINE_HOST?.trim() || DEFAULT_INTRANET_MACHINE_HOST;
}
export function resolveIntranetDepsBaseUrl(env = readProcessEnv()) {
    const depsBaseUrl = env.ZCODE_DEPS_BASE_URL?.trim();
    if (depsBaseUrl) {
        return depsBaseUrl.replace(/\/+$/, "");
    }
    return `http://${resolveIntranetMachineHost(env)}:${INTRANET_ASSET_SERVICE_PORT}/zcode/deps`;
}
