import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import {
  CUA_HELPER_RUNTIME_PACKAGE_NAME,
  CUA_PACKAGED_MANIFEST_PACKAGE_NAME,
} from "@drora/shared/cua-runtime-artifact-identity";
import { isSymlinkHostLimit } from "./helpers/symlinkHostLimit.mjs";
import {
  finalizePackagedWindowsCuaHelper,
  prepareWindowsCuaHelperAssets,
  readProducerRuntimeContract,
  resolveWindowsCuaHelperSourceRoot,
  verifyPackagedWindowsCuaHelper,
} from "../../desktop/scripts/windows-cua-helper-assets.mjs";
import { resolveWindowsCuaRuntime } from "../src/cua-permission-broker/windowsCuaDevRuntime.ts";

const WORKSPACE = resolve(import.meta.dirname, "../../..");
const RUNTIME = join(WORKSPACE, "packages/zcode-cua-helper/runtime/cua-helper");
const originalManifest = JSON.parse(await readFile(join(RUNTIME, "runtime-manifest.json"), "utf8"));
const targetPlatform = { os: "win32", arch: "x64", key: "win32-x64" };
const arm64Platform = { os: "win32", arch: "arm64", key: "win32-arm64" };
const electronVersion = originalManifest.electronVersion;
const ENTRY = "dist/windows-helper.js";
const PACKAGED_ADDON = "build/Release/ax_native.node";
const ARM64_SOURCE_ADDON = "build/Release/win32-arm64/ax_native.node";
const LEGACY_WINDOWS_CONTRACT = { entry: ENTRY, nativeAddon: PACKAGED_ADDON };
// W17_SHARED_CONTRACT：随仓运行时包的双架构契约形态（schema 向后兼容，nativeAddonsByArch 可选）。
const DUAL_ARCH_WINDOWS_CONTRACT = {
  ...LEGACY_WINDOWS_CONTRACT,
  nativeAddonsByArch: { x64: PACKAGED_ADDON, arm64: ARM64_SOURCE_ADDON },
};
const PE_MACHINE_BY_ARCH = { x64: 0x8664, arm64: 0xaa64 };
const FIXTURE_VERSION = "0.0.0-fixture";
// 非法契约矩阵：与 windowsCuaRuntime.node-test.mjs 的 dev 侧矩阵同名同例——打包侧
// （describeRuntimeContractViolation）与 dev 侧（requireExpectedPackage）必须同口径。
const INVALID_NATIVE_ADDONS_BY_ARCH_CONTRACTS = [
  [
    "未支持的架构键",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { ia32: PACKAGED_ADDON } },
    /unsupported architecture key "ia32"/,
  ],
  [
    "键名拼写错误",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64o: ARM64_SOURCE_ADDON } },
    /unsupported architecture key "arm64o"/,
  ],
  [
    "非字符串值",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: 42 } },
    /nativeAddonsByArch\.arm64 is not a canonical relative artifact path: 42/,
  ],
  [
    "绝对路径",
    {
      ...LEGACY_WINDOWS_CONTRACT,
      nativeAddonsByArch: { arm64: "/build/Release/ax_native.node" },
    },
    /nativeAddonsByArch\.arm64 is not a canonical relative artifact path: "\/build\/Release\/ax_native\.node"/,
  ],
  [
    "Windows 盘符绝对路径",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "C:/build/ax_native.node" } },
    /nativeAddonsByArch\.arm64 is not a canonical relative artifact path: "C:\/build\/ax_native\.node"/,
  ],
  [
    ".. 越界",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "../../ax_native.node" } },
    /nativeAddonsByArch\.arm64 is not a canonical relative artifact path: "\.\.\/\.\.\/ax_native\.node"/,
  ],
  [
    "反斜杠分隔",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: "build\\Release\\ax_native.node" } },
    /nativeAddonsByArch\.arm64 is not a canonical relative artifact path: "build\\\\Release\\\\ax_native\.node"/,
  ],
  [
    "与 entry 相同",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: ENTRY } },
    /nativeAddonsByArch\.arm64 and droraCuaRuntime\.windows\.entry must differ/,
  ],
  [
    "空对象",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: {} },
    /must declare at least one architecture/,
  ],
  [
    "非对象（数组）",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: [ARM64_SOURCE_ADDON] },
    /nativeAddonsByArch is not a JSON object/,
  ],
  [
    "非对象（字符串）",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: ARM64_SOURCE_ADDON },
    /nativeAddonsByArch is not a JSON object/,
  ],
  [
    "键名拼错成 nativeAddonByArch（第三个键不是 nativeAddonsByArch）",
    { ...LEGACY_WINDOWS_CONTRACT, nativeAddonByArch: { arm64: ARM64_SOURCE_ADDON } },
    /must have exactly the keys \{entry, nativeAddon\} or \{entry, nativeAddon, nativeAddonsByArch\}/,
  ],
];

