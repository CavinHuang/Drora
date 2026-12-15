// ax_win_state.cc —— 全局唯一状态定义、动态 DLL 加载封装与公共基础工具
//
// W11 起本 TU 同时承载启动态基础纯函数（会话/桌面/完整性/锁屏/DPI）与元素缓存的状态定义；
// 启动态写入方只有 InitModule（ax_win_module.cc）与 env 清理钩子，导出一律只读直返。

#include "ax_win_shared.h"

// WIN32_LEAN_AND_MEAN 下 <windows.h> 不会隐式引入 <shellapi.h>，
// SHGetPropertyStoreForWindow 声明位于 <shellapi.h>，必须显式包含。
#include <shellapi.h>
#include <propkey.h>
#include <shobjidl_core.h>
// K32GetModuleFileNameExW 的声明在 <psapi.h>（WIN32_LEAN_AND_MEAN 下 <windows.h> 不带它）。PSAPI_VERSION=2 时它按 K32 前缀
// 声明、从 kernel32.dll 导入，与官方的导入表一致（官方导入的是 KERNEL32.dll!K32GetModuleFileNameExW，不导入 psapi.dll）。
#ifndef PSAPI_VERSION
#define PSAPI_VERSION 2
#endif
#include <psapi.h>

#include <algorithm>
#include <cwchar>
#include <cwctype>
#include <list>
#include <unordered_map>

