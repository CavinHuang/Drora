// 台账 116 第八块（win 规格 §17.9.1）源码口径回归用例。读入源码时把行尾归一成 LF：GitHub 的 Windows runner 是
// CRLF 检出，不归一的话按文字找的断言会在 CI 上假红（第五块的教训）。
// 1. ax_win_state.cc：纯工具窗判据的掩码是 WS_EX_APPWINDOW | WS_EX_TOOLWINDOW（官方 0x40080，不含 TOPMOST、不看
//    LAYERED），HasAppWindowExStyle 套用它；EnumVisibleAppWindows（官方 0x18000c5e0）的过滤条件与顺序不变；
// 2. ax_win_state.cc：PassesIntegrityGate 三条都是拒绝（官方 activateApplication 0x180046a5a–0x180046a90、
//    activateWindow 0x180047913–0x180047943）：自身级别没读到、目标进程级别读不到、目标级别高于自身；
// 3. app_launch_win.cc：activateApplication 校验之后——门禁 → 前台快路径（直接 true）→ 枚举该 pid 的窗口只取第一个
//    并复核 → 最小化则还原、先 SetForegroundWindow、前台 pid 不是目标才挂调用前前台窗口的线程 → 返回值是复核
//    （官方 0x180046a96–0x180046e17）；
// 4. app_launch_win.cc：activateWindow——空串检查在 pid 之后、windowId 之前（官方 0x1800477a1）；窗口检查照官方顺序
//    （0x180047822–0x18004790d）；门禁；已在前台不动；返回值轮询 50 次、每次不过 Sleep(10)（官方 0x1800479fb–
//    0x180047a42）；
// 5. 全包：ActivateApplication 专用的 EnumTopWindows 与 WindowMatchesTarget 已删。
// 这些断言钉的是源码文字，证明不了产物；运行时的对照另见 win 规格 §17.9。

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

function count(text, needle) {
  return text.split(needle).length - 1;
}

test("S2i-1 ax_win_state.cc: 纯工具窗判据的掩码是 APPWINDOW|TOOLWINDOW（不含 TOPMOST、不看 LAYERED），HasAppWindowExStyle 套用它，EnumVisibleAppWindows 的过滤条件与顺序不变", () => {
  const code = readWin("ax_win_state.cc");
  const mask = topFunction(code, "bool IsAppWindowExStyle(LONG_PTR ex_style) {");
  assert.match(
    mask,
    /return \(ex_style & \(WS_EX_APPWINDOW \| WS_EX_TOOLWINDOW\)\) != WS_EX_TOOLWINDOW;/u,
  );
  assert.equal(mask.includes("WS_EX_TOPMOST"), false, "官方掩码 0x40080 只是 APPWINDOW|TOOLWINDOW");
  assert.equal(mask.includes("WS_EX_LAYERED"), false, "官方不看 LAYERED");
  const has = topFunction(code, "bool HasAppWindowExStyle(HWND hwnd) {");
  assert.match(has, /return IsAppWindowExStyle\(GetWindowLongW\(hwnd, GWL_EXSTYLE\)\);/u);
  assert.equal(has.includes("IsWindowVisible"), false, "可见性不在这个判据里（官方分开判）");
  const fn = topFunction(code, "std::vector<HWND> EnumVisibleAppWindows(DWORD pid_filter) {");
  order(
    fn,
    "if (!hwnd || !IsWindowVisible(hwnd)) return TRUE;",
    "IsAppWindowExStyle(GetWindowLongPtrW(hwnd, GWL_EXSTYLE))",
    "if (c->pid_filter != 0) {",
    "GetWindowThreadProcessId(hwnd, &pid)",
    "if (pid != c->pid_filter) return TRUE;",
    "c->out->push_back(hwnd)",
  );
  assert.equal(fn.includes("ProcessImagePathK32"), false, "枚举不应取映像路径");
  assert.equal(fn.includes("QueryProcessImagePath"), false, "枚举不应取映像路径");
  assert.equal(fn.includes("QueryWindowAumid"), false, "枚举不应查 AUMID");
  assert.equal(fn.includes("WS_EX_LAYERED"), false, "官方 0x18000c6f5 不看 LAYERED");
  assert.equal(fn.includes("IsIconic"), false, "官方 0x18000c5e0 不排除最小化窗口");
});

test("S2i-2 ax_win_state.cc: PassesIntegrityGate 三条都是拒绝（自身没读到、目标读不到、目标高于自身），不写成「与」", () => {
  const code = readWin("ax_win_state.cc");
  const fn = topFunction(code, "bool PassesIntegrityGate(DWORD pid) {");
  order(
    fn,
    "if (!g_self_integrity_queried.load(std::memory_order_acquire)) return false;",
    "if (!QueryPidIntegrityRid(pid, &rid)) return false;",
    "return rid <= g_self_integrity_rid.load(std::memory_order_acquire);",
  );
  assert.equal(
    fn.includes("&&"),
    false,
    "自身没读到或目标读不到时都必须拒绝，不能与「目标更高」写成合取",
  );
  assert.equal(fn.includes("TargetExceedsSelfIntegrity"), false, "门禁不是「目标更高才拒绝」");
  // 另 4 处调用方用的相对门禁不动。
  const target = topFunction(code, "bool TargetExceedsSelfIntegrity(DWORD pid) {");
  assert.match(
    target,
    /return QueryPidIntegrityRid\(pid, &rid\) &&\s+rid > g_self_integrity_rid\.load\(std::memory_order_acquire\);/u,
  );
});

