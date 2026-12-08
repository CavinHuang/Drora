// 回归（W12 验收口径收紧）：probe-win-capture-composite.mjs 的 S2 弹窗区像素判据。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.10 第 1–4 条。S1 并发抓图的判据在同目录
// probe-win-capture-composite-concurrent.node-test.mjs。
// 背景：§13.7 第 4 条把弹窗区占比由绝对 ≥ 0.2 改为相对阈值，当时未经独立复核，复核判「存疑」——整幅差异占比 ≤ 0.10
// 对弹窗区没有分辨力（弹窗只占画幅 2.9%–5.3%）；相对带的容差 max(0.05, 官方 × 0.6) 在官方占比 0.063–0.093 时由
// 0.05 下限主导，弹窗内变化像素少一半也能通过；官方复合截图未成功时静默跳过、场景仍记 PASS。
// 二次复核（独立复核）又指出：新增的弹窗矩形门禁通道容差 24 放过整块小幅合成偏差（我方按 90% 不透明度合成，
// 墨迹像素每通道差约 20，diffPx = 0），且像素度量不看 alpha。这里补上反例。
// 接管后的复审（规格 §13.11）指出：两侧都没有某种弹窗的场景记录时场景仍记 PASS、弹窗越过根窗左边缘时矩形
// 按未裁剪的宽高取样、贴片一致率先舍入成 3 位小数再比较。这三条反例在同目录
// probe-win-capture-composite-popup-review.node-test.mjs；合成夹具在同目录 probe-win-capture-composite-fixtures.mjs。
// 这里全部断言都走探针真实代码路径：合成图像编成 PNG、经探针自己的解码器与像素度量，进真实的 compare()。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CROSS_PATCH_MIN_RATIO00,
  CROSS_POPUP_DIFF_RATIO_LIMIT,
  CROSS_POPUP_MEAN_ABS_LIMIT,
  buildScenarios,
  crossSideImages,
  insideBand,
  insideLowerBound,
  isSkippedCheck,
  scenarioVerdict,
  summarizeScenarioRows,
} from "../native/reverse/probe-win-capture-composite.mjs";
import {
  KINDS,
  RECT,
  RECT_AREA,
  bothSides,
  bump,
  captureFail,
  captureOk,
  compositeAtOpacity,
  driftOutside,
  mapRectRgb,
  popupPatch,
  setRectAlpha,
  texture,
} from "./probe-win-capture-composite-fixtures.mjs";
import {
  coverageGaps,
  decidePass,
  extractMetrics,
  isProbeSkippedCheck,
  scanProbeSkippedChecks,
  summaryText,
} from "../tools/verify-win-alignment.mjs";

const s2 = buildScenarios({ fx: {}, tool: null, opTimeoutMs: 0, dump: false }).find(
  (s) => s.id === "S2-composite-popup",
);

const hardStatuses = (checks) =>
  checks.filter((c) => ["PASS", "FAIL", "OFFICIAL_BASELINE_VIOLATION"].includes(c.status));
const hardFailureIds = (checks) =>
  hardStatuses(checks)
    .filter((c) => c.status === "FAIL")
    .map((c) => c.id);
/** 以 prefix 开头的检查项恰好一行时返回它（多行 / 缺行都算测试失败）。 */
const findRow = (checks, prefix) => {
  const rows = checks.filter((c) => c.id.startsWith(prefix));
  assert.equal(rows.length, 1, `应恰好有一行以「${prefix}」开头，实际 ${rows.length} 行`);
  return rows[0];
};

const RECT_GATE = (kind) => `${kind}: 官方 vs 我方复合截图在弹窗矩形内逐像素一致`;
const MEAN_GATE = (kind) => `${kind}: 官方 vs 我方复合截图在弹窗矩形内的平均绝对差`;
const PATCH_GATE = (kind) => `${kind}: 官方 vs 我方的弹窗贴片 P 逐像素一致`;
const WHOLE_GATE = (kind) => `${kind}: 官方 vs 我方复合截图整幅差异占比 ≤ 0.10`;
const BAND = (kind) => `${kind}: 我方与官方的弹窗区基线差异占比之差`;
const VISIBLE = (kind) => `${kind}: 弹窗区相对无弹窗基线差异占比`;