namespace ax_win {

// ============================================================================
// 全局唯一状态定义（跨 TU 单一所有者）
// ============================================================================

std::atomic<bool> g_startup_ok{true};
std::atomic<bool> g_com_initialized{false};
std::atomic<int> g_active_envs{0};
std::atomic<int> g_com_init_envs{0};
std::atomic<bool> g_shutting_down{false};
std::atomic<DWORD> g_self_integrity_rid{0x2000};
std::atomic<bool> g_self_integrity_queried{false};
std::mutex g_startup_error_mutex;
std::wstring g_startup_error;

std::mutex g_uia_mutex;
IUIAutomation* g_uia = nullptr;

std::atomic<int> g_dpi_awareness{-1};
std::atomic<bool> g_dpi_per_monitor_v2{false};
// 初值 0（none）：官方的模式值全局量初值 0，InitModule 必然覆写。
std::atomic<int> g_dpi_awareness_mode{kDpiModeNone};

std::atomic<int64_t> g_ref_generation{0};

std::mutex g_focus_mutex;
bool g_prevent_activation = false;

std::mutex g_held_chords_mutex;
std::map<uint64_t, AxChord> g_held_chords;
std::atomic<uint64_t> g_held_chord_seq{0};

std::atomic<uint64_t> g_mutation_sequence{0};
std::atomic<uint64_t> g_external_input_sequence{0};
std::atomic<ULONG_PTR> g_extra_info_tag{0};
std::atomic<bool> g_hooks_installed{false};
std::atomic<uint64_t> g_input_counter_own{0};
std::atomic<uint64_t> g_input_counter_other_injected{0};
std::atomic<uint64_t> g_input_counter_unmarked{0};
std::atomic<uint64_t> g_input_counter_truncated_tag{0};

// —— 元素缓存（定义见 ax_win_shared.h 的 ElementCacheEntry 说明） ——
std::mutex g_element_map_mutex;
std::list<ElementCacheEntry> g_element_lru;
std::unordered_map<std::string, std::list<ElementCacheEntry>::iterator> g_element_by_ref;

uint64_t MarkMutation() {
  return g_mutation_sequence.fetch_add(1, std::memory_order_acq_rel) + 1;
}

std::string GetProducerId() {
  // 回官方（台账 116 第二块）：官方 0x18000b5b0 每次现算，没有任何静态量——GetCurrentProcessId、
  // 进程创建 FILETIME（0x18000b510：OpenProcess＋GetProcessTimes），拼成 "<pid>:<创建 FILETIME>"。
  // 原先用 std::call_once 只算一次、取的是首次调用时刻的 GetSystemTimeAsFileTime：写法带进了官方没有的
  // InitOnceBeginInitialize／InitOnceComplete 导入，值也和官方不同。
  return std::to_string(GetCurrentProcessId()) + ":" + QueryProcessStartTime(GetCurrentProcessId());
}

// ============================================================================
// 启动态：失败登记 / DPI / 会话 / 完整性 / 锁屏 / 输入桌面
// ============================================================================

void SetStartupFailure(const wchar_t* error) {
  // 官方语义：失败即粘滞——后续步骤一律以 g_startup_ok 短路，首个错误串不被覆写。
  g_startup_ok.store(false, std::memory_order_release);
  std::lock_guard<std::mutex> lock(g_startup_error_mutex);
  g_startup_error = error ? error : L"";
}

namespace {

// 读回线程 DPI 上下文并写入启动缓存（官方进程级/线程级两条支路共用的验真）。
// 上下文句柄为空时保持 g_dpi_per_monitor_v2 原值（官方 0x18004810f / 0x18004816d）。
bool CacheDpiAwarenessFromThreadContext() {
  const DPI_AWARENESS_CONTEXT ctx = GetThreadDpiAwarenessContext();
  if (!ctx) return g_dpi_per_monitor_v2.load(std::memory_order_acquire);
  g_dpi_awareness.store(static_cast<int>(GetAwarenessFromDpiAwarenessContext(ctx)),
                        std::memory_order_release);
  const bool per_monitor_v2 =
      AreDpiAwarenessContextsEqual(ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) == 1;
  g_dpi_per_monitor_v2.store(per_monitor_v2, std::memory_order_release);
  return per_monitor_v2;
}

std::wstring LowerCopy(const std::wstring& text) {
  std::wstring out(text);
  for (auto& ch : out) ch = static_cast<wchar_t>(std::towlower(ch));
  return out;
}

std::wstring BaseNameOf(const std::wstring& path) {
  const size_t slash = path.find_last_of(L"\\/");
  return slash == std::wstring::npos ? path : path.substr(slash + 1);
}

bool IsAppWindowExStyle(LONG_PTR ex_style) {
  return (ex_style & (WS_EX_APPWINDOW | WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW;
}

}  // namespace

void InitDpiAwareness() {
  // 官方 0x180048098–0x18004817c 逐分支对照（回官方，台账 116 第二块；线程级入口改为官方的静态导入）：
  //  ① GetModuleHandleW(user32) → GetProcAddress("SetProcessDpiAwarenessContext")，取得到就调 (-4)；
  //  ② 返回 1 → 读回线程上下文验真，真则模式 2（process），否则 0（none）——进程级支路不再回退线程级；
  //  ③ user32 或函数取不到 → 先调 SetProcessDPIAware()（0x18004811f）；
  //  ④ 进程级没走通 → 直接静态调用 SetThreadDpiAwarenessContext(-4)（0x18004812c）再验真，真则模式 1（thread）。
  // 模式值只在这里写一次；读它的是 dpiAwarenessInfo 与各条线程上的 ScopedDpiAwareness（规格 §17.2.2 的时序图）。
  using SetProcessDpiAwarenessContextFn = BOOL(WINAPI*)(DPI_AWARENESS_CONTEXT);
  int mode = kDpiModeNone;
  bool process_ok = false;
  bool api_missing = true;
  HMODULE user32 = GetModuleHandleW(L"user32.dll");
  if (user32) {
    const auto set_process = reinterpret_cast<SetProcessDpiAwarenessContextFn>(
        GetProcAddress(user32, "SetProcessDpiAwarenessContext"));
    if (set_process) {
      api_missing = false;
      if (set_process(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) == 1) {
        process_ok = true;
        mode = CacheDpiAwarenessFromThreadContext() ? kDpiModeProcess : kDpiModeNone;
      }
    }
  }
  if (!process_ok) {
    if (api_missing) (void)SetProcessDPIAware();
    (void)SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    mode = CacheDpiAwarenessFromThreadContext() ? kDpiModeThread : kDpiModeNone;
  }
  g_dpi_awareness_mode.store(mode, std::memory_order_release);
}

bool CheckInteractiveSession(std::wstring* error) {
  // 官方 CheckInteractiveSession 0x180004650 逐分支对照（错误串逐字）：
  //  ProcessIdToSessionId 失败 → "ProcessIdToSessionId failed"；Session 0 → 官方 Session 0 串；
  //  GetThreadDesktop 为空 → "GetThreadDesktop returned NULL"；UOI_NAME 失败 → 官方 UOI 串；
  //  桌面名 != L"default"（_wcsicmp 不区分大小写）→ "non-interactive desktop '<name>'"。
  DWORD session_id = 0;
  if (!ProcessIdToSessionId(GetCurrentProcessId(), &session_id)) {
    if (error) *error = L"ProcessIdToSessionId failed";
    return false;
  }
  if (session_id == 0) {
    if (error) *error = L"process is in Session 0 (no interactive desktop)";
    return false;
  }
  HDESK desktop = GetThreadDesktop(GetCurrentThreadId());
  if (!desktop) {
    if (error) *error = L"GetThreadDesktop returned NULL";
    return false;
  }
  wchar_t name[256]{};  // 官方缓冲 0x200 字节（256 wchar）
  DWORD needed = 0;
  if (!GetUserObjectInformationW(desktop, UOI_NAME, name, static_cast<DWORD>(sizeof(name)),
                                 &needed)) {
    if (error) *error = L"GetUserObjectInformationW(UOI_NAME) failed";
    return false;
  }
  // 桌面名与 L"default" 比较经 CRT _wcsicmp 包装（官方 0x180083d30：带 locale 第 3 参的
  // 不区分大小写比较）。系统默认桌面实际名为 "Default"（首字母大写），若按区分大小写比较会在
  // Session 1 误判为 non-interactive desktop，故此处必须用 _wcsicmp。
  if (_wcsicmp(name, L"default") == 0) return true;
  if (error) *error = L"non-interactive desktop '" + std::wstring(name) + L"'";
  return false;
}

bool QueryProcessIntegrityRid(HANDLE process, DWORD* out_rid) {
  // 官方 QueryPidIntegrityRid 0x1800049b0：两次 GetTokenInformation(TokenIntegrityLevel) →
  // IsValidSid → *GetSidSubAuthorityCount → *GetSidSubAuthority(sid, count-1)。
  if (!process || !out_rid) return false;
  *out_rid = 0;
  ScopedHandle token;
  HANDLE raw_token = nullptr;
  if (!OpenProcessToken(process, TOKEN_QUERY, &raw_token)) return false;
  token.Reset(raw_token);
  DWORD size = 0;
  GetTokenInformation(token.Get(), TokenIntegrityLevel, nullptr, 0, &size);
  if (size == 0) return false;
  std::vector<BYTE> buffer(size);
  if (!GetTokenInformation(token.Get(), TokenIntegrityLevel, buffer.data(), size, &size)) {
    return false;
  }
  const auto* label = reinterpret_cast<const TOKEN_MANDATORY_LABEL*>(buffer.data());
  PSID sid = label->Label.Sid;
  if (!sid || !IsValidSid(sid)) return false;
  const UCHAR count = *GetSidSubAuthorityCount(sid);
  if (count == 0) return false;
  *out_rid = *GetSidSubAuthority(sid, static_cast<DWORD>(count - 1));
  return true;
}

bool QueryPidIntegrityRid(DWORD pid, DWORD* out_rid) {
  if (pid == 0 || !out_rid) return false;
  ScopedHandle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!process) return false;
  return QueryProcessIntegrityRid(process.Get(), out_rid);
}

bool TargetExceedsSelfIntegrity(DWORD pid) {
  DWORD rid = 0;
  return QueryPidIntegrityRid(pid, &rid) &&
         rid > g_self_integrity_rid.load(std::memory_order_acquire);
}

bool PassesIntegrityGate(DWORD pid) {
  // 官方完整性门禁（activateApplication 0x180046a5a–0x180046a90、activateWindow 0x180047913–0x180047943），
  // 三条都是拒绝：① 自身级别在 InitModule 没读到（官方 [0x1800c6073] 为 0）→ false；② 目标进程的级别读不到
  // （官方 0x1800049b0 返回假）→ false；③ 目标级别高于自身（官方无符号比较 ja）→ false。
  // 此前 activateApplication 写成「已读到自身级别且目标更高才拒绝」，前两条都是放行；activateWindow 没有门禁。
  if (!g_self_integrity_queried.load(std::memory_order_acquire)) return false;
  DWORD rid = 0;
  if (!QueryPidIntegrityRid(pid, &rid)) return false;
  return rid <= g_self_integrity_rid.load(std::memory_order_acquire);
}

bool IsLockScreenOrLogonProcess(DWORD pid) {
  // 官方 0x1800695e0：进程映像路径 → 基名 → 小写 → 精确比对三个映像名。
  const std::wstring base = LowerCopy(BaseNameOf(QueryProcessImagePath(pid)));
  if (base.empty()) return false;
  return base == L"lockapp.exe" || base == L"logonui.exe" || base == L"winlogon.exe";
}

bool IsInputDesktopDefault() {
  // 安全桌面（UAC 的 Winlogon 桌面、屏保）期间 OpenInputDesktop 对普通线程失败或名字非 "default"。
  HDESK desktop = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
  if (!desktop) return false;
  wchar_t name[256]{};
  DWORD needed = 0;
  const BOOL ok =
      GetUserObjectInformationW(desktop, UOI_NAME, name, static_cast<DWORD>(sizeof(name)), &needed);
  CloseDesktop(desktop);
  // 与 CheckInteractiveSession 同口径：不区分大小写比较（系统桌面名为 "Default"）。
  return ok != FALSE && _wcsicmp(name, L"default") == 0;
}

// ============================================================================
// 动态加载 Win32 API 封装
// ============================================================================

HRESULT DynamicDwmGetWindowAttribute(HWND hwnd, DWORD dwAttribute, PVOID pvAttribute,
                                     DWORD cbAttribute) {
  // 原因：官方 PE 导入表中 dwmapi.dll 严格仅导入 DwmFlush，所有 DwmGetWindowAttribute
  // 调用走运行时 LoadLibraryW + GetProcAddress，避免触发静态导入漂移。
  // 回官方（台账 116 第二块）：官方 0x18000d491 是两个函数内静态量（LoadLibraryW 在 0x18000d4c8、
  // GetProcAddress 在 0x18000d518），线程安全初始化由编译器负责（_Init_thread_header／_Init_thread_footer，
  // 官方 0x180075960／0x1800758f4）。原先写成 std::call_once，带进了官方没有的 InitOnce* 导入。
  using DwmGetWindowAttributeFn = HRESULT(WINAPI*)(HWND, DWORD, PVOID, DWORD);
  static const HMODULE dwmapi = LoadLibraryW(L"dwmapi.dll");
  static const DwmGetWindowAttributeFn fn =
      dwmapi ? reinterpret_cast<DwmGetWindowAttributeFn>(
                   GetProcAddress(dwmapi, "DwmGetWindowAttribute"))
             : nullptr;
  if (!fn) return E_NOTIMPL;
  return fn(hwnd, dwAttribute, pvAttribute, cbAttribute);
}

HRESULT DynamicGetDpiForMonitor(HMONITOR mon, int dpiType, UINT* dpiX, UINT* dpiY) {
  // 原因：官方 PE 12 标准 DLL 导入面不含 Shcore.dll，不静态链接 shcore.lib。
  // 回官方（台账 116 第二块）：官方 displays（LoadLibraryW 在 0x18001db74、GetProcAddress 在 0x18001db8c、
  // FreeLibrary 在 0x18001dbb7）每次调用都现取、用完即放，不缓存；这里同写法。
  using GetDpiForMonitorFn = HRESULT(WINAPI*)(HMONITOR, int, UINT*, UINT*);
  HMODULE mod = LoadLibraryW(L"Shcore.dll");
  if (!mod) return E_NOTIMPL;
  const auto fn = reinterpret_cast<GetDpiForMonitorFn>(GetProcAddress(mod, "GetDpiForMonitor"));
  const HRESULT hr = fn ? fn(mon, dpiType, dpiX, dpiY) : E_NOTIMPL;
  FreeLibrary(mod);
  return hr;
}

// ============================================================================
// 打标输入转发包装（全部 SendInput / SetCursorPos 写路径的唯一出口）
// ============================================================================

UINT SendTaggedInput(UINT count, LPINPUT inputs) {
  if (!inputs || count == 0) return 0;
  ULONG_PTR tag = g_extra_info_tag.load(std::memory_order_acquire);
  if (tag != 0) {
    for (UINT i = 0; i < count; i++) {
      if (inputs[i].type == INPUT_MOUSE) {
        inputs[i].mi.dwExtraInfo = tag;
      } else if (inputs[i].type == INPUT_KEYBOARD) {
        inputs[i].ki.dwExtraInfo = tag;
      }
    }
  }
  const UINT sent = SendInput(count, inputs, sizeof(INPUT));
  // 写变更序号：W15 的 LL Hook 据此区分「自己注入的输入」与外部输入；tag 为 0 时同样计数。
  if (sent != 0) MarkMutation();
  return sent;
}

BOOL SetTaggedCursorPos(int x, int y) {
  const BOOL moved = SetCursorPos(x, y);
  if (moved) MarkMutation();
  return moved;
}

// ============================================================================
// 字符串与 N-API 基础工具
// ============================================================================

std::wstring Widen(const std::string& s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (n <= 0) return {};
  std::wstring w(static_cast<size_t>(n), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), w.data(), n);
  return w;
}

std::string Narrow(const std::wstring& w) {
  if (w.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0,
                              nullptr, nullptr);
  if (n <= 0) return {};
  std::string s(static_cast<size_t>(n), '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), s.data(), n, nullptr,
                      nullptr);
  return s;
}

Napi::Value TypeErrorThrow(Napi::Env env, const char* msg) {
  Napi::TypeError::New(env, msg).ThrowAsJavaScriptException();
  return env.Undefined();
}

bool IsNum(const Napi::Value& v) { return v.IsNumber(); }

bool IsFiniteNum(const Napi::Value& v) {
  return v.IsNumber() && std::isfinite(v.As<Napi::Number>().DoubleValue());
}

bool IsFiniteInt(const Napi::Value& v) {
  if (!v.IsNumber()) return false;
  double d = v.As<Napi::Number>().DoubleValue();
  return std::isfinite(d) && d == std::floor(d);
}

bool IsStr(const Napi::Value& v) { return v.IsString(); }

Napi::Object AxErrorResult(Napi::Env env, const char* axError) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("axError", Napi::String::New(env, axError));
  return obj;
}

