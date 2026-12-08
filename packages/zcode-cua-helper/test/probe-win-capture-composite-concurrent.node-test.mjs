// 回归（W12 验收口径收紧）：probe-win-capture-composite.mjs 的 S1 并发抓图判据与主流程 / 汇总口径。
// 规格：specs/win32-cua-4.0.0-native-alignment.md §13.10 第 4–9 条。S2 弹窗区像素判据在同目录
// probe-win-capture-composite-popup.node-test.mjs。
// 背景：§13.7 第 4 条让 S1 不再比较成功计数，第一次复核判「存疑」；第二次复核又指出只比聚合形状判不出「我方闸门
// 容量更大」（容量 2 的闸门三种几何 10/10 通过）、「两侧各至少 1 路 busy」在单路抓图很快时是假红、busy 落定只有单边
// 上界（不等锁立即回 busy 也能通过）。
// 接管后的复审（规格 §13.11）又指出：已观测到的越界会被同侧另一条缺计时的路遮成 SKIPPED；worker 用例的假 addon
// 用轮询抢锁、没有次序保证，对「抓屏 → 抓窗」这一合法序列误报。文末三项是它们的反例与修正后的次序用例。
// 这里全部断言都走探针真实代码路径：闸门模型生成的数据进真实的 compare()，worker 计时用假 addon 直接驱动真实的
// concurrentCapture。闸门模型只是测试夹具（线程池 + 闸门容量 + 等待上限），被测的是探针的判定。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUSY_FIRST_BATCH_MIN_SLACK_MS,
  BUSY_MAIN_THREAD_SLACK_MS,
  BUSY_SETTLE_LOWER_MARGIN_MS,
  CAPTURE_GATE_WAIT_MS,
  CAPTURE_SCENARIOS,
  SERIAL_SETTLE_GAP_MIN_MS,
  buildScenarios,
  busySettleBand,
  isSkippedCheck,
  okSettleGapsMs,
  scenarioVerdict,
  summarizeScenarioRows,
} from "../native/reverse/probe-win-capture-composite.mjs";

