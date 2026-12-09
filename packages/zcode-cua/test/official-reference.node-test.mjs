// S1 回归：官方 4.0.0 参照物登记表与解析器——CUA 对齐工具链里「官方参照」的唯一出处。
// 起因：本机 /Applications/ZCode.app 随官方自动升级漂移（2026-12-07 到 4.2.0）后，多个验收工具对着别的版本
// 照常出结论：parity-host-r3 从不核对载荷钉值，parity-matrix / parity-helper-wire / verify-win-alignment 只把
// 官方件哈希记进报告，移植工具与 Helper JS 对照的缺省路径写死在会漂移的位置上。
// 这里钉住：登记表与各处既有钉值互相印证；解析器的查找顺序与四种结论；漂移、放错文件、指定却不存在都不得
// 被当成 4.0.0；各消费方在拿参照之前先过钉版核对。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import * as helperJs from "../../zcode-cua-helper/tools/parity-helper-js.mjs";
import * as matrix from "../../zcode-cua-helper/native/reverse/parity/parity-matrix.mjs";
import * as verifyWin from "../../zcode-cua-helper/tools/verify-win-alignment.mjs";
import * as wire from "../../zcode-cua-helper/tools/parity-helper-wire.mjs";
import * as host from "../tools/parity-host-r3.mjs";
import {
  OFFICIAL_400,
  REFERENCE_HOME_ENV,
  REFERENCE_NO_BUNDLED_ENV,
  classifyOfficialFile,
  officialReferenceOrThrow,
  readOfficialReference,
  referenceHome,
  referenceLine,
  resolveOfficialReference,
} from "../tools/official-reference.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");
const helperRoot = resolve(pkgRoot, "../zcode-cua-helper");
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const HEX64 = /^[0-9a-f]{64}$/u;
const repoOfficialX64 = join(helperRoot, "native/reverse/baseline/official-4.0.0-win-x64.node");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));

