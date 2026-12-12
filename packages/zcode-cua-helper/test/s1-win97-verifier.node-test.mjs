import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as verify from "../tools/verify-win-alignment.mjs";
import { readMatrixCatalog } from "../native/reverse/parity-native-matrix.mjs";
import {
  FULL_CATALOG_SIZE,
  READ_ONLY_CATALOG_SIZE,
} from "../native/reverse/parity/win-parity-isolated-results.mjs";
import { WIN97_SPECS } from "../native/reverse/probe-matrix-win97.mjs";
import {
  ENCODING_KEY,
  REPORT_ENCODING,
  buildMatrixReport,
  ret,
} from "./s1-matrix-expectation-fixtures.mjs";

const entry = fileURLToPath(new URL("../tools/verify-win-alignment.mjs", import.meta.url));
const run = (stdout = "fixture") => ({ stdout, stderr: "", status: 0 });
const input = { orig: "official", rebuilt: "rebuilt", electron: "electron" };
const plan = verify.buildLivePlan("x64", input, { archOutDir: "/unused", rounds: 20 });
const step = (kind, id) => plan.find((s) => s.kind === kind && (!id || s.id === id));
const evidence = (s, stdout, metrics, report) =>
  verify.evidenceProblem(s, run(stdout), metrics, report);

function reportFixture(t, value, name = "report.json") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s1-win97-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
}

test("A6 O-01 启动态不足 30 个实测键失败，双方跳过计缺口", (t) => {
  const s = step("startup-compare");
  function sample(bothSkipped) {
    const keysEqual = 30 - bothSkipped;
    const report = {
      rows: Array.from({ length: 30 }, (_, i) => ({
        key: "key" + i,
        match: i < keysEqual ? true : null,
        skipped: i >= keysEqual,
      })),
      summary: {
        keysEqual,
        keysCompared: 30,
        effectiveCompared: keysEqual,
        bothSkipped,
        realDiffs: 0,
        compareOk: true,
      },
    };
    const p = { ...s, report: reportFixture(t, report) };
    return verify.extractMetrics(p, run());
  }
  const good = sample(0);
  assert.equal(evidence(s, "fixture", good.metrics, good.report), null);
  const bad = sample(29);
  assert.match(evidence(s, "fixture", bad.metrics, bad.report), /启动态/);
  assert.match(
    verify.coverageGaps({ kind: s.kind, metrics: bad.metrics }).join(" "),
    /29.*SKIPPED/,
  );
});

test("A6 O-02 parity 按工具目录常量核对条数（含两种 UIPI 模式）且保留 SKIP 缺口", () => {
  const lines = (tag, n) => Array.from({ length: n }, (_, i) => tag + " fixture-" + i).join("\n");
  // 目录大小取自工具自身的目录常量（与目录同处维护的单一出处），不再在验收器里写死；
  // 只读对照的行数随 UIPI 模式变化，按步骤运行环境取。
  for (const [id, count, env] of [
    ["parity-native", READ_ONLY_CATALOG_SIZE.default, {}],
    ["parity-native", READ_ONLY_CATALOG_SIZE.high, { CUA_UIPI_MODE: "high" }],
    ["parity-native", READ_ONLY_CATALOG_SIZE.medium, { CUA_UIPI_MODE: "medium" }],
    ["parity-native-full", FULL_CATALOG_SIZE, {}],
  ]) {
    const s = { ...step("parity", id), env: { ...step("parity", id).env, ...env } };
    const check = (stdout) => evidence(s, stdout, verify.extractMetrics(s, run(stdout)).metrics);
    assert.equal(check(lines("MATCH", count)), null, `${id} ${JSON.stringify(env)}`);
    assert.match(check(lines("MATCH", count - 1)), /MATCH/, `${id} 少一行必须被拒`);
    assert.match(check(lines("MATCH", count + 1)), /MATCH/, `${id} 多一行必须被拒`);
    assert.match(check(lines("MATCH", count - 1) + "\nDIFF fixture-other"), /MATCH/);
    const stdout = lines("MATCH", count - 1) + "\nSKIP fixture-missing";
    assert.equal(check(stdout), null);
    const { metrics } = verify.extractMetrics(s, run(stdout));
    assert.match(verify.coverageGaps({ kind: s.kind, metrics }).join(" "), /1.*SKIP/);
  }
});

