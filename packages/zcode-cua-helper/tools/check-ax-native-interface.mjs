#!/usr/bin/env node
// ax_native.node 接口双向漂移校验：
//   1. 运行时导出面 ↔ ax-native-expected.txt（预期接口清单）
//   2. 源码 native.X 调用点 ↔ 导出面/已封装包装层
// 用途：更换或重建 ax_native.node 后，校验接口面无漂移。
// 用法：node tools/check-ax-native-interface.mjs [addon路径]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const pkgRoot = path.resolve(import.meta.dirname, "..");
// 默认 addon 路径按平台选择：mac 开发机只产 ax_native_mac.node（本仓原生对齐
// 战役的自建产物），win 面 ax_native.node 需 win 机构建后才存在——此前硬编码
// win 路径导致 darwin 上无参调用（pnpm check:native-interface）必
// MODULE_NOT_FOUND exit 1（2026-11-22 批次 13 整合门修复；修复依据：
// expectedName 判定链按 addon 路径选 mac/win 清单，mac 产物配
// ax-native-expected.txt 136 面已在 verify-mac-alignment 链内验证一致）。
const defaultAddonName = process.platform === "darwin" ? "ax_native_mac.node" : "ax_native.node";
const addonPath = process.argv[2]
  ? // require 把不以 ./ 或 / 开头的参数当包名解析（CI 从仓库根传相对路径即
    // MODULE_NOT_FOUND），这里统一先按 cwd 解析成绝对路径。
    path.resolve(process.argv[2])
  : path.resolve(pkgRoot, "native", defaultAddonName);

// 源码中经适配层间接调用的包装名（nativeAxSource / nodeAutomationAdapter 提供，
// 非 addon 直接导出）：调用点豁免清单。
// 平台条件导出（Windows addon 面 / macOS 可选能力，源码以 ?.() 或 wrapOptionalNativeMethod 守卫）
const OPTIONAL_GUARDED = new Set([
  // Windows addon 面（win.ts / windowsScreenCapture.ts / windowsDevHelperMain.ts）
  "applicationInfoByAumid",
  "isTargetElevated",
  "isScreenCaptureSupported",
  "dpiAwarenessInfo",
  "parentProcessPid",
  "activateApplicationByAumid",
  // macOS 可选能力（剪贴板 pasteboard 协议 / PiP 探针钩子）
  "pasteboardBeginProvidedPaste",
  "pasteboardAwaitProvidedRead",
  "pasteboardMarkProvidedPasteDispatched",
  "pasteboardFinishProvidedPaste",
  "readClipboardTextAsync",
  "writeClipboardTextAsync",
  "processExecutablePath",
  "pipStartInteractionTestPanel",
  "pipGetWindowBounds",
  "pipMoveInteractionTestPanelToPoint",
  "pipSampleInteractionOwnershipAtPoint",
  "pipVerifyInitialHitSurface",
]);
// 源码经适配层间接调用的包装名（nativeAxSource / nodeAutomationAdapter 提供）
const SESSION_WRAPPERS = new Set([
  "isInteractiveSession",
  "sessionType",
  "listInstalledApplicationsAsync",
  "launchApplicationAsync",
  "captureMonitorPngAsync",
  "captureWindowPngVerifiedAsync",
  "freezeGroup",
  "setActiveGroup",
  "beginTurn",
  "taskCompleted",
  "startComposite",
]);

let fail = 0;

// ---- 1) 导出面 vs 预期清单 ----
// W4 2026-11-11：win addon 用 win 清单（AX_NATIVE_EXPECTED_WIN=1 或 addon 路径含 win）
const expectedName =
  process.env.AX_NATIVE_EXPECTED_WIN === "1" || /ax_native_win(?:_(?:x64|arm64))?\.node/i.test(addonPath)
    ? "ax-native-expected-win.txt"
    : "ax-native-expected.txt";
const expectedPath = path.resolve(pkgRoot, "tools", expectedName);
const expected = fs
  .readFileSync(expectedPath, "utf8")
  .split("\n")
  .map((s) => s.trim())
  .filter(Boolean);
const require2 = createRequire(import.meta.url);
const addon = require2(addonPath);
const actual = Object.keys(addon).sort();
const actualSet = new Set(actual);
const expSorted = [...expected].sort();

