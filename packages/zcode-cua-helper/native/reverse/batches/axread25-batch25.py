#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""axread 域（AX 读模型）代码轴对齐（批次 25，2026-11-24）——axread25-batch25.py

基准：官方 3.19.1 ax_native.node（sha256 前缀 cfb4cd98194cdea6，1,088,928B）逐函数反汇编
（/tmp/cua-parity/off.dis；地址均为该二进制）。本批全部为 [S] 静态对读结论——取证时
屏幕锁屏、主会话回归在跑，未做运行时行为验证；地址与推断级标注见同名 .md。

修改（按函数）：
  ListApplications@0x6f5c      name/bundle_id 的 NSString 为 nil → napi null（旧稿空串）；
                               emplace 结果位不判（旧稿 .second 为假即跳）；active 加
                               frontPid>0 前置。第二段（CGWindowList 属主扫描）经 [E] 探针
                               判定为官方死段（x1 未定参残留=4 → 查找恒 nil），不补
  CopyStringAttr@0x2d47c       按属性名写诊断 op（AXRole=8…AXValue=0xf）；非 CFString
                               成功值=返回 false 且出参不动（旧稿 true+空串）
  CopyBoolAttr@0x2dd54         仅 CFBoolean 取值（删旧稿 CFNumber 分支）；诊断 op 0x12/13/14
  CopyOptionalBoolAttr@0x3932c 非 CFBoolean 成功值 has=false（旧稿恒 true）
  CopyPoint/CopySize           入口诊断 op 0x10/0x11
  CopyActions@0x393d0          CFString 类型门 + LimitSnapshotText(0x400, visited) +
                               visited 账本语义 + 诊断 op 0x1b
  ReadBoolAttrTri@0x42eac      非 CFBoolean → -1（删旧稿 CFNumber 分支）
  BuildElement@0x3cf64         bounds 四分量 int 化；ownerPid=第 3 参 pid；ref 空时
                               StoreToken(el,pid)；selected 改经 CopyOptionalBoolAttr；
                               AXValue 读前诊断 op 0xf
  ReadElement@0xcf20           pid 取句柄表 Entry.pid；焦点元素传 BuildElement 后释放
  ElementAtPoint@0xd414        补 WarmAccessibilityTree(app,pid,INT64_MAX)；注册 pid
  CollectElementSnapshot       title 解析序改官方（去 AXMenu 父标题、titleUI 先 Value 后
                               Title、Help 先于 Identifier）；文本账本门；default_action
                               三源置位；actions 回退真收；owner_pid 回落 pid；递归 pid 透传
  CollectCaptureAppSnapshot    函数体内信任门+早期身份门；focused 回落 AXFocused；
                               AXDefaultButton 解析并透传；选窗级联收口 CopyBestWindow；
                               菜单栏段 pid 透传
  CopyBestWindow@0x32094       补 AXFocusedWindow 级 + 诊断 op 0x16/0x17/0x18
  PerformAction@0x13168        参数错→illegal_argument；AXPress 诊断/守卫块前置于 press；
                               msSinceKeyboardEnd/axFocusedPidAfterPress/appFrontmostAfterPress
                               改真实读值；pid<1 无 pressFocusDiagnostics 键
  SetValue@0x13ef4             参数错→illegal_argument
  SelectText@0x14340           参数错→illegal_argument；范围校验（有限/整值/len≥0/≤INT32_MAX）
  CopyInteractiveWindowsAtPoint@0x77780  补 Dock/Window Server（layer≥20 且整窗落在含点
                               显示器内）剔除门

用法：
  python3 axread25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2（全量校验后才一次写入）。
