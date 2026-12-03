// input_hook_win.cc —— 全局输入注入、PostMessage 5 路投递与 windowsOperationScene

#include "ax_win_shared.h"

#include <oleauto.h>

#include <cctype>
#include <climits>
#include <cmath>
#include <condition_variable>
#include <cstdlib>
#include <map>
#include <memory>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <vector>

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

// {ok:false, error:"<code>"}：官方 5 个 PostMessage* 导出入口的同步拒绝对象
// （Click 0x18003e471 / Key、Scroll、Drag 经 0x180038380 / Char 0x180036fc0）。
Napi::Object PmError(Napi::Env env, const char* err) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("error", Napi::String::New(env, err));
  return obj;
}

// ============================================================================
// PostMessage 5 路公共设施（W14b，逐分支对齐官方 4.0.0 x64 反汇编）
// ============================================================================

// —— 官方 .rdata 错误码字面量（0x1800ac920..0x1800aca48）——
constexpr char kPmInvalidTarget[] = "invalid_target";
constexpr char kPmRefused[] = "refused";
constexpr char kPmInvalidCoordinates[] = "invalid_coordinates";
constexpr char kPmInvalidButton[] = "invalid_button";
constexpr char kPmInvalidChord[] = "invalid_chord";
constexpr char kPmInvalidDirection[] = "invalid_direction";
constexpr char kPmInvalidAmount[] = "invalid_amount";
constexpr char kPmEmptyText[] = "empty_text";
constexpr char kPmScreenToClientFailed[] = "screen_to_client_failed";
constexpr char kPmOutOfRange[] = "out_of_range";
constexpr char kPmFocusMissing[] = "focus_missing";
constexpr char kPmMenuHitMismatch[] = "menu_hit_mismatch";
constexpr char kPmForeignChild[] = "foreign_child";
constexpr char kPmFailed[] = "failed";
constexpr char kPmPossiblyFailed[] = "possibly_failed";
constexpr char kPmPossiblyFailedTargetChanged[] = "possibly_failed_target_changed";
constexpr char kPmWorkerFailed[] = "worker_failed";

// Worker 线程内的投递结论（官方 run 函数的 {bool ok; std::string error} 返回结构）。
struct PostOutcome {
  bool ok = false;
  std::string error;
};

// 官方 OnOK（Click 0x180016690、Char/Scroll 0x180017cd0、Key 0x180019160、Drag 0x18001b200）：
// Promise 以普通对象结算——ok 取执行结论，error 仅在非空时挂载；绝不 reject。
Napi::Object BuildPostOutcomeObject(Napi::Env env, const PostOutcome& outcome) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, outcome.ok));
  if (!outcome.error.empty()) {
    obj.Set("error", Napi::String::New(env, outcome.error));
  }
  return obj;
}

// —— 入口同步校验（官方 Key 0x180037e8a..0x180037f22、Scroll 0x18003887d..0x180038918 同构）——
// 数值形态：有限（指数位 != 0x7ff）、整值（取整后自等）、> 0、<= upper；常量 0x1800afe18 = 2^64，
// 0x1800afe00 = 2^32-1。
constexpr double kPmMaxWindowId = 18446744073709551616.0;
constexpr double kPmMaxPid = 4294967295.0;

bool PmIdInRange(double v, double upper) {
  return std::isfinite(v) && std::trunc(v) == v && v > 0.0 && v <= upper;
}

// 官方 cvttsd2si + 2^63 修正（0x180037f41..0x180037f6b）的语义等价实现：避免 C++ 对越界 double
// 直接转 uint64 的未定义行为（windowId == 2^64 时官方结果为 0）。
uint64_t PmU64OfIntegral(double v) {
  const double kTwoPow63 = 9223372036854775808.0;
  if (v >= kTwoPow63) {
    const double low = v - kTwoPow63;
    return low >= kTwoPow63 ? 0u : (static_cast<uint64_t>(low) | 0x8000000000000000ull);
  }
  return static_cast<uint64_t>(v);
}

HWND PmHwndOf(double window_id) {
  return reinterpret_cast<HWND>(static_cast<uintptr_t>(PmU64OfIntegral(window_id)));
}

DWORD PmPidOf(double pid) { return static_cast<DWORD>(PmU64OfIntegral(pid)); }

// 修复：Win32 GetWindowThreadProcessId 返回值为线程 ID（TID），进程 ID（PID）通过第二出参返回。
DWORD PmWindowPid(HWND hwnd) {
  DWORD pid = 0;
  GetWindowThreadProcessId(hwnd, &pid);
  return pid;
}

// Key / Char / Scroll / Drag 入口（Key 0x180037f95..0x180037ffc）：句柄非空、IsWindow、属主 pid 一致、
// 可见，且 exstyle & (WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW) != WS_EX_TOOLWINDOW（纯工具窗拒投）。
bool PmTargetEntryValid(HWND hwnd, DWORD pid) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  if (PmWindowPid(hwnd) != pid) return false;
  if (!IsWindowVisible(hwnd)) return false;
  const LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
  return (static_cast<ULONG_PTR>(ex) & (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW;
}

// Click 入口（0x18003e113..0x18003e16f）：句柄非空、IsWindow、属主 pid 一致、可见，且必须自身即根窗口；
// 无 exstyle 约束。
bool PmClickTargetEntryValid(HWND hwnd, DWORD pid) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  if (PmWindowPid(hwnd) != pid) return false;
  if (!IsWindowVisible(hwnd)) return false;
  return GetAncestor(hwnd, GA_ROOT) == hwnd;
}

// Worker 线程内的目标复验（各 run 函数入口与收尾，如 0x18001537c..0x1800153b5、0x180015b20..0x180015b5c）：
// 仅要求句柄非空、IsWindow、属主 pid 一致。
bool PmTargetAlive(HWND hwnd, DWORD pid) {
  return hwnd && IsWindow(hwnd) && PmWindowPid(hwnd) == pid;
}

