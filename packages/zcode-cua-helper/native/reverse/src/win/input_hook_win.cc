// input_hook_win.cc —— 全局输入注入、PostMessage 5 路投递与 windowsOperationScene

#include "ax_win_shared.h"

#include <cctype>
#include <cstdlib>
#include <map>
#include <thread>

namespace ax_win {

namespace {

std::optional<AxChord> ParseChord(const std::string& chord) {
  AxChord out;
  size_t i = 0;
  auto token = [&](std::string& t) {
    while (i < chord.size() && chord[i] == ' ') i++;
    size_t s = i;
    while (i < chord.size() && chord[i] != '+') i++;
    t = chord.substr(s, i - s);
    if (i < chord.size()) i++;
    return !t.empty();
  };
  std::string t;
  while (token(t)) {
    std::string lower = t;
    for (auto& c : lower) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    if (lower == "ctrl") {
      out.modifiers.push_back(VK_CONTROL);
    } else if (lower == "alt") {
      out.modifiers.push_back(VK_MENU);
    } else if (lower == "shift") {
      out.modifiers.push_back(VK_SHIFT);
    } else if (lower == "meta" || lower == "cmd" || lower == "win") {
      out.modifiers.push_back(VK_LWIN);
    } else {
      WORD vk = 0;
      if (lower.size() == 1) {
        SHORT s = VkKeyScanW(static_cast<WCHAR>(static_cast<unsigned char>(t[0])));
        if (s == -1) return std::nullopt;
        vk = static_cast<WORD>(s & 0xFF);
      } else if (lower == "enter" || lower == "return") {
        vk = VK_RETURN;
      } else if (lower == "tab") {
        vk = VK_TAB;
      } else if (lower == "escape" || lower == "esc") {
        vk = VK_ESCAPE;
      } else if (lower == "space") {
        vk = VK_SPACE;
      } else if (lower == "backspace") {
        vk = VK_BACK;
      } else if (lower == "delete" || lower == "del") {
        vk = VK_DELETE;
      } else if (lower == "insert") {
        vk = VK_INSERT;
      } else if (lower == "home") {
        vk = VK_HOME;
      } else if (lower == "end") {
        vk = VK_END;
      } else if (lower == "pageup" || lower == "prior") {
        vk = VK_PRIOR;
      } else if (lower == "pagedown" || lower == "next") {
        vk = VK_NEXT;
      } else if (lower == "up" || lower == "arrowup") {
        vk = VK_UP;
      } else if (lower == "down" || lower == "arrowdown") {
        vk = VK_DOWN;
      } else if (lower == "left" || lower == "arrowleft") {
        vk = VK_LEFT;
      } else if (lower == "right" || lower == "arrowright") {
        vk = VK_RIGHT;
      } else if (lower.size() >= 2 && lower[0] == 'f') {
        int fn = std::atoi(lower.c_str() + 1);
        if (fn < 1 || fn > 24) return std::nullopt;
        vk = static_cast<WORD>(VK_F1 + (fn - 1));
      } else {
        return std::nullopt;
      }
      out.keys.push_back(vk);
    }
  }
  return out;
}

void SendKeySequence(const AxChord& chord, bool down, bool up) {
  std::vector<INPUT> inputs;
  auto push_mods = [&](DWORD flag) {
    for (WORD vk : chord.modifiers) {
      INPUT in{};
      in.type = INPUT_KEYBOARD;
      in.ki.wVk = vk;
      in.ki.dwFlags = flag;
      inputs.push_back(in);
    }
  };
  auto push_keys = [&](DWORD flag) {
    for (WORD vk : chord.keys) {
      INPUT in{};
      in.type = INPUT_KEYBOARD;
      in.ki.wVk = vk;
      in.ki.dwFlags = flag;
      inputs.push_back(in);
    }
  };
  if (down) {
    push_mods(0);
    push_keys(0);
  }
  if (up) {
    push_keys(KEYEVENTF_KEYUP);
    push_mods(KEYEVENTF_KEYUP);
  }
  if (!inputs.empty()) {
    (void)SendTaggedInput(static_cast<UINT>(inputs.size()), inputs.data());
  }
}

DWORD ButtonFlag(const std::string& button, bool down) {
  if (button == "left") return down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;
  if (button == "right") return down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
  if (button == "middle") return down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
  return 0;
}

BOOL AbsoluteMove(double x, double y) {
  return SetTaggedCursorPos(static_cast<int>(x), static_cast<int>(y));
}

Napi::Object PmError(Napi::Env env, const char* err) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("error", Napi::String::New(env, err));
  return obj;
}

Napi::Object PmOk(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  return obj;
}

bool PmValidWindow(const Napi::CallbackInfo& info, size_t idx, HWND* out) {
  if (idx >= info.Length() || !IsFiniteInt(info[idx])) {
    *out = nullptr;
    return false;
  }
  double raw = info[idx].As<Napi::Number>().DoubleValue();
  HWND h = reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<int64_t>(raw)));
  *out = (h && IsWindow(h)) ? h : nullptr;
  return h != nullptr;
}

