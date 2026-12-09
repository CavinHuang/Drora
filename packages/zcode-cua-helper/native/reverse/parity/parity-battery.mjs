// A 层：参数电池（136 导出 × 全位置类型突变）。
// 两类：
//   generic —— 只读/纯状态导出：元组数 0..7 全扫，每位置用通用值池 T 单点突变。
//   curated —— 有副作用的导出（注入/激活/结束进程/剪贴板/画窗）：按契约表
//              parity-sigs.json 逐位置取「合法样本 + 该位置种类的保守值池」，坐标位置
//              只给测试靶窗口内的点或非有限值——任何通过校验的调用都只会落在
//              受控测试靶上，绝不落到用户窗口。开启类布尔在 A 层只给假值（真值归 C 层）。
import { ser, brief } from "./parity-typed.mjs";
import { sameNorm } from "./parity-engine.mjs";

function namedFn() {}

// 通用值池（17 值）
export const T = [
  undefined, null, "", "x", 0, -1, 1, 1.5, NaN, Infinity, true, false, {}, [],
  Buffer.alloc(0), Buffer.from("abc"), namedFn,
];
// fd 类导出不得碰 0/1（宿主的 IPC 管道）：换成大概率未打开的高位 fd
const T_NOFD = T.map((v) => (v === 0 ? 40 : v === 1 ? 41 : v === 1.5 ? 42 : v));

export const GENERIC_EXPORTS = [
  "probeAccessibility", "probeAccessibilityStatus", "isTrusted", "readTccDbGranted", "screenCaptureStatus",
  "verifyProcessCodeSignature", "verifyProcessCodeSignatureWithAuditToken", "getPeerCredentials",
  "listWindows", "listApplications", "applicationInfo", "getWindowId", "displays", "cursorPoint",
  "elementAtPoint", "readElement", "policyIdentityAtPoint",
  "preventActivation", "reenableActivation", "isFocusStealPrevented",
  "parentProcessPid", "responsibleProcessPid", "peerCodeSigningSummary", "setCpsActivationDisabled",
  "cancelPendingInputHolds", "cancelInputHoldsForSession",
  "captureApp", "captureAppAsync", "captureAppDiagnostic", "captureWindowImage", "captureWindowImageVerified",
  "captureWindowImageVerifiedAsync", "applicationIconPngAsync", "inspectPngContent", "ackCaptureEpoch",
  "releaseCaptureEpoch", "screenCaptureProbeWindows",
  "ghostState", "ghostGeometrySelftest", "ghostMotionSelftest", "ghostPaletteSelftest",
  "pipIsDismissed", "pipIsRunning", "pipIsInteractionReady", "pipStackCount", "pipGetLeadTarget",
];
const T_OVERRIDE = { getPeerCredentials: T_NOFD };

export function genericForms(method, maxArity = 7) {
  const pool = T_OVERRIDE[method] ?? T;
  const seen = new Set();
  const out = [];
  const push = (f) => {
    const k = JSON.stringify(f.map((x) => ser(x)));
    if (seen.has(k)) return;
    seen.add(k);
    out.push(f);
  };
  for (let n = 0; n <= maxArity; n++) {
    const base = Array(n).fill("x");
    push(base);
    for (let i = 0; i < n; i++) for (const v of pool) {
      const f = base.slice();
      f[i] = v;
      push(f);
    }
  }
  return out;
}

