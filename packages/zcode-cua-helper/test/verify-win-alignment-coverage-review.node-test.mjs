// 回归（W17 补验独立复核）：verify-win-alignment 覆盖率口径的补充修正。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.9（§13.8 的基础口径在 verify-win-alignment-coverage.node-test.mjs）。
//   第 1 条 探针的 check 级 SKIPPED（夹具未成立而未执行的断言）必须计入覆盖缺口——验收器直接扫描 scenarios[].checks[]，
//          不依赖探针汇总；W14a 模态块 7 项硬检查消失后「4/4 场景·200/200 checks·覆盖率: 完整」不得再出现；
//          明细条数与 summary.scenarios 不符判「无证据」；
//   第 2 条 记事本窗口未出现（fixture_missing）对读采样点的 win97 步骤计缺口，启动态步骤不计；
//          跳过原因分类单列「记事本窗口缺失」；
//   第 3 条 win97 报告缺用例级 / 步级执行汇总字段时计缺口（原先 Number(x ?? 0) 当作 0，旧格式报告 fail-open）；
//   第 6 条 --only 只跑子集时覆盖率行写明「仅覆盖已执行步骤 N/M」。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  aggregateDomains,
  coverageGaps,
  collectCoverage,
  coverageScopeNote,
  decidePass,
  evidenceProblem,
  extractMetrics,
  isProbeSkippedCheck,
  renderReport,
  scanProbeSkippedChecks,
  stepCoverageGaps,
  summaryText,
  win97CaseSummaryMissing,
  win97SkippedByReason,
} from "../tools/verify-win-alignment.mjs";

const FULL = {
  match: 97,
  total: 97,
  diff: 0,
  skipped: 0,
  casesExecuted: 515,
  casesSkipped: 0,
  casesTotal: 515,
  stepsTotal: 944,
  stepsExecuted: 944,
  stepsSkipped: 0,
  skippedByReason: { occluded: 0, notepad: 0, livefact: 0, dyn: 0, other: 0 },
};

// 终验 run1 arm64 的真实数字（r1fix/verify-run1/arm64/win97-diff.json summary）
const RUN1_ARM64 = {
  ...FULL,
  casesExecuted: 503,
  casesSkipped: 12,
  stepsExecuted: 887,
  stepsSkipped: 57,
  skippedByReason: { occluded: 10, notepad: 0, livefact: 0, dyn: 2, other: 0 },
};

const NOTEPAD_MISSING = {
  missing: "notepad",
  reason: "topcheck=no-notepad-window",
  waited: { explorer: 1, iconic: 1, notepad: 0 },
};

const PROBE_CLEAN = {
  scenarios: 4,
  pass: 4,
  fail: 0,
  skipped: 0,
  setupFailed: 0,
  checksPass: 207,
  checksTotal: 207,
  skippedChecks: 0,
  skippedCheckIds: [],
};

// 终验复核指出的形态：模态未就绪，装饰链照常通过——场景级 skipped = 0，207 项硬检查只剩 200 项
const PROBE_PARTIAL = {
  ...PROBE_CLEAN,
  pass: 3,
  checksPass: 200,
  checksTotal: 200,
  skippedChecks: 1,
  skippedCheckIds: ["M3-synthetic-surfaces-decor-modal: M3 modal：夹具未成立"],
};

test("win97 报告缺用例级 / 步级执行汇总（旧格式）：计缺口，不得当作 0 判覆盖率完整（复核第 3 条）", () => {
  // §13.8 初版在这里断言「不凭空造出缺口」，即把缺失字段按 0 处理——旧格式报告因此被判覆盖率完整（fail-open）。
  const legacy = { match: 97, total: 97, diff: 0, skipped: 0 };
  const gaps = coverageGaps({ kind: "win97", metrics: legacy });
  assert.equal(gaps.length, 1);
  assert.match(
    gaps[0],
    /win97 报告缺少执行汇总字段 \[casesExecuted、casesSkipped、casesTotal、stepsExecuted、stepsSkipped、stepsTotal\]：无法证明用例全部执行，按证据缺失计/u,
  );
  assert.equal(win97CaseSummaryMissing(FULL).length, 0);
  // 只缺步级字段：同样计缺口，并列出所缺字段
  const withoutSteps = Object.fromEntries(
    Object.entries(FULL).filter(([key]) => !key.startsWith("steps")),
  );
  const partial = coverageGaps({ kind: "win97", metrics: withoutSteps });
  assert.equal(partial.length, 1);
  assert.match(partial[0], /缺少执行汇总字段 \[stepsExecuted、stepsSkipped、stepsTotal\]/u);
  // 带 --require-full-coverage：据此判失败
  const coverage = collectCoverage([{ arch: "arm64", id: "win97-diff", coverageGaps: gaps }]);
  assert.equal(coverage.complete, false);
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
  assert.equal(
    summaryText({ kind: "win97", metrics: legacy }),
    "97/97 MATCH·0 DIFF·0 SKIPPED·无执行汇总",
  );
});