test("S2 两侧像素相同：全部硬检查通过，三种弹窗各新增弹窗矩形门禁（像素计数 + 平均绝对差）与贴片门禁", () => {
  const { off, reb } = bothSides();
  assert.equal(
    off.kinds[0].metrics.insideDiffRatio,
    0.065,
    "贴片前 25 px 异或 0x80 → 弹窗区占比 25/384",
  );
  assert.equal(off.kinds[0].metrics.popupShareOfCanvas, 0.0556);
  const checks = s2.compare(off, reb);
  assert.deepEqual(hardFailureIds(checks), []);
  assert.equal(hardStatuses(checks).length, 45, "36 项既有硬检查 + 3 种弹窗 × 3 条跨侧门禁");
  assert.equal(checks.filter((c) => c.status === "INFO").length, 9);
  for (const kind of KINDS) {
    const rect = findRow(checks, RECT_GATE(kind));
    assert.equal(rect.status, "PASS");
    assert.deepEqual(rect.official, {
      rect: RECT,
      visibleRect: RECT,
      area: RECT_AREA,
      diffPx: 0,
      alphaDiffPx: 0,
      ratio: 0,
      tolerance: 2,
    });
    assert.equal(rect.limit, CROSS_POPUP_DIFF_RATIO_LIMIT);
    const mean = findRow(checks, MEAN_GATE(kind));
    assert.equal(mean.status, "PASS");
    assert.deepEqual(mean.rebuilt, { rect: RECT, meanAbsDiff: 0 });
    assert.equal(mean.limit, CROSS_POPUP_MEAN_ABS_LIMIT);
    const patch = findRow(checks, PATCH_GATE(kind));
    assert.equal(patch.status, "PASS");
    assert.deepEqual(patch.rebuilt, {
      size: [24, 16],
      best: { dx: 0, dy: 0, ratio: 1 },
      ratio00: 1,
      ratio00Exact: 1,
    });
    assert.equal(patch.limit, CROSS_PATCH_MIN_RATIO00);
  }
  assert.equal(scenarioVerdict(checks).status, "PASS");
  assert.deepEqual(
    Object.keys(checks.crossMetrics),
    KINDS,
    "跨侧实测值按弹窗挂在 checks.crossMetrics，供场景行落盘",
  );
});

test("S2 弹窗区大面积像素差：两侧都合成了但像素不同——整幅门禁看不见（≤ 0.10 通过），新门禁判失败", () => {
  const { off, reb } = bothSides(
    { contextMenu: { patch: (make) => make({ diffPx: RECT_AREA }) } },
    { contextMenu: { patch: (make) => make({ diffPx: RECT_AREA, mask: 0xc0 }) } },
  );
  const o = off.kinds[0];
  const r = reb.kinds[0];
  // 两侧各自看都「真实合成」：弹窗区占比都是 1，贴片与本侧复合逐像素对齐，两侧占比之差为 0
  assert.equal(o.metrics.insideDiffRatio, 1);
  assert.equal(r.metrics.insideDiffRatio, 1);
  assert.equal(o.metrics.patchAlign.ratio00, 1);
  assert.equal(r.metrics.patchAlign.ratio00, 1);
  const checks = s2.compare(off, reb);
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.equal(rect.status, "FAIL");
  assert.equal(rect.official.diffPx, RECT_AREA);
  assert.equal(rect.official.ratio, 1);
  const patch = findRow(checks, PATCH_GATE("contextMenu"));
  assert.equal(patch.status, "FAIL");
  assert.equal(patch.rebuilt.ratio00, 0);
  // 整幅差异只有 384 / 6912 ≈ 0.056：旧把关放行，正是复核指出的盲区
  const whole = findRow(checks, WHOLE_GATE("contextMenu"));
  assert.equal(whole.status, "PASS");
  assert.equal(whole.limit, 0.1);
  assert.deepEqual(whole.official, { diffPx: RECT_AREA, area: 96 * 72, ratio: 0.056 });
  assert.equal(findRow(checks, VISIBLE("contextMenu")).status, "PASS");
  assert.equal(findRow(checks, BAND("contextMenu")).status, "PASS");
  // 失败只来自三条跨侧像素门禁
  assert.deepEqual(hardFailureIds(checks), [
    RECT_GATE("contextMenu") + "：差异像素占比 ≤ 0.005（容差 2，含 alpha）",
    MEAN_GATE("contextMenu") + " ≤ 0.2（R/G/B/A 四通道）",
    PATCH_GATE("contextMenu") + "：(0,0) 是最佳偏移且一致率 ≥ 0.98（±2px 搜索，容差 2，含 alpha）",
  ]);
  assert.equal(scenarioVerdict(checks).status, "FAIL");
});

