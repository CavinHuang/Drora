#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipgesture25 PiP 手势处理器整函数还原 + 主动 tap + stop latch 单调计数（批次 25，2026-11-25）
——pipgesture25-batch25.py

用户裁定（2026-11-25）：「一，按你的推荐来」——推荐=按官方整函数还原，含主动 tap。依据：官方 tap 只吞
① 本进程发出且 userData>0 的合成事件（PiP 握手）② 真实用户落在已提交面板上的 down 及其 dragged/up
③ 关闭热区上的真实 down，其余透传；我方旧稿是 ListenOnly，没有 tap 层的 matched 判定与手势源记录。
勘正（2026-11-25）：推荐当时写的理由「ListenOnly 恒透传 = 用户拖面板时点穿到底层窗口」与实测不符——事件落在
面板窗口自身，不会跨窗；修前产物 c3e96a8e 在 tap 三例上本就与官方同值。本补丁的价值是结构保真（matched、
手势源记录、失活排空、双击、交接发布等此前缺失的分支），不是修一个可见缺陷；见 pipgesture25-batch25.md §三。

## [S] 官方 -[ZcPipController handleInteractionEventType:event:]@0x796c4（1133 条，+0x796c4-0x7a70c）
  -1 用户输入致 tap 失活（0x79708）：stlrb +0x104=0 → ldaddal 1 → +0x108 → 锁内 +0x169=+0x168；
      拖拽中（+0xb18==0 才写 now）+0xb20=now，否则 +0x578=0 → 清 +0x5e0/+0x600、样本四槽、预约、
      +0xac0、+0xb30..+0xb40 → 解锁 → PipStackSetPublishedBounds(零,false) → tap 重启用+IsEnabled；
      拖拽中且已启用 → scheduleInteractionDrainDeadline…，否则清手势记录、+0x100=0 → 主队列块
      0x7a878（在栈且 running → stop + PipStackRemove）→ 透传。
  -2 超时致 tap 失活（0x79750）：锁内 +0x169=+0x168、取世代；拖拽中再 stlrb +0x104=0、ldaddal +0x108、
      记 +0xb18/+0xb20，否则 +0x578=0 → 清样本/预约/+0xac0/增量 → tap 为空或重启用后仍 IsEnabled=false
      → +0x100=0、+0x104=0、主队列 failInteractionMonitorForGeneration:；非拖拽 → 透传；拖拽中 → 排空
      截止 + 主队列块 0x7a9c8（同 0x7a878）。
   5  moved（0x79b80）：scheduleInteractionOwnershipProbeAtPoint:generation: → 透传。
   6  dragged（0x79c4c）：+0x168==1 ∧ +0x588==源pid(32 位) ∧ +0x590==userData；(+0x584 ∧ 自身源∧
      userData>0)==1 时还须 +0x598==userData，+0x584 置位而非自身 → 退出（返回 自身?NULL:事件）；
      +0x169==1 → +0xb20=now；手势世代==+0x108 ∧ +0x104 才 dx=loc.x−+0x5c0、dy=+0x5c8−loc.y；
      +0x5c0/+0x5c8←loc → 解锁 → enqueueInteractionDeltaX:deltaY:visibilityEpoch: → NULL。
   2  up（0x797d0 / 0x79fcc）：匹配同 dragged → 世代与可见一致：残余增量、交接底层窗=+0x580、
      面板尺寸>0 → 交接面=Clamp(loc−抓取偏移, 面板尺寸, +0x608 族, +0xa08)，否则零；
      clickState==2 ∧ +0x584==0 ∧ (loc−+0x5d0)²≤16 → 双击；清手势记录（+0x168/+0x169 strh、+0x16a、
      +0x578..+0x59f、+0x5a0、+0x5b0、+0x5d0、+0xb18..+0xb1f）→ 解锁 → 入队残余增量 → 双击 →
      activateTargetForDoubleClick；0x7a190 tbz w22(+0x169),#0 → +2852：**不在排空中**才走 +2852（交接面非
      Null/Empty 则 publishInteractionReleaseOwnershipAtPoint:handoffBounds:underlyingWindowId:generation:
      visibilityEpoch: → 主队列 refreshInteractionOwnershipSampleAfterDrag → NULL，状态与世代都不动）；
      排空中 → 落空 0x7a194：+0x100=0、+++0xf8 → NULL。第一版把两支读反（一次手势后监控退役、第二次拖拽
      不跟随），2026-11-25 tap-foreign 用例与 probe-pipdrag 抓到后勘正。
   1  down（0x79b98 / 0x79cd4）：排空中 ∧ 拖拽中 → 清手势记录、+0x100=0、++世代、清增量 →
      CFRunLoopWakeUp(+0x160) → 透传；源 pid==getpid → 跳过热区；否则已提交 ∧ 含点 ∧ 距右上各 ≤28 →
      PipLog 热区 + 主队列 PipDismissPanel + CFRunLoopStop(+0x160) → NULL；
      取事件窗(91)/源 pid(41)/userData(42)、面板窗 +0x110、自身源∧userData>0 → +0x104==0 ∨ 面板窗==0
      → 返回（自身?NULL:事件）→ 锁内：排空中 → 同上返回；matched=自身 ∧ 预约有效 ∧ 令牌==userData ∧
      预约序号==+0xa20 ∧ 预约世代==世代 ∧ 预约可见世代==+0x108 ∧ now−预约时刻≤4s ∧ 预约点==loc ∧ 含点 ∧
      +0x100==2；作废预约；拖拽中 → 同上返回；样本判据/交接判据/leads 见方法头注；接受=自身 matched，或
      真实（sampleFront ∨ underWid==面板窗 ∨ 交接 ∨ leads），否则 REJECTED 两段诊断（参数位序见方法注）
      → 返回（自身?NULL:事件）；接受后 +0x104==0 → +0x168=0 透传；+0x168=含点∨matched，为 0 透传；
      +0x16a==0 → panel.screen?:mainScreen 快照 → memcpy 0x400 → +0x170、+0x570=计数、
      +0x16a=计数≠0；写 +0x578/+0x580/+0x584/+0x588/+0x590/+0x598/+0x5a0/+0x5b0/+0xac0/+0xb18..+0xb1f/
      +0x5c0/+0x5c8/+0x5d0/+0x5d8 → PipSchedulePromotePanel(+0x108) → NULL。
  REJECTED 文案参数位序（栈 [sp+0x00] 起）：loc、事件窗(topmost=)、面板窗(panel=)、+0xa48、样本年龄、
  样本距离、[sp+0xa8](sampledPanel=)、+0xa60、+0xa64、+0xac0(handoffValid=)、underWid==面板窗(direct=)、
  [sp+0xa8](cached=)、+0x114(geomUpd=)。
