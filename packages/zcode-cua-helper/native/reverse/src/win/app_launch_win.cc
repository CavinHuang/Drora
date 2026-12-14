// app_launch_win.cc —— 应用激活、窗口激活、AUMID 启动与已安装应用枚举（2 路 SafeAsyncWorker）

#include "ax_win_shared.h"

#include <propkey.h>
#include <shlguid.h>
#include <shobjidl_core.h>
#include <winver.h>

#include <cmath>
#include <cwchar>
#include <cwctype>
#include <map>

namespace ax_win {

namespace {

struct InstalledAppRecordData {
  std::string name;
  std::string aumid;
  std::string target;
  std::string args;
  std::string desc;
};

std::wstring Hex4Word(unsigned v) {
  const wchar_t* digits = L"0123456789abcdef";
  std::wstring s(4, L'0');
  for (int i = 3; i >= 0; i--) {
    s[static_cast<size_t>(i)] = digits[v & 0xf];
    v >>= 4;
  }
  return s;
}

std::string FileDescriptionOf(const std::wstring& exePath) {
  DWORD handle = 0;
  DWORD size = GetFileVersionInfoSizeW(exePath.c_str(), &handle);
  if (!size) return {};
  std::vector<BYTE> buf(size);
  if (!GetFileVersionInfoW(exePath.c_str(), 0, size, buf.data())) return {};
  struct LangCodePage {
    WORD lang;
    WORD code;
  };
  LangCodePage* tr = nullptr;
  UINT trLen = 0;
  if (!VerQueryValueW(buf.data(), L"\\VarFileInfo\\Translation", reinterpret_cast<void**>(&tr),
                      &trLen) ||
      !tr || trLen < sizeof(*tr)) {
    return {};
  }
  std::wstring key =
      L"\\StringFileInfo\\" + Hex4Word(tr[0].lang) + Hex4Word(tr[0].code) + L"\\FileDescription";
  wchar_t* desc = nullptr;
  UINT descLen = 0;
  if (VerQueryValueW(buf.data(), key.c_str(), reinterpret_cast<void**>(&desc), &descLen) && desc &&
      desc[0]) {
    // W11（蓝图工作项 7 / 域 3 G3.7）：去掉尾随空白（iswspace）——版本资源里的 FileDescription
    // 常带填充空格/换行；裁剪后为空视为无描述。（未对官方二进制逐指令复核，依据为蓝图条目。）
    std::wstring text(desc);
    while (!text.empty() && std::iswspace(static_cast<wint_t>(text.back()))) text.pop_back();
    if (text.empty()) return {};
    return Narrow(text);
  }
  return {};
}

Napi::Object InstalledAppRecord(Napi::Env env, const InstalledAppRecordData& rec) {
  auto obj = Napi::Object::New(env);
  obj.Set("name", Napi::String::New(env, rec.name));
  obj.Set("aumid",
          rec.aumid.empty() ? env.Null() : Napi::Value(Napi::String::New(env, rec.aumid)));
  obj.Set("target_path",
          rec.target.empty() ? env.Null() : Napi::Value(Napi::String::New(env, rec.target)));
  obj.Set("arguments",
          rec.args.empty() ? env.Null() : Napi::Value(Napi::String::New(env, rec.args)));
  obj.Set("description",
          rec.desc.empty() ? env.Null() : Napi::Value(Napi::String::New(env, rec.desc)));
  return obj;
}

class LaunchApplicationWorker : public SafeAsyncWorker {
 public:
  LaunchApplicationWorker(Napi::Env env, std::wstring aumid, std::wstring target, std::wstring args)
      : SafeAsyncWorker(env, "LaunchApplicationWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        aumid_(std::move(aumid)),
        target_(std::move(target)),
        args_(std::move(args)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    if (!aumid_.empty()) {
      ScopedComInit com(COINIT_APARTMENTTHREADED);
      if (com.Succeeded()) {
        IApplicationActivationManager* mgr = nullptr;
        if (SUCCEEDED(CoCreateInstance(CLSID_ApplicationActivationManager, nullptr,
                                       CLSCTX_LOCAL_SERVER, IID_PPV_ARGS(&mgr))) &&
            mgr) {
          DWORD pid = 0;
          HRESULT hr = mgr->ActivateApplication(aumid_.c_str(),
                                                args_.empty() ? L"" : args_.c_str(), AO_NONE, &pid);
          mgr->Release();
          if (SUCCEEDED(hr) && pid > 0) pid_ = static_cast<int64_t>(pid);
        }
      }
      return;
    }
    if (!target_.empty()) {
      std::wstring cmdline = L"\"" + target_ + L"\"";
      if (!args_.empty()) cmdline += L" " + args_;
      std::vector<wchar_t> cmdbuf(cmdline.begin(), cmdline.end());
      cmdbuf.push_back(L'\0');
      STARTUPINFOW si{};
      si.cb = sizeof(si);
      PROCESS_INFORMATION pi{};
      if (CreateProcessW(nullptr, cmdbuf.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si,
                         &pi)) {
        pid_ = static_cast<int64_t>(pi.dwProcessId);
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
      }
    }
  }

  void OnOK() override {
    deferred_.Resolve(
        pid_ > 0 ? Napi::Value(Napi::Number::New(Env(), static_cast<double>(pid_))) : Env().Null());
  }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Env().Null()); }