test("S2 不透明度合成偏差：我方弹窗区按 90% 合成（每通道差约 13）——容差 24 的整幅计数为 0，容差 2 的矩形门禁与平均绝对差门禁判失败", () => {
  // 复核反例：贴片 P 不变，只有复合截图 B 的弹窗区被混了 10% 基线。
  const { off, reb } = bothSides({}, { contextMenu: { composite: () => compositeAtOpacity(0.9) } });
  assert.equal(reb.kinds[0].metrics.patchAlign.ratio00, 0.935, "本侧贴片对齐 ≥ 0.9 照常放行");
  assert.equal(reb.kinds[0].metrics.insideDiffRatio, 0.065, "本侧占比与官方相同，占比带也放行");
  const checks = s2.compare(off, reb);
  const whole = findRow(checks, WHOLE_GATE("contextMenu"));
  assert.deepEqual(
    [whole.official.diffPx, whole.status],
    [0, "PASS"],
    "每通道差约 13 低于容差 24：旧口径（同一容差）下矩形内像素计数也是 0",
  );
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.deepEqual(
    [rect.official.diffPx, rect.official.alphaDiffPx, rect.official.ratio],
    [25, 0, 0.0651],
  );
  assert.equal(rect.status, "FAIL", "25 个墨迹像素每通道差 13 > 容差 2");
  const mean = findRow(checks, MEAN_GATE("contextMenu"));
  assert.ok(mean.rebuilt.meanAbsDiff > 0.5, `矩形内平均绝对差 ${mean.rebuilt.meanAbsDiff}`);
  assert.equal(mean.status, "FAIL");
  // 失败只来自两条复合截图门禁；贴片 P 没动，贴片门禁通过
  assert.deepEqual(hardFailureIds(checks), [rect.id, mean.id]);
  assert.equal(findRow(checks, PATCH_GATE("contextMenu")).status, "PASS");

  // 97% 合成：每通道差 4，像素计数同样判出。分辨力边界：墨迹对比度 128 时 2% 偏差（差 2.56 → 3）仍判出，
  // 1% 偏差（差 1.28 → 1）落在容差 2 之下，两条门禁都不判出——这是容差的定义，留给真机校准时参考。
  const faint = bothSides({}, { contextMenu: { composite: () => compositeAtOpacity(0.97) } });
  const faintRect = findRow(s2.compare(faint.off, faint.reb), RECT_GATE("contextMenu"));
  assert.deepEqual([faintRect.official.diffPx, faintRect.status], [25, "FAIL"]);
  const onePercent = bothSides({}, { contextMenu: { composite: () => compositeAtOpacity(0.99) } });
  const oneChecks = s2.compare(onePercent.off, onePercent.reb);
  const oneRect = findRow(oneChecks, RECT_GATE("contextMenu"));
  assert.deepEqual([oneRect.official.diffPx, oneRect.status], [0, "PASS"]);
  assert.equal(findRow(oneChecks, MEAN_GATE("contextMenu")).rebuilt.meanAbsDiff, 0.04883);
});

