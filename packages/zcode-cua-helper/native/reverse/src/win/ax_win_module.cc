// ax_win_module.cc —— 模块初始化状态机、env 清理钩子、97 个 N-API 导出注册表与基础系统探针
//
// W11：InitModule 严格按蓝图顺序 ①DPI → ②COM(MTA)/Session 0/线程桌面名/CUIAutomation →
// ③Integrity → ④元素缓存（结构见 ax_win_shared.h）→ ⑤env.AddCleanupHook。
// 启动结论写入 ax_win_state 的常驻缓存，5 个健康导出与 AX 导出一律只读直返。

#include "ax_win_shared.h"

#include <set>
#include <unordered_set>
#include <utility>
#include <vector>

namespace ax_win {

// ============================================================================
// 健康探针（5 导出）——全部直返启动态缓存
// ============================================================================

Napi::Value IsTrusted(const Napi::CallbackInfo& info) {
  // 官方 0x18001ca70（isTrusted 与 probeAccessibility 共用同一实现）：g_uia && g_startup_ok。
  return Napi::Boolean::New(info.Env(), IsUiaReady());
}

Napi::Value ProbeAccessibility(const Napi::CallbackInfo& info) {
  return Napi::Boolean::New(info.Env(), IsUiaReady());
}

Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo& info) {
  // 官方 0x18001ceb0：{ok: g_uia && g_startup_ok, axError: ok ? null : "api_disabled"}。
  Napi::Env env = info.Env();
  const bool ok = IsUiaReady();
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, ok));
  obj.Set("axError", ok ? Napi::Value(env.Null())
                        : Napi::Value(Napi::String::New(env, "api_disabled")));
  return obj;
}

Napi::Value IsInteractiveSession(const Napi::CallbackInfo& info) {
  // 官方 0x18001cb40：直返启动态缓存 g_startup_ok——交互性是启动期一次性判定
  // （Session!=0 且线程桌面名=="default"）的结论，不在线二次探测。
  return Napi::Boolean::New(info.Env(), g_startup_ok.load(std::memory_order_acquire));
}

Napi::Value StartupError(const Napi::CallbackInfo& info) {
  // 官方 0x18001cc00：g_startup_ok → null；否则错误串，空串兜底 "unknown startup failure"。
  Napi::Env env = info.Env();
  if (g_startup_ok.load(std::memory_order_acquire)) return env.Null();
  std::wstring error;
  {
    std::lock_guard<std::mutex> lock(g_startup_error_mutex);
    error = g_startup_error;
  }
  if (error.empty()) return Napi::String::New(env, "unknown startup failure");
  return Napi::String::New(env, Narrow(error));
}

// ============================================================================
// DPI / 显示器 / 光标 / 进程 / 应用基础探针
// ============================================================================

Napi::Value IsTargetElevated(const Napi::CallbackInfo& info) {
  // 官方 0x18003c3c0：非 number 或 pid <= 0 → false；否则 QueryPidIntegrityRid(pid) 成功且
  // 目标 RID 严格大于 g_self_integrity_rid。此前 W10 以 TokenElevation 判定，与官方口径不同。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Boolean::New(env, false);
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (pid <= 0) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, TargetExceedsSelfIntegrity(static_cast<DWORD>(pid)));
}

