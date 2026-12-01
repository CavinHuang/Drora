// ax_win_shared.h —— Windows CUA 原生插件跨 TU 共享声明、RAII 封装与安全异步基类
//
// 工程铁律：
// 1. 严禁在本头或任何业务 .cc 中 #include <initguid.h>（唯一允许处为 guids_win.cc）；
// 2. 严禁在本头定义任何 mutable static 全局变量；
// 3. 严禁使用 #pragma comment(lib, ...)；
// 4. 全工程所有 DwmGetWindowAttribute 调用均经 DynamicDwmGetWindowAttribute 运行时动态加载。

#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

// 第三方头告警隔离（W10，CI run 46729796775 x64/arm64 轨实证）：
// node-addon-api 7.1.1 在 NAPI_DISABLE_CPP_EXCEPTIONS 下把 NAPI_THROW_IF_FAILED 展开为
// `if ((status) != napi_ok) {…}`（napi.h:101-105），而 napi-inl.h:1054 / :1069 以常量
// napi_invalid_arg 传入，/W4 必报 C4127「conditional expression is constant」——每个实例化
// String::New 的 TU 各 2 条，属上游头文件固有形态而非本工程代码问题。规格 §6 Layer 1 要求
// x64/arm64 编译 0 告警，故仅在包含第三方头期间屏蔽该告警，弹出后立即恢复；本工程自身代码
// 仍受 /W4 全量约束（CI 实测：除此之外两架构 0 告警 0 错误）。
#if defined(_MSC_VER)
#pragma warning(push)
#pragma warning(disable : 4127)
#endif
#include <napi.h>
#if defined(_MSC_VER)
#pragma warning(pop)
#endif

#include <windows.h>
#include <unknwn.h>
#include <objbase.h>
#include <uiautomation.h>

#include <winrt/base.h>

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "ax_win_state.h"

namespace ax_win {

// DWM 属性常量（避免非 Ghost TU 引入 <dwmapi.h> 意外触发 DwmGetWindowAttribute 静态导入）
inline constexpr DWORD kDwmwaExtendedFrameBounds = 9;
inline constexpr DWORD kDwmwaCloaked = 14;

// ============================================================================
// 基础类型与字符串/N-API 辅助声明
// ============================================================================

struct WindowEntry {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::wstring title;
  std::wstring exe_path;
  std::wstring aumid;
  RECT rect{};
};

struct AxChord {
  std::vector<WORD> modifiers;
  std::vector<WORD> keys;
};

struct RefData {
  DWORD pid = 0;
  std::vector<int> runtime_ids;
};

std::wstring Widen(const std::string& s);
std::string Narrow(const std::wstring& w);

Napi::Value TypeErrorThrow(Napi::Env env, const char* msg);
bool IsNum(const Napi::Value& v);
bool IsFiniteNum(const Napi::Value& v);
bool IsFiniteInt(const Napi::Value& v);
bool IsStr(const Napi::Value& v);

Napi::Object AxErrorResult(Napi::Env env, const char* axError);
Napi::Object OkResult(Napi::Env env);
Napi::Value BoundsArray(Napi::Env env, LONG x, LONG y, LONG w, LONG h);
Napi::Object BoundsObject(Napi::Env env, LONG x, LONG y, LONG w, LONG h);

// ============================================================================
// 动态加载 Win32 API 封装（保持 12 标准 DLL 导入面洁净）
// ============================================================================

// 动态加载 dwmapi.dll!DwmGetWindowAttribute（避免进入 PE 静态导入表）
HRESULT DynamicDwmGetWindowAttribute(HWND hwnd, DWORD dwAttribute, PVOID pvAttribute,
                                     DWORD cbAttribute);

// 动态加载 Shcore.dll!GetDpiForMonitor（绝不静态链接 shcore.lib）
HRESULT DynamicGetDpiForMonitor(HMONITOR mon, int dpiType, UINT* dpiX, UINT* dpiY);

// 动态加载 user32.dll!SetThreadDpiAwarenessContext
DPI_AWARENESS_CONTEXT DynamicSetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT ctx);

// ============================================================================
// 打标输入转发包装（W10 透传，W15 启用 g_extra_info_tag 后自动全链打标）
// ============================================================================

UINT SendTaggedInput(UINT count, LPINPUT inputs);
BOOL SetTaggedCursorPos(int x, int y);

// ============================================================================
// RAII 句柄 / COM / DPI 感知守卫
// ============================================================================

class ScopedHandle {
 public:
  explicit ScopedHandle(HANDLE h = nullptr) noexcept : handle_(h) {}
  ~ScopedHandle() { Reset(); }

  ScopedHandle(const ScopedHandle&) = delete;
  ScopedHandle& operator=(const ScopedHandle&) = delete;

