// surface_menu_win.cc —— 顶层窗口枚举、双层防抢焦 RAII 护盾、FrameWindowContext（21 字段）、
// Surface 枚举（12 过滤规则 / 5 路归属 / keytip 簇）与 PostMessage 宿主策略矩阵（11 类名 × 6 动作）
//
// 官方 4.0.0 x64 反汇编对齐锚点：
// - 护盾 Layer 1 WS_EX_NOACTIVATE：0x180073db0 / 0x180073f70 / 0x180073bc0
// - 护盾 Layer 2 EnableWindow(FALSE)：0x180074240 / 0x180074400 / 0x180074070
// - 宿主识别与 classifyPostMessageDelivery：0x180073390 / 0x180073580 / 0x1800491c0 / 0x180073720
// - frameWindowContext（21 字段）：0x1800291e0..0x18002a95a + 0x18000b6f0 / 0x180014a50 / 0x180014ad0 /
//   0x18000b8f0 / 0x180014e40 / 0x180016c00 / 0x180023db0
// - enumerateSurfacesForFrame：0x1800240e0..0x180028329 + 0x180023b60 / 0x180023c50 / 0x180023cc0 / 0x180023d60

#include "ax_win_shared.h"

#include <oleauto.h>

#include <algorithm>
#include <cmath>
#include <condition_variable>
#include <cwchar>
#include <mutex>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace ax_win {

namespace {

// ============================================================================
// 基础字符串与窗口查询私有辅助
// ============================================================================

bool StartsWithW(const std::wstring& s, const wchar_t* prefix) {
  const size_t n = std::wcslen(prefix);
  return s.size() >= n && s.compare(0, n, prefix) == 0;
}

std::wstring GetWindowClassNameBuf(HWND hwnd, int max_chars) {
  if (!hwnd || max_chars <= 1) return {};
  std::vector<wchar_t> buf(static_cast<size_t>(max_chars), L'\0');
  const int len = GetClassNameW(hwnd, buf.data(), max_chars);
  if (len <= 0) return {};
  return std::wstring(buf.data(), static_cast<size_t>(len));
}

// 官方 0x180023a50：经 DynamicDwmGetWindowAttribute 查 DWMWA_CLOAKED 掩码（不静态导入 dwmapi）。
DWORD QueryCloakedMask(HWND hwnd) {
  DWORD cloaked = 0;
  if (SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked)))) {
    return cloaked;
  }
  return 0;
}

// 官方 0x18002a2ed / 0x18000b6f0 进程创建时间查询：失败时返回 false（供 frameWindowContext 省略
// process_start_time 键，以及 QueryWindowIdentityGeneration 身份元组使用）。
bool TryQueryProcessCreationFiletime(DWORD pid, ULONGLONG* out_ft) {
  if (out_ft) *out_ft = 0;
  if (pid == 0) return false;
  ScopedHandle proc(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!proc) return false;
  FILETIME create_ft{};
  FILETIME exit_ft{};
  FILETIME kernel_ft{};
  FILETIME user_ft{};
  if (!GetProcessTimes(proc.Get(), &create_ft, &exit_ft, &kernel_ft, &user_ft)) {
    return false;
  }
  if (out_ft) {
    *out_ft = (static_cast<ULONGLONG>(create_ft.dwHighDateTime) << 32) | create_ft.dwLowDateTime;
  }
  return true;
}

// 官方 0x180016b80：收集窗口自身及所有子窗口所属的非零唯一线程 ID。
void CollectUniqueWindowThreads(HWND root, std::vector<DWORD>* out_tids) {
  if (!root || !out_tids) return;
  auto push_unique = [out_tids](DWORD tid) {
    if (tid == 0) return;
    if (std::find(out_tids->begin(), out_tids->end(), tid) == out_tids->end()) {
      out_tids->push_back(tid);
    }
  };
  push_unique(GetWindowThreadProcessId(root, nullptr));
  EnumChildWindows(
      root,
      [](HWND child, LPARAM lp) -> BOOL {
        auto* tids = reinterpret_cast<std::vector<DWORD>*>(lp);
        const DWORD tid = GetWindowThreadProcessId(child, nullptr);
        if (tid != 0 && std::find(tids->begin(), tids->end(), tid) == tids->end()) {
          tids->push_back(tid);
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(out_tids));
}

// 官方 0x180023d60：沿 GW_OWNER 链最多追溯 8 跳，判断是否可达 root。
bool OwnerChainReaches(HWND hwnd, HWND root) {
  if (!hwnd || !root) return false;
  HWND cur = hwnd;
  for (int hop = 0; hop < 8 && cur != nullptr; ++hop) {
    cur = GetWindow(cur, GW_OWNER);
    if (!cur) return false;
    if (cur == root) return true;
  }
  return false;
}

// 官方 0x180014a50：通过 OBJID_CLIENT (-4) 查询弹出菜单窗口的 HMENU 并以 IsMenu 验真。
// 原因与依据：OBJID_MENU (-3) 对应顶层窗口菜单栏（会误把普通带菜单栏窗口判成菜单），
// 而弹出菜单窗（如 #32768）自身菜单句柄位于 OBJID_CLIENT（反汇编 0x180014a7b / 0x1800293e2 实证 edx=0xfffffffc）。
bool IsMenuWindowFast(HWND hwnd) {
  if (!hwnd) return false;
  MENUBARINFO mbi{};
  mbi.cbSize = sizeof(mbi);
  if (!GetMenuBarInfo(hwnd, OBJID_CLIENT, 0, &mbi)) return false;
  return mbi.hMenu != nullptr && IsMenu(mbi.hMenu) != FALSE;
}

// 官方 0x180023db0：沿 UIA RawViewWalker 向上最多 64 跳，记录遇到的最后一个非零原生窗口句柄。
HWND HighestNativeWindowAncestor(IUIAutomationTreeWalker* walker, IUIAutomationElement* start) {
  if (!walker || !start) return nullptr;
  ComPtr<IUIAutomationElement> cur;
  if (FAILED(walker->GetParentElement(start, cur.Put())) || !cur) {
    return nullptr;
  }
  HWND highest = nullptr;
  for (int hop = 0; hop < 64 && cur; ++hop) {
    UIA_HWND native_hwnd = nullptr;
    if (SUCCEEDED(cur->get_CurrentNativeWindowHandle(&native_hwnd)) && native_hwnd != nullptr) {
      highest = reinterpret_cast<HWND>(native_hwnd);
    }
    ComPtr<IUIAutomationElement> next;
    if (FAILED(walker->GetParentElement(cur.Get(), next.Put()))) {
      break;
    }
    cur = std::move(next);
  }
  return highest;
}

// 官方 0x18000b8f0：验证 UIA 菜单子元素确实归属 hwnd 对应的 UIA 子树（按 RuntimeId 重查 + CompareElements）。
bool MenuChildInHwndSubtree(IUIAutomation* uia, IUIAutomationElement* child, HWND hwnd) {
  if (!uia || !child || !hwnd) return false;
  SAFEARRAY* runtime_id = nullptr;
  if (FAILED(child->GetRuntimeId(&runtime_id)) || !runtime_id) return false;
  VARIANT var{};
  var.vt = static_cast<VARTYPE>(VT_I4 | VT_ARRAY);
  var.parray = runtime_id;
  ComPtr<IUIAutomationCondition> cond;
  const HRESULT cond_hr = uia->CreatePropertyCondition(UIA_RuntimeIdPropertyId, var, cond.Put());
  VariantClear(&var);  // 同时释放 runtime_id SAFEARRAY
  if (FAILED(cond_hr) || !cond) return false;

  ComPtr<IUIAutomationElement> root_elem;
  if (FAILED(uia->ElementFromHandle(hwnd, root_elem.Put())) || !root_elem) return false;
  ComPtr<IUIAutomationElement> found;
  if (FAILED(root_elem->FindFirst(TreeScope_Subtree, cond.Get(), found.Put())) || !found) {
    return false;
  }
  BOOL same = FALSE;
  return SUCCEEDED(uia->CompareElements(child, found.Get(), &same)) && same != FALSE;
}

// 官方 0x180014ad0：基于 UIA 判定自定义/WinUI/XAML 弹出菜单（ControlType 为 Menu/MenuBar，
// 或 Pane/Group 下存在同矩形的 Menu/MenuBar 后代且经 RuntimeId 归属验证）。
bool UiaMenuCheck(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* elem) {
  if (!uia || !hwnd || !elem) return false;
  CONTROLTYPEID control_type = 0;
  if (FAILED(elem->get_CurrentControlType(&control_type))) return false;
  if (control_type == UIA_MenuControlTypeId || control_type == UIA_MenuBarControlTypeId) {
    return true;
  }
  if (control_type != UIA_PaneControlTypeId && control_type != UIA_GroupControlTypeId) {
    return false;
  }

  VARIANT v_menu{};
  v_menu.vt = VT_I4;
  v_menu.lVal = UIA_MenuControlTypeId;
  ComPtr<IUIAutomationCondition> cond_menu;
  if (FAILED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, v_menu, cond_menu.Put())) ||
      !cond_menu) {
    return false;
  }

  VARIANT v_menubar{};
  v_menubar.vt = VT_I4;
  v_menubar.lVal = UIA_MenuBarControlTypeId;
  ComPtr<IUIAutomationCondition> cond_menubar;
  if (FAILED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, v_menubar,
                                          cond_menubar.Put())) ||
      !cond_menubar) {
    return false;
  }

  ComPtr<IUIAutomationCondition> or_cond;
  if (FAILED(uia->CreateOrCondition(cond_menu.Get(), cond_menubar.Get(), or_cond.Put())) ||
      !or_cond) {
    return false;
  }

  ComPtr<IUIAutomationElement> child;
  if (FAILED(elem->FindFirst(TreeScope_Descendants, or_cond.Get(), child.Put())) || !child) {
    return false;
  }

  RECT elem_rect{};
  RECT child_rect{};
  if (FAILED(elem->get_CurrentBoundingRectangle(&elem_rect)) ||
      FAILED(child->get_CurrentBoundingRectangle(&child_rect))) {
    return false;
  }
  if (elem_rect.right <= elem_rect.left || elem_rect.bottom <= elem_rect.top) return false;
  if (EqualRect(&elem_rect, &child_rect) == FALSE) return false;
  return MenuChildInHwndSubtree(uia, child.Get(), hwnd);
}

