#!/usr/bin/env node
/**
 * W16 专项真机双端对照探针：Ghost 像素级覆盖窗（ZcodeGhostCursorOverlay）。
 *
 * 同一台 Win11 交互桌面（Session 1）上，官方 ZCode 4.0.0 ax_native.node 与我方 ax_native_win.node 各在独立
 * ELECTRON_RUN_AS_NODE=1 隔离宿主内加载（子进程注入 ZCODE_CUA_CURSOR_OVERLAY=always；两侧严格串行——官方宿主
 * 退出后再起我方宿主，避免两个同名覆盖窗同时存在干扰 FindWindowW 与 Z 序；每侧分两个顺序宿主：宿主 A 跑
 * G1/G3/G4，宿主 B 跑 G2，因为官方 4.0.0 的 ghostHide() 具有粘滞性，隐藏后后续 ghostMove 不再显示），逐项对照：
 *   - G1 覆盖窗身份：ghostInit() === true；FindWindowW(L"ZcodeGhostCursorOverlay", L"Zcode Ghost Cursor") 的
 *     类名 / 标题 / 扩展样式（WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW，无 TOPMOST）/
 *     样式（WS_POPUP | WS_VISIBLE）/ 虚拟屏矩形 / 归属宿主 pid；enumerateSurfacesForFrame 把它归入
 *     decorative:layered_clickthrough。
 *   - G2 配色与状态机：ghostPaletteSelftest 全字段（palette 11 色 + samples 2 色）逐值精确；16 导出按脚本序列驱动
 *     （init / 开关 / 会话光标 / 涟漪 / turnEnd / remove / show / hide），每步返回值与落稳后的 ghostState().groups
 *     结构逐值对照（idle / occlusion / feedback alpha、animating、displayGeneration 属时序漂移，不参与逐值比对）。
 *     就绪态开关经 UI 线程命令生效（未就绪宿主恒 true，见 win97 目录）：ghostSetMultiCursorEnabled(false/true) 之后按
 *     ghostState.multiCursorEnabled 的期望值等待落稳（predicate），再断言翻转；带 predicate 的落稳步骤不得超时。
 *   - G3 像素级：置顶纯绿 #00B050 合成靶窗中心执行任务书序列
 *     ghostSetRequestSession("s1") + ghostBeginActionWithTitle(1,"点击按钮","测试会话") + ghostMove + ghostClickRipple，
 *     轮询落稳后以 captureMonitorPngAsync 全屏截图 + 纯 Node zlib PNG 解码裁剪统计：
 *       · 覆盖窗可被采集（GetWindowDisplayAffinity === WDA_NONE）时裁剪区出现光标填充色 #1F8CFF 像素与徽章胶囊像素；
 *       · ghostSetCapture(true) 后覆盖窗转 WDA_EXCLUDEFROMCAPTURE，截图 100% 纯背景。
 *     口径说明（官方 4.0.0 x64 + arm64 真机实证）：极性是 ghostSetCapture(true) = 从截图中「排除」，与任务书原文的
 *     true / false 方向相反，本探针以官方为准；切换后合成器有约 0.3–1 s 的帧延迟，故先轮询 affinity 落定、再等待两帧
 *     后截图并有限重试；涟漪为短促动画，立即截图属时序敏感量，只记 INFO 不作硬断言。
 *   - G4 遮挡与 idle：不透明置顶遮挡窗盖住光标期间 occlusionAlpha 采样；撤除后 idleAlpha 衰减时间线（官方约 20 s 开始，
 *     ~1.2 s 归零并隐藏），再次 ghostMove 重新显示；清理后零残留（覆盖窗随宿主退出消失、靶窗销毁、光标归位）。
 *   - G4 粘滞隐藏（复核意见 #1 固化为断言）：ghostHide 之后再次 ghostMove 仍返回 true 并把光标落位到新坐标
 *     （default 组 placed === true），但顶层 / default 组 shown 保持 false、occlusionAlpha 保持 0、新位置截图仍 100% 纯背景
 *     —— 移动不得把隐藏态重新显示（idle 归零后的「再次 ghostMove 重新显示」是另一条路径，两者不可混淆）。
 *
 * 用法：
 *   node probe-win-ghost-render.mjs --orig <官方 ax_native.node> --rebuilt <我方 ax_native_win.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--idle-ms 26000]
 *   node probe-win-ghost-render.mjs --selftest    # 纯函数自测（不依赖 Windows）
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { ElectronAddonHost, runProbeWorker, WinDesktopTool, decodePngRgba } from "./probe-win-capture-composite.mjs";
import { same, jsonable, checkEqual, checkInfo, expectBoth, summarizeChecks, callEntry, callAddon, dismissNags } from "./probe-win-surface-host-matrix.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-ghost-render";
const PROBE_VERSION = 3;

const GHOST_CLASS = "ZcodeGhostCursorOverlay";
const GHOST_TITLE = "Zcode Ghost Cursor";
const GHOST_OVERLAY_ENV = "always";
const BG_CLASS = "DroraProbeW16GhostBg";
const BG_TITLE = "W16ProbeGhostBg";
const OCC_CLASS = "DroraProbeW16GhostOccluder";
const OCC_TITLE = "W16ProbeGhostOccluder";
const WS_POPUP = 0x80000000;
const WS_VISIBLE = 0x10000000;
const WS_EX = Object.freeze({ TOPMOST: 0x8, TRANSPARENT: 0x20, TOOLWINDOW: 0x80, LAYERED: 0x80000, NOACTIVATE: 0x8000000 });
const WDA_NONE = 0;
const WDA_EXCLUDEFROMCAPTURE = 0x11;
const POPUP_VISIBLE = String((WS_POPUP | WS_VISIBLE) >>> 0);
// COLORREF 为 0x00BBGGRR：#00B050 → 0x0050B000，#202020 → 0x00202020（以十进制字符串传入，避开 >2^31 的 JSON 数值坑）
const COLORREF_GREEN = String(0x50b000);
const COLORREF_DARK = String(0x202020);
// 粘滞隐藏用例的 ghostMove 位移：仍在截图裁剪区与纯绿靶窗内，新位置若被重新显示会出现光标填充色像素
const HIDE_MOVE = Object.freeze({ dx: 48, dy: 32 });
const BG_RGB = Object.freeze([0, 176, 80]);
const CURSOR_RGB = Object.freeze([31, 140, 255]);
const BG_TOL = 16;
const CURSOR_TOL = 6;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);
const round2 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : n);

// =============================================================================
// 纯函数（自测覆盖）
// =============================================================================

/** 官方 ghostPaletteSelftest 逐色精确值（x64 与 arm64 一致）。 */
export const OFFICIAL_GHOST_PALETTE = Object.freeze({
  "0": [255, 228, 133],
  "1": [246, 152, 219],
  "2": [205, 222, 130],
  "3": [255, 211, 228],
  "4": [146, 209, 255],
  "5": [255, 208, 88],
  "6": [175, 223, 238],
  "7": [255, 189, 180],
  "8": [247, 41, 103],
  "9": [70, 198, 215],
  "10": [188, 172, 221],
});
export const OFFICIAL_GHOST_SAMPLES = Object.freeze({ default: [31, 140, 255], "agent-3": [205, 222, 130] });

function hasExactKeys(obj, keys) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  const actual = Object.keys(obj).sort();
  const want = [...keys].sort();
  return actual.length === want.length && want.every((k, i) => actual[i] === k);
}

export function isOfficialGhostPalette(v) {
  if (!hasExactKeys(v, ["palette", "samples"])) return false;
  if (!hasExactKeys(v.palette, Object.keys(OFFICIAL_GHOST_PALETTE)) || !hasExactKeys(v.samples, Object.keys(OFFICIAL_GHOST_SAMPLES))) {
    return false;
  }
  const rgb = (c, want) => hasExactKeys(c, ["b", "g", "r"]) && c.r === want[0] && c.g === want[1] && c.b === want[2];
  return (
    Object.entries(OFFICIAL_GHOST_PALETTE).every(([k, want]) => rgb(v.palette[k], want)) &&
    Object.entries(OFFICIAL_GHOST_SAMPLES).every(([k, want]) => rgb(v.samples[k], want))
  );
}

/**
 * ghostState 归一化：丢弃时序漂移键（三种 alpha / animating / displayGeneration），保留结构、shown / placed /
 * 坐标 / 徽章 / 配色，供官方与我方逐值比对。
 */
export function normalizeGhostState(state) {
  if (!state || typeof state !== "object") return state ?? null;
  const out = {
    ready: state.ready,
    enabled: state.enabled,
    shown: state.shown,
    ripples: state.ripples,
    multiCursorEnabled: state.multiCursorEnabled,
    sessionCount: state.sessionCount,
    groups: {},
  };
  const groups = state.groups && typeof state.groups === "object" ? state.groups : {};
  for (const name of Object.keys(groups).sort()) {
    const g = groups[name] ?? {};
    out.groups[name] = {
      keys: Object.keys(g).sort(),
      multi: g.multi,
      shown: g.shown,
      placed: g.placed,
      badgeText: g.badgeText,
      fillHex: g.fillHex,
      x: typeof g.x === "number" ? Math.round(g.x) : (g.x ?? null),
      y: typeof g.y === "number" ? Math.round(g.y) : (g.y ?? null),
    };
  }
  return out;
}

/** ghostState 的时序量摘要（三种 alpha / animating），只用于 INFO 展示。 */
export function ghostVolatileSummary(state) {
  const groups = state?.groups && typeof state.groups === "object" ? state.groups : {};
  const out = {};
  for (const [name, g] of Object.entries(groups)) {
    out[name] = { idle: round2(g?.idleAlpha), occ: round2(g?.occlusionAlpha), fb: round2(g?.feedbackAlpha), an: g?.animating };
  }
  return { shown: state?.shown, groups: out };
}

const isNear = (r, g, b, want, tol) => Math.abs(r - want[0]) <= tol && Math.abs(g - want[1]) <= tol && Math.abs(b - want[2]) <= tol;

