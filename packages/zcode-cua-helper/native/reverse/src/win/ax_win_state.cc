// ax_win_state.cc —— 全局唯一状态定义、动态 DLL 加载封装与公共基础工具

#include "ax_win_shared.h"

// WIN32_LEAN_AND_MEAN 下 <windows.h> 不会隐式引入 <shellapi.h>，
// SHGetPropertyStoreForWindow 声明位于 <shellapi.h>，必须显式包含。
#include <shellapi.h>
#include <propkey.h>
#include <shobjidl_core.h>

#include <cwchar>

namespace ax_win {

// ============================================================================
// 全局唯一状态定义（跨 TU 单一所有者）
// ============================================================================

std::atomic<bool> g_startup_ok{true};
std::atomic<bool> g_com_initialized{false};
std::atomic<bool> g_shutting_down{false};
std::atomic<DWORD> g_self_integrity_rid{0x2000};
std::mutex g_startup_error_mutex;
std::wstring g_startup_error;

std::atomic<int> g_dpi_awareness{-1};
std::atomic<bool> g_dpi_per_monitor_v2{false};
std::atomic<const char*> g_dpi_awareness_scope{"process"};

IUIAutomation* g_uia = nullptr;
std::once_flag g_uia_once;
std::mutex g_element_map_mutex;
std::deque<std::pair<std::string, IUIAutomationElement*>> g_element_map;
std::atomic<int64_t> g_ref_generation{0};

std::mutex g_focus_mutex;
bool g_prevent_activation = false;

std::atomic<uint64_t> g_mutation_sequence{0};
std::atomic<uint64_t> g_external_input_sequence{0};
std::atomic<ULONG_PTR> g_extra_info_tag{0};
std::atomic<bool> g_hooks_installed{false};
std::atomic<uint64_t> g_input_counter_own{0};
std::atomic<uint64_t> g_input_counter_other_injected{0};
std::atomic<uint64_t> g_input_counter_unmarked{0};
std::atomic<uint64_t> g_input_counter_truncated_tag{0};

uint64_t MarkMutation() {
  return g_mutation_sequence.fetch_add(1, std::memory_order_acq_rel) + 1;
}

std::string GetProducerId() {
  static std::once_flag once;
  static std::string producer_id;
  std::call_once(once, []() {
    FILETIME ft{};
    GetSystemTimeAsFileTime(&ft);
    ULONGLONG v = (static_cast<ULONGLONG>(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
    producer_id = std::to_string(GetCurrentProcessId()) + ":" + std::to_string(v);
  });
  return producer_id;
}

// ============================================================================
// 动态加载 Win32 API 封装
// ============================================================================

HRESULT DynamicDwmGetWindowAttribute(HWND hwnd, DWORD dwAttribute, PVOID pvAttribute,
                                     DWORD cbAttribute) {
  // 原因：官方 PE 导入表中 dwmapi.dll 严格仅导入 DwmFlush，所有 DwmGetWindowAttribute
  // 调用走运行时 LoadLibraryW + GetProcAddress，避免触发静态导入漂移。
  using DwmGetWindowAttributeFn = HRESULT(WINAPI*)(HWND, DWORD, PVOID, DWORD);
  static std::once_flag once;
  static DwmGetWindowAttributeFn fn = nullptr;
  std::call_once(once, []() {
    HMODULE mod = LoadLibraryW(L"dwmapi.dll");
    if (mod) {
      fn = reinterpret_cast<DwmGetWindowAttributeFn>(
          GetProcAddress(mod, "DwmGetWindowAttribute"));
    }
  });
  if (!fn) return E_NOTIMPL;
  return fn(hwnd, dwAttribute, pvAttribute, cbAttribute);
}

HRESULT DynamicGetDpiForMonitor(HMONITOR mon, int dpiType, UINT* dpiX, UINT* dpiY) {
  // 原因：官方 PE 12 标准 DLL 导入面不含 Shcore.dll，严禁静态链接 shcore.lib。
  using GetDpiForMonitorFn = HRESULT(WINAPI*)(HMONITOR, int, UINT*, UINT*);
  static std::once_flag once;
  static GetDpiForMonitorFn fn = nullptr;
  std::call_once(once, []() {
    HMODULE mod = LoadLibraryW(L"Shcore.dll");
    if (mod) {
      fn = reinterpret_cast<GetDpiForMonitorFn>(GetProcAddress(mod, "GetDpiForMonitor"));
    }
  });
  if (!fn) return E_NOTIMPL;
  return fn(mon, dpiType, dpiX, dpiY);
}

DPI_AWARENESS_CONTEXT DynamicSetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT ctx) {
  using SetThreadDpiAwarenessContextFn = DPI_AWARENESS_CONTEXT(WINAPI*)(DPI_AWARENESS_CONTEXT);
  static std::once_flag once;
  static SetThreadDpiAwarenessContextFn fn = nullptr;
  std::call_once(once, []() {
    HMODULE mod = GetModuleHandleW(L"user32.dll");
    if (mod) {
      fn = reinterpret_cast<SetThreadDpiAwarenessContextFn>(
          GetProcAddress(mod, "SetThreadDpiAwarenessContext"));
    }
  });
  if (!fn) return nullptr;
  return fn(ctx);
}

// ============================================================================
// 打标输入转发包装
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
  return SendInput(count, inputs, sizeof(INPUT));
}

BOOL SetTaggedCursorPos(int x, int y) {
  return SetCursorPos(x, y);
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

std::wstring QueryProcessImagePath(DWORD pid) {
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!h) return {};
  wchar_t buf[1024]{};
  DWORD size = static_cast<DWORD>(sizeof(buf) / sizeof(buf[0]));
  if (!QueryFullProcessImageNameW(h.Get(), 0, buf, &size)) return {};
  return std::wstring(buf, size);
}

std::wstring QueryWindowAumid(HWND hwnd) {
  IPropertyStore* store = nullptr;
  if (FAILED(SHGetPropertyStoreForWindow(hwnd, IID_PPV_ARGS(&store))) || !store) return {};
  std::wstring out;
  PROPVARIANT pv{};
  if (SUCCEEDED(store->GetValue(PKEY_AppUserModel_ID, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
    out = pv.pwszVal;
  }
  PropVariantClear(&pv);
  store->Release();
  return out;
}

RECT GetExtendedWindowRect(HWND hwnd) {
  RECT r{};
  if (FAILED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaExtendedFrameBounds, &r, sizeof(r))) ||
      (r.right - r.left <= 0 && r.bottom - r.top <= 0)) {
    GetWindowRect(hwnd, &r);
  }
  return r;
}

std::string ExeShortName(const std::wstring& exe_path) {
  size_t slash = exe_path.find_last_of(L"\\/");
  std::wstring name = slash == std::wstring::npos ? exe_path : exe_path.substr(slash + 1);
  if (name.size() > 4 && _wcsicmp(name.substr(name.size() - 4).c_str(), L".exe") == 0) {
    name = name.substr(0, name.size() - 4);
  }
  return Narrow(name);
}

bool WindowMatchesTarget(HWND hwnd, DWORD pid, const std::wstring& bundle) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  DWORD wpid = 0;
  GetWindowThreadProcessId(hwnd, &wpid);
  if (wpid != pid || bundle.empty()) return false;
  std::wstring img = QueryProcessImagePath(wpid);
  return !img.empty() && lstrcmpiW(img.c_str(), bundle.c_str()) == 0;
}

std::string QueryProcessStartTime(DWORD pid) {
  ScopedHandle h(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid));
  if (!h) return "0";
  FILETIME ft{}, dummy1{}, dummy2{}, dummy3{};
  if (!GetProcessTimes(h.Get(), &ft, &dummy1, &dummy2, &dummy3)) ft = {};
  ULONGLONG v = (static_cast<ULONGLONG>(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
  return std::to_string(v);
}

}  // namespace ax_win
