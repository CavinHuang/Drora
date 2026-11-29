#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""b1-compiler-batch11 —— 批次 11 B1 编译形态域补丁（lambda/QOS/EH personality）。

锚定对象：generate-mac-rebuilt.py（批次 10 七域合入后 17,336 行基线）。
用法：
  python3 batches/b1-compiler-batch11.py <target=generate-mac-rebuilt.py>   # 应用
  python3 batches/b1-compiler-batch11.py <target> --check                   # 只校验锚（0=已应用/1=可应用）

补丁组（全部 anchor replace，失败即整体退出非零）：
  P1  scheduleWindowIdCaptureForGeneration: worker 派发队列
      dispatch_get_global_queue(DEFAULT=0) → _pipFramesQueue
      ＋准入诊断生产方（attempts++ 0xbc6a0 / active 置位 0xbc678）
      [S] 0x73734 ldr x20,[x20,#0xd8]（串行帧队列 +0xd8，label
      "dev.zcode.cua-helper.pip-frames"）；0x7370c LDADDAL 0xbc6a0；
      0x736d4-0x736d8 LDSETB 0xbc678。
  P2  startResolvedVerifiedWindow: 截帧 timer 队列 QOS 0(DEFAULT)→0x11(UTILITY)
      [S] 官方全二进制 7 处 dispatch_get_global_queue 立即数
      6×0x11+1×0x19、无 0；verified 截帧管线同族 0x823e0 mov w0,#0x11。
  P3  runWindowIdCaptureForGeneration: worker 体对齐官方 block_invoke_2
      （0x73e6c-0x74274 [S] 逐条）：live-legacy 延迟节流 sleep（0xbc67c×1ms，
      0x73f5c-0x73f80——PipSetLiveLegacyCaptureDelay 写点首次接上消费方）＋
      捕获后二次身份复核→noteDisplayLinkIdentitySuccess（0x74034-0x74074）＋
      ImageHasVisiblePixels 像素门（0x74078）＋noteDisplayLinkFrameSuccess
      （0x74084）＋worker 尾三件：active 清（0x74244 stlrb 0xbc678）＋
      completions++（0x74254 LDADDAL 0xbc6a8）＋"legacy capture released
      wid=%u"（0x74268，0xaeabb）。
  P4  PipPumpMainTick @catch(id)→catch(...)：短泵吞异常语义保留，
      personality 退出 objc 域（配方 [E] /tmp/b11-eh-tu：C++ catch(...) 实吞
      ObjC @throw，swallow=false 无崩溃）。
  P5  PipRunOnMainSync node 形态 @catch→catch(...)（同上）。
  P6  PipInteractionEventTapCallback @catch→catch(...)（同上）。
  P7  PipStartPanel @catch→catch(...)（同上）。
  P8  schedulePendingPresentationForGeneration: 主队列块补官方唯一 ObjC EH 站点
      形态 @try/@finally（0x80654-0x8095c [S]：finally=signpost end +
      CGImageRelease；异常路径 objc_begin_catch→清理→objc_end_catch→
      Unwind_Resume 重抛）。块对 CGImage 持自有引用（CGImageRetain 自持），
      finally 释放——presentFrame: 既有释放保持（所有权对 0x808ac 官方形）。
      与 P4-P7 合并后产物 EH 符号面 = ___gxx_personality_v0 +
      objc_begin/end_catch + objc_exception_rethrow + ___clang_call_terminate +
      ___cxa_begin_catch（官方逐项一致，compiler-eh §1.4 t6 配方+本批
      /tmp/b11-eh-tu 双验证）。

依据与验收：batches/b1-compiler-batch11.md。
"""


import sys

TARGET = sys.argv[1] if len(sys.argv) > 1 else "generate-mac-rebuilt.py"
CHECK = "--check" in sys.argv

PATCHES = []


def patch(pid, old, new):
    PATCHES.append((pid, old, new))


# ---------------------------------------------------------------------------
# P0a — LIVE 诊断全局族前移（scheduleWindowIdCapture/runWindowIdCapture 引用先于
#       原定义点；C++ static 无前向声明形，整体搬移保持单一定义点）
# ---------------------------------------------------------------------------
patch(
    "P0a",
    """@implementation DroraPipController""",
    """// [批次 pip-methods-final → b1-compiler-batch11 前移] LIVE 诊断全局族（原定义在
// PipStartPanel 前；legacy 截帧链（scheduleWindowIdCapture/runWindowIdCapture，
// 本文件更早处）现为生产方——C++ namespace-scope static 无非定义前向声明形，
// 整体前移至此保持单一定义点）。[S] 官方 __DATA 偏移；生产方/消费方本批补齐
// （原注「无生产方」随 P1/P3 作废）。
static std::atomic<uint8_t> g_pipLiveLegacyActive{0};        // [S] 0xbc678（ldarb &1）
static std::atomic<int32_t> g_pipLiveLegacyDelay{0};         // [S] 0xbc67c（stlr int32 写点 0x88210）
static std::atomic<uint64_t> g_pipLiveLegacyAttempts{0};     // [S] 0xbc6a0
static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8

@implementation DroraPipController""",
)

# ---------------------------------------------------------------------------
# P0b — 原定义点退位（仅留注释指向新定义点）
# ---------------------------------------------------------------------------
patch(
    "P0b",
    """// [S] 官方 __DATA 偏移；[E] 全二进制扫描仅两钩子触达——active/Attempts/Completions
// 本 build 无生产方（读出恒 0/false，与官方探针同形），Delay 仅本钩子写入无消费方
static std::atomic<uint8_t> g_pipLiveLegacyActive{0};        // [S] 0xbc678（ldarb &1）
static std::atomic<int32_t> g_pipLiveLegacyDelay{0};         // [S] 0xbc67c（stlr int32 写点 0x88210）
static std::atomic<uint64_t> g_pipLiveLegacyAttempts{0};     // [S] 0xbc6a0
static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8""",
    """// [S] LIVE 诊断全局族（g_pipLiveLegacy*）已前移至 DroraPipController
// @implementation 前（b1-compiler-batch11 P0a——legacy 截帧链生产方在前）；
// 本批后 active/Attempts/Completions/Delay 均有生产与消费方（P1/P3）。""",
)

