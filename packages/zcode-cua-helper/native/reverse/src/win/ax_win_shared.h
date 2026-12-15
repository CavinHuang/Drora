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

#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <list>
#include <optional>
#include <string>
#include <type_traits>
#include <unordered_map>
#include <utility>
#include <vector>

#include "ax_win_state.h"

namespace ax_win {

// DWM 属性常量（避免非 Ghost TU 引入 <dwmapi.h> 意外触发 DwmGetWindowAttribute 静态导入）
inline constexpr DWORD kDwmwaExtendedFrameBounds = 9;
inline constexpr DWORD kDwmwaCloaked = 14;

// 进程映像路径查询缓冲（wchar 数）：官方 WGC/锁屏路径同口径的 32768，覆盖 NT 长路径上限 32767。
inline constexpr size_t kProcessImageNameBufWchars = 32768;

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

// RefData（ax_win_state.h 已定义 AxChord）——仅描述 rt: 形态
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

// 动态加载 Shcore.dll!GetDpiForMonitor（不静态链接 shcore.lib；每次现取，用完即放）
HRESULT DynamicGetDpiForMonitor(HMONITOR mon, int dpiType, UINT* dpiX, UINT* dpiY);

// DPI 的两个入口不在这里包装（回官方，台账 116 第二块）：线程级的 SetThreadDpiAwarenessContext 是官方的静态导入
// （user32，IAT 0x18009f6b0），直接调用；进程级的 SetProcessDpiAwarenessContext 在 InitDpiAwareness 里就地
// GetModuleHandleW(L"user32.dll") + GetProcAddress（官方 0x180048098 起；官方的 user32 静态导入同样没有它——
// 静态链接会让缺少该 API 的旧系统在模块加载期直接失败）。

// ============================================================================
// 打标输入转发包装（W11 接入写变更序号；W15 启用 g_extra_info_tag 后自动全链打标）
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