// W17 合成夹具：prepareWindowsCuaHelperAssets 只按字节快照 entry/addon 并读 PE Machine，不执行
// 它们；最小 PE 头（MZ + e_lfanew + PE\0\0 + Machine）即可独立验证双架构契约，不依赖
// win32-arm64 二进制是否已入库。tag 写在头部之后，用来断言 staged 字节来自哪一份产物。
function createPeAddonFixture(machine, tag) {
  const peOffset = 0x80;
  const tagBytes = Buffer.from(tag, "utf8");
  const bytes = Buffer.alloc(peOffset + 6 + tagBytes.length);
  bytes.write("MZ", 0, "ascii");
  bytes.writeUInt32LE(peOffset, 0x3c);
  bytes.write("PE\0\0", peOffset, "binary");
  bytes.writeUInt16LE(machine, peOffset + 4);
  tagBytes.copy(bytes, peOffset + 6);
  return bytes;
}

function createFixturePackageJson(windows) {
  return {
    name: CUA_HELPER_RUNTIME_PACKAGE_NAME,
    version: FIXTURE_VERSION,
    type: "module",
    private: true,
    droraCuaRuntime: { schema: 1, windows },
  };
}

async function makeFixtureRoot(prefix, base = tmpdir()) {
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, prefix));
}

// staging 会从 sourceRoot 向上解析 express/sharp 运行闭包：resolveModuleLookupRoots 以
// pnpm-workspace.yaml 为工作区根标志，@img/sharp-win32-arm64 由 supportedArchitectures 提升到
// 工作区根 node_modules。需要真正 staging 的夹具因此必须落在仓库内；只在契约/PE 校验阶段
// 就被拒绝的夹具放系统临时目录即可。
const REPO_FIXTURE_BASE = join(import.meta.dirname, ".tmp");

// 返回的 sourceRoot 已是物理路径：prepareWindowsCuaHelperAssets 要求 sourceRoot 与其 realpath
// 一致（macOS 系统 tmpdir 的 /var → /private/var、Windows junction 都属祖先链接）。
async function writeFixtureRuntime(root, windows, addons = {}) {
  const runtimeRoot = join(root, "cua-helper");
  await mkdir(join(runtimeRoot, "dist"), { recursive: true });
  await writeFile(join(runtimeRoot, ENTRY), "export {};\n");
  await writeFile(
    join(runtimeRoot, "package.json"),
    `${JSON.stringify(createFixturePackageJson(windows), null, 2)}\n`,
  );
  for (const [relativePath, bytes] of Object.entries(addons)) {
    await mkdir(dirname(join(runtimeRoot, relativePath)), { recursive: true });
    await writeFile(join(runtimeRoot, relativePath), bytes);
  }
  return realpath(runtimeRoot);
}

async function stageFixture(sourceRoot, outputRoot, platform) {
  return prepareWindowsCuaHelperAssets({
    sourceRoot,
    outputRoot,
    targetPlatform: platform,
    electronVersion,
  });
}

test("Windows packaging defaults to the retained Helper rather than the SDK", async () => {
  const sourceRoot = await resolveWindowsCuaHelperSourceRoot({
    servicesPackageRoot: join(WORKSPACE, "packages/services"),
  });
  // 修复原因（2026-12-12，台账 114 第二轮返修，第二次独立复核查出）：解析器返回的是 realpath()（物理路径），这里原先
  // 拿它和 join() 得到的原拼写逐字比较；checkout 经 junction、短目录名或大小写别名访问时，同一个目录会有两种拼写。
  // 两侧都取物理路径，比的是「是不是同一个目录」。
  assert.equal(sourceRoot, await realpath(RUNTIME));
});

