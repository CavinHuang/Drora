// ax_win_uia.cc —— UIAutomation COM 桥、元素缓存、Pattern 读写与 UIA 导出实现

#include "ax_win_shared.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <climits>
#include <condition_variable>
#include <cstdlib>
#include <cwchar>
#include <iterator>
#include <limits>
#include <memory>
#include <thread>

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
  // 回官方（台账 116 第二块）：官方 0x18000e820 读运行时 ID 是 SafeArrayAccessData（导入调用在 0x18000e977）
  // 拿到数据指针直接读、用完 SafeArrayUnaccessData（0x18000e9f7）；原先逐个 SafeArrayGetElement，是官方没有的导入。
  int* ids = nullptr;
  if (SUCCEEDED(SafeArrayAccessData(sa, reinterpret_cast<void**>(&ids))) && ids) {
    for (LONG i = lo; i <= hi; i++) {
      if (i > lo) ref += "-";
      ref += std::to_string(ids[i - lo]);
    }
    SafeArrayUnaccessData(sa);
  }
  SafeArrayDestroy(sa);
  return ref;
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
// 条目持有的元素引用由调用方在解锁之后经 ReleaseGraveyard 释放——跨进程 UIA 代理的 Release 可能
// 触发 RPC，绝不能在持锁期间进行，否则存在锁内重入死锁风险。
// 迭代器必须按值传递：陈旧摘除路径传入的是 g_element_by_ref 节点内的迭代器对象，而本函数第一句
// 就会 erase 该节点——若按 const 引用接收，node 随即悬空，后续 splice 即 use-after-free。
void EraseElementLocked(std::list<ElementCacheEntry>& graveyard,
                        std::list<ElementCacheEntry>::iterator node) {
  std::string full_ref = node->full_ref;
  g_element_by_ref.erase(full_ref);
  graveyard.splice(graveyard.end(), g_element_lru, node);
}

}  // namespace

void ReleaseGraveyard(std::list<ElementCacheEntry>& graveyard) {
  // 调用方保证此时不持 g_element_map_mutex。逐条 Release 后把指针置空：之后节点的销毁只做字符串析构，
  // 不再碰任何 COM 对象。
  for (auto& entry : graveyard) {
    if (entry.element) {
      entry.element->Release();
      entry.element = nullptr;
    }
  }
  graveyard.clear();
}

void RegisterElementRef(const std::string& ref, IUIAutomationElement* el) {
  if (ref.empty() || !el) return;
  // 被驱逐条目先剪接到 graveyard，解锁后经 ReleaseGraveyard 释放（COM Release 不在锁内）。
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
    g_element_lru.push_back(std::move(entry));
    const auto inserted = std::prev(g_element_lru.end());
    g_element_by_ref[ref] = inserted;
    // 条目持有一份引用（官方登记时对新节点 AddRef，0x18000c16b）；调用方传入的引用仍归调用方。
    // 放在两步都可能抛出的容器操作之后，不留无人持有的引用。
    inserted->element = el;
    el->AddRef();
  }
  ReleaseGraveyard(graveyard);
}

IUIAutomationElement* LookupElementRef(const std::string& ref) {
  // 官方 0x18000c3a0 逐分支对照：严格按完整 ref 字符串精确查哈希表，锁外以
  // get_CurrentProcessId(&pid) > 0 验活；陈旧条目摘除（锁内剪接、锁外释放）并返回 nullptr。
  // 绝不剥离 ":generation:<n>"、绝不按宿主键回落、绝不做裸指针全表扫描——否则无代次 ref
  // （W11 验收回归项 readElement/ref-no-generation、winAxElementFromToken/real-rt-ref-no-generation）
  // 或合成 ptr: token 会被错误解析。
  if (ref.empty()) return nullptr;
  IUIAutomationElement* candidate = nullptr;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    const auto it = g_element_by_ref.find(ref);
    if (it == g_element_by_ref.end()) return nullptr;
    // 返回给调用方的是一份独立引用（W11 起的约定，不变）。AddRef 必须在锁内：解锁之后别的线程可能
    // 摘除并释放这一条，出了锁再 AddRef 就是对已释放的代理调用。
    it->second->element->AddRef();
    candidate = it->second->element;
  }
  int pid = 0;
  if (SUCCEEDED(candidate->get_CurrentProcessId(&pid)) && pid > 0) {
    return candidate;
  }
  // 验活失败（元素已销毁）：先还掉为调用方加的那一份，再自缓存摘除；两者都不在锁内。
  candidate->Release();
  std::list<ElementCacheEntry> graveyard;
  {
    std::lock_guard<std::mutex> lock(g_element_map_mutex);
    const auto it = g_element_by_ref.find(ref);
    if (it != g_element_by_ref.end()) EraseElementLocked(graveyard, it->second);
  }
  ReleaseGraveyard(graveyard);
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
      // 同 RuntimeIdKeyOrEmpty：官方用 SafeArrayAccessData／SafeArrayUnaccessData 读（回官方，台账 116 第二块）。
      int* ids = nullptr;
      if (SUCCEEDED(SafeArrayAccessData(sa, reinterpret_cast<void**>(&ids))) && ids) {
        gen = ids[2];
        SafeArrayUnaccessData(sa);
      }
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

namespace {

// ============================================================================
// W14c 公共常量与辅助（与官方 4.0.0 x64 反汇编逐分支对齐）
// ============================================================================

// 回官方（台账 116 第六块，win 规格 §17.7.1 第 1 条）：windowId／hostWindowId 一类句柄参数在官方的上限是 2^64
// （.rdata 0x1800afe18＝0x43f0000000000000）。原先这里的 kMaxSafeInt 把这个地址的常量读成了 2^53。
constexpr double kMaxHandle64 = 18446744073709551616.0;  // 2^64（官方 0x1800afe18）
// invokeAcceleratorAsync 的 pid 上限（官方 0x180039efb 读 0x1800afe00＝0x41efffffffe00000＝4294967295.0；
// 第七块 win 规格 §17.8.1 更正：第六块误把 0x41efffffffe00000 读成了 INT32_MAX）。
constexpr double kMaxPosPidUint32 = 4294967295.0;  // UINT32_MAX（官方 0x1800afe00）
constexpr double kTwoPow63 = 9223372036854775808.0;
constexpr size_t kMaxTextValueUnits = 0x10000;      // WriteValue / WM_GETTEXT 上限 65536
constexpr auto kUiaWatchdogTimeout = std::chrono::milliseconds(4000);
constexpr HRESULT kUiaENotSupported = static_cast<HRESULT>(0x80040204);
constexpr double kScrollNoScrollPercent = -1.0;
constexpr long kSelFlagTakeFocus = 1;               // SELFLAG_TAKEFOCUS（免引 <oleacc.h>）
constexpr LONG kEditReadOnlyStyle = 0x0800L;        // ES_READONLY

// 有限、整数、> 0、<= 2^64：hitTestInvokeAtPointAsync 的 windowId（官方 0x18003033e–0x180030386）与
// invokeAcceleratorAsync 的 windowId（0x180039e6b–0x180039eb4）。
bool IsValidPosHandle64(double v) {
  return std::isfinite(v) && std::floor(v) == v && v > 0.0 && v <= kMaxHandle64;
}

// 有限、整数、>= 0、<= 2^64：elementPatternCallAsync 的 hostWindowId（官方 0x180036242–0x18003628a），
// elementValueReadAsync（0x18003a988）与 setValueReadbackAsync（0x18003b6e1）同形。
bool IsValidNonNegHandle64(double v) {
  return std::isfinite(v) && std::floor(v) == v && v >= 0.0 && v <= kMaxHandle64;
}

// 有限、整数、> 0、<= UINT32_MAX：invokeAcceleratorAsync 的 pid（官方 0x180039eba–0x180039f03，0x1800afe00）。
bool IsValidPosUint32(double v) {
  return std::isfinite(v) && std::floor(v) == v && v > 0.0 && v <= kMaxPosPidUint32;
}

// 有限、整数、> 0，没有上界：hitTestInvokeAtPointAsync 的 pid（官方 0x18003038c–0x1800303c9；下一条指令
// 0x1800303cf 就是 operator new，没有任何上界比较）。
bool IsValidPosInteger(double v) {
  return std::isfinite(v) && std::floor(v) == v && v > 0.0;
}

// cvttsd2si 的语义：向零截断，超出 int64 范围时得 0x8000000000000000。官方对命中测试的 pid 没有上界，
// 大值会走到溢出这一步（0x18003046f）。
int64_t DoubleToInt64Trunc(double v) {
  if (!(v > -kTwoPow63 && v < kTwoPow63)) {
    return static_cast<int64_t>(0x8000000000000000ULL);
  }
  return static_cast<int64_t>(v);
}

// 官方把校验通过的句柄参数从 double 转成 64 位整数的办法（命中测试入口 0x18003043d–0x18003046a，其余入口
// 同形）：v >= 2^63 时先减 2^63，差值仍小于 2^63 就把 0x8000000000000000 加回去（按 2^64 回绕成有符号 64 位），
// 再 cvttsd2si；差值不小于 2^63（只有 v 恰为 2^64 这一种）时溢出，得 0x8000000000000000。调用方已保证
// 0 < v <= 2^64 或 0 <= v <= 2^64。
int64_t CheckedDoubleToHandle(double v) {
  int64_t adjust = 0;
  if (v >= kTwoPow63) {
    v -= kTwoPow63;
    if (v < kTwoPow63) adjust = static_cast<int64_t>(0x8000000000000000ULL);
  }
  return DoubleToInt64Trunc(v) + adjust;
}

bool IsValidNonNegInt32(double v, int* out) {
  if (!std::isfinite(v) || std::floor(v) != v || v < 0.0 ||
      v > static_cast<double>(INT_MAX)) {
    return false;
  }
  if (out) *out = static_cast<int>(v);
  return true;
}

std::string AsciiLowerCopy(const std::string& text) {
  std::string out = text;
  for (char& ch : out) {
    if (ch >= 'A' && ch <= 'Z') {
      ch = static_cast<char>(ch - 'A' + 'a');
    }
  }
  return out;
}

std::string TrimAsciiSpaceTab(const std::string& text) {
  size_t start = 0;
  while (start < text.size() && (text[start] == ' ' || text[start] == '\t')) start++;
  size_t end = text.size();
  while (end > start && (text[end - 1] == ' ' || text[end - 1] == '\t')) end--;
  return text.substr(start, end - start);
}

// 目标进程完整性门禁（fail-closed）：仅在成功查询目标 RID 且目标 RID <= 自身 RID 时放行。
// 依据：官方 PatternCallWorker / HitTestInvokeWorker / AccelInvokeWorker / TryPostMessageWrite
// 均以 PROCESS_QUERY_LIMITED_INFORMATION 校验目标完整性，拒绝向更高权限窗口注入或调用。
bool IsTargetIntegrityAllowed(DWORD pid) {
  if (pid == 0) return false;
  DWORD target_rid = 0;
  if (!QueryPidIntegrityRid(pid, &target_rid)) return false;
  return target_rid <= g_self_integrity_rid.load(std::memory_order_acquire);
}

// 官方 0x180011200：WriteElementValue（同步 setValue 与异步 SetValueReadbackWorker 共用）。
// 检查长度上限（UTF-8 串 <= 65536 字节）、ValuePattern 在场与否、IsReadOnly==FALSE 后调用 SetValue。
// out_pattern_unsupported 仅在 UIA_E_NOTSUPPORTED / E_NOINTERFACE / 返回空指针时置 true，
// 供 SetValueReadbackWorker 决定是否走 Edit/RichEdit 的 SendMessageTimeoutW(WM_SETTEXT) 直投路径。
bool WriteElementValue(IUIAutomationElement* el, const std::string& value_utf8,
                       bool* out_pattern_unsupported, bool* out_attempted) {
  if (out_pattern_unsupported) *out_pattern_unsupported = false;
  if (out_attempted) *out_attempted = false;
  if (!el) return false;

  // 回官方（台账 116 第四块，win 规格 §17.5.2 第 3 条）：官方入口（0x180011228）量的是 UTF-8 串的字节数
  // （cmp qword ptr [rdx+0x10], 0x10000），在转成宽字符之前；原先量的是转成 UTF-16 之后的单元数，
  // 多字节字符的大段文本会被放行而官方拒绝。
  if (value_utf8.size() > kMaxTextValueUnits) return false;
  const std::wstring wide = Widen(value_utf8);

  // 回官方（同上）：官方（0x180011301，元素虚表下标 16）用 GetCurrentPattern 拿到裸指针，直接按
  // IUIAutomationValuePattern 的虚表调 get_CurrentIsReadOnly（下标 5）与 SetValue（下标 3）；
  // 原先用 GetCurrentPatternAs（下标 14）多做一次接口查询，官方没有这一步。
  IUnknown* pattern = nullptr;
  const HRESULT pat_hr = el->GetCurrentPattern(UIA_ValuePatternId, &pattern);
  IUIAutomationValuePattern* vp = static_cast<IUIAutomationValuePattern*>(static_cast<void*>(pattern));
  if (FAILED(pat_hr) || !vp) {
    if (out_pattern_unsupported) {
      *out_pattern_unsupported =
          (pat_hr == kUiaENotSupported || pat_hr == E_NOINTERFACE || SUCCEEDED(pat_hr));
    }
    return false;
  }

  // 回官方（台账 116 第六块，win 规格 §17.7.1 第 10 条）：官方调完 get_CurrentIsReadOnly（0x180011332）之后
  // test eax, eax; js 0x180011350（0x180011335–0x180011337）——返回码为负照样往下走去写；返回码非负时
  // cmp [rsp+0x88], 0; je 0x180011350（0x180011339–0x180011341）——标志为 0 才写，非 0 才 Release 并返回假。
  // 原先的 FAILED(ro_hr) || read_only != FALSE 把「返回负码」也放掉了。标志槽的初值官方是 0（0x18001131f
  // mov dword ptr [rsp + 0x88], r14d），原先写成 TRUE；返回码非负时提供程序已写过标志，初值不参与结局。
  BOOL read_only = FALSE;
  const HRESULT ro_hr = vp->get_CurrentIsReadOnly(&read_only);
  if (ro_hr >= 0 && read_only != FALSE) {
    vp->Release();
    return false;
  }

  // 回官方（同上）：*out_attempted 官方是在 SysAllocString 成功之后才置位（0x180011361–0x180011366）；
  // 分配失败走 0x180011389（记 E_OUTOFMEMORY、Release、返回假），不置位。原先在分配之前就置位。
  // 回官方（台账 116 第二块）：官方 0x180011200（导入调用在 0x180011353）是转成宽字符之后 SysAllocString(缓冲)；
  // 原先的 SysAllocStringLen(指针, 长度) 是官方没有的导入。
  BSTR b = SysAllocString(wide.c_str());
  if (!b) {
    vp->Release();
    return false;
  }
  if (out_attempted) *out_attempted = true;
  const HRESULT set_hr = vp->SetValue(b);
  SysFreeString(b);
  vp->Release();
  return SUCCEEDED(set_hr);
}

// 官方 0x180011450：performAction 动作别名归一化（6 组 / 15 个小写别名）。
enum class PerformActionKind : int {
  kUnknown = 0,
  kPress = 1,
  kToggle = 2,
  kExpand = 3,
  kCollapse = 4,
  kSelect = 5,
  kScrollIntoView = 6,
};

PerformActionKind ClassifyPerformAction(const std::string& raw_action) {
  const std::string lower = AsciiLowerCopy(raw_action);
  if (lower == "axpress" || lower == "press" || lower == "click" || lower == "invoke") {
    return PerformActionKind::kPress;
  }
  if (lower == "axtoggle" || lower == "toggle") {
    return PerformActionKind::kToggle;
  }
  if (lower == "axexpand" || lower == "expand") {
    return PerformActionKind::kExpand;
  }
  if (lower == "axcollapse" || lower == "collapse") {
    return PerformActionKind::kCollapse;
  }
  if (lower == "axselect" || lower == "select") {
    return PerformActionKind::kSelect;
  }
  if (lower == "axscrollintoview" || lower == "scroll_into_view" || lower == "scrollintoview") {
    return PerformActionKind::kScrollIntoView;
  }
  return PerformActionKind::kUnknown;
}

// setFocused 编辑控件物理点击回退（官方 setFocused 尾部 0x18003ce23）：
// PerformClick(x, y, "left", 1, 空修饰, pid 0, window 0, menu_flag 0, host 0, 空关联证明, session null)。
// W15 起统一委托 input_hook_win.cc 的 PerformForegroundClick：与 clickAtPoint 共用点击前门控（前台存在且
// 完整性放行）、发送串行锁、5/80/120ms 节拍与光标归位；原先 SetTaggedCursorPos + SendTaggedInput 直发
// 形态既无门控，也会经 ax_win_state 的发送路径重复计入 g_mutation_sequence（破坏关联证明的 +1 口径）。
bool ClickPointLeftPhysical(int x, int y) {
  return PerformForegroundClick(static_cast<double>(x), static_cast<double>(y));
}

}  // namespace

