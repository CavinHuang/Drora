#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PiP 方法收零域补丁（批次 pip-methods-final · 2026-11-21）。

域范围（ask ①②③④）：
  ① nm 方法差集 3 → 0：DroraPipController 补官方无参 init（0x731a8）/
     showTaskCompletionBadge（0x75b0c）/ moveInteractionTestPanelToPoint:（0x7bd64）；
     自建带参变体（showTaskCompletionBadge:/initWithWindowId:…）保留。
  ② LIVE_NATIVE 8 钩子由 misc-review 恒值桩换真链（键集 152=152 不变）：
     pipGetWindowBounds/pipSetLiveLegacyCaptureDelay/pipGetLiveLegacyCaptureDiagnostics/
     pipGetStackTargets/pipSampleInteractionOwnershipAtPoint/pipVerifyInitialHitSurface/
     pipEvaluateDoubleClickActivation/pipMoveInteractionTestPanelToPoint。
  ③ PipStartLegacy 写点 0x90878/0x908e4（测试会话字节 0xbc672 置位/段尾清零）+
     pipStartInteractionTestPanel 门极性勘正（0x88760 tbz：位==0 放行）。
  ④ CaptureWindowImageViaSC（官方 0x3e5a4）落地 → DroraOneShotStreamOutput 获得创建
     路径（死代码面激活）；Mac_captureWindowImage 接惰性 dlsym CGWindowListCreateImage
     主路径 + SC 回退（官方 0x14d80-0x15060 形态）。

用法：python3 pip-methods-final.py [生成器路径]（默认同目录 ../generate-mac-rebuilt.py）。
锚失败 → 非零退出并打印失败锚名。不改真生成器由调用方以副本演练保证。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))
TARGET = sys.argv[1] if len(sys.argv) > 1 else DEFAULT

EDITS = []  # (锚名, 旧文本, 新文本)


def edit(name, old, new):
    EDITS.append((name, old, new))


# ---------------------------------------------------------------- E1 SC 桩扩展
edit(
    "E1-scstreamconfig-stub",
    """@interface DroraSCStubSCStreamConfiguration : NSObject
- (void)setWidth:(int)w;""",
    """@interface DroraSCStubSCStreamConfiguration : NSObject
// [批次 pip-methods-final] CaptureWindowImageViaSC 增选子（[S] 0x3f8e8
// setIgnoreShadowsSingleWindow:YES / 0x3f9d4 setPixelFormat:'ARGB'=0x42475241）
- (void)setIgnoreShadowsSingleWindow:(BOOL)s;
- (void)setPixelFormat:(int)fourcc;
- (void)setWidth:(int)w;""",
)

edit(
    "E1-scfilter-contentrect",
    """@interface DroraSCStubSCContentFilter : NSObject
- (instancetype)initWithDesktopIndependentWindow:(id)window;
@end""",
    """@interface DroraSCStubSCContentFilter : NSObject
- (instancetype)initWithDesktopIndependentWindow:(id)window;
- (CGRect)contentRect;  // [S] CaptureWindowImageViaSC 0x3f8f4 [filter contentRect]
@end""",
)

edit(
    "E1-scstream-stub",
    """@implementation DroraSCStubSCScreenshotManager
- (void)captureImageWithFilter:(id)filter configuration:(id)cfg
             completionHandler:(void (^)(CGImageRef, NSError *))h {
  (void)filter; (void)cfg; (void)h;
}
@end""",
    """@implementation DroraSCStubSCScreenshotManager
- (void)captureImageWithFilter:(id)filter configuration:(id)cfg
             completionHandler:(void (^)(CGImageRef, NSError *))h {
  (void)filter; (void)cfg; (void)h;
}
@end
// [批次 pip-methods-final] SCStream 桩（[S] CaptureWindowImageViaSC 0x3f9fc class ref：
// initWithFilter:configuration:delegate: 0x3fa14 / addStreamOutput:type:
// sampleHandlerQueue:error: 0x3fb44 / startCaptureWithCompletionHandler: 0x3fc38——
// stopCapture 同族 [I]；仅声明选择子签名，运行时对 SCK 真类分发）
@interface DroraSCStubSCStream : NSObject
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
- (void)stopCapture;
@end
@implementation DroraSCStubSCStream
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate {
  (void)filter; (void)cfg; (void)delegate; return nil;
}
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error {
  (void)output; (void)type; (void)queue; (void)error; return NO;
}
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *))handler { (void)handler; }
- (void)stopCapture {}
@end""",
)

# ------------------------------------------------- E2 队列 ivar + dealloc 释放
edit(
    "E2-ivar-queues",
    """  dispatch_queue_t _probeQueue;                   // [E] +0xf0：probe 250ms 重探与 tap 泵队列""",
    """  dispatch_queue_t _probeQueue;                   // [E] +0xf0：probe 250ms 重探与 tap 泵队列
  // [批次 pip-methods-final] 官方 init（0x731a8）急建三串行队列（[S] 0x73264/0x73290/
  // 0x732b0 字面量；槽 +0xd8/+0xe8/+0xf0）。[I] 本仓运行链走 pip-controller-runtime 的
  // 惰性 pip-monitor 队列族，此三队列无消费方——为官方 init 形态完整件保留。
  dispatch_queue_t _pipFramesQueue;          // [S] "dev.zcode.cua-helper.pip-frames"（+0xd8）
  dispatch_queue_t _pipInputQueue;           // [S] "dev.zcode.cua-helper.pip-input"（+0xe8）
  dispatch_queue_t _pipInputOwnershipQueue;  // [S] "dev.zcode.cua-helper.pip-input-ownership"（+0xf0）""",
)

edit(
    "E2-dealloc-queues",
    """  if (_probeQueue != nullptr) { dispatch_release(_probeQueue); _probeQueue = nullptr; }""",
    """  if (_probeQueue != nullptr) { dispatch_release(_probeQueue); _probeQueue = nullptr; }
  // [批次 pip-methods-final] init 急建三队列释放（官方 ARC 随件；MRR 手动）
  if (_pipFramesQueue != nullptr) { dispatch_release(_pipFramesQueue); _pipFramesQueue = nullptr; }
  if (_pipInputQueue != nullptr) { dispatch_release(_pipInputQueue); _pipInputQueue = nullptr; }
  if (_pipInputOwnershipQueue != nullptr) {
    dispatch_release(_pipInputOwnershipQueue); _pipInputOwnershipQueue = nullptr;
  }""",
)

# ------------------------------------------------------------- E3 方法声明面
edit(
    "E3-decl-methods",
    """- (void)showTaskCompletionBadge:(BOOL)success;""",
    """- (void)showTaskCompletionBadge:(BOOL)success;
- (void)showTaskCompletionBadge;  // [S] 官方无参形态（0x75b0c；带参自建变体保留）
- (BOOL)moveInteractionTestPanelToPoint:(NSPoint)pt;  // [S] 0x7bd64""",
)