HWND FocusedChildTarget(HWND root) {
  DWORD tid = GetWindowThreadProcessId(root, nullptr);
  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  if (!GetGUIThreadInfo(tid, &gti) || !gti.hwndFocus) return nullptr;
  HWND f = gti.hwndFocus;
  if (f == root || GetAncestor(f, GA_ROOT) == root) return f;
  return root;
}

HWND ChildAtScreenPoint(HWND root, POINT screenPt, POINT* outClientPt) {
  HWND cur = root;
  for (int depth = 0; depth < 16; depth++) {
    POINT cpt = screenPt;
    ScreenToClient(cur, &cpt);
    HWND child = ChildWindowFromPointEx(
        cur, cpt, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
    if (!child || child == cur) {
      if (outClientPt) *outClientPt = cpt;
      return cur;
    }
    cur = child;
  }
  POINT cpt = screenPt;
  ScreenToClient(cur, &cpt);
  if (outClientPt) *outClientPt = cpt;
  return cur;
}

Napi::Object SceneWindowEntry(Napi::Env env, HWND hwnd) {
  DWORD pid = 0;
  DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
  HWND root = GetAncestor(hwnd, GA_ROOT);
  HWND owner = GetWindow(hwnd, GW_OWNER);
  std::wstring img = QueryProcessImagePath(pid);
  RECT r{};
  GetWindowRect(hwnd, &r);

  auto obj = Napi::Object::New(env);
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
  obj.Set("tid", Napi::Number::New(env, static_cast<double>(tid)));
  obj.Set("root_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(root ? root : hwnd))));
  obj.Set("owner_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(owner))));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(img)));
  obj.Set("window_generation", Napi::Number::New(env, QueryWindowGeneration(hwnd)));
  obj.Set("visible", Napi::Boolean::New(env, IsWindowVisible(hwnd) != FALSE));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  obj.Set("process_start_time", Napi::String::New(env, QueryProcessStartTime(pid)));
  obj.Set("decorative", Napi::Boolean::New(env, false));
  return obj;
}

}  // namespace

// ============================================================================
// 活跃 HoldKey 登记（W11：env 清理钩子据此释放按住键；W15 升级为可取消的按住追踪）
// ============================================================================

uint64_t RegisterHeldChord(const AxChord& chord) {
  const uint64_t id = g_held_chord_seq.fetch_add(1, std::memory_order_acq_rel) + 1;
  std::lock_guard<std::mutex> lock(g_held_chords_mutex);
  g_held_chords[id] = chord;
  return id;
}

void ReleaseHeldChord(uint64_t hold_id) {
  // 仅当登记仍在时才发送 KEYUP：清理钩子已代为释放的按住不得重复释放。
  AxChord chord;
  {
    std::lock_guard<std::mutex> lock(g_held_chords_mutex);
    const auto it = g_held_chords.find(hold_id);
    if (it == g_held_chords.end()) return;
    chord = it->second;
    g_held_chords.erase(it);
  }
  SendKeySequence(chord, false, true);
}

void ShutdownInputHolds() {
  std::map<uint64_t, AxChord> pending;
  {
    std::lock_guard<std::mutex> lock(g_held_chords_mutex);
    pending.swap(g_held_chords);
  }
  for (const auto& entry : pending) {
    SendKeySequence(entry.second, false, true);
  }
}

// ============================================================================
// 全局鼠标 / 键盘 / 焦点策略导出
// ============================================================================

Napi::Value MoveTo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsFiniteNum(info[0]) || !IsFiniteNum(info[1])) {
    return TypeErrorThrow(env, "moveTo(x, y) expects two finite numbers");
  }
  (void)AbsoluteMove(info[0].As<Napi::Number>().DoubleValue(),
                     info[1].As<Napi::Number>().DoubleValue());
  return Napi::Boolean::New(env, true);
}