## [S] 其余
  PipInteractionEventCallback@0x76378：尾调 handleInteractionEventType:event:（返回值即回调返回值）。
  startInteractionMonitor 块 0x75fd0：CGEventTapCreate(Session, HeadInsert, options=0, mask=0x66, cb, ctl)
    —— 0x66 = down|up|moved|dragged。
  applyQueuedInteractionForGeneration:visibilityEpoch: 0x7b6b4：+0x16a≠0 取手势快照 +0x170/+0x570，
    否则提交快照 +0x608/+0xa08。
  stopInteractionMonitor 0x7cce8：非拖拽支清 +0x16a；0x7cd00 str q0 +0x590（含 +0x598）。
  scheduleInteractionDrainDeadline… 块 0x7cb70：清 +0x598。
  PipDismissPanel（热区块 0x7ab0c 内联体，断言行 1765）：键取 presentationWindowId（0→windowId）→
    登记 → stop latch +1（0x7acc8 ldaddal 1）→ stop → PipStackRemove → 日志（pid=expectedPid、wid=windowId）。
  stop latch 0xbc6c0：全二进制 14 处访问均为 64 位（ldaddal x / ldapr x），写入点全是 +1
    （0x87568、0x907dc、0x85310、0x87674、0x83388 …）；我方 uint8 且两处写「置 1」——第二次 stop 不改变
    值，捕获旧值的 VerifiedPipStartWorker 漏检。

修改（12 op）：
  PG25-1  ivar：+0x16a 手势屏快照位、+0x170 手势屏快照、+0x570 计数、+0x598 握手 userData
  PG25-2  stop latch → atomic<uint64_t>
  PG25-3  PipDismissPanel 官方形
  PG25-4  handleInteractionEventType:event: 整函数重写（含主队列 stop 块助手）
  PG25-5  PipInteractionEventCallback 返回回调结果
  PG25-6  tap 创建：options=0、掩码补 moved；方法头注与 ivar 注同步
  PG25-7  applyQueuedInteraction… 手势快照选择
  PG25-8  stopInteractionMonitor 清 +0x16a / +0x598
  PG25-9  排空截止块清 +0x598
  PG25-10 PipStop：stop latch +1（0x87568）
  PG25-11 0x907d0 站点：stop latch +1
  PG25-12 stop latch 注释勘正

用法：
  python3 pipgesture25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import re
import sys

SENTINEL_MARKER = "# [PIPGESTURE25-BATCH25-APPLIED]"

# ---------------------------------------------------------------- PG25-1
IVAR_DRAINING = "  std::atomic<uint8_t> _interactionDraining;      // [S] +0x169（tap 失活排空置 1）\n"
IVAR_DRAINING_NEW = IVAR_DRAINING + (
    "  uint8_t _interactionGestureHasScreenSnapshot;                  // [批次25 pipgesture25] [S] +0x16a：手势期屏快照有效位\n"
    "  std::array<CGRect, 32> _interactionGestureScreenBounds;        // [批次25 pipgesture25] [S] +0x170：手势期可视屏族快照（0x400B）\n"
    "  uint64_t _interactionGestureScreenCount;                       // [批次25 pipgesture25] [S] +0x570：手势期快照屏数\n"
)
IVAR_USERDATA = "  uint64_t _interactionGestureSourceUserData;     // [S] _interactionGestureSourceUserData\n"
IVAR_USERDATA_NEW = IVAR_USERDATA + (
    "  uint64_t _interactionGestureMatchUserData;      // [批次25 pipgesture25] [S] +0x598：匹配到的预约 userData（合成握手后续事件比对）\n"
)

# ---------------------------------------------------------------- PG25-3
DISMISS_COMMENT_PREFIX = '// [S] PipDismissPanel（0x0aec12 签名；断言 0xaec42；"closed by user" 0xaec67）：'
DISMISS_SIG = "static void PipDismissPanel(DroraPipController *ctl) {"
DISMISS_NEW = r'''// [批次25 pipgesture25] [S] 官方 PipDismissPanel（handleInteractionEventType: 热区块 0x7ab0c 内联体；
// 断言行 1765、签名串 "void PipDismissPanel(…)"、文件 "pip_window.mm"、文案 "PiP panel dismissal must
// run on main"）：键 = PipTargetKey(expectedPid, presentationWindowId（0 → windowId）, groupKey) → 锁内
// 查重登记 → stop latch +1（0xbc6c0，0x7acc8 ldaddal 1）→ [stop] → PipStackRemove →
// PipLog "PiP panel closed by user; target dismissed pid=%d wid=%u"（pid=expectedPid、wid=windowId）。
// 旧稿：键恒取 windowId、不动 stop latch、栈移除与登记挤在同一把锁内、日志先于 stop。
static void PipDismissPanel(DroraPipController *ctl) {
  if (![NSThread isMainThread]) {
    // 官方 NSAssert 面（本仓日志代中止后按官方断言返回后的走向继续执行）
    PipLog("PiP panel dismissal must run on main");
    PipLog("void PipDismissPanel(DroraPipController *__strong)");  // [S] 0xad592 签名串
  }
  const uint32_t keyWid = [ctl presentationWindowId] != 0 ? [ctl presentationWindowId] : [ctl windowId];
  const int32_t pid = [ctl expectedPid];
  const uint32_t wid = [ctl windowId];
  std::string group = std::string([[ctl groupKey] UTF8String] ?: "");
  std::string key = PipTargetKey(pid, keyWid, [NSString stringWithUTF8String:group.c_str()]);  // [S] "%s|%d:%u"
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    bool present = false;
    for (const std::string &k : g_pipTargetDismissals)
      if (k == key) { present = true; break; }
    if (!present) g_pipTargetDismissals.push_back(key);
  }
  g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);  // [S] 0x7acc4-0x7acc8 ldaddal 1
  [ctl stop];                                                             // [S] 0x7acd0
  PipStackRemove(ctl);                                                    // [S] 0x7acd8
  PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);  // [S] 0xac67 文案 / 0x7ac8c 实参
}
'''

# ---------------------------------------------------------------- PG25-4
HANDLER_COMMENT_PREFIX = "// [S] handleInteractionEventType:event:（0x796c4；tap 回调入口）。官方在回调里做合成"
HANDLER_SIG = "- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event {"

