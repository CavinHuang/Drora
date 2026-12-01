// ax_win_module.cc —— 模块初始化、97 个 N-API 导出注册表与基础系统探针

#include "ax_win_shared.h"

#include <cwchar>

namespace ax_win {

Napi::Value IsTrusted(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value ProbeAccessibility(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("axError", env.Null());
  return obj;
}

Napi::Value IsInteractiveSession(const Napi::CallbackInfo& info) {
  HDESK desk = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
  if (!desk) return Napi::Boolean::New(info.Env(), false);
  CloseDesktop(desk);
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value StartupError(const Napi::CallbackInfo& info) {
  return info.Env().Null();
}

Napi::Value IsTargetElevated(const Napi::CallbackInfo& info) {
  // 原版矩阵实测：无参数校验，无效输入或不可达 pid → false
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Boolean::New(env, false);
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE,
                             static_cast<DWORD>(info[0].As<Napi::Number>().Int32Value())));
  if (!h) return Napi::Boolean::New(env, false);
  HANDLE token = nullptr;
  BOOL elevated = FALSE;
  if (OpenProcessToken(h.Get(), TOKEN_QUERY, &token)) {
    TOKEN_ELEVATION te{};
    DWORD ret = 0;
    if (GetTokenInformation(token, TokenElevation, &te, sizeof(te), &ret)) {
      elevated = te.TokenIsElevated;
    }
    CloseHandle(token);
  }
  return Napi::Boolean::New(env, elevated != FALSE);
}

Napi::Value Displays(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  struct Ctx {
    Napi::Env env;
    Napi::Array arr;
  } ctx{env, Napi::Array::New(env, 0)};

  EnumDisplayMonitors(
      nullptr, nullptr,
      [](HMONITOR mon, HDC dc, LPRECT rect, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(lp);
        MONITORINFOEXW mi{};
        mi.cbSize = sizeof(mi);
        GetMonitorInfoW(mon, &mi);
        // DPI：动态加载 Shcore.dll!GetDpiForMonitor（严禁静态链接 shcore.lib）；
        // 不可用时回退回调 DC 的 LOGPIXELSX 或 96。
        UINT dpi_x = 0;
        UINT dpi_y = 96;
        if (FAILED(DynamicGetDpiForMonitor(mon, 0 /* MDT_EFFECTIVE_DPI */, &dpi_x, &dpi_y))) {
          dpi_x = 0;
        }
        if (!dpi_x) dpi_x = dc ? static_cast<UINT>(GetDeviceCaps(dc, LOGPIXELSX)) : 96u;
        auto obj = Napi::Object::New(c->env);
        obj.Set("id", Napi::Number::New(c->env, static_cast<double>(reinterpret_cast<uintptr_t>(mon))));
        obj.Set("bounds", BoundsArray(c->env, rect->left, rect->top, rect->right - rect->left,
                                      rect->bottom - rect->top));
        obj.Set("main", Napi::Boolean::New(c->env, (mi.dwFlags & MONITORINFOF_PRIMARY) != 0));
        obj.Set("scale_factor", Napi::Number::New(c->env, static_cast<double>(dpi_x) / 96.0));
        c->arr.Set(c->arr.Length(), obj);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));
  return ctx.arr;
}

Napi::Value CursorPoint(const Napi::CallbackInfo& info) {
  POINT p{};
  GetCursorPos(&p);
  Napi::Env env = info.Env();
  auto obj = Napi::Object::New(env);
  obj.Set("x", Napi::Number::New(env, static_cast<double>(p.x)));
  obj.Set("y", Napi::Number::New(env, static_cast<double>(p.y)));
  return obj;
}

Napi::Value DpiAwarenessInfo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto obj = Napi::Object::New(env);
  DPI_AWARENESS_CONTEXT ctx = GetThreadDpiAwarenessContext();
  obj.Set("awareness",
          Napi::Number::New(env, static_cast<double>(GetAwarenessFromDpiAwarenessContext(ctx))));
  obj.Set("per_monitor_v2",
          Napi::Boolean::New(
              env, AreDpiAwarenessContextsEqual(ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != 0));
  const char* scope = g_dpi_awareness_scope.load(std::memory_order_acquire);
  obj.Set("scope", Napi::String::New(env, scope ? scope : "none"));
  return obj;
}

Napi::Value ProcessExecutablePath(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();
  double raw = info[0].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(raw) || raw <= 0.0 || raw > 4294967295.0) return env.Null();
  std::wstring path = QueryProcessImagePath(static_cast<DWORD>(raw));
  if (path.empty()) return env.Null();
  return Napi::String::New(env, Narrow(path));
}