test("跳过原因分类：记事本窗口缺失单列一栏，且不被「夹具不成立」与 notepadPid 误归（复核第 2 条）", () => {
  const tally = win97SkippedByReason({
    functions: [
      {
        cases: [
          { skipped: true, reason: "live_fact_unavailable:realWindowCenter.0" },
          { skipped: true, reason: "live_fact_unavailable:notepadWindow.h" },
          { skipped: true, reason: "fixture_unavailable:notepad-missing | notepad-missing" },
          // 遮挡的 reason 里带 notepadPid=<n>：仍是「真实元素夹具不成立」
          {
            skipped: true,
            reason: "fixture_unavailable:occluded(ownerPid=5,role=Edit,notepadPid=9)",
          },
          { skipped: true, reason: "live_fact_unavailable:explorerWindow.pid" },
          { skipped: true, reason: "both_skipped (dyn_unavailable:x)" },
          { skipped: true, reason: "whatever" },
          { label: "executed", skipped: false, reason: "" },
        ],
      },
    ],
  });
  assert.deepEqual(tally, { occluded: 1, notepad: 3, livefact: 1, dyn: 1, other: 1 });
});

test("记事本窗口未出现（fixture_missing）：读采样点的 win97 步骤计缺口，启动态步骤不计（复核第 2 条）", () => {
  // 导出级 97/97 MATCH、用例级也报 0 跳过时，仅凭验收器自己的桌面查询就必须留下缺口
  const gaps = coverageGaps({ kind: "win97", metrics: FULL, fixture: NOTEPAD_MISSING });
  assert.equal(gaps.length, 1);
  assert.match(
    gaps[0],
    /夹具缺失（fixture_missing）：记事本窗口未出现（桌面查询 topcheck=no-notepad-window；夹具计数 资源管理器 1 \/ 最小化窗口 1 \/ 记事本 0）；依赖真实记事本元素的用例无从执行、不记 MATCH/u,
  );
  assert.deepEqual(stepCoverageGaps({ kind: "startup-single" }, FULL, NOTEPAD_MISSING), []);
  assert.deepEqual(
    coverageGaps({
      kind: "win97",
      metrics: FULL,
      fixture: NOTEPAD_MISSING,
      needsSamplePoint: false,
    }),
    [],
  );
  // 探针按口径跳过的用例（采样点只取记事本，缺窗即 live_fact_unavailable:realWindowCenter.*）同时经用例级口径计缺口
  const skipped = {
    ...FULL,
    casesExecuted: 491,
    casesSkipped: 24,
    stepsExecuted: 900,
    stepsSkipped: 44,
    skippedByReason: { occluded: 0, notepad: 24, livefact: 0, dyn: 0, other: 0 },
  };
  const both = coverageGaps({ kind: "win97", metrics: skipped, fixture: NOTEPAD_MISSING });
  assert.equal(both.length, 2);
  assert.match(both[0], /记事本窗口缺失 24/u);
  assert.match(both[1], /fixture_missing/u);
});

test("探针 check 级 SKIPPED：夹具未成立而未执行的断言计入覆盖缺口（复核第 1 条）", () => {
  const gaps = coverageGaps({ kind: "probe", metrics: PROBE_PARTIAL });
  assert.equal(gaps.length, 1);
  assert.match(
    gaps[0],
    /3\/4 场景通过，1 项检查 SKIPPED（夹具未成立而未执行的断言：M3-synthetic-surfaces-decor-modal: M3 modal：夹具未成立）/u,
  );
  // 没有任何 SKIPPED：无缺口（r1fix 落盘的 24 份探针报告都是这一形态）
  assert.deepEqual(coverageGaps({ kind: "probe", metrics: PROBE_CLEAN }), []);
  // 场景级与 check 级并存：一条缺口写全
  const both = coverageGaps({ kind: "probe", metrics: { ...PROBE_PARTIAL, skipped: 1 } });
  assert.equal(both.length, 1);
  assert.match(both[0], /3\/4 场景通过，1 个场景 SKIPPED；1 项检查 SKIPPED/u);
  // 验收表行必须带出 check 级 SKIPPED，不能只写「200/200 checks」
  assert.equal(
    summaryText({ kind: "probe", metrics: PROBE_PARTIAL }),
    "3/4 场景·200/200 checks·0 SKIPPED·1 项检查 SKIPPED",
  );
  assert.equal(
    summaryText({ kind: "probe", metrics: PROBE_CLEAN }),
    "4/4 场景·207/207 checks·0 SKIPPED",
  );
  // --require-full-coverage 下据此判失败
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
});

