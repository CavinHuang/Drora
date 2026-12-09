import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { isRealComputerUseProducerInstalled } from "../packages/desktop/scripts/computer-use-producer.mjs";
import { resolveDevDesktopWindowsCuaEnv } from "./dev-desktop-cua-env.mjs";
import { withPinnedNodePath } from "./mise-toolchain-env.mjs";
import { quoteArgsForWindowsShell } from "./spawn-command.mjs";

const requestedEnv = process.argv[2]?.trim().toLowerCase();
const agentBytecode = process.argv.slice(3).includes("--agent-bytecode");
if (requestedEnv !== "test" && requestedEnv !== "production") {
  console.error("Usage: node scripts/dev-desktop-env.mjs <test|production> [--agent-bytecode]");
  process.exit(1);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 修复原因：Windows 上写死 `pnpm.cmd` 时，只装了独立 pnpm.exe（没有 .cmd shim，如部分 nvm 发行版）
// 的机器会报“pnpm.cmd 不是内部或外部命令”，dev:desktop 直接退出码 1。run() 在 Windows 上
// 已经 shell:true，cmd.exe 会按 PATHEXT 解析裸 `pnpm`，.exe 和 .cmd 两种安装都能找到。
const pnpmCommand = "pnpm";
// Computer Use Helper 只由真实 producer 提供；开源占位包下不构建 Helper、不注入 Helper 环境。
// 见 docs/desktop/computer-use-producer-detection.md。
const hasComputerUseProducer = isRealComputerUseProducerInstalled({
  desktopPackageRoot: join(repoRoot, "packages", "desktop"),
});
const computerUseDevEnv = hasComputerUseProducer ? await resolveComputerUseDevEnv() : {};

async function resolveComputerUseDevEnv() {
  const { DEV_HELPER_APP_NAME } = await import("@drora/drora-cua/broker/helperConstants");
  const sourceBuiltCuaHelperVersion = JSON.parse(
    readFileSync(join(repoRoot, "package.json"), "utf8"),
  ).version;
  if (typeof sourceBuiltCuaHelperVersion !== "string" || !sourceBuiltCuaHelperVersion.trim()) {
    throw new Error("Root package.json must define the Dev Computer Use Helper version");
  }
  // 产物真源随仓内构建脚本（packages/zcode-cua-helper/dist-cua-helper，与
  // prepare-cua-helper.mjs 及 zcode-cua 测试集同一出处）。旧的
  // packages/desktop/dist-cua-helper 是 drora-toolset 仓本地壳的搬运目的地，
  // 该壳从未进过本仓 git，丢失后此路径恒不存在。
  const sourceBuiltCuaHelperApp = join(
    repoRoot,
    "packages",
    "zcode-cua-helper",
    "dist-cua-helper",
    DEV_HELPER_APP_NAME,
  );
  return {
    // Standard dev launch must test the Helper built from this checkout.
    // Falling back to ~/.drora can silently reuse a same-version stale
    // Helper and make native changes appear verified when they never ran.
    // 修复原因（2026-11-19 实机终验全链诊断）：agent 树（CLI→node-repl host→切段
    // 引擎）的 Helper 懒启动读官方键 ZCODE_CUA_BUNDLED_HELPER_APP_PATH——官方桌面
    // resolveSpawnEnv 不注入该键、靠切段 Wz 候选回落官方根 ~/.zcode/computer-use；
    // Drora dev 链若无官方键，engine 首调连稳定路径 broker.sock 失败后懒拉会去
    // ~/.zcode 找官方 Helper（buildId 门必拒，切段 pin=0.6.5 世代），调用挂到超时
    // （Helper 日志零连接+「CUA request timeout」实证）。双写官方键把懒启动钉到本
    // checkout 构建的 dev Helper；dev 门（ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL）
    // 已双写，切段 :45039 会自动为懒拉 Helper 带 allow-unsigned/external 双旗标。
    ZCODE_CUA_BUNDLED_HELPER_APP_PATH: sourceBuiltCuaHelperApp,
    // 同因双写：切段安装器 dev 门内读官方键 ZCODE_CUA_HELPER_BUILD_ID 覆盖内嵌 pin
    // （pipeline-326130-a2d1ba73）；dev Helper 自称 local-dev（build 脚本缺省），
    // 不覆盖则 expected==installed 之外的另一种失配：官方键 ZCODE_CUA_HELPER_VERSION 与随包版本不一致
    // 时同样触发内容刷新循环。
    ZCODE_CUA_HELPER_BUILD_ID: "local-dev",
    ZCODE_CUA_HELPER_VERSION: sourceBuiltCuaHelperVersion,
    // Keep Dev Desktop separate from signed Stable/Preview and standalone MCP installs.
    ZCODE_CUA_HELPER_INSTALL_VARIANT: "dev-desktop",
    // 修复原因：仅传 bundled path 不会进入 unsigned-local 的同版本内容刷新分支，
    // 导致标准 dev 启动继续复用 ~/.drora 中 native ABI 已过期的 Helper。
    // 修复原因（2026-11-15 dev 实测）：冻结还原区（helper-launcher.ts qre、
    // orphan-reaper.ts Ps）按官方键 ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL 判定路线 A
    // 的 local_dev_unsigned 旁路（bn dev 门内生效）；环境变量键保持官方名（台账 77），
    // 本链只写官方键，ad-hoc 自建 Helper 走严格 TeamID 校验必死（verification_failed:
    // not signed with a stable Apple TeamIdentifier）。按 AGENTS.md 改名边界规则补写
    // 官方键（先例：node-repl-host server.js 双读兜底）；发行构建 __ZCODE_LOCAL_
    // DEVELOPMENT_RUNTIME__ 折叠 false，bn 恒 false，双写不构成发行面逃逸口。
    ...(process.platform === "darwin"
      ? {
          ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL: "1",
          // 回滚说明（2026-11-17，回归修复 e816ddbb5 的 env 注入）：
          // ZCODE_CUA_PERMISSION_BROKER_SOCKET/XDG_RUNTIME_DIR 的 dev 隔离注入经
          // 全局 env 传播进 agent 会话，劫持了官方 computer-use 插件 MCP（该键正是
          // 插件 MCP 的 socket 注入契约键，mcp/server.ts readTrimmed(env, ...) 优先
          // 消费）——插件被连到无人监听的隔离 socket，「starting up, not accepting
          // connections」重试到操作超时。desktopRuntimeEnv 对 host 与 agent CLI 是
          // 同一份 env（无 host-only 分层），跨链 env 注入在本架构下不可行。产品链
          // Helper 回落全局 socket（/tmp/zcode-cua-<uid>/broker.sock，与官方插件
          // Helper 共用，互堵风险由 Helper 正常生命周期管理收敛）；跨 App socket
          // 隔离若要重做，须先落 host-only env 分层（spec 待立）。
        }
      : {}),
    // Windows 侧对应物：缺省把 CUA runtime 绑到本 checkout 已安装的 producer，
    // 否则 host 会去读 dev 下不存在的 resources/tools/cua-helper。见 dev-desktop-cua-env.mjs。
    ...resolveDevDesktopWindowsCuaEnv({
      platform: process.platform,
      repoRoot,
      env: process.env,
    }),
  };
}

function run(command, args, extraEnv = {}) {
  return new Promise((resolveRun, rejectRun) => {
    // Windows 下 shell:true 只按空格拼接参数；仓库路径含空格（如 E:\Z Code\...）时
    // node <script> 的脚本路径会被 cmd 截断成 E:\Z 并报 Cannot find module，因此先补引号。
    const spawnArgs = process.platform === "win32" ? quoteArgsForWindowsShell(args) : args;
    const child = spawn(command, spawnArgs, {
      cwd: repoRoot,
      env: withPinnedNodePath(
        {
          ...process.env,
          ZCODE_ENV: requestedEnv,
          ZCODE_DESKTOP_AGENT_BYTECODE: agentBytecode ? "1" : "0",
          ...computerUseDevEnv,
          ...extraEnv,
        },
        process.execPath,
      ),
      stdio: "inherit",
      // Windows 上由 cmd.exe 按 PATHEXT 解析 pnpm（.cmd shim 或独立 .exe）；Node 不经 shell 起不了 .cmd
      shell: process.platform === "win32",
    });

    child.on("error", rejectRun);
    child.on("exit", (code, signal) => {
      if (code === 0) {
        resolveRun();
        return;
      }
      rejectRun(
        new Error(
          signal
            ? `${command} exited with signal ${signal}`
            : `${command} exited with code ${code ?? "unknown"}`,
        ),
      );
    });
  });
}

try {
  if (process.platform === "darwin" && hasComputerUseProducer) {
    // 修复原因：原引用的 scripts/build-cua-helper-app.mjs 是 drora-toolset 仓的
    // 未提交本地副本（runbook docs/cua/producer/local-dev-helper-runbook.md 可证），
    // 从未进过本仓 git，丢失后 dev 启动即 MODULE_NOT_FOUND。仓内真身为
    // packages/zcode-cua-helper/build-cua-helper-app.mjs（不解析 CLI 参数，env 驱动，
    // 与 prepare-cua-helper.mjs 同一契约）；旧 --allow-unsigned-launcher-local-dev
    // 旗标的等价 env 形态即路线 A 的 CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1。
    await run(
      process.execPath,
      [resolve(repoRoot, "packages", "zcode-cua-helper", "build-cua-helper-app.mjs")],
      {
        CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER: "1",
        // 2026-11-17 终局修复：dev 变体身份必须在构建期整体产出（SEA 内 bundle id
        // 常量 + plist + 签名 id 三处同源）。此前 d76be9d2e 只在暂存期改外壳 plist，
        // 二进制内 broker_info 上报仍是 stable 常量 → live 复核「上报 stable ≠ 期望
        // .dev」恒 mismatch，Helper 监听后 0.7s 被 terminateHelperPid 处决、host 永久
        // unhealthy、所有 CUA 调用「starting up」短路（Drora 会话深诊报告
        // cua-diagnosis-2026-11-17.md + 本会话全参数复现双重实证）。
        CUA_HELPER_BUNDLE_ID_OVERRIDE: "dev.drora.cua-helper.dev",
      },
    );
    // dev-desktop 变体按 DEV_HELPER_APP_NAME（Drora Computer Use Dev.app）识别与安装
    // （zcode-cua-helper 的 helperLauncher/helperReaper 按该名取装）。构建脚本产出
    // HELPER_APP_NAME 产物（已带完整 .dev 身份），ditto 出 Dev 命名副本作为安装源，
    // 保证 ZCODE_CUA_BUNDLED_HELPER_APP_PATH 指向的路径真实存在。暂存副本需以
    // 本机自签证书重签（TCC 锚=证书哈希，跨重建持久；缺省回退 ad-hoc 零配置）。
    const { HELPER_APP_NAME, DEV_HELPER_APP_NAME, DEV_CUA_HELPER_BUNDLE_ID } = await import(
      "@drora/drora-cua/broker/helperConstants"
    );
    const distCuaHelperDir = resolve(repoRoot, "packages", "zcode-cua-helper", "dist-cua-helper");
    const stagedDevApp = resolve(distCuaHelperDir, DEV_HELPER_APP_NAME);
    await run("/usr/bin/ditto", [
      resolve(distCuaHelperDir, HELPER_APP_NAME),
      stagedDevApp,
    ]);
    const devExecutableName = "Drora Computer Use";
    const resolveDevSigningIdentity = () => {
      const configured = process.env.DRORA_CUA_HELPER_SIGNING_IDENTITY?.trim();
      if (configured) return configured;
      const probe = spawnSync(
        "/usr/bin/security",
        ["find-identity", "-v", "-p", "codesigning"],
        { encoding: "utf8" },
      );
      const match = probe.stdout?.match(
        /^\s*\d+\)\s+([0-9A-F]{40})\s+"[^"]*Drora Desktop Signing"/m,
      );
      // 用证书哈希而非名字：唯一且不受钥匙串改名影响。
      return match?.[1] ?? "-";
    };
    const devSigningIdentity = resolveDevSigningIdentity();
    await run("/usr/bin/codesign", [
      "--force",
      "--sign",
      devSigningIdentity,
      "--identifier",
      DEV_CUA_HELPER_BUNDLE_ID,
      join(stagedDevApp, "Contents", "MacOS", devExecutableName),
    ]);
    await run("/usr/bin/codesign", [
      "--force",
      "--sign",
      devSigningIdentity,
      "--identifier",
      DEV_CUA_HELPER_BUNDLE_ID,
      stagedDevApp,
    ]);
  }
  // The public dev scripts delegate here instead of invoking the package's
  // `dev` lifecycle directly, so pnpm will not run `pre-dev` automatically.
  // Preserve its runtime-asset preparation and stale `out` cleanup explicitly
  // before rebuilding bundles or starting Electron.
  await run(pnpmCommand, ["--filter", "@drora/desktop", "pre-dev"]);
  // On Windows, use "node" (resolved via PATHEXT) to avoid "C:\Program Files\..." space issues
  await run(process.platform === "win32" ? "node" : process.execPath, [
    resolve(repoRoot, "scripts/build-desktop-agent-cli.mjs"),
  ]);
  if (agentBytecode) {
    await run(process.platform === "win32" ? "node" : process.execPath, [
      resolve(repoRoot, "scripts/build-desktop-agent-bytecode.mjs"),
    ]);
  }
  await run(pnpmCommand, ["--filter", "@drora/desktop", "dev:runtime"]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
