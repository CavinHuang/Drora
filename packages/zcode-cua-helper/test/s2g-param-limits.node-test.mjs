// 台账 116 第七块（win 规格 §17.8）源码口径回归用例。读入源码时把行尾归一成 LF：GitHub 的 Windows runner 是
// CRLF 检出，不归一的话按文字找的断言会在 CI 上假红（第五块的教训）。
// 1. ax_win_uia.cc：invokeAcceleratorAsync 的 pid 上限是 UINT32_MAX（官方 0x180039efb 读 0x1800afe00＝4294967295.0）；
// 2. screen_capture_win.cc：applicationIconPngAsync 的首选窗口句柄上界是 2^64（官方 0x18004538d 读 0x1800afe18），
//    不查整数，越界时句柄留 0 继续而不是拒绝，转换按 2^63 调整（官方 0x18004539b–0x1800453c7）；
// 3. app_launch_win.cc：activateApplication 只要求第 1 参是数、pid 有限∧整数∧>0∧<=UINT32_MAX（官方 0x18004684a–
//    0x180046920），第 2 参可选，是非空字符串时与该 pid 的映像路径不分大小写比较、不等返回 false（官方 0x180046929–
//    0x180046b29）；activateWindow 的 pid 与 windowId 校验（官方 0x18004775f–0x1800477e8）；
// 4. activateApplication 用的枚举是 EnumVisibleAppWindows（官方 0x18000c5e0 只产出窗口句柄），不取映像路径、不查 AUMID；
//    台账 116 第八块删掉了它专用的 EnumTopWindows，选窗与激活算法的断言在 s2i-activate-algorithm.node-test.mjs。
// 这些断言钉的是源码文字，证明不了产物；运行时的对照另见 win 规格 §17.8.6。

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

function block(code, signature) {
  // 从 signature 起到缩进两格的收尾花括号为止：函数体里第一层的一个块
  const start = code.indexOf(signature);
  assert.notEqual(start, -1, `找不到块的起点：${signature}`);
  const end = code.indexOf("\n  }\n", start);
  assert.notEqual(end, -1, `找不到块的结尾：${signature}`);
  return code.slice(start, end + 5);
}

function order(text, ...needles) {
  let at = -1;
  for (const needle of needles) {
    const next = text.indexOf(needle, at + 1);
    assert.ok(next > at, `应当按顺序出现：${JSON.stringify(needle)}`);
    at = next;
  }
}

test("S2g-1 ax_win_uia.cc: invokeAcceleratorAsync pid 上限为 UINT32_MAX (4294967295.0)", () => {
  const code = readWin("ax_win_uia.cc");
  assert.equal(code.includes("kMaxPosPidInt32"), false, "不应残留误读的 kMaxPosPidInt32");
  assert.equal(code.includes("IsValidPosInt32"), false, "不应残留误读的 IsValidPosInt32");
  assert.match(code, /constexpr double kMaxPosPidUint32 = 4294967295\.0;/u);
  const fn = topFunction(code, "bool IsValidPosUint32(double v) {");
  assert.match(fn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kMaxPosPidUint32/u);
  assert.equal(fn.includes("<="), true, "IsValidPosUint32 应当有上界");
  const entry = topFunction(code, "Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {");
  assert.match(entry, /!IsValidPosHandle64\(wid_d\) \|\| !IsValidPosUint32\(pid_d\)/u);
});

