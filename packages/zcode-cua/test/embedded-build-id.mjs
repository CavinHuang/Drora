#!/usr/bin/env node
// embeddedBuildId 接线验收（spec: specs/mac-cua-helper-app-alignment.md §六）。
// 用法：node test/embedded-build-id.mjs [bundled.app]
//   缺省对照 packages/zcode-cua-helper/dist-cua-helper/Drora Computer Use.app（我方构建副本）。
//
// 覆盖两段：
//   A. 身份读取机制：plutil -extract 从 bundled Info.plist 读出
//      ZCodeCUAHelperBuildId / CFBundleShortVersionString（desktop
//      desktopCuaHelperBuildIdentity.ts 的同款命令与键）。
//   B. 安装链组合：读取结果作为 embeddedBuildId/version 传入
//      createCuaHelperInstaller（与桌面包装层同构的组合），对自建副本走
//      路线 A 放行（allowUnsignedDistribution，specs/drora-rename.md
//      2026-09-28 修订：Helper 身份已 Drora 化，官方 staging 参照副本保留
//      官方身份与原名，不再作为本测试的安装对象——其 bundle id 与我方
//      期望恒异，release 链的 bundle-id/TeamID 门由 adhoc-distribution-profile
//      的 vse 分支断言覆盖）。
// 桌面包装层本体 import electron，无法在纯 node 测试中加载；其行为由
// A（读取机制）+ B（字段组合契约）组合覆盖。
//
// 身份变体跟随（2026-11-19 门禁修复，spec §四.4）：dist-cua-helper 共享产物位
// 的身份随最后一次构建链漂移——打包链（prepare:cua-helper）恒 stable，dev-desktop
// 链（ee04bea14 起）以 CUA_HELPER_BUNDLE_ID_OVERRIDE 覆写同一路径为 .dev 完整
// 身份。本测试验证的是读取机制 + 安装接线契约，不钉扎产物口味：接受 Drora 双身份
// （HELPER_BUNDLE_ID / DEV_CUA_HELPER_BUNDLE_ID 单一出处），安装期望随产物实际
// 身份构造（stable→production env；.dev→dev runtime env + Nh() 的 env 覆盖通道）。
import { HELPER_BUNDLE_ID, DEV_CUA_HELPER_BUNDLE_ID } from "@drora/drora-cua/broker/helperConstants";
import { spawnSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

// 平台守卫：身份读取依赖 macOS 专有的 /usr/bin/plutil 与 .app bundle 结构，
// 非 darwin（win/linux）上 plutil 必不可用、Info.plist 路径不存在——裸跑必挂。
// 与 test/lazy-discovery-bridge.mjs 的 non-darwin SKIP 守卫同形态（10-plugin-audit §四处置）。
if (process.platform !== "darwin") {
  console.log("SKIP embedded-build-id: non-darwin platform");
  process.exit(0);
}

const packageRoot = new URL("..", import.meta.url).pathname;
const bundledApp =
  process.argv[2] ??
  resolve(packageRoot, "../zcode-cua-helper/dist-cua-helper/Drora Computer Use.app");
const plistPath = join(bundledApp, "Contents", "Info.plist");

// —— A. 身份读取 ——
function readKey(key) {
  const result = spawnSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plistPath], {
    encoding: "utf8",
    timeout: 2000,
    maxBuffer: 64 * 1024,
  });
  const value = (result.stdout ?? "").trim();
  assert.equal(result.status, 0, `plutil -extract ${key} failed`);
  return value;
}
const embeddedBuildId = readKey("ZCodeCUAHelperBuildId");
const version = readKey("CFBundleShortVersionString");
const bundleId = readKey("CFBundleIdentifier");
assert.ok(embeddedBuildId.length > 0, "build id present");
assert.match(version, /^\d+\.\d+\.\d+$/, "version shape");
// 产物必须是 Drora 双身份之一（stable=打包链缺省 / .dev=dev-desktop 链 override，
// 见文件头"身份变体跟随"）；官方 staging 身份（dev.zcode.*）仍被拒——其安装链
// 由 adhoc-distribution-profile 的 vse 分支断言覆盖，不走本测试。
const isDevVariant = bundleId === DEV_CUA_HELPER_BUNDLE_ID;
assert.ok(
  bundleId === HELPER_BUNDLE_ID || isDevVariant,
  `bundled app must carry a Drora helper identity (${HELPER_BUNDLE_ID} or ${DEV_CUA_HELPER_BUNDLE_ID}), got ${bundleId}`,
);
console.log(`A. identity read: bundleId=${bundleId} buildId=${embeddedBuildId} version=${version}`);
// .dev 变体走 Nh() 的 env 覆盖通道，该通道仅在 dev runtime（bn()）下可读；built
// trust-policy 的折叠常量 Ere 在模块加载期取 NODE_ENV!=="production"，故动态
// import 前须排除外层 NODE_ENV=production 让 Ere 确定为真（否则覆盖通道死路，
// 期望恒 stable → mismatch 硬失败，不会静默假绿）。
if (isDevVariant && process.env.NODE_ENV === "production") process.env.NODE_ENV = "development";

