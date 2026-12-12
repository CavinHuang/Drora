// 第 18 步逐格期望表的对照夹具，供同目录 s1-parity-native-matrix-expectations.node-test.mjs 与
// s1-win97-verifier.node-test.mjs 共用。这里只有夹具，没有用例；两个测试文件各自断言。
// 对照表 R118 取自 r118 留档的官方侧原始报告（out/cua-native-alignment/e2e-evidence/cua-repin-420/win11-r118/logs/，
// 官方 4.2.0 在虚拟机上的 123 格，x64 与 arm64 一致），与源码的「门禁 → 实参校验」顺序逐格对得上；它是用例一侧的
// 一份，不从工具的期望表（parity-native-matrix.mjs 的 cellExpectations）推导。
import { readFile } from "node:fs/promises";

const reverse = "../native/reverse/";
const { readMatrixCatalog } = await import(reverse + "parity-native-matrix.mjs");
const { encodeValue, ENCODING_KEY, REPORT_ENCODING } = await import(
  reverse + "parity/win-parity-value-codec.mjs"
);
// 真目录（探针源码里的调用形态）。
export const CATALOG = readMatrixCatalog(
  await readFile(new URL(reverse + "probe-matrix.mjs", import.meta.url), "utf8"),
);
export { ENCODING_KEY, REPORT_ENCODING };

// 报告里的格：探针写出的编码经 JSON 文本往返（与真实报告文件同一条路）。
export const cell = async (thrown, value) => {
  const encoded = JSON.parse(JSON.stringify(encodeValue(value)));
  return thrown ? { thrown: true, value: encoded } : { thrown: false, value: encoded };
};
export const ret = (value) => cell(false, value);
export const threw = (error) => cell(true, error);

const win = (windowId) => ({
  windowId,
  ownerPid: 8,
  layer: 0,
  ownerBundleId: "synthetic.bundle",
  ownerName: null,
  ownerActive: false,
  acceptsLeftMouseDown: true,
  title: null,
  bounds: { x: 0, y: 0, width: 10, height: 10 },
  onScreen: true,
});
const el = () => ({
  ref: "rt:3:1-2:generation:7",
  role: "List",
  title: null,
  value: null,
  bounds: [0, 0, 10, 10],
  enabled: true,
  focused: false,
  editable: false,
  actions: [],
  has_menu: false,
  ownerPid: 3,
});
export const windowEntry = (window_id) => ({
  index: 0,
  title: null,
  bounds: [0, 0, 10, 10],
  window_id,
  main: true,
  focused: false,
  cloaked: false,
  minimized: false,
});
export const display = () => ({ id: 1, bounds: [0, 0, 10, 10], main: true, scale_factor: 1.5 });
export const probeWindow = win;
export const explorer = {
  pid: 101,
  bundle_id: "C:\\Windows\\explorer.exe",
  name: null,
  aumid: null,
  window_id: 1101,
  active: false,
};