// 官方 UIPI 相对提权门禁（0x1800153bb..0x180015451）：取窗口属主 pid → OpenProcess(
// PROCESS_QUERY_LIMITED_INFORMATION) 读目标完整性 RID，再读自身 RID；任一步失败或 targetRid > selfRid
// 即 refused（UIPI：低完整性进程向更高完整性窗口投递会被系统静默丢弃）。
// 自身 RID 优先复用 W11 的 g_self_integrity_rid（InitModule 已读取），未读到时按官方现读自身令牌。
bool PmUipiRefused(DWORD pid) {
  DWORD self_rid = g_self_integrity_rid.load(std::memory_order_acquire);
  if (!g_self_integrity_queried.load(std::memory_order_acquire) &&
      !QueryProcessIntegrityRid(GetCurrentProcess(), &self_rid)) {
    return true;
  }
  DWORD target_rid = 0;
  return !QueryPidIntegrityRid(pid, &target_rid) || target_rid > self_rid;
}

// —— per-window 串行队列（官方 0x180015040 / 0x1800151d0）——
// 以目标根 HWND 为键的进程级登记表：全局互斥量保护查表，队列内 mutex + 条件变量 + busy 标志实现
// 「同一窗口同一时刻只有一个投递在途」，避免并发消息交错；登记项不随窗口销毁回收（官方同）。
struct PmWindowQueue {
  std::mutex mutex;
  std::condition_variable wake;
  bool busy = false;
};

std::mutex g_pm_queue_mutex;
std::unordered_map<HWND, std::shared_ptr<PmWindowQueue>> g_pm_queues;

std::shared_ptr<PmWindowQueue> AcquirePmWindowQueue(HWND root) {
  std::lock_guard<std::mutex> lock(g_pm_queue_mutex);
  std::shared_ptr<PmWindowQueue>& slot = g_pm_queues[root];
  if (!slot) slot = std::make_shared<PmWindowQueue>();
  return slot;
}

class ScopedPmWindowQueue {
 public:
  explicit ScopedPmWindowQueue(HWND hwnd)
      : queue_(AcquirePmWindowQueue(hwnd ? GetAncestor(hwnd, GA_ROOT) : nullptr)) {
    std::unique_lock<std::mutex> lock(queue_->mutex);
    queue_->wake.wait(lock, [this] { return !queue_->busy; });
    queue_->busy = true;
  }
  ~ScopedPmWindowQueue() {
    {
      std::lock_guard<std::mutex> lock(queue_->mutex);
      queue_->busy = false;
    }
    queue_->wake.notify_all();
  }
  ScopedPmWindowQueue(const ScopedPmWindowQueue&) = delete;
  ScopedPmWindowQueue& operator=(const ScopedPmWindowQueue&) = delete;

 private:
  std::shared_ptr<PmWindowQueue> queue_;
};

// 官方等待形态（如 0x180015a53..0x180015a9d）：以 GetTickCount64 轮询、单次 Sleep <= 10ms，
// 关停标志（官方 0x1800c6070）置位即提前返回，避免 env 清理期间工作线程久睡。
void PmWait(DWORD ms) {
  const ULONGLONG deadline = GetTickCount64() + ms;
  for (;;) {
    if (g_shutting_down.load(std::memory_order_acquire)) return;
    const ULONGLONG now = GetTickCount64();
    if (now >= deadline) return;
    const ULONGLONG remaining = deadline - now;
    Sleep(static_cast<DWORD>(remaining > 10 ? 10 : remaining));
  }
}

// 官方各 run 函数逐条 PostMessageW 并以返回值驱动 sentCount 状态机。本工程约定（spec
// win32-cua §284 / 台账 D1）：每次实际送达即 MarkMutation()——官方此处的送达记录是光标叠加层回放
// （0x18005fba0 族，受 ZCODE_CUA_CURSOR_OVERLAY 门控）而非序号，g_mutation_sequence 只写不读，
// 不改变任何对外形态。
bool PmPost(HWND target, UINT msg, WPARAM wp, LPARAM lp) {
  const BOOL posted = PostMessageW(target, msg, wp, lp);
  if (posted) MarkMutation();
  return posted != FALSE;
}

LPARAM PmMakeLParam(LONG x, LONG y) {
  const UINT low_x = static_cast<UINT16>(x);
  const UINT low_y = static_cast<UINT16>(y);
  return static_cast<LPARAM>((low_y << 16) | low_x);
}

bool PmInInt16Range(LONG v) {
  return (static_cast<uint32_t>(v) + 0x8000u) <= 0xffffu;
}

// 官方坐标取整与范围校验（Click 0x180015457..0x1800154d6、Drag 0x18001a136..0x18001a238）：
// round 后须落在 [INT32_MIN, INT32_MAX]。
bool PmRoundCoord(double v, LONG* out) {
  if (!std::isfinite(v)) return false;
  const double r = std::round(v);
  if (r < -2147483648.0 || r > 2147483647.0) return false;
  *out = static_cast<LONG>(r);
  return true;
}

// 投递收尾复验（Click 0x180015b20、Char 0x18001778d、Key 0x180018aaf、Scroll 0x180019944、
// Drag 0x18001aa20）：消息已全部送达后目标失效 → ok:true + possibly_failed_target_changed。
PostOutcome PmFinish(PostOutcome out, HWND hwnd, DWORD pid) {
  out.ok = true;
  if (!PmTargetAlive(hwnd, pid)) out.error = kPmPossiblyFailedTargetChanged;
  return out;
}

// 官方 0x180016c00：枚举 hwnd 全部子孙的线程 id，逐线程 GetGUIThreadInfo 取 hwndFocus，仅接受
// 「是 hwnd 本身或其后代」的焦点窗，取树深最大者（同深取先到者）；无焦点窗返回 nullptr。
struct PmChildThreadIds {
  std::vector<DWORD> tids;
};

