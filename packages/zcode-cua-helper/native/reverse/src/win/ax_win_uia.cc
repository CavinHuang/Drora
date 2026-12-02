// ax_win_uia.cc —— UIAutomation COM 桥、元素注册表缓存、Pattern 读写与 UIA 导出实现

#include "ax_win_shared.h"

#include <cctype>
#include <cstdlib>
#include <functional>

namespace ax_win {

namespace {

std::string RoleOfControlType(CONTROLTYPEID type) {
  static const struct {
    CONTROLTYPEID id;
    const char* name;
  } kMap[] = {
      {UIA_ButtonControlTypeId, "Button"},
      {UIA_CheckBoxControlTypeId, "CheckBox"},
      {UIA_RadioButtonControlTypeId, "RadioButton"},
      {UIA_ComboBoxControlTypeId, "ComboBox"},
      {UIA_EditControlTypeId, "Edit"},
      {UIA_HyperlinkControlTypeId, "Hyperlink"},
      {UIA_ImageControlTypeId, "Image"},
      {UIA_ListControlTypeId, "List"},
      {UIA_ListItemControlTypeId, "ListItem"},
      {UIA_MenuControlTypeId, "Menu"},
      {UIA_MenuBarControlTypeId, "MenuBar"},
      {UIA_MenuItemControlTypeId, "MenuItem"},
      {UIA_PaneControlTypeId, "Pane"},
      {UIA_ProgressBarControlTypeId, "ProgressBar"},
      {UIA_ScrollBarControlTypeId, "ScrollBar"},
      {UIA_SliderControlTypeId, "Slider"},
      {UIA_SpinnerControlTypeId, "Spinner"},
      {UIA_StatusBarControlTypeId, "StatusBar"},
      {UIA_TabControlTypeId, "Tab"},
      {UIA_TabItemControlTypeId, "TabItem"},
      {UIA_TextControlTypeId, "Text"},
      {UIA_ToolBarControlTypeId, "ToolBar"},
      {UIA_ToolTipControlTypeId, "ToolTip"},
      {UIA_TreeControlTypeId, "Tree"},
      {UIA_TreeItemControlTypeId, "TreeItem"},
      {UIA_CustomControlTypeId, "Custom"},
      {UIA_GroupControlTypeId, "Group"},
      {UIA_ThumbControlTypeId, "Thumb"},
      {UIA_DataGridControlTypeId, "DataGrid"},
      {UIA_DataItemControlTypeId, "DataItem"},
      {UIA_DocumentControlTypeId, "Document"},
      {UIA_SplitButtonControlTypeId, "SplitButton"},
      {UIA_WindowControlTypeId, "Window"},
      {UIA_TitleBarControlTypeId, "TitleBar"},
      {UIA_SeparatorControlTypeId, "Separator"},
      {UIA_HeaderControlTypeId, "Header"},
      {UIA_HeaderItemControlTypeId, "HeaderItem"},
      {UIA_TableControlTypeId, "Table"},
      {UIA_CalendarControlTypeId, "Calendar"},
  };
  for (const auto& m : kMap) {
    if (m.id == type) return m.name;
  }
  return "Unknown";
}

std::string MakeRef(DWORD pid, IUIAutomationElement* el) {
  SAFEARRAY* sa = nullptr;
  if (FAILED(el->GetRuntimeId(&sa)) || !sa) return {};
  std::string ref = "rt:" + std::to_string(pid) + ":";
  LONG lo = 0;
  LONG hi = 0;
  SafeArrayGetLBound(sa, 1, &lo);
  SafeArrayGetUBound(sa, 1, &hi);
  for (LONG i = lo; i <= hi; i++) {
    int v = 0;
    SafeArrayGetElement(sa, &i, &v);
    if (i > lo) ref += "-";
    ref += std::to_string(v);
  }
  SafeArrayDestroy(sa);
  return ref;
}

std::vector<std::string> ActionsOfElement(IUIAutomationElement* el, bool editable) {
  std::vector<std::string> actions;
  IUIAutomationScrollItemPattern* sip = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                        __uuidof(IUIAutomationScrollItemPattern),
                                        reinterpret_cast<void**>(&sip))) &&
      sip) {
    actions.push_back("AXScrollIntoView");
    sip->Release();
  }
  IUIAutomationInvokePattern* inv = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                        reinterpret_cast<void**>(&inv))) &&
      inv) {
    actions.push_back("AXPress");
    inv->Release();
  }
  IUIAutomationTogglePattern* tog = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                        reinterpret_cast<void**>(&tog))) &&
      tog) {
    actions.push_back("AXSetSelected");
    tog->Release();
  }
  IUIAutomationSelectionItemPattern* sel = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                        __uuidof(IUIAutomationSelectionItemPattern),
                                        reinterpret_cast<void**>(&sel))) &&
      sel) {
    actions.push_back("AXSelect");
    sel->Release();
  }
  if (editable) actions.push_back("AXSetValue");
  return actions;
}

