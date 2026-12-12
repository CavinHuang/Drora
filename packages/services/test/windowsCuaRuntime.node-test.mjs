// 第四十四轮回归测试：Windows CUA 运行时解析的 dev/product 双路径配对。
// 此前改名清扫把两处期望统一成 @drora/drora-cua，与随仓/随包实体的真实包名脱配：
// 产品路径对上游 runtime-manifest（@zcode/zcode-cua）必拒、dev 路径无任何包可满足。
// 本测试用真实实体（随仓运行时包 + 其 runtime-manifest）验证修复后的两条路径。
//
// W17：随仓 dev 根是双架构布局（droraCuaRuntime.windows.nativeAddonsByArch），dev 路径按
// arch 选包，缺省取宿主 process.arch。因此凡断言具体 addon 的用例都显式传 arch：不传时
// Apple Silicon macOS / windows-11-arm 宿主会命中 arm64 条目，按 x64 manifest 写死的断言就会误红。
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { CUA_HELPER_RUNTIME_PACKAGE_NAME } from "@drora/shared/cua-runtime-artifact-identity";
import { isSymlinkHostLimit } from "./helpers/symlinkHostLimit.mjs";

import {
  resolveWindowsCuaRuntime,
  WindowsCuaDevRuntimeResolutionError,
} from "../src/cua-permission-broker/windowsCuaDevRuntime.ts";

const REPO_RUNTIME_ROOT = resolve(
  import.meta.dirname,
  "../../../packages/zcode-cua-helper/runtime/cua-helper",
);
const manifest = JSON.parse(
  await readFile(join(REPO_RUNTIME_ROOT, "runtime-manifest.json"), "utf8"),
);
const ENTRY = "dist/windows-helper.js";
const X64_ADDON = "build/Release/ax_native.node";
const ARM64_ADDON = "build/Release/win32-arm64/ax_native.node";
const LEGACY_WINDOWS_CONTRACT = { entry: ENTRY, nativeAddon: X64_ADDON };
// W17_SHARED_CONTRACT：随仓运行时包的双架构契约形态（schema 向后兼容，nativeAddonsByArch 可选）。
const DUAL_ARCH_WINDOWS_CONTRACT = {
  ...LEGACY_WINDOWS_CONTRACT,
  nativeAddonsByArch: { x64: X64_ADDON, arm64: ARM64_ADDON },
};
// 非法契约矩阵：与 windowsCuaPackaging.node-test.mjs 的打包侧矩阵逐条相同——两处校验器
// （本文件走 requireExpectedPackage，打包侧走 describeRuntimeContractViolation）必须同口径。
const INVALID_NATIVE_ADDONS_BY_ARCH_CONTRACTS = [
  ["未支持的架构键", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { ia32: X64_ADDON } }],
  ["键名拼写错误", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64o: ARM64_ADDON } }],
  ["非字符串值", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: 42 } }],
  [
    "绝对路径",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "/build/Release/ax_native.node" } },
  ],
  [
    "Windows 盘符绝对路径",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "C:/build/ax_native.node" } },
  ],
  [
    ".. 越界",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "../../ax_native.node" } },
  ],
  [
    "反斜杠分隔",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "build\\Release\\ax_native.node" } },
  ],
  ["与 entry 相同", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: ENTRY } }],
  ["空对象", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: {} }],
  ["非对象（数组）", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: [ARM64_ADDON] }],
  ["非对象（字符串）", { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: ARM64_ADDON }],
  [
    "键名拼错成 nativeAddonByArch（第三个键不是 nativeAddonsByArch）",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonByArch: { arm64: ARM64_ADDON } },
  ],
];

function makeTempRoot(prefix) {
  const base = resolve(import.meta.dirname, ".tmp");
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

// W17 合成夹具：dev 解析只读 package.json 契约与 entry/addon 两个普通文件（不校验 PE/哈希），
// 因此可以用小文件构造任意契约形态，不依赖 win32-arm64 二进制是否已入库。
function writeDevRuntimeFixture(root, windows, addons = [X64_ADDON]) {
  mkdirSync(join(root, "dist"), { recursive: true });
  writeFileSync(join(root, ENTRY), "export {};\n");
  for (const addon of addons) {
    mkdirSync(dirname(join(root, addon)), { recursive: true });
    writeFileSync(join(root, addon), `addon-fixture:${addon}`);
  }
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: CUA_HELPER_RUNTIME_PACKAGE_NAME,
      version: "0.0.0-fixture",
      type: "module",
      droraCuaRuntime: { schema: 1, windows },
    }),
  );
}