test("isProbeSkippedCheck：status SKIPPED / note 以 SKIPPED 开头 / W12 无标记的两条文案；留痕类 INFO 行不算", () => {
  assert.equal(isProbeSkippedCheck({ status: "SKIPPED" }), true);
  assert.equal(isProbeSkippedCheck({ status: "INFO", note: "SKIPPED" }), true);
  assert.equal(isProbeSkippedCheck({ status: "INFO", note: "SKIPPED: 前置夹具未成立" }), true);
  assert.equal(
    isProbeSkippedCheck({ status: "INFO", note: "SKIPPED: 前置夹具未成立（见本场景 setup 备注）" }),
    true,
  );
  // W12 探针（不在修改范围内）的两条静默路径：只有文案
  assert.equal(
    isProbeSkippedCheck({ status: "INFO", id: "findDialog: 两侧都未能打开弹窗夹具，未验证" }),
    true,
  );
  assert.equal(
    isProbeSkippedCheck({
      status: "INFO",
      id: "contextMenu: 官方复合截图未成功（busy），像素合成断言对双方跳过，仅做结构逐值对齐",
    }),
    true,
  );
  // 正常报告里的留痕行
  assert.equal(isProbeSkippedCheck({ status: "INFO", id: "M3 模态对话框：上下文原始值" }), false);
  assert.equal(isProbeSkippedCheck({ status: "INFO", id: "G2 settle.afterShow 落稳耗时" }), false);
  assert.equal(
    isProbeSkippedCheck({
      status: "INFO",
      id: "未派发：readsBeforeDispatch 计数对照（官方 4.0.0 实测未派发拒返时不递增，返回 0）",
    }),
    false,
  );
  assert.equal(
    isProbeSkippedCheck({
      status: "INFO",
      note: "W12 初版绝对阈值；官方对真实弹窗实测 0.063–0.15 不满足，仅记录不计判定",
    }),
    false,
  );
  // 标记优先：带 SKIPPED 标记的行不论 status 都算未执行（与探针 isSkippedCheck 同一口径；现有探针的这类行 status 都是 INFO）
  assert.equal(isProbeSkippedCheck({ status: "PASS", note: "SKIPPED" }), true);
  assert.equal(
    isProbeSkippedCheck({ status: "FAIL", id: "x: 两侧都未能打开弹窗夹具，未验证" }),
    false,
  );
  assert.equal(isProbeSkippedCheck(null), false);
  assert.deepEqual(scanProbeSkippedChecks(null), { rows: 0, count: 0, ids: [] });
});

