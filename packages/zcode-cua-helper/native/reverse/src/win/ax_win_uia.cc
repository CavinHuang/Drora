// ax_win_uia.cc —— UIAutomation COM 桥、RAII 元素缓存、Pattern 读写与 UIA 导出实现

#include "ax_win_shared.h"

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <iterator>

namespace ax_win {

namespace {

constexpr size_t kElementCacheLimit = 512;  // 与 W10 g_element_map 上限一致

// UIA ControlType 50039（SemanticZoom）/ 50040（AppBar）。
constexpr CONTROLTYPEID kSemanticZoomControlType = 50039;
constexpr CONTROLTYPEID kAppBarControlType = 50040;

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
      // W11 补齐：官方映射表含 50039 / 50040，未知类型统一回落 "Custom"（此前为 "Unknown"）。
      // 按蓝图给定的数值显式声明，不依赖 SDK 头是否提供对应的枚举名。
      {kSemanticZoomControlType, "SemanticZoom"},
      {kAppBarControlType, "AppBar"},
  };
  for (const auto& m : kMap) {
    if (m.id == type) return m.name;
  }
  return "Custom";
}

// 宿主键取法：优先运行时 ID（"rt:<pid>:<id1-id2-…>"）；GetRuntimeId 失败降级指针键。
std::string RuntimeIdKeyOrEmpty(DWORD pid, IUIAutomationElement* el) {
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

bool AllDigits(const std::string& text) {
  if (text.empty()) return false;
  for (char ch : text) {
    if (ch < '0' || ch > '9') return false;
  }
  return true;
}

bool AllHexDigits(const std::string& text) {
  if (text.empty()) return false;
  for (char ch : text) {
    if (!std::isxdigit(static_cast<unsigned char>(ch))) return false;
  }
  return true;
}

// 官方 0x18000dec0：三层读取元素值（ValuePattern → TextPattern DocumentRange → LegacyIAccessible），
// 每层只要拿到非空 BSTR 指针即返回（即便内容为空串也不降级到下一层）；调用方再把空串输出为 null。
// 修复依据（W11 验收 elementAtPoint / explorer-grid 16 步 value 反向）：此前仅查 ValuePattern 且空 BSTR 输出 ""。
std::string ReadElementValue(IUIAutomationElement* el) {
  if (!el) return {};
  IUIAutomationValuePattern* vp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v)) && v) {
      std::string out = Narrow(v);
      SysFreeString(v);
      vp->Release();
      return out;
    }
    vp->Release();
  }
  IUIAutomationTextPattern* tp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern),
                                        reinterpret_cast<void**>(&tp))) &&
      tp) {
    IUIAutomationTextRange* range = nullptr;
    if (SUCCEEDED(tp->get_DocumentRange(&range)) && range) {
      BSTR v = nullptr;
      if (SUCCEEDED(range->GetText(-1, &v)) && v) {
        std::string out = Narrow(v);
        SysFreeString(v);
        range->Release();
        tp->Release();
        return out;
      }
      range->Release();
    }
    tp->Release();
  }
  IUIAutomationLegacyIAccessiblePattern* leg = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                        __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                        reinterpret_cast<void**>(&leg))) &&
      leg) {
    BSTR v = nullptr;
    if (SUCCEEDED(leg->get_CurrentValue(&v)) && v) {
      std::string out = Narrow(v);
      SysFreeString(v);
      leg->Release();
      return out;
    }
    leg->Release();
  }
  return {};
}