// 确定性环境：持久参照目录指向空目录、不去随包位置找 → 每个参照物都是「不在本机」，
// 结论不随这台机器装了哪版官方而变。
const emptyHome = () => mkdtempSync(join(tmpdir(), "s1-ref-home-"));
const noRef = (home = emptyHome()) => ({ home, env: { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" } });
// 把仓内入库的官方 x64 件放进临时持久参照目录，得到一个「哈希相符」的持久副本。
const homeWithX64 = () => {
  const home = emptyHome();
  const target = join(home, OFFICIAL_400.winAddonX64.persistent);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(repoOfficialX64, target);
  return home;
};
const junk = (name = "junk.bin") => {
  const file = join(mkdtempSync(join(tmpdir(), "s1-ref-junk-")), name);
  writeFileSync(file, "not an official artifact\n");
  return file;
};

test("登记表形态：环境键与持久路径唯一、哈希是 64 位小写十六进制或显式 null", () => {
  const envs = new Set();
  const paths = new Set();
  for (const [key, entry] of Object.entries(OFFICIAL_400)) {
    assert.match(entry.label, /官方 4\.0\.0/u, key);
    assert.match(entry.env, /^CUA_OFFICIAL_400_[A-Z0-9_]+$/u, key);
    assert.ok(!envs.has(entry.env), `环境键重复：${entry.env}`);
    envs.add(entry.env);
    assert.ok(!paths.has(entry.persistent), `持久路径重复：${entry.persistent}`);
    paths.add(entry.persistent);
    assert.ok(entry.sha256 === null || HEX64.test(entry.sha256), `${key} 的 sha256 非法`);
    // 没有整件哈希的登记项必须写明由谁按载荷钉；其余都要么有随包位置、要么只有持久副本（不得再写死会漂移的位置当唯一来源）。
    if (entry.sha256 === null) assert.equal(key, "macAppAsar");
  }
  // 唯一没有整件哈希的是 mac 桌面包：4.0.0 的那份没有持久副本，按 R3 基线的载荷哈希钉。
  assert.equal(OFFICIAL_400.macAppAsar.sha256, null);
  assert.equal(OFFICIAL_400.macAppAsar.bundled, host.DEFAULT_OFFICIAL);
});

test("登记表与各处既有钉值互相印证：三个官方契约、两份 Helper JS 基线、仓内入库的官方 x64 件", () => {
  const contract = (name) => json(join(helperRoot, "native/reverse/baseline", name)).source.sha256;
  assert.equal(OFFICIAL_400.macAddon.sha256, contract("official-4.0.0-mac.contract.json"));
  assert.equal(OFFICIAL_400.winAddonX64.sha256, contract("official-4.0.0-win-x64.contract.json"));
  assert.equal(OFFICIAL_400.winAddonArm64.sha256, contract("official-4.0.0-win-arm64.contract.json"));
  assert.equal(OFFICIAL_400.macHelper.sha256, json(join(helperRoot, "tools/parity-helper-js-baseline.json")).official.sha256);
  assert.equal(
    OFFICIAL_400.windowsHelper.sha256,
    json(join(helperRoot, "tools/parity-helper-js-windows-baseline.json")).official.sha256,
  );
  // R3 基线钉的是 app.asar 的载荷；登记表没有整件哈希，载荷钉由 parity-host-r3 的 officialPayloadPinned 负责。
  assert.equal(json(join(pkgRoot, "tools/parity-host-r3-baseline.json")).official.sha256, "1786210866423edbedabd8a1961411b59dafd0a832d3cd2b7f9f934e0ea86c81");
  assert.equal(sha256(readFileSync(repoOfficialX64)), OFFICIAL_400.winAddonX64.sha256);
});

test("不在本机：absent，路径与哈希为空，问题文案点名找过哪里（不随机器上装了哪版官方而变）", () => {
  const { home, env } = noRef();
  for (const key of Object.keys(OFFICIAL_400)) {
    const r = resolveOfficialReference(key, { env });
    assert.equal(r.status, "absent", key);
    assert.equal(r.path, null);
    assert.equal(r.sha256, null);
    assert.equal(r.expectedSha256, OFFICIAL_400[key].sha256);
    if (OFFICIAL_400[key].persistent) assert.ok(r.problem.includes(join(home, OFFICIAL_400[key].persistent)), key);
  }
});

test("持久参照目录里有哈希相符的那一份：pinned，来源 persistent", () => {
  const home = homeWithX64();
  const r = resolveOfficialReference("winAddonX64", { home });
  assert.equal(r.status, "pinned");
  assert.equal(r.source, "persistent");
  assert.equal(r.path, join(home, OFFICIAL_400.winAddonX64.persistent));
  assert.equal(r.sha256, OFFICIAL_400.winAddonX64.sha256);
  assert.equal(r.problem, null);
});

test("持久副本内容不对：mismatch，列出找到的文件与实际哈希，绝不拿来当 4.0.0 用", () => {
  const home = emptyHome();
  const target = join(home, OFFICIAL_400.winAddonX64.persistent);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, "tampered");
  const r = resolveOfficialReference("winAddonX64", { home });
  assert.equal(r.status, "mismatch");
  assert.equal(r.path, null);
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].path, target);
  assert.equal(r.candidates[0].sha256, sha256("tampered"));
  assert.match(r.problem, /登记 sha256 0789882762a7…/u);
  assert.match(r.problem, /随包位置会随官方自动升级而漂移/u);
  assert.throws(() => officialReferenceOrThrow("winAddonX64", { home }), /官方参照不可用——[\s\S]*0789882762a7/u);
});