# --------------------------------------------------- E4 三方法实现（收零主体）
edit(
    "E4-impl-methods",
    """  [self freezeCapture];  // [S] badge 与 capture frozen 官方配对
}""",
    """  [self freezeCapture];  // [S] badge 与 capture frozen 官方配对
}
// ===== [批次 pip-methods-final] 方法差集收零三件（官方 0x731a8/0x75b0c/0x7bd64）=====
// [S][E] init（0x731a8，官方唯一指定构造器）：super init → 全 ivar 清零
// （+0x10..+0xb78 逐槽 str/stp/strb 族 + CGPointZero/CGSizeZero/CGRectZero 字面量
// 0x73310-0x73330）→ 急建三串行队列（0x7326c/0x73298/0x732b8）。调用点=官方
// PipStartLegacy 0x908ac 与 PipStartInteractionTestPanel 0x887a4 的 alloc init——
// 身份由 startLegacyWithWindowId:width:height:/startInteractionTestPanelWidth:height:
// 事后置位。本仓承载：经自建 initWithWindowId:…（保留变体）全零入参取得等价零态，
// 再建三队列；官方 init 不含身份置位，二者零态一致。
- (instancetype)init {
  self = [self initWithWindowId:0 actualWindowId:0 expectedPid:0 expectedBundleId:nil
                       groupKey:nil];
  if (self != nil) {
    _pipFramesQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-frames", nullptr);
    _pipInputQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-input", nullptr);
    _pipInputOwnershipQueue =
        dispatch_queue_create("dev.zcode.cua-helper.pip-input-ownership", nullptr);
  }
  return self;
}
// [S][E] showTaskCompletionBadge（无参 0x75b0c；带参自建变体保留在上）：主线程
// NSAssert（0x75b64 NSAssertionHandler currentHandler + handleFailureInFunction:，
// 函数名字符串 "-[ZcPipController showTaskCompletionBadge]" 0xacfc7、行号 0x8c4=2244
// ——沿用本仓代中止日志 [I]）→ 已有徽章（+0xb78 非空）→ stlrb 1→+0xb51 → return；
// panel==nil（0x75bd4）或 panel.contentView==nil（0x75c24）→ 直返不置位；否则
// stlrb 1→+0xb51 → 徽章=内容视图中心 52×52（0x75c88/0x75c98 边=size*0.5-26、
// 0x75ca0 边长 0x404a000000000000=52.0）→ 替换 +0xb78 → addSubview:positioned:
// NSWindowAbove(1) relativeTo:nil（0x75cf0）→ 尾调 PipLog（0xad01d 逐字）。
// 官方此形态不调 freezeCapture（日志文案"capture frozen"对应 +0xb51 冻结位）。
- (void)showTaskCompletionBadge {
  if (pthread_main_np() != 1) {
    PipLog("PiP completion badge must be added on main");  // [I] 官方 NSAssert 代中止
    return;
  }
  if (_completionBadge != nil) {        // [E] 0x75b38 +0xb78
    _captureHidden.store(1);            // [E] 0x75b40 stlrb 1→+0xb51（官方同槽双语义）
    _taskCompleted = YES;               // [I] 本仓 +0xb51 映射 _captureHidden，双字段并写
    return;
  }
  NSPanel *panel = [self panel];
  if (panel == nil) return;             // [E] 0x75bd4 cbz → 直返（不置位）
  NSView *contentView = [[self panel] contentView];
  if (contentView == nil) return;       // [E] 0x75c24 cbz → 直返
  _captureHidden.store(1);              // [E] 0x75c28 stlrb 1→+0xb51
  _taskCompleted = YES;                 // [I] 同槽并写
  NSRect b = [contentView bounds];      // [E] 0x75c58
  NSRect badgeFrame = NSMakeRect(b.size.width * 0.5 - 26.0, b.size.height * 0.5 - 26.0,
                                 52.0, 52.0);  // [E] 0x75c88-0x75cac
  DroraPipCompletionBadgeView *badge =
      [[DroraPipCompletionBadgeView alloc] initWithFrame:badgeFrame];
  self.completionBadge = badge;         // [E] 0x75cb0 stlr +0xb78（MRR setter 释旧保新）
  [contentView addSubview:badge positioned:NSWindowAbove relativeTo:nil];  // [E] 0x75cf0
  [badge release];
  PipLog("PiP task completed badge shown; capture frozen");  // [S] 0xad01d（官方尾调）
}
// [S][E] moveInteractionTestPanelToPoint:（0x7bd64，返回 BOOL）：主线程 NSAssert
// （0x7c1d8 同族）→ isInteractionReady 门（0x7bdb0）→ panel 非空（0x7bdc8）→
// 全局栈含 self（0x7bdf0 vector 指针扫描，栈外→NO 0x7be54）→ ldapr 获取快照
// gen(+0xf8)/epoch(+0x108)/pwid(+0x110)（0x7be5c-0x7be78，capstone 实测 ldapr/ldaprb，
// 非失效写）→ pwid==0→NO（0x7be88）→ CGWindowListCopyWindowInfo(0x8 IncludingWindow,
// pwid) count==1+kCGWindowBounds→rect（0x7be8c-0x7bed4，任一失败→NO）→ 宽高>0
// （0x7bf38/0x7bf48 fcmp ls）→ panel.screen?:mainScreen → CopyPipVisibleScreenSnapshot
// （空→NO 0x7bfbc）→ 新原点=pt−尺寸*0.5（0x7bfc4-0x7bfd8）→ ClampPipBoundsTo
// VisibleScreens（0x7bfe0）→ stlrb 1→+0x114 → 锁内 +0x600=0、invalidate 预约、样本
// 六字段清、面板新原点=frame 原点+(新发布原点−旧发布原点)（0x7c03c-0x7c058）→
// PipStackSetPublishedBounds(Null,false)（0x7c07c）→ setFrameOrigin:（0x7c09c）→
// 锁内复核 gen/epoch 不变且 +0x104 位在（0x7c0b0-0x7c0d8，失配→stlrb 0→+0x114→NO）
// → 发布面 +0x5e0 族/+0x600=1/memcpy 0x400 快照/+0xa08 标记（0x7c0dc-0x7c10c）→
// PipStackSetPublishedBounds(rect,true)（0x7c130）→ stlrb 0→+0x114（0x7c138）→
// CGRectContainsPoint(新面,pt) 命中才 scheduleProbe（0x7c154-0x7c174；官方 generation
// 槽传 x20=保留 panel 指针——编译器寄存器复用工件，照抄承载保证探针门不中）→
// 恒返回 YES（0x7c15c/0x7c178）。
- (BOOL)moveInteractionTestPanelToPoint:(NSPoint)pt {
  if (pthread_main_np() != 1) {
    PipLog("PiP test panel moves must run on main");  // [I] 官方 NSAssert 代中止
    return NO;
  }
  if (![self isInteractionReady]) return NO;  // [E] 0x7bdb0
  NSPanel *panel = [self panel];
  if (panel == nil) return NO;                // [E] 0x7bdc8
  [panel retain];
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    bool inStack = false;                     // [E] 0x7bdf0：栈内指针扫描
    for (DroraPipController *c : g_pipPanels) {
      if (c == self) { inStack = true; break; }
    }
    if (!inStack) {
      [panel release];
      return NO;                              // [E] 0x7be54 栈外→NO
    }
  }
  uint64_t genSnapshot, epochSnapshot;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> gi(_interactionMutex);
    genSnapshot = _interactionGeneration.load(std::memory_order_acquire);        // [E] ldapr +0xf8
    epochSnapshot = _interactionVisibilityEpoch.load(std::memory_order_acquire); // [E] ldapr +0x108
    pwid = _interactionPanelWindowId.load(std::memory_order_acquire);            // [E] ldapr +0x110
  }
  if (pwid == 0) { [panel release]; return NO; }  // [E] 0x7be88
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                               (CGWindowID)pwid);
  CGRect rect = CGRectNull;
  bool rectOk = false;
  if (list != nullptr) {
    if (CFArrayGetCount(list) == 1) {         // [E] 0x7bea0 count==1
      CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
      CFTypeRef boundsVal = d != nullptr ? CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
      if (boundsVal != nullptr)
        rectOk = CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)boundsVal, &rect) != false;  // [E] 0x7bed0
    }
    CFRelease(list);
  }
  if (!rectOk) { [panel release]; return NO; }  // [E] 0x7bf34
  if (!(rect.size.width > 0.0) || !(rect.size.height > 0.0)) {  // [E] 0x7bf38/0x7bf48
    [panel release];
    return NO;
  }
  NSScreen *screen = [panel screen];
  if (screen == nil) screen = [NSScreen mainScreen];  // [E] 0x7bf78
  PipScreenSnapshot snap;
  if (!PipCopyVisibleScreenSnapshot(screen, &snap)) {  // [E] 0x7bfbc 空→NO
    [panel release];
    return NO;
  }
  double nx = pt.x - rect.size.width * 0.5;   // [E] 0x7bfc4-0x7bfd0
  double ny = pt.y - rect.size.height * 0.5;  // [E] 0x7bfd4-0x7bfd8
  NSRect clamped = ClampPipBoundsToVisibleScreensGlobal(
      NSMakeRect(nx, ny, rect.size.width, rect.size.height));  // [E] 0x7bfe0
  NSRect frame = [panel frame];               // [E] 0x7c008
  _interactionCancelled.store(1);             // [E] 0x7c024 stlrb 1→+0x114（几何更新标记）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _interactionPanelBoundsValid.store(0);    // [E] 0x7c030 +0x600=0
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x7c038
    // 面板新原点 = frame 原点 + (clamp 后发布原点 − 旧发布原点)（[E] 0x7c03c-0x7c058）
    double pubX0 = CGRectGetMinX(_interactionPanelBounds);
    double pubY0 = CGRectGetMinY(_interactionPanelBounds);
    frame.origin.x = frame.origin.x + (clamped.origin.x - pubX0);
    frame.origin.y = frame.origin.y + (clamped.origin.y - pubY0);
    _ownershipSampleHasHit = 0;               // [E] 0x7c048 +0xa48
    _ownershipSamplePoint = CGPointZero;      // [E] 0x7c050 +0xa50
    _ownershipSampleHitWid = 0;               // [E] 0x7c054 +0xa60（含 +0xa64 双字）
    _ownershipSampleGhostWid = 0;             // [E] 0x7c05c +0xa68
    _ownershipSampleTimeNs = 0;               // [E] 0x7c05c +0xa70
    _geometryUpdateActive = 0;                // [E] 0x7c060 strb wzr +0xac0
  }
  PipStackSetPublishedBounds(self, CGRectNull, false);  // [E] 0x7c07c
  [panel setFrameOrigin:frame.origin];        // [E] 0x7c09c
  [panel release];
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionGeneration.load(std::memory_order_acquire) != genSnapshot ||   // [E] 0x7c0b4
        _interactionVisibilityEpoch.load(std::memory_order_acquire) != epochSnapshot ||
        _interactionMonitorActive.load(std::memory_order_acquire) == 0) {          // [E] 0x7c0d4 +0x104
      _interactionCancelled.store(0);         // [E] 0x7c184 stlrb 0→+0x114
      return NO;                              // [E] 0x7c180 失配→NO
    }
    _interactionPanelBounds = clamped;        // [E] 0x7c0dc-0x7c0ec +0x5e0 族
    _interactionPanelBoundsValid.store(1);    // [E] 0x7c0f4 +0x600=1
    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));  // [E] 0x7c100 memcpy 0x400
    _screenSnapshotMarker = snap.marker;      // [E] 0x7c10c +0xa08
  }
  PipStackSetPublishedBounds(self, clamped, true);  // [E] 0x7c130
  _interactionCancelled.store(0);             // [E] 0x7c138 stlrb 0→+0x114
  if (CGRectContainsPoint(clamped, pt))       // [E] 0x7c154
    [self scheduleInteractionOwnershipProbeAtPoint:pt
                                         generation:(uint64_t)(uintptr_t)panel];  // [E] 0x7c174 工件照抄
  return YES;                                 // [E] 0x7c15c/0x7c178 恒 YES
}""",
)

