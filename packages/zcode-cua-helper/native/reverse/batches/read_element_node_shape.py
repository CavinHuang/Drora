#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""读取节点形态域补丁（batches/read_element_node_shape.py）——批次 2026-11-20。

对生成器 packages/zcode-cua-helper/native/reverse/generate-mac-rebuilt.py 施加
「readElement/elementAtPoint 节点形态族」域的全部修改（5 个锚点区段）。

取证基础（官方 addon=~/.zcode/computer-use/ZCode Computer Use.app/
Contents/Resources/ax_native.node，arm64 反汇编 + 双 addon 行为对照 2026-11-20）：

  官方单元素载荷构造器=BuildElement@0x3cf64（readElement@0xd1a0 与
  elementAtPoint@0xd934 均以 w4=0 无 children 模式调用，树收集递归在 0x3de64）。
  旧实现（批次 3 合入态）与本域双靶采样（Finder 721 全树 25 角色各 3 样本 +
  QQLive 705 menubar 段 + elementAtPoint 三坐标）的分歧与修复：

  1. AxActionNamesArray-64截断   [S] 官方 CopyActions@0x393d0：CFArrayGetCount 后
                                  csel min(count,64)——动作名数组截断 64 项
  2. BuildReadElementObject-新增  官方 BuildElement w4=0 路径逐键复刻：
                                  role 恒发（读失败空串）；subrole/title 读成功即发
                                  （含空串，无非空门）0x3d158/0x3d1dc；title←AXTitle
                                  失败才读 AXDescription 发 description（互斥 0x3d1dc
                                  cbz 分支——推翻旧「title==desc 省略 title 发 desc」
                                  形态：官方 AXMenuItem 发 title 不发 desc）；value=
                                  CoerceAxValueToString@0x2e2ec（CFNumber 整数 %lld/
                                  否则 %g、CFBoolean "true"/"false"、其它省键）；
                                  enabled=CopyBoolAttr(AXEnabled,true)（0x3d6f0 mov
                                  w2,#1 读失败默认 true——旧实现默认 false 为 721
                                  AXRow/AXScrollArea/AXGroup 等 6 角色批量分歧根因）；
                                  focused 默认 false；selected 三态 CopyOptionalBoolAttr
                                  @0x3932c（AXSelected 非 CFBoolean 亦省键）；
                                  selected_text_range 仅 CopyAttributeValue
                                  (AXSelectedTextRange) 成功且 AXValue CFRange 解析
                                  成功才发（0x3d858-0x3d8ac 失败完全省键——旧实现恒发
                                  [0,0] 为 721 AXButton/AXCell/AXScrollArea/AXImage 等
                                  批量分歧根因）；actions 恒发（≤64 项）；editable
                                  忽略 IsAttributeSettable 错误码只看 out（0x3da70
                                  ldrb）；ownerPid 恒发
  3. include-cmath                [S] isfinite（官方 0xd7ac 有限坐标门）
  4. Mac_readElement-重写         官方 ReadElement@0xcf20：参数非 string→null（实测
                                  readElement(123)/() 均返回 null 非抛错）；句柄表
                                  miss→null；AXRole 读失败→null（0xd108 tbz→get_null）；
                                  官方副作用块（GetPid→CreateApplication→读
                                  AXFocusedUIElement 0xd120-0xd170，结果不进载荷）
  5. Mac_elementAtPoint-重写      官方 ElementAtPoint@0xd414：补 finite TypeError
                                  （"elementAtPoint coordinates must be finite"
                                  0xd7ac-0xd7d0——实测官方 (NaN,400) TypeError 而旧
                                  实现返回载荷）；门控改 AXIsProcessTrustedWithOptions
                                  (kAXTrustedCheckOptionPrompt=false)（0xd81c-0xd838）
                                  ——推翻旧 CGPreflightScreenCaptureAccess 屏录门控
                                  （本机屏录未授权环境官方 (700,400) 实测返回完整载荷，
                                  旧注释「未授权屏录恒 null」作废）；
                                  AXUIElementSetMessagingTimeout(sys,0.3f)（0xd848:
                                  0x3e99999a=0.3f）；命中后 GetPid 失败或 pid≤0→null
                                  （0xd894-0xd8a4）；官方命中后预热副作用读
                                  （CreateApplication+AXFocusedUIElement）；载荷走
                                  BuildReadElementObject（删除旧内联重复构造）

WarmAccessibilityTree@0x2bf88（官方命中后 ~5.3KB 递归树预热）未复刻——无可观测
载荷差异（本机双 addon 全量对照一致），见 batches/read_element_node_shape.md limitation。
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))

