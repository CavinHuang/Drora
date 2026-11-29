#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""c3-sckstream-batch12 —— 批次 12 C3 SCStream 常驻流域补丁（B1「域架构差 4 项」消化）。

锚定对象：generate-mac-rebuilt.py（批次 11 后基线）。
用法：
  python3 batches/c3-sckstream-batch12.py <target=generate-mac-rebuilt.py>   # 应用
  python3 batches/c3-sckstream-batch12.py <target> --check                   # 只校验锚

补丁组（全部 anchor replace，失败即整体退出非零、不落盘）：
  P1  全局预算族：g_pipVerifiedPendingBudget（0xbc680）+ g_pipGeometryProbeInFlight
      （0xbc676）——[S] tick 0x82604/0x823c0/0x82c14。
  P2  ivar 族：_pendingVerifiedCaptures/_consecutiveVerifiedIdentityFailures/
      _verifiedStopping（旧近似承载）→ 官方常驻流域 10 ivar（+0x18 acceptingFrames/
      +0x19 verifiedCaptureInFlight/+0x1c captureInFlightTicks/+0x20 outstandingCaptures/
      +0x24 captureBackpressureShown/+0x40 captureSequence/+0x68 lastCaptureAdmittedAtNs/
      +0x78 geometryProbeTicks）＋ _pendingImageSerial→_pendingFrameEpoch、
      _pendingImagePresented→_pendingPresentationIsHide、_presentedImageSerial 删除。
  P3  init 复位族对齐（+ PipCopyLiveWindowSizeForIdentity 全局 helper 前置，[S] 0x744cc）。
  P4  声明面：startResolvedVerifiedWindow/captureVerifiedOnceWithFilter/
      noteVerifiedTimerIdentityWatchdog/noteVerifiedCaptureDrained →
      startVerifiedPersistentStream（常驻流核心，官方 startWithVerifiedWindow 尾段）。
  P5  presentFrame 移除 _hideRequested/_captureHidden 复位（官方 0x80c2c 无此二写——
      复位会解冻 task-completed 冻结面板；worker 侧复位链保留）。
  P6  requestHideForGeneration: → 官方单槽 epoch 序（0x80970：fetch-add +0x70 →
      锁内置槽 {image=0, epoch=serial, isHide=1} → 释放旧帧 → 尾调 schedule…；
      不写 +0xb50/+0xb51 门字节）+ hideCaptureUntilNextFrame 官方全量体（0x80a20：
      setImage:nil → +0x2c 清零 → +0x108 epoch++ → +0x104/+0x114 清 → 互斥段
      （拖拽门下 +0x578 清、+0x5e0 面板界清、预约失效）→ 已发布界清零 →
      ignoresMouseEvents + orderOut）。
  P7  enqueueImageForPresentation: 门对齐（+0xc8 pendingFrameEpoch<=serial，
      无 presentedSerial）+ schedulePendingPresentationForGeneration: 块对齐
      （无条件取槽 {image,epoch,isHide} → epoch==0 跳过 → signpost →
      acceptsGeneration → +0x70==epoch → isHide 分支 hideCaptureUntilNextFrame /
      verified&&!identity&&verifiedWindow==nil 拆除竞态门 → present；@try/@finally
      EH 形态（b1 P8）保持）。
  P8  常驻流核心重写：startResolvedVerifiedWindow + noteVerifiedTimerIdentityWatchdog +
      captureVerifiedOnceWithFilter → startVerifiedPersistentStream（refresh 门 +
      官方复位族 + _generation ldaddal + dispatch_source_timer 200ms/leeway 10ms on
      _pipFramesQueue（+0xd8 串行帧队列）+ tick 块官方全链：弱载 → acceptsGeneration →
      拖拽 signpost → groupHidden/taskCompleted 门 → 非 lead 1s 节流（+0x68）→
      LivePidMatches 每拍身份复核（成功=清零+epoch++；失败=captureSequence++/inFlight 清/
      ticks 清/计数++ 旧值 2 → epoch 守卫主队列块「verified identity invalid」停面）→
      几何探针 3 拍一次（+0x78 计数、全局 0xbc676 CAS 单飞、CopyLiveWindowSizeForIdentity
      on UTILITY 全局队列、主队列 syncVerifiedGeometryToSourceBounds）→ 准入
      （inFlight swap、ticks 2s 陈旧 requestHide（+0x60）、19 拍墨停
      （captureSequence++/门清/refresh 主队列块）、全局预算 CAS 8 上限、
      背压字节 swap-once + requestHide + 主队列停面块「verified capture budget
      exhausted」、准入成功=背压清+sequence+++outstanding++ →
      [SCScreenshotManager captureImageWithFilter:configuration:completionHandler:]
      完成块官方体（预算--（<=0 钳 0）、outstanding--（旧值<=8 清背压）、
      sequence 新鲜度门、inFlight/ticks 清、acceptsGeneration、error/像素门 →
      noteSuccess+adapt+enqueue 直调（完成线程）；失败 → noteFailure +
      第 10 连败 refresh 主队列块）。
  P9  startVerifiedScreenshotPipeline 改派官方核心（失败 → 既有 identity 回退承载）。
  P10 startWithVerifiedWindow:windowId:… 官方全量体（macOS14 门 → SCWindow 身份链
      （windowID/processID/bundle caseInsensitiveCompare/LivePidMatches）→
      requestedWidth max(w,360)/requestedHeight max(h,240) → scWindow frame 等比
      宽高（16/10 下限、frinth round、min 1）→ createPanelForVerifiedMode →
      setVerifiedWindow → refreshVerifiedCaptureSource 失败 stop→NO → 常驻流核心）。
  P11 stop 对齐（+0x70 epoch++ 屏障 + 槽三元组清零（image/epoch/isHide，释放旧帧）；
      verifiedTimer cancel+release 已在 stopVerifiedCaptureTimerLocked）。

依据与验收：batches/c3-sckstream-batch12.md（官方反汇编 0x819a8/0x81cfc/0x82248 族/
0x80510/0x805ec/0x80654/0x80970/0x80a20/0x80c2c/0x82de8 逐段 [S]）。
"""

import sys

TARGET = sys.argv[1] if len(sys.argv) > 1 else "generate-mac-rebuilt.py"
CHECK = "--check" in sys.argv

PATCHES = []


def patch(pid, old, new):
    PATCHES.append((pid, old, new))


# ---------------------------------------------------------------------------
# P1 全局预算族（[S] 0xbc680 pending 预算 / 0xbc676 几何探针单飞）
patch("P1-globals", """static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8
""",
"""static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8
// [批次 c3-sckstream-batch12] verified 常驻流域全局族（[S] tick 0x82604 ldapr/
// 0x82618 casal / 0x823c0 casalb / 0x82c14 ldaddal）：
// 0xbc680=verified 待回预算（全局 int32，准入 +1（8 上限熔断）、完成 -1（<=0 钳 0））；
// 0xbc676=几何探针单飞字节（CAS 0→1，探针完成清）。
static std::atomic<int32_t> g_pipVerifiedPendingBudget{0};   // [S] 0xbc680
static std::atomic<uint8_t> g_pipGeometryProbeInFlight{0};   // [S] 0xbc676
""")

# P2 ivar 族（旧近似承载 → 官方常驻流 ivar 族）
patch("P2-ivars", """  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d"
  int _consecutiveVerifiedIdentityFailures;        // [E] SCK 定时器身份复核计数（0x82920 族）
  std::atomic<uint8_t> _verifiedStopping;         // [I] 预算熔断只记一次守卫
