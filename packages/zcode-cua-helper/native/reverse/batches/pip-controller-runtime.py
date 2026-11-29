#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次：PiP 控制器运行时方法（pip-controller-runtime）

域范围：DroraPipController 官方独有方法差集·运行时组——
  interaction monitor 状态机（tap 后台队列化+100ms 泵循环+退休 fail，0→1→2 CAS/SWAP 拓扑）、
  ownership probe（pip.ownership.probe 真 os_signpost 族+门族+100ms 限速/250ms 重探）、
  displayLink 帧驱动（enqueueImageForPresentation 单槽串行门+schedulePendingPresentation 合并调度）、
  verified 残段（refreshVerifiedCaptureSource/refreshVerifiedCompositeWindow/
  releaseVerifiedCaptureResourcesOffMain/createPanelForVerifiedMode/start 三入口/
  adaptSourceRectModeFromFrame）。
锚文本以生成器 8007 行基线为准；每处 assert 失败非零退出并打印锚名。
证据纪律：[S]=官方二进制 strings/符号逐字；[E]=反汇编逐条；[I]=证据族推断。
"""

import sys

PATCHES = []


def patch(name, anchor, replacement, count=1):
    PATCHES.append((name, anchor, replacement, count))


# ============ A1. ivar 块扩展（probe/sample/预约/pending-presentation 族） ============
A1_ANCHOR = """  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d"
  std::atomic<uint8_t> _verifiedStopping;         // [I] 预算熔断只记一次守卫
}"""
A1_NEW = """  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d"
  std::atomic<uint8_t> _verifiedStopping;         // [I] 预算熔断只记一次守卫
  // ===== [批次 pip-controller-runtime] 官方独有 ivar 族（[E] 偏移=官方 ZcPipController
  // 反汇编实测，见各方法注释；语义锚=acceptsInteractionVisibilityEpoch:/probe/commit 门族）=====
  dispatch_queue_t _probeQueue;                   // [E] +0xf0：probe 250ms 重探与 tap 泵队列
  uint32_t _interactionPanelWindowId;             // [E] +0x110：commit stlr 写入（interactionPanelWindowId）
  CGRect _publishedInteractionBounds;             // [E] +0x5e0..0x5f8：commit/finish 写入的已发布面
  uint8_t _publishedBoundsValid;                  // [E] +0x600：publishing 态（commit=1/begin=0）
  uint8_t _screenSnapshot[1024];                  // [E] +0x608：commit memcpy 0x400（布局 [I]）
  void *_screenSnapshotMarker;                    // [E] +0xa08：快照非空标记（null→fail）
  uint8_t _probeScheduled;                        // [E] +0xa10：schedule 置位/probe 完成清
  uint64_t _probeSerial;                          // [E] +0xa18：schedule 自增（probe 重入比对）
  uint64_t _probeEpochSlot;                       // [E] +0xa28：schedule 写入的 interaction 世代
  CGPoint _probePoint;                            // [E] +0xa30/+0xa38
  int64_t _probeStartNs;                          // [E] +0xa40：上次 probe 起始（100ms 限速）
  uint8_t _ownershipSampleHasHit;                 // [E] +0xa48：样本含交互命中
  CGPoint _ownershipSamplePoint;                  // [E] +0xa50/+0xa58
  uint32_t _ownershipSampleHitWid;                // [E] +0xa60
  uint32_t _ownershipSampleUnderWid;              // [E] +0xa64
  uint32_t _ownershipSampleGhostWid;              // [E] +0xa68：样本点最顶自属 overlay
  int64_t _ownershipSampleTimeNs;                 // [E] +0xa70
  uint64_t _publishedInteractionCount;            // [E] +0x578：commit 条件自增
  uint8_t _geometryUpdateActive;                  // [E] +0xac0：几何更新标记（begin 清零）
  // —— 合成按下预约（[E] +0xa78..0xab8 = invalidateSyntheticPointerDownReservationLocked
  //    清零族）：纯簿记状态机——真实事件注入属外部注入方职责，本仓无任何 CGEventPost
  //    路径（安全铁律：绝不真实注入）——
  uint8_t _syntheticReservationValid;             // [E] +0xa78
  uint64_t _syntheticReservationToken;            // [E] +0xa80（arc4random_buf 生成）
  uint64_t _syntheticReservationToken2;           // [E] +0xa88
  uint64_t _syntheticReservationFlags;            // [E] +0xa90（q 双字）
  CGPoint _syntheticReservationPoint;             // [E] +0xaa0
  uint32_t _syntheticReservationUnderWid;         // [E] +0xab0
  int64_t _syntheticReservationTimeNs;            // [E] +0xab8
  // —— displayLink 帧驱动（[E] enqueueImageForPresentation 0x80510 反汇编逐条）——
  std::atomic<uint64_t> _presentationSerial;      // [E] +0x70：fetch-add 序号
  std::mutex _presentationMutex;                  // [E] +0x80
  CGImageRef _pendingImage;                       // [E] +0xc0：单槽待呈现帧（MRR 手动持有）
  uint64_t _pendingImageSerial;                   // [E] +0xc0 高半：槽序号对
  uint64_t _presentedImageSerial;                 // [E] +0xc8：已呈现序号（enqueue 比对门）
  uint8_t _pendingImagePresented;                 // [E] +0xd0：新待呈现帧清零
  std::atomic<uint8_t> _pendingPresentationScheduled;  // [E] +0xd1：合并调度门（CAS）
  uint8_t _pumplessPublishPending;                // [E] 无泵宿主挂起发布标记（等价承载）
  uint64_t _pumplessPublishGen;                   // [E] 挂起发布对应世代
  int64_t _sourceRectFlipNs;                      // [I] adaptSourceRect 去抖时间戳
  BOOL _sourceRectModeGlobal;                     // [I] sourceRect 模式（"global"/"none"）
  id _verifiedConfiguration;                      // [E] verifiedConfiguration 属性槽（+0xbd0）
}"""
patch("A1 ivar 族", A1_ANCHOR, A1_NEW)

# ============ A2. 类扩展方法声明 ============
A2_ANCHOR = "- (void)startVerifiedScreenshotPipeline;\n@end"
A2_NEW = """- (void)startVerifiedScreenshotPipeline;
// ===== [批次 pip-controller-runtime] 运行时组方法面（官方 ZcPipController 选择子，逐个见实现处）=====
- (BOOL)acceptsInteractionVisibilityEpoch:(uint64_t)epoch;
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen;
- (uint32_t)interactionPanelWindowId;
- (BOOL)leadsStackAtPointUnlocked:(CGPoint)pt;
- (void)scheduleInteractionOwnershipProbeAtPoint:(CGPoint)pt generation:(uint64_t)gen;
- (void)performInteractionOwnershipProbe;
- (void)beginInteractionGeometryUpdateCancelGesture:(NSEvent *)e;
- (void)refreshInteractionGeometryCancelGesture:(NSEvent *)e;
- (void)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid;
- (id)copyInitialHitSurface;
- (void)prepareSyntheticPointerDownAtPoint:(CGPoint)pt;
- (void)invalidateSyntheticPointerDownReservationLocked;
- (void)publishInteractionReleaseOwnershipAtPoint:(CGPoint)pt
                                    handoffBounds:(CGRect)bounds
                                underlyingWindowId:(uint32_t)uwid
                                       generation:(uint64_t)gen
                                  visibilityEpoch:(uint64_t)epoch;
