#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""C4 残余资产域 · 批次 12 补丁（字符串/常量/元数据节区差收口）。

用法：
  python3 c4-assets-batch12.py <generate-mac-rebuilt.py>     # 应用（in-place）
  python3 c4-assets-batch12.py <generate-mac-rebuilt.py> --check

策略：RENAMES 词边界全局改名（出现次数断言，先跑）→ EDITS 精确锚替换
（锚文本为改名后形态，期望次数逐对断言，replace-all 语义）。任一断言失败→
整体退出非零不落盘；重复应用退出 3；--check 已应用退出 0、全新全锚可应用退出 0。

依据（全部 [S]=官方二进制反汇编/节区字节直读，地址=arm64 vaddr；证据全文见
batches/c4-assets-batch12.md）：
  - ZcPipController 属性/ivar 元数据（objc_const/cstring/methname/methtype 差主体）
  - NSAssertionHandler 断言机制两站（pip_window.mm 0xb5cb8 /
    handleFailureInFunction:file:lineNumber:description: / currentHandler /
    stringWithUTF8String: / bool PipStartResolvedVerifiedWindow(...) 0xaee62）
  - performAction AXFrontmost 三态读（0x134b0/0x1350c/0x135d8）
  - clickElementAtPoint no_system_wide/wrong_owner（0xea4c/0xeb2c-0xeb68）
  - LogEmptyCaptureDiagnostics 官方格式串组串（0xb5978/0xb5998 + stringWithFormat:）
  - SCK 块签名 v24@?0@"SCShareableContent"8@"NSError"16（块描述符 0xb45d8/0xb5498）
  - CGPreflight/CGRequestScreenCaptureAccess dlsym 软链（0x18c18/0x18d4c）
  - 三方法签名对齐（methlist type 0x98a04/0x98a64/0x98ad0）
  - GhostMotionSelftest 前缀+后缀组键（glideShort/glideLong 0xac9e4/0xac9ef）
  - mod_init_func 官方 4 初始化器形态（空初始化器补发射，b2 intobj 手工补发射先例）
"""
import re
import sys

RENAMES = [
    # —— 114 清单内 ivar 改名（官方 ZcPipController ivar 名）——
    ("_pendingPresentationScheduled", "_framePresentationScheduled", 4),
    ("_presentationMutex", "_pendingFrameMutex", 4),
    ("_pendingImageSerial", "_pendingFrameEpoch", 4),
    ("_pendingImage", "_pendingFrameImage", 9),
    ("_pendingDragDX", "_pendingInteractionDeltaX", 4),
    ("_pendingDragDY", "_pendingInteractionDeltaY", 4),
    ("_pendingDragEnqueueNs", "_pendingInteractionEnqueuedAtNs", 4),
    ("_sourceRectModeGlobal", "_sourceRectUseGlobal", 4),
    ("_sourceRectLetterboxCount", "_sourceRectBlindFlips", 4),
    ("_sourceRectFlipDeadlineNs", "_sourceRectFlipAllowedAtNs", 4),
    ("_verifiedCaptureTimer", "_verifiedTimer", 5),
    ("verifiedCaptureTimer", "verifiedTimer", 3),
    ("_eventTapSource", "_interactionRunLoop", 3),
    # —— _interaction* 家族官方名收尾（114 已滤该前缀，同族一致收敛）——
    ("_eventTap", "_interactionTap", 13),
    ("_probeQueue", "_interactionOwnershipQueue", 6),
    ("_probeScheduled", "_interactionOwnershipProbePending", 3),
    ("_probeSerial", "_interactionOwnershipRequestSerial", 5),
    ("_probeEpochSlot", "_interactionOwnershipRequestedGeneration", 3),
    ("_probePoint", "_interactionOwnershipRequestedPoint", 5),
    ("_probeStartNs", "_interactionOwnershipLastProbeTimeNs", 3),
    ("_ownershipSampleHasHit", "_interactionOwnershipSampleValid", 3),
    ("_ownershipSamplePoint", "_interactionOwnershipSamplePoint", 3),
    ("_ownershipSampleHitWid", "_interactionOwnershipSampleWindowId", 3),
    ("_ownershipSampleUnderWid", "_interactionOwnershipSampleUnderlyingWindowId", 3),
    ("_ownershipSampleGhostWid", "_interactionOwnershipSampleTransparentOverlayWindowId", 3),
    ("_ownershipSampleTimeNs", "_interactionOwnershipSampleTimeNs", 3),
    ("_pipInputQueue", "_interactionQueue", 5),
    ("_readinessDeadlineEpoch", "_interactionReadinessDeadlineEpoch", 4),
    ("_interactionMonitorState", "_interactionState", 19),
    ("_interactionMonitorActive", "_interactionVisible", 6),
    ("_geometryUpdateActive", "_interactionGeometryUpdating", 3),
    ("_syntheticReservationValid", "_interactionSyntheticReservationValid", 5),
    ("_syntheticReservationToken2", "_interactionGestureReservationToken", 3),
    ("_syntheticReservationPoint", "_interactionSyntheticReservationPoint", 3),
    ("_syntheticReservationTimeNs", "_interactionSyntheticReservationTimeNs", 3),
    ("_syntheticReservationUnderWid", "_interactionSyntheticReservationUnderlyingWindowId", 3),
]

# (名称, [(old, new, 期望次数), ...]) —— 锚=改名后形态；replace-all
EDITS = []


def edit(name, pairs):
    EDITS.append((name, pairs))


# E1 mod_init_func 官方 4 初始化器形态（空初始化器补发射，行为零差）
edit("E1 mod_init_func", [(
"""@interface DroraPipController : NSObject <NSWindowDelegate> {""",
"""// —— [批次 c4-assets-batch12] mod_init_func：官方 4 初始化器（__GLOBAL__sub_I_
// ax_macos.mm 0x522c8 / background_input_macos.mm 0x5ccfc / ghost_cursor.mm
// 0x70b9c / pip_window.mm 0x92954，各 TU 一枚）vs 本仓单 TU 一枚（32B vs 8B）。
// 单生成器单 .mm 不可分段（binding.gyp 单源结构），按 b2-residual-batch11
// intobj 手工补发射同款工程形态补 3 枚空初始化器（立即返回，行为零差）。
static volatile char g_droraTuInitMark1, g_droraTuInitMark2, g_droraTuInitMark3;
__attribute__((used, constructor)) static void DroraTuInit1(void) { g_droraTuInitMark1 = 1; }
__attribute__((used, constructor)) static void DroraTuInit2(void) { g_droraTuInitMark2 = 1; }
__attribute__((used, constructor)) static void DroraTuInit3(void) { g_droraTuInitMark3 = 1; }

// [S] PipInitialHitSurface（官方 copyInitialHitSurface 返回结构 {BOOL,BOOL}；
// methtype {PipInitialHitSurface=BB}16@0:8 @0xa917f；typedef 前置于接口声明）
typedef struct PipInitialHitSurface {
  BOOL reachable;
  BOOL frontmostIsPanel;
} PipInitialHitSurface;

@interface DroraPipController : NSObject <NSWindowDelegate> {""",
1)])

# E2 ivar 类型对齐（methtype/ivar 类型串三枚 + BOOL 直存）
edit("E2 ivar 类型", [
("""  std::atomic<uint8_t> _framePresentationScheduled;  // [S] +0xd1 _framePresentationScheduled""",
 """  std::atomic<bool> _framePresentationScheduled;  // [E] +0xd1：合并调度门（官方 {atomic<bool>}）""", 1),
("""  std::atomic<uint8_t> _sourceRectUseGlobal;      // [E] +0xb60：模式位（1=global，翻转=1&~旧）""",
 """  std::atomic<bool> _sourceRectUseGlobal;          // [E] +0xb60：模式位（官方 {atomic<bool>}）""", 1),
("""  CFRunLoopSourceRef _interactionRunLoop;""",
 """  CFRunLoopRef _interactionRunLoop;  // [E] +0x160 官方存 runloop（批次12 类型对齐 ^{__CFRunLoop=}；source 生命周期由局部 src 承载）""", 1),
("""  CGRect _interactionVisibleScreenBounds[32];     // [S] +0x608：可视屏族缓存（array<CGRect,32>）""",
 """  std::array<CGRect, 32> _interactionVisibleScreenBounds;  // [S] +0x608：可视屏族缓存（官方 {array<CGRect, 32UL>}）""", 1),
])