// 官方 0x180023c50：装饰过滤器豁免类（经典菜单 #32768 与对话框 #32770）。
bool IsMenuOrDialogClass(const std::wstring& cls) {
  return cls == L"#32768" || cls == L"#32770";
}

// ============================================================================
// 双层防抢焦护盾表（模块私有状态，严禁放头文件）
// ============================================================================

struct NoActivateShieldEntry {
  DWORD pid = 0;
  uint32_t count = 0;
  uint64_t token = 0;
  bool restore_clear_flag = false;
  bool removing = false;
};

struct DisableShieldEntry {
  DWORD pid = 0;
  uint32_t count = 0;
  uint64_t token = 0;
  bool was_enabled = false;
  bool removing = false;
};

std::mutex g_noactivate_shield_mutex;
std::condition_variable g_noactivate_shield_cv;
std::unordered_map<HWND, NoActivateShieldEntry> g_noactivate_shields;
uint64_t g_noactivate_token_seq = 0;

std::mutex g_disable_shield_mutex;
std::condition_variable g_disable_shield_cv;
std::unordered_map<HWND, DisableShieldEntry> g_disable_shields;
uint64_t g_disable_token_seq = 0;

// ============================================================================
// 窗口身份代次表（官方 0x18000b6f0，模块私有状态）
// ============================================================================

struct WindowIdentityTuple {
  DWORD pid = 0;
  DWORD tid = 0;
  HWND owner = nullptr;
  bool visible = false;
  ULONGLONG process_creation_ft = 0;

  bool operator==(const WindowIdentityTuple& other) const noexcept {
    return pid == other.pid && tid == other.tid && owner == other.owner &&
           visible == other.visible && process_creation_ft == other.process_creation_ft;
  }
};

struct WindowGenerationEntry {
  WindowIdentityTuple identity{};
  uint32_t generation = 0;
};

std::mutex g_window_gen_mutex;
std::unordered_map<HWND, WindowGenerationEntry> g_window_gen_map;
uint32_t g_window_gen_seq = 0;

// ============================================================================
// PostMessage 宿主分类核心（官方 0x180073720）
// ============================================================================

enum class PostMessageActionKind : int {
  kMouseClick = 0,
  kMouseMove = 1,
  kMouseScroll = 2,
  kKeystroke = 3,
  kKeyCombo = 4,
  kTextInput = 5,
};

bool HasEmbeddedChromiumChild(HWND hwnd) {
  bool found = false;
  EnumChildWindows(
      hwnd,
      [](HWND child, LPARAM lp) -> BOOL {
        if (IsChromiumTopWindow(child)) {
          *reinterpret_cast<bool*>(lp) = true;
          return FALSE;
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&found));
  return found;
}

struct PostMessageDeliveryDecision {
  bool deliverable = true;
  const char* host = "unknown";
};

PostMessageDeliveryDecision ClassifyPostMessageCore(HWND hwnd, PostMessageActionKind kind) {
  if (!hwnd) {
    return {false, "invalid_hwnd"};
  }
  if (IsChromiumTopWindow(hwnd)) {
    // 官方 0x180073750：Chromium 顶层窗全部 6 种 PostMessage 动作均判 dropped。
    return {false, "chromium"};
  }

  const bool has_embedded_chromium = HasEmbeddedChromiumChild(hwnd);
  const std::wstring cls = GetWindowClassNameBuf(hwnd, 256);
  const bool is_wpf = StartsWithW(cls, L"HwndWrapper");

  if (has_embedded_chromium) {
    const char* host = is_wpf ? "embedded_chromium_wpf" : "embedded_chromium";
    const bool deliverable = (kind == PostMessageActionKind::kMouseClick ||
                              kind == PostMessageActionKind::kKeystroke ||
                              kind == PostMessageActionKind::kTextInput);
    return {deliverable, host};
  }

  if (is_wpf) {
    if (kind == PostMessageActionKind::kMouseScroll) {
      return {true, "wpf"};
    }
    if (kind == PostMessageActionKind::kKeystroke || kind == PostMessageActionKind::kKeyCombo) {
      HWND target_root = GetAncestor(hwnd, GA_ROOT);
      HWND fg = GetForegroundWindow();
      HWND fg_root = fg ? GetAncestor(fg, GA_ROOT) : nullptr;
      const bool fg_same = (target_root != nullptr && fg_root != nullptr && target_root == fg_root);
      return {fg_same, "wpf"};
    }
    return {false, "wpf"};
  }

  if (cls == L"TkTopLevel" || StartsWithW(cls, L"TkTopLevel.")) {
    const bool deliverable = (kind != PostMessageActionKind::kKeystroke &&
                              kind != PostMessageActionKind::kKeyCombo &&
                              kind != PostMessageActionKind::kTextInput);
    return {deliverable, "tk"};
  }

  if (StartsWithW(cls, L"gdkWindow") || StartsWithW(cls, L"gdkSurface")) {
    return {kind != PostMessageActionKind::kMouseClick, "gtk"};
  }

  if (StartsWithW(cls, L"SAL")) {
    const bool deliverable = (kind != PostMessageActionKind::kKeystroke &&
                              kind != PostMessageActionKind::kKeyCombo);
    return {deliverable, "vcl"};
  }

  if (IsUwpOrWinUi3Window(hwnd)) {
    return {true, "winui3_exempt"};
  }

  return {true, "unknown"};
}

// 将正整数 double 转为 HWND（官方 0x1800493ff..0x180049440 / 0x180029300..0x18002932a 2^63 分段口径）。
HWND PositiveDoubleToHwnd(double value) {
  constexpr double kTwoPow63 = 9223372036854775808.0;
  constexpr double kTwoPow64 = 18446744073709551616.0;
  uint64_t raw = 0;
  if (value >= kTwoPow64) {
    // 边界值 2^64：官方减 2^63 后仍 >= 2^63 跳过加 2^63 并截断为 0 → 落入 invalid_hwnd。
    raw = 0;
  } else if (value >= kTwoPow63) {
    raw = static_cast<uint64_t>(static_cast<int64_t>(value - kTwoPow63)) + 0x8000000000000000ULL;
  } else {
    raw = static_cast<uint64_t>(static_cast<int64_t>(value));
  }
  return reinterpret_cast<HWND>(static_cast<uintptr_t>(raw));
}

}  // namespace

// ============================================================================
// 跨 TU 窗口条目与 AppEntry 序列化（保持 W11 已验收行为）
// ============================================================================