Napi::Value Displays(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  struct Ctx {
    Napi::Env env;
    Napi::Array arr;
  } ctx{env, Napi::Array::New(env, 0)};

  EnumDisplayMonitors(
      nullptr, nullptr,
      [](HMONITOR mon, HDC, LPRECT rect, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(lp);
        MONITORINFOEXW mi{};
        mi.cbSize = sizeof(mi);
        GetMonitorInfoW(mon, &mi);
        // DPI：动态加载 Shcore.dll!GetDpiForMonitor（严禁静态链接 shcore.lib）。
        // 回官方（台账 116 第四块，win 规格 §17.5.2 第 2 条）：官方 0x18001db5d／0x18001db65 把 x、y 的初值
        // 都置 96，GetDpiForMonitor 返回负值才把 x 置回 96（0x18001dbac），全函数不调 GetDeviceCaps。
        // 原先初值是 0、失败置 0、为 0 时取回调 DC 的 LOGPIXELSX，是官方没有的回退。
        UINT dpi_x = 96;
        UINT dpi_y = 96;
        if (FAILED(DynamicGetDpiForMonitor(mon, 0 /* MDT_EFFECTIVE_DPI */, &dpi_x, &dpi_y))) {
          dpi_x = 96;
        }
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
  // 官方 0x18001d270：GetCursorPos 返回 FALSE（0x18001d2bf test eax,eax 不跳）→ napi_get_null。
  // Session 0 等无交互桌面场景下据此返回 null，而非 {x:0,y:0}（W10 忽略了返回值）。
  POINT p{};
  Napi::Env env = info.Env();
  if (!GetCursorPos(&p)) return env.Null();
  auto obj = Napi::Object::New(env);
  obj.Set("x", Napi::Number::New(env, static_cast<double>(p.x)));
  obj.Set("y", Napi::Number::New(env, static_cast<double>(p.y)));
  return obj;
}

Napi::Value DpiAwarenessInfo(const Napi::CallbackInfo& info) {
  // 官方 0x180004b70：直返 InitModule 的启动缓存（awareness / per_monitor_v2 / scope 三键同序）。
  Napi::Env env = info.Env();
  auto obj = Napi::Object::New(env);
  obj.Set("awareness",
          Napi::Number::New(env, static_cast<double>(g_dpi_awareness.load(std::memory_order_acquire))));
  obj.Set("per_monitor_v2",
          Napi::Boolean::New(env, g_dpi_per_monitor_v2.load(std::memory_order_acquire)));
  // 回官方（台账 116 第二块）：官方 0x180004d7a 把模式值翻成字串——1 → "thread"、2 → "process"、其余 → "none"。
  const int mode = g_dpi_awareness_mode.load(std::memory_order_acquire);
  const char* scope = mode == kDpiModeThread ? "thread" : (mode == kDpiModeProcess ? "process" : "none");
  obj.Set("scope", Napi::String::New(env, scope));
  return obj;
}

Napi::Value ProcessExecutablePath(const Napi::CallbackInfo& info) {
  // 官方 0x18000ce80：非 number → null；非整数（floor(x) != x）或 <= 0 → null；
  // 路径查询失败 → null。取路径走按 pid 的 K32GetModuleFileNameExW 版（官方 0x18000cd60，缓冲 260 个 wchar；
  // 回官方，台账 116 第二块，原先用的 32768 缓冲的 QueryFullProcessImageNameW 版留给锁屏与截图校验）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();
  const double raw = info[0].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(raw) || std::floor(raw) != raw || raw <= 0.0 || raw > 4294967295.0) {
    return env.Null();
  }
  const std::wstring path = ProcessImagePathK32(static_cast<DWORD>(raw));
  if (path.empty()) return env.Null();
  return Napi::String::New(env, Narrow(path));
}

Napi::Value ListApplications(const Napi::CallbackInfo& info) {
  // 官方 0x18001dee0（W10 真机实证的「按进程合并」口径，反汇编逐分支对照）：
  //  · 门禁 g_uia && g_startup_ok，不满足时返回 null（非空数组）；
  //  · 第一遍：标记「存在打包 AUMID 窗口」的 pid；
  //  · 第二遍按 Z 序：无打包窗口的进程每个 pid 只输出首窗；有打包窗口的进程仅输出
  //    AUMID 窗口，且同一 (pid, AUMID) 只输出首窗；
  //  · name 为窗口标题，空标题输出 null（官方入口构造器 0x18000fd30）。
  // 修复依据：W10 我方按顶层窗口逐条输出且空名为 ""，导致 broker E2E list_applications 计数 6 vs 7。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  const std::vector<HWND> windows = EnumVisibleAppWindows(0);
  std::vector<DWORD> pids(windows.size(), 0);
  std::vector<std::wstring> aumids(windows.size());
  std::unordered_set<DWORD> packaged_pids;
  for (size_t i = 0; i < windows.size(); i++) {
    GetWindowThreadProcessId(windows[i], &pids[i]);
    if (pids[i] == 0) continue;
    if (TryGetPackagedAumid(windows[i], &aumids[i])) packaged_pids.insert(pids[i]);
  }
  std::unordered_set<DWORD> seen_pids;
  std::set<std::pair<DWORD, std::wstring>> seen_pairs;
  DWORD foreground_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &foreground_pid);
  auto arr = Napi::Array::New(env, 0);
  for (size_t i = 0; i < windows.size(); i++) {
    const DWORD pid = pids[i];
    if (pid == 0) continue;
    bool emit = false;
    if (packaged_pids.count(pid) == 0) {
      emit = seen_pids.insert(pid).second;
    } else if (!aumids[i].empty()) {
      emit = seen_pairs.insert(std::make_pair(pid, aumids[i])).second;
    }
    if (!emit) continue;
    arr.Set(arr.Length(), AppEntryToJs(env, MakeWindowEntry(windows[i]), pid == foreground_pid));
  }
  return arr;
}