test("S2 alpha 不参与比较的盲区：我方弹窗区 / 贴片 alpha 置 0（RGB 不变）→ 四通道门禁判失败，既有 RGB 口径照常通过", () => {
  const { off, reb } = bothSides(
    {},
    {
      contextMenu: {
        composite: (make) => setRectAlpha(make(), 0),
        P: () => captureOk(setRectAlpha(popupPatch({ diffPx: 25 }), 0, [0, 0])),
      },
    },
  );
  assert.equal(reb.kinds[0].metrics.patchAlign.ratio00, 1, "本侧贴片对齐只比 RGB，看不见 alpha");
  const checks = s2.compare(off, reb);
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.deepEqual([rect.official.diffPx, rect.official.alphaDiffPx], [384, 384]);
  assert.equal(rect.status, "FAIL", "矩形门禁计入 alpha");
  assert.equal(findRow(checks, MEAN_GATE("contextMenu")).status, "FAIL");
  const patch = findRow(checks, PATCH_GATE("contextMenu"));
  assert.deepEqual([patch.rebuilt.ratio00, patch.status], [0, "FAIL"], "贴片门禁计入 alpha");
  assert.equal(
    findRow(checks, WHOLE_GATE("contextMenu")).status,
    "PASS",
    "整幅门禁沿用 HEAD 的 RGB 口径",
  );
  assert.equal(findRow(checks, "contextMenu: 合成弹窗区与单独抓取的弹窗逐像素对齐").status, "PASS");
  assert.deepEqual(hardFailureIds(checks), [
    rect.id,
    MEAN_GATE("contextMenu") + " ≤ 0.2（R/G/B/A 四通道）",
    patch.id,
  ]);
});

test("S2 平均绝对差门禁的阈值：矩形内每通道 +1（低于容差 2，像素计数为 0）判失败——像素计数对「很多像素各差一点」不敏感", () => {
  const plus1 = bothSides(
    {},
    { contextMenu: { composite: (make) => mapRectRgb(make(), (v) => (v < 255 ? v + 1 : v)) } },
  );
  const checks = s2.compare(plus1.off, plus1.reb);
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.deepEqual([rect.official.diffPx, rect.status], [0, "PASS"], "像素计数看不见");
  const mean = findRow(checks, MEAN_GATE("contextMenu"));
  assert.ok(mean.rebuilt.meanAbsDiff > 0.7, `矩形内平均绝对差 ${mean.rebuilt.meanAbsDiff}`);
  assert.equal(mean.limit, 0.2);
  assert.equal(mean.status, "FAIL");
  assert.deepEqual(hardFailureIds(checks), [mean.id]);
});

