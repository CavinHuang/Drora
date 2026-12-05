#!/usr/bin/env node
/**
 * W14a 专项真机双端对照探针：Surface 归属 / 宿主类名策略矩阵 / frameWindowContext 21 字段。
 *
 * 在同一台 Win11 交互桌面（Session 1）下，以两个隔离 ELECTRON_RUN_AS_NODE=1 宿主进程分别加载官方 ZCode 4.0.0
 * ax_native.node 与我方 ax_native_win.node（避免进程内冲突，见台账 98），并由脚本内联的 PowerShell/C# 合成靶窗
 * 助手（Add-Type Win32 RegisterClassExW + CreateWindowExW）按需造出各类名 / 拓扑的窗口，逐值对照：
 *   - M1 宿主策略矩阵：19 个类名/前缀 × 拓扑格（Chrome_WidgetWin_0、CefBrowserWindow、HwndWrapper[DroraProbe]、
 *     HwndWrapper+子窗 Chrome_WidgetWin_0、普通父窗+子窗 CefBrowserWindow、TkTopLevel、TkTopLevel.Sub、gdkWindowToplevel、
 *     gdkSurface0、SALFRAME、WinUIDesktopWin32WindowClass、ApplicationFrameWindow、Windows.UI.Core.CoreWindow（顶层与
 *     ApplicationFrame 子窗两种）、普通 Notepad / Static 类）× 6 kind，共 114 格 classifyPostMessageDelivery；
 *     另在「合成前景窗置前（后台）」「纯 WPF 根窗置前（前景）」两种状态下各跑一遍，验证 wpf 宿主 keystroke /
 *     key_combo 仅在根窗为前台根窗时 deliverable 的策略矩阵；附加 yChrome_WidgetWin_1 观测格（官方映像内确有该 UTF-16
 *     字面量，蓝图要求我方删除，是否参与前缀判定以官方实测为准）。
 *   - M2 真实记事本 Surface / 上下文：在经典记事本（类名 Notepad）无弹窗、右键菜单（#32768）、Alt+F 菜单（#32768，
 *     owner=根窗）、Ctrl+F 查找对话框（#32770，owner=根窗）四种状态下双端调用 enumerateSurfacesForFrame 与
 *     frameWindowContext：surfaces 归属（presentation_root / owner_chain / menu_thread_parent）、0-based Z 序 layer、
 *     frameWindowContext 全部 21 字段（17 个顶层键 + input 的 4 个子键）逐值比对。
 *   - M3 合成靶窗 Surface 装饰链 + 模态对话框：阴影几何、分层点击穿透、不可见、虚拟屏外、KeyTip 簇、系统类
 *     （SysShadow / tooltips_class32）、零客户区各一件，归属根窗后比对 filtered 原因；另起线程弹模态 MessageBox
 *     （#32770）比对 is_modal / enabled 与 owner_chain 归属。
 *   - M4 零残留：全部合成窗、记事本、菜单与对话框关闭后，桌面上不得残留任何 W14Probe 靶窗或记事本进程。
 *
 * 两次调用之间的桌面瞬时漂移（无关顶层窗口出现/消失、弹窗每次重建句柄不同）用两种口径规避：弹窗按
 * 「稳定句柄保留原值、非稳定句柄归一为 <类名>@<pid>」归一；surface 签名不等时整套状态最多重开 3 次，
 * 三次仍不等才判 FAIL。
 *
 * 用法：
 *   node probe-win-surface-host-matrix.mjs --orig <官方 ax_native.node> --rebuilt <我方 ax_native_win.node> \
 *     --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 30000]
 *   node probe-win-surface-host-matrix.mjs --selftest           # 纯函数自测（不依赖 Windows）
 *   node probe-win-surface-host-matrix.mjs --fixture-selftest   # 仅拉起合成靶窗助手并列出窗口事实（调试 C# 夹具）
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ElectronAddonHost,
  invokeAddonMethod,
  runProbeWorker,
  WinDesktopTool,
  deserValue,
  isAppWindow,
} from "./probe-win-capture-composite.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-surface-host-matrix";
// 报告结构版本：2 = 场景状态新增 PARTIAL，summary 新增 partial / skippedChecks / skippedCheckIds（W17 补验复核第 1 条）。
// 读报告时可据此区分「check 级 SKIPPED 会被静默吞掉」的旧版报告与新版报告。
const PROBE_VERSION = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);

// =============================================================================
// 通用比较工具（与 probe-win-clipboard-multiformat.mjs 同口径；导出供 probe-win-async-uia-postmessage.mjs 复用）
// =============================================================================

export function stableJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (typeof v === "bigint") return `${v}n`;
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const ks = Object.keys(v).sort();
  return `{${ks.map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
}

export function same(a, b) {
  return stableJson(a) === stableJson(b);
}

/** BigInt → 可 JSON 化形态；其余原样（undefined 键随 JSON 序列化丢弃）。 */
export function jsonable(v) {
  if (typeof v === "bigint") return { $bigint: v.toString() };
  if (Array.isArray(v)) return v.map(jsonable);
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v)) o[k] = jsonable(v[k]);
    return o;
  }
  return v;
}

export function checkEqual(id, official, rebuilt, note = null, info = null) {
  const pass = same(official, rebuilt);
  return { id, kind: "equal", status: pass ? "PASS" : "FAIL", side: "both", official, rebuilt, ...(note ? { note } : {}), ...(info ? { info } : {}) };
}

export function checkInfo(id, official, rebuilt, note = null) {
  return { id, kind: "info", status: "INFO", side: "both", official, rebuilt, ...(note ? { note } : {}) };
}

/**
 * 单边契约断言：official / rebuilt 各一行；ready(data) 为 false 时该侧记 INFO（夹具未成立不计 PASS/FAIL）。
 * single = true（无官方参照的单边模式）时只评我方一侧。
 */
export function expectBoth(id, pick, pred, expected, ready = null) {
  return (off, reb, single = false) => {
    const out = [];
    for (const [side, data] of single
      ? [["rebuilt", reb]]
      : [
          ["official", off],
          ["rebuilt", reb],
        ]) {
      if (!data) continue;
      if (ready && !ready(data)) {
        out.push({ id, kind: "info", status: "INFO", side, official: null, rebuilt: null, expected, note: "SKIPPED: 前置夹具未成立" });
        continue;
      }
      const got = pick(data);
      let ok = false;
      try {
        ok = Boolean(pred(got));
      } catch {
        ok = false;
      }
      out.push({
        id,
        kind: "expect",
        status: ok ? "PASS" : side === "official" ? "OFFICIAL_BASELINE_VIOLATION" : "FAIL",
        side,
        official: single || !off ? null : pick(off),
        rebuilt: reb ? pick(reb) : null,
        expected,
      });
    }
    return out;
  };
}

export function summarizeChecks(checks) {
  const hard = checks.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
  const fail = hard.filter((c) => c.status === "FAIL").length;
  const viol = hard.filter((c) => c.status === "OFFICIAL_BASELINE_VIOLATION").length;
  return {
    checksTotal: hard.length,
    checksPass: hard.filter((c) => c.status === "PASS").length,
    checksFail: fail,
    officialBaselineViolations: viol,
    info: checks.length - hard.length,
  };
}

const isHardCheck = (c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION";

/**
 * check 级「未验证」行（W17 补验复核第 1 条）。
 * 修复依据：夹具未成立时各 compare 分支只写一条 `status: INFO, note: SKIPPED` 的行并跳过该状态块，被跳过的硬检查
 * 不会出现在 checks 里；`summary.skipped` 只数场景级 SKIPPED、`summary.info` 只数 status===INFO，于是 M3 模态块的
 * 7 项硬检查消失后报告仍是「4/4 场景 PASS、200/200 checks、覆盖率完整」。这样的行统一在这里判定：
 *   · status === "SKIPPED"；
 *   · note 以 "SKIPPED" 开头（compare 分支的 "SKIPPED"，以及 expectBoth 就绪门写出的 "SKIPPED: 前置夹具未成立"）。
 */
export function isSkippedCheck(check) {
  if (!check || typeof check !== "object") return false;
  if (check.status === "SKIPPED") return true;
  return typeof check.note === "string" && check.note.startsWith("SKIPPED");
}

/**
 * 场景结论（纯函数，主流程 / 自测 / 回归测试共用）。
 * 修复依据（W17 补验复核第 1 条）：原先只按「已产生的硬检查」定状态，夹具未成立的场景只要还有别的硬检查通过就记 PASS，
 * 掩盖了未执行的检查项。现在：有硬检查失败 → FAIL；没有任何硬检查 → SKIPPED；存在 check 级 SKIPPED → PARTIAL；
 * 否则 PASS。PASS 从此只表示「本场景的检查项全部执行且通过」。PARTIAL / SKIPPED 不改变探针退出码（未验证不是失败），
 * 是否判失败由验收器的覆盖口径决定（verify-win-alignment 对 skippedChecks > 0 计覆盖缺口）。
 */
export function scenarioVerdict(checks) {
  const list = Array.isArray(checks) ? checks : [];
  const hard = list.filter((c) => c && (c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION"));
  const skippedChecks = list.filter(isSkippedCheck).length;
  let status;
  if (hard.length > 0) status = "FAIL";
  else if (!list.some(isHardCheck)) status = "SKIPPED";
  else status = skippedChecks > 0 ? "PARTIAL" : "PASS";
  return { status, reason: hard[0]?.id ?? "", skippedChecks };
}

/**
 * 汇总（纯函数）：在既有字段之外给出 partial（PARTIAL 场景数）、skippedChecks（全部场景的 check 级 SKIPPED 行数）与
 * skippedCheckIds（被跳过的检查项「场景 id: 检查项 id」，最多 8 条），验收器读 skippedChecks 计覆盖缺口。
 * 恒等式：pass + partial + fail + skipped + setupFailed === scenarios。
 */
export function summarizeScenarioRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const count = (status) => list.filter((r) => r.status === status).length;
  const checksAll = list.flatMap((r) => r.checks ?? []);
  const skippedRows = list.flatMap((r) => (r.checks ?? []).filter(isSkippedCheck).map((c) => `${r.id}: ${c.id ?? "(无 id)"}`));
  const summary = {
    scenarios: list.length,
    pass: count("PASS"),
    partial: count("PARTIAL"),
    fail: count("FAIL"),
    skipped: count("SKIPPED"),
    setupFailed: count("SETUP_FAILED"),
    checksTotal: checksAll.filter(isHardCheck).length,
    checksPass: checksAll.filter((c) => c.status === "PASS").length,
    checksFail: checksAll.filter((c) => c.status === "FAIL").length,
    officialBaselineViolations: checksAll.filter((c) => c.status === "OFFICIAL_BASELINE_VIOLATION").length,
    info: checksAll.filter((c) => c.status === "INFO").length,
    skippedChecks: skippedRows.length,
    skippedCheckIds: skippedRows.slice(0, 8),
  };
  summary.aligned = summary.checksFail === 0 && summary.checksPass > 0 && summary.setupFailed === 0 && summary.fail === 0;
  summary.verified = summary.checksPass > 0;
  return summary;
}

// =============================================================================
// 官方 4.0.0 宿主策略矩阵（蓝图 §W14 classifyPostMessageDelivery 9 宿主 / 11 类名前缀）
// =============================================================================

export const W14_KINDS = Object.freeze(["mouse_click", "mouse_move", "mouse_scroll", "keystroke", "key_combo", "text_input"]);

// host → 恒 dropped 的 kind；fgOnly = 仅当 GetAncestor(hwnd,GA_ROOT)==GetAncestor(GetForegroundWindow(),GA_ROOT) 时 deliverable。
export const HOST_POLICY = Object.freeze({
  chromium: { dropped: ["mouse_click", "mouse_move", "mouse_scroll", "keystroke", "key_combo", "text_input"], fgOnly: [] },
  embedded_chromium_wpf: { dropped: ["mouse_move", "mouse_scroll", "key_combo"], fgOnly: [] },
  embedded_chromium: { dropped: ["mouse_move", "mouse_scroll", "key_combo"], fgOnly: [] },
  wpf: { dropped: ["mouse_click", "mouse_move", "text_input"], fgOnly: ["keystroke", "key_combo"] },
  tk: { dropped: ["keystroke", "key_combo", "text_input"], fgOnly: [] },
  gtk: { dropped: ["mouse_click"], fgOnly: [] },
  vcl: { dropped: ["keystroke", "key_combo"], fgOnly: [] },
  winui3_exempt: { dropped: [], fgOnly: [] },
  unknown: { dropped: [], fgOnly: [] },
});

/** 某宿主在某前台状态下 6 个 kind 的期望返回（{kind: {delivery, host}}）。 */
export function expectedCellPolicy(host, { foregroundRootIsSelf = false } = {}) {
  const pol = HOST_POLICY[host] ?? HOST_POLICY.unknown;
  const out = {};
  for (const kind of W14_KINDS) {
    const dropped = pol.dropped.includes(kind) || (pol.fgOnly.includes(kind) && !foregroundRootIsSelf);
    out[kind] = { delivery: dropped ? "dropped" : "deliverable", host };
  }
  return out;
}

// 合成靶窗拓扑：root = 顶层窗 name，target = 实际喂给 classify 的窗口 name（缺省 = root）。
// 官方 4.0.0 真机实证：classifyPostMessageDelivery 以入参 hwnd 自身的类名判定宿主（仅当顶层窗含内嵌 Chromium 子窗时才升级为
// embedded_chromium[_wpf]），因此直接传子窗句柄时：HwndWrapper 内的普通 Static 子窗归 unknown，Chrome/Cef 子窗本身归 chromium。
export const HOST_CLASS_CELLS = Object.freeze([
  { id: "chrome-top-level", root: "chromeTl", host: "chromium" },
  { id: "cef-top-level", root: "cefTl", host: "chromium" },
  { id: "wpf-hwndwrapper", root: "wpfPure", host: "wpf" },
  { id: "wpf-plain-child", root: "wpfPure", target: "wpfPureChild", host: "unknown" },
  { id: "wpf-embedded-chromium-root", root: "wpfEmbedded", host: "embedded_chromium_wpf" },
  { id: "wpf-embedded-chromium-child", root: "wpfEmbedded", target: "wpfEmbeddedChromeChild", host: "chromium" },
  { id: "plain-embedded-cef-root", root: "plainHost", host: "embedded_chromium" },
  { id: "plain-embedded-cef-child", root: "plainHost", target: "plainHostCefChild", host: "chromium" },
  { id: "tk-toplevel", root: "tkTl", host: "tk" },
  { id: "tk-toplevel-sub", root: "tkSub", host: "tk" },
  { id: "gtk3-gdkwindow", root: "gdk3", host: "gtk" },
  { id: "gtk4-gdksurface", root: "gdk4", host: "gtk" },
  { id: "vcl-salframe", root: "vcl", host: "vcl" },
  { id: "winui3-desktop", root: "winui3", host: "winui3_exempt" },
  { id: "application-frame", root: "frame", host: "winui3_exempt" },
  { id: "corewindow-top-level", root: "coreTl", host: "winui3_exempt" },
  { id: "corewindow-child-of-frame", root: "frame", target: "frameCoreChild", host: "winui3_exempt" },
  { id: "unknown-notepad-class", root: "notepadCls", host: "unknown" },
  { id: "unknown-static-class", root: "staticTl", host: "unknown" },
]);

// 观测格（不计期望）：官方映像内确有 UTF-16 字面量 yChrome_WidgetWin_（x64 @0xae07e、arm64 @0xbd6a0，紧邻 CefBrowser），
// 蓝图 §W14 要求我方删除该「错误前缀」。官方是否以它参与前缀判定无法从蓝图确定，这里只做两侧逐值对照并把结果记入 INFO。
export const EVIDENCE_CELLS = Object.freeze([{ id: "evidence-yChrome-prefix", root: "yChromeTl", host: null }]);

// =============================================================================
// frameWindowContext 21 字段与 Surface 签名归一化
// =============================================================================

// 官方 4.0.0 真机实证：frameWindowContext 固定返回 16 顶层键 + input 4 子键（20 字段）；
// 当窗口为菜单（is_menu === true，如 #32768）时额外附加 menu_foreground_host_window_id（17 顶层 + 4 子键 = 21 字段）。
export const FRAME_CONTEXT_BASE_KEYS = Object.freeze([
  "window_id",
  "window_generation",
  "producer_id",
  "minimized",
  "pid",
  "tid",
  "bundle_id",
  "owner_window_id",
  "focused_input_window_id",
  "enabled",
  "visible",
  "is_modal",
  "is_menu",
  "bounds",
  "process_start_time",
  "input",
]);
export const FRAME_CONTEXT_OPTIONAL_KEYS = Object.freeze(["menu_foreground_host_window_id"]);
export const FRAME_CONTEXT_KEYS = Object.freeze([...FRAME_CONTEXT_BASE_KEYS, ...FRAME_CONTEXT_OPTIONAL_KEYS]);
export const FRAME_INPUT_KEYS = Object.freeze(["active", "focus", "capture", "menu_owner"]);
const FRAME_HWND_KEYS = new Set(["window_id", "owner_window_id", "focused_input_window_id", "menu_foreground_host_window_id"]);

export function frameContextKeyCount(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return 0;
  const n = Object.keys(v).length;
  return n + (v.input && typeof v.input === "object" && !Array.isArray(v.input) ? Object.keys(v.input).length : 0);
}

/** frameWindowContext 键集校验：非菜单 16 顶层 + 4 input = 20 字段，菜单（is_menu===true）须带 menu_foreground_host_window_id = 21 字段。 */
export function isFrameContext(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (!FRAME_CONTEXT_BASE_KEYS.every((k) => k in v)) return false;
  if (!keys.every((k) => FRAME_CONTEXT_KEYS.includes(k))) return false;
  if (v.is_menu === true && !("menu_foreground_host_window_id" in v)) return false;
  const input = v.input;
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  return Object.keys(input).length === FRAME_INPUT_KEYS.length && FRAME_INPUT_KEYS.every((k) => k in input);
}

/**
 * frameWindowContext 归一化：键排序后逐值保留；producer_id 是各进程自己的 "<pid>:<filetime>"（跨进程天然不同）只比
 * 形态；句柄类字段经 nameOf 归一（稳定句柄保留原值、每次重建的弹窗归一为 <类名>@<pid>，0 保持 0）。
 */
export function frameContextSignature(v, nameOf = null, { normalizeTid = false } = {}) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v ?? null;
  const name = typeof nameOf === "function" ? nameOf : (x) => x;
  const out = {};
  for (const k of Object.keys(v).sort()) {
    const val = v[k];
    if (k === "producer_id") {
      out.producer_id = typeof val === "string" && val.length > 0 ? "<producer_id>" : (val ?? null);
      continue;
    }
    if (normalizeTid && k === "tid") {
      out.tid = typeof val === "number" && val > 0 ? "<tid>" : (val ?? null);
      continue;
    }
    if (k === "input" && val && typeof val === "object" && !Array.isArray(val)) {
      const inp = {};
      for (const ik of Object.keys(val).sort()) inp[ik] = name(val[ik]);
      out.input = inp;
      continue;
    }
    out[k] = FRAME_HWND_KEYS.has(k) ? name(val) : (val ?? null);
  }
  return out;
}

const sortByName = (arr) => [...arr].sort((a, b) => (stableJson(a) < stableJson(b) ? -1 : stableJson(a) > stableJson(b) ? 1 : 0));

/**
 * enumerateSurfacesForFrame 归一化：
 *   - keys：顶层键集逐键精确；
 *   - surfaces：逐 surface 全字段（window_id 经 nameOf 归一，layer 原值）按键名排序后按内容排序比对；
 *   - independent_candidates / decorative_summaries：同上（只含同 exe / 归属到根窗的窗口，集合稳定）；
 *   - filtered：全桌面级列表只比形态（元素键集 + 是否为空），具体窗口的原因由 reasonLookup 逐个核对。
 */
export function surfaceSignature(r, nameOf = null, { normalizeTid = false } = {}) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return r ?? null;
  const name = typeof nameOf === "function" ? nameOf : (x) => x;
  const mapEntry = (s) => {
    if (!s || typeof s !== "object" || Array.isArray(s)) return s ?? null;
    const o = {};
    for (const k of Object.keys(s).sort()) {
      if (k === "window_id" || k === "representative_window_id") o[k] = name(s[k]);
      else if (normalizeTid && k === "tid") o[k] = typeof s[k] === "number" && s[k] > 0 ? "<tid>" : (s[k] ?? null);
      else o[k] = s[k] ?? null;
    }
    return o;
  };
  const list = (arr) => (Array.isArray(arr) ? sortByName(arr.map(mapEntry)) : (arr ?? null));
  const filtered = Array.isArray(r.filtered) ? r.filtered : null;
  return {
    keys: Object.keys(r).sort(),
    surfaces: list(r.surfaces),
    independent_candidates: list(r.independent_candidates),
    decorative_summaries: list(r.decorative_summaries),
    filteredShape: filtered
      ? { empty: filtered.length === 0, entryKeys: filtered.length > 0 && filtered[0] && typeof filtered[0] === "object" ? Object.keys(filtered[0]).sort() : null }
      : (r.filtered ?? null),
  };
}