test("extractMetrics（探针）：独立扫描 scenarios[].checks[]，未升级探针与 W12 无标记行同样计入（复核第 1 条）", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w17-probe-skip-"));
  const run = { stdout: "", stderr: "" };
  const write = (name, value) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(value));
    return file;
  };
  const passRows = (n) => Array.from({ length: n }, () => ({ status: "PASS" }));
  const summary = (extra = {}) => ({
    scenarios: 2,
    pass: 2,
    fail: 0,
    skipped: 0,
    setupFailed: 0,
    checksPass: 6,
    checksTotal: 6,
    ...extra,
  });
  const skippedRow = { status: "INFO", note: "SKIPPED", id: "M3 modal：夹具未成立" };
  try {
    // a) 正常通过（r1fix 24 份报告的形态）：无 SKIPPED
    const clean = write("clean.json", {
      summary: summary(),
      scenarios: [
        { id: "M1", checks: passRows(3) },
        { id: "M2", checks: [...passRows(3), { status: "INFO", id: "M2：surfaces 原始值" }] },
      ],
    });
    const a = extractMetrics({ kind: "probe", report: clean }, run).metrics;
    assert.equal(a.skippedChecks, 0);
    assert.deepEqual(a.skippedCheckIds, []);
    assert.deepEqual(coverageGaps({ kind: "probe", metrics: a }), []);

    // b) 新版 W14a 报告：summary.skippedChecks = 1，明细里对应 1 行
    const modern = write("modern.json", {
      summary: summary({ pass: 1, partial: 1, skippedChecks: 1, checksPass: 5, checksTotal: 5 }),
      scenarios: [
        { id: "M1", checks: passRows(3) },
        {
          id: "M3-synthetic-surfaces-decor-modal",
          status: "PARTIAL",
          skippedChecks: 1,
          checks: [...passRows(2), skippedRow],
        },
      ],
    });
    const b = extractMetrics({ kind: "probe", report: modern }, run).metrics;
    assert.equal(b.skippedChecks, 1);
    assert.deepEqual(b.skippedCheckIds, [
      "M3-synthetic-surfaces-decor-modal: M3 modal：夹具未成立",
    ]);
    assert.match(
      coverageGaps({ kind: "probe", metrics: b })[0],
      /1\/2 场景通过，1 项检查 SKIPPED/u,
    );

    // c) 未升级的探针：summary 没有 skippedChecks 字段，明细里有 expectBoth 就绪门写出的行
    const legacy = write("legacy.json", {
      summary: summary({ checksPass: 5, checksTotal: 5 }),
      scenarios: [
        {
          id: "A1",
          checks: [
            ...passRows(2),
            {
              status: "INFO",
              note: "SKIPPED: 前置夹具未成立",
              id: "A1 系统设置：元素句柄夹具未成立",
            },
          ],
        },
        { id: "A2", checks: passRows(3) },
      ],
    });
    const c = extractMetrics({ kind: "probe", report: legacy }, run).metrics;
    assert.equal(c.skippedChecks, 1);
    assert.match(
      coverageGaps({ kind: "probe", metrics: c })[0],
      /A1: A1 系统设置：元素句柄夹具未成立/u,
    );

    // d) W12 探针：两条无 note 标记的路径，按文案识别
    const w12 = write("w12.json", {
      summary: summary({ checksPass: 4, checksTotal: 4 }),
      scenarios: [
        {
          id: "S2-findDialog",
          checks: [
            ...passRows(2),
            { status: "INFO", id: "findDialog: 两侧都未能打开弹窗夹具，未验证" },
          ],
        },
        {
          id: "S2-contextMenu",
          checks: [
            ...passRows(2),
            {
              status: "INFO",
              id: "contextMenu: 官方复合截图未成功（busy），像素合成断言对双方跳过，仅做结构逐值对齐",
            },
          ],
        },
      ],
    });
    const d = extractMetrics({ kind: "probe", report: w12 }, run).metrics;
    assert.equal(d.skippedChecks, 2);
    assert.match(
      coverageGaps({ kind: "probe", metrics: d })[0],
      /2 项检查 SKIPPED（夹具未成立而未执行的断言：S2-findDialog: /u,
    );

    // e) 汇总说 0、明细有 1：取较大值（汇总与明细不一致时不漏计）
    const lying = write("lying.json", {
      summary: summary({ skippedChecks: 0, checksPass: 5, checksTotal: 5 }),
      scenarios: [
        { id: "M1", checks: passRows(3) },
        { id: "M3", checks: [...passRows(2), { status: "SKIPPED", id: "零残留" }] },
      ],
    });
    assert.equal(extractMetrics({ kind: "probe", report: lying }, run).metrics.skippedChecks, 1);
    // f) 汇总说 2、明细只扫到 1：仍取较大值
    const under = write("under.json", {
      summary: summary({ skippedChecks: 2, checksPass: 5, checksTotal: 5 }),
      scenarios: [
        { id: "M1", checks: passRows(3) },
        { id: "M3", checks: [...passRows(2), skippedRow] },
      ],
    });
    assert.equal(extractMetrics({ kind: "probe", report: under }, run).metrics.skippedChecks, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("证据门（探针）：scenarios 明细条数与 summary.scenarios 不符判「无证据」（复核第 1 条）", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w17-probe-evidence-"));
  const run = { status: 0, stdout: "", stderr: "" };
  const write = (name, value) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(value));
    return { kind: "probe", report: file };
  };
  const problem = (step) => evidenceProblem(step, run, extractMetrics(step, run).metrics, {});
  const summary = {
    scenarios: 2,
    pass: 2,
    fail: 0,
    skipped: 0,
    setupFailed: 0,
    checksPass: 6,
    checksTotal: 6,
  };
  try {
    const good = write("good.json", {
      summary,
      scenarios: [
        { id: "a", checks: [{ status: "PASS" }] },
        { id: "b", checks: [{ status: "PASS" }] },
      ],
    });
    assert.equal(problem(good), null);
    // 明细缺失：扫描结果恒为 0，等于默认「没有跳过」——按无证据处理
    const noRows = problem(write("no-rows.json", { summary, scenarios: [] }));
    assert.match(
      noRows,
      /探针报告 scenarios 明细与 summary.scenarios 不符（明细 0 条 \/ 汇总 2 条），无法核对 check 级 SKIPPED（exit=0）/u,
    );
    // 明细被截掉一条
    assert.match(
      problem(
        write("truncated.json", {
          summary,
          scenarios: [{ id: "a", checks: [{ status: "PASS" }] }],
        }),
      ),
      /明细 1 条 \/ 汇总 2 条/u,
    );
    // 探针自身失败或没有硬检查的既有规则保留
    const failed = write("failed.json", {
      summary: { ...summary, fail: 1 },
      scenarios: [
        { id: "a", checks: [] },
        { id: "b", checks: [] },
      ],
    });
    assert.match(problem(failed), /未取到探针报告 summary/u);
    const noHard = write("no-hard.json", {
      summary: { ...summary, checksTotal: 0, checksPass: 0 },
      scenarios: [
        { id: "a", checks: [] },
        { id: "b", checks: [] },
      ],
    });
    assert.match(problem(noHard), /未取到探针报告 summary/u);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── report.txt 渲染 ──
function stepResult(kind, arch, metrics, extra = {}) {
  const base = {
    domain: kind === "win97" ? 2 : 3,
    id: kind === "win97" ? "win97-diff" : "surface-host-matrix-w14a",
    title: kind === "win97" ? "97 导出全量逐函数对照" : "Surface 归属与 54 格宿主矩阵",
    kind,
    arch,
    ok: true,
    exitCode: 0,
    metrics,
    needsSamplePoint: kind === "win97",
    evidence: summaryText({ kind, metrics }),
  };
  const result = { ...base, ...extra };
  result.coverageGaps = stepCoverageGaps({ kind }, metrics, result.fixture);
  return result;
}

function buildSummary(
  results,
  requireFullCoverage,
  planScope = { only: null, planned: { x64: 22, arm64: 22 }, executed: { x64: 22, arm64: 22 } },
) {
  const archs = ["x64", "arm64"];
  const input = {
    rebuilt: "C:\\repo\\runtime\\cua-helper\\build\\Release\\ax_native.node",
    rebuiltIsRuntimeDefault: true,
    rebuiltMachine: "0x8664",
    rebuiltSha256: "a".repeat(64),
    orig: "C:\\official\\ax_native.node",
    origSha256: "b".repeat(64),
    electron: "C:\\host\\ZCode.exe",
    electronMachine: "0x8664",
    electronExplicit: true,
  };
  const coverage = collectCoverage(results);
  return {
    mode: "static+live",
    host: { platform: "win32", arch: "arm64", node: "24.0.0", electron: null },
    sessionId: 1,
    outDir: "C:\\out",
    archs,
    inputs: {
      x64: input,
      arm64: { ...input, rebuiltMachine: "0xaa64", electronMachine: "0xaa64" },
    },
    options: { requireFullCoverage, only: planScope?.only ?? null },
    staticChecks: [{ id: "pe-strict.x64", pass: true, detail: "23/23 checks" }],
    liveEnabled: true,
    liveResults: results,
    domains: aggregateDomains(results, archs),
    cleanup: [],
    coverage,
    planScope,
    fatal: [],
    pass: decidePass({
      staticPass: true,
      livePass: true,
      fatalCount: 0,
      coverageComplete: coverage.complete,
      requireFullCoverage,
    }),
  };
}

test("report.txt：探针只有 check 级 SKIPPED 时也标 ◐、写「N 项检查 SKIPPED」并计缺口（复核第 1 条）", () => {
  const results = [
    stepResult("win97", "x64", FULL),
    stepResult("win97", "arm64", FULL),
    stepResult("probe", "arm64", PROBE_PARTIAL),
  ];
  const report = renderReport(buildSummary(results, true));
  assert.match(report, /◐3\/4 场景·200\/200 checks·0 SKIPPED·1 项检查 SKIPPED/u);
  assert.match(report, /覆盖率: 不完整（1 项缺口）/u);
  assert.match(report, /⚠ \[arm64\] surface-host-matrix-w14a: 3\/4 场景通过，1 项检查 SKIPPED/u);
  assert.match(report, /总结论: FAIL   覆盖率 不完整（1 项缺口，--require-full-coverage 判失败）/u);
});

test("report.txt：记事本窗口未出现时 win97 行标 ◐ 并列出 fixture_missing 缺口（复核第 2 条）", () => {
  // x64 夹具正常 → ✓；arm64 记事本缺失 → ◐（导出级与用例级数字都「正常」，缺口只来自验收器自己的桌面查询）
  const results = [
    stepResult("win97", "x64", FULL),
    stepResult("win97", "arm64", FULL, { fixture: NOTEPAD_MISSING }),
    // 启动态步骤同样拉起这组夹具：诊断留档，但不计缺口（它不读采样点）
    stepResult(
      "startup-single",
      "arm64",
      {},
      { domain: 8, id: "startup-state-arm64-s1-official", fixture: NOTEPAD_MISSING },
    ),
  ];
  const report = renderReport(buildSummary(results, true));
  assert.match(
    report,
    /✓97\/97 MATCH·0 DIFF·0 SKIPPED·用例 515\/515\s+◐97\/97 MATCH·0 DIFF·0 SKIPPED·用例 515\/515/u,
  );
  assert.match(report, /⚠ \[arm64\] win97-diff: 夹具缺失（fixture_missing）：记事本窗口未出现/u);
  assert.doesNotMatch(report, /⚠ \[arm64\] startup-state-arm64-s1-official:/u);
  assert.match(report, /覆盖率: 不完整（1 项缺口）/u);
  assert.match(report, /总结论: FAIL/u);
});

test("--only 只跑子集：覆盖率行写明「仅覆盖已执行步骤 N/M」，不再读成 9 域完整（复核第 6 条）", () => {
  const scope = {
    only: "win97-diff",
    planned: { x64: 22, arm64: 22 },
    executed: { x64: 1, arm64: 1 },
  };
  const report = renderReport(
    buildSummary(
      [stepResult("win97", "x64", FULL), stepResult("win97", "arm64", FULL)],
      true,
      scope,
    ),
  );
  assert.match(
    report,
    /覆盖率: 完整（无 SKIPPED；--only 生效：仅覆盖已执行步骤 x64 1\/22、arm64 1\/22，未执行步骤不在本结论内）/u,
  );
  // 有缺口时范围注记同样带出
  const gapped = renderReport(
    buildSummary(
      [stepResult("win97", "x64", FULL), stepResult("win97", "arm64", RUN1_ARM64)],
      true,
      { ...scope, executed: { x64: 1, arm64: 1 } },
    ),
  );
  assert.match(
    gapped,
    /覆盖率: 不完整（1 项缺口；--only 生效：仅覆盖已执行步骤 x64 1\/22、arm64 1\/22，未执行步骤不在本结论内）/u,
  );
  // 计划内步骤全部执行（全量跑批，或 --only 恰好匹配了全部步骤）：无注记，既有文案不变
  assert.equal(
    coverageScopeNote({
      archs: ["x64", "arm64"],
      planScope: { only: null, planned: { x64: 22, arm64: 22 }, executed: { x64: 22, arm64: 22 } },
    }),
    "",
  );
  assert.equal(
    coverageScopeNote({
      archs: ["x64"],
      planScope: { only: "win97-diff", planned: { x64: 22 }, executed: { x64: 22 } },
    }),
    "",
  );
  // 未带 --only 但有计划内步骤没执行（编排中断）：同样写明范围
  assert.equal(
    coverageScopeNote({
      archs: ["x64"],
      planScope: { only: null, planned: { x64: 22 }, executed: { x64: 15 } },
    }),
    "；仅覆盖已执行步骤 x64 15/22（计划内步骤未全部执行）",
  );
  // 计划步数未知（旧 summary.json）：按 ? 显示，不吞掉注记
  assert.equal(
    coverageScopeNote({
      archs: ["x64"],
      planScope: { only: "x", planned: {}, executed: { x64: 3 } },
    }),
    "；--only 生效：仅覆盖已执行步骤 x64 3/?，未执行步骤不在本结论内",
  );
  assert.equal(coverageScopeNote({ archs: ["x64"], planScope: null }), "");
  assert.equal(coverageScopeNote({ archs: ["x64"] }), "");
});