// ---------- curated 值池（按位置种类） ----------
const G = {
  u: undefined, n: null, es: "", xs: "x", t: true, f: false, o: {}, a: [], b0: Buffer.alloc(0),
  nan: NaN, inf: Infinity, ninf: -Infinity, fn: namedFn,
};
const base = () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, G.ninf, G.t, G.f, G.o, G.a, G.b0];
const POOL = {
  pid: () => [...base(), 0, -1, 999999999, 1.5],
  // terminate 家族不给 0/-1（kill(0,…) 语义是进程组）与 1（launchd）
  pidTerm: () => [...base(), 999999999],
  wid: () => [...base(), 0, -1, 999999999],
  // 坐标：只有非有限/非数值 + 窗口内合法点；不给窗口外的有限数
  x: (valid) => [...base(), valid, +(valid + 0.5).toFixed(2), +(valid - 0.25).toFixed(2)],
  num: () => [...base(), 0, -1, 1, 2, 3, 1e6],
  dur: () => [...base(), 0, -1, 1, 50, 1.5, 1500],
  str: (extra = []) => [...base(), 0, 1, -1, G.nan, G.b0, ...extra],
  text: (extra = []) => [...base(), 0, 1, true, G.b0, "a", "hello", "你好", "line1\nline2", "tab\there", "emoji 😀", "  ", "x".repeat(300), ...extra],
  mods: () => [G.u, G.n, G.es, G.xs, 0, 1, true, false, G.o, G.b0, [], ["cmd"], ["shift"], ["ctrl"], ["alt"], ["cmd", "shift"], ["x"], "cmd", [1], [null], ["Control", "Option"]],
  button: () => [...base(), 0, 1, "left", "right", "middle", "LEFT", "Left", "secondary", "primary", "l", "r", "m", "other"],
  bool: () => [...base(), 0, 1, -1, 1.5, true, false],
  // 开启类布尔：A 层只给假值
  boolOff: () => [G.u, G.n, G.es, G.xs, 0, -1, G.nan, false, G.o, G.a, G.b0],
  array: () => [G.u, G.n, G.es, G.xs, 0, 1, true, false, G.o, G.b0, [], [1, 2], ["a"], [[1, 2], [3, 4]], [{}], [{ x: 1, y: 2 }]],
  obj: () => [G.u, G.n, G.es, G.xs, 0, 1, -1, G.nan, G.inf, true, false, G.a, G.b0, {}, { x: 1 }, { unknownKey: "v" }],
  ref: () => [...base(), 0, 1, "axh-999999", "axh-0", "axh-", "e2e-text"],
  buf: () => [G.u, G.n, G.es, G.xs, 0, 1, true, false, G.o, G.a, G.b0, Buffer.from("abc"), Buffer.from([0x89, 0x50, 0x4e, 0x47])],
  fd: () => [G.u, G.n, G.es, G.xs, -1, 40, 1.5, G.nan, G.inf, true, false, G.o, G.a, G.b0],
  token: () => [...base(), 0, 1, -1, "tok", "axh-1"],
  path: () => PATH_POOL(),
  any: () => [...T],
  unknown: () => [...T],
};
const CHORDS = ["a", "A", "shift+a", "cmd+a", "ctrl+a", "alt+a", "cmd+shift+a", "cmd+ctrl+alt+shift+a", "return",
  "tab", "escape", "esc", "delete", "backspace", "forwarddelete", "home", "end", "pageup", "pagedown", "left",
  "right", "up", "down", "space", "f1", "f5", "f12", "fn", "capslock", "CMD+A", "Command+a", "super+a", "win+a",
  "opt+a", "control+a", "ctrl", "cmd", "shift", "+a", "a+", "cmd++a", "cmd+"];

// 解析占位样本
// 标记形态：base 实参里的 $ 占位不在此处解析，发送前经 materialize 按侧物化
export function resolveSample(sample, ctx, side) {
  if (typeof sample === "string" && sample.startsWith("$")) {
    const [name, arg] = sample.slice(1).split(":");
    switch (name) {
      case "PID": return ctx.pid;
      case "WID": return ctx.wid;
      case "DECOY_PID": return ctx.decoyPid;
      case "DECOY_WID": return ctx.decoyWid;
      case "BUNDLE": return ctx.bundle;
      case "SELF_PID": return side.host?.hostPid;
      case "X": return ctx.pt("content", 0.45, 0.45).x;
      case "Y": return ctx.pt("content", 0.45, 0.45).y;
      case "PNG": return ctx.png;
      case "REF": return ctx.refSync(side.tag, arg); // 同步读预取缓存（宿主重启后由 afterRestart 重新预取）
      default: throw new Error("unknown placeholder " + sample);
    }
  }
  if (Array.isArray(sample)) return sample.map((x) => resolveSample(x, ctx, side));
  if (sample && typeof sample === "object" && !Buffer.isBuffer(sample)) {
    const o = {};
    for (const [k, v] of Object.entries(sample)) o[k] = resolveSample(v, ctx, side);
    return o;
  }
  return sample;
}
function poolOf(kind, valid) {
  switch (kind) {
    case "pid": return POOL.pid();
    case "pidTerm": return POOL.pidTerm();
    case "wid": return POOL.wid();
    case "x": case "y": return POOL.x(valid);
    case "num": return POOL.num();
    case "dur": return POOL.dur();
    case "str": return POOL.str();
    case "text": return POOL.text();
    case "chord": return POOL.str(CHORDS);
    case "mods": return POOL.mods();
    case "button": return POOL.button();
    case "bool": return POOL.bool();
    case "bool-enable": return POOL.boolOff();
    case "boolOff": return POOL.boolOff();
    case "array": case "points": return POOL.array();
    case "obj": case "opts": return POOL.obj();
    case "ref": return POOL.ref();
    case "buf": return POOL.buf();
    case "fd": return POOL.fd();
    case "token": return POOL.token();
    default: return POOL.unknown();
  }
}
function poolValid(kind, p, i, ctx) {
  try {
    const v = resolveSample(p.sample, ctx, (tag) => ctx.refSync(tag, "e2e-text"));
    if (typeof v === "number" && Number.isFinite(v)) return v;
  } catch {}
  return i === 0 ? ctx.pt("content", 0.45, 0.45).x : ctx.pt("content", 0.45, 0.45).y;
}