// 祖先符号链接回归夹具：Windows 无开发者模式/管理员权限时创建符号链接会失败，
// 此时显式 skip（不静默弱化断言）；macOS/Linux 及具备权限的 Windows 均执行。
// 修复原因（2026-12-12，台账 114 返修）：原先任何创建错误都返回 false、被当成「宿主建不了」而跳过；
// 现在只有宿主限制才算（isSymlinkHostLimit），其余错误原样抛出，让用例失败。
function trySymlinkSync(target, path) {
  try {
    symlinkSync(target, path);
    return true;
  } catch (error) {
    if (isSymlinkHostLimit(error)) return false;
    throw error;
  }
}

test("符号链接夹具：只有宿主限制才算「建不了」，夹具自身的错误与归因不明的错误码必须抛出", () => {
  const withCode = (code) => Object.assign(new Error("symlink failed"), { code });
  for (const code of ["EPERM", "EACCES", "ENOTSUP"]) assert.equal(isSymlinkHostLimit(withCode(code)), true, code);
  // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：UNKNOWN 是 libuv 没有映射的 Windows 错误码，
  // 上一轮把它算作宿主限制，归因过强——夹具遇到没见过的错误也会静默跳过。
  for (const error of [
    withCode("UNKNOWN"),
    withCode("ENOENT"),
    withCode("EEXIST"),
    new Error("symlink failed"),
    undefined,
    null,
  ])
    assert.equal(isSymlinkHostLimit(error), false, String(error));
});

// manifest 里的相对路径是正斜杠；Windows join 出的是反斜杠路径，endsWith 逐字比较
// 会恒假（分叉原版断言只在 POSIX 成立，Windows 本地跑必挂）。按段比较与分隔符无关。
const endsWithManifestPath = (runtimePath, manifestRelative) => {
  const segments = runtimePath.split(/[\\/]/u);
  const expected = manifestRelative.split("/");
  return (
    segments.length >= expected.length &&
    expected.every(
      (segment, index) => segments[segments.length - expected.length + index] === segment,
    )
  );
};

test("dev 路径：随仓运行时包按显式 arch 选包（x64 → build/Release/ax_native.node）", async () => {
  const runtime = await resolveWindowsCuaRuntime({
    platform: "win32",
    env: { ZCODE_CUA_DEV_ROOT: REPO_RUNTIME_ROOT },
    arch: "x64",
  });
  assert.equal(endsWithManifestPath(runtime.entryPath, manifest.entry), true);
  assert.equal(endsWithManifestPath(runtime.addonPath, manifest.addon), true);
  assert.equal(endsWithManifestPath(runtime.addonPath, X64_ADDON), true);
  assert.equal(runtime.commandEnv.ELECTRON_RUN_AS_NODE, "1");
});

// W17 契约 ⇄ 资产一致性（真实实体）：随仓 package.json 每声明一个架构条目，该架构的 dev
// 解析就必须命中条目路径且文件真实存在（普通文件）。win32-arm64 二进制入库后此用例即对
// arm64 真实产物生效；入库前契约未声明 arm64，断言随契约回落到 nativeAddon，不误红。
test("dev 路径：随仓运行时包声明的 nativeAddonsByArch 逐架构可解析（真实实体）", async () => {
  const retainedPackage = JSON.parse(
    await readFile(join(REPO_RUNTIME_ROOT, "package.json"), "utf8"),
  );
  const retainedWindows = retainedPackage.droraCuaRuntime.windows;
  assert.equal(endsWithManifestPath(retainedWindows.nativeAddon, X64_ADDON), true);
  for (const arch of ["x64", "arm64"]) {
    const declaredAddon = retainedWindows.nativeAddonsByArch?.[arch] ?? retainedWindows.nativeAddon;
    const runtime = await resolveWindowsCuaRuntime({
      platform: "win32",
      env: { ZCODE_CUA_DEV_ROOT: REPO_RUNTIME_ROOT },
      arch,
    });
    assert.equal(
      endsWithManifestPath(runtime.addonPath, declaredAddon),
      true,
      `arch=${arch} 应解析到契约声明的 ${declaredAddon}，实际 ${runtime.addonPath}`,
    );
  }
});

