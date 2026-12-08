// 回归（W12 验收口径的接管复审修正）：probe-win-capture-composite.mjs 的 S2 判定在独立复核后补的三条反例。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.11 第 1、2、4 条。合成夹具在同目录
// probe-win-capture-composite-fixtures.mjs；其余 S2 用例在 probe-win-capture-composite-popup.node-test.mjs
// （用例与夹具拆开是因为仓库单文件 800 行的 lint 上限）。
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildScenarios,
  compositeMetrics,
  crossSideImages,
  isSkippedCheck,
  rectArea,
  scenarioVerdict,
  summarizeScenarioRows,
} from "../native/reverse/probe-win-capture-composite.mjs";
import { decidePass } from "../tools/verify-win-alignment.mjs";
import {
  KINDS,
  PID,
  ROOT_HWND,
  base,
  bothSides,
  buildSide,
  bump,
  captureOk,
  px,
  texture,
} from "./probe-win-capture-composite-fixtures.mjs";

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

test("S2 场景记录缺失（接管复审反例）：两侧都没有记录 → 显式 SKIPPED、场景 PARTIAL；只有一侧没有 → 该侧判出并记 SKIPPED", () => {
  // 两侧三种弹窗的记录全部缺失：原先每种写一行 checkEqual(false, false)，场景得 6 PASS / 0 SKIPPED
  const absent = bothSides();
  for (const side of [absent.off, absent.reb]) side.kinds = [];
  const checks = s2.compare(absent.off, absent.reb);
  assert.equal(hardStatuses(checks).length, 3, "只剩 A / C0 结构与 A.ok 三行硬检查");
  const skipped = checks.filter(isSkippedCheck);
  assert.deepEqual(
    skipped.map((c) => c.id),
    KINDS.map((kind) => `${kind}: 两侧都没有场景记录，未验证`),
  );
  assert.ok(skipped[0].note.startsWith("SKIPPED: 两侧的 S2 结果里都没有 contextMenu 的记录"));
  const verdict = scenarioVerdict(checks);
  assert.deepEqual([verdict.status, verdict.skippedChecks], ["PARTIAL", 3]);

  // 汇总 → 验收器：3 项缺口；--require-full-coverage 判失败
  const summary = summarizeScenarioRows(
    [
      {
        id: "S2-composite-popup",
        status: verdict.status,
        reason: verdict.reason,
        skippedChecks: verdict.skippedChecks,
        checks,
      },
    ],
    { mode: "diff" },
  );
  assert.deepEqual([summary.pass, summary.partial, summary.skippedChecks], [0, 1, 3]);
  assert.deepEqual(
    summary.skippedCheckIds,
    KINDS.map((kind) => `S2-composite-popup: ${kind}: 两侧都没有场景记录，未验证`),
  );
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

  const RECORD = (kind) => `${kind}: 两侧都有该种弹窗的场景记录`;
  const rowsOf = (list, id, status) => list.filter((c) => c.id === id && c.status === status);

  // 我方缺一种弹窗的记录、官方有：我方判 FAIL（两侧结果不同的真实差异）
  const oursMissing = bothSides();
  oursMissing.reb.kinds = oursMissing.reb.kinds.filter((k) => k.kind !== "altFMenu");
  const oursChecks = s2.compare(oursMissing.off, oursMissing.reb);
  const oursRecord = rowsOf(oursChecks, RECORD("altFMenu"), "FAIL");
  assert.equal(oursRecord.length, 1);
  assert.equal(oursRecord[0].side, "rebuilt");
  assert.deepEqual([oursRecord[0].official, oursRecord[0].rebuilt], [true, false]);
  assert.ok(
    isSkippedCheck(findRow(oursChecks, "altFMenu: 一侧没有场景记录，未验证")),
    "该种弹窗的跨侧断言没有执行，另记一行 SKIPPED",
  );
  assert.equal(
    oursChecks.some((c) => c.id.startsWith(RECT_GATE("altFMenu"))),
    false,
    "没有记录就不做该种弹窗的跨侧门禁",
  );
  assert.equal(scenarioVerdict(oursChecks).status, "FAIL");

  // 官方缺、我方有：官方记基线违反；跨侧断言同样没有执行，必须记 SKIPPED，场景才是 PARTIAL 而不是 PASS
  const officialMissing = bothSides();
  officialMissing.off.kinds = officialMissing.off.kinds.filter((k) => k.kind !== "findDialog");
  const officialChecks = s2.compare(officialMissing.off, officialMissing.reb);
  const officialRecord = rowsOf(
    officialChecks,
    RECORD("findDialog"),
    "OFFICIAL_BASELINE_VIOLATION",
  );
  assert.equal(officialRecord.length, 1);
  assert.equal(officialRecord[0].side, "official");
  assert.deepEqual([officialRecord[0].official, officialRecord[0].rebuilt], [false, true]);
  assert.ok(isSkippedCheck(findRow(officialChecks, "findDialog: 一侧没有场景记录，未验证")));
  assert.deepEqual(hardFailureIds(officialChecks), []);
  assert.deepEqual(
    [scenarioVerdict(officialChecks).status, scenarioVerdict(officialChecks).skippedChecks],
    ["PARTIAL", 1],
  );
});