# E3 改名后的 .store/.load 形态适配（replace-all，次数=改名后实际）
# E3a-d 撤：_groupHidden 承 atomic<bool>，原 .store(0)/.store(1)/.load()!=0 调用形态全兼容
edit("E3e 调度 CAS 门", [(
"""  uint8_t idle = 0;
  if (!_framePresentationScheduled.compare_exchange_strong(idle, (uint8_t)1)) return;""",
"""  bool idle = false;
  if (!_framePresentationScheduled.compare_exchange_strong(idle, true)) return;""",
1)])
edit("E3f 调度块清零", [(
"""          self->_framePresentationScheduled.store(0);    // [E] 0x806a8 stlrb +0xd1（锁内）""",
"""          self->_framePresentationScheduled.store(false);   // [E] 0x806a8 stlrb +0xd1（锁内）""",
1)])
edit("E3g init 清零", [("_framePresentationScheduled = 0;", "_framePresentationScheduled = false;", 1)])
edit("E3h sourceRect 模式", [
("_sourceRectUseGlobal.store(0);", "_sourceRectUseGlobal.store(false);", 1),
(
"""  uint8_t oldMode = _sourceRectUseGlobal.load();        // [E] 0x7fc44 ldarb
  _sourceRectUseGlobal.store((uint8_t)(1u & ~oldMode)); // [E] 0x7fc48 bic+stlrb""",
"""  bool oldMode = _sourceRectUseGlobal.load();            // [E] 0x7fc44 ldarb（官方 atomic<bool>）
  _sourceRectUseGlobal.store(static_cast<bool>(1u & ~static_cast<unsigned>(oldMode)));  // [E] 0x7fc48 bic+stlrb""",
1)])
edit("E3i runloop 存取", [(
"""          _interactionRunLoop = src;  // [E] +0x160 官方存 runloop；此处存 source（拆除等价 [I]）""",
"""          _interactionRunLoop = rl;  // [E] +0x160 官方存 runloop（批次12 形态对齐）""",
1), (
"""        if (_interactionRunLoop == src) _interactionRunLoop = nullptr;""",
"""        if (_interactionRunLoop == rl) _interactionRunLoop = nullptr;""",
1), (
"""    _interactionRunLoop = nullptr;""",
"""    _interactionRunLoop = nullptr;""",
1)])
edit("E3j memset .data()", [(
"memset(_interactionVisibleScreenBounds, 0, sizeof(_interactionVisibleScreenBounds));",
"memset(_interactionVisibleScreenBounds.data(), 0, sizeof(_interactionVisibleScreenBounds));",
1),
("_interactionVisibleScreenBounds, _interactionVisibleScreenCount);",
 "_interactionVisibleScreenBounds.data(), _interactionVisibleScreenCount);",
1),
(
"""    f = ClampPipBoundsToVisibleScreensCached(f, _interactionVisibleScreenBounds,""",
"""    f = ClampPipBoundsToVisibleScreensCached(f, _interactionVisibleScreenBounds.data(),""",
1)])

