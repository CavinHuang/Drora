#!/usr/bin/env node
/**
 * W15 专项真机双端对照探针：全局低级输入钩子监控 / 操作关联门控 / 按住键取消 / 物理输入写回。
 *
 * 同一台 Win11 交互桌面（Session 1）上，官方 ZCode 4.0.0 ax_native.node 与我方 ax_native_win.node 各在一个
 * ELECTRON_RUN_AS_NODE=1 隔离宿主内加载（parity/win-parity-engine.mjs 的 WinParityHost；两侧严格串行，一侧跑完
 * 退出后再起另一侧，避免两个进程的低级钩子互相观测对方注入的输入），合成靶窗助手（probe-win-surface-host-matrix.mjs
 * 导出的 WinTargetHelper）造一个带多行 Edit 的真实靶窗并置前，逐项对照：
 *   - H1 低级钩子监控与外部输入计数：windowsOperationScene(root, host).monitor_ready === true；自身 moveTo /
 *     pressKeyGlobal 令 mutation_sequence 递增且 external 不变；独立外部 PowerShell/C# 小进程未打标 SendInput
 *     （相对位移 / Shift 键 / 零位移 / SetCursorPos）后 external_input_sequence 与 other_injected / unmarked 口径。
 *   - H2 按住键取消：holdKeyGlobalAsync("shift", 6000, "sess-w15") 期间 hasActiveInputHolds === true，
 *     cancelInputHoldsForSession("sess-w15") 后 Promise 立刻 resolve(false)（远小于自然到期）；自然到期 resolve(true)；
 *     未知会话 cancel 不取消；cancelPendingInputHolds 在一次性进程里取消全部 hold 并落下终端闩锁；
 *     hold 活跃期间 keyUpGlobal / keyDownGlobal / pressKeyGlobal / drag 同步 false、holdKeyGlobalAsync / clickAtPointAsync
 *     即时 Promise<false>（各 <100ms），hold 不被打断，moveTo / scrollAt 不受影响（复核意见 #1 固化为断言）。
 *   - H3 真实写回：500 字符中英混排 typeTextGlobalAsync 返回 {ok:true,sent,total}，靶窗 Edit 读回逐字一致
 *     （读回最多等 2000ms 逐字相等：Promise 先于靶窗处理完最后一个字符 resolve 属时序量，超时仍不等才判丢字）。
 *   - H4 clickAtPointAsync 第 8 参操作关联门控：合法关联放行且真实落点；篡改（external+1 / mutation±n / producer_id /
 *     宿主身份 / 起止时间）、过期（自身动作之后）、外部干扰之后一律 fail-closed 拒注；7 参 pid+hwnd 门控与同步变体口径。
 *   - H5 零残留：释放全部按键 / 鼠标按下态，hasActiveInputHolds === false，GetAsyncKeyState 全 0，光标归位，靶窗销毁。
 *
 * 用法：
 *   node probe-win-input-hook-association.mjs --orig <官方 ax_native.node> --rebuilt <我方 ax_native_win.node> --electron <ZCode.exe> --out <report.json> [--only <regex>]
 *   node probe-win-input-hook-association.mjs --selftest    # 纯函数自测（不依赖 Windows）
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WinParityHost, deserValue } from "./parity/win-parity-engine.mjs";
import { WinDesktopTool, runPowerShellScript } from "./probe-win-capture-composite.mjs";
import { same, jsonable, checkEqual, checkInfo, expectBoth, summarizeChecks, dismissNags, waitFor, WinTargetHelper, WIN_STYLE, WIN_EX_STYLE } from "./probe-win-surface-host-matrix.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const PROBE = "probe-win-input-hook-association";
const PROBE_VERSION = 1;

const VK_SHIFT = 0x10;
// 外部进程的「外来打标」：与官方 / 我方 producer tag 都不同的 dwExtraInfo
const FOREIGN_TAG_DEC = String(0x5a17c0de);
const HOLD_SESSION = "sess-w15";
// 计数器键（官方 input_monitor_counters 4 键 + 两个序列号）
const COUNTER_KEYS = Object.freeze(["mutation", "external", "own", "other_injected", "unmarked", "truncated_tag"]);
const TOP_STYLE = WIN_STYLE.OVERLAPPEDWINDOW | WIN_STYLE.VISIBLE | WIN_STYLE.CLIPCHILDREN;
const TOP_EX = WIN_EX_STYLE.APPWINDOW | WIN_EX_STYLE.WINDOWEDGE;
const CHILD_STYLE = WIN_STYLE.CHILD | WIN_STYLE.VISIBLE | WIN_STYLE.MULTILINE | WIN_STYLE.AUTOVSCROLL | WIN_STYLE.VSCROLL;
const WINDOW_SPECS = Object.freeze([
  { name: "target", cls: "DroraProbeW15Target", title: "W15ProbeTarget", style: TOP_STYLE, ex: TOP_EX, x: 240, y: 240, w: 720, h: 420 },
  { name: "edit", cls: "Edit", title: "", style: CHILD_STYLE, ex: WIN_EX_STYLE.CLIENTEDGE, x: 12, y: 12, w: 680, h: 380, parent: "target", text: "" },
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10) / 10 : n);

// =============================================================================
// 纯函数（自测覆盖）
// =============================================================================

/** 500 字符中英混排文本（BMP 内，无控制字符）：CJK / 拉丁 / 数字 / 中西文标点 / 希腊字母 / 变音字母。 */
export function buildMixedText(length = 500) {
  const seeds = ["中文输入测试", "ABCdef123", "，。！？；：", "（）【】《》", "Hello世界", "～·—…", "xyz789", "「」『』、", "αβγΔ", "ÑoñoÜe", "零一二三四五六七八九", "The quick brown fox"];
  let out = "";
  let i = 0;
  while (out.length < length) {
    out += seeds[i % seeds.length] + (i % 3 === 0 ? " " : "");
    i += 1;
  }
  return out.slice(0, length);
}
export const MIXED_TEXT = Object.freeze(buildMixedText(500));

/** 从场景快照提取计数器；缺键记 null（不参与差分）。 */
export function countersOf(scene) {
  const mon = scene?.input_monitor_counters ?? {};
  return {
    mutation: scene?.mutation_sequence ?? null,
    external: scene?.external_input_sequence ?? null,
    own: mon.own ?? null,
    other_injected: mon.other_injected ?? null,
    unmarked: mon.unmarked ?? null,
    truncated_tag: mon.truncated_tag ?? null,
  };
}

/** 两个计数器快照的逐键差分；任一侧为 null 时该键记 null。 */
export function deltaOf(before, after) {
  const a = countersOf(before);
  const b = countersOf(after);
  const out = {};
  for (const k of COUNTER_KEYS) out[k] = typeof a[k] === "number" && typeof b[k] === "number" ? b[k] - a[k] : null;
  return out;
}

/** 计数器差分判定：expectNoChange → 全 0；否则 mutation === 0 且 external ≥ min。 */
export function judgeDelta(delta, { expectNoChange = false, expectExternalMin = 1 }) {
  if (!delta || COUNTER_KEYS.some((k) => typeof delta[k] !== "number")) return { ok: false, reason: "incomplete delta" };
  if (expectNoChange) return COUNTER_KEYS.every((k) => delta[k] === 0) ? { ok: true } : { ok: false, reason: "counters changed under a no-op external event" };
  if (delta.mutation !== 0) return { ok: false, reason: `mutation moved by ${delta.mutation} under external input` };
  return delta.external >= expectExternalMin ? { ok: true } : { ok: false, reason: `external +${delta.external} < ${expectExternalMin}` };
}

/** 官方 JS 层（src/native/windows-operation-request.ts:331）构造的第 8 参操作关联对象。 */
export function buildAssociation({ foreground, frame, scene, menuStart }) {
  return {
    host_window_id: foreground,
    host_pid: frame.pid,
    host_tid: frame.tid,
    host_start: frame.process_start_time,
    menu_start: menuStart,
    producer_id: scene.producer_id,
    mutation_sequence: scene.mutation_sequence,
    external_input_sequence: scene.external_input_sequence,
  };
}

export const ASSOCIATION_KEYS = Object.freeze(["host_window_id", "host_pid", "host_tid", "host_start", "menu_start", "producer_id", "mutation_sequence", "external_input_sequence"]);

/** 关联对象的篡改器集合（每项返回一个新对象；host_window_id 篡改为无效句柄，因官方会将靶窗子句柄归约到根窗）。 */
export const TAMPERERS = Object.freeze([
  { id: "external-plus-1", apply: (a) => ({ ...a, external_input_sequence: a.external_input_sequence + 1 }) },
  { id: "mutation-plus-5", apply: (a) => ({ ...a, mutation_sequence: a.mutation_sequence + 5 }) },
  { id: "mutation-minus-1", apply: (a) => ({ ...a, mutation_sequence: a.mutation_sequence - 1 }) },
  { id: "producer-id-tampered", apply: (a) => ({ ...a, producer_id: "0:0" }) },
  { id: "host-window-bogus", apply: (a) => ({ ...a, host_window_id: 999999123 }) },
  { id: "host-pid-plus-1", apply: (a) => ({ ...a, host_pid: a.host_pid + 1 }) },
  { id: "host-start-tampered", apply: (a) => ({ ...a, host_start: `${a.host_start}0` }) },
  { id: "menu-start-tampered", apply: (a) => ({ ...a, menu_start: `${a.menu_start}0` }) },
]);

/** H4 单次点击的结论：返回值 + 是否真实落点（ caret 位置变化）。 */
export function clickOutcome(result, selBefore, selAfter) {
  const delivered = Array.isArray(selBefore) && Array.isArray(selAfter) && selAfter[0] !== selBefore[0];
  return { kind: result?.kind ?? "no_result", value: result?.value === undefined ? null : jsonable(result.value), delivered };
}

