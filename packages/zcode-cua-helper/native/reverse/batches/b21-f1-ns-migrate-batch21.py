#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""匿名 ns 名形迁移域（批次 21 施工1·F1，2026-11-23）——b21-f1-ns-migrate-batch21.py

任务=multitu①53+global-exempt annex 1=54 枚官方匿名 ns 名形（__ZN12_GLOBAL__N_1
系）在我方产物的逐位落位。主口径=实名逐位对齐（账册 c1 官方名逐位出现于我方
nm 输出）；canon 无关但辅口径同测（v2.1 冻结件 nmdiff19.mjs 9,539B/e8817737）。
施工面（零行为形态迁移，六机制）：
  ① bg 域匿名 ns 包裹（OP S1/S2）：background_input_macos.mm 自 bgop_block 起
     至 bg_pub 尾整域包入 namespace{}——域内 41 枚（18 NAPI 包装+QueueBackground
     Input+λ+guard+worker 五法+两请求结构+焦点会话族+SkyLight 族+BoundsArray
     (Env,CGRect)+PublishGhostMove(global-exempt annex)+PreparedMousePair(自
     header 迁入)）全部转官方 (anon):: 形；bg_tail 区（ZCodePost/SetCps/
     ms_since/RegisterBackgroundInput=官方 T 形）留全局。
  ② 主 TU 回迁 7 枚（OP D1/D1b/D3/D3b）：de-static 表+lift 表+A 段声明摘除环
     摘除 LivePidMatchesExpectedBundle/LiveFrontmostPid/ReadFrontmostPid/
     PointToJs/FrontmostPid/CursorPoint/ModifierFlags——定义回 A 段原位匿名 ns
     （ReadFrontmostPid 原 ns 块随外层包裹自然成双层=官方 0x42d54 形）；配
     used 钉防内联消隐（M1/M2/M4/M5）；bg BoundsArray 调用全局限定（M3）。
  ③ per-TU 自持副本（OP S1 内 BG21_F1_BG_COPIES+P0）：PointToJs/FrontmostPid/
     CursorPoint/ModifierFlags bg 四副本+LivePidMatchesExpectedBundle pip 副本
     （VerifiedPipStartWorker SCK 回退门消费）——同体纯函数零共享状态。
  ④ waitstate ARC TU 同体副本包裹（OP W1/W2）。
  ⑤ pip pss 块包裹（OP P1/P2）：CopyPipVisibleScreenSnapshot+PipScreenSnapshot
     →官方 0x76cc8 形（λ $_0clES1_ 随迁）。
  ⑥ TestProjectionRect 包裹（OP T1/T2）→官方 0x43f1c 形。
  ⑦ header 面退役（OP H1/H2）：7 枚外联声明摘除+PreparedMousePair 迁出。
  ⑧ 类型名回官方（OP R1/R2 全替换）：DroraBgInputOp→BackgroundInputOperation
     （54 处）、DroraBackgroundInputRequest→BackgroundInputRequest（4 处）——
     QueueBackgroundInput/BackgroundInputRequestD1 实名口径必需（canonD 映射
     随之名下无操作化，冻结件不动）。
演练实测（沙箱 /tmp/batch21-f1，node 24.14.0+repo node-gyp 12.4.0）：
  136 导出一致（check-ax-native-interface：136/136+128 调用点全可解析）；
  54/54 实名清零（nm -p t/T 面逐位）；canon v2.1 同会话双侧：official-only
  140→86（−54 整、消解集与 54 清单集合恒等）、ours-extra 288→226（−62=旧形
  消退 68−新形 6）；缝除面账册外 25 枚前后状态 diff=0；探针严格态
  D(new,base)=∅（probe-matrix-v2 118 项背靠背）。证据链见同名 .md。