BOOL CALLBACK PmCollectChildThreadIds(HWND child, LPARAM lp) {
  auto* ctx = reinterpret_cast<PmChildThreadIds*>(lp);
  ctx->tids.push_back(GetWindowThreadProcessId(child, nullptr));
  return TRUE;
}

HWND FindFocusTarget(HWND hwnd) {
  if (!hwnd || !IsWindow(hwnd)) return nullptr;
  PmChildThreadIds ctx;
  ctx.tids.push_back(GetWindowThreadProcessId(hwnd, nullptr));
  EnumChildWindows(hwnd, PmCollectChildThreadIds, reinterpret_cast<LPARAM>(&ctx));
  HWND best = nullptr;
  int best_depth = -1;
  for (DWORD tid : ctx.tids) {
    GUITHREADINFO gti{};
    gti.cbSize = sizeof(gti);
    if (!GetGUIThreadInfo(tid, &gti)) continue;
    const HWND focus = gti.hwndFocus;
    if (!focus) continue;
    if (focus != hwnd && !IsChild(hwnd, focus)) continue;
    int depth = 0;
    HWND cur = focus;
    while (cur != hwnd && depth < 0x40) {
      depth++;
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

// 官方 0x1800144f0：自根窗口起沿 ChildWindowFromPointEx 逐层下探（最多 16 层）解析点击落点子窗。
// 任一层 ScreenToClient 失败 → screen_to_client_failed；客户区坐标越出 int16 → out_of_range；
// 命中非根窗口后代（外来子窗）→ foreign_child。
bool ResolveClickTarget(HWND root, POINT pt, HWND* out_target, POINT* out_client,
                        std::string* out_error) {
  HWND cur = root;
  if (!ScreenToClient(cur, &pt)) {
    *out_error = kPmScreenToClientFailed;
    return false;
  }
  if (!PmInInt16Range(pt.x) || !PmInInt16Range(pt.y)) {
    *out_error = kPmOutOfRange;
    return false;
  }
  for (int depth = 0; depth < 16; depth++) {
    const HWND child = ChildWindowFromPointEx(
        cur, pt, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
    if (!child || child == cur) break;
    if (!IsChild(root, child)) {
      *out_error = kPmForeignChild;
      return false;
    }
    if (!ScreenToClient(child, &pt)) {
      *out_error = kPmScreenToClientFailed;
      return false;
    }
    if (!PmInInt16Range(pt.x) || !PmInInt16Range(pt.y)) {
      *out_error = kPmOutOfRange;
      return false;
    }
    cur = child;
  }
  *out_target = cur;
  *out_client = pt;
  return true;
}

// 官方 0x1800146a0：按钮名小写化后精确匹配 left / right / middle；空串按 left；其余 invalid_button。
struct PmMouseButton {
  UINT down = 0;
  UINT up = 0;
  UINT dbl_clk = 0;
  WPARAM wparam = 0;
};

bool ParsePmMouseButton(const std::string& button, PmMouseButton* out) {
  std::string name;
  name.reserve(button.size());
  for (char raw : button) {
    const unsigned char c = static_cast<unsigned char>(raw);
    // 官方仅把 'A'..'Z' 加 0x20（0x180014734..0x180014741），其余字节原样保留。
    const unsigned char lowered =
        (c >= static_cast<unsigned char>('A') && c <= static_cast<unsigned char>('Z'))
            ? static_cast<unsigned char>(c + 0x20u)
            : c;
    name.push_back(static_cast<char>(lowered));
  }
  if (name.empty() || name == "left") {
    *out = {WM_LBUTTONDOWN, WM_LBUTTONUP, WM_LBUTTONDBLCLK, MK_LBUTTON};
    return true;
  }
  if (name == "right") {
    *out = {WM_RBUTTONDOWN, WM_RBUTTONUP, WM_RBUTTONDBLCLK, MK_RBUTTON};
    return true;
  }
  if (name == "middle") {
    *out = {WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MBUTTONDBLCLK, MK_MBUTTON};
    return true;
  }
  return false;
}

// 官方原生菜单弹窗判定（0x180014a50 / 0x180014d50 / Click run 0x1800157f2）：以 OBJID_CLIENT（-4）调用
// GetMenuBarInfo 且 hMenu 为有效菜单（修复：误用 OBJID_MENU(-3) 会将带顶部菜单栏的经典 Win32 窗如记事本
// 错判为菜单宿主，引发跳过护盾/menu_hit_mismatch/屏幕坐标错投）。
bool PmHasNativeMenuBar(HWND hwnd) {
  MENUBARINFO mbi{};
  mbi.cbSize = sizeof(mbi);
  return GetMenuBarInfo(hwnd, static_cast<LONG>(OBJID_CLIENT), 0, &mbi) && mbi.hMenu &&
                 IsMenu(mbi.hMenu);
}

// 官方 0x18000b8f0：菜单元素按 RuntimeId 在 hwnd 子树内可被定位，即菜单确属该窗口。
bool PmMenuElementBelongsToWindow(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* menu_el) {
  SAFEARRAY* runtime_id = nullptr;
  if (FAILED(menu_el->GetRuntimeId(&runtime_id)) || !runtime_id) return false;
  bool same = false;
  VARIANT var{};
  var.vt = VT_ARRAY | VT_I4;
  var.parray = runtime_id;
  ComPtr<IUIAutomationCondition> cond;
  ComPtr<IUIAutomationElement> win_el;
  ComPtr<IUIAutomationElement> found;
  if (SUCCEEDED(uia->CreatePropertyCondition(UIA_RuntimeIdPropertyId, var, cond.Put())) && cond) {
    if (SUCCEEDED(uia->ElementFromHandle(hwnd, win_el.Put())) && win_el) {
      if (SUCCEEDED(win_el->FindFirst(TreeScope_Subtree, cond.Get(), found.Put())) && found) {
        BOOL equal = FALSE;
        if (SUCCEEDED(uia->CompareElements(found.Get(), menu_el, &equal))) same = equal != FALSE;
      }
    }
  }
  SafeArrayDestroy(runtime_id);
  return same;
}

// 官方 0x180014ad0（0x180014c9c..0x180014cbc）：根元素 ControlType 为 MenuBar / Menu 即菜单宿主；为
// Group / Pane 时在后代中查第一个 MenuBar|Menu 元素，要求 root_rect 非空且与 menu_rect 相等（EqualRect），
// 并确属该窗口（修复：此前误写成 menu_rect 严格内缩且 !EqualRect，与官方语义相反）。
bool PmIsMenuLikeElement(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* el) {
  CONTROLTYPEID type = 0;
  if (FAILED(el->get_CurrentControlType(&type))) return false;
  if (type == UIA_MenuBarControlTypeId || type == UIA_MenuControlTypeId) return true;
  if (type != UIA_PaneControlTypeId && type != UIA_GroupControlTypeId) return false;
  ComPtr<IUIAutomationCondition> menu_bar_cond;
  ComPtr<IUIAutomationCondition> menu_cond;
  ComPtr<IUIAutomationCondition> or_cond;
  ComPtr<IUIAutomationElement> menu_el;
  bool result = false;
  VARIANT bar_var{};
  bar_var.vt = VT_I4;
  bar_var.lVal = UIA_MenuBarControlTypeId;
  VARIANT menu_var{};
  menu_var.vt = VT_I4;
  menu_var.lVal = UIA_MenuControlTypeId;
  if (SUCCEEDED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, bar_var, menu_bar_cond.Put())) &&
      menu_bar_cond &&
      SUCCEEDED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, menu_var, menu_cond.Put())) &&
      menu_cond &&
      SUCCEEDED(uia->CreateOrCondition(menu_bar_cond.Get(), menu_cond.Get(), or_cond.Put())) && or_cond &&
      SUCCEEDED(el->FindFirst(TreeScope_Descendants, or_cond.Get(), menu_el.Put())) && menu_el) {
    RECT root_rect{};
    RECT menu_rect{};
    if (SUCCEEDED(el->get_CurrentBoundingRectangle(&root_rect)) &&
        SUCCEEDED(menu_el->get_CurrentBoundingRectangle(&menu_rect)) && root_rect.right > root_rect.left &&
        root_rect.bottom > root_rect.top && EqualRect(&root_rect, &menu_rect) != FALSE) {
      result = PmMenuElementBelongsToWindow(uia, hwnd, menu_el.Get());
    }
  }
  return result;
}

