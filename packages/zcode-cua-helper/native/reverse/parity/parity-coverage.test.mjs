import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { classifyObs, norm, userPresent, Side } from "./parity-engine.mjs";
import { compareForm, runBatteryPair } from "./parity-battery.mjs";
import { ser } from "./parity-typed.mjs";

import * as coverage from "./parity-coverage.mjs";
import { recordReruns } from "./parity-attempts.mjs";
import { renderMatrixMd } from "./parity-report.mjs";

const matrixSource = readFileSync(new URL("./parity-matrix.mjs", import.meta.url), "utf8");

test("C1 矩阵旧入口将真实差异退出成 0，新入口按汇总退出", async () => {
  const report = { tiers: { R: { diff: 1 } } };
  const summary = coverage.matrixSummary(report);
  const start = matrixSource.lastIndexOf("main().then(");
  const end = matrixSource.lastIndexOf(");") + 2;
  const proc = { exit(value) { this.exitCode = value; } };
  // 仅执行入口的 Promise continuation。stub main 避免启动任何宿主。
  await runInNewContext(matrixSource.slice(start, end), { main: async () => summary, process: proc });
  assert.equal(proc.exitCode, 1);
  assert.equal(coverage.matrixSummary({ tiers: { B: { error: 1 } } }).exitCode, 1);
  assert.equal(coverage.matrixSummary({ tiers: { R: { same: 1 } } }).exitCode, 0);
});

test("C2 真实 classifyObs 区分双 guard、hang、pending 和用例错误", () => {
  for (const [ev, cls] of [
    [{ kind: "guard", value: "subject-not-front" }, "blocked"],
    [{ kind: "hang" }, "unexecuted"],
    [{ kind: "v", settled: "pending" }, "unexecuted"],
    [{ __caseError: "case timeout R/fixture" }, "error"],
  ]) {
    const obs = ser({ ret: { nested: [ev] } });
    assert.equal(classifyObs(obs, obs).cls, cls, JSON.stringify(ev));
  }
  const guard = ser({ kind: "guard" });
  assert.equal(classifyObs(guard, ser(true)).cls, "value");
  assert.equal(classifyObs(ser({ ret: "ok" }), ser({ ret: "ok" })).cls, "exact");
});

test("C3 隔离成功清掉流式 special 并保留首轮记录", async () => {
  const success = { v: ser(1) };
  const side = (stall) => ({
    stream: async () => ({
      stuck: stall ? 0 : -1,
      results: [stall ? null : success],
      stall,
    }),
    call: async () => success,
  });
  const result = await runBatteryPair({ off: side(true), our: side(false) }, "fixture", [[]], {
    restartAll: async () => {},
  });
  assert.equal(result.special.off[0], undefined);
  assert.equal(result.streamSpecial.off[0], "hang");
  assert.equal(compareForm(result.res.off[0], result.res.our[0]).cls, "same");
});

test("C3 同挂、隔离异常和超出隔离上限分别入账", () => {
  const exports = [{ name: "fixture", forms: 3, specialList: [{ cls: "same-special" }], diffs: [
    { isolated: "iso-error" }, { isolated: "not-checked" },
  ] }];
  const summary = coverage.summarizeBattery(exports);
  assert.equal(summary.sameSpecial, 1);
  assert.equal(summary.isolated["iso-error"], 1);
  assert.equal(summary.notChecked, 1);
  assert.equal(summary.skipped, 1);
  const md = renderMatrixMd({ meta: {}, tiers: { A: summary } });
  assert.match(md, /isolated=not-checked/);
});

test("C4 首跑 exact 也换序，复跑中断保留旧差异及已完成复跑", async () => {
  const first = { cls: "value", paths: [{ path: ".ret" }], first: { off: "a", our: "b" } };
  const rec = coverage.interruptCase({ ...first, swapped: { off: "b", our: "b" } }, "busy", "blocked");
  assert.deepEqual(rec.first, first.first);
  assert.deepEqual(rec.swapped, { off: "b", our: "b" });
  assert.equal(coverage.summarizeCases([rec], []).diff, 1);
  assert.equal(coverage.summarizeCases([rec], []).blocked, 1);
  assert.equal(coverage.shouldRerun("exact"), true);
});

test("C5 统计用例目录、执行数及所有过滤原因", () => {
  const catalog = [{ id: "R/one" }, { id: "R/two", need: "front", attended: true }];
  const selected = coverage.selectCases(catalog, { only: /one/, skipGlobal: true });
  assert.deepEqual(selected.filtered, [{ id: "R/two", reasons: ["--only", "requires --attended", "--skip-global"] }]);
  const summary = coverage.summarizeCases([{ id: "R/one", verdict: "same", first: {} }], selected.filtered);
  assert.equal(summary.total, 2);
  assert.equal(summary.executed, 1);
  assert.equal(summary.filtered, 1);
  assert.match(renderMatrixMd({ meta: {}, tiers: { R: summary } }), /R\/two.*--only.*--skip-global/);
});