用法：
  python3 b21-f1-ns-migrate-batch21.py <generate-mac-rebuilt.py>   # 应用
  python3 b21-f1-ns-migrate-batch21.py <generate-mac-rebuilt.py> --check
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
"""

import json
import os
import sys

SENTINEL = "[b21-f1-ns-migrate-batch21-APPLIED]"

OPS_META = json.loads(r"""[
 {
  "id": "D1-destatic表摘除7枚",
  "old": "        (\"static bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {\",\n         \"bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {\"),\n        (\"static int32_t LiveFrontmostPid() {\",\n         \"int32_t LiveFrontmostPid() {\"),\n        (\"static int32_t ReadFrontmostPid() {\",\n         \"int32_t ReadFrontmostPid() {\"),\n        (\"static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\",\n         \"Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\"),\n        (\"static int32_t FrontmostPid() {\",\n         \"int32_t FrontmostPid() {\"),\n        (\"static CGPoint CursorPoint() {\",\n         \"CGPoint CursorPoint() {\"),\n        (\"static int ButtonForString(const std::string &b) {\",",
  "new": "        (\"static int ButtonForString(const std::string &b) {\","
 },
 {
  "id": "D1b-ModifierFlags destatic 摘除",
  "old": "        (\"static uint64_t ModifierFlags(const std::string &s) {\",\n         \"uint64_t ModifierFlags(const std::string &s) {\"),\n    ]:",
  "new": "    ]:"
 },
 {
  "id": "D2-声明destatic op摘除",
  "old": "    # 内部 static 前置声明同步去 static（防链接性冲突）\n    main_text = _duotu_replace_once(\n        main_text,\n        \"static int32_t LiveFrontmostPid();  // xuming-batch13\",\n        \"int32_t LiveFrontmostPid();  // [duotu19-步2] 外联面（bg TU 消费）——xuming-batch13\")",
  "new": "    # [b21-f1-ns-migrate] LiveFrontmostPid 前置声明保留 static（定义回迁 A 段匿名 ns 原位\n    # ——官方 0x288d8 单层形；本域 5b 消费点在其定义之前）"
 },
 {
  "id": "D3-lift表摘除6枚run",
  "old": "        \"bool BundleMatches(int32_t pid, const std::string &expected) {\",\n        \"bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {\",\n        \"int32_t LiveFrontmostPid() {\",\n        \"int32_t ReadFrontmostPid() {\",\n        \"Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\",\n        \"int32_t FrontmostPid() {\",\n        \"CGPoint CursorPoint() {\",\n        \"int ButtonForString(const std::string &b) {\",",
  "new": "        \"bool BundleMatches(int32_t pid, const std::string &expected) {\",\n        \"int ButtonForString(const std::string &b) {\","
 },
 {
  "id": "D3b-ModifierFlags lift 摘除",
  "old": "        \"uint64_t ModifierFlags(const std::string &s) {\",\n        \"bool PostPreparedToPid(int32_t pid, CGEventRef e) {\",",
  "new": "        \"bool PostPreparedToPid(int32_t pid, CGEventRef e) {\","
 },
 {
  "id": "D4-A段残留声明摘除环摘除",
  "old": "    # A 段内残留前置声明摘除（内部声明会遮蔽全局定义——绑定错位）\n    for _decl in [\n        \"int32_t LiveFrontmostPid();  // [duotu19-步2] 外联面（bg TU 消费）——xuming-batch13：官方 LiveFrontmostPid@0x288d8（单层匿名 ns——外层声明、定义在 5i-1 段；嵌套 ns 内声\",\n    ]:\n        _di = main_text.find(_decl.split(\"——\")[0])\n        if _di < 0:\n            _duotu_die(\"A 段内残留声明锚缺失\")\n        _dlo = main_text.rfind(\"\\n\", 0, _di) + 1\n        _dhi = main_text.find(\"\\n\", _di) + 1\n        main_text = main_text[:_dlo] + main_text[_dhi:]",
  "new": "    # [b21-f1-ns-migrate] A 段 LiveFrontmostPid/ReadFrontmostPid 前置声明保留\n    # （定义回迁 A 段同体无名命名空间——声明/定义一致，无需摘除）"
 },
 {
  "id": "M1-LivePidMatches used 主TU原位",
  "old": "// —— 杂散收口 S1：activateAppFrameSurface 依赖 helpers（官方反汇编，2026-11-21）——\n// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或\n// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier\n// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==\n// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。\nstatic bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {",
  "new": "// —— 杂散收口 S1：activateAppFrameSurface 依赖 helpers（官方反汇编，2026-11-21）——\n// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或\n// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier\n// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==\n// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。\n__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x31528 独立发射在位）\nstatic bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {"
 },
 {
  "id": "M2-LiveFrontmostPid used 主TU原位",
  "old": "static int32_t LiveFrontmostPid() {\n#pragma clang diagnostic push",
  "new": "__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x288d8 独立发射在位）\nstatic int32_t LiveFrontmostPid() {\n#pragma clang diagnostic push"
 },
 {
  "id": "M4-PointToJs used 主TU原位",
  "old": "static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\n  Napi::Array a = Napi::Array::New(env, 2);",
  "new": "__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x5af58 独立发射在位——主 TU 原位回迁后与 bg 副本同名 join）\nstatic Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\n  Napi::Array a = Napi::Array::New(env, 2);"
 },
 {
  "id": "M5-ModifierFlags used 主TU原位",
  "old": "static uint64_t ModifierFlags(const std::string &s) {\n  uint64_t f = 0;",
  "new": "__attribute__((used))  // [b21-f1] 防 -O3 内联消隐（官方 0x5c464 独立发射在位——主 TU 原位回迁后与 bg 副本同名 join）\nstatic uint64_t ModifierFlags(const std::string &s) {\n  uint64_t f = 0;"
 },
 {
  "id": "M3-bg BoundsArray 全局限定",
  "old": "  return BoundsArray(env, b);",
  "new": "  return ::BoundsArray(env, b);  // [b21-f1] 全局限定（bg 域匿名 ns 包裹后 CGRect\n                                    // 重载遮蔽全局 double* 版——跨 TU header 外联面）"
 },
 {
  "id": "S1-BG副本常量+bg域包裹开",
  "old": "    bg_text = (_tu_preamble(\"background_input_macos\",\n                \"5i-2 SkyLight/WindowTarget 基础+5i-5 焦点会话状态机+ToWindow/Begin-End 族\"\n                \"+BackgroundInputWorker+PublishGhostMove/Click（官方 0x5c884/0x5cc74 归属）\"\n                \"+ZCodePostKeyboardEventToWindow/SetCpsActivationDisabled/\"\n                \"background_input_ms_since_focus_end_for_pid+RegisterBackgroundInput\")\n               + \"// [duotu19-步2] c2-deep 队列面声明块迁入（DroraBgInputOp+QueueBackgroundInput）\\n\"\n               + bgop_block + \"\\n\"",
  "new": "    # [b21-f1-ns-migrate] 主 TU 助手 per-TU 自持副本（官方各 TU 自持局部 t 形——\n    # duotu-split-batch19.md §七.2 既定面；bg 消费点 PointToJs×2/FrontmostPid×3/\n    # CursorPoint×2/ModifierFlags×1；同体纯函数零共享状态，行为零改变）。\n    BG21_F1_BG_COPIES = (\n        \"__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5af58 独立发射在位）\\n\"\n        \"static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {\\n\"\n        \"  Napi::Array a = Napi::Array::New(env, 2);\\n\"\n        \"  a[(uint32_t)0] = Napi::Number::New(env, pt.x);\\n\"\n        \"  a[(uint32_t)1] = Napi::Number::New(env, pt.y);\\n\"\n        \"  return a;\\n\"\n        \"}\\n\"\n        \"__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5aee4 独立发射在位）\\n\"\n        \"static int32_t FrontmostPid() {\\n\"\n        \"  @autoreleasepool {\\n\"\n        \"    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;\\n\"\n        \"    return front == nil ? 0 : front.processIdentifier;\\n\"\n        \"  }\\n\"\n        \"}\\n\"\n        \"__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5af94 独立发射在位）\\n\"\n        \"static CGPoint CursorPoint() {\\n\"\n        \"  CGEventRef e = CGEventCreate(nullptr);\\n\"\n        \"  if (e == nullptr) return CGPointZero;\\n\"\n        \"  const CGPoint pt = CGEventGetLocation(e);\\n\"\n        \"  CFRelease(e);\\n\"\n        \"  return pt;\\n\"\n        \"}\\n\"\n        \"__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5c464 独立发射在位）\\n\"\n        \"static uint64_t ModifierFlags(const std::string &s) {\\n\"\n        \"  uint64_t f = 0;\\n\"\n        \"  if (s.find(\\\"cmd\\\") != std::string::npos || s.find(\\\"command\\\") != std::string::npos)\\n\"\n        \"    f |= kCGEventFlagMaskCommand;\\n\"\n        \"  if (s.find(\\\"shift\\\") != std::string::npos) f |= kCGEventFlagMaskShift;\\n\"\n        \"  if (s.find(\\\"opt\\\") != std::string::npos || s.find(\\\"alt\\\") != std::string::npos)\\n\"\n        \"    f |= kCGEventFlagMaskAlternate;\\n\"\n        \"  if (s.find(\\\"ctrl\\\") != std::string::npos || s.find(\\\"control\\\") != std::string::npos)\\n\"\n        \"    f |= kCGEventFlagMaskControl;\\n\"\n        \"  return f;\\n\"\n        \"}\\n\\n\")\n    bg_text = (_tu_preamble(\"background_input_macos\",\n                \"5i-2 SkyLight/WindowTarget 基础+5i-5 焦点会话状态机+ToWindow/Begin-End 族\"\n                \"+BackgroundInputWorker+PublishGhostMove/Click（官方 0x5c884/0x5cc74 归属）\"\n                \"+ZCodePostKeyboardEventToWindow/SetCpsActivationDisabled/\"\n                \"background_input_ms_since_focus_end_for_pid+RegisterBackgroundInput\")\n               + \"namespace {  // [b21-f1-ns-migrate] bg 域匿名 ns（官方 (anonymous namespace)::\\n\"\n               \"// 形——multitu①53+global-exempt annex 1=54 枚名形迁移；零行为=纯链接形+\\n\"\n               \"// 类型 TU 自持，域内代码零改动）\\n\"\n               + BG21_F1_BG_COPIES\n               + _SEAM_HEADER_EXTRA.rstrip(\"\\n\") + \"\\n\\n\"\n               + \"// [duotu19-步2] c2-deep 队列面声明块迁入（DroraBgInputOp+QueueBackgroundInput）\\n\"\n               + bgop_block + \"\\n\""
 },
 {
  "id": "S2-bg域包裹闭",
  "old": "\"面跨 TU 调用=官方同构缝）\\n\" + bg_pub.rstrip(\"\\n\") + \"\\n\"\n               + bg_tail.rstrip(\"\\n\") + \"\\n\" + regbi_block.rstrip(\"\\n\") + \"\\n\")",
  "new": "\"面跨 TU 调用=官方同构缝）\\n\" + bg_pub.rstrip(\"\\n\") + \"\\n\"\n               + \"}  // namespace [b21-f1-ns-migrate] bg 域匿名 ns 闭合（bg_tail 区\\n\"\n               \"// ZCodePost/SetCps/ms_since/RegisterBackgroundInput=官方 T 形留全局）\\n\"\n               + bg_tail.rstrip(\"\\n\") + \"\\n\" + regbi_block.rstrip(\"\\n\") + \"\\n\")"
 },
 {
  "id": "H1-header 7 声明全摘",
  "old": "        \"bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle);\\n\"\n        'extern \"C\" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);\\n'\n        \"int32_t LiveFrontmostPid();\\n\"\n        \"int32_t ReadFrontmostPid();\\n\"\n        \"Napi::Array PointToJs(Napi::Env env, CGPoint pt);\\n\"\n        \"int32_t FrontmostPid();\\n\"\n        \"CGPoint CursorPoint();\\n\"\n        \"int ButtonForString(const std::string &b);\\n\"\n        \"uint64_t ModifierFlags(const std::string &s);\\n\"",
  "new": "        'extern \"C\" AXError _AXUIElementGetWindow(AXUIElementRef element, uint32_t *windowID);\\n'\n        \"int ButtonForString(const std::string &b);\\n\""
 },
 {
  "id": "H2-header PMP 摘除",
  "old": "        \"// —— 跨 TU 共享类型（PreparedMousePair——主 TU 注入域+bg Execute 消费；\\n\"\n        \"// 类内 inline 成员=ODR 安全，官方形态=bg TU 内 anon-ns t 形，登记形态差）——\\n\"\n        + _SEAM_HEADER_EXTRA)",
  "new": "        \"// [b21-f1-ns-migrate] PreparedMousePair 迁 bg TU 匿名 ns（消费面=bg Execute；\\n\"\n        \"// 官方形态=bg TU 内 anon-ns t 形——本批落位，原 header 共享面退役）\\n\")"
 },
 {
  "id": "W1-waitstate 副本包裹开",
  "old": "extern NSString *const SCStreamFrameInfoScreenRect;\n}\n\n\n// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或\n// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier\n// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==\n// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。\nstatic bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {",
  "new": "extern NSString *const SCStreamFrameInfoScreenRect;\n}\n\n\n// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或\n// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier\n// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==\n// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。\nnamespace {  // [b21-f1-ns-migrate] waitstate ARC TU 同体副本包裹（主 TU 原位回迁后\n// 符号面 join 官方 0x31528 形；行为零改变）\nstatic bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {\n  if (pid < 1 || expectedBundle.empty()) return false;"
 },
 {
  "id": "W2-waitstate 副本包裹闭",
  "old": "    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    return r == NSOrderedSame;\n  }\n}\n\nnamespace {\n\nstatic void PipLog(const char *fmt, ...) {",
  "new": "    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    return r == NSOrderedSame;\n  }\n}\n}  // namespace [b21-f1-ns-migrate]（waitstate LivePidMatchesExpectedBundle 副本）\n\nnamespace {\n\nstatic void PipLog(const char *fmt, ...) {"
 },
 {
  "id": "P0-pip LivePidMatches 副本",
  "old": "    pip_text = (_tu_preamble(\"pip_window\",\n                \"5f PiP 控制面/ObjC 类/Pip* NAPI 面/RegisterPip\")\n               + pss_block + \"\\n\"",
  "new": "    # [b21-f1-ns-migrate] pip TU per-TU 自持副本（VerifiedPipStartWorker Execute\n    # SCK 回退门消费——c2-deep-batch12 官方 0x9120c 调用点同体；纯函数零共享状态）\n    BG21_F1_PIP_COPY = (\n        \"namespace {  // [b21-f1-ns-migrate] pip TU 自持副本（header 外联面退役后 TU 自持）\\n\"\n        \"__attribute__((used))  // [b21-f1] 防内联消隐（与主 TU/waitstate 副本同名 join）\\n\"\n        \"static bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {\\n\"\n        \"  if (pid < 1 || expectedBundle.empty()) return false;\\n\"\n        \"  @autoreleasepool {\\n\"\n        \"    NSRunningApplication *app =\\n\"\n        \"        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];\\n\"\n        \"    if (app == nil || app.isTerminated) return false;\\n\"\n        \"    NSString *liveBundle = app.bundleIdentifier;\\n\"\n        \"    if (liveBundle == nil) return false;\\n\"\n        \"    NSString *expected = [[NSString alloc] initWithBytes:expectedBundle.data()\\n\"\n        \"                                                  length:expectedBundle.size()\\n\"\n        \"                                                encoding:NSUTF8StringEncoding];\\n\"\n        \"    if (expected == nil) return false;\\n\"\n        \"    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\\n\"\n        \"    return r == NSOrderedSame;\\n\"\n        \"  }\\n\"\n        \"}\\n\"\n        \"}  // namespace [b21-f1-ns-migrate]\\n\\n\")\n    pip_text = (_tu_preamble(\"pip_window\",\n                \"5f PiP 控制面/ObjC 类/Pip* NAPI 面/RegisterPip\")\n               + BG21_F1_PIP_COPY\n               + pss_block + \"\\n\""
 },
 {
  "id": "P1-pip pss 包裹开",
  "old": "struct PipScreenSnapshot {\n  CGRect bounds[32];",
  "new": "namespace {  // [b21-f1-ns-migrate] 官方 0x76cc8 匿名 ns 形（pip TU 快照域——\n// CopyPipVisibleScreenSnapshot+PipScreenSnapshot；结构体无 mangled 面）\nstruct PipScreenSnapshot {\n  CGRect bounds[32];"
 },
 {
  "id": "P2-pip pss 包裹闭",
  "old": "  out.valid = out.count > 0;  // 快照有效（官方语义：空→commit fail）\n  return out;\n}",
  "new": "  out.valid = out.count > 0;  // 快照有效（官方语义：空→commit fail）\n  return out;\n}\n}  // namespace [b21-f1-ns-migrate]（CopyPipVisibleScreenSnapshot）"
 },
 {
  "id": "T1-TestProjectionRect 包裹开",
  "old": "static bool TestProjectionRect(const Napi::Value &v, CGRect *out) {\n  if (out == nullptr) return false;",
  "new": "namespace {  // [b21-f1-ns-migrate] 官方 0x43f1c 匿名 ns 形（ax TU）\nstatic bool TestProjectionRect(const Napi::Value &v, CGRect *out) {\n  if (out == nullptr) return false;"
 },
 {
  "id": "T2-TestProjectionRect 包裹闭",
  "old": "  *out = CGRectMake(c[0], c[1], c[2], c[3]);\n  return true;\n}\n// [S][E] ComputeFrameContentProjection（0x40cf0）(content, frame, outW, outH,",
  "new": "  *out = CGRectMake(c[0], c[1], c[2], c[3]);\n  return true;\n}\n}  // namespace [b21-f1-ns-migrate]（TestProjectionRect）\n// [S][E] ComputeFrameContentProjection（0x40cf0）(content, frame, outW, outH,"
 },
 {
  "id": "R1-枚举改官方名",
  "old": "DroraBgInputOp",
  "new": "BackgroundInputOperation",
  "all": true
 },
 {
  "id": "R2-请求结构改官方名",
  "old": "DroraBackgroundInputRequest",
  "new": "BackgroundInputRequest",
  "all": true
 }
]""")


def apply_or_check(path, check_only):
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: 目标不存在 {path}")
        return 2
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if SENTINEL in text:
        print("already applied（sentinel 在位）")
        return 0 if check_only else 3
    for op in OPS_META:
        c = text.count(op["old"])
        if op.get("all"):
            if c == 0:
                print(f"ANCHOR-FAIL(all): {op['id']} count=0")
                return 2
        elif c != 1:
            print(f"ANCHOR-FAIL: {op['id']} count={c}")
            return 2
    if check_only:
        print(f"check OK: {len(OPS_META)}/{len(OPS_META)} 锚按序全命中（未应用态）")
        return 0
    for op in OPS_META:
        old, new = op["old"], op["new"]
        if op.get("all"):
            text = text.replace(old, new)
        else:
            text = text.replace(old, new, 1)
    text += (
        "\n# [b21-f1-ns-migrate-batch21-APPLIED] 匿名 ns 名形迁移域（批次 21 施工1·F1：\n"
        "# multitu①53+global-exempt annex 1=54 枚——bg 域匿名 ns 包裹+主 TU 回迁 7 枚+\n"
        "# bg/pip per-TU 自持副本 5 枚+waitstate/pip/TestProjectionRect 包裹+header 外联面\n"
        "# 退役+类型名回官方 2 枚。证据链见 batches/b21-f1-ns-migrate-batch21.md。\n"
    )
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"applied: {len(OPS_META)}/{len(OPS_META)} ops，哨兵已写")
    return 0


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if not args:
        print("用法: b21-f1-ns-migrate-batch21.py <generate-mac-rebuilt.py> [--check]")
        return 2
    return apply_or_check(args[0], check_only)


if __name__ == "__main__":
    sys.exit(main())