- (BOOL)sampleInteractionOwnershipAtPoint:(CGPoint)pt requiresNoUnderlay:(BOOL)noUnderlay;
- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen;
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen;
- (CVDisplayLinkRef)displayLink;
- (void)setDisplayLink:(CVDisplayLinkRef)link;
- (BOOL)running;
- (void)setRunning:(BOOL)flag;
- (BOOL)hasPresentedFrame;
- (BOOL)isGroupHiddenFlag;
- (BOOL)isTaskCompletedFlag;
- (BOOL)hasCompletionBadge;
- (NSString *)groupKey;
- (void)setGroupKey:(NSString *)key;
- (int)width;
- (void)setWidth:(int)w;
- (int)height;
- (void)setHeight:(int)h;
- (int)requestedWidth;
- (void)setRequestedWidth:(int)w;
- (int)requestedHeight;
- (void)setRequestedHeight:(int)h;
- (void)setWindowId:(uint32_t)wid;
- (uint32_t)presentationWindowId;
- (void)setPresentationWindowId:(uint32_t)wid;
- (void)setActualWindowId:(uint32_t)wid;
- (void)setExpectedPid:(int32_t)pid;
- (BOOL)verified;
- (void)setVerified:(BOOL)flag;
- (BOOL)identityVerifiedWindowIdCapture;
- (void)setIdentityVerifiedWindowIdCapture:(BOOL)flag;
- (id)verifiedConfiguration;
- (void)setVerifiedConfiguration:(id)cfg;
- (void)adaptSourceRectModeFromFrame:(CGImageRef)frame generation:(uint64_t)gen;
- (BOOL)refreshVerifiedCaptureSource;
- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid;
- (void)releaseVerifiedCaptureResourcesOffMain;
- (BOOL)createPanelForVerifiedMode:(BOOL)verifiedMode;
- (void)stop;
- (BOOL)startLegacyWithWindowId:(uint32_t)wid width:(int)w height:(int)h;
- (BOOL)startWithVerifiedWindowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                      sourceSize:(CGSize)srcSize
                            width:(int)w
                           height:(int)h;
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h;
@end"""
patch("A2 方法声明", A2_ANCHOR, A2_NEW)

# ============ A3-A7. published bounds 键：windowId → 控制器指针 ============
A3_ANCHOR = "static std::unordered_map<uint64_t, PipPublishedBounds> g_pipPublishedBounds;"
A3_NEW = ("// [E] 官方键=控制器指针（leadsStackAtPointUnlocked: 0x75868 起循环无 windowId msgSend，"
          "直接以保留的 ctl 指针查桶）——批次 pip-controller-runtime 勘正旧 windowId 键\n"
          "static std::unordered_map<uintptr_t, PipPublishedBounds> g_pipPublishedBounds;\n"
          "// [批次 pip-controller-runtime] 官方全局字节门（[E] 偏移=反汇编实测）：\n"
          "static std::atomic<uint8_t> g_pipOwnershipQueryActive{0};    // [E] 0xbc674：probe 查询在飞 CAS 锁\n"
          "static std::atomic<uint8_t> g_pipPanelBoundsQueryActive{0};  // [E] 0xbc5e0：publish 面窗查询在飞 CAS 锁\n"
          "static std::atomic<uint8_t> g_pipGeometryUpdateActive{0};    // [E] begin/finish 几何标记对\n"
          "static std::atomic<uint8_t> g_pipExactPointAdmission{0};     // [E] prepare 精确点准入 CAS")
patch("A3 map 键声明+全局门", A3_ANCHOR, A3_NEW)

A4_ANCHOR = "  g_pipPublishedBounds[[ctl windowId]] = PipPublishedBounds{b, flag ? (uint8_t)1 : (uint8_t)0};"
A4_NEW = "  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{b, flag ? (uint8_t)1 : (uint8_t)0};"
patch("A4 map 写键", A4_ANCHOR, A4_NEW)

A5_ANCHOR = "      g_pipPublishedBounds.erase([ctl windowId]);"
A5_NEW = "      g_pipPublishedBounds.erase((uintptr_t)ctl);"
patch("A5 map 移除键(栈移除)", A5_ANCHOR, A5_NEW)

A6_ANCHOR = "      g_pipPublishedBounds.erase([victim windowId]);"
A6_NEW = "      g_pipPublishedBounds.erase((uintptr_t)victim);"
patch("A6 map 移除键(逐出)", A6_ANCHOR, A6_NEW)

A7_ANCHOR = "  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipPublishedBounds.erase(_windowId); }"
A7_NEW = "  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipPublishedBounds.erase((uintptr_t)self); }"
patch("A7 map 移除键(停面)", A7_ANCHOR, A7_NEW)

# ============ A8. 全局 helper：CopyInteractiveWindowsAtPoint / 快照 / signpost ============
A8_ANCHOR = """// ===== CVDisplayLink 帧泵回调（[E] DisplayLinkCallback 0x8165c 反汇编逐条）："""
A8_NEW = '''// ===== [批次 pip-controller-runtime] CopyInteractiveWindowsAtPoint（[E] 0x77780 反汇编
// 逐条）：CGWindowListCopyWindowInfo(0x11=OnScreenOnly|ExcludeDesktopElements, 0) 前到后扫描，
// 逐窗七键（Number/OwnerPID/Layer/Alpha/SharingState/Bounds/OwnerName）过滤，返回
// {packed, bestWid}：packed 低 32=target 命中 wid（目标窗自身可见即计，不再过 layer 门）、
// 高 32=目标命中且存在非 ghost 交互窗时该窗 wid<<32；bestWid=首个通过全门的自属 overlay
// wid（官方 0x77894 路径：记入并继续找真交互窗）=====
#include <unistd.h>
#include <os/signpost.h>
static uint64_t PipGhostCursorWindowIdStub() {
  // [I] 官方 ghost_cursor_window_id() 全局（0x77ba0 调用点）；ghost 域在本仓无跨域访问器，
  // 取 0——ghost 光标排除并入下方自属 overlay 判定
  return 0;
}
// [I] 官方 IsCuaHelperGhostOverlay(pid,wid,layer,onDisplay)（0x77888 调用点；谓词体未反汇编）：
// 自属 overlay（PiP 面板/ghost 族）近似=own-pid 且 layer>=3（NSFloatingWindowLevel 起）
static bool PipIsOwnOverlayWindow(int32_t pid, uint32_t wid, int32_t layer, bool onDisplay) {
  (void)wid; (void)onDisplay;
  return pid == (int32_t)getpid() && layer >= 3;
}
static void PipCopyInteractiveWindowsAtPoint(CGPoint pt, uint32_t targetWid,
                                             uint64_t *packed, uint32_t *bestWidOut) {
  *packed = 0;
  *bestWidOut = 0;
  if (targetWid == 0) return;
  CFArrayRef list = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  if (list == nullptr) return;
  CFIndex count = CFArrayGetCount(list);
  uint32_t bestWid = 0;
  uint32_t foundTargetWid = 0;
  bool matchedTarget = false;
  for (CFIndex i = 0; i < count; i++) {
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    if (w == nullptr || CFGetTypeID(w) != CFDictionaryGetTypeID()) continue;
    int32_t wid = 0, pid = -1, layer = 0, sharing = 0;
    CGRect rect = CGRectNull;
    CFNumberRef n = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
    if (n != nullptr) CFNumberGetValue(n, kCFNumberSInt32Type, &wid);
    if (wid < 1) continue;
    CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
    if (b == nullptr || !CGRectMakeWithDictionaryRepresentation(b, &rect) ||
        CGRectIsNull(rect) || CGRectIsEmpty(rect) || !CGRectContainsPoint(rect, pt))
      continue;
    CFNumberRef a = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowAlpha);
    if (a != nullptr) {  // [E] 0x779f4 位级判定：alpha∈(0,1] 之外弃窗
      double av = 1.0;
      if (CFNumberGetValue(a, kCFNumberDoubleType, &av) && !(av > 0.0 && av <= 1.0)) continue;
    }
    if ((uint32_t)wid == targetWid) {  // [E] 0x77a24：目标窗命中即计（short-circuit 后续门）
      matchedTarget = true;
      foundTargetWid = targetWid;
      continue;
    }
    CFNumberRef p = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID);
    if (p != nullptr) CFNumberGetValue(p, kCFNumberSInt32Type, &pid);
    CFNumberRef l = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer);
    if (l != nullptr) CFNumberGetValue(l, kCFNumberSInt32Type, &layer);
    CFNumberRef s = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowSharingState);
    if (s != nullptr) CFNumberGetValue(s, kCFNumberSInt32Type, &sharing);
    // [E] 0x77aa4：窗须完整落在包含 pt 的某显示器内（CGGetActiveDisplayList+
    // CGDisplayBounds+ContainsPoint/ContainsRect 双验）
    bool fullyOnPtDisplay = false;
    CGDirectDisplayID displays[32];
    uint32_t nDisplays = 0;
    if (CGGetActiveDisplayList(32, displays, &nDisplays) == kCGErrorSuccess && nDisplays > 0) {
      for (uint32_t d = 0; d < nDisplays; d++) {
        CGRect db = CGDisplayBounds(displays[d]);
        if (CGRectContainsPoint(db, pt) && CGRectContainsRect(db, rect)) {
          fullyOnPtDisplay = true;
          break;
        }
      }
    }
    (void)fullyOnPtDisplay;
    // [E] 0x77bb4：own-pid 且 wid==ghost 光标窗且 sharing==None 且 layer<=999 → 弃（光标本体）
    if (pid == (int32_t)getpid()) {
      uint64_t ghostWid = PipGhostCursorWindowIdStub();
      if (ghostWid != 0 && (uint64_t)wid == ghostWid && sharing == kCGWindowSharingNone &&
          layer <= 999)
        continue;
    }
    if (PipIsOwnOverlayWindow(pid, (uint32_t)wid, layer, fullyOnPtDisplay)) {
      // [E] 0x77894：自属 overlay → 记 bestWid（首个）并继续找真交互窗
      if (bestWid == 0) bestWid = (uint32_t)wid;
      continue;
    }
    // 非自属交互窗：首个即结果（[E] 0x77c28 早退——packed 高位带该窗 wid）
    if (matchedTarget)
      *packed = (uint64_t)foundTargetWid | ((uint64_t)(uint32_t)wid << 32);
    else
      *packed = (uint64_t)(uint32_t)wid;
    *bestWidOut = bestWid;
    CFRelease(list);
    return;
  }
  // [E] 循环自然结束：无真交互窗——返回目标命中（若有）+bestWid
  *packed = matchedTarget ? (uint64_t)foundTargetWid : 0;
  *bestWidOut = bestWid;
  CFRelease(list);
}
// [E] CopyPipVisibleScreenSnapshot(NSScreen*)（0x76a4c/0x78b64 调用点；0x420 栈结构+0x400
// memcpy+[sp+0x418] 非空指针标记）：内容布局不可观测 [I]——以可视屏几何填充 0x400 缓冲，
// 非空标记=屏存在
struct PipScreenSnapshot { uint8_t data[1024]; void *marker; };
static bool PipCopyVisibleScreenSnapshot(NSScreen *screen, PipScreenSnapshot *out) {
  if (out == nullptr) return false;
  memset(out->data, 0, sizeof(out->data));
  out->marker = nullptr;
  if (screen == nil) return false;
  NSRect v = [screen visibleFrame];  // NSRect==CGRect 同型（macOS 无 CGRectFromNSRect）
  if (CGRectIsNull(v) || CGRectIsEmpty(v)) return false;
  double geom[4] = {(double)v.origin.x, (double)v.origin.y, (double)v.size.width,
                    (double)v.size.height};
  memcpy(out->data, geom, sizeof(geom));
  out->marker = out;  // 非空标记（官方语义：null→commit fail）
  return true;
}
// [S] LivePidMatchesExpectedBundle（0x7e8c4/0x7ef54 调用点；同名符号族）：
// pid 存活且其 bundle id 与期望一致（caseInsensitiveCompare 在调用方）
static bool PipLivePidMatchesExpectedBundle(int32_t pid, NSString *expectedBundle) {
  if (pid < 1 || expectedBundle == nil) return false;
  NSRunningApplication *app =
      [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil || [app isTerminated]) return false;
  NSString *bid = [app bundleIdentifier];
  if (bid == nil) return false;
  return [bid caseInsensitiveCompare:expectedBundle] == NSOrderedSame;
}
// ===== [批次 pip-controller-runtime] os_signpost 发射器（[E] 官方真 signpost：probe
// 0x7739c/0x77418 __os_signpost_emit_with_name_impl begin/end + os_signpost_id_generate；
// schedulePending 块内 "pip.frame.present" 0x80720 同族）——纯跟踪标记，无行为副作用。
// 宏链要求 name/格式为字面量（OS_LOG_CALL_WITH_FORMAT_NAME 的 "" __VA_ARGS__ 拼接），
// 故以直调宏 + 调用点字面量承载（API 面以本机 SDK os/signpost.h 实测为准）=====
static os_log_t g_pipSignpostLog = nullptr;
static os_log_t PipSignpostLog() {
  if (g_pipSignpostLog == nullptr)
    g_pipSignpostLog = os_log_create("dev.zcode.cua-helper", "PointsOfInterest");
  return g_pipSignpostLog;
}
#define PIP_SIGNPOST_BEGIN(sp_name, spid)                                    \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog())) {                             \\
      (spid) = os_signpost_id_generate(PipSignpostLog());                    \\
      os_signpost_interval_begin(PipSignpostLog(), (spid), sp_name);         \\
    }                                                                        \\
  } while (0)
#define PIP_SIGNPOST_END(sp_name, spid)                                      \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog()) && (spid) != OS_SIGNPOST_ID_INVALID) \\
      os_signpost_interval_end(PipSignpostLog(), (spid), sp_name);           \\
  } while (0)
#define PIP_SIGNPOST_EVENT(sp_name)                                          \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog()))                               \\
      os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE, sp_name); \\
  } while (0)
// ===== CVDisplayLink 帧泵回调（[E] DisplayLinkCallback 0x8165c 反汇编逐条）：'''
patch("A8 全局 helper 族", A8_ANCHOR, A8_NEW)

# ============ A9. init 新 ivar 初始化 ============
A9_ANCHOR = """    _pendingVerifiedCaptures.store(0);
    _verifiedStopping.store(0);
  }
  return self;"""
A9_NEW = """    _pendingVerifiedCaptures.store(0);
    _verifiedStopping.store(0);
    // [批次 pip-controller-runtime] 官方独有 ivar 显式置初值（C++ 成员无默认零值）
    _probeQueue = nullptr;
    _interactionPanelWindowId = 0;
    _publishedInteractionBounds = CGRectZero;
    _publishedBoundsValid = 0;
    memset(_screenSnapshot, 0, sizeof(_screenSnapshot));
    _screenSnapshotMarker = nullptr;
    _probeScheduled = 0;
    _probeSerial = 0;
    _probeEpochSlot = 0;
    _probePoint = CGPointZero;
    _probeStartNs = 0;
    _ownershipSampleHasHit = 0;
    _ownershipSamplePoint = CGPointZero;
    _ownershipSampleHitWid = 0;
    _ownershipSampleUnderWid = 0;
    _ownershipSampleGhostWid = 0;
    _ownershipSampleTimeNs = 0;
    _publishedInteractionCount = 0;
    _geometryUpdateActive = 0;
    _syntheticReservationValid = 0;
    _syntheticReservationToken = 0;
    _syntheticReservationToken2 = 0;
    _syntheticReservationFlags = 0;
    _syntheticReservationPoint = CGPointZero;
    _syntheticReservationUnderWid = 0;
    _syntheticReservationTimeNs = 0;
    _presentationSerial.store(0);
    _pendingImage = nullptr;
    _pendingImageSerial = 0;
    _presentedImageSerial = 0;
    _pendingImagePresented = 0;
    _pendingPresentationScheduled = 0;
    _pumplessPublishPending = 0;
    _pumplessPublishGen = 0;
    _sourceRectFlipNs = 0;
    _sourceRectModeGlobal = NO;
    _verifiedConfiguration = nil;
  }
  return self;"""
patch("A9 init 置初值", A9_ANCHOR, A9_NEW)

# ============ A10. dealloc 补充 ============
A10_ANCHOR = """- (void)dealloc {
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  [self stopInteractionMonitor];"""
A10_NEW = """- (void)dealloc {
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  [self stopInteractionMonitor];
  // [批次 pip-controller-runtime] 单槽待呈现帧/探针队列/配置槽释放（MRR 手动持有）
  if (_pendingImage != nullptr) { CGImageRelease(_pendingImage); _pendingImage = nullptr; }
  if (_probeQueue != nullptr) { dispatch_release(_probeQueue); _probeQueue = nullptr; }
  [_verifiedConfiguration release];"""
patch("A10 dealloc", A10_ANCHOR, A10_NEW)