HANDLER_NEW = r'''// [批次25 pipgesture25] 主队列块 0x7a878 / 0x7a9c8：g_pipMutex 锁内查栈 → 在栈且 running → stop → PipStackRemove。
static void PipStopAndRemoveIfStacked(DroraPipController *ctl) {
  bool inStack = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    inStack = PipStackContains(ctl);
  }
  if (!inStack) return;
  if ([ctl isRunningFlag]) [ctl stop];
  PipStackRemove(ctl);
}

// [批次25 pipgesture25] [S] 官方 -[ZcPipController handleInteractionEventType:event:]@0x796c4（1133 条）
// 整函数还原——tap 回调，返回 nil = 吞掉事件（配合 startInteractionMonitor 的主动 tap：options=0、掩码 0x66）。
// 只吞三类：① 本进程发出且 userData>0 的合成事件（PiP 握手——MouseDown / ClickAtPoint / Drag 经
// pip_prepare_synthetic_pointer_down 拿到令牌后投递的 down/dragged/up），一律吞；② 真实用户落在已提交面板上的
// down（判据见下）及其后的 dragged、up——由 tap 增量驱动面板拖拽，不点穿到底层窗口；③ 关闭热区（已发布面
// 右上 28×28pt）上的真实 down。其余一律透传。逐分支地址见补丁 docstring。
// down 的接受判据（真实源）：sampleFront（样本 ≤400ms ∧ 有效 ∧ 含点 ∧ 样本窗=面板窗，且样本底层窗为 0 或
// 等于事件窗）∨ underWid==面板窗 ∨ 交接（几何更新中 ∧ 交接世代=世代 ∧ 交接可见世代=当前 ∧ ≤400ms ∧
// underWid 等于上次交接底层窗（官方 ldrb 取低 8 位）∧ 落点在交接面内）∨ leads（事件窗为 0 ∧ 含点 ∧
// leadsStackAtPointUnlocked: ∧ 状态 2）；合成源只看 matched（预约五元组 + ≤4s + 预约点 + 含点 + 状态 2）。
// REJECTED 诊断参数位序（官方栈 [sp+0x00] 起）：loc、事件窗(topmost=)、面板窗(panel=)、+0xa48、样本年龄、
// 样本距离、sampleFront(sampledPanel=)、+0xa60、+0xa64、+0xac0(handoffValid=)、underWid==面板窗(direct=)、
// sampleFront(cached=)、+0x114(geomUpd=)。
// 旧稿：ListenOnly 子集（恒透传）；排空复位误挂在 up 上；无合成握手、无拖拽增量、无手势记录。
- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event {
  const auto acq = std::memory_order_acquire;
  const auto rel = std::memory_order_release;
  const auto acq_rel = std::memory_order_acq_rel;
  if (type == (uint32_t)kCGEventTapDisabledByUserInput) {  // -1：0x79708-0x79b3c
    _interactionVisible.store(0, rel);                                     // [S] 0x7970c stlrb
    _interactionVisibilityEpoch.fetch_add(1, acq_rel);                     // [S] 0x79718 ldaddal
    bool dragging = false;
    CFMachPortRef tap = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79720
      dragging = _interactionDragging.load() == 1;                         // [S] 0x79724
      _interactionDraining.store(dragging ? 1 : 0);                        // [S] 0x79728 strb
      if (dragging) {
        if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = PipSteadyNs();
        _interactionDrainLastEventTimeNs = PipSteadyNs();                  // [S] 0x7973c-0x7974c
      } else {
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x79878（w21=+0x578，x0=0）
      }
      _interactionPanelBounds = CGRectZero;                                // [S] 0x79888-0x79890
      _interactionPanelBoundsValid.store(0);                               // [S] 0x79898
      _interactionOwnershipSampleValid = 0;                                // [S] 0x7989c
      _interactionOwnershipSampleWindowId = 0;                             // [S] 0x798a0（+0xa60 双字）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;                               // [S] 0x798ac
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x798b4
      _interactionGeometryUpdating = 0;                                    // [S] 0x798b8
      _pendingInteractionDeltaX = 0.0;                                     // [S] 0x798c0（q0 → +0xb30）
      _pendingInteractionDeltaY = 0.0;
      _pendingDragApply.store(0);                                          // [S] 0x798c8
      if (dragging) {                                                      // [S] 0x798cc-0x798d8
        tap = _interactionTap;
        if (tap != nullptr) CFRetain(tap);
      }
    }
    PipStackSetPublishedBounds(self, CGRectZero, false);                   // [S] 0x799cc-0x799dc
    bool keepDraining = false;
    if (tap != nullptr) {                                                  // [S] 0x799e0-0x79a00
      CGEventTapEnable(tap, true);
      const bool enabled = CGEventTapIsEnabled(tap) != 0;
      CFRelease(tap);
      keepDraining = dragging && enabled;                                  // [S] 0x79a0c-0x79a14
    }
    if (keepDraining) {
      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load(acq)];  // [S] 0x79a1c
    } else {                                                               // [S] 0x79aa4-0x79ae0
      std::lock_guard<std::mutex> g(_interactionMutex);
      _interactionDragging.store(0);                                       // [S] 0x79aac strh
      _interactionDraining.store(0);
      _interactionGestureHasScreenSnapshot = 0;                            // [S] 0x79ab0
      _interactionGestureVisibilityEpoch = 0;                              // [S] 0x79ab4
      _interactionGestureUnderlyingWindowId = 0;                           // [S] 0x79ab8
      _interactionGestureTrustedLocalSynthetic = 0;                        // [S] 0x79abc
      _interactionGestureSourcePid = 0;                                    // [S] 0x79ac0
      _interactionGestureSourceUserData = 0;                               // [S] 0x79acc（q0 → +0x590..+0x59f）
      _interactionGestureMatchUserData = 0;
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x79ad0（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
      _interactionState.store(0, rel);                                     // [S] 0x79adc
    }
    dispatch_async(dispatch_get_main_queue(), ^{ PipStopAndRemoveIfStacked(self); });  // [S] 0x79b2c 块 0x7a878
    return event;
  }
  if (type == (uint32_t)kCGEventTapDisabledByTimeout) {  // -2：0x79750-0x79a98
    bool dragging = false;
    uint64_t gen = 0;
    CFMachPortRef tap = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79754
      dragging = _interactionDragging.load() == 1;                         // [S] 0x79758
      _interactionDraining.store(dragging ? 1 : 0);                        // [S] 0x7975c
      gen = _interactionGeneration.load(acq);                              // [S] 0x79764 ldapr
      if (dragging) {
        _interactionVisible.store(0, rel);                                 // [S] 0x79774 stlrb
        _interactionVisibilityEpoch.fetch_add(1, acq_rel);                 // [S] 0x79780
        if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = PipSteadyNs();
        _interactionDrainLastEventTimeNs = PipSteadyNs();                  // [S] 0x7978c-0x7979c
      } else {
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x798e0
      }
      _interactionOwnershipSampleValid = 0;                                // [S] 0x798f0
      _interactionOwnershipSampleWindowId = 0;                             // [S] 0x798f4（+0xa60 双字）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;                               // [S] 0x79900
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x79904
      _interactionGeometryUpdating = 0;                                    // [S] 0x79908
      _pendingInteractionDeltaX = 0.0;                                     // [S] 0x79910
      _pendingInteractionDeltaY = 0.0;
      _pendingDragApply.store(0);                                          // [S] 0x79914
      tap = _interactionTap;                                               // [S] 0x79918
      if (tap != nullptr) CFRetain(tap);                                   // [S] 0x79924
    }
    bool enabled = false;
    if (tap != nullptr) {                                                  // [S] 0x79930-0x79950
      CGEventTapEnable(tap, true);
      enabled = CGEventTapIsEnabled(tap) != 0;
      CFRelease(tap);
    }
    if (!enabled) {                                                        // [S] 0x79a2c-0x79a9c / 0x79a24
      _interactionState.store(0, rel);                                     // [S] 0x79a30
      _interactionVisible.store(0, rel);                                   // [S] 0x79a38
      const uint64_t failGen = gen;
      dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7a9bc
        [self failInteractionMonitorForGeneration:failGen];
      });
      return event;
    }
    if (!dragging) return event;                                           // [S] 0x79958
    [self scheduleInteractionDrainDeadlineForGeneration:gen];              // [S] 0x79960
    dispatch_async(dispatch_get_main_queue(), ^{ PipStopAndRemoveIfStacked(self); });  // [S] 0x79b2c 块 0x7a9c8
    return event;
  }
  if (event == nullptr) return event;                                      // [S] 0x797a0
  const CGPoint loc = CGEventGetLocation(event);                           // [S] 0x797ac
  if (type == (uint32_t)kCGEventMouseMoved) {  // 5：0x79b80
    [self scheduleInteractionOwnershipProbeAtPoint:CGPointMake(loc.x, loc.y)
                                          generation:_interactionGeneration.load(acq)];  // [S] 0x79b90
    return event;
  }
  const uint32_t selfPid = (uint32_t)getpid();
  if (type == (uint32_t)kCGEventLeftMouseDragged) {  // 6：0x79c4c-0x7a1e8
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);          // 42
    const uint32_t sourcePid = (uint32_t)CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 41
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79c78-0x79c80
    double dx = 0.0, dy = 0.0;
    uint64_t gestureEpoch = 0;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79c88
      if (_interactionDragging.load() != 1 || (uint32_t)_interactionGestureSourcePid != sourcePid ||
          _interactionGestureSourceUserData != (uint64_t)userData)
        return own ? nullptr : event;                                      // [S] 0x7a064（csel）
      gestureEpoch = _interactionGestureVisibilityEpoch;                   // [S] 0x79cb0
      const bool trusted = _interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x79cb4
      if (trusted && (!own || _interactionGestureMatchUserData != (uint64_t)userData))
        return own ? nullptr : event;                                      // [S] 0x79cc0 / 0x7a060 → 0x7a064
      if (_interactionDraining.load() == 1) _interactionDrainLastEventTimeNs = PipSteadyNs();  // [S] 0x7a084
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);        // [S] 0x7a090
      if (gestureEpoch == epoch && _interactionVisible.load(acq) != 0) {   // [S] 0x7a09c-0x7a0b0
        dx = loc.x - _interactionLastPoint.x;                              // [S] 0x7a0b4-0x7a0c0
        dy = _interactionLastPoint.y - loc.y;
      }
      _interactionLastPoint = loc;                                         // [S] 0x7a1b8-0x7a1c0
    }
    [self enqueueInteractionDeltaX:dx deltaY:dy visibilityEpoch:gestureEpoch];  // [S] 0x7a1dc
    return nullptr;                                                        // [S] 0x7a1e4
  }
  if (type == (uint32_t)kCGEventLeftMouseUp) {  // 2：0x797d0-0x79874、0x79fcc-0x7a2a8
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);          // 0x797dc
    const uint32_t sourcePid = (uint32_t)CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 0x797ec
    const int64_t clickState = CGEventGetIntegerValueField(event, kCGMouseEventClickState);      // 0x797fc
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79808-0x79818
    double finalDx = 0.0, finalDy = 0.0;
    CGRect handoff = CGRectZero;
    uint64_t gestureEpoch = 0, handoffUnderlying = 0;
    bool wasDraining = false, doubleClick = false;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79830
      if (_interactionDragging.load() != 1 || (uint32_t)_interactionGestureSourcePid != sourcePid ||
          _interactionGestureSourceUserData != (uint64_t)userData)
        return own ? nullptr : event;                                      // [S] 0x79834-0x79874
      gestureEpoch = _interactionGestureVisibilityEpoch;                   // [S] 0x79fd0
      const bool trusted = _interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x79858
      if (trusted && (!own || _interactionGestureMatchUserData != (uint64_t)userData))
        return own ? nullptr : event;                                      // [S] 0x79860 / 0x79fcc → 0x7a064
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);        // [S] 0x79fd4
      if (gestureEpoch == epoch && _interactionVisible.load(acq) != 0) {   // [S] 0x79fe0 / 0x79fec
        finalDx = loc.x - _interactionLastPoint.x;                         // [S] 0x79ffc（d13）
        finalDy = _interactionLastPoint.y - loc.y;                         // [S] 0x7a008（d12）
        handoffUnderlying = _interactionGestureUnderlyingWindowId;         // [S] 0x7a00c（w21=+0x580）
        if (_interactionGesturePanelSize.width > 0.0 && _interactionGesturePanelSize.height > 0.0) {  // 0x7a014-0x7a024
          handoff = ClampPipBoundsToVisibleScreens(                        // [S] 0x7a028-0x7a048
              CGRectMake(loc.x - _interactionGestureGrabOffset.x, loc.y - _interactionGestureGrabOffset.y,
                         _interactionGesturePanelSize.width, _interactionGesturePanelSize.height),
              _interactionVisibleScreenBounds, _interactionVisibleScreenCount);
        }
      }
      if (clickState == 2 && _interactionGestureTrustedLocalSynthetic == 0) {  // [S] 0x7a0e0-0x7a114
        const double ddx = loc.x - _interactionGestureStartPoint.x;
        const double ddy = loc.y - _interactionGestureStartPoint.y;
        doubleClick = (ddx * ddx + ddy * ddy) <= 16.0;
      }
      wasDraining = _interactionDraining.load() == 1;                      // [S] 0x7a118
      _interactionDragging.store(0);                                       // [S] 0x7a11c strh
      _interactionDraining.store(0);
      _interactionGestureHasScreenSnapshot = 0;                            // [S] 0x7a120
      _interactionGestureVisibilityEpoch = 0;                              // [S] 0x7a124
      _interactionGestureUnderlyingWindowId = 0;                           // [S] 0x7a128
      _interactionGestureTrustedLocalSynthetic = 0;                        // [S] 0x7a12c
      _interactionGestureSourcePid = 0;                                    // [S] 0x7a130
      _interactionGestureSourceUserData = 0;                               // [S] 0x7a134（q0 → +0x590..+0x59f）
      _interactionGestureMatchUserData = 0;
      _interactionGestureGrabOffset = CGPointZero;                         // [S] 0x7a148
      _interactionGesturePanelSize = CGSizeZero;                           // [S] 0x7a150-0x7a158
      _interactionGestureStartPoint = CGPointZero;                         // [S] 0x7a15c（+0x5d0）
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x7a164（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
    }
    [self enqueueInteractionDeltaX:finalDx deltaY:finalDy visibilityEpoch:gestureEpoch];  // [S] 0x7a180
    if (doubleClick) [self activateTargetForDoubleClick];                  // [S] 0x7a18c
    if (!wasDraining) {                                                    // [S] 0x7a190 tbz w22,#0 → +2852：不在排空中 = 正常收尾
      if (!CGRectIsNull(handoff) && !CGRectIsEmpty(handoff)) {             // [S] 0x7a1f8-0x7a214
        [self publishInteractionReleaseOwnershipAtPoint:loc handoffBounds:handoff
                                          underlyingWindowId:(uint32_t)handoffUnderlying
                                                  generation:_interactionGeneration.load(acq)
                                             visibilityEpoch:gestureEpoch];  // [S] 0x7a240
      }
      dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7b130
        [self refreshInteractionOwnershipSampleAfterDrag];
      });
      return nullptr;                                                      // 状态与世代都不动——监控继续接管下一次手势
    }
    // 排空中（手势期间 tap 已失活）才退役：0x7a194-0x7a1ac
    _interactionState.store(0, rel);                                       // [S] 0x7a19c
    _interactionGeneration.fetch_add(1, acq_rel);                          // [S] 0x7a1a8 ldaddal
    return nullptr;
  }
  if (type != (uint32_t)kCGEventLeftMouseDown) return event;               // [S] 0x797cc b.ne → 0x79b40
  {  // 1：0x79b98-0x7a70c
    // 排空中到达的 down：清手势记录、状态=0、世代 +1、清增量、唤醒 tap 循环，透传
    bool stale = false;
    CFRunLoopRef wakeLoop = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79ba0
      if (_interactionDraining.load() == 1 && _interactionDragging.load() == 1) {  // 0x79ba4-0x79bac
        _interactionDragging.store(0);                                     // [S] 0x79bc0 strh
        _interactionDraining.store(0);
        _interactionGestureHasScreenSnapshot = 0;                          // [S] 0x79bc4
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x79bc8
        _interactionGestureUnderlyingWindowId = 0;                         // [S] 0x79bcc
        _interactionGestureTrustedLocalSynthetic = 0;                      // [S] 0x79bd0
        _interactionGestureSourcePid = 0;                                  // [S] 0x79bd4
        _interactionGestureSourceUserData = 0;                             // [S] 0x79bd8（q0 → +0x590..+0x59f）
        _interactionGestureMatchUserData = 0;
        _interactionGestureGrabOffset = CGPointZero;                       // [S] 0x79be8
        _interactionGesturePanelSize = CGSizeZero;                         // [S] 0x79bf8
        _interactionDrainStartedTimeNs = 0;                                // [S] 0x79c04（q0 → +0xb18..+0xb27）
        _interactionDrainLastEventTimeNs = 0;
        _interactionState.store(0, rel);                                   // [S] 0x79c10
        _pendingInteractionDeltaX = 0.0;                                   // [S] 0x79c08
        _pendingInteractionDeltaY = 0.0;
        _pendingDragApply.store(0);                                        // [S] 0x79c0c
        _interactionGeneration.fetch_add(1, acq_rel);                      // [S] 0x79c18 ldaddal
        stale = true;                                                      // [S] 0x79c20
        wakeLoop = _interactionRunLoop;
        if (wakeLoop != nullptr) CFRetain(wakeLoop);
      }
    }
    if (stale) {                                                           // [S] 0x79c24-0x79c48
      if (wakeLoop != nullptr) {
        CFRunLoopWakeUp(wakeLoop);
        CFRelease(wakeLoop);
      }
      return event;
    }
    const int64_t sourcePidFull = CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 0x79ce4
    const uint32_t sourcePid = (uint32_t)sourcePidFull;
    const bool ownSource = (int64_t)(int32_t)sourcePidFull == (int64_t)getpid();  // [S] 0x79cec-0x79cf4 sxtw
    if (!ownSource) {                                                      // [S] 0x79cf8
      bool hot = false;
      {
        std::lock_guard<std::mutex> g(_interactionMutex);                  // [S] 0x79cfc
        if (_interactionVisible.load(acq) != 0 && _interactionPanelBoundsValid.load() == 1 &&
            CGRectContainsPoint(_interactionPanelBounds, loc)) {           // [S] 0x79d00-0x79d34
          const CGRect pb = _interactionPanelBounds;
          hot = (pb.origin.x + pb.size.width) - loc.x <= 28.0 && loc.y - pb.origin.y <= 28.0;  // [S] 0x79d34-0x79d5c
        }
      }
      if (hot) {                                                           // [S] 0x7a2ac-0x7a34c
        PipLog("PiP close hot-zone hit at %.0f,%.0f — dismissing (async)",  // [S] 0xad6e8 文案（含 em dash）
               loc.x, loc.y);
        CFRunLoopRef stopLoop = _interactionRunLoop;                       // [S] 0x7a2cc
        if (stopLoop != nullptr) CFRetain(stopLoop);
        dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7ab0c
          PipDismissPanel(self);
          if (stopLoop != nullptr) {                                       // [S] 0x7ad08
            CFRunLoopStop(stopLoop);
            CFRelease(stopLoop);
          }
        });
        return nullptr;                                                    // [S] 0x7a348
      }
    }
    const uint64_t windowId = (uint64_t)CGEventGetIntegerValueField(event, kCGMouseEventWindowUnderMousePointer);  // 91：0x79d70
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);  // 0x79d90
    const uint32_t panelWid = _interactionPanelWindowId.load(acq);         // [S] 0x79d9c ldapr
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79da8-0x79db0
    if (_interactionVisible.load(acq) == 0) return own ? nullptr : event;  // [S] 0x79db8 → 0x79e30
    if (panelWid == 0) return own ? nullptr : event;                       // [S] 0x79dc0 → 0x79e30
    bool contains = false, matched = false, acceptedByHandoff = false, leads = false;
    uint32_t matchedUnderlay = 0;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79dc8
      if (_interactionDraining.load() == 1) return own ? nullptr : event;  // [S] 0x79dd0 → 0x79f14
      const int64_t now = PipSteadyNs();                                   // [S] 0x79dd8
      const uint64_t gen = _interactionGeneration.load(acq);               // [S] 0x79de4 ldapr
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);       // [S] 0x79dec ldapr
      const int64_t resvTime = _interactionSyntheticReservationTimeNs;     // [S] 0x79df4（+0xab8）
      contains = _interactionCancelled.load(acq) == 0 &&                   // [S] 0x79dfc-0x79e30
                  _interactionPanelBoundsValid.load() == 1 &&
                  CGRectContainsPoint(_interactionPanelBounds, loc) != 0;  // [S] 0x79e10-0x79e2c
      if (own) {                                                           // [S] 0x79e40-0x79ef4
        matched = _interactionSyntheticReservationValid == 1 &&            // +0xa78
                  _interactionSyntheticReservationToken == (uint64_t)userData &&  // +0xa98
                  _interactionSyntheticReservationSerial == _syntheticPointerSerial &&  // +0xa90 == +0xa20
                  _interactionSyntheticReservationGeneration == gen &&    // +0xa80
                  _interactionSyntheticReservationVisibilityEpoch == epoch &&  // +0xa88（不等 → 0x7a650）
                  now - resvTime <= 4000000000LL &&                        // 0x79e9c cmp x9, x8（0xee6b2800）
                  _interactionSyntheticReservationPoint.x == loc.x &&     // 0x79eb0-0x79ec4
                  _interactionSyntheticReservationPoint.y == loc.y &&
                  contains &&                                              // 0x79ec8
                  _interactionState.load(acq) == 2;                        // 0x79edc
        if (matched) matchedUnderlay = _interactionSyntheticReservationUnderlyingWindowId;  // +0xab0
      }
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x79f04
      if (_interactionDragging.load() == 1) return own ? nullptr : event;  // [S] 0x79f08 → 0x79f14
      const bool sampleValid = _interactionOwnershipSampleValid != 0;      // [S] 0x79f30（+0xa48）
      const int64_t sampleAge = now - _interactionOwnershipSampleTimeNs;   // [S] 0x79f34-0x79f40
      bool sampleFront = false, forceFront = false;
      bool windowIdZero = (windowId == 0);                                 // [S] 0x79f8c-0x79f94 cset
      uint64_t underWid = windowId;                                        // [S] 0x79f98 / 0x7a364
      const uint32_t sampleUnder = _interactionOwnershipSampleUnderlyingWindowId;  // +0xa68
      if (sampleAge <= 400000000LL && sampleValid && contains &&           // [S] 0x79f1c-0x79f54（0x17d78401）
          _interactionOwnershipSampleWindowId == panelWid) {               // [S] 0x79f5c
        if (sampleUnder == 0) {                                            // [S] 0x79f68 → 0x7a350
          sampleFront = true;
          if (windowId == 0) forceFront = true;                            // [S] 0x7a360 → 0x79f98
        } else if (windowId == (uint64_t)sampleUnder) {                    // [S] 0x79f74
          sampleFront = true;
          windowIdZero = false;
          underWid = panelWid;                                             // [S] 0x79f80 str x28
        }
      }
      const uint64_t handoffUnder = (uint64_t)(uint8_t)_interactionReleaseHandoffUnderlyingWindowId;  // [S] 0x79fb4 ldrb +0xb08
      bool underMatchesHandoff;
      if (forceFront) {                                                    // [S] 0x7a3a0-0x7a3c8
        underWid = 0;                                                      // 0x7a3b8 str xzr
        sampleFront = true;
        underMatchesHandoff = (handoffUnder == 0);                         // 0x7a3cc（w10 = [+0xb08]==0）
      } else if (handoffUnder == 0) {                                      // [S] 0x7a378 → 0x7a394
        underMatchesHandoff = windowIdZero;                                // 0x7a3a0（w10 = w25）
      } else {
        underMatchesHandoff = underWid >= 1 && underWid == handoffUnder;   // [S] 0x7a37c-0x7a390
      }
      if (_interactionGeometryUpdating == 1 &&                             // [S] 0x7a3a0-0x7a3c0
          _interactionReleaseHandoffGeneration == gen) {
        const int64_t handoffAge = now - _interactionReleaseHandoffTimeNs;  // [S] 0x7a3c8
        const bool handoffFresh =
            _interactionReleaseHandoffVisibilityEpoch == epoch && handoffAge <= 400000000LL;  // 0x7a3d4-0x7a3e0
        if (handoffFresh && underMatchesHandoff)                           // [S] 0x7a3e4
          acceptedByHandoff = CGRectContainsPoint(_interactionReleaseHandoffBounds, loc) != 0;  // 0x7a3f0-0x7a400
      }
      if (!ownSource && windowId == 0 && contains) {                       // [S] 0x7a410-0x7a428（orn）
        leads = [self leadsStackAtPointUnlocked:loc] &&                    // [S] 0x7a434
                _interactionState.load(acq) == 2;                          // [S] 0x7a43c-0x7a460
      }
      const bool accepted = ownSource ? matched                            // [S] 0x7a480-0x7a488 / 0x7a50c-0x7a520
                                     : (sampleFront || underWid == panelWid || acceptedByHandoff || leads);
      if (!accepted) {                                                     // [S] 0x7a3492（REJECTED）
        const double sampleDist = hypot(loc.x - _interactionOwnershipSamplePoint.x,  // 0x7a46c-0x7a520
                                        loc.y - _interactionOwnershipSamplePoint.y);
        PipLog("down REJECTED point=(%.0f,%.0f) topmost=%lld panel=%u sampleValid=%d "  // [S] 0xad723 逐字
               "sampleAgeNs=%lld sampleDist=%.0f sampledPanel=%d sampleWin=%u sampleUnder=%u "
               "handoffValid=%d direct=%d cached=%d geomUpd=%d",
               loc.x, loc.y, (long long)windowId, panelWid, (int)sampleValid, (long long)sampleAge,
               sampleDist, (int)sampleFront, _interactionOwnershipSampleWindowId, sampleUnder,
               (int)_interactionGeometryUpdating, (int)(underWid == panelWid), (int)sampleFront,
               (int)(_interactionCancelled.load(acq) != 0));               // [S] 0x7a368 ldaprb +0x114
        if (leads)                                                         // [S] 0x7a4d8-0x7a4f0
          PipLog("down UNCLAIMED-PRESS REJECTED despite criteria point=(%.0f,%.0f)",  // 0xad7e4
                 loc.x, loc.y);
        return own ? nullptr : event;                                      // [S] 0x7a504 → 0x7a068
      }
      // accepted：0x7a524-0x7a6ec
      const CGRect bounds = _interactionPanelBounds;                       // [S] 0x7a534-0x7a548（+0x5e0）
      if (_interactionVisible.load(acq) == 0) {                            // [S] 0x7a550-0x7a558
        _interactionDragging.store(0);                                     // 0x7a638
        return event;                                                      // [S] 0x7a634 → 0x7a06c（x20 仍是原事件）
      }
      // [S] 0x7a560-0x7a56c：dragging = 含点 ∨ acceptedByHandoff（+3740 orr 的 w26 此时已是交接判定结果；
      // matched 在 +3304 另存 [sp+0x90]，只用于接受判定与手势记录）。
      _interactionDragging.store((contains || acceptedByHandoff) ? 1 : 0);
      if (!(contains || acceptedByHandoff)) return event;                  // [S] 0x7a56c → 0x7a06c
      if (_interactionGestureHasScreenSnapshot == 0) {                     // [S] 0x7a570
        NSScreen *screen = [[self panel] screen];                          // 0x7a57c-0x7a594
        if (screen == nil) screen = [NSScreen mainScreen];                 // 0x7a5a4-0x7a5b4
        const PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);  // 0x7a5c4
        memcpy(_interactionGestureScreenBounds.data(), snap.bounds, 0x400);  // [S] 0x7a5f0
        _interactionGestureScreenCount = snap.count;                       // [S] 0x7a5f8（+0x570）
        _interactionGestureHasScreenSnapshot = snap.count != 0 ? 1 : 0;     // [S] 0x7a5fc-0x7a604
      }
      _interactionGestureVisibilityEpoch = epoch;                          // [S] 0x7a610
      uint64_t matchUserData = 0;
      uint32_t gestureUnder = 0;
      if (matched) {                                                       // [S] 0x7a61c → 0x7a67c
        matchUserData = (uint64_t)userData;                                // x8 = x22
        gestureUnder = matchedUnderlay;                                    // w10 = [+0x94]
      } else if (acceptedByHandoff) {                                      // [S] 0x7a620-0x7a630
        gestureUnder = _interactionReleaseHandoffUnderlyingWindowId;      // ldr w10,[+0xb08]
      } else if (sampleFront) {                                            // [S] 0x7a63c-0x7a64c
        gestureUnder = _interactionOwnershipSampleUnderlyingWindowId;      // [+0xa64]
      } else if (leads) {                                                  // [S] 0x7a658-0x7a678
        gestureUnder = (underWid == panelWid) ? (uint32_t)underWid : 0;
      }
      _interactionGestureUnderlyingWindowId = gestureUnder;                // [S] 0x7a67c
      _interactionGestureTrustedLocalSynthetic = matched ? 1 : 0;         // [S] 0x7a680-0x7a684
      _interactionGestureSourcePid = (int32_t)sourcePid;                   // [S] 0x7a688-0x7a690
      _interactionGestureSourceUserData = (uint64_t)userData;              // [S] 0x7a694
      _interactionGestureMatchUserData = matchUserData;                    // [S] 0x7a698
      _interactionGestureGrabOffset = CGPointMake(loc.x - bounds.origin.x, loc.y - bounds.origin.y);  // 0x7a6a0-0x7a6b0
      _interactionGesturePanelSize = bounds.size;                          // [S] 0x7a6b4-0x7a6b8
      _interactionGeometryUpdating = 0;                                    // [S] 0x7a6c0
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x7a6c8（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
      _interactionLastPoint = loc;                                         // [S] 0x7a6cc-0x7a6d0（+0x5c0/+0x5c8）
      _interactionGestureStartPoint = loc;                                 // [S] 0x7a6d4-0x7a6d8（+0x5d0/+0x5d8）
      PipSchedulePromotePanel(self, epoch);                                // [S] 0x7a6e0
    }
    return nullptr;                                                        // [S] 0x7a6ec → 0x7a06c
  }
}
'''