# ---------------------------------------------------------------------------
# P1 — scheduleWindowIdCapture worker 队列 + 准入诊断生产方
# ---------------------------------------------------------------------------
patch(
    "P1",
    """  [self requestHideForGeneration:gen];
  PipLog("legacy capture admitted wid=%u", _windowId);  // [S] 0xace6e
  [self retain];
  dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
    @autoreleasepool { [self runWindowIdCaptureForGeneration:gen]; }
    [self release];
  });
}""",
    """  [self requestHideForGeneration:gen];
  PipLog("legacy capture admitted wid=%u", _windowId);  // [S] 0xace6e
  // [S] 批次 b1-compiler-batch11：准入诊断生产方（官方 0x7370c LDADDAL 0xbc6a0
  // attempts 计数 + 0x736d4-0x736d8 LDSETB 0xbc678 active 字节；旧稿三槽零生产方，
  // pipGetLiveLegacyCaptureDiagnostics 在真实 legacy 截帧后读数恒 0/假=行为差）
  g_pipLiveLegacyAttempts.fetch_add(1);
  g_pipLiveLegacyActive.fetch_or(1);
  [self retain];
  // [S] b1-compiler-batch11：worker 派发队列=ivar +0xd8 串行帧队列（0x73734
  // ldr x20,[x20,#0xd8]；init 0x7326c dispatch_queue_create
  // "dev.zcode.cua-helper.pip-frames"）。旧稿 dispatch_get_global_queue
  // (DEFAULT=0) 为 QOS=0 新用点（官方全二进制无 0 值调用点）且并发队列丧失
  // 逐控制器截帧串行化——双勘正。
  dispatch_async(_pipFramesQueue, ^{
    @autoreleasepool { [self runWindowIdCaptureForGeneration:gen]; }
    [self release];
  });
}""",
)

# ---------------------------------------------------------------------------
# P2 — verified 截帧 timer 队列 QOS 对齐
# ---------------------------------------------------------------------------
patch(
    "P2",
    """  dispatch_source_t timer = dispatch_source_create(
      DISPATCH_SOURCE_TYPE_TIMER, 0, 0,
      dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0));""",
    """  // [S] b1-compiler-batch11：QOS 0(DEFAULT)→0x11(UTILITY)。官方全二进制 7 处
  // dispatch_get_global_queue 无 0 值用点；verified 截帧管线同族 0x823e0
  // mov w0,#0x11（SCStream 帧处理器内全局队列）。本 timer=官方 SCStream 常驻流
  // 的 SCScreenshotManager 替代承载（sck-frame-stream 裁定形态），队列 QOS 族
  // 值对齐 0x11。
  dispatch_source_t timer = dispatch_source_create(
      DISPATCH_SOURCE_TYPE_TIMER, 0, 0,
      dispatch_get_global_queue(QOS_CLASS_UTILITY, 0));  // [S] 0x823e0 w0=0x11""",
)