WindowEntry MakeWindowEntry(HWND hwnd) {
  WindowEntry e;
  e.hwnd = hwnd;
  e.title = WindowTextOf(hwnd);
  GetWindowThreadProcessId(hwnd, &e.pid);
  e.rect = GetExtendedWindowRect(hwnd);
  e.exe_path = ProcessImagePathK32(e.pid);
  std::wstring packaged;
  if (TryGetPackagedAumid(hwnd, &packaged)) e.aumid = std::move(packaged);
  return e;
}

Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active) {
  auto obj = Napi::Object::New(env);
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(e.pid)));
  obj.Set("name", e.title.empty() ? Napi::Value(env.Null())
                                  : Napi::Value(Napi::String::New(env, Narrow(e.title))));
  obj.Set("bundle_id", e.exe_path.empty() ? Napi::Value(env.Null())
                                          : Napi::Value(Napi::String::New(env, Narrow(e.exe_path))));
  obj.Set("aumid",
          e.aumid.empty() ? env.Null() : Napi::Value(Napi::String::New(env, Narrow(e.aumid))));
  obj.Set("active", Napi::Boolean::New(env, active));
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(e.hwnd))));
  return obj;
}

Napi::Object BuildWindowObject(Napi::Env env, HWND hwnd, uint32_t index, bool* out_skip) {
  if (out_skip) *out_skip = false;
  auto obj = Napi::Object::New(env);
  RECT r{};
  if (!TryGetValidWindowRect(hwnd, &r)) {
    if (out_skip) *out_skip = true;
    return obj;
  }
  const std::wstring title = WindowTextOf(hwnd);
  DWORD win_pid = 0;
  GetWindowThreadProcessId(hwnd, &win_pid);
  HWND fg = GetForegroundWindow();
  DWORD fg_pid = 0;
  if (fg) GetWindowThreadProcessId(fg, &fg_pid);
  int cloaked = 0;
  (void)DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked));

  obj.Set("index", Napi::Number::New(env, static_cast<double>(index)));
  obj.Set("title", title.empty() ? Napi::Value(env.Null())
                                 : Napi::Value(Napi::String::New(env, Narrow(title))));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  obj.Set("main", Napi::Boolean::New(env, win_pid != 0 && fg != nullptr && win_pid == fg_pid));
  obj.Set("focused", Napi::Boolean::New(env, hwnd == fg));
  obj.Set("cloaked", Napi::Boolean::New(env, cloaked != 0));
  obj.Set("minimized", Napi::Boolean::New(env, IsIconic(hwnd) != FALSE));
  return obj;
}

// ============================================================================
// W14 跨 TU 护盾契约与共享辅助实现
// ============================================================================

bool IsUwpOrWinUi3Window(HWND hwnd) {
  // 官方 0x180073390：精确匹配 3 个 UWP / WinUI3 顶层类名。
  if (!hwnd) return false;
  const std::wstring cls = GetWindowClassNameBuf(hwnd, 256);
  return cls == L"ApplicationFrameWindow" || cls == L"Windows.UI.Core.CoreWindow" ||
         cls == L"WinUIDesktopWin32WindowClass";
}

bool IsChromiumTopWindow(HWND hwnd) {
  // 官方 0x180073580：前缀匹配 Chrome_WidgetWin_ / CefBrowser（修正 W10 误写的 yChrome_WidgetWin_）。
  if (!hwnd) return false;
  const std::wstring cls = GetWindowClassNameBuf(hwnd, 256);
  return StartsWithW(cls, L"Chrome_WidgetWin_") || StartsWithW(cls, L"CefBrowser");
}

ScopedBackgroundFocusShield::ScopedBackgroundFocusShield(HWND root_hwnd, bool force_disable_enable,
                                                         bool allow_disable_enable,
                                                         const std::atomic<bool>* cancelled) {
  if (!root_hwnd) return;
  HWND resolved = GetAncestor(root_hwnd, GA_ROOT);
  if (!resolved) resolved = root_hwnd;
  if (!IsWindow(resolved)) return;

  DWORD pid = 0;
  if (GetWindowThreadProcessId(resolved, &pid) == 0 || pid == 0) return;
  root_hwnd_ = resolved;

  // 取消标志已置位就不装（回官方：台账 116 第六块，win 规格 §17.7.1 第 7 条）。官方两个守卫的构造函数各在自己
  // 的锁里读一次——守卫 A 在 0x180073e7b、守卫 B 在 0x180074338——所以下面两层各自在持锁之后判，不在锁外判。
  // cancelled 为空指针的调用点（其余全部）与原先完全一样。
  const auto cancel_set = [cancelled]() {
    return cancelled != nullptr && cancelled->load(std::memory_order_acquire);
  };

  // Layer 1：WS_EX_NOACTIVATE（官方 0x180073db0），支持并发引用计数与 removing 等待。
  {
    std::unique_lock<std::mutex> lock(g_noactivate_shield_mutex);
    if (!cancel_set()) {
      g_noactivate_shield_cv.wait(lock, [resolved]() {
        const auto it = g_noactivate_shields.find(resolved);
        return it == g_noactivate_shields.end() || !it->second.removing;
      });
      auto& entry = g_noactivate_shields[resolved];
      if (entry.count == 0 || entry.pid != pid) {
        entry.pid = pid;
        entry.count = 0;
        entry.token = ++g_noactivate_token_seq;
        entry.removing = false;
        const LONG_PTR ex = GetWindowLongPtrW(resolved, GWL_EXSTYLE);
        const bool had_noactivate = (ex & static_cast<LONG_PTR>(WS_EX_NOACTIVATE)) != 0;
        entry.restore_clear_flag = !had_noactivate;
        if (!had_noactivate) {
          SetWindowLongPtrW(resolved, GWL_EXSTYLE, ex | static_cast<LONG_PTR>(WS_EX_NOACTIVATE));
        }
      }
      ++entry.count;
      noactivate_token_ = entry.token;
      applied_noactivate_ = true;
    }
  }

  // Layer 2：EnableWindow(FALSE)（官方 0x180074240），仅在允许禁用且（强制模式或 UWP/WinUI3/Chromium
  // 顶层窗）时启用；allow_disable_enable=false 时严格退化为官方独立 Layer 1 护盾（0x180073db0）。
  if (allow_disable_enable &&
      (force_disable_enable || IsUwpOrWinUi3Window(resolved) || IsChromiumTopWindow(resolved))) {
    std::unique_lock<std::mutex> lock(g_disable_shield_mutex);
    if (!cancel_set()) {
      g_disable_shield_cv.wait(lock, [resolved]() {
        const auto it = g_disable_shields.find(resolved);
        return it == g_disable_shields.end() || !it->second.removing;
      });
      auto& entry = g_disable_shields[resolved];
      if (entry.count == 0 || entry.pid != pid) {
        entry.pid = pid;
        entry.count = 0;
        entry.token = ++g_disable_token_seq;
        entry.removing = false;
        entry.was_enabled = (IsWindowEnabled(resolved) != FALSE);
        EnableWindow(resolved, FALSE);
      }
      ++entry.count;
      disable_token_ = entry.token;
      applied_disable_ = true;
    }
  }
}

ScopedBackgroundFocusShield::~ScopedBackgroundFocusShield() {
  // 逆序恢复：先 Layer 2 (EnableWindow)，再 Layer 1 (WS_EX_NOACTIVATE)；Win32 恢复调用均在锁外执行，
  // 防止跨线程 WM_ENABLE / WM_STYLECHANGING 回调重入或死锁。
  if (applied_disable_ && root_hwnd_) {
    bool do_restore = false;
    DWORD saved_pid = 0;
    bool was_enabled = false;
    {
      std::lock_guard<std::mutex> lock(g_disable_shield_mutex);
      const auto it = g_disable_shields.find(root_hwnd_);
      if (it != g_disable_shields.end() && it->second.token == disable_token_ &&
          it->second.count > 0) {
        --it->second.count;
        if (it->second.count == 0) {
          it->second.removing = true;
          saved_pid = it->second.pid;
          was_enabled = it->second.was_enabled;
          do_restore = true;
        }
      }
    }
    if (do_restore) {
      if (IsWindow(root_hwnd_)) {
        DWORD cur_pid = 0;
        if (GetWindowThreadProcessId(root_hwnd_, &cur_pid) != 0 && cur_pid == saved_pid) {
          EnableWindow(root_hwnd_, was_enabled ? TRUE : FALSE);
        }
      }
      {
        std::lock_guard<std::mutex> lock(g_disable_shield_mutex);
        const auto it = g_disable_shields.find(root_hwnd_);
        if (it != g_disable_shields.end() && it->second.token == disable_token_) {
          g_disable_shields.erase(it);
        }
      }
      g_disable_shield_cv.notify_all();
    }
  }

  if (applied_noactivate_ && root_hwnd_) {
    bool do_restore = false;
    DWORD saved_pid = 0;
    bool clear_flag = false;
    {
      std::lock_guard<std::mutex> lock(g_noactivate_shield_mutex);
      const auto it = g_noactivate_shields.find(root_hwnd_);
      if (it != g_noactivate_shields.end() && it->second.token == noactivate_token_ &&
          it->second.count > 0) {
        --it->second.count;
        if (it->second.count == 0) {
          it->second.removing = true;
          saved_pid = it->second.pid;
          clear_flag = it->second.restore_clear_flag;
          do_restore = true;
        }
      }
    }
    if (do_restore) {
      if (clear_flag && IsWindow(root_hwnd_)) {
        DWORD cur_pid = 0;
        if (GetWindowThreadProcessId(root_hwnd_, &cur_pid) != 0 && cur_pid == saved_pid) {
          const LONG_PTR ex = GetWindowLongPtrW(root_hwnd_, GWL_EXSTYLE);
          SetWindowLongPtrW(root_hwnd_, GWL_EXSTYLE,
                            ex & ~static_cast<LONG_PTR>(WS_EX_NOACTIVATE));
        }
      }
      {
        std::lock_guard<std::mutex> lock(g_noactivate_shield_mutex);
        const auto it = g_noactivate_shields.find(root_hwnd_);
        if (it != g_noactivate_shields.end() && it->second.token == noactivate_token_) {
          g_noactivate_shields.erase(it);
        }
      }
      g_noactivate_shield_cv.notify_all();
    }
  }
}

