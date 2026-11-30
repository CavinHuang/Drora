#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""采集细节收口域补丁（batches/capture_details.py）——批次 2026-11-20。

对生成器 packages/zcode-cua-helper/native/reverse/generate-mac-rebuilt.py 施加
「采集细节收口」域的全部修改（官方 0.6.5 ax_native.node 二进制取证）：

  1. deadline停机闸          CaptureApp 0xb4b8 / CaptureAppAsync 0xba18 同款常量
                             0x2CB417800ns = 12s（mov #0x7800; movk #0xcb41,lsl#16;
                             movk #0x2,lsl#32）：deadline = now()+12s；入口闸
                             （CollectCaptureAppSnapshot 0x2e6bc 超时→null snapshot）
  2. BuildTreeNode-deadline  签名追加 deadline 参数；入口闸（CollectElementSnapshot
                             0x349dc，官方 20 处逐属性闸 → 本重建入口/children 读/
                             递归循环三处结构性闸 [I]）
  3. elsChildren-闸与实测值   children 读前置闸（0x2f2e0）+ 循环闸（0x2f434）+
                             childrenErr/childrenCount 落地（ax-window-empty-tree
                             触发时的实测字段：失败 -25212/-1，官方 0x2f4e4/0x2f4ec）
  4. menubar-逐项闸          段入口闸 + 逐项 break（CollectMenuBarElements 0x32458）
  5. 级联2-AXWindows[0]      CopyBestWindow 0x32094 反汇编勘误：focused→AXMainWindow
                             (0x32158)→AXWindows[0](0x32214)，每步 deadline 闸
                             （0x320b0/0x3212c/0x3219c）。旧「CG layer-0 面积最大候选
                             id 匹配」系 iTerm 69857 单样本巧合，无二进制依据；
  6. 无窗无候选-null         elsWin==nullptr 且无 CG 候选 → 整体 null（官方 0x2ebbc
                             cbz [sp+0x34] → 0x2ecec *out=null），不再产出 menubar-only
  7. mainFlag-AXMain直读     0x2f050-0x2f074：main = CopyBoolAttr(选中窗,"AXMain",
                             false)（cfstring 0xb5758 逐字）；focused = (原始 window_id
                             == CopyFocusedWindowId(app))（0x2f088-0x2f0a0，
                             CopyFocusedWindowId 0x2cca0 = AXFocusedWindow→
                             _AXUIElementGetWindow，id==0/错→false）。上轮「AXMainWindow
                             id 对比 focused id」为形态近似，本轮按域指令切换官方实义
  8. windowId-CG候选兜底     _AXUIElementGetWindow 失败 → CG 候选 id（官方 0x2efcc
                             cgHas → 0x2efd4 [x21+0x80]=[sp+0xc0]），删除无依据的
                             CgFirstWindowIdForPid（CG 全列表首个）近似
  9. 诊断双触发+格式串       LogEmptyCaptureDiagnostics 0x32910 复刻（helper）：
                             触发A cg-only-no-ax-window（0x2f23c，children 硬编码
                             -25212/-1——w6=#-0x627c/x7=#-1）；触发B
                             ax-window-empty-tree（0x2f5ac，els 空——向量 begin==end
                             0x2f534 判定；0x2f604 二次 NSLog 携 out=null）。
                             格式串 0xb5978 逐字（ax_window_ids 非空无尖括号、空为
                             "<none>" 字面量 0xaa407；windows_count 读取失败 -1）。
                             root 尾键 empty_capture_diagnostics 仅诊断串非空才发
                             （CaptureSnapshotToNapi 0x30afc）——上午健康样本未见此键
                             的根因：两触发点之外官方恒不写 snapshot+0xf0
 10. 超时逐位复刻+EnhancedUI  AXUIElementSetMessagingTimeout 勘误：官方 4 处调用点均
                             fmov s0,w8（float 0.3f 位模式）→ double 实收非规格化
                             0x000000003E99999A（官方 float 原型声明产物），逐位复刻
                             （BetterDisplay 1236 实测：官方 12032ms=12s 闸真触发 vs
                             实数 0.3 版 49ms）
 11. warm+stabilize首拍等待   WarmAccessibilityTree（0x2bf88：ManualAccessibility+
                             EnhancedUserUI 双发 + launch-key 缓存 map<pid,bundle:启动
                             时间>，「本次启动首拍」返回 true）→ 首拍且得窗时
                             WaitForChildrenStableUntil（0x2d320：60ms 轮询 AXChildren
                             计数至连续两次同非零值或 12s 燃尽）——BetterDisplay 1236
                             病理路径在此燃尽 12s → els=0 → ax-window-empty-tree 触发
 12. bounds/GetWindow读闸     窗口路径 bounds 读（0x2eccc/0x2ed00）与 _AXUIElementGetWindow
                             （0x2ef8c）补 deadline 闸（超时保持零界/无 id——1236 官方
                             bounds=[0,0,0,0] window_id=null 的来源）
 13. CG候选硬门+计分          FindBestCGWindowForPid（0x3174c）逐条复刻：layer==0 +
                             windowId>=1 + width>=2.0 + height>=2.0 + 面积>=4.0 硬门
                             （BetterDisplay 1236 的 1×1 帮助窗由此被拒——旧版误收为
                             候选 9043 的差异根因）；score=面积+(onscreen?1e12:0)，
                             严格大于才替换（并列保首个）

用法（整合工程师串行合入）：python3 batches/capture_details.py
  只改 generate-mac-rebuilt.py；成功打印每个锚点 OK 并退出 0；
  任一锚点在目标文件中不存在/不唯一时打印锚名并以非零码退出（不写回任何改动）。
  合入后需重跑 generate-mac-rebuilt.py 再生 src/ax_native_mac.mm 并重编 addon。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))