# ---------------------------------------------------------------------------
# P3 — runWindowIdCaptureForGeneration: worker 体对齐官方 block_invoke_2
# ---------------------------------------------------------------------------
patch(
    "P3",
    """// 窗口 id 截帧 + 身份复核（后台线程；CG 纯 API 无主线程约束）。
- (void)runWindowIdCaptureForGeneration:(uint64_t)gen {
  bool identityOk = true;
  if (_expectedPid != 0)
    identityOk = PipWindowMatchesIdentity(_windowId, _expectedPid,
                                          std::string([_expectedBundleId UTF8String] ?: ""));
  CGImageRef img = nullptr;
  if (identityOk) {
    uint32_t src = _actualWindowId != 0 ? _actualWindowId : _windowId;
    img = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                  (CGWindowID)src, kCGWindowImageNominalResolution);
  }
  int hasImage = img != nullptr ? 1 : 0;
  PipLog("legacy capture returned wid=%u image=%d", _windowId, hasImage);  // [S] 0xace8d
  // [E] 官方线程模型：连败计数在截帧线程原子累加（note* 内部仅最终 stop 块投主队列——
  // 无泵宿主死信、面板存活=官方 node 形态）；present 路径才需主线程。
  if (!identityOk) {
    // [S] 身份失配 → 逐帧复核走 3 连败熔断（"verified fallback identity invalid" 路径）
    [self noteDisplayLinkIdentityFailureForGeneration:gen];
    _hideRequested.store(0);  // 本轮尝试结束：遮蔽门复位（下轮 tick 可再捕获；否则计数卡死 1）
    _captureHidden.store(0);
  } else if (img == nullptr) {
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
    _hideRequested.store(0);
    _captureHidden.store(0);
  } else {
    // 遮蔽门在本轮尝试完成时复位（含成功路径——presentFrame 内的复位为幂等兜底）；
    // 无泵宿主 present 死信下若只在 present 复位，门永置位 → 截帧环停摆（连败永不累积）
    _hideRequested.store(0);
    _captureHidden.store(0);
    [self retain];
    CGImageRef captured = img;
    dispatch_async(dispatch_get_main_queue(), ^{
      @autoreleasepool {
        if ([self acceptsGeneration:gen]) {
          PipEnqueueImageOnMain(self, captured, gen);  // 所有权移交 presentFrame:（其内部释放）
        } else {
          CGImageRelease(captured);  // 世代过期：所有权归本块
        }
      }
      [self release];
    });
  }
  _captureInFlight.store(0);
}""",
    """// 窗口 id 截帧 + 身份复核（后台线程；CG 纯 API 无主线程约束）。
// [S] b1-compiler-batch11：worker 体按官方 block_invoke_2（0x73e6c-0x74274）逐段对齐：
// 延迟节流→截帧→returned 日志→二次身份复核→像素门→成功计数→尾三件。
- (void)runWindowIdCaptureForGeneration:(uint64_t)gen {
  // [S] 0x73f5c-0x73f80：live-legacy 延迟节流（0xbc67c 计数 ≥1 时 sleep 计数×1ms）。
  // PipSetLiveLegacyCaptureDelay(0x88210 stlr) 写点首次接上消费方（旧稿死存差）。
  uint32_t liveDelay = (uint32_t)g_pipLiveLegacyDelay.load();
  if (liveDelay >= 1)
    std::this_thread::sleep_for(std::chrono::nanoseconds((int64_t)liveDelay * 1000000));
  bool identityOk = true;
  if (_expectedPid != 0)
    identityOk = PipWindowMatchesIdentity(_windowId, _expectedPid,
                                          std::string([_expectedBundleId UTF8String] ?: ""));
  CGImageRef img = nullptr;
  if (identityOk) {
    uint32_t src = _actualWindowId != 0 ? _actualWindowId : _windowId;
    img = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                  (CGWindowID)src, kCGWindowImageNominalResolution);
  }
  int hasImage = img != nullptr ? 1 : 0;
  PipLog("legacy capture returned wid=%u image=%d", _windowId, hasImage);  // [S] 0xace8d
  // [E] 官方线程模型：连败计数在截帧线程原子累加（note* 内部仅最终 stop 块投主队列——
  // 无泵宿主死信、面板存活=官方 node 形态）；present 路径才需主线程。
  if (!identityOk) {
    // [S] 身份失配 → 逐帧复核走 3 连败熔断（"verified fallback identity invalid" 路径）
    [self noteDisplayLinkIdentityFailureForGeneration:gen];
    _hideRequested.store(0);  // 本轮尝试结束：遮蔽门复位（下轮 tick 可再捕获；否则计数卡死 1）
    _captureHidden.store(0);
  } else if (img == nullptr) {
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
    _hideRequested.store(0);
    _captureHidden.store(0);
  } else if (!ImageHasVisiblePixels(img)) {
    // [S] b1-compiler-batch11 0x74074-0x740a0：像素门（全透明帧=帧失败，同
    // captureVerifiedOnceWithFilter 完成回调路径）；帧释放后走 immediate:NO 失败计数。
    CGImageRelease(img);
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
    _hideRequested.store(0);
    _captureHidden.store(0);
  } else {
    // [S] b1-compiler-batch11 0x74034-0x74074：捕获后二次身份复核（截帧期间进程可能
    // 退出/换窗）——失配走身份失败；通过则 noteDisplayLinkIdentitySuccess（连败清零）。
    bool identityStillOk =
        _expectedPid == 0 ||
        PipWindowMatchesIdentity(_windowId, _expectedPid,
                                  std::string([_expectedBundleId UTF8String] ?: ""));
    if (!identityStillOk) {
      CGImageRelease(img);
      [self noteDisplayLinkIdentityFailureForGeneration:gen];
      _hideRequested.store(0);
      _captureHidden.store(0);
    } else {
      [self noteDisplayLinkIdentitySuccess];  // [S] 0x74070
      [self noteDisplayLinkFrameSuccess];     // [S] 0x74084（旧稿成功路径缺计数清零）
      // 遮蔽门在本轮尝试完成时复位（含成功路径——presentFrame 内的复位为幂等兜底）；
      // 无泵宿主 present 死信下若只在 present 复位，门永置位 → 截帧环停摆（连败永不累积）
      _hideRequested.store(0);
      _captureHidden.store(0);
      [self retain];
      CGImageRef captured = img;
      dispatch_async(dispatch_get_main_queue(), ^{
        @autoreleasepool {
          if ([self acceptsGeneration:gen]) {
            PipEnqueueImageOnMain(self, captured, gen);  // 所有权移交 presentFrame:（其内部释放）
          } else {
            CGImageRelease(captured);  // 世代过期：所有权归本块
          }
        }
        [self release];
      });
    }
  }
  // [S] b1-compiler-batch11 worker 尾三件（官方全出口路径 0x740ac/0x74144/0x741dc/
  // 0x74244 族）：active 清（stlrb 0xbc678）＋completions++（LDADDAL 0xbc6a8）＋
  // "legacy capture released wid=%u"（0x74268，串 0xaeabb）。
  g_pipLiveLegacyActive.store(0);
  g_pipLiveLegacyCompletions.fetch_add(1);
  PipLog("legacy capture released wid=%u", _windowId);  // [S] 0xaeabb
  _captureInFlight.store(0);
}""",
)