// 官方 0x180014d50（Click 入口同步预判，结论随 Worker 入队）：原生菜单栏窗口，或 UIA 暴露菜单栏的
// 菜单宿主窗口。此类窗口的后台点击以屏幕坐标投递并须逐击校验 WindowFromPoint（menu_hit_mismatch），
// 且不挂焦点护盾（菜单宿主依赖真实命中，禁用/NOACTIVATE 会破坏其命中路由）。
bool PmIsMenuHostWindow(HWND hwnd) {
  if (!hwnd) return false;
  if (PmHasNativeMenuBar(hwnd)) return true;
  const ComPtr<IUIAutomation> uia = AcquireUia();
  if (!uia) return false;
  ComPtr<IUIAutomationElement> el;
  if (FAILED(uia->ElementFromHandle(hwnd, el.Put())) || !el) return false;
  return PmIsMenuLikeElement(uia.Get(), hwnd, el.Get());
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
// PostMessage 5 路后台投递导出（W14b）
//
// 官方形态（x64 反汇编实证）：5 个导出入口在入队前完成全部同步校验，拒绝时**同步返回**普通值——
// 启动态未就绪 → false（布尔）；实参形态不符 → TypeError；Click 的数值越界 → false；其余句柄/数值/
// 文本/数量/坐标非法 → {ok:false, error}。仅当校验全部通过才构造具名 AsyncWorker 并返回 Promise，
// Worker 以 {ok, error?} 结算（绝不 reject），异常由 SafeAsyncWorker 隔离后经 OnError 结算为
// {ok:false, error:"worker_failed"}。
// ============================================================================

namespace {

// 5 个 Worker 的公共骨架：持 Promise::Deferred，OnOK 以执行结论结算，OnError 结算 worker_failed
// （官方 Click 0x1800168a0 / Char、Scroll 0x180017ee0 / Key 0x180019370 / Drag 0x18001b410）。
class PostMessageWorkerBase : public SafeAsyncWorker {
 public:
  PostMessageWorkerBase(Napi::Env env, const char* resource_name)
      : SafeAsyncWorker(env, resource_name), deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void OnOK() override { deferred_.Resolve(BuildPostOutcomeObject(Env(), outcome_)); }

  void OnError(const Napi::Error&) override { deferred_.Resolve(PmError(Env(), kPmWorkerFailed)); }

 protected:
  PostOutcome outcome_;

 private:
  Napi::Promise::Deferred deferred_;
};

// —— Click ——
struct PmClickArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  double x = 0.0;
  double y = 0.0;
  std::string button;
  int clicks = 0;
  bool menu_host = false;
};

// 官方 0x180015b62..0x180015f6b：后台点击把目标根窗顶到了前台、而投递前前台并非它时，最多两轮把
// 前台还原为投递前窗口——目标线程与自身不同且可 AttachThreadInput 时附着后 SetForegroundWindow 再解附，
// 否则直接 SetForegroundWindow。
void PmRestoreForeground(HWND root, HWND foreground_before) {
  const HWND current_root = GetAncestor(root, GA_ROOT);
  const HWND target_root = current_root ? current_root : root;
  if (!foreground_before || foreground_before == target_root) return;
  if (GetForegroundWindow() != target_root) return;
  const DWORD self_tid = GetCurrentThreadId();
  for (int attempt = 0; attempt < 2; attempt++) {
    // 第二轮前等 12ms（0x180015ba0..0x180015bec），给首轮 SetForegroundWindow 生效时间。
    if (attempt > 0) PmWait(12);
    const HWND current = GetForegroundWindow();
    DWORD current_tid = current ? GetWindowThreadProcessId(current, nullptr) : self_tid;
    if (current_tid != 0 && current_tid != self_tid &&
        AttachThreadInput(self_tid, current_tid, TRUE)) {
      SetForegroundWindow(foreground_before);
      AttachThreadInput(self_tid, current_tid, FALSE);
      continue;
    }
    SetForegroundWindow(foreground_before);
  }
}

// 官方 PostMessageClickWorker::Execute（0x180015280）。
PostOutcome RunPostMessageClick(const PmClickArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  POINT screen{};
  if (!PmRoundCoord(args.x, &screen.x) || !PmRoundCoord(args.y, &screen.y)) {
    out.error = kPmInvalidCoordinates;
    return out;
  }
  // 菜单宿主守卫（0x1800154df..0x180015518）：须可见，且屏幕落点 WindowFromPoint 的根窗口即目标。
  const auto menu_hit_mismatch = [&]() {
    if (!IsWindowVisible(args.hwnd)) return true;
    const HWND hit = WindowFromPoint(screen);
    return !hit || GetAncestor(hit, GA_ROOT) != args.hwnd;
  };
  if (args.menu_host && menu_hit_mismatch()) {
    out.error = kPmMenuHitMismatch;
    return out;
  }
  HWND target = nullptr;
  POINT client{};
  if (!ResolveClickTarget(args.hwnd, screen, &target, &client, &out.error)) return out;
  PmMouseButton mb{};
  if (!ParsePmMouseButton(args.button, &mb)) {
    out.error = kPmInvalidButton;
    return out;
  }
  // 双层防抢焦护盾：官方对普通窗口同时挂 WS_EX_NOACTIVATE 层（0x180073db0）与强制 EnableWindow 层
  // （0x180074240，force=true），菜单宿主窗口不挂。
  ScopedBackgroundFocusShield focus_shield(args.menu_host ? nullptr : args.hwnd, true);
  const HWND foreground_before = GetForegroundWindow();
  // 官方 0x1800157ad..0x1800157c9：clicks >= 2 且落点窗口类具备 CS_DBLCLKS 时，奇数击改发 WM_xBUTTONDBLCLK。
  const bool double_click =
      args.clicks >= 2 && (GetClassLongPtrW(target, GCL_STYLE) & CS_DBLCLKS) != 0;
  // 菜单宿主且确有原生菜单栏时以屏幕坐标投递（菜单栏属非客户区），否则用落点子窗客户区坐标。
  const POINT pos = (args.menu_host && PmHasNativeMenuBar(args.hwnd)) ? screen : client;
  const LPARAM lp = PmMakeLParam(pos.x, pos.y);
  if (!PmPost(target, WM_MOUSEMOVE, 0, lp)) {
    out.error = kPmFailed;
    return out;
  }
  int sent = 0;
  for (int i = 0; i < args.clicks; i++) {
    // 每击前重验（0x180015973..0x1800159f6）：目标失效或落点已不再命中 → 按已送达击数结算。
    if (args.menu_host &&
        (!PmTargetAlive(args.hwnd, args.pid) || !IsWindowVisible(args.hwnd) || menu_hit_mismatch())) {
      out.ok = sent > 0;
      out.error = sent > 0 ? kPmPossiblyFailedTargetChanged : kPmMenuHitMismatch;
      return out;
    }
    const UINT msg = (double_click && (i % 2 == 1)) ? mb.dbl_clk : mb.down;
    if (!PmPost(target, msg, mb.wparam, lp)) {
      out.ok = sent > 0;
      out.error = sent > 0 ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    PmWait(35);
    if (!PmPost(target, mb.up, 0, lp)) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      return out;
    }
    sent++;
  }
  PmWait(50);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.ok = true;
    out.error = kPmPossiblyFailedTargetChanged;
    return out;
  }
  PmRestoreForeground(args.hwnd, foreground_before);
  out.ok = true;
  return out;
}

