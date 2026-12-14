// 台账 116 第七块（win 规格 §17.8）源码口径回归用例：
// 1. ax_win_uia.cc invokeAcceleratorAsync pid 上限回官方 0x1800afe00 = UINT32_MAX (4294967295.0)；
// 2. screen_capture_win.cc applicationIconPngAsync arg1 首选句柄上界回官方 0x1800afe18 = 2^64；
// 3. app_launch_win.cc activateApplication / activateWindow 补齐有限∧整数∧>0∧上界校验。
// 读入源码时将 CRLF 归一为 LF（Windows runner 为 CRLF 检出）。

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WIN_DIR = path.resolve(__dirname, "../native/reverse/src/win");

function readWin(name) {
  return fs.readFileSync(path.join(WIN_DIR, name), "utf8").replace(/\r\n/gu, "\n");
}

function topFunction(code, signature) {
  const start = code.indexOf(signature);
  assert.notEqual(start, -1, `找不到函数签名：${signature}`);
  const end = code.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `找不到函数结尾：${signature}`);
  return code.slice(start, end + 3);
}

test("S2g-1 ax_win_uia.cc: invokeAcceleratorAsync pid 上限为 UINT32_MAX (4294967295.0)", () => {
  const code = readWin("ax_win_uia.cc");
  assert.equal(code.includes("kMaxPosPidInt32"), false, "不应残留误读的 kMaxPosPidInt32");
  assert.equal(code.includes("IsValidPosInt32"), false, "不应残留误读的 IsValidPosInt32");
  assert.match(code, /constexpr double kMaxPosPidUint32 = 4294967295\.0;/u);
  const fn = topFunction(code, "bool IsValidPosUint32(double v) {");
  assert.match(fn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kMaxPosPidUint32/u);
  const entry = topFunction(code, "Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {");
  assert.match(entry, /!IsValidPosHandle64\(wid_d\) \|\| !IsValidPosUint32\(pid_d\)/u);
});

test("S2g-2 screen_capture_win.cc: applicationIconPngAsync 首选句柄上界为 2^64", () => {
  const code = readWin("screen_capture_win.cc");
  assert.equal(code.includes("kMaxUint32PlusOne"), false, "不应残留误写成 2^32 的 kMaxUint32PlusOne");
  assert.match(code, /constexpr double kTwoPow64 = 18446744073709551616\.0;/u);
  const entry = topFunction(code, "Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {");
  assert.match(entry, /std::isfinite\(hwnd_raw\) && hwnd_raw > 0\.0 && hwnd_raw <= kTwoPow64/u);
});

test("S2g-3 app_launch_win.cc: activateApplication 校验 pid (<=UINT32_MAX) 与可选 arg1 expectedBundleId", () => {
  const code = readWin("app_launch_win.cc");
  assert.match(code, /constexpr double kLaunchMaxPidUint32 = 4294967295\.0;/u);
  const pidFn = topFunction(code, "bool IsValidLaunchPid(double v) {");
  assert.match(pidFn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kLaunchMaxPidUint32/u);
  const entry = topFunction(code, "Napi::Value ActivateApplication(const Napi::CallbackInfo& info) {");
  assert.match(entry, /info\.Length\(\) < 1 \|\| !IsNum\(info\[0\]\)/u);
  assert.match(entry, /if \(!IsValidLaunchPid\(pid_raw\)\) return Napi::Boolean::New\(env, false\);/u);
  assert.match(entry, /if \(info\.Length\(\) >= 2 && IsStr\(info\[1\]\)\)/u);
  assert.equal(entry.includes("Int32Value()"), false, "ActivateApplication 不应再直接 Int32Value() 截断");
});

test("S2g-4 app_launch_win.cc: activateWindow 校验 pid (<=UINT32_MAX) 与 windowId (<=2^64)", () => {
  const code = readWin("app_launch_win.cc");
  assert.match(code, /constexpr double kLaunchMaxHandle64 = 18446744073709551616\.0;/u);
  const widFn = topFunction(code, "bool IsValidLaunchHandle64(double v) {");
  assert.match(widFn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kLaunchMaxHandle64/u);
  const entry = topFunction(code, "Napi::Value ActivateWindow(const Napi::CallbackInfo& info) {");
  const idxPid = entry.indexOf("if (!IsValidLaunchPid(pid_raw))");
  const idxWid = entry.indexOf("if (!IsValidLaunchHandle64(wid_raw))");
  assert.ok(idxPid !== -1 && idxWid !== -1 && idxPid < idxWid, "ActivateWindow 应先校验 pid 再校验 windowId");
  assert.match(entry, /CheckedLaunchDoubleToHandle\(wid_raw\)/u);
  assert.equal(entry.includes("Int32Value()"), false, "ActivateWindow 不应再直接 Int32Value() 截断");
  assert.equal(entry.includes("Int64Value()"), false, "ActivateWindow 不应再直接 Int64Value() 截断");
});