// hostileOnly：全局注入类（GLOBAL_METHODS）专用——这些导出的合法形态会向「前台应用」
// 发 HID 事件，电池不保证测试靶在前台（没有 ctxEnsure），所以坐标/文本/和弦位置的值池
// 一律不给能通过校验的值；参数校验面（抛错文案/哨兵）仍全覆盖。合法注入路径由 B 层
// 用例（有前台即时门 + 事件日志级观测）覆盖。
const HOSTILE = {
  x: () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, G.ninf, true, false, G.o, G.a, G.b0],
  y: () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, G.ninf, true, false, G.o, G.a, G.b0],
  text: () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, true, false, G.o, G.a, G.b0],
  chord: () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, true, false, G.o, G.a, G.b0],
  // 不给数字：若官方把数字当单键名宽容处理会注入
  mods: () => [G.u, G.n, G.es, G.xs, G.nan, true, false, G.o, G.a, G.b0],
  button: () => [G.u, G.n, G.es, G.xs, G.nan, true, false, G.o, G.a, G.b0, 0, 1],
  dur: () => [G.u, G.n, G.es, G.xs, G.nan, G.inf, true, false, G.o, G.a, G.b0],
};

// curated 电池：合法基线 + 缺参前缀 + 每位置单点突变 + 多传一位
// 样本里的 $ 占位（含嵌套在对象/数组里的）一律变成标记，发送前按侧物化
const marker = (sample) => {
  if (typeof sample === "string" && sample.startsWith("$")) return { __ph: sample };
  if (Array.isArray(sample)) return sample.map(marker);
  if (sample && typeof sample === "object" && !Buffer.isBuffer(sample)) {
    const o = {};
    for (const [k, v] of Object.entries(sample)) o[k] = marker(v);
    return o;
  }
  return sample;
};
// 收集契约样本里全部 $REF:<label> 占位（电池开跑前要预取这些 ref）
export function refLabelsOf(sig) {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === "string" && v.startsWith("$REF:")) out.add(v.slice(5));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const p of sig.params ?? []) walk(p.sample);
  return [...out];
}
export function materializeSide(ctx, side) {
  // side(tag) 给出该侧宿主（用于 $SELF_PID）；refSync 按 tag 取该侧预取缓存
  return (tag, forms) => forms.map((f) => f.map((arg) => deepResolve(arg, ctx, tag, side(tag))));
}
function deepResolve(v, ctx, tag, host) {
  if (v && typeof v === "object" && !Buffer.isBuffer(v) && typeof v.__ph === "string") return resolveSample(v.__ph, ctx, { tag, host });
  if (Array.isArray(v)) return v.map((x) => deepResolve(x, ctx, tag, host));
  if (v && typeof v === "object" && !Buffer.isBuffer(v)) {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = deepResolve(x, ctx, tag, host);
    return o;
  }
  return v;
}
export function curatedForms(sig, ctx, opts = {}) {
  const hostileOnly = !!opts.hostileOnly;
  const params = sig.params ?? [];
  const baseArgs = params.map((p) => marker(p.sample));
  // hostileOnly 时把注入语义位置的基线值也换成 NaN——否则「缺参前缀」的最后一个
  // （= 完整合法实参）仍会通过校验并向前台注入
  if (hostileOnly) {
    for (let i = 0; i < params.length; i++) {
      if (HOSTILE[params[i].kind ?? ""]) baseArgs[i] = NaN;
    }
  }
  const forms = [];
  const push = (f) => forms.push(f);
  for (let n = 0; n <= baseArgs.length; n++) push(baseArgs.slice(0, n)); // 缺参前缀（含空参）
  for (let i = 0; i < baseArgs.length; i++) {
    const kind = params[i].kind ?? "unknown";
    // hostileOnly：不给能通过校验的坐标/文本/和弦（防注入前台用户应用）
    if ((PATH_POS[sig.__name] ?? []).includes(i)) {
      const seen = new Set();
      for (const v of PATH_POOL()) {
        const k = JSON.stringify(ser(v));
        if (seen.has(k)) continue;
        seen.add(k);
        const f = baseArgs.slice();
        f[i] = v;
        push(f);
      }
      continue;
    }
    if (hostileOnly && HOSTILE[kind]) {
      const seen = new Set();
      for (const v of HOSTILE[kind]()) {
        const k = JSON.stringify(ser(v));
        if (seen.has(k)) continue;
        seen.add(k);
        const f = baseArgs.slice();
        f[i] = v;
        push(f);
      }
      continue;
    }
    // 坐标值池需要「窗口内合法点」做基准：优先用样本解析值，解析不出用 content 区中心
    const pool = poolOf(kind, poolValid(kind, params[i], i, ctx));
    const seen = new Set([JSON.stringify(ser(baseArgs[i]))]);
    for (const v of pool) {
      const k = JSON.stringify(ser(v));
      if (seen.has(k)) continue;
      seen.add(k);
      const f = baseArgs.slice();
      f[i] = v;
      push(f);
    }
  }
  if (!hostileOnly) { push([...baseArgs, "x"]); push([...baseArgs, undefined]); }
  else push([...baseArgs, "x"]); // hostileOnly 保留多传一位（多余实参不会触发注入）
  return forms;
}