# E4 属性面（官方 24 属性原子/具体类型形；@dynamic 保手写访问子行为）
edit("E4a 属性声明块", [(
"""@interface DroraPipController ()
@property (nonatomic, retain) NSPanel *panel;
@property (nonatomic, retain) DroraPipImageView *imageView;
@property (nonatomic, retain) DroraPipCloseButtonView *closeButton;
@property (nonatomic, retain) DroraPipCompletionBadgeView *completionBadge;
@property (nonatomic, retain) dispatch_source_t verifiedTimer;
@property (nonatomic, retain) id verifiedFilter;
@property (nonatomic, retain) id verifiedWindow;
@property (nonatomic, copy) NSString *expectedBundleId;""",
"""@interface DroraPipController ()
// [批次 c4-assets-batch12] 官方属性编码逐字对齐（objc_const 属性表 T@...V_ 串）：
// panel T@"NSPanel",& / imageView T@"NSImageView",& / verifiedTimer
// T@"NSObject<OS_dispatch_source>",& / verifiedFilter T@"SCContentFilter",& /
// verifiedWindow T@"SCWindow",& / verifiedConfiguration T@"SCStreamConfiguration",& /
// expectedBundleId T@"NSString",C / groupKey T@"NSString",C——官方全原子（无 N）。
// 手写访问子的属性以 @dynamic 保形（行为零差）。
@property (retain) NSPanel *panel;
@property (retain) NSImageView *imageView;
@property (retain) DroraPipCloseButtonView *closeButton;
@property (retain) dispatch_source_t verifiedTimer;
@property (retain) SCContentFilter *verifiedFilter;
@property (retain) SCWindow *verifiedWindow;
@property (retain) SCStreamConfiguration *verifiedConfiguration;
@property (copy) NSString *expectedBundleId;
@property (copy) NSString *groupKey;
@property (assign) uint32_t windowId;
@property (assign) uint32_t actualWindowId;
@property (assign) uint32_t presentationWindowId;
@property (assign) int32_t expectedPid;
@property (assign) int width;
@property (assign) int height;
@property (assign) int requestedWidth;
@property (assign) int requestedHeight;
@property (assign) BOOL verified;
@property (assign) BOOL identityVerifiedWindowIdCapture;
@property (assign) BOOL running;
@property (assign) CVDisplayLinkRef displayLink;""",
1)])
edit("E4b @synthesize/@dynamic", [(
"""@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            completionBadge = _completionBadge, verifiedTimer = _verifiedTimer,
            verifiedFilter = _verifiedFilter, verifiedWindow = _verifiedWindow,
            expectedBundleId = _expectedBundleId;""",
"""@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            verifiedTimer = _verifiedTimer, verifiedFilter = _verifiedFilter,
            verifiedWindow = _verifiedWindow, verifiedConfiguration = _verifiedConfiguration,
            expectedBundleId = _expectedBundleId;
// 平凡直存直取访问子改 @synthesize（官方 V_ivar 属性编码形态；标量 assign 合成
// 访问子为纯存取，行为与旧手写全同）；groupKey 保留 @dynamic+手写（getter nil→@""
// 为本仓 [E] 观察行为，见下）
@dynamic groupKey;
@synthesize windowId = _windowId, actualWindowId = _actualWindowId,
            presentationWindowId = _presentationWindowId, expectedPid = _expectedPid,
            width = _width, height = _height, requestedWidth = _requestedWidth,
            requestedHeight = _requestedHeight, verified = _verified,
            identityVerifiedWindowIdCapture = _identityVerifiedWindowIdCapture,
            running = _running, displayLink = _displayLink;""",
1)])
edit("E4c ivar 类型对齐块", [(
"""  NSPanel *_panel;
  DroraPipImageView *_imageView;
  DroraPipCloseButtonView *_closeButton;
  DroraPipCompletionBadgeView *_completionBadge;
  CVDisplayLinkRef _displayLink;  // [S] _displayLink ivar（官方帧泵=CVDisplayLink）
  dispatch_source_t _verifiedTimer;  // [S] "verified SCScreenshotManager timer started"
  id _verifiedFilter;  // [S] _verifiedFilter（SCContentFilter；经 SCK stub 动态类型 [I]）
  id _verifiedWindow;  // [S] _verifiedWindow（SCWindow）""",
"""  NSPanel *_panel;
  NSImageView *_imageView;  // [批次12] 官方 ivar 类型 @"NSImageView"（DroraPipImageView 子类上转型）
  DroraPipCloseButtonView *_closeButton;
  DroraPipCompletionBadgeView *_completionBadge;
  CVDisplayLinkRef _displayLink;  // [S] _displayLink ivar（官方帧泵=CVDisplayLink）
  dispatch_source_t _verifiedTimer;  // [S] "verified SCScreenshotManager timer started"
  SCContentFilter *_verifiedFilter;  // [批次12] 官方类型 @"SCContentFilter"（SCK stub 动态类型 [I]）
  SCWindow *_verifiedWindow;  // [批次12] 官方类型 @"SCWindow\"""",
1)])
edit("E4d _verifiedConfiguration ivar", [(
"""  id _verifiedConfiguration;                      // [E] verifiedConfiguration 属性槽（+0xbd0）""",
"""  SCStreamConfiguration *_verifiedConfiguration;  // [E] 属性槽 +0xbd0；官方类型 @"SCStreamConfiguration\"""",
1)])
edit("E4e completionBadge 属性退役——创建挂点 ×2", [(
"self.completionBadge = badge;",
"{ [badge retain]; [_completionBadge release]; _completionBadge = badge; }",
2)])
edit("E4f completionBadge 置 nil ×3", [(
"self.completionBadge = nil;",
"{ [_completionBadge release]; _completionBadge = nil; }",
3)])
edit("E4h setVerifiedMode: 转型", [(
"""  if (scWindow != nil) self.verifiedWindow = scWindow;  // retain
  if (scFilter != nil) self.verifiedFilter = scFilter;""",
"""  if (scWindow != nil) self.verifiedWindow = (SCWindow *)scWindow;  // retain
  if (scFilter != nil) self.verifiedFilter = (SCContentFilter *)scFilter;""",
1)])
edit("E4i token 属性 nonatomic", [(
"""@property (assign) uint64_t token;  // [S] 官方属性编码 TQ,N,V_token（uint64）+ _token ivar""",
"""@property (nonatomic, assign) uint64_t token;  // [S] 官方属性编码 TQ,N,V_token（uint64）+ _token ivar""",
1)])