// r118 官方侧原始报告逐格结果，字母与目录里的调用形态顺序一一对应：
//   !  抛 TypeError      F  false     R  true      N  null       0  空数组
//   X  截屏失败封套 {ok:false, error:"invalid_target"}
//   A  AX 失败封套 illegal_argument     V  AX 失败封套 invalid_element
//   带数据的样本：P 光标、D 显示器列表、I DPI 信息、E 元素、L 应用列表、W 抓窗列表、C 读剪贴板、G 就绪状态、S "unknown"
export const R118 = Object.freeze({
  activateApplication: "FFFFF",
  activateApplicationByAumid: "NNNN",
  applicationIconPngAsync: "NNNN",
  applicationInfo: "!!N",
  applicationInfoByAumid: "!!N",
  cancelInputHoldsForSession: "FR",
  cancelPendingInputHolds: "RR",
  captureApp: "!!NN",
  captureMonitorPngAsync: "XXXX",
  captureWindowImage: "NNNN",
  captureWindowPngVerifiedAsync: "XXX",
  clickAtPoint: "!!!!FF",
  cursorPoint: "P",
  displays: "D",
  dpiAwarenessInfo: "I",
  drag: "!!!!",
  elementAtPoint: "!!!E",
  holdKeyGlobal: "!!!F",
  holdKeyGlobalAsync: "!!!",
  isFocusStealPrevented: "F",
  isInteractiveSession: "R",
  isScreenCaptureSupported: "F",
  isTargetElevated: "FFFFF",
  isTrusted: "R",
  keyDownGlobal: "!!",
  keyUpGlobal: "!!",
  listApplications: "L",
  listWindows: "0",
  mouseDown: "!!",
  mouseUp: "!!",
  moveTo: "!!!!",
  performAction: "AAAV",
  pressKeyGlobal: "!!F",
  preventActivation: "F",
  probeAccessibility: "R",
  probeAccessibilityStatus: "G",
  processExecutablePath: "NN",
  readClipboardTextAsync: "C",
  readElement: "!!",
  reenableActivation: "R",
  screenCaptureProbeWindows: "W",
  screenCaptureStatus: "S",
  scrollAt: "!!!!",
  selectText: "AAAAA",
  setFocused: "AA",
  setValue: "AAA",
  startupError: "N",
  typeTextGlobal: "!!F",
  writeClipboardTextAsync: "!!",
});
const SAMPLES = {
  P: () => ({ x: 1512, y: 949 }),
  D: () => [display()],
  I: () => ({ awareness: 2, per_monitor_v2: true, scope: "thread" }),
  E: () => el(),
  L: () => [explorer],
  W: () => [win(7)],
  C: () => ({ ok: true, text: "synthetic" }),
};
// UIA 门禁在前、未就绪时不做实参校验就返回 null 的 AX 类导出；输入类导出未就绪时同步返回 false。
const AX_GATED = new Set([
  "applicationInfo",
  "applicationInfoByAumid",
  "captureApp",
  "readElement",
  "elementAtPoint",
]);
const envelope = (axError) => ({ ok: false, axError });
// 一个字母在一个导出下的一格。state：ready（r118 的环境）；notReady（UIA 未就绪、启动成功）；
// startupFailed（启动失败，UIA 自然未就绪）——后两种按源码给未就绪时的返回值。
const outcomeOf = async (letter, fn, state) => {
  const notReady = state !== "ready";
  const startupOk = state !== "startupFailed";
  switch (letter) {
    case "!":
      // writeClipboardTextAsync 没有门禁：未就绪时照样抛 TypeError。
      if (!notReady || fn === "writeClipboardTextAsync") return threw(new TypeError("synthetic"));
      return AX_GATED.has(fn) ? ret(null) : ret(false);
    case "F":
      return ret(false);
    case "R":
      // isTrusted／probeAccessibility 直返 IsUiaReady()；isInteractiveSession 直返启动态；
      // 其余 true 与就绪状态无关（无门禁）。
      if (fn === "isInteractiveSession") return ret(startupOk);
      return ret(notReady && ["isTrusted", "probeAccessibility"].includes(fn) ? false : true);
    case "N":
      return ret(fn === "startupError" && !startupOk ? "synthetic startup failure" : null);
    case "0":
      return ret(notReady ? null : []);
    case "X":
      return ret({ ok: false, error: "invalid_target" });
    case "A":
    case "V":
      return ret(
        notReady
          ? envelope("api_disabled")
          : envelope(letter === "A" ? "illegal_argument" : "invalid_element"),
      );
    case "G":
      return ret(notReady ? envelope("api_disabled") : { ok: true, axError: null });
    case "S":
      return ret(startupOk ? "unknown" : "denied");
    // 可观测对象在未就绪时取不到：光标与应用列表、元素返回 null；显示器与抓窗列表没有门禁，照常有内容。
    case "P":
    case "E":
    case "L":
      return ret(notReady ? null : SAMPLES[letter]());
    default:
      return ret(SAMPLES[letter]());
  }
};
// 造一份带编码标记的整份报告（探针落盘的原样对象）。replace 给出要替换的格（已经是 {thrown, value}）。
export const buildMatrixReport = async (state, replace = {}) => {
  const report = { [ENCODING_KEY]: REPORT_ENCODING };
  for (const [fn, letters] of Object.entries(R118)) {
    report[fn] = {};
    for (const [index, args] of CATALOG[fn].entries()) {
      report[fn][args] = replace[fn]?.[args] ?? (await outcomeOf(letters[index], fn, state));
    }
  }
  return report;
};