Napi::Object ElementToJs(Napi::Env env, IUIAutomationElement* el, DWORD owner_pid,
                         bool with_children, int depth) {
  auto obj = Napi::Object::New(env);
  int64_t gen = g_ref_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
  std::string ref = MakeRef(owner_pid, el) + ":generation:" + std::to_string(gen);
  RegisterElementRef(ref, el);
  obj.Set("ref", Napi::String::New(env, ref));

  CONTROLTYPEID type = UIA_CustomControlTypeId;
  el->get_CurrentControlType(&type);
  obj.Set("role", Napi::String::New(env, RoleOfControlType(type)));

  BSTR name = nullptr;
  el->get_CurrentName(&name);
  bool has_name = name != nullptr && SysStringLen(name) > 0;
  obj.Set("title", has_name ? Napi::Value(Napi::String::New(env, Narrow(name))) : env.Null());
  if (name) SysFreeString(name);

  Napi::Value value = env.Null();
  IUIAutomationValuePattern* vp = nullptr;
  bool hasValuePattern = false;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    hasValuePattern = true;
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v))) {
      value = Napi::String::New(env, Narrow(v ? v : L""));
      if (v) SysFreeString(v);
    }
    vp->Release();
  }
  obj.Set("value", value);

  RECT r{};
  if (SUCCEEDED(el->get_CurrentBoundingRectangle(&r)) && r.right > r.left) {
    obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  } else {
    auto zero = Napi::Array::New(env, 4);
    for (uint32_t i = 0; i < 4; i++) zero.Set(i, Napi::Number::New(env, 0));
    obj.Set("bounds", zero);
  }

  BOOL enabled = TRUE;
  el->get_CurrentIsEnabled(&enabled);
  obj.Set("enabled", Napi::Boolean::New(env, enabled != FALSE));

  BOOL focused = FALSE;
  el->get_CurrentHasKeyboardFocus(&focused);
  obj.Set("focused", Napi::Boolean::New(env, focused != FALSE));

  obj.Set("editable", Napi::Boolean::New(env, hasValuePattern));

  auto actions = Napi::Array::New(env, 0);
  for (const auto& a : ActionsOfElement(el, hasValuePattern)) {
    actions.Set(actions.Length(), Napi::String::New(env, a));
  }
  obj.Set("actions", actions);
  obj.Set("has_menu", Napi::Boolean::New(env, false));
  obj.Set("ownerPid", Napi::Number::New(env, static_cast<double>(owner_pid)));

  if (with_children && depth > 0) {
    auto children = Napi::Array::New(env, 0);
    IUIAutomationTreeWalker* walker = nullptr;
    IUIAutomation* uia = GetUia();
    if (uia && SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
      IUIAutomationElement* cur = nullptr;
      if (SUCCEEDED(walker->GetFirstChildElement(el, &cur)) && cur) {
        while (cur) {
          children.Set(children.Length(), ElementToJs(env, cur, owner_pid, true, depth - 1));
          IUIAutomationElement* next = nullptr;
          walker->GetNextSiblingElement(cur, &next);
          cur->Release();
          cur = next;
        }
      }
      walker->Release();
    }
    obj.Set("children", children);
  }
  return obj;
}

bool ParsePtrRef(const std::string& ref, uintptr_t* out) {
  if (ref.compare(0, 4, "ptr:") != 0) return false;
  size_t c1 = ref.find(':', 4);
  if (c1 == std::string::npos) return false;
  std::string hex = ref.substr(c1 + 1);
  if (hex.empty()) return false;
  for (char ch : hex) {
    if (!std::isxdigit(static_cast<unsigned char>(ch))) return false;
  }
  *out = static_cast<uintptr_t>(std::strtoull(hex.c_str(), nullptr, 16));
  return *out != 0;
}