# ---------------------------------------------------------------------------
# P4 — PipPumpMainTick @catch→catch(...)
# ---------------------------------------------------------------------------
patch(
    "P4",
    """static void PipPumpMainTick() {
  NSApplication *app = [NSApplication sharedApplication];
  if (app == nil) return;
  @try {
    NSDate *past = [NSDate distantPast];
    for (int i = 0; i < 8; i++) {
      NSEvent *e = [app nextEventMatchingMask:NSEventMaskAny untilDate:past
                                      inMode:NSDefaultRunLoopMode dequeue:YES];
      if (e == nil) break;
      [app sendEvent:e];
    }
    [app updateWindows];
  } @catch (id e) { /* 短泵失败不致命：窗口可能仍惰性提交 */ }
}""",
    """static void PipPumpMainTick() {
  NSApplication *app = [NSApplication sharedApplication];
  if (app == nil) return;
  try {
    NSDate *past = [NSDate distantPast];
    for (int i = 0; i < 8; i++) {
      NSEvent *e = [app nextEventMatchingMask:NSEventMaskAny untilDate:past
                                      inMode:NSDefaultRunLoopMode dequeue:YES];
      if (e == nil) break;
      [app sendEvent:e];
    }
    [app updateWindows];
  } catch (...) { /* 短泵失败不致命：窗口可能仍惰性提交 */
    // [S] b1-compiler-batch11：@catch(id)→C++ catch(...)（吞异常语义保留，
    // personality 退出 objc 域——配方 /tmp/b11-eh-tu [E]：catch(...) 实吞
    // ObjC @throw；官方 EH 唯一站点为 @finally 形，见 P8）。
  }
}""",
)