/** 期望：sync_false（同步拒绝且不落点）/ async_true（Promise true 且落点）/ async_false（Promise false 且不落点）。 */
export function judgeClick(outcome, expect) {
  if (!outcome) return { ok: false, reason: "no outcome" };
  if (expect === "sync_false") return outcome.kind === "sync_return" && outcome.value === false && outcome.delivered === false ? { ok: true } : { ok: false, reason: `kind=${outcome.kind} value=${outcome.value} delivered=${outcome.delivered}` };
  if (expect === "async_true") return outcome.kind === "promise_resolved" && outcome.value === true && outcome.delivered === true ? { ok: true } : { ok: false, reason: `kind=${outcome.kind} value=${outcome.value} delivered=${outcome.delivered}` };
  if (expect === "async_false") return outcome.kind === "promise_resolved" && outcome.value === false && outcome.delivered === false ? { ok: true } : { ok: false, reason: `kind=${outcome.kind} value=${outcome.value} delivered=${outcome.delivered}` };
  if (expect === "sync_true") return outcome.kind === "sync_return" && outcome.value === true && outcome.delivered === true ? { ok: true } : { ok: false, reason: `kind=${outcome.kind} value=${outcome.value} delivered=${outcome.delivered}` };
  return { ok: false, reason: `unknown expectation ${expect}` };
}

/** GetAsyncKeyState 向量全 0（Shift / Ctrl / Alt / LWin / RWin / L / R / M）。 */
export const allKeysUp = (states) => Array.isArray(states) && states.length === 8 && states.every((s) => s === 0);

// hold 活跃期间应被即时拒绝的调用（官方 4.0.0 x64 + arm64 实测）：同步类返回 false，异步类即时 Promise<false>；
// point 取 ctx 上的安全点键（pa = 靶窗编辑区内，p1 = 置前用安全点）。
export const HOLD_BUSY_REJECTED = Object.freeze([
  { id: "keyUpGlobal(shift)", method: "keyUpGlobal", kind: "sync_return", args: ["shift"] },
  { id: "keyDownGlobal(shift)", method: "keyDownGlobal", kind: "sync_return", args: ["shift"] },
  { id: "pressKeyGlobal(shift)", method: "pressKeyGlobal", kind: "sync_return", args: ["shift"] },
  { id: "holdKeyGlobalAsync(shift,100)", method: "holdKeyGlobalAsync", kind: "promise_resolved", args: ["shift", 100] },
  { id: "clickAtPointAsync(5-arg)", method: "clickAtPointAsync", kind: "promise_resolved", points: ["pa"], args: ["left", 1, ""] },
  // drag(fromX, fromY, toX, toY, button)：零位移 = 靶窗编辑区安全点上的一次按下 / 抬起，空闲态返回 true（见目录 drag 用例），
  // 因此 hold 期间的 false 是「被拒绝」而非「参数无效」
  { id: "drag(zero-distance)", method: "drag", kind: "sync_return", points: ["pa", "pa"], args: ["left"] },
]);
// hold 活跃期间不受影响的调用（同上实测）：moveTo / scrollAt 照常返回 true
export const HOLD_BUSY_UNAFFECTED = Object.freeze([
  { id: "moveTo", method: "moveTo", points: ["p1"], args: [] },
  { id: "scrollAt(down)", method: "scrollAt", points: ["p1"], args: [1, "down"] },
]);
// hold 取消、按键落稳后的对照调用：与上面同参，空闲态应全部成功，证明 hold 期间的 false 不是参数口径
export const HOLD_BUSY_CONTROL = Object.freeze([
  { id: "pressKeyGlobal(shift)", method: "pressKeyGlobal", kind: "sync_return", expect: true, args: ["shift"] },
  { id: "holdKeyGlobalAsync(shift,100)", method: "holdKeyGlobalAsync", kind: "promise_resolved", expect: true, args: ["shift", 100] },
  { id: "clickAtPointAsync(5-arg)", method: "clickAtPointAsync", kind: "promise_resolved", expect: true, points: ["pa"], args: ["left", 1, ""] },
  { id: "drag(zero-distance)", method: "drag", kind: "sync_return", expect: true, points: ["pa", "pa"], args: ["left"] },
]);
export const HOLD_BUSY_MAX_MS = 100;

/** 把 HOLD_BUSY_* 的描述展开为实参：points 逐个展开为 [x, y] 前缀（drag 需要两组坐标）。 */
export function holdBusyArgs(act, ctx) {
  const lead = (act.points ?? []).flatMap((name) => {
    const pt = ctx[name];
    return [pt.x, pt.y];
  });
  return [...lead, ...act.args];
}

/** hold 活跃期间单次调用的判定：返回类型与值符合预期（一律 false）且耗时 < maxMs（没有等待 hold 结束）。 */
export function judgeHoldBusyCall(result, kind, maxMs = HOLD_BUSY_MAX_MS) {
  if (!result) return { ok: false, reason: "no_result" };
  if (result.kind !== kind) return { ok: false, reason: `kind=${result.kind} (expect ${kind}) value=${JSON.stringify(result.value ?? null)}` };
  if (result.value !== false) return { ok: false, reason: `value=${JSON.stringify(result.value)} (expect false)` };
  if (typeof result.ms !== "number" || !(result.ms < maxMs)) return { ok: false, reason: `ms=${result.ms} (expect < ${maxMs})` };
  return { ok: true };
}

/** 不受影响 / 对照调用的判定：同步 true 或 Promise<true>。 */
export function judgeAllowedCall(result, kind) {
  if (!result) return { ok: false, reason: "no_result" };
  if (result.kind !== kind || result.value !== true) return { ok: false, reason: `kind=${result.kind} value=${JSON.stringify(result.value ?? null)} (expect ${kind}<true>)` };
  return { ok: true };
}

/**
 * hold 不被打断的判定：期间 Shift 物理按下、hasActiveInputHolds 为 true、hold Promise 仍 pending（未提前结算）、caret 未变。
 * 返回紧凑摘要 { ok, reason, shiftDown, holds, settled, caretUnchanged }，可直接作为对照检查的取值（报告里可读）。
 */
export function judgeHoldIntact(block) {
  const out = { ok: false, reason: null, shiftDown: block?.statesDuring?.[0] === 1, holds: block?.holdsDuring?.value ?? null, settled: block?.settledBeforeCancel ?? "pending", caretUnchanged: block?.caretUnchanged === true };
  if (!block) out.reason = "no_block";
  else if (!out.shiftDown) out.reason = `shift state during hold = ${JSON.stringify(block.statesDuring ?? null)}`;
  else if (out.holds !== true) out.reason = `hasActiveInputHolds = ${JSON.stringify(out.holds)}`;
  else if (out.settled !== "pending") out.reason = `hold promise settled early = ${JSON.stringify(out.settled)}`;
  else if (!out.caretUnchanged) out.reason = `caret moved: ${JSON.stringify(block.caret ?? null)}`;
  else out.ok = true;
  return out;
}

// =============================================================================
// 独立外部输入小进程（一次性 PowerShell + C# SendInput；不经宿主、不打宿主标）
// =============================================================================

/** spec: {kind:"mouseRel",dx,dy,extra} | {kind:"keyTap",vk,extra} | {kind:"setCursor",x,y} | {kind:"states"} */
export async function runExternalInput(spec, { timeoutMs = 45000 } = {}) {
  const num = (v) => {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`runExternalInput: non-integer ${v}`);
    return String(v);
  };
  const sint = (v) => {
    if (!Number.isSafeInteger(v)) throw new Error(`runExternalInput: non-integer ${v}`);
    return String(v);
  };
  const body =
    spec.kind === "mouseRel"
      ? `$script:r.sent = [W15Ext]::MouseRel(${sint(spec.dx)}, ${sint(spec.dy)}, [UInt64]'${num(spec.extra)}')`
      : spec.kind === "keyTap"
        ? `$a = [W15Ext]::KeyVk(${num(spec.vk)}, $false, [UInt64]'${num(spec.extra)}'); Start-Sleep -Milliseconds 30; $b = [W15Ext]::KeyVk(${num(spec.vk)}, $true, [UInt64]'${num(spec.extra)}'); $script:r.sent = @($a, $b)`
        : spec.kind === "setCursor"
          ? `$script:r.ok = [W15Ext]::SetCursorPos(${sint(spec.x)}, ${sint(spec.y)})`
          : `$script:r.noop = $true`;
  const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$code = @'