Napi::Value ResolveRefWindowIdImpl(Napi::Env env, const Napi::CallbackInfo& info) {
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "getWindowId(ref) expects a string");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto ref = ParseRef(refStr);
    if (!ref) return env.Null();
    el = ResolveRefToElement(*ref);
  }
  if (!el) return env.Null();

  UIA_HWND hwnd = nullptr;
  el->get_CurrentNativeWindowHandle(&hwnd);
  if (!hwnd) {
    IUIAutomation* uia = GetUia();
    IUIAutomationTreeWalker* walker = nullptr;
    if (uia && SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
      IUIAutomationElement* cur = el;
      cur->AddRef();
      for (int i = 0; i < 256 && cur; i++) {
        IUIAutomationElement* parent = nullptr;
        if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
          cur->Release();
          cur = nullptr;
          break;
        }
        cur->Release();
        cur = parent;
        UIA_HWND ph = nullptr;
        cur->get_CurrentNativeWindowHandle(&ph);
        if (ph) {
          hwnd = ph;
          break;
        }
      }
      if (cur) cur->Release();
      walker->Release();
    }
  }
  el->Release();
  if (hwnd) {
    HWND root = GetAncestor(static_cast<HWND>(hwnd), GA_ROOT);
    if (root) hwnd = static_cast<UIA_HWND>(root);
  }
  return hwnd ? Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(hwnd)))
              : env.Null();
}

}  // namespace

// ============================================================================
// 跨 TU UIA 共享工具实现
// ============================================================================

void RegisterElementRef(const std::string& ref, IUIAutomationElement* el) {
  if (ref.empty() || !el) return;
  std::lock_guard<std::mutex> lock(g_element_map_mutex);
  for (auto& [k, v] : g_element_map) {
    (void)v;
    if (k == ref) return;
  }
  if (g_element_map.size() >= 512) {
    g_element_map.front().second->Release();
    g_element_map.pop_front();
  }
  el->AddRef();
  g_element_map.emplace_back(ref, el);
}

IUIAutomationElement* LookupElementRef(const std::string& ref) {
  std::lock_guard<std::mutex> lock(g_element_map_mutex);
  for (auto& [k, v] : g_element_map) {
    if (k == ref) {
      v->AddRef();
      return v;
    }
  }
  return nullptr;
}

IUIAutomation* GetUia() {
  std::call_once(g_uia_once, []() {
    (void)CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    (void)CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                           __uuidof(IUIAutomation), reinterpret_cast<void**>(&g_uia));
  });
  return g_uia;
}

std::optional<RefData> ParseRef(const std::string& refIn) {
  std::string ref = refIn;
  size_t genMark = ref.rfind(":generation:");
  if (genMark != std::string::npos) ref = ref.substr(0, genMark);
  if (ref.size() < 5 || ref.compare(0, 3, "rt:") != 0) return std::nullopt;
  size_t colon = ref.find(':', 3);
  if (colon == std::string::npos) return std::nullopt;
  RefData out;
  out.pid = static_cast<DWORD>(std::strtoul(ref.substr(3, colon - 3).c_str(), nullptr, 10));
  if (out.pid == 0) return std::nullopt;
  std::string ids = ref.substr(colon + 1);
  size_t pos = 0;
  while (pos <= ids.size()) {
    size_t dash = ids.find('-', pos);
    std::string part = ids.substr(pos, dash == std::string::npos ? std::string::npos : dash - pos);
    if (part.empty()) {
      if (dash == std::string::npos) return std::nullopt;
      size_t nextDash = ids.find('-', dash + 1);
      std::string negPart =
          ids.substr(dash + 1, nextDash == std::string::npos ? std::string::npos : nextDash - dash - 1);
      if (negPart.empty()) return std::nullopt;
      out.runtime_ids.push_back(-std::atoi(negPart.c_str()));
      if (nextDash == std::string::npos) break;
      pos = nextDash + 1;
      continue;
    }
    out.runtime_ids.push_back(std::atoi(part.c_str()));
    if (dash == std::string::npos) break;
    pos = dash + 1;
  }
  return out;
}