Napi::Value PerformAction(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003c560：门禁在参数校验之前，启动失败态统一返回 api_disabled。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");

  const std::string action = info[1].As<Napi::String>().Utf8Value();
  const PerformActionKind kind = ClassifyPerformAction(action);
  if (kind == PerformActionKind::kUnknown) {
    el->Release();
    return AxErrorResult(env, "action_unsupported");
  }

  // 官方 0x18003c6c8–0x18003c7d7：识别到 6 组已知动作后执行对应 Pattern；
  // 仅 kPress 缺失 InvokePattern 时回退 LegacyIAccessible::DoDefaultAction；
  // Pattern 缺失或调用失败一律返回 action_failed（变更序号在函数开头的入口计）。
  bool ok = false;
  switch (kind) {
    case PerformActionKind::kPress: {
      IUIAutomationInvokePattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId,
                                            __uuidof(IUIAutomationInvokePattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->Invoke());
        p->Release();
      } else {
        IUIAutomationLegacyIAccessiblePattern* leg = nullptr;
        if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                              __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                              reinterpret_cast<void**>(&leg))) &&
            leg) {
          ok = SUCCEEDED(leg->DoDefaultAction());
          leg->Release();
        }
      }
      break;
    }
    case PerformActionKind::kToggle: {
      IUIAutomationTogglePattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId,
                                            __uuidof(IUIAutomationTogglePattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->Toggle());
        p->Release();
      }
      break;
    }
    case PerformActionKind::kExpand: {
      IUIAutomationExpandCollapsePattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                            __uuidof(IUIAutomationExpandCollapsePattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->Expand());
        p->Release();
      }
      break;
    }
    case PerformActionKind::kCollapse: {
      IUIAutomationExpandCollapsePattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                            __uuidof(IUIAutomationExpandCollapsePattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->Collapse());
        p->Release();
      }
      break;
    }
    case PerformActionKind::kSelect: {
      IUIAutomationSelectionItemPattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                            __uuidof(IUIAutomationSelectionItemPattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->Select());
        p->Release();
      }
      break;
    }
    case PerformActionKind::kScrollIntoView: {
      IUIAutomationScrollItemPattern* p = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                            __uuidof(IUIAutomationScrollItemPattern),
                                            reinterpret_cast<void**>(&p))) &&
          p) {
        ok = SUCCEEDED(p->ScrollIntoView());
        p->Release();
      }
      break;
    }
    case PerformActionKind::kUnknown:
      break;
  }

  el->Release();
  if (ok) {
    return OkResult(env);
  }
  return AxErrorResult(env, "action_failed");
}

Napi::Value SetValue(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003c850：门禁 → 参数校验 → 缓存解析 → WriteElementValue（含 IsReadOnly / 长度检查）。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1])) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");

  const std::string valStr = info[1].As<Napi::String>().Utf8Value();
  const bool ok = WriteElementValue(el, valStr, nullptr, nullptr);
  el->Release();
  if (ok) {
    return OkResult(env);
  }
  return AxErrorResult(env, "action_unsupported");
}

Napi::Value SelectText(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003cfd0：门禁 → 参数类型与非负有限整数范围校验（在查 ref 缓存之前！）→
  // 直接经 ResolveElementByRefString 查缓存（不做 ParseRef/IsPtrRefText 文本形态预拒，
  // 此前多出的预拒把 selectText("bogus-ref-97", 0, 1) 误判成 illegal_argument，官方实为 invalid_element）。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !IsStr(info[0]) || !IsNum(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  int start = 0;
  int length = 0;
  if (!IsValidNonNegInt32(info[1].As<Napi::Number>().DoubleValue(), &start) ||
      !IsValidNonNegInt32(info[2].As<Napi::Number>().DoubleValue(), &length)) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");

  IUIAutomationTextPattern* tp = nullptr;
  if (FAILED(el->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern),
                                     reinterpret_cast<void**>(&tp))) ||
      !tp) {
    el->Release();
    return AxErrorResult(env, "action_unsupported");
  }

  // 官方 0x18003d274–0x18003d345：不检查 SupportedTextSelection；取 DocumentRange 后先把
  // End 折叠至 Start，再分别按 Character 推进 Start/End，最后 Select()；DocumentRange 或 Select
  // 失败均返回 {ok:false, axError:"failure"}。
  IUIAutomationTextRange* range = nullptr;
  bool ok = false;
  if (SUCCEEDED(tp->get_DocumentRange(&range)) && range) {
    int moved = 0;
    range->MoveEndpointByRange(TextPatternRangeEndpoint_End, range,
                               TextPatternRangeEndpoint_Start);
    if (start > 0) {
      range->MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, start, &moved);
    }
    if (length > 0) {
      range->MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, length, &moved);
    }
    ok = SUCCEEDED(range->Select());
    range->Release();
  }
  tp->Release();
  el->Release();
  if (ok) {
    return OkResult(env);
  }
  return AxErrorResult(env, "failure");
}

Napi::Value SetFocused(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003ca20：SetFocus 后验真 HasKeyboardFocus；未落焦则试 LegacyIAccessible::Select(TAKEFOCUS)
  // 并再次验真；仍未落焦时，仅对 Edit/Document 且属主进程与当前前台窗口 PID 一致且包围盒有效者
  // 走物理左键单击中心回退，其余一律返回 cannot_complete。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 1 || !IsStr(info[0])) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");

  BOOL focused = FALSE;
  if (SUCCEEDED(el->SetFocus()) && SUCCEEDED(el->get_CurrentHasKeyboardFocus(&focused)) &&
      focused != FALSE) {
    el->Release();
    return OkResult(env);
  }

  IUIAutomationLegacyIAccessiblePattern* leg = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                        __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                        reinterpret_cast<void**>(&leg))) &&
      leg) {
    const HRESULT sel_hr = leg->Select(kSelFlagTakeFocus);
    leg->Release();
    focused = FALSE;
    if (SUCCEEDED(sel_hr) && SUCCEEDED(el->get_CurrentHasKeyboardFocus(&focused)) &&
        focused != FALSE) {
      el->Release();
      return OkResult(env);
    }
  }

  CONTROLTYPEID control_type = UIA_CustomControlTypeId;
  if (SUCCEEDED(el->get_CurrentControlType(&control_type)) &&
      (control_type == UIA_EditControlTypeId || control_type == UIA_DocumentControlTypeId)) {
    int el_pid = 0;
    HWND fg = GetForegroundWindow();
    DWORD fg_pid = 0;
    if (fg) GetWindowThreadProcessId(fg, &fg_pid);
    RECT rect{};
    if (SUCCEEDED(el->get_CurrentProcessId(&el_pid)) && el_pid > 0 &&
        fg_pid == static_cast<DWORD>(el_pid) &&
        SUCCEEDED(el->get_CurrentBoundingRectangle(&rect)) && rect.right > rect.left &&
        rect.bottom > rect.top) {
      const int cx = static_cast<int>((static_cast<int64_t>(rect.left) + rect.right) / 2);
      const int cy = static_cast<int>((static_cast<int64_t>(rect.top) + rect.bottom) / 2);
      const bool clicked = ClickPointLeftPhysical(cx, cy);
      el->Release();
      return clicked ? OkResult(env) : AxErrorResult(env, "cannot_complete");
    }
  }

  el->Release();
  return AxErrorResult(env, "cannot_complete");
}

