// S2a 第六块（台账 116、win 规格 §17.7）：钉住命中测试与 elementPatternCall 两条工作类路径的其余差异回到官方
// 写法的源码口径，顺带 WriteElementValue 的另外两处与叠加层门控函数。
// 官方 4.2.0 x64 件的事实（地址见 win 规格 §17.7.1）：五个入口的句柄上限是 2^64（命中测试的 pid 没有上限、
// 快捷键的 pid 上限是 INT32_MAX）；两个 UIA 入口在入队之前取请求会话串；两个工作类成功之后回放落点；两个守卫
// 各带取消标志、各在锁里读；候选判定是闭区间、用 GetCurrentPattern；get_CurrentIsReadOnly 返回负码照样写、
// *out_attempted 在分配成功之后才置位；ZCODE_CUA_CURSOR_OVERLAY 转小写后比 1／true／no／auto／always。
// 源码口径只能证明文字（证明不了产物）；产物在虚拟机里现编之后按 win 规格 §17.7.4 以三方对照为准。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const WIN_SRC_DIR = path.join(PKG_DIR, "native", "reverse", "src", "win");

// 只留代码：去掉块注释与行注释（连同行尾注释），字符串与字符字面量原样保留。注释里引用的名字与地址
// （「原先的 GetCurrentPatternAs」）不会被当成代码。
function stripComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      out += " ";
      continue;
    }
    if (c === '"' || (c === "'" && !/[\dA-Za-z]/.test(text[i - 1] ?? ""))) {
      out += c;
      i++;
      while (i < text.length && text[i] !== c && text[i] !== "\n") {
        if (text[i] === "\\" && i + 1 < text.length) {
          out += text[i] + text[i + 1];
          i += 2;
        } else {
          out += text[i];
          i++;
        }
      }
      out += text[i] ?? "";
      continue;
    }
    out += c;
  }
  return out;
}

function winSources() {
  return fs
    .readdirSync(WIN_SRC_DIR)
    .filter((name) => name.endsWith(".cc") || name.endsWith(".h"))
    .map((name) => {
      // 读入时把行尾归一成 LF：GitHub 的 Windows runner 检出时 autocrlf 会把行尾变成 CRLF，而下面找函数体结尾
      // 用的「\n}\n」「\n  }\n」是按 LF 写的（CI 运行 49113989287 的 x64 作业第 15 步）。
      const text = fs.readFileSync(path.join(WIN_SRC_DIR, name), "utf8").replace(/\r\n/g, "\n");
      return { name, text, code: stripComments(text) };
    });
}

function source(sources, name) {
  const hit = sources.find((s) => s.name === name);
  assert.ok(hit, `没有 ${name}`);
  return hit.code;
}

// 顶层函数的定义（签名之后第一个 { 到第一个顶格的 }）。
function topFunction(code, signature) {
  const from = code.indexOf(signature);
  assert.ok(from >= 0, `找不到 ${signature}`);
  assert.equal(code.indexOf(signature, from + 1), -1, `${signature} 出现不止一次`);
  const open = code.indexOf("{", from);
  const close = code.indexOf("\n}\n", open);
  assert.ok(close > open, `${signature} 的函数体找不到结尾`);
  return code.slice(open + 1, close);
}

// 类里一个方法的定义（签名之后第一个 { 到第一个缩进两格的 }）。
function method(code, classSignature, methodSignature) {
  const cls = code.indexOf(classSignature);
  assert.ok(cls >= 0, `找不到 ${classSignature}`);
  const nextClass = code.indexOf("\nclass ", cls + 1);
  const from = code.indexOf(methodSignature, cls);
  assert.ok(from >= 0 && (nextClass < 0 || from < nextClass), `在 ${classSignature} 里找不到 ${methodSignature}`);
  const open = code.indexOf("{", from);
  const close = code.indexOf("\n  }\n", open);
  assert.ok(close > open, `${methodSignature} 的方法体找不到结尾`);
  return code.slice(open + 1, close);
}

function count(text, needle) {
  return text.split(needle).length - 1;
}

function order(text, ...needles) {
  // 每个片段在 text 里恰好出现一次，并按给出的先后出现；返回各片段的位置。
  const at = needles.map((needle) => {
    assert.equal(count(text, needle), 1, `${JSON.stringify(needle)} 应当恰好出现一次，实际 ${count(text, needle)}`);
    return text.indexOf(needle);
  });
  for (let i = 1; i < at.length; i++) {
    assert.ok(at[i - 1] < at[i], `${JSON.stringify(needles[i - 1])} 应当在 ${JSON.stringify(needles[i])} 之前`);
  }
  return at;
}

const uia = (s) => source(s, "ax_win_uia.cc");

// —— 甲：入口校验、同步返回与 WriteElementValue ——