Napi::Value ListWindows(const Napi::CallbackInfo& info) {
  // 官方 0x18002255a：门禁 g_uia && g_startup_ok 先于参数校验（不满足 → null）；
  // 非 number 或 int32 pid <= 0 → []；窗口枚举走 EnumVisibleAppWindows(pid)（0x18000c5e0），
  // 逐窗走 BuildWindowObject(0x1800104f0)，0x0 宽高窗口（skip==true）跳过且不占用 index。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Array::New(env, 0);
  const int32_t pid_arg = info[0].As<Napi::Number>().Int32Value();
  if (pid_arg <= 0) return Napi::Array::New(env, 0);
  const std::vector<HWND> hwnds = EnumVisibleAppWindows(static_cast<DWORD>(pid_arg));
  auto arr = Napi::Array::New(env, 0);
  uint32_t next_index = 0;
  for (HWND h : hwnds) {
    bool skip = false;
    Napi::Object win = BuildWindowObject(env, h, next_index, &skip);
    if (skip) continue;
    arr.Set(next_index++, win);
  }
  return arr;
}

Napi::Value ApplicationInfo(const Napi::CallbackInfo& info) {
  // 官方 0x18001e750：门禁 g_uia && g_startup_ok 先于参数校验（不满足 → null）；
  // 非 number → TypeError；pid <= 0 或无主窗口 → null；
  // 主窗口取法见 FindMainWindowOfPid（前台优先、跳过最小化/cloaked）。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "applicationInfo(pid) expects a number");
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (pid <= 0) return env.Null();
  HWND hwnd = FindMainWindowOfPid(static_cast<DWORD>(pid));
  if (!hwnd) return env.Null();
  DWORD foreground_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &foreground_pid);
  return AppEntryToJs(env, MakeWindowEntry(hwnd), static_cast<DWORD>(pid) == foreground_pid);
}

Napi::Value ApplicationInfoByAumid(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方 0x18001ea80 同受 g_uia && g_startup_ok 门禁。
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "applicationInfoByAumid(aumid) expects a string");
  }
  std::wstring want = Widen(info[0].As<Napi::String>().Utf8Value());
  if (want.empty()) return env.Null();
  // 官方 0x18001ea80：匹配与输出都只针对「打包应用标识」（0x18000cbd0 以 TryGetPackagedAumid 的结果比对，
  // 命中后经入口构造器 0x18000fd30 输出）。Win32 应用自设的 AUMID 不是打包标识：不参与匹配，也不会被输出。
  // 修复依据（W11 复核项 2）：此前直接拿窗口原始 AUMID 属性匹配并输出，非打包 AUMID 会以字符串返回。
  const std::vector<HWND> windows = EnumVisibleAppWindows(0);
  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);
  for (HWND hwnd : windows) {
    std::wstring aumid;
    if (TryGetPackagedAumid(hwnd, &aumid) && _wcsicmp(aumid.c_str(), want.c_str()) == 0) {
      DWORD pid = 0;
      GetWindowThreadProcessId(hwnd, &pid);
      return AppEntryToJs(env, MakeWindowEntry(hwnd), pid == fg_pid);
    }
  }
  return env.Null();
}

}  // namespace ax_win

