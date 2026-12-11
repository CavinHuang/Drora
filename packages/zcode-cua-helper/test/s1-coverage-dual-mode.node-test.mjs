// S1 回归：验收测试的「双口径覆盖汇总」与 verify-mac-alignment 的参数/落盘契约。
// 覆盖三类样本：正常（零缺口）、失败（断言失败 / 严格模式遇跳过）、跳过（缺参照物 / 开关关闭）。
// macOS 专属的子进程用例带平台守卫并写明原因：verify-mac-alignment 的静态段会加载 Mach-O addon，
// 在其它平台上无法执行。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import process from "node:process";
import {
  COVERAGE_OUT_ENV,
  buildCoverageSummary,
  coverageExitCode,
  coverageOutPath,
  strictCoverageRequested,
} from "../../zcode-cua/test/coverage-summary.mjs";

const pkgRoot = resolve(import.meta.dirname, "..");
const cuaTest = (name) => resolve(pkgRoot, "../zcode-cua/test", name);
const tool = (name) => resolve(pkgRoot, "tools", name);
// 子进程环境去掉 NODE_TEST_CONTEXT：否则被 spawn 的 `node --test` 会把结果并进本测试运行器的
// 结果流，子进程 stdout 为空，断言读不到任何输出（S1 返修时实测）。
const node = (args, env = {}) => {
  const childEnv = { ...process.env, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, args, {
    cwd: pkgRoot,
    encoding: "utf8",
    env: childEnv,
    timeout: 120_000,
  });
};
const darwinOnly = process.platform === "darwin" ? false : `verify-mac-alignment 的静态段加载 Mach-O addon，仅 macOS 可执行（当前 ${process.platform}）`;
// 官方参照经登记表解析（packages/zcode-cua/tools/official-reference.mjs）。回归用例用确定性环境：持久参照
// 目录指向空目录、不去随包位置找 → 三个参照物一律「不在本机」，两段 Helper JS 静态对照必须如实记 SKIP，
// 结论不随机器上装了哪版官方而变（本机 /Applications/ZCode.app 会随官方自动升级漂移，台账 106 记过一次假红）。
// 显式传一个不存在的参照现在是参数/环境错误（rc 2），另有用例覆盖。
const NO_REF = () => ({
  CUA_OFFICIAL_REFERENCE_HOME: mkdtempSync(join(tmpdir(), "s1-ref-home-")),
  CUA_OFFICIAL_REFERENCE_NO_BUNDLED: "1",
});

test("coverageExitCode：正常 0、失败 1、默认模式缺口不阻断、严格模式缺口与非适用段都非零", () => {
  assert.equal(coverageExitCode({}), 0);
  assert.equal(coverageExitCode({ failures: 1 }), 1);
  assert.equal(coverageExitCode({ gaps: ["x"] }), 0);
  assert.equal(coverageExitCode({ gaps: ["x"], strict: true }), 1);
  assert.equal(coverageExitCode({ platformNa: ["linux"], strict: true }), 1);
  assert.equal(coverageExitCode({ platformNa: ["linux"] }), 0);
});

test("strictCoverageRequested：只认 --require-full-coverage 与 CUA_REQUIRE_FULL_COVERAGE=1", () => {
  assert.equal(strictCoverageRequested([], {}), false);
  assert.equal(strictCoverageRequested(["--require-full-coverage"], {}), true);
  assert.equal(strictCoverageRequested([], { CUA_REQUIRE_FULL_COVERAGE: "1" }), true);
  assert.equal(strictCoverageRequested([], { CUA_REQUIRE_FULL_COVERAGE: "true" }), false);
  assert.equal(strictCoverageRequested(["--require-full-coverage=0"], {}), false);
});

test("coverageOutPath：--coverage-out 优先，其次 CUA_COVERAGE_OUT_DIR，最后包内 node_modules/.cache", () => {
  assert.equal(coverageOutPath("t", ["--coverage-out", "/a/b.json"], {}), "/a/b.json");
  assert.equal(coverageOutPath("t", ["--coverage-out=/c.json"], {}), "/c.json");
  assert.equal(
    coverageOutPath("t", [], { [COVERAGE_OUT_ENV]: "/dir" }),
    process.platform === "win32" ? "\\dir\\t.json" : "/dir/t.json",
  );
  const dflt = coverageOutPath("t", [], {});
  assert.match(dflt, /node_modules[/\\]\.cache[/\\]cua-coverage[/\\]t\.json$/u);
});