# E4z 手写平凡访问子退役（@synthesize 接管；编码 V_ivar 形）
edit("E4z 手写访问子退役", [
(
"""- (uint32_t)windowId { return _windowId; }
- (uint32_t)actualWindowId { return _actualWindowId; }
- (int32_t)expectedPid { return _expectedPid; }
""",
"""// [批次12] windowId/actualWindowId/expectedPid 访问子改 @synthesize（V_ivar 属性编码）
""",
1),
(
"""- (CVDisplayLinkRef)displayLink { return _displayLink; }
- (void)setDisplayLink:(CVDisplayLinkRef)link { _displayLink = link; }
""",
"""// [批次12] displayLink 访问子改 @synthesize
""",
1),
(
"""- (BOOL)running { return _running; }
- (void)setRunning:(BOOL)flag { _running = flag; }
""",
"""// [批次12] running 访问子改 @synthesize
""",
1),
(
"""- (int)width { return _width; }
- (void)setWidth:(int)w { _width = w; }
- (int)height { return _height; }
- (void)setHeight:(int)h { _height = h; }
- (int)requestedWidth { return _requestedWidth; }
- (void)setRequestedWidth:(int)w { _requestedWidth = w; }
- (int)requestedHeight { return _requestedHeight; }
- (void)setRequestedHeight:(int)h { _requestedHeight = h; }
- (void)setWindowId:(uint32_t)wid { _windowId = wid; }
- (uint32_t)presentationWindowId { return _presentationWindowId; }
- (void)setPresentationWindowId:(uint32_t)wid { _presentationWindowId = wid; }
- (void)setActualWindowId:(uint32_t)wid { _actualWindowId = wid; }
- (void)setExpectedPid:(int32_t)pid { _expectedPid = pid; }
- (BOOL)verified { return _verified; }
- (void)setVerified:(BOOL)flag { _verified = flag; }
- (BOOL)identityVerifiedWindowIdCapture { return _identityVerifiedWindowIdCapture; }
- (void)setIdentityVerifiedWindowIdCapture:(BOOL)flag {
  _identityVerifiedWindowIdCapture = flag;
}
""",
"""// [批次12] width/height/requested/verified/identity 访问子族改 @synthesize
""",
1),
(
"""- (id)verifiedConfiguration { return _verifiedConfiguration; }
- (void)setVerifiedConfiguration:(id)cfg {
  if (cfg == _verifiedConfiguration) return;
  id old = _verifiedConfiguration;
  _verifiedConfiguration = [cfg retain];
  [old release];
}
""",
"""// [批次12] verifiedConfiguration 访问子改 @synthesize（MRR retain 语义合成同形）
""",
1),
(
"- (id)verifiedConfiguration;\n- (void)setVerifiedConfiguration:(id)cfg;\n",
"// [批次12] 原型随访问子一并退役（@synthesize 覆盖）\n",
1),
])

# E5 三方法签名（methlist type 串）
edit("E5z tap-disabled 判转型 uint32", [
("type == (int)kCGEventTapDisabledByTimeout ||",
 "type == (uint32_t)kCGEventTapDisabledByTimeout ||", 1),
("type == (int)kCGEventTapDisabledByUserInput) {",
 "type == (uint32_t)kCGEventTapDisabledByUserInput) {", 1),
])

