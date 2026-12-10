import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const packageRoot = resolve(import.meta.dirname, "..");

// 见 browser-use-plugin/scripts/build.mjs 的同名修复：esbuild 的 esm 产物里
// __require shim 在 ESM 作用域没有 require 可用，@drora/core 拖进来的 CJS 依赖（yaml →
// require("process")）会在**模块求值阶段**抛错，plugin host 的 await import() 直接失败，
// 表现为注册 0 个工具、模型侧完全看不到 mcp__node_repl__js。注入真实 createRequire。
const nodeRequireBanner = `import { createRequire as __droraCreateRequire } from "node:module";
const require = __droraCreateRequire(import.meta.url);`;

// 正式包上 Computer Use 曾完全
// 不可用 —— 每个 CUA 调用要么等到 MCP 客户端超时（实测 60/110/120s），要么等满 ~64s 后返回
// 「permission broker socket is not accepting connections yet」。
//
// 链路：懒启动（services/src/node.ts 的 `懒启动` 注释处）把 darwin 上 Helper 的
// 安装/拉起从宿主搬到了「SDK 首次 CUA 调用时自拉」，而那条路径跑在**本包**里 ——
// `helperInstaller` 因此随本 bundle 进入正式包。但 `__ZCODE_CUA_HELPER_BUILD_ID__` 此前
// **只有** packages/desktop/tsup.config.ts 注入（Electron main / app.asar），本文件的
// esbuild 调用一个 define 都没有。于是正式包里 producer 的 `ZCODE_CUA_HELPER_BUILD_ID`
// 折叠成空串（见 drora-cua/src/broker/shared/cua-version.ts 的兜底），
// `resolveExpectedCuaHelperBuildId()` 返回 null，helperInstaller 撞上 fail-closed 守卫：
//
//   "Packaged Drora is missing its embedded Computer Use Helper build identity;
//    refusing an unpinned Helper install"
//
// 结果 Helper 既不装也不起、一行日志都不写，而这句 throw 被 MCP 层翻成超时，没有落盘点 ——
// 所以它一直是隐形的。实证：宿主日志里 `[cua-product-helper]` 在 09-11（宿主路径，有 define）
// 有 5 行，09-14 为 0 行；`~/.drora/computer-use/logs/` 从未创建；把已安装的 Helper 改名后
// 也不会重装。dev 不受影响（ALLOW_UNSIGNED_LOCAL + 非 production runtime 绕过该守卫），
// 所以只在正式包暴露，本地怎么测都测不出来。
//
// 取值与 desktop 侧保持同一来源：CI 注入 ZCODE_CUA_HELPER_BUILD_ID env；dev 为空串走兜底
// （dev Helper 不走下载/pin 校验）。见 packages/desktop/tsup.config.ts 同名 define 的注释。
const resolveCuaHelperBuildId = (env = process.env) =>
  env.ZCODE_CUA_HELPER_BUILD_ID?.trim() ?? "";

// CUA producer 运行时引擎源（2026-11-20 用户裁定 A：切段内联 → 包根还原稿）。
// 修复原因（受控对照实验实锤，docs/cua-full-alignment-2026-11-19.md 实机终验延续）：
// 此前内联 upstream 0.6.5 原样切段，但切段对 Helper 身份的期望是官方
// dev.zcode.cua-helper(.dev)（切段 :7448 resolveExpectedCuaHelperBundleId），与 Drora
// 改名后的 Helper dev.drora.cua-helper.dev 恒 mismatch——切段 Dh 校验抛错被懒拉重试环
// 静默吞掉，产品链症状=每次 CUA 调用 60s 超时零外部动作（无 Helper 拉起/无安装/无
// socket，timeline 观察实证）；dev 门内 ZCODE_CUA_HELPER_BUNDLE_ID env 覆盖后仍挂，
// 切段消费侧静默坏点未找齐、修复面不可控。包根还原稿=官方切段语义的逐行还原
// （src/runtime.ts 注释全带切段行号锚）+ Drora 身份适配（orphan-reaper Nh 期望
// Drora id 树）+ P2-19 embeddedBuildId 等全套修复。受控对照（同 bundle 同 env 同
// cell，stdio MCP 客户端驱动缓存 server.js）：切段 60s 超时零动作 vs 包根 666ms
// 端到端全通（accessibility/screenRecording granted）。upstream 切段保留为对齐锚
// 与对照资产（含 0.6.3/0.6.5 两段），不再内联进产品 bundle。win32 边界：包根懒拉
// win32 分支 return（services 托管线负责，W1-W3 未完成），切段内联版在该面同样
// 未验证过，不构成回退。onResolve 精确包名匹配（esbuild alias 是前缀替换，会误伤
// ./host-display-contract、./frame-contract 子路径——它们仍走 node_modules 的
// 类型/常量还原稿，键值两侧同名已核）。
const droraCuaUpstreamAliasPlugin = {
  name: "drora-cua-upstream-alias",
  setup(build) {
    build.onResolve({ filter: /^@drora\/drora-cua$/ }, () => ({
      // node_modules 的 @drora/drora-cua symlink 指向根 workspace 的
      // packages/zcode-cua（drora-cli 无独立 workspace）；内联其包根构建产物
      // （index.js 平铺产物，exports "import" 入口）。
      path: resolve(packageRoot, "../../../../packages/zcode-cua/index.js"),
    }));
    // 进程内 Computer Use broker 的真装配（分歧台账 87）。
    // SDK 子路径 @drora/drora-cua/broker/in-process 在上游开源树里是恒抛「Computer Use is
    // not available in this build.」的占位（packages/zcode-cua/broker-in-process.js，与官方
    // 逐字相同）；官方 4.0.0 发行包里同模块是真装配（node-repl-host/dist/mcp/server.js
    // 122016–122061 行的 zcode-cua/dist/broker/server/inProcessBroker.js 段），与本宿主代码
    // 打在同一份 bundle 里。本仓的真装配逐字还原在 Helper 包
    // packages/zcode-cua-helper/src/broker/in-process/（SDK 不反向依赖 Helper，台账 66），
    // 所以在同一份宿主 bundle 里组合：打包时把该子路径指到库入口源码。与上面的根包名
    // 别名一样用 onResolve 精确匹配整条导入说明符；指源码而不指 dist，宿主构建不依赖
    // Helper 包先构建。SDK 的 ./broker/socketPath 等其它子路径不受影响。
    build.onResolve({ filter: /^@drora\/drora-cua\/broker\/in-process$/ }, () => ({
      path: resolve(
        packageRoot,
        "../../../../packages/zcode-cua-helper/src/broker/in-process/index.ts",
      ),
    }));
  },
};