test("buildCoverageSummary：没有通过条数时记 null，不编造数字；缺口与平台不适用分列", () => {
  const s = buildCoverageSummary({
    tool: "x",
    skipped: ["a"],
    platformNa: ["b"],
    strict: false,
  });
  assert.equal(s.passed, null);
  assert.equal(s.coverageGaps, 1);
  assert.equal(s.platformNotApplicable, 1);
  assert.equal(s.failed, 0);
});

test("restored-smoke（正常样本）：30 条断言全过、零缺口、rc 0、落盘 JSON", () => {
  const out = join(mkdtempSync(join(tmpdir(), "s1-cov-")), "rs.json");
  const r = node([cuaTest("restored-smoke.mjs"), "--coverage-out", out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const summary = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(summary.tool, "restored-smoke");
  assert.equal(summary.failed, 0);
  assert.equal(summary.coverageGaps, 0);
  if (process.platform === "darwin" || process.platform === "win32") {
    assert.equal(summary.passed, 30);
    assert.equal(summary.platformNotApplicable, 0);
  }
  assert.match(r.stdout, /SUMMARY restored-smoke: passed=\d+ failed=0 skipped=0/u);
});

test("失败样本：任一 check() 失败必非零（经 finishCoverage 的 failures 分支）", () => {
  // 修复原因（2026-12-11，台账 114）：ESM 的模块说明符只认 URL 或相对路径（静态 import 与动态 import() 一样）。
  // Windows 上把绝对路径（D:\…）直接当说明符，会报 ERR_UNSUPPORTED_ESM_URL_SCHEME（把盘符当成协议 d:），
  // 子进程在打印 FAIL 行之前就崩了；改用 pathToFileURL 生成 file:// URL，两个平台一致。
  const r = node([
    "--input-type=module",
    "-e",
    `import { finishCoverage } from ${JSON.stringify(pathToFileURL(cuaTest("coverage-summary.mjs")).href)};
     console.log("FAIL 故意失败的断言");
     process.exit(finishCoverage({ tool: "sample", passed: 2, failures: ["故意失败的断言"] }));`,
  ]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /FAIL sample: 1 项断言失败/u);
});

test("parity-helper-js（跳过样本）：缺官方参照时行首必须是 [SKIP]，默认 rc 0、严格 rc 1", () => {
  // verify-mac-alignment 以 /^\[SKIP\]/m 识别跳过段；前缀被改会让跳过记成 PASS（S1 返修时实测到）。
  // 「缺官方参照」用确定性环境模拟（持久目录为空、不查随包位置）。
  const base = node([tool("parity-helper-js.mjs")], NO_REF());
  assert.equal(base.status, 0, base.stdout + base.stderr);
  assert.match(base.stdout, /^\[SKIP\]/mu);
  const strict = node([tool("parity-helper-js.mjs")], { ...NO_REF(), CUA_REQUIRE_FULL_COVERAGE: "1" });
  assert.equal(strict.status, 1);
  // 显式指向不存在的路径是配置错误：非零，且不得记成跳过。
  const missing = node([tool("parity-helper-js.mjs"), "--official", "/nonexistent/official-helper"]);
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.doesNotMatch(missing.stdout + missing.stderr, /\[SKIP\]/u);
  assert.match(missing.stderr, /显式指定的参照不存在：\/nonexistent\/official-helper/u);
});

test("in-process-restoration（跳过样本）：参照物缺失时默认记 skip、严格模式失败", () => {
  const file = resolve(pkgRoot, "test/in-process-restoration.test.mjs");
  const base = node(["--test", file], NO_REF());
  assert.equal(base.status, 0, base.stdout + base.stderr);
  assert.match(base.stdout, /SKIPPED in-process-restoration: .*coverageGaps=1/u);
  const strict = node(["--test", file], { ...NO_REF(), CUA_REQUIRE_FULL_COVERAGE: "1" });
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /STRICT_COVERAGE_GAP/u);
  // 环境键指定了却不存在：配置错误——用例失败，不得记成跳过。
  const missing = node(["--test", file], { ...NO_REF(), CUA_OFFICIAL_SERVER_JS: "/nonexistent/server.js" });
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.doesNotMatch(missing.stdout, /SKIPPED in-process-restoration/u);
  assert.match(missing.stdout + missing.stderr, /显式指定的参照不存在：\/nonexistent\/server\.js[\s\S]*修正 CUA_OFFICIAL_SERVER_JS/u);
});

test("mac-launch-contract / adhoc-distribution-profile（跳过样本）：开关关闭时显式计数，严格模式非零", async (t) => {
  if (process.platform !== "darwin") {
    t.skip(`两件测试的离线段依赖 macOS 构建产物与 services dist（当前 ${process.platform}）`);
    return;
  }
  const out = join(mkdtempSync(join(tmpdir(), "s1-cov-")), "c.json");
  const mlc = node(
    [cuaTest("mac-launch-contract.mjs"), "--coverage-out", out],
    { MAC_LAUNCH_CONTRACT_E2E: "0" },
  );
  assert.equal(mlc.status, 0, mlc.stdout + mlc.stderr);
  assert.match(mlc.stdout, /SKIPPED C\/F\/H E2E 段（MAC_LAUNCH_CONTRACT_E2E=0）/u);
  assert.ok(JSON.parse(readFileSync(out, "utf8")).coverageGaps >= 1);
  const mlcStrict = node([cuaTest("mac-launch-contract.mjs")], { MAC_LAUNCH_CONTRACT_E2E: "0",
    CUA_REQUIRE_FULL_COVERAGE: "1" });
  assert.equal(mlcStrict.status, 1);
  const adhoc = node([cuaTest("adhoc-distribution-profile.mjs")], { CUA_ADHOC_PROFILE_E2E: "0" });
  assert.equal(adhoc.status, 0, adhoc.stdout + adhoc.stderr);
  assert.match(adhoc.stdout, /SUMMARY adhoc-distribution-profile: .*coverageGaps=1 strict=false/u);
  const adhocStrict = node([cuaTest("adhoc-distribution-profile.mjs")], {
    CUA_ADHOC_PROFILE_E2E: "0",
    CUA_REQUIRE_FULL_COVERAGE: "1",
  });
  assert.equal(adhocStrict.status, 1);
});

test("verify-mac-alignment：拒收未知参数（rc 2）、--fast 须配 --live（rc 2）", () => {
  const script = tool("verify-mac-alignment.mjs");
  const unknown = node([script, "--bogus-flag-s1"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /未知参数/u);
  assert.equal(node([script, "--official"]).status, 2);
  assert.equal(node([script, "--fast"]).status, 2);
});

test("verify-mac-alignment（静态）：Mach-O 段在没给 --official 时用仓内官方契约比对，已知差异如实 FAIL", async (t) => {
  if (darwinOnly) {
    t.skip(darwinOnly);
    return;
  }
  // 仓内有 official-4.2.0-mac.contract.json：比对不依赖本机有没有官方二进制。
  // 当前入库 mac addon 与官方的表面差异（泄漏 ivar、ScreenCaptureKit 强链、dylib / 导出符号 / 节区）是已知项，
  // 统一验收器不得把它们记成通过，也不得因为「没给 --official」降级成跳过。
  const runDir = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "contract");
  const r = node([tool("verify-mac-alignment.mjs"), "--static-only", "--out", runDir], NO_REF());
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const summary = JSON.parse(readFileSync(join(runDir, "summary.json"), "utf8"));
  assert.equal(summary.pass, false);
  assert.equal(summary.sections.find((s) => s.id === "macho-baseline").status, "FAIL");
  // 汇总 FAIL 行走 stderr。
  assert.match(r.stdout + r.stderr, /FAIL verify-mac-alignment: 1 段失败（macho-baseline）/u);
  // 后面的段照常执行并出现在汇总里。
  assert.ok(summary.sections.some((s) => s.id === "restored smoke (mock broker)" && s.status === "PASS"));
  // 参照钉版段：三个参照物都不在本机 → 不算失败，但要把「不在本机」逐个写明，落盘的结论与之一致。
  const pin = summary.sections.find((s) => s.id === "official-reference-pin");
  assert.equal(pin.status, "PASS");
  for (const label of ["ax_native.node", "Helper", "windows-helper.js"]) assert.ok(pin.detail.includes(label), pin.detail);
  assert.equal(summary.officialReferences.macHelper.status, "absent");
  assert.equal(summary.officialReferences.windowsHelper.status, "absent");
});

test("verify-mac-alignment（静态）：--macho-self-only 只做结构自检并如实记 SKIP；落盘、拒绝覆盖、严格模式非零", async (t) => {
  if (darwinOnly) {
    t.skip(darwinOnly);
    return;
  }
  const script = tool("verify-mac-alignment.mjs");
  const runDir = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "run1");
  const selfOnly = ["--macho-self-only"];
  const r = node([script, "--static-only", ...selfOnly, "--out", runDir], NO_REF());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const summary = JSON.parse(readFileSync(join(runDir, "summary.json"), "utf8"));
  assert.equal(summary.tool, "verify-mac-alignment");
  assert.equal(summary.mode, "static-only");
  assert.equal(summary.pass, true);
  assert.equal(summary.counts.fail, 0);
  const ids = summary.sections.map((s) => `${s.status}:${s.id}`);
  // 没与官方比对：Mach-O 门只做了结构自检，必须记为未完整执行；源码重建溯源门在 macOS 侧尚不存在。
  assert.ok(ids.includes("SKIP:macho-baseline"), ids.join("\n"));
  assert.ok(ids.includes("SKIP:provenance.source-rebuild"), ids.join("\n"));
  // 参照物缺失的两段 JS 静态对照：不得记 PASS。
  assert.ok(ids.includes("SKIP:helper js static parity"), ids.join("\n"));
  assert.ok(ids.includes("SKIP:helper js static parity (windows)"), ids.join("\n"));
  assert.equal(existsSync(join(runDir, "coverage", "restored_smoke_mock_broker_.json")), true);
  // 同一 --out 再跑：拒绝覆盖首次结果。
  const again = node([script, "--static-only", ...selfOnly, "--out", runDir], NO_REF());
  assert.equal(again.status, 2);
  // 严格模式：存在未完整执行的段 → 非零，summary.pass=false。
  const strictDir = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "strict");
  const strict = node([script, "--static-only", "--require-full-coverage", ...selfOnly, "--out", strictDir], NO_REF());
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(readFileSync(join(strictDir, "summary.json"), "utf8")).pass, false);
  // --macho-self-only 与 --official 互斥（rc 2）。
  assert.equal(node([script, "--macho-self-only", "--official", "/nonexistent/official.node"]).status, 2);
});