test("A6 O-03 矩阵从双侧 JSON 取真实格数、相同目录与完整调用形态；逐格差异的条数与明细进 metrics", async (t) => {
  const s = step("parity-matrix");
  const catalog = readMatrixCatalog(fs.readFileSync(s.tool, "utf8"));
  // 探针落盘报告的原样形态（夹具按 r118 官方侧的结果造，逐格符合第 18 步的期望表）：验收器读两份 JSON 后交给
  // 与矩阵工具同一个比较入口。
  const sample = await buildMatrixReport("ready");
  assert.equal(Object.keys(catalog).length, Object.keys(sample).length - 1);
  const stdout = "输入×输出矩阵对齐验收通过 ✓ (123 格,结构差异 0)";
  const measure = (a, b) => {
    const configured = {
      ...s,
      report: a && reportFixture(t, a),
      rebuiltReport: b && reportFixture(t, b),
    };
    const { metrics, report } = verify.extractMetrics(configured, run(stdout));
    return { problem: evidence(configured, stdout, metrics, report), metrics };
  };
  const check = (a, b) => measure(a, b).problem;
  assert.equal(check(sample, sample), null);
  assert.match(check(null, null), /矩阵/);
  const { "[]": omitted, ...otherArgs } = sample.activateApplication;
  assert.match(check({ ...sample, activateApplication: otherArgs }, sample), /矩阵/);
  assert.match(
    check(sample, { ...sample, activateApplication: { ...otherArgs, "[123]": omitted } }),
    /矩阵/,
  );
  assert.match(check(sample, { ...sample, activateApplication: { missing: true } }), /矩阵/);
  // 同一格里我方的返回值不同：判差异，条数与明细进 metrics（随 summary.json 落盘，步骤失败时打印）。
  const differing = measure(sample, {
    ...sample,
    activateApplication: { ...otherArgs, "[]": await ret(true) },
  });
  assert.match(differing.problem, /^未取到矩阵双侧 JSON 明细（目录 123 格）/);
  assert.equal(differing.metrics.cells, 123);
  assert.equal(differing.metrics.expectedCells, 123);
  assert.equal(differing.metrics.diff, 1);
  assert.equal(differing.metrics.matrixComplete, false);
  assert.equal(differing.metrics.matrixDiffs.length, 1);
  assert.match(
    differing.metrics.matrixDiffs[0],
    /^DIFF activateApplication\[\]  → 两侧不等：差异 1 处：.*；我方期望不满足：应等于 false，实际 true$/,
  );
  assert.equal(
    verify.summaryText({ kind: "parity-matrix", metrics: differing.metrics }),
    "结构差异 1（123 格）",
  );
});

