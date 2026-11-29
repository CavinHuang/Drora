#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipx25 PiP 交互/监控域代码轴对齐（批次 25，2026-11-24）——pipx25-batch25.py

域键 pipx25。范围：ZcPipController 交互监视器/就绪/排空、所有权探针、几何取消手势、拖拽增量
呈现、hit-surface 夹具、帧链路失败计数，及这些路径上的重复状态退役。证据文档：同名 .md。

基准：官方 3.19.1 ax_native.node（sha256 前缀 cfb4cd98194cdea6，1,088,928B）逐函数反汇编
（lldb；地址均为该二进制）。全部为 [S] 静态对读结论——取证时机器解锁、用户在用，未做任何
运行时行为验证（不调 pip* 导出、不起测试靶、不跑矩阵）。

修改（按函数；括号内=官方地址）：
  acceptsGeneration: / acceptsInteractionGeneration: / isPanelDragActive
      +0x18 位门（0x73400）；纯世代比对（0x73428）；读 +0x168（0x73490）
  startInteractionMonitor
      tap 块改投 +0xe8 pip-input 队列（0x75e4c）；NSAssert 形（0x75ee4）
  publishInteractionMonitorForGeneration:attempt: / commit… / failInteractionMonitorForGeneration:
      NSAssert 形（0x7663c/0x76b80/0x7960c）；commit 的 pwid==0 门（0x7695c）、+0x578=提交
      epoch（0x76ad8-0x76af4）、去分布式通知
  scheduleInteractionReadinessDeadline
      块按 0x793ec 重写（栈成员/running/acceptsGeneration:/epoch/隐藏位/everReady 位六门 +
      直调 stop+PipStackRemove）
  isInteractionReady
      +0x105 everReady 位门（0x79194）
  stopInteractionMonitor
      按 0x7cc4c 重写（+0x114 清零；拖拽中走排空截止；否则 CFMachPortInvalidate+
      CFRunLoopStop；手势/样本/增量复位族）
  scheduleInteractionDrainDeadlineForGeneration:
      按 0x7c86c+0x7c99c 重写（排空截止状态机；旧稿为日志桩）
  refreshInteractionOwnershipSampleAfterDrag
      按 0x77040 重写（CGEventCreate 取光标；尾调所有权探针）
  scheduleInteractionOwnershipProbeAtPoint: / performInteractionOwnershipProbe
      首门改 +0x168 拖拽位（0x76e8c/0x7729c）；查询后门族失败清样本与在飞位（0x776d8）；
      250ms 重探投 +0xf0（0x77548）
  publishInteractionReleaseOwnershipAtPoint:… / sampleInteractionOwnershipAtPoint:… /
  copyInitialHitSurface
      按 0x7874c / 0x7c330 / 0x7ce80 重写
  begin/finish/refreshInteractionGeometryCancelGesture
      按 0x7896c / 0x78ad0 / 0x79028 重写（finish 改用 CopyPanelBoundsInQuartzCoordinates）
  enqueueInteractionDeltaX:… / applyQueuedInteractionForGeneration:…
      锁内世代复核（0x7b43c）；apply 按 0x7b53c 重写（Quartz 系基准/夹边/重发布面）
  CopyPipVisibleScreenSnapshot λ / ClampPipBoundsToVisibleScreens
      屏帧翻 Quartz 系（0x8fc28）；夹边按 0x7aee8 重写
  isPanelDragActive / startInteractionTestPanelWidth:height:
      读 +0x168 拖拽位（0x73490）；测试面板启动补 +0x18 置位（0x817b8）与 NSAssert 形（0x818dc）
  handleInteractionEventType:event:（只改七处，其余状态机未动——见 md 三.1）
      down 命中判据改 Quartz 系已发布面（0x79d98-0x7a6e4）；关闭热区改官方 28pt 角公式（0x79d34-0x7a2ac）；
      排空期的 up 收口（0x79ba4-0x79c48）；tap 失活分支簿记（0x7971c-0x79954）；+0xb18/+0xb20 只归排空
      状态机写；拖拽增量改取位置差（0x7a0b4-0x7a1dc）；down REJECTED 分支去掉嵌套的栈锁（0x7a42c/0x7582c）
  noteDisplayLinkFrameFailureForGeneration:immediate:
      失败路径不再写 +0x60（0x8000c-0x80030 只读）；门族入交互互斥锁
  releaseVerifiedCaptureResourcesOffMain
      改投 +0xd8 pip-frames 队列（0x7fe2c）
  退役：beginPanelDragWithEvent: 与 _panelDragActive（官方无）、_publishedInteractionCount
      （+0x578 非计数）、_interactionDispatchPending（+0xb40 第二承载）、_interactionOwnershipQueue
      惰性队列（+0xe8/+0xf0 急建队列即事实源）、g_pipGeometryUpdateActive（0x7899c 误读）、
      _interactionReleaseHandoffValid（+0xac0 即该位）、ClampPipBoundsToVisibleScreensGlobal（官方无，
      finish 改用 Quartz 换算件后零调用方）、PipPostDistributedOwnershipNote
      （官方全二进制零 NSDistributedNotificationCenter 引用）。

不改（主会话裁定/需裁定，见 md 三、六）：publishInteractionMonitorForGeneration:attempt: 的「无泵宿主」
内联兜底；主动 tap（options=0）与 handleInteractionEventType:event: 其余状态机；合成指针握手
（prepareSyntheticPointerDownAtPoint: / _pip_prepare_synthetic_pointer_down 的 int64 语义与输入域调用点）；
simulate* 六钩子；buildVerifiedConfigurationForContentSize:sourceRect: 与 SCStreamConfiguration 接口（归 pipcfg25）。

op 形态：
  exact  (name, old, new)              精确替换，old 须全文命中 1 次
  span   (name, start, end, new, sha1) 区段替换：start 唯一；end 取 start 之后首个；旧区段 sha1 须相符
        （基线被并行域改动时 sha1 不符即拒绝，需按证据重对位）

用法：
  python3 pipx25-batch25.py <generate-mac-rebuilt.py>                  # 应用
  python3 pipx25-batch25.py <generate-mac-rebuilt.py> --check          # 只验锚（三态：可应用 0/锚不符 2/已应用 0）
  python3 pipx25-batch25.py <generate-mac-rebuilt.py> --print-hashes   # 打印各 span 区段 sha1（维护用）