# --------------------------------------------------- E5 LIVE 诊断全局（新）
edit(
    "E5-live-legacy-globals-forward",
    """// 面板启动核心（调用方线程=宿主主线程；[S] PipStartLegacy/""",
    """// [批次 pip-methods-final] 测试会话字节 + LIVE 诊断全局族（前置于 PipStartPanel——
// 官方 0xbc672 为 __DATA 全局，本仓单一定义点在此，test-hooks/LIVE 钩子段引用）
static bool g_pipTestPanelSession = false;  // [E] 官方 0xbc672（测试会话=legacy 启动段
                                           // 重入门：置位 PipStartLegacy 0x90878/段尾清零
                                           // 0x908e4——见 E7；消费方 E6）
// [S] 官方 __DATA 偏移；[E] 全二进制扫描仅两钩子触达——active/Attempts/Completions
// 本 build 无生产方（读出恒 0/false，与官方探针同形），Delay 仅本钩子写入无消费方
static std::atomic<uint8_t> g_pipLiveLegacyActive{0};        // [S] 0xbc678（ldarb &1）
static std::atomic<int32_t> g_pipLiveLegacyDelay{0};         // [S] 0xbc67c（stlr int32 写点 0x88210）
static std::atomic<uint64_t> g_pipLiveLegacyAttempts{0};     // [S] 0xbc6a0
static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8
// 面板启动核心（调用方线程=宿主主线程；[S] PipStartLegacy/""",
)

edit(
    "E5-live-legacy-globals-old-site",
    """static bool g_pipTestPanelSession = false;       // [E] 官方 0xbc672 位（测试会话）""",
    """// [E] 官方 0xbc672 位（测试会话）——定义已前移 PipStartPanel 前（E5 前置件）""",
)

# --------------------------------------- E6 testPanel 门极性勘正 + 自锁存删除
edit(
    "E6-testpanel-gate-comment",
    """// 三门（enabled(0xbc671)==1 / dismissed(0xbc670)==0 / 测试会话位(0xbc672)&1）→""",
    """// 三门（enabled(0xbc671)==1 / dismissed(0xbc670)==0 / 测试会话位(0xbc672)==0——
// 0x88760 tbz 位==0 才放行；批次 pip-methods-final 勘正旧 [I] 读反，官方真面板
// 探针实证 setEnabled→startTestPanel=true+stack 条目（见 batches/pip-methods-final.md））→""",
)

edit(
    "E6-testpanel-gate-fix",
    """    if (!g_pipTestPanelSession) return false; // [E] 0xbc672 bit0（见下 [I]）""",
    """    if (g_pipTestPanelSession) return false;  // [E] 0x88760 tbz：会话位==1（PipStartLegacy
    // 0x90878-0x908e4 启动段内）才拒绝——重入门语义；位==0 放行（旧极性勘正）""",
)

edit(
    "E6-testpanel-latch-remove",
    """      [ctl scheduleInteractionReadinessDeadline];
      g_pipTestPanelSession = true;  // [I] 自锁存；官方另由 PipStartLegacy(0x90878)
                                    // 写（对方域缺口）——落地前 hook 保持门 false
    } else {""",
    """      [ctl scheduleInteractionReadinessDeadline];
      // [E] 官方本块不写会话位（仅 PipStartLegacy 0x90878 写）——旧自锁存删除
    } else {""",
)

# --------------------------------------------- E7 PipStartLegacy 写点（0x90878）
edit(
    "E7-legacy-latch-set",
    """  if (!verified) PipLog("pip_start wid=%u verified=0 replacing=%zu", presentationWid, replacing);  // [S]
  DroraPipController *ctl =""",
    """  if (!verified) PipLog("pip_start wid=%u verified=0 replacing=%zu", presentationWid, replacing);  // [S]
  // [E] 官方 PipStartLegacy block 写点 0x90878/0x908e4：测试会话字节（0xbc672）在
  // 「PipStopAllPanels → alloc init → startLegacy → 入栈/停面」整段内置 1、段尾清 0
  // （dedup 早退 0x90864 不置位）；消费方=pipStartInteractionTestPanel 重入门（E6）。
  // 本仓承载：legacy（!verified）路径建控前置位、全部退出路径清零；verified 路径不动。
  const bool pipLegacyTestSessionLatch = !verified;
  if (pipLegacyTestSessionLatch) g_pipTestPanelSession = true;
  DroraPipController *ctl =""",
)

edit(
    "E7-legacy-latch-clear-nil",
    """  if (ctl == nil) return false;
  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (pthread_main_np() != 1) { [ctl release]; return false; }""",
    """  if (ctl == nil) {
    if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零
    return false;
  }
  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (pthread_main_np() != 1) {
    [ctl release];
    if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零
    return false;
  }""",
)

edit(
    "E7-legacy-latch-clear-tail",
    """  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl);  // [S] PipStackPushFront（front=lead；cap=4 [E]）
  }
  if (!ok) [ctl release];
  return ok;
}""",
    """  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl);  // [S] PipStackPushFront（front=lead；cap=4 [E]）
  }
  if (!ok) [ctl release];
  if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零
  return ok;
}""",
)