test("A6 O-03 矩阵报告不带编码标记时证据门写明是哪一侧、什么原因（不再只剩「未取到」）；逐格明细只描述形状", async (t) => {
  const s = step("parity-matrix");
  const sample = await buildMatrixReport("ready");
  const measure = (a, b) => {
    const configured = {
      ...s,
      report: a && reportFixture(t, a),
      rebuiltReport: b && reportFixture(t, b),
    };
    const { metrics, report } = verify.extractMetrics(configured, run("fixture"));
    return { problem: evidence(configured, "fixture", metrics, report), metrics };
  };
  // 验收器不经过矩阵工具的 main，读落盘 JSON 后直接调比较入口：校验必须在比较入口里才绕不过。
  const strip = (report) =>
    Object.fromEntries(Object.entries(report).filter(([key]) => key !== ENCODING_KEY));
  for (const [side, a, b] of [
    ["官方", strip(sample), sample],
    ["我方", sample, strip(sample)],
  ]) {
    const { problem, metrics } = measure(a, b);
    assert.match(
      problem,
      new RegExp(
        `^未取到矩阵双侧 JSON 明细（目录 123 格）：${side}矩阵报告的编码不是 ${REPORT_ENCODING}：旧编码的报告只作存档，不能比较`,
      ),
      side,
    );
    assert.equal(metrics.diff, undefined, side);
  }
  // 两侧都缺标记：先报官方那一侧。
  assert.match(measure(strip(sample), strip(sample)).problem, /官方矩阵报告的编码不是/);
  // 旧编码的格（r118 留档的文本格）补上标记也过不了期望表：把一格里我方的值换成 JSON 文本。
  const textCell = measure(sample, {
    ...sample,
    activateApplication: {
      ...sample.activateApplication,
      "[]": { thrown: false, value: "false" },
    },
  });
  assert.equal(textCell.metrics.diff, 1);
  assert.ok(
    textCell.metrics.matrixDiffs[0].includes("我方期望不满足：应等于 false，实际 字符串(5)"),
    textCell.metrics.matrixDiffs[0],
  );
  // 明细不带原文：两侧剪贴板文本不同，只给长度。
  const secret = "SYNTHETIC-CLIPBOARD-CONTENT";
  const clipboard = measure(sample, {
    ...sample,
    readClipboardTextAsync: { '["x"]': await ret({ ok: true, text: secret }) },
  });
  assert.equal(clipboard.metrics.diff, 1);
  assert.match(
    clipboard.metrics.matrixDiffs[0],
    /差异 1 处：text（官方 字符串\(9\)／我方 字符串\(27\)）$/,
  );
  assert.equal(clipboard.metrics.matrixDiffs[0].includes(secret), false);
});

test("A6 O-38 Broker 汇总核对 23 条明细，拒绝 match:false 或缺行", (t) => {
  const s = step("broker");
  const rows = Array.from({ length: 23 }, (_, i) => ({ method: "method-" + i, match: true }));
  function check(detail) {
    const p = { ...s, report: reportFixture(t, { match: 23, diff: 0, rows: detail }) };
    const { metrics, report } = verify.extractMetrics(p, run());
    return evidence(p, "fixture", metrics, report);
  }
  assert.equal(check(rows), null);
  assert.match(check([{ ...rows[0], match: false }, ...rows.slice(1)]), /broker/);
  assert.match(check(rows.slice(0, -1)), /broker/);
  assert.match(check(undefined), /broker/);
});

test("A6 O-37 未知 kind 作为无证据返回原因", () => {
  assert.match(evidence({ kind: "future" }, "fixture", {}), /未知步骤 kind=future/);
});

test("A6 O-13 会话号不可证明为交互桌面时预检失败", () => {
  for (const [observation, expected] of [
    ["1", null],
    ["2", null],
    ["0", /Session 0/],
    ["", /会话号/],
    ["garbled", /会话号/],
    [null, /会话号/],
  ]) {
    const checked = verify.checkDesktopSession(() => {
      if (observation === null) throw new Error("query failed");
      return observation;
    });
    if (expected) assert.match(checked.problem, expected);
    else assert.deepEqual(checked, { sessionId: Number(observation), problem: null });
  }
});

test("A6 O-10 静态重跑拒绝覆盖首次证据", (t) => {
  const file = reportFixture(t, { first: true }, "summary.json");
  const args = [entry, "--static-only", "--out", path.dirname(file)];
  const retry = spawnSync(process.execPath, args, { encoding: "utf8" });
  assert.notEqual(retry.status, 0);
  assert.match(retry.stderr, /已有.*结果|输出目录.*非空/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { first: true });
});

test("A6 fork 仅接受 __E2E_JSON__ 的数值 exitCode 0", () => {
  const s = step("e2e-fork");
  const check = (exitCode) => {
    const stdout =
      "__E2E_JSON__" +
      JSON.stringify({
        pass: true,
        steps: Array.from({ length: 9 }, (_, i) => ({ name: "step-" + i })),
        exitCode,
      });
    return evidence(s, stdout, verify.extractMetrics(s, run(stdout)).metrics);
  };
  assert.equal(check(0), null);
  for (const bad of [1, undefined, null, "0"]) assert.match(check(bad), /exitCode/);
});