INCLUDE_CMATH_OLD = """#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]
"""
INCLUDE_CMATH_NEW = """#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]
#include <cmath>  // readElement 域：std::isfinite（官方 0xd7ac 有限坐标门）[S]
"""

ACT_OLD_HEAD = """static Napi::Array AxActionNamesArray(Napi::Env env, AXUIElementRef el) {
  CFArrayRef names = nullptr;
  Napi::Array arr = Napi::Array::New(env, 0);
  if (el != nullptr && AXUIElementCopyActionNames(el, &names) == kAXErrorSuccess && names != nullptr) {
    CFIndex n = CFArrayGetCount(names);
    for (CFIndex i = 0; i < n; i++) {
"""
ACT_NEW_HEAD = """static Napi::Array AxActionNamesArray(Napi::Env env, AXUIElementRef el) {
  // [S] 官方 CopyActions@0x393d0：CFArrayGetCount 后 csel min(count,64)——动作名数组
  // 截断 64 项（0x39440 cmp #0x40）
  CFArrayRef names = nullptr;
  Napi::Array arr = Napi::Array::New(env, 0);
  if (el != nullptr && AXUIElementCopyActionNames(el, &names) == kAXErrorSuccess && names != nullptr) {
    CFIndex n = CFArrayGetCount(names);
    if (n > 64) n = 64;  // [S] 官方截断门
    for (CFIndex i = 0; i < n; i++) {
"""