void RestoreAllFocusShields() {
  // spec B2 防御性卸载回收（由 CleanupAddon 第 [6] 步调用）：先恢复 EnableWindow，再清 WS_EX_NOACTIVATE。
  std::vector<std::pair<HWND, DisableShieldEntry>> disable_snapshot;
  {
    std::lock_guard<std::mutex> lock(g_disable_shield_mutex);
    disable_snapshot.reserve(g_disable_shields.size());
    for (const auto& kv : g_disable_shields) {
      disable_snapshot.push_back(kv);
    }
    g_disable_shields.clear();
  }
  g_disable_shield_cv.notify_all();

  for (const auto& [hwnd, entry] : disable_snapshot) {
    if (!IsWindow(hwnd)) continue;
    DWORD cur_pid = 0;
    if (GetWindowThreadProcessId(hwnd, &cur_pid) != 0 && cur_pid == entry.pid) {
      EnableWindow(hwnd, entry.was_enabled ? TRUE : FALSE);
    }
  }

  std::vector<std::pair<HWND, NoActivateShieldEntry>> noact_snapshot;
  {
    std::lock_guard<std::mutex> lock(g_noactivate_shield_mutex);
    noact_snapshot.reserve(g_noactivate_shields.size());
    for (const auto& kv : g_noactivate_shields) {
      noact_snapshot.push_back(kv);
    }
    g_noactivate_shields.clear();
  }
  g_noactivate_shield_cv.notify_all();

  for (const auto& [hwnd, entry] : noact_snapshot) {
    if (!entry.restore_clear_flag || !IsWindow(hwnd)) continue;
    DWORD cur_pid = 0;
    if (GetWindowThreadProcessId(hwnd, &cur_pid) != 0 && cur_pid == entry.pid) {
      const LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
      SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex & ~static_cast<LONG_PTR>(WS_EX_NOACTIVATE));
    }
  }
}

uint32_t QueryWindowIdentityGeneration(HWND hwnd) {
  // 官方 0x18000b6f0：按 (pid, tid, owner, visible, processCreationFiletime) 5 元组追踪窗口身份代次；
  // 同一 HWND 只要 5 元组不变即复用代次，任一分量变化（含 HWND 复用/重归属/显隐切换）即递增代次。
  if (!hwnd || !IsWindow(hwnd)) return 0;
  WindowIdentityTuple id{};
  id.tid = GetWindowThreadProcessId(hwnd, &id.pid);
  id.owner = GetWindow(hwnd, GW_OWNER);
  id.visible = (IsWindow(hwnd) != FALSE) && (IsWindowVisible(hwnd) != FALSE);
  (void)TryQueryProcessCreationFiletime(id.pid, &id.process_creation_ft);

  std::lock_guard<std::mutex> lock(g_window_gen_mutex);
  const auto it = g_window_gen_map.find(hwnd);
  if (it != g_window_gen_map.end() && it->second.identity == id) {
    return it->second.generation;
  }
  const uint32_t next_gen = ++g_window_gen_seq;
  g_window_gen_map[hwnd] = WindowGenerationEntry{id, next_gen};
  return next_gen;
}

HWND FocusedInputWindowOf(HWND hwnd) {
  // 官方 0x180016c00：枚举窗口主线程及所有子窗线程的 GetGUIThreadInfo.hwndFocus，
  // 仅保留属于 hwnd 自身或其后代（IsChild）的句柄，按向上回溯到 hwnd 的深度（上限 64）取最深者。
  if (!hwnd || !IsWindow(hwnd)) return nullptr;
  std::vector<DWORD> tids;
  CollectUniqueWindowThreads(hwnd, &tids);

  HWND best = nullptr;
  int best_depth = -1;
  for (DWORD tid : tids) {
    GUITHREADINFO gti{};
    gti.cbSize = sizeof(gti);
    if (!GetGUIThreadInfo(tid, &gti) || !gti.hwndFocus) continue;
    HWND focus = gti.hwndFocus;
    if (focus != hwnd && !IsChild(hwnd, focus)) continue;
    int depth = 0;
    HWND cur = focus;
    while (cur != hwnd && depth < 64) {
      ++depth;
      cur = GetAncestor(cur, GA_PARENT);
      if (!cur) break;
    }
    if (depth > best_depth) {
      best_depth = depth;
      best = focus;
    }
  }
  return best;
}

HWND FindMenuForegroundHostWindow(HWND menu_hwnd) {
  // 官方 0x180014e40：三路反查菜单弹出窗的前台宿主根窗（fg_root）：
  // 1) GetGUIThreadInfo(tid(menu)).hwndMenuOwner 根窗 == fg_root；
  // 2) GW_OWNER 链最多 8 跳中任一节点根窗 == fg_root；
  // 3) UIA RawViewWalker 向上最多 64 跳最高原生窗口祖先的根窗 == fg_root。
  if (!menu_hwnd) return nullptr;
  HWND fg = GetForegroundWindow();
  HWND fg_root = fg ? GetAncestor(fg, GA_ROOT) : nullptr;
  if (!fg_root || !IsWindowVisible(menu_hwnd)) return nullptr;

  const DWORD menu_tid = GetWindowThreadProcessId(menu_hwnd, nullptr);
  if (menu_tid != 0) {
    GUITHREADINFO gti{};
    gti.cbSize = sizeof(gti);
    if (GetGUIThreadInfo(menu_tid, &gti) && gti.hwndMenuOwner != nullptr) {
      if (GetAncestor(gti.hwndMenuOwner, GA_ROOT) == fg_root) {
        return fg_root;
      }
    }
  }

  HWND owner = GetWindow(menu_hwnd, GW_OWNER);
  for (int hop = 0; hop < 8 && owner != nullptr; ++hop) {
    if (GetAncestor(owner, GA_ROOT) == fg_root) {
      return fg_root;
    }
    owner = GetWindow(owner, GW_OWNER);
  }

  ComPtr<IUIAutomation> uia = AcquireUia();
  if (uia) {
    ComPtr<IUIAutomationTreeWalker> walker;
    ComPtr<IUIAutomationElement> menu_elem;
    if (SUCCEEDED(uia->get_RawViewWalker(walker.Put())) && walker &&
        SUCCEEDED(uia->ElementFromHandle(menu_hwnd, menu_elem.Put())) && menu_elem) {
      HWND host = HighestNativeWindowAncestor(walker.Get(), menu_elem.Get());
      if (host != nullptr && GetAncestor(host, GA_ROOT) == fg_root) {
        return fg_root;
      }
    }
  }
  return nullptr;
}

bool IsSystemSurfaceClass(const std::wstring& class_name) {
  // 官方 0x180023b60（两张 3 项宽串表 0x1800aee70 + 0x1800ae878，enumerateSurfacesForFrame 与
  // windowsOperationScene 0x18002a960 共用）。
  static const wchar_t* const kSystemClasses[] = {
      L"SysShadow", L"Ghost", L"tooltips_class32", L"#32769", L"#32771", L"#32772",
  };
  for (const wchar_t* s : kSystemClasses) {
    if (class_name == s) return true;
  }
  return false;
}

bool HasFocusedDescendantInWindow(HWND hwnd) {
  // 官方 0x180023cc0（enumerateSurfacesForFrame 与 windowsOperationScene 0x18002a960 共用）。
  if (!hwnd) return false;
  const DWORD tid = GetWindowThreadProcessId(hwnd, nullptr);
  if (tid == 0) return false;
  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  if (!GetGUIThreadInfo(tid, &gti) || !gti.hwndFocus) return false;
  return GetAncestor(gti.hwndFocus, GA_ROOT) == hwnd;
}

