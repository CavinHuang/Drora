// S1 回归：官方参照物登记表与解析器——全仓「官方参照」的唯一出处（对齐基线见 OFFICIAL_BASELINE）。
// 起因：本机 /Applications/ZCode.app 随官方自动升级漂移（2026-12-07 到 4.2.0）后，多个验收工具对着别的版本
// 照常出结论：parity-host-r3 从不核对载荷钉值，parity-matrix / parity-helper-wire / verify-win-alignment 只把
// 官方件哈希记进报告，移植工具与 Helper JS 对照的缺省路径写死在会漂移的位置上。
// 这里钉住：登记表与各处既有钉值互相印证；解析器的查找顺序与四种结论；漂移、放错文件、指定却不存在都不得
// 被当成登记的那一版；各消费方在拿参照之前先过钉版核对。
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
  OFFICIAL_BASELINE,
  OFFICIAL_REFERENCE,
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
const repoOfficialX64 = join(helperRoot, "native/reverse/baseline/official-4.2.0-win-x64.node");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));

// 确定性环境：持久参照目录指向空目录、不去随包位置找 → 每个参照物都是「不在本机」，
// 结论不随这台机器装了哪版官方而变。
const emptyHome = () => mkdtempSync(join(tmpdir(), "s1-ref-home-"));
const noRef = (home = emptyHome()) => ({ home, env: { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" } });
// 把仓内入库的官方 x64 件放进临时持久参照目录，得到一个「哈希相符」的持久副本。
const homeWithX64 = () => {
  const home = emptyHome();
  const target = join(home, OFFICIAL_REFERENCE.winAddonX64.persistent);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(repoOfficialX64, target);
  return home;
};
const junk = (name = "junk.bin") => {
  const file = join(mkdtempSync(join(tmpdir(), "s1-ref-junk-")), name);
  writeFileSync(file, "not an official artifact\n");
  return file;
};

test("登记表形态：八项都登记整件哈希，环境键与持久路径唯一，版本只写在标签与持久路径里", () => {
  assert.equal(OFFICIAL_BASELINE, "4.2.0");
  assert.ok(Object.isFrozen(OFFICIAL_REFERENCE));
  assert.equal(Object.keys(OFFICIAL_REFERENCE).length, 8);
  const envs = new Set();
  const paths = new Set();
  for (const [key, entry] of Object.entries(OFFICIAL_REFERENCE)) {
    assert.ok(entry.label.startsWith(`官方 ${OFFICIAL_BASELINE} `), `${key}: ${entry.label}`);
    // 环境键不带版本号：换基线不动接口，只动登记值。
    assert.match(entry.env, /^CUA_OFFICIAL_[A-Z0-9_]+$/u, key);
    assert.doesNotMatch(entry.env, /4[._]?[02][._]?0/u, `${key}: 环境键带了版本号`);
    assert.ok(!envs.has(entry.env), `环境键重复：${entry.env}`);
    envs.add(entry.env);
    assert.ok(!paths.has(entry.persistent), `持久路径重复：${entry.persistent}`);
    paths.add(entry.persistent);
    // 持久路径落在带版本号的目录里：旧版本的副本不会被新基线误用。
    assert.ok(entry.persistent.startsWith(`official-${OFFICIAL_BASELINE}-`), `${key}: ${entry.persistent}`);
    // 规则 3：每一项都必须登记整件哈希——拿不到整件的官方件不入表。
    assert.match(entry.sha256, HEX64, `${key} 没有登记整件哈希`);
    // 有随包位置的才可能随官方自动升级漂移；没有的只剩持久副本一个来源。
    if (!entry.bundled) assert.ok(entry.persistent, `${key} 既没有随包位置也没有持久路径`);
  }
  assert.equal(OFFICIAL_REFERENCE.macAppAsar.bundled, host.DEFAULT_OFFICIAL);
});

test("登记表与各处既有钉值互相印证：三个官方契约、两份 Helper JS 基线、仓内入库的官方 x64 件", () => {
  const contract = (name) => json(join(helperRoot, "native/reverse/baseline", name)).source.sha256;
  assert.equal(OFFICIAL_REFERENCE.macAddon.sha256, contract("official-4.2.0-mac.contract.json"));
  assert.equal(OFFICIAL_REFERENCE.winAddonX64.sha256, contract("official-4.2.0-win-x64.contract.json"));
  assert.equal(OFFICIAL_REFERENCE.winAddonArm64.sha256, contract("official-4.2.0-win-arm64.contract.json"));
  assert.equal(OFFICIAL_REFERENCE.macHelper.sha256, json(join(helperRoot, "tools/parity-helper-js-baseline.json")).official.sha256);
  assert.equal(
    OFFICIAL_REFERENCE.windowsHelper.sha256,
    json(join(helperRoot, "tools/parity-helper-js-windows-baseline.json")).official.sha256,
  );
  // 整件与载荷两道钉：登记表钉 app.asar 整件，R3 基线钉其中的 out/host/index.js（parity-host-r3 的 officialPayloadPinned）。
  const r3Baseline = json(join(pkgRoot, "tools/parity-host-r3-baseline.json"));
  assert.equal(r3Baseline.official.sha256, "c3aa100a7eb30902d5065eeaaf482a07cd7b3aadca82a1a3c143c29f874f33d0");
  assert.ok(r3Baseline.official.source.includes(OFFICIAL_REFERENCE.macAppAsar.sha256), "R3 基线的出处要写出登记的 app.asar 整件哈希");
  assert.equal(sha256(readFileSync(repoOfficialX64)), OFFICIAL_REFERENCE.winAddonX64.sha256);
  // 这三项在仓内没有第二份对照（契约、Helper JS 基线都不含它们）：登记值抄错只能靠这里的字面量发现，
  // CI 上没有官方件也拦得住。全仓只在这一处写这三项的字面量，别处一律引用登记表。
  assert.equal(OFFICIAL_REFERENCE.macAppAsar.sha256, "0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b");
  assert.equal(OFFICIAL_REFERENCE.macServerJs.sha256, "014d4e66b23230ebcaafbfc5ec4f25d1d0488b55a4e2a43997b7cb114ef078a0");
  assert.equal(OFFICIAL_REFERENCE.macCliBundle.sha256, "cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b");
  // app.asar 里按条目钉的三个切片（请求安全版的还原校验用）：路径以 / 开头、指向 out/ 下的 js，哈希是 64 位十六进制。
  // 它们在仓里同样没有第二份对照，字面量钉值写在这里；有官方件时各消费方还会拿条目的真实字节再核一次。
  const asarEntries = OFFICIAL_REFERENCE.macAppAsar.entries;
  assert.ok(Object.isFrozen(asarEntries));
  assert.deepEqual(Object.keys(asarEntries), ["styles", "intl", "main"]);
  for (const [name, entry] of Object.entries(asarEntries)) {
    assert.match(entry.path, /^\/out\/[^\s]+\.js$/u, name);
    assert.match(entry.sha256, HEX64, name);
  }
  assert.equal(asarEntries.styles.sha256, "10dceaee94365ece5bac5a5d9b08773737a72e7c77949aa2da658688fd96ea1d");
  assert.equal(asarEntries.intl.sha256, "0059be180cf0498104598bc1e63b06a88920b97653300969ddc1efcb2aa56ebf");
  assert.equal(asarEntries.main.sha256, "7cf487f12de04a5e70bccc03e66f2015d81227fcf161ec14f52a16dc78927151");
});

test("不在本机：absent，路径与哈希为空，问题文案点名找过哪里（不随机器上装了哪版官方而变）", () => {
  const { home, env } = noRef();
  for (const key of Object.keys(OFFICIAL_REFERENCE)) {
    const r = resolveOfficialReference(key, { env });
    assert.equal(r.status, "absent", key);
    assert.equal(r.path, null);
    assert.equal(r.sha256, null);
    assert.equal(r.expectedSha256, OFFICIAL_REFERENCE[key].sha256);
    if (OFFICIAL_REFERENCE[key].persistent) assert.ok(r.problem.includes(join(home, OFFICIAL_REFERENCE[key].persistent)), key);
  }
});

test("持久参照目录里有哈希相符的那一份：pinned，来源 persistent", () => {
  const home = homeWithX64();
  const r = resolveOfficialReference("winAddonX64", { home });
  assert.equal(r.status, "pinned");
  assert.equal(r.source, "persistent");
  assert.equal(r.path, join(home, OFFICIAL_REFERENCE.winAddonX64.persistent));
  assert.equal(r.sha256, OFFICIAL_REFERENCE.winAddonX64.sha256);
  assert.equal(r.problem, null);
});

test("持久副本内容不对：mismatch，列出找到的文件与实际哈希，绝不拿来当登记的那一版用", () => {
  const home = emptyHome();
  const target = join(home, OFFICIAL_REFERENCE.winAddonX64.persistent);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, "tampered");
  const r = resolveOfficialReference("winAddonX64", { home });
  assert.equal(r.status, "mismatch");
  assert.equal(r.path, null);
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].path, target);
  assert.equal(r.candidates[0].sha256, sha256("tampered"));
  assert.match(r.problem, /登记 sha256 e29b9901f2a3…/u);
  assert.match(r.problem, /随包位置会随官方自动升级而漂移/u);
  assert.throws(() => officialReferenceOrThrow("winAddonX64", { home }), /官方参照不可用——[\s\S]*e29b9901f2a3/u);
});