Napi::Object OkResult(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("axError", env.Null());
  return obj;
}

Napi::Value BoundsArray(Napi::Env env, LONG x, LONG y, LONG w, LONG h) {
  auto arr = Napi::Array::New(env, 4);
  arr.Set(uint32_t{0}, Napi::Number::New(env, static_cast<double>(x)));
  arr.Set(uint32_t{1}, Napi::Number::New(env, static_cast<double>(y)));
  arr.Set(uint32_t{2}, Napi::Number::New(env, static_cast<double>(w)));
  arr.Set(uint32_t{3}, Napi::Number::New(env, static_cast<double>(h)));
  return arr;
}

Napi::Object BoundsObject(Napi::Env env, LONG x, LONG y, LONG w, LONG h) {
  auto obj = Napi::Object::New(env);
  obj.Set("x", Napi::Number::New(env, static_cast<double>(x)));
  obj.Set("y", Napi::Number::New(env, static_cast<double>(y)));
  obj.Set("width", Napi::Number::New(env, static_cast<double>(w)));
  obj.Set("height", Napi::Number::New(env, static_cast<double>(h)));
  return obj;
}

// ============================================================================
// 进程 / 窗口 / AUMID 基础查询工具
// ============================================================================

// 回官方（台账 116 第二块）：官方 0x18000cd60——OpenProcess(0x1000, 0, pid) →
// K32GetModuleFileNameExW(句柄, NULL, 缓冲, 0x104)（导入调用在 0x18000ce05）→ CloseHandle，缓冲是 260 个 wchar；
// 返回值非 0 才按返回的长度取串，否则是空串。路径超过 259 个字符时会被截断（官方同样截断）。
// 用在按「窗口或应用所属进程的映像路径」取值的地方，调用点的归位见 win 规格 §17.2.3。
std::wstring ProcessImagePathK32(DWORD pid) {
  if (pid == 0) return {};
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!h) return {};
  wchar_t buf[MAX_PATH]{};
  const DWORD len = K32GetModuleFileNameExW(h.Get(), nullptr, buf, MAX_PATH);
  if (len == 0) return {};
  return std::wstring(buf, len);
}