""",
"""  // —— [批次 c3-sckstream-batch12] verified 常驻流域官方 ivar 族（官方偏移
  //    [S] _OBJC_IVAR_$ 读值：+0x18 _acceptingFrames/+0x19 _captureInFlight(verified)/
  //    +0x1c _captureInFlightTicks/+0x20 _outstandingCaptures/
  //    +0x24 _captureBackpressureShown/+0x40 _captureSequence/
  //    +0x68 _lastCaptureAdmittedAtNs/+0x78 _geometryProbeTicks；旧稿
  //    _pendingVerifiedCaptures/_consecutiveVerifiedIdentityFailures/_verifiedStopping
  //    为 per-controller 近似承载，本批按官方整族重建）——
  std::atomic<uint8_t> _acceptingFrames;          // [S] +0x18（start 置 1/stop 清 0）
  std::atomic<uint8_t> _verifiedCaptureInFlight;  // [S] +0x19（tick 准入 swap 门）
  std::atomic<uint32_t> _captureInFlightTicks;    // [S] +0x1c（在飞停滞拍数）
  std::atomic<uint32_t> _outstandingCaptures;     // [S] +0x20（在途回调计数）
  std::atomic<uint8_t> _captureBackpressureShown; // [S] +0x24（预算耗尽 once 门）
  std::atomic<uint64_t> _captureSequence;         // [S] +0x40（准入序号，完成块新鲜度门）
  std::atomic<int64_t> _lastCaptureAdmittedAtNs;  // [S] +0x68（非 lead 1s 节流时间戳）
  std::atomic<uint32_t> _geometryProbeTicks;      // [S] +0x78（3 拍一次几何探针计数）
""")

# P2b 单槽字段语义对齐（_pendingFrameEpoch / _pendingPresentationIsHide）
patch("P2b-slot-ivars", """  std::atomic<uint64_t> _presentationSerial;      // [E] +0x70：fetch-add 序号
  std::mutex _presentationMutex;                  // [E] +0x80
  CGImageRef _pendingImage;                       // [E] +0xc0：单槽待呈现帧（MRR 手动持有）
  uint64_t _pendingImageSerial;                   // [E] +0xc0 高半：槽序号对
  uint64_t _presentedImageSerial;                 // [E] +0xc8：已呈现序号（enqueue 比对门）
  uint8_t _pendingImagePresented;                 // [E] +0xd0：新待呈现帧清零
  std::atomic<uint8_t> _pendingPresentationScheduled;  // [E] +0xd1：合并调度门（CAS）
""",
"""  std::atomic<uint64_t> _presentationSerial;      // [S] +0x70 _visibilityEpoch：呈现/遮蔽序
  std::mutex _presentationMutex;                  // [S] +0x80 _pendingFrameMutex
  CGImageRef _pendingImage;                       // [S] +0xc0 _pendingFrameImage（MRR 手动持有）
  uint64_t _pendingImageSerial;                   // [S] +0xc8 _pendingFrameEpoch（呈现块取槽清零）
  uint8_t _pendingPresentationIsHide;             // [S] +0xd0（enqueue 清 0/requestHide 置 1）
  std::atomic<uint8_t> _pendingPresentationScheduled;  // [S] +0xd1 _framePresentationScheduled
""")

# P3a init 复位族
patch("P3a-init-budget", """    _readinessDeadlineEpoch.store(0);
    _pendingVerifiedCaptures.store(0);
    _verifiedStopping.store(0);
""",
"""    _readinessDeadlineEpoch.store(0);
    _acceptingFrames.store(0);
    _verifiedCaptureInFlight.store(0);
    _captureInFlightTicks.store(0);
    _outstandingCaptures.store(0);
    _captureBackpressureShown.store(0);
    _captureSequence.store(0);
    _lastCaptureAdmittedAtNs.store(0);
    _geometryProbeTicks.store(0);
""")

# P3b init 槽族
patch("P3b-init-slot", """    _presentationSerial.store(0);
    _pendingImage = nullptr;
    _pendingImageSerial = 0;
    _presentedImageSerial = 0;
    _pendingImagePresented = 0;
    _pendingPresentationScheduled = 0;
""",
"""    _presentationSerial.store(0);
    _pendingImage = nullptr;
    _pendingImageSerial = 0;
    _pendingPresentationIsHide = 0;
    _pendingPresentationScheduled = 0;
""")

# P3c PipCopyLiveWindowSizeForIdentity（[S] 0x744cc 逐条）
patch("P3c-livewinsize", """  CFRelease(list);
  return found;
}
// [I] 面板可见性（commit 判据；官方同用 windowserver 查询族 "windowserver_frontmost" 串）
""",
"""  CFRelease(list);
  return found;
}
// [S] CopyLiveWindowSizeForIdentity（0x744cc 逐条；消费方=verified 常驻流几何探针块
// .175（0x829c0）/legacy worker 0x73f28/0x74058/verified 回取 0x923d4）：wid/pid 门 →
// CGWindowListCopyWindowInfo(0x8=IncludingWindow, wid) → 单窗 → OwnerPID/Number 双验 →
// Bounds dictionaryWithRepresentation → w>0 且 h>0 → outSize={w,h}+outRect（nil 可）→ 1。
static bool PipCopyLiveWindowSizeForIdentity(uint32_t windowId, int32_t pid, CGSize *outSize,
                                             CGRect *outRect) {
  if (windowId == 0 || pid < 1 || outSize == nullptr) return false;  // [E] 0x744ec-0x744fc
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, windowId);
  if (list == nullptr) return false;                                  // [E] 0x74518
  bool ok = false;
  if (CFArrayGetCount(list) == 1) {                                   // [E] 0x74524 cmp #1
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
    CFNumberRef pidN = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID);
    CFNumberRef numN = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
    CFDictionaryRef boundsD = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
    if (pidN != nullptr && numN != nullptr && boundsD != nullptr) {   // [E] 0x74590 ccmp 族
      int32_t ownerPid = 0;
      uint32_t number = 0;
      CGRect rect = CGRectZero;
      if (CFNumberGetValue(pidN, kCFNumberIntType, &ownerPid) &&
          CFNumberGetValue(numN, kCFNumberIntType, &number) &&
          ownerPid == pid && number == windowId &&                  // [E] 0x745d0/0x745dc
          CGRectMakeWithDictionaryRepresentation(boundsD, &rect) &&
          rect.size.width > 0.0 && rect.size.height > 0.0) {        // [E] 0x745f4-0x74610
        outSize->width = rect.size.width;
        outSize->height = rect.size.height;
        if (outRect != nullptr) *outRect = rect;                     // [E] 0x74618 cbz x24
        ok = true;
      }
    }
  }
  CFRelease(list);
  return ok;
}
// [I] 面板可见性（commit 判据；官方同用 windowserver 查询族 "windowserver_frontmost" 串）
""")

# P4 声明面
patch("P4-decls", """- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect;
- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen;
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg;
// [批次 a2-pip-batch10] SCK 定时器身份复核（官方 startWithVerifiedWindow
// block_invoke.173 0x82920 同族——独立于 fallback 变体 0xadfd5 的第二条管线）
- (void)noteVerifiedTimerIdentityWatchdog;
- (void)startVerifiedScreenshotPipeline;
""",
"""- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect;
// [批次 c3-sckstream-batch12] verified 常驻流核心（官方 startWithVerifiedWindow:
// windowId:expectedPid:expectedBundleId:width:height: 0x81f5c 起尾段：refresh 门 +
// 复位族 + dispatch_source_timer 200ms on +0xd8 串行帧队列 + tick 全链）
- (BOOL)startVerifiedPersistentStream;
- (void)startVerifiedScreenshotPipeline;
""")

# P4b noteVerifiedCaptureDrained 声明+定义删除（预算载体换全局 0xbc680）
patch("P4b-drained-decl", """- (int)noteQueuedPresentation;
- (void)notePresentationDrained;
- (void)noteVerifiedCaptureDrained;
""",
"""- (int)noteQueuedPresentation;
- (void)notePresentationDrained;
""")
patch("P4c-drained-def", """- (int)noteQueuedPresentation { return _pendingPresentations.fetch_add(1) + 1; }
- (void)notePresentationDrained { _pendingPresentations.fetch_sub(1); }
- (void)noteVerifiedCaptureDrained { _pendingVerifiedCaptures.fetch_sub(1); }
""",
"""- (int)noteQueuedPresentation { return _pendingPresentations.fetch_add(1) + 1; }
- (void)notePresentationDrained { _pendingPresentations.fetch_sub(1); }
""")

# P5 presentFrame 复位移除（官方 0x80c2c 无 +0xb50/+0xb51 写）
patch("P5-presentframe", """      PipPumpMainTick();
      _hideRequested.store(0);  // requestHide 复位（新帧已到）
      _captureHidden.store(0);
      [_imageView setHidden:NO];