# ---------------------------------------------------------------- PG25-5
CALLBACK_START = "static CGEventRef PipInteractionEventCallback(CGEventTapProxy proxy, CGEventType type,\n"
CALLBACK_SIG = "                                                 CGEventRef event, void *userInfo) {"
CALLBACK_NEW_START = CALLBACK_START
CALLBACK_NEW = CALLBACK_START + CALLBACK_SIG + r'''
  (void)proxy;
  DroraPipController *ctl = (__bridge DroraPipController *)userInfo;
  if (ctl == nil) return event;
  // [批次25 pipgesture25] [S] PipInteractionEventCallback@0x76378：尾调 handleInteractionEventType:event:，
  // 其返回值即回调返回值（nil = 吞掉事件，主动 tap 才生效）。旧稿丢弃返回值恒透传（ListenOnly 子集）。
  // [S] b1-compiler-batch11 同 P4 配方：回调内吞 ObjC 异常保回调存活（官方 tap 无 @try；异常穿 tap
  // 由 runloop 边界终止）——异常时按透传返回。
  CGEventRef result = event;
  @try {
    result = [ctl handleInteractionEventType:(uint32_t)type event:event];
  } @catch (NSException *e) {
    result = event;
  }
  return result;
}
'''

# ---------------------------------------------------------------- PG25-6
TAP_RE = re.compile(
    r"      CGEventMask mask = CGEventMaskBit\(kCGEventLeftMouseDown\) \|\n"
    r"(?P<l2>[ \t]*CGEventMaskBit\(kCGEventLeftMouseUp\) \|\n)"
    r"(?P<l3>[ \t]*CGEventMaskBit\(kCGEventLeftMouseDragged\);[^\n]*\n)"
    r"      // ListenOnly：[^\n]*\n"
    r"      CFMachPortRef tap = CGEventTapCreate\(kCGSessionEventTap, kCGHeadInsertEventTap,\n"
    r"      (?P<ind>[ \t]+)kCGEventTapOptionListenOnly, mask,\n"
)
TAP_NEW = (
    "      CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) |\n"
    "                         CGEventMaskBit(kCGEventLeftMouseUp) |\n"
    "                         CGEventMaskBit(kCGEventMouseMoved) |  // [批次25 pipgesture25] [S] 0x75fdc 掩码 0x66 含 moved\n"
    "                         CGEventMaskBit(kCGEventLeftMouseDragged);  // [E] 0x66 掩码逐位\n"
    "      // [批次25 pipgesture25] [S] 0x75fd0-0x75fe0：options=0（kCGEventTapOptionDefault）= 主动 tap，回调返 NULL\n"
    "      // 才吞事件；吞的只有本进程合成握手事件与落在已提交面板上的真实 down 及其 dragged/up（见\n"
    "      // handleInteractionEventType:event:）。旧稿 ListenOnly：事件照常进面板窗口、由面板视图驱动拖拽（修前产物 tap 三例已与官方同值），\n"
    "      // 缺的是 tap 层的 matched 判定与手势源记录。\n"
    "      CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,\n"
    "                                           kCGEventTapOptionDefault, mask,\n"
)
MONITOR_COMMENT_RE = re.compile(
    r"// Session, HeadInsert, options, mask=0x66=down\|up\|dragged, cb, ctl\)——\[S\] 官方 options=0\n"
    r"// （active）；本仓以 ListenOnly 复刻回调面（安全铁律：绝不吞改真实用户事件；官方回调对\n"
    r"// 非合成事件亦直通，行为面等价 \[I\]）→ "
)
MONITOR_COMMENT_NEW = (
    "// Session, HeadInsert, options=0（主动）, mask=0x66=down|up|moved|dragged, cb, ctl)——[S] 官方同形\n"
    "// （[批次25 pipgesture25]；回调对落在已提交面板上的真实 down 及其 dragged/up 返 NULL 吞掉）→ "
)
TAP_IVAR_RE = re.compile(r"(  CFMachPortRef _interactionTap;[ \t]+// \[E\] \+0x158：)listen-only CGEventTap\n")
TAP_IVAR_NEW = r"\1主动 CGEventTap（options=0；[批次25 pipgesture25]）\n"