# ------------------------------------------- E8 8 个 LIVE 钩子真接线（替换桩体）
edit(
    "E8-hook-evaluate-dca",
    """Napi::Value Mac_pipEvaluateDoubleClickActivation(const Napi::CallbackInfo &info) {
  // [E] 形态（官方探针）：()→false；argc>0 时 arg0/1/2 须 number、arg3 须 boolean
  // （('zz',2)→TypeError "A number was expected"；(1,true)/(1,2,true)→同；
  // (1,2,3,4)→"A boolean was expected"）；过验→false（headless 无面板）。
  // [I] 第 5 参及以后未探（校验截断在 arg3，与探针形态一致）。
  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  for (size_t i = 0; i < info.Length() && i < 4; i++) {
    const bool needNum = i < 3;
    if (needNum ? !IsArgNumber(info, i) : !IsArgBool(info, i)) {
      Napi::TypeError::New(info.Env(), needNum ? "A number was expected"
                                               : "A boolean was expected")
          .ThrowAsJavaScriptException();
      return info.Env().Undefined();
    }
  }
  return Napi::Boolean::New(info.Env(), false);
}""",
    """Napi::Value Mac_pipEvaluateDoubleClickActivation(const Napi::CallbackInfo &info) {
  // [E] 0x89eb0 逐条（批次 pip-methods-final 反汇编+探针双证）：argc==0→false；
  // arg0 get_value_int64（非数→挂起异常 TypeError "A number was expected"）→
  // w21=(int64 值==2)（截断：2.7→2）；argc<2→false；arg1 double（非数挂起）→d8；
  // argc<3→false；arg2 double→d9；argc<4→false；arg3 bool（非 bool 挂起
  // "A boolean was expected"）→flag；结果=(w21&&flag)&&(d8²+d9²≤16.0)
  // （0x8a13c fmul/fmadd+0x8a148 fcmp 16.0 cset ls；NaN→false）。
  // 探针（2026-11-21 双 addon）：(2,0,0,true)→true、(2.7,0,0,true)→true、
  // (2,3,4,true)→false（25>16）、(2,NaN,0,true)→false、(2,0,0,false)→false、
  // (1,0,0,true)→false、(1,2)→false、(2,0,0,4)→TypeError。
  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  for (size_t i = 0; i < 3 && i < info.Length(); i++) {  // arg0-2 惰性数字门（逐参）
    if (!IsArgNumber(info, i)) {
      Napi::TypeError::New(info.Env(), "A number was expected").ThrowAsJavaScriptException();
      return info.Env().Undefined();
    }
  }
  if (info.Length() < 4) return Napi::Boolean::New(info.Env(), false);
  if (!IsArgBool(info, 3)) {
    Napi::TypeError::New(info.Env(), "A boolean was expected").ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const bool reasonOk = info[0].As<Napi::Number>().Int64Value() == 2;  // [E] int64 截断比对
  const double dx = info[1].As<Napi::Number>().DoubleValue();
  const double dy = info[2].As<Napi::Number>().DoubleValue();
  const bool flag = info[3].As<Napi::Boolean>().Value();
  return Napi::Boolean::New(info.Env(), reasonOk && flag && (dx * dx + dy * dy <= 16.0));
}""",
)

edit(
    "E8-hook-diagnostics",
    """Napi::Value Mac_pipGetLiveLegacyCaptureDiagnostics(const Napi::CallbackInfo &info) {
  // [E] 恒 {active:false,attempts:0,completions:0}（无参/垃圾/数字同形）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("active", Napi::Boolean::New(info.Env(), false));
  o.Set("attempts", Napi::Number::New(info.Env(), 0));
  o.Set("completions", Napi::Number::New(info.Env(), 0));
  return o;
}""",
    """Napi::Value Mac_pipGetLiveLegacyCaptureDiagnostics(const Napi::CallbackInfo &info) {
  // [E] 0x882d0 逐条：{active: ldarb 0xbc678 &1（布尔）、attempts:(double)u64 0xbc6a0、
  // completions:(double)u64 0xbc6a8}；键字面量 0xa9ed4/0xae5ab/[I] completions 同族。
  // [E] 全二进制扫描：三槽在本 build 无生产方（读出恒 0/false——官方探针同形）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("active", Napi::Boolean::New(info.Env(), (g_pipLiveLegacyActive.load() & 1) != 0));
  o.Set("attempts", Napi::Number::New(info.Env(), (double)g_pipLiveLegacyAttempts.load()));
  o.Set("completions", Napi::Number::New(info.Env(), (double)g_pipLiveLegacyCompletions.load()));
  return o;
}""",
)

edit(
    "E8-hook-stacktargets",
    """Napi::Value Mac_pipGetStackTargets(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Array::New(info.Env(), 0);  // [E] 恒 []
}""",
    """Napi::Value Mac_pipGetStackTargets(const Napi::CallbackInfo &info) {
  // [E] 0x8c6ec 逐条：主线程块（isMainThread?直跑:dispatch_sync main——本仓 JS 线程
  // 即宿主主线程）锁内复制 g_pipPanels（0x8d548 vector __assign_with_size）→
  // 逐控制器一对象（键字面量 0x8c9a4-0x8cda0）：window_id/presentation_window_id/
  // panel_window_id/pid/bundle_id/running/group/group_hidden/completed/badge_shown/
  // lead；wid=actualWindowId?:windowId（0x8d5a4）、pwid=presentationWindowId?:
  // windowId（0x8d5c8）、panelWid=panel?windowNumber:0（0x8d5ec）、bundle/group=
  // UTF8String?:""（0x8d658 csel ""）、lead=front（[I] 单元素探针 lead:true）。
  // 真面板探针（2026-11-21 官方）：[{window_id:0,presentation_window_id:0,
  // panel_window_id:226,pid:0,bundle_id:"",running:true,group:"",group_hidden:false,
  // completed:false,badge_shown:false,lead:true}]。
  (void)info;
  Napi::Env env = info.Env();
  __block std::vector<DroraPipController *> panels;
  PipRunOnMainSync(^{
    std::lock_guard<std::mutex> g(g_pipMutex);
    panels = g_pipPanels;  // [E] 0x8d548 锁内复制
    return true;
  });
  Napi::Array arr = Napi::Array::New(env, panels.size());
  for (size_t i = 0; i < panels.size(); i++) {
    DroraPipController *ctl = panels[i];
    uint32_t wid = [ctl actualWindowId] != 0 ? [ctl actualWindowId] : [ctl windowId];
    uint32_t pwid = [ctl presentationWindowId] != 0 ? [ctl presentationWindowId]
                                                    : [ctl windowId];
    NSPanel *p = [ctl panel];
    NSString *bid = [ctl expectedBundleId];
    NSString *gk = [ctl groupKey];
    Napi::Object o = Napi::Object::New(env);
    o.Set("window_id", Napi::Number::New(env, wid));
    o.Set("presentation_window_id", Napi::Number::New(env, pwid));
    o.Set("panel_window_id", Napi::Number::New(env, p != nil ? (uint32_t)[p windowNumber] : 0));
    o.Set("pid", Napi::Number::New(env, [ctl expectedPid]));
    o.Set("bundle_id", Napi::String::New(env, bid != nil ? [bid UTF8String] : ""));
    o.Set("running", Napi::Boolean::New(env, [ctl running] != NO));
    o.Set("group", Napi::String::New(env, gk != nil ? [gk UTF8String] : ""));
    o.Set("group_hidden", Napi::Boolean::New(env, [ctl isGroupHiddenFlag] != NO));
    o.Set("completed", Napi::Boolean::New(env, [ctl isTaskCompletedFlag] != NO));
    o.Set("badge_shown", Napi::Boolean::New(env, [ctl hasCompletionBadge] != NO));
    o.Set("lead", Napi::Boolean::New(env, i == 0));  // [I] front=lead
    arr[i] = o;
  }
  return arr;
}""",
)

edit(
    "E8-hook-getwindowbounds",
    """Napi::Value Mac_pipGetWindowBounds(const Napi::CallbackInfo &info) {
  (void)info;
  return info.Env().Null();  // [E] 恒 null（任意参）
}""",
    """Napi::Value Mac_pipGetWindowBounds(const Napi::CallbackInfo &info) {
  // [E] 0x878bc 逐条：主线程块（isMainThread?直跑:dispatch_sync main）→ 锁内取栈
  // front（0x87f58 块）retain → running 门 → wid=[ctl interactionPanelWindowId]（块出参
  // +0x18）；wid==0（空栈/未运行/未 commit）→ null；否则 CGWindowListCopyWindowInfo(
  // 0x8 IncludingWindow,wid) count==1 → kCGWindowBounds → CGRectMakeWithDictionary
  // Representation（任一失败→null 0x87a38 napi_get_null）→ 对象 {x,y,width,height}
  // double（键字面量 0xaa034"x"/0xaa036"y"/0xaa038"width"/0xaa03e"height"）。
  // 真面板探针（2026-11-21 官方）：未 commit 面板→null（interactionPanelWindowId=0）。
  (void)info;
  Napi::Env env = info.Env();
  __block uint32_t wid = 0;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag]) {                    // [E] running 门（0x87fd0）
      wid = [ctl interactionPanelWindowId];       // [E] 0x87fd8
      [ctl release];
      return true;
    }
    [ctl release];
    return false;
  });
  if (wid == 0) return env.Null();                // [E] 0x87974 cbz w1
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                               (CGWindowID)wid);
  CGRect rect = CGRectNull;
  bool ok = false;
  if (list != nullptr) {
    if (CFArrayGetCount(list) == 1) {             // [E] 0x87994 count==1
      CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
      CFTypeRef boundsVal = d != nullptr ? CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
      if (boundsVal != nullptr)
        ok = CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)boundsVal, &rect) != false;
    }
    CFRelease(list);
  }
  if (!ok) return env.Null();                     // [E] 0x879dc tbz
  Napi::Object o = Napi::Object::New(env);
  o.Set("x", Napi::Number::New(env, rect.origin.x));
  o.Set("y", Napi::Number::New(env, rect.origin.y));
  o.Set("width", Napi::Number::New(env, rect.size.width));
  o.Set("height", Napi::Number::New(env, rect.size.height));
  return o;
}""",
)