Napi::Value MouseDown(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "mouseDown(button) expects a button string");
  }
  DWORD flag = ButtonFlag(info[0].As<Napi::String>().Utf8Value(), true);
  if (!flag) return Napi::Boolean::New(env, false);
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = flag;
  (void)SendTaggedInput(1, &in);
  return Napi::Boolean::New(env, true);
}

Napi::Value MouseUp(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "mouseUp(button) expects a button string");
  }
  DWORD flag = ButtonFlag(info[0].As<Napi::String>().Utf8Value(), false);
  if (!flag) return Napi::Boolean::New(env, false);
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = flag;
  (void)SendTaggedInput(1, &in);
  return Napi::Boolean::New(env, true);
}

Napi::Value Drag(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  bool shape = info.Length() >= 5 && IsFiniteNum(info[0]) && IsFiniteNum(info[1]) &&
               IsFiniteNum(info[2]) && IsFiniteNum(info[3]) && IsStr(info[4]);
  if (!shape) {
    return TypeErrorThrow(env,
                          "drag(fromX, fromY, toX, toY, button) expects four numbers and a button");
  }
  std::string btn = info[4].As<Napi::String>().Utf8Value();
  DWORD down = ButtonFlag(btn, true);
  DWORD up = ButtonFlag(btn, false);
  if (!down) return Napi::Boolean::New(env, false);
  double fx = info[0].As<Napi::Number>().DoubleValue();
  double fy = info[1].As<Napi::Number>().DoubleValue();
  double tx = info[2].As<Napi::Number>().DoubleValue();
  double ty = info[3].As<Napi::Number>().DoubleValue();
  (void)AbsoluteMove(fx, fy);
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.dwFlags = down;
  (void)SendTaggedInput(1, &in);
  for (int step = 1; step <= 10; step++) {
    (void)AbsoluteMove(fx + (tx - fx) * step / 10.0, fy + (ty - fy) * step / 10.0);
    Sleep(8);
  }
  in.mi.dwFlags = up;
  (void)SendTaggedInput(1, &in);
  return Napi::Boolean::New(env, true);
}

Napi::Value ScrollAt(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  bool shape = info.Length() >= 4 && IsFiniteNum(info[0]) && IsFiniteNum(info[1]) &&
               IsFiniteNum(info[2]) && IsStr(info[3]);
  if (!shape) {
    return TypeErrorThrow(
        env, "scrollAt(x, y, delta, direction) expects three numbers and a direction");
  }
  std::string dir = info[3].As<Napi::String>().Utf8Value();
  double delta = info[2].As<Napi::Number>().DoubleValue();
  if (delta <= 0.0) return Napi::Boolean::New(env, false);
  DWORD flag = 0;
  LONG wheelData = 0;
  LONG mag = static_cast<LONG>(std::llround(delta * WHEEL_DELTA));
  if (mag <= 0) mag = WHEEL_DELTA;
  if (dir == "up") {
    flag = MOUSEEVENTF_WHEEL;
    wheelData = mag;
  } else if (dir == "down") {
    flag = MOUSEEVENTF_WHEEL;
    wheelData = -mag;
  } else if (dir == "right") {
    flag = MOUSEEVENTF_HWHEEL;
    wheelData = mag;
  } else if (dir == "left") {
    flag = MOUSEEVENTF_HWHEEL;
    wheelData = -mag;
  } else {
    return Napi::Boolean::New(env, false);
  }
  (void)AbsoluteMove(info[0].As<Napi::Number>().DoubleValue(),
                     info[1].As<Napi::Number>().DoubleValue());
  INPUT in{};
  in.type = INPUT_MOUSE;
  in.mi.mouseData = static_cast<DWORD>(wheelData);
  in.mi.dwFlags = flag;
  UINT sent = SendTaggedInput(1, &in);
  return Napi::Boolean::New(env, sent == 1);
}