Napi::Value ListApplications(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto windows = EnumTopWindows(false);
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);
  auto arr = Napi::Array::New(env, windows.size());
  for (size_t i = 0; i < windows.size(); i++) {
    arr.Set(static_cast<uint32_t>(i), AppEntryToJs(env, windows[i], windows[i].pid == fg_pid));
  }
  return arr;
}

Napi::Value ListWindows(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Array::New(env, 0);
  double raw = info[0].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(raw) || raw <= 0.0 || raw > 4294967295.0) return Napi::Array::New(env, 0);
  DWORD wantPid = static_cast<DWORD>(raw);
  struct Ctx {
    DWORD pid;
    std::vector<HWND> hwnds;
  } ctx{wantPid, {}};

  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(lp);
        if (!IsWindowVisible(hwnd)) return TRUE;
        DWORD wpid = 0;
        GetWindowThreadProcessId(hwnd, &wpid);
        if (wpid != c->pid) return TRUE;
        LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if ((ex & WS_EX_TOOLWINDOW) != 0) return TRUE;
        if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;
        c->hwnds.push_back(hwnd);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));

  HWND fg = GetForegroundWindow();
  auto arr = Napi::Array::New(env, ctx.hwnds.size());
  for (size_t i = 0; i < ctx.hwnds.size(); i++) {
    HWND h = ctx.hwnds[i];
    wchar_t titleBuf[512]{};
    GetWindowTextW(h, titleBuf, 512);
    RECT r = GetExtendedWindowRect(h);
    int cloaked = 0;
    (void)DynamicDwmGetWindowAttribute(h, kDwmwaCloaked, &cloaked, sizeof(cloaked));
    auto obj = Napi::Object::New(env);
    obj.Set("index", Napi::Number::New(env, static_cast<double>(i)));
    obj.Set("title", Napi::String::New(env, Narrow(titleBuf)));
    obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
    obj.Set("window_id", Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(h))));
    obj.Set("main", Napi::Boolean::New(env, i == 0));
    obj.Set("focused", Napi::Boolean::New(env, h == fg));
    obj.Set("cloaked", Napi::Boolean::New(env, cloaked != 0));
    obj.Set("minimized", Napi::Boolean::New(env, IsIconic(h) != FALSE));
    arr.Set(static_cast<uint32_t>(i), obj);
  }
  return arr;
}

Napi::Value ApplicationInfo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "applicationInfo(pid) expects a number");
  }
  DWORD pid = static_cast<DWORD>(info[0].As<Napi::Number>().Int32Value());
  auto windows = EnumTopWindows(false);
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);
  for (auto& w : windows) {
    if (w.pid == pid) return AppEntryToJs(env, w, pid == fg_pid);
  }
  return env.Null();
}

Napi::Value ApplicationInfoByAumid(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "applicationInfoByAumid(aumid) expects a string");
  }
  std::wstring want = Widen(info[0].As<Napi::String>().Utf8Value());
  if (want.empty()) return env.Null();
  auto windows = EnumTopWindows(false);
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);
  for (auto& w : windows) {
    if (!w.aumid.empty() && _wcsicmp(w.aumid.c_str(), want.c_str()) == 0) {
      return AppEntryToJs(env, w, w.pid == fg_pid);
    }
  }
  return env.Null();
}

}  // namespace ax_win

// ============================================================================
// N-API 模块入口与 97 个导出注册表
// ============================================================================