Napi::Value ScrollElement(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  // 官方 0x18003d3c0：方向 ∈ {up,down,left,right}、amount 须为 [1,100] 有限整数（0 须返 illegal_argument）；
  // 沿 ControlViewWalker 最多上溯 32 层寻找支持 ScrollPattern 的容器，校验对应轴可滚动后按
  // clamp(cur ± amount*10, 0..100) 调用 SetScrollPercent（不做 ScrollItem 回退）。
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !IsStr(info[0]) || !IsStr(info[1]) || !IsNum(info[2])) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string dir = info[1].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    return AxErrorResult(env, "illegal_argument");
  }
  const double amount_d = info[2].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(amount_d) || std::floor(amount_d) != amount_d || amount_d < 1.0 ||
      amount_d > 100.0) {
    return AxErrorResult(env, "illegal_argument");
  }
  const std::string refStr = info[0].As<Napi::String>().Utf8Value();
  IUIAutomationElement* el = ResolveElementByRefString(refStr);
  if (!el) return AxErrorResult(env, "invalid_element");

  const ComPtr<IUIAutomation> uia = AcquireUia();
  IUIAutomationTreeWalker* walker = nullptr;
  if (!uia || FAILED(uia->get_ControlViewWalker(&walker)) || !walker) {
    el->Release();
    return AxErrorResult(env, "failure");
  }

  IUIAutomationScrollPattern* scrollPat = nullptr;
  IUIAutomationElement* cur = el;
  cur->AddRef();
  for (int depth = 0; depth <= 32 && cur; ++depth) {
    if (SUCCEEDED(cur->GetCurrentPatternAs(UIA_ScrollPatternId,
                                           __uuidof(IUIAutomationScrollPattern),
                                           reinterpret_cast<void**>(&scrollPat))) &&
        scrollPat) {
      break;
    }
    IUIAutomationElement* parent = nullptr;
    if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
      cur->Release();
      cur = nullptr;
      break;
    }
    cur->Release();
    cur = parent;
  }
  if (cur) cur->Release();
  walker->Release();
  el->Release();

  if (!scrollPat) {
    return AxErrorResult(env, "action_unsupported");
  }

  const bool vertical = (dir == "up" || dir == "down");
  BOOL scrollable = FALSE;
  double cur_percent = 0.0;
  HRESULT query_hr = S_OK;
  if (vertical) {
    query_hr = scrollPat->get_CurrentVerticallyScrollable(&scrollable);
    if (SUCCEEDED(query_hr) && scrollable != FALSE) {
      query_hr = scrollPat->get_CurrentVerticalScrollPercent(&cur_percent);
    }
  } else {
    query_hr = scrollPat->get_CurrentHorizontallyScrollable(&scrollable);
    if (SUCCEEDED(query_hr) && scrollable != FALSE) {
      query_hr = scrollPat->get_CurrentHorizontalScrollPercent(&cur_percent);
    }
  }
  if (FAILED(query_hr) || scrollable == FALSE || cur_percent < 0.0) {
    scrollPat->Release();
    return AxErrorResult(env, "action_unsupported");
  }

  const double delta = amount_d * 10.0;
  const double target =
      (dir == "down" || dir == "right") ? (cur_percent + delta) : (cur_percent - delta);
  const double clamped = (std::max)(0.0, (std::min)(100.0, target));
  const double h_pct = vertical ? kScrollNoScrollPercent : clamped;
  const double v_pct = vertical ? clamped : kScrollNoScrollPercent;
  const HRESULT set_hr = scrollPat->SetScrollPercent(h_pct, v_pct);
  scrollPat->Release();
  if (SUCCEEDED(set_hr)) {
    return OkResult(env);
  }
  return AxErrorResult(env, "failure");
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

namespace {

// ============================================================================
// W14c UIA 异步 Worker、隔离线程 + 4000ms 看门狗、目标校验与 RichEdit 直投
// ============================================================================

enum class UiaInvokeCode : int {
  kInvoked = 0,
  kPossiblySent = 1,
  kMiss = 2,
  kBusy = 3,
  kTimeout = 4,
  kUnavailable = 5,
};

const char* UiaInvokeCodeName(UiaInvokeCode code) noexcept {
  switch (code) {
    case UiaInvokeCode::kInvoked:
      return "invoked";
    case UiaInvokeCode::kPossiblySent:
      return "possibly_sent";
    case UiaInvokeCode::kMiss:
      return "miss";
    case UiaInvokeCode::kBusy:
      return "busy";
    case UiaInvokeCode::kTimeout:
      return "timeout";
    case UiaInvokeCode::kUnavailable:
    default:
      return "unavailable";
  }
}

Napi::Object MakeUnavailableObject(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("result", Napi::String::New(env, "unavailable"));
  return obj;
}

Napi::Object MakeValueReadFailObject(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("value", env.Null());
  return obj;
}

// 官方 0x18003b9fa / 0x1800359c0：setValueReadbackAsync 同步失败或 OnError 固定 4 键对象。
Napi::Object MakeSetValueFailObject(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("writeOk", Napi::Boolean::New(env, false));
  obj.Set("before", env.Null());
  obj.Set("after", env.Null());
  return obj;
}

std::shared_ptr<IUIAutomationElement> AddRefSharedElement(IUIAutomationElement* el) {
  if (!el) return nullptr;
  el->AddRef();
  return std::shared_ptr<IUIAutomationElement>(
      el, [](IUIAutomationElement* p) {
        if (p) p->Release();
      });
}

// 在隔离 MTA 子线程内创建独立 IUIAutomation 实例（严禁复用主线程全局 g_uia）。
bool CreateThreadLocalUia(ComPtr<IUIAutomation>* out_uia) {
  if (!out_uia) return false;
  out_uia->Reset();
  IUIAutomation* raw = nullptr;
  const HRESULT hr = CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                                      __uuidof(IUIAutomation), reinterpret_cast<void**>(&raw));
  if (FAILED(hr) || !raw) return false;
  out_uia->Reset(raw);
  return true;
}

// 官方 0x1800340e0：异步读值两层路径（ValuePattern → TextPattern DocumentRange）。
bool ReadElementValueForAsync(IUIAutomationElement* el, std::string* out_utf8) {
  if (out_utf8) out_utf8->clear();
  if (!el) return false;

  IUIAutomationValuePattern* vp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId, __uuidof(IUIAutomationValuePattern),
                                        reinterpret_cast<void**>(&vp))) &&
      vp) {
    BSTR v = nullptr;
    const HRESULT hr = vp->get_CurrentValue(&v);
    vp->Release();
    if (SUCCEEDED(hr)) {
      if (out_utf8) *out_utf8 = v ? Narrow(v) : std::string();
      if (v) SysFreeString(v);
      return true;
    }
    if (v) SysFreeString(v);
  }

  IUIAutomationTextPattern* tp = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern),
                                        reinterpret_cast<void**>(&tp))) &&
      tp) {
    IUIAutomationTextRange* range = nullptr;
    const HRESULT dr_hr = tp->get_DocumentRange(&range);
    tp->Release();
    if (SUCCEEDED(dr_hr) && range) {
      BSTR v = nullptr;
      const HRESULT txt_hr = range->GetText(-1, &v);
      range->Release();
      if (SUCCEEDED(txt_hr)) {
        if (out_utf8) *out_utf8 = v ? Narrow(v) : std::string();
        if (v) SysFreeString(v);
        return true;
      }
      if (v) SysFreeString(v);
    }
  }

  return false;
}

// 沿 RawViewWalker 向上最多 64 层寻找元素的 NativeWindowHandle。
HWND FindNativeHwnd(IUIAutomation* uia, IUIAutomationElement* el) {
  if (!el) return nullptr;
  UIA_HWND nh = nullptr;
  if (SUCCEEDED(el->get_CurrentNativeWindowHandle(&nh)) && nh) {
    return static_cast<HWND>(nh);
  }
  if (!uia) return nullptr;
  IUIAutomationTreeWalker* walker = nullptr;
  if (FAILED(uia->get_RawViewWalker(&walker)) || !walker) return nullptr;

  HWND found = nullptr;
  IUIAutomationElement* cur = el;
  cur->AddRef();
  for (int i = 0; i < 64 && cur; ++i) {
    IUIAutomationElement* parent = nullptr;
    if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
      cur->Release();
      cur = nullptr;
      break;
    }
    cur->Release();
    cur = parent;
    UIA_HWND ph = nullptr;
    if (SUCCEEDED(cur->get_CurrentNativeWindowHandle(&ph)) && ph) {
      found = static_cast<HWND>(ph);
      break;
    }
  }
  if (cur) cur->Release();
  walker->Release();
  return found;
}

// 目标归属校验（防止命中并 Invoke 桌面/回收站或其他窗口元素）：
// 1) 沿 RawViewWalker 上溯最多 64 层，首个非空 NativeWindowHandle 的 GA_ROOT 须等于 root_hwnd；
// 2) 若整条祖先链均无 NativeWindowHandle（如无窗控件/跨桥代理），则用 ElementFromHandle(root_hwnd)
//    + RuntimeId 属性条件在目标窗口子树内反查确认。
bool ElementBelongsToRoot(IUIAutomation* uia, IUIAutomationElement* el, HWND root_hwnd) {
  if (!uia || !el || !root_hwnd || !IsWindow(root_hwnd)) return false;

  UIA_HWND direct_nh = nullptr;
  if (SUCCEEDED(el->get_CurrentNativeWindowHandle(&direct_nh)) && direct_nh) {
    return GetAncestor(static_cast<HWND>(direct_nh), GA_ROOT) == root_hwnd;
  }

  IUIAutomationTreeWalker* walker = nullptr;
  if (SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
    bool resolved_hwnd = false;
    bool matches = false;
    IUIAutomationElement* cur = el;
    cur->AddRef();
    for (int i = 0; i < 64 && cur; ++i) {
      IUIAutomationElement* parent = nullptr;
      if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
        cur->Release();
        cur = nullptr;
        break;
      }
      cur->Release();
      cur = parent;
      UIA_HWND ph = nullptr;
      if (SUCCEEDED(cur->get_CurrentNativeWindowHandle(&ph)) && ph) {
        resolved_hwnd = true;
        matches = (GetAncestor(static_cast<HWND>(ph), GA_ROOT) == root_hwnd);
        break;
      }
    }
    if (cur) cur->Release();
    walker->Release();
    if (resolved_hwnd) return matches;
  }

  // 回退：通过目标根窗子树按 RuntimeId 校验归属。
  SAFEARRAY* rid = nullptr;
  if (FAILED(el->GetRuntimeId(&rid)) || !rid) return false;
  VARIANT var{};
  var.vt = static_cast<VARTYPE>(VT_ARRAY | VT_I4);
  var.parray = rid;

  bool in_tree = false;
  ComPtr<IUIAutomationElement> root_el;
  ComPtr<IUIAutomationCondition> cond;
  ComPtr<IUIAutomationElement> matched;
  if (SUCCEEDED(uia->ElementFromHandle(root_hwnd, root_el.Put())) && root_el &&
      SUCCEEDED(uia->CreatePropertyCondition(UIA_RuntimeIdPropertyId, var, cond.Put())) && cond &&
      SUCCEEDED(root_el->FindFirst(TreeScope_Subtree, cond.Get(), matched.Put())) && matched) {
    in_tree = true;
  }
  VariantClear(&var);  // 同时释放 rid SAFEARRAY
  return in_tree;
}

bool IsHitTestableControlType(CONTROLTYPEID ct) {
  switch (ct) {
    case UIA_ButtonControlTypeId:
    case UIA_CheckBoxControlTypeId:
    case UIA_HyperlinkControlTypeId:
    case UIA_ListItemControlTypeId:
    case UIA_MenuItemControlTypeId:
    case UIA_RadioButtonControlTypeId:
    case UIA_TabItemControlTypeId:
    case UIA_TreeItemControlTypeId:
    case UIA_SplitButtonControlTypeId:
      return true;
    default:
      return false;
  }
}

bool ElementSupportsExpandOrInvoke(IUIAutomationElement* el) {
  if (!el) return false;
  // 回官方（台账 116 第六块，win 规格 §17.7.1 第 8 条）：官方对 0x2710（Invoke）与 0x2715（ExpandCollapse）各调一次
  // GetCurrentPattern（元素虚表下标 16，0x18002f4f4、0x18002f52a），先 Invoke 后 ExpandCollapse；返回码非负且指针
  // 非空才算支持，探测到的指针随即 Release（0x18002f50b、0x18002f541）。原先是 GetCurrentPatternAs（下标 14，
  // 多查一次接口），顺序也相反。
  IUnknown* pattern = nullptr;
  if (SUCCEEDED(el->GetCurrentPattern(UIA_InvokePatternId, &pattern)) && pattern) {
    pattern->Release();
    return true;
  }
  pattern = nullptr;
  if (SUCCEEDED(el->GetCurrentPattern(UIA_ExpandCollapsePatternId, &pattern)) && pattern) {
    pattern->Release();
    return true;
  }
  return false;
}