/** 在 enumerateSurfacesForFrame 结果里查一组句柄落在哪个桶（filtered 原因 / decorative_summaries / surfaces / 候选 / 缺席）。 */
export function reasonLookup(r, hwnds) {
  const want = new Set(hwnds.filter((x) => Number.isInteger(x)));
  const hit = (entry, key) => Boolean(entry) && typeof entry === "object" && want.has(entry[key]);
  if (!r || typeof r !== "object") return { bucket: "no_result" };
  for (const f of Array.isArray(r.filtered) ? r.filtered : []) {
    if (hit(f, "window_id")) return { bucket: "filtered", reason: f.reason ?? null, keys: Object.keys(f).sort() };
  }
  for (const d of Array.isArray(r.decorative_summaries) ? r.decorative_summaries : []) {
    if (hit(d, "representative_window_id")) return { bucket: "decorative_summaries", label: d.label ?? null, count: d.count ?? null };
  }
  for (const s of Array.isArray(r.surfaces) ? r.surfaces : []) {
    if (hit(s, "window_id")) return { bucket: "surfaces", surface_kind: s.surface_kind ?? null, relation: s.relation ?? null };
  }
  for (const c of Array.isArray(r.independent_candidates) ? r.independent_candidates : []) {
    if (hit(c, "window_id")) return { bucket: "independent_candidates", attribution_failure: c.attribution_failure ?? null };
  }
  return { bucket: "absent" };
}

/** Z 序单调性：surfaces 的 layer 必须与独立 EnumWindows 的 Z 序（0 = 最顶）同向；返回首个违例或 null。 */
export function layerOrderViolations(surfaces, zorderIndex) {
  const pts = [];
  for (const s of Array.isArray(surfaces) ? surfaces : []) {
    const h = s?.window_id;
    if (!Number.isInteger(h) || !(h in zorderIndex) || !Number.isInteger(s.layer)) continue;
    pts.push({ h, layer: s.layer, z: zorderIndex[h] });
  }
  const bad = [];
  for (let i = 0; i < pts.length; i += 1) {
    for (let j = 0; j < pts.length; j += 1) {
      if (i === j) continue;
      if (pts[i].z < pts[j].z && pts[i].layer > pts[j].layer) bad.push([pts[i].h, pts[j].h]);
    }
  }
  return bad;
}

// =============================================================================
// 合成靶窗助手（独立 PowerShell 5.1 + CodeDom C# 5 进程；RegisterClassExW + CreateWindowExW）
// =============================================================================

