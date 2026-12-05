// 回归（W17 第 2 轮真机终验缺陷 2）：verify-win-alignment 的覆盖率口径。
// 背景：验收器已把 win97 报告的 summary.casesSkipped 读进 metrics，但覆盖缺口只判导出级 skipped > 0。
// 终验 run1 的 arm64 实际 casesExecuted 503/515、casesSkipped 12、stepsSkipped 57，报告却写「覆盖率完整」，
// --require-full-coverage 也没有拦住。这里钉住：
//   1) win97 的用例级或步级 SKIPPED 任一大于 0 → 必须出现覆盖缺口，并写明已执行用例数与跳过原因分类；
//      喂入 0 → 必须无缺口；
//   2) 验收表文案带「用例 已执行/总数」；
//   3) --require-full-coverage 下缺口判失败；不带时结论不变、只在 coverage 上如实标不完整。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.8 第 2 条。
// 补验独立复核追加的口径（探针 check 级 SKIPPED、记事本窗口缺失、缺执行汇总字段 fail-closed、--only 范围注记）
// 在 verify-win-alignment-coverage-review.node-test.mjs（规格 §13.9）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  coverageGaps,
  collectCoverage,
  decidePass,
  extractMetrics,
  summaryText,
  win97SkippedByReason,
  stepCoverageGaps,
  renderReport,
  aggregateDomains,
} from "../tools/verify-win-alignment.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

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

// 两条恒定跳过用例补齐之前（W16 起每一轮）的数字
const TWO_NEVER_RUN = {
  ...FULL,
  casesExecuted: 513,
  casesSkipped: 2,
  stepsExecuted: 942,
  stepsSkipped: 2,
  skippedByReason: { occluded: 0, notepad: 0, livefact: 0, dyn: 2, other: 0 },
};

test("win97 用例级 SKIPPED > 0：必须出现覆盖缺口，写明已执行用例数与跳过原因分类", () => {
  const gaps = coverageGaps({ kind: "win97", metrics: RUN1_ARM64 });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /win97 用例级 SKIPPED 12\/515/u);
  assert.match(gaps[0], /已执行 503/u);
  assert.match(
    gaps[0],
    /真实元素夹具不成立 10 \/ 记事本窗口缺失 0 \/ 桌面事实不可得 0 \/ 动态实参不可得 2 \/ 其它 0/u,
  );
  assert.match(gaps[0], /步级 SKIPPED 57\/944/u);
});

test("win97 仅两条用例被跳过（补齐前的常态）：同样计入缺口，不再报覆盖率完整", () => {
  const gaps = coverageGaps({ kind: "win97", metrics: TWO_NEVER_RUN });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /用例级 SKIPPED 2\/515（已执行 513/u);
});

test("win97 仅步级 SKIPPED > 0（用例级为 0）：计入缺口", () => {
  const gaps = coverageGaps({
    kind: "win97",
    metrics: { ...FULL, stepsExecuted: 941, stepsSkipped: 3 },
  });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /步级 SKIPPED 3\/944（已执行 941）/u);
  assert.doesNotMatch(gaps[0], /用例级/u);
});

test("win97 用例级与步级 SKIPPED 均为 0：无缺口", () => {
  assert.deepEqual(coverageGaps({ kind: "win97", metrics: FULL }), []);
});

test("win97 导出级 skipped > 0 的既有规则保留，且与用例级缺口并存", () => {
  const gaps = coverageGaps({ kind: "win97", metrics: { ...RUN1_ARM64, skipped: 3 } });
  assert.equal(gaps.length, 2);
  assert.match(gaps[0], /97\/97 MATCH，3 个导出两侧同跳过/u);
  assert.match(gaps[1], /用例级 SKIPPED 12\/515/u);
});

test("夹具就位后采样点仍被遮挡：另记 fixture_occluded 缺口；声明不依赖采样点的步骤不记", () => {
  const fixture = {
    occluded: true,
    point: [2017, 1685],
    raised: 4,
    method: "topmost-roundtrip",
    top: { cls: "CabinetWClass", pid: 11760, exe: "explorer.exe" },
    occluders: [
      {
        cls: "CabinetWClass",
        pid: 11760,
        exe: "explorer.exe",
        topmost: false,
        fixtureExplorer: true,
      },
    ],
  };
  const gaps = coverageGaps({ kind: "win97", metrics: RUN1_ARM64, fixture });
  assert.equal(gaps.length, 2);
  assert.match(gaps[1], /夹具前置不成立（fixture_occluded）：记事本采样点 \(2017,1685\) 被遮挡/u);
  assert.match(gaps[1], /CabinetWClass（pid 11760，explorer.exe）/u);
  assert.match(gaps[1], /topmost-roundtrip）4 次后复核未通过/u);
  // 启动态等不读采样点的步骤：诊断可留档，但不计缺口
  assert.deepEqual(
    coverageGaps({ kind: "win97", metrics: FULL, fixture, needsSamplePoint: false }),
    [],
  );
  // 诊断为 null（未遮挡）：不产生缺口
  assert.deepEqual(coverageGaps({ kind: "win97", metrics: FULL, fixture: null }), []);
});