const PROBE_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "native",
  "reverse",
  "probe-win-capture-composite.mjs",
);
const s1 = buildScenarios({ fx: {}, tool: null, opTimeoutMs: 0, dump: false }).find(
  (s) => s.id === "S1-concurrent-capture",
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
/** 以 prefix 开头、side 侧的检查项恰好一行时返回它（每侧一行的检查用）。 */
const rowBySide = (checks, prefix, side) => {
  const rows = checks.filter((c) => c.id.startsWith(prefix) && c.side === side);
  assert.equal(rows.length, 1, `「${prefix}」在 ${side} 侧应恰好一行，实际 ${rows.length} 行`);
  return rows[0];
};
const BUSY_MIN = "6 路并发至少 1 路 busy";
const BUSY_BAND = "busy 路落定耗时在 [";
const GAP = "同侧相邻成功路落定间隔 ≥";
const FASTEST = "最快一路成功抓图墙钟耗时";

// ── 闸门模型（测试夹具）──
const r1 = (v) => Math.round(v * 10) / 10;
/**
 * libuv 线程池 pool 个线程按入队顺序取作业；每路被线程取走后开始等闸门（容量 cap），等满 waitMs 仍拿不到锁回 busy，
 * 拿到锁后抓图 durMs 再放锁；放锁时先分给最早开始等的作业。输出与真实 worker 同形的 calls。
 */
const simulateGate = ({
  monitorMs,
  windowMs,
  monitor,
  pool = 4,
  cap = 1,
  waitMs = CAPTURE_GATE_WAIT_MS,
  durations = null,
}) => {
  const kinds = ["monitor", "monitor", "monitor", "window", "window", "window"];
  const durs = durations ?? [monitorMs, monitorMs, monitorMs, windowMs, windowMs, windowMs];
  const queue = kinds.map((callKind, index) => ({
    callKind,
    index,
    durMs: durs[index],
    at: index * 0.2,
  }));
  const freeAt = Array.from({ length: pool }, () => 0);
  const holding = [];
  const waiting = [];
  const calls = [];
  const finish = (job, settledAt, ok) =>
    calls.push({
      index: job.index,
      callKind: job.callKind,
      launchMs: r1(job.at),
      syncMs: 0.2,
      settledAtMs: r1(settledAt),
      settleMs: r1(settledAt - job.at),
      kind: "promise_resolved",
      outcome: ok
        ? {
            ok: true,
            width: job.callKind === "monitor" ? monitor[0] : 3032,
            height: job.callKind === "monitor" ? monitor[1] : 1917,
          }
        : { ok: false, error: "busy" },
    });
  for (let guard = 0; queue.length || waiting.length || holding.length; guard += 1) {
    assert.ok(guard < 200, "闸门模型必须收敛");
    const now = Math.min(
      queue.length ? Math.max(Math.min(...freeAt), queue[0].at) : Infinity,
      holding.length ? Math.min(...holding.map((h) => h.releaseAt)) : Infinity,
      waiting.length ? Math.min(...waiting.map((w) => w.deadline)) : Infinity,
    );
    // 1) 到点的放锁：抓图成功落定，线程空出
    for (let i = holding.length - 1; i >= 0; i -= 1) {
      if (holding[i].releaseAt > now) continue;
      finish(holding[i].job, now, true);
      freeAt[holding[i].thread] = now;
      holding.splice(i, 1);
    }
    // 2) 空出的锁先分给最早开始等的作业
    while (holding.length < cap && waiting.length) {
      holding.push({
        job: waiting[0].job,
        thread: waiting[0].thread,
        releaseAt: now + waiting[0].job.durMs,
      });
      waiting.shift();
    }
    // 3) 等满 waitMs 的作业回 busy，线程空出
    for (let i = waiting.length - 1; i >= 0; i -= 1) {
      if (waiting[i].deadline > now) continue;
      finish(waiting[i].job, now, false);
      freeAt[waiting[i].thread] = now;
      waiting.splice(i, 1);
    }
    // 4) 线程已空且队首已入队的作业开始等闸门
    while (queue.length && Math.min(...freeAt) <= now && queue[0].at <= now) {
      const thread = freeAt.indexOf(Math.min(...freeAt));
      const job = queue.shift();
      freeAt[thread] = Infinity;
      if (holding.length < cap) holding.push({ job, thread, releaseAt: now + job.durMs });
      else waiting.push({ job, thread, deadline: now + waitMs });
    }
  }
  return calls.sort((a, b) => a.index - b.index);
};

const HEARTBEAT = { samples: 60, maxLagMs: 20, p95LagMs: 18, p50LagMs: 12 };
/** 一侧的 S1 场景结果（与 run() 的输出同形）。 */
const sideOf = (calls, { pool = 4 } = {}) => ({
  idleHeartbeat: HEARTBEAT,
  runs: [
    { heartbeat: HEARTBEAT, totalMs: Math.max(...calls.map((c) => c.settledAtMs)) + 30, calls },
  ],
  threadPoolSize: pool === 4 ? null : String(pool),
});
/** 「谁在哪一刻落定」的紧凑形态（落定时刻相对本轮开始）：m#0@400 w#4@550 m#1:busy@250.2。 */
const shapeOf = (calls) =>
  calls
    .map((c) =>
      c.outcome.ok
        ? `${c.callKind[0]}#${c.index}@${c.settledAtMs}`
        : `${c.callKind[0]}#${c.index}:busy@${c.settledAtMs}`,
    )
    .join(" ");

// 三种真机几何（24 份报告的 ok/busy 形态见规格 §13.10 证据基线）；单路耗时是让模型复现这些形态的取值。
const GEOMETRIES = [
  { label: "5120×2880", monitor: [5120, 2880], monitorMs: 950, windowMs: 200, ok: 1, busy: 5 },
  { label: "3600×2338", monitor: [3600, 2338], monitorMs: 400, windowMs: 150, ok: 2, busy: 4 },
  { label: "3024×1898", monitor: [3024, 1898], monitorMs: 300, windowMs: 95, ok: 3, busy: 3 },
];
const officialOf = (g) => sideOf(simulateGate(g));
const oursOf = (g, overrides) => sideOf(simulateGate({ ...g, ...overrides }));
const countOf = (calls, ok) => calls.filter((c) => c.outcome.ok === ok).length;

test("S1 容量 1（三种几何）：既有 7 项硬检查在位；busy 前提、busy 落定上下界、相邻成功路落定间隔全部通过", () => {
  const g = GEOMETRIES[1];
  const checks = s1.compare(officialOf(g), oursOf(g));
  assert.deepEqual(hardFailureIds(checks), []);
  assert.equal(
    hardStatuses(checks).length,
    12,
    "既有 7 项 + busy 前提 1 行 + 上下界每侧 1 行 + 落定间隔每侧 1 行",
  );
  // 既有检查逐条在位
  for (const prefix of [
    "6 路并发结果聚合",
    "成功路的宽高按类型跨侧一致",
    "6 路并发至少 1 路成功",
    FASTEST,
    "并发期间主线程最大心跳延迟",
    "并发期间 p95 心跳延迟",
    "每路调用 JS 线程同步占用",
  ]) {
    assert.equal(findRow(checks, prefix).status, "PASS", prefix);
  }
  assert.equal(findRow(checks, FASTEST).limit, 625, "公式不变：max(50, 官方最快 400 × 1.5 + 25)");
  const minBusy = findRow(checks, BUSY_MIN);
  assert.equal(minBusy.status, "PASS");
  assert.deepEqual([minBusy.official, minBusy.rebuilt], [4, 4]);
  // 上下界：下界 225、首批上界 300、排队批上界 650；首批 3 路 250ms、排队批 1 路 499.4ms 落定
  const band = rowBySide(checks, BUSY_BAND, "rebuilt");
  assert.equal(band.status, "PASS");
  assert.equal(band.rebuilt.lower, 225);
  assert.equal(band.rebuilt.firstBatchUpper, 300);
  assert.equal(band.rebuilt.queuedBatchUpper, 650);
  assert.deepEqual(
    [band.rebuilt.minMs, band.rebuilt.maxMs, band.rebuilt.outOfBand],
    [250, 499.4, []],
  );
  assert.equal(rowBySide(checks, BUSY_BAND, "official").status, "PASS");
  // 相邻成功路落定间隔 = 后一路的纯抓图耗时 150ms
  const gap = rowBySide(checks, GAP, "rebuilt");
  assert.equal(gap.status, "PASS");
  assert.deepEqual(gap.rebuilt, {
    minGapMs: 150,
    gaps: [{ from: "monitor#0", to: "window#4", gapMs: 150 }],
  });
  assert.equal(rowBySide(checks, GAP, "official").status, "PASS");

  // 成功 / busy 路数继续落盘（INFO），带下标与各路落定耗时
  const tally = findRow(checks, "成功 / busy 路数、成功路下标与类型、各路落定耗时");
  assert.equal(tally.status, "INFO");
  assert.deepEqual([tally.official.ok, tally.official.busy], [2, 4]);
  assert.deepEqual(tally.official.okSettleMs, [
    ["monitor#0", 400],
    ["window#4", 549.2],
  ]);
  // 区间重叠对数 > 0 是 6 路同刻发起的正常形态，只留痕；相邻间隔原值一并落盘供真机校准
  const interval = findRow(checks, "成功路的 [发起, 落定] 墙钟区间、两两重叠与相邻落定间隔");
  assert.equal(interval.status, "INFO");
  assert.equal(interval.official.overlapPairs, 1);
  assert.deepEqual(interval.official.okSettleGapsMs, [
    { from: "monitor#0", to: "window#4", gapMs: 150 },
  ]);
  assert.equal(checks.filter((c) => c.status === "INFO").length, 5);
  assert.equal(scenarioVerdict(checks).status, "PASS");

  // 另两种几何：ok/busy 形态与落盘报告一致，同样全部通过
  for (const g2 of [GEOMETRIES[0], GEOMETRIES[2]]) {
    const off2 = officialOf(g2);
    const reb2 = oursOf(g2);
    assert.deepEqual(
      [countOf(reb2.runs[0].calls, true), countOf(reb2.runs[0].calls, false)],
      [g2.ok, g2.busy],
      `${g2.label}：${shapeOf(reb2.runs[0].calls)}`,
    );
    const checks2 = s1.compare(off2, reb2);
    assert.deepEqual(hardFailureIds(checks2), [], g2.label);
    if (g2.ok === 1) {
      // 5120×2880：单路抓屏约 1s，排队批也超时，只有 1 路成功——没有相邻成功路，落定间隔检查不适用，记 INFO
      const single = rowBySide(checks2, GAP, "rebuilt");
      assert.equal(single.status, "INFO");
      assert.deepEqual(
        single.rebuilt,
        { okPerRun: [1], minGapMs: null },
        "不是 SKIPPED：恰 1 路成功本身就排除了本轮出现并发抓图",
      );
      assert.equal(hardStatuses(checks2).length, 10);
      assert.equal(checks2.filter((c) => c.status === "INFO").length, 7);
      assert.equal(scenarioVerdict(checks2).skippedChecks, 0);
    } else {
      assert.equal(
        rowBySide(checks2, GAP, "rebuilt").rebuilt.minGapMs,
        95,
        "3024×1898：两路抓窗各 95ms",
      );
      assert.equal(hardStatuses(checks2).length, 12);
    }
  }
});

test("S1 容量 2 / 容量 3 反例：三种几何下相邻成功路落定间隔判失败（等待仍 250ms、仍会回 busy 的更大容量闸门）", () => {
  for (const g of GEOMETRIES) {
    const checks = s1.compare(officialOf(g), oursOf(g, { cap: 2 }));
    const gap = rowBySide(checks, GAP, "rebuilt");
    assert.equal(gap.status, "FAIL", g.label);
    assert.ok(
      gap.rebuilt.minGapMs < 1,
      `${g.label}：同刻开始的两路同刻落定，最小间隔 ${gap.rebuilt.minGapMs}`,
    );
    const verdict = scenarioVerdict(checks);
    assert.deepEqual([verdict.status, verdict.reason], ["FAIL", gap.id], g.label);
    // 官方侧（容量 1）照常通过；busy 上下界与聚合形状对更大容量同样成立——只靠它们判不出来
    assert.equal(
      rowBySide(checks, GAP, "official").status,
      g.ok === 1 ? "INFO" : "PASS",
      `${g.label}：官方只有 1 路成功时不适用，否则相邻间隔 = 单路抓图耗时`,
    );
    assert.equal(
      rowBySide(checks, BUSY_BAND, "rebuilt").status,
      "PASS",
      "busy 仍然等满 250ms 才回",
    );
    assert.equal(findRow(checks, "6 路并发结果聚合").status, "PASS");
    assert.equal(
      rowBySide(s1.compare(officialOf(g), oursOf(g, { cap: 3 })), GAP, "rebuilt").status,
      "FAIL",
      `${g.label} 容量 3`,
    );
  }
  // 复核给的形态：3600×2338 下我方 ok=4/busy=2，两对成功路同刻落定
  const reb = oursOf(GEOMETRIES[1], { cap: 2 });
  assert.equal(
    shapeOf(reb.runs[0].calls),
    "m#0@400 m#1@400.2 m#2:busy@250.4 w#3:busy@250.6 w#4@550 w#5@550.2",
  );
  // 5120×2880 下我方 ok=2/busy=4：原先只有 busy 完全消失才 FAIL，现在 2 路同刻落定即判出
  const wide = oursOf(GEOMETRIES[0], { cap: 2 }).runs[0].calls;
  assert.deepEqual([countOf(wide, true), countOf(wide, false)], [2, 4]);
});

test("S1 官方有 busy 而我方没有：判失败（从不返回 busy 即放行并发抓图）；我方无 busy 时上下界记 SKIPPED", () => {
  const off = officialOf(GEOMETRIES[0]);
  // 我方闸门容量 6（等于没有闸门）：排队批也不用等，6 路全部成功
  const reb = oursOf(GEOMETRIES[0], { cap: 6 });
  const checks = s1.compare(off, reb);
  const minBusy = findRow(checks, BUSY_MIN);
  assert.equal(minBusy.status, "FAIL");
  assert.equal(minBusy.side, "rebuilt");
  assert.deepEqual([minBusy.official, minBusy.rebuilt], [5, 0]);
  assert.equal(scenarioVerdict(checks).status, "FAIL");
  // 没有 busy 路时上下界无从判定：记 SKIPPED，不给一条空过的 PASS；官方侧照常判
  assert.equal(rowBySide(checks, BUSY_BAND, "rebuilt").status, "SKIPPED");
  assert.equal(rowBySide(checks, BUSY_BAND, "official").status, "PASS");
  // 聚合形状检查对「六路全成功」依然通过——约束闸门容量的是新检查，不是形状检查
  assert.equal(findRow(checks, "6 路并发结果聚合").status, "PASS");
});

test("S1 官方 6 路全部成功（单路抓图约 ≤ 80ms）：不假红——busy 前提与上下界记 SKIPPED、场景 PARTIAL、无 FAIL", () => {
  // 复核指出的假红：容量 1 + 250ms + 4 线程池，3 倍抓图耗时 < 250ms 时 6 路都排得完。两侧相同实现原先官方记基线
  // 违反、我方同值记 FAIL。
  for (const [monitorMs, windowMs, gap] of [
    [80, 70, 70],
    [60, 50, 50],
  ]) {
    const g = { monitor: [3024, 1898], monitorMs, windowMs };
    const off = officialOf(g);
    const reb = oursOf(g);
    assert.equal(countOf(off.runs[0].calls, false), 0, "官方没有 busy");
    const checks = s1.compare(off, reb);
    const minBusy = findRow(checks, BUSY_MIN);
    assert.equal(minBusy.status, "SKIPPED", "官方没有争用超时：闸门容量无从判定，不判任何一侧失败");
    assert.equal(minBusy.side, "both");
    assert.ok(minBusy.note.startsWith("SKIPPED: 官方 6 路全部成功"));
    for (const side of ["official", "rebuilt"]) {
      assert.equal(rowBySide(checks, BUSY_BAND, side).status, "SKIPPED");
      const gapRow = rowBySide(checks, GAP, side);
      assert.equal(gapRow.status, "PASS", "成功路仍须串行");
      assert.equal(
        (side === "official" ? gapRow.official : gapRow.rebuilt).minGapMs,
        gap,
        "间隔 ≥ 单路抓图耗时",
      );
    }
    assert.deepEqual(hardFailureIds(checks), []);
    const verdict = scenarioVerdict(checks);
    assert.deepEqual([verdict.status, verdict.skippedChecks], ["PARTIAL", 3]);
  }
});

test("S1 busy 落定上下界：不等锁立即回 busy 判失败；等待上限 400ms 判失败；官方侧违反记基线违反", () => {
  const g = GEOMETRIES[1];
  const bandRow = (overrides, side = "rebuilt") =>
    rowBySide(s1.compare(officialOf(g), oursOf(g, overrides)), BUSY_BAND, side);
  // 等待上限 0ms：busy 立即返回，低于下界 225
  const instant = bandRow({ waitMs: 0 });
  assert.equal(instant.status, "FAIL");
  assert.deepEqual([instant.rebuilt.minMs, instant.rebuilt.outOfBand[0].settleMs], [0, 0]);
  assert.equal(scenarioVerdict(s1.compare(officialOf(g), oursOf(g, { waitMs: 0 }))).status, "FAIL");
  // 等待上限 400ms：首批 busy 在 400ms 落定，高于首批上界 300（250 + max(50, 心跳 20 + 25)）
  const slow = bandRow({ waitMs: 400 });
  assert.equal(slow.status, "FAIL");
  assert.deepEqual([slow.rebuilt.outOfBand[0].batch, slow.rebuilt.outOfBand[0].upper], [0, 300]);
  // 分辨上限：等待上限 300ms 落在首批上界之内，判不出来（规格如实记录）
  assert.equal(bandRow({ waitMs: 300 }).status, "PASS");
  // 官方侧等待更久：记官方基线违反，场景不记 FAIL
  const officialSlow = s1.compare(oursOf(g, { waitMs: 400 }), oursOf(g));
  assert.equal(
    rowBySide(officialSlow, BUSY_BAND, "official").status,
    "OFFICIAL_BASELINE_VIOLATION",
  );
  assert.equal(scenarioVerdict(officialSlow).status, "PASS");

  // 区间公式与常数
  assert.deepEqual(
    [
      CAPTURE_GATE_WAIT_MS,
      BUSY_SETTLE_LOWER_MARGIN_MS,
      BUSY_FIRST_BATCH_MIN_SLACK_MS,
      BUSY_MAIN_THREAD_SLACK_MS,
    ],
    [250, 25, 50, 150],
  );
  assert.deepEqual(busySettleBand({ index: 0, maxLagMs: 20 }), {
    pool: 4,
    batch: 0,
    lower: 225,
    upper: 300,
  });
  assert.deepEqual(busySettleBand({ index: 3, maxLagMs: 20 }), {
    pool: 4,
    batch: 0,
    lower: 225,
    upper: 300,
  });
  assert.deepEqual(busySettleBand({ index: 4, maxLagMs: 20 }), {
    pool: 4,
    batch: 1,
    lower: 225,
    upper: 650,
  });
  assert.equal(
    busySettleBand({ index: 0, maxLagMs: 120 }).upper,
    395,
    "首批余量随实测最大心跳延迟上浮",
  );
  assert.equal(busySettleBand({ index: 0, maxLagMs: null }).upper, 300);
  assert.equal(
    busySettleBand({ index: 5, threadPoolSize: "8" }).upper,
    300,
    "8 线程时 6 路全是首批",
  );
  assert.equal(
    busySettleBand({ index: 5, threadPoolSize: "3" }).upper,
    650,
    "3 线程时第 6 路在排队批",
  );
  assert.equal(
    busySettleBand({ index: 5, threadPoolSize: "abc" }).upper,
    250 * 6 + 150,
    "libuv atoi 语义：非数字 → 1 线程",
  );
  // 线程池 8 线程时首批上界同样适用：500ms 落定判失败、250ms 通过
  assert.equal(
    rowBySide(
      s1.compare(oursOf(g, { pool: 8 }), oursOf(g, { pool: 8, waitMs: 500 })),
      BUSY_BAND,
      "rebuilt",
    ).status,
    "FAIL",
  );
  assert.equal(
    rowBySide(s1.compare(oursOf(g, { pool: 8 }), oursOf(g, { pool: 8 })), BUSY_BAND, "rebuilt")
      .status,
    "PASS",
  );
});

test("S1 已知缺口：容量 2 但并发两路落定相差 ≥ 25ms 的闸门判不出（规格 §13.10 第 6 条如实记录）", () => {
  // 官方容量 1。我方容量 2，同刻持锁的两路耗时相差很大（第 2 路抓屏只要 300ms）：三路成功落在 300 / 600 / 950，
  // 相邻间隔都 ≥ 25ms，busy 也等满 250ms 才回——落定时刻与容量 1 无法区分，留给真机校准时加判据。
  const g = GEOMETRIES[0];
  const reb = sideOf(simulateGate({ ...g, cap: 2, durations: [950, 300, 300, 300, 300, 300] }));
  assert.equal(
    shapeOf(reb.runs[0].calls),
    "m#0@950 m#1@300.2 m#2:busy@250.4 w#3:busy@250.6 w#4@600.2 w#5:busy@500.6",
  );
  const checks = s1.compare(officialOf(g), reb);
  assert.deepEqual(hardFailureIds(checks), []);
  assert.deepEqual(
    [
      rowBySide(checks, GAP, "rebuilt").rebuilt.minGapMs,
      rowBySide(checks, BUSY_BAND, "rebuilt").status,
    ],
    [300, "PASS"],
  );
  assert.equal(scenarioVerdict(checks).status, "PASS");
});

test("S1 旧格式数据（只有发起偏移 ms、没有 settleMs）：计时类检查不放行——上下界与落定间隔记 SKIPPED，最快成功路判失败", () => {
  const legacy = officialOf(GEOMETRIES[1]);
  for (const c of legacy.runs[0].calls) {
    c.ms = 0.3;
    delete c.settleMs;
    delete c.launchMs;
    delete c.settledAtMs;
  }
  const checks = s1.compare(legacy, legacy);
  for (const side of ["official", "rebuilt"]) {
    assert.match(
      rowBySide(checks, BUSY_BAND, side).note,
      /SKIPPED: .+的 busy 路缺少落定耗时（旧版 worker 的 calls\[\]\.ms 是发起偏移，不是落定耗时）/u,
    );
    assert.equal(rowBySide(checks, GAP, side).status, "SKIPPED");
  }
  assert.equal(findRow(checks, FASTEST).status, "FAIL", "没有落定耗时时最快成功路为 null，不放行");
  assert.equal(
    findRow(checks, BUSY_MIN).status,
    "PASS",
    "与计时无关的前提检查在旧格式数据上照常判定",
  );
  const verdict = scenarioVerdict(checks);
  assert.equal(verdict.status, "FAIL", "硬检查失败优先于 SKIPPED");
  assert.equal(verdict.skippedChecks, 4);
});

/**
 * 假 addon：JS 线程上的互斥闸门（等满 250ms 回 busy）+ 各类抓图耗时。gated=false 时没有闸门，各路并发完成。
 * busyWindows=true 时抓窗不看闸门，一律等满 250ms 回 busy；gatedMonitors=n 时只有前 n 路抓屏走闸门，其余抓屏
 * 同样直接等满 250ms 回 busy（用来固定「抓屏 → 抓窗」的次序）。
 * 闸门按发起次序排队（FIFO）：放锁时锁直接交给最早开始等的那一路；等到等待上限的离开队列回 busy。
 * 修复依据（独立复核，规格 §13.11 第 5 条）：原夹具用 sleep(5) 轮询一把布尔锁，没有次序保证——放锁后谁先醒
 * 谁拿锁，先抓屏后抓窗也是合法的串行序列（间隔约等于抓窗耗时），用例却无条件要求间隔 ≥ 抓屏耗时 − 10ms。
 */
const fakeAddon = ({
  gated = true,
  monitorMs = 200,
  windowMs = 100,
  busyWindows = false,
  gatedMonitors = 3,
} = {}) => {
  let held = false;
  let monitorCalls = 0;
  const queue = [];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const busyAfterWait = async () => {
    await sleep(CAPTURE_GATE_WAIT_MS);
    return { ok: false, error: "busy" };
  };
  const gate = () => {
    if (!gated) return Promise.resolve(true);
    if (!held) {
      held = true;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const waiter = { resolve, deadline: performance.now() + CAPTURE_GATE_WAIT_MS, timer: null };
      waiter.timer = setTimeout(() => {
        const at = queue.indexOf(waiter);
        if (at >= 0) queue.splice(at, 1);
        resolve(false);
      }, CAPTURE_GATE_WAIT_MS);
      queue.push(waiter);
    });
  };
  const release = () => {
    const next = queue.shift();
    if (!next) {
      held = false;
      return;
    }
    clearTimeout(next.timer);
    // 等待上限已过（超时回调还没轮到）的不再拿锁
    const granted = performance.now() < next.deadline;
    if (!granted) held = false;
    next.resolve(granted);
  };
  const capture = async (kind) => {
    if (!(await gate())) return { ok: false, error: "busy" };
    await sleep(kind === "monitor" ? monitorMs : windowMs);
    release();
    return { ok: true, width: 1, height: 1, format: "png" };
  };
  return {
    captureMonitorPngAsync: () => {
      monitorCalls += 1;
      return monitorCalls > gatedMonitors ? busyAfterWait() : capture("monitor");
    },
    captureWindowPngVerifiedAsync: () => (busyWindows ? busyAfterWait() : capture("window")),
  };
};
const ROOT = {
  windowId: 7,
  pid: 1,
  expectedCanonicalBundleId: "C:\\\\x\\\\y.exe",
  expectedBounds: [0, 0, 64, 48],
};
const runWorker = (addon) =>
  CAPTURE_SCENARIOS.concurrentCapture(
    { monitorBounds: [0, 0, 64, 48], root: ROOT, rounds: 1 },
    { addon },
  );