// 官方 0x180068fa0：OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) + QueryFullProcessImageNameW（导入调用在 0x1800690c4），
// 32768 wchar 动态缓冲，不受 260 字符限制。官方只在锁屏／登录进程判断与截图校验里用它（0x1800695e0、0x1800698c0、
// 0x18006ddf0 三个调用者）；其余取映像路径的地方走上面的 ProcessImagePathK32（回官方，台账 116 第二块）。
std::wstring QueryProcessImagePath(DWORD pid) {
  if (pid == 0) return {};
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!h) return {};
  std::vector<wchar_t> buf(kProcessImageNameBufWchars, L'\0');
  DWORD size = static_cast<DWORD>(buf.size());
  if (!QueryFullProcessImageNameW(h.Get(), 0, buf.data(), &size)) return {};
  return std::wstring(buf.data(), size);
}

std::wstring QueryWindowAumid(HWND hwnd) {
  IPropertyStore* store = nullptr;
  if (!hwnd || FAILED(SHGetPropertyStoreForWindow(hwnd, IID_PPV_ARGS(&store))) || !store) return {};
  PROPVARIANT pv{};
  std::wstring out;
  if (SUCCEEDED(store->GetValue(PKEY_AppUserModel_ID, &pv))) {
    if (pv.vt == VT_LPWSTR && pv.pwszVal) {
      out = pv.pwszVal;
    } else if (pv.vt == VT_BSTR && pv.bstrVal) {
      out.assign(pv.bstrVal, SysStringLen(pv.bstrVal));
    }
  }
  PropVariantClear(&pv);
  store->Release();
  return out;
}

