#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""shouwei20（尾项合并+全量收口）ARC 迁移补丁（批次 20，2026-11-22）——shouwei20-batch20.py

任务=批次 19 根因路线图主体：MRC→ARC 全量迁移（尾项合并=background_input/ghost/
pip/axmacos 四主 TU 余域一批并入 ARC 旗面；weme/waitstate 两 ARC TU 先行在位，
arc-weme-batch21 域序计划由此批收拢为一步）。官方 ARC 编译器自动管理 vs 我方
手动 retain/release 代码=账簿 arc 桶 29 枚+共有函数体净差主共因。改动面两文件：
  1) binding.gyp：主目标 ax_native_mac_rebuilt OTHER_CFLAGS 增 "-fobjc-arc"
     （CLANG_ENABLE_OBJC_ARC 的 make 生成器物理实现——xcode_settings 非映射项
     在 node-gyp make 管线不达编译器；-fobjc-arc 为 waitstate/weme 两既有 ARC
     目标同款已证机制，主目标 cflags 同式落位）。
  2) generate-mac-rebuilt.py：168 行 MRC 手动引用计数面迁移 ARC 原生语义——
     ① [self/ctl retain]+dispatch 异步对+[.. release] 全撤（块强捕获承载）；
     ② 两枚 dealloc 方法退役（官方 nm 零 -dealloc 发射实证——OneShotStreamOutput/
        ZcPipController 官方均只有 .cxx_destruct；strong ivar 与 dispatch 队列随
        .cxx_destruct 自动释放，dispatch_release×4+[super dealloc] 全撤）；
     ③ MRR setter 面（{retain;release;assign} 对→强 ivar 直存；ghost 组层
        g.groupLayer 等 6 处 struct 成员 setter 同）；
     ④ malloc 弱单元×10（objc_initWeak/loadWeakRetained/destroyWeak 手工面）→
        ARC 原生 __weak 局部+块捕获（官方 ea8 helper 家族宿主回迁主 TU）；
     ⑤ CF 接收者（AXUIElementRef）消息发送 __bridge id 转型×2；CVDisplayLink/
        event tap 回调 void* userInfo __bridge 桥接×2（ARC strong 局部=官方
        retain/use/release 同构）；PipSCKResolveSCWindow 宏桥转型 __strong id*；
     ⑥ autorelease×4/Block_copy×1/局部持有 retain-release 对全撤；
     ⑦ DroraPipPanelContentView._controller 注记 __unsafe_unretained（官方无
        .cxx_destruct 实证=非 strong ivar；防环）；
     ⑧ DroraWeakRef 死代码面（dengdai16 零消费登记）unsafe_unretained 编译位限定；
     ⑨ badge int 字面量 (id)& → (__bridge id)& ×2；CABI_ZONES 内 pip_stop_target
        victim release 撤；timer cancel handler 退役（ARC 块 destroy helper 承载）。

战果（沙箱 /tmp/batch20-shouwei20 全链实测）：136 导出不变；canon v2.1
official-only 165/66,360B→140/63,200B（arc 桶 28 行清 24+global-exempt
.cxx_destruct 1 行=25 行出账，零新增 missing）；ours-extra 305→288（两枚
dealloc+MRC e8_ helper 族→ea8_ 归位+plain vector→__strong vector 对平）；
「清零」断言双侧 ∅（TSV′=165−25=140=missing 逐名 mangled join）。行为三重门
全过（probe-matrix-v2 同刻 D(new,base)=∅ A/B+三自噪 0 格；E2E 26 例双盲
new≡base 逐行；lifecycle30/churn200×2/WarmUp200/pip 真面板 30 轮全零崩）。
证据与演练全文见同名 .md。

