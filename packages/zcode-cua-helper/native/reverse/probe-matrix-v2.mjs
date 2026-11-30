// 全量行为对照探针 v2（2026-11-20，epoch 桩矛盾教训后的 parity 升级）。
// 单位=行为级（带真实 pid/坐标/句柄链的形态），不是导出面。
// 用法：node probe-matrix-v2.mjs <addon-path> [out.json] [targetPid]
// 形态安全分类：
//   组1 状态/查询：无副作用直跑（含垃圾参）
//   组2 真实读链：target pid 真实 capture/read/point 探测（读无副作用）
//   组3 状态机只读：ghost/pip 只读状态 + 禁用态转换（不画 UI）
//   组4 写域参数校验：非法参数 thrown 形态（真实注入归 parity-native-full 受控批次）
// 归一化：仅抹时间戳/自增句柄序号；布尔/结构/元素计数/抛错形态逐字保留。
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import process from "node:process";

const [addonPath, outPath, pidArg] = process.argv.slice(2);
const TARGET_PID = Number(pidArg || 721);
const base = pathToFileURL(import.meta.dirname + "/").href;
const req = createRequire(base);
const n = req(addonPath);

const out = {};
const norm = (v) => {
  if (typeof v === "string" && /^axh-\d+$/.test(v)) return "axh-N";
  return v;
};
const normObj = (v, depth = 0) => {
  if (depth > 6 || v === null || typeof v !== "object") return norm(v);
  if (Array.isArray(v)) return { __arr: v.length, sample: v.slice(0, 3).map((x) => normObj(x, depth + 1)) };
  const r = {};
  for (const k of Object.keys(v).sort()) r[k] = normObj(v[k], depth + 1);
  return r;
};
const record = (group, name, form, fn) => {
  console.error(group + "/" + name + " " + form);
  try {
    const v = fn();
    out[`${group}/${name}`] ??= {};
    out[`${group}/${name}`][form] =
      v && typeof v.then === "function" ? { __promise: true } : { value: normObj(v) };
  } catch (e) {
    out[`${group}/${name}`] ??= {};
    out[`${group}/${name}`][form] = { thrown: true, name: e?.name, message: String(e?.message).slice(0, 120) };
  }
};
const form = (group, name, sig, args) => record(group, name, JSON.stringify(args), () => n[name](...args));

// —— 组1：状态/查询（垃圾参+无参）——
const G1 = {
  readTccDbGranted: [[]], screenCaptureStatus: [["x"]], probeAccessibility: [["x"]],
  probeAccessibilityStatus: [["x"]], isTrusted: [["x"]], isInteractiveSession: [["x"]],
  isScreenCaptureSupported: [["x"]], isFocusStealPrevented: [["x"]], dpiAwarenessInfo: [["x"]],
  parentProcessPid: [[]], responsibleProcessPid: [["x"], [], [0], [999999999]],
  startupError: [[]], ghostState: [[]], ghostGeometrySelftest: [[]], ghostMotionSelftest: [[]],
  ghostPaletteSelftest: [[]], pipIsRunning: [[]], pipStackCount: [[]], pipIsDismissed: [["x"], []],
  pipIsInteractionReady: [[]], pipGetLeadTarget: [[]], getWindowId: [["x"], [], [0], [-1]],
  inspectPngContent: [["x"], [], [null], [Buffer.from([1, 2, 3])]],
  getPeerCredentials: [["x"], [], [-1], [999999]],
  peerCodeSigningSummary: [["x"], [], [-1]],
  verifyProcessCodeSignature: [["x"], [], [0], [999999999], [1]],
  verifyProcessCodeSignatureWithAuditToken: [["x"], [], [-1]],
  policyIdentityAtPoint: [["x"], [], [1], ["x", "y"]],
  processExecutablePath: [["x"], [42], [1]],
  captureAppDiagnostic: [["x"], [], [0], [999999999]],
  cancelPendingInputHolds: [[], ["x"]],
  cancelInputHoldsForSession: [[], ["x"]],
  setCpsActivationDisabled: [["x"], [], [1]],
  ackCaptureEpoch: [["x"], [], [0, 1], [999999999, 1], ["a", "b"]],
  releaseCaptureEpoch: [["x"], [], [0, 1]],
  pasteboardAwaitProvidedRead: [["x"], []],
  promptTrust: [["x"]],
  requestScreenCaptureAccess: [[]],
};
console.error('G1 start');
for (const [name, forms] of Object.entries(G1)) {
  for (const f of forms) { console.error('G1 ' + name + ' ' + JSON.stringify(f)); form("G1", name, "", f); }
}