test("S2g-2 screen_capture_win.cc: applicationIconPngAsync 首选句柄上界 2^64、不查整数、越界留 0 继续、按 2^63 调整", () => {
  const code = readWin("screen_capture_win.cc");
  assert.equal(code.includes("kMaxUint32PlusOne"), false, "不应残留误写成 2^32 的 kMaxUint32PlusOne");
  assert.match(code, /constexpr double kTwoPow64 = 18446744073709551616\.0;/u);
  const entry = topFunction(code, "Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {");
  // pid：有限、整数、> 0，没有上界（官方 0x1800452a6–0x1800452d4）
  assert.match(
    entry,
    /if \(!std::isfinite\(pid_raw\) \|\| pid_raw <= 0\.0 \|\| std::floor\(pid_raw\) != pid_raw\) \{\n    return env\.Null\(\);/u,
  );
  order(entry, "return env.Null();", "HWND preferred_hwnd = nullptr;", "if (info.Length() >= 2 && info[1].IsNumber()) {");
  const preferred = block(entry, "if (info.Length() >= 2 && info[1].IsNumber()) {");
  assert.match(preferred, /std::isfinite\(hwnd_raw\) && hwnd_raw > 0\.0 && hwnd_raw <= kTwoPow64/u);
  assert.equal(preferred.includes("std::floor"), false, "首选句柄不查整数（官方没有 floor 比较）");
  assert.equal(preferred.includes("return"), false, "首选句柄越界不是拒绝：句柄留 0 继续（官方跳 0x1800453ca）");
  order(
    preferred,
    "if (v >= kTwoPow63) {",
    "v -= kTwoPow63;",
    "if (v < kTwoPow63) adjust",
    "static_cast<int64_t>(v)",
    "base + adjust",
  );
});

test("S2g-3 app_launch_win.cc: activateApplication——只要求第 1 参、pid 有限∧整数∧>0∧<=UINT32_MAX、第 2 参可选并核对映像路径", () => {
  const code = readWin("app_launch_win.cc");
  assert.match(code, /constexpr double kLaunchMaxPidUint32 = 4294967295\.0;/u);
  const pidFn = topFunction(code, "bool IsValidLaunchPid(double v) {");
  assert.match(pidFn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kLaunchMaxPidUint32/u);
  const entry = topFunction(code, "Napi::Value ActivateApplication(const Napi::CallbackInfo& info) {");
  assert.match(
    entry,
    /if \(info\.Length\(\) < 1 \|\| !IsNum\(info\[0\]\)\) return Napi::Boolean::New\(env, false\);/u,
  );
  assert.equal(entry.includes("< 2 ||"), false, "第 2 参不是必填（官方 0x180046929：argc < 2 跳过核对，继续激活）");
  order(
    entry,
    "if (!IsValidLaunchPid(pid_raw)) return Napi::Boolean::New(env, false);",
    "if (info.Length() >= 2 && IsStr(info[1])) {",
    "EnumVisibleAppWindows(pid)",
  );
  const check = block(entry, "if (info.Length() >= 2 && IsStr(info[1])) {");
  order(
    check,
    "if (!expected.empty()) {",
    "ProcessImagePathK32(pid)",
    "lstrcmpiW(img.c_str(), expected.c_str()) != 0",
    "return Napi::Boolean::New(env, false);",
  );
  assert.match(check, /img\.empty\(\) \|\| lstrcmpiW\(img\.c_str\(\), expected\.c_str\(\)\) != 0/u);
  assert.equal(entry.includes("Int32Value()"), false, "ActivateApplication 不应再直接 Int32Value() 截断");
});

test("S2g-4 app_launch_win.cc: activateWindow 先校验 pid (<=UINT32_MAX) 再校验 windowId (<=2^64)", () => {
  const code = readWin("app_launch_win.cc");
  assert.match(code, /constexpr double kLaunchMaxHandle64 = 18446744073709551616\.0;/u);
  const widFn = topFunction(code, "bool IsValidLaunchHandle64(double v) {");
  assert.match(widFn, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kLaunchMaxHandle64/u);
  const entry = topFunction(code, "Napi::Value ActivateWindow(const Napi::CallbackInfo& info) {");
  assert.match(
    entry,
    /if \(info\.Length\(\) < 3 \|\| !IsNum\(info\[0\]\) \|\| !IsStr\(info\[1\]\) \|\| !IsNum\(info\[2\]\)\)/u,
  );
  order(
    entry,
    "if (!IsValidLaunchPid(pid_raw)) return Napi::Boolean::New(env, false);",
    "if (bundle.empty()) return Napi::Boolean::New(env, false);",
    "if (!IsValidLaunchHandle64(wid_raw)) return Napi::Boolean::New(env, false);",
    "static_cast<uintptr_t>(CheckedLaunchDoubleToHandle(wid_raw))",
    "if (!IsWindow(hwnd)) return Napi::Boolean::New(env, false);",
  );
  assert.equal(entry.includes("Int32Value()"), false, "ActivateWindow 不应再直接 Int32Value() 截断");
  assert.equal(entry.includes("Int64Value()"), false, "ActivateWindow 不应再直接 Int64Value() 截断");
});

test("S2g-5 ax_win_state.cc: EnumVisibleAppWindows 不取映像路径、不查 AUMID（官方 0x18000c5e0 只产出窗口句柄）", () => {
  const code = readWin("ax_win_state.cc");
  const fn = topFunction(code, "std::vector<HWND> EnumVisibleAppWindows(DWORD pid_filter) {");
  assert.equal(fn.includes("ProcessImagePathK32"), false, "EnumVisibleAppWindows 不应取映像路径");
  assert.equal(fn.includes("QueryProcessImagePath"), false, "EnumVisibleAppWindows 不应取映像路径");
  assert.equal(fn.includes("QueryWindowAumid"), false, "EnumVisibleAppWindows 不应查 AUMID");
});