using System;
using System.Runtime.InteropServices;
public static class W15Ext {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  // Per-Monitor Aware V2 so GetCursorPos/SetCursorPos match Electron physical pixel coordinates
  public static void EnableDpi() { try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch {} }
  public static int[] CursorPos() { POINT p; GetCursorPos(out p); return new int[] { p.X, p.Y }; }
  public static uint MouseRel(int dx, int dy, ulong extra) {
    INPUT[] a = new INPUT[1];
    a[0].type = 0; a[0].u.mi.dx = dx; a[0].u.mi.dy = dy; a[0].u.mi.mouseData = 0; a[0].u.mi.dwFlags = 0x0001; a[0].u.mi.time = 0; a[0].u.mi.dwExtraInfo = (UIntPtr)extra;
    return SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static uint KeyVk(ushort vk, bool up, ulong extra) {
    INPUT[] a = new INPUT[1];
    a[0].type = 1; a[0].u.ki.wVk = vk; a[0].u.ki.wScan = 0; a[0].u.ki.dwFlags = up ? 2u : 0u; a[0].u.ki.time = 0; a[0].u.ki.dwExtraInfo = (UIntPtr)extra;
    return SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  // key order: VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN, VK_LBUTTON, VK_RBUTTON, VK_MBUTTON (1 = down)
  public static int[] KeyStates() {
    int[] vks = new int[] { 0x10, 0x11, 0x12, 0x5B, 0x5C, 0x01, 0x02, 0x04 };
    int[] o = new int[vks.Length];
    for (int i = 0; i < vks.Length; i++) o[i] = (GetAsyncKeyState(vks[i]) & 0x8000) != 0 ? 1 : 0;
    return o;
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[W15Ext]::EnableDpi()
$script:r = @{ ok = $true }
${body}
Start-Sleep -Milliseconds 150
$script:r.states = @([W15Ext]::KeyStates())
$script:r.cursor = @([W15Ext]::CursorPos())
$script:r | ConvertTo-Json -Compress -Depth 4
`;
  return runPowerShellScript(script, { timeoutMs });
}

// =============================================================================
// 驱动侧：宿主调用封装与单侧观测（H1–H5）
// =============================================================================

/** WinParityHost 回包 → 可 JSON 化的调用态（raw 保留反序列化原值供逻辑判断）。 */
function unpack(res) {
  if (!res) return { kind: "no_result", error: "no_result" };
  const out = { kind: res.kind, ms: round1(res.ms) };
  if (res.value !== undefined) {
    out.raw = deserValue(res.value);
    out.value = jsonable(out.raw);
  }
  if (res.thrown !== undefined) {
    const e = deserValue(res.thrown);
    out.thrown = e && typeof e === "object" ? { name: e.name ?? null, message: e.message ?? null } : { name: null, message: String(e) };
  }
  if (res.error) out.error = res.error;
  return out;
}

async function call(host, method, args = [], asyncCapMs = 8000, timeoutMs = 90000) {
  return unpack(await host.call(method, args, { asyncCapMs, timeoutMs }));
}

async function runSeq(host, steps, asyncCapMs = 8000) {
  const res = await host.sequence(steps, { asyncCapMs, timeoutMs: 150000 });
  return Array.isArray(res.steps) ? res.steps.map(unpack) : steps.map(() => unpack(res));
}

/** 关闭宿主并记录其退出码（WinParityHost 不暴露 exit code；官方 addon 在特定初始化后退出码非 0 属 teardown 行为，只记录）。 */
async function closeHost(host) {
  const child = host.child;
  const rec = { code: null, signal: null };
  if (child) {
    child.once("exit", (code, signal) => {
      rec.code = code;
      rec.signal = signal ?? null;
    });
  }
  await host.close().catch(() => {});
  await sleep(50);
  return rec;
}

/** 场景快照的精简形态（计数器 + 宿主身份），避免把整张窗口表写进报告。 */
function slimScene(scene) {
  if (!scene || typeof scene !== "object") return scene ?? null;
  return {
    monitor_ready: scene.monitor_ready,
    producer_id: scene.producer_id,
    ...countersOf(scene),
    host: scene.host ? { window_id: scene.host.window_id, pid: scene.host.pid, tid: scene.host.tid } : null,
  };
}

const slimFrame = (frame) =>
  frame && typeof frame === "object"
    ? { window_id: frame.window_id, pid: frame.pid, tid: frame.tid, process_start_time: frame.process_start_time }
    : (frame ?? null);

// 轮询场景直到差分满足条件（低级钩子回调异步送达宿主消息循环）
async function waitSceneDelta(scene, before, pred, timeoutMs) {
  const t0 = Date.now();
  let after = before;
  let delta = deltaOf(before, before);
  while (Date.now() - t0 <= timeoutMs) {
    after = (await scene()).raw;
    delta = deltaOf(before, after);
    if (pred(delta)) break;
    await sleep(40);
  }
  return { after, delta, settleMs: Date.now() - t0 };
}

async function focusTarget(ctx) {
  await ctx.tool.act([{ type: "focus", hwnd: ctx.rootH }, { type: "lclick", x: ctx.p1.x, y: ctx.p1.y }], 400);
  try {
    await ctx.targets.focusChild(ctx.editH);
  } catch {
    // 焦点已在编辑区即可
  }
  const st = await waitFor(ctx.tool, (f) => f.fg === ctx.rootH, 4000, 150);
  return Boolean(st.hit);
}

async function runH1(host, ctx, scene) {
  const first = await scene();
  const h1 = { monitorReady: first.raw?.monitor_ready ?? null, ready: first.raw?.monitor_ready === true, events: [] };
  if (!h1.ready) return h1;
  // 自身动作：moveTo → mutation+1 / own+1；pressKeyGlobal(shift) → mutation+1 / own+0；external 均不变
  const ownActions = [
    { id: "own-moveTo", method: "moveTo", args: [ctx.p1.x, ctx.p1.y], ownDelta: 1 },
    { id: "own-pressKey(shift)", method: "pressKeyGlobal", args: ["shift"], ownDelta: 0 },
  ];
  for (const act of ownActions) {
    const before = (await scene()).raw;
    const action = await call(host, act.method, act.args);
    const r = await waitSceneDelta(scene, before, (d) => d.mutation >= 1, 1500);
    h1.events.push({ id: act.id, ownDelta: act.ownDelta, action, before: slimScene(before), after: slimScene(r.after), delta: r.delta, settleMs: r.settleMs });
  }
  // 独立外部进程注入：未打标相对位移 / 外来打标相对位移 / Shift 键 / 零位移 / SetCursorPos
  const external = [
    { id: "ext-mouseRel-unmarked", spec: { kind: "mouseRel", dx: 2, dy: 0, extra: 0 }, expect: { expectExternalMin: 1 } },
    { id: "ext-mouseRel-foreignTag", spec: { kind: "mouseRel", dx: 2, dy: 0, extra: Number(FOREIGN_TAG_DEC) }, expect: { expectExternalMin: 1 } },
    { id: "ext-keyTap-shift-unmarked", spec: { kind: "keyTap", vk: VK_SHIFT, extra: 0 }, expect: { expectExternalMin: 1 } },
    { id: "ext-mouseRel-zero-move", spec: { kind: "mouseRel", dx: 0, dy: 0, extra: 0 }, expect: { expectNoChange: true } },
    { id: "ext-setCursorPos", spec: { kind: "setCursor", x: ctx.p1.x + 3, y: ctx.p1.y }, expect: { expectNoChange: true } },
  ];
  for (const ev of external) {
    let attempt = 0;
    let r;
    let ext;
    let before = null;
    for (;;) {
      attempt += 1;
      before = (await scene()).raw;
      ext = await runExternalInput(ev.spec);
      // 未打标键盘 / 鼠标事件应至少令 external +1；零位移与 SetCursorPos 不产生低级钩子事件，等 600ms 确认不变
      r = await waitSceneDelta(scene, before, (d) => (ev.expect.expectNoChange ? false : d.external >= 1), ev.expect.expectNoChange ? 600 : 2500);
      // 官方侧偶发漏检（事件与轮询窗口错位）时最多重试一次，保留最后一次
      if (ev.expect.expectNoChange || (r.delta.external ?? 0) >= 1 || attempt >= 2) break;
    }
    h1.events.push({ id: ev.id, attempt, ext: { ok: ext.ok, sent: ext.sent ?? null, cursor: ext.cursor ?? null }, before: slimScene(before), after: slimScene(r.after), delta: r.delta, settleMs: r.settleMs });
  }
  return h1;
}

async function runH2(host, ctx) {
  const h2 = {};
  const S2 = `${HOLD_SESSION}-unknown`;
  // 2a：活跃 hold 被本会话取消 → Promise 立刻 resolve(false)
  {
    const tA = Date.now();
    const pA = host.call("holdKeyGlobalAsync", ["shift", 6000, HOLD_SESSION], { asyncCapMs: 7000, timeoutMs: 60000 });
    await sleep(150);
    const holdsMid = await host.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 });
    const tB = Date.now();
    const pB = host.call("cancelInputHoldsForSession", [HOLD_SESSION], { asyncCapMs: 3000, timeoutMs: 20000 });
    const [rA, rB] = await Promise.all([pA, pB]);
    const holdsAfter = await host.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 });
    const a = unpack(rA);
    h2.cancel = { hold: a, cancel: unpack(rB), holdsMid: unpack(holdsMid), holdsAfter: unpack(holdsAfter), cancelLatencyMs: typeof a.ms === "number" ? round1(a.ms - (tB - tA)) : null };
  }
  // 2b：自然到期 → resolve(true)，耗时≈duration
  h2.naturalExpiry = await call(host, "holdKeyGlobalAsync", ["shift", 600, `${HOLD_SESSION}-nat`], 5000);
  // 2c：未知会话 cancel 不取消本会话 hold；期间 Shift 物理按下，本会话 cancel 后释放
  {
    const tA = Date.now();
    const pA = host.call("holdKeyGlobalAsync", ["shift", 6000, S2], { asyncCapMs: 7000, timeoutMs: 60000 });
    await sleep(200);
    const cancelOther = unpack(await host.call("cancelInputHoldsForSession", ["w15-unknown-session"], { asyncCapMs: 3000, timeoutMs: 20000 }));
    const statesDuring = await runExternalInput({ kind: "states" });
    const holdsDuring = unpack(await host.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 }));
    const tB = Date.now();
    const pB = host.call("cancelInputHoldsForSession", [S2], { asyncCapMs: 3000, timeoutMs: 20000 });
    const [rA, rB] = await Promise.all([pA, pB]);
    const a = unpack(rA);
    const statesAfter = await runExternalInput({ kind: "states" });
    h2.unknownSession = {
      cancelOther,
      holdsDuring,
      statesDuring: statesDuring.states ?? null,
      cancelOwn: unpack(rB),
      hold: a,
      statesAfter: statesAfter.states ?? null,
      cancelLatencyMs: typeof a.ms === "number" ? round1(a.ms - (tB - tA)) : null,
    };
  }
  // 2d：hold 活跃期间（6s hold，非 fresh 常驻宿主内并发发起）：按键 / 点击 / 拖拽类调用一律即时 false 且不打断 hold，
  //     moveTo / scrollAt 不受影响。复核意见 #1：此前该口径只写在目录注释里，未固化成断言。
  //     异步调用给 100ms 截口：若实现等待 hold 结束才返回，会得到 promise_pending 而被判定失败。
  {
    const session = `${HOLD_SESSION}-busy`;
    const pHold = host.call("holdKeyGlobalAsync", ["shift", 6000, session], { asyncCapMs: 7000, timeoutMs: 60000 });
    let settled = "pending";
    pHold.then(
      () => {
        settled = "resolved";
      },
      () => {
        settled = "rejected";
      },
    );
    // 等 hold 真正进入活跃态（key-down 在工作线程上发出）再发起期间调用；最多等 1.5s，仍不活跃则照常记录（由断言判失败）
    let holdsStart = null;
    for (let i = 0; i < 30; i += 1) {
      holdsStart = unpack(await host.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 }));
      if (holdsStart.value === true) break;
      await sleep(50);
    }
    const caretBefore = await ctx.targets.getSel(ctx.editH);
    const during = [];
    for (const act of HOLD_BUSY_REJECTED) {
      during.push({ id: act.id, method: act.method, result: await call(host, act.method, holdBusyArgs(act, ctx), HOLD_BUSY_MAX_MS, 10000) });
    }
    const unaffected = [];
    for (const act of HOLD_BUSY_UNAFFECTED) {
      unaffected.push({ id: act.id, method: act.method, result: await call(host, act.method, holdBusyArgs(act, ctx), 3000, 10000) });
    }
    const caretAfter = await ctx.targets.getSel(ctx.editH);
    const statesDuring = await runExternalInput({ kind: "states" });
    const holdsDuring = unpack(await host.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 }));
    const settledBeforeCancel = settled;
    const cancel = unpack(await host.call("cancelInputHoldsForSession", [session], { asyncCapMs: 3000, timeoutMs: 20000 }));
    const hold = unpack(await pHold);
    // 取消后的 key-up 由工作线程异步发出：等到 Shift 物理抬起再做对照调用，避免把「收尾中」误判成拒绝
    const settleT0 = Date.now();
    let statesAfter = null;
    const settleSamples = [];
    for (let i = 0; i < 20; i += 1) {
      statesAfter = (await runExternalInput({ kind: "states" })).states ?? null;
      settleSamples.push([Date.now() - settleT0, statesAfter]);
      if (Array.isArray(statesAfter) && statesAfter.every((v) => v === 0)) break;
      await sleep(150);
    }
    // 只计量「取消 → 全部键 / 鼠标态归零」的落稳耗时（不含其后的对照调用）
    const settleMs = Date.now() - settleT0;
    const control = [];
    if (Array.isArray(statesAfter) && statesAfter.every((v) => v === 0)) {
      for (const act of HOLD_BUSY_CONTROL) {
        control.push({ id: act.id, method: act.method, result: await call(host, act.method, holdBusyArgs(act, ctx), 3000, 10000) });
      }
    }
    const statesControl = (await runExternalInput({ kind: "states" })).states ?? null;
    h2.duringHold = {
      during,
      unaffected,
      caret: [caretBefore ?? null, caretAfter ?? null],
      caretUnchanged: Array.isArray(caretBefore) && Array.isArray(caretAfter) && caretAfter[0] === caretBefore[0],
      statesDuring: statesDuring.states ?? null,
      holdsStart,
      holdsDuring,
      settledBeforeCancel,
      cancel,
      hold,
      settleMs,
      settleSamples,
      statesAfter,
      control,
      statesControl,
    };
  }
  // 2e：cancelPendingInputHolds 取消全部 hold 并落下终端闩锁——只能在一次性进程里验证；
  // 并发等待活跃 hold Promise 在 cancel 后 resolve(false)，避免在后台线程退出前就读 hasActiveInputHolds
  {
    const latchHost = new WinParityHost({ label: `${host.label}-latch`, addonPath: ctx.addonPath, electronPath: ctx.electronPath, defaultTimeoutMs: 60000 });
    await latchHost.start();
    try {
      const pHold = latchHost.call("holdKeyGlobalAsync", ["shift", 6000, "w15-latch"], { asyncCapMs: 7000, timeoutMs: 60000 });
      await sleep(200);
      const holdsBefore = unpack(await latchHost.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 }));
      const pCancel = latchHost.call("cancelPendingInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 });
      const [rHold, rCancel] = await Promise.all([pHold, pCancel]);
      const holdsAfter = unpack(await latchHost.call("hasActiveInputHolds", [], { asyncCapMs: 3000, timeoutMs: 20000 }));
      const holdAfterLatch = unpack(await latchHost.call("holdKeyGlobalAsync", ["shift", 100, "w15-after"], { asyncCapMs: 5000, timeoutMs: 20000 }));
      const moveAfterLatch = unpack(await latchHost.call("moveTo", [ctx.p1.x, ctx.p1.y], { asyncCapMs: 3000, timeoutMs: 20000 }));
      const states = await runExternalInput({ kind: "states" });
      h2.cancelPending = {
        steps: [unpack(rHold), holdsBefore, unpack(rCancel), holdsAfter, holdAfterLatch, moveAfterLatch],
        statesAfter: states.states ?? null,
      };
    } finally {
      await latchHost.close().catch(() => {});
    }
  }
  return h2;
}

async function runH3(host, ctx, scene) {
  await ctx.targets.writeText(ctx.editH, "");
  const focused = await focusTarget(ctx);
  const before = (await scene()).raw;
  const result = await call(host, "typeTextGlobalAsync", [MIXED_TEXT], 90000, 120000);
  const r = await waitSceneDelta(scene, before, (d) => d.mutation >= 1, 3000);
  // 读回有界轮询：Promise 已报 {sent:500} 时最后一个 WM_CHAR 可能尚未被靶窗消息循环处理完（arm64 官方 off-vs-off 实测
  // 一次读回 499/500）。UI 落字属时序量：最多等 2000ms 逐字相等，超时仍不等才判丢字——不放宽断言，只消除读回竞态。
  const readT0 = Date.now();
  let readback = null;
  let readbackAttempts = 0;
  do {
    readback = await ctx.targets.readText(ctx.editH);
    readbackAttempts += 1;
    if (readback === MIXED_TEXT) break;
    await sleep(40);
  } while (Date.now() - readT0 <= 2000);
  return {
    focused,
    textLength: MIXED_TEXT.length,
    result,
    readback,
    readbackLength: typeof readback === "string" ? readback.length : null,
    readbackMatches: readback === MIXED_TEXT,
    readbackAttempts,
    readbackSettleMs: Date.now() - readT0,
    before: slimScene(before), after: slimScene(r.after), delta: r.delta, settleMs: r.settleMs };
}

async function runH4(host, ctx, scene) {
  await ctx.targets.writeText(ctx.editH, "x".repeat(600));
  const focused = await focusTarget(ctx);
  const h4 = { focused, cases: [] };
  const buildAssoc = async () => {
    const fg = await call(host, "getForegroundRootWindowId", [], 5000);
    const frame = await call(host, "frameWindowContext", [fg.raw], 5000);
    const sc = (await scene()).raw;
    if (typeof fg.raw !== "number" || !frame.raw?.pid || typeof sc?.producer_id !== "string") return null;
    return { assoc: buildAssociation({ foreground: fg.raw, frame: frame.raw, scene: sc, menuStart: frame.raw.process_start_time }), foreground: fg.raw, frame: slimFrame(frame.raw) };
  };
  // 始终瞄准与当前 caret 位置不同的点：仅当一次点击确实落点才切换 lastLanded，避免「错误投递」落在同一偏移上被漏检
  let lastLanded = "p1";
  const nextPoint = () => {
    const label = lastLanded === "pa" ? "pb" : "pa";
    return { label, point: ctx[label] };
  };
  // 关联参数位于第 8 参（args[7]），传 assoc 时必须补齐第 6/7 参（targetPid, targetHwnd），与官方 JS 层一致
  const clickAt = async ({ p, assoc, gated = false, method = "clickAtPointAsync" }) => {
    const selBefore = await ctx.targets.getSel(ctx.editH);
    const args = [p.point.x, p.point.y, "left", 1, ""];
    if (gated || assoc !== undefined) args.push(ctx.helperPid, ctx.rootH);
    if (assoc !== undefined) args.push(assoc);
    const result = await call(host, method, args, 8000, 60000);
    await sleep(150);
    const selAfter = await ctx.targets.getSel(ctx.editH);
    const outcome = { ...clickOutcome(result, selBefore, selAfter), selBefore, selAfter };
    if (outcome.delivered) lastLanded = p.label;
    return outcome;
  };
  const record = (id, expect, built, outcome) => h4.cases.push({ id, expect, foregroundOk: built ? built.foreground === ctx.rootH : null, outcome });
  {
    const built = await buildAssoc();
    if (!built) {
      h4.error = "association unavailable (foreground / frameWindowContext / scene)";
      return h4;
    }
    record("valid-association", "async_true", built, await clickAt({ p: nextPoint(), assoc: built.assoc }));
  }
  for (const t of TAMPERERS) {
    const built = await buildAssoc();
    record(`tamper:${t.id}`, "false_not_delivered", built, await clickAt({ p: nextPoint(), assoc: t.apply(built.assoc, ctx) }));
  }
  // 空对象 {} 缺少必需字段，官方同步返回 false；非对象（如 42）按未传关联门控处理（放行）
  record("empty-object", "sync_false", null, await clickAt({ p: nextPoint(), assoc: {} }));
  record("junk-number", "async_true", null, await clickAt({ p: nextPoint(), assoc: 42 }));
  {
    // 过期：构造关联后发生自身动作（mutation_sequence 前进）
    const built = await buildAssoc();
    await call(host, "moveTo", [ctx.p1.x, ctx.p1.y]);
    await sleep(150);
    record("stale-after-own-action", "false_not_delivered", built, await clickAt({ p: nextPoint(), assoc: built.assoc }));
  }
  {
    // 外部干扰：构造关联后发生未打标外部输入（external_input_sequence 前进）→ 拒注；重建关联后放行
    const stale = await buildAssoc();
    await runExternalInput({ kind: "mouseRel", dx: 2, dy: 0, extra: 0 });
    await sleep(200);
    record("stale-after-external-input", "false_not_delivered", stale, await clickAt({ p: nextPoint(), assoc: stale.assoc }));
    const fresh = await buildAssoc();
    record("fresh-after-external-input", "async_true", fresh, await clickAt({ p: nextPoint(), assoc: fresh.assoc }));
  }
  record("ungated-5-arg", "async_true", null, await clickAt({ p: nextPoint() }));
  record("gated-pid-hwnd-match", "async_true", null, await clickAt({ p: nextPoint(), gated: true }));
  {
    const p = nextPoint();
    const args = [p.point.x, p.point.y, "left", 1, "", ctx.helperPid + 1, ctx.rootH];
    const selBefore = await ctx.targets.getSel(ctx.editH);
    const result = await call(host, "clickAtPointAsync", args, 8000, 60000);
    await sleep(150);
    const selAfter = await ctx.targets.getSel(ctx.editH);
    const outcome = { ...clickOutcome(result, selBefore, selAfter), selBefore, selAfter };
    if (outcome.delivered) lastLanded = p.label;
    record("gated-pid-mismatch", "false_not_delivered", null, outcome);
  }
  {
    const p = nextPoint();
    const args = [p.point.x, p.point.y, "left", 1, "", ctx.helperPid, ctx.editH];
    const selBefore = await ctx.targets.getSel(ctx.editH);
    const result = await call(host, "clickAtPointAsync", args, 8000, 60000);
    await sleep(150);
    const selAfter = await ctx.targets.getSel(ctx.editH);
    const outcome = { ...clickOutcome(result, selBefore, selAfter), selBefore, selAfter };
    if (outcome.delivered) lastLanded = p.label;
    record("gated-hwnd-mismatch", "false_not_delivered", null, outcome);
  }
  {
    // 同步 clickAtPoint：5 参放行；带第 8 参有效关联 / 篡改关联与异步变体口径对照
    record("sync-ungated-5-arg", "sync_true", null, await clickAt({ p: nextPoint(), method: "clickAtPoint" }));
    const built = await buildAssoc();
    record("sync-with-association", "sync_true", built, await clickAt({ p: nextPoint(), assoc: built.assoc, method: "clickAtPoint" }));
    const builtBad = await buildAssoc();
    record("sync-with-tampered-association", "sync_false", builtBad, await clickAt({ p: nextPoint(), assoc: TAMPERERS[0].apply(builtBad.assoc, ctx), method: "clickAtPoint" }));
  }
  return h4;
}

async function runH5(host, ctx) {
  const steps = await runSeq(host, [
    { label: "keyUpGlobal(shift)", method: "keyUpGlobal", args: ["shift"] },
    { label: "keyUpGlobal(ctrl)", method: "keyUpGlobal", args: ["ctrl"] },
    { label: "keyUpGlobal(alt)", method: "keyUpGlobal", args: ["alt"] },
    { label: "mouseUp(left)", method: "mouseUp", args: ["left"] },
    { label: "mouseUp(right)", method: "mouseUp", args: ["right"] },
    { label: "mouseUp(middle)", method: "mouseUp", args: ["middle"] },
    { label: "hasActiveInputHolds", method: "hasActiveInputHolds", args: [] },
    { label: "moveTo(cursorBefore)", method: "moveTo", args: [ctx.cursorBefore.x, ctx.cursorBefore.y] },
    { label: "cursorPoint", method: "cursorPoint", args: [] },
  ]);
  const ext = await runExternalInput({ kind: "states" });
  const cursorPoint = steps[8]?.raw;
  return {
    steps,
    states: ext.states ?? null,
    cursorRestored: Boolean(cursorPoint && cursorPoint.x === ctx.cursorBefore.x && cursorPoint.y === ctx.cursorBefore.y),
    cursorPoint: cursorPoint ?? null,
    cursorBefore: ctx.cursorBefore,
  };
}

async function observeSide(side, host, ctx) {
  const out = { side, workerPid: host.workerInfo?.pid ?? null, errors: [] };
  const scene = () => call(host, "windowsOperationScene", [ctx.rootH, ctx.rootH], 5000, 60000);
  out.h1 = await runH1(host, ctx, scene);
  if (!out.h1.ready) {
    out.errors.push(`monitor_ready !== true（${JSON.stringify(out.h1.monitorReady)}）：低级钩子监控未就绪`);
    return out;
  }
  out.h2 = await runH2(host, ctx);
  out.h3 = await runH3(host, ctx, scene);
  out.h4 = await runH4(host, ctx, scene);
  if (out.h4.error) out.errors.push(out.h4.error);
  out.h5 = await runH5(host, ctx);
  return out;
}

// =============================================================================
// 对照（official vs rebuilt）与单边契约
// =============================================================================

const H1_EVENTS = Object.freeze([
  { id: "own-moveTo", kind: "own", ownDelta: 1 },
  { id: "own-pressKey(shift)", kind: "own", ownDelta: 0 },
  { id: "ext-mouseRel-unmarked", kind: "ext", min: 1 },
  { id: "ext-mouseRel-foreignTag", kind: "ext", min: 1 },
  { id: "ext-keyTap-shift-unmarked", kind: "ext", min: 1 },
  { id: "ext-mouseRel-zero-move", kind: "noop" },
  { id: "ext-setCursorPos", kind: "noop" },
]);

function judgeOwnDelta(delta, ownDelta) {
  if (!delta || COUNTER_KEYS.some((k) => typeof delta[k] !== "number")) return { ok: false, reason: "incomplete delta" };
  if (delta.mutation !== 1) return { ok: false, reason: `mutation +${delta.mutation} (expect 1)` };
  if (delta.own !== ownDelta) return { ok: false, reason: `own +${delta.own} (expect ${ownDelta})` };
  return delta.external === 0 ? { ok: true } : { ok: false, reason: `external +${delta.external} under own action` };
}

function compareH1(off, reb, single) {
  const checks = [];
  checks.push(...expectBoth("H1 windowsOperationScene(root, host).monitor_ready === true", (d) => d?.monitorReady, (v) => v === true, true)(off, reb, single));
  const eventOf = (d, id) => d?.events?.find((e) => e.id === id) ?? null;
  for (const ev of H1_EVENTS) {
    const pick = (d) => {
      const e = eventOf(d, ev.id);
      return e ? { delta: e.delta, verdict: ev.kind === "own" ? judgeOwnDelta(e.delta, ev.ownDelta) : judgeDelta(e.delta, ev.kind === "noop" ? { expectNoChange: true } : { expectExternalMin: ev.min }), ...(ev.kind === "own" ? { action: e.action?.value ?? null, actionKind: e.action?.kind ?? null } : { sent: e.ext?.sent ?? null }) } : null;
    };
    const ok = (v) => Boolean(v) && v.verdict.ok === true && (ev.kind === "own" ? v.action === true : true);
    const label =
      ev.kind === "own"
        ? `H1 自身 ${ev.id}：mutation+1 / own+${ev.ownDelta} / external 不变`
        : ev.kind === "noop"
          ? `H1 外部 ${ev.id}：不产生钩子事件，全部计数器不变`
          : `H1 外部 ${ev.id}：external ≥ ${ev.min} 且 mutation 不变`;
    checks.push(...expectBoth(label, pick, ok, ev.kind === "own" ? "mutation+1" : ev.kind === "noop" ? "all deltas 0" : `external ≥ ${ev.min}`, (d) => Boolean(eventOf(d, ev.id)))(off, reb, single));
    if (!single) checks.push(checkEqual(`H1 ${ev.id} 计数器差分双端一致（own / other_injected / unmarked 口径）`, pick(off)?.delta ?? null, pick(reb)?.delta ?? null));
  }
  if (!single) {
    checks.push(
      checkInfo(
        "H1 计数器落稳耗时 / 外部事件重试次数",
        off?.events?.map((e) => ({ id: e.id, settleMs: e.settleMs, attempt: e.attempt ?? null })),
        reb?.events?.map((e) => ({ id: e.id, settleMs: e.settleMs, attempt: e.attempt ?? null })),
      ),
    );
  }
  return checks;
}

// 去掉耗时后的口径行（kind / id / value），供双端「返回口径一致」比对（耗时时序量另记 INFO）
const stripMs = (rows) => (Array.isArray(rows) ? rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "ms"))) : null);

function compareH2(off, reb, single) {
  const checks = [];
  const c = (d) => d?.cancel ?? null;
  checks.push(...expectBoth("H2 holdKeyGlobalAsync 返回 Promise，cancelInputHoldsForSession(本会话) 后 resolve(false)", (d) => [c(d)?.hold?.kind, c(d)?.hold?.value], (v) => Array.isArray(v) && v[0] === "promise_resolved" && v[1] === false, "[promise_resolved,false]", (d) => Boolean(c(d)?.hold))(off, reb, single));
  checks.push(...expectBoth("H2 hold 期间 hasActiveInputHolds === true，cancel 后 === false", (d) => [c(d)?.holdsMid?.value, c(d)?.holdsAfter?.value], (v) => Array.isArray(v) && v[0] === true && v[1] === false, "[true,false]", (d) => Boolean(c(d)?.holdsMid))(off, reb, single));
  checks.push(...expectBoth("H2 cancelInputHoldsForSession(本会话) 返回 true", (d) => [c(d)?.cancel?.kind, c(d)?.cancel?.value], (v) => Array.isArray(v) && v[0] === "sync_return" && v[1] === true, "[sync_return,true]", (d) => Boolean(c(d)?.cancel))(off, reb, single));
  checks.push(...expectBoth("H2 取消到 resolve 的时延远小于 6000ms 自然到期（< 2000ms）", (d) => c(d)?.cancelLatencyMs, (v) => typeof v === "number" && v >= -200 && v < 2000, "-200..2000 ms", (d) => typeof c(d)?.cancelLatencyMs === "number")(off, reb, single));
  checks.push(
    ...expectBoth("H2 自然到期（600ms）：resolve(true) 且耗时 550..1500ms", (d) => [d?.naturalExpiry?.kind, d?.naturalExpiry?.value, d?.naturalExpiry?.ms], (v) => Array.isArray(v) && v[0] === "promise_resolved" && v[1] === true && v[2] >= 550 && v[2] <= 1500, "promise true, ms≈600", (d) => Boolean(d?.naturalExpiry))(off, reb, single),
  );
  const u = (d) => d?.unknownSession ?? null;
  checks.push(...expectBoth("H2 未知会话 cancel 返回 true 且不取消本会话 hold（holds 仍 true）", (d) => [u(d)?.cancelOther?.value, u(d)?.holdsDuring?.value], (v) => Array.isArray(v) && v[0] === true && v[1] === true, "[true,true]", (d) => Boolean(u(d)?.cancelOther))(off, reb, single));
  checks.push(...expectBoth("H2 hold 期间 Shift 物理按下，本会话 cancel 后全部键 / 鼠标态归零", (d) => [u(d)?.statesDuring?.[0], u(d)?.statesAfter], (v) => Array.isArray(v) && v[0] === 1 && allKeysUp(v[1]), "shift down during; all up after", (d) => Boolean(u(d)?.statesDuring))(off, reb, single));
  checks.push(...expectBoth("H2 本会话 cancel 令 hold resolve(false)", (d) => [u(d)?.hold?.kind, u(d)?.hold?.value], (v) => Array.isArray(v) && v[0] === "promise_resolved" && v[1] === false, "[promise_resolved,false]", (d) => Boolean(u(d)?.hold))(off, reb, single));
  const busy = (d) => d?.duringHold ?? null;
  const busyRows = (d, list) =>
    Array.isArray(list) ? list.map((r) => ({ id: r.id, kind: r.result?.kind ?? "no_result", value: r.result?.value === undefined ? null : jsonable(r.result?.value), ms: r.result?.ms ?? null })) : null;
  checks.push(
    ...expectBoth(
      "H2 hold 活跃期间 keyUp / keyDown / pressKey / drag 同步 false，holdKeyGlobalAsync / clickAtPointAsync 即时 Promise<false>（各 <100ms）",
      (d) => busyRows(d, busy(d)?.during),
      (v) =>
        Array.isArray(v) &&
        v.length === HOLD_BUSY_REJECTED.length &&
        v.every((row, i) => row.id === HOLD_BUSY_REJECTED[i].id && judgeHoldBusyCall(row, HOLD_BUSY_REJECTED[i].kind).ok),
      "6 × false, each <100ms",
      (d) => Array.isArray(busy(d)?.during) && busy(d).during.length === HOLD_BUSY_REJECTED.length,
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "H2 hold 活跃期间 moveTo / scrollAt 不受影响（true）",
      (d) => busyRows(d, busy(d)?.unaffected),
      (v) => Array.isArray(v) && v.length === HOLD_BUSY_UNAFFECTED.length && v.every((row, i) => row.id === HOLD_BUSY_UNAFFECTED[i].id && judgeAllowedCall(row, "sync_return").ok),
      "2 × true",
      (d) => Array.isArray(busy(d)?.unaffected) && busy(d).unaffected.length === HOLD_BUSY_UNAFFECTED.length,
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "H2 hold 未被打断：期间 Shift 物理按下、hasActiveInputHolds true、hold Promise 仍 pending、caret 未变",
      (d) => judgeHoldIntact(busy(d)),
      (v) => v?.ok === true,
      "shift down + holds true + promise pending + caret unchanged",
      (d) => Boolean(busy(d)?.holdsDuring),
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "H2 随后 cancelInputHoldsForSession 返回 true、hold resolve(false)、键 / 鼠标态归零",
      (d) => [busy(d)?.cancel?.value, busy(d)?.hold?.kind, busy(d)?.hold?.value, busy(d)?.statesAfter],
      (v) => Array.isArray(v) && v[0] === true && v[1] === "promise_resolved" && v[2] === false && allKeysUp(v[3]),
      "cancel true, hold→false, all up",
      (d) => Boolean(busy(d)?.hold),
    )(off, reb, single),
  );
  checks.push(
    ...expectBoth(
      "H2 对照：hold 取消落稳后同参调用恢复成功（pressKey / hold(100) / clickAtPointAsync / 零位移 drag → true），之后键 / 鼠标态归零",
      (d) => [busyRows(d, busy(d)?.control), busy(d)?.statesControl ?? null],
      (v) =>
        Array.isArray(v) &&
        Array.isArray(v[0]) &&
        v[0].length === HOLD_BUSY_CONTROL.length &&
        v[0].every((row, i) => row.id === HOLD_BUSY_CONTROL[i].id && judgeAllowedCall(row, HOLD_BUSY_CONTROL[i].kind).ok) &&
        allKeysUp(v[1]),
      "4 × true, all 8 key/mouse slots 0",
      (d) => Array.isArray(busy(d)?.control),
    )(off, reb, single),
  );
  if (!single) {
    checks.push(checkEqual("H2 hold 活跃期间各调用返回口径双端一致（kind / value）", stripMs(busyRows(off, busy(off)?.during)), stripMs(busyRows(reb, busy(reb)?.during))));
    checks.push(checkEqual("H2 hold 活跃期间 moveTo / scrollAt 返回口径双端一致", stripMs(busyRows(off, busy(off)?.unaffected)), stripMs(busyRows(reb, busy(reb)?.unaffected))));
    checks.push(checkEqual("H2 对照（hold 取消后同参调用）返回口径双端一致", stripMs(busyRows(off, busy(off)?.control)), stripMs(busyRows(reb, busy(reb)?.control))));
    checks.push(
      checkInfo(
        "H2 hold 活跃期间各调用耗时",
        { rejected: busy(off)?.during?.map((r) => [r.id, r.result?.ms ?? null]) ?? null, unaffected: busy(off)?.unaffected?.map((r) => [r.id, r.result?.ms ?? null]) ?? null, settleMs: busy(off)?.settleMs ?? null },
        { rejected: busy(reb)?.during?.map((r) => [r.id, r.result?.ms ?? null]) ?? null, unaffected: busy(reb)?.unaffected?.map((r) => [r.id, r.result?.ms ?? null]) ?? null, settleMs: busy(reb)?.settleMs ?? null },
      ),
    );
  }
  const p = (d) => d?.cancelPending?.steps ?? null;
  const pendingShape = (steps) =>
    Array.isArray(steps) && steps.length === 6
      ? [steps[0].kind, steps[0].value, steps[1].value, steps[2].value, steps[3].value, steps[4].kind, steps[4].value, steps[5].value]
      : null;
  checks.push(
    ...expectBoth(
      "H2 cancelPendingInputHolds（一次性进程）：取消全部 hold 并落下终端闩锁",
      (d) => pendingShape(p(d)),
      (v) => same(v, ["promise_resolved", false, true, true, false, "promise_resolved", false, false]),
      "[hold→false, holds true, cancel true, holds false, holdAfter→false, moveTo→false]",
      (d) => Array.isArray(p(d)),
    )(off, reb, single),
  );
  checks.push(...expectBoth("H2 cancelPendingInputHolds 后 GetAsyncKeyState 全 0", (d) => d?.cancelPending?.statesAfter, (v) => allKeysUp(v), "all up")(off, reb, single));
  if (!single) {
    checks.push(checkEqual("H2 cancelPendingInputHolds 序列逐步返回双端一致", p(off)?.map((s) => [s.kind, s.value ?? null]) ?? null, p(reb)?.map((s) => [s.kind, s.value ?? null]) ?? null));
    checks.push(checkInfo("H2 取消时延 / 自然到期耗时", { cancelLatencyMs: c(off)?.cancelLatencyMs, naturalMs: off?.naturalExpiry?.ms }, { cancelLatencyMs: c(reb)?.cancelLatencyMs, naturalMs: reb?.naturalExpiry?.ms }));
  }
  return checks;
}

function compareH3(off, reb, single) {
  const checks = [];
  const ready = (d) => Boolean(d?.focused) && d?.result?.kind !== undefined;
  checks.push(...expectBoth("H3 靶窗置前（前台根窗 = 合成靶窗）", (d) => d?.focused, (v) => v === true, true)(off, reb, single));
  checks.push(...expectBoth("H3 typeTextGlobalAsync(500 字符中英混排) → {ok:true, sent:500, total:500}", (d) => [d?.result?.kind, d?.result?.value?.ok, d?.result?.value?.sent, d?.result?.value?.total], (v) => Array.isArray(v) && v[0] === "promise_resolved" && v[1] === true && v[2] === 500 && v[3] === 500, "[promise_resolved, true, 500, 500]", ready)(off, reb, single));
  checks.push(...expectBoth("H3 靶窗 Edit 读回与输入逐字一致（500 字符）", (d) => d?.readbackMatches, (v) => v === true, true, ready)(off, reb, single));
  checks.push(...expectBoth("H3 打字期间计数器：mutation ≥ 1 且 external 不变", (d) => d?.delta, (v) => Boolean(v) && typeof v.mutation === "number" && v.mutation >= 1 && v.external === 0, "mutation ≥ 1, external +0", ready)(off, reb, single));
  if (!single) {
    checks.push(checkEqual("H3 typeTextGlobalAsync 返回结构双端一致", off?.result?.value ?? null, reb?.result?.value ?? null));
    checks.push(checkEqual("H3 靶窗读回文本双端 0 DIFF", off?.readback ?? null, reb?.readback ?? null));
    checks.push(checkEqual("H3 打字期间计数器差分双端一致", off?.delta ?? null, reb?.delta ?? null));
    checks.push(checkInfo("H3 打字耗时 / 每字符均摊", { ms: off?.result?.ms, perCharMs: round1((off?.result?.ms ?? 0) / 500) }, { ms: reb?.result?.ms, perCharMs: round1((reb?.result?.ms ?? 0) / 500) }));
    checks.push(checkInfo("H3 读回落稳（尝试次数 / 耗时，时序量仅记录）", { attempts: off?.readbackAttempts ?? null, ms: off?.readbackSettleMs ?? null }, { attempts: reb?.readbackAttempts ?? null, ms: reb?.readbackSettleMs ?? null }));
  }
  return checks;
}

const H4_EXPECT = Object.freeze([
  ["valid-association", "async_true"],
  ...TAMPERERS.map((t) => [`tamper:${t.id}`, "false_not_delivered"]),
  ["empty-object", "sync_false"],
  ["junk-number", "async_true"],
  ["stale-after-own-action", "false_not_delivered"],
  ["stale-after-external-input", "false_not_delivered"],
  ["fresh-after-external-input", "async_true"],
  ["ungated-5-arg", "async_true"],
  ["gated-pid-hwnd-match", "async_true"],
  ["gated-pid-mismatch", "false_not_delivered"],
  ["gated-hwnd-mismatch", "false_not_delivered"],
  ["sync-ungated-5-arg", "sync_true"],
  ["sync-with-association", "sync_true"],
  ["sync-with-tampered-association", "sync_false"],
]);

function judgeClickRobust(outcome, expect) {
  if (expect === "false_not_delivered") {
    return outcome && (outcome.kind === "sync_return" || outcome.kind === "promise_resolved") && outcome.value === false && outcome.delivered === false
      ? { ok: true }
      : { ok: false, reason: `kind=${outcome?.kind} value=${outcome?.value} delivered=${outcome?.delivered}` };
  }
  return judgeClick(outcome, expect);
}

function compareH4(off, reb, single) {
  const checks = [];
  const caseOf = (d, id) => d?.cases?.find((c) => c.id === id) ?? null;
  checks.push(...expectBoth("H4 靶窗置前（前台根窗 = 合成靶窗）", (d) => d?.focused, (v) => v === true, true)(off, reb, single));
  for (const [id, expect] of H4_EXPECT) {
    const pick = (d) => {
      const c = caseOf(d, id);
      return c ? { kind: c.outcome?.kind ?? "no_result", value: c.outcome?.value ?? null, delivered: c.outcome?.delivered ?? null, verdict: judgeClickRobust(c.outcome, expect) } : null;
    };
    checks.push(...expectBoth(`H4 ${id} → ${expect}`, pick, (v) => Boolean(v) && v.verdict.ok === true, expect, (d) => Boolean(caseOf(d, id)))(off, reb, single));
    if (!single) checks.push(checkEqual(`H4 ${id} 返回口径双端一致（kind / value / delivered）`, pick(off) && { kind: pick(off).kind, value: pick(off).value, delivered: pick(off).delivered }, pick(reb) && { kind: pick(reb).kind, value: pick(reb).value, delivered: pick(reb).delivered }));
  }
  if (!single) {
    checks.push(
      checkInfo(
        "H4 各用例 caret 落点（selBefore → selAfter）",
        off?.cases?.map((c) => ({ id: c.id, sel: [c.outcome?.selBefore?.[0] ?? null, c.outcome?.selAfter?.[0] ?? null] })),
        reb?.cases?.map((c) => ({ id: c.id, sel: [c.outcome?.selBefore?.[0] ?? null, c.outcome?.selAfter?.[0] ?? null] })),
      ),
    );
  }
  return checks;
}

function compareH5(off, reb, single) {
  const checks = [];
  const pick = (d) => d?.steps ?? null;
  const shape = (steps) =>
    Array.isArray(steps) && steps.length === 9 ? steps.slice(0, 7).map((s) => [s.kind, s.value ?? null]) : null;
  checks.push(...expectBoth("H5 释放 Shift / Ctrl / Alt 与左 / 右 / 中键均返回 true，hasActiveInputHolds === false", (d) => shape(pick(d)), (v) => same(v, [["sync_return", true], ["sync_return", true], ["sync_return", true], ["sync_return", true], ["sync_return", true], ["sync_return", true], ["sync_return", false]]), "6 × true + holds false", (d) => Array.isArray(pick(d)) && pick(d).length === 9)(off, reb, single));
  checks.push(...expectBoth("H5 释放后 GetAsyncKeyState（Shift/Ctrl/Alt/LWin/RWin/L/R/M）全 0", (d) => d?.states, (v) => allKeysUp(v), "all up")(off, reb, single));
  checks.push(...expectBoth("H5 光标归位（cursorPoint === 起始位置）", (d) => d?.cursorRestored, (v) => v === true, true, (d) => Boolean(d?.cursorPoint))(off, reb, single));
  if (!single) checks.push(checkEqual("H5 释放序列逐步返回双端一致", shape(pick(off)), shape(pick(reb))));
  return checks;
}

// =============================================================================
// CLI / 自测 / 主流程
// =============================================================================

function parseCliArgs(argv) {
  const opts = { orig: undefined, rebuilt: undefined, electron: undefined, out: undefined, only: undefined, opTimeoutMs: 120000, selftest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--orig") opts.orig = argv[++i];
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--only") opts.only = argv[++i];
    else if (a === "--op-timeout-ms") opts.opTimeoutMs = Number(argv[++i]);
    else if (a === "--selftest") opts.selftest = true;
    else if (a === "-h" || a === "--help") {
      console.log("用法: probe-win-input-hook-association.mjs --orig <官方.node> --rebuilt <我方.node> --electron <ZCode.exe> --out <report.json> [--only <regex>] [--op-timeout-ms 120000] | --selftest");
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
  const text = buildMixedText(500);
  assert(text.length === 500 && /[\u4e00-\u9fff]/.test(text) && /[A-Za-z]/.test(text) && [...text].every((ch) => ch.charCodeAt(0) > 0x1f && ch.charCodeAt(0) !== 0x7f), "buildMixedText yields 500 BMP characters with CJK + Latin and no control characters");
  const scene = (m, e, own, other, unmarked, tag) => ({ mutation_sequence: m, external_input_sequence: e, input_monitor_counters: { own, other_injected: other, unmarked, truncated_tag: tag } });
  const d = deltaOf(scene(3, 7, 1, 2, 0, 0), scene(4, 8, 1, 3, 0, 0));
  assert(same(d, { mutation: 1, external: 1, own: 0, other_injected: 1, unmarked: 0, truncated_tag: 0 }), "deltaOf subtracts every counter");
  assert(deltaOf(scene(1, 1), scene(2, 2)).own === null, "deltaOf reports null for missing counters");
  const ext = { ...d, mutation: 0, own: 0 };
  assert(judgeDelta(ext, { expectExternalMin: 1 }).ok && !judgeDelta(ext, { expectNoChange: true }).ok, "judgeDelta accepts external input and rejects it as a no-op");
  assert(!judgeDelta({ ...d, mutation: 1 }, { expectExternalMin: 1 }).ok, "judgeDelta rejects mutation under external input");
  assert(judgeDelta({ ...d, mutation: 0, external: 0, own: 0, other_injected: 0 }, { expectNoChange: true }).ok, "judgeDelta accepts an all-zero delta as no-op");
  assert(judgeOwnDelta({ ...d, mutation: 1, external: 0, own: 1 }, 1).ok && !judgeOwnDelta({ ...d, mutation: 1, external: 0, own: 1 }, 0).ok, "judgeOwnDelta separates mouse (own+1) from keyboard (own+0) own actions");
  const assoc = buildAssociation({ foreground: 11, frame: { pid: 22, tid: 33, process_start_time: "44" }, scene: { producer_id: "22:55", mutation_sequence: 6, external_input_sequence: 7 }, menuStart: "44" });
  assert(same(Object.keys(assoc), [...ASSOCIATION_KEYS]) && assoc.host_window_id === 11 && assoc.menu_start === "44" && assoc.external_input_sequence === 7, "buildAssociation matches the official JS layer key order");
  const tamperOk = TAMPERERS.every((t) => {
    const out = t.apply(assoc, { editH: 99 });
    const changed = ASSOCIATION_KEYS.filter((k) => out[k] !== assoc[k]);
    return changed.length === 1;
  });
  assert(tamperOk && TAMPERERS.length === 8, "every tamperer changes exactly one association field");
  const o1 = clickOutcome({ kind: "promise_resolved", value: true }, [5, 5], [30, 30]);
  const o2 = clickOutcome({ kind: "sync_return", value: false }, [30, 30], [30, 30]);
  assert(o1.delivered === true && o2.delivered === false && judgeClick(o1, "async_true").ok && judgeClick(o2, "sync_false").ok, "clickOutcome / judgeClick classify delivered and rejected clicks");
  assert(!judgeClick(o1, "async_false").ok && !judgeClick({ ...o2, kind: "sync_return", value: false, delivered: true }, "sync_false").ok, "judgeClick rejects mismatched kind / delivery");
  assert(judgeClickRobust({ kind: "sync_return", value: false, delivered: false }, "false_not_delivered").ok && judgeClickRobust({ kind: "promise_resolved", value: false, delivered: false }, "false_not_delivered").ok, "judgeClickRobust accepts both sync and async rejections");
  assert(allKeysUp([0, 0, 0, 0, 0, 0, 0, 0]) && !allKeysUp([1, 0, 0, 0, 0, 0, 0, 0]) && !allKeysUp(null), "allKeysUp validates the 8-slot GetAsyncKeyState vector");
  assert(H4_EXPECT.length === 21 && new Set(H4_EXPECT.map(([id]) => id)).size === 21, "H4 expectation table has 21 unique cases");
  // hold 活跃期间口径：同步 false / 即时 Promise<false>（<100ms），等待 hold 才返回的 promise_pending 判失败
  {
    const ctx = { pa: { x: 300, y: 320 }, p1: { x: 260, y: 280 } };
    const rows = HOLD_BUSY_REJECTED.map((act) => ({ id: act.id, args: holdBusyArgs(act, ctx) }));
    assert(
      rows.find((r) => r.id === "clickAtPointAsync(5-arg)").args.join(",") === "300,320,left,1," &&
        rows.find((r) => r.id === "drag(zero-distance)").args.length === 5 &&
        rows.find((r) => r.id === "drag(zero-distance)").args.join(",") === "300,320,300,320,left" &&
        rows.find((r) => r.id === "holdKeyGlobalAsync(shift,100)").args.join(",") === "shift,100" &&
        rows.find((r) => r.id === "pressKeyGlobal(shift)").args.join(",") === "shift" &&
        holdBusyArgs(HOLD_BUSY_UNAFFECTED[0], ctx).join(",") === "260,280" &&
        holdBusyArgs(HOLD_BUSY_UNAFFECTED[1], ctx).join(",") === "260,280,1,down" &&
        HOLD_BUSY_CONTROL.every((c) => HOLD_BUSY_REJECTED.some((r) => r.method === c.method && r.id === c.id)),
      "holdBusyArgs expands point prefixes for click / drag / scrollAt; control calls mirror rejected calls",
    );
    assert(
      judgeHoldBusyCall({ kind: "sync_return", value: false, ms: 0.4 }, "sync_return").ok &&
        judgeHoldBusyCall({ kind: "promise_resolved", value: false, ms: 1.2 }, "promise_resolved").ok &&
        !judgeHoldBusyCall({ kind: "promise_pending", value: ["pending"], ms: 100 }, "promise_resolved").ok &&
        !judgeHoldBusyCall({ kind: "promise_resolved", value: false, ms: 100 }, "promise_resolved").ok &&
        !judgeHoldBusyCall({ kind: "sync_return", value: true, ms: 0.2 }, "sync_return").ok &&
        !judgeHoldBusyCall({ kind: "sync_throw", ms: 0.2 }, "sync_return").ok &&
        !judgeHoldBusyCall({ kind: "sync_return", value: false }, "sync_return").ok &&
        !judgeHoldBusyCall({ kind: "promise_resolved", value: true, ms: 1 }, "promise_resolved").ok &&
        !judgeHoldBusyCall({ kind: "promise_resolved", value: undefined, ms: 1 }, "promise_resolved").ok &&
        judgeAllowedCall({ kind: "sync_return", value: true }, "sync_return").ok &&
        judgeAllowedCall({ kind: "promise_resolved", value: true }, "promise_resolved").ok &&
        !judgeAllowedCall({ kind: "promise_resolved", value: false }, "promise_resolved").ok &&
        !judgeAllowedCall({ kind: "promise_pending", value: ["pending"] }, "promise_resolved").ok &&
        !judgeAllowedCall(null, "sync_return").ok,
      "judgeHoldBusyCall accepts only immediate false and rejects pending / slow / true / thrown / untimed",
    );
    const intact = { statesDuring: [1, 0, 0, 0, 0, 0, 0, 0], holdsDuring: { value: true }, settledBeforeCancel: "pending", caretUnchanged: true };
    assert(judgeHoldIntact({ ...intact, settledBeforeCancel: null }).ok, "judgeHoldIntact treats a null settle marker as still pending");
    assert(judgeHoldIntact(intact).ok && !judgeHoldIntact({ ...intact, statesDuring: [0, 0, 0, 0, 0, 0, 0, 0] }).ok && !judgeHoldIntact({ ...intact, settledBeforeCancel: "resolved" }).ok && !judgeHoldIntact({ ...intact, caretUnchanged: false }).ok && !judgeHoldIntact(null).ok, "judgeHoldIntact detects released key / early settle / caret move");
  }
  const sum = summarizeChecks([{ status: "PASS" }, { status: "INFO" }, { status: "FAIL" }]);
  assert(sum.checksTotal === 2 && sum.checksPass === 1 && sum.checksFail === 1 && sum.info === 1, "summarizeChecks counts only hard checks");
  console.log("SELFTEST OK");
}

function scenarioRows(observations, single, only) {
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
    { id: "H1-low-level-hook-counters", title: "低级钩子监控：monitor_ready / 自身动作 mutation 递增 / 外部 SendInput external 递增与 other_injected·unmarked 口径", pick: (o) => o?.h1, compare: compareH1 },
    { id: "H2-hold-cancel", title: "holdKeyGlobalAsync 取消：cancelInputHoldsForSession 快速 resolve(false) / 自然到期 / cancelPendingInputHolds 终端闩锁", pick: (o) => o?.h2, compare: compareH2 },
    { id: "H3-type-text-writeback", title: "500 字符中英混排 typeTextGlobalAsync 真实写回与靶窗读回", pick: (o) => o?.h3, compare: compareH3 },
    { id: "H4-click-association-gate", title: "clickAtPointAsync 第 8 参操作关联门控：放行 / 篡改 / 过期 / 外部干扰 fail-closed", pick: (o) => o?.h4, compare: compareH4 },
    { id: "H5-release-and-residue", title: "释放全部按键 / 鼠标态，hasActiveInputHolds false，GetAsyncKeyState 全 0，光标归位", pick: (o) => o?.h5, compare: compareH5 },
  ];
  const rows = [];
  // --only 只筛报告中的场景（观测仍全量执行，保证 H2–H5 的前置状态一致）
  for (const def of defs) {
    if (only && !only.test(def.id)) continue;
    let checks = [];
    let status;
    let reason = "";
    if (reb?.setupFailed || off?.setupFailed) {
      status = "SETUP_FAILED";
      reason = reb?.setupFailed ?? off?.setupFailed ?? "unknown";
    } else {
      try {
        checks = def.compare(off ? def.pick(off) : null, def.pick(reb), single);
      } catch (err) {
        checks = [{ id: "compare", kind: "equal", status: "FAIL", side: "both", reason: String(err?.stack ?? err).slice(0, 600) }];
      }
      const hard = checks.filter((c) => c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
      const executed = checks.filter((c) => c.status === "PASS" || c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION");
      status = hard.length > 0 ? "FAIL" : executed.length > 0 ? "PASS" : "SKIPPED";
      reason = hard[0]?.id ?? "";
    }
    rows.push({ id: def.id, title: def.title, status, reason, checks });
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
  const targets = new WinTargetHelper();
  const notes = [];
  let fixtureError = null;
  let cleanupReport = {};
  const observations = {};
  const only = opts.only ? new RegExp(opts.only, "i") : null;
  let ctx = null;
  let cursorBefore = null;
  let H = null;

  try {
    await tool.start();
    await dismissNags(tool);
    const start = await runExternalInput({ kind: "states" });
    if (!Array.isArray(start.cursor)) throw new Error(`无法读取光标位置（需要交互桌面 Session 1）: ${JSON.stringify(start).slice(0, 200)}`);
    cursorBefore = { x: start.cursor[0], y: start.cursor[1] };
    await targets.start();
    const created = await targets.create(WINDOW_SPECS);
    H = targets.hwnds(created);
    await sleep(300);
    const editDesc = (await targets.describe([H.edit]))[0] ?? null;
    if (!editDesc || !Array.isArray(editDesc.rect)) throw new Error(`合成靶窗编辑区不可用: ${JSON.stringify(created).slice(0, 300)}`);
    const [ex, ey] = editDesc.rect;
    ctx = {
      rootH: H.target,
      editH: H.edit,
      helperPid: targets.info.pid,
      // pa / pb / p1 落在 600 字符多行 Edit 的三处明显不同行与列，保证每次真实落点都能令 caret 偏移变化
      pa: { x: ex + 40, y: ey + 24 },
      pb: { x: ex + Math.min(260, Math.max(120, editDesc.rect[2] - 80)), y: ey + 70 },
      p1: { x: ex + Math.min(340, Math.max(160, editDesc.rect[2] - 60)), y: ey + 110 },
      targets,
      tool,
      cursorBefore,
      electronPath,
    };
    const sidesDef = [];
    if (mode === "diff") sidesDef.push({ side: "official", addon: origPath });
    sidesDef.push({ side: "rebuilt", addon: rebuiltPath });
    // 两侧严格串行：一侧的宿主（含其低级钩子）退出后再起另一侧，避免互相观测对方注入的输入
    for (const def of sidesDef) {
      const host = new WinParityHost({ label: def.side, addonPath: def.addon, electronPath, defaultTimeoutMs: opts.opTimeoutMs });
      await host.start();
      const t0 = Date.now();
      let value;
      try {
        value = await observeSide(def.side, host, { ...ctx, addonPath: def.addon });
      } catch (err) {
        value = { side: def.side, error: `probe threw: ${String(err?.stack ?? err).slice(0, 800)}` };
      }
      value.ms = Date.now() - t0;
      value.hostExit = await closeHost(host);
      observations[def.side] = value;
    }
  } catch (err) {
    fixtureError = String(err?.stack ?? err).slice(0, 800);
    notes.push(`setup/run failed: ${fixtureError}`);
  } finally {
    cleanupReport = {};
    try {
      if (H) cleanupReport.targets = await targets.destroy(["edit", "target"]).then((r) => JSON.stringify(r).slice(0, 200));
    } catch (err) {
      cleanupReport.targets = `error:${String(err?.message ?? err).slice(0, 160)}`;
    }
    cleanupReport.helper = await targets
      .close()
      .then((r) => `closed(exit=${r ?? "n/a"})`)
      .catch((e) => `error:${String(e?.message ?? e).slice(0, 160)}`);
    try {
      const ext = await runExternalInput({ kind: "states" });
      cleanupReport.keysAfter = ext.states ?? null;
      cleanupReport.cursorAfter = ext.cursor ?? null;
    } catch (err) {
      cleanupReport.keysAfter = `error:${String(err?.message ?? err).slice(0, 160)}`;
    }
    try {
      await dismissNags(tool).catch(() => {});
      await sleep(600);
      const after = await tool.facts();
      const isProbeWindow = (w) => String(w.cls ?? "").startsWith("DroraProbeW15") || String(w.title ?? "").startsWith("W15Probe");
      cleanupReport.residue = { probeWindows: after.windows.filter(isProbeWindow).map((w) => ({ h: w.h, pid: w.pid, cls: w.cls, title: w.title })) };
    } catch (err) {
      cleanupReport.residue = { error: String(err?.message ?? err).slice(0, 200) };
    }
    await tool.close().catch(() => {});
  }

  const residue = cleanupReport?.residue ?? {};
  const residueCount = residue.probeWindows?.length ?? 0;
  const keysUp = allKeysUp(cleanupReport.keysAfter);
  // 光标归位判定用同一把尺子：runH5 的 cursorPoint 来自原生 addon（物理像素），cleanup 读数已开启 Per-Monitor V2 DPI 感知，二者同量纲
  const cursorOk = Boolean(
    cursorBefore &&
      Array.isArray(cleanupReport.cursorAfter) &&
      typeof cursorBefore.x === "number" &&
      Math.abs(cleanupReport.cursorAfter[0] - cursorBefore.x) <= 2 &&
      Math.abs(cleanupReport.cursorAfter[1] - cursorBefore.y) <= 2,
  );
  const cleanupStatus = fixtureError ? "SKIPPED" : residue.error || residueCount > 0 || !keysUp || !cursorOk ? "FAIL" : "PASS";
  const rows = fixtureError ? [] : scenarioRows(observations, mode === "single", only);
  rows.push({
    id: "H5-zero-residue",
    title: "零残留：合成靶窗销毁、桌面无 W15 探针窗口、全部按键 / 鼠标态释放、光标归位",
    status: cleanupStatus,
    reason: cleanupStatus === "FAIL" ? `residue=${residueCount} keysUp=${keysUp} cursorOk=${cursorOk}` : "",
    checks: [
      {
        id: "零残留：桌面无 DroraProbeW15 / W15Probe 窗口，GetAsyncKeyState 全 0，光标归位",
        kind: "expect",
        status: cleanupStatus,
        side: "both",
        official: null,
        rebuilt: { probeWindows: residue.probeWindows ?? null, keysAfter: cleanupReport.keysAfter ?? null, cursorAfter: cleanupReport.cursorAfter ?? null, cursorBefore },
        expected: "probeWindows=[], keys all up, cursor restored",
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
    environment: { driver: { pid: process.pid, arch: process.arch, node: process.versions.node, electron: process.versions.electron ?? null }, textLength: MIXED_TEXT.length, foreignTag: FOREIGN_TAG_DEC, notes },
    summary,
    scenarios: rows,
    observations,
  };
  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(`\n=== W15 ${PROBE} (${mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  for (const r of rows) {
    console.log(`${r.status.padEnd(12)} ${r.id}`);
    for (const c of r.checks ?? []) {
      if (c.status === "FAIL" || c.status === "OFFICIAL_BASELINE_VIOLATION") {
        const tag = c.status === "OFFICIAL_BASELINE_VIOLATION" ? "OFFICIAL≠" : "FAIL     ";
        console.log(`  ${tag} [${c.side}] ${c.id} :: official=${JSON.stringify(c.official)?.slice(0, 220)} rebuilt=${JSON.stringify(c.rebuilt)?.slice(0, 220)}`);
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
  if (opts.selftest) {
    selftest();
  } else {
    runMain(opts).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  }
}