""",
"""      PipPumpMainTick();
      // [批次 c3-sckstream-batch12] 移除 _hideRequested/_captureHidden 复位：官方
      // presentFrame:（0x80c2c）无 +0xb50/+0xb51 写点——present 复位会解冻
      // task-completed/冻结面板（+0xb51 写点=freeze/badge 族）；截帧环复位归 worker
      // （B1 P3 已对齐），requestHide 不再写门字节（P6 官方单槽形）。
      [_imageView setHidden:NO];
""")

# P6 requestHide + hideCaptureUntilNextFrame 官方体
patch("P6-hide-pair", """// [S] -[ZcPipController requestHideForGeneration:]（0x7f7161）+ hideCaptureUntilNextFrame
// （0x7f718e；断言文案 "PiP capture hiding must run on the main thread" 0xae049）：
// 截帧前遮旧帧；presentFrame 新帧到达后复位。
- (void)requestHideForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;
  _hideRequested.store(1);
  if ([NSThread isMainThread]) {
    [self hideCaptureUntilNextFrame];
  } else {
    [self retain];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self hideCaptureUntilNextFrame];
      [self release];
    });
  }
}
- (void)hideCaptureUntilNextFrame {
  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert 文案 [S]；日志代中止
    PipLog("PiP capture hiding must run on the main thread");
    return;
  }
  _captureHidden.store(1);
  if (_imageView != nil && _hasPresentedFrame) {
    [_imageView setHidden:YES];  // 旧帧遮蔽，直到下一帧 present 复位
    PipPumpMainTick();
  }
}
""",
"""// [S] requestHideForGeneration:（0x80970 逐条）+ hideCaptureUntilNextFrame（0x80a20
// 逐条；断言文案 "PiP capture hiding must run on the main thread" 0xae049）。
// [批次 c3-sckstream-batch12] 官方单槽 epoch 序（暂停恢复机制）：hide 与新帧共用
// 呈现槽——acceptsGeneration 门 → fetch-add +0x70（_visibilityEpoch 呈现序）→
// 锁内重读 +0x70 仍为本序且槽 epoch（+0xc8）<=本序才置槽（旧帧释放、槽 epoch=本序、
// +0xd0 isHide=1）→ 尾调 schedulePendingPresentationForGeneration:（主队列块按槽
// isHide 分派 hideCaptureUntilNextFrame）。旧稿「门字节 + 直调 hide」两处形态差
// 勘正：官方 requestHide 不写 +0xb50/+0xb51 门字节（门=groupHidden/taskCompleted，
// freeze/badge 族专用）。
- (void)requestHideForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;                        // [E] 0x80988
  uint64_t serial = _presentationSerial.fetch_add(1) + 1;           // [E] ldaddal +0x70
  CGImageRef oldImage = nullptr;
  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    if (_presentationSerial.load(std::memory_order_acquire) == serial &&  // [E] ldapr 重读
        _pendingImageSerial <= serial) {                            // [E] 0x809b4 cmp b.ls
      oldImage = _pendingImage;
      _pendingImage = nullptr;                                       // [E] stp xzr,x22
      _pendingImageSerial = serial;
      _pendingPresentationIsHide = 1;                                // [E] 0x809f0 strb w8=1
    }
  }
  if (oldImage != nullptr) CGImageRelease(oldImage);                 // [E] 0x80a00
  [self schedulePendingPresentationForGeneration:gen];               // [E] 0x80a1c 尾调
}
// [S] hideCaptureUntilNextFrame（0x80a20 逐条）：主线程门 → imageView setImage:nil →
// +0x2c _hasPresentedFrame 清 → +0x108 _interactionVisibilityEpoch ++ → +0x104/
// +0x114 清 → 互斥段（非拖拽时 +0x578 手势可见 epoch 清、+0x5e0 面板界清零、
// 合成按下预约失效、+0xb40/+0xb30 拖拽增量清）→ 已发布界清零（flag=0 官方存
// CGRectZero）→ panel setIgnoresMouseEvents:YES + orderOut:0（下一帧 present 复显）。
- (void)hideCaptureUntilNextFrame {
  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert 文案 [S]；日志代中止
    PipLog("PiP capture hiding must run on the main thread");
    return;
  }
  [[self imageView] setImage:nil];                                  // [E] 0x80a44-0x80a5c
  _hasPresentedFrame = NO;                                          // [E] 0x80a68 stlrb wzr +0x2c
  _interactionVisibilityEpoch.fetch_add(1);                         // [E] 0x80a70 ldaddal +0x108
  _interactionMonitorActive.store(0);                               // [E] 0x80a7c stlrb +0x104
  _interactionCancelled.store(0);                                   // [E] 0x80a84 stlrb +0x114
  {
    std::lock_guard<std::mutex> g(_interactionMutex);               // [E] 0x80a8c +0x118
    if (_interactionDragging.load() == 0)                           // [E] 0x80a94 ldrb +0x168
      _interactionGestureVisibilityEpochSlot = 0;                   // [E] 0x80a9c str xzr +0x578
    _interactionPanelBounds = CGRectZero;                           // [E] 0x80aa4 str q 族 +0x5e0
    _interactionPanelBoundsValid = 0;                               // [E] 0x80ab4 strb +0x600
    [self invalidateSyntheticPointerDownReservationLocked];         // [E] 0x80ab8
    _pendingDragApply.store(0);                                     // [E] 0x80ac0 strb +0xb40
    _pendingDragDX = 0.0;                                           // [E] 0x80ac4 movi +0xb30
    _pendingDragDY = 0.0;
  }
  PipStackSetPublishedBounds(self, CGRectZero, false);              // [E] 0x80ae4 flag=0
  NSPanel *panel = [self panel];
  if (panel != nil) [panel setIgnoresMouseEvents:YES];              // [E] 0x80afc
  panel = [self panel];
  if (panel != nil) [panel orderOut:nil];                           // [E] 0x80b24 orderOut:0
}
""")

# P7 enqueue 门 + schedule 块对齐
patch("P7-enqueue", """// —— displayLink 帧驱动（[E] enqueueImageForPresentation 0x80510 /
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
""",
"""// —— displayLink 帧驱动（[S] enqueueImageForPresentation 0x80510 /
//     schedulePendingPresentationForGeneration 0x805ec 反汇编逐条）——
// 单槽串行门（[批次 c3-sckstream-batch12] 官方定谳）：fetch-add 序号（+0x70
// _visibilityEpoch）→ CGImageRetain → 锁内（+0x80 _pendingFrameMutex）重读 +0x70
// 仍为本序号（期间无更新 fetch-add）且槽 epoch（+0xc8 _pendingFrameEpoch）<=本序号
// 才入槽（旧帧释放、槽 epoch=本序号、+0xd0 isHide 清）→ 尾调
// schedulePendingPresentationForGeneration:。无 presentedSerial 簿记（呈现块取槽即
// 清零槽 epoch——[E] 0x80698 str xzr）。
- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen {
  if (image == nullptr) return;                                    // [E] 0x80524 cbz x2
  if (![self acceptsGeneration:gen]) return;
  uint64_t serial = _presentationSerial.fetch_add(1) + 1;  // [E] ldaddal +0x70
  CGImageRef held = CGImageRetain(image);                  // [E] CGImageRetain 自持
  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    if (_presentationSerial.load(std::memory_order_acquire) != serial) {  // [E] ldapr 重读
      CGImageRelease(held);
      return;
    }
    if (_pendingImageSerial > serial) {  // [E] 0x80574 cmp b.ls 门（槽更新则弃）
      CGImageRelease(held);
      return;
    }
    if (_pendingImage != nullptr) CGImageRelease(_pendingImage);  // [E] 旧帧释放
    _pendingImage = held;
    _pendingImageSerial = serial;
    _pendingPresentationIsHide = 0;  // [E] 0x805b8 strb wzr +0xd0（槽=图像非遮蔽）
  }
  [self schedulePendingPresentationForGeneration:gen];
}
""")

patch("P7-schedule", """// [E] schedulePendingPresentationForGeneration:（0x805ec）：+0xd1 CAS 置 1（在飞即返）→
// dispatch_async(main, 块)：锁内取槽（presentedSerial 推进）清 +0xd1 → signpost
// "pip.frame.present"（0x80720 真 signpost interval begin/end）→ presentFrame:
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen {
  uint8_t idle = 0;
  if (!_pendingPresentationScheduled.compare_exchange_strong(idle, (uint8_t)1)) return;
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      CGImageRef img = nullptr;
      @try {  // [S] b1-compiler-batch11：官方唯一 ObjC EH 站点（0x80654-0x8095c
             // @try/@finally 形）——finally=signpost end + 自持 CGImageRelease
             // （0x80844-0x808b0）；异常路径 objc_begin_catch→清理→end_catch→
             // Unwind_Resume 重抛（0x808f0-0x80944 landing pad 族）。
        {
          std::lock_guard<std::mutex> g(self->_presentationMutex);
          if (self->_pendingImage != nullptr && !self->_pendingImagePresented) {
            img = CGImageRetain(self->_pendingImage);  // 块自持一引用（0x8068c 取槽官方形）；
                                                       // presentFrame: 既有释放保持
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
          PIP_SIGNPOST_END("pip.frame.present", sid);    // finally 内对齐 0x80844 族
        }
        (void)gen;
      } @finally {
        // [S] 0x80844-0x808b0：finally 清理（异常时也执行）——signpost end 幂等承载 +
        // 自持引用释放（正常流=Retain/Release 对；presentFrame: 释放另一引用）。
        if (img != nullptr) CGImageRelease(img);
      }
    }
    [self release];
  });
}
""",
"""// [S] schedulePendingPresentationForGeneration:（0x805ec）：+0xd1 swap 置 1（在飞
// 即返）→ dispatch_async(main, 块)：锁内无条件取槽三元组 {image(+0xc0), epoch(+0xc8),
// isHide(+0xd0)} 并清零（+0xd1 锁内清）→ epoch==0 跳过（空槽）→ signpost
// "pip.frame.present"（0x80720 真 signpost interval begin/end）→ acceptsGeneration →
// ldapr +0x70==epoch（呈现序新鲜度）→ isHide 分支 hideCaptureUntilNextFrame /
// verified&&!identityVerified&&verifiedWindow==nil 拆除竞态门（0x80780-0x807b4）
// → present。官方 presentFrame: 收 NSImage 且不释放 CGImage（块 finally 单释放）；
// 本仓 presentFrame:(CGImageRef) 承载（b1 P8 所有权契约）——块自持引用+finally 释放
// 对（presentFrame: 释放另一引用）保持。
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen {
  uint8_t idle = 0;
  if (!_pendingPresentationScheduled.compare_exchange_strong(idle, (uint8_t)1)) return;
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      CGImageRef img = nullptr;
      uint64_t slotEpoch = 0;
      uint8_t slotIsHide = 0;
      @try {  // [S] b1-compiler-batch11：官方唯一 ObjC EH 站点（0x80654-0x8095c
             // @try/@finally 形）——finally=signpost end + 自持 CGImageRelease
             // （0x80844-0x808b0）；异常路径 objc_begin_catch→清理→end_catch→
             // Unwind_Resume 重抛（0x808f0-0x80944 landing pad 族）。
        {
          std::lock_guard<std::mutex> g(self->_presentationMutex);
          img = self->_pendingImage;                       // [E] 0x80688 ldp（取槽官方形：
          slotEpoch = self->_pendingImageSerial;           //   块接管槽引用，槽即清零）
          slotIsHide = self->_pendingPresentationIsHide;   // [E] 0x8068c ldrb +0xd0
          self->_pendingImage = nullptr;                   // [E] 0x80690 str xzr
          self->_pendingImageSerial = 0;                   // [E] 0x80698 str xzr
          self->_pendingPresentationIsHide = 0;            // [E] 0x806a0 strb wzr
          self->_pendingPresentationScheduled.store(0);    // [E] 0x806a8 stlrb +0xd1（锁内）
        }
        if (slotEpoch != 0) {                              // [E] 0x806b8 cbz x27（空槽跳过）
          os_signpost_id_t sid = OS_SIGNPOST_ID_INVALID;
          PIP_SIGNPOST_BEGIN("pip.frame.present", sid);    // [E] 0x80720
          if ([self acceptsGeneration:gen] &&              // [E] 0x8074c
              self->_presentationSerial.load(std::memory_order_acquire) == slotEpoch) {
            if (slotIsHide != 0) {                         // [E] 0x8076c cbz w23
              [self hideCaptureUntilNextFrame];            // [E] 0x80770（单槽遮蔽派发）
            } else if (img != nullptr) {
              // [E] 0x80780-0x807b4：verified&&!identityVerified 时 verifiedWindow==nil
              // → 面板已拆（停面竞态）——跳过呈现（官方空跳，帧丢弃）。
              bool tornDown = [self verifiedFlag] &&
                             ![self identityVerifiedWindowIdCaptureFlag] &&
                             [self verifiedWindow] == nil;
              if (!tornDown) [self presentFrame:img];
            }
          }
          PIP_SIGNPOST_END("pip.frame.present", sid);      // finally 内对齐 0x80844 族
        }
        (void)gen;
      } @finally {
        // [S] 0x80844-0x808b0：finally 清理（异常时也执行）——signpost end 幂等承载 +
        // 自持引用释放（正常流=Retain/Release 对；presentFrame: 释放另一引用）。
        if (img != nullptr) CGImageRelease(img);
      }
    }
    [self release];
  });
}
""")

# P8 常驻流核心重写（startResolvedVerifiedWindow + noteVerifiedTimerIdentityWatchdog +
#    captureVerifiedOnceWithFilter → startVerifiedPersistentStream）
patch("P8-persistent-core", """- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen {
  (void)gen;
  if (_verifiedFilter == nil) return NO;
  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);
  id cfg = [self buildVerifiedConfigurationForContentSize:contentSize sourceRect:CGRectNull];
  if (cfg == nil) return NO;
  [self captureVerifiedOnceWithFilter:_verifiedFilter configuration:cfg];
  // [S] b1-compiler-batch11：QOS 0(DEFAULT)→0x11(UTILITY)。官方全二进制 7 处
  // dispatch_get_global_queue 无 0 值用点；verified 截帧管线同族 0x823e0
  // mov w0,#0x11（SCStream 帧处理器内全局队列）。本 timer=官方 SCStream 常驻流
  // 的 SCScreenshotManager 替代承载（sck-frame-stream 裁定形态），队列 QOS 族
  // 值对齐 0x11。
  dispatch_source_t timer = dispatch_source_create(
      DISPATCH_SOURCE_TYPE_TIMER, 0, 0,
      dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));  // [S] 0x823e0 w0=0x11
  if (timer == nullptr) return YES;  // 首帧已捕获，仅周期截帧缺失
  // [I] 500ms 周期（官方间隔不可观测；节拍族与 legacy lead 200ms 区间内取中）
  dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)0.5 * NSEC_PER_SEC),
                            (uint64_t)0.5 * NSEC_PER_SEC, (uint64_t)0.1 * NSEC_PER_SEC);
  __block DroraPipController *timerCtl = [self retain];
  __block id timerFilter = [_verifiedFilter retain];
  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      if (![timerCtl isRunningFlag]) return;
      [timerCtl noteVerifiedTimerIdentityWatchdog];  // [E] 0x82920 族：每拍身份复核
      id cfg2 = [timerCtl buildVerifiedConfigurationForContentSize:contentSize
                                                        sourceRect:CGRectNull];
      if (cfg2 != nil) [timerCtl captureVerifiedOnceWithFilter:timerFilter configuration:cfg2];
    }
  });
  dispatch_source_set_cancel_handler(timer, ^{
    [timerFilter release];
    [timerCtl release];
  });
  dispatch_resume(timer);
  self.verifiedCaptureTimer = timer;
  dispatch_release(timer);
  PipLog("verified SCScreenshotManager timer started wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xae49c
  return YES;
}
// [E] 官方 startWithVerifiedWindow block_invoke.173（0x82920 [S] 文案挂载点）：
// SCK 定时器每拍 CG 身份复核——失配计数≥3（阈值与 fallback 管线同族 [I]）→
// [S] "verified identity invalid; stopping wid=%u pid=%d failures=%d"（0xae401，
// 无 "fallback" 前缀=独立管线文案）+ 停 timer + 主队列 stop + PipStackRemove；
// 匹配即清零。旧稿 SCK 定时器无身份复核=路径缺失补齐
- (void)noteVerifiedTimerIdentityWatchdog {
  bool ok = _expectedPid == 0 ||
            PipWindowMatchesIdentity(_windowId, _expectedPid,
                                     std::string([_expectedBundleId UTF8String] ?: ""));
  if (ok) {
    _consecutiveVerifiedIdentityFailures = 0;
    return;
  }
  _consecutiveVerifiedIdentityFailures += 1;
  if (_consecutiveVerifiedIdentityFailures < 3) return;
  PipLog("verified identity invalid; stopping wid=%u pid=%d failures=%d",
         _windowId, _expectedPid, _consecutiveVerifiedIdentityFailures);  // [S] 0xae401
  [self stopVerifiedCaptureTimerLocked];
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopOnUI];
    PipStackRemoveCtl(self);
    [self release];
  });
}
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg {
  if (_pendingVerifiedCaptures.load() > 2) {  // [S] 预算（pending=%d 形态；阈值 [I] 2）
    uint8_t wasStopping = 0;
    if (_verifiedStopping.compare_exchange_strong(wasStopping, (uint8_t)1)) {  // 只记一次+停 timer
      PipLog("verified capture budget exhausted; stopping wid=%u pending=%d",  // [S] 0xae43f
             _windowId, (int)_pendingVerifiedCaptures.load());
      [self stopVerifiedCaptureTimerLocked];  // dispatch_source_cancel 线程安全（timer 线程）
      [self retain];
      dispatch_async(dispatch_get_main_queue(), ^{
        [self stopOnUI];
        PipStackRemoveCtl(self);
        [self release];
      });
    }
    return;
  }
  _pendingVerifiedCaptures.fetch_add(1);
  uint64_t gen = _generation;
  int32_t expPid = _expectedPid;
  NSString *expBundle = _expectedBundleId;
  // MRR：block 拷贝自动 retain self/expBundle（CGImageRef 为纯指针，所有权手动：
  // present 路径移交 presentFrame:，其余路径本块释放）
  [SCScreenshotManager
      captureImageWithFilter:filter
               configuration:cfg
          completionHandler:^(CGImageRef image, NSError *error) {
            // 完成回调（SCK 内部队列）：身份复核 → 主线程 present/熔断
            bool identityOk = true;
            if (expPid != 0)
              identityOk = PipWindowMatchesIdentity([self windowId], expPid,
                                                    std::string([expBundle UTF8String] ?: ""));
            // [E] 官方线程模型：身份/帧连败计数在回调线程原子累加（仅最终 stop 块投主队列）
            [self noteVerifiedCaptureDrained];  // pending 计数在完成时回落（否则 3 轮即预算耗尽）
            if (!identityOk) {
              [self noteDisplayLinkIdentityFailureForGeneration:gen];  // 3 连败同族 [I]
            } else if (image == nullptr || error != nil ||
                       !ImageHasVisiblePixels(image)) {
              // [E] 0x82ca4/0x82cac（批次 lambda-blocks 对齐）：error 非空（cbnz
              // x22）或全透明帧（ImageHasVisiblePixels=0）同走帧失败路径；
              // 像素门=32px 截断位图逐 alpha 字节>0xf（0x74664 复刻，见上方）
              [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
            } else {
              // [E] 0x82cb4-0x82cd8（批次 lambda-blocks 接线）：真帧序=
              // noteDisplayLinkFrameSuccess → adaptSourceRectModeFromFrame:
              // generation:（回调线程位——重扫描不占主）→ enqueue（下方主队列块
              // PipEnqueueImageOnMain 承载）。adapt 此前无调用点（旧稿悬空方法）
              [self noteDisplayLinkFrameSuccess];
              [self adaptSourceRectModeFromFrame:image generation:gen];
              // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证：
              // 直接 CGImageRelease=过度释放 EXC_BREAKPOINT，node-2026-11-20-152319.ips）——
              // 显式 CGImageRetain 自持，present/过期路径只释放自持引用
              CGImageRef img = CGImageRetain(image);
              [self retain];
              dispatch_async(dispatch_get_main_queue(), ^{
                @autoreleasepool {
                  if ([self acceptsGeneration:gen]) {
                    [self noteDisplayLinkIdentitySuccess];
                    PipEnqueueImageOnMain(self, img, gen);
                  } else {
                    CGImageRelease(img);
                  }
                }
                [self notePresentationDrained];
                [self release];
              });
            }
          }];
}
""",
"""// ===== [批次 c3-sckstream-batch12] verified 常驻流核心（官方 startWithVerifiedWindow
// 0x81f5c-0x820cc 尾段 + tick 块 0x82248-0x827c8 + 完成块 0x82bf4-0x82d8c [S] 逐段）：
// refresh 门（失败 stop→NO）→ 复位族（+0x10 gen ldaddal/+0x18=1/+0x19=0/+0x1c=0/
// +0x24=0/+0x28=0/+0x2c=0/+0x30=0/+0x38=0/+0x40=0/+0x78=0）→ setRunning →
// dispatch_source_timer(interval 0x0BEBC200=200ms, leeway 0x989680=10ms) on
// _pipFramesQueue（+0xd8 串行帧队列——B1 P2 的「全局 UTILITY 队列」勘正：官方
// dispatch_source_create 第 4 参 ldr x3,[x24,#0xd8]=ivar 串行队列）→ tick 块全链 →
// "verified SCScreenshotManager timer started" 日志。旧稿 500ms 周期 [I] 勘正为
// 官方 [S] 200ms/10ms。=====
- (BOOL)startVerifiedPersistentStream {
  if (![self refreshVerifiedCaptureSource]) {  // [E] 0x81f5c（startOnUI 流等价位：
    [self stop];                               //   面板已建，refresh 失败仍官方 stop→NO）
    return NO;                                 // [E] 0x820d0-0x820d4
  }
  // [E] 0x81f64-0x81fbc 复位族（新会话清零：世代屏障 + 计数/门/探针全清）
  _generation = _generation + 1;               // [E] ldaddal +0x10（tick 捕获新世代）
  uint64_t newGen = _generation;
  _acceptingFrames.store(1, std::memory_order_release);        // [E] stlrb +0x18=1
  _verifiedCaptureInFlight.store(0, std::memory_order_release);// [E] stlrb +0x19=0
  _captureInFlightTicks.store(0, std::memory_order_release);   // [E] stlr +0x1c=0
  _captureBackpressureShown.store(0, std::memory_order_release);// [E] stlrb +0x24=0
  _consecutiveCaptureFailures.store(0);                        // [E] stlr +0x28=0
  _hasPresentedFrame = NO;                                     // [E] stlrb +0x2c=0
  _consecutiveIdentityFailures.store(0);                       // [E] stlr +0x30=0
  _identityFailureEpoch.store(0);                              // [E] stlr +0x38=0
  _captureSequence.store(0);                                   // [E] stlr +0x40=0
  _geometryProbeTicks.store(0);                                // [E] stlr +0x78=0
  [self setRunning:YES];                       // [E] 0x81fc0-0x81fc8
  // [E] 0x81fcc-0x82094：timer on +0xd8 串行帧队列；块捕获={bundle copy(strong),
  // weak self, gen, pid}——MRC 禁 __weak 局部（clang 诊断实证）→ malloc 弱单元
  // 手工承载（objc_initWeak/loadWeakRetained/destroyWeak 与官方块 copy/destroy
  // helper 同一运行时调用族；cancel handler=官方 destroy 位）。
  dispatch_source_t timer =
      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _pipFramesQueue);  // [E] ldr x3,[+0xd8]
  if (timer == nullptr) return YES;  // [I] 建流失败仅缺周期截帧（官方无此门——
                                     // dispatch_source_create 串行队列上不失败）
  NSString *bundleCopy = [[self expectedBundleIdOfPanel] copy];  // [E] 0x81fcc copy
  int32_t pid = _expectedPid;
  id *weakCell = (id *)malloc(sizeof(id));
  objc_initWeak(weakCell, self);
  dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 200000000ull /*0x0BEBC200*/,
                            10000000ull /*0x989680*/);            // [E] 0x82018-0x82028
  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      // —— tick 块（0x82248-0x827c8 [S] 逐段）——
      DroraPipController *ctl = (DroraPipController *)objc_loadWeakRetained(weakCell);
      if (ctl == nil) return;                                    // [E] 0x82274 cbz
      uint64_t gen = newGen;
      if (![ctl acceptsGeneration:gen]) { [ctl release]; return; }  // [E] 0x82280
      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）
        PIP_SIGNPOST_EVENT("pip.capture.skipped.drag");           // [E] 0x822b8-0x822f0
        PipLog("pip.capture.skipped.drag");  // 调试日志保留（官方为 signpost）
        [ctl release];
        return;
      }
      if (ctl->_hideRequested.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb50
        [ctl release];
        return;
      }
      if (ctl->_captureHidden.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb51
        [ctl release];
        return;
      }
      {  // [E] 0x82310-0x82380：非 lead 面板 1s 准入节流（全局栈 front 判定 +
         // +0x68 _lastCaptureAdmittedAtNs 1s 窗口）
        bool isLead = false;
        {
          std::lock_guard<std::mutex> g(g_pipMutex);
          isLead = !g_pipPanels.empty() && g_pipPanels.front() == ctl;
        }
        if (!isLead) {
          int64_t admitted = ctl->_lastCaptureAdmittedAtNs.load(std::memory_order_acquire);
          if (admitted >= 1 && PipSteadyNs() - admitted < 1000000000ll) {  // 0x3B9ACA00
            [ctl release];
            return;
          }
        }
      }
      if (PipLivePidMatchesExpectedBundle(pid, bundleCopy)) {  // [E] 0x82384-0x82390
        // —— 身份通过：清零 + epoch++（官方 tick 内联，不走 noteDisplayLinkIdentitySuccess）
        ctl->_consecutiveIdentityFailures.store(0, std::memory_order_release);  // 0x82394
        ctl->_identityFailureEpoch.fetch_add(1);            // [E] 0x8239c ldaddal +0x38
        // —— 几何探针（0x823a8-0x8245c）：+0x78 计数 3 拍一次（旧值>=2 → 清零 +
        //    全局 0xbc676 CAS 单飞 → UTILITY 全局队列 CopyLiveWindowSizeForIdentity →
        //    主队列块 _2（0x82a8c）：acceptsGeneration && verified →
        //    syncVerifiedGeometryToSourceBounds:（探针 rect））
        uint32_t probeOld = ctl->_geometryProbeTicks.fetch_add(1);  // [E] 0x823ac
        if (probeOld >= 2) {                                 // [E] 0x823b0 cmp #2
          ctl->_geometryProbeTicks.store(0, std::memory_order_release);  // 0x823bc
          uint8_t idle = 0;
          if (g_pipGeometryProbeInFlight.compare_exchange_strong(idle, (uint8_t)1)) {  // 0x823c0
            uint32_t probeWid = [ctl windowId];              // [E] 0x823d4
            id *weakCell2 = (id *)malloc(sizeof(id));        // 弱单元在 tick 位建立（.175
            objc_initWeak(weakCell2, ctl);                   // 块仅捕获 cell 指针——官方
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // 0x823e0
              @autoreleasepool {
                CGSize size = CGSizeZero;
                CGRect rect = CGRectNull;
                bool got = PipCopyLiveWindowSizeForIdentity(probeWid, pid, &size, &rect);
                g_pipGeometryProbeInFlight.store(0, std::memory_order_release);  // 0x82a10
                if (!got) {                                   // [E] 0x82a14 cbz w0
                  objc_destroyWeak(weakCell2);
                  free(weakCell2);
                  return;
                }
                // [E] 0x82a18-0x82a70：主队列块 _2（0x82a8c）：weak load →
                // acceptsGeneration → verified → syncVerifiedGeometryToSourceBounds:
                dispatch_async(dispatch_get_main_queue(), ^{
                  @autoreleasepool {
                    DroraPipController *c2 = (DroraPipController *)objc_loadWeakRetained(weakCell2);
                    if (c2 != nil) {                         // [E] 0x82aaa cbz
                      if ([c2 acceptsGeneration:gen] && [c2 verifiedFlag])  // 0x82aac/0x82ac0
                        [c2 syncVerifiedGeometryToSourceBounds:rect];       // 0x82ad0
                      [c2 release];
                    }
                    objc_destroyWeak(weakCell2);
                    free(weakCell2);
                  }
                });
              }
            });
          }
        }
      } else {
        // —— 身份失败（0x82530-0x825f0）：captureSequence++（在途回调作废）→
        //    inFlight/ticks 清 → 计数++（旧值 2=第 3 连败）→ requestHide →
        //    主队列块 .173（0x82894）：epoch 守卫 + 计数>=3 + 复核仍失配 →
        //    "verified identity invalid; stopping" + stop + PipStackRemove
        ctl->_captureSequence.fetch_add(1);                  // [E] 0x82538 ldaddal +0x40
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x8253c
        ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x82544
        int prevIdentityFails = ctl->_consecutiveIdentityFailures.fetch_add(1);  // 0x8254c
        [ctl requestHideForGeneration:gen];                  // [E] 0x82554
        if (prevIdentityFails == 2) {                        // [E] 0x82568 cmp #2（第 3 连败）
          uint64_t epochSnapshot = ctl->_identityFailureEpoch.load(std::memory_order_acquire);
          int32_t pidSnap = pid;                             // [E] 块捕获 {bundle,weak,gen,epoch,pid}
          id *weakCell3 = (id *)malloc(sizeof(id));
          objc_initWeak(weakCell3, ctl);
          dispatch_async(dispatch_get_main_queue(), ^{        // [E] 0x825dc
            @autoreleasepool {
              DroraPipController *c3 = (DroraPipController *)objc_loadWeakRetained(weakCell3);
              if (c3 != nil) {                               // [E] 0x828b8 cbz
                if ([c3 acceptsGeneration:gen] &&            // [E] 0x828c4
                    c3->_identityFailureEpoch.load(std::memory_order_acquire) == epochSnapshot &&  // 0x828cc
                    c3->_consecutiveIdentityFailures.load(std::memory_order_acquire) >= 3 &&  // 0x828e4
                    !PipLivePidMatchesExpectedBundle(pidSnap, bundleCopy)) {  // 0x828f8
                  PipLog("verified identity invalid; stopping wid=%u pid=%d failures=%d",
                         [c3 windowId], [c3 expectedPid], 3);  // [S] 0xae401（failures=3 常量捕获）
                  [c3 stop];                                  // [E] 0x82930
                  PipStackRemoveCtl(c3);                      // [E] 0x82938
                }
                [c3 release];
              }
              objc_destroyWeak(weakCell3);
              free(weakCell3);
            }
          });
        }
        [ctl release];
        return;  // [E] 0x825f0 b 0x827a8（身份失败拍不截帧）
      }
      // —— 准入（0x82460-0x824ac 停滞路径 / 0x825f4-0x825fc 获准路径）——
      uint8_t oldInFlight =
          ctl->_verifiedCaptureInFlight.exchange((uint8_t)1);  // [E] 0x82464 swpalb +0x19
      if ((oldInFlight & 1u) != 0) {
        // 在飞停滞：ticks++ → 2s 无有效帧 requestHide（+0x60 陈旧门）→ 19 拍墨停
        uint32_t ticksOld = ctl->_captureInFlightTicks.fetch_add(1);  // [E] 0x82474
        int64_t lastValid = ctl->_lastFrameActivityNs.load(std::memory_order_acquire);  // 0x8247c
        if (lastValid >= 1 && PipSteadyNs() - lastValid >= 2000000000ll)  // 0x77359400
          [ctl requestHideForGeneration:gen];                // [E] 0x824a0（陈旧帧遮蔽）
        if (ticksOld >= 0x13) {                              // [E] 0x824ac cmp #0x13（19）
          ctl->_captureSequence.fetch_add(1);                // [E] 0x824b8（在途回调作废）
          ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x824c0
          ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x824c4
          [ctl requestHideForGeneration:gen];                // [E] 0x824d0
          id *weakCell4 = (id *)malloc(sizeof(id));          // [E] 0x824dc：主队列块 .176
          objc_initWeak(weakCell4, ctl);                     //   （0x82afc）：acceptsGeneration
          dispatch_async(dispatch_get_main_queue(), ^{        //   → refreshVerifiedCaptureSource
            @autoreleasepool {
              DroraPipController *c4 = (DroraPipController *)objc_loadWeakRetained(weakCell4);
              if (c4 != nil) {
                if ([c4 acceptsGeneration:gen]) [c4 refreshVerifiedCaptureSource];
                [c4 release];
              }
              objc_destroyWeak(weakCell4);
              free(weakCell4);
            }
          });
        }
        [ctl release];
        return;  // [E] 0x824ac b 0x827a8（在飞拍不重复准入）
      }
      // 获准（0x825f4）：ticks 清 + 准入时间戳 → 全局预算 CAS（>7 熔断 / +1）
      ctl->_captureInFlightTicks.store(0, std::memory_order_release);  // [E] 0x825f4
      ctl->_lastCaptureAdmittedAtNs.store(PipSteadyNs());   // [E] 0x825fc str +0x68
      int32_t budget = g_pipVerifiedPendingBudget.load(std::memory_order_acquire);  // 0x8260c
      bool budgetOk = false;
      if (budget <= 7) {                                     // [E] 0x82610 cmp #7
        int32_t expected = budget;
        budgetOk = g_pipVerifiedPendingBudget.compare_exchange_strong(expected, budget + 1);
        while (!budgetOk && expected <= 7) {                 // [E] 0x8261c-0x82634 CAS 重试环
          budget = expected;
          budgetOk = g_pipVerifiedPendingBudget.compare_exchange_strong(expected, budget + 1);
        }
      }
      if (!budgetOk) {
        // 预算耗尽（0x82638-0x826ac）：inFlight 清 + 背压字节 swap-once →
        // requestHide → 主队列块 .177（0x82b58）：预算仍>=8 →
        // "verified capture budget exhausted; stopping" + stop + PipStackRemove
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x8263c
        uint8_t oldShown = ctl->_captureBackpressureShown.exchange((uint8_t)1);  // 0x82648
        if ((oldShown & 1u) == 0) {                          // [E] 0x8264c tbnz（once）
          [ctl requestHideForGeneration:gen];                // [E] 0x82650
          id *weakCell5 = (id *)malloc(sizeof(id));          // [E] 0x8265c：主队列块 .177
          objc_initWeak(weakCell5, ctl);
          dispatch_async(dispatch_get_main_queue(), ^{
            @autoreleasepool {
              DroraPipController *c5 = (DroraPipController *)objc_loadWeakRetained(weakCell5);
              if (c5 != nil) {
                if ([c5 acceptsGeneration:gen] &&            // [E] 0x82b84
                    g_pipVerifiedPendingBudget.load(std::memory_order_acquire) >= 8) {  // 0x82b94
                  PipLog("verified capture budget exhausted; stopping wid=%u pending=%d",
                         [c5 windowId],
                         (int)g_pipVerifiedPendingBudget.load());  // [S] 0xae43f（读实时值）
                  [c5 stop];                                  // [E] 0x82bc0
                  PipStackRemoveCtl(c5);                      // [E] 0x82bc8
                }
                [c5 release];
              }
              objc_destroyWeak(weakCell5);
              free(weakCell5);
            }
          });
        }
        [ctl release];
        return;  // [E] 0x82638 族出口
      }
      // —— 截帧派发（0x826bc-0x8276c）：背压清 + sequence++/outstanding++ →
      //    verifiedFilter/verifiedConfiguration 非空 → captureImageWithFilter:
      //    configuration:completionHandler:（完成块官方体）
      ctl->_captureBackpressureShown.store(0, std::memory_order_release);  // 0x826bc
      uint64_t newSeq = ctl->_captureSequence.fetch_add(1) + 1;  // [E] 0x826c8 ldaddal +0x40
      ctl->_outstandingCaptures.fetch_add(1);                // [E] 0x82704 ldaddal +0x20
      id filter = [[ctl verifiedFilter] retain];             // [E] 0x826d0
      id cfg = [[ctl verifiedConfiguration] retain];         // [E] 0x826e4
      if (filter == nil || cfg == nil) {                     // [E] 0x826f8/0x826fc
        // [E] 0x8277c-0x82794：源缺失 → 预算回落（<=0 钳 0）+ inFlight 清
        int32_t b2 = g_pipVerifiedPendingBudget.fetch_add(-1);
        if (b2 <= 0) g_pipVerifiedPendingBudget.store(0);
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);
      } else {
        // [E] 0x82710-0x8276c：完成块 _3（0x82bf4）——预算--（<=0 钳 0）→
        // outstanding--（旧值<=8 清背压）→ sequence 新鲜度门 → inFlight/ticks 清 →
        // acceptsGeneration → error/像素门：成功=noteSuccess+adapt+enqueue（完成线程
        // 直调——官方 enqueue 线程安全）；失败=noteFailure+第 10 连败 refresh 块 _4。
        // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证）
        // ——enqueue 内 CGImageRetain 自持，无主队列中转。
        id *weakCell6 = (id *)malloc(sizeof(id));
        objc_initWeak(weakCell6, ctl);
        [SCScreenshotManager
            captureImageWithFilter:filter
                     configuration:cfg
                completionHandler:^(CGImageRef image, NSError *error) {
                  @autoreleasepool {
                    int32_t bOld = g_pipVerifiedPendingBudget.fetch_add(-1);  // 0x82c1c
                    if (bOld <= 0) g_pipVerifiedPendingBudget.store(0);       // 0x82c40
                    DroraPipController *c6 =
                        (DroraPipController *)objc_loadWeakRetained(weakCell6);
                    if (c6 != nil) {                          // [E] 0x82c34/0x82c50
                      uint32_t outOld = c6->_outstandingCaptures.fetch_add(-1);  // 0x82c5c
                      if (outOld <= 8)                        // [E] 0x82c60 cmp #8
                        c6->_captureBackpressureShown.store(0, std::memory_order_release);
                      if (c6->_captureSequence.load(std::memory_order_acquire) == newSeq) {  // 0x82c74
                        c6->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x82c84
                        c6->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x82c8c
                        if ([c6 acceptsGeneration:gen]) {     // [E] 0x82c94
                          if (error == nil && image != nullptr &&
                              ImageHasVisiblePixels(image)) {  // [E] 0x82ca4/0x82cac
                            [c6 noteDisplayLinkFrameSuccess];          // 0x82cb4
                            [c6 adaptSourceRectModeFromFrame:image generation:gen];  // 0x82cbc
                            [c6 enqueueImageForPresentation:image generation:gen];  // 0x82ccc
                          } else {
                            [c6 noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];  // 0x82cec
                            if (c6->_consecutiveCaptureFailures.load(std::memory_order_acquire) == 0xa) {  // 0x82cf4 cmp #0xa
                              id *weakCell7 = (id *)malloc(sizeof(id));  // 0x82d00：主队列块 _4
                              objc_initWeak(weakCell7, c6);  //   （0x82d8c）：acceptsGeneration
                              dispatch_async(dispatch_get_main_queue(), ^{  //   → refresh
                                @autoreleasepool {
                                  DroraPipController *c7 =
                                      (DroraPipController *)objc_loadWeakRetained(weakCell7);
                                  if (c7 != nil) {
                                    if ([c7 acceptsGeneration:gen]) [c7 refreshVerifiedCaptureSource];
                                    [c7 release];
                                  }
                                  objc_destroyWeak(weakCell7);
                                  free(weakCell7);
                                }
                              });
                            }
                          }
                        }
                      }
                      [c6 release];
                    }
                    objc_destroyWeak(weakCell6);
                    free(weakCell6);
                  }
                }];
      }
      [filter release];  // MRR 局部持有释放（官方 retainAutoreleasedReturnValue 对）
      [cfg release];
      [ctl release];
      return;
    }
  });
  dispatch_source_set_cancel_handler(timer, ^{
    objc_destroyWeak(weakCell);  // 官方块 destroy helper 位（bundle strong 引用由
    free(weakCell);              // event handler 块自身的释放承担——timer 终释时回收）
  });
  [bundleCopy release];  // MRR：局部持有释放（event handler 块拷贝已自持 +1）
  dispatch_resume(timer);                                        // [E] 0x82094
  self.verifiedCaptureTimer = timer;  // +0xe0 槽位（旧值由属性释放——官方 0x82000-0x8200c）
  dispatch_release(timer);
  PipLog("verified SCScreenshotManager timer started wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xae49c
  return YES;
}
""")

# P9 startVerifiedScreenshotPipeline 改派官方核心
patch("P9-pipeline-dispatch", """- (void)startVerifiedScreenshotPipeline {
  if (![self startResolvedVerifiedWindow:_generation]) {
""",
"""- (void)startVerifiedScreenshotPipeline {
  // [批次 c3-sckstream-batch12] 官方常驻流核心承载（refresh 门/复位族/200ms 串行
  // 队列 timer/tick 全链见 startVerifiedPersistentStream）；失败 → 官方 OnOK 位
  // 回退（identity-verified window-id 截帧）由本方法承接（与官方调用方等位）。
  if (![self startVerifiedPersistentStream]) {
""")

# P10 startWithVerifiedWindow 官方全量体
patch("P10-start-official", """// [E] startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:
// （0x81cfc——SCK 窗对象路径；官方主体=startWithVerifiedWindowId 同构+SCWindow 身份）：
// 身份三元组置位 → verified=YES/identityCapture=NO（SCK 路径无需回退）→ 面板 → SCK
// 截帧管线（既有 startVerifiedScreenshotPipeline 承载官方 SCStream 定时截帧形态）
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h {
  if (![NSThread isMainThread]) return NO;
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
""",
"""// [S] startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:
// （0x81cfc 逐段——SCStream 常驻流启动主入口）：主线程断言 → macOS14 门
// （isPlatformVersionAtLeast(1,14)——cbz → NO）→ SCWindow 身份链（owningApplication →
// windowID==wid → processID==pid → bundleIdentifier caseInsensitiveCompare==Same →
// LivePidMatchesExpectedBundle）→ 身份七字段置位（verified=YES/identityCapture=NO）→
// requestedWidth=max(w,0x168)/requestedHeight=max(h,0xF0) → [scWindow frame] 等比宽高
// （fw=max(frame.w,16)/fh=max(frame.h,10)、sw=w>0?w:360/sh=h>0?h:240、scale=min(sh/fh,
// sw/fw)、width/height=round(f*scale) 下限 1）→ createPanelForVerifiedMode:YES →
// setVerifiedWindow → refreshVerifiedCaptureSource（失败 → stop → NO）→ 常驻流核心。
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h {
  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert 文案 [S]（0x8210c 签名串）；日志代中止
    PipLog("PiP UI must start on the main thread");
    return NO;
  }
  if (@available(macOS 14.0, *)) {  // [E] 0x81d64-0x81d78（isPlatformVersionAtLeast(1,14)）
  } else {
    return NO;  // [E] 0x82168（macOS14 下方 verified 建流不可用）
  }
  // [E] 0x81d7c-0x81e2c SCWindow 身份链（与 refreshVerifiedCaptureSource 同判据族）
  id app = [(SCWindow *)scWindow owningApplication];
  BOOL identityOk = scWindow != nil && app != nil;
  if (identityOk)
    identityOk = [(SCWindow *)scWindow windowID] == wid &&   // [E] 0x81d98/0x81da0
                 [(SCRunningApplication *)app processID] == pid;  // 0x81db0/0x81db8
  NSString *appBundle = identityOk ? [(SCRunningApplication *)app bundleIdentifier] : nil;
  if (identityOk)
    identityOk = appBundle != nil && bundle != nil &&        // [E] 0x81dd0 cbz
                 [appBundle caseInsensitiveCompare:bundle] == NSOrderedSame;  // 0x81dec
  if (identityOk)
    identityOk = PipLivePidMatchesExpectedBundle(pid, bundle);  // [E] 0x81e10
  if (!identityOk) return NO;  // [E] 0x820d8
  [self setWindowId:wid];                                  // [E] 0x81e30-0x81e80 身份七字段
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:pid];
  [self setExpectedBundleId:bundle];
  [self setVerified:YES];
  [self setIdentityVerifiedWindowIdCapture:NO];
  [self setRequestedWidth:MAX(w, 360)];                    // [E] 0x168
  [self setRequestedHeight:MAX(h, 240)];                   // [E] 0xF0
  // [E] 0x81eac-0x81f38 [scWindow frame] 等比缩放（16/10 源下限、360/240 请求回退、
  // round、下限 1——frinth/fmaxnm/fcvtzs 链）
  CGRect frame = [(SCWindow *)scWindow frame];
  double fw = MAX(frame.size.width, 16.0), fh = MAX(frame.size.height, 10.0);
  double sw = w > 0 ? (double)w : 360.0, sh = h > 0 ? (double)h : 240.0;
  double scale = MIN(sh / fh, sw / fw);
  [self setWidth:(int)MAX(1.0, round(fw * scale))];
  [self setHeight:(int)MAX(1.0, round(fh * scale))];
  if (![self createPanelForVerifiedMode:YES]) return NO;   // [E] 0x81f44 tbz
  [self setVerifiedWindow:scWindow];                       // [E] 0x81f50
  return [self startVerifiedPersistentStream];             // [E] 0x81f5c 起（内含 refresh 门）
}
""")

# P11b stop verified 域复位族（官方 0x82e18-0x82e78：+0x18=0/+0x10++/+0x19=0/
# +0x1c=0/+0x38++/+0x40++；预算全局不清（进程级），+0x20/+0x24 随完成块自然回落）
patch("P11b-stop-resets", """  _interactionSyntheticReservationRequestSerial = 0;
  _pendingVerifiedCaptures.store(0);
  _lastFrameActivityNs.store(0);
""",
"""  _interactionSyntheticReservationRequestSerial = 0;
  // [批次 c3-sckstream-batch12] 官方 stop verified 域复位（0x82e18-0x82e78）：
  // +0x18 acceptingFrames=0 → +0x10 世代++ → +0x19 在飞清 → +0x1c ticks 清 →
  // +0x38 身份 epoch++（在途失败块失配作废）→ +0x40 captureSequence++（在途
  // 完成块新鲜度门失配弃置）
  _acceptingFrames.store(0, std::memory_order_release);
  _verifiedCaptureInFlight.store(0, std::memory_order_release);
  _captureInFlightTicks.store(0, std::memory_order_release);
  _identityFailureEpoch.fetch_add(1);
  _captureSequence.fetch_add(1);
  _lastFrameActivityNs.store(0);
""")

# P11 stop 槽清对齐（epoch 屏障 + 三元组清零）
patch("P11-stop", """  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    if (_pendingImage != nullptr) { CGImageRelease(_pendingImage); _pendingImage = nullptr; }
  }
""",
"""  // [批次 c3-sckstream-batch12] 官方 0x82e54/0x82ed8-0x82ef0：+0x70 呈现序 ++
  // （屏障——在途 enqueue/requestHide 的重读 +0x70 门失配弃置）+ 槽三元组锁内清零
  // （image 释放、epoch=0、isHide=0；+0xd1 不清——已调度呈现块按 epoch==0 空跳）。
  _presentationSerial.fetch_add(1);
  {
    std::lock_guard<std::mutex> g(_presentationMutex);
    CGImageRef pendingOld = _pendingImage;
    _pendingPresentationIsHide = 0;
    _pendingImage = nullptr;
    _pendingImageSerial = 0;
    if (pendingOld != nullptr) CGImageRelease(pendingOld);
  }
""")


# ---------------------------------------------------------------------------
def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    try:
        with open(TARGET, encoding="utf-8") as f:
            src = f.read()
    except OSError as e:
        print(f"[c3-sckstream-batch12] cannot read {TARGET}: {e}")
        return 2
    if CHECK:
        for pid, old, _ in PATCHES:
            n = src.count(old)
            if n == 1:
                print(f"[c3-sckstream-batch12] {pid}: anchor OK (applicable)")
            elif n == 0:
                print(f"[c3-sckstream-batch12] {pid}: anchor 0 hit (applied or drifted)")
            else:
                print(f"[c3-sckstream-batch12] {pid}: anchor {n} hits (ambiguous)")
        return 0
    applied = 0
    for pid, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            print(f"[c3-sckstream-batch12] {pid}: anchor hit {n} (expect 1) — abort, no write")
            return 2
        src = src.replace(old, new, 1)
        applied += 1
        print(f"[c3-sckstream-batch12] {pid}: applied")
    with open(TARGET, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"[c3-sckstream-batch12] applied {applied}/{len(PATCHES)} patches -> {TARGET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
