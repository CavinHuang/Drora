import { describe, expect, it } from "vitest";
import { build } from "esbuild";
import { resolve } from "node:path";

/**
 * 桌宠 preload 的依赖边界（2026-11-25 真机事故回归）。
 *
 * 宠物窗口是沙箱化渲染进程，preload 只能加载 electron 的少量接口。2026-10-31 起
 * src/preload/desktopPet.ts 与 desktopPetTray.ts 为取 desktopPetPersonaExpression 而从主进程
 * 扩展入口 ../drora-extensions/desktopPet.js 导入；该入口依赖 electron 的 app/BrowserWindow、
 * @drora/services/node 与 main 侧窗口/库，打包后 preload 产物顶层留下
 * require("@drora/services/node")，在沙箱里一加载即抛 module not found——动画、命中、拖拽
 * 逻辑全部未注册，精灵与视频宠物窗口因此都是空的。类型检查与架构检查都不覆盖这条边
 * （preload 不在受管模块内），潜伏了近三周。
 *
 * 本测试直接分析 preload 入口的依赖图：任何输入模块都必须落在允许范围内。它在 Node 里
 * 运行、秒级完成，不依赖构建产物；真实 Electron 中的加载结果另由
 * scripts/desktop-pet-video-protocol-smoke.cjs 验证。
 */

const desktopRoot = resolve(import.meta.dirname, "..");
const ENTRY = "src/preload/desktopPet.ts";

/**
 * desktop 包内允许出现在桌宠 preload 依赖图里的模块，以及它为何对沙箱是安全的。
 * main/host 侧的入口、主进程扩展入口都不在其中。
 */
const ALLOWED_DESKTOP_INPUTS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /^src\/preload\/desktopPet[A-Za-z]*\.ts$/u, reason: "桌宠 preload 自身" },
  { pattern: /^src\/shared\/desktopPet[A-Za-z]*\.ts$/u, reason: "桌宠共享纯逻辑" },
  {
    pattern: /^src\/desktop-pet-video\/[A-Za-z]+\.ts$/u,
    reason: "视频包播放模块（不 import electron）",
  },
  {
    pattern: /^src\/drora-extensions\/desktopPetPersonaExpression\.ts$/u,
    reason: "人格当前态表达（纯函数，只依赖 @drora/shared）",
  },
];

/**
 * 包外（workspace 兄弟包与第三方）由打包器内联或外置：@drora/shared 及其传递依赖
 * （model-option-map、session-control 等）会被内联，是安全的。Node 运行时模块则不同——
 * 2026-10-31 至 2026-11-25 的 preload 产物里，@drora/services/node 就以顶层
 * require 的形式留了下来，在沙箱里加载即失败。
 */
const FORBIDDEN_OUTSIDE_INPUTS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /^(\.\.\/)+services\/src\//u, reason: "@drora/services" },
  { pattern: /^(\.\.\/)+rpc\/src\//u, reason: "@drora/rpc" },
  { pattern: /^(\.\.\/)+client\/src\//u, reason: "@drora/client" },
  { pattern: /^(\.\.\/)+server\/src\//u, reason: "@drora/server" },
  {
    pattern: /(^|\/)node_modules\/@drora\/(services|rpc|client|server)\//u,
    reason: "Node 运行时 workspace 包",
  },
];

async function collectPreloadInputs(): Promise<string[]> {
  // 只为拿依赖图：不写盘；原生 .node 文件给空加载器（它们不在 preload 的执行路径上）。
  const result = await build({
    absWorkingDir: desktopRoot,
    entryPoints: [ENTRY],
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    target: "node22",
    external: ["electron"],
    loader: { ".node": "empty" },
    logLevel: "silent",
  });
  return Object.keys(result.metafile?.inputs ?? {}).sort();
}

describe("desktop pet preload dependency boundary", () => {
  it("keeps every input of the pet preload inside the sandbox-safe set", async () => {
    const inputs = await collectPreloadInputs();
    expect(inputs).toContain(ENTRY);
    const outside = (input: string) => input.startsWith("../");
    const desktopInputs = inputs.filter((input) => !outside(input));
    // 自检：desktop 包内的输入确实被收集到了，白名单不是在空转。
    expect(desktopInputs).toEqual(
      expect.arrayContaining([
        "src/preload/desktopPet.ts",
        "src/preload/desktopPetTray.ts",
        "src/desktop-pet-video/desktopPetPlayerVideo.ts",
      ]),
    );
    const violations = [
      ...desktopInputs.filter(
        (input) => !ALLOWED_DESKTOP_INPUTS.some((allowed) => allowed.pattern.test(input)),
      ),
      ...inputs.filter(
        (input) =>
          outside(input) && FORBIDDEN_OUTSIDE_INPUTS.some((rule) => rule.pattern.test(input)),
      ),
    ];
    // 失败信息直接给出越界模块：按顶层目录归并，避免上百行逐文件输出淹没根因。
    const summarize = (paths: string[]): string =>
      [...new Set(paths.map((path) => path.split("/").slice(0, 3).join("/")))].sort().join(", ");
    expect(
      violations,
      `桌宠 preload 依赖图出现沙箱不可用的模块（归并后）：${summarize(violations)}\n` +
        "沙箱化 preload 只能加载 electron 的少量接口；从主进程入口、服务层或其它运行时包导入，\n" +
        "都会让产物在加载时 require 这些模块而失败。请改为直接依赖目标符号所在的纯函数模块。",
    ).toEqual([]);
  });
});