test("S1 worker 逐路计时：settleMs 是真实落定耗时（先 await 再取时间，摘要挪到全部落定之后）；带闸门的假 addon 12 项硬检查全过（抓屏 → 抓屏）", async () => {
  const MONITOR_MS = 200;
  const res = await runWorker(fakeAddon({ monitorMs: MONITOR_MS, windowMs: 100 }));
  assert.equal(res.threadPoolSize, process.env.UV_THREADPOOL_SIZE ?? null);
  const calls = res.runs[0].calls;
  assert.equal(calls.length, 6);
  assert.ok(
    calls.every((c) => !("ms" in c) && !("raw" in c) && !("rejected" in c)),
    "不再写歧义的 ms 字段，也不泄漏原始返回值",
  );
  assert.ok(calls.every((c) => c.kind === "promise_resolved" && c.outcome));
  assert.ok(
    calls.every(
      (c) =>
        Number.isFinite(c.launchMs) &&
        Number.isFinite(c.settledAtMs) &&
        Number.isFinite(c.settleMs),
    ),
  );
  for (const c of calls)
    assert.ok(
      Math.abs(c.settledAtMs - c.launchMs - c.settleMs) <= 0.15,
      "落定时刻 − 发起时刻 = 落定耗时",
    );
  assert.ok(
    calls.every((c) => c.launchMs < 50),
    "六路同刻发起",
  );
  // 闸门串行且按发起次序排队：前 2 路抓屏先后成功（间隔 ≥ 单路抓屏耗时），其余 4 路等满 250ms 回 busy
  const okCalls = calls.filter((c) => c.outcome.ok);
  const busyCalls = calls.filter((c) => !c.outcome.ok);
  assert.equal(okCalls.length, 2);
  assert.equal(busyCalls.length, 4);
  assert.ok(
    okCalls.every((c) => c.settleMs >= MONITOR_MS - 5),
    "成功路落定耗时应是真实等待时间",
  );
  const gaps = okSettleGapsMs(calls).gaps;
  assert.equal(gaps.length, 1);
  assert.ok(gaps[0].gapMs >= MONITOR_MS - 10, `相邻成功路间隔 ${gaps[0].gapMs}`);
  assert.ok(
    busyCalls.every((c) => c.settleMs >= CAPTURE_GATE_WAIT_MS - 5),
    "busy 路都等满了闸门等待才返回",
  );

  // 真实 worker 的输出直接进 compare：12 项硬检查全部执行并通过，计时类检查不再是空过
  const checks = s1.compare(res, res);
  assert.equal(hardStatuses(checks).length, 12);
  assert.deepEqual(hardFailureIds(checks), []);
  assert.ok(findRow(checks, FASTEST).official >= MONITOR_MS - 5);
  assert.equal(rowBySide(checks, BUSY_BAND, "official").status, "PASS");
  assert.equal(rowBySide(checks, BUSY_BAND, "rebuilt").status, "PASS");
  assert.equal(findRow(checks, BUSY_MIN).status, "PASS");
  assert.equal(rowBySide(checks, GAP, "rebuilt").status, "PASS");
  assert.equal(scenarioVerdict(checks).skippedChecks, 0);
});