edit(
    "E8-hook-move",
    """Napi::Value Mac_pipMoveInteractionTestPanelToPoint(const Napi::CallbackInfo &info) {
  // [E] argc<2 或 arg0/1 非数字→TypeError "… requires x,y"；(1,2)/(1,2,'x')→false。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipMoveInteractionTestPanelToPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  return Napi::Boolean::New(info.Env(), false);
}""",
    """Napi::Value Mac_pipMoveInteractionTestPanelToPoint(const Napi::CallbackInfo &info) {
  // [E] 0x88db8 逐条：argc<2 或 arg0/1 非数 → TypeError（文案逐字 0x88f20）；过验
  // → x/y get_value_double → PipRunOnMainSync 块（0x89298）：锁内栈 front retain →
  // running 门 → [ctl moveInteractionTestPanelToPoint:{x,y}]（0x89310）→ bool。
  // （(1,2,'x') 探针→false：第三参不校验。）
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipMoveInteractionTestPanelToPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }
    if (ctl == nil) return false;
    bool r = false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89300）
      r = [ctl moveInteractionTestPanelToPoint:NSMakePoint(x, y)] != NO;  // [E] 0x89310
    [ctl release];
    return r;
  });
  return Napi::Boolean::New(env, ok);
}""",
)

edit(
    "E8-hook-sample",
    """Napi::Value Mac_pipSampleInteractionOwnershipAtPoint(const Napi::CallbackInfo &info) {
  // [E] 同上形态（文案逐字）。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipSampleInteractionOwnershipAtPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  return Napi::Boolean::New(info.Env(), false);
}""",
    """Napi::Value Mac_pipSampleInteractionOwnershipAtPoint(const Napi::CallbackInfo &info) {
  // [E] 0x89360 逐条：argc<2 或 arg0/1 非数 → TypeError（逐字 0x894c8）；可选 arg2：
  // argc<3（b.lo 0x8970c）或 argv[2]==null（cbz 0x89718）→ w8=0 跳过；存在且非 null
  // → napi_typeof==boolean(2)（0x89774 cmp #2）才 get_value_bool（b.ne 0x89798 同跳过
  // w8=0——非 boolean 不抛！探针 [E]：(5,5,"x")/(5,5,undefined)→false）；仅 napi API
  // 层失败才挂起异常（不可达面 [I]）；PipRunOnMainSync 块（0x899b8）：栈 front+running
  // → sampleInteractionOwnershipAtPoint:{x,y} requiresNoUnderlay:w8（0x89a34）→ bool。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipSampleInteractionOwnershipAtPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  bool noUnderlay = false;
  if (info.Length() >= 3 && !info[2].IsNull() && !info[2].IsUndefined()) {  // [E] 0x89718
    if (IsArgBool(info, 2)) noUnderlay = info[2].As<Napi::Boolean>().Value();  // 非 bool→跳过
  }
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }
    if (ctl == nil) return false;
    bool r = false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）
      r = [ctl sampleInteractionOwnershipAtPoint:NSMakePoint(x, y)
                              requiresNoUnderlay:(noUnderlay ? YES : NO)] != NO;  // [E] 0x89a34
    [ctl release];
    return r;
  });
  return Napi::Boolean::New(env, ok);
}""",
)

edit(
    "E8-hook-setdelay",
    """Napi::Value Mac_pipSetLiveLegacyCaptureDelay(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), IsArgNumber(info, 0));  // [E] 数字→true 余 false（无抛）
}""",
    """Napi::Value Mac_pipSetLiveLegacyCaptureDelay(const Napi::CallbackInfo &info) {
  // [E] 0x8800c 逐条：argc==0（0x88020 cbz）或 argv[0]==null（0x8802c cbz）→
  // napi boolean false（无抛）；typeof(arg0)!=number(3)（0x8089 cmp #3）→ false；
  // get_value_int32 → v → 无符号 < 0x2711(10001)（0x881d4 cmp w8,w9 + b.lo——负值
  // u32 化后必 false）→ stlr v→0xbc67c（0x88210）→ true；否则 false（不写）。
  // 探针（2026-11-21 双 addon）：50/10000/1.7/NaN→true；10001/-5/"5"/无参→false。
  if (info.Length() < 1 || info[0].IsNull() || !info[0].IsNumber())
    return Napi::Boolean::New(info.Env(), false);
  const int32_t v = info[0].As<Napi::Number>().Int32Value();
  if (!((uint32_t)v < 10001u))  // [E] 无符号窗 [0,10000]
    return Napi::Boolean::New(info.Env(), false);
  g_pipLiveLegacyDelay.store(v);  // [E] 0x88210 stlr（[E] 扫描无消费方）
  return Napi::Boolean::New(info.Env(), true);
}""",
)

edit(
    "E8-hook-verify",
    """Napi::Value Mac_pipVerifyInitialHitSurface(const Napi::CallbackInfo &info) {
  // [E] 恒 {panel_hit_testable:false,windowserver_frontmost:false}（任意参）。
  // [S] windowserver_frontmost 字面量 0xae64c（本函数消费，winserver 前台判定路径）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("panel_hit_testable", Napi::Boolean::New(info.Env(), false));
  o.Set("windowserver_frontmost", Napi::Boolean::New(info.Env(), false));
  return o;
}""",
    """Napi::Value Mac_pipVerifyInitialHitSurface(const Napi::CallbackInfo &info) {
  // [E] 0x89a84（无参）逐条：两主线程块——①块 0x899b8：栈 front retain+running 门 →
  // sampleInteractionOwnershipAtPoint:捕获点（0xa4e80 字面量 CGPointZero [I]）
  // requiresNoUnderlay:0 → 字节出参 +0x18=panel_hit_testable；②块 0x89de8：栈 front
  // +running → copyInitialHitSurface 返回截 16 位（0x89e74 strh +0x30）非零即
  // windowserver_frontmost；对象双布尔键（0x89639/0x8964c 字面量）。
  // [S] windowserver_frontmost 字面量 0xae64c（诊断码挂载点，misc-review ③）。
  (void)info;
  Napi::Env env = info.Env();
  __block bool hitTestable = false;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）
      hitTestable = [ctl sampleInteractionOwnershipAtPoint:CGPointZero
                                          requiresNoUnderlay:NO] != NO;  // [E] 0x89a34
    [ctl release];
    return true;
  });
  __block bool frontmost = false;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89e5c）
      frontmost = [ctl copyInitialHitSurface] != nil;  // [E] 0x89e68（非 nil→true）
    [ctl release];
    return true;
  });
  Napi::Object o = Napi::Object::New(env);
  o.Set("panel_hit_testable", Napi::Boolean::New(env, hitTestable));
  o.Set("windowserver_frontmost", Napi::Boolean::New(env, frontmost));
  return o;
}""",
)