IUIAutomationElement* ResolveRefToElement(const RefData& ref) {
  std::string want = "rt:" + std::to_string(ref.pid) + ":";
  for (size_t i = 0; i < ref.runtime_ids.size(); i++) {
    if (i) want += "-";
    want += std::to_string(ref.runtime_ids[i]);
  }
  if (IUIAutomationElement* cached = LookupElementRef(want)) return cached;
  IUIAutomation* uia = GetUia();
  if (!uia) return nullptr;

  auto windows = EnumTopWindows(false);
  for (auto& w : windows) {
    if (w.pid != ref.pid) continue;
    IUIAutomationElement* root = nullptr;
    if (FAILED(uia->ElementFromHandle(w.hwnd, &root)) || !root) continue;

    std::function<IUIAutomationElement*(IUIAutomationElement*, int)> find =
        [&](IUIAutomationElement* el, int depth) -> IUIAutomationElement* {
      if (!el || depth > 30) return nullptr;
      if (MakeRef(ref.pid, el) == want) return el;
      IUIAutomationTreeWalker* walker = nullptr;
      if (FAILED(uia->get_RawViewWalker(&walker)) || !walker) return nullptr;
      IUIAutomationElement* child = nullptr;
      if (SUCCEEDED(walker->GetFirstChildElement(el, &child)) && child) {
        IUIAutomationElement* cur = child;
        while (cur) {
          IUIAutomationElement* found = find(cur, depth + 1);
          if (found) {
            if (cur != found) cur->Release();
            walker->Release();
            return found;
          }
          IUIAutomationElement* next = nullptr;
          walker->GetNextSiblingElement(cur, &next);
          cur->Release();
          cur = next;
        }
      }
      walker->Release();
      return nullptr;
    };

    IUIAutomationElement* hit = find(root, 0);
    if (hit) {
      if (hit != root) root->Release();
      return hit;
    }
    root->Release();
  }
  return nullptr;
}

int QueryWindowGeneration(HWND hwnd) {
  IUIAutomation* uia = GetUia();
  if (!uia) return 1;
  IUIAutomationElement* el = nullptr;
  if (FAILED(uia->ElementFromHandle(hwnd, &el)) || !el) return 1;
  SAFEARRAY* sa = nullptr;
  int gen = 1;
  if (SUCCEEDED(el->GetRuntimeId(&sa)) && sa) {
    LONG lo = 0;
    LONG hi = 0;
    SafeArrayGetLBound(sa, 1, &lo);
    SafeArrayGetUBound(sa, 1, &hi);
    if (hi - lo + 1 >= 3) {
      int v = 0;
      LONG idx = lo + 2;
      if (SUCCEEDED(SafeArrayGetElement(sa, &idx, &v))) gen = v;
    }
    SafeArrayDestroy(sa);
  }
  el->Release();
  return gen;
}

// ============================================================================
// 17 个 UIA N-API 导出实现
// ============================================================================

Napi::Value CaptureApp(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "captureApp(pid) expects a number");
  }
  DWORD pid = static_cast<DWORD>(info[0].As<Napi::Number>().Int32Value());
  auto windows = EnumTopWindows(false);
  const WindowEntry* target = nullptr;
  for (auto& w : windows) {
    if (w.pid == pid) {
      target = &w;
      break;
    }
  }
  if (!target) return env.Null();

  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);

  auto snap = Napi::Object::New(env);
  snap.Set("app", AppEntryToJs(env, *target, pid == fg_pid));

  auto win = Napi::Object::New(env);
  win.Set("index", Napi::Number::New(env, 0));
  win.Set("title", Napi::String::New(env, Narrow(target->title)));
  win.Set("bounds", BoundsArray(env, target->rect.left, target->rect.top,
                                target->rect.right - target->rect.left,
                                target->rect.bottom - target->rect.top));
  win.Set("window_id",
          Napi::Number::New(env, static_cast<double>(reinterpret_cast<uintptr_t>(target->hwnd))));
  bool fg = pid == fg_pid;
  win.Set("main", Napi::Boolean::New(env, fg));
  win.Set("focused", Napi::Boolean::New(env, fg));
  int cloakedState = 0;
  (void)DynamicDwmGetWindowAttribute(target->hwnd, kDwmwaCloaked, &cloakedState,
                                     sizeof(cloakedState));
  win.Set("cloaked", Napi::Boolean::New(env, cloakedState != 0));
  win.Set("minimized", Napi::Boolean::New(env, IsIconic(target->hwnd) != FALSE));
  snap.Set("window", win);

  auto elements = Napi::Array::New(env, 0);
  IUIAutomation* uia = GetUia();
  if (uia) {
    IUIAutomationElement* root = nullptr;
    if (SUCCEEDED(uia->ElementFromHandle(target->hwnd, &root)) && root) {
      IUIAutomationTreeWalker* walker = nullptr;
      if (SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
        std::vector<IUIAutomationElement*> queue{root};
        root->AddRef();
        size_t head = 0;
        while (head < queue.size() && elements.Length() < 400) {
          IUIAutomationElement* cur = queue[head++];
          elements.Set(elements.Length(), ElementToJs(env, cur, pid, false, 0));
          IUIAutomationElement* child = nullptr;
          if (SUCCEEDED(walker->GetFirstChildElement(cur, &child)) && child) {
            while (child) {
              if (queue.size() < 4096) {
                queue.push_back(child);
                child->AddRef();
              }
              IUIAutomationElement* next = nullptr;
              walker->GetNextSiblingElement(child, &next);
              child->Release();
              child = next;
            }
          }
        }
        for (auto* el : queue) el->Release();
        walker->Release();
      } else {
        elements.Set(elements.Length(), ElementToJs(env, root, pid, false, 0));
        root->Release();
      }
    }
  }
  snap.Set("elements", elements);
  return snap;
}