  // 取得 ptr 的一次新引用并交由返回的 ComPtr 托管（「借引用转持有」）。
  // 原因（W11）：裸构造 ComPtr(T*) 与 Reset(T*) 语义是「接管既有引用、不 AddRef」，
  // 全局 g_uia 等借出指针必须经此转成独立持有，才能在清理钩子释放全局引用后仍存活。
  static ComPtr AddRefed(T* ptr) noexcept {
    ComPtr owned;
    if (ptr) {
      ptr->AddRef();
      owned.Reset(ptr);
    }
    return owned;
  }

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

// ============================================================================
// 元素引用缓存（W11；2026-12-13 所有权回官方，win 规格 §17.4）——状态唯一定义在 ax_win_state.cc，
// 此处仅声明
//
// 查找口径：官方（0x18000c3a0）以完整 ref 字符串为唯一查找键做精确哈希查表（无剥离 ":generation:" 回落、
// 无 UIA 树遍历回退、无裸指针扫描），命中后验活（get_CurrentProcessId > 0），陈旧即摘除。上限 512 与 W10 一致。
//
// 所有权（修复依据，台账 116 第三块）：Helper 的正常收尾是 process.exit(0)，这条路径不运行 env 清理钩子。
// W11 把条目改成 ComPtr、指靠钩子里的 ClearElementCache() 释放，于是显式退出时缓存原封不动走到
// DLL_PROCESS_DETACH，g_element_lru 的静态析构在那里逐条对跨进程 UIA 代理调 Release，读空指针崩溃
// （x64 退出码 0xFFFF7003，arm64 0xC0000005）。官方的节点存裸指针（节点 +0x30），静态析构
// （0x18009ddc0 → 0x18004e4a0）只销毁字符串、释放节点，不碰元素指针；引用只在摘除（0x18000bcc2）与
// 同键替换（0x18000c029）两处 Release。所以回官方形态：裸指针加手工 AddRef／Release，只在条目被摘除或
// 驱逐时、经 ReleaseGraveyard 在锁外释放；缓存里的引用随进程退出丢弃。
// ============================================================================
struct ElementCacheEntry {
  std::string full_ref;  // 例：rt:1234:42-7:generation:9（GetRuntimeId 失败时为 ptr:<pid>:<HEX>:generation:<n>）
  // 裸指针，条目持有一份引用（登记时 AddRef）。整条 Entry 带着 std::string，不可能可平凡析构；
  // 退出阶段约束（win 规格 §17.4.3）要求的是没有会在进程分离阶段做 COM Release 的成员。
  IUIAutomationElement* element = nullptr;
};
static_assert(std::is_same_v<decltype(ElementCacheEntry::element), IUIAutomationElement*>,
              "ElementCacheEntry::element 必须是裸指针：进程退出阶段的静态析构不得 Release UIA 代理（win 规格 §17.4）");

extern std::mutex g_element_map_mutex;
extern std::list<ElementCacheEntry> g_element_lru;
extern std::unordered_map<std::string, std::list<ElementCacheEntry>::iterator> g_element_by_ref;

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

// 线程 DPI 上下文守卫（回官方，台账 116 第二块）：官方 0x180004200——模式值（g_dpi_awareness_mode）等于 1
// 才 SetThreadDpiAwarenessContext(-4) 并保存返回值，不等于 1 就把保存值留空；退出时保存值非空才还原。
// 落点见 win 规格 §17.2.2：22 个工作类的 ExecuteImpl 第一行、UIA 线程入口（RunWithUiaWatchdog）、
// screenCaptureProbeWindows、enumerateSurfacesForFrame。基类 SafeAsyncWorker::Execute 里不挂。
class ScopedDpiAwareness {
 public:
  ScopedDpiAwareness() noexcept {
    if (g_dpi_awareness_mode.load(std::memory_order_acquire) == kDpiModeThread) {
      prev_ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
  }
  ~ScopedDpiAwareness() {
    if (prev_) {
      (void)SetThreadDpiAwarenessContext(prev_);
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
// 本基类通过 void Execute() final 统一捕获全部异常，转为 SetError() 交由子类 OnError() 按契约安全结算 Promise。
// 线程 DPI 上下文守卫不在这里挂（回官方，台账 116 第二块）：官方是各工作类的 Execute 自己挂，
// 不在名单里的工作类不挂；名单与落点见 win 规格 §17.2.2（各自的 ExecuteImpl 第一行）。
// ============================================================================
class SafeAsyncWorker : public Napi::AsyncWorker {
 public:
  SafeAsyncWorker(Napi::Env env, const char* resourceName)
      : Napi::AsyncWorker(env, resourceName) {}

  void Execute() final {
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

  // 回官方（台账 116 第二块）：官方全件没有 FormatMessageW，也就是不调 e.message()；两个截图工作类的覆写、
  // 官方截图工作类的捕获 funclet（0x18009cca8）都只按 e.code() 映射。这里同样只按错误码出文案。
  virtual void OnWinrtError(const winrt::hresult_error& e) {
    char buf[64]{};
    std::snprintf(buf, sizeof(buf), "winrt::hresult_error 0x%08lx",
                  static_cast<unsigned long>(static_cast<HRESULT>(e.code())));
    SetError(buf);
  }
};

// ============================================================================
// 跨 TU 公共业务辅助函数声明
// ============================================================================

// ax_win_state.cc
// 官方取进程映像路径有两个函数（回官方，台账 116 第二块；调用点归位见 win 规格 §17.2.3）：
// ProcessImagePathK32 是按 pid 的 K32GetModuleFileNameExW 版（官方 0x18000cd60，缓冲 260 个 wchar）；
// QueryProcessImagePath 是 QueryFullProcessImageNameW 版（官方 0x180068fa0，缓冲 32768 个 wchar）。
std::wstring ProcessImagePathK32(DWORD pid);
std::wstring QueryProcessImagePath(DWORD pid);
std::wstring QueryWindowAumid(HWND hwnd);
RECT GetExtendedWindowRect(HWND hwnd);
// 官方 0x1800753d0：DWMWA_EXTENDED_FRAME_BOUNDS 优先、回退 GetWindowRect，宽高须均严格 > 0；
// 任一维度 <= 0（如 explorer 0x0 壳窗 ApplicationManager_ImmersiveShellWindow）返回 false。
bool TryGetValidWindowRect(HWND hwnd, RECT* out_rect);
std::string ExeShortName(const std::wstring& exe_path);
std::string QueryProcessStartTime(DWORD pid);

// —— W11 启动态 / 会话 / 完整性（官方 4.0.0 反汇编锚点见 spec §7） ——
// 启动态失败登记：置 g_startup_ok=false 并以官方错误串覆写 g_startup_error（粘滞，不重试）。
void SetStartupFailure(const wchar_t* error);
// DPI 启动态：进程级 SetProcessDpiAwarenessContext(-4)（缺则 SetProcessDPIAware 回退）→ 验真 →
// 线程级回退；结果写入 g_dpi_awareness / g_dpi_per_monitor_v2 / g_dpi_awareness_mode。
void InitDpiAwareness();
// 交互会话判定（官方 CheckInteractiveSession 0x180004650）：Session!=0 且线程桌面名为 "default"。
// 失败时经 error 回传官方错误串；error 可为 nullptr。
bool CheckInteractiveSession(std::wstring* error);
// 令牌完整性级别（TokenIntegrityLevel → SID 末子权限 RID）：Low 0x1000 / Medium 0x2000 / High 0x3000 / System 0x4000。
bool QueryProcessIntegrityRid(HANDLE process, DWORD* out_rid);
bool QueryPidIntegrityRid(DWORD pid, DWORD* out_rid);
// 相对门禁：目标 RID 严格大于自身 RID（官方 isTargetElevated / captureApp 的口径）。
bool TargetExceedsSelfIntegrity(DWORD pid);
// 激活导出的完整性门禁（官方 activateApplication 0x180046a5a–0x180046a90、activateWindow 0x180047913–0x180047943）：
// 自身级别没读到、目标进程级别读不到、目标级别高于自身，三条都是不放行。
bool PassesIntegrityGate(DWORD pid);
// 锁屏/登录进程纯函数（官方 IsLockScreenOrLogonProcess 0x1800695e0）：映像基名小写后
// 精确命中 lockapp.exe / logonui.exe / winlogon.exe。W12 的 IsWgcCaptureRuntimeReady 复用。
bool IsLockScreenOrLogonProcess(DWORD pid);
// 输入桌面纯函数：OpenInputDesktop 成功且 UOI_NAME == L"default"（安全桌面 Winlogon / 屏保时为 false）。
bool IsInputDesktopDefault();

// —— W11 窗口基础查询（官方 0x18000c5e0 / 0x18000d110 / 0x18000d310） ——
// 标题取值：GetWindowTextLengthW 动态长度 + GetWindowTextW(len+1)，全工程禁用固定 512 缓冲。
std::wstring WindowTextOf(HWND hwnd);
// 官方顶层窗口过滤：可见且 (ex & (WS_EX_APPWINDOW|WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW；pid_filter 为 0 表示全部。
std::vector<HWND> EnumVisibleAppWindows(DWORD pid_filter);
// 官方在 activateApplication（0x180046adf、0x180046cea）与 activateWindow（0x180047883）内联的同一个样式判据：
// GetWindowLongW(hwnd, GWL_EXSTYLE) 不是纯工具窗（掩码与 EnumVisibleAppWindows 同一处定义）。
bool HasAppWindowExStyle(HWND hwnd);
// 应用主窗口：前台窗口属该 pid 则优先；否则取该 pid 非最小化、非 cloaked、面积最大的可见窗口
// （首个候选不限尺寸，后续候选须 ≥50×50 且面积更大）；无候选时回退枚举首窗，无窗返回 nullptr。
HWND FindMainWindowOfPid(DWORD pid);
// 打包应用 AUMID（官方 0x18000c8b0）：窗口 PKEY_AppUserModel_ID 含且仅含一个不在首字符的 '!'，
// 且其后缀非空、无空白与路径分隔符。命中时经 out 回传 AUMID。
bool TryGetPackagedAumid(HWND hwnd, std::wstring* out);

// surface_menu_win.cc
WindowEntry MakeWindowEntry(HWND hwnd);
Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active);
// 官方 0x1800104f0（listWindows / captureApp 共用窗口构造器）：TryGetValidWindowRect 失败时
// 置 *out_skip = true 并返回空对象；空标题输出 null，main 以 win_pid == fg_pid 判定。
Napi::Object BuildWindowObject(Napi::Env env, HWND hwnd, uint32_t index, bool* out_skip);

// —— W14 双层防抢焦 RAII 护盾跨 TU 契约（唯一声明，唯一实现在 surface_menu_win.cc） ——
// 官方锚点：Layer 1 WS_EX_NOACTIVATE 0x180073db0 / 0x180073f70 / 0x180073bc0；
// Layer 2 EnableWindow(FALSE) 0x180074240 / 0x180074400 / 0x180074070；
// 宿主识别 0x180073390 (IsUwpOrWinUi3Window) / 0x180073580 (IsChromiumTopWindow)。
// 原因与依据：后台 PostMessage 与异步 UIA 动作在不切前台前提下需要防止目标窗触发激活，
// 两层均按 HWND 独立引用计数并用单调租约令牌隔离并发卸载/HWND 复用，析构按「先 Layer 2
// 后 Layer 1」逆序恢复；env 卸载经 RestoreAllFocusShields()（spec B2 防御性回收）兜底。
class ScopedBackgroundFocusShield {
 public:
  // allow_disable_enable=false 对应官方 Layer 1 独立护盾（0x180073db0，仅置 WS_EX_NOACTIVATE，
  // 供 PostMessage Key/Char/Scroll/Drag 等在 UWP/Chromium 上也不叠加 EnableWindow(FALSE) 的场景使用）；
  // allow_disable_enable=true（默认，保持与 W14c 既有调用点兼容）在满足 force_disable_enable 或
  // UWP/WinUI3/Chromium 顶层窗时叠加 Layer 2 EnableWindow(FALSE)（0x180074240）。
  // cancelled（回官方：台账 116 第六块，win 规格 §17.7.1 第 7 条）：取消标志。官方两个守卫的构造函数都接收
  // 它，并各自在自己的锁里读一次（Layer 1 在 0x180073e7b、Layer 2 在 0x180074338），已置位就不装那一层。
  // 缺省空指针＝不看标志，其余调用点行为不变。
  explicit ScopedBackgroundFocusShield(HWND root_hwnd, bool force_disable_enable = false,
                                       bool allow_disable_enable = true,
                                       const std::atomic<bool>* cancelled = nullptr);
  ~ScopedBackgroundFocusShield();
  ScopedBackgroundFocusShield(const ScopedBackgroundFocusShield&) = delete;
  ScopedBackgroundFocusShield& operator=(const ScopedBackgroundFocusShield&) = delete;

 private:
  HWND root_hwnd_ = nullptr;
  bool applied_noactivate_ = false;
  bool applied_disable_ = false;
  uint64_t noactivate_token_ = 0;
  uint64_t disable_token_ = 0;
};
void RestoreAllFocusShields();
bool IsUwpOrWinUi3Window(HWND hwnd);
bool IsChromiumTopWindow(HWND hwnd);

// —— W14 Surface / 菜单 / 窗口身份代次共享辅助（供 W14/W15 windowsOperationScene 复用） ——
// 官方 0x18000b6f0：按 (pid, tid, owner, visible, processCreationFiletime) 5 元组追踪窗口身份代次。
uint32_t QueryWindowIdentityGeneration(HWND hwnd);
// 官方 0x180016c00：跨主线程与子窗线程收集 GetGUIThreadInfo.hwndFocus，返回最深祖先深度的聚焦子窗。
HWND FocusedInputWindowOf(HWND hwnd);
// 官方 0x180014e40：菜单弹出窗反查前台宿主根窗（GetGUIThreadInfo.hwndMenuOwner → GW_OWNER 链≤8 → UIA RawViewWalker≤64）。
HWND FindMenuForegroundHostWindow(HWND menu_hwnd);
// 官方 0x180023b60（enumerateSurfacesForFrame 与 windowsOperationScene 0x18002a960 共用）：
// 6 个系统装饰类名精确匹配（SysShadow / Ghost / tooltips_class32 / #32769 / #32771 / #32772）。
bool IsSystemSurfaceClass(const std::wstring& class_name);
// 官方 0x180023cc0（enumerateSurfacesForFrame 与 windowsOperationScene 0x18002a960 共用）：
// 目标窗所属线程的 GetGUIThreadInfo.hwndFocus 其 GA_ROOT 等于该窗时返回 true。
bool HasFocusedDescendantInWindow(HWND hwnd);

// ax_win_uia.cc
// 借出 UIA 单例的独立持有引用（清理钩子释放全局引用后，调用方已取得的 ComPtr 仍存活）。
ComPtr<IUIAutomation> AcquireUia();
// 启动态门禁：g_startup_ok && g_uia != nullptr（官方各 AX 导出的统一准入条件）。
bool IsUiaReady();
// 元素宿主键："rt:<pid>:<id1-id2-…>"；GetRuntimeId 失败时降级 "ptr:<pid>:<HEX>"（官方 snprintf("ptr:%d:%p") 口径，
// 仅是字符串键）。
std::string ElementHostKey(DWORD pid, IUIAutomationElement* el);
// 登记完整 ref（含 ":generation:"）；同一 full_ref 重复登记保留首条（与 W10 一致）。
// 条目持有一份引用（登记时 AddRef）；调用方传入的引用仍归调用方。
void RegisterElementRef(const std::string& ref, IUIAutomationElement* el);
// 完整 ref 精确命中并在锁外以 get_CurrentProcessId > 0 验活（陈旧则摘除返回 nullptr），
// 命中返回已 AddRef 的元素（调用方负责 Release）。
IUIAutomationElement* LookupElementRef(const std::string& ref);
// 统一的 ref 解析入口（全工程唯一，对齐官方 0x18000c3a0）：严格按完整 ref 精确查表 + 验活，
// 不剥离 ":generation:<n>"、不回落宿主键、不做 UIA 树遍历回退，亦绝不做裸指针扫描。
IUIAutomationElement* ResolveElementByRefString(const std::string& ref);
// 释放 graveyard 里各条目持有的元素引用并清表。必须在 g_element_map_mutex 之外调用：
// 跨进程 UIA 代理的 Release 可能触发 RPC，持锁调用存在锁内重入死锁风险。
void ReleaseGraveyard(std::list<ElementCacheEntry>& graveyard);
// 仅解析 rt: 形态（保留纯文本校验辅助，供 SelectText 参数形态判定）。
std::optional<RefData> ParseRef(const std::string& refIn);
int QueryWindowGeneration(HWND hwnd);

// —— W11 env 清理钩子的分模块回收（ax_win_module.cc CleanupAddon 按序调用） ——
void ShutdownInputHolds();      // input_hook_win.cc：取消全部 HoldKey 并发送 KEYUP
void ShutdownGhostOverlay();    // ghost_cursor_win.cc：向覆盖窗投递 WM_CLOSE 回收消息线程
void ShutdownProvidedPaste();   // clipboard_win.cc：结束全部 ProvidedPaste 令牌并恢复剪贴板

// —— W11 活跃 HoldKey 登记（input_hook_win.cc；W15 升级为可取消的按住追踪） ——
uint64_t RegisterHeldChord(const AxChord& chord);
void ReleaseHeldChord(uint64_t hold_id);

// —— W15 低级输入钩子线程启停与前台回退点击（唯一实现在 input_hook_win.cc） ——
// 未在关停时起 WH_MOUSE_LL / WH_KEYBOARD_LL 消息线程，并初始化 dwExtraInfo tag；幂等（已有线程则直接返回）。
// 与官方一致为无条件启动（不设启动态门禁：Session 0 / 启动失败态亦挂装，monitor_ready = true）；若恰有一次
// 停止在进行，则有界陪等其结束再启动（起 / 停串行）。
void InitInputMonitorHooks();
// 向钩子线程投递 WM_QUIT 并有界等待其退出（超时则自行摘钩），随后关闭线程句柄；幂等（并发调用陪等先到者）。
// 等待期间不持生命周期锁：尚未完成发布的线程见到「停止进行中」即不发布直接退出，不会与停止方互等。
// 官方在 env 清理钩子与 cancelPendingInputHolds 中共用同一停机例程（0x180012ac0）。
void ShutdownInputMonitorHooks();
// setFocused 尾部回退点击（官方 0x18003ca20）：PerformClick(x, y, "left", 1, 无修饰, 无目标窗口, 空关联
// 证明)——仅经前台存在性与完整性门控，点击后光标归位。
bool PerformForegroundClick(double x, double y);

// —— W15 原生输入 → Ghost 光标叠加层回放端口（调用点与注册槽的唯一实现在 input_hook_win.cc） ——
// 官方在各输入成功点直接调用 Ghost 域的回放 helper：MoveAbs 尾部 0x18001b797 → 0x18005f0f0（moveTo / scrollAt
// 定位 / drag 每一步插值）；PerformClick 尾部 0x18001c30e → 0x18005f8e0（无会话）/ 0x18005fd70（有会话）；
// PostMessage 点击 0x180015d66 / 0x180015f9c / 0x18001611d 与拖动 0x18001a816 → 0x18005f390 / 0x18005fba0 /
// 0x18005f0f0。helper 的实现属 Ghost 域（门控 flagA || ZCODE_CUA_CURSOR_OVERLAY、requestSession 读取、
// EnqueueCommand 命令体），由 ghost_cursor_win.cc 经 SetNativeInputReplay 注册；未注册时全部回放为空操作。
// 回调在 input_hook_win.cc 的锁内被调用（MoveAbs 尾部持按住表锁，PerformClick 尾部持发送串行锁），
// 实现方不得回调任何 input_hook_win.cc 导出，也不得阻塞。
struct NativeInputReplay {
  void (*tracked_move)(double x, double y);  // 0x18005f0f0：原生光标移动落点（屏幕坐标）
  // 0x18005f8e0（session_utf8 == nullptr）/ 0x18005fd70（非空）：原生点击全部击中且修饰键全部抬起后的动作回放。
  // modifier_vk 为 10（无修饰键）或最后按下的修饰键 VK；pid 即 clickAtPoint 的第 6 参。
  void (*action)(double x, double y, int32_t pid, uint32_t modifier_vk, const char* session_utf8);
  // PostMessage 点击的三种结算（possibly_failed / sent / possibly_failed_target_changed）与拖动的每个插值点。
  // 官方在此按「session 非空 → 0x18005fba0(x, y, pid, hwnd)；否则 hwnd 非零 → 0x18005f390(x, y, pid, hwnd)；
  // 否则 pid 非零 → 0x18005f390(x, y, pid, 0)；否则 0x18005f0f0(x, y)」选择入口，该选择由实现方在回调内完成。
  // 本仓 PostMessage 导出不解析会话实参，session_utf8 恒为 nullptr（官方该路径的任务结构体带有会话串）。
  void (*post_message)(double x, double y, int32_t pid, int64_t window, const char* session_utf8);
  // 0x18005f640：命令类型 2（无 pid／hwnd／标志，带涟漪）。官方的调用点是命中测试工作类与 elementPatternCall
  // 工作类成功之后「会话、hwnd、pid 都没有」的那一支（0x18002ff75、0x180031719）、PerformClick 尾部的最后一支
  // （0x18001c38f）与导出 ghostShow（0x18006113c）。回官方：台账 116 第六块。本仓只被下面的
  // ReplayWorkerTrackedMoveRipple 读到，调用前判空。
  void (*tracked_move_ripple)(double x, double y);
};
// 注册回调表（传 nullptr 或重复调用即替换）。replay 须指向静态存储期对象、运行期不注销——读侧为无锁原子
// 指针，读到替换前后的任一值都必须有效。须在 Ghost 初始化路径调用一次；未调用即视为无回放。
void SetNativeInputReplay(const NativeInputReplay* replay) noexcept;
// 两个 UIA 工作类成功之后的回放（官方命中测试线程体 0x18002ff11–0x18002ff75、elementPatternCall 工作类
// 0x1800316bb–0x180031719；win 规格 §17.7.1 第 5 条）。分派在调用方（ax_win_uia.cc）：
//   会话串非空 → ReplayWorkerAction(x, y, pid, 串)         即 0x18005fd70；
//   否则 pid 非零 → ReplayWorkerAction(x, y, pid, nullptr)  即 0x18005f8e0(x, y, pid, 0, 0)；
//   否则         → ReplayWorkerTrackedMoveRipple(x, y)       即 0x18005f640。
// （命中测试在会话串为空而 hwnd 非零时也走第二行——类型 3 命令的 hwnd 与两个布尔位没有读者，见规格。）
// 门控（flagA || ZCODE_CUA_CURSOR_OVERLAY）在实现方；未注册时为空操作。
void ReplayWorkerAction(double x, double y, int32_t pid, const char* session_utf8);
void ReplayWorkerTrackedMoveRipple(double x, double y);

// screen_capture_win.cc
// W12 截图错误码（与官方 0x18006c430 跳转表及 windowsScreenCapture.ts 10 枚举逐项对齐）
enum class WgcCaptureError : int {
  kNone = 0,
  kUnsupported,
  kUnavailable,
  kBusy,
  kTimeout,
  kInvalidTarget,
  kTargetChanged,
  kTooLarge,
  kDeviceLost,
  kCaptureFailed,
  kEncodeFailed,
};
const char* WgcCaptureErrorName(WgcCaptureError err) noexcept;
// 纯映射函数（官方 0x180069b70）：DXGI_ERROR_DEVICE_{REMOVED,HUNG,RESET} → device_lost，
// E_ACCESSDENIED → unavailable，E_INVALIDARG → invalid_target，其余 → capture_failed。
WgcCaptureError MapWgcHresultToError(HRESULT hr) noexcept;
// WGC 运行时就绪门禁（官方 0x18006fbf0）：!(g_shutting_down || g_wgc_cancelled) → default 输入桌面 →
// 前台非锁屏 → GraphicsCaptureSession::IsSupported() → IGraphicsCaptureItemInterop 工厂可获取。
bool IsWgcCaptureRuntimeReady() noexcept;
// WGC 独立取消入口（对应官方 0x180046650 cancelPendingInputHolds 在 0x1800466a9 置位 0x1800c6077）：
// 仅置位 screen_capture_win.cc 私有原子标志并立即唤醒等待中的 WGC condition_variable，不写 g_shutting_down。
void CancelWgcCapture();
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
// cancel_all 粘滞标志（input_hook_win.cc）的只读访问，RestoreForegroundWindow 的等待用（win 规格 §18.4）。
bool InputCancelAllLatched();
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
// 官方 0x18005f010：当前的请求会话串（ghostSetRequestSession 写的那一个），在 Ghost 的状态锁里拷出来。
// hitTestInvokeAtPointAsync 与 elementPatternCallAsync 的入口在入队之前各取一次（win 规格 §17.7.1 第 4 条）。
std::string GhostGetRequestSession();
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