# ------------------------------------------- E9 ④ CaptureWindowImageViaSC 接线
edit(
    "E9-oneshot-wiring",
    """- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
@end""",
    """- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
@end

// ===== [批次 pip-methods-final] CaptureWindowImageViaSC（官方 0x3e5a4；④ 接线）=====
// [S][E] 官方形态：__isPlatformVersionAtLeast(macOS 14) 门（0x3e5f0，低版本 x20=0
// 直 null）→ bundle std::string→NSString（0x3e618 initWithBytes UTF8）→ operator new
// 0xd8=216B WindowCaptureWaitState（[S] 魔数 0x32AAABA7@+0x18 / 0x3CB0B1BB@+0x58——
// QueueBlockerState 同族，pip-test-hooks 批 0x7de94 先例）→ *outRect 移入+清零
// （0x3e70c）→ dispatch_async(QOS USER_INITIATED 0x19 全局队列, ^{ SCShareableContent
// getShareableContentExcludingDesktopWindows:NO onScreenWindowsOnly:NO
// completionHandler:… }（0x3e71c/0x3f570 w2=0 x3=0））→ 完成块（0x3f634）：error 非
// nil 或 content nil → Complete(null,CGRectNull)；windows 按身份匹配（windowID+
// pid>0 时 owningApplication.processID+bundle 非空时 bundleIdentifier）→ 无 →
// Complete(null)；SCContentFilter initWithDesktopIndependentWindow:（0x3f8d0）→
// SCStreamConfiguration setIgnoreShadowsSingleWindow:YES → [filter contentRect]
// Null/Empty→Complete(null) → 长边 cap：edge=ceil(max(w,h))（<1 取 1）、scale=
// min(1.0,1920.0/edge)（0x409e000000000000 立即数）、w/h=max(1,(uint)(scale*ceil(边)))
// （0x3f94c-0x3f9b4）→ setPixelFormat:'ARGB'(0x42475241) → setQueueDepth:1 →
// [[ZCodeOneShotStreamOutput alloc] init]（0x3f9ec——本域接线点）→ SCStream
// initWithFilter:configuration:delegate:本实例（0x3fa14）→ setFrameHandler:/
// setErrorHandler: 栈块（弱引用 stream/output + waitstate shared_ptr）→
// dispatch_queue_create("dev.zcode.cua-helper.window-capture-sample" 0xaacb9)
// → addStreamOutput:type:0 sampleHandlerQueue:error:（0x3fb44）失败→Complete(null)→
// 锁内 stage(+0x70)==1 → 摘 handlers；否则 storeStrong stream/output(+0xa0/+0xa8)→
// startCaptureWithCompletionHandler:（0x3fc38）→ 调用方 cv 限时等（超时=参数秒×1e9
// 0x41cdcd6500000000）；Complete（0x3fefc）：CGImageRetain→锁内首写者胜（stage=1/
// image +0x78/rect +0x80 族/storeStrong 对清零）→ cv notify_one。
// [I] 两处不可端到端（本机无 TCC，批次 5 verified SCK 链同裁决）：①帧块官方 0x4003c
// 做 SCStreamFrameInfoStatus==0/ContentScale/ScaleFactor/ContentRect/ScreenRect 解析
// +CopyBgraImageFromSampleBuffer（0x401a4）——本仓以 CoreMedia/CoreVideo dlsym 桥
// （binding.gyp 未链两框架，循 CVDisplayLink 桥 6474 行先例）像素直转承载，出参
// rect 以图像尺寸近似（ContentRect/ScreenRect 投影不可观测）；②startCapture 完成
// 块官方 0x405c4 失败路径→Complete(null)（stopCapture 链 [I]）。
// 定义置于匿名 namespace（与本 .mm 上方无名命名空间合并）——Mac_captureWindowImage
// 段（匿名 ns 内）的 [前向声明] 与此处 [定义] 必须同实体（否则各归全局/匿名两实体，
// 调用点悬空 undefined symbol，node-gyp 延迟绑定下运行时才爆——2026-11-21 演练实证）。
namespace {
struct DroraWindowCaptureWaitState {
  std::mutex mutex;
  std::condition_variable cv;
  uint8_t completed = 0;                // [E] +0x70 首写者胜标记
  CGImageRef image = nullptr;           // [E] +0x78
  CGRect rect = CGRectNull;             // [E] +0x80..0x98
  id stream = nil;                      // [E] +0xa0 storeStrong
  id output = nil;                      // [E] +0xa8 storeStrong
  const uint32_t magic0 = 0x32AAABA7u;  // [S] 850045863（官方 +0x18）
  const uint32_t magic1 = 0x3CB0B1BBu;  // [S] 1018212795（官方 +0x58）
};
static void DroraCompleteWindowCapture(
    const std::shared_ptr<DroraWindowCaptureWaitState> &wait, CGImageRef image, CGRect rect) {
  // [E] 0x3fefc 逐条：非空先 CGImageRetain；锁内 stage 位==0（未完成）才写
  // image/rect/置位，双 storeStrong 槽清零移交释放；败者释自持引用；notify_one。
  CGImageRef held = image != nullptr ? CGImageRetain(image) : nullptr;
  id releaseStream = nil, releaseOutput = nil;
  {
    std::lock_guard<std::mutex> g(wait->mutex);
    if ((wait->completed & 1) == 0) {
      wait->completed = 1;
      wait->image = held;
      held = nullptr;
      wait->rect = rect;
      releaseStream = wait->stream;
      wait->stream = nil;
      releaseOutput = wait->output;
      wait->output = nil;
    }
  }
  if (held != nullptr) CGImageRelease(held);  // [E] 0x3ff9c 败者释放
  [releaseStream release];
  [releaseOutput release];
  wait->cv.notify_one();  // [E] 0x3ffb0（+0x40 cv）
}
// [I] CoreMedia/CoreVideo dlsym 桥（binding.gyp 未链；CVDisplayLink 桥同款零构建面）
typedef struct opaqueDroraCMSampleBuffer *DroraCMSampleBufferRef;
static struct {
  void *coreMedia = nullptr, *coreVideo = nullptr;
  bool resolved = false;
  CVImageBufferRef (*getImageBuffer)(DroraCMSampleBufferRef) = nullptr;
  void (*lockBase)(CVImageBufferRef, uint64_t) = nullptr;
  void (*unlockBase)(CVImageBufferRef, uint64_t) = nullptr;
  size_t (*getWidth)(CVImageBufferRef) = nullptr;
  size_t (*getHeight)(CVImageBufferRef) = nullptr;
  size_t (*getBytesPerRow)(CVImageBufferRef) = nullptr;
  void *(*getBaseAddress)(CVImageBufferRef) = nullptr;
} g_pipCMBridge;
static bool DroraCMBridgeLoad() {
  if (g_pipCMBridge.resolved) return g_pipCMBridge.getImageBuffer != nullptr;
  g_pipCMBridge.resolved = true;
  g_pipCMBridge.coreMedia =
      dlopen("/System/Library/Frameworks/CoreMedia.framework/Versions/A/CoreMedia",
             RTLD_LAZY | RTLD_LOCAL);
  g_pipCMBridge.coreVideo =
      dlopen("/System/Library/Frameworks/CoreVideo.framework/Versions/A/CoreVideo",
             RTLD_LAZY | RTLD_LOCAL);
  if (g_pipCMBridge.coreMedia == nullptr || g_pipCMBridge.coreVideo == nullptr) return false;
  g_pipCMBridge.getImageBuffer = (CVImageBufferRef (*)(DroraCMSampleBufferRef))dlsym(
      g_pipCMBridge.coreMedia, "CMSampleBufferGetImageBuffer");
  g_pipCMBridge.lockBase =
      (void (*)(CVImageBufferRef, uint64_t))dlsym(g_pipCMBridge.coreVideo,
                                                  "CVPixelBufferLockBaseAddress");
  g_pipCMBridge.unlockBase =
      (void (*)(CVImageBufferRef, uint64_t))dlsym(g_pipCMBridge.coreVideo,
                                                  "CVPixelBufferUnlockBaseAddress");
  g_pipCMBridge.getWidth =
      (size_t (*)(CVImageBufferRef))dlsym(g_pipCMBridge.coreVideo, "CVPixelBufferGetWidth");
  g_pipCMBridge.getHeight =
      (size_t (*)(CVImageBufferRef))dlsym(g_pipCMBridge.coreVideo, "CVPixelBufferGetHeight");
  g_pipCMBridge.getBytesPerRow = (size_t (*)(CVImageBufferRef))dlsym(
      g_pipCMBridge.coreVideo, "CVPixelBufferGetBytesPerRow");
  g_pipCMBridge.getBaseAddress = (void *(*)(CVImageBufferRef))dlsym(
      g_pipCMBridge.coreVideo, "CVPixelBufferGetBaseAddress");
  return g_pipCMBridge.getImageBuffer != nullptr;
}
static void DroraCMBridgeUnlock(void *ctx, const void *, size_t) {
  // CGDataProvider release 回调：解锁像素缓冲
  const auto &b = g_pipCMBridge;
  if (b.unlockBase != nullptr) b.unlockBase((CVImageBufferRef)ctx, 0x1 /*ReadOnly [I]*/);
}
// [I] 官方 CopyBgraImageFromSampleBuffer（0x401a4 调用点）像素级拷贝不可观测——
// 锁基址+CGDataProvider 零拷贝包装等价承载；失败→nullptr（帧丢弃→Complete(null)）。
static CGImageRef DroraCopyImageFromSampleBuffer(DroraCMSampleBufferRef sample) {
  if (sample == nullptr || !DroraCMBridgeLoad()) return nullptr;
  const auto &b = g_pipCMBridge;
  CVImageBufferRef pb = b.getImageBuffer(sample);
  if (pb == nullptr) return nullptr;
  b.lockBase(pb, 0x1);
  const size_t w = b.getWidth(pb), h = b.getHeight(pb), bpr = b.getBytesPerRow(pb);
  void *base = b.getBaseAddress(pb);
  if (w == 0 || h == 0 || bpr == 0 || base == nullptr) {
    b.unlockBase(pb, 0x1);
    return nullptr;
  }
  CGDataProviderRef prov =
      CGDataProviderCreateWithData(pb, base, bpr * h, &DroraCMBridgeUnlock);
  CGImageRef img = nullptr;
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  if (prov != nullptr) {
    img = CGImageCreate(w, h, 8, 32, bpr, space,
                        kCGBitmapByteOrder32Little | kCGImageAlphaFirst, prov, nullptr,
                        false, kCGRenderingIntentDefault);
    CGDataProviderRelease(prov);
  }
  if (space != nullptr) CGColorSpaceRelease(space);
  if (img == nullptr) b.unlockBase(pb, 0x1);
  return img;
}
// [S][E] CaptureWindowImageViaSC 主体（签名 c++filt：CGImage*(uint32,double,int,string,
// shared_ptr<WorkerAdmissionLease>,CGRect*)——lease 参两调用点（0xecec/0x14e04 探针面）
// 均 null 入参 [I] 省略）。
static CGImageRef DroraCaptureWindowImageViaSC(uint32_t windowId, double timeoutSeconds,
                                               int32_t pid, const std::string &bundle,
                                               CGRect *outRect) {
  // [E] 0x3e5f0：__isPlatformVersionAtLeast(1,14,0,0)——macOS<14 → null
  if (@available(macOS 14.0, *)) {
  } else {
    return nullptr;
  }
  const bool hasBundle = !bundle.empty();
  NSString *bundleNs =
      hasBundle ? [NSString stringWithUTF8String:bundle.c_str()] : nil;  // [E] 0x3e618
  auto wait = std::make_shared<DroraWindowCaptureWaitState>();
  if (outRect != nullptr) *outRect = CGRectNull;  // [E] 0x3e710 出参清零
  dispatch_queue_t qos = dispatch_get_global_queue(0x19 /*USER_INITIATED [E]*/, 0);
  dispatch_async(qos, ^{
    if (!PipSCKFrameworkLoaded()) {  // [I] 官方直链 SCK；本仓 dlopen 桥（6570 行）
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }
    Class shareCls = NSClassFromString(@"SCShareableContent");
    if (shareCls == Nil) {
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }
    [(DroraSCStubSCShareableContent *)shareCls
        getShareableContentExcludingDesktopWindows:NO   // [E] 0x3f570 w2=0
                              onScreenWindowsOnly:NO    // [E] x3=0
                                completionHandler:^(id content, NSError *error) {
      // [E] 0x3f674：error 非 nil 或 content nil → Complete(null,CGRectNull)
      if (error != nil || content == nil) {
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      NSArray *windows = [content performSelector:@selector(windows)];  // [S] windows
      id found = nil;
      for (id w in windows) {  // [E] 0x3f6a4 起：windowID+pid+bundle 身份匹配
        if ([(DroraSCStubSCWindow *)w windowID] != windowId) continue;
        id owner = [(DroraSCStubSCWindow *)w owningApplication];
        if (pid > 0) {
          if (owner == nil || [(DroraSCStubSCRunningApplication *)owner processID] != pid)
            continue;
        }
        if (hasBundle) {
          NSString *bid = [(DroraSCStubSCRunningApplication *)owner bundleIdentifier];
          if (bid == nil || ![bid isEqualToString:bundleNs]) continue;
        }
        found = w;
        break;
      }
      if (found == nil) {  // [E] 0x3f7fc：无匹配 → Complete(null)
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      Class filterCls = NSClassFromString(@"SCContentFilter");
      Class streamCls = NSClassFromString(@"SCStream");
      Class cfgCls = NSClassFromString(@"SCStreamConfiguration");
      DroraSCStubSCContentFilter *filter = [[(DroraSCStubSCContentFilter *)filterCls alloc]
          initWithDesktopIndependentWindow:found];  // [E] 0x3f8d0
      DroraSCStubSCStreamConfiguration *cfg =
          [[(DroraSCStubSCStreamConfiguration *)cfgCls alloc] init];  // [E] 0x3f8e0
      if (filter == nil || cfg == nil) {
        [filter release];
        [cfg release];
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      [cfg setIgnoreShadowsSingleWindow:YES];  // [E] 0x3f8ec w2=1
      CGRect contentRect = [filter contentRect];  // [E] 0x3f8f4
      if (CGRectIsNull(contentRect) || CGRectIsEmpty(contentRect)) {  // [E] 0x3f908/0x3f924
        [filter release];
        [cfg release];
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      // [E] 0x3f94c-0x3f9b4：edge=ceil(max(w,h))（<1 取 1）；scale=min(1,1920/edge)；
      // w/h=max(1,(uint)(scale*ceil(边)))
      double cw = ceil(contentRect.size.width), ch = ceil(contentRect.size.height);
      if (!(cw > 0.0)) cw = 1.0;
      if (!(ch > 0.0)) ch = 1.0;
      const double edge = cw > ch ? cw : ch;
      double scale = 1920.0 / edge;
      if (!(scale < 1.0)) scale = 1.0;
      int sw = (int)(scale * cw), sh = (int)(scale * ch);
      if (sw <= 1) sw = 1;
      if (sh <= 1) sh = 1;
      [cfg setWidth:sw];        // [E] 0x3f9bc
      [cfg setHeight:sh];       // [E] 0x3f9c4
      [cfg setPixelFormat:0x42475241];  // [E] 0x3f9d0 'ARGB'
      [cfg setQueueDepth:1];    // [E] 0x3f9e0
      // ④ 接线点：官方 0x3f9ec [[ZCodeOneShotStreamOutput alloc] init]（本类唯一创建路径）
      DroraOneShotStreamOutput *output = [[DroraOneShotStreamOutput alloc] init];
      DroraSCStubSCStream *stream = [[(DroraSCStubSCStream *)streamCls alloc]
          initWithFilter:filter configuration:cfg delegate:output];  // [E] 0x3fa14
      [filter release];
      [cfg release];
      if (stream == nil || output == nil) {
        [output release];
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      const std::shared_ptr<DroraWindowCaptureWaitState> waitCaptured = wait;
      output.frameHandler = ^(CGImageRef sampleAsPtr) {
        // [I] 块型 (CGImageRef) 为 pip-test-hooks 批 [S] 复刻；SCK 真签名经动态分发
        // 传入 CMSampleBufferRef——官方 0x4003c 块在此做 FrameInfo 解析+BGRA 拷贝。
        CGImageRef img = DroraCopyImageFromSampleBuffer((DroraCMSampleBufferRef)sampleAsPtr);
        if (img == nullptr) {
          DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
          return;
        }
        CGRect r = CGRectMake(0, 0, CGImageGetWidth(img), CGImageGetHeight(img));  // [I] 投影近似
        DroraCompleteWindowCapture(waitCaptured, img, r);
        CGImageRelease(img);
      };
      output.errorHandler = ^(NSError *err) {
        // [E] 0x40470 族：error → Complete(null,CGRectNull)
        (void)err;
        DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
      };
      dispatch_queue_t sampleQueue =
          dispatch_queue_create("dev.zcode.cua-helper.window-capture-sample", nullptr);  // [S] 0xaacb9
      NSError *addErr = nil;
      const BOOL added = [stream addStreamOutput:output type:0 sampleHandlerQueue:sampleQueue
                                            error:&addErr];  // [E] 0x3fb44（type 0=screen）
      if (!added) {  // [E] 0x3fb9c：失败 → Complete(null)
        output.frameHandler = nil;
        output.errorHandler = nil;
        [output release];
        [stream release];
        dispatch_release(sampleQueue);
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      {
        std::lock_guard<std::mutex> g(wait->mutex);
        if ((wait->completed & 1) != 0) {  // [E] 0x3fb70 stage==1：已（超时）完成
          output.frameHandler = nil;       // [E] 0x3fb80
          output.errorHandler = nil;       // [E] 0x3fb8c
          [output release];
          [stream release];
          dispatch_release(sampleQueue);
          return;
        }
        wait->stream = [stream retain];    // [E] 0x3fbc4 storeStrong +0xa0
        wait->output = [output retain];    // [E] 0x3fbd4 storeStrong +0xa8
      }
      [stream startCaptureWithCompletionHandler:^(NSError *err) {
        // [E] 0x3fc38；失败路径 Complete(null)（官方 0x405c4 完成块 [I]）
        if (err != nil) DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
      }];
      [output release];
      [stream release];
      dispatch_release(sampleQueue);
    }];
  });
  // [E] 0x3e7d4-0x3ea98：cv 限时等（deadline=now+timeoutSeconds×1e9）；醒后读
  // image/rect，出参回写 rect
  std::unique_lock<std::mutex> lk(wait->mutex);
  const auto deadline =
      std::chrono::steady_clock::now() +
      std::chrono::nanoseconds((int64_t)(timeoutSeconds * 1e9));  // [S] 1e9=0x41cdcd65…
  wait->cv.wait_until(lk, deadline, [&wait] { return (wait->completed & 1) != 0; });
  CGImageRef result = wait->image;
  wait->image = nullptr;  // 所有权移交调用方
  const CGRect rect = wait->rect;
  lk.unlock();
  if (outRect != nullptr) *outRect = rect;  // [E] 0x3e898-0x3e8a0 出参回写
  return result;
}
}  // namespace（匿名——合并上方无名命名空间）
""",
)