class PostMessageClickWorker final : public PostMessageWorkerBase {
 public:
  PostMessageClickWorker(Napi::Env env, PmClickArgs args)
      : PostMessageWorkerBase(env, "PostMessageClickWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override { outcome_ = RunPostMessageClick(args_); }

 private:
  PmClickArgs args_;
};

// —— Key ——
constexpr WORD kPmVkRangeFirst = 0x21;
constexpr WORD kPmVkRangeHigh = 0x90;
constexpr uint64_t kPmExtMaskModifier = 0x8000000000018ffull;  // 官方 0x1800185d2 / 0x18001a1d
constexpr uint64_t kPmExtMaskMain = 0x8000000000038ffull;      // 官方 0x180018653 / 0x1800188d0
constexpr uint32_t kPmExtMaskHighRange = 0x280001u;           // 官方 0x1800185f3 / 0x1800186b3

// 官方扩展键判定：低段 (vk - 0x21) <= 0x3b 查位图，高段 (vk - 0x90) <= 0x15 查位图（均按 16 位无符号比较）。
bool PmIsExtendedKey(WORD vk, uint64_t low_mask) {
  const uint32_t low_index = static_cast<uint16_t>(vk - kPmVkRangeFirst);
  if (low_index <= 0x3b && ((low_mask >> low_index) & 1u) != 0) return true;
  const uint32_t high_index = static_cast<uint16_t>(vk - kPmVkRangeHigh);
  return high_index <= 0x15 && ((kPmExtMaskHighRange >> high_index) & 1u) != 0;
}

// 官方 WM_KEYDOWN lParam：1 | (扫描码 << 16) | (扩展键 ? 1<<24 : 0)；WM_KEYUP 再或 0xC0000000。
// 不补发 WM_CHAR——记事本 Edit 自行把回车翻译为换行，补发会造成双换行（W9b 实证）。
LPARAM PmKeyDownLParam(WORD vk, bool modifier_phase) {
  const UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  const bool extended = (modifier_phase && vk == VK_DELETE) ||
                        PmIsExtendedKey(vk, modifier_phase ? kPmExtMaskModifier : kPmExtMaskMain);
  return (static_cast<LPARAM>(static_cast<UINT>(scan) << 16)) |
         static_cast<LPARAM>(extended ? 0x01000001u : 0x00000001u);
}

LPARAM PmKeyUpLParam(WORD vk, bool modifier_phase) {
  return PmKeyDownLParam(vk, modifier_phase) | static_cast<LPARAM>(0xC0000000u);
}

struct PmKeyArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string chord;
};

