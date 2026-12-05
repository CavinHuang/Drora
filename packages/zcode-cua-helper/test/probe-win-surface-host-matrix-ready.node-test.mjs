// 回归（W17 第 2 轮真机终验缺陷 4）：W14a 探针 M3 模态对话框的前置就绪门。
// 背景：夹具辅助进程的 StartModal 只等到 FindDialogOnThread 找到 #32770 句柄就返回，此时对话框可能「已创建、未显示」。
// 终验 run1 的 arm64 上官方侧 enumerateSurfacesForFrame 因此把对话框放进 filtered（mandatory:invisible），而随后的
// 中性描述与 frameWindowContext 都已是 visible: true——探针调用早于前置成立的瞬态，不是被测缺陷。
// 修复只用中性来源（Win32 IsWindowVisible / IsWindowEnabled）等到「对话框可见 且 owner 已禁用」才调两侧，不做任何重读。
// 这个瞬态无法按需复现：落盘的 W14a 真机报告按运行去重共 22 次，出现过 1 次（arm64 14 次中的 1 次，
// r1fix/verify-run1/arm64/surface-host-matrix-w14a.json）。这里用假夹具把就绪门的四条分支钉住：
// 立即就绪 / 等待后就绪 / 超时 / 对话框消失，以及夹具辅助进程单次应答失败的容错。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.8 第 4 条。
//
// 追加（W17 补验独立复核第 1 条，规格 §13.9）：就绪门不放行时的失败分支不得是静默跳过。
// §13.8 初版的实现只写一条 check 级 SKIPPED 行并 continue，模态块的 7 项硬检查消失后场景仍记 PASS，
// 验收器只数场景级 SKIPPED，报告写「4/4 场景·200/200 checks·覆盖率: 完整」。这里直接驱动 M3 的 compare：
// 「模态未就绪 + 装饰链正常」必须得到 PARTIAL + summary.skippedChecks = 1，并经验收器 extractMetrics → coverageGaps 判缺口。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  waitForModalReady,
  buildScenarios,
  isSkippedCheck,
  scenarioVerdict,
  summarizeScenarioRows,
  DECORATION_SPECS,
} from "../native/reverse/probe-win-surface-host-matrix.mjs";
import {
  collectCoverage,
  coverageGaps,
  decidePass,
  extractMetrics,
  summaryText,
} from "../tools/verify-win-alignment.mjs";

const OWNER = 7209028;
const DIALOG = 2557086;

/** 按调用顺序回放 describe 的应答；用尽后保持最后一帧。每帧 = { dialogVisible, ownerDisabled, isWindow }。 */
function fakeTargets(frames, { throwFirst = 0 } = {}) {
  let calls = 0;
  const seen = [];
  return {
    seen,
    async describe(hwnds) {
      calls += 1;
      seen.push(hwnds);
      if (calls <= throwFirst) throw new Error("describe failed: pipe closed");
      const frame = frames[Math.min(calls - 1 - throwFirst, frames.length - 1)];
      return [
        { h: OWNER, enabled: !(frame.ownerDisabled ?? false), visible: true, isWindow: true },
        {
          h: DIALOG,
          visible: frame.dialogVisible === true,
          enabled: true,
          isWindow: frame.isWindow !== false,
        },
      ];
    },
  };
}

test("立即就绪：首采样即「对话框可见 且 owner 已禁用」，只轮询 1 次", async () => {
  const res = await waitForModalReady(
    fakeTargets([{ dialogVisible: true, ownerDisabled: true }]),
    OWNER,
    DIALOG,
  );
  assert.equal(res.ok, true);
  assert.equal(res.polls, 1);
  assert.deepEqual(res.first, { dialogVisible: true, ownerDisabled: true });
  assert.ok(res.waitedMs < 200, `立即就绪不应等待: ${res.waitedMs}ms`);
});

test("「已创建、未显示」瞬态：首采样对话框不可见，等到可见且 owner 被禁用后才放行（中性来源、不读被测输出）", async () => {
  const targets = fakeTargets([
    { dialogVisible: false, ownerDisabled: false },
    { dialogVisible: false, ownerDisabled: true },
    { dialogVisible: true, ownerDisabled: true },
  ]);
  const res = await waitForModalReady(targets, OWNER, DIALOG);
  assert.equal(res.ok, true);
  assert.equal(res.polls, 3);
  // 首采样留痕：dialogVisible=false 即「已创建未显示」瞬态的实证
  assert.deepEqual(res.first, { dialogVisible: false, ownerDisabled: false });
  assert.ok(res.waitedMs >= 40, `两轮 25ms 轮询应已等待: ${res.waitedMs}ms`);
  // 每次都只问 Win32 窗口事实（owner 与对话框两个句柄），不涉及任何被测导出
  for (const hwnds of targets.seen) assert.deepEqual(hwnds, [OWNER, DIALOG]);
});

