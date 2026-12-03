#!/usr/bin/env node
/**
 * W14b+W14c 专项真机双端对照探针：后台防抢焦盾 / UIA 4s 看门狗 / 假句柄零副作用 / RichEdit 与 PostMessage 写回梯。
 *
 * 在同一台 Win11 交互桌面（Session 1）下，以两个隔离 ELECTRON_RUN_AS_NODE=1 宿主进程分别加载官方 ZCode 4.0.0
 * ax_native.node 与我方 ax_native_win.node，合成靶窗助手（probe-win-surface-host-matrix.mjs 导出的
 * WinTargetHelper：PowerShell + C# RegisterClassExW / CreateWindowExW）按需造窗，逐值对照：
 *   - A1 后台防抢焦回归：合成前景窗置前、记事本（经典 Notepad 类）与系统设置（ApplicationFrameWindow，拉不起来时记
 *     INFO 跳过）置于后台；对后台窗先串行、再并发执行 postMessageClickAsync / elementPatternCallAsync /
 *     setValueReadbackAsync / elementValueReadAsync，驱动侧以最快速度轮询 GetForegroundWindow 与目标窗 WS_DISABLED：
 *     全程前台窗不变；非 UWP 宿主（Notepad）全程 IsWindowEnabled===TRUE；UWP 宿主在操作前后处于启用态
 *     （官方对 UWP/WinUI3/Chromium 根窗在操作期间套 EnableWindow(FALSE) 护盾属设计行为，中段采样只记 INFO）。
 *   - A2 UIA 4s 看门狗隔离：合成靶窗的独立 UI 线程故意阻塞消息循环 8 秒（IsHungAppWindow 假死窗），双端分别发
 *     UIA 异步调用，宿主内以 10ms 间隔测 Node 主线程事件循环心跳：两侧都在 ~4s 内干净返回、主线程无假死；
 *     假死前后各做一次对照调用证明元素句柄本身有效。
 *   - A3 hitTestInvokeAtPointAsync 假句柄零副作用：[999999123, 999999, 10, 10]，调用前后 explorer / 桌面窗口数
 *     与前台窗完全不变（零打开回收站）。
 *   - A4 RichEdit / 15 动作别名 / invokeAcceleratorAsync / selectText / PostMessage 真实写回：记事本编辑区与合成
 *     RICHEDIT50W / Edit / 只读 Edit 上验证 setValueReadbackAsync（path / writeOk / before / after /
 *     focus_unchanged / dispatch_status）、elementValueReadAsync、elementPatternCallAsync（未知 pattern 同步 false
 *     与 legacy）、performAction 别名全集、selectText 区间全集（合成控件经 EM_GETSEL 读回真实选区）、
 *     invokeAcceleratorAsync（记事本 Ctrl+F 真实拉起 #32770 查找对话框）以及 PostMessageChar/Key 的真实写入效果。
 *
 * 用法：
 *   node probe-win-async-uia-postmessage.mjs --orig <官方 ax_native.node> --rebuilt <我方 ax_native_win.node> \
 *     --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 30000] [--no-settings]
 *   node probe-win-async-uia-postmessage.mjs --selftest    # 纯函数自测（不依赖 Windows）
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { ElectronAddonHost, invokeAddonMethod, runProbeWorker, WinDesktopTool, isAppWindow } from "./probe-win-capture-composite.mjs";
import {
  stableJson,
  same,
  jsonable,
  checkEqual,
  checkInfo,
  expectBoth,
  summarizeChecks,
  callEntry,
  dismissNags,
  waitFor,
  launchNotepad,
  closeNotepad,
  findPopup,
  editPoint,
  WinTargetHelper,
  WIN_STYLE,
  WIN_EX_STYLE,
} from "./probe-win-surface-host-matrix.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-async-uia-postmessage";
const PROBE_VERSION = 1;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);
const VK_ESCAPE = 0x1b;
const VK_F = 0x46;
const WS_DISABLED = 0x08000000;
const exeBasename = (exe) => (typeof exe === "string" ? exe.split(/[\\/]/).pop().toLowerCase() : "");

// =============================================================================
// Worker 侧：事件循环心跳与场景（隔离 ELECTRON_RUN_AS_NODE=1 宿主内）
// =============================================================================

function startHeartbeat(intervalMs = 10) {
  const samples = [];
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    samples.push(Math.max(0, now - last - intervalMs));
    last = now;
  }, intervalMs);
  return {
    stop() {
      clearInterval(timer);
      const sorted = [...samples].sort((x, y) => x - y);
      const at = (q) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
      return {
        samples: samples.length,
        maxLagMs: round1(sorted.length ? sorted[sorted.length - 1] : 0),
        p95LagMs: round1(at(0.95)),
        over50: samples.filter((x) => x > 50).length,
        over250: samples.filter((x) => x > 250).length,
      };
    },
  };
}

// BigInt 句柄在 NDJSON 里以 {$handle: "<十进制串>"} 传递，进宿主后还原
function decodeArgs(args) {
  return (args ?? []).map((a) => (a && typeof a === "object" && typeof a.$handle === "string" ? BigInt(a.$handle) : a));
}
const handleArg = (handle) => ({ $handle: String(handle) });

const ASYNC_SCENARIOS = {
  // elementAtPoint(x,y) → winAxElementFromToken(ref)：同一元素上取一个独立 AddRef 句柄（调用方负责 release）
  async handleChain(p, { addon }) {
    const element = await callEntry(addon, "elementAtPoint", [p.x, p.y], 5000);
    const ref = element.value?.ref;
    const fromToken = typeof ref === "string" && ref.length > 0 ? await callEntry(addon, "winAxElementFromToken", [ref], 5000) : null;
    return { element, fromToken };
  },
  async release(p, { addon }) {
    return callEntry(addon, "winAxElementRelease", [BigInt(p.handle)], 5000);
  },
  async seq(p, { addon }) {
    const items = [];
    for (const c of p.calls ?? []) items.push({ id: c.id, ...(await callEntry(addon, c.method, decodeArgs(c.args), c.asyncCapMs ?? 8000)) });
    return { items };
  },
  // 并发：全部调用同时发出，期间以 heartbeatMs 间隔测主线程心跳
  async burst(p, { addon }) {
    const hb = startHeartbeat(p.heartbeatMs ?? 10);
    const items = await Promise.all((p.calls ?? []).map((c) => callEntry(addon, c.method, decodeArgs(c.args), c.asyncCapMs ?? 8000).then((r) => ({ id: c.id, ...r }))));
    return { items, heartbeat: hb.stop() };
  },
  // 单次调用 + 心跳 + 精确耗时（capMs 内未落定记 promise_pending）
  async single(p, { addon }) {
    const hb = startHeartbeat(p.heartbeatMs ?? 10);
    const t0 = performance.now();
    const entry = await callEntry(addon, p.method, decodeArgs(p.args), p.capMs ?? 12000);
    return { entry, elapsedMs: round1(performance.now() - t0), heartbeat: hb.stop() };
  },
};

// =============================================================================
// 纯函数（自测覆盖）
// =============================================================================

/** 一次调用结果的不变量摘要：同步/异步口径 + ok / error / result / axError / dispatch_status / path。 */
export function outcomeKey(entry) {
  if (!entry) return null;
  const v = entry.value;
  if (v === false || v === true || v === null || v === undefined) return { kind: entry.kind, value: v === undefined ? "<undefined>" : v };
  if (typeof v !== "object") return { kind: entry.kind, value: typeof v };
  const out = { kind: entry.kind };
  for (const k of ["ok", "error", "result", "axError", "pattern_absent", "writeOk", "path", "dispatch_status", "focus_unchanged"]) {
    if (k in v) out[k] = v[k] ?? null;
  }
  return out;
}