// 官方 PostMessageKeyWorker::Execute（0x1800181a0）。
PostOutcome RunPostMessageKey(const PmKeyArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x180012230 + 0x18001836c..0x1800183cb：和弦按 '+' 拆 token 逐个转 VK，任一 token 非法即作废；
  // 且必须包含至少一个非修饰主键——纯修饰键和弦（如 "shift"、"ctrl+shift"）在官方 r15==r14 直接跳
  // 0x180018d5b 返回 invalid_chord（修复：此前把修饰键提升为主键导致 win97 与官方基线失配）。
  const std::optional<AxChord> parsed = ParseChord(args.chord);
  if (!parsed || parsed->keys.empty()) {
    out.error = kPmInvalidChord;
    return out;
  }
  // 官方 0x18001835b..0x18001845f：主键取最后一个非修饰键，修饰键按原序先按下后逆序释放。
  const WORD main_vk = parsed->keys.back();
  const std::vector<WORD>& mods = parsed->modifiers;
  // 含 Alt（VK_MENU / VK_LMENU / VK_RMENU）时改发 WM_SYSKEYDOWN / WM_SYSKEYUP（0x180018465..0x1800184ad）。
  bool has_alt = false;
  for (WORD vk : mods) {
    if (vk == VK_MENU || vk == VK_LMENU || vk == VK_RMENU) has_alt = true;
  }
  const UINT down_msg = has_alt ? WM_SYSKEYDOWN : WM_KEYDOWN;
  const UINT up_msg = has_alt ? WM_SYSKEYUP : WM_KEYUP;
  // 官方 0x1800184bb → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  const HWND target = FindFocusTarget(args.hwnd);
  if (!target) {
    out.error = kPmFocusMissing;
    return out;
  }
  bool sent = false;
  for (WORD vk : mods) {
    if (!PmPost(target, down_msg, vk, PmKeyDownLParam(vk, true))) {
      out.ok = sent;
      out.error = sent ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    sent = true;
  }
  if (!PmPost(target, down_msg, main_vk, PmKeyDownLParam(main_vk, false))) {
    out.ok = sent;
    out.error = sent ? kPmPossiblyFailed : kPmFailed;
    return out;
  }
  PmWait(4);
  if (!PmPost(target, up_msg, main_vk, PmKeyUpLParam(main_vk, false))) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  for (auto it = mods.rbegin(); it != mods.rend(); ++it) {
    if (!PmPost(target, up_msg, *it, PmKeyUpLParam(*it, true))) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      return out;
    }
  }
  PmWait(40);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageKeyWorker final : public PostMessageWorkerBase {
 public:
  PostMessageKeyWorker(Napi::Env env, PmKeyArgs args)
      : PostMessageWorkerBase(env, "PostMessageKeyWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override { outcome_ = RunPostMessageKey(args_); }

 private:
  PmKeyArgs args_;
};

// —— Char ——
struct PmCharArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string text;
  HWND element_host = nullptr;
};

// 官方 PostMessageCharWorker::Execute（0x180016e20）。
PostOutcome RunPostMessageChar(const PmCharArgs& args) {
  PostOutcome out;
  if (args.text.empty()) {
    out.error = kPmEmptyText;
    return out;
  }
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x180017021..0x18001714a：MultiByteToWideChar(CP_UTF8) 两段式转换，失败 → failed。
  if (args.text.size() > static_cast<size_t>(INT_MAX)) {
    out.error = kPmFailed;
    return out;
  }
  const int utf8_len = static_cast<int>(args.text.size());
  const int wide_len = MultiByteToWideChar(CP_UTF8, 0, args.text.data(), utf8_len, nullptr, 0);
  if (wide_len <= 0) {
    out.error = kPmFailed;
    return out;
  }
  std::wstring wide(static_cast<size_t>(wide_len), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, args.text.data(), utf8_len, wide.data(), wide_len);
  // 官方 0x180017186 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  // 目标取焦点子窗；无焦点窗时回落到 elementRef 元素宿主窗口（0x18001718c..0x1800171af）。
  HWND target = FindFocusTarget(args.hwnd);
  if (!target) target = args.element_host;
  if (!target) {
    out.error = kPmFocusMissing;
    return out;
  }
  // 官方 0x180017320..0x1800174a2：普通字符发 WM_CHAR(ch, 1)；'\r' / '\n' 改发回车键
  // WM_KEYDOWN(VK_RETURN, 1) → 4ms → WM_KEYUP(VK_RETURN, 0xC0000001)（不发 WM_CHAR(13)），
  // 紧随 '\r' 之后的 '\n' 跳过（CRLF 记一次回车）；遇内嵌 NUL 即停。
  bool sent = false;
  bool prev_cr = false;
  for (wchar_t ch : wide) {
    if (ch == L'\0') break;
    if (ch == L'\n' && prev_cr) {
      prev_cr = false;
      continue;
    }
    prev_cr = ch == L'\r';
    if (ch == L'\r' || ch == L'\n') {
      if (!PmPost(target, WM_KEYDOWN, VK_RETURN, 1)) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      PmWait(4);
      if (!PmPost(target, WM_KEYUP, VK_RETURN, static_cast<LPARAM>(0xC0000001u))) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      sent = true;
      PmWait(24);
    } else {
      if (!PmPost(target, WM_CHAR, static_cast<WPARAM>(ch), 1)) {
        out.ok = sent;
        out.error = sent ? kPmPossiblyFailed : kPmFailed;
        return out;
      }
      sent = true;
      PmWait(4);
    }
  }
  PmWait(40);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageCharWorker final : public PostMessageWorkerBase {
 public:
  PostMessageCharWorker(Napi::Env env, PmCharArgs args)
      : PostMessageWorkerBase(env, "PostMessageCharWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override { outcome_ = RunPostMessageChar(args_); }

 private:
  PmCharArgs args_;
};

// —— Scroll ——
struct PmScrollArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  std::string direction;
  int amount = 0;
};

// 官方 PostMessageScrollWorker::Execute（0x180019620）。
PostOutcome RunPostMessageScroll(const PmScrollArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  // 官方 0x1800197c6..0x180019866：方向区分大小写精确匹配；行级滚动直接投给传入窗口。
  UINT msg = 0;
  WPARAM wp = 0;
  if (args.direction == "up") {
    msg = WM_VSCROLL;
    wp = SB_LINEUP;
  } else if (args.direction == "down") {
    msg = WM_VSCROLL;
    wp = SB_LINEDOWN;
  } else if (args.direction == "left") {
    msg = WM_HSCROLL;
    wp = SB_LINELEFT;
  } else if (args.direction == "right") {
    msg = WM_HSCROLL;
    wp = SB_LINERIGHT;
  } else {
    out.error = kPmInvalidDirection;
    return out;
  }
  // 官方 0x180019876 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  bool sent = false;
  for (int i = 0; i < args.amount; i++) {
    if (i > 0) PmWait(30);
    if (!PmPost(args.hwnd, msg, wp, 0)) {
      out.ok = sent;
      out.error = sent ? kPmPossiblyFailed : kPmFailed;
      return out;
    }
    sent = true;
  }
  PmWait(50);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageScrollWorker final : public PostMessageWorkerBase {
 public:
  PostMessageScrollWorker(Napi::Env env, PmScrollArgs args)
      : PostMessageWorkerBase(env, "PostMessageScrollWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override { outcome_ = RunPostMessageScroll(args_); }

 private:
  PmScrollArgs args_;
};

// —— Drag ——
struct PmDragArgs {
  HWND hwnd = nullptr;
  DWORD pid = 0;
  double from_x = 0.0;
  double from_y = 0.0;
  double to_x = 0.0;
  double to_y = 0.0;
};

// 官方 PostMessageDragWorker::Execute（0x180019f40）。恒为左键拖拽。
PostOutcome RunPostMessageDrag(const PmDragArgs& args) {
  PostOutcome out;
  ScopedPmWindowQueue queue(args.hwnd);
  if (!PmTargetAlive(args.hwnd, args.pid)) {
    out.error = kPmInvalidTarget;
    return out;
  }
  if (PmUipiRefused(PmWindowPid(args.hwnd))) {
    out.error = kPmRefused;
    return out;
  }
  POINT from{};
  POINT to{};
  if (!PmRoundCoord(args.from_x, &from.x) || !PmRoundCoord(args.from_y, &from.y) ||
      !PmRoundCoord(args.to_x, &to.x) || !PmRoundCoord(args.to_y, &to.y)) {
    out.error = kPmInvalidCoordinates;
    return out;
  }
  HWND target = nullptr;
  POINT client_from{};
  if (!ResolveClickTarget(args.hwnd, from, &target, &client_from, &out.error)) return out;
  POINT client_to = to;
  // 官方 0x18001a38b..0x18001a3d2：终点换算到同一落点子窗，失败或越出 int16 → out_of_range。
  if (!ScreenToClient(target, &client_to) || !PmInInt16Range(client_to.x) ||
      !PmInInt16Range(client_to.y)) {
    out.error = kPmOutOfRange;
    return out;
  }
  PmMouseButton mb{};
  if (!ParsePmMouseButton("left", &mb)) {
    out.error = kPmInvalidButton;
    return out;
  }
  // 官方 0x18001a513 → 0x180073db0：仅挂 Layer 1（WS_EX_NOACTIVATE），不挂 Layer 2 EnableWindow。
  ScopedBackgroundFocusShield focus_shield(args.hwnd, false, false);
  const LPARAM lp_from = PmMakeLParam(client_from.x, client_from.y);
  const LPARAM lp_to = PmMakeLParam(client_to.x, client_to.y);
  if (!PmPost(target, WM_MOUSEMOVE, 0, lp_from)) {
    out.error = kPmFailed;
    return out;
  }
  if (!PmPost(target, mb.down, mb.wparam, lp_from)) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  PmWait(35);
  // 官方 0x18001a750..0x18001a8ec：12 步线性插值，每步坐标 = 起点 + round((终点 - 起点) * step / 12)
  // （按落点子窗客户区坐标计算），步间 25ms。
  constexpr int kDragSteps = 12;
  for (int step = 1; step <= kDragSteps; step++) {
    const double t = static_cast<double>(step) / static_cast<double>(kDragSteps);
    const LONG x = static_cast<LONG>(static_cast<double>(client_from.x) +
                                     std::round(static_cast<double>(client_to.x - client_from.x) * t));
    const LONG y = static_cast<LONG>(static_cast<double>(client_from.y) +
                                     std::round(static_cast<double>(client_to.y - client_from.y) * t));
    if (!PmPost(target, WM_MOUSEMOVE, mb.wparam, PmMakeLParam(x, y))) {
      out.ok = true;
      out.error = kPmPossiblyFailed;
      return out;
    }
    PmWait(25);
  }
  if (!PmPost(target, mb.up, 0, lp_to)) {
    out.ok = true;
    out.error = kPmPossiblyFailed;
    return out;
  }
  PmWait(50);
  return PmFinish(out, args.hwnd, args.pid);
}

class PostMessageDragWorker final : public PostMessageWorkerBase {
 public:
  PostMessageDragWorker(Napi::Env env, PmDragArgs args)
      : PostMessageWorkerBase(env, "PostMessageDragWorker"), args_(std::move(args)) {}

 protected:
  void ExecuteImpl() override { outcome_ = RunPostMessageDrag(args_); }

 private:
  PmDragArgs args_;
};

}  // namespace

Napi::Value PostMessageClickAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x18003db49：启动态门禁（g_uia && g_startup_ok）先于实参校验，未就绪同步返回 false。
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]) ||
      !IsStr(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects "
                          "numbers, a button string, and a click count");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmClickArgs args;
  args.x = info[2].As<Napi::Number>().DoubleValue();
  args.y = info[3].As<Napi::Number>().DoubleValue();
  args.button = info[4].As<Napi::String>().Utf8Value();
  const double clicks = info[5].As<Napi::Number>().DoubleValue();
  // 官方 0x18003deab..0x18003dfd8：windowId / pid 须为合法标识；x、y 仅须有限；clicks 须为 1..3 的整值，
  // 任一不满足同步返回 false（而非 invalid_target 对象）。
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid) ||
      !std::isfinite(args.x) || !std::isfinite(args.y) || !std::isfinite(clicks) ||
      std::trunc(clicks) != clicks || clicks < 1.0 || clicks > 3.0) {
    return Napi::Boolean::New(env, false);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  args.clicks = static_cast<int>(clicks);
  if (!PmClickTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  args.menu_host = PmIsMenuHostWindow(args.hwnd);
  auto* worker = new PostMessageClickWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageKeyAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  // 官方 0x180037e8a..0x180037f22：标识非法同步返回 invalid_target 对象。
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  PmKeyArgs args;
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  args.chord = info[2].As<Napi::String>().Utf8Value();
  auto* worker = new PostMessageKeyWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageCharAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "postMessageCharAsync(windowId, pid, text, elementRef?) expects "
                          "numbers and strings");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmCharArgs args;
  args.text = info[2].As<Napi::String>().Utf8Value();
  std::string element_ref;
  // 官方 0x180036d4b..0x180036ddd：第 4 参存在且为 string 才作为 elementRef，其余（含 undefined）忽略。
  if (info.Length() >= 4 && info[3].IsString()) {
    element_ref = info[3].As<Napi::String>().Utf8Value();
  }
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x180036e84..0x1800370f9：空文本同步返回 empty_text 对象。
  if (args.text.empty()) return PmError(env, kPmEmptyText);
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  // 官方 0x180037178..0x1800371d7：elementRef 解析出的元素取 NativeWindowHandle，须是有效窗口且为目标
  // 窗口后代才作为无焦点时的回落宿主；解析失败静默忽略。
  if (!element_ref.empty()) {
    const ComPtr<IUIAutomationElement> element(ResolveElementByRefString(element_ref));
    if (element) {
      UIA_HWND native = nullptr;
      if (SUCCEEDED(element->get_CurrentNativeWindowHandle(&native)) && native &&
          IsWindow(static_cast<HWND>(native)) && IsChild(args.hwnd, static_cast<HWND>(native))) {
        args.element_host = static_cast<HWND>(native);
      }
    }
  }
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageCharWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageScrollAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) || !IsNum(info[3])) {
    return TypeErrorThrow(env,
                          "postMessageScrollAsync(windowId, pid, direction, amount) expects "
                          "numbers, a direction string, and an amount");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmScrollArgs args;
  args.direction = info[2].As<Napi::String>().Utf8Value();
  const double amount = info[3].As<Napi::Number>().DoubleValue();
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x18003891e..0x180038bbe：amount 须为 1..100 的整值，否则同步返回 invalid_amount 对象。
  if (!std::isfinite(amount) || std::trunc(amount) != amount || amount < 1.0 || amount > 100.0) {
    return PmError(env, kPmInvalidAmount);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  args.amount = static_cast<int>(amount);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageScrollWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value PostMessageDragAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return Napi::Boolean::New(env, false);
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]) ||
      !IsNum(info[4]) || !IsNum(info[5])) {
    return TypeErrorThrow(env,
                          "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects "
                          "numbers");
  }
  const double window_id = info[0].As<Napi::Number>().DoubleValue();
  const double pid_value = info[1].As<Napi::Number>().DoubleValue();
  PmDragArgs args;
  args.from_x = info[2].As<Napi::Number>().DoubleValue();
  args.from_y = info[3].As<Napi::Number>().DoubleValue();
  args.to_x = info[4].As<Napi::Number>().DoubleValue();
  args.to_y = info[5].As<Napi::Number>().DoubleValue();
  if (!PmIdInRange(window_id, kPmMaxWindowId) || !PmIdInRange(pid_value, kPmMaxPid)) {
    return PmError(env, kPmInvalidTarget);
  }
  // 官方 0x1800394db..0x18003980c：四个坐标仅须有限，否则同步返回 invalid_coordinates 对象。
  if (!std::isfinite(args.from_x) || !std::isfinite(args.from_y) || !std::isfinite(args.to_x) ||
      !std::isfinite(args.to_y)) {
    return PmError(env, kPmInvalidCoordinates);
  }
  args.hwnd = PmHwndOf(window_id);
  args.pid = PmPidOf(pid_value);
  if (!PmTargetEntryValid(args.hwnd, args.pid)) return PmError(env, kPmInvalidTarget);
  auto* worker = new PostMessageDragWorker(env, std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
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