test("显式指定优先于环境键；指定了却不存在是配置错误——直接抛错，不回落到已经钉版的持久副本", () => {
  const home = homeWithX64();
  const env = { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" };
  const explicit = junk("explicit.node");
  const viaExplicit = resolveOfficialReference("winAddonX64", { env, explicit });
  assert.equal(viaExplicit.source, "explicit");
  assert.equal(viaExplicit.status, "mismatch");
  // 显式路径盖过环境键：环境键指向钉版件也不行。
  env[OFFICIAL_REFERENCE.winAddonX64.env] = join(home, OFFICIAL_REFERENCE.winAddonX64.persistent);
  const stillExplicit = resolveOfficialReference("winAddonX64", { env, explicit });
  assert.equal(stillExplicit.path, explicit);
  assert.equal(stillExplicit.status, "mismatch");
  assert.throws(
    () => resolveOfficialReference("winAddonX64", { env, explicit: "/nonexistent/official.node" }),
    /显式指定的参照不存在：\/nonexistent\/official\.node[\s\S]*不回落/u,
  );
  delete env[OFFICIAL_REFERENCE.winAddonX64.env];
  assert.equal(resolveOfficialReference("winAddonX64", { env }).status, "pinned");
  // 显式参数给了空串、空白、null 或别的非字符串：同样是配置错误，不能当成「没指定」而回落到持久副本。
  // 第一轮返修只覆盖了空串、空白与 Buffer，null 仍会回落——返修复核指出后把 null、false、0 一并钉住。
  for (const bad of ["", "  ", null, false, 0, Buffer.from("x")]) {
    assert.throws(
      () => resolveOfficialReference("winAddonX64", { env, explicit: bad }),
      /显式指定的参照必须是非空字符串路径[\s\S]*不回落/u,
      `explicit=${String(bad)}`,
    );
  }
  // 没传（undefined）才是「没指定」：照常按环境键 → 持久参照目录 → 随包位置的顺序找。
  assert.equal(resolveOfficialReference("winAddonX64", { env, explicit: undefined }).source, "persistent");
  // 环境键设成空串按「没设」处理（与 shell 里 unset 的常见约定一致）：照常从持久参照目录取钉版的那一份。
  env[OFFICIAL_REFERENCE.winAddonX64.env] = "";
  assert.equal(resolveOfficialReference("winAddonX64", { env }).source, "persistent");
  delete env[OFFICIAL_REFERENCE.winAddonX64.env];
});

test("环境键指定：来源 env；指向不存在的路径是配置错误，文案点名该改哪个键", () => {
  const home = homeWithX64();
  const env = { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1", CUA_OFFICIAL_WIN_X64_ADDON: join(home, OFFICIAL_REFERENCE.winAddonX64.persistent) };
  assert.equal(resolveOfficialReference("winAddonX64", { env }).source, "env");
  env.CUA_OFFICIAL_WIN_X64_ADDON = "/nonexistent/arm64.node";
  assert.throws(
    () => resolveOfficialReference("winAddonX64", { env }),
    /修正 CUA_OFFICIAL_WIN_X64_ADDON/u,
  );
  env.CUA_OFFICIAL_WIN_ARM64_ADDON = "/nonexistent/arm64.node";
  assert.throws(
    () => resolveOfficialReference("winAddonArm64", { env }),
    /修正 CUA_OFFICIAL_WIN_ARM64_ADDON/u,
  );
});

test("桌面包也按整件钉：路径上放着别的 asar 就是 mismatch，不存在「文件在就用」的中间态", () => {
  const home = emptyHome();
  const env = { [REFERENCE_HOME_ENV]: home, [REFERENCE_NO_BUNDLED_ENV]: "1" };
  assert.equal(resolveOfficialReference("macAppAsar", { env }).status, "absent");
  const file = junk("app.asar");
  const r = classifyOfficialFile("macAppAsar", file);
  assert.equal(r.status, "mismatch");
  assert.equal(r.sha256, sha256("not an official artifact\n"));
  assert.match(r.problem, /官方 4\.2\.0 桌面包 app\.asar[\s\S]*不是登记的官方 4\.2\.0 那一份/u);
  // 使用方不得拿它当钉版件。
  assert.throws(() => officialReferenceOrThrow("macAppAsar", { explicit: file }), /不是登记的官方 4\.2\.0 那一份/u);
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
  assert.equal(loaded.path, join(home, OFFICIAL_REFERENCE.winAddonX64.persistent));
  assert.equal(sha256(loaded.buf), OFFICIAL_REFERENCE.winAddonX64.sha256);
  assert.equal(readOfficialReference("winAddonArm64", { home }), null);
  assert.match(referenceLine(loaded), /^官方 4\.2\.0 Windows x64 ax_native\.node：钉版 ✓，持久参照目录，sha256 e29b9901f2a3…$/u);
  assert.match(referenceLine(resolveOfficialReference("winAddonArm64", { home })), /不在本机，sha256 —$/u);
  assert.match(referenceLine(classifyOfficialFile("macAppAsar", junk())), /^官方 4\.2\.0 桌面包 app\.asar：未钉版：不是登记的官方 4\.2\.0 那一份，显式指定，sha256 [0-9a-f]{12}…$/u);
});

test("不去随包位置找的开关：即使机器上装了官方应用，也只认持久参照目录", () => {
  // 不读机器状态：开关置 1 时空持久目录必然 absent（随包位置存在与否都不参与）。
  const { env } = noRef();
  assert.equal(resolveOfficialReference("macHelper", { env }).status, "absent");
  assert.equal(resolveOfficialReference("windowsHelper", { env }).status, "absent");
});

test("真实漂移探测（本机装了官方应用才执行）：随包位置必须是钉版件或被判 mismatch，绝不 absent 也绝不放行", (t) => {
  // 随包位置随官方自动升级而漂移（2026-12-07 那一次从 4.0.0 到 4.2.0，随包的 mac addon / Helper / server.js 哈希全变）：
  // 装的是登记的那一版就 pinned，装的是别的版本就 mismatch。这条用例只在没有持久副本时去看随包位置（持久副本优先），所以用空持久目录。
  const env = { [REFERENCE_HOME_ENV]: emptyHome() };
  const bundledKeys = Object.keys(OFFICIAL_REFERENCE).filter((key) => OFFICIAL_REFERENCE[key].bundled);
  const present = bundledKeys.filter((key) => {
    try {
      classifyOfficialFile(key, OFFICIAL_REFERENCE[key].bundled);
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
    assert.ok(["pinned", "mismatch"].includes(r.status), `${key}: ${r.status}`);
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
  // 基线登记的来源必须写明版本：它是载荷钉值的出处说明。
  assert.match(baseline.official.source, /官方 4\.2\.0 app\.asar/u);
});

test("verify-win-alignment：官方 addon / helper 不是登记的那一版时给出问题清单，钉版或缺席给空串", () => {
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
  assert.match(problem, /官方 4\.2\.0 Windows x64 ax_native\.node[\s\S]*不是登记的官方 4\.2\.0 那一份/u);
  assert.ok(problem.includes(copy));
  // x64 件冒充 arm64 参照：架构对不上。
  assert.match(verifyWin.officialReferenceProblems("arm64", { orig: repoOfficialX64 }), /Windows arm64 ax_native\.node/u);
  const helper = junk("windows-helper.js");
  assert.match(verifyWin.officialReferenceProblems("x64", { orig: repoOfficialX64, origHelper: helper }), /Windows 包内 dist\/windows-helper\.js[\s\S]*不是登记的官方 4\.2\.0 那一份/u);
  assert.equal(verifyWin.officialReferenceProblems("x64", { orig: repoOfficialX64, origHelper: null }), "");
});

test("parity-helper-wire / parity-matrix：官方件不是登记的那一版时直接抛错", () => {
  assert.throws(() => wire.assertPinnedOfficial(junk("ZCode Computer Use")), /官方参照不可用——官方 4\.2\.0 macOS Helper[\s\S]*不是登记的官方 4\.2\.0 那一份/u);
  assert.throws(() => wire.assertPinnedOfficial("/nonexistent/helper"), /参照文件不存在/u);
  assert.throws(() => matrix.requirePinnedOfficial(junk("ax_native.node")), /官方参照不可用——官方 4\.2\.0 macOS ax_native\.node[\s\S]*不是登记的官方 4\.2\.0 那一份/u);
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
  assert.equal(OFFICIAL_REFERENCE.macHelper.meta, "Info.plist");
  assert.equal(OFFICIAL_REFERENCE.windowsHelper.meta, "runtime-manifest.json");
  const root = mkdtempSync(join(tmpdir(), "s1-ref-layout-"));
  const bundleExe = join(root, "App.app/Contents/MacOS/ZCode Computer Use");
  mkdirSync(dirname(bundleExe), { recursive: true });
  writeFileSync(join(root, "App.app/Contents/Info.plist"), "bundle-plist");
  assert.equal(helperJs.officialMetaFile(bundleExe, "Info.plist"), join(root, "App.app/Contents/Info.plist"));
  const bare = join(root, "official-4.2.0-mac/helper");
  mkdirSync(dirname(bare), { recursive: true });
  writeFileSync(join(root, "official-4.2.0-mac/Info.plist"), "bare-plist");
  assert.equal(helperJs.officialMetaFile(bare, "Info.plist"), join(root, "official-4.2.0-mac/Info.plist"));
});

test("parity-host-r3 CLI：显式给的 asar 不是登记的那一份时，先于一切比对判失败并写明原因", async (t) => {
  // 造一个格式合法、但整件不是登记的官方 4.2.0 app.asar 的文件。4.2.0 起桌面包按整件钉（登记表 macAppAsar 有
  // 整件哈希），所以它在第一道钉就被拦下，不会走到载荷比对。「整件对、载荷不对」那一道见下一条用例。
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
  assert.match(r.stdout, /官方参照不可用——官方 4\.2\.0 桌面包 app\.asar：找到的文件都不是登记的官方 4\.2\.0 那一份/u);
  assert.doesNotMatch(r.stdout, /官方载荷与基线/u);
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
  for (const entry of [OFFICIAL_REFERENCE.macHelper, OFFICIAL_REFERENCE.windowsHelper]) {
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

test("parity-host-r3 CLI：整件对、载荷不对时，先于一切比对判失败并写明原因", async (t) => {
  // 第二道钉只能用真的官方 asar 验证（整件哈希要过登记表那一关），所以本机没有钉住的桌面包时记缺口。
  const reference = resolveOfficialReference("macAppAsar");
  if (reference.status !== "pinned") {
    const msg = `Official ZCode ${OFFICIAL_BASELINE} app.asar is not pinned on this machine (${reference.problem})`;
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") assert.fail(`STRICT_COVERAGE_GAP: ${msg}`);
    console.log(`SKIPPED r3-host-payload-pin: ${msg} (coverageGaps=1)`);
    return t.skip(msg);
  }
  // 一份只把载荷哈希改错的基线：模拟「官方换版了、整件哈希已重钉，但 R3 基线的载荷钉值没跟着改」。
  const stale = json(join(pkgRoot, "tools/parity-host-r3-baseline.json"));
  stale.official.sha256 = "0".repeat(64);
  const staleFile = join(mkdtempSync(join(tmpdir(), "s1-r3-stale-")), "baseline.json");
  writeFileSync(staleFile, `${JSON.stringify(stale, null, 2)}\n`);
  const childEnv = { ...process.env, CUA_REQUIRE_FULL_COVERAGE: "1" };
  delete childEnv.NODE_TEST_CONTEXT;
  const run = (args) =>
    spawnSync(process.execPath, [join(pkgRoot, "tools/parity-host-r3.mjs"), ...args], {
      cwd: pkgRoot,
      encoding: "utf8",
      env: childEnv,
      timeout: 180_000,
    });
  const staleRun = run(["--baseline", staleFile]);
  assert.equal(staleRun.status, 1, staleRun.stdout + staleRun.stderr);
  assert.match(
    staleRun.stdout,
    /官方载荷与基线不是同一份（基线 000000000000… ≠ 现载荷 c3aa100a7eb3…）：参照漂移或放错文件，本次 R3 结论不成立/u,
  );
  // 没有做任何比对：不得出现 EQUAL / DIFF 行，也不得出现「通过」。
  assert.doesNotMatch(staleRun.stdout, /^\s+(EQUAL|DIFF)\s/mu);
  assert.doesNotMatch(staleRun.stdout, /通过 ✓/u);
  // 显式给了不存在的基线文件：配置错误，不回落到仓内基线。
  const missing = run(["--baseline", "/nonexistent/baseline.json"]);
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /--baseline 指定的基线不存在：\/nonexistent\/baseline\.json/u);
});

test("R3 宿主侧对登记基线的重核结果（本机有钉住的官方桌面包才执行）：EQUAL 140 / DIFF 2 已登记 / 仅官方 0 / 仅本仓 2 已登记", (t) => {
  // 2026-12-10 对官方 4.2.0 重核得到的数字钉在这里：本仓宿主侧还原稿或官方参照任何一侧变了，都会在这里红。
  // 严格模式跑（缺口即失败），所以切片绊线、载荷钉与全部比对都真正执行过才算数。
  const reference = resolveOfficialReference("macAppAsar");
  if (reference.status !== "pinned") {
    const msg = `Official ZCode ${OFFICIAL_BASELINE} app.asar is not pinned on this machine (${reference.problem})`;
    if (process.env.CUA_REQUIRE_FULL_COVERAGE === "1") assert.fail(`STRICT_COVERAGE_GAP: ${msg}`);
    console.log(`SKIPPED r3-host-baseline-recheck: ${msg} (coverageGaps=1)`);
    return t.skip(msg);
  }
  const childEnv = { ...process.env, CUA_REQUIRE_FULL_COVERAGE: "1" };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [join(pkgRoot, "tools/parity-host-r3.mjs")], {
    cwd: pkgRoot,
    encoding: "utf8",
    env: childEnv,
    timeout: 180_000,
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /\[SKIP\]/u);
  assert.match(
    r.stdout,
    /宿主侧声明：EQUAL 140  DIFF 2（已登记 2，未登记 0）  经 R1 锚覆盖 88  ONLY-IN-OFFICIAL 0  ONLY-IN-OURS 2（已登记 2）/u,
  );
  // 模板串里的 `\.` 会被当成无意义的转义吃掉反斜杠，正则里要写 `\\.` 才是真的「一个点」。
  assert.match(r.stdout, new RegExp(`R3 宿主侧对照通过 ✓（官方 ${OFFICIAL_BASELINE} /out/host/index\\.js sha256 `));
  // 两处 DIFF 都是登记过的有意分歧（路线 A：adhoc 分发）。
  assert.match(r.stdout, /DIFF    fn    resolveCuaHelperLiveCodeRequirement\s+\[R3 L\d+\] \[intentional\]/u);
  assert.match(r.stdout, /DIFF    class CuaHelperHost\s+\[R3 L\d+\] \[intentional\]/u);
});