// ---------- 后备契约表 ----------
// 契约抄录（/tmp/cua-parity/sig-*.json）缺项时用：只凭接口声明与历批证据给出位置种类与合法样本。
// 低置信度（sigSource="fallback" 在报告里标出），但安全约束与正式表一致：坐标只给窗口内点、
// 开启类布尔只给假值、剪贴板写路径（pasteboardBeginProvidedPaste）一律不进矩阵。
const K = (kind, sample, name) => ({ kind, sample, name: name ?? kind, optional: false, accepts: [], note: "后备表" });
const FALLBACK_TABLE = {
  activateApplication: [K("pid", "$PID")], activateWindow: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID")],
  openApplicationInBackground: [K("str", "$BUNDLE"), K("str", null)], openApplicationInBackgroundAsync: [K("str", "$BUNDLE"), K("str", null)],
  terminateApplicationVerified: [K("pidTerm", "$DECOY_PID"), K("str", "com.other.bundle")],
  promptTrust: [K("str", "x")], requestScreenCaptureAccess: [K("str", "x")],
  // —— 全局注入（真实签名；A 层走 hostileOnly，只测校验面）——
  clickAtPoint: [K("x", "$X"), K("y", "$Y"), K("button", "left"), K("num", 1), K("mods", "shift")],
  clickElementAtPoint: [K("x", "$X"), K("y", "$Y"), K("num", 1), K("bool", false), K("str", "png"), K("pid", "$PID")],
  scrollAt: [K("x", "$X"), K("y", "$Y"), K("num", 3), K("str", "down")],
  drag: [K("x", "$X"), K("y", "$Y"), K("x", "$X"), K("y", "$Y"), K("button", "left"), K("mods", "shift")],
  dragAsync: [K("x", "$X"), K("y", "$Y"), K("x", "$X"), K("y", "$Y"), K("button", "left"), K("mods", "shift")],
  moveTo: [K("x", "$X"), K("y", "$Y")], mouseDown: [K("button", "left")], mouseUp: [K("button", "left")],
  keyDownGlobal: [K("str", "shift")], keyUpGlobal: [K("str", "shift")], pressKeyGlobal: [K("chord", "a")],
  typeTextGlobal: [K("text", "hello")], holdKeyGlobal: [K("chord", "a"), K("dur", 50), K("str", "parity-s1")], holdKeyGlobalAsync: [K("chord", "a"), K("dur", 50), K("str", "parity-s1")],
  // —— 定向注入 ——
  pressKeyToPid: [K("pid", "$PID"), K("chord", "a")], pressKeyToPidVerified: [K("pid", "$PID"), K("str", "$BUNDLE"), K("chord", "a")],
  typeTextToPid: [K("pid", "$PID"), K("text", "hello")], typeTextToPidVerified: [K("pid", "$PID"), K("str", "$BUNDLE"), K("text", "hello")],
  holdKeyToPid: [K("pid", "$PID"), K("chord", "a"), K("dur", 50)], holdKeyToPidVerified: [K("pid", "$PID"), K("str", "$BUNDLE"), K("chord", "a"), K("dur", 50), K("str", "parity-s1")],
  moveToPid: [K("pid", "$PID"), K("x", "$X"), K("y", "$Y")], mouseDownToPid: [K("pid", "$PID"), K("button", "left")], mouseUpToPid: [K("pid", "$PID"), K("button", "left")],
  scrollToPid: [K("pid", "$PID"), K("x", "$X"), K("y", "$Y"), K("num", 3), K("str", "down")],
  dragToPid: [K("pid", "$PID"), K("x", "$X"), K("y", "$Y"), K("x", "$X"), K("y", "$Y"), K("button", "left"), K("mods", "shift")],
  // —— 后台窗口输入（真实契约：ParseWindowTarget(pid,bundle,wid,[x,y,w,h]) + op 实参；同步族是 legacy 恒 false 拒绝）——
  clickToWindow: [K("wid", "$WID"), K("x", "$X"), K("y", "$Y")], dragToWindow: [K("wid", "$WID"), K("array", [[0, 0]])],
  mouseDownToWindow: [K("wid", "$WID"), K("x", "$X"), K("y", "$Y")], mouseUpToWindow: [K("wid", "$WID"), K("x", "$X"), K("y", "$Y")],
  moveToWindow: [K("wid", "$WID"), K("x", "$X"), K("y", "$Y")], scrollToWindow: [K("wid", "$WID"), K("num", 3), K("str", "down")],
  beginBackgroundWindowInput: [K("wid", "$WID")], endBackgroundWindowInput: [K("wid", "$WID")],
  clickToWindowAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("button", "left"), K("num", 1), K("mods", "shift")],
  moveToWindowAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("bool", false)],
  scrollToWindowAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("num", 3), K("str", "down")],
  dragToWindowAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("x", "$X"), K("y", "$Y"), K("button", "left"), K("mods", "shift")],
  mouseDownToWindowDetailedAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("button", "left")],
  mouseUpToWindowAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("x", "$X"), K("y", "$Y"), K("button", "left")],
  beginBackgroundWindowInputDetailed: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("bool", false)],
  beginBackgroundWindowInputDetailedAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("bool", false)],
  endBackgroundWindowInputAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("bool", false)],
  endBackgroundWindowInputDetailedAsync: [K("pid", "$PID"), K("str", "$BUNDLE"), K("wid", "$WID"), K("array", [120, 40, 600, 432]), K("bool", false)],
  pasteboardAwaitProvidedRead: [K("token", "tok"), K("dur", 50), K("dur", 50), K("dur", 50)],
  pasteboardFinishProvidedPaste: [K("token", "tok")], pasteboardMarkProvidedPasteDispatched: [K("token", "tok")],
  ghostRenderPng: [K("path", "/tmp/cua-parity/parity-render.png"), K("num", 64), K("num", 64), K("str", "default")],
  ghostMoveTarget: [K("x", "$X"), K("y", "$Y"), K("num", 1), K("num", 0)],
  ghostShowFocusRect: [K("x", "$X"), K("y", "$Y"), K("num", 40), K("num", 24)],
  // —— PiP（真实签名：pipStart(wid,w,h,group?) / pipStartVerified(wid,pid,bundle,w,h) / Composite(pwid,wid,pid,bundle,w,h,group?)）——
  // PiP：窗口号用已死窗口（A 层只测校验面；真实启动/面板显示归 C 层）
  pipStart: [K("wid", 999999999), K("num", 320), K("num", 230), K("str", "parity-g1")],
  pipStartVerified: [K("wid", 999999999), K("pid", "$PID"), K("str", "$BUNDLE"), K("num", 320), K("num", 230)],
  pipStartVerifiedAsync: [K("wid", 999999999), K("pid", "$PID"), K("str", "$BUNDLE"), K("num", 320), K("num", 230)],
  pipStartVerifiedCompositeAsync: [K("wid", 999999999), K("wid", 999999999), K("pid", "$PID"), K("str", "$BUNDLE"), K("num", 320), K("num", 230), K("str", "parity-g1")],
  pipStopTarget: [K("wid", "$WID"), K("pid", "$PID"), K("str", "$BUNDLE")],
  pipSetActiveGroup: [K("str", "parity-g1")], pipFreezeGroup: [K("str", "parity-g1")], pipBeginTurn: [K("str", "parity-g1")],
  pipTaskCompleted: [K("str", "parity-g1"), K("bool", true)], pipStop: [], pipDismiss: [], pipClearDismissed: [], pipSetEnabled: [K("bool-enable", false)],
};
// 写文件类导出的路径位：值池里的字符串一律换成 /tmp 绝对路径（防电池往仓库 cwd 写垃圾文件）
const PATH_POS = { ghostRenderPng: [0] };
const PATH_POOL = () => [G.u, G.n, G.es, "/tmp/cua-parity/parity-x", "/tmp/cua-parity/", "/tmp/cua-parity/no-such-dir/x.png", 0, 1, true, false, G.o, G.a, G.b0];
// 不进矩阵的导出（剪贴板写路径）：理由逐条登记
export const EXCLUDED = {
  pasteboardBeginProvidedPaste: "会写系统剪贴板（provided-paste 协议 begin）；不碰用户剪贴板，归 Tier D（需用户在场授权）",
};
export function fallbackSig(name) {
  const ps = FALLBACK_TABLE[name];
  if (!ps) return null;
  return { params: ps.map((p) => ({ kind: p.kind, name: p.name, optional: false, accepts: p.accepts, sample: p.sample, note: "后备表" })), optsKeys: {}, sideEffect: [], returns: "sync", evidence: [], _fallback: true };
}