Napi::Value ElementAtPoint(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env, "elementAtPoint(x, y) expects two numbers");
  }
  POINT p{static_cast<LONG>(info[0].As<Napi::Number>().Int32Value()),
          static_cast<LONG>(info[1].As<Napi::Number>().Int32Value())};
  IUIAutomation* uia = GetUia();
  if (!uia) return AxErrorResult(env, "ax_unavailable");
  IUIAutomationElement* el = nullptr;
  if (FAILED(uia->ElementFromPoint(p, &el)) || !el) {
    return AxErrorResult(env, "invalid_target");
  }
  int pid = 0;
  el->get_CurrentProcessId(&pid);
  auto result = ElementToJs(env, el, static_cast<DWORD>(pid), false, 0);
  el->Release();
  return result;
}

Napi::Value ReadElement(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "readElement(ref) expects a string");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  auto ref = ParseRef(refStr);
  if (!ref) return env.Null();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) el = ResolveRefToElement(*ref);
  if (!el) return env.Null();
  auto result = ElementToJs(env, el, ref->pid, false, 0);
  el->Release();
  return result;
}

Napi::Value PerformAction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto ref = ParseRef(refStr);
    if (!ref) return AxErrorResult(env, "invalid_element");
    el = ResolveRefToElement(*ref);
  }
  if (!el) return AxErrorResult(env, "invalid_element");
  std::string action = info[1].As<Napi::String>().Utf8Value();
  Napi::Object result;
  if (action == "AXPress") {
    IUIAutomationInvokePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      p->Invoke();
      p->Release();
      result = OkResult(env);
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else if (action == "AXSetSelected") {
    IUIAutomationTogglePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      p->Toggle();
      p->Release();
      result = OkResult(env);
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else {
    result = AxErrorResult(env, "action_unsupported");
  }
  el->Release();
  return result;
}

Napi::Value SetValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto ref = ParseRef(refStr);
    if (!ref) return AxErrorResult(env, "invalid_element");
    el = ResolveRefToElement(*ref);
  }
  if (!el) return AxErrorResult(env, "invalid_element");
  IUIAutomationValuePattern* p = nullptr;
  Napi::Object result;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&p))) &&
      p) {
    std::wstring v = Widen(info[1].As<Napi::String>().Utf8Value());
    BSTR b = SysAllocStringLen(v.data(), static_cast<UINT>(v.size()));
    p->SetValue(b);
    SysFreeString(b);
    p->Release();
    result = OkResult(env);
  } else {
    result = AxErrorResult(env, "action_unsupported");
  }
  el->Release();
  return result;
}

Napi::Value SelectText(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsStr(info[0]) || !IsNum(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto ref = ParseRef(refStr);
    if (!ref) return AxErrorResult(env, "illegal_argument");
    el = ResolveRefToElement(*ref);
  }
  if (!el) return AxErrorResult(env, "invalid_element");

  IUIAutomationTextPattern* tp = nullptr;
  if (FAILED(el->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern),
                                     reinterpret_cast<void**>(&tp))) ||
      !tp) {
    el->Release();
    return AxErrorResult(env, "action_unsupported");
  }
  SupportedTextSelection selMode = SupportedTextSelection_None;
  if (FAILED(tp->get_SupportedTextSelection(&selMode)) || selMode == SupportedTextSelection_None) {
    tp->Release();
    el->Release();
    return AxErrorResult(env, "action_unsupported");
  }
  IUIAutomationTextRange* range = nullptr;
  if (FAILED(tp->get_DocumentRange(&range)) || !range) {
    tp->Release();
    el->Release();
    return AxErrorResult(env, "action_unsupported");
  }
  int start = info[1].As<Napi::Number>().Int32Value();
  int length = info[2].As<Napi::Number>().Int32Value();
  int moved = 0;
  range->MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Document, -1, &moved);
  if (start > 0) {
    range->MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, start, &moved);
  }
  range->MoveEndpointByRange(TextPatternRangeEndpoint_End, range, TextPatternRangeEndpoint_Start);
  if (length > 0) {
    range->MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, length, &moved);
  }
  HRESULT selHr = range->Select();
  range->Release();
  tp->Release();
  el->Release();
  if (FAILED(selHr)) return AxErrorResult(env, "action_unsupported");
  return OkResult(env);
}

