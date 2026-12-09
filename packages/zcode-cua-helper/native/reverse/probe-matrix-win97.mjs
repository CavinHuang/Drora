#!/usr/bin/env node
/**
 * Windows CUA 原生插件 97 导出全量逐函数行为对照矩阵（probe-matrix-win97.mjs）。
 *
 * 依托 parity/win-parity-engine.mjs（双独立 ELECTRON_RUN_AS_NODE=1 隔离宿主进程），
 * 覆盖 tools/ax-native-expected-win.txt 中的全部 97 个导出函数：
 *   - --mode=diff --orig <官方.node> --rebuilt <我方.node>：
 *       在两个完全隔离的 Electron 进程中分别驱动官方与我方 addon，逐函数比对同步/异步
 *       返回形态、参数校验 TypeError 逐字文案、返回值结构/错误码，输出逐函数 JSON 与
 *       人类可读对照表（标注每个函数所属里程碑 W10–W16，方便每批验收追踪 DIFF 收敛到 0）。
 *   - --mode=single --rebuilt <我方.node>：
 *       无官方参照时（如托管 ARM64 CI），对全部 97 个导出执行单边契约断言与返回形态校验。
 *
 * 用法：
 *   node probe-matrix-win97.mjs --mode=diff --orig <official.node> --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>] [--filter <regex>] [--milestone W11] [--require-full-coverage] [--no-fail]
 *   node probe-matrix-win97.mjs --mode=single --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>]
 *   node probe-matrix-win97.mjs --check-catalog   # 离线校验 97 函数清单与 ax-native-expected-win.txt 一致性
 *   --fixture-notepad-pid <pid> # 专用桌面当前运行的记事本夹具；启用 W10 前台切换与应用启动
 *
 * W11 E2E 深度探针口径（自 W11 起每个函数都有「同一台真机、同一会话、同时调用官方与我方并逐值比对」的真实调用）：
 *   - 用例可写成 steps 多步状态序列（同一隔离进程内），{$step,$path} 引用前序返回值（如 elementAtPoint → readElement）；
 *   - {$dyn} 动态实参（self pid / explorer pid / 前台窗口 pid / ApplicationFrameHost pid / 最小化窗口 pid /
 *     任务栏·资源管理器窗口采样点）在隔离宿主进程内、调用发生的那一刻解析，两侧各取各的「同一桌面、同一进程态」
 *     事实值；当前会话态不可得（如无 ApplicationFrameHost.exe、Session 0 无前台窗口）时两侧同跳过记 SKIPPED
 *     （match=null、skipped=true，不计入 MATCH 也不计入 DIFF），一侧跳过一侧执行记 DIFF；
 *   - 比较一律类型保真：默认口径 = 顶层键集逐键比对 + 逐值精确；exactKeys 列出的键逐字精确、其余键只比类型；
 *     volatileKeys 列出的键只比类型标签（各宿主分配的代数、计数器等，但 null 与 "" 仍判不等）；
 *   - consistency（同一侧连续两次调用结果必须相同）、invariants（同一侧多步之间的不变量）与 census（采样得到的
 *     role 词表两侧集合相等）是跨步骤判据，用于暴露「单次返回相同但状态机不同」的差异；
 *   - 报告里每个用例保存各步的两侧观测（steps[].observations）；实际掩码及依据记录在 steps[].masks。
 *
 * W15/W16 深度用例口径（官方 4.0.0 x64 + arm64 真机实证）：
 *   - W15：参数校验矩阵 + 状态转移（hold 被 cancelInputHoldsForSession 取消、自然到期、cancelPendingInputHolds 终端闩锁），
 *     真实输入只落记事本安全点或仅按放 Shift，用完即还原；闩锁用例必须 fresh；
 *   - W16：16 导出完整参数校验矩阵（未就绪态）+ 就绪态状态机（fresh + ZCODE_CUA_CURSOR_OVERLAY=always）；
 *     像素级与截图采集极性见 probe-win-ghost-render.mjs，输入钩子与操作关联见 probe-win-input-hook-association.mjs。
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  WinParityEngine,
  compareCallResults,
  summarizeCallResult,
  resolveElectronHost,
  deserValue,
  isPassthroughArg,
} from "./parity/win-parity-engine.mjs";
import {
  WinDesktopTool,
  pickLiveFact,
  pathValue,
  WS_EX,
} from "./probe-win-capture-composite.mjs";

import { boundEvidence, maskRecorder, observation, shortNote, win97Coverage, WIN97_EVIDENCE_LIMITS } from "./win97-observations.mjs";
import { NOTEPAD_AUMID, STRICT_READ_EXPECTS, W10_FIXTURE_CASES } from "./win97-w10-cases.mjs";

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXPECTED_WIN_PATH = path.resolve(SELF_DIR, "../../tools/ax-native-expected-win.txt");

// 两侧用同一份桌面夹具，窗口身份、几何、焦点与目标进程启动时间必须逐值相等。
const VOLATILE_WINDOW_KEYS = new Set([
  "producer_id", // 隔离宿主各有自己的 producer 标识。
  "window_generation", // 窗口代数由对应宿主独立分配。
]);
const VOLATILE_SCENE_KEYS = new Set([
  ...VOLATILE_WINDOW_KEYS,
  "mutation_sequence",
  "external_input_sequence",
  "input_monitor_counters",
]);

// ghostState 里随时刻漂移的键（官方 4.0.0 光标组 11 键：x / y 落位后才出现且落位动画期间为小数插值；
// 三种 alpha 与 animating 随动画变化；displayGeneration 随显示拓扑变化）。
// W16 升级：移除官方二进制中不存在的 occlusionUncertainMisses / screenIdx。
const VOLATILE_GHOST_KEYS = new Set([
  "x",
  "y",
  "displayGeneration",
  "idleAlpha",
  "occlusionAlpha",
  "feedbackAlpha",
]);

// -----------------------------------------------------------------------------
// W11 E2E 深度探针公共件
// -----------------------------------------------------------------------------

// UIA 元素也比较窗口归属和值；仅指针形态 ref 的地址与进程内代数在引擎中归一。
const ELEMENT_COMPARE = { normalizeDynamicStrings: true };
// winAxElementFromToken：仅 element 指针（两侧各自进程内的地址）只比类型；ok、reason 等其余键与键集全部精确比对。
// 不能写 exactKeys:["ok"]——exactKeys 的语义是「不在列表里的顶层键全部降为只比类型」，会把
// reason:"token_unknown" vs reason:"别的错误码" 脱敏成同类型而静默判等（复核实测）。
const TOKEN_COMPARE = { volatileKeys: new Set(["element"]) };
const CAPTURE_COMPARE = {
  volatileKeys: VOLATILE_WINDOW_KEYS,
  ...ELEMENT_COMPARE,
};

// {$dyn} 进程内动态实参（在隔离宿主内、调用发生的那一刻解析；定义见 parity/win-parity-engine.mjs 1b 节）
const DYN = {
  selfPid: { $dyn: "self_pid" },
  explorerPid: { $dyn: "pid_of", image: "explorer.exe" },
  frameHostPid: { $dyn: "pid_of", image: "ApplicationFrameHost.exe" },
  fgPid: { $dyn: "fg_pid" },
  minimizedPid: { $dyn: "minimized_pid" },
};
const pt = (at, index) => [
  { $dyn: "point", at, axis: "x", index },
  { $dyn: "point", at, axis: "y", index },
];
const refOf = (step) => ({ $step: step, $path: "ref" });
const handleOf = (step) => ({ $step: step, $path: "element" });

// 任务栏逐点扫描：1/48 屏宽一个点，覆盖居中的「开始 / 搜索 / 任务视图 / 小组件」簇、空任务栏区与系统托盘
const TASKBAR_SWEEP_POINTS = 24;
// 资源管理器窗口网格：7 列 × 8 行（逻辑 y 10..150），覆盖标签栏 / 地址栏 / 命令栏（AppBar）/ 导航窗格与内容区顶部
const EXPLORER_GRID_POINTS = 56;
// 桌面图标区（左上角）固定网格：首个图标（回收站）在 100% 与 200% 缩放下都落在 (40..340, 40..340) 物理像素内
const DESKTOP_ICON_GRID = [];
for (const y of [40, 100, 160, 220, 280, 340]) {
  for (const x of [40, 100, 160, 220, 280, 340]) DESKTOP_ICON_GRID.push([x, y]);
}

const isBool = (v) => typeof v === "boolean";
const isElementOrNull = (v) =>
  v === null || (Boolean(v) && typeof v === "object" && typeof v.ref === "string" && typeof v.role === "string");
const isAppEntryOrNull = (v) =>
  v === null || (Boolean(v) && typeof v === "object" && typeof v.bundle_id === "string");
const isSnapshotOrNull = (v) =>
  v === null || (Boolean(v) && typeof v === "object" && Array.isArray(v.elements) && v.window);
// winAxElementRelease 的单边契约：返回布尔值（非 BigInt 实参 / 0n / 已配对释放的句柄均不得抛错）
const EXPECT_BOOL = { kind: "sync_return", check: isBool };

// 同一元素在两次返回里的指针 / 代数必须稳定：用于 fromToken(realRef) 两次返回同一 BigInt 之类的不变量
const bigintAt = (values, step, path) => {
  let cur = values[step];
  for (const seg of String(path).split(".")) {
    if (cur == null) return null;
    cur = cur[seg];
  }
  return typeof cur === "bigint" ? cur : null;
};
const INV_TOKEN_STABLE = {
  label: "fromToken(sameRef).element stable",
  check: (values) => {
    const a = bigintAt(values, 1, "element");
    const b = bigintAt(values, 2, "element");
    return a !== null && a === b;
  },
};

// -----------------------------------------------------------------------------
// W12 / W13 E2E 深度探针公共件（真实桌面窗口/主屏坐标动态注入 + PNG / ProbeWindow / 剪贴板不变量）
// -----------------------------------------------------------------------------

const PROBE_WINDOW_REQUIRED_KEYS = [
  "acceptsLeftMouseDown",
  "bounds",
  "layer",
  "onScreen",
  "ownerActive",
  "ownerBundleId",
  "ownerName",
  "ownerPid",
  "title",
  "windowId",
];

function isPngBytes(v) {
  let u8 = null;
  if (v instanceof Uint8Array) u8 = v;
  else if (ArrayBuffer.isView(v)) u8 = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  else if (typeof v === "string" && v.length >= 16) u8 = new Uint8Array(Buffer.from(v, "base64"));
  return Boolean(
    u8 &&
      u8.length >= 24 &&
      u8[0] === 0x89 &&
      u8[1] === 0x50 &&
      u8[2] === 0x4e &&
      u8[3] === 0x47 &&
      u8[4] === 0x0d &&
      u8[5] === 0x0a &&
      u8[6] === 0x1a &&
      u8[7] === 0x0a,
  );
}

function isPngBase6432(v) {
  if (typeof v !== "string" || v.length < 24) return false;
  const buf = Buffer.from(v, "base64");
  if (!isPngBytes(buf)) return false;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return w === 32 && h === 32;
}

// 导出供回归测试直接驱动「记事本窗口缺失」两条口径（采样点不回退 / 夹具门判不成立）。
export function resolveLivePicker(liveFacts, name) {
  if (!liveFacts) return null;
  if (name === "realWindow") {
    return (
      pickLiveFact(liveFacts, "notepadWindow") ??
      pickLiveFact(liveFacts, "explorerWindow") ??
      pickLiveFact(liveFacts, "normalWindow")
    );
  }
  // W14：真实靶窗客户区中下部采样点（记事本编辑区；顶部留出标签栏 / 菜单栏），x / y 以 $path:"0" / "1" 取用。
  // 修复（W17 补验复核第 2 条）：采样点只取记事本窗口，不再经 realWindow 回退到资源管理器 / 普通窗口。
  // 依据：读采样点的是 W14 真实记事本元素用例与真实输入的安全点（clickAtPoint / moveTo / drag / scrollAt），约定是
  // 「真实输入只落在记事本编辑区安全点」；回退会让这些用例在别人的窗口上执行并记 MATCH（10 条夹具门控用例在拿不到
  // 记事本事实时还判夹具成立）。现在没有记事本窗口（或窗口小于 200×150）时返回 undefined，用例按
  // live_fact_unavailable:realWindowCenter.* 两侧同跳过、不调被测。realWindow（W12 截图类用例的「任意真实窗口」）不受影响。
  if (name === "realWindowCenter") {
    const w = pickLiveFact(liveFacts, "notepadWindow");
    const exb = w ? w.exb : null;
    if (!Array.isArray(exb) || exb[2] < 200 || exb[3] < 150) return undefined;
    return [Math.round(exb[0] + exb[2] * 0.5), Math.round(exb[1] + exb[3] * 0.62)];
  }
  if (name === "foregroundHwnd") return liveFacts.fg > 0 ? liveFacts.fg : undefined;
  if (name === "packagedNotepad") {
    const exe = pickLiveFact(liveFacts, "notepadWindow")?.exe;
    return typeof exe === "string" && /[\\/]Microsoft\.WindowsNotepad_[^\\/]+_8wekyb3d8bbwe[\\/]/iu.test(exe)
      ? NOTEPAD_AUMID : undefined;
  }
  if (name === "taskbarCenter" || name === "explorerCenter") {
    const win = pickLiveFact(liveFacts, name === "taskbarCenter" ? "taskbar" : "explorerWindow");
    if (win?.w > 0 && win?.hh > 0) return [Math.round(win.x + win.w / 2), Math.round(win.y + win.hh / 2)];
    return undefined;
  }
  return pickLiveFact(liveFacts, name);
}

// 递归解析 {$live: "<picker>", $path?, $delta?}：在主控侧用同一次独立桌面快照替换给官方与我方，
// 保证两侧收到完全相同的实时 HWND/PID/扩展框/主屏边界；任一事实缺失时返回 { missing } 令本用例两侧同跳过。
function resolveLiveValue(val, liveFacts) {
  if (val === null || val === undefined || typeof val !== "object") return { ok: true, value: val };
  if (Array.isArray(val)) {
    const out = [];
    for (const item of val) {
      const r = resolveLiveValue(item, liveFacts);
      if (!r.ok) return r;
      out.push(r.value);
    }
    return { ok: true, value: out };
  }
  if ("$live" in val) {
    const base = resolveLivePicker(liveFacts, val.$live);
    let resolved = val.$path ? pathValue(base, val.$path) : base;
    if (resolved === null || resolved === undefined || resolved === "") {
      return { ok: false, missing: `${val.$live}${val.$path ? `.${val.$path}` : ""}` };
    }
    if (Array.isArray(val.$delta) && Array.isArray(resolved) && resolved.length === val.$delta.length) {
      resolved = resolved.map((n, i) => n + val.$delta[i]);
    }
    // W14：标量事实的常量偏移（如拖选终点 = 采样点 + 60px），与 $delta 互斥使用
    if (typeof val.$add === "number" && typeof resolved === "number") resolved += val.$add;
    return { ok: true, value: resolved };
  }
  // 保留 {$dyn} / {$step} 供引擎原样处理
  if ("$dyn" in val || "$step" in val) return { ok: true, value: val };
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    const r = resolveLiveValue(v, liveFacts);
    if (!r.ok) return r;
    out[k] = r.value;
  }
  return { ok: true, value: out };
}

function specUsesLiveFacts(spec) {
  if (spec.needsLiveFacts) return true;
  const scan = (v) => {
    if (!v || typeof v !== "object") return false;
    if ("$live" in v) return true;
    if (Array.isArray(v)) return v.some(scan);
    return Object.values(v).some(scan);
  };
  return (spec.cases ?? []).some((tc) => Boolean(tc.needsLiveFacts) || scan(tc.args) || scan(tc.steps));
}

const POPUPS_OVER_64 = Array.from({ length: 65 }, (_, i) => ({
  windowId: 10000 + i,
  pid: 1234,
  expectedBounds: [10, 10, 40, 40],
}));

// -----------------------------------------------------------------------------
// W14 E2E 深度探针公共件（真实记事本窗口 / 编辑区元素句柄链 / 夹具门控）
// -----------------------------------------------------------------------------

// {$live} 实参：官方与我方共用主控侧同一次桌面快照里的记事本窗口 / 任务栏事实（Session 0 等无交互桌面时两侧同跳过）。
const LIVE = Object.freeze({
  notepadH: { $live: "notepadWindow", $path: "h" },
  notepadPid: { $live: "notepadWindow", $path: "pid" },
  cx: { $live: "realWindowCenter", $path: "0" },
  cy: { $live: "realWindowCenter", $path: "1" },
  taskbarH: { $live: "taskbar", $path: "h" },
});

// classifyPostMessageDelivery 的 6 个 kind（官方 0..5 顺序：mouse_click / mouse_move / mouse_scroll / keystroke / key_combo / text_input）。
const W14_KINDS = Object.freeze(["mouse_click", "mouse_move", "mouse_scroll", "keystroke", "key_combo", "text_input"]);

// W14 桌面列表与窗口归属字段都进入值判据，消除裁剪后的形态假绿。
const SURFACES_COMPARE = Object.freeze({ volatileKeys: VOLATILE_WINDOW_KEYS });

// frameWindowContext 字段校验（官方 4.0.0 x64/arm64 真机实证）：
// 非菜单窗口固定 16 顶层键 + input 4 子键 = 20 字段；菜单窗口（is_menu === true）额外附带
// menu_foreground_host_window_id = 17 顶层键 + 4 子键 = 21 字段。
const FRAME_CONTEXT_BASE_KEYS = Object.freeze([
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
const FRAME_CONTEXT_KEYS = Object.freeze([...FRAME_CONTEXT_BASE_KEYS, "menu_foreground_host_window_id"]);
const FRAME_INPUT_KEYS = Object.freeze(["active", "focus", "capture", "menu_owner"]);
function isFrameContext(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (!FRAME_CONTEXT_BASE_KEYS.every((k) => k in v)) return false;
  if (!keys.every((k) => FRAME_CONTEXT_KEYS.includes(k))) return false;
  if (v.is_menu === true && !("menu_foreground_host_window_id" in v)) return false;
  const input = v.input;
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  return Object.keys(input).length === FRAME_INPUT_KEYS.length && FRAME_INPUT_KEYS.every((k) => k in input);
}

// 官方 4.0.0 .rdata 动作别名表（x64/arm64 一致）：axpress{press,click,invoke} / axtoggle{toggle} /
// axexpand{expand,collapse} / axselect{select} / axscrollintoview{scroll_into_view,scrollintoview}；
// 另附官方不认识的别名，两侧对每个别名的返回必须逐值一致（词表 census 必须相等）。
const W14_ACTION_ALIASES = Object.freeze([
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
  "bogus_action_97",
]);
// elementPatternCallAsync 候选 pattern 名：官方认识的走异步 {ok,result,pattern_absent}，不认识的同步返 false，
// 两侧对每个名字的同步/异步口径与返回必须逐值一致。
const W14_PATTERN_NAMES = Object.freeze([
  "invoke",
  "toggle",
  "expand",
  "collapse",
  "focus",
  "select",
  "scroll",
  "value",
  "legacy",
  "unknown_pattern_97",
]);

const EXPECT_ELEMENT = { kind: "sync_return", check: isElementOrNull };
const EXPECT_HANDLE = { kind: "sync_return", check: (v) => Boolean(v) && v.ok === true && typeof v.element === "bigint" };
const EXPECT_RESULT_OBJECT = { check: (v) => Boolean(v) && typeof v === "object" && typeof v.ok === "boolean" };
const EXPECT_FAIL_OBJECT = { check: (v) => Boolean(v) && typeof v === "object" && v.ok === false && typeof v.error === "string" };
const EXPECT_AX_FAIL = { check: (v) => Boolean(v) && typeof v === "object" && v.ok === false && typeof v.axError === "string" };
// 同步 UIA 写操作（performAction / setValue / selectText / setFocused / scrollElement）的单边契约：
// 对真实元素返回 {ok:true} 或 {ok:false,axError}；对非法 ref 允许官方以布尔 false 表达拒绝。
const EXPECT_AX_RESULT = {
  check: (v) => v === false || EXPECT_AX_FAIL.check(v) || (Boolean(v) && typeof v === "object" && v.ok === true),
};

// 记事本编辑区元素句柄链：elementAtPoint(编辑区) → winAxElementFromToken(ref) → …目标调用… → winAxElementRelease。
// fromToken 每次返回一个独立 AddRef 句柄，末尾必须配对 release，否则常驻宿主每轮泄漏一个元素引用。
// fixture：elementAtPoint 在编辑区必须命中真实元素，否则该侧无法构造句柄（两侧同未命中 → SKIPPED，单侧 → DIFF）。
// 「记事本编辑区元素」夹具：elementAtPoint 在记事本采样点命中的必须确实是记事本自己进程的元素。
// 修复（W17 终验第 1 轮）：采样点被别的窗口盖住时（终验实证：资源管理器夹具窗盖住了记事本，两侧先后在
// explorer.exe 的「Close」按钮 / 「Name」编辑框上做 setFocused / performAction / setValue），先跑的一侧改变了
// 资源管理器的界面状态，后跑的一侧拿到不同的元素与返回值，形成与被测 addon 无关的假 DIFF。元素的归属进程
// 与记事本窗口进程不符即判「夹具被遮挡」：两侧同被遮挡 → SKIPPED（未验证），仅一侧 → 会话态分歧记 DIFF。
// 返回 { ok, why }；why 进入 SKIPPED / DIFF 的 reason，让报告直接指出是谁遮住了采样点。
// 修复（W17 补验复核第 2 条）：拿不到 notepadWindow 事实（记事本窗口没出现）时原先直接判成立——配合 realWindowCenter
// 回退到资源管理器 / 普通窗口，10 条 W14「真实记事本元素」用例会在别人的窗口上执行并记 MATCH。夹具的定义是「记事本自己
// 进程的真实元素」，没有记事本窗口就无从成立：返回 why: notepad-missing（两侧同不成立 → SKIPPED，单侧 → DIFF）。
export const NOTEPAD_EDIT_FIXTURE =
  (handleRequired) =>
  (vals, liveFacts) => {
    const el = vals[0];
    if (!isElementOrNull(el) || el === null) return { ok: false, why: "real-element" };
    const notepad = pickLiveFact(liveFacts, "notepadWindow");
    if (!notepad) return { ok: false, why: "notepad-missing" };
    // 归属进程无法核验（窗口记录没有整数 pid）时同样不判成立：夹具必须可验证
    if (!Number.isInteger(notepad.pid)) return { ok: false, why: "notepad-pid-unknown" };
    if (el.ownerPid !== notepad.pid) {
      return { ok: false, why: `occluded(ownerPid=${el.ownerPid},role=${el.role},notepadPid=${notepad.pid})` };
    }
    if (handleRequired && !(vals[1]?.ok === true && typeof vals[1]?.element === "bigint")) return { ok: false, why: "handle" };
    return { ok: true, why: "" };
  };
const ELEMENT_FIXTURE = Object.freeze({ ok: NOTEPAD_EDIT_FIXTURE(false) });
// 需要 BigInt 句柄的链：还要求 winAxElementFromToken 真的签发了句柄，否则目标调用只会拿到 undefined 实参、
// 两侧同为 TypeError —— 那是探针自己制造的无效调用，不是有效对照。
const EDIT_FIXTURE = Object.freeze({ ok: NOTEPAD_EDIT_FIXTURE(true) });
// 编辑区的值与归属一并核对，夹具顺序造成的差异也必须可见。
function editChain(tailSteps) {
  return [
    { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
    { label: "winAxElementFromToken", method: "winAxElementFromToken", args: [refOf(0)], compare: TOKEN_COMPARE, expect: EXPECT_HANDLE },
    ...tailSteps,
    { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
  ];
}
const HOST_H = LIVE.notepadH;

// -----------------------------------------------------------------------------
// W15 / W16 E2E 深度探针公共件（官方 4.0.0 x64 + arm64 真机实证：win-live/w1516-json/explore*）
// -----------------------------------------------------------------------------

// windowsOperationScene(rootWindowId, hostWindowId) 形状：顶层 11 键 / 窗口身份 11 键 / 输入态 4 键 / 计数器 4 键。
const sortedKeys = (keys) => [...keys].sort();
// 修复：原实现只对 actual 排序、keys 保持传入顺序，键集为 "0".."10" 时（Object.keys 为数值序、sort 为字典序）
// 把官方 11 色 palette 误判为键集不符；两侧统一排序后再逐位比较。
const hasExactKeys = (obj, keys) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  const actual = Object.keys(obj).sort();
  const want = [...keys].sort();
  return actual.length === want.length && want.every((k, i) => actual[i] === k);
};
const isSafeInt = (n) => typeof n === "number" && Number.isSafeInteger(n);
const SCENE_TOP_KEYS = Object.freeze(
  sortedKeys([
    "root",
    "host",
    "producer_id",
    "monitor_ready",
    "mutation_sequence",
    "external_input_sequence",
    "input_monitor_counters",
    "input",
    "root_input",
    "input_roots",
    "windows",
  ]),
);
const SCENE_IDENTITY_KEYS = Object.freeze(
  sortedKeys([
    "window_id",
    "pid",
    "tid",
    "root_window_id",
    "owner_window_id",
    "bundle_id",
    "window_generation",
    "visible",
    "bounds",
    "process_start_time",
    "decorative",
  ]),
);
const SCENE_INPUT_KEYS = Object.freeze(sortedKeys(["active", "focus", "capture", "menu_owner"]));
const SCENE_COUNTER_KEYS = Object.freeze(sortedKeys(["own", "other_injected", "unmarked", "truncated_tag"]));
const isSceneIdentity = (v) =>
  hasExactKeys(v, SCENE_IDENTITY_KEYS) &&
  isSafeInt(v.window_id) &&
  isSafeInt(v.pid) &&
  isSafeInt(v.tid) &&
  isSafeInt(v.root_window_id) &&
  isSafeInt(v.owner_window_id) &&
  typeof v.bundle_id === "string" &&
  isSafeInt(v.window_generation) &&
  typeof v.visible === "boolean" &&
  Array.isArray(v.bounds) &&
  v.bounds.length === 4 &&
  typeof v.process_start_time === "string" &&
  typeof v.decorative === "boolean";
const isSceneInput = (v) => hasExactKeys(v, SCENE_INPUT_KEYS) && SCENE_INPUT_KEYS.every((k) => isSafeInt(v[k]));
function isOperationScene(v) {
  if (!hasExactKeys(v, SCENE_TOP_KEYS)) return false;
  if (!isSceneIdentity(v.root) || !isSceneIdentity(v.host)) return false;
  if (typeof v.producer_id !== "string" || typeof v.monitor_ready !== "boolean") return false;
  if (!isSafeInt(v.mutation_sequence) || !isSafeInt(v.external_input_sequence)) return false;
  if (
    !hasExactKeys(v.input_monitor_counters, SCENE_COUNTER_KEYS) ||
    !SCENE_COUNTER_KEYS.every((k) => isSafeInt(v.input_monitor_counters[k]) && v.input_monitor_counters[k] >= 0)
  ) {
    return false;
  }
  if (!isSceneInput(v.input) || !isSceneInput(v.root_input)) return false;
  if (!v.input_roots || typeof v.input_roots !== "object" || Array.isArray(v.input_roots)) return false;
  if (!Object.values(v.input_roots).every(isSafeInt)) return false;
  return Array.isArray(v.windows) && v.windows.every(isSceneIdentity);
}
// 两侧独立累计事件与分配 producer/代数，窗口身份、输入归属与结构逐值精确。
const SCENE_COMPARE = Object.freeze({ volatileKeys: VOLATILE_SCENE_KEYS });

// 常用单边契约
// W15 官方 TypeError 文案（x64 / arm64 一致；Async 的 clickAtPointAsync 与同步 clickAtPoint 同文）
const W15_MSG = Object.freeze({
  holdSync: "holdKeyGlobal(text, durationMs) expects a key chord and a duration",
  holdAsync: "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration",
  keyDown: "keyDownGlobal(text) expects a key chord string",
  keyUp: "keyUpGlobal(text) expects a key chord string",
  pressKey: "pressKeyGlobal(text) expects a key chord string",
  typeSync: "typeTextGlobal(text) expects a string",
  typeAsync: "typeTextGlobalAsync(text) expects a string",
  moveTo: "moveTo(x, y) expects two finite numbers",
  mouseDown: "mouseDown(button) expects a button string",
  mouseUp: "mouseUp(button) expects a button string",
  click: "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord",
  drag: "drag(fromX, fromY, toX, toY, button) expects four numbers and a button",
  scroll: "scrollAt(x, y, delta, direction) expects three numbers and a direction",
});
const RETURN_STRING = (want) => ({ kind: "sync_return", check: (v) => v === want });
// 键排序后的稳定 JSON（同侧多步快照的逐值一致性）
function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "undefined";
}

const RETURN_NULL = Object.freeze({ kind: "sync_return", check: (v) => v === null });
const RETURN_BOOL = (want) => ({ kind: "sync_return", check: (v) => v === want });
const RESOLVE_BOOL = (want) => ({ kind: "promise_resolved", check: (v) => v === want });
const THROW_TYPE = (errorContains) => ({ kind: "sync_throw", errorName: "TypeError", errorContains });
// typeTextGlobalAsync 空文本 / 非法实参统一返回 {ok:false,sent:0,total:0}
const TYPE_RESULT_NONE = Object.freeze({
  kind: "promise_resolved",
  check: (v) => Boolean(v) && v.ok === false && v.sent === 0 && v.total === 0 && Object.keys(v).sort().join(",") === "ok,sent,total",
});
// 主屏全屏截图仅用作 W16 就绪态状态机之间的「确定性落稳等待」（0.6–1.9 s），只校验返回有效 PNG。
const SETTLE_CAPTURE_STEP = Object.freeze({
  label: "settle-wait(captureMonitorPngAsync)",
  method: "captureMonitorPngAsync",
  args: [{ $live: "primaryBounds" }],
  asyncCapMs: 15000,
  compare: { shapeOnlyBuffer: true },
  expect: {
    kind: "promise_resolved",
    check: (v) => Boolean(v && v.ok === true && v.format === "png" && isPngBytes(v.data)),
  },
});
// 就绪态位置类读数的落稳轮询（引擎 settleStep 消费）：读到的 groups.default.animating === false 才采信。
// 修复（W17 终验第 1 轮）：ghostMove / ghostHide 的 ±2px 落位不变量原先靠两次全屏截图充当固定等待，而截图耗时
// 随显示几何变化——3024x1898 下不足 0.6s，官方与我方各失败过一次 invariant_failed；5120x2880 下又足够。覆盖窗 UI
// 线程空闲时 250ms 才消费一拍命令，首次缓动落位最长约 1.3s，等待必须以「读到落稳」为准。minMs = 400ms 保证命令
// 已被 UI 线程消费，不会把入队前的旧状态当成落稳。
const GHOST_SETTLE = Object.freeze({ path: "groups.default.animating", equals: false, minMs: 400, intervalMs: 50, maxMs: 6000 });
const ghostSettledIsStill = (group) => Boolean(group) && group.placed === true && group.animating === false;

// 闩锁态可用的「落稳等待」步：captureMonitorPngAsync 在 cancelPendingInputHolds 之后立即返回 unavailable（官方 4.0.0 实测 4ms），
// 改用只读的 enumerateSurfacesForFrame（官方 x64 实测约 100ms/次，不产生输入副作用）；hold 的 key-up 由工作线程异步发出，
// 取消后数毫秒到数十毫秒内完成，加上 hold 自身的短时长自然到期兜底，三次枚举后 hasActiveInputHolds 是确定态。
const LATCH_WAIT_STEPS = Object.freeze([1, 2, 3].map((n) =>
  Object.freeze({
    label: `settle-wait#${n}(enumerateSurfacesForFrame)`,
    method: "enumerateSurfacesForFrame",
    args: [LIVE.notepadPid, LIVE.notepadH],
    compare: SURFACES_COMPARE,
    expect: { kind: "sync_return", check: (v) => Boolean(v) && typeof v === "object" && Array.isArray(v.surfaces) },
  }),
));
// 强制释放步：hold 仍 pending 时进程退出会把按键永久卡在按下态（官方 4.0.0 实测，x64/arm64 一致）；
// keyUpGlobal 属释放类，闩锁后仍返回 true。注意 hold 仍活跃时 keyUpGlobal 被拒绝返回 false（官方实测），
// 故强制释放必须放在取消 + 落稳等待之后：此时返回 true，并保证一次性进程退出前按键一定已抬起。
const FORCED_KEY_UP_SHIFT = Object.freeze({ label: "keyUpGlobal(shift) forced release", method: "keyUpGlobal", args: ["shift"], expect: RETURN_BOOL(true) });

// hold 活跃期间的即时拒绝 / 不受影响口径（官方 4.0.0 x64 + arm64 真机实测；复核意见 #1 固化为用例——此前只写在 W15 段注释里，
// 用例刻意避开 hold 期间调用 keyUp）。常驻宿主内先发起 800ms hold（250ms 截口时仍 pending），紧接着调用目标导出，再以
// hasActiveInputHolds 复核 hold 未被打断，用例内确定性收尾（本会话取消 → 两次截图落稳 → keyUpGlobal 兜底 → holds 归零），零残留。
// 异步目标给 100ms 截口：等待 hold 结束才返回的实现会得到 promise_pending 而失配；单边模式的 expect 同时校验耗时 < 100ms。
// 会话名逐用例唯一：官方把取消过的会话名登记进只增不删的集合，同名再次 hold 立即 resolve(false)（探索 #8 K7 实测），
// 常驻宿主里复用同名会让第 2 个用例起 hold 根本不进入活跃态。
let holdBusySeq = 0;
const HOLD_BUSY_MAX_MS = 100;
const holdBusyExpect = (kind) => ({ kind, check: (v, res) => v === false && typeof res?.ms === "number" && res.ms < HOLD_BUSY_MAX_MS });
const holdBusySteps = (target, { restoreCursor = false, session = `w97-busy-${(holdBusySeq += 1)}` } = {}) => {
  const lead = restoreCursor ? [{ label: "cursorPoint(before)", method: "cursorPoint", args: [] }] : [];
  return [
    ...lead,
    { label: `hold(shift,800,${session})`, method: "holdKeyGlobalAsync", args: ["shift", 800, session], asyncCapMs: 250, expect: { kind: "promise_pending" } },
    target,
    { label: "hasActiveInputHolds(during)", method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(true) },
    { label: `cancelInputHoldsForSession(${session})`, method: "cancelInputHoldsForSession", args: [session], expect: RETURN_BOOL(true) },
    SETTLE_CAPTURE_STEP,
    SETTLE_CAPTURE_STEP,
    FORCED_KEY_UP_SHIFT,
    { label: "hasActiveInputHolds(after)", method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
    // restoreCursor：把真实光标移回第 0 步 cursorPoint(before) 读到的位置（{ $step: 0, $path } 回引，下标必须是 0）
    ...(restoreCursor
      ? [{ label: "moveTo(restore)", method: "moveTo", args: [{ $step: 0, $path: "x" }, { $step: 0, $path: "y" }], expect: RETURN_BOOL(true) }]
      : []),
  ];
};
// 下标按标签查找，避免增删步骤后错位（W14/W15 曾因下标漂移造成连锁误判）
const holdBusyInvariants = (steps) => {
  const during = steps.findIndex((st) => st.label === "hasActiveInputHolds(during)");
  const after = steps.findIndex((st) => st.label === "hasActiveInputHolds(after)");
  if (during < 0 || after < 0) throw new Error("holdBusyInvariants: settle labels missing");
  return [
    { label: "hold still active right after target call", check: (vals) => vals[during] === true },
    { label: "hold cleared after cancel", check: (vals) => vals[after] === false },
  ];
};
// 用例片段：以 {...holdBusyCase(target, opts)} 展开进用例，invariants 与 steps 同源，避免二者下标脱节
const holdBusyCase = (target, opts) => {
  const steps = holdBusySteps(target, opts);
  return { invariants: holdBusyInvariants(steps), steps };
};

// Ghost 状态形状（官方 ghostState）：顶层 8 键；光标组 9 个必备键 + 落位后才出现的 x / y。
const GHOST_STATE_KEYS = Object.freeze(
  sortedKeys(["ready", "enabled", "shown", "ripples", "multiCursorEnabled", "sessionCount", "displayGeneration", "groups"]),
);
const GHOST_GROUP_REQUIRED_KEYS = Object.freeze(
  sortedKeys(["multi", "shown", "idleAlpha", "occlusionAlpha", "feedbackAlpha", "placed", "animating", "badgeText", "fillHex"]),
);
const GHOST_GROUP_OPTIONAL_KEYS = Object.freeze(["x", "y"]);
const isUnitAlpha = (a) => typeof a === "number" && a >= 0 && a <= 1;
function isGhostGroup(g) {
  if (!g || typeof g !== "object") return false;
  if (!GHOST_GROUP_REQUIRED_KEYS.every((k) => k in g)) return false;
  if (!Object.keys(g).every((k) => GHOST_GROUP_REQUIRED_KEYS.includes(k) || GHOST_GROUP_OPTIONAL_KEYS.includes(k))) return false;
  return (
    typeof g.multi === "boolean" &&
    typeof g.shown === "boolean" &&
    typeof g.placed === "boolean" &&
    typeof g.animating === "boolean" &&
    typeof g.badgeText === "string" &&
    typeof g.fillHex === "string" &&
    isUnitAlpha(g.idleAlpha) &&
    isUnitAlpha(g.occlusionAlpha) &&
    isUnitAlpha(g.feedbackAlpha)
  );
}
function isGhostState(v) {
  return (
    hasExactKeys(v, GHOST_STATE_KEYS) &&
    typeof v.ready === "boolean" &&
    typeof v.enabled === "boolean" &&
    typeof v.shown === "boolean" &&
    isSafeInt(v.ripples) &&
    typeof v.multiCursorEnabled === "boolean" &&
    isSafeInt(v.sessionCount) &&
    isSafeInt(v.displayGeneration) &&
    Boolean(v.groups) &&
    typeof v.groups === "object" &&
    !Array.isArray(v.groups) &&
    Object.values(v.groups).every(isGhostGroup)
  );
}
// 未注入 ZCODE_CUA_CURSOR_OVERLAY（常驻宿主态）：ghostInit 恒 false，状态机停在未就绪。
const isGhostNotReady = (v) =>
  isGhostState(v) &&
  v.ready === false &&
  v.enabled === false &&
  v.shown === false &&
  v.ripples === 0 &&
  v.multiCursorEnabled === true &&
  v.sessionCount === 0 &&
  Object.keys(v.groups).length === 0;
// ghostPaletteSelftest 官方逐色精确值（x64 与 arm64 一致）：palette "0".."10" + samples.default / "agent-3"
const OFFICIAL_GHOST_PALETTE = Object.freeze({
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
const OFFICIAL_GHOST_SAMPLES = Object.freeze({ default: [31, 140, 255], "agent-3": [205, 222, 130] });
function isOfficialGhostPalette(v) {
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
// 就绪态只在子进程注入 ZCODE_CUA_CURSOR_OVERLAY=always 时出现（必须与 fresh 搭配，见 verifyCatalogIntegrity）
const GHOST_READY_ENV = Object.freeze({ ZCODE_CUA_CURSOR_OVERLAY: "always" });
// 就绪态 ghostState 的 diff 口径：动画 / 透明度 / 显示代数随时序漂移，只比类型；结构、位置与颜色逐值精确。
const GHOST_READY_STATE_COMPARE = Object.freeze({ volatileKeys: new Set([...VOLATILE_GHOST_KEYS, "animating"]) });
// 光标位移动画口径（官方 4.0.0 探索 #7 F 实测）：ghostMove 是缓动动画，首次移动约 1.3s 后精确落位，再次移动约 0.6s 后仍在
// 目标 1px 内；动画进行中两侧进度随时序漂移，故 diff 比对时 x / y 只比类型，落位精度改由同侧 invariant 以 ±2px 容差断言。
const GHOST_READY_STATE_COMPARE_MOVING = Object.freeze({ volatileKeys: new Set([...VOLATILE_GHOST_KEYS, "animating", "x", "y"]) });
const OFFICIAL_GHOST_PALETTE_HEX = Object.freeze(Object.values(OFFICIAL_GHOST_PALETTE).map(([r, g, b]) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`));
const isNearPoint = (g, x, y, tol = 2) => Boolean(g) && Number.isFinite(g.x) && Number.isFinite(g.y) && Math.abs(g.x - x) <= tol && Math.abs(g.y - y) <= tol;
const ghostGroupAt = (state, key) => (state && state.groups && state.groups[key]) || null;

// 就绪态「ghostHide → ghostMove」用例（官方 4.0.0 x64 + arm64 实测；探索 #14 V1–V6；复核意见 #1 固化为用例）：
//   · ghostHide 只隐藏调用时已存在的光标组——之后 ghostMove 仍返回 true 并把 default 组缓动落位到新坐标（placed / x / y 更新），
//     但顶层与 default 组 shown 保持 false（idleAlpha 被移动重置为 1，occlusionAlpha 保持 0），移动不得把隐藏态重新显示；
//     idle 归零后的「再次 ghostMove 重新显示」是另一条路径，两者不可混淆；
//   · hide 时没有任何光标组（刚 ghostInit）则随后的 ghostMove 新建 default 组并正常显示——隐藏是逐组状态，不是全局闩锁。
// 在 ghostSetEnabled(false) 之前验证，否则禁用态会掩盖重显问题；像素级验证见 probe-win-ghost-render.mjs G4。
// 取值下标一律按步骤标签查找（本轮曾因手写下标指向截图步而误判官方）。
const ghostHideMoveCase = ({ label, moveFirst }) => {
  const hidden = moveFirst === true;
  // 位置类读数一律带 settle 轮询（GHOST_SETTLE）：读到落稳才取数，不再依赖截图耗时充当等待。
  const steps = [
    { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
    ...(moveFirst
      ? [
          { method: "ghostMove", args: [300, 400], expect: RETURN_BOOL(true) },
          {
            label: "ghostState(visible)",
            method: "ghostState",
            args: [],
            settle: GHOST_SETTLE,
            compare: GHOST_READY_STATE_COMPARE_MOVING,
            expect: { kind: "sync_return", check: isGhostState },
          },
        ]
      : []),
    { label: "ghostHide", args: [], expect: RETURN_BOOL(true) },
    { label: "ghostMove(310,410) after hide", method: "ghostMove", args: [310, 410], expect: RETURN_BOOL(true) },
    {
      label: "ghostState(after move)",
      method: "ghostState",
      args: [],
      settle: GHOST_SETTLE,
      compare: GHOST_READY_STATE_COMPARE_MOVING,
      expect: {
        kind: "sync_return",
        check: (v) =>
          isGhostState(v) &&
          v.shown === !hidden &&
          ghostGroupAt(v, "default")?.shown === !hidden &&
          ghostGroupAt(v, "default")?.placed === true,
      },
    },
    { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
  ];
  const after = stepIndex(steps, "ghostState(after move)");
  const invariants = [
    {
      label: hidden ? "hidden after hide+move, default settled near (310,410)" : "new default group shows after hide-without-groups + move, settled near (310,410)",
      check: (vals) => {
        const st = vals[after];
        const g = ghostGroupAt(st, "default");
        return st?.shown === !hidden && ghostSettledIsStill(g) && g.shown === !hidden && isNearPoint(g, 310, 410);
      },
    },
  ];
  if (moveFirst) {
    const visible = stepIndex(steps, "ghostState(visible)");
    invariants.unshift({
      label: "visible before hide",
      check: (vals) => vals[visible]?.shown === true && ghostGroupAt(vals[visible], "default")?.shown === true,
    });
  }
  return { label, fresh: true, env: GHOST_READY_ENV, compare: GHOST_READY_STATE_COMPARE, invariants, steps };
};

// 就绪态 ghostMove 落位用例（官方 4.0.0 x64 + arm64 实测）：移动 default 组，落稳后 placed / 颜色 / 无徽章精确，
// 坐标以 ±2px 容差断言（缓动动画）。取值下标按步骤标签查找；读数带 settle 轮询（GHOST_SETTLE）。
const ghostMoveSettledCase = () => {
  const steps = [
    { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
    { args: [300, 400], expect: RETURN_BOOL(true) },
    {
      label: "ghostState(settled)",
      method: "ghostState",
      args: [],
      settle: GHOST_SETTLE,
      compare: GHOST_READY_STATE_COMPARE_MOVING,
      expect: { kind: "sync_return", check: isGhostState },
    },
    { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
    { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
  ];
  const settled = stepIndex(steps, "ghostState(settled)");
  return {
    label: "ready-default-group-settled",
    fresh: true,
    env: GHOST_READY_ENV,
    compare: GHOST_READY_STATE_COMPARE,
    invariants: [
      {
        label: "default settled near (300,400) with #1F8CFF and no badge",
        check: (vals) => {
          const g = ghostGroupAt(vals[settled], "default");
          return ghostSettledIsStill(g) && isNearPoint(g, 300, 400) && g.fillHex === "#1F8CFF" && g.badgeText === "" && g.multi === false && g.shown === true;
        },
      },
      {
        label: "only default group after plain move",
        check: (vals) => {
          const st = vals[settled];
          return st?.shown === true && st?.ready === true && st?.sessionCount === 1 && Object.keys(st?.groups ?? {}).join(",") === "default";
        },
      },
    ],
    steps,
  };
};

// 就绪态 ghostSetMultiCursorEnabled（官方 4.0.0 x64 + arm64 实测；复核意见 #2）：命令经 UI 线程翻转 ghostState.multiCursorEnabled。
// 落稳用两次全屏截图（合计 ≥0.6s，覆盖 UI 线程空闲定时器周期），快照逐值断言；无需任何光标组；用完恢复 true 并关闭。
const ghostMultiToggleCase = () => {
  const stateStep = (label, want) => ({ label, method: "ghostState", args: [], expect: { kind: "sync_return", check: (v) => isGhostState(v) && v.ready === true && v.multiCursorEnabled === want } });
  const steps = [
    { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
    { args: [false], expect: RETURN_BOOL(true) },
    SETTLE_CAPTURE_STEP,
    SETTLE_CAPTURE_STEP,
    stateStep("ghostState(multiOff)", false),
    { args: [true], expect: RETURN_BOOL(true) },
    SETTLE_CAPTURE_STEP,
    SETTLE_CAPTURE_STEP,
    stateStep("ghostState(multiOn)", true),
    { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
    { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
  ];
  const off = stepIndex(steps, "ghostState(multiOff)");
  const on = stepIndex(steps, "ghostState(multiOn)");
  return {
    label: "ready-toggle-state",
    fresh: true,
    env: GHOST_READY_ENV,
    compare: GHOST_READY_STATE_COMPARE,
    invariants: [
      { label: "multiCursorEnabled false after ghostSetMultiCursorEnabled(false)", check: (vals) => vals[off]?.ready === true && vals[off]?.multiCursorEnabled === false },
      { label: "multiCursorEnabled true again after ghostSetMultiCursorEnabled(true)", check: (vals) => vals[on]?.ready === true && vals[on]?.multiCursorEnabled === true },
    ],
    steps,
  };
};

// 多步用例的取值下标按步骤标签查找（找不到即抛错，宁可构建期失败也不静默读错步）
const stepIndex = (steps, label) => {
  const i = steps.findIndex((st) => st.label === label);
  if (i < 0) throw new Error(`stepIndex: label not found: ${label}`);
  return i;
};

/**
 * 全部 97 个 Win32 导出函数的完整测试规范（与 ax-native-expected-win.txt 严格 1:1）。
 * 每项定义：
 *   - name: 导出函数名
 *   - milestone: 归属里程碑阶段（W10..W16）
 *   - cases: 至少 1 个真实调用用例（{ label, args?, steps?, fresh?, compare?, singleExpect?,
 *     consistency?, invariants?, census? }）
 *     - steps: 多步状态序列，每步 { label?, method?, args?, asyncCapMs?, compare?, expect? }，method 缺省为当前函数
 *     - compare: 逐值类型保真比对口径（见 compareCallResults）；steps 用例逐步套用（步内可覆盖）
 *     - consistency: 同一侧各步返回结果必须相同（连续两次调用口径）
 *     - invariants: [{ label, check(values) }] 同一侧多步之间的不变量（values 为各步返回值的数组）
 *     - census: { path } 同一侧各步返回值在 path 上的取值集合，两侧集合必须相等（如 role 词表）
 *     - singleExpect: 对实际有观测的每一侧执行的契约断言：{ kind?, errorName?, errorContains?, check?(val, res) }
 */