  ScopedHandle(ScopedHandle&& other) noexcept : handle_(other.Release()) {}
  ScopedHandle& operator=(ScopedHandle&& other) noexcept {
    if (this != &other) Reset(other.Release());
    return *this;
  }

  void Reset(HANDLE h = nullptr) noexcept {
    if (handle_ && handle_ != INVALID_HANDLE_VALUE) {
      CloseHandle(handle_);
    }
    handle_ = h;
  }

  HANDLE Release() noexcept {
    HANDLE tmp = handle_;
    handle_ = nullptr;
    return tmp;
  }

  HANDLE Get() const noexcept { return handle_; }
  explicit operator bool() const noexcept {
    return handle_ != nullptr && handle_ != INVALID_HANDLE_VALUE;
  }

 private:
  HANDLE handle_ = nullptr;
};

template <typename T>
class ComPtr {
 public:
  ComPtr() noexcept = default;
  explicit ComPtr(T* ptr) noexcept : ptr_(ptr) {}
  ~ComPtr() { Reset(); }

  ComPtr(const ComPtr& other) noexcept : ptr_(other.ptr_) {
    if (ptr_) ptr_->AddRef();
  }
  ComPtr& operator=(const ComPtr& other) noexcept {
    if (this != &other) {
      Reset();
      ptr_ = other.ptr_;
      if (ptr_) ptr_->AddRef();
    }
    return *this;
  }

  ComPtr(ComPtr&& other) noexcept : ptr_(other.ptr_) { other.ptr_ = nullptr; }
  ComPtr& operator=(ComPtr&& other) noexcept {
    if (this != &other) {
      Reset();
      ptr_ = other.ptr_;
      other.ptr_ = nullptr;
    }
    return *this;
  }

  void Reset(T* ptr = nullptr) noexcept {
    if (ptr_) ptr_->Release();
    ptr_ = ptr;
  }

  T* Detach() noexcept {
    T* tmp = ptr_;
    ptr_ = nullptr;
    return tmp;
  }

  T* Get() const noexcept { return ptr_; }
  T** Put() noexcept {
    Reset();
    return &ptr_;
  }
  T* operator->() const noexcept { return ptr_; }
  explicit operator bool() const noexcept { return ptr_ != nullptr; }

 private:
  T* ptr_ = nullptr;
};

class ScopedComInit {
 public:
  explicit ScopedComInit(DWORD coinit) noexcept {
    hr_ = CoInitializeEx(nullptr, coinit);
    initialized_ = SUCCEEDED(hr_);
  }
  ~ScopedComInit() {
    if (initialized_) CoUninitialize();
  }

  ScopedComInit(const ScopedComInit&) = delete;
  ScopedComInit& operator=(const ScopedComInit&) = delete;

  HRESULT Result() const noexcept { return hr_; }
  bool Succeeded() const noexcept { return initialized_; }

 private:
  HRESULT hr_ = E_FAIL;
  bool initialized_ = false;
};

class ScopedDpiAwareness {
 public:
  ScopedDpiAwareness() noexcept {
    const char* scope = g_dpi_awareness_scope.load(std::memory_order_acquire);
    if (scope && scope[0] == 't') {
      prev_ = DynamicSetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
  }
  ~ScopedDpiAwareness() {
    if (prev_) {
      (void)DynamicSetThreadDpiAwarenessContext(prev_);
    }
  }

  ScopedDpiAwareness(const ScopedDpiAwareness&) = delete;
  ScopedDpiAwareness& operator=(const ScopedDpiAwareness&) = delete;

 private:
  DPI_AWARENESS_CONTEXT prev_ = nullptr;
};

// ============================================================================
// SafeAsyncWorker：全工程 22 个具名 AsyncWorker 的唯一异常隔离基类
//
// 原因与依据：binding.gyp 同时开启 NAPI_DISABLE_CPP_EXCEPTIONS 与 MSVC
// ExceptionHandling:1，node-addon-api 的 AsyncWorker::OnExecute() 在禁用 C++
// 异常宏时不会包裹 try/catch，任何 WinRT/STL 异常逃逸都将触发 std::terminate()。
// 本基类通过 void Execute() final 统一挂载 ScopedDpiAwareness 并捕获全部异常，
// 转为 SetError() 交由子类 OnError() 按契约安全结算 Promise。
// ============================================================================
class SafeAsyncWorker : public Napi::AsyncWorker {
 public:
  SafeAsyncWorker(Napi::Env env, const char* resourceName)
      : Napi::AsyncWorker(env, resourceName) {}

  void Execute() final {
    ScopedDpiAwareness dpiGuard;
    try {
      ExecuteImpl();
    } catch (const winrt::hresult_error& e) {
      OnWinrtError(e);
    } catch (const std::exception& e) {
      SetError(e.what() ? e.what() : "std::exception");
    } catch (...) {
      SetError("unknown native exception");
    }
  }