# ============ A11. startInteractionMonitor 官方拓扑重写 ============
A11_ANCHOR = """- (void)startInteractionMonitor {
  if (pthread_main_np() != 1) {  // [S] 0xad077（官方 NSAssert；日志代中止）
    PipLog("PiP input monitor must start on the main thread");
    return;
  }
  if (_panel == nil) return;
  if (g_pipOwnershipQueryUnhealthy.load()) {  // [E] 0x75de4 全局健康门（0xbc673 字节）
    PipLog("PiP interaction monitor refused while ownership query is unhealthy");  // [S] 0xad0a7
    [self stopOnUI];
    PipStackRemoveCtl(self);
    return;
  }
  int idle = 0;
  if (!_interactionMonitorState.compare_exchange_strong(idle, 1)) return;  // [E] 0→1
  uint64_t gen = _interactionGeneration.fetch_add(1) + 1;  // [E] +0xf8 自增取新值
  CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) |
                     CGEventMaskBit(kCGEventLeftMouseUp) |
                     CGEventMaskBit(kCGEventLeftMouseDragged);
  // listen-only：被动监听，不注入不修改任何事件（安全边界）
  CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,
                                       kCGEventTapOptionListenOnly, mask,
                                       PipInteractionEventTapCallback, (__bridge void *)self);
  if (tap == nullptr) {
    // node 无 TCC/辅助功能宿主：tap 不可建 → monitor 不可用（面板存活、ready=false，
    // 与官方 node 直调形态 [E] 一致）
    PipLog("PiP owning interaction event tap unavailable");  // [S] 0xad0ea
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
  if (src == nullptr) {
    PipLog("PiP owning interaction run-loop source unavailable");  // [S] 0xad117
    CFRelease(tap);
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  CFRunLoopAddSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
  CGEventTapEnable(tap, true);  // CGEventTapEnable 返回 void（[I] 官方以 IsEnabled 复核）
  if (!CGEventTapIsEnabled(tap)) {
    PipLog("PiP owning interaction event tap could not be enabled");  // [S] 0xad14a
    CFRunLoopRemoveSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
    CFRelease(src);
    CFRelease(tap);
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _eventTap = tap;
    _eventTapSource = src;
  }
  _interactionMonitorActive.store(1);
  [self scheduleInteractionReadinessDeadline];
  [self publishInteractionMonitorForGeneration:gen attempt:0];
}"""
A11_NEW = """// [E] startInteractionMonitor（0x75d9c 反汇编逐条，批次 pip-controller-runtime 重写为官方
// 拓扑）：主线程断言（0xad077）→ panel 非空 → 全局健康门（0xbc673 字节 → 拒绝+stop+栈移除）
// → CAS(+0x100: 0→1)——旧值 0=首发（gen=fetch_add(+0xf8)+1，tap 块投探针队列）、旧值 2=已
// 存活（重 publish 0x75ea8）、旧值 1=在途（no-op）。tap 块（0x75f80）：CGEventTapCreate(
// Session, HeadInsert, options, mask=0x66=down|up|dragged, cb, ctl)——[S] 官方 options=0
// （active）；本仓以 ListenOnly 复刻回调面（安全铁律：绝不吞改真实用户事件；官方回调对
// 非合成事件亦直通，行为面等价 [I]）→ 失败三路（tap/source/enable）各自逐字日志+主队列
// ^fail（无泵宿主死信=官方 node 面板存活形态 [E]）→ 成功：stlr +0x100=2（tapLive）+
// 主队列 ^publish（block_invoke_5）→ 100ms 泵循环（CFRunLoopRunInMode 0.1s
// returnAfterSourceHandled；gen/state==2/tap 有效三守卫）→ 退休：拆源释放+swpal(+0x100→0)，
// 旧值 2 时主队列 ^fail（block_invoke_6）。
- (void)startInteractionMonitor {
  if (pthread_main_np() != 1) {  // [S] 0xad077（官方 NSAssert；日志代中止）
    PipLog("PiP input monitor must start on the main thread");
    return;
  }
  if (_panel == nil) return;
  if (g_pipOwnershipQueryUnhealthy.load()) {  // [E] 0x75de4 全局健康门（0xbc673 字节）
    PipLog("PiP interaction monitor refused while ownership query is unhealthy");  // [S] 0xad0a7
    [self stopOnUI];
    PipStackRemoveCtl(self);
    return;
  }
  int idle = 0;
  if (!_interactionMonitorState.compare_exchange_strong(idle, 1)) {  // [E] CAS 0→1
    if (idle == 2)  // [E] 0x75ea8：已存活（tapLive）→ 重 publish
      [self publishInteractionMonitorForGeneration:_interactionGeneration.load()];
    return;  // [E] 旧值 1=在途 no-op
  }
  uint64_t gen = _interactionGeneration.fetch_add(1) + 1;  // [E] +0xf8 自增取新值
  if (_probeQueue == nullptr)
    _probeQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-monitor",
                                        DISPATCH_QUEUE_SERIAL);  // [I] 队列名（+0xf0 槽语义 [E]）
  [self scheduleInteractionReadinessDeadline];
  [self retain];
  dispatch_async(_probeQueue != nullptr ? _probeQueue
                                        : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    @autoreleasepool {
      if (![self acceptsInteractionGeneration:gen]) {  // [E] 0x75fa8 块首世代门
        [self release];
        return;
      }
      CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) |
                         CGEventMaskBit(kCGEventLeftMouseUp) |
                         CGEventMaskBit(kCGEventLeftMouseDragged);  // [E] 0x66 掩码逐位
      // ListenOnly：被动监听，不注入不吞改任何事件（安全边界；官方 options=0 见方法头注释）
      CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,
                                           kCGEventTapOptionListenOnly, mask,
                                           PipInteractionEventTapCallback, (__bridge void *)self);
      if (tap == nullptr) {
        // node 无 TCC/辅助功能宿主：tap 不可建 → 主队列 ^fail（死信=官方 node 面板存活 [E]）
        PipLog("PiP owning interaction event tap unavailable");  // [S] 0xad0ea
        [self retain];
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2
          [self failInteractionMonitorForGeneration:gen];
          [self release];
        });
        [self release];
        return;
      }
      CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
      if (src == nullptr) {
        CFRelease(tap);
        PipLog("PiP owning interaction run-loop source unavailable");  // [S] 0xad117
        [self retain];
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_3
          [self failInteractionMonitorForGeneration:gen];
          [self release];
        });
        [self release];
        return;
      }
      CFRunLoopRef rl = CFRunLoopGetCurrent();  // [E] 0x76004：本队列 runloop 承载 tap
      {
        std::lock_guard<std::mutex> g(_interactionMutex);
        if ([self acceptsInteractionGeneration:gen]) {
          _eventTap = tap;
          _eventTapSource = src;  // [E] +0x160 官方存 runloop；此处存 source（拆除等价 [I]）
        }
      }
      CFRunLoopAddSource(rl, src, kCFRunLoopCommonModes);
      CGEventTapEnable(tap, true);
      if (!CGEventTapIsEnabled(tap)) {
        _interactionMonitorState.store(0);  // [E] 0x761b4 stlr 0
        PipLog("PiP owning interaction event tap could not be enabled");  // [S] 0xad14a
        [self retain];
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_4
          [self failInteractionMonitorForGeneration:gen];
          [self release];
        });
      } else {
        _interactionMonitorState.store(2);  // [E] 0x76084 stlr 2：tapLive（isInteractionReady 门）
        [self retain];
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_5：主队列 ^publish
          [self publishInteractionMonitorForGeneration:gen];
          [self release];
        });
      }
      // [E] 0x76220 泵循环：0.1s（0x3fb9999… 位型）runloop 泵 + 三守卫
      while ([self acceptsInteractionGeneration:gen] &&
             _interactionMonitorState.load() == 2 && tap != nullptr &&
             CFMachPortIsValid(tap) && CGEventTapIsEnabled(tap)) {
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.1, true);
      }
      // 退休：拆源释放 + swpal(+0x100→0)；旧值 2=存活期被拆 → 主队列 ^fail（block_invoke_6）
      CFRunLoopRemoveSource(rl, src, kCFRunLoopCommonModes);
      {
        std::lock_guard<std::mutex> g(_interactionMutex);
        if (_eventTap == tap) _eventTap = nullptr;
        if (_eventTapSource == src) _eventTapSource = nullptr;
      }
      CFRelease(src);
      CFRelease(tap);
      int oldState = _interactionMonitorState.exchange(0);  // [E] 0x76310 swpal
      if ([self acceptsInteractionGeneration:gen] && oldState == 2) {
        [self retain];
        dispatch_async(dispatch_get_main_queue(), ^{
          [self failInteractionMonitorForGeneration:gen];
          [self release];
        });
      }
      [self release];
    }
  });
  // [E] 无泵宿主（node：主线程纯 kevent——2026-11-20 sample 实测；官方样本主队列泄放
  // （uv_run+1304→CFRunLoopRun→_dispatch_main_queue_callback_4CF）在本仓宿主不成立）：
  // 官方 tap 块的「主队列 ^publish」在此死信——就地有界等待 tap 块结果后在当前主线程
  // 同步 publish（门族/次序与官方一致，行为等价承载；有泵宿主走官方异步链不进此支）。
  // [E] 无泵宿主（node：主线程纯 kevent——sample 实测）：官方 tap 块的「主队列 ^publish」
  // 死信 + PipStartPanel 在 startOnUI 返回后才入栈（内联发布将早于栈登记——探针实证
  // stack-gate n=0）→ 挂起待定，由下一个主线程入口（JS 调用面）懒触发（官方主队列
  // 「迟到执行」语义等价承载；有泵宿主走官方异步链不进此支）。
  if (NSApp == nil || ![NSApp isRunning]) {
    _pumplessPublishGen = gen;
    _pumplessPublishPending = 1;
  }
}"""
patch("A11 startInteractionMonitor 官方拓扑", A11_ANCHOR, A11_NEW)