bool TryGetPackagedAumid(HWND hwnd, std::wstring* out) {
  // 官方 0x18000c8b0 逐分支对照：长度 1..512；首个 '!' 不在 0 号位且其后至少 1 个字符
  // （0x18000ca0a / 0x18000ca1f）；其后不得再有 '!'（0x18000ca47）；
  // 最后对**整个字符串** [0, size) 逐字符校验（0x18000ca61–0x18000cab1）：任一字符 <= L' '、
  // 为 '\\' 或 '/' 即判否——前缀含路径或空格的 AUMID 即便带 '!' 也不是打包应用标识。
  // 修复依据（W11 复核）：首版只校验 '!' 之后的后缀，会把 "C:\\Apps\\Foo!App" 误判为打包 AUMID。
  if (!hwnd || !out) return false;
  std::wstring aumid = QueryWindowAumid(hwnd);
  const size_t size = aumid.size();
  if (size == 0 || size > 512) return false;
  const size_t bang = aumid.find(L'!');
  if (bang == std::wstring::npos || bang == 0 || bang + 1 >= size) return false;
  if (aumid.find(L'!', bang + 1) != std::wstring::npos) return false;
  for (size_t i = 0; i < size; i++) {
    const wchar_t ch = aumid[i];
    if (ch <= L' ' || ch == L'\\' || ch == L'/') return false;
  }
  *out = std::move(aumid);
  return true;
}