 private:
  Napi::Promise::Deferred deferred_;
  std::wstring aumid_;
  std::wstring target_;
  std::wstring args_;
  int64_t pid_ = 0;
};

class InstalledApplicationsWorker : public SafeAsyncWorker {
 public:
  explicit InstalledApplicationsWorker(Napi::Env env)
      : SafeAsyncWorker(env, "InstalledApplicationsWorker"),
        deferred_(Napi::Promise::Deferred::New(env)) {}

  Napi::Promise Promise() const { return deferred_.Promise(); }

  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    ScopedComInit com(COINIT_APARTMENTTHREADED);
    if (!com.Succeeded()) return;
    BuildStartMenuLnkIndex();
    EnumerateAppsFolder();
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto arr = Napi::Array::New(env, records_.size());
    for (size_t i = 0; i < records_.size(); i++) {
      arr.Set(static_cast<uint32_t>(i), InstalledAppRecord(env, records_[i]));
    }
    deferred_.Resolve(arr);
  }

  void OnError(const Napi::Error&) override { deferred_.Resolve(Napi::Array::New(Env(), 0)); }

 private:
  struct LnkRaw {
    std::wstring target;
    std::wstring args;
  };

  void BuildStartMenuLnkIndex() {
    for (const wchar_t* root : {L"shell:Common Programs", L"shell:Programs"}) {
      IShellItem* folder = nullptr;
      if (FAILED(SHCreateItemFromParsingName(root, nullptr, IID_PPV_ARGS(&folder))) || !folder) {
        continue;
      }
      CollectLnkItems(folder);
      folder->Release();
    }
  }