// ---------- 电池执行 ----------
// 流式电池 + 卡死/崩溃定位：两侧并发跑同一 form 列表；任一侧卡死/崩溃 → 该 form 记
// special、两侧宿主全部重启、整段电池从头重放（跳过已知坏 form）。最后对坏 form 做
// 单 form 隔离复跑，得到「隔离态」结果。
export async function runBatteryPair(sides, method, forms, { asyncCapMs = 800, stallMs = 3500, maxPasses = 10, restartAll, afterRestart, materialize } = {}) {
  const n = forms.length;
  const res = { off: Array(n).fill(null), our: Array(n).fill(null) };
  const special = { off: {}, our: {} }; // idx -> "hang" | "crash:<signal|code>"
  const bad = new Set();
  const sideForms = (tag) => (materialize ? materialize(tag, forms) : forms);
  let passes = 0;
  for (; passes < maxPasses; passes++) {
    await restartAll();
    if (afterRestart) await afterRestart();
    const todo = [];
    for (let i = 0; i < n; i++) if (!bad.has(i)) todo.push(i);
    if (!todo.length) break;
    const fo = sideForms("off"), fu = sideForms("our");
    const [a, b] = await Promise.all([
      sides.off.stream(method, fo.filter((_, i) => !bad.has(i)), { asyncCapMs, stallMs }),
      sides.our.stream(method, fu.filter((_, i) => !bad.has(i)), { asyncCapMs, stallMs }),
    ]);
    const newly = new Set();
    for (const [tag, r] of [["off", a], ["our", b]]) {
      todo.forEach((idx, k) => { if (r.results[k] !== null) res[tag][idx] = r.results[k]; });
      if (r.stuck >= 0) {
        const idx = todo[r.stuck];
        special[tag][idx] = r.stall ? "hang" : crashEvidence(r.exit);
        newly.add(idx);
      }
    }
    if (!newly.size) break;
    for (const i of newly) bad.add(i);
  }
  const streamSpecial = { off: { ...special.off }, our: { ...special.our } };
  const streamResults = { off: res.off.slice(), our: res.our.slice() };
  // 坏 form 隔离复跑：每 form 一对全新宿主
  for (const idx of [...bad].sort((x, y) => x - y)) {
    await restartAll();
    if (afterRestart) await afterRestart();
    const [a, b] = await Promise.all([
      sides.off.call(method, sideForms("off")[idx], { asyncCapMs, stallMs }),
      sides.our.call(method, sideForms("our")[idx], { asyncCapMs, stallMs }),
    ]);
    for (const [tag, r] of [["off", a], ["our", b]]) {
      if (r.hang) special[tag][idx] = "hang(isolated)";
      else if (r.crash) special[tag][idx] = crashEvidence(r.crash);
      else {
        // 隔离成功后，流式失败仅作为首轮证据，不能遮蔽隔离结果。
        delete special[tag][idx];
        res[tag][idx] = { ...r, isolated: true };
      }
    }
  }
  const timedOut = passes >= maxPasses && Object.values(res).some((side) => side.includes(null));
  return { res, special, streamSpecial, streamResults, bad: [...bad], passes, timedOut };
}
function crashEvidence(crash) {
  return `crash:${crash?.error ?? crash?.signal ?? crash?.code ?? "?"}`;
}