/** 采样序列的判定摘要：前台窗是否恒定、调用中/调用后（settle）WS_DISABLED 采样数、目标窗在场采样数。 */
export function summarizeSamples(samples, { baselineFg, targetH }) {
  const fgs = [...new Set(samples.map((s) => s.fg))];
  const inFlight = samples.filter((s) => !s.postCall);
  const postCall = samples.filter((s) => s.postCall === true);
  return {
    count: samples.length,
    fgDistinct: fgs,
    fgStable: fgs.length === 1 && fgs[0] === baselineFg,
    targetPresent: samples.filter((s) => s.present).length,
    disabledSamples: samples.filter((s) => s.present && s.disabled).length,
    inFlightDisabledSamples: inFlight.filter((s) => s.present && s.disabled).length,
    postCallCount: postCall.length,
    postCallDisabledSamples: postCall.filter((s) => s.present && s.disabled).length,
  };
}

/** selectText 区间全集（含边界）：[start, end)。 */
export const SELECT_RANGES = Object.freeze([
  ["all", 0, -1],
  ["prefix", 0, 3],
  ["middle", 2, 5],
  ["caret-start", 0, 0],
  ["caret-end", 4, 4],
  ["reversed", 5, 2],
  ["negative-both", -1, -1],
  ["start-negative", -2, 2],
  ["end-beyond", 0, 9999],
  ["both-beyond", 9999, 10000],
  ["empty-at-end", 16, 16],
]);

/** 官方 4.0.0 .rdata 可见别名 9 个 + 蓝图「6 组 15 别名」的其余候选 + 不认识的别名；两侧逐个别名返回必须一致。 */
export const ACTION_ALIASES = Object.freeze([
  "press",
  "click",
  "invoke",
  "toggle",
  "expand",
  "collapse",
  "select",
  "scroll_into_view",
  "scrollintoview",
  "focus",
  "set_focus",
  "raise",
  "clear",
  "copy",
  "cut",
  "paste",
  "undo",
  "redo",
  "delete",
  "select_all",
  "selectall",
  "long_press",
  "double_click",
  "context_click",
  "show_menu",
  "scroll_up",
  "scroll_down",
  "bogus_action_97",
]);

export const PATTERN_NAMES = Object.freeze(["invoke", "invoke_double", "legacy", "toggle", "expand", "collapse", "focus", "select", "scroll", "value", "window", "unknown_pattern_97"]);

/** 别名全集的结果词表（census）：ok 与 axError 的组合集合，两侧必须相等。 */
export function aliasCensus(items) {
  const set = new Set();
  for (const it of items ?? []) {
    const v = it.value;
    if (v && typeof v === "object") set.add(`${v.ok === true ? "ok" : "fail"}:${v.axError ?? ""}`);
    else set.add(`${it.kind}:${String(v)}`);
  }
  return [...set].sort();
}

function isTimeoutOutcome(entry) {
  const text = JSON.stringify(entry?.value ?? null);
  return /\btimeout\b/.test(text);
}

// =============================================================================
// 驱动侧：合成靶窗规格与夹具
// =============================================================================

const TOP_STYLE = WIN_STYLE.OVERLAPPEDWINDOW | WIN_STYLE.VISIBLE | WIN_STYLE.CLIPCHILDREN;
const TOP_EX = WIN_EX_STYLE.APPWINDOW | WIN_EX_STYLE.WINDOWEDGE;
const CHILD_STYLE = WIN_STYLE.CHILD | WIN_STYLE.VISIBLE | WIN_STYLE.MULTILINE | WIN_STYLE.AUTOVSCROLL | WIN_STYLE.VSCROLL;

export const ASYNC_WINDOW_SPECS = Object.freeze([
  { name: "blocker", cls: "DroraProbeForeground", title: "W14ProbeForeground", style: TOP_STYLE, ex: TOP_EX, x: 60, y: 60, w: 520, h: 360 },
  { name: "richHost", cls: "DroraProbeRichHost", title: "W14Probe rich host", style: TOP_STYLE, ex: TOP_EX, x: 700, y: 120, w: 480, h: 520 },
  {
    name: "richEdit",
    cls: "RICHEDIT50W",
    title: "",
    style: CHILD_STYLE,
    ex: WIN_EX_STYLE.CLIENTEDGE,
    x: 12,
    y: 12,
    w: 440,
    h: 140,
    parent: "richHost",
    text: "W14 rich seed",
  },
  { name: "plainEdit", cls: "Edit", title: "", style: CHILD_STYLE, ex: WIN_EX_STYLE.CLIENTEDGE, x: 12, y: 170, w: 440, h: 140, parent: "richHost", text: "W14 edit seed" },
  {
    name: "roEdit",
    cls: "Edit",
    title: "",
    style: CHILD_STYLE | WIN_STYLE.READONLY,
    ex: WIN_EX_STYLE.CLIENTEDGE,
    x: 12,
    y: 328,
    w: 440,
    h: 80,
    parent: "richHost",
    text: "W14 readonly seed",
  },
  { name: "menuHost", cls: "DroraProbeMenuHost", title: "W14Probe menu host", style: TOP_STYLE, ex: TOP_EX, x: 1240, y: 140, w: 420, h: 260, menu: true },
]);

function centerOf(rect) {
  const [x, y, w, h] = rect;
  return [Math.round(x + w * 0.5), Math.round(y + h * 0.5)];
}

async function scenario(host, name, params, timeoutMs) {
  const res = await host.request({ op: "scenario", name, params }, timeoutMs);
  if (!res || res.ok !== true) return { error: res?.error ?? (res?.timeout ? "worker timeout" : "no_result") };
  return res.value;
}

// =============================================================================
// 场景
// =============================================================================