test("显式指定优先于环境键；指定了却不存在是配置错误——直接抛错，不回落到已经钉版的持久副本", () => {
  const home = homeWithX64();
  const env = { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" };
  const explicit = junk("explicit.node");
  const viaExplicit = resolveOfficialReference("winAddonX64", { env, explicit });
  assert.equal(viaExplicit.source, "explicit");
  assert.equal(viaExplicit.status, "mismatch");
  // 显式路径盖过环境键：环境键指向钉版件也不行。
  env[OFFICIAL_400.winAddonX64.env] = join(home, OFFICIAL_400.winAddonX64.persistent);
  const stillExplicit = resolveOfficialReference("winAddonX64", { env, explicit });
  assert.equal(stillExplicit.path, explicit);
  assert.equal(stillExplicit.status, "mismatch");
  assert.throws(
    () => resolveOfficialReference("winAddonX64", { env, explicit: "/nonexistent/official.node" }),
    /显式指定的参照不存在：\/nonexistent\/official\.node[\s\S]*不回落/u,
  );
  delete env[OFFICIAL_400.winAddonX64.env];
  assert.equal(resolveOfficialReference("winAddonX64", { env }).status, "pinned");
});

test("环境键指定：来源 env；指向不存在的路径是配置错误，文案点名该改哪个键", () => {
  const home = homeWithX64();
  const env = { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1", CUA_OFFICIAL_400_WIN_X64_ADDON: join(home, OFFICIAL_400.winAddonX64.persistent) };
  assert.equal(resolveOfficialReference("winAddonX64", { env }).source, "env");
  env.CUA_OFFICIAL_400_WIN_X64_ADDON = "/nonexistent/arm64.node";
  assert.throws(
    () => resolveOfficialReference("winAddonX64", { env }),
    /修正 CUA_OFFICIAL_400_WIN_X64_ADDON/u,
  );
  env.CUA_OFFICIAL_400_WIN_ARM64_ADDON = "/nonexistent/arm64.node";
  assert.throws(
    () => resolveOfficialReference("winAddonArm64", { env }),
    /修正 CUA_OFFICIAL_400_WIN_ARM64_ADDON/u,
  );
});

test("没有整件哈希的登记项：文件在就是 unverified（不读内容、不下结论），不在就是 absent", () => {
  const home = emptyHome();
  assert.equal(resolveOfficialReference("macAppAsar", { env: { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" } }).status, "absent");
  const file = junk("app.asar");
  const r = classifyOfficialFile("macAppAsar", file);
  assert.equal(r.status, "unverified");
  assert.equal(r.sha256, null);
  assert.match(r.problem, /必须按载荷钉/u);
  // 使用方不得拿它当钉版件。
  assert.throws(() => officialReferenceOrThrow("macAppAsar", { explicit: file }), /必须按载荷钉/u);
});

test("classifyOfficialFile：给定路径上的文件是不是登记的那一份；路径不存在直接抛错", () => {
  const r = classifyOfficialFile("winAddonX64", repoOfficialX64);
  assert.equal(r.status, "pinned");
  assert.equal(r.source, "explicit");
  const other = junk();
  assert.equal(classifyOfficialFile("winAddonX64", other).status, "mismatch");
  // 仓库入库的官方 x64 件不是 arm64 件：架构对不上也是 mismatch。
  assert.equal(classifyOfficialFile("winAddonArm64", repoOfficialX64).status, "mismatch");
  assert.throws(() => classifyOfficialFile("winAddonX64", "/nonexistent/official.node"), /参照文件不存在/u);
  assert.throws(() => classifyOfficialFile("no-such-key", repoOfficialX64), /未登记的官方参照物/u);
  // 路径参数不是字符串（例如误传了 Buffer）：直接报参数错误，不把二进制内容拼进错误信息。
  assert.throws(() => classifyOfficialFile("winAddonX64", readFileSync(repoOfficialX64)), /参照路径必须是非空字符串/u);
});

test("referenceHome：缺省 ~/zcode-ref，可用环境键覆盖，相对路径拒绝", () => {
  assert.equal(referenceHome({}), join(homedir(), "zcode-ref"));
  assert.equal(referenceHome({ [REFERENCE_HOME_ENV]: "/tmp/ref-home" }), "/tmp/ref-home");
  assert.throws(() => referenceHome({ [REFERENCE_HOME_ENV]: "relative/ref" }), /必须是绝对路径/u);
});

test("readOfficialReference / referenceLine：钉版件连内容一起读，absent 给 null，其余抛错", () => {
  const home = homeWithX64();
  const loaded = readOfficialReference("winAddonX64", { home });
  assert.equal(loaded.path, join(home, OFFICIAL_400.winAddonX64.persistent));
  assert.equal(sha256(loaded.buf), OFFICIAL_400.winAddonX64.sha256);
  assert.equal(readOfficialReference("winAddonArm64", { home }), null);
  assert.match(referenceLine(loaded), /^官方 4\.0\.0 Windows x64 ax_native\.node：钉版 ✓，持久参照目录，sha256 0789882762a7…$/u);
  assert.match(referenceLine(resolveOfficialReference("winAddonArm64", { home })), /不在本机，sha256 —$/u);
  assert.match(referenceLine(classifyOfficialFile("macAppAsar", junk())), /未核对/u);
});

test("不去随包位置找的开关：即使机器上装了官方应用，也只认持久参照目录", () => {
  // 不读机器状态：开关置 1 时空持久目录必然 absent（随包位置存在与否都不参与）。
  const { env } = noRef();
  assert.equal(resolveOfficialReference("macHelper", { env }).status, "absent");
  assert.equal(resolveOfficialReference("windowsHelper", { env }).status, "absent");
});

test("真实漂移探测（本机装了官方应用才执行）：随包位置必须是钉版件或被判 mismatch，绝不 absent 也绝不放行", (t) => {
  // 2026-12-07 本机 /Applications/ZCode.app 自动升级到 4.2.0：随包的 mac addon / Helper / server.js 哈希都变了。
  // 这条用例只在没有持久副本时去看随包位置（持久副本优先），所以用空持久目录。
  const env = { [REFERENCE_HOME_ENV]: emptyHome() };
  const bundledKeys = Object.keys(OFFICIAL_400).filter((key) => OFFICIAL_400[key].bundled);
  const present = bundledKeys.filter((key) => {
    try {
      classifyOfficialFile(key, OFFICIAL_400[key].bundled);
      return true;
    } catch {
      return false;
    }
  });
  if (present.length === 0) {
    console.log("SKIPPED official-reference-drift-probe: 本机没有随包位置的官方件（coverageGaps=1）");
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") assert.fail("STRICT_COVERAGE_GAP: 随包位置的官方件不在本机，漂移探测未执行");
    return t.skip("随包位置的官方件不在本机：漂移探测未执行");
  }
  for (const key of present) {
    const r = resolveOfficialReference(key, { env });
    assert.notEqual(r.status, "absent", key);
    assert.ok(["pinned", "mismatch", "unverified"].includes(r.status), `${key}: ${r.status}`);
    if (r.status === "mismatch") {
      assert.equal(r.candidates.at(-1).source, "bundled", key);
      assert.match(r.problem, /随包位置会随官方自动升级而漂移/u);
    }
  }
});

// ───────── 消费方：拿参照之前先过钉版核对 ─────────

test("parity-host-r3：官方载荷必须与基线钉的是同一份（修复前只打印、不核对）", () => {
  const baseline = json(join(pkgRoot, "tools/parity-host-r3-baseline.json"));
  assert.equal(host.officialPayloadPinned(baseline.official.sha256, baseline), true);
  assert.equal(host.officialPayloadPinned("0".repeat(64), baseline), false);
  assert.equal(host.officialPayloadPinned(baseline.official.sha256, { declarations: {} }), false);
  assert.equal(host.officialPayloadPinned(baseline.official.sha256, null), false);
  assert.equal(host.officialPayloadPinned(undefined, baseline), false);
  // 基线登记的来源必须写明是 4.0.0：它是载荷钉值的出处说明。
  assert.match(baseline.official.source, /4\.0\.0/u);
});

test("verify-win-alignment：官方 addon / helper 不是登记的 4.0.0 件时给出问题清单，钉版或缺席给空串", () => {
  assert.equal(verifyWin.officialReferenceProblems("x64", { orig: repoOfficialX64 }), "");
  assert.equal(verifyWin.officialReferenceProblems("x64", {}), "");
  assert.equal(verifyWin.officialReferenceProblems("arm64", {}), "");
  // 原样拷贝仍是登记的那一份；改动一个字节之后就不是了。
  const copy = junk("official-x64.node");
  copyFileSync(repoOfficialX64, copy);
  assert.equal(verifyWin.officialReferenceProblems("x64", { orig: copy }), "");
  const tampered = readFileSync(copy);
  tampered[tampered.length - 1] ^= 0xff;
  writeFileSync(copy, tampered);
  const problem = verifyWin.officialReferenceProblems("x64", { orig: copy });
  assert.match(problem, /官方 4\.0\.0 Windows x64 ax_native\.node[\s\S]*不是登记的官方 4\.0\.0 那一份/u);
  assert.ok(problem.includes(copy));
  // x64 件冒充 arm64 参照：架构对不上。
  assert.match(verifyWin.officialReferenceProblems("arm64", { orig: repoOfficialX64 }), /Windows arm64 ax_native\.node/u);
  const helper = junk("windows-helper.js");
  assert.match(verifyWin.officialReferenceProblems("x64", { orig: repoOfficialX64, origHelper: helper }), /windows-helper\.js[\s\S]*不是登记的官方 4\.0\.0 那一份/u);
  assert.equal(verifyWin.officialReferenceProblems("x64", { orig: repoOfficialX64, origHelper: null }), "");
});

test("parity-helper-wire / parity-matrix：官方件不是登记的 4.0.0 那一份时直接抛错", () => {
  assert.throws(() => wire.assertPinnedOfficial(junk("ZCode Computer Use")), /官方参照不可用——官方 4\.0\.0 macOS Helper[\s\S]*不是登记的官方 4\.0\.0 那一份/u);
  assert.throws(() => wire.assertPinnedOfficial("/nonexistent/helper"), /参照文件不存在/u);
  assert.throws(() => matrix.requirePinnedOfficial(junk("ax_native.node")), /官方参照不可用——官方 4\.0\.0 macOS ax_native\.node[\s\S]*不是登记的官方 4\.0\.0 那一份/u);
  // 本机有钉版的官方件时，同一函数必须放行（只读哈希，不启动任何 Helper）。
  for (const [fn, key] of [[wire.assertPinnedOfficial, "macHelper"], [matrix.requirePinnedOfficial, "macAddon"]]) {
    const r = resolveOfficialReference(key);
    if (r.status !== "pinned") continue;
    assert.equal(fn(r.path).status, "pinned");
  }
});

test("移植工具与两个验收器都从登记表取参照（源码面：不再出现写死的会漂移缺省路径）", () => {
  const read = (rel) => readFileSync(join(helperRoot, rel), "utf8");
  const port = read("tools/port-official-helper-module.mjs");
  assert.match(port, /pinnedOfficialHelper\(false\)/u);
  assert.doesNotMatch(port, /DEFAULT_OFFICIAL_HELPER/u);
  // parity-helper-js 不再导出写死路径的常量；移植工具取不到它。
  assert.equal(helperJs.DEFAULT_OFFICIAL_HELPER, undefined);
  assert.equal(helperJs.DEFAULT_OFFICIAL_WINDOWS_HELPER, undefined);
  const verifyMac = read("tools/verify-mac-alignment.mjs");
  assert.match(verifyMac, /resolveOfficialReference\(key, \{ explicit \}\)/u);
  assert.match(verifyMac, /section\("official-reference-pin", "FAIL"/u);
  // 除登记表自身外，helper 与 zcode-cua 两个包的工具不得再各自回落到 /Applications/ZCode.app（注释与出处说明除外）。
  for (const rel of [
    "tools/parity-helper-js.mjs",
    "tools/parity-helper-wire.mjs",
    "native/reverse/parity/parity-matrix.mjs",
    "tools/verify-mac-alignment.mjs",
    "tools/verify-win-alignment.mjs",
  ]) {
    const code = read(rel)
      .split("\n")
      .filter((line) => !/^\s*\/\//u.test(line))
      .join("\n");
    assert.doesNotMatch(code, /["'`]\/Applications\/ZCode\.app/u, rel);
  }
  const r3 = readFileSync(join(pkgRoot, "tools/parity-host-r3.mjs"), "utf8");
  assert.doesNotMatch(
    r3.split("\n").filter((line) => !/^\s*\/\//u.test(line)).join("\n"),
    /["'`]\/Applications\/ZCode\.app/u,
  );
});

test("parity-helper-js：版本元数据按布局取（包内在上两级 / 持久目录并排），文件名由登记表给", () => {
  // 持久目录里是裸二进制（没有 .app 外壳）：过去固定到上两级找 Info.plist，取不到就把版本号折叠成 0.0.0，
  // 入口模块的指纹随之变化——钉住了正确的官方件却出假红（S1 返修实测）。
  assert.equal(OFFICIAL_400.macHelper.meta, "Info.plist");
  assert.equal(OFFICIAL_400.windowsHelper.meta, "runtime-manifest.json");
  const root = mkdtempSync(join(tmpdir(), "s1-ref-layout-"));
  const bundleExe = join(root, "App.app/Contents/MacOS/ZCode Computer Use");
  mkdirSync(dirname(bundleExe), { recursive: true });
  writeFileSync(join(root, "App.app/Contents/Info.plist"), "bundle-plist");
  assert.equal(helperJs.officialMetaFile(bundleExe, "Info.plist"), join(root, "App.app/Contents/Info.plist"));
  const bare = join(root, "official-4.0.0-mac/helper");
  mkdirSync(dirname(bare), { recursive: true });
  writeFileSync(join(root, "official-4.0.0-mac/Info.plist"), "bare-plist");
  assert.equal(helperJs.officialMetaFile(bare, "Info.plist"), join(root, "official-4.0.0-mac/Info.plist"));
});

test("parity-host-r3 CLI：官方载荷与基线不是同一份时，先于一切比对判失败并写明原因", async (t) => {
  // 造一个格式合法、但 out/host/index.js 不是官方 4.0.0 那一份的 app.asar。
  const req = createRequire(join(pkgRoot, "../desktop/package.json"));
  let asar;
  try {
    asar = req("@electron/asar");
  } catch {
    console.log("SKIPPED parity-host-r3-payload-pin: @electron/asar 不可用（coverageGaps=1）");
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") assert.fail("STRICT_COVERAGE_GAP: @electron/asar 不可用，载荷钉未验证");
    return t.skip("@electron/asar 不可用：载荷钉未验证");
  }
  const root = mkdtempSync(join(tmpdir(), "s1-r3-asar-"));
  const src = join(root, "src");
  mkdirSync(join(src, "out/host"), { recursive: true });
  writeFileSync(join(src, "out/host/index.js"), "console.log('not the official host bundle');\n");
  const file = join(root, "official.asar");
  await asar.createPackage(src, file);
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [join(pkgRoot, "tools/parity-host-r3.mjs"), "--official", file], {
    cwd: pkgRoot,
    encoding: "utf8",
    env: childEnv,
    timeout: 60_000,
  });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /官方载荷与基线不是同一份（基线 178621086642… ≠ 现载荷 [0-9a-f]{12}…）[\s\S]*本次 R3 结论不成立/u);
  // 没有做任何比对：不得出现 EQUAL / DIFF 行，也不得出现「通过」。
  assert.doesNotMatch(r.stdout, /^\s+(EQUAL|DIFF)\s/mu);
  assert.doesNotMatch(r.stdout, /通过 ✓/u);
});

test("Helper JS 静态对照 CLI：不在本机记 [SKIP]（严格模式非零）；找到了但不是登记的那一份 → 失败而不是跳过", () => {
  const script = join(helperRoot, "tools/parity-helper-js.mjs");
  const run = (args, env) => {
    const childEnv = { ...process.env, ...env };
    delete childEnv.NODE_TEST_CONTEXT;
    delete childEnv.CUA_REQUIRE_FULL_COVERAGE;
    return spawnSync(process.execPath, [script, ...args], { cwd: helperRoot, encoding: "utf8", env: childEnv, timeout: 60_000 });
  };
  const absentHome = emptyHome();
  const absentEnv = { [REFERENCE_HOME_ENV]: absentHome, [REFERENCE_NO_BUNDLED_ENV]: "1" };
  for (const mode of [[], ["--windows"]]) {
    const skipped = run(mode, absentEnv);
    assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
    assert.match(skipped.stdout, /^\[SKIP\] Helper JS 静态对照：/mu);
    const strict = run([...mode, "--require-full-coverage"], absentEnv);
    assert.equal(strict.status, 1, strict.stdout + strict.stderr);
  }
  // 漂移：持久目录里放一份内容不对的 Helper。必须判失败、输出里不得出现 [SKIP]。
  const driftedHome = emptyHome();
  for (const entry of [OFFICIAL_400.macHelper, OFFICIAL_400.windowsHelper]) {
    const target = join(driftedHome, entry.persistent);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "drifted official artifact");
  }
  for (const mode of [[], ["--windows"]]) {
    const drifted = run(mode, { [REFERENCE_HOME_ENV]: driftedHome, [REFERENCE_NO_BUNDLED_ENV]: "1" });
    assert.equal(drifted.status, 1, drifted.stdout + drifted.stderr);
    assert.doesNotMatch(drifted.stdout + drifted.stderr, /\[SKIP\]/u);
    assert.match(drifted.stdout, /Helper JS 静态对照未通过：1 项[\s\S]*官方参照不可用——/u);
    // --update-baseline 也不得对着别的版本重钉基线。
    const rebased = run([...mode, "--update-baseline"], { [REFERENCE_HOME_ENV]: driftedHome, [REFERENCE_NO_BUNDLED_ENV]: "1" });
    assert.equal(rebased.status, 1, rebased.stdout + rebased.stderr);
  }
  // 显式 --official 却不存在：配置错误。
  const missing = run(["--official", "/nonexistent/official-helper"], absentEnv);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /显式指定的参照不存在：\/nonexistent\/official-helper/u);
});