// 单 form 隔离复跑（差异复核用）：一对全新宿主、两侧各调一次
export async function isolateForm(sides, method, form, { asyncCapMs = 800, stallMs = 3500, restartAll, afterRestart, materialize } = {}) {
  await restartAll();
  if (afterRestart) await afterRestart();
  const [a, b] = await Promise.all([
    sides.off.call(method, materialize ? materialize("off", [form])[0] : form, { asyncCapMs, stallMs }),
    sides.our.call(method, materialize ? materialize("our", [form])[0] : form, { asyncCapMs, stallMs }),
  ]);
  const sp = {};
  for (const [tag, r] of [["off", a], ["our", b]]) {
    if (r.hang) sp[tag] = "hang(isolated)";
    else if (r.crash) sp[tag] = crashEvidence(r.crash);
  }
  return { a, b, sp };
}

// form 级比较：same / diff / special-asym / timing
export function compareForm(off, our, offSpecial, ourSpecial, varsOff, varsOur) {
  if (offSpecial || ourSpecial) {
    return {
      cls: offSpecial === ourSpecial ? "same-special" : "special-asym",
      off: offSpecial ?? (off ? brief(pick(off), 120) : "unexecuted"),
      our: ourSpecial ?? (our ? brief(pick(our), 120) : "unexecuted"),
      error: [offSpecial, ourSpecial].some((value) => value?.startsWith("crash:")),
    };
  }
  if (!off || !our) return { cls: "unknown" };
  if ([off, our].every((r) => r.missing || r.settled === "pending")) return { cls: "unexecuted" };
  const shapeA = [off.thrown ? "thrown" : "v", off.settled ?? "sync", off.missing ? "missing" : ""];
  const shapeB = [our.thrown ? "thrown" : "v", our.settled ?? "sync", our.missing ? "missing" : ""];
  if (JSON.stringify(shapeA) !== JSON.stringify(shapeB)) {
    return { cls: "diff", kind: "shape", off: brief(pick(off), 200), our: brief(pick(our), 200) };
  }
  if (!sameNorm(pick(off), pick(our), varsOff, varsOur)) {
    return { cls: "diff", kind: "value", off: brief(pick(off), 200), our: brief(pick(our), 200) };
  }
  const a = off.ms ?? 0, b = our.ms ?? 0;
  if (Math.abs(a - b) > 150 && Math.max(a, b) > 3 * Math.min(a, b) + 50) {
    return { cls: "timing", offMs: a, ourMs: b, off: brief(pick(off), 120), our: brief(pick(our), 120) };
  }
  return { cls: "same" };
}
function pick(r) {
  return r.thrown !== undefined ? ["thrown", r.thrown] : ["v", r.v];
}