function buildScenarios(ctx) {
  const { tool, targets, H, np, opTimeoutMs, helperPid, settings, screen } = ctx;
  const eqFor = (single) => (id, o, r, note = null, info = null) =>
    single ? checkInfo(`${id}（单边模式未做双端比对）`, null, null, note) : checkEqual(id, o, r, note, info);
  const infoRow = (id, official, rebuilt, note = null) => ({ id, kind: "equal", status: "INFO", side: "both", official, rebuilt, ...(note ? { note } : {}) });
  const SAMPLE_MAX_MS = 60000;

  // 驱动侧轮询：在 worker 场景执行期间以最快速度采样前台窗与目标窗样式
  async function runSampled(host, name, params, { targetH, settle = true }) {
    let settled = false;
    let reply = null;
    const req = host
      .request({ op: "scenario", name, params }, SAMPLE_MAX_MS + 5000)
      .then((r) => {
        reply = r;
        settled = true;
      })
      .catch((e) => {
        reply = { ok: false, error: String(e?.message ?? e) };
        settled = true;
      });
    const samples = [];
    const t0 = Date.now();
    let f = await tool.facts();
    const push = (facts, postCall = false) => {
      const w = facts.windows.find((x) => x.h === targetH);
      samples.push({ fg: facts.fg, present: Boolean(w), disabled: Boolean(w) && (w.st & WS_DISABLED) !== 0, postCall });
    };
    push(f, false);
    while (!settled && Date.now() - t0 < SAMPLE_MAX_MS) {
      f = await tool.facts();
      push(f, false);
    }
    await req;
    if (settle) {
      for (let i = 0; i < 6; i += 1) {
        await sleep(25);
        push(await tool.facts(), true);
      }
    }
    return { reply, samples };
  }

  async function chainAt(host, x, y) {
    const c = await scenario(host, "handleChain", { x, y }, opTimeoutMs);
    if (!c || c.error) return { error: c?.error ?? "no_result" };
    // winAxElementFromToken 返回的 element 是 BigInt，经 jsonable() 序列为 { $bigint: "..." }
    const raw = c.fromToken?.value?.element;
    const handle =
      typeof raw === "string" || typeof raw === "number"
        ? String(raw)
        : raw && typeof raw === "object" && typeof raw.$bigint === "string"
          ? raw.$bigint
          : null;
    return { element: c.element, fromToken: c.fromToken, handle, ref: c.element?.value?.ref ?? null, role: c.element?.value?.role ?? null };
  }

  return [
    {
      id: "A1-background-no-focus-steal",
      title: "后台防抢焦回归：合成前景窗置前，对后台记事本 / 设置串行 + 并发执行 Click / PatternCall / SetValueReadback / ValueRead，全程前台窗不变",
      async run({ host }) {
        const out = { targets: {} };
        for (const t of [
          { key: "notepad", h: np.h, pid: np.pid, uwp: false, point: editPoint(np), label: "记事本（Notepad 类，非 UWP）" },
          settings ? { key: "settings", h: settings.h, pid: settings.pid, uwp: true, point: centerOf(settings.exb ?? [settings.x, settings.y, settings.w, settings.hh]), label: "系统设置（ApplicationFrameWindow，UWP）" } : null,
        ]) {
          if (!t) continue;
          // 先短时把目标窗置前以保证 elementAtPoint 命中目标自身控件（而非遮挡其上的前景窗/弹窗），
          // 取到句柄后再把合成前景窗置前，使目标窗退居后台执行全部防抢焦回归调用。
          await dismissNags(tool);
          await tool.act([{ type: "focus", hwnd: t.h }], 350);
          const chain = await chainAt(host, t.point[0], t.point[1]);
          await tool.act([{ type: "focus", hwnd: H.blocker }], 400);
          const f0 = await tool.facts();
          const rec = { label: t.label, uwp: t.uwp, fgBaseline: f0.fg, blocker: H.blocker, point: t.point };
          rec.chain = { role: chain.role, ref: chain.ref, fromTokenOk: chain.fromToken?.value?.ok ?? null };
          if (!chain.handle) {
            rec.error = `no element handle at (${t.point.join(",")}): role=${chain.role}`;
            out.targets[t.key] = rec;
            continue;
          }
          const hd = handleArg(chain.handle);
          const calls = [
            { id: "postMessageClickAsync", method: "postMessageClickAsync", args: [t.h, t.pid, t.point[0], t.point[1], "left", 1] },
            { id: "elementPatternCallAsync:invoke", method: "elementPatternCallAsync", args: [hd, t.h, "invoke"] },
            { id: "setValueReadbackAsync", method: "setValueReadbackAsync", args: [hd, t.h, "W14-burst-value"] },
            { id: "elementValueReadAsync", method: "elementValueReadAsync", args: [hd, t.h] },
          ];
          // 串行：返回值逐值可比（不受并发门控调度影响）
          const seq = await runSampled(host, "seq", { calls }, { targetH: t.h });
          rec.sequential = { reply: seq.reply?.ok ? seq.reply.value : { error: seq.reply?.error ?? "no_result" }, samples: summarizeSamples(seq.samples, { baselineFg: f0.fg, targetH: t.h }) };
          // 并发：三次突发；返回值受并发门控调度影响，取「任一次两侧结果多重集相等」判等
          rec.concurrent = [];
          for (let i = 0; i < 3; i += 1) {
            await sleep(250);
            const b = await runSampled(host, "burst", { calls, heartbeatMs: 10 }, { targetH: t.h });
            const value = b.reply?.ok ? b.reply.value : { error: b.reply?.error ?? "no_result" };
            rec.concurrent.push({ items: value.items ?? null, heartbeat: value.heartbeat ?? null, error: value.error ?? null, samples: summarizeSamples(b.samples, { baselineFg: f0.fg, targetH: t.h }) });
          }
          await scenario(host, "release", { handle: chain.handle }, opTimeoutMs);
          rec.workerHeartbeat = rec.concurrent.map((c) => c.heartbeat?.maxLagMs ?? null);
          out.targets[t.key] = rec;
        }
        return out;
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        for (const key of ["notepad", "settings"]) {
          const o = single ? null : off.targets?.[key];
          const r = reb.targets?.[key];
          if (!r) {
            if (key === "settings") checks.push(infoRow("A1 系统设置：未拉起 ApplicationFrameWindow（可选靶）", null, null, "SKIPPED"));
            continue;
          }
          if ((!single && (!o || o.error)) || r.error) {
            checks.push(infoRow(`A1 ${r.label}：元素句柄夹具未成立`, o?.error ?? null, r.error ?? null, "SKIPPED"));
            continue;
          }
          const L = single ? r : o;
          const sides2 = (id, pick, pred, expected, ready = null) => expectBoth(id, pick, pred, expected, ready)(L, r, single);
          const title = `A1 ${r.label}`;
          // 串行：四个调用返回逐值一致
          const seqOf = (d) => (d.sequential.reply?.items ?? []).map((it) => ({ id: it.id, ...outcomeKey(it) }));
          checks.push(eq(`${title}：串行 4 个调用返回（click / patternCall / setValueReadback / valueRead）`, seqOf(L), seqOf(r)));
          const seqSample = (d) => ({ fgStable: d.sequential.samples.fgStable, fgDistinct: d.sequential.samples.fgDistinct, disabled: d.sequential.samples.disabledSamples, count: d.sequential.samples.count });
          checks.push(...sides2(`${title}：串行执行期间 GetForegroundWindow 全程不变`, seqSample, (v) => v.count >= 2 && v.fgStable === true, "fgStable===true"));
          // 官方 4.0.0 真机实证：ScopedBackgroundFocusShield 在调用进行期间对记事本与 UWP 均会瞬时 EnableWindow(FALSE)，
          // 退出时立即恢复；因此硬断言「全程前台不变 + 调用结束后 settle 6 次采样 IsWindowEnabled 恒为 TRUE（零护盾残留）」，
          // 调用进行中的瞬时 disabledSamples 记入 INFO 供双端观测。
          checks.push(
            ...sides2(
              `${title}：串行调用结束后护盾完全恢复（settle 期间 IsWindowEnabled 恒为 TRUE）`,
              (d) => ({ postCallCount: d.sequential.samples.postCallCount, postCallDisabled: d.sequential.samples.postCallDisabledSamples }),
              (v) => v.postCallCount >= 4 && v.postCallDisabled === 0,
              "postCallCount>=4, postCallDisabled===0",
            ),
          );
          // 并发：三次突发里任一次两侧「各调用结果摘要多重集 + 心跳是否无假死」相等即 PASS；全程前台不变与护盾零残留为硬断言
          const multi = (c) => stableJson((c.items ?? []).map((it) => ({ id: it.id, ...outcomeKey(it) })).sort((a, b) => stableJson(a).localeCompare(stableJson(b))));
          const anyEqual = single || (L.concurrent ?? []).some((c) => (r.concurrent ?? []).some((d) => multi(c) === multi(d)));
          checks.push(single ? checkInfo(`${title}：并发突发返回（单边模式未比对）`) : { id: `${title}：并发突发 4 个调用返回（三次中任一次两侧多重集相等）`, kind: "equal", status: anyEqual ? "PASS" : "FAIL", side: "both", official: (L.concurrent ?? []).map(multi), rebuilt: (r.concurrent ?? []).map(multi) });
          for (let i = 0; i < Math.max(L.concurrent?.length ?? 0, r.concurrent?.length ?? 0); i += 1) {
            const lc = L.concurrent?.[i];
            const rc = r.concurrent?.[i];
            if (!lc || !rc) continue;
            checks.push(
              ...expectBoth(`${title}：并发突发 #${i + 1} 期间 GetForegroundWindow 全程不变`, (d) => d.view?.samples, (v) => Boolean(v) && v.count >= 2 && v.fgStable === true, "fgStable===true")(single ? null : { view: lc }, { view: rc }, single),
            );
            checks.push(
              ...expectBoth(
                `${title}：并发突发 #${i + 1} 期间宿主主线程心跳最大延迟 ≤ 250ms`,
                (d) => d.view?.heartbeat,
                (v) => Boolean(v) && v.samples >= 3 && v.maxLagMs <= 250,
                "maxLagMs<=250",
              )(single ? null : { view: lc }, { view: rc }, single),
            );
            checks.push(
              ...expectBoth(
                `${title}：并发突发 #${i + 1} 结束后护盾完全恢复（settle 期间 IsWindowEnabled 恒为 TRUE）`,
                (d) => ({ postCallCount: d.view?.samples?.postCallCount, postCallDisabled: d.view?.samples?.postCallDisabledSamples }),
                (v) => v.postCallCount >= 4 && v.postCallDisabled === 0,
                "postCallCount>=4, postCallDisabled===0",
              )(single ? null : { view: lc }, { view: rc }, single),
            );
          }
          checks.push(infoRow(`${title}：并发突发返回原始值`, { official: single ? null : L.concurrent.map((c) => c.items), rebuilt: r.concurrent.map((c) => c.items) }));
          checks.push(infoRow(`${title}：调用进行中瞬时 WS_DISABLED 采样数（ScopedBackgroundFocusShield 观测）`, { official: single ? null : { seq: o.sequential.samples.inFlightDisabledSamples, bursts: o.concurrent.map((c) => c.samples.inFlightDisabledSamples) }, rebuilt: { seq: r.sequential.samples.inFlightDisabledSamples, bursts: r.concurrent.map((c) => c.samples.inFlightDisabledSamples) } }));
        }
        return checks;
      },
    },
    {
      id: "A2-watchdog-4s",
      title: "UIA 4s 看门狗隔离：合成靶窗独立 UI 线程阻塞消息循环 8s，双端 UIA 异步调用 ~4s 内干净返回且主线程心跳无假死",
      async run({ host }) {
        const hung = await targets.hang(0);
        const out = { hung };
        if (!hung.window || !hung.edit) {
          out.error = `hung window not created: ${hung.error ?? "unknown"}`;
          return out;
        }
        // 先置前阻塞窗保证 elementAtPoint 命中其 Edit，再挂起 8s
        await dismissNags(tool);
        await tool.act([{ type: "focus", hwnd: hung.window }], 350);
        // 阻塞窗上的 Edit 中心点：GetWindowRect 物理坐标
        const d = (await targets.describe([hung.edit]))[0];
        const [x, y] = [d.rect[0] + Math.round(d.rect[2] / 2), d.rect[1] + Math.round(d.rect[3] / 2)];
        out.editPoint = [x, y];
        const chain = await chainAt(host, x, y);
        out.chain = { role: chain.role, fromTokenOk: chain.fromToken?.value?.ok ?? null };
        if (!chain.handle) {
          out.error = `no element handle on hung edit: role=${chain.role}`;
          return out;
        }
        const hd = handleArg(chain.handle);
        const control = await scenario(host, "single", { method: "elementValueReadAsync", args: [hd, hung.window], heartbeatMs: 10, capMs: 12000 }, opTimeoutMs);
        out.control = control?.error ? control : { entry: control.entry, elapsedMs: control.elapsedMs, heartbeat: control.heartbeat };
        out.cases = [];
        for (const c of [
          { id: "elementValueReadAsync", method: "elementValueReadAsync", args: [hd, hung.window] },
          // 官方 4.0.0 真机实证：hitTestInvokeAtPointAsync 在派发 worker 前于主线程同步调用 WindowFromPoint（命中假死窗会阻塞至假死结束），
          // 因此 4s 看门狗的第二个被测入口选用同走 UIA MTA Worker 的 setValueReadbackAsync（含读回），两者均在 ~4s 触发看门狗且主线程零卡顿。
          { id: "setValueReadbackAsync", method: "setValueReadbackAsync", args: [hd, hung.window, "W14-HUNG-WRITE"] },
        ]) {
          await targets.hang(8000);
          await sleep(300);
          const before = await targets.hungInfo();
          const res = await scenario(host, "single", { ...c, heartbeatMs: 10, capMs: 12000 }, opTimeoutMs);
          out.cases.push({ id: c.id, before, res: res?.error ? { error: res.error } : res });
          // 等阻塞期结束（假死线程恢复泵消息）再做下一例
          await sleep(Math.max(0, 8600 - (res?.elapsedMs ?? 0)));
        }
        out.after = await scenario(host, "single", { method: "elementValueReadAsync", args: [hd, hung.window], heartbeatMs: 10, capMs: 12000 }, opTimeoutMs);
        await scenario(host, "release", { handle: chain.handle }, opTimeoutMs);
        return out;
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        const o = single ? null : off;
        const r = reb;
        if ((!single && (!o || o.error)) || !r || r.error) {
          checks.push(infoRow("A2 阻塞窗夹具未成立", o?.error ?? null, r?.error ?? null, "SKIPPED"));
          return checks;
        }
        const L = single ? r : o;
        const sides2 = (id, pick, pred, expected) => expectBoth(id, pick, pred, expected)(L, r, single);
        checks.push(eq("A2 对照：阻塞前 elementValueReadAsync 返回", outcomeKey(L.control?.entry), outcomeKey(r.control?.entry)));
        checks.push(
          ...sides2(
            "A2 对照：阻塞前读到阻塞窗 Edit 的真实文本 W14-HUNG-READY",
            (d) => d.control?.entry?.value,
            (v) => Boolean(v) && v.ok === true && v.value === "W14-HUNG-READY",
            "ok:true, value:W14-HUNG-READY",
          ),
        );
        for (let i = 0; i < r.cases.length; i += 1) {
          const lc = L.cases[i];
          const rc = r.cases[i];
          const id = rc.id;
          checks.push(eq(`A2 ${id}：假死期间返回`, lc?.res?.entry ? outcomeKey(lc.res.entry) : null, rc?.res?.entry ? outcomeKey(rc.res.entry) : null));
          checks.push(
            ...sides2(
              `A2 ${id}：假死期间 ~4s 内干净返回（3.0s ≤ 耗时 ≤ 6.5s，早于 8s 阻塞结束且 ok===false）`,
              (d) => ({ elapsedMs: d.cases[i]?.res?.elapsedMs, kind: d.cases[i]?.res?.entry?.kind, ok: d.cases[i]?.res?.entry?.value?.ok, isTimeout: isTimeoutOutcome(d.cases[i]?.res?.entry) }),
              // 官方 4.0.0 实证：4s 看门狗触发时 elementValueReadAsync 返回 {ok:false,value:null}（不含 "timeout" 字样），
              // 因此以「promise_resolved + 3.0s~6.5s 明显早于 8s 假死结束 + ok===false」作为看门狗硬判定。
              (v) => v.kind === "promise_resolved" && v.elapsedMs >= 3000 && v.elapsedMs <= 6500 && v.ok === false,
              "promise_resolved, 3000<=elapsed<=6500, ok:false",
            ),
          );
          checks.push(
            ...sides2(
              `A2 ${id}：调用期间宿主主线程心跳最大延迟 ≤ 250ms 且样本 ≥ 150（10ms 间隔 × ~4s）`,
              (d) => d.cases[i]?.res?.heartbeat,
              (v) => Boolean(v) && v.samples >= 150 && v.maxLagMs <= 250,
              "maxLagMs<=250, samples>=150",
            ),
          );
          checks.push(infoRow(`A2 ${id}：假死期间原始返回 / 耗时 / 心跳`, { official: single ? null : { entry: lc?.res?.entry, elapsedMs: lc?.res?.elapsedMs, heartbeat: lc?.res?.heartbeat, isHung: lc?.before?.isHung }, rebuilt: { entry: rc?.res?.entry, elapsedMs: rc?.res?.elapsedMs, heartbeat: rc?.res?.heartbeat, isHung: rc?.before?.isHung } }));
        }
        checks.push(eq("A2 阻塞结束后 elementValueReadAsync 返回", outcomeKey(L.after?.entry), outcomeKey(r.after?.entry)));
        checks.push(
          ...sides2("A2 阻塞结束后恢复读取 W14-HUNG-READY", (d) => d.after?.entry?.value, (v) => Boolean(v) && v.ok === true && v.value === "W14-HUNG-READY", "ok:true, value:W14-HUNG-READY"),
        );
        return checks;
      },
    },
    {
      id: "A3-hittest-bogus-zero-side-effect",
      title: "hitTestInvokeAtPointAsync 假句柄零副作用：[999999123, 999999, 10, 10] 调用前后 explorer / 桌面窗口数与前台窗不变",
      async run({ host }) {
        const count = (facts) => ({
          explorerWindows: facts.windows.filter((w) => exeBasename(w.exe) === "explorer.exe").length,
          cabinetWindows: facts.windows.filter((w) => w.cls === "CabinetWClass").length,
          allTopLevel: facts.windows.length,
          fg: facts.fg,
        });
        await tool.act([{ type: "focus", hwnd: H.blocker }], 400);
        const before = count(await tool.facts());
        const res = await scenario(host, "single", { method: "hitTestInvokeAtPointAsync", args: [999999123, 999999, 10, 10], heartbeatMs: 10, capMs: 12000 }, opTimeoutMs);
        await sleep(1800);
        const after = count(await tool.facts());
        return { before, res, after };
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        const o = single ? null : off;
        const r = reb;
        if (!r) return [infoRow("A3 未执行", null, null, "SKIPPED")];
        const L = single ? r : o;
        const sides2 = (id, pick, pred, expected) => expectBoth(id, pick, pred, expected)(L, r, single);
        checks.push(eq("A3 假句柄返回形态", outcomeKey(L.res?.entry), outcomeKey(r.res?.entry)));
        checks.push(eq("A3 调用前后 explorer 窗口数", [L.before.explorerWindows, L.after.explorerWindows], [r.before.explorerWindows, r.after.explorerWindows]));
        checks.push(eq("A3 调用前后资源管理器窗口数", [L.before.cabinetWindows, L.after.cabinetWindows], [r.before.cabinetWindows, r.after.cabinetWindows]));
        checks.push(
          ...sides2(
            "A3 调用前后 explorer / 资源管理器 / 全部顶层窗口数完全不变（零打开回收站）且前台窗不变",
            (d) => ({ explorer: [d.before.explorerWindows, d.after.explorerWindows], cabinet: [d.before.cabinetWindows, d.after.cabinetWindows], all: [d.before.allTopLevel, d.after.allTopLevel], fg: [d.before.fg, d.after.fg] }),
            (v) => v.explorer[0] === v.explorer[1] && v.cabinet[0] === v.cabinet[1] && v.all[0] === v.all[1] && v.fg[0] === v.fg[1],
            "unchanged",
          ),
        );
        return checks;
      },
    },
    {
      id: "A4-richedit-alias-accel-select-postmessage",
      title: "RichEdit / 15 动作别名 / invokeAcceleratorAsync / selectText / PostMessage 真实写回：记事本编辑区与合成 RICHEDIT50W / Edit / 只读 Edit 双端对照",
      async run({ host }) {
        const out = { controls: {} };
        const notepadEdit = await notepadEditOf(targets, np);
        out.notepadEdit = notepadEdit;
        const controls = [
          { key: "notepadEdit", h: np.h, pid: np.pid, editH: notepadEdit, label: "记事本编辑区（跨进程 Edit）", crossProcess: true },
          { key: "richEdit", h: H.richHost, pid: helperPid, editH: H.richEdit, label: "合成 RICHEDIT50W" },
          { key: "plainEdit", h: H.richHost, pid: helperPid, editH: H.plainEdit, label: "合成 Edit" },
          { key: "roEdit", h: H.richHost, pid: helperPid, editH: H.roEdit, label: "合成只读 Edit" },
        ];
        for (const c of controls) {
          const rec = { label: c.label };
          out.controls[c.key] = rec;
          await dismissNags(tool);
          await tool.act([{ type: "focus", hwnd: c.h }], 300);
          let point = c.crossProcess ? editPoint(np) : null;
          if (!c.crossProcess) {
            const d = (await targets.describe([c.editH]))[0];
            const [x, y] = [d.rect[0] + Math.round(d.rect[2] / 2), d.rect[1] + Math.round(d.rect[3] / 2)];
            point = [x, y];
          }
          const chain = await chainAt(host, point[0], point[1]);
          rec.chain = { role: chain.role, fromTokenOk: chain.fromToken?.value?.ok ?? null };
          if (!chain.handle || !chain.ref) {
            rec.error = `no element handle: role=${chain.role}`;
            continue;
          }
          const hd = handleArg(chain.handle);
          const ref = chain.ref;
          // 让合成控件持有窗口内键盘焦点（官方 PostMessage 直投按焦点子窗落点）
          if (!c.crossProcess) await targets.focusChild(c.editH).catch(() => {});
          // ① setValueReadbackAsync：种子 → 写入 → 读回（控件真实文本经 WM_GETTEXT 独立读取）
          await targets.writeText(c.editH, "W14-seed-中文");
          const valueRead = await scenario(host, "seq", { calls: [{ id: "elementValueReadAsync", method: "elementValueReadAsync", args: [hd, c.h] }] }, opTimeoutMs);
          rec.valueRead = pack(valueRead);
          const write = await scenario(host, "seq", { calls: [{ id: "setValueReadbackAsync", method: "setValueReadbackAsync", args: [hd, c.h, "W14-after-α"] }, { id: "elementValueReadAsync#2", method: "elementValueReadAsync", args: [hd, c.h] }] }, opTimeoutMs);
          rec.write = pack(write);
          rec.textAfterWrite = await targets.readText(c.editH);
          await targets.writeText(c.editH, "W14-seed-中文");
          const writeEmpty = await scenario(host, "seq", { calls: [{ id: "setValueReadbackAsync:empty", method: "setValueReadbackAsync", args: [hd, c.h, ""] }] }, opTimeoutMs);
          rec.writeEmpty = pack(writeEmpty);
          rec.textAfterEmpty = await targets.readText(c.editH);
          // ② elementPatternCallAsync：未知 pattern 同步 false；官方认识的走异步
          await targets.writeText(c.editH, "W14-seed-中文");
          rec.patterns = pack(await scenario(host, "seq", { calls: PATTERN_NAMES.map((p) => ({ id: `pattern:${p}`, method: "elementPatternCallAsync", args: [hd, c.h, p] })) }, opTimeoutMs));
          // ③ performAction 别名全集
          await targets.writeText(c.editH, "W14-seed-中文");
          rec.aliases = pack(await scenario(host, "seq", { calls: ACTION_ALIASES.map((a) => ({ id: `alias:${a}`, method: "performAction", args: [ref, a] })) }, opTimeoutMs));
          // ④ selectText 区间全集（合成控件用 EM_GETSEL 读回真实选区；记事本跨进程只比返回）
          rec.selects = [];
          for (const [name, s, e] of SELECT_RANGES) {
            await targets.writeText(c.editH, "0123456789ABCDEF");
            if (!c.crossProcess) await targets.setSel(c.editH, 0, 0);
            const res = await scenario(host, "seq", { calls: [{ id: `select:${name}`, method: "selectText", args: [ref, s, e] }] }, opTimeoutMs);
            rec.selects.push({ name, args: [s, e], res: pack(res), sel: c.crossProcess ? null : await targets.getSel(c.editH) });
          }
          await targets.writeText(c.editH, "");
          // ⑤ setFocused / scrollElement
          rec.focusScroll = pack(await scenario(host, "seq", { calls: [{ id: "setFocused", method: "setFocused", args: [ref] }, { id: "scrollElement:down", method: "scrollElement", args: [ref, "down", 1] }, { id: "scrollElement:up", method: "scrollElement", args: [ref, "up", 2] }] }, opTimeoutMs));
          await scenario(host, "release", { handle: chain.handle }, opTimeoutMs);
        }
        // ⑥ PostMessageChar / Key 真实写回：先聚焦宿主并点击目标编辑框，确保 GetGUIThreadInfo().hwndFocus 稳定落在该控件
        out.postMessage = {};
        for (const t of [
          { key: "notepad", h: np.h, pid: np.pid, editH: notepadEdit },
          { key: "richHost", h: H.richHost, pid: helperPid, editH: H.richEdit },
        ]) {
          const rec = {};
          out.postMessage[t.key] = rec;
          await dismissNags(tool);
          if (t.key === "notepad") {
            const [nx, ny] = editPoint(np);
            await tool.act([{ type: "focus", hwnd: np.h }, { type: "lclick", x: nx, y: ny }], 350);
          } else {
            const d = (await targets.describe([H.richEdit]))[0];
            const [rx, ry] = [d.rect[0] + Math.round(d.rect[2] / 2), d.rect[1] + Math.round(d.rect[3] / 2)];
            await tool.act([{ type: "focus", hwnd: H.richHost }, { type: "lclick", x: rx, y: ry }], 350);
            await targets.focusChild(H.richEdit).catch(() => {});
          }
          await targets.writeText(t.editH, "");
          rec.char = pack(await scenario(host, "seq", { calls: [{ id: "postMessageCharAsync", method: "postMessageCharAsync", args: [t.h, t.pid, "W14-中文-α"] }] }, opTimeoutMs));
          rec.textAfterChar = await targets.readText(t.editH);
          await targets.writeText(t.editH, "abcdef");
          if (t.key === "richHost") await targets.setSel(t.editH, 0, 0);
          else await targets.setSel(t.editH, 0, 0);
          rec.keyThenChar = pack(
            await scenario(host, "seq", { calls: [{ id: "postMessageKeyAsync:end", method: "postMessageKeyAsync", args: [t.h, t.pid, "end"] }, { id: "postMessageCharAsync:X", method: "postMessageCharAsync", args: [t.h, t.pid, "X"] }] }, opTimeoutMs),
          );
          rec.textAfterKeyThenChar = await targets.readText(t.editH);
          rec.scroll = pack(await scenario(host, "seq", { calls: [{ id: "postMessageScrollAsync", method: "postMessageScrollAsync", args: [t.h, t.pid, "down", 1] }] }, opTimeoutMs));
        }
        // ⑦ invokeAcceleratorAsync：记事本 Ctrl+F 真实拉起 #32770 查找对话框；合成菜单窗与不匹配 chord 只比返回
        await dismissNags(tool);
        await tool.act([{ type: "focus", hwnd: np.h }, { type: "lclick", x: editPoint(np)[0], y: editPoint(np)[1] }], 400);
        const accel = await scenario(host, "single", { method: "invokeAcceleratorAsync", args: [np.h, np.pid, "ctrl+f"], heartbeatMs: 10, capMs: 8000 }, opTimeoutMs);
        const dlg = await waitFor(tool, (f) => findPopup(f, np, "#32770"), 4000, 100);
        const popup = findPopup(dlg.facts, np, "#32770");
        out.accelerator = { ctrlF: accel?.error ? { error: accel.error } : accel, findDialogOpened: Boolean(popup), findDialog: popup ? { h: popup.h, cls: popup.cls, title: popup.title, owner: popup.owner } : null };
        if (popup) await tool.act([{ type: "close", hwnd: popup.h }], 600);
        await sleep(300);
        out.accelerator.unmatched = pack(await scenario(host, "seq", { calls: [{ id: "invokeAcceleratorAsync:unmatched", method: "invokeAcceleratorAsync", args: [np.h, np.pid, "ctrl+alt+shift+f12"] }, { id: "invokeAcceleratorAsync:syntheticMenu", method: "invokeAcceleratorAsync", args: [H.menuHost, helperPid, "ctrl+f"] }] }, opTimeoutMs));
        out.accelerator.dialogAfterUnmatched = Boolean(findPopup(await tool.facts(), np, "#32770"));
        return out;
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        const o = single ? null : off;
        const r = reb;
        if (!r) return [infoRow("A4 未执行", null, null, "SKIPPED")];
        const L = single ? r : o;
        const sides2 = (id, pick, pred, expected, ready = null) => expectBoth(id, pick, pred, expected, ready)(L, r, single);
        const packed = (rec, key) => (rec[key]?.items ?? []).map((it) => ({ id: it.id, ...outcomeKey(it), value: it.value ?? null }));
        const valueOf = (rec, key, id) => packed(rec, key).find((it) => it.id === id)?.value ?? null;
        for (const key of ["notepadEdit", "richEdit", "plainEdit", "roEdit"]) {
          const lc = L.controls[key];
          const rc = r.controls[key];
          if (!lc || !rc) continue;
          if (lc.error || rc.error) {
            checks.push(infoRow(`A4 ${rc.label}：元素句柄夹具未成立`, single ? null : lc.error ?? null, rc.error ?? null, "SKIPPED"));
            continue;
          }
          const t = `A4 ${rc.label}`;
          const stripVolatile = (rec, k) => packed(rec, k).map((it) => ({ ...it, value: it.value && typeof it.value === "object" ? { ...it.value, element: undefined } : it.value }));
          checks.push(eq(`${t}：elementValueReadAsync 返回`, stripVolatile(lc, "valueRead"), stripVolatile(rc, "valueRead")));
          checks.push(eq(`${t}：setValueReadbackAsync（path / writeOk / before / after / focus_unchanged / dispatch_status）+ 随后读回`, stripVolatile(lc, "write"), stripVolatile(rc, "write")));
          checks.push(eq(`${t}：写入后控件真实文本`, lc.textAfterWrite, rc.textAfterWrite));
          checks.push(eq(`${t}：写入空串返回`, stripVolatile(lc, "writeEmpty"), stripVolatile(rc, "writeEmpty")));
          checks.push(eq(`${t}：写入空串后控件真实文本`, lc.textAfterEmpty, rc.textAfterEmpty));
          const wv = valueOf(rc, "write", "setValueReadbackAsync");
          if (wv && wv.writeOk === true) {
            // 真实 MsftEdit.dll RICHEDIT50W 的 UIA TextPattern::GetText(-1) 末尾带段落符 '\r'，WM_GETTEXT 不带
            const norm = (s) => (typeof s === "string" ? s.replace(/\r$/, "") : s);
            checks.push(...sides2(`${t}：writeOk===true 时 after 与控件真实文本均为写入值`, (d) => ({ after: valueOf(d.controls[key], "write", "setValueReadbackAsync")?.after ?? null, text: d.controls[key].textAfterWrite }), (v) => norm(v.after) === "W14-after-α" && v.text === "W14-after-α", "after(strip \\r)===text===W14-after-α"));
          } else {
            checks.push(infoRow(`${t}：writeOk!==true（写入被拒的口径两侧一致即可）`, { official: single ? null : valueOf(lc, "write", "setValueReadbackAsync") ?? null, rebuilt: wv }));
          }
          checks.push(eq(`${t}：elementPatternCallAsync × pattern 词表（含未知 pattern 同步 false 与 legacy）`, stripVolatile(lc, "patterns"), stripVolatile(rc, "patterns")));
          checks.push(
            ...sides2(
              `${t}：未知 pattern 同步返回 false`,
              (d) => packed(d.controls[key], "patterns").find((it) => it.id === "pattern:unknown_pattern_97"),
              (v) => Boolean(v) && v.kind === "sync_return" && v.value === false,
              "sync_return false",
            ),
          );
          checks.push(eq(`${t}：performAction 别名全集`, stripVolatile(lc, "aliases"), stripVolatile(rc, "aliases")));
          checks.push(eq(`${t}：performAction 别名结果词表（census）`, single ? null : aliasCensus(lc.aliases?.items ?? []), aliasCensus(rc.aliases?.items ?? [])));
          const selOf = (cRec) =>
            (cRec.selects ?? []).map((s) => ({ name: s.name, args: s.args, res: (s.res?.items ?? []).map((it) => ({ id: it.id, ...outcomeKey(it), value: it.value ?? null })), sel: s.sel }));
          checks.push(eq(`${t}：selectText 区间全集（返回 + 合成控件 EM_GETSEL 真实选区）`, selOf(lc), selOf(rc)));
          checks.push(eq(`${t}：setFocused / scrollElement`, stripVolatile(lc, "focusScroll"), stripVolatile(rc, "focusScroll")));
          checks.push(infoRow(`${t}：官方在别名全集上的接受情况（供 W14c 对齐 15 别名）`, single ? null : aliasCensus(lc.aliases?.items ?? []), aliasCensus(rc.aliases?.items ?? [])));
        }
        for (const key of ["notepad", "richHost"]) {
          const lp = L.postMessage?.[key];
          const rp = r.postMessage?.[key];
          if (!lp || !rp) continue;
          const t = `A4 PostMessage 写回 ${key === "notepad" ? "记事本" : "合成 RichEdit 宿主"}`;
          checks.push(eq(`${t}：postMessageCharAsync 返回`, packed(lp, "char"), packed(rp, "char")));
          checks.push(eq(`${t}：Char 写入后控件真实文本`, lp.textAfterChar, rp.textAfterChar));
          checks.push(eq(`${t}：postMessageKeyAsync(end) + postMessageCharAsync(X) 返回`, packed(lp, "keyThenChar"), packed(rp, "keyThenChar")));
          checks.push(eq(`${t}：Key+Char 写入后控件真实文本`, lp.textAfterKeyThenChar, rp.textAfterKeyThenChar));
          checks.push(eq(`${t}：postMessageScrollAsync 返回`, packed(lp, "scroll"), packed(rp, "scroll")));
          const cv = packed(rp, "char").find((it) => it.id === "postMessageCharAsync")?.value;
          if (cv && cv.ok === true) {
            checks.push(...sides2(`${t}：ok===true 时 Char 真实写入 "W14-中文-α"`, (d) => d.postMessage[key].textAfterChar, (v) => v === "W14-中文-α", "W14-中文-α"));
          }
        }
        {
          const la = L.accelerator;
          const ra = r.accelerator;
          if (!la || !ra) return checks;
          const t = "A4 invokeAcceleratorAsync";
          // 仅比对返回形态（不把天然浮动的 elapsedMs / heartbeat 计入等值比对）
          const entry = (a) => (a.ctrlF?.entry ? outcomeKey(a.ctrlF.entry) : { error: a.ctrlF?.error ?? null });
          checks.push(eq(`${t}：记事本 ctrl+f 返回`, entry(la), entry(ra)));
          checks.push(eq(`${t}：是否拉起 #32770 查找对话框`, la.findDialogOpened, ra.findDialogOpened));
          // 经典记事本顶部未展开菜单时官方可返回 {ok:false,result:"miss"}，仅当返回 ok===true 时才硬断言对话框拉起
          if (ra.ctrlF?.entry?.value?.ok === true || (!single && la.ctrlF?.entry?.value?.ok === true)) {
            checks.push(...sides2(`${t}：ok===true 时 ctrl+f 真实拉起 #32770 查找对话框`, (d) => d.accelerator.findDialogOpened, (v) => v === true, "opened===true"));
          }
          checks.push(eq(`${t}：不匹配 chord 与合成菜单窗返回`, packed(la, "unmatched"), packed(ra, "unmatched")));
          checks.push(...sides2(`${t}：不匹配 chord 不拉起任何对话框`, (d) => d.accelerator.dialogAfterUnmatched, (v) => v === false, "false"));
          checks.push(infoRow(`${t}：记事本 ctrl+f 耗时与心跳观测`, { official: single ? null : { elapsedMs: la.ctrlF?.elapsedMs, heartbeat: la.ctrlF?.heartbeat }, rebuilt: { elapsedMs: ra.ctrlF?.elapsedMs, heartbeat: ra.ctrlF?.heartbeat } }));
        }
        return checks;
      },
    },
  ];
}