  void CollectLnkItems(IShellItem* folder) {
    IEnumShellItems* en = nullptr;
    if (FAILED(folder->BindToHandler(nullptr, BHID_EnumItems, IID_PPV_ARGS(&en))) || !en) return;
    IShellItem* item = nullptr;
    ULONG fetched = 0;
    while (SUCCEEDED(en->Next(1, &item, &fetched)) && fetched == 1 && item) {
      SFGAOF attrs = 0;
      if (SUCCEEDED(item->GetAttributes(SFGAO_FOLDER | SFGAO_STREAM, &attrs)) &&
          (attrs & SFGAO_FOLDER) && !(attrs & SFGAO_STREAM)) {
        CollectLnkItems(item);
      } else {
        PWSTR parse = nullptr;
        if (SUCCEEDED(item->GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING, &parse)) && parse) {
          std::wstring lnkPath = parse;
          CoTaskMemFree(parse);
          if (lnkPath.size() > 4 &&
              _wcsicmp(lnkPath.c_str() + lnkPath.size() - 4, L".lnk") == 0) {
            std::wstring name;
            PWSTR dn = nullptr;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_NORMALDISPLAY, &dn)) && dn) {
              name = dn;
              CoTaskMemFree(dn);
            } else {
              name = ShortNameOf(lnkPath);
            }
            if (!name.empty()) {
              LnkRaw raw;
              if (LoadLnkRaw(lnkPath, raw)) lnkIndex_[name].push_back(std::move(raw));
            }
          }
        }
      }
      item->Release();
      item = nullptr;
      fetched = 0;
    }
    en->Release();
  }

  static std::wstring ShortNameOf(const std::wstring& path) {
    size_t cut = path.find_last_of(L"\\/");
    std::wstring base = cut == std::wstring::npos ? path : path.substr(cut + 1);
    if (base.size() > 4 && _wcsicmp(base.c_str() + base.size() - 4, L".lnk") == 0) {
      base.resize(base.size() - 4);
    }
    return base;
  }

  static bool LoadLnkRaw(const std::wstring& lnkPath, LnkRaw& out) {
    IShellLinkW* link = nullptr;
    if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                IID_PPV_ARGS(&link))) ||
        !link) {
      return false;
    }
    IPersistFile* pf = nullptr;
    bool ok = false;
    if (SUCCEEDED(link->QueryInterface(IID_PPV_ARGS(&pf))) && pf) {
      if (SUCCEEDED(pf->Load(lnkPath.c_str(), STGM_READ))) {
        wchar_t buf[MAX_PATH * 4]{};
        WIN32_FIND_DATAW fdata{};
        if (SUCCEEDED(link->GetPath(buf, static_cast<int>(sizeof(buf) / sizeof(wchar_t)), &fdata,
                                    SLGP_UNCPRIORITY)) &&
            buf[0]) {
          out.target = buf;
        }
        wchar_t abuf[MAX_PATH * 4]{};
        if (SUCCEEDED(link->GetArguments(abuf, static_cast<int>(sizeof(abuf) / sizeof(wchar_t)))) &&
            abuf[0]) {
          out.args = abuf;
        }
        ok = true;
      }
      pf->Release();
    }
    link->Release();
    return ok;
  }

  void EnumerateAppsFolder() {
    IShellItem* folder = nullptr;
    if (FAILED(SHCreateItemFromParsingName(L"shell:AppsFolder", nullptr, IID_PPV_ARGS(&folder))) ||
        !folder) {
      return;
    }
    IEnumShellItems* en = nullptr;
    if (SUCCEEDED(folder->BindToHandler(nullptr, BHID_EnumItems, IID_PPV_ARGS(&en))) && en) {
      IShellItem* item = nullptr;
      ULONG fetched = 0;
      while (SUCCEEDED(en->Next(1, &item, &fetched)) && fetched == 1 && item) {
        AppendRecord(item);
        item->Release();
        item = nullptr;
        fetched = 0;
      }
      en->Release();
    }
    folder->Release();
  }

  static bool IsPathLike(const std::wstring& s) {
    return s.find(L':') != std::wstring::npos || s.rfind(L"\\\\", 0) == 0 ||
           s.rfind(L"::", 0) == 0 || s.find(L'\\') != std::wstring::npos;
  }

  void AppendRecord(IShellItem* item) {
    InstalledAppRecordData rec;
    PWSTR name = nullptr;
    if (SUCCEEDED(item->GetDisplayName(SIGDN_NORMALDISPLAY, &name)) && name) {
      rec.name = Narrow(name);
      CoTaskMemFree(name);
    }
    PWSTR parse = nullptr;
    if (SUCCEEDED(item->GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING, &parse)) && parse) {
      std::wstring parseW = parse;
      CoTaskMemFree(parse);
      if (parseW.find(L'!') != std::wstring::npos && !IsPathLike(parseW)) {
        rec.aumid = Narrow(parseW);
      } else {
        ResolveClassicFields(item, parseW, rec);
      }
    }
    if (!rec.name.empty()) records_.push_back(std::move(rec));
  }

  void ResolveClassicFields(IShellItem* item, const std::wstring& parse,
                            InstalledAppRecordData& rec) {
    std::wstring target;
    std::wstring storeArgs;
    IShellItem2* item2 = nullptr;
    if (SUCCEEDED(item->QueryInterface(IID_PPV_ARGS(&item2))) && item2) {
      PROPVARIANT pv{};
      if (SUCCEEDED(item2->GetProperty(PKEY_Link_TargetParsingPath, &pv)) && pv.vt == VT_LPWSTR &&
          pv.pwszVal && pv.pwszVal[0]) {
        target = pv.pwszVal;
      }
      PropVariantClear(&pv);
      PROPVARIANT pva{};
      if (SUCCEEDED(item2->GetProperty(PKEY_Link_Arguments, &pva)) && pva.vt == VT_LPWSTR &&
          pva.pwszVal && pva.pwszVal[0]) {
        storeArgs = pva.pwszVal;
      }
      PropVariantClear(&pva);
      item2->Release();
    }
    if (target.empty() && IsPathLike(parse)) target = parse;
    auto it = lnkIndex_.find(Widen(rec.name));
    if (target.empty() && it != lnkIndex_.end()) {
      for (const LnkRaw& raw : it->second) {
        if (!raw.target.empty()) {
          target = raw.target;
          break;
        }
      }
    }
    if (!(target.size() >= 4 && std::towlower(target[target.size() - 1]) == L'e' &&
          std::towlower(target[target.size() - 2]) == L'x' &&
          std::towlower(target[target.size() - 3]) == L'e' &&
          target[target.size() - 4] == L'.')) {
      return;
    }
    rec.target = Narrow(target);

    std::wstring args = storeArgs;
    if (it != lnkIndex_.end()) {
      const LnkRaw* matched = nullptr;
      const LnkRaw* emptyTargetWithArgs = nullptr;
      for (const LnkRaw& raw : it->second) {
        if (!raw.target.empty() && lstrcmpiW(raw.target.c_str(), target.c_str()) == 0) {
          matched = &raw;
          break;
        }
        if (raw.target.empty() && !raw.args.empty() && !emptyTargetWithArgs) {
          emptyTargetWithArgs = &raw;
        }
      }
      if (matched && !matched->args.empty()) {
        args = matched->args;
      } else if (!matched && emptyTargetWithArgs) {
        args = emptyTargetWithArgs->args;
      }
    }
    if (!args.empty()) rec.args = Narrow(args);

    std::string desc = FileDescriptionOf(target);
    bool blank = !desc.empty() && desc.find_first_not_of(" \t\r\n") == std::string::npos;
    if (!blank) rec.desc = std::move(desc);
  }

  Napi::Promise::Deferred deferred_;
  std::vector<InstalledAppRecordData> records_;
  std::map<std::wstring, std::vector<LnkRaw>> lnkIndex_;
};

}  // namespace