const missing = expSorted.filter((n) => !actual.includes(n));
const extra = actual.filter((n) => !expSorted.includes(n));
if (missing.length) {
  console.log("FAIL 缺失导出:", missing.join(", "));
  fail = 1;
}
if (extra.length) {
  console.log("FAIL 多余导出:", extra.join(", "));
  fail = 1;
}
console.log(
  `导出面: ${actual.length} 项（预期 ${expected.length}）${missing.length + extra.length === 0 ? " 一致" : " 漂移"}`,
);

// 台账 116 第四块（win 规格 §17.5.2 第 4 条）：Windows 清单下逐个核导出函数的形态。官方 4.2.0 两个架构的 97 个
// 导出在运行时都是无名函数（fn.name === ""、fn.length === 0；虚拟机里对官方件的只读探针实测）。上面的键集合
// 比对看不出「函数值带上了名字」这类差异。macOS 清单不加：mac 侧官方件的同项事实还没有实测（S3a）。
if (expectedName === "ax-native-expected-win.txt") {
  const describeExport = (v) =>
    typeof v === "function"
      ? `function name=${JSON.stringify(v.name)} length=${v.length}`
      : `typeof ${typeof v}`;
  const shapeBad = actual
    .filter((n) => {
      const v = addon[n];
      return typeof v !== "function" || v.name !== "" || v.length !== 0;
    })
    .map((n) => `${n}: ${describeExport(addon[n])}`);
  if (shapeBad.length) {
    console.log("FAIL 导出函数形态（应为无名函数、length 0）:", shapeBad.join(", "));
    fail = 1;
  } else {
    console.log(`导出函数形态: ${actual.length} 项都是无名函数、length 0`);
  }
}

// ---- 2) 源码调用点 ↔ 导出面/包装层 ----
const srcDir = path.resolve(pkgRoot, "src");
const used = new Set();
const scan = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) scan(full);
    else if (e.name.endsWith(".ts")) {
      const text = fs.readFileSync(full, "utf8");
      for (const m of text.matchAll(/\bnative\.([a-zA-Z_]\w*)\b/g)) used.add(m[1]);
    }
  }
};
scan(srcDir);

// W4 2026-11-11：win addon 模式下，mac 家族导出（136 mac 面 − 97 win 面差集）
// 在共享 TS 源中的调用点按平台条件守卫处理（win addon 不导出，mac addon 导出）。
if (expectedName === "ax-native-expected-win.txt") {
  const macExpected = fs
    .readFileSync(path.resolve(pkgRoot, "tools", "ax-native-expected.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const name of macExpected) {
    if (!actualSet.has(name)) OPTIONAL_GUARDED.add(name);
  }
}
// 批次10 2026-11-21：对称豁免——mac addon 模式下，win 家族导出（97 win 面 −
// 136 mac 面差集，如 postMessageClickAsync/frameWindowContext/winAxElementFromToken
// 共 25 项）在共享 TS 源（nodeAutomationAdapter/electronInputHandlers/win.ts 等）
// 中经 wrapOptionalNativeMethod 平台守卫调用。此前只有 win 模式豁免 mac-only
// 调用点的单向逻辑，mac 模式下这 25 个守卫调用点被误报「未知的 native 调用」，
// 导致 verify-mac-alignment 恒 FAIL 假红（官方参照同命令同名单同 FAIL 掩盖了
// 真实漂移信号）。修复依据：25 项全部在 ax-native-expected-win.txt 清单内，
// 调用点均经 wrapOptionalNativeMethod(native.X) 可选守卫，mac 运行时不会触达。
if (expectedName === "ax-native-expected.txt") {
  const winExpected = fs
    .readFileSync(path.resolve(pkgRoot, "tools", "ax-native-expected-win.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const name of winExpected) {
    if (!actualSet.has(name)) OPTIONAL_GUARDED.add(name);
  }
}
// Object.prototype 成员（length 等）经 `target.native === "string" && target.native.length`
// 形态被扫描误报——排除内置属性名。
const OBJECT_BUILTIN = new Set(["length", "name", "constructor", "toString", "valueOf"]);
const addonOrWrapper = new Set([...actual, ...SESSION_WRAPPERS, ...OPTIONAL_GUARDED, ...OBJECT_BUILTIN]);
const unknownCalls = [...used].filter((n) => !addonOrWrapper.has(n));
if (unknownCalls.length) {
  console.log("FAIL 未知的 native 调用（既非导出面也非包装层）:", unknownCalls.join(", "));
  fail = 1;
} else {
  console.log(`源码 native.* 调用点: ${used.size} 个名字，全部可解析`);
}

process.exit(fail ? 1 : 0);