test("S1 worker + 没有闸门的假 addon：三路抓屏同刻落定，相邻成功路落定间隔在真实计时数据上判失败", async () => {
  const res = await runWorker(fakeAddon({ gated: false, monitorMs: 200, busyWindows: true }));
  const calls = res.runs[0].calls;
  assert.deepEqual(
    [calls.filter((c) => c.outcome.ok).length, calls.filter((c) => !c.outcome.ok).length],
    [3, 3],
  );
  const gaps = okSettleGapsMs(calls).gaps;
  assert.equal(gaps.length, 2);
  assert.ok(
    gaps.every((g) => g.gapMs < SERIAL_SETTLE_GAP_MIN_MS),
    `同刻落定：${JSON.stringify(gaps)}`,
  );
  const checks = s1.compare(res, res);
  assert.equal(rowBySide(checks, GAP, "official").status, "OFFICIAL_BASELINE_VIOLATION");
  const gap = rowBySide(checks, GAP, "rebuilt");
  assert.equal(gap.status, "FAIL");
  assert.ok(gap.rebuilt.minGapMs < SERIAL_SETTLE_GAP_MIN_MS);
  // busy 仍然等满 250ms，上下界照常通过：判出并发的只有落定间隔这一条
  assert.equal(rowBySide(checks, BUSY_BAND, "rebuilt").status, "PASS");
  assert.deepEqual(hardFailureIds(checks), [gap.id]);
  assert.equal(scenarioVerdict(checks).status, "FAIL");
});

