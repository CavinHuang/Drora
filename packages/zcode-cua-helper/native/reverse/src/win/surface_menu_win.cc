// surface_menu_win.cc —— 顶层窗口枚举、FrameWindowContext、Surface 分类与宿主投递策略

#include "ax_win_shared.h"

#include <cwchar>
#include <map>

namespace ax_win {

// ============================================================================
// 跨 TU 顶层窗口枚举与 AppEntry 序列化
// ============================================================================

std::vector<WindowEntry> EnumTopWindows(bool filter_cloaked) {
  std::vector<WindowEntry> list;
  struct Ctx {
    std::vector<WindowEntry>* list;
    bool filter_cloaked;
  } ctx{&list, filter_cloaked};

  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(lp);
        if (!IsWindowVisible(hwnd)) return TRUE;
        if (!c->filter_cloaked) {
          LONG_PTR exL = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
          if ((exL & WS_EX_TOOLWINDOW) || ((exL & WS_EX_LAYERED) && !(exL & WS_EX_APPWINDOW))) {
            return TRUE;
          }
        }
        if (c->filter_cloaked) {
          int cloaked = 0;
          if (SUCCEEDED(DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked,
                                                     sizeof(cloaked))) &&
              cloaked != 0) {
            return TRUE;
          }
          if (IsIconic(hwnd)) return TRUE;
          RECT r{};
          if (GetWindowRect(hwnd, &r) && (r.right - r.left <= 0 || r.bottom - r.top <= 0)) {
            return TRUE;
          }
        }
        WindowEntry e;
        e.hwnd = hwnd;
        // W11：标题统一经 GetWindowTextLengthW 动态分配 helper，取代固定 512 缓冲截断。
        e.title = WindowTextOf(hwnd);
        DWORD pid = 0;
        GetWindowThreadProcessId(hwnd, &pid);
        e.pid = pid;
        e.rect = GetExtendedWindowRect(hwnd);
        c->list->push_back(std::move(e));
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&ctx));

  for (auto& e : list) {
    e.exe_path = QueryProcessImagePath(e.pid);
    e.aumid = QueryWindowAumid(e.hwnd);
  }
  return list;
}