bool HitContainsPoint(IUIAutomationElement* el, POINT pt, int64_t* out_area) {
  if (!el) return false;
  CONTROLTYPEID ct = UIA_CustomControlTypeId;
  if (FAILED(el->get_CurrentControlType(&ct)) || !IsHitTestableControlType(ct)) return false;

  RECT rect{};
  if (FAILED(el->get_CurrentBoundingRectangle(&rect))) return false;
  // 回官方（台账 116 第六块，win 规格 §17.7.1 第 8 条）：官方是闭区间——x < left、x > right、y < top、y > bottom
  // 才否（0x18002f4a6–0x18002f4cc），也没有「宽或高 <= 0 就否」这一步。原先是半开区间（x >= right、y >= bottom
  // 也否），并且先按宽高判否。面积由回退循环按 (right - left) * (bottom - top) 算（0x18002fc35–0x18002fc4a），
  // 宽或高为 0 时面积就是 0，照样参与「取最小」。
  if (pt.x < rect.left || pt.x > rect.right || pt.y < rect.top || pt.y > rect.bottom) {
    return false;
  }
  if (!ElementSupportsExpandOrInvoke(el)) return false;
  const int64_t w = static_cast<int64_t>(rect.right) - rect.left;
  const int64_t h = static_cast<int64_t>(rect.bottom) - rect.top;
  if (out_area) *out_area = w * h;
  return true;
}

// 官方 0x18000b8f0：验证 UIA 菜单后代确实归属 hwnd 子树（RuntimeId 重查 + CompareElements）。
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

// 官方 0x180014ad0：UIA 菜单窗口探测（仅放行 Menu/MenuBar，或 Pane/Group 下存在同矩形的
// Menu/MenuBar 后代且经 RuntimeId + CompareElements 确认归属 hwnd 子树；绝不放行 Window，
// 防止记事本等带 MenuBar 的经典顶层主窗口被误判为菜单窗）。
bool IsUiaMenuRoot(IUIAutomation* uia, HWND hwnd, IUIAutomationElement* root_el) {
  if (!uia || !hwnd || !root_el) return false;
  CONTROLTYPEID ct = UIA_CustomControlTypeId;
  if (FAILED(root_el->get_CurrentControlType(&ct))) return false;
  if (ct == UIA_MenuControlTypeId || ct == UIA_MenuBarControlTypeId) return true;
  if (ct != UIA_PaneControlTypeId && ct != UIA_GroupControlTypeId) return false;

  VARIANT v_menu{};
  v_menu.vt = VT_I4;
  v_menu.lVal = UIA_MenuControlTypeId;
  VARIANT v_menubar{};
  v_menubar.vt = VT_I4;
  v_menubar.lVal = UIA_MenuBarControlTypeId;

  ComPtr<IUIAutomationCondition> c_menu;
  ComPtr<IUIAutomationCondition> c_menubar;
  ComPtr<IUIAutomationCondition> c_or;
  ComPtr<IUIAutomationElement> found;
  if (FAILED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, v_menu, c_menu.Put())) ||
      !c_menu ||
      FAILED(
          uia->CreatePropertyCondition(UIA_ControlTypePropertyId, v_menubar, c_menubar.Put())) ||
      !c_menubar || FAILED(uia->CreateOrCondition(c_menu.Get(), c_menubar.Get(), c_or.Put())) ||
      !c_or || FAILED(root_el->FindFirst(TreeScope_Descendants, c_or.Get(), found.Put())) ||
      !found) {
    return false;
  }

  RECT root_rect{};
  RECT child_rect{};
  if (FAILED(root_el->get_CurrentBoundingRectangle(&root_rect)) ||
      FAILED(found->get_CurrentBoundingRectangle(&child_rect))) {
    return false;
  }
  if (root_rect.right <= root_rect.left || root_rect.bottom <= root_rect.top) return false;
  if (EqualRect(&root_rect, &child_rect) == FALSE) return false;
  return MenuChildInHwndSubtree(uia, found.Get(), hwnd);
}

// 官方 0x180030160：先走 Win32 GetMenuBarInfo + IsMenu，未命中时走 UIA 菜单根回退。
bool IsMenuWindow(HWND hwnd) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  MENUBARINFO mbi{};
  mbi.cbSize = sizeof(mbi);
  if (GetMenuBarInfo(hwnd, OBJID_CLIENT, 0, &mbi) && mbi.hMenu && IsMenu(mbi.hMenu)) {
    return true;
  }
  const ComPtr<IUIAutomation> uia = AcquireUia();
  if (!uia) return false;
  ComPtr<IUIAutomationElement> root_el;
  if (FAILED(uia->ElementFromHandle(hwnd, root_el.Put())) || !root_el) return false;
  return IsUiaMenuRoot(uia.Get(), hwnd, root_el.Get());
}

// ============================================================================
// RichEdit / Edit SendMessageTimeoutW 直投路径（官方 0x180034410 / 0x180034670 / 0x180034a60）
// ============================================================================

bool ValidateEditTarget(HWND edit_hwnd, DWORD expected_pid) {
  if (!edit_hwnd || expected_pid == 0 || !IsWindow(edit_hwnd)) return false;
  DWORD win_pid = 0;
  if (GetWindowThreadProcessId(edit_hwnd, &win_pid) == 0 || win_pid != expected_pid) return false;
  HWND root = GetAncestor(edit_hwnd, GA_ROOT);
  if (!root || (edit_hwnd != root && !IsChild(root, edit_hwnd))) return false;
  if (!IsWindowVisible(edit_hwnd) || !IsWindowEnabled(edit_hwnd)) return false;

  wchar_t cls[128]{};
  if (GetClassNameW(edit_hwnd, cls, 128) <= 0) return false;
  // 官方 0x180034b38..0x180034b66：大小写无关匹配 Edit / RichEdit 前缀，
  // 覆盖 MsftEdit.dll 注册的全大写类名 "RICHEDIT50W"。
  if (_wcsicmp(cls, L"Edit") != 0 && _wcsnicmp(cls, L"RichEdit", 8) != 0) {
    return false;
  }
  const LONG style = GetWindowLongW(edit_hwnd, GWL_STYLE);
  if ((style & kEditReadOnlyStyle) != 0) return false;
  return IsTargetIntegrityAllowed(win_pid);
}

bool ReadEditTextViaTimeout(HWND edit_hwnd, std::string* out_utf8) {
  if (out_utf8) out_utf8->clear();
  if (!edit_hwnd) return false;

  DWORD_PTR len_res = 0;
  if (!SendMessageTimeoutW(edit_hwnd, WM_GETTEXTLENGTH, 0, 0, SMTO_BLOCK | SMTO_ABORTIFHUNG, 500,
                           &len_res)) {
    return false;
  }
  if (len_res > kMaxTextValueUnits) return false;
  if (len_res == 0) {
    if (out_utf8) out_utf8->clear();
    return true;
  }

  std::wstring buf(static_cast<size_t>(len_res) + 1, L'\0');
  DWORD_PTR copied = 0;
  if (!SendMessageTimeoutW(edit_hwnd, WM_GETTEXT, static_cast<WPARAM>(buf.size()),
                           reinterpret_cast<LPARAM>(buf.data()), SMTO_BLOCK | SMTO_ABORTIFHUNG, 500,
                           &copied)) {
    return false;
  }
  if (copied > len_res) return false;

  DWORD_PTR verify_len = 0;
  if (!SendMessageTimeoutW(edit_hwnd, WM_GETTEXTLENGTH, 0, 0, SMTO_BLOCK | SMTO_ABORTIFHUNG, 500,
                           &verify_len)) {
    return false;
  }
  if (verify_len != copied || verify_len > len_res) return false;

  buf.resize(static_cast<size_t>(copied));
  if (out_utf8) *out_utf8 = Narrow(buf);
  return true;
}

// ============================================================================
// PatternCallWorker 辅助（官方 0x180031240）
// ============================================================================

bool IsSupportedAsyncPattern(const std::string& pattern) {
  return pattern == "invoke" || pattern == "invoke_double" || pattern == "toggle" ||
         pattern == "select" || pattern == "expand" || pattern == "legacy";
}

bool CheckPatternAvailable(IUIAutomationElement* el, const std::string& effective_pattern,
                           bool* out_not_supported) {
  if (out_not_supported) *out_not_supported = false;
  if (!el) return false;

  HRESULT hr = E_FAIL;
  void* raw = nullptr;
  if (effective_pattern == "invoke") {
    hr = el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern), &raw);
  } else if (effective_pattern == "toggle") {
    hr = el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern), &raw);
  } else if (effective_pattern == "select") {
    hr = el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                 __uuidof(IUIAutomationSelectionItemPattern), &raw);
  } else if (effective_pattern == "expand") {
    hr = el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                 __uuidof(IUIAutomationExpandCollapsePattern), &raw);
  } else if (effective_pattern == "legacy") {
    hr = el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                 __uuidof(IUIAutomationLegacyIAccessiblePattern), &raw);
  } else {
    if (out_not_supported) *out_not_supported = true;
    return false;
  }

  if (SUCCEEDED(hr) && raw) {
    static_cast<IUnknown*>(raw)->Release();
    return true;
  }
  if (out_not_supported) {
    *out_not_supported = (hr == kUiaENotSupported || hr == E_NOINTERFACE || SUCCEEDED(hr));
  }
  return false;
}

bool DoSinglePatternCall(IUIAutomationElement* el, const std::string& effective_pattern) {
  if (!el) return false;
  if (effective_pattern == "invoke") {
    IUIAutomationInvokePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      const HRESULT hr = p->Invoke();
      p->Release();
      return SUCCEEDED(hr);
    }
  } else if (effective_pattern == "toggle") {
    IUIAutomationTogglePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      const HRESULT hr = p->Toggle();
      p->Release();
      return SUCCEEDED(hr);
    }
  } else if (effective_pattern == "select") {
    IUIAutomationSelectionItemPattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId,
                                          __uuidof(IUIAutomationSelectionItemPattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      const HRESULT hr = p->Select();
      p->Release();
      return SUCCEEDED(hr);
    }
  } else if (effective_pattern == "expand") {
    IUIAutomationExpandCollapsePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId,
                                          __uuidof(IUIAutomationExpandCollapsePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      const HRESULT hr = p->Expand();
      p->Release();
      return SUCCEEDED(hr);
    }
  } else if (effective_pattern == "legacy") {
    IUIAutomationLegacyIAccessiblePattern* p = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
                                          __uuidof(IUIAutomationLegacyIAccessiblePattern),
                                          reinterpret_cast<void**>(&p))) &&
        p) {
      const HRESULT hr = p->DoDefaultAction();
      p->Release();
      return SUCCEEDED(hr);
    }
  }
  return false;
}

// ============================================================================
// 快捷键和弦归一化（官方 0x1800138d0 / 0x180013d30 / 0x180014510 / 0x1800339b0）
// ============================================================================

std::string NormalizeAccelKeyName(const std::string& raw) {
  std::string compact;
  compact.reserve(raw.size());
  for (char ch : raw) {
    if (ch == ' ' || ch == '-' || ch == '\t') continue;
    if (ch >= 'A' && ch <= 'Z') {
      compact.push_back(static_cast<char>(ch - 'A' + 'a'));
    } else {
      compact.push_back(ch);
    }
  }
  if (compact == "control") return "ctrl";
  if (compact == "windows" || compact == "window" || compact == "meta" || compact == "cmd" ||
      compact == "command") {
    return "win";
  }
  if (compact == "return") return "enter";
  if (compact == "escape") return "esc";
  if (compact == "spacebar") return "space";
  return compact;
}

bool NormalizeAccelChord(const std::string& raw, std::string* out_norm) {
  if (out_norm) out_norm->clear();
  std::vector<std::string> mods;
  std::vector<std::string> keys;

  size_t pos = 0;
  while (pos <= raw.size()) {
    const size_t plus = raw.find('+', pos);
    const std::string part =
        (plus == std::string::npos) ? raw.substr(pos) : raw.substr(pos, plus - pos);
    const std::string token = NormalizeAccelKeyName(TrimAsciiSpaceTab(part));
    if (!token.empty()) {
      if (token == "ctrl" || token == "shift" || token == "alt" || token == "win") {
        mods.push_back(token);
      } else {
        keys.push_back(token);
      }
    }
    if (plus == std::string::npos) break;
    pos = plus + 1;
  }

  if (keys.empty()) return false;
  std::sort(mods.begin(), mods.end());
  mods.erase(std::unique(mods.begin(), mods.end()), mods.end());

  std::string joined;
  for (const auto& m : mods) {
    if (!joined.empty()) joined.push_back('+');
    joined += m;
  }
  for (const auto& k : keys) {
    if (!joined.empty()) joined.push_back('+');
    joined += k;
  }
  if (out_norm) *out_norm = std::move(joined);
  return true;
}