# ---------------------------------------------------------------- PG25-7
APPLY_OLD = (
    "        screenBounds = _interactionVisibleScreenBounds;               // [S] 0x7b6dc-0x7b6e8（+0x608 一路）\n"
    "        screenCount = _interactionVisibleScreenCount;                 // [S] 0x7b6ec +0xa08\n"
)
APPLY_NEW = (
    "        // [批次25 pipgesture25] [S] 0x7b6b4-0x7b6f0：+0x16a≠0 取手势快照 +0x170/+0x570（accepted-down 写入），\n"
    "        // 否则提交快照 +0x608/+0xa08。旧稿只有提交快照一路。\n"
    "        if (_interactionGestureHasScreenSnapshot != 0) {\n"
    "          memcpy(screenBounds.data(), _interactionGestureScreenBounds.data(), 0x400);  // [S] 0x7b6e8\n"
    "          screenCount = (size_t)_interactionGestureScreenCount;       // [S] +0x570\n"
    "        } else {\n"
    "          screenBounds = _interactionVisibleScreenBounds;             // [S] 0x7b6dc（+0x608 一路）\n"
    "          screenCount = _interactionVisibleScreenCount;               // [S] 0x7b6ec +0xa08\n"
    "        }\n"
)

# ---------------------------------------------------------------- PG25-8 / 9
STOP_DRAG_LINE_PREFIX = "      _interactionDragging.store(0);"
STOP_DRAG_NEED = "[S] 0x7cce4 strh"
STOP_RESET_SUFFIX = "      _interactionGestureSourceUserData = 0;"
STOP_RESET_NEED = "0x7ccfc"
DRAIN_RESET_LINE = "        self->_interactionGestureSourceUserData = 0;\n"