// 官方 0x18000e0f0：严格按官方 Pattern 顺序与名称收集元素动作列表：
//   Invoke → AXPress；可写 Value(IsReadOnly==FALSE) → AXSetValue；Toggle → AXToggle；
//   SelectionItem → AXSelect；ExpandCollapse → AXExpand + AXCollapse；ScrollItem → AXScrollIntoView；
//   RangeValue → AXSetValue；LegacyIAccessible DefaultAction 非空且尚未含 AXPress → AXPress。
// 修复依据（W11 验收 readElement 4 个真实元素用例）：此前 Toggle 误写为 AXSetSelected、漏查
// ExpandCollapse / RangeValue / LegacyIAccessible DefaultAction，且 ValuePattern 未判 IsReadOnly。
std::vector<std::string> ActionsOfElement(IUIAutomationElement* el) {
  std::vector<std::string> actions;
  if (!el) return actions;

  IUIAutomationInvokePattern* inv = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                        reinterpret_cast<void**>(&inv))) &&
      inv) {
    actions.push_back("AXPress");
    inv->Release();
  }

  IUIAutomationValuePattern* vp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BOOL read_only = TRUE;
    if (SUCCEEDED(vp->get_CurrentIsReadOnly(&read_only)) && read_only == FALSE) {
      actions.push_back("AXSetValue");
    }
    vp->Release();
  }

  IUIAutomationTogglePattern* tog = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                        reinterpret_cast<void**>(&tog))) &&
      tog) {
    actions.push_back("AXToggle");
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

  IUIAutomationExpandCollapsePattern* exp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                        __uuidof(IUIAutomationExpandCollapsePattern),
                                        reinterpret_cast<void**>(&exp))) &&
      exp) {
    actions.push_back("AXExpand");
    actions.push_back("AXCollapse");
    exp->Release();
  }

  IUIAutomationScrollItemPattern* sip = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                        __uuidof(IUIAutomationScrollItemPattern),
                                        reinterpret_cast<void**>(&sip))) &&
      sip) {
    actions.push_back("AXScrollIntoView");
    sip->Release();
  }

  IUIAutomationRangeValuePattern* rvp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_RangeValuePatternId,
                                        __uuidof(IUIAutomationRangeValuePattern),
                                        reinterpret_cast<void**>(&rvp))) &&
      rvp) {
    actions.push_back("AXSetValue");
    rvp->Release();
  }

  IUIAutomationLegacyIAccessiblePattern* leg = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                        __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                        reinterpret_cast<void**>(&leg))) &&
      leg) {
    BSTR def_action = nullptr;
    if (SUCCEEDED(leg->get_CurrentDefaultAction(&def_action)) && def_action) {
      if (def_action[0] != L'\0' &&
          std::find(actions.begin(), actions.end(), "AXPress") == actions.end()) {
        actions.push_back("AXPress");
      }
      SysFreeString(def_action);
    }
    leg->Release();
  }

  return actions;
}