test("C6 锚点、重置和低置信契约回退计入缺口", () => {
  const cases = [{ verdict: "same", first: { offResetFallback: true, anchorFallbacks: ["fixture"] } }];
  const battery = [{ name: "fixture", kind: "curated-fallback", forms: 1 }];
  const summarize = coverage.matrixSummary;
  const report = { tiers: { A: coverage.summarizeBattery(battery),
    R: coverage.summarizeCases(cases, []) } };
  assert.equal(summarize(report).coverageGaps, 3);
  assert.equal(summarize(report, true).exitCode, 1);
});

test("C7 屏幕锁或机器在用导致整层未跑，严格模式失败", () => {
  const tier = coverage.blockedTier([{ id: "R/one" }], [], "locked");
  const summarize = coverage.matrixSummary;
  assert.equal(summarize({ tiers: { R: tier } }, true).exitCode, 1);
  assert.equal(tier.total, 1);
  assert.equal(tier.executed, 0);
  assert.equal(summarize({ tiers: { R: tier } }, false).exitCode, 0);
  assert.equal(coverage.hasIdleEvidence(NaN, 3), false);
  assert.equal(coverage.hasIdleEvidence(Infinity, 3), false);
});

test("C8 相同长度不同内容的 ArrayBuffer 必须判 value", () => {
  const a = ser(Uint8Array.of(1, 2, 3, 4).buffer);
  const b = ser(Uint8Array.of(1, 2, 3, 5).buffer);
  assert.equal(classifyObs(a, b).cls, "value");
  assert.deepEqual(norm(norm(a)), norm(a));
});

test("C8 userPresent 对 NaN 和 Infinity 都 fail-closed", () => {
  for (const idleSec of [NaN, Infinity, -Infinity]) {
    assert.equal(userPresent({ idleSec, quiet: 30, now: 12345 }), true);
  }
});

test("C8 宿主 fatal 通知直接结束在途观察并成为 error", () => {
  const side = Object.create(Side.prototype);
  let failure;
  side.pending = new Map([[2, { exit: (value) => { failure = value; } }]]);
  side.onLine(JSON.stringify({ id: 0, op: "fatal", error: "fixture error" }));
  assert.equal(failure?.error, "fixture error");
  const ev = ser({ kind: "crash", value: failure });
  assert.equal(classifyObs(ev, ev).cls, "error");
});

test("C8 C 层的前台门和缺观察是显式证据", () => {
  const guard = coverage.notExecuted("guard", "front");
  const skipped = coverage.notExecuted("skipped", "no panel");
  assert.equal(classifyObs(ser({ nested: guard }), ser({ nested: guard })).cls, "blocked");
  assert.equal(classifyObs(ser([skipped]), ser([skipped])).cls, "unexecuted");
});

test("C9 报告目录由 UTC 时间及 pid 唯一化，现存目录不可覆写", () => {
  const root = mkdtempSync(join(tmpdir(), "parity-s1-test-"));
  try {
    const options = { workspaceRoot: root, tool: "parity-matrix", now: new Date("2026-12-09T01:02:03.004Z"), pid: 42 };
    const dir = coverage.reportDir(options);
    assert.equal(dir, resolve(root, "out/cua-native-alignment/e2e-evidence/mac/parity/parity-matrix/2026-12-09T01-02-03.004Z-42"));
    assert.equal(coverage.claimReportDir(options), dir);
    assert.throws(() => coverage.claimReportDir(options), { code: "EEXIST" });
    assert.throws(() => coverage.reportDir({ ...options, exists: (p) => p === dir }), { code: "EEXIST" });
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("C4 换序逐轮保留，用户回来不启动下一轮", async () => {
  const exact = { off: ser(1), our: ser(1) };
  const first = { off: ser(1), our: ser(2) };
  const rec = { cls: "value", paths: [{ path: "" }], first };
  let ran = 0;
  await recordReruns(rec, {
    userBack: () => ran === 1,
    selfNoise: true,
    run: async () => { ran++; return exact; },
  });
  assert.equal(ran, 1);
  assert.equal(rec.verdict, "blocked");
  assert.deepEqual(rec.first, first);
  assert.deepEqual(rec.swapped, exact);
  assert.equal(coverage.summarizeCases([rec], []).diff, 1);
  const stable = { cls: "exact", first: exact };
  await recordReruns(stable, { userBack: () => false, selfNoise: true, run: async () => { ran++; return exact; } });
  assert.equal(ran, 2);
  assert.equal(stable.verdict, "same");
  const fallback = { cls: "exact", first: { ...exact, anchorFallbacks: ["fixture"] } };
  await recordReruns(fallback, { userBack: () => false, selfNoise: false, run: async () => exact });
  assert.equal(fallback.verdict, "unexecuted");
});

test("C4 终止类用例在每侧和换序前都重建被终止的靶", async () => {
  const { registerCases } = await import("./parity-cases.mjs");
  const cases = [];
  registerCases({ register: (item) => cases.push(item) });
  const casesThatKill = cases.filter((item) => /terminate\/verified-(?:decoy|subject-uppercaseBundle)$/.test(item.id));
  assert.equal(casesThatKill.length, 2);
  assert.ok(casesThatKill.every((item) => item.restoreTargets));
});