// ============================================================================
// 5 个 Surface / Menu / 前台协调 N-API 导出实现
// ============================================================================

Napi::Value FrameWindowContext(const Napi::CallbackInfo& info) {
  // 官方 0x1800291e0..0x18002a95a：全 21 字段（17 顶层 + 4 嵌套 input）逐项对齐。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();
  const double raw = info[0].As<Napi::Number>().DoubleValue();
  constexpr double kMaxSafeInt = 9007199254740991.0;  // 2^53 - 1（官方 0x1800afe08）
  if (!std::isfinite(raw) || std::floor(raw) != raw || !(raw > 0.0) || raw > kMaxSafeInt) {
    return env.Null();
  }

  HWND hwnd = PositiveDoubleToHwnd(raw);
  const uint32_t generation = QueryWindowIdentityGeneration(hwnd);
  if (!hwnd || !IsWindow(hwnd)) return env.Null();
  if (GetAncestor(hwnd, GA_ROOT) != hwnd) return env.Null();

  DWORD pid = 0;
  (void)GetWindowThreadProcessId(hwnd, &pid);
  const std::wstring img = ProcessImagePathK32(pid);
  if (pid == 0 || img.empty()) return env.Null();

  RECT r{};
  if (!TryGetValidWindowRect(hwnd, &r)) return env.Null();

  bool is_menu = IsMenuWindowFast(hwnd);
  bool is_modal = false;
  ComPtr<IUIAutomation> uia = AcquireUia();
  if (uia) {
    ComPtr<IUIAutomationElement> elem;
    if (SUCCEEDED(uia->ElementFromHandle(hwnd, elem.Put())) && elem) {
      if (!is_menu && UiaMenuCheck(uia.Get(), hwnd, elem.Get())) {
        is_menu = true;
      }
      ComPtr<IUIAutomationWindowPattern> win_pat;
      if (SUCCEEDED(elem->GetCurrentPatternAs(UIA_WindowPatternId,
                                              __uuidof(IUIAutomationWindowPattern),
                                              reinterpret_cast<void**>(win_pat.Put()))) &&
          win_pat) {
        BOOL modal = FALSE;
        if (SUCCEEDED(win_pat->get_CurrentIsModal(&modal))) {
          is_modal = (modal != FALSE);
        }
      }
    }
  }

  const DWORD tid = GetWindowThreadProcessId(hwnd, nullptr);
  const bool minimized = (IsIconic(hwnd) != FALSE);
  const bool visible =
      (IsWindowVisible(hwnd) != FALSE) && !minimized && (QueryCloakedMask(hwnd) == 0);
  HWND owner = GetWindow(hwnd, GW_OWNER);
  HWND focused_input = FocusedInputWindowOf(hwnd);

  auto obj = Napi::Object::New(env);
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  obj.Set("window_generation", Napi::Number::New(env, static_cast<double>(generation)));
  obj.Set("producer_id", Napi::String::New(env, GetProducerId()));
  obj.Set("minimized", Napi::Boolean::New(env, minimized));
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
  obj.Set("tid", Napi::Number::New(env, static_cast<double>(tid)));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(img)));
  obj.Set("owner_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(owner))));
  obj.Set("focused_input_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(focused_input))));
  obj.Set("enabled", Napi::Boolean::New(env, IsWindowEnabled(hwnd) != FALSE));
  obj.Set("visible", Napi::Boolean::New(env, visible));
  obj.Set("is_modal", Napi::Boolean::New(env, is_modal));
  obj.Set("is_menu", Napi::Boolean::New(env, is_menu));
  if (is_menu) {
    HWND host = FindMenuForegroundHostWindow(hwnd);
    obj.Set("menu_foreground_host_window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(host))));
  }
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));

  ULONGLONG creation_ft = 0;
  if (TryQueryProcessCreationFiletime(pid, &creation_ft)) {
    obj.Set("process_start_time", Napi::String::New(env, std::to_string(creation_ft)));
  }

  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  if (GetGUIThreadInfo(tid, &gti)) {
    auto input = Napi::Object::New(env);
    input.Set(
        "active",
        Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndActive))));
    input.Set(
        "focus",
        Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndFocus))));
    input.Set(
        "capture",
        Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndCapture))));
    input.Set("menu_owner",
              Napi::Number::New(
                  env, static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndMenuOwner))));
    obj.Set("input", input);
  }
  return obj;
}

Napi::Value GetForegroundRootWindowId(const Napi::CallbackInfo& info) {
  // 官方 0x180046fa0：启动失败态直接返回 0，不探测前台窗口。
  if (!g_startup_ok.load(std::memory_order_acquire)) {
    return Napi::Number::New(info.Env(), 0.0);
  }
  HWND fg = GetForegroundWindow();
  HWND root = fg ? GetAncestor(fg, GA_ROOT) : nullptr;
  return Napi::Number::New(
      info.Env(), static_cast<double>(reinterpret_cast<uintptr_t>(root ? root : fg)));
}

Napi::Value RestoreForegroundWindow(const Napi::CallbackInfo& info) {
  // 官方 x64 0x180047120、arm64 0x180054b60（win 规格 §18.4）。两个参数是 (prev, target)——Helper JS 的调用点是
  // adapter.restoreForegroundWindow(previousRoot, targetRoot)：把前台还原成 prev，前提是当前前台正是 target；返回值是
  // 「还原之后前台确实是 prev」。修复前这里设的是第二个参数（当时的前台窗），等于没有还原却返回 true；真机对拍里
  // 官方 false（30.9 毫秒）、我方 true（0.2 毫秒）就是这一处（台账 117 第一批）。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);  // 0x180047162
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) return Napi::Boolean::New(env, false);
  const double raw_prev = info[0].As<Napi::Number>().DoubleValue();
  const double raw_target = info[1].As<Napi::Number>().DoubleValue();
  const double raws[2] = {raw_prev, raw_target};
  for (const double raw : raws) {
    // 两个数各查三条（0x180047298–0x1800472fa）：有限（_dclass > 0 即 NaN／±Inf）、整数（trunc(x) == x，向零取整：
    // x64 是 roundsd 0xb、arm64 是 frintz）、正数。
    if (!std::isfinite(raw) || std::trunc(raw) != raw || !(raw > 0.0)) return Napi::Boolean::New(env, false);
  }
  constexpr double kTwoPow64 = 18446744073709551616.0;
  const auto to_hwnd = [](double raw) -> HWND {
    // 转成 64 位句柄（x64 0x180047300–0x180047361、arm64 fcvtzu）。不小于 2^64 的数官方两架构各落一个必然不是窗口的
    // 值（x64 0x8000000000000000、arm64 0xFFFFFFFFFFFFFFFF），结果都是 false；这里取 0 走同一条 false 路径。
    if (raw >= kTwoPow64) return nullptr;
    return reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<uint64_t>(raw)));
  };
  const HWND prev = to_hwnd(raw_prev);
  if (!IsWindow(prev)) return Napi::Boolean::New(env, false);  // 0x180047336
  const HWND target = to_hwnd(raw_target);
  if (prev == target) return Napi::Boolean::New(env, false);  // 0x180047364
  if (GetForegroundWindow() != target) return Napi::Boolean::New(env, false);  // 0x18004736d：不尝试
  for (int attempt = 0; attempt < 2; ++attempt) {
    if (attempt > 0) {
      // 第二轮之前先等（0x180047388–0x1800473cb）：截止期是 GetTickCount64() + 12，单次 Sleep 不超过 10 毫秒，
      // cancel_all 粘滞标志（0x1800c6070）置位就不再等。
      const ULONGLONG deadline = GetTickCount64() + 12;
      for (ULONGLONG now = GetTickCount64(); now < deadline; now = GetTickCount64()) {
        if (InputCancelAllLatched()) break;
        const ULONGLONG remaining = deadline - now;
        Sleep(static_cast<DWORD>(remaining > 10 ? 10 : remaining));
      }
    }
    HWND fg = GetForegroundWindow();  // 0x1800473cd
    if (!fg) {
      // 0x180047423：官方先取一次本线程 id，结果没有用到。
      (void)GetCurrentThreadId();
      SetForegroundWindow(prev);
      continue;
    }
    const DWORD fg_thread = GetWindowThreadProcessId(fg, nullptr);
    const DWORD this_thread = GetCurrentThreadId();
    // 0x1800473f2–0x180047429：前台线程为 0、是自己、或挂不上输入队列时直接设。
    if (!fg_thread || fg_thread == this_thread || !AttachThreadInput(this_thread, fg_thread, TRUE)) {
      SetForegroundWindow(prev);
      continue;
    }
    SetForegroundWindow(prev);  // 0x18004740d
    AttachThreadInput(this_thread, fg_thread, FALSE);  // 0x18004741b
  }
  return Napi::Boolean::New(env, GetForegroundWindow() == prev);  // 0x18004743d
}