# ---------------------------------------------------------------------------
# P5 — PipRunOnMainSync node 形态 @catch→catch(...)
# ---------------------------------------------------------------------------
patch(
    "P5",
    """    @try { ok = block(); } @catch (id e) { ok = false; }""",
    """    try { ok = block(); } catch (...) { ok = false; }  // [S] b1-compiler-batch11 同 P4 配方""",
)

# ---------------------------------------------------------------------------
# P6 — PipInteractionEventTapCallback @catch→catch(...)
# ---------------------------------------------------------------------------
patch(
    "P6",
    """  @try {
    [ctl handleInteractionEventType:(int)type event:event];
  } @catch (id e) {
    (void)e;
  }
  [ctl release];
  return event;  // listen-only：不改不吞事件""",
    """  try {
    [ctl handleInteractionEventType:(int)type event:event];
  } catch (...) {
    // [S] b1-compiler-batch11 同 P4 配方：CGEventTap 回调内吞 ObjC 异常
    // （官方 tap 无 @try——异常穿 tap 由 runloop 边界终止；本仓 node 宿主以
    // catch(...) 吞保回调存活，语义同旧稿 @catch）。
  }
  [ctl release];
  return event;  // listen-only：不改不吞事件""",
)

# ---------------------------------------------------------------------------
# P7 — PipStartPanel @catch→catch(...)
# ---------------------------------------------------------------------------
patch(
    "P7",
    """  bool ok = false;
  @try {
    if (![ctl buildPanelOnUI:width height:height]) ok = false;
    else {
      [ctl startOnUI];  // 首帧 + 帧泵启动（CVDisplayLink / SCScreenshotManager timer）
      ok = true;
    }
  } @catch (id e) { ok = false; }""",
    """  bool ok = false;
  try {  // [S] b1-compiler-batch11 同 P4 配方：面板构建失败吞异常→false（官方
         // PipStartLegacy 无 @try；吞语义为本仓防御保留，EH 形态对齐官方）
    if (![ctl buildPanelOnUI:width height:height]) ok = false;
    else {
      [ctl startOnUI];  // 首帧 + 帧泵启动（CVDisplayLink / SCScreenshotManager timer）
      ok = true;
    }
  } catch (...) { ok = false; }""",
)

# ---------------------------------------------------------------------------
# P8 — schedulePendingPresentation 块补官方唯一 ObjC EH 站点（@try/@finally）
# ---------------------------------------------------------------------------
patch(
    "P8",
    """  [self retain];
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
}""",
    """  [self retain];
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
}""",
)


def main():
    try:
        with open(TARGET, "r", encoding="utf-8") as f:
            src = f.read()
    except OSError as e:
        print(f"[b1-compiler-batch11] cannot read {TARGET}: {e}")
        return 2
    if CHECK:
        missing = [pid for pid, old, _ in PATCHES if src.count(old) == 0]
        for pid, old, _ in PATCHES:
            n = src.count(old)
            if n == 1:
                print(f"[b1-compiler-batch11] {pid}: anchor OK (applicable)")
            elif n == 0:
                new = dict((p[0], p[2]) for p in PATCHES)[pid]
                print(f"[b1-compiler-batch11] {pid}: anchor 0 hit "
                      f"({'already applied' if new in src or is_applied(src, pid) else 'BAD ANCHOR'})")
            else:
                print(f"[b1-compiler-batch11] {pid}: anchor {n} hits (ambiguous)")
        return 0
    applied = 0
    for pid, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            print(f"[b1-compiler-batch11] {pid}: anchor hit {n} (expect 1) — abort, no write")
            return 2
        src = src.replace(old, new, 1)
        applied += 1
        print(f"[b1-compiler-batch11] {pid}: applied")
    with open(TARGET, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"[b1-compiler-batch11] applied {applied}/{len(PATCHES)} patches -> {TARGET}")
    return 0


def is_applied(src, pid):
    for p, old, new in PATCHES:
        if p == pid and new in src:
            return True
    return False


if __name__ == "__main__":
    sys.exit(main())
