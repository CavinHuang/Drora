// S2b 第一批分诊块 T7（台账 117；win 规格 §18.4）源码口径回归用例。读入源码时把行尾归一成 LF：GitHub 的 Windows runner
// 是 CRLF 检出，不归一的话按文字找的断言会在 CI 上假红（台账 116 第五块的教训）。
// restoreForegroundWindow(previousRoot, targetRoot)（Helper JS 的调用点）在官方 4.2.0 里（x64 0x180047120、
// arm64 0x180054b60）是：把前台还原成 prev，前提是当前前台正是 target；返回值是「还原之后前台确实是 prev」。
// 修复前我方设的是第二个参数（当时的前台窗）并返回 GetForegroundWindow() == target——真机对拍里官方 false（30.9 毫秒）、
// 我方 true（0.2 毫秒）就是这一处。
// 1. surface_menu_win.cc：参数检查的顺序与三条数值判据；prev 是第 1 参、target 是第 2 参；IsWindow(prev)、prev == target、
//    当前前台必须是 target 这三条前置都在尝试之前；两轮，第二轮之前截止期 +12、单次 Sleep 不超过 10、cancel_all 置位即停；
//    三处 SetForegroundWindow 都是 prev；返回值比的是 prev。
// 2. surface_menu_win.cc：函数里没有官方没有的东西——IsIconic、ShowWindow、BringWindowToTop、IsWindow(target)、对 target
//    的线程挂接（取线程号的调用只有一次且实参是当前前台窗口、挂接与解挂各一处且挂的都是它）、AllowSetForegroundWindow。
// 3. input_hook_win.cc／ax_win_shared.h：InputCancelAllLatched 只读 g_input_cancel_all。
// 这些断言钉的是源码文字，证明不了产物；运行时的对照另见 win 规格 §18.4。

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

function order(text, ...needles) {
  let at = -1;
  for (const needle of needles) {
    const next = text.indexOf(needle, at + 1);
    assert.ok(next > at, `应当按顺序出现：${JSON.stringify(needle)}`);
    at = next;
  }
}

function count(text, needle) {
  return text.split(needle).length - 1;
}

const SIGNATURE = "Napi::Value RestoreForegroundWindow(const Napi::CallbackInfo& info) {";

test("S2b1-T7-1 restoreForegroundWindow：按官方顺序——参数检查、prev／target、三条前置、两轮与 12／10、都设 prev、返回比 prev", () => {
  const fn = topFunction(readWin("surface_menu_win.cc"), SIGNATURE);
  order(
    fn,
    "if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);",
    "if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) return Napi::Boolean::New(env, false);",
    "const double raw_prev = info[0].As<Napi::Number>().DoubleValue();",
    "const double raw_target = info[1].As<Napi::Number>().DoubleValue();",
    "for (const double raw : raws) {",
    "if (!std::isfinite(raw) || std::trunc(raw) != raw || !(raw > 0.0)) return Napi::Boolean::New(env, false);",
    "const HWND prev = to_hwnd(raw_prev);",
    "if (!IsWindow(prev)) return Napi::Boolean::New(env, false);",
    "const HWND target = to_hwnd(raw_target);",
    "if (prev == target) return Napi::Boolean::New(env, false);",
    "if (GetForegroundWindow() != target) return Napi::Boolean::New(env, false);",
    "for (int attempt = 0; attempt < 2; ++attempt) {",
    "if (attempt > 0) {",
    "const ULONGLONG deadline = GetTickCount64() + 12;",
    "if (InputCancelAllLatched()) break;",
    "Sleep(static_cast<DWORD>(remaining > 10 ? 10 : remaining));",
    "const DWORD fg_thread = GetWindowThreadProcessId(fg, nullptr);",
    "if (!fg_thread || fg_thread == this_thread || !AttachThreadInput(this_thread, fg_thread, TRUE)) {",
    "SetForegroundWindow(prev);\n      continue;",
    "SetForegroundWindow(prev);  // 0x18004740d",
    "AttachThreadInput(this_thread, fg_thread, FALSE);",
    "return Napi::Boolean::New(env, GetForegroundWindow() == prev);",
  );
  // 三处 SetForegroundWindow：前台窗口为空、直接设、挂上输入队列之后设。
  assert.equal(count(fn, "SetForegroundWindow(prev)"), 3, "三处 SetForegroundWindow 都设 prev");
  assert.equal(fn.includes("SetForegroundWindow(target)"), false, "官方不设 target");
  assert.equal(
    fn.includes("GetForegroundWindow() == target"),
    false,
    "返回值比的是 prev，不是 target",
  );
  assert.equal(
    fn.includes("if (raw >= kTwoPow64) return nullptr;"),
    true,
    "不小于 2^64 的数走必然 false 的路径",
  );
});

test("S2b1-T7-2 restoreForegroundWindow：没有官方没有的调用", () => {
  const fn = topFunction(readWin("surface_menu_win.cc"), SIGNATURE);
  for (const absent of [
    "IsIconic(",
    "ShowWindow(",
    "BringWindowToTop(",
    "IsWindow(target)",
    "GetWindowThreadProcessId(target",
    "AllowSetForegroundWindow(",
  ]) {
    assert.equal(fn.includes(absent), false, `官方 0x180047120 里没有 ${absent}`);
  }
  // 对 target 的线程挂接不能只靠 GetWindowThreadProcessId(target 这一个写法来拦（经别名就绕过去了）：官方只取
  // 「当前前台窗口」的线程号来挂，所以取线程号的调用只能有一次、实参只能是 fg；挂接与解挂各一处，挂的只能是 fg_thread。
  assert.equal(count(fn, "GetWindowThreadProcessId("), 1, "只取一次线程号");
  assert.equal(
    fn.includes("const DWORD fg_thread = GetWindowThreadProcessId(fg, nullptr);"),
    true,
    "取的是当前前台窗口 fg 的线程号",
  );
  assert.equal(count(fn, "AttachThreadInput("), 2, "只有挂上与解挂两处");
  assert.equal(
    fn.includes("!AttachThreadInput(this_thread, fg_thread, TRUE)"),
    true,
    "挂的是前台线程",
  );
  assert.equal(
    fn.includes("AttachThreadInput(this_thread, fg_thread, FALSE);"),
    true,
    "解的是同一个前台线程",
  );
});

test("S2b1-T7-3 InputCancelAllLatched：只读 cancel_all 粘滞标志，在头文件里声明", () => {
  const code = readWin("input_hook_win.cc");
  const fn = topFunction(code, "bool InputCancelAllLatched() {");
  assert.match(fn, /return g_input_cancel_all\.load\(std::memory_order_acquire\);/u);
  assert.equal(fn.includes(".store("), false, "只读");
  const header = fs
    .readFileSync(path.join(WIN_DIR, "ax_win_shared.h"), "utf8")
    .replace(/\r\n/gu, "\n");
  assert.match(header, /^bool InputCancelAllLatched\(\);$/mu);
});