"""
import sys

SENTINEL_MARKER = "# [AXREAD25-BATCH25-APPLIED]"
TAG = "[批次25 axread25]"

# ---------------------------------------------------------------------------
# (名称, 期望次数, 旧文本, 新文本)——旧文本全文精确匹配
# ---------------------------------------------------------------------------
EXACT_OPS = []


def op(name, want, old, new):
    EXACT_OPS.append((name, want, old, new))


# —— AR25-1 ListApplications ------------------------------------------------
op("ListApplications", 1, r'''  const int32_t frontPid = LiveFrontmostPid();
  for (NSRunningApplication *app in [NSWorkspace sharedWorkspace].runningApplications) {
    if (app.activationPolicy != NSApplicationActivationPolicyRegular) continue;
    if (app.terminated) continue;
    int32_t pid = static_cast<int32_t>(app.processIdentifier);
    if (pid < 1) continue;
    if (kill(pid, 0) != 0 && errno != EPERM) continue;  // [S] ESRCH 死进程剔除
    if (!seenPids.insert(pid).second) continue;         // [S] pid 去重
    Napi::Object o = Napi::Object::New(env);
    o.Set("pid", (double)(pid));
    o.Set("name", Napi::String::New(env, app.localizedName ? app.localizedName.UTF8String : ""));
    o.Set("bundle_id", Napi::String::New(env, app.bundleIdentifier ? app.bundleIdentifier.UTF8String : ""));
    o.Set("active", Napi::Boolean::New(env, pid == frontPid));  // [S] 0x74d8
    arr[i++] = o;
  }
  return arr;
}
''', r'''  const int32_t frontPid = LiveFrontmostPid();
  for (NSRunningApplication *app in [NSWorkspace sharedWorkspace].runningApplications) {
    if (app.activationPolicy != NSApplicationActivationPolicyRegular) continue;
    if (app.terminated) continue;
    int32_t pid = static_cast<int32_t>(app.processIdentifier);
    if (pid < 1) continue;
    if (kill(pid, 0) != 0 && errno != EPERM) continue;  // [S] ESRCH 死进程剔除
    // ''' + TAG + r''' [S] 0x7128 emplace 的 inserted 位（w1）在 0x712c 即被 add x1 覆写、
    // 无任何测试——本段只登记不去重（runningApplications 本无重复 pid，行为面不变；
    // 旧稿 .second 为假即跳）。
    seenPids.insert(pid);
    // ''' + TAG + r''' [S] 条目四键（0x71a8-0x7578）：键序 pid/name/bundle_id/active；
    // name/bundle_id 在 NSString 为 nil 时发 napi null（0x727c/0x73c8 napi_get_null
    // ——旧稿发空串）；active=frontPid>0 && pid==frontPid（0x74b4 cmp #0/cset gt +
    // 0x74d8 cset eq）。
    Napi::Object o = Napi::Object::New(env);
    o.Set("pid", (double)(pid));
    o.Set("name", app.localizedName != nil
                      ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)
                      : (Napi::Value)env.Null());
    o.Set("bundle_id", app.bundleIdentifier != nil
                           ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)
                           : (Napi::Value)env.Null());
    o.Set("active", Napi::Boolean::New(env, frontPid > 0 && pid == frontPid));
    arr[i++] = o;
  }
  // ''' + TAG + r''' [S][官方死段·未补] 0x7608-0x7c6c 另有第二段：CGWindowListCopyWindowInfo
  //（mov w0,#0x11 = OnScreenOnly|ExcludeDesktopElements, 0）逐窗取 kCGWindowOwnerPID →
  // seen 查找 → runningApplicationWithProcessIdentifier: → isTerminated/pid<1/kill/
  // activationPolicy 门 → 同形条目续排。但 0x77bc 发送前 x1 没有任何置位指令（最近写点
  // 0x76c8 mov w1,#0x4 是 CFNumberGetValue 的类型实参，其后到发送点之间无写）——实参是
  // 寄存器残留值。[E] 本机探针（同型调用 CFNumberGetValue(v, SInt64, &out) 后读 x1）：
  // 16 个窗口属主数值的残留恒为 4，pid 4 非存活应用 → 查找恒 nil → 第二段恒不产出条目
  //（与矩阵 R/listApplications exact 相符）。按有效行为不补该段——补「按意图传属主 pid」
  // 的实现在官方恒空转处反而可能多列条目；其它系统版本若残留值不同，需以该版本 [E] 重建。
  return arr;
}
''')

# —— AR25-2 bounds 分量取整（BoundsArray 前置 helper） -------------------------
op("bounds-int-helpers", 1, r'''static Napi::Array BoundsArray(Napi::Env env, const double b[4]) {
  Napi::Array a = Napi::Array::New(env, 4);
''', r'''// ''' + TAG + r''' [S] 官方 bounds 分量取整两形态（BoundsArray@0x2d97c 与 BuildElement
// 0x3d3dc-0x3d684 内联体逐指令同款）：
//  坐标 x/y（0x2da18-0x2da58）：|位型|>DBL_MAX（NaN/Inf）→0；否则上钳 INT32_MAX（fcmp gt +
//  fcsel）、下钳 INT32_MIN（fmaxnm）→ fcvtzs w（向零截断、int32 饱和）。
//  尺寸 w/h（0x2db7c-0x2dbc0）：位型判 v>0 且有限（负值/±0/NaN/Inf → 0）→ min(v, INT32_MAX)
//  → fcvtzs w。
static int32_t AxBoundCoordToInt(double v) {
  if (!std::isfinite(v)) return 0;
  if (v > 2147483647.0) v = 2147483647.0;
  if (v < -2147483648.0) v = -2147483648.0;
  return (int32_t)v;
}
static int32_t AxBoundExtentToInt(double v) {
  if (!(v > 0.0) || !std::isfinite(v)) return 0;
  if (v > 2147483647.0) v = 2147483647.0;
  return (int32_t)v;
}
static void AxBoundsToIntInPlace(double b[4]) {
  b[0] = (double)AxBoundCoordToInt(b[0]);
  b[1] = (double)AxBoundCoordToInt(b[1]);
  b[2] = (double)AxBoundExtentToInt(b[2]);
  b[3] = (double)AxBoundExtentToInt(b[3]);
}
static Napi::Array BoundsArray(Napi::Env env, const double b[4]) {
  Napi::Array a = Napi::Array::New(env, 4);
''')

# —— bounds 四处 (double)(long) 截断改官方两形态 --------------------------------
op("ListWindows-bounds-ax", 1, r'''      for (int bi = 0; bi < 4; bi++) b[bi] = (double)(long)b[bi];
      o.Set("bounds", BoundsArray(env, b));
''', r'''      AxBoundsToIntInPlace(b);  // ''' + TAG + r''' [S] BoundsArray@0x2d97c 两形态取整
      o.Set("bounds", BoundsArray(env, b));
''')
op("ListWindows-bounds-cg", 1, r'''    for (int bi = 0; bi < 4; bi++) b[bi] = (double)(long)b[bi];
    o.Set("bounds", BoundsArray(env, b));
''', r'''    AxBoundsToIntInPlace(b);  // ''' + TAG + r''' [S] 0xaca4 BoundsArray 两形态取整
    o.Set("bounds", BoundsArray(env, b));
''')
op("CES-bounds", 1, r'''  for (int i = 0; i < 4; i++) b[i] = (double)(long)b[i];
  d.bounds = {(int)b[0], (int)b[1], (int)b[2], (int)b[3]};  // [T] array<int,4>@0xb0（截断后同值）
''', r'''  AxBoundsToIntInPlace(b);  // ''' + TAG + r''' [S] 0x358bc-0x3599c 两形态取整（x/y 钳位、w/h ≤0→0）
  d.bounds = {(int)b[0], (int)b[1], (int)b[2], (int)b[3]};  // [T] array<int,4>@0xb0（截断后同值）
''')
op("CCAS-bounds-ax", 1, r'''    for (int i = 0; i < 4; i++) b[i] = (double)(long)b[i];  // [E] fcvtzs 取整同树节点
''', r'''    AxBoundsToIntInPlace(b);  // ''' + TAG + r''' [S] 0x2f0ac-0x2f1b4 两形态取整
''')
op("CCAS-bounds-cg", 1, r'''    memcpy(b, cgB, sizeof(double) * 4);
    cgOnscreen = cgOn;
''', r'''    memcpy(b, cgB, sizeof(double) * 4);
    AxBoundsToIntInPlace(b);  // ''' + TAG + r''' [S] 官方取整段（0x2f0ac-0x2f1b4）在选源之后，cg-only 同过
    cgOnscreen = cgOn;
''')

# —— AR25-3 CopyStringAttr + 诊断 op helper ---------------------------------
op("CopyStringAttr", 1, r'''static bool CopyStringAttr(AXUIElementRef el, CFStringRef attr, std::string &out) {  // C1SYM12：官方 CopyStringAttr(..., STR&) 引用出参形态
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return false;
  CFStringRef s = (CFStringRef)v;
  std::string r = (CFGetTypeID(v) == CFStringGetTypeID()) ? CFStringToStd(s) : "";
  CFRelease(v);
  out = r;  // C1SYM12：引用出参（旧 null 门无 nullptr 调用点，grep 证实）
  return true;
}
''', r'''static inline void DroraDiagSetOp(uint8_t op);  // ''' + TAG + r''' 前向声明（定义在 AxCaptureDiagnosticState 段，晚于本段）
// ''' + TAG + r''' [S] 官方 CopyStringAttr@0x2d47c 入口按属性名写诊断 op（CFEqual×7 链
// 0x2d4a8-0x2d5e4：AXRole=8/AXSubrole=9/AXTitle=0xa/AXDescription=0xb/AXHelp=0xd/
// AXIdentifier=0xe/AXValue=0xf，其余属性不写；写点 strb [state+0x19] 0x2d608）——
// captureAppDiagnostic.lastOperation 在逐属性回退路径上的码位来源（旧稿缺：回退路径
// 读超时后 lastOperation 停留在前一码位）。
static inline void AxDiagOpForStringAttr(CFStringRef attr) {
  int op = 0;
  if (CFEqual(attr, CFSTR("AXRole"))) op = 8;
  else if (CFEqual(attr, CFSTR("AXSubrole"))) op = 9;
  else if (CFEqual(attr, CFSTR("AXTitle"))) op = 0xa;
  else if (CFEqual(attr, CFSTR("AXDescription"))) op = 0xb;
  else if (CFEqual(attr, CFSTR("AXHelp"))) op = 0xd;
  else if (CFEqual(attr, CFSTR("AXIdentifier"))) op = 0xe;
  else if (CFEqual(attr, CFSTR("AXValue"))) op = 0xf;
  else return;
  DroraDiagSetOp((uint8_t)op);
}
// ''' + TAG + r''' [S] 官方 CopyBoolAttr@0x2dd74-0x2de10：AXEnabled=0x12 / AXFocused=0x13 /
// AXMain=0x14，其余属性不写。
static inline void AxDiagOpForBoolAttr(CFStringRef attr) {
  if (CFEqual(attr, CFSTR("AXEnabled"))) DroraDiagSetOp(0x12);
  else if (CFEqual(attr, CFSTR("AXFocused"))) DroraDiagSetOp(0x13);
  else if (CFEqual(attr, CFSTR("AXMain"))) DroraDiagSetOp(0x14);
}
static bool CopyStringAttr(AXUIElementRef el, CFStringRef attr, std::string &out) {  // C1SYM12：官方 CopyStringAttr(..., STR&) 引用出参形态
  AxDiagOpForStringAttr(attr);  // ''' + TAG + r''' [S] 0x2d49c-0x2d608
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return false;
  const bool isStr = CFGetTypeID(v) == CFStringGetTypeID();
  if (isStr) out = CFStringToStd((CFStringRef)v);  // [S] 0x2d644-0x2d670：仅 CFString 写出参（C1SYM12 引用出参）
  CFRelease(v);
  return isStr;  // ''' + TAG + r''' [S] 0x2d640 cset：非 CFString 的成功值=返回 false 且出参不动（旧稿 true+空串）
}
''')

# —— AR25-4 ReadBoolAttrTri（官方 0x42eac 无 CFNumber 分支，非 CFBoolean → -1）----
op("ReadBoolAttrTri-noinline", 1, r'''static int ReadBoolAttrTri(AXUIElementRef el, CFStringRef attr) {
''', r'''__attribute__((noinline)) static int ReadBoolAttrTri(AXUIElementRef el, CFStringRef attr) {  // ''' + TAG + r''' 官方 0x42eac 独立 t 符号（瘦身后在 -O3 下被全内联消隐，钉住外联发射）
''')
op("ReadBoolAttrTri", 1, r'''  int r = 0;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v) ? 1 : 0;
  else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
    int i = 0; CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, &i); r = i != 0 ? 1 : 0;
  }
  CFRelease(v);
  return r;
''', r'''  // ''' + TAG + r''' [S] 官方 ReadBoolAttrTri@0x42eac：err/值空/非 CFBoolean → -1
  //（0x42f14 mov w19,#-1），CFBoolean → 0/1；无 CFNumber 分支（旧稿有且非布尔返回 0）。
  int r = -1;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v) ? 1 : 0;
  CFRelease(v);
  return r;
''')

# —— AR25-5 CopyOptionalBoolAttr ---------------------------------------------
op("CopyOptionalBoolAttr", 1, r'''  if (AxCopyAttr(el, attr, &v)) {
    if (CFGetTypeID(v) == CFBooleanGetTypeID()) r.value = CFBooleanGetValue((CFBooleanRef)v);
    CFRelease(v);
    r.has = true;
  }
  return r;
''', r'''  // ''' + TAG + r''' [S] 0x39340-0x39344：官方函数体不读形参 attr，恒读 "AXSelected"
  //（cfstring@0xb5a18）；现有两个调用点均传 AXSelected，值面不变。
  (void)attr;
  if (AxCopyAttr(el, CFSTR("AXSelected"), &v)) {
    const bool isBool = CFGetTypeID(v) == CFBooleanGetTypeID();
    if (isBool) r.value = CFBooleanGetValue((CFBooleanRef)v);
    CFRelease(v);
    r.has = isBool;  // ''' + TAG + r''' [S] 0x3937c b.ne→0x393ac：非 CFBoolean 成功值 has=false（旧稿恒 true）
  }
  return r;
''')

# —— AR25-6 CopyBoolAttr ------------------------------------------------------
op("CopyBoolAttr", 1, r'''static bool CopyBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return dflt;
  bool r = dflt;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v);
  else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
    int i = 0; CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, &i); r = i != 0;
  }
  CFRelease(v);
  return r;
}
''', r'''static bool CopyBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {
  AxDiagOpForBoolAttr(attr);  // ''' + TAG + r''' [S] 0x2dd74-0x2de10
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return dflt;
  bool r = dflt;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v);
  CFRelease(v);
  return r;  // ''' + TAG + r''' [S] 0x2de44 b.ne→0x2de58：仅 CFBoolean 取值，其余（含 CFNumber）回落缺省——旧稿多一条 CFNumber 分支
}
''')

# —— AR25-7 CopyPoint/CopySize 诊断 op ---------------------------------------
op("CopyPoint-diag", 1, r'''__attribute__((noinline)) static bool CopyPoint(AXUIElementRef el, CGPoint &out) {
  CFTypeRef v = nullptr;
''', r'''__attribute__((noinline)) static bool CopyPoint(AXUIElementRef el, CGPoint &out) {
  DroraDiagSetOp(0x10);  // ''' + TAG + r''' [S] 0x2d764-0x2d780：copy_attribute:AXPosition
  CFTypeRef v = nullptr;
''')
op("CopySize-diag", 1, r'''__attribute__((noinline)) static bool CopySize(AXUIElementRef el, CGSize &out) {
  CFTypeRef v = nullptr;
''', r'''__attribute__((noinline)) static bool CopySize(AXUIElementRef el, CGSize &out) {
  DroraDiagSetOp(0x11);  // ''' + TAG + r''' [S] 0x2d830-0x2d84c：copy_attribute:AXSize
  CFTypeRef v = nullptr;
''')

# —— AR25-8 CopyActions -------------------------------------------------------
op("CopyActions", 1, r'''__attribute__((noinline)) static std::vector<std::string> CopyActions(AXUIElementRef el,
                                                                     size_t *visited) {
  (void)visited;  // 形态位（官方计数语义无二进制细证）
  std::vector<std::string> names;
  CFArrayRef arr = nullptr;
  if (el != nullptr && AXUIElementCopyActionNames(el, &arr) == kAXErrorSuccess && arr != nullptr) {
    CFIndex n = CFArrayGetCount(arr);
    if (n > 64) n = 64;  // [S] 官方截断门
    for (CFIndex i = 0; i < n; i++)
      names.push_back(CFStringToStd((CFStringRef)CFArrayGetValueAtIndex(arr, i)));
    CFRelease(arr);
  }
  return names;
}
''', r'''static void LimitSnapshotText(std::string &s, size_t limit, size_t *budget);  // ''' + TAG + r''' 前向声明（定义在 LimitSnapshotText 段，晚于本段）
// ''' + TAG + r''' [S] 官方 CopyActions@0x393d0 全函数：入口诊断 op=0x1b
//（copy_action_names，0x393f4-0x39410）；逐项 CFString 类型门（0x3947c-0x39490，非
// CFString 项跳过不收）→ CFStringToStd → LimitSnapshotText(0x400, visited)
//（0x394ac/0x39528）；visited 非空时即文本账本指针——账本为 0 即止（0x394dc-0x394e0）
// 且每项按串长递减；上限 min(count,64)（0x39444 csel）。旧稿无类型门/Limit，
// visited 为弃置形态位。
__attribute__((noinline)) static std::vector<std::string> CopyActions(AXUIElementRef el,
                                                                     size_t *visited) {
  DroraDiagSetOp(0x1b);
  std::vector<std::string> names;
  CFArrayRef arr = nullptr;
  if (el != nullptr && AXUIElementCopyActionNames(el, &arr) == kAXErrorSuccess && arr != nullptr) {
    const CFIndex n = CFArrayGetCount(arr);
    for (CFIndex i = 0; i < n && i < 64; i++) {  // [S] 官方截断门
      if (visited != nullptr && *visited == 0) break;  // [S] 0x394dc 账本燃尽即止
      const void *item = CFArrayGetValueAtIndex(arr, i);
      if (item == nullptr || CFGetTypeID(item) != CFStringGetTypeID()) continue;  // [S] 0x39480-0x39490
      std::string name = CFStringToStd((CFStringRef)item);
      LimitSnapshotText(name, 0x400, visited);  // [S] 0x394ac/0x39528
      names.push_back(std::move(name));
    }
    CFRelease(arr);
  }
  return names;
}
''')

# —— AR25-9 删除无消费者的 AxEnabledFlag / AxFocusedFlag（回退路径改走 CopyBoolAttr）----
op("drop-AxFocusedFlag+AxEnabledFlag", 1, r'''  b[0] = p.x; b[1] = p.y; b[2] = sz.width; b[3] = sz.height;
  return true;
}
static bool AxFocusedFlag(AXUIElementRef el) {
  // [E] AXColumn 全属性 cannot-complete 而官方 focused=true（其余角色错误默认 false）
  CFTypeRef v = nullptr;
  if (AxCopyAttr(el, kAXFocusedAttribute, &v)) {
    bool r = false;
    if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v);
    CFRelease(v);
    return r;
  }
  return false;
}
static bool AxEnabledFlag(AXUIElementRef el) {
  // [E] AXColumn 属性读取 cannot-complete，官方稳定输出 enabled=true/focused=false；
  // [E] 2026-11-20 全 JSON 对照补正：AXRow/AXCell/AXGroup 等读失败时官方亦恒
  // enabled=true（Finder 721 525 处、iTerm 69857 全树 enabled 官方 true/我们 false），
  // 读失败默认值实为 true；读成功且值为 false 时仍输出 false
  std::string t;
  if (CopyStringAttr(el, kAXRoleAttribute, t) && t == "AXColumn") return true;
  return CopyBoolAttr(el, kAXEnabledAttribute, true);
}
''', r'''  b[0] = p.x; b[1] = p.y; b[2] = sz.width; b[3] = sz.height;
  return true;
}
''')

# —— AR25-10 BuildElement -----------------------------------------------------
op("BuildElement-fwd-StoreToken", 1, r'''__attribute__((noinline)) static Napi::Object BuildElement(
    Napi::Env env, AXUIElementRef el, int kind, int *registered, int withChildren,
''', r'''static std::string StoreToken(AXUIElementRef el, int pidCtx, std::optional<uint64_t> token);  // ''' + TAG + r''' 前向声明（定义在句柄注册表段，晚于本函数）
__attribute__((noinline)) static Napi::Object BuildElement(
    Napi::Env env, AXUIElementRef el, int kind, int *registered, int withChildren,
''')
op("BuildElement-pid", 1, r'''  (void)kind; (void)registered; (void)withChildren; (void)deadline; (void)extra;
''', r'''  (void)registered; (void)withChildren; (void)deadline; (void)extra;
  const int pid = kind;  // ''' + TAG + r''' [S] 官方第 3 参 int=pid：ownerPid 来源（0x3dae0 ldr w1,[sp,#0x14]）
                        // 与 ref 为空时 StoreToken 的 pid 实参（0x3d054 ldr w2,[sp,#0x14]）
''')
op("BuildElement-ref", 1, r'''  o.Set("ref", Napi::String::New(env, ref));
''', r'''  // ''' + TAG + r''' [S] 0x3d014-0x3d060：ref 非空原样回传；ref 为空 → StoreToken(el, pid)
  // 新注册（旧稿恒原样回传，注册由调用方 ElementAtPoint 自行完成且 pid 实参传 0）。
  std::string refOut = ref;
  if (refOut.empty()) refOut = StoreToken(el, pid, std::optional<uint64_t>());
  o.Set("ref", Napi::String::New(env, refOut));
''')
op("BuildElement-value-diag", 1, r'''  CFTypeRef v = nullptr;
  if (AxCopyAttr(el, kAXValueAttribute, &v)) {
    std::string coerced;
''', r'''  DroraDiagSetOp(0xf);  // ''' + TAG + r''' [S] 0x3d2a4-0x3d2c0：AXValue 读前 op=0xf（copy_attribute:AXValue）
  CFTypeRef v = nullptr;
  if (AxCopyAttr(el, kAXValueAttribute, &v)) {
    std::string coerced;
''')
op("BuildElement-bounds", 1, r'''  double b[4] = {0, 0, 0, 0};  // [S] bounds 恒发；Position/Size 读失败分量 0
  AxFrameAttr(el, b);
  o.Set("bounds", BoundsArray(env, b));
''', r'''  double b[4] = {0, 0, 0, 0};  // [S] bounds 恒发；Position/Size 读失败分量 0
  AxFrameAttr(el, b);
  // ''' + TAG + r''' [S] 0x3d3dc-0x3d68c：四分量经 vf_number<int>（napi int32）发出——
  // x/y 非有限→0、钳 [INT32_MIN,INT32_MAX]；w/h ≤0 或非有限→0、上钳 INT32_MAX；均向零
  // 截断（BoundsArray@0x2d97c 同款两形态）。旧稿发 double 原值（小数帧 12.5 vs 官方 12）。
  AxBoundsToIntInPlace(b);
  o.Set("bounds", BoundsArray(env, b));
''')
op("BuildElement-selected", 1, r'''  CFTypeRef sel = nullptr;
  if (AxCopyAttr(el, kAXSelectedAttribute, &sel) && sel != nullptr &&
      CFGetTypeID(sel) == CFBooleanGetTypeID()) {
    o.Set("selected", Napi::Boolean::New(env, CFBooleanGetValue((CFBooleanRef)sel)));
  }
  if (sel != nullptr) CFRelease(sel);
''', r'''  // ''' + TAG + r''' [S] 0x3d7d8 改经 CopyOptionalBoolAttr 承载（官方调用面；语义同：仅成功
  // 读取的 CFBoolean 发键）。
  {
    const OptionalBool sel = CopyOptionalBoolAttr(el, kAXSelectedAttribute);
    if (sel.has) o.Set("selected", Napi::Boolean::New(env, sel.value));
  }
''')
op("BuildElement-ownerPid", 1, r'''  o.Set("ownerPid", (double)(AxPidOf(el)));
''', r'''  o.Set("ownerPid", (double)(pid));  // ''' + TAG + r''' [S] 0x3dae0：第 3 参 pid（readElement=句柄表
                                       // Entry.pid / elementAtPoint=命中元素 pid），非 GetPid 现查
''')

# —— AR25-11 ReadElement ------------------------------------------------------
op("ReadElement", 1, r'''  AXUIElementRef el = axRef.element;
  const std::string ref = info[0].As<Napi::String>().Utf8Value();  // 回传原 ref（BuildElement 第 6 参）
  std::string s;
  if (!CopyStringAttr(el, kAXRoleAttribute, s)) return env.Null();  // [S] role 失败→null
  int32_t pid = AxPidOf(el);  // [S] 官方副作用块：预热目标 app 焦点元素
  if (pid > 0) {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (app != nullptr) {
      AXUIElementRef focusedEl = CopyAppFocusedElement(app);
      if (focusedEl != nullptr) {
        // 仅触发远端属性同步（官方 0xd15c 类型检查后同样仅释放，不进载荷）
        CFRelease(focusedEl);
      }
      CFRelease(app);
    }
  }
  return BuildElement(env, el, 0, nullptr, 0, ref,
                      std::chrono::steady_clock::now() + std::chrono::seconds(5), nullptr);
}
''', r'''  AXUIElementRef el = axRef.element;
  // ''' + TAG + r''' [S] 0xd0d4 ldr w21,[entry+0x30]：pid 取句柄表 Entry.pid（非
  // AXUIElementGetPid(el) 现查）——作 BuildElement 第 3 参（ownerPid 来源）与焦点元素
  // 预热的 CreateApplication 实参。
  const int32_t pid = AxEntryPidOf(info[0]);
  const std::string ref = info[0].As<Napi::String>().Utf8Value();  // 回传原 ref（BuildElement 第 6 参）
  std::string s;
  if (!CopyStringAttr(el, kAXRoleAttribute, s)) return env.Null();  // [S] role 失败→null
  // ''' + TAG + r''' [S] 0xd11c-0xd178 预热块：CreateApplication(pid)（null 跳过读）→ 读
  // "AXFocusedUIElement" → 类型门 AXUIElementGetTypeID（异型释放置空）→ 焦点元素作为第 8
  // 参传 BuildElement（官方 BuildElement 体内不读 x7）→ 返回后释放（0xd1a8-0xd1b4）→
  // app 元素释放（0xd1bc）。deadline=now+0x100002A05F200ns（0xd178-0xd190 逐位；注册
  // 计数为 1 时 BuildElement 不读 deadline）。旧稿：GetPid 现查 + pid>0 门 + 预热后
  // 立即释放 + now+5s。
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementRef focusedEl = app != nullptr ? CopyAppFocusedElement(app) : nullptr;
  Napi::Object result = BuildElement(
      env, el, pid, nullptr, 0, ref,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(0x100002A05F200LL), focusedEl);
  if (focusedEl != nullptr) CFRelease(focusedEl);
  if (app != nullptr) CFRelease(app);
  return result;
}
''')
op("ReadElement-AxEntryPidOf", 1, r'''Napi::Value ReadElement(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
''', r'''// ''' + TAG + r''' [S] 0xd0d4：句柄表条目 pid（官方 find 命中后 ldr w21,[node+0x30]）；
// 表项在 ResolveRef 与本读之间不会消失（deadline 恒 max，过期清理恒空转）。
static int32_t AxEntryPidOf(const Napi::Value &ref) {
  const std::string key = ref.As<Napi::String>().Utf8Value();
  std::lock_guard<std::mutex> lock(g_axRefLock);
  const auto it = g_axRefMap.find(key);
  return it != g_axRefMap.end() ? it->second.pid : 0;
}
Napi::Value ReadElement(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
''')

# —— AR25-12 ElementAtPoint ---------------------------------------------------
op("ElementAtPoint", 1, r'''  // [S] 官方命中后预热块（0xd8a8-0xd8e8）：CreateApplication(pid)+
  // WarmAccessibilityTree@0x2bf88+CopyAppFocusedElement@0x316d8。焦点元素副作用读
  // 照做；WarmAccessibilityTree（~5.3KB 递归树预热）未复刻——无可观测载荷差异
  // （双 addon 全量对照一致），见 batches/read_element_node_shape.md limitation
  {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (app != nullptr) {
      // [S] 批次14：官方形 CopyAppFocusedElement(app) 承载（读+释放副作用面不变）。
      AXUIElementRef focused = CopyAppFocusedElement(app);
      if (focused != nullptr) CFRelease(focused);
      CFRelease(app);
    }
  }
''', r'''  // ''' + TAG + r''' [S] 官方命中后预热块（0xd8a8-0xd8e8）两段：
  // ① CreateApplication(pid) 非空 → WarmAccessibilityTree(app, pid, INT64_MAX)
  //   （0xd8bc mov x2,#0x7fffffffffffffff；返回值不消费）→ 释放。旧稿未复刻——官方
  //   该件为两属性置位+launch-key 缓存（非递归树遍历），其返回的「首拍」位决定后续
  //   captureApp 是否执行 WaitForChildrenStableUntil，缺失会令 elementAtPoint 之后的
  //   captureApp 仍按首拍等待。
  // ② now() → CreateApplication(pid) → CopyAppFocusedElement(app)（焦点元素保留至
  //   BuildElement 之后）→ BuildElement(env, hit, pid, &flag=1, 0, ref="", deadline,
  //   focused)：ref 为空由 BuildElement 内 StoreToken(hit, pid) 新注册。
  // 尾序（0xd950-0xd96c）：释放 hit → focused → app。
  {
    AXUIElementRef warmApp = AXUIElementCreateApplication(pid);
    if (warmApp != nullptr) {
      (void)WarmAccessibilityTree(warmApp, pid, std::chrono::steady_clock::time_point::max());
      CFRelease(warmApp);
    }
  }
''')
op("ElementAtPoint-register", 1, r'''  // [kuaizhao15] 官方形：注册经 StoreToken(el, pid, optional) 入表（mutex 内
  // CFRetain+计数器——axh-N 序列与旧 vector 序号一比一不变）；hit 原 Copy +1
  // 本地释放，表内 StoreToken 持有（移交语义，引用总数不变）。
  const std::string newRef = StoreToken(hit, 0, std::optional<uint64_t>());
  CFRelease(hit);
  // [S] 官方载荷=BuildElement w4=0（0xd934），ref 由 StoreToken 新注册回传
  return BuildElement(env, hit, 0, nullptr, 0, newRef,
                      std::chrono::steady_clock::now() + std::chrono::seconds(5), nullptr);
}
''', r'''  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(0x100002A05F200LL);  // [S] 0xd90c-0xd920
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementRef focusedEl = app != nullptr ? CopyAppFocusedElement(app) : nullptr;
  Napi::Object result =
      BuildElement(env, hit, pid, nullptr, 0, std::string(), deadline, focusedEl);
  CFRelease(hit);
  if (focusedEl != nullptr) CFRelease(focusedEl);
  if (app != nullptr) CFRelease(app);
  return result;
}
''')

# —— AR25-13 CollectElementSnapshot ------------------------------------------
op("CES-pidCtx", 1, r'''  (void)pidCtx;    // 形态位：官方透传 StoreToken(int)（我方注册表无 pid 语义差）
''', r'''  // ''' + TAG + r''' [S] pidCtx 即官方第 2 参 int pid：StoreToken 注册 ctx（0x34a58
  // ldr w2,[sp,#0x4c]）、owner_pid 回落值（0x34aa8-0x34aac csel）与递归透传（0x361dc
  // ldr w2,[sp,#0x4c]）——旧稿弃置且调用方恒传 0（句柄表 Entry.pid 全为 0）。
''')
op("CES-defaultButton", 1, r'''  (void)outDefaultButton;  // 形态位：官方 AXDefaultButton 所有权外移槽（批次10 注 3117 登记）
''', r'''  // ''' + TAG + r''' [S] outDefaultButton 即官方栈参 AXUIElementRef（0x34ab4 ldr x8,[x29,#0x10]）：
  // 窗口段传选中窗/应用元素的 AXDefaultButton（0x2f2ec-0x2f388），菜单栏段传空
  //（0x325d8/0x3279c str xzr）；本节点与之 CFEqual 即 default_action=true。
''')
op("CES-textBudgetOk", 1, r'''  size_t *textBudget = g_snapTextLedger;
''', r'''  size_t *textBudget = g_snapTextLedger;
  // ''' + TAG + r''' [S] 官方 x7 文本账本指针门（每段文本读前置：指针空或 *ptr==0 即跳过该
  // 属性——0x34cbc/0x34cc8/0x34e5c/0x350b8/0x352ac/0x35424/0x35548/0x35674 同型）；旧稿
  // 无门，账本燃尽后仍「读成功」并经 Limit 截成空串。函数头注「官方 x7/sp+0xb0
  // 槽位语义未定谳 [I]」自本批定谳：x7 即快照级文本账本指针（调用点 0x2f480
  // add x7,sp,#0xb0、递归 0x361ec mov x7,x21；初值 0x2ebb0 mov #0x400000）。
  const auto textBudgetOk = [textBudget]() -> bool {
    return textBudget != nullptr && *textBudget != 0;
  };
''')

# —— AR25-14 CollectCaptureAppSnapshot ---------------------------------------
op("CCAS-diag-phase6", 1, r'''  DroraDiagSetOp(5);  // [S] cg_window_scan（官方 0x2e984）
''', r'''  DroraDiagSetPhase(6);  // ''' + TAG + r''' [S] 0x2e97c cg_window_scan
  DroraDiagSetOp(5);  // [S] cg_window_scan（官方 0x2e984）
''')
op("CCAS-diag-phase8", 1, r'''  const bool warmChanged = WarmAccessibilityTree(axapp, pid, deadline);
''', r'''  const bool warmChanged = WarmAccessibilityTree(axapp, pid, deadline);
  DroraDiagSetPhase(8);  // ''' + TAG + r''' [S] 0x2ea94 window_resolve
''')
op("CCAS-diag-phase9", 1, r'''    WaitForChildrenStableUntil(elsWin, deadline);
''', r'''    DroraDiagSetPhase(9);  // ''' + TAG + r''' [S] 0x2eb64 window_stabilize
    WaitForChildrenStableUntil(elsWin, deadline);
''')
op("CCAS-diag-phaseA", 1, r'''  if (elsWin != nullptr) {
    // [S+二进制] duqu24-batch24 G8 勘误：官方 window.bounds=选中窗自身 AX frame
''', r'''  if (elsWin != nullptr) {
    DroraDiagSetPhase(0xa);  // ''' + TAG + r''' [S] 0x2ec2c window_metadata（仅 AX 窗路径）
    // [S+二进制] duqu24-batch24 G8 勘误：官方 window.bounds=选中窗自身 AX frame
''')
op("CCAS-diag-op1e", 1, r'''    uint32_t fwid = 0;
    if (std::chrono::steady_clock::now() < deadline &&
        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {
''', r'''    DroraDiagSetOp(0x1e);  // ''' + TAG + r''' [S] 0x2efac get_window_id
    uint32_t fwid = 0;
    if (std::chrono::steady_clock::now() < deadline &&
        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {
''')
op("CCAS-diag-phaseB", 1, r'''  if (elsWin != nullptr) {
    CFTypeRef contents = nullptr;
''', r'''  if (elsWin != nullptr) {
    DroraDiagSetPhase(0xb);  // ''' + TAG + r''' [S] 0x2f39c tree_traversal（els children 读前）
    DroraDiagSetOp(0x15);    // [S] 0x2f3a8 copy_attribute:AXChildren
    CFTypeRef contents = nullptr;
''')
op("CCAS-early-gates", 1, r'''  DroraDiagSetPhase(3);
  DroraDiagSetOp(2);
  // [S] 快照级文本账本（官方 0x2ebb0 mov w8,#0x400000 → sp+0xb0，贯穿传
''', r'''  DroraDiagSetPhase(3);
  DroraDiagSetOp(2);
  // ''' + TAG + r''' [S] 0x2e800-0x2e860 信任探测：AXIsProcessTrustedWithOptions({prompt:false})
  // 假 → 0x2ea34 空快照（*out=null）。导出层 AxTrustedNoPrompt 门（axgate25）已在更前处
  // 拦截同一状态，此处为官方函数体内的同位门。
  if (!AxTrustedNoPrompt()) return d;
  // ''' + TAG + r''' [S] 0x2e87c-0x2e8a0 早期身份门：expectedBundle 非空且
  // LivePidMatchesExpectedBundle 假 → 0x2ea34 空快照（早于 CreateApplication）。旧稿
  // 只有尾部身份门——终值同为 null，但多走完整采集。
  if (!expectedBundle.empty() && !LivePidMatchesExpectedBundle(pid, expectedBundle)) return d;
  // [S] 快照级文本账本（官方 0x2ebb0 mov w8,#0x400000 → sp+0xb0，贯穿传
''')
op("CCAS-drop-inline-focused", 1, r'''  AXUIElementRef focused = nullptr;
  // [E] 官方空窗回落（pid 705 QQLive 实测：focused_error=-25212 → els=仅 menubar 段、
  // window 块走 CG 形态 + empty_capture_reason，不再整体返回 null）
  AXError focusedErr = AXUIElementCopyAttributeValue(axapp, kAXFocusedWindowAttribute, (CFTypeRef *)&focused);
  bool focusedOk = focusedErr == kAXErrorSuccess && focused != nullptr;
''', r'''  // ''' + TAG + r''' [S] 选窗级联整体由 CopyBestWindow(axapp, deadline) 承载（官方 0x2eb34
  // 调用形：AXFocusedWindow→AXMainWindow→AXWindows[0]）——旧稿在调用方内联读
  // AXFocusedWindow（无 AXUIElement 类型门）后再调无 focused 级的 CopyBestWindow。
''')
op("CCAS-cascade", 1, r'''  if (elsWin == nullptr && focusedOk) {
    elsWin = focused;
  } else if (elsWin == nullptr) {
    elsWin = CopyBestWindow(axapp, deadline);  // [T] 官方 0x32094 调用形（+1 引用，尾统一释放）
  }
''', r'''  if (elsWin == nullptr) {
    elsWin = CopyBestWindow(axapp, deadline);  // [S] 官方 0x2eb34 调用形（+1 引用，尾统一释放）
  }
''')
op("CCAS-focused-fallback", 1, r'''    if (std::chrono::steady_clock::now() < deadline) {
      AXUIElementRef fwin2 = nullptr;
      if (AxCopyAttr(axapp, kAXFocusedWindowAttribute, (CFTypeRef *)&fwin2) && fwin2 != nullptr &&
          CFGetTypeID(fwin2) == AXUIElementGetTypeID()) {
        uint32_t fwid2 = 0;
        if (rawSelWinId != 0 && _AXUIElementGetWindow(fwin2, &fwid2) == kAXErrorSuccess &&
            (int32_t)fwid2 == rawSelWinId)
          focusedFlag = true;
      }
      if (fwin2 != nullptr) CFRelease(fwin2);
    }
''', r'''    if (std::chrono::steady_clock::now() < deadline) {
      // ''' + TAG + r''' [S] 0x2f08c-0x2f0a8：focused = CopyFocusedWindowId(app)（AXFocusedWindow
      // → _AXUIElementGetWindow，bit32=成功位）成功且 rawSelWinId!=0 时为 (wid==rawSelWinId)；
      // 否则回落 0x2f2b0：CopyBoolAttr(选中窗, "AXFocused", false)。旧稿无回落恒 false。
      const uint64_t packed = CopyFocusedWindowId(axapp);
      if ((packed & (1ULL << 32)) != 0 && rawSelWinId != 0)
        focusedFlag = (uint32_t)(packed & 0xffffffffULL) == (uint32_t)rawSelWinId;
      else
        focusedFlag = CopyBoolAttr(elsWin, CFSTR("AXFocused"), false);  // [S] 0x2f2c0
    }
''')
op("CCAS-defaultButton", 1, r'''  int32_t childrenErr = 0;     // [S] ax-window-empty-tree 触发时 children_error 实测值
''', r'''  // ''' + TAG + r''' [S] 0x2f2ec-0x2f388 默认按钮解析：先选中窗 AXDefaultButton，为空再取应用
  // 元素 AXDefaultButton（各带 now<deadline 闸）；类型门 AXUIElementGetTypeID（异型释放
  // 置空）；产出经 CollectElementSnapshot 第 9 参透传给窗口段全部节点——节点与之
  // CFEqual 即 default_action=true。旧稿恒传 nullptr（"置位路径未重建"）。
  AXUIElementRef defaultButton = nullptr;
  if (elsWin != nullptr && std::chrono::steady_clock::now() < deadline) {
    CFTypeRef v = nullptr;  // 先取选中窗 AXDefaultButton（0x2f2ec-0x2f324）
    if (AXUIElementCopyAttributeValue(elsWin, CFSTR("AXDefaultButton"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) {
        defaultButton = (AXUIElementRef)v;
      } else {
        CFRelease(v);
      }
    }
    if (defaultButton == nullptr && std::chrono::steady_clock::now() < deadline) {
      v = nullptr;  // 为空再取应用元素 AXDefaultButton（0x2f344-0x2f388）
      if (AXUIElementCopyAttributeValue(axapp, CFSTR("AXDefaultButton"), &v) == kAXErrorSuccess &&
          v != nullptr) {
        if (CFGetTypeID(v) == AXUIElementGetTypeID()) {
          defaultButton = (AXUIElementRef)v;
        } else {
          CFRelease(v);
        }
      }
    }
  }
  int32_t childrenErr = 0;     // [S] ax-window-empty-tree 触发时 children_error 实测值
''')
op("CCAS-els-call", 1, r'''            (AXUIElementRef)k, 0, &winBudget, 1, deadline, 0, &nodesVisited, nullptr, nullptr);
''', r'''            (AXUIElementRef)k, pid, &winBudget, 1, deadline, 0, &nodesVisited, defaultButton,
            nullptr);  // ''' + TAG + r''' [S] 0x2f488-0x2f494：x2=pid、栈参[0]=默认按钮
''')
op("CCAS-window-title-comment", 1, r'''  // window 段：window_id=_AXWindowID；title=CG 窗口名（未授权恒 null）
''', r'''  // window 段：window_id=_AXWindowID；title 来源见下方快照账本段注（[批次25 axread25] 勘正）
''')
op("CCAS-window-title", 1, r'''  // [S] 窗口 title 过 LimitSnapshotText(0x4000, 快照账本)（官方窗口名两 Limit
  // 调用点 0x2ec78/0x2ecac——有 AX 窗路径；cg-only 回落 0x2ebe8 同款）
  bool nameOk = windowId != 0 && CgWindowNameForId(windowId, &wname, nullptr);
  if (nameOk) LimitSnapshotText(wname, 0x4000, &textBudget);  // [S] 0x2ec78/0x2ecac
  d.windowTitleOk = nameOk && !wname.empty();
  d.windowTitle = wname;
''', r'''  // ''' + TAG + r''' [S] 窗口 title 来源：有 AX 窗时=选中窗 AXTitle（0x2ec5c CopyStringAttr，
  // 前置 now<deadline 闸 0x2ec48；读失败不 engage → 序列化 null（0x2fdb0），读成功含空串
  // 即发（0x2fdbc-0x2fdf4））→ LimitSnapshotText(0x4000, 快照账本)（0x2ec78）；无 AX 窗
  //（cg-only）=先行 CG 候选名非空才 Limit（0x2ebc4-0x2ebe8）并发（0x2ebec）。旧稿两路径
  // 恒取 CG 窗口名 kCGWindowName（未授权屏录恒 null；旧注把 0x2ec5c 误读为 CG 名——
  // 官方 AX 窗路径不读 CG 名）。
  bool nameOk = false;
  if (elsWin != nullptr) {
    nameOk = std::chrono::steady_clock::now() < deadline &&
             CopyStringAttr(elsWin, kAXTitleAttribute, wname);
  } else {
    nameOk = windowId != 0 && CgWindowNameForId(windowId, &wname, nullptr) && !wname.empty();
  }
  if (nameOk) LimitSnapshotText(wname, 0x4000, &textBudget);
  d.windowTitleOk = nameOk;
  d.windowTitle = wname;
''')
op("CCAS-menubar-call", 1, r'''  CollectMenuBarElements(axapp, 0, &mbBudget, deadline, 0, &nodesVisited, &d, nullptr);
''', r'''  CollectMenuBarElements(axapp, pid, &mbBudget, deadline, 0, &nodesVisited, &d, nullptr);  // ''' + TAG + r''' [S] 0x2f1ec/0x2f524：x1=pid
''')
op("CCAS-release-bundle-gate", 1, r'''    if (focusedOk) CFRelease(focused);
    if (elsWin != nullptr && elsWin != focused) CFRelease(elsWin);
''', r'''    if (elsWin != nullptr) CFRelease(elsWin);
    if (defaultButton != nullptr) CFRelease(defaultButton);  // ''' + TAG + r'''
''')
op("CCAS-release-tail", 1, r'''  if (focusedOk) CFRelease(focused);  // [E] UAF 修复：focused 生命周期延至 mainFlag 之后
  if (elsWin != nullptr && elsWin != focused) CFRelease(elsWin);  // 级联2/2b 独立持有的源窗
''', r'''  if (elsWin != nullptr) CFRelease(elsWin);  // 选窗级联产物（CopyBestWindow +1 引用）
  if (defaultButton != nullptr) CFRelease(defaultButton);  // ''' + TAG + r''' [S] 0x2f4fc-0x2f504
''')

# —— AR25-15 CopyBestWindow ---------------------------------------------------
op("CopyBestWindow", 1, r'''__attribute__((noinline)) static AXUIElementRef CopyBestWindow(
    AXUIElementRef app, std::chrono::steady_clock::time_point deadline) {
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x320b0
  AXUIElementRef mainW = nullptr;
  if (AxCopyAttr(app, kAXMainWindowAttribute, (CFTypeRef *)&mainW) && mainW != nullptr &&
      CFGetTypeID(mainW) == AXUIElementGetTypeID()) {
    return mainW;  // AxCopyAttr 产出 +1 引用，调用方尾统一释放
  }
  if (mainW != nullptr) CFRelease(mainW);
  if (std::chrono::steady_clock::now() < deadline) {  // [S] 级联闸 0x3219c
    CFTypeRef winsArr = nullptr;
    AXError winsErr = AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &winsArr);
    if (winsErr == kAXErrorSuccess && winsArr != nullptr &&
        CFGetTypeID(winsArr) == CFArrayGetTypeID() &&
        CFArrayGetCount((CFArrayRef)winsArr) >= 1) {
      const void *k0 = CFArrayGetValueAtIndex((CFArrayRef)winsArr, 0);
      if (k0 != nullptr && CFGetTypeID(k0) == AXUIElementGetTypeID()) {
        AXUIElementRef hit = (AXUIElementRef)k0;
        CFRetain(hit);
        CFRelease(winsArr);
        return hit;
      }
    }
    if (winsArr != nullptr) CFRelease(winsArr);
  }
  return nullptr;
}
''', r'''__attribute__((noinline)) static AXUIElementRef CopyBestWindow(
    AXUIElementRef app, std::chrono::steady_clock::time_point deadline) {
  // ''' + TAG + r''' [S] 官方 CopyBestWindow@0x32094 全函数三级联（各步前置 now>=deadline →
  // null 闸 0x320b0/0x3212c/0x3219c；诊断 op 写点 0x320dc=0x16 / 0x32140=0x17 /
  // 0x321b4=0x18）：①AXFocusedWindow（0x320e8）→ ②AXMainWindow（0x3214c）——两步均为
  // 成功+非空+AXUIElement 类型门（异型释放置空 0x3211c/0x3218c）命中即返；③AXWindows
  //（0x321bc）须 CFArray 且 count>=1，取 [0] 类型门通过 → CFRetain（0x32238）→
  // 释放数组返回（0x32260-0x32270）。旧稿缺 ①（由调用方内联承载且无类型门）与三个诊断 op。
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x320b0
  DroraDiagSetOp(0x16);  // [S] 0x320dc
  {
    CFTypeRef v = nullptr;  // ① AXFocusedWindow（0x320e8；成功+非空+类型门，异型释放置空 0x3211c）
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXFocusedWindow"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) return (AXUIElementRef)v;
      CFRelease(v);
    }
  }
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x3212c
  DroraDiagSetOp(0x17);  // [S] 0x32140
  {
    CFTypeRef v = nullptr;  // ② AXMainWindow（0x3214c；同门，异型释放置空 0x3218c）
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXMainWindow"), &v) == kAXErrorSuccess &&
        v != nullptr) {
      if (CFGetTypeID(v) == AXUIElementGetTypeID()) return (AXUIElementRef)v;
      CFRelease(v);
    }
  }
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;  // [S] 级联闸 0x3219c
  DroraDiagSetOp(0x18);  // [S] 0x321b4
  CFTypeRef winsArr = nullptr;
  AXUIElementRef hit = nullptr;
  if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &winsArr) == kAXErrorSuccess &&
      winsArr != nullptr && CFGetTypeID(winsArr) == CFArrayGetTypeID() &&
      CFArrayGetCount((CFArrayRef)winsArr) >= 1) {
    const void *k0 = CFArrayGetValueAtIndex((CFArrayRef)winsArr, 0);
    if (k0 != nullptr && CFGetTypeID(k0) == AXUIElementGetTypeID()) {
      CFRetain(k0);
      hit = (AXUIElementRef)k0;
    }
  }
  if (winsArr != nullptr) CFRelease(winsArr);
  return hit;
}
''')

# —— AR25-16 PerformAction（参数错→illegal_argument + AXPress 块前置 + 真实读值）----
op("PerformAction", 1, r'''  if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString() ||
      !ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  std::string action = info[1].As<Napi::String>().Utf8Value();
  CFStringRef a = CFStringCreateWithCString(nullptr, action.c_str(), kCFStringEncodingUTF8);
  auto t0 = std::chrono::high_resolution_clock::now();
  AXError e = AXUIElementPerformAction(el, a);
  double pressMs = std::chrono::duration<double, std::milli>(std::chrono::high_resolution_clock::now() - t0).count();
  CFRelease(a);
  Napi::Object o = AxResultObj(env, e);
  if (action == "AXPress") {  // [E] AXPress 附 15 键 press 焦点守卫诊断
    pid_t frontmost = [[NSWorkspace sharedWorkspace] frontmostApplication].processIdentifier;
    // [S] 批次14：官方形 ReadAxFocusedApplicationPid() 承载（值面同：pid 或 -1）。
    int32_t focusedPidBefore = ReadAxFocusedApplicationPid(), focusedPidAfter = -1;
    int32_t targetPid = AxPidOf(el);
    // [S] 批次12 0x134a0/0x134b0：app 元素建一次 + 守卫前 AXFrontmost 三态读
    AXUIElementRef frontAppEl =
        targetPid > 0 ? AXUIElementCreateApplication(targetPid) : nullptr;
    int axFrontBefore = -1, axFrontAfterSet = -1, axFrontAfterPress = -1;
    if (frontAppEl != nullptr)
      axFrontBefore = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    // [S] PerformAction@0x134f8：AXPress 构造 SyntheticFocusGuard(pid,&diag)
    //（ctor@0x3edf4 逐指令复刻，5i-1）：pid<1 或目标已前台 → no-op（diag 不动）；
    // 否则 AXFocusedApplication 置目标 + NSWorkspace 激活观测 + 350ms 超时还原。
    bool guardEngaged = false;
    const char *focusSetStatus = nullptr;
    // [S] 批次14：官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>
    // 双参站（0x42f34 实例化；prvalue 实参推导 <int, PFD*>——值参形）。
    // [S][jiaodian-batch15] 0x42f34 独立发射：显式模板实参形（与单参站 0x3e4d8
    // 的 <int&> 同机制——推导形在单 TU -O3 下内联消除不独立发射，批次14 登记
    // 移交本域；显式形后推导结果 <SyntheticFocusGuard, int, PFD*> 与官方 mangled
    // Ji PNS1_12_GLOBAL__N_121PressFocusDiagnosticsEE 一致）。
    PressFocusDiagnostics diag{&guardEngaged, &focusSetStatus};
    std::unique_ptr<SyntheticFocusGuard> guard =
        std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>(
            (int)targetPid, &diag);
    // [S] 批次12 0x1350c：守卫构造后 AXFrontmost 复读（afterSet）
    if (frontAppEl != nullptr)
      axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面
    //——批次14 起官方形直调）。
    focusedPidAfter = ReadAxFocusedApplicationPid();
    // [S] 批次12 0x135d8：press 后 AXFrontmost 末读（afterPress）+ app 元素释放
    if (frontAppEl != nullptr) {
      axFrontAfterPress = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
      CFRelease(frontAppEl);
    }
    Napi::Object d = Napi::Object::New(env);
    d.Set("guardEngaged", Napi::Boolean::New(env, guardEngaged));  // [S] diag+0x1
    d.Set("frontmostPid", (double)((double)frontmost));
    d.Set("axFocusedPidBefore", (double)(focusedPidBefore));
    d.Set("axFocusedPidAfterSet", (double)(focusedPidAfter));
    d.Set("axFocusedPidAfterPress", (double)(focusedPidAfter));
    // [S] diag+0x18：AxErrName(AXFocusedApplication set 结果)，成功 → null。
    //（[E] 既有观察 "invalid_element" = 该环境 set 失败 kAXErrorInvalidUIElement
    // 的真实派生值——真守卫接入后同环境重现同值，非法元素路径不触及。）
    d.Set("focusSetStatus", focusSetStatus != nullptr
                                ? (Napi::Value)Napi::String::New(env, focusSetStatus)
                                : (Napi::Value)env.Null());
    // [S] 批次12：官方 ReadBoolAttrTri(app, CFSTR("AXFrontmost")) 三态读
    //（-1=读失败/0/1；本仓结构内三读围绕守卫构造，press 先行于本块——afterPress
    // 与官方 post-press 位点同宿主时序 [I]）——旧 NSWorkspace pid 比较近似勘正。
    d.Set("appFrontmostBefore", (double)(axFrontBefore));
    d.Set("appFrontmostAfterSet", (double)(axFrontAfterSet));
    d.Set("appFrontmostAfterPress", (double)(axFrontAfterPress));
    // [E] ax-actions 批⑧：三态读（-1=读失败/0=false/1=true），官方退化元素实测 -1。
    d.Set("elementFocusedBefore", (double)(ReadBoolAttrTri(el, kAXFocusedAttribute)));
    d.Set("elementSelectedBefore", (double)(ReadBoolAttrTri(el, kAXSelectedAttribute)));
    d.Set("elementSelectedAfterPress", (double)(ReadBoolAttrTri(el, kAXSelectedAttribute)));
    d.Set("msSinceKeyboardEnd", (double)(-1));  // [E]
    d.Set("pressMs", (double)(pressMs));
    o.Set("pressFocusDiagnostics", d);
  }
  return o;
}
''', r'''  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  // ''' + TAG + r''' [S] 0x131a4-0x13258：ResolveRef 之后 argc<2 / argv[1] 为空或非 string
  // → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 2 || !info[1].IsString()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  el = axRef.element;
  std::string action = info[1].As<Napi::String>().Utf8Value();
  CFStringRef a = CFStringCreateWithCString(nullptr, action.c_str(), kCFStringEncodingUTF8);
  const bool isPress = CFStringCompare(a, CFSTR("AXPress"), 0) == kCFCompareEqualTo;  // [S] 0x13410/0x1341c
  // ''' + TAG + r''' [S] 官方 AXPress 诊断+守卫块整体前置于 AXUIElementPerformAction 之前
  //（0x1345c-0x13514 → 0x1351c now → 0x1352c press）；旧稿 press 先行、守卫后建——合成
  // 焦点（AXFocusedApplication 置目标）对本次 press 不生效。pid<1（0x13464 b.lt →
  // 0x13428）或非 AXPress：无守卫、无 pressFocusDiagnostics 键（x19=0 → 0x13d74 cbz
  // 跳过诊断对象）。
  // 诊断读值时序（[S]）：msSinceKeyboardEnd=background_input_ms_since_focus_end_for_pid
  //（pid）（0x13478；旧稿恒 -1）；frontmostPid=ReadFrontmostPid()（0x13484）；
  // axFocusedPidBefore（0x13490）/appFrontmostBefore（0x134b4）/elementFocusedBefore
  //（0x134cc）/elementSelectedBefore（0x134e4）→ make_unique<SyntheticFocusGuard>
  //（0x134f8；ctor@0x3edf4：pid<1 或目标已前台 → no-op，否则 AXFocusedApplication 置
  // 目标 + NSWorkspace 激活观测 + 350ms 超时还原）→ axFocusedPidAfterSet（0x13500）/
  // appFrontmostAfterSet（0x13514）→ press → pressMs（0x135a4）→ axFocusedPidAfterPress
  //（0x135c4 复读；旧稿复用 AfterSet）/ appFrontmostAfterPress（0x135d4-0x13634）/
  // elementSelectedAfterPress（0x13644-0x136a0）→ 释放 app 元素（0x136ac）。
  bool hasDiag = false;  // [S] [sp+0x10] 预置 1（0x13470）= 诊断有效位
  bool guardEngaged = false;
  const char *focusSetStatus = nullptr;
  int32_t targetPid = AxPidOf(el), frontmost = 0;
  int32_t focusedPidBefore = -1, focusedPidAfterSet = -1, focusedPidAfterPress = -1;
  int axFrontBefore = -1, axFrontAfterSet = -1, axFrontAfterPress = -1;
  int elFocusedBefore = -1, elSelectedBefore = -1, elSelectedAfterPress = -1;
  double msSinceKeyboardEnd = 0, pressMs = 0;
  AXUIElementRef frontAppEl = nullptr;
  std::unique_ptr<SyntheticFocusGuard> guard;
  if (isPress && targetPid >= 1) {
    hasDiag = true;
    msSinceKeyboardEnd = (double)background_input_ms_since_focus_end_for_pid(targetPid);
    frontmost = ReadFrontmostPid();
    focusedPidBefore = ReadAxFocusedApplicationPid();
    frontAppEl = AXUIElementCreateApplication(targetPid);  // [S] 0x134a0（失败 → nullptr，三态读得 -1）
    axFrontBefore = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    elFocusedBefore = ReadBoolAttrTri(el, kAXFocusedAttribute);
    elSelectedBefore = ReadBoolAttrTri(el, kAXSelectedAttribute);
    // [S] 官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*> 双参站
    //（0x42f34；显式模板实参形——推导形在单 TU -O3 下内联消除不独立发射）。
    PressFocusDiagnostics diag{&guardEngaged, &focusSetStatus};
    guard = std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>(
        (int)targetPid, &diag);
    focusedPidAfterSet = ReadAxFocusedApplicationPid();
    axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
  }
  const auto t0 = std::chrono::steady_clock::now();  // [S] 0x1351c
  AXError e = AXUIElementPerformAction(el, a);       // [S] 0x1352c
  CFRelease(a);
  Napi::Object o = AxResultObj(env, e);
  if (hasDiag) {
    pressMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    focusedPidAfterPress = ReadAxFocusedApplicationPid();
    axFrontAfterPress = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    elSelectedAfterPress = ReadBoolAttrTri(el, kAXSelectedAttribute);
    Napi::Object d = Napi::Object::New(env);
    d.Set("guardEngaged", Napi::Boolean::New(env, guardEngaged));
    d.Set("frontmostPid", (double)(frontmost));
    d.Set("axFocusedPidBefore", (double)(focusedPidBefore));
    d.Set("axFocusedPidAfterSet", (double)(focusedPidAfterSet));
    d.Set("axFocusedPidAfterPress", (double)(focusedPidAfterPress));
    // [S] diag+0x18：AxErrName(AXFocusedApplication set 结果)，成功 → null。
    d.Set("focusSetStatus", focusSetStatus != nullptr
                                ? (Napi::Value)Napi::String::New(env, focusSetStatus)
                                : (Napi::Value)env.Null());
    d.Set("appFrontmostBefore", (double)(axFrontBefore));
    d.Set("appFrontmostAfterSet", (double)(axFrontAfterSet));
    d.Set("appFrontmostAfterPress", (double)(axFrontAfterPress));
    d.Set("elementFocusedBefore", (double)(elFocusedBefore));
    d.Set("elementSelectedBefore", (double)(elSelectedBefore));
    d.Set("elementSelectedAfterPress", (double)(elSelectedAfterPress));
    d.Set("msSinceKeyboardEnd", (double)(msSinceKeyboardEnd));
    d.Set("pressMs", (double)(pressMs));
    o.Set("pressFocusDiagnostics", d);
  }
  if (frontAppEl != nullptr) CFRelease(frontAppEl);  // [S] 0x136a4-0x136ac
  return o;
}
''')
op("PerformAction-decl", 1, r'''Napi::Value PerformAction(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
''', r'''// ''' + TAG + r''' [S] 0x13478 直调 C-ABI T 符号（定义在 background_input TU，官方 0x52580）
extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid);
Napi::Value PerformAction(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
''')

# —— AR25-17 SetValue ---------------------------------------------------------
op("SetValue", 1, r'''  if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString() ||
      !ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  std::string val = info[1].As<Napi::String>().Utf8Value();
''', r'''  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  // ''' + TAG + r''' [S] 0x13f20-0x13fd4：ResolveRef 之后 argc<2 / argv[1] 为空或非 string
  // → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 2 || !info[1].IsString()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  el = axRef.element;
  std::string val = info[1].As<Napi::String>().Utf8Value();
''')

# —— AR25-18 SelectText -------------------------------------------------------
op("SelectText", 1, r'''  if (info.Length() < 3 || !info[0].IsString() || !info[1].IsNumber() || !info[2].IsNumber() ||
      !ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  CFRange r = CFRangeMake(info[1].As<Napi::Number>().Int64Value(), info[2].As<Napi::Number>().Int64Value());
''', r'''  if (!ResolveRef(info, axRef)) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "invalid_element"));
    return o;
  }
  el = axRef.element;
  // ''' + TAG + r''' [S] 0x14370-0x144c8：ResolveRef 之后 argc<3 / argv[1]、argv[2] 任一非
  // number → "illegal_argument"（旧稿并入 invalid_element）。
  if (info.Length() < 3 || !info[1].IsNumber() || !info[2].IsNumber()) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  // ''' + TAG + r''' [S] 0x14574-0x14720 范围校验（napi_get_value_double 取值，旧稿无）：
  // loc/len 均须有限（0x14694-0x146c8）、整值（frintz==d，0x146cc/0x146e0）、len 不为负
  //（0x146d8 fcmp #0.0 b.mi）、各自 ≤INT32_MAX（0x41dffffffc00000=2147483647.0）且
  // loc+len ≤INT32_MAX（0x14700/0x1470c/0x14714 三比较 b.gt）→ 违者 "illegal_argument"。
  const double locD = info[1].As<Napi::Number>().DoubleValue();
  const double lenD = info[2].As<Napi::Number>().DoubleValue();
  const bool rangeOk = std::isfinite(locD) && std::isfinite(lenD) &&
                       std::trunc(locD) == locD && std::trunc(lenD) == lenD &&
                       !(lenD < 0.0) && !(locD > 2147483647.0) && !(lenD > 2147483647.0) &&
                       !(locD + lenD > 2147483647.0);
  if (!rangeOk) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("axError", Napi::String::New(env, "illegal_argument"));
    return o;
  }
  CFRange r = CFRangeMake((CFIndex)(long long)locD, (CFIndex)(long long)lenD);
''')

# —— AR25-19 PiP 域 CopyInteractiveWindowsAtPoint 的 Dock/Window Server 剔除门 ----
op("CIWAP-Dock-filter", 1, r'''    (void)fullyOnPtDisplay;
''', r'''    // ''' + TAG + r''' [S] 官方 0x77b38-0x77b9c：layer>=20（0x77b3c cmp #0x14、b.lt 放行）且
    // ownerName（kCGWindowOwnerName，CFString 型门 0x77b4c-0x77b5c）为 "Dock" 或
    // "Window Server"（CFStringCompare 0x77b70/0x77b88）且窗完整落在含 pt 的显示器内
    //（fullyOnPtDisplay）→ continue（系统 chrome 剔除，不计为首个真窗）。旧稿缺此门：
    // 点位落在 Dock 上时会把 Dock 窗当作首个真窗返回。
    if (layer >= 20) {
      CFTypeRef nameV = CFDictionaryGetValue(w, kCGWindowOwnerName);
      if (nameV != nullptr && CFGetTypeID(nameV) == CFStringGetTypeID()) {
        CFStringRef ownerName = (CFStringRef)nameV;
        if ((CFStringCompare(ownerName, CFSTR("Dock"), 0) == kCFCompareEqualTo ||
             CFStringCompare(ownerName, CFSTR("Window Server"), 0) == kCFCompareEqualTo) &&
            fullyOnPtDisplay)
          continue;
      }
    }
''')

# ---------------------------------------------------------------------------
# 区间替换：(名称, 起始锚, 结束锚, 新文本)——起止锚各须恰好出现 1 次，且起始早于结束
# ---------------------------------------------------------------------------
RANGE_OPS = []

# —— AR25-20 CollectElementSnapshot：title 解析序（title 块 + description 块合并重写）----
RANGE_OPS.append(("CES-title-chain",
r'''  // [E] 树节点 title 链（2026-11-20 全 JSON 对照勘误，内联实现不动共享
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
    const bool segTitleOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x34e30
''',
r'''    if (descOk) { LimitSnapshotText(descStr, 0x4000, textBudget); d.description = descStr; } }
''',
r'''  // [E] 树节点 title 链（2026-11-20 全 JSON 对照勘误；readElement 等路径仍走独立
  // 链）：Finder AXCell（title/desc 全缺）titleUI 文本子元素 AXValue="最近使用"=官方
  // title；AXGroup "_NS:51"（返回/前进组）官方 title="返回/前进"——titleUI 先于
  // identifier；title 读成功即 engage（含空串），回退链各步非空才写。
  // ''' + TAG + r''' [S] default_action 置位三源：①本节点与栈参默认按钮 CFEqual（0x34ab4-
  // 0x34ac8；参数空即假）②role=="AXDefaultButton"（0x34de0-0x34e18）③role=="AXButton"
  // 且 AXIdentifier=="OKButton"（0x34f58-0x3507c）。旧稿恒 false（"置位路径未重建"）。
  bool isDefaultButton = false;
  if (outDefaultButton != nullptr) isDefaultButton = CFEqual(el, outDefaultButton) != false;
  if (roleOk && roleStr == "AXDefaultButton") isDefaultButton = true;
  { std::string cur;
    // ''' + TAG + r''' [S] 官方 title 解析序（0x34e1c-0x35640）：①AXTitle（槽 2，0x34e74/
    // 0x34ef4）读成功即 engage（含空串）→ ②AXDescription 独立采集（0x350ac-0x351b4）→
    // ③title 空且 description 非空 → title=description（0x351fc-0x35288）→ ④titleUI：
    // 先 AXValue（0x35360）后 AXTitle（0x353ac），非空才写 → ⑤AXHelp（0x354dc）→
    // ⑥AXIdentifier（0x35600），④~⑥ 各带 now 闸+账本闸、非空才写并即时结束。
    // 官方体内无 AXParent 读（"AXParent" cfstring 仅现于 0x33574-0x33c28 父链函数）
    // ——旧稿 ②AXMenu 取父标题、④先 Title 后 Value、⑤Identifier 先于 ⑥Help 三处勘正。
    const auto titleResolved = [&d]() -> bool {
      return d.title.has_value() && !d.title->empty();
    };
    const bool titleReadOk =
        std::chrono::steady_clock::now() < deadline && textBudgetOk() &&  // [S] 0x34e30/0x34e5c
        (axBatchOk ? AxBatchString(axVals, 2, &cur)
                   : CopyStringAttr(el, kAXTitleAttribute, cur));  // ①
    if (titleReadOk) { LimitSnapshotText(cur, 0x4000, textBudget); d.title = cur; }  // [S] 0x34f08
    if (roleOk && roleStr == "AXButton" && std::chrono::steady_clock::now() < deadline) {
      std::string ident;
      if (axBatchOk ? AxBatchString(axVals, 14, &ident)
                    : CopyStringAttr(el, kAXIdentifierAttribute, ident)) {  // [S] 0x34fdc/0x3505c
        if (ident == "OKButton") isDefaultButton = true;  // [S] 0x35068-0x3507c
      }
    }
    // ② description：读成功即 engage（含空串——ZCode 91805 els[0] description="" 带键实证）
    std::string descStr;
    const bool descReadOk =
        std::chrono::steady_clock::now() < deadline && textBudgetOk() &&  // [S] 0x350ac/0x350b8
        (axBatchOk ? AxBatchString(axVals, 3, &descStr)
                   : CopyStringAttr(el, kAXDescriptionAttribute, descStr));  // [S] 0x350d0/0x35150
    if (descReadOk) { LimitSnapshotText(descStr, 0x4000, textBudget); d.description = descStr; }  // [S] 0x35164
    if (!titleResolved() && descReadOk && !descStr.empty()) d.title = descStr;  // ③ [S] 0x351fc-0x35288
    if (!titleResolved() && std::chrono::steady_clock::now() < deadline && textBudgetOk()) {  // ④ [S] 0x352a0-0x352b4
      AXUIElementRef tuEl = nullptr;
      bool tuOwned = false;  // 批读槽所有权归 axVals（官方 AxBatchRead 访问器不加引用）
      if (axBatchOk) {
        AxBatchRead batchRead(axVals);
        tuEl = batchRead.titleUIElement();
      } else {
        DroraDiagSetOp(0xc);  // [S] 0x352d4-0x352e4：copy_attribute:AXTitleUIElement
        AXUIElementRef t = nullptr;
        if (AxCopyAttr(el, kAXTitleUIElementAttribute, (CFTypeRef *)&t) && t != nullptr) {
          if (CFGetTypeID(t) == AXUIElementGetTypeID()) {
            tuEl = t;
            tuOwned = true;
          } else {
            CFRelease(t);
          }
        }
      }
      if (tuEl != nullptr) {
        std::string ts;
        bool got = CopyStringAttr(tuEl, kAXValueAttribute, ts) && !ts.empty();  // [S] 0x35360 先 AXValue
        if (!got) {
          ts.clear();
          got = CopyStringAttr(tuEl, kAXTitleAttribute, ts) && !ts.empty();  // [S] 0x353ac 后 AXTitle
        }
        if (got) { LimitSnapshotText(ts, 0x4000, textBudget); d.title = ts; }  // [S] 0x353cc-0x353e4
        if (tuOwned) CFRelease(tuEl);
      }
    }
    // ⑤ AXHelp → ⑥ AXIdentifier（各带 now 闸+账本闸，非空才写）
    const auto readTextSlot = [&](CFIndex slot, CFStringRef attr, std::string &out) -> bool {
      return std::chrono::steady_clock::now() < deadline && textBudgetOk() &&
             (axBatchOk ? AxBatchString(axVals, slot, &out) : CopyStringAttr(el, attr, out));
    };
    if (!titleResolved()) {  // [S] 0x35418-0x35514
      std::string hs;
      if (readTextSlot(13, kAXHelpAttribute, hs) && !hs.empty()) {
        LimitSnapshotText(hs, 0x4000, textBudget);
        d.title = hs;
      }
    }
    if (!titleResolved()) {  // [S] 0x3553c-0x35638
      std::string is;
      if (readTextSlot(14, kAXIdentifierAttribute, is) && !is.empty()) {
        LimitSnapshotText(is, 0x4000, textBudget);
        d.title = is;
      }
    }
  }
'''))

# —— AR25-21 CollectElementSnapshot：value 账本门 -------------------------------
op("CES-value-budget-batch", 1, r'''  const bool segValueOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x3564c
  if (segValueOk && axBatchOk) {
''', r'''  const bool segValueOk = std::chrono::steady_clock::now() < deadline;  // [S] 0x3564c
  if (segValueOk && textBudgetOk() && axBatchOk) {  // ''' + TAG + r''' [S] 0x35674-0x35680 账本门
''')
op("CES-value-budget-fallback", 1, r'''  } else if (segValueOk) {
    DroraDiagSetOp(0xf);  // [S] AXValue 单读写点（BuildElement 0x3d2a8 同码）
''', r'''  } else if (segValueOk && textBudgetOk()) {  // ''' + TAG + r''' [S] 0x356b8 账本门
    DroraDiagSetOp(0xf);  // [S] AXValue 单读写点（BuildElement 0x3d2a8 同码）
''')

# —— AR25-22 CollectElementSnapshot：回退路径 enabled/focused 改走 CopyBoolAttr ----
op("CES-enabled-fallback", 1, r'''                                                : AxEnabledFlag(el);
''', r'''                                                : CopyBoolAttr(el, kAXEnabledAttribute, true);  // ''' + TAG + r''' [S] 0x35a2c
''')
op("CES-focused-fallback", 1, r'''                                                : AxFocusedFlag(el);
''', r'''                                                : CopyBoolAttr(el, kAXFocusedAttribute, false);  // ''' + TAG + r''' [S] 0x35ab8
''')

# —— AR25-23 CollectElementSnapshot：actions（批读槽 10 / 回退 CopyActions）+ default_action ----
op("CES-default-action+actions", 1, r'''  d.default_action = false;  // [E] 树层恒 false（官方 collect 段置位路径未重建）
''', r'''  d.default_action = isDefaultButton;  // ''' + TAG + r''' [S] 三源置位见 title 段首注
  // ''' + TAG + r''' [S] actions（0x35b50-0x35d68；旧稿恒空向量）：批读路径取槽 10
  // "AXActionNames"——非 AX 属性名，批读槽恒为 CFError/非 CFArray → 实际恒空（[E] 树层
  // actions 恒空的成因）；回退路径 CopyActions(el, 账本) 真收。段前置 now 闸（0x35b50）。
  if (std::chrono::steady_clock::now() < deadline) {
    if (axBatchOk) {
      CFTypeRef actsV = AxBatchSlot(axVals, 10);
      if (actsV != nullptr && CFGetTypeID(actsV) != CFErrorGetTypeID() &&
          CFGetTypeID(actsV) == CFArrayGetTypeID()) {
        CFArrayRef acts = (CFArrayRef)actsV;
        const CFIndex an = CFArrayGetCount(acts);
        for (CFIndex ai = 0; ai < an && ai < 64; ai++) {  // [S] 0x35bbc min(count,64)
          CFTypeRef act = CFArrayGetValueAtIndex(acts, ai);
          if (act == nullptr || CFGetTypeID(act) != CFStringGetTypeID()) continue;  // [S] 0x35c04-0x35c14
          std::string name = CFStringToStd((CFStringRef)act);
          LimitSnapshotText(name, 0x400, nullptr);  // [S] 0x35c30（visited 恒空）
          d.actions.push_back(std::move(name));
        }
      }
    } else {
      d.actions = CopyActions(el, textBudget);  // [S] 0x35c60（visited=账本指针）
    }
  }
''')

# —— AR25-24 CollectElementSnapshot：owner_pid 回落 + 递归 pid 透传 --------------
op("CES-owner-pid", 1, r'''  d.owner_pid = AxPidOf(el);
''', r'''  {  // ''' + TAG + r''' [S] 0x34a8c-0x34aac：GetPid(el) 成功且值>0 取该值，否则回落第 2 参 pid
    int32_t elPid = 0;
    d.owner_pid = (AXUIElementGetPid(el, &elPid) == kAXErrorSuccess && elPid > 0) ? elPid : pidCtx;
  }
''')
op("CES-recursion-pid", 1, r'''          (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), 0, budget, depth + 1,
''', r'''          (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), pidCtx, budget, depth + 1,  // ''' + TAG + r''' [S] 0x361dc pid 透传
''')


def locate_range(src, start, end, name, bad):
    ns, ne = src.count(start), src.count(end)
    if ns != 1:
        bad.append(f"{name}: 起始锚命中 {ns} 次（需 1）")
        return None
    if ne != 1:
        bad.append(f"{name}: 结束锚命中 {ne} 次（需 1）")
        return None
    a = src.find(start)
    b = src.find(end)
    if b <= a:
        bad.append(f"{name}: 结束锚不晚于起始锚")
        return None
    return a, b + len(end)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: axread25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[axread25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    # 区间替换与精确替换共用同一原文坐标：先在原文上定位全部区间，校验通过后自后向前
    # 应用区间替换，再应用精确替换（精确锚均取自区间之外，互不重叠——逐项校验）。
    ranges = []
    for name, start, end, _new in RANGE_OPS:
        pos = locate_range(src, start, end, name, bad)
        if pos is not None:
            ranges.append((pos[0], pos[1], name))
    for name, want, old, _new in EXACT_OPS:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
            continue
        a = src.find(old)
        for ra, rb, rname in ranges:
            if a < rb and ra < a + len(old):
                bad.append(f"{name}: 精确锚与区间 {rname} 重叠")
    if bad:
        print("[axread25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[axread25-batch25] --check 通过（{len(EXACT_OPS)} 组精确锚 + {len(RANGE_OPS)} 组区间锚"
              f"全部按期望命中，未写入）")
        return 0
    out = src
    for a, b, name in sorted(ranges, key=lambda t: -t[0]):  # 自后向前，避免位移
        new = [r for r in RANGE_OPS if r[0] == name][0][3]
        out = out[:a] + new + out[b:]
        print(f"[axread25-batch25] 应用 {name}")
    for name, _want, old, new in EXACT_OPS:
        out = out.replace(old, new, 1)
        print(f"[axread25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[axread25-batch25] 应用完成：{len(EXACT_OPS) + len(RANGE_OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
