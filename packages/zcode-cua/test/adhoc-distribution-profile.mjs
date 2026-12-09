#!/usr/bin/env node
// 路线 A 分发 profile 验收（第五十轮，spec: specs/mac-cua-helper-app-alignment.md §七.0a）。
// 用法：node test/adhoc-distribution-profile.mjs
// 覆盖：
//   A. resolveCuaHelperLiveCodeRequirement live 复核 requirement 三分支（严格 TeamID 锚 / dev 隔离 id / adhoc 分发产品 id）。
//   B. 发射参数：allowUnsignedLauncherLocalDev 才携带 --allow-unsigned-launcher-local-dev。
//   C. 生产形态 E2E：NODE_ENV=production、无 dev env、DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1，
//      CuaHelperHost 全链 launch（LS + token 文件）→ health → live 复核（adhoc 分支）→
//      permission_status 应答 → stop；对照组（严格门，无分发标记）必须 fail-closed。
//      E2E 需折叠构建的 Helper（CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1），缺失时自动重建；
//      CI/无前置环境可设 CUA_ADHOC_PROFILE_E2E=0 只跑离线段（A/B）。
// 退出码（S1，spec §十.1）：没执行的段计入 coverageGaps 并落盘；--require-full-coverage /
//      CUA_REQUIRE_FULL_COVERAGE=1 时遇跳过非零（此前无论 E2E 是否执行都以 0 退出并打印 ALL OK）。
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { finishCoverage } from "./coverage-summary.mjs";

const packageRoot = new URL("..", import.meta.url).pathname;
// helper-host 的编译期 dev 折叠在模块加载时求值（NODE_ENV !== "production"）；
// 必须先置 production 再动态 import，模拟打包态 host 进程。
process.env.NODE_ENV = "production";

const launcherMod = await import("../broker/server/helperLauncher.js");
// createLaunchServicesLauncher 在 R3 宿主段还原稿 helper-launcher.ts（官方同名），不在 R1 的 helperLauncher.ts
const { createLaunchServicesLauncher } = await import("../broker/server/helper-launcher.js");
const hostMod = await import("../broker/server/helper-host.js");

// —— A. resolveCuaHelperLiveCodeRequirement 三分支 ——
const { resolveCuaHelperLiveCodeRequirement: vse } = hostMod;
assert.equal(
  vse({ expectedBundleId: "dev.drora.cua-helper", env: {} }),
  'anchor apple generic and identifier "dev.drora.cua-helper" and certificate leaf[subject.OU] = "8A5X4JJ39T"',
  "strict branch keeps TeamID anchor",
);
assert.equal(
  vse({ allowAdHocLocalDev: true, expectedBundleId: "dev.drora.cua-helper.dev" }),
  'identifier "dev.drora.cua-helper.dev"',
  "dev branch keeps isolated dev bundle id",
);
assert.throws(
  () => vse({ allowAdHocLocalDev: true, expectedBundleId: "dev.drora.cua-helper" }),
  /isolated dev bundle identifier/,
  "dev branch rejects product bundle id",
);
assert.equal(
  vse({
    allowAdHocLocalDev: true,
    adhocDistribution: true,
    expectedBundleId: "dev.drora.cua-helper",
  }),
  'identifier "dev.drora.cua-helper"',
  "adhoc distribution branch accepts product bundle id with identifier anchor",
);
assert.throws(
  () =>
    vse({
      allowAdHocLocalDev: true,
      adhocDistribution: true,
      expectedBundleId: "dev.drora.cua-helper.dev",
    }),
  /isolated dev bundle identifier/,
  "adhoc distribution branch rejects dev bundle id",
);
console.log("A. resolveCuaHelperLiveCodeRequirement branches OK");

