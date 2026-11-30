#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A5 AX 快照 worker+读域补丁（batches/a5-ax-batch10.py）——批次 10，2026-11-21。

对生成器 packages/zcode-cua-helper/native/reverse/generate-mac-rebuilt.py 施加
A5 域（AX 快照 worker+读域）的全部修改（官方 3.18.2/3.19.1 ax_native.node
符号表与 strings 零差分基准，otool -tV 全量反汇编取证，取证明细见
batches/a5-ax-batch10.md）：

 1. elementAtPoint-句柄上限勘误   官方 StoreToken@0x38608 无上限（mutex+CFRetain+
                                  u64 计数器 0xbb000+0xe90 无限自增）。旧
                                  g_axhCap=1000 门在累计注册超 1000 后令
                                  elementAtPoint 恒 null——批次 8 登记的
                                  elementAtPoint(400,300) ZCode 窗官方 AXGroup/
                                  我方 null 行为缺口的确定根因（[E] 复现：captureApp
                                  278 节点×4 轮 cum=1112 起我方 null，官方同刻
                                  AXGroup；1390 注册官方照常）。删除该门（树路径
                                  已换逐段预算，此为最后残留）。
 2. elementAtPoint-denormal 超时  官方 0xd848-0xd850：mov w8,#0x999a;movk
                                  #0x3e99,lsl#16;fmov s0,w8——float 0.3f 位模式
                                  写 S 寄存器→d0 高 32 位清零，CFTimeInterval
                                  (double) 实收非规格化 0x000000003E99999A
                                  ≈6.9e-39（树路径 0x2e928 同款，capture_details
                                  勘误×2 先例）。旧实数 0.3f 为非逐位值：慢速
                                  hit-test（Electron 巨树冷启动 >0.3s）实数版
                                  超时 null、denormal 版成功——null 缺口的第二
                                  分叉源。官方 5 站点：0x2e928（已复刻）/
                                  0x9dc4（本批 hunk8）/0xd848（本批）/
                                  0xdfd8（本批 hunk6）/0xea50（ClickElementAtPoint
                                  写路径，登记他域）。
 3. policyIdentityAtPoint 全量    官方 0xdba4：finite 门（0xe088-0xe0a4，串
                                  "policyIdentityAtPoint coordinates must be
                                  finite" 0xe090 逐字；[E] 官方 (NaN,400)
                                  TypeError，旧实现误返 {pid}）；门控换
                                  AXIsProcessTrustedWithOptions({prompt:false})
                                  （0xdf64-0xdfb8；旧 CGPreflightScreenCaptureAccess
                                  无二进制依据）；systemWide+denormal 超时
                                  （0xdfcc-0xdfe8）；GetPid 失败/pid<=0→null
                                  （0xe024-0xe040）；NSRunningApplication miss→
                                  null（0xe044-0xe05c→0xe16c）；载荷=FillAppInfo
                                  形 {pid,bundle_id,name,active}（0xe060-0xe080
                                  调 FillAppInfo@0x295d0）——旧实现仅 {pid}。
 4. FillAppInfo-active 实义       官方 active=LiveFrontmostPid()==pid（0x29a28
                                  cset eq），非 NSRunningApplication.active；
                                  bundle/name nil→napi null（0x2967c cbz→
                                  0x296c8 get_null），非空串。applicationInfo
                                  （FillAppInfo 第一消费点 0x827c）与
                                  policyIdentityAtPoint（第二消费点 0xe080）
                                  一并切换。
 5. listApplications-active       官方 0x7004 循环前 LiveFrontmostPid() 单次求值，
                                  逐项 active=(item.pid==frontPid)（0x74d8/
                                  0x7b74 两路径 cset eq）——旧 app.active。
 6. BuildCaptureApp-bundle 门     官方两路径同门：正常路径 0x2f628-0x2f64c
                                  （LivePidMatchesExpectedBundle 失败→0x2f6b0
                                  *out=null）；cg-only 路径 0x2f248-0x2f26c
                                  （→0x2f2a8 *out=null）。expectedBundle 仅
                                  captureAppAsync info[1] 传入；sync CaptureApp
                                  恒空串（0xb4c4 SSO 零初始化无解析）。
 7. BuildCaptureApp-phase 序      phase=0xd final_identity_check+op=3（0x2f618-
                                  0x2f624，仅正常路径——elsWin!=null；cg-only
                                  路径无写点）→ phase=0xe app_snapshot+op=0x1f
                                  （0x2f654-0x2f664，CollectAppSnapshot 前）→
                                  Commit（0x2f298 触发A/0x2f694 正常）→
                                  phase=0xf native_complete（0x2f6a0 仅正常
                                  路径）。旧实现 0xd 无条件写在函数尾。
 8. 触发B 双打点                  官方 LogEmptyCaptureDiagnostics 触发B 两连调：
                                  0x2f5ac（out=&snapshot+0xf0 诊断串）+0x2f604
                                  （out=nullptr 仅日志——els 向量 begin==end
                                  0x2f5b0 复检在两调间无变更恒真）。旧实现单调。
 9. captureAppAsync 参数面        官方 0xb79c-0xbca8：info[1]=bundle 串（present
                                  且非 undefined/null → 必须 IsString 0xbb7c，
                                  非串→0xbc68 lambda resolve null 非 TypeError；
                                  Utf8Value→worker）；info[2]=windowId（必须
                                  number；有限+>0（b.ls 拒 0/负）+整数
                                  （frintm==d）+≤4294967295.9375
                                  （0x41EFFFFFFFFE00000 位型）→fcvtzu；任一不
                                  过→0xbc0c lambda resolve null）。旧实现把
                                  info[1] 当 windowId（官方为串位）。
10. captureAppAsync 准入计数      官方 0xba04-0xba48：全局 u64 原子计数
                                  （0xbb000+0xe60）>15 即早退（lambda resolve
                                  null）；CAS 自增；worker 析构 0xca44 原子减一。
                                  本重建同步链在途恒 ≤1（无行为面），按官方形态
                                  承载。
11. captureAppAsync-OnOK 超期     官方 OnOK 0x3cbec-0x3cc4c：快照非空且
                                  now()>=deadline → DiscardCaptureEpoch(pid,
                                  epoch)+丢弃快照 resolve null（在途超期保护；
                                  sync CaptureApp 0xb4f4-0xb51c 无此门直发）。
12. sync CaptureApp 自动确认      官方 0xb510-0xb518：序列化成功即
                                  MarkCaptureEpochDelivered(pid, snapshot
                                  epoch)——同步面自动 delivered（async OnOK 无
                                  此调用）。ack 幂等语义下与官方逐值一致。
13. listWindows 读链前置段        官方 ListWindows@0x9c54 0x9d9c-0x9e04：
                                  AXIsProcessTrustedWithOptions({prompt:false})
                                  门（不信任→整体 napi null）；CreateApplication+
                                  denormal 超时（0x9dc4）；WarmAccessibilityTree
                                  (app,pid,INT64_MAX)（0x9de0）；首拍→
                                  WaitForChildrenStableUntil(app, now+1.5s)
                                  （0x9dec-0x9e00：0x59682F00ns=1.5s）。

用法：
    python3 batches/a5-ax-batch10.py            # 应用（锚校验失败零写回）
    python3 batches/a5-ax-batch10.py --check    # 仅校验锚（应全部命中=已应用）