Napi::Object ElementToJs(Napi::Env env, IUIAutomationElement* el, DWORD owner_pid,
                         bool with_children, int depth) {
  auto obj = Napi::Object::New(env);
  int64_t gen = g_ref_generation.fetch_add(1, std::memory_order_acq_rel) + 1;
  // 正常路径 ref 与 W10 完全一致："rt:<pid>:<ids>:generation:<n>"（parity-native /^rt:\d+:/ 与
  // Helper 侧 ref 消费方不变）；仅 GetRuntimeId 失败时宿主键降级为 "ptr:<pid>:<HEX>"。
  const std::string host_key = ElementHostKey(owner_pid, el);
  const std::string ref = host_key + ":generation:" + std::to_string(gen);
  RegisterElementRef(ref, el);
  obj.Set("ref", Napi::String::New(env, ref));

  CONTROLTYPEID type = UIA_CustomControlTypeId;
  el->get_CurrentControlType(&type);
  const std::string role = RoleOfControlType(type);
  obj.Set("role", Napi::String::New(env, role));

  BSTR name = nullptr;
  el->get_CurrentName(&name);
  bool has_name = name != nullptr && SysStringLen(name) > 0;
  obj.Set("title", has_name ? Napi::Value(Napi::String::New(env, Narrow(name))) : env.Null());
  if (name) SysFreeString(name);

  // 官方 0x18000dec0 + 0x18000f642：三层读取，空字符串一律输出 null。
  const std::string value_text = ReadElementValue(el);
  obj.Set("value", value_text.empty() ? Napi::Value(env.Null())
                                      : Napi::Value(Napi::String::New(env, value_text)));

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

  // 官方 0x18000eef0–0x18000efa9：editable 需同时满足「支持 ValuePattern 且 IsReadOnly == FALSE」
  // 且 role 属于 {"Edit", "Document", "ComboBox", "Spinner"}（只读 Edit 必须输出 editable:false）。
  bool editable = false;
  IUIAutomationValuePattern* vp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BOOL read_only = TRUE;
    if (SUCCEEDED(vp->get_CurrentIsReadOnly(&read_only))) {
      editable = (read_only == FALSE);
    }
    vp->Release();
  }
  if (role != "Edit" && role != "Document" && role != "ComboBox" && role != "Spinner") {
    editable = false;
  }
  obj.Set("editable", Napi::Boolean::New(env, editable));

  const std::vector<std::string> action_list = ActionsOfElement(el);
  auto actions = Napi::Array::New(env, action_list.size());
  bool has_menu = false;
  for (size_t i = 0; i < action_list.size(); i++) {
    const std::string& a = action_list[i];
    actions.Set(static_cast<uint32_t>(i), Napi::String::New(env, a));
    // 官方 0x18000fa26–0x18000fab5：actions 含 "AXExpand" 或 "AXShowMenu" 时 has_menu 为 true。
    if (a == "AXExpand" || a == "AXShowMenu") has_menu = true;
  }
  obj.Set("actions", actions);
  obj.Set("has_menu", Napi::Boolean::New(env, has_menu));
  obj.Set("ownerPid", Napi::Number::New(env, static_cast<double>(owner_pid)));

  if (with_children && depth > 0) {
    auto children = Napi::Array::New(env, 0);
    IUIAutomationTreeWalker* walker = nullptr;
    const ComPtr<IUIAutomation> uia = AcquireUia();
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

Napi::Value ResolveRefWindowIdImpl(Napi::Env env, const Napi::CallbackInfo& info) {
  // 官方 getWindowId 0x18003b040：门禁 g_uia && g_startup_ok，不满足时返回 null。
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "getWindowId(ref) expects a string");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  // 不可解析与解析不到同返 null（与 W10 一致）；解析顺序统一见 ResolveElementByRefString。
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return env.Null();

  UIA_HWND hwnd = nullptr;
  el->get_CurrentNativeWindowHandle(&hwnd);
  if (!hwnd) {
    const ComPtr<IUIAutomation> uia = AcquireUia();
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

ComPtr<IUIAutomation> AcquireUia() {
  // 借出独立持有引用：清理钩子释放全局 g_uia 后，调用方已取得的 ComPtr 仍存活，
  // 其余路径经 IsUiaReady()/空检查走「不可用」分支，杜绝 worker 热卸载时的 UAF。
  std::lock_guard<std::mutex> lock(g_uia_mutex);
  return ComPtr<IUIAutomation>::AddRefed(g_uia);
}

bool IsUiaReady() {
  // 官方各 AX 导出的统一准入：g_uia && g_startup_ok。
  if (!g_startup_ok.load(std::memory_order_acquire)) return false;
  std::lock_guard<std::mutex> lock(g_uia_mutex);
  return g_uia != nullptr;
}

std::string ElementHostKey(DWORD pid, IUIAutomationElement* el) {
  // "rt:<pid>:<id1-id2-…>"；GetRuntimeId 失败降级 "ptr:<pid>:<HEX>"（官方 snprintf("ptr:%d:%p")）。
  // 正常路径产出的字符串与 W10 逐字一致。
  if (!el) return {};
  const std::string runtime_key = RuntimeIdKeyOrEmpty(pid, el);
  if (!runtime_key.empty()) return runtime_key;
  char buf[64]{};
  std::snprintf(buf, sizeof(buf), "ptr:%d:%p", static_cast<int>(pid),
                static_cast<const void*>(el));
  return buf;
}

namespace {

// 摘除指定条目（调用方持有 g_element_map_mutex）：摘掉索引后把节点**剪接**进 graveyard，
// 条目的析构（ComPtr → COM Release）由调用方在解锁之后完成——跨进程 UIA 代理的 Release 可能
// 触发 RPC，绝不能在持锁期间进行，否则存在锁内重入死锁风险。
// 迭代器必须按值传递：陈旧摘除路径传入的是 g_element_by_ref 节点内的迭代器对象，而本函数第一句
// 就会 erase 该节点——若按 const 引用接收，node 随即悬空，后续 splice 即 use-after-free。
void EraseElementLocked(std::list<ElementCacheEntry>& graveyard,
                        std::list<ElementCacheEntry>::iterator node) {
  std::string full_ref = node->full_ref;
  g_element_by_ref.erase(full_ref);
  graveyard.splice(graveyard.end(), g_element_lru, node);
}

// ptr: 形态 ref 文本是否结构合法："ptr:<十进制 pid>:<十六进制指针>"（可带尾随 ":generation:<n>"）。
// 只判形态、不触碰缓存。pid 须为非零数字（本模块以属主进程 pid 生成键，pid 0 的串不是合法引用）。
bool IsPtrRefText(const std::string& ref) {
  if (ref.compare(0, 4, "ptr:") != 0) return false;
  const size_t second_colon = ref.find(':', 4);
  if (second_colon == std::string::npos) return false;
  const std::string pid_text = ref.substr(4, second_colon - 4);
  if (!AllDigits(pid_text) || pid_text.find_first_not_of('0') == std::string::npos) return false;
  std::string hex = ref.substr(second_colon + 1);
  const size_t gen_mark = hex.find(":generation:");
  if (gen_mark != std::string::npos) hex = hex.substr(0, gen_mark);
  if (hex.compare(0, 2, "0x") == 0 || hex.compare(0, 2, "0X") == 0) hex.erase(0, 2);
  return AllHexDigits(hex);
}

}  // namespace

void RegisterElementRef(const std::string& ref, IUIAutomationElement* el) {
  if (ref.empty() || !el) return;
  // 被驱逐条目先剪接到 graveyard；lock_guard 声明在内层块，保证 return 与正常路径都在
  // 解锁之后才析构 graveyard（COM Release 不在锁内）。
  std::list<ElementCacheEntry> graveyard;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    // 同一 full_ref 重复登记保留首条（与 W10 一致）。
    if (g_element_by_ref.find(ref) != g_element_by_ref.end()) return;
    while (g_element_lru.size() >= kElementCacheLimit) {
      EraseElementLocked(graveyard, g_element_lru.begin());
    }
    ElementCacheEntry entry;
    entry.full_ref = ref;
    entry.element = ComPtr<IUIAutomationElement>::AddRefed(el);
    g_element_lru.push_back(std::move(entry));
    const auto inserted = std::prev(g_element_lru.end());
    g_element_by_ref[ref] = inserted;
  }
}

IUIAutomationElement* LookupElementRef(const std::string& ref) {
  // 官方 0x18000c3a0 逐分支对照：严格按完整 ref 字符串精确查哈希表，锁外以
  // get_CurrentProcessId(&pid) > 0 验活；陈旧条目摘除（锁内剪接、锁外析构）并返回 nullptr。
  // 绝不剥离 ":generation:<n>"、绝不按宿主键回落、绝不做裸指针全表扫描——否则无代次 ref
  // （W11 验收回归项 readElement/ref-no-generation、winAxElementFromToken/real-rt-ref-no-generation）
  // 或合成 ptr: token 会被错误解析。
  if (ref.empty()) return nullptr;
  ComPtr<IUIAutomationElement> candidate;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    const auto it = g_element_by_ref.find(ref);
    if (it == g_element_by_ref.end()) return nullptr;
    candidate = ComPtr<IUIAutomationElement>::AddRefed(it->second->element.Get());
  }
  int pid = 0;
  if (SUCCEEDED(candidate->get_CurrentProcessId(&pid)) && pid > 0) {
    return candidate.Detach();
  }
  // 验活失败（元素已销毁）：自缓存摘除，COM Release 在解锁后随 graveyard 析构。
  std::list<ElementCacheEntry> graveyard;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    const auto it = g_element_by_ref.find(ref);
    if (it != g_element_by_ref.end()) EraseElementLocked(graveyard, it->second);
  }
  return nullptr;
}