# (锚名, 旧文本, 新文本) —— 旧文本均取自批次 3 合入后的生成器现状，逐字节核对。
HUNKS = [
    # ---------------------------------------------------------------- 1. deadline 常量 + 入口闸 + CG 候选先行 + EnhancedUI + 0.3s 勘误
    ('BuildCaptureApp-deadline与超时勘误',
     'static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid) {\n'
     '  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];\n'
     '  if (app == nil) return env.Null();  // [E] 非法/不存在 pid → null\n'
     '  AXUIElementRef axapp = AXUIElementCreateApplication(pid);\n'
     '  if (axapp == nullptr) return env.Null();\n'
     '  // [S]+[I] AXManualAccessibility（官方二进制 strings ×2，2026-11-20 取证）：对目标 app\n'
     '  // 打开手动无障碍再读树——官方在受限调用方环境（无 per-app trust）仍能取深树的本源\n'
     '  // （双 addon 同环境对照：官方 12 元素/AXSplitGroup 根 vs 旧实现 1 元素/AXWindow 根）。\n'
     '  // 幂等可写；失败静默（有 trust 的环境本来可读，无 trust 环境尽力解锁）。\n'
     '  AXUIElementSetAttributeValue(axapp, CFSTR("AXManualAccessibility"), kCFBooleanTrue);\n'
     '  // [S] 官方 symbols 独有：AXUIElementSetMessagingTimeout——受限/慢目标 app 的单属性\n'
     '  // 读取默认全局超时内容易 cannot-complete；按元素设长超时（6s）后官方仍可读深树。\n'
     '  AXUIElementSetMessagingTimeout(axapp, 6.0);\n',
     'static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid) {\n'
     '  // [S+二进制] 官方 deadline 停机闸常量（CaptureApp 0xb4b8 / CaptureAppAsync\n'
     '  // 0xba18 同款 mov #0x7800; movk #0xcb41,lsl#16; movk #0x2,lsl#32 =\n'
     '  // 0x2CB417800ns = 12s）：deadline = steady_clock::now()+12s，贯穿级联选窗/\n'
     '  // els children 读/children 循环/menubar 段/mainFlag+focused 段——官方在逐属性\n'
     '  // 读取前均有 now()>=deadline 跳过闸（CollectCaptureAppSnapshot 入口 0x2e6bc\n'
     '  // 超时直接产出 null snapshot；CollectElementSnapshot 共 20 处闸）。\n'
     '  const std::chrono::steady_clock::time_point deadline =\n'
     '      std::chrono::steady_clock::now() + std::chrono::seconds(12);\n'
     '  if (std::chrono::steady_clock::now() >= deadline) return env.Null();  // [S] 入口闸 0x2e6bc\n'
     '  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];\n'
     '  if (app == nil) return env.Null();  // [E] 非法/不存在 pid → null\n'
     '  AXUIElementRef axapp = AXUIElementCreateApplication(pid);\n'
     '  if (axapp == nullptr) return env.Null();\n'
     '  // [S]+[I] AXManualAccessibility（官方二进制 strings ×2，2026-11-20 取证）：对目标 app\n'
     '  // 打开手动无障碍再读树——官方在受限调用方环境（无 per-app trust）仍能取深树的本源\n'
     '  // （双 addon 同环境对照：官方 12 元素/AXSplitGroup 根 vs 旧实现 1 元素/AXWindow 根）。\n'
     '  // 幂等可写；失败静默。官方与第二发 AXEnhancedUserInterface=true 同在\n'
     '  // WarmAccessibilityTree（0x2c004/0x2c02c，cfstring 0xb5698/0xb56b8 逐字）——\n'
     '  // 见下方复刻函数（含 launch-key 缓存与「首拍」布尔）。\n'
     '  // [S+二进制] AXUIElementSetMessagingTimeout 逐位复刻（2026-11-20 勘误×2）：官方\n'
     '  // 4 处调用点（0x2e928 等）均为 mov w8,#0x999a; movk w8,#0x3e99,lsl#16;\n'
     '  // fmov s0,w8——float 0.3f 位模式写入 s0（写 S 寄存器使 d0 高 32 位清零），\n'
     '  // CFTimeInterval(double) 实收位模式 0x000000003E99999A 的非规格化小数\n'
     '  // ≈6.9e-39（官方按 float 原型声明该参数所致；另有 0.75 位点 0x27c90 同型）。\n'
     '  // 此前 6.0 为无二进制依据的 [I] 推断；实数 0.3 亦非逐位同值——实测对照\n'
     '  // （BetterDisplay 1236）：官方 12032ms（12s deadline 闸真触发：慢属性燃尽\n'
     '  // 超时 → els=0 → ax-window-empty-tree），实数 0.3 版仅 49ms 且 menubar 读取\n'
     '  // 成功（els=5）→ 必须逐位复刻方能同形态。\n'
     '  {\n'
     '    uint64_t timeoutBits = 0x000000003E99999AULL;\n'
     '    double timeoutVal;\n'
     '    memcpy(&timeoutVal, &timeoutBits, sizeof(timeoutVal));\n'
     '    AXUIElementSetMessagingTimeout(axapp, timeoutVal);\n'
     '  }\n'
     '  // [S] CG 候选先行（官方 FindBestCGWindowForPid 0x2e990 无条件先行，产出\n'
     '  // CGWindowCandidate{id,bounds,name,onscreen}）：服务 window_id 兜底（0x2efcc\n'
     '  // GetWindow 失败→候选 id 0x2efd4）与 cg-only 空窗回落段（0x2ebbc 无 AX 窗时）。\n'
     '  int32_t cgWindowId = 0;\n'
     '  double cgB[4] = {0, 0, 0, 0};\n'
     '  bool cgOn = false;\n'
     '  const bool cgHas = CgBestLayer0WindowForPid(pid, &cgWindowId, cgB, &cgOn);\n'
     '  // [S] 官方在 CG 候选后、选窗级联前调 WarmAccessibilityTree（0x2ea78→0x2bf88）：\n'
     '  // 发 ManualAccessibility/EnhancedUserInterface 两属性 + 查 launch-key 缓存，返回\n'
     '  // 「本次 app 启动是否首拍」——级联得窗后仅首拍执行 WaitForChildrenStableUntil\n'
     '  //（0x2eb4c：warm==0 或 elsWin==null 跳过）。\n'
     '  const bool warmChanged = WarmAccessibilityTree(axapp, pid, deadline);\n'),

    # ---------------------------------------------------------------- 2. 级联2 勘误 + 无窗无候选 null
    ('BuildCaptureApp-级联2AXWindows0',
     '  // —— els 源窗级联（官方实测三级）——\n'
     '  //  级联1：AXFocusedWindow（Finder 721/ZCode 91805）；\n'
     '  //  级联2（iTerm 69857）：focused 无值但 AXWindows 非空 → 取「CG layer-0 面积最大\n'
     '  //    候选 id 匹配的 AX 窗」（无匹配取首个），focused 恒 false、无 empty reason、\n'
     '  //    surfaces 照发；\n'
     '  //  级联3（QQLive 705/Safari 45219）：AXWindows 亦空 → els=menubar-only +\n'
     '  //    empty_capture_reason=cg-only-no-ax-window + surfaces=[]。\n'
     '  AXUIElementRef elsWin = nullptr;\n'
     '  int32_t elsWinLayer3FallbackId = 0;\n'
     '  if (focusedOk) {\n'
     '    elsWin = focused;\n'
     '  } else {\n'
     '    CFTypeRef winsArr = nullptr;\n'
     '    AXError winsErr = AXUIElementCopyAttributeValue(axapp, CFSTR("AXWindows"), &winsArr);\n'
     '    if (winsErr == kAXErrorSuccess && winsArr != nullptr && CFGetTypeID(winsArr) == CFArrayGetTypeID()) {\n'
     '      int32_t cgBest = 0;\n'
     '      double cgBestB[4] = {0, 0, 0, 0};\n'
     '      bool cgOn = false;\n'
     '      CgBestLayer0WindowForPid(pid, &cgBest, cgBestB, &cgOn);\n'
     '      AXUIElementRef first = nullptr, matched = nullptr;\n'
     '      CFIndex wn = CFArrayGetCount((CFArrayRef)winsArr);\n'
     '      for (CFIndex i = 0; i < wn; i++) {\n'
     '        const void *k = CFArrayGetValueAtIndex((CFArrayRef)winsArr, i);\n'
     '        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '        AXUIElementRef w = (AXUIElementRef)k;\n'
     '        if (first == nullptr) { first = w; CFRetain(first); }\n'
     '        uint32_t wid = 0;\n'
     '        if (cgBest != 0 && matched == nullptr &&\n'
     '            _AXUIElementGetWindow(w, &wid) == kAXErrorSuccess && (int32_t)wid == cgBest) {\n'
     '          matched = w;\n'
     '          CFRetain(matched);\n'
     '        }\n'
     '      }\n'
     '      elsWin = matched != nullptr ? matched : first;\n'
     '      if (elsWin == first && matched != nullptr) CFRelease(matched);\n'
     '    }\n'
     '    if (winsArr != nullptr) CFRelease(winsArr);\n'
     '  }\n',
     '  // —— els 源窗级联（CopyBestWindow 0x32094 反汇编勘误，2026-11-20）——\n'
     '  //  级联1：AXFocusedWindow（Finder 721/ZCode 91805；0x320f4 直读即返）；\n'
     '  //  级联2：focused 无值 → AXMainWindow（0x32158）→ 仍无值 → AXWindows[0]\n'
     '  //    （0x32214 首个类型校验通过元素；count==0 不取）。每步前有 now()>=deadline\n'
     '  //    停机闸（0x320b0/0x3212c/0x3219c）。官方窗口选择全程无 CG 匹配——旧「CG\n'
     '  //    layer-0 面积最大候选 id 匹配」系 iTerm 69857 单样本巧合（该窗恰为\n'
     '  //    AXWindows[0] 且 CG 面积最大）；CGWindowCandidate 仅服务 window_id 兜底\n'
     '  //    与 cg-only 回落段；\n'
     '  //  级联3（QQLive 705/Safari 45219）：AXWindows 亦空 → els=menubar-only +\n'
     '  //    empty_capture_reason=cg-only-no-ax-window + surfaces=[]（无 CG 候选时\n'
     '  //    官方整体返回 null——0x2ebbc cbz→0x2ecec）。\n'
     '  AXUIElementRef elsWin = nullptr;\n'
     '  if (focusedOk) {\n'
     '    elsWin = focused;\n'
     '  } else if (std::chrono::steady_clock::now() < deadline) {  // [S] 级联闸 0x320b0\n'
     '    AXUIElementRef mainW = nullptr;\n'
     '    if (AxCopyAttr(axapp, kAXMainWindowAttribute, (CFTypeRef *)&mainW) && mainW != nullptr &&\n'
     '        CFGetTypeID(mainW) == AXUIElementGetTypeID()) {\n'
     '      elsWin = mainW;  // AxCopyAttr 产出 +1 引用，函数尾统一释放\n'
     '    } else {\n'
     '      if (mainW != nullptr) CFRelease(mainW);\n'
     '      if (std::chrono::steady_clock::now() < deadline) {  // [S] 级联闸 0x3219c\n'
     '        CFTypeRef winsArr = nullptr;\n'
     '        AXError winsErr = AXUIElementCopyAttributeValue(axapp, CFSTR("AXWindows"), &winsArr);\n'
     '        if (winsErr == kAXErrorSuccess && winsArr != nullptr &&\n'
     '            CFGetTypeID(winsArr) == CFArrayGetTypeID() &&\n'
     '            CFArrayGetCount((CFArrayRef)winsArr) >= 1) {\n'
     '          const void *k0 = CFArrayGetValueAtIndex((CFArrayRef)winsArr, 0);\n'
     '          if (k0 != nullptr && CFGetTypeID(k0) == AXUIElementGetTypeID()) {\n'
     '            elsWin = (AXUIElementRef)k0;\n'
     '            CFRetain(elsWin);\n'
     '          }\n'
     '        }\n'
     '        if (winsArr != nullptr) CFRelease(winsArr);\n'
     '      }\n'
     '    }\n'
     '  }\n'
     '  if (elsWin == nullptr && !cgHas) {\n'
     '    // [S] 无 AX 窗且无 CG 候选 → 官方整体 null（0x2ebbc cbz [sp+0x34] → 0x2ecec\n'
     '    // *out=null）：不再产出 menubar-only 快照（此时 focused 亦必为 null，无需释放）\n'
     '    CFRelease(axapp);\n'
     '    return env.Null();\n'
     '  }\n'
     '  if (elsWin != nullptr && warmChanged) {\n'
     '    // [S] 首拍（或 app 重启后首拍）等待选中窗子树稳定（0x2eb68→0x2d320）：60ms\n'
     '    //  轮询 AXChildren 计数至连续两次同非零值或 12s deadline 燃尽——病理 app\n'
     '    //（BetterDisplay 1236 children 读恒失败）在此燃尽 12s，后续段全被 deadline\n'
     '    //  闸跳过 → els=0 → ax-window-empty-tree（官方同 pid 12032ms 实测同形态）。\n'
     '    WaitForChildrenStableUntil(elsWin, deadline);\n'
     '  }\n'),

    # ---------------------------------------------------------------- 3. els children 闸 + 实测值落地
    ('BuildCaptureApp-elsChildren闸',
     '  if (elsWin != nullptr) {\n'
     '    CFTypeRef contents = nullptr;\n'
     '    if (AxCopyAttr(elsWin, kAXChildrenAttribute, &contents) &&\n'
     '        contents != nullptr && CFGetTypeID(contents) == CFArrayGetTypeID()) {\n'
     '      CFIndex n = CFArrayGetCount((CFArrayRef)contents);\n'
     '      for (CFIndex i = 0; i < n; i++) {\n'
     '        const void *k = CFArrayGetValueAtIndex((CFArrayRef)contents, i);\n'
     '        if (k == nullptr || k == kCFNull || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '        if (root == nullptr) { root = (AXUIElementRef)k; CFRetain(root); }\n'
     '        Napi::Object node;\n'
     '        int32_t nodeIdx = 0;\n'
     '        if (!BuildTreeNode(env, (AXUIElementRef)k, &node, &nodeIdx, 1, &winBudget)) break;\n'
     '        els[ec++] = node;\n'
     '      }\n'
     '    }\n'
     '    if (contents != nullptr) CFRelease(contents);\n'
     '    if (root == nullptr) { root = elsWin; CFRetain(root); }\n'
     '  }\n',
     '  int32_t childrenErr = 0;     // [S] ax-window-empty-tree 触发时 children_error 实测值\n'
     '  int64_t childrenCount = -1;  // [S] 官方 0x2f4e4 失败记 -1；成功记 AXChildren 数组 count\n'
     '  if (elsWin != nullptr) {\n'
     '    CFTypeRef contents = nullptr;\n'
     '    // [S] children 读前置闸（官方 0x2f2e0 now()>=deadline 跳过读）；读取失败/非数组\n'
     '    // 记 children_error=-25212（官方循环出口 0x2f4ec mov w28,#-0x627c；AxCopyAttr\n'
     '    // 布尔包装无错误码，kAXErrorCannotComplete 映射 [I]）\n'
     '    const bool childrenReadOk = std::chrono::steady_clock::now() < deadline &&\n'
     '        AxCopyAttr(elsWin, kAXChildrenAttribute, &contents) &&\n'
     '        contents != nullptr && CFGetTypeID(contents) == CFArrayGetTypeID();\n'
     '    if (childrenReadOk) {\n'
     '      CFIndex n = CFArrayGetCount((CFArrayRef)contents);\n'
     '      childrenCount = (int64_t)n;\n'
     '      for (CFIndex i = 0; i < n; i++) {\n'
     '        if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 循环闸 0x2f434\n'
     '        const void *k = CFArrayGetValueAtIndex((CFArrayRef)contents, i);\n'
     '        if (k == nullptr || k == kCFNull || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '        if (root == nullptr) { root = (AXUIElementRef)k; CFRetain(root); }\n'
     '        Napi::Object node;\n'
     '        int32_t nodeIdx = 0;\n'
     '        if (!BuildTreeNode(env, (AXUIElementRef)k, &node, &nodeIdx, 1, &winBudget, &deadline)) break;\n'
     '        els[ec++] = node;\n'
     '      }\n'
     '    } else {\n'
     '      childrenErr = -25212;\n'
     '    }\n'
     '    if (contents != nullptr) CFRelease(contents);\n'
     '    if (root == nullptr) { root = elsWin; CFRetain(root); }\n'
     '  }\n'),

    # ---------------------------------------------------------------- 4. menubar 段闸
    ('BuildCaptureApp-menubar闸',
     '  {\n'
     '    AXUIElementRef menubar = nullptr;\n'
     '    if (AxCopyAttr(axapp, kAXMenuBarAttribute, (CFTypeRef *)&menubar) && menubar != nullptr &&\n'
     '        CFGetTypeID(menubar) == AXUIElementGetTypeID()) {\n'
     '      CFTypeRef items = nullptr;\n'
     '      if (AxCopyAttr(menubar, kAXChildrenAttribute, &items) && items != nullptr &&\n'
     '          CFGetTypeID(items) == CFArrayGetTypeID()) {\n'
     '        CFIndex n = CFArrayGetCount((CFArrayRef)items);\n'
     '        for (CFIndex i = 0; i < n; i++) {\n'
     '          const void *k = CFArrayGetValueAtIndex((CFArrayRef)items, i);\n'
     '          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '          AXUIElementRef item = (AXUIElementRef)k;\n'
     '          Napi::Object itemNode;\n'
     '          int32_t itemIdx = 0;\n'
     '          if (!BuildTreeNode(env, item, &itemNode, &itemIdx, 30, &mbBudget)) break;\n'
     '          els[ec++] = itemNode;\n',
     '  {\n'
     '    AXUIElementRef menubar = nullptr;\n'
     '    // [S] menubar 段入口闸（CollectMenuBarElements 0x32458 入口 now()>=deadline\n'
     '    // 整段跳过）+ 逐项 break 闸\n'
     '    if (std::chrono::steady_clock::now() < deadline &&\n'
     '        AxCopyAttr(axapp, kAXMenuBarAttribute, (CFTypeRef *)&menubar) && menubar != nullptr &&\n'
     '        CFGetTypeID(menubar) == AXUIElementGetTypeID()) {\n'
     '      CFTypeRef items = nullptr;\n'
     '      if (AxCopyAttr(menubar, kAXChildrenAttribute, &items) && items != nullptr &&\n'
     '          CFGetTypeID(items) == CFArrayGetTypeID()) {\n'
     '        CFIndex n = CFArrayGetCount((CFArrayRef)items);\n'
     '        for (CFIndex i = 0; i < n; i++) {\n'
     '          if (std::chrono::steady_clock::now() >= deadline) break;  // [S] 逐项闸\n'
     '          const void *k = CFArrayGetValueAtIndex((CFArrayRef)items, i);\n'
     '          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '          AXUIElementRef item = (AXUIElementRef)k;\n'
     '          Napi::Object itemNode;\n'
     '          int32_t itemIdx = 0;\n'
     '          if (!BuildTreeNode(env, item, &itemNode, &itemIdx, 30, &mbBudget, &deadline)) break;\n'
     '          els[ec++] = itemNode;\n'),

    ('BuildCaptureApp-menubar菜单调用',
     '          if (!BuildTreeNode(env, mc, &menuNode, &menuIdx, menuVisible ? 1 : 29, &mbBudget)) break;',
     '          if (!BuildTreeNode(env, mc, &menuNode, &menuIdx, menuVisible ? 1 : 29, &mbBudget, &deadline)) break;'),

    # ---------------------------------------------------------------- 5. 旧级联3 预存诊断块 → 收敛至 helper
    ('BuildCaptureApp-旧诊断块移除',
     '  // [E] 空窗回落诊断字段（官方 capture-app-empty 日志行的实测字段：main/windows 读取\n'
     '  // 结果 + ax_window_ids 列表；官方 pid 705 输出 main_error=-25212 windows_error=0\n'
     '  // windows_count=0 ax_window_ids=<none> children_error=-25212 children_count=-1）\n'
     '  AXError mainErr = kAXErrorFailure;\n'
     '  bool mainHasEl = false;\n'
     '  int32_t mainWindowId = 0;\n'
     '  int32_t windowsCount = 0;\n'
     '  std::string axWindowIds;\n'
     '  AXError windowsErr = kAXErrorFailure;\n'
     '  if (elsWin == nullptr) {  // 级联3 专属诊断\n'
     '\n'
     '    AXUIElementRef mainWin2 = nullptr;\n'
     '    mainErr = AXUIElementCopyAttributeValue(axapp, kAXMainWindowAttribute, (CFTypeRef *)&mainWin2);\n'
     '    mainHasEl = mainErr == kAXErrorSuccess && mainWin2 != nullptr;\n'
     '    if (mainHasEl) {\n'
     '      uint32_t mw2 = 0;\n'
     '      if (_AXUIElementGetWindow(mainWin2, &mw2) == kAXErrorSuccess) mainWindowId = (int32_t)mw2;\n'
     '      CFRelease(mainWin2);\n'
     '    }\n'
     '    CFTypeRef windowsArr = nullptr;\n'
     '    windowsErr = AXUIElementCopyAttributeValue(axapp, CFSTR("AXWindows"), &windowsArr);\n'
     '    if (windowsErr == kAXErrorSuccess && windowsArr != nullptr && CFGetTypeID(windowsArr) == CFArrayGetTypeID()) {\n'
     '      CFIndex wn = CFArrayGetCount((CFArrayRef)windowsArr);\n'
     '      windowsCount = (int32_t)wn;\n'
     '      for (CFIndex i = 0; i < wn; i++) {\n'
     '        const void *w2 = CFArrayGetValueAtIndex((CFArrayRef)windowsArr, i);\n'
     '        if (w2 == nullptr || CFGetTypeID(w2) != AXUIElementGetTypeID()) continue;\n'
     '        uint32_t wid2 = 0;\n'
     '        if (_AXUIElementGetWindow((AXUIElementRef)w2, &wid2) == kAXErrorSuccess) {\n'
     '          if (!axWindowIds.empty()) axWindowIds += ",";\n'
     '          axWindowIds += std::to_string(wid2);\n'
     '        }\n'
     '      }\n'
     '    }\n'
     '    if (windowsArr != nullptr) CFRelease(windowsArr);\n'
     '  }\n'
     '  CFRelease(axapp);\n',
     '  // [S+二进制] 空窗/空树诊断已收敛至 LogEmptyCaptureDiagnostics（0x32910 复刻，\n'
     '  // 见函数头注）：官方在两触发点现场探测 focused/main/windows，不再于快照主体\n'
     '  // 预存；axapp 延至诊断探测后于函数尾释放（官方 0x2f244/0x2f608 尾部单点释放）。\n'),

    # ---------------------------------------------------------------- 6. windowId 兜底勘误 + rawSelWinId
    ('BuildCaptureApp-windowId兜底',
     '  int32_t windowId = 0;\n'
     '  bool cgOnscreen = false;\n',
     '  int32_t windowId = 0;\n'
     '  int32_t rawSelWinId = 0;  // [S] _AXUIElementGetWindow 原始值（focused 对比用，官方 sp+0x6c 语义无 CG 兜底）\n'
     '  bool cgOnscreen = false;\n'),
    ('BuildCaptureApp-GetWindow回落',
     '    // [S+二进制] 官方对选中窗直接 _AXUIElementGetWindow（0x2efb8）；级联1 亦等价\n'
     '    // CopyFocusedWindowId（0x2cca0：AXFocusedWindow→_AXUIElementGetWindow）取 CG id——\n'
     '    // Finder 721 实测 window_id=6356=下载窗；旧"CG 全列表首个 pid 窗"会误中 menubar 条\n'
     '    // （721 实测首窗 8739=layer26 条窗）。取不到时回落旧规则。\n'
     '    uint32_t fwid = 0;\n'
     '    if (_AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) windowId = (int32_t)fwid;\n'
     '    else windowId = CgFirstWindowIdForPid(pid);\n',
     '    // [S+二进制] 官方对选中窗直接 _AXUIElementGetWindow（0x2efb8）；失败回落 CG 候选\n'
     '    // id（0x2efcc cgHas → 0x2efd4 str [x21+0x80]=[sp+0xc0]），无候选保持 0（0x2f574\n'
     '    // 路径不写 window_id 字段）——旧 "CG 全列表首个 pid 窗"（CgFirstWindowIdForPid）\n'
     '    // 为无二进制依据的形态近似，勘误删除（旧 [E] 样本 window_id=434 与 layer-0 最大\n'
     '    // 候选在该样本恰同窗，无法区分两规则）。\n'
     '    uint32_t fwid = 0;\n'
     '    if (std::chrono::steady_clock::now() < deadline &&\n'
     '        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {\n'
     '      windowId = (int32_t)fwid;\n'
     '      rawSelWinId = (int32_t)fwid;\n'
     '    } else if (cgHas) {\n'
     '      windowId = cgWindowId;\n'
     '    }\n'),

    # ---------------------------------------------------------------- 7. cg-only 回落段改用先行候选
    ('BuildCaptureApp-cgOnly回落段',
     '  } else {\n'
     '    // [E] 空窗回落（官方 pid 705/Safari 45219 样本 + CopyCGWindowsForPid 符号取证）：\n'
     '    // 官方按 CGWindowCandidate（layer/bounds/name/onscreen 字段，0x2c634-0x2c930 反汇编）\n'
     '    // 选窗；实测三样本选中的均为 layer==0 中面积最大者（QQLive→158 [405,-296,1745,1090]、\n'
     '    // Safari→8673 [0,482,500,500]；menubar 条 [0,0,1512,33] 恒不中选）。bounds 原样输出\n'
     '    // （负 y 不翻转），并顺带取 onscreen（诊断日志 cg_onscreen 字段）。\n'
     '    // [I] 候选完整排序规则（面积并列/onscreen 加权）样本不足，暂取面积最大、并列取首个。\n'
     '    CgBestLayer0WindowForPid(pid, &windowId, b, &cgOnscreen);\n'
     '  }\n',
     '  } else {\n'
     '    // [S] 无 AX 窗回落（官方 0x2ebbc→0x2ebf8）：window 块整体取先行 CG 候选\n'
     '    // （FindBestCGWindowForPid 产物：id/bounds/onscreen；实测三样本选中者均为\n'
     '    // layer==0 中面积最大——QQLive→158 [405,-296,1745,1090]、Safari→8673 [0,482,500,500]；\n'
     '    // menubar 条 [0,0,1512,33] 恒不中选）。bounds 原样输出（负 y 不翻转）。\n'
     '    // 无候选路径已在级联段整体返回 null。[I] 候选并列/onscreen 加权规则样本不足。\n'
     '    windowId = cgWindowId;\n'
     '    memcpy(b, cgB, sizeof(double) * 4);\n'
     '    cgOnscreen = cgOn;\n'
     '  }\n'),

    # ---------------------------------------------------------------- 8. mainFlag/focused 官方实义
    ('BuildCaptureApp-mainFlag官方实义',
     '  bool mainFlag = false;\n'
     '  AXUIElementRef axapp2 = AXUIElementCreateApplication(pid);\n'
     '  if (axapp2 != nullptr) {\n'
     '    AXUIElementRef mainWin = nullptr;\n'
     '    if (AxCopyAttr(axapp2, kAXMainWindowAttribute, (CFTypeRef *)&mainWin) && mainWin != nullptr) {\n'
     '      // [S] 官方 symbols：AXUIElementGetWindow——mainFlag 判定走窗口 id 数值对比而非\n'
     '      // CFEqual（2026-11-20 core dump 实证：深树遍历后窗口轮换瞬间 kAXMainWindow 返回的\n'
     '      // 引用可为半失效值，CFEqual 直接解引用崩（__CF_IS_OBJC）；窗口 id 对比无解引用）。\n'
     '      uint32_t mw = 0, fw = 0;\n'
     '      // [E] focused 空指针守卫：空窗回落路径 focused==nullptr（_AXUIElementValidate\n'
     '      // 对 nullptr 解引用即 __CF_IS_OBJC trap）；focusedOk 路径下 focused 已延至\n'
     '      // 函数尾释放（UAF 修复），此处恒为有效引用\n'
     '      if (_AXUIElementGetWindow(mainWin, &mw) == kAXErrorSuccess &&\n'
     '          focused != nullptr && _AXUIElementGetWindow(focused, &fw) == kAXErrorSuccess) {\n'
     '        mainFlag = (mw == fw);\n'
     '      }\n'
     '      CFRelease(mainWin);\n'
     '    }\n'
     '    CFRelease(axapp2);\n'
     '  }\n'
     '  wobj.Set("main", Napi::Boolean::New(env, mainFlag));\n'
     '  wobj.Set("focused", Napi::Boolean::New(env, focusedOk));  // [E] 空窗回落 focused=false（pid 705 样本）\n',
     '  // [S+二进制] mainFlag/focused 官方实义切换（0x2f050-0x2f0a4 反汇编，2026-11-20）：\n'
     '  //  main = CopyBoolAttr(选中窗, "AXMain", false) 直读（0x2f05c adrp/add 0x758 →\n'
     '  //  cfstring 0xb5758 逐字 "AXMain"；0x2f06c bl CopyBoolAttr(x28=选中窗, attr,\n'
     '  //  w2=0) → [snapshot+0x90]）。AxBoolAttr 即 CopyBoolAttr 同构（读失败回落缺省）。\n'
     '  //  旧「AXMainWindow id 对比 focused id」为上域形态近似（常态同值：聚焦窗通常亦\n'
     '  //  main——多窗 app 聚焦非主窗时两者分歧），本轮按域指令切换官方实义。\n'
     '  //  focused = (选中窗原始 id == CopyFocusedWindowId(app))（0x2f088-0x2f0a0：\n'
     '  //  CopyFocusedWindowId 0x2cca0 = AXFocusedWindow→_AXUIElementGetWindow；id==0\n'
     '  //  （cbz w8 跳过）或读取错（返回值 bit32 置位）→ false）。对比用 rawSelWinId\n'
     '  //  （官方 sp+0x6c 原始 AX id，无 CG 兜底）。两读各有 now()>=deadline 跳过闸\n'
     '  //  （超时保持 false 缺省）。切换后双 addon 对照见 batches/capture_details.md。\n'
     '  bool mainFlag = false;\n'
     '  bool focusedFlag = false;\n'
     '  if (elsWin != nullptr && std::chrono::steady_clock::now() < deadline) {\n'
     '    mainFlag = AxBoolAttr(elsWin, CFSTR("AXMain"), false);\n'
     '    if (std::chrono::steady_clock::now() < deadline) {\n'
     '      AXUIElementRef fwin2 = nullptr;\n'
     '      if (AxCopyAttr(axapp, kAXFocusedWindowAttribute, (CFTypeRef *)&fwin2) && fwin2 != nullptr &&\n'
     '          CFGetTypeID(fwin2) == AXUIElementGetTypeID()) {\n'
     '        uint32_t fwid2 = 0;\n'
     '        if (rawSelWinId != 0 && _AXUIElementGetWindow(fwin2, &fwid2) == kAXErrorSuccess &&\n'
     '            (int32_t)fwid2 == rawSelWinId)\n'
     '          focusedFlag = true;\n'
     '      }\n'
     '      if (fwin2 != nullptr) CFRelease(fwin2);\n'
     '    }\n'
     '  }\n'
     '  wobj.Set("main", Napi::Boolean::New(env, mainFlag));\n'
     '  wobj.Set("focused", Napi::Boolean::New(env, focusedFlag));  // [S] id 对比实义（级联1 与旧 focusedOk 同值）\n'),

    # ---------------------------------------------------------------- 9. reason 双触发（window 块）
    ('BuildCaptureApp-reason双触发',
     '  if (elsWin == nullptr) {\n'
     '    // [E] 空窗回落形态：window 块尾附 empty_capture_reason（[S] 0xaa225 逐字\n'
     '    // "cg-only-no-ax-window"；官方 pid 705 样本键序在 focused 之后）\n'
     '    wobj.Set("empty_capture_reason", Napi::String::New(env, "cg-only-no-ax-window"));\n'
     '    // [S] 官方诊断行（0xaa40e "[Computer Use][capture-app-empty] %@"；字段与顺序=\n'
     '    // pid 705 实测 stderr 逐字；ax_window_ids 非空段的连接符按官方字典格式推断）\n'
     '    fprintf(stderr,\n'
     '            "[Computer Use][capture-app-empty] cg-only-no-ax-window pid=%d "\n'
     '            "requested_window_id=0 cg_window_id=%d cg_onscreen=%d selected_window_id=0 "\n'
     '            "focused_error=%d focused_has_element=%d focused_window_id=0 "\n'
     '            "main_error=%d main_has_element=%d main_window_id=%d "\n'
     '            "windows_error=%d windows_count=%d ax_window_ids=<%s> "\n'
     '            "children_error=%d children_count=-1\\n",\n'
     '            pid, windowId, cgOnscreen ? 1 : 0, (int)focusedErr, focusedOk ? 1 : 0,\n'
     '            (int)mainErr, mainHasEl ? 1 : 0, mainWindowId, (int)windowsErr, windowsCount,\n'
     '            axWindowIds.empty() ? "none" : axWindowIds.c_str(), (int)focusedErr);\n'
     '  }\n',
     '  // [S+二进制] empty_capture_reason 双触发（0x2f204/0x2f548 两处 assign；键序在\n'
     '  // focused 之后——CaptureSnapshotToNapi 0x302dc 非空才发键）：\n'
     '  //  触发A cg-only-no-ax-window（[S] 0xaa225 逐字）：无 AX 窗（级联3）；\n'
     '  //  触发B ax-window-empty-tree（[S] 0xaa24a 逐字）：AX 窗在手但 els 全空\n'
     '  //  （窗口 children+menubar 均无产出；官方 els 向量 begin==end 判定 0x2f534）。\n'
     '  std::string emptyReason;\n'
     '  if (elsWin == nullptr) emptyReason = "cg-only-no-ax-window";\n'
     '  else if (ec == 0) emptyReason = "ax-window-empty-tree";\n'
     '  if (!emptyReason.empty())\n'
     '    wobj.Set("empty_capture_reason", Napi::String::New(env, emptyReason));\n'),

    # ---------------------------------------------------------------- 10. root 尾键语义收口 + 尾部释放
    ('BuildCaptureApp-diagnostics收口',
     '  r.Set("capture_epoch", Napi::Number::New(env, ++g_captureEpoch));\n'
     '  if (elsWin == nullptr) {\n'
     '    // [E] 级联3 官方 root 尾键（capture_epoch 之后；值=诊断行原文，2026-11-20 官方\n'
     '    // 705/45219 四连测恒出）；级联1/2 无此键\n'
     '    r.Set("empty_capture_diagnostics", Napi::String::New(env,\n'
     '      "cg-only-no-ax-window pid=" + std::to_string(pid) +\n'
     '      " requested_window_id=0 cg_window_id=" + std::to_string(windowId) +\n'
     '      " cg_onscreen=" + std::to_string(cgOnscreen ? 1 : 0) +\n'
     '      " selected_window_id=0 focused_error=" + std::to_string((int)focusedErr) +\n'
     '      " focused_has_element=0 focused_window_id=0" +\n'
     '      " main_error=" + std::to_string((int)mainErr) +\n'
     '      " main_has_element=" + std::to_string(mainHasEl ? 1 : 0) +\n'
     '      " main_window_id=" + std::to_string(mainWindowId) +\n'
     '      " windows_error=" + std::to_string((int)windowsErr) +\n'
     '      " windows_count=" + std::to_string(windowsCount) +\n'
     '      " ax_window_ids=<" + (axWindowIds.empty() ? "none" : axWindowIds) + ">" +\n'
     '      " children_error=" + std::to_string((int)focusedErr) + " children_count=-1"));\n'
     '  }\n',
     '  r.Set("capture_epoch", Napi::Number::New(env, ++g_captureEpoch));\n'
     '  // [S+二进制] empty_capture_diagnostics 语义收口（LogEmptyCaptureDiagnostics\n'
     '  // 0x32910 + CaptureSnapshotToNapi 0x30afc）：键仅当诊断串非空才发（官方\n'
     '  // snapshot+0xf0 由 LogEmpty out 参数写入，两触发点之外恒空——健康样本未见\n'
     '  // 此键的根因）。触发A cg-only 侧 children 硬编码 -25212/-1（0x2f234\n'
     '  // mov w6,#-0x627c / x7=#-1）；触发B 传窗口 children 实测值（0x2f5ac）；\n'
     '  // selected_window_id=window_id（触发A 无 AX 窗恒 0）；cg 候选字段无候选时\n'
     '  // 传 0/false（官方 cand==null 走 0x32abc 缺省）。\n'
     '  if (!emptyReason.empty()) {\n'
     '    std::string diagStr;\n'
     '    LogEmptyCaptureDiagnostics(axapp, pid, 0, cgHas ? cgWindowId : 0, cgHas ? cgOn : false,\n'
     '                               emptyReason.c_str(), elsWin != nullptr ? windowId : 0,\n'
     '                               elsWin != nullptr ? childrenErr : -25212,\n'
     '                               elsWin != nullptr ? childrenCount : (int64_t)-1, &diagStr);\n'
     '    if (!diagStr.empty())\n'
     '      r.Set("empty_capture_diagnostics", Napi::String::New(env, diagStr));\n'
     '  }\n'),
    ('BuildCaptureApp-尾释放axapp',
     '  // capture 成功路径登记租约：同 pid 新 capture 覆盖旧表项（旧 epoch 即刻过期）。\n'
     '  g_captureLeaseByPid[pid] = g_captureEpoch;\n'
     '  if (root != nullptr) CFRelease(root);  // 级联3 无 root\n'
     '  if (focusedOk) CFRelease(focused);  // [E] UAF 修复：focused 生命周期延至 mainFlag 之后\n'
     '  if (elsWin != nullptr && elsWin != focused) CFRelease(elsWin);  // 级联2 独立持有的源窗\n',
     '  // capture 成功路径登记租约：同 pid 新 capture 覆盖旧表项（旧 epoch 即刻过期）。\n'
     '  g_captureLeaseByPid[pid] = g_captureEpoch;\n'
     '  CFRelease(axapp);  // [S] 官方单 app 元素贯穿全程、尾部单点释放（0x2f244/0x2f608）；诊断探测后方可释放\n'
     '  if (root != nullptr) CFRelease(root);  // 级联3 无 root\n'
     '  if (focusedOk) CFRelease(focused);  // [E] UAF 修复：focused 生命周期延至 mainFlag 之后\n'
     '  if (elsWin != nullptr && elsWin != focused) CFRelease(elsWin);  // 级联2/2b 独立持有的源窗\n'),

    # ---------------------------------------------------------------- 11. LogEmptyCaptureDiagnostics helper 插入
    ('CgBestLayer0WindowForPid-官方计分勘误',
     '// [E] CG layer-0 面积最大候选窗（官方 CopyCGWindowsForPid 0x2c5cc 产出\n'
     '// CGWindowCandidate{layer/bounds/name/onscreen}，实测三样本选中者均为 layer==0 中\n'
     '// 面积最大：QQLive→158、Safari→8673、Finder 佐证→6356；menubar 条 [0,0,1512,33] 恒不中选）。\n'
     '// [I] 并列/onscreen 加权样本不足：并列取列表首个。\n'
     'static bool CgBestLayer0WindowForPid(int32_t pid, int32_t *outId, double b[4], bool *outOnscreen) {\n'
     '  if (outId != nullptr) *outId = 0;\n'
     '  if (outOnscreen != nullptr) *outOnscreen = false;\n'
     '  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);\n'
     '  if (list == nullptr) return false;\n'
     '  double best = 0;\n'
     '  bool found = false;\n'
     '  CFIndex ln = CFArrayGetCount(list);\n'
     '  for (CFIndex i = 0; i < ln; i++) {\n'
     '    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);\n'
     '    int ownerPid = 0, wid = 0, layer = 0;\n'
     '    CFNumberRef q;\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &ownerPid);\n'
     '    if (ownerPid != pid) continue;\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &layer);\n'
     '    if (layer != 0) continue;\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &wid);\n'
     '    CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);\n'
     '    double v[4] = {0, 0, 0, 0};\n'
     '    if (bd != nullptr) {\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("X"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Y"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Width"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Height"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);\n'
     '    }\n'
     '    double area = v[2] * v[3];\n'
     '    if (v[2] <= 0 || v[3] <= 0 || area <= best) continue;\n'
     '    best = area;\n'
     '    found = true;\n'
     '    if (outId != nullptr) *outId = wid;\n'
     '    if (b != nullptr) memcpy(b, v, sizeof(double) * 4);\n'
     '    if (outOnscreen != nullptr) {\n'
     '      CFTypeRef onscr = CFDictionaryGetValue(w, kCGWindowIsOnscreen);\n'
     '      *outOnscreen = onscr != nullptr && CFGetTypeID(onscr) == CFBooleanGetTypeID() &&\n'
     '                     CFBooleanGetValue((CFBooleanRef)onscr);\n'
     '    }\n'
     '  }\n'
     '  CFRelease(list);\n'
     '  return found;\n'
     '}\n',
     '// [S+二进制] CG 候选窗（FindBestCGWindowForPid 0x3174c 反汇编逐条复刻，2026-11-20\n'
     '// 采集细节收口域勘误；旧版仅「layer==0 面积最大」为形态近似）：\n'
     '//  硬门（任一不满足即弃）：owner==pid（SInt64 对比 0x318e0）→ layer==0\n'
     '//  （0x3192c cbnz 非 0 即弃）→ windowId>=1（0x31970 cmp #0x1）→ bounds 字典可解析\n'
     '//  （CGRectMakeWithDictionaryRepresentation 0x319b8）→ width>=2.0 且 height>=2.0\n'
     '//  （0x319dc/0x319e4 fcmp #2.0）且 width*height>=4.0（0x319f0 fcmp #4.0）。\n'
     '//  BetterDisplay 1236 的 1×1 帮助窗 [0,981,1,1] 由此被官方拒收（cg_window_id=0\n'
     '//  → window_id=null/surfaces=[]）；旧版无最小尺寸门误收 9043（实测差异根因）。\n'
     '//  计分：score = 面积 + (onscreen ? 1e12 : 0)（0x31a34 movk 组合 0x426D1A94A2000000\n'
     '//  = 1000000000000.0；d11=0 offscreen 无加分）——onscreen 恒压 offscreen（旧 [E]\n'
     '//  三样本 QQLive→158/Safari→8673/Finder 佐证→6356 在新规则下不变：均为唯一\n'
     '//  过门候选）；严格大于才替换（0x31a54 cset le + tbnz 跳过存储），并列保首个。\n'
     '//  onscreen 非 CFBoolean 视为 false（0x31a4c w28=0，不弃候选）。\n'
     'static bool CgBestLayer0WindowForPid(int32_t pid, int32_t *outId, double b[4], bool *outOnscreen) {\n'
     '  if (outId != nullptr) *outId = 0;\n'
     '  if (outOnscreen != nullptr) *outOnscreen = false;\n'
     '  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);\n'
     '  if (list == nullptr) return false;\n'
     '  double bestScore = -1.0;  // [S] d12 初值 -1.0（0x3180c）\n'
     '  bool found = false;\n'
     '  CFIndex ln = CFArrayGetCount(list);\n'
     '  for (CFIndex i = 0; i < ln; i++) {\n'
     '    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);\n'
     '    int ownerPid = 0, wid = 0, layer = 0;\n'
     '    CFNumberRef q;\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &ownerPid);\n'
     '    if (ownerPid != pid) continue;\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &layer);\n'
     '    if (layer != 0) continue;  // [S] 0x3192c：layer 非 0 即弃\n'
     '    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &wid);\n'
     '    if (wid < 1) continue;  // [S] 0x31970：windowId >= 1\n'
     '    CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);\n'
     '    double v[4] = {0, 0, 0, 0};\n'
     '    if (bd != nullptr) {\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("X"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Y"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Width"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);\n'
     '      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR("Height"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);\n'
     '    }\n'
     '    if (v[2] < 2.0 || v[3] < 2.0) continue;  // [S] 0x319dc/0x319e4 fcmp #2.0\n'
     '    double area = v[2] * v[3];\n'
     '    if (area < 4.0) continue;  // [S] 0x319f0 fcmp #4.0\n'
     '    bool onscr = false;\n'
     '    CFTypeRef onscrRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);\n'
     '    if (onscrRef != nullptr && CFGetTypeID(onscrRef) == CFBooleanGetTypeID())\n'
     '      onscr = CFBooleanGetValue((CFBooleanRef)onscrRef);\n'
     '    double score = area + (onscr ? 1e12 : 0.0);  // [S] 0x31a44 fcsel + 0x31a50 fadd\n'
     '    if (found && score <= bestScore) continue;  // [S] 0x31a54 并列保首个（严格大于才替换）\n'
     '    bestScore = score;\n'
     '    found = true;\n'
     '    if (outId != nullptr) *outId = wid;\n'
     '    if (b != nullptr) memcpy(b, v, sizeof(double) * 4);\n'
     '    if (outOnscreen != nullptr) *outOnscreen = onscr;\n'
     '  }\n'
     '  CFRelease(list);\n'
     '  return found;\n'
     '}\n'),
    ('BuildCaptureApp-bounds读闸',
     '    if (root != nullptr) AxFrameAttr(root, b);\n',
     '    // [S] bounds 读 deadline 闸（官方窗口路径 CopyPoint/CopySize 0x2eccc/0x2ed00\n'
     '    // 各有 now()>=deadline 跳过闸；超时保持零界——BetterDisplay 1236 官方 [0,0,0,0]）\n'
     '    if (root != nullptr && std::chrono::steady_clock::now() < deadline) AxFrameAttr(root, b);\n'),
    ('LogEmptyCaptureDiagnostics-插入',
     'static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid) {\n'
     '  // [S+二进制] 官方 deadline 停机闸常量（CaptureApp 0xb4b8 / CaptureAppAsync\n',
     '// [S+二进制] WarmAccessibilityTree 复刻（0x2bf88 反汇编，2026-11-20）：入口\n'
     '// deadline 闸（0x2bfb8）→ AXManualAccessibility=true（0x2c004，cfstring 0xb5698）\n'
     '// → 闸（0x2c008）→ AXEnhancedUserInterface=true（0x2c02c，cfstring 0xb56b8）→\n'
     '// 构 launch-key=bundleIdentifier+":"+to_string(launchDate.timeIntervalSince1970)\n'
     '//（无 app 时 "missing:"+to_string(pid)，0x2c0b0；to_string(double) 6 位小数）→\n'
     '// 全局 mutex（0xbbb80）下查 unordered_map<int,string>（0xbc0c0，键=pid）：无记录\n'
     '// 或串变化 → true 并覆写；同串（同一次启动已 warm）→ false（0x2c41c cset ne）。\n'
     '// true=「本次 app 启动的首拍」——调用方以此决定是否 WaitForChildrenStableUntil。\n'
     'static std::mutex g_warmMutex;\n'
     'static std::unordered_map<int32_t, std::string> g_warmLaunchKeyByPid;\n'
     'static bool WarmAccessibilityTree(AXUIElementRef axapp, int32_t pid,\n'
     '                                  const std::chrono::steady_clock::time_point &deadline) {\n'
     '  if (std::chrono::steady_clock::now() >= deadline) return false;\n'
     '  AXUIElementSetAttributeValue(axapp, CFSTR("AXManualAccessibility"), kCFBooleanTrue);\n'
     '  if (std::chrono::steady_clock::now() >= deadline) return false;\n'
     '  AXUIElementSetAttributeValue(axapp, CFSTR("AXEnhancedUserInterface"), kCFBooleanTrue);\n'
     '  std::string key;\n'
     '  NSRunningApplication *ra = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];\n'
     '  if (ra == nil) {\n'
     '    key = "missing:" + std::to_string(pid);\n'
     '  } else {\n'
     '    NSString *bid = [ra bundleIdentifier];\n'
     '    NSDate *ld = [ra launchDate];\n'
     '    key = std::string(bid != nil ? bid.UTF8String : "") + ":" +\n'
     '          std::to_string(ld != nil ? [ld timeIntervalSince1970] : 0.0);\n'
     '  }\n'
     '  std::lock_guard<std::mutex> lk(g_warmMutex);\n'
     '  auto it = g_warmLaunchKeyByPid.find(pid);\n'
     '  const bool changed = it == g_warmLaunchKeyByPid.end() || it->second != key;\n'
     '  g_warmLaunchKeyByPid[pid] = key;\n'
     '  return changed;\n'
     '}\n'
     '\n'
     '// [S+二进制] WaitForChildrenStableUntil 复刻（0x2d320 反汇编）：60ms\n'
     '//（0x3938700ns，w24=0x393<<16|0x8700 = 60,000,000）轮询选中窗 AXChildren 计数\n'
     '//（错误/非数组记 0，0x2d3e8/0x2d3f4）；连续第二次同非零计数（rounds>0，\n'
     '// 0x2d414 b.gt 0x2d450）即稳定返回；每轮睡前再查 now()>=deadline（0x2d424）。\n'
     '// 病理 app（BetterDisplay 1236：children 读 6s 默认超时恒败）两轮即燃尽 12s\n'
     '// deadline → 后续 children/menubar/bounds 段全被闸跳过 → els=0 →\n'
     '// ax-window-empty-tree（官方同 pid 12032ms/els=0 实测同形态）。\n'
     'static void WaitForChildrenStableUntil(AXUIElementRef win,\n'
     '                                       const std::chrono::steady_clock::time_point &deadline) {\n'
     '  int64_t prev = -1;\n'
     '  int32_t rounds = 0;\n'
     '  while (std::chrono::steady_clock::now() < deadline) {  // [S] 0x2d348 入口闸\n'
     '    int64_t count = 0;\n'
     '    CFTypeRef arr = nullptr;\n'
     '    if (AXUIElementCopyAttributeValue(win, CFSTR("AXChildren"), &arr) == kAXErrorSuccess &&\n'
     '        arr != nullptr) {\n'
     '      if (CFGetTypeID(arr) == CFArrayGetTypeID()) count = (int64_t)CFArrayGetCount((CFArrayRef)arr);\n'
     '      CFRelease(arr);\n'
     '    }\n'
     '    if (count >= 1 && count == prev) {\n'
     '      if (rounds > 0) return;  // [S] 稳定出口（连续第二次同计数）\n'
     '      rounds = rounds + 1;\n'
     '    }\n'
     '    if (std::chrono::steady_clock::now() >= deadline) return;  // [S] 睡前闸\n'
     '    std::this_thread::sleep_for(std::chrono::nanoseconds(0x3938700));  // [S] 60ms\n'
     '    prev = count;\n'
     '  }\n'
     '}\n'
     '\n'
     '// [S+二进制] LogEmptyCaptureDiagnostics 复刻（0x32910 反汇编 + 格式串 0xb5978\n'
     '// 逐字，2026-11-20 采集细节收口域）：\n'
     '//  - 现场探测 AXFocusedWindow / AXMainWindow（0x32954/0x3296c 两连\n'
     '//    ProbeAxWindowAttribute：error=读取错误码；has_element=读取成功且值非空；\n'
     '//    window_id=_AXUIElementGetWindow 成功值、失败记 0）；\n'
     '//  - AXWindows 探测（0x32984）：error；数组则 count=元素数、逐 AXUIElement 项\n'
     '//    _AXUIElementGetWindow 成功且 id!=0 才计入，"," 连接（0x32a4c\n'
     '//    push_back(0x2c)）；读取失败/非数组 count=-1（0x329a0 默认 x21=-1）；\n'
     '//  - ax_window_ids 全空输出字面 "<none>"（0xaa407），非空两侧无尖括号（格式串\n'
     '//    ax_window_ids=%s 逐字——旧实现 <..> 包裹为勘误项）；\n'
     '//  - cg_window_id/cg_onscreen 由调用方传 CG 候选（无候选传 0/false，官方\n'
     '//    cand==null 走 0x32abc w22=0/w24=0 缺省）；\n'
     '//  - children_error/children_count 由触发方传值：cg-only 路径官方硬编码\n'
     '//    -25212/-1（0x2f234 mov w6,#-0x627c / mov x7,#-1），空树路径传实测；\n'
     '//  - NSLog 侧官方 0xb5998 "[Computer Use][capture-app-empty] %@"；此处 fprintf\n'
     '//    stderr 等价输出（批次3 先例）。out 非空时写回（官方 snapshot+0xf0 →\n'
     '//    root 尾键 empty_capture_diagnostics）。\n'
     'static void LogEmptyCaptureDiagnostics(AXUIElementRef axapp, int32_t pid, uint32_t requestedWindowId,\n'
     '                                       int32_t cgWindowId, bool cgOnscreen, const char *reason,\n'
     '                                       int32_t selectedWindowId, int32_t childrenErr, int64_t childrenCount,\n'
     '                                       std::string *out) {\n'
     '  if (axapp == nullptr || reason == nullptr) return;\n'
     '  auto probeWindow = [](AXUIElementRef app, CFStringRef attr,\n'
     '                        int32_t *err, bool *has, int32_t *wid) {\n'
     '    AXUIElementRef w = nullptr;\n'
     '    AXError e = AXUIElementCopyAttributeValue(app, attr, (CFTypeRef *)&w);\n'
     '    *err = (int32_t)e;\n'
     '    *has = false;\n'
     '    *wid = 0;\n'
     '    if (e == kAXErrorSuccess && w != nullptr && CFGetTypeID(w) == AXUIElementGetTypeID()) {\n'
     '      *has = true;\n'
     '      uint32_t id2 = 0;\n'
     '      if (_AXUIElementGetWindow(w, &id2) == kAXErrorSuccess) *wid = (int32_t)id2;\n'
     '    }\n'
     '    if (w != nullptr) CFRelease(w);\n'
     '  };\n'
     '  int32_t ferr = 0, fwid = 0, merr = 0, mwid = 0;\n'
     '  bool fhas = false, mhas = false;\n'
     '  probeWindow(axapp, kAXFocusedWindowAttribute, &ferr, &fhas, &fwid);\n'
     '  probeWindow(axapp, kAXMainWindowAttribute, &merr, &mhas, &mwid);\n'
     '  int32_t werr = 0;\n'
     '  int64_t wcount = -1;\n'
     '  std::string ids;\n'
     '  CFTypeRef winsArr = nullptr;\n'
     '  AXError we = AXUIElementCopyAttributeValue(axapp, CFSTR("AXWindows"), &winsArr);\n'
     '  werr = (int32_t)we;\n'
     '  if (we == kAXErrorSuccess && winsArr != nullptr && CFGetTypeID(winsArr) == CFArrayGetTypeID()) {\n'
     '    CFIndex wn = CFArrayGetCount((CFArrayRef)winsArr);\n'
     '    wcount = (int64_t)wn;\n'
     '    for (CFIndex i = 0; i < wn; i++) {\n'
     '      const void *k = CFArrayGetValueAtIndex((CFArrayRef)winsArr, i);\n'
     '      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
     '      uint32_t wid2 = 0;\n'
     '      if (_AXUIElementGetWindow((AXUIElementRef)k, &wid2) == kAXErrorSuccess && wid2 != 0) {\n'
     '        if (!ids.empty()) ids += ",";\n'
     '        ids += std::to_string(wid2);\n'
     '      }\n'
     '    }\n'
     '  }\n'
     '  if (winsArr != nullptr) CFRelease(winsArr);\n'
     '  std::string s = std::string(reason) +\n'
     '      " pid=" + std::to_string(pid) +\n'
     '      " requested_window_id=" + std::to_string(requestedWindowId) +\n'
     '      " cg_window_id=" + std::to_string(cgWindowId) +\n'
     '      " cg_onscreen=" + std::to_string(cgOnscreen ? 1 : 0) +\n'
     '      " selected_window_id=" + std::to_string(selectedWindowId) +\n'
     '      " focused_error=" + std::to_string(ferr) +\n'
     '      " focused_has_element=" + std::to_string(fhas ? 1 : 0) +\n'
     '      " focused_window_id=" + std::to_string(fwid) +\n'
     '      " main_error=" + std::to_string(merr) +\n'
     '      " main_has_element=" + std::to_string(mhas ? 1 : 0) +\n'
     '      " main_window_id=" + std::to_string(mwid) +\n'
     '      " windows_error=" + std::to_string(werr) +\n'
     '      " windows_count=" + std::to_string(wcount) +\n'
     '      " ax_window_ids=" + (ids.empty() ? std::string("<none>") : ids) +\n'
     '      " children_error=" + std::to_string(childrenErr) +\n'
     '      " children_count=" + std::to_string(childrenCount);\n'
     '  fprintf(stderr, "[Computer Use][capture-app-empty] %s\\n", s.c_str());\n'
     '  if (out != nullptr) *out = s;\n'
     '}\n'
     '\n'
     'static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid) {\n'
     '  // [S+二进制] 官方 deadline 停机闸常量（CaptureApp 0xb4b8 / CaptureAppAsync\n'),

    # ---------------------------------------------------------------- 12. BuildTreeNode 签名 + 三闸
    ('BuildTreeNode-签名与入口闸',
     'static bool BuildTreeNode(Napi::Env env, AXUIElementRef el, Napi::Object *outNode,\n'
     '                          int32_t *registered, int depth, int32_t *budget) {\n'
     '  // [E] 不去重：桌面组重复 app 副本亦入树；预算门替换原 g_axhCap 全局门（旧门在\n'
     '  // 第二次 capture 即恒 false，与官方"第二轮自 axh-N+1 续"实测相悖）\n'
     '  if (el == nullptr || budget == nullptr || *budget < 1) return false;\n',
     'static bool BuildTreeNode(Napi::Env env, AXUIElementRef el, Napi::Object *outNode,\n'
     '                          int32_t *registered, int depth, int32_t *budget,\n'
     '                          const std::chrono::steady_clock::time_point *deadline) {\n'
     '  // [E] 不去重：桌面组重复 app 副本亦入树；预算门替换原 g_axhCap 全局门（旧门在\n'
     '  // 第二次 capture 即恒 false，与官方"第二轮自 axh-N+1 续"实测相悖）\n'
     '  if (el == nullptr || budget == nullptr || *budget < 1) return false;\n'
     '  // [S+二进制] deadline 入口闸（CollectElementSnapshot 0x349dc now()>=deadline →\n'
     '  // 整节点放弃）。官方该函数共 20 处逐属性闸，本重建在入口/children 读取/递归\n'
     '  // 循环三处结构性设闸——标量属性读取由 0.3s MessagingTimeout 兜底单次读取时长\n'
     '  //（超时导致的字段级省略形态未逐属性复刻）[I]\n'
     '  if (deadline != nullptr && std::chrono::steady_clock::now() >= *deadline) return false;\n'),
    ('BuildTreeNode-children读闸',
     '  if (depth <= 29 && AxCopyAttr(el, kAXChildrenAttribute, &v) && CFGetTypeID(v) == CFArrayGetTypeID()) {\n',
     '  if (depth <= 29 && deadline != nullptr && std::chrono::steady_clock::now() < *deadline &&\n'
     '      AxCopyAttr(el, kAXChildrenAttribute, &v) && CFGetTypeID(v) == CFArrayGetTypeID()) {\n'),
    ('BuildTreeNode-递归循环闸',
     '    for (CFIndex j = 0; j < take; j++) {\n'
     '      Napi::Object child;\n'
     '      int32_t childIdx = 0;\n'
     '      if (!BuildTreeNode(env, (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), &child, &childIdx, depth + 1, budget))\n'
     '        break;\n'
     '      kids[kc++] = child;\n'
     '    }\n',
     '    for (CFIndex j = 0; j < take; j++) {\n'
     '      if (deadline != nullptr && std::chrono::steady_clock::now() >= *deadline) break;  // [S] 循环闸（快照级 0x2f434 同款）\n'
     '      Napi::Object child;\n'
     '      int32_t childIdx = 0;\n'
     '      if (!BuildTreeNode(env, (AXUIElementRef)CFArrayGetValueAtIndex(finalList, j), &child, &childIdx, depth + 1, budget, deadline))\n'
     '        break;\n'
     '      kids[kc++] = child;\n'
     '    }\n'),

    # ---------------------------------------------------------------- 13. CgFirstWindowIdForPid 删除（唯一调用点已勘误）
    ('CgFirstWindowIdForPid-删除',
     'static int32_t CgFirstWindowIdForPid(int32_t pid) {\n'
     '  // [E] 官方 window_id=434=CG 全列表（含桌面窗）中首个属主=pid 的窗口\n'
     '  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);\n'
     '  int32_t found = 0;\n'
     '  if (list != nullptr) {\n'
     '    CFIndex n = CFArrayGetCount(list);\n'
     '    for (CFIndex i = 0; i < n && found == 0; i++) {\n'
     '      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);\n'
     '      int ownerPid = 0, wid = 0;\n'
     '      CFNumberRef r;\n'
     '      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(r, kCFNumberIntType, &ownerPid);\n'
     '      if (ownerPid != pid) continue;\n'
     '      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(r, kCFNumberIntType, &wid);\n'
     '      found = wid;\n'
     '    }\n'
     '    CFRelease(list);\n'
     '  }\n'
     '  return found;\n'
     '}\n'
     '\n',
     '// [S+二进制] CgFirstWindowIdForPid 已删（2026-11-20 采集细节收口域）：唯一调用点\n'
     '//（window_id 兜底）勘误为 CG 候选 id（官方 0x2efcc→0x2efd4），"CG 全列表首个\n'
     '// 属主窗" 规则在反汇编中不存在（旧 [E] 样本 window_id=434 与 layer-0 最大候选\n'
     '// 恰同窗，无法区分两规则——见 batches/capture_details.md §6）。\n'),
]


def main() -> int:
    with open(GEN, encoding="utf-8") as f:
        src = f.read()
    # 顺序校验+应用（部分锚文本取自前序 hunk 的新文本——如 helper 插入锚引用
    # deadline hunk 的产物）；全部 hunk 成功后才写回，任一失败零写回。
    bad = []
    for name, old, new in HUNKS:
        n = src.count(old)
        if n != 1:
            bad.append(f"{name}: 锚文本出现 {n} 次（应为 1）")
            continue
        src = src.replace(old, new, 1)
        print(f"OK {name}")
    if bad:
        for b in bad:
            print(f"锚点校验失败: {b}", file=sys.stderr)
        return 1
    with open(GEN, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {GEN}: {len(HUNKS)} hunks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