// ── 弹窗越过根窗左边缘：弹窗 [92, 104, 16, 12] 相对根窗 [100, 100, 96, 72] 的矩形是 [-8, 4, 16, 12]，可见部分 8×12 ──
const EDGE_POPUP = [92, 104, 16, 12];
const EDGE_RECT = [-8, 4, 16, 12];
const edgePatch = () => {
  const patch = { width: 16, height: 12, rgba: new Uint8Array(16 * 12 * 4) };
  // 贴片列 8–15 是弹窗落在根窗内的部分：照抄基线，首行 4 个像素异或 0x80 当墨迹；列 0–7 在根窗外，取任意纹理
  const offCanvas = texture(16, 12);
  for (let y = 0; y < 12; y += 1)
    for (let x = 0; x < 16; x += 1) {
      const dst = (y * 16 + x) * 4;
      if (x < 8) {
        patch.rgba.set(offCanvas.rgba.subarray(px(offCanvas, x, y), px(offCanvas, x, y) + 4), dst);
        continue;
      }
      const src = px(base, x - 8, 4 + y);
      patch.rgba.set(base.rgba.subarray(src, src + 4), dst);
      if (y === 0 && x < 12) {
        patch.rgba[dst] ^= 0x80;
        patch.rgba[dst + 1] ^= 0x80;
        patch.rgba[dst + 2] ^= 0x80;
      }
    }
  return patch;
};
const edgeComposite = (patch) => {
  const out = { width: 96, height: 72, rgba: new Uint8Array(base.rgba) };
  for (let y = 0; y < 12; y += 1)
    for (let x = 0; x < 8; x += 1) {
      const src = (y * 16 + (x + 8)) * 4;
      out.rgba.set(patch.rgba.subarray(src, src + 4), px(out, x, 4 + y));
    }
  return out;
};
const edgeSide = (sideTag, mutate = (image) => image) => {
  const side = buildSide(sideTag);
  const k = side.kinds[0];
  const patch = edgePatch();
  k.popup = { ...k.popup, exb: EDGE_POPUP };
  k.P = captureOk(patch);
  k.B = captureOk(mutate(edgeComposite(patch)), {
    captured: [
      { window_id: ROOT_HWND, pid: PID },
      { window_id: k.popup.h, pid: PID },
    ],
  });
  k.metrics = compositeMetrics(k, side.root, k.popup, side.A);
  return side;
};

test("S2 弹窗越过根窗左边缘（接管复审反例）：矩形按可见部分取，弹窗外的像素不进门禁，贴片按被裁掉的列对齐", () => {
  assert.equal(rectArea(EDGE_RECT, 96, 72), 96, "可见面积 8 × 12 = 96，不是整个弹窗的 192");
  const same = { off: edgeSide("official"), reb: edgeSide("rebuilt") };
  const metrics = same.off.kinds[0].metrics;
  assert.deepEqual(metrics.popupRectInCanvas, [-8, 4, 16, 12], "落盘的仍是完整的弹窗矩形");
  assert.equal(metrics.popupShareOfCanvas, 0.0139, "占画幅比例按可见面积 96 / 6912");
  assert.equal(metrics.insideDiffRatio, 0.042, "矩形内 4 个墨迹像素 / 可见面积 96");
  assert.deepEqual(
    [metrics.patchAlign.best, metrics.patchAlign.ratio00],
    [{ dx: 0, dy: 0, ratio: 1 }, 1],
    "贴片列 8–15 对画布列 0–7：取样起点随裁剪偏移，(0,0) 仍是最佳偏移",
  );
  const checks = s2.compare(same.off, same.reb);
  const rect = findRow(checks, RECT_GATE("contextMenu"));
  assert.equal(rect.status, "PASS");
  assert.deepEqual(rect.official, {
    rect: [-8, 4, 16, 12],
    visibleRect: [0, 4, 8, 12],
    area: 96,
    diffPx: 0,
    alphaDiffPx: 0,
    ratio: 0,
    tolerance: 2,
  });
  assert.deepEqual(hardFailureIds(checks), []);

  // 只改弹窗外的 (12,4)：画布列 8–15 不在弹窗内（弹窗只覆盖列 0–7）
  const outside = {
    off: edgeSide("official"),
    reb: edgeSide("rebuilt", (image) => bump(image, 12, 4, 1, 60)),
  };
  const outsideChecks = s2.compare(outside.off, outside.reb);
  const outsideRect = findRow(outsideChecks, RECT_GATE("contextMenu"));
  assert.deepEqual(
    [outsideRect.status, outsideRect.official.diffPx, outsideRect.official.ratio],
    ["PASS", 0, 0],
  );
  assert.equal(findRow(outsideChecks, MEAN_GATE("contextMenu")).status, "PASS");

  // 改弹窗内可见的 (4, 9)：1 / 96 = 0.01042 > 0.005，判失败
  const inside = {
    off: edgeSide("official"),
    reb: edgeSide("rebuilt", (image) => bump(image, 4, 9, 1, 60)),
  };
  const insideRect = findRow(s2.compare(inside.off, inside.reb), RECT_GATE("contextMenu"));
  assert.deepEqual(
    [insideRect.status, insideRect.official.diffPx, insideRect.official.ratio],
    ["FAIL", 1, 0.01042],
  );
});

