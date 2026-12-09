// oxlint-disable-file
// @ts-nocheck
// 还原自官方 4.2.0 引擎 bundle（packages/zcode-cua/src/broker/server/execFileHelpers.ts；仓内锚 upstream/zcode-cua-0.6.6.r1-4.2.0.index.js）：
// 由 tools/debundle-engine.mjs 机械反打包，逐声明对照见 tools/parity-engine-js.mjs（specs/cua-engine-alignment.md）。
// 声明名、参数名、局部名是官方原名；正文是无类型标注的 JavaScript（跳过类型检查：按别处猜出的类型标注检查官方
// 调用形状只会出假错，正确性由逐声明对照保证）。Drora 有意分歧（身份串、数据目录、DRORA_PATCHES）见该 spec §四.3。
import { execFile } from "node:child_process";

export function execFileText(file22: string, args: readonly string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve42, reject) => {
    execFile(file22, args, { encoding: "utf8" }, (error622, stdout, stderr) => {
      if (error622) {
        const message = `${file22} ${args.join(" ")} failed: ${formatErrorMessage(error622)}${stderr ? `
${stderr}` : ""}`;
        reject(new Error(message));
        return;
      }
      resolve42({ stdout, stderr });
    });
  });
}
export function formatErrorMessage(error622) {
  return error622 instanceof Error ? error622.message : String(error622);
}