# ============ A12. publish/commit 官方链重写 ============
A12_ANCHOR = """// [S] publishInteractionMonitorForGeneration:attempt:（0xad180；断言 0xad1c3）。
// 官方此处做 exact-point 探针（注入）；本仓安全替代：NSApp 泵在跑 + 面板 windowNumber
// 有效 + CGWindowList onscreen → commit。无泵宿主（node）commit 不达 → 3.5s deadline
// 到期 → fail（面板保留——官方 node 形态面板存活、ready=false [E]）。
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen attempt:(int)attempt {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction publication must run on main");  // [S] 0xad1c3
    return;
  }
  if (![self acceptsInteractionGeneration:gen] || _interactionMonitorState.load() != 1) return;
  int64_t t0 = PipSteadyNs();
  NSPoint pt = NSZeroPoint;
  bool visible = false;
  if (NSApp != nil && [NSApp isRunning] && _panel != nil) {
    pt = [_panel mouseLocationOutsideOfEventStream];
    visible = [_panel windowNumber] > 0 &&
              PipWindowIsOnscreen((uint32_t)[_panel windowNumber]);
  }
  PipLog("ownership probe took %.1fms point=(%.0f,%.0f)",  // [S] 0xad36b
         (double)(PipSteadyNs() - t0) / 1e6, pt.x, pt.y);
  PipLog("pip.ownership.probe");  // [S] 0xaf283 事件名（signpost 族 [I] 映射为日志）
  if (visible) {
    [self commitInteractionMonitorForGeneration:gen
                                  panelWindowId:(uint32_t)[_panel windowNumber]
                                         bounds:[_panel frame]];
    return;
  }
  if (attempt < 8) {  // [I] 重试 8×250ms=2s（官方 attempt: 参数形态）
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250 * NSEC_PER_MSEC),
                   dispatch_get_main_queue(), ^{
                     [self publishInteractionMonitorForGeneration:gen attempt:next];
                   });
  }
}
// [S] commitInteractionMonitorForGeneration:panelWindowId:bounds:（0xad1f0；
// 断言 0xad23f；成功日志 0xad267）
- (void)commitInteractionMonitorForGeneration:(uint64_t)gen
                               panelWindowId:(uint32_t)pwid
                                      bounds:(CGRect)b {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction commit must run on main");  // [S] 0xad23f
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;
  _interactionMonitorState.store(2);  // [E] state==2=committed
  PipStackSetPublishedBounds(self, b, true);
  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0xad267
         (unsigned long long)gen);
  PipPostDistributedOwnershipNote(self, pwid, b);  // [S] dev.zcode.cua-helper.pip-input-ownership
}"""
A12_NEW = """// [E] publishInteractionMonitorForGeneration:attempt:（0x763cc 反汇编逐条，批次
// pip-controller-runtime 重写为官方链）：主线程断言（0xad1c3）→ 门族（+0xf8 世代/
// +0xb50 未隐藏/+0x100==2 tapLive/+0x2c 已呈帧/running/panel 非空/栈内/+0x104 未 commit）
// → attempt==0 时 [panel orderFrontRegardless] → pwid=windowNumber；attempt>31（0x764c8）
// 或 pwid<=0 → tail failInteractionMonitorForGeneration:。全局 CAS(0xbc5e0: 0→1) 抢占
// 面窗查询 → QOS_UTILITY 队列块：CGWindowListCopyWindowInfo(IncludingWindow=0x8, pwid)
// count==1 → kCGWindowBounds 字典 → CGRect 有效 → 释锁 → 主队列 ^commit(pwid, rect)
// （block_invoke_2）；无论查询成败恒 dispatch_after(16ms, main, ^publish(gen, attempt+1))
// （block_invoke.76——commit 已置 +0x104 后重入即被门族拦截=自然收敛）。
// 无泵宿主（node）：查询块可跑但 commit/重试均主队列死信 → ready 恒 false = 官方 [E]。
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen attempt:(int)attempt {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction publication must run on main");  // [S] 0xad1c3
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;                 // [E] +0xf8
  if (_hideRequested.load() != 0) return;                              // [E] +0xb50
  if (_interactionMonitorState.load() != 2) return;                    // [E] +0x100==2 tapLive
  if (!_hasPresentedFrame) return;                                     // [E] +0x2c
  if (![self isRunningFlag]) return;                                   // [E] running
  if (_panel == nil) return;                                           // [E] panel 非空
  { std::lock_guard<std::mutex> g(g_pipMutex);
    if (!PipStackContainsCtl(self)) return; }                          // [E] PipStackContains
  if (_interactionMonitorActive.load() != 0) return;                   // [E] +0x104 已 commit
  if (attempt == 0) [_panel orderFrontRegardless];                     // [E] 0x76498 首次尝试前置
  uint32_t pwid = (uint32_t)[_panel windowNumber];
  if (attempt > 31 || (int64_t)pwid <= 0) {                            // [E] 0x764c8/0x764d0
    [self failInteractionMonitorForGeneration:gen];
    return;
  }
  uint8_t expectedIdle = 0;
  bool pumped = (NSApp != nil && [NSApp isRunning]);
  bool queryTaken = pumped && g_pipPanelBoundsQueryActive.compare_exchange_strong(
      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门（无泵宿主单线程就地查）
  if (queryTaken) {
    [self retain];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x764d0 族
      @autoreleasepool {
        bool rectValid = false;
        CGRect rect = CGRectNull;
        CFArrayRef arr = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                                    (CGWindowID)pwid);
        if (arr != nullptr) {
          if (CFArrayGetCount(arr) == 1) {  // [E] 0x76768：唯一窗（窗已消失即 count!=1）
            CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(arr, 0);
            CFDictionaryRef bd =
                d != nullptr ? (CFDictionaryRef)CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
            if (bd != nullptr &&
                CGRectMakeWithDictionaryRepresentation(bd, &rect) && !CGRectIsNull(rect) &&
                !CGRectIsEmpty(rect))
              rectValid = true;
          }
          CFRelease(arr);
        }
        g_pipPanelBoundsQueryActive.store(0);  // [E] stlrb 0 释锁（含早退路径）
        if (rectValid) {
          [self retain];
          dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2 → commit
            [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];
            [self release];
          });
        }
      }
      [self release];
    });
  }
  if (pumped) {
    [self retain];
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms
                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）
      [self publishInteractionMonitorForGeneration:gen attempt:next];
      [self release];
    });
    return;
  }
  // [E] 无泵宿主：官方 utility 查询块+主队列 ^commit+16ms 主队列重试在此全部死信——
  // 就地按官方块体执行（同查询/同门族/同 16ms 节奏，dispatch_after 换 usleep 等价承载）
  {
    bool rectValid = false;
    CGRect rect = CGRectNull;
    CFArrayRef arr = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                                (CGWindowID)pwid);
    if (arr != nullptr) {
      if (CFArrayGetCount(arr) == 1) {  // [E] 0x76768：唯一窗
        CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(arr, 0);
        CFDictionaryRef bd =
            d != nullptr ? (CFDictionaryRef)CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
        if (bd != nullptr &&
            CGRectMakeWithDictionaryRepresentation(bd, &rect) && !CGRectIsNull(rect) &&
            !CGRectIsEmpty(rect))
          rectValid = true;
      }
      CFRelease(arr);
    }
    if (rectValid) {
      [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];
      return;
    }
    if (attempt < 31) {
      usleep(16000);  // [E] 16ms 官方节奏
      [self publishInteractionMonitorForGeneration:gen attempt:attempt + 1];
    }
  }
}
// [E] commitInteractionMonitorForGeneration:panelWindowId:bounds:（0x768a8 反汇编逐条）：
// 门族同 publish（+pwid 匹配 [panel windowNumber] 0x76980 / bounds 非空非 Null）→
// CopyPipVisibleScreenSnapshot(panel.screen ?: mainScreen)（快照空 → tail fail 0x76b6c）→
// 锁内：+0x5e0..0x5f8=已发布面、+0x600=1、memcpy 0x400 快照→+0x608、+0xa08=标记、
// stlr pwid→+0x110（interactionPanelWindowId）、ldaddal +0x108（可见性 epoch 自增）、
// cancelled==0 时 +0x578 计数自增、+0xb40=0、+0xb30..0xb3f=0（拖拽增量清）→
// PipStackSetPublishedBounds(self, b, true) → [panel setIgnoresMouseEvents:NO] →
// stlrb 1→+0x104、1→+0x105 → CGEventCreate(NULL)+CGEventGetLocation 取当前鼠标位 →
// scheduleInteractionOwnershipProbeAtPoint:generation: → 逐字成功日志。
- (void)commitInteractionMonitorForGeneration:(uint64_t)gen
                               panelWindowId:(uint32_t)pwid
                                      bounds:(CGRect)b {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction commit must run on main");  // [S] 0xad23f
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;                 // [E] +0xf8
  if (_hideRequested.load() != 0) return;                              // [E] +0xb50
  if (_interactionMonitorState.load() != 2) return;                    // [E] +0x100==2
  if (_interactionMonitorActive.load() != 0) return;                   // [E] +0x104==0（幂等）
  if (![self isRunningFlag]) return;
  if (_panel == nil) return;
  { std::lock_guard<std::mutex> g(g_pipMutex);
    if (pwid != 0 && !PipStackContainsCtl(self)) return; }             // [E] 0x76954（pwid==0 跳过）
  if ((uint32_t)[_panel windowNumber] != pwid) return;                 // [E] 0x76980
  if (CGRectIsNull(b) || CGRectIsEmpty(b)) return;                     // [E] 0x7699c/0x769e4
  NSScreen *screen = [_panel screen];
  if (screen == nil) screen = [NSScreen mainScreen];                   // [E] 0x76a28
  PipScreenSnapshot snap;
  bool snapOk = PipCopyVisibleScreenSnapshot(screen, &snap);
  if (!snapOk) {  // [E] 0x76b6c：快照空 → tail fail
    [self failInteractionMonitorForGeneration:gen];
    return;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _publishedInteractionBounds = b;       // [E] +0x5e0..0x5f8
    _publishedBoundsValid = 1;             // [E] +0x600=1
    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));  // [E] memcpy 0x400
    _screenSnapshotMarker = snap.marker;   // [E] +0xa08
    _interactionPanelWindowId = pwid;      // [E] stlr → +0x110
    _interactionVisibilityEpoch.fetch_add(1);  // [E] 0x76adc ldaddal +0x108
    if (_interactionCancelled.load() == 0)  // [E] 0x76ae8：cancelled==0 才计数
      _publishedInteractionCount = _publishedInteractionCount + 1;  // [E] +0x578
    _pendingDragApply.store(0);            // [E] +0xb40=0
    _pendingDragDX = 0.0;                  // [E] +0xb30 q0 清零
    _pendingDragDY = 0.0;
  }
  PipStackSetPublishedBounds(self, b, true);  // [E] 0x76acc
  [_panel setIgnoresMouseEvents:NO];          // [E] 0x76b24：commit 后面板可命中
  _interactionMonitorActive.store(1);         // [E] stlrb +0x104=1
  CGEventRef probe = CGEventCreate(nullptr);  // [E] 0x76b48：NULL 事件取当前全局鼠标位
  if (probe != nullptr) {
    CGPoint cur = CGEventGetLocation(probe);
    CFRelease(probe);
    [self scheduleInteractionOwnershipProbeAtPoint:cur generation:gen];  // [E] 0x76b60
  }
  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0xad267
         (unsigned long long)gen);
  PipPostDistributedOwnershipNote(self, pwid, b);  // [S] dev.zcode.cua-helper.pip-input-ownership
}"""
patch("A12 publish/commit 官方链", A12_ANCHOR, A12_NEW)

# ============ A13. failInteractionMonitorForGeneration: 官方无条件停面 ============
A13_ANCHOR = """// [S] failInteractionMonitorForGeneration:（0xad642；断言 0xad67a；停面日志 0xad6a3）。
// 仅在 tap 曾建立（有泵宿主）后失效才停面——node 宿主 tap 未建立即返回，面板存活。
- (void)failInteractionMonitorForGeneration:(uint64_t)gen {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction failure must run on main");  // [S] 0xad67a
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;
  bool hadTap = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    hadTap = _eventTap != nullptr;
  }
  [self stopInteractionMonitor];
  if (hadTap && _running) {
    PipLog("PiP stopped because owning interaction monitoring became unavailable");  // [S] 0xad6a3
    [self stopOnUI];
    PipStackRemoveCtl(self);
  }
}"""
A13_NEW = """// [E] failInteractionMonitorForGeneration:（0x795a4 反汇编逐条，批次 pip-controller-runtime
// 勘正）：主线程断言（0xad67a）→ 世代门 → running 门 → stlr +0x100=0 → [self stop] →
// PipStackRemove(self) → 逐字停面日志（0xad6a3）。官方无 hadTap 条件——node 无泵宿主的
// 面板存活形态由「失败块恒投主队列→死信」涌现（tap 三失败路径同理），非条件分支。
- (void)failInteractionMonitorForGeneration:(uint64_t)gen {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction failure must run on main");  // [S] 0xad67a
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;  // [E] +0xf8
  if (![self isRunningFlag]) return;                     // [E] 0x795d4
  _interactionMonitorState.store(0);                     // [E] stlr +0x100=0
  [self stop];                                            // [E] 0x795e8 → stop（含 stopInteractionMonitor）
  PipStackRemoveCtl(self);
  PipLog("PiP stopped because owning interaction monitoring became unavailable");  // [S] 0xad6a3
}"""
patch("A13 fail 官方无条件停面", A13_ANCHOR, A13_NEW)

# ============ A14. handleInteractionEventType down 分支扩展 ============
A14_ANCHOR = """  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac
  if (type == (int)kCGEventLeftMouseDown) {
    // down 命中面板 → 提升为 lead（[S] "PiP panel promoted by pointer-down wid=%u"）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, YES);
    }
  } else if (type == (int)kCGEventLeftMouseDragged && [self isPanelDragActive]) {"""