// ── 一致率舍入：60×50 的贴片（3000 px），61 px 不同 → 2939 / 3000 = 0.97967，舍入成 0.980 ──
const BIG = [20, 12, 60, 50];
const bigSide = (sideTag, { alphaZeroPx = 0 } = {}) => {
  const side = buildSide(sideTag);
  const k = side.kinds[0];
  const patch = { width: BIG[2], height: BIG[3], rgba: new Uint8Array(BIG[2] * BIG[3] * 4) };
  const composite = { width: 96, height: 72, rgba: new Uint8Array(base.rgba) };
  for (let y = 0; y < BIG[3]; y += 1)
    for (let x = 0; x < BIG[2]; x += 1) {
      const src = px(base, BIG[0] + x, BIG[1] + y);
      const dst = (y * BIG[2] + x) * 4;
      patch.rgba.set(base.rgba.subarray(src, src + 4), dst);
      // 前两行各 45 个墨迹像素：矩形内占比 90 / 3000 = 0.03，本侧占比门禁照常通过
      if (y < 2 && x < 45) {
        for (let c = 0; c < 3; c += 1) patch.rgba[dst + c] ^= 0x80;
      }
      composite.rgba.set(patch.rgba.subarray(dst, dst + 4), px(composite, BIG[0] + x, BIG[1] + y));
    }
  // alpha 置 0 的像素都在贴片内部（离边缘 ≥ 2 px）：任何搜索偏移下都落在可见范围内，(0,0) 仍是最佳偏移
  for (let i = 0; i < alphaZeroPx; i += 1) {
    const [x, y] = i < 53 ? [5 + i, 5] : [5 + (i - 53), 6];
    patch.rgba[(y * BIG[2] + x) * 4 + 3] = 0;
  }
  k.popup = { ...k.popup, exb: [100 + BIG[0], 100 + BIG[1], BIG[2], BIG[3]] };
  k.P = captureOk(patch);
  k.B = captureOk(composite, {
    captured: [
      { window_id: ROOT_HWND, pid: PID },
      { window_id: k.popup.h, pid: PID },
    ],
  });
  k.metrics = compositeMetrics(k, side.root, k.popup, side.A);
  return side;
};

test("S2 贴片一致率先舍入再比较（接管复审反例）：2939 / 3000 = 0.97967 不得按 ≥ 0.98 放行；(0,0) 差 1 px 的「并列」也不放行", () => {
  const { off, reb } = { off: bigSide("official"), reb: bigSide("rebuilt", { alphaZeroPx: 61 }) };
  assert.equal(reb.kinds[0].metrics.insideDiffRatio, 0.03);
  const checks = s2.compare(off, reb);
  const patch = findRow(checks, PATCH_GATE("contextMenu"));
  assert.equal(patch.rebuilt.ratio00, 0.98, "落盘值是 3 位小数，看起来达到 0.98");
  assert.ok(Math.abs(patch.rebuilt.ratio00Exact - 2939 / 3000) < 1e-12, "判定用未舍入的值");
  assert.deepEqual(patch.rebuilt.best, { dx: 0, dy: 0, ratio: 0.98 }, "(0,0) 仍是最佳偏移");
  assert.equal(patch.status, "FAIL", "失败只因为一致率 0.97967 < 0.98");
  assert.deepEqual(hardFailureIds(checks), [patch.id]);
  assert.equal(findRow(checks, RECT_GATE("contextMenu")).status, "PASS", "复合截图没动");

  // (0,0) 与另一偏移只差 1 px：纯色贴片，我方只有 (0,0) 一个像素的 alpha 不同。偏移 (-2,-2) 看不见这个像素，
  // 一致率 9801 / 9801 = 1 > (0,0) 的 9999 / 10000。原先两个值舍入后都是 1，被判成并列。
  const flat = () => {
    const image = { width: 100, height: 100, rgba: new Uint8Array(100 * 100 * 4) };
    image.rgba.fill(100);
    for (let i = 3; i < image.rgba.length; i += 4) image.rgba[i] = 255;
    return image;
  };
  const po = flat();
  const pr = flat();
  pr.rgba[3] = 0;
  const { p } = crossSideImages({
    bo: null,
    br: null,
    po,
    pr,
    rectO: [0, 0, 100, 100],
    rectR: [0, 0, 100, 100],
  });
  assert.equal(p.state, "ok");
  assert.deepEqual(p.best, { dx: -2, dy: -2, ratio: 1 });
  assert.equal(p.ratio00, 1);
  assert.equal(p.ratio00Exact, 0.9999);
  assert.equal(p.ok, false, "有偏移严格好于 (0,0)：不是并列");
});