 protected:
  virtual void ExecuteImpl() = 0;

  virtual void OnWinrtError(const winrt::hresult_error& e) {
    auto msg = e.message();
    std::string utf8 = Narrow(std::wstring(msg.c_str(), msg.size()));
    if (utf8.empty()) {
      char buf[64]{};
      std::snprintf(buf, sizeof(buf), "winrt::hresult_error 0x%08lx",
                    static_cast<unsigned long>(static_cast<HRESULT>(e.code())));
      utf8 = buf;
    }
    SetError(utf8);
  }
};

// ============================================================================
// 跨 TU 公共业务辅助函数声明
// ============================================================================

// ax_win_state.cc
std::wstring QueryProcessImagePath(DWORD pid);
std::wstring QueryWindowAumid(HWND hwnd);
RECT GetExtendedWindowRect(HWND hwnd);
std::string ExeShortName(const std::wstring& exe_path);
bool WindowMatchesTarget(HWND hwnd, DWORD pid, const std::wstring& bundle);
std::string QueryProcessStartTime(DWORD pid);

// surface_menu_win.cc
std::vector<WindowEntry> EnumTopWindows(bool filter_cloaked);
Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active);

// ax_win_uia.cc
IUIAutomation* GetUia();
void RegisterElementRef(const std::string& ref, IUIAutomationElement* el);
IUIAutomationElement* LookupElementRef(const std::string& ref);
std::optional<RefData> ParseRef(const std::string& refIn);
IUIAutomationElement* ResolveRefToElement(const RefData& ref);
int QueryWindowGeneration(HWND hwnd);

// screen_capture_win.cc
std::vector<uint8_t> EncodePng(const uint8_t* bgra, size_t width, size_t height, size_t stride);
Napi::Value PngBuffer(Napi::Env env, const std::vector<uint8_t>& png);

// ============================================================================
// 全部 97 个 N-API 导出回调声明（按所属 TU 分组）
// ============================================================================

// —— ax_win_module.cc（14 导出） ——
Napi::Value IsTrusted(const Napi::CallbackInfo& info);
Napi::Value ProbeAccessibility(const Napi::CallbackInfo& info);
Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo& info);
Napi::Value IsInteractiveSession(const Napi::CallbackInfo& info);
Napi::Value StartupError(const Napi::CallbackInfo& info);
Napi::Value IsTargetElevated(const Napi::CallbackInfo& info);
Napi::Value Displays(const Napi::CallbackInfo& info);
Napi::Value CursorPoint(const Napi::CallbackInfo& info);
Napi::Value DpiAwarenessInfo(const Napi::CallbackInfo& info);
Napi::Value ProcessExecutablePath(const Napi::CallbackInfo& info);
Napi::Value ListApplications(const Napi::CallbackInfo& info);
Napi::Value ListWindows(const Napi::CallbackInfo& info);
Napi::Value ApplicationInfo(const Napi::CallbackInfo& info);
Napi::Value ApplicationInfoByAumid(const Napi::CallbackInfo& info);

// —— ax_win_uia.cc（17 导出） ——
Napi::Value CaptureApp(const Napi::CallbackInfo& info);
Napi::Value ElementAtPoint(const Napi::CallbackInfo& info);
Napi::Value ReadElement(const Napi::CallbackInfo& info);
Napi::Value PerformAction(const Napi::CallbackInfo& info);
Napi::Value SetValue(const Napi::CallbackInfo& info);
Napi::Value SelectText(const Napi::CallbackInfo& info);
Napi::Value SetFocused(const Napi::CallbackInfo& info);
Napi::Value ScrollElement(const Napi::CallbackInfo& info);
Napi::Value GetWindowId(const Napi::CallbackInfo& info);
Napi::Value GetDispatchWindowId(const Napi::CallbackInfo& info);
Napi::Value WinAxElementFromToken(const Napi::CallbackInfo& info);
Napi::Value WinAxElementRelease(const Napi::CallbackInfo& info);
Napi::Value ElementValueReadAsync(const Napi::CallbackInfo& info);
Napi::Value SetValueReadbackAsync(const Napi::CallbackInfo& info);
Napi::Value ElementPatternCallAsync(const Napi::CallbackInfo& info);
Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info);
Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info);

// —— screen_capture_win.cc（8 导出） ——
Napi::Value CaptureWindowImage(const Napi::CallbackInfo& info);
Napi::Value CaptureWindowPngVerifiedAsync(const Napi::CallbackInfo& info);
Napi::Value CaptureMonitorPngAsync(const Napi::CallbackInfo& info);
Napi::Value CaptureWindowPngCompositeAsync(const Napi::CallbackInfo& info);
Napi::Value IsScreenCaptureSupported(const Napi::CallbackInfo& info);
Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo& info);
Napi::Value ScreenCaptureProbeWindows(const Napi::CallbackInfo& info);
Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info);