RECT GetExtendedWindowRect(HWND hwnd) {
  RECT r{};
  if (FAILED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaExtendedFrameBounds, &r, sizeof(r))) ||
      (r.right - r.left <= 0 && r.bottom - r.top <= 0)) {
    GetWindowRect(hwnd, &r);
  }
  return r;
}

bool TryGetValidWindowRect(HWND hwnd, RECT* out_rect) {
  // 官方 0x1800753d0 逐分支对照：先取 DWMWA_EXTENDED_FRAME_BOUNDS，成功且宽高均严格 > 0 即采纳；
  // 否则回退 GetWindowRect，成功且宽高均严格 > 0 即采纳；否则返回 false。
  // 修复依据（W11 验收）：explorer.exe 存在 0x0 可见未遮蔽壳窗（ApplicationManager_ImmersiveShellWindow，
  // rect=[5120,0,5120,0]），官方 listWindows / captureApp 经 0x1800104f0 → 0x1800753d0 过滤，
  // 而 applicationInfo 走 FindMainWindowOfPid → AppEntryToJs 不走此滤窗，两侧因此保持一致。
  if (!hwnd || !out_rect) return false;
  RECT r{};
  if (SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaExtendedFrameBounds, &r, sizeof(r))) &&
      r.right > r.left && r.bottom > r.top) {
    *out_rect = r;
    return true;
  }
  r = {};
  if (GetWindowRect(hwnd, &r) && r.right > r.left && r.bottom > r.top) {
    *out_rect = r;
    return true;
  }
  return false;
}

std::string ExeShortName(const std::wstring& exe_path) {
  std::wstring name = BaseNameOf(exe_path);
  if (name.size() > 4 && _wcsicmp(name.substr(name.size() - 4).c_str(), L".exe") == 0) {
    name = name.substr(0, name.size() - 4);
  }
  return Narrow(name);
}