用法：
  python3 shouwei20-batch20.py [generate-mac-rebuilt.py] [binding.gyp] [--check]
  缺省目标=本脚本相对路径 ../generate-mac-rebuilt.py 与 ../binding.gyp
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
回滚=两文件 git checkout + 生成器重生成（--verify 七文件门自动复位）+重建；
本批不触 src/ 产物与 build-cua-helper-app.mjs sha 钉扎（整合员第九十轮重钉）。
"""

import sys

OPS = [
    (
        "gyp",
        "arcflag-main-target",
        "\"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\"$S\\\" ]; then echo \\\"$S\\\"; else echo \\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\" >&2; exit 2; fi)\"\n              ],\n              \"CLANG_CXX_LANGUAGE_STANDARD\": \"c++17\",\n              \"GCC_ENABLE_CPP_EXCEPTIONS\": \"YES\",\n              \"MACOSX_DEPLOYMENT_TARGET\": \"11.0\",\n              \"OTHER_LDFLAGS\": [",
        "\"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\"$S\\\" ]; then echo \\\"$S\\\"; else echo \\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\" >&2; exit 2; fi)\",\n                \"-fobjc-arc\"\n              ],\n              \"CLANG_CXX_LANGUAGE_STANDARD\": \"c++17\",\n              \"GCC_ENABLE_CPP_EXCEPTIONS\": \"YES\",\n              \"MACOSX_DEPLOYMENT_TARGET\": \"11.0\",\n              \"OTHER_LDFLAGS\": [",
    ),
    (
        "gen",
        "arc-001",
        "    if (expected == nil) return false;\n    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    [expected release];\n    return r == NSOrderedSame;\n  }",
        "    if (expected == nil) return false;\n    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    return r == NSOrderedSame;\n  }",
    ),
    (
        "gen",
        "arc-002",
        "  }\n  // [S] 前台轮询 ≤30×10ms（0x126a8-0x126d8）\n  [app2 activateWithOptions:2];\n  int32_t front = 0;\n  bool frontReached = false;",
        "  }\n  // [S] 前台轮询 ≤30×10ms（0x126a8-0x126d8）\n  [(__bridge id)app2 activateWithOptions:2];\n  int32_t front = 0;\n  bool frontReached = false;",
    ),
    (
        "gen",
        "arc-003",
        "    AXUIElementSetAttributeValue(app2, CFSTR(\"AXMainWindow\"), surfaceEl2);\n    AXUIElementSetAttributeValue(app2, CFSTR(\"AXFocusedWindow\"), surfaceEl2);\n    [app2 activateWithOptions:2];\n    // [S] 稳定轮询 ≤30×10ms（0x127c8-0x12898）\n    for (int i = 0; i < 30; i++) {",
        "    AXUIElementSetAttributeValue(app2, CFSTR(\"AXMainWindow\"), surfaceEl2);\n    AXUIElementSetAttributeValue(app2, CFSTR(\"AXFocusedWindow\"), surfaceEl2);\n    [(__bridge id)app2 activateWithOptions:2];\n    // [S] 稳定轮询 ≤30×10ms（0x127c8-0x12898）\n    for (int i = 0; i < 30; i++) {",
    ),
    (
        "gen",
        "arc-004",
        "  NSMutableArray *objs = [NSMutableArray arrayWithCapacity:items.count];\n  for (NSDictionary<NSString *, NSData *> *d in items) {\n    NSPasteboardItem *it = [[[NSPasteboardItem alloc] init] autorelease];\n    for (NSString *t in d) [it setData:d[t] forType:(NSPasteboardType)t];\n    [objs addObject:it];",
        "  NSMutableArray *objs = [NSMutableArray arrayWithCapacity:items.count];\n  for (NSDictionary<NSString *, NSData *> *d in items) {\n    NSPasteboardItem *it = [[NSPasteboardItem alloc] init];\n    for (NSString *t in d) [it setData:d[t] forType:(NSPasteboardType)t];\n    [objs addObject:it];",
    ),
    (
        "gen",
        "arc-005",
        "    // 0x4f9d4-0x4f9f4 RestorePasteboardItems 恢复 begin 前内容。\n    [pb clearContents];\n    NSPasteboardItem *item = [[[NSPasteboardItem alloc] init] autorelease];\n    DroraCuaPasteDataProvider *prov = [[DroraCuaPasteDataProvider alloc] init];\n    prov.token = token;",
        "    // 0x4f9d4-0x4f9f4 RestorePasteboardItems 恢复 begin 前内容。\n    [pb clearContents];\n    NSPasteboardItem *item = [[NSPasteboardItem alloc] init];\n    DroraCuaPasteDataProvider *prov = [[DroraCuaPasteDataProvider alloc] init];\n    prov.token = token;",
    ),
    (
        "gen",
        "arc-006",
        "      written = true;\n    } else {\n      [prov release];  // setDataProvider 未成/写失败：会话不接 +1 所有权\n      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4\n    }",
        "      written = true;\n    } else {\n      // [shouwei20] ARC：失败路径 prov 局部强引用作用域尾释放（原 [prov release]）\n      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4\n    }",
    ),
    (
        "gen",
        "arc-007",
        "}\n// [E] 0x150c .cxx_destruct 官方释放序（先 errorHandler@+0x10 后 frameHandler@+0x8）\n// ——ARC 编译器生成面；本仓 MRC 以 dealloc 等价承载（块属性由 setter copy 持有）\n- (void)dealloc {\n  [_errorHandler release];\n  [_frameHandler release];\n  [super dealloc];\n}\n@end\n",
        "}\n// [E] 0x150c .cxx_destruct 官方释放序（先 errorHandler@+0x10 后 frameHandler@+0x8）\n// [shouwei20-batch20 ARC] dealloc 退役：strong ivar 由 ARC .cxx_destruct 自动释放\n// ——官方同形（nm 实测官方零 -[ZCodeOneShotStreamOutput dealloc]，仅 .cxx_destruct）。\n@end\n",
    ),
    (
        "gen",
        "arc-008",
        "// Weak）——与官方 ___copy_helper_block_ea8_32w/___destroy_helper_block 同构。\nextern \"C\" {\nid objc_initWeak(id *location, id value);\nid objc_loadWeakRetained(id *location);\nvoid objc_copyWeak(id *destination, id *source);\nvoid objc_destroyWeak(id *location);\n}\nstruct DroraWeakRef {\n  id slot;\n  DroraWeakRef() : slot(nil) {}\n  explicit DroraWeakRef(id value) { objc_initWeak(&slot, value); }\n  DroraWeakRef(const DroraWeakRef &other) { objc_copyWeak(&slot, (id *)&other.slot); }\n  DroraWeakRef &operator=(const DroraWeakRef &) = delete;\n  ~DroraWeakRef() { objc_destroyWeak(&slot); }",
        "// Weak）——与官方 ___copy_helper_block_ea8_32w/___destroy_helper_block 同构。\nextern \"C\" {\nid objc_initWeak(__unsafe_unretained id *location, id value);\nid objc_loadWeakRetained(__unsafe_unretained id *location);\nvoid objc_copyWeak(__unsafe_unretained id *destination, __unsafe_unretained id *source);\nvoid objc_destroyWeak(__unsafe_unretained id *location);\n}\nstruct DroraWeakRef {\n  __unsafe_unretained id slot;  // [shouwei20] 死代码面（dengdai16 零消费）ARC 编译位限定\n  DroraWeakRef() : slot(nil) {}\n  explicit DroraWeakRef(id value) { objc_initWeak(&slot, value); }\n  DroraWeakRef(const DroraWeakRef &other)\n      : slot(nil) { objc_copyWeak(&slot, const_cast<__unsafe_unretained id *>(&other.slot)); }\n  DroraWeakRef &operator=(const DroraWeakRef &) = delete;\n  ~DroraWeakRef() { objc_destroyWeak(&slot); }",
    ),
    (
        "gen",
        "arc-009",
        "             owner:self userInfo:nil];\n  [self addTrackingArea:area];\n  [area release];\n}\n- (void)setHover:(BOOL)hover {  // [S] -[DroraPipCloseButtonView setHover:]",
        "             owner:self userInfo:nil];\n  [self addTrackingArea:area];\n}\n- (void)setHover:(BOOL)hover {  // [S] -[DroraPipCloseButtonView setHover:]",
    ),
    (
        "gen",
        "arc-010",
        "  NSAttributedString *mark = [[NSAttributedString alloc] initWithString:@\"\\u00d7\" attributes:attrs];\n  [mark drawInRect:b];\n  [mark release];\n}\n- (void)mouseDown:(NSEvent *)event {",
        "  NSAttributedString *mark = [[NSAttributedString alloc] initWithString:@\"\\u00d7\" attributes:attrs];\n  [mark drawInRect:b];\n}\n- (void)mouseDown:(NSEvent *)event {",
    ),
    (
        "gen",
        "arc-011",
        "    CABasicAnimation *fade = [CABasicAnimation animationWithKeyPath:@\"opacity\"];\n    [fade setDuration:0.2];      // [S] 0x72e74\n    [fade setFromValue:(id)&kPipBadgeFadeIntFrom];  // [S] intobj @0（0xb6308）\n    [fade setToValue:(id)&kPipBadgeFadeIntTo];      // [S] intobj @1（0xb6320）\n    [[self layer] addAnimation:fade forKey:@\"completion-badge-fade\"];  // [S] 0x72eb8\n  }",
        "    CABasicAnimation *fade = [CABasicAnimation animationWithKeyPath:@\"opacity\"];\n    [fade setDuration:0.2];      // [S] 0x72e74\n    [fade setFromValue:(__bridge id)&kPipBadgeFadeIntFrom];  // [S] intobj @0（0xb6308）\n    [fade setToValue:(__bridge id)&kPipBadgeFadeIntTo];      // [S] intobj @1（0xb6320）\n    [[self layer] addAnimation:fade forKey:@\"completion-badge-fade\"];  // [S] 0x72eb8\n  }",
    ),
    (
        "gen",
        "arc-012",
        "        initWithString:@\"\\u2717\" attributes:attrs];\n    [mark drawInRect:b];\n    [mark release];\n    return;\n  }",
        "        initWithString:@\"\\u2717\" attributes:attrs];\n    [mark drawInRect:b];\n    return;\n  }",
    ),
    (
        "gen",
        "arc-013",
        "  g_pipPublishedBounds.erase((uintptr_t)victim);\n  if (outEvicted != nullptr) {\n    [victim retain];\n    *outEvicted = victim;  // 调用方解锁后停面（官方 0x88c14 同步 stop）\n  }",
        "  g_pipPublishedBounds.erase((uintptr_t)victim);\n  if (outEvicted != nullptr) {\n    *outEvicted = victim;  // 调用方解锁后停面（官方 0x88c14 同步 stop）\n  }",
    ),
    (
        "gen",
        "arc-014",
        "    PipLog(\"PiP stack cap reached; evicting oldest non-lead panel\");  // [S] 0xaf087\n    [evicted stopOnUI];  // [E] 官方 0x88c04-0x88c14：解锁后 cap 日志 + [victim stop]（同步）\n    [evicted release];\n  }\n}",
        "    PipLog(\"PiP stack cap reached; evicting oldest non-lead panel\");  // [S] 0xaf087\n    [evicted stopOnUI];  // [E] 官方 0x88c04-0x88c14：解锁后 cap 日志 + [victim stop]（同步）\n  }\n}",
    ),
    (
        "gen",
        "arc-015",
        "static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch) {\n  if (ctl == nil) return;\n  [ctl retain];\n  bool promoted = false;\n  {",
        "static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch) {\n  if (ctl == nil) return;\n  bool promoted = false;\n  {",
    ),
    (
        "gen",
        "arc-016",
        "  }\n  if (!promoted) {\n    [ctl release];\n    return;\n  }",
        "  }\n  if (!promoted) {\n    return;\n  }",
    ),
    (
        "gen",
        "arc-017",
        "    bool inStack = false;\n    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(ctl); }\n    if (!inStack) { [ctl release]; return; }\n    if (![ctl isRunningFlag]) { [ctl release]; return; }\n    if (![ctl acceptsInteractionVisibilityEpoch:visibilityEpoch]) { [ctl release]; return; }\n    if ([ctl isGroupHiddenFlag]) { [ctl release]; return; }\n    bool isFront = false;\n    { std::lock_guard<std::mutex> g(g_pipMutex); isFront = !g_pipPanels.empty() && g_pipPanels.front() == ctl; }\n    if (!isFront) { [ctl release]; return; }\n    NSPanel *panel = [ctl panel];\n    if (panel != nil) [panel orderFrontRegardless];\n    PipLog(\"PiP panel promoted by pointer-down wid=%u\", [ctl windowId]);  // [S] 0xaeca9\n    [ctl release];\n  });\n}",
        "    bool inStack = false;\n    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(ctl); }\n    if (!inStack) return;\n    if (![ctl isRunningFlag]) return;\n    if (![ctl acceptsInteractionVisibilityEpoch:visibilityEpoch]) return;\n    if ([ctl isGroupHiddenFlag]) return;\n    bool isFront = false;\n    { std::lock_guard<std::mutex> g(g_pipMutex); isFront = !g_pipPanels.empty() && g_pipPanels.front() == ctl; }\n    if (!isFront) return;\n    NSPanel *panel = [ctl panel];\n    if (panel != nil) [panel orderFrontRegardless];\n    PipLog(\"PiP panel promoted by pointer-down wid=%u\", [ctl windowId]);  // [S] 0xaeca9\n  });\n}",
    ),
    (
        "gen",
        "arc-018",
        "    PipLog(\"PiP panel closed by user; target dismissed pid=%d wid=%u\", pid, wid);  // [S] 0xaec67\n    [ctl stopOnUI];\n    [ctl release];  // 栈内引用释放（入栈时 retain）\n  } else {\n    // [S] \"PiP panel dismissal must run on main\" 0xaec42/0xb61f8（官方 NSAssert",
        "    PipLog(\"PiP panel closed by user; target dismissed pid=%d wid=%u\", pid, wid);  // [S] 0xaec67\n    [ctl stopOnUI];\n  } else {\n    // [S] \"PiP panel dismissal must run on main\" 0xaec42/0xb61f8（官方 NSAssert",
    ),
    (
        "gen",
        "arc-019",
        "      PipLog(\"PiP panel closed by user; target dismissed pid=%d wid=%u\", pid, wid);\n      [ctl stopOnUI];\n      [ctl release];\n    });\n  }",
        "      PipLog(\"PiP panel closed by user; target dismissed pid=%d wid=%u\", pid, wid);\n      [ctl stopOnUI];\n    });\n  }",
    ),
    (
        "gen",
        "arc-020",
        "  if (g_pipMainInFlight.load() > 4) { CGImageRelease(img); return; }  // 无泵宿主防积压\n  g_pipMainInFlight.fetch_add(1);\n  [ctl retain];\n  int pending = [ctl noteQueuedPresentation];\n  dispatch_async(dispatch_get_main_queue(), ^{",
        "  if (g_pipMainInFlight.load() > 4) { CGImageRelease(img); return; }  // 无泵宿主防积压\n  g_pipMainInFlight.fetch_add(1);\n  int pending = [ctl noteQueuedPresentation];\n  dispatch_async(dispatch_get_main_queue(), ^{",
    ),
    (
        "gen",
        "arc-021",
        "    }\n    [ctl notePresentationDrained];\n    [ctl release];\n    g_pipMainInFlight.fetch_sub(1);\n  });\n  if (pending > 8) {  // [S] 预算耗尽自停（pending 积压=无泵宿主，官方同出口）；阈值 [I] 8\n    PipLog(\"legacy capture budget exhausted; stopping wid=%u\", [ctl windowId]);\n    [ctl retain];\n    dispatch_async(dispatch_get_main_queue(), ^{\n      [ctl stopOnUI];\n      PipStackRemove(ctl);\n      [ctl release];\n    });\n  }",
        "    }\n    [ctl notePresentationDrained];\n    g_pipMainInFlight.fetch_sub(1);\n  });\n  if (pending > 8) {  // [S] 预算耗尽自停（pending 积压=无泵宿主，官方同出口）；阈值 [I] 8\n    PipLog(\"legacy capture budget exhausted; stopping wid=%u\", [ctl windowId]);\n    dispatch_async(dispatch_get_main_queue(), ^{\n      [ctl stopOnUI];\n      PipStackRemove(ctl);\n    });\n  }",
    ),
    (
        "gen",
        "arc-022",
        "                                       CVOptionFlags *flagsOut, void *userInfo) {\n  (void)link; (void)nowTs; (void)outTs; (void)flagsIn; (void)flagsOut;\n  DroraPipController *ctl = (DroraPipController *)userInfo;  // [E] 官方 retain/use/release\n  [ctl retain];\n  uint64_t gen = [ctl currentGeneration];\n  if (![ctl verifiedFlag] || [ctl identityVerifiedWindowIdCaptureFlag]) {  // [E] 0x81684",
        "                                       CVOptionFlags *flagsOut, void *userInfo) {\n  (void)link; (void)nowTs; (void)outTs; (void)flagsIn; (void)flagsOut;\n  DroraPipController *ctl = (__bridge DroraPipController *)userInfo;  // [E] 官方 retain/use/release\n  uint64_t gen = [ctl currentGeneration];\n  if (![ctl verifiedFlag] || [ctl identityVerifiedWindowIdCaptureFlag]) {  // [E] 0x81684",
    ),
    (
        "gen",
        "arc-023",
        "      [ctl scheduleWindowIdCaptureForGeneration:gen];  // [S] 同名方法\n  }\n  [ctl release];\n  return 0;  // kCVReturnSuccess\n}",
        "      [ctl scheduleWindowIdCaptureForGeneration:gen];  // [S] 同名方法\n  }\n  return 0;  // kCVReturnSuccess\n}",
    ),
    (
        "gen",
        "arc-024",
        "                                                 CGEventRef event, void *userInfo) {\n  (void)proxy;\n  DroraPipController *ctl = (DroraPipController *)userInfo;\n  if (ctl == nil) return event;\n  [ctl retain];\n  try {\n    [ctl handleInteractionEventType:(uint32_t)type event:event];",
        "                                                 CGEventRef event, void *userInfo) {\n  (void)proxy;\n  DroraPipController *ctl = (__bridge DroraPipController *)userInfo;\n  if (ctl == nil) return event;\n  try {\n    [ctl handleInteractionEventType:(uint32_t)type event:event];",
    ),
    (
        "gen",
        "arc-025",
        "    // catch(...) 吞保回调存活，语义同旧稿 @catch）。\n  }\n  [ctl release];\n  return event;  // listen-only：不改不吞事件\n}",
        "    // catch(...) 吞保回调存活，语义同旧稿 @catch）。\n  }\n  return event;  // listen-only：不改不吞事件\n}",
    ),
    (
        "gen",
        "arc-026",
        "// 本仓按批次指令以 NSTrackingArea/nextEventMatchingMask 形态承载 [I]）=====\n@interface DroraPipPanelContentView : NSView {\n  DroraPipController *_controller;  // assign：控制器拥有面板→内容视图，防环\n}\n- (void)setController:(DroraPipController *)ctl;",
        "// 本仓按批次指令以 NSTrackingArea/nextEventMatchingMask 形态承载 [I]）=====\n@interface DroraPipPanelContentView : NSView {\n  __unsafe_unretained DroraPipController *_controller;  // assign：控制器拥有面板→内容视图，防环（官方无 .cxx_destruct 实证）\n}\n- (void)setController:(DroraPipController *)ctl;",
    ),
    (
        "gen",
        "arc-027",
        "             owner:self userInfo:nil];\n  [self addTrackingArea:area];\n  [area release];\n}\n- (void)mouseDown:(NSEvent *)event {",
        "             owner:self userInfo:nil];\n  [self addTrackingArea:area];\n}\n- (void)mouseDown:(NSEvent *)event {",
    ),
    (
        "gen",
        "arc-028",
        "// adaptSourceRectModeFromFrame 刷新块以 malloc 弱单元手工承载——见该方法注释）\nextern \"C\" {\nid objc_initWeak(id *object, id value);\nid objc_loadWeakRetained(id *object);\nvoid objc_destroyWeak(id *object);\n}\n// [E] ImageHasVisiblePixels（0x74664 反汇编逐条；批次 lambda-blocks 复刻——官方",
        "// adaptSourceRectModeFromFrame 刷新块以 malloc 弱单元手工承载——见该方法注释）\nextern \"C\" {\nid objc_initWeak(__unsafe_unretained id *object, id value);\nid objc_loadWeakRetained(__unsafe_unretained id *object);\nvoid objc_destroyWeak(__unsafe_unretained id *object);\n}\n// [E] ImageHasVisiblePixels（0x74664 反汇编逐条；批次 lambda-blocks 复刻——官方",
    ),
    (
        "gen",
        "arc-029",
        "  return self;\n}\n- (void)dealloc {\n  [self stopDisplayLinkLocked];\n  [self stopVerifiedCaptureTimerLocked];\n  [self stopInteractionMonitor];\n  // [批次 pip-controller-runtime] 单槽待呈现帧/探针队列/配置槽释放（MRR 手动持有）\n  if (_pendingFrameImage != nullptr) { CGImageRelease(_pendingFrameImage); _pendingFrameImage = nullptr; }\n  if (_interactionOwnershipQueue != nullptr) { dispatch_release(_interactionOwnershipQueue); _interactionOwnershipQueue = nullptr; }\n  // [批次 pip-methods-final] init 急建三队列释放（官方 ARC 随件；MRR 手动）\n  if (_pipFramesQueue != nullptr) { dispatch_release(_pipFramesQueue); _pipFramesQueue = nullptr; }\n  if (_interactionQueue != nullptr) { dispatch_release(_interactionQueue); _interactionQueue = nullptr; }\n  if (_pipInputOwnershipQueue != nullptr) {\n    dispatch_release(_pipInputOwnershipQueue); _pipInputOwnershipQueue = nullptr;\n  }\n  [_verifiedConfiguration release];\n  self.panel = nil;  // MRR setter 置 nil → release\n  self.imageView = nil;\n  self.closeButton = nil;\n  { [_completionBadge release]; _completionBadge = nil; }\n  self.verifiedFilter = nil;\n  self.verifiedWindow = nil;\n  self.expectedBundleId = nil;\n  [_groupKey release];\n  [super dealloc];\n}\n- (void)stopDisplayLinkLocked {\n  if (_displayLink != nullptr) {",
        "  return self;\n}\n// [shouwei20-batch20 ARC] dealloc 退役（官方 nm 零 -[ZcPipController dealloc] 发射，\n// 仅 .cxx_destruct）：displaylink/monitor/timer 停面归 stopOnUI 既有路径（全拆栈\n// 路径先 stop 后释，官方同构）；四 dispatch 队列=ARC strong ivar 随 .cxx_destruct\n// 自动释放；_pendingFrameImage 停后未呈现 Corner 与官方同漏（无 dealloc 面）。\n- (void)stopDisplayLinkLocked {\n  if (_displayLink != nullptr) {",
    ),
    (
        "gen",
        "arc-030",
        "  [contentView setController:self];\n  [content addSubview:contentView positioned:NSWindowBelow relativeTo:nil];\n  [contentView release];\n  self.panel = panel;\n  self.imageView = iv;\n  self.closeButton = cb;\n  [iv release];\n  [cb release];\n  [panel release];\n  [panel setDelegate:self];  // [S] windowDidMove/Resize/DidChangeScreen:（NSWindowDelegate）\n  PipLog(\"NSPanel created hidden mode=%s\",",
        "  [contentView setController:self];\n  [content addSubview:contentView positioned:NSWindowBelow relativeTo:nil];\n  self.panel = panel;\n  self.imageView = iv;\n  self.closeButton = cb;\n  [panel setDelegate:self];  // [S] windowDidMove/Resize/DidChangeScreen:（NSWindowDelegate）\n  PipLog(\"NSPanel created hidden mode=%s\",",
    ),
    (
        "gen",
        "arc-031",
        "    if (img != nil) {\n      [_imageView setImage:img];\n      [img release];\n      [[_imageView window] display];  // 无 NSApp run → 无 update cycle，主动同步绘制\n      PipPumpMainTick();",
        "    if (img != nil) {\n      [_imageView setImage:img];\n      [[_imageView window] display];  // 无 NSApp run → 无 update cycle，主动同步绘制\n      PipPumpMainTick();",
    ),
    (
        "gen",
        "arc-032",
        "    // [S] \"legacy capture stalled; stopping wid=%u\"（0xace15）→ [ctl stop] →\n    // PipStackRemove。旧稿静默 return=缺路径补齐\n    [self retain];\n    dispatch_async(dispatch_get_main_queue(), ^{\n      bool inStack = false;",
        "    // [S] \"legacy capture stalled; stopping wid=%u\"（0xace15）→ [ctl stop] →\n    // PipStackRemove。旧稿静默 return=缺路径补齐\n    dispatch_async(dispatch_get_main_queue(), ^{\n      bool inStack = false;",
    ),
    (
        "gen",
        "arc-033",
        "        PipStackRemove(self);\n      }\n      [self release];\n    });\n    return;",
        "        PipStackRemove(self);\n      }\n    });\n    return;",
    ),
    (
        "gen",
        "arc-034",
        "  g_pipLiveLegacyAttempts.fetch_add(1);\n  g_pipLiveLegacyActive.fetch_or(1);\n  [self retain];\n  // [S] b1-compiler-batch11：worker 派发队列=ivar +0xd8 串行帧队列（0x73734\n  // ldr x20,[x20,#0xd8]；init 0x7326c dispatch_queue_create",
        "  g_pipLiveLegacyAttempts.fetch_add(1);\n  g_pipLiveLegacyActive.fetch_or(1);\n  // [S] b1-compiler-batch11：worker 派发队列=ivar +0xd8 串行帧队列（0x73734\n  // ldr x20,[x20,#0xd8]；init 0x7326c dispatch_queue_create",
    ),
    (
        "gen",
        "arc-035",
        "  dispatch_async(_pipFramesQueue, ^{\n    @autoreleasepool { [self runWindowIdCaptureForGeneration:gen]; }\n    [self release];\n  });\n}",
        "  dispatch_async(_pipFramesQueue, ^{\n    @autoreleasepool { [self runWindowIdCaptureForGeneration:gen]; }\n  });\n}",
    ),
    (
        "gen",
        "arc-036",
        "      _hideRequested.store(0);\n      _captureHidden.store(0);\n      [self retain];\n      CGImageRef captured = img;\n      dispatch_async(dispatch_get_main_queue(), ^{",
        "      _hideRequested.store(0);\n      _captureHidden.store(0);\n      CGImageRef captured = img;\n      dispatch_async(dispatch_get_main_queue(), ^{",
    ),
    (
        "gen",
        "arc-037",
        "          }\n        }\n        [self release];\n      });\n    }",
        "          }\n        }\n      });\n    }",
    ),
    (
        "gen",
        "arc-038",
        "  [self requestHideForGeneration:gen];\n  if (prev != 29) return;  // [E] 0x1d=29 → 第 30 连败触发\n  [self retain];\n  dispatch_async(dispatch_get_main_queue(), ^{\n    bool found = false;",
        "  [self requestHideForGeneration:gen];\n  if (prev != 29) return;  // [E] 0x1d=29 → 第 30 连败触发\n  dispatch_async(dispatch_get_main_queue(), ^{\n    bool found = false;",
    ),
    (
        "gen",
        "arc-039",
        "      [self stopOnUI];\n      PipStackRemove(self);\n    }\n    [self release];\n  });\n}\n// [S] -[ZcPipController noteDisplayLinkFrameSuccess]（0x804e4 [E]）：",
        "      [self stopOnUI];\n      PipStackRemove(self);\n    }\n  });\n}\n// [S] -[ZcPipController noteDisplayLinkFrameSuccess]（0x804e4 [E]）：",
    ),
    (
        "gen",
        "arc-040",
        "  uint64_t epoch = _identityFailureEpoch.load();  // [E] 块捕获 epoch\n  if (prev != 2) return;                          // [E] 第 3 连败触发\n  [self retain];\n  dispatch_async(dispatch_get_main_queue(), ^{\n    bool found = false;",
        "  uint64_t epoch = _identityFailureEpoch.load();  // [E] 块捕获 epoch\n  if (prev != 2) return;                          // [E] 第 3 连败触发\n  dispatch_async(dispatch_get_main_queue(), ^{\n    bool found = false;",
    ),
    (
        "gen",
        "arc-041",
        "      [self stopOnUI];\n      PipStackRemove(self);\n    }\n    [self release];\n  });\n}\n// [S] -[ZcPipController noteDisplayLinkIdentitySuccess]（0x804cc [E]）：",
        "      [self stopOnUI];\n      PipStackRemove(self);\n    }\n  });\n}\n// [S] -[ZcPipController noteDisplayLinkIdentitySuccess]（0x804cc [E]）：",
    ),
    (
        "gen",
        "arc-042",
        "              initWithFrame:NSMakeRect(bb.size.width * 0.5 - 26.0,\n                                       bb.size.height * 0.5 - 26.0, 52.0, 52.0)];\n      { [badge retain]; [_completionBadge release]; _completionBadge = badge; }\n      [badgeContent addSubview:badge positioned:NSWindowAbove relativeTo:nil];\n      [badge release];\n    }\n  }",
        "              initWithFrame:NSMakeRect(bb.size.width * 0.5 - 26.0,\n                                       bb.size.height * 0.5 - 26.0, 52.0, 52.0)];\n      _completionBadge = badge;  // [shouwei20] ARC 强 ivar 存（官方 0x75cb0 释旧保新同构）\n      [badgeContent addSubview:badge positioned:NSWindowAbove relativeTo:nil];\n    }\n  }",
    ),
    (
        "gen",
        "arc-043",
        "  DroraPipCompletionBadgeView *badge =\n      [[DroraPipCompletionBadgeView alloc] initWithFrame:badgeFrame];\n  { [badge retain]; [_completionBadge release]; _completionBadge = badge; }         // [E] 0x75cb0 stlr +0xb78（MRR setter 释旧保新）\n  [contentView addSubview:badge positioned:NSWindowAbove relativeTo:nil];  // [E] 0x75cf0\n  [badge release];\n  PipLog(\"PiP task completed badge shown; capture frozen\");  // [S] 0xad01d（官方尾调）\n}",
        "  DroraPipCompletionBadgeView *badge =\n      [[DroraPipCompletionBadgeView alloc] initWithFrame:badgeFrame];\n  _completionBadge = badge;      // [E] 0x75cb0 stlr +0xb78（ARC 强 ivar 存=释旧保新同构）\n  [contentView addSubview:badge positioned:NSWindowAbove relativeTo:nil];  // [E] 0x75cf0\n  PipLog(\"PiP task completed badge shown; capture frozen\");  // [S] 0xad01d（官方尾调）\n}",
    ),
    (
        "gen",
        "arc-044",
        "  NSPanel *panel = [self panel];\n  if (panel == nil) return NO;                // [E] 0x7bdc8\n  [panel retain];\n  {\n    std::lock_guard<std::mutex> g(g_pipMutex);",
        "  NSPanel *panel = [self panel];\n  if (panel == nil) return NO;                // [E] 0x7bdc8\n  {\n    std::lock_guard<std::mutex> g(g_pipMutex);",
    ),
    (
        "gen",
        "arc-045",
        "    }\n    if (!inStack) {\n      [panel release];\n      return NO;                              // [E] 0x7be54 栈外→NO\n    }",
        "    }\n    if (!inStack) {\n      return NO;                              // [E] 0x7be54 栈外→NO\n    }",
    ),
    (
        "gen",
        "arc-046",
        "    pwid = _interactionPanelWindowId.load(std::memory_order_acquire);            // [E] ldapr +0x110\n  }\n  if (pwid == 0) { [panel release]; return NO; }  // [E] 0x7be88\n  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,\n                                               (CGWindowID)pwid);",
        "    pwid = _interactionPanelWindowId.load(std::memory_order_acquire);            // [E] ldapr +0x110\n  }\n  if (pwid == 0) return NO;  // [E] 0x7be88（ARC 局部 panel 作用域尾释放）\n  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,\n                                               (CGWindowID)pwid);",
    ),
    (
        "gen",
        "arc-047",
        "    CFRelease(list);\n  }\n  if (!rectOk) { [panel release]; return NO; }  // [E] 0x7bf34\n  if (!(rect.size.width > 0.0) || !(rect.size.height > 0.0)) {  // [E] 0x7bf38/0x7bf48\n    [panel release];\n    return NO;\n  }",
        "    CFRelease(list);\n  }\n  if (!rectOk) return NO;  // [E] 0x7bf34\n  if (!(rect.size.width > 0.0) || !(rect.size.height > 0.0)) {  // [E] 0x7bf38/0x7bf48\n    return NO;\n  }",
    ),
    (
        "gen",
        "arc-048",
        "  PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);\n  if (!snap.valid) {  // [E] 0x7bfbc 空→NO\n    [panel release];\n    return NO;\n  }",
        "  PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);\n  if (!snap.valid) {  // [E] 0x7bfbc 空→NO\n    return NO;\n  }",
    ),
    (
        "gen",
        "arc-049",
        "  PipStackSetPublishedBounds(self, CGRectNull, false);  // [E] 0x7c07c\n  [panel setFrameOrigin:frame.origin];        // [E] 0x7c09c\n  [panel release];\n  {\n    std::lock_guard<std::mutex> g(_interactionMutex);",
        "  PipStackSetPublishedBounds(self, CGRectNull, false);  // [E] 0x7c07c\n  [panel setFrameOrigin:frame.origin];        // [E] 0x7c09c\n  {\n    std::lock_guard<std::mutex> g(_interactionMutex);",
    ),
    (
        "gen",
        "arc-050",
        "  [testImage unlockFocus];  // [S] 0x818a8\n  CGImageRef img = PipRasterizeTestImage(testImage, [self width], [self height]);\n  [testImage release];\n  if (img != nullptr) {\n    [self presentFrame:img];  // [S] 0x818b4（presentFrame 内 CGImageRelease）",
        "  [testImage unlockFocus];  // [S] 0x818a8\n  CGImageRef img = PipRasterizeTestImage(testImage, [self width], [self height]);\n  if (img != nullptr) {\n    [self presentFrame:img];  // [S] 0x818b4（presentFrame 内 CGImageRelease）",
    ),
    (
        "gen",
        "arc-051",
        "    self.imageView = nil;\n    self.closeButton = nil;\n    { [_completionBadge release]; _completionBadge = nil; }\n  }\n  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipPublishedBounds.erase((uintptr_t)self); }",
        "    self.imageView = nil;\n    self.closeButton = nil;\n    _completionBadge = nil;\n  }\n  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipPublishedBounds.erase((uintptr_t)self); }",
    ),
    (
        "gen",
        "arc-052",
        "                                        DISPATCH_QUEUE_SERIAL);  // [I] 队列名（+0xf0 槽语义 [E]）\n  [self scheduleInteractionReadinessDeadline];\n  [self retain];\n  dispatch_async(_interactionOwnershipQueue != nullptr ? _interactionOwnershipQueue\n                                        : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n    @autoreleasepool {\n      if (![self acceptsInteractionGeneration:gen]) {  // [E] 0x75fa8 块首世代门\n        [self release];\n        return;\n      }",
        "                                        DISPATCH_QUEUE_SERIAL);  // [I] 队列名（+0xf0 槽语义 [E]）\n  [self scheduleInteractionReadinessDeadline];\n  dispatch_async(_interactionOwnershipQueue != nullptr ? _interactionOwnershipQueue\n                                        : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n    @autoreleasepool {\n      if (![self acceptsInteractionGeneration:gen]) {  // [E] 0x75fa8 块首世代门\n        return;\n      }",
    ),
    (
        "gen",
        "arc-053",
        "        // node 无 TCC/辅助功能宿主：tap 不可建 → 主队列 ^fail（死信=官方 node 面板存活 [E]）\n        PipLog(\"PiP owning interaction event tap unavailable\");  // [S] 0xad0ea\n        [self retain];\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2\n          [self failInteractionMonitorForGeneration:gen];\n          [self release];\n        });\n        [self release];\n        return;\n      }",
        "        // node 无 TCC/辅助功能宿主：tap 不可建 → 主队列 ^fail（死信=官方 node 面板存活 [E]）\n        PipLog(\"PiP owning interaction event tap unavailable\");  // [S] 0xad0ea\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2\n          [self failInteractionMonitorForGeneration:gen];\n        });\n        return;\n      }",
    ),
    (
        "gen",
        "arc-054",
        "        CFRelease(tap);\n        PipLog(\"PiP owning interaction run-loop source unavailable\");  // [S] 0xad117\n        [self retain];\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_3\n          [self failInteractionMonitorForGeneration:gen];\n          [self release];\n        });\n        [self release];\n        return;\n      }",
        "        CFRelease(tap);\n        PipLog(\"PiP owning interaction run-loop source unavailable\");  // [S] 0xad117\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_3\n          [self failInteractionMonitorForGeneration:gen];\n        });\n        return;\n      }",
    ),
    (
        "gen",
        "arc-055",
        "        _interactionState.store(0);  // [E] 0x761b4 stlr 0\n        PipLog(\"PiP owning interaction event tap could not be enabled\");  // [S] 0xad14a\n        [self retain];\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_4\n          [self failInteractionMonitorForGeneration:gen];\n          [self release];\n        });\n      } else {\n        _interactionState.store(2);  // [E] 0x76084 stlr 2：tapLive（isInteractionReady 门）\n        [self retain];\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_5：主队列 ^publish\n          [self publishInteractionMonitorForGeneration:gen];\n          [self release];\n        });\n      }",
        "        _interactionState.store(0);  // [E] 0x761b4 stlr 0\n        PipLog(\"PiP owning interaction event tap could not be enabled\");  // [S] 0xad14a\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_4\n          [self failInteractionMonitorForGeneration:gen];\n        });\n      } else {\n        _interactionState.store(2);  // [E] 0x76084 stlr 2：tapLive（isInteractionReady 门）\n        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_5：主队列 ^publish\n          [self publishInteractionMonitorForGeneration:gen];\n        });\n      }",
    ),
    (
        "gen",
        "arc-056",
        "      int oldState = _interactionState.exchange(0);  // [E] 0x76310 swpal\n      if ([self acceptsInteractionGeneration:gen] && oldState == 2) {\n        [self retain];\n        dispatch_async(dispatch_get_main_queue(), ^{\n          [self failInteractionMonitorForGeneration:gen];\n          [self release];\n        });\n      }\n      [self release];\n    }\n  });",
        "      int oldState = _interactionState.exchange(0);  // [E] 0x76310 swpal\n      if ([self acceptsInteractionGeneration:gen] && oldState == 2) {\n        dispatch_async(dispatch_get_main_queue(), ^{\n          [self failInteractionMonitorForGeneration:gen];\n        });\n      }\n    }\n  });",
    ),
    (
        "gen",
        "arc-057",
        "      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门（无泵宿主单线程就地查）\n  if (queryTaken) {\n    [self retain];\n    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x764d0 族\n      @autoreleasepool {",
        "      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门（无泵宿主单线程就地查）\n  if (queryTaken) {\n    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x764d0 族\n      @autoreleasepool {",
    ),
    (
        "gen",
        "arc-058",
        "        g_pipPanelBoundsQueryActive.store(0);  // [E] stlrb 0 释锁（含早退路径）\n        if (rectValid) {\n          [self retain];\n          dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2 → commit\n            [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];\n            [self release];\n          });\n        }\n      }\n      [self release];\n    });\n  }\n  if (pumped) {\n    [self retain];\n    int next = attempt + 1;\n    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms\n                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）\n      [self publishInteractionMonitorForGeneration:gen attempt:next];\n      [self release];\n    });\n    return;",
        "        g_pipPanelBoundsQueryActive.store(0);  // [E] stlrb 0 释锁（含早退路径）\n        if (rectValid) {\n          dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2 → commit\n            [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];\n          });\n        }\n      }\n    });\n  }\n  if (pumped) {\n    int next = attempt + 1;\n    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms\n                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）\n      [self publishInteractionMonitorForGeneration:gen attempt:next];\n    });\n    return;",
    ),
    (
        "gen",
        "arc-059",
        "  uint64_t gen = [self currentGeneration];\n  uint64_t epoch = _interactionReadinessDeadlineEpoch.fetch_add(1) + 1;  // [E] +0xb58\n  [self retain];\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)3500000000LL),  // [E] 3.5s\n                 dispatch_get_main_queue(), ^{",
        "  uint64_t gen = [self currentGeneration];\n  uint64_t epoch = _interactionReadinessDeadlineEpoch.fetch_add(1) + 1;  // [E] +0xb58\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)3500000000LL),  // [E] 3.5s\n                 dispatch_get_main_queue(), ^{",
    ),
    (
        "gen",
        "arc-060",
        "                     [self failInteractionMonitorForGeneration:gen];\n                   }\n                   [self release];\n                 });\n}",
        "                     [self failInteractionMonitorForGeneration:gen];\n                   }\n                 });\n}",
    ),
    (
        "gen",
        "arc-061",
        "      PipLog(\"PiP close hot-zone hit at %.0f,%.0f — dismissing (async)\",  // [S] 0xad6e8（含逐字节 em dash）\n             loc.x, loc.y);\n      [self retain];\n      dispatch_async(dispatch_get_main_queue(), ^{  // [E] dismissing (async)\n        PipDismissPanel(self);\n        [self release];\n      });\n    } else if (committed && CGRectContainsPoint(_interactionPanelBounds, loc)) {",
        "      PipLog(\"PiP close hot-zone hit at %.0f,%.0f — dismissing (async)\",  // [S] 0xad6e8（含逐字节 em dash）\n             loc.x, loc.y);\n      dispatch_async(dispatch_get_main_queue(), ^{  // [E] dismissing (async)\n        PipDismissPanel(self);\n      });\n    } else if (committed && CGRectContainsPoint(_interactionPanelBounds, loc)) {",
    ),
    (
        "gen",
        "arc-062",
        "- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen {\n  if (![self acceptsInteractionGeneration:gen]) return;\n  [self retain];\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)500 * NSEC_PER_MSEC),\n                 dispatch_get_main_queue(), ^{  // [I] 排空观察窗 500ms\n                   if ([self isInteractionReady])\n                     PipLog(\"PiP retiring interaction tap reached source-aware drain deadline\");  // [S]\n                   [self release];\n                 });\n}",
        "- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen {\n  if (![self acceptsInteractionGeneration:gen]) return;\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)500 * NSEC_PER_MSEC),\n                 dispatch_get_main_queue(), ^{  // [I] 排空观察窗 500ms\n                   if ([self isInteractionReady])\n                     PipLog(\"PiP retiring interaction tap reached source-aware drain deadline\");  // [S]\n                 });\n}",
    ),
    (
        "gen",
        "arc-063",
        "    _pendingInteractionEnqueuedAtNs = PipSteadyNs();\n    _interactionMutex.unlock();\n    [self retain];\n    uint64_t gen = _interactionGeneration.load();\n    dispatch_async(dispatch_get_main_queue(), ^{\n      [self applyQueuedInteractionForGeneration:gen visibilityEpoch:epoch];\n      [self release];\n    });\n  } else {",
        "    _pendingInteractionEnqueuedAtNs = PipSteadyNs();\n    _interactionMutex.unlock();\n    uint64_t gen = _interactionGeneration.load();\n    dispatch_async(dispatch_get_main_queue(), ^{\n      [self applyQueuedInteractionForGeneration:gen visibilityEpoch:epoch];\n    });\n  } else {",
    ),
    (
        "gen",
        "arc-064",
        "      delayNs = 100000000LL - sinceLast;\n  }\n  [self retain];\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, delayNs),\n                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x11=UTILITY\n    [self performInteractionOwnershipProbe];\n    [self release];\n  });\n}",
        "      delayNs = 100000000LL - sinceLast;\n  }\n  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, delayNs),\n                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x11=UTILITY\n    [self performInteractionOwnershipProbe];\n  });\n}",
    ),
    (
        "gen",
        "arc-065",
        "    // [E] 0x77640-0x776d4：解锁后 retain → w20 门（cbz）→ 派发/纯返回（0x77700）\n    if (probeCatchUpGo) {  // [E] 0x77648 cbz w20（w20=0x7762c 含点结果）\n      [self retain];\n      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100\n                     dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11\n        [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块\n        [self release];\n      });\n    }",
        "    // [E] 0x77640-0x776d4：解锁后 retain → w20 门（cbz）→ 派发/纯返回（0x77700）\n    if (probeCatchUpGo) {  // [E] 0x77648 cbz w20（w20=0x7762c 含点结果）\n      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100\n                     dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11\n        [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块\n      });\n    }",
    ),
    (
        "gen",
        "arc-066",
        "  // 握手完成登记块（官方 0x77d5c 预约后登记；本仓无注入方=登记后不被调用，\n  // 安全铁律合规——不真实注入；捕获布局=官方 32/40/56/64/72 族）。\n  g_pipPendingSyntheticHandshake = Block_copy(^{\n    // 官方语义：注入方确认后消费握手结果（token/point/采样四元组核对，经\n    // self 读预约面板位）；超时面由下方同步 PipLog 承载（[E] 探针不可达路径",
        "  // 握手完成登记块（官方 0x77d5c 预约后登记；本仓无注入方=登记后不被调用，\n  // 安全铁律合规——不真实注入；捕获布局=官方 32/40/56/64/72 族）。\n  g_pipPendingSyntheticHandshake = ^{  // [shouwei20] ARC：赋值自动拷贝（原 Block_copy）\n    // 官方语义：注入方确认后消费握手结果（token/point/采样四元组核对，经\n    // self 读预约面板位）；超时面由下方同步 PipLog 承载（[E] 探针不可达路径",
    ),
    (
        "gen",
        "arc-067",
        "      handshake->token = 0;  // 官方确认后消费握手（无注入方不可达）\n    }\n  });\n  g_pipExactPointAdmission.store(0);\n  PipLog(\"PiP exact-point ownership handshake timed out x=%.0f y=%.0f\",  // [S] 0xad438（无等待方）",
        "      handshake->token = 0;  // 官方确认后消费握手（无注入方不可达）\n    }\n  };\n  g_pipExactPointAdmission.store(0);\n  PipLog(\"PiP exact-point ownership handshake timed out x=%.0f y=%.0f\",  // [S] 0xad438（无等待方）",
    ),
    (
        "gen",
        "arc-068",
        "  bool idle = false;\n  if (!_framePresentationScheduled.compare_exchange_strong(idle, true)) return;\n  [self retain];\n  dispatch_async(dispatch_get_main_queue(), ^{\n    @autoreleasepool {",
        "  bool idle = false;\n  if (!_framePresentationScheduled.compare_exchange_strong(idle, true)) return;\n  dispatch_async(dispatch_get_main_queue(), ^{\n    @autoreleasepool {",
    ),
    (
        "gen",
        "arc-069",
        "      }\n    }\n    [self release];\n  });\n}",
        "      }\n    }\n  });\n}",
    ),
    (
        "gen",
        "arc-070",
        "- (NSString *)groupKey { return _groupKey == nil ? @\"\" : _groupKey; }\n- (void)setGroupKey:(NSString *)key {\n  if (key == _groupKey) return;\n  NSString *old = _groupKey;\n  _groupKey = [key copy];\n  [old release];\n}\n// [批次12] width/height/requested/verified/identity 访问子族改 @synthesize",
        "- (NSString *)groupKey { return _groupKey == nil ? @\"\" : _groupKey; }\n- (void)setGroupKey:(NSString *)key {\n  _groupKey = [key copy];  // [shouwei20] ARC 强 ivar 存（释旧保新同构）\n}\n// [批次12] width/height/requested/verified/identity 访问子族改 @synthesize",
    ),
    (
        "gen",
        "arc-071",
        "         (oldMode & 1u) ? \"none\" : \"global\", fillW, fillH, _windowId);\n  // [E] 0x7fc88-0x7fce0：弱引用栈块（objc_initWeak+copyWeak 捕获）→\n  // dispatch_async(main)。MRR 下 clang 禁 __weak 声明——以 malloc 弱单元 +\n  // objc_initWeak/objc_loadWeakRetained/objc_destroyWeak 手工承载（与官方块的\n  // copy/destroy helper 同一运行时调用族；块单发后自毁单元=官方 destroyWeak 位）\n  id *weakCell = (id *)malloc(sizeof(id));\n  objc_initWeak(weakCell, self);                         // [E] 0x7fc90 initWeak\n  dispatch_async(dispatch_get_main_queue(), ^{           // [E] 0x7fce0\n    DroraPipController *ctl =\n        (DroraPipController *)objc_loadWeakRetained(weakCell);  // [E] 0x7fd58\n    if (ctl != nil) {                                    // [E] 0x7fd60 cbz\n      if ([ctl acceptsGeneration:gen] &&                 // [E] 0x7fd6c\n          [ctl verifiedFlag])                            // [E] 0x7fd78 verified 门\n        [ctl refreshVerifiedCaptureSource];              // [E] 0x7fd84\n      [ctl release];                                     // [E] 0x7fd94 尾 objc_release\n    }\n    objc_destroyWeak(weakCell);\n    free(weakCell);\n  });\n}",
        "         (oldMode & 1u) ? \"none\" : \"global\", fillW, fillH, _windowId);\n  // [E] 0x7fc88-0x7fce0：弱引用栈块（objc_initWeak+copyWeak 捕获）→\n  // dispatch_async(main)。[shouwei20] ARC 原生 __weak 局部（MRC malloc 弱单元退役\n  // ——块 copy/destroy helper 由编译器生成=官方 ___copy_helper_block_ea8 家族）。\n  __weak DroraPipController *wself = self;               // [E] 0x7fc90 initWeak（ARC __weak）\n  dispatch_async(dispatch_get_main_queue(), ^{           // [E] 0x7fce0\n    DroraPipController *ctl = wself;                     // [E] 0x7fd58 loadWeakRetained（ARC 强载）\n    if (ctl != nil) {                                    // [E] 0x7fd60 cbz\n      if ([ctl acceptsGeneration:gen] &&                 // [E] 0x7fd6c\n          [ctl verifiedFlag])                            // [E] 0x7fd78 verified 门\n        [ctl refreshVerifiedCaptureSource];              // [E] 0x7fd84\n    }\n  });\n}",
    ),
    (
        "gen",
        "arc-072",
        "  if (srcRect.size.width > 0 && srcRect.size.height > 0)\n    [cfg setSourceRect:srcRect];\n  return [cfg autorelease];\n}\n// [S] PipStartResolvedVerifiedWindow（0x0aee62 签名：SCWindow*/uint32/uint32/pid_t/",
        "  if (srcRect.size.width > 0 && srcRect.size.height > 0)\n    [cfg setSourceRect:srcRect];\n  return cfg;\n}\n// [S] PipStartResolvedVerifiedWindow（0x0aee62 签名：SCWindow*/uint32/uint32/pid_t/",
    ),
    (
        "gen",
        "arc-073",
        "  [self setRunning:YES];                       // [E] 0x81fc0-0x81fc8\n  // [E] 0x81fcc-0x82094：timer on +0xd8 串行帧队列；块捕获={bundle copy(strong),\n  // weak self, gen, pid}——MRC 禁 __weak 局部（clang 诊断实证）→ malloc 弱单元\n  // 手工承载（objc_initWeak/loadWeakRetained/destroyWeak 与官方块 copy/destroy\n  // helper 同一运行时调用族；cancel handler=官方 destroy 位）。\n  dispatch_source_t timer =\n      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _pipFramesQueue);  // [E] ldr x3,[+0xd8]",
        "  [self setRunning:YES];                       // [E] 0x81fc0-0x81fc8\n  // [E] 0x81fcc-0x82094：timer on +0xd8 串行帧队列；块捕获={bundle copy(strong),\n  // weak self, gen, pid}——[shouwei20] ARC 原生 __weak 局部（MRC malloc 弱单元\n  // 退役；块 capture/destroy 由编译器 helper 承载=官方同构）。\n  dispatch_source_t timer =\n      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _pipFramesQueue);  // [E] ldr x3,[+0xd8]",
    ),
    (
        "gen",
        "arc-074",
        "  NSString *bundleCopy = [[self expectedBundleIdOfPanel] copy];  // [E] 0x81fcc copy\n  int32_t pid = _expectedPid;\n  id *weakCell = (id *)malloc(sizeof(id));\n  objc_initWeak(weakCell, self);\n  dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 200000000ull /*0x0BEBC200*/,\n                            10000000ull /*0x989680*/);            // [E] 0x82018-0x82028",
        "  NSString *bundleCopy = [[self expectedBundleIdOfPanel] copy];  // [E] 0x81fcc copy\n  int32_t pid = _expectedPid;\n  __weak DroraPipController *wself = self;\n  dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 200000000ull /*0x0BEBC200*/,\n                            10000000ull /*0x989680*/);            // [E] 0x82018-0x82028",
    ),
    (
        "gen",
        "arc-075",
        "    @autoreleasepool {\n      // —— tick 块（0x82248-0x827c8 [S] 逐段）——\n      DroraPipController *ctl = (DroraPipController *)objc_loadWeakRetained(weakCell);\n      if (ctl == nil) return;                                    // [E] 0x82274 cbz\n      uint64_t gen = newGen;\n      if (![ctl acceptsGeneration:gen]) { [ctl release]; return; }  // [E] 0x82280\n      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）\n        // [batch14 站形重排] 双宿主甄别：原两站=同一句宏同一事件",
        "    @autoreleasepool {\n      // —— tick 块（0x82248-0x827c8 [S] 逐段）——\n      DroraPipController *ctl = wself;  // [E] 0x82248 块首弱载（ARC 强载）\n      if (ctl == nil) return;                                    // [E] 0x82274 cbz\n      uint64_t gen = newGen;\n      if (![ctl acceptsGeneration:gen]) return;  // [E] 0x82280\n      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）\n        // [batch14 站形重排] 双宿主甄别：原两站=同一句宏同一事件",
    ),
    (
        "gen",
        "arc-076",
        "                               \"pip.capture.skipped.drag\");       // [E] 0x822b8-0x822f0\n        PipLog(\"pip.capture.skipped.drag\");  // 调试日志保留（官方为 signpost）\n        [ctl release];\n        return;\n      }\n      if (ctl->_hideRequested.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb50\n        [ctl release];\n        return;\n      }\n      if (ctl->_captureHidden.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb51\n        [ctl release];\n        return;\n      }",
        "                               \"pip.capture.skipped.drag\");       // [E] 0x822b8-0x822f0\n        PipLog(\"pip.capture.skipped.drag\");  // 调试日志保留（官方为 signpost）\n        return;\n      }\n      if (ctl->_hideRequested.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb50\n        return;\n      }\n      if (ctl->_captureHidden.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb51\n        return;\n      }",
    ),
    (
        "gen",
        "arc-077",
        "          int64_t admitted = ctl->_lastCaptureAdmittedAtNs.load(std::memory_order_acquire);\n          if (admitted >= 1 && PipSteadyNs() - admitted < 1000000000ll) {  // 0x3B9ACA00\n            [ctl release];\n            return;\n          }",
        "          int64_t admitted = ctl->_lastCaptureAdmittedAtNs.load(std::memory_order_acquire);\n          if (admitted >= 1 && PipSteadyNs() - admitted < 1000000000ll) {  // 0x3B9ACA00\n            return;\n          }",
    ),
    (
        "gen",
        "arc-078",
        "          if (g_pipGeometryProbeInFlight.compare_exchange_strong(idle, (uint8_t)1)) {  // 0x823c0\n            uint32_t probeWid = [ctl windowId];              // [E] 0x823d4\n            id *weakCell2 = (id *)malloc(sizeof(id));        // 弱单元在 tick 位建立（.175\n            objc_initWeak(weakCell2, ctl);                   // 块仅捕获 cell 指针——官方\n            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // 0x823e0\n              @autoreleasepool {",
        "          if (g_pipGeometryProbeInFlight.compare_exchange_strong(idle, (uint8_t)1)) {  // 0x823c0\n            uint32_t probeWid = [ctl windowId];              // [E] 0x823d4\n            __weak DroraPipController *wctl2 = ctl;        // [shouwei20] ARC __weak（原弱单元 .175）\n            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // 0x823e0\n              @autoreleasepool {",
    ),
    (
        "gen",
        "arc-079",
        "                g_pipGeometryProbeInFlight.store(0, std::memory_order_release);  // 0x82a10\n                if (!got) {                                   // [E] 0x82a14 cbz w0\n                  objc_destroyWeak(weakCell2);\n                  free(weakCell2);\n                  return;\n                }",
        "                g_pipGeometryProbeInFlight.store(0, std::memory_order_release);  // 0x82a10\n                if (!got) {                                   // [E] 0x82a14 cbz w0\n                  return;\n                }",
    ),
    (
        "gen",
        "arc-080",
        "                dispatch_async(dispatch_get_main_queue(), ^{\n                  @autoreleasepool {\n                    DroraPipController *c2 = (DroraPipController *)objc_loadWeakRetained(weakCell2);\n                    if (c2 != nil) {                         // [E] 0x82aaa cbz\n                      if ([c2 acceptsGeneration:gen] && [c2 verifiedFlag])  // 0x82aac/0x82ac0\n                        [c2 syncVerifiedGeometryToSourceBounds:rect];       // 0x82ad0\n                      [c2 release];\n                    }\n                    objc_destroyWeak(weakCell2);\n                    free(weakCell2);\n                  }\n                });",
        "                dispatch_async(dispatch_get_main_queue(), ^{\n                  @autoreleasepool {\n                    DroraPipController *c2 = wctl2;  // [E] 0x82a8c 弱载（ARC 强载）\n                    if (c2 != nil) {                         // [E] 0x82aaa cbz\n                      if ([c2 acceptsGeneration:gen] && [c2 verifiedFlag])  // 0x82aac/0x82ac0\n                        [c2 syncVerifiedGeometryToSourceBounds:rect];       // 0x82ad0\n                    }\n                  }\n                });",
    ),
    (
        "gen",
        "arc-081",
        "          uint64_t epochSnapshot = ctl->_identityFailureEpoch.load(std::memory_order_acquire);\n          int32_t pidSnap = pid;                             // [E] 块捕获 {bundle,weak,gen,epoch,pid}\n          id *weakCell3 = (id *)malloc(sizeof(id));\n          objc_initWeak(weakCell3, ctl);\n          dispatch_async(dispatch_get_main_queue(), ^{        // [E] 0x825dc\n            @autoreleasepool {\n              DroraPipController *c3 = (DroraPipController *)objc_loadWeakRetained(weakCell3);\n              if (c3 != nil) {                               // [E] 0x828b8 cbz\n                if ([c3 acceptsGeneration:gen] &&            // [E] 0x828c4",
        "          uint64_t epochSnapshot = ctl->_identityFailureEpoch.load(std::memory_order_acquire);\n          int32_t pidSnap = pid;                             // [E] 块捕获 {bundle,weak,gen,epoch,pid}\n          __weak DroraPipController *wctl3 = ctl;  // [shouwei20] ARC __weak\n          dispatch_async(dispatch_get_main_queue(), ^{        // [E] 0x825dc\n            @autoreleasepool {\n              DroraPipController *c3 = wctl3;  // [E] 0x828b8 弱载（ARC 强载）\n              if (c3 != nil) {                               // [E] 0x828b8 cbz\n                if ([c3 acceptsGeneration:gen] &&            // [E] 0x828c4",
    ),
    (
        "gen",
        "arc-082",
        "                  PipStackRemove(c3);                      // [E] 0x82938\n                }\n                [c3 release];\n              }\n              objc_destroyWeak(weakCell3);\n              free(weakCell3);\n            }\n          });\n        }\n        [ctl release];\n        return;  // [E] 0x825f0 b 0x827a8（身份失败拍不截帧）\n      }",
        "                  PipStackRemove(c3);                      // [E] 0x82938\n                }\n              }\n            }\n          });\n        }\n        return;  // [E] 0x825f0 b 0x827a8（身份失败拍不截帧）\n      }",
    ),
    (
        "gen",
        "arc-083",
        "          ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x824c4\n          [ctl requestHideForGeneration:gen];                // [E] 0x824d0\n          id *weakCell4 = (id *)malloc(sizeof(id));          // [E] 0x824dc：主队列块 .176\n          objc_initWeak(weakCell4, ctl);                     //   （0x82afc）：acceptsGeneration\n          dispatch_async(dispatch_get_main_queue(), ^{        //   → refreshVerifiedCaptureSource\n            @autoreleasepool {\n              DroraPipController *c4 = (DroraPipController *)objc_loadWeakRetained(weakCell4);\n              if (c4 != nil) {\n                if ([c4 acceptsGeneration:gen]) [c4 refreshVerifiedCaptureSource];\n                [c4 release];\n              }\n              objc_destroyWeak(weakCell4);\n              free(weakCell4);\n            }\n          });\n        }\n        [ctl release];\n        return;  // [E] 0x824ac b 0x827a8（在飞拍不重复准入）\n      }",
        "          ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x824c4\n          [ctl requestHideForGeneration:gen];                // [E] 0x824d0\n          __weak DroraPipController *wctl4 = ctl;  // [E] 0x824dc：主队列块 .176\n          dispatch_async(dispatch_get_main_queue(), ^{        //   → refreshVerifiedCaptureSource\n            @autoreleasepool {\n              DroraPipController *c4 = wctl4;  // [E] 0x82afc 弱载（ARC 强载）\n              if (c4 != nil) {\n                if ([c4 acceptsGeneration:gen]) [c4 refreshVerifiedCaptureSource];\n              }\n            }\n          });\n        }\n        return;  // [E] 0x824ac b 0x827a8（在飞拍不重复准入）\n      }",
    ),
    (
        "gen",
        "arc-084",
        "        if ((oldShown & 1u) == 0) {                          // [E] 0x8264c tbnz（once）\n          [ctl requestHideForGeneration:gen];                // [E] 0x82650\n          id *weakCell5 = (id *)malloc(sizeof(id));          // [E] 0x8265c：主队列块 .177\n          objc_initWeak(weakCell5, ctl);\n          dispatch_async(dispatch_get_main_queue(), ^{\n            @autoreleasepool {\n              DroraPipController *c5 = (DroraPipController *)objc_loadWeakRetained(weakCell5);\n              if (c5 != nil) {\n                if ([c5 acceptsGeneration:gen] &&            // [E] 0x82b84",
        "        if ((oldShown & 1u) == 0) {                          // [E] 0x8264c tbnz（once）\n          [ctl requestHideForGeneration:gen];                // [E] 0x82650\n          __weak DroraPipController *wctl5 = ctl;  // [E] 0x8265c：主队列块 .177\n          dispatch_async(dispatch_get_main_queue(), ^{\n            @autoreleasepool {\n              DroraPipController *c5 = wctl5;\n              if (c5 != nil) {\n                if ([c5 acceptsGeneration:gen] &&            // [E] 0x82b84",
    ),
    (
        "gen",
        "arc-085",
        "                  PipStackRemove(c5);                      // [E] 0x82bc8\n                }\n                [c5 release];\n              }\n              objc_destroyWeak(weakCell5);\n              free(weakCell5);\n            }\n          });\n        }\n        [ctl release];\n        return;  // [E] 0x82638 族出口\n      }",
        "                  PipStackRemove(c5);                      // [E] 0x82bc8\n                }\n              }\n            }\n          });\n        }\n        return;  // [E] 0x82638 族出口\n      }",
    ),
    (
        "gen",
        "arc-086",
        "      uint64_t newSeq = ctl->_captureSequence.fetch_add(1) + 1;  // [E] 0x826c8 ldaddal +0x40\n      ctl->_outstandingCaptures.fetch_add(1);                // [E] 0x82704 ldaddal +0x20\n      id filter = [[ctl verifiedFilter] retain];             // [E] 0x826d0\n      id cfg = [[ctl verifiedConfiguration] retain];         // [E] 0x826e4\n      if (filter == nil || cfg == nil) {                     // [E] 0x826f8/0x826fc\n        // [E] 0x8277c-0x82794：源缺失 → 预算回落（<=0 钳 0）+ inFlight 清",
        "      uint64_t newSeq = ctl->_captureSequence.fetch_add(1) + 1;  // [E] 0x826c8 ldaddal +0x40\n      ctl->_outstandingCaptures.fetch_add(1);                // [E] 0x82704 ldaddal +0x20\n      id filter = [ctl verifiedFilter];             // [E] 0x826d0（ARC 强局部=retainAutoreleasedRV 同构）\n      id cfg = [ctl verifiedConfiguration];         // [E] 0x826e4\n      if (filter == nil || cfg == nil) {                     // [E] 0x826f8/0x826fc\n        // [E] 0x8277c-0x82794：源缺失 → 预算回落（<=0 钳 0）+ inFlight 清",
    ),
    (
        "gen",
        "arc-087",
        "        // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证）\n        // ——enqueue 内 CGImageRetain 自持，无主队列中转。\n        id *weakCell6 = (id *)malloc(sizeof(id));\n        objc_initWeak(weakCell6, ctl);\n        [SCScreenshotManager\n            captureImageWithFilter:filter",
        "        // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证）\n        // ——enqueue 内 CGImageRetain 自持，无主队列中转。\n        __weak DroraPipController *wctl6 = ctl;  // [shouwei20] ARC __weak\n        [SCScreenshotManager\n            captureImageWithFilter:filter",
    ),
    (
        "gen",
        "arc-088",
        "                  @autoreleasepool {\n                    int32_t bOld = g_pipVerifiedPendingBudget.fetch_add(-1);  // 0x82c1c\n                    if (bOld <= 0) g_pipVerifiedPendingBudget.store(0);       // 0x82c40\n                    DroraPipController *c6 =\n                        (DroraPipController *)objc_loadWeakRetained(weakCell6);\n                    if (c6 != nil) {                          // [E] 0x82c34/0x82c50\n                      uint32_t outOld = c6->_outstandingCaptures.fetch_add(-1);  // 0x82c5c",
        "                  @autoreleasepool {\n                    int32_t bOld = g_pipVerifiedPendingBudget.fetch_add(-1);  // 0x82c1c\n                    DroraPipController *c6 = wctl6;  // [E] 0x82c34 弱载（ARC 强载）\n                    if (c6 != nil) {                          // [E] 0x82c34/0x82c50\n                      uint32_t outOld = c6->_outstandingCaptures.fetch_add(-1);  // 0x82c5c",
    ),
    (
        "gen",
        "arc-089",
        "                            [c6 noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];  // 0x82cec\n                            if (c6->_consecutiveCaptureFailures.load(std::memory_order_acquire) == 0xa) {  // 0x82cf4 cmp #0xa\n                              id *weakCell7 = (id *)malloc(sizeof(id));  // 0x82d00：主队列块 _4\n                              objc_initWeak(weakCell7, c6);  //   （0x82d8c）：acceptsGeneration\n                              dispatch_async(dispatch_get_main_queue(), ^{  //   → refresh\n                                @autoreleasepool {\n                                  DroraPipController *c7 =\n                                      (DroraPipController *)objc_loadWeakRetained(weakCell7);\n                                  if (c7 != nil) {\n                                    if ([c7 acceptsGeneration:gen]) [c7 refreshVerifiedCaptureSource];\n                                    [c7 release];\n                                  }\n                                  objc_destroyWeak(weakCell7);\n                                  free(weakCell7);\n                                }\n                              });",
        "                            [c6 noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];  // 0x82cec\n                            if (c6->_consecutiveCaptureFailures.load(std::memory_order_acquire) == 0xa) {  // 0x82cf4 cmp #0xa\n                              __weak DroraPipController *wctl7 = c6;  // [E] 0x82d00：主队列块 _4\n                              dispatch_async(dispatch_get_main_queue(), ^{  //   → refresh\n                                @autoreleasepool {\n                                  DroraPipController *c7 = wctl7;  // [E] 0x82d8c 弱载（ARC 强载）\n                                  if (c7 != nil) {\n                                    if ([c7 acceptsGeneration:gen]) [c7 refreshVerifiedCaptureSource];\n                                  }\n                                }\n                              });",
    ),
    (
        "gen",
        "arc-090",
        "                        }\n                      }\n                      [c6 release];\n                    }\n                    objc_destroyWeak(weakCell6);\n                    free(weakCell6);\n                  }\n                }];\n      }\n      [filter release];  // MRR 局部持有释放（官方 retainAutoreleasedReturnValue 对）\n      [cfg release];\n      [ctl release];\n      return;\n    }\n  });\n  dispatch_source_set_cancel_handler(timer, ^{\n    objc_destroyWeak(weakCell);  // 官方块 destroy helper 位（bundle strong 引用由\n    free(weakCell);              // event handler 块自身的释放承担——timer 终释时回收）\n  });\n  [bundleCopy release];  // MRR：局部持有释放（event handler 块拷贝已自持 +1）\n  dispatch_resume(timer);                                        // [E] 0x82094\n  self.verifiedTimer = timer;  // +0xe0 槽位（旧值由属性释放——官方 0x82000-0x8200c）\n  dispatch_release(timer);\n  PipLog(\"verified SCScreenshotManager timer started wid=%u pid=%d\", _windowId, _expectedPid);  // [S] 0xae49c\n  return YES;",
        "                        }\n                      }\n                    }\n                  }\n                }];\n      }\n      return;\n    }\n  });\n  // [shouwei20] ARC：cancel handler 退役——弱/强捕获回收由 event handler 块自身的\n  // destroy helper 承载（=官方 destroy 位；MRC 手工 destroyWeak 处退役）。\n  dispatch_resume(timer);                                        // [E] 0x82094\n  self.verifiedTimer = timer;  // +0xe0 槽位（旧值由属性释放——官方 0x82000-0x8200c）\n  PipLog(\"verified SCScreenshotManager timer started wid=%u pid=%d\", _windowId, _expectedPid);  // [S] 0xae49c\n  return YES;",
    ),
    (
        "gen",
        "arc-091",
        "  if (bid == nil) return NO;\n  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;\n  SCContentFilter *newFilter = [[[SCContentFilter alloc]\n      initWithDesktopIndependentWindow:scWindow] retain];  // [E] 0x7e9dc 构造\n  if (newFilter == nil) return NO;\n  self.verifiedFilter = newFilter;  // MRR 属性置换\n  [newFilter release];\n  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);\n  CGRect frame = [(SCWindow *)scWindow frame];",
        "  if (bid == nil) return NO;\n  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;\n  SCContentFilter *newFilter = [[SCContentFilter alloc]\n      initWithDesktopIndependentWindow:scWindow];  // [E] 0x7e9dc 构造\n  if (newFilter == nil) return NO;\n  self.verifiedFilter = newFilter;  // MRR 属性置换\n  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);\n  CGRect frame = [(SCWindow *)scWindow frame];",
    ),
    (
        "gen",
        "arc-092",
        "  self.verifiedWindow = nil;\n  if (cfg == nil && filter == nil && win == nil) return;\n  [cfg retain];\n  [filter retain];\n  [win retain];\n  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n    [cfg release];\n    [filter release];\n    [win release];\n  });\n}",
        "  self.verifiedWindow = nil;\n  if (cfg == nil && filter == nil && win == nil) return;\n  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n  });\n}",
    ),
    (
        "gen",
        "arc-093",
        "  self.imageView = nil;\n  self.closeButton = nil;\n  { [_completionBadge release]; _completionBadge = nil; }\n  [self releaseVerifiedCaptureResourcesOffMain];\n}",
        "  self.imageView = nil;\n  self.closeButton = nil;\n    _completionBadge = nil;\n  [self releaseVerifiedCaptureResourcesOffMain];\n}",
    ),
    (
        "gen",
        "arc-094",
        "  for (DroraPipController *ctl : locals) {\n    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });\n    [ctl release];\n  }\n  if (n > 0) PipLog(\"PiP stack cleared (%zu panels, %s)\", n, reason);  // [E] 0x834f0 空栈不记",
        "  for (DroraPipController *ctl : locals) {\n    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });\n  }\n  if (n > 0) PipLog(\"PiP stack cleared (%zu panels, %s)\", n, reason);  // [E] 0x834f0 空栈不记",
    ),
    (
        "gen",
        "arc-095",
        "  if (oldPanel != nullptr) {\n    PipRunOnMainSync(^{ [oldPanel stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层\n    [oldPanel release];\n  }\n  if (!verified) {",
        "  if (oldPanel != nullptr) {\n    PipRunOnMainSync(^{ [oldPanel stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层\n  }\n  if (!verified) {",
    ),
    (
        "gen",
        "arc-096",
        "  if (![NSThread isMainThread]) {\n    PipLog(\"PiP UI must start on the main thread\");  // [S] 0xae25b/0xb60b8\n    [ctl release];\n    if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零\n    return false;",
        "  if (![NSThread isMainThread]) {\n    PipLog(\"PiP UI must start on the main thread\");  // [S] 0xae25b/0xb60b8\n    if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零\n    return false;",
    ),
    (
        "gen",
        "arc-097",
        "\n  if (ok) PipStackPushFront(ctl);  // xuming-batch13：官方形态收口（ok 门保持=ok 时一推；锁内推栈+cap 逐出停面入函数——md §L.4）\n  if (!ok) [ctl release];\n  if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零\n  return ok;",
        "\n  if (ok) PipStackPushFront(ctl);  // xuming-batch13：官方形态收口（ok 门保持=ok 时一推；锁内推栈+cap 逐出停面入函数——md §L.4）\n  // [shouwei20] ARC：失败路径 ctl 局部强引用作用域尾释放（原 if(!ok)[ctl release]）\n  if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零\n  return ok;",
    ),
    (
        "gen",
        "arc-098",
        "// 调用面同名宏桥接（零新函数符号）：\n#define PipSCKResolveSCWindow(windowId, pid, bundle, outWindow) \\\n  ((void (*)(uint32_t, int32_t, const std::string &, id *)) \\\n   _dengdai_waitstate_bridge[1])((windowId), (pid), (bundle), (outWindow))\n// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名",
        "// 调用面同名宏桥接（零新函数符号）：\n#define PipSCKResolveSCWindow(windowId, pid, bundle, outWindow) \\\n  ((void (*)(uint32_t, int32_t, const std::string &, __strong id *)) \\\n   _dengdai_waitstate_bridge[1])((windowId), (pid), (bundle), (outWindow))\n// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名",
    ),
    (
        "gen",
        "arc-099",
        "          PipLog(\"verified composite refresh failed; preserving presentation=%u actual=%u\",\n                 wid_, actualWid_);  // [S] 0xaef75\n        if (scWindow != nil) [scWindow release];\n        Resolve(true);\n        return;",
        "          PipLog(\"verified composite refresh failed; preserving presentation=%u actual=%u\",\n                 wid_, actualWid_);  // [S] 0xaef75\n        Resolve(true);\n        return;",
    ),
    (
        "gen",
        "arc-100",
        "    id scFilter = nil;\n    if (scWindow != nil) {\n      scFilter = [[[SCContentFilter alloc]\n          initWithDesktopIndependentWindow:scWindow] autorelease];\n    }\n    if (gateOk_ && PipStackCount() == 0) {",
        "    id scFilter = nil;\n    if (scWindow != nil) {\n      scFilter = [[SCContentFilter alloc]\n          initWithDesktopIndependentWindow:scWindow];\n    }\n    if (gateOk_ && PipStackCount() == 0) {",
    ),
    (
        "gen",
        "arc-101",
        "    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, startWidth,\n                                       startHeight, group_, true, scWindow, scFilter);\n    if (scWindow != nil) [scWindow release];  // worker 解析持有（[w retain]）\n    if (ok) {\n      // [S] 0x917b0（readiness deadline 后）：\"verified pip stacked presentation=%u",
        "    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, startWidth,\n                                       startHeight, group_, true, scWindow, scFilter);\n    // [shouwei20] ARC：scWindow 局部强引用作用域尾释放（原 worker 解析持有 release）\n    if (ok) {\n      // [S] 0x917b0（readiness deadline 后）：\"verified pip stacked presentation=%u",
    ),
    (
        "gen",
        "arc-102",
        "  for (DroraPipController *victim : victims) {\n    PipRunOnMainSync(^{ [victim stopOnUI]; return true; });\n    [victim release];\n  }\n  if (!victims.empty())",
        "  for (DroraPipController *victim : victims) {\n    PipRunOnMainSync(^{ [victim stopOnUI]; return true; });\n  }\n  if (!victims.empty())",
    ),
    (
        "gen",
        "arc-103",
        "      [ctl stopOnUI];  // [S] 官方 [ctl stop]\n    }\n    [ctl release];\n    return started;\n  });",
        "      [ctl stopOnUI];  // [S] 官方 [ctl stop]\n    }\n    return started;\n  });",
    ),
    (
        "gen",
        "arc-104",
        "    DroraPipController *ctl = nil;                                                 \\\n    { std::lock_guard<std::mutex> g(g_pipMutex);                                   \\\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }              \\\n    if (ctl == nil) return false;                                                  \\\n    bool r = false;                                                                \\\n    if ([ctl isRunningFlag]) r = [ctl selectors] != NO;  /* [E] running 门 */      \\\n    [ctl release];                                                                 \\\n    return r;                                                                      \\\n  });                                                                              \\",
        "    DroraPipController *ctl = nil;                                                 \\\n    { std::lock_guard<std::mutex> g(g_pipMutex);                                   \\\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }              \\\n    if (ctl == nil) return false;                                                  \\\n    bool r = false;                                                                \\\n    if ([ctl isRunningFlag]) r = [ctl selectors] != NO;  /* [E] running 门 */      \\\n                                                                \\\n    return r;                                                                      \\\n  });                                                                              \\",
    ),
    (
        "gen",
        "arc-105",
        "      for (CALayer *l : g.fxLayers) {\n        [l removeFromSuperlayer];\n        [l release];\n      }\n      g.fxLayers.clear();",
        "      for (CALayer *l : g.fxLayers) {\n        [l removeFromSuperlayer];\n      }\n      g.fxLayers.clear();",
    ),
    (
        "gen",
        "arc-106",
        "    }\n    for (const GhostScreenWindow &sw : g_ghostScreens) {\n      [sw.view release];\n      [sw.win release];  // setReleasedWhenClosed:NO：release 不关窗\n    }\n    g_ghostScreens.clear();",
        "    }\n    for (const GhostScreenWindow &sw : g_ghostScreens) {\n    }\n    g_ghostScreens.clear();",
    ),
    (
        "gen",
        "arc-107",
        "    // 根层 +0x20：setOpacity:0（0x5dfac）\n    CALayer *root = [CALayer layer];\n    [g.groupLayer release];\n    g.groupLayer = [root retain];\n    [g.groupLayer setOpacity:0];\n    // 光标主层 +0x28：bounds(0,0,128,128)/anchor(0.357421875,0.75)/",
        "    // 根层 +0x20：setOpacity:0（0x5dfac）\n    CALayer *root = [CALayer layer];\n    g.groupLayer = root;  // [shouwei20] ARC 强成员存（释旧保新同构）\n    [g.groupLayer setOpacity:0];\n    // 光标主层 +0x28：bounds(0,0,128,128)/anchor(0.357421875,0.75)/",
    ),
    (
        "gen",
        "arc-108",
        "    // （0x5e22c-0x5e370）\n    CAShapeLayer *cur = [CAShapeLayer layer];\n    [g.cursorLayer release];\n    g.cursorLayer = [cur retain];\n    [g.cursorLayer setPath:path];\n    [g.cursorLayer setBounds:CGRectMake(0, 0, 128, 128)];",
        "    // （0x5e22c-0x5e370）\n    CAShapeLayer *cur = [CAShapeLayer layer];\n    g.cursorLayer = cur;\n    [g.cursorLayer setPath:path];\n    [g.cursorLayer setBounds:CGRectMake(0, 0, 128, 128)];",
    ),
    (
        "gen",
        "arc-109",
        "    // badge 容器 +0x30（anchor/position=Zero；0x5e4ac-0x5e500）\n    CALayer *badgeBox = [CALayer layer];\n    [g.badgeLayer release];\n    g.badgeLayer = [badgeBox retain];\n    [g.badgeLayer setAnchorPoint:CGPointZero];\n    [g.badgeLayer setPosition:CGPointZero];",
        "    // badge 容器 +0x30（anchor/position=Zero；0x5e4ac-0x5e500）\n    CALayer *badgeBox = [CALayer layer];\n    g.badgeLayer = badgeBox;\n    [g.badgeLayer setAnchorPoint:CGPointZero];\n    [g.badgeLayer setPosition:CGPointZero];",
    ),
    (
        "gen",
        "arc-110",
        "    [badgeWrap addSublayer:text];\n    [badgeWrap setHidden:YES];\n    [g.badgeTextBox release];\n    g.badgeTextBox = [badgeWrap retain];\n    [g.badgeTextLayer release];\n    g.badgeTextLayer = [text retain];\n    [g.groupLayer addSublayer:g.badgeTextBox];\n    [g.cursorLayer setHidden:YES];  // [S] 0x5e5f4：初始隐藏（首次 move 显）",
        "    [badgeWrap addSublayer:text];\n    [badgeWrap setHidden:YES];\n    g.badgeTextBox = badgeWrap;\n    g.badgeTextLayer = text;\n    [g.groupLayer addSublayer:g.badgeTextBox];\n    [g.cursorLayer setHidden:YES];  // [S] 0x5e5f4：初始隐藏（首次 move 显）",
    ),
    (
        "gen",
        "arc-111",
        "    [CATransaction commit];\n    [[g_ghostScreens[(size_t)idx].view layer] addSublayer:l];\n    g.fxLayers[(size_t)idx] = [l retain];\n    return l;\n  }",
        "    [CATransaction commit];\n    [[g_ghostScreens[(size_t)idx].view layer] addSublayer:l];\n    g.fxLayers[(size_t)idx] = l;\n    return l;\n  }",
    ),
    (
        "gen",
        "arc-112",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag]) {                    // [E] running 门（0x87fd0）\n      wid = [ctl interactionPanelWindowId];       // [E] 0x87fd8\n      [ctl release];\n      return true;\n    }\n    [ctl release];\n    return false;\n  });",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag]) {                    // [E] running 门（0x87fd0）\n      wid = [ctl interactionPanelWindowId];       // [E] 0x87fd8\n      return true;\n    }\n    return false;\n  });",
    ),
    (
        "gen",
        "arc-113",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }\n    if (ctl == nil) return false;\n    bool r = false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89300）\n      r = [ctl moveInteractionTestPanelToPoint:NSMakePoint(x, y)] != NO;  // [E] 0x89310\n    [ctl release];\n    return r;\n  });",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }\n    if (ctl == nil) return false;\n    bool r = false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89300）\n      r = [ctl moveInteractionTestPanelToPoint:NSMakePoint(x, y)] != NO;  // [E] 0x89310\n    return r;\n  });",
    ),
    (
        "gen",
        "arc-114",
        "  bool ok = PipRunOnMainSync(^{\n    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }\n    if (ctl == nil) return false;\n    bool r = false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）",
        "  bool ok = PipRunOnMainSync(^{\n    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }\n    if (ctl == nil) return false;\n    bool r = false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）",
    ),
    (
        "gen",
        "arc-115",
        "      r = [ctl sampleInteractionOwnershipAtPoint:NSMakePoint(x, y)\n                              requiresNoUnderlay:(noUnderlay ? YES : NO)] != NO;  // [E] 0x89a34\n    [ctl release];\n    return r;\n  });",
        "      r = [ctl sampleInteractionOwnershipAtPoint:NSMakePoint(x, y)\n                              requiresNoUnderlay:(noUnderlay ? YES : NO)] != NO;  // [E] 0x89a34\n    return r;\n  });",
    ),
    (
        "gen",
        "arc-116",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）\n      hitTestable = [ctl sampleInteractionOwnershipAtPoint:CGPointZero\n                                          requiresNoUnderlay:NO] != NO;  // [E] 0x89a34\n    [ctl release];\n    return true;\n  });",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）\n      hitTestable = [ctl sampleInteractionOwnershipAtPoint:CGPointZero\n                                          requiresNoUnderlay:NO] != NO;  // [E] 0x89a34\n    return true;\n  });",
    ),
    (
        "gen",
        "arc-117",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89e5c）",
        "    DroraPipController *ctl = nil;\n    { std::lock_guard<std::mutex> g(g_pipMutex);\n      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }\n    if (ctl == nil) return false;\n    if ([ctl isRunningFlag])  // [E] running 门（0x89e5c）",
    ),
    (
        "gen",
        "arc-118",
        "      frontmost = (hit.reachable || hit.frontmostIsPanel);\n    }\n    [ctl release];\n    return true;\n  });",
        "      frontmost = (hit.reachable || hit.frontmostIsPanel);\n    }\n    return true;\n  });",
    ),
    (
        "gen",
        "arc-119",
        "    return r[0].upper() + r[1:]\n\nCABI_ZONES = '// ============================================================================\\n// [batch19 gu-cabi] ghost 域 C-ABI T 导出面（31 枚 extern \"C\"，全局作用域——\\n// 匿名 ns 内 extern \"C\" 将降为内链接 t，故置于域尾全局位）。官方 nm 全 T\\n//（0x5ce90-0x62bc0 族；exemption-ledger c-abi 桶 31 枚全列，家族拆分本会话\\n// 双源实测：nm 官方与 tsv 均 31 _ghost_*）。宿主=helper exe 直调面（b1 §六.5\\n// host-model 分歧本批收口）；face1 多 TU 拆分后随 ghost 域迁 ghost_cursor.mm\\n//（官方 TU 归属同构）。函数体=PipRunOnMainSync 转发形（官方 0x83644→0x83650\\n// pip_is_running 全局块尾跳实证为模板；带参=捕获栈块，官方 _pip_start 0x83310\\n// 同族）。node 宿主无调用方（nm 交叉核对）=构造上行为零变；ghost 直体 26 枚\\n// 官方不经主线程门，统一主线程门=helper 宿主语义承载，形态差登记 .md §三。\\n// ============================================================================\\nextern \"C\" {\\n// _ghost_ensure_nsapp@0x5ce90：sharedApplication→setActivationPolicy:1→\\n// finishLaunching→EnsureAppKitPump（官方异常路径 0x5cee8-0x8cef8 省略——死路面）。\\nextern \"C\" void ghost_ensure_nsapp(void) {\\n  PipRunOnMainSync(^{\\n    @autoreleasepool {\\n      NSApplication *app = [NSApplication sharedApplication];\\n      [app setActivationPolicy:NSApplicationActivationPolicyAccessory];\\n      [app finishLaunching];\\n      EnsureAppKitPump();\\n    }\\n    return true;\\n  });\\n}\\n// 官方 +0xc 泵引用计数面（数据符号不入 canon t/T 口径）。\\nstatic int32_t g_ghostAppKitPumpUsers = 0;\\n// _ghost_appkit_pump_acquire@0x5d058：EnsureAppKitPump→计数++（官方首次\\n// pthread/条件变量初始化 0x5d094-0x5d0b8 省略——泵等待域 [I]，死路面）。\\nextern \"C\" void ghost_appkit_pump_acquire(void) {\\n  PipRunOnMainSync(^{\\n    EnsureAppKitPump();\\n    g_ghostAppKitPumpUsers += 1;\\n    return true;\\n  });\\n}\\n// _ghost_appkit_pump_release@0x5d124：计数--（下溢守卫 b.lt）→官方组淡出阈值\\n// 扫描（0x5d15c-0x5d204 [+0x140]×[+0x148] vs 0.93…）省略 [I]；归零停泵。\\nextern \"C\" void ghost_appkit_pump_release(void) {\\n  PipRunOnMainSync(^{\\n    if (g_ghostAppKitPumpUsers > 0) g_ghostAppKitPumpUsers -= 1;\\n    if (g_ghostAppKitPumpUsers == 0) GhostStopPumpTimer();\\n    return true;\\n  });\\n}\\n// _ghost_cursor_enabled@0x5d2a8：官方=GhostCursorOverlayEnabled 尾跳（bool(void)）。\\nextern \"C\" bool ghost_cursor_enabled(void) {\\n  return PipRunOnMainSync(^{ return GhostCursorOverlayEnabledForQueue(); });\\n}\\n// _ghost_cursor_set_enabled@0x5d5c0：cmp/cset 直存（int 位面→bool）。\\nextern \"C\" void ghost_cursor_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostEnabled = (v != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_set_capture@0x5d5d4：存位+屏幕窗遍历 setSharingType:\\n//（0x5d608-0x5d61c 循环实录；本仓同形先例=EnsureGhostInit 建窗 17711）。\\nextern \"C\" void ghost_cursor_set_capture(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostCapture = (v != 0);\\n    for (const GhostScreenWindow &sw : g_ghostScreens)\\n      [sw.win setSharingType:(v != 0 ? NSWindowSharingReadOnly : NSWindowSharingNone)];\\n    return true;\\n  });\\n}\\n// _ghost_cursor_set_multi_session_enabled@0x5d630：直存 0xbd0d00（=本仓\\n// g_ghostMultiCursor——_ghost_cursor_multi_session_enabled@0x5d644 同槽读实证）。\\nextern \"C\" void ghost_cursor_set_multi_session_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostMultiCursor = (v != 0);\\n    return true;\\n  });\\n}\\nextern \"C\" bool ghost_cursor_multi_session_enabled(void) {\\n  return PipRunOnMainSync(^{ return g_ghostMultiCursor; });\\n}\\n// _ghost_cursor_set_request_session@0x5d650：NULL→\"\" 字面量后 assign 尾跳\\n//（0x2b6f8 空串槽）。\\nextern \"C\" void ghost_cursor_set_request_session(const char *s) {\\n  PipRunOnMainSync(^{\\n    g_ghostRequestSession.assign(s != nullptr ? s : \"\");\\n    return true;\\n  });\\n}\\n// _ghost_cursor_request_session@0x5d66c：全局串 SSO/长串 cstr 直读\\n//（PipRunOnMainSync 返回位面=bool 不承载 cstr——官方亦直读形）。\\nextern \"C\" const char *ghost_cursor_request_session(void) {\\n  return g_ghostRequestSession.c_str();\\n}\\n// _ghost_cursor_is_ready@0x605ac：组表非空 cset（begin!=end）。\\nextern \"C\" bool ghost_cursor_is_ready(void) {\\n  return PipRunOnMainSync(^{ return !g_ghostGroups.empty(); });\\n}\\n// _ghost_cursor_window_id@0x605c4：空表→0；front 组 +0x4c。本仓承载=\\n// GhostScreenWindow.windowNumber（+0x4c 同位注，17548 行）——组→窗归属面 [I]。\\nextern \"C\" uint32_t ghost_cursor_window_id(void) {\\n  if (g_ghostScreens.empty()) return 0;\\n  return (uint32_t)g_ghostScreens[0].windowNumber;\\n}\\n// _ghost_cursor_get_position@0x605e8：双出参非空门（0x605f0/0x605f4 cbz）→\\n// enabled→组→[+0x48] screenIdx 非负（tbnz#31）→[+0x50] hasPos（官方组偏移面\\n// 与本仓 motion.hasPos 同位）→位置写出→true。\\nextern \"C\" bool ghost_cursor_get_position(double *outX, double *outY) {\\n  return PipRunOnMainSync(^{\\n    if (outX == nullptr || outY == nullptr) return false;\\n    if (!GhostCursorOverlayEnabledForQueue()) return false;\\n    GhostGroup *g = GroupForRequest();\\n    if (g == nullptr || g->screenIdx < 0 || !g->motion.hasPos) return false;\\n    *outX = g->motion.pos.x;\\n    *outY = g->motion.pos.y;\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to@0x606c4：官方直体（enabled 门→GroupForRequest→\\n// {flags=1,0,0}→BeginTrackedFeedback false）——本仓 GhostCursorMoveTo 同链\\n//（18832，[S] 18827 注）。\\nextern \"C\" void ghost_cursor_move_to(double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveTo(x, y);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_target@0x60a34：w0=kind/w1=j/w2=trusted/d0=x/d1=y\\n//（0x60a70-0x60a98 打包实录：kind<1→flags=1 清零族；j<0→0 csel；trusted&&j!=0\\n// →flags=3——GhostPackTarget 同式）；j 负值钳位承载于本包装。\\nextern \"C\" void ghost_cursor_move_to_target(int32_t kind, int32_t j_, int32_t trusted,\\n                                             double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveToTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_current_target@0x60ac8：组内 target（+0x154 flags==0\\n// cbz→{1,0,0} 缺省，0x60b10-0x60b18）。\\nextern \"C\" void ghost_cursor_move_to_current_target(double x, double y) {\\n  PipRunOnMainSync(^{\\n    if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = GroupForRequest();\\n    if (g == nullptr) return true;\\n    GhostTarget t = (g->target.flags == 0) ? GhostTarget{1, 0, 0} : g->target;\\n    BeginTrackedFeedback(*g, x, y, t, false);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_click_ripple@0x60b40：move 同链尾参 true（涟漪）。\\nextern \"C\" void ghost_cursor_click_ripple(double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRipple(x, y);\\n    return true;\\n  });\\n}\\nextern \"C\" void ghost_cursor_click_ripple_target(int32_t kind, int32_t j_,\\n                                                  int32_t trusted, double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRippleTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_target_session@0x60c2c：GroupForExplicitSession\\n//（NULL 早退 0x60c6c）——18865 [S] 同链。\\nextern \"C\" void ghost_cursor_move_to_target_session(int32_t kind, int32_t j_,\\n                                                     int32_t trusted, double x, double y,\\n                                                     const char *session) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveToTargetSession(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_),\\n                                   trusted != 0, session);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_click_ripple_target_session@0x6116c：同上涟漪形。\\nextern \"C\" void ghost_cursor_click_ripple_target_session(int32_t kind, int32_t j_,\\n                                                          int32_t trusted, double x,\\n                                                          double y, const char *session) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRippleTargetSession(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_),\\n                                        trusted != 0, session);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action@0x61208：x1=x2=0 尾跳 impl（无会话形）。\\nextern \"C\" void ghost_cursor_begin_action(int32_t kind) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, nullptr, nullptr);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session@0x61214：x2=0 尾跳 impl。\\nextern \"C\" void ghost_cursor_begin_action_session(int32_t kind, const char *session) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, nullptr);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session3@0x61654：三参纯尾跳 impl。\\nextern \"C\" void ghost_cursor_begin_action_session3(int32_t kind, const char *session,\\n                                                    const char *title) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session_impl@0x5d688：官方 w0=kind(int)/x1=session/\\n// x2=title（19226 [S] 注）；本仓宿主 double 位面=md §G 既有登记，int→double\\n// 无损转换承载。\\nextern \"C\" void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session,\\n                                                        const char *title) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_end_action@0x61658：x0=0 尾跳→官方 impl cbz x0 即退=无会话 no-op。\\nextern \"C\" void ghost_cursor_end_action(void) { (void)0; }\\n// _ghost_cursor_end_action_session@0x61660：墓碑组（napi GhostEndAction 19333\\n// 字符串分支同源；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_end_action_session(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string s(session);\\n    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {\\n      EnsureGhostInit();\\n      GhostGroup &g = GhostGroupsGet(s);\\n      g.multi = true; g.shown = false;\\n      g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;\\n      g.pendingRipple = false; g.placed = false;\\n      g.screenIdx = -1; g.badgeText = \"\"; g.fillHex = SessionFillForId(s.c_str());\\n      BuildGroupLayers(g);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_update_badge@0x6121c：x0=session（cbz+SSO 空门）→multiSession 位\\n//（0xbd0d00）→组找→badge 更新（SanitizeBadgeText→RebuildGroupBadge→\\n// UpdateGroupLayout——begin impl 19274-19280 同链）。\\nextern \"C\" void ghost_cursor_update_badge(const char *session, const char *title) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr || *session == \\'\\\\0\\' || !g_ghostMultiCursor) return true;\\n    GhostGroup *g = FindGroup(std::string(session));\\n    if (g == nullptr) return true;\\n    std::string t = SanitizeBadgeText(title != nullptr ? title : \"\");\\n    if (t != g->badgeText) {\\n      g->badgeText = t;\\n      RebuildGroupBadge(*g);\\n      UpdateGroupLayout(*g);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_session_turn_ended@0x5fe24：组隐藏（HideGroup(false) 不 orderOut\\n// 全窗——napi GhostSessionTurnEnd 19515 同源；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_session_turn_ended(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    auto it = g_ghostGroups.find(std::string(session));\\n    if (it != g_ghostGroups.end()) {\\n      it->second.shown = false;\\n      it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;\\n      HideGroup(it->second, false);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_remove_session@0x60054：deny 名单 push+组移除（napi\\n// GhostRemoveSession 19499 同源——0x601ec-0x60218 [S]；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_remove_session(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string s(session);\\n    if (s != \"default\") {\\n      bool listed = false;\\n      for (const std::string &d : g_ghostRemovedSessions)\\n        if (d == s) { listed = true; break; }\\n      if (!listed) g_ghostRemovedSessions.push_back(s);\\n      g_ghostGroups.erase(s);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_hide@0x62a5c：请求组单组隐藏（enabled 门→GroupForRequest→\\n// HideGroup(true)——napi ghostHide=全组面，官方 C-ABI=请求组面，两面并存）。\\nextern \"C\" void ghost_cursor_hide(void) {\\n  PipRunOnMainSync(^{\\n    if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = GroupForRequest();\\n    if (g != nullptr) HideGroup(*g, true);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_show_focus_rect@0x61c28：4 double（d0-d3=x,y,w,h；isfinite 四验\\n// 0x61c74+）——napi GhostShowFocusRect 19363 同体（env 位换官方无参\\n// StartAppKitPumpTimer()@0x61e68 形——18468 used 先例在位）。\\nextern \"C\" void ghost_cursor_show_focus_rect(double fx, double fy, double fw, double fh) {\\n  PipRunOnMainSync(^{\\n    if (fx != fx || fy != fy || fw != fw || fh != fh) return true;  // isfinite 门（NaN 直退）\\n    if (!g_ghostScreens.empty()) {\\n      double cx = fx + fw * 0.5, cy = fy + fh * 0.5;\\n      int sidx = GhostScreenIndexForPoint(cx, cy);\\n      if (sidx < 0) sidx = 0;\\n      if ((size_t)sidx < g_ghostScreens.size()) {\\n        const GhostScreenWindow &sw = g_ghostScreens[(size_t)sidx];\\n        StartAppKitPumpTimer();\\n        @autoreleasepool {\\n          NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:0.95];\\n          const std::string req = ResolveKey();\\n          auto git = g_ghostGroups.find(req);\\n          if (git != g_ghostGroups.end() && git->second.multi)\\n            stroke = GroupStrokeColor(git->second, 0.95);\\n          double hw = fw * 0.5, hh = fh * 0.5;\\n          CGMutablePathRef p = CGPathCreateMutable();\\n          CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);\\n          CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);\\n          CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh + 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, hw, hh - 2);\\n          CGPathAddArcToPoint(p, nullptr, hw, hh, hw - 2, hh, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);\\n          CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw, -hh + 2);\\n          CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);\\n          CGPathCloseSubpath(p);\\n          CAShapeLayer *shape = [CAShapeLayer layer];\\n          [shape setPath:p];\\n          CGPathRelease(p);\\n          [shape setStrokeColor:[stroke CGColor]];\\n          [shape setFillColor:[[NSColor clearColor] CGColor]];\\n          [shape setLineWidth:1.5];\\n          double primaryH = PrimaryScreenFrame().size.height;\\n          NSRect wf = [sw.win frame];\\n          [shape setPosition:CGPointMake(fx - wf.origin.x + hw,\\n                                         primaryH - fy - wf.origin.y - hh)];\\n          [shape setOpacity:0.0];\\n          CALayer *parent = nil;\\n          if (git != g_ghostGroups.end())\\n            parent = GroupFxLayer(git->second, sidx);\\n          if (parent == nil) parent = [sw.view layer];\\n          if (parent != nil) [parent addSublayer:shape];\\n          g_ghostRipples += 1;\\n          CABasicAnimation *fade =\\n              [CABasicAnimation animationWithKeyPath:@\"opacity\"];\\n          fade.fromValue = @1;\\n          fade.toValue = @0.0;\\n          fade.duration = 0.6;\\n          fade.removedOnCompletion = YES;\\n          [shape addAnimation:fade forKey:@\"focusFade\"];\\n          dispatch_after(\\n              dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),\\n              dispatch_get_main_queue(), ^{\\n                [shape removeFromSuperlayer];\\n                if (g_ghostRipples > 0) g_ghostRipples -= 1;\\n              });\\n        }\\n      }\\n    }\\n    return true;\\n  });\\n}\\n}  // extern \"C\" —— [batch19 gu-cabi] ghost 域 31 枚止\\n\\n// ============================================================================\\n// [batch19 gu-cabi] pip 域 C-ABI T 导出面（15 枚 extern \"C\"，全局作用域）+\\n// λ-nohost 宿主收口 2 枚。官方 15 枚全 T（0x83310-0x852e0 族；tsv c-abi 桶\\n// 15 _pip_* 全列）；face1 拆分后随 pip 域迁 pip_window.mm（官方 TU 归属同构）。\\n// 函数体=PipRunOnMainSync 转发形：三零参 bool getter（is_running 0x83644/\\n// is_interaction_ready 0x837e8/is_dismissed 0x83b6c）=官方全局块尾跳原形；\\n// 带参=捕获栈块（官方 _pip_start 0x83310 同族）；stack_count=直读形\\n// （PipRunOnMainSync bool 位面不承载 size_t，官方 0x8446c 亦直体）。内层逐面板\\n// PipRunOnMainSync 折叠为外层单块直调（主线程已保证——官方单块同构，块体\\n// 0x8421c/0x849e0/0x84de0 族）。\\n// ============================================================================\\nextern \"C\" {\\n// _pip_is_running@0x83644：官方全局块尾跳（adrp/add+b __ZL16PipRunOnMainSync…\\n// 三指令——b1 §六.5 实证模板）；块体 0x8373c=锁内栈遍历（PipIsRunningState 同面）。\\nextern \"C\" bool pip_is_running(void) {\\n  return PipRunOnMainSync(^{ return PipIsRunningState(); });\\n}\\n// _pip_is_interaction_ready@0x837e8：同形；块体 0x837f4=锁内遍历任一 ready。\\nextern \"C\" bool pip_is_interaction_ready(void) {\\n  return PipRunOnMainSync(^{\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      locals = g_pipPanels;\\n    }\\n    for (DroraPipController *ctl : locals)\\n      if ([ctl isInteractionReady]) return true;\\n    return false;\\n  });\\n}\\n// _pip_is_dismissed@0x83b6c：同形；块体 0x83b78=0xbc670 字节直读。\\nextern \"C\" bool pip_is_dismissed(void) {\\n  return PipRunOnMainSync(^{\\n    std::lock_guard<std::mutex> g(g_pipMutex);\\n    return g_pipDismissed;\\n  });\\n}\\n// _pip_start@0x83310：官方 PipRunOnMainSync 栈块形（stp w0,w1,[sp,#0x20]+str w2\\n// 捕获布局）；块体 0x90738：enabled(0xbc671)/dismissed(0xbc670)/测试位(0xbc672)\\n// 三门→wid(+0x20) 非零→PipIsTargetDismissed→停替面=本仓 PipStartPanel legacy\\n// 同链（napi PipStart 16598 同源；w1/w2=width/height 映射 [I]——helperMain\\n// startComposite 参数序旁证）。返回 bool。\\nextern \"C\" bool pip_start(uint32_t windowId, int32_t width, int32_t height) {\\n  return PipRunOnMainSync(^{\\n    return PipStartPanel(windowId, windowId, 0, \"\", width, height, \"\", false);\\n  });\\n}\\n// _pip_stop@0x83364：官方 isMainThread 内联形（0x8336c-0x83398 直路+dispatch_sync\\n// 0x94674 支路）——本仓统一 PipRunOnMainSync 转发承载；体=stop latch 置位+\\n// PipStopAllPanels(\"pip_stop\" 0xae516)（napi PipStop 16714 同源）。\\nextern \"C\" void pip_stop(void) {\\n  PipRunOnMainSync(^{\\n    g_pipStopLatch = 1;\\n    PipStopAllPanels(\"pip_stop\");\\n    return true;\\n  });\\n}\\n// _pip_stop_target@0x84118（w0=wid/w1=pid/x2=bundle 串——0x8412c-0x84150 寄存器\\n// 实录；块体 0x8421c=a2-pip-batch10 [E] 逐条：锁内复制栈→三窗位任一命中→\\n// pid 门→bundle 忽略大小写门→latch+stop+PipStackRemove 截尾+日志 0xae52b）。\\nextern \"C\" void pip_stop_target(uint32_t wid, int32_t pid, const char *bundleC) {\\n  PipRunOnMainSync(^{\\n    std::string bundle = bundleC != nullptr ? bundleC : \"\";\\n    std::vector<DroraPipController *> victims;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels) {\\n        if (![ctl isRunningFlag]) continue;\\n        bool widHit = false;\\n        if (wid != 0) {\\n          widHit = [ctl windowId] == wid || [ctl presentationWindowId] == wid ||\\n                   [ctl actualWindowId] == wid;\\n        }\\n        if (!widHit) continue;\\n        if (pid >= 1 && [ctl expectedPid] != pid) continue;\\n        if (!bundle.empty() &&\\n            !caseInsensitiveEqual(bundle, std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: \"\")))\\n          continue;\\n        victims.push_back(ctl);\\n      }\\n      for (DroraPipController *victim : victims) PipStackRemoveUnlockedKeepPublished(victim);\\n    }\\n    if (!victims.empty()) g_pipStopLatch = 1;\\n    for (DroraPipController *victim : victims) {\\n      [victim stopOnUI];  // 主线程已由外层门保证（官方单块同构）\\n      [victim release];\\n    }\\n    if (!victims.empty())\\n      PipLog(\"pip_stop_target wid=%u pid=%d stopped=%d\", wid, pid, (int)victims.size());\\n    return true;\\n  });\\n}\\n// _pip_stack_count@0x8446c：直读形（官方 __ZL13 PipStackCount()@0x844b4 同名\\n// 本仓 16103 在位——xuming-batch13）。\\nextern \"C\" size_t pip_stack_count(void) { return PipStackCount(); }\\n// _pip_set_active_group@0x844fc（x0=group 串，cbz+SSO 空门 0x84510-0x8451c；\\n// 块体 0x84600=活动组写+组面板提升 setGroupHidden:NO）——napi 17002 同源。\\nextern \"C\" void pip_set_active_group(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr) return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      g_pipActiveGroup = group;\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) {\\n      PipStackPushFront(ctl);\\n      [ctl setGroupHidden:NO];\\n    }\\n    return true;\\n  });\\n}\\n// _pip_begin_turn@0x847f0（x0=group；块体 0x849e0=PipClearTargetDismissalsForGroup\\n// +组恢复+解冻）——napi 16767 同源。\\nextern \"C\" void pip_begin_turn(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    PipClearTargetDismissalsForGroup([NSString stringWithUTF8String:group.c_str()]);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) [ctl setGroupHidden:NO];\\n    for (DroraPipController *ctl : locals) [ctl unfreezeCapture];\\n    return true;\\n  });\\n}\\n// _pip_task_completed@0x84abc（x0=group/w1=success——0x84ad0/0x84ae0 寄存器\\n// 实录；块体 0x84bc0=✓/✗ 徽章）——napi 16791 同源。\\nextern \"C\" void pip_task_completed(const char *groupC, int32_t success) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals)\\n      [ctl showTaskCompletionBadge:(success != 0 ? YES : NO)];\\n    return true;\\n  });\\n}\\n// _pip_freeze_group@0x84de0（x0=group；块体 0x84edc=setGroupHidden:YES 栈位\\n// 保留）——napi 16985 同源。\\nextern \"C\" void pip_freeze_group(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) [ctl setGroupHidden:YES];\\n    return true;\\n  });\\n}\\n// _pip_get_lead_target@0x85098：四出参门（x0/x1/x2/cap 全零退——0x850b4-0x850cc\\n// 逐寄存器 cbz）→锁内 front retain→running 门（0x8512c）→actualWindowId==0 回\\n// windowId（0x8513c-0x85158）→*x0=wid/0x8515c、*x1=pid/0x85168→snprintf\\n// bundle(x2,cap,\"%s\")/0x851a4→true（w21=1）。返回 bool。\\nextern \"C\" bool pip_get_lead_target(uint32_t *outWindowId, int32_t *outPid,\\n                                     char *outBundle, size_t bundleCap) {\\n  return PipRunOnMainSync(^{\\n    if (outWindowId == nullptr || outPid == nullptr || outBundle == nullptr || bundleCap == 0)\\n      return false;\\n    DroraPipController *lead = nullptr;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      if (!g_pipPanels.empty()) lead = g_pipPanels.front();\\n    }\\n    if (lead == nullptr) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return false;\\n    }\\n    if (![lead isRunningFlag]) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return false;\\n    }\\n    uint32_t wid = [lead actualWindowId];\\n    if (wid == 0) wid = [lead windowId];\\n    *outWindowId = wid;\\n    *outPid = [lead expectedPid];\\n    snprintf(outBundle, bundleCap, \"%s\",\\n             [[lead expectedBundleIdOfPanel] UTF8String] ?: \"\");\\n    return true;\\n  });\\n}\\n// _pip_set_enabled@0x85224（w0 捕获 @+0x28；isMainThread 内联形——统一转发承载；\\n// 块体=enabled 写+off 路 latch+PipStopAllPanels(\"pip_set_enabled(off)\" 0xae596)）\\n// ——napi 17037 同源（含 on 路同步清 dismissed 0x852f4）。\\nextern \"C\" void pip_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    if (v != 0) {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      g_pipEnabled = true;\\n      g_pipDismissed = false;\\n    } else {\\n      {\\n        std::lock_guard<std::mutex> g(g_pipMutex);\\n        g_pipEnabled = false;\\n      }\\n      g_pipStopLatch = 1;\\n      PipStopAllPanels(\"pip_set_enabled(off)\");\\n    }\\n    return true;\\n  });\\n}\\n// _pip_clear_dismissed@0x83b84：isMainThread 内联形（统一转发承载）；体=\\n// dismissed(0xbc670)=0→PipClearTargetDismissalsForGroup(nil)（0x83b9c-0x83bac\\n// 尾跳——napi 16819 同源）。\\nextern \"C\" void pip_clear_dismissed(void) {\\n  PipRunOnMainSync(^{\\n    g_pipDismissed = false;\\n    PipClearTargetDismissalsForGroup(nil);\\n    return true;\\n  });\\n}\\n// _pip_prepare_synthetic_pointer_down@0x838b4（d0/d1 捕获 @+0x20；isfinite 双验\\n// 0x838cc-0x838ec）；块体 0x83a00=锁内栈复制→running 门→\\n// prepareSyntheticPointerDownAtPoint:{x,y}（0x83ab0）非零即真。\\nextern \"C\" bool pip_prepare_synthetic_pointer_down(double x, double y) {\\n  return PipRunOnMainSync(^{\\n    if (x != x || y != y) return false;  // isfinite 门（NaN 直退）\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      locals = g_pipPanels;\\n    }\\n    for (DroraPipController *ctl : locals) {\\n      if (![ctl isRunningFlag]) continue;\\n      if ([ctl prepareSyntheticPointerDownAtPoint:CGPointMake(x, y)] != 0) return true;\\n    }\\n    return false;\\n  });\\n}\\n}  // extern \"C\" —— [batch19 gu-cabi] pip 域 15 枚止\\n'\nparts = [_render_ghost(IMPL)]\nfor name in NAMES:",
        "    return r[0].upper() + r[1:]\n\nCABI_ZONES = '// ============================================================================\\n// [batch19 gu-cabi] ghost 域 C-ABI T 导出面（31 枚 extern \"C\"，全局作用域——\\n// 匿名 ns 内 extern \"C\" 将降为内链接 t，故置于域尾全局位）。官方 nm 全 T\\n//（0x5ce90-0x62bc0 族；exemption-ledger c-abi 桶 31 枚全列，家族拆分本会话\\n// 双源实测：nm 官方与 tsv 均 31 _ghost_*）。宿主=helper exe 直调面（b1 §六.5\\n// host-model 分歧本批收口）；face1 多 TU 拆分后随 ghost 域迁 ghost_cursor.mm\\n//（官方 TU 归属同构）。函数体=PipRunOnMainSync 转发形（官方 0x83644→0x83650\\n// pip_is_running 全局块尾跳实证为模板；带参=捕获栈块，官方 _pip_start 0x83310\\n// 同族）。node 宿主无调用方（nm 交叉核对）=构造上行为零变；ghost 直体 26 枚\\n// 官方不经主线程门，统一主线程门=helper 宿主语义承载，形态差登记 .md §三。\\n// ============================================================================\\nextern \"C\" {\\n// _ghost_ensure_nsapp@0x5ce90：sharedApplication→setActivationPolicy:1→\\n// finishLaunching→EnsureAppKitPump（官方异常路径 0x5cee8-0x8cef8 省略——死路面）。\\nextern \"C\" void ghost_ensure_nsapp(void) {\\n  PipRunOnMainSync(^{\\n    @autoreleasepool {\\n      NSApplication *app = [NSApplication sharedApplication];\\n      [app setActivationPolicy:NSApplicationActivationPolicyAccessory];\\n      [app finishLaunching];\\n      EnsureAppKitPump();\\n    }\\n    return true;\\n  });\\n}\\n// 官方 +0xc 泵引用计数面（数据符号不入 canon t/T 口径）。\\nstatic int32_t g_ghostAppKitPumpUsers = 0;\\n// _ghost_appkit_pump_acquire@0x5d058：EnsureAppKitPump→计数++（官方首次\\n// pthread/条件变量初始化 0x5d094-0x5d0b8 省略——泵等待域 [I]，死路面）。\\nextern \"C\" void ghost_appkit_pump_acquire(void) {\\n  PipRunOnMainSync(^{\\n    EnsureAppKitPump();\\n    g_ghostAppKitPumpUsers += 1;\\n    return true;\\n  });\\n}\\n// _ghost_appkit_pump_release@0x5d124：计数--（下溢守卫 b.lt）→官方组淡出阈值\\n// 扫描（0x5d15c-0x5d204 [+0x140]×[+0x148] vs 0.93…）省略 [I]；归零停泵。\\nextern \"C\" void ghost_appkit_pump_release(void) {\\n  PipRunOnMainSync(^{\\n    if (g_ghostAppKitPumpUsers > 0) g_ghostAppKitPumpUsers -= 1;\\n    if (g_ghostAppKitPumpUsers == 0) GhostStopPumpTimer();\\n    return true;\\n  });\\n}\\n// _ghost_cursor_enabled@0x5d2a8：官方=GhostCursorOverlayEnabled 尾跳（bool(void)）。\\nextern \"C\" bool ghost_cursor_enabled(void) {\\n  return PipRunOnMainSync(^{ return GhostCursorOverlayEnabledForQueue(); });\\n}\\n// _ghost_cursor_set_enabled@0x5d5c0：cmp/cset 直存（int 位面→bool）。\\nextern \"C\" void ghost_cursor_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostEnabled = (v != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_set_capture@0x5d5d4：存位+屏幕窗遍历 setSharingType:\\n//（0x5d608-0x5d61c 循环实录；本仓同形先例=EnsureGhostInit 建窗 17711）。\\nextern \"C\" void ghost_cursor_set_capture(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostCapture = (v != 0);\\n    for (const GhostScreenWindow &sw : g_ghostScreens)\\n      [sw.win setSharingType:(v != 0 ? NSWindowSharingReadOnly : NSWindowSharingNone)];\\n    return true;\\n  });\\n}\\n// _ghost_cursor_set_multi_session_enabled@0x5d630：直存 0xbd0d00（=本仓\\n// g_ghostMultiCursor——_ghost_cursor_multi_session_enabled@0x5d644 同槽读实证）。\\nextern \"C\" void ghost_cursor_set_multi_session_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostMultiCursor = (v != 0);\\n    return true;\\n  });\\n}\\nextern \"C\" bool ghost_cursor_multi_session_enabled(void) {\\n  return PipRunOnMainSync(^{ return g_ghostMultiCursor; });\\n}\\n// _ghost_cursor_set_request_session@0x5d650：NULL→\"\" 字面量后 assign 尾跳\\n//（0x2b6f8 空串槽）。\\nextern \"C\" void ghost_cursor_set_request_session(const char *s) {\\n  PipRunOnMainSync(^{\\n    g_ghostRequestSession.assign(s != nullptr ? s : \"\");\\n    return true;\\n  });\\n}\\n// _ghost_cursor_request_session@0x5d66c：全局串 SSO/长串 cstr 直读\\n//（PipRunOnMainSync 返回位面=bool 不承载 cstr——官方亦直读形）。\\nextern \"C\" const char *ghost_cursor_request_session(void) {\\n  return g_ghostRequestSession.c_str();\\n}\\n// _ghost_cursor_is_ready@0x605ac：组表非空 cset（begin!=end）。\\nextern \"C\" bool ghost_cursor_is_ready(void) {\\n  return PipRunOnMainSync(^{ return !g_ghostGroups.empty(); });\\n}\\n// _ghost_cursor_window_id@0x605c4：空表→0；front 组 +0x4c。本仓承载=\\n// GhostScreenWindow.windowNumber（+0x4c 同位注，17548 行）——组→窗归属面 [I]。\\nextern \"C\" uint32_t ghost_cursor_window_id(void) {\\n  if (g_ghostScreens.empty()) return 0;\\n  return (uint32_t)g_ghostScreens[0].windowNumber;\\n}\\n// _ghost_cursor_get_position@0x605e8：双出参非空门（0x605f0/0x605f4 cbz）→\\n// enabled→组→[+0x48] screenIdx 非负（tbnz#31）→[+0x50] hasPos（官方组偏移面\\n// 与本仓 motion.hasPos 同位）→位置写出→true。\\nextern \"C\" bool ghost_cursor_get_position(double *outX, double *outY) {\\n  return PipRunOnMainSync(^{\\n    if (outX == nullptr || outY == nullptr) return false;\\n    if (!GhostCursorOverlayEnabledForQueue()) return false;\\n    GhostGroup *g = GroupForRequest();\\n    if (g == nullptr || g->screenIdx < 0 || !g->motion.hasPos) return false;\\n    *outX = g->motion.pos.x;\\n    *outY = g->motion.pos.y;\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to@0x606c4：官方直体（enabled 门→GroupForRequest→\\n// {flags=1,0,0}→BeginTrackedFeedback false）——本仓 GhostCursorMoveTo 同链\\n//（18832，[S] 18827 注）。\\nextern \"C\" void ghost_cursor_move_to(double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveTo(x, y);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_target@0x60a34：w0=kind/w1=j/w2=trusted/d0=x/d1=y\\n//（0x60a70-0x60a98 打包实录：kind<1→flags=1 清零族；j<0→0 csel；trusted&&j!=0\\n// →flags=3——GhostPackTarget 同式）；j 负值钳位承载于本包装。\\nextern \"C\" void ghost_cursor_move_to_target(int32_t kind, int32_t j_, int32_t trusted,\\n                                             double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveToTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_current_target@0x60ac8：组内 target（+0x154 flags==0\\n// cbz→{1,0,0} 缺省，0x60b10-0x60b18）。\\nextern \"C\" void ghost_cursor_move_to_current_target(double x, double y) {\\n  PipRunOnMainSync(^{\\n    if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = GroupForRequest();\\n    if (g == nullptr) return true;\\n    GhostTarget t = (g->target.flags == 0) ? GhostTarget{1, 0, 0} : g->target;\\n    BeginTrackedFeedback(*g, x, y, t, false);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_click_ripple@0x60b40：move 同链尾参 true（涟漪）。\\nextern \"C\" void ghost_cursor_click_ripple(double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRipple(x, y);\\n    return true;\\n  });\\n}\\nextern \"C\" void ghost_cursor_click_ripple_target(int32_t kind, int32_t j_,\\n                                                  int32_t trusted, double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRippleTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != 0);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to_target_session@0x60c2c：GroupForExplicitSession\\n//（NULL 早退 0x60c6c）——18865 [S] 同链。\\nextern \"C\" void ghost_cursor_move_to_target_session(int32_t kind, int32_t j_,\\n                                                     int32_t trusted, double x, double y,\\n                                                     const char *session) {\\n  PipRunOnMainSync(^{\\n    GhostCursorMoveToTargetSession(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_),\\n                                   trusted != 0, session);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_click_ripple_target_session@0x6116c：同上涟漪形。\\nextern \"C\" void ghost_cursor_click_ripple_target_session(int32_t kind, int32_t j_,\\n                                                          int32_t trusted, double x,\\n                                                          double y, const char *session) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRippleTargetSession(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_),\\n                                        trusted != 0, session);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action@0x61208：x1=x2=0 尾跳 impl（无会话形）。\\nextern \"C\" void ghost_cursor_begin_action(int32_t kind) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, nullptr, nullptr);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session@0x61214：x2=0 尾跳 impl。\\nextern \"C\" void ghost_cursor_begin_action_session(int32_t kind, const char *session) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, nullptr);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session3@0x61654：三参纯尾跳 impl。\\nextern \"C\" void ghost_cursor_begin_action_session3(int32_t kind, const char *session,\\n                                                    const char *title) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session_impl@0x5d688：官方 w0=kind(int)/x1=session/\\n// x2=title（19226 [S] 注）；本仓宿主 double 位面=md §G 既有登记，int→double\\n// 无损转换承载。\\nextern \"C\" void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session,\\n                                                        const char *title) {\\n  PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_end_action@0x61658：x0=0 尾跳→官方 impl cbz x0 即退=无会话 no-op。\\nextern \"C\" void ghost_cursor_end_action(void) { (void)0; }\\n// _ghost_cursor_end_action_session@0x61660：墓碑组（napi GhostEndAction 19333\\n// 字符串分支同源；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_end_action_session(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string s(session);\\n    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {\\n      EnsureGhostInit();\\n      GhostGroup &g = GhostGroupsGet(s);\\n      g.multi = true; g.shown = false;\\n      g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;\\n      g.pendingRipple = false; g.placed = false;\\n      g.screenIdx = -1; g.badgeText = \"\"; g.fillHex = SessionFillForId(s.c_str());\\n      BuildGroupLayers(g);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_update_badge@0x6121c：x0=session（cbz+SSO 空门）→multiSession 位\\n//（0xbd0d00）→组找→badge 更新（SanitizeBadgeText→RebuildGroupBadge→\\n// UpdateGroupLayout——begin impl 19274-19280 同链）。\\nextern \"C\" void ghost_cursor_update_badge(const char *session, const char *title) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr || *session == \\'\\\\0\\' || !g_ghostMultiCursor) return true;\\n    GhostGroup *g = FindGroup(std::string(session));\\n    if (g == nullptr) return true;\\n    std::string t = SanitizeBadgeText(title != nullptr ? title : \"\");\\n    if (t != g->badgeText) {\\n      g->badgeText = t;\\n      RebuildGroupBadge(*g);\\n      UpdateGroupLayout(*g);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_session_turn_ended@0x5fe24：组隐藏（HideGroup(false) 不 orderOut\\n// 全窗——napi GhostSessionTurnEnd 19515 同源；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_session_turn_ended(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    auto it = g_ghostGroups.find(std::string(session));\\n    if (it != g_ghostGroups.end()) {\\n      it->second.shown = false;\\n      it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;\\n      HideGroup(it->second, false);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_remove_session@0x60054：deny 名单 push+组移除（napi\\n// GhostRemoveSession 19499 同源——0x601ec-0x60218 [S]；官方 cbz x0 早退）。\\nextern \"C\" void ghost_cursor_remove_session(const char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string s(session);\\n    if (s != \"default\") {\\n      bool listed = false;\\n      for (const std::string &d : g_ghostRemovedSessions)\\n        if (d == s) { listed = true; break; }\\n      if (!listed) g_ghostRemovedSessions.push_back(s);\\n      g_ghostGroups.erase(s);\\n    }\\n    return true;\\n  });\\n}\\n// _ghost_cursor_hide@0x62a5c：请求组单组隐藏（enabled 门→GroupForRequest→\\n// HideGroup(true)——napi ghostHide=全组面，官方 C-ABI=请求组面，两面并存）。\\nextern \"C\" void ghost_cursor_hide(void) {\\n  PipRunOnMainSync(^{\\n    if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = GroupForRequest();\\n    if (g != nullptr) HideGroup(*g, true);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_show_focus_rect@0x61c28：4 double（d0-d3=x,y,w,h；isfinite 四验\\n// 0x61c74+）——napi GhostShowFocusRect 19363 同体（env 位换官方无参\\n// StartAppKitPumpTimer()@0x61e68 形——18468 used 先例在位）。\\nextern \"C\" void ghost_cursor_show_focus_rect(double fx, double fy, double fw, double fh) {\\n  PipRunOnMainSync(^{\\n    if (fx != fx || fy != fy || fw != fw || fh != fh) return true;  // isfinite 门（NaN 直退）\\n    if (!g_ghostScreens.empty()) {\\n      double cx = fx + fw * 0.5, cy = fy + fh * 0.5;\\n      int sidx = GhostScreenIndexForPoint(cx, cy);\\n      if (sidx < 0) sidx = 0;\\n      if ((size_t)sidx < g_ghostScreens.size()) {\\n        const GhostScreenWindow &sw = g_ghostScreens[(size_t)sidx];\\n        StartAppKitPumpTimer();\\n        @autoreleasepool {\\n          NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:0.95];\\n          const std::string req = ResolveKey();\\n          auto git = g_ghostGroups.find(req);\\n          if (git != g_ghostGroups.end() && git->second.multi)\\n            stroke = GroupStrokeColor(git->second, 0.95);\\n          double hw = fw * 0.5, hh = fh * 0.5;\\n          CGMutablePathRef p = CGPathCreateMutable();\\n          CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);\\n          CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);\\n          CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh + 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, hw, hh - 2);\\n          CGPathAddArcToPoint(p, nullptr, hw, hh, hw - 2, hh, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);\\n          CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw, -hh + 2);\\n          CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);\\n          CGPathCloseSubpath(p);\\n          CAShapeLayer *shape = [CAShapeLayer layer];\\n          [shape setPath:p];\\n          CGPathRelease(p);\\n          [shape setStrokeColor:[stroke CGColor]];\\n          [shape setFillColor:[[NSColor clearColor] CGColor]];\\n          [shape setLineWidth:1.5];\\n          double primaryH = PrimaryScreenFrame().size.height;\\n          NSRect wf = [sw.win frame];\\n          [shape setPosition:CGPointMake(fx - wf.origin.x + hw,\\n                                         primaryH - fy - wf.origin.y - hh)];\\n          [shape setOpacity:0.0];\\n          CALayer *parent = nil;\\n          if (git != g_ghostGroups.end())\\n            parent = GroupFxLayer(git->second, sidx);\\n          if (parent == nil) parent = [sw.view layer];\\n          if (parent != nil) [parent addSublayer:shape];\\n          g_ghostRipples += 1;\\n          CABasicAnimation *fade =\\n              [CABasicAnimation animationWithKeyPath:@\"opacity\"];\\n          fade.fromValue = @1;\\n          fade.toValue = @0.0;\\n          fade.duration = 0.6;\\n          fade.removedOnCompletion = YES;\\n          [shape addAnimation:fade forKey:@\"focusFade\"];\\n          dispatch_after(\\n              dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),\\n              dispatch_get_main_queue(), ^{\\n                [shape removeFromSuperlayer];\\n                if (g_ghostRipples > 0) g_ghostRipples -= 1;\\n              });\\n        }\\n      }\\n    }\\n    return true;\\n  });\\n}\\n}  // extern \"C\" —— [batch19 gu-cabi] ghost 域 31 枚止\\n\\n// ============================================================================\\n// [batch19 gu-cabi] pip 域 C-ABI T 导出面（15 枚 extern \"C\"，全局作用域）+\\n// λ-nohost 宿主收口 2 枚。官方 15 枚全 T（0x83310-0x852e0 族；tsv c-abi 桶\\n// 15 _pip_* 全列）；face1 拆分后随 pip 域迁 pip_window.mm（官方 TU 归属同构）。\\n// 函数体=PipRunOnMainSync 转发形：三零参 bool getter（is_running 0x83644/\\n// is_interaction_ready 0x837e8/is_dismissed 0x83b6c）=官方全局块尾跳原形；\\n// 带参=捕获栈块（官方 _pip_start 0x83310 同族）；stack_count=直读形\\n// （PipRunOnMainSync bool 位面不承载 size_t，官方 0x8446c 亦直体）。内层逐面板\\n// PipRunOnMainSync 折叠为外层单块直调（主线程已保证——官方单块同构，块体\\n// 0x8421c/0x849e0/0x84de0 族）。\\n// ============================================================================\\nextern \"C\" {\\n// _pip_is_running@0x83644：官方全局块尾跳（adrp/add+b __ZL16PipRunOnMainSync…\\n// 三指令——b1 §六.5 实证模板）；块体 0x8373c=锁内栈遍历（PipIsRunningState 同面）。\\nextern \"C\" bool pip_is_running(void) {\\n  return PipRunOnMainSync(^{ return PipIsRunningState(); });\\n}\\n// _pip_is_interaction_ready@0x837e8：同形；块体 0x837f4=锁内遍历任一 ready。\\nextern \"C\" bool pip_is_interaction_ready(void) {\\n  return PipRunOnMainSync(^{\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      locals = g_pipPanels;\\n    }\\n    for (DroraPipController *ctl : locals)\\n      if ([ctl isInteractionReady]) return true;\\n    return false;\\n  });\\n}\\n// _pip_is_dismissed@0x83b6c：同形；块体 0x83b78=0xbc670 字节直读。\\nextern \"C\" bool pip_is_dismissed(void) {\\n  return PipRunOnMainSync(^{\\n    std::lock_guard<std::mutex> g(g_pipMutex);\\n    return g_pipDismissed;\\n  });\\n}\\n// _pip_start@0x83310：官方 PipRunOnMainSync 栈块形（stp w0,w1,[sp,#0x20]+str w2\\n// 捕获布局）；块体 0x90738：enabled(0xbc671)/dismissed(0xbc670)/测试位(0xbc672)\\n// 三门→wid(+0x20) 非零→PipIsTargetDismissed→停替面=本仓 PipStartPanel legacy\\n// 同链（napi PipStart 16598 同源；w1/w2=width/height 映射 [I]——helperMain\\n// startComposite 参数序旁证）。返回 bool。\\nextern \"C\" bool pip_start(uint32_t windowId, int32_t width, int32_t height) {\\n  return PipRunOnMainSync(^{\\n    return PipStartPanel(windowId, windowId, 0, \"\", width, height, \"\", false);\\n  });\\n}\\n// _pip_stop@0x83364：官方 isMainThread 内联形（0x8336c-0x83398 直路+dispatch_sync\\n// 0x94674 支路）——本仓统一 PipRunOnMainSync 转发承载；体=stop latch 置位+\\n// PipStopAllPanels(\"pip_stop\" 0xae516)（napi PipStop 16714 同源）。\\nextern \"C\" void pip_stop(void) {\\n  PipRunOnMainSync(^{\\n    g_pipStopLatch = 1;\\n    PipStopAllPanels(\"pip_stop\");\\n    return true;\\n  });\\n}\\n// _pip_stop_target@0x84118（w0=wid/w1=pid/x2=bundle 串——0x8412c-0x84150 寄存器\\n// 实录；块体 0x8421c=a2-pip-batch10 [E] 逐条：锁内复制栈→三窗位任一命中→\\n// pid 门→bundle 忽略大小写门→latch+stop+PipStackRemove 截尾+日志 0xae52b）。\\nextern \"C\" void pip_stop_target(uint32_t wid, int32_t pid, const char *bundleC) {\\n  PipRunOnMainSync(^{\\n    std::string bundle = bundleC != nullptr ? bundleC : \"\";\\n    std::vector<DroraPipController *> victims;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels) {\\n        if (![ctl isRunningFlag]) continue;\\n        bool widHit = false;\\n        if (wid != 0) {\\n          widHit = [ctl windowId] == wid || [ctl presentationWindowId] == wid ||\\n                   [ctl actualWindowId] == wid;\\n        }\\n        if (!widHit) continue;\\n        if (pid >= 1 && [ctl expectedPid] != pid) continue;\\n        if (!bundle.empty() &&\\n            !caseInsensitiveEqual(bundle, std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: \"\")))\\n          continue;\\n        victims.push_back(ctl);\\n      }\\n      for (DroraPipController *victim : victims) PipStackRemoveUnlockedKeepPublished(victim);\\n    }\\n    if (!victims.empty()) g_pipStopLatch = 1;\\n    for (DroraPipController *victim : victims) {\\n      [victim stopOnUI];  // 主线程已由外层门保证（官方单块同构）\\n    }\\n    if (!victims.empty())\\n      PipLog(\"pip_stop_target wid=%u pid=%d stopped=%d\", wid, pid, (int)victims.size());\\n    return true;\\n  });\\n}\\n// _pip_stack_count@0x8446c：直读形（官方 __ZL13 PipStackCount()@0x844b4 同名\\n// 本仓 16103 在位——xuming-batch13）。\\nextern \"C\" size_t pip_stack_count(void) { return PipStackCount(); }\\n// _pip_set_active_group@0x844fc（x0=group 串，cbz+SSO 空门 0x84510-0x8451c；\\n// 块体 0x84600=活动组写+组面板提升 setGroupHidden:NO）——napi 17002 同源。\\nextern \"C\" void pip_set_active_group(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr) return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      g_pipActiveGroup = group;\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) {\\n      PipStackPushFront(ctl);\\n      [ctl setGroupHidden:NO];\\n    }\\n    return true;\\n  });\\n}\\n// _pip_begin_turn@0x847f0（x0=group；块体 0x849e0=PipClearTargetDismissalsForGroup\\n// +组恢复+解冻）——napi 16767 同源。\\nextern \"C\" void pip_begin_turn(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    PipClearTargetDismissalsForGroup([NSString stringWithUTF8String:group.c_str()]);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) [ctl setGroupHidden:NO];\\n    for (DroraPipController *ctl : locals) [ctl unfreezeCapture];\\n    return true;\\n  });\\n}\\n// _pip_task_completed@0x84abc（x0=group/w1=success——0x84ad0/0x84ae0 寄存器\\n// 实录；块体 0x84bc0=✓/✗ 徽章）——napi 16791 同源。\\nextern \"C\" void pip_task_completed(const char *groupC, int32_t success) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals)\\n      [ctl showTaskCompletionBadge:(success != 0 ? YES : NO)];\\n    return true;\\n  });\\n}\\n// _pip_freeze_group@0x84de0（x0=group；块体 0x84edc=setGroupHidden:YES 栈位\\n// 保留）——napi 16985 同源。\\nextern \"C\" void pip_freeze_group(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: \"\")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) [ctl setGroupHidden:YES];\\n    return true;\\n  });\\n}\\n// _pip_get_lead_target@0x85098：四出参门（x0/x1/x2/cap 全零退——0x850b4-0x850cc\\n// 逐寄存器 cbz）→锁内 front retain→running 门（0x8512c）→actualWindowId==0 回\\n// windowId（0x8513c-0x85158）→*x0=wid/0x8515c、*x1=pid/0x85168→snprintf\\n// bundle(x2,cap,\"%s\")/0x851a4→true（w21=1）。返回 bool。\\nextern \"C\" bool pip_get_lead_target(uint32_t *outWindowId, int32_t *outPid,\\n                                     char *outBundle, size_t bundleCap) {\\n  return PipRunOnMainSync(^{\\n    if (outWindowId == nullptr || outPid == nullptr || outBundle == nullptr || bundleCap == 0)\\n      return false;\\n    DroraPipController *lead = nullptr;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      if (!g_pipPanels.empty()) lead = g_pipPanels.front();\\n    }\\n    if (lead == nullptr) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return false;\\n    }\\n    if (![lead isRunningFlag]) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return false;\\n    }\\n    uint32_t wid = [lead actualWindowId];\\n    if (wid == 0) wid = [lead windowId];\\n    *outWindowId = wid;\\n    *outPid = [lead expectedPid];\\n    snprintf(outBundle, bundleCap, \"%s\",\\n             [[lead expectedBundleIdOfPanel] UTF8String] ?: \"\");\\n    return true;\\n  });\\n}\\n// _pip_set_enabled@0x85224（w0 捕获 @+0x28；isMainThread 内联形——统一转发承载；\\n// 块体=enabled 写+off 路 latch+PipStopAllPanels(\"pip_set_enabled(off)\" 0xae596)）\\n// ——napi 17037 同源（含 on 路同步清 dismissed 0x852f4）。\\nextern \"C\" void pip_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    if (v != 0) {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      g_pipEnabled = true;\\n      g_pipDismissed = false;\\n    } else {\\n      {\\n        std::lock_guard<std::mutex> g(g_pipMutex);\\n        g_pipEnabled = false;\\n      }\\n      g_pipStopLatch = 1;\\n      PipStopAllPanels(\"pip_set_enabled(off)\");\\n    }\\n    return true;\\n  });\\n}\\n// _pip_clear_dismissed@0x83b84：isMainThread 内联形（统一转发承载）；体=\\n// dismissed(0xbc670)=0→PipClearTargetDismissalsForGroup(nil)（0x83b9c-0x83bac\\n// 尾跳——napi 16819 同源）。\\nextern \"C\" void pip_clear_dismissed(void) {\\n  PipRunOnMainSync(^{\\n    g_pipDismissed = false;\\n    PipClearTargetDismissalsForGroup(nil);\\n    return true;\\n  });\\n}\\n// _pip_prepare_synthetic_pointer_down@0x838b4（d0/d1 捕获 @+0x20；isfinite 双验\\n// 0x838cc-0x838ec）；块体 0x83a00=锁内栈复制→running 门→\\n// prepareSyntheticPointerDownAtPoint:{x,y}（0x83ab0）非零即真。\\nextern \"C\" bool pip_prepare_synthetic_pointer_down(double x, double y) {\\n  return PipRunOnMainSync(^{\\n    if (x != x || y != y) return false;  // isfinite 门（NaN 直退）\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      locals = g_pipPanels;\\n    }\\n    for (DroraPipController *ctl : locals) {\\n      if (![ctl isRunningFlag]) continue;\\n      if ([ctl prepareSyntheticPointerDownAtPoint:CGPointMake(x, y)] != 0) return true;\\n    }\\n    return false;\\n  });\\n}\\n}  // extern \"C\" —— [batch19 gu-cabi] pip 域 15 枚止\\n'\nparts = [_render_ghost(IMPL)]\nfor name in NAMES:",
    ),
]


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    args = [a for a in argv if a != "--check"]
    if len(args) > 2:
        print(__doc__)
        return 2
    script_dir = __file__.rsplit("/", 1)[0]
    gen = args[0] if len(args) >= 1 else script_dir + "/../generate-mac-rebuilt.py"
    gyp = args[1] if len(args) >= 2 else script_dir + "/../binding.gyp"
    paths = {"gen": gen, "gyp": gyp}
    texts = {}
    for key, p in paths.items():
        try:
            texts[key] = open(p, encoding="utf-8").read()
        except OSError as e:
            print(f"ANCHOR-FAIL: 目标不可读 {p}: {e}")
            return 2

    applied = (texts["gen"].count("[shouwei20") >= SENTINEL_MIN
               and texts["gyp"].count('"-fobjc-arc"') >= 3)
    if applied:
        print("已应用（shouwei20-batch20 ARC 迁移标记：gen [shouwei20×%d + gyp -fobjc-arc×%d）"
              % (texts["gen"].count("[shouwei20"), texts["gyp"].count('"-fobjc-arc"')))
        return 0 if check_only else 3

    fail = False
    for key, anchor, old, _new in OPS:
        cnt = texts[key].count(old)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {anchor} (count={cnt}, 期望 1) @ {paths[key]}")
            fail = True
    if fail:
        return 2
    if check_only:
        print("CHECK OK: %d 锚全部在位唯一（generate-mac-rebuilt.py×%d + binding.gyp×1）"
              % (len(OPS), len(OPS) - 1))
        return 0

    for key, anchor, old, new in OPS:
        texts[key] = texts[key].replace(old, new, 1)
    import json as _json
    _json.loads(texts["gyp"])  # binding.gyp 仍为合法 JSON
    for key, p in paths.items():
        with open(p, "w", encoding="utf-8", newline="") as f:
            f.write(texts[key])
    print("OK: %d ops applied -> %s + %s（binding.gyp JSON 合法性已验）" % (len(OPS), gen, gyp))
    print("后续：python3 generate-mac-rebuilt.py 重生成 7 TU + node-gyp 重建 + 136 导出门")
    return 0


SENTINEL_MIN = 16

if __name__ == "__main__":
    sys.exit(main())