# ---------------------------------------------------------------- PG25-10 / 11 / 12
LATCH_DECL_OLD = (
    "// [pip25-batch25] [S] 官方对 0xbc6c0 的读写全为 LSE 原子（swpal/ldaddal/ldapr；Execute 在\n"
    "// libuv 线程读、主线程写）→ 声明改 atomic<uint8_t>（既有裸读/裸写点经隐式 load/store 生效）。\n"
    "static std::atomic<uint8_t> g_pipStopLatch{0};\n"
)
LATCH_DECL_NEW = (
    "// [pip25-batch25] [S] 官方对 0xbc6c0 的读写全为 LSE 原子（libuv 线程读、主线程写）。\n"
    "// [批次25 pipgesture25] [S] 全二进制 14 处访问均为 64 位（ldaddal x / ldapr x），且写入点全是 +1\n"
    "// （0x87568 PipStop、0x907dc、0x85310 pip_set_enabled(off)、0x87674 PipDismiss、0x83388 pip_stop、\n"
    "// 0x7acc8 PipDismissPanel…）——是单调递增的「停面世代」计数，不是置 1 的开关；旧稿 uint8 且两处写\n"
    "// 「置 1」：第二次 stop 不改变值，捕获旧值的 VerifiedPipStartWorker 漏检。\n"
    "static std::atomic<uint64_t> g_pipStopLatch{0};\n"
)
LATCH_SITE1_OLD = "    g_pipStopLatch.store(1, std::memory_order_release);     // [S] 0x907d0-0x907dc swpal 1→0xbc6c0\n"
LATCH_SITE1_NEW = "    g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);      // [批次25 pipgesture25] [S] 0x907d0-0x907dc ldaddal 1→0xbc6c0\n"
LATCH_SITE2_OLD = (
    "  // [E] 官方 PipStop（0x87538）：主线程 → 0xbc6c0 stop latch 置 1（swpal）→\n"
    "  // PipStopAllPanels(\"pip_stop\" 0xae516)\n"
    "  g_pipStopLatch = 1;\n"
)
LATCH_SITE2_NEW = (
    "  // [E] 官方 PipStop（0x87538）：主线程 → 0xbc6c0 stop latch +1（0x87568 ldaddal 1；\n"
    "  // [批次25 pipgesture25] 勘正：旧稿误读为 swpal 置 1）→ PipStopAllPanels(\"pip_stop\" 0xae516)\n"
    "  g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);\n"
)