/** 裁剪区像素统计（宿主内对纯 Node 解码后的 RGBA 调用）：nonBg = 偏离纯绿背景的像素数，cursorFill = #1F8CFF 填充像素数。 */
export function cropStats(img, region) {
  const [rx, ry, rw, rh] = region;
  let nonBg = 0;
  let cursorFill = 0;
  let minx = rw;
  let miny = rh;
  let maxx = -1;
  let maxy = -1;
  const hist = new Map();
  for (let y = 0; y < rh; y += 1) {
    const rowBase = ((ry + y) * img.width + rx) * 4;
    for (let x = 0; x < rw; x += 1) {
      const s = rowBase + x * 4;
      const r = img.rgba[s];
      const g = img.rgba[s + 1];
      const b = img.rgba[s + 2];
      if (isNear(r, g, b, BG_RGB, BG_TOL)) continue;
      nonBg += 1;
      if (isNear(r, g, b, CURSOR_RGB, CURSOR_TOL)) cursorFill += 1;
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
      const k = `${r},${g},${b}`;
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
  }
  return {
    nonBg,
    cursorFill,
    bbox: nonBg ? [minx + rx, miny + ry, maxx - minx + 1, maxy - miny + 1] : null,
    top: [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([color, count]) => ({ color: color.split(",").map(Number), count })),
  };
}

/**
 * 截图分类：pure（100% 纯背景）/ cursor（仅默认光标）/ badge（光标 + 徽章胶囊）。
 * 阈值取自官方 4.0.0 x64 / arm64 实测（仅光标 nonBg≈2060 / cursorFill=849；带徽章 nonBg≈11215），各留 40% 以上余量。
 */
export function classifyCrop(stats, expect) {
  if (!stats) return { ok: false, reason: "no_stats" };
  if (expect === "pure") {
    return stats.nonBg === 0 ? { ok: true } : { ok: false, reason: `nonBg=${stats.nonBg} (expect 0)` };
  }
  if (stats.cursorFill < 500 || stats.cursorFill > 1200) {
    return { ok: false, reason: `cursorFill=${stats.cursorFill} (expect 500..1200)` };
  }
  if (expect === "cursor") {
    return stats.nonBg >= 1200 && stats.nonBg <= 3500 ? { ok: true } : { ok: false, reason: `nonBg=${stats.nonBg} (expect 1200..3500)` };
  }
  if (expect === "badge") {
    return stats.nonBg >= 6000 && stats.nonBg <= 18000 ? { ok: true } : { ok: false, reason: `nonBg=${stats.nonBg} (expect 6000..18000)` };
  }
  return { ok: false, reason: `unknown expectation ${expect}` };
}

/** 覆盖窗样式断言（官方 4.0.0：ex=0x080800A0，style=0x94000000）。 */
export function overlayStyleReport(window) {
  if (!window || typeof window !== "object") return { ok: false, reason: "no_window", checks: {} };
  const ex = Number(window.ex) >>> 0;
  const style = Number(window.style) >>> 0;
  const checks = {
    className: window.cls === GHOST_CLASS,
    title: window.title === GHOST_TITLE,
    layered: (ex & WS_EX.LAYERED) !== 0,
    transparent: (ex & WS_EX.TRANSPARENT) !== 0,
    noActivate: (ex & WS_EX.NOACTIVATE) !== 0,
    toolWindow: (ex & WS_EX.TOOLWINDOW) !== 0,
    notTopmost: (ex & WS_EX.TOPMOST) === 0,
    popup: (style & WS_POPUP) !== 0,
    visible: (style & WS_VISIBLE) !== 0,
  };
  return { ok: Object.values(checks).every(Boolean), checks, ex, style };
}

/** enumerateSurfacesForFrame 对覆盖窗的归类摘要（官方：过滤出 surfaces，落入 filtered[] 且 reason = decorative:layered_clickthrough）。 */
export function overlaySurfaceSummary(surfaces, overlayH) {
  const list = Array.isArray(surfaces?.surfaces) ? surfaces.surfaces : [];
  const inSurfaces = list.some((s) => s?.window_id === overlayH);
  const filtered = Array.isArray(surfaces?.filtered) ? surfaces.filtered : [];
  const filteredEntry = filtered.find((x) => x?.window_id === overlayH) ?? null;
  const inFiltered = filtered.some((x) => x === overlayH || x?.window_id === overlayH);
  const summaries = Array.isArray(surfaces?.decorative_summaries) ? surfaces.decorative_summaries : [];
  const summaryLabels = summaries.map((s) => (typeof s === "string" ? s : s?.label ?? JSON.stringify(s))).sort();
  return {
    inSurfaces,
    inFiltered,
    reason: filteredEntry?.reason ?? null,
    filteredClass: filteredEntry?.class_name ?? null,
    hasGhostSummary: summaryLabels.some((s) => String(s).includes(GHOST_CLASS)),
    summaryLabels,
  };
}

export function summarizeOcclusion(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return { count: 0, occMin: null, occMax: null, dropped: null, idleMin: null };
  const occ = samples.map((s) => s.occ).filter((v) => typeof v === "number");
  const idle = samples.map((s) => s.idle).filter((v) => typeof v === "number");
  const occMin = occ.length ? round2(Math.min(...occ)) : null;
  return {
    count: samples.length,
    occMin,
    occMax: occ.length ? round2(Math.max(...occ)) : null,
    dropped: occMin === null ? null : occMin < 0.99,
    idleMin: idle.length ? round2(Math.min(...idle)) : null,
  };
}

/** idle 衰减时间线：fadeStartMs = 首个 idleAlpha < 1 的采样，hiddenAtMs = 首个 overlay shown=false 且 idle=0 的采样。 */
export function summarizeIdle(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return { count: 0, faded: false, fadeStartMs: null, hiddenAtMs: null, idleMin: null, monotone: true };
  const fadeIdx = samples.findIndex((s) => typeof s.idle === "number" && s.idle < 0.999);
  const hidden = samples.find((s) => s.top === false && s.idle === 0);
  let monotone = true;
  if (fadeIdx >= 0) {
    let prev = 1;
    for (const s of samples.slice(fadeIdx)) {
      if (typeof s.idle === "number") {
        if (s.idle > prev + 0.02) monotone = false;
        prev = s.idle;
      }
    }
  }
  const idle = samples.map((s) => s.idle).filter((v) => typeof v === "number");
  return {
    count: samples.length,
    faded: Boolean(fadeIdx >= 0 && hidden),
    fadeStartMs: fadeIdx >= 0 ? samples[fadeIdx].t : null,
    hiddenAtMs: hidden ? hidden.t : null,
    idleMin: idle.length ? round2(Math.min(...idle)) : null,
    monotone,
  };
}

/** 相对容差数值对照（像素计数 / 时间线等时序量的双端一致性）。 */
export function checkNear(id, official, rebuilt, relTol, note = null) {
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const a = num(official);
  const b = num(rebuilt);
  const pass = a !== null && b !== null && Math.abs(a - b) <= relTol * Math.max(Math.abs(a), 1);
  return { id, kind: "near", status: pass ? "PASS" : "FAIL", side: "both", official, rebuilt, relTol, ...(note ? { note } : {}) };
}

/**
 * W16 状态机脚本（16 导出全覆盖；settle = 等动画静止并满足 predicate；state = 落稳后的归一化快照）。
 * settle.predicate 支持 { topShown, group, placed, shown, multiCursorEnabled }；state.expect 为顶层键期望值，
 * 二者由对照侧（compareG2）转成硬断言：带 predicate 的落稳不得超时，带 expect 的快照逐键相等。
 */
export function machineSteps(cx, cy) {
  const call = (id, method, args, extra = {}) => ({ id, call: { method, args, ...(extra.asyncCapMs ? { asyncCapMs: extra.asyncCapMs } : {}) } });
  const settle = (id, extra = {}) => ({ id, settle: { minMs: 600, maxMs: 4000, ...extra } });
  const state = (id, extra = {}) => ({ id, state: true, ...extra });
  return [
    state("state.init"),
    call("ghostSetEnabled(false)", "ghostSetEnabled", [false]),
    settle("settle.disabled", { minMs: 200 }),
    state("state.disabled"),
    call("ghostSetEnabled(true)", "ghostSetEnabled", [true]),
    settle("settle.enabled", { minMs: 200 }),
    state("state.enabled"),
    // 就绪态下该命令经 UI 线程异步生效（空闲定时器）：落稳按 multiCursorEnabled 期望值等待，不再依赖「固定 200ms 恰好跨过定时器相位」
    //（复核意见 #2：官方与我方同受相位影响，属时序巧合项）；快照逐键断言期望值
    call("ghostSetMultiCursorEnabled(false)", "ghostSetMultiCursorEnabled", [false]),
    settle("settle.multiOff", { minMs: 200, predicate: { multiCursorEnabled: false } }),
    state("state.multiOff", { expect: { multiCursorEnabled: false } }),
    call("ghostSetMultiCursorEnabled(true)", "ghostSetMultiCursorEnabled", [true]),
    settle("settle.multiOn", { minMs: 200, predicate: { multiCursorEnabled: true } }),
    state("state.multiOn", { expect: { multiCursorEnabled: true } }),
    call("ghostSetCapture(true)", "ghostSetCapture", [true]),
    call("ghostSetCapture(false)", "ghostSetCapture", [false]),
    call("ghostSetRequestSession(s1)", "ghostSetRequestSession", ["s1"]),
    call("ghostBeginActionWithTitle(1,点击按钮,测试会话)", "ghostBeginActionWithTitle", [1, "点击按钮", "测试会话"]),
    settle("settle.afterBegin", { minMs: 800 }),
    state("state.afterBegin"),
    call("ghostMove(center)", "ghostMove", [cx, cy]),
    settle("settle.afterMove", { minMs: 900, maxMs: 5000, predicate: { group: "default", placed: true, shown: true } }),
    state("state.afterMove"),
    call("ghostClickRipple(center)", "ghostClickRipple", [cx, cy]),
    state("state.afterRipple.immediate", { info: true }),
    settle("settle.afterRipple", { minMs: 1800 }),
    state("state.afterRipple"),
    call("ghostSessionTurnEnd(点击按钮)", "ghostSessionTurnEnd", ["点击按钮"]),
    settle("settle.afterTurnEnd", { minMs: 900 }),
    state("state.afterTurnEnd"),
    call("ghostRemoveSession(点击按钮)", "ghostRemoveSession", ["点击按钮"]),
    settle("settle.afterRemove", { minMs: 900 }),
    state("state.afterRemove"),
    call("ghostSetRequestSession(null)", "ghostSetRequestSession", [null]),
    settle("settle.afterRequestNull", { minMs: 300 }),
    state("state.afterRequestNull"),
    call("ghostBeginAction(1)", "ghostBeginAction", [1]),
    call("ghostEndAction()", "ghostEndAction", []),
    settle("settle.afterBeginEndAction", { minMs: 400 }),
    state("state.afterBeginEndAction"),
    call("ghostShow(+60)", "ghostShow", [cx + 60, cy]),
    settle("settle.afterShow", { minMs: 900, maxMs: 5000 }),
    state("state.afterShow"),
    call("ghostHide()", "ghostHide", []),
    settle("settle.afterHide", { minMs: 150 }),
    state("state.afterHide"),
    call("ghostSetEnabled(false)", "ghostSetEnabled", [false]),
    settle("settle.final", { minMs: 200 }),
    state("state.final"),
  ];
}

// =============================================================================
// 合成靶窗助手（PowerShell + C#，stdin/stdout NDJSON）：纯绿靶窗 / 置顶遮挡窗 / 覆盖窗查询 / Z 序 / 光标归位
// =============================================================================

// 模板字符串必须保持纯 ASCII：PowerShell 5.1 以 ANSI 读取无 BOM 的 .ps1，非 ASCII 会被错误解码。
// 两条关键实现（C# 内仅留英文注释）：① 纯色窗画刷在 CreateWindowExW 之前就位，否则首帧按 NULL 类背景擦除呈白色、
// 像素统计失真（W16 探索 #5 实测）；② 后台进程创建的窗口位于前台窗之下且 SetForegroundWindow 受前台锁限制，
// 置顶靶窗须先与前台线程 AttachThreadInput 再 BringWindowToTop + SetForegroundWindow（探索 #6 实测生效）；
// FillRect 由 user32.dll 导出——误写 gdi32.dll 会在首次 WM_PAINT 抛 EntryPointNotFoundException 直接崩掉 powershell.exe，
// 且只有真实桌面会话才会触发（Session 0 的 standalone 自测发现不了，需查 Application 事件日志的 WER 记录）。
const GHOST_TARGETS_PS = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
$script:logPath = $env:W16_HELPER_LOG
function Log($m) { if ($script:logPath) { Add-Content -Path $script:logPath -Value ((Get-Date -Format 'HH:mm:ss.fff') + ' ' + $m) } }
Log ('boot pid=' + $PID)
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class W16GhostT {
  public delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct WNDCLASS { public uint style; public WndProc lpfnWndProc; public int cbClsExtra; public int cbWndExtra; public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground; public string lpszMenuName; public string lpszClassName; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct PAINTSTRUCT { public IntPtr hdc; public int fErase; public RECT rcPaint; public int fRestore; public int fIncUpdate; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] rgbReserved; }

  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern ushort RegisterClassW(ref WNDCLASS lpwcx);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateWindowExW(uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle, int x, int y, int w, int h, IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr DefWindowProcW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool DestroyWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT r);
  // FillRect is exported by user32.dll (a gdi32.dll declaration throws EntryPointNotFoundException on first WM_PAINT and
  // kills powershell.exe; only reproducible in a session with a real desktop, never in the Session 0 standalone self-test).
  [DllImport("user32.dll")] public static extern int FillRect(IntPtr hdc, ref RECT r, IntPtr brush);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateSolidBrush(int colorref);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr obj);
  [DllImport("user32.dll")] public static extern IntPtr BeginPaint(IntPtr hWnd, out PAINTSTRUCT ps);
  [DllImport("user32.dll")] public static extern bool EndPaint(IntPtr hWnd, ref PAINTSTRUCT ps);
  [DllImport("user32.dll")] public static extern bool InvalidateRect(IntPtr hWnd, IntPtr r, bool erase);
  [DllImport("user32.dll")] public static extern bool UpdateWindow(IntPtr hWnd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtrW(IntPtr hWnd, int idx);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr FindWindowW(string cls, string title);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string name);
  [DllImport("user32.dll")] public static extern IntPtr LoadCursorW(IntPtr hInst, IntPtr name);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr hWnd, out uint affinity);

  static Dictionary<IntPtr, IntPtr> s_brush = new Dictionary<IntPtr, IntPtr>();
  static IntPtr s_pendingBrush = IntPtr.Zero;
  static WndProc s_solidProc = SolidWndProc;
  static WndProc s_plainProc = DefWindowProcW;

  // Solid window: the brush must exist BEFORE CreateWindowExW (WM_ERASEBKGND / first WM_PAINT run during creation);
  // otherwise the first frame is erased with the NULL class background and shows white (measured in W16 exploration #5).
  static IntPtr SolidWndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam) {
    IntPtr br;
    if (!s_brush.TryGetValue(hWnd, out br)) br = s_pendingBrush;
    if (br == IntPtr.Zero) return DefWindowProcW(hWnd, msg, wParam, lParam);
    if (msg == 0x0014) { RECT r; if (GetClientRect(hWnd, out r)) FillRect(wParam, ref r, br); return (IntPtr)1; }
    if (msg == 0x000F) { PAINTSTRUCT ps; IntPtr hdc = BeginPaint(hWnd, out ps); RECT r; GetClientRect(hWnd, out r); FillRect(hdc, ref r, br); EndPaint(hWnd, ref ps); return IntPtr.Zero; }
    if (msg == 0x0002) { DeleteObject(br); s_brush.Remove(hWnd); return IntPtr.Zero; }
    return DefWindowProcW(hWnd, msg, wParam, lParam);
  }

  public static void Init() { SetProcessDPIAware(); }

  public static IntPtr CreateWin(bool solid, string cls, string title, uint ex, uint style, int x, int y, int w, int h, int colorref) {
    WNDCLASS wc = new WNDCLASS();
    wc.style = 0;
    wc.lpfnWndProc = solid ? s_solidProc : s_plainProc;
    wc.hInstance = GetModuleHandleW(null);
    wc.hCursor = LoadCursorW(IntPtr.Zero, (IntPtr)32512);
    wc.hbrBackground = solid ? IntPtr.Zero : (IntPtr)6;
    wc.lpszClassName = cls;
    ushort atom = RegisterClassW(ref wc);
    if (atom == 0) {
      int err = Marshal.GetLastWin32Error();
      if (err != 1410) throw new Exception("RegisterClassW(" + cls + ") failed: " + err);
    }
    IntPtr brush = solid ? CreateSolidBrush(colorref) : IntPtr.Zero;
    s_pendingBrush = brush;
    IntPtr hwnd = CreateWindowExW(ex, cls, title, style, x, y, w, h, IntPtr.Zero, IntPtr.Zero, GetModuleHandleW(null), IntPtr.Zero);
    s_pendingBrush = IntPtr.Zero;
    if (hwnd == IntPtr.Zero) throw new Exception("CreateWindowExW(" + cls + ") failed: " + Marshal.GetLastWin32Error());
    if (solid) {
      s_brush[hwnd] = brush;
      InvalidateRect(hwnd, IntPtr.Zero, true);
      UpdateWindow(hwnd);
    }
    return hwnd;
  }

  public static string Cls(IntPtr h) { StringBuilder sb = new StringBuilder(256); int n = GetClassNameW(h, sb, 256); return n > 0 ? sb.ToString(0, n) : ""; }
  public static string Title(IntPtr h) { StringBuilder sb = new StringBuilder(512); int n = GetWindowTextW(h, sb, 512); return n > 0 ? sb.ToString(0, n) : ""; }
  public static uint PidOf(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  public static uint TidOf(IntPtr h) { uint pid; return GetWindowThreadProcessId(h, out pid); }
  public static int[] RectOf(IntPtr h) { RECT r; GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
  public static long StyleOf(IntPtr h) { return ((long)GetWindowLongPtrW(h, -16)) & 0xFFFFFFFFL; }
  public static long ExStyleOf(IntPtr h) { return ((long)GetWindowLongPtrW(h, -20)) & 0xFFFFFFFFL; }
  public static uint Affinity(IntPtr h) { uint a; if (!GetWindowDisplayAffinity(h, out a)) return 0xFFFFFFFF; return a; }
  public static bool Redraw(IntPtr h) { InvalidateRect(h, IntPtr.Zero, true); return UpdateWindow(h); }
  public static long WindowAt(int x, int y) { POINT p = new POINT(); p.X = x; p.Y = y; IntPtr h = WindowFromPoint(p); if (h == IntPtr.Zero) return 0; return GetAncestor(h, 2).ToInt64(); }
  public static long Fg() { return GetForegroundWindow().ToInt64(); }
  public static long[] ZOrder() { List<long> list = new List<long>(); EnumWindows(delegate(IntPtr h, IntPtr l) { list.Add(h.ToInt64()); return true; }, IntPtr.Zero); return list.ToArray(); }
  // Windows created by a background process sit below the foreground window and SetForegroundWindow is blocked by the
  // foreground lock; attach to the foreground thread first (same technique as WinDesktopTool's focus action).
  public static bool Raise(IntPtr h) {
    uint pid; uint fgT = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    uint me = GetCurrentThreadId();
    AttachThreadInput(me, fgT, true);
    ShowWindow(h, 9);
    bool a = BringWindowToTop(h);
    bool b = SetForegroundWindow(h);
    AttachThreadInput(me, fgT, false);
    return a || b;
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[void][W16GhostT]::Init()
$script:selfPid = [System.Diagnostics.Process]::GetCurrentProcess().Id
$script:windows = @{}
$stdinReader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:req = $null
function Describe($h) {
  $hw = [IntPtr][Int64]$h
  $aff = [uint32]0
  $ok = [W16GhostT]::GetWindowDisplayAffinity($hw, [ref]$aff)
  return @{ h = [Int64]$h; isWindow = [W16GhostT]::IsWindow($hw); cls = [W16GhostT]::Cls($hw); title = [W16GhostT]::Title($hw); pid = [W16GhostT]::PidOf($hw); tid = [W16GhostT]::TidOf($hw); visible = [W16GhostT]::IsWindowVisible($hw); style = [W16GhostT]::StyleOf($hw); ex = [W16GhostT]::ExStyleOf($hw); rect = @([W16GhostT]::RectOf($hw)); affinity = $aff; affinityKnown = $ok }
}
function Write-Reply($obj) {
  if ($null -ne $script:req) { $obj | Add-Member -NotePropertyName id -NotePropertyValue $script:req.id -Force }
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 8))
  [Console]::Out.Flush()
}
[Console]::Out.WriteLine((@{ ok = $true; type = 'ready'; pid = $script:selfPid } | ConvertTo-Json -Compress))
[Console]::Out.Flush()
Log 'ready'
while ($true) {
  $readTask = $stdinReader.ReadLineAsync()
  while (-not $readTask.IsCompleted) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 5 }
  try { $line = $readTask.Result } catch { Log ('read failed: ' + $_.Exception.Message); break }
  if ($null -eq $line) { Log 'stdin EOF'; break }
  Log ('req ' + $line.Substring(0, [Math]::Min(60, $line.Length)))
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
        if ($script:windows.ContainsKey($name)) { $out += (Describe $script:windows[$name]); continue }
        $styleNum = [Convert]::ToUInt32([string]$w.style, 10)
        $exNum = [Convert]::ToUInt32([string]$w.ex, 10)
        $h = [W16GhostT]::CreateWin([bool]$w.solid, [string]$w.cls, [string]$w.title, $exNum, $styleNum, [int]$w.x, [int]$w.y, [int]$w.w, [int]$w.h, [int]$w.color)
        $script:windows[$name] = $h.ToInt64()
        $out += (Describe $h.ToInt64())
      }
      Write-Reply @{ ok = $true; pid = $script:selfPid; windows = @($out) }
    }
    elseif ($op -eq 'destroy') {
      $out = @()
      foreach ($name in @($req.names)) {
        $key = [string]$name
        if (-not $script:windows.ContainsKey($key)) { continue }
        $h = [IntPtr][Int64]$script:windows[$key]
        if ([W16GhostT]::IsWindow($h)) { [void][W16GhostT]::DestroyWindow($h) }
        $script:windows.Remove($key)
        $out += @{ name = $key; destroyed = (-not [W16GhostT]::IsWindow($h)) }
      }
      Write-Reply @{ ok = $true; windows = @($out) }
    }
    elseif ($op -eq 'describe') {
      $out = @()
      foreach ($hv in @($req.hwnds)) { if ([Int64]$hv -ne 0) { $out += (Describe ([Int64]$hv)) } }
      Write-Reply @{ ok = $true; windows = @($out) }
    }
    elseif ($op -eq 'overlay') {
      $h = [W16GhostT]::FindWindowW([string]$req.cls, [string]$req.title)
      if ($h -eq [IntPtr]::Zero) { Write-Reply @{ ok = $true; found = $false } } else { Write-Reply @{ ok = $true; found = $true; window = (Describe $h.ToInt64()) } }
    }
    elseif ($op -eq 'place') {
      $h = [IntPtr][Int64]$req.h
      $after = [IntPtr]::Zero
      $aft = [string]$req.after
      if ($aft -eq 'bottom') { $after = [IntPtr]1 }
      elseif ($aft -eq 'topmost') { $after = [IntPtr](-1) }
      elseif ($aft -eq 'notopmost') { $after = [IntPtr](-2) }
      $flags = [uint32]16
      if (-not [bool]$req.move) { $flags = $flags -bor 2 -bor 1 }
      $ok = [W16GhostT]::SetWindowPos($h, $after, [int]$req.x, [int]$req.y, [int]$req.w, [int]$req.h, $flags)
      Write-Reply @{ ok = $ok; window = (Describe ([Int64]$req.h)) }
    }
    elseif ($op -eq 'raise') {
      $h = [IntPtr][Int64]$req.h
      $r = [W16GhostT]::Raise($h)
      Write-Reply @{ ok = $true; raised = $r; fg = [W16GhostT]::Fg(); window = (Describe ([Int64]$req.h)) }
    }
    elseif ($op -eq 'redraw') {
      Write-Reply @{ ok = [W16GhostT]::Redraw([IntPtr][Int64]$req.h) }
    }
    elseif ($op -eq 'windowAt') {
      Write-Reply @{ ok = $true; h = [W16GhostT]::WindowAt([int]$req.x, [int]$req.y) }
    }
    elseif ($op -eq 'zorder') {
      Write-Reply @{ ok = $true; order = @([W16GhostT]::ZOrder()) }
    }
    elseif ($op -eq 'cursor') {
      $p = New-Object W16GhostT+POINT
      [void][W16GhostT]::GetCursorPos([ref]$p)
      Write-Reply @{ ok = $true; x = $p.X; y = $p.Y }
    }
    elseif ($op -eq 'setCursor') {
      Write-Reply @{ ok = [W16GhostT]::SetCursorPos([int]$req.x, [int]$req.y) }
    }
    else { Write-Reply @{ ok = $false; error = ('unknown op: ' + $op) } }
  } catch { Log ('op error: ' + $_.Exception.Message); Write-Reply @{ ok = $false; error = ($_.Exception.Message) } }
}
Log 'loop end'
try { [Console]::Error.Flush() } catch {}
`;
// 诊断：W16_HELPER_LOG 指向文件时助手把每个请求 / 退出原因追加写入（定位「助手提前退出」类环境问题）

/** 驱动侧：合成靶窗助手进程（stdin/stdout NDJSON；常驻消息泵，窗口创建在助手主线程）。 */
export class GhostTargetsHelper {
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
    this.exitInfo = null;
  }

  async start(timeoutMs = this.bootTimeoutMs) {
    if (this.proc && this.info) return this.info;
    // 避开 CreateProcess 32KB 命令行上限：落盘临时 .ps1（PowerShell 5.1 按 ANSI 读无 BOM 脚本，脚本保持纯 ASCII），
    // 关闭时清理。
    this.scriptPath = path.join(os.tmpdir(), `w16-ghost-targets-${process.pid}-${Date.now()}.ps1`);
    fs.writeFileSync(this.scriptPath, GHOST_TARGETS_PS.replace(/^\n/, ""), "utf8");
    this.proc = spawn(this.powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", this.scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: process.env.W16_HELPER_LOG ? { ...process.env, W16_HELPER_LOG: process.env.W16_HELPER_LOG } : process.env,
    });
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (d) => {
      this.stderr = (this.stderr + String(d)).slice(-4000);
    });
    const proc = this.proc;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`GhostTargetsHelper boot timeout: ${this.stderr.slice(0, 600)}`)), timeoutMs);
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (chunk) => {
        this.buf += chunk;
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
            }
            continue;
          }
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            p.resolve(msg);
          }
        }
      });
      proc.once("exit", (code, signal) => {
        this.exitInfo = { code, signal: signal ?? null, at: new Date().toISOString(), pid: this.info?.pid ?? null };
        clearTimeout(timer);
        const err = new Error(`GhostTargetsHelper exited code=${code}: ${this.stderr.slice(0, 600)}`);
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(err);
        }
        this.pending.clear();
        if (!this.info) reject(err);
      });
    });
  }

  request(payload, timeoutMs = 15000) {
    if (!this.proc || !this.info) return Promise.resolve({ ok: false, error: "helper not running" });
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // 诊断信息随超时一起抛出：助手 stderr 尾部 / 未处理的 stdout 残片 / 进程存活态，便于定位「助手无响应」
        reject(
          new Error(
            `GhostTargetsHelper timeout op=${payload.op} alive=${Boolean(this.proc && this.proc.exitCode === null)} exit=${JSON.stringify(this.exitInfo)} pending=${this.pending.size} buf=${JSON.stringify(this.buf.slice(-160))} stderr=${JSON.stringify(this.stderr.slice(-240))}`,
          ),
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async overlay() {
    return this.request({ op: "overlay", cls: GHOST_CLASS, title: GHOST_TITLE });
  }

  async zIndexes(...hwnds) {
    const z = await this.request({ op: "zorder" });
    const order = Array.isArray(z.order) ? z.order : [];
    return { total: order.length, indexes: hwnds.map((h) => order.indexOf(h)) };
  }

  async close() {
    const proc = this.proc;
    this.proc = null;
    this.info = null;
    if (!proc) return null;
    let exitCode = null;
    try {
      proc.stdin.write(`${JSON.stringify({ id: ++this.nextId, op: "exit" })}\n`);
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
      proc.once("exit", (code) => {
        exitCode = code;
        clearTimeout(t);
        resolve();
      });
    });
    try {
      if (this.scriptPath && fs.existsSync(this.scriptPath)) fs.unlinkSync(this.scriptPath);
    } catch {
      // ignore
    }
    this.scriptPath = null;
    return exitCode;
  }
}

// =============================================================================
// Worker 侧：宿主内场景（ELECTRON_RUN_AS_NODE=1 + ZCODE_CUA_CURSOR_OVERLAY=always）
// =============================================================================

const WORKER_STATE_GROUP_DEFAULT = "default";

function bytesOf(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Uint8Array) return v;
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (typeof v === "string") return new Uint8Array(Buffer.from(v, "base64"));
  return null;
}

export function stateMatchesPredicate(state, predicate) {
  if (!predicate) return true;
  if (predicate.topShown === true && state?.shown !== true) return false;
  // 顶层布尔键 multiCursorEnabled：就绪态下 ghostSetMultiCursorEnabled 经 UI 线程命令翻转，须按期望值等待（复核意见 #2）
  if (typeof predicate.multiCursorEnabled === "boolean" && state?.multiCursorEnabled !== predicate.multiCursorEnabled) return false;
  const g = predicate.group ? state?.groups?.[predicate.group] : null;
  if (predicate.group) {
    if (!g) return false;
    if (predicate.placed === true && g.placed !== true) return false;
    if (predicate.shown === true && g.shown !== true) return false;
  }
  return true;
}

async function settleState(addon, opts) {
  const minMs = opts?.minMs ?? 600;
  const maxMs = opts?.maxMs ?? 4000;
  const t0 = performance.now();
  let state = null;
  let timedOut = true;
  for (;;) {
    state = jsonable(addon.ghostState());
    const now = performance.now() - t0;
    const quiet = Object.values(state?.groups ?? {}).every((g) => g?.animating === false) && stateMatchesPredicate(state, opts?.predicate);
    if (now >= minMs && quiet) {
      timedOut = false;
      break;
    }
    if (now >= maxMs) break;
    await sleep(25);
  }
  return { ms: round1(performance.now() - t0), timedOut, state };
}

const WORKER_SCENARIOS = {
  // 全屏截图 + 纯 Node zlib PNG 解码 + 裁剪区像素统计（bounds 必须是完整主屏边界，子矩形官方返回 invalid_target）
  async captureCrop(p, { addon }) {
    const t0 = performance.now();
    let v;
    try {
      v = await addon.captureMonitorPngAsync(p.bounds);
    } catch (err) {
      return { ok: false, error: `thrown: ${String(err?.message ?? err)}`, tCapMs: round1(performance.now() - t0) };
    }
    const tCapMs = performance.now() - t0;
    if (!v || v.ok !== true) return { ok: false, error: v?.error ?? "no_result", tCapMs: round1(tCapMs) };
    const bytes = bytesOf(v.data);
    const t1 = performance.now();
    let img;
    try {
      img = decodePngRgba(bytes);
    } catch (err) {
      return { ok: false, error: `decode: ${String(err?.message ?? err)}`, tCapMs: round1(tCapMs) };
    }
    const tDecodeMs = performance.now() - t1;
    return {
      ok: true,
      width: img.width,
      height: img.height,
      pngBytes: bytes.length,
      tCapMs: round1(tCapMs),
      tDecodeMs: round1(tDecodeMs),
      stats: cropStats(img, p.region),
    };
  },
  async settle(p, { addon }) {
    const r = await settleState(addon, p);
    return { ms: r.ms, timedOut: r.timedOut, state: normalizeGhostState(r.state), volatile: ghostVolatileSummary(r.state) };
  },
  // 时间线采样：until = "faded" 时在 overlay shown=false 且 idle=0 后停止（至少采到 minStopMs）
  async sample(p, { addon }) {
    const samples = [];
    const t0 = performance.now();
    let last = -1;
    while (performance.now() - t0 <= (p.durationMs ?? 3000)) {
      const t = performance.now() - t0;
      if (t - last >= (p.stepMs ?? 250)) {
        last = t;
        const s = jsonable(addon.ghostState());
        const g = s.groups?.[p.group ?? WORKER_STATE_GROUP_DEFAULT] ?? {};
        samples.push({
          t: Math.round(t),
          top: s.shown,
          shown: g.shown ?? null,
          idle: round2(g.idleAlpha),
          occ: round2(g.occlusionAlpha),
          fb: round2(g.feedbackAlpha),
          an: g.animating ?? null,
          x: typeof g.x === "number" ? Math.round(g.x) : (g.x ?? null),
          y: typeof g.y === "number" ? Math.round(g.y) : (g.y ?? null),
        });
        if (p.until === "faded" && t >= (p.minStopMs ?? 12000) && s.shown === false && g.idleAlpha === 0) break;
      }
      await sleep(20);
    }
    return { samples, ms: round1(performance.now() - t0) };
  },
  // 16 导出状态机脚本：call / settle / state 三类步骤
  async machine(p, { addon }) {
    const items = [];
    for (const step of p.steps ?? []) {
      if (step.call) {
        const entry = await callEntry(addon, step.call.method, step.call.args ?? [], step.call.asyncCapMs ?? 5000);
        items.push({
          id: step.id,
          type: "call",
          method: step.call.method,
          kind: entry.kind,
          value: entry.value === undefined ? null : entry.value,
          thrown: entry.thrown ?? null,
          error: entry.error ?? null,
        });
      } else if (step.settle) {
        const r = await settleState(addon, step.settle);
        items.push({ id: step.id, type: "settle", ms: r.ms, timedOut: r.timedOut });
      } else if (step.state) {
        const st = jsonable(addon.ghostState());
        items.push({ id: step.id, type: "state", state: normalizeGhostState(st), volatile: ghostVolatileSummary(st), info: step.info === true });
      }
    }
    return { items };
  },
};

// =============================================================================
// 驱动侧：单侧观测（G1–G4）
// =============================================================================

async function runScenario(host, name, params, timeoutMs) {
  const res = await host.request({ op: "scenario", name, params }, timeoutMs);
  if (!res || res.ok !== true) return { error: res?.error ?? (res?.timeout ? "timeout" : "no_result") };
  return res.value;
}

/** 切换截图极性后等 affinity 落定 + 两帧延迟；截图结果不满足期望时限次重试（合成器帧延迟 + 偶发抢前台提示框）。 */
async function captureUntil(host, helper, ctx, expect, maxAttempts = 3, tool = null) {
  const attempts = [];
  let last = null;
  for (let i = 0; i < maxAttempts; i += 1) {
    last = await runScenario(host, "captureCrop", { bounds: ctx.bounds, region: ctx.region }, 30000);
    const verdict = last?.ok ? classifyCrop(last.stats, expect) : { ok: false, reason: last?.error ?? "capture_failed" };
    attempts.push(verdict.ok ? "ok" : verdict.reason);
    if (verdict.ok) break;
    if (tool) await dismissNags(tool).catch(() => {});
    await sleep(400);
  }
  return { ...last, attempts, expect };
}

async function waitAffinity(helper, want, timeoutMs = 2500) {
  const t0 = Date.now();
  const samples = [];
  let last = null;
  while (Date.now() - t0 <= timeoutMs) {
    const r = await helper.overlay();
    last = r.found ? r.window.affinity : null;
    samples.push([Date.now() - t0, last]);
    if (last === want) break;
    await sleep(20);
  }
  return { reached: last === want, ms: Date.now() - t0, samples: samples.length };
}

/** 靶窗：创建 → 置顶（AttachThreadInput 技法）→ 重绘；返回 { bgH, onTop, error }。 */
async function ensureBackground(helper, ctx) {
  const created = await helper.request({
    op: "create",
    windows: [{ name: "bg", solid: true, cls: BG_CLASS, title: BG_TITLE, style: POPUP_VISIBLE, ex: "0", x: ctx.bg.x, y: ctx.bg.y, w: ctx.bg.w, h: ctx.bg.h, color: COLORREF_GREEN }],
  });
  const bgH = created.windows?.[0]?.h ?? null;
  if (!bgH) return { bgH: null, onTop: false, error: `pure-green target window not created: ${JSON.stringify(created).slice(0, 200)}` };
  await helper.request({ op: "raise", h: bgH });
  await helper.request({ op: "redraw", h: bgH });
  await sleep(300);
  const at = await helper.request({ op: "windowAt", x: ctx.cx, y: ctx.cy });
  return { bgH, onTop: at.h === bgH, error: at.h === bgH ? null : `pure-green target window is not on top at the capture point (windowAt=${at.h}, bg=${bgH})` };
}

/** 把真实系统光标移到靶窗左上角（裁剪区之外）：WGC 截图会带入系统光标，落在裁剪区会污染像素统计。 */
async function parkRealCursor(helper, ctx) {
  await helper.request({ op: "setCursor", x: ctx.bg.x + 8, y: ctx.bg.y + 8 });
  await sleep(150);
}

/**
 * 宿主 A（全新覆盖窗生命周期）：G1 身份 → G3 像素 / 极性 → G4 遮挡 / idle / 重新显示 → 粘滞隐藏 → 清理。
 * 官方 4.0.0 的 ghostHide() 之后覆盖窗保持隐藏（后续 ghostMove 只落位不再显示；W16 探索 #2 与 off-vs-off 实测），
 * 故像素与 idle 场景必须在任何 ghostHide 之前跑完，16 导出状态机脚本另起宿主 B。
 */
async function observeSideMain(side, host, helper, ctx) {
  const out = { side, workerPid: host.workerInfo?.pid ?? null, errors: [] };
  const { cx, cy, idleMs, opTimeoutMs } = ctx;
  const call = (method, args = [], asyncCapMs = 5000) => callAddon(host, method, args, { asyncCapMs, timeoutMs: opTimeoutMs });
  const must = async (label, method, args) => {
    const r = await call(method, args);
    if (r.kind !== "sync_return" || r.value !== true) out.errors.push(`${label}: ${method}(${JSON.stringify(args)}) → ${r.kind} ${JSON.stringify(r.value ?? r.thrown ?? r.error)}`);
    return r;
  };
  const bg = await ensureBackground(helper, ctx);
  if (bg.error) {
    out.errors.push(bg.error);
    return out;
  }
  const settleDefault = () => runScenario(host, "settle", { minMs: 700, maxMs: 5000, predicate: { group: "default", placed: true, shown: true } }, 15000);

  // ---- G1：init → 覆盖窗身份 → （基线纯背景）→ 显示 → enumerateSurfacesForFrame 归类 ----
  const init = await call("ghostInit");
  await sleep(300);
  const ov = await helper.overlay();
  const stateAfterInit = await call("ghostState");
  out.g1 = { init, found: ov.found === true, overlay: ov.found ? ov.window : null, state: stateAfterInit.value ?? null };
  out.g3 = { bgH: bg.bgH, bgOnTop: bg.onTop, steps: [] };
  if (!ov.found) {
    out.errors.push("overlay window not found after ghostInit");
    return out;
  }
  await must("G3", "ghostSetMultiCursorEnabled", [true]);
  await must("G3", "ghostSetCapture", [false]);
  await must("G3", "ghostSetRequestSession", [null]);
  await parkRealCursor(helper, ctx);
  // 覆盖窗尚未显示任何光标：基线必须 100% 纯绿
  out.g3.baseline = await captureUntil(host, helper, ctx, "pure", 3, ctx.tool);
  await must("G1", "ghostMove", [cx, cy]);
  out.g1.settle = await settleDefault();
  await sleep(200);
  const surf = await call("enumerateSurfacesForFrame", [ctx.helperPid, bg.bgH], 8000);
  out.g1.surfaces = overlaySurfaceSummary(surf.value, ov.window.h);
  out.g1.surfacesError = surf.error ?? null;

  // ---- G3：任务书序列 → 落稳 → 像素；会话光标 + 徽章；截图采集极性 ----
  for (const [method, args] of [
    ["ghostSetRequestSession", ["s1"]],
    ["ghostBeginActionWithTitle", [1, "点击按钮", "测试会话"]],
    ["ghostMove", [cx, cy]],
    ["ghostClickRipple", [cx, cy]],
  ]) {
    out.g3.steps.push(await call(method, args));
  }
  out.g3.askImmediate = await captureUntil(host, helper, ctx, "none", 1, ctx.tool);
  out.g3.askSettle = await settleDefault();
  out.g3.askSettled = await captureUntil(host, helper, ctx, "cursor", 3, ctx.tool);
  // 会话光标 + 徽章胶囊：原生 moveTo 在请求会话活跃时落位该会话的光标与徽章；随后把真实光标移出裁剪区
  for (const [method, args] of [
    ["ghostSetRequestSession", ["s2"]],
    ["ghostBeginActionWithTitle", [1, "s2", "测试会话"]],
    ["moveTo", [cx + 120, cy]],
  ]) {
    out.g3.steps.push(await call(method, args));
  }
  out.g3.sessionSettle = await runScenario(host, "settle", { minMs: 700, maxMs: 5000, predicate: { group: "s2", placed: true, shown: true } }, 15000);
  await parkRealCursor(helper, ctx);
  out.g3.session = await captureUntil(host, helper, ctx, "badge", 3, ctx.tool);
  // 截图采集极性：true → WDA_EXCLUDEFROMCAPTURE（纯背景）；false → WDA_NONE（覆盖窗入镜）
  const switchTo = async (flag, wantAffinity, expect) => {
    const t0 = Date.now();
    const set = await call("ghostSetCapture", [flag]);
    const aff = await waitAffinity(helper, wantAffinity);
    await sleep(600);
    const cap = await captureUntil(host, helper, ctx, expect, 3, ctx.tool);
    return { flag, set: { kind: set.kind, value: set.value ?? null }, affinity: aff, capture: cap, totalMs: Date.now() - t0 };
  };
  const immediate = async (flag) => {
    const set = await call("ghostSetCapture", [flag]);
    const cap = await runScenario(host, "captureCrop", { bounds: ctx.bounds, region: ctx.region }, 30000);
    return { flag, set: { kind: set.kind, value: set.value ?? null }, capture: cap };
  };
  out.g3.captureTrue = await switchTo(true, WDA_EXCLUDEFROMCAPTURE, "pure");
  out.g3.captureFalse = await switchTo(false, WDA_NONE, "badge");
  // 立即截图（不等待落稳）：官方实测切换后首帧仍可能是切换前的合成结果，属时序敏感量，只记 INFO
  out.g3.immediateTrue = await immediate(true);
  await sleep(900);
  out.g3.immediateFalse = await immediate(false);
  await sleep(900);
  // 收尾只还原采集极性与请求会话，不隐藏：G4 需要可见覆盖窗
  await must("G3", "ghostSetCapture", [false]);
  await must("G3", "ghostSetRequestSession", [null]);

  // ---- G4：遮挡采样 → 撤除 → idle 衰减 → 重新显示 → 清理 ----
  out.g4 = {};
  await must("G4", "ghostMove", [cx, cy]);
  out.g4.settleBefore = await settleDefault();
  const occCreated = await helper.request({
    op: "create",
    windows: [{ name: "occ", solid: true, cls: OCC_CLASS, title: OCC_TITLE, style: POPUP_VISIBLE, ex: String(WS_EX.TOPMOST), x: cx - 200, y: cy - 150, w: 400, h: 300, color: COLORREF_DARK }],
  });
  const occH = occCreated.windows?.[0]?.h ?? null;
  out.g4.occluderH = occH;
  if (!occH) {
    out.errors.push(`occluder window not created: ${JSON.stringify(occCreated).slice(0, 200)}`);
    return out;
  }
  await helper.request({ op: "redraw", h: occH });
  await sleep(200);
  const occAt = await helper.request({ op: "windowAt", x: cx, y: cy });
  const ovNow = await helper.overlay();
  out.g4.occluderCoversCursor = occAt.h === occH;
  out.g4.zOrder = await helper.zIndexes(occH, ovNow.found ? ovNow.window.h : 0);
  out.g4.zOrder.labels = ["occluder", "overlay"];
  out.g4.occlusion = await runScenario(host, "sample", { group: WORKER_STATE_GROUP_DEFAULT, durationMs: ctx.occlusionMs, stepMs: 250 }, ctx.occlusionMs + 15000);
  await helper.request({ op: "destroy", names: ["occ"] });
  out.g4.occluderDestroyed = true;
  out.g4.idle = await runScenario(
    host,
    "sample",
    { group: WORKER_STATE_GROUP_DEFAULT, durationMs: idleMs, stepMs: 500, until: "faded", minStopMs: 12000 },
    idleMs + 20000,
  );
  await must("G4", "ghostMove", [cx, cy]);
  out.g4.revive = await settleDefault();
  await must("G4", "ghostSetRequestSession", [null]);
  await must("G4", "ghostHide", []);
  await sleep(400);
  out.g4.stateHidden = (await call("ghostState")).value ?? null;
  // 粘滞隐藏：hide 之后、ghostSetEnabled(false) 之前再 ghostMove 到新位置——必须在 enabled 仍为 true 时验证，
  // 否则「禁用态不重显」会掩盖移动把隐藏态重新显示的问题（复核意见 #1：W16 的 BeginMoveLocked 会重置 idleAlpha / occlusionAlpha）。
  {
    const target = { x: cx + HIDE_MOVE.dx, y: cy + HIDE_MOVE.dy };
    const hideMove = { target };
    hideMove.move = await call("ghostMove", [target.x, target.y]);
    hideMove.stateImmediate = (await call("ghostState")).value ?? null;
    hideMove.settle = await runScenario(host, "settle", { minMs: 900, maxMs: 4000, predicate: { group: "default", placed: true } }, 15000);
    await parkRealCursor(helper, ctx);
    hideMove.capture = await captureUntil(host, helper, ctx, "pure", 3, ctx.tool);
    hideMove.stateSettled = (await call("ghostState")).value ?? null;
    const ovHidden = await helper.overlay();
    hideMove.overlay = ovHidden.found ? { visible: ovHidden.window.visible === true, affinity: ovHidden.window.affinity, rect: ovHidden.window.rect } : null;
    out.g4.hideMove = hideMove;
  }
  await must("G4", "ghostSetEnabled", [false]);
  await must("G4", "ghostSetCapture", [false]);
  await sleep(400);
  out.g4.stateFinal = (await call("ghostState")).value ?? null;
  await parkRealCursor(helper, ctx);
  out.g4.finalPure = await captureUntil(host, helper, ctx, "pure", 3, ctx.tool);
  await helper.request({ op: "destroy", names: ["bg"] });
  return out;
}

/** 宿主 B（全新进程）：G2 配色自检 + 16 导出状态机脚本（以 ghostHide / 禁用收尾）。 */
async function observeSideMachine(side, host, helper, ctx) {
  const out = { side, workerPid: host.workerInfo?.pid ?? null, errors: [] };
  const init = await callAddon(host, "ghostInit", [], { asyncCapMs: 5000, timeoutMs: ctx.opTimeoutMs });
  const palette = await callAddon(host, "ghostPaletteSelftest", [], { asyncCapMs: 5000, timeoutMs: ctx.opTimeoutMs });
  out.g2 = { init, palette: palette.value ?? null };
  out.g2.machine = await runScenario(host, "machine", { steps: machineSteps(ctx.cx, ctx.cy) }, 150000);
  if (!out.g2.machine?.items) out.errors.push(`state machine failed: ${JSON.stringify(out.g2.machine).slice(0, 200)}`);
  return out;
}

// =============================================================================
// 对照（official vs rebuilt）与单边契约
// =============================================================================

function compareG1(off, reb, single, ctx) {
  const checks = [];
  const ready = (d) => d?.init?.kind === "sync_return" && d?.found === true;
  checks.push(...expectBoth("G1 子进程注入 ZCODE_CUA_CURSOR_OVERLAY=always 后 ghostInit() === true", (d) => d?.init?.value, (v) => v === true, true, (d) => d?.init?.kind === "sync_return")(off, reb, single));
  checks.push(
    ...expectBoth(
      "G1 ghostMove 后 default 光标组落位并显示（覆盖窗由隐藏转为显示）",
      (d) => [d?.settle?.timedOut, d?.settle?.state?.shown, d?.settle?.state?.groups?.default?.placed],
      (v) => Array.isArray(v) && v[0] === false && v[1] === true && v[2] === true,
      "[false, true, true]",
      (d) => Boolean(d?.settle),
    )(off, reb, single),
  );
  checks.push(...expectBoth("G1 FindWindowW(ZcodeGhostCursorOverlay, Zcode Ghost Cursor) 命中", (d) => d?.found, (v) => v === true, true)(off, reb, single));
  checks.push(
    ...expectBoth(
      "G1 覆盖窗类名/标题/扩展样式(LAYERED|TRANSPARENT|NOACTIVATE|TOOLWINDOW, 无 TOPMOST)/样式(POPUP|VISIBLE)",
      (d) => d?.overlay,
      (v) => overlayStyleReport(v).ok,
      `cls=${GHOST_CLASS} title=${GHOST_TITLE} ex=0x080800A0 style=0x94000000`,
      ready,
    )(off, reb, single),
  );
  checks.push(...expectBoth("G1 覆盖窗矩形 = 虚拟屏", (d) => d?.overlay?.rect, (v) => same(v, [0, 0, ctx.screen[0], ctx.screen[1]]), [0, 0, ...ctx.screen], ready)(off, reb, single));
  checks.push(
    ...expectBoth("G1 覆盖窗归属宿主进程", (d) => [d?.overlay?.pid, d?.workerPid], (v) => Array.isArray(v) && v[0] !== null && v[0] === v[1], "overlay.pid === host pid", ready)(off, reb, single),
  );
  checks.push(...expectBoth("G1 初始 GetWindowDisplayAffinity = WDA_NONE(0)", (d) => d?.overlay?.affinity, (v) => v === WDA_NONE, WDA_NONE, ready)(off, reb, single));
  checks.push(
    ...expectBoth(
      "G1 enumerateSurfacesForFrame 将覆盖窗归入 decorative:layered_clickthrough",
      (d) => d?.surfaces,
      (v) => Boolean(v) && v.inSurfaces === false && v.inFiltered === true && v.reason === "decorative:layered_clickthrough",
      "inSurfaces=false + inFiltered=true + reason=decorative:layered_clickthrough（以另一进程的靶窗为 frame 枚举）",
      (d) => Boolean(d?.surfaces) && !d?.surfacesError,
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth("G1 覆盖窗出现在 decorative_summaries（标签含类名）", (d) => d?.surfaces?.hasGhostSummary, (v) => v === true, `labels ∋ ${GHOST_CLASS}`)(off, reb, single),
  );
  checks.push(
    ...expectBoth("G1 ghostInit 后 ghostState：ready=true / enabled=true / shown=false / 无光标组", (d) => d?.state, (v) => v?.ready === true && v?.enabled === true && v?.shown === false && v.sessionCount === 0, "ready+enabled+shown=false+sessionCount=0")(off, reb, single),
  );
  if (!single) {
    checks.push(checkEqual("G1 覆盖窗样式值双端一致", { ex: off?.overlay?.ex, style: off?.overlay?.style }, { ex: reb?.overlay?.ex, style: reb?.overlay?.style }));
    const pickSurf = (s) => (s ? { inSurfaces: s.inSurfaces, inFiltered: s.inFiltered, reason: s.reason, filteredClass: s.filteredClass, hasGhostSummary: s.hasGhostSummary } : null);
    checks.push(checkEqual("G1 覆盖窗归类结构双端一致", pickSurf(off?.surfaces), pickSurf(reb?.surfaces)));
  }
  return checks;
}

function compareG2(off, reb, single) {
  const checks = [];
  checks.push(...expectBoth("G2 ghostPaletteSelftest 全字段 = 官方 palette 11 色 + samples 2 色", (d) => d?.palette, (v) => isOfficialGhostPalette(v), "official palette", (d) => Boolean(d?.palette))(off, reb, single));
  const oi = off?.machine?.items ?? [];
  const ri = reb?.machine?.items ?? [];
  if (off && !single && !off.machine?.items) checks.push({ id: "G2 状态机脚本执行失败（official）", kind: "equal", status: "OFFICIAL_BASELINE_VIOLATION", side: "official", official: off.machine, rebuilt: null });
  if (!reb.machine?.items) checks.push({ id: "G2 状态机脚本执行失败（rebuilt）", kind: "equal", status: "FAIL", side: "rebuilt", official: off?.machine ?? null, rebuilt: reb.machine });
  const n = Math.max(oi.length, ri.length);
  for (let i = 0; i < n; i += 1) {
    const a = oi[i];
    const b = ri[i];
    const id = `G2 ${a?.id ?? b?.id ?? `#${i}`}`;
    if (single) {
      const it = b;
      if (!it) continue;
      if (it.type === "call") {
        checks.push({
          id: `${id} ${it.method} 同步返回布尔`,
          kind: "expect",
          status: it.kind === "sync_return" && typeof it.value === "boolean" ? "PASS" : "FAIL",
          side: "rebuilt",
          official: null,
          rebuilt: { kind: it.kind, value: it.value, thrown: it.thrown },
          expected: "sync_return boolean",
        });
      } else if (it.type === "state" && !it.info) {
        const ok = it.state?.ready === true;
        checks.push({ id: `${id} 快照 ready=true`, kind: "expect", status: ok ? "PASS" : "FAIL", side: "rebuilt", official: null, rebuilt: it.state, expected: "ready=true" });
      }
      continue;
    }
    if (!a || !b) {
      checks.push({ id: `${id} 步骤缺失`, kind: "equal", status: a ? "FAIL" : "OFFICIAL_BASELINE_VIOLATION", side: a ? "rebuilt" : "official", official: a ?? null, rebuilt: b ?? null });
      continue;
    }
    if (a.type === "call" && b.type === "call") {
      checks.push(checkEqual(`${id} ${a.method} 返回值`, { kind: a.kind, value: a.value, thrown: a.thrown }, { kind: b.kind, value: b.value, thrown: b.thrown }));
    } else if (a.type === "settle" && b.type === "settle") {
      checks.push(checkInfo(`${id} 落稳耗时`, a.ms, b.ms, a.timedOut || b.timedOut ? "有一侧在 maxMs 内未静止（动画未停或 predicate 未满足）" : null));
      if (a.timedOut !== b.timedOut) {
        checks.push({ id: `${id} 落稳超时口径不一致`, kind: "equal", status: "FAIL", side: "both", official: a.timedOut, rebuilt: b.timedOut });
      }
    } else if (a.type === "state" && b.type === "state") {
      if (a.info) checks.push(checkInfo(`${id} 即时快照（时序敏感，仅记录）`, { shown: a.state?.shown, volatile: a.volatile }, { shown: b.state?.shown, volatile: b.volatile }));
      else checks.push(checkEqual(`${id} 落稳后 ghostState().groups 结构`, a.state, b.state));
    } else {
      checks.push({ id: `${id} 步骤类型不一致`, kind: "equal", status: "FAIL", side: "both", official: a, rebuilt: b });
    }
  }
  // 脚本声明的硬断言（复核意见 #2）：带 predicate 的 settle 必须在 maxMs 内达成（不得超时）；带 expect 的 state 快照逐键等于期望值。
  // 官方与我方同口径——官方不满足记 OFFICIAL_BASELINE_VIOLATION，我方不满足记 FAIL。坐标参数只用于 ghostMove，这里取元数据即可。
  for (const step of machineSteps(0, 0)) {
    const at = (d) => (d?.machine?.items ?? []).find((it) => it.id === step.id) ?? null;
    if (step.settle?.predicate) {
      checks.push(
        ...expectBoth(`G2 ${step.id} predicate 达成（未超时）：${JSON.stringify(step.settle.predicate)}`, (d) => at(d)?.timedOut ?? null, (v) => v === false, false, (d) => Boolean(at(d)))(
          off,
          reb,
          single,
        ),
      );
    }
    for (const [key, want] of Object.entries(step.expect ?? {})) {
      checks.push(...expectBoth(`G2 ${step.id} 快照 ${key} === ${JSON.stringify(want)}`, (d) => at(d)?.state?.[key] ?? null, (v) => v === want, want, (d) => Boolean(at(d)))(off, reb, single));
    }
  }
  return checks;
}

function compareG3(off, reb, single, ctx) {
  const checks = [];
  const ready = (d) => d?.bgOnTop === true;
  checks.push(...expectBoth("G3 纯绿靶窗置顶于截图点（WindowFromPoint 命中）", (d) => d?.bgOnTop, (v) => v === true, true)(off, reb, single));
  const seqOk = (d) => Array.isArray(d?.steps) && d.steps.length === 7 && d.steps.every((s) => s.kind === "sync_return" && s.value === true && s.thrown === null);
  checks.push(...expectBoth("G3 任务序列 7 次调用均同步返回 true", (d) => d?.steps?.map((s) => ({ kind: s.kind, value: s.value ?? null, thrown: s.thrown ?? null })), (v) => seqOk({ steps: v }), "7 × sync_return true", ready)(off, reb, single));
  checks.push(...expectBoth("G3 落稳轮询：default / s2 光标组 placed 且 shown", (d) => [d?.askSettle?.timedOut, d?.sessionSettle?.timedOut], (v) => Array.isArray(v) && v[0] === false && v[1] === false, "[false,false]", ready)(off, reb, single));
  const verdict = (cap, expect) => (cap?.ok ? classifyCrop(cap.stats, expect) : { ok: false, reason: cap?.error ?? "no_capture" });
  checks.push(...expectBoth("G3 基线：靶窗可被采集且 100% 纯绿", (d) => verdict(d?.baseline, "pure"), (v) => v.ok === true, "pure", (d) => Boolean(d?.baseline))(off, reb, single));
  checks.push(
    ...expectBoth(
      "G3 ghostSetCapture(false)/WDA_NONE：落稳后截图含光标填充像素 #1F8CFF",
      (d) => verdict(d?.askSettled, "cursor"),
      (v) => v.ok === true,
      "cursorFill 500..1200, nonBg 1200..3500",
      (d) => Boolean(d?.askSettled),
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "G3 会话光标 + 徽章：截图含徽章胶囊像素",
      (d) => verdict(d?.session, "badge"),
      (v) => v.ok === true,
      "nonBg 6000..18000",
      (d) => Boolean(d?.session),
    )(off, reb, single),
  );
  const nearCursor = (d) => d?.askSettled?.stats?.bbox;
  checks.push(
    ...expectBoth("G3 光标包围盒覆盖 ghostMove 落点", (d) => [nearCursor(d), ctx.cx, ctx.cy], (v) => bboxCovers(v?.[0], v?.[1], v?.[2], 30), `bbox covers (${ctx.cx},${ctx.cy}) ±30px`, (d) => Boolean(d?.askSettled?.stats))(off, reb, single),
  );
  checks.push(...expectBoth("G3 ghostSetCapture(true) → 覆盖窗 WDA_EXCLUDEFROMCAPTURE", (d) => [d?.captureTrue?.affinity?.reached, d?.captureTrue?.set?.value], (v) => Array.isArray(v) && v[0] === true && v[1] === true, "affinity=17 + return true", (d) => Boolean(d?.captureTrue))(off, reb, single));
  checks.push(
    ...expectBoth("G3 ghostSetCapture(true)：截图 100% 纯背景", (d) => verdict(d?.captureTrue?.capture, "pure"), (v) => v.ok === true, "nonBg=0", (d) => Boolean(d?.captureTrue?.capture))(off, reb, single),
  );
  checks.push(...expectBoth("G3 ghostSetCapture(false) → 覆盖窗 WDA_NONE", (d) => [d?.captureFalse?.affinity?.reached, d?.captureFalse?.set?.value], (v) => Array.isArray(v) && v[0] === true && v[1] === true, "affinity=0 + return true", (d) => Boolean(d?.captureFalse))(off, reb, single));
  checks.push(
    ...expectBoth("G3 ghostSetCapture(false)：覆盖窗重新入镜（光标 + 徽章）", (d) => verdict(d?.captureFalse?.capture, "badge"), (v) => v.ok === true, "badge pixels", (d) => Boolean(d?.captureFalse?.capture))(off, reb, single),
  );
  checks.push(
    checkInfo(
      "G3 像素特征（nonBg / cursorFill / 主色）",
      { cursor: pickStats(off?.askSettled), badge: pickStats(off?.session), immediate: pickNonBg(off?.askImmediate) },
      { cursor: pickStats(reb?.askSettled), badge: pickStats(reb?.session), immediate: pickNonBg(reb?.askImmediate) },
      "涟漪为短促动画：ghostClickRipple 后立即截图的像素量属时序敏感，仅记录",
    ),
  );
  checks.push(
    checkInfo(
      "G3 切换后立即截图（不等待落稳）",
      { true: pickNonBg(off?.immediateTrue?.capture), false: pickNonBg(off?.immediateFalse?.capture) },
      { true: pickNonBg(reb?.immediateTrue?.capture), false: pickNonBg(reb?.immediateFalse?.capture) },
      "官方实测首帧可能仍是切换前的合成结果；极性以后续落稳截图为准",
    ),
  );
  if (!single) {
    checks.push(checkNear("G3 光标像素量与官方一致", pickStats(off?.askSettled)?.nonBg, pickStats(reb?.askSettled)?.nonBg, 0.3));
    checks.push(checkNear("G3 光标填充色像素量与官方一致", pickStats(off?.askSettled)?.cursorFill, pickStats(reb?.askSettled)?.cursorFill, 0.2));
    checks.push(checkNear("G3 光标 + 徽章像素量与官方一致", pickStats(off?.session)?.nonBg, pickStats(reb?.session)?.nonBg, 0.3));
    checks.push(checkNear("G3 光标包围盒宽度与官方一致", pickStats(off?.askSettled)?.bbox?.[2], pickStats(reb?.askSettled)?.bbox?.[2], 0.35));
    checks.push(checkNear("G3 光标包围盒高度与官方一致", pickStats(off?.askSettled)?.bbox?.[3], pickStats(reb?.askSettled)?.bbox?.[3], 0.35));
    checks.push(checkInfo("G3 徽章主色（配色映射由 W16 实现决定，仅记录）", pickStats(off?.session)?.top?.slice(0, 2), pickStats(reb?.session)?.top?.slice(0, 2)));
    checks.push(checkEqual("G3 极性切换重试次数双端一致", [off?.captureTrue?.capture?.attempts?.length, off?.captureFalse?.capture?.attempts?.length], [reb?.captureTrue?.capture?.attempts?.length, reb?.captureFalse?.capture?.attempts?.length]));
  }
  return checks;
}

function pickStats(cap) {
  if (!cap?.ok) return cap ? { ok: false, error: cap.error ?? null, attempts: cap.attempts ?? null } : null;
  return { nonBg: cap.stats.nonBg, cursorFill: cap.stats.cursorFill, bbox: cap.stats.bbox, top: cap.stats.top.slice(0, 3), attempts: cap.attempts };
}

const pickNonBg = (cap) => (cap?.ok ? cap.stats.nonBg : cap?.error ?? null);

function bboxCovers(bbox, x, y, pad) {
  if (!Array.isArray(bbox) || typeof x !== "number" || typeof y !== "number") return false;
  return bbox[0] - pad <= x && x <= bbox[0] + bbox[2] + pad && bbox[1] - pad <= y && y <= bbox[1] + bbox[3] + pad;
}

/**
 * ghostHide → ghostMove → 落稳后的判定（纯函数）。官方 4.0.0 的隐藏是粘滞的：ghostMove 仍返回 true 并把光标落位到新坐标
 * （default 组 placed === true、坐标落在目标 ±2px），但顶层与 default 组 shown 保持 false、occlusionAlpha 保持 0，新位置截图纯背景。
 * 返回 { ok, reason, ... }；reason 在 ok 时为 null，否则给出第一条不满足的口径，便于对照报告直接定位。
 */
export function summarizeHideMove(hm) {
  if (!hm || typeof hm !== "object") return { ok: false, reason: "no_observation" };
  const settled = hm.stateSettled ?? null;
  const g = settled?.groups?.default ?? null;
  const t = hm.target ?? null;
  const move = hm.move?.kind === "sync_return" && hm.move.value === true;
  const topShown = settled?.shown === true;
  const groupShown = g?.shown === true;
  const placed = g?.placed === true;
  const near = Boolean(g && t) && [g.x, g.y, t.x, t.y].every((v) => typeof v === "number") && Math.abs(g.x - t.x) <= 2 && Math.abs(g.y - t.y) <= 2;
  const occlusionAlpha = g?.occlusionAlpha ?? null;
  const pure = hm.capture?.ok ? classifyCrop(hm.capture.stats, "pure") : { ok: false, reason: hm.capture?.error ?? "no_capture" };
  let reason = null;
  if (!settled) reason = "no settled ghostState";
  else if (!move) reason = `ghostMove → ${hm.move?.kind ?? "no_result"} ${JSON.stringify(hm.move?.value ?? hm.move?.thrown ?? hm.move?.error ?? null)}`;
  else if (topShown) reason = "top shown=true after hide+move";
  else if (groupShown) reason = "default group shown=true after hide+move";
  else if (!placed) reason = "default group placed=false after hide+move";
  else if (!near) reason = `cursor at ${JSON.stringify([g?.x ?? null, g?.y ?? null])}, target ${JSON.stringify(t)}`;
  else if (!pure.ok) reason = `capture: ${pure.reason}`;
  return {
    ok: reason === null,
    reason,
    move,
    topShown,
    groupShown,
    placed,
    near,
    occlusionAlpha,
    idleAlpha: g?.idleAlpha ?? null,
    feedbackAlpha: g?.feedbackAlpha ?? null,
    pure: pure.ok,
    firstAttemptPure: hm.capture?.attempts?.[0] === "ok",
    hwndVisible: hm.overlay?.visible ?? null,
    settleMs: hm.settle?.ms ?? null,
    settleTimedOut: hm.settle?.timedOut ?? null,
  };
}

function compareG4(off, reb, single, ctx) {
  const checks = [];
  const ready = (d) => d?.occluderCoversCursor === true && Array.isArray(d?.occlusion?.samples);
  checks.push(...expectBoth("G4 遮挡窗（不透明置顶）盖住光标落点", (d) => d?.occluderCoversCursor, (v) => v === true, true)(off, reb, single));
  checks.push(
    ...expectBoth("G4 遮挡窗位于覆盖窗之上（Z 序）", (d) => d?.zOrder?.indexes, (v) => Array.isArray(v) && v[0] >= 0 && v[1] >= 0 && v[0] < v[1], "occluderIndex < overlayIndex", (d) => Boolean(d?.zOrder))(off, reb, single),
  );
  const occ = (d) => summarizeOcclusion(d?.occlusion?.samples);
  checks.push(
    ...expectBoth(
      `G4 遮挡期间 occlusionAlpha ∈ [0,1] 且采样 ≥ ${Math.floor(ctx.occlusionMs / 500)} 次`,
      (d) => [occ(d).occMin, occ(d).occMax, occ(d).count],
      (v) => Array.isArray(v) && v[0] !== null && v[0] >= 0 && v[1] <= 1 && v[2] >= Math.floor(ctx.occlusionMs / 500),
      "0 ≤ occ ≤ 1",
      ready,
    )(off, reb, single),
  );
  const idle = (d) => summarizeIdle(d?.idle?.samples);
  checks.push(...expectBoth(`G4 撤除遮挡后 idleAlpha 在 ${Math.round(ctx.idleMs / 1000)}s 内衰减为 0 且 overlay 隐藏`, (d) => idle(d).faded, (v) => v === true, true, (d) => Array.isArray(d?.idle?.samples) && d.idle.samples.length > 4)(off, reb, single));
  checks.push(...expectBoth("G4 idle 衰减单调不回升", (d) => idle(d).monotone, (v) => v === true, true, (d) => idle(d).faded === true)(off, reb, single));
  checks.push(
    ...expectBoth("G4 idle 归零后再次 ghostMove 重新显示", (d) => [d?.revive?.timedOut, d?.revive?.state?.shown], (v) => Array.isArray(v) && v[0] === false && v[1] === true, "settle ok + shown=true", (d) => Boolean(d?.revive))(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "G4 ghostHide 后 ghostState：顶层与 default 组 shown === false、placed 保持 true",
      (d) => [d?.stateHidden?.shown ?? null, d?.stateHidden?.groups?.default?.shown ?? null, d?.stateHidden?.groups?.default?.placed ?? null],
      (v) => Array.isArray(v) && v[0] === false && v[1] === false && v[2] === true,
      "[false,false,true]",
      (d) => Boolean(d?.stateHidden),
    )(off, reb, single),
  );
  const hideMove = (d) => summarizeHideMove(d?.hideMove);
  checks.push(
    ...expectBoth(
      "G4 粘滞隐藏：ghostHide 后 ghostMove 返回 true 且只落位不重显（落稳后顶层 / default 组 shown === false、placed === true、坐标落在新位置、截图 100% 纯背景）",
      (d) => hideMove(d),
      (v) => v.ok === true,
      "true + hidden + placed + near + pure",
      (d) => Boolean(d?.hideMove?.stateSettled),
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "G4 粘滞隐藏：ghostMove 落稳后 default 组 occlusionAlpha 保持 0（移动不重置隐藏态）",
      (d) => hideMove(d).occlusionAlpha,
      (v) => v === 0,
      0,
      (d) => Boolean(d?.hideMove?.stateSettled?.groups?.default),
    )(off, reb, single),
  );
  checks.push(
    checkInfo(
      "G4 粘滞隐藏：idleAlpha / feedbackAlpha / HWND 可见性 / 截图首试 / 落稳耗时（官方 4.0.0 口径，仅记录）",
      pickHideMoveInfo(hideMove(off)),
      pickHideMoveInfo(hideMove(reb)),
    ),
  );
  checks.push(...expectBoth("G4 清理（ghostHide）后 overlay 隐藏", (d) => d?.stateFinal?.shown, (v) => v === false, false, (d) => Boolean(d?.stateFinal))(off, reb, single));
  const pure = (d) => (d?.finalPure?.ok ? classifyCrop(d.finalPure.stats, "pure") : { ok: false, reason: d?.finalPure?.error ?? "no_capture" });
  checks.push(...expectBoth("G4 清理后截图恢复 100% 纯背景（覆盖窗隐藏、靶窗销毁前）", (d) => pure(d), (v) => v.ok === true, "pure", (d) => Boolean(d?.finalPure))(off, reb, single));
  checks.push(checkInfo("G4 清理后 enabled 标志（官方 4.0.0 就绪态下 ghostSetEnabled(false) 不清 enabled，仅记录）", off?.stateFinal?.enabled ?? null, reb?.stateFinal?.enabled ?? null));
  checks.push(
    checkInfo(
      "G4 时间线摘要",
      { occlusion: occ(off), idle: idle(off), settleBefore: off?.settleBefore?.ms, reviveMs: off?.revive?.ms },
      { occlusion: occ(reb), idle: idle(reb), settleBefore: reb?.settleBefore?.ms, reviveMs: reb?.revive?.ms },
      "官方 4.0.0 实测：occlusionAlpha 在不透明置顶 / 前景遮挡窗下保持 1，idle 约 20s 开始衰减、约 1.2s 归零",
    ),
  );
  if (!single) {
    checks.push(checkEqual("G4 occlusionAlpha 是否下降（双端口径一致）", occ(off).dropped, occ(reb).dropped));
    checks.push(checkNear("G4 遮挡期间 occlusionAlpha 最小值", occ(off).occMin, occ(reb).occMin, 0.05));
    checks.push(checkNear("G4 idle 衰减起点（ms）", idle(off).fadeStartMs, idle(reb).fadeStartMs, 0.2));
    checks.push(checkNear("G4 overlay 隐藏时刻（ms）", idle(off).hiddenAtMs, idle(reb).hiddenAtMs, 0.2));
    checks.push(checkEqual("G4 重新显示后的状态结构", off?.revive?.state, reb?.revive?.state));
    const hiddenShape = (st) => (st ? [st.shown ?? null, st.groups?.default?.shown ?? null, st.groups?.default?.placed ?? null] : null);
    checks.push(checkEqual("G4 粘滞隐藏：ghostMove 返回后、落稳前的即时 [顶层 shown, 组 shown, placed] 双端口径一致", hiddenShape(off?.hideMove?.stateImmediate), hiddenShape(reb?.hideMove?.stateImmediate)));
    checks.push(checkEqual("G4 粘滞隐藏：落稳后的状态结构", off?.hideMove?.settle?.state ?? null, reb?.hideMove?.settle?.state ?? null));
    checks.push(checkEqual("G4 粘滞隐藏：覆盖窗 HWND 可见性与采集极性（双端口径一致）", [off?.hideMove?.overlay?.visible ?? null, off?.hideMove?.overlay?.affinity ?? null], [reb?.hideMove?.overlay?.visible ?? null, reb?.hideMove?.overlay?.affinity ?? null]));
  }
  checks.push(checkInfo("G4 粘滞隐藏：落稳耗时（时序量，仅记录）", off?.hideMove?.settle?.ms ?? null, reb?.hideMove?.settle?.ms ?? null));
  return checks;
}

const pickHideMoveInfo = (v) =>
  v ? { idleAlpha: v.idleAlpha, feedbackAlpha: v.feedbackAlpha, hwndVisible: v.hwndVisible, firstAttemptPure: v.firstAttemptPure, settleMs: v.settleMs, settleTimedOut: v.settleTimedOut } : null;

// =============================================================================
// CLI / 自测 / 主流程
// =============================================================================

const GHOST_EXPORTS = Object.freeze([
  "ghostInit",
  "ghostShow",
  "ghostHide",
  "ghostSetEnabled",
  "ghostSetMultiCursorEnabled",
  "ghostSetCapture",
  "ghostMove",
  "ghostClickRipple",
  "ghostBeginAction",
  "ghostEndAction",
  "ghostBeginActionWithTitle",
  "ghostSessionTurnEnd",
  "ghostSetRequestSession",
  "ghostRemoveSession",
  "ghostState",
  "ghostPaletteSelftest",
]);

function parseCliArgs(argv) {
  const opts = { orig: undefined, rebuilt: undefined, electron: undefined, out: undefined, only: undefined, opTimeoutMs: 30000, idleMs: 26000, selftest: false, worker: false, addon: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--orig") opts.orig = argv[++i];
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]);
    else if (a === "--idle-ms") opts.idleMs = Number(argv[++i]);
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "--worker") {
      opts.worker = true;
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts.addon = argv[++i];
    } else if (a === "--addon") opts.addon = argv[++i];
    else if (a === "-h" || a === "--help") {
      console.log(
        "用法: probe-win-ghost-render.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--idle-ms 26000] [--op-timeout-ms 30000] | --selftest",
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
  const palette = { palette: {}, samples: {} };
  for (const [k, rgb] of Object.entries(OFFICIAL_GHOST_PALETTE)) palette.palette[k] = { r: rgb[0], g: rgb[1], b: rgb[2] };
  for (const [k, rgb] of Object.entries(OFFICIAL_GHOST_SAMPLES)) palette.samples[k] = { r: rgb[0], g: rgb[1], b: rgb[2] };
  assert(isOfficialGhostPalette(palette), "isOfficialGhostPalette accepts official palette");
  const broken = JSON.parse(JSON.stringify(palette));
  broken.palette["10"].b = 220;
  assert(!isOfficialGhostPalette(broken), "isOfficialGhostPalette rejects a single-channel drift");
  const normalized = normalizeGhostState({
    ready: true,
    enabled: true,
    shown: true,
    ripples: 0,
    multiCursorEnabled: true,
    sessionCount: 1,
    displayGeneration: 1,
    groups: { default: { multi: true, shown: true, idleAlpha: 0.44, occlusionAlpha: 1, feedbackAlpha: 0.2, placed: true, animating: true, badgeText: "", fillHex: "#1F8CFF", x: 2560.4, y: 1440 } },
  });
  assert(
    same(normalized.groups.default, { keys: ["animating", "badgeText", "feedbackAlpha", "fillHex", "idleAlpha", "multi", "occlusionAlpha", "placed", "shown", "x", "y"], multi: true, shown: true, placed: true, badgeText: "", fillHex: "#1F8CFF", x: 2560, y: 1440 }) &&
      !("displayGeneration" in normalized),
    "normalizeGhostState drops volatile alphas / animating / displayGeneration and rounds coordinates",
  );
  assert(ghostVolatileSummary({ shown: true, groups: { default: { idleAlpha: 0.4444 } } }).groups.default.idle === 0.44, "ghostVolatileSummary rounds alphas");
  assert(classifyCrop({ nonBg: 0, cursorFill: 0 }, "pure").ok && !classifyCrop({ nonBg: 3, cursorFill: 0 }, "pure").ok, "classifyCrop pure demands exactly zero off-background pixels");
  assert(classifyCrop({ nonBg: 2060, cursorFill: 849 }, "cursor").ok, "classifyCrop cursor accepts official counts (2060/849)");
  {
    // 粘滞隐藏判定：官方 hide → move 只落位不重显
    const hm = {
      target: { x: 2608, y: 1472 },
      move: { kind: "sync_return", value: true },
      settle: { ms: 900, timedOut: false },
      capture: { ok: true, attempts: ["ok"], stats: { nonBg: 0, cursorFill: 0 } },
      stateSettled: { shown: false, groups: { default: { shown: false, placed: true, x: 2608.4, y: 1471.6, occlusionAlpha: 0, idleAlpha: 1, feedbackAlpha: 0 } } },
      overlay: { visible: false, affinity: 0 },
    };
    const good = summarizeHideMove(hm);
    assert(good.ok && good.reason === null && good.near && good.pure && good.occlusionAlpha === 0, "summarizeHideMove accepts hidden-but-placed official shape");
    assert(summarizeHideMove(null).ok === false, "summarizeHideMove rejects missing observation");
    assert(summarizeHideMove({ ...hm, move: { kind: "promise_pending" } }).reason.startsWith("ghostMove →"), "summarizeHideMove flags a non-true ghostMove");
    assert(summarizeHideMove({ ...hm, stateSettled: { ...hm.stateSettled, shown: true } }).reason === "top shown=true after hide+move", "summarizeHideMove flags top re-shown");
    assert(summarizeHideMove({ ...hm, stateSettled: { shown: false, groups: { default: { ...hm.stateSettled.groups.default, shown: true } } } }).reason === "default group shown=true after hide+move", "summarizeHideMove flags group re-shown");
    assert(summarizeHideMove({ ...hm, stateSettled: { shown: false, groups: { default: { ...hm.stateSettled.groups.default, placed: false } } } }).reason === "default group placed=false after hide+move", "summarizeHideMove flags unplaced cursor");
    assert(summarizeHideMove({ ...hm, stateSettled: { shown: false, groups: { default: { ...hm.stateSettled.groups.default, x: 2560, y: 1440 } } } }).reason.startsWith("cursor at"), "summarizeHideMove flags a cursor that did not land on the new position");
    assert(summarizeHideMove({ ...hm, capture: { ok: true, attempts: ["cursor", "cursor", "cursor"], stats: { nonBg: 2060, cursorFill: 849 } } }).reason.startsWith("capture:"), "summarizeHideMove flags cursor pixels at the new position");
    assert(summarizeHideMove({ ...hm, capture: { ok: false, error: "capture_failed" } }).reason === "capture: capture_failed", "summarizeHideMove surfaces a failed capture");
  {
    // multiCursorEnabled predicate + 状态机脚本声明
    const st = (multi) => ({ ready: true, enabled: true, shown: false, multiCursorEnabled: multi, groups: {} });
    assert(
      stateMatchesPredicate(st(false), { multiCursorEnabled: false }) &&
        !stateMatchesPredicate(st(true), { multiCursorEnabled: false }) &&
        stateMatchesPredicate(st(true), { multiCursorEnabled: true }) &&
        !stateMatchesPredicate(st(false), { multiCursorEnabled: true }) &&
        !stateMatchesPredicate({ groups: {} }, { multiCursorEnabled: false }) &&
        stateMatchesPredicate(st(true), undefined) &&
        !stateMatchesPredicate({ shown: false, groups: {} }, { topShown: true }),
      "stateMatchesPredicate waits on multiCursorEnabled and keeps topShown semantics",
    );
    const ms = machineSteps(10, 20);
    const byId = Object.fromEntries(ms.map((st) => [st.id, st]));
    assert(
      byId["settle.multiOff"].settle.predicate?.multiCursorEnabled === false &&
        byId["state.multiOff"].state === true &&
        byId["state.multiOff"].expect?.multiCursorEnabled === false &&
        byId["settle.multiOn"].settle.predicate?.multiCursorEnabled === true &&
        byId["state.multiOn"].expect?.multiCursorEnabled === true,
      "machineSteps waits on multiCursorEnabled and declares snapshot expectations for the multi toggle",
    );
    assert(ms.filter((st) => st.expect).every((st) => st.state === true), "machineSteps expectations are only declared on snapshot steps");
  }
  }
  assert(!classifyCrop({ nonBg: 11215, cursorFill: 849 }, "cursor").ok && classifyCrop({ nonBg: 11215, cursorFill: 849 }, "badge").ok, "classifyCrop separates cursor-only from badge frames");
  assert(!classifyCrop({ nonBg: 2060, cursorFill: 0 }, "cursor").ok, "classifyCrop requires cursor fill pixels");
  // 合成 14×22 图像，裁剪区取 [10,20,4,2]（绝对坐标）：验证按绝对坐标索引 + 背景容差 + 光标填充容差 + 绝对包围盒
  const rgba = new Uint8Array(14 * 22 * 4);
  const put = (x, y, rgb) => {
    const o = (y * 14 + x) * 4;
    rgba[o] = rgb[0];
    rgba[o + 1] = rgb[1];
    rgba[o + 2] = rgb[2];
    rgba[o + 3] = 255;
  };
  put(10, 20, BG_RGB);
  put(11, 20, [0, 176, 80]);
  put(12, 20, CURSOR_RGB);
  put(13, 20, [255, 255, 255]);
  put(10, 21, BG_RGB);
  put(11, 21, [4, 180, 84]);
  put(12, 21, [31, 140, 250]);
  put(13, 21, BG_RGB);
  const st = cropStats({ width: 14, height: 22, rgba }, [10, 20, 4, 2]);
  assert(st.nonBg === 3 && st.cursorFill === 2 && same(st.bbox, [12, 20, 2, 2]), "cropStats counts off-background / cursor-fill pixels with tolerance and absolute bbox");
  assert(overlayStyleReport({ cls: GHOST_CLASS, title: GHOST_TITLE, ex: 0x080800a0, style: 0x94000000 }).ok, "overlayStyleReport accepts official overlay styles");
  assert(!overlayStyleReport({ cls: GHOST_CLASS, title: GHOST_TITLE, ex: 0x080800a8, style: 0x94000000 }).ok, "overlayStyleReport rejects TOPMOST overlay");
  const summary = overlaySurfaceSummary(
    { surfaces: [], filtered: [{ window_id: 7, class_name: GHOST_CLASS, reason: "decorative:layered_clickthrough" }], decorative_summaries: [{ label: `${GHOST_CLASS} ×1` }] },
    7,
  );
  assert(!summary.inSurfaces && summary.inFiltered && summary.reason === "decorative:layered_clickthrough" && summary.hasGhostSummary, "overlaySurfaceSummary extracts classification");
  const occ = summarizeOcclusion([{ t: 0, occ: 1 }, { t: 250, occ: 0.5 }, { t: 500, occ: 1 }]);
  assert(occ.dropped === true && occ.occMin === 0.5 && occ.occMax === 1, "summarizeOcclusion detects a drop");
  const idle = summarizeIdle([{ t: 0, idle: 1, top: true }, { t: 500, idle: 1, top: true }, { t: 1000, idle: 0.5, top: true }, { t: 1500, idle: 0.2, top: true }, { t: 2000, idle: 0, top: false }]);
  assert(idle.faded && idle.fadeStartMs === 1000 && idle.hiddenAtMs === 2000 && idle.monotone && idle.idleMin === 0, "summarizeIdle extracts fade timeline");
  const idleNoFade = summarizeIdle([{ t: 0, idle: 1, top: true }, { t: 500, idle: 1, top: true }]);
  assert(!idleNoFade.faded && idleNoFade.fadeStartMs === null, "summarizeIdle reports no fade");
  assert(checkNear("x", 2060, 2472, 0.3).status === "PASS" && checkNear("x", 2060, 2700, 0.3).status === "FAIL" && checkNear("x", null, 1, 0.3).status === "FAIL", "checkNear applies relative tolerance and rejects null");
  const covered = new Set();
  for (const s of machineSteps(100, 200)) if (s.call) covered.add(s.call.method);
  for (const m of ["ghostInit", "ghostState", "ghostPaletteSelftest"]) covered.add(m);
  assert(
    GHOST_EXPORTS.every((m) => covered.has(m)) && covered.size === GHOST_EXPORTS.length,
    `machineSteps + G1/G2 cover all ${GHOST_EXPORTS.length} ghost exports`,
  );
  const sum = summarizeChecks([{ status: "PASS" }, { status: "INFO" }, { status: "FAIL" }]);
  assert(sum.checksTotal === 2 && sum.checksPass === 1 && sum.checksFail === 1 && sum.info === 1, "summarizeChecks counts only hard checks");
  console.log("SELFTEST OK");
}

function scenarioRows(observations, ctx, single, only = null) {
  const side = (name) => {
    const o = observations[name];
    if (!o) return null;
    if (o.error) return { setupFailed: o.error };
    if (Array.isArray(o.errors) && o.errors.length > 0) return { setupFailed: o.errors.join("; ") };
    return o;
  };
  const off = side("official");
  const reb = side("rebuilt");
  const defs = [
    { id: "G1-overlay-identity", title: "覆盖窗身份：类名 / 标题 / 样式 / 矩形 / pid / decorative:layered_clickthrough", pick: (o) => o && { ...o.g1, workerPid: o.workerPid }, compare: compareG1 },
    { id: "G2-palette-state-machine", title: "配色自检全字段 + 16 导出状态机与 ghostState().groups 结构", pick: (o) => o?.g2, compare: compareG2 },
    { id: "G3-pixel-capture-polarity", title: "像素级：光标 / 徽章入镜与 ghostSetCapture 极性（WDA_EXCLUDEFROMCAPTURE）", pick: (o) => o?.g3, compare: compareG3 },
    { id: "G4-occlusion-idle", title: "遮挡 occlusionAlpha 采样 / 撤除后 idleAlpha 衰减 / 重新显示", pick: (o) => o?.g4, compare: compareG4 },
  ];
  const rows = [];
  // --only 只筛报告中的场景（观测仍全量执行，保证 G3/G4 的前置状态一致）
  for (const def of defs) {
    if (only && !only.test(def.id)) continue;
    const offG = off ? def.pick(off) : null;
    const rebG = def.pick(reb);
    let checks = [];
    let status;
    let reason = "";
    if (reb?.setupFailed || off?.setupFailed) {
      status = "SETUP_FAILED";
      reason = reb?.setupFailed ?? off?.setupFailed ?? "unknown";
    } else {
      try {
        checks = def.compare(offG, rebG, single, ctx);
      } catch (err) {
        checks = [{ id: "compare", kind: "equal", status: "FAIL", side: "both", reason: String(err?.stack ?? err).slice(0, 600) }];
      }
      const hard = checks.filter((c) => c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
      const executed = checks.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
      status = hard.length > 0 ? "FAIL" : executed.length > 0 ? "PASS" : "SKIPPED";
      reason = hard[0]?.id ?? "";
    }
    rows.push({ id: def.id, title: def.title, status, reason, checks, official: offG, rebuilt: rebG });
  }
  return rows;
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
  const helper = new GhostTargetsHelper();
  const notes = [];
  let fixtureError = null;
  let cleanupReport = {};
  const observations = {};
  const idleMs = Number.isFinite(opts.idleMs) && opts.idleMs >= 15000 ? opts.idleMs : 26000;
  const occlusionMs = 3000;
  const only = opts.only ? new RegExp(opts.only, "i") : null;
  let cursorBefore = null;
  let ctx = null;

  try {
    await tool.start();
    await helper.start();
    cursorBefore = await helper.request({ op: "cursor" });
    await dismissNags(tool);
    const facts = await tool.facts();
    const screen = [facts.screenW, facts.screenH];
    if (!(screen[0] > 0 && screen[1] > 0)) throw new Error(`桌面事实不可得（screen=${screen.join("x")}），需要交互桌面 Session 1`);
    // 靶窗 760×560 居中；裁剪区 [cx-200, cy-180, 560, 360] 覆盖默认光标与右侧 120px 处的会话光标 + 徽章胶囊
    const bw = Math.min(760, screen[0] - 80);
    const bh = Math.min(560, screen[1] - 160);
    const bx = Math.round((screen[0] - bw) / 2);
    const by = Math.round((screen[1] - bh) / 2);
    ctx = {
      cx: bx + Math.round(bw / 2),
      cy: by + Math.round(bh / 2),
      bg: { x: bx, y: by, w: bw, h: bh },
      region: [bx + Math.round(bw / 2) - 200, by + Math.round(bh / 2) - 180, 560, 360],
      bounds: [0, 0, screen[0], screen[1]],
      screen,
      idleMs,
      occlusionMs,
      opTimeoutMs: opts.opTimeoutMs,
      tool,
    };
    ctx.helperPid = helper.info?.pid ?? null;
    const sidesDef = [];
    if (mode === "diff") sidesDef.push({ side: "official", addon: origPath });
    sidesDef.push({ side: "rebuilt", addon: rebuiltPath });
    // 两侧严格串行：官方宿主退出（覆盖窗随之销毁）后再起我方宿主；每侧再分两个宿主——
    // 宿主 A 跑 G1/G3/G4（像素与 idle 必须先于任何 ghostHide），宿主 B 跑 G2 状态机脚本（以 ghostHide 收尾）
    const newHost = (label, addonPath) =>
      new ElectronAddonHost({
        label,
        workerScript: SELF_PATH,
        addonPath,
        electronPath,
        env: { ZCODE_CUA_CURSOR_OVERLAY: GHOST_OVERLAY_ENV },
        defaultTimeoutMs: Math.max(opts.opTimeoutMs, idleMs + 30000),
      });
    for (const def of sidesDef) {
      const t0 = Date.now();
      const value = { side: def.side, errors: [], hostExit: {} };
      const runHost = async (tag, observe) => {
        const host = newHost(`${def.side}-${tag}`, def.addon);
        await host.start();
        let result;
        try {
          result = await observe(host);
        } catch (err) {
          result = { errors: [`probe threw (${tag}): ${String(err?.stack ?? err).slice(0, 800)}`] };
        }
        await host.close();
        // 官方 addon 在覆盖窗初始化后进程退出时以 0xC0000409 结束（teardown 行为，探索 #2 实测）；只记录不判定
        value.hostExit[tag] = host.exitInfo ? { code: host.exitInfo.code, signal: host.exitInfo.signal } : null;
        return result;
      };
      const main = await runHost("main", (host) => observeSideMain(def.side, host, helper, ctx));
      const machine = await runHost("machine", (host) => observeSideMachine(def.side, host, helper, ctx));
      for (const part of [main, machine]) {
        if (part?.error) value.errors.push(part.error);
        if (Array.isArray(part?.errors)) value.errors.push(...part.errors);
      }
      Object.assign(value, { workerPid: main?.workerPid ?? null, g1: main?.g1 ?? null, g3: main?.g3 ?? null, g4: main?.g4 ?? null, g2: machine?.g2 ?? null });
      const ovAfter = await helper.overlay();
      value.overlayAfterExit = { found: ovAfter.found === true };
      value.ms = Date.now() - t0;
      observations[def.side] = value;
    }
  } catch (err) {
    fixtureError = String(err?.stack ?? err).slice(0, 800);
    notes.push(`setup/run failed: ${fixtureError}`);
  } finally {
    cleanupReport = {};
    try {
      if (cursorBefore && cursorBefore.ok) cleanupReport.cursorRestored = await helper.request({ op: "setCursor", x: cursorBefore.x, y: cursorBefore.y }).then((r) => r.ok === true);
    } catch (err) {
      cleanupReport.cursorRestored = `error:${String(err?.message ?? err).slice(0, 160)}`;
    }
    cleanupReport.helper = await helper
      .close()
      .then((code) => `closed(exit=${code ?? "n/a"})`)
      .catch((e) => `error:${String(e?.message ?? e).slice(0, 160)}`);
    try {
      await dismissNags(tool).catch(() => {});
      await sleep(900);
      const after = await tool.facts();
      const isProbeWindow = (w) => String(w.cls ?? "").startsWith("DroraProbeW16") || String(w.title ?? "").startsWith("W16Probe") || w.cls === GHOST_CLASS;
      cleanupReport.residue = {
        probeWindows: after.windows.filter(isProbeWindow).map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title })),
      };
    } catch (err) {
      cleanupReport.residue = { error: String(err?.message ?? err).slice(0, 200) };
    }
    await tool.close().catch(() => {});
  }

  const residue = cleanupReport?.residue ?? {};
  const residueCount = residue.probeWindows?.length ?? 0;
  const overlayResidue = Object.values(observations).some((o) => o?.overlayAfterExit?.found === true);
  const cleanupStatus = fixtureError ? "SKIPPED" : residue.error || residueCount > 0 || overlayResidue ? "FAIL" : "PASS";
  const rows = fixtureError ? [] : scenarioRows(observations, ctx, mode === "single", only);
  rows.push({
    id: "G5-cleanup-zero-residue",
    title: "零残留：覆盖窗随宿主退出消失、纯绿靶窗 / 遮挡窗销毁、光标归位、桌面无 W16 探针窗口",
    status: cleanupStatus,
    reason: cleanupStatus === "FAIL" ? `residue=${residueCount} overlayResidue=${overlayResidue}` : "",
    checks: [
      {
        id: "零残留：桌面无 DroraProbeW16 / ZcodeGhostCursorOverlay 窗口",
        kind: "expect",
        status: cleanupStatus,
        side: "both",
        official: null,
        rebuilt: residue,
        expected: "probeWindows=[]",
      },
    ],
    cleanup: cleanupReport,
    hostExit: Object.fromEntries(Object.entries(observations).map(([k, v]) => [k, v?.hostExit ?? null])),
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
    environment: { driver: { pid: process.pid, arch: process.arch, node: process.versions.node, electron: process.versions.electron ?? null }, overlayEnv: GHOST_OVERLAY_ENV, idleMs, occlusionMs, notes },
    summary,
    scenarios: rows,
  };
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(`\n=== W16 ${PROBE} (${mode.toUpperCase()}) ===`);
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
    runProbeWorker({ addonPath: opts.addon, probe: PROBE, scenarios: WORKER_SCENARIOS }).catch((err) => {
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