test("verify-mac-alignment（静态）：某一段失败时继续跑完其余段并如实汇总（不中途退出）", async (t) => {
  if (darwinOnly) {
    t.skip(darwinOnly);
    return;
  }
  // 给一个不是 Mach-O 的文件当官方参照：Mach-O 门必须失败，后面的段照常执行并出现在汇总里。
  const bogus = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "official.node");
  writeFileSync(bogus, "not a mach-o");
  const runDir = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "run");
  const r = node([tool("verify-mac-alignment.mjs"), "--static-only", "--official", bogus, "--out", runDir], NO_REF());
  assert.equal(r.status, 1);
  const summary = JSON.parse(readFileSync(join(runDir, "summary.json"), "utf8"));
  assert.equal(summary.pass, false);
  const macho = summary.sections.find((s) => s.id === "macho-baseline");
  // 这个文件不是登记的官方 4.2.0 件：Mach-O 段无从比对，如实判失败并写明原因（不回落到契约再跑一遍）。
  assert.equal(macho.status, "FAIL");
  assert.match(macho.detail, /官方参照未钉版/u);
  // 参照钉版段先于 Mach-O 段报出同一处问题。
  assert.equal(summary.sections.find((s) => s.id === "official-reference-pin").status, "FAIL");
  assert.ok(summary.sections.some((s) => s.id === "restored smoke (mock broker)"));
});

test("verify-mac-alignment（静态）：显式指定的参照不存在 → rc 2，不回落到别的位置、不产出结论", async (t) => {
  if (darwinOnly) {
    t.skip(darwinOnly);
    return;
  }
  const script = tool("verify-mac-alignment.mjs");
  const runDir = join(mkdtempSync(join(tmpdir(), "s1-vm-")), "missing");
  const byArg = node([script, "--static-only", "--official-helper", "/nonexistent/official-4.2.0-helper", "--out", runDir], NO_REF());
  assert.equal(byArg.status, 2, byArg.stdout + byArg.stderr);
  assert.match(byArg.stderr, /显式指定的参照不存在：\/nonexistent\/official-4\.2\.0-helper/u);
  // 参数/环境错误：没有跑任何一段，也不落盘结论。
  assert.equal(existsSync(join(runDir, "summary.json")), false);
  const byEnv = node([script, "--static-only", "--out", join(runDir, "env")], {
    ...NO_REF(),
    CUA_OFFICIAL_HELPER: "/nonexistent/official-4.2.0-helper",
  });
  assert.equal(byEnv.status, 2, byEnv.stdout + byEnv.stderr);
  assert.match(byEnv.stderr, /修正 CUA_OFFICIAL_HELPER/u);
});