Napi::Value ClassifyPostMessageDelivery(const Napi::CallbackInfo& info) {
  // 官方 0x1800491c0 + 0x180073720：
  // 1) 参数校验失败、动作类型非法、hwnd 非有限正整数（含 0、负数、NaN/Inf、小数、> 2^64）一律返回 false；
  //    实证依据（win97 zero-hwnd DIFF）：官方 0x1800493e6 以 comisd xmm7(0.0), xmm6; jae → false，
  //    故 [0, "mouse_click"] 返回布尔 false；仅在 core 入口收到 nullptr（如 x == 2^64 截断为 0）时
  //    才返回 {delivery:"dropped", host:"invalid_hwnd"}。
  // 2) 11 类名 × 6 动作 = 54 格策略矩阵与官方 0x180073720 逐分支一致。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsStr(info[1])) {
    return Napi::Boolean::New(env, false);
  }

  const double raw = info[0].As<Napi::Number>().DoubleValue();
  const std::string kind_str = info[1].As<Napi::String>().Utf8Value();
  PostMessageActionKind kind{};
  if (kind_str == "mouse_click") {
    kind = PostMessageActionKind::kMouseClick;
  } else if (kind_str == "mouse_move") {
    kind = PostMessageActionKind::kMouseMove;
  } else if (kind_str == "mouse_scroll") {
    kind = PostMessageActionKind::kMouseScroll;
  } else if (kind_str == "keystroke") {
    kind = PostMessageActionKind::kKeystroke;
  } else if (kind_str == "key_combo") {
    kind = PostMessageActionKind::kKeyCombo;
  } else if (kind_str == "text_input") {
    kind = PostMessageActionKind::kTextInput;
  } else {
    return Napi::Boolean::New(env, false);
  }

  constexpr double kTwoPow64 = 18446744073709551616.0;  // 0x43f0000000000000
  if (!std::isfinite(raw) || std::floor(raw) != raw || !(raw > 0.0) || raw > kTwoPow64) {
    return Napi::Boolean::New(env, false);
  }

  HWND hwnd = PositiveDoubleToHwnd(raw);
  const PostMessageDeliveryDecision decision = ClassifyPostMessageCore(hwnd, kind);
  auto obj = Napi::Object::New(env);
  obj.Set("delivery", Napi::String::New(env, decision.deliverable ? "deliverable" : "dropped"));
  obj.Set("host", Napi::String::New(env, decision.host));
  return obj;
}