test("主流程与汇总口径：场景结论走 scenarioVerdict，汇总走 summarizeScenarioRows；check 级 SKIPPED 计入 partial / skippedChecks", () => {
  const src = fs.readFileSync(PROBE_PATH, "utf8");
  assert.match(
    src,
    /\(\{ status, reason \} = scenarioVerdict\(checks\)\);/u,
    "main 的场景结论集中在 scenarioVerdict",
  );
  assert.match(src, /const summary = summarizeScenarioRows\(rows, \{ mode \}\);/u);
  assert.doesNotMatch(
    src,
    /executed\.length > 0 \? "PASS" : "SKIPPED"/u,
    "旧的「有已执行硬检查就记 PASS」已移除",
  );
  assert.match(src, /skippedChecks: checks\.filter\(isSkippedCheck\)\.length,/u);
  assert.match(src, /probeVersion: PROBE_VERSION,/u);

  const rows = [
    { id: "a", status: "PASS", checks: [{ status: "PASS" }] },
    {
      id: "b",
      status: "PARTIAL",
      checks: [
        { status: "PASS" },
        { status: "SKIPPED", id: "s1" },
        { status: "SKIPPED", id: "s2", note: "SKIPPED: x" },
      ],
    },
    {
      id: "c",
      status: "FAIL",
      checks: [{ status: "FAIL", id: "f" }, { status: "INFO" }, { status: "SKIPPED" }],
    },
    { id: "d", status: "SKIPPED", checks: [] },
    { id: "e", status: "SETUP_FAILED", checks: [] },
  ];
  const summary = summarizeScenarioRows(rows, { mode: "diff" });
  assert.equal(summary.mode, "diff");
  assert.equal(
    summary.pass + summary.partial + summary.fail + summary.skipped + summary.setupFailed,
    summary.scenarios,
  );
  assert.equal(summary.checksTotal, 3, "硬检查只数 PASS / FAIL / 官方基线违反，SKIPPED 行不混入");
  assert.equal(summary.info, 1);
  assert.equal(summary.skippedChecks, 3);
  assert.deepEqual(summary.skippedCheckIds, ["b: s1", "b: s2", "c: (无 id)"]);
  assert.deepEqual(
    scenarioVerdict([{ status: "OFFICIAL_BASELINE_VIOLATION" }, { status: "SKIPPED" }]),
    { status: "SKIPPED", reason: "", skippedChecks: 1 },
  );
  assert.equal(
    scenarioVerdict([{ status: "PASS" }, { status: "INFO", note: "仅记录" }]).status,
    "PASS",
    "留痕 INFO 不算跳过",
  );
  assert.equal(
    isSkippedCheck({ status: "INFO", note: "SKIPPED: 前置夹具未成立" }),
    true,
    "与 W14a 探针同口径：note 前缀同样识别",
  );
  assert.equal(scenarioVerdict(null).status, "SKIPPED");
});