// ============================================================================
// 5 个应用激活与启动 N-API 导出实现
// ============================================================================

// 回官方（台账 116 第七块，win 规格 §17.8.2）：activateApplication／activateWindow 的 pid 上界是 UINT32_MAX
// （官方 0x1800afe00＝4294967295.0），windowId 上界是 2^64（官方 0x1800afe18），均为有限∧整数∧>0。
constexpr double kLaunchMaxPidUint32 = 4294967295.0;
constexpr double kLaunchMaxHandle64 = 18446744073709551616.0;
constexpr double kLaunchTwoPow63 = 9223372036854775808.0;

bool IsValidLaunchPid(double v) {
  return std::isfinite(v) && std::floor(v) == v && v > 0.0 && v <= kLaunchMaxPidUint32;
}

bool IsValidLaunchHandle64(double v) {
  return std::isfinite(v) && std::floor(v) == v && v > 0.0 && v <= kLaunchMaxHandle64;
}

uint64_t CheckedLaunchDoubleToHandle(double v) {
  int64_t adjust = 0;
  if (v >= kLaunchTwoPow63) {
    v -= kLaunchTwoPow63;
    if (v < kLaunchTwoPow63) adjust = static_cast<int64_t>(0x8000000000000000ULL);
  }
  const int64_t base = (v >= -kLaunchTwoPow63 && v < kLaunchTwoPow63)
                           ? static_cast<int64_t>(v)
                           : static_cast<int64_t>(0x8000000000000000ULL);
  return static_cast<uint64_t>(base + adjust);
}

Napi::Value ActivateApplication(const Napi::CallbackInfo& info) {
  // 官方 0x180046800：启动失败态 → false；arg0 pid 有限∧整数∧>0∧<=UINT32_MAX（0x180046918）；
  // arg1 expectedBundleId 为可选 string（0x180046929–0x180046a00）：提供非空串时核对目标进程映像路径
  // （lstrcmpiW），不匹配 → false；自身完整性高于目标时 UIPI 拒 → false。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Boolean::New(env, false);
  const double pid_raw = info[0].As<Napi::Number>().DoubleValue();
  if (!IsValidLaunchPid(pid_raw)) return Napi::Boolean::New(env, false);
  DWORD pid = static_cast<DWORD>(static_cast<uint64_t>(pid_raw));
  if (info.Length() >= 2 && IsStr(info[1])) {
    std::wstring expected = Widen(info[1].As<Napi::String>().Utf8Value());
    if (!expected.empty()) {
      std::wstring img = ProcessImagePathK32(pid);
      if (img.empty() || lstrcmpiW(img.c_str(), expected.c_str()) != 0) {
        return Napi::Boolean::New(env, false);
      }
    }
  }
  if (g_self_integrity_queried.load(std::memory_order_acquire) && TargetExceedsSelfIntegrity(pid)) {
    return Napi::Boolean::New(env, false);
  }
  auto windows = EnumTopWindows(false);
  HWND target = nullptr;
  for (auto& w : windows) {
    if (w.pid == pid) {
      target = w.hwnd;
      break;
    }
  }
  if (!target) return Napi::Boolean::New(env, false);
  DWORD fg_thread = GetWindowThreadProcessId(GetForegroundWindow(), nullptr);
  DWORD this_thread = GetCurrentThreadId();
  DWORD target_thread = GetWindowThreadProcessId(target, nullptr);
  if (IsIconic(target)) ShowWindow(target, SW_RESTORE);
  AttachThreadInput(this_thread, fg_thread, TRUE);
  AttachThreadInput(this_thread, target_thread, TRUE);
  BringWindowToTop(target);
  SetForegroundWindow(target);
  AttachThreadInput(this_thread, target_thread, FALSE);
  AttachThreadInput(this_thread, fg_thread, FALSE);
  return Napi::Boolean::New(env, true);
}