# ------------------------------- E11 徽章预建勘正（badge_shown 官方归零）
# [E] 官方 buildPanel（createPanelForVerifiedMode 0x74984 族）不预建徽章——徽章仅在
# showTaskCompletionBadge（0x75b0c/0x75c84）内创建；官方真面板探针（2026-11-21）
# badge_shown=false。自建 buildPanelOnUI 预建徽章使 hasCompletionBadge 恒真——
# pipGetStackTargets 新观测面（E8）暴露分歧，本处勘正为官方形态。
edit(
    "E11-badge-precreate-remove",
    """  DroraPipCompletionBadgeView *badge =
      [[DroraPipCompletionBadgeView alloc] initWithFrame:NSMakeRect(width - 42, 8, 34, 20)];
  [content addSubview:badge];
""",
    """  // [批次 pip-methods-final 勘正] 徽章不预建——官方仅在 showTaskCompletionBadge
  // （0x75b0c/0x75c84）内创建（badge_shown 官方探针=false；见 E8 stack targets）
""",
)

edit(
    "E11-badge-slot-remove",
    """  self.panel = panel;
  self.imageView = iv;
  self.closeButton = cb;
  self.completionBadge = badge;
  [iv release];
  [cb release];
  [badge release];
""",
    """  self.panel = panel;
  self.imageView = iv;
  self.closeButton = cb;
  [iv release];
  [cb release];
""",
)