// 官方 0x180014510：AccessKey 含 "(Ctrl+S)" 之类括号和弦时提取括号内部串。
std::string AccessKeyToChord(const std::string& access_key) {
  const size_t open = access_key.rfind('(');
  if (open == std::string::npos) return {};
  const size_t close = access_key.find(')', open + 1);
  if (close == std::string::npos || close <= open + 1) return {};
  const std::string inner = TrimAsciiSpaceTab(access_key.substr(open + 1, close - open - 1));
  if (inner.empty()) return {};

  bool has_mod = false;
  size_t pos = 0;
  while (pos <= inner.size()) {
    const size_t plus = inner.find('+', pos);
    const std::string part =
        (plus == std::string::npos) ? inner.substr(pos) : inner.substr(pos, plus - pos);
    const std::string tok = NormalizeAccelKeyName(TrimAsciiSpaceTab(part));
    if (tok == "ctrl" || tok == "shift" || tok == "alt" || tok == "win") {
      has_mod = true;
      break;
    }
    if (plus == std::string::npos) break;
    pos = plus + 1;
  }
  return has_mod ? inner : std::string();
}

// 官方 0x1800336a1：优先 UIA_AcceleratorKeyPropertyId(30006)，为空时回退 UIA_NamePropertyId(30005)
// 提取括号内和弦（如 "Save (Ctrl+S)"；AccessKey 为 30007 仅存助记符）。
std::string ReadElementAcceleratorKey(IUIAutomationElement* el) {
  if (!el) return {};
  VARIANT v_accel{};
  if (SUCCEEDED(el->GetCurrentPropertyValue(UIA_AcceleratorKeyPropertyId, &v_accel)) &&
      v_accel.vt == VT_BSTR && v_accel.bstrVal) {
    const std::string s = TrimAsciiSpaceTab(Narrow(v_accel.bstrVal));
    VariantClear(&v_accel);
    if (!s.empty()) return s;
  } else {
    VariantClear(&v_accel);
  }

  VARIANT v_name{};
  if (SUCCEEDED(el->GetCurrentPropertyValue(UIA_NamePropertyId, &v_name)) &&
      v_name.vt == VT_BSTR && v_name.bstrVal) {
    const std::string s = AccessKeyToChord(Narrow(v_name.bstrVal));
    VariantClear(&v_name);
    return s;
  }
  VariantClear(&v_name);
  return {};
}

// ============================================================================
// 4000ms 看门狗隔离执行框架与 HitTest 并发闸门（官方 0x1800569a0 / 0x1800c6078）
// ============================================================================

std::mutex g_hit_test_gate_mutex;
bool g_hit_test_in_flight = false;

enum class WatchdogWaitStatus : int {
  kCompleted = 0,
  kBusy = 1,
  kTimeout = 2,
  kSpawnFailed = 3,
};

struct WatchdogStateBase {
  std::mutex mu;
  std::condition_variable cv;
  bool done = false;
  std::atomic<bool> cancelled{false};
};

// 将 UIA 任务投递到独立 detached std::thread（自带 MTA COM + DPI 守卫），
// 外层在 libuv 线程池等待至多 4000ms；超时立即置 cancelled 并返回，绝不阻塞事件循环。
// 状态由 shared_ptr 托管：即使超时后 SafeAsyncWorker 被 Node 析构，残留子线程仍安全持有状态与
// COM 引用，待阻塞调用返回后在 MTA 套间内有序 Release。
template <typename StateT, typename Fn>
WatchdogWaitStatus RunWithUiaWatchdog(const std::shared_ptr<StateT>& state, Fn&& work_fn,
                                      bool use_hit_test_gate) {
  if (use_hit_test_gate) {
    std::lock_guard<std::mutex> gate_lock(g_hit_test_gate_mutex);
    if (g_hit_test_in_flight) return WatchdogWaitStatus::kBusy;
    g_hit_test_in_flight = true;
  }

  auto task_state = state;
  auto fn = std::forward<Fn>(work_fn);
  try {
    std::thread worker_thread(
        [task_state = std::move(task_state), fn = std::move(fn), use_hit_test_gate]() mutable {
          ScopedDpiAwareness dpi_guard;
          // 独立 MTA COM 套间：每个隔离线程自建自拆，遇 RPC_E_CHANGED_MODE 时不调用 CoUninitialize。
          ScopedComInit com(COINIT_MULTITHREADED);
          const bool com_ok = com.Succeeded() || com.Result() == RPC_E_CHANGED_MODE;
          try {
            fn(task_state, com_ok);
          } catch (...) {
            // 吞掉子线程内任何 C++ 异常，防止 detached 线程触发 std::terminate。
          }
          // 先释放业务状态可能持有的 COM 元素指针（确保在 CoUninitialize 之前完成），
          // 再先释放 HitTest 并发闸门、最后置 done=true 并唤醒外层看门狗，
          // 确保外层观察到 done==true 后紧接着发起的串行调用不会读到残留 busy。
          task_state->ReleaseComResources();
          if (use_hit_test_gate) {
            std::lock_guard<std::mutex> gate_lock(g_hit_test_gate_mutex);
            g_hit_test_in_flight = false;
          }
          {
            std::lock_guard<std::mutex> lk(task_state->mu);
            task_state->done = true;
          }
          task_state->cv.notify_all();
        });
    worker_thread.detach();
  } catch (...) {
    if (use_hit_test_gate) {
      std::lock_guard<std::mutex> gate_lock(g_hit_test_gate_mutex);
      g_hit_test_in_flight = false;
    }
    return WatchdogWaitStatus::kSpawnFailed;
  }

  const auto deadline = std::chrono::steady_clock::now() + kUiaWatchdogTimeout;
  std::unique_lock<std::mutex> lk(state->mu);
  if (state->cv.wait_until(lk, deadline, [&] { return state->done; })) {
    return WatchdogWaitStatus::kCompleted;
  }
  state->cancelled.store(true, std::memory_order_release);
  return WatchdogWaitStatus::kTimeout;
}

// ============================================================================
// 1. ElementValueReadWorker（官方 0x1800ad468）
// ============================================================================

struct ElementValueReadState : WatchdogStateBase {
  std::shared_ptr<IUIAutomationElement> element;
  bool read_ok = false;
  std::string value;

  void ReleaseComResources() { element.reset(); }
};