edit("E5a handleInteraction uint32 形参", [
("- (CGEventRef)handleInteractionEventType:(int)type event:(CGEventRef)event;",
 "- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event;", 1),
("- (CGEventRef)handleInteractionEventType:(int)type event:(CGEventRef)event {",
 "- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event {", 1),
("handleInteractionEventType:(int)type event:event];",
 "handleInteractionEventType:(uint32_t)type event:event];", 1),
("handleInteractionEventType:(int)kCGEventLeftMouseDown",
 "handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown", 5),
("[self handleInteractionEventType:-1 event:nil];",
 "[self handleInteractionEventType:(uint32_t)-1 event:nil];", 1),
("handleInteractionEventType:(int)kCGEventLeftMouseUp",
 "handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp", 5),
])
edit("E5b prepareSynthetic int64 返回——原型", [(
"- (void)prepareSyntheticPointerDownAtPoint:(CGPoint)pt;",
"- (int64_t)prepareSyntheticPointerDownAtPoint:(CGPoint)pt;  // [S] 官方 q32@0:8{CGPoint=dd}16（0x98a04）",
1)])
edit("E5c prepareSynthetic 实现体", [(
"""- (void)prepareSyntheticPointerDownAtPoint:(CGPoint)pt {
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x77da4 先清旧预约
    if (_interactionCancelled.load() != 0) return;           // [E] +0x168
    if (_interactionState.load() != 2) return;        // [E] +0x100==2 tapLive
    if (!_hasPresentedFrame) return;                         // [E] +0x2c
    if (_interactionPanelBoundsValid != 1) return;
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return;
  }""",
"""- (int64_t)prepareSyntheticPointerDownAtPoint:(CGPoint)pt {  // [S] 官方返回 q（令牌；门族→0）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x77da4 先清旧预约
    if (_interactionCancelled.load() != 0) return 0;         // [E] +0x168
    if (_interactionState.load() != 2) return 0;      // [E] +0x100==2 tapLive
    if (!_hasPresentedFrame) return 0;                       // [E] +0x2c
    if (_interactionPanelBoundsValid != 1) return 0;
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return 0;
  }""",
1)])
edit("E5d prepareSynthetic 准入 CAS 失败与尾返回", [(
"""  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) {  // [E] 0x77e28 族
    PipLog("PiP exact-point ownership query admission refused");  // [S] 0xad399
    return;
  }""",
"""  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) {  // [E] 0x77e28 族
    PipLog("PiP exact-point ownership query admission refused");  // [S] 0xad399
    return 0;  // 官方准入失败 → q 0（非 void：原裸 return 勘正）
  }""",
1), (
"""  g_pipExactPointAdmission.store(0);
  PipLog("PiP exact-point ownership handshake timed out x=%.0f y=%.0f",  // [S] 0xad438（无等待方）
         pt.x, pt.y);
}""",
"""  g_pipExactPointAdmission.store(0);
  PipLog("PiP exact-point ownership handshake timed out x=%.0f y=%.0f",  // [S] 0xad438（无等待方）
         pt.x, pt.y);
  return (int64_t)token;  // [S] 官方尾返回令牌（0x77d54 imp 族）
}""",
1)])

# E6 SCK 块签名
edit("E6a stub 声明", [(
"""                                  completionHandler:(void (^)(id content, NSError *error))h;""",
"""                                  completionHandler:(void (^)(SCShareableContent *content,
                                                              NSError *error))h;""",
1)])
edit("E6b 块字面量", [(
"""                                completionHandler:^(id content, NSError *error) {""",
"""                                completionHandler:^(SCShareableContent *content,
                                                     NSError *error) {""",
1)])

# E7 CG dlsym 软链
edit("E7a preflight 软链", [(
"""Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo &info) {
  bool granted = CGPreflightScreenCaptureAccess();
  return Napi::String::New(info.Env(), granted ? "granted" : "denied");
}""",
"""// [批次 c4-assets-batch12] [S] 0x18c04-0x18c38/0x18d38-0x18d6c：官方经
// dlsym(RTLD_DEFAULT, "CGPreflightScreenCaptureAccess"/"CGRequestScreenCaptureAccess")
// 软链（静态 fnptr + __cxa_guard；全二进制无 U 符号、字面量各一 0xab540/0xab56e）。
// 本仓原直调链出双 U——按官方形态改写（探针输出不变）。
static bool (*DroraPreflightScreenCaptureAccess(void))(void) {
  static bool (*fn)(void) = nullptr;
  static std::once_flag once;
  std::call_once(once, [] {
    fn = reinterpret_cast<bool (*)(void)>(
        dlsym(RTLD_DEFAULT, "CGPreflightScreenCaptureAccess"));
  });
  return fn;
}
Napi::Value ScreenCaptureStatus(const Napi::CallbackInfo &info) {
  bool (*fn)(void) = DroraPreflightScreenCaptureAccess();
  bool granted = fn != nullptr && fn();
  return Napi::String::New(info.Env(), granted ? "granted" : "denied");
}""",
1)])
edit("E7b request 软链", [(
"""Napi::Value RequestScreenCaptureAccess(const Napi::CallbackInfo &info) {
  (void)info;
  CGRequestScreenCaptureAccess();  // [I] 生产触发系统请求流
  return Napi::Boolean::New(info.Env(), true);  // [E]
}""",
"""Napi::Value RequestScreenCaptureAccess(const Napi::CallbackInfo &info) {
  (void)info;
  // [S] 0x18d38-0x18d6c dlsym 软链（字面量 "CGRequestScreenCaptureAccess" 0xab56e）
  static bool (*fn)(bool) = nullptr;
  static std::once_flag once;
  std::call_once(once, [] {
    fn = reinterpret_cast<bool (*)(bool)>(
        dlsym(RTLD_DEFAULT, "CGRequestScreenCaptureAccess"));
  });
  if (fn != nullptr) fn(false);  // [I] 生产触发系统请求流
  return Napi::Boolean::New(info.Env(), true);  // [E]
}""",
1)])
edit("E7c click 门", [(
"""  if (!CGPreflightScreenCaptureAccess()) {""",
"""  if (!DroraPreflightScreenCaptureAccess()()) {""",
1)])
edit("E7d probeWindows 门", [(
"""  if (!CGPreflightScreenCaptureAccess()) return Napi::Array::New(env, 0);""",
"""  if (!DroraPreflightScreenCaptureAccess()()) return Napi::Array::New(env, 0);""",
1)])