Napi::Value SetFocused(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto ref = ParseRef(refStr);
    if (!ref) return AxErrorResult(env, "invalid_element");
    el = ResolveRefToElement(*ref);
  }
  if (!el) return AxErrorResult(env, "invalid_element");
  el->SetFocus();
  el->Release();
  return OkResult(env);
}

Napi::Value ScrollElement(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsStr(info[0]) || !IsStr(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string dir = info[1].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = LookupElementRef(refStr);
  if (!el) {
    auto pr = ParseRef(refStr);
    if (!pr) return AxErrorResult(env, "invalid_element");
    el = ResolveRefToElement(*pr);
  }
  if (!el) return AxErrorResult(env, "invalid_element");

  int amount = info[2].As<Napi::Number>().Int32Value();
  if (amount <= 0) amount = 1;
  if (amount > 50) amount = 50;

  Napi::Value result;
  bool done = false;
  IUIAutomationScrollPattern* scrollPat = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollPatternId, __uuidof(IUIAutomationScrollPattern),
                                        reinterpret_cast<void**>(&scrollPat))) &&
      scrollPat) {
    BOOL canScroll = FALSE;
    ScrollAmount hAmt = ScrollAmount_NoAmount;
    ScrollAmount vAmt = ScrollAmount_NoAmount;
    if (dir == "up") {
      scrollPat->get_CurrentVerticallyScrollable(&canScroll);
      vAmt = ScrollAmount_SmallDecrement;
    } else if (dir == "down") {
      scrollPat->get_CurrentVerticallyScrollable(&canScroll);
      vAmt = ScrollAmount_SmallIncrement;
    } else if (dir == "left") {
      scrollPat->get_CurrentHorizontallyScrollable(&canScroll);
      hAmt = ScrollAmount_SmallDecrement;
    } else if (dir == "right") {
      scrollPat->get_CurrentHorizontallyScrollable(&canScroll);
      hAmt = ScrollAmount_SmallIncrement;
    }
    if (canScroll) {
      HRESULT hr = S_OK;
      for (int i = 0; i < amount; i++) {
        hr = scrollPat->Scroll(hAmt, vAmt);
        if (FAILED(hr)) break;
      }
      if (SUCCEEDED(hr)) {
        result = OkResult(env);
        done = true;
      }
    }
    scrollPat->Release();
  }
  if (!done) {
    IUIAutomationScrollItemPattern* sp = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                          __uuidof(IUIAutomationScrollItemPattern),
                                          reinterpret_cast<void**>(&sp))) &&
        sp) {
      sp->ScrollIntoView();
      sp->Release();
      result = OkResult(env);
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  }
  el->Release();
  return result;
}

Napi::Value GetWindowId(const Napi::CallbackInfo& info) {
  return ResolveRefWindowIdImpl(info.Env(), info);
}

Napi::Value GetDispatchWindowId(const Napi::CallbackInfo& info) {
  return ResolveRefWindowIdImpl(info.Env(), info);
}