Napi::Value ClickAtPoint(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  bool shape = info.Length() >= 4 && IsFiniteNum(info[0]) && IsFiniteNum(info[1]) &&
               IsStr(info[2]) && IsNum(info[3]);
  if (!shape) {
    return TypeErrorThrow(
        env,
        "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button "
        "string, a click count, and an optional modifiers chord");
  }
  std::string button = info[2].As<Napi::String>().Utf8Value();
  DWORD down = ButtonFlag(button, true);
  DWORD up = ButtonFlag(button, false);
  if (!down) return Napi::Boolean::New(env, false);
  int clicks = info[3].As<Napi::Number>().Int32Value();
  if (clicks < 1) return Napi::Boolean::New(env, false);
  if (info.Length() >= 5 && !info[4].IsString() && !info[4].IsNull() && !info[4].IsUndefined()) {
    return Napi::Boolean::New(env, false);
  }
  std::optional<AxChord> mods;
  if (info.Length() >= 5 && info[4].IsString()) {
    mods = ParseChord(info[4].As<Napi::String>().Utf8Value());
    if (!mods || (mods->keys.empty() && mods->modifiers.empty())) {
      return Napi::Boolean::New(env, false);
    }
  }
  (void)AbsoluteMove(info[0].As<Napi::Number>().DoubleValue(),
                     info[1].As<Napi::Number>().DoubleValue());
  if (mods) SendKeySequence(*mods, true, false);
  for (int i = 0; i < clicks; i++) {
    INPUT in{};
    in.type = INPUT_MOUSE;
    in.mi.dwFlags = down;
    (void)SendTaggedInput(1, &in);
    in.mi.dwFlags = up;
    (void)SendTaggedInput(1, &in);
  }
  if (mods) SendKeySequence(*mods, false, true);
  return Napi::Boolean::New(env, true);
}

Napi::Value ClickAtPointAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) ||
      !IsNum(info[3]) ||
      (info.Length() >= 5 && !(info[4].IsString() || info[4].IsNull() || info[4].IsUndefined()))) {
    return TypeErrorThrow(env,
                          "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, "
                          "a button string, a click count, and an optional modifiers chord");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  LONG x = static_cast<LONG>(info[0].As<Napi::Number>().Int32Value());
  LONG y = static_cast<LONG>(info[1].As<Napi::Number>().Int32Value());
  std::string button = info[2].As<Napi::String>().Utf8Value();
  int clicks = info[3].As<Napi::Number>().Int32Value();
  DWORD downFlag = button == "right" ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN;
  DWORD upFlag = button == "right" ? MOUSEEVENTF_RIGHTUP : MOUSEEVENTF_LEFTUP;
  auto sendAt = [&](DWORD flags) {
    INPUT in{};
    in.type = INPUT_MOUSE;
    int cx = GetSystemMetrics(SM_CXSCREEN);
    int cy = GetSystemMetrics(SM_CYSCREEN);
    in.mi.dx = x * (cx > 0 ? 65535 / cx : 1);
    in.mi.dy = y * (cy > 0 ? 65535 / cy : 1);
    in.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE | flags;
    (void)SendTaggedInput(1, &in);
  };
  sendAt(0);
  for (int i = 0; i < (clicks > 0 ? clicks : 1); i++) {
    sendAt(downFlag);
    sendAt(upFlag);
  }
  bool ok = true;
  if (info.Length() >= 7 && IsNum(info[6])) {
    HWND expected = reinterpret_cast<HWND>(
        static_cast<uintptr_t>(static_cast<int64_t>(info[6].As<Napi::Number>().DoubleValue())));
    HWND fgRoot = GetAncestor(GetForegroundWindow(), GA_ROOT);
    ok = expected && fgRoot == expected;
  }
  deferred.Resolve(Napi::Boolean::New(env, ok));
  return deferred.Promise();
}