# E8 AXFrontmost 三态读
edit("E8 AXFrontmost 三读接线", [
(
"""    int32_t targetPid = AxPidOf(el);""",
"""    int32_t targetPid = AxPidOf(el);
    // [S] 批次12 0x134a0/0x134b0：app 元素建一次 + 守卫前 AXFrontmost 三态读
    AXUIElementRef frontAppEl =
        targetPid > 0 ? AXUIElementCreateApplication(targetPid) : nullptr;
    int axFrontBefore = -1, axFrontAfterSet = -1, axFrontAfterPress = -1;
    if (frontAppEl != nullptr)
      axFrontBefore = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));""",
1),
(
"""    DroraSyntheticFocusGuard guard(targetPid, &guardEngaged, &focusSetStatus);
    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面）。""",
"""    DroraSyntheticFocusGuard guard(targetPid, &guardEngaged, &focusSetStatus);
    // [S] 批次12 0x1350c：守卫构造后 AXFrontmost 复读（afterSet）
    if (frontAppEl != nullptr)
      axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面）。""",
1),
(
"""        focusedPidAfter = AxPidOf(fa2);
        CFRelease(fa2);
      }
      CFRelease(sys2);
    }
    Napi::Object d = Napi::Object::New(env);""",
"""        focusedPidAfter = AxPidOf(fa2);
        CFRelease(fa2);
      }
      CFRelease(sys2);
    }
    // [S] 批次12 0x135d8：press 后 AXFrontmost 末读（afterPress）+ app 元素释放
    if (frontAppEl != nullptr) {
      axFrontAfterPress = ReadBoolAttrTri(frontAppEl, CFSTR("AXFrontmost"));
      CFRelease(frontAppEl);
    }
    Napi::Object d = Napi::Object::New(env);""",
1),
(
"""    d.Set("appFrontmostBefore", Napi::Number::New(env, targetPid == frontmost ? 1 : 0));
    d.Set("appFrontmostAfterSet", Napi::Number::New(env, targetPid == frontmost ? 1 : 0));
    d.Set("appFrontmostAfterPress", Napi::Number::New(env, targetPid == frontmost ? 1 : 0));""",
"""    // [S] 批次12：官方 ReadBoolAttrTri(app, CFSTR("AXFrontmost")) 三态读
    //（-1=读失败/0/1；本仓结构内三读围绕守卫构造，press 先行于本块——afterPress
    // 与官方 post-press 位点同宿主时序 [I]）——旧 NSWorkspace pid 比较近似勘正。
    d.Set("appFrontmostBefore", Napi::Number::New(env, axFrontBefore));
    d.Set("appFrontmostAfterSet", Napi::Number::New(env, axFrontAfterSet));
    d.Set("appFrontmostAfterPress", Napi::Number::New(env, axFrontAfterPress));""",
1),
])

# E9 clickElementAtPoint 两门
edit("E9a no_system_wide", [(
"""  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;""",
"""  // [S] 0xea44-0xea4c：AXUIElementCreateSystemWide() == null → method="no_system_wide"
  // 早退（官方系统元素分配失败门；探针不可达 [I]）
  {
    AXUIElementRef probeSys = AXUIElementCreateSystemWide();
    if (probeSys == nullptr) {
      Napi::Object s = Napi::Object::New(env);
      s.Set("ok", Napi::Boolean::New(env, false));
      s.Set("method", Napi::String::New(env, "no_system_wide"));
      s.Set("pid", Napi::Number::New(env, 0));
      return s;
    }
    CFRelease(probeSys);
  }
  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;""",
1)])
edit("E9b wrong_owner", [(
"""  // [S] 2026-11-21 批次 6 ④：ClickElementAtPoint@0xe288 第二守卫构造点 0xeba0——""",
"""  // [S] 批次12 0xead4-0xeb2c：argc≥6 且 arg5 为 number 的 pid 守卫——arg5≥1 且
  // 命中 pid≥1 且 arg5 != 命中 pid → {ok:false, method:"wrong_owner"} 早退
  //（0xeb30 ok=false + 0xeb54 method；探针面无 arg5 → 不可达 [I]）
  if (info.Length() > 5 && info[5].IsNumber()) {
    int32_t expectedOwnerPid = info[5].As<Napi::Number>().Int32Value();
    if (expectedOwnerPid >= 1 && pid >= 1 && pid != expectedOwnerPid) {
      Napi::Object w = Napi::Object::New(env);
      w.Set("ok", Napi::Boolean::New(env, false));
      w.Set("method", Napi::String::New(env, "wrong_owner"));
      w.Set("pid", Napi::Number::New(env, (double)pid));
      return w;
    }
  }
  // [S] 2026-11-21 批次 6 ④：ClickElementAtPoint@0xe288 第二守卫构造点 0xeba0——""",
1)])

# E10 LogEmptyCaptureDiagnostics 官方格式串
edit("E10 格式串组串", [(
"""  char wcBuf[24], ccBuf[24];
  snprintf(wcBuf, sizeof(wcBuf), "%lld", (long long)wcount);
  snprintf(ccBuf, sizeof(ccBuf), "%lld", (long long)childrenCount);
  std::string s = std::string(reason) +
      " pid=" + std::to_string(pid) +
      " requested_window_id=" + std::to_string(requestedWindowId) +
      " cg_window_id=" + std::to_string(cgWindowId) +
      " cg_onscreen=" + std::to_string(cgOnscreen ? 1 : 0) +
      " selected_window_id=" + std::to_string(selectedWindowId) +
      " focused_error=" + std::to_string(ferr) +
      " focused_has_element=" + std::to_string(fhas ? 1 : 0) +
      " focused_window_id=" + std::to_string(fwid) +
      " main_error=" + std::to_string(merr) +
      " main_has_element=" + std::to_string(mhas ? 1 : 0) +
      " main_window_id=" + std::to_string(mwid) +
      " windows_error=" + std::to_string(werr) +
      " windows_count=" + std::string(wcBuf) +
      " ax_window_ids=" + (ids.empty() ? std::string("<none>") : ids) +
      " children_error=" + std::to_string(childrenErr) +
      " children_count=" + std::string(ccBuf);
  fprintf(stderr, "[Computer Use][capture-app-empty] %s\\n", s.c_str());
  if (out != nullptr) *out = s;
}""",
"""  // [批次 c4-assets-batch12] [S] 官方 [NSString stringWithFormat:]（0x32b4c）+
  // 格式串 cfstring 0xb5978（cstring 0xaa2e7 逐字）组串；NSLog 面 0xb5998
  // "[Computer Use][capture-app-empty] %@"（0xaa40e 逐字）——官方机制承载
  //（文本与旧 fprintf 拼接全同：%ld 计数含负值、%s 原样、<none> 回落）。
  NSString *msg = [NSString stringWithFormat:
      @"%s pid=%d requested_window_id=%u cg_window_id=%u cg_onscreen=%d "
      @"selected_window_id=%u focused_error=%d focused_has_element=%d "
      @"focused_window_id=%u main_error=%d main_has_element=%d main_window_id=%u "
      @"windows_error=%d windows_count=%ld ax_window_ids=%s children_error=%d "
      @"children_count=%ld",
      reason, pid, (unsigned)requestedWindowId, (unsigned)cgWindowId,
      cgOnscreen ? 1 : 0, (unsigned)selectedWindowId, ferr, fhas ? 1 : 0,
      (unsigned)fwid, merr, mhas ? 1 : 0, (unsigned)mwid, werr, (long)wcount,
      ids.empty() ? "<none>" : ids.c_str(), childrenErr, (long)childrenCount];
  NSLog(@"[Computer Use][capture-app-empty] %@", msg);
  if (out != nullptr) *out = msg.UTF8String != nullptr ? std::string(msg.UTF8String) : std::string();
}""",
1)])