test("对话框可见但 owner 仍未被禁用：不放行，直到模态循环禁用 owner", async () => {
  const res = await waitForModalReady(
    fakeTargets([
      { dialogVisible: true, ownerDisabled: false },
      { dialogVisible: true, ownerDisabled: false },
      { dialogVisible: true, ownerDisabled: true },
    ]),
    OWNER,
    DIALOG,
  );
  assert.equal(res.ok, true);
  assert.equal(res.polls, 3);
  assert.deepEqual(res.first, { dialogVisible: true, ownerDisabled: false });
});

test("超时：对话框始终未显示 → ok=false，原因带最后一次采样状态（调用方按「夹具未成立」处理，不调被测）", async () => {
  const res = await waitForModalReady(
    fakeTargets([{ dialogVisible: false, ownerDisabled: true }]),
    OWNER,
    DIALOG,
    120,
  );
  assert.equal(res.ok, false);
  assert.match(res.reason, /120ms 内未同时满足「对话框可见 且 owner 已禁用」/u);
  assert.match(res.reason, /dialogVisible=false ownerDisabled=true/u);
  assert.ok(res.polls >= 2, `超时前至少应轮询两次: ${res.polls}`);
  assert.ok(res.waitedMs >= 100, `应等到上限附近: ${res.waitedMs}ms`);
  assert.deepEqual(res.first, { dialogVisible: false, ownerDisabled: true });
});

test("对话框在就绪前消失：立即 ok=false 并说明原因，不继续空等", async () => {
  const res = await waitForModalReady(
    fakeTargets([{ dialogVisible: false, ownerDisabled: false, isWindow: false }]),
    OWNER,
    DIALOG,
    5000,
  );
  assert.equal(res.ok, false);
  assert.equal(res.reason, "对话框窗口在就绪前已消失");
  assert.equal(res.polls, 1);
  assert.ok(res.waitedMs < 200, `对话框消失应立即返回: ${res.waitedMs}ms`);
});

test("夹具辅助进程单次应答失败：容错后继续轮询；持续失败到上限则 ok=false 且原因带 describe 报错", async () => {
  const transient = await waitForModalReady(
    fakeTargets([{ dialogVisible: false }, { dialogVisible: true, ownerDisabled: true }], {
      throwFirst: 1,
    }),
    OWNER,
    DIALOG,
  );
  assert.equal(transient.ok, true);
  // 第 1 次轮询 describe 抛错（计一次轮询）、第 2 次对话框未显示、第 3 次就绪
  assert.equal(transient.polls, 3);
  assert.deepEqual(transient.first, { dialogVisible: false, ownerDisabled: false });

  const persistent = await waitForModalReady(
    fakeTargets([{ dialogVisible: true, ownerDisabled: true }], { throwFirst: 99 }),
    OWNER,
    DIALOG,
    120,
  );
  assert.equal(persistent.ok, false);
  assert.match(persistent.reason, /夹具辅助进程 describe 报错: describe failed: pipe closed/u);
  assert.match(persistent.reason, /dialogVisible=false ownerDisabled=false/u);
});

// ── 就绪门不放行时的失败分支：PARTIAL + skippedChecks + 验收器缺口（复核第 1 条） ──

const M3_ID = "M3-synthetic-surfaces-decor-modal";
const NOT_READY_ERROR =
  "modal-not-ready: 3000ms 内未同时满足「对话框可见 且 owner 已禁用」（最后一次采样 dialogVisible=false ownerDisabled=true）";

/** 装饰链状态：每个带期望原因的装饰窗都按期望被过滤，两侧同值 → 该状态块的硬检查全部通过。 */
function decorationsState(H) {
  return {
    surfaces: {
      value: {
        surfaces: [],
        independent_candidates: [],
        decorative_summaries: [],
        filtered: DECORATION_SPECS.filter((item) => item.expect).map((item) => ({
          window_id: H[item.name],
          class_name: "DroraProbe",
          pid: 4242,
          reason: item.expect,
        })),
      },
    },
    ctxRoot: { value: { window_id: 111, enabled: true, visible: true, is_modal: false } },
  };
}