重复应用退出 3。
"""
import hashlib
import re
import sys

SENTINEL_MARKER = "# [PIPX25-BATCH25-APPLIED]"
TAG = "[pipx25-batch25]"

OPS = []


def _exact(name, old, new):
    OPS.append(("exact", name, old, None, new, None))


def _span(name, start, end, new, sha1):
    OPS.append(("span", name, start, end, new, sha1))

_FRAGS_RAW = r'''
@@FRAG READINESS
// [pipx25-batch25] [S] scheduleInteractionReadinessDeadline（0x79274 逐条；断言 0x79350 行
// 3084=0xc0c）：currentGeneration（+0x10 帧世代，非 +0xf8）→ ldaddal(+0xb58) 旧值+1 →
// dispatch_after(0xd09dc300=3.5s, main)。块（0x793ec）：g_pipMutex 内查栈含 self（不含→
// 返回）→ running 门 → acceptsGeneration: → ldapr(+0xb58)==捕获 epoch → ldaprb(+0xb50)
// 隐藏位门 → ldaprb(+0x105) everReady 位门 → 才 PipLog "…deadline expired wid=%u" +
// [self stop] + PipStackRemove（直调，不经 failInteractionMonitorForGeneration:，故不产
// "…became unavailable" 文案）。旧稿无栈成员/隐藏位/everReady 三门，以 state!=2 判且走
// fail 路径。
- (void)scheduleInteractionReadinessDeadline {
  PIP_ASSERT_MAIN("-[DroraPipController scheduleInteractionReadinessDeadline]", 3084,
                  @"PiP readiness deadline must start on main");  // [S] 0x79350-0x793b8
  uint64_t gen = [self currentGeneration];                                   // [S] 0x7929c-0x792a0
  uint64_t epoch = _interactionReadinessDeadlineEpoch.fetch_add(1) + 1;      // [S] 0x792a8-0x792b4
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)3500000000LL),    // [S] 0x792c4-0x792d0
                 dispatch_get_main_queue(), ^{
                   bool inStack = false;                                     // [S] 0x79410-0x79478
                   {
                     std::lock_guard<std::mutex> g(g_pipMutex);
                     inStack = PipStackContains(self);
                   }
                   if (!inStack) return;
                   if (![self isRunningFlag]) return;                        // [S] 0x79488-0x7948c
                   if (![self acceptsGeneration:gen]) return;                // [S] 0x79498-0x7949c
                   if (self->_interactionReadinessDeadlineEpoch.load(std::memory_order_acquire) !=
                       epoch)
                     return;                                                 // [S] 0x794a0-0x794b4
                   if (self->_hideRequested.load(std::memory_order_acquire) != 0) return;  // [S] 0x794b8-0x794c4
                   if (self->_interactionEverReady.load(std::memory_order_acquire) != 0)
                     return;                                                 // [S] 0x794c8-0x794d4
                   PipLog("PiP interaction readiness deadline expired wid=%u",  // [S] 0x7954c-0x79560
                          [self windowId]);
                   [self stop];                                              // [S] 0x79564-0x79568
                   PipStackRemove(self);                                     // [S] 0x79580 尾调
                 });
}

@@FRAG STOP_MONITOR
// [pipx25-batch25] [S] stopInteractionMonitor（0x7cc4c 逐条）：
//  ldaddal(+0x108) 可见性 epoch+1 → stlrb 0→+0x104 → stlrb 0→+0x114（取消手势位清零——
//  旧稿在此写 1）→ [panel setIgnoresMouseEvents:YES] → stlr 0→+0x110 → ldapr(+0xf8) → 锁内：
//  dragging=+0x168、+0x169=dragging；dragging==1 →（+0xb18==0 才写 now）+0xb20=now 并保留
//  手势记录；否则清手势记录（+0x168/+0x16a/+0x578/+0x580/+0x584/+0x588/+0x590..0x59f，
//  +0x5a0/+0x5b0 回常量，+0xb18..0xb27 清零）。公共尾（持锁）：+0x5e0 已发布面←零矩形、
//  +0x600=0、预约失效、样本四槽清（+0xa48/+0xa60/+0xa68/+0xa70）、+0xac0=0、拖拽增量清
//  （+0xb30..0xb3f/+0xb40）；dragging==0 时 CFRetain +0x158 tap / +0x160 runloop → 解锁 →
//  PipStackSetPublishedBounds(零矩形,false)。
//  dragging==1 → 尾调 scheduleInteractionDrainDeadlineForGeneration:（不拆 tap，由排空截止块
//  收口）；否则 +0x100=0 → +0xf8+=1 → CFMachPortInvalidate(tap)+CFRelease（只释本次
//  CFRetain）→ CFRunLoopStop(rl)+CFRelease。主线程只作废端口与唤醒泵循环，不释放 tap 块
//  自有的 source/tap 引用（块循环退出后自行 CFRunLoopRemoveSource + 双 CFRelease）。
//  旧稿注「官方不触碰 tap/source」与 0x7cdf4/0x7ce08 不符；旧实现的崩溃根因是主线程直释
//  块自有引用（双重释放），不是 invalidate/wake 本身。
//  未承载（属 handleInteractionEventType 重写项）：+0x16a 手势屏快照位。
- (void)stopInteractionMonitor {
  _interactionVisibilityEpoch.fetch_add(1);                          // [S] 0x7cc64-0x7cc6c
  _interactionVisible.store(0, std::memory_order_release);           // [S] 0x7cc70-0x7cc74
  _interactionCancelled.store(0, std::memory_order_release);         // [S] 0x7cc78-0x7cc7c stlrb wzr
  [[self panel] setIgnoresMouseEvents:YES];                          // [S] 0x7cc80-0x7cc94（panel 空即 no-op）
  _interactionPanelWindowId.store(0, std::memory_order_release);     // [S] 0x7cca0-0x7cca4
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x7cca8-0x7ccac
  bool dragging = false;
  CFMachPortRef tap = nullptr;
  CFRunLoopRef runLoop = nullptr;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7ccb0
    dragging = _interactionDragging.load() != 0;                      // [S] 0x7ccb8 ldrb +0x168
    _interactionDraining.store(dragging ? 1 : 0);                     // [S] 0x7ccbc strb +0x169
    if (dragging) {
      if (_interactionDrainStartedTimeNs == 0)                        // [S] 0x7ccc8-0x7ccdc
        _interactionDrainStartedTimeNs = PipSteadyNs();
      _interactionDrainLastEventTimeNs = PipSteadyNs();
    } else {
      _interactionDragging.store(0);                                  // [S] 0x7cce4 strh（+0x168/+0x169）
      _interactionDraining.store(0);
      _interactionGestureVisibilityEpoch = 0;                         // [S] 0x7ccec +0x578
      _interactionGestureUnderlyingWindowId = 0;                      // [S] 0x7ccf0 +0x580
      _interactionGestureTrustedLocalSynthetic = 0;                   // [S] 0x7ccf4 +0x584
      _interactionGestureSourcePid = 0;                               // [S] 0x7ccf8 +0x588
      _interactionGestureSourceUserData = 0;                          // [S] 0x7ccfc-0x7ccff +0x590
      _interactionGestureGrabOffset = CGPointZero;                    // [S] 0x7cd04-0x7cd10 +0x5a0
      _interactionGesturePanelSize = CGSizeZero;                      // [S] 0x7cd14-0x7cd20 +0x5b0
      _interactionDrainStartedTimeNs = 0;                             // [S] 0x7cd24-0x7cd28 +0xb18..0xb27
      _interactionDrainLastEventTimeNs = 0;
    }
    _interactionPanelBounds = CGRectZero;                             // [S] 0x7cd2c-0x7cd3c +0x5e0..0x5ff
    _interactionPanelBoundsValid.store(0);                            // [S] 0x7cd40
    [self invalidateSyntheticPointerDownReservationLocked];           // [S] 0x7cd44-0x7cd48
    _interactionOwnershipSampleValid = 0;                             // [S] 0x7cd4c
    _interactionOwnershipSampleWindowId = 0;                          // [S] 0x7cd54（+0xa60 8 字节）
    _interactionOwnershipSampleUnderlyingWindowId = 0;
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;        // [S] 0x7cd58
    _interactionOwnershipSampleTimeNs = 0;                            // [S] 0x7cd5c
    _interactionGeometryUpdating = 0;                                 // [S] 0x7cd60
    _pendingInteractionDeltaX = 0.0;                                  // [S] 0x7cd64
    _pendingInteractionDeltaY = 0.0;
    _pendingDragApply.store(0);                                       // [S] 0x7cd68
    if (!dragging) {                                                  // [S] 0x7cd6c
      tap = _interactionTap;                                          // [S] 0x7cd7c
      if (tap != nullptr) CFRetain(tap);                              // [S] 0x7cd88
      runLoop = _interactionRunLoop;                                  // [S] 0x7cd8c
      if (runLoop != nullptr) CFRetain(runLoop);                      // [S] 0x7cd98
    }
  }
  PipStackSetPublishedBounds(self, CGRectZero, false);                // [S] 0x7cda4-0x7cdb4
  if (dragging) {
    [self scheduleInteractionDrainDeadlineForGeneration:gen];         // [S] 0x7cdbc-0x7cdd4 尾调
    return;
  }
  _interactionState.store(0, std::memory_order_release);              // [S] 0x7cdd8-0x7cddc
  _interactionGeneration.fetch_add(1);                                // [S] 0x7cde0-0x7cde8
  if (tap != nullptr) {
    CFMachPortInvalidate(tap);                                        // [S] 0x7cdf0-0x7cdf4
    CFRelease(tap);                                                   // [S] 0x7cdf8-0x7cdfc
  }
  if (runLoop != nullptr) {
    CFRunLoopStop(runLoop);                                           // [S] 0x7ce04-0x7ce08
    CFRelease(runLoop);                                               // [S] 0x7ce0c-0x7ce20
  }
}

@@FRAG DRAIN_DEADLINE
// [pipx25-batch25] [S] scheduleInteractionDrainDeadlineForGeneration:（0x7c86c 逐条）+ 块
// （0x7c99c）：锁内三门（ldapr(+0xf8)==gen && +0x169 排空位 && +0x168 拖拽位）→ +0xb18==0
// 才写 now → +0xb28 已挂起位==1 即返回；否则置 1 → 解锁 → dispatch_after(250ms=0xee6b280,
// [+0xf0] 所有权串行队列)。块：锁内 +0xb28=0 → 三门重验 → 取手势源 pid(+0x588)/排空起点
// (+0xb18)/末事件时戳(+0xb20)/matched(+0x584) → 解锁 →
// CGEventSourceButtonState(HIDSystemState=1, left=0) → sourceDead=pid>=1 且 kill(pid,0)!=0
// 且 errno!=EPERM → drainedFor=now-起点；keep = sourceDead&&drainedFor<=5s ? 0 :
// (pid>0||buttonDown)&&(!matched||buttonDown)&&(now-末事件<750ms)；drainedFor>30s 时 keep=0
// → 锁内再验（gen、+0x169、+0x168 且 !keep）→ 收口：清手势记录、+0xb18/+0xb20、拖拽增量
// （+0xb30/+0xb38/+0xb40）、+0x100=0、+0xf8+=1、CFRunLoopWakeUp(+0x160) → PipLog
// "PiP retiring interaction tap reached source-aware drain deadline"；否则重挂本函数。
// 旧稿是 500ms 主队列「就绪则打同一文案」的日志桩，无状态机、不收口。
- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen {
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7c888
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;  // [S] 0x7c890-0x7c89c
    if (_interactionDraining.load() != 1) return;                     // [S] 0x7c8a0-0x7c8a8
    if (_interactionDragging.load() != 1) return;                     // [S] 0x7c8ac-0x7c8b4
    if (_interactionDrainStartedTimeNs != 0) {                        // [S] 0x7c8b8-0x7c8bc
      if (_interactionDrainCheckPending == 1) return;                 // [S] 0x7c8c0-0x7c8c8
    } else {
      _interactionDrainStartedTimeNs = PipSteadyNs();                 // [S] 0x7c8e4-0x7c8e8
      if (_interactionDrainCheckPending == 1) return;                 // [S] 0x7c8ec-0x7c8f4
    }
    _interactionDrainCheckPending = 1;                                // [S] 0x7c8f8-0x7c8fc
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250000000LL),  // [S] 0x7c914-0x7c920
                 _pipInputOwnershipQueue, ^{                          // [S] 0x7c928 ldr x22,[x20,#0xf0]
    int32_t sourcePid = 0;
    int64_t drainStart = 0, lastEvent = 0;
    bool matched = false, armed = false;
    CFRunLoopRef runLoop = nullptr;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);         // [S] 0x7c9c0
      self->_interactionDrainCheckPending = 0;                        // [S] 0x7c9c8
      armed = self->_interactionGeneration.load(std::memory_order_acquire) == gen &&
              self->_interactionDraining.load() == 1 && self->_interactionDragging.load() == 1;
      if (armed) {
        sourcePid = self->_interactionGestureSourcePid;               // [S] 0x7c9f8 +0x588
        drainStart = self->_interactionDrainStartedTimeNs;            // [S] 0x7c9fc +0xb18
        lastEvent = self->_interactionDrainLastEventTimeNs;           // [S] 0x7ca00 +0xb20
        matched = self->_interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x7ca04 +0x584
      }
    }
    if (!armed) return;
    const bool buttonDown =
        CGEventSourceButtonState(kCGEventSourceStateHIDSystemState, kCGMouseButtonLeft);  // [S] 0x7ca10-0x7ca1c
    bool sourceDead = false;                                          // [S] 0x7ca20-0x7ca48
    if (sourcePid >= 1) {
      if (kill(sourcePid, 0) != 0) sourceDead = errno != EPERM;
    }
    const int64_t drainedFor = PipSteadyNs() - drainStart;            // [S] 0x7ca6c-0x7ca70
    const int64_t sinceLast = PipSteadyNs() - lastEvent;              // [S] 0x7ca74-0x7caac
    bool keep = (sourcePid > 0 || buttonDown) && (!matched || buttonDown) &&
                sinceLast < 750000000LL;
    if (sourceDead && drainedFor <= 5000000000LL) keep = false;       // [S] 0x7ca78-0x7cacc
    if (drainedFor > 30000000000LL) keep = false;                     // [S] 0x7cad0-0x7cad4
    bool finalize = false;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);         // [S] 0x7cadc
      finalize = self->_interactionGeneration.load(std::memory_order_acquire) == gen &&
                 self->_interactionDraining.load() == 1 && self->_interactionDragging.load() == 1 &&
                 !keep;                                             // [S] 0x7cb08-0x7cb10 orn：拖拽位在且 !keep
      if (finalize) {
        self->_interactionDragging.store(0);                          // [S] 0x7cb38-0x7cb3c
        self->_interactionDraining.store(0);
        self->_interactionGestureVisibilityEpoch = 0;                 // [S] 0x7cb40-0x7cb60
        self->_interactionGestureUnderlyingWindowId = 0;
        self->_interactionGestureTrustedLocalSynthetic = 0;
        self->_interactionGestureSourcePid = 0;
        self->_interactionGestureSourceUserData = 0;
        self->_interactionGestureGrabOffset = CGPointZero;            // [S] 0x7cb74-0x7cb94
        self->_interactionGesturePanelSize = CGSizeZero;
        self->_interactionDrainStartedTimeNs = 0;                     // [S] 0x7cba0-0x7cba8
        self->_interactionDrainLastEventTimeNs = 0;
        self->_pendingInteractionDeltaX = 0.0;                        // [S] 0x7cbae-0x7cbbc
        self->_pendingInteractionDeltaY = 0.0;
        self->_pendingDragApply.store(0);
        self->_interactionState.store(0, std::memory_order_release);  // [S] 0x7cbc4-0x7cbcc
        self->_interactionGeneration.fetch_add(1);                    // [S] 0x7cbd0-0x7cbdc
        runLoop = self->_interactionRunLoop;                          // [S] 0x7cbe0-0x7cbe4
        if (runLoop != nullptr) CFRetain(runLoop);                    // [S] 0x7cbe8-0x7cbf0
      }
    }
    if (finalize) {
      if (runLoop != nullptr) {
        CFRunLoopWakeUp(runLoop);                                     // [S] 0x7cbf4-0x7cc00
        CFRelease(runLoop);                                           // [S] 0x7cc04-0x7cc08
      }
      PipLog("PiP retiring interaction tap reached source-aware drain deadline");  // [S] 0x7cc18
      return;
    }
    [self scheduleInteractionDrainDeadlineForGeneration:gen];         // [S] 0x7cb1c-0x7cb34 重挂
  });
}

@@FRAG APPLY_QUEUED
// [pipx25-batch25] [S] applyQueuedInteractionForGeneration:visibilityEpoch:（0x7b53c 逐条；
// 断言 0x7bbbc 行 3854=0xf0e）：t0=now → signpost "pip.drag.apply" begin → 栈上 32 槽屏快照
// 清零 → 锁内（ldapr(+0xf8)==gen 且 ldapr(+0x108)==epoch，否则返回）：取增量 +0xb30/+0xb38、
// +0xb40 清、增量清零、等待时长=|t0-+0xb48|（+0xb48>=1 时并清之）、+0x600==1 时以已发布面
// +0x5e0 为基准并拷屏快照（官方：手势期取手势快照 +0x170/+0x570，否则提交快照 +0x608/
// +0xa08——手势快照由 accepted-down 写入，属 handleInteractionEventType 重写项，本仓只有
// 提交快照一路）→ 解锁 → 七门复核（世代/epoch/+0x104/running/panel/栈内）→ 零增量返回 →
// 面无效或无屏快照 → failInteractionMonitorForGeneration: → 候选面=(base.x+dx, base.y-dy,
// base 尺寸)（Quartz 系）→ ClampPipBoundsToVisibleScreens → +0x114=1 → 锁内 +0x600=0、
// 预约失效、样本四槽清 → 新 AppKit 原点=panel.frame 原点+(夹后原点-基准原点)（y 取负）→
// PipStackSetPublishedBounds(零,false) → setFrameOrigin: → CopyPanelBoundsInQuartzCoordinates
// 重算已发布面（Null/Empty 即失败）→ 锁内复核后写 +0x5e0/+0x600 →
// PipStackSetPublishedBounds(新面,ok) → +0x114=0 → signpost end → 等待>12ms（0xb71b00）或
// 本函数耗时>=8ms（0x7a1201）才 PipLog "drag apply wait=…" → ok==0 →
// failInteractionMonitorForGeneration:。
// 旧稿：[_panel frame]（AppKit 系）直接加增量、不取基准、不复核、不重发布面（拖后面板的
// 已发布面滞留旧位置=再次按下命中区错位）、不置 +0x114、多一次调用内 PipPumpMainTick 短泵
// （官方无；与 pip25 缺陷④ 同类的嵌套排空）。
- (void)applyQueuedInteractionForGeneration:(uint64_t)gen
                           visibilityEpoch:(uint64_t)epoch {
  PIP_ASSERT_MAIN("-[DroraPipController applyQueuedInteractionForGeneration:visibilityEpoch:]", 3854,
                  @"PiP drag presentation must run on the main thread");  // [S] 0x7bbbc-0x7bc68
  const int64_t t0 = PipSteadyNs();                                   // [S] 0x7b588
  const os_signpost_id_t dragSpid = os_signpost_id_generate(PipSignpostLog());  // [S] 0x7b5ac
  os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");  // [S] 0x7b5cc-0x7b614
  auto apply = [&]() -> void {
    std::array<CGRect, 32> screenBounds{};                            // [S] 0x7b628-0x7b63c（bzero 0x400）
    size_t screenCount = 0;
    double dx = 0.0, dy = 0.0;
    int64_t waitNs = 0;
    CGRect base = CGRectZero;
    bool boundsValid = false;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b640
      if (_interactionGeneration.load(std::memory_order_acquire) != gen ||
          _interactionVisibilityEpoch.load(std::memory_order_acquire) != epoch)
        return;                                                       // [S] 0x7b64c-0x7b664 → 0x7b720
      dx = _pendingInteractionDeltaX;                                 // [S] 0x7b668-0x7b66c
      dy = _pendingInteractionDeltaY;
      _pendingDragApply.store(0);                                     // [S] 0x7b670
      _pendingInteractionDeltaX = 0.0;                                // [S] 0x7b674-0x7b678
      _pendingInteractionDeltaY = 0.0;
      if (_pendingInteractionEnqueuedAtNs >= 1) {                     // [S] 0x7b67c-0x7b684
        waitNs = t0 - _pendingInteractionEnqueuedAtNs;
        if (waitNs < 0) waitNs = -waitNs;                             // [S] 0x7b688-0x7b68c
        _pendingInteractionEnqueuedAtNs = 0;                          // [S] 0x7b694
      }
      boundsValid = _interactionPanelBoundsValid.load() == 1;         // [S] 0x7b698-0x7b69c
      if (boundsValid) {
        base = _interactionPanelBounds;                               // [S] 0x7b6a4-0x7b6b0
        screenBounds = _interactionVisibleScreenBounds;               // [S] 0x7b6dc-0x7b6e8（+0x608 一路）
        screenCount = _interactionVisibleScreenCount;                 // [S] 0x7b6ec +0xa08
      }
    }
    bool inStack = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(self); }
    if (!(_interactionGeneration.load(std::memory_order_acquire) == gen &&
          _interactionVisibilityEpoch.load(std::memory_order_acquire) == epoch &&
          _interactionVisible.load(std::memory_order_acquire) != 0 && [self isRunningFlag] &&
          [self panel] != nil && inStack))
      return;                                                         // [S] 0x7b70c-0x7b9bc
    if (dx == 0.0 && dy == 0.0) return;                               // [S] 0x7b810-0x7b81c
    NSPanel *panel = [self panel];
    if (!boundsValid || screenCount == 0) {                           // [S] 0x7b820 → 0x7ba58 → 0x7bbac
      [self failInteractionMonitorForGeneration:gen];
      return;
    }
    const NSRect panelFrame = [panel frame];                          // [S] 0x7b830-0x7b840
    const CGRect clamped = ClampPipBoundsToVisibleScreens(            // [S] 0x7b87c-0x7b890
        CGRectMake(base.origin.x + dx, base.origin.y - dy, base.size.width, base.size.height),
        screenBounds, screenCount);
    _interactionCancelled.store(1, std::memory_order_release);        // [S] 0x7b8a4-0x7b8ac
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b8b0
      _interactionPanelBoundsValid.store(0);                          // [S] 0x7b8b8
      [self invalidateSyntheticPointerDownReservationLocked];         // [S] 0x7b8bc-0x7b8c0
      _interactionOwnershipSampleValid = 0;                           // [S] 0x7b8d0
      _interactionOwnershipSampleWindowId = 0;                        // [S] 0x7b8d8（+0xa60 8 字节）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTransparentOverlayWindowId = 0;      // [S] 0x7b8e0
      _interactionOwnershipSampleTimeNs = 0;                          // [S] 0x7b8e4
    }
    const NSPoint origin = NSMakePoint(                               // [S] 0x7b8c4-0x7b8dc
        panelFrame.origin.x + (clamped.origin.x - base.origin.x),
        panelFrame.origin.y - (clamped.origin.y - base.origin.y));
    PipStackSetPublishedBounds(self, CGRectZero, false);              // [S] 0x7b8f0-0x7b900
    [panel setFrameOrigin:origin];                                    // [S] 0x7b904-0x7b920
    CGRect published = CGRectZero;
    const bool ok = CopyPanelBoundsInQuartzCoordinates(panel, &published) &&
                    !CGRectIsNull(published) && !CGRectIsEmpty(published);  // [S] 0x7b930-0x7b964
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b970
      if (_interactionGeneration.load(std::memory_order_acquire) == gen &&
          _interactionVisibilityEpoch.load(std::memory_order_acquire) == epoch &&
          _interactionVisible.load(std::memory_order_acquire) != 0) {
        _interactionPanelBounds = published;                          // [S] 0x7b9a4-0x7b9a8
        _interactionPanelBoundsValid.store(ok ? 1 : 0);               // [S] 0x7b9b0-0x7b9b4
      }
    }
    PipStackSetPublishedBounds(self, published, ok);                  // [S] 0x7bacc-0x7badc
    _interactionCancelled.store(0, std::memory_order_release);        // [S] 0x7bae0-0x7bae4
    const int64_t applyNs = PipSteadyNs() - t0;                       // [S] 0x7bb4c-0x7bb50
    if (waitNs > 12000000LL || applyNs >= 8000001LL)                  // [S] 0x7bb54-0x7bb74
      PipLog("drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)",  // [S] 0x7bb88-0x7bba4
             (double)waitNs / 1e6, (double)applyNs / 1e6, dx, dy);
    if (!ok) [self failInteractionMonitorForGeneration:gen];          // [S] 0x7bba8-0x7bbb4
  };
  apply();
  os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");  // [S] 各出口 emit（官方多站同名）
}

@@FRAG REFRESH_AFTER_DRAG
// [pipx25-batch25] [S] refreshInteractionOwnershipSampleAfterDrag（0x77040 逐条；断言
// 0x770a0 行 2565=0xa05）：@autoreleasepool 内 CGEventCreate(NULL)→CGEventGetLocation 取
// 光标（Quartz 系；事件建不出才回落 NSEvent mouseLocation，按 mainScreen?:screens.first
// 的 frame 高翻转 y，无屏取 -y）→ 读 +0x600/+0x5e0..0x5ff/+0x104 → PipLog "post-drag
// reseed cursor=…" → 尾调 scheduleInteractionOwnershipProbeAtPoint:generation:（ldapr +0xf8）。
// 旧稿：读 [_panel frame]（AppKit 系）、以 frame 宽>0 代 boundsValid、windowNumber>0 代
// visible、不调探针，并多出 PipStackSetPublishedBounds(true) 与一条官方全二进制零引用的
// 分布式通知。
- (void)refreshInteractionOwnershipSampleAfterDrag {
  PIP_ASSERT_MAIN("-[DroraPipController refreshInteractionOwnershipSampleAfterDrag]", 2565,
                  @"post-drag sample reseed must run on main");       // [S] 0x770a0-0x77108
  CGPoint cur = CGPointZero;
  @autoreleasepool {                                                 // [S] 0x77070
    CGEventRef probe = CGEventCreate(nullptr);                        // [S] 0x77078-0x7707c
    if (probe != nullptr) {
      cur = CGEventGetLocation(probe);                               // [S] 0x77088-0x7708c
      CFRelease(probe);                                              // [S] 0x77098
    } else {
      cur = [NSEvent mouseLocation];                                 // [S] 0x7711c-0x7712c
      CGFloat screenTop = 0.0;                                       // [S] 0x7720c（无屏）
      NSScreen *screen = [NSScreen mainScreen];                      // [S] 0x77134-0x77140
      if (screen == nil) screen = [[NSScreen screens] firstObject];   // [S] 0x7714c-0x7716c
      if (screen != nil) screenTop = [screen frame].size.height;      // [S] 0x77180-0x77188
      cur.y = screenTop - cur.y;                                     // [S] 0x77194 fsub d9, d10, d9
    }
  }
  uint8_t boundsValid = 0, visible = 0;
  CGRect b = CGRectZero;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);  // 读面/位（官方裸读 0x771a0-0x771b8）
    boundsValid = _interactionPanelBoundsValid.load();
    b = _interactionPanelBounds;
    visible = _interactionVisible.load();
  }
  PipLog("post-drag reseed cursor=(%.0f,%.0f) boundsValid=%d bounds=(%.0f,%.0f,%.0f,%.0f) visible=%d",
         cur.x, cur.y, (int)boundsValid, b.origin.x, b.origin.y, b.size.width, b.size.height,
         (int)visible);                                              // [S] 0x771cc-0x771d8
  [self scheduleInteractionOwnershipProbeAtPoint:cur
                                      generation:_interactionGeneration.load(
                                                      std::memory_order_acquire)];  // [S] 0x771dc-0x77208
}

@@FRAG GEOMETRY_TRIO
// ===== [pipx25-batch25] 几何取消手势三件（[S] 逐条；断言 0x78a20/0x78d00/0x790d4）=====
// beginInteractionGeometryUpdateCancelGesture:（0x7896c）：+0x114=1（旧稿不写）→ 锁内预约
// 失效 → +0x600=0（仅清有效位，面值不动——旧稿连面清零）→ 持锁
// PipStackSetPublishedBounds(零,false)（旧稿在解锁后）→ 样本四槽清（+0xa48/+0xa60/+0xa68/
// +0xa70）→ +0xac0=0 → 形参为真时：+0x108+=1、非拖拽则 +0x578=0、+0xb40 清、增量清零
// （旧稿 (void)flag 整段缺）。官方此函数无全局标记写点（旧稿 g_pipGeometryUpdateActive
// 是把 0x7899c 的 [x19+0x114] 误读成全局字节，退役）。
- (void)beginInteractionGeometryUpdateCancelGesture:(BOOL)flag {
  PIP_ASSERT_MAIN("-[DroraPipController beginInteractionGeometryUpdateCancelGesture:]", 2983,
                  @"PiP geometry fencing must run on main");         // [S] 0x78a20-0x78a88
  _interactionCancelled.store(1, std::memory_order_release);         // [S] 0x78994-0x7899c
  std::lock_guard<std::mutex> g(_interactionMutex);                   // [S] 0x789a0-0x789a4
  [self invalidateSyntheticPointerDownReservationLocked];             // [S] 0x789a8-0x789ac
  _interactionPanelBoundsValid.store(0);                              // [S] 0x789b0
  PipStackSetPublishedBounds(self, CGRectZero, false);                // [S] 0x789b4-0x789cc
  _interactionOwnershipSampleValid = 0;                               // [S] 0x789d0
  _interactionOwnershipSampleWindowId = 0;                            // [S] 0x789d8（+0xa60 8 字节）
  _interactionOwnershipSampleUnderlyingWindowId = 0;
  _interactionOwnershipSampleTransparentOverlayWindowId = 0;          // [S] 0x789dc
  _interactionOwnershipSampleTimeNs = 0;                              // [S] 0x789e0
  _interactionGeometryUpdating = 0;                                   // [S] 0x789e4
  if (flag) {                                                         // [S] 0x789e8 cbz w20
    _interactionVisibilityEpoch.fetch_add(1);                         // [S] 0x789ec-0x789f4
    if (_interactionDragging.load() == 0) _interactionGestureVisibilityEpoch = 0;  // [S] 0x789f8-0x78a00
    _pendingDragApply.store(0);                                       // [S] 0x78a04
    _pendingInteractionDeltaX = 0.0;                                  // [S] 0x78a08
    _pendingInteractionDeltaY = 0.0;
  }
}
// finishInteractionGeometryUpdateForWindowId:（0x78ad0）：快照（panel.screen?:mainScreen）→
// wid!=0 且 panel 非空且 (uint32)[panel windowNumber]==wid 时
// CopyPanelBoundsInQuartzCoordinates(panel,&rect) 且宽高>0 且快照非空才 ok → 锁内 ok：
// +0x5e0..0x5ff=rect、+0x600=1、memcpy 0x400 快照、+0xa08=计数；否则 +0x5e0←零矩形、
// +0x600=0、预约失效、样本四槽清 → PipStackSetPublishedBounds(rect,ok) → +0x114=0 → 返回 ok。
// 旧稿拿 [_panel frame] 经 ClampPipBoundsToVisibleScreensGlobal 直接当已发布面（AppKit 系，
// 与 CGEventGetLocation 的 Quartz 系 y 相反——命中判定镜像错位）；CopyPanelBoundsInQuartz
// 坐标换算件已在文件内（官方匿名 ns 同名件逐位转录）但此前零调用方。
- (BOOL)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid {
  PIP_ASSERT_MAIN("-[DroraPipController finishInteractionGeometryUpdateForWindowId:]", 3010,
                  @"PiP geometry publication must run on main");      // [S] 0x78d00-0x78d6c
  CGRect rect = CGRectZero;                                           // [S] 0x78b04-0x78b14
  NSScreen *screen = [[self panel] screen];                           // [S] 0x78b18-0x78b40
  if (screen == nil) screen = [NSScreen mainScreen];
  const PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);  // [S] 0x78b5c-0x78b64
  bool ok = false;
  NSPanel *panel = [self panel];                                      // [S] 0x78b84-0x78b94
  if (wid != 0 && panel != nil && (uint32_t)[panel windowNumber] == wid) {  // [S] 0x78b98-0x78bbc
    ok = CopyPanelBoundsInQuartzCoordinates(panel, &rect) &&           // [S] 0x78bd4-0x78bd8
         rect.size.width > 0.0 && rect.size.height > 0.0 &&            // [S] 0x78be0-0x78bfc
         snap.count != 0;                                              // [S] 0x78c00-0x78c08
  }
  bool published = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                  // [S] 0x78c20/0x78c48
    published = ok;
    if (ok) {
      _interactionPanelBounds = rect;                                  // [S] 0x78c54-0x78c5c
      _interactionPanelBoundsValid.store(1);                           // [S] 0x78c64
      memcpy(_interactionVisibleScreenBounds.data(), snap.bounds, sizeof(snap.bounds));  // [S] 0x78c6c-0x78c74
      _interactionVisibleScreenCount = snap.count;                     // [S] 0x78c78-0x78c80
    } else {
      _interactionPanelBounds = CGRectZero;                            // [S] 0x78c84-0x78c8c
      _interactionPanelBoundsValid.store(0);                           // [S] 0x78c90
      [self invalidateSyntheticPointerDownReservationLocked];          // [S] 0x78c94-0x78c98
      _interactionOwnershipSampleValid = 0;                            // [S] 0x78ca4
      _interactionOwnershipSampleWindowId = 0;                         // [S] 0x78cac（+0xa60 8 字节）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTransparentOverlayWindowId = 0;       // [S] 0x78cb0
      _interactionOwnershipSampleTimeNs = 0;                           // [S] 0x78cb4-0x78cb8
    }
  }
  PipStackSetPublishedBounds(self, rect, published);                   // [S] 0x78cc4-0x78cd4
  _interactionCancelled.store(0, std::memory_order_release);          // [S] 0x78cd8-0x78cdc
  return published ? YES : NO;
}
// refreshInteractionGeometryCancelGesture:（0x79028）：+0x104 提交位门 → panel 非空 →
// +0x114 位门（已在取消手势中即返回——旧稿注「本仓无该 ivar」跳过）→ ldapr(+0xf8)/
// (+0x110) → begin(flag) → finish 失败 → failInteractionMonitorForGeneration:（尾调）。
- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag {
  PIP_ASSERT_MAIN("-[DroraPipController refreshInteractionGeometryCancelGesture:]", 3049,
                  @"PiP external geometry refresh must run on main");  // [S] 0x790d4-0x79148
  if (_interactionVisible.load(std::memory_order_acquire) == 0) return;  // [S] 0x79050-0x79058
  if ([self panel] == nil) return;                                    // [S] 0x79060-0x7906c
  if (_interactionCancelled.load() != 0) return;                      // [S] 0x79070-0x7907c
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x79080-0x79084
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x79088-0x7908c
  [self beginInteractionGeometryUpdateCancelGesture:flag];            // [S] 0x79090-0x79098
  if (![self finishInteractionGeometryUpdateForWindowId:pwid])        // [S] 0x7909c-0x790a8
    [self failInteractionMonitorForGeneration:gen];                   // [S] 0x790bc 尾调
}

@@FRAG PUBLISH_RELEASE
// [pipx25-batch25] [S] publishInteractionReleaseOwnershipAtPoint:handoffBounds:underlying
// WindowId:generation:visibilityEpoch:（0x7874c 逐条）：ldapr(+0x110) → 锁内七门（+0xf8==gen /
// +0x108==epoch / +0x104 提交位 / +0x168 未拖拽 / pwid!=0 / handoffBounds 非 Null 非 Empty 且
// 含点）→ 写样本（+0xa48=1、+0xa50 点、+0xa60=pwid、+0xa64=underlying、+0xa68=0、+0xa70=now）
// 与交接记录（+0xac0=1、+0xac8=gen、+0xad0=epoch、+0xad8 点、+0xae8 bounds、+0xb08=
// underlying、+0xb10=now）→ 重新加锁且 +0xf8==gen 时取已发布面（+0x5e0/+0x600）→ 解锁 →
// 有效且含点才 scheduleInteractionOwnershipProbeAtPoint:generation:。
// 旧稿：epoch 门比对的是 +0xa28 请求世代槽（应 +0x108）、缺拖拽门、只写预约槽与交接记录
// 的一部分（不写样本、不写 +0xac0/+0xb08/+0xb10）、不调探针。
- (void)publishInteractionReleaseOwnershipAtPoint:(CGPoint)pt
                                    handoffBounds:(CGRect)bounds
                               underlyingWindowId:(uint32_t)uwid
                                      generation:(uint64_t)gen
                                 visibilityEpoch:(uint64_t)epoch {
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x78794-0x78798
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7879c
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;       // [S] 0x787a4-0x787b0
    if (_interactionVisibilityEpoch.load(std::memory_order_acquire) != epoch) return;  // [S] 0x787b4-0x787c0
    if (_interactionVisible.load(std::memory_order_acquire) == 0) return;            // [S] 0x787c4-0x787cc
    if (_interactionDragging.load() != 0) return;                     // [S] 0x787d0-0x787d4
    if (pwid == 0) return;                                            // [S] 0x787d8
    if (CGRectIsNull(bounds) || CGRectIsEmpty(bounds)) return;        // [S] 0x787ec-0x78808
    if (!CGRectContainsPoint(bounds, pt)) return;                     // [S] 0x7881c-0x78828
    _interactionOwnershipSampleValid = 1;                             // [S] 0x7882c-0x78830
    _interactionOwnershipSamplePoint = pt;                            // [S] 0x78834-0x78838
    _interactionOwnershipSampleWindowId = pwid;                       // [S] 0x7883c
    _interactionOwnershipSampleUnderlyingWindowId = uwid;             // [S] 0x78840
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;        // [S] 0x78844
    _interactionOwnershipSampleTimeNs = PipSteadyNs();                // [S] 0x78848-0x7884c
    _interactionGeometryUpdating = 1;                                 // [S] 0x78850 (+0xac0)
    _interactionReleaseHandoffGeneration = gen;                       // [S] 0x78854 (+0xac8)
    _interactionReleaseHandoffVisibilityEpoch = epoch;                // [S] 0x78858 (+0xad0)
    _interactionReleaseHandoffPoint = pt;                             // [S] 0x7885c-0x78860 (+0xad8)
    _interactionReleaseHandoffBounds = bounds;                        // [S] 0x78864-0x78870 (+0xae8)
    _interactionReleaseHandoffUnderlyingWindowId = uwid;              // [S] 0x78874 (+0xb08)
    _interactionReleaseHandoffTimeNs = PipSteadyNs();                 // [S] 0x78878-0x7887c (+0xb10)
  }
  bool contains = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7888c-0x78890
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;  // [S] 0x78890-0x7889c
    contains = _interactionPanelBoundsValid.load() == 1 &&            // [S] 0x788a0-0x788bc
               CGRectContainsPoint(_interactionPanelBounds, pt);      // [S] 0x788dc-0x788e0
  }
  if (contains)
    [self scheduleInteractionOwnershipProbeAtPoint:pt generation:gen];  // [S] 0x788e4-0x78910 尾调
}

@@FRAG SAMPLE_OWNERSHIP
// [pipx25-batch25] [S] sampleInteractionOwnershipAtPoint:requiresNoUnderlay:（0x7c330 逐条；
// 断言 0x7c618 行 4061=0xfdd；测试夹具，NAPI pipSampleInteractionOwnershipAtPoint 入口）：
// isInteractionReady 门 → panel 非空 → g_pipMutex 内查栈（未就绪/不在栈 → "PiP ownership
// fixture not ready panel=%d inStack=%d"→NO）→ ldapr(+0xf8)/(+0x110) → 锁内 +0x600==1 且
// 已发布面含点（否则 "…point outside bounds…"→NO）→ 全局健康位（0xbc673）→ 全局准入
// casalb(0xbc675: 0→1) → CopyInteractiveWindowsAtPoint(pt,pwid) → 清准入位与健康位 →
// frontmost!=pwid 或（有底层窗且 requiresNoUnderlay）→ "…mismatch panel=%u frontmost=%u
// underlay=%u requires-empty=%d x=%.0f y=%.0f"→NO → 锁内复核四门（世代未变/+0x104/+0x600/
// 含点）后才落样本（+0xa48=1、点、+0xa60=pwid、+0xa64=underlay、+0xa68=overlay、+0xa70）。
// 旧稿缺健康/准入两门与落库前复核。
- (BOOL)sampleInteractionOwnershipAtPoint:(CGPoint)pt requiresNoUnderlay:(BOOL)noUnderlay {
  PIP_ASSERT_MAIN("-[DroraPipController sampleInteractionOwnershipAtPoint:requiresNoUnderlay:]", 4061,
                  @"PiP ownership fixture must run on main");          // [S] 0x7c618-0x7c680
  const bool ready = [self isInteractionReady] && [self panel] != nil;  // [S] 0x7c370-0x7c394
  bool inStack = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);                        // [S] 0x7c3a8-0x7c41c
    inStack = PipStackContains(self);
  }
  if (!ready || !inStack) {                                           // [S] 0x7c694-0x7c73c
    PipLog("PiP ownership fixture not ready panel=%d inStack=%d",
           (int)([self panel] != nil), (int)inStack);                 // [S] 0x7c72c-0x7c738
    return NO;
  }
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x7c420-0x7c424
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x7c428-0x7c42c
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7c430-0x7c434
    const uint8_t valid = _interactionPanelBoundsValid.load();
    const CGRect b = _interactionPanelBounds;
    if (valid != 1 || !CGRectContainsPoint(b, pt)) {                  // [S] 0x7c438-0x7c460
      PipLog("PiP ownership fixture point outside bounds valid=%d x=%.0f y=%.0f bounds=%.0f,%.0f %.0fx%.0f",
             (int)valid, pt.x, pt.y, b.origin.x, b.origin.y, b.size.width, b.size.height);  // [S] 0x7c5b8
      return NO;
    }
  }
  if (g_pipOwnershipQueryUnhealthy.load()) return NO;                 // [S] 0x7c474-0x7c478
  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) return NO;  // [S] 0x7c47c-0x7c494
  uint64_t packed = 0;
  uint32_t best = 0;
  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, pwid); packed = r.packed; best = r.bestWid; }  // [S] 0x7c4a0-0x7c4a4
  g_pipExactPointAdmission.store((uint8_t)0);                         // [S] 0x7c4a8-0x7c4ac
  g_pipOwnershipQueryUnhealthy.store(false);                          // [S] 0x7c4b0-0x7c4bc
  const uint32_t front = (uint32_t)(packed & 0xffffffffull);
  const uint32_t under = (uint32_t)(packed >> 32);
  if (front != pwid || (noUnderlay && under != 0)) {                  // [S] 0x7c4b8-0x7c4c8
    PipLog("PiP ownership fixture mismatch panel=%u frontmost=%u underlay=%u requires-empty=%d x=%.0f y=%.0f",
           pwid, front, under, (int)(noUnderlay ? 1 : 0), pt.x, pt.y);  // [S] 0x7c5e8-0x7c5fc
    return NO;
  }
  const int64_t sampleTime = PipSteadyNs();                           // [S] 0x7c4cc-0x7c4d0
  std::lock_guard<std::mutex> g(_interactionMutex);                   // [S] 0x7c4d4-0x7c4d8
  if (_interactionGeneration.load(std::memory_order_acquire) != gen) return NO;      // [S] 0x7c4e0-0x7c4ec
  if (_interactionVisible.load(std::memory_order_acquire) == 0) return NO;           // [S] 0x7c4f0-0x7c4f8
  if (_interactionPanelBoundsValid.load() != 1) return NO;            // [S] 0x7c4fc-0x7c504
  if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return NO;  // [S] 0x7c508-0x7c524
  _interactionOwnershipSampleValid = 1;                               // [S] 0x7c528-0x7c530
  _interactionOwnershipSamplePoint = pt;                              // [S] 0x7c534-0x7c538
  _interactionOwnershipSampleWindowId = pwid;                         // [S] 0x7c53c
  _interactionOwnershipSampleUnderlyingWindowId = under;              // [S] 0x7c540
  _interactionOwnershipSampleTransparentOverlayWindowId = best;       // [S] 0x7c544
  _interactionOwnershipSampleTimeNs = sampleTime;                     // [S] 0x7c548
  return YES;
}

@@FRAG COPY_HIT_SURFACE
// [pipx25-batch25] [S] copyInitialHitSurface（0x7ce80 逐条；断言 0x7cff0 行 4313=0x10d9；
// NAPI pipVerifyInitialHitSurface 入口）：isInteractionReady 门→{0,0}；panel.ignoresMouse
// Events→{0,0}；!panel.isVisible→{0,0}；此后可达字节恒 1：锁内 +0x600==1 且 +0x168==0 且
// +0x169==0 才采样（否则 {1,0}）→ 取已发布面中点与 ldapr(+0x110) → 健康位/准入
// casalb(0xbc675) 任一不过 → {1,0} → CopyInteractiveWindowsAtPoint(mid,pwid) → 清两全局位 →
// {1, pwid!=0 && pwid==frontmost}。
// 旧稿：无命中返回 {0,0}（官方 {1,0}）、以 state==2/+0x104 代 +0x600/+0x168/+0x169 门、
// 无健康/准入门。
- (PipInitialHitSurface)copyInitialHitSurface {
  PIP_ASSERT_MAIN("-[DroraPipController copyInitialHitSurface]", 4313,
                  @"PiP hit-surface fixture must run on main");       // [S] 0x7cff0-0x7d05c
  PipInitialHitSurface surface = {NO, NO};
  if (![self isInteractionReady]) return surface;                     // [S] 0x7ceac-0x7ceb0
  NSPanel *panel = [self panel];
  if ([panel ignoresMouseEvents]) return surface;                     // [S] 0x7cec8-0x7ced8
  if (![[self panel] isVisible]) return surface;                      // [S] 0x7cef0-0x7cf08
  surface.reachable = YES;                                            // [S] 0x7cfa4（w8=1）
  bool sampling = false;
  CGPoint mid = CGPointZero;
  uint32_t pwid = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7cf0c
    sampling = _interactionPanelBoundsValid.load() == 1 &&            // [S] 0x7cf14-0x7cf2c
               _interactionDragging.load() == 0 && _interactionDraining.load() == 0;
    if (sampling) {
      mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),       // [S] 0x7cf58-0x7cf80
                        CGRectGetMidY(_interactionPanelBounds));
      pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x7cf88-0x7cf8c
    }
  }
  if (!sampling) return surface;                                      // [S] 0x7cf30-0x7cf40 {1,0}
  if (g_pipOwnershipQueryUnhealthy.load()) return surface;            // [S] 0x7cfa0-0x7cfa8 → 0x7d068
  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) return surface;  // [S] 0x7cfac-0x7cfc0
  uint64_t packed = 0;
  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(mid, pwid); packed = r.packed; }  // [S] 0x7cfc4-0x7cfd0
  g_pipExactPointAdmission.store((uint8_t)0);                         // [S] 0x7cfd4-0x7cfd8
  g_pipOwnershipQueryUnhealthy.store(false);                          // [S] 0x7cfdc
  surface.frontmostIsPanel = (pwid != 0 && pwid == (uint32_t)(packed & 0xffffffffull)) ? YES : NO;  // [S] 0x7cfe0-0x7cfe8
  return surface;
}

@@FRAG CLAMP_CACHED
// [pipx25-batch25] [S] ClampPipBoundsToVisibleScreens(CGRect, const array<CGRect,32>&, size_t)
// @0x7aee8 逐条（入参/屏表均为 Quartz 系）：
//  ① Null/Empty/count==0 → 原样返回（0x7af24-0x7af50）；n=min(count,32)（0x7af54 csel）。
//  ② 遍历取与 frame 交集面积最大的屏 best（inter Null/Empty → 面积 0；严格大于才替换，
//     并列取靠前屏；0x7afac-0x7b02c）。
//  ③ w=min(frame.w,48)、h=min(frame.h,48)（0x7b030-0x7b040，0x4048000000000000）：
//     x=max(minX(best), min(maxX(best)-w, frame.x))，y 同式（0x7b06c-0x7b0fc）——把左上角
//     夹在 [屏最小, 屏最大-48] 内；宽高原样返回（0x7b100-0x7b108）。
// 旧稿=「中心点所在屏不动，否则就近屏 visibleFrame 内缩 8pt 夹原点」近似式（hypot），
// 且屏表是 AppKit 系裸 visibleFrame——与 Quartz 系被夹矩形混用。
namespace {
static CGRect ClampPipBoundsToVisibleScreens(CGRect frame,
                                             const std::array<CGRect, 32> &bounds,
                                             size_t count) {
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame) || count == 0) return frame;  // [S] ①
  const size_t n = count < 32 ? count : 32;
  CGRect best = CGRectZero;                                           // [S] 0x7af60-0x7af7c
  double bestArea = 0.0;
  for (size_t i = 0; i < n; i++) {                                    // [S] ②
    const CGRect inter = CGRectIntersection(frame, bounds[i]);
    double area = 0.0;
    if (!CGRectIsNull(inter) && !CGRectIsEmpty(inter))
      area = inter.size.width * inter.size.height;
    if (area > bestArea) {
      bestArea = area;
      best = bounds[i];
    }
  }
  const double w = fmin(frame.size.width, 48.0);                      // [S] ③
  const double h = fmin(frame.size.height, 48.0);
  const double upperX = (CGRectGetMaxX(best) - w < frame.origin.x) ? CGRectGetMaxX(best) - w
                                                                    : frame.origin.x;
  const double upperY = (CGRectGetMaxY(best) - h < frame.origin.y) ? CGRectGetMaxY(best) - h
                                                                    : frame.origin.y;
  const double x = (CGRectGetMinX(best) < upperX) ? upperX : CGRectGetMinX(best);
  const double y = (CGRectGetMinY(best) < upperY) ? upperY : CGRectGetMinY(best);
  return CGRectMake(x, y, frame.size.width, frame.size.height);
}
}  // namespace（[b22-d2] ClampPipBoundsToVisibleScreens 官方匿名 ns 形）

@@FRAG NOTE_FRAME_FAILURE
// [pipx25-batch25] [S] noteDisplayLinkFrameFailureForGeneration:immediate:（0x7ff98 逐条）：
// 交互互斥锁内 +0xb51 位门（采集已隐藏即返回）→ 锁内读 +0xb50 隐藏请求位、解锁后位在即返回
// → ldaddal(+0x28) 连败 +1（旧值 prev）→ recent=+0x60>=1 且 now-+0x60<2s（0x77359400）——
// 此处只读：+0x60 的唯一写点是 noteDisplayLinkFrameSuccess（0x804f8-0x804fc，最近一次成功
// 帧时戳）。旧稿失败路径也把 now 写回 +0x60，使「上次成功早已超 2s」的后续失败被误判为
// recent 而不隐藏 → immediate || !recent || prev>=9 才 requestHideForGeneration: →
// prev==29（第 30 连败）派主队列熔断块（栈成员 + acceptsGeneration: + 计数>=30 →
// "persistent PiP capture failures; stopping wid=%u failures=%d" + stop + PipStackRemove）。
- (void)noteDisplayLinkFrameFailureForGeneration:(uint64_t)gen immediate:(BOOL)immediate {
  int prev = 0;
  bool recent = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7ffbc-0x7ffc0
    if (_captureHidden.load(std::memory_order_acquire) != 0) return;  // [S] 0x7ffc4-0x7ffcc
    if (_hideRequested.load(std::memory_order_acquire) != 0) return;  // [S] 0x7ffec-0x7fffc
    prev = _consecutiveCaptureFailures.fetch_add(1);                  // [S] 0x80000-0x80008
    const int64_t last = _lastFrameActivityNs.load(std::memory_order_acquire);  // [S] 0x8000c-0x80010
    recent = last >= 1 && (PipSteadyNs() - last) < 2000000000LL;      // [S] 0x80014-0x80030
  }
  if (!(immediate || !recent || prev >= 9)) return;                  // [S] 0x80034-0x80040
  [self requestHideForGeneration:gen];                               // [S] 0x8005c-0x80064
  if (prev != 29) return;                                            // [S] 0x80068-0x8006c
  dispatch_async(dispatch_get_main_queue(), ^{                       // [S] 0x800a8-0x800c4
    bool found = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); found = PipStackContains(self); }
    if (found && [self acceptsGeneration:gen] &&                     // [S] 0x80184-0x801a4
        self->_consecutiveCaptureFailures.load() >= 30) {
      PipLog("persistent PiP capture failures; stopping wid=%u failures=%d",  // [S] 0x80208-0x80220
             [self windowId], (int)self->_consecutiveCaptureFailures.load());
      [self stop];                                                    // [S] 0x80224
      PipStackRemove(self);                                           // [S] 0x8022c 尾调
    }
  });
}
'''

FRAG = {}


def _load_frags(raw):
    cur = None
    for line in raw.split("\n"):
        if line.startswith("@@FRAG "):
            cur = line[len("@@FRAG "):].strip()
            if cur in FRAG:
                raise SystemExit("pipx25: 片段重名 " + cur)
            FRAG[cur] = []
        elif cur is not None:
            FRAG[cur].append(line)
    for k in FRAG:
        FRAG[k] = "\n".join(FRAG[k]).strip("\n") + "\n"


_load_frags(_FRAGS_RAW)
F = lambda name: FRAG[name]


# ================================================================ op 清单
E = ""  # 整段删除

_span('PX-01-readiness-deadline', '\n// [S] scheduleInteractionReadinessDeadline（0x79274 [E] 反汇编逐条：NSAssert 主线程 +\n', '                 });\n}\n', F('READINESS'), 'ca52b022a28d2ea3c7ac79ad58cb9a9b42f957ca')
_span('PX-02-stop-interaction-monitor', '\n// [E] stopInteractionMonitor（0x7cc5c 反汇编逐条，批次 pip-controller-runtime 勘正为纯\n', '  }\n}\n', F('STOP_MONITOR'), '9c965fbefa5933a3983e5ec9af559769b5012792')
_span('PX-03-drain-deadline-retire-nsevent-drag', '\n// [S] scheduleInteractionDrainDeadlineForGeneration:（0xf680e；"PiP retiring interaction\n', '  [self refreshInteractionOwnershipSampleAfterDrag];\n}\n', F('DRAIN_DEADLINE'), '3a7881d02864b50bb20ec4bcc626b1740a0ecad8')
_span('PX-04-apply-queued', '\n// [S] applyQueuedInteractionForGeneration:visibilityEpoch:（0x7b53c；断言 0xad86d；\n', '  PipLog("pip.drag.apply");  // 调试日志保留\n}\n', F('APPLY_QUEUED'), 'c019f6ac423f25a2c78266eaa00bba3833c25f73')
_span('PX-05-refresh-after-drag', '\n// [S] refreshInteractionOwnershipSampleAfterDrag（0xf5de8；断言 0xad2e7；日志 0xad310）\n', '  }\n}\n', F('REFRESH_AFTER_DRAG'), '43933477f09d6d414c029b51081d6047b3fb8533')
_span('PX-06-geometry-trio', '\n// —— 几何取消手势族（[S] 断言文案 0xad4b4/0xad519/0xad57f 逐字）——\n', '// 由本批次 P5 的官方结构版（state==2 门 + ldar gen/pwid + begin(flag) 直传 +\n// finish BOOL→failInteractionMonitorForGeneration:）整段承载。\n', F('GEOMETRY_TRIO'), 'af8d0c33cc8e72bfc96e551d98107ca6fa9a28e9')
_span('PX-07-old-refresh-geometry-retire', '\n// [S] refreshInteractionGeometryCancelGesture:（0x9028；断言行 0xbe9=3049）。\n', '    [self failInteractionMonitorForGeneration:gen];\n}\n', E, '07fbffb72bedd2b4723b286a587653d5314f6431')
_span('PX-08-publish-release-ownership', '\n// [E] publishInteractionReleaseOwnershipAtPoint:…（0x7874c）：锁内门族（+0xf8 世代/\n', '  _interactionReleaseHandoffTimeNs = PipSteadyNs();\n}\n', F('PUBLISH_RELEASE'), 'e1f0ff1f5025833712ecb13d766e6b820340a238')
_span('PX-09-sample-ownership', '\n// [E] sampleInteractionOwnershipAtPoint:requiresNoUnderlay:（0x7c330——官方内部测试\n', '  return YES;\n}\n', F('SAMPLE_OWNERSHIP'), '582e9c9f4efbdecc26f4db4dec054cf50a4abb7e')
_span('PX-10-copy-initial-hit-surface', '\n// [E] copyInitialHitSurface（0x7ce80——hit-surface fixture，JS 面不导出）：主线程断言\n', '  return surface;\n}\n', F('COPY_HIT_SURFACE'), '29b5e68b4ef490087a51cc9e797b4d9f8a2ed572')
_span('PX-11-clamp-cached', '\n// [S] ClampPipBoundsToVisibleScreens（0x7aee8 [E] 前段门族）：Null/Empty/计数 0 →\n', '}\n}  // namespace（[b22-d2] ClampPipBoundsToVisibleScreens 官方匿名 ns 形）\n', F('CLAMP_CACHED'), 'dd97b76839b044673c39b7362400178296a73148')
_span('PX-12-note-frame-failure', '\n// [S] -[ZcPipController noteDisplayLinkFrameFailureForGeneration:immediate:]\n', '  });\n}\n', F('NOTE_FRAME_FAILURE'), '86d47602a424dfa8cac19e41ca056b9b5734e9ed')
_span('PX-13-distributed-note-retire', '\n// [S] 分布式通知（dev.zcode.cua-helper.pip-frames 0xacdad / pip-input-ownership 0xacdec；\n', '        deliverImmediately:YES];\n}\n', E, '68d3be2b61148fce59fe0cf06977642e767e4d5a')
_exact('PX-20-acceptsGeneration-acceptingFrames', '- (BOOL)acceptsGeneration:(uint64_t)gen { return _running && _generation == gen; }  // [E] 0x73400\n', '// [pipx25-batch25] [S] 0x73400-0x7341c：ldaprb(+0x18 _acceptingFrames) 位门 ∧ ldapr(+0x10 _generation)==gen。\n// 旧稿以 _running 代 +0x18（两者写点不同步：stop 0x82e18 清 +0x18 早于 0x82e7c setRunning:NO；\n// start 0x81560/0x817b8/0x81bd0/0x81f70 置 +0x18）。\n- (BOOL)acceptsGeneration:(uint64_t)gen {\n  return _acceptingFrames.load(std::memory_order_acquire) != 0 && _generation == gen;\n}\n')
_exact('PX-21-acceptsInteractionGeneration-pure', '- (BOOL)acceptsInteractionGeneration:(uint64_t)gen {              // [S] 同名方法\n  return [self isRunningFlag] && _interactionGeneration.load() == gen;\n}\n', '// [pipx25-batch25] [S] 0x73428-0x73438：仅 ldapr(+0xf8)==gen，无 running 门（官方 running 门在各调用方\n// 独立判，如 failInteractionMonitorForGeneration: 0x795d4）。旧稿并入 isRunningFlag。\n- (BOOL)acceptsInteractionGeneration:(uint64_t)gen {\n  return _interactionGeneration.load(std::memory_order_acquire) == gen;\n}\n')
_exact('PX-22-isPanelDragActive-168', '- (BOOL)isPanelDragActive { return _panelDragActive.load() != 0; }  // [S] 同名方法\n', '// [pipx25-batch25] [S] isPanelDragActive（0x73490）：锁内读 +0x168 拖拽位（accepted-down 置位/up 清零）。\n// 旧稿读独立的 _panelDragActive——tap 路径从不写它，拖拽增量入口 isPanelDragActive 恒假；\n// +0x168 双承载退役（见 PX-30/31/40）。\n- (BOOL)isPanelDragActive {\n  std::lock_guard<std::mutex> g(_interactionMutex);\n  return _interactionDragging.load() != 0;\n}\n')
_exact('PX-23-startMonitor-assert', '  if (![NSThread isMainThread]) {  // [S] 0xad077（官方 NSAssert；日志代中止）\n    PipLog("PiP input monitor must start on the main thread");\n    return;\n  }\n', '  PIP_ASSERT_MAIN("-[DroraPipController startInteractionMonitor]", 2266,\n                  @"PiP input monitor must start on the main thread");  // [pipx25-batch25] [S] 0x75ee4-0x75f4c（行 0x8da；断言后坠入 0x75dc4）\n')
_exact('PX-24-startMonitor-input-queue', '  if (_interactionOwnershipQueue == nullptr)\n    _interactionOwnershipQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-monitor",\n                                        DISPATCH_QUEUE_SERIAL);  // [I] 队列名（+0xf0 槽语义 [E]）\n  [self scheduleInteractionReadinessDeadline];\n  dispatch_async(_interactionOwnershipQueue != nullptr ? _interactionOwnershipQueue\n                                        : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n', '  [self scheduleInteractionReadinessDeadline];\n  // [pipx25-batch25] [S] 0x75e4c `ldr x19,[x0,#0xe8]` + 0x75e90 dispatch_async：tap 块投 +0xe8 串行队列\n  //（init 0x73290 建 "dev.zcode.cua-helper.pip-input"=_interactionQueue；全二进制 +0xe8 仅 init 与本处\n  // 两读）。旧稿惰性建自命名 "pip-monitor" 队列并以全局 utility 兜底——官方无兜底分支。\n  dispatch_async(_interactionQueue, ^{\n')
_exact('PX-25-publish-assert', '  if (![NSThread isMainThread]) {\n    PipLog("PiP interaction publication must run on main");  // [S] 0xad1c3\n    return;\n  }\n', '  PIP_ASSERT_MAIN("-[DroraPipController publishInteractionMonitorForGeneration:attempt:]", 2380,\n                  @"PiP interaction publication must run on main");  // [pipx25-batch25] [S] 0x7663c-0x766b4\n')
_exact('PX-26-commit-assert', '  if (![NSThread isMainThread]) {\n    PipLog("PiP interaction commit must run on main");  // [S] 0xad23f\n    return;\n  }\n', '  PIP_ASSERT_MAIN("-[DroraPipController commitInteractionMonitorForGeneration:panelWindowId:bounds:]", 2436,\n                  @"PiP interaction commit must run on main");  // [pipx25-batch25] [S] 0x76b80-0x76bf8\n')
_exact('PX-27-commit-pwid0-gate', '    if (pwid != 0 && !PipStackContains(self)) return; }             // [E] 0x76954（pwid==0 跳过）\n', '    if (pwid == 0 || !PipStackContains(self)) return; }              // [pipx25-batch25] [S] 0x7695c-0x76968（csinc：pwid==0 或不在栈均返回；旧稿 pwid==0 放行）\n')
_exact('PX-28-commit-epoch-seed', '    _interactionVisibilityEpoch.fetch_add(1);  // [E] 0x76adc ldaddal +0x108\n    if (_interactionCancelled.load() == 0)  // [E] 0x76ae8：cancelled==0 才计数\n      _publishedInteractionCount = _publishedInteractionCount + 1;  // [E] +0x578\n', '    const uint64_t committedEpoch = _interactionVisibilityEpoch.fetch_add(1) + 1;  // [S] 0x76ad8 ldaddal +0x108（x22=旧值）\n    if (_interactionDragging.load() == 0)  // [pipx25-batch25] [S] 0x76ae8 ldrb +0x168：非拖拽中才写（旧稿读 +0x114 并把 +0x578 当计数自增）\n      _interactionGestureVisibilityEpoch = committedEpoch;  // [S] 0x76af0-0x76af4 [0x578]=旧值+1\n')
_exact('PX-29-commit-tail-no-dist-note', '  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0xad267\n         (unsigned long long)gen);\n  PipPostDistributedOwnershipNote(self, pwid, b);  // [S] dev.zcode.cua-helper.pip-input-ownership\n}\n', '  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0x76b6c-0x76b78\n         (unsigned long long)gen);\n}\n')
_exact('PX-32-fail-assert', '  if (![NSThread isMainThread]) {\n    PipLog("PiP interaction failure must run on main");  // [S] 0xad67a\n    return;\n  }\n', '  PIP_ASSERT_MAIN("-[DroraPipController failInteractionMonitorForGeneration:]", 3109,\n                  @"PiP interaction failure must run on main");  // [pipx25-batch25] [S] 0x7960c-0x79680\n')
_exact('PX-33-ready-everReady-gate', '  if (_interactionVisible.load() == 0) return NO;  // [E] +0x104\n', '  if (_interactionEverReady.load(std::memory_order_acquire) == 0) return NO;  // [pipx25-batch25] [S] 0x79194 ldaprb +0x105（旧稿读 +0x104）\n')
_exact('PX-34-scheduleProbe-dragging-gate', '    if (_interactionCancelled.load() != 0) return;               // [E] +0x168\n', '    if (_interactionDragging.load() != 0) return;                      // [pipx25-batch25] [S] 0x76e8c ldrb +0x168（旧稿读 +0x114）\n')
_exact('PX-35-performProbe-dragging-gate', '    if (_interactionCancelled.load() != 0) { _interactionOwnershipProbePending = 0; return; }  // [E] +0x168\n', '    if (_interactionDragging.load() != 0) { _interactionOwnershipProbePending = 0; return; }  // [pipx25-batch25] [S] 0x7729c ldrb +0x168（旧稿读 +0x114）\n')
_exact('PX-36-performProbe-gate-fail-clears-sample', '      _interactionOwnershipProbePending = 0;                                         // [E] 样本新鲜\n    }\n', '      _interactionOwnershipProbePending = 0;                                         // [E] 样本新鲜\n    }\n    else {\n      // [pipx25-batch25] [S] 0x776d8-0x776f4：查询后门族失败（世代变/未提交/面无效/不含点）→ 清样本四槽\n      // 与 +0xa10 在飞位。旧稿此路无操作——在飞位滞留 1，后续 scheduleInteractionOwnershipProbe\n      // 在「+0xa10 在飞即返回」处永久早退（官方无此路径：stopInteractionMonitor 亦不清 +0xa10）。\n      _interactionOwnershipSampleValid = 0;\n      _interactionOwnershipSampleWindowId = 0;\n      _interactionOwnershipSampleUnderlyingWindowId = 0;\n      _interactionOwnershipSampleTransparentOverlayWindowId = 0;\n      _interactionOwnershipSampleTimeNs = 0;\n      _interactionOwnershipProbePending = 0;\n    }\n')
_exact('PX-37-probe-reprobe-ownership-queue', '                   _interactionOwnershipQueue != nullptr ? _interactionOwnershipQueue  // [I] 官方 +0xf0 专属队列；本仓沿用\n                                       : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n', '                   _pipInputOwnershipQueue, ^{  // [pipx25-batch25] [S] 0x77548 ldr x22,[x20,#0xf0]（所有权串行队列；旧稿惰性队列+全局兜底）\n')
_exact('PX-38-snapshot-lambda-quartz-flip', '    if (out.count > 31) return;  // 官方 0x8fc20 cmp #0x1f 门（>=32 等价）\n    out.bounds[out.count++] = (CGRect)[scr visibleFrame];\n', '    if (out.count > 31) return;  // 官方 0x8fc20 cmp #0x1f 门（>=32 等价）\n    // [pipx25-batch25] [S] 官方 λ 0x8fc28-0x8fcdc：屏帧翻到 Quartz（CGEvent 坐标）系后入表——\n    // num=[scr deviceDescription][@"NSScreenNumber"]（空→弃）；db=CGDisplayBounds(num)；\n    // fr=scr.frame、vf=scr.visibleFrame；x=db.x+vf.x-fr.x、y=db.y+fr.y+fr.h-(vf.y+vf.h)；\n    // Null/Empty→弃。消费方=拖拽增量夹边（被夹矩形是 Quartz 系已发布面）。旧稿裸存 AppKit 系\n    // visibleFrame，与 Quartz 系矩形混夹=y 镜像错位（旧注「值面分歧登记」项）。\n    id sidObj = [[scr deviceDescription] objectForKeyedSubscript:(id)CFSTR("NSScreenNumber")];\n    if (sidObj == nil) return;  // [S] 0x8fc5c\n    CGRect db = CGDisplayBounds((CGDirectDisplayID)[(NSNumber *)sidObj unsignedIntValue]);  // [S] 0x8fc60-0x8fc68\n    NSRect fr = [scr frame];        // [S] 0x8fc74-0x8fc84\n    NSRect vf = [scr visibleFrame];  // [S] 0x8fc88-0x8fc94\n    CGRect r = CGRectMake(db.origin.x + vf.origin.x - fr.origin.x,            // [S] 0x8fc98-0x8fc9c\n                          db.origin.y + fr.origin.y + fr.size.height -\n                              (vf.origin.y + vf.size.height),                // [S] 0x8fca0-0x8fcaf\n                          vf.size.width, vf.size.height);\n    if (CGRectIsNull(r) || CGRectIsEmpty(r)) return;  // [S] 0x8fcb8-0x8fcd4\n    out.bounds[out.count++] = r;\n')
_exact('PX-30a-nsevent-drag-decl-retire', '- (void)beginPanelDragWithEvent:(NSEvent *)downEvent;\n', '')
_exact('PX-30b-panelDragActive-member-retire', '  std::atomic<uint8_t> _panelDragActive;          // [S] isPanelDragActive\n', '')
_exact('PX-30c-panelDragActive-init-retire', '    _panelDragActive.store(0);                              // [S] +0x168\n', '')
_exact('PX-31a-publishedCount-member-retire', '  uint64_t _publishedInteractionCount;            // [E] +0x578：commit 条件自增\n', '')
_exact('PX-31b-publishedCount-init-retire', '    _publishedInteractionCount = 0;                         // [S] +0x578\n', '')
_exact('PX-39a-geometry-global-member-retire', 'static std::atomic<uint8_t> g_pipGeometryUpdateActive{0};    // [E] begin/finish 几何标记对\n', '')
_exact('PX-39b-dispatchPending-member-retire', '  uint8_t _interactionDispatchPending;            // [S] _interactionDispatchPending\n', '')
_exact('PX-39c-dispatchPending-init-retire', '    _interactionDispatchPending = 0;                        // [S] +0xb40\n', '')
_exact('PX-41-releaseHandoffValid-member-retire', '  uint8_t _interactionReleaseHandoffValid;        // [S] _interactionReleaseHandoff 族 7 项\n', '')
_exact('PX-42-dist-note-fwd-decl-retire', 'static void PipPostDistributedOwnershipNote(DroraPipController *ctl, uint32_t pwid, CGRect b);\n', '')
_exact('PX-43a-syncGeometry-b40-gate', '    if (_interactionDragging.load() != 0 || _interactionDispatchPending == 1) {\n', '    if (_interactionDragging.load() != 0 || _pendingDragApply.load() != 0) {  // [pipx25-batch25] [S] 0x7f248 ldrb +0xb40（旧稿读 _interactionDispatchPending=+0xb40 的第二承载，退役）\n')
_exact('PX-43b-groupHidden-b40-clear', '      _interactionDispatchPending = 0;                      // [S] 0x7529c strb +0xb40\n', '      _pendingDragApply.store(0);                             // [pipx25-batch25] [S] 0x7529c strb +0xb40（同上）\n')
_exact('PX-44-release-capture-sample-queue', '  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n    @autoreleasepool {  // [S/F4-b21] 官方块 invoke 0x7ff24=PoolPush→PoolPop 空池壳\n', '  dispatch_async(_sampleQueue, ^{  // [pipx25-batch25] [S] 0x7fe2c ldr x22,[x22,#0xd8]（pip-frames 串行队列；旧稿 [I] 取全局 utility）\n    @autoreleasepool {  // [S/F4-b21] 官方块 invoke 0x7ff24=PoolPush→PoolPop 空池壳\n')
_exact('PX-45-includes', '#include <unistd.h>\n', '#include <unistd.h>\n#include <errno.h>    // [pipx25-batch25] kill/errno（排空截止块 0x7ca30-0x7ca44）\n#include <signal.h>  // [pipx25-batch25] 同上\n#include <cstring>   // [pipx25-batch25] memcpy（finish… 0x78ca8）\n')
_exact('PX-50-handler-down-hit-test', '    // down 命中面板 → 提升为 lead（官方 0x79b1x 族传 visibilityEpoch [E]——\n    // PipSchedulePromotePanel(ctl, epoch)，第二参非 BOOL）\n    if (_panel != nil) {\n      NSRect f = [_panel frame];\n      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&\n          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height) {\n        {\n          // [S] 官方 down 命中置 _interactionDragging=1（+0x168）+ 手势起点/面板尺寸\n          std::lock_guard<std::mutex> g(_interactionMutex);\n          _interactionDragging.store(1);\n          _interactionGestureStartPoint = loc;\n          _interactionGesturePanelSize = CGSizeMake(f.size.width, f.size.height);\n          _interactionGestureGrabOffset =\n              CGPointMake(loc.x - f.origin.x, loc.y - f.origin.y);\n        }\n        PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());\n      }\n    }\n', '    // down 命中面板 → 置拖拽位并提升为 lead。[pipx25-batch25] [S] 命中判据=官方 accepted-down 路\n    // 径：contains 门（0x79d98-0x79e3c：+0x114==0 ∧ +0x600==1 ∧ 已发布面含点）→ +0x104 提交位\n    // （0x7a550）→ +0x168=contains（0x7a55c-0x7a56c）→ 手势记录 +0x578/+0x5a0/+0x5b0\n    // （0x7a608-0x7a6d8）→ PipSchedulePromotePanel(ctl, ldapr(+0x108))（0x7a6e4）。已发布面是\n    // Quartz 系（commit 取 CGWindowList bounds / finish 取 CopyPanelBoundsInQuartzCoordinates），\n    // 与 CGEventGetLocation 同系。旧稿拿 [_panel frame]（AppKit 系，y 轴相反）直接比 CG 点=\n    // y 镜像错位命中区，且未提交时也置位；关闭热区命中也会落到这里。官方 matched 位（合成\n    // 握手）与 +0x580/+0x584/+0x588/+0x590/+0x598 手势源记录属握手重写项，本处不承载。\n    if (!hotZone) {  // [S] 热区路径 0x7a2ac 直接返回（不置 +0x168、不提升）\n      bool onPanel = false;\n      uint64_t gestureEpoch = 0;\n      {\n        std::lock_guard<std::mutex> g(_interactionMutex);\n        onPanel = _interactionVisible.load() != 0 && _interactionCancelled.load() == 0 &&\n                  _interactionPanelBoundsValid.load() == 1 &&\n                  CGRectContainsPoint(_interactionPanelBounds, loc);\n        _interactionDragging.store(onPanel ? 1 : 0);\n        if (onPanel) {\n          gestureEpoch = _interactionVisibilityEpoch.load(std::memory_order_acquire);\n          _interactionGestureVisibilityEpoch = gestureEpoch;           // [S] 0x7a60c-0x7a610 +0x578\n          _interactionGestureStartPoint = loc;\n          _interactionGesturePanelSize = CGSizeMake(_interactionPanelBounds.size.width,\n                                                    _interactionPanelBounds.size.height);\n          _interactionGestureGrabOffset =\n              CGPointMake(loc.x - _interactionPanelBounds.origin.x,\n                          loc.y - _interactionPanelBounds.origin.y);   // [S] 0x7a69c-0x7a6b0\n        }\n      }\n      if (onPanel) PipSchedulePromotePanel(self, gestureEpoch);\n    }\n')
_exact('PX-55-handler-tap-disabled-drain-bookkeeping', '      {\n        // [S] 官方 -1/-2 分支：_interactionDraining=1（+0x169）+ drain 起始时戳 +\n        // 排空检查挂起位（0x798 族写点 [I]——消费方为排空截止调度）\n        std::lock_guard<std::mutex> g(_interactionMutex);\n        _interactionDraining.store(1);\n        if (_interactionDrainStartedTimeNs == 0)\n          _interactionDrainStartedTimeNs = PipSteadyNs();\n        _interactionDrainCheckPending = 1;\n      }\n      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];\n', '      bool tapWasDragging = false;\n      {\n        // [pipx25-batch25] [S] -1 分支 0x7971c-0x7974c / -2 分支 0x79750-0x7979c：锁内 dragging=+0x168、\n        // +0x169=dragging；dragging==1 时（+0xb18==0 才写 now）+0xb20=now。官方此处不写 +0xb28\n        //（挂起位只归 scheduleInteractionDrainDeadline… 管理——旧稿在此预置 1，会让按官方重写的\n        // 排空截止函数恒走「已挂起即返回」）；且仅 dragging 时才调排空截止（0x79954 cbz w24）。\n        std::lock_guard<std::mutex> g(_interactionMutex);\n        tapWasDragging = _interactionDragging.load() == 1;\n        _interactionDraining.store(tapWasDragging ? 1 : 0);\n        if (tapWasDragging) {\n          if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = PipSteadyNs();\n          _interactionDrainLastEventTimeNs = PipSteadyNs();\n        }\n      }\n      if (tapWasDragging)\n        [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];\n')
_exact('PX-56-handler-generic-bookkeeping-no-drain-stamps', '  {\n    // [批次 a2-pip-batch10] 官方 ivar 簿记（[S] _interactionLastPoint/_interactionDrain*）\n    std::lock_guard<std::mutex> g(_interactionMutex);\n    _interactionLastPoint = loc;\n    int64_t nowNs = PipSteadyNs();\n    if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = nowNs;\n    _interactionDrainLastEventTimeNs = nowNs;\n  }\n', '  CGPoint prev = CGPointZero;  // [pipx25-batch25] [S] 官方 +0x5c0/+0x5c8「上一事件位置」：拖拽增量取位置差\n  {\n    // [批次 a2-pip-batch10] 官方 ivar 簿记（[S] _interactionLastPoint/_interactionDrain*）\n    std::lock_guard<std::mutex> g(_interactionMutex);\n    prev = _interactionLastPoint;\n    _interactionLastPoint = loc;\n    // [pipx25-batch25] [S] +0xb18/+0xb20 自本批起只归排空状态机写（0x7ccc8/0x7ccd8、0x7a084-0x7a088、\n    // 0x7cba0-0x7cba8）——旧稿逐事件写 +0xb18/+0xb20，会使排空时长（now-+0xb18）恒超 30s 上限。\n  }\n')
_exact('PX-57-handler-up-drain-finalize', '  if (type == (int)kCGEventLeftMouseUp) {\n    // [S] 官方 up 分支（0x79 释放交接族）：dragging 清 0 + drain 时戳推进\n    std::lock_guard<std::mutex> g(_interactionMutex);\n    _interactionDragging.store(0);\n    _interactionDrainLastEventTimeNs = PipSteadyNs();\n    return event;\n  }\n', '  if (type == (int)kCGEventLeftMouseUp) {\n    bool finalizeDrain = false;\n    CFRunLoopRef upRunLoop = nullptr;\n    {\n      std::lock_guard<std::mutex> g(_interactionMutex);\n      finalizeDrain = _interactionDraining.load() == 1 && _interactionDragging.load() == 1;\n      if (finalizeDrain) {\n        // [pipx25-batch25] [S] 0x79ba4-0x79c48（up 到达时处于排空中）：清手势记录（+0x168/+0x169、\n        // +0x578、+0x580、+0x584、+0x588、+0x590..0x59f、+0x5a0、+0x5b0）、+0xb18..0xb27、拖拽增量\n        // （+0xb30..0xb3f/+0xb40）→ +0x100=0 → +0xf8+=1 → CFRetain(+0x160) → 解锁 →\n        // CFRunLoopWakeUp。否则仅清拖拽位。旧稿 up 恒清拖拽位——排空期一旦松键，截止块三门即\n        // 失配，tap 泵循环永不退出。\n        _interactionDragging.store(0);\n        _interactionDraining.store(0);\n        _interactionGestureVisibilityEpoch = 0;\n        _interactionGestureUnderlyingWindowId = 0;\n        _interactionGestureTrustedLocalSynthetic = 0;\n        _interactionGestureSourcePid = 0;\n        _interactionGestureSourceUserData = 0;\n        _interactionGestureGrabOffset = CGPointZero;\n        _interactionGesturePanelSize = CGSizeZero;\n        _interactionDrainStartedTimeNs = 0;\n        _interactionDrainLastEventTimeNs = 0;\n        _pendingInteractionDeltaX = 0.0;\n        _pendingInteractionDeltaY = 0.0;\n        _pendingDragApply.store(0);\n        _interactionState.store(0, std::memory_order_release);\n        _interactionGeneration.fetch_add(1);\n        upRunLoop = _interactionRunLoop;\n        if (upRunLoop != nullptr) CFRetain(upRunLoop);\n      } else {\n        _interactionDragging.store(0);\n      }\n    }\n    if (finalizeDrain && upRunLoop != nullptr) {\n      CFRunLoopWakeUp(upRunLoop);\n      CFRelease(upRunLoop);\n    }\n    return event;\n  }\n')
_exact('PX-58-handler-hot-zone-quartz', '    bool hotZone = false;\n    if (_panel != nil && _closeButton != nil) {\n      NSRect hz = [_closeButton convertRect:[_closeButton bounds] toView:nil];\n      hz = [_panel convertRectToScreen:hz];  // 窗口坐标 → 全局（CGEventGetLocation 同系）\n      if (loc.x >= hz.origin.x && loc.x <= hz.origin.x + hz.size.width &&\n          loc.y >= hz.origin.y && loc.y <= hz.origin.y + hz.size.height)\n        hotZone = true;\n    }\n', '    // [pipx25-batch25] [S] 关闭热区=官方 0x79cf8-0x7a2ac：已提交（+0x104）∧ +0x600==1 ∧ 已发布面含点时，\n    // 距已发布面右上角（Quartz 系）各 ≤28pt：maxX-x<=28 ∧ y-minY<=28（fccmp 链）。旧稿拿关闭键\n    // 视图经 convertRectToScreen 得到的 AppKit 系矩形直接比 CG 点（y 轴相反——热区被镜像到\n    // 面板右下角，真点关闭键不命中）。\n    bool hotZone = false;\n    {\n      std::lock_guard<std::mutex> g(_interactionMutex);\n      const CGRect pb = _interactionPanelBounds;\n      if (_interactionVisible.load() != 0 && _interactionPanelBoundsValid.load() == 1 &&\n          CGRectContainsPoint(pb, loc)) {\n        const double fromRight = pb.origin.x + pb.size.width - loc.x;  // [S] 0x79d34-0x79d44\n        const double fromTop = loc.y - pb.origin.y;                    // [S] 0x79d48-0x79d4c\n        hotZone = fromRight <= 28.0 && fromTop <= 28.0;                 // [S] 0x79d50-0x79d5c\n      }\n    }\n')
_exact('PX-59-handler-dragged-delta-from-location', '    int64_t dx = CGEventGetIntegerValueField(event, kCGMouseEventDeltaX);  // [E] 字段族\n    int64_t dy = CGEventGetIntegerValueField(event, kCGMouseEventDeltaY);\n    uint64_t epoch = _interactionVisibilityEpoch.load();\n    [self enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:epoch];\n', '    uint64_t gestureEpoch = 0;\n    bool gestureLive = false;\n    {\n      std::lock_guard<std::mutex> g(_interactionMutex);\n      if (_interactionDraining.load() != 0) _interactionDrainLastEventTimeNs = PipSteadyNs();  // [S] 0x7a078-0x7a088\n      gestureEpoch = _interactionGestureVisibilityEpoch;\n      gestureLive = gestureEpoch == _interactionVisibilityEpoch.load(std::memory_order_acquire);  // [S] 0x7a08c-0x7a09c\n    }\n    // [pipx25-batch25] [S] 0x7a0b4-0x7a0c4：增量=位置差 dx=loc.x−last.x、dy=last.y−loc.y（y 上移为正，\n    // 与 applyQueued 的 base.y−dy 配套），随后 last←loc（0x7a1bc-0x7a1c0）；世代失配即零增量（0x7a094）。\n    // 旧稿取 kCGMouseEventDeltaX/Y 字段——该字段的符号约定没有 [S]/[E] 依据。\n    const double dx = gestureLive ? loc.x - prev.x : 0.0;\n    const double dy = gestureLive ? prev.y - loc.y : 0.0;\n    [self enqueueInteractionDeltaX:dx deltaY:dy visibilityEpoch:gestureEpoch];  // [S] x2=x21=[0x578]\n')
_exact('PX-62-handler-leads-stack-no-nested-stack-lock', '      { std::lock_guard<std::mutex> g(g_pipMutex); leadsLive = [self leadsStackAtPointUnlocked:loc]; }\n', '      leadsLive = [self leadsStackAtPointUnlocked:loc];  // [pipx25-batch25] [S] 0x7a42c-0x7a438：被调方自取栈锁（0x7582c）；旧稿调用方先持 g_pipMutex 再调——\n      // std::mutex 非递归，tap 线程在栈锁上自锁并一直持有它：monitor 存活期间任何一次落在面板外的\n      // 左键 down（本 REJECTED 分支）都会挂死 tap 线程，之后主线程任何取栈锁的调用一并挂死\n')
_exact('PX-60-test-panel-acceptingFrames', '  _generation = 1;  // [E] 0x817ac stlr 1\n  _running = YES;   // [E] 0x817c8 setRunning:\n', '  _generation = 1;  // [S] 0x817ac-0x817b4 stlr 1\n  _acceptingFrames.store(1, std::memory_order_release);  // [pipx25-batch25] [S] 0x817b8-0x817bc stlrb 1→+0x18（旧稿缺：acceptsGeneration: 改读 +0x18 后测试面板路径会恒判世代失效）\n  _running = YES;   // [S] 0x817c8 setRunning:\n')
_exact('PX-61-test-panel-assert', '  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert；日志代中止\n    PipLog("PiP interaction test panel must start on main");  // [S] 0xae2d7/0xb60d8\n    return NO;\n  }\n', '  PIP_ASSERT_MAIN("-[DroraPipController startInteractionTestPanelWidth:height:]", 5242,\n                  @"PiP interaction test panel must start on main");  // [pipx25-batch25] [S] 0x818dc-0x81944\n')
_exact('PX-51-enqueueDelta-aba-recheck', '  _interactionMutex.lock();\n  if (!_interactionVisible.load() ||\n      _interactionVisibilityEpoch.load() != epoch) {  // [E] 世代/可见性时效门\n', '  const uint64_t genSnapshot = _interactionGeneration.load(std::memory_order_acquire);  // [pipx25-batch25] [S] 0x7b42c-0x7b430 锁前 ldapr(+0xf8)\n  _interactionMutex.lock();\n  if (_interactionGeneration.load(std::memory_order_acquire) != genSnapshot ||  // [pipx25-batch25] [S] 0x7b43c-0x7b440 锁内复核（世代期间被改即弃）\n      !_interactionVisible.load() ||\n      _interactionVisibilityEpoch.load() != epoch) {  // [S] 0x7b448-0x7b454\n')
_exact('PX-52-enqueueDelta-block-captures-snapshot', '    uint64_t gen = _interactionGeneration.load();\n', '    uint64_t gen = genSnapshot;  // [pipx25-batch25] [S] 0x7b4e8 块捕获 x21=锁前 ldapr 值\n')
_exact('PX-54a-global-clamp-fwd-decl-retire', 'static NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame);\n', '')
_exact('PX-54b-global-clamp-def-retire', '// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）\nstatic NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {\n  for (NSScreen *scr in [NSScreen screens]) {\n    NSRect v = [scr visibleFrame];\n    if (NSMidX(frame) >= v.origin.x && NSMidX(frame) <= v.origin.x + v.size.width &&\n        NSMidY(frame) >= v.origin.y && NSMidY(frame) <= v.origin.y + v.size.height)\n      return frame;  // 中心点所在屏不动\n  }\n  NSScreen *best = nil;\n  CGFloat bestDist = MAXFLOAT;\n  for (NSScreen *scr in [NSScreen screens]) {\n    NSRect v = [scr visibleFrame];\n    CGFloat dist = hypot(NSMidX(frame) - NSMidX(v), NSMidY(frame) - NSMidY(v));\n    if (dist < bestDist) {\n      bestDist = dist;\n      best = scr;\n    }\n  }\n  if (best == nil) return frame;\n  NSRect v = [best visibleFrame];\n  frame.origin.x = MAX(v.origin.x + 8, MIN(frame.origin.x, v.origin.x + v.size.width - frame.size.width - 8));\n  frame.origin.y = MAX(v.origin.y + 8, MIN(frame.origin.y, v.origin.y + v.size.height - frame.size.height - 8));\n  return frame;\n}\n', '')
_exact('PX-53a-lazy-queue-member-retire', '  dispatch_queue_t _interactionOwnershipQueue;                   // [E] +0xf0：probe 250ms 重探与 tap 泵队列\n', '')
_exact('PX-53b-lazy-queue-init-retire', '    _interactionOwnershipQueue = nullptr;                   // [S] +0xf0（下方 init 尾重建）\n', '')
_exact('PX-53c-lazy-queue-create-retire', '    _interactionQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-input", nullptr);  // +0xe8\n    _interactionOwnershipQueue =\n        dispatch_queue_create("dev.zcode.cua-helper.pip-input-ownership", nullptr);   // +0xf0\n', '    _interactionQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-input", nullptr);  // +0xe8\n    _pipInputOwnershipQueue =\n        dispatch_queue_create("dev.zcode.cua-helper.pip-input-ownership", nullptr);   // [pipx25-batch25] +0xf0\n')


# ---------------------------------------------------------------- 引擎
class AnchorError(Exception):
    pass


def _locate(src, op):
    kind, name, a, b, new, sha1 = op
    if kind == "exact":
        n = src.count(a)
        if n != 1:
            raise AnchorError("%s: 锚命中 %d 次（需 1）" % (name, n))
        return a
    n = src.count(a)
    if n != 1:
        raise AnchorError("%s: 起锚命中 %d 次（需 1）" % (name, n))
    i = src.index(a) + 1          # 起锚含前导换行（强制行首对齐）；替换区间自换行之后起
    j = src.find(b, i + len(a))
    if j < 0:
        raise AnchorError("%s: 止锚缺失（起锚之后未找到）" % name)
    old = src[i:j + len(b)]
    if sha1 and hashlib.sha1(old.encode("utf-8")).hexdigest() != sha1:
        raise AnchorError("%s: 旧区段 sha1 不符（基线已变，需按证据重对位）" % name)
    return old


def _strip_comments(src):
    """粗略去注释（逐行 // 到行尾 + 跨行 /* */），供退役标识残留检查用"""
    out = []
    in_block = False
    for line in src.split("\n"):
        if in_block:
            e = line.find("*/")
            if e < 0:
                continue
            line = line[e + 2:]
            in_block = False
        res = []
        i = 0
        n = len(line)
        while i < n:
            if line.startswith("/*", i):
                e = line.find("*/", i + 2)
                if e < 0:
                    in_block = True
                    i = n
                else:
                    i = e + 2
            elif line.startswith("//", i):
                break
            elif line[i] in "\"'":
                q = line[i]
                j = i + 1
                while j < n and line[j] != q:
                    j += 2 if line[j] == "\\" else 1
                res.append(line[i:j + 1])
                i = j + 1
            else:
                res.append(line[i])
                i += 1
        out.append("".join(res))
    return "\n".join(out)