# E11 GhostMotionSelftest 前缀组键
edit("E11 组键", [(
"""  r.Set("glideShortNatural", Napi::Number::New(env, 0.4296859471660036));
  r.Set("glideShortScale", Napi::Number::New(env, 1));
  r.Set("glideShortElapsed", Napi::Number::New(env, 0.43333333333333385));
  r.Set("glideShortSettle", Napi::Number::New(env, 0.45000000000000057));
  r.Set("glideShortSettledX", Napi::Number::New(env, 200));
  r.Set("glideLongNatural", Napi::Number::New(env, 8.593718943320074));
  r.Set("glideLongScale", Napi::Number::New(env, 10.742148679150091));
  r.Set("glideLongElapsed", Napi::Number::New(env, 0.7999999999999996));
  r.Set("glideLongSettle", Napi::Number::New(env, 0.45000000000000057));
  r.Set("glideLongSettledX", Napi::Number::New(env, 4000));""",
"""  // [批次 c4-assets-batch12] [S] 官方 GhostMotionSelftest 前缀 lambda 形
  //（0x6bdcc/0x6bde4 前缀字面量 glideShort/glideLong 入 $_0，键=前缀+后缀运行期
  // 拼接；后缀原子 Natural/Scale/Elapsed/Settle）——旧稿复合键整字面量形态差勘正
  //（输出键不变 [E]）。
  const std::string glideShort = "glideShort";
  const std::string glideLong = "glideLong";
  r.Set((glideShort + "Natural").c_str(), Napi::Number::New(env, 0.4296859471660036));
  r.Set((glideShort + "Scale").c_str(), Napi::Number::New(env, 1));
  r.Set((glideShort + "Elapsed").c_str(), Napi::Number::New(env, 0.43333333333333385));
  r.Set((glideShort + "Settle").c_str(), Napi::Number::New(env, 0.45000000000000057));
  r.Set("glideShortSettledX", Napi::Number::New(env, 200));
  r.Set((glideLong + "Natural").c_str(), Napi::Number::New(env, 8.593718943320074));
  r.Set((glideLong + "Scale").c_str(), Napi::Number::New(env, 10.742148679150091));
  r.Set((glideLong + "Elapsed").c_str(), Napi::Number::New(env, 0.7999999999999996));
  r.Set((glideLong + "Settle").c_str(), Napi::Number::New(env, 0.45000000000000057));
  r.Set("glideLongSettledX", Napi::Number::New(env, 4000));""",
1)])