std::string QueryProcessStartTime(DWORD pid) {
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!h) return "0";
  FILETIME ft{}, dummy1{}, dummy2{}, dummy3{};
  if (!GetProcessTimes(h.Get(), &ft, &dummy1, &dummy2, &dummy3)) ft = {};
  ULONGLONG v = (static_cast<ULONGLONG>(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
  return std::to_string(v);
}

// ============================================================================
// W11 窗口基础查询（标题 / 官方顶层窗口过滤 / 主窗口选择）
// ============================================================================

std::wstring WindowTextOf(HWND hwnd) {
  // 官方 0x18000d110：GetWindowTextLengthW 取长 → 按 len+1 分配 → GetWindowTextW。
  // 取代 W10 各处固定 wchar_t[512] 截断（parity「标题 > 600 字符完整」验收项）。
  if (!hwnd) return {};
  const int length = GetWindowTextLengthW(hwnd);
  if (length <= 0) return {};
  std::wstring text(static_cast<size_t>(length) + 1, L'\0');
  const int copied = GetWindowTextW(hwnd, &text[0], length + 1);
  text.resize(copied > 0 ? static_cast<size_t>(copied) : 0);
  return text;
}

std::vector<HWND> EnumVisibleAppWindows(DWORD pid_filter) {
  // 官方 0x18000c5e0：EnumWindows（Z 序自顶向下）→ IsWindowVisible →
  // (GetWindowLongW(GWL_EXSTYLE) & (WS_EX_APPWINDOW|WS_EX_TOOLWINDOW)) != WS_EX_TOOLWINDOW → 可选 pid 过滤。
  std::vector<HWND> out;
  struct Ctx {
    std::vector<HWND>* out;
    DWORD pid_filter;
  } ctx{&out, pid_filter};
  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(lp);
        if (!hwnd || !IsWindowVisible(hwnd)) return TRUE;
        if (!IsAppWindowExStyle(GetWindowLongPtrW(hwnd, GWL_EXSTYLE))) return TRUE;
        if (c->pid_filter != 0) {
          DWORD pid = 0;
          GetWindowThreadProcessId(hwnd, &pid);
          if (pid != c->pid_filter) return TRUE;
        }
        c->out->push_back(hwnd);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));
  return out;
}

bool HasAppWindowExStyle(HWND hwnd) {
  // 官方 activateApplication 的前台快路径（0x180046adf）、第一个窗口的复核（0x180046cea）、activateWindow 的
  // 窗口检查（0x180047883）与枚举 0x18000c6f5 内联的是同一个判据；掩码只在 IsAppWindowExStyle 定义一次。
  return IsAppWindowExStyle(GetWindowLongW(hwnd, GWL_EXSTYLE));
}

HWND FindMainWindowOfPid(DWORD pid) {
  // 官方 0x18000d310：前台窗口属该 pid 且可见、非纯工具窗 → 直接采用；
  // 否则遍历该 pid 的可见应用窗：跳过最小化（IsIconic）与 cloaked、宽高须 > 0；
  // 首个候选不限尺寸，其后候选须 ≥50×50 且面积更大；无候选回退枚举首窗。
  if (pid == 0) return nullptr;
  HWND foreground = GetForegroundWindow();
  if (foreground) {
    DWORD foreground_pid = 0;
    GetWindowThreadProcessId(foreground, &foreground_pid);
    if (foreground_pid == pid && IsWindowVisible(foreground) &&
        IsAppWindowExStyle(GetWindowLongPtrW(foreground, GWL_EXSTYLE))) {
      return foreground;
    }
  }
  const std::vector<HWND> windows = EnumVisibleAppWindows(pid);
  HWND best = nullptr;
  bool has_candidate = false;
  long long best_area = 0;
  for (HWND hwnd : windows) {
    if (!hwnd || IsIconic(hwnd)) continue;
    int cloaked = 0;
    if (SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked))) &&
        cloaked != 0) {
      continue;
    }
    RECT r{};
    GetWindowRect(hwnd, &r);
    const long long width = static_cast<long long>(r.right) - static_cast<long long>(r.left);
    const long long height = static_cast<long long>(r.bottom) - static_cast<long long>(r.top);
    if (width <= 0 || height <= 0) continue;
    if (has_candidate && (width < 50 || height < 50)) continue;
    const long long area = width * height;
    if (has_candidate && area <= best_area) continue;
    best = hwnd;
    best_area = area;
    has_candidate = true;
  }
  if (best) return best;
  return windows.empty() ? nullptr : windows.front();
}

}  // namespace ax_win