A14_NEW = """  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac
  if (type == (int)kCGEventLeftMouseDown) {
    // [E] 0x79a 族（批次 pip-controller-runtime）：down 到达 → close 热区判定 → 已 commit
    // 时在 down 点调度 ownership probe；未 commit（或点不在已发布面）走 down REJECTED 诊断
    // （0xad723 文案族逐字——listen-only tap 所见真实用户 down 的观察性日志，官方同格式）
    bool committed = _interactionMonitorActive.load() != 0 && _publishedBoundsValid != 0;
    bool hotZone = false;
    if (_panel != nil && _closeButton != nil) {
      NSRect hz = [_closeButton convertRect:[_closeButton bounds] toView:nil];
      hz = [_panel convertRectToScreen:hz];  // 窗口坐标 → 全局（CGEventGetLocation 同系）
      if (loc.x >= hz.origin.x && loc.x <= hz.origin.x + hz.size.width &&
          loc.y >= hz.origin.y && loc.y <= hz.origin.y + hz.size.height)
        hotZone = true;
    }
    if (hotZone) {
      PipLog("PiP close hot-zone hit at %.0f,%.0f — dismissing (async)",  // [S] 0xad6e8（含逐字节 em dash）
             loc.x, loc.y);
      [self retain];
      dispatch_async(dispatch_get_main_queue(), ^{  // [E] dismissing (async)
        PipDismissPanel(self);
        [self release];
      });
    } else if (committed && CGRectContainsPoint(_publishedInteractionBounds, loc)) {
      [self scheduleInteractionOwnershipProbeAtPoint:loc
                                          generation:_interactionGeneration.load()];  // [E] down→probe
    } else {
      int64_t nowNs = PipSteadyNs();
      int64_t sampleAge = _ownershipSampleTimeNs != 0 ? nowNs - _ownershipSampleTimeNs : 0;
      double sampleDist = hypot(_ownershipSamplePoint.x - loc.x,
                                _ownershipSamplePoint.y - loc.y);
      long long topmost = 0;
      {
        uint64_t packed = 0;
        uint32_t best = 0;
        PipCopyInteractiveWindowsAtPoint(loc, _interactionPanelWindowId, &packed, &best);
        topmost = (long long)((uint32_t)(packed & 0xffffffffull));
      }
      PipLog("down REJECTED point=(%.0f,%.0f) topmost=%lld panel=%u sampleValid=%d "
             "sampleAgeNs=%lld sampleDist=%.0f sampledPanel=%d sampleWin=%u sampleUnder=%u "
             "handoffValid=%d direct=%d cached=%d geomUpd=%d",  // [S] 0xad723 逐字
             loc.x, loc.y, topmost, _interactionPanelWindowId,
             (int)(_ownershipSampleHasHit != 0), (long long)sampleAge, sampleDist,
             (int)(committed ? 1 : 0), _ownershipSampleHitWid, _ownershipSampleUnderWid,
             (int)(_syntheticReservationValid != 0), 0, (int)(_publishedBoundsValid != 0),
             (int)_geometryUpdateActive);
    }
    // down 命中面板 → 提升为 lead（[S] "PiP panel promoted by pointer-down wid=%u"）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, YES);
    }
  } else if (type == (int)kCGEventLeftMouseDragged && [self isPanelDragActive]) {"""
patch("A14 handle down 分支", A14_ANCHOR, A14_NEW)