重复应用非零退出（锚 0 命中）；锚文本失配非零退出并打印锚名。
"""

import sys

GEN = "generate-mac-rebuilt.py"

HUNKS = [
    # ------------------------------------------------------------------
    # hunk1: FocusFrontmostPid（官方 LiveFrontmostPid@0x288d8 已复刻件）前置声明
    # ——listApplications/applicationInfo/BuildCaptureApp/policyIdentityAtPoint
    # 在其定义（5i-1 段）之前消费。
    # ------------------------------------------------------------------
    (
        "// —— 5b 行为域：listApplications / applicationInfo ——\n"
        "Napi::Value Mac_listApplications(const Napi::CallbackInfo &info) {",
        "// —— 5b 行为域：listApplications / applicationInfo ——\n"
        "// [S] 前置声明：官方 LiveFrontmostPid@0x288d8 的已复刻件（5i-1 段\n"
        "// FocusFrontmostPid，批次 7 micro-stray S1）——本域（A5 批次10）消费点\n"
        "//（listApplications 0x7004/BuildCaptureApp=CollectAppSnapshot 0x32f4c/\n"
        "// FillAppInfo 0x29a28/policyIdentityAtPoint 经 FillAppInfo）在其定义之前；\n"
        "// WarmAccessibilityTree@0x2bf88/WaitForChildrenStableUntil@0x2d320（capture\n"
        "// 域已复刻件，定义在后段）——listWindows 读链前置段（官方 0x9de0/0x9e00）\n"
        "// 在本段消费。\n"
        "static int32_t FocusFrontmostPid();\n"
        "static bool WarmAccessibilityTree(AXUIElementRef axapp, int32_t pid,\n"
        "                                  const std::chrono::steady_clock::time_point &deadline);\n"
        "static void WaitForChildrenStableUntil(AXUIElementRef win,\n"
        "                                       const std::chrono::steady_clock::time_point &deadline);\n"
        "Napi::Value Mac_listApplications(const Napi::CallbackInfo &info) {",
    ),
    # ------------------------------------------------------------------
    # hunk2: listApplications active=frontPid==pid（官方循环前单次求值+两路径比较）
    # ------------------------------------------------------------------
    (
        "  Napi::Env env = info.Env();\n"
        "  Napi::Array arr = Napi::Array::New(env, 0);\n"
        "  uint32_t i = 0;\n"
        "  std::unordered_set<int32_t> seenPids;\n",
        "  Napi::Env env = info.Env();\n"
        "  Napi::Array arr = Napi::Array::New(env, 0);\n"
        "  uint32_t i = 0;\n"
        "  std::unordered_set<int32_t> seenPids;\n"
        "  // [S] A5 批次10：官方 ListApplications 0x7004 循环前 LiveFrontmostPid()\n"
        "  // 单次求值；逐项 active=(item.pid==frontPid)（0x74d8/0x7b74 两路径 cset\n"
        "  // eq）——旧 app.active 属性读为近似。\n"
        "  const int32_t frontPid = FocusFrontmostPid();\n",
    ),
    (
        "    o.Set(\"active\", Napi::Boolean::New(env, app.active));\n"
        "    arr[i++] = o;\n",
        "    o.Set(\"active\", Napi::Boolean::New(env, pid == frontPid));  // [S] 0x74d8\n"
        "    arr[i++] = o;\n",
    ),
    # ------------------------------------------------------------------
    # hunk3: applicationInfo（FillAppInfo 第一消费点 0x827c）——active 实义+nil→null
    # ------------------------------------------------------------------
    (
        "  o.Set(\"bundle_id\", Napi::String::New(env, app.bundleIdentifier ? app.bundleIdentifier.UTF8String : \"\"));\n"
        "  o.Set(\"name\", Napi::String::New(env, app.localizedName ? app.localizedName.UTF8String : \"\"));\n"
        "  o.Set(\"active\", Napi::Boolean::New(env, app.active));\n"
        "  return o;\n"
        "}\n",
        "  // [S] A5 批次10 FillAppInfo@0x295d0 形态（第一消费点 0x827c）：bundle/name\n"
        "  // nil→napi null（0x2967c/0x29714 cbz→get_null——旧空串近似）；\n"
        "  // active=LiveFrontmostPid()==pid（0x29a28 cset eq，非 app.active）。\n"
        "  o.Set(\"bundle_id\", app.bundleIdentifier != nil\n"
        "                    ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)\n"
        "                    : (Napi::Value)env.Null());\n"
        "  o.Set(\"name\", app.localizedName != nil\n"
        "              ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)\n"
        "              : (Napi::Value)env.Null());\n"
        "  o.Set(\"active\", Napi::Boolean::New(env, FocusFrontmostPid() == pid));  // [S] 0x29a28\n"
        "  return o;\n"
        "}\n",
    ),
    # ------------------------------------------------------------------
    # hunk4: policyIdentityAtPoint 全量重写（官方 0xdba4 全参数面+FillAppInfo 载荷）
    # ------------------------------------------------------------------
    (
        "Napi::Value Mac_policyIdentityAtPoint(const Napi::CallbackInfo &info) {\n"
        "  Napi::Env env = info.Env();\n"
        "  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {\n"
        "    Napi::TypeError::New(env, \"policyIdentityAtPoint(x, y) expects global point coordinates\")\n"
        "        .ThrowAsJavaScriptException();\n"
        "    return env.Undefined();\n"
        "  }\n"
        "  if (!CGPreflightScreenCaptureAccess()) return env.Null();  // [E] 屏录门控\n"
        "  int32_t pid = -1;\n"
        "  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(),\n"
        "                 info[1].As<Napi::Number>().DoubleValue(), &pid) || pid < 0) {\n"
        "    return env.Null();\n"
        "  }\n"
        "  Napi::Object r = Napi::Object::New(env);\n"
        "  r.Set(\"pid\", Napi::Number::New(env, pid));\n"
        "  return r;\n"
        "}\n",
        "Napi::Value Mac_policyIdentityAtPoint(const Napi::CallbackInfo &info) {\n"
        "  // [S+二进制] A5 批次10 全量复刻（官方 PolicyIdentityAtPoint@0xdba4）：\n"
        "  // 参数门（number，0xdbec typeof）→finite 门（0xe088-0xe0a4，串 0xe090\n"
        "  // 逐字；[E] 官方 (NaN,400) TypeError，旧实现误返 {pid} 载荷）→\n"
        "  // AXIsProcessTrustedWithOptions({prompt:false}) 门（0xdf64-0xdfb8；旧\n"
        "  // CGPreflightScreenCaptureAccess 屏录门为无二进制依据近似，按官方勘正——\n"
        "  // elementAtPoint 0xd81c 同款门先例）→systemWide+denormal 超时（0xdfcc-\n"
        "  // 0xdfe8）→CopyElementAtPosition→GetPid 失败/pid<=0→null（0xe024-\n"
        "  // 0xe040）→NSRunningApplication miss→null（0xe044-0xe05c→0xe16c）→\n"
        "  // FillAppInfo@0x295d0 载荷（0xe060-0xe080）{pid,bundle_id,name,active}。\n"
        "  Napi::Env env = info.Env();\n"
        "  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {\n"
        "    Napi::TypeError::New(env, \"policyIdentityAtPoint(x, y) expects global point coordinates\")\n"
        "        .ThrowAsJavaScriptException();\n"
        "    return env.Undefined();\n"
        "  }\n"
        "  const double px = info[0].As<Napi::Number>().DoubleValue();\n"
        "  const double py = info[1].As<Napi::Number>().DoubleValue();\n"
        "  if (!std::isfinite(px) || !std::isfinite(py)) {  // [S] 0xe088 位域门\n"
        "    Napi::TypeError::New(env, \"policyIdentityAtPoint coordinates must be finite\")\n"
        "        .ThrowAsJavaScriptException();\n"
        "    return env.Undefined();\n"
        "  }\n"
        "  {\n"
        "    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};\n"
        "    const void *optVals[1] = {kCFBooleanFalse};\n"
        "    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,\n"
        "                                              &kCFTypeDictionaryKeyCallBacks,\n"
        "                                              &kCFTypeDictionaryValueCallBacks);\n"
        "    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;\n"
        "    if (opts != nullptr) CFRelease(opts);\n"
        "    if (!trusted) return env.Null();  // [S] 0xdfb4 cbnz → 0xe134 null\n"
        "  }\n"
        "  AXUIElementRef sys = AXUIElementCreateSystemWide();\n"
        "  if (sys == nullptr) return env.Null();  // [S] 0xdfd4 cbz → 0xe140\n"
        "  {\n"
        "    // [S] 0xdfd8-0xdfe8：denormal 0.3f 位模式（fmov s0,w8——与 elementAtPoint\n"
        "    // 0xd848/树路径 0x2e928 同款三站点之一）\n"
        "    uint64_t timeoutBits = 0x000000003E99999AULL;\n"
        "    double timeoutVal;\n"
        "    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));\n"
        "    AXUIElementSetMessagingTimeout(sys, timeoutVal);\n"
        "  }\n"
        "  AXUIElementRef hit = nullptr;\n"
        "  AXError he = AXUIElementCopyElementAtPosition(sys, (float)px, (float)py, &hit);\n"
        "  CFRelease(sys);\n"
        "  if (he != kAXErrorSuccess || hit == nullptr) return env.Null();  // [S] 0xe010\n"
        "  int32_t pid = -1;\n"
        "  const bool pidOk =\n"
        "      AXUIElementGetPid(hit, &pid) == kAXErrorSuccess && pid > 0;  // [S] 0xe024-0xe040\n"
        "  CFRelease(hit);\n"
        "  if (!pidOk) return env.Null();\n"
        "  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];\n"
        "  if (app == nil) return env.Null();  // [S] 0xe05c cbz → 0xe16c Env::Null\n"
        "  Napi::Object r = Napi::Object::New(env);\n"
        "  r.Set(\"pid\", Napi::Number::New(env, pid));\n"
        "  r.Set(\"bundle_id\", app.bundleIdentifier != nil\n"
        "                    ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String)\n"
        "                    : (Napi::Value)env.Null());\n"
        "  r.Set(\"name\", app.localizedName != nil\n"
        "              ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String)\n"
        "              : (Napi::Value)env.Null());\n"
        "  r.Set(\"active\", Napi::Boolean::New(env, FocusFrontmostPid() == pid));\n"
        "  return r;\n"
        "}\n",
    ),
    # ------------------------------------------------------------------
    # hunk5: elementAtPoint——denormal 超时（0xd848 逐位）
    # ------------------------------------------------------------------
    (
        "  // [S] 0xd848：mov w8,#0x999a;movk #0x3e99 lsl 16 = 0x3e99999a = 0.3f\n"
        "  AXUIElementSetMessagingTimeout(sys, 0.3f);\n",
        "  // [S+二进制] A5 批次10 逐位勘误（官方 0xd848-0xd850：mov w8,#0x999a;\n"
        "  // movk #0x3e99,lsl#16; fmov s0,w8——float 0.3f 位模式写 S 寄存器使 d0\n"
        "  // 高 32 位清零）：CFTimeInterval(double) 实收非规格化 0x000000003E99999A\n"
        "  // ≈6.9e-39（树路径 0x2e928 同款，capture_details 勘误×2 先例）。旧实数\n"
        "  // 0.3f 非逐位——慢速 hit-test（巨树冷启动 >0.3s）实数版超时 null、官方\n"
        "  // denormal 版成功的可观测分叉（elementAtPoint null 缺口第二分叉源）。\n"
        "  {\n"
        "    uint64_t timeoutBits = 0x000000003E99999AULL;\n"
        "    double timeoutVal;\n"
        "    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));\n"
        "    AXUIElementSetMessagingTimeout(sys, timeoutVal);\n"
        "  }\n",
    ),
    # ------------------------------------------------------------------
    # hunk6: elementAtPoint——删除 g_axhCap 门（官方 StoreToken 无上限）
    # ------------------------------------------------------------------
    (
        "  if ((int32_t)g_axh.size() >= g_axhCap) {  // [E] 句柄表容量与树注册同门（沿用）\n"
        "    CFRelease(hit);\n"
        "    return env.Null();\n"
        "  }\n"
        "  g_axh.push_back(hit);  // hit 自带 +1（Copy 语义），所有权移交句柄表\n",
        "  // [S] A5 批次10 勘误删除（官方 StoreToken@0x38608 无上限：mutex\n"
        "  // 0xb80→CFRetain→u64 计数器 0xbb000+0xe90 无限自增，无任何界检查）：\n"
        "  // 旧 g_axhCap=1000 门在累计注册超 1000 后令 elementAtPoint 恒 null——\n"
        "  // 批次 8 登记的 elementAtPoint(400,300) ZCode 窗官方 AXGroup/我方 null\n"
        "  // 行为缺口的确定根因（[E] 本批复现：Finder 650 四连拍 cum=834 双侧\n"
        "  // AXGroup，round4 cum=1112 起我方 null/官方照常；官方 1390 注册照常、\n"
        "  // elements 域 run6 首 ref=axh-4346 同证无上限）。树路径已换逐段预算\n"
        "  //（elements 域），本点为该门最后残留。\n"
        "  g_axh.push_back(hit);  // hit 自带 +1（Copy 语义），所有权移交句柄表\n",
    ),
    # ------------------------------------------------------------------
    # ------------------------------------------------------------------
    # hunk7: 旧 text_preview 辅助族 → 官方 CollectWindowTextPreview@0x2de78 模型
    # ------------------------------------------------------------------
    (
        "// text_preview：[E] 走访顺序=DFS 先序收集 kAXTitle（跳过空串与 \"_NS\" 前缀私有名），\n"
        "// 词元拼装上限 50 码点，截断时追加 \" …\"。\n"
        "static void CollectPreviewTexts(AXUIElementRef el, std::vector<std::string> *out) {\n"
        "  if (el == nullptr || out->size() > 400) return;\n"
        "  std::string t = AxTitleOrDescForPreview(el);\n"
        "  if (!t.empty() && t.rfind(\"_NS\", 0) != 0) out->push_back(t);\n"
        "  CFTypeRef v = nullptr;\n"
        "  if (AxCopyAttr(el, kAXChildrenAttribute, &v) && CFGetTypeID(v) == CFArrayGetTypeID()) {\n"
        "    CFIndex n = CFArrayGetCount((CFArrayRef)v);\n"
        "    for (CFIndex i = 0; i < n; i++) CollectPreviewTexts((AXUIElementRef)CFArrayGetValueAtIndex((CFArrayRef)v, i), out);\n"
        "  }\n"
        "  if (v != nullptr) CFRelease(v);\n"
        "}\n"
        "static size_t Codepoints(const std::string &s) {\n"
        "  size_t c = 0;\n"
        "  for (unsigned char ch : s)\n"
        "    if ((ch & 0xC0) != 0x80) c++;\n"
        "  return c;\n"
        "}\n"
        "static std::string BuildTextPreview(AXUIElementRef el) {\n"
        "  std::vector<std::string> texts;\n"
        "  CollectPreviewTexts(el, &texts);\n"
        "  std::string joined;\n"
        "  bool truncated = false;\n"
        "  for (const auto &t : texts) {\n"
        "    size_t cur = Codepoints(joined);\n"
        "    if (!joined.empty()) cur += 1;\n"
        "    if (cur + Codepoints(t) > 50) { truncated = true; break; }\n"
        "    if (!joined.empty()) joined += \" \";\n"
        "    joined += t;\n"
        "  }\n"
        "  return truncated ? joined + \" …\" : joined;\n"
        "}\n",
        "// [S+二进制] A5 批次10 全量重写（官方 CollectWindowTextPreview@0x2de78\n"
        "// 反汇编）：递归子树文本收集——入口四门（收集串数>7 即 vector 计数≥8 停\n"
        "// 0x2deb0 cmp #0x7 b.ls / depth>30 停 0x2dedc cmp #0x1e / *budget<1 停\n"
        "// 0x2dee8 / now>=deadline 停 0x2df00）；AXChildren 读（0xb56d8，错/空即\n"
        "// 返）；逐 child（AXUIElement 类型门）：AXTitle（0x2e008 CopyStringAttr，\n"
        "// 读成功且非空收）→AXValue（0x2e06c CopyAttributeValue+\n"
        "// CoerceAxValueToString 0x2e084，成功且非空收）→AXDescription（0x2e0dc\n"
        "// CopyStringAttr，同门）→递归 child（0x2e184，depth+1）。调用点\n"
        "// ListWindows 0xa294：budget 初值 0x190=400（0xa268）、deadline=now+5s\n"
        "//（0xa27c 0x4C40B400ns）、depth=0。旧 BuildTextPreview（DFS 全树 400 节点\n"
        "// AXTitle 收集+\"_NS\" 前缀过滤+词元 50 码点+\" …\"）为 0.6.5 世代 [E] 模型，\n"
        "// 3.18.2 官方已换本模型（探针矩阵恒测 listWindows(\"x\") 从未对照活链——\n"
        "// 本批 [E] 首次活靶对照坐实分叉）。\n"
        "static void CollectWindowTextPreviewEq(\n"
        "    AXUIElementRef el, std::vector<std::string> &out, int32_t *budget, int32_t depth,\n"
        "    const std::chrono::steady_clock::time_point &deadline) {\n"
        "  if (out.size() > 7) return;   // [S] 0x2deb0（count≤7 继续）\n"
        "  if (depth > 30) return;       // [S] 0x2dedc\n"
        "  if (*budget < 1) return;      // [S] 0x2dee8\n"
        "  if (std::chrono::steady_clock::now() >= deadline) return;  // [S] 0x2df00\n"
        "  CFTypeRef kids = nullptr;\n"
        "  if (!AxCopyAttr(el, kAXChildrenAttribute, &kids) || kids == nullptr) return;\n"
        "  if (CFGetTypeID(kids) == CFArrayGetTypeID()) {\n"
        "    CFIndex n = CFArrayGetCount((CFArrayRef)kids);\n"
        "    for (CFIndex i = 0; i < n; i++) {\n"
        "      const void *k = CFArrayGetValueAtIndex((CFArrayRef)kids, i);\n"
        "      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n"
        "      AXUIElementRef c = (AXUIElementRef)k;\n"
        "      (*budget)--;  // [S] 0x2dfe8-0x2dff0：budget 按 child 节点递减（非按串）\n"
        "      std::string t;\n"
        "      // [S] 首非空链（0x2e008-0x2e170 控制流汇合实证）：title 读成功且\n"
        "      // 非空→push 后快/慢两路 emplace 均汇 0x2e170 递归 Setup——跳过 value/\n"
        "      // desc 块；仅 title 失败或空串才落 value（0x2e02c），value 不可用才落\n"
        "      // desc（0x2e0b8）；三属性各带非空门（0x2e028/0x2e0ac/0x2e100）。\n"
        "      if (out.size() <= 7 && AxStringAttr(c, kAXTitleAttribute, &t) && !t.empty()) {\n"
        "        out.push_back(t);\n"
        "      } else {\n"
        "        CFTypeRef v = nullptr;\n"
        "        std::string cv;\n"
        "        const bool valueOk = AxCopyAttr(c, kAXValueAttribute, &v) && v != nullptr &&\n"
        "                             AxCoerceValueToString(v, &cv) && !cv.empty();\n"
        "        if (v != nullptr) CFRelease(v);\n"
        "        if (out.size() <= 7 && valueOk) {\n"
        "          out.push_back(cv);\n"
        "        } else if (out.size() <= 7 &&\n"
        "                   AxStringAttr(c, kAXDescriptionAttribute, &t) && !t.empty()) {\n"
        "          out.push_back(t);\n"
        "        }\n"
        "      }\n"
        "      CollectWindowTextPreviewEq(c, out, budget, depth + 1, deadline);  // [S] 0x2e184\n"
        "    }\n"
        "  }\n"
        "  CFRelease(kids);\n"
        "}\n"
        "// [S] A5 批次10 拼装形态（ListWindows 0xa2a0-0xa520）：词元以 \" \" 连接\n"
        "//（0xa2cc，首词无前导空格）；码点计数达 50（0x32，0xa354——续字节\n"
        "// (b&0xc0)==0x80 不计 0xa34c）即在该码点边界截断并追加 \"…\"（0xa444\n"
        "// \"\\342\\200\\246\" 直附，无前导空格——旧 \" …\" 形态勘误）；空串整体省键\n"
        "//（0xa4f8 cbz x8 跳过 set）。\n"
        "static std::string BuildWindowPreviewText(const std::vector<std::string> &texts) {\n"
        "  std::string joined;\n"
        "  for (const auto &s : texts) {\n"
        "    if (!joined.empty()) joined += \" \";\n"
        "    joined += s;\n"
        "  }\n"
        "  size_t cnt = 0, bi = 0;\n"
        "  for (; bi < joined.size(); bi++) {\n"
        "    if ((joined[bi] & 0xc0) != 0x80) {\n"
        "      cnt++;\n"
        "      if (cnt > 50) break;  // [S] 第 51 码点字节位=截断点（50 码点边界）\n"
        "    }\n"
        "  }\n"
        "  if (bi < joined.size()) {\n"
        "    while (bi > 0 && (joined[bi] & 0xc0) == 0x80) bi--;  // UTF-8 边界回退\n"
        "    joined.resize(bi);\n"
        "    joined += \"…\";\n"
        "  }\n"
        "  return joined;\n"
        "}\n"
        "// [S] A5 批次10 CG 候选向量（官方 CopyCGWindowsForPid@0x2c5cc 全函数）：\n"
        "// CGWindowListCopyWindowInfo(0, kCGNullWindowID)（0x2c604 mov w0,#0/w1,#0\n"
        "//——无 OptionAll/ExcludeDesktop 位，含桌面属主窗）；逐 dict：类型门→\n"
        "// kCGWindowOwnerPID CFNumber==pid（0x2c71c）→kCGWindowNumber CFNumber 且\n"
        "// id>=1（0x2c7b0）→kCGWindowBounds dict→CGRectMakeWithDictionaryRepresentation\n"
        "// 成功（0x2c800，CGRectZero 预置 0x2c7e8）→kCGWindowLayer==0（0x2c768）→\n"
        "// 宽>=0（0x2c820 fcmp b.mi）、\n"
        "// 高>=0（0x2c828）、宽*高>=4.0（0x2c830 fmul+fcmp d10=4.0 0x2c690——与\n"
        "// FindBestCGWindowForPid 同款面积硬门）→kCGWindowName CFString（0x2c670 键）→\n"
        "// CFStringToStd（缺省空串，0x2c878）→kCGWindowIsOnscreen CFBoolean 取字节\n"
        "//（0x2c91c-0x2c940，缺省 false）。候选结构 0x50B：+0x00 id/+0x08 bounds/\n"
        "// +0x28 name(24B string)/+0x40 onscreen 字节。\n"
        "struct DroraCGWindowCandidate {\n"
        "  uint32_t id;\n"
        "  CGRect bounds;\n"
        "  std::string name;\n"
        "  bool onscreen;\n"
        "};\n"
        "// [S] _AXUIElementGetWindow 前置声明（正式声明在 capture 段后；listWindows\n"
        "// 主体在本段消费——与生成器既有前置形态一致，重复声明兼容）。\n"
        "extern \"C\" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);\n"
        "// [S] CopyFocusedWindowId@0x2cca0 已复刻件（定义在后段）前置声明——\n"
        "// listWindows 消费（0x9ef8 调用点/0xa7b4 消费点）。\n"
        "static uint64_t CopyFocusedWindowIdPacked(AXUIElementRef app);\n"
        "static void AxCopyCGWindowsForPid(int32_t pid, std::vector<DroraCGWindowCandidate> *out) {\n"
        "  CFArrayRef list = CGWindowListCopyWindowInfo(0, kCGNullWindowID);  // [S] 0x2c604\n"
        "  if (list == nullptr) return;\n"
        "  const CFIndex count = CFArrayGetCount(list);\n"
        "  for (CFIndex i = 0; i < count; i++) {\n"
        "    CFTypeRef d = CFArrayGetValueAtIndex(list, i);\n"
        "    if (d == nullptr || CFGetTypeID(d) != CFDictionaryGetTypeID()) continue;\n"
        "    CFDictionaryRef dict = (CFDictionaryRef)d;\n"
        "    CFTypeRef v = CFDictionaryGetValue(dict, kCGWindowOwnerPID);\n"
        "    int32_t ownerPid = 0;\n"
        "    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||\n"
        "        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &ownerPid) ||\n"
        "        ownerPid != pid)\n"
        "      continue;  // [S] 0x2c71c\n"
        "    // [S] 0x2c728-0x2c768：kCGWindowLayer（键 x24@0x2c644）CFNumber 读取，\n"
        "    // 值非 0 即弃（0x2c764 ldr+0x2c768 cbnz）——Finder 桌面窗 layer=\n"
        "    // -2147483603、ZCode 悬浮提示 layer=3/103 族由此排除（[E] cgdump 实测）。\n"
        "    v = CFDictionaryGetValue(dict, kCGWindowLayer);\n"
        "    int32_t layer = 0;\n"
        "    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||\n"
        "        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &layer) || layer != 0)\n"
        "      continue;\n"
        "    v = CFDictionaryGetValue(dict, kCGWindowNumber);\n"
        "    int32_t wid = 0;\n"
        "    if (v == nullptr || CFGetTypeID(v) != CFNumberGetTypeID() ||\n"
        "        !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &wid) || wid < 1)\n"
        "      continue;  // [S] 0x2c7b0\n"
        "    v = CFDictionaryGetValue(dict, kCGWindowBounds);\n"
        "    CGRect b = CGRectZero;\n"
        "    if (v == nullptr || CFGetTypeID(v) != CFDictionaryGetTypeID() ||\n"
        "        !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)v, &b))\n"
        "      continue;  // [S] 0x2c7fc tbz\n"
        "    const double w = CGRectGetWidth(b), h = CGRectGetHeight(b);\n"
        "    if (w < 0.0 || h < 0.0 || w * h < 4.0) continue;  // [S] 0x2c820-0x2c838\n"
        "    DroraCGWindowCandidate cand;\n"
        "    cand.id = (uint32_t)wid;\n"
        "    cand.bounds = b;\n"
        "    cand.onscreen = false;\n"
        "    v = CFDictionaryGetValue(dict, kCGWindowName);\n"
        "    if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID())\n"
        "      cand.name = AxStdString((CFStringRef)v);  // [S] 0x2c878 CFStringToStd\n"
        "    v = CFDictionaryGetValue(dict, kCGWindowIsOnscreen);\n"
        "    if (v != nullptr && CFGetTypeID(v) == CFBooleanGetTypeID())\n"
        "      cand.onscreen = CFBooleanGetValue((CFBooleanRef)v);  // [S] 0x2c92c\n"
        "    out->push_back(std::move(cand));\n"
        "  }\n"
        "  CFRelease(list);\n"
        "}\n"),
        # ------------------------------------------------------------------
    # hunk7b: listWindows 主体全量重写（官方 ListWindows@0x9c54-0xafc8 模型：
    #         AXWindows 逐项展开 + CG-only 候选合并，替换旧「AX 聚焦窗伪条目+
    #         OptionAll|ExcludeDesktop CG 全列」0.6.5 世代模型）
    # ------------------------------------------------------------------
    (
        "  int32_t pid = info[0].As<Napi::Number>().Int32Value();\n"
        "  Napi::Array arr = Napi::Array::New(env, 0);\n"
        "  uint32_t out = 0;\n"
        "  AXUIElementRef axapp = AXUIElementCreateApplication(pid);\n"
        "  if (axapp != nullptr) {\n"
        "    AXUIElementRef focused = nullptr;\n"
        "    if (AxCopyAttr(axapp, kAXFocusedWindowAttribute, (CFTypeRef *)&focused) && focused != nullptr) {\n"
        "      AXUIElementRef root = nullptr;  // [E] 与 captureApp 同：根=聚焦窗 AXContents[0]\n"
        "      CFTypeRef contents = nullptr;\n"
        "      if (AxCopyAttr(focused, CFSTR(\"AXContents\"), &contents) && CFGetTypeID(contents) == CFArrayGetTypeID() &&\n"
        "          CFArrayGetCount((CFArrayRef)contents) > 0) {\n"
        "        root = (AXUIElementRef)CFArrayGetValueAtIndex((CFArrayRef)contents, 0);\n"
        "        CFRetain(root);\n"
        "      }\n"
        "      if (contents != nullptr) CFRelease(contents);\n"
        "      if (root == nullptr) { root = focused; CFRetain(root); }\n"
        "      double b[4];\n"
        "      AxFrameAttr(root, b);\n"
        "      Napi::Object o = Napi::Object::New(env);\n"
        "      o.Set(\"index\", Napi::Number::New(env, 0));\n"
        "      o.Set(\"title\", env.Null());  // [E] CG 窗口名，未授权屏录恒 null\n"
        "      o.Set(\"text_preview\", Napi::String::New(env, BuildTextPreview(root)));\n"
        "      o.Set(\"bounds\", BoundsArray(env, b));\n"
        "      o.Set(\"window_id\", env.Null());\n"
        "      o.Set(\"main\", Napi::Boolean::New(env, false));\n"
        "      o.Set(\"focused\", Napi::Boolean::New(env, true));\n"
        "      o.Set(\"onscreen\", Napi::Boolean::New(env, true));\n"
        "      arr[out++] = o;\n"
        "      CFRelease(root);\n"
        "      CFRelease(focused);\n"
        "    }\n"
        "    CFRelease(axapp);\n"
        "  }\n"
        "  CFArrayRef windowList = CGWindowListCopyWindowInfo(\n"
        "      kCGWindowListOptionAll | kCGWindowListExcludeDesktopElements, kCGNullWindowID);\n"
        "  if (windowList != nullptr) {\n"
        "    CFIndex count = CFArrayGetCount(windowList);\n"
        "    for (CFIndex i = 0; i < count; i++) {\n"
        "      CFDictionaryRef w = static_cast<CFDictionaryRef>(CFArrayGetValueAtIndex(windowList, i));\n"
        "      int ownerPid = 0;\n"
        "      CFNumberRef pidRef = static_cast<CFNumberRef>(CFDictionaryGetValue(w, kCGWindowOwnerPID));\n"
        "      if (pidRef != nullptr) CFNumberGetValue(pidRef, kCFNumberIntType, &ownerPid);\n"
        "      if (ownerPid != pid) continue;\n"
        "      CFDictionaryRef boundsRef = static_cast<CFDictionaryRef>(CFDictionaryGetValue(w, kCGWindowBounds));\n"
        "      double bx = 0, by = 0, bw = 0, bh = 0;\n"
        "      if (boundsRef != nullptr) {\n"
        "        CFNumberRef n;\n"
        "        if ((n = static_cast<CFNumberRef>(CFDictionaryGetValue(boundsRef, CFSTR(\"X\")))) != nullptr) CFNumberGetValue(n, kCFNumberDoubleType, &bx);\n"
        "        if ((n = static_cast<CFNumberRef>(CFDictionaryGetValue(boundsRef, CFSTR(\"Y\")))) != nullptr) CFNumberGetValue(n, kCFNumberDoubleType, &by);\n"
        "        if ((n = static_cast<CFNumberRef>(CFDictionaryGetValue(boundsRef, CFSTR(\"Width\")))) != nullptr) CFNumberGetValue(n, kCFNumberDoubleType, &bw);\n"
        "        if ((n = static_cast<CFNumberRef>(CFDictionaryGetValue(boundsRef, CFSTR(\"Height\")))) != nullptr) CFNumberGetValue(n, kCFNumberDoubleType, &bh);\n"
        "      }\n"
        "      int windowId = 0;\n"
        "      CFNumberRef widRef = static_cast<CFNumberRef>(CFDictionaryGetValue(w, kCGWindowNumber));\n"
        "      if (widRef != nullptr) CFNumberGetValue(widRef, kCFNumberIntType, &windowId);\n"
        "      CFBooleanRef onscreenRef = static_cast<CFBooleanRef>(CFDictionaryGetValue(w, kCGWindowIsOnscreen));\n"
        "      bool onscreen = onscreenRef != nullptr && CFBooleanGetValue(onscreenRef);\n"
        "      Napi::Object o = Napi::Object::New(env);\n"
        "      o.Set(\"index\", Napi::Number::New(env, static_cast<double>(out)));\n"
        "      o.Set(\"title\", env.Null());\n"
        "      Napi::Array b = Napi::Array::New(env, 4);\n"
        "      b[(uint32_t)0] = Napi::Number::New(env, bx); b[(uint32_t)1] = Napi::Number::New(env, by);\n"
        "      b[(uint32_t)2] = Napi::Number::New(env, bw); b[(uint32_t)3] = Napi::Number::New(env, bh);\n"
        "      o.Set(\"bounds\", b);\n"
        "      if (windowId) { o.Set(\"window_id\", Napi::Number::New(env, windowId)); } else { o.Set(\"window_id\", env.Null()); }\n"
        "      o.Set(\"main\", Napi::Boolean::New(env, false));\n"
        "      o.Set(\"focused\", Napi::Boolean::New(env, false));\n"
        "      o.Set(\"onscreen\", Napi::Boolean::New(env, onscreen));\n"
        "      arr[out++] = o;\n"
        "    }\n"
        "    CFRelease(windowList);\n"
        "  }\n"
        "  return arr;\n"
        "}\n",
        "  int32_t pid = info[0].As<Napi::Number>().Int32Value();\n"
        "  // [S+二进制] A5 批次10 前置段（官方 0x9d9c-0x9e04）：\n"
        "  // ①AXIsProcessTrustedWithOptions({prompt:false}) 门（0x9d9c，不信任→整体\n"
        "  // napi null——旧实现无门恒返数组）；②CreateApplication+denormal 0.3f 位\n"
        "  // 模式超时（0x9dc4-0x9dd4，官方 fmov s0,w8 五站点之二）；③\n"
        "  // WarmAccessibilityTree(app,pid,INT64_MAX)（0x9de0-0x9de4，deadline 传\n"
        "  // x2=#0x7fffffffffffffff）首拍返 true；④首拍→WaitForChildrenStableUntil\n"
        "  //（app 元素, now+1.5s）（0x9dec-0x9e00：0x59682F00ns=1.5s；capture 链同\n"
        "  // 函数传选中窗，此处传 app 元素——[I] app AXChildren 计数稳定语义同款）。\n"
        "  {\n"
        "    const void *optKeys[1] = {kAXTrustedCheckOptionPrompt};\n"
        "    const void *optVals[1] = {kCFBooleanFalse};\n"
        "    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 1,\n"
        "                                              &kCFTypeDictionaryKeyCallBacks,\n"
        "                                              &kCFTypeDictionaryValueCallBacks);\n"
        "    bool trusted = opts != nullptr ? AXIsProcessTrustedWithOptions(opts) : false;\n"
        "    if (opts != nullptr) CFRelease(opts);\n"
        "    if (!trusted) return env.Null();\n"
        "  }\n"
        "  AXUIElementRef axapp = AXUIElementCreateApplication(pid);\n"
        "  if (axapp == nullptr) return env.Null();  // [S] 0x9dc0 cbz → 0x9e80 null\n"
        "  {\n"
        "    uint64_t timeoutBits = 0x000000003E99999AULL;\n"
        "    double timeoutVal;\n"
        "    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));\n"
        "    AXUIElementSetMessagingTimeout(axapp, timeoutVal);\n"
        "  }\n"
        "  if (WarmAccessibilityTree(axapp, pid, std::chrono::steady_clock::time_point::max()))\n"
        "    WaitForChildrenStableUntil(\n"
        "        axapp, std::chrono::steady_clock::now() +\n"
        "                   std::chrono::nanoseconds(1500000000LL));  // [S] 1.5s\n"
        "  Napi::Array arr = Napi::Array::New(env, 0);\n"
        "  uint32_t out = 0;\n"
        "  // [S] CG 候选先行（0x9ef0 CopyCGWindowsForPid→候选向量）+CopyFocusedWindowId\n"
        "  //（0x9ef8 packed：成功=1<<32|focusedWid、失败=0——AX 条目 focused 消费于\n"
        "  // 0xa7b4-0xa7e4；CG 条目恒 false 0xadf0 mov w1,#0）。\n"
        "  const uint64_t focusedPacked = CopyFocusedWindowIdPacked(axapp);\n"
        "  std::vector<DroraCGWindowCandidate> cands;\n"
        "  AxCopyCGWindowsForPid(pid, &cands);\n"
        "  // [S+二进制] AXWindows 逐项展开（0x9f18 读+0x9f38 类型门+0x9fac 循环）：\n"
        "  // 读失败/空/非数组→整段跳过直入 CG 段（0x9f30/0x9f68→0xaa28）。\n"
        "  std::vector<uint32_t> seenIds;\n"
        "  CFTypeRef winsArr = nullptr;\n"
        "  if (AxCopyAttr(axapp, CFSTR(\"AXWindows\"), &winsArr) && winsArr != nullptr &&\n"
        "      CFGetTypeID(winsArr) == CFArrayGetTypeID()) {\n"
        "    CFIndex n = CFArrayGetCount((CFArrayRef)winsArr);\n"
        "    for (CFIndex i = 0; i < n; i++) {\n"
        "      const void *k = CFArrayGetValueAtIndex((CFArrayRef)winsArr, i);\n"
        "      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n"
        "      AXUIElementRef w = (AXUIElementRef)k;\n"
        "      Napi::Object o = Napi::Object::New(env);\n"
        "      o.Set(\"index\", Napi::Number::New(env, (double)out));\n"
        "      // [S] title=CopyStringAttr(AXTitle)（0xa0b4）：读成功→String（含空串）；\n"
        "      // 失败→Null（0xa0fc get_null）\n"
        "      std::string t;\n"
        "      if (AxStringAttr(w, kAXTitleAttribute, &t))\n"
        "        o.Set(\"title\", Napi::String::New(env, t));\n"
        "      else\n"
        "        o.Set(\"title\", env.Null());\n"
        "      // [S] subrole=CopyStringAttr(AXSubrole)（0xa1bc）：读成功且非空才发键\n"
        "      //（0xa1dc 空串 cbz→0xa244 省键）；失败同省\n"
        "      std::string sr;\n"
        "      const bool hasSubrole = AxStringAttr(w, kAXSubroleAttribute, &sr) && !sr.empty();\n"
        "      if (hasSubrole) o.Set(\"subrole\", Napi::String::New(env, sr));\n"
        "      // [S] 0xa244-0xa258：subrole 串非空（size 字节 csel 后 cbnz x8）→跳过\n"
        "      // text_preview 直入 bounds（0xa570）——AXStandardWindow 窗口（Finder\n"
        "      // 主窗/ZCode 窗）官方恒无 preview、无 subrole 的桌面窗恒有的根因\n"
        "      //（[E] 双靶 4 轮交替实证）。\n"
        "      if (!hasSubrole) {\n"
        "        // [S] text_preview（0xa294 CollectWindowTextPreview→0xa2a0-0xa520\n"
        "        // 拼装）：budget=400/deadline=now+5s/depth=0；空串省键（0xa4f8）\n"
        "        std::vector<std::string> texts;\n"
        "        int32_t budget = 400;\n"
        "        CollectWindowTextPreviewEq(w, texts, &budget, 0,\n"
        "                                  std::chrono::steady_clock::now() +\n"
        "                                      std::chrono::nanoseconds(5000000000LL));\n"
        "        const std::string preview = BuildWindowPreviewText(texts);\n"
        "        if (!preview.empty()) o.Set(\"text_preview\", Napi::String::New(env, preview));\n"
        "      }\n"
        "      // [S] bounds=CopyPoint(AXPosition)+CopySize(AXSize)→BoundsArray（0xa580/\n"
        "      // 0xa590/0xa5dc——官方 BoundsArray@0x2d97c 逐分量 fcvtzs 取整）\n"
        "      double b[4];\n"
        "      AxFrameAttr(w, b);\n"
        "      for (int bi = 0; bi < 4; bi++) b[bi] = (double)(long)b[bi];\n"
        "      o.Set(\"bounds\", BoundsArray(env, b));\n"
        "      // [S] window_id=_AXUIElementGetWindow（0xa644）：err==0 且 id!=0→Number\n"
        "      //（0xa658 vf_numberIj）；否则 Null（0xa698）\n"
        "      uint32_t wid = 0;\n"
        "      if (_AXUIElementGetWindow(w, &wid) == kAXErrorSuccess && wid != 0)\n"
        "        o.Set(\"window_id\", Napi::Number::New(env, (double)wid));\n"
        "      else\n"
        "        o.Set(\"window_id\", env.Null());\n"
        "      // [S] main=CopyBoolAttr(AXMain,false)（0xa744 cfstring 0xb5758）；focused\n"
        "      //（0xa7b4-0xa7e4）=CopyFocusedWindowId（0x9ef8 packed，bit32=成功位）成功\n"
        "      // 且条目 wid!=0 → focused=(wid==packed 低 32 位)；packed 失败或 wid==0 →\n"
        "      // 回落 CopyBoolAttr(w,AXFocused,false)（0xa7dc cfstring 0xb5778）。\n"
        "      o.Set(\"main\", Napi::Boolean::New(env, AxBoolAttr(w, CFSTR(\"AXMain\"), false)));\n"
        "      bool focusedFlag;\n"
        "      if ((focusedPacked & (1ULL << 32)) != 0 && wid != 0)\n"
        "        focusedFlag = (uint32_t)(focusedPacked & 0xffffffffULL) == wid;\n"
        "      else\n"
        "        focusedFlag = AxBoolAttr(w, CFSTR(\"AXFocused\"), false);\n"
        "      o.Set(\"focused\", Napi::Boolean::New(env, focusedFlag));\n"
        "      // [S] onscreen（0xa84c-0xa888）：id==0→true（0xa850 cbz→0xa880 mov #1）；\n"
        "      // 候选向量线性扫（步长 0x50）命中→候选 onscreen 字节（+0x40）；无→false\n"
        "      bool onscreen = false;\n"
        "      if (wid == 0) {\n"
        "        onscreen = true;\n"
        "      } else {\n"
        "        for (const auto &c : cands) {\n"
        "          if (c.id == wid) {\n"
        "            onscreen = c.onscreen;\n"
        "            break;\n"
        "          }\n"
        "        }\n"
        "      }\n"
        "      o.Set(\"onscreen\", Napi::Boolean::New(env, onscreen));\n"
        "      arr[out++] = o;\n"
        "      // [S] seen 登记（0xa95c：GetWindow 失败→continue 不登记；成功→push）\n"
        "      uint32_t wid2 = 0;\n"
        "      if (_AXUIElementGetWindow(w, &wid2) == kAXErrorSuccess) seenIds.push_back(wid2);\n"
        "    }\n"
        "  }\n"
        "  if (winsArr != nullptr) CFRelease(winsArr);\n"
        "  // [S+二进制] CG-only 候选合并段（0xaa60-0xaf0c）：seen 内 id 跳过\n"
        "  //（0xaa78-0xaa88 比对）；条目=index/title（name 空串→Null 0xabe0）/bounds\n"
        "  //（BoundsArray 取整）/window_id（恒有 Number）/main=false（0xad80 mov\n"
        "  // w1,#0）/focused=false（0xadf0 mov w1,#0）/onscreen=候选字节\n"
        "  for (const auto &c : cands) {\n"
        "    if (std::find(seenIds.begin(), seenIds.end(), c.id) != seenIds.end()) continue;\n"
        "    Napi::Object o = Napi::Object::New(env);\n"
        "    o.Set(\"index\", Napi::Number::New(env, (double)out));\n"
        "    o.Set(\"title\", c.name.empty() ? (Napi::Value)env.Null()\n"
        "                                    : (Napi::Value)Napi::String::New(env, c.name));\n"
        "    double b[4] = {c.bounds.origin.x, c.bounds.origin.y, c.bounds.size.width,\n"
        "                   c.bounds.size.height};\n"
        "    for (int bi = 0; bi < 4; bi++) b[bi] = (double)(long)b[bi];\n"
        "    o.Set(\"bounds\", BoundsArray(env, b));\n"
        "    o.Set(\"window_id\", Napi::Number::New(env, (double)c.id));\n"
        "    o.Set(\"main\", Napi::Boolean::New(env, false));\n"
        "    o.Set(\"focused\", Napi::Boolean::New(env, false));\n"
        "    o.Set(\"onscreen\", Napi::Boolean::New(env, c.onscreen));\n"
        "    arr[out++] = o;\n"
        "  }\n"
        "  CFRelease(axapp);\n"
        "  return arr;\n"
        "}\n"),
        # ------------------------------------------------------------------
    # hunk7c: AxTitleOrDescForPreview 转 maybe_unused（旧 preview 链唯一消费者
    #         已随 hunk7 换官方模型；readElement 侧另走 AxTitleOrDescription 不受影响）
    # ------------------------------------------------------------------
    (
        "static std::string AxTitleOrDescForPreview(AXUIElementRef el) {\n"
        "  // preview 链不用 Identifier（[E] preview 实测字节一致不含 _NS 杂项）\n",
        "[[maybe_unused]] static std::string AxTitleOrDescForPreview(AXUIElementRef el) {\n"
        "  // preview 链不用 Identifier（[E] preview 实测字节一致不含 _NS 杂项）\n"
        "  // A5 批次10：旧 BuildTextPreview 消费链已换官方 CollectWindowTextPreview\n"
        "  // 模型（hunk7），本函数暂无消费者——保留形态防 unused-function 告警。\n"),
        # ------------------------------------------------------------------
    # hunk7d: g_axhCap 转 maybe_unused（elementAtPoint 门删除后无消费者——
    #         定义保留作历史注释锚，防 -Wunused-variable）
    # ------------------------------------------------------------------
    (
        "static int32_t g_axhCap = 1000;  // [E] axh-1000 有效/axh-10000 无效/第二轮自 axh-1001 续\n",
        "[[maybe_unused]] static int32_t g_axhCap = 1000;  // [E] axh-1000 有效/axh-10000 无效/第二轮自 axh-1001 续\n"
        "  // A5 批次10：官方 StoreToken 无上限（本 [E] 早期观察系 10000 号未发放故无效，\n"
        "  // 非上限——elements 域 run6 首 ref=axh-4346+本批 2224 注册照常双证）；唯一消费\n"
        "  // 门（elementAtPoint）已删，定义保留作勘误锚。\n"),
        # hunk8: BuildCaptureApp 签名（+expectedBundle 形参）
    # ------------------------------------------------------------------
    (
        "static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid, uint32_t requestedWindowId) {",
        "static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid, uint32_t requestedWindowId,\n"
        "                                  const std::string &expectedBundle = std::string()) {",
    ),
    # ------------------------------------------------------------------
    # hunk9: BuildCaptureApp app 块 active 实义（CollectAppSnapshot 0x32f4c）
    # ------------------------------------------------------------------
    (
        "  appObj.Set(\"active\", Napi::Boolean::New(env, app.active));\n",
        "  // [S] A5 批次10：官方 app 块由 CollectAppSnapshot@0x32c50 填\n"
        "  // AxAppSnapshotData{bundleIdentifier(0x2cbc)/localizedName(0x2e0c)/\n"
        "  // active=LiveFrontmostPid()==pid(0x32f4c-0x32f58 cset eq)}（worker 采集时\n"
        "  // 刻求值，非 NSRunningApplication.active——序列化面 CaptureSnapshotToNapi\n"
        "  // 0x2fd14 \"active\" 键直读 +0x48 字节）。\n"
        "  appObj.Set(\"active\", Napi::Boolean::New(env, FocusFrontmostPid() == pid));\n",
    ),
    # ------------------------------------------------------------------
    # hunk10: BuildCaptureApp 尾段重排——诊断先行+双打点+phase 序+bundle 门+Commit
    # ------------------------------------------------------------------
    (
        "  const uint64_t epochVal = EpochIssueForPid(pid);\n"
        "  r.Set(\"capture_epoch\", Napi::Number::New(env, (double)epochVal));\n"
        "  // [S+二进制] empty_capture_diagnostics 语义收口（LogEmptyCaptureDiagnostics\n"
        "  // 0x32910 + CaptureSnapshotToNapi 0x30afc）：键仅当诊断串非空才发（官方\n"
        "  // snapshot+0xf0 由 LogEmpty out 参数写入，两触发点之外恒空——健康样本未见\n"
        "  // 此键的根因）。触发A cg-only 侧 children 硬编码 -25212/-1（0x2f234\n"
        "  // mov w6,#-0x627c / x7=#-1）；触发B 传窗口 children 实测值（0x2f5ac）；\n"
        "  // selected_window_id=window_id（触发A 无 AX 窗恒 0）；cg 候选字段无候选时\n"
        "  // 传 0/false（官方 cand==null 走 0x32abc 缺省）。\n"
        "  if (!emptyReason.empty()) {\n"
        "    std::string diagStr;\n"
        "    LogEmptyCaptureDiagnostics(axapp, pid, 0, cgHas ? cgWindowId : 0, cgHas ? cgOn : false,\n"
        "                               emptyReason.c_str(), elsWin != nullptr ? windowId : 0,\n"
        "                               elsWin != nullptr ? childrenErr : -25212,\n"
        "                               elsWin != nullptr ? childrenCount : (int64_t)-1, &diagStr);\n"
        "    if (!diagStr.empty())\n"
        "      r.Set(\"empty_capture_diagnostics\", Napi::String::New(env, diagStr));\n"
        "  }\n"
        "  // epoch 发放已并入上方 EpochIssueForPid（旧「单租约覆盖」登记删除：官方为 per-pid\n"
        "  // 已发窗口语义，见模型注释；[E] 2026-11-20 双 addon 探针勘误）。\n"
        "  // [S] phase=0xd final_identity_check + op=3 process_identity（官方 0x2f61c/0x2f624\n"
        "  // 尾部身份复核位——快照序列化后、释放前）\n"
        "  DroraDiagSetPhase(0xd);\n"
        "  DroraDiagSetOp(3);\n",
        "  // [S+二进制] A5 批次10 尾段重排（官方 CollectCaptureAppSnapshot 出口序）：\n"
        "  // 诊断打点（0x2f23c 触发A/0x2f5ac+0x2f604 触发B 双打点）→phase 0xd+op3\n"
        "  //（0x2f618-0x2f624，仅正常路径）→bundle 身份门（0x2f628-0x2f64c/触发A\n"
        "  // 0x2f248-0x2f26c）→phase 0xe+op 0x1f（0x2f654-0x2f664）→CollectAppSnapshot\n"
        "  //（app 块，已在上方序列化位承载）→CaptureEpochGuard::Commit（0x2f298\n"
        "  // 触发A/0x2f694 正常）→phase 0xf（0x2f6a0 仅正常路径）。键序 capture_epoch\n"
        "  // 先于 empty_capture_diagnostics（CaptureSnapshotToNapi 0x30afc 逐字）。\n"
        "  std::string diagStr;\n"
        "  if (!emptyReason.empty()) {\n"
        "    LogEmptyCaptureDiagnostics(axapp, pid, 0, cgHas ? cgWindowId : 0, cgHas ? cgOn : false,\n"
        "                               emptyReason.c_str(), elsWin != nullptr ? windowId : 0,\n"
        "                               elsWin != nullptr ? childrenErr : -25212,\n"
        "                               elsWin != nullptr ? childrenCount : (int64_t)-1, &diagStr);\n"
        "    // [S] 触发B 双打点（0x2f5b0-0x2f604）：els 向量 begin==end 复检在两调间\n"
        "    // 无变更恒真 → 第二次 LogEmpty 携 out=nullptr 仅日志（同串 stderr 两行）。\n"
        "    if (emptyReason == \"ax-window-empty-tree\")\n"
        "      LogEmptyCaptureDiagnostics(axapp, pid, 0, cgHas ? cgWindowId : 0, cgHas ? cgOn : false,\n"
        "                                 emptyReason.c_str(), elsWin != nullptr ? windowId : 0,\n"
        "                                 elsWin != nullptr ? childrenErr : -25212,\n"
        "                                 elsWin != nullptr ? childrenCount : (int64_t)-1, nullptr);\n"
        "  }\n"
        "  if (elsWin != nullptr) {  // [S] cg-only 路径无 0xd/3 写点\n"
        "    DroraDiagSetPhase(0xd);\n"
        "    DroraDiagSetOp(3);\n"
        "  }\n"
        "  // [S] bundle 身份门（两路径同门）：expectedBundle 非空且活进程 bundle 不符\n"
        "  // →整体 null（正常 0x2f648 cbz w0→0x2f6b0 *out=null；cg-only 0x2f26c\n"
        "  // tbz→0x2f2a8 *out=null——epoch 不提交）。sync CaptureApp 恒传空串。\n"
        "  if (!expectedBundle.empty() && !LivePidMatchesExpectedBundle(pid, expectedBundle)) {\n"
        "    CFRelease(axapp);\n"
        "    if (surfaceDefaultButton != nullptr) CFRelease(surfaceDefaultButton);\n"
        "    if (root != nullptr) CFRelease(root);\n"
        "    if (focusedOk) CFRelease(focused);\n"
        "    if (elsWin != nullptr && elsWin != focused) CFRelease(elsWin);\n"
        "    return env.Null();\n"
        "  }\n"
        "  if (elsWin != nullptr) {  // [S] 0x2f654-0x2f664\n"
        "    DroraDiagSetPhase(0xe);\n"
        "    DroraDiagSetOp(0x1f);\n"
        "  }\n"
        "  const uint64_t epochVal = EpochIssueForPid(pid);  // [S] Commit（触发A 0x2f298/正常 0x2f694）\n"
        "  if (elsWin != nullptr) DroraDiagSetPhase(0xf);  // [S] 0x2f6a0 native_complete\n"
        "  r.Set(\"capture_epoch\", Napi::Number::New(env, (double)epochVal));\n"
        "  if (!diagStr.empty())\n"
        "    r.Set(\"empty_capture_diagnostics\", Napi::String::New(env, diagStr));\n"
        "  // epoch 发放已并入上方 EpochIssueForPid（旧「单租约覆盖」登记删除：官方为 per-pid\n"
        "  // 已发窗口语义，见模型注释；[E] 2026-11-20 双 addon 探针勘误）。\n",
    ),
    # ------------------------------------------------------------------
    # hunk11: sync captureApp——序列化成功自动 MarkCaptureEpochDelivered + 窗口参
    # 数域收紧（整数+≤4294967295.9375，官方 0xb628-0xb69c ccmp 链+frintm 门）
    # ------------------------------------------------------------------
    (
        "  uint32_t reqWid = 0;\n"
        "  if (info.Length() >= 2 && info[1].IsNumber()) {\n"
        "    const double d = info[1].As<Napi::Number>().DoubleValue();\n"
        "    if (d == d && d >= 0.0 && d < 4294967296.0) reqWid = (uint32_t)d;\n"
        "  }\n"
        "  return BuildCaptureApp(info.Env(), info[0].As<Napi::Number>().Int32Value(), reqWid);\n"
        "}\n",
        "  uint32_t reqWid = 0;\n"
        "  if (info.Length() >= 2 && info[1].IsNumber()) {\n"
        "    const double d = info[1].As<Napi::Number>().DoubleValue();\n"
        "    // [S] A5 批次10 收紧（官方 0xb628-0xb69c）：整数（frintm==d）且\n"
        "    // 0≤d≤4294967295.9375（0x41EFFFFFFFFE00000 位型上限）才取——旧\n"
        "    // d<4294967296.0 截断接受 (4294967040,2^32) 非整数与官方 wid=0 分叉。\n"
        "    if (d == d && d >= 0.0 && std::floor(d) == d && d <= 4294967295.9375)\n"
        "      reqWid = (uint32_t)d;\n"
        "  }\n"
        "  const int32_t pid = info[0].As<Napi::Number>().Int32Value();\n"
        "  Napi::Value result = BuildCaptureApp(info.Env(), pid, reqWid);\n"
        "  // [S] A5 批次10：官方 sync CaptureApp 0xb510-0xb518——快照序列化成功即\n"
        "  // MarkCaptureEpochDelivered(pid, snapshot+0xc8)，同步面自动确认（async\n"
        "  // OnOK 无此调用）。ack 幂等语义下与官方逐值一致（[E] epoch-semantics\n"
        "  // S1 重复 ack 恒 true）。sync 恒传空 bundle（0xb4c4 无解析）。\n"
        "  if (result.IsObject()) {\n"
        "    Napi::Value ev = result.As<Napi::Object>().Get(\"capture_epoch\");\n"
        "    if (ev.IsNumber()) EpochMarkDelivered(pid, (uint64_t)ev.As<Napi::Number>().DoubleValue());\n"
        "  }\n"
        "  return result;\n"
        "}\n",
    ),
    # ------------------------------------------------------------------
    # hunk12: captureAppAsync 全量重写（参数面 bundle/wid+准入计数+OnOK 超期丢弃）
    # ------------------------------------------------------------------
    (
        "Napi::Value Mac_captureAppAsync(const Napi::CallbackInfo &info) {\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  if (info.Length() < 1 || !info[0].IsNumber()) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "  uint32_t reqWid = 0;  // [S] 0xb424-0xb69c 同步面同款卫兵\n"
        "  if (info.Length() >= 2 && info[1].IsNumber()) {\n"
        "    const double d = info[1].As<Napi::Number>().DoubleValue();\n"
        "    if (d == d && d >= 0.0 && d < 4294967296.0) reqWid = (uint32_t)d;\n"
        "  }\n"
        "  // [S+二进制] 杂散收口 S4：诊断生命周期接线（官方 CaptureAppAsync 0xba98\n"
        "  // BeginCaptureDiagnostic(pid, windowId, now+12s) 先于 worker 创建；worker\n"
        "  // Execute 入口 phase=1 worker_started（0x3cb4c-0x3cb6c）；完成/分配失败\n"
        "  // EndCaptureDiagnostic（0x3ca28/0xbc18）从表移除）。本重建同步 resolve：\n"
        "  // Begin→TLV 挂载→phase=1→BuildCaptureApp→End→TLV 卸载→resolve——promise\n"
        "  // resolve 后查询恒 null 与官方一致（官方异步 worker 存活窗口内可查非 null，\n"
        "  // 见 stray-closeup.md 限制）。\n"
        "  const int32_t pid = info[0].As<Napi::Number>().Int32Value();\n"
        "  auto diag = DroraBeginCaptureDiagnostic(\n"
        "      pid, reqWid, std::chrono::steady_clock::now() + std::chrono::seconds(12));\n"
        "  g_active_capture_diagnostic = diag;\n"
        "  // [S] micro-stray S6：官方 worker 创建=operator new(std::nothrow)（U 符号\n"
        "  // __ZnwmRKSt9nothrow_t/__ZSt7nothrow 16 站点族之 CaptureAppAsync 侧）；分配\n"
        "  // 失败（0xbc18）→ EndCaptureDiagnostic + resolve null。本重建同步链以 nothrow\n"
        "  // 工作项承载同款分配契约（trivial POD，失败面不可构造 [I]）。\n"
        "  struct DroraCaptureWorkItem { int32_t pid; uint32_t wid; } *work =\n"
        "      new (std::nothrow) DroraCaptureWorkItem{pid, reqWid};\n"
        "  if (work == nullptr) {  // [S] 0xbc18 分配失败面\n"
        "    DroraEndCaptureDiagnostic(diag);\n"
        "    g_active_capture_diagnostic = nullptr;\n"
        "    deferred.Resolve(env.Null());\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  DroraDiagSetPhase(1);  // [S] worker_started\n"
        "  Napi::Value result = BuildCaptureApp(env, work->pid, work->wid);\n"
        "  delete work;\n"
        "  DroraEndCaptureDiagnostic(diag);\n"
        "  g_active_capture_diagnostic = nullptr;\n"
        "  deferred.Resolve(result);\n"
        "  return deferred.Promise();\n"
        "}\n",
        "Napi::Value Mac_captureAppAsync(const Napi::CallbackInfo &info) {\n"
        "  // [S+二进制] A5 批次10 全参数面+准入面复刻（官方 CaptureAppAsync\n"
        "  // 0xb79c-0xbca8 反汇编）。\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  // [S] info[0] 必须 number（0xb7ec typeof）；否则官方 lambda（0x3bc78：\n"
        "  // create_promise+resolve null）早退——本重建 deferred 同形 resolve null。\n"
        "  if (info.Length() < 1 || !info[0].IsNumber()) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "  const int32_t pid = info[0].As<Napi::Number>().Int32Value();\n"
        "  // [S] info[1]=bundle 串位（0xb968-0xbba8）：present 且非 undefined/null →\n"
        "  // 必须 IsString（0xbb7c），非串走 0xbc68 lambda resolve null（非\n"
        "  // TypeError）；Utf8Value→std::string 移交 worker（旧实现误把 info[1]\n"
        "  // 当 windowId——官方 sync 面才是 info[1]=wid）。\n"
        "  std::string bundle;\n"
        "  if (info.Length() >= 2 && !info[1].IsUndefined() && !info[1].IsNull()) {\n"
        "    if (!info[1].IsString()) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "    bundle = info[1].As<Napi::String>().Utf8Value();\n"
        "  }\n"
        "  // [S] info[2]=windowId（0xb9b8-0xbca8）：present 且非 undefined/null →\n"
        "  // 必须 number；有限+>0（0xbc94 fcmp #0.0 b.ls 拒 0/负）+整数（frintm==d）\n"
        "  // +≤4294967295.9375（0x41EFFFFFFFFE00000 位型，b.gt 拒）→fcvtzu；任一\n"
        "  // 不过走 0xbc0c lambda resolve null。\n"
        "  uint32_t reqWid = 0;\n"
        "  if (info.Length() >= 3 && !info[2].IsUndefined() && !info[2].IsNull()) {\n"
        "    if (!info[2].IsNumber()) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "    const double d = info[2].As<Napi::Number>().DoubleValue();\n"
        "    if (!(d == d) || d <= 0.0 || std::floor(d) != d || d > 4294967295.9375) {\n"
        "      deferred.Resolve(env.Null());\n"
        "      return deferred.Promise();\n"
        "    }\n"
        "    reqWid = (uint32_t)d;\n"
        "  }\n"
        "  // [S] 在途准入门（0xba04-0xba48）：全局 u64 原子计数（官方 0xbb000+0xe60）\n"
        "  // >15 即早退（b.hi→lambda resolve null）；CAS 自增；worker 析构 0xca44\n"
        "  // 原子减一。本重建同步链在途恒 ≤1（计数无行为面），按官方形态承载。\n"
        "  static std::atomic<uint64_t> g_captureAdmission{0};\n"
        "  uint64_t adm = g_captureAdmission.load(std::memory_order_relaxed);\n"
        "  if (adm > 15) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "  while (!g_captureAdmission.compare_exchange_weak(adm, adm + 1,\n"
        "                                                   std::memory_order_relaxed)) {\n"
        "    if (adm > 15) { deferred.Resolve(env.Null()); return deferred.Promise(); }\n"
        "  }\n"
        "  struct DroraAdmissionTicket {\n"
        "    std::atomic<uint64_t> &c;\n"
        "    ~DroraAdmissionTicket() { c.fetch_sub(1, std::memory_order_relaxed); }\n"
        "  } admissionTicket{g_captureAdmission};  // [S] worker D1 0xca44 减一\n"
        "  // [S] deadline=now+12s（0xba18 同款 0x2CB417800ns）——Begin 诊断/采集/\n"
        "  // OnOK 超期判定共用（本重建 BuildCaptureApp 内部自算 12s，外层闸以入口\n"
        "  // 时刻为基准，毫秒级偏差不影响超期形态）。\n"
        "  const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(12);\n"
        "  // [S+二进制] 杂散收口 S4：诊断生命周期接线（官方 CaptureAppAsync 0xba98\n"
        "  // BeginCaptureDiagnostic(pid, windowId, deadline) 先于 worker 创建；worker\n"
        "  // Execute 入口 phase=1 worker_started（0x3cb4c-0x3cb6c，TLV 挂载 0x3cb48-\n"
        "  // 0x3cb60）；完成/分配失败 EndCaptureDiagnostic（0x3ca28/0xbc18）从表移除）。\n"
        "  // 本重建同步 resolve：Begin→TLV 挂载→phase=1→BuildCaptureApp→End→TLV\n"
        "  // 卸载→resolve——promise resolve 后查询恒 null 与官方一致（官方异步 worker\n"
        "  // 存活窗口内可查非 null，见 stray-closeup.md 限制）。\n"
        "  auto diag = DroraBeginCaptureDiagnostic(pid, reqWid, deadline);\n"
        "  g_active_capture_diagnostic = diag;\n"
        "  // [S] micro-stray S6：官方 worker 创建=operator new(std::nothrow)（U 符号\n"
        "  // __ZnwmRKSt9nothrow_t/__ZSt7nothrow 16 站点族之 CaptureAppAsync 侧）；分配\n"
        "  // 失败（0xbc18）→ EndCaptureDiagnostic + 计数减 + resolve null。本重建同步链\n"
        "  // 以 nothrow 工作项承载同款分配契约（trivial POD，失败面不可构造 [I]）。\n"
        "  struct DroraCaptureWorkItem {\n"
        "    int32_t pid;\n"
        "    uint32_t wid;\n"
        "    std::string bundle;\n"
        "  } *work = new (std::nothrow) DroraCaptureWorkItem{pid, reqWid, std::move(bundle)};\n"
        "  if (work == nullptr) {  // [S] 0xbc18 分配失败面\n"
        "    DroraEndCaptureDiagnostic(diag);\n"
        "    g_active_capture_diagnostic = nullptr;\n"
        "    deferred.Resolve(env.Null());\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  DroraDiagSetPhase(1);  // [S] worker_started（Execute 0x3cb6c）\n"
        "  Napi::Value result = BuildCaptureApp(env, work->pid, work->wid, work->bundle);\n"
        "  // [S] A5 批次10 OnOK 超期丢弃（官方 OnOK 0x3cbec-0x3cc4c）：快照非空且\n"
        "  // now()>=deadline → DiscardCaptureEpoch(pid, epoch)+丢弃快照 resolve null\n"
        "  //（在途超期保护；sync CaptureApp 0xb4f4-0xb51c 无此门直发）。病理 12s\n"
        "  // 燃尽型 async 双侧同 null。\n"
        "  if (!result.IsNull() && std::chrono::steady_clock::now() >= deadline) {\n"
        "    Napi::Value ev = result.As<Napi::Object>().Get(\"capture_epoch\");\n"
        "    if (ev.IsNumber()) EpochDiscard(pid, (uint64_t)ev.As<Napi::Number>().DoubleValue());\n"
        "    result = env.Null();\n"
        "  }\n"
        "  delete work;\n"
        "  DroraEndCaptureDiagnostic(diag);\n"
        "  g_active_capture_diagnostic = nullptr;\n"
        "  deferred.Resolve(result);\n"
        "  return deferred.Promise();\n"
        "}\n",
    ),
]


def main() -> int:
    check_only = "--check" in sys.argv
    with open(GEN, encoding="utf-8") as f:
        src = f.read()
    bad = []
    applied = 0
    for i, (old, new) in enumerate(HUNKS, 1):
        name = f"hunk{i}"
        n = src.count(old)
        if n != 1:
            bad.append(f"{name}: 锚文本出现 {n} 次（应为 1）")
            continue
        if not check_only:
            src = src.replace(old, new, 1)
        applied += 1
        print(f"OK {name}")
    if bad:
        for b in bad:
            print(f"锚点校验失败: {b}", file=sys.stderr)
        return 1
    if check_only:
        print(f"check: {applied}/{len(HUNKS)} 锚全部命中")
        return 0
    with open(GEN, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {GEN}: {len(HUNKS)} hunks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