test("S2 阈值内的小噪声通过：弹窗矩形内 1 px 突变 + 矩形外 ±3 漂移 + 贴片 2 px 突变；矩形内 2 px 即越界", () => {
  // 突变打在矩形最后一行的像素上（不在贴片前 25 个已变化像素里），本侧占比随之从 25/384 变成 26/384。
  // 1 px 的情形用 −60（该像素三个通道都不回绕）：矩形内均值 180 / 1536 = 0.117，在平均绝对差门禁 0.2 之内。
  const spike = (image, n, delta) =>
    bump(image, RECT[0] + RECT[2] - n, RECT[1] + RECT[3] - 1, n, delta);
  const noisy = bothSides(
    {},
    {
      contextMenu: {
        composite: (make) => spike(driftOutside(make()), 1, -60),
        P: () => captureOk(bump(popupPatch({ diffPx: 25 }), 0, 0, 2, 100)),
      },
    },
  );
  const checks = s2.compare(noisy.off, noisy.reb);
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.equal(rect.official.diffPx, 1, "±3 漂移在矩形外，不进矩形内计数；只有 1 px 突变计入");
  assert.equal(rect.status, "PASS");
  assert.equal(
    findRow(checks, MEAN_GATE("contextMenu")).rebuilt.meanAbsDiff,
    0.11719,
    "1 px 突变 −60 的矩形内均值 180 / 1536，低于 0.2",
  );
  const patch = findRow(checks, PATCH_GATE("contextMenu"));
  assert.equal(patch.rebuilt.ratio00, 0.995);
  assert.equal(patch.status, "PASS");
  // 本侧占比随 1 px 突变变成 26/384 = 0.068，与新带宽 0.02 相容
  assert.equal(noisy.reb.kinds[0].metrics.insideDiffRatio, 0.068);
  assert.equal(findRow(checks, BAND("contextMenu")).status, "PASS");
  assert.deepEqual(hardFailureIds(checks), []);

  // 越界：矩形内 2 px 突变 = 2/384 = 0.0052 > 0.005
  const over = bothSides({}, { contextMenu: { composite: (make) => spike(make(), 2, -60) } });
  const overRect = findRow(s2.compare(over.off, over.reb), RECT_GATE("contextMenu"));
  assert.equal(overRect.official.diffPx, 2);
  assert.equal(overRect.official.ratio, 0.00521);
  assert.equal(overRect.status, "FAIL");
});

test("S2 贴片门禁的阈值：贴片 12/384 ≈ 3% 像素不同判失败（本侧贴片对齐的 ≥ 0.9 会放行）", () => {
  // 只动我方的贴片 P（复合截图不变）：我方 B 对我方 P 的一致率 372/384 = 0.969，本侧口径 ≥ 0.9 照常通过
  const drift = bothSides(
    {},
    { contextMenu: { P: () => captureOk(bump(popupPatch({ diffPx: 25 }), 0, 0, 12, 100)) } },
  );
  assert.equal(drift.reb.kinds[0].metrics.patchAlign.ratio00, 0.969);
  const checks = s2.compare(drift.off, drift.reb);
  assert.equal(findRow(checks, "contextMenu: 合成弹窗区与单独抓取的弹窗逐像素对齐").status, "PASS");
  const patch = findRow(checks, PATCH_GATE("contextMenu"));
  assert.equal(patch.rebuilt.ratio00, 0.969, "(0,0) 仍是最佳偏移，但一致率低于 0.98");
  assert.equal(patch.limit, 0.98);
  assert.equal(patch.status, "FAIL");
  assert.deepEqual(hardFailureIds(checks), [patch.id]);
});

test("S2 相对带收紧：我方占比 0.031 对官方 0.065——旧口径（≥ 0.03 且差 ≤ 0.05）放行，新带宽 0.02 判失败", () => {
  const { off, reb } = bothSides({}, { contextMenu: { patch: (make) => make({ diffPx: 12 }) } });
  const officialInside = off.kinds[0].metrics.insideDiffRatio;
  const rebuiltInside = reb.kinds[0].metrics.insideDiffRatio;
  assert.deepEqual([officialInside, rebuiltInside], [0.065, 0.031]);
  assert.ok(
    rebuiltInside >= 0.03 && Math.abs(officialInside - rebuiltInside) <= 0.05,
    "旧口径（≥ 0.03 且差 ≤ max(0.05, 官方 × 0.6)）下这两个值都通过",
  );
  const checks = s2.compare(off, reb);
  const band = findRow(checks, BAND("contextMenu"));
  assert.equal(band.status, "FAIL");
  assert.equal(band.limit, 0.02);
  assert.deepEqual([band.lower, band.upper], [0.045, 0.085]);
  assert.equal(
    findRow(checks, VISIBLE("contextMenu")).status,
    "PASS",
    "下限 max(0.02, 0.3 × 0.065) = 0.02，0.031 仍满足",
  );
  assert.equal(
    findRow(checks, "contextMenu: [历史阈值留痕]").status,
    "INFO",
    "旧绝对阈值 ≥ 0.2 保留为 INFO",
  );
  // 弹窗内少了 13 个变化像素，跨侧像素门禁同样判出
  assert.equal(findRow(checks, RECT_GATE("contextMenu")).official.diffPx, 13);
});

