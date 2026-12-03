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
 *   node probe-matrix-win97.mjs --mode=diff --orig <official.node> --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>] [--filter <regex>] [--milestone W11] [--no-fail]
 *   node probe-matrix-win97.mjs --mode=single --rebuilt <rebuilt.node> [--out report.json] [--electron <exe>]
 *   node probe-matrix-win97.mjs --check-catalog   # 离线校验 97 函数清单与 ax-native-expected-win.txt 一致性
 *
 * W11 E2E 深度探针口径（自 W11 起每个函数都有「同一台真机、同一会话、同时调用官方与我方并逐值比对」的真实调用）：
 *   - 用例可写成 steps 多步状态序列（同一隔离进程内），{$step,$path} 引用前序返回值（如 elementAtPoint → readElement）；
 *   - {$dyn} 动态实参（self pid / explorer pid / 前台窗口 pid / ApplicationFrameHost pid / 最小化窗口 pid /
 *     任务栏·资源管理器窗口采样点）在隔离宿主进程内、调用发生的那一刻解析，两侧各取各的「同一桌面、同一进程态」
 *     事实值；当前会话态不可得（如无 ApplicationFrameHost.exe、Session 0 无前台窗口）时两侧同跳过记 SKIPPED
 *     （match=null、skipped=true，不计入 MATCH 也不计入 DIFF），一侧跳过一侧执行记 DIFF；
 *   - 比较一律类型保真：默认口径 = 顶层键集逐键比对 + 逐值精确；exactKeys 列出的键逐字精确、其余键只比类型；
 *     volatileKeys 列出的键只比类型标签（pid / window_id / title / bounds 等随进程与时刻变化，但 null 与 "" 仍判不等）；
 *   - consistency（同一侧连续两次调用结果必须相同）、invariants（同一侧多步之间的不变量）与 census（采样得到的
 *     role 词表两侧集合相等）是跨步骤判据，用于暴露「单次返回相同但状态机不同」的差异；
 *   - 报告里每个 DIFF 用例带首个差异路径与两侧类型保真值（steps[].origTyped / rebuiltTyped），不再只给可见摘要。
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

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
const EXPECTED_WIN_PATH = path.resolve(SELF_DIR, "../../tools/ax-native-expected-win.txt");

const VOLATILE_WINDOW_KEYS = new Set([
  "pid",
  "tid",
  "ownerPid",
  "windowId",
  "window_id",
  "bounds",
  "title",
  "layer",
  "producer_id",
  "window_generation",
  "process_start_time",
  "focused_input_window_id",
  "menu_foreground_host_window_id",
  "active",
  "focus",
  "capture",
  "menu_owner",
  "input",
  "ownerActive",
  "ownerName",
  "ownerBundleId",
  "bundle_id",
  "name",
  "aumid",
  "target_path",
  "id",
  "scale_factor",
]);

const VOLATILE_SCENE_KEYS = new Set([
  "mutation_sequence",
  "external_input_sequence",
  "input_monitor_counters",
  "producer_id",
  "process_start_time",
  "window_generation",
  "foreground_root_window_id",
  "root_window_id",
  "active",
  "focus",
  "input",
  "root_input",
  "input_roots",
  "surfaces",
  "decorative",
  "decorative_summaries",
  "filtered",
  "independent_candidates",
]);

const VOLATILE_GHOST_KEYS = new Set([
  "x",
  "y",
  "displayGeneration",
  "idleAlpha",
  "occlusionAlpha",
  "feedbackAlpha",
  "occlusionUncertainMisses",
  "screenIdx",
]);

// -----------------------------------------------------------------------------
// W11 E2E 深度探针公共件
// -----------------------------------------------------------------------------