Napi::Value TypeTextGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "typeTextGlobal(text) expects a string");
  }
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  if (text.empty()) return Napi::Boolean::New(env, false);
  for (wchar_t c : text) {
    INPUT down{};
    down.type = INPUT_KEYBOARD;
    down.ki.wScan = c;
    down.ki.dwFlags = KEYEVENTF_UNICODE;
    INPUT up = down;
    up.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
    (void)SendTaggedInput(1, &down);
    (void)SendTaggedInput(1, &up);
    Sleep(8);
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value TypeTextGlobalAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "typeTextGlobalAsync(text) expects a string");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  int sent = 0;
  std::vector<INPUT> inputs;
  inputs.reserve(text.size() * 2);
  for (wchar_t ch : text) {
    INPUT in{};
    in.type = INPUT_KEYBOARD;
    in.ki.wScan = ch;
    in.ki.dwFlags = KEYEVENTF_UNICODE;
    inputs.push_back(in);
    INPUT up = in;
    up.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
    inputs.push_back(up);
  }
  if (!inputs.empty()) {
    sent = static_cast<int>(
        SendTaggedInput(static_cast<UINT>(inputs.size()), inputs.data()) / 2);
  }
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, sent == static_cast<int>(text.size())));
  result.Set("sent", Napi::Number::New(env, static_cast<double>(sent)));
  result.Set("total", Napi::Number::New(env, static_cast<double>(text.size())));
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value PressKeyGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "pressKeyGlobal(text) expects a key chord string");
  }
  auto chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  if (!chord || (chord->keys.empty() && chord->modifiers.empty())) {
    return Napi::Boolean::New(env, false);
  }
  SendKeySequence(*chord, true, true);
  return Napi::Boolean::New(env, true);
}

Napi::Value KeyDownGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "keyDownGlobal(text) expects a key chord string");
  }
  auto chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  if (!chord || (chord->keys.empty() && chord->modifiers.empty())) {
    return Napi::Boolean::New(env, false);
  }
  SendKeySequence(*chord, true, false);
  return Napi::Boolean::New(env, true);
}

Napi::Value KeyUpGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "keyUpGlobal(text) expects a key chord string");
  }
  auto chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  if (!chord || (chord->keys.empty() && chord->modifiers.empty())) {
    return Napi::Boolean::New(env, false);
  }
  SendKeySequence(*chord, false, true);
  return Napi::Boolean::New(env, true);
}

Napi::Value HoldKeyGlobal(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env,
                          "holdKeyGlobal(text, durationMs) expects a key chord and a duration");
  }
  auto chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  if (!chord || (chord->keys.empty() && chord->modifiers.empty())) {
    return Napi::Boolean::New(env, false);
  }
  double dur = info[1].As<Napi::Number>().DoubleValue();
  if (dur < 0.0 || !std::isfinite(dur)) return Napi::Boolean::New(env, false);
  SendKeySequence(*chord, true, false);
  Sleep(static_cast<DWORD>(dur));
  SendKeySequence(*chord, false, true);
  return Napi::Boolean::New(env, true);
}