// ============================================================================
// env 清理钩子（官方仅回收 LL 钩子线程；本仓按 spec B2 做纯防御性扩展，无对外可观测分歧）
//
// N-API 在环境所属线程、VM 仍存活时同步调用本钩子——绝非 DllMain，也不在加载器锁内，
// 因此此处允许 COM Release / CoUninitialize / 等线程结束。严禁把这些回收搬进 DllMain。
// 适用范围（2026-12-13，win 规格 §17.4）：process.exit() 这条路径不运行本钩子，而 Helper 的正常收尾
// 正是 process.exit(0)；不经本钩子的退出只能靠「进程分离阶段不做 COM Release、不析构可结合线程」保证不崩。
// ============================================================================
namespace {

// 全局辅助资源回收：仅在最后一个活跃 env 退出时执行（多环境并发时，任一子 env 退出都不得令同进程
// 存活 env 的 AX 面失效）。所有 COM Release 都在锁外进行。
void TeardownGlobalResources() {
  // [1] 进入卸载态：W15 的 LL 钩子线程与按住追踪据此停止重新登记
  ax_win::g_shutting_down.store(true, std::memory_order_release);
  // [2] 取消全部活跃 HoldKey 并发送带 tag 的 KEYUP，防止宿主退出后卡键
  ax_win::ShutdownInputHolds();
  // [3] 摘除低级输入钩子线程（官方 0x180012ac0 经 napi_add_env_cleanup_hook 注册：WM_QUIT → 等待 → 关句柄）；
  //     必须晚于 [1]（线程以 g_shutting_down 收敛）与 [2]（在途 hold 先行抬键，此时不再有自身注入需要被
  //     钩子识别），且早于任何 COM Release。
  ax_win::ShutdownInputMonitorHooks();
  // [4][5] 回收线程：Ghost 覆盖窗消息线程 → ProvidedPaste Owner 线程（Owner 匹配时恢复剪贴板）
  ax_win::ShutdownGhostOverlay();
  ax_win::ShutdownProvidedPaste();
  // [6] 恢复全部在途防抢焦护盾（先 EnableWindow 再 WS_EX_NOACTIVATE，避免残留禁交互/无激活样式）
  ax_win::RestoreAllFocusShields();
  // 这里不清元素缓存（2026-12-13，win 规格 §17.4）：process.exit() 这条路径根本不运行本钩子，指靠在这里
  // 释放元素引用，等于让显式退出带着满缓存走到 DLL_PROCESS_DETACH、在静态析构里崩溃；官方在退出阶段
  // 也不释放元素引用（静态析构 0x18009ddc0 不碰元素指针）。缓存里的引用随进程退出丢弃。
  // [7] 释放 g_uia：锁内只摘指针，Release 在锁外——跨进程 UIA 代理的 Release 可能触发 RPC，
  // 持 g_uia_mutex 期间调用存在锁内重入死锁风险。
  IUIAutomation* uia = nullptr;
  {
    std::lock_guard<std::mutex> lock(ax_win::g_uia_mutex);
    uia = ax_win::g_uia;
    ax_win::g_uia = nullptr;
  }
  if (uia) uia->Release();
}

}  // namespace

// env 清理钩子（官方仅回收 LL 钩子线程；本仓按 spec B2 做纯防御性扩展）。
// N-API 在环境所属线程、VM 仍存活时同步调用——绝非 DllMain、不持加载器锁。
static void CleanupAddon(void* arg) {
  auto* ctx = static_cast<ax_win::EnvCleanupCtx*>(arg);
  // [A] 仅最后一个活跃 env 退出时才回收全局资源
  if (ax_win::g_active_envs.fetch_add(-1, std::memory_order_acq_rel) == 1) {
    TeardownGlobalResources();
  }
  // [B] COM 配对严格按线程：只在本 env 自己的 CoInitializeEx 成功时，于本 env 线程调用一次。
  // 不得以进程级标志代替——线程 A 初始化成功、遇 RPC_E_CHANGED_MODE 的线程 B 先退出时，
  // B 若据全局标志调用 CoUninitialize() 会摧毁宿主套间。
  if (ctx) {
    if (ctx->com_initialized) {
      CoUninitialize();
      if (ax_win::g_com_init_envs.fetch_add(-1, std::memory_order_acq_rel) == 1) {
        ax_win::g_com_initialized.store(false, std::memory_order_release);
      }
    }
    delete ctx;
  }
}