// —— B. 发射参数折叠 ——
const { randomUUID } = await import("node:crypto");
const launchArgsHome = join(tmpdir(), `cua-adhoc-args-${Date.now()}`);
mkdirSync(join(launchArgsHome, ".launch-cancel"), { recursive: true });
const baseLaunchInput = {
  appPath: "/tmp/helper.app",
  socketPath: join(launchArgsHome, "broker.sock"),
  version: "3.14.3",
  expectedAppBundlePath: "/tmp/helper.app",
  brokerLaunchGuard: {
    deadlineEpochMs: Date.now() + 30000,
    cancelFilePath: join(
      launchArgsHome,
      ".launch-cancel",
      `.broker-launch-cancel-${randomUUID()}.sentinel`,
    ),
  },
};
const flagArgs = launcherMod.buildHelperOpenArgs(
  { ...baseLaunchInput, allowUnsignedLauncherLocalDev: true },
  process.pid,
);
assert.ok(
  flagArgs.includes("--allow-unsigned-launcher-local-dev"),
  "launcher carries --allow-unsigned-launcher-local-dev when allowed",
);
const strictArgs = launcherMod.buildHelperOpenArgs(baseLaunchInput, process.pid);
assert.ok(
  !strictArgs.includes("--allow-unsigned-launcher-local-dev"),
  "strict launcher omits --allow-unsigned-launcher-local-dev",
);
rmSync(launchArgsHome, { recursive: true, force: true });
console.log("B. launcher arg fold OK");

// —— B2. 引擎 runtime.ts 懒复活链路（路线 A 对称校验，2026-12-01 全栈审查补齐）——
// 静态钉死 runtime.js 的两处路线 A 透传，避免后续同步官方 runtime 时再次丢失，导致打包态
// Helper 300s 闲置自灭后 agent 侧懒复活必败（ensureInstalled 验签失败 / launchHelperApp exit 2）。
{
  const { readFileSync } = await import("node:fs");
  const runtimeSrc = readFileSync(resolve(packageRoot, "runtime.js"), "utf8");
  assert.ok(
    runtimeSrc.includes('env.DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1"') &&
      runtimeSrc.includes("allowUnsignedDistribution: true") &&
      runtimeSrc.includes("DRORA_CUA_HELPER_EMBEDDED_BUILD_ID") &&
      runtimeSrc.includes("DRORA_CUA_HELPER_EMBEDDED_VERSION"),
    "runtime.js ensureStandaloneHelperLaunched & launchHelperApp carry Route-A adhoc passthrough",
  );
  console.log("B2. runtime lazy-revival Route-A passthrough OK");
}

// —— C. 生产形态 E2E ——
const skipped = [];
const runE2E = process.env.CUA_ADHOC_PROFILE_E2E !== "0";const helperApp = resolve(
  packageRoot,
  "../zcode-cua-helper/dist-cua-helper/Drora Computer Use.app",
);
const helperExe = join(helperApp, "Contents", "MacOS", "Drora Computer Use");

function readProvenance() {
  try {
    return JSON.parse(execFileSync(helperExe, ["--cua-helper-provenance-smoke"], { encoding: "utf8" }));
  } catch {
    return null;
  }
}

async function ensureFoldedHelper() {
  if (!existsSync(helperExe)) return false;
  const provenance = readProvenance();
  if (provenance?.allowUnsignedLauncherLocalDev === true) return true;
  // 产物在但未折叠（默认构建）——E2E 分发段需要折叠产物，重建。
  return null;
}