Napi::Value HoldKeyGlobalAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(
        env, "holdKeyGlobalAsync(text, durationMs) expects a key chord and a duration");
  }
  auto chord = ParseChord(info[0].As<Napi::String>().Utf8Value());
  if (!chord || (chord->keys.empty() && chord->modifiers.empty())) {
    return Napi::Boolean::New(env, false);
  }
  double dur = info[1].As<Napi::Number>().DoubleValue();
  if (dur < 0.0 || !std::isfinite(dur)) return Napi::Boolean::New(env, false);
  // W11：按住期间登记和弦，env 清理钩子（ShutdownInputHolds）可代为释放，防止宿主退出后卡键。
  const uint64_t hold_id = RegisterHeldChord(*chord);
  SendKeySequence(*chord, true, false);
  uint32_t ms = static_cast<uint32_t>(dur);
  std::thread([ms, hold_id]() {
    Sleep(ms);
    ReleaseHeldChord(hold_id);
  }).detach();
  return Napi::Boolean::New(env, true);
}

Napi::Value PreventActivation(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  g_prevent_activation = true;
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value ReenableActivation(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  g_prevent_activation = false;
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value IsFocusStealPrevented(const Napi::CallbackInfo& info) {
  std::lock_guard<std::mutex> lock(g_focus_mutex);
  (void)g_prevent_activation;
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value CancelPendingInputHolds(const Napi::CallbackInfo& info) {
  // 对齐官方 cancelPendingInputHolds (0x180046650)：0x1800466a9 置位 WGC 取消标志 0x1800c6077
  // （全 .text 唯一写入点；Win11 Session 1 实测调用后 isScreenCaptureSupported/screenCaptureStatus
  // 立即从 true/"granted" 翻转为 false/"unknown"，不依赖实参个数）。此处仅接线至 W12 独立取消入口，
  // 不污染 g_shutting_down；W15 落地完整 cancelPendingInputHolds 时须继续保留该调用。
  ax_win::CancelWgcCapture();
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value CancelInputHoldsForSession(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), info.Length() > 0);
}

Napi::Value HasActiveInputHolds(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), false);
}

// ============================================================================
// PostMessage 5 路后台投递导出
// ============================================================================

Napi::Value PostMessageScrollAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) ||
      !IsNum(info[3])) {
    return TypeErrorThrow(env,
                          "postMessageScrollAsync(windowId, pid, direction, amount) expects "
                          "numbers, a direction string, and an amount");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  std::string dir = info[2].As<Napi::String>().Utf8Value();
  UINT msg = WM_VSCROLL;
  WPARAM wp = SB_LINEDOWN;
  if (dir == "down") {
    msg = WM_VSCROLL;
    wp = SB_LINEDOWN;
  } else if (dir == "up") {
    msg = WM_VSCROLL;
    wp = SB_LINEUP;
  } else if (dir == "left") {
    msg = WM_HSCROLL;
    wp = SB_LINELEFT;
  } else if (dir == "right") {
    msg = WM_HSCROLL;
    wp = SB_LINERIGHT;
  } else {
    deferred.Resolve(PmError(env, "invalid_direction"));
    return deferred.Promise();
  }
  HWND target = FocusedChildTarget(hwnd);
  if (!target) target = hwnd;
  int amount = info[3].As<Napi::Number>().Int32Value();
  for (int i = 0; i < (amount > 0 ? amount : 1); i++) PostMessageW(target, msg, wp, 0);
  deferred.Resolve(PmOk(env));
  return deferred.Promise();
}