test("S1 worker + 闸门按发起次序排队：先抓屏后抓窗——两条成功路的落定间隔约等于抓窗耗时（≥ 25ms），12 项硬检查全过", async () => {
  // 只有第 1 路抓屏走闸门，其余抓屏直接等满 250ms 回 busy：放锁后拿到锁的是最早开始等的抓窗路
  const res = await runWorker(fakeAddon({ monitorMs: 200, windowMs: 100, gatedMonitors: 1 }));
  const calls = res.runs[0].calls;
  const okCalls = calls.filter((c) => c.outcome.ok);
  const busyCalls = calls.filter((c) => !c.outcome.ok);
  assert.deepEqual(
    okCalls.map((c) => c.callKind),
    ["monitor", "window"],
    "第 1 路抓屏持锁，放锁后交给最早开始等的抓窗路",
  );
  assert.equal(busyCalls.length, 4);
  const gaps = okSettleGapsMs(calls).gaps;
  assert.equal(gaps.length, 1);
  assert.ok(
    gaps[0].gapMs >= 100 - 10 && gaps[0].gapMs < 200 - 10,
    `抓屏 → 抓窗的间隔约等于抓窗耗时：${gaps[0].gapMs}`,
  );
  assert.ok(
    busyCalls.every((c) => c.settleMs >= CAPTURE_GATE_WAIT_MS - 5),
    "busy 路都等满了闸门等待才返回",
  );
  const checks = s1.compare(res, res);
  assert.equal(hardStatuses(checks).length, 12);
  assert.deepEqual(hardFailureIds(checks), []);
  assert.equal(
    rowBySide(checks, GAP, "rebuilt").status,
    "PASS",
    "抓屏 → 抓窗的串行间隔满足 ≥ 25ms",
  );
  assert.equal(rowBySide(checks, BUSY_BAND, "rebuilt").status, "PASS");
});