test("A1/A7 验收器识别掩码行并将严格覆盖门判失败", (t) => {
  const file = reportFixture(t, {
    summary: { masked: 0 },
    functions: [{ cases: [{ steps: [{ masks: [{ path: "$.window_generation" }] }] }] }],
  });
  const { metrics } = verify.extractMetrics({ kind: "win97", report: file }, run());
  assert.equal(metrics.masked, 1);
  assert.match(verify.summaryText({ kind: "win97", metrics: { ...metrics, match: 97 } }), /掩码 1/);
  const gaps = verify.coverageGaps({ kind: "win97", metrics });
  assert.match(gaps.join(" "), /1.*掩码/);
  const outcome = {
    staticPass: true,
    livePass: true,
    fatalCount: 0,
    coverageComplete: gaps.length === 0,
  };
  assert.equal(verify.decidePass({ ...outcome, requireFullCoverage: true }), false);
  assert.equal(verify.decidePass({ ...outcome, requireFullCoverage: false }), true);
});

test("A8 其余六种证据门拒绝缺证或失败样本", (t) => {
  const functions = WIN97_SPECS.map((spec) => ({
    name: spec.name,
    status: "MATCH",
    cases: spec.cases.map((tc) => ({
      label: tc.label,
      status: "MATCH",
      steps: (tc.steps ?? [tc]).map((step) => ({
        method: step.method ?? spec.name,
        status: "MATCH",
        observations: {
          official: { kind: "sync_return", value: ["n"] },
          rebuilt: { kind: "sync_return", value: ["n"] },
        },
        masks: [],
        ...((step.expect ?? tc.singleExpect)
          ? { expect: { official: { pass: true }, rebuilt: { pass: true } } }
          : {}),
      })),
    })),
  }));
  const cases = functions.flatMap((fn) => fn.cases);
  const steps = cases.flatMap((tc) => tc.steps);
  const report = {
    probeSchemaVersion: 3,
    mode: "diff",
    functions,
    summary: {
      total: 97,
      match: 97,
      diff: 0,
      skipped: 0,
      cases: cases.length,
      casesExecuted: cases.length,
      casesSkipped: 0,
      steps: steps.length,
      stepsExecuted: steps.length,
      stepsSkipped: 0,
      masked: 0,
      unchecked: 0,
    },
  };
  const { metrics: win97 } = verify.extractMetrics(
    { kind: "win97", report: reportFixture(t, report) },
    run(),
  );
  const missingValue = structuredClone(report);
  delete missingValue.functions[0].cases[0].steps[0].observations.official.value;
  const missingReason = structuredClone(report);
  missingReason.summary.masked = 1;
  missingReason.functions[0].cases[0].steps[0].masks = [{ path: "$.producer_id" }];
  for (const incomplete of [missingValue, missingReason]) {
    const s = { kind: "win97", report: reportFixture(t, incomplete) };
    const extracted = verify.extractMetrics(s, run());
    assert.match(evidence(s, "fixture", extracted.metrics, extracted.report), /完整观测和掩码明细/);
  }
  const all = [
    ["pe", { total: 23, passed: 23 }, null, { total: 23, passed: 22 }],
    ["interface", { exports: 97, expected: 97 }, null, { exports: 96, expected: 97 }],
    ["win97", win97, report, { ...win97, rowsComplete: false }],
    [
      "probe",
      { scenarios: 1, scenarioRows: 1, fail: 0, checksTotal: 1 },
      null,
      { scenarios: 1, scenarioRows: 0, fail: 0, checksTotal: 1 },
    ],
    ["startup-single", {}, { calls: [{ key: "fixture" }] }, {}],
    [
      "env-cleanup",
      { ok: 20, rounds: 20, crash: 0, hang: 0 },
      null,
      { ok: 20, rounds: 20, crash: 1, hang: 0 },
    ],
  ];
  for (const [kind, good, report, bad] of all) {
    const s = step(kind);
    assert.equal(evidence(s, "fixture", good, report), null, kind);
    assert.ok(evidence(s, "fixture", bad, null), kind);
  }
  assert.equal(
    new Set([
      ...all.map(([kind]) => kind),
      "startup-compare",
      "parity",
      "parity-matrix",
      "broker",
      "e2e-fork",
    ]).size,
    11,
  );
});