WindowEntry MakeWindowEntry(HWND hwnd) {
  // 供官方入口构造器（listApplications / applicationInfo / captureApp）使用的条目：aumid 只保留
  // 「打包应用标识」（官方 0x180010114 调 TryGetPackagedAumid），非打包窗口的 AUMID 属性置空 → 输出 null。
  // 修复依据（W11 复核）：首版直接取原始 AUMID，会把 Win32 应用自设的 AUMID 字符串输出为 aumid。
  WindowEntry e;
  e.hwnd = hwnd;
  e.title = WindowTextOf(hwnd);
  GetWindowThreadProcessId(hwnd, &e.pid);
  e.rect = GetExtendedWindowRect(hwnd);
  e.exe_path = QueryProcessImagePath(e.pid);
  std::wstring packaged;
  if (TryGetPackagedAumid(hwnd, &packaged)) e.aumid = std::move(packaged);
  return e;
}

Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active) {
  // 官方入口构造器 0x18000fd30 逐字段对照：
  //  · name 为窗口标题，空标题输出 null（0x18000febf）；
  //  · bundle_id 为进程映像路径，取不到（受限进程等）输出 null（0x18000ffde → napi_get_null）；
  //  · aumid 仅打包应用为字符串，其余 null（0x1800101cb）。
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
  // 官方 0x1800104f0（listWindows 与 captureApp 共用窗口构造器）：
  //  · TryGetValidWindowRect(0x1800753d0) 失败（宽高任一 <= 0）→ *out_skip = true，由调用方跳过或返 null；
  //  · title 空标题输出 null（0x180010644），非空输出 UTF-8 字符串；
  //  · main 以窗口属主 pid == 前台窗口属主 pid 判定（0x180010be0–0x180010c19）；
  //  · focused 以 hwnd == GetForegroundWindow() 判定（0x180010cc0）。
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
// 5 个 Surface / Menu / 前台协调 N-API 导出实现
// ============================================================================

Napi::Value FrameWindowContext(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();
  double raw = info[0].As<Napi::Number>().DoubleValue();
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<int64_t>(raw)));
  if (!hwnd || !IsWindow(hwnd)) return env.Null();

  DWORD pid = 0;
  DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  bool hasGti = GetGUIThreadInfo(tid, &gti) != FALSE;
  auto rootOf = [](HWND w) {
    HWND r = GetAncestor(w, GA_ROOT);
    return r ? r : w;
  };

  double focusedInput = 0;
  double inActive = 0;
  double inFocus = 0;
  double inCapture = 0;
  double inMenu = 0;
  if (hasGti) {
    if (gti.hwndFocus && rootOf(gti.hwndFocus) == hwnd) {
      focusedInput = static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndFocus));
    }
    if (gti.hwndActive && rootOf(gti.hwndActive) == hwnd) {
      inActive = static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndActive));
    }
    if (focusedInput != 0.0) inFocus = focusedInput;
    if (gti.hwndCapture && rootOf(gti.hwndCapture) == hwnd) {
      inCapture = static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndCapture));
    }
    if (gti.hwndMenuOwner && rootOf(gti.hwndMenuOwner) == hwnd) {
      inMenu = static_cast<double>(reinterpret_cast<uintptr_t>(gti.hwndMenuOwner));
    }
  }

  std::wstring img = QueryProcessImagePath(pid);
  RECT r = GetExtendedWindowRect(hwnd);
  wchar_t cls[256]{};
  GetClassNameW(hwnd, cls, 256);
  HWND owner = GetWindow(hwnd, GW_OWNER);

  auto obj = Napi::Object::New(env);
  obj.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
  obj.Set("window_generation", Napi::Number::New(env, QueryWindowGeneration(hwnd)));
  obj.Set("producer_id", Napi::String::New(env, GetProducerId()));
  obj.Set("minimized", Napi::Boolean::New(env, IsIconic(hwnd) != FALSE));
  obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
  obj.Set("tid", Napi::Number::New(env, static_cast<double>(tid)));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(img)));
  obj.Set("owner_window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(owner))));
  obj.Set("focused_input_window_id", Napi::Number::New(env, focusedInput));
  obj.Set("enabled", Napi::Boolean::New(env, IsWindowEnabled(hwnd) != FALSE));
  obj.Set("visible", Napi::Boolean::New(env, IsWindowVisible(hwnd) != FALSE));
  obj.Set("is_modal", Napi::Boolean::New(env, owner != nullptr && !IsWindowEnabled(hwnd)));
  obj.Set("is_menu", Napi::Boolean::New(env, wcscmp(cls, L"#32768") == 0));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  obj.Set("process_start_time", Napi::String::New(env, QueryProcessStartTime(pid)));

  auto input = Napi::Object::New(env);
  input.Set("active", Napi::Number::New(env, inActive));
  input.Set("focus", Napi::Number::New(env, inFocus));
  input.Set("capture", Napi::Number::New(env, inCapture));
  input.Set("menu_owner", Napi::Number::New(env, inMenu));
  obj.Set("input", input);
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
  // 官方 0x180047120：启动失败态直接返回 false（与参数非法同形）。
  Napi::Env env = info.Env();
  if (!g_startup_ok.load(std::memory_order_acquire)) return Napi::Boolean::New(env, false);
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return Napi::Boolean::New(env, false);
  }
  HWND prev = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue())));
  HWND target = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[1].As<Napi::Number>().DoubleValue())));
  if (!IsWindow(prev) || !IsWindow(target)) return Napi::Boolean::New(env, false);
  if (IsIconic(target)) ShowWindow(target, SW_RESTORE);
  DWORD fg_thread = GetWindowThreadProcessId(GetForegroundWindow(), nullptr);
  DWORD this_thread = GetCurrentThreadId();
  DWORD target_thread = GetWindowThreadProcessId(target, nullptr);
  AttachThreadInput(this_thread, fg_thread, TRUE);
  AttachThreadInput(this_thread, target_thread, TRUE);
  BringWindowToTop(target);
  SetForegroundWindow(target);
  AttachThreadInput(this_thread, target_thread, FALSE);
  AttachThreadInput(this_thread, fg_thread, FALSE);
  return Napi::Boolean::New(env, GetForegroundWindow() == target);
}

