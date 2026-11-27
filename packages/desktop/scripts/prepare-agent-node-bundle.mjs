#!/usr/bin/env node

// oxlint-disable-file -- 桌面打包编排脚本（多阶段 staging 堆叠超 max-lines）
// 桌面打包态的 agent 运行时资产：把 agent 的 JS bundle（drora.cjs）放进 bundled-agents/<platform>/glm，
// 由 app 内置的 Electron Node runtime（ELECTRON_RUN_AS_NODE）执行，替代以前随包内置的独立 Node 二进制。
//
// 为什么这么做：
// - agent 没有任何原生 NAPI 插件（ripgrep 是 WASM，其余纯 JS），可直接跑在 Electron 的 Node 上；
// - Electron 41 内置 Node 24.x，与 drora-cli 的目标运行时一致；
// - 单平台体积从 ~180MB 降到 ~16MB，且同一份 JS 跨平台通用；
// - app-server 命令路径不会加载 @drora/tui，所以这里天然不打包 TUI。
//
// 远端（SSH/WSL/Docker）没有 Electron，由 Source Server archive 自带目标 Node，互不影响。

// 修复原因：bootstrap 清理旧插件 dist 时使用 rmSync，漏导入会在构建前抛出 ReferenceError。
import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { access, cp, mkdir, readFile, rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { runCommand } from "../../../scripts/spawn-command.mjs";
import { stageAgentBundle } from "./stage-agent-bundle.mjs";
import {
  isSharpRequiredByComputerUse,
  stageSharpIntoBundledAgents,
} from "./sharp-package-assets.mjs";
import { stageKoffiIntoBundledAgents } from "./koffi-package-assets.mjs";
import {
  prepareWindowsCuaHelperAssets,
  resolveWindowsCuaHelperSourceRoot,
} from "./windows-cua-helper-assets.mjs";
import { BUNDLED_NPM_VERSION, stageBundledNpm } from "./bundled-npm-assets.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(scriptDir, "..");
const repoRoot = resolve(desktopRoot, "..", "..");
const cliBundlePath = resolve(repoRoot, "apps/drora-cli/packages/cli/dist/drora.cjs");
const adaptersRoot = resolve(repoRoot, "apps/drora-cli/packages/adapters");
const pnpmRunEnv = {
  ...process.env,
  // pnpm 11 会在 apps/drora-cli 子 workspace 执行 run 前触发 install；
  // 子 workspace 不能解析根 workspace 的 @drora/shared，Docker/web app 打包会因此卡在插件 runtime 构建。
  PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN: "false",
};
const BROWSER_USE_PLUGIN_PACKAGE_NAME = "@drora/browser-use-plugin";
// 修复原因：stageSharpForNodeReplPlugin（本文件末尾无条件调用）引用这两个常量，但本仓此前合并时
// 丢了定义，Computer Use 包声明 sharp 时会抛 ReferenceError。按上游定义补回。
// CUA 包名取豁免区包清单的真实 name（apps/drora-cli/packages/zcode-cua-plugin/package.json，
// 与上游同名）；下方 CUA 条目 requiresRuntime:false，这个名字只进日志、不进 --filter 构建。
const NODE_REPL_HOST_PACKAGE_NAME = "@drora/node-repl-host";
const CUA_PLUGIN_PACKAGE_NAME = "@zcode/zcode-cua-plugin";

// 平台目录命名：darwin/win32/linux + x64/arm64，
// 支持 DRORA_TARGET_OS / DRORA_TARGET_ARCH 覆盖（交叉打包时由 CI 注入）。
function normalizePlatform(raw) {
  switch (raw) {
    case "mac":
    case "macos":
    case "darwin":
    case "osx":
      return "darwin";
    case "win":
    case "windows":
    case "win32":
      return "win32";
    case "linux":
      return "linux";
    default:
      return raw;
  }
}

function normalizeArch(raw) {
  switch (raw) {
    case "x86_64":
    case "x64":
    case "amd64":
      return "x64";
    case "aarch64":
    case "arm64":
      return "arm64";
    default:
      return raw;
  }
}

const platform = normalizePlatform(process.env.DRORA_TARGET_OS || "") || process.platform;
const arch = normalizeArch(process.env.DRORA_TARGET_ARCH || "") || process.arch;
const platformKey = `${platform}-${arch}`;

const glmDir = resolve(desktopRoot, "bundled-agents", platformKey, "glm");
// drora.cjs / .node-bundle-meta.json 的落点由 stage-agent-bundle.mjs 自己解析（同源）。
// node_repl 宿主抽成独立包
// @drora/node-repl-host 之后，browser-use 不再产出 dist/mcp/server.js，CUA 资产
// （docs/computer-use.md、scripts/computer-use-client.mjs）也已归 @zcode/zcode-cua-plugin。
// 这份清单当时漏改，打包准备阶段照旧去 browser-use 要那三个文件，直接 missing runtime 挂掉。
// dev 链路走的是 scripts/build-desktop-agent-cli.mjs 的 requiredDevPluginRuntimeBuilds（那份改对了），
// 两份平行清单各自维护，所以 dev 测不出来 —— 权威归属见 bootstrap/official-plugin-definitions.ts。
const browserUseRequiredRuntimePaths = [
  "scripts/browser-client.mjs",
  "docs/api.json",
  "docs/documents.json",
  "docs/overview.md",
  // documents.json 已暴露 recording lookup，桌面安装包不能复用缺少正文的 runtime。
  "docs/recording.md",
  "docs/workflow.md",
  "skills/control-browser/SKILL.md",
  "skills/web-gui-tester/SKILL.md",
];
// 文档插件（documents / pdf / presentations / spreadsheets）的查看面板由共享包
// @drora/office-runtime 构建进各插件 dist/；插件包自身没有 TypeScript 源码。
const officeInvocationPaths = [
  "scripts/drora_libreoffice.py",
  "scripts/libreoffice-profile/user/registrymodifications.xcu",
  "scripts/libreoffice-profile/user/basic/script.xlc",
  "scripts/libreoffice-profile/user/basic/dialog.xlc",
  "scripts/libreoffice-profile/user/basic/Standard/script.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/dialog.xlb",
  "scripts/libreoffice-profile/user/basic/Standard/Drora.xba",
];

const officeViewerRuntimePaths = ["dist/server.mjs", "dist/ui/assets.json", "dist/ui/panel.html"];
const officialPluginPackages = [
  {
    // browser-use 只携带自己的 client script 与 skill/docs；node_repl MCP runtime 归
    // @drora/node-repl-host（见上方常量注释）。
    packageName: "@drora/browser-use-plugin",
    relativePath: "apps/drora-cli/packages/browser-use-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: browserUseRequiredRuntimePaths,
    runtimeBuildScript: "scripts/build.mjs",
    // 官方 0.5.1 发行物随包携带 node_modules sharp 运行时（截图/缩放链）。
    // 打包期 node_modules 不从源目录复制（源 node_modules 混 pnpm 开发依赖，且入库基线为
    // win32 平台集），改由 stager 按目标平台重产（见 stageOfficialPlugins），与官方发行物同形态。
    // bootstrap 注册表侧的 runtimeTopLevelPaths 子树仅服务 dev filesystem seed。
    stagedNativeRuntimes: ["sharp"],
    stagedPath: "packages/browser-use-plugin",
  },

  {
    // node_repl 宿主：Browser Use 与 Computer Use 共用的 MCP runtime，本轮抽成独立包。
    // 它没有 listing（不进插件市场展示面），但生产包首启 seed 必须拿到它的 dist runtime，
    // 否则 bua/cua 任一开启时都会连不上 node_repl。
    packageName: "@drora/node-repl-host",
    relativePath: "apps/drora-cli/packages/node-repl-host",
    requiresRuntime: true,
    requiredRuntimePaths: ["dist/mcp/server.js"],
    runtimeBuildScript: "scripts/build.mjs",
    // 宿主 bundle externalize sharp，随包 node_modules 由打包期按目标平台 staging；
    // dev 态解析走仓库根 hoisted sharp（desktop devDep）。
    stagedNativeRuntimes: ["sharp"],
    stagedPath: "packages/node-repl-host",
  },

  // 以下内容型 / 预编译插件不带可构建 runtime（dist 即分发产物），只需原样 stage，
  // requiredSeedPaths 与 bootstrap/official-plugin-definitions.ts 的声明保持一致，
  // 缺文件时在打包阶段就报错，而不是装出一个残缺插件。
  {
    packageName: "@drora/documents-plugin",
    relativePath: "apps/drora-cli/packages/documents-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: officeViewerRuntimePaths,
    requiredSeedPaths: [
      "skills/docx/SKILL.md",
      "skills/docx-viewer/SKILL.md",
      ...officeInvocationPaths,
    ],
    runtimeBuildScript: "../office-runtime/scripts/build.mjs",
    stagedPath: "packages/documents-plugin",
  },
  {
    packageName: "@drora/image-search-plugin",
    relativePath: "apps/drora-cli/packages/image-search-plugin",
    requiresRuntime: false,
    requiredSeedPaths: [".mcp.json"],
    stagedPath: "packages/image-search-plugin",
  },
  {
    packageName: "@drora/pdf-plugin",
    relativePath: "apps/drora-cli/packages/pdf-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: officeViewerRuntimePaths,
    requiredSeedPaths: [
      "skills/pdf/SKILL.md",
      "skills/pdf-viewer/SKILL.md",
      ...officeInvocationPaths,
    ],
    runtimeBuildScript: "../office-runtime/scripts/build.mjs",
    stagedPath: "packages/pdf-plugin",
  },
  {
    packageName: "@drora/presentations-plugin",
    relativePath: "apps/drora-cli/packages/presentations-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: officeViewerRuntimePaths,
    requiredSeedPaths: [
      "skills/pptx/SKILL.md",
      "skills/pptx-viewer/SKILL.md",
      ...officeInvocationPaths,
    ],
    runtimeBuildScript: "../office-runtime/scripts/build.mjs",
    stagedPath: "packages/presentations-plugin",
  },
  {
    packageName: "@drora/spreadsheets-plugin",
    relativePath: "apps/drora-cli/packages/spreadsheets-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: officeViewerRuntimePaths,
    requiredSeedPaths: [
      "skills/xlsx/SKILL.md",
      "skills/xlsx-viewer/SKILL.md",
      ...officeInvocationPaths,
    ],
    runtimeBuildScript: "../office-runtime/scripts/build.mjs",
    stagedPath: "packages/spreadsheets-plugin",
  },
  {
    packageName: "@drora/visualize-plugin",
    relativePath: "apps/drora-cli/packages/visualize-plugin",
    requiresRuntime: false,
    requiredSeedPaths: [
      "skills/visualize/SKILL.md",
      "skills/visualize/references/api.md",
      "skills/visualize/references/styles.md",
      "skills/visualize/tweak.md",
      "skills/visualize/LICENSE.md",
      "skills/visualize/scripts/render.py",
      "skills/visualize/assets/visualize.css",
      "skills/visualize/assets/visualize.html",
      "skills/visualize/assets/calendar.js",
      "skills/visualize/assets/runtime-manifest.json",
      "skills/visualize/scripts/vendor.py",
      "skills/visualize/assets/vendor/manifest.json",
      "skills/visualize/assets/vendor/floating-ui-core-1.7.3.min.js",
      "skills/visualize/assets/vendor/floating-ui-core-1.7.3.min.js.LICENSE",
      "skills/visualize/assets/vendor/floating-ui-dom-1.7.4.min.js",
      "skills/visualize/assets/vendor/floating-ui-dom-1.7.4.min.js.LICENSE",
      "skills/visualize/assets/vendor/lucide-1.17.0.js",
      "skills/visualize/assets/vendor/lucide-1.17.0.js.LICENSE",
      "skills/visualize/assets/vendor/d3-7.9.0.min.js",
      "skills/visualize/assets/vendor/d3-7.9.0.min.js.LICENSE",
      "skills/visualize/widgets/calendar.md",
      "skills/visualize/examples/calendar.html",
      "skills/visualize/assets/standalone-host-bridge.js",
      "skills/visualize/assets/standalone-shell.js",
    ],
    requiredRuntimePaths: [],
    stagedPath: "packages/visualize-plugin",
  },
  {
    packageName: "@drora/android-emulator-plugin",
    relativePath: "apps/drora-cli/packages/android-emulator-plugin",
    // 3.15.1 公开的是源码，不能继续假设 checkout 已携带旧的预编译 dist。
    requiresRuntime: true,
    requiredRuntimePaths: ["dist/mcp/server.js"],
    runtimeBuildScript: "scripts/build-mcp.mjs",
    stagedPath: "packages/android-emulator-plugin",
  },
  {
    packageName: "@drora/ios-simulator-plugin",
    relativePath: "apps/drora-cli/packages/ios-simulator-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: ["dist/mcp/server.js"],
    runtimeBuildScript: "scripts/build-mcp.mjs",
    stagedPath: "packages/ios-simulator-plugin",
  },
  {
    packageName: "@drora/obsidian-plugin",
    relativePath: "apps/drora-cli/packages/obsidian-plugin",
    requiresRuntime: true,
    // hook 运行时与 skill 正文是同一发布单元，缺任一项打包期即报错。
    // P3（specs/obsidian-vault-phase2-true-extraction.md §10-P3）：0.4.0 起另有 knowledge
    // MCP server bundle（dist/mcp/server.js，appService 常驻 + 会话级 MCP 共同入口），
    // runtime 聚合进 scripts/build-runtime.mjs（hooks + mcp 一次产出）。
    runtimeBuildScript: "scripts/build-runtime.mjs",
    requiredRuntimePaths: [
      "dist/hooks/session-start.mjs",
      "dist/hooks/permission-request.mjs",
      "dist/hooks/user-prompt-submit.mjs",
      "dist/mcp/server.js",
    ],
    requiredSeedPaths: [
      "dist/hooks/session-start.mjs",
      "dist/hooks/permission-request.mjs",
      "dist/hooks/user-prompt-submit.mjs",
      "skills/obsidian/SKILL.md",
      // 0.3.0 新增知识检索能力使用指南（剥离战役 B2）；与 bootstrap
      // official-plugin-definitions.ts 的 obsidian requiredSeedPaths 同步声明，
      // 缺正文会 seed 出 agent 拿不到新能力指导的残缺插件。
      "skills/obsidian-knowledge/SKILL.md",
      // P3：knowledge server 入口缺失会 seed 出商店可见但工具面无法启动的残缺插件。
      "dist/mcp/server.js",
    ],
    // P3（g7）：onnxruntime 确定性子树按目标平台重产（bin/napi-v6 只保留目标平台），
    // 见下方 stageOnnxruntimeIntoBundledAgents；与 browser-use sharp 同纪律。
    stagedNativeRuntimes: ["onnxruntime"],
    stagedPath: "packages/obsidian-plugin",
  },
  {
    packageName: "@drora/restore-legacy-sessions-plugin",
    relativePath: "apps/drora-cli/packages/restore-legacy-sessions-plugin",
    requiresRuntime: false,
    requiredSeedPaths: ["skills/restore-legacy-sessions/SKILL.md"],
    stagedPath: "packages/restore-legacy-sessions-plugin",
  },
  {
    packageName: "@drora/plugin-creator-plugin",
    relativePath: "apps/drora-cli/packages/plugin-creator-plugin",
    requiresRuntime: false,
    requiredSeedPaths: [
      "skills/plugin-creator/SKILL.md",
      "skills/plugin-creator/scripts/create-basic-plugin.mjs",
      "skills/plugin-creator/scripts/marketplace-files.mjs",
      "skills/plugin-creator/scripts/upsert-dev-marketplace.mjs",
      "skills/plugin-creator/scripts/scaffold-files.mjs",
      "skills/plugin-creator/scripts/validate-plugin.mjs",
      "skills/plugin-creator/references/plugin-json-spec.md",
      "skills/plugin-creator/references/installing-and-updating.md",
    ],
    stagedPath: "packages/plugin-creator-plugin",
  },
  {
    packageName: "@drora/skill-creator-plugin",
    relativePath: "apps/drora-cli/packages/skill-creator-plugin",
    requiresRuntime: false,
    requiredSeedPaths: ["skills/skill-creator/SKILL.md"],
    stagedPath: "packages/skill-creator-plugin",
  },
  {
    packageName: "@drora/drora-guide-plugin",
    relativePath: "apps/drora-cli/packages/drora-guide-plugin",
    requiresRuntime: false,
    // 官方 0.3.0 形态（第三十九轮）：dynamic-workflows 技能与 /workflow 命令已移入
    // bundled-skills 随 CLI 分发；此处钉住 0.3.0 实际载荷的六个诊断技能正文，与
    // bootstrap/official-plugin-definitions.ts 同步声明。
    requiredSeedPaths: [
      "skills/diagnosing-commands/SKILL.md",
      "skills/diagnosing-hooks/SKILL.md",
      "skills/diagnosing-mcp/SKILL.md",
      "skills/diagnosing-plugins/SKILL.md",
      "skills/diagnosing-skills/SKILL.md",
      "skills/drora-configuration-guide/SKILL.md",
    ],
    stagedPath: "packages/drora-guide-plugin",
  },
  {
    // Drora Sites（默认开启）。漏 stage 会让生产桌面包里找不到它；Sites 面板的 MCP server 与页面由插件自己的
    // build 脚本构建进 dist/。
    packageName: "@drora/drora-site-plugin",
    relativePath: "apps/drora-cli/packages/drora-site-plugin",
    requiresRuntime: true,
    requiredRuntimePaths: ["dist/server.mjs", "dist/ui/panel.html"],
    runtimeBuildScript: "scripts/build.mjs",
    stagedPath: "packages/drora-site-plugin",
  },
  // 陈旧重复条目已删（win32 W4 2026-11-11 与 vault P3 2026-11-12 两战役独立发现并
  // 修复同一缺陷，rebase 时合并留证）：node-repl-host 正版条目在上方
  //（requiredRuntimePaths=["dist/mcp/server.js"]）；此处曾残留一个「drora-site 条目
  // 复制后只改 packageName/relativePath」的半改名重复条目（requiredRuntimePaths 仍是
  // drora-site 的 dist/server.mjs + dist/ui/panel.html，stagedPath 也指向
  // drora-site-plugin），使 buildOfficialPluginRuntimes 对 node-repl-host 断言一个
  // 永不产出的 dist/server.mjs，prepare:agent-bundle 必然失败。整条删除。)
  {
    packageName: "@zcode/zcode-cua-plugin",
    relativePath: "apps/drora-cli/packages/zcode-cua-plugin",
    requiresRuntime: false,
    // 与原版 0.6.3 发行物对齐（bootstrap/official-plugin-definitions.ts 同步声明）：
    // 插件载荷为 node_repl SDK client + skill + 按需文档；seed 级 native 依赖缺失会让
    // SDK 首次调用即 MODULE_NOT_FOUND，必须在 staging 阶段就报错。
    requiredSeedPaths: [
      "skills/computer-use/SKILL.md",
      "docs/computer-use.md",
      "scripts/computer-use-client.mjs",
      "package.json",
      "node_modules/sharp/package.json",
    ],
    // 打包期 node_modules 由 stager 按目标平台重产（sharp + koffi，与官方 0.6.3 发行物
    // 同形态）；入库 win32 基线只服务 dev filesystem seed，不直接进安装包。
    stagedNativeRuntimes: ["sharp", "koffi"],
    stagedPath: "packages/zcode-cua-plugin",
  },
  {
    // design（默认启用内容型插件，S3 随上游 v3.18.0 落位）：Electron 生产包靠这里 stage 的
    // 目录做首启 seed，漏掉它生产桌面包就没有设计技能。必需文件与 official-plugin-definitions.ts
    // 的 requiredSeedPaths 一致。
    packageName: "@drora/design-plugin",
    relativePath: "apps/drora-cli/packages/design-plugin",
    requiresRuntime: false,
    requiredSeedPaths: [
      "skills/design/SKILL.md",
      "skills/design/references/app.md",
      "skills/design/references/catalog.md",
      "skills/design/references/check.md",
      "skills/design/references/create.md",
      "skills/design/references/deck.md",
      "skills/design/references/design-system.md",
      "skills/design/references/image.md",
      "skills/design/references/interact.md",
      "skills/design/references/motion.md",
      "skills/design/references/page.md",
      "skills/design/references/redesign.md",
      "skills/design/scripts/adapt-canvas.mjs",
      "skills/design/scripts/audit-page.js",
      "skills/design/scripts/audit.mjs",
      "skills/design/scripts/design-lint.mjs",
      "skills/design/scripts/design-tokens.mjs",
      "skills/design/scripts/import-design-system.mjs",
      "skills/design/scripts/probe.js",
      "hooks/hooks.json",
      "hooks/run-hook.cmd",
      "hooks/design-rules",
    ],
    requiredRuntimePaths: [],
    stagedPath: "packages/design-plugin",
  },
];
// 随 CLI 内置的技能包（不是插件）：bootstrap 的 resolveBundledSkillRoots 沿官方插件同款候选目录
// 在 drora.cjs 旁找 packages/bundled-skills 并原地读取。漏 stage 它，桌面包的 /workflow 会展开成
// 「先加载 dynamic-workflows 技能」而技能文件不存在，因此必须随 Agent 一起打包。
const bundledSkillPack = {
  relativePath: "apps/drora-cli/packages/bundled-skills",
  requiredPaths: [
    "skills/dynamic-workflows/SKILL.md",
    "skills/dynamic-workflows/patterns.md",
    "skills/dynamic-workflows/examples.md",
  ],
  stagedPath: "packages/bundled-skills",
  // 官方 3.14.3 发行物在 bundled-skills 根带 README（分发链三形态说明）；
  // skills 之外的这份文档也随包 staging，保持文件集对齐。
  topLevelPaths: ["skills", "README.md"],
};
const includedOfficialPluginTopLevelPaths = new Set([
  ".mcp.json",
  ".zcode-plugin",
  "README.md",
  // Electron 生产资源复制有独立白名单，遗漏 agents 会让首启 filesystem seed 永久缺少子代理。
  "agents",
  "commands",
  "dist",
  "docs",
  "hooks",
  "output-styles",
  "package.json",
  "scripts",
  "skills",
  "templates",
]);
const excludedOfficialPluginAssetNames = new Set([
  ".DS_Store",
  ".venv",
  "__pycache__",
  "node_modules",
]);

function shouldCopyOfficialPluginAsset(sourcePath, allowSeedNodeModules = false) {
  const name = basename(sourcePath);
  if (name === "node_modules" && allowSeedNodeModules) return true;
  return !excludedOfficialPluginAssetNames.has(name) && !name.endsWith(".pyc");
}
const isBootstrapWithRemote = process.env.DRORA_BOOTSTRAP_WITH_REMOTE === "1";

function buildCliBundle() {
  console.log("[prepare:agent-bundle] building drora-cli app-server bundle ...");
  // 复用仓库根脚本（turbo build:desktop-agent --filter=@drora/cli），命中缓存时几乎瞬时。
  runCommand(process.execPath, [resolve(repoRoot, "scripts/build-desktop-agent-cli.mjs")], {
    cwd: repoRoot,
    env: pnpmRunEnv,
  });
  if (!existsSync(cliBundlePath)) {
    throw new Error(
      `[prepare:agent-bundle] expected cli bundle missing after build: ${cliBundlePath}`,
    );
  }
}

function buildOfficialPluginRuntimes() {
  for (const plugin of officialPluginPackages) {
    if (!plugin.requiresRuntime) continue;
    console.log(`[prepare:agent-bundle] building ${plugin.packageName} runtime ...`);
    if (isBootstrapWithRemote) {
      buildOfficialPluginRuntimeForBootstrap(plugin);
      assertOfficialPluginRuntime(plugin);
      continue;
    }

    runCommand(
      "pnpm",
      ["--dir", resolve(repoRoot, "apps/drora-cli"), "--filter", plugin.packageName, "build"],
      {
        cwd: repoRoot,
        env: pnpmRunEnv,
      },
    );
    assertOfficialPluginRuntime(plugin);
  }
}

function buildOfficialPluginRuntimeForBootstrap(plugin) {
  const pluginRoot = resolve(repoRoot, plugin.relativePath);
  // Bugfix: bootstrap:with-remote 会连续构建 remote assets 和桌面 agent bundle。
  // 通过 pnpm/filter 进入插件 build 时，tsc shim 在本地低内存环境中容易被 SIGKILL；
  // 这里仅在 bootstrap 开关下用当前 Node 直接执行等价 tsc + build-mcp，不改变插件自身 build 脚本。
  // Bug 原因：过去除 browser-use 外只要 dist 文件齐全就复用，源码变化后 bootstrap 仍会
  // 打包上一代插件 runtime；所有代码型官方插件都必须在本轮重建。
  rmSync(resolve(pluginRoot, "dist"), { recursive: true, force: true });
  // 文档插件没有自己的 tsconfig（源码在 office-runtime），直接跑 tsc 会因找不到工程配置失败；
  // 只有带 tsconfig 的插件才需要这一步。
  if (existsSync(resolve(pluginRoot, "tsconfig.json"))) {
    runCommand(process.execPath, ["../../node_modules/typescript/bin/tsc"], {
      cwd: pluginRoot,
      env: process.env,
    });
  }
  runCommand(process.execPath, [plugin.runtimeBuildScript], {
    cwd: pluginRoot,
    env: process.env,
  });
}

function assertOfficialPluginRuntime(plugin) {
  const pluginRoot = resolve(repoRoot, plugin.relativePath);
  for (const relativePath of plugin.requiredRuntimePaths) {
    const runtimePath = resolve(pluginRoot, ...relativePath.split("/"));
    if (!existsSync(runtimePath)) {
      throw new Error(`[prepare:agent-bundle] missing official plugin runtime: ${runtimePath}`);
    }
  }
}

async function stageBundle() {
  // 实现已抽到 stage-agent-bundle.mjs：dev 链（scripts/build-desktop-agent-cli.mjs）
  // 必须用同一份，否则 dev 会继续跑上一次打包留下的陈旧 agent。
  await stageAgentBundle({ repoRoot, platformKey });
}

// P3（g7，specs/obsidian-vault-phase2-true-extraction.md §3/§6-g7）：obsidian 插件随包
// 携带 onnxruntime-node 确定性子树（本地语义嵌入的 N-API 运行时）。npm 包解包后
// bin/napi-v6/ 含全部三平台二进制（darwin 85M + linux 68M + win32 133M），整目录复制
// 会把跨平台基线带进目标包——与 sharp 的「按目标平台重产」同纪律（入库 win32 基线
// 混入 darwin 包的事故先例见 stageOfficialPlugins 注释），binding.js 按
// bin/napi-v6/<platform>/<arch>/onnxruntime_binding.node 解析（dist/binding.js:11），
// 修剪维度是平台 + 架构双层。onnxruntime-common 是 binding 的运行时 require
// （dist/index.js:20），两棵子树必须同版随行。
function stageOnnxruntimeIntoBundledAgents({ pluginPackageRoot, glmDir, targetPlatform }) {
  if (!pluginPackageRoot || !glmDir || !targetPlatform?.os || !targetPlatform?.arch) {
    throw new Error(
      "[prepare:agent-bundle] stageOnnxruntimeIntoBundledAgents: pluginPackageRoot, glmDir and targetPlatform are required",
    );
  }
  const targetRoot = resolve(glmDir, "node_modules");
  for (const name of ["onnxruntime-node", "onnxruntime-common"]) {
    const sourceDir = resolve(pluginPackageRoot, "node_modules", name);
    if (!existsSync(sourceDir)) {
      throw new Error(
        `[prepare:agent-bundle] missing ${name} under ${pluginPackageRoot}/node_modules; run pnpm install in apps/drora-cli first`,
      );
    }
    const destination = resolve(targetRoot, name);
    rmSync(destination, { recursive: true, force: true });
    // 源是 pnpm symlink（→ .pnpm store）；cpSync 默认不解引用会把链接本身复制成
    // symlinkSync（staged 目录即成死链，EEXIST 即此形态）。先 realpath 解析到真实包
    // 目录再拷内容，与 sharp stager 的 resolvePackage 同语义。
    cpSync(realpathSync(sourceDir), destination, { recursive: true });
  }
  const binRoot = resolve(targetRoot, "onnxruntime-node", "bin", "napi-v6");
  if (!existsSync(binRoot)) {
    throw new Error(`[prepare:agent-bundle] missing onnxruntime bin dir: ${binRoot}`);
  }
  for (const platformEntry of readdirSync(binRoot)) {
    if (platformEntry !== targetPlatform.os) {
      rmSync(resolve(binRoot, platformEntry), { recursive: true, force: true });
      continue;
    }
    // 目标平台目录内再按架构修剪（如 win32 同时带 arm64/x64）。
    for (const archEntry of readdirSync(resolve(binRoot, platformEntry), { withFileTypes: true })) {
      if (archEntry.isDirectory() && archEntry.name !== targetPlatform.arch) {
        rmSync(resolve(binRoot, platformEntry, archEntry.name), { recursive: true, force: true });
      }
    }
  }
  console.log(
    `[prepare:agent-bundle] staged onnxruntime into ${targetRoot} (${targetPlatform.os}-${targetPlatform.arch})`,
  );
}

function stageOfficialPlugins() {
  for (const plugin of officialPluginPackages) {
    const sourceRoot = resolve(repoRoot, plugin.relativePath);
    const manifestPath = resolve(sourceRoot, ".zcode-plugin", "plugin.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`[prepare:agent-bundle] missing official plugin manifest: ${manifestPath}`);
    }

    const targetRoot = resolve(glmDir, plugin.stagedPath);
    mkdirSync(targetRoot, { recursive: true });
    // runtimeTopLevelPaths 条目可以是整目录（node_modules，如 zcode-cua-plugin 入库基线）
    // 或确定性子树（node_modules/sharp，browser-use 按 seed 级运行时子树随包），
    // 与 bootstrap/official-plugin-definitions.ts 同步声明。
    const allowSeedNodeModules = (plugin.runtimeTopLevelPaths ?? []).includes("node_modules");
    const stagedTopLevelPaths = [
      ...includedOfficialPluginTopLevelPaths,
      ...(plugin.runtimeTopLevelPaths ?? []),
    ];
    for (const entryName of stagedTopLevelPaths) {
      const sourcePath = resolve(sourceRoot, entryName);
      if (!existsSync(sourcePath)) continue;
      cpSync(sourcePath, resolve(targetRoot, entryName), {
        recursive: true,
        filter: (path) => shouldCopyOfficialPluginAsset(path, allowSeedNodeModules),
      });
    }
    // 带 stagedNativeRuntimes 的插件（node_repl 宿主 / browser-use / zcode-cua）：
    // 官方发行物的 node_modules 是按目标平台 staging 的运行时闭包（sharp JS + 平台
    // @img natives + koffi），不是源目录复制。此前整目录复制会把入库 win32 基线带进
    // darwin/linux 安装包（bundled-agents 缓存实测 sharp-win32-x64 出现在 darwin-arm64），
    // 原生模块在目标平台直接 MODULE_NOT_FOUND。这里先清空再按目标平台重产，与官方
    // sync-cache 共用同一组 staging 函数。
    if ((plugin.stagedNativeRuntimes ?? []).length > 0) {
      rmSync(resolve(targetRoot, "node_modules"), { recursive: true, force: true });
      const targetPlatform = { os: platform, arch };
      if (plugin.stagedNativeRuntimes.includes("sharp")) {
        stageSharpIntoBundledAgents({
          desktopPackageRoot: desktopRoot,
          glmDir: targetRoot,
          targetPlatform,
        });
      }
      if (plugin.stagedNativeRuntimes.includes("koffi")) {
        stageKoffiIntoBundledAgents({
          koffiPackageRoot: resolve(repoRoot, "apps/drora-cli/packages/adapters"),
          glmDir: targetRoot,
          targetPlatform,
        });
      }
      if (plugin.stagedNativeRuntimes.includes("onnxruntime")) {
        // P3（g7）：onnxruntime 确定性子树按目标平台重产，源=插件包自身 node_modules
        // （1.30.0 与 onnxruntime-common 钉死同版，见 obsidian-plugin package.json）。
        stageOnnxruntimeIntoBundledAgents({
          pluginPackageRoot: sourceRoot,
          glmDir: targetRoot,
          targetPlatform,
        });
      }
    }
    for (const relativePath of plugin.requiredSeedPaths ?? []) {
      const stagedAssetPath = resolve(targetRoot, ...relativePath.split("/"));
      if (!existsSync(stagedAssetPath)) {
        throw new Error(
          `[prepare:agent-bundle] missing staged official plugin seed asset: ${stagedAssetPath}`,
        );
      }
    }
    console.log(`[prepare:agent-bundle] staged official plugin ${plugin.stagedPath}`);
  }
}

// Electron 生产包只带 resources/glm/drora.cjs 时，app-server 进程的
// __dirname 附近没有官方插件目录，启动时 seed 找不到 source，用户侧不会自动得到内置插件。
// 这里把官方插件按 bootstrap 的 rootCandidates 期望放到 glm/packages/*-plugin，
// 让 Electron Node 运行 drora.cjs 时复用同一套 filesystem seed 逻辑。
// browser-use runtime 的声明生成依赖 @drora/core/dist。CI 干净检出没有该产物，
// 必须先构建 CLI 依赖，再构建官方插件；开发机残留的 dist 曾掩盖这个顺序问题。
buildCliBundle();
buildOfficialPluginRuntimes();
stageBundle();
stageOfficialPlugins();
await stageBundledSkillPack();
await stageBundledNpmRuntime();
await stageCuaHelperRuntime();

async function stageBundledSkillPack() {
  const sourceRoot = resolve(repoRoot, bundledSkillPack.relativePath);
  const targetRoot = resolve(glmDir, bundledSkillPack.stagedPath);
  await mkdir(targetRoot, { recursive: true });
  for (const entryName of bundledSkillPack.topLevelPaths) {
    const sourcePath = resolve(sourceRoot, entryName);
    await cp(sourcePath, resolve(targetRoot, entryName), {
      recursive: true,
      filter: shouldCopyOfficialPluginAsset,
    });
  }
  for (const relativePath of bundledSkillPack.requiredPaths) {
    const stagedAssetPath = resolve(targetRoot, ...relativePath.split("/"));
    await access(stagedAssetPath);
  }
  console.log(`[prepare:agent-bundle] staged bundled skill pack ${bundledSkillPack.stagedPath}`);
}

// stdio MCP 的 npm/npx 回退（用户没装 Node 时由 Electron Node 运行随包 npm）。
// tarball 按 sha512 缓存在 node_modules/.cache，重复打包不再下载。
async function stageBundledNpmRuntime() {
  const stagedRoot = await stageBundledNpm({
    cacheDir: resolve(repoRoot, "node_modules", ".cache", "drora-bundled-npm"),
    glmDir,
  });
  console.log(`[prepare:agent-bundle] staged npm@${BUNDLED_NPM_VERSION} into ${stagedRoot}`);
}

function stageSharpForNodeReplPlugin() {
  if (!isSharpRequiredByComputerUse({ desktopPackageRoot: desktopRoot })) {
    console.log(
      "[prepare:agent-bundle] Computer Use package does not declare sharp, skip sharp staging",
    );
    return;
  }
  // `sharp` 仍然外部化——它包含无法内联的 native .node，运行时从**所在包**的 node_modules
  // 解析。2026-09-11 起 node_repl 宿主的 bundle 归 @drora/node-repl-host，所以 sharp 必须
  // stage 到宿主目录，否则宿主里的 `import sharp` 在打包后的 app 里解析不到。
  // CUA screenshot / get_app_state 的 native 依赖仍要放进 CUA plugin 自己的 node_modules；
  // Browser Use 目录保留一份兼容 staging。三份 staging 都位于 plugin 子目录下，避免
  // electron-builder 过滤 extraResources 根目录的 node_modules。
  const pluginStagedDirs = [
    [NODE_REPL_HOST_PACKAGE_NAME, resolve(glmDir, "packages", "node-repl-host")],
    [BROWSER_USE_PLUGIN_PACKAGE_NAME, resolve(glmDir, "packages", "browser-use-plugin")],
    [CUA_PLUGIN_PACKAGE_NAME, resolve(glmDir, "packages", "zcode-cua-plugin")],
  ];
  for (const [packageName, pluginStagedDir] of pluginStagedDirs) {
    if (!existsSync(resolve(pluginStagedDir, ".zcode-plugin", "plugin.json"))) {
      console.log(`[prepare:agent-bundle] ${packageName} not staged, skip sharp staging`);
      continue;
    }
    stageSharpIntoBundledAgents({
      desktopPackageRoot: desktopRoot,
      glmDir: pluginStagedDir,
      targetPlatform: { os: platform, arch },
    });
    console.log(
      `[prepare:agent-bundle] staged sharp into ${resolve(pluginStagedDir, "node_modules")} (${platform}-${arch})`,
    );
  }
}

async function stageCuaHelperRuntime() {
  // CUA helper 运行时(0.6.5 自建三件套):windows-helper.js + ax_native.node + node_modules。
  // resolveWindowsCuaRuntime 产品模式只读 resources/tools/cua-helper,缺文件即 fail-closed,
  // 因此这里整树暴装(含运行依赖)。
  // 第四十四轮修复：此前误落 glm/tools/cua-helper（随 glm→glm 映射进 Resources/glm/tools，
  // 消费方按 resourcesPath/tools/cua-helper 永远解析不到），且对所有平台无条件 staging——
  // 官方 mac 发行物的 glm 无 tools/ 目录（对照实测），该运行时是 Windows 专属。
  // 现迁到 bundled-tools/<platformKey>/cua-helper（与 ripgrep 同一 staging 模式），
  // 由 electron-builder 的 win32 专属 extraResources 条目映射到 resources/tools/cua-helper。
  //
  // 上游 v3.16.1 用独立 stageSharpForNodeReplPlugin + isSharpRequiredByComputerUse 门控
  // sharp staging；Drora 侧同等职责由 officialPluginPackages 的 stagedNativeRuntimes
  // 声明统一承担（stageOfficialPlugins 内按目标平台重产，见上方注释），且本仓
  // @drora/drora-cua 不声明 sharp、cua 插件 seed 钉死 0.6.3 形态（node_modules/sharp），
  // 套用上游门控会直接打挂 requiredSeedPaths 校验，故不采纳该独立函数与门控。
  if (platform !== "win32") {
    console.log(
      `[prepare:agent-bundle] skip cua helper runtime on ${platformKey} (win32-only; 官方 mac glm 无 tools/)`,
    );
    return;
  }
  // 两条独立写入链曾先拷真实 Helper、再从无产物契约的 SDK 重建并失败；统一 staging owner。
  const sourceRoot = await resolveWindowsCuaHelperSourceRoot({
    runtimePackageDir: process.env.DRORA_CUA_HELPER_RUNTIME_PACKAGE_DIR,
    devRoot: process.env.DRORA_CUA_DEV_ROOT,
    servicesPackageRoot: resolve(repoRoot, "packages/services"),
  });
  const desktopPackage = JSON.parse(await readFile(resolve(desktopRoot, "package.json"), "utf8"));
  await prepareWindowsCuaHelperAssets({
    sourceRoot,
    outputRoot: resolve(desktopRoot, "bundled-tools"),
    targetPlatform: { os: platform, arch, key: platformKey },
    electronVersion: desktopPackage.devDependencies.electron,
  });
  console.log(
    `[prepare:agent-bundle] staged cua helper runtime bundled-tools/${platformKey}/cua-helper`,
  );
}

// 修复原因：Electron 生产包只带 resources/glm/drora.cjs 时，app-server 进程的
// __dirname 附近没有官方插件目录，启动时 seed 找不到 source，用户侧不会自动得到内置插件。
// 这里把官方插件按 bootstrap 的 rootCandidates 期望放到 glm/packages/*-plugin，
// 让 Electron Node 运行 drora.cjs 时复用同一套 filesystem seed 逻辑。
// browser-use runtime 的声明生成依赖 @drora/core/dist。CI 干净检出没有该产物，
// 必须先构建 CLI 依赖，再构建官方插件；开发机残留的 dist 曾掩盖这个顺序问题。
buildCliBundle();
buildOfficialPluginRuntimes();
await stageBundle();
stageOfficialPlugins();
stageBundledSkillPack();
await stageBundledNpmRuntime();
// stageKoffiForCuaPlugin() 陈旧调用已删（W4 2026-11-11）：该函数在 3.17.2 CLI 拆
// 独立 workspace 合并后已不存在（定义消失、调用残留——ReferenceError 即断链）；
// koffi staging 现由 stageOfficialPlugins 内 stagedNativeRuntimes 循环承载
// （zcode-cua-plugin 声明 ["sharp","koffi"]，:516 stageKoffiIntoBundledAgents）。
stageSharpForNodeReplPlugin();