function pack(res) {
  if (!res || res.error) return { error: res?.error ?? "no_result", items: [] };
  return { items: res.items ?? [] };
}

async function notepadEditOf(targets, np) {
  return targets.childOfClass(np.h, "Edit");
}

// =============================================================================
// CLI / 自测 / 主流程
// =============================================================================

function parseCliArgs(argv) {
  const opts = { orig: undefined, rebuilt: undefined, electron: undefined, out: undefined, only: undefined, opTimeoutMs: 30000, selftest: false, noSettings: false, worker: false, addon: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--orig") opts.orig = argv[++i];
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]);
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "--no-settings") opts.noSettings = true;
    else if (a === "--worker") {
      opts.worker = true;
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts.addon = argv[++i];
    } else if (a === "--addon") opts.addon = argv[++i];
    else if (a === "-h" || a === "--help") {
      console.log(
        "用法: probe-win-async-uia-postmessage.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 30000] [--no-settings] | --selftest",
      );
      process.exit(0);
    } else {
      console.error(`未知参数: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

export function selftest() {
  const assert = (cond, msg) => {
    if (!cond) throw new Error(`SELFTEST FAIL: ${msg}`);
    console.log(`PASS ${msg}`);
  };
  assert(outcomeKey({ kind: "sync_return", value: false }).value === false, "outcomeKey keeps sync false");
  const k1 = outcomeKey({ kind: "promise_resolved", value: { ok: true, result: "invoked", pattern_absent: false, extra: 1 } });
  assert(same(k1, { kind: "promise_resolved", ok: true, result: "invoked", pattern_absent: false }), "outcomeKey keeps stable keys and drops volatile extras");
  const s1 = summarizeSamples([{ fg: 7, present: true, disabled: false }, { fg: 7, present: true, disabled: false }, { fg: 7, present: true, disabled: true }], { baselineFg: 7, targetH: 1 });
  assert(s1.fgStable === true && s1.disabledSamples === 1 && s1.count === 3, "summarizeSamples detects disabled sample while fg stable");
  const s2 = summarizeSamples([{ fg: 7, present: true, disabled: false }, { fg: 9, present: true, disabled: false }], { baselineFg: 7, targetH: 1 });
  assert(s2.fgStable === false && same(s2.fgDistinct, [7, 9]), "summarizeSamples detects foreground change");
  assert(SELECT_RANGES.length === 11 && SELECT_RANGES.some((r) => r[0] === "reversed" && r[1] === 5 && r[2] === 2), "selectText range set covers boundary cases");
  assert(ACTION_ALIASES.includes("scroll_into_view") && ACTION_ALIASES.includes("bogus_action_97") && new Set(ACTION_ALIASES).size === ACTION_ALIASES.length, "alias set includes official .rdata aliases, an unknown alias and no duplicates");
  const c1 = aliasCensus([{ kind: "sync_return", value: { ok: true } }, { kind: "sync_return", value: { ok: false, axError: "action_unsupported" } }]);
  assert(same(c1, ["fail:action_unsupported", "ok:"]), "aliasCensus collects ok/axError vocabulary");
  assert(isTimeoutOutcome({ value: { ok: false, result: "timeout" } }) && !isTimeoutOutcome({ value: { ok: false, result: "miss" } }), "isTimeoutOutcome detects timeout results");
  const sum = summarizeChecks([{ status: "PASS" }, { status: "INFO" }, { status: "FAIL" }]);
  assert(sum.checksTotal === 2 && sum.checksPass === 1 && sum.checksFail === 1 && sum.info === 1, "summarizeChecks counts only hard checks");
  console.log("SELFTEST OK");
}

async function runMain(opts) {
  if (!opts.rebuilt) {
    console.error("缺少必填参数 --rebuilt <我方 ax_native_win.node>");
    process.exit(2);
  }
  const origPath = opts.orig ? path.resolve(opts.orig) : null;
  const rebuiltPath = path.resolve(opts.rebuilt);
  const electronPath = opts.electron ? path.resolve(opts.electron) : process.execPath;
  const mode = origPath ? "diff" : "single";
  const startedAt = new Date().toISOString();
  const tool = new WinDesktopTool();
  await tool.start();
  const targets = new WinTargetHelper();
  const hostBySide = {};
  const rows = [];
  const notes = [];
  let cleanupReport = null;
  let np = null;
  let notepadFile = null;
  let settings = null;
  let fixtureError = null;

  try {
    await dismissNags(tool);
    const base = await tool.facts();
    const baselineHandles = new Set(base.windows.map((w) => w.h));
    // 系统设置（UWP）冷启动可达 30s 以上：先发起，最后再等（--no-settings 跳过）
    if (!opts.noSettings) {
      const { spawn } = await import("node:child_process");
      const child = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), ["ms-settings:"], { detached: true, stdio: "ignore", windowsHide: false });
      child.on("error", () => {});
      child.unref();
    }
    const launched = await launchNotepad(tool, baselineHandles, "w14-async");
    np = launched.notepad;
    notepadFile = launched.notepadFile;
    if (!np) throw new Error("记事本窗口未出现（需要交互桌面 Session 1）");
    const sidesDef = [];
    if (mode === "diff") sidesDef.push({ side: "official", addon: origPath });
    sidesDef.push({ side: "rebuilt", addon: rebuiltPath });
    for (const def of sidesDef) {
      const host = new ElectronAddonHost({ label: def.side, workerScript: SELF_PATH, addonPath: def.addon, electronPath, defaultTimeoutMs: opts.opTimeoutMs });
      await host.start();
      hostBySide[def.side] = host;
    }
    await targets.start();
    Object.assign(targets, { focusChild: async (h) => (await targets.request({ op: "focusChild", h }, 10000))?.ok === true });
    const H = targets.hwnds(await targets.create(ASYNC_WINDOW_SPECS));
    await sleep(300);
    if (!opts.noSettings) {
      const st = await waitFor(
        tool,
        (f) =>
          f.windows.find(
            (w) => w.cls === "ApplicationFrameWindow" && isAppWindow(w) && w.w > 400 && typeof w.title === "string" && w.title.length > 0 && exeBasename(w.exe) === "applicationframehost.exe",
          ),
        45000,
        300,
      );
      settings = st.hit ?? null;
      if (!settings) notes.push("settings (ApplicationFrameWindow) not observed; A1 settings target skipped");
    }
    const facts = await tool.facts();
    const scenariosAll = buildScenarios({ tool, targets, H, np, opTimeoutMs: opts.opTimeoutMs, helperPid: targets.info.pid, settings, screen: [facts.screenW, facts.screenH] });
    const only = opts.only ? new RegExp(opts.only, "i") : null;
    const scenarios = scenariosAll.filter((s) => !only || only.test(s.id));
    if (scenarios.length === 0) {
      console.error(`--only 没有匹配到任何场景: ${opts.only}`);
      process.exit(2);
    }
    for (const sc of scenarios) {
      const t0 = Date.now();
      let off = null;
      let reb = null;
      for (const side of ["official", "rebuilt"]) {
        if (side === "official" && !hostBySide.official) continue;
        let value;
        try {
          value = await sc.run({ side, host: hostBySide[side], H, np });
        } catch (err) {
          value = { error: `probe threw: ${String(err?.stack ?? err).slice(0, 600)}` };
        }
        value.ms = Date.now() - t0;
        if (side === "official") off = value;
        else reb = value;
      }
      reb ??= { error: "no result" };
      let checks = [];
      let status;
      let reason = "";
      if (reb.setupFailed || off?.setupFailed || reb.error || off?.error) {
        status = "SETUP_FAILED";
        reason = reb.setupFailed ?? off?.setupFailed ?? reb.error ?? off?.error ?? "unknown";
      } else {
        try {
          checks = sc.compare(off, reb);
        } catch (err) {
          checks = [{ id: "compare", kind: "equal", status: "FAIL", side: "both", reason: String(err?.stack ?? err).slice(0, 600) }];
        }
        const hard = checks.filter((c) => c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
        const executed = checks.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
        status = hard.length > 0 ? "FAIL" : executed.length > 0 ? "PASS" : "SKIPPED";
        reason = hard[0]?.id ?? "";
      }
      rows.push({ id: sc.id, title: sc.title, status, reason, checks, official: off, rebuilt: reb, ms: Date.now() - t0 });
    }
  } catch (err) {
    fixtureError = String(err?.stack ?? err).slice(0, 800);
    notes.push(`setup/run failed: ${fixtureError}`);
  } finally {
    cleanupReport = {};
    for (const side of Object.keys(hostBySide)) {
      cleanupReport[`host:${side}`] = await hostBySide[side]
        .close()
        .then(() => "closed")
        .catch((e) => `error:${String(e?.message ?? e).slice(0, 160)}`);
    }
    cleanupReport.targets = await targets
      .close()
      .then((r) => `closed(exit=${r ?? "n/a"})`)
      .catch((e) => `error:${String(e?.message ?? e).slice(0, 160)}`);
    if (np) cleanupReport.notepad = await closeNotepad(tool, np);
    if (settings) {
      await tool.act([{ type: "close", hwnd: settings.h }], 900).catch(() => {});
      cleanupReport.settings = "close-requested";
    }
    try {
      if (notepadFile && fs.existsSync(notepadFile)) fs.unlinkSync(notepadFile);
    } catch {
      // ignore
    }
    try {
      await dismissNags(tool).catch(() => {});
      await sleep(900);
      const after = await tool.facts();
      const isProbeWindow = (w) => /^W14Probe/.test(String(w.title ?? "")) || /^DroraProbe/.test(String(w.cls ?? ""));
      cleanupReport.residue = {
        probeWindows: after.windows.filter(isProbeWindow).map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title })),
        notepad: after.windows.filter((w) => exeBasename(w.exe) === "notepad.exe").map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title })),
      };
    } catch (err) {
      cleanupReport.residue = { error: String(err?.message ?? err).slice(0, 200) };
    }
    await tool.close().catch(() => {});
  }

  const residue = cleanupReport?.residue ?? {};
  const residueCount = (residue.probeWindows?.length ?? 0) + (residue.notepad?.length ?? 0);
  const cleanupStatus = fixtureError ? "SKIPPED" : residue.error ? "FAIL" : residueCount === 0 ? "PASS" : "FAIL";
  rows.push({
    id: "A5-cleanup-zero-residue",
    title: "零残留：合成靶窗 / 阻塞线程 / 记事本全部关闭后桌面无残留",
    status: cleanupStatus,
    reason: cleanupStatus === "FAIL" ? `residue=${residueCount}` : "",
    checks: [
      { id: "零残留：桌面无 W14Probe / DroraProbe 靶窗与记事本窗口", kind: "expect", status: cleanupStatus, side: "both", official: null, rebuilt: residue, expected: "probeWindows=[], notepad=[]" },
    ],
    cleanup: cleanupReport,
  });

  const checksAll = rows.flatMap((r) => r.checks ?? []);
  const summary = {
    mode,
    scenarios: rows.length,
    pass: rows.filter((r) => r.status === "PASS").length,
    fail: rows.filter((r) => r.status === "FAIL").length,
    skipped: rows.filter((r) => r.status === "SKIPPED").length,
    setupFailed: rows.filter((r) => r.status === "SETUP_FAILED").length,
    checksTotal: checksAll.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION").length,
    checksPass: checksAll.filter((c) => c.status === "PASS").length,
    checksFail: checksAll.filter((c) => c.status === "FAIL").length,
    officialBaselineViolations: checksAll.filter((c) => c.status === "OFFICIAL_BASELINE_VIOLATION").length,
    info: checksAll.filter((c) => c.status === "INFO").length,
  };
  summary.aligned = summary.checksFail === 0 && summary.checksPass > 0 && summary.setupFailed === 0 && summary.fail === 0;
  summary.verified = summary.checksPass > 0;

  const report = {
    probe: PROBE,
    probeVersion: PROBE_VERSION,
    startedAt,
    finishedAt: new Date().toISOString(),
    mode,
    electron: electronPath,
    orig: origPath,
    rebuilt: rebuiltPath,
    environment: { driver: { pid: process.pid, arch: process.arch, node: process.versions.node, electron: process.versions.electron ?? null }, notes },
    summary,
    scenarios: rows,
  };
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(`\n=== W14b+c ${PROBE} (${mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  for (const r of rows) {
    console.log(`${r.status.padEnd(12)} ${r.id}`);
    for (const c of r.checks ?? []) {
      if (c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION") {
        const tag = c.status === "OFFICIAL_BASELINE_VIOLATION" ? "OFFICIAL≠" : "FAIL     ";
        console.log(`  ${tag} [${c.side}] ${c.id} :: official=${JSON.stringify(c.official)?.slice(0, 200)} rebuilt=${JSON.stringify(c.rebuilt)?.slice(0, 200)}`);
      }
    }
    if (r.reason) console.log(`  reason: ${r.reason}`);
  }
  for (const n of notes) console.log(`note: ${n}`);
  console.log(`cleanup  : ${JSON.stringify(cleanupReport)}`);
  console.log(
    `\n汇总: ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.skipped} SKIPPED, ${summary.setupFailed} SETUP_FAILED; ` +
      `checks ${summary.checksPass}/${summary.checksTotal} PASS (${summary.checksFail} FAIL, ${summary.officialBaselineViolations} 官方基线违反, ${summary.info} INFO); aligned=${summary.aligned}`,
  );
  if (opts.out) console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  if (summary.setupFailed > 0 || summary.checksFail > 0 || summary.officialBaselineViolations > 0 || summary.fail > 0) process.exit(1);
  if (!summary.verified) process.exit(2);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SELF_PATH;
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.worker) {
    runProbeWorker({ addonPath: opts.addon, probe: PROBE, scenarios: ASYNC_SCENARIOS }).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  } else if (opts.selftest) {
    selftest();
  } else {
    runMain(opts).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  }
}