Napi::Value EnumerateSurfacesForFrame(const Napi::CallbackInfo& info) {
  // 官方 0x1800240e0..0x180028329：
  // 1) 启动门禁 IsUiaReady() 先于参数校验（不满足 → null）；
  // 2) 非双数字参数 → TypeError("enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers")；
  // 3) 全量 EnumWindows（不按可见性过滤）0-based Z-order 索引作为 layer，写入 surfaces[i].layer 与
  //    independent_candidates[i].layer（修复 W10 layer=6/10 vs 官方 26/29 的根因）；
  // 4) 12 条过滤规则按官方顺序执行，5 条 decorative:* 记入按首次出现类名保序的 decorative_summaries；
  // 5) 5 路归属（presentation_root / owner_chain≤8 / menu_thread_parent / uia_ancestor≤64 / child_window）；
  // 6) 未归属窗口按 CompareStringOrdinal(..., TRUE) 比对同 exe 路径区分 independent_candidates 与 unattributed_other_exe。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env, "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers");
  }

  const int32_t pid_arg = info[0].As<Napi::Number>().Int32Value();
  if (pid_arg <= 0) return env.Null();
  const DWORD root_pid = static_cast<DWORD>(pid_arg);

  const double raw_root = info[1].As<Napi::Number>().DoubleValue();
  constexpr double kMaxSafeInt = 9007199254740991.0;  // 2^53 - 1
  if (!std::isfinite(raw_root) || std::floor(raw_root) != raw_root || !(raw_root > 0.0) ||
      raw_root > kMaxSafeInt) {
    return env.Null();
  }
  HWND root = PositiveDoubleToHwnd(raw_root);
  if (!root || !IsWindow(root)) return env.Null();
  DWORD actual_root_pid = 0;
  (void)GetWindowThreadProcessId(root, &actual_root_pid);
  if (actual_root_pid != root_pid) return env.Null();

  // 官方 0x1800242af：参数与目标窗校验通过后再挂 ScopedDpiAwareness。
  ScopedDpiAwareness dpi_guard;

  struct CandidateRecord {
    HWND hwnd = nullptr;
    DWORD pid = 0;
    DWORD tid = 0;
    std::wstring cls;
    std::wstring title;
    RECT bounds{};
    int layer = 0;
    DWORD ex_style = 0;
    bool exempt = false;
  };

  struct AttributedSurface {
    HWND hwnd = nullptr;
    DWORD pid = 0;
    DWORD tid = 0;
    std::wstring cls;
    std::wstring title;
    RECT bounds{};
    int layer = 0;
    const char* surface_kind = "";
    const char* relation = "";
  };

  struct FilteredRecord {
    HWND hwnd = nullptr;
    std::wstring cls;
    DWORD pid = 0;
    std::string reason;
  };

  struct DecorativeSummary {
    std::wstring cls;
    int count = 0;
    HWND representative = nullptr;
  };

  std::vector<CandidateRecord> survivors;
  std::vector<FilteredRecord> filtered_list;
  std::vector<DecorativeSummary> decorative_summaries;

  auto record_decorative = [&decorative_summaries](const std::wstring& cls, HWND hwnd) {
    for (auto& item : decorative_summaries) {
      if (item.cls == cls) {
        ++item.count;
        return;
      }
    }
    decorative_summaries.push_back(DecorativeSummary{cls, 1, hwnd});
  };

  auto push_filtered = [&filtered_list](HWND hwnd, const std::wstring& cls, DWORD pid,
                                        std::string reason) {
    filtered_list.push_back(FilteredRecord{hwnd, cls, pid, std::move(reason)});
  };

  // 全量 Z-order 枚举（不过滤可见性），确保 layer 与官方 0-based 序号一致。
  std::vector<HWND> all_windows;
  EnumWindows(
      [](HWND h, LPARAM lp) -> BOOL {
        reinterpret_cast<std::vector<HWND>*>(lp)->push_back(h);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&all_windows));

  // Pass 1：逐窗执行 11 条单窗过滤规则（第 12 条 keytip_cluster 在 Pass 2 执行）。
  for (size_t idx = 0; idx < all_windows.size(); ++idx) {
    HWND hwnd = all_windows[idx];
    const int layer = static_cast<int>(idx);

    if (!IsWindowVisible(hwnd)) {
      DWORD wpid = 0;
      (void)GetWindowThreadProcessId(hwnd, &wpid);
      push_filtered(hwnd, GetWindowClassNameBuf(hwnd, 64), wpid, "mandatory:invisible");
      continue;
    }

    const DWORD style = static_cast<DWORD>(GetWindowLongW(hwnd, GWL_STYLE));
    if ((style & WS_CHILD) != 0) {
      DWORD wpid = 0;
      (void)GetWindowThreadProcessId(hwnd, &wpid);
      push_filtered(hwnd, GetWindowClassNameBuf(hwnd, 64), wpid, "mandatory:child");
      continue;
    }

    RECT client{};
    (void)GetClientRect(hwnd, &client);
    if ((client.right - client.left) <= 0 || (client.bottom - client.top) <= 0) {
      DWORD wpid = 0;
      (void)GetWindowThreadProcessId(hwnd, &wpid);
      push_filtered(hwnd, GetWindowClassNameBuf(hwnd, 64), wpid, "mandatory:no_client");
      continue;
    }

    const std::wstring cls = GetWindowClassNameBuf(hwnd, 64);
    DWORD wpid = 0;
    const DWORD wtid = GetWindowThreadProcessId(hwnd, &wpid);

    const DWORD cloaked = QueryCloakedMask(hwnd);
    if (cloaked != 0) {
      push_filtered(hwnd, cls, wpid, "cloaked:" + std::to_string(cloaked));
      continue;
    }

    if (IsIconic(hwnd)) {
      push_filtered(hwnd, cls, wpid, "minimized");
      continue;
    }

    CandidateRecord rec{};
    rec.hwnd = hwnd;
    rec.pid = wpid;
    rec.tid = wtid;
    rec.cls = cls;
    rec.title = WindowTextOf(hwnd);
    rec.layer = layer;
    rec.ex_style = static_cast<DWORD>(GetWindowLongW(hwnd, GWL_EXSTYLE));

    if (!TryGetValidWindowRect(hwnd, &rec.bounds)) {
      push_filtered(hwnd, rec.cls, rec.pid, "mandatory:no_geometry");
      continue;
    }

    if (hwnd == root) {
      rec.exempt = true;
      survivors.push_back(std::move(rec));
      continue;
    }

    if (IsSystemSurfaceClass(rec.cls)) {
      push_filtered(hwnd, rec.cls, rec.pid, "system_class");
      continue;
    }

    const bool exempt = IsMenuOrDialogClass(rec.cls) || HasFocusedDescendantInWindow(hwnd);
    if (!exempt) {
      const bool layered = (rec.ex_style & WS_EX_LAYERED) != 0;
      if (layered && (rec.ex_style & WS_EX_TRANSPARENT) != 0) {
        record_decorative(rec.cls, hwnd);
        push_filtered(hwnd, rec.cls, rec.pid, "decorative:layered_clickthrough");
        continue;
      }

      HWND owner = GetWindow(hwnd, GW_OWNER);
      if (layered && owner != nullptr && IsWindowVisible(owner) &&
          (owner == root || OwnerChainReaches(owner, root)) &&
          (GetWindow(hwnd, GW_HWNDNEXT) == owner || GetWindow(hwnd, GW_HWNDPREV) == owner)) {
        RECT orect{};
        if (TryGetValidWindowRect(owner, &orect)) {
          const LONG deltas[4] = {
              orect.left - rec.bounds.left,
              orect.top - rec.bounds.top,
              rec.bounds.right - orect.right,
              rec.bounds.bottom - orect.bottom,
          };
          bool all_in_range = true;
          bool any_positive = false;
          for (LONG d : deltas) {
            if (static_cast<uint32_t>(d) > 32u) {
              all_in_range = false;
            }
            if (d > 0) {
              any_positive = true;
            }
          }
          if (all_in_range && any_positive) {
            record_decorative(rec.cls, hwnd);
            push_filtered(hwnd, rec.cls, rec.pid, "decorative:shadow_geometry");
            continue;
          }
        }
      }

      const int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
      const int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
      const int vx_end = vx + GetSystemMetrics(SM_CXVIRTUALSCREEN);
      const int vy_end = vy + GetSystemMetrics(SM_CYVIRTUALSCREEN);
      if (rec.bounds.right <= vx || rec.bounds.bottom <= vy || rec.bounds.left >= vx_end ||
          rec.bounds.top >= vy_end) {
        record_decorative(rec.cls, hwnd);
        push_filtered(hwnd, rec.cls, rec.pid, "decorative:offscreen");
        continue;
      }

      if (layered && GetWindow(hwnd, GW_OWNER) != root) {
        record_decorative(rec.cls, hwnd);
        push_filtered(hwnd, rec.cls, rec.pid, "decorative:shadow_owner_form");
        continue;
      }
    }

    rec.exempt = exempt;
    survivors.push_back(std::move(rec));
  }

  // Pass 2：第 12 条过滤规则 decorative:keytip_cluster（官方 0x180024b58..0x180025006）。
  // 同 (class_name, title, GW_OWNER) 簇且全员 WS_EX_NOACTIVATE、client 宽高 <= 40、成员数 >= 2 时，
  // 保留包围盒面积最大者（首个最大值），其余全部过滤为 decorative:keytip_cluster。
  {
    const size_t n = survivors.size();
    std::vector<bool> visited(n, false);
    std::vector<bool> dropped(n, false);
    bool any_dropped = false;

    auto is_small_noactivate = [](const CandidateRecord& r) -> bool {
      if ((r.ex_style & WS_EX_NOACTIVATE) == 0) return false;
      RECT rc{};
      (void)GetClientRect(r.hwnd, &rc);
      return (rc.right - rc.left) <= 40 && (rc.bottom - rc.top) <= 40;
    };

    for (size_t i = 0; i < n; ++i) {
      if (visited[i] || survivors[i].hwnd == root || survivors[i].exempt) continue;
      HWND owner_i = GetWindow(survivors[i].hwnd, GW_OWNER);
      bool all_small_noact = is_small_noactivate(survivors[i]);
      std::vector<size_t> cluster;

      for (size_t j = 0; j < n; ++j) {
        if (survivors[j].hwnd == root || survivors[j].exempt) continue;
        if (survivors[j].cls != survivors[i].cls) continue;
        if (survivors[j].title != survivors[i].title) continue;
        if (GetWindow(survivors[j].hwnd, GW_OWNER) != owner_i) continue;
        visited[j] = true;
        cluster.push_back(j);
        if (!is_small_noactivate(survivors[j])) {
          all_small_noact = false;
        }
      }

      if (!all_small_noact || cluster.size() < 2) continue;
      size_t best_idx = cluster[0];
      int64_t best_area = 0;
      for (size_t k : cluster) {
        const RECT& b = survivors[k].bounds;
        const int64_t area =
            static_cast<int64_t>(b.bottom - b.top) * static_cast<int64_t>(b.right - b.left);
        if (area > best_area) {
          best_area = area;
          best_idx = k;
        }
      }
      for (size_t k : cluster) {
        if (k == best_idx) continue;
        dropped[k] = true;
        any_dropped = true;
        record_decorative(survivors[k].cls, survivors[k].hwnd);
        push_filtered(survivors[k].hwnd, survivors[k].cls, survivors[k].pid,
                      "decorative:keytip_cluster");
      }
    }

    if (any_dropped) {
      std::vector<CandidateRecord> compacted;
      compacted.reserve(n);
      for (size_t i = 0; i < n; ++i) {
        if (!dropped[i]) compacted.push_back(std::move(survivors[i]));
      }
      survivors = std::move(compacted);
    }
  }

  // Pass 3：5 路归属（presentation_root → owner_chain → menu_thread_parent → uia_ancestor → child_window）。
  std::vector<AttributedSurface> out_surfaces;
  std::vector<HWND> frame_hwnds = {root};
  std::vector<CandidateRecord> unattributed;

  auto contains_hwnd = [](const std::vector<HWND>& list, HWND target) -> bool {
    return std::find(list.begin(), list.end(), target) != list.end();
  };

  auto emit_attributed = [&out_surfaces](const CandidateRecord& rec, const char* surface_kind,
                                         const char* relation) {
    out_surfaces.push_back(AttributedSurface{rec.hwnd, rec.pid, rec.tid, rec.cls, rec.title,
                                             rec.bounds, rec.layer, surface_kind, relation});
  };

  // 路 1 & 路 2：presentation_root 与 owner_chain (≤ 8 跳)
  std::vector<CandidateRecord> owned_popups;
  for (auto& rec : survivors) {
    if (rec.hwnd == root) {
      emit_attributed(rec, "window", "presentation_root");
    } else if (OwnerChainReaches(rec.hwnd, root)) {
      owned_popups.push_back(std::move(rec));
    } else {
      unattributed.push_back(std::move(rec));
    }
  }
  for (const auto& rec : owned_popups) {
    frame_hwnds.push_back(rec.hwnd);
    emit_attributed(rec, "owned_popup", "owner_chain");
  }

  // 路 3：menu_thread_parent（收集 root 及已归属 owner_chain 弹窗的全部主/子线程 ID，
  // 查 GetGUIThreadInfo.hwndMenuOwner，匹配同 tid + IsMenuWindowFast + menuOwner 根窗在 frame_hwnds）。
  {
    std::vector<DWORD> frame_tids;
    for (HWND fh : frame_hwnds) {
      CollectUniqueWindowThreads(fh, &frame_tids);
    }

    struct MenuThreadHit {
      DWORD tid = 0;
      HWND menu_owner = nullptr;
    };
    std::vector<MenuThreadHit> menu_hits;
    for (DWORD tid : frame_tids) {
      GUITHREADINFO gti{};
      gti.cbSize = sizeof(gti);
      if (GetGUIThreadInfo(tid, &gti) && gti.hwndMenuOwner != nullptr) {
        menu_hits.push_back(MenuThreadHit{tid, gti.hwndMenuOwner});
      }
    }

    if (!menu_hits.empty() && !unattributed.empty()) {
      std::vector<CandidateRecord> still_unattributed;
      still_unattributed.reserve(unattributed.size());
      for (auto& rec : unattributed) {
        bool matched = false;
        for (const auto& hit : menu_hits) {
          if (hit.tid != rec.tid) continue;
          if (!IsMenuWindowFast(rec.hwnd)) continue;
          HWND owner_root = GetAncestor(hit.menu_owner, GA_ROOT);
          if (owner_root != nullptr && contains_hwnd(frame_hwnds, owner_root)) {
            matched = true;
            break;
          }
        }
        if (matched) {
          frame_hwnds.push_back(rec.hwnd);
          emit_attributed(rec, "menu_popup", "menu_thread_parent");
        } else {
          still_unattributed.push_back(std::move(rec));
        }
      }
      unattributed = std::move(still_unattributed);
    }
  }

  // 路 4：uia_ancestor（沿 RawViewWalker 向上 ≤ 64 跳，不动点迭代，总 UIA 查询预算 64 次）。
  if (!unattributed.empty()) {
    ComPtr<IUIAutomation> uia = AcquireUia();
    ComPtr<IUIAutomationTreeWalker> walker;
    if (uia && SUCCEEDED(uia->get_RawViewWalker(walker.Put())) && walker) {
      int uia_budget = 0;
      while (uia_budget < 64 && !unattributed.empty()) {
        bool progressed = false;
        std::vector<CandidateRecord> pending;
        pending.reserve(unattributed.size());
        for (auto& rec : unattributed) {
          if (uia_budget >= 64) {
            pending.push_back(std::move(rec));
            continue;
          }
          ComPtr<IUIAutomationElement> elem;
          if (FAILED(uia->ElementFromHandle(rec.hwnd, elem.Put())) || !elem) {
            pending.push_back(std::move(rec));
            continue;
          }
          ++uia_budget;
          HWND host = HighestNativeWindowAncestor(walker.Get(), elem.Get());
          if (host != nullptr &&
              (GetAncestor(host, GA_ROOT) == root ||
               (host != rec.hwnd && contains_hwnd(frame_hwnds, host)))) {
            progressed = true;
            frame_hwnds.push_back(rec.hwnd);
            emit_attributed(rec, "menu_popup", "uia_ancestor");
          } else {
            pending.push_back(std::move(rec));
          }
        }
        unattributed = std::move(pending);
        if (!progressed) break;
      }
    }
  }

  // Pass 4：未归属窗口按 CompareStringOrdinal(..., TRUE) 同 exe 路径划分
  // independent_candidates 与 filtered("unattributed_other_exe")。
  std::vector<CandidateRecord> independent_candidates;
  if (!unattributed.empty()) {
    std::vector<std::wstring> same_exe_paths;
    auto add_unique_exe = [&same_exe_paths](const std::wstring& path) {
      if (path.empty()) return;
      for (const auto& existing : same_exe_paths) {
        if (CompareStringOrdinal(existing.c_str(), -1, path.c_str(), -1, TRUE) == CSTR_EQUAL) {
          return;
        }
      }
      same_exe_paths.push_back(path);
    };

    add_unique_exe(ProcessImagePathK32(root_pid));
    for (const auto& surf : out_surfaces) {
      if (surf.pid != 0 && surf.pid != root_pid) {
        add_unique_exe(ProcessImagePathK32(surf.pid));
      }
    }

    for (auto& rec : unattributed) {
      DWORD cur_pid = 0;
      (void)GetWindowThreadProcessId(rec.hwnd, &cur_pid);
      const std::wstring exe = ProcessImagePathK32(cur_pid);
      bool same_exe = false;
      if (!exe.empty()) {
        for (const auto& allowed : same_exe_paths) {
          if (CompareStringOrdinal(allowed.c_str(), -1, exe.c_str(), -1, TRUE) == CSTR_EQUAL) {
            same_exe = true;
            break;
          }
        }
      }
      if (same_exe) {
        independent_candidates.push_back(std::move(rec));
      } else {
        push_filtered(rec.hwnd, rec.cls, rec.pid, "unattributed_other_exe");
      }
    }
  }

  // 路 5：child_window / parent_chain（跨进程直接可见子窗，layer = -1）。
  {
    struct ChildCtx {
      HWND root = nullptr;
      DWORD root_pid = 0;
      std::vector<HWND> hits;
    } child_ctx{root, root_pid, {}};

    EnumChildWindows(
        root,
        [](HWND child, LPARAM lp) -> BOOL {
          auto* c = reinterpret_cast<ChildCtx*>(lp);
          if (GetAncestor(child, GA_PARENT) != c->root) return TRUE;
          if (!IsWindowVisible(child)) return TRUE;
          DWORD cpid = 0;
          (void)GetWindowThreadProcessId(child, &cpid);
          if (cpid == 0 || cpid == c->root_pid) return TRUE;
          c->hits.push_back(child);
          return TRUE;
        },
        reinterpret_cast<LPARAM>(&child_ctx));

    for (HWND child : child_ctx.hits) {
      RECT cr{};
      if (!TryGetValidWindowRect(child, &cr)) continue;
      DWORD cpid = 0;
      const DWORD ctid = GetWindowThreadProcessId(child, &cpid);
      out_surfaces.push_back(AttributedSurface{child, cpid, ctid, GetWindowClassNameBuf(child, 64),
                                               WindowTextOf(child), cr, -1, "child_window",
                                               "parent_chain"});
    }
  }

  // 序列化：键序严格对齐官方（surfaces → independent_candidates → decorative_summaries → filtered）。
  auto js_surfaces = Napi::Array::New(env, out_surfaces.size());
  for (size_t i = 0; i < out_surfaces.size(); ++i) {
    const auto& s = out_surfaces[i];
    auto obj = Napi::Object::New(env);
    obj.Set("window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(s.hwnd))));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(s.pid)));
    obj.Set("tid", Napi::Number::New(env, static_cast<double>(s.tid)));
    obj.Set("class_name", Napi::String::New(env, Narrow(s.cls)));
    obj.Set("title", s.title.empty() ? Napi::Value(env.Null())
                                     : Napi::Value(Napi::String::New(env, Narrow(s.title))));
    obj.Set("bounds", BoundsArray(env, s.bounds.left, s.bounds.top, s.bounds.right - s.bounds.left,
                                  s.bounds.bottom - s.bounds.top));
    obj.Set("layer", Napi::Number::New(env, static_cast<double>(s.layer)));
    obj.Set("surface_kind", Napi::String::New(env, s.surface_kind));
    obj.Set("relation", Napi::String::New(env, s.relation));
    js_surfaces.Set(static_cast<uint32_t>(i), obj);
  }

  auto js_candidates = Napi::Array::New(env, independent_candidates.size());
  for (size_t i = 0; i < independent_candidates.size(); ++i) {
    const auto& c = independent_candidates[i];
    auto obj = Napi::Object::New(env);
    obj.Set("window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(c.hwnd))));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(c.pid)));
    obj.Set("class_name", Napi::String::New(env, Narrow(c.cls)));
    obj.Set("title", c.title.empty() ? Napi::Value(env.Null())
                                     : Napi::Value(Napi::String::New(env, Narrow(c.title))));
    obj.Set("bounds", BoundsArray(env, c.bounds.left, c.bounds.top, c.bounds.right - c.bounds.left,
                                  c.bounds.bottom - c.bounds.top));
    obj.Set("layer", Napi::Number::New(env, static_cast<double>(c.layer)));
    obj.Set("attribution_failure", Napi::String::New(env, "no_owner_no_uia_no_menu_state"));
    js_candidates.Set(static_cast<uint32_t>(i), obj);
  }

  auto js_decorative = Napi::Array::New(env, decorative_summaries.size());
  for (size_t i = 0; i < decorative_summaries.size(); ++i) {
    const auto& d = decorative_summaries[i];
    auto obj = Napi::Object::New(env);
    obj.Set("label", Napi::String::New(env, Narrow(d.cls) + " ×" + std::to_string(d.count)));
    obj.Set("count", Napi::Number::New(env, static_cast<double>(d.count)));
    obj.Set("representative_window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(d.representative))));
    js_decorative.Set(static_cast<uint32_t>(i), obj);
  }

  auto js_filtered = Napi::Array::New(env, filtered_list.size());
  for (size_t i = 0; i < filtered_list.size(); ++i) {
    const auto& f = filtered_list[i];
    auto obj = Napi::Object::New(env);
    obj.Set("window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(f.hwnd))));
    obj.Set("class_name", Napi::String::New(env, Narrow(f.cls)));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(f.pid)));
    obj.Set("reason", Napi::String::New(env, f.reason));
    js_filtered.Set(static_cast<uint32_t>(i), obj);
  }

  auto result = Napi::Object::New(env);
  result.Set("surfaces", js_surfaces);
  result.Set("independent_candidates", js_candidates);
  result.Set("decorative_summaries", js_decorative);
  result.Set("filtered", js_filtered);
  return result;
}

}  // namespace ax_win