Napi::Value WinAxElementFromToken(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "winAxElementFromToken(ref) expects a string");
  }
  std::string ref = info[0].As<Napi::String>().Utf8Value();
  uintptr_t ptr = 0;
  if (ParsePtrRef(ref, &ptr)) {
    IUIAutomationElement* live = nullptr;
    {
      std::lock_guard<std::mutex> lock(g_element_map_mutex);
      for (auto& [k, v] : g_element_map) {
        (void)k;
        if (reinterpret_cast<uintptr_t>(v) == ptr) {
          live = v;
          break;
        }
      }
    }
    auto obj = Napi::Object::New(env);
    if (live) {
      live->AddRef();
      obj.Set("ok", Napi::Boolean::New(env, true));
      obj.Set("element", Napi::BigInt::New(env, static_cast<uint64_t>(ptr)));
    } else {
      obj.Set("ok", Napi::Boolean::New(env, false));
      obj.Set("reason", Napi::String::New(env, "token_unknown"));
    }
    return obj;
  }

  IUIAutomationElement* el = LookupElementRef(ref);
  if (!el) {
    auto pr = ParseRef(ref);
    if (pr) el = ResolveRefToElement(*pr);
  }
  auto obj = Napi::Object::New(env);
  if (!el) {
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("reason", Napi::String::New(env, "token_unknown"));
    return obj;
  }
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("element", Napi::BigInt::New(env, static_cast<uint64_t>(reinterpret_cast<uintptr_t>(el))));
  return obj;
}

Napi::Value WinAxElementRelease(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBigInt()) return Napi::Boolean::New(env, false);
  bool lossy = false;
  uint64_t raw = info[0].As<Napi::BigInt>().Uint64Value(&lossy);
  auto* el = reinterpret_cast<IUIAutomationElement*>(static_cast<uintptr_t>(raw));
  if (!el) return Napi::Boolean::New(env, false);
  el->Release();
  return Napi::Boolean::New(env, true);
}