test("S1 busy 落定越界已被观测到、同侧另有 busy 路缺计时（接管复审反例）：越界优先判定，不被缺计时记成 SKIPPED", () => {
  const g = GEOMETRIES[1];
  const untimedNote = /另有 1 条 busy 路缺少落定耗时，未计入/u;
  for (const [side, expected] of [
    ["rebuilt", "FAIL"],
    ["official", "OFFICIAL_BASELINE_VIOLATION"],
  ]) {
    const off = officialOf(g);
    const reb = oursOf(g);
    const busy = (side === "rebuilt" ? reb : off).runs[0].calls.filter(
      (c) => c.outcome.ok === false,
    );
    busy[0].settleMs = 0;
    delete busy[1].settleMs;
    const checks = s1.compare(off, reb);
    const row = rowBySide(checks, BUSY_BAND, side);
    assert.equal(row.status, expected, side);
    const stat = side === "rebuilt" ? row.rebuilt : row.official;
    assert.deepEqual(
      [stat.busy, stat.timed, stat.untimed, stat.outOfBandTotal, stat.outOfBand[0].settleMs],
      [4, 3, 1, 1, 0],
      "4 路 busy：3 路已计时，其中 1 路 0ms 落定越界；1 路缺计时",
    );
    assert.match(row.note, untimedNote, "缺计时的路数照样写明");
  }

  // 对照：缺计时但已计时的部分没有越界 → 仍记 SKIPPED，不给空过的 PASS
  const off = officialOf(g);
  const reb = oursOf(g);
  delete reb.runs[0].calls.filter((c) => c.outcome.ok === false)[1].settleMs;
  const control = rowBySide(s1.compare(off, reb), BUSY_BAND, "rebuilt");
  assert.equal(control.status, "SKIPPED");
  assert.equal(control.rebuilt.outOfBandTotal, 0);
  // 全部 busy 都已计时且在区间内 → PASS，行里没有缺计时注记
  const full = rowBySide(s1.compare(off, oursOf(g)), BUSY_BAND, "rebuilt");
  assert.deepEqual([full.status, full.rebuilt.untimed, full.note], ["PASS", 0, undefined]);
});