# 新增共享载荷构造器：插在 AxActionNamesArray 函数结尾与 CG 窗口名查询注释之间
HELPERS_ANCHOR_OLD = """  CFRelease(names);
  }
  return arr;
}
// CG 窗口名查询（未授权屏录时 kCGWindowName 缺失 → null）
"""
HELPERS_ANCHOR_NEW = """  CFRelease(names);
  }
  return arr;
}
// —— readElement/elementAtPoint 共享单元素载荷构造（官方 BuildElement 无 children 路径复刻）——
// [S] 官方 BuildElement@0x3cf64：readElement@0xd1a0 与 elementAtPoint@0xd934 均以
// w4=0（无 children）调用同一构造器；键序 ref,role,subrole?,title?|description?,
// value?,bounds,enabled,focused,selected?,selected_text_range?,actions,editable,
// ownerPid。逐键条件字节级取证：subrole/title 读成功即发（含空串，无非空门）
// 0x3d158/0x3d1dc；title←AXTitle 失败才读 AXDescription 发 description（互斥
// 0x3d1dc cbz 分支）；value=CoerceAxValueToString（0x2e2ec）；enabled=
// CopyBoolAttr(AXEnabled,true)（0x3d6f0 mov w2,#1）；focused 默认 false
// （0x3d768 mov w2,#0）；selected 三态 CopyOptionalBoolAttr(AXSelected)
// （0x3932c，非 CFBoolean 亦省键）；selected_text_range 仅 AXSelectedTextRange
// 读成功且 AXValue CFRange 解析成功才发（0x3d858-0x3d8ac 失败完全省键）；
// actions 恒发（≤64 项）；editable 忽略错误码只看 out（0x3da70 ldrb）。
// [E] 2026-11-20 双 addon 对照（Finder 721 全树 25 角色各 3 样本 + QQLive 705
// menubar 段）验证：旧实现 title 恒发（fallback 链取 desc/identifier）、
// selected_text_range 恒 [0,0]、enabled 读失败默认 false、description 非空门
// 全部与官方分歧（721 采样 149 处键差异归因于这四条）。
static bool AxCoerceValueToString(CFTypeRef v, std::string *out) {
  // [S] 官方 CoerceAxValueToString@0x2e270 逐分支复刻：CFString→UTF8 原串；
  // CFNumber→double，NaN/Inf（位域>DBL_MAX 检查 0x2e30c/0x2e318）或超出
  // [-2^63,2^63]（fcmp/fccmp 链）或 trunc(d)!=d（frintz 0x2e31c+fccmp 0x2e338）
  // → "%g"，否则 "%lld"；CFBoolean→"true"/"false"（0x2e354-0x2e37c）；其它类型
  // false（0x2e384 省键）。[E] 整数路径（"0"/"224"/"1"）与 Finder 721
  // AXValueIndicator/AXScrollBar/AXSplitter/AXRadioButton 官方输出一致；
  // %g/true/false 分支无本机样本，按反汇编复刻。
  if (v == nullptr) return false;
  if (CFGetTypeID(v) == CFStringGetTypeID()) {
    if (out != nullptr) *out = AxStdString((CFStringRef)v);
    return true;
  }
  if (CFGetTypeID(v) == CFNumberGetTypeID()) {
    double d = 0;
    CFNumberGetValue((CFNumberRef)v, kCFNumberDoubleType, &d);
    double t = (double)(long long)d;
    char buf[64];
    if (d == d && d >= -9223372036854775808.0 && d < 9223372036854775808.0 && d == t) {
      snprintf(buf, sizeof(buf), "%lld", (long long)d);
    } else {
      snprintf(buf, sizeof(buf), "%g", d);
    }
    if (out != nullptr) *out = buf;
    return true;
  }
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) {
    if (out != nullptr) *out = CFBooleanGetValue((CFBooleanRef)v) ? "true" : "false";
    return true;
  }
  return false;
}
static Napi::Object BuildReadElementObject(Napi::Env env, AXUIElementRef el,
                                           const std::string &ref) {
  Napi::Object o = Napi::Object::New(env);
  std::string s;
  // [E] 官方 StoreToken 幂等回传原 token（readElement(axh-N) 响应 ref==axh-N
  // 双连调实测稳定）；elementAtPoint 命中新注册后回新号
  o.Set("ref", Napi::String::New(env, ref));
  // role 恒发；读失败空串（官方 BuildElement 无省键分支——readElement 入口已挡
  // role 失败返回 null，elementAtPoint 命中元素读失败则发 ""）
  o.Set("role", Napi::String::New(env, AxStringAttr(el, kAXRoleAttribute, &s) ? s : ""));
  if (AxStringAttr(el, kAXSubroleAttribute, &s)) o.Set("subrole", Napi::String::New(env, s));
  // [S] title/description 互斥（0x3d1dc cbz→0x3d220）：AXTitle 读成功即发 title
  // （含空串——Finder AXButton title="" 带键实测），失败才读 AXDescription 发
  // description（含空串——Finder AXImage desc="" 带键实测）；都失败都省键
  if (AxStringAttr(el, kAXTitleAttribute, &s)) {
    o.Set("title", Napi::String::New(env, s));
  } else if (AxStringAttr(el, kAXDescriptionAttribute, &s)) {
    o.Set("description", Napi::String::New(env, s));
  }
  CFTypeRef v = nullptr;
  if (AxCopyAttr(el, kAXValueAttribute, &v)) {
    std::string coerced;
    if (AxCoerceValueToString(v, &coerced)) o.Set("value", Napi::String::New(env, coerced));
  }
  if (v != nullptr) CFRelease(v);
  double b[4] = {0, 0, 0, 0};  // [S] bounds 恒发；Position/Size 读失败分量 0
  AxFrameAttr(el, b);
  o.Set("bounds", BoundsArray(env, b));
  // [S] enabled 恒发；AXEnabled 读失败默认 true（0x3d6f0 mov w2,#1）
  o.Set("enabled", Napi::Boolean::New(env, AxBoolAttr(el, kAXEnabledAttribute, true)));
  o.Set("focused", Napi::Boolean::New(env, AxBoolAttr(el, kAXFocusedAttribute, false)));
  // [S] selected 三态（CopyOptionalBoolAttr@0x3932c）：读失败/null/非 CFBoolean
  // 均省键（AXCell/AXRow/AXMenuItem/AXTextField 发 false、AXButton/AXGroup 等省键实测）
  CFTypeRef sel = nullptr;
  if (AxCopyAttr(el, kAXSelectedAttribute, &sel) && sel != nullptr &&
      CFGetTypeID(sel) == CFBooleanGetTypeID()) {
    o.Set("selected", Napi::Boolean::New(env, CFBooleanGetValue((CFBooleanRef)sel)));
  }
  if (sel != nullptr) CFRelease(sel);
  // [S] selected_text_range 条件发（0x3d848-0x3dc24）：AXSelectedTextRange 读成功
  // 且值类型为 AXValue(CFTypeID 门) 且 AXValueGetType==kAXValueTypeCFRange(4) 且
  // AXValueGetValue 成功才发 [loc,len]；任一失败完全省键（AXMenu/AXSplitter/
  // AXMenuItem/AXStaticText/AXTextField 发 [0,0] 实测、AXButton/AXCell 等省键）
  CFTypeRef rangeV = nullptr;
  if (AxCopyAttr(el, kAXSelectedTextRangeAttribute, &rangeV) && rangeV != nullptr &&
      CFGetTypeID(rangeV) == AXValueGetTypeID()) {
    AXValueRef rv = (AXValueRef)rangeV;
    if (AXValueGetType(rv) == kAXValueTypeCFRange) {
      CFRange cr{};
      if (AXValueGetValue(rv, kAXValueTypeCFRange, &cr)) {
        Napi::Array rng = Napi::Array::New(env, 2);
        rng[(uint32_t)0] = Napi::Number::New(env, (double)cr.location);
        rng[(uint32_t)1] = Napi::Number::New(env, (double)cr.length);
        o.Set("selected_text_range", rng);
      }
    }
  }
  if (rangeV != nullptr) CFRelease(rangeV);
  o.Set("actions", AxActionNamesArray(env, el));  // 恒发（含空数组）
  // [S] editable：Boolean out；忽略 IsAttributeSettable 错误码只读 out（0x3da6c
  // bl 后 0x3da70 ldrb 直接取结果，无错误分支）
  Boolean settable = false;
  AXUIElementIsAttributeSettable(el, kAXValueAttribute, &settable);
  o.Set("editable", Napi::Boolean::New(env, settable != false));
  o.Set("ownerPid", Napi::Number::New(env, AxPidOf(el)));
  return o;
}
// CG 窗口名查询（未授权屏录时 kCGWindowName 缺失 → null）
"""