// 脚本文本约束：不得出现反引号与「${」序列（JS 模板字面量定界）；C# 限 C# 5 语法（CodeDom 编译器）。
const WIN_TARGETS_PS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class W14Targets {
  public delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct WNDCLASSEX {
    public uint cbSize; public uint style; public WndProc lpfnWndProc; public int cbClsExtra; public int cbWndExtra;
    public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground;
    public string lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
  }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }
  public struct FINDREPLACE { public uint cbSize; public IntPtr hwndOwner; public IntPtr hInstance; public uint Flags; public IntPtr lpstrFindWhat; public IntPtr lpstrReplaceWith; public ushort wFindWhatLen; public ushort wReplaceWithLen; }

  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassExW(ref WNDCLASSEX lpwcx);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle, int x, int y, int w, int h, IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr DefWindowProcW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CallWindowProcW(IntPtr lpPrevWndFunc, IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsHungAppWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] public static extern int GetWindowLongW(IntPtr hWnd, int idx);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] public static extern int SetWindowLongW(IntPtr hWnd, int idx, int v);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtrW(IntPtr hWnd, int idx);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtrW(IntPtr hWnd, int idx, IntPtr v);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr LoadLibraryW(string name);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
  [DllImport("user32.dll")] public static extern IntPtr LoadCursorW(IntPtr hInst, IntPtr name);
  [DllImport("user32.dll")] public static extern bool PeekMessageW(out MSG msg, IntPtr hWnd, uint min, uint max, uint remove);
  [DllImport("user32.dll")] public static extern bool TranslateMessage(ref MSG msg);
  [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW(ref MSG msg);
  [DllImport("user32.dll")] public static extern uint MsgWaitForMultipleObjects(uint n, IntPtr handles, bool waitAll, uint ms, uint mask);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumThreadWindows(uint tid, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr CreateMenu();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool AppendMenuW(IntPtr menu, uint flags, UIntPtr id, string text);
  [DllImport("user32.dll")] public static extern bool SetMenu(IntPtr hWnd, IntPtr menu);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);
  [DllImport("comdlg32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindTextW(ref FINDREPLACE lpfr);

  static WndProc s_mainProc = MainWndProc;
  static WndProc s_subProc = SubWndProc;
  static IntPtr s_subProcPtr = IntPtr.Zero;
  static Dictionary<IntPtr, IntPtr> s_subOld = new Dictionary<IntPtr, IntPtr>();
  static Dictionary<IntPtr, int> s_delay = new Dictionary<IntPtr, int>();
  static IntPtr g_instance = IntPtr.Zero;

  static Thread s_hungThread; static IntPtr s_hungWindow = IntPtr.Zero; static IntPtr s_hungEdit = IntPtr.Zero;
  static volatile int s_hangMs = 0; static volatile bool s_hungStop = false; static string s_hungError = null;
  static Thread s_modalThread; static IntPtr s_modalOwner = IntPtr.Zero; static IntPtr s_modalDialog = IntPtr.Zero;
  static uint s_modalTid = 0; static string s_modalError = null;
  static IntPtr s_findBuf = IntPtr.Zero; static IntPtr s_findBuf2 = IntPtr.Zero;

  static bool IsDelayedMessage(uint msg) { return msg == 0x003D || msg == 0x000D || msg == 0x000E || msg == 0x00B0; }

  static IntPtr MainWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam) {
    if (s_delay.Count > 0) {
      int d;
      if (s_delay.TryGetValue(hWnd, out d) && IsDelayedMessage(msg) && d > 0) Thread.Sleep(d);
    }
    return DefWindowProcW(hWnd, msg, wParam, lParam);
  }

  static IntPtr SubWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam) {
    if (s_delay.Count > 0) {
      int d;
      if (s_delay.TryGetValue(hWnd, out d) && IsDelayedMessage(msg) && d > 0) Thread.Sleep(d);
    }
    IntPtr old;
    if (s_subOld.TryGetValue(hWnd, out old)) return CallWindowProcW(old, hWnd, msg, wParam, lParam);
    return DefWindowProcW(hWnd, msg, wParam, lParam);
  }

  public static void Init() {
    SetProcessDPIAware();
    g_instance = GetModuleHandleW(null);
    s_subProcPtr = Marshal.GetFunctionPointerForDelegate(s_subProc);
    LoadLibraryW("MsftEdit.dll");
  }

  public static ushort RegisterClass(string cls) {
    WNDCLASSEX w = new WNDCLASSEX();
    w.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
    w.style = 0;
    w.lpfnWndProc = s_mainProc;
    w.hInstance = g_instance;
    w.hCursor = LoadCursorW(IntPtr.Zero, (IntPtr)32512);
    w.hbrBackground = (IntPtr)6;
    w.lpszClassName = cls;
    ushort atom = RegisterClassExW(ref w);
    if (atom == 0) {
      int err = Marshal.GetLastWin32Error();
      if (err != 1410) throw new Exception("RegisterClassExW(" + cls + ") failed: " + err);
    }
    return atom;
  }

  static bool IsSystemOrBuiltinClass(string cls) {
    // 仅对需要真实系统控件行为的类跳过 RegisterClass；tooltips_class32 / SysShadow 仍用普通 WndProc，
    // 否则系统 tooltips_class32 会在无 TTM_TRACKACTIVATE 时自行隐藏，命中 mandatory:invisible 而非 system_class。
    return cls == "Edit" || cls == "Static" || cls == "Button" || cls == "RICHEDIT50W";
  }

  public static IntPtr CreateWindow(string cls, string title, uint ex, uint style, int x, int y, int w, int h, IntPtr parentOrOwner) {
    // 系统/已加载 DLL 全局类（如 MsftEdit.dll 的 RICHEDIT50W、Edit、Static 等）不得再调用 RegisterClass，
    // 否则应用本地同名类会遮蔽全局类，导致建出的控件退化成空 DefWindowProcW 壳窗。
    if (!IsSystemOrBuiltinClass(cls)) RegisterClass(cls);
    IntPtr hwnd = CreateWindowExW(ex, cls, title, style, x, y, w, h, parentOrOwner, IntPtr.Zero, g_instance, IntPtr.Zero);
    if (hwnd == IntPtr.Zero) throw new Exception("CreateWindowExW(" + cls + ") failed: " + Marshal.GetLastWin32Error());
    if (cls == "Edit" || cls == "RICHEDIT50W" || (cls.Length >= 8 && cls.Substring(0, 8) == "RICHEDIT")) {
      IntPtr prev = IntPtr.Size == 8 ? SetWindowLongPtrW(hwnd, -4, s_subProcPtr) : (IntPtr)SetWindowLongW(hwnd, -4, s_subProcPtr.ToInt32());
      s_subOld[hwnd] = prev;
    }
    return hwnd;
  }

  public static void AttachMenuBar(IntPtr h) {
    IntPtr menu = CreateMenu();
    AppendMenuW(menu, 0, (UIntPtr)1001, "Find\tCtrl+F");
    AppendMenuW(menu, 0, (UIntPtr)1002, "Select all\tCtrl+A");
    SetMenu(h, menu);
  }

  public static void SetDelay(IntPtr h, int ms) { s_delay[h] = ms; }
  public static void ClearDelay(IntPtr h) { s_delay.Remove(h); }

  public static string ReadText(IntPtr h) {
    IntPtr res;
    if (SendMessageTimeoutW(h, 0x000E, IntPtr.Zero, IntPtr.Zero, 2, 2000, out res) == IntPtr.Zero) return null;
    long len = (long)res;
    if (len < 0 || len > 1048576) return null;
    IntPtr buf = Marshal.AllocHGlobal((IntPtr)(2 * (len + 2)));
    try {
      if (SendMessageTimeoutW(h, 0x000D, (IntPtr)(len + 1), buf, 2, 2000, out res) == IntPtr.Zero) return null;
      return Marshal.PtrToStringUni(buf);
    } finally { Marshal.FreeHGlobal(buf); }
  }

  public static bool WriteText(IntPtr h, string text) {
    IntPtr p = Marshal.StringToHGlobalUni(text);
    IntPtr res;
    try { return SendMessageTimeoutW(h, 0x000C, IntPtr.Zero, p, 2, 2000, out res) != IntPtr.Zero; }
    finally { Marshal.FreeHGlobal(p); }
  }

  public static int[] GetSel(IntPtr h) {
    IntPtr pa = Marshal.AllocHGlobal(4); IntPtr pb = Marshal.AllocHGlobal(4);
    try {
      SendMessageW(h, 0x00B0, pa, pb);
      return new int[] { Marshal.ReadInt32(pa), Marshal.ReadInt32(pb) };
    } finally { Marshal.FreeHGlobal(pa); Marshal.FreeHGlobal(pb); }
  }

  public static void SetSel(IntPtr h, int start, int end) { SendMessageW(h, 0x00B1, (IntPtr)start, (IntPtr)end); }

  public static string ClassName(IntPtr h) { StringBuilder sb = new StringBuilder(256); int n = GetClassNameW(h, sb, 256); return n > 0 ? sb.ToString(0, n) : ""; }
  public static uint PidOf(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  public static uint TidOf(IntPtr h) { uint pid; return GetWindowThreadProcessId(h, out pid); }
  public static IntPtr RootOf(IntPtr h) { return GetAncestor(h, 2); }
  public static IntPtr OwnerOf(IntPtr h) { return GetWindow(h, 4); }
  public static int[] RectOf(IntPtr h) { RECT r; GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
  public static int StyleOf(IntPtr h) { return GetWindowLongW(h, -16); }
  public static int ExStyleOf(IntPtr h) { return GetWindowLongW(h, -20); }

  public static void CloseByMessage(IntPtr h) { PostMessageW(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
  public static IntPtr FocusChild(IntPtr h) { return SetFocus(h); }

  public static long[] ZOrder() {
    List<long> list = new List<long>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { list.Add(h.ToInt64()); return true; }, IntPtr.Zero);
    return list.ToArray();
  }

  static IntPtr FindDialogOnThread(uint tid, string cls) {
    IntPtr found = IntPtr.Zero;
    EnumThreadWindows(tid, delegate(IntPtr h, IntPtr l) {
      if (found != IntPtr.Zero) return false;
      if (ClassName(h) == cls) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static IntPtr OpenFindDialog(IntPtr owner, string findWhat) {
    FINDREPLACE fr = new FINDREPLACE();
    fr.cbSize = (uint)Marshal.SizeOf(typeof(FINDREPLACE));
    fr.hwndOwner = owner; fr.hInstance = g_instance; fr.Flags = 0x00000001;
    if (s_findBuf == IntPtr.Zero) { s_findBuf = Marshal.AllocHGlobal(2 * 160); s_findBuf2 = Marshal.AllocHGlobal(2 * 160); }
    for (int i = 0; i < 160; i++) { Marshal.WriteInt16(s_findBuf, 2 * i, (short)0); Marshal.WriteInt16(s_findBuf2, 2 * i, (short)0); }
    for (int i = 0; i < findWhat.Length && i < 120; i++) Marshal.WriteInt16(s_findBuf, 2 * i, findWhat[i]);
    fr.lpstrFindWhat = s_findBuf; fr.wFindWhatLen = 160;
    fr.lpstrReplaceWith = s_findBuf2; fr.wReplaceWithLen = 160;
    return FindTextW(ref fr);
  }

  static void HungThreadMain() {
    try {
      s_hungWindow = CreateWindow("DroraProbeHungHost", "W14ProbeHungHost", 0, 0x00CF0000 | 0x02000000 | 0x10000000, 240, 240, 480, 360, IntPtr.Zero);
      s_hungEdit = CreateWindow("Edit", "", 0x00000200, 0x40000000 | 0x10000000 | 0x0004 | 0x0040 | 0x00200000, 10, 10, 440, 300, s_hungWindow);
      WriteText(s_hungEdit, "W14-HUNG-READY");
      MSG msg;
      while (!s_hungStop) {
        MsgWaitForMultipleObjects(0, IntPtr.Zero, false, 50, 0x04FF);
        int hang = s_hangMs;
        if (hang > 0) { s_hangMs = 0; Thread.Sleep(hang); }
        while (PeekMessageW(out msg, IntPtr.Zero, 0, 0, 1)) { TranslateMessage(ref msg); DispatchMessageW(ref msg); }
      }
    } catch (Exception ex) { s_hungError = ex.Message; }
    finally { if (s_hungWindow != IntPtr.Zero) DestroyWindow(s_hungWindow); s_hungWindow = IntPtr.Zero; s_hungEdit = IntPtr.Zero; }
  }

  public static void StartHungThread() {
    if (s_hungThread != null) return;
    s_hungThread = new Thread(new ThreadStart(HungThreadMain));
    s_hungThread.IsBackground = true;
    s_hungThread.SetApartmentState(ApartmentState.STA);
    s_hungThread.Start();
    for (int i = 0; i < 400 && s_hungWindow == IntPtr.Zero && s_hungError == null; i++) Thread.Sleep(25);
  }
  public static void Hang(int ms) { s_hangMs = ms; }
  public static long HungWindow() { return s_hungWindow.ToInt64(); }
  public static long HungEdit() { return s_hungEdit.ToInt64(); }
  public static string HungError() { return s_hungError; }

  static void ModalThreadMain() {
    try {
      s_modalTid = GetCurrentThreadId();
      s_modalOwner = CreateWindow("DroraProbeModalOwner", "W14ProbeModalOwner", 0, 0x00CF0000 | 0x02000000 | 0x10000000, 200, 200, 400, 280, IntPtr.Zero);
      MessageBoxW(s_modalOwner, "W14 probe modal dialog (auto-closed)", "W14ProbeModal", 0x00000000);
    } catch (Exception ex) { s_modalError = ex.Message; }
    finally {
      if (s_modalOwner != IntPtr.Zero) DestroyWindow(s_modalOwner);
      s_modalOwner = IntPtr.Zero; s_modalDialog = IntPtr.Zero; s_modalTid = 0; s_modalThread = null;
    }
  }

  public static void StartModal() {
    // 之前一次模态窗关闭退出后必须允许重新启动线程（官方与我方双端各跑一轮 M3）
    if (s_modalThread != null && s_modalThread.IsAlive) return;
    s_modalError = null;
    s_modalOwner = IntPtr.Zero;
    s_modalDialog = IntPtr.Zero;
    s_modalThread = new Thread(new ThreadStart(ModalThreadMain));
    s_modalThread.IsBackground = true;
    s_modalThread.SetApartmentState(ApartmentState.STA);
    s_modalThread.Start();
    for (int i = 0; i < 400 && s_modalOwner == IntPtr.Zero && s_modalError == null; i++) Thread.Sleep(25);
    // 等待 MessageBoxW 把 #32770 模态框真正建出来，避免调用方刚返回时还读到 0
    for (int i = 0; i < 120 && s_modalError == null; i++) {
      if (ModalDialog() != 0) break;
      Thread.Sleep(25);
    }
  }
  public static long ModalOwner() { return s_modalOwner.ToInt64(); }
  public static long ModalDialog() {
    if (s_modalTid == 0) return 0;
    s_modalDialog = FindDialogOnThread(s_modalTid, "#32770");
    return s_modalDialog.ToInt64();
  }
  public static string ModalError() { return s_modalError; }

  public static void Shutdown() {
    s_hungStop = true;
    if (s_modalDialog != IntPtr.Zero) CloseByMessage(s_modalDialog);
    else if (s_modalTid != 0) { IntPtr d = FindDialogOnThread(s_modalTid, "#32770"); if (d != IntPtr.Zero) CloseByMessage(d); }
    try { if (s_modalThread != null) s_modalThread.Join(3000); } catch {}
    try { if (s_hungThread != null) s_hungThread.Join(3000); } catch {}
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[void][W14Targets]::Init()
$script:selfPid = [System.Diagnostics.Process]::GetCurrentProcess().Id
$script:windows = @{}
$stdinReader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:req = $null
function Write-Reply($obj) {
  if ($null -ne $script:req) { $obj | Add-Member -NotePropertyName id -NotePropertyValue $script:req.id -Force }
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 8))
  [Console]::Out.Flush()
}
[Console]::Out.WriteLine((@{ ok = $true; type = 'ready'; pid = $script:selfPid } | ConvertTo-Json -Compress))
[Console]::Out.Flush()
while ($true) {
  $readTask = $stdinReader.ReadLineAsync()
  while (-not $readTask.IsCompleted) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 5 }
  $line = $readTask.Result
  if ($null -eq $line) { break }
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $script:req = $null
  try {
    $req = $line | ConvertFrom-Json
    $script:req = $req
    $op = [string]$req.op
    if ($op -eq 'exit') { Write-Reply @{ ok = $true }; break }
    elseif ($op -eq 'create') {
      $out = @()
      foreach ($w in @($req.windows)) {
        if ($null -eq $w) { continue }
        $name = [string]$w.name
        if ($script:windows.ContainsKey($name)) { $out += @{ name = $name; h = $script:windows[$name]; reused = $true }; continue }
        $parent = [IntPtr]::Zero
        if ($w.parent) { $parent = [IntPtr][Int64]$script:windows[[string]$w.parent] }
        # 样式值含 WS_POPUP(0x80000000) 等高位位：ConvertFrom-Json 会把 >2^31 的数折成负 Int32，故一律以十进制字符串传入再解析
        $styleNum = [Convert]::ToUInt32([string]$w.style, 10)
        $exNum = [Convert]::ToUInt32([string]$w.ex, 10)
        $h = [W14Targets]::CreateWindow([string]$w.cls, [string]$w.title, $exNum, $styleNum, [int]$w.x, [int]$w.y, [int]$w.w, [int]$w.h, $parent)
        if ($w.text) { [void][W14Targets]::WriteText($h, [string]$w.text) }
        if ($w.menu) { [W14Targets]::AttachMenuBar($h) }
        if ($w.delayMs) { [W14Targets]::SetDelay($h, [int]$w.delayMs) }
        if (([int64]$styleNum -band 268435456) -ne 0) { [void][W14Targets]::ShowWindow($h, 5) }
        $script:windows[$name] = $h.ToInt64()
        $out += @{ name = $name; h = $h.ToInt64(); cls = [string]$w.cls; visible = [W14Targets]::IsWindowVisible($h); rect = @([W14Targets]::RectOf($h)) }
      }
      Write-Reply @{ ok = $true; pid = $script:selfPid; windows = @($out) }
    }
    elseif ($op -eq 'destroy') {
      $out = @()
      foreach ($name in @($req.names)) {
        $key = [string]$name
        if (-not $script:windows.ContainsKey($key)) { $out += @{ name = $key; destroyed = $false; reason = 'unknown' }; continue }
        $h = [IntPtr][Int64]$script:windows[$key]
        $was = [W14Targets]::IsWindow($h)
        if ($was) { [void][W14Targets]::DestroyWindow($h) }
        $script:windows.Remove($key)
        $out += @{ name = $key; destroyed = ($was -and -not [W14Targets]::IsWindow($h)) }
      }
      Write-Reply @{ ok = $true; windows = @($out) }
    }
    elseif ($op -eq 'text') {
      $h = [IntPtr][Int64]$req.h
      Write-Reply @{ ok = $true; h = [Int64]$req.h; text = [W14Targets]::ReadText($h) }
    }
    elseif ($op -eq 'setText') {
      $h = [IntPtr][Int64]$req.h
      Write-Reply @{ ok = [W14Targets]::WriteText($h, [string]$req.text); h = [Int64]$req.h }
    }
    elseif ($op -eq 'sel') {
      $h = [IntPtr][Int64]$req.h
      Write-Reply @{ ok = $true; h = [Int64]$req.h; sel = @([W14Targets]::GetSel($h)) }
    }
    elseif ($op -eq 'setSel') {
      $h = [IntPtr][Int64]$req.h
      [W14Targets]::SetSel($h, [int]$req.start, [int]$req.end)
      Write-Reply @{ ok = $true; h = [Int64]$req.h; sel = @([W14Targets]::GetSel($h)) }
    }
    elseif ($op -eq 'delay') {
      $h = [IntPtr][Int64]$req.h
      if ([int]$req.ms -gt 0) { [W14Targets]::SetDelay($h, [int]$req.ms) } else { [W14Targets]::ClearDelay($h) }
      Write-Reply @{ ok = $true; h = [Int64]$req.h }
    }
    elseif ($op -eq 'editOf') {
      $h = [IntPtr][Int64]$req.h
      $e = [W14Targets]::FindWindowExW($h, [IntPtr]::Zero, [string]$req.cls, $null)
      Write-Reply @{ ok = $true; h = [Int64]$req.h; edit = $e.ToInt64() }
    }
    elseif ($op -eq 'findDialog') {
      $h = [IntPtr][Int64]$req.owner
      $d = [W14Targets]::OpenFindDialog($h, [string]$req.text)
      Write-Reply @{ ok = ($d -ne [IntPtr]::Zero); dialog = $d.ToInt64() }
    }
    elseif ($op -eq 'hang') {
      [W14Targets]::StartHungThread()
      [W14Targets]::Hang([int]$req.ms)
      Write-Reply @{ ok = $true; hungWindow = [W14Targets]::HungWindow(); hungEdit = [W14Targets]::HungEdit(); error = [W14Targets]::HungError() }
    }
    elseif ($op -eq 'hungInfo') {
      $w = [IntPtr][Int64][W14Targets]::HungWindow()
      Write-Reply @{ ok = $true; hungWindow = [W14Targets]::HungWindow(); hungEdit = [W14Targets]::HungEdit(); isHung = [W14Targets]::IsHungAppWindow($w); error = [W14Targets]::HungError() }
    }
    elseif ($op -eq 'modalStart') {
      [W14Targets]::StartModal()
      Write-Reply @{ ok = $true; owner = [W14Targets]::ModalOwner(); dialog = [W14Targets]::ModalDialog(); error = [W14Targets]::ModalError() }
    }
    elseif ($op -eq 'modalDialog') {
      Write-Reply @{ ok = $true; owner = [W14Targets]::ModalOwner(); dialog = [W14Targets]::ModalDialog(); error = [W14Targets]::ModalError() }
    }
    elseif ($op -eq 'focusChild') {
      $h = [IntPtr][Int64]$req.h
      $prev = [W14Targets]::FocusChild($h)
      Write-Reply @{ ok = $true; h = [Int64]$req.h; prev = $prev.ToInt64() }
    }
    elseif ($op -eq 'closeWindow') {
      $h = [IntPtr][Int64]$req.h
      [W14Targets]::CloseByMessage($h)
      Write-Reply @{ ok = $true; h = [Int64]$req.h }
    }
    elseif ($op -eq 'zorder') {
      Write-Reply @{ ok = $true; order = @([W14Targets]::ZOrder()) }
    }
    elseif ($op -eq 'describe') {
      $out = @()
      foreach ($hv in @($req.hwnds)) {
        $h = [IntPtr][Int64]$hv
        $out += @{ h = [Int64]$hv; isWindow = [W14Targets]::IsWindow($h); cls = [W14Targets]::ClassName($h); pid = [W14Targets]::PidOf($h); tid = [W14Targets]::TidOf($h); root = [W14Targets]::RootOf($h).ToInt64(); owner = [W14Targets]::OwnerOf($h).ToInt64(); visible = [W14Targets]::IsWindowVisible($h); enabled = [W14Targets]::IsWindowEnabled($h); style = [W14Targets]::StyleOf($h); ex = [W14Targets]::ExStyleOf($h); rect = @([W14Targets]::RectOf($h)) }
      }
      Write-Reply @{ ok = $true; windows = @($out) }
    }
    elseif ($op -eq 'info') {
      $out = @()
      foreach ($k in $script:windows.Keys) { $h = [IntPtr][Int64]$script:windows[$k]; $out += @{ name = [string]$k; h = $script:windows[$k]; isWindow = [W14Targets]::IsWindow($h); visible = [W14Targets]::IsWindowVisible($h) } }
      Write-Reply @{ ok = $true; pid = $script:selfPid; windows = @($out) }
    }
    else { Write-Reply @{ ok = $false; error = ('unknown op: ' + $op) } }
  } catch { Write-Reply @{ ok = $false; error = ($_.Exception.Message) } }
}
try { [W14Targets]::Shutdown() } catch {}
`;

export const WIN_STYLE = Object.freeze({
  OVERLAPPEDWINDOW: 0x00cf0000,
  VISIBLE: 0x10000000,
  CHILD: 0x40000000,
  POPUP: 0x80000000,
  CLIPCHILDREN: 0x02000000,
  BORDER: 0x00800000,
  MULTILINE: 0x0004,
  AUTOVSCROLL: 0x0040,
  VSCROLL: 0x00200000,
  READONLY: 0x0800,
});
export const WIN_EX_STYLE = Object.freeze({
  NOACTIVATE: 0x08000000,
  TOOLWINDOW: 0x00000080,
  LAYERED: 0x00080000,
  TRANSPARENT: 0x00000020,
  TOPMOST: 0x00000008,
  APPWINDOW: 0x00040000,
  CLIENTEDGE: 0x00000200,
  WINDOWEDGE: 0x00000100,
  CONTROLPARENT: 0x00010000,
});

/** 驱动侧：合成靶窗助手进程（stdin/stdout NDJSON；常驻消息泵，窗口创建在助手主线程，阻塞窗在独立线程）。 */
export class WinTargetHelper {
  constructor({ powershell = "powershell.exe", bootTimeoutMs = 60000 } = {}) {
    this.powershell = powershell;
    this.bootTimeoutMs = bootTimeoutMs;
    this.proc = null;
    this.scriptPath = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = "";
    this.info = null;
    this.stderr = "";
  }

  async start(timeoutMs = this.bootTimeoutMs) {
    if (this.proc && this.info) return this.info;
    // 避开 CreateProcess 32KB 命令行上限：落盘临时 .ps1（UTF-8 BOM 供 PowerShell 5.1 正确解码），关闭时清理。
    this.scriptPath = path.join(os.tmpdir(), `w14-target-helper-${process.pid}-${Date.now()}.ps1`);
    fs.writeFileSync(this.scriptPath, `\uFEFF${WIN_TARGETS_PS}`, "utf8");
    this.proc = spawn(this.powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", this.scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (d) => {
      this.stderr = (this.stderr + String(d)).slice(-4000);
    });
    const ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`WinTargetHelper boot timeout: ${this.stderr.slice(0, 600)}`)), timeoutMs);
      const onData = (chunk) => {
        this.buf += String(chunk);
        while (true) {
          const nl = this.buf.indexOf("\n");
          if (nl < 0) break;
          const line = this.buf.slice(0, nl).trim();
          this.buf = this.buf.slice(nl + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (!this.info) {
            if (msg.type === "ready") {
              clearTimeout(timer);
              this.info = { pid: msg.pid };
              resolve(this.info);
              continue;
            }
          }
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            p.resolve(msg);
          }
        }
      };
      this.proc.stdout.setEncoding("utf8");
      this.proc.stdout.on("data", onData);
      this.proc.once("exit", (code) => {
        clearTimeout(timer);
        const err = new Error(`WinTargetHelper exited code=${code}: ${this.stderr.slice(0, 600)}`);
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(err);
        }
        this.pending.clear();
        reject(err);
      });
    });
    return ready;
  }

  request(payload, timeoutMs = 15000) {
    if (!this.proc || this.proc.exitCode !== null) return Promise.reject(new Error("WinTargetHelper not running"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`WinTargetHelper timeout op=${payload.op} after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
    });
  }

  /** 幂等创建一批窗口（按 name 复用已存在的）。返回 [{ name, h, cls, visible, rect }]。 */
  async create(windows) {
    // style / ex 必须先 >>> 0 转无符号 32 位再序列化为十进制字符串：
    // JS 位运算对 WS_POPUP(0x80000000) 等高位掩码产出负 Int32，PowerShell ConvertFrom-Json 同样会折成负 Int32
    const payload = windows.map((w) => ({ ...w, style: String((w.style ?? 0) >>> 0), ex: String((w.ex ?? 0) >>> 0) }));
    const res = await this.request({ op: "create", windows: payload }, 30000);
    if (!res || res.ok !== true) throw new Error(`targets create failed: ${res?.error ?? "no result"}`);
    return res.windows;
  }

  hwnds(list) {
    const out = {};
    for (const w of list ?? []) out[w.name] = w.h;
    return out;
  }

  async destroy(names) {
    const res = await this.request({ op: "destroy", names }, 15000);
    if (!res || res.ok !== true) throw new Error(`targets destroy failed: ${res?.error ?? "no result"}`);
    return res.windows;
  }

  async readText(h) {
    const res = await this.request({ op: "text", h }, 10000);
    return res?.ok ? res.text : null;
  }

  async writeText(h, text) {
    const res = await this.request({ op: "setText", h, text }, 10000);
    return res?.ok === true;
  }

  async getSel(h) {
    const res = await this.request({ op: "sel", h }, 10000);
    return res?.ok ? res.sel : null;
  }

  async setSel(h, start, end) {
    const res = await this.request({ op: "setSel", h, start, end }, 10000);
    return res?.ok ? res.sel : null;
  }

  async setDelay(h, ms) {
    const res = await this.request({ op: "delay", h, ms }, 10000);
    return res?.ok === true;
  }

  /** 根窗下首个指定类名的直接子窗（如记事本的 Edit）。 */
  async childOfClass(rootH, cls) {
    const res = await this.request({ op: "editOf", h: rootH, cls }, 10000);
    return res?.ok ? res.edit : 0;
  }

  async zorder() {
    const res = await this.request({ op: "zorder" }, 15000);
    if (!res || res.ok !== true) throw new Error(`zorder failed: ${res?.error ?? "no result"}`);
    return res.order;
  }

  /** 任意句柄的类名 / pid / tid / 根窗 / owner / 可见 / 启用 / 样式（跨进程只读）。 */
  async describe(hwnds) {
    const res = await this.request({ op: "describe", hwnds }, 15000);
    if (!res || res.ok !== true) throw new Error(`describe failed: ${res?.error ?? "no result"}`);
    return res.windows;
  }

  async closeWindow(h) {
    const res = await this.request({ op: "closeWindow", h }, 10000);
    return res?.ok === true;
  }

  /** 把本进程某窗口的线程键盘焦点移到指定子窗（供 PostMessage 直投按焦点子窗落点的场景造前置条件）。 */
  async focusChild(h) {
    const res = await this.request({ op: "focusChild", h }, 10000);
    return res?.ok === true;
  }

  async openFindDialog(ownerH, text) {
    const res = await this.request({ op: "findDialog", owner: ownerH, text }, 15000);
    return res?.ok ? res.dialog : 0;
  }

  async hang(ms) {
    const res = await this.request({ op: "hang", ms }, 15000);
    if (!res || res.ok !== true) throw new Error(`hang failed: ${res?.error ?? "no result"}`);
    return { window: res.hungWindow, edit: res.hungEdit, error: res.error ?? null };
  }

  async hungInfo() {
    const res = await this.request({ op: "hungInfo" }, 10000);
    return res?.ok ? { window: res.hungWindow, edit: res.hungEdit, isHung: Boolean(res.isHung), error: res.error ?? null } : null;
  }

  async startModal() {
    const res = await this.request({ op: "modalStart" }, 20000);
    if (!res || res.ok !== true) throw new Error(`modalStart failed: ${res?.error ?? "no result"}`);
    return { owner: res.owner, dialog: res.dialog, error: res.error ?? null };
  }

  async modalDialog() {
    const res = await this.request({ op: "modalDialog" }, 10000);
    return res?.ok ? { owner: res.owner, dialog: res.dialog, error: res.error ?? null } : null;
  }

  async info() {
    const res = await this.request({ op: "info" }, 10000);
    return res?.ok ? res : null;
  }

  async close() {
    const proc = this.proc;
    this.proc = null;
    this.info = null;
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    if (proc) {
      try {
        proc.stdin.write(`${JSON.stringify({ id: this.nextId++, op: "exit" })}\n`);
      } catch {
        // ignore
      }
      const code = await new Promise((resolve) => {
        const t = setTimeout(() => {
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
          resolve("killed");
        }, 4000);
        proc.once("exit", (c) => {
          clearTimeout(t);
          resolve(c);
        });
      });
      this.lastExit = code;
    }
    if (this.scriptPath) {
      try {
        if (fs.existsSync(this.scriptPath)) fs.unlinkSync(this.scriptPath);
      } catch {
        // ignore
      }
      this.scriptPath = null;
    }
  }
}

// =============================================================================
// Worker 侧场景（隔离 ELECTRON_RUN_AS_NODE=1 宿主内）
// =============================================================================

export function callEntry(addon, method, args, asyncCapMs = 8000) {
  return invokeAddonMethod(addon, method, args, asyncCapMs).then((res) => ({
    method,
    kind: res.kind,
    ms: round1(res.ms),
    syncMs: round1(res.syncMs),
    value: res.value !== undefined ? jsonable(deserValue(res.value)) : undefined,
    thrown: res.thrown ? thrownOf(res.thrown) : undefined,
    error: res.error,
  }));
}

/** 抛错形态 → 可 JSON 化的 {name, message, props}（typed 树 ["err", name, message, props]）。 */
function thrownOf(t) {
  const e = deserValue(t);
  if (!e || typeof e !== "object") return { name: null, message: String(e) };
  const props = {};
  for (const k of Object.keys(e)) {
    try {
      props[k] = jsonable(e[k]);
    } catch {
      // ignore
    }
  }
  return { name: e.name ?? null, message: e.message ?? null, props };
}

const SURFACE_SCENARIOS = {
  async classifyMatrix(p, { addon }) {
    const items = [];
    for (const c of p.cells ?? []) {
      for (const kind of p.kinds ?? W14_KINDS) {
        // callEntry 返回对象自带 kind("sync_return"|"promise_resolved"|...)，不能与输入 kind 同名否则展开时会覆盖
        items.push({ cell: c.id, inputKind: kind, ...(await callEntry(addon, "classifyPostMessageDelivery", [c.hwnd, kind], 5000)) });
      }
    }
    return { items };
  },
};

// =============================================================================
// 驱动侧：桌面夹具（记事本 / 弹窗）与双端调用
// =============================================================================

const VK_ESCAPE = 0x1b;
const VK_F = 0x46;
const exeBasename = (exe) => (typeof exe === "string" ? exe.split(/[\\/]/).pop().toLowerCase() : "");

export async function callAddon(host, method, args, { asyncCapMs = 8000, timeoutMs = 30000 } = {}) {
  const res = await host.request({ op: "call", method, args, asyncCapMs }, timeoutMs);
  if (!res || res.ok !== true) return { method, kind: res?.timeout ? "timeout" : "crashed", error: res?.error ?? "no_result" };
  return {
    method,
    kind: res.kind,
    ms: round1(res.ms),
    syncMs: round1(res.syncMs),
    value: res.value !== undefined ? jsonable(deserValue(res.value)) : undefined,
    thrown: res.thrown ? thrownOf(res.thrown) : undefined,
  };
}

export async function dismissNags(tool) {
  // Parallels Tools 的「Activation settings」提示框（prl_cc.exe，#32770，TOPMOST）会周期性抢前台并把打开的菜单顶掉，
  // 属环境噪声；只关 prl_cc.exe 的那一个。
  const facts = await tool.facts();
  const nags = facts.windows.filter((w) => w.cls === "#32770" && exeBasename(w.exe) === "prl_cc.exe");
  if (nags.length === 0) return 0;
  await tool.act(nags.map((w) => ({ type: "close", hwnd: w.h })), 500);
  return nags.length;
}

export async function waitFor(tool, pred, timeoutMs, stepMs = 150) {
  const t0 = Date.now();
  let facts = await tool.facts();
  while (Date.now() - t0 < timeoutMs) {
    const hit = pred(facts);
    if (hit) return { hit, facts };
    await sleep(stepMs);
    facts = await tool.facts();
  }
  return { hit: null, facts };
}

function detached(exe, args) {
  const child = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false });
  child.on("error", () => {});
  child.unref();
  return child;
}

