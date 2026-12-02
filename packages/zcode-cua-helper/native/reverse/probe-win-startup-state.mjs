#!/usr/bin/env node
/**
 * Windows CUA 原生插件「启动态 / 会话态」单边探针（probe-win-startup-state.mjs，W11）。
 *
 * 目的：把一个 addon 在「当前会话态」里加载后立即呈现的启动态事实，以类型保真 JSON 原样落盘，
 * 供官方与我方在同一台真机、同一会话态下各跑一份后用 --compare 逐键精确比对。两种会话态都必须跑：
 *   - Session 1（交互桌面）：经 LogonType Interactive 计划任务投递；
 *   - Session 0（prlctl exec，SYSTEM）：无交互桌面，官方应以 startupError / isInteractiveSession /
 *     probeAccessibilityStatus 自述「不可用」，我方必须给出逐字相同的自述。
 *
 * 为什么单边而不是双进程同跑：启动态是「模块加载即定型」的进程级事实，两侧必须各自在全新的
 * ELECTRON_RUN_AS_NODE=1 隔离进程里加载（与 parity/win-parity-engine.mjs 的隔离口径一致），
 * 逐键比对延后到 --compare 阶段做——这样同一份落盘 JSON 也能作为 W10 基线与 W11 候选横向比较。
 *
 * 单边模式在一个全新的隔离宿主进程里依次调用（顺序即调用顺序，不可调换：前序调用不得改变后序结果）：
 *   startupError → isInteractiveSession → isTrusted → probeAccessibility → probeAccessibilityStatus →
 *   screenCaptureStatus → isScreenCaptureSupported → dpiAwarenessInfo → processExecutablePath() →
 *   isTargetElevated(self / explorer / 给定 pids) → applicationInfo(explorer) → listApplications →
 *   listWindows → displays → readElement("bogus") → captureApp(999999999)，随后附一组补充调用
 *   （getForegroundRootWindowId / captureApp(explorer) / cursorPoint）。
 * 每次调用记录 typed 树（undefined / null / "" / NaN / BigInt 全部保真，错误串原文不截断）与
 * 一份便于肉眼阅读的 plainJson；另记录独立桌面事实（会话号 / 前台窗口 pid / 任务栏矩形，不依赖被测 addon）。
 *
 * 用法：
 *   node probe-win-startup-state.mjs --addon <ax_native.node> [--electron <ZCode.exe>] [--pids 1352,6896] [--out report.json] [--label <text>]
 *   node probe-win-startup-state.mjs --compare <official.json> <ours.json> [--out diff.json]
 * --compare 口径：易变键（pid / window_id / title / bounds / ref …）只比类型标签，其余键逐值精确；标记为 volatile 的
 * 整次调用（前台根窗口 / 光标位置）只比返回类型——值变化放行，但返回类型/形态不同（如 null vs {x,y}）同样判为差异。
 * 退出码：单边 0 = 探针自身跑通（内容差异由 --compare 判定），3 = addon 加载失败，4 = 序列失败或没有任何调用拿到真实结果；
 * --compare 0 = 无差异且两份报告可比（无 boot/sequence 错误、键集合一致、交集非空、至少一个键两侧都有真实结果），否则 1。
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  WinParityHost,
  compareCallResults,
  resolveElectronHost,
  deserValue,
  summarizeCallResult,
} from "./parity/win-parity-engine.mjs";

const PROBE_VERSION = 2;

// 随宿主进程与调用时刻变化的键：--compare 时只比类型标签（pid / window_id / title / bounds / ref …）
const VOLATILE_KEYS = new Set([
  "pid",
  "tid",
  "ownerPid",
  "windowId",
  "window_id",
  "bounds",
  "title",
  "name",
  "ref",
  "value",
  "focused",
  "id",
  "scale_factor",
  "index",
  "main",
  "active",
  "focus",
  "capture",
  "producer_id",
  "window_generation",
  "process_start_time",
]);

const SELF = { $dyn: "self_pid" };
// explorer pid 显式允许跨会话：本探针要在 Session 0 验证「跨会话 pid 的隔离」
// （applicationInfo / listWindows 必须为 null，processExecutablePath 仍可查询）；矩阵里默认只取同会话实例
const EXPLORER = { $dyn: "pid_of", image: "explorer.exe", crossSession: true };
const FG = { $dyn: "fg_pid" };

function parseCliArgs(argv) {
  const opts = {
    addon: undefined,
    electron: undefined,
    pids: [],
    out: undefined,
    label: "",
    compare: [],
    timeoutMs: 120000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--addon") opts.addon = argv[++i];
    else if (a.startsWith("--addon=")) opts.addon = a.slice("--addon=".length);
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a.startsWith("--electron=")) opts.electron = a.slice("--electron=".length);
    else if (a === "--pids")
      opts.pids = String(argv[++i] ?? "")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter(Number.isFinite);
    else if (a.startsWith("--pids="))
      opts.pids = a
        .slice("--pids=".length)
        .split(",")
        .map((s) => Number(s.trim()))
        .filter(Number.isFinite);
    else if (a === "--out") opts.out = argv[++i];
    else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
    else if (a === "--label") opts.label = String(argv[++i] ?? "");
    else if (a.startsWith("--label=")) opts.label = a.slice("--label=".length);
    else if (a === "--timeout-ms") opts.timeoutMs = Number(argv[++i]) || 120000;
    else if (a === "--compare") {
      let j = i + 1;
      for (; j < argv.length && !argv[j].startsWith("--"); j += 1) opts.compare.push(argv[j]);
      i = j - 1;
    } else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

// 探针调用清单：key 是报告里的稳定标识，diff 只认 key 不认顺序
function buildCalls(extraPids) {
  const calls = [];
  const add = (key, method, args = [], note = "", volatile = false) =>
    calls.push({ key, method, args, note, volatile });
  add("startupError", "startupError");
  add("isInteractiveSession", "isInteractiveSession");
  add("isTrusted", "isTrusted");
  add("probeAccessibility", "probeAccessibility");
  add("probeAccessibilityStatus", "probeAccessibilityStatus");
  add("screenCaptureStatus", "screenCaptureStatus");
  add("isScreenCaptureSupported", "isScreenCaptureSupported");
  add("dpiAwarenessInfo", "dpiAwarenessInfo");
  add("processExecutablePath()", "processExecutablePath", [], "无参");
  add("processExecutablePath(self)", "processExecutablePath", [SELF]);
  add("processExecutablePath(explorer)", "processExecutablePath", [EXPLORER]);
  add("processExecutablePath(4)", "processExecutablePath", [4]);
  add("processExecutablePath(999999999)", "processExecutablePath", [999999999]);
  add("isTargetElevated(self)", "isTargetElevated", [SELF]);
  add("isTargetElevated(explorer)", "isTargetElevated", [EXPLORER]);
  add("isTargetElevated(4)", "isTargetElevated", [4]);
  add("isTargetElevated(999999999)", "isTargetElevated", [999999999]);
  for (const pid of extraPids) add(`isTargetElevated(${pid})`, "isTargetElevated", [pid]);
  add("applicationInfo(explorer)", "applicationInfo", [EXPLORER]);
  add("listApplications", "listApplications");
  add("listWindows(self)", "listWindows", [SELF]);
  add("listWindows(explorer)", "listWindows", [EXPLORER]);
  add("listWindows(0)", "listWindows", [0]);
  for (const pid of extraPids) add(`listWindows(${pid})`, "listWindows", [pid]);
  add("displays", "displays");
  add('readElement("bogus")', "readElement", ["bogus"]);
  add("captureApp(999999999)", "captureApp", [999999999]);
  // 补充调用（排在规定清单之后，不影响上面任何一项的前序状态）
  // 前台根窗口与光标位置随时刻变化：只比类型标签（值变化放行，返回类型/形态不同仍判差异）
  add("getForegroundRootWindowId", "getForegroundRootWindowId", [], "补充", true);
  add("cursorPoint", "cursorPoint", [], "补充", true);
  add("applicationInfo(self)", "applicationInfo", [SELF], "补充");
  add("applicationInfo(fg)", "applicationInfo", [FG], "补充");
  add("captureApp(explorer)", "captureApp", [EXPLORER], "补充");
  return calls;
}

// 同进程多窗口合并统计：listApplications 里同一 pid 出现几次（官方按进程合并为 1 条，我方 W10 按窗口逐条）
function deriveMergeStats(appsValue, windowsValue) {
  const apps = Array.isArray(appsValue) ? appsValue : [];
  const byPid = new Map();
  for (const a of apps) {
    const pid = a && typeof a === "object" ? a.pid : null;
    if (typeof pid !== "number") continue;
    byPid.set(pid, (byPid.get(pid) ?? 0) + 1);
  }
  const multi = [...byPid.entries()]
    .filter(([, n]) => n > 1)
    .map(([pid, n]) => ({ pid, entries: n }));
  return {
    listApplications: {
      entries: apps.length,
      distinctPids: byPid.size,
      sameProcessMultiWindow: multi,
      nameNullCount: apps.filter((a) => a && a.name === null).length,
      nameEmptyStringCount: apps.filter((a) => a && a.name === "").length,
      keySets: [
        ...new Set(
          apps.filter((a) => a && typeof a === "object").map((a) => Object.keys(a).join(",")),
        ),
      ],
    },
    listWindowsExplorer: Array.isArray(windowsValue)
      ? {
          entries: windowsValue.length,
          keySets: [
            ...new Set(
              windowsValue
                .filter((w) => w && typeof w === "object")
                .map((w) => Object.keys(w).join(",")),
            ),
          ],
        }
      : null,
  };
}

async function runSingle(opts) {
  const addonPath = path.resolve(opts.addon);
  if (!fs.existsSync(addonPath)) {
    console.error(`addon 不存在: ${addonPath}`);
    process.exit(2);
  }
  const electronPath = resolveElectronHost(opts.electron);
  const host = new WinParityHost({
    label: "startup-state",
    addonPath,
    electronPath,
    defaultTimeoutMs: opts.timeoutMs,
  });
  const startedAt = new Date().toISOString();
  let bootError = null;
  let facts = null;
  let steps = null;
  let seqError = null;
  const calls = buildCalls(opts.pids);
  try {
    await host.start();
    try {
      facts = await host.facts();
    } catch (err) {
      facts = { ok: false, error: String(err?.message ?? err).slice(0, 240) };
    }
    const res = await host.sequence(
      calls.map((c) => ({ label: c.key, method: c.method, args: c.args, asyncCapMs: 15000 })),
      { asyncCapMs: 15000, timeoutMs: opts.timeoutMs },
    );
    if (Array.isArray(res.steps)) steps = res.steps;
    else seqError = res;
  } catch (err) {
    bootError = String(err?.message ?? err);
  } finally {
    await host.close();
  }

  const records = [];
  for (let i = 0; i < calls.length; i += 1) {
    const c = calls[i];
    const s = steps ? steps[i] : null;
    const rec = {
      key: c.key,
      method: c.method,
      note: c.note,
      volatile: c.volatile,
      kind: s ? s.kind : "no_result",
    };
    if (s && s.ms !== undefined) rec.ms = s.ms;
    if (s && s.reason) rec.reason = s.reason;
    if (s && s.kind === "skipped") {
      rec.skipped = true;
    } else if (s && s.value !== undefined) {
      rec.value = s.value;
      let plain;
      try {
        plain = JSON.stringify(deserValue(s.value), (_k, v) =>
          typeof v === "bigint" ? `${v}n` : v,
        );
      } catch (err) {
        plain = `<unserializable: ${String(err?.message ?? err)}>`;
      }
      rec.plainJson = plain;
    }
    if (s && s.thrown !== undefined) {
      rec.thrown = s.thrown;
      rec.plainJson = summarizeCallResult(s);
    }
    if (s && (s.kind === "crashed" || s.kind === "timeout")) rec.error = s.error;
    records.push(rec);
  }

  const byKey = new Map(records.map((r) => [r.key, r]));
  const val = (key) =>
    byKey.get(key) && byKey.get(key).value ? deserValue(byKey.get(key).value) : undefined;
  const report = {
    probe: "probe-win-startup-state",
    probeVersion: PROBE_VERSION,
    startedAt,
    finishedAt: new Date().toISOString(),
    label: opts.label,
    addon: addonPath,
    electron: electronPath,
    bootError,
    sequenceError: seqError ? { kind: seqError.kind, error: seqError.error } : null,
    host: host.workerInfo
      ? {
          pid: host.workerInfo.pid,
          arch: host.workerInfo.arch,
          node: host.workerInfo.node,
          electron: host.workerInfo.electron,
        }
      : null,
    desktopFacts: facts,
    // 规定清单的调用结果（typed 树 + plainJson），顺序即调用顺序
    calls: records,
    // 派生统计：同进程多窗口合并条数、name 为 null / "" 的条数、返回对象键集
    derived: deriveMergeStats(val("listApplications"), val("listWindows(explorer)")),
    sessionState: {
      startupError: byKey.get("startupError")?.plainJson ?? null,
      isInteractiveSession: byKey.get("isInteractiveSession")?.plainJson ?? null,
      isTrusted: byKey.get("isTrusted")?.plainJson ?? null,
      probeAccessibility: byKey.get("probeAccessibility")?.plainJson ?? null,
      probeAccessibilityStatus: byKey.get("probeAccessibilityStatus")?.plainJson ?? null,
      screenCaptureStatus: byKey.get("screenCaptureStatus")?.plainJson ?? null,
      dpiAwarenessInfo: byKey.get("dpiAwarenessInfo")?.plainJson ?? null,
    },
  };
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  }
  return report;
}

// 单次调用的载荷：抛错时差异在 thrown，返回时在 value，其余（skipped / crashed / timeout）给 kind+reason+error
function payloadOf(c) {
  if (c.thrown !== undefined) return { thrown: c.thrown };
  if (c.value !== undefined) return { value: c.value };
  return { kind: c.kind, reason: c.reason, error: c.error };
}

function synthDiff(o, r, reason) {
  return { path: "$", orig: payloadOf(o), rebuilt: payloadOf(r), reason };
}

// 真实拿到了结果的调用态（返回 / 抛错 / Promise 结果）；no_result / skipped / missing / crashed / timeout 都不算
const EFFECTIVE_KINDS = new Set([
  "sync_return",
  "sync_throw",
  "promise_resolved",
  "promise_rejected",
  "promise_pending",
]);

function runCompare(officialPath, oursPath, outPath) {
  const load = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
  const official = load(officialPath);
  const ours = load(oursPath);
  const officialCalls = new Map((official.calls ?? []).map((c) => [c.key, c]));
  const oursCalls = new Map((ours.calls ?? []).map((c) => [c.key, c]));
  // 报告级错误显式判失败：两侧都因宿主错配 / DLL 损坏而 bootError 时，所有调用都是 no_result，
  // 若只比键交集会因「两侧同样没有结果」而假绿
  const bootError = { official: official.bootError ?? null, ours: ours.bootError ?? null };
  const sequenceError = {
    official: official.sequenceError ?? null,
    ours: ours.sequenceError ?? null,
  };
  const hasBootOrSeqError = Boolean(
    bootError.official || bootError.ours || sequenceError.official || sequenceError.ours,
  );
  const keys = [...new Set([...officialCalls.keys(), ...oursCalls.keys()])].filter(
    (k) => officialCalls.has(k) && oursCalls.has(k),
  );
  const onlyOfficial = [...officialCalls.keys()].filter((k) => !oursCalls.has(k));
  const onlyOurs = [...oursCalls.keys()].filter((k) => !officialCalls.has(k));
  const rows = [];
  const realDiffs = [];
  const invalidRows = [];
  let volatileTypeDiffs = 0;
  let equal = 0;
  let bothSkipped = 0;
  let effectiveCompared = 0;
  for (const key of keys) {
    const o = officialCalls.get(key);
    const r = oursCalls.get(key);
    if (EFFECTIVE_KINDS.has(o.kind) && EFFECTIVE_KINDS.has(r.kind)) effectiveCompared += 1;
    else invalidRows.push({ key, kind: [o.kind, r.kind] });
    // 易变键（pid / window_id / title / bounds …）只比类型标签，其余键逐值精确；
    // 标记为 volatile 的整次调用（前台根窗口 / 光标位置）只比返回类型
    const cmp = compareCallResults(
      { kind: o.kind, value: o.value, thrown: o.thrown, reason: o.reason, error: o.error },
      { kind: r.kind, value: r.value, thrown: r.thrown, reason: r.reason, error: r.error },
      o.volatile || r.volatile ? { compareMode: "type_only" } : { volatileKeys: VOLATILE_KEYS },
    );
    const isSkip = Boolean(cmp.skipped);
    const row = {
      key,
      kind: [o.kind, r.kind],
      volatile: Boolean(o.volatile || r.volatile),
      status: isSkip ? "SKIPPED" : cmp.match === true ? "MATCH" : "DIFF",
      match: isSkip ? null : cmp.match === true,
      skipped: isSkip,
      reason: cmp.reason,
    };
    if (isSkip) {
      // 两侧同跳过（如 Session 0 无前台窗口）属于未验证，单独计 bothSkipped，不计入 keysEqual 也不计入 realDiffs
      bothSkipped += 1;
    } else if (cmp.match === true) {
      equal += 1;
    } else {
      // 结构化差异明细：compareCallResults 在每个不一致分支都填 diffs（键集 / 返回形态 / 抛错 / 类型 / 值差异）；
      // 若仍为空，则基于原因串与两侧载荷（thrown 优先于 value）合成一条，保证控制台与 JSON 都不丢明细
      row.diffs = cmp.diffs && cmp.diffs.length ? cmp.diffs : [synthDiff(o, r, cmp.reason)];
      // volatile 调用已按 type_only 豁免了值变化：仍不一致说明返回类型/形态根本不同（如 Session 0 下
      // cursorPoint 官方 null、我方 {x,y}），必须计入 realDiffs 以触发非零退出码，不得放行
      if (row.volatile) volatileTypeDiffs += 1;
      realDiffs.push(row);
    }
    rows.push(row);
  }
  const derivedEqual = JSON.stringify(official.derived) === JSON.stringify(ours.derived);
  const summary = {
    probe: "probe-win-startup-state --compare",
    official: {
      path: officialPath,
      label: official.label,
      host: official.host,
      session: official.desktopFacts?.session,
    },
    ours: {
      path: oursPath,
      label: ours.label,
      host: ours.host,
      session: ours.desktopFacts?.session,
    },
    keysCompared: keys.length,
    keysEqual: equal,
    // 两侧都拿到真实结果的键数；为 0 说明这份对比没有验证任何东西
    effectiveCompared,
    bothSkipped,
    invalidRows,
    bootError,
    sequenceError,
    hasBootOrSeqError,
    realDiffs: realDiffs.length,
    // 已计入 realDiffs 的子集：volatile 调用（只比类型）下的返回类型/形态差异
    volatileTypeDiffs,
    onlyInOfficial: onlyOfficial,
    onlyInOurs: onlyOurs,
    derivedEqual,
  };
  // 通过判据：无差异 + derived 相等 + 键集合一致（无单侧键）+ 交集非空 + 至少一个键拿到了真实结果 + 无报告级错误。
  // 任一不满足都不得以退出码 0 放行
  const failures = [];
  if (hasBootOrSeqError) failures.push("boot/sequence error");
  if (keys.length === 0) failures.push("empty key intersection");
  if (onlyOfficial.length > 0) failures.push(`only-in-official=[${onlyOfficial.join(",")}]`);
  if (onlyOurs.length > 0) failures.push(`only-in-ours=[${onlyOurs.join(",")}]`);
  if (keys.length > 0 && effectiveCompared === 0)
    failures.push("no key with effective results on both sides");
  if (realDiffs.length > 0) failures.push(`realDiffs=${realDiffs.length}`);
  if (!derivedEqual) failures.push("derived differs");
  summary.failures = failures;
  summary.compareOk = failures.length === 0;
  const report = { summary, rows, derived: { official: official.derived, ours: ours.derived } };
  if (outPath) {
    const p = path.resolve(outPath);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(report, null, 2));
  }
  const brief = (v, max = 150) => {
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  };
  console.log(`\n=== startup-state compare ===`);
  console.log(
    `official : ${officialPath} [${official.label ?? ""}] session=${summary.official.session ?? "?"} host=${official.host ? `${official.host.arch} node ${official.host.node}` : "n/a"}`,
  );
  console.log(
    `ours     : ${oursPath} [${ours.label ?? ""}] session=${summary.ours.session ?? "?"} host=${ours.host ? `${ours.host.arch} node ${ours.host.node}` : "n/a"}`,
  );
  console.log(
    `keys     : ${equal}/${effectiveCompared} exact-equal (skipped=${bothSkipped}, total=${keys.length}; volatile keys compared by type) | only-official=${onlyOfficial.length} only-ours=${onlyOurs.length}`,
  );
  console.log(`derived  : ${derivedEqual ? "EQUAL" : "DIFF"}`);
  console.log(
    `REAL DIFF: ${realDiffs.length} (其中 volatile 调用的类型/形态差异: ${volatileTypeDiffs})`,
  );
  if (hasBootOrSeqError) {
    console.log(
      `  ! BOOT/SEQUENCE ERROR: official.bootError=${brief(bootError.official)} ours.bootError=${brief(bootError.ours)}`,
    );
    console.log(
      `    official.sequenceError=${brief(sequenceError.official)} ours.sequenceError=${brief(sequenceError.ours)}`,
    );
  }
  if (keys.length === 0)
    console.log(
      `  ! 键交集为空：official=${[...officialCalls.keys()].join(",") || "(none)"} ours=${[...oursCalls.keys()].join(",") || "(none)"}`,
    );
  if (onlyOfficial.length) console.log(`  ! only-in-official: ${onlyOfficial.join(", ")}`);
  if (onlyOurs.length) console.log(`  ! only-in-ours    : ${onlyOurs.join(", ")}`);
  for (const ir of invalidRows.slice(0, 12)) {
    const isBothSkip = ir.kind[0] === "skipped" && ir.kind[1] === "skipped";
    console.log(
      isBothSkip
        ? `  ~ 两侧同跳过(未验证): ${ir.key}`
        : `  ! 无有效结果: ${ir.key} kind=${JSON.stringify(ir.kind)}`,
    );
  }
  // 每个差异键先打印原因串，再打印最多 6 条结构化明细——即使明细为空也不会静默
  for (const row of realDiffs) {
    console.log(`  ! ${row.key}: ${brief(row.reason, 220)}`);
    for (const d of row.diffs.slice(0, 6)) {
      console.log(`      @ ${d.path}: official=${brief(d.orig)} ours=${brief(d.rebuilt)}`);
    }
  }
  if (!derivedEqual) {
    console.log(`  ! derived: official=${brief(official.derived, 300)}`);
    console.log(`            ours    =${brief(ours.derived, 300)}`);
  }
  console.log(
    `COMPARE VERDICT: ${summary.compareOk ? "PASS" : "FAIL"}${failures.length ? ` (${failures.join("; ")})` : ""}`,
  );
  if (outPath) console.log(`JSON 差异报告已写入: ${path.resolve(outPath)}`);
  return summary;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.compare.length > 0) {
    if (opts.compare.length !== 2) {
      console.error("用法: --compare <official.json> <ours.json>");
      process.exit(2);
    }
    const summary = runCompare(opts.compare[0], opts.compare[1], opts.out);
    process.exit(summary.compareOk ? 0 : 1);
  }
  if (!opts.addon) {
    console.error(
      "用法: node probe-win-startup-state.mjs --addon <ax_native.node> [--electron <exe>] [--pids a,b,c] [--out r.json] [--label t] | --compare <official.json> <ours.json>",
    );
    process.exit(2);
  }
  const report = await runSingle(opts);
  const brief = (s, max = 110) => {
    const t = String(s ?? "");
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };
  console.log(`\n=== startup-state (${opts.label || "unlabelled"}) ===`);
  console.log(`addon    : ${report.addon}`);
  console.log(`electron : ${report.electron}`);
  console.log(
    `host     : ${report.host ? `${report.host.arch} node ${report.host.node} electron ${report.host.electron ?? "n/a"} pid ${report.host.pid}` : "n/a"}`,
  );
  const f = report.desktopFacts;
  console.log(
    `desktop  : ${f?.ok ? `session=${f.session} fgPid=${f.fgPid} visibleWindows=${f.visibleWindowCount} iconic=${f.iconicWindowCount} explorer=${(f.explorerPids ?? []).map((p) => `${p.pid}@${p.sessionId}`).join("/") || "-"} taskbar=${f.taskbar ? `${f.taskbar.width}x${f.taskbar.height}@${f.taskbar.x},${f.taskbar.y}` : "none"}` : `facts unavailable: ${f?.error ?? "n/a"}`}`,
  );
  if (report.bootError) console.log(`BOOT_ERROR: ${report.bootError}`);
  for (const c of report.calls) {
    console.log(
      `${c.key.padEnd(34)} ${String(c.kind).padEnd(14)} ${brief(c.plainJson ?? c.reason ?? c.error ?? "", 120)}`,
    );
  }
  console.log(`derived  : ${brief(JSON.stringify(report.derived), 400)}`);
  if (opts.out) console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  // 单边探针自身跑通即 0（内容差异由 --compare 判定）；但报告级错误必须非零：
  // 3 = addon 加载失败（bootError），4 = 序列失败或没有任何一次调用拿到真实结果——
  // 否则一份全是 no_result 的报告会被下游拿去 --compare
  if (report.sequenceError) console.log(`SEQUENCE_ERROR: ${JSON.stringify(report.sequenceError)}`);
  const effective = report.calls.filter((c) => EFFECTIVE_KINDS.has(c.kind)).length;
  process.exit(report.bootError ? 3 : report.sequenceError || effective === 0 ? 4 : 0);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error("[probe-win-startup-state] FATAL:", err?.stack ?? err);
    process.exit(2);
  });
}