static Napi::Object InitModule(Napi::Env env, Napi::Object exports) {
  // 模块注册时切至 Per-Monitor V2 DPI，避免 EnumDisplayMonitors / GetCursorPos 虚拟化缩放。
  if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
    ax_win::g_dpi_awareness_scope.store("process", std::memory_order_release);
  } else if (ax_win::DynamicSetThreadDpiAwarenessContext(
                 DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != nullptr) {
    ax_win::g_dpi_awareness_scope.store("thread", std::memory_order_release);
  } else {
    ax_win::g_dpi_awareness_scope.store("none", std::memory_order_release);
  }

  auto reg = [&exports, env](const char* name, Napi::Function::Callback cb) {
    exports.Set(name, Napi::Function::New(env, cb, name));
  };

  reg("activateApplication", ax_win::ActivateApplication);
  reg("activateApplicationByAumid", ax_win::ActivateApplicationByAumid);
  reg("activateWindow", ax_win::ActivateWindow);
  reg("applicationIconPngAsync", ax_win::ApplicationIconPngAsync);
  reg("applicationInfo", ax_win::ApplicationInfo);
  reg("applicationInfoByAumid", ax_win::ApplicationInfoByAumid);
  reg("cancelInputHoldsForSession", ax_win::CancelInputHoldsForSession);
  reg("cancelPendingInputHolds", ax_win::CancelPendingInputHolds);
  reg("captureApp", ax_win::CaptureApp);
  reg("captureMonitorPngAsync", ax_win::CaptureMonitorPngAsync);
  reg("captureWindowImage", ax_win::CaptureWindowImage);
  reg("captureWindowPngCompositeAsync", ax_win::CaptureWindowPngCompositeAsync);
  reg("captureWindowPngVerifiedAsync", ax_win::CaptureWindowPngVerifiedAsync);
  reg("classifyPostMessageDelivery", ax_win::ClassifyPostMessageDelivery);
  reg("clickAtPoint", ax_win::ClickAtPoint);
  reg("clickAtPointAsync", ax_win::ClickAtPointAsync);
  reg("cursorPoint", ax_win::CursorPoint);
  reg("displays", ax_win::Displays);
  reg("dpiAwarenessInfo", ax_win::DpiAwarenessInfo);
  reg("drag", ax_win::Drag);
  reg("elementAtPoint", ax_win::ElementAtPoint);
  reg("elementPatternCallAsync", ax_win::ElementPatternCallAsync);
  reg("elementValueReadAsync", ax_win::ElementValueReadAsync);
  reg("enumerateSurfacesForFrame", ax_win::EnumerateSurfacesForFrame);
  reg("frameWindowContext", ax_win::FrameWindowContext);
  reg("getDispatchWindowId", ax_win::GetDispatchWindowId);
  reg("getForegroundRootWindowId", ax_win::GetForegroundRootWindowId);
  reg("getWindowId", ax_win::GetWindowId);
  reg("ghostBeginAction", ax_win::GhostBeginAction);
  reg("ghostBeginActionWithTitle", ax_win::GhostBeginActionWithTitle);
  reg("ghostClickRipple", ax_win::GhostClickRipple);
  reg("ghostEndAction", ax_win::GhostEndAction);
  reg("ghostHide", ax_win::GhostHide);
  reg("ghostInit", ax_win::GhostInit);
  reg("ghostMove", ax_win::GhostMove);
  reg("ghostPaletteSelftest", ax_win::GhostPaletteSelftest);
  reg("ghostRemoveSession", ax_win::GhostRemoveSession);
  reg("ghostSessionTurnEnd", ax_win::GhostSessionTurnEnd);
  reg("ghostSetCapture", ax_win::GhostSetCapture);
  reg("ghostSetEnabled", ax_win::GhostSetEnabled);
  reg("ghostSetMultiCursorEnabled", ax_win::GhostSetMultiCursorEnabled);
  reg("ghostSetRequestSession", ax_win::GhostSetRequestSession);
  reg("ghostShow", ax_win::GhostShow);
  reg("ghostState", ax_win::GhostState);
  reg("hasActiveInputHolds", ax_win::HasActiveInputHolds);
  reg("hitTestInvokeAtPointAsync", ax_win::HitTestInvokeAtPointAsync);
  reg("holdKeyGlobal", ax_win::HoldKeyGlobal);
  reg("holdKeyGlobalAsync", ax_win::HoldKeyGlobalAsync);
  reg("invokeAcceleratorAsync", ax_win::InvokeAcceleratorAsync);
  reg("isFocusStealPrevented", ax_win::IsFocusStealPrevented);
  reg("isInteractiveSession", ax_win::IsInteractiveSession);
  reg("isScreenCaptureSupported", ax_win::IsScreenCaptureSupported);
  reg("isTargetElevated", ax_win::IsTargetElevated);
  reg("isTrusted", ax_win::IsTrusted);
  reg("keyDownGlobal", ax_win::KeyDownGlobal);
  reg("keyUpGlobal", ax_win::KeyUpGlobal);
  reg("launchApplicationAsync", ax_win::LaunchApplicationAsync);
  reg("listApplications", ax_win::ListApplications);
  reg("listInstalledApplicationsAsync", ax_win::ListInstalledApplicationsAsync);
  reg("listWindows", ax_win::ListWindows);
  reg("mouseDown", ax_win::MouseDown);
  reg("mouseUp", ax_win::MouseUp);
  reg("moveTo", ax_win::MoveTo);
  reg("pasteboardAwaitProvidedRead", ax_win::PasteboardAwaitProvidedRead);
  reg("pasteboardBeginProvidedPaste", ax_win::PasteboardBeginProvidedPaste);
  reg("pasteboardFinishProvidedPaste", ax_win::PasteboardFinishProvidedPaste);
  reg("pasteboardMarkProvidedPasteDispatched", ax_win::PasteboardMarkProvidedPasteDispatched);
  reg("performAction", ax_win::PerformAction);
  reg("postMessageCharAsync", ax_win::PostMessageCharAsync);
  reg("postMessageClickAsync", ax_win::PostMessageClickAsync);
  reg("postMessageDragAsync", ax_win::PostMessageDragAsync);
  reg("postMessageKeyAsync", ax_win::PostMessageKeyAsync);
  reg("postMessageScrollAsync", ax_win::PostMessageScrollAsync);
  reg("pressKeyGlobal", ax_win::PressKeyGlobal);
  reg("preventActivation", ax_win::PreventActivation);
  reg("probeAccessibility", ax_win::ProbeAccessibility);
  reg("probeAccessibilityStatus", ax_win::ProbeAccessibilityStatus);
  reg("processExecutablePath", ax_win::ProcessExecutablePath);
  reg("readClipboardTextAsync", ax_win::ReadClipboardTextAsync);
  reg("readElement", ax_win::ReadElement);
  reg("reenableActivation", ax_win::ReenableActivation);
  reg("restoreForegroundWindow", ax_win::RestoreForegroundWindow);
  reg("screenCaptureProbeWindows", ax_win::ScreenCaptureProbeWindows);
  reg("screenCaptureStatus", ax_win::ScreenCaptureStatus);
  reg("scrollAt", ax_win::ScrollAt);
  reg("scrollElement", ax_win::ScrollElement);
  reg("selectText", ax_win::SelectText);
  reg("setFocused", ax_win::SetFocused);
  reg("setValue", ax_win::SetValue);
  reg("setValueReadbackAsync", ax_win::SetValueReadbackAsync);
  reg("startupError", ax_win::StartupError);
  reg("typeTextGlobal", ax_win::TypeTextGlobal);
  reg("typeTextGlobalAsync", ax_win::TypeTextGlobalAsync);
  reg("winAxElementFromToken", ax_win::WinAxElementFromToken);
  reg("winAxElementRelease", ax_win::WinAxElementRelease);
  reg("windowsOperationScene", ax_win::WindowsOperationScene);
  reg("writeClipboardTextAsync", ax_win::WriteClipboardTextAsync);

  return exports;
}

NODE_API_MODULE(ax_native_win, InitModule)
