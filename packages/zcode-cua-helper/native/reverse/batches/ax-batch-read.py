#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""[S+二进制] AX 批量读取面补丁：BuildTreeNode 逐属性读 → 官方批读形态。

官方取证（ax_native.node 0.6.5，2026-11-20）：
- 15 属性批读数组：__DATA_CONST 0xb43b0 指针表（15×CFString）→ 0x3641c __cxa_guard
  懒建 → 0x36478 CFArrayCreate(kCFAllocatorDefault, 表, #0xf, kCFTypeArrayCallBacks)，
  存全局 0xbbe98。定序（指针逐项解引用实证）：
  0 AXRole/1 AXSubrole/2 AXTitle/3 AXDescription/4 AXValue/5 AXPosition/6 AXSize/
  7 AXEnabled/8 AXFocused/9 AXSelected/10 AXActionNames/11 AXChildren/
  12 AXTitleUIElement/13 AXHelp/14 AXIdentifier
- 调用点 CollectElementSnapshot+0x1b9c=0x34b80：
  AXUIElementCopyMultipleAttributeValues(el, g_attrs, 0, &out)，options=0；
  调用前记 AxCaptureOperation tag=28（字符串表 0xb4bd8 第 28 项
  0xaaa13 "copy_multiple_attribute_values"）。
- 验证门 0x34b8c-0x34bbc：err!=0 || out==null || CFArrayGetCount(out)!=15 →
  0x34c58 CFRelease 弃批 → 逐属性单读回退（CopyStringAttr/CopyBoolAttr/CopyPoint/
  CopySize/CopyOptionalBoolAttr，tag 8-25 copy_attribute:XXX）。
- 槽访问器：AxBatchRead::children 0x395c0（槽 0xb，null/CFError 门+CFArray 门）、
  AxBatchRead::titleUIElement 0x392b8（槽 0xc，null/CFError 门+AXUIElement 门）。
- AXValueGetType(ID)：Position 槽 0x357c8 CFGetTypeID==AXValueGetTypeID 门 +
  0x357dc AXValueGetType==kAXValueTypeCGPoint(1) 门 → AXValueGetValue；
  Size 槽 0x35854/0x35864 同型（kAXValueTypeCGSize(2)）。失败分量保持 {0,0}，
  position/size 成败互不牵连（0x35778 起始点/尺寸预清零）。
- 布尔槽：enabled 0x359c8-0x35a38（CFBoolean 取值否则默认 true）、focused
  0x35a50-0x35ac4（默认 false）、selected 0x35ae0-0x35b4c（仅 CFBoolean 发键）。
- kCFNull 项=属性不支持（SDK AXUIElement.h:226）：各提取器类型门统一按不可用
  处理，与官方槽语义一致。

用法：python3 ax-batch-read.py [生成器路径]
失败非零退出并打印锚名。
"""
import sys
import pathlib

HELPERS = r"""// —— [S+二进制] AX 批量读取面（官方 CollectElementSnapshot 批读形态，2026-11-20
// 反汇编取证，ax_native.node 0.6.5）——
// 属性数组：官方懒建全局（0x3641c __cxa_guard 门 + 0xb43b0 指针表 → 0x36478
// CFArrayCreate(默认分配器, 15 指针, #0xf, kCFTypeArrayCallBacks)）15 属性定序：
//  0 AXRole / 1 AXSubrole / 2 AXTitle / 3 AXDescription / 4 AXValue /
//  5 AXPosition / 6 AXSize / 7 AXEnabled / 8 AXFocused / 9 AXSelected /
//  10 AXActionNames / 11 AXChildren / 12 AXTitleUIElement / 13 AXHelp /
//  14 AXIdentifier（AxBatchRead::children 槽 0xb=AXChildren / ::titleUIElement
// 槽 0xc=AXTitleUIElement 双符号实证；AXActionNames 仅为官方批读定序成员，树层
// 载荷不消费）
// 调用点 0x34b80：AXUIElementCopyMultipleAttributeValues(el, attrs, 0, &out)——
// options=0（mov w2,#0x0），批读前记 tag=28（AxCaptureOperation
// copy_multiple_attribute_values，tag 字符串表 0xb4bd8 起第 28 项 0xaaa13）。
// 验证门 0x34b8c-0x34bbc：err!=0 || out==null || CFArrayGetCount(out)!=15 →
// CFRelease 弃批（0x34c58），整节点回退逐属性单读（官方 CopyStringAttr/
// CopyBoolAttr/CopyPoint/CopySize/CopyOptionalBoolAttr 回退同型）。
// 槽语义（SDK AXUIElement.h:226 + 官方逐属性提取闸 0x34be4-0x35c64）：槽
// null=属性不支持；CFError=读取失败；kCFNull/类型不符=按不可用处理（各提取器
// 自带类型门）。性能：Finder 721 全树逐属性 ~3628ms → 官方批读 ~838ms（批次4）。
static CFArrayRef g_axBatchAttrs = nullptr;
static CFArrayRef AxBatchAttrs() {
  if (g_axBatchAttrs == nullptr) {
    const CFStringRef kNames[15] = {
        kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute,
        kAXValueAttribute, kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute,
        kAXFocusedAttribute, kAXSelectedAttribute, CFSTR("AXActionNames"),
        kAXChildrenAttribute, kAXTitleUIElementAttribute, kAXHelpAttribute,
        kAXIdentifierAttribute};
    g_axBatchAttrs = CFArrayCreate(kCFAllocatorDefault, (const void **)kNames, 15,
                                   &kCFTypeArrayCallBacks);
  }
  return g_axBatchAttrs;
}
// 槽取值（官方 CFArrayGetValueAtIndex 直取，无边界门——验证门已保 count==15）
static CFTypeRef AxBatchSlot(CFArrayRef vals, CFIndex idx) {
  if (vals == nullptr || idx < 0 || idx >= CFArrayGetCount(vals)) return nullptr;
  return CFArrayGetValueAtIndex(vals, idx);
}
// 字符串槽（官方 0x34be4-0x34c54 形态：null/CFError/非 CFString → 不可用）
static bool AxBatchString(CFArrayRef vals, CFIndex idx, std::string *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != CFStringGetTypeID())
    return false;
  if (out != nullptr) *out = AxStdString((CFStringRef)v);
  return true;
}
// 布尔槽（官方 0x359c8-0x35a38 形态：CFBoolean 取值，其余含 null/CFError 取默认）
static bool AxBatchBool(CFArrayRef vals, CFIndex idx, bool dflt) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v != nullptr && CFGetTypeID(v) != CFErrorGetTypeID() &&
      CFGetTypeID(v) == CFBooleanGetTypeID())
    return CFBooleanGetValue((CFBooleanRef)v);
  return dflt;
}
// 可选布尔槽（官方 0x35ae0-0x35b4c / CopyOptionalBoolAttr 0x3932c 同构：仅
// CFBoolean 槽返回 true 且出值，其余不发键）
static bool AxBatchOptionalBool(CFArrayRef vals, CFIndex idx, bool *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v != nullptr && CFGetTypeID(v) != CFErrorGetTypeID() &&
      CFGetTypeID(v) == CFBooleanGetTypeID()) {
    if (out != nullptr) *out = CFBooleanGetValue((CFBooleanRef)v);
    return true;
  }
  return false;
}
// AXValue 点槽（官方 0x35798-0x357f8：CFGetTypeID==AXValueGetTypeID 门 +
// AXValueGetType==kAXValueTypeCGPoint 枚举门 → AXValueGetValue(w1=#0x1)）
static bool AxBatchPoint(CFArrayRef vals, CFIndex idx, CGPoint *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXValueGetTypeID() || AXValueGetType((AXValueRef)v) != kAXValueTypeCGPoint)
    return false;
  return AXValueGetValue((AXValueRef)v, kAXValueTypeCGPoint, out);
}
// AXValue 尺寸槽（官方 0x35820-0x35880：同上门 + kAXValueTypeCGSize(w1=#0x2)）
static bool AxBatchSize(CFArrayRef vals, CFIndex idx, CGSize *out) {
  CFTypeRef v = AxBatchSlot(vals, idx);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXValueGetTypeID() || AXValueGetType((AXValueRef)v) != kAXValueTypeCGSize)
    return false;
  return AXValueGetValue((AXValueRef)v, kAXValueTypeCGSize, out);
}
// children 槽（官方 AxBatchRead::children 0x395c0：槽 0xb，null/CFError 门 +
// CFArrayGetTypeID 门，非数组返回 null）
static CFArrayRef AxBatchChildrenArray(CFArrayRef vals) {
  CFTypeRef v = AxBatchSlot(vals, 11);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != CFArrayGetTypeID())
    return nullptr;
  return (CFArrayRef)v;
}
// titleUIElement 槽（官方 AxBatchRead::titleUIElement 0x392b8：槽 0xc，
// null/CFError 门 + AXUIElementGetTypeID 门；槽所有权归批读数组，调用方勿释放）
static AXUIElementRef AxBatchTitleUIElement(CFArrayRef vals) {
  CFTypeRef v = AxBatchSlot(vals, 12);
  if (v == nullptr || CFGetTypeID(v) == CFErrorGetTypeID() ||
      CFGetTypeID(v) != AXUIElementGetTypeID())
    return nullptr;
  return (AXUIElementRef)v;
}"""

NEW_FUNC = r"""static bool BuildTreeNode(Napi::Env env, AXUIElementRef el, Napi::Object *outNode,
                          int32_t *registered, int depth, int32_t *budget,
                          const std::chrono::steady_clock::time_point *deadline) {
  // [E] 不去重：桌面组重复 app 副本亦入树；预算门替换原 g_axhCap 全局门（旧门在
  // 第二次 capture 即恒 false，与官方"第二轮自 axh-N+1 续"实测相悖）
  if (el == nullptr || budget == nullptr || *budget < 1) return false;
  // [S+二进制] deadline 入口闸（CollectElementSnapshot 0x349dc now()>=deadline →
  // 整节点放弃）。官方该函数共 20 处逐属性闸，本重建在入口/children 读取/递归
  // 循环三处结构性设闸——标量属性读取由 0.3s MessagingTimeout 兜底单次读取时长
  //（超时导致的字段级省略形态未逐属性复刻）[I]
  if (deadline != nullptr && std::chrono::steady_clock::now() >= *deadline) return false;
  (*budget)--;
  CFRetain(el);
  g_axh.push_back(el);
  int32_t idx = (int32_t)g_axh.size();
  *registered = idx;
  Napi::Object o = Napi::Object::New(env);
  o.Set("ref", Napi::String::New(env, AxhRef(idx)));
  // [S+二进制] AX 批量读取面（官方 CollectElementSnapshot 形态，2026-11-20）：
  // 每节点单 IPC AXUIElementCopyMultipleAttributeValues(el, 15属性, 0, &axVals)
  //（官方调用点 0x34b80，前置 tag=28 copy_multiple_attribute_values）；验证门
  // 0x34b8c-0x34bbc：err!=0 || axVals==null || CFArrayGetCount!=15 → CFRelease
  // 弃批，整节点回退逐属性单读（官方 CopyStringAttr/CopyBoolAttr/CopyPoint/
  // CopySize/CopyOptionalBoolAttr 回退同型）。性能：Finder 721 全树逐属性
  // ~3628ms vs 官方批读 ~838ms（批次4 实证，本改造对齐官方批读形态）。
  CFArrayRef axVals = nullptr;
  const bool axBatchOk =
      AXUIElementCopyMultipleAttributeValues(el, AxBatchAttrs(), 0, &axVals) == kAXErrorSuccess &&
      axVals != nullptr && CFArrayGetCount(axVals) == 15;
  std::string s;
  // [S] role/subrole 槽 0/1（官方 0x34be4/0x34ccc 同型）
  std::string roleStr;
  const bool roleOk = axBatchOk ? AxBatchString(axVals, 0, &roleStr)
                                : AxStringAttr(el, kAXRoleAttribute, &roleStr);
  o.Set("role", roleOk ? Napi::String::New(env, roleStr) : env.Null());
  std::string subroleStr;
  const bool subroleOk = axBatchOk ? AxBatchString(axVals, 1, &subroleStr)
                                   : AxStringAttr(el, kAXSubroleAttribute, &subroleStr);
  if (subroleOk && !subroleStr.empty()) o.Set("subrole", Napi::String::New(env, subroleStr));
  // [E] 官方空 title 省略键（Finder els[0..2] AXSplitGroup/AXStaticText/AXGroup 均无
  // title 键；ZCode els[0] AXGroup 有 title="ZCode"）——此前恒 Set 空串与官方不符
  // [E] 树节点 title 链（2026-11-20 全 JSON 对照勘误，内联实现不动共享
  // AxTitleOrDescription——readElement 等路径仍走旧链）：
  //  ①AXTitle ②AXMenu 父标题（批次1/2 语义）③AXDescription ④AXTitleUIElement
  //  兜底（Finder AXCell：title/desc 全缺、titleUI 指向文本子元素，其 AXValue=
  //  "最近使用"=官方 title；AXGroup "_NS:51"（返回/前进组）官方 title="返回/前进"
  //  ——titleUI 先于 identifier）⑤AXIdentifier ⑥AXHelp（iTerm 全屏按钮 title=AXHelp
  //  原文；[I] help 精确位次无双值样本，暂置链尾）⑦空则省略键
  // [S] ①③⑤⑥ 槽 2/3/14/13（官方 0x34e74/0x34d40 附近 desc 链/0x35580 ident/
  // 0x3545c help）；④ 槽 0xc（AxBatchRead::titleUIElement 0x392b8）；② 父标题
  // 仍单读（官方同型，父元素不在本节点批读内）
  { std::string ts;
    std::string cur;
    bool titleStepReadOk = axBatchOk ? AxBatchString(axVals, 2, &cur)
                                     : AxStringAttr(el, kAXTitleAttribute, &cur);  // ①
    if (titleStepReadOk) ts = cur;
    if (ts.empty()) {
      if (roleOk && roleStr == "AXMenu") {  // ②（role 复用槽 0/回退读值，免重复 IPC）
        AXUIElementRef parent = nullptr;
        if (AxCopyAttr(el, kAXParentAttribute, (CFTypeRef *)&parent) && parent != nullptr) {
          std::string pt;
          if (AxStringAttr(parent, kAXTitleAttribute, &pt)) { titleStepReadOk = true; ts = pt; }
          CFRelease(parent);
        }
      }
    }
    if (ts.empty() && (axBatchOk ? AxBatchString(axVals, 3, &cur)
                                 : AxStringAttr(el, kAXDescriptionAttribute, &cur))) ts = cur;  // ③
    if (ts.empty()) {  // ④
      AXUIElementRef tuEl = nullptr;
      bool tuOwned = false;  // 批读槽所有权归 axVals（官方 AxBatchRead 访问器不加引用）
      if (axBatchOk) {
        tuEl = AxBatchTitleUIElement(axVals);
      } else {
        AXUIElementRef t = nullptr;
        if (AxCopyAttr(el, kAXTitleUIElementAttribute, (CFTypeRef *)&t) && t != nullptr &&
            CFGetTypeID(t) == AXUIElementGetTypeID()) {
          tuEl = t;
          tuOwned = true;
        } else if (t != nullptr) {
          CFRelease(t);
        }
      }
      if (tuEl != nullptr) {
        if (!AxStringAttr(tuEl, kAXTitleAttribute, &ts)) ts.clear();
        if (ts.empty()) {
          CFTypeRef tv = nullptr;
          if (AxCopyAttr(tuEl, kAXValueAttribute, &tv) && tv != nullptr &&
              CFGetTypeID(tv) == CFStringGetTypeID())
            ts = AxStdString((CFStringRef)tv);
          if (tv != nullptr) CFRelease(tv);
        }
        if (tuOwned) CFRelease(tuEl);
      }
    }
    if (ts.empty() && (axBatchOk ? AxBatchString(axVals, 14, &cur)
                                 : AxStringAttr(el, kAXIdentifierAttribute, &cur))) ts = cur;  // ⑤
    if (ts.empty() && (axBatchOk ? AxBatchString(axVals, 13, &cur)
                                 : AxStringAttr(el, kAXHelpAttribute, &cur))) ts = cur;  // ⑥
    // [E] 发键判定（四样本裁定）：非空即发；全空时仅当①/②（title 本步）读取成功才发
    // title=""（ZCode AXGroup title="" 带 ① 成功实证）；③~⑥ 读成功不触发发空键
    //（Finder AXImage ① 失败/③ desc="" 成功 → 官方省略 title）
    if (!ts.empty() || titleStepReadOk) o.Set("title", Napi::String::New(env, ts)); }
  // [E] description 键=读成功即发（ZCode 91805 els[0] description="" 空串仍带键；
  // Finder AXSplitGroup 读失败无键）——批次1/2 的非空门按新样本修正
  // [S] 槽 3（官方 0x350d0；批读槽非 CFString（含 kCFNull）按不可用不发键）
  { std::string descStr;
    const bool descOk = axBatchOk ? AxBatchString(axVals, 3, &descStr)
                                  : AxStringAttr(el, kAXDescriptionAttribute, &descStr);
    if (descOk) o.Set("description", Napi::String::New(env, descStr)); }
  // [S+二进制] value 槽 4（官方 0x3568c-0x35728：槽 null/CFError →
  // CoerceAxValueToString(null)=false 无键；其余槽值过 Coerce 三形态
  // CFString/CFNumber/CFBoolean，其他类型（kCFNull/AXValue 等）无键——
  // CoerceAxValueToString 0x2e270 反汇编）
  if (axBatchOk) {
    CFTypeRef bv = AxBatchSlot(axVals, 4);
    if (bv != nullptr && CFGetTypeID(bv) != CFErrorGetTypeID()) {
      if (CFGetTypeID(bv) == CFStringGetTypeID()) {
        o.Set("value", Napi::String::New(env, AxStdString((CFStringRef)bv)));
      } else if (CFGetTypeID(bv) == CFNumberGetTypeID()) {
        double d = 0; CFNumberGetValue((CFNumberRef)bv, kCFNumberDoubleType, &d);
        long li = (long)d;
        std::string vs = (d == (double)li) ? std::to_string(li) : std::to_string(d);
        o.Set("value", Napi::String::New(env, vs));
      } else if (CFGetTypeID(bv) == CFBooleanGetTypeID()) {
        // [E] CFBoolean 串化（Finder AXTabButton AXValue=true → 官方 value:"true"）
        o.Set("value", Napi::String::New(env, CFBooleanGetValue((CFBooleanRef)bv) ? "true" : "false"));
      }
    }
  } else {
    CFTypeRef v = nullptr;
    if (AxCopyAttr(el, kAXValueAttribute, &v)) {
      if (CFGetTypeID(v) == CFStringGetTypeID()) {
        std::string vs = AxStdString((CFStringRef)v);
        o.Set("value", Napi::String::New(env, vs));
      } else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
        double d = 0; CFNumberGetValue((CFNumberRef)v, kCFNumberDoubleType, &d);
        long li = (long)d;
        std::string vs = (d == (double)li) ? std::to_string(li) : std::to_string(d);
        o.Set("value", Napi::String::New(env, vs));
      } else if (CFGetTypeID(v) == CFBooleanGetTypeID()) {
        // [E] CFBoolean 串化（Finder AXTabButton AXValue=true → 官方 value:"true"）
        o.Set("value", Napi::String::New(env, CFBooleanGetValue((CFBooleanRef)v) ? "true" : "false"));
      }
    }
    if (v != nullptr) { CFRelease(v); v = nullptr; }
  }
  // [S+二进制] bounds 槽 5/6 独立提取（官方 0x35798-0x357f8/0x35820-0x35880：
  // AXValueGetTypeID 类型门 + AXValueGetType==kAXValueTypeCGPoint(1)/
  // kAXValueTypeCGSize(2) 枚举门 → AXValueGetValue；失败分量保持 {0,0}，
  // position/size 成败互不牵连——官方批读形态；回退路径仍 AxFrameAttr 双读门）
  double b[4];
  if (axBatchOk) {
    CGPoint bp{}; CGSize bsz{};
    AxBatchPoint(axVals, 5, &bp);
    AxBatchSize(axVals, 6, &bsz);
    b[0] = bp.x; b[1] = bp.y; b[2] = bsz.width; b[3] = bsz.height;
  } else {
    AxFrameAttr(el, b);
  }
  // [E] 官方 bounds 经 fcvtzs 向零截断（Finder 侧边栏 623.5→623、iTerm 分隔 794.5→794；
  // 官方窗口段 0x2ee70/0x2f0cc fcvtzs 同款）
  for (int i = 0; i < 4; i++) b[i] = (double)(long)b[i];
  o.Set("bounds", BoundsArray(env, b));
  // [S] enabled/focused 槽 7/8（官方 0x359c8-0x35a38/0x35a50-0x35ac4：CFBoolean
  // 取值，其余默认——enabled 默认 true（AXColumn 读失败落默认分支，与原
  // AxEnabledFlag 特判同果）、focused 默认 false）
  o.Set("enabled", Napi::Boolean::New(env, axBatchOk ? AxBatchBool(axVals, 7, true)
                                                     : AxEnabledFlag(el)));
  o.Set("focused", Napi::Boolean::New(env, axBatchOk ? AxBatchBool(axVals, 8, false)
                                                     : AxFocusedFlag(el)));
  // [S] selected 槽 9（官方 0x35ae0-0x35b4c CopyOptionalBoolAttr 同构：仅
  // CFBoolean 槽发键，null/CFError/kCFNull/类型不符省略）—— unsupported → 省略键
  if (axBatchOk) {
    bool sv = false;
    if (AxBatchOptionalBool(axVals, 9, &sv)) o.Set("selected", Napi::Boolean::New(env, sv));
  } else {
    CFTypeRef sel = nullptr;
    if (AxCopyAttr(el, kAXSelectedAttribute, &sel)) {
      bool sv = false;
      if (CFGetTypeID(sel) == CFBooleanGetTypeID()) sv = CFBooleanGetValue((CFBooleanRef)sel);
      CFRelease(sel);
      o.Set("selected", Napi::Boolean::New(env, sv));
    }
  }
  o.Set("default_action", Napi::Boolean::New(env, false));  // [E] 树层恒 false
  o.Set("editable", Napi::Boolean::New(env, AxEditableValue(el)));
  o.Set("ownerPid", Napi::Number::New(env, AxPidOf(el)));
  o.Set("actions", Napi::Array::New(env, 0));  // [E] 树层恒空（真 actions 走 readElement）
  // children（官方 CollectElementSnapshot 0x35ff4-0x36230 反汇编 + Finder AXOutline
  // children_total=435/收 64 实测，2026-11-20）：
  //  ① depth>29 → 不收集（无 children 键）；
  //  ② n=count(AXChildren)；n>=65 → 读 AXVisibleChildren（官方 0x36050 cmp #0x41），
  //    为数组且 count>=1 且 count<n → 换窗：收集全量 visible，offset=visible[0] 在原
  //    children 中的下标（官方 0x360d4-0x360f0 CFEqual 线性查找，未命中记 0）；
  //  ③ 未换窗：n>500 → 收 0 个（官方 0x3612c cmp #0x1f4 分支 csel→xzr）；否则收 min(n,64)；
  //  ④ 截断时（收数<n）附 children_total=n / children_offset=offset（官方键序在
  //    children 之后；Finder 全树 869 节点仅 1 个截断节点带此二键）。
  // [S] children 来源：批读槽 0xb（官方 AxBatchRead::children 0x395c0，调用点
  //  0x35db8）；回退单读 AxCopyAttr(AXChildren)（官方 0x36008 同型）。AXVisibleChildren
  //  恒独立单读（官方 0x3607c，不在批读 15 属性内）
  Napi::Array kids = Napi::Array::New(env, 0);
  uint32_t kc = 0;
  bool truncated = false;  // 截断元数据（仅截断节点出现 children_total/offset）
  int32_t kidsTotal = 0, kidsOffset = 0;
  CFTypeRef v = nullptr;  // 回退路径 children 原值（尾部释放；批读槽归 axVals 所有）
  CFArrayRef list = nullptr;
  if (depth <= 29 && deadline != nullptr && std::chrono::steady_clock::now() < *deadline) {
    if (axBatchOk) {
      list = AxBatchChildrenArray(axVals);
    } else if (AxCopyAttr(el, kAXChildrenAttribute, &v) &&
               CFGetTypeID(v) == CFArrayGetTypeID()) {
      list = (CFArrayRef)v;
    }
  }
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    CFArrayRef visList = nullptr;
    CFIndex take = 0, offset = 0;
    bool swapped = false;
    if (n >= 65) {
      CFTypeRef vis = nullptr;
      if (AxCopyAttr(el, kAXVisibleChildrenAttribute, &vis) && vis != nullptr &&
          CFGetTypeID(vis) == CFArrayGetTypeID() &&
          CFArrayGetCount((CFArrayRef)vis) >= 1 && CFArrayGetCount((CFArrayRef)vis) < n) {
        const void *v0 = CFArrayGetValueAtIndex((CFArrayRef)vis, 0);
        for (CFIndex j = 0; j < n; j++) {
          if (CFEqual(v0, CFArrayGetValueAtIndex(list, j))) { offset = j; break; }
        }
        visList = (CFArrayRef)vis;
        swapped = true;
      }
      if (visList == nullptr && vis != nullptr) CFRelease(vis);
    }
    if (swapped) take = CFArrayGetCount(visList);
    else if (n > 500) take = 0;
    else take = (n < 64) ? n : 64;
    CFArrayRef finalList = swapped ? visList : list;
    for (CFIndex j = 0; j < take; j++) {
      if (deadline != nullptr && std::chrono::steady_clock::now() >= *deadline) break;  // [S] 循环闸（快照级 0x2f434 同款）
      Napi::Object child;
      int32_t childIdx = 0;
      if (!BuildTreeNode(env, (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), &child, &childIdx, depth + 1, budget, deadline))
        break;
      kids[kc++] = child;
    }
    if (visList != nullptr) CFRelease((CFTypeRef)visList);
    if (take < n) {  // 截断元数据（仅截断节点出现）
      truncated = true;
      kidsTotal = (int32_t)n;
      kidsOffset = (int32_t)(swapped ? offset : 0);
    }
  }
  if (v != nullptr) CFRelease(v);  // 批读槽不在此释放（归 axVals）
  if (kc > 0) o.Set("children", kids);
  // [E] 截断元数据键序在 children 之后（官方 Finder AXOutline 键序实测）
  if (truncated) {
    o.Set("children_total", Napi::Number::New(env, (double)kidsTotal));
    o.Set("children_offset", Napi::Number::New(env, (double)kidsOffset));
  }
  if (axVals != nullptr) CFRelease(axVals);  // [S] 批读数组节点级释放（官方 0x34c58/出口同型）
  *outNode = o;
  return true;
}"""


def main() -> int:
    gen_path = pathlib.Path(
        sys.argv[1] if len(sys.argv) > 1
        else pathlib.Path(__file__).resolve().parents[1] / "generate-mac-rebuilt.py")
    src = gen_path.read_text(encoding="utf-8")

    # —— 锚断言（各须唯一）——
    anchors = {
        "A_TREE_COMMENT": "// capture 树节点（[E] 键序/条件字段：actions 恒空数组、selected 按角色省略、",
        "A_FUNC_START": "static bool BuildTreeNode(Napi::Env env, AXUIElementRef el, Napi::Object *outNode,",
        "A_FUNC_END": ('  if (truncated) {\n'
                       '    o.Set("children_total", Napi::Number::New(env, (double)kidsTotal));\n'
                       '    o.Set("children_offset", Napi::Number::New(env, (double)kidsOffset));\n'
                       '  }\n'
                       '  *outNode = o;\n'
                       '  return true;\n'
                       '}'),
    }
    failed = []
    for name, needle in anchors.items():
        n = src.count(needle)
        if n != 1:
            print(f"anchor fail: {name} count={n}")
            failed.append(name)
    # 重复应用守卫
    if src.count("AxBatchAttrs()") != 0 or src.count("AXUIElementCopyMultipleAttributeValues") != 0:
        print("anchor fail: ALREADY_PATCHED（AxBatchAttrs/批读调用已存在）")
        failed.append("ALREADY_PATCHED")
    if failed:
        print("FAILED anchors: " + ", ".join(failed))
        return 1

    # 1) 插入批读助手（树节点注释块之前）
    idx = src.index(anchors["A_TREE_COMMENT"])
    src = src[:idx] + HELPERS + "\n" + src[idx:]

    # 2) 整函数替换（A_FUNC_START 起至 A_FUNC_END 止，含端点）
    start = src.index(anchors["A_FUNC_START"])
    end_anchor = anchors["A_FUNC_END"]
    end = src.index(end_anchor, start) + len(end_anchor)
    src = src[:start] + NEW_FUNC.rstrip("\n") + src[end:]

    gen_path.write_text(src, encoding="utf-8")
    print(f"patched {gen_path}: helpers +{len(HELPERS.splitlines())} 行, "
          f"BuildTreeNode {len(NEW_FUNC.splitlines())} 行（原 167 行→官方批读形态）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