# ============ A15. 新方法块：interaction/ownership/displayLink 段 ============
A15_ANCHOR = """// ===== verified SCK 截帧管线（[S] SCScreenshotManager 形态；探针环境不可观测 [I]）====="""
A15_NEW = '''// ===================== [批次 pip-controller-runtime] 运行时组方法块 =====================
// —— interaction monitor 门族 ——
// [E] acceptsInteractionVisibilityEpoch:（0x7343c）：running && +0x104 commit 锁存 &&
// ldapr(+0x108 可见性 epoch)==入参
- (BOOL)acceptsInteractionVisibilityEpoch:(uint64_t)epoch {
  if (![self isRunningFlag]) return NO;
  if (_interactionMonitorActive.load() == 0) return NO;
  return _interactionVisibilityEpoch.load() == epoch;
}
// [E] publishInteractionMonitorForGeneration:（0x763c4）：单参收敛（attempt=0）
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen {
  [self publishInteractionMonitorForGeneration:gen attempt:0];
}
// [E] interactionPanelWindowId（0x7ce60）：+0x104 commit 锁存时 ldapr(+0x110)，否则 0
- (uint32_t)interactionPanelWindowId {
  if (_interactionMonitorActive.load() == 0) return 0;
  return _interactionPanelWindowId;
}
// [E] leadsStackAtPointUnlocked:（0x757fc 反汇编逐条）：持 g_pipMutex 前到后扫栈——
// 先遇自属覆盖窗（publishedBounds.flag==1 且含点）→ false；先遇 self → true；皆无 → false。
// （键勘正：官方 publishedBounds 键=控制器指针——本批 A3-A7 已换）
- (BOOL)leadsStackAtPointUnlocked:(CGPoint)pt {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (DroraPipController *p : g_pipPanels) {
    if (p == self) return YES;  // [E] 0x75874：self 命中即 lead
    auto it = g_pipPublishedBounds.find((uintptr_t)p);
    if (it == g_pipPublishedBounds.end() || it->second.flag == 0) continue;
    if (CGRectContainsPoint(it->second.bounds, pt)) return NO;  // [E] 更早覆盖窗 → 非 lead
  }
  return NO;
}
// [E] scheduleInteractionOwnershipProbeAtPoint:generation:（0x76e5c 反汇编逐条）：锁内
// （+0x168 未取消/+0xf8==gen/+0x104 commit 锁存）→ 写 +0xa28/+0xa30/+0xa38、+0xa18 序号
// 自增 → +0x600!=1 或已发布面外扩半宽半高（CGRectInset(rect,-w/2,-h/2)）不含点 → 样本
// 作废路径；否则 +0xa10==1 在飞即返，置 1 → 100ms 限速（0x5f5e100；delay=距上次 probe
// 起始满 100ms 的剩余）→ 解锁 → dispatch_after(delay, QOS_UTILITY, ^performProbe)
- (void)scheduleInteractionOwnershipProbeAtPoint:(CGPoint)pt generation:(uint64_t)gen {
  int64_t delayNs = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionCancelled.load() != 0) return;               // [E] +0x168
    if (_interactionGeneration.load() != gen) return;            // [E] +0xf8==gen
    if (_interactionMonitorActive.load() == 0) return;           // [E] +0x104
    _probeEpochSlot = gen;                                       // [E] +0xa28
    _probePoint = pt;                                            // [E] +0xa30/+0xa38
    _probeSerial = _probeSerial + 1;                             // [E] +0xa18 自增
    CGRect expanded = CGRectInset(_publishedInteractionBounds,
                                  -_publishedInteractionBounds.size.width * 0.5,
                                  -_publishedInteractionBounds.size.height * 0.5);  // [E] -0.5 外扩
    if (_publishedBoundsValid != 1 ||
        !CGRectContainsPoint(expanded, pt)) {  // [E] 0x76ff4 样本作废路径
      _ownershipSampleHasHit = 0;
      _ownershipSampleHitWid = 0;
      _ownershipSampleUnderWid = 0;
      _ownershipSampleTimeNs = 0;
      return;
    }
    if (_probeScheduled != 0) return;  // [E] +0xa10==1 在飞
    _probeScheduled = 1;
    int64_t nowNs = PipSteadyNs();
    int64_t sinceLast = nowNs - _probeStartNs;
    if (_probeStartNs != 0 && sinceLast < 100000000LL)  // [E] 0x5f5e100=100ms
      delayNs = 100000000LL - sinceLast;
  }
  [self retain];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, delayNs),
                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x11=UTILITY
    [self performInteractionOwnershipProbe];
    [self release];
  });
}
// [E] performInteractionOwnershipProbe（0x7726c 反汇编逐条，批次核心）：锁内门族
// （+0x168 未取消/+0xf8==probeEpochSlot/+0x104 锁存/+0x600==1/已发布面含探针点）→
// +0xa40=now → 解锁 → 全局 CAS(0xbc674: 0→1) 抢占所有权查询（失败即退出——健康门语义）
// → os_signpost_id_generate + interval begin "pip.ownership.probe" →
// CopyInteractiveWindowsAtPoint → interval end → 耗时>=8ms（0x7a1201）时
// PipLog("ownership probe took %.1fms point=(…)") → stlrb 0 释全局查询锁 → 锁内重验门族
// 后存样本（+0xa48 命中/+0xa50 点/+0xa60 命中 wid/+0xa64 底层 wid/+0xa68 顶层自属
// overlay wid/+0xa70 时间戳/+0xa10 清零=样本新鲜）→ 解锁 → dispatch_after(250ms,
// +0xf0 队列, ^performProbe)（0xee6b280=250ms 重探环；门族失效自然停）
- (void)performInteractionOwnershipProbe {
  uint64_t serial = 0, epochSlot = 0;
  CGPoint pt = CGPointZero;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionCancelled.load() != 0) { _probeScheduled = 0; return; }  // [E] +0x168
    serial = _probeSerial;
    epochSlot = _probeEpochSlot;
    pt = _probePoint;
    if (_interactionGeneration.load() != epochSlot) { _probeScheduled = 0; return; }  // [E] +0xf8
    if (_interactionMonitorActive.load() == 0) { _probeScheduled = 0; return; }       // [E] +0x104
    if (_publishedBoundsValid != 1) { _probeScheduled = 0; return; }                  // [E] +0x600
    if (!CGRectContainsPoint(_publishedInteractionBounds, pt)) {                      // [E] 含点
      _probeScheduled = 0;
      return;
    }
    _probeStartNs = PipSteadyNs();  // [E] +0xa40
  }
  uint8_t idle = 0;
  if (!g_pipOwnershipQueryActive.compare_exchange_strong(idle, (uint8_t)1)) {  // [E] CAS 0xbc674
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial == serial) _probeScheduled = 0;  // [E] 0x775a8 路径
    return;
  }
  os_signpost_id_t spid = OS_SIGNPOST_ID_INVALID;
  int64_t t0 = PipSteadyNs();
  PIP_SIGNPOST_BEGIN("pip.ownership.probe", spid);  // [E] 0x7739c（真 signpost）
  uint64_t packed = 0;
  uint32_t bestWid = 0;
  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &bestWid);
  PIP_SIGNPOST_END("pip.ownership.probe", spid);  // [E] 0x77418
  int64_t dt = PipSteadyNs() - t0;
  if (dt >= 8000001LL)  // [E] 0x7a1201=8ms
    PipLog("ownership probe took %.1fms point=(%.0f,%.0f)",  // [S] 0xad36b
           (double)dt / 1e6, pt.x, pt.y);
  g_pipOwnershipQueryActive.store(0);  // [E] stlrb 0 释查询锁
  int64_t sampleTime = PipSteadyNs();
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) return;  // [E] 0x774a0：期间有新调度
    if (_interactionGeneration.load() != epochSlot) return;
    if (_interactionMonitorActive.load() == 0) return;
    if (_publishedBoundsValid != 1) return;
    if (!CGRectContainsPoint(_publishedInteractionBounds, pt)) return;
    uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
    uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
    _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
    _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
    _ownershipSampleHitWid = hitWid;
    _ownershipSampleUnderWid = underWid;
    _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68
    _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70
    _probeScheduled = 0;                                         // [E] 样本新鲜
  }
  [self retain];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250000000LL),  // [E] 0xee6b280=250ms
                 _probeQueue != nullptr ? _probeQueue
                                       : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    [self performInteractionOwnershipProbe];  // [E] block_invoke：重探环
    [self release];
  });
}
// —— 几何取消手势族（[S] 断言文案 0xad4b4/0xad519/0xad57f 逐字）——
// [E] beginInteractionGeometryUpdateCancelGesture:（0x7896c）：主线程断言 → 全局标记
// stlrb → 锁内 invalidateSyntheticPointerDownReservationLocked + +0x600=0 + 已发布面清零
// （PipStackSetPublishedBounds(zero,false)）+ 样本作废 + +0xac0=0 + 拖拽增量清
- (void)beginInteractionGeometryUpdateCancelGesture:(NSEvent *)e {
  (void)e;
  if (pthread_main_np() != 1) {
    PipLog("PiP geometry fencing must run on main");  // [S] 0xad4b4
    return;
  }
  g_pipGeometryUpdateActive.store(1);  // [E] 0x7899c stlrb（begin 置全局标记）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    [self invalidateSyntheticPointerDownReservationLocked];
    _publishedBoundsValid = 0;  // [E] +0x600=0
    _publishedInteractionBounds = CGRectZero;
    _ownershipSampleHasHit = 0;
    _ownershipSampleHitWid = 0;
    _ownershipSampleUnderWid = 0;
    _ownershipSampleTimeNs = 0;
    _geometryUpdateActive = 0;  // [E] +0xac0=0
    _pendingDragApply.store(0);
    _pendingDragDX = 0.0;
    _pendingDragDY = 0.0;
  }
  PipStackSetPublishedBounds(self, CGRectZero, false);  // [E] 0x789cc
}
// [E] finishInteractionGeometryUpdateForWindowId:（0x78ad0）：主线程断言（0xad519）→
// 快照（CopyPipVisibleScreenSnapshot(panel.screen?:mainScreen)，空即返）→ pwid 匹配
// [panel windowNumber] → 面板 frame 有效 → 锁内重发布面（+0x600=1/快照 memcpy）+ 预约
// 作废 + 样本作废 → PipStackSetPublishedBounds(rect,…) → stlrb 0 清全局标记。
// （官方尾段屏夹边族 0x78e3c+：deviceDescription[NSScreenNumber]→CGDisplayBounds 校验
// ——本仓 ClampPipBoundsToVisibleScreensGlobal 同语义承载 [I]）
- (void)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid {
  if (pthread_main_np() != 1) {
    PipLog("PiP geometry publication must run on main");  // [S] 0xad519
    return;
  }
  NSScreen *screen = _panel != nil ? [_panel screen] : nil;
  if (screen == nil) screen = [NSScreen mainScreen];
  PipScreenSnapshot snap;
  if (!PipCopyVisibleScreenSnapshot(screen, &snap)) return;
  if (_panel == nil) return;
  if (wid != 0 && (uint32_t)[_panel windowNumber] != wid) return;  // [E] 0x78bb8
  NSRect nf = ClampPipBoundsToVisibleScreensGlobal([_panel frame]);  // [I] 屏夹边承载官方尾段
  CGRect rect = (CGRect)nf;  // NSRect==CGRect 同型直赋
  if (CGRectIsNull(rect) || CGRectIsEmpty(rect)) return;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _publishedInteractionBounds = rect;
    _publishedBoundsValid = 1;  // [E] 快照在→+0x600=1
    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));
    _screenSnapshotMarker = snap.marker;
    [self invalidateSyntheticPointerDownReservationLocked];
    _ownershipSampleHasHit = 0;
    _ownershipSampleHitWid = 0;
    _ownershipSampleUnderWid = 0;
    _ownershipSampleTimeNs = 0;
  }
  PipStackSetPublishedBounds(self, rect, true);
  g_pipGeometryUpdateActive.store(0);  // [E] 0x78cdc stlrb 0
}
// [E] refreshInteractionGeometryCancelGesture:（0x79028）：主线程断言（0xad57f）→
// panel 非空 → begin…CancelGesture:e + finishInteractionGeometryUpdateForWindowId:（重试环）
- (void)refreshInteractionGeometryCancelGesture:(NSEvent *)e {
  if (pthread_main_np() != 1) {
    PipLog("PiP external geometry refresh must run on main");  // [S] 0xad57f
    return;
  }
  for (int i = 0; i < 4 && _panel != nil; i++) {  // [I] 有界重试（官方环条件同构）
    [self beginInteractionGeometryUpdateCancelGesture:e];
    uint32_t wid = (uint32_t)[_panel windowNumber];
    [self finishInteractionGeometryUpdateForWindowId:wid];
    if (g_pipGeometryUpdateActive.load() == 0) break;
  }
}
// —— 合成按下预约（纯簿记；无注入路径）——
// [E] invalidateSyntheticPointerDownReservationLocked（0x77d30 逐条清零族；调用方持
// _interactionMutex——"Locked" 即此）
- (void)invalidateSyntheticPointerDownReservationLocked {
  _syntheticReservationValid = 0;   // [E] +0xa78
  _syntheticReservationToken = 0;   // [E] +0xa80 q0
  _syntheticReservationToken2 = 0;  // [E] +0xa90 q0
  _syntheticReservationFlags = 0;
  _syntheticReservationPoint = CGPointZero;  // [E] +0xaa0 CGPointZero
  _syntheticReservationUnderWid = 0;         // [E] +0xab0
  _syntheticReservationTimeNs = 0;           // [E] +0xab8
}
// [E] publishInteractionReleaseOwnershipAtPoint:…（0x7874c）：锁内门族（+0xf8 世代/
// +0xa28 epoch/+0x104 锁存/underlyingWindowId!=0/handoffBounds 非空非 Null 且含点）→
// 重验后写预约/交接记录（+0xa78 族）。本仓为所有权移交簿记（观察面）；官方配合外部
// 注入方的 down 匹配消费——本仓无注入方，记录在案即可。
- (void)publishInteractionReleaseOwnershipAtPoint:(CGPoint)pt
                                     handoffBounds:(CGRect)bounds
                                underlyingWindowId:(uint32_t)uwid
                                       generation:(uint64_t)gen
                                  visibilityEpoch:(uint64_t)epoch {
  std::lock_guard<std::mutex> g(_interactionMutex);
  if (_interactionGeneration.load() != gen) return;         // [E] +0xf8
  if (_probeEpochSlot != epoch) return;                     // [E] +0xa28
  if (_interactionMonitorActive.load() == 0) return;        // [E] +0x104
  if (uwid == 0) return;
  if (CGRectIsNull(bounds) || CGRectIsEmpty(bounds)) return;
  if (!CGRectContainsPoint(bounds, pt)) return;
  _syntheticReservationValid = 1;
  _syntheticReservationPoint = pt;
  _syntheticReservationUnderWid = uwid;
  _syntheticReservationTimeNs = PipSteadyNs();
}
// [E] prepareSyntheticPointerDownAtPoint:（0x77d5c——反汇编核实：方法体内无任何
// CGEventPost/CGEventCreateMouseEvent 调用，仅预约登记+arc4random_buf 令牌+条件变量
// 等待；真实注入由外部注入方执行，本仓不提供注入路径=安全铁律合规）：锁内门族
// （先 invalidate 旧预约；+0x168/+0x100==2/+0x2c 已呈帧/已发布面含点）→ 全局准入 CAS
// 失败 → "PiP exact-point ownership query admission refused"（0xad399）→ 令牌生成 →
// 采样（"PiP synthetic admission sample token-request=%llu panel=%u frontmost=%u
// underlay=%u current=%d x=%.0f y=%.0f" 0xad3cb）→ 登记预约 → 等待/超时
// （"PiP exact-point ownership handshake timed out x=%.0f y=%.0f" 0xad438——本仓无
// 匹配生产方，恒走超时路径 [I]）
- (void)prepareSyntheticPointerDownAtPoint:(CGPoint)pt {
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x77da4 先清旧预约
    if (_interactionCancelled.load() != 0) return;           // [E] +0x168
    if (_interactionMonitorState.load() != 2) return;        // [E] +0x100==2 tapLive
    if (!_hasPresentedFrame) return;                         // [E] +0x2c
    if (_publishedBoundsValid != 1) return;
    if (!CGRectContainsPoint(_publishedInteractionBounds, pt)) return;
  }
  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) {  // [E] 0x77e28 族
    PipLog("PiP exact-point ownership query admission refused");  // [S] 0xad399
    return;
  }
  uint64_t token = 0;
  arc4random_buf(&token, sizeof(token));  // [E] 0x783ec 令牌
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);
  uint32_t frontmost = (uint32_t)(packed & 0xffffffffull);
  uint32_t under = (uint32_t)(packed >> 32);
  PipLog("PiP synthetic admission sample token-request=%llu panel=%u frontmost=%u "
         "underlay=%u current=%d x=%.0f y=%.0f",  // [S] 0xad3cb 逐字
         (unsigned long long)token, _interactionPanelWindowId, frontmost, under,
         (int)(frontmost == _interactionPanelWindowId ? 1 : 0), pt.x, pt.y);
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _syntheticReservationValid = 1;
    _syntheticReservationToken = token;
    _syntheticReservationPoint = pt;
    _syntheticReservationTimeNs = PipSteadyNs();
  }
  g_pipExactPointAdmission.store(0);
  PipLog("PiP exact-point ownership handshake timed out x=%.0f y=%.0f",  // [S] 0xad438（无等待方）
         pt.x, pt.y);
}
// [E] sampleInteractionOwnershipAtPoint:requiresNoUnderlay:（0x7c330——官方内部测试
// fixture，JS 面不导出）：主线程断言（0xad977 "PiP ownership fixture must run on main"）
// → isInteractionReady/panel/栈内三门（"not ready panel=%d inStack=%d" 0xad99e）→
// 已发布面含点（"point outside bounds valid=%d x=%.0f y=%.0f bounds=%.0f,%.0f %.0fx%.0f"
// 0xad9d2）→ CopyInteractiveWindowsAtPoint 即时采样 → front==panel 且 underlay 匹配
// requiresNoUnderlay（"mismatch panel=%u frontmost=%u underlay=%u requires-empty=%d
// x=%.0f y=%.0f" 0xada2f）→ 存样本
- (BOOL)sampleInteractionOwnershipAtPoint:(CGPoint)pt requiresNoUnderlay:(BOOL)noUnderlay {
  if (pthread_main_np() != 1) {
    PipLog("PiP ownership fixture must run on main");  // [S] 0xad977
    return NO;
  }
  if (![self isInteractionReady] || _panel == nil) {
    bool inStack = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContainsCtl(self); }
    PipLog("PiP ownership fixture not ready panel=%d inStack=%d",  // [S] 0xad99e
           (int)(_panel != nil), (int)inStack);
    return NO;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_publishedBoundsValid != 1 ||
        !CGRectContainsPoint(_publishedInteractionBounds, pt)) {
      PipLog("PiP ownership fixture point outside bounds valid=%d x=%.0f y=%.0f "
             "bounds=%.0f,%.0f %.0fx%.0f",  // [S] 0xad9d2
             (int)(_publishedBoundsValid == 1), pt.x, pt.y,
             _publishedInteractionBounds.origin.x, _publishedInteractionBounds.origin.y,
             _publishedInteractionBounds.size.width, _publishedInteractionBounds.size.height);
      return NO;
    }
  }
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);
  uint32_t front = (uint32_t)(packed & 0xffffffffull);
  uint32_t under = (uint32_t)(packed >> 32);
  if (front != _interactionPanelWindowId || (noUnderlay && under != 0)) {
    PipLog("PiP ownership fixture mismatch panel=%u frontmost=%u underlay=%u "
           "requires-empty=%d x=%.0f y=%.0f",  // [S] 0xada2f
           _interactionPanelWindowId, front, under, (int)(noUnderlay ? 1 : 0), pt.x, pt.y);
    return NO;
  }
  std::lock_guard<std::mutex> g(_interactionMutex);
  _ownershipSampleHasHit = front != 0 ? 1 : 0;
  _ownershipSamplePoint = pt;
  _ownershipSampleHitWid = front;
  _ownershipSampleUnderWid = under;
  _ownershipSampleGhostWid = best;
  _ownershipSampleTimeNs = PipSteadyNs();
  return YES;
}
// [E] copyInitialHitSurface（0x7ce80——hit-surface fixture，JS 面不导出）：主线程断言
// （0xadafa "PiP hit-surface fixture must run on main"）→ isInteractionReady → panel 非
// 忽略鼠标事件（commit 后形态）且可见 → 锁内门族（+0x100==2/+0x104）→ 已发布面中点
// 采样 → CopyInteractiveWindowsAtPoint(中点, interactionPanelWindowId) → 释双全局锁 →
// 打包 {packed} 返回（无命中 → nil）
- (id)copyInitialHitSurface {
  if (pthread_main_np() != 1) {
    PipLog("PiP hit-surface fixture must run on main");  // [S] 0xadafa
    return nil;
  }
  if (![self isInteractionReady] || _panel == nil) return nil;
  if ([_panel ignoresMouseEvents]) return nil;   // [E] 0x7cec8：忽略鼠标=未 commit
  if (![_panel isVisible]) return nil;           // [E] 0x7cef0
  CGPoint mid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionMonitorState.load() != 2) return nil;   // [E] +0x100==2
    if (_interactionMonitorActive.load() == 0) return nil;  // [E] +0x104
    mid = CGPointMake(CGRectGetMidX(_publishedInteractionBounds),
                      CGRectGetMidY(_publishedInteractionBounds));  // [E] 0x7cf68/0x7cf80
  }
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(mid, _interactionPanelWindowId, &packed, &best);
  g_pipOwnershipQueryActive.store(0);       // [E] 0x7cfd8 stlrb 双全局释放
  g_pipPanelBoundsQueryActive.store(0);
  if ((packed & 0xffffffffull) == 0) return nil;  // [E] 0x7cfe0 cmp w20
  return [NSNumber numberWithUnsignedLongLong:packed];  // 打包返回（消费面=内部 fixture [I]）
}
// —— displayLink 帧驱动（[E] enqueueImageForPresentation 0x80510 /
//     schedulePendingPresentationForGeneration 0x805ec 反汇编逐条）——
// 单槽串行门：fetch-add 序号（+0x70）→ CGImageRetain → 锁内（+0x80）重读 +0x70 仍为
// 本序号（期间无更新 fetch-add）且 presentedSerial（+0xc8）不超前才入槽（旧帧释放、
// +0xd0 清）→ 尾调 schedulePendingPresentationForGeneration:
- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen {
  if (image == nullptr) return;
  if (![self acceptsGeneration:gen]) return;
  uint64_t serial = _presentationSerial.fetch_add(1) + 1;  // [E] ldaddal +0x70
  CGImageRef held = CGImageRetain(image);                  // [E] CGImageRetain 自持
  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    if (_presentationSerial.load() != serial) {  // [E] cmp 重读 +0x70：已有更新入队
      CGImageRelease(held);
      return;
    }
    if (serial <= _presentedImageSerial) {  // [E] ldr +0xc8 cmp b.ls 门
      CGImageRelease(held);
      return;
    }
    if (_pendingImage != nullptr) CGImageRelease(_pendingImage);  // [E] 旧帧释放
    _pendingImage = held;
    _pendingImageSerial = serial;
    _pendingImagePresented = 0;  // [E] +0xd0 清
  }
  [self schedulePendingPresentationForGeneration:gen];
}
// [E] schedulePendingPresentationForGeneration:（0x805ec）：+0xd1 CAS 置 1（在飞即返）→
// dispatch_async(main, 块)：锁内取槽（presentedSerial 推进）清 +0xd1 → signpost
// "pip.frame.present"（0x80720 真 signpost interval begin/end）→ presentFrame:
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen {
  uint8_t idle = 0;
  if (!_pendingPresentationScheduled.compare_exchange_strong(idle, (uint8_t)1)) return;
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      CGImageRef img = nullptr;
      {
        std::lock_guard<std::mutex> g(self->_presentationMutex);
        if (self->_pendingImage != nullptr && !self->_pendingImagePresented) {
          img = self->_pendingImage;  // 所有权移交 presentFrame:（其内 CGImageRelease）
          self->_pendingImage = nullptr;
          self->_presentedImageSerial = self->_pendingImageSerial;  // [I] +0xc8 推进
          self->_pendingImagePresented = 1;
        }
        self->_pendingPresentationScheduled.store(0);  // [E] +0xd1 清（锁内）
      }
      if (img != nullptr) {
        os_signpost_id_t sid = OS_SIGNPOST_ID_INVALID;
        PIP_SIGNPOST_BEGIN("pip.frame.present", sid);  // [E] 0x80720
        [self presentFrame:img];
        PIP_SIGNPOST_END("pip.frame.present", sid);
      }
      (void)gen;
    }
    [self release];
  });
}
// [E] displayLink/setDisplayLink:（0x830e8/0x830f0：裸 ivar 直存 +0xbb8）
- (CVDisplayLinkRef)displayLink { return _displayLink; }
- (void)setDisplayLink:(CVDisplayLinkRef)link { _displayLink = link; }
// —— 官方访问子面（[E] 0x83120-0x83210 簇：直存直取；objc_getProperty 族以等价
//     直接 ivar 承载——MRR 语义一致）——
- (BOOL)running { return _running; }
- (void)setRunning:(BOOL)flag { _running = flag; }
- (BOOL)hasPresentedFrame { return _hasPresentedFrame; }
- (BOOL)isGroupHiddenFlag { return _hideRequested.load() != 0; }  // [E] +0xb50（shouldCaptureLegacyFrame 双字节门同址）
- (BOOL)isTaskCompletedFlag { return _captureHidden.load() != 0; }  // [E] +0xb51（任务完成冻结截帧同址）
- (BOOL)hasCompletionBadge {
  std::lock_guard<std::mutex> g(_interactionMutex);
  return _completionBadge != nil;  // [E] +0xb78 徽标指针（互斥下判空）
}
- (NSString *)groupKey { return _groupKey == nil ? @"" : _groupKey; }
- (void)setGroupKey:(NSString *)key {
  if (key == _groupKey) return;
  NSString *old = _groupKey;
  _groupKey = [key copy];
  [old release];
}
- (int)width { return _width; }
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
- (id)verifiedConfiguration { return _verifiedConfiguration; }
- (void)setVerifiedConfiguration:(id)cfg {
  if (cfg == _verifiedConfiguration) return;
  id old = _verifiedConfiguration;
  _verifiedConfiguration = [cfg retain];
  [old release];
}
// [E] adaptSourceRectModeFromFrame:generation:（0x7f774——位级像素扫描）：帧 >=96px
// （0x60）→ CGBitmapContext(kCGBlendModeCopy) 绘制 → 中线行 8 采样像素 alpha 全 <0x28
// （40）=内容不满铺（信箱/柱箱）→ 宽高比失配（填充率计算族）→ 去抖时间门 → sourceRect
// 模式翻转（"global"(0xfc54)/"none"(0x80a) [S]）→ 逐字日志 + stlr 门复位
- (void)adaptSourceRectModeFromFrame:(CGImageRef)frame generation:(uint64_t)gen {
  (void)gen;
  if (frame == nullptr) return;
  size_t w = CGImageGetWidth(frame), h = CGImageGetHeight(frame);
  if (w < 0x60 || h < 0x60) return;  // [E] 0x7f7ec/0x7f7f4：96px 下限
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  if (cs == nullptr) return;
  uint32_t *buf = (uint32_t *)calloc(w * 4, 4);
  CGContextRef ctx = buf != nullptr
                         ? CGBitmapContextCreate(buf, w, h, 8, w * 4, cs,
                                                 kCGImageAlphaPremultipliedLast |
                                                     kCGBitmapByteOrder32Big)
                         : nullptr;
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) { free(buf); return; }
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);  // [E] 0x7f854
  CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), frame);
  // 中线行采样 8 像素（[E] [x2-0xc…x2+0x10] 步长 4 字节族——RGBA alpha 字节）
  size_t row = h / 2;
  bool rowTransparent = true;
  for (int i = 0; i < 8 && rowTransparent; i++) {
    size_t x = w / 8 * (i + 1);
    if (x >= w) x = w - 1;
    uint8_t alpha = (uint8_t)(buf[row * w + x] & 0xff);
    if (alpha >= 0x28) rowTransparent = false;  // [E] 0x28=40 阈值
  }
  CGContextRelease(ctx);
  free(buf);
  if (rowTransparent) {
    int64_t nowNs = PipSteadyNs();
    if (_sourceRectFlipNs != 0 && nowNs - _sourceRectFlipNs < 2000000000LL) return;  // [I] 2s 去抖
    _sourceRectFlipNs = nowNs;
    _sourceRectModeGlobal = !_sourceRectModeGlobal;  // 模式翻转（global↔none）
    double fillW = (double)w, fillH = (double)h;
    PipLog("pip sourceRect mode flip -> %s (fill=%.2fx%.2f) wid=%u",  // [S] 0xadf5a 逐字
           _sourceRectModeGlobal ? "global" : "none", fillW, fillH, _windowId);
  }
}
// ===== verified SCK 截帧管线（[S] SCScreenshotManager 形态；探针环境不可观测 [I]）====='''
patch("A15 运行时组方法块", A15_ANCHOR, A15_NEW)