def _apply(src, op):
    kind, name, a, b, new, sha1 = op
    old = _locate(src, op)
    return src.replace(old, new, 1)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    print_hashes = "--print-hashes" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipx25-batch25.py <generate-mac-rebuilt.py> [--check|--print-hashes]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print("[pipx25-batch25] 已应用（%s 在位）" % SENTINEL_MARKER)
        return 0 if (check or print_hashes) else 3
    if print_hashes:
        for op in OPS:
            if op[0] == "span":
                old = _locate(src, op[:5] + (None,))
                print('    %s  %s' % (hashlib.sha1(old.encode("utf-8")).hexdigest(), op[1]))
        return 0
    bad = []
    for op in OPS:
        try:
            _locate(src, op)
        except AnchorError as e:
            bad.append(str(e))
    if bad:
        print("[pipx25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    # —— 应用后置条件门：在内存副本上模拟整批应用，校验关键定义在位 / 退役标识已清零 ——
    sim = src
    for op in OPS:
        sim = _apply(sim, op)
    post_bad = []
    for label, text in POST_PRESENT:
        if text not in sim:
            post_bad.append("应用后缺失：%s" % label)
    code_only = _strip_comments(sim)  # 残留检查只看代码（注释里的历史说明允许提及退役名）
    for label, text in POST_ABSENT:
        hit = re.search(text[3:], code_only) if text.startswith("re:") else (text in code_only)
        if hit:
            post_bad.append("应用后残留：%s" % label)
    if post_bad:
        print("[pipx25-batch25] 应用后置条件失败：\n  " + "\n  ".join(post_bad))
        return 2
    if check:
        names = {}
        for op in OPS:
            names[op[1]] = names.get(op[1], 0) + 1
        dup = [k for k, v in names.items() if v > 1]
        if dup:
            print("[pipx25-batch25] op 名重复：" + ", ".join(dup))
            return 2
        n_exact = sum(1 for op in OPS if op[0] == "exact")
        n_span = len(OPS) - n_exact
        print("[pipx25-batch25] --check 通过（%d op = %d exact + %d span 锚全部命中、span sha1 相符；"
              "模拟应用后置条件 %d 项通过，未写入）"
              % (len(OPS), n_exact, n_span, len(POST_PRESENT) + len(POST_ABSENT)))
        return 0
    for op in OPS:
        print("[pipx25-batch25] 应用 " + op[1])
    if not sim.endswith("\n"):
        sim += "\n"
    sim += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(sim)
    print("[pipx25-batch25] 应用完成：%d op → %s" % (len(OPS), path))
    return 0


# ---------------------------------------------------------------- 应用后置条件（模拟应用后校验）
POST_PRESENT = [
    ("stopInteractionMonitor 作废端口", "CFMachPortInvalidate(tap);"),
    ("stopInteractionMonitor 唤醒泵循环", "CFRunLoopStop(runLoop);"),
    ("排空截止块收口", "PiP retiring interaction tap reached source-aware drain deadline\");"),
    ("就绪截止 everReady 门", "if (self->_interactionEverReady.load(std::memory_order_acquire) != 0)"),
    ("acceptsGeneration +0x18 门", "return _acceptingFrames.load(std::memory_order_acquire) != 0 && _generation == gen;"),
    ("isInteractionReady +0x105 门", "if (_interactionEverReady.load(std::memory_order_acquire) == 0) return NO;"),
    ("tap 块投 +0xe8", "dispatch_async(_interactionQueue, ^{"),
    ("重探投 +0xf0", "_pipInputOwnershipQueue, ^{"),
    ("采集资源释放投 +0xd8", "dispatch_async(_sampleQueue, ^{"),
    ("finish 用 Quartz 换算件", "ok = CopyPanelBoundsInQuartzCoordinates(panel, &rect) &&"),
    ("applyQueued 重发布面", "PipStackSetPublishedBounds(self, published, ok);"),
    ("isPanelDragActive 读 +0x168", "return _interactionDragging.load() != 0;\n}"),
    ("PIP_ASSERT_MAIN 宏在位", "#define PIP_ASSERT_MAIN(fnUtf8, line, desc)"),
    ("RegisterPip", "void RegisterPip(Napi::Object exports) {"),
    ("pip_is_interaction_ready", "extern \"C\" bool pip_is_interaction_ready(void) {"),
    ("pip_prepare_synthetic_pointer_down", "extern \"C\" bool pip_prepare_synthetic_pointer_down(double x, double y) {"),
    ("refreshInteractionGeometryCancelGesture 定义", "- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag {\n  PIP_ASSERT_MAIN("),
]
POST_ABSENT = [
    ("PipPostDistributedOwnershipNote", "PipPostDistributedOwnershipNote"),
    ("NSDistributedNotificationCenter", "NSDistributedNotificationCenter"),
    ("beginPanelDragWithEvent", "beginPanelDragWithEvent"),
    ("_panelDragActive", "_panelDragActive"),
    ("_publishedInteractionCount", "_publishedInteractionCount"),
    ("_interactionDispatchPending", "_interactionDispatchPending"),
    ("_interactionOwnershipQueue", "_interactionOwnershipQueue"),
    ("g_pipGeometryUpdateActive", "g_pipGeometryUpdateActive"),
    ("ClampPipBoundsToVisibleScreensGlobal", "ClampPipBoundsToVisibleScreensGlobal"),
    ("_interactionReleaseHandoffValid", "_interactionReleaseHandoffValid"),
    ("pip-monitor 队列名", "dev.zcode.cua-helper.pip-monitor"),
    ("旧 applyQueued 尾（含调用内短泵的那段）", "re:PipStackSetPublishedBounds\\(self, f, false\\);"),
    ("失败路径写 +0x60", "re:_lastFrameActivityNs\\.store\\(nowNs\\)"),
]


if __name__ == "__main__":
    sys.exit(main())