test("S2i-3 app_launch_win.cc: activateApplication——门禁在前台快路径之前，快路径直接 true，枚举只取第一个并复核，激活只挂调用前前台窗口的线程，返回值是复核结果", () => {
  const code = readWin("app_launch_win.cc");
  const entry = topFunction(
    code,
    "Napi::Value ActivateApplication(const Napi::CallbackInfo& info) {",
  );
  order(
    entry,
    "lstrcmpiW(img.c_str(), expected.c_str()) != 0",
    "if (!PassesIntegrityGate(pid)) return Napi::Boolean::New(env, false);",
    "HWND prev_fg = GetForegroundWindow();",
    "if (prev_fg) GetWindowThreadProcessId(prev_fg, &fg_pid);",
    "if (fg_pid == pid && IsWindowVisible(prev_fg) && HasAppWindowExStyle(prev_fg)) {",
    "return Napi::Boolean::New(env, true);",
    "EnumVisibleAppWindows(pid)",
    "if (windows.empty()) return Napi::Boolean::New(env, false);",
    "HWND hwnd = windows.front();",
    "if (!IsWindow(hwnd)) return Napi::Boolean::New(env, false);",
    "GetWindowThreadProcessId(hwnd, &owner);",
    "if (owner != pid) return Napi::Boolean::New(env, false);",
    "if (!hwnd) return Napi::Boolean::New(env, false);",
    "if (!IsWindowVisible(hwnd)) return Napi::Boolean::New(env, false);",
    "if (!HasAppWindowExStyle(hwnd)) return Napi::Boolean::New(env, false);",
    "if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);",
    "SetForegroundWindow(hwnd);",
    "if (fg_pid_after != pid) {",
    "DWORD prev_thread = prev_fg ? GetWindowThreadProcessId(prev_fg, nullptr) : 0;",
    "AttachThreadInput(this_thread, prev_thread, TRUE)",
    "BringWindowToTop(hwnd);",
    "SetForegroundWindow(hwnd);",
    "AttachThreadInput(this_thread, prev_thread, FALSE);",
    "bool ok = IsWindow(hwnd);",
    "ok = owner == pid;",
    "ok = fg_pid_last == pid;",
    "return Napi::Boolean::New(env, ok);",
  );
  assert.match(
    entry,
    /const bool attached =\s+prev_thread != 0 && prev_thread != this_thread && AttachThreadInput\(this_thread, prev_thread, TRUE\);/u,
    "挂线程的三个条件：线程非 0、不是自己、挂上了",
  );
  assert.equal(count(entry, "return Napi::Boolean::New(env, true);"), 1, "只有前台快路径返回 true");
  assert.equal(count(entry, "AttachThreadInput("), 2, "只挂一个线程：挂上与解挂");
  assert.equal(
    entry.includes("target_thread"),
    false,
    "不挂目标窗口的线程（官方 0x180046d55 挂的是调用前的前台窗口）",
  );
  assert.equal(
    entry.includes("GetWindowThreadProcessId(hwnd, nullptr)"),
    false,
    "不取目标窗口的线程",
  );
  assert.equal(entry.includes("EnumTopWindows"), false, "不再用 ActivateApplication 专用的枚举");
  assert.equal(entry.includes("TargetExceedsSelfIntegrity"), false, "门禁改用 PassesIntegrityGate");
  assert.equal(count(entry, "EnumVisibleAppWindows(pid)"), 1, "只枚举一次");
  // 只取第一个（官方 0x180046c96 之后没有回到它的转移）：枚举之后到返回之间没有循环。
  const afterEnum = entry.slice(entry.indexOf("EnumVisibleAppWindows(pid)"));
  assert.equal(/\b(?:for|while) \(/u.test(afterEnum), false, "枚举之后不试第二个窗口");
  assert.equal(entry.includes("windows[1]"), false);
  assert.equal(entry.includes("windows.back()"), false);
});

test("S2i-4 app_launch_win.cc: activateWindow——空串检查在 pid 之后 windowId 之前，窗口检查与门禁照官方顺序，已在前台不动，返回值轮询 50 次每次 Sleep(10)", () => {
  const code = readWin("app_launch_win.cc");
  const entry = topFunction(code, "Napi::Value ActivateWindow(const Napi::CallbackInfo& info) {");
  order(
    entry,
    "if (!IsValidLaunchPid(pid_raw)) return Napi::Boolean::New(env, false);",
    "std::wstring bundle = Widen(info[1].As<Napi::String>().Utf8Value());",
    "if (bundle.empty()) return Napi::Boolean::New(env, false);",
    "const double wid_raw = info[2].As<Napi::Number>().DoubleValue();",
    "if (!IsValidLaunchHandle64(wid_raw)) return Napi::Boolean::New(env, false);",
    "static_cast<uintptr_t>(CheckedLaunchDoubleToHandle(wid_raw))",
    "if (!IsWindow(hwnd)) return Napi::Boolean::New(env, false);",
    "GetWindowThreadProcessId(hwnd, &owner);",
    "if (owner != pid) return Napi::Boolean::New(env, false);",
    "if (!hwnd) return Napi::Boolean::New(env, false);",
    "if (!IsWindowVisible(hwnd) && !IsIconic(hwnd)) return Napi::Boolean::New(env, false);",
    "if (!HasAppWindowExStyle(hwnd)) return Napi::Boolean::New(env, false);",
    "ProcessImagePathK32(pid)",
    "lstrcmpiW(img.c_str(), bundle.c_str()) != 0",
    "if (!PassesIntegrityGate(pid)) return Napi::Boolean::New(env, false);",
    "if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);",
    "HWND prev_fg = GetForegroundWindow();",
    "if (prev_fg != hwnd) {",
    "SetForegroundWindow(hwnd);",
    "if (GetForegroundWindow() != hwnd) {",
    "DWORD prev_thread = prev_fg ? GetWindowThreadProcessId(prev_fg, nullptr) : 0;",
    "AttachThreadInput(this_thread, prev_thread, TRUE)",
    "for (int round = 0; round < 50; ++round) {",
    "GetForegroundWindow() == hwnd) return Napi::Boolean::New(env, true);",
    "Sleep(10);",
    "return Napi::Boolean::New(env, false);",
  );
  // 映像路径：为空或与 bundle 不分大小写不等都拒绝（官方 0x1800478de、0x18004790d）。
  assert.match(
    entry,
    /std::wstring img = ProcessImagePathK32\(pid\);\n  if \(img\.empty\(\) \|\| lstrcmpiW\(img\.c_str\(\), bundle\.c_str\(\)\) != 0\) \{\n    return Napi::Boolean::New\(env, false\);\n  \}/u,
  );
  // 轮询的结构：true 在循环里、在 Sleep 之前；false 在循环之后（block() 止于循环的收尾花括号，所以从循环起到
  // 函数尾另截一段来比）。
  const loop = block(entry, "for (int round = 0; round < 50; ++round) {");
  assert.match(loop, /bool held = IsWindow\(hwnd\);/u);
  assert.match(loop, /GetWindowThreadProcessId\(hwnd, &owner\);\s+held = owner == pid;/u);
  const tail = entry.slice(entry.indexOf("for (int round = 0; round < 50; ++round) {"));
  assert.match(
    tail,
    /^for \(int round = 0; round < 50; \+\+round\) \{\n(?:.*\n)*? {4}if \(held && GetForegroundWindow\(\) == hwnd\) return Napi::Boolean::New\(env, true\);\n {4}Sleep\(10\);\n {2}\}\n {2}return Napi::Boolean::New\(env, false\);\n\}/u,
  );
  assert.equal(loop.includes("AttachThreadInput"), false, "轮询里不再挂线程");
  assert.match(
    entry,
    /const bool attached =\s+prev_thread != 0 && prev_thread != this_thread && AttachThreadInput\(this_thread, prev_thread, TRUE\);/u,
    "挂线程的三个条件：线程非 0、不是自己、挂上了",
  );
  assert.equal(count(entry, "AttachThreadInput("), 2, "只挂一个线程：挂上与解挂");
  assert.equal(entry.includes("target_thread"), false, "不挂目标窗口的线程");
  assert.equal(
    entry.includes("GetWindowThreadProcessId(hwnd, nullptr)"),
    false,
    "不取目标窗口的线程",
  );
  assert.equal(entry.includes("WindowMatchesTarget"), false, "窗口检查内联，顺序照官方");
});

test("S2i-5 全包：ActivateApplication 专用的 EnumTopWindows 与 WindowMatchesTarget 已删，两个导出都用 PassesIntegrityGate 与 HasAppWindowExStyle", () => {
  for (const name of fs.readdirSync(WIN_DIR).filter((n) => /\.(?:cc|h)$/u.test(n))) {
    const text = readWin(name);
    assert.equal(text.includes("EnumTopWindows"), false, `${name} 不应残留 EnumTopWindows`);
    assert.equal(
      text.includes("WindowMatchesTarget"),
      false,
      `${name} 不应残留 WindowMatchesTarget`,
    );
  }
  const launch = readWin("app_launch_win.cc");
  assert.equal(count(launch, "PassesIntegrityGate(pid)"), 2, "两个导出各过一次门禁");
  assert.equal(
    count(launch, "HasAppWindowExStyle("),
    3,
    "activateApplication 两处（快路径、复核）、activateWindow 一处",
  );
  const shared = readWin("ax_win_shared.h");
  assert.match(shared, /^bool PassesIntegrityGate\(DWORD pid\);$/mu);
  assert.match(shared, /^bool HasAppWindowExStyle\(HWND hwnd\);$/mu);
});