// —— 组2：真实读链（target pid）——
console.error("G2 start");
const snap = (() => {
  try { return n.captureApp(TARGET_PID, null, null); } catch { return null; }
})();
if (snap) {
  out.G2 = { capture_meta: { epoch: snap.capture_epoch, elements: snap.elements?.length ?? -1, has_window: !!snap.window, window_keys: Object.keys(snap.window ?? {}).sort(), surfaces: snap.surfaces?.length ?? -1, has_screenshot: snap.screenshot != null, app_name: snap.app?.name, bundle: snap.app?.bundle_id } };
  // 树深度/首层子数（根节点形状对照——AX 质量的核心指标）
  const root = snap.elements?.[0];
  if (root) out.G2.capture_root = { role: root.role, children: root.children?.length ?? -1, keys: Object.keys(root).sort() };
  const axh = root?.ref;
  if (typeof axh === "string") {
    form("G2", "readElement", "", [axh]);
  }
  // 同 pid 连发两次 → 第二次 epoch（世代递增）与 ack 链
  try {
    const s2 = n.captureApp(TARGET_PID, null, null);
    out.G2.capture_epoch_chain = { first: snap.capture_epoch, second: s2.capture_epoch, ack_first_after_second: n.ackCaptureEpoch(TARGET_PID, snap.capture_epoch), ack_second: n.ackCaptureEpoch(TARGET_PID, s2.capture_epoch) };
  } catch (e) { out.G2.capture_epoch_chain = { error: String(e?.message).slice(0, 80) }; }
}
for (const f of [[TARGET_PID, null, null], ["x"], [0], [-5]]) form("G2", "captureApp", "", f);
for (const f of [[TARGET_PID], ["x"], [0]]) form("G2", "captureAppAsync", "", f);
// 窗口列表取真实 windowId 后截图形态
const wins = (() => { try { return n.listWindows("x") ?? []; } catch { return []; } })();
const realWin = wins.find?.((w) => w?.pid === TARGET_PID) ?? wins[0];
out.G2 = out.G2 ?? {};
out.G2.listWindows_meta = { count: wins.length, first: normObj(wins[0]), keys: Object.keys(wins[0] ?? {}).sort() };
// [批次11 B2 补强] listWindows 真实 pid 活读链（批次10 A5 证 "x" 恒 pid0 形态——
// 活链从未对照是 listWindows 模型分叉长期未察的根因）。只读无副作用（AX 读 +
// CGWindowListCopyWindowInfo 读）。动态字段归一化为形态摘要：窗口号→类型
// （number|null——AX 桌面窗 window_id=null 为官方分叉样本）、bounds→四元有限数
// 形态、title/preview 文本→null/absent/truncated(50 码点 "…" 截断标记)/plain
// 形态（内容动态不比）；键序/main/focused/onscreen 布尔保留（官方模型键序+
// CG-only 条目 main/focused=false 形态）。
const liveWins = (() => {
  try { return n.listWindows(TARGET_PID); }
  catch (e) { return { __thrown: e?.name ?? "Error" }; }
})();
out.G2.listWindows_live = (() => {
  if (liveWins && typeof liveWins.then === "function") return { __promise: true };
  if (liveWins === null || liveWins === undefined) return { result: String(liveWins) };
  if (!Array.isArray(liveWins)) return { __shape: typeof liveWins };
  const entry = (w) => ({
    keys: Object.keys(w ?? {}).sort(),
    index: typeof w?.index,
    title: w?.title === null ? "null" : typeof w?.title,
    subrole: w?.subrole === undefined ? "absent" : (w?.subrole === null ? "null" : String(w.subrole)),
    text_preview: w?.text_preview === undefined
      ? "absent"
      : (w?.text_preview === null ? "null"
        : (String(w.text_preview).endsWith("…") ? "truncated" : "plain")),
    window_id: w?.window_id === null ? "null" : typeof w?.window_id,
    bounds: Array.isArray(w?.bounds)
      ? { __arr: w.bounds.length, finite: w.bounds.every((x) => typeof x === "number" && Number.isFinite(x)) }
      : typeof w?.bounds,
    main: typeof w?.main === "boolean" ? w.main : typeof w?.main,
    focused: typeof w?.focused === "boolean" ? w.focused : typeof w?.focused,
    onscreen: typeof w?.onscreen === "boolean" ? w.onscreen : typeof w?.onscreen,
  });
  return { pid: TARGET_PID, count: liveWins.length, entries: liveWins.map(entry) };
})();
if (realWin?.window_id) {
  for (const f of [[realWin.window_id], [0], [999999999], ["x"]]) form("G2", "captureWindowImage", "", f);
  for (const f of [[realWin.window_id], ["x"], [0]]) form("G2", "captureWindowImageVerified", "", f);
}
form("G2", "elementAtPoint", "", [400, 300]);
form("G2", "listApplications", "", ["x"]);
form("G2", "applicationIconPngAsync", "", [TARGET_PID]);
form("G2", "applicationInfo", "", [TARGET_PID]);
form("G2", "screenCaptureProbeWindows", "", ["x"]);