// ============================================================================
// N-API 模块入口与 97 个导出注册表
// ============================================================================
static Napi::Object InitModule(Napi::Env env, Napi::Object exports) {
  // ① DPI：进程级 Per-Monitor V2（API 缺失回退 SetProcessDPIAware）→ 验真 → 线程级回退，
  //    结果写入启动缓存供 dpiAwarenessInfo 直返、ScopedDpiAwareness 判定线程级补偿。
  ax_win::InitDpiAwareness();

  // ② COM(MTA) + Session 0 + 线程桌面名 + CUIAutomation（官方 0x180048182–0x18004829e 逐分支对照）
  ax_win::g_shutting_down.store(false, std::memory_order_release);
  // 本 env 的清理上下文：COM 配对义务按 env（即按线程）记录，交给 env.AddCleanupHook。
  auto* const cleanup_ctx = new ax_win::EnvCleanupCtx();
  ax_win::g_active_envs.fetch_add(1, std::memory_order_acq_rel);
  const HRESULT com_hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (com_hr == RPC_E_CHANGED_MODE) {
    // 宿主线程已初始化为 STA（典型为 Electron 主线程）：官方不强行切换套间，直接报错并禁用 AX 面。
    ax_win::SetStartupFailure(L"COM apartment conflict (RPC_E_CHANGED_MODE)");
  } else if (FAILED(com_hr)) {
    ax_win::SetStartupFailure(L"CoInitializeEx failed");
  } else {
    // S_FALSE（本线程已以相同模式初始化）同样必须配对一次 CoUninitialize。
    cleanup_ctx->com_initialized = true;
    ax_win::g_com_init_envs.fetch_add(1, std::memory_order_acq_rel);
    ax_win::g_com_initialized.store(true, std::memory_order_release);
  }
  if (ax_win::g_startup_ok.load(std::memory_order_acquire)) {
    std::wstring session_error;
    if (!ax_win::CheckInteractiveSession(&session_error)) {
      ax_win::SetStartupFailure(session_error.c_str());
    }
  }
  if (ax_win::g_startup_ok.load(std::memory_order_acquire)) {
    // UIA 单例为进程级：已有存活 env 创建过则直接复用，不得释放它（否则该 env 的 AX 面失效）。
    bool need_create = false;
    {
      std::lock_guard<std::mutex> lock(ax_win::g_uia_mutex);
      need_create = ax_win::g_uia == nullptr;
    }
    if (need_create) {
      IUIAutomation* uia = nullptr;
      const HRESULT uia_hr =
          CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                           __uuidof(IUIAutomation), reinterpret_cast<void**>(&uia));
      if (FAILED(uia_hr) || !uia) {
        ax_win::SetStartupFailure(L"CoCreateInstance(CUIAutomation) failed");
      } else {
        IUIAutomation* superseded = nullptr;
        {
          std::lock_guard<std::mutex> lock(ax_win::g_uia_mutex);
          // 并发 InitModule 下若另一 env 已抢先创建，本实例作废（锁外 Release）。
          if (ax_win::g_uia == nullptr) {
            ax_win::g_uia = uia;
          } else {
            superseded = uia;
          }
        }
        if (superseded) superseded->Release();
      }
    }
  }

  // ③ Integrity：缓存自身完整性 RID（官方 InitModule 尾部 0x18004829e–0x1800483fa，初值 0x2000）。
  DWORD self_rid = 0;
  if (ax_win::QueryProcessIntegrityRid(GetCurrentProcess(), &self_rid)) {
    ax_win::g_self_integrity_rid.store(self_rid, std::memory_order_release);
    ax_win::g_self_integrity_queried.store(true, std::memory_order_release);
  }

  // ④ 低级输入钩子线程（WH_MOUSE_LL / WH_KEYBOARD_LL）：官方在模块入口最前（0x180047fb2–0x180048016）
  //    无条件起线程并 INFINITE 等就绪；本仓同为无条件启动（Session 0 / 启动失败态亦挂装，monitor_ready 与
  //    官方同为 true），仅「正在关停则不起」且等待有界，见 spec §11.3。
  //    dwExtraInfo tag 在此一并初始化，晚于 ② 的全部输入面、早于任何导出调用。
  ax_win::InitInputMonitorHooks();

  // ⑤ 元素缓存无需启动期初始化（首次登记时建立，上限 512）。

  auto reg = [&exports, env](const char* name, Napi::Function::Callback cb) {
    // 回官方（台账 116 第四块，win 规格 §17.5.2 第 1 条）：官方两处造函数值都不传名字
    // （napi_create_function 的名字实参为空），97 个导出的 JS 函数名都是空串；原先把 name 传成第三参，
    // fn.name 就等于导出名，与官方不同（两架构运行时实测）。
    exports.Set(name, Napi::Function::New(env, cb));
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

  // ⑤ 注册 env 清理钩子（napi_add_env_cleanup_hook）。官方 0x180048046 在函数入口登记；
  //    本仓按蓝图顺序置于末尾——仅当本函数走完、COM/UIA 资源确实取得后登记，保证清理侧
  //    一一配对释放。两者对外可观测行为相同（登记先后不影响导出面与启动结论）。
  const auto cleanup_hook = env.AddCleanupHook(&CleanupAddon, static_cast<void*>(cleanup_ctx));
  if (cleanup_hook.IsEmpty()) {
    // napi_add_env_cleanup_hook 登记失败：本 env 不会收到清理回调，按「未被跟踪」回退计数；
    // 其 COM 初始化随之失去配对机会（仅进程生命周期内的无害泄漏，不制造错误的跨线程 CoUninitialize）。
    if (cleanup_ctx->com_initialized) ax_win::g_com_init_envs.fetch_add(-1, std::memory_order_acq_rel);
    delete cleanup_ctx;
    ax_win::g_active_envs.fetch_add(-1, std::memory_order_acq_rel);
  }

  return exports;
}

NODE_API_MODULE(ax_native_win, InitModule)