// UIA 元素返回对象里随宿主进程与调用时刻变化的键：只比类型标签；role / actions / enabled / editable /
// has_menu 逐值精确，完整键集逐键比对（甄别被 JSON.stringify 丢弃的 undefined 值键与条件键）。
const VOLATILE_ELEMENT_KEYS = new Set(["ref", "title", "value", "bounds", "focused", "ownerPid"]);
const ELEMENT_ROLE_COMPARE = { exactKeys: ["role"] };
const ELEMENT_FULL_COMPARE = { volatileKeys: VOLATILE_ELEMENT_KEYS };
const APP_ENTRY_COMPARE = { volatileKeys: VOLATILE_WINDOW_KEYS };
// winAxElementFromToken：仅 element 指针（两侧各自进程内的地址）只比类型；ok、reason 等其余键与键集全部精确比对。
// 不能写 exactKeys:["ok"]——exactKeys 的语义是「不在列表里的顶层键全部降为只比类型」，会把
// reason:"token_unknown" vs reason:"别的错误码" 脱敏成同类型而静默判等（复核实测）。
const TOKEN_COMPARE = { volatileKeys: new Set(["element"]) };
const CAPTURE_COMPARE = {
  volatileKeys: new Set([...VOLATILE_WINDOW_KEYS, ...VOLATILE_ELEMENT_KEYS]),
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

function resolveLivePicker(liveFacts, name) {
  if (!liveFacts) return null;
  if (name === "realWindow") {
    return (
      pickLiveFact(liveFacts, "notepadWindow") ??
      pickLiveFact(liveFacts, "explorerWindow") ??
      pickLiveFact(liveFacts, "normalWindow")
    );
  }
  // W14：真实靶窗客户区中下部采样点（记事本编辑区；顶部留出标签栏 / 菜单栏），x / y 以 $path:"0" / "1" 取用。
  if (name === "realWindowCenter") {
    const w = resolveLivePicker(liveFacts, "realWindow");
    const exb = w ? w.exb : null;
    if (!Array.isArray(exb) || exb[2] < 200 || exb[3] < 150) return undefined;
    return [Math.round(exb[0] + exb[2] * 0.5), Math.round(exb[1] + exb[3] * 0.62)];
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
// W14 E2E 深度探针公共件（真实记事本窗口 / 编辑区元素句柄链 / 桌面瞬时态裁剪 / 夹具门控）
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

const typedTagOf = (t) => (Array.isArray(t) ? t[0] : typeof t);

// 把一张随桌面瞬时态漂移的整表降为「数组形态 + 首元素键集」：全桌面级列表（filtered / independent_candidates /
// decorative_summaries）在官方与我方两次调用之间可能因某个无关顶层窗口出现/消失而变化，逐值比对会把桌面漂移
// 误判成行为差异；裁剪后仍校验其为数组、是否为空与元素键集，其余路径（surfaces / 归属 / 装饰原因）照常逐值精确。
function pruneArrayShape(t) {
  if (!Array.isArray(t) || t[0] !== "arr") return ["pruned", "non_array", typedTagOf(t)];
  const first = t[1][0];
  const keys = Array.isArray(first) && first[0] === "obj" ? first[2].map(([k]) => k).sort() : null;
  return ["pruned", "array", t[1].length > 0 ? "nonempty" : "empty", keys];
}

export function pruneTyped(t, rules, path = "$") {
  if (!Array.isArray(t)) return t;
  if (rules[path]) return pruneArrayShape(t);
  if (t[0] === "arr") return ["arr", t[1].map((item, i) => pruneTyped(item, rules, `${path}[${i}]`))];
  if (t[0] === "obj") return ["obj", t[1], t[2].map(([k, v]) => [k, pruneTyped(v, rules, `${path}.${k}`)])];
  return t;
}

function pruneResult(res, rules) {
  if (!res || res.value === undefined || !Array.isArray(res.value)) return res;
  return { ...res, value: pruneTyped(res.value, rules) };
}

// enumerateSurfacesForFrame：window / surface 级字段里随进程与时刻变化的键（VOLATILE_WINDOW_KEYS）只比类型；
// surface_kind / relation / class_name / attribution_failure / reason 等分类结论逐值精确；全桌面级三表裁剪为形态。
const SURFACES_COMPARE = Object.freeze({
  volatileKeys: VOLATILE_WINDOW_KEYS,
  prune: Object.freeze({ "$.filtered": true, "$.independent_candidates": true, "$.decorative_summaries": true }),
});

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
const ELEMENT_FIXTURE = Object.freeze({
  ok: (vals) => isElementOrNull(vals[0]) && vals[0] !== null,
});
// 需要 BigInt 句柄的链：还要求 winAxElementFromToken 真的签发了句柄，否则目标调用只会拿到 undefined 实参、
// 两侧同为 TypeError —— 那是探针自己制造的无效调用，不是有效对照。
const EDIT_FIXTURE = Object.freeze({
  ok: (vals) => isElementOrNull(vals[0]) && vals[0] !== null && vals[1]?.ok === true && typeof vals[1]?.element === "bigint",
});
// elementAtPoint 仅作为取记事本编辑区元素句柄的前置夹具；setValue 等用例会修改编辑区文本，
// 导致空白文本（UIA null）与非空文本（string）在两次顺序调用间类型翻转，故仅对本前置步骤裁剪 $.value。
const EDIT_LOOKUP_COMPARE = Object.freeze({ ...ELEMENT_ROLE_COMPARE, prune: Object.freeze({ "$.value": true }) });
function editChain(tailSteps) {
  return [
    { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
    { label: "winAxElementFromToken", method: "winAxElementFromToken", args: [refOf(0)], compare: TOKEN_COMPARE, expect: EXPECT_HANDLE },
    ...tailSteps,
    { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {}, expect: EXPECT_BOOL },
  ];
}
const HOST_H = LIVE.notepadH;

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
 *     - singleExpect: --mode=single 下的单边契约断言：{ kind?, errorName?, errorContains?, check?(val, res) }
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
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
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
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v.x === "number" && typeof v.y === "number",
        },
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
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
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
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "promise_resolved", check: (v) => Array.isArray(v) },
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
        compare: { compareMode: "type_only" },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "number",
        },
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
            compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
            expect: { kind: "sync_return", check: (v) => Array.isArray(v) },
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
        compare: APP_ENTRY_COMPARE,
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        label: "foreground-pid",
        args: [DYN.fgPid],
        compare: APP_ENTRY_COMPARE,
        singleExpect: { kind: "sync_return", check: isAppEntryOrNull },
      },
      {
        // UWP 宿主进程（若存在）：验证 ApplicationFrameHost 的归属与 bundle_id 口径
        label: "application-frame-host-pid",
        args: [DYN.frameHostPid],
        compare: APP_ENTRY_COMPARE,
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
        compare: APP_ENTRY_COMPARE,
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
        // pid / window_id / title / bounds / ref 只比类型
        label: "explorer-pid",
        args: [DYN.explorerPid],
        compare: CAPTURE_COMPARE,
        asyncCapMs: 15000,
        singleExpect: { kind: "sync_return", check: isSnapshotOrNull },
      },
      {
        label: "foreground-pid",
        args: [DYN.fgPid],
        compare: CAPTURE_COMPARE,
        asyncCapMs: 15000,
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
        compare: { compareMode: "keys_only" },
        singleExpect: {
          kind: "sync_return",
          check: isElementOrNull,
        },
      },
      {
        // 任务栏空区：Win11 任务栏 XAML 岛的 ControlType 50040 → 官方 "AppBar"，我方 W10 映射表缺项 → "Unknown"
        label: "taskbar-left",
        args: pt("taskbar_left"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-center",
        args: pt("taskbar_center"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-start",
        args: pt("taskbar_start"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "taskbar-right",
        args: pt("taskbar_right"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 桌面图标：回收站（首个图标）图标的图标区
        label: "desktop-icon",
        args: [70, 55],
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-window",
        args: pt("explorer_window"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-nav",
        args: pt("explorer_nav"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 命令栏（WinUI CommandBar，ControlType 50040）：官方 "AppBar"，映射表缺项的一方会暴露为 "Unknown"/"Custom"
        label: "explorer-commandbar",
        args: pt("explorer_commandbar"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "explorer-appbar-left",
        args: pt("explorer_appbar_left"),
        compare: ELEMENT_ROLE_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 资源管理器窗口网格：role 逐字 + 完整键集；两侧 role 词表必须相等（AppBar / SemanticZoom / Custom 落在其中即被覆盖）
        label: "explorer-grid",
        steps: Array.from({ length: EXPLORER_GRID_POINTS }, (_, i) => ({
          label: `explorer-grid[${i}]`,
          args: pt("explorer_grid", i),
        })),
        compare: ELEMENT_ROLE_COMPARE,
        census: { path: "role" },
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 整条任务栏逐点扫描：role 逐字 + 完整键集；两侧 role 词表（census）必须相等
        label: "taskbar-sweep",
        steps: Array.from({ length: TASKBAR_SWEEP_POINTS }, (_, i) => ({
          label: `taskbar-sweep[${i}]`,
          args: pt("taskbar_sweep", i),
        })),
        compare: ELEMENT_ROLE_COMPARE,
        census: { path: "role" },
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "desktop-icon-grid",
        steps: DESKTOP_ICON_GRID.map(([x, y], i) => ({
          label: `desktop-icon-grid[${i}](${x},${y})`,
          args: [x, y],
        })),
        compare: ELEMENT_ROLE_COMPARE,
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
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-taskbar-left",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_left"), compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-desktop-icon",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: [70, 55], compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        label: "real-ref-explorer-window",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_window"), compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
          { label: "readElement-again", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 命令栏 AppBar 元素经 readElement 回读：role 必须与 elementAtPoint 一致（全量键 + 除易变键外逐值精确）
        label: "real-ref-explorer-commandbar",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_commandbar"), compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 去掉 :generation:N 的 ref：官方实测严格按完整 ref 串查表、不回落无代次键，readElement 返回 null
        // （见真机落盘基线 win97-*-w10baseline-full.json；此前注释引用蓝图双索引措辞易误导为可解析，已更正）。
        label: "ref-no-generation",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_ROLE_COMPARE },
          { label: "readElement", args: [{ $dyn: "no_generation", from: refOf(0) }], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
        singleExpect: { kind: "sync_return", check: isElementOrNull },
      },
      {
        // 元素生命周期：fromToken → release 后再 readElement(同 ref)，两侧缓存语义必须一致
        label: "read-after-release",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_left"), compare: ELEMENT_ROLE_COMPARE },
          { label: "winAxElementFromToken", method: "winAxElementFromToken", args: [refOf(0)], compare: TOKEN_COMPARE },
          { label: "winAxElementRelease", method: "winAxElementRelease", args: [handleOf(1)], compare: {} },
          { label: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE },
        ],
        compare: ELEMENT_FULL_COMPARE,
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
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("taskbar_center"), compare: ELEMENT_ROLE_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-desktop-icon",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: [70, 55], compare: ELEMENT_ROLE_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-explorer-window",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_window"), compare: ELEMENT_ROLE_COMPARE },
          { label: "getWindowId", args: [refOf(0)], compare: {} },
        ],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
      {
        label: "real-ref-explorer-commandbar",
        steps: [
          { label: "elementAtPoint", method: "elementAtPoint", args: pt("explorer_commandbar"), compare: ELEMENT_ROLE_COMPARE },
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
            compare: ELEMENT_ROLE_COMPARE,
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
        compare: { shapeOnlyArray: true, volatileKeys: VOLATILE_WINDOW_KEYS },
        singleExpect: { kind: "sync_return", check: (v) => Array.isArray(v) },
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
        compare: { compareMode: "keys_only" },
        // 修复：官方 4.0.0 与 surface_menu_win.cc:220 对无效 HWND 返回 null，允许 null 或对象。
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
        // 真实记事本根窗：surfaces（归属链 / Z 序 layer / 分类结论）逐值精确，全桌面级三表只比形态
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
        label: "taskbar-root",
        args: [{ $dyn: "explorerPid" }, LIVE.taskbarH],
        compare: SURFACES_COMPARE,
        asyncCapMs: 15000,
        singleExpect: {
          kind: "sync_return",
          check: (v) => Boolean(v) && typeof v === "object" && Array.isArray(v.surfaces),
        },
      },
      {
        // pid 与根窗属主不符：两侧对「pid 不匹配的有效窗口」的归类必须一致
        label: "notepad-root-foreign-pid",
        args: [{ $dyn: "selfPid" }, LIVE.notepadH],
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
        // 真实记事本窗口：全部 21 字段键集逐键比对，布尔 / 分类字段逐值精确，句柄 / pid / 时间等易变键只比类型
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
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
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
        // 真实编辑区元素：写入 ASCII 文本后 readElement 回读（value 只比类型，ok / axError 逐值精确）
        label: "notepad-edit-set",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
          { label: "setValue(W14-set)", args: [refOf(0), "W14-set"], expect: EXPECT_AX_RESULT },
          { label: "readElement(after)", method: "readElement", args: [refOf(0)], compare: ELEMENT_FULL_COMPARE, expect: EXPECT_ELEMENT },
        ],
        compare: {},
        fixture: ELEMENT_FIXTURE,
        singleExpect: { check: EXPECT_AX_RESULT },
      },
      {
        // 空串写入（清空编辑区）
        label: "notepad-edit-set-empty",
        steps: [
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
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
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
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
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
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
          { label: "elementAtPoint(notepad-edit)", method: "elementAtPoint", args: [LIVE.cx, LIVE.cy], compare: EDIT_LOOKUP_COMPARE, expect: EXPECT_ELEMENT },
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
  // =========================================================================
  {
    name: "windowsOperationScene",
    milestone: "W15",
    cases: [
      {
        // 修复：真实签名为 (rootWindowId, hostWindowId)，缺参或无效窗口对返回 null（input_hook_win.cc:784）。
        label: "bogus-windows",
        args: [999999123, 999999124],
        compare: { compareMode: "keys_only", volatileKeys: VOLATILE_SCENE_KEYS },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v === null || typeof v === "object",
        },
      },
    ],
  },
  {
    name: "hasActiveInputHolds",
    milestone: "W15",
    cases: [
      {
        label: "initial",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "cancelPendingInputHolds",
    milestone: "W15",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "cancelInputHoldsForSession",
    milestone: "W15",
    cases: [
      {
        label: "empty-session",
        args: ["nonexistent-session-97"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "holdKeyGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "holdKeyGlobal(text, durationMs) expects a key chord and a duration",
        },
      },
    ],
  },
  {
    name: "holdKeyGlobalAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration",
        },
      },
      {
        label: "invalid-chord-returns-promise",
        args: ["__nonexistent_key_97__", 10],
        compare: {},
        singleExpect: {
          kind: "promise_resolved",
          check: (v) => typeof v === "boolean",
        },
      },
    ],
  },
  {
    name: "keyDownGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "keyDownGlobal(text) expects a key chord string",
        },
      },
    ],
  },
  {
    name: "keyUpGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "keyUpGlobal(text) expects a key chord string",
        },
      },
    ],
  },
  {
    name: "pressKeyGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "pressKeyGlobal(text) expects a key chord string",
        },
      },
      {
        label: "empty-chord",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "typeTextGlobal",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "typeTextGlobal(text) expects a string",
        },
      },
      {
        label: "empty-text",
        args: [""],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => typeof v === "boolean" },
      },
    ],
  },
  {
    name: "typeTextGlobalAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "typeTextGlobalAsync(text) expects a string",
        },
      },
      {
        label: "empty-text",
        args: [""],
        compare: {},
        singleExpect: { kind: "promise_resolved" },
      },
    ],
  },
  {
    name: "moveTo",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "moveTo(x, y) expects two finite numbers",
        },
      },
    ],
  },
  {
    name: "mouseDown",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "mouseDown(button) expects a button string",
        },
      },
      {
        label: "bogus-button",
        args: ["bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "mouseUp",
    milestone: "W15",
    cases: [
      {
        label: "bad-arg",
        args: [42],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "mouseUp(button) expects a button string",
        },
      },
      {
        label: "bogus-button",
        args: ["bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "clickAtPoint",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers chord",
        },
      },
    ],
  },
  {
    name: "clickAtPointAsync",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: ["x", 1, 2, "left", 1, ""],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
        },
      },
    ],
  },
  {
    name: "drag",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, 3],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "drag(fromX, fromY, toX, toY, button) expects four numbers and a button",
        },
      },
      {
        label: "bogus-button",
        args: [1, 2, 3, 4, "bogus"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },
  {
    name: "scrollAt",
    milestone: "W15",
    cases: [
      {
        label: "bad-args",
        args: [1, 2, "x"],
        compare: {},
        singleExpect: {
          kind: "sync_throw",
          errorName: "TypeError",
          errorContains: "scrollAt(x, y, delta, direction) expects three numbers and a direction",
        },
      },
      {
        label: "bogus-dir",
        args: [10, 10, 1, "sideways"],
        compare: {},
        singleExpect: { kind: "sync_return", check: (v) => v === false },
      },
    ],
  },

  // =========================================================================
  // W16 — Ghost 像素级覆盖窗与 16 导出（16 项）
  // =========================================================================
  {
    name: "ghostInit",
    milestone: "W16",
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
    name: "ghostShow",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostHide",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetEnabled",
    milestone: "W16",
    cases: [
      {
        label: "disable",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetMultiCursorEnabled",
    milestone: "W16",
    cases: [
      {
        label: "false",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetCapture",
    milestone: "W16",
    cases: [
      {
        label: "false",
        args: [false],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostMove",
    milestone: "W16",
    cases: [
      {
        label: "coords",
        args: [100, 200],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostClickRipple",
    milestone: "W16",
    cases: [
      {
        label: "coords",
        args: [150, 250],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostBeginAction",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostEndAction",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostBeginActionWithTitle",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: [0, "s1", "Probe Title"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSessionTurnEnd",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostSetRequestSession",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostRemoveSession",
    milestone: "W16",
    cases: [
      {
        label: "session-s1",
        args: ["s1"],
        compare: {},
        singleExpect: { kind: "sync_return" },
      },
    ],
  },
  {
    name: "ghostState",
    milestone: "W16",
    cases: [
      {
        label: "snapshot",
        args: [],
        compare: { volatileKeys: VOLATILE_GHOST_KEYS },
        singleExpect: {
          kind: "sync_return",
          check: (v) => v && typeof v === "object" && typeof v.enabled === "boolean",
        },
      },
    ],
  },
  {
    name: "ghostPaletteSelftest",
    milestone: "W16",
    cases: [
      {
        label: "default",
        args: [],
        compare: {},
        // 修复：官方 4.0.0 与 ghost_cursor_win.cc:219 返回的 palette 为键 "0".."10" 的 11 色对象而非数组。
        singleExpect: {
          kind: "sync_return",
          check: (v) =>
            Boolean(
              v &&
                typeof v === "object" &&
                v.palette &&
                typeof v.palette === "object" &&
                !Array.isArray(v.palette) &&
                Object.keys(v.palette).length === 11,
            ),
        },
      },
    ],
  },
];

function loadExpectedWinExports() {
  return fs
    .readFileSync(EXPECTED_WIN_PATH, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

function verifyCatalogIntegrity() {
  const expected = loadExpectedWinExports();
  const defined = WIN97_SPECS.map((s) => s.name).sort();
  const expectedSet = new Set(expected);
  const definedSet = new Set(defined);
  const missing = expected.filter((n) => !definedSet.has(n));
  const extra = defined.filter((n) => !expectedSet.has(n));
  const dupes = defined.filter((n, i) => i > 0 && defined[i - 1] === n);
  return {
    ok: missing.length === 0 && extra.length === 0 && dupes.length === 0 && defined.length === 97,
    expectedCount: expected.length,
    definedCount: defined.length,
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
    checkCatalog: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--check-catalog") opts.checkCatalog = true;
    else if (a === "--no-fail") opts.noFail = true;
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
    return { pass: true, reason: "ok" };
  }
  if (typeof expect.check === "function") {
    const val = res.value !== undefined ? deserValue(res.value) : undefined;
    let ok = false;
    try {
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
function normalizeSteps(spec, tc) {
  const raw = tc.steps ?? [{ args: tc.args ?? [] }];
  return raw.map((s, i) => ({
    label: s.label ?? (raw.length > 1 ? `#${i}:${s.method ?? spec.name}` : spec.name),
    method: s.method ?? spec.name,
    args: s.args ?? [],
    asyncCapMs: s.asyncCapMs ?? tc.asyncCapMs ?? 5000,
    compare: s.compare,
    expect: s.expect,
  }));
}

// 把 engine.call / sequence / freshSequence 的回包统一成「每步一个结果」的数组；
// 宿主级失败（timeout / crashed）时同一种失败覆盖全部步骤。
function toStepResults(res, steps) {
  if (!res) return null;
  if (Array.isArray(res.steps)) return res.steps;
  return steps.map(() => res);
}

const TYPED_EXCERPT = 2400;
// DIFF 步骤附两侧类型保真值原文（typed 树 JSON），供事后甄别「可见 JSON 相同」的差异
function typedExcerpt(res) {
  if (!res || res.value === undefined) return undefined;
  const s = JSON.stringify(res.value);
  return s.length > TYPED_EXCERPT ? `${s.slice(0, TYPED_EXCERPT)}…` : s;
}

export async function runSpecCase(engine, spec, tc, mode, liveFacts = null) {
  const rawSteps = normalizeSteps(spec, tc);
  // 替换主控侧共享实时桌面事实（{$live}），确保官方与我方拿到同一实时窗口/主屏坐标；
  // 事实不可得时（如 Session 0 无可见窗、未开记事本）两侧同跳过，记三态 SKIPPED（不计 MATCH 也不计 DIFF）。
  const steps = [];
  for (const s of rawSteps) {
    const resolved = resolveLiveValue(s.args, liveFacts);
    if (!resolved.ok) {
      const reason = `live_fact_unavailable:${resolved.missing}`;
      return {
        label: tc.label,
        status: "SKIPPED",
        match: null,
        skipped: true,
        reason,
        orig: "-",
        rebuilt: "-",
        steps: rawSteps.map((st) => ({
          label: st.label,
          method: st.method,
          status: "SKIPPED",
          match: null,
          skipped: true,
          reason,
          orig: "-",
          rebuilt: "-",
        })),
      };
    }
    steps.push({ ...s, args: resolved.value });
  }
  const opts = { asyncCapMs: tc.asyncCapMs ?? 5000 };
  const usesRefs = steps.some((s) => s.args.some(isPassthroughArg)) || steps.length > 1;
  let pair;
  if (tc.fresh) pair = await engine.freshSequence(steps, opts);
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
    const row = { label: step.label, method: step.method };
    if (mode === "diff") {
      // prune：把随桌面瞬时态漂移的全桌面级列表降为形态后再比对（规则随 compare 口径一并声明，见 W14 公共件），
      // 其余路径仍逐值精确；引擎的 compareCallResults 忽略 opts.prune。
      const stepPrune = step.compare?.prune ?? tc.compare?.prune ?? tc.prune ?? null;
      const oC = stepPrune ? pruneResult(o, stepPrune) : o;
      const rC = stepPrune ? pruneResult(r, stepPrune) : r;
      const cmp = compareCallResults(oC, rC, step.compare ?? tc.compare ?? {});
      const isSkip = Boolean(cmp.skipped);
      row.status = isSkip ? "SKIPPED" : cmp.match === true ? "MATCH" : "DIFF";
      row.match = isSkip ? null : cmp.match === true;
      row.skipped = isSkip;
      row.reason = cmp.reason;
      row.orig = o ? summarizeCallResult(o) : "-";
      row.rebuilt = summarizeCallResult(r);
      if (cmp.match === false) {
        fail(`[${step.label}] ${cmp.reason}`);
        row.origTyped = typedExcerpt(o);
        row.rebuiltTyped = typedExcerpt(r);
        row.diffs = cmp.diffs;
      }
    } else {
      const ev = evaluateSingleCase(r, step.expect ?? tc.singleExpect);
      const isSkip = Boolean(ev.skipped);
      row.status = isSkip ? "SKIPPED" : ev.pass === true ? "PASS" : "FAIL";
      row.match = isSkip ? null : ev.pass === true;
      row.skipped = isSkip;
      row.reason = ev.reason;
      row.orig = "-";
      row.rebuilt = summarizeCallResult(r);
      if (ev.pass === false) {
        fail(`[${step.label}] ${ev.reason}`);
        row.rebuiltTyped = typedExcerpt(r);
      }
    }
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
        return Boolean(tc.fixture.ok(vals));
      } catch {
        return false;
      }
    };
    const fo = fixtureOk(values.official, origSteps);
    const fr = fixtureOk(values.rebuilt, rebuiltSteps);
    const badSides = [
      ...(fo === false ? ["official"] : []),
      ...(fr === false ? ["rebuilt"] : []),
    ];
    const anyGood = fo === true || fr === true;
    if (badSides.length > 0 && !anyGood) {
      const reason = "fixture_unavailable:real-element";
      return {
        label: tc.label,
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
    if (badSides.length > 0) firstFail = `fixture_unavailable(${badSides.join("+")}): real-element`;
  }

  // 同一侧的跨步骤判据（consistency / invariants / census）：任一步被跳过或宿主失败时该侧不判
  const censuses = {};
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
    if (!usable) continue;
    if (tc.consistency && resArr.length > 1) {
      const casePrune = tc.compare?.prune ?? tc.prune ?? null;
      for (let i = 1; i < resArr.length; i += 1) {
        const cmp = compareCallResults(
          casePrune ? pruneResult(resArr[0], casePrune) : resArr[0],
          casePrune ? pruneResult(resArr[i], casePrune) : resArr[i],
          tc.compare ?? {},
        );
        if (cmp.match === false) {
          fail(`self_inconsistent(${side}) step#0 vs step#${i}: ${cmp.reason}`);
          break;
        }
      }
    }
    for (const inv of tc.invariants ?? []) {
      let ok = false;
      try {
        ok = Boolean(inv.check(vals, liveFacts));
      } catch (e) {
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

  // 用例级三态判定（修复 W11 验收第 1 轮探针缺陷：不得把两侧同跳过记成 MATCH）：
  //  · 任一步失败或跨步判据失败 → DIFF/FAIL（match=false, skipped=false）；
  //  · 无失败但针对目标函数的步骤全部被跳过（未验证）→ SKIPPED（match=null, skipped=true）；
  //  · 至少有一真实执行步且无失败 → MATCH/PASS（match=true, skipped=false）。
  const firstBad = stepRows.find((s) => s.match === false);
  const hasFail = Boolean(firstFail) || Boolean(firstBad);
  const targetSteps = stepRows.filter((s) => s.method === spec.name);
  const effectiveSteps = targetSteps.length > 0 ? targetSteps : stepRows;
  const caseSkipped =
    !hasFail && effectiveSteps.length > 0 && effectiveSteps.every((s) => s.skipped === true);
  const match = hasFail
    ? false
    : caseSkipped
      ? null
      : Boolean(stepRows.length) && stepRows.every((s) => s.match === true || s.skipped === true);
  const status = hasFail
    ? mode === "diff"
      ? "DIFF"
      : "FAIL"
    : caseSkipped
      ? "SKIPPED"
      : mode === "diff"
        ? "MATCH"
        : "PASS";
  const skippedReason = effectiveSteps.find((s) => s.skipped)?.reason ?? stepRows[0]?.reason ?? "both_skipped";
  const row = {
    label: tc.label,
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
  if (tc.census) row.census = censuses;
  return row;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const catalog = verifyCatalogIntegrity();
  if (!catalog.ok) {
    console.error(
      `[probe-matrix-win97] 97 导出清单不一致: expected=${catalog.expectedCount} defined=${catalog.definedCount} missing=[${catalog.missing}] extra=[${catalog.extra}] dupes=[${catalog.dupes}]`,
    );
    process.exit(2);
  }
  if (opts.checkCatalog) {
    console.log(
      `[probe-matrix-win97] catalog verified ✓ (${catalog.definedCount}/${catalog.expectedCount} exports, milestones W10–W16, cases=${WIN97_SPECS.reduce((n, s) => n + s.cases.length, 0)})`,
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
        const row = await runSpecCase(engine, spec, tc, opts.mode, liveFacts);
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
  const casesSkipped = allCases.filter((c) => c.skipped === true).length;
  const casesExecuted = allCases.length - casesSkipped;
  const allSteps = allCases.flatMap((c) => c.steps ?? []);
  const stepsMatch = allSteps.filter((s) => s.match === true).length;
  const stepsDiff = allSteps.filter((s) => s.match === false).length;
  const stepsSkipped = allSteps.filter((s) => s.skipped === true).length;
  const stepsExecuted = allSteps.length - stepsSkipped;
  const report = {
    probeSchemaVersion: 2,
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
      casesSkipped,
      steps: allSteps.length,
      stepsExecuted,
      stepsMatch,
      stepsDiff,
      stepsSkipped,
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
  if (opts.out) {
    console.log(`JSON 报告已写入: ${path.resolve(opts.out)}`);
  }

  const exportsOk =
    keysReport.rebuiltMissing.length === 0 && keysReport.rebuiltExtra.length === 0;
  // 退出码：无 DIFF、导出完整且至少有 1 条真实执行用例（全量 SKIPPED 不得假绿）
  const ok = totalDiff === 0 && exportsOk && casesExecuted > 0;
  process.exit(ok || opts.noFail ? 0 : 1);
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main().catch((err) => {
    console.error("[probe-matrix-win97] FATAL:", err?.stack ?? err);
    process.exit(2);
  });
}