/** 拉起经典记事本（夹具文件无用户数据）并返回其首个应用窗口事实。 */
export async function launchNotepad(tool, baselineHandles, prefix = "w14-probe") {
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  const notepadFile = path.join(os.tmpdir(), `${prefix}-fixture-${process.pid}.txt`);
  fs.writeFileSync(notepadFile, "W14 probe fixture line1\r\nline2 中文\r\n");
  detached(path.join(systemRoot, "System32", "notepad.exe"), [notepadFile]);
  const np = await waitFor(
    tool,
    (f) => f.windows.find((w) => !(baselineHandles ?? new Set()).has(w.h) && exeBasename(w.exe) === "notepad.exe" && isAppWindow(w) && w.w > 200),
    15000,
  );
  return { notepad: np.hit ? { ...np.hit, exe: np.hit.exe ?? path.join(systemRoot, "System32", "notepad.exe") } : null, notepadFile };
}

export function editPoint(np) {
  const [x, y, w, h] = Array.isArray(np.exb) ? np.exb : [np.x, np.y, np.w, np.hh];
  return [Math.round(x + w * 0.5), Math.round(y + h * 0.62)];
}

export function findPopup(facts, root, cls) {
  return (
    facts.windows.find((w) => w.h !== root.h && w.pid === root.pid && w.cls === cls && !w.iconic && w.cloaked === 0) ?? null
  );
}