if (runE2E) {
  let folded = await ensureFoldedHelper();
  let buildFailure = null;
  if (folded === false || folded === null) {
    console.log("[adhoc-profile] 构建/重建折叠 Helper（CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1）…");
    try {
      // 直接以当前 node 运行构建脚本：pnpm --filter 会被 volta shim 解析到
      // 项目钉扎外的 node（实测 18），SEA 守卫需要与骨架 ABI 一致的 node。
      execFileSync(process.execPath, ["build-cua-helper-app.mjs"], {
        cwd: resolve(packageRoot, "../zcode-cua-helper"),
        env: {
          ...process.env,
          CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER: "1",
          CUA_HELPER_BUILD_ID: "drora-adhoc-profile-test",
        },
        stdio: "inherit",
      });
      folded = (await ensureFoldedHelper()) === true;
    } catch (error) {
      // 构建失败以前只 warn 一句就以 0 退出；现在计入覆盖缺口并带原因落盘（严格模式非零）。
      buildFailure = String(error?.message ?? error).split("\n")[0];
      console.warn(`[adhoc-profile] Helper 构建失败，E2E 段未执行：${buildFailure}`);
    }
  }

  if (folded === true) {
    const provenance = readProvenance();
    assert.equal(provenance.bundleId, "dev.drora.cua-helper", "helper bundle id is product id");

    const home = join(tmpdir(), `cua-ap-${Date.now().toString(36)}`);
    mkdirSync(home, { recursive: true });
    // darwin sun_path 预算 104 字节：长前缀 + pending 后缀会超限（connect EINVAL），
    // socket 名保持极短并逐次递增避免串扰。
    let socketSeq = 0;
    const productionEnv = {
      ...process.env,
      DRORA_CUA_HELPER_ADHOC_DISTRIBUTION: "1",
    };
    delete productionEnv.ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL;

    const makeHost = (env) =>
      new hostMod.CuaHelperHost({
        launcher: createLaunchServicesLauncher(),
        helperAppCandidates: [helperApp],
        env,
        healthTimeoutMs: 20000,
        mintSocketPath: () => join(home, `b${(socketSeq += 1)}.sock`),
        logger: {
          info: () => {},
          warn: () => {},
          debug: () => {},
        },
      });

    // C1. 分发门全链：launch → health → live 复核（adhoc 分支）→ permission_status
    const adhocHost = makeHost(productionEnv);
    const handle = await adhocHost.start();
    try {
      assert.equal(handle.bundleId, "dev.drora.cua-helper", "claimed bundle id matches");
      // R10 认证模型换代：token 文件链已退役（官方 0.6.5+ 无 token 门），handle 携带的是 host 铸造的
      // pluginAuthority 与预留 socketPath——此前的 `handle.token` 断言是换代前遗留，已过期。
      assert.ok(handle.pluginAuthority, "host 铸造 pluginAuthority（R10 认证模型）");
      assert.ok(handle.socketPath, "handle 携带预留 socketPath");
      const status = await adhocHost.queryPermissionStatus(5000);
      assert.ok(status && typeof status === "object", "permission_status responds");
    } finally {
      await adhocHost.stop();
    }
    console.log("C1. adhoc distribution full chain OK");

    // C2. 对照组：同一 Helper、严格门（无分发标记）必须 fail-closed
    const strictEnv = { ...process.env };
    delete strictEnv.DRORA_CUA_HELPER_ADHOC_DISTRIBUTION;
    delete strictEnv.ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL;
    const strictHost = makeHost(strictEnv);
    let strictRejected = false;
    try {
      await strictHost.start();
    } catch {
      strictRejected = true;
    } finally {
      await strictHost.stop().catch(() => {});
    }
    assert.ok(strictRejected, "strict gate rejects adhoc helper without distribution flag");
    console.log("C2. strict gate fail-closed OK");

    rmSync(home, { recursive: true, force: true });
  } else {
    skipped.push(
      buildFailure
        ? `e2e: folded helper build failed (${buildFailure})`
        : "e2e: folded helper app absent",
    );
    console.log(
      buildFailure
        ? `SKIPPED [adhoc-profile] Helper 构建失败，E2E 段未执行（离线段 A/B 已通过）`
        : "SKIPPED [adhoc-profile] 折叠 Helper 不可得，E2E 段未执行（离线段 A/B 已通过）",
    );
  }
} else {
  skipped.push("e2e: CUA_ADHOC_PROFILE_E2E=0");
  console.log("SKIPPED [adhoc-profile] CUA_ADHOC_PROFILE_E2E=0，E2E 段未执行（离线段 A/B 已通过）");
}

process.exit(finishCoverage({ tool: "adhoc-distribution-profile", skipped }));