test("S1 相邻成功路落定间隔越界已被观测到、同轮另有成功路缺落定时刻：同样越界优先，不记 SKIPPED", () => {
  const g = GEOMETRIES[2];
  const off = officialOf(g);
  const reb = oursOf(g);
  assert.equal(
    shapeOf(reb.runs[0].calls),
    "m#0@300 m#1:busy@250.2 m#2:busy@250.4 w#3:busy@250.6 w#4@395 w#5@490",
  );
  const ok = reb.runs[0].calls.filter((c) => c.outcome.ok);
  ok[1].settledAtMs = 310;
  delete ok[2].settledAtMs;
  const row = rowBySide(s1.compare(off, reb), GAP, "rebuilt");
  assert.equal(row.status, "FAIL");
  assert.deepEqual(
    [row.rebuilt.minGapMs, row.rebuilt.gaps],
    [10, [{ from: "monitor#0", to: "window#4", gapMs: 10 }]],
  );
  assert.match(row.note, /另有 1 条成功路缺少落定时刻，未计入/u);
  assert.equal(scenarioVerdict(s1.compare(off, reb)).status, "FAIL");
  // 官方侧同一形态记基线违反
  const slowOff = officialOf(g);
  const offOk = slowOff.runs[0].calls.filter((c) => c.outcome.ok);
  offOk[1].settledAtMs = 310;
  delete offOk[2].settledAtMs;
  assert.equal(
    rowBySide(s1.compare(slowOff, oursOf(g)), GAP, "official").status,
    "OFFICIAL_BASELINE_VIOLATION",
  );

  // 对照：已计时的相邻间隔都 ≥ 25ms，另有成功路缺落定时刻 → 无从判定，记 SKIPPED
  const partial = oursOf(g);
  delete partial.runs[0].calls.filter((c) => c.outcome.ok)[2].settledAtMs;
  const control = rowBySide(s1.compare(off, partial), GAP, "rebuilt");
  assert.equal(control.status, "SKIPPED");
  assert.ok(control.note.startsWith("SKIPPED: 我方有成功路缺少落定时刻"));
});