# ============ A16. verified 残段方法（插在 @implementation 尾） ============
A16_ANCHOR = """    [self startDisplayLinkLocked];
  }
}
@end"""
A16_NEW = '''    [self startDisplayLinkLocked];
  }
}
// ===================== [批次 pip-controller-runtime] verified 残段 =====================
// [E] refreshVerifiedCaptureSource（0x7e824 反汇编逐条）：主线程断言（0xaddc9 "PiP
// capture source refresh must run on the main thread"）→ verified 门 → scWindow 非空 →
// pid>=1 → bundle 非空 → LivePidMatchesExpectedBundle → [scWindow
// owningApplication].processID==pid → bundleIdentifier caseInsensitiveCompare 相等 →
// SCContentFilter initWithDesktopIndependentWindow: 重建 → setVerifiedFilter: →
// buildVerifiedConfigurationForContentSize:{width,height} sourceRect:[scWindow frame] →
// setVerifiedConfiguration: → 逐字日志
- (BOOL)refreshVerifiedCaptureSource {
  if (pthread_main_np() != 1) {
    PipLog("PiP capture source refresh must run on the main thread");  // [S] 0xaddc9
    return NO;
  }
  if (!_verified) return NO;
  id scWindow = _verifiedWindow;
  if (scWindow == nil) return NO;
  if (_expectedPid < 1) return NO;
  if (_expectedBundleId == nil) return NO;
  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;
  id app = [(DroraSCStubSCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(DroraSCStubSCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(DroraSCStubSCRunningApplication *)app bundleIdentifier];
  if (bid == nil) return NO;
  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  Class filterCls = NSClassFromString(@"SCContentFilter");
  if (filterCls == Nil) return NO;
  id newFilter = [[(DroraSCStubSCContentFilter *)[filterCls alloc]
      initWithDesktopIndependentWindow:scWindow] retain];  // [E] 0x7e9dc 构造
  if (newFilter == nil) return NO;
  self.verifiedFilter = newFilter;  // MRR 属性置换
  [newFilter release];
  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);
  CGRect frame = [(DroraSCStubSCWindow *)scWindow frame];
  id cfg = [self buildVerifiedConfigurationForContentSize:contentSize sourceRect:frame];
  self.verifiedConfiguration = cfg;
  PipLog("verified capture source refreshed wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xade00
  return YES;
}
// [E] refreshVerifiedCompositeWindow:actualWindowId:（0x7eeb8）：主线程断言（0xade72
// "PiP composite refresh must run on main"）→ scWindow 非空 → presentationWindowId!=0 →
// [scWindow windowID]==presentationWindowId → pid/bundle/LivePid…/owningApplication 三元组
// 全验 → setActualWindowId: + setVerifiedWindow: + refreshVerifiedCaptureSource
- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid {
  if (pthread_main_np() != 1) {
    PipLog("PiP composite refresh must run on main");  // [S] 0xade72
    return NO;
  }
  if (scWindow == nil) return NO;
  if (_presentationWindowId == 0) return NO;
  if ([(DroraSCStubSCWindow *)scWindow windowID] != (uint32_t)_presentationWindowId) return NO;
  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;
  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;
  id app = [(DroraSCStubSCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(DroraSCStubSCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(DroraSCStubSCRunningApplication *)app bundleIdentifier];
  if (bid == nil || [bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  [self setActualWindowId:wid];
  [self setVerifiedWindow:scWindow];
  return [self refreshVerifiedCaptureSource];
}
// [E] releaseVerifiedCaptureResourcesOffMain（0x7fdac）：三元（configuration/filter/window）
// 读出+置 nil（主线程）→ 任一非空 → 异步队列释放（官方 +0xd8 队列槽；AppKit/SCK 对象
// 离主线程释放语义——[I] 队列取 QOS_UTILITY 全局队列）
- (void)releaseVerifiedCaptureResourcesOffMain {
  id cfg = _verifiedConfiguration;
  id filter = _verifiedFilter;
  id win = _verifiedWindow;
  self.verifiedConfiguration = nil;
  self.verifiedFilter = nil;
  self.verifiedWindow = nil;
  if (cfg == nil && filter == nil && win == nil) return;
  [cfg retain];
  [filter retain];
  [win retain];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    [cfg release];
    [filter release];
    [win release];
  });
}
// [E] createPanelForVerifiedMode:（0x74984——verified 面板骨架；"NSPanel created hidden
// mode=%s" 0xaceb5 的模式串定案 [S]："verified"(0xaced4)/"legacy"(0xacedd)——勘正旧 [I]
// 取值）：收敛到既有 buildPanelOnUI:height:（面板形态已对齐：borderless/floating level/
// clearColor/corner curve 等），补官方 mode 日志
- (BOOL)createPanelForVerifiedMode:(BOOL)verifiedMode {
  int w = _width > 0 ? _width : 320;
  int h = _height > 0 ? _height : 240;
  BOOL ok = [self buildPanelOnUI:w height:h];
  if (ok)
    PipLog("NSPanel created hidden mode=%s",
           verifiedMode ? "verified" : "legacy");  // [S] 0xaceb5+0xaced4/0xacedd
  return ok;
}
// [E] stop（0x82df4 反汇编逐条）：主线程断言 → PipLog("stop")（0xae511 逐字）→ 世代自增
// （+0x10 fetch_add）+ 连败/限速/在飞计数族清零（+0x18..+0x70 原子复位）→ setRunning:NO →
// stopInteractionMonitor → 锁内释放单槽待呈现帧（+0xc0）→ panel 拆除（setDelegate:nil/
// orderOut:/setPanel:nil）→ displayLink Stop/Release 置 nil → 截帧 timer cancel →
// setImageView:nil → releaseVerifiedCaptureResourcesOffMain（verified 三元离主释放）。
// （官方另有 verified 时 removeObserver 分支——本仓 stopOnUI 全量 removeObserver 承载 [I]）
- (void)stop {
  if (pthread_main_np() != 1) {
    PipLog("PiP stop must run on the main thread");  // [I] 断言文案（官方行号段）
    return;
  }
  PipLog("stop");  // [S] 0xae511
  _generation = _generation + 1;  // [E] fetch_add(+0x10)
  _consecutiveCaptureFailures.store(0);
  _consecutiveIdentityFailures.store(0);
  _captureInFlight.store(0);
  _pendingPresentations.store(0);
  _pendingVerifiedCaptures.store(0);
  _lastFrameActivityNs.store(0);
  _lastLegacyCaptureTimeNs.store(0);
  _lastCaptureScheduleTimeNs.store(0);
  [self setRunning:NO];
  [self stopInteractionMonitor];
  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    if (_pendingImage != nullptr) { CGImageRelease(_pendingImage); _pendingImage = nullptr; }
  }
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  if (_panel != nil) {
    [_panel setDelegate:nil];
    [_panel orderOut:nil];
    PipPumpMainTick();
    [_panel close];
    self.panel = nil;
  }
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  self.imageView = nil;
  self.closeButton = nil;
  self.completionBadge = nil;
  [self releaseVerifiedCaptureResourcesOffMain];
}
// [E] startLegacyWithWindowId:width:height:（0x813d8 反汇编逐条）：主线程断言 → 身份
// 置位（windowId/presentationWindowId/actualWindowId 同源；pid=0；bundle=""；verified=NO；
// identityCapture=NO）→ 宽高下限 → createPanelForVerifiedMode:NO → CVDisplayLink
// CreateWithActiveCGDisplays/SetOutputCallback/CGMainDisplayID/SetCurrentCGDisplay/Start
// 链（失败 → stop）→ setRunning:YES → 逐字日志
- (BOOL)startLegacyWithWindowId:(uint32_t)wid width:(int)w height:(int)h {
  if (pthread_main_np() != 1) {
    PipLog("PiP legacy start must run on main");  // [I] 断言文案（官方 0x8222 段行号）
    return NO;
  }
  [self setWindowId:wid];
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:0];
  [self setExpectedBundleId:@""];
  [self setVerified:NO];
  [self setIdentityVerifiedWindowIdCapture:NO];
  if (w < 1) w = 320;  // [I] 官方下限值（cmp #1 族）
  if (h < 1) h = 240;
  [self setWidth:w];
  [self setHeight:h];
  if (![self createPanelForVerifiedMode:NO]) return NO;
  if (![self startDisplayLinkLocked]) {  // [E] CVDisplayLink 六符号链（既有 dlopen 桥）
    [self stop];  // [E] 官方失败路径 [self stop]
    return NO;
  }
  [self setRunning:YES];
  PipLog("CVDisplayLink started wid=%u", wid);  // [S] 0xae280
  return YES;
}
// [E] startWithVerifiedWindowId:…（0x819a8）：主线程断言 → LivePidMatchesExpectedBundle
// 门 → 身份置位（verified=YES/identityCapture=YES；requestedWidth/Height 落位）→ 宽高
// 按 sourceSize 宽高比收敛 → createPanelForVerifiedMode:YES → CVDisplayLink 链 →
// setRunning → "identity-verified window-id capture started wid=%u pid=%d"（0xae368）
- (BOOL)startWithVerifiedWindowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                      sourceSize:(CGSize)srcSize
                            width:(int)w
                           height:(int)h {
  if (pthread_main_np() != 1) {
    PipLog("PiP verified start must run on main");  // [I] 断言文案（官方 0x8305 段行号）
    return NO;
  }
  if (!PipLivePidMatchesExpectedBundle(pid, bundle)) return NO;  // [E] 0x81a0c
  [self setWindowId:wid];
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:pid];
  [self setExpectedBundleId:bundle];
  [self setVerified:YES];
  [self setIdentityVerifiedWindowIdCapture:YES];
  if (w < 1) w = 320;
  if (h < 1) h = 240;
  [self setRequestedWidth:w];
  [self setRequestedHeight:h];
  if (srcSize.width > 0 && srcSize.height > 0) {  // [E] sourceSize 宽高比收敛族
    double scale = (double)w / srcSize.width;
    int sh = (int)(srcSize.height * scale);
    if (sh >= 1) h = sh;
  }
  [self setWidth:w];
  [self setHeight:h];
  if (![self createPanelForVerifiedMode:YES]) return NO;
  if (![self startDisplayLinkLocked]) {
    [self stop];  // [E] 官方失败路径 [self stop]
    return NO;
  }
  [self setRunning:YES];
  PipLog("identity-verified window-id capture started wid=%u pid=%d", wid, pid);  // [S] 0xae368
  return YES;
}
// [E] startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:
// （0x81cfc——SCK 窗对象路径；官方主体=startWithVerifiedWindowId 同构+SCWindow 身份）：
// 身份三元组置位 → verified=YES/identityCapture=NO（SCK 路径无需回退）→ 面板 → SCK
// 截帧管线（既有 startVerifiedScreenshotPipeline 承载官方 SCStream 定时截帧形态）
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h {
  if (pthread_main_np() != 1) return NO;
  if (scWindow == nil) return NO;
  if (!PipLivePidMatchesExpectedBundle(pid, bundle)) return NO;
  [self setWindowId:wid];
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:pid];
  [self setExpectedBundleId:bundle];
  [self setVerified:YES];
  [self setIdentityVerifiedWindowIdCapture:NO];
  if (w < 1) w = 320;
  if (h < 1) h = 240;
  [self setRequestedWidth:w];
  [self setRequestedHeight:h];
  [self setWidth:w];
  [self setHeight:h];
  [self setVerifiedWindow:scWindow];
  if (![self createPanelForVerifiedMode:YES]) return NO;
  [self setRunning:YES];
  [self startVerifiedScreenshotPipeline];  // SCK 定时截帧管线（void；失败内置 identity 回退）
  return YES;
}
@end'''
patch("A16 verified 残段", A16_ANCHOR, A16_NEW)