// —— 组3：状态机只读/禁用态——
console.error("G3 start");
form("G3", "ghostSetEnabled", "", [false]);
form("G3", "ghostState", "", []);
form("G3", "ghostSetRequestSession", "", ["x"]);
form("G3", "ghostSessionTurnEnd", "", ["s", "t"]);
form("G3", "ghostRemoveSession", "", ["x"]);
form("G3", "ghostSetControllerStatus", "", ["x"]);
form("G3", "ghostSetMultiCursorEnabled", "", [false]);
form("G3", "ghostClickRipple", "", ["x"]);
form("G3", "ghostMove", "", ["x"]);
form("G3", "ghostMoveTarget", "", ["x"]);
form("G3", "ghostBeginAction", "", ["s"]);
form("G3", "ghostBeginActionWithTitle", "", ["s", "t"]);
form("G3", "ghostEndAction", "", ["s"]);
form("G3", "ghostRenderPng", "", ["x"]);
form("G3", "ghostShowFocusRect", "", ["x"]);
form("G3", "pipSetEnabled", "", [false]);
form("G3", "pipSetActiveGroup", "", ["x"]);
form("G3", "pipFreezeGroup", "", ["x"]);
form("G3", "pipBeginTurn", "", ["s", "t"]);
form("G3", "pipTaskCompleted", "", ["x"]);
form("G3", "pipClearDismissed", "", ["x"]);
form("G3", "pipDismiss", "", ["x"]);

// —— 组4：写域参数校验（非法参 thrown 对比；真实注入归 full 受控批次）——
const G4 = {
  clickToWindow: [[], ["x"], [0], [1, 2, 0]], clickToWindowAsync: [[], ["x"], [0]],
  dragToPid: [[], [1, 2, 3, 4, 5], ["x"]], dragToWindow: [[], [1, 2, 3, 4, 5], ["x"]],
  dragToWindowAsync: [[], ["x"]], dragAsync: [[], ["x"]],
  mouseDownToPid: [[], [42], ["x"]], mouseUpToPid: [[], [42], ["x"]],
  mouseDownToWindow: [[], [42], ["x"]], mouseUpToWindow: [[], [42], ["x"]],
  mouseUpToWindowAsync: [[], ["x"]], mouseDownToWindowDetailedAsync: [[], ["x"]],
  moveToPid: [[], [1, 2], ["x"]], moveToWindow: [[], [1, 2], ["x"]], moveToWindowAsync: [[], ["x"]],
  scrollToPid: [[], [1, 2, 3], ["x"]], scrollToWindow: [[], [1, 2, 3], ["x"]], scrollToWindowAsync: [[], ["x"]],
  holdKeyToPid: [[], ["a"], ["a", 0], ["a", 0, 42]], holdKeyToPidVerified: [[], ["a"]],
  pressKeyToPid: [[], [42], ["a", 0]], pressKeyToPidVerified: [[], ["a"]],
  typeTextToPid: [[], ["hi"], ["hi", 0]], typeTextToPidVerified: [[], ["hi"]],
  beginBackgroundWindowInput: [[], [42], ["x"]], beginBackgroundWindowInputDetailed: [[], ["x"]],
  beginBackgroundWindowInputDetailedAsync: [[], ["x"]],
  endBackgroundWindowInput: [[], [42], ["x"]], endBackgroundWindowInputAsync: [[], ["x"]],
  endBackgroundWindowInputDetailedAsync: [[], ["x"]],
  clickElementAtPoint: [[], [1, 2], ["x", "y"], [1, 2, "left"]],
  activateAppFrameSurface: [["x"], [], [0]],
  activateWindow: [[], [42], ["x"], [0]],
  openApplicationInBackground: [["x"], [], ["no.such!app"]],
  openApplicationInBackgroundAsync: [["x"], [], ["no.such!app"]],
  terminateApplicationVerified: [["x"], [], [0], [999999999]],
  pipStart: [["x"], []], pipStartVerified: [["x"], []], pipStartVerifiedAsync: [["x"], []],
  pipStartVerifiedCompositeAsync: [["x"], []], pipStop: [[]], pipStopTarget: [["x"]],
  pasteboardBeginProvidedPaste: [["x"], []], pasteboardFinishProvidedPaste: [["x"], []],
  pasteboardMarkProvidedPasteDispatched: [["x"], []],
  ghostInit: [["x"], []], ghostShow: [[]], ghostHide: [[]], ghostSetCapture: [["x"]],
  writeClipboardTextAsync: [["x"], []],
};
console.error('G4 start');
for (const [name, forms] of Object.entries(G4)) {
  for (const f of forms) { console.error('G4 ' + name + ' ' + JSON.stringify(f)); form("G4", name, "", f); }
}

if (outPath) {
  writeFileSync(outPath, JSON.stringify(out, null, 1));
  console.log(`written: ${outPath}`);
} else {
  console.log(JSON.stringify(out, null, 1).slice(0, 4000));
}