# —— Mac_readElement 整函数替换（首尾锚定）——
RD_START = "// readElement：[E] 单元素 12 键形状（title==description 时省略 title；"
RD_END = "static const char *AxErrName(AXError e) {"
RD_NEW = """// readElement：[S] 官方 ReadElement@0xcf20 复刻。入口序：参数非 string→null
// （[E] readElement(123)/readElement()/readElement("") 实测均返回 null 非抛错）；
// 句柄表 miss→null（[E] axh-99999→null）；AXRole 读失败→null（0xd108 tbz→
// 0xd238 get_null）。随后官方副作用块（0xd120-0xd170：AXUIElementGetPid→
// CreateApplication→读 AXFocusedUIElement→类型检查 AXUIElementGetTypeID→释放，
// 结果不进载荷，用于远端属性同步预热），最后走 BuildReadElementObject
// （官方 BuildElement w4=0 无 children 路径，deadline=now+5s 仅树模式使用）。
Napi::Value Mac_readElement(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsString()) return env.Null();  // [E] 非 string→null
  std::string ref = info[0].As<Napi::String>().Utf8Value();
  AXUIElementRef el = nullptr;
  if (!AxhResolve(ref, &el)) return env.Null();  // [E] 未注册/越界 ref→null
  std::string s;
  if (!AxStringAttr(el, kAXRoleAttribute, &s)) return env.Null();  // [S] role 失败→null
  int32_t pid = AxPidOf(el);  // [S] 官方副作用块：预热目标 app 焦点元素
  if (pid > 0) {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (app != nullptr) {
      CFTypeRef focused = nullptr;
      if (AxCopyAttr(app, kAXFocusedUIElementAttribute, (CFTypeRef *)&focused) &&
          focused != nullptr && CFGetTypeID(focused) == AXUIElementGetTypeID()) {
        // 仅触发远端属性同步（官方 0xd15c 类型检查后同样仅释放，不进载荷）
      }
      if (focused != nullptr) CFRelease(focused);
      CFRelease(app);
    }
  }
  return BuildReadElementObject(env, el, ref);
}
"""