test("dev 路径：显式 arch 按 nativeAddonsByArch 选包（x64 / arm64 各命中各的 addon）", async () => {
  const root = makeTempRoot("win-cua-dev-dualarch-");
  try {
    writeDevRuntimeFixture(root, DUAL_ARCH_WINDOWS_CONTRACT, [X64_ADDON, ARM64_ADDON]);
    for (const [arch, expectedAddon] of [
      ["x64", X64_ADDON],
      ["arm64", ARM64_ADDON],
    ]) {
      const runtime = await resolveWindowsCuaRuntime({
        platform: "win32",
        env: { ZCODE_CUA_DEV_ROOT: root },
        arch,
      });
      assert.equal(endsWithManifestPath(runtime.entryPath, ENTRY), true);
      assert.equal(endsWithManifestPath(runtime.addonPath, expectedAddon), true, `arch=${arch}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// 缺省 arch 取宿主 process.arch（options.arch ?? process.arch）：断言随宿主架构推导，
// 在 arm64 与 x64 宿主上都成立，不把某一侧写死。
test("dev 路径：未传 arch 时按宿主 process.arch 选包", async () => {
  const root = makeTempRoot("win-cua-dev-hostarch-");
  try {
    writeDevRuntimeFixture(root, DUAL_ARCH_WINDOWS_CONTRACT, [X64_ADDON, ARM64_ADDON]);
    const hostAddon = process.arch === "arm64" ? ARM64_ADDON : X64_ADDON;
    for (const options of [
      { platform: "win32", env: { ZCODE_CUA_DEV_ROOT: root } },
      { platform: "win32", env: { ZCODE_CUA_DEV_ROOT: root }, arch: process.arch },
    ]) {
      const runtime = await resolveWindowsCuaRuntime(options);
      assert.equal(endsWithManifestPath(runtime.addonPath, hostAddon), true);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("dev 路径：旧契约（无 nativeAddonsByArch）在任意 arch 下都解析 nativeAddon（向后兼容）", async () => {
  const root = makeTempRoot("win-cua-dev-legacy-");
  try {
    writeDevRuntimeFixture(root, LEGACY_WINDOWS_CONTRACT);
    for (const arch of ["x64", "arm64"]) {
      const runtime = await resolveWindowsCuaRuntime({
        platform: "win32",
        env: { ZCODE_CUA_DEV_ROOT: root },
        arch,
      });
      assert.equal(endsWithManifestPath(runtime.addonPath, X64_ADDON), true, `arch=${arch}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// 防混装：契约声明了目标架构但文件缺失时必须 missing-native-addon，不能悄悄改用
// nativeAddon（另一架构的 addon）。
test("dev 路径：声明了目标架构但 addon 缺失 → missing-native-addon，不回落到另一架构", async () => {
  const root = makeTempRoot("win-cua-dev-missing-arm64-");
  try {
    writeDevRuntimeFixture(root, DUAL_ARCH_WINDOWS_CONTRACT, [X64_ADDON]);
    await assert.rejects(
      resolveWindowsCuaRuntime({
        platform: "win32",
        env: { ZCODE_CUA_DEV_ROOT: root },
        arch: "arm64",
      }),
      (error) =>
        error instanceof WindowsCuaDevRuntimeResolutionError &&
        error.reason === "missing-native-addon" &&
        error.artifact === ARM64_ADDON,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("dev 路径：非法 nativeAddonsByArch 一律 fail-closed（invalid-package）", async () => {
  for (const [label, windows] of INVALID_NATIVE_ADDONS_BY_ARCH_CONTRACTS) {
    const root = makeTempRoot("win-cua-dev-badcontract-");
    try {
      // 文件齐全：确保拒绝来自契约校验本身，而不是缺文件。
      writeDevRuntimeFixture(root, windows, [X64_ADDON, ARM64_ADDON]);
      await assert.rejects(
        resolveWindowsCuaRuntime({
          platform: "win32",
          env: { ZCODE_CUA_DEV_ROOT: root },
          arch: "arm64",
        }),
        (error) =>
          error instanceof WindowsCuaDevRuntimeResolutionError &&
          error.reason === "invalid-package" &&
          error.artifact === "package.json",
        `${label} 应被判为 invalid-package`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("dev 路径：缺契约的包 fail-closed（invalid-package）", async () => {
  const root = makeTempRoot("win-cua-nopkg-");
  try {
    await assert.rejects(
      resolveWindowsCuaRuntime({ platform: "win32", env: { ZCODE_CUA_DEV_ROOT: root } }),
      (error) =>
        error instanceof WindowsCuaDevRuntimeResolutionError && error.reason === "invalid-package",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("产品路径：staged 布局（resources/tools/cua-helper + 上游 manifest）解析成功", async () => {
  // 模拟打包产物布局：extraResources 把 bundled-tools/<plat>/cua-helper 映射到 tools/cua-helper。
  const resourcesRoot = makeTempRoot("win-cua-product-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(resourcesRoot, "tools", "cua-helper"), { recursive: true });
    const runtime = await resolveWindowsCuaRuntime({
      platform: "win32",
      resourcesPath: resourcesRoot,
      arch: manifest.arch,
      electronVersion: manifest.electronVersion,
    });
    assert.equal(runtime.root, join(resourcesRoot, "tools", "cua-helper"));
    assert.equal(endsWithManifestPath(runtime.entryPath, manifest.entry), true);
  } finally {
    rmSync(resourcesRoot, { recursive: true, force: true });
  }
});

test("产品路径：arch 不匹配 fail-closed（incompatible-runtime-manifest）", async () => {
  const resourcesRoot = makeTempRoot("win-cua-arch-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(resourcesRoot, "tools", "cua-helper"), { recursive: true });
    await assert.rejects(
      resolveWindowsCuaRuntime({
        platform: "win32",
        resourcesPath: resourcesRoot,
        arch: manifest.arch === "x64" ? "arm64" : "x64",
        electronVersion: manifest.electronVersion,
      }),
      (error) =>
        error instanceof WindowsCuaDevRuntimeResolutionError &&
        error.reason === "incompatible-runtime-manifest",
    );
  } finally {
    rmSync(resourcesRoot, { recursive: true, force: true });
  }
});

test("非 win32 平台直接拒绝", async () => {
  await assert.rejects(
    resolveWindowsCuaRuntime({ platform: "darwin" }),
    (error) =>
      error instanceof WindowsCuaDevRuntimeResolutionError &&
      error.reason === "unsupported-platform",
  );
});

// 修复回归（第 1 轮门禁）：samePhysicalPath 曾把 root 与 realpath(root) 做字符串全等
// 比较，祖先目录是符号链接（macOS 系统 tmpdir 的 /var → /private/var、Windows
// junction/subst）即被误判越界——标准 mkdtemp 布局下的产品解析必挂。规格只要求根
// 目录自身非 symlink/junction（docs/cua/windows-product-runtime.md「源码准入和 staging」段），
// 祖先链接由 artifact realpath 物理包含兜底。以下两条锁定修正后的边界。
test("dev 路径：祖先符号链接不构成越界（根自身为普通目录）", async (t) => {
  const tmp = makeTempRoot("win-cua-dev-ancestor-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(tmp, "real", "cua-helper"), { recursive: true });
    if (!trySymlinkSync(join(tmp, "real"), join(tmp, "link"))) {
      t.skip("host cannot create symlinks");
      return;
    }
    const runtime = await resolveWindowsCuaRuntime({
      platform: "win32",
      env: { ZCODE_CUA_DEV_ROOT: join(tmp, "link", "cua-helper") },
      arch: "x64",
    });
    assert.equal(endsWithManifestPath(runtime.entryPath, manifest.entry), true);
    assert.equal(endsWithManifestPath(runtime.addonPath, manifest.addon), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("产品路径：resourcesPath 祖先为符号链接仍可解析", async (t) => {
  const tmp = makeTempRoot("win-cua-product-ancestor-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(tmp, "real", "tools", "cua-helper"), { recursive: true });
    if (!trySymlinkSync(join(tmp, "real"), join(tmp, "link"))) {
      t.skip("host cannot create symlinks");
      return;
    }
    const runtime = await resolveWindowsCuaRuntime({
      platform: "win32",
      resourcesPath: join(tmp, "link"),
      arch: manifest.arch,
      electronVersion: manifest.electronVersion,
    });
    assert.equal(endsWithManifestPath(runtime.entryPath, manifest.entry), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// 加固语义不降级：根目录自身是 symlink（或 lstat 与 realpath 之间被替换）仍必须拒绝。
test("dev 路径：根目录自身是符号链接仍 fail-closed", async (t) => {
  const tmp = makeTempRoot("win-cua-dev-rootlink-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(tmp, "target"), { recursive: true });
    if (!trySymlinkSync(join(tmp, "target"), join(tmp, "root-link"))) {
      t.skip("host cannot create symlinks");
      return;
    }
    await assert.rejects(
      resolveWindowsCuaRuntime({
        platform: "win32",
        env: { ZCODE_CUA_DEV_ROOT: join(tmp, "root-link") },
        arch: "x64",
      }),
      (error) =>
        error instanceof WindowsCuaDevRuntimeResolutionError &&
        error.reason === "development-root-not-found",
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("产品路径：runtime 根自身是符号链接仍 fail-closed", async (t) => {
  const tmp = makeTempRoot("win-cua-product-rootlink-");
  try {
    cpSync(REPO_RUNTIME_ROOT, join(tmp, "target"), { recursive: true });
    mkdirSync(join(tmp, "resources", "tools"), { recursive: true });
    if (!trySymlinkSync(join(tmp, "target"), join(tmp, "resources", "tools", "cua-helper"))) {
      t.skip("host cannot create symlinks");
      return;
    }
    await assert.rejects(
      resolveWindowsCuaRuntime({
        platform: "win32",
        resourcesPath: join(tmp, "resources"),
        arch: manifest.arch,
        electronVersion: manifest.electronVersion,
      }),
      (error) =>
        error instanceof WindowsCuaDevRuntimeResolutionError &&
        error.reason === "invalid-runtime-manifest",
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