def block_end(src, start):
    """从 start 起扫描（跳过行注释与字符串字面量）做括号配对，返回与首个 '{' 配对的 '}' 之后下标（含换行）。"""
    i = start
    depth = 0
    n = len(src)
    while i < n:
        c = src[i]
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            j = src.find("\n", i)
            i = n if j < 0 else j + 1
            continue
        if c == '"':
            i += 1
            while i < n and src[i] != '"':
                i += 2 if src[i] == "\\" else 1
            i += 1
            continue
        if c == "'":
            i += 1
            while i < n and src[i] != "'":
                i += 2 if src[i] == "\\" else 1
            i += 1
            continue
        if c == "{" and not (i + 1 < n and src[i + 1] == "{"):  # 排除 objc 字符串字面量插值 {{
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                j = i + 1
                if j < n and src[j] == "\n":
                    j += 1
                return j
        i += 1
    raise RuntimeError("括号未配对")


def replace_def(src, comment_prefix, sig, new_text):
    """把 [注释首行, 函数/方法尾) 整段（含）换成 new_text。"""
    i = src.index(comment_prefix)
    j = src.index(sig, i)
    k = block_end(src, j)
    return src[:i] + new_text + src[k:]


def replace_line_with_suffix(src, line_prefix, need, insert_after_line):
    lines = src.split("\n")
    hits = [k for k, l in enumerate(lines) if l.startswith(line_prefix) and need in l]
    if len(hits) != 1:
        raise RuntimeError(f"{line_prefix!r}/{need!r} 命中 {len(hits)} 行（需 1）")
    lines.insert(hits[0] + 1, insert_after_line)
    return "\n".join(lines)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipgesture25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[pipgesture25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []

    def need(name, cond):
        if not cond:
            bad.append(name)

    need("PG25-1 ivar 锚（_interactionDraining / _interactionGestureSourceUserData）",
         src.count(IVAR_DRAINING) == 1 and src.count(IVAR_USERDATA) == 1)
    need("PG25-3 PipDismissPanel 锚", src.count(DISMISS_COMMENT_PREFIX) == 1 and src.count(DISMISS_SIG) == 1)
    need("PG25-4 handler 锚", src.count(HANDLER_COMMENT_PREFIX) == 1 and src.count(HANDLER_SIG) == 1)
    need("PG25-5 callback 锚", src.count(CALLBACK_START + CALLBACK_SIG) == 1)
    need("PG25-6 tap 锚", len(TAP_RE.findall(src)) == 1 and len(MONITOR_COMMENT_RE.findall(src)) == 1 and
         len(TAP_IVAR_RE.findall(src)) == 1)
    need("PG25-7 apply 锚", src.count(APPLY_OLD) == 1)
    lines = src.split("\n")
    need("PG25-8 stop 锚", sum(1 for l in lines if l.startswith(STOP_DRAG_LINE_PREFIX) and STOP_DRAG_NEED in l) == 1 and
         sum(1 for l in lines if l.startswith(STOP_RESET_SUFFIX) and STOP_RESET_NEED in l) == 1)
    need("PG25-9 drain 锚", src.count(DRAIN_RESET_LINE) == 1)
    need("PG25-10/11/12 latch 锚", src.count(LATCH_DECL_OLD) == 1 and src.count(LATCH_SITE1_OLD) == 1 and
         src.count(LATCH_SITE2_OLD) == 1)
    if bad:
        print("[pipgesture25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[pipgesture25-batch25] --check 通过（全部锚唯一命中，未写入）")
        return 0
    out = src
    out = out.replace(IVAR_DRAINING, IVAR_DRAINING_NEW).replace(IVAR_USERDATA, IVAR_USERDATA_NEW)
    print("[pipgesture25-batch25] 应用 PG25-1 ivar")
    out = out.replace(LATCH_DECL_OLD, LATCH_DECL_NEW)
    print("[pipgesture25-batch25] 应用 PG25-2/12 stop latch → atomic<uint64_t>")
    out = replace_def(out, DISMISS_COMMENT_PREFIX, DISMISS_SIG, DISMISS_NEW)
    print("[pipgesture25-batch25] 应用 PG25-3 PipDismissPanel")
    out = replace_def(out, HANDLER_COMMENT_PREFIX, HANDLER_SIG, HANDLER_NEW)
    print("[pipgesture25-batch25] 应用 PG25-4 handleInteractionEventType:event: 整函数")
    i = out.index(CALLBACK_START)
    k = block_end(out, i + len(CALLBACK_START))
    out = out[:i] + CALLBACK_NEW + out[k:]
    print("[pipgesture25-batch25] 应用 PG25-5 callback")
    out = TAP_RE.sub(lambda m: TAP_NEW, out)
    out = MONITOR_COMMENT_RE.sub(lambda m: MONITOR_COMMENT_NEW, out)
    out = TAP_IVAR_RE.sub(lambda m: m.expand(TAP_IVAR_NEW), out)
    print("[pipgesture25-batch25] 应用 PG25-6 tap options=0 / 掩码 0x66")
    out = out.replace(APPLY_OLD, APPLY_NEW)
    print("[pipgesture25-batch25] 应用 PG25-7 apply 手势快照")
    out = replace_line_with_suffix(
        out, STOP_DRAG_LINE_PREFIX, STOP_DRAG_NEED,
        "      _interactionGestureHasScreenSnapshot = 0;                       // [批次25 pipgesture25] [S] 0x7cce8 +0x16a")
    out = replace_line_with_suffix(
        out, STOP_RESET_SUFFIX, STOP_RESET_NEED,
        "      _interactionGestureMatchUserData = 0;                          // [批次25 pipgesture25] [S] 0x7cd00 str q0 +0x590..+0x59f")
    print("[pipgesture25-batch25] 应用 PG25-8 stopInteractionMonitor 清 +0x16a / +0x598")
    out = out.replace(
        DRAIN_RESET_LINE,
        DRAIN_RESET_LINE + "        self->_interactionGestureMatchUserData = 0;                    // [批次25 pipgesture25] [S] 0x7cb70 +0x598\n")
    print("[pipgesture25-batch25] 应用 PG25-9 排空截止块清 +0x598")
    out = out.replace(LATCH_SITE1_OLD, LATCH_SITE1_NEW).replace(LATCH_SITE2_OLD, LATCH_SITE2_NEW)
    print("[pipgesture25-batch25] 应用 PG25-10/11 stop latch 两处改 +1")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[pipgesture25-batch25] 应用完成：12 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