// —— B. 路线 A 安装链（接线契约）——
const mod = await import("../broker/server/helperInstaller.js");
const home = join(tmpdir(), `cua-wiring-${Date.now()}`);
mkdirSync(home, { recursive: true });
const logger = { info() {}, warn() {}, error() {}, debug() {} };
try {
  const installer = mod.createCuaHelperInstaller({
    // 安装期望随产物实际身份构造（spec §四.4"身份变体跟随"）：stable 产物按
    // production 形态取 Nh() 兜底 stable id；.dev 产物走 dev runtime env +
    // ZCODE_CUA_HELPER_BUNDLE_ID 覆盖（Nh() 唯一期望 id env 通道）。
    env: {
      ...process.env,
      ZCODE_HOME: home,
      ...(isDevVariant
        ? { ZCODE_RUNTIME_ENV: "development", ZCODE_CUA_HELPER_BUNDLE_ID: DEV_CUA_HELPER_BUNDLE_ID }
        : { ZCODE_RUNTIME_ENV: "production" }),
    },
    logger,
    bundledAppPath: bundledApp,
    embeddedBuildId,
    version,
    allowUnsignedDistribution: true,
  });
  const appPath = await installer.ensureInstalled();
  assert.ok(appPath, "installed path returned");
  // meta 落安装根（appPath 的父目录）；dev runtime 下 XC() 会把根切到
  // computer-use/dev（helper-launcher XC 的 dev-desktop 变体段），不能钉死
  // computer-use 直下——随实际 appPath 取位（spec §四.4"身份变体跟随"）。
  const meta = JSON.parse(
    readFileSync(join(dirname(appPath), ".zcode-cua-helper-meta.json"), "utf8"),
  );
  assert.equal(meta.verificationMode, "local_dev_unsigned", "route-A verification mode");
  assert.equal(meta.releaseEligible, false, "not release eligible under route A");
  assert.equal(meta.buildId, embeddedBuildId, "meta carries the bundled build id");
  assert.equal(meta.version, version, "meta carries the bundled version");
  assert.equal(meta.bundleId, bundleId, "meta carries the artifact's Drora bundle id");
  assert.equal(meta.source, "bundled:zcode-app", "bundled source");
  const again = await installer.ensureInstalled();
  assert.equal(again, appPath, "idempotent re-install");
  console.log(
    `B. route-A install: mode=${meta.verificationMode} buildId=${meta.buildId} version=${meta.version} idempotent=ok`,
  );
  console.log("\nembeddedBuildId 接线验收通过 ✓");
} finally {
  rmSync(home, { recursive: true, force: true });
}