test("S2f-1 五个入口用的是官方的上限判定", () => {
  const code = uia(winSources());
  const hit = topFunction(code, "Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info) {");
  order(hit, "!IsValidPosHandle64(wid_d) || !IsValidPosInteger(pid_d)", "CheckedDoubleToHandle(wid_d)", "DoubleToInt64Trunc(pid_d)");
  const accel = topFunction(code, "Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {");
  assert.match(accel, /!IsValidPosHandle64\(wid_d\) \|\| !IsValidPosUint32\(pid_d\)/u);
  for (const name of ["ElementValueReadAsync", "SetValueReadbackAsync", "ElementPatternCallAsync"]) {
    const body = topFunction(code, `Napi::Value ${name}(const Napi::CallbackInfo& info) {`);
    assert.equal(count(body, "!IsValidNonNegHandle64(host)"), 1, `${name} 应当用 IsValidNonNegHandle64(host)`);
    assert.equal(count(body, "CheckedDoubleToHandle(host)"), name === "ElementValueReadAsync" ? 0 : 1, `${name} 的句柄转换`);
  }
});

test("S2f-2 旧的三个判定与读错地址的常量已经不在", () => {
  const sources = winSources();
  for (const { name, code } of sources) {
    for (const old of ["IsValidPosWindowId", "IsValidNonNegWindowId", "IsValidPosPid", "kMaxPidDouble"]) {
      assert.equal(code.includes(old), false, `${name} 里还有 ${old}`);
    }
  }
  assert.equal(uia(sources).includes("kMaxSafeInt"), false, "ax_win_uia.cc 里还有 kMaxSafeInt");
});

test("S2f-3 四个判定与两个常量的定义", () => {
  const code = uia(winSources());
  assert.match(code, /constexpr double kMaxHandle64 = 18446744073709551616\.0;/u);
  assert.match(code, /constexpr double kMaxPosPidUint32 = 4294967295\.0;/u);
  const pos = topFunction(code, "bool IsValidPosHandle64(double v) {");
  assert.match(pos, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kMaxHandle64/u);
  const nonNeg = topFunction(code, "bool IsValidNonNegHandle64(double v) {");
  assert.match(nonNeg, /std::isfinite\(v\) && std::floor\(v\) == v && v >= 0\.0 && v <= kMaxHandle64/u);
  const uint32 = topFunction(code, "bool IsValidPosUint32(double v) {");
  assert.match(uint32, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0 && v <= kMaxPosPidUint32/u);
  // 命中测试的 pid：有限、整数、正，没有任何上界比较。
  const integer = topFunction(code, "bool IsValidPosInteger(double v) {");
  assert.match(integer, /std::isfinite\(v\) && std::floor\(v\) == v && v > 0\.0;/u);
  assert.equal(integer.includes("<="), false, "IsValidPosInteger 不该有上界");
});