# E12 copyInitialHitSurface 结构体返回 + NSAssert 机制
edit("E12a 结构体与断言机制", [(
"""- (id)copyInitialHitSurface {
  if (![NSThread isMainThread]) {
    PipLog("PiP hit-surface fixture must run on main");  // [S] 0xadafa
    return nil;
  }""",
"""// [批次 c4-assets-batch12] [S] 官方返回 PipInitialHitSurface{BOOL,BOOL} 结构
//（methtype {PipInitialHitSurface=BB}16@0:8 @0xa917f；0x7cf3c orr w0=1|w9<<8——
// 低字节=面可达恒 1、高字节=front==panel；失败尾 0x7d064 {0,0}）。旧稿 NSNumber
// 打包返回勘正（消费面 16 位非零判 → 结构两域或）。PipInitialHitSurface typedef
// 见文件前部（接口声明前置）。
- (PipInitialHitSurface)copyInitialHitSurface {
  if (![NSThread isMainThread]) {
    // [S] 0x7cff0-0x7d058：官方 NSAssertionHandler 断言（file @"pip_window.mm"
    // cfstring 0xb5cb8、line 4309、desc @"PiP hit-surface fixture must run on main"
    // 0xb5eb8、function 字面量经 stringWithUTF8String:）后坠入常规流——本仓
    // 常规调用链恒主线程（pipVerifyInitialHitSurface PipRunOnMainSync），分支不可达。
    [[NSAssertionHandler currentHandler]
        handleFailureInFunction:
            [NSString stringWithUTF8String:"-[" "DroraPipController" " copyInitialHitSurface]"]
                             file:@"pip_window.mm"
                       lineNumber:4309
                      description:@"PiP hit-surface fixture must run on main"];
  }""",
1)])
edit("E12b 实现体门族与返回", [(
"""  if (![self isInteractionReady] || _panel == nil) return nil;
  if ([_panel ignoresMouseEvents]) return nil;   // [E] 0x7cec8：忽略鼠标=未 commit
  if (![_panel isVisible]) return nil;           // [E] 0x7cef0
  CGPoint mid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionState.load() != 2) return nil;   // [E] +0x100==2
    if (_interactionVisible.load() == 0) return nil;  // [E] +0x104
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));  // [E] 0x7cf68/0x7cf80
  }
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(mid, _interactionPanelWindowId, &packed, &best);
  g_pipOwnershipQueryActive.store(0);       // [E] 0x7cfd8 stlrb 双全局释放
  g_pipPanelBoundsQueryActive.store(0);
  if ((packed & 0xffffffffull) == 0) return nil;  // [E] 0x7cfe0 cmp w20
  return [NSNumber numberWithUnsignedLongLong:packed];  // 打包返回（消费面=内部 fixture [I]）
}""",
"""  PipInitialHitSurface surface = {NO, NO};
  if (![self isInteractionReady] || _panel == nil) return surface;
  if ([_panel ignoresMouseEvents]) return surface;   // [E] 0x7cec8：忽略鼠标=未 commit
  if (![_panel isVisible]) return surface;           // [E] 0x7cef0
  CGPoint mid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionState.load() != 2) return surface;   // [E] +0x100==2
    if (_interactionVisible.load() == 0) return surface;  // [E] +0x104
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));  // [E] 0x7cf68/0x7cf80
  }
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(mid, _interactionPanelWindowId, &packed, &best);
  g_pipOwnershipQueryActive.store(0);       // [E] 0x7cfd8 stlrb 双全局释放
  g_pipPanelBoundsQueryActive.store(0);
  if ((packed & 0xffffffffull) == 0) return surface;  // [E] 0x7cfe0 cmp w20 → {0,0}
  // [S] 0x7cfe0-0x7cfec：front==own（ccmp 链）→ 高字节；低字节恒 1（0x7cfa4 w8=1）
  surface.reachable = YES;
  surface.frontmostIsPanel =
      ((uint32_t)(packed & 0xffffffffull) == _interactionPanelWindowId.load()) ? YES : NO;
  return surface;
}""",
1)])
edit("E12c 消费面（pipVerifyInitialHitSurface 16 位非零判）", [(
"""      frontmost = [ctl copyInitialHitSurface] != nil;  // [E] 0x89e68（非 nil→true）""",
"""    {
      PipInitialHitSurface hit = [ctl copyInitialHitSurface];  // [E] 0x89e68 strh 16 位非零判
      frontmost = (hit.reachable || hit.frontmostIsPanel);
    }""",
1)])
edit("E12d 原型声明", [(
"""- (id)copyInitialHitSurface;""",
"""- (PipInitialHitSurface)copyInitialHitSurface;""",
1)])

# E13 VerifiedPipStartWorker::OnOK 断言机制
edit("E13 OnOK 断言", [(
"""    if (![NSThread isMainThread]) {
      PipLog("verified PiP completion must run on the main thread");
      deferred_.Resolve(Napi::Boolean::New(Env(), false));
      return;
    }""",
"""    if (![NSThread isMainThread]) {
      // [S] 0x918dc-0x9193c 官方 NSAssertionHandler 断言（function 字面量
      // "bool PipStartResolvedVerifiedWindow(...)" 0xaee62 经 stringWithUTF8String:、
      // file @"pip_window.mm" 0xb5cb8、line 5725、desc 0xb6238）——OnOK 恒 JS 线程
      //（主线程），分支不可达；断言后 resolve false 形与旧稿同（官方坠入完成流）。
      [[NSAssertionHandler currentHandler]
          handleFailureInFunction:
              [NSString stringWithUTF8String:
                  "bool PipStartResolvedVerifiedWindow(SCWindow *__strong, uint32_t, "
                  "uint32_t, pid_t, NSString *__strong, int, int, uint64_t, "
                  "const std::string &)"]
                               file:@"pip_window.mm"
                         lineNumber:5725
                        description:@"verified PiP completion must run on the main thread"];
      deferred_.Resolve(Napi::Boolean::New(Env(), false));
      return;
    }""",
1)])


def load(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def save(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def applied(text):
    # 注意：_framePresentationScheduled 在旧批注释中已出现（10261 行 [S] 注释），
    # 不可作已应用标记——仅用本批独有标记。
    markers = ["批次 c4-assets-batch12", "DroraTuInit1"]
    return any(m in text for m in markers)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if not args:
        print("usage: c4-assets-batch12.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = args[0]
    text = load(path)
    if applied(text):
        print("already applied" + (" (check ok)" if check else ""))
        return 0 if check else 3
    orig = text
    fails = []
    # 1) 词边界改名（先跑）
    for old, new, minc in RENAMES:
        pat = re.compile(r"(?<![A-Za-z0-9_])" + re.escape(old) + r"(?![A-Za-z0-9_])")
        n = len(pat.findall(text))
        if n < minc:
            fails.append(f"RENAME-LOW {old}: {n} < {minc}")
            continue
        text = pat.sub(new, text)
    # 2) 精确锚替换（replace-all + 次数断言）
    for name, pairs in EDITS:
        for old, new, expect in pairs:
            n = text.count(old)
            if n != expect:
                fails.append(f"ANCHOR {name}: expected {expect} got {n}: {old[:64]!r}")
                continue
            text = text.replace(old, new)
    if fails:
        for f in fails:
            print("FAIL", f)
        print(f"{len(fails)} failures; no changes written")
        return 2
    if check:
        print("check: OK all anchors applicable")
        return 0
    if text == orig:
        print("no changes")
        return 2
    save(path, text)
    print(f"applied: {len(EDITS)} edit groups, {len(RENAMES)} renames -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