export const WIN97_SPECS = [
  // =========================================================================
  // W10 — 基础查询 / 窗口管理 / 激活 / 应用枚举基线（16 项）
  // =========================================================================
  {
    name: "displays",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        singleExpect: STRICT_READ_EXPECTS.displays,
      },
    ],
  },
  {
    name: "cursorPoint",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        singleExpect: STRICT_READ_EXPECTS.cursorPoint,
      },
    ],
  },
  {
    name: "listApplications",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        singleExpect: STRICT_READ_EXPECTS.listApplications,
      },
    ],
  },
  {
    name: "listWindows",
    milestone: "W10",
    cases: [
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
      },
    ],
  },
  {
    name: "listInstalledApplicationsAsync",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        asyncCapMs: 15000,
        singleExpect: STRICT_READ_EXPECTS.listInstalledApplicationsAsync,
      },
    ],
  },
  {
    name: "launchApplicationAsync",
    milestone: "W10",
    cases: [
      {
        label: "all-null",
        args: [null, null, null],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
      {
        label: "nonexistent-path",
        args: [null, "C:\\nonexistent\\drora-probe-97.exe", null],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "activateApplication",
    milestone: "W10",
    cases: [
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "activateApplicationByAumid",
    milestone: "W10",
    cases: [
      {
        label: "bogus-aumid",
        args: ["Drora.Nonexistent.App!Id"],
        compare: {},
        // 修复：官方 4.0.0 与 app_launch_win.cc:406-425 失败返回 null、成功返回对象，非布尔值。
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "activateWindow",
    milestone: "W10",
    cases: [
      {
        label: "zeros",
        args: [0, "", 0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
      {
        label: "wrong-types",
        args: ["a", "b", "c"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "applicationInfoByAumid",
    milestone: "W10",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "applicationInfoByAumid(aumid) expects a string",
        },
      },
      {
        label: "bogus-aumid",
        args: ["Drora.Nonexistent.App!Id"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
    ],
  },
  {
    name: "restoreForegroundWindow",
    milestone: "W10",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999123, 999999124],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "getForegroundRootWindowId",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        singleExpect: STRICT_READ_EXPECTS.getForegroundRootWindowId,
      },
    ],
  },
  {
    name: "getDispatchWindowId",
    milestone: "W10",
    cases: [
      {
        label: "bogus-ref",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || v === 0 || typeof v === "number",
        },
      },
    ],
  },
  {
    name: "preventActivation",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "reenableActivation",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "isFocusStealPrevented",
    milestone: "W10",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },

  // =========================================================================
  // W11 — 启动态 COM/Session/DPI/Integrity 底座与元素缓存（15 项）
  // =========================================================================
  // W11 组每个函数都给出能暴露深层差异的真实调用：进程态（self / explorer / System(pid 4) / 前台窗口 /
  // ApplicationFrameHost / 最小化窗口）、非法实参全集、同一隔离进程内的多步状态序列
  // （elementAtPoint → winAxElementFromToken → winAxElementRelease → readElement）、多点位采样
  // （任务栏逐点扫描、桌面图标网格、资源管理器窗口）与 role 词表对照（AppBar / SemanticZoom / Custom 默认）。
  {
    name: "isTrusted",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "with-args",
        args: [42, "x", null],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "twice",
        steps: [{}, {}],
        consistency: true,
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
    ],
  },
  {
    name: "probeAccessibility",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "with-args",
        args: [42, "x", null],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "twice",
        steps: [{}, {}],
        consistency: true,
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
    ],
  },
  {
    name: "probeAccessibilityStatus",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
      {
        label: "with-args",
        args: [42, "x", null],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
      {
        label: "twice",
        steps: [{}, {}],
        consistency: true,
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
    ],
  },
  {
    name: "isInteractiveSession",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "with-args",
        args: [42, "x", null],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "twice",
        steps: [{}, {}],
        consistency: true,
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
    ],
  },
  {
    name: "startupError",
    milestone: "W11",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "string",
        },
      },
      {
        label: "with-args",
        args: [42, "x", null],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "string",
        },
      },
      {
        label: "twice",
        steps: [{}, {}],
        consistency: true,
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "string",
        },
      },
    ],
  },
  {
    name: "dpiAwarenessInfo",
    milestone: "W11",
    cases: [
      {
        // 子进程隔离口径为主判据：模块加载即定型的 DPI 作用域必须在不受前序用例污染的干净进程里读取
        label: "fresh-process",
        args: [],
        fresh: true,
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.scope === "string" && typeof v.per_monitor_v2 === "boolean",
        },
      },
      {
        // 旁证：常驻宿主里（已跑过大量其他导出后）读到的缓存值不得漂移
        label: "cached-in-host",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.scope === "string" && typeof v.per_monitor_v2 === "boolean",
        },
      },
      {
        // 子进程隔离：先调 displays()（内部动态取 GetDpiForMonitor）再读，验证缓存不被 displays 改写
        label: "fresh-after-displays",
        fresh: true,
        steps: [
          {
            method: "displays",
            label: "displays",
            expect: STRICT_READ_EXPECTS.displays,
          },
          { label: "dpiAwarenessInfo" },
        ],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.scope === "string" && typeof v.per_monitor_v2 === "boolean",
        },
      },
    ],
  },
  {
    name: "isTargetElevated",
    milestone: "W11",
    cases: [
      {
        // 相对完整性判定（蓝图 W11 ③）：self 永远不高于自身 → 两侧都必须是确定的布尔值
        label: "self-pid",
        args: [DYN.selfPid],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "explorer-pid",
        args: [DYN.explorerPid],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        // System(pid 4) 为 High 完整性：Medium 会话下相对判定为 true；Session 0（SYSTEM 自身 High）下为 false
        label: "pid-4-system",
        args: [4],
        compare: {},
        singleExpect: { kind: "sync_return", check: isBool },
      },
      {
        label: "pid-0-idle",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "no-arg",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bad-arg-string",
        args: ["4"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bad-arg-null",
        args: [null],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bad-arg-negative",
        args: [-4],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bad-arg-float",
        args: [4.5],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bad-arg-nan",
        args: [NaN],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "processExecutablePath",
    milestone: "W11",
    cases: [
      {
        // 两侧宿主是同一个 Electron 可执行文件 → self pid 的映像路径必须逐字相同
        label: "self-pid",
        args: [DYN.selfPid],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => typeof v === "string" && v.length > 0,
        },
      },
      {
        label: "explorer-pid",
        args: [DYN.explorerPid],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // System(pid 4)：可查询映像名但路径形如 \SystemRoot\... 或 ntoskrnl，验证 32768 wchar 动态缓冲与失败口径
        label: "pid-4-system",
        args: [4],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "pid-0-idle",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "nonexistent-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        // 蓝图 W11 ⑦：std::floor(raw) == raw 校验 → 非整数 pid 必须返回 null（而非截断后查询）
        label: "non-integer-float",
        args: [1234.5],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "negative-pid",
        args: [-1],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "string-arg",
        args: ["1234"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "no-arg",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "bigint-arg",
        args: [4n],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "applicationInfo",
    milestone: "W11",
    cases: [
      {
        // name 为 null（官方，explorer 无 FileDescription）还是 ""（我方 W10）属于类型级差异：volatile 只放行值、不放行类型
        label: "explorer-pid",
        args: [DYN.explorerPid],
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        label: "foreground-pid",
        args: [DYN.fgPid],
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        // UWP 宿主进程（若存在）：验证 ApplicationFrameHost 的归属与 bundle_id 口径
        label: "application-frame-host-pid",
        args: [DYN.frameHostPid],
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        label: "self-pid",
        args: [DYN.selfPid],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        // 蓝图 W11 ⑦：官方「跳过最小化」→ 仅拥有最小化窗口的进程必须返回 null
        label: "minimized-window-pid",
        args: [DYN.minimizedPid],
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "applicationInfo(pid) expects a number",
        },
      },
    ],
  },
  {
    name: "captureApp",
    milestone: "W11",
    cases: [
      {
        // 真实 pid：完整快照（app / window / elements 子树）——键集、树长、role / actions / enabled 逐值精确，
        // PID、HWND、标题和位置逐值，ref 只归一进程内地址和代数。
        // settled：资源管理器是活的第三方夹具，UIA 树随激活 / 首次检视瞬变（W17 终验第 1 轮实测
        // $.elements[210].actions 在两次顺序抓取间 6→5），每侧采样到相邻两次一致再对齐（settledPair）。
        label: "explorer-pid",
        args: [DYN.explorerPid],
        compare: CAPTURE_COMPARE,
        asyncCapMs: 15000,
        settled: true,
        singleExpect: { kind: "sync_return", check: isSnapshotOrNull },
      },
      {
        label: "foreground-pid",
        args: [DYN.fgPid],
        compare: CAPTURE_COMPARE,
        asyncCapMs: 15000,
        settled: true,
        singleExpect: { kind: "sync_return", check: isSnapshotOrNull },
      },
      {
        label: "self-pid",
        args: [DYN.selfPid],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "captureApp(pid) expects a number",
        },
      },
    ],
  },
  {
    name: "elementAtPoint",
    milestone: "W11",
    cases: [
      {
        label: "bad-args",
        args: ["x", "y"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementAtPoint(x, y) expects two numbers",
        },
      },
      {
        label: "point-10-10",
        args: [10, 10],
        compare: ELEMENT_COMPARE,
        singleExpect: {
          kind: "sync_return",
          check: isElementOrNull,
        },
      },
      {
        // 任务栏空区：Win11 任务栏 XAML 岛的 ControlType 50040 → 官方 "AppBar"，我方 W10 映射表缺项 → "Unknown"
        label: "taskbar-left",
        args: pt("taskbar_left"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-center",
        args: pt("taskbar_center"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-start",
        args: pt("taskbar_start"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-right",
        args: pt("taskbar_right"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 桌面图标：回收站（首个图标）图标的图标区
        label: "desktop-icon",
        args: [70, 55],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-window",
        args: pt("explorer_window"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-nav",
        args: pt("explorer_nav"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 命令栏（WinUI CommandBar，ControlType 50040）：官方 "AppBar"，映射表缺项的一方会暴露为 "Unknown"/"Custom"
        label: "explorer-commandbar",
        args: pt("explorer_commandbar"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-appbar-left",
        args: pt("explorer_appbar_left"),
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 资源管理器窗口网格：role 逐字 + 完整键集；两侧 role 词表必须相等（AppBar / SemanticZoom / Custom 落在其中即被覆盖）
        label: "explorer-grid",
        steps: Array.from({ length: EXPLORER_GRID_POINTS }, (_, i) => ({
          label: `explorer-grid[${i}]`,
          args: pt("explorer_grid", i),
        })),
        compare: ELEMENT_COMPARE,
        census: { path: "role" },
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 整条任务栏逐点扫描：各字段比较，另核对两侧 role 词表（census）。
        label: "taskbar-sweep",
        steps: Array.from({ length: TASKBAR_SWEEP_POINTS }, (_, i) => ({
          label: `taskbar-sweep[${i}]`,
          args: pt("taskbar_sweep", i),
        })),
        compare: ELEMENT_COMPARE,
        census: { path: "role" },
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "desktop-icon-grid",
        steps: DESKTOP_ICON_GRID.map(([x, y], i) => ({
          label: `desktop-icon-grid[${i}](${x},${y})`,
          args: [x, y],
        })),
        compare: ELEMENT_COMPARE,
        census: { path: "role" },
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
    ],
  },
  {
    name: "readElement",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "readElement(ref) expects a string",
        },
      },
      {
        label: "bogus-ref",
        args: ["bogus-ref-97"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "empty-ref",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 伪 ref：从未注册过的 ptr: token（不得解引用、不得崩溃）
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "ptr-ref-zero",
        args: ["ptr:0:0x0"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "rt-ref-unknown-pid",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "rt-ref-malformed",
        args: ["rt:0:1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 真实 ref：同一隔离进程内 elementAtPoint → readElement(ref)，完整键集 + 除易变键外逐值精确
        label: "real-ref-taskbar-center",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-taskbar-left",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_left"), compare: ELEMENT_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-desktop-icon",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: [70, 55], compare: ELEMENT_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-explorer-window",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_window"), compare: ELEMENT_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
          { label: "readElement-again", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 命令栏 AppBar 元素经 readElement 回读：role 必须与 elementAtPoint 一致（全量键 + 除易变键外逐值精确）
        label: "real-ref-explorer-commandbar",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_commandbar"), compare: ELEMENT_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 去掉 :generation:N 的 ref：官方实测严格按完整 ref 串查表、不回落无代次键，readElement 返回 null
        // （见真机落盘基线 win97-*-w10baseline-full.json；此前注释引用蓝图双索引措辞易误导为可解析，已更正）。
        label: "ref-no-generation",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_COMPARE },
          { label: "readElement", args: [{ $dyn: "no_generation", from: refOf(0) }], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 元素生命周期：fromToken → release 后再 readElement(同 ref)，两侧缓存语义必须一致
        label: "read-after-release",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_left"), compare: ELEMENT_COMPARE },
          { label: "winAxElementFromToken", method: "winAxElementFromToken", args: [refOf(0)], compare: TOKEN_COMPARE },
          { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {} },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE },
        ],
        compare: ELEMENT_COMPARE,
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "getWindowId",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "getWindowId(ref) expects a string",
        },
      },
      {
        label: "bogus-ref",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "number",
        },
      },
      {
        label: "empty-ref",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "rt-ref-malformed",
        args: ["rt:0:1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 同一桌面同一元素 → 顶层窗口句柄逐值精确
        label: "real-ref-taskbar-center",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-desktop-icon",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: [70, 55], compare: ELEMENT_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-explorer-window",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_window"), compare: ELEMENT_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-explorer-commandbar",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_commandbar"), compare: ELEMENT_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "winAxElementFromToken",
    milestone: "W11",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "winAxElementFromToken(ref) expects a string",
        },
      },
      {
        label: "no-arg",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "winAxElementFromToken(ref) expects a string",
        },
      },
      {
        label: "null-arg",
        args: [null],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "empty-string",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "unknown-token",
        args: ["ptr:0:DEADBEEF"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        // 从未注册过的 ptr: token（蓝图：查不到返 token_unknown；键集与错误键名逐键比对）
        label: "ptr-token-dead",
        args: ["ptr:1234:0xdeadbeef"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "rt-token-unknown-pid",
        args: ["rt:999999:1-2-3"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "rt-token-malformed",
        args: ["rt:0:1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 真实 rt: ref：同进程 elementAtPoint → fromToken(ref)，ok 逐值精确、element 指针只比类型。
        // COM 引用计数严格配对：fromToken 每次返回一个独立 AddRef 句柄，用例末尾必须 winAxElementRelease 一次，
        // 否则常驻宿主（官方与我方各一个长生命周期进程）每跑一轮就泄漏一个元素引用。
        label: "real-rt-ref",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_center"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
            expect: { kind: "sync_return", check: (v) => v && v.ok === true && typeof v.element === "bigint" },
          },
          { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: TOKEN_COMPARE,
        singleExpect: { kind: "sync_return", check: (v) => v && v.ok === true && typeof v.element === "bigint" },
      },
      {
        // 去掉 :generation:N 的 rt: ref：官方实测严格全串匹配，返回 {ok:false, reason:"token_unknown"}
        // （随后 winAxElementRelease 返回 false），不回落无代次宿主键（见真机落盘基线 win97-*-w10baseline-full.json）。
        label: "real-rt-ref-no-generation",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_left"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            args: [{ $dyn: "no_generation", from: refOf(0) }],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: TOKEN_COMPARE,
        singleExpect: { kind: "sync_return" },
      },
      {
        // 指向活跃元素的 ptr: token（官方 MSVC snprintf("ptr:%d:%p") 形态：16 位大写零填充、无 0x）：
        // fromToken(realRef).element → ptr:<pid>:%p → 再喂给 fromToken，逐值比对两侧的解析结果
        // （是否解析回同一元素以两侧一致为准，不预设；若解析成功，第二个句柄同样在末尾配对释放）。
        label: "ptr-token-live",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_center"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          {
            label: "winAxElementFromToken",
            args: [{ $dyn: "ptr_token", from: handleOf(1), pidFrom: { $step: 0, $path: "ownerPid" } }],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease#1", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
          { label: "winAxElementRelease#2", method: "winAxElementRelease", args: [handleOf(2)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: TOKEN_COMPARE,
        singleExpect: { kind: "sync_return" },
      },
      {
        // 同上，但 ptr: 采用非规范的 0x 前缀形态（官方 %p 永不产出），甄别两侧十六进制解析口径是否一致
        label: "ptr-token-live-0x-prefix",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_start"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          {
            label: "winAxElementFromToken",
            args: [{ $dyn: "ptr_token", style: "0x", from: handleOf(1), pidFrom: { $step: 0, $path: "ownerPid" } }],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease#1", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
          { label: "winAxElementRelease#2", method: "winAxElementRelease", args: [handleOf(2)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: TOKEN_COMPARE,
        singleExpect: { kind: "sync_return" },
      },
      {
        // 同一 ref 连续两次 fromToken：返回的元素指针必须稳定（引用计数不得导致指针变化或重复注册）；
        // 两次 fromToken 各取得一个独立 AddRef 句柄，末尾逐个配对 release，避免常驻宿主引用泄漏
        label: "twice-same-ref",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_right"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          {
            label: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease#1", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
          { label: "winAxElementRelease#2", method: "winAxElementRelease", args: [handleOf(2)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: TOKEN_COMPARE,
        invariants: [INV_TOKEN_STABLE],
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "winAxElementRelease",
    milestone: "W11",
    cases: [
      {
        label: "zero-handle",
        args: [0n],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "no-arg",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "number-handle",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "string-handle",
        args: ["0"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 真实句柄：elementAtPoint → fromToken(ref) → release(element)，返回值逐值精确（1 次 AddRef 对 1 次 Release）
        label: "real-handle",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_center"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken",
            method: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        // 同一元素连续两次 release：先调用两次 winAxElementFromToken 取得两个独立 AddRef 句柄，再依次配对
        // winAxElementRelease 两次。绝不对同一个裸 COM 指针做欠计数的 double-release——第二次 Release 会把
        // 元素缓存持有的最后 1 次引用降为 0 并销毁对象，在启用 CleanupAddon → ClearElementCache 的实现里
        // 会直接触发 UAF / 0xC0000005；那样的崩溃测的是探针自己制造的 UB，不是两侧行为差异。
        label: "real-handle-twice",
        steps: [
          {
            label: "elementAtPoint",
            method: "elementAtPoint",
            args: pt("taskbar_left"),
            compare: ELEMENT_COMPARE,
            expect: { kind: "sync_return", check: isElementOrNull },
          },
          {
            label: "winAxElementFromToken#1",
            method: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          {
            label: "winAxElementFromToken#2",
            method: "winAxElementFromToken",
            args: [refOf(0)],
            compare: TOKEN_COMPARE,
          },
          { label: "winAxElementRelease#1", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
          { label: "winAxElementRelease#2", method: "winAxElementRelease", args: [handleOf(2)], compare: {}, expect: EXPECT_BOOL },
        ],
        compare: {},
        invariants: [INV_TOKEN_STABLE],
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  // =========================================================================
  // W12 — WGC 截屏 / 复合截图 / 锁屏门禁 / UWP 图标（8 项）
  // =========================================================================
  {
    name: "isScreenCaptureSupported",
    milestone: "W12",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
      {
        label: "extra-args",
        args: [1, "x", null],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "screenCaptureStatus",
    milestone: "W12",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => ["granted", "unknown", "denied"].includes(v),
        },
      },
      {
        label: "extra-args",
        args: [1, "x", null],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => ["granted", "unknown", "denied"].includes(v),
        },
      },
    ],
  },
  {
    name: "screenCaptureProbeWindows",
    milestone: "W12",
    needsLiveFacts: true,
    cases: [
      {
        label: "default",
        args: [],
        singleExpect: STRICT_READ_EXPECTS.screenCaptureProbeWindows,
        invariants: [
          {
            label: "完整 10 键集 + 无名窗 title 为 null 非空串 + layer 按 WS_EX_TOPMOST 赋 1/0",
            check: (vals, liveFacts) => {
              const arr = vals[0];
              if (!Array.isArray(arr)) return false;
              const factsById = new Map((liveFacts?.windows ?? []).map((w) => [w.h, w]));
              for (const e of arr) {
                if (!e || typeof e !== "object") return false;
                const keys = Object.keys(e).sort();
                if (
                  keys.length !== PROBE_WINDOW_REQUIRED_KEYS.length ||
                  keys.some((k, idx) => k !== PROBE_WINDOW_REQUIRED_KEYS[idx])
                ) {
                  return false;
                }
                if (e.title !== null && (typeof e.title !== "string" || e.title.length === 0)) return false;
                if (e.layer !== 0 && e.layer !== 1) return false;
                const fw = factsById.get(e.windowId);
                if (fw) {
                  const wantLayer = (fw.ex & WS_EX.TOPMOST) !== 0 ? 1 : 0;
                  if (e.layer !== wantLayer) return false;
                }
              }
              return true;
            },
          },
        ],
      },
    ],
  },
  {
    name: "captureMonitorPngAsync",
    milestone: "W12",
    cases: [
      {
        label: "primary-full",
        args: [{ $live: "primaryBounds" }],
        asyncCapMs: 10000,
        compare: { shapeOnlyBuffer: true },
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === true && v.format === "png" && isPngBytes(v.data) && v.width > 0 && v.height > 0),
        },
        invariants: [
          {
            label: "主屏全边界返回有效 PNG（magic 89 50 4E 47）且宽高为正",
            check: (vals) => {
              const v = vals[0];
              return Boolean(v && v.ok === true && v.format === "png" && isPngBytes(v.data) && v.width > 0 && v.height > 0);
            },
          },
        ],
      },
      {
        label: "bogus-monitor",
        args: [999999],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false) },
      },
      {
        label: "invalid-bounds-arity3",
        args: [[0, 0, 100]],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target") },
      },
      {
        label: "invalid-bounds-zero",
        args: [[0, 0, 0, 0]],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target") },
      },
      {
        label: "invalid-bounds-subrect",
        args: [[0, 0, 64, 64]],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target") },
      },
      {
        label: "oversize-bounds",
        args: [[0, 0, 16385, 16385]],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false && (v.error === "invalid_target" || v.error === "too_large")),
        },
      },
    ],
  },
  {
    name: "captureWindowImage",
    milestone: "W12",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999999],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "sync_return", check: (v) => v === null || Buffer.isBuffer(v) },
      },
      {
        label: "zero-hwnd",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "live-window",
        args: [{ $live: "realWindow", $path: "h" }],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "sync_return", check: (v) => v === null || Buffer.isBuffer(v) },
      },
    ],
  },
  {
    name: "captureWindowPngVerifiedAsync",
    milestone: "W12",
    cases: [
      {
        label: "zero-hwnd",
        args: [0],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false) },
      },
      {
        label: "bogus-hwnd",
        args: [999999999, 999999, "C:\\nope\\nope.exe", [0, 0, 100, 100]],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target") },
      },
      {
        label: "live-valid",
        args: [
          { $live: "realWindow", $path: "h" },
          { $live: "realWindow", $path: "pid" },
          { $live: "realWindow", $path: "exe" },
          { $live: "realWindow", $path: "exb" },
        ],
        asyncCapMs: 10000,
        compare: { shapeOnlyBuffer: true },
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === true && v.format === "png" && isPngBytes(v.data) && v.width > 0 && v.height > 0),
        },
        invariants: [
          {
            label: "真实窗口 verified 抓图返回有效 PNG",
            check: (vals) => {
              const v = vals[0];
              return Boolean(v && v.ok === true && v.format === "png" && isPngBytes(v.data) && v.width > 0 && v.height > 0);
            },
          },
        ],
      },
      {
        label: "live-wrong-pid",
        args: [
          { $live: "realWindow", $path: "h" },
          999999,
          { $live: "realWindow", $path: "exe" },
          { $live: "realWindow", $path: "exb" },
        ],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false) },
      },
      {
        label: "live-wrong-bounds",
        args: [
          { $live: "realWindow", $path: "h" },
          { $live: "realWindow", $path: "pid" },
          { $live: "realWindow", $path: "exe" },
          { $live: "realWindow", $path: "exb", $delta: [1, 0, 0, 0] },
        ],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === false) },
      },
    ],
  },
  {
    name: "captureWindowPngCompositeAsync",
    milestone: "W12",
    cases: [
      {
        label: "bad-arg",
        args: ["x"],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target"),
        },
      },
      {
        label: "missing-expectedCanonicalBundleId",
        args: [
          {
            root: {
              windowId: 12345,
              pid: 1234,
              expectedBounds: [0, 0, 100, 100],
            },
            popups: [],
          },
        ],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target"),
        },
      },
      {
        label: "popups-over-64",
        args: [
          {
            root: {
              windowId: 12345,
              pid: 1234,
              expectedCanonicalBundleId: "C:\\Windows\\System32\\notepad.exe",
              expectedBounds: [0, 0, 100, 100],
            },
            popups: POPUPS_OVER_64,
          },
        ],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false && v.error === "invalid_target"),
        },
      },
      {
        label: "bogus-root",
        args: [
          {
            root: {
              windowId: 999999123,
              pid: 999999,
              expectedCanonicalBundleId: "C:\\nope\\nope.exe",
              expectedBounds: [0, 0, 100, 100],
            },
            popups: [],
          },
        ],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false),
        },
      },
      {
        label: "live-root-empty-popups",
        args: [
          {
            root: {
              windowId: { $live: "realWindow", $path: "h" },
              pid: { $live: "realWindow", $path: "pid" },
              expectedCanonicalBundleId: { $live: "realWindow", $path: "exe" },
              expectedBounds: { $live: "realWindow", $path: "exb" },
            },
            popups: [],
          },
        ],
        asyncCapMs: 10000,
        compare: { shapeOnlyBuffer: true },
        singleExpect: {
          kind: "promise_resolved",
          check: (v) =>
            Boolean(
              v &&
                v.ok === true &&
                v.format === "png" &&
                isPngBytes(v.data) &&
                Array.isArray(v.captured) &&
                v.captured.length === 1 &&
                Array.isArray(v.gaps) &&
                v.gaps.length === 0,
            ),
        },
        invariants: [
          {
            label: "真实窗口 + 空 popups 返回 ok:true、PNG 有效且 captured.length===1、gaps===[]",
            check: (vals) => {
              const v = vals[0];
              return Boolean(
                v &&
                  v.ok === true &&
                  v.format === "png" &&
                  isPngBytes(v.data) &&
                  Array.isArray(v.captured) &&
                  v.captured.length === 1 &&
                  Array.isArray(v.gaps) &&
                  v.gaps.length === 0,
              );
            },
          },
        ],
      },
    ],
  },
  {
    name: "applicationIconPngAsync",
    milestone: "W12",
    cases: [
      {
        label: "zero-pid",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "negative-pid",
        args: [-1],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "non-numeric-pid",
        args: ["123"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bogus-pid",
        args: [999999999],
        compare: { shapeOnlyBuffer: true },
        singleExpect: { kind: "promise_resolved", check: (v) => v === null },
      },
      {
        label: "live-explorer-window",
        args: [
          { $live: "explorerWindow", $path: "pid" },
          { $live: "explorerWindow", $path: "h" },
        ],
        asyncCapMs: 10000,
        compare: { compareMode: "type_only" },
        singleExpect: { kind: "promise_resolved", check: isPngBase6432 },
        invariants: [
          {
            label: "explorer 真实窗口返回合法 32×32 PNG base64",
            check: (vals) => isPngBase6432(vals[0]),
          },
        ],
      },
      {
        label: "live-notepad-window",
        args: [
          { $live: "notepadWindow", $path: "pid" },
          { $live: "notepadWindow", $path: "h" },
        ],
        asyncCapMs: 10000,
        compare: { compareMode: "type_only" },
        singleExpect: { kind: "promise_resolved", check: isPngBase6432 },
        invariants: [
          {
            label: "notepad 真实窗口返回合法 32×32 PNG base64",
            check: (vals) => isPngBase6432(vals[0]),
          },
        ],
      },
    ],
  },

  // =========================================================================
  // W13 — 多格式剪贴板与常驻 ProvidedPaste 引擎（6 项）
  // =========================================================================
  {
    name: "readClipboardTextAsync",
    milestone: "W13",
    cases: [
      {
        label: "default",
        args: [],
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => v && typeof v.ok === "boolean",
        },
      },
      {
        label: "roundtrip-empty",
        steps: [
          { label: "write-empty", method: "writeClipboardTextAsync", args: [""], compare: {} },
          { label: "read-empty", method: "readClipboardTextAsync", args: [], compare: {} },
        ],
        invariants: [
          {
            label: "空串写入后回读 ok:true 且 text===\"\"",
            check: (vals) => Boolean(vals[0]?.ok === true && vals[1]?.ok === true && vals[1]?.text === ""),
          },
        ],
      },
      {
        label: "roundtrip-ascii",
        steps: [
          { label: "write-ascii", method: "writeClipboardTextAsync", args: ["win97-clip-ascii-42"], compare: {} },
          { label: "read-ascii", method: "readClipboardTextAsync", args: [], compare: {} },
        ],
        invariants: [
          {
            label: "ASCII 写入后回读逐字符一致",
            check: (vals) => Boolean(vals[0]?.ok === true && vals[1]?.ok === true && vals[1]?.text === "win97-clip-ascii-42"),
          },
        ],
      },
      {
        label: "roundtrip-unicode-zh",
        steps: [
          { label: "write-unicode", method: "writeClipboardTextAsync", args: ["Win97 剪贴板 中文 🚀\r\n第二行"], compare: {} },
          { label: "read-unicode", method: "readClipboardTextAsync", args: [], compare: {} },
        ],
        invariants: [
          {
            label: "Unicode/中文写入后回读逐字符一致",
            check: (vals) => Boolean(vals[0]?.ok === true && vals[1]?.ok === true && vals[1]?.text === "Win97 剪贴板 中文 🚀\r\n第二行"),
          },
        ],
      },
    ],
  },
  {
    name: "writeClipboardTextAsync",
    milestone: "W13",
    cases: [
      {
        label: "bad-arg-number",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "writeClipboardTextAsync(text) expects one string",
        },
      },
      {
        label: "bad-arg-empty",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "writeClipboardTextAsync(text) expects one string",
        },
      },
      {
        label: "empty-string",
        args: [""],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true) },
      },
      {
        label: "ascii",
        args: ["win97-write-ascii"],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true) },
      },
      {
        label: "unicode-zh",
        args: ["Win97 写入中文测试 🎉"],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true) },
      },
    ],
  },
  {
    name: "pasteboardBeginProvidedPaste",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardBeginProvidedPaste(text, format) expects two strings",
        },
      },
      {
        label: "bad-arg-number-text",
        args: [123, "text", 0],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardBeginProvidedPaste(text, format) expects two strings",
        },
      },
      {
        label: "bad-arg-number-format",
        args: ["probe-text", 123, 0],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardBeginProvidedPaste(text, format) expects two strings",
        },
      },
      {
        label: "unsupported-format-bad",
        args: ["probe-text", "bad", 0],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => Boolean(v && v.ok === false && v.error === "unsupported_format" && v.token === 0),
        },
      },
      {
        label: "unsupported-format-sync",
        args: ["probe-text", "text/plain", 4242],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => Boolean(v && v.ok === false && v.error === "unsupported_format"),
        },
      },
      {
        label: "format-text-lifecycle",
        steps: [
          {
            label: "begin-text",
            method: "pasteboardBeginProvidedPaste",
            args: ["win97-provided-text", "text", 0],
            compare: { volatileKeys: new Set(["token"]) },
            expect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true && typeof v.token === "number" && v.token > 0) },
          },
          {
            label: "finish-text",
            method: "pasteboardFinishProvidedPaste",
            args: [{ $step: 0, $path: "token" }],
            compare: {},
            expect: { kind: "promise_resolved", check: (v) => v === true },
          },
        ],
      },
      {
        label: "format-md-lifecycle",
        steps: [
          {
            label: "begin-md",
            method: "pasteboardBeginProvidedPaste",
            args: ["**win97** 中文", "md", 0],
            compare: { volatileKeys: new Set(["token"]) },
            expect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true && typeof v.token === "number" && v.token > 0) },
          },
          {
            label: "finish-md",
            method: "pasteboardFinishProvidedPaste",
            args: [{ $step: 0, $path: "token" }],
            compare: {},
            expect: { kind: "promise_resolved", check: (v) => v === true },
          },
        ],
      },
      {
        label: "format-html-lifecycle",
        steps: [
          {
            label: "begin-html",
            method: "pasteboardBeginProvidedPaste",
            args: ["<p>win97 <b>中文</b></p>", "html", 0],
            compare: { volatileKeys: new Set(["token"]) },
            expect: { kind: "promise_resolved", check: (v) => Boolean(v && v.ok === true && typeof v.token === "number" && v.token > 0) },
          },
          {
            label: "finish-html",
            method: "pasteboardFinishProvidedPaste",
            args: [{ $step: 0, $path: "token" }],
            compare: {},
            expect: { kind: "promise_resolved", check: (v) => v === true },
          },
        ],
      },
    ],
  },
  {
    name: "pasteboardMarkProvidedPasteDispatched",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardMarkProvidedPasteDispatched(token) expects a token",
        },
      },
      {
        label: "bad-arg-string",
        args: ["1"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardMarkProvidedPasteDispatched(token) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991],
        compare: {},
        // 修复：官方 4.0.0 与 clipboard_win.cc:503 对未知 token 同步返回布尔值 false（非 {ok:false} 对象）。
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === false,
        },
      },
    ],
  },
  {
    name: "pasteboardAwaitProvidedRead",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token",
        },
      },
      {
        label: "bad-arg-string",
        args: ["1", 50],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991, 50, 10, 10],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => Boolean(v && v.ok === false && v.error === "unknown_paste_token"),
        },
      },
    ],
  },
  {
    name: "pasteboardFinishProvidedPaste",
    milestone: "W13",
    cases: [
      {
        label: "bad-args",
        args: [],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardFinishProvidedPaste(token) expects a token",
        },
      },
      {
        label: "bad-arg-string",
        args: ["1"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pasteboardFinishProvidedPaste(token) expects a token",
        },
      },
      {
        label: "unknown-token",
        args: [99999991],
        compare: {},
        singleExpect: { kind: "promise_resolved", check: (v) => v === true },
      },
    ],
  },

  // =========================================================================
  // W14 — Surface 归属 / 宿主矩阵 / 21 字段上下文 / PostMessage & UIA 10 Worker 梯（18 项）
  // =========================================================================
  // W14 深度口径：真机 Session 1 由 runner 预先拉起记事本（notepad.exe），{$live} 在主控侧同一次桌面快照里取
  // 记事本窗口 / 编辑区采样点，官方与我方各自在隔离进程内构造同一个编辑区元素的 BigInt 句柄后调用目标函数；
  // Session 0（无交互桌面）时所有 live 用例两侧同跳过记 SKIPPED。所有「真实窗口」用例都设计成对同一桌面先后
  // 执行（官方先、我方后）后返回值仍逐值可比：写值类用例先用同步 setValue 把文本复位到同一种子值。
  // 54 格宿主矩阵 / 菜单与查找对话框 Surface / 防抢焦 / 4s 看门狗 / RichEdit 直投等需要受控夹具的场景，
  // 由专项探针 probe-win-surface-host-matrix.mjs 与 probe-win-async-uia-postmessage.mjs 覆盖。
  {
    name: "enumerateSurfacesForFrame",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", "y"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers",
        },
      },
      {
        label: "bogus-frame",
        args: [999999, 12345],
        // 修复：无效 HWND 若意外返回对象，字段仍须逐值对拍。
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
      {
        // 缺参：info.Length() < 2 → 与类型错误同一条 TypeError 文案
        label: "missing-args",
        args: [999999],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers",
        },
      },
      {
        // 根句柄为 0：!root 短路，null
        label: "zero-root",
        args: [999999, 0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        // 负数 / 小数句柄：int64 截断后非有效窗口，null
        label: "negative-fractional-root",
        args: [-1, -1.5],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        // 根窗归属、Z 序和整张桌面列表一起比较。
        label: "notepad-root",
        args: [LIVE.notepadPid, LIVE.notepadH],
        compare: SURFACES_COMPARE,
        asyncCapMs: 15000,
        invariants: [
          {
            label: "surfaces[0] 为 presentation_root 且 layer 为非负整数",
            check: (values) => {
              const v = values[0];
              const first = Array.isArray(v?.surfaces) ? v.surfaces[0] : null;
              return Boolean(first && first.relation === "presentation_root" && Number.isInteger(first.layer) && first.layer >= 0);
            },
          },
        ],
        singleExpect: {
          kind: "sync_return",
          check: (v) =>
            Boolean(v) &&
            typeof v === "object" &&
            Array.isArray(v.surfaces) &&
            Array.isArray(v.independent_candidates) &&
            Array.isArray(v.decorative_summaries) &&
            Array.isArray(v.filtered) &&
            v.surfaces.every((s) => s && typeof s.surface_kind === "string" && typeof s.relation === "string" && Number.isInteger(s.layer) && s.layer >= 0) &&
            v.filtered.every((f) => f && typeof f.reason === "string"),
        },
      },
      {
        // 任务栏根窗（系统壳窗口，同一 explorer.exe 还有大量其它顶层窗 → 同 exe 多进程 / 多候选分类路径）
        // 修复（W17 第 2 轮终验）：实参原写作字面量 { $dyn: "explorerPid" }——那是本文件 DYN 别名表的键名，不是引擎
        // resolveDyn 认识的名称（引擎抛 unknown $dyn），本例自 W16 起一直两侧同跳过。改用别名 DYN.explorerPid
        // （引擎名 pid_of + image: "explorer.exe"）；compare / singleExpect 未改动。
        label: "taskbar-root",
        args: [DYN.explorerPid, LIVE.taskbarH],
        compare: SURFACES_COMPARE,
        asyncCapMs: 15000,
        singleExpect: {
          kind: "sync_return",
          check: (v) => Boolean(v) && typeof v === "object" && Array.isArray(v.surfaces),
        },
      },
      {
        // pid 与根窗属主不符：两侧对「pid 不匹配的有效窗口」的归类必须一致
        // 修复（W17 第 2 轮终验）：实参原写作字面量 { $dyn: "selfPid" }（同上，别名键名而非引擎名），改用
        // DYN.selfPid（引擎名 self_pid，即各隔离宿主自己的进程 pid，与记事本根窗属主必然不符）。
        label: "notepad-root-foreign-pid",
        args: [DYN.selfPid, LIVE.notepadH],
        compare: SURFACES_COMPARE,
        asyncCapMs: 15000,
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || (Boolean(v) && typeof v === "object" && Array.isArray(v.surfaces)),
        },
      },
      {
        // 连续两次：同一桌面同一根窗的归属结果必须自洽（consistency 只比同一侧的两次返回）
        label: "notepad-root-twice",
        steps: [
          { label: "enumerateSurfacesForFrame#1", args: [LIVE.notepadPid, LIVE.notepadH] },
          { label: "enumerateSurfacesForFrame#2", args: [LIVE.notepadPid, LIVE.notepadH] },
        ],
        compare: SURFACES_COMPARE,
        consistency: true,
        asyncCapMs: 15000,
        singleExpect: { kind: "sync_return", check: (v) => Boolean(v) && typeof v === "object" && Array.isArray(v.surfaces) },
      },
    ],
  },
  {
    name: "classifyPostMessageDelivery",
    milestone: "W14",
    cases: [
      {
        // 修复（W14d 真机基线核对）：官方 4.0.0 对 hwnd === 0 同步返回布尔 false（r3 win97 x64/arm64 两侧
        // origTyped 均为 ["b",false]），不是 {delivery,host} 对象；旧 singleExpect 按「dropped 对象」断言会把
        // 对齐官方的实现误判 FAIL。
        label: "zero-hwnd",
        args: [0, "mouse_click"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, "mouse_click"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
      {
        label: "missing-args",
        args: [999999123],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
      {
        label: "bad-hwnd-type",
        args: ["999999123", "mouse_click"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
      {
        label: "bad-kind-type",
        args: [999999123, 0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
      {
        // 官方 kind 词表之外的字符串
        label: "unknown-kind",
        args: [999999123, "bogus_kind_97"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
      {
        // bogus 句柄 × 全部 6 个 kind：两侧逐格一致（无窗口时类名为空 → 走 unknown / 默认分支）
        label: "bogus-hwnd-all-kinds",
        steps: W14_KINDS.map((kind) => ({ label: `bogus:${kind}`, args: [999999123, kind] })),
        compare: {},
        census: { path: "host" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
      {
        // 真实记事本（Win11 24H2 新记事本 = WinUIDesktopWin32WindowClass）× 6 kind：逐格逐值精确，
        // 两侧 host 词表（census）必须相等
        label: "notepad-all-kinds",
        steps: W14_KINDS.map((kind) => ({ label: `notepad:${kind}`, args: [LIVE.notepadH, kind] })),
        compare: {},
        census: { path: "host" },
        invariants: [
          {
            label: "6 个 kind 全部返回 {delivery ∈ {deliverable,dropped}, host}",
            check: (values) =>
              values.length === W14_KINDS.length &&
              values.every((v) => v && (v.delivery === "deliverable" || v.delivery === "dropped") && typeof v.host === "string"),
          },
        ],
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
      {
        // 任务栏（Shell_TrayWnd，系统壳）× 6 kind
        label: "taskbar-all-kinds",
        steps: W14_KINDS.map((kind) => ({ label: `taskbar:${kind}`, args: [LIVE.taskbarH, kind] })),
        compare: {},
        census: { path: "host" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
      {
        // 连续两次：纯函数（类名 → 策略）必须自洽
        label: "notepad-consistency",
        steps: [
          { label: "classify#1", args: [LIVE.notepadH, "mouse_click"] },
          { label: "classify#2", args: [LIVE.notepadH, "mouse_click"] },
        ],
        compare: {},
        consistency: true,
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.delivery === "string" && typeof v.host === "string",
        },
      },
    ],
  },
  {
    name: "frameWindowContext",
    milestone: "W14",
    cases: [
      {
        label: "bogus-hwnd",
        args: [999999123],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "bad-hwnd-type",
        args: ["999999123"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "zero-hwnd",
        args: [0],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        label: "negative-hwnd",
        args: [-5],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === null },
      },
      {
        // 真实记事本窗口：句柄、PID、目标进程启动时间逐值；宿主 producer 与窗口代数留痕。
        label: "notepad-hwnd",
        args: [LIVE.notepadH],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        singleExpect: { kind: "sync_return", check: (v) => v === null || isFrameContext(v) },
      },
      {
        // 任务栏窗口：可见、启用、非最小化、非菜单、非模态
        label: "taskbar-hwnd",
        args: [LIVE.taskbarH],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        invariants: [
          {
            label: "任务栏 visible===true 且 enabled===true 且 minimized===false 且 is_menu===false",
            check: (values) => {
              const v = values[0];
              return Boolean(v) && v.visible === true && v.enabled === true && v.minimized === false && v.is_menu === false;
            },
          },
        ],
        singleExpect: { kind: "sync_return", check: (v) => v === null || isFrameContext(v) },
      },
      {
        // 最小化窗口（fixture：最小化的 powershell）：minimized===true 且 visible 仍为 true（IsWindowVisible 不排 iconic）
        label: "minimized-window-hwnd",
        args: [{ $live: "minimizedWindow", $path: "h" }],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        singleExpect: { kind: "sync_return", check: (v) => v === null || isFrameContext(v) },
      },
      {
        // 连续两次：同一窗口的上下文快照必须自洽
        label: "notepad-twice",
        steps: [
          { label: "frameWindowContext#1", args: [LIVE.notepadH] },
          { label: "frameWindowContext#2", args: [LIVE.notepadH] },
        ],
        compare: { volatileKeys: VOLATILE_WINDOW_KEYS, normalizeDynamicStrings: true },
        consistency: true,
        singleExpect: { kind: "sync_return", check: (v) => v === null || isFrameContext(v) },
      },
    ],
  },
  {
    name: "postMessageClickAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3, "left", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects numbers, a button string, and a click count",
        },
      },
      {
        // 官方 4.0.0 真机基线（r3 x64/arm64 一致）：无效目标同步返回普通对象 {ok:false,error:"invalid_target"}，
        // 不是 Promise。旧 singleExpect 写成 promise_resolved 会对齐官方的实现误判 FAIL。
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10, "left", 1],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [999999123, 999999, 10, 10, "left"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects numbers, a button string, and a click count",
        },
      },
      {
        // 官方 4.0.0 真机实证：windowId === 0 同步返回 false
        label: "zero-hwnd",
        args: [0, 0, 10, 10, "left", 1],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "nan-coordinates",
        args: [999999123, 999999, NaN, 10, "left", 1],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 真实记事本：pid 与窗口属主不符 → 两侧的错误码必须一致
        label: "notepad-foreign-pid",
        args: [LIVE.notepadH, 999999, LIVE.cx, LIVE.cy, "left", 1],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 真实记事本：非法键名 / 非法点击数（确定性错误路径）
        label: "notepad-invalid-button",
        args: [LIVE.notepadH, LIVE.notepadPid, LIVE.cx, LIVE.cy, "bogus_button_97", 1],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 官方 4.0.0 真机实证：clicks === 0 同步返回 false
        label: "notepad-zero-clicks",
        args: [LIVE.notepadH, LIVE.notepadPid, LIVE.cx, LIVE.cy, "left", 0],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        // 真实记事本编辑区单击（左右中三键各一次）：返回结构逐值精确
        label: "notepad-left-click",
        args: [LIVE.notepadH, LIVE.notepadPid, LIVE.cx, LIVE.cy, "left", 1],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "postMessageKeyAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "a"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "enter"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [999999123, 999999],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        label: "zero-hwnd",
        args: [0, 0, "enter"],
        compare: {},
        singleExpect: { check: EXPECT_FAIL_OBJECT.check },
      },
      {
        label: "bad-chord-type",
        args: [999999123, 999999, 13],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        // 真实记事本：空 chord / 未知键名（确定性错误路径，不会向系统注入任何输入）
        label: "notepad-empty-chord",
        args: [LIVE.notepadH, LIVE.notepadPid, ""],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "notepad-unknown-key",
        args: [LIVE.notepadH, LIVE.notepadPid, "bogus_key_97"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 真实记事本：无副作用的单键 shift 与组合键 ctrl+shift
        label: "notepad-shift",
        args: [LIVE.notepadH, LIVE.notepadPid, "shift"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
      {
        label: "notepad-ctrl-shift",
        args: [LIVE.notepadH, LIVE.notepadPid, "ctrl+shift"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "postMessageCharAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageCharAsync(windowId, pid, text, elementRef?) expects numbers and strings",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "a"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [999999123, 999999],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageCharAsync(windowId, pid, text, elementRef?) expects numbers and strings",
        },
      },
      {
        label: "bad-text-type",
        args: [999999123, 999999, 65],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageCharAsync(windowId, pid, text, elementRef?) expects numbers and strings",
        },
      },
      {
        // 官方 4.0.0 真机实证：第 4 参为非字符串但 windowId 为假句柄时，先同步返回 {ok:false,error} 而非抛 TypeError
        label: "bad-element-ref-type",
        args: [999999123, 999999, "a", 42],
        compare: {},
        singleExpect: { kind: "sync_return", check: EXPECT_FAIL_OBJECT.check },
      },
      {
        // 真实记事本：空文本（确定性错误路径）
        label: "notepad-empty-text",
        args: [LIVE.notepadH, LIVE.notepadPid, ""],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 真实记事本：投递 ASCII + 中文文本（两侧先后各投递一次，返回值与投递状态逐值精确）
        label: "notepad-text",
        args: [LIVE.notepadH, LIVE.notepadPid, "w14-probe-中文"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
      {
        // 真实记事本：未知 elementRef（官方对未知 ref 的拒绝口径两侧必须一致）
        label: "notepad-unknown-element-ref",
        args: [LIVE.notepadH, LIVE.notepadPid, "w14", "bogus-ref-97"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
    ],
  },
  {
    name: "postMessageScrollAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "down", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageScrollAsync(windowId, pid, direction, amount) expects numbers, a direction string, and an amount",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, "down", 1],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [999999123, 999999, "down"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageScrollAsync(windowId, pid, direction, amount) expects numbers, a direction string, and an amount",
        },
      },
      {
        label: "bad-direction-type",
        args: [999999123, 999999, 1, 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageScrollAsync(windowId, pid, direction, amount) expects numbers, a direction string, and an amount",
        },
      },
      {
        // 真实记事本：四方向 × 1 单位（确定性错误路径：未知方向 / 0 与负数幅度）
        label: "notepad-unknown-direction",
        args: [LIVE.notepadH, LIVE.notepadPid, "sideways_97", 1],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "notepad-zero-amount",
        args: [LIVE.notepadH, LIVE.notepadPid, "down", 0],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        label: "notepad-negative-amount",
        args: [LIVE.notepadH, LIVE.notepadPid, "down", -3],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        label: "notepad-down",
        args: [LIVE.notepadH, LIVE.notepadPid, "down", 1],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
      {
        label: "notepad-up",
        args: [LIVE.notepadH, LIVE.notepadPid, "up", 2],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "postMessageDragAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3, 4, 5],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects numbers",
        },
      },
      {
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10, 20, 20],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [999999123, 999999, 10, 10, 20],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects numbers",
        },
      },
      {
        label: "nan-coordinate",
        args: [999999123, 999999, NaN, 10, 20, 20],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_FAIL_OBJECT.check(v) },
      },
      {
        // 真实记事本：编辑区内短距离拖选（起点终点都在编辑区，不会触碰菜单 / 标签栏）
        label: "notepad-drag",
        args: [LIVE.notepadH, LIVE.notepadPid, LIVE.cx, LIVE.cy, { $live: "realWindowCenter", $path: "0", $add: 60 }, { $live: "realWindowCenter", $path: "1", $add: 20 }],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "elementPatternCallAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x", 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
        },
      },
      {
        label: "unknown-pattern-sync-false",
        args: [1n, 999999123, "unknown_pattern_97"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === false,
        },
      },
      {
        // number 而非 bigint 的 elementRef → TypeError（官方严格 IsBigInt）
        label: "number-ref",
        args: [1, 999999123, "invoke"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
        },
      },
      {
        label: "bad-host-type",
        args: [1n, "999999123", "invoke"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
        },
      },
      {
        label: "bad-pattern-type",
        args: [1n, 999999123, 7],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects a bigint, a number, and a pattern string",
        },
      },
      {
        // 空句柄 × 官方认识的 pattern 名：无元素可调用时的同步 / 异步口径与返回两侧必须一致
        label: "zero-handle-known-pattern",
        args: [0n, 999999123, "invoke"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        // 真实编辑区元素 × pattern 词表：官方认识的 pattern 异步返回 {ok,result,pattern_absent}，不认识的同步 false
        label: "notepad-edit-patterns",
        steps: editChain(
          W14_PATTERN_NAMES.map((pattern, i) => ({
            label: `elementPatternCallAsync:${pattern}`,
            args: [handleOf(1), HOST_H, pattern],
            asyncCapMs: 6000,
            expect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
          })),
        ),
        compare: { volatileKeys: new Set(["element"]) },
        fixture: EDIT_FIXTURE,
        census: { path: "result" },
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        // 宿主窗口 id 与元素所属窗口不符
        label: "notepad-edit-foreign-host",
        steps: editChain([{ label: "elementPatternCallAsync:invoke@foreignHost", args: [handleOf(1), 999999123, "invoke"], asyncCapMs: 6000, expect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) } }]),
        compare: { volatileKeys: new Set(["element"]) },
        fixture: EDIT_FIXTURE,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
    ],
  },
  {
    name: "elementValueReadAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number",
        },
      },
      {
        // 官方 4.0.0 真机基线（r3 x64/arm64 一致）：空句柄同步返回 {ok:false,value:null}，不是 Promise。
        label: "zero-handle",
        args: [0n, 999999123],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        label: "missing-args",
        args: [0n],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number",
        },
      },
      {
        label: "number-ref",
        args: [0, 999999123],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number",
        },
      },
      {
        // 真实编辑区元素：先用同步 setValue 复位到同一文本，再异步读回 → 两侧 value 逐值一致
        label: "notepad-edit-read",
        steps: editChain([
          { label: "setValue(seed)", method: "setValue", args: [refOf(0), "W14-read-seed"], compare: {}, expect: EXPECT_AX_RESULT },
          { label: "elementValueReadAsync", args: [handleOf(1), HOST_H], asyncCapMs: 6000, expect: EXPECT_RESULT_OBJECT },
        ]),
        compare: {},
        fixture: EDIT_FIXTURE,
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "setValueReadbackAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: [1, "x", 2],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "setValueReadbackAsync(elementRef, hostWindowId, value) expects a bigint, a number, and a string",
        },
      },
      {
        // 官方 4.0.0 真机基线（r3 x64/arm64 一致）：空句柄同步返回 {ok:false,writeOk:false,before:null,after:null}。
        label: "zero-handle",
        args: [0n, 999999123, "x"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => Boolean(v) && v.ok === false && v.writeOk === false && "before" in v && "after" in v },
      },
      {
        label: "missing-args",
        args: [0n, 999999123],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "setValueReadbackAsync(elementRef, hostWindowId, value) expects a bigint, a number, and a string",
        },
      },
      {
        label: "bad-value-type",
        args: [0n, 999999123, 42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "setValueReadbackAsync(elementRef, hostWindowId, value) expects a bigint, a number, and a string",
        },
      },
      {
        // 真实编辑区元素：先 setValue 复位到 "W14-before"，再 setValueReadbackAsync 写 "W14-after" →
        // before / after / writeOk / path / focus_unchanged / dispatch_status 逐值精确；随后读回必须等于写入值
        label: "notepad-edit-write-readback",
        steps: editChain([
          { label: "setValue(seed-before)", method: "setValue", args: [refOf(0), "W14-before"], compare: {}, expect: EXPECT_AX_RESULT },
          { label: "setValueReadbackAsync(W14-after)", args: [handleOf(1), HOST_H, "W14-after"], asyncCapMs: 6000, expect: EXPECT_RESULT_OBJECT },
          { label: "elementValueReadAsync(after)", method: "elementValueReadAsync", args: [handleOf(1), HOST_H], asyncCapMs: 6000, expect: EXPECT_RESULT_OBJECT },
        ]),
        compare: {},
        fixture: EDIT_FIXTURE,
        invariants: [
          {
            // 写入成功时读回值必须等于写入值（写不进去时官方 / 我方同不满足才不算差异，故以 writeOk 为条件）
            label: "writeOk===true 时 before===W14-before 且 after===W14-after 且随后读回 === W14-after",
            check: (values) => {
              const w = values[2];
              if (!w || w.ok !== true || w.writeOk !== true) return true;
              const r = values[3];
              return w.before === "W14-before" && w.after === "W14-after" && Boolean(r) && r.ok === true && r.value === "W14-after";
            },
          },
        ],
        singleExpect: { check: EXPECT_RESULT_OBJECT.check },
      },
    ],
  },
  {
    name: "hitTestInvokeAtPointAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers",
        },
      },
      {
        // 官方 4.0.0 真机基线（r3 x64/arm64 一致）：bogus 句柄同步返回 {ok:false,result:"unavailable"}。
        label: "bogus-hwnd",
        args: [999999123, 999999, 10, 10],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_RESULT_OBJECT.check(v) && typeof v.result === "string" },
      },
      {
        label: "missing-args",
        args: [999999123, 999999, 10],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers",
        },
      },
      {
        label: "zero-hwnd",
        args: [0, 0, 10, 10],
        compare: {},
        singleExpect: { check: (v) => v === false || (EXPECT_RESULT_OBJECT.check(v) && typeof v.result === "string") },
      },
      {
        // pid 与窗口属主不符
        label: "notepad-foreign-pid",
        args: [LIVE.notepadH, 999999, LIVE.cx, LIVE.cy],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        // 真实记事本编辑区：命中并可 Invoke 的元素（命中的是 RichEdit 文档，Invoke 不会打开任何对话框）
        label: "notepad-edit-point",
        args: [LIVE.notepadH, LIVE.notepadPid, LIVE.cx, LIVE.cy],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
    ],
  },
  {
    name: "invokeAcceleratorAsync",
    milestone: "W14",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, "a"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        // 官方 4.0.0 真机基线（r3 x64/arm64 一致）：bogus 句柄同步返回 {ok:false,result:"unavailable"}。
        label: "bogus-hwnd",
        args: [999999123, 999999, "ctrl+s"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => EXPECT_RESULT_OBJECT.check(v) && typeof v.result === "string" },
      },
      {
        label: "missing-args",
        args: [999999123, 999999],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        label: "bad-chord-type",
        args: [999999123, 999999, 13],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string",
        },
      },
      {
        // 真实记事本：不匹配任何 UIA AcceleratorKey 的 chord → 两侧的 miss / unavailable 口径必须一致，
        // 且不会触发任何菜单动作（避免官方先执行打开对话框、我方后执行时桌面状态已变）
        label: "notepad-unmatched-chord",
        args: [LIVE.notepadH, LIVE.notepadPid, "ctrl+alt+shift+f12"],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
      {
        label: "notepad-empty-chord",
        args: [LIVE.notepadH, LIVE.notepadPid, ""],
        compare: {},
        asyncCapMs: 6000,
        singleExpect: { check: (v) => v === false || EXPECT_RESULT_OBJECT.check(v) },
      },
    ],
  },
  {
    name: "performAction",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "press"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-ref-type",
        args: [42, "press"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-action-type",
        args: ["rt:999999:1-2-3", 42],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "empty-ref",
        args: ["", "press"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef", "press"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        // 真实编辑区元素 × 官方动作别名词表（含不认识的别名）：每个别名的 ok / axError 逐值精确，
        // 两侧 axError 词表（census）必须相等
        label: "notepad-edit-alias-sweep",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          ...W14_ACTION_ALIASES.map((alias) => ({ label: `performAction:${alias}`, args: [refOf(0), alias], expect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) || (v && v.ok === true) } })),
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        census: { path: "axError" },
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) || (v && v.ok === true) },
      },
    ],
  },
  {
    name: "setValue",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "val"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-value-type",
        args: ["rt:999999:1-2-3", 42],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "empty-ref",
        args: ["", "val"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        // 真实编辑区元素：写入 ASCII 文本后逐值核对 readElement。
        label: "notepad-edit-set",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          { label: "setValue(W14-set)", args: [refOf(0), "W14-set"], expect: EXPECT_AX_RESULT },
          { label: "readElement(after)", method: "readElement", args: [refOf(0)], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
      {
        // 空串写入（清空编辑区）
        label: "notepad-edit-set-empty",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          { label: "setValue(empty)", args: [refOf(0), ""], expect: EXPECT_AX_RESULT },
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
    ],
  },
  {
    name: "selectText",
    milestone: "W14",
    cases: [
      {
        // W10 基线 DIFF：两侧可见摘要同为 {ok,axError} 但类型保真不等。compareCallResults 自 W11 起对顶层对象
        // 先做键集逐键比对（object_keys_mismatch，含被 JSON.stringify 丢弃的 undefined 值键），再做首差异路径定位，
        // 报告 steps[].origTyped / rebuiltTyped 给出两侧类型保真值，用以甄别该差异是否源于键集。
        label: "bogus-ref",
        args: ["bogus-ref-97", 0, 1],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-range-types",
        args: ["bogus-ref-97", "0", "1"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "reversed-range",
        args: ["bogus-ref-97", 5, 2],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "negative-range",
        args: ["bogus-ref-97", -1, 2],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef", 0, 1],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        // 真实编辑区元素：先写入 10 个字符再选区 [2,5) → 返回逐值精确
        label: "notepad-edit-select",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          { label: "setValue(0123456789)", method: "setValue", args: [refOf(0), "0123456789"], expect: EXPECT_AX_RESULT },
          { label: "selectText(2,5)", args: [refOf(0), 2, 5], expect: EXPECT_AX_RESULT },
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
    ],
  },
  {
    name: "setFocused",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97"],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-ref-type",
        args: [42],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        // 真实编辑区元素聚焦（记事本窗口由 fixture 拉起；两侧先后聚焦同一元素，返回逐值精确）
        label: "notepad-edit-focus",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          { label: "setFocused", args: [refOf(0)], expect: EXPECT_AX_RESULT },
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
    ],
  },
  {
    name: "scrollElement",
    milestone: "W14",
    cases: [
      {
        label: "bogus-ref",
        args: ["bogus-ref-97", "down", 1],
        compare: {},
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && v.ok === false,
        },
      },
      {
        label: "missing-args",
        args: [],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-direction-type",
        args: ["rt:999999:1-2-3", 1, 1],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "bad-amount-type",
        args: ["rt:999999:1-2-3", "down", "x"],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "zero-amount",
        args: ["rt:999999:1-2-3", "down", 0],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        label: "ptr-ref-dead",
        args: ["ptr:1234:0xdeadbeef", "down", 1],
        compare: {},
        singleExpect: { check: (v) => v === false || EXPECT_AX_FAIL.check(v) },
      },
      {
        // 真实编辑区元素：四方向滚动（编辑区内容不足一屏时为 no-op，返回逐值精确）
        label: "notepad-edit-scroll",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: ELEMENT_COMPARE, expect: EXPECT_ELEMENT },
          ...["down", "up", "left", "right"].map((dir) => ({ label: `scrollElement:${dir}`, args: [refOf(0), dir, 1], expect: EXPECT_AX_RESULT })),
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
    ],
  },

  // =========================================================================
  // W15 — 全局低级输入钩子 / 操作场景 / 按住键取消 / 物理输入（18 项）
  // 口径（官方 4.0.0 x64 + arm64 真机实证）：
  //   · 真实输入只落在记事本编辑区安全点（{$live} realWindowCenter），或仅按 / 放 Shift（任意前台窗口均无副作用）；
  //   · hold 用完即 cancelInputHoldsForSession，末态 hasActiveInputHolds === false 零残留；
  //   · cancelPendingInputHolds 是进程级终端闩锁：之后 moveTo / pressKey / hold / click / drag / scroll 一律 false，
  //     captureMonitorPngAsync 转为 unavailable —— 只能放在 fresh 一次性进程里跑，严禁污染常驻宿主；
  //   · cancelInputHoldsForSession：返回「该会话名是否为新登记」——取消过的会话名进入只增不删的集合，同名再次调用一律 false、
  //     同名再次 hold 立即 resolve(false)；有活跃 hold 时照常取消（新会话名返回 true），所以每个 hold 用例的会话名都必须唯一；
  //     同进程有活跃 hold 期间 keyDown / keyUp / pressKey / hold / click / drag 一律即时 false（moveTo / scrollAt / mouseDown / mouseUp 不受影响），
  //     该口径已固化为各导出的 rejected-during-active-hold / unaffected-during-active-hold 用例（holdBusySteps，复核意见 #1），
  //     所以每个 hold 序列都必须在用例内确定性收尾（取消 + 落稳 + keyUpGlobal 兜底），否则会连锁污染后续用例；
  //   · hold 仍 pending 时进程退出会把按键卡在按下态：取消后先等待落稳，再 keyUpGlobal 强制释放（hold 活跃时 keyUp 被拒绝）；
  //   · 不做双击 / 拖选 / 真实打字（安全点若被资源管理器窗口覆盖会产生真实副作用），这些路径由
  //     probe-win-input-hook-association.mjs 在合成靶窗上覆盖；
  //   · 以上 hold / cancel / 第 8 参口径均为官方 4.0.0 x64 + arm64 探索 #7–#13 实测。
  // =========================================================================
  {
    name: "windowsOperationScene",
    milestone: "W15",
    cases: [
      {
        label: "real-window-pair",
        args: [HOST_H, HOST_H],
        compare: SCENE_COMPARE,
        singleExpect: { kind: "sync_return", check: isOperationScene },
      },
      {
        // 无自身动作 / 无外部输入时两次快照必须一致（计数器 / producer_id 只比类型）
        label: "stable-across-calls",
        consistency: true,
        compare: SCENE_COMPARE,
        singleExpect: { kind: "sync_return", check: isOperationScene },
        steps: [{ args: [HOST_H, HOST_H] }, { args: [HOST_H, HOST_H] }],
      },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_NULL },
      { label: "single-arg", args: [HOST_H], compare: {}, singleExpect: RETURN_NULL },
      { label: "wrong-types", args: ["x", 1], compare: {}, singleExpect: RETURN_NULL },
      { label: "host-wrong-type", args: [HOST_H, "y"], compare: {}, singleExpect: RETURN_NULL },
      // 修复：缺参 / 类型错 / 无效窗口对一律返回 null（官方 4.0.0 实证），不再放宽成「对象或 null」
      { label: "bogus-windows", args: [999999123, 999999124], compare: {}, singleExpect: RETURN_NULL },
    ],
  },
  {
    name: "hasActiveInputHolds",
    milestone: "W15",
    cases: [
      { label: "initial", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 修复：未知会话的 cancel 返回 true 且不改变空闲态（官方 4.0.0 实证）
        label: "unaffected-by-unknown-session-cancel",
        invariants: [
          { label: "idle before", check: (vals) => vals[0] === false },
          { label: "idle after cancel(unknown)", check: (vals) => vals[2] === false },
        ],
        steps: [
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
          { method: "cancelInputHoldsForSession", args: ["w97-none"], expect: RETURN_BOOL(true) },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
        ],
      },
    ],
  },
  // =========================================================================
  // cancelPendingInputHolds 是进程级终端闩锁：全部用例 fresh（一次性进程），全目录只允许本规格调用它
  // （verifyCatalogIntegrity 守卫），避免常驻宿主被闩锁后污染后续用例。
  // =========================================================================
  {
    name: "cancelPendingInputHolds",
    milestone: "W15",
    cases: [
      {
        // 终端闩锁：本进程此后所有「发起输入」一律 false，只有释放类（keyUpGlobal / mouseUp）与空文本仍可用。
        // 必须 fresh：闩锁一旦落下在进程生命周期内不可恢复。
        label: "terminal-latch",
        fresh: true,
        steps: [
          { expect: RETURN_BOOL(true) },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
          { method: "moveTo", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(false) },
          { method: "pressKeyGlobal", args: ["shift"], expect: RETURN_BOOL(false) },
          { method: "keyDownGlobal", args: ["shift"], expect: RETURN_BOOL(false) },
          { method: "holdKeyGlobalAsync", args: ["shift", 300, "w97"], expect: RESOLVE_BOOL(false) },
          { method: "clickAtPoint", args: [LIVE.cx, LIVE.cy, "left", 1, ""], expect: RETURN_BOOL(false) },
          { method: "drag", args: [LIVE.cx, LIVE.cy, LIVE.cx, LIVE.cy, "left"], expect: RETURN_BOOL(false) },
          { method: "scrollAt", args: [LIVE.cx, LIVE.cy, 1, "down"], expect: RETURN_BOOL(false) },
          { method: "keyUpGlobal", args: ["shift"], expect: RETURN_BOOL(true) },
          { method: "mouseUp", args: ["left"], expect: RETURN_BOOL(true) },
          { method: "cancelInputHoldsForSession", args: ["w97"], expect: RETURN_BOOL(true) },
          { method: "typeTextGlobalAsync", args: [""], expect: TYPE_RESULT_NONE },
          { method: "screenCaptureStatus", args: [], expect: RETURN_STRING("unknown") },
        ],
      },
      {
        // 活跃 hold 被 cancelPendingInputHolds 取消：key-up 由工作线程异步发出；hold 时长取 400ms（250ms 截口时仍 pending），
        // 这样即使取消未生效，自然到期也落在等待窗口内，断言确定；闩锁态下用只读枚举等待落稳，再 keyUpGlobal 兜底释放
        //（hold 仍 pending 时进程退出会把按键卡在按下态，官方 4.0.0 x64/arm64 实测），最后复核闩锁生效
        label: "cancels-active-hold-then-latches",
        fresh: true,
        invariants: [
          { label: "hold active before cancelPending", check: (vals) => vals[1] === true },
          { label: "hold cleared", check: (vals) => vals[7] === false },
        ],
        steps: [
          { method: "holdKeyGlobalAsync", args: ["shift", 400, "w97-b"], asyncCapMs: 250 },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(true) },
          { expect: RETURN_BOOL(true) },
          ...LATCH_WAIT_STEPS,
          FORCED_KEY_UP_SHIFT,
          { label: "hasActiveInputHolds(after)", method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
          { method: "holdKeyGlobalAsync", args: ["shift", 100, "w97-c"], expect: RESOLVE_BOOL(false) },
          { method: "moveTo", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(false) },
          { method: "pressKeyGlobal", args: ["shift"], expect: RETURN_BOOL(false) },
        ],
      },
    ],
  },
  {
    name: "cancelInputHoldsForSession",
    milestone: "W15",
    cases: [
      {
        // 官方 4.0.0 实证（x64 探索 #10 E/F；arm64 探索 #7 H/I 同口径）：对无活跃 hold 的会话，进程内「首次」cancel
        // 返回 true、之后一律 false；常驻宿主的首次 cancel 已被 hasActiveInputHolds 规格用掉，所以本用例放到一次性进程里验证
        label: "unknown-session",
        fresh: true,
        invariants: [
          { label: "first cancel without holds returns true and stays idle", check: (vals) => vals[0] === true && vals[1] === false },
          { label: "repeat cancel returns false and stays idle", check: (vals) => vals[2] === false && vals[3] === false },
        ],
        steps: [
          { args: ["w97-none"], expect: RETURN_BOOL(true) },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
          { label: "cancel(unknown) again", args: ["w97-none"], expect: RETURN_BOOL(false) },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
        ],
      },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "non-string", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "empty-string", args: [""], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 活跃 hold 被本会话取消：hold 步在 250ms 截口时仍 pending；cancel 后 key-up 由工作线程异步发出（数毫秒到数十毫秒），
        // hold 时长取 800ms 使自然到期也成为等待窗口内的兜底；两次全屏截图（≥1.1s）落稳后 keyUpGlobal 兜底释放并断言 holds 归零
        label: "cancels-active-hold",
        invariants: [
          { label: "hold active before cancel", check: (vals) => vals[1] === true },
          { label: "hold cleared after cancel", check: (vals) => vals[6] === false },
        ],
        steps: [
          { method: "holdKeyGlobalAsync", args: ["shift", 800, "w97-hold"], asyncCapMs: 250 },
          { method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(true) },
          { args: ["w97-hold"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          SETTLE_CAPTURE_STEP,
          FORCED_KEY_UP_SHIFT,
          { label: "hasActiveInputHolds(after)", method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
        ],
      },
    ],
  },
  {
    name: "holdKeyGlobal",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdSync) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdSync) },
      { label: "missing-duration", args: ["shift"], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdSync) },
      { label: "non-number-duration", args: ["shift", "x"], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdSync) },
      { label: "natural-expiry", args: ["shift", 200], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "invalid-chord", args: ["__nonexistent_key_97__", 50], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 修复：零时长是一次「立即按下并抬起」的合法 hold，返回 true（官方 4.0.0 探索 #10 F 实测）；负时长才是 false
      { label: "zero-duration", args: ["shift", 0], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "negative-duration", args: ["shift", -5], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // hold 活跃期间同步 hold 被即时拒绝（false，<100ms，不阻塞到 hold 结束）
        label: "rejected-during-active-hold",
        ...holdBusyCase({ method: "holdKeyGlobal", args: ["shift", 100], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "holdKeyGlobalAsync",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdAsync) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdAsync) },
      { label: "missing-duration", args: ["shift"], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdAsync) },
      { label: "non-number-duration", args: ["shift", "x"], compare: {}, singleExpect: THROW_TYPE(W15_MSG.holdAsync) },
      {
        // 修复：非法键返回已 resolve 的 false（不是任意布尔），自然到期返回 true
        label: "invalid-chord-returns-promise",
        args: ["__nonexistent_key_97__", 10],
        compare: {},
        singleExpect: RESOLVE_BOOL(false),
      },
      { label: "natural-expiry", args: ["shift", 250], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      // 修复：零时长 → Promise<true>；非字符串 / 空会话按默认会话照常 hold → Promise<true>（官方 4.0.0 探索 #10 F 实测）；
      // 负时长 → Promise<false>
      { label: "zero-duration", args: ["shift", 0], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      { label: "negative-duration", args: ["shift", -5], compare: {}, singleExpect: RESOLVE_BOOL(false) },
      { label: "non-string-session", args: ["shift", 50, 42], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      { label: "empty-session", args: ["shift", 50, ""], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      {
        label: "cancel-by-session",
        invariants: [
          { label: "cancel returns true", check: (vals) => vals[1] === true },
          { label: "hold cleared", check: (vals) => vals[5] === false },
        ],
        steps: [
          { args: ["shift", 800, "w97-a"], asyncCapMs: 250 },
          { method: "cancelInputHoldsForSession", args: ["w97-a"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          SETTLE_CAPTURE_STEP,
          FORCED_KEY_UP_SHIFT,
          { label: "hasActiveInputHolds(after)", method: "hasActiveInputHolds", args: [], expect: RETURN_BOOL(false) },
        ],
      },
      {
        // hold 活跃期间再次 hold 被即时拒绝：Promise<false> 且在 100ms 截口内 resolve（等待 hold 结束的实现会得到 pending）
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "holdKeyGlobalAsync(shift,100) during hold", args: ["shift", 100], asyncCapMs: HOLD_BUSY_MAX_MS, expect: holdBusyExpect("promise_resolved") }),
      },
    ],
  },
  {
    name: "keyDownGlobal",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.keyDown) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.keyDown) },
      { label: "empty-chord", args: [""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "bogus-chord", args: ["__nonexistent_key_97__"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 用完即放：Shift 必须在同序列内释放
        label: "shift-press-release",
        invariants: [{ label: "down then up", check: (vals) => vals[0] === true && vals[1] === true }],
        steps: [{ args: ["shift"], expect: RETURN_BOOL(true) }, { method: "keyUpGlobal", args: ["shift"], expect: RETURN_BOOL(true) }],
      },
      {
        // hold 活跃期间 keyDownGlobal 被即时拒绝（同步 false，<100ms），hold 不受影响
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "keyDownGlobal(shift) during hold", args: ["shift"], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "keyUpGlobal",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.keyUp) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.keyUp) },
      { label: "release-without-down", args: ["shift"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "empty-chord", args: [""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "bogus-chord", args: ["__nonexistent_key_97__"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        label: "shift-press-release",
        invariants: [{ label: "down then up", check: (vals) => vals[0] === true && vals[1] === true }],
        steps: [{ method: "keyDownGlobal", args: ["shift"], expect: RETURN_BOOL(true) }, { args: ["shift"], expect: RETURN_BOOL(true) }],
      },
      {
        // hold 活跃期间 keyUpGlobal 被即时拒绝（同步 false，<100ms）——不会提前释放被 hold 的 Shift；取消后才返回 true（兜底步）
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "keyUpGlobal(shift) during hold", args: ["shift"], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "pressKeyGlobal",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.pressKey) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.pressKey) },
      { label: "empty-chord", args: [""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "bogus-chord", args: ["__nonexistent_key_97__"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "shift-tap", args: ["shift"], compare: {}, singleExpect: RETURN_BOOL(true) },
      {
        // hold 活跃期间 pressKeyGlobal 被即时拒绝（同步 false，<100ms），hold 不受影响
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "pressKeyGlobal(shift) during hold", args: ["shift"], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "typeTextGlobal",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.typeSync) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.typeSync) },
      // 修复：空文本返回 false（官方 4.0.0 探索 #7 健康态实测；此前记为 true 系被前序闩锁用例污染的常驻宿主读数）
      { label: "empty-text", args: [""], compare: {}, singleExpect: RETURN_BOOL(false) },
    ],
  },
  {
    name: "typeTextGlobalAsync",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.typeAsync) },
      { label: "null-text", args: [null], compare: {}, singleExpect: THROW_TYPE(W15_MSG.typeAsync) },
      // 修复：空文本 / 多余实参返回 {ok:false,sent:0,total:0}（官方 4.0.0 实证），不再只断言「已 resolve」
      { label: "empty-text", args: [""], compare: {}, singleExpect: TYPE_RESULT_NONE },
      { label: "extra-args", args: ["", "b"], compare: {}, singleExpect: TYPE_RESULT_NONE },
    ],
  },
  {
    name: "moveTo",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: ["x", 1], compare: {}, singleExpect: THROW_TYPE(W15_MSG.moveTo) },
      { label: "one-arg", args: [1], compare: {}, singleExpect: THROW_TYPE(W15_MSG.moveTo) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.moveTo) },
      { label: "nan-x", args: [NaN, 10], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "nan-y", args: [10, NaN], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "infinite-x", args: [Infinity, 10], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "offscreen", args: [-5000, -5000], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 安全点 + 还原：移到记事本编辑区 → cursorPoint 复核 → 移回原位 → cursorPoint 复核
        label: "safe-point-and-restore",
        invariants: [
          { label: "moveTo true", check: (vals) => vals[1] === true },
          {
            label: "cursor at safe point",
            check: (vals, liveFacts) => {
              const want = resolveLivePicker(liveFacts, "realWindowCenter");
              return Boolean(want) && vals[2]?.x === want[0] && vals[2]?.y === want[1];
            },
          },
          { label: "restore true", check: (vals) => vals[3] === true },
          { label: "cursor restored", check: (vals) => vals[4]?.x === vals[0]?.x && vals[4]?.y === vals[0]?.y },
        ],
        steps: [
          { label: "cursorPoint(before)", method: "cursorPoint", args: [] },
          { label: "moveTo(safePoint)", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(true) },
          { label: "cursorPoint(at)", method: "cursorPoint", args: [] },
          { label: "moveTo(restore)", args: [{ $step: 0, $path: "x" }, { $step: 0, $path: "y" }], expect: RETURN_BOOL(true) },
          { label: "cursorPoint(restored)", method: "cursorPoint", args: [] },
        ],
      },
      {
        // hold 活跃期间 moveTo 不受影响（true）：移到安全点后还原光标
        label: "unaffected-during-active-hold",
        ...holdBusyCase({ label: "moveTo(safePoint) during hold", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(true) }, { restoreCursor: true }),
      },
    ],
  },
  {
    name: "mouseDown",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.mouseDown) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.mouseDown) },
      { label: "bogus-button", args: ["bogus"], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 修复：空按钮串返回 true（官方 4.0.0 探索 #7 健康态实测），未知按钮才是 false
      { label: "empty-button", args: [""], compare: {}, singleExpect: RETURN_BOOL(true) },
      {
        // 用完即放：左键必须在同序列内 mouseUp
        label: "left-press-release",
        invariants: [{ label: "down then up", check: (vals) => vals[1] === true && vals[2] === true }],
        steps: [
          { method: "moveTo", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(true) },
          { args: ["left"], expect: RETURN_BOOL(true) },
          { method: "mouseUp", args: ["left"], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "mouseUp",
    milestone: "W15",
    cases: [
      { label: "bad-arg", args: [42], compare: {}, singleExpect: THROW_TYPE(W15_MSG.mouseUp) },
      { label: "no-args", args: [], compare: {}, singleExpect: THROW_TYPE(W15_MSG.mouseUp) },
      { label: "bogus-button", args: ["bogus"], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 修复：空按钮串返回 true（官方 4.0.0 探索 #7 健康态实测），未知按钮才是 false
      { label: "empty-button", args: [""], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "release-without-down", args: ["left"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "middle-release", args: ["middle"], compare: {}, singleExpect: RETURN_BOOL(true) },
      {
        label: "left-press-release",
        invariants: [{ label: "down then up", check: (vals) => vals[1] === true && vals[2] === true }],
        steps: [
          { method: "moveTo", args: [LIVE.cx, LIVE.cy], expect: RETURN_BOOL(true) },
          { method: "mouseDown", args: ["left"], expect: RETURN_BOOL(true) },
          { args: ["left"], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "clickAtPoint",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: [1, 2, 3], compare: {}, singleExpect: THROW_TYPE(W15_MSG.click) },
      {
        label: "non-number-clicks",
        args: [LIVE.cx, LIVE.cy, "left", "2", ""],
        compare: {},
        singleExpect: THROW_TYPE(W15_MSG.click),
      },
      { label: "ungated-safe-point", args: [LIVE.cx, LIVE.cy, "left", 1, ""], compare: {}, singleExpect: RETURN_BOOL(true) },
      {
        label: "pid-hwnd-gated",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H],
        compare: {},
        singleExpect: RETURN_BOOL(true),
      },
      {
        label: "pid-mismatch",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", 1234, HOST_H],
        compare: {},
        singleExpect: RETURN_BOOL(false),
      },
      {
        label: "hwnd-mismatch",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, 999999123],
        compare: {},
        singleExpect: RETURN_BOOL(false),
      },
      { label: "bogus-button", args: [LIVE.cx, LIVE.cy, "bogus", 1, ""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "zero-clicks", args: [LIVE.cx, LIVE.cy, "left", 0, ""], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 第 8 参操作关联门控（须补齐第 6/7 参 pid+hwnd）：缺字段对象同步拒绝；非对象按未传门控处理（放行）
      //（官方 4.0.0 探索 #13：x64 / arm64、监控激活与否，同步与异步变体口径一致）
      {
        label: "association-rejected",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H, { host_window_id: 1 }],
        compare: {},
        singleExpect: RETURN_BOOL(false),
      },
      {
        label: "association-non-object-ignored",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H, 42],
        compare: {},
        singleExpect: RETURN_BOOL(true),
      },
      {
        // hold 活跃期间同步点击被即时拒绝（false，<100ms）：安全点上不会产生按下 / 抬起
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "clickAtPoint(safePoint) during hold", args: [LIVE.cx, LIVE.cy, "left", 1, ""], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "clickAtPointAsync",
    milestone: "W15",
    cases: [
      {
        // 修复：官方 Async 变体的 TypeError 文案与同步变体同文（均为 clickAtPoint(...) 前缀）
        label: "bad-args",
        args: ["x", 1, 2, "left", 1, ""],
        compare: {},
        singleExpect: THROW_TYPE(W15_MSG.click),
      },
      {
        label: "non-number-clicks",
        args: [LIVE.cx, LIVE.cy, "left", "2", ""],
        compare: {},
        singleExpect: THROW_TYPE(W15_MSG.click),
      },
      { label: "ungated-safe-point", args: [LIVE.cx, LIVE.cy, "left", 1, ""], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      {
        label: "pid-hwnd-gated",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H],
        compare: {},
        singleExpect: RESOLVE_BOOL(true),
      },
      {
        label: "pid-mismatch",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", 1234, HOST_H],
        compare: {},
        singleExpect: RESOLVE_BOOL(false),
      },
      {
        label: "hwnd-mismatch",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, 999999123],
        compare: {},
        singleExpect: RESOLVE_BOOL(false),
      },
      { label: "bogus-button", args: [LIVE.cx, LIVE.cy, "bogus", 1, ""], compare: {}, singleExpect: RESOLVE_BOOL(false) },
      // clicks=0 是同步 false（未进入异步梯）
      { label: "zero-clicks", args: [LIVE.cx, LIVE.cy, "left", 0, ""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "modifier-chord", args: [LIVE.cx, LIVE.cy, "left", 1, "ctrl"], compare: {}, singleExpect: RESOLVE_BOOL(true) },
      // 第 8 参操作关联门控（须补齐第 6/7 参 pid+hwnd）：缺字段对象同步返回 false（不进异步梯）；非对象按未传门控处理
      //（放行，官方 4.0.0 探索 #13 实测 Promise<true>，与同步变体一致；合法 / 篡改 / 过期关联由专项探针用真实场景构造覆盖）
      {
        label: "association-rejected",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H, { host_window_id: 1 }],
        compare: {},
        singleExpect: RETURN_BOOL(false),
      },
      {
        label: "association-non-object-ignored",
        args: [LIVE.cx, LIVE.cy, "left", 1, "", LIVE.notepadPid, HOST_H, 42],
        compare: {},
        singleExpect: RESOLVE_BOOL(true),
      },
      {
        // hold 活跃期间异步点击被即时拒绝：Promise<false> 且在 100ms 截口内 resolve（等待 hold 结束的实现会得到 pending）
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "clickAtPointAsync(safePoint) during hold", args: [LIVE.cx, LIVE.cy, "left", 1, ""], asyncCapMs: HOLD_BUSY_MAX_MS, expect: holdBusyExpect("promise_resolved") }),
      },
    ],
  },
  {
    name: "drag",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: [1, 2, 3], compare: {}, singleExpect: THROW_TYPE(W15_MSG.drag) },
      { label: "four-args", args: [1, 2, 3, 4], compare: {}, singleExpect: THROW_TYPE(W15_MSG.drag) },
      { label: "bogus-button", args: [1, 2, 3, 4, "bogus"], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 零位移拖拽 = 安全点上的一次按下 / 抬起，不产生选区
      {
        label: "zero-distance-safe-point",
        args: [LIVE.cx, LIVE.cy, LIVE.cx, LIVE.cy, "left"],
        compare: {},
        singleExpect: RETURN_BOOL(true),
      },
      { label: "nan-coords", args: [NaN, 2, 3, 4, "left"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // hold 活跃期间零位移拖拽被即时拒绝（同步 false，<100ms）——空闲态同参返回 true（见上），所以 false 是被拒绝而非参数无效
        label: "rejected-during-active-hold",
        ...holdBusyCase({ label: "drag(zero-distance) during hold", args: [LIVE.cx, LIVE.cy, LIVE.cx, LIVE.cy, "left"], expect: holdBusyExpect("sync_return") }),
      },
    ],
  },
  {
    name: "scrollAt",
    milestone: "W15",
    cases: [
      { label: "bad-args", args: [1, 2, "x"], compare: {}, singleExpect: THROW_TYPE(W15_MSG.scroll) },
      { label: "three-args", args: [1, 2, 3], compare: {}, singleExpect: THROW_TYPE(W15_MSG.scroll) },
      { label: "bogus-dir", args: [10, 10, 1, "sideways"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "empty-dir", args: [10, 10, 1, ""], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "scroll-down-safe-point", args: [LIVE.cx, LIVE.cy, 1, "down"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "scroll-up-safe-point", args: [LIVE.cx, LIVE.cy, 1, "up"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "nan-coords", args: [NaN, 2, 1, "down"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // hold 活跃期间 scrollAt 不受影响（true）：安全点滚一格
        label: "unaffected-during-active-hold",
        ...holdBusyCase({ label: "scrollAt(safePoint) during hold", args: [LIVE.cx, LIVE.cy, 1, "down"], expect: RETURN_BOOL(true) }),
      },
    ],
  },

  // =========================================================================
  // W16 — Ghost 像素级覆盖窗与 16 导出（16 项）
  // 未就绪态（常驻宿主，未注入 ZCODE_CUA_CURSOR_OVERLAY）：16 导出的完整参数校验矩阵；
  // 就绪态（fresh + env=always）：init / 开关 / 会话光标生命周期 / 落稳后的 ghostState 结构。
  // 像素级与 WDA_EXCLUDEFROMCAPTURE 极性由 probe-win-ghost-render.mjs 覆盖。
  // =========================================================================
  {
    name: "ghostInit",
    milestone: "W16",
    cases: [
      // 修复：未就绪态恒 false（官方 4.0.0 实证），原断言放宽成任意布尔
      { label: "default", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "with-number-arg", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "with-string-arg", args: ["x"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 注入 ZCODE_CUA_CURSOR_OVERLAY=always 的一次性进程：init 置就绪、状态机归零，用完即关闭
        label: "ready-with-env",
        fresh: true,
        env: GHOST_READY_ENV,
        compare: GHOST_READY_STATE_COMPARE,
        invariants: [
          {
            label: "ready / enabled / empty after init",
            check: (vals) =>
              isGhostState(vals[1]) && vals[1].ready === true && vals[1].enabled === true && vals[1].shown === false && vals[1].sessionCount === 0,
          },
          // 修复：官方 4.0.0 就绪态下 ghostHide + ghostSetEnabled(false) 只隐藏覆盖窗，ghostState.enabled 仍为 true（探索 #7 F 实测）
          { label: "hidden after cleanup", check: (vals) => isGhostState(vals[4]) && vals[4].shown === false && Object.keys(vals[4].groups).length === 0 },
        ],
        steps: [
          { expect: RETURN_BOOL(true) },
          { label: "ghostState(ready)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { label: "ghostHide", method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { label: "ghostSetEnabled(false)", method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
          { label: "ghostState(cleanup)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
        ],
      },
    ],
  },
  {
    name: "ghostShow",
    milestone: "W16",
    cases: [
      // 修复：无参 / 单参 false，双坐标 true（官方 4.0.0 未就绪态实证）
      { label: "default", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "one-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "two-args", args: [1, 2], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "string-arg", args: ["x"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        label: "ready-two-args",
        fresh: true,
        env: GHOST_READY_ENV,
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { args: [300, 400], expect: RETURN_BOOL(true) },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostHide",
    milestone: "W16",
    cases: [
      { label: "default", args: [], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "with-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(true) },
      // 粘滞隐藏：hide 时已有可见的 default 组 → 之后再 ghostMove 只落位不重显（复核意见 #1 固化为用例）
      ghostHideMoveCase({ label: "ready-hide-then-move-stays-hidden", moveFirst: true }),
      // 边界：hide 时没有任何光标组（刚 ghostInit）→ 随后的 ghostMove 新建 default 组并正常显示（隐藏不是全局闩锁）
      ghostHideMoveCase({ label: "ready-hide-before-any-cursor-then-move-shows", moveFirst: false }),
    ],
  },
  {
    name: "ghostSetEnabled",
    milestone: "W16",
    cases: [
      { label: "disable", args: [false], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "enable", args: [true], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-bool", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "string-true", args: ["true"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "null", args: [null], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 开关必须立即反映到 ghostState，用完即关
        label: "toggle-state",
        invariants: [
          { label: "enabled after true", check: (vals) => vals[1]?.enabled === true && vals[1]?.ready === false },
          { label: "disabled after false", check: (vals) => vals[3]?.enabled === false && vals[3]?.ready === false },
        ],
        steps: [
          { args: [true], expect: RETURN_BOOL(true) },
          { method: "ghostState", args: [], expect: { kind: "sync_return", check: (v) => isGhostState(v) && v.enabled === true } },
          { args: [false], expect: RETURN_BOOL(true) },
          { method: "ghostState", args: [], expect: { kind: "sync_return", check: (v) => isGhostState(v) && v.enabled === false } },
        ],
      },
    ],
  },
  {
    name: "ghostSetMultiCursorEnabled",
    milestone: "W16",
    cases: [
      { label: "false", args: [false], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "true", args: [true], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-bool", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 修复：未就绪态（常驻宿主，未注入 ZCODE_CUA_CURSOR_OVERLAY）下官方 4.0.0 的 ghostSetMultiCursorEnabled 不反映到
        // ghostState.multiCursorEnabled，恒 true（探索 #7 F 实测；UI 线程未启动，命令被丢弃）；就绪态则经 UI 线程命令翻转
        //（probe-win-ghost-render G2 state.multiOff / state.multiOn，x64 + arm64 实测），由该探针与下方 ready-toggle-state 断言。
        // 本用例只在未就绪宿主验证「两份快照结构合法且逐值不变」，原断言（未就绪态也翻转）与官方相反；用完即恢复 true
        label: "toggle-state",
        invariants: [
          { label: "ghostState unchanged by multi toggle", check: (vals) => isGhostState(vals[1]) && isGhostState(vals[3]) && stableStringify(vals[1]) === stableStringify(vals[3]) },
        ],
        steps: [
          { args: [false], expect: RETURN_BOOL(true) },
          { method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { args: [true], expect: RETURN_BOOL(true) },
          { method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
        ],
      },
      ghostMultiToggleCase(),
    ],
  },
  {
    name: "ghostSetCapture",
    milestone: "W16",
    cases: [
      { label: "false", args: [false], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "true", args: [true], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-bool", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      // 用完即还原为默认（false = 覆盖窗可被截图采集）
      {
        label: "toggle-twice",
        steps: [{ args: [true], expect: RETURN_BOOL(true) }, { args: [false], expect: RETURN_BOOL(true) }],
      },
      {
        label: "ready-toggle",
        fresh: true,
        env: GHOST_READY_ENV,
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { args: [true], expect: RETURN_BOOL(true) },
          { args: [false], expect: RETURN_BOOL(true) },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostMove",
    milestone: "W16",
    cases: [
      { label: "coords", args: [100, 200], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "fractional", args: [1.5, 2.5], compare: {}, singleExpect: RETURN_BOOL(true) },
      // 修复：null 坐标返回 false（官方 4.0.0 实测），非法类型不再放行
      { label: "null-x", args: [null, 1], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "one-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "string-x", args: ["x", 1], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 就绪态：ghostMove 移动 default 组；落稳后 placed / 颜色 / 无徽章精确，坐标以 ±2px 容差断言（缓动动画）。
        // 读数带 settle 轮询（GHOST_SETTLE）：读到 animating === false 才取数，不再用截图耗时充当固定等待。
        ...ghostMoveSettledCase(),
      },
    ],
  },
  {
    name: "ghostClickRipple",
    milestone: "W16",
    cases: [
      { label: "coords", args: [150, 250], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "one-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "strings", args: ["x", "y"], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 就绪态涟漪：feedbackAlpha 先抬升后衰减（时序漂移只比类型），结构不变
        label: "ready-ripple-feedback",
        fresh: true,
        env: GHOST_READY_ENV,
        compare: GHOST_READY_STATE_COMPARE,
        invariants: [
          {
            label: "state intact after ripple settles",
            check: (vals) => isGhostState(vals[6]) && vals[6].ready === true && vals[6].shown === true && ghostGroupAt(vals[6], "default")?.placed === true,
          },
        ],
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostMove", args: [300, 400], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { args: [300, 400], expect: RETURN_BOOL(true) },
          { label: "ghostState(afterRipple)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          SETTLE_CAPTURE_STEP,
          { label: "ghostState(settled)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostBeginAction",
    milestone: "W16",
    cases: [
      // 修复：无参 false、带参 true（官方 4.0.0 未就绪态实证），原断言放宽成任意返回
      { label: "default", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "with-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(true) },
    ],
  },
  {
    name: "ghostEndAction",
    milestone: "W16",
    cases: [
      { label: "default", args: [], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "with-arg", args: [1], compare: {}, singleExpect: RETURN_BOOL(true) },
    ],
  },
  {
    name: "ghostBeginActionWithTitle",
    milestone: "W16",
    cases: [
      { label: "session-w97", args: [0, "w97", "W97 Title"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "one-arg", args: [0], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "two-args", args: [0, "w97"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "string-index", args: ["0", "w97", "t"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "non-string-title", args: [0, "w97", 42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "non-string-session", args: [0, 42, "t"], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "index-5", args: [5, "w97", "t"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "index-negative", args: [-1, "w97", "t"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "index-fractional", args: [1.5, "w97", "t"], compare: {}, singleExpect: RETURN_BOOL(true) },
      {
        // 就绪态会话光标生命周期：建组（badge）→ 落稳 → removeSession 异步移除
        // （官方 4.0.0 探索 #7 F / #8 L 实测：beginActionWithTitle 后约一个落稳周期才建组（立即快照仍为空），组未落位
        //   placed=false / shown=false、带会话标题徽章、填充色取自官方 palette；sessionCount 只计已建组（未 ghostMove 时无 default 组）；
        //   ghostMove 只移动 default 组，不落位会话组；ghostRemoveSession 异步移除）
        label: "ready-session-group-lifecycle",
        fresh: true,
        env: GHOST_READY_ENV,
        compare: GHOST_READY_STATE_COMPARE,
        invariants: [
          {
            label: "session group carries badge, official palette fill and stays unplaced",
            check: (vals) => {
              const g = ghostGroupAt(vals[4], "w97");
              return (
                Boolean(g) &&
                g.badgeText === "W97" &&
                g.placed === false &&
                g.shown === false &&
                g.multi === true &&
                OFFICIAL_GHOST_PALETTE_HEX.includes(g.fillHex) &&
                isGhostState(vals[4]) &&
                vals[4].sessionCount === 1
              );
            },
          },
          { label: "session group removed after ghostRemoveSession", check: (vals) => isGhostState(vals[7]) && ghostGroupAt(vals[7], "w97") === null && vals[7].sessionCount === 0 },
        ],
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetRequestSession", args: ["w97"], expect: RETURN_BOOL(true) },
          { args: [1, "w97", "W97"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { label: "ghostState(settled)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { method: "ghostRemoveSession", args: ["w97"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { label: "ghostState(afterRemove)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { method: "ghostSetRequestSession", args: [null], expect: RETURN_BOOL(true) },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostSessionTurnEnd",
    milestone: "W16",
    cases: [
      { label: "session-w97", args: ["w97"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "empty-string", args: [""], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-string", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "null", args: [null], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        // 就绪态 turn end（官方 4.0.0 探索 #7 F 实测）：会话组保留、徽章不变，仅 occlusionAlpha 归零（时序量不比）
        label: "ready-turn-end",
        fresh: true,
        env: GHOST_READY_ENV,
        compare: GHOST_READY_STATE_COMPARE,
        invariants: [{ label: "session group kept with badge after turn end", check: (vals) => ghostGroupAt(vals[6], "w97")?.badgeText === "W97" && vals[6]?.sessionCount === 1 }],
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetRequestSession", args: ["w97"], expect: RETURN_BOOL(true) },
          { method: "ghostBeginActionWithTitle", args: [1, "w97", "W97"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { args: ["w97"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { label: "ghostState(afterTurnEnd)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { method: "ghostRemoveSession", args: ["w97"], expect: RETURN_BOOL(true) },
          { method: "ghostSetRequestSession", args: [null], expect: RETURN_BOOL(true) },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostSetRequestSession",
    milestone: "W16",
    cases: [
      {
        // 用完即清空请求会话，避免后续用例的 default 组被挂起
        label: "session-then-clear",
        steps: [{ args: ["w97"], expect: RETURN_BOOL(true) }, { args: [null], expect: RETURN_BOOL(true) }],
      },
      { label: "null", args: [null], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "empty-string", args: [""], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-string", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
      {
        label: "ready-request-and-clear",
        fresh: true,
        env: GHOST_READY_ENV,
        compare: GHOST_READY_STATE_COMPARE,
        steps: [
          { method: "ghostInit", args: [], expect: RETURN_BOOL(true) },
          { args: ["w97"], expect: RETURN_BOOL(true) },
          SETTLE_CAPTURE_STEP,
          { label: "ghostState(request=w97)", method: "ghostState", args: [], expect: { kind: "sync_return", check: isGhostState } },
          { args: [null], expect: RETURN_BOOL(true) },
          { method: "ghostHide", args: [], expect: RETURN_BOOL(true) },
          { method: "ghostSetEnabled", args: [false], expect: RETURN_BOOL(true) },
        ],
      },
    ],
  },
  {
    name: "ghostRemoveSession",
    milestone: "W16",
    cases: [
      { label: "session-w97", args: ["w97"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "default", args: ["default"], compare: {}, singleExpect: RETURN_BOOL(true) },
      { label: "non-string", args: [42], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "null", args: [null], compare: {}, singleExpect: RETURN_BOOL(false) },
      { label: "no-args", args: [], compare: {}, singleExpect: RETURN_BOOL(false) },
    ],
  },
  {
    name: "ghostState",
    milestone: "W16",
    cases: [
      {
        // 修复：未就绪态为精确的 {ready:false,enabled:false,shown:false,ripples:0,multiCursorEnabled:true,sessionCount:0,groups:{}}
        label: "snapshot",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: isGhostNotReady },
      },
      {
        label: "with-arg",
        consistency: true,
        compare: {},
        invariants: [{ label: "both snapshots not ready", check: (vals) => isGhostNotReady(vals[0]) && isGhostNotReady(vals[1]) }],
        steps: [{ args: [] }, { args: [1] }],
      },
      {
        // 未就绪态下 setRequestSession 不改变状态机：三份快照必须完全一致（一致性不能交给 consistency——它会拿布尔步一并比对）
        label: "stable-under-session-calls",
        compare: {},
        invariants: [
          {
            label: "three snapshots not ready and identical",
            check: (vals) => [vals[0], vals[2], vals[4]].every(isGhostNotReady) && stableStringify(vals[0]) === stableStringify(vals[2]) && stableStringify(vals[0]) === stableStringify(vals[4]),
          },
        ],
        steps: [
          { args: [] },
          { method: "ghostSetRequestSession", args: ["w97"] },
          { args: [] },
          { method: "ghostSetRequestSession", args: [null] },
          { args: [] },
        ],
      },
    ],
  },
  {
    name: "ghostPaletteSelftest",
    milestone: "W16",
    cases: [
      // 修复：官方 4.0.0 与 ghost_cursor_win.cc:219 返回的 palette 为键 "0".."10" 的 11 色对象而非数组；
      // 升级为逐色精确（palette 11 色 + samples 2 色，x64 / arm64 一致）
      { label: "default", args: [], compare: {}, singleExpect: { kind: "sync_return", check: isOfficialGhostPalette } },
      {
        label: "with-arg",
        consistency: true,
        compare: {},
        invariants: [
          { label: "both official palette", check: (vals) => isOfficialGhostPalette(vals[0]) && isOfficialGhostPalette(vals[1]) },
        ],
        steps: [{ args: [] }, { args: [1] }],
      },
    ],
  },
];

for (const spec of WIN97_SPECS) spec.cases.push(...(W10_FIXTURE_CASES[spec.name] ?? []));

function loadExpectedWinExports() {
  return fs
    .readFileSync(EXPECTED_WIN_PATH, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

const ENGINE_SOURCE_PATH = path.resolve(SELF_DIR, "parity/win-parity-engine.mjs");

/**
 * 引擎 `switch (arg.$dyn) { … default: }` 的分支表：[{ name, body }]（名称 = 与首个 case 同一缩进的分支标签，
 * body = 该分支体）。名称集合（loadEngineDynNames）与各分支读取的字段集合（loadEngineDynFields）都从这里派生，
 * 保证两者永远同源同口径。入参是引擎源码文本（纯函数，便于回归测试喂入合成源码）；找不到 switch 或一个分支都没有时
 * 返回空数组，由 verifyCatalogIntegrity 按 dyn-names-unresolved 拒绝（fail-closed，不允许「扫不到就全放行」）。
 * 同缩进限定避免把嵌套在分支体里的 switch / case 误当成分支，也避免被嵌套 switch 的 default 提前截断。
 */
function splitEngineDynSwitch(source) {
  const text = typeof source === "string" ? source : "";
  const start = text.indexOf("switch (arg.$dyn) {");
  if (start < 0) return [];
  const firstCase = /\r?\n([ \t]*)case "[a-z0-9_]+":/.exec(text.slice(start));
  if (!firstCase) return [];
  const indent = firstCase[1];
  const defaultArm = new RegExp(`\\r?\\n${indent}default:`).exec(text.slice(start));
  const body = defaultArm ? text.slice(start, start + defaultArm.index) : "";
  const labels = new RegExp(`^${indent}case "([a-z0-9_]+)":`, "gm");
  const marks = [...body.matchAll(labels)];
  return marks.map((mark, i) => ({
    name: mark[1],
    body: body.slice(mark.index + mark[0].length, i + 1 < marks.length ? marks[i + 1].index : body.length),
  }));
}

/**
 * 引擎认识的 {$dyn} 名称集合——直接从 parity/win-parity-engine.mjs 的 `switch (arg.$dyn) { … default: }` 分支读出，
 * 不在探针里另抄一份常量表：引擎新增名称时探针自动跟随，不会出现「探针名单过期、合法用例被误拒」。
 */
export function loadEngineDynNames(source) {
  return new Set(splitEngineDynSwitch(source).map((branch) => branch.name));
}

/**
 * 引擎各 {$dyn} 分支读取的伴随字段集合（Map<名称, Set<字段>>）：从同一张分支表里取每个分支体内的 `arg.<字段>`。
 * W17 补验复核第 4 条的依据：引擎对必填字段缺失的行为是静默 SKIPPED——
 *   pid_of:   pidsOf(String(arg.image))         缺 image → 查 "undefined" 这个映像名 → 空表 → SKIPPED
 *   point:    pts[String(arg.at)]               缺 at    → 取不到点 → SKIPPED
 *   ptr_token / no_generation: rawStepValue(arg.from)  缺 from → 原值 undefined → SKIPPED
 * 与两条恒定跳过用例（unknown $dyn）是同一类缺陷，所以必须在目录自检里按名称逐个校验，而不是只认名称。
 */
export function loadEngineDynFields(source) {
  const fields = new Map();
  for (const branch of splitEngineDynSwitch(source)) {
    fields.set(branch.name, new Set([...branch.body.matchAll(/\barg\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1])));
  }
  return fields;
}

const isStepRef = (v) => Boolean(v) && typeof v === "object" && Number.isInteger(v.$step);

/**
 * 各名称的必填字段及其形状（键 = 字段名，值 = 形状谓词）。只列引擎缺失即静默 SKIPPED 的字段；可选字段
 * （pid_of.crossSession、point.index / axis、ptr_token.pidFrom / style）不在此表，由 dyn-unknown-field 规则保证
 * 它们至少是引擎会读取的字段。表与引擎脱节时 verifyCatalogIntegrity 以 dyn-fields-stale 拒绝。
 */
export const ENGINE_DYN_REQUIRED_FIELDS = Object.freeze({
  pid_of: Object.freeze({ image: (v) => typeof v === "string" && v.length > 0 }),
  point: Object.freeze({ at: (v) => typeof v === "string" && v.length > 0 }),
  ptr_token: Object.freeze({ from: isStepRef }),
  no_generation: Object.freeze({ from: isStepRef }),
});

/** 收集用例定义里出现的全部 {$dyn} 名称（args / steps[].args 及任意嵌套；函数与循环引用跳过）。 */
export function collectDynNames(node, seen = new Set()) {
  const names = new Set();
  for (const dyn of collectDynNodes(node, seen)) names.add(dyn.$dyn);
  return names;
}

/** 收集用例定义里出现的全部 {$dyn} 实参对象（去重；函数与循环引用跳过），供逐个校验伴随字段。 */
export function collectDynNodes(node, seen = new Set()) {
  const nodes = [];
  const walk = (value) => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if ("$dyn" in value) nodes.push(value);
    for (const item of Array.isArray(value) ? value : Object.values(value)) walk(item);
  };
  walk(node);
  return nodes;
}

function countCases(specs) {
  return specs.reduce((n, s) => n + (s.cases?.length ?? 0), 0);
}

/**
 * 目录自检。缺省对真实目录（WIN97_SPECS）执行；回归测试可传入改动过的目录副本、期望导出清单与引擎源码。
 * 返回 ok 与全部违规项（badCases），`--check-catalog` 与每次真机运行前都会调用，ok 为假即拒绝运行。
 */
export function verifyCatalogIntegrity({
  specs = WIN97_SPECS,
  expectedExports = loadExpectedWinExports(),
  engineSource = fs.readFileSync(ENGINE_SOURCE_PATH, "utf8"),
} = {}) {
  const expected = [...expectedExports].sort();
  const defined = specs.map((s) => s.name).sort();
  const expectedSet = new Set(expected);
  const definedSet = new Set(defined);
  const missing = expected.filter((n) => !definedSet.has(n));
  const extra = defined.filter((n) => !expectedSet.has(n));
  const dupes = defined.filter((n, i) => i > 0 && defined[i - 1] === n);
  // {$dyn} 名称契约：用例里出现的每个名称都必须是引擎 resolveDyn 认识的名称。W17 第 2 轮终验实证——两条用例把
  // DYN 别名表的键名当成了 {$dyn} 名称写进实参，引擎抛 unknown $dyn，探针按「动态实参不可得」让两侧同跳过，
  // 自 W16 起从未执行却没有任何自检报错。引擎源码读不出任何名称时同样拒绝（fail-closed）。
  const engineDynNames = loadEngineDynNames(engineSource);
  const dynNamesUnresolved = engineDynNames.size === 0;
  // {$dyn} 伴随字段契约（W17 补验复核第 4 条）：只认名称不够——引擎对必填字段缺失的行为是静默 SKIPPED，
  // 与 unknown $dyn 是同一类「恒定跳过」缺陷。各分支读取的字段集合与名称集合同源解析（同一个 switch 分支表）；
  // 必填字段表（ENGINE_DYN_REQUIRED_FIELDS）与引擎脱节时拒绝：表过期不能变成「全放行」。
  const engineDynFields = loadEngineDynFields(engineSource);
  const staleFields = [];
  const unresolvedFields = [];
  if (engineDynNames.size === 0) unresolvedFields.push(...Object.keys(ENGINE_DYN_REQUIRED_FIELDS));
  else {
    for (const [name, required] of Object.entries(ENGINE_DYN_REQUIRED_FIELDS)) {
      if (!engineDynNames.has(name)) staleFields.push(`${name}（引擎已无此名称）`);
      else for (const field of Object.keys(required)) if (!engineDynFields.get(name).has(field)) staleFields.push(`${name}.${field}`);
    }
  }
  // W15/W16 用例结构自检：标签唯一；env 必须搭配 fresh（常驻宿主无法事后注入环境变量）；
  // cancelPendingInputHolds 是进程级终端闩锁，其用例必须 fresh，且只能在该规格内调用，否则会污染常驻宿主的后续全部用例。
  const badCases = [];
  if (dynNamesUnresolved) badCases.push(`__catalog__(dyn-names-unresolved: 在引擎源码里找不到任何 switch (arg.$dyn) 分支)`);
  if (staleFields.length > 0) badCases.push(`__catalog__(dyn-fields-stale: 必填字段表与引擎不符 ${staleFields.join(", ")})`);
  if (unresolvedFields.length > 0) badCases.push(`__catalog__(dyn-fields-unresolved: 解析不出分支读取的字段 ${unresolvedFields.join(", ")})`);
  for (const spec of specs) {
    const labels = new Set();
    for (const tc of spec.cases ?? []) {
      if (!tc.label || labels.has(tc.label)) badCases.push(`${spec.name}:${tc.label ?? "<no-label>"}(label)`);
      labels.add(tc.label);
      if (tc.env && !tc.fresh) badCases.push(`${spec.name}:${tc.label}(env-without-fresh)`);
      if (spec.name === "cancelPendingInputHolds" && !tc.fresh) badCases.push(`${spec.name}:${tc.label}(latch-not-fresh)`);
      // 每个 {$dyn} 实参逐个校验：名称 → 必填字段（缺失 / 形状不符）→ 其余字段必须是引擎该分支会读取的字段（拼写错误在此暴露）
      for (const dyn of collectDynNodes(tc)) {
        const name = dyn.$dyn;
        if (typeof name !== "string") {
          badCases.push(`${spec.name}:${tc.label}(dyn-name-not-string:${String(name)})`);
          continue;
        }
        if (!engineDynNames.has(name)) {
          badCases.push(`${spec.name}:${tc.label}(unknown-dyn:${name})`);
          continue;
        }
        for (const [field, shapeOk] of Object.entries(ENGINE_DYN_REQUIRED_FIELDS[name] ?? {})) {
          if (!(field in dyn)) badCases.push(`${spec.name}:${tc.label}(dyn-missing-field:${name}.${field})`);
          else if (!shapeOk(dyn[field])) badCases.push(`${spec.name}:${tc.label}(dyn-field-shape:${name}.${field})`);
        }
        // 其余字段必须是引擎该分支会读取的字段（拼写错误在此暴露）；分支体一个字段都不读时（self_pid 等）任何伴随字段都是未知字段
        for (const key of Object.keys(dyn)) {
          if (key !== "$dyn" && !engineDynFields.get(name).has(key)) badCases.push(`${spec.name}:${tc.label}(dyn-unknown-field:${name}.${key})`);
        }
      }
      for (const st of tc.steps ?? []) {
        if (st.method === "cancelPendingInputHolds" && tc.fresh !== true) badCases.push(`${spec.name}:${tc.label}(latch-step-not-fresh)`);
      }
      if (tc.steps !== undefined && (!Array.isArray(tc.steps) || tc.steps.length === 0)) badCases.push(`${spec.name}:${tc.label}(empty-steps)`);
      // 稳态采样（settledPair）只适用于无前序引用的单步用例；多步 / 带夹具门控 / 一次性子进程（fresh，调度上
      // fresh 优先、settled 永远走不到）的用例不得标记
      if (
        tc.settled !== undefined &&
        (tc.settled !== true || tc.steps !== undefined || tc.fixture !== undefined || tc.fresh !== undefined)
      ) {
        badCases.push(`${spec.name}:${tc.label}(settled-requires-single-call)`);
      }
      // 落稳轮询声明：path 为非空点路径且必须给出目标值 equals
      for (const st of tc.steps ?? []) {
        if (st.settle !== undefined && (typeof st.settle?.path !== "string" || st.settle.path === "" || !("equals" in st.settle))) {
          badCases.push(`${spec.name}:${tc.label}(settle-shape)`);
        }
      }
      // invariants 必须是 [{ label, check(vals, liveFacts) }]：写成函数 / 非数组会在运行时才暴露（本轮复核补用例时实际踩到）
      if (tc.invariants !== undefined) {
        if (!Array.isArray(tc.invariants) || tc.invariants.length === 0) badCases.push(`${spec.name}:${tc.label}(invariants-not-array)`);
        else if (tc.invariants.some((inv) => !inv || typeof inv.label !== "string" || typeof inv.check !== "function")) badCases.push(`${spec.name}:${tc.label}(invariant-shape)`);
      }
      // hold 步必须在本用例内被取消并落稳：hold 仍 pending 时进程退出会把按键卡在按下态（官方 4.0.0 实测）
      // 步内未写 method 时沿用规格名（normalizeSteps 同口径）
      const methodsOf = (tc.steps ?? []).map((st) => st.method ?? spec.name);
      const pendingHold = methodsOf.findIndex((m, i) => m === "holdKeyGlobalAsync" && ((tc.steps[i].asyncCapMs ?? 5000) < (tc.steps[i].args?.[1] ?? 0) || tc.steps[i].method === undefined));
      if (pendingHold >= 0) {
        const tail = methodsOf.slice(pendingHold + 1);
        const cancelled = tail.includes("cancelInputHoldsForSession") || tail.includes("cancelPendingInputHolds");
        if (!cancelled || !tail.includes("keyUpGlobal")) badCases.push(`${spec.name}:${tc.label}(pending-hold-without-cancel-and-release)`);
      }
      for (const st of tc.steps ?? []) {
        if (st.method !== undefined && !expectedSet.has(st.method)) badCases.push(`${spec.name}:${tc.label}(unknown-step-method=${st.method})`);
      }
    }
  }
  // 闩锁调用（步骤里显式调用 cancelPendingInputHolds）只允许出现在闩锁规格内，且该规格的每个用例都必须 fresh
  //（一次性进程），否则常驻宿主会被闩锁污染后续用例。
  specs.forEach((spec) => {
    (spec.cases ?? []).forEach((tc) => {
      const latchStep = tc.steps?.some((st) => st.method === "cancelPendingInputHolds") ?? false;
      if (latchStep && spec.name !== "cancelPendingInputHolds") badCases.push(`${spec.name}:${tc.label}(latch-step-outside-latch-spec)`);
    });
  });
  const dynArgs = specs.flatMap((spec) => (spec.cases ?? []).flatMap((tc) => [...collectDynNodes(tc)]));
  return {
    ok: missing.length === 0 && extra.length === 0 && dupes.length === 0 && defined.length === 97 && badCases.length === 0,
    badCases,
    expectedCount: expected.length,
    definedCount: defined.length,
    caseCount: countCases(specs),
    engineDynNames: [...engineDynNames].sort(),
    usedDynNames: [...new Set(dynArgs.map((dyn) => dyn.$dyn))].sort(),
    // 伴随字段自检的规模：被逐个校验的 {$dyn} 实参个数，其中带必填字段的个数
    dynArgCount: dynArgs.length,
    dynArgsWithRequired: dynArgs.filter((dyn) => typeof dyn.$dyn === "string" && ENGINE_DYN_REQUIRED_FIELDS[dyn.$dyn]).length,
    missing,
    extra,
    dupes,
  };
}

function parseCliArgs(argv) {
  const opts = {
    mode: "diff",
    orig: process.env.AX_NATIVE_ORIG,
    rebuilt: process.env.AX_NATIVE_REBUILT,
    electron: undefined,
    out: undefined,
    filter: undefined,
    milestone: undefined,
    noFail: false,
    requireFullCoverage: process.env.CUA_REQUIRE_FULL_COVERAGE === "1",
    fixtureActions: false,
    fixtureNotepadPid: undefined,
    checkCatalog: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check-catalog") opts.checkCatalog = true;
    else if (a === "--no-fail") opts.noFail = true;
    else if (a === "--require-full-coverage") opts.requireFullCoverage = true;
    else if (a === "--fixture-notepad-pid") {
      const pid = Number(argv[++i]);
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("--fixture-notepad-pid 需要正整数");
      opts.fixtureNotepadPid = pid;
      opts.fixtureActions = true;
    }
    else if (a === "--mode") opts.mode = argv[++i];
    else if (a.startsWith("--mode=")) opts.mode = a.slice("--mode=".length);
    else if (a === "--orig") opts.orig = argv[++i];
    else if (a.startsWith("--orig=")) opts.orig = a.slice("--orig=".length);
    else if (a === "--rebuilt") opts.rebuilt = argv[++i];
    else if (a.startsWith("--rebuilt=")) opts.rebuilt = a.slice("--rebuilt=".length);
    else if (a === "--electron") opts.electron = argv[++i];
    else if (a.startsWith("--electron=")) opts.electron = a.slice("--electron=".length);
    else if (a === "--out") opts.out = argv[++i];
    else if (a.startsWith("--out=")) opts.out = a.slice("--out=".length);
    else if (a === "--filter") opts.filter = argv[++i];
    else if (a.startsWith("--filter=")) opts.filter = a.slice("--filter=".length);
    else if (a === "--milestone") opts.milestone = argv[++i];
    else if (a.startsWith("--milestone=")) opts.milestone = a.slice("--milestone=".length);
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

// 引擎可能产出的合法调用态；no_result / undefined 之类的无效态不得被当作「通过」
const VALID_RESULT_KINDS = new Set([
  "sync_return",
  "sync_throw",
  "promise_resolved",
  "promise_rejected",
  "promise_pending",
  "missing",
  "crashed",
  "timeout",
  "skipped",
]);

function evaluateSingleCase(res, expect) {
  if (!res) return { pass: false, reason: "no_result" };
  if (res.kind === "missing") return { pass: false, reason: "missing_export" };
  if (!VALID_RESULT_KINDS.has(res.kind)) {
    return { pass: false, reason: `invalid_result_kind (${String(res.kind)}${res.error ? `: ${res.error}` : ""})` };
  }
  if (res.kind === "crashed") return { pass: false, reason: `host_crashed: ${res.error}` };
  if (res.kind === "timeout") return { pass: false, reason: `host_timeout: ${res.error}` };
  // 动态实参在当前会话态不可得（如 Session 0 无前台窗口、无 ApplicationFrameHost.exe）：
  // 单边契约无从验证，记 SKIPPED（pass:null, skipped:true），不计入 PASS/MATCH 也不计入 FAIL。
  if (res.kind === "skipped") return { pass: null, skipped: true, reason: `skipped: ${res.reason ?? ""}` };
  if ((res.kind === "sync_return" || res.kind === "promise_resolved") && !Array.isArray(res.value)) {
    return { pass: false, reason: "missing_return_value" };
  }
  if ((res.kind === "sync_throw" || res.kind === "promise_rejected") && res.thrown?.[0] !== "err") {
    return { pass: false, reason: "missing_exception" };
  }
  if (res.kind === "promise_pending" && expect?.kind !== "promise_pending") {
    return { pass: false, reason: "promise_not_settled" };
  }
  if (!expect) return { pass: true, reason: "ok" };
  if (expect.kind && res.kind !== expect.kind) {
    return { pass: false, reason: `kind_mismatch (expected=${expect.kind}, actual=${res.kind})` };
  }
  if (res.kind === "sync_throw" || res.kind === "promise_rejected") {
    const err = res.thrown;
    const errName = Array.isArray(err) && err[0] === "err" ? err[1] : "";
    const errMsg = Array.isArray(err) && err[0] === "err" ? err[2] : "";
    if (expect.errorName && errName !== expect.errorName) {
      return { pass: false, reason: `error_name_mismatch (expected=${expect.errorName}, actual=${errName})` };
    }
    if (expect.errorContains && !errMsg.includes(expect.errorContains)) {
      return {
        pass: false,
        reason: `error_msg_mismatch (expected~=${JSON.stringify(expect.errorContains)}, actual=${JSON.stringify(errMsg)})`,
      };
    }
    if (typeof expect.check === "function") return { pass: false, reason: "contract_failed (call threw before returning a value)" };
    return { pass: true, reason: "ok" };
  }
  if (expect.errorName || expect.errorContains) return { pass: false, reason: "expected_exception" };
  if (typeof expect.check === "function") {
    let ok = false;
    try {
      const val = res.value !== undefined ? deserValue(res.value) : undefined;
      ok = Boolean(expect.check(val, res));
    } catch (e) {
      return { pass: false, reason: `predicate_threw: ${String(e?.message ?? e)}` };
    }
    if (!ok) {
      return { pass: false, reason: `contract_failed (actual=${summarizeCallResult(res)})` };
    }
  }
  return { pass: true, reason: "ok" };
}

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

// 把用例归一为多步序列：单步用例 = 只含当前函数一步的序列；步内未指定 method 时沿用当前函数
// settle：落稳轮询声明（引擎 settleStep 消费），须原样透传给引擎。
function normalizeSteps(spec, tc) {
  const raw = tc.steps ?? [{ args: tc.args ?? [] }];
  return raw.map((s, i) => ({
    label: s.label ?? (raw.length > 1 ? `#${i}:${s.method ?? spec.name}` : spec.name),
    method: s.method ?? spec.name,
    args: s.args ?? [],
    asyncCapMs: s.asyncCapMs ?? tc.asyncCapMs ?? 5000,
    compare: s.compare,
    expect: s.expect,
    settle: s.settle,
  }));
}

// 把 engine.call / sequence / freshSequence 的回包统一成「每步一个结果」的数组；
// 宿主级失败（timeout / crashed）时同一种失败覆盖全部步骤。
function toStepResults(res, steps) {
  if (!res) return null;
  if (Array.isArray(res.steps)) return res.steps;
  return steps.map(() => res);
}

/**
 * 稳态采样（用例标记 settled: true，仅适用于无前序引用的单步用例）：活的第三方夹具（资源管理器）的 UIA 树会随
 * 激活 / 首次检视瞬变——W17 终验第 1 轮实测 captureApp[foreground-pid] 的 $.elements[210].actions 在两次顺序
 * 抓取间 6→5。官方与我方先后各抓一次会落在不同瞬态上，出现与被测 addon 无关的假 DIFF。
 * 每侧连续采样，直到相邻两次按用例 compare 口径一致（上限 settled.maxAttempts，缺省 4），取稳定后的末次样本对齐。
 * 判定的不对称性与 expectBoth 同理：官方自身始终不稳定 → 夹具抖动、基线不可判，记 SKIPPED（不算我方失败）；
 * 官方稳定而我方不稳定 → 我方非确定性，记 DIFF。宿主崩溃 / 超时不是抖动，原样交回逐步比对判失败。
 */
async function settledPair(engine, steps, opts, tc) {
  const maxAttempts = Math.max(2, Number(tc.settledMaxAttempts) || 4);
  const compare = tc.compare ?? {};
  const sample = async (host) => {
    // 每次采样走 host.sequence（与 engine.sequence 同一路径解析 {$step} / {$dyn} 实参）：captureApp 的
    // explorerPid / fgPid 就是 {$dyn}，若用 host.call 直呼会把它当普通值传入、永远采不到真实 pid 的快照。
    // 单步序列取 steps[0]，与常驻 host.call 的单结果形态一致。
    const once = async () => {
      const res = await host.sequence(steps, opts);
      return steps.length === 1 && res?.ok && Array.isArray(res.steps) ? res.steps[0] : res;
    };
    let prev = await once();
    if (!prev || prev.kind === "crashed" || prev.kind === "timeout") return { res: prev, attempts: 1, stable: true };
    for (let attempt = 2; attempt <= maxAttempts; attempt += 1) {
      const cur = await once();
      if (!cur || cur.kind === "crashed" || cur.kind === "timeout") return { res: cur, attempts: attempt, stable: true };
      if (compareCallResults(prev, cur, compare).match === true) return { res: cur, attempts: attempt, stable: true };
      prev = cur;
    }
    return { res: prev, attempts: maxAttempts, stable: false };
  };
  const official = engine.origHost ? await sample(engine.origHost) : null;
  const rebuilt = await sample(engine.rebuiltHost);
  return {
    orig: official ? official.res : null,
    rebuilt: rebuilt.res,
    settled: {
      maxAttempts,
      official: official ? { attempts: official.attempts, stable: official.stable } : null,
      rebuilt: { attempts: rebuilt.attempts, stable: rebuilt.stable },
    },
  };
}

export async function runSpecCase(engine, spec, tc, mode, liveFacts = null, options = {}) {
  const rawSteps = normalizeSteps(spec, tc);
  // 替换主控侧共享实时桌面事实（{$live}），确保官方与我方拿到同一实时窗口/主屏坐标；
  // 事实不可得时（如 Session 0 无可见窗、未开记事本）两侧同跳过，记三态 SKIPPED（不计 MATCH 也不计 DIFF）。
  const metadata = tc.group ? { group: tc.group, sideEffect: tc.sideEffect ?? "read-only" } : {};
  const skippedCase = (reason) => ({
    label: tc.label,
    ...metadata,
    status: "SKIPPED",
    match: null,
    skipped: true,
    reason,
    orig: "-",
    rebuilt: "-",
    steps: rawSteps.map((step) => ({
      label: step.label,
      method: step.method,
      status: "SKIPPED",
      match: null,
      skipped: true,
      reason,
      orig: "-",
      rebuilt: "-",
      observations: { official: observation(null), rebuilt: observation(null) },
      masks: [],
      expect: (step.expect ?? tc.singleExpect) ? {
        official: mode === "diff" ? { pass: null, skipped: true, reason } : null,
        rebuilt: { pass: null, skipped: true, reason },
      } : undefined,
    })),
  });
  if (tc.sideEffect && !options.fixtureActions) return skippedCase("fixture_unavailable:W10-fixture-actions-disabled");
  if (tc.sideEffect && tc.sideEffect !== "process-state") {
    const fixture = resolveLivePicker(liveFacts, "notepadWindow");
    if (!options.fixtureNotepadPid || fixture?.pid !== options.fixtureNotepadPid) {
      return skippedCase("fixture_unavailable:notepad-missing (未确认记事本 PID 属于本轮夹具)");
    }
  }
  for (const fact of tc.requiresFacts ?? []) {
    if (resolveLivePicker(liveFacts, fact) == null) return skippedCase(`live_fact_unavailable:${fact}`);
  }
  const steps = [];
  for (const step of rawSteps) {
    const resolved = resolveLiveValue(step.args, liveFacts);
    if (!resolved.ok) return skippedCase(`live_fact_unavailable:${resolved.missing}`);
    steps.push({ ...step, args: resolved.value });
  }
  const opts = { asyncCapMs: tc.asyncCapMs ?? 5000 };
  // W16：就绪态用例在一次性子进程里注入 ZCODE_CUA_CURSOR_OVERLAY（tc.env 必须搭配 tc.fresh，见 verifyCatalogIntegrity）
  if (tc.env) opts.env = tc.env;
  const usesRefs = steps.some((s) => s.args.some(isPassthroughArg)) || steps.length > 1;
  let pair;
  // 稳态采样（settled）必须排在 usesRefs 之前：带 {$dyn} 实参的单步用例（captureApp 的 explorerPid / fgPid）
  // 同样会命中 usesRefs，若后置就永远走不到 settledPair（第 1 轮修复实测即如此，稳态采样形同未启用）。
  if (tc.fresh) pair = await engine.freshSequence(steps, opts);
  else if (tc.settled === true) pair = await settledPair(engine, steps, opts, tc);
  else if (usesRefs || tc.steps) pair = await engine.sequence(steps, opts);
  else pair = await engine.call(spec.name, steps[0].args ?? [], opts);
  const origSteps = toStepResults(pair.orig, steps);
  const rebuiltSteps = toStepResults(pair.rebuilt, steps);

  const stepRows = [];
  const values = { official: [], rebuilt: [] };
  let firstFail = "";
  const fail = (reason) => {
    if (!firstFail) firstFail = reason;
  };

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const o = origSteps ? origSteps[i] : null;
    const r = rebuiltSteps ? rebuiltSteps[i] : null;
    const expect = step.expect ?? tc.singleExpect;
    const official = mode === "diff" ? evaluateSingleCase(o, expect) : null;
    const rebuilt = evaluateSingleCase(r, expect);
    const row = {
      label: step.label,
      method: step.method,
      ...(tc.group === "W10-fixture" ? { args: boundEvidence(step.args) } : {}),
      observations: { official: observation(o), rebuilt: observation(r) },
      masks: [],
      orig: o ? shortNote(summarizeCallResult(o)) : "-",
      rebuilt: shortNote(summarizeCallResult(r)),
    };
    if (expect) row.expect = {
      official: official && { ...official, reason: shortNote(official.reason) },
      rebuilt: { ...rebuilt, reason: shortNote(rebuilt.reason) },
    };
    if (mode === "diff") {
      const recorder = maskRecorder();
      const cmp = compareCallResults(o, r, { ...(step.compare ?? tc.compare), recordMask: recorder.record });
      const contractFail = official.pass === false ? `official: ${official.reason}` :
        rebuilt.pass === false ? `rebuilt: ${rebuilt.reason}` : null;
      row.masks = recorder.entries();
      row.skipped = Boolean(cmp.skipped) && !contractFail;
      row.match = row.skipped ? null : cmp.match === true && !contractFail;
      row.status = row.skipped ? "SKIPPED" : row.match ? "MATCH" : "DIFF";
      row.reason = cmp.match === false ? cmp.reason : contractFail ?? cmp.reason;
      if (cmp.diffs) row.diffs = boundEvidence(cmp.diffs);
    } else {
      row.skipped = Boolean(rebuilt.skipped);
      row.match = rebuilt.pass;
      row.status = row.skipped ? "SKIPPED" : row.match ? "PASS" : "FAIL";
      row.reason = rebuilt.reason;
    }
    row.reason = shortNote(row.reason);
    if (row.match === false) fail(`[${step.label}] ${row.reason}`);
    stepRows.push(row);
    if (mode === "diff" && o && o.value !== undefined) values.official.push(deserValue(o.value));
    else values.official.push(undefined);
    if (r && r.value !== undefined) values.rebuilt.push(deserValue(r.value));
    else values.rebuilt.push(undefined);
  }

  // 夹具门控（W14）：用例依赖的前序步骤结果（如 elementAtPoint 必须命中真实编辑区元素）在某一侧不成立时，该侧的
  // 目标调用无从构造。两侧同不成立 → SKIPPED（未验证，不计 MATCH 也不计 DIFF）；仅一侧不成立 → DIFF（会话态分歧）。
  if (tc.fixture) {
    const fixtureOk = (vals, resArr) => {
      if (!Array.isArray(resArr) || resArr.length === 0) return null;
      // 任一步被跳过（动态实参不可得的级联跳过）时夹具无从判定，交由三态跳过逻辑处理
      if (resArr.some((x) => !x || x.kind === "skipped")) return null;
      try {
        // fixture.ok 可返回布尔或 { ok, why }（why = 不成立的原因，如被遮挡时的归属进程）
        const r = tc.fixture.ok(vals, liveFacts);
        if (r && typeof r === "object") return { ok: Boolean(r.ok), why: String(r.why ?? "") };
        return { ok: Boolean(r), why: "" };
      } catch (e) {
        return { ok: false, why: String(e?.message ?? e) };
      }
    };
    const fo = fixtureOk(values.official, origSteps);
    const fr = fixtureOk(values.rebuilt, rebuiltSteps);
    const badSides = [
      ...(fo && fo.ok === false ? ["official"] : []),
      ...(fr && fr.ok === false ? ["rebuilt"] : []),
    ];
    const whyOf = (sides) =>
      sides
        .map((side) => (side === "official" ? fo.why : fr.why))
        .filter(Boolean)
        .join(" | ");
    const anyGood = (fo && fo.ok === true) || (fr && fr.ok === true);
    if (badSides.length > 0 && !anyGood && !firstFail) {
      const reason = `fixture_unavailable:${whyOf(badSides) || "real-element"}`;
      return {
        label: tc.label,
        ...metadata,
        status: "SKIPPED",
        match: null,
        skipped: true,
        reason,
        orig: "-",
        rebuilt: "-",
        steps: stepRows.map((st) => ({ ...st, status: "SKIPPED", match: null, skipped: true, reason })),
      };
    }
    // 仅一侧夹具不成立（另一侧可构造）→ 会话态分歧，记 DIFF。夹具缺失是根因，覆盖逐步比对留下的
    // value_mismatch 之类表层首因，让报告直接指出「哪一侧没能构造出真实元素」。
    if (badSides.length > 0) firstFail = `fixture_unavailable(${badSides.join("+")}): ${whyOf(badSides) || "real-element"}`;
  }

  // 稳态采样结论（settledPair）：官方基线自身不稳 → 未验证（SKIPPED）；我方不稳 → 我方非确定性（DIFF / FAIL）。
  let settleInfo = null;
  if (pair.settled) {
    const so = pair.settled.official;
    const sr = pair.settled.rebuilt;
    settleInfo = pair.settled;
    if (so && so.stable === false && !firstFail && sr.stable !== false) {
      const reason = `fixture_volatile(official): 连续 ${so.attempts} 次快照互不一致，官方基线自身不稳，无法判定对齐`;
      return {
        label: tc.label,
        ...metadata,
        status: "SKIPPED",
        match: null,
        skipped: true,
        reason,
        orig: stepRows[0]?.orig ?? "-",
        rebuilt: stepRows[0]?.rebuilt ?? "-",
        steps: stepRows.map((st) => ({ ...st, status: "SKIPPED", match: null, skipped: true, reason })),
        settled: settleInfo,
      };
    }
    if (sr.stable === false) {
      // 与上方 fixture_unavailable 同理：稳态采样自身的结论是根因，覆盖逐步比对留下的 value_mismatch 表层首因，
      // 让报告直接指出「我方连续 N 次快照互不一致」。
      firstFail = `self_inconsistent(rebuilt): 连续 ${sr.attempts} 次快照互不一致（夹具抖动或我方返回非确定）`;
    }
  }

  // 同一侧的跨步骤判据（consistency / invariants / census）：任一步被跳过或宿主失败时该侧不判
  const censuses = {};
  const unchecked = [];
  const sides =
    mode === "diff"
      ? [
          ["official", values.official, origSteps],
          ["rebuilt", values.rebuilt, rebuiltSteps],
        ]
      : [["rebuilt", values.rebuilt, rebuiltSteps]];
  for (const [side, vals, resArr] of sides) {
    const usable =
      Array.isArray(resArr) &&
      resArr.length > 0 &&
      resArr.every((x) => x && x.ok && x.kind !== "skipped" && x.kind !== "crashed" && x.kind !== "timeout");
    if (!usable) {
      const checks = [
        ...(tc.consistency ? ["consistency"] : []),
        ...(tc.invariants ?? []).map((inv) => inv.label),
        ...(tc.census ? [`census:${tc.census.path}`] : []),
      ];
      if (checks.length) unchecked.push({ side, checks });
      continue;
    }
    if (tc.consistency && resArr.length > 1) {
      for (let i = 1; i < resArr.length; i += 1) {
        const recorder = maskRecorder();
        const cmp = compareCallResults(resArr[0], resArr[i], { ...tc.compare, recordMask: recorder.record });
        for (const mask of recorder.entries()) {
          stepRows[i].masks.push({ ...mask, comparison: `self:${side}:0:${i}` });
        }
        if (cmp.match === false) {
          fail(`self_inconsistent(${side}) step#0 vs step#${i}: ${cmp.reason}`);
          break;
        }
      }
    }
    for (const inv of tc.invariants ?? []) {
      let ok = false;
      try {
        ok = Boolean(inv.check(vals, liveFacts, resolveLivePicker));
      } catch {
        ok = false;
      }
      if (!ok) fail(`invariant_failed(${side}): ${inv.label}`);
    }
    if (tc.census) {
      const set = new Set();
      for (const v of vals) {
        let cur = v;
        for (const seg of String(tc.census.path).split(".")) {
          if (cur == null) break;
          cur = cur[seg];
        }
        if (cur !== undefined && cur !== null) set.add(String(cur));
      }
      censuses[side] = [...set].sort();
    }
  }
  if (mode === "diff" && tc.census && censuses.official && censuses.rebuilt) {
    const rSet = new Set(censuses.rebuilt);
    const oSet = new Set(censuses.official);
    const oOnly = censuses.official.filter((x) => !rSet.has(x));
    const rOnly = censuses.rebuilt.filter((x) => !oSet.has(x));
    if (oOnly.length || rOnly.length) {
      fail(
        `census_mismatch(path=${tc.census.path}, orig_only=[${oOnly.join(",")}], rebuilt_only=[${rOnly.join(",")}]; orig={${censuses.official.join(",")}} rebuilt={${censuses.rebuilt.join(",")}})`,
      );
    }
  }

  // 依赖步骤跳过时跨步判据无法成立，整条用例也不得计 MATCH；已观察到的失败优先。
  const firstBad = stepRows.find((s) => s.match === false);
  const hasFail = Boolean(firstFail) || Boolean(firstBad);
  const caseSkipped = !hasFail && stepRows.some((s) => s.skipped);
  const match = hasFail ? false : caseSkipped ? null : true;
  const status = hasFail
    ? mode === "diff"
      ? "DIFF"
      : "FAIL"
    : caseSkipped
      ? "SKIPPED"
      : mode === "diff"
        ? "MATCH"
        : "PASS";
  const skippedReason = stepRows.find((s) => s.skipped)?.reason ?? stepRows[0]?.reason ?? "both_skipped";
  const row = {
    label: tc.label,
    ...metadata,
    status,
    match,
    skipped: caseSkipped,
    reason: hasFail
      ? firstFail || firstBad?.reason || "unknown"
      : caseSkipped
        ? skippedReason
        : (stepRows.find((s) => s.reason !== "match") ?? stepRows[0]).reason,
    orig: (firstBad ?? stepRows[0])?.orig ?? "-",
    rebuilt: (firstBad ?? stepRows[0])?.rebuilt ?? "-",
    steps: stepRows,
  };
  if (unchecked.length) row.unchecked = unchecked;
  if (tc.census) row.census = censuses;
  if (settleInfo) row.settled = settleInfo;
  return row;
}

export function win97ExitCode(summary, exportsOk, opts) {
  const ok = summary.diff === 0 && exportsOk && summary.casesExecuted > 0 &&
    (!opts.requireFullCoverage || summary.coverageGaps === 0);
  return ok || opts.noFail ? 0 : 1;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.noFail) console.warn("⚠ --no-fail：结果不阻断（DIFF / 覆盖缺口只记录）");
  const catalog = verifyCatalogIntegrity();
  if (!catalog.ok) {
    console.error(
      `[probe-matrix-win97] 97 导出清单不一致: expected=${catalog.expectedCount} defined=${catalog.definedCount} missing=[${catalog.missing}] extra=[${catalog.extra}] dupes=[${catalog.dupes}] badCases=[${catalog.badCases ?? []}]`,
    );
    process.exit(2);
  }
  if (opts.checkCatalog) {
    console.log(
      `[probe-matrix-win97] catalog verified ✓ (${catalog.definedCount}/${catalog.expectedCount} exports, milestones W10–W16, cases=${catalog.caseCount}, \`$dyn\` names ${catalog.usedDynNames.length}/${catalog.engineDynNames.length} in engine contract, \`$dyn\` args ${catalog.dynArgCount} field-checked (${catalog.dynArgsWithRequired} with required fields))`,
    );
    process.exit(0);
  }

  if (opts.mode !== "diff" && opts.mode !== "single") {
    console.error(`不支持的 --mode=${opts.mode}（仅支持 diff | single）`);
    process.exit(2);
  }

  const defaultOrig = path.resolve(SELF_DIR, "../../build/Release/ax_native.node");
  const defaultRebuilt = path.resolve(SELF_DIR, "build/Release/ax_native_win.node");
  const origPath = opts.mode === "diff" ? path.resolve(opts.orig || defaultOrig) : null;
  const rebuiltPath = path.resolve(opts.rebuilt || defaultRebuilt);
  const electronPath = resolveElectronHost(opts.electron);

  if (origPath && !fs.existsSync(origPath)) {
    console.error(`官方 addon 不存在: ${origPath}`);
    process.exit(2);
  }
  if (!fs.existsSync(rebuiltPath)) {
    console.error(`我方 addon 不存在: ${rebuiltPath}`);
    process.exit(2);
  }

  const filterRe = opts.filter ? new RegExp(opts.filter, "i") : null;
  const milestoneRe = opts.milestone ? new RegExp(`^${opts.milestone}$`, "i") : null;
  const specs = WIN97_SPECS.filter(
    (s) => (!filterRe || filterRe.test(s.name)) && (!milestoneRe || milestoneRe.test(s.milestone)),
  );
  if (opts.requireFullCoverage && specs.length !== WIN97_SPECS.length) {
    console.error("完整覆盖要求执行全目录：--filter / --milestone 排除了部分导出");
    process.exit(2);
  }
  if (specs.length === 0) {
    console.error("筛选结果为空：--filter / --milestone 没有匹配到任何导出函数");
    process.exit(2);
  }

  const engine = new WinParityEngine({
    mode: opts.mode,
    origPath,
    rebuiltPath,
    electronPath,
  });

  const startedAt = new Date().toISOString();
  const functionRows = [];
  let keysReport = null;
  let desktopFacts = null;
  let liveTool = null;
  let liveFacts = null;
  let clipboardBackupText = null;
  const touchesClipboard = specs.some(
    (s) =>
      s.milestone === "W13" &&
      (s.name === "readClipboardTextAsync" ||
        s.name === "writeClipboardTextAsync" ||
        s.name === "pasteboardBeginProvidedPaste"),
  );

  try {
    await engine.start();
    const { orig: origKeys, rebuilt: rebuiltKeys } = await engine.keys();
    const expectedList = loadExpectedWinExports();
    const rebuiltSet = new Set(rebuiltKeys?.sortedKeys ?? []);
    const origSet = new Set(origKeys?.sortedKeys ?? []);
    keysReport = {
      expectedCount: expectedList.length,
      origCount: origKeys ? origKeys.sortedKeys.length : null,
      rebuiltCount: rebuiltKeys ? rebuiltKeys.sortedKeys.length : 0,
      rebuiltMissing: expectedList.filter((k) => !rebuiltSet.has(k)),
      rebuiltExtra: (rebuiltKeys?.sortedKeys ?? []).filter((k) => !expectedList.includes(k)),
      origMissing: origKeys ? expectedList.filter((k) => !origSet.has(k)) : null,
      origExtra: origKeys ? origKeys.sortedKeys.filter((k) => !expectedList.includes(k)) : null,
    };

    // 独立桌面事实（会话号 / 前台窗口 pid / 任务栏矩形 / explorer 窗口 / 采样点）：写进报告，
    // 使 Session 1 与 Session 0 两份基线的「会话态上下文」可被事后核对
    try {
      desktopFacts = await engine.facts();
    } catch (err) {
      desktopFacts = { error: String(err?.message ?? err).slice(0, 200) };
    }

    // W12 实时窗口/主屏事实（供 {$live} 注入及 screenCaptureProbeWindows TOPMOST 校核）
    if (process.platform === "win32" && specs.some(specUsesLiveFacts)) {
      try {
        liveTool = new WinDesktopTool();
        await liveTool.start();
        liveFacts = await liveTool.facts();
      } catch (err) {
        liveFacts = null;
        if (desktopFacts && typeof desktopFacts === "object") {
          desktopFacts.liveToolError = String(err?.message ?? err).slice(0, 200);
        }
      }
    }

    // W13 写入剪贴板前先备份文本内容，finally 阶段恢复，避免残留测试文本
    if (touchesClipboard) {
      try {
        const snap = await engine.call("readClipboardTextAsync", [], { asyncCapMs: 5000 });
        const raw = snap.orig?.value !== undefined ? deserValue(snap.orig.value) : deserValue(snap.rebuilt?.value);
        if (raw && raw.ok === true && typeof raw.text === "string") {
          clipboardBackupText = raw.text;
        }
      } catch {
        // 备份失败不阻塞主流程
      }
    }

    for (const spec of specs) {
      const caseResults = [];
      let fnHasDiff = false;
      let firstDiffReason = "";
      let origSummary = "";
      let rebuiltSummary = "";

      for (const tc of spec.cases) {
        // 前台写入之后重新采样，避免拿运行开始时已过期的 HWND / Z 序为新用例作证。
        if (liveTool && tc.group === "W10-fixture") liveFacts = await liveTool.facts().catch(() => null);
        const row = await runSpecCase(engine, spec, tc, opts.mode, liveFacts, opts);
        caseResults.push(row);
        if (row.match === false) {
          fnHasDiff = true;
          if (!firstDiffReason) firstDiffReason = `[${tc.label}] ${row.reason}`;
          origSummary = row.orig;
          rebuiltSummary = row.rebuilt;
        } else if (row.match === true && !origSummary) {
          origSummary = row.orig;
          rebuiltSummary = row.rebuilt;
        }
      }

      const fnCasesMatch = caseResults.filter((c) => c.match === true).length;
      const fnCasesDiff = caseResults.filter((c) => c.match === false).length;
      const fnCasesSkipped = caseResults.filter((c) => c.skipped === true).length;
      const fnCasesExecuted = caseResults.length - fnCasesSkipped;
      const fnAllSkipped = !fnHasDiff && fnCasesExecuted === 0;
      const fnMatch = fnHasDiff ? false : fnAllSkipped ? null : true;
      const fnStatus = fnHasDiff
        ? opts.mode === "diff"
          ? "DIFF"
          : "FAIL"
        : fnAllSkipped
          ? "SKIPPED"
          : opts.mode === "diff"
            ? "MATCH"
            : "PASS";
      const skippedLabels = caseResults.filter((c) => c.skipped === true).map((c) => c.label);
      const skippedNote = skippedLabels.length
        ? `skipped ${skippedLabels.length}/${caseResults.length}: ${skippedLabels.join(",")}`
        : "";
      if (!origSummary && caseResults.length > 0) {
        origSummary = caseResults[0].orig;
        rebuiltSummary = caseResults[0].rebuilt;
      }

      functionRows.push({
        name: spec.name,
        milestone: spec.milestone,
        status: fnStatus,
        match: fnMatch,
        skipped: fnAllSkipped,
        casesTotal: caseResults.length,
        casesExecuted: fnCasesExecuted,
        casesMatch: fnCasesMatch,
        casesDiff: fnCasesDiff,
        casesSkipped: fnCasesSkipped,
        orig: origSummary || "-",
        rebuilt: rebuiltSummary || "-",
        diffReason: fnHasDiff ? firstDiffReason : "",
        skippedNote,
        cases: caseResults,
      });
    }
  } finally {
    if (clipboardBackupText !== null) {
      try {
        await engine.call("writeClipboardTextAsync", [clipboardBackupText], { asyncCapMs: 5000 });
      } catch {
        // 恢复失败不影响收尾关闭
      }
    }
    // W15/W16 安全网：无论中途成败都释放可能残留的按键 / 鼠标按下态并关闭覆盖层（对已闩锁的进程这些调用无副作用）
    try {
      await engine.sequence(
        [
          { method: "keyUpGlobal", args: ["shift"], asyncCapMs: 2000 },
          { method: "keyUpGlobal", args: ["ctrl"], asyncCapMs: 2000 },
          { method: "keyUpGlobal", args: ["alt"], asyncCapMs: 2000 },
          { method: "mouseUp", args: ["left"], asyncCapMs: 2000 },
          { method: "mouseUp", args: ["right"], asyncCapMs: 2000 },
          { method: "mouseUp", args: ["middle"], asyncCapMs: 2000 },
          { method: "ghostSetEnabled", args: [false], asyncCapMs: 2000 },
          { method: "ghostHide", args: [], asyncCapMs: 2000 },
        ],
        { asyncCapMs: 2000 },
      );
    } catch {
      // 安全网失败不阻塞收尾关闭
    }
    if (liveTool) await liveTool.close().catch(() => {});
    await engine.close();
  }

  // 按里程碑 W10–W16 聚合收敛统计（严格三态：MATCH / DIFF / SKIPPED，跳过不计入 MATCH）
  const byMilestone = {};
  for (const ms of ["W10", "W11", "W12", "W13", "W14", "W15", "W16"]) {
    const items = functionRows.filter((r) => r.milestone === ms);
    const msCases = items.flatMap((r) => r.cases);
    const msCasesSkipped = msCases.filter((c) => c.skipped === true).length;
    byMilestone[ms] = {
      total: items.length,
      match: items.filter((r) => r.match === true).length,
      diff: items.filter((r) => r.match === false).length,
      skipped: items.filter((r) => r.skipped === true).length,
      cases: msCases.length,
      casesExecuted: msCases.length - msCasesSkipped,
      casesMatch: msCases.filter((c) => c.match === true).length,
      casesDiff: msCases.filter((c) => c.match === false).length,
      casesSkipped: msCasesSkipped,
    };
  }

  const totalMatch = functionRows.filter((r) => r.match === true).length;
  const totalDiff = functionRows.filter((r) => r.match === false).length;
  const totalSkipped = functionRows.filter((r) => r.skipped === true).length;
  const allCases = functionRows.flatMap((r) => r.cases);
  const casesMatch = allCases.filter((c) => c.match === true).length;
  const casesDiff = allCases.filter((c) => c.match === false).length;
  const coverage = win97Coverage(allCases);
  const { casesSkipped, stepsSkipped } = coverage;
  const casesExecuted = allCases.length - casesSkipped;
  const allSteps = allCases.flatMap((c) => c.steps ?? []);
  const stepsMatch = allSteps.filter((s) => s.match === true).length;
  const stepsDiff = allSteps.filter((s) => s.match === false).length;
  const stepsExecuted = allSteps.length - stepsSkipped;
  const report = {
    probeSchemaVersion: 3,
    evidenceLimits: WIN97_EVIDENCE_LIMITS,
    noFail: opts.noFail,
    startedAt,
    mode: opts.mode,
    electron: electronPath,
    orig: origPath,
    rebuilt: rebuiltPath,
    exports: keysReport,
    desktopFacts,
    summary: {
      total: functionRows.length,
      match: totalMatch,
      diff: totalDiff,
      skipped: totalSkipped,
      cases: allCases.length,
      casesExecuted,
      casesMatch,
      casesDiff,
      ...coverage,
      steps: allSteps.length,
      stepsExecuted,
      stepsMatch,
      stepsDiff,
      byMilestone,
    },
    functions: functionRows,
  };

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  }

  // 输出人类可读逐函数对照表（差异原因在控制台截断到 220 字符，完整原文见 JSON 报告）
  const CONSOLE_REASON_MAX = 220;
  const consoleReason = (s) => (s.length > CONSOLE_REASON_MAX ? `${s.slice(0, CONSOLE_REASON_MAX - 1)}…` : s);
  console.log(`\n=== Win32 ax_native 97 导出对照矩阵 (${opts.mode.toUpperCase()}) ===`);
  console.log(`electron : ${electronPath}`);
  if (origPath) console.log(`official : ${origPath}`);
  console.log(`rebuilt  : ${rebuiltPath}`);
  console.log(
    `exports  : rebuilt=${keysReport.rebuiltCount}/${keysReport.expectedCount}` +
      (keysReport.origCount !== null ? ` official=${keysReport.origCount}/${keysReport.expectedCount}` : "") +
      (keysReport.rebuiltMissing.length ? ` missing=[${keysReport.rebuiltMissing.join(",")}]` : ""),
  );
  const f = desktopFacts?.rebuilt;
  if (f?.ok) {
    console.log(
      `desktop  : session=${f.session} fgPid=${f.fgPid} explorer=${(f.explorerPids ?? []).map((p) => p.pid).join("/") || "-"} frameHost=${(f.applicationFrameHostPids ?? []).map((p) => p.pid).join("/") || "-"} taskbar=${f.taskbar ? `${f.taskbar.x},${f.taskbar.y} ${f.taskbar.width}x${f.taskbar.height}` : "none"} explorerWindows=${(f.explorerWindows ?? []).length}`,
    );
  } else {
    console.log(`desktop  : facts unavailable (${desktopFacts?.error ?? desktopFacts?.rebuilt?.error ?? "unknown"})`);
  }
  console.log("");
  console.log(
    `${pad("STG", 4)} ${pad("STATUS", 7)} ${pad("FUNCTION", 36)} ${pad("OFFICIAL", 30)} ${pad("REBUILT", 30)} REASON`,
  );
  console.log("-".repeat(133));
  for (const row of functionRows) {
    const note = row.diffReason || (row.skippedNote ? `(${row.skippedNote})` : "");
    console.log(
      `${pad(row.milestone, 4)} ${pad(row.status, 7)} ${pad(row.name, 36)} ${pad(row.orig, 30)} ${pad(row.rebuilt, 30)} ${consoleReason(note)}`,
    );
  }
  console.log("-".repeat(133));
  const msSummary = Object.entries(byMilestone)
    .map(([m, s]) => `${m}:${s.match}/${s.total}${s.skipped ? `(skip:${s.skipped})` : ""}`)
    .join("  ");
  console.log(`里程碑收敛: ${msSummary}`);
  console.log(
    `用例收敛: ${casesMatch}/${casesExecuted} executed (${casesDiff} ${opts.mode === "diff" ? "DIFF" : "FAIL"}, ${casesSkipped} SKIPPED; total ${allCases.length}), ${stepsSkipped}/${allSteps.length} steps skipped`,
  );
  console.log(
    `总计: ${totalMatch}/${functionRows.length} ${opts.mode === "diff" ? "MATCH" : "PASS"}, ${totalDiff} ${opts.mode === "diff" ? "DIFF" : "FAIL"}, ${totalSkipped} SKIPPED`,
  );
  console.log(`SKIPPED ${casesSkipped} 用例 / ${stepsSkipped} 步 / coverageGaps ${coverage.coverageGaps}（掩码 ${coverage.masked} / 跨步判据未执行 ${coverage.unchecked}）`);
  if (opts.out) {
    console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  }

  const exportsOk = keysReport.rebuiltCount === keysReport.expectedCount &&
    keysReport.rebuiltMissing.length === 0 && keysReport.rebuiltExtra.length === 0 &&
    (opts.mode === "single" || (keysReport.origCount === keysReport.expectedCount &&
      keysReport.origMissing?.length === 0 && keysReport.origExtra?.length === 0));
  process.exit(win97ExitCode(report.summary, exportsOk, opts));
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error("[probe-matrix-win97] FATAL:", err?.stack ?? err);
    process.exit(2);
  });
}