IUIAutomationElement* ResolveElementByRefString(const std::string& ref) {
  // 全工程唯一的 ref 解析入口（对齐官方 0x18000c3a0，被全部 9 个消费 ref 的导出共用）：
  // 严格按完整 ref 精确查表 + 锁外验活。
  // 修复依据（W11 第 1 轮真机验收真回归）：此前第②步「剥离 :generation 后按宿主键命中」与第③步
  // UIA 树遍历回退导致去掉 :generation:<n> 的 ref 仍被 readElement / winAxElementFromToken 命中，
  // 而官方二进制对无代次 ref 一律返回 null / {ok:false, reason:"token_unknown"}。
  return LookupElementRef(ref);
}

void ClearElementCache() {
  // 锁内只做摘链（清索引 + 整表 swap 到局部），全部 ComPtr 的 COM Release 在解锁后随析构进行。
  std::list<ElementCacheEntry> graveyard;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    g_element_by_ref.clear();
    graveyard.swap(g_element_lru);
  }
}

std::optional<RefData> ParseRef(const std::string& refIn) {
  // 仅解析 rt: 形态（保留纯文本校验辅助，供 SelectText 参数形态判定）。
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

int QueryWindowGeneration(HWND hwnd) {
  const ComPtr<IUIAutomation> uia = AcquireUia();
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
  // 官方 0x18002d6e0：先过 g_uia && g_startup_ok 门禁（不满足 → null），再做参数校验；
  // 0x18002d88f：目标进程完整性 RID 严格高于自身（UIPI 之下我方无权读取其 UIA 树）→ null，
  // 不再枚举窗口。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsNum(info[0])) {
    return TypeErrorThrow(env, "captureApp(pid) expects a number");
  }
  // 官方 0x18002d826：int32 pid <= 0 直接 napi_get_null（不得把负 pid 强转成 DWORD 继续枚举）。
  const int32_t pid_arg = info[0].As<Napi::Number>().Int32Value();
  if (pid_arg <= 0) return env.Null();
  if (TargetExceedsSelfIntegrity(static_cast<DWORD>(pid_arg))) return env.Null();
  const DWORD pid = static_cast<DWORD>(pid_arg);
  // 官方 0x18002d8e7：可选第二参为窗口句柄（Helper 以 captureApp(pid, windowId) 调用）。
  //  · 未传或不是 number（如 undefined）→ 0x18002daa7：前台窗口优先的主窗口选择；
  //  · 传了 number：须为有限整数、0 < x <= 2^53-1，且 IsWindow、属该 pid、可见、本身即根窗口
  //    （GetAncestor(GA_ROOT)）；任一失败即跳 0x18002da46 / 0x18002da7b → napi_get_null，**绝不回落**
  //    主窗口——否则目标 surface 已关闭/易主时会错拍同进程的其它窗口。
  // 修复依据（W11 复核）：W10 忽略第二参恒取枚举首窗；首版修复又把校验失败静默回落。
  HWND target_hwnd = nullptr;
  if (info.Length() >= 2 && IsNum(info[1])) {
    const double raw_hwnd = info[1].As<Napi::Number>().DoubleValue();
    if (std::isfinite(raw_hwnd) && std::floor(raw_hwnd) == raw_hwnd && raw_hwnd > 0.0 &&
        raw_hwnd <= 9007199254740991.0) {
      HWND candidate =
          reinterpret_cast<HWND>(static_cast<uintptr_t>(static_cast<uint64_t>(raw_hwnd)));
      DWORD owner_pid = 0;
      GetWindowThreadProcessId(candidate, &owner_pid);
      if (IsWindow(candidate) && owner_pid == pid && IsWindowVisible(candidate) &&
          GetAncestor(candidate, GA_ROOT) == candidate) {
        target_hwnd = candidate;
      }
    }
    if (!target_hwnd) return env.Null();
  }
  if (!target_hwnd) target_hwnd = FindMainWindowOfPid(pid);
  if (!target_hwnd) return env.Null();

  // 官方 0x18002df70 → 0x1800104f0 → 0x1800753d0：窗口宽高任一 <= 0（如 explorer 0x0 壳窗
  // ApplicationManager_ImmersiveShellWindow）直接返回 null，不产快照也不遍历其 UIA 树。
  bool skip_window = false;
  Napi::Object win = BuildWindowObject(env, target_hwnd, 0, &skip_window);
  if (skip_window) return env.Null();

  const WindowEntry target = MakeWindowEntry(target_hwnd);

  DWORD fg_pid = 0;
  GetWindowThreadProcessId(GetForegroundWindow(), &fg_pid);

  auto snap = Napi::Object::New(env);
  snap.Set("app", AppEntryToJs(env, target, pid == fg_pid));
  snap.Set("window", win);

  auto elements = Napi::Array::New(env, 0);
  const ComPtr<IUIAutomation> uia = AcquireUia();
  if (uia) {
    IUIAutomationElement* root = nullptr;
    if (SUCCEEDED(uia->ElementFromHandle(target.hwnd, &root)) && root) {
      IUIAutomationTreeWalker* walker = nullptr;
      if (SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
        // 官方 0x18002dc50–0x18002de60：RawViewWalker + DFS 栈（FirstChild → NextSibling 依次压栈，
        // 每次 pop_back 访问最新子元素），上限 visited < 1600 (0x640) 且 elements < 400 (0x190)。
        // 修复依据（W11 验收 captureApp / foreground-pid）：此前用 BFS 队列，导致 elements[1..2]
        // 先出 Client Pane，而官方 DFS 先出窗尾 TitleBar 及关闭/最大化按钮。
        // stack{root} 直接接管 ElementFromHandle 返回的那一次引用（弹出或收尾时逐项 Release）。
        std::vector<IUIAutomationElement*> stack{root};
        int visited = 0;
        while (!stack.empty() && visited < 1600 && elements.Length() < 400) {
          IUIAutomationElement* cur = stack.back();
          stack.pop_back();
          visited++;
          elements.Set(elements.Length(), ElementToJs(env, cur, pid, false, 0));
          IUIAutomationElement* child = nullptr;
          if (SUCCEEDED(walker->GetFirstChildElement(cur, &child)) && child) {
            while (child) {
              IUIAutomationElement* next = nullptr;
              walker->GetNextSiblingElement(child, &next);
              stack.push_back(child);  // 引用移交给 stack，无需额外 AddRef/Release
              child = next;
            }
          }
          cur->Release();
        }
        for (auto* el : stack) el->Release();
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
  // 官方 0x18002ef60：门禁 g_uia && g_startup_ok，不满足时返回 null（此前我方返回 ax_unavailable 对象）。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) {
    return TypeErrorThrow(env, "elementAtPoint(x, y) expects two numbers");
  }
  POINT p{static_cast<LONG>(info[0].As<Napi::Number>().Int32Value()),
          static_cast<LONG>(info[1].As<Napi::Number>().Int32Value())};
  const ComPtr<IUIAutomation> uia = AcquireUia();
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
  // 官方 0x18002e3b0：门禁 g_uia && g_startup_ok，不满足时返回 null；
  // 严格按完整 ref 精确查表 + 验活（0x18000c3a0），无代次 ref 或陈旧元素一律返回 null。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "readElement(ref) expects a string");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return env.Null();
  int pid = 0;
  el->get_CurrentProcessId(&pid);
  auto result = ElementToJs(env, el, static_cast<DWORD>(pid), false, 0);
  el->Release();
  return result;
}

Napi::Value PerformAction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方在参数校验之前检查 g_uia && g_startup_ok，不满足统一返回 {ok:false, axError:"api_disabled"}
  // （performAction 0x18003c590 / setValue 0x18003c87b / selectText 0x18003d00f /
  //   setFocused 0x18003ca56 / scrollElement 0x18003d3c0），启动失败态下不得落到 illegal_argument / invalid_element。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");
  std::string action = info[1].As<Napi::String>().Utf8Value();
  Napi::Object result;
  if (action == "AXPress") {
    IUIAutomationInvokePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->Invoke();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
    } else {
      // 官方 0x18003c6b0：无 InvokePattern 时回退 LegacyIAccessible::DoDefaultAction。
      IUIAutomationLegacyIAccessiblePattern* leg = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                            __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                            reinterpret_cast<void**>(&leg))) &&
          leg) {
        HRESULT hr = leg->DoDefaultAction();
        leg->Release();
        result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
      } else {
        result = AxErrorResult(env, "action_unsupported");
      }
    }
  } else if (action == "AXToggle") {
    IUIAutomationTogglePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->Toggle();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else if (action == "AXSelect") {
    IUIAutomationSelectionItemPattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                          __uuidof(IUIAutomationSelectionItemPattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->Select();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else if (action == "AXExpand") {
    IUIAutomationExpandCollapsePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                          __uuidof(IUIAutomationExpandCollapsePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->Expand();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else if (action == "AXCollapse") {
    IUIAutomationExpandCollapsePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                          __uuidof(IUIAutomationExpandCollapsePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->Collapse();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  } else if (action == "AXScrollIntoView") {
    IUIAutomationScrollItemPattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                          __uuidof(IUIAutomationScrollItemPattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      HRESULT hr = p->ScrollIntoView();
      p->Release();
      result = SUCCEEDED(hr) ? OkResult(env) : AxErrorResult(env, "action_failed");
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
  // 官方在参数校验之前检查 g_uia && g_startup_ok，不满足统一返回 {ok:false, axError:"api_disabled"}
  // （performAction 0x18003c590 / setValue 0x18003c87b / selectText 0x18003d00f /
  //   setFocused 0x18003ca56 / scrollElement 0x18003d3c0），启动失败态下不得落到 illegal_argument / invalid_element。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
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
  // 官方在参数校验之前检查 g_uia && g_startup_ok，不满足统一返回 {ok:false, axError:"api_disabled"}
  // （performAction 0x18003c590 / setValue 0x18003c87b / selectText 0x18003d00f /
  //   setFocused 0x18003ca56 / scrollElement 0x18003d3c0），启动失败态下不得落到 illegal_argument / invalid_element。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !IsStr(info[0]) || !IsNum(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  // 文本既非 rt: 形态也非结构合法的 ptr: 形态 → illegal_argument（官方对齐项，保持 W10 语义）；
  // 结构合法但缓存未命中 → invalid_element。GetRuntimeId 失败降级的 ptr: ref 是合法引用，不得被 ParseRef（仅认 rt:）误拒。
  if (!ParseRef(refStr) && !IsPtrRefText(refStr)) return AxErrorResult(env, "illegal_argument");
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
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
  // 官方在参数校验之前检查 g_uia && g_startup_ok，不满足统一返回 {ok:false, axError:"api_disabled"}
  // （performAction 0x18003c590 / setValue 0x18003c87b / selectText 0x18003d00f /
  //   setFocused 0x18003ca56 / scrollElement 0x18003d3c0），启动失败态下不得落到 illegal_argument / invalid_element。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 1 || !IsStr(info[0])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");
  el->SetFocus();
  el->Release();
  return OkResult(env);
}

Napi::Value ScrollElement(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // 官方在参数校验之前检查 g_uia && g_startup_ok，不满足统一返回 {ok:false, axError:"api_disabled"}
  // （performAction 0x18003c590 / setValue 0x18003c87b / selectText 0x18003d00f /
  //   setFocused 0x18003ca56 / scrollElement 0x18003d3c0），启动失败态下不得落到 illegal_argument / invalid_element。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !IsStr(info[0]) || !IsStr(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string dir = info[1].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    return AxErrorResult(env, "illegal_argument");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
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
  // 官方 0x18002e770：门禁 g_uia && g_startup_ok，不满足时返回 null（区别于运行态的 token_unknown）。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 1 || !IsStr(info[0])) {
    return TypeErrorThrow(env, "winAxElementFromToken(ref) expects a string");
  }
  std::string refStr = info[0].As<Napi::String>().Utf8Value();
  // 官方 0x18002e770 → 0x18000c3a0：按 ref 字符串查缓存（FNV-1a 字符串键），命中即 {ok:true, element}；
  // 未命中 → {ok:false, reason:"token_unknown"}。绝不按裸指针反查：对活跃 rt: 元素传入合成的
  // "ptr:<pid>:<HEX>" 必须得到 token_unknown（复核项 1）。
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  auto obj = Napi::Object::New(env);
  if (!el) {
    // 未知 token：官方口径 {ok:false, reason:"token_unknown"}。
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("reason", Napi::String::New(env, "token_unknown"));
    return obj;
  }
  // 返回给 JS 的 BigInt 携带一次独立 AddRef，由 winAxElementRelease 配对释放。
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
  const ComPtr<IUIAutomation> uia = AcquireUia();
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