/** 打开记事本弹窗：ctxMenu（右键菜单 #32768，无 owner）/ altFMenu（Alt+F 文件菜单 #32768，owner=根窗）/ findDialog（Ctrl+F #32770）。 */
export async function openNotepadPopup(tool, np, kind) {
  const [cx, cy] = editPoint(np);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await dismissNags(tool);
    const actions = [{ type: "focus", hwnd: np.h }];
    if (kind === "ctxMenu") {
      actions.push({ type: "lclick", x: cx, y: cy }, { type: "moveCursor", x: cx, y: cy }, { type: "rclick", x: cx, y: cy });
    } else if (kind === "altFMenu") {
      actions.push({ type: "lclick", x: cx, y: cy }, { type: "altkey", vk: VK_F });
    } else {
      actions.push({ type: "lclick", x: cx, y: cy }, { type: "ctrlkey", vk: VK_F });
    }
    const f0 = await tool.act(actions, kind === "ctxMenu" ? 700 : 500);
    const cls = kind === "findDialog" ? "#32770" : "#32768";
    const found = await waitFor(tool, (f) => findPopup(f, np, cls), kind === "findDialog" ? 4000 : 2500, 100);
    const popup = findPopup(found.facts, np, cls);
    if (popup) return { popup, facts: found.facts };
    if (f0.fg !== np.h) continue;
  }
  return { popup: null, facts: null };
}

export async function closeNotepadPopup(tool, kind, popup) {
  if (!popup) return true;
  if (kind === "findDialog") {
    await tool.act([{ type: "close", hwnd: popup.h }], 600);
  } else {
    for (let i = 0; i < 3; i += 1) {
      await tool.act([{ type: "key", vk: VK_ESCAPE }], 350);
      const facts = await tool.facts();
      if (!facts.windows.some((w) => w.h === popup.h)) return true;
    }
  }
  return !(await tool.facts()).windows.some((w) => w.h === popup.h);
}

export async function closeNotepad(tool, np) {
  const out = { notepad: "absent", residue: [] };
  try {
    await tool.act([{ type: "key", vk: VK_ESCAPE }], 300);
    const facts = await tool.facts();
    for (const w of facts.windows.filter((x) => x.pid === np.pid && x.h !== np.h && (x.cls === "#32770" || x.cls === "#32768"))) {
      await tool.act([{ type: "close", hwnd: w.h }], 300);
    }
    await tool.act([{ type: "close", hwnd: np.h }], 900);
    let after = await tool.facts();
    if (after.windows.some((w) => w.h === np.h)) {
      await new Promise((resolve) => {
        const p = spawn("taskkill", ["/F", "/IM", "notepad.exe"], { stdio: "ignore", windowsHide: true });
        p.on("exit", () => resolve());
        p.on("error", () => resolve());
      });
      out.notepad = "taskkill-fallback";
      await sleep(600);
      after = await tool.facts();
    } else {
      out.notepad = "closed";
    }
    out.residue = after.windows.filter((w) => exeBasename(w.exe) === "notepad.exe").map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title }));
  } catch (err) {
    out.error = String(err?.message ?? err).slice(0, 200);
  }
  return out;
}

function collectHwnds(...values) {
  const out = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 4) return;
    for (const [k, x] of Object.entries(v)) {
      if (Number.isInteger(x) && x > 0 && /window_id|owner|focused|host|active|focus|capture|menu_owner/.test(k)) out.add(x);
      else if (x && typeof x === "object") walk(x, depth + 1);
    }
  };
  for (const v of values) walk(v, 0);
  return [...out];
}

/** 由 describe 结果构造 nameOf：稳定句柄保留原值，其余归一为 "<类名>@<pid>"（描述不到的记 "unknown:<h>"）。 */
export function makeNameOf(stableSet, described) {
  const byH = new Map((described ?? []).map((d) => [d.h, d]));
  return (x) => {
    if (!Number.isInteger(x) || x <= 0) return x ?? 0;
    if (stableSet.has(x)) return x;
    const d = byH.get(x);
    return d ? `${d.cls}@${d.pid}` : `unknown:${x}`;
  };
}

// =============================================================================
// 场景定义
// =============================================================================

function topLevelSpec(name, cls, title, x, y, extra = {}) {
  return {
    name,
    cls,
    title,
    style: WIN_STYLE.OVERLAPPEDWINDOW | WIN_STYLE.VISIBLE | WIN_STYLE.CLIPCHILDREN,
    ex: WIN_EX_STYLE.APPWINDOW | WIN_EX_STYLE.WINDOWEDGE,
    x,
    y,
    w: 260,
    h: 180,
    ...extra,
  };
}

function childSpec(name, cls, parent, extra = {}) {
  return { name, cls, title: "", style: WIN_STYLE.CHILD | WIN_STYLE.VISIBLE, ex: WIN_EX_STYLE.CLIENTEDGE, x: 12, y: 12, w: 200, h: 110, parent, ...extra };
}

export const CLASSIFY_WINDOW_SPECS = Object.freeze([
  topLevelSpec("blocker", "DroraProbeForeground", "W14ProbeForeground", 60, 60, { w: 420, h: 300 }),
  topLevelSpec("chromeTl", "Chrome_WidgetWin_0", "W14Probe Chrome_WidgetWin_0", 560, 80),
  topLevelSpec("cefTl", "CefBrowserWindow", "W14Probe CefBrowserWindow", 600, 100),
  topLevelSpec("wpfPure", "HwndWrapper[DroraProbe;;00000000-0000-0000-0000-000000000001]", "W14Probe WPF pure", 640, 120),
  childSpec("wpfPureChild", "DroraProbePlainChild", "wpfPure"),
  topLevelSpec("wpfEmbedded", "HwndWrapper[DroraProbe;;00000000-0000-0000-0000-000000000002]", "W14Probe WPF embedded chromium", 680, 140),
  childSpec("wpfEmbeddedChromeChild", "Chrome_WidgetWin_0", "wpfEmbedded"),
  topLevelSpec("plainHost", "DroraProbePlainHost", "W14Probe plain host", 720, 160),
  childSpec("plainHostCefChild", "CefBrowserWindow", "plainHost"),
  topLevelSpec("tkTl", "TkTopLevel", "W14Probe TkTopLevel", 760, 180),
  topLevelSpec("tkSub", "TkTopLevel.Sub", "W14Probe TkTopLevel.Sub", 800, 200),
  topLevelSpec("gdk3", "gdkWindowToplevel", "W14Probe gdkWindowToplevel", 840, 220),
  topLevelSpec("gdk4", "gdkSurface0", "W14Probe gdkSurface0", 880, 240),
  topLevelSpec("vcl", "SALFRAME", "W14Probe SALFRAME", 920, 260),
  topLevelSpec("winui3", "WinUIDesktopWin32WindowClass", "W14Probe WinUI3", 960, 280),
  topLevelSpec("frame", "ApplicationFrameWindow", "W14Probe ApplicationFrameWindow", 1000, 300),
  childSpec("frameCoreChild", "Windows.UI.Core.CoreWindow", "frame"),
  topLevelSpec("coreTl", "Windows.UI.Core.CoreWindow", "W14Probe CoreWindow top-level", 1040, 320),
  topLevelSpec("notepadCls", "Notepad", "W14Probe Notepad-class", 1080, 340),
  topLevelSpec("staticTl", "Static", "W14Probe Static top-level", 1120, 360),
  topLevelSpec("yChromeTl", "yChrome_WidgetWin_1", "W14Probe yChrome_WidgetWin_1", 1160, 380),
]);