/** 模态块已就绪时的状态：对话框归属 owner_chain、owner 被禁用、对话框 is_modal 且可见。 */
function modalReadyState() {
  return {
    modal: {
      owner: 111,
      dialog: 222,
      error: null,
      ready: { polls: 1, waitedMs: 8, first: { dialogVisible: true, ownerDisabled: true } },
    },
    surfaces: {
      value: {
        surfaces: [
          { window_id: 111, surface_kind: "window", relation: "presentation_root", layer: 40 },
          { window_id: 222, surface_kind: "window", relation: "owner_chain", layer: 1 },
        ],
        independent_candidates: [],
        decorative_summaries: [],
        filtered: [],
      },
    },
    ctxOwner: { value: { window_id: 111, enabled: false, is_modal: false, visible: true, tid: 7 } },
    ctxDialog: { value: { window_id: 222, enabled: true, is_modal: true, visible: true, tid: 9 } },
    described: [{ h: 222, cls: "#32770", pid: 500 }],
    zorder: [222, 111],
  };
}

/** 就绪门超时后 runHelperState 留下的模态块状态：没有被测调用结果，只有 modal.error 与首采样留痕。 */
function modalNotReadyState() {
  return {
    modal: {
      owner: 111,
      dialog: 222,
      error: NOT_READY_ERROR,
      ready: { polls: 61, waitedMs: 3004, first: { dialogVisible: false, ownerDisabled: true } },
    },
  };
}

function m3Scenario() {
  const H = Object.fromEntries(DECORATION_SPECS.map((item, i) => [item.name, 1000 + i]));
  const scenarios = buildScenarios({
    tool: null,
    targets: null,
    H,
    np: { h: 999, pid: 1, cls: "Notepad" },
    opTimeoutMs: 0,
  });
  return { H, m3: scenarios.find((scenario) => scenario.id === M3_ID) };
}