# —— Mac_elementAtPoint 整函数替换（首尾锚定）——
EAP_START = "Napi::Value Mac_elementAtPoint(const Napi::CallbackInfo &info) {"
EAP_END = "Napi::Value Mac_policyIdentityAtPoint(const Napi::CallbackInfo &info) {"
EAP_NEW = """Napi::Value Mac_elementAtPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env, "elementAtPoint(x, y) expects global point coordinates")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  double x = info[0].As<Napi::Number>().DoubleValue();
  double y = info[1].As<Napi::Number>().DoubleValue();
  // [S] 官方 0xd7ac-0xd7d0：非有限坐标 TypeError（NaN/Inf 位域门）。
  // [E] 官方 (NaN,400)/(Infinity,400) 实测 TypeError "elementAtPoint coordinates
  // must be finite"（旧实现 (NaN,400) 误返回载荷）
  if (!std::isfinite(x) || !std::isfinite(y)) {
    Napi::TypeError::New(env, "elementAtPoint coordinates must be finite")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方门控=AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt:false})
  // （0xd81c-0xd838），非屏录授权检查。[E] 本机屏录未授权（CGPreflight…=false）
  // 环境官方 elementAtPoint(700,400)/(0,0)/(100,30) 实测均返回完整载荷——旧
  // 「未授权屏录恒 null」屏录门控结论作废，改为 AX trusted 门
  {
    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};
    const void *optVals[1] = {kCFBooleanFalse};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;
    if (opts != nullptr) CFRelease(opts);
    if (!trusted) return env.Null();
  }
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return env.Null();
  // [S] 0xd848：mov w8,#0x999a;movk #0x3e99 lsl 16 = 0x3e99999a = 0.3f
  AXUIElementSetMessagingTimeout(sys, 0.3f);
  AXUIElementRef hit = nullptr;
  AXError he = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &hit);
  CFRelease(sys);
  if (he != kAXErrorSuccess || hit == nullptr) return env.Null();
  // [S] 0xd894-0xd8a4：GetPid 失败或 pid<=0 → null
  int32_t pid = -1;
  if (AXUIElementGetPid(hit, &pid) != kAXErrorSuccess || pid <= 0) {
    CFRelease(hit);
    return env.Null();
  }
  // [S] 官方命中后预热块（0xd8a8-0xd8e8）：CreateApplication(pid)+
  // WarmAccessibilityTree@0x2bf88+CopyAppFocusedElement@0x316d8。焦点元素副作用读
  // 照做；WarmAccessibilityTree（~5.3KB 递归树预热）未复刻——无可观测载荷差异
  // （双 addon 全量对照一致），见 batches/read_element_node_shape.md limitation
  {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (app != nullptr) {
      CFTypeRef focused = nullptr;
      if (AxCopyAttr(app, kAXFocusedUIElementAttribute, (CFTypeRef *)&focused) &&
          focused != nullptr && CFGetTypeID(focused) == AXUIElementGetTypeID()) {
      }
      if (focused != nullptr) CFRelease(focused);
      CFRelease(app);
    }
  }
  if ((int32_t)g_axh.size() >= g_axhCap) {  // [E] 句柄表容量与树注册同门（沿用）
    CFRelease(hit);
    return env.Null();
  }
  g_axh.push_back(hit);  // hit 自带 +1（Copy 语义），所有权移交句柄表
  const int32_t idx = (int32_t)g_axh.size();
  // [S] 官方载荷=BuildElement w4=0（0xd934），ref 由 StoreToken 新注册回传
  return BuildReadElementObject(env, hit, AxhRef(idx));
}
"""


def replace_span(src: str, start: str, end: str, new: str, name: str,
                 fingerprints: list) -> str:
    """替换 start 锚（含）到 end 锚（不含）之间的整段；带唯一性与指纹校验。"""
    if src.count(start) != 1:
        raise SystemExit(f"锚点校验失败: {name}: 起始锚出现 {src.count(start)} 次（应为 1）")
    i = src.index(start)
    if src.count(end) != 1:
        raise SystemExit(f"锚点校验失败: {name}: 结束锚出现 {src.count(end)} 次（应为 1）")
    j = src.index(end, i)
    old = src[i:j]
    for fp, cnt in fingerprints:
        if old.count(fp) != cnt:
            raise SystemExit(
                f"锚点校验失败: {name}: 指纹 {fp!r} 出现 {old.count(fp)} 次（应为 {cnt}）")
    print(f"OK {name}（替换 {len(old)} 字节）")
    return src[:i] + new + src[j:]


def replace_exact(src: str, old: str, new: str, name: str) -> str:
    n = src.count(old)
    if n != 1:
        raise SystemExit(f"锚点校验失败: {name}: 锚文本出现 {n} 次（应为 1）")
    print(f"OK {name}")
    return src.replace(old, new, 1)


def main() -> int:
    with open(GEN, encoding="utf-8") as f:
        src = f.read()
    src = replace_exact(src, INCLUDE_CMATH_OLD, INCLUDE_CMATH_NEW, "include-cmath")
    src = replace_exact(src, ACT_OLD_HEAD, ACT_NEW_HEAD, "actions-64-cap")
    src = replace_exact(src, HELPERS_ANCHOR_OLD, HELPERS_ANCHOR_NEW, "insert-build-read-element")
    src = replace_span(
        src, RD_START, RD_END, RD_NEW, "readElement-rewrite",
        [("Napi::Value Mac_readElement", 1),
         ("selected_text_range", 2),  # 注释 1 处 + o.Set 1 处
         ("AxTitleOrDescription", 1),
         ('o.Set("ownerPid"', 1)])
    src = replace_span(
        src, EAP_START, EAP_END, EAP_NEW, "elementAtPoint-rewrite",
        [("CGPreflightScreenCaptureAccess", 1),
         ("AxTitleOrDescription", 1),
         ('o.Set("actions"', 1),
         ("g_axhCap", 1)])
    with open(GEN, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {GEN}: 5 hunks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