// zod 单实例（台账 112）。
// 修复原因：apps/drora-cli 是独立 pnpm workspace，本包自己的 zod 解析到 CLI workspace 的
// node_modules/.pnpm/zod@<版本>/；而上面的别名指进来的引擎（仓库根 packages/zcode-cua）、
// Helper 源码（packages/zcode-cua-helper）与 @drora/shared 的源码在仓库根，解析到根
// node_modules/zod。esbuild 按物理路径区分模块，同一版本的两份物理拷贝会一起进 bundle
// （实测 4.6.5 两份，各约 85 万字节输入；官方单 workspace 只有一份），同一个进程里也就有了
// 两个 zod 模块实例。这里让所有 zod 导入都按本包目录解析（本包声明的依赖），整份 bundle
// 只留一份。用 build.resolve 而不是把路径直接指到 zod 的目录：目录解析在 node 平台下会按
// main 字段选中 CommonJS 的 index.cjs，build.resolve 走 exports 的 import 条件，仍是 index.js。
const zodSingleInstancePlugin = {
  name: "zod-single-instance",
  setup(build) {
    build.onResolve({ filter: /^zod(\/.*)?$/ }, (args) => {
      // 修复依据：build.resolve 会把 onResolve 再走一遍（包括本插件），不做标记就是无限递归，
      // 构建进程堆耗尽退出（实测 rc=134）。标记之后再次进来就放行，交给默认解析器按 resolveDir 解析。
      if (args.pluginData?.zodRedirected) return undefined;
      return build.resolve(args.path, {
        resolveDir: packageRoot,
        kind: args.kind,
        pluginData: { zodRedirected: true },
      });
    });
  },
};

export const buildNodeReplHostBundle = async ({
  outfile = resolve(packageRoot, "dist", "mcp", "server.js"),
  cuaHelperBuildId = resolveCuaHelperBuildId(),
} = {}) => {
  await mkdir(dirname(outfile), { recursive: true });
  await build({
    plugins: [droraCuaUpstreamAliasPlugin, zodSingleInstancePlugin],
    banner: { js: nodeRequireBanner },
    bundle: true,
    define: {
      __ZCODE_CUA_HELPER_BUILD_ID__: JSON.stringify(cuaHelperBuildId),
    },
    entryPoints: [resolve(packageRoot, "src", "server.ts")],
    format: "esm",
    legalComments: "none",
    outfile,
    platform: "node",
    target: "node24",
    external: ["sharp"],
  });
  // 构建期守卫：define 名一旦漂移（改名、被 createSharedDefines 之类重构吞掉），
  // 产物会静默退回空串，而症状只在正式包出现且表现为超时。这里立刻失败，别再让它溜到用户手上。
  if (cuaHelperBuildId) {
    const bundled = await readFile(outfile, "utf8");
    if (!bundled.includes(cuaHelperBuildId)) {
      throw new Error(
        `[node-repl-host] ZCODE_CUA_HELPER_BUILD_ID=${cuaHelperBuildId} 未折叠进 ${outfile}：` +
          "__ZCODE_CUA_HELPER_BUILD_ID__ define 没有生效，正式包的 Helper 安装会被 fail-closed 拒绝。",
      );
    }
  }
  // 修复原因：官方插件 seed 按版本复用缓存，而 server.js 的 build id 每条流水线都变、版本号不变。
  // 写出构建身份文件，供 bootstrap 的 buildIdentityPath 比较，桌面升级后才会重新 seed。
  // 写在 outfile 所在 dist 根目录（默认 dist/build-identity.json），测试的临时输出不会改写真实 dist。
  await writeFile(
    resolve(dirname(outfile), "..", "build-identity.json"),
    `${JSON.stringify({ cuaHelperBuildId })}\n`,
  );
  return { outfile, cuaHelperBuildId };
};

// 这里原先写成 `file://${process.argv[1]}`。
// Windows 上 argv[1] 是 `C:\...\build.mjs`，而 import.meta.url 是 `file:///C:/.../build.mjs`，
// 两者永远不相等 —— 脚本被当成纯模块导入，什么都不做就退出：构建"成功"却没有产物，
// 直到 dev 守卫报「build succeeded without required MCP runtime」才暴露。
// browser-use 的同名脚本与仓库其他入口都用 pathToFileURL，抽包时我漏了这一处。
const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  const { outfile } = await buildNodeReplHostBundle();
  console.log(`[node-repl-host] ${outfile}`);
}