const hardCount = (checks) =>
  checks.filter(
    (c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION",
  ).length;

test("M3「模态未就绪 + 装饰链正常」：场景记 PARTIAL、summary.skippedChecks = 1，验收器据此计覆盖缺口", () => {
  const { H, m3 } = m3Scenario();
  // 基线：模态块已就绪——该场景的硬检查全部产生并通过
  const baselineChecks = m3.compare(
    { states: { decorations: decorationsState(H), modal: modalReadyState() } },
    { states: { decorations: decorationsState(H), modal: modalReadyState() } },
  );
  const baseline = scenarioVerdict(baselineChecks);
  assert.equal(baseline.status, "PASS", "基线（模态已就绪）应 PASS");
  assert.equal(baseline.skippedChecks, 0);

  // 终验复核指出的形态：就绪门超时，装饰链照常
  const checks = m3.compare(
    { states: { decorations: decorationsState(H), modal: modalNotReadyState() } },
    { states: { decorations: decorationsState(H), modal: modalNotReadyState() } },
  );
  const skippedRows = checks.filter(isSkippedCheck);
  assert.equal(skippedRows.length, 1);
  assert.equal(skippedRows[0].id, "M3 modal：夹具未成立");
  assert.equal(skippedRows[0].note, "SKIPPED");
  // 模态块的 7 项硬检查整体没有发生（签名 / owner 上下文 / 对话框上下文 / 归属 ×2 侧 / 模态标志 ×2 侧）
  assert.equal(hardCount(baselineChecks) - hardCount(checks), 7);
  assert.ok(checks.every((c) => c.status !== "FAIL"));
  const verdict = scenarioVerdict(checks);
  assert.equal(verdict.status, "PARTIAL", "有检查项未执行的场景不得记 PASS");
  assert.equal(verdict.skippedChecks, 1);

  // 探针汇总：其余 3 个场景照常 PASS
  const passRow = (id) => ({
    id,
    status: "PASS",
    skippedChecks: 0,
    checks: [{ id: "x", status: "PASS" }],
  });
  const rows = [
    passRow("M1-classify-host-matrix"),
    passRow("M2-notepad-surfaces-context"),
    { id: M3_ID, status: verdict.status, skippedChecks: 1, checks },
    passRow("M4-cleanup-zero-residue"),
  ];
  const summary = summarizeScenarioRows(rows);
  assert.equal(summary.scenarios, 4);
  assert.equal(summary.pass, 3);
  assert.equal(summary.partial, 1);
  assert.equal(summary.skipped, 0, "场景级 SKIPPED 仍为 0——这正是旧验收器漏计的原因");
  assert.equal(summary.skippedChecks, 1);
  assert.deepEqual(summary.skippedCheckIds, [`${M3_ID}: M3 modal：夹具未成立`]);
  assert.equal(summary.aligned, true, "未验证不是失败：探针退出码语义不变");

  // 验收器：extractMetrics → coverageGaps 必须判缺口，--require-full-coverage 判失败
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w17-m3-partial-"));
  try {
    const report = path.join(dir, "surface-host-matrix-w14a.json");
    fs.writeFileSync(report, JSON.stringify({ summary, scenarios: rows }));
    const { metrics } = extractMetrics({ kind: "probe", report }, { stdout: "", stderr: "" });
    assert.equal(metrics.skipped, 0);
    assert.equal(metrics.skippedChecks, 1);
    assert.deepEqual(metrics.skippedCheckIds, [`${M3_ID}: M3 modal：夹具未成立`]);
    const gaps = coverageGaps({ kind: "probe", metrics });
    assert.equal(gaps.length, 1);
    assert.match(
      gaps[0],
      /3\/4 场景通过，1 项检查 SKIPPED（夹具未成立而未执行的断言：M3-synthetic-surfaces-decor-modal: M3 modal：夹具未成立）/u,
    );
    assert.match(summaryText({ kind: "probe", metrics }), /·1 项检查 SKIPPED$/u);
    const coverage = collectCoverage([
      { arch: "arm64", id: "surface-host-matrix-w14a", coverageGaps: gaps },
    ]);
    assert.equal(
      decidePass({
        staticPass: true,
        livePass: true,
        fatalCount: 0,
        coverageComplete: coverage.complete,
        requireFullCoverage: true,
      }),
      false,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("M3 单侧未就绪（官方已就绪、我方就绪门超时）：同样是 PARTIAL，不做单侧补跑", () => {
  const { H, m3 } = m3Scenario();
  const checks = m3.compare(
    { states: { decorations: decorationsState(H), modal: modalReadyState() } },
    { states: { decorations: decorationsState(H), modal: modalNotReadyState() } },
  );
  const verdict = scenarioVerdict(checks);
  assert.equal(verdict.status, "PARTIAL");
  assert.equal(verdict.skippedChecks, 1);
  // 没有任何单侧的被测调用结果被拿来比对
  assert.ok(checks.filter(isSkippedCheck).every((c) => c.side === "both"));
});

test("scenarioVerdict / isSkippedCheck：硬检查失败优先于跳过；留痕类 INFO 行不算跳过", () => {
  assert.deepEqual(
    scenarioVerdict([
      { status: "PASS" },
      { status: "INFO", note: "官方是否以 yChrome_WidgetWin_ 前缀参与判定以实测为准" },
    ]),
    {
      status: "PASS",
      reason: "",
      skippedChecks: 0,
    },
  );
  const failed = scenarioVerdict([
    { id: "a", status: "PASS" },
    { id: "t", status: "FAIL" },
    { status: "INFO", note: "SKIPPED" },
  ]);
  assert.equal(failed.status, "FAIL");
  assert.equal(failed.reason, "t");
  assert.equal(failed.skippedChecks, 1);
  // expectBoth 就绪门写出的行（note: "SKIPPED: 前置夹具未成立"）同样计入
  assert.equal(
    isSkippedCheck({ status: "INFO", side: "official", note: "SKIPPED: 前置夹具未成立" }),
    true,
  );
  assert.equal(isSkippedCheck({ status: "SKIPPED" }), true);
  assert.equal(isSkippedCheck({ status: "INFO" }), false);
  assert.equal(isSkippedCheck(undefined), false);
  // 汇总恒等式
  const summary = summarizeScenarioRows([
    { id: "a", status: "PASS", checks: [{ status: "PASS" }] },
    {
      id: "b",
      status: "PARTIAL",
      checks: [
        { status: "PASS" },
        { status: "INFO", note: "SKIPPED" },
        { status: "INFO", note: "SKIPPED: 前置夹具未成立" },
      ],
    },
    { id: "c", status: "SKIPPED", checks: [{ status: "SKIPPED" }] },
    { id: "d", status: "SETUP_FAILED", checks: [] },
  ]);
  assert.equal(
    summary.pass + summary.partial + summary.fail + summary.skipped + summary.setupFailed,
    summary.scenarios,
  );
  assert.equal(summary.skippedChecks, 3);
  assert.equal(summary.checksTotal, 2);
  assert.equal(summary.info, 2);
});