test("retained Windows Helper stages into an install tree accepted by the actual Host resolver", async () => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "drora-cua-packaging-"));
  try {
    const staged = await prepareWindowsCuaHelperAssets({
      sourceRoot: RUNTIME,
      outputRoot: join(temporaryRoot, "bundled-tools"),
      targetPlatform,
      electronVersion: originalManifest.electronVersion,
    });
    assert.equal(staged.status, "staged");
    assert.deepEqual(staged.manifest, originalManifest);
    const resourcesDir = join(temporaryRoot, "resources");
    const packagedRoot = join(resourcesDir, "tools/cua-helper");
    await cp(staged.outputDir, packagedRoot, { recursive: true });
    const options = {
      resourcesDir,
      targetPlatform,
      electronVersion: originalManifest.electronVersion,
    };
    assert.equal((await verifyPackagedWindowsCuaHelper(options)).status, "verified");
    const hostOptions = {
      platform: "win32",
      arch: "x64",
      resourcesPath: resourcesDir,
      electronVersion: originalManifest.electronVersion,
    };
    const runtime = await resolveWindowsCuaRuntime(hostOptions);
    assert.equal(runtime.root, packagedRoot);
    assert.equal(runtime.entryPath, join(packagedRoot, originalManifest.entry));
    assert.equal(runtime.addonPath, join(packagedRoot, originalManifest.addon));

    const addonPath = join(packagedRoot, originalManifest.addon);
    const addonBytes = await readFile(addonPath);
    await writeFile(addonPath, Buffer.concat([addonBytes, Buffer.from("signature-fixture")]));
    await assert.rejects(verifyPackagedWindowsCuaHelper(options), /addon SHA-256 hash mismatch/);
    await assert.rejects(resolveWindowsCuaRuntime(hostOptions), {
      reason: "artifact-integrity-mismatch",
    });
    // 签名会改变 PE 字节；必须经正式 afterPack finalizer 刷新哈希后才能再被 Host 接受。
    assert.equal((await finalizePackagedWindowsCuaHelper(options)).status, "verified");
    assert.equal((await resolveWindowsCuaRuntime(hostOptions)).root, packagedRoot);

    await rm(join(packagedRoot, "node_modules/express"), { recursive: true });
    await assert.rejects(
      verifyPackagedWindowsCuaHelper(options),
      /missing runtime dependency: express/,
    );
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("readProducerRuntimeContract splits the per-arch sourceAddon from the fixed packagedAddon", () => {
  const dualArchPackageJson = createFixturePackageJson(DUAL_ARCH_WINDOWS_CONTRACT);
  const contractFor = (packageJson, arch) =>
    readProducerRuntimeContract(packageJson, "<source-root>", arch);
  const expectedBase = {
    packageVersion: FIXTURE_VERSION,
    entry: ENTRY,
    packagedAddon: PACKAGED_ADDON,
  };

  // 安装包内 addon 恒为 build/Release/ax_native.node（与官方 4.0.0 同构），只有源产物随架构切换。
  assert.deepEqual(contractFor(dualArchPackageJson, "x64"), {
    ...expectedBase,
    sourceAddon: PACKAGED_ADDON,
  });
  assert.deepEqual(contractFor(dualArchPackageJson, "arm64"), {
    ...expectedBase,
    sourceAddon: ARM64_SOURCE_ADDON,
  });
  // 向后兼容：未声明 nativeAddonsByArch（或未声明该架构）时源产物回落到 nativeAddon。
  const legacyPackageJson = createFixturePackageJson(LEGACY_WINDOWS_CONTRACT);
  assert.deepEqual(contractFor(legacyPackageJson, "arm64"), {
    ...expectedBase,
    sourceAddon: PACKAGED_ADDON,
  });
  // x64 条目与 nativeAddon 不同：sourceAddon 取条目，packagedAddon 仍是 nativeAddon。
  const customX64Addon = "build/Release/win32-x64/ax_native.node";
  const customX64PackageJson = createFixturePackageJson({
    ...LEGACY_WINDOWS_CONTRACT,
    nativeAddonsByArch: { x64: customX64Addon },
  });
  assert.deepEqual(contractFor(customX64PackageJson, "x64"), {
    ...expectedBase,
    sourceAddon: customX64Addon,
  });
  assert.deepEqual(contractFor(customX64PackageJson, "arm64"), {
    ...expectedBase,
    sourceAddon: PACKAGED_ADDON,
  });
  // targetArch 来自调用方：原型链成员不得被当成架构条目。
  assert.deepEqual(contractFor(dualArchPackageJson, "constructor"), {
    ...expectedBase,
    sourceAddon: PACKAGED_ADDON,
  });
});

test("malformed nativeAddonsByArch contracts are rejected by the producer contract validator", () => {
  const violationPrefix =
    "[windows-cua-helper-assets] invalid droraCuaRuntime Windows artifact path contract in " +
    "@zcode/zcode-cua-helper-runtime@0.0.0-fixture (<source-root>): ";
  for (const [label, windows, violation] of INVALID_NATIVE_ADDONS_BY_ARCH_CONTRACTS) {
    const packageJson = createFixturePackageJson(windows);
    assert.throws(
      () => readProducerRuntimeContract(packageJson, "<source-root>", "arm64"),
      (error) =>
        error instanceof Error &&
        error.message.startsWith(violationPrefix) &&
        violation.test(error.message),
      `${label} 应按契约报错拒绝`,
    );
  }
});

// 口径联动：同一份契约在打包侧校验器（windows-cua-helper-assets.mjs）与 dev 侧校验器
// （windowsCuaDevRuntime.ts 的 requireExpectedPackage）的判定必须一致——两处是同一 producer
// 契约的独立实现，任何一侧单独放宽/收紧都会在这里被拦住。
test("packaging and dev-runtime validators agree on the same contract shapes", async () => {
  const root = await makeFixtureRoot("drora-cua-packaging-parity-");
  try {
    const sourceRoot = await writeFixtureRuntime(root, DUAL_ARCH_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: createPeAddonFixture(PE_MACHINE_BY_ARCH.x64, "x64-addon"),
      [ARM64_SOURCE_ADDON]: createPeAddonFixture(PE_MACHINE_BY_ARCH.arm64, "arm64-addon"),
    });
    const acceptedByPackaging = (windows) => {
      try {
        readProducerRuntimeContract(createFixturePackageJson(windows), sourceRoot, "arm64");
        return true;
      } catch {
        return false;
      }
    };
    const acceptedByDevRuntime = async (windows) => {
      await writeFile(
        join(sourceRoot, "package.json"),
        JSON.stringify(createFixturePackageJson(windows)),
      );
      try {
        await resolveWindowsCuaRuntime({
          platform: "win32",
          env: { ZCODE_CUA_DEV_ROOT: sourceRoot },
          arch: "arm64",
        });
        return true;
      } catch (error) {
        if (error.reason === "invalid-package") return false;
        throw error;
      }
    };
    const contractShapes = [
      LEGACY_WINDOWS_CONTRACT,
      DUAL_ARCH_WINDOWS_CONTRACT,
      { ...LEGACY_WINDOWS_CONTRACT, nativeAddonsByArch: { arm64: ARM64_SOURCE_ADDON } },
      ...INVALID_NATIVE_ADDONS_BY_ARCH_CONTRACTS.map(([, windows]) => windows),
    ];
    for (const windows of contractShapes) {
      const packaging = acceptedByPackaging(windows);
      const devRuntime = await acceptedByDevRuntime(windows);
      assert.equal(devRuntime, packaging, `两处校验器判定不一致：${JSON.stringify(windows)}`);
    }
    // 自检：矩阵里同时存在被接受与被拒绝的形态，保证上面的联动断言不是空转。
    assert.equal(
      contractShapes.some((windows) => acceptedByPackaging(windows)),
      true,
    );
    assert.equal(
      contractShapes.some((windows) => !acceptedByPackaging(windows)),
      true,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an illegal nativeAddonsByArch key fails the packaging before anything is staged", async () => {
  const fixtureRoot = await makeFixtureRoot("drora-cua-packaging-badcontract-");
  const outputRoot = join(fixtureRoot, "bundled-tools");
  try {
    const sourceRoot = await writeFixtureRuntime(fixtureRoot, {
      ...LEGACY_WINDOWS_CONTRACT,
      nativeAddonsByArch: { ia32: PACKAGED_ADDON },
    });
    await assert.rejects(
      stageFixture(sourceRoot, outputRoot, arm64Platform),
      /unsupported architecture key "ia32"/,
    );
    await assert.rejects(
      stageFixture(sourceRoot, outputRoot, targetPlatform),
      /unsupported architecture key "ia32"/,
    );
    assert.equal(existsSync(outputRoot), false);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

// 防混装 ①：源包只有 x64 产物（旧契约），不得打成 arm64 安装包。
test("a single-arch x64 source package cannot be packaged as arm64", async () => {
  const fixtureRoot = await makeFixtureRoot("drora-cua-packaging-x64only-");
  const outputRoot = join(fixtureRoot, "bundled-tools");
  try {
    const sourceRoot = await writeFixtureRuntime(fixtureRoot, LEGACY_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: createPeAddonFixture(PE_MACHINE_BY_ARCH.x64, "x64-addon"),
    });
    await assert.rejects(
      stageFixture(sourceRoot, outputRoot, arm64Platform),
      /PE machine mismatch: expected 0xaa64, got 0x8664/,
    );
    assert.equal(existsSync(join(outputRoot, "win32-arm64")), false);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

// 防混装 ②：契约指针不作为信任依据，PE Machine 才是事实源——条目声明的架构与实际字节不符即拒绝。
test("a nativeAddonsByArch entry whose PE does not match its architecture is rejected", async () => {
  const fixtureRoot = await makeFixtureRoot("drora-cua-packaging-mislabeled-");
  const outputRoot = join(fixtureRoot, "bundled-tools");
  try {
    const x64Bytes = createPeAddonFixture(PE_MACHINE_BY_ARCH.x64, "x64-addon");
    const arm64Bytes = createPeAddonFixture(PE_MACHINE_BY_ARCH.arm64, "arm64-addon");
    // arm64 条目指向的文件实际是 x64。
    const mislabeledArm64Root = await writeFixtureRuntime(fixtureRoot, DUAL_ARCH_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: x64Bytes,
      [ARM64_SOURCE_ADDON]: x64Bytes,
    });
    await assert.rejects(
      stageFixture(mislabeledArm64Root, outputRoot, arm64Platform),
      /PE machine mismatch: expected 0xaa64, got 0x8664/,
    );
    // x64 条目指向的文件实际是 arm64。
    const mislabeledX64Root = await writeFixtureRuntime(fixtureRoot, DUAL_ARCH_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: arm64Bytes,
      [ARM64_SOURCE_ADDON]: arm64Bytes,
    });
    await assert.rejects(
      stageFixture(mislabeledX64Root, outputRoot, targetPlatform),
      /PE machine mismatch: expected 0x8664, got 0xaa64/,
    );
    assert.equal(existsSync(outputRoot), false);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

// W17 正向闭环：双架构源包打成 win32-arm64 安装树，经 verify → Host 解析 → 篡改双向 fail-closed →
// finalize 刷新 → Host 再次接受；安装包内布局与 x64 / 官方 4.0.0 严格同构。
test("a dual-arch source package stages a win32-arm64 install tree through verify, finalize and Host resolve", async () => {
  const fixtureRoot = await makeFixtureRoot("win-cua-pkg-arm64-", REPO_FIXTURE_BASE);
  try {
    const x64Bytes = createPeAddonFixture(PE_MACHINE_BY_ARCH.x64, "x64-addon");
    const arm64Bytes = createPeAddonFixture(PE_MACHINE_BY_ARCH.arm64, "arm64-addon");
    const sourceRoot = await writeFixtureRuntime(fixtureRoot, DUAL_ARCH_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: x64Bytes,
      [ARM64_SOURCE_ADDON]: arm64Bytes,
    });
    const outputRoot = join(fixtureRoot, "bundled-tools");
    const staged = await stageFixture(sourceRoot, outputRoot, arm64Platform);
    assert.equal(staged.status, "staged");
    assert.equal(staged.outputDir, join(outputRoot, "win32-arm64/cua-helper"));
    assert.equal(staged.peMachine, PE_MACHINE_BY_ARCH.arm64);

    // packagedAddon 固定为 build/Release/ax_native.node，装入的是 arm64 源产物（sourceAddon）。
    assert.equal(staged.manifest.arch, "arm64");
    assert.equal(staged.manifest.packageName, CUA_PACKAGED_MANIFEST_PACKAGE_NAME);
    assert.equal(staged.manifest.entry, ENTRY);
    assert.equal(staged.manifest.addon, PACKAGED_ADDON);
    assert.deepEqual(await readFile(join(staged.outputDir, PACKAGED_ADDON)), arm64Bytes);
    // 物理最小化：另一架构的产物不进安装包；staged package.json 只保留单架构契约。
    assert.equal(existsSync(join(staged.outputDir, "build/Release/win32-arm64")), false);
    const stagedPackageJson = JSON.parse(
      await readFile(join(staged.outputDir, "package.json"), "utf8"),
    );
    assert.equal(stagedPackageJson.type, "module");
    assert.deepEqual(stagedPackageJson.droraCuaRuntime, {
      schema: 1,
      windows: { entry: ENTRY, nativeAddon: PACKAGED_ADDON },
    });
    // Sharp 只带目标架构的原生包。
    assert.equal(existsSync(join(staged.outputDir, "node_modules/@img/sharp-win32-arm64")), true);
    assert.equal(existsSync(join(staged.outputDir, "node_modules/@img/sharp-win32-x64")), false);

    const resourcesDir = join(fixtureRoot, "resources");
    const packagedRoot = join(resourcesDir, "tools/cua-helper");
    await cp(staged.outputDir, packagedRoot, { recursive: true });
    const options = { resourcesDir, targetPlatform: arm64Platform, electronVersion };
    const verification = await verifyPackagedWindowsCuaHelper(options);
    assert.equal(verification.status, "verified");
    assert.equal(verification.peMachine, PE_MACHINE_BY_ARCH.arm64);
    assert.equal(verification.addonPath, join(packagedRoot, PACKAGED_ADDON));

    const hostOptions = {
      platform: "win32",
      arch: "arm64",
      resourcesPath: resourcesDir,
      electronVersion,
    };
    const runtime = await resolveWindowsCuaRuntime(hostOptions);
    assert.equal(runtime.root, packagedRoot);
    assert.equal(runtime.entryPath, join(packagedRoot, ENTRY));
    assert.equal(runtime.addonPath, join(packagedRoot, PACKAGED_ADDON));
    // Host 侧防混装：x64 进程不接受 arm64 安装树。
    await assert.rejects(resolveWindowsCuaRuntime({ ...hostOptions, arch: "x64" }), {
      reason: "incompatible-runtime-manifest",
    });

    // 签名会改变 PE 字节：verify 与 Host 双向 fail-closed，经 finalize 刷新哈希后恢复。
    await writeFile(
      join(packagedRoot, PACKAGED_ADDON),
      Buffer.concat([arm64Bytes, Buffer.from("signature-fixture")]),
    );
    await assert.rejects(verifyPackagedWindowsCuaHelper(options), /addon SHA-256 hash mismatch/);
    await assert.rejects(resolveWindowsCuaRuntime(hostOptions), {
      reason: "artifact-integrity-mismatch",
    });
    assert.equal((await finalizePackagedWindowsCuaHelper(options)).status, "verified");
    const finalizedRuntime = await resolveWindowsCuaRuntime(hostOptions);
    assert.equal(finalizedRuntime.addonPath, join(packagedRoot, PACKAGED_ADDON));
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

// 越界路径：契约里的相对路径本身合法，但中间目录是指向源根之外目录的链接。叶子的 lstat 仍是
// 普通文件（readRegularFileSnapshot 放行），只有 realpath 后的 assertPhysicalContainment 能拦住。
test("an addon reached through an intermediate directory symlink outside the source root is rejected", async (t) => {
  const fixtureRoot = await makeFixtureRoot("win-cua-pkg-escape-", REPO_FIXTURE_BASE);
  const outputRoot = join(fixtureRoot, "bundled-tools");
  try {
    // 先建好合规的源包（x64 落在 nativeAddon），再把 arm64 条目的中间目录替换成指向外部的链接。
    const runtimeRoot = join(fixtureRoot, "cua-helper");
    await writeFixtureRuntime(fixtureRoot, DUAL_ARCH_WINDOWS_CONTRACT, {
      [PACKAGED_ADDON]: createPeAddonFixture(PE_MACHINE_BY_ARCH.x64, "x64-addon"),
    });
    const outsideRoot = join(fixtureRoot, "outside");
    await mkdir(outsideRoot, { recursive: true });
    await writeFile(
      join(outsideRoot, "ax_native.node"),
      createPeAddonFixture(PE_MACHINE_BY_ARCH.arm64, "arm64-outside"),
    );
    // 修复原因（2026-12-12，台账 114 返修）：原先任何创建错误都跳过，夹具自身坏了也会跳过；现在只有宿主限制
    // （权限、文件系统不支持）才跳过，其余错误原样抛出。
    try {
      await symlink(outsideRoot, join(runtimeRoot, "build/Release/win32-arm64"), "dir");
    } catch (error) {
      if (!isSymlinkHostLimit(error)) throw error;
      t.skip("host cannot create directory symlinks");
      return;
    }
    await assert.rejects(
      stageFixture(await realpath(runtimeRoot), outputRoot, arm64Platform),
      /addon physical path is not contained by packaged root/,
    );
    assert.equal(existsSync(join(outputRoot, "win32-arm64")), false);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
});

// 真实实体：随仓运行时包按契约声明的每个架构都能完成 staging → verify → Host 解析（x64 与
// win32-arm64 的真实自建产物 + 对应 @img/sharp-win32-<arch>）。契约未声明某架构时该子用例
// 显式 skip（不静默弱化断言）；win32-arm64 入库后自动生效。
test("the retained runtime stages, verifies and resolves for every architecture its contract declares", async (t) => {
  const retainedPackage = JSON.parse(await readFile(join(RUNTIME, "package.json"), "utf8"));
  const retainedWindows = retainedPackage.droraCuaRuntime.windows;
  for (const arch of ["x64", "arm64"]) {
    const declared = retainedWindows.nativeAddonsByArch?.[arch];
    await t.test(
      arch,
      { skip: declared ? false : `retained runtime contract does not declare ${arch}` },
      async () => {
        const temporaryRoot = await mkdtemp(join(tmpdir(), `drora-cua-packaging-${arch}-`));
        try {
          const platform = { os: "win32", arch, key: `win32-${arch}` };
          const staged = await prepareWindowsCuaHelperAssets({
            sourceRoot: RUNTIME,
            outputRoot: join(temporaryRoot, "bundled-tools"),
            targetPlatform: platform,
            electronVersion,
          });
          assert.equal(staged.status, "staged");
          assert.equal(staged.peMachine, PE_MACHINE_BY_ARCH[arch]);
          assert.equal(staged.manifest.addon, PACKAGED_ADDON);
          const resourcesDir = join(temporaryRoot, "resources");
          await cp(staged.outputDir, join(resourcesDir, "tools/cua-helper"), { recursive: true });
          const verified = await verifyPackagedWindowsCuaHelper({
            resourcesDir,
            targetPlatform: platform,
            electronVersion,
          });
          assert.equal(verified.status, "verified");
          const runtime = await resolveWindowsCuaRuntime({
            platform: "win32",
            arch,
            resourcesPath: resourcesDir,
            electronVersion,
          });
          assert.equal(runtime.addonPath, join(resourcesDir, "tools/cua-helper", PACKAGED_ADDON));
        } finally {
          await rm(temporaryRoot, { recursive: true, force: true });
        }
      },
    );
  }
});

test("an explicit SDK without a Windows runtime contract cannot fall back to retained assets", async () => {
  const sdkRoot = join(WORKSPACE, "packages/zcode-cua");
  const sourceRoot = await resolveWindowsCuaHelperSourceRoot({
    runtimePackageDir: sdkRoot,
    devRoot: RUNTIME,
    servicesPackageRoot: join(WORKSPACE, "packages/services"),
  });
  // 同上（台账 114 第二轮返修）：两侧都取物理路径。
  assert.equal(sourceRoot, await realpath(sdkRoot));
  await assert.rejects(
    prepareWindowsCuaHelperAssets({
      sourceRoot,
      outputRoot: join(tmpdir(), "drora-invalid-cua-must-not-stage"),
      targetPlatform,
      electronVersion: originalManifest.electronVersion,
    }),
    /droraCuaRuntime is missing/,
  );
});