test("insideBand / insideLowerBound：24 份报告的全部实测值在带内，越界值判出", () => {
  for (const [o, r] of [
    [0.065, 0.065],
    [0.092, 0.092],
    [0.093, 0.092],
    [0.063, 0.063],
    [0.15, 0.15],
  ]) {
    assert.equal(insideBand(o, r).ok, true, `${o} / ${r}`);
  }
  assert.deepEqual(insideBand(0.093, 0.092), {
    tolerance: 0.028,
    delta: 0.001,
    lower: 0.065,
    upper: 0.121,
    ok: true,
  });
  assert.deepEqual(insideBand(0.15, 0.15), {
    tolerance: 0.045,
    delta: 0,
    lower: 0.105,
    upper: 0.195,
    ok: true,
  });
  assert.equal(insideBand(0.065, 0.03).ok, false);
  assert.equal(insideBand(0.065, 0.09).ok, false, "上侧同样以官方为基准：0.065 + 0.02 = 0.085");
  assert.equal(
    insideBand(0.15, 0.1).ok,
    false,
    "官方 0.15 时 0.05 的旧容差会放行，新带 0.045 判出",
  );
  assert.equal(insideBand(0.15, 0.106).ok, true);
  assert.equal(insideBand(null, 0.065).ok, false, "官方占比不可得时不放行");
  assert.equal(insideLowerBound(0.065), 0.02);
  assert.equal(insideLowerBound(null), 0.02);
});