Napi::Value ClassifyPostMessageDelivery(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsStr(info[1])) {
    return Napi::Boolean::New(env, false);
  }
  static const char* const kKinds[] = {"mouse_click", "text_input", "mouse_scroll",
                                       "mouse_move",  "key_combo",  "keystroke"};
  std::string kind = info[1].As<Napi::String>().Utf8Value();
  bool known = false;
  for (const char* k : kKinds) {
    if (kind == k) {
      known = true;
      break;
    }
  }
  if (!known) return Napi::Boolean::New(env, false);
  HWND hwnd = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue())));
  wchar_t cls[256]{};
  if (hwnd && IsWindow(hwnd)) GetClassNameW(hwnd, cls, 256);
  std::wstring c(cls);
  bool chromium = c.rfind(L"Chrome_WidgetWin_", 0) == 0 || c.rfind(L"CefBrowser", 0) == 0 ||
                  c.rfind(L"yChrome_WidgetWin_", 0) == 0;
  auto obj = Napi::Object::New(env);
  obj.Set("delivery", Napi::String::New(env, chromium ? "dropped" : "deliverable"));
  obj.Set("host", Napi::String::New(env, chromium ? "chromium" : "unknown"));
  return obj;
}

Napi::Value EnumerateSurfacesForFrame(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env, "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers");
  }
  DWORD pid = static_cast<DWORD>(info[0].As<Napi::Number>().Uint32Value());
  HWND root = reinterpret_cast<HWND>(
      static_cast<uintptr_t>(static_cast<int64_t>(info[1].As<Napi::Number>().DoubleValue())));
  if (!root || !IsWindow(root)) return env.Null();

  struct EnumCtx {
    Napi::Env env;
    DWORD rootPid = 0;
    HWND root = nullptr;
    Napi::Array surfaces;
    Napi::Array candidates;
    Napi::Array decorative;
    Napi::Array filtered;
    std::map<std::wstring, int> decorativeCounts;
    std::map<std::wstring, HWND> decorativeReps;
  } ctx{env,
        pid,
        root,
        Napi::Array::New(env, 0),
        Napi::Array::New(env, 0),
        Napi::Array::New(env, 0),
        Napi::Array::New(env, 0),
        {},
        {}};

  std::vector<HWND> zOrder;
  EnumWindows(
      [](HWND h, LPARAM lp) -> BOOL {
        if (IsWindowVisible(h)) reinterpret_cast<std::vector<HWND>*>(lp)->push_back(h);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&zOrder));

  auto layerOf = [&](HWND h) -> int {
    for (int i = 0; i < static_cast<int>(zOrder.size()); i++) {
      if (zOrder[static_cast<size_t>(i)] == h) return i;
    }
    return static_cast<int>(zOrder.size());
  };

  auto pushSurface = [&](HWND hwnd, const char* surfaceKind, const char* relation) {
    DWORD wpid = 0;
    DWORD wtid = GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{};
    GetClassNameW(hwnd, cls, 256);
    const std::wstring title = WindowTextOf(hwnd);
    RECT r = GetExtendedWindowRect(hwnd);
    auto obj = Napi::Object::New(ctx.env);
    obj.Set("window_id",
            Napi::Number::New(ctx.env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
    obj.Set("pid", Napi::Number::New(ctx.env, static_cast<double>(wpid)));
    obj.Set("tid", Napi::Number::New(ctx.env, static_cast<double>(wtid)));
    obj.Set("class_name", Napi::String::New(ctx.env, Narrow(cls)));
    obj.Set("title",
            !title.empty() ? Napi::Value(Napi::String::New(ctx.env, Narrow(title)))
                           : ctx.env.Null());
    obj.Set("bounds", BoundsArray(ctx.env, r.left, r.top, r.right - r.left, r.bottom - r.top));
    obj.Set("layer", Napi::Number::New(ctx.env, static_cast<double>(layerOf(hwnd))));
    obj.Set("surface_kind", Napi::String::New(ctx.env, surfaceKind));
    obj.Set("relation", Napi::String::New(ctx.env, relation));
    ctx.surfaces.Set(ctx.surfaces.Length(), obj);
  };

  pushSurface(root, "window", "presentation_root");

  struct OwnedCtx {
    EnumCtx* c;
    std::vector<HWND> hits;
  } octx{&ctx, {}};

  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* oc = reinterpret_cast<OwnedCtx*>(lp);
        if (hwnd == oc->c->root || !IsWindowVisible(hwnd)) return TRUE;
        DWORD wpid = 0;
        GetWindowThreadProcessId(hwnd, &wpid);
        if (wpid != oc->c->rootPid) return TRUE;
        HWND cur = GetWindow(hwnd, GW_OWNER);
        for (int depth = 0; depth < 8 && cur; depth++) {
          if (cur == oc->c->root) {
            oc->hits.push_back(hwnd);
            return TRUE;
          }
          cur = GetWindow(cur, GW_OWNER);
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&octx));

  for (HWND h : octx.hits) pushSurface(h, "owned_popup", "owner_chain");

  struct ClassCtx {
    EnumCtx* c;
    std::vector<HWND> candidates;
    std::vector<HWND> filteredInvisible;
    std::vector<HWND> filteredCloak1;
    std::vector<HWND> filteredCloak2;
    std::vector<HWND> filteredNoClient;
    std::vector<HWND> filteredShadow;
    std::vector<HWND> filteredClickthrough;
    std::vector<HWND> filteredOther;
  } cctx{&ctx, {}, {}, {}, {}, {}, {}, {}, {}};

  EnumWindows(
      [](HWND hwnd, LPARAM lp) -> BOOL {
        auto* cc = reinterpret_cast<ClassCtx*>(lp);
        if (hwnd == cc->c->root) return TRUE;
        DWORD wpid = 0;
        GetWindowThreadProcessId(hwnd, &wpid);
        if (GetWindow(hwnd, GW_OWNER) == cc->c->root) return TRUE;
        wchar_t cls[256]{};
        GetClassNameW(hwnd, cls, 256);
        std::wstring c(cls);
        if (c == L"SysShadow") {
          cc->filteredShadow.push_back(hwnd);
          return TRUE;
        }
        bool visible = IsWindowVisible(hwnd) != FALSE;
        RECT r{};
        GetWindowRect(hwnd, &r);
        bool noClient = r.right - r.left <= 0 || r.bottom - r.top <= 0;
        int cloaked = 0;
        (void)DynamicDwmGetWindowAttribute(hwnd, kDwmwaCloaked, &cloaked, sizeof(cloaked));
        if (!visible) {
          cc->filteredInvisible.push_back(hwnd);
          return TRUE;
        }
        if (cloaked == 1 || cloaked == 2 || cloaked == 3) {
          (cloaked == 1 ? cc->filteredCloak1 : cc->filteredCloak2).push_back(hwnd);
          return TRUE;
        }
        bool decorative = c == L"tooltips_class32" || c == L"MSCTFIME UI" ||
                          c == L"Default IME" || c == L"IME" || c == L"SoPY_Status" ||
                          c == L"CEF-OSC-WIDGET" ||
                          c.rfind(L"ZcodeGhostCursorOverlay", 0) == 0 ||
                          c.rfind(L"default_ime", 0) == 0 ||
                          c.rfind(L"Qt51513QWindowTool", 0) == 0 ||
                          c.rfind(L"Qt51519QWindowTool", 0) == 0 ||
                          c.rfind(L"Qt51513QWindowIcon", 0) == 0;
        if (decorative) {
          HWND w = hwnd;
          bool attributed = false;
          while (w) {
            HWND owner = GetWindow(w, GW_OWNER);
            if (!owner) break;
            if (owner == cc->c->root) {
              attributed = true;
              break;
            }
            w = owner;
          }
          if (attributed) {
            cc->c->decorativeCounts[c]++;
            cc->c->decorativeReps.emplace(c, hwnd);
          } else {
            cc->filteredShadow.push_back(hwnd);
          }
          return TRUE;
        }
        if (noClient) {
          cc->filteredNoClient.push_back(hwnd);
          return TRUE;
        }
        LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        bool layeredClickthrough = (ex & WS_EX_LAYERED) && (ex & WS_EX_TRANSPARENT);
        if (layeredClickthrough) {
          cc->filteredClickthrough.push_back(hwnd);
          return TRUE;
        }
        if (wpid == cc->c->rootPid) {
          cc->candidates.push_back(hwnd);
        } else {
          cc->filteredOther.push_back(hwnd);
        }
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&cctx));

  auto pushCandidate = [&](HWND hwnd) {
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{};
    GetClassNameW(hwnd, cls, 256);
    const std::wstring title = WindowTextOf(hwnd);
    RECT r{};
    GetWindowRect(hwnd, &r);
    auto obj = Napi::Object::New(env);
    obj.Set("window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(wpid)));
    obj.Set("class_name", Napi::String::New(env, Narrow(cls)));
    obj.Set("title",
            !title.empty() ? Napi::Value(Napi::String::New(env, Narrow(title))) : env.Null());
    obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
    obj.Set("layer", Napi::Number::New(env, 0));
    obj.Set("attribution_failure", Napi::String::New(env, "no_owner_no_uia_no_menu_state"));
    ctx.candidates.Set(ctx.candidates.Length(), obj);
  };
  for (HWND h : cctx.candidates) pushCandidate(h);

  auto pushFiltered = [&](HWND hwnd, const char* reason) {
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{};
    GetClassNameW(hwnd, cls, 256);
    auto obj = Napi::Object::New(env);
    obj.Set("window_id",
            Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd))));
    obj.Set("class_name", Napi::String::New(env, Narrow(cls)));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(wpid)));
    obj.Set("reason", Napi::String::New(env, reason));
    ctx.filtered.Set(ctx.filtered.Length(), obj);
  };
  for (HWND h : cctx.filteredInvisible) pushFiltered(h, "mandatory:invisible");
  for (HWND h : cctx.filteredCloak1) pushFiltered(h, "cloaked:1");
  for (HWND h : cctx.filteredCloak2) pushFiltered(h, "cloaked:2");
  for (HWND h : cctx.filteredNoClient) pushFiltered(h, "mandatory:no_client");
  for (HWND h : cctx.filteredShadow) pushFiltered(h, "decorative:shadow_owner_form");
  for (HWND h : cctx.filteredClickthrough) pushFiltered(h, "decorative:layered_clickthrough");
  for (HWND h : cctx.filteredOther) pushFiltered(h, "unattributed_other_exe");

  for (auto& [cls, count] : ctx.decorativeCounts) {
    auto d = Napi::Object::New(env);
    d.Set("label", Napi::String::New(env, Narrow(cls) + " ×" + std::to_string(count)));
    d.Set("count", Napi::Number::New(env, static_cast<double>(count)));
    d.Set("representative_window_id",
          Napi::Number::New(
              env, static_cast<double>(reinterpret_cast<uintptr_t>(ctx.decorativeReps[cls]))));
    ctx.decorative.Set(ctx.decorative.Length(), d);
  }

  auto result = Napi::Object::New(env);
  result.Set("surfaces", ctx.surfaces);
  result.Set("independent_candidates", ctx.candidates);
  result.Set("decorative_summaries", ctx.decorative);
  result.Set("filtered", ctx.filtered);
  return result;
}

}  // namespace ax_win
