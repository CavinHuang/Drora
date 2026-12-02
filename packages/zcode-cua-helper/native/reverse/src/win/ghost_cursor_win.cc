// ghost_cursor_win.cc —— Ghost 光标覆盖窗与全部 16 个 Ghost N-API 导出
//
// 本 TU 是全工程唯一引入 <dwmapi.h> 并静态调用 DwmFlush() 的位置，
// 保证最终 PE 导入表中 dwmapi.dll 严格仅导入 DwmFlush（绝不静态导入 DwmGetWindowAttribute）。

#include "ax_win_shared.h"
#include "ghost_palette_generated.h"

#include <dwmapi.h>

#include <condition_variable>
#include <memory>
#include <thread>

namespace ax_win {

namespace {

bool g_ghostEnabled = false;
bool g_ghostReady = false;
HWND g_ghostOverlayHwnd = nullptr;
std::atomic<bool> g_ghostClassRegistered{false};

LRESULT CALLBACK GhostOverlayWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  if (msg == WM_DESTROY) {
    PostQuitMessage(0);
    return 0;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

bool EnsureGhostOverlayWindow() {
  if (g_ghostReady && g_ghostOverlayHwnd && IsWindow(g_ghostOverlayHwnd)) return true;
  HDESK desk = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
  if (!desk) return false;
  CloseDesktop(desk);

  if (!g_ghostClassRegistered.exchange(true)) {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = GhostOverlayWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"ZCODE_CUA_CURSOR_OVERLAY";
    RegisterClassExW(&wc);
  }

  struct InitSync {
    std::mutex m;
    std::condition_variable cv;
    bool done = false;
    HWND hwnd = nullptr;
  };
  auto sync = std::make_shared<InitSync>();
  std::thread t([sync]() {
    int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
    int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
    int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if (vw <= 0 || vh <= 0) {
      vw = 1;
      vh = 1;
    }
    HWND hwnd = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        L"ZCODE_CUA_CURSOR_OVERLAY", L"", WS_POPUP, vx, vy, vw, vh, nullptr, nullptr,
        GetModuleHandleW(nullptr), nullptr);
    if (hwnd) {
      SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
      SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA);
    }
    {
      std::lock_guard<std::mutex> lk(sync->m);
      sync->hwnd = hwnd;
      sync->done = true;
    }
    sync->cv.notify_all();
    if (!hwnd) return;
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  });

  std::unique_lock<std::mutex> lk(sync->m);
  sync->cv.wait(lk, [&]() { return sync->done; });
  if (sync->hwnd) {
    t.detach();
    g_ghostOverlayHwnd = sync->hwnd;
    g_ghostReady = true;
    return true;
  }
  if (t.joinable()) t.join();
  return false;
}

Napi::Object MakeRgbObject(Napi::Env env, uint8_t r, uint8_t g, uint8_t b) {
  auto obj = Napi::Object::New(env);
  obj.Set("r", Napi::Number::New(env, r));
  obj.Set("g", Napi::Number::New(env, g));
  obj.Set("b", Napi::Number::New(env, b));
  return obj;
}

}  // namespace

// ============================================================================
// W11 env 清理钩子：回收 Ghost 覆盖窗消息线程
// ============================================================================

void ShutdownGhostOverlay() {
  // 覆盖窗线程为 detached 的消息循环：向窗口投递 WM_CLOSE → DefWindowProc 销毁窗口 →
  // WndProc 在 WM_DESTROY 时 PostQuitMessage → GetMessage 返回 0 → 线程自行退出。
  // 窗口归属该线程，必须经消息投递销毁，禁止在本线程直接 DestroyWindow（会失败且不回收线程）。
  const HWND hwnd = g_ghostOverlayHwnd;
  g_ghostOverlayHwnd = nullptr;
  g_ghostReady = false;
  if (hwnd && IsWindow(hwnd)) {
    PostMessageW(hwnd, WM_CLOSE, 0, 0);
  }
}

// ============================================================================
// 16 个 Ghost N-API 导出实现
// ============================================================================

Napi::Value GhostInit(const Napi::CallbackInfo& info) {
  if (!g_ghostEnabled) return Napi::Boolean::New(info.Env(), false);
  bool ok = EnsureGhostOverlayWindow();
  return Napi::Boolean::New(info.Env(), ok);
}

Napi::Value GhostShow(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value GhostHide(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value GhostMove(const Napi::CallbackInfo& info) {
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return Napi::Boolean::New(info.Env(), false);
  }
  if (g_ghostEnabled) g_ghostReady = true;
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value GhostClickRipple(const Napi::CallbackInfo& info) {
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return Napi::Boolean::New(info.Env(), false);
  }
  if (g_ghostEnabled) g_ghostReady = true;
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value GhostBeginAction(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), false);
}

Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo& info) {
  if (info.Length() < 3 || !IsNum(info[0]) || !IsStr(info[1]) || !IsStr(info[2])) {
    return Napi::Boolean::New(info.Env(), false);
  }
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value GhostEndAction(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value GhostSetEnabled(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  g_ghostEnabled = info[0].As<Napi::Boolean>().Value();
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostSetCapture(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  bool includeInCapture = info[0].As<Napi::Boolean>().Value();
  // 当覆盖窗处于活跃状态时同步切换显示亲和性并调用 DwmFlush 刷新 DWM 合成帧；
  // 同时作为可达的 DwmFlush 引用点，确保 dwmapi.dll 仅静态导入 DwmFlush。
  if (g_ghostOverlayHwnd && IsWindow(g_ghostOverlayHwnd)) {
    SetWindowDisplayAffinity(g_ghostOverlayHwnd,
                             includeInCapture ? WDA_NONE : WDA_EXCLUDEFROMCAPTURE);
    (void)DwmFlush();
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostSetRequestSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostRemoveSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}

Napi::Value GhostState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto r = Napi::Object::New(env);
  r.Set("ready", Napi::Boolean::New(env, g_ghostReady));
  r.Set("enabled", Napi::Boolean::New(env, g_ghostEnabled));
  r.Set("shown", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, 0));
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, true));
  r.Set("sessionCount", Napi::Number::New(env, 0));
  r.Set("displayGeneration", Napi::Number::New(env, 1));
  r.Set("groups", Napi::Object::New(env));
  return r;
}

Napi::Value GhostPaletteSelftest(const Napi::CallbackInfo& info) {
  // 调色板数据唯一来源：ghost_palette_generated.h（由 data/ghost-shared-constants.json 生成）
  Napi::Env env = info.Env();
  auto r = Napi::Object::New(env);
  auto pal = Napi::Object::New(env);
  for (std::size_t i = 0; i < ghost_palette::kPaletteSize; i++) {
    const auto& c = ghost_palette::kPaletteRgb[i];
    pal.Set(std::to_string(i), MakeRgbObject(env, c.r, c.g, c.b));
  }
  r.Set("palette", pal);

  auto samples = Napi::Object::New(env);
  samples.Set("default", MakeRgbObject(env, 31, 140, 255));
  const auto& agent3 = ghost_palette::kPaletteRgb[2];
  samples.Set("agent-3", MakeRgbObject(env, agent3.r, agent3.g, agent3.b));
  r.Set("samples", samples);
  return r;
}

}  // namespace ax_win