test("S2 官方复合截图未成功：显式 SKIPPED 行、场景 PARTIAL、验收器计覆盖缺口（不再静默记 PASS）", () => {
  const failed = bothSides(
    { contextMenu: { B: () => captureFail("busy") } },
    { contextMenu: { B: () => captureFail("busy") } },
  );
  const checks = s2.compare(failed.off, failed.reb);
  const skipped = checks.filter(isSkippedCheck);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].id, "contextMenu: 官方复合截图未成功（busy），像素合成断言未执行");
  assert.equal(skipped[0].status, "SKIPPED");
  assert.ok(skipped[0].note.startsWith("SKIPPED: 官方复合截图未成功"));
  assert.equal(skipped[0].kind, "info", "不是硬检查：不计入 checksTotal");
  assert.ok(isProbeSkippedCheck(skipped[0]), "验收器的明细扫描按 status SKIPPED 识别");
  // 该弹窗的像素断言整体没有发生：没有 B.ok / 矩形门禁 / 贴片门禁 / 整幅门禁行
  for (const prefix of [
    "B.ok 且 captured",
    "弹窗矩形内逐像素一致",
    "弹窗矩形内的平均绝对差",
    "贴片 P 逐像素一致",
    "整幅差异占比",
    "弹窗区相对无弹窗基线",
  ]) {
    assert.equal(
      checks.some((c) => c.id.startsWith(`contextMenu: ${prefix}`)),
      false,
      prefix,
    );
  }
  const verdict = scenarioVerdict(checks);
  assert.equal(verdict.status, "PARTIAL", "有检查项未执行的场景不得记 PASS");
  assert.equal(verdict.skippedChecks, 1);
  assert.deepEqual(hardFailureIds(checks), []);

  // 汇总 → 验收器：extractMetrics / coverageGaps / --require-full-coverage
  const rows = [
    {
      id: "S7-status-probe",
      status: "PASS",
      skippedChecks: 0,
      checks: [{ id: "x", status: "PASS" }],
    },
    {
      id: "S2-composite-popup",
      status: verdict.status,
      reason: verdict.reason,
      skippedChecks: verdict.skippedChecks,
      checks,
    },
  ];
  const summary = summarizeScenarioRows(rows, { mode: "diff" });
  assert.equal(summary.pass, 1);
  assert.equal(summary.partial, 1);
  assert.equal(summary.skipped, 0, "场景级 SKIPPED 仍为 0——旧验收口径漏计的正是这种形态");
  assert.equal(summary.skippedChecks, 1);
  assert.deepEqual(summary.skippedCheckIds, [
    "S2-composite-popup: contextMenu: 官方复合截图未成功（busy），像素合成断言未执行",
  ]);
  assert.equal(summary.aligned, true, "未验证不是失败：探针退出码语义不变");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w12-criteria-"));
  try {
    const report = path.join(dir, "capture-composite-w12.json");
    fs.writeFileSync(report, JSON.stringify({ summary, scenarios: rows }));
    const { metrics } = extractMetrics({ kind: "probe", report }, { stdout: "", stderr: "" });
    assert.equal(metrics.skippedChecks, 1);
    assert.equal(metrics.pass, 1);
    assert.equal(metrics.scenarioRows, metrics.scenarios);
    const gaps = coverageGaps({ kind: "probe", metrics });
    assert.equal(gaps.length, 1);
    assert.match(
      gaps[0],
      /1\/2 场景通过，1 项检查 SKIPPED（夹具未成立而未执行的断言：S2-composite-popup: contextMenu: 官方复合截图未成功/u,
    );
    assert.match(summaryText({ kind: "probe", metrics }), /·1 项检查 SKIPPED$/u);
    assert.equal(
      decidePass({
        staticPass: true,
        livePass: true,
        fatalCount: 0,
        coverageComplete: false,
        requireFullCoverage: true,
      }),
      false,
    );
    // 不带该开关：缺口只标注、不改结论（探针对 PARTIAL 仍退出 0）。所以收官验收命令必须带 --require-full-coverage。
    assert.equal(
      decidePass({
        staticPass: true,
        livePass: true,
        fatalCount: 0,
        coverageComplete: false,
        requireFullCoverage: false,
      }),
      true,
    );
    assert.equal(scanProbeSkippedChecks(JSON.parse(fs.readFileSync(report, "utf8"))).count, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("S2 贴片 P 未成功 / 弹窗夹具两侧都打不开：同样显式 SKIPPED，不静默消失", () => {
  const noPatch = bothSides(
    { contextMenu: { P: () => captureFail("invalid_target") } },
    { contextMenu: { P: () => captureFail("invalid_target") } },
  );
  const checks = s2.compare(noPatch.off, noPatch.reb);
  const skipped = checks.filter(isSkippedCheck);
  assert.equal(skipped.length, 1);
  assert.equal(
    skipped[0].id,
    "contextMenu: 贴片 P 未成功抓取（官方 invalid_target / 我方 invalid_target），本侧贴片对齐与跨侧贴片门禁未执行",
  );
  assert.equal(skipped[0].status, "SKIPPED");
  assert.equal(
    checks.some((c) => c.id.startsWith(PATCH_GATE("contextMenu"))),
    false,
    "没有贴片就不做跨侧贴片门禁",
  );
  assert.equal(findRow(checks, RECT_GATE("contextMenu")).status, "PASS", "复合截图的门禁照常执行");
  assert.equal(scenarioVerdict(checks).status, "PARTIAL");
  assert.deepEqual(hardFailureIds(checks), []);

  const noFixture = bothSides(
    { altFMenu: { setupFailed: "popup-not-found" } },
    { altFMenu: { setupFailed: "popup-not-found" } },
  );
  const fixtureChecks = s2.compare(noFixture.off, noFixture.reb);
  const fixtureSkipped = fixtureChecks.filter(isSkippedCheck);
  assert.equal(fixtureSkipped.length, 1);
  assert.equal(fixtureSkipped[0].id, "altFMenu: 两侧都未能打开弹窗夹具，未验证");
  assert.equal(fixtureSkipped[0].status, "SKIPPED");
  assert.equal(scenarioVerdict(fixtureChecks).status, "PARTIAL");
  assert.deepEqual(hardFailureIds(fixtureChecks), []);
});

test("S2 跨侧门禁的失败分支：我方像素不可得 / 两侧画幅不同 → FAIL；官方像素不可解码 → SKIPPED", () => {
  const corrupt = (entry) => ({ ...entry, pngB64: "not-a-png" });
  const oursBroken = bothSides({}, { contextMenu: { mutate: (k) => void (k.B = corrupt(k.B)) } });
  const brokenChecks = s2.compare(oursBroken.off, oursBroken.reb);
  const brokenRow = findRow(brokenChecks, RECT_GATE("contextMenu"));
  assert.equal(brokenRow.status, "FAIL");
  assert.equal(brokenRow.official.state, "undecodable");
  assert.equal(brokenRow.note, "我方复合截图像素不可得，无法逐像素比较");
  const brokenMean = findRow(brokenChecks, MEAN_GATE("contextMenu"));
  assert.deepEqual(
    [brokenMean.status, brokenMean.note],
    ["FAIL", brokenRow.note],
    "平均绝对差门禁随矩形门禁同判",
  );

  const sizeDiff = bothSides(
    {},
    {
      contextMenu: {
        composite: () => ({ width: 96, height: 73, rgba: new Uint8Array(96 * 73 * 4) }),
        P: () => captureFail("invalid_target"),
      },
    },
  );
  const sizeRow = findRow(s2.compare(sizeDiff.off, sizeDiff.reb), RECT_GATE("contextMenu"));
  assert.equal(sizeRow.status, "FAIL");
  assert.equal(sizeRow.official.state, "size_mismatch");
  assert.match(sizeRow.note, /两侧画幅尺寸不同（官方 96×72 \/ 我方 96×73）/u);

  const officialBroken = bothSides({ contextMenu: { mutate: (k) => void (k.B = corrupt(k.B)) } });
  const officialChecks = s2.compare(officialBroken.off, officialBroken.reb);
  const officialRow = findRow(officialChecks, RECT_GATE("contextMenu"));
  assert.equal(officialRow.status, "SKIPPED");
  assert.ok(isSkippedCheck(officialRow));
  assert.equal(findRow(officialChecks, MEAN_GATE("contextMenu")).status, "SKIPPED");
  assert.equal(scenarioVerdict(officialChecks).status, "PARTIAL");
  assert.equal(
    scenarioVerdict(officialChecks).skippedChecks,
    2,
    "像素计数与平均绝对差两条门禁都未执行",
  );
  // 官方像素不可得只影响复合截图的门禁：同一弹窗的贴片门禁照常执行
  assert.equal(findRow(officialChecks, PATCH_GATE("contextMenu")).status, "PASS");
});

test("crossSideImages（已解码像素层）：两侧弹窗矩形不同 / 画幅尺寸不同 → 不比较；无像素 → undecodable", () => {
  const canvas = texture(64, 48);
  const patch = texture(16, 12);
  const same = {
    bo: canvas,
    br: canvas,
    po: patch,
    pr: patch,
    rectO: [10, 8, 16, 12],
    rectR: [10, 8, 16, 12],
  };
  assert.equal(crossSideImages(same).b.state, "ok");
  assert.equal(crossSideImages({ ...same, rectR: [11, 8, 16, 12] }).b.state, "rect_mismatch");
  assert.equal(crossSideImages({ ...same, br: { ...canvas, width: 65 } }).b.state, "size_mismatch");
  assert.deepEqual(crossSideImages({ ...same, bo: null }).b, {
    state: "undecodable",
    side: "official",
  });
  assert.deepEqual(crossSideImages({ ...same, po: null, pr: null }).p, {
    state: "undecodable",
    side: "both",
  });
  assert.deepEqual(
    crossSideImages({ ...same, pr: { ...patch, width: 15 } }).p.state,
    "size_mismatch",
  );
});