Napi::Value PostMessageKeyAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  HWND target = FocusedChildTarget(hwnd);
  if (!target) {
    deferred.Resolve(PmError(env, "focus_missing"));
    return deferred.Promise();
  }
  std::string chord = info[2].As<Napi::String>().Utf8Value();
  std::string low;
  low.reserve(chord.size());
  for (unsigned char ch : chord) low.push_back(static_cast<char>(std::tolower(ch)));
  size_t plus = low.rfind('+');
  std::string key = (plus != std::string::npos) ? low.substr(plus + 1) : low;
  UINT vk = 0;
  if (key.size() == 1 && std::isalnum(static_cast<unsigned char>(key[0]))) {
    vk = static_cast<UINT>(std::toupper(static_cast<unsigned char>(key[0])));
  } else if (key == "enter" || key == "return") {
    vk = VK_RETURN;
  } else if (key == "tab") {
    vk = VK_TAB;
  } else if (key == "escape" || key == "esc") {
    vk = VK_ESCAPE;
  } else if (key == "space") {
    vk = VK_SPACE;
  } else if (key == "backspace") {
    vk = VK_BACK;
  } else if (key == "delete" || key == "del") {
    vk = VK_DELETE;
  } else if (key == "insert") {
    vk = VK_INSERT;
  } else if (key == "home") {
    vk = VK_HOME;
  } else if (key == "end") {
    vk = VK_END;
  } else if (key == "pageup") {
    vk = VK_PRIOR;
  } else if (key == "pagedown") {
    vk = VK_NEXT;
  } else if (key == "up" || key == "arrowup") {
    vk = VK_UP;
  } else if (key == "down" || key == "arrowdown") {
    vk = VK_DOWN;
  } else if (key == "left" || key == "arrowleft") {
    vk = VK_LEFT;
  } else if (key == "right" || key == "arrowright") {
    vk = VK_RIGHT;
  } else if (key.size() >= 2 && key[0] == 'f') {
    int fn = std::atoi(key.c_str() + 1);
    if (fn >= 1 && fn <= 24) vk = static_cast<UINT>(VK_F1 + (fn - 1));
  }
  if (!vk) {
    deferred.Resolve(PmError(env, "invalid_key"));
    return deferred.Promise();
  }
  UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  LPARAM lpDown = 1 | (static_cast<LPARAM>(scan) << 16);
  LPARAM lpUp = 1 | (static_cast<LPARAM>(scan) << 16) | (static_cast<LPARAM>(1) << 30) |
                (static_cast<LPARAM>(1) << 31);
  // W9b 实证：仅发 WM_KEYDOWN + WM_KEYUP，禁止补发 WM_CHAR 避免 Notepad Edit Enter 双换行。
  PostMessageW(target, WM_KEYDOWN, vk, lpDown);
  PostMessageW(target, WM_KEYUP, vk, lpUp);
  deferred.Resolve(PmOk(env));
  return deferred.Promise();
}

Napi::Value PostMessageCharAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageCharAsync(windowId, pid, text, elementRef?) expects "
                          "numbers and strings");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  HWND target = FocusedChildTarget(hwnd);
  if (!target) {
    deferred.Resolve(PmError(env, "focus_missing"));
    return deferred.Promise();
  }
  std::wstring text = Widen(info[2].As<Napi::String>().Utf8Value());
  for (wchar_t ch : text) PostMessageW(target, WM_CHAR, static_cast<WPARAM>(ch), 1);
  deferred.Resolve(PmOk(env));
  return deferred.Promise();
}

Napi::Value PostMessageClickAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3]) || !IsStr(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects "
                          "numbers, a button string, and a click count");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  LONG x = static_cast<LONG>(info[2].As<Napi::Number>().Int32Value());
  LONG y = static_cast<LONG>(info[3].As<Napi::Number>().Int32Value());
  std::string button = info[4].As<Napi::String>().Utf8Value();
  int clicks = info[5].As<Napi::Number>().Int32Value();
  UINT down = button == "right" ? WM_RBUTTONDOWN : WM_LBUTTONDOWN;
  UINT up = button == "right" ? WM_RBUTTONUP : WM_LBUTTONUP;
  POINT p{};
  HWND target = ChildAtScreenPoint(hwnd, POINT{x, y}, &p);
  LPARAM lp = MAKELPARAM(p.x, p.y);
  WPARAM downW = button == "right" ? MK_RBUTTON : MK_LBUTTON;
  for (int i = 0; i < (clicks > 0 ? clicks : 1); i++) {
    PostMessageW(target, down, downW, lp);
    PostMessageW(target, up, 0, lp);
  }
  deferred.Resolve(PmOk(env));
  return deferred.Promise();
}