Napi::Value ElementValueReadAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsBigInt() || !IsNum(info[1])) {
    return TypeErrorThrow(
        env, "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = reinterpret_cast<IUIAutomationElement*>(
      static_cast<uintptr_t>(info[0].As<Napi::BigInt>().Uint64Value(&lossy)));
  auto result = Napi::Object::New(env);
  if (!el) {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("value", env.Null());
    deferred.Resolve(result);
    return deferred.Promise();
  }
  IUIAutomationValuePattern* vp = nullptr;
  std::wstring value;
  bool ok = false;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v))) {
      value = v ? v : L"";
      ok = true;
      if (v) SysFreeString(v);
    }
    vp->Release();
  }
  result.Set("ok", Napi::Boolean::New(env, ok));
  result.Set("value", ok ? Napi::Value(Napi::String::New(env, Narrow(value))) : env.Null());
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value SetValueReadbackAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "setValueReadbackAsync(elementRef, hostWindowId, value) expects a "
                          "bigint, a number, and a string");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = reinterpret_cast<IUIAutomationElement*>(
      static_cast<uintptr_t>(info[0].As<Napi::BigInt>().Uint64Value(&lossy)));
  std::wstring value = Widen(info[2].As<Napi::String>().Utf8Value());
  std::wstring before;
  bool hasBefore = false;
  IUIAutomationValuePattern* vp = nullptr;
  if (el &&
      SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v))) {
      before = v ? v : L"";
      hasBefore = true;
      if (v) SysFreeString(v);
    }
    BSTR b = SysAllocStringLen(value.data(), static_cast<UINT>(value.size()));
    HRESULT writeHr = vp->SetValue(b);
    SysFreeString(b);
    vp->Release();

    bool writeOk = SUCCEEDED(writeHr);
    std::wstring after;
    IUIAutomationValuePattern* vpAfter = nullptr;
    if (writeOk &&
        SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                          reinterpret_cast<void**>(&vpAfter))) &&
        vpAfter) {
      BSTR v2 = nullptr;
      if (SUCCEEDED(vpAfter->get_CurrentValue(&v2))) {
        after = v2 ? v2 : L"";
        if (v2) SysFreeString(v2);
      }
      vpAfter->Release();
    }
    auto result = Napi::Object::New(env);
    result.Set("ok", Napi::Boolean::New(env, true));
    result.Set("writeOk", Napi::Boolean::New(env, writeOk));
    result.Set("path", Napi::String::New(env, "ax"));
    result.Set("focus_unchanged", Napi::Boolean::New(env, true));
    result.Set("dispatch_status", Napi::String::New(env, writeOk ? "sent" : "not_sent"));
    result.Set("before", hasBefore ? Napi::Value(Napi::String::New(env, Narrow(before))) : env.Null());
    result.Set("after", writeOk ? Napi::Value(Napi::String::New(env, Narrow(after))) : env.Null());
    deferred.Resolve(result);
    return deferred.Promise();
  }

  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, false));
  result.Set("writeOk", Napi::Boolean::New(env, false));
  result.Set("path", Napi::String::New(env, "ax"));
  result.Set("focus_unchanged", Napi::Boolean::New(env, true));
  result.Set("dispatch_status", Napi::String::New(env, "not_sent"));
  result.Set("before", env.Null());
  result.Set("after", env.Null());
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value ElementPatternCallAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects "
                          "a bigint, a number, and a pattern string");
  }
  std::string pattern = info[2].As<Napi::String>().Utf8Value();
  static const char* const kPatterns[] = {"invoke", "invoke_double", "expand",
                                          "toggle", "select",        "legacy"};
  bool known = false;
  for (const char* p : kPatterns) {
    if (pattern == p) {
      known = true;
      break;
    }
  }
  // 未知 pattern 同步返回布尔 false（与官方契约一致）
  if (!known) return Napi::Boolean::New(env, false);

  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = reinterpret_cast<IUIAutomationElement*>(
      static_cast<uintptr_t>(info[0].As<Napi::BigInt>().Uint64Value(&lossy)));
  auto result = Napi::Object::New(env);
  bool foundPattern = false;
  bool invokedOk = false;
  if (el) {
    if (pattern == "invoke" || pattern == "invoke_double") {
      IUIAutomationInvokePattern* ip = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId,
                                            __uuidof(IUIAutomationInvokePattern),
                                            reinterpret_cast<void**>(&ip))) &&
          ip) {
        foundPattern = true;
        HRESULT hr = ip->Invoke();
        if (SUCCEEDED(hr) && pattern == "invoke_double") hr = ip->Invoke();
        invokedOk = SUCCEEDED(hr);
        ip->Release();
      }
    } else if (pattern == "expand") {
      IUIAutomationExpandCollapsePattern* ep = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                            __uuidof(IUIAutomationExpandCollapsePattern),
                                            reinterpret_cast<void**>(&ep))) &&
          ep) {
        foundPattern = true;
        invokedOk = SUCCEEDED(ep->Expand());
        ep->Release();
      }
    } else if (pattern == "toggle") {
      IUIAutomationTogglePattern* tp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId,
                                            __uuidof(IUIAutomationTogglePattern),
                                            reinterpret_cast<void**>(&tp))) &&
          tp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(tp->Toggle());
        tp->Release();
      }
    } else if (pattern == "select") {
      IUIAutomationSelectionItemPattern* sp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                            __uuidof(IUIAutomationSelectionItemPattern),
                                            reinterpret_cast<void**>(&sp))) &&
          sp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(sp->Select());
        sp->Release();
      }
    } else if (pattern == "legacy") {
      IUIAutomationLegacyIAccessiblePattern* lp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                            __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                            reinterpret_cast<void**>(&lp))) &&
          lp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(lp->DoDefaultAction());
        lp->Release();
      }
    }
  }
  if (!foundPattern) {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("result", Napi::String::New(env, "miss"));
    result.Set("pattern_absent", Napi::Boolean::New(env, true));
  } else {
    result.Set("ok", Napi::Boolean::New(env, invokedOk));
    result.Set("result", Napi::String::New(env, invokedOk ? "invoked" : "unavailable"));
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
  }
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3])) {
    return TypeErrorThrow(env, "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  POINT p{static_cast<LONG>(info[2].As<Napi::Number>().Int32Value()),
          static_cast<LONG>(info[3].As<Napi::Number>().Int32Value())};
  auto result = Napi::Object::New(env);
  IUIAutomation* uia = GetUia();
  IUIAutomationElement* el = nullptr;
  if (uia && SUCCEEDED(uia->ElementFromPoint(p, &el)) && el) {
    IUIAutomationInvokePattern* ip = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                          reinterpret_cast<void**>(&ip))) &&
        ip) {
      ip->Invoke();
      ip->Release();
      result.Set("ok", Napi::Boolean::New(env, true));
      result.Set("result", Napi::String::New(env, "invoked"));
    } else {
      result.Set("ok", Napi::Boolean::New(env, false));
      result.Set("result", Napi::String::New(env, "miss"));
    }
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
    el->Release();
  } else {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("result", Napi::String::New(env, "miss"));
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
  }
  deferred.Resolve(result);
  return deferred.Promise();
}

Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string");
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, false));
  result.Set("result", Napi::String::New(env, "miss"));
  result.Set("pattern_absent", Napi::Boolean::New(env, false));
  deferred.Resolve(result);
  return deferred.Promise();
}

}  // namespace ax_win