test("extractMetrics：从落盘 win97 报告取出用例级 / 步级执行数与跳过原因分类", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w17-coverage-"));
  const report = path.join(dir, "win97-diff.json");
  const skipped = (reason) => ({ label: "x", skipped: true, reason });
  fs.writeFileSync(
    report,
    JSON.stringify({
      summary: {
        total: 97,
        match: 97,
        diff: 0,
        skipped: 0,
        cases: 515,
        casesExecuted: 503,
        casesSkipped: 12,
        steps: 944,
        stepsExecuted: 887,
        stepsSkipped: 57,
      },
      functions: [
        {
          name: "enumerateSurfacesForFrame",
          cases: [
            { label: "a", skipped: false },
            skipped("both_skipped (dyn_unavailable:explorerPid(unknown $dyn: explorerPid))"),
            skipped("fixture_unavailable:occluded(ownerPid=1,role=Edit,notepadPid=2)"),
          ],
        },
        {
          name: "setFocused",
          cases: [
            skipped("fixture_unavailable:real-element | real-element"),
            skipped("live_fact_unavailable:frameHostWindow"),
            skipped("something else"),
          ],
        },
      ],
    }),
  );
  try {
    const { metrics } = extractMetrics({ kind: "win97", report }, { stdout: "", stderr: "" });
    assert.equal(metrics.casesExecuted, 503);
    assert.equal(metrics.casesSkipped, 12);
    assert.equal(metrics.casesTotal, 515);
    assert.equal(metrics.stepsTotal, 944);
    assert.equal(metrics.stepsExecuted, 887);
    assert.equal(metrics.stepsSkipped, 57);
    assert.deepEqual(metrics.skippedByReason, {
      occluded: 2,
      notepad: 0,
      livefact: 1,
      dyn: 1,
      other: 1,
    });
    assert.deepEqual(win97SkippedByReason(null), {
      occluded: 0,
      notepad: 0,
      livefact: 0,
      dyn: 0,
      other: 0,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("验收表 win97 行写明「用例 已执行/总数」与跳过数", () => {
  assert.equal(
    summaryText({ kind: "win97", metrics: FULL }),
    "97/97 MATCH·0 DIFF·0 SKIPPED·用例 515/515",
  );
  assert.equal(
    summaryText({ kind: "win97", metrics: RUN1_ARM64 }),
    "97/97 MATCH·0 DIFF·0 SKIPPED·用例 503/515（跳过 12）（步跳过 57）",
  );
  // 旧报告（无 cases 字段）：不凭空显示用例数，并写明没有执行汇总（不能显示得像全部执行；复核第 3 条）
  assert.equal(
    summaryText({ kind: "win97", metrics: { match: 97, total: 97, diff: 0, skipped: 0 } }),
    "97/97 MATCH·0 DIFF·0 SKIPPED·无执行汇总",
  );
});

test("collectCoverage：任一步骤留下缺口即不完整", () => {
  const gapText = coverageGaps({ kind: "win97", metrics: RUN1_ARM64 });
  const bad = collectCoverage([
    { arch: "x64", id: "win97-diff", coverageGaps: [] },
    { arch: "arm64", id: "win97-diff", coverageGaps: gapText },
  ]);
  assert.equal(bad.complete, false);
  assert.deepEqual(bad.gaps, [{ arch: "arm64", id: "win97-diff", text: gapText[0] }]);
  assert.deepEqual(collectCoverage([{ arch: "x64", id: "win97-diff", coverageGaps: [] }]), {
    complete: true,
    gaps: [],
  });
});

test("--require-full-coverage：缺口判失败；不带时结论不变、只标覆盖不完整", () => {
  const base = { staticPass: true, livePass: true, fatalCount: 0 };
  assert.equal(decidePass({ ...base, coverageComplete: true, requireFullCoverage: true }), true);
  assert.equal(decidePass({ ...base, coverageComplete: false, requireFullCoverage: true }), false);
  assert.equal(decidePass({ ...base, coverageComplete: false, requireFullCoverage: false }), true);
  // 覆盖完整不能抵消静态 / 真机域失败或致命错误
  assert.equal(
    decidePass({ ...base, staticPass: false, coverageComplete: true, requireFullCoverage: false }),
    false,
  );
  assert.equal(
    decidePass({ ...base, livePass: false, coverageComplete: true, requireFullCoverage: false }),
    false,
  );
  assert.equal(
    decidePass({ ...base, fatalCount: 1, coverageComplete: true, requireFullCoverage: false }),
    false,
  );
});

test("stepCoverageGaps（executeStep 的实际调用路径）：夹具遮挡诊断只对读采样点的 win97 计缺口，启动态步骤不记", () => {
  const fixture = {
    occluded: true,
    point: [2017, 1685],
    raised: 4,
    method: "topmost-roundtrip",
    top: { cls: "CabinetWClass", pid: 1632, exe: "explorer.exe" },
    occluders: [
      {
        cls: "CabinetWClass",
        pid: 1632,
        exe: "explorer.exe",
        topmost: false,
        fixtureExplorer: true,
      },
    ],
  };
  // 终验 run2 的 x64 域 8 启动态步骤出现过同类告警：启动态采集不读采样点，不能因此计缺口、让 --require-full-coverage 判失败
  assert.deepEqual(stepCoverageGaps({ kind: "startup-single" }, FULL, fixture), []);
  const gaps = stepCoverageGaps({ kind: "win97" }, FULL, fixture);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /夹具前置不成立（fixture_occluded）：记事本采样点 \(2017,1685\) 被遮挡/u);
  // report.txt 的缺口行必须自带遮挡者（它不经过「段前处理」控制台日志）
  assert.match(gaps[0], /遮挡者栈 CabinetWClass（pid 1632，explorer.exe，夹具资源管理器窗口）/u);
});

// ── report.txt 渲染：只读报告的人必须看到「执行了多少条用例」与「覆盖率不完整」 ──
function win97Result(arch, metrics) {
  return {
    domain: 2,
    id: "win97-diff",
    title: "97 导出全量逐函数对照",
    kind: "win97",
    arch,
    ok: true,
    exitCode: 0,
    metrics,
    coverageGaps: coverageGaps({ kind: "win97", metrics }),
    needsSamplePoint: true,
    evidence: summaryText({ kind: "win97", metrics }),
  };
}

function buildSummary(results, requireFullCoverage) {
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
    options: { requireFullCoverage },
    staticChecks: [{ id: "pe-strict.x64", pass: true, detail: "23/23 checks" }],
    liveEnabled: true,
    liveResults: results,
    domains: aggregateDomains(results, archs),
    cleanup: [],
    coverage,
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

test("report.txt：用例未全部执行时写明「用例 已执行/总数」、覆盖率不完整与逐条缺口；结论行带出覆盖状态", () => {
  // 终验 run1 的真实形态：x64 513/515、arm64 503/515，导出级都是 97/97 MATCH
  const results = [win97Result("x64", TWO_NEVER_RUN), win97Result("arm64", RUN1_ARM64)];
  const report = renderReport(buildSummary(results, false));
  assert.match(report, /◐97\/97 MATCH·0 DIFF·0 SKIPPED·用例 513\/515（跳过 2）/u);
  assert.match(report, /◐97\/97 MATCH·0 DIFF·0 SKIPPED·用例 503\/515（跳过 12）（步跳过 57）/u);
  assert.match(report, /覆盖率: 不完整（2 项缺口）/u);
  assert.match(
    report,
    /⚠ \[arm64\] win97-diff: win97 用例级 SKIPPED 12\/515（已执行 503：真实元素夹具不成立 10/u,
  );
  assert.match(report, /⚠ \[x64\] win97-diff: win97 用例级 SKIPPED 2\/515（已执行 513/u);
  // 不带 --require-full-coverage：结论仍是 PASS，但结论行必须带出覆盖状态
  assert.match(
    report,
    /总结论: PASS   覆盖率 不完整（2 项缺口，未要求完整：仅标注）   静态 1\/1 通过/u,
  );
  // 带 --require-full-coverage：判 FAIL，并在结论行说明原因
  assert.match(
    renderReport(buildSummary(results, true)),
    /总结论: FAIL   覆盖率 不完整（2 项缺口，--require-full-coverage 判失败）   静态 1\/1 通过/u,
  );
});

test("report.txt：用例全部执行并匹配时才是 ✓ 与「覆盖率: 完整」，结论行不带覆盖注记", () => {
  const results = [win97Result("x64", FULL), win97Result("arm64", FULL)];
  const report = renderReport(buildSummary(results, true));
  assert.match(report, /✓97\/97 MATCH·0 DIFF·0 SKIPPED·用例 515\/515/u);
  assert.match(report, /覆盖率: 完整（无 SKIPPED）/u);
  assert.doesNotMatch(report, /覆盖率 不完整/u);
  assert.match(report, /总结论: PASS   静态 1\/1 通过/u);
});

test("topcheck 遮挡者栈的序列化必须带 -Depth（Windows PowerShell 5.1 缺省深度 2 会把第三层的 rect 数组压成字符串）", () => {
  // occluders 是「数组 → 哈希表 → rect 数组」三层；实测 5.1 缺省输出 "rect":"1 2 3 4"，验收器侧拿不到矩形。
  // DESKTOP_PS 是字符串里的 PowerShell，无法在本机执行，这里钉住源码里的显式深度。
  const source = fs.readFileSync(
    path.join(HERE, "..", "tools", "verify-win-alignment.mjs"),
    "utf8",
  );
  assert.match(source, /ConvertTo-Json -Compress -Depth 6 -InputObject \$result/u);
});