edit(
    "E11-badge-argvariant-create",
    """  _taskCompleted = YES;
  [_completionBadge setSuccess:(BOOL)success];
  [_completionBadge setHidden:NO];
  [_completionBadge setNeedsDisplay:YES];""",
    """  if (_completionBadge == nil) {
    // [E] 0x75c84 族：徽章缺失先创建（内容视图中心 52×52——0x75c88 边=size*0.5-26、
    // 边长 52.0）；自建带参变体保留成功着色，创建几何走官方无参形态
    NSView *badgeContent = _panel != nil ? [_panel contentView] : nil;
    if (badgeContent != nil) {
      NSRect bb = [badgeContent bounds];
      DroraPipCompletionBadgeView *badge =
          [[DroraPipCompletionBadgeView alloc]
              initWithFrame:NSMakeRect(bb.size.width * 0.5 - 26.0,
                                       bb.size.height * 0.5 - 26.0, 52.0, 52.0)];
      self.completionBadge = badge;
      [badgeContent addSubview:badge positioned:NSWindowAbove relativeTo:nil];
      [badge release];
    }
  }
  _taskCompleted = YES;
  [_completionBadge setSuccess:(BOOL)success];
  [_completionBadge setHidden:NO];
  [_completionBadge setNeedsDisplay:YES];""",
)

# ------------------------------------------- E10 Mac_captureWindowImage 接线
edit(
    "E10-capturewindowimage",
    """Napi::Value Mac_captureWindowImage(const Napi::CallbackInfo &info) {
  return info.Env().Null();  // [E] 未授权屏录恒 null
}""",
    """// [批次 pip-methods-final] 官方 CaptureWindowImage worker（0x14c38 起；Execute 段
// 0x14d80-0x14e60）同步形态复刻：argc<3 → quality=0.55（[S] 立即数
// 0x3fe3333333333333）；format=arg1 Utf8Value（缺省空串→EncodeImageData png 分支
// [S] misc-review 0x2b00c 族）；主路径=惰性 dlsym CGWindowListCreateImage（官方
// __cxa_guard 0x14f80 + dlsym 0x14f94；CGRectNull+option 0x8 kCGWindowListOption
// IncludingWindow+imageOption 1 kCGWindowImageBoundsIgnoreFraming 0x14dc8）；
// 符号缺失（未来 macOS 移除）或返 null（本机无 TCC 屏录授权）→
// DroraCaptureWindowImageViaSC(windowId,5.0,0,"",&rect)（[E] 0x14e04 调用参数逐个：
// fmov d0,#5.0/w1=0/空串/nullptr lease）→ EncodeImageData→base64 字符串。探针
//（2026-11-21 双 addon 8 形态）：垃圾参/不存在 wid 全 null 无 TypeError——参数面
// 从宽（非 number wid→0→两链皆 null）。[I] 成功分支（自属窗）本机不可观测对照。
static std::string AxEncodeImageDataBase64(CGImageRef image, const std::string &format,
                                           double quality);  // 前向（misc-review 段定义）
static CGImageRef DroraCaptureWindowImageViaSC(uint32_t windowId, double timeoutSeconds,
                                               int32_t pid, const std::string &bundle,
                                               CGRect *outRect);  // 前向（④ OneShot 段定义）
Napi::Value Mac_captureWindowImage(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  uint32_t windowId = 0;
  if (info.Length() >= 1 && info[0].IsNumber()) {
    const double d = info[0].As<Napi::Number>().DoubleValue();
    if (d == d && d >= 0.0 && d < 4294967296.0) windowId = (uint32_t)d;  // [I] 截断窗从宽
  }
  std::string format;
  if (info.Length() >= 2 && info[1].IsString())
    format = info[1].As<Napi::String>().Utf8Value();
  double quality = 0.55;  // [S] 0x14d94 默认
  if (info.Length() >= 3 && info[2].IsNumber())
    quality = info[2].As<Napi::Number>().DoubleValue();
  static CGImageRef (*cgWindowListCreateImage)(CGRect, CGWindowListOption, CGWindowID,
                                               CGWindowImageOption) = nullptr;
  static bool cgResolved = false;  // [E] __cxa_guard 惰性解析同构（0x14f88）
  if (!cgResolved) {
    cgResolved = true;
    cgWindowListCreateImage =
        (CGImageRef (*)(CGRect, CGWindowListOption, CGWindowID, CGWindowImageOption))dlsym(
            RTLD_DEFAULT, "CGWindowListCreateImage");
  }
  CGImageRef image = nullptr;
  if (cgWindowListCreateImage != nullptr)
    image = cgWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                    (CGWindowID)windowId, kCGWindowImageBoundsIgnoreFraming);
  if (image == nullptr) {
    CGRect rect = CGRectNull;
    image = DroraCaptureWindowImageViaSC(windowId, 5.0, 0, std::string(), &rect);  // [E] 0x14e04
  }
  if (image == nullptr) return env.Null();
  const std::string b64 = AxEncodeImageDataBase64(image, format, quality);
  CGImageRelease(image);
  return b64.empty() ? env.Null()   // [I] encode 失败面官方未探（无 TCC 不可达）
                     : (Napi::Value)Napi::String::New(env, b64);
}""",
)


def main() -> int:
    with open(TARGET, "r", encoding="utf-8", newline="") as f:
        src = f.read()
    failures = []
    for name, old, new in EDITS:
        if old not in src:
            failures.append(name)
            continue
        if src.count(old) != 1:
            failures.append(f"{name}(非唯一:{src.count(old)})")
            continue
        src = src.replace(old, new)
    if failures:
        print("PATCH FAILED 锚未命中/非唯一：")
        for n in failures:
            print("  -", n)
        return 1
    with open(TARGET, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {TARGET}: {len(EDITS)} 锚全中")
    return 0


if __name__ == "__main__":
    sys.exit(main())