Napi::Value ActivateApplicationByAumid(const Napi::CallbackInfo& info) {
  // 官方 0x18001f1a0：启动失败态直接返回 null。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return env.Null();
  if (info.Length() < 1 || !IsStr(info[0])) return env.Null();
  std::wstring aumid = Widen(info[0].As<Napi::String>().Utf8Value());
  if (aumid.empty()) return env.Null();
  IApplicationActivationManager* mgr = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_ApplicationActivationManager, nullptr, CLSCTX_LOCAL_SERVER,
                                IID_PPV_ARGS(&mgr));
  if (FAILED(hr) || !mgr) return env.Null();
  DWORD pid = 0;
  hr = mgr->ActivateApplication(aumid.c_str(), L"", AO_NONE, &pid);
  mgr->Release();
  if (FAILED(hr)) return env.Null();
  auto obj = Napi::Object::New(env);
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
  obj.Set("name", Napi::String::New(env, Narrow(aumid)));
  obj.Set("bundleId", Napi::String::New(env, Narrow(aumid)));
  obj.Set("active", Napi::Boolean::New(env, false));
  return obj;
}

Napi::Value ActivateWindow(const Napi::CallbackInfo& info) {
  // 官方 0x180047580：启动失败态直接返回 false（与参数非法同形）。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  if (info.Length() < 3 || !IsNum(info[0]) || !IsStr(info[1]) || !IsNum(info[2])) {
    return Napi::Boolean::New(env, false);
  }
  const double pid_raw = info[0].As<Napi::Number>().DoubleValue();
  if (!IsValidLaunchPid(pid_raw)) return Napi::Boolean::New(env, false);
  const double wid_raw = info[2].As<Napi::Number>().DoubleValue();
  if (!IsValidLaunchHandle64(wid_raw)) return Napi::Boolean::New(env, false);
  DWORD pid = static_cast<DWORD>(static_cast<uint64_t>(pid_raw));
  std::wstring bundle = Widen(info[1].As<Napi::String>().Utf8Value());
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(CheckedLaunchDoubleToHandle(wid_raw)));
  if (!WindowMatchesTarget(hwnd, pid, bundle)) return Napi::Boolean::New(env, false);
  if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
  DWORD fg_thread = GetWindowThreadProcessId(GetForegroundWindow(), nullptr);
  DWORD this_thread = GetCurrentThreadId();
  DWORD target_thread = GetWindowThreadProcessId(hwnd, nullptr);
  AttachThreadInput(this_thread, fg_thread, TRUE);
  AttachThreadInput(this_thread, target_thread, TRUE);
  BringWindowToTop(hwnd);
  SetForegroundWindow(hwnd);
  AttachThreadInput(this_thread, target_thread, FALSE);
  AttachThreadInput(this_thread, fg_thread, FALSE);
  return Napi::Boolean::New(env, GetForegroundWindow() == hwnd);
}

Napi::Value LaunchApplicationAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  std::wstring aumid;
  std::wstring target;
  std::wstring args;
  if (info.Length() >= 1 && info[0].IsString()) {
    aumid = Widen(info[0].As<Napi::String>().Utf8Value());
  }
  if (info.Length() >= 2 && info[1].IsString()) {
    target = Widen(info[1].As<Napi::String>().Utf8Value());
  }
  if (info.Length() >= 3 && info[2].IsString()) {
    args = Widen(info[2].As<Napi::String>().Utf8Value());
  }
  auto* worker =
      new LaunchApplicationWorker(env, std::move(aumid), std::move(target), std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

Napi::Value ListInstalledApplicationsAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto* worker = new InstalledApplicationsWorker(env);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

}  // namespace ax_win