// —— surface_menu_win.cc（5 导出） ——
Napi::Value FrameWindowContext(const Napi::CallbackInfo& info);
Napi::Value GetForegroundRootWindowId(const Napi::CallbackInfo& info);
Napi::Value RestoreForegroundWindow(const Napi::CallbackInfo& info);
Napi::Value ClassifyPostMessageDelivery(const Napi::CallbackInfo& info);
Napi::Value EnumerateSurfacesForFrame(const Napi::CallbackInfo& info);

// —— input_hook_win.cc（26 导出） ——
Napi::Value MoveTo(const Napi::CallbackInfo& info);
Napi::Value MouseDown(const Napi::CallbackInfo& info);
Napi::Value MouseUp(const Napi::CallbackInfo& info);
Napi::Value Drag(const Napi::CallbackInfo& info);
Napi::Value ScrollAt(const Napi::CallbackInfo& info);
Napi::Value ClickAtPoint(const Napi::CallbackInfo& info);
Napi::Value ClickAtPointAsync(const Napi::CallbackInfo& info);
Napi::Value TypeTextGlobal(const Napi::CallbackInfo& info);
Napi::Value TypeTextGlobalAsync(const Napi::CallbackInfo& info);
Napi::Value PressKeyGlobal(const Napi::CallbackInfo& info);
Napi::Value KeyDownGlobal(const Napi::CallbackInfo& info);
Napi::Value KeyUpGlobal(const Napi::CallbackInfo& info);
Napi::Value HoldKeyGlobal(const Napi::CallbackInfo& info);
Napi::Value HoldKeyGlobalAsync(const Napi::CallbackInfo& info);
Napi::Value PreventActivation(const Napi::CallbackInfo& info);
Napi::Value ReenableActivation(const Napi::CallbackInfo& info);
Napi::Value IsFocusStealPrevented(const Napi::CallbackInfo& info);
Napi::Value CancelPendingInputHolds(const Napi::CallbackInfo& info);
Napi::Value CancelInputHoldsForSession(const Napi::CallbackInfo& info);
Napi::Value HasActiveInputHolds(const Napi::CallbackInfo& info);
Napi::Value PostMessageScrollAsync(const Napi::CallbackInfo& info);
Napi::Value PostMessageKeyAsync(const Napi::CallbackInfo& info);
Napi::Value PostMessageCharAsync(const Napi::CallbackInfo& info);
Napi::Value PostMessageClickAsync(const Napi::CallbackInfo& info);
Napi::Value PostMessageDragAsync(const Napi::CallbackInfo& info);
Napi::Value WindowsOperationScene(const Napi::CallbackInfo& info);

// —— clipboard_win.cc（6 导出） ——
Napi::Value ReadClipboardTextAsync(const Napi::CallbackInfo& info);
Napi::Value WriteClipboardTextAsync(const Napi::CallbackInfo& info);
Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo& info);
Napi::Value PasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo& info);
Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo& info);
Napi::Value PasteboardAwaitProvidedRead(const Napi::CallbackInfo& info);

// —— ghost_cursor_win.cc（16 导出） ——
Napi::Value GhostInit(const Napi::CallbackInfo& info);
Napi::Value GhostShow(const Napi::CallbackInfo& info);
Napi::Value GhostHide(const Napi::CallbackInfo& info);
Napi::Value GhostMove(const Napi::CallbackInfo& info);
Napi::Value GhostClickRipple(const Napi::CallbackInfo& info);
Napi::Value GhostBeginAction(const Napi::CallbackInfo& info);
Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo& info);
Napi::Value GhostEndAction(const Napi::CallbackInfo& info);
Napi::Value GhostSetEnabled(const Napi::CallbackInfo& info);
Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo& info);
Napi::Value GhostSetCapture(const Napi::CallbackInfo& info);
Napi::Value GhostSetRequestSession(const Napi::CallbackInfo& info);
Napi::Value GhostRemoveSession(const Napi::CallbackInfo& info);
Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo& info);
Napi::Value GhostState(const Napi::CallbackInfo& info);
Napi::Value GhostPaletteSelftest(const Napi::CallbackInfo& info);

// —— app_launch_win.cc（5 导出） ——
Napi::Value ActivateApplication(const Napi::CallbackInfo& info);
Napi::Value ActivateApplicationByAumid(const Napi::CallbackInfo& info);
Napi::Value ActivateWindow(const Napi::CallbackInfo& info);
Napi::Value LaunchApplicationAsync(const Napi::CallbackInfo& info);
Napi::Value ListInstalledApplicationsAsync(const Napi::CallbackInfo& info);

}  // namespace ax_win
