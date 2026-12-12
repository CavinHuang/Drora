// 49 个导出的输入×输出全矩阵探测:每个接口多种调用形态,记录原版完整行为。
// 用法:node probe-matrix.mjs <addon-path> [out.json]
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import process from "node:process";
import { ENCODING_KEY, REPORT_ENCODING, encodeValue } from "./parity/win-parity-value-codec.mjs";

const [addonPath, outPath] = process.argv.slice(2);
const base = pathToFileURL(import.meta.dirname + "/").href;
const req = createRequire(base);
const native = req(addonPath);

// 每个接口的调用形态矩阵(null = 不存在的形态)
const matrix = {
  activateApplication: [["x"], [], [0], [-1], [999999999]],
  activateApplicationByAumid: [[42], [], [""], ["no.such!app"]],
  applicationIconPngAsync: [["x"], [], [0], [999999999]],
  applicationInfo: [["x"], [], [0]],
  applicationInfoByAumid: [[42], [], [""]],
  cancelInputHoldsForSession: [[], ["x"]],
  cancelPendingInputHolds: [[], ["x"]],
  captureApp: [["x"], [], [0], [-5]],
  captureMonitorPngAsync: [["x"], [], [0], [999999]],
  captureWindowImage: [["x"], [], [0], [999999999]],
  captureWindowPngVerifiedAsync: [["x"], [], [0]],
  clickAtPoint: [[], [1], [1, 2], [1, 2, 3], [1, 2, "left", 0], [1, 2, "left", 1, 42]],
  cursorPoint: [["x"]],
  displays: [["x"]],
  dpiAwarenessInfo: [["x"]],
  drag: [[], [1, 2, 3], [1, 2, 3, 4], [1, 2, 3, 4, 42]],
  elementAtPoint: [[], [1], ["x", "y"], [1, 2]],
  holdKeyGlobal: [[], ["a"], ["a", "x"], ["a", -1]],
  holdKeyGlobalAsync: [[], ["a"], ["a", "x"]],
  isFocusStealPrevented: [["x"]],
  isInteractiveSession: [["x"]],
  isScreenCaptureSupported: [["x"]],
  isTargetElevated: [["x"], [], [0], [-1], [999999999]],
  isTrusted: [["x"]],
  keyDownGlobal: [[], [42]],
  keyUpGlobal: [[], [42]],
  listApplications: [["x"]],
  listWindows: [["x"]],
  mouseDown: [[], [42]],
  mouseUp: [[], [42]],
  moveTo: [[], [1], ["x", 1], [1, "y"]],
  performAction: [[], ["x"], ["x", 42], ["x", "press"]],
  pressKeyGlobal: [[], [42], [""]],
  preventActivation: [["x"]],
  probeAccessibility: [["x"]],
  probeAccessibilityStatus: [["x"]],
  processExecutablePath: [["x"], [42]],
  readClipboardTextAsync: [["x"]],
  readElement: [[], [42]],
  reenableActivation: [["x"]],
  screenCaptureProbeWindows: [["x"]],
  screenCaptureStatus: [["x"]],
  scrollAt: [[], [1, 2], [1, 2, 3], [1, 2, 3, 42]],
  selectText: [[], [42], ["x"], ["x", 0], ["x", "a", "b"]],
  setFocused: [[], [42]],
  setValue: [[], ["x"], ["x", 42]],
  startupError: [["x"]],
  typeTextGlobal: [[], [42], [""]],
  writeClipboardTextAsync: [[], [42]],
};

// 返回值写成带类型标记的无损编码（2026-12-12，台账 114 第四轮返修，第四次独立复核第 3 条）。
// 修复原因：此前的 norm() 把返回值写成 JSON 文本（Buffer 只记 Buffer(<长度>)、undefined 记字符串 "undefined"、
// 其余 JSON.stringify），第 18 步按文本比较——值为 undefined 的自有键被丢掉、NaN 变 null、-0 变 0、嵌套 Buffer
// 与同形普通对象判相等。现在每一格是 {thrown, value}，value 是 win-parity-value-codec.mjs 的编码（parity-value-v1）：
// 返回值与抛出的值整体编码，报告顶层带 $encoding 标记，第 18 步解码后用与第 17 步同一个 sameReturn 比较。
const report = { [ENCODING_KEY]: REPORT_ENCODING };
for (const [name, forms] of Object.entries(matrix)) {
  if (typeof native[name] !== "function") {
    report[name] = { missing: true };
    continue;
  }
  report[name] = {};
  for (const args of forms) {
    const key = JSON.stringify(args);
    if (process.env.MATRIX_TRACE) console.error(`[trace] ${name}${key}`);
    try {
      report[name][key] = { thrown: false, value: encodeValue(await native[name](...args)) };
    } catch (error) {
      report[name][key] = { thrown: true, value: encodeValue(error) };
    }
  }
}

if (outPath) {
  writeFileSync(outPath, JSON.stringify(report, null, 1));
  console.log("written:", outPath);
} else {
  console.log(JSON.stringify(report, null, 1));
}