test("S2f-4 命中测试入口的先后：is_menu、会话串都在 IsWindow 之前；句柄按官方的办法转换", () => {
  const code = uia(winSources());
  const body = topFunction(code, "Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info) {");
  order(body, "const bool is_menu = IsMenuWindow(hwnd);", "const std::string session = GhostGetRequestSession();", "if (!IsWindow(hwnd) ||", "new HitTestInvokeWorker(env, deferred, hwnd, pid, x_d, y_d, is_menu, session)");
  const conv = topFunction(code, "int64_t CheckedDoubleToHandle(double v) {");
  order(conv, "if (v >= kTwoPow63) {", "v -= kTwoPow63;", "if (v < kTwoPow63) adjust = static_cast<int64_t>(0x8000000000000000ULL);", "return DoubleToInt64Trunc(v) + adjust;");
  const trunc = topFunction(code, "int64_t DoubleToInt64Trunc(double v) {");
  assert.match(trunc, /if \(!\(v > -kTwoPow63 && v < kTwoPow63\)\) \{\s*return static_cast<int64_t>\(0x8000000000000000ULL\);/u);
});

test("S2f-5 模式调用的入口在入队之前取会话串并带给工作类", () => {
  const code = uia(winSources());
  const body = topFunction(code, "Napi::Value ElementPatternCallAsync(const Napi::CallbackInfo& info) {");
  order(body, "const std::string session = GhostGetRequestSession();", "std::move(pattern), session);", "worker->Queue();");
  // 快捷键的入口不取（官方 0x180039c50 里没有对 0x18005f010 的调用）。
  const accel = topFunction(code, "Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {");
  assert.equal(accel.includes("GhostGetRequestSession"), false, "invokeAcceleratorAsync 不该取会话串");
});

test("S2f-6 WriteElementValue：负码照样写；attempted 在分配成功之后；标志槽初值为 FALSE", () => {
  const code = uia(winSources());
  const body = topFunction(code, "bool WriteElementValue(IUIAutomationElement* el, const std::string& value_utf8,");
  assert.match(body, /BOOL read_only = FALSE;/u);
  assert.match(body, /if \(ro_hr >= 0 && read_only != FALSE\) \{/u);
  assert.equal(body.includes("FAILED(ro_hr)"), false, "只读判断里不该再有 FAILED(ro_hr)");
  order(body, "BSTR b = SysAllocString(wide.c_str());", "if (!b) {", "if (out_attempted) *out_attempted = true;", "const HRESULT set_hr = vp->SetValue(b);");
});

// —— 乙：两个工作类的线程体、护盾、回放入口、取会话串、门控函数 ——

test("S2f-7 护盾的构造函数接收取消标志，两层各在自己的锁里读一次", () => {
  const sources = winSources();
  const header = source(sources, "ax_win_shared.h");
  assert.match(header, /const std::atomic<bool>\* cancelled = nullptr\);/u);
  const ctor = topFunction(source(sources, "surface_menu_win.cc"), "ScopedBackgroundFocusShield::ScopedBackgroundFocusShield(HWND root_hwnd, bool force_disable_enable,");
  // 读标志的 lambda 只定义一次；两层各自在持锁之后、等 removing 之前判它。
  assert.equal(count(ctor, "cancelled->load("), 1, "构造函数里应当恰好定义一处读取消标志");
  assert.equal(count(ctor, "if (!cancel_set()) {"), 2, "两层各判一次");
  order(ctor, "root_hwnd_ = resolved;", "const auto cancel_set = [cancelled]() {", "std::unique_lock<std::mutex> lock(g_noactivate_shield_mutex);", "std::unique_lock<std::mutex> lock(g_disable_shield_mutex);");
  assert.match(ctor, /lock\(g_noactivate_shield_mutex\);\s*if \(!cancel_set\(\)\) \{\s*g_noactivate_shield_cv\.wait\(/u);
  assert.match(ctor, /lock\(g_disable_shield_mutex\);\s*if \(!cancel_set\(\)\) \{\s*g_disable_shield_cv\.wait\(/u);
});

test("S2f-8 命中测试线程体：取消标志只读一次并交给护盾；成功之后回放；模式用 GetCurrentPattern", () => {
  const code = uia(winSources());
  const body = method(code, "class HitTestInvokeWorker final : public SafeAsyncWorker {", "void ExecuteImpl() override {");
  assert.equal(count(body, "st->cancelled.load("), 1, "线程体里应当恰好读一次取消标志");
  assert.match(body, /ScopedBackgroundFocusShield shield\(st->is_menu \? nullptr : st->target_hwnd, false, true,\s*&st->cancelled\);/u);
  assert.equal(body.includes("GetCurrentPatternAs"), false, "最终的模式调用不该再用 GetCurrentPatternAs");
  order(body, "st->cancelled.load(", "ScopedBackgroundFocusShield shield(", "candidate->GetCurrentPattern(UIA_ExpandCollapsePatternId, &pattern)", "candidate->GetCurrentPattern(UIA_InvokePatternId, &pattern)", "candidate.Reset();", "if (invoked_ok) {", "ReplayAfterWorkerSuccess(st->x, st->y, static_cast<int32_t>(st->target_pid),", "st->target_hwnd != nullptr, st->session.c_str());");
  // 回退扫描的两遍循环里没有取消检查：循环之后、候选判空之前也没有多出来的。
  assert.equal(count(body, "cancelled"), 2, "线程体里 cancelled 只出现在那一处读取与传给护盾的那一处");
});

test("S2f-9 回放分派：会话串 → hwnd 或 pid → 类型 2", () => {
  const code = uia(winSources());
  const body = topFunction(code, "void ReplayAfterWorkerSuccess(double x, double y, int32_t pid, bool has_window,");
  order(body, "if (session_utf8 && session_utf8[0] != '\\0') {", "ReplayWorkerAction(x, y, pid, session_utf8);", "} else if (has_window || pid != 0) {", "ReplayWorkerAction(x, y, pid, nullptr);", "} else {", "ReplayWorkerTrackedMoveRipple(x, y);");
});

test("S2f-10 候选判定：闭区间、没有宽高判断、先探 Invoke 后探 ExpandCollapse、都用 GetCurrentPattern", () => {
  const code = uia(winSources());
  const contains = topFunction(code, "bool HitContainsPoint(IUIAutomationElement* el, POINT pt, int64_t* out_area) {");
  assert.match(contains, /if \(pt\.x < rect\.left \|\| pt\.x > rect\.right \|\| pt\.y < rect\.top \|\| pt\.y > rect\.bottom\) \{/u);
  assert.equal(contains.includes("w <= 0"), false, "不该先按宽高判否");
  const at = order(contains, "get_CurrentControlType", "get_CurrentBoundingRectangle", "pt.x < rect.left", "ElementSupportsExpandOrInvoke(el)", "*out_area = w * h");
  // 取到矩形的那一行之后到坐标判断之间不能再有任何提前否掉（官方 0x18002f4a0 的 js 之后直接就是四个 cmp）。
  const between = contains.slice(contains.indexOf("\n", at[1]), at[2]);
  assert.equal(/return false;|<=\s*0/u.test(between), false, `取矩形与坐标判断之间多出了判断：${between.trim()}`);
  const supports = topFunction(code, "bool ElementSupportsExpandOrInvoke(IUIAutomationElement* el) {");
  assert.equal(supports.includes("GetCurrentPatternAs"), false, "探测不该用 GetCurrentPatternAs");
  order(supports, "GetCurrentPattern(UIA_InvokePatternId, &pattern)", "GetCurrentPattern(UIA_ExpandCollapsePatternId, &pattern)");
  assert.equal(count(supports, "pattern->Release();"), 2, "探测到的两个指针都要 Release");
});

test("S2f-11 模式调用线程体：护盾带标志；成功之后在包围矩形的中心点回放，没有 hwnd 那一支", () => {
  const code = uia(winSources());
  const body = method(code, "class PatternCallWorker final : public SafeAsyncWorker {", "void ExecuteImpl() override {");
  assert.match(body, /ScopedBackgroundFocusShield shield\(root, false, true, &st->cancelled\);/u);
  order(body, "ScopedBackgroundFocusShield shield(", "st->code = UiaInvokeCode::kInvoked;", "get_CurrentBoundingRectangle(&rect)", "rect.right > rect.left", "rect.bottom > rect.top", "get_CurrentProcessId(&element_pid)", "static_cast<double>(rect.left + rect.right) * 0.5", "static_cast<double>(rect.top + rect.bottom) * 0.5", "ReplayAfterWorkerSuccess(cx, cy, static_cast<int32_t>(element_pid), false,");
});

test("S2f-12 回放端口有类型 2 的入口，命令类型是 kMoveTracked2", () => {
  const sources = winSources();
  const header = source(sources, "ax_win_shared.h");
  assert.match(header, /void \(\*tracked_move_ripple\)\(double x, double y\);/u);
  order(header, "void SetNativeInputReplay(const NativeInputReplay* replay) noexcept;", "void ReplayWorkerAction(double x, double y, int32_t pid, const char* session_utf8);", "void ReplayWorkerTrackedMoveRipple(double x, double y);");
  const hook = source(sources, "input_hook_win.cc");
  const ripple = topFunction(hook, "void ReplayWorkerTrackedMoveRipple(double x, double y) {");
  assert.match(ripple, /if \(replay && replay->tracked_move_ripple\) replay->tracked_move_ripple\(x, y\);/u);
  assert.match(topFunction(hook, "void ReplayWorkerAction(double x, double y, int32_t pid, const char* session_utf8) {"), /ReplayAction\(x, y, pid, 0u, session_utf8\);/u);
  const ghost = source(sources, "ghost_cursor_win.cc");
  const impl = topFunction(ghost, "void ReplayTrackedMoveRippleImpl(double x, double y) {");
  order(impl, "if (!IsOverlayEnabled()) return;", "EnsureGhostInit();", "ResolveSessionLocked(nullptr);", "cmd.type = CommandType::kMoveTracked2;", "EnqueueCommand(std::move(cmd));");
  assert.match(ghost, /const NativeInputReplay kNativeInputReplayTable\{\s*&ReplayTrackedMoveImpl,\s*&ReplayActionImpl,\s*&ReplayPostMessageImpl,\s*&ReplayTrackedMoveRippleImpl,\s*\};/u);
});

test("S2f-13 取会话串的函数在 Ghost 的状态锁里拷一份", () => {
  const sources = winSources();
  assert.match(source(sources, "ax_win_shared.h"), /^std::string GhostGetRequestSession\(\);/mu);
  const body = topFunction(source(sources, "ghost_cursor_win.cc"), "std::string GhostGetRequestSession() {");
  order(body, "std::lock_guard<std::mutex> lock(g_stateMutex);", "return g_requestSession;");
});

test("S2f-14 叠加层门控：环境变量的值转小写后比 1／true／no／auto／always", () => {
  const body = topFunction(source(winSources(), "ghost_cursor_win.cc"), "bool OverlayEnabledFromEnv() {");
  order(body, "std::tolower(", 'return val == "1" || val == "true" || val == "no" || val == "auto" || val == "always";');
  assert.equal(body.includes('"on"'), false, "on 不该算开");
});