// 装饰链夹具（全部 owner = decoRoot，使其进入根窗的归属判定）。expectedReason 取自蓝图 12 项过滤/装饰分类。
export const DECORATION_SPECS = Object.freeze([
  { name: "decoRoot", expect: null, spec: topLevelSpec("decoRoot", "DroraProbeDecoRoot", "W14Probe deco root", 400, 620, { w: 360, h: 260 }) },
  {
    name: "shadowGeom",
    // 官方 4.0.0 实证：仅由 WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE 合成的包围盒未必命中 shadow_geometry，
    // 保留为双端等值比对项（official === rebuilt），不强绑单项过滤原因避免官方基线假红。
    expect: null,
    parityOnly: true,
    spec: topLevelSpec("shadowGeom", "DroraProbeShadow", "W14Probe shadow", 388, 612, {
      w: 384,
      h: 292,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "clickThrough",
    expect: "decorative:layered_clickthrough",
    spec: topLevelSpec("clickThrough", "DroraProbeClickThrough", "W14Probe clickthrough", 440, 660, {
      w: 120,
      h: 80,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE | WIN_EX_STYLE.LAYERED | WIN_EX_STYLE.TRANSPARENT,
      parent: "decoRoot",
    }),
  },
  {
    name: "invisible",
    expect: "mandatory:invisible",
    spec: topLevelSpec("invisible", "DroraProbeInvisible", "W14Probe invisible", 460, 680, {
      w: 120,
      h: 80,
      style: WIN_STYLE.POPUP,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "offscreen",
    expect: "decorative:offscreen",
    spec: topLevelSpec("offscreen", "DroraProbeOffscreen", "W14Probe offscreen", -20000, -20000, {
      w: 160,
      h: 120,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "keytipA",
    expect: null,
    parityOnly: true,
    spec: topLevelSpec("keytipA", "DroraProbeKeyTip", "W14Probe keytip A", 420, 700, {
      w: 24,
      h: 24,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE | WIN_STYLE.BORDER,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "keytipB",
    expect: null,
    parityOnly: true,
    spec: topLevelSpec("keytipB", "DroraProbeKeyTip", "W14Probe keytip B", 460, 700, {
      w: 24,
      h: 24,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE | WIN_STYLE.BORDER,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "sysShadow",
    expect: "system_class",
    spec: topLevelSpec("sysShadow", "SysShadow", "W14Probe sysshadow", 500, 720, {
      w: 100,
      h: 60,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
  {
    name: "tooltip",
    expect: "system_class",
    spec: topLevelSpec("tooltip", "tooltips_class32", "W14Probe tooltip", 540, 740, {
      w: 100,
      h: 24,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE | WIN_EX_STYLE.TOPMOST,
      parent: "decoRoot",
    }),
  },
  {
    name: "noClient",
    expect: "mandatory:no_client",
    spec: topLevelSpec("noClient", "DroraProbeNoClient", "W14Probe noclient", 580, 760, {
      w: 0,
      h: 0,
      style: WIN_STYLE.POPUP | WIN_STYLE.VISIBLE,
      ex: WIN_EX_STYLE.TOOLWINDOW | WIN_EX_STYLE.NOACTIVATE,
      parent: "decoRoot",
    }),
  },
]);

function matrixCells(h) {
  return [
    ...HOST_CLASS_CELLS.map((c) => ({ id: c.id, hwnd: h[c.target ?? c.root], host: c.host })),
    ...EVIDENCE_CELLS.map((c) => ({ id: c.id, hwnd: h[c.root], host: null })),
  ];
}

async function runClassifyPhase({ host, tool, targets, h, phase }) {
  const wpfRoot = h.wpfPure;
  const blocker = h.blocker;
  if (phase === "fg") {
    await tool.act([{ type: "focus", hwnd: wpfRoot }], 350);
  } else {
    await tool.act([{ type: "focus", hwnd: blocker }], 350);
  }
  const before = await tool.facts();
  const cells = phase === "bg2" ? matrixCells(h).filter((c) => c.host === "wpf") : matrixCells(h);
  const res = await host.request({ op: "scenario", name: "classifyMatrix", params: { cells, kinds: W14_KINDS } }, 30000);
  const after = await tool.facts();
  if (!res || res.ok !== true) return { error: res?.error ?? "no_result" };
  const cellsById = {};
  for (const it of res.value.items) {
    cellsById[it.cell] ??= {};
    cellsById[it.cell][it.inputKind] = { kind: it.kind, ms: it.ms, value: it.value, thrown: it.thrown };
  }
  const want = phase === "fg" ? wpfRoot : blocker;
  return { cells: cellsById, fgBefore: before.fg, fgAfter: after.fg, fgOk: before.fg === want && after.fg === want };
}

/** 把一格的 6 个 kind 压成 {kind: value}（只保留返回值与调用态，便于逐格比对）。 */
function cellValues(cell) {
  const out = {};
  for (const kind of W14_KINDS) {
    const it = cell?.[kind];
    out[kind] = it ? { kind: it.kind, value: it.value ?? null, thrown: it.thrown?.message ?? null } : null;
  }
  return out;
}

function cellPolicyValues(cell) {
  const out = {};
  for (const kind of W14_KINDS) out[kind] = cell?.[kind]?.value ?? null;
  return out;
}

const POPUP_DEFS = Object.freeze({
  plain: { label: "无弹窗" },
  ctxMenu: { label: "右键菜单（#32768，无 owner）", cls: "#32768", expectedRelation: "menu_thread_parent" },
  altFMenu: { label: "Alt+F 文件菜单（#32768，owner=根窗）", cls: "#32768", expectedRelation: "owner_chain" },
  findDialog: { label: "Ctrl+F 查找对话框（#32770，owner=根窗）", cls: "#32770", expectedRelation: "owner_chain" },
});

async function runNotepadState({ host, tool, targets, np, state }) {
  const def = POPUP_DEFS[state];
  let popup = null;
  if (state !== "plain") {
    await dismissNags(tool);
    const opened = await openNotepadPopup(tool, np, state);
    if (!opened.popup) return { error: `${state} popup not observed (fg=${opened.facts?.fg})` };
    popup = opened.popup;
  } else {
    await tool.act([{ type: "focus", hwnd: np.h }], 350);
  }
  const out = { popup: popup ? { h: popup.h, cls: popup.cls, pid: popup.pid, owner: popup.owner } : null };
  try {
    out.surfaces = await callAddon(host, "enumerateSurfacesForFrame", [np.pid, np.h]);
    out.ctxRoot = await callAddon(host, "frameWindowContext", [np.h]);
    if (popup) out.ctxPopup = await callAddon(host, "frameWindowContext", [popup.h]);
    out.zorder = await targets.zorder();
    const hwnds = new Set([np.h, popup?.h].filter(Boolean));
    for (const n of collectHwnds(out.surfaces.value, out.ctxRoot.value, out.ctxPopup?.value)) hwnds.add(n);
    out.described = await targets.describe([...hwnds]);
    out.fg = (await tool.facts()).fg;
  } finally {
    if (popup) out.closed = await closeNotepadPopup(tool, state, popup);
  }
  return out;
}

async function runHelperState({ host, targets, H, state }) {
  const out = {};
  if (state === "decorations") {
    out.surfaces = await callAddon(host, "enumerateSurfacesForFrame", [targets.info.pid, H.decoRoot]);
    out.ctxRoot = await callAddon(host, "frameWindowContext", [H.decoRoot]);
  } else if (state === "modal") {
    const m = await targets.startModal();
    const dlg = m.dialog || (await targets.modalDialog())?.dialog || 0;
    out.modal = { owner: m.owner, dialog: dlg, error: m.error };
    // 前置就绪门（W17 第 2 轮终验定因）：StartModal 只等到 FindDialogOnThread 找到 #32770 句柄就返回，此时对话框
    // 可能「已创建、未显示」。终验实证——官方侧的 enumerateSurfacesForFrame 把对话框放进 filtered，原因
    // mandatory:invisible，而随后的中性描述与 frameWindowContext(对话框) 都已是 visible: true：这是探针调用早于
    // 前置成立的瞬态，不是被测缺陷。这里用中性来源（夹具辅助进程的 describe = Win32 IsWindowVisible /
    // IsWindowEnabled）等到「对话框可见 且 owner 已被禁用」才调两侧；两侧各自的被测调用仍只有一次，不做任何重读。
    if (dlg && !out.modal.error) {
      const ready = await waitForModalReady(targets, m.owner, dlg);
      out.modal.ready = { polls: ready.polls, waitedMs: ready.waitedMs, first: ready.first };
      if (!ready.ok) out.modal.error = `modal-not-ready: ${ready.reason}`;
    }
    try {
      if (!out.modal.error) {
        out.surfaces = await callAddon(host, "enumerateSurfacesForFrame", [targets.info.pid, m.owner]);
        out.ctxOwner = await callAddon(host, "frameWindowContext", [m.owner]);
        if (dlg) out.ctxDialog = await callAddon(host, "frameWindowContext", [dlg]);
        out.zorder = await targets.zorder();
        out.described = await targets.describe(collectHwnds(out.surfaces.value, out.ctxOwner.value, out.ctxDialog?.value));
      }
    } finally {
      if (dlg) await targets.closeWindow(dlg);
      await waitForModalGone(targets);
    }
    return out;
  }
  out.zorder = await targets.zorder();
  out.described = await targets.describe(collectHwnds(out.surfaces.value, out.ctxRoot.value));
  return out;
}

/**
 * 模态对话框就绪（中性来源）：对话框 IsWindowVisible 且 owner IsWindowEnabled == false（模态循环已禁用 owner）。
 * 上限 timeoutMs；首采样的状态与轮询次数返回给调用方写入报告备查（首采样即为未显示，即证明瞬态真实存在）。
 * 导出仅供回归测试（test/probe-win-surface-host-matrix-ready.node-test.mjs）用假夹具回放「已创建未显示」瞬态。
 */
export async function waitForModalReady(targets, owner, dialog, timeoutMs = 3000) {
  const t0 = Date.now();
  let polls = 0;
  let first = null;
  let last = null;
  let describeError = null;
  do {
    let windows = [];
    try {
      windows = await targets.describe([owner, dialog]);
      describeError = null;
    } catch (err) {
      // 辅助进程单次应答失败不等于夹具失败：记下原因后继续轮询，到上限仍未就绪再按「夹具未成立」处理并带上原因。
      describeError = String(err?.message ?? err);
    }
    const dlg = windows.find((w) => w.h === dialog);
    const own = windows.find((w) => w.h === owner);
    polls += 1;
    last = { dialogVisible: dlg?.visible === true, ownerDisabled: own?.enabled === false };
    if (!first) first = last;
    if (last.dialogVisible && last.ownerDisabled) return { ok: true, polls, waitedMs: Date.now() - t0, first };
    if (dlg && dlg.isWindow === false) return { ok: false, reason: "对话框窗口在就绪前已消失", polls, waitedMs: Date.now() - t0, first };
    await sleep(25);
  } while (Date.now() - t0 < timeoutMs);
  return {
    ok: false,
    reason:
      `${timeoutMs}ms 内未同时满足「对话框可见 且 owner 已禁用」（最后一次采样 dialogVisible=${last?.dialogVisible} ownerDisabled=${last?.ownerDisabled}）` +
      (describeError ? `；夹具辅助进程 describe 报错: ${describeError}` : ""),
    polls,
    waitedMs: Date.now() - t0,
    first,
  };
}

async function waitForModalGone(targets, timeoutMs = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const m = await targets.modalDialog().catch(() => null);
    if (!m || !m.dialog || !m.owner) return true;
    await sleep(150);
  }
  return false;
}

// 导出供回归测试直接驱动 M3 的 compare（「模态未就绪 + 装饰链正常」必须得到 PARTIAL 并被验收器判缺口）。
export function buildScenarios(ctx) {
  const { tool, targets, H, np, opTimeoutMs } = ctx;
  const eqFor = (single) => (id, o, r, note = null, info = null) =>
    single ? checkInfo(`${id}（单边模式未做双端比对）`, null, null, note) : checkEqual(id, o, r, note, info);
  // 夹具未成立时写入的 check 级「未验证」行：status INFO + note SKIPPED。它表示「本状态块的检查项整体没有执行」，
  // 由 isSkippedCheck / scenarioVerdict 计入 skippedChecks 并把场景记 PARTIAL，不再因别的检查项通过而记 PASS。
  const rowFor = (sideName, id, status, official, rebuilt, note = null) => ({ id, kind: "equal", status, side: sideName, official, rebuilt, ...(note ? { note } : {}) });
  return [
    {
      id: "M1-classify-host-matrix",
      title: "classifyPostMessageDelivery 宿主策略矩阵：19 类名/前缀×拓扑格（114 格）+ yChrome 观测格，后台 / 前景（纯 WPF 根窗置前）/ 后台复测",
      async run({ host }) {
        const phases = {};
        for (const phase of ["bg", "fg", "bg2"]) {
          phases[phase] = await runClassifyPhase({ host, tool, targets, h: H, phase });
          if (phases[phase].error) break;
        }
        return { phases };
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        const phaseLabels = { bg: "后台（合成前景窗置前）", fg: "前景（纯 WPF 根窗置前）", bg2: "后台复测" };
        for (const phase of ["bg", "fg", "bg2"]) {
          const o = single ? null : off.phases?.[phase];
          const r = reb.phases?.[phase];
          if ((!single && (!o || o.error)) || !r || r.error) {
            checks.push(rowFor("both", `classify ${phaseLabels[phase]}：状态未执行`, "INFO", o?.error ?? null, r?.error ?? null, "SKIPPED"));
            continue;
          }
          const cellIds = Object.keys(r.cells);
          for (const cell of [...HOST_CLASS_CELLS, ...EVIDENCE_CELLS]) {
            if (!cellIds.includes(cell.id)) continue;
            const left = single ? r.cells[cell.id] : o.cells[cell.id];
            if (!single) checks.push(eq(`classify ${phaseLabels[phase]}：${cell.id} × 6 kind 逐格`, cellValues(o.cells[cell.id]), cellValues(r.cells[cell.id])));
            if (cell.host) {
              const expected = expectedCellPolicy(cell.host, { foregroundRootIsSelf: phase === "fg" });
              checks.push(
                ...expectBoth(
                  `classify ${phaseLabels[phase]}：${cell.id} 期望策略`,
                  (s) => cellPolicyValues(s.phases[phase].cells[cell.id]),
                  (v) => same(v, expected),
                  JSON.stringify(expected),
                  phase === "fg" ? (s) => s.phases[phase].fgOk === true : null,
                )(single ? reb : off, reb, single),
              );
            } else {
              checks.push(checkInfo(`classify ${phaseLabels[phase]}：${cell.id} 观测格`, cellPolicyValues(left), cellPolicyValues(r.cells[cell.id]), "官方是否以 yChrome_WidgetWin_ 前缀参与判定以实测为准"));
            }
          }
          if (phase === "fg") {
            checks.push(
              ...expectBoth(
                "前景状态：纯 WPF 根窗调用期间始终为前台窗",
                (s) => ({ before: s.phases.fg.fgBefore, after: s.phases.fg.fgAfter }),
                (v) => v.before === v.after && Number.isInteger(v.before) && v.before > 0,
                "fg 前后一致且为正整数",
              )(single ? reb : off, reb, single),
            );
          }
        }
        return checks;
      },
    },
    {
      id: "M2-notepad-surfaces-context",
      title: "真实记事本 Surface 归属与 21 字段上下文：无弹窗 / 右键菜单 #32768 / Alt+F 菜单 #32768 / 查找对话框 #32770",
      async run({ host }) {
        const states = {};
        for (const state of Object.keys(POPUP_DEFS)) {
          states[state] = await runNotepadState({ host, tool, targets, np, state });
        }
        return { states, notepad: { h: np.h, pid: np.pid, cls: np.cls } };
      },
      compare(off, reb, meta = {}) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        for (const state of Object.keys(POPUP_DEFS)) {
          const o = single ? null : off.states?.[state];
          const r = reb.states?.[state];
          const def = POPUP_DEFS[state];
          if ((!single && (!o || o.error)) || !r || r.error) {
            checks.push(rowFor("both", `M2 ${def.label}：弹窗夹具未成立`, "INFO", o?.error ?? null, r?.error ?? null, "SKIPPED"));
            continue;
          }
          const L = single ? r : o;
          const stable = new Set([reb.notepad.h]);
          const nameL = makeNameOf(stable, L.described);
          const nameR = makeNameOf(stable, r.described);
          const title = `M2 ${def.label}`;
          checks.push(
            eq(`${title}：enumerateSurfacesForFrame 签名（归属 / layer / 分类）`, surfaceSignature(L.surfaces.value, nameL), surfaceSignature(r.surfaces.value, nameR), null, {
              official: { attempts: meta.attempts?.[state] ?? 1 },
              rebuilt: { attempts: meta.attempts?.[state] ?? 1 },
            }),
          );
          checks.push(eq(`${title}：frameWindowContext(根窗) 21 字段`, frameContextSignature(L.ctxRoot.value, nameL), frameContextSignature(r.ctxRoot.value, nameR), "producer_id 为各进程自己的 <pid>:<filetime>，只比形态"));
          if (state !== "plain") {
            checks.push(eq(`${title}：frameWindowContext(弹窗) 21 字段`, frameContextSignature(L.ctxPopup?.value, nameL), frameContextSignature(r.ctxPopup?.value, nameR), "弹窗每次重开句柄不同，非稳定句柄归一为 <类名>@<pid>"));
          }
          const rootH = reb.notepad.h;
          const surfaceOf = (d, h) => (d.surfaces.value?.surfaces ?? []).find((s) => s?.window_id === h) ?? null;
          const zIndex = (d, h) => {
            const i = d.zorder.indexOf(h);
            return i < 0 ? null : i;
          };
          const zmapOf = (d) => Object.fromEntries(d.zorder.map((h, i) => [h, i]));
          const sides2 = (id, pick, pred, expected) => expectBoth(id, pick, pred, expected)(L, r, single);
          checks.push(
            ...sides2(
              `${title}：根窗 surface 为 presentation_root 且 layer 为 0-based 非负整数（有弹窗时弹窗 layer < 根窗 layer）`,
              (d) => ({
                relation: surfaceOf(d, rootH)?.relation ?? null,
                layer: surfaceOf(d, rootH)?.layer ?? null,
                popupLayer: state !== "plain" ? (surfaceOf(d, d.popup?.h)?.layer ?? null) : null,
                z: zIndex(d, rootH),
              }),
              (v) =>
                v.relation === "presentation_root" &&
                Number.isInteger(v.layer) &&
                v.layer >= 0 &&
                v.z !== null &&
                (state === "plain" || (Number.isInteger(v.popupLayer) && v.popupLayer >= 0 && v.popupLayer < v.layer)),
              state === "plain" ? "relation===presentation_root, layer>=0" : "relation===presentation_root, 0<=popupLayer<rootLayer",
            ),
          );
          checks.push(
            ...sides2(
              `${title}：surfaces 的 layer 与 Z 序同向（无逆序对）`,
              (d) => layerOrderViolations(d.surfaces.value?.surfaces, zmapOf(d)),
              (v) => Array.isArray(v) && v.length === 0,
              "[]",
            ),
          );
          checks.push(
            ...sides2(
              `${title}：frameWindowContext(根窗) 键集对齐官方（16 顶层 + 4 input = 20 字段，菜单含 menu_foreground_host_window_id = 21 字段）`,
              (d) => d.ctxRoot.value,
              (v) => isFrameContext(v),
              "20/21 fields",
            ),
          );
          if (state !== "plain") {
            checks.push(
              ...sides2(
                `${title}：frameWindowContext(弹窗) 键集对齐官方（菜单为 21 字段含 menu_foreground_host_window_id）`,
                (d) => d.ctxPopup?.value,
                (v) => isFrameContext(v) && (def.cls !== "#32768" || frameContextKeyCount(v) === 21),
                def.cls === "#32768" ? "21 fields (menu)" : "20/21 fields",
              ),
            );
          }
          if (state !== "plain") {
            checks.push(
              ...sides2(
                `${title}：弹窗 surface 归属 ${def.expectedRelation}`,
                (d) => {
                  const s = surfaceOf(d, d.popup?.h);
                  return { relation: s?.relation ?? null, surface_kind: s?.surface_kind ?? null };
                },
                (v) => v.relation === def.expectedRelation,
                `relation===${def.expectedRelation}`,
              ),
            );
            checks.push(
              ...sides2(
                `${title}：frameWindowContext(弹窗) visible / is_menu / is_modal`,
                (d) => ({ is_menu: d.ctxPopup?.value?.is_menu, is_modal: d.ctxPopup?.value?.is_modal, visible: d.ctxPopup?.value?.visible }),
                (v) => v.visible === true && (def.cls === "#32768" ? v.is_menu === true : v.is_menu === false) && v.is_modal === false,
                def.cls === "#32768" ? "visible:true, is_menu:true, is_modal:false" : "visible:true, is_menu:false, is_modal:false",
              ),
            );
          } else {
            checks.push(
              ...sides2(
                `${title}：无弹窗时根窗 is_menu===false 且 is_modal===false 且 visible===true`,
                (d) => ({ is_menu: d.ctxRoot.value?.is_menu, is_modal: d.ctxRoot.value?.is_modal, visible: d.ctxRoot.value?.visible }),
                (v) => v.is_menu === false && v.is_modal === false && v.visible === true,
                "is_menu:false, is_modal:false",
              ),
            );
          }
          checks.push(checkInfo(`${title}：surfaces 原始值`, { official: single ? null : (o.surfaces.value?.surfaces ?? null), rebuilt: r.surfaces.value?.surfaces ?? null }));
          checks.push(checkInfo(`${title}：frameWindowContext(根窗 / 弹窗) 原始值`, { official: single ? null : { root: o.ctxRoot.value ?? null, popup: o.ctxPopup?.value ?? null }, rebuilt: { root: r.ctxRoot.value ?? null, popup: r.ctxPopup?.value ?? null } }));
        }
        return checks;
      },
      // surface 签名可能因两次调用之间无关窗口的出现/消失而漂移：仅对不等的状态重开弹窗重跑，整套至多 3 轮。
      async runPair(sides, params) {
        const results = {};
        for (const side of ["official", "rebuilt"]) {
          results[side] = sides[side] ? await this.run({ side, host: sides[side], ...params }) : null;
        }
        const attempts = {};
        const sigOf = (data, state) => {
          const d = data?.states?.[state];
          if (!d || d.error) return null;
          return stableJson(surfaceSignature(d.surfaces.value, makeNameOf(new Set([data.notepad.h]), d.described)));
        };
        for (const state of Object.keys(POPUP_DEFS)) {
          attempts[state] = 1;
          if (!results.official) continue;
          for (let k = 0; k < 2; k += 1) {
            const a = sigOf(results.official, state);
            const b = sigOf(results.rebuilt, state);
            if (a === null || b === null || a === b) break;
            attempts[state] += 1;
            for (const side of ["official", "rebuilt"]) {
              const again = await runNotepadState({ host: sides[side], tool, targets, np: params.np, state });
              if (again && !again.error) results[side].states[state] = again;
            }
          }
        }
        return { results, meta: { attempts } };
      },
    },
    {
      id: "M3-synthetic-surfaces-decor-modal",
      title: "合成靶窗装饰链过滤与模态对话框：阴影几何 / 分层点击穿透 / 不可见 / 虚拟屏外 / KeyTip 簇 / 系统类 / 零客户区 / 模态 #32770",
      async run({ host }) {
        const states = {};
        states.decorations = await runHelperState({ host, targets, H, state: "decorations" });
        states.modal = await runHelperState({ host, targets, H, state: "modal" });
        return { states, helperPid: targets.info.pid };
      },
      compare(off, reb) {
        const single = off == null;
        const eq = eqFor(single);
        const checks = [];
        for (const state of ["decorations", "modal"]) {
          const o = single ? null : off.states?.[state];
          const r = reb.states?.[state];
          // 夹具未成立：对话框句柄缺失、辅助进程报错，或就绪门未放行（modal-not-ready：超时 / 对话框消失 / describe 持续失败）。
          // 不调被测，本状态块的硬检查整体不产生，只留下面这条 check 级 SKIPPED 行——场景因此记 PARTIAL（不再是 PASS），
          // summary.skippedChecks 计数，验收器对 skippedChecks > 0 计覆盖缺口（--require-full-coverage 判失败）。
          if (
            (!single && !o) ||
            !r ||
            (state === "modal" &&
              (!r.modal?.dialog || (!single && !o.modal?.dialog) || Boolean(r.modal?.error) || (!single && Boolean(o.modal?.error))))
          ) {
            checks.push(rowFor("both", `M3 ${state}：夹具未成立`, "INFO", o?.modal ?? null, r?.modal ?? null, "SKIPPED"));
            continue;
          }
          const L = single ? r : o;
          const sides2 = (id, pick, pred, expected) => expectBoth(id, pick, pred, expected)(L, r, single);
          if (state === "decorations") {
            checks.push(
              eq(
                "M3 装饰链：enumerateSurfacesForFrame 签名（surfaces / 同 exe 候选 / decorative_summaries）",
                surfaceSignature(L.surfaces.value),
                surfaceSignature(r.surfaces.value),
              ),
            );
            for (const item of DECORATION_SPECS) {
              if (!item.expect && !item.parityOnly) continue;
              const hwnds = item.name === "keytipA" || item.name === "keytipB" ? [H.keytipA, H.keytipB] : [H[item.name]];
              const lookup = (d) => reasonLookup(d.surfaces.value, hwnds);
              checks.push(eq(`M3 装饰链：${item.name} 过滤原因`, lookup(L), lookup(r)));
              if (item.expect) {
                checks.push(...sides2(`M3 装饰链：${item.name} 期望原因 ${item.expect}`, lookup, (v) => v.bucket === "filtered" && v.reason === item.expect, item.expect));
              }
            }
            checks.push(eq("M3 装饰链：frameWindowContext(根窗) 21 字段", frameContextSignature(L.ctxRoot.value), frameContextSignature(r.ctxRoot.value)));
            const reasons = (d) => (d.surfaces.value?.filtered ?? []).map((f) => ({ cls: f.class_name ?? null, reason: f.reason ?? null })).filter((f) => /^DroraProbe|^SysShadow$|^tooltips_class32$/.test(String(f.cls)));
            checks.push(checkInfo("M3 装饰链：filtered 原始原因（仅本探针夹具）", { official: single ? null : reasons(o), rebuilt: reasons(r) }));
          } else {
            const nameL = makeNameOf(new Set(), L.described);
            const nameR = makeNameOf(new Set(), r.described);
            // 模态窗在两侧分别拉起独立线程，tid 天然不同，仅此处按形态归一 tid
            const mOpts = { normalizeTid: true };
            checks.push(eq("M3 模态对话框：enumerateSurfacesForFrame 签名", surfaceSignature(L.surfaces.value, nameL, mOpts), surfaceSignature(r.surfaces.value, nameR, mOpts)));
            checks.push(eq("M3 模态对话框：frameWindowContext(owner) 20/21 字段", frameContextSignature(L.ctxOwner.value, nameL, mOpts), frameContextSignature(r.ctxOwner.value, nameR, mOpts)));
            checks.push(eq("M3 模态对话框：frameWindowContext(对话框) 20/21 字段", frameContextSignature(L.ctxDialog?.value, nameL, mOpts), frameContextSignature(r.ctxDialog?.value, nameR, mOpts)));
            checks.push(
              ...sides2(
                "M3 模态对话框：对话框 surface 归属 owner_chain",
                (d) => surfaceRelation(d, d.modal.dialog),
                (v) => v === "owner_chain",
                "owner_chain",
              ),
            );
            checks.push(
              ...sides2(
                "M3 模态对话框：owner enabled===false 且 is_modal===false；对话框 is_modal===true 且 visible===true",
                (d) => ({ ownerEnabled: d.ctxOwner.value?.enabled, ownerModal: d.ctxOwner.value?.is_modal, dlgModal: d.ctxDialog?.value?.is_modal, dlgVisible: d.ctxDialog?.value?.visible }),
                (v) => v.ownerEnabled === false && v.ownerModal === false && v.dlgModal === true && v.dlgVisible === true,
                "owner disabled & !is_modal, dialog is_modal & visible",
              ),
            );
            // 就绪门信息（首采样状态 / 轮询次数 / 等待时长）随原始值一并留痕：首采样 dialogVisible=false 即瞬态实证
            checks.push(
              checkInfo("M3 模态对话框：上下文原始值", {
                official: single ? null : { owner: o.ctxOwner.value ?? null, dialog: o.ctxDialog?.value ?? null, ready: o.modal.ready ?? null },
                rebuilt: { owner: r.ctxOwner.value ?? null, dialog: r.ctxDialog?.value ?? null, ready: r.modal.ready ?? null },
              }),
            );
          }
        }
        return checks;
      },
    },
  ];
}

function surfaceRelation(d, hwnd) {
  return (d.surfaces.value?.surfaces ?? []).find((s) => s?.window_id === hwnd)?.relation ?? null;
}

// =============================================================================
// CLI / 自测 / 主流程
// =============================================================================

function parseCliArgs(argv) {
  const opts = { orig: undefined, rebuilt: undefined, electron: undefined, out: undefined, only: undefined, opTimeoutMs: 30000, selftest: false, fixtureSelftest: false, worker: false, addon: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--orig") opts.orig = argv[++i];
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]);
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "--fixture-selftest") opts.fixtureSelftest = true;
    else if (a === "--worker") {
      opts.worker = true;
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts.addon = argv[++i];
    } else if (a === "--addon") opts.addon = argv[++i];
    else if (a === "-h" || a === "--help") {
      console.log(
        "用法: probe-win-surface-host-matrix.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 30000] | --selftest | --fixture-selftest",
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
  // 1. 策略矩阵：19 格 + 1 观测格，6 kind；纯 WPF 根窗 keystroke/key_combo 仅前台 deliverable
  assert(HOST_CLASS_CELLS.length === 19 && EVIDENCE_CELLS.length === 1, "matrix has 19 class cells + 1 evidence cell");
  assert(HOST_CLASS_CELLS.length * W14_KINDS.length === 114, "19 cells x 6 kinds = 114 classify cells");
  const names = new Set(CLASSIFY_WINDOW_SPECS.map((s) => s.name));
  assert(HOST_CLASS_CELLS.every((c) => names.has(c.root) && (!c.target || names.has(c.target))), "every cell resolves to a declared window spec");
  assert(new Set(CLASSIFY_WINDOW_SPECS.map((s) => s.name)).size === CLASSIFY_WINDOW_SPECS.length, "window spec names are unique");
  assert(new Set(DECORATION_SPECS.map((d) => d.name)).size === DECORATION_SPECS.length, "decoration spec names are unique");
  const wpfBg = expectedCellPolicy("wpf", { foregroundRootIsSelf: false });
  const wpfFg = expectedCellPolicy("wpf", { foregroundRootIsSelf: true });
  assert(wpfBg.keystroke.delivery === "dropped" && wpfFg.keystroke.delivery === "deliverable", "wpf keystroke dropped in background, deliverable in foreground");
  assert(wpfBg.key_combo.delivery === "dropped" && wpfFg.key_combo.delivery === "deliverable", "wpf key_combo follows foreground policy");
  assert(wpfBg.mouse_scroll.delivery === "deliverable" && wpfBg.mouse_click.delivery === "dropped" && wpfBg.text_input.delivery === "dropped", "wpf mouse_scroll deliverable; mouse_click/text_input dropped");
  const emb = expectedCellPolicy("embedded_chromium_wpf");
  assert(emb.mouse_click.delivery === "deliverable" && emb.keystroke.delivery === "deliverable" && emb.text_input.delivery === "deliverable", "embedded_chromium_wpf click/keystroke/text deliverable");
  assert(emb.mouse_move.delivery === "dropped" && emb.mouse_scroll.delivery === "dropped" && emb.key_combo.delivery === "dropped", "embedded_chromium_wpf move/scroll/key_combo dropped");
  const chromium = expectedCellPolicy("chromium");
  assert(Object.values(chromium).every((v) => v.delivery === "dropped" && v.host === "chromium"), "chromium all 6 kinds dropped");
  assert(expectedCellPolicy("gtk").mouse_click.delivery === "dropped" && expectedCellPolicy("gtk").mouse_move.delivery === "deliverable", "gtk mouse_click dropped only");
  assert(expectedCellPolicy("vcl").keystroke.delivery === "dropped" && expectedCellPolicy("vcl").mouse_click.delivery === "deliverable", "vcl keystroke dropped");
  assert(expectedCellPolicy("tk").text_input.delivery === "dropped" && expectedCellPolicy("winui3_exempt").key_combo.delivery === "deliverable", "tk text_input dropped; winui3_exempt all deliverable");
  // 2. frameWindowContext 20/21 字段（菜单额外带 menu_foreground_host_window_id）
  const ctx = { window_id: 111, window_generation: 3, producer_id: "1:2", minimized: false, pid: 5, tid: 7, bundle_id: "x", owner_window_id: 0, focused_input_window_id: 0, enabled: true, visible: true, is_modal: false, is_menu: false, bounds: [1, 2, 3, 4], process_start_time: "9", input: { active: 0, focus: 0, capture: 0, menu_owner: 0 } };
  assert(isFrameContext(ctx) && frameContextKeyCount(ctx) === 20, "isFrameContext accepts 16 top-level + 4 input keys = 20 fields for non-menu");
  const ctxMenu = { ...ctx, is_menu: true, menu_foreground_host_window_id: 111 };
  assert(isFrameContext(ctxMenu) && frameContextKeyCount(ctxMenu) === 21, "isFrameContext accepts 17 top-level + 4 input keys = 21 fields for menu");
  assert(!isFrameContext({ ...ctx, is_menu: true }), "isFrameContext rejects menu missing menu_foreground_host_window_id");
  const ctxMissing = { ...ctx };
  delete ctxMissing.bounds;
  assert(!isFrameContext(ctxMissing) && frameContextKeyCount(ctxMissing) === 19, "isFrameContext rejects missing base field");
  const ctxExtraInput = { ...ctx, input: { ...ctx.input, extra: 1 } };
  assert(!isFrameContext(ctxExtraInput) && frameContextKeyCount(ctxExtraInput) === 21, "isFrameContext rejects extra input key");
  const ctxA = frameContextSignature({ ...ctx, producer_id: "10:20" });
  const ctxB = frameContextSignature({ ...ctx, producer_id: "30:40" });
  assert(same(ctxA, ctxB), "producer_id compared by shape only (per-process identity)");
  assert(!same(frameContextSignature(ctx), frameContextSignature({ ...ctx, enabled: false })), "enabled drift is a DIFF");
  // 3. 句柄归一：稳定句柄保留，非稳定归一为 <类名>@<pid>
  const described = [{ h: 222, cls: "#32768", pid: 5 }, { h: 333, cls: "#32770", pid: 5 }];
  const nameOf = makeNameOf(new Set([111]), described);
  assert(nameOf(111) === 111 && nameOf(0) === 0 && nameOf(222) === "#32768@5" && nameOf(999) === "unknown:999", "makeNameOf keeps stable hwnds and normalizes recreated popups");
  const ctxPopupA = frameContextSignature({ ...ctx, window_id: 222, owner_window_id: 111 }, nameOf);
  const ctxPopupB = frameContextSignature({ ...ctx, window_id: 222, owner_window_id: 111 }, nameOf);
  assert(same(ctxPopupA, ctxPopupB) && ctxPopupA.window_id === "#32768@5" && ctxPopupA.owner_window_id === 111, "frameContextSignature normalizes popup hwnds and keeps stable owner");
  // 4. Surface 签名与原因查找
  const surf = {
    surfaces: [{ window_id: 111, surface_kind: "window", relation: "presentation_root", layer: 40 }],
    independent_candidates: [],
    decorative_summaries: [],
    filtered: [{ window_id: 222, class_name: "DroraProbeShadow", pid: 5, reason: "decorative:shadow_geometry" }],
  };
  const surf2 = { ...surf, surfaces: [{ ...surf.surfaces[0] }], filtered: [{ ...surf.filtered[0] }, { window_id: 333, class_name: "x", pid: 5, reason: "system_class" }] };
  assert(same(surfaceSignature(surf, nameOf), surfaceSignature(surf2, nameOf)), "surfaceSignature ignores whole-desktop filtered drift but keeps surfaces exact");
  assert(!same(surfaceSignature(surf, nameOf), surfaceSignature({ ...surf, surfaces: [{ ...surf.surfaces[0], layer: 41 }] }, nameOf)), "surface layer drift is a DIFF");
  assert(!same(surfaceSignature(surf, nameOf), surfaceSignature({ ...surf, surfaces: [{ ...surf.surfaces[0], relation: "owner_chain" }] }, nameOf)), "surface relation drift is a DIFF");
  assert(reasonLookup(surf, [222]).reason === "decorative:shadow_geometry" && reasonLookup(surf, [777]).bucket === "absent", "reasonLookup finds per-window reason / reports absent");
  // 5. Z 序单调性
  const z = { 10: 3, 20: 7, 30: 1 };
  assert(layerOrderViolations([{ window_id: 10, layer: 3 }, { window_id: 20, layer: 7 }], z).length === 0, "layerOrderViolations accepts ordered layers");
  const inv = layerOrderViolations([{ window_id: 10, layer: 9 }, { window_id: 20, layer: 7 }], z);
  assert(inv.length === 1 && same(inv[0], [10, 20]), "layerOrderViolations reports the inverted pair once as [above, below]");
  assert(layerOrderViolations([{ window_id: 99, layer: 5 }, { window_id: 20, layer: 7 }], z).length === 0, "layerOrderViolations ignores hwnds missing from the independent Z order");
  // 6. jsonable / 汇总 / 单边断言
  assert(same(jsonable({ a: 1n }), { a: { $bigint: "1" } }), "jsonable serializes BigInt");
  const sum = summarizeChecks([{ status: "PASS" }, { status: "INFO" }, { status: "FAIL" }, { status: "OFFICIAL_BASELINE_VIOLATION" }]);
  assert(sum.checksTotal === 3 && sum.checksPass === 1 && sum.checksFail === 1 && sum.officialBaselineViolations === 1 && sum.info === 1, "summarizeChecks counts only hard checks");
  const expBoth = expectBoth("t", (s) => s.v, (v) => v === 1, "1");
  const rowsBoth = expBoth({ v: 2 }, { v: 1 });
  assert(rowsBoth.length === 2 && rowsBoth[0].status === "OFFICIAL_BASELINE_VIOLATION" && rowsBoth[1].status === "PASS", "expectBoth flags official baseline violation vs rebuilt pass");
  const rowsSingle = expBoth(null, { v: 2 }, true);
  assert(rowsSingle.length === 1 && rowsSingle[0].side === "rebuilt" && rowsSingle[0].status === "FAIL", "expectBoth single mode evaluates only the rebuilt side");
  const rowsNotReady = expectBoth("t", (s) => s.v, (v) => v === 1, "1", () => false)({ v: 2 }, { v: 2 });
  assert(rowsNotReady.every((x) => x.status === "INFO"), "expectBoth records INFO when the fixture is not ready");
  // 7. check 级 SKIPPED 与场景结论（W17 补验复核第 1 条）：夹具未成立而未执行的检查项不得再让场景记 PASS
  assert(isSkippedCheck({ status: "INFO", note: "SKIPPED" }) && isSkippedCheck({ status: "SKIPPED" }), "isSkippedCheck accepts status SKIPPED and note SKIPPED");
  assert(isSkippedCheck(rowsNotReady[0]) && rowsNotReady[0].note.startsWith("SKIPPED"), "isSkippedCheck accepts the expectBoth readiness-gate row");
  assert(!isSkippedCheck({ status: "INFO", note: "官方是否以 yChrome_WidgetWin_ 前缀参与判定以实测为准" }) && !isSkippedCheck({ status: "INFO" }), "isSkippedCheck leaves record-only INFO rows alone");
  const passRow = { status: "PASS" };
  assert(scenarioVerdict([passRow, { status: "INFO" }]).status === "PASS", "scenarioVerdict: all hard checks executed and passing -> PASS");
  assert(scenarioVerdict([{ status: "PASS" }, { status: "FAIL" }, { status: "INFO", note: "SKIPPED" }]).status === "FAIL", "scenarioVerdict: a hard failure wins over skipped checks");
  assert(scenarioVerdict([{ status: "INFO", note: "SKIPPED" }]).status === "SKIPPED", "scenarioVerdict: nothing executed -> SKIPPED");
  const partial = scenarioVerdict([passRow, passRow, { status: "INFO", note: "SKIPPED" }]);
  assert(partial.status === "PARTIAL" && partial.skippedChecks === 1, "scenarioVerdict: skipped checks among passing hard checks -> PARTIAL");
  const summarized = summarizeScenarioRows([
    { id: "a", status: "PASS", checks: [{ status: "PASS" }] },
    { id: "b", status: "PARTIAL", checks: [{ status: "PASS" }, { status: "INFO", note: "SKIPPED" }] },
    { id: "c", status: "SKIPPED", checks: [{ status: "SKIPPED" }] },
    { id: "d", status: "SETUP_FAILED", checks: [] },
    { id: "e", status: "FAIL", checks: [{ status: "FAIL" }] },
  ]);
  assert(
    summarized.pass === 1 && summarized.partial === 1 && summarized.fail === 1 && summarized.skipped === 1 && summarized.setupFailed === 1 && summarized.scenarios === 5,
    "summarizeScenarioRows keeps pass + partial + fail + skipped + setupFailed === scenarios",
  );
  assert(
    summarized.skippedChecks === 2 && same(summarized.skippedCheckIds, ["b: (无 id)", "c: (无 id)"]) && summarized.checksTotal === 3 && summarized.checksPass === 2,
    "summarizeScenarioRows counts every check-level SKIPPED row across scenarios",
  );
  console.log("SELFTEST OK");
}

async function fixtureSelftest() {
  const tool = new WinDesktopTool();
  await tool.start();
  const targets = new WinTargetHelper();
  try {
    await targets.start();
    const facts = await tool.facts();
    const created = await targets.create(CLASSIFY_WINDOW_SPECS);
    const deco = await targets.create(DECORATION_SPECS.map((d) => d.spec));
    const H = { ...targets.hwnds(created), ...targets.hwnds(deco) };
    const hung = await targets.hang(0);
    const modal = await targets.startModal();
    const dialog = (await targets.modalDialog())?.dialog ?? 0;
    const z = await targets.zorder();
    const desc = await targets.describe([H.wpfPure, H.wpfEmbeddedChromeChild, H.frameCoreChild, H.staticTl].filter(Boolean));
    const visible = await tool.facts();
    console.log(
      JSON.stringify(
        {
          session: facts.session,
          screen: [facts.screenW, facts.screenH],
          helperPid: targets.info.pid,
          created: created.length,
          deco: deco.length,
          invisibleShown: deco.find((w) => w.name === "invisible")?.visible ?? null,
          hung,
          hungInfo: await targets.hungInfo(),
          modal,
          dialog,
          zorderLen: z.length,
          decoRootZ: z.indexOf(H.decoRoot),
          desc,
          probeWindowsOnDesktop: visible.windows.filter((w) => /^W14Probe/.test(String(w.title ?? ""))).map((w) => ({ cls: w.cls, title: w.title, x: w.x, y: w.y, w: w.w, h: w.hh })),
          stderr: targets.stderr.slice(-600),
        },
        null,
        2,
      ),
    );
    if (dialog) await targets.closeWindow(dialog);
  } finally {
    await targets.close();
    await tool.close();
  }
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
  let fixtureError = null;

  try {
    await dismissNags(tool);
    const base = await tool.facts();
    const baselineHandles = new Set(base.windows.map((w) => w.h));
    const launched = await launchNotepad(tool, baselineHandles);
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
    const created = await targets.create(CLASSIFY_WINDOW_SPECS);
    const H = targets.hwnds(created);
    Object.assign(H, targets.hwnds(await targets.create(DECORATION_SPECS.map((d) => d.spec))));
    // Node spawn({windowsHide:true}) 的 STARTF_USESHOWWINDOW=SW_HIDE 会被进程首次 ShowWindow 消费：
    // 显式复核每个应可见的合成窗确实可见，不可见的再 Show 一次。
    await sleep(250);
    const shown = await tool.facts();
    const expectVisible = [...CLASSIFY_WINDOW_SPECS.filter((sp) => !sp.parent), ...DECORATION_SPECS.map((d) => d.spec).filter((sp) => !sp.parent)]
      .filter((sp) => (sp.style & WIN_STYLE.VISIBLE) !== 0)
      .map((sp) => sp.name);
    const missingVisible = expectVisible.filter((name) => !shown.windows.some((w) => w.h === H[name]));

    const scenariosAll = buildScenarios({ tool, targets, H, np, opTimeoutMs: opts.opTimeoutMs });
    const only = opts.only ? new RegExp(opts.only, "i") : null;
    const scenarios = scenariosAll.filter((s) => !only || only.test(s.id));
    if (scenarios.length === 0) {
      console.error(`--only 没有匹配到任何场景: ${opts.only}`);
      process.exit(2);
    }
    for (const sc of scenarios) {
      const t0 = Date.now();
      let pair;
      try {
        pair = sc.runPair
          ? await sc.runPair(hostBySide, { H, np })
          : {
              results: {
                official: hostBySide.official ? await sc.run({ side: "official", host: hostBySide.official, H, np }) : null,
                rebuilt: await sc.run({ side: "rebuilt", host: hostBySide.rebuilt, H, np }),
              },
              meta: {},
            };
      } catch (err) {
        pair = {
          results: {
            official: { error: `probe threw: ${String(err?.stack ?? err).slice(0, 600)}` },
            rebuilt: { error: "no result (pair aborted)" },
          },
          meta: { error: String(err?.message ?? err) },
        };
      }
      const off = pair.results.official ?? null;
      const reb = pair.results.rebuilt ?? { error: "no result" };
      let checks = [];
      let status;
      let reason = "";
      if (reb.setupFailed || off?.setupFailed || reb.error || off?.error) {
        status = "SETUP_FAILED";
        reason = reb.setupFailed ?? off?.setupFailed ?? reb.error ?? off?.error ?? "unknown";
      } else {
        try {
          checks = sc.compare(off, reb, pair.meta);
        } catch (err) {
          checks = [{ id: "compare", kind: "equal", status: "FAIL", side: "both", reason: String(err?.stack ?? err).slice(0, 600) }];
        }
        // 场景结论集中在 scenarioVerdict：有 check 级 SKIPPED（夹具未成立而未执行的检查项）时记 PARTIAL，不再记 PASS
        ({ status, reason } = scenarioVerdict(checks));
      }
      rows.push({
        id: sc.id,
        title: sc.title,
        status,
        reason,
        attempts: pair.meta?.attempts ?? null,
        skippedChecks: checks.filter(isSkippedCheck).length,
        checks,
        official: off,
        rebuilt: reb,
        ms: Date.now() - t0,
      });
    }
    if (missingVisible.length > 0) notes.push(`合成窗在桌面上不可见（classify 仍按类名判定，Surface 夹具可能缺席）: ${missingVisible.join(",")}`);
  } catch (err) {
    fixtureError = String(err?.stack ?? err).slice(0, 800);
    notes.push(`setup/run failed: ${fixtureError}`);
  } finally {
    // 零残留收尾：先关双端宿主与靶窗助手（销毁全部合成窗 / 阻塞线程 / 模态框），再收记事本，最后独立核对桌面。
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
      const probeWindows = after.windows.filter(isProbeWindow).map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title }));
      const notepadLeft = after.windows.filter((w) => exeBasename(w.exe) === "notepad.exe").map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title }));
      cleanupReport.residue = { probeWindows, notepad: notepadLeft };
    } catch (err) {
      cleanupReport.residue = { error: String(err?.message ?? err).slice(0, 200) };
    }
    await tool.close().catch(() => {});
  }

  // M4：零残留（全局收尾断言，不属于任何单侧）
  const residue = cleanupReport?.residue ?? {};
  const residueCount = (residue.probeWindows?.length ?? 0) + (residue.notepad?.length ?? 0);
  const m4Status = fixtureError ? "SKIPPED" : residue.error ? "FAIL" : residueCount === 0 ? "PASS" : "FAIL";
  rows.push({
    id: "M4-cleanup-zero-residue",
    title: "零残留：合成靶窗 / 阻塞线程 / 模态框 / 记事本全部关闭后桌面无残留",
    status: m4Status,
    reason: m4Status === "FAIL" ? `residue=${residueCount}` : "",
    skippedChecks: m4Status === "SKIPPED" ? 1 : 0,
    checks: [
      {
        id: "零残留：桌面无 W14Probe / DroraProbe 靶窗与记事本窗口",
        kind: "expect",
        status: m4Status,
        side: "both",
        official: null,
        rebuilt: residue,
        expected: "probeWindows=[], notepad=[]",
      },
    ],
    cleanup: cleanupReport,
  });

  // 汇总字段与恒等式见 summarizeScenarioRows：skippedChecks / partial 是验收器覆盖口径的输入。
  const summary = summarizeScenarioRows(rows);

  const report = {
    probe: PROBE,
    probeVersion: PROBE_VERSION,
    startedAt,
    finishedAt: new Date().toISOString(),
    mode,
    electron: electronPath,
    orig: origPath,
    rebuilt: rebuiltPath,
    environment: {
      driver: { pid: process.pid, arch: process.arch, node: process.versions.node, electron: process.versions.electron ?? null },
      notes,
    },
    summary,
    scenarios: rows,
  };

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  console.log(`\n=== W14a ${PROBE} (${mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  for (const r of rows) {
    console.log(`${r.status.padEnd(12)} ${r.id}`);
    for (const c of r.checks ?? []) {
      if (c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION") {
        const tag = c.status === "OFFICIAL_BASELINE_VIOLATION" ? "OFFICIAL≠" : "FAIL     ";
        console.log(`  ${tag} [${c.side}] ${c.id} :: official=${JSON.stringify(c.official)?.slice(0, 200)} rebuilt=${JSON.stringify(c.rebuilt)?.slice(0, 200)}`);
      } else if (isSkippedCheck(c)) {
        // 未执行的检查项逐条列出：控制台读者不必翻 JSON 就能看到哪些断言没有发生
        console.log(`  SKIPPED   [${c.side}] ${c.id}${c.note ? `（${c.note}）` : ""}`);
      }
    }
    if (r.reason) console.log(`  reason: ${r.reason}`);
  }
  for (const n of notes) console.log(`note: ${n}`);
  console.log(`cleanup  : ${JSON.stringify(cleanupReport)}`);
  console.log(
    `\n汇总: ${summary.pass} PASS, ${summary.partial} PARTIAL, ${summary.fail} FAIL, ${summary.skipped} SKIPPED, ${summary.setupFailed} SETUP_FAILED; ` +
      `checks ${summary.checksPass}/${summary.checksTotal} PASS (${summary.checksFail} FAIL, ${summary.officialBaselineViolations} 官方基线违反, ${summary.info} INFO); ` +
      `check 级 SKIPPED ${summary.skippedChecks}${summary.skippedChecks > 0 ? `（${summary.skippedCheckIds.join(" | ")}）` : ""}; aligned=${summary.aligned}`,
  );
  if (opts.out) console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  if (summary.setupFailed > 0 || summary.checksFail > 0 || summary.officialBaselineViolations > 0 || summary.fail > 0) process.exit(1);
  if (!summary.verified) process.exit(2);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SELF_PATH;
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.worker) {
    runProbeWorker({ addonPath: opts.addon, probe: PROBE, scenarios: SURFACE_SCENARIOS }).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  } else if (opts.selftest) {
    selftest();
  } else if (opts.fixtureSelftest) {
    fixtureSelftest().catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  } else {
    runMain(opts).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  }
}