# ============ A17. PipEnqueueImageOnMain 接官方单槽呈现 ============
A17_ANCHOR = """      if ([ctl isRunningFlag] && [ctl acceptsGeneration:generation]) [ctl presentFrame:img];
      else CGImageRelease(img);"""
A17_NEW = """      // [批次 pip-controller-runtime] 官方单槽呈现链：enqueueImageForPresentation:
      // generation:（0x80510）内部 CGImageRetain 自持+单槽置换+合并调度——此处释放
      // 自有引用（所有权移交语义与官方一致）
      if ([ctl isRunningFlag] && [ctl acceptsGeneration:generation])
        [ctl enqueueImageForPresentation:img generation:generation];
      CGImageRelease(img);"""
patch("A17 enqueue 接单槽", A17_ANCHOR, A17_NEW)

# ============ A18. presentFrame signpost 化（保留调试日志） ============
A18_ANCHOR = """      PipLog("pip.frame.present");  // [S] 0xaf2a6 事件名（signpost 族 [I] 映射为日志）"""
A18_NEW = """      PIP_SIGNPOST_EVENT("pip.frame.present");  // [E] 0xaf2a6 事件名（批次：真 os_signpost）
      PipLog("pip.frame.present");  // 调试日志保留（ZCODE_CUA_PIP_DEBUG 观测面；官方为 signpost）"""
patch("A18 presentFrame signpost", A18_ANCHOR, A18_NEW)

# ============ A19/A20. drag.apply / capture.skipped.drag signpost 化 ============
A19_ANCHOR = """  PipLog("pip.drag.apply");  // [S] 0xaf297 事件名（signpost 族 [I] 映射为日志）"""
A19_NEW = """  PIP_SIGNPOST_EVENT("pip.drag.apply");  // [E] 0xaf297（真 os_signpost）
  PipLog("pip.drag.apply");  // 调试日志保留"""
patch("A19 drag.apply signpost", A19_ANCHOR, A19_NEW)

A20_ANCHOR = """    PipLog("pip.capture.skipped.drag");  // [S] 0xaf2b8 事件名"""
A20_NEW = """    PIP_SIGNPOST_EVENT("pip.capture.skipped.drag");  // [E] 0xaf2b8（真 os_signpost）
    PipLog("pip.capture.skipped.drag");  // 调试日志保留"""
patch("A20 capture.skipped signpost", A20_ANCHOR, A20_NEW)




# ============ A27. stopInteractionMonitor 纯信号式（tap 块单一属主） ============
A27_ANCHOR = """// [S] stopInteractionMonitor（0xf68a4）
- (void)stopInteractionMonitor {
  _interactionMonitorActive.store(0);
  _interactionMonitorState.store(0);
  _interactionCancelled.store(1);
  CFMachPortRef tap = nullptr;
  CFRunLoopSourceRef src = nullptr;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    tap = _eventTap;
    src = _eventTapSource;
    _eventTap = nullptr;
    _eventTapSource = nullptr;
  }
  if (tap != nullptr) CGEventTapEnable(tap, false);
  if (src != nullptr) {
    CFRunLoopRemoveSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
    CFRelease(src);
  }
  if (tap != nullptr) CFRelease(tap);
}"""
A27_NEW = """// [E] stopInteractionMonitor（0x7cc5c 反汇编逐条，批次 pip-controller-runtime 勘正为纯
// 信号式）：可见性 epoch+1（ldaddal +0x108）→ +0x104 清 → +0x114 cancelled 置位 →
// [panel setIgnoresMouseEvents:YES] → +0x110（interactionPanelWindowId）清 → 世代自增
// → 锁内 invalidateSyntheticPointerDownReservationLocked。官方不触碰 tap/source——拆除
// 由 tap 块泵循环（三守卫：世代/state==2/tap 有效）退出后自 retire，单一属主。
// （探针实证根因：旧实现主线程直释 tap/source 与块退休路径双重释放→CFRunLoopSourceInvalidate
// EXC_BREAKPOINT，node-2026-11-20-205714.ips）
- (void)stopInteractionMonitor {
  _interactionVisibilityEpoch.fetch_add(1);   // [E] ldaddal +0x108
  _interactionMonitorActive.store(0);         // [E] +0x104 清
  _interactionCancelled.store(1);             // [E] +0x114
  if (_panel != nil) [_panel setIgnoresMouseEvents:YES];  // [E] 0x7cc90
  _interactionPanelWindowId = 0;              // [E] +0x110 清
  _interactionGeneration.fetch_add(1);        // [E] 世代失效（tap 块泵循环守卫）
  _interactionMonitorState.store(0);          // 泵循环守卫归零
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x7cd48
  }
}"""
patch("A27 stopInteractionMonitor 信号式", A27_ANCHOR, A27_NEW)




# ============ A29. isInteractionReady 头部无泵宿主挂起泄放 ============
A29_ANCHOR = """// [S] isInteractionReady（0x7917c [E] 反汇编逐条）
- (BOOL)isInteractionReady {
  if (!_running) return NO;"""
A29_NEW = """// [S] isInteractionReady（0x7917c [E] 反汇编逐条）
- (BOOL)isInteractionReady {
  // [批次 pip-controller-runtime][E] 无泵宿主挂起发布泄放：JS 调用线程=主线程在此触发
  // 官方「主队列迟到 ^publish」的等价承载（此时栈已登记、tap 已 live——探针实证序：
  // PipStartPanel 入栈发生在 startOnUI 返回后，内联发布必早于栈登记故不可行）
  if (pthread_main_np() == 1 && _pumplessPublishPending != 0) {
    _pumplessPublishPending = 0;
    if (_interactionMonitorState.load() == 2)
      [self publishInteractionMonitorForGeneration:_pumplessPublishGen];
  }
  if (!_running) return NO;"""
patch("A29 挂起泄放", A29_ANCHOR, A29_NEW)

def apply(path):
    with open(path, encoding="utf-8") as f:
        src = f.read()
    for name, anchor, replacement, count in PATCHES:
        n = src.count(anchor)
        if n != count:
            print(f"锚点失配 [{name}]: 期望 {count} 处，实测 {n} 处", file=sys.stderr)
            return 1
        src = src.replace(anchor, replacement, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"OK: {len(PATCHES)} 补丁全部命中")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("用法: python3 pip-controller-runtime.py <generate-mac-rebuilt.py 副本路径>",
              file=sys.stderr)
        sys.exit(2)
    sys.exit(apply(sys.argv[1]))