class ElementValueReadWorker final : public SafeAsyncWorker {
 public:
  ElementValueReadWorker(Napi::Env env, Napi::Promise::Deferred deferred,
                         std::shared_ptr<IUIAutomationElement> element)
      : SafeAsyncWorker(env, "ElementValueReadWorker"),
        deferred_(deferred),
        element_(std::move(element)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    auto state = std::make_shared<ElementValueReadState>();
    state->element = std::move(element_);

    const WatchdogWaitStatus ws = RunWithUiaWatchdog(
        state,
        [](const std::shared_ptr<ElementValueReadState>& st, bool com_ok) {
          if (!com_ok || !st->element) return;
          ComPtr<IUIAutomation> uia;
          if (!CreateThreadLocalUia(&uia)) return;
          st->read_ok = ReadElementValueForAsync(st->element.get(), &st->value);
        },
        false);

    if (ws == WatchdogWaitStatus::kCompleted) {
      completed_ = true;
      read_ok_ = state->read_ok;
      value_ = std::move(state->value);
    } else {
      completed_ = false;
      read_ok_ = false;
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    const bool ok = completed_ && read_ok_;
    obj.Set("ok", Napi::Boolean::New(env, ok));
    obj.Set("value", ok ? Napi::Value(Napi::String::New(env, value_)) : env.Null());
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(MakeValueReadFailObject(Env()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<IUIAutomationElement> element_;
  bool completed_ = false;
  bool read_ok_ = false;
  std::string value_;
};

// ============================================================================
// 2. SetValueReadbackWorker（官方 0x1800ad480）
// ============================================================================

struct SetValueReadbackState : WatchdogStateBase {
  std::shared_ptr<IUIAutomationElement> element;
  HWND host_hwnd = nullptr;
  std::string input_value;

  bool write_ok = false;
  std::string path = "ax";
  bool focus_unchanged = true;
  bool attempted = false;
  bool has_before = false;
  std::string before;
  bool has_after = false;
  std::string after;

  void ReleaseComResources() { element.reset(); }
};

void TryPostMessageEditWrite(IUIAutomationElement* el, SetValueReadbackState* st) {
  if (!el || !st) return;
  UIA_HWND nh = nullptr;
  if (FAILED(el->get_CurrentNativeWindowHandle(&nh)) || !nh) return;
  int el_pid = 0;
  if (FAILED(el->get_CurrentProcessId(&el_pid)) || el_pid <= 0) return;
  CONTROLTYPEID ct = UIA_CustomControlTypeId;
  if (FAILED(el->get_CurrentControlType(&ct)) || ct != UIA_EditControlTypeId) return;

  HWND edit_hwnd = static_cast<HWND>(nh);
  const DWORD expected_pid = static_cast<DWORD>(el_pid);
  if (!ValidateEditTarget(edit_hwnd, expected_pid)) return;

  std::string before_pm;
  if (ReadEditTextViaTimeout(edit_hwnd, &before_pm)) {
    st->before = std::move(before_pm);
    st->has_before = true;
  }

  HWND fg_before = GetForegroundWindow();
  DWORD fg_tid = fg_before ? GetWindowThreadProcessId(fg_before, nullptr) : 0;
  GUITHREADINFO gti_before{};
  gti_before.cbSize = sizeof(gti_before);
  if (fg_tid == 0 || !GetGUIThreadInfo(fg_tid, &gti_before)) return;

  if (!ValidateEditTarget(edit_hwnd, expected_pid)) return;
  if (st->cancelled.load(std::memory_order_acquire)) return;

  const std::wstring wide = Widen(st->input_value);
  if (wide.size() > kMaxTextValueUnits) return;

  st->path = "post_message";
  st->attempted = true;
  DWORD_PTR sm_res = 0;
  const BOOL sent =
      SendMessageTimeoutW(edit_hwnd, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(wide.c_str()),
                          SMTO_BLOCK | SMTO_ABORTIFHUNG, 500, &sm_res);
  st->write_ok = (sent != FALSE && sm_res != 0);

  if (ValidateEditTarget(edit_hwnd, expected_pid)) {
    std::string after_pm;
    if (ReadEditTextViaTimeout(edit_hwnd, &after_pm)) {
      st->after = std::move(after_pm);
      st->has_after = true;
    }
  }

  HWND fg_after = GetForegroundWindow();
  GUITHREADINFO gti_after{};
  gti_after.cbSize = sizeof(gti_after);
  DWORD fg_after_tid = fg_after ? GetWindowThreadProcessId(fg_after, nullptr) : 0;
  st->focus_unchanged = (fg_after == fg_before) && fg_after != nullptr && fg_after_tid != 0 &&
                        GetGUIThreadInfo(fg_after_tid, &gti_after) != FALSE &&
                        gti_after.hwndFocus == gti_before.hwndFocus &&
                        gti_after.hwndActive == gti_before.hwndActive;
}

class SetValueReadbackWorker final : public SafeAsyncWorker {
 public:
  SetValueReadbackWorker(Napi::Env env, Napi::Promise::Deferred deferred,
                         std::shared_ptr<IUIAutomationElement> element, HWND host_hwnd,
                         std::string value_utf8)
      : SafeAsyncWorker(env, "SetValueReadbackWorker"),
        deferred_(deferred),
        element_(std::move(element)),
        host_hwnd_(host_hwnd),
        value_utf8_(std::move(value_utf8)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    auto state = std::make_shared<SetValueReadbackState>();
    state->element = std::move(element_);
    state->host_hwnd = host_hwnd_;
    state->input_value = std::move(value_utf8_);

    const WatchdogWaitStatus ws = RunWithUiaWatchdog(
        state,
        [](const std::shared_ptr<SetValueReadbackState>& st, bool com_ok) {
          if (!com_ok || !st->element) return;
          ComPtr<IUIAutomation> uia;
          if (!CreateThreadLocalUia(&uia)) return;

          st->has_before = ReadElementValueForAsync(st->element.get(), &st->before);
          if (st->cancelled.load(std::memory_order_acquire)) return;

          // 官方 0x180034d15..0x180034d42：优先使用调用方传入的非空 host_hwnd（保证 UWP
          // ApplicationFrameWindow 等宿主根窗护盾不被子原生句柄架空）；仅 host_hwnd==0 时回退 FindNativeHwnd。
          HWND root_hwnd = nullptr;
          if (st->host_hwnd) {
            root_hwnd = IsWindow(st->host_hwnd) ? GetAncestor(st->host_hwnd, GA_ROOT) : st->host_hwnd;
            if (!root_hwnd) root_hwnd = st->host_hwnd;
          } else {
            HWND native_hwnd = FindNativeHwnd(uia.Get(), st->element.get());
            root_hwnd = native_hwnd ? GetAncestor(native_hwnd, GA_ROOT) : nullptr;
          }

          ScopedBackgroundFocusShield shield(root_hwnd);

          bool pattern_unsupported = false;
          bool attempted = false;
          const bool ok =
              WriteElementValue(st->element.get(), st->input_value, &pattern_unsupported, &attempted);
          st->write_ok = ok;
          st->attempted = attempted;

          if (pattern_unsupported) {
            TryPostMessageEditWrite(st->element.get(), st.get());
          } else if (!st->cancelled.load(std::memory_order_acquire)) {
            st->has_after = ReadElementValueForAsync(st->element.get(), &st->after);
          }
        },
        false);

    if (ws == WatchdogWaitStatus::kCompleted) {
      completed_ = true;
      write_ok_ = state->write_ok;
      path_ = std::move(state->path);
      focus_unchanged_ = state->focus_unchanged;
      attempted_ = state->attempted;
      has_before_ = state->has_before;
      before_ = std::move(state->before);
      has_after_ = state->has_after;
      after_ = std::move(state->after);
    } else {
      completed_ = false;
      write_ok_ = false;
      focus_unchanged_ = false;
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, completed_));
    obj.Set("writeOk", Napi::Boolean::New(env, completed_ && write_ok_));
    obj.Set("path", Napi::String::New(env, path_));
    obj.Set("focus_unchanged", Napi::Boolean::New(env, completed_ && focus_unchanged_));
    const char* dispatch_status = "possibly_sent";
    if (completed_) {
      if (!attempted_) {
        dispatch_status = "not_sent";
      } else {
        dispatch_status = write_ok_ ? "sent" : "possibly_sent";
      }
    }
    obj.Set("dispatch_status", Napi::String::New(env, dispatch_status));
    obj.Set("before", (completed_ && has_before_) ? Napi::Value(Napi::String::New(env, before_))
                                                  : env.Null());
    obj.Set("after",
            (completed_ && has_after_) ? Napi::Value(Napi::String::New(env, after_)) : env.Null());
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(MakeSetValueFailObject(Env()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<IUIAutomationElement> element_;
  HWND host_hwnd_ = nullptr;
  std::string value_utf8_;

  bool completed_ = false;
  bool write_ok_ = false;
  std::string path_ = "ax";
  bool focus_unchanged_ = false;
  bool attempted_ = false;
  bool has_before_ = false;
  std::string before_;
  bool has_after_ = false;
  std::string after_;
};

// 两个 UIA 工作类成功之后的回放分派（回官方：台账 116 第六块，win 规格 §17.7.1 第 5 条）。
// 命中测试线程体 0x18002ff11–0x18002ff75：会话串非空 → 0x18005fd70(x, y, pid, hwnd, 串)；否则 hwnd 非零 →
// 0x18005f8e0(x, y, pid, hwnd, 1)；否则 pid 非零 → 0x18005f8e0(x, y, pid, 0, 0)；否则 0x18005f640(x, y)。
// elementPatternCall 线程体 0x1800316cd–0x180031719 没有「hwnd 非零」那一支（has_window 传 false）。
// 类型 3 命令里的 hwnd 与两个布尔位在叠加层线程里没有读者（官方 0x18005e13c–0x18005e18c 只取 pid），所以前三支
// 都经 ReplayWorkerAction，靠会话串是否为空区分 0x18005fd70 与 0x18005f8e0；门控（官方 0x18002feff、
// 0x1800316bb）在实现方里。返回值官方不检测，这里也没有返回值。
void ReplayAfterWorkerSuccess(double x, double y, int32_t pid, bool has_window,
                              const char* session_utf8) {
  if (session_utf8 && session_utf8[0] != '\0') {
    ReplayWorkerAction(x, y, pid, session_utf8);
  } else if (has_window || pid != 0) {
    ReplayWorkerAction(x, y, pid, nullptr);
  } else {
    ReplayWorkerTrackedMoveRipple(x, y);
  }
}

// ============================================================================
// 3. PatternCallWorker（官方 0x1800ad3f0）
// ============================================================================

struct PatternCallState : WatchdogStateBase {
  std::shared_ptr<IUIAutomationElement> element;
  HWND host_hwnd = nullptr;
  std::string pattern;
  std::string session;  // 入口取的请求会话串（官方 0x180036582，拷进状态；空串表示没有）
  UiaInvokeCode code = UiaInvokeCode::kUnavailable;
  bool pattern_absent = false;

  void ReleaseComResources() { element.reset(); }
};

class PatternCallWorker final : public SafeAsyncWorker {
 public:
  PatternCallWorker(Napi::Env env, Napi::Promise::Deferred deferred,
                    std::shared_ptr<IUIAutomationElement> element, HWND host_hwnd,
                    std::string pattern, std::string session)
      : SafeAsyncWorker(env, "PatternCallWorker"),
        deferred_(deferred),
        element_(std::move(element)),
        host_hwnd_(host_hwnd),
        pattern_(std::move(pattern)),
        session_(std::move(session)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    auto state = std::make_shared<PatternCallState>();
    state->element = std::move(element_);
    state->host_hwnd = host_hwnd_;
    state->pattern = std::move(pattern_);
    state->session = std::move(session_);

    const WatchdogWaitStatus ws = RunWithUiaWatchdog(
        state,
        [](const std::shared_ptr<PatternCallState>& st, bool com_ok) {
          st->code = UiaInvokeCode::kUnavailable;
          st->pattern_absent = false;
          if (!com_ok || !st->element) return;

          ComPtr<IUIAutomation> uia;
          if (!CreateThreadLocalUia(&uia)) return;

          // 官方 0x180031330..0x18003136a：优先使用调用方传入的非空 host_hwnd（存活窗口经 GA_ROOT
          // 归一化，假/已销毁句柄保留原值令下方 !IsWindow 立即返回 unavailable 且 pattern_absent=false）；
          // 仅 host_hwnd==0 时才回退 FindNativeHwnd，严禁绕过调用方施加的跨窗归属保护。
          HWND root = nullptr;
          if (st->host_hwnd) {
            root = IsWindow(st->host_hwnd) ? GetAncestor(st->host_hwnd, GA_ROOT) : st->host_hwnd;
            if (!root) root = st->host_hwnd;
          } else {
            HWND native_hwnd = FindNativeHwnd(uia.Get(), st->element.get());
            root = native_hwnd ? GetAncestor(native_hwnd, GA_ROOT) : nullptr;
          }
          if (!root || !IsWindow(root)) return;

          DWORD pid = 0;
          if (GetWindowThreadProcessId(root, &pid) == 0 || !IsTargetIntegrityAllowed(pid)) return;
          if (!ElementBelongsToRoot(uia.Get(), st->element.get(), root)) return;

          const bool is_double = (st->pattern == "invoke_double");
          if (is_double && !IsUwpOrWinUi3Window(root)) {
            st->pattern_absent = true;
            st->code = UiaInvokeCode::kMiss;
            return;
          }

          const std::string effective = is_double ? std::string("invoke") : st->pattern;
          bool not_supported = false;
          if (!CheckPatternAvailable(st->element.get(), effective, &not_supported)) {
            if (not_supported) {
              st->pattern_absent = true;
              st->code = UiaInvokeCode::kMiss;
            } else {
              st->code = UiaInvokeCode::kUnavailable;
            }
            return;
          }

          // 回官方（台账 116 第六块）：护盾把取消标志带进去（官方 0x180031493、0x1800314a7 两个守卫的构造都接收它）。
          ScopedBackgroundFocusShield shield(root, false, true, &st->cancelled);
          const int iterations = is_double ? 2 : 1;
          for (int i = 0; i < iterations; ++i) {
            if (i > 0) {
              // 官方 0x180031240：双次 invoke 间隔 40ms（10ms 步进可取消等待）。
              for (int step = 0; step < 4; ++step) {
                if (st->cancelled.load(std::memory_order_acquire)) return;
                Sleep(10);
              }
            }
            if (st->cancelled.load(std::memory_order_acquire)) return;
            // 官方 0x18003154f..0x180031625：实际派发 Pattern 调用前先置 possibly_sent（调用失败或双次
            // 调用中途取消均保留 possibly_sent，保护防重放语义）；仅全部迭代成功完成后置 invoked。
            // 变更序号官方只由入口蹦床计（见本文件各导出入口），线程体里不记。
            st->code = UiaInvokeCode::kPossiblySent;
            if (!DoSinglePatternCall(st->element.get(), effective)) {
              return;
            }
          }
          st->code = UiaInvokeCode::kInvoked;
          // 回官方（台账 116 第六块，win 规格 §17.7.1 第 5 条）：官方在全部调用成功、守卫还在的时候取元素的包围
          // 矩形（0x18003163e；返回码为负、右不大于左、下不大于上都跳过回放），取 pid（0x180031670；返回码为负
          // 按 0），算中心点（32 位相加之后转 double、乘 0.5，0x180031692–0x1800316b3），回放时没有 hwnd 那一支。
          // 原先这条路径不回放。
          RECT rect{};
          // get_CurrentProcessId 的出参是 int*（与本文件其余调用点相同）；第一版写成 DWORD，虚拟机现编报 C2664。
          int element_pid = 0;
          if (SUCCEEDED(st->element->get_CurrentBoundingRectangle(&rect)) && rect.right > rect.left &&
              rect.bottom > rect.top) {
            if (FAILED(st->element->get_CurrentProcessId(&element_pid))) element_pid = 0;
            const double cx = static_cast<double>(rect.left + rect.right) * 0.5;
            const double cy = static_cast<double>(rect.top + rect.bottom) * 0.5;
            ReplayAfterWorkerSuccess(cx, cy, static_cast<int32_t>(element_pid), false,
                                     st->session.c_str());
          }
        },
        false);

    if (ws == WatchdogWaitStatus::kCompleted) {
      code_ = state->code;
      pattern_absent_ = state->pattern_absent;
    } else if (ws == WatchdogWaitStatus::kTimeout) {
      code_ = UiaInvokeCode::kTimeout;
      pattern_absent_ = false;
    } else {
      code_ = UiaInvokeCode::kUnavailable;
      pattern_absent_ = false;
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, code_ == UiaInvokeCode::kInvoked));
    obj.Set("result", Napi::String::New(env, UiaInvokeCodeName(code_)));
    obj.Set("pattern_absent", Napi::Boolean::New(env, pattern_absent_));
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(MakeUnavailableObject(Env()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<IUIAutomationElement> element_;
  HWND host_hwnd_ = nullptr;
  std::string pattern_;
  std::string session_;
  UiaInvokeCode code_ = UiaInvokeCode::kUnavailable;
  bool pattern_absent_ = false;
};

// ============================================================================
// 4. HitTestInvokeWorker（官方 0x1800ad378，带全局并发闸门 → busy）
// ============================================================================

struct HitTestInvokeState : WatchdogStateBase {
  HWND target_hwnd = nullptr;
  DWORD target_pid = 0;
  double x = 0.0;
  double y = 0.0;
  bool is_menu = false;
  std::string session;  // 入口取的请求会话串（官方拷进状态 +0x48；空串表示没有）
  UiaInvokeCode code = UiaInvokeCode::kUnavailable;

  void ReleaseComResources() {}
};

// 构建 9 类可点击控件类型的「或」条件，供子树命中扫描回退使用（每一遍扫描现建现放）。
// 回官方（台账 116 第二块）：官方 0x18002fa12–0x18002fadf 的写法——9 个 CreatePropertyCondition 逐个建，
// 建成功的收进数组并 SafeArrayPutElement 进 SafeArrayCreateVector(VT_UNKNOWN, 0, 个数) 造的数组，
// 9 个全部建成功、全部放进去才 CreateOrConditionFromArray；数组随后 SafeArrayDestroy（0x18002fcb0）。
// 原先用 std::vector 攒指针再 CreateOrConditionFromNativeArray，不经 SAFEARRAY，导入表里也就没有
// SafeArrayCreateVector／SafeArrayPutElement。9 个类型的值与顺序同官方（前 8 个在 0x1800aff30，第 9 个是 50024）。
bool BuildHitTestControlTypeOrCondition(IUIAutomation* uia,
                                        ComPtr<IUIAutomationCondition>* out_or) {
  static constexpr CONTROLTYPEID kTypes[] = {
      UIA_ButtonControlTypeId,      UIA_MenuItemControlTypeId, UIA_HyperlinkControlTypeId,
      UIA_TabItemControlTypeId,     UIA_ListItemControlTypeId, UIA_CheckBoxControlTypeId,
      UIA_RadioButtonControlTypeId, UIA_SplitButtonControlTypeId, UIA_TreeItemControlTypeId,
  };
  constexpr int kCount = static_cast<int>(std::size(kTypes));

  // 条件对象建出来就带着引用计数，出作用域由 ComPtr 逐个 Release。
  ComPtr<IUIAutomationCondition> conditions[kCount] = {};
  int built = 0;
  for (int i = 0; i < kCount; ++i) {
    VARIANT v{};
    v.vt = VT_I4;
    v.lVal = kTypes[i];
    ComPtr<IUIAutomationCondition> c;
    if (FAILED(uia->CreatePropertyCondition(UIA_ControlTypePropertyId, v, c.Put())) || !c) break;
    conditions[built++] = std::move(c);
  }
  if (built != kCount) return false;

  SAFEARRAY* array = SafeArrayCreateVector(VT_UNKNOWN, 0, built);
  if (!array) return false;
  bool all_put = true;
  // 第三个实参是接口指针本身、不取地址：oleaut32 文档写明 VT_DISPATCH／VT_UNKNOWN／VT_BSTR 本身就是指针、
  // 不再多一层间接；官方 0x18002fa80 也是把槽里的指针值直接装进 r8 再调用（0x18002fa90）。
  for (LONG i = 0; i < built; ++i) {
    IUIAutomationCondition* raw = conditions[i].Get();
    if (FAILED(SafeArrayPutElement(array, &i, raw))) {
      all_put = false;
      break;
    }
  }
  bool ok = false;
  if (all_put) {
    ok = SUCCEEDED(uia->CreateOrConditionFromArray(array, out_or->Put())) &&
         static_cast<bool>(*out_or);
  }
  SafeArrayDestroy(array);
  return ok;
}

class HitTestInvokeWorker final : public SafeAsyncWorker {
 public:
  HitTestInvokeWorker(Napi::Env env, Napi::Promise::Deferred deferred, HWND target_hwnd,
                      DWORD target_pid, double x, double y, bool is_menu, std::string session)
      : SafeAsyncWorker(env, "HitTestInvokeWorker"),
        deferred_(deferred),
        target_hwnd_(target_hwnd),
        target_pid_(target_pid),
        x_(x),
        y_(y),
        is_menu_(is_menu),
        session_(std::move(session)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    auto state = std::make_shared<HitTestInvokeState>();
    state->target_hwnd = target_hwnd_;
    state->target_pid = target_pid_;
    state->x = x_;
    state->y = y_;
    state->is_menu = is_menu_;
    state->session = session_;

    const WatchdogWaitStatus ws = RunWithUiaWatchdog(
        state,
        [](const std::shared_ptr<HitTestInvokeState>& st, bool com_ok) {
          st->code = UiaInvokeCode::kUnavailable;
          if (!com_ok) return;
          if (!std::isfinite(st->x) || !std::isfinite(st->y) ||
              st->x < static_cast<double>(LONG_MIN) || st->x > static_cast<double>(LONG_MAX) ||
              st->y < static_cast<double>(LONG_MIN) || st->y > static_cast<double>(LONG_MAX)) {
            return;
          }
          const POINT pt{static_cast<LONG>(st->x), static_cast<LONG>(st->y)};

          ComPtr<IUIAutomation> uia;
          if (!CreateThreadLocalUia(&uia)) return;

          // 菜单窗路径：WindowFromPoint 归属校验未过直接 miss（绝不误击背后桌面/回收站）。
          if (st->is_menu) {
            HWND wfp = WindowFromPoint(pt);
            if (!wfp || GetAncestor(wfp, GA_ROOT) != st->target_hwnd) {
              st->code = UiaInvokeCode::kMiss;
              return;
            }
          }

          ComPtr<IUIAutomationElement> candidate;
          {
            ComPtr<IUIAutomationElement> pt_el;
            if (SUCCEEDED(uia->ElementFromPoint(pt, pt_el.Put())) && pt_el) {
              int64_t area = 0;
              if (ElementBelongsToRoot(uia.Get(), pt_el.Get(), st->target_hwnd) &&
                  HitContainsPoint(pt_el.Get(), pt, &area)) {
                candidate = std::move(pt_el);
              }
            }
          }

          // ElementFromPoint 未命中本窗合法控件时，回退至目标窗子树扫描（官方 0x18002fb32 两遍：
          // pass 0 筛 UIA_IsInvokePatternAvailablePropertyId(30031)==TRUE，
          // pass 1 筛 UIA_IsExpandCollapsePatternAvailablePropertyId(30028)==TRUE），
          // 取面积最小且包含 pt 的合法控件。
          if (!candidate) {
            ComPtr<IUIAutomationElement> root_el;
            if (FAILED(uia->ElementFromHandle(st->target_hwnd, root_el.Put())) || !root_el) {
              st->code = UiaInvokeCode::kUnavailable;
              return;
            }
            // 回官方（台账 116 第二块）：官方 0x18002f9a0–0x18002fd07 每一遍扫描都现建「9 类控件类型」的「或」条件、
            // 用完即放（两遍各建一次）；原先建在循环之外两遍共用。
            // 回官方（台账 116 第六块，win 规格 §17.7.1 第 7 条）：官方的线程体对取消标志只读一次——候选确定之后、
            // 复核之前（0x18002fd33）；两遍回退扫描的循环里不读。原先每遍扫描开头与每个候选元素处各多读一次。
            for (int pass = 0; pass < 2 && !candidate; ++pass) {
              ComPtr<IUIAutomationCondition> types_or;
              if (!BuildHitTestControlTypeOrCondition(uia.Get(), &types_or)) continue;
              VARIANT v_true{};
              v_true.vt = VT_BOOL;
              v_true.boolVal = VARIANT_TRUE;
              const PROPERTYID filter_prop =
                  (pass == 0) ? UIA_IsInvokePatternAvailablePropertyId
                              : UIA_IsExpandCollapsePatternAvailablePropertyId;
              ComPtr<IUIAutomationCondition> filter_cond;
              ComPtr<IUIAutomationCondition> and_cond;
              ComPtr<IUIAutomationElementArray> arr;
              if (FAILED(uia->CreatePropertyCondition(filter_prop, v_true, filter_cond.Put())) ||
                  !filter_cond ||
                  FAILED(uia->CreateAndCondition(types_or.Get(), filter_cond.Get(),
                                                 and_cond.Put())) ||
                  !and_cond ||
                  FAILED(root_el->FindAll(TreeScope_Subtree, and_cond.Get(), arr.Put())) ||
                  !arr) {
                continue;
              }
              int count = 0;
              if (FAILED(arr->get_Length(&count)) || count <= 0) continue;
              int64_t best_area = (std::numeric_limits<int64_t>::max)();
              for (int i = 0; i < count; ++i) {
                ComPtr<IUIAutomationElement> item;
                if (FAILED(arr->GetElement(i, item.Put())) || !item) continue;
                int64_t area = 0;
                if (HitContainsPoint(item.Get(), pt, &area) && area < best_area) {
                  best_area = area;
                  candidate = std::move(item);
                }
              }
            }
          }

          if (!candidate) {
            st->code = UiaInvokeCode::kMiss;
            return;
          }

          // Invoke 前再次校验取消态、目标窗存活、PID 一致与进程完整性级别（双保险防漂移误击）。
          if (st->cancelled.load(std::memory_order_acquire)) return;
          if (!st->target_hwnd || !IsWindow(st->target_hwnd)) return;
          DWORD cur_pid = 0;
          if (GetWindowThreadProcessId(st->target_hwnd, &cur_pid) == 0 ||
              cur_pid != st->target_pid || !IsTargetIntegrityAllowed(st->target_pid)) {
            return;
          }

          // 回官方（台账 116 第六块）：护盾把取消标志带进去（官方 0x18002fe2f、0x18002fe4e 两个守卫的构造都接收
          // 它）；两层都挂（官方守卫 B 的第 3 参是 0，只在 UWP／WinUI3／Chromium 顶层窗上生效，与本类的缺省一致）。
          ScopedBackgroundFocusShield shield(st->is_menu ? nullptr : st->target_hwnd, false, true,
                                             &st->cancelled);

          // 官方 0x18002fe54–0x18002fed2：优先 ExpandCollapsePattern::Expand，缺失再退 InvokePattern::Invoke。
          // 回官方（台账 116 第六块，win 规格 §17.7.1 第 9 条）：两次取模式都用 GetCurrentPattern（元素虚表下标 16，
          // 0x18002fe69、0x18002fead），拿到裸指针后直接按模式自己的虚表第 3 项调用（Expand 与 Invoke 都是下标 3，
          // 0x18002fe80），调完 Release。原先用 GetCurrentPatternAs（下标 14）多做一次接口查询。
          bool invoked_ok = false;
          IUnknown* pattern = nullptr;
          if (SUCCEEDED(candidate->GetCurrentPattern(UIA_ExpandCollapsePatternId, &pattern)) && pattern) {
            auto* ep = static_cast<IUIAutomationExpandCollapsePattern*>(static_cast<void*>(pattern));
            invoked_ok = SUCCEEDED(ep->Expand());
            pattern->Release();
          } else {
            pattern = nullptr;
            if (SUCCEEDED(candidate->GetCurrentPattern(UIA_InvokePatternId, &pattern)) && pattern) {
              auto* ip = static_cast<IUIAutomationInvokePattern*>(static_cast<void*>(pattern));
              invoked_ok = SUCCEEDED(ip->Invoke());
              pattern->Release();
            }
          }
          candidate.Reset();  // 官方 0x18002fec9：先放掉元素，再记结果码、回放
          st->code = invoked_ok ? UiaInvokeCode::kInvoked : UiaInvokeCode::kPossiblySent;
          // 回官方（台账 116 第六块，win 规格 §17.7.1 第 5 条）：官方在模式调用成功、两个守卫还在的时候回放落点
          // （0x18002feff–0x18002ff75），返回值不检测；原先这条路径不回放。
          if (invoked_ok) {
            ReplayAfterWorkerSuccess(st->x, st->y, static_cast<int32_t>(st->target_pid),
                                     st->target_hwnd != nullptr, st->session.c_str());
          }
        },
        true);

    if (ws == WatchdogWaitStatus::kCompleted) {
      code_ = state->code;
    } else if (ws == WatchdogWaitStatus::kBusy) {
      code_ = UiaInvokeCode::kBusy;
    } else if (ws == WatchdogWaitStatus::kTimeout) {
      code_ = UiaInvokeCode::kTimeout;
    } else {
      code_ = UiaInvokeCode::kUnavailable;
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, code_ == UiaInvokeCode::kInvoked));
    obj.Set("result", Napi::String::New(env, UiaInvokeCodeName(code_)));
    obj.Set("pattern_absent", Napi::Boolean::New(env, false));
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(MakeUnavailableObject(Env()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  HWND target_hwnd_ = nullptr;
  DWORD target_pid_ = 0;
  double x_ = 0.0;
  double y_ = 0.0;
  bool is_menu_ = false;
  std::string session_;
  UiaInvokeCode code_ = UiaInvokeCode::kUnavailable;
};

// ============================================================================
// 5. AccelInvokeWorker（官方 0x1800ad418）
// ============================================================================

struct AccelInvokeState : WatchdogStateBase {
  HWND target_hwnd = nullptr;
  DWORD target_pid = 0;
  std::string chord;
  UiaInvokeCode code = UiaInvokeCode::kUnavailable;
  bool pattern_absent = false;

  void ReleaseComResources() {}
};

class AccelInvokeWorker final : public SafeAsyncWorker {
 public:
  AccelInvokeWorker(Napi::Env env, Napi::Promise::Deferred deferred, HWND target_hwnd,
                    DWORD target_pid, std::string chord)
      : SafeAsyncWorker(env, "AccelInvokeWorker"),
        deferred_(deferred),
        target_hwnd_(target_hwnd),
        target_pid_(target_pid),
        chord_(std::move(chord)) {}

 protected:
  void ExecuteImpl() override {
    ScopedDpiAwareness dpi_guard;
    auto state = std::make_shared<AccelInvokeState>();
    state->target_hwnd = target_hwnd_;
    state->target_pid = target_pid_;
    state->chord = std::move(chord_);

    const WatchdogWaitStatus ws = RunWithUiaWatchdog(
        state,
        [](const std::shared_ptr<AccelInvokeState>& st, bool com_ok) {
          st->code = UiaInvokeCode::kUnavailable;
          st->pattern_absent = false;
          if (!com_ok || !st->target_hwnd || !IsWindow(st->target_hwnd)) return;
          DWORD cur_pid = 0;
          if (GetWindowThreadProcessId(st->target_hwnd, &cur_pid) == 0 ||
              cur_pid != st->target_pid) {
            return;
          }

          std::string target_norm;
          if (!NormalizeAccelChord(st->chord, &target_norm)) return;

          if (!IsTargetIntegrityAllowed(st->target_pid)) return;

          ComPtr<IUIAutomation> uia;
          if (!CreateThreadLocalUia(&uia)) return;

          ComPtr<IUIAutomationElement> root_el;
          if (FAILED(uia->ElementFromHandle(st->target_hwnd, root_el.Put())) || !root_el) return;

          ComPtr<IUIAutomationCondition> true_cond;
          if (FAILED(uia->CreateTrueCondition(true_cond.Put())) || !true_cond) return;

          ComPtr<IUIAutomationElementArray> arr;
          if (FAILED(root_el->FindAll(TreeScope_Subtree, true_cond.Get(), arr.Put())) || !arr) {
            return;
          }

          int count = 0;
          if (FAILED(arr->get_Length(&count))) return;

          for (int i = 0; i < count; ++i) {
            if (st->cancelled.load(std::memory_order_acquire)) return;
            ComPtr<IUIAutomationElement> item;
            if (FAILED(arr->GetElement(i, item.Put())) || !item) continue;

            const std::string raw_accel = ReadElementAcceleratorKey(item.Get());
            if (raw_accel.empty()) continue;
            std::string item_norm;
            if (!NormalizeAccelChord(raw_accel, &item_norm) || item_norm != target_norm) continue;

            ScopedBackgroundFocusShield shield(st->target_hwnd);

            bool invoked_ok = false;
            IUIAutomationInvokePattern* ip = nullptr;
            if (SUCCEEDED(item->GetCurrentPatternAs(UIA_InvokePatternId,
                                                    __uuidof(IUIAutomationInvokePattern),
                                                    reinterpret_cast<void**>(&ip))) &&
                ip) {
              invoked_ok = SUCCEEDED(ip->Invoke());
              ip->Release();
            } else {
              IUIAutomationTogglePattern* tp = nullptr;
              if (SUCCEEDED(item->GetCurrentPatternAs(UIA_TogglePatternId,
                                                      __uuidof(IUIAutomationTogglePattern),
                                                      reinterpret_cast<void**>(&tp))) &&
                  tp) {
                invoked_ok = SUCCEEDED(tp->Toggle());
                tp->Release();
              }
            }
            st->code = invoked_ok ? UiaInvokeCode::kInvoked : UiaInvokeCode::kPossiblySent;
            return;
          }

          st->code = UiaInvokeCode::kMiss;
        },
        false);

    if (ws == WatchdogWaitStatus::kCompleted) {
      code_ = state->code;
      pattern_absent_ = state->pattern_absent;
    } else if (ws == WatchdogWaitStatus::kTimeout) {
      code_ = UiaInvokeCode::kTimeout;
      pattern_absent_ = false;
    } else {
      code_ = UiaInvokeCode::kUnavailable;
      pattern_absent_ = false;
    }
  }

  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, code_ == UiaInvokeCode::kInvoked));
    obj.Set("result", Napi::String::New(env, UiaInvokeCodeName(code_)));
    obj.Set("pattern_absent", Napi::Boolean::New(env, pattern_absent_));
    deferred_.Resolve(obj);
  }

  void OnError(const Napi::Error&) override {
    deferred_.Resolve(MakeUnavailableObject(Env()));
  }

 private:
  Napi::Promise::Deferred deferred_;
  HWND target_hwnd_ = nullptr;
  DWORD target_pid_ = 0;
  std::string chord_;
  UiaInvokeCode code_ = UiaInvokeCode::kUnavailable;
  bool pattern_absent_ = false;
};

}  // namespace

Napi::Value ElementValueReadAsync(const Napi::CallbackInfo& info) {
  // 官方 0x18003a7a0：门禁未就绪 → null；类型错 → TypeError；
  // 零句柄/lossy BigInt/非法 hostWindowId → 同步返回普通对象 {ok:false, value:null}（非 Promise）；
  // 合法入参 → AddRef 元素后入队 ElementValueReadWorker。
  Napi::Env env = info.Env();
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 2 || !info[0].IsBigInt() || !IsNum(info[1])) {
    return TypeErrorThrow(
        env, "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number");
  }
  bool lossless = false;
  const uint64_t raw = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
  const double host = info[1].As<Napi::Number>().DoubleValue();
  if (!lossless || raw == 0 || !IsValidNonNegHandle64(host)) {
    return MakeValueReadFailObject(env);
  }
  auto* el = reinterpret_cast<IUIAutomationElement*>(static_cast<uintptr_t>(raw));
  auto deferred = Napi::Promise::Deferred::New(env);
  auto* worker = new ElementValueReadWorker(env, deferred, AddRefSharedElement(el));
  worker->Queue();
  return deferred.Promise();
}

Napi::Value SetValueReadbackAsync(const Napi::CallbackInfo& info) {
  // 官方 0x18003b4b0：门禁未就绪 → {ok:false, axError:"api_disabled"}；类型错 → TypeError；
  // 零句柄/lossy BigInt/非法 hostWindowId → 同步返回 4 键普通对象
  // {ok:false, writeOk:false, before:null, after:null}（非 Promise）；
  // 合法入参 → AddRef 元素后入队 SetValueReadbackWorker。
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "setValueReadbackAsync(elementRef, hostWindowId, value) expects a "
                          "bigint, a number, and a string");
  }
  bool lossless = false;
  const uint64_t raw = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
  const double host = info[1].As<Napi::Number>().DoubleValue();
  if (!lossless || raw == 0 || !IsValidNonNegHandle64(host)) {
    return MakeSetValueFailObject(env);
  }
  auto* el = reinterpret_cast<IUIAutomationElement*>(static_cast<uintptr_t>(raw));
  HWND host_hwnd = (host > 0.0) ? reinterpret_cast<HWND>(static_cast<uintptr_t>(
                                      static_cast<uint64_t>(CheckedDoubleToHandle(host))))
                               : nullptr;
  std::string value_utf8 = info[2].As<Napi::String>().Utf8Value();
  auto deferred = Napi::Promise::Deferred::New(env);
  auto* worker =
      new SetValueReadbackWorker(env, deferred, AddRefSharedElement(el), host_hwnd,
                                 std::move(value_utf8));
  worker->Queue();
  return deferred.Promise();
}

Napi::Value ElementPatternCallAsync(const Napi::CallbackInfo& info) {
  // 官方 0x180036020：门禁未就绪 → {ok:false, axError:"api_disabled"}；类型错 → TypeError；
  // 零句柄/lossy BigInt/非法 hostWindowId 或未知 pattern → 同步返回布尔 false；
  // 合法入参 → AddRef 元素后入队 PatternCallWorker。
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return AxErrorResult(env, "api_disabled");
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects "
                          "a bigint, a number, and a pattern string");
  }
  bool lossless = false;
  const uint64_t raw = info[0].As<Napi::BigInt>().Uint64Value(&lossless);
  const double host = info[1].As<Napi::Number>().DoubleValue();
  std::string pattern = info[2].As<Napi::String>().Utf8Value();
  if (!lossless || raw == 0 || !IsValidNonNegHandle64(host) || !IsSupportedAsyncPattern(pattern)) {
    return Napi::Boolean::New(env, false);
  }
  auto* el = reinterpret_cast<IUIAutomationElement*>(static_cast<uintptr_t>(raw));
  HWND host_hwnd = (host > 0.0) ? reinterpret_cast<HWND>(static_cast<uintptr_t>(
                                      static_cast<uint64_t>(CheckedDoubleToHandle(host))))
                               : nullptr;
  // 回官方（台账 116 第六块，win 规格 §17.7.1 第 4 条）：官方在这个入口里、造工作对象之前取一次请求会话串
  // （0x180036582 call 0x18005f010，非空才拷进状态），原先不取。
  const std::string session = GhostGetRequestSession();
  auto deferred = Napi::Promise::Deferred::New(env);
  auto* worker = new PatternCallWorker(env, deferred, AddRefSharedElement(el), host_hwnd,
                                       std::move(pattern), session);
  worker->Queue();
  return deferred.Promise();
}

Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info) {
  // 官方 0x180030160：门禁未就绪 → null；类型错 → TypeError；
  // 非法 windowId（非正、非有限、非整数、超 2^64）或 pid（非正、非有限、非整数；没有上限）→ 同步返回布尔 false；
  // 假 HWND 或 PID 失配（!IsWindow || pid!=actual_pid）→ 同步返回 {ok:false, result:"unavailable"}
  // （根治此前对假句柄直接 ElementFromPoint(10,10)+Invoke 导致双击桌面回收站的 bug）；
  // 通过目标校验后才入队 HitTestInvokeWorker（受全局并发闸门与 4000ms 看门狗保护）。
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3])) {
    return TypeErrorThrow(env, "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers");
  }
  const double wid_d = info[0].As<Napi::Number>().DoubleValue();
  const double pid_d = info[1].As<Napi::Number>().DoubleValue();
  const double x_d = info[2].As<Napi::Number>().DoubleValue();
  const double y_d = info[3].As<Napi::Number>().DoubleValue();
  // 回官方（台账 116 第六块，win 规格 §17.7.1 第 1、2 条）：windowId 的上限是 2^64（0x18003037e），pid 只要
  // 是正整数、没有上限（检查止于 0x1800303c9）；原先两个都按 2^53 判。句柄按官方的 2^63 调整法转换。
  if (!IsValidPosHandle64(wid_d) || !IsValidPosInteger(pid_d)) {
    return Napi::Boolean::New(env, false);
  }
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(
      static_cast<uint64_t>(CheckedDoubleToHandle(wid_d))));
  const DWORD pid = static_cast<DWORD>(static_cast<uint32_t>(DoubleToInt64Trunc(pid_d)));
  // 回官方（同上，第 3 条）：官方在 IsWindow 之前先算 is_menu（0x180030477）、取 x、y，再取请求会话串
  // （0x180030564，非空才带进工作类），之后才 IsWindow（0x180030596）；原先先 IsWindow 后 is_menu，也不取会话串。
  const bool is_menu = IsMenuWindow(hwnd);
  const std::string session = GhostGetRequestSession();
  DWORD actual_pid = 0;
  if (!IsWindow(hwnd) || GetWindowThreadProcessId(hwnd, &actual_pid) == 0 || actual_pid != pid) {
    return MakeUnavailableObject(env);
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  auto* worker = new HitTestInvokeWorker(env, deferred, hwnd, pid, x_d, y_d, is_menu, session);
  worker->Queue();
  return deferred.Promise();
}

Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {
  // 官方 0x180039c50：门禁未就绪 → null；类型错 → TypeError；
  // 非法 windowId/pid 或假 HWND/PID 失配 → 同步返回 {ok:false, result:"unavailable"}（非 Promise）；
  // 合法存活窗口 → 入队 AccelInvokeWorker（遍历子树匹配 UIA_AcceleratorKeyPropertyId(30006)
  // 及 UIA_NamePropertyId(30005) 括号和弦）。
  Napi::Env env = info.Env();
  MarkMutation();  // 变更型导出：官方蹦床 0x180050b70 每次调用 +1（含被门禁返回的调用）
  if (!IsUiaReady()) return env.Null();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {
    return TypeErrorThrow(env,
                          "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string");
  }
  const double wid_d = info[0].As<Napi::Number>().DoubleValue();
  const double pid_d = info[1].As<Napi::Number>().DoubleValue();
  std::string chord = info[2].As<Napi::String>().Utf8Value();
  // 回官方（台账 116 第六、七块，win 规格 §17.7.1／§17.8.1）：windowId 的上限是 2^64（0x180039eac），pid 的上限是
  // UINT32_MAX（0x180039efb 读 0x1800afe00＝4294967295.0）。句柄按官方的 2^63 调整法转换（0x180039f7b）。
  if (!IsValidPosHandle64(wid_d) || !IsValidPosUint32(pid_d)) {
    return MakeUnavailableObject(env);
  }
  HWND hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(
      static_cast<uint64_t>(CheckedDoubleToHandle(wid_d))));
  const DWORD pid = static_cast<DWORD>(static_cast<uint64_t>(pid_d));
  DWORD actual_pid = 0;
  if (!IsWindow(hwnd) || GetWindowThreadProcessId(hwnd, &actual_pid) == 0 || actual_pid != pid) {
    return MakeUnavailableObject(env);
  }
  auto deferred = Napi::Promise::Deferred::New(env);
  auto* worker = new AccelInvokeWorker(env, deferred, hwnd, pid, std::move(chord));
  worker->Queue();
  return deferred.Promise();
}

}  // namespace ax_win