Napi::Value PostMessageDragAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3]) || !IsNum(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects "
                          "numbers");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  POINT from{static_cast<LONG>(info[2].As<Napi::Number>().Int32Value()),
             static_cast<LONG>(info[3].As<Napi::Number>().Int32Value())};
  POINT to{static_cast<LONG>(info[4].As<Napi::Number>().Int32Value()),
           static_cast<LONG>(info[5].As<Napi::Number>().Int32Value())};
  POINT cFrom{};
  HWND target = ChildAtScreenPoint(hwnd, from, &cFrom);
  POINT cTo = to;
  ScreenToClient(target, &cTo);
  PostMessageW(target, WM_MOUSEMOVE, MK_LBUTTON, MAKELPARAM(cFrom.x, cFrom.y));
  PostMessageW(target, WM_LBUTTONDOWN, MK_LBUTTON, MAKELPARAM(cFrom.x, cFrom.y));
  constexpr int steps = 8;
  for (int i = 1; i <= steps; i++) {
    LONG x = cFrom.x + (cTo.x - cFrom.x) * i / steps;
    LONG y = cFrom.y + (cTo.y - cFrom.y) * i / steps;
    PostMessageW(target, WM_MOUSEMOVE, MK_LBUTTON, MAKELPARAM(x, y));
  }
  PostMessageW(target, WM_LBUTTONUP, 0, MAKELPARAM(cTo.x, cTo.y));
  deferred.Resolve(PmOk(env));
  return deferred.Promise();
}

// ============================================================================
// windowsOperationScene 导出
// ============================================================================

Napi::Value WindowsOperationScene(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) return env.Null();
  HWND root = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue())));
  HWND host = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[1].As<Napi::Number>().DoubleValue())));
  if (!root || !IsWindow(root) || !host || !IsWindow(host)) return env.Null();

  DWORD rootPid = 0;
  GetWindowThreadProcessId(root, &rootPid);

  auto r = Napi::Object::New(env);
  r.Set("root", SceneWindowEntry(env, root));
  r.Set("host", SceneWindowEntry(env, host));
  r.Set("producer_id", Napi::String::New(env, GetProducerId()));
  r.Set("monitor_ready", Napi::Boolean::New(env, true));
  r.Set("mutation_sequence", Napi::Number::New(env, 0));
  r.Set("external_input_sequence", Napi::Number::New(env, 0));

  auto imc = Napi::Object::New(env);
  imc.Set("own", Napi::Number::New(env, 0));
  imc.Set("other_injected", Napi::Number::New(env, 0));
  imc.Set("unmarked", Napi::Number::New(env, 0));
  imc.Set("truncated_tag", Napi::Number::New(env, 0));
  r.Set("input_monitor_counters", imc);

  auto mkInput = [&]() {
    auto in = Napi::Object::New(env);
    in.Set("active", Napi::Number::New(env, 0));
    in.Set("focus", Napi::Number::New(env, 0));
    in.Set("capture", Napi::Number::New(env, 0));
    in.Set("menu_owner", Napi::Number::New(env, 0));
    return in;
  };
  r.Set("input", mkInput());
  r.Set("root_input", mkInput());
  r.Set("input_roots", Napi::Object::New(env));

  struct WinCtx {
    DWORD pid;
    std::vector<HWND> hits;
  } wctx{rootPid, {}};

  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<WinCtx*>(lp);
        DWORD pid = 0;
        GetWindowThreadProcessId(hwnd, &pid);
        if (pid == c->pid) c->hits.push_back(hwnd);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&wctx));

  auto windows = Napi::Array::New(env, wctx.hits.size());
  for (size_t i = 0; i < wctx.hits.size(); i++) {
    windows.Set(static_cast<uint32_t>(i), SceneWindowEntry(env, wctx.hits[i]));
  }
  r.Set("windows", windows);
  return r;
}

}  // namespace ax_win
