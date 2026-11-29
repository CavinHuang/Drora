#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A2 PiP 面板栈管理+交互监视域补丁（批次 10 · 2026-11-21）。

域范围（batches/batch10-gap-inventory.md A2 节）：官方 C++ 面板栈管理族 12 函数
（PushFront/PromoteImmediately/Promote/SchedulePromote/Remove/Contains/
SetPublishedBounds/GroupIsActive/StopAllPanels/ClearTargetDismissalsForGroup/
FindPanelForVerifiedPresentation/TargetKey）、pip_stop_target/pip_set_enabled/
pip_dismiss 块语义、VerifiedPipStartWorker OnOK 生命周期日志、14 条主线程守卫
文案逐字、legacy stall/dedup 路径、_interaction* ivar 真缺族补齐。

证据：官方 3.19.1 addon otool -tV 反汇编逐条 + __cfstring 表逐串 + otool -oV
ivar 名单（batches/a2-pip-batch10.md 甄别总表）。还原单位=逐常量/逐文案/逐阈值。

用法：python3 a2-pip-batch10.py [生成器路径]（默认同目录 ../generate-mac-rebuilt.py）。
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


# ================================================================ A0 全局面（stop latch + 大小写不敏感工具）
edit(
    "A0-globals",
    """static uint64_t g_pipGenerationCounter = 0;
static std::atomic<bool> g_pipOwnershipQueryUnhealthy{false};""",
    """static uint64_t g_pipGenerationCounter = 0;
static std::atomic<bool> g_pipOwnershipQueryUnhealthy{false};
// [批次 a2-pip-batch10] [S] 官方 0xbc6c0 stop latch（PipStop 0x87568 swpal 1 /
// PipDismiss 0x87674 / pip_stop_target 首命中 ldaddal / pip_set_enabled(off)
// 0x85310 stlr 1；置 1 后无清零方 [E] 全二进制扫描）——VerifiedPipStartWorker
// OnOK 头日志 generation 字段比对源（0x91384 ldapr vs worker Execute 捕获值）。
// 置位于类扩展之后全局区（控制器方法体与 NAPI 面双向可见——同 g_pipGenerationCounter）
static uint8_t g_pipStopLatch = 0;
// [批次 a2-pip-batch10] 大小写不敏感等值（官方族判据均 caseInsensitiveCompare==0：
// PipGroupIsActive 0x87500 / PipFindPanelForVerifiedPresentation 0x86a5c/
// 0x86a7c / pip_stop_target 0x84350 / OnOK 组比对 0x91644）
static bool caseInsensitiveEqual(const std::string &a, const std::string &b) {
  if (a.size() != b.size()) return false;
  for (size_t i = 0; i < a.size(); i++) {
    char ca = (char)tolower((unsigned char)a[i]);
    char cb = (char)tolower((unsigned char)b[i]);
    if (ca != cb) return false;
  }
  return true;
}""",
)

# ================================================================ A1 前向声明面
edit(
    "A1-fwd-decls",
    """static void PipStackRemoveCtl(DroraPipController *ctl);
static void PipStackPushFrontUnlocked(DroraPipController *ctl);
static void PipSchedulePromotePanel(DroraPipController *ctl, BOOL byPointerDown);""",
    """static void PipStackRemoveCtl(DroraPipController *ctl);
static void PipStackPushFrontUnlocked(DroraPipController *ctl,
                                      DroraPipController **outEvicted = nullptr);
// [批次 a2-pip-batch10] 官方签名 PipSchedulePromotePanel(ZcPipController*,
// unsigned long long)（nm __ZL23PipSchedulePromotePanelP15ZcPipControllery；0x7ae40）
// ——第二参为 visibilityEpoch（0x905e4 acceptsInteractionVisibilityEpoch: 消费），
// 非 BOOL（旧稿形态差勘正）
static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch);
// [S] PipStackPromoteImmediately（0x8f450）：返回 ctl 是否在栈内；在则截尾提升到 front
static bool PipStackPromoteImmediatelyUnlocked(DroraPipController *ctl);
// [S] PipGroupIsActive(NSString*)（0x874d8）：group 与 g_pipActiveGroup 双非空且
// caseInsensitiveCompare==0（大小写不敏感）
static bool PipGroupIsActiveStr(const std::string &group);
// [S] PipClearTargetDismissalsForGroup(NSString*)（0x83bd8）：删除 dismissal 键中
// 含 "group|" 子串的条目（std::search 子串匹配 [E] 0x83d24-0x83de8；group=nil →
// 前缀 "|"=全删——pip_clear_dismissed 0x8ab90 以 nil 调用即清全部）
static void PipClearTargetDismissalsForGroupStr(const std::string &group);
// [S] PipFindPanelForVerifiedPresentation(windowId,pid,bundle,group)（0x8693c）：
// running && verified && presentationWindowId==windowId && expectedPid==pid &&
// bundle/group 均 caseInsensitiveCompare==0
static DroraPipController *PipFindPanelForVerifiedUnlocked(uint32_t wid, int32_t pid,
                                                           const std::string &bundle,
                                                           const std::string &group);""",
)

# ================================================================ A2 TargetKey 注释（官方参序）
edit(
    "A2-targetkey-comment",
    """// [S] PipTargetKey（"%s|%d:%u" 0xaeca0 键格式逐字）
static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle) {""",
    """// [S] PipTargetKey（"%s|%d:%u" 0xaeca0 键格式逐字；官方签名 (int pid, unsigned wid,
// NSString* group) 参序 [E] 0x90424-0x90478——%s=group UTF8 ?: ""，本仓以
// std::string 组参等价承载=形态差）
static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle) {""",
)

# ================================================================ A3 SetPublishedBounds
edit(
    "A3-setpublishedbounds",
    """// [S] PipStackSetPublishedBounds(ctl, CGRect, bool)（0x0f57d2 同名符号）
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag) {
  if (ctl == nil) return;
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{b, flag ? (uint8_t)1 : (uint8_t)0};
}""",
    """// [S] PipStackSetPublishedBounds(ctl, CGRect, bool)（0x75458 [E] 逐条重写）：
// 锁内先查 ctl 在栈否——不在 → erase publishedBounds[ctl]（0x755a8）；在 →
// flag==0 时存 CGRectZero（0x7554c csel：w20==0 取 _CGRectZero 字面量）而非传入
// rect，flag 字节同步存（0x75594 strb w20）——旧稿直存传入 rect=语义差勘正
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag) {
  if (ctl == nil) return;
  std::lock_guard<std::mutex> g(g_pipMutex);
  bool inStack = false;
  for (DroraPipController *p : g_pipPanels)
    if (p == ctl) { inStack = true; break; }
  if (!inStack) {
    g_pipPublishedBounds.erase((uintptr_t)ctl);
    return;
  }
  CGRect use = flag ? b : CGRectZero;  // [E] 0x7554c csel
  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{use, flag ? (uint8_t)1 : (uint8_t)0};
}""",
)

# ================================================================ A4 Remove 截尾
edit(
    "A4-stackremove-tail",
    """// [S] PipStackRemove 同名语义：栈移除 + published bounds 清（熔断/停面主队列侧调用）
static void PipStackRemoveCtl(DroraPipController *ctl) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it);
      g_pipPublishedBounds.erase((uintptr_t)ctl);
      return;
    }
  }
}""",
    """// [S] PipStackRemove（0x73b5c [E] 逐条）：锁内查 ctl → erase(found, end)
// 截尾（ctl 及其下全部移除——0x73c30-0x73c74 release 环）→ 仅 erase
// publishedBounds[ctl]（0x73c88 __erase_unique 单键）→ unlock。旧稿单点移除=
// 语义差勘正（官方截尾：被移除面板之下的栈成员一并出栈）
static void PipStackRemoveCtl(DroraPipController *ctl) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾
      g_pipPublishedBounds.erase((uintptr_t)ctl);
      return;
    }
  }
}""",
)

# ================================================================ A5 PushFront 重写
edit(
    "A5-pushfront-rewrite",
    """// [E] PipStackPushFront cap=4（0x889c0 cmp #0x20 字节=8 指针×4；超限逐出最旧非 lead，
// [S] "PiP stack cap reached; evicting oldest non-lead panel" 0xaf087）；调用方持锁
static void PipStackPushFrontUnlocked(DroraPipController *ctl) {
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it);
      break;
    }
  }
  g_pipPanels.insert(g_pipPanels.begin(), ctl);
  if (g_pipPanels.size() > 4) {
    PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S]
    DroraPipController *victim = g_pipPanels.back();
    if (victim != nullptr && victim != g_pipPanels.front()) {
      g_pipPanels.pop_back();
      g_pipPublishedBounds.erase((uintptr_t)victim);
      [victim retain];
      dispatch_async(dispatch_get_main_queue(), ^{
        [victim stopOnUI];
        [victim release];
      });
    }
  }
}""",
    """// [E] PipStackPushFront（0x88808 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言
// （[S] "PiP stack push must run on main" 0xaf067/0xb6258 + 签名串
// "void PipStackPushFront(ZcPipController *__strong)" 0xaf035——NSAssert 断言面，
// 本仓日志代中止）→ 锁内查 ctl：在栈 → erase(found, end) 截尾（0x888fc-0x8894c，
// 同 PromoteImmediately）→ insert(begin, ctl) → publishedBounds[ctl]
// ={CGRectZero,false} 重置（0x88964-0x889b4）→ 字节数>0x20（>4 面板，0x889c0
// cmp #0x20）→ 逐出=激活组内最旧非 lead 面板（groupKey caseInsensitiveCompare
// 比对 g_pipActiveGroup，0x88a08/0x88ab4 双向扫描 [I] 取最深匹配位）→
// erase(victimPos, end) 截尾 + publishedBounds.erase(victim) → 解锁后
// [S] "PiP stack cap reached; evicting oldest non-lead panel"（0xaf087）+
// [victim stop]（同步，0x88c14——本路径恒主线程）。旧稿 victim=back() 无组过滤+
// 异步停面=语义差勘正。
static void PipStackPushFrontUnlocked(DroraPipController *ctl,
                                      DroraPipController **outEvicted) {
  if (outEvicted != nullptr) *outEvicted = nullptr;
  if (![NSThread isMainThread]) {  // [S] 0xaf067（官方 NSAssert；日志代中止）
    PipLog("PiP stack push must run on main");
    PipLog("void PipStackPushFront(DroraPipController *__strong)");  // [S] 0xaf035
    // 签名串（官方 ZcPipController——Drora 改名=有意分歧）
    return;
  }
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾（非单点移除）
      break;
    }
  }
  g_pipPanels.insert(g_pipPanels.begin(), ctl);
  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{CGRectZero, (uint8_t)0};  // [E] 0x889b4
  if (g_pipPanels.size() <= 4) return;  // [E] 0x889c0 cmp #0x20（字节）= ≤4 面板
  // [E] 逐出：激活组内最深（最旧）面板；front=lead 位豁免（0x88b58 cmp begin）
  DroraPipController *victim = nullptr;
  for (size_t i = g_pipPanels.size(); i-- > 1; ) {  // 从最深往 front 扫（i==0=front 跳过）
    DroraPipController *p = g_pipPanels[i];
    if (p == nullptr) continue;
    NSString *gk = [p groupKeyOfPanel];
    if (gk == nil) continue;
    if (!PipGroupIsActiveStr(std::string([gk UTF8String] ?: ""))) continue;
    victim = p;
    break;
  }
  if (victim == nullptr) return;
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == victim) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] victim 位截尾
      break;
    }
  }
  g_pipPublishedBounds.erase((uintptr_t)victim);
  if (outEvicted != nullptr) {
    [victim retain];
    *outEvicted = victim;  // 调用方解锁后停面（官方 0x88c14 同步 stop）
  }
}""",
)

# ================================================================ A6 PromotePanel 重写
edit(
    "A6-promotepanel-rewrite",
    """// [S] PipPromotePanel（0x0aeb0a 签名；断言 0xaeb3a；"withheld" 0xaeb59；"promoted by
// pointer-down" 0xaeca9）
static void PipPromotePanelNow(DroraPipController *ctl, bool byPointerDown) {
  if (![NSThread isMainThread]) {
    PipLog("PiP promotion must run on main");  // [S]
    return;
  }
  if (![ctl hasPresentedFrameFlag]) {
    PipLog("PiP promotion withheld: no frame presented yet");  // [S]
    return;
  }
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    PipStackPushFrontUnlocked(ctl);
  }
  if (byPointerDown) PipLog("PiP panel promoted by pointer-down wid=%u", [ctl windowId]);  // [S]
}
// [S] PipSchedulePromotePanel(ZcPipController*, BOOL)（符号 0x7ae40）
static void PipSchedulePromotePanel(DroraPipController *ctl, BOOL byPointerDown) {
  [ctl retain];
  bool pd = byPointerDown != NO;
  dispatch_async(dispatch_get_main_queue(), ^{
    PipPromotePanelNow(ctl, pd);
    [ctl release];
  });
}""",
    """// [S] PipPromotePanel（0x75618 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言
// （desc [S] "PiP promotion must run on main" 0xb6118 + 签名串
// "void PipPromotePanel(ZcPipController *__strong)" 0xaeb0a——NSAssert 面，日志代中止）
// → PipStackPromoteImmediately（先提升！栈内无此面板则整体放弃）→ hasPresentedFrame
// 门（[S] "PiP promotion withheld: no frame presented yet" 0xaeb59）→ panel 非空 →
// [panel orderFrontRegardless]。旧稿 frame 门在提升前=次序差勘正（官方未呈帧面板
// 仍提升、仅不 orderFront；"promoted by pointer-down" 文案不在本函数——它在
// PipSchedulePromotePanel 块尾）。
static void PipPromotePanelNow(DroraPipController *ctl) {
  if (![NSThread isMainThread]) {
    PipLog("PiP promotion must run on main");  // [S] 0xb6118
    PipLog("void PipPromotePanel(DroraPipController *__strong)");  // [S] 0xaeb0a 签名串
    return;
  }
  bool promoted = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    promoted = PipStackPromoteImmediatelyUnlocked(ctl);
  }
  if (!promoted) return;
  if (![ctl hasPresentedFrameFlag]) {
    PipLog("PiP promotion withheld: no frame presented yet");  // [S] 0xaeb59
    return;
  }
  NSPanel *panel = [ctl panel];
  if (panel == nil) return;
  [panel orderFrontRegardless];
}
// [S] PipStackPromoteImmediately（0x8f450 [E] 逐条）：锁内查 ctl → 不在栈 → false；
// 在（且非 front——begin==found 时零移动仍 true）→ erase(found, end) 截尾 +
// insert(begin, ctl) → true
static bool PipStackPromoteImmediatelyUnlocked(DroraPipController *ctl) {
  bool found = false;
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾（其下栈成员一并移除）
      found = true;
      break;
    }
  }
  if (found) g_pipPanels.insert(g_pipPanels.begin(), ctl);
  return found;
}
// [S] PipSchedulePromotePanel(ZcPipController*, unsigned long long)（0x7ae40 [E] 逐条
// 重写）：先 PipStackPromoteImmediately(ctl)——false（不在栈）直接回；true →
// dispatch_async(main) 块（0x90534 [E] 逐条）：锁内重查在栈 → running →
// acceptsInteractionVisibilityEpoch:epoch（块捕获第二参）→ !isGroupHiddenFlag →
// 锁内取栈 front==ctl → [panel orderFrontRegardless] → 尾
// [S] "PiP panel promoted by pointer-down wid=%u"（0xaeca9——日志恒发，panel 空仅跳过
// orderFront）
static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch) {
  if (ctl == nil) return;
  [ctl retain];
  bool promoted = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    promoted = PipStackPromoteImmediatelyUnlocked(ctl);
  }
  if (!promoted) {
    [ctl release];
    return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    bool inStack = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContainsCtl(ctl); }
    if (!inStack) { [ctl release]; return; }
    if (![ctl isRunningFlag]) { [ctl release]; return; }
    if (![ctl acceptsInteractionVisibilityEpoch:visibilityEpoch]) { [ctl release]; return; }
    if ([ctl isGroupHiddenFlag]) { [ctl release]; return; }
    bool isFront = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); isFront = !g_pipPanels.empty() && g_pipPanels.front() == ctl; }
    if (!isFront) { [ctl release]; return; }
    NSPanel *panel = [ctl panel];
    if (panel != nil) [panel orderFrontRegardless];
    PipLog("PiP panel promoted by pointer-down wid=%u", [ctl windowId]);  // [S] 0xaeca9
    [ctl release];
  });
}""",
)

# ================================================================ A7 DismissPanel 守卫
edit(
    "A7-dismiss-guard",
    """  if ([NSThread isMainThread]) {
    // [S] "PiP panel dismissal must run on main" 0xaec42 为官方非主线程断言文案（本路径
    // 恒主线程——close 按钮事件仅在主线程到达，此处不重复记录）
    PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);  // [S] 0xaec67""",
    """  if ([NSThread isMainThread]) {
    PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);  // [S] 0xaec67""",
)
edit(
    "A7-dismiss-guard-offmain",
    """  } else {
    dispatch_async(dispatch_get_main_queue(), ^{
      PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);
      [ctl stopOnUI];
      [ctl release];
    });
  }
}""",
    """  } else {
    // [S] "PiP panel dismissal must run on main" 0xaec42/0xb61f8（官方 NSAssert
    // handleFailureInFunction 面——本仓日志代中止后仍走主队列停面）
    PipLog("PiP panel dismissal must run on main");
    PipLog("void PipDismissPanel(DroraPipController *__strong)");  // [S] 0xaec12 签名串
    dispatch_async(dispatch_get_main_queue(), ^{
      PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);
      [ctl stopOnUI];
      [ctl release];
    });
  }
}""",
)

# ================================================================ A8-A14 守卫文案逐字（7 处）
edit(
    "A8-guard-testpanel-move",
    """    PipLog("PiP test panel moves must run on main");  // [I] 官方 NSAssert 代中止""",
    """    PipLog("PiP test panel move must run on main");  // [S] 0xad909/0xb5e78（单数 move）""",
)
edit(
    "A9-guard-geometry-refresh",
    """    PipLog("PiP geometry cancel gesture must run on the main thread");""",
    """    PipLog("PiP external geometry refresh must run on main");  // [S] 0xad57f/0xb5df8""",
)
edit(
    "A10-guard-race-fixture",
    """- (BOOL)simulateUserInputDisableReleaseRace {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulateUserInputDisableReleaseRace {
  if (![NSThread isMainThread]) { PipLog("PiP interaction race fixture must run on main"); return NO; }  // [S] 0xadb5a/0xb5ed8""",
)
edit(
    "A11-guard-reservation-fixture",
    """- (BOOL)simulateSyntheticReservationInterleaving {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulateSyntheticReservationInterleaving {
  if (![NSThread isMainThread]) { PipLog("PiP reservation interleaving fixture must run on main"); return NO; }  // [S] 0xadbc4/0xb5ef8""",
)
edit(
    "A12-guard-foreign-fixture",
    """- (BOOL)simulateForeignContinuationPassThrough {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulateForeignContinuationPassThrough {
  if (![NSThread isMainThread]) { PipLog("PiP foreign continuation fixture must run on main"); return NO; }  // [S] 0xadc34/0xb5f18""",
)
edit(
    "A13-guard-persistent-fixture",
    """- (BOOL)simulatePersistentCaptureFailures {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulatePersistentCaptureFailures {
  if (![NSThread isMainThread]) { PipLog("PiP persistent capture failure fixture must run on main"); return NO; }  // [S] 0xadc9b/0xb5f38""",
)
edit(
    "A14-guard-admission-fixture",
    """- (BOOL)simulateSyntheticAdmissionTimeoutFencing {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulateSyntheticAdmissionTimeoutFencing {
  if (![NSThread isMainThread]) { PipLog("PiP admission-timeout fixture must run on main"); return NO; }  // [S] 0xadd0f/0xb5f58""",
)
edit(
    "A15-guard-drain-fixture",
    """- (BOOL)simulateTimeoutDrainRecovery {
  if (![NSThread isMainThread]) { PipLog("PiP simulate hook must run on the main thread"); return NO; }""",
    """- (BOOL)simulateTimeoutDrainRecovery {
  if (![NSThread isMainThread]) { PipLog("PiP timeout drain fixture must run on main"); return NO; }  // [S] 0xadd6e/0xb5f78""",
)
edit(
    "A16-guard-testpanel-start",
    """    PipLog("PiP interaction test panel must start on the main thread");""",
    """    PipLog("PiP interaction test panel must start on main");  // [S] 0xae2d7/0xb60d8""",
)
edit(
    "A17-guard-stop",
    """    PipLog("PiP stop must run on the main thread");  // [I] 断言文案（官方行号段）""",
    """    PipLog("PiP UI must stop on the main thread");  // [S] 0xae4ed/0xb60f8（与 stopOnUI 同串）""",
)
edit(
    "A18-guard-legacy-start",
    """    PipLog("PiP legacy start must run on main");  // [I] 断言文案（官方 0x8222 段行号）""",
    """    PipLog("PiP UI must start on the main thread");  // [S] 0xae25b/0xb60b8（官方 0x81600
    // ref——三个 start 方法共用同一断言串）""",
)
edit(
    "A19-guard-verified-start",
    """    PipLog("PiP verified start must run on main");  // [I] 断言文案（官方 0x8305 段行号）""",
    """    PipLog("PiP UI must start on the main thread");  // [S] 0xae25b/0xb60b8（官方 0x81c54/
    // 0x82128 ref——startWithVerifiedWindowId/Window 与 legacy start 共用同一串）""",
)

# ================================================================ A20 PipStartPanel verified 主线程守卫
edit(
    "A20-startpanel-main-guard",
    """  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (![NSThread isMainThread]) {
    [ctl release];""",
    """  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (![NSThread isMainThread]) {
    PipLog("PiP UI must start on the main thread");  // [S] 0xae25b/0xb60b8
    [ctl release];""",
)

# ================================================================ A21 legacy stall 路径
edit(
    "A21-legacy-stall",
    """  int64_t nowNs = PipSteadyNs();
  int idle = 0;
  if (!_captureInFlight.compare_exchange_strong(idle, 1)) return;  // [E] +0x50
  int64_t lastSched = _lastCaptureScheduleTimeNs.load();""",
    """  int64_t nowNs = PipSteadyNs();
  int idle = 0;
  if (!_captureInFlight.compare_exchange_strong(idle, 1)) {
    // [S] 官方 in-flight 抢占失败路径（0x736dc cmp w9 → 0x737a0-0x73800）：主队列块
    // （block_invoke 0x73828 [E] 逐条）= 锁内查 ctl 在栈 → acceptsGeneration →
    // [S] "legacy capture stalled; stopping wid=%u"（0xace15）→ [ctl stop] →
    // PipStackRemove。旧稿静默 return=缺路径补齐
    [self retain];
    dispatch_async(dispatch_get_main_queue(), ^{
      bool inStack = false;
      { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContainsCtl(self); }
      if (inStack && [self acceptsGeneration:gen]) {
        PipLog("legacy capture stalled; stopping wid=%u", [self windowId]);  // [S] 0xace15
        [self stop];
        PipStackRemoveCtl(self);
      }
      [self release];
    });
    return;
  }
  int64_t lastSched = _lastCaptureScheduleTimeNs.load();""",
)

# ================================================================ A22 StopAllPanels reason
edit(
    "A22-stopall-reason",
    """// [S] PipStopAllPanels(reason)（断言 0xaed2e；"PiP stack cleared (%zu panels, %s)" 0xaed4c）
static void PipStopAllPanelsOnUI() {
  std::vector<DroraPipController *> locals;
  size_t n = 0;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
    n = locals.size();
    g_pipPublishedBounds.clear();
  }
  if (![NSThread isMainThread]) PipLog("PiP stop-all must run on main");  // [S] 0xaed2e
  PipLog("PiP stack cleared (%zu panels, %s)", n, "pip_stop_all");  // [S] 0xaed4c（reason [I]）
  for (DroraPipController *ctl : locals) {
    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });
    [ctl release];
  }
}""",
    """// [S] PipStopAllPanels(const char *reason)（0x833d0 [E] 逐条，批次 a2-pip-batch10）：
// 主线程断言（desc [S] "PiP stop-all must run on main" 0xaed2e/0xb6218 + 签名串
// "void PipStopAllPanels(const char *)" 0xaed0a——NSAssert 面，日志代中止）→ 锁内
// 复制栈+清栈+published bounds 表整体清（0xbc6f8-0xbc710 哈希桶链析构 [E]）→ 解锁 →
// 逐面板 [ctl stop] → 栈非空才 [S] "PiP stack cleared (%zu panels, %s)"
// （0xaed4c；%s=reason 逐字——pip_stop/pip_set_enabled(off)/pip_dismiss/
// interaction test panel/legacy start [S] 各调用点）。旧稿恒日志+固定 reason=
// 文案与空栈形态差勘正
static void PipStopAllPanelsOnUI(const char *reason) {
  std::vector<DroraPipController *> locals;
  size_t n = 0;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
    n = locals.size();
    g_pipPublishedBounds.clear();
  }
  if (![NSThread isMainThread]) {
    PipLog("PiP stop-all must run on main");  // [S] 0xaed2e
    PipLog("void PipStopAllPanels(const char *)");  // [S] 0xaed0a NSAssert 签名串
  }
  for (DroraPipController *ctl : locals) {
    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });
    [ctl release];
  }
  if (n > 0) PipLog("PiP stack cleared (%zu panels, %s)", n, reason);  // [E] 0x834f0 空栈不记
}""",
)

# ================================================================ A23-A26 StopAll 调用点 reason
edit(
    "A23-stop-reason",
    """Napi::Value Mac_pipStop(const Napi::CallbackInfo &info) {
  (void)info;
  PipStopAllPanelsOnUI();  // [S] pip_stop / PipStopAllPanels
  return Napi::Boolean::New(info.Env(), true);  // [E] 恒 true
}""",
    """Napi::Value Mac_pipStop(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipStop（0x87538）：主线程 → 0xbc6c0 stop latch 置 1（swpal）→
  // PipStopAllPanels("pip_stop" 0xae516)
  g_pipStopLatch = 1;
  PipStopAllPanelsOnUI("pip_stop");  // [S] 0xae516 reason 逐字
  return Napi::Boolean::New(info.Env(), true);  // [E] 恒 true
}""",
)
edit(
    "A24-dismiss-reason",
    """Napi::Value Mac_pipDismiss(const Napi::CallbackInfo &info) {
  (void)info;
  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipDismissed = true; }  // [E] 进程级粘性
  PipStopAllPanelsOnUI();  // [S] pip_dismiss
  return Napi::Boolean::New(info.Env(), true);
}""",
    """Napi::Value Mac_pipDismiss(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipDismiss（0x87664-0x87680）：0xbc670 dismissed=1 → 0xbc6c0 stop latch
  // swpal 1 → PipStopAllPanels("pip_dismiss" 0xaf029)
  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipDismissed = true; }  // [E] 进程级粘性
  g_pipStopLatch = 1;
  PipStopAllPanelsOnUI("pip_dismiss");  // [S] 0xaf029 reason 逐字
  return Napi::Boolean::New(info.Env(), true);
}""",
)
edit(
    "A25-setenabled-reasons",
    """  if (turnOn) {
    std::lock_guard<std::mutex> g(g_pipMutex);
    g_pipEnabled = true;
  } else {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      g_pipEnabled = false;  // [S] pip_set_enabled(off)
    }
    PipStopAllPanelsOnUI();  // [E] off 即关全部面板（running → false）
  }
  return Napi::Boolean::New(env, true);
}""",
    """  if (turnOn) {
    std::lock_guard<std::mutex> g(g_pipMutex);
    g_pipEnabled = true;
    g_pipDismissed = false;  // [E] 官方 0x852f4-0x852f8：setEnabled(true) 同步清
                             // dismissed(0xbc670)=0——enable 恢复含粘性拒解锁（旧稿缺）
  } else {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      g_pipEnabled = false;  // [S] 0xbc671
    }
    // [E] 官方 0x85304-0x8531c：0xbc6c0 stop latch 置 1 → PipStopAllPanels(
    // "pip_set_enabled(off)" 0xae596)
    g_pipStopLatch = 1;
    PipStopAllPanelsOnUI("pip_set_enabled(off)");  // [S] 0xae596 reason 逐字
  }
  return Napi::Boolean::New(env, true);
}""",
)
edit(
    "A26-testpanel-reason",
    """    g_pipTestPanelSerial.fetch_add(1);        // [E] 0xbcc6c0 ldadd 1（值未消费）
    PipStopAllPanelsOnUI();                   // [S] reason "interaction test panel\"""",
    """    g_pipTestPanelSerial.fetch_add(1);        // [E] 0xbcc6c0 ldadd 1（值未消费）
    PipStopAllPanelsOnUI("interaction test panel");  // [S] 0xae5c0 reason 逐字""",
)

# ================================================================ A27 stop latch 全局
edit(
    "A27-stop-latch-global",
    """static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive""",
    """static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive
// [S] PipGroupIsActive(NSString*)（0x874d8 [E] 逐条）：group 与 active 双非空 &&
// caseInsensitiveCompare==0
static bool PipGroupIsActiveStr(const std::string &group) {
  if (group.empty() || g_pipActiveGroup.empty()) return false;
  return caseInsensitiveEqual(group, g_pipActiveGroup);
}
// [S] PipClearTargetDismissalsForGroup(NSString*)（0x83bd8 [E] 逐条）：构造
// group+"|" 前缀（group nil → "|"）→ 锁内删除 dismissal 键中含该子串的条目
// （std::search 子串匹配；调用方 pip_begin_turn 0x849e0 / PipClearDismissed
// 0x8ab90 以 nil group=全删 / pip_is_interaction_ready 块 0x8389c）
static void PipClearTargetDismissalsForGroupStr(const std::string &group) {
  std::string needle = group + "|";  // [E] 0x83c84 append "|"（nil group → "|"）
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipTargetDismissals.erase(
      std::remove_if(g_pipTargetDismissals.begin(), g_pipTargetDismissals.end(),
                     [&](const std::string &k) {
                       return k.find(needle) != std::string::npos;  // [E] 子串含
                     }),
      g_pipTargetDismissals.end());
}
// [S] PipFindPanelForVerifiedPresentation(windowId, pid, bundle, group)
// （0x8693c [E] 逐条）：锁内扫栈——running && verified && presentationWindowId==
// windowId && expectedPid==pid && bundle 大小写不敏感 && groupKey 大小写不敏感。
// 旧稿 PipFindPanelUnlocked（windowId 键+精确匹配）为 pip_stop_target 族形态，
// verified 呈现保面板检索用本判据（VerifiedPipStartWorker::OnOK 0x914ac 消费）
static DroraPipController *PipFindPanelForVerifiedUnlocked(uint32_t wid, int32_t pid,
                                                           const std::string &bundle,
                                                           const std::string &group) {
  for (DroraPipController *ctl : g_pipPanels) {
    if (![ctl isRunningFlag]) continue;
    if (![ctl verifiedFlag]) continue;
    if ([ctl presentationWindowId] != wid) continue;
    if ([ctl expectedPid] != pid) continue;
    NSString *bid = [ctl expectedBundleIdOfPanel];
    if (!caseInsensitiveEqual(bundle, std::string([bid UTF8String] ?: ""))) continue;
    NSString *gk = [ctl groupKeyOfPanel];
    if (!caseInsensitiveEqual(group, std::string([gk UTF8String] ?: ""))) continue;
    return ctl;
  }
  return nullptr;
}""",
)

# ================================================================ A28 legacy dedup + StopAll("legacy start")
edit(
    "A28-legacy-dedup",
    """  size_t replacing = 0;
  DroraPipController *oldPanel = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (!g_pipEnabled) return false;   // [E] enabled=false → start 拒绝
    if (g_pipDismissed) return false;  // [E] dismissed 粘性 → start 拒绝（verified … skipped）
    if (verified && !PipResolveVerifiedIdentity(presentationWid, pid, bundle)) return false;
    if (!verified && !PipLegacyWindowExists(presentationWid)) return false;  // [E] BAD wid false
    if (PipIsTargetDismissedUnlocked(presentationWid, pid, group)) return false;  // [S] 跳过
    // [E] 2026-11-20 复测：官方替换键=windowId（legacy(pid=0) 面板被同 wid 的 verified
    // start 替换——verifiedAsync 后官方 stack 仍 1；三元组精确匹配仅用于 stopTarget）
    for (DroraPipController *p : g_pipPanels) {
      if ([p windowId] == presentationWid) {
        PipStackRemoveUnlockedKeepPublished(p);
        replacing = 1;
        oldPanel = p;  // 锁外停面：stopOnUI 尾部要再锁 g_pipMutex（清 published bounds），
        break;         // 持锁同步调 stopOnUI = 非递归 mutex 自锁（2026-11-20 探针死锁实证）
      }
    }
  }
  if (oldPanel != nullptr) {
    PipRunOnMainSync(^{ [oldPanel stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层
    [oldPanel release];
  }
  if (!verified) PipLog("pip_start wid=%u verified=0 replacing=%zu", presentationWid, replacing);  // [S]""",
    """  size_t replacing = 0;
  DroraPipController *oldPanel = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (!g_pipEnabled) return false;   // [E] enabled=false → start 拒绝
    if (g_pipDismissed) return false;  // [E] dismissed 粘性 → start 拒绝（verified … skipped）
    if (verified && !PipResolveVerifiedIdentity(presentationWid, pid, bundle)) return false;
    if (!verified && !PipLegacyWindowExists(presentationWid)) return false;  // [E] BAD wid false
    if (PipIsTargetDismissedUnlocked(presentationWid, pid, group)) return false;  // [S] 跳过
    if (!verified) {
      // [E] 官方 PipStartLegacy block dedup 门（0x90828-0x90868 [E] 逐条）：栈 front
      // running && windowId==wid && !verified && stackCount==1 → 早退 true（旧面板
      // 原样保留——不重建；旧稿同窗替换=形态差勘正，panel_window_id 官方不变）
      if (!g_pipPanels.empty() && g_pipPanels.size() == 1) {
        DroraPipController *front = g_pipPanels.front();
        if (front != nullptr && [front isRunningFlag] &&
            [front windowId] == presentationWid && ![front verifiedFlag])
          return true;
      }
      replacing = g_pipPanels.size();  // [S] 0x90884-0x9090：replacing=PipStackCount()（停面前读）
    } else {
      // [E] 2026-11-20 复测：官方替换键=windowId（legacy(pid=0) 面板被同 wid 的 verified
      // start 替换——verifiedAsync 后官方 stack 仍 1；三元组精确匹配仅用于 stopTarget）
      for (DroraPipController *p : g_pipPanels) {
        if ([p windowId] == presentationWid) {
          PipStackRemoveUnlockedKeepPublished(p);
          replacing = 1;
          oldPanel = p;  // 锁外停面：stopOnUI 尾部要再锁 g_pipMutex（清 published bounds），
          break;         // 持锁同步调 stopOnUI = 非递归 mutex 自锁（2026-11-20 探针死锁实证）
        }
      }
    }
  }
  if (oldPanel != nullptr) {
    PipRunOnMainSync(^{ [oldPanel stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层
    [oldPanel release];
  }
  if (!verified) {
    PipLog("pip_start wid=%u verified=0 replacing=%zu", presentationWid, replacing);  // [S] 0xaecd3
    // [E] 官方 PipStartLegacy block 0x9089c-0x908a0：PipStopAllPanels("legacy start"
    // 0xaecfd)——legacy 启动先清全栈（同窗 dedup 已早退；旧稿仅同窗替换=多面板栈
    // 形态差勘正：官方双 legacy 面板栈恒 1）
    PipStopAllPanelsOnUI("legacy start");  // [S] 0xaecfd reason 逐字
  }""",
)

# ================================================================ A29 PushFront 调用点（victim 出参）
edit(
    "A29-pushfront-caller-startpanel",
    """  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl);  // [S] PipStackPushFront（front=lead；cap=4 [E]）
  }
  if (!ok) [ctl release];""",
    """  DroraPipController *evicted = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl, &evicted);  // [S] PipStackPushFront（0x88808 官方链）
  }
  if (evicted != nullptr) {
    // [E] 官方 0x88c04-0x88c14：解锁后 cap 日志 + [victim stop]（同步——本路径恒主线程）
    PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
    [evicted stopOnUI];
    [evicted release];
  }
  if (!ok) [ctl release];""",
)
edit(
    "A29-pushfront-caller-testpanel",
    """    if (started) {
      { std::lock_guard<std::mutex> g(g_pipMutex); PipStackPushFrontUnlocked(ctl); }
      [ctl scheduleInteractionReadinessDeadline];""",
    """    if (started) {
      DroraPipController *evicted = nullptr;
      { std::lock_guard<std::mutex> g(g_pipMutex); PipStackPushFrontUnlocked(ctl, &evicted); }
      if (evicted != nullptr) {
        PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
        [evicted stopOnUI];
        [evicted release];
      }
      [ctl scheduleInteractionReadinessDeadline];""",
)
edit(
    "A29-pushfront-caller-setactivegroup",
    """  for (DroraPipController *ctl : locals) {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackPushFrontUnlocked(ctl);
    }
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  }""",
    """  for (DroraPipController *ctl : locals) {
    DroraPipController *evicted = nullptr;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackPushFrontUnlocked(ctl, &evicted);
    }
    if (evicted != nullptr) {
      PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
      PipRunOnMainSync(^{ [evicted stopOnUI]; return true; });
      [evicted release];
    }
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  }""",
)

# ================================================================ A30 promote 调用点（epoch 参）
edit(
    "A30-promote-callsite-down",
    """    // down 命中面板 → 提升为 lead（[S] "PiP panel promoted by pointer-down wid=%u"）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, YES);
    }""",
    """    // down 命中面板 → 提升为 lead（官方 0x79b1x 族传 visibilityEpoch [E]——
    // PipSchedulePromotePanel(ctl, epoch)，第二参非 BOOL）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());
    }""",
)
edit(
    "A30-promote-callsite-pointer",
    """- (void)notePointerDownOnPanel {
  PipSchedulePromotePanel(self, YES);  // [S] PipSchedulePromotePanel(ctl, byPointerDown)
}""",
    """- (void)notePointerDownOnPanel {
  // [S] PipSchedulePromotePanel(ctl, visibilityEpoch)（官方 0x7ae40——第二参为 epoch）
  PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());
}""",
)

# ================================================================ A31 stopTarget 官方判据 + 日志
edit(
    "A31-stoptarget-rewrite",
    """  // [E] 命中 verified 面板即关；legacy 面板 pid=0 不命中不关；无面板/不命中恒 true
  uint32_t wid = info[0].As<Napi::Number>().Uint32Value();
  int32_t pid = info[1].As<Napi::Number>().Int32Value();
  std::string bundle = info[2].As<Napi::String>().Utf8Value();
  DroraPipController *victim = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    victim = PipFindPanelUnlocked(wid, pid, bundle);
    if (victim != nullptr) PipStackRemoveUnlockedKeepPublished(victim);
  }
  if (victim != nullptr) {
    PipRunOnMainSync(^{ [victim stopOnUI]; return true; });  // [S] pip_stop_target … stopped=%d
    [victim release];
  }
  return Napi::Boolean::New(env, true);
}""",
    """  // [E] 官方 pip_stop_target block（0x8421c [E] 逐条，批次 a2-pip-batch10）：
  // 锁内复制栈 → 逐面板：running 门 → wid!=0 时 windowId/presentationWindowId/
  // actualWindowId 三者任一==wid 即命中（0x842d4/0x842e8/0x842fc 三连比对）→
  // pid>=1 时 expectedPid==pid → bundle 非空时 caseInsensitiveCompare==0 → 命中：
  // 首次命中 ldaddal 0xbc6c0（stop latch）→ [ctl stop] → PipStackRemove（截尾）→
  // stopped 计数 → 循环外 stopped>0 时 [S] "pip_stop_target wid=%u pid=%d
  // stopped=%d"（0xae52b）。旧稿 windowId 单键+精确 bundle+无日志=判据差勘正
  uint32_t wid = info[0].As<Napi::Number>().Uint32Value();
  int32_t pid = info[1].As<Napi::Number>().Int32Value();
  std::string bundle = info[2].As<Napi::String>().Utf8Value();
  std::vector<DroraPipController *> victims;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (DroraPipController *ctl : g_pipPanels) {
      if (![ctl isRunningFlag]) continue;
      bool widHit = false;
      if (wid != 0) {
        widHit = [ctl windowId] == wid || [ctl presentationWindowId] == wid ||
                 [ctl actualWindowId] == wid;
      }
      if (!widHit) continue;
      if (pid >= 1 && [ctl expectedPid] != pid) continue;
      if (!bundle.empty() &&
          !caseInsensitiveEqual(bundle, std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: "")))
        continue;
      victims.push_back(ctl);
    }
    for (DroraPipController *victim : victims) PipStackRemoveUnlockedKeepPublished(victim);
  }
  if (!victims.empty()) g_pipStopLatch = 1;  // [E] 首次命中 ldaddal 0xbc6c0
  for (DroraPipController *victim : victims) {
    PipRunOnMainSync(^{ [victim stopOnUI]; return true; });
    [victim release];
  }
  if (!victims.empty())
    PipLog("pip_stop_target wid=%u pid=%d stopped=%d", wid, pid, (int)victims.size());  // [S] 0xae52b
  return Napi::Boolean::New(env, true);
}""",
)

# ================================================================ A32 begin_turn/clearDismissed 组清理
edit(
    "A32-beginturn-groupclear",
    """    Napi::TypeError::New(env, "pipBeginTurn requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  std::vector<DroraPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (DroraPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }""",
    """    Napi::TypeError::New(env, "pipBeginTurn requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 pip_begin_turn block 0x849e0：PipClearTargetDismissalsForGroup(group)——
  // turn 开始解除该组的 per-target 粘性拒（旧稿缺=跨 turn 拒绝残留形态差）
  PipClearTargetDismissalsForGroupStr(group);
  std::vector<DroraPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (DroraPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }""",
)
edit(
    "A32-cleardismissed-helper",
    """Napi::Value Mac_pipClearDismissed(const Napi::CallbackInfo &info) {
  (void)info;
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipDismissed = false;         // [E] 恢复 start
  g_pipTargetDismissals.clear();  // [S] PipClearTargetDismissalsForGroup 全清
  return Napi::Boolean::New(info.Env(), true);
}""",
    """Napi::Value Mac_pipClearDismissed(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipClearDismissed（0x8ab60 [E] 逐条）：主线程 → dismissed(0xbc670)=0 →
  // PipClearTargetDismissalsForGroup(nil)（nil → "|" 子串=全删，与 clear() 等价）
  g_pipDismissed = false;  // [E] 恢复 start
  PipClearTargetDismissalsForGroupStr(std::string());  // [S] 官方 nil group 同构
  return Napi::Boolean::New(info.Env(), true);
}""",
)

# ================================================================ A33 Worker OnOK 生命周期
edit(
    "A33-worker-execute",
    """    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      gateOk_ = g_pipEnabled && !g_pipDismissed &&
                !PipIsTargetDismissedUnlocked(wid_, pid_, group_) &&
                PipResolveVerifiedIdentity(wid_, pid_, bundle_);
    }
    if (gateOk_) PipSCKResolveSCWindow(wid_, pid_, bundle_, &scWindow_);""",
    """    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      stopLatchAtExecute_ = g_pipStopLatch;  // [E] 0x91384 比对源捕获（OnOK generation 字段）
      dismissedByTarget_ = PipIsTargetDismissedUnlocked(wid_, pid_, group_);
      gateOk_ = g_pipEnabled && !g_pipDismissed && !dismissedByTarget_ &&
                PipResolveVerifiedIdentity(wid_, pid_, bundle_);
    }
    if (gateOk_) PipSCKResolveSCWindow(wid_, pid_, bundle_, &scWindow_);""",
)
edit(
    "A33-worker-onok",
    """  void OnOK() override {
    // OnOK 跑在 JS 线程=宿主主线程：此处才允许 NSWindow 实例化（官方 VerifiedPipStartWorker
    // 的 OnOK→主线程 presentation 同构）
    id scWindow = scWindow_;
    scWindow_ = nil;
    id scFilter = nil;
    if (scWindow != nil) {
      scFilter = [[[SCContentFilter alloc]
          initWithDesktopIndependentWindow:scWindow] autorelease];
    }
    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, width_, height_,
                                       group_, true, scWindow, scFilter);
    if (scWindow != nil) [scWindow release];  // worker 解析持有（[w retain]）
    deferred_.Resolve(Napi::Boolean::New(Env(), ok));
  }""",
    """  void OnOK() override {
    // OnOK 跑在 JS 线程=宿主主线程：此处才允许 NSWindow 实例化（官方 VerifiedPipStartWorker
    // 的 OnOK→主线程 presentation 同构）
    // [S] 官方 OnOK 完成断言（0x91918，desc [S] "verified PiP completion must run
    // on the main thread" 0xaeef2/0xb6238——NSAssert 面，日志代中止；OnOK 恒主线程）
    if (![NSThread isMainThread]) {
      PipLog("verified PiP completion must run on the main thread");
      deferred_.Resolve(Napi::Boolean::New(Env(), false));
      return;
    }
    // [S] OnOK 头日志（0x9139c [E] 逐条六字段）：presentation/actual/target(解析目标
    // 非空)/main/before_deadline/generation(=stop latch 未变——0x91384 ldapr 0xbc6c0
    // 与 worker 捕获值比对)。deadline：官方 ctor 携 steady_clock time_point（0x90bac），
    // 本仓 JS 面无该参数——恒 1（worker 链先于任何超时完成）[I]
    PipLog("verified worker complete presentation=%u actual=%u target=%d main=%d "
           "before_deadline=%d generation=%d",  // [S] 0xaedd8 逐字
           wid_, actualWid_, (int)(scWindow_ != nil ? 1 : 0),
           (int)([NSThread isMainThread] ? 1 : 0), 1,
           (int)(stopLatchAtExecute_ == g_pipStopLatch ? 1 : 0));
    if (gateOk_ && dismissedByTarget_) {
      // [S] per-target 粘性拒路径（0x91480 [E]）："verified pip presentation
      // dismissed; skipping presentation=%u actual=%u pid=%d"（0xaef26）
      PipLog("verified pip presentation dismissed; skipping presentation=%u actual=%u pid=%d",
             wid_, actualWid_, pid_);
      deferred_.Resolve(Napi::Boolean::New(Env(), false));
      return;
    }
    id scWindow = scWindow_;
    scWindow_ = nil;
    if (gateOk_) {
      // [E] OnOK 0x914ac-0x91618：已有同身份面板（PipFindPanelForVerifiedPresentation
      // 官方判据）→ refreshVerifiedCompositeWindow:actualWindowId: 保面板；失败仅
      // [S] "verified composite refresh failed; preserving presentation=%u
      // actual=%u"（0xaef75）日志并保留旧面板（resolve true=呈现继续 [I]）
      DroraPipController *existing = nullptr;
      {
        std::lock_guard<std::mutex> g(g_pipMutex);
        existing = PipFindPanelForVerifiedUnlocked(wid_, pid_, bundle_, group_);
      }
      if (existing != nullptr) {
        bool refreshed = [existing refreshVerifiedCompositeWindow:scWindow
                                                   actualWindowId:actualWid_] != NO;
        if (!refreshed)
          PipLog("verified composite refresh failed; preserving presentation=%u actual=%u",
                 wid_, actualWid_);  // [S] 0xaef75
        if (scWindow != nil) [scWindow release];
        deferred_.Resolve(Napi::Boolean::New(Env(), true));
        return;
      }
    }
    id scFilter = nil;
    if (scWindow != nil) {
      scFilter = [[[SCContentFilter alloc]
          initWithDesktopIndependentWindow:scWindow] autorelease];
    }
    if (gateOk_ && PipStackCountState() == 0) {
      // [S] 0x9171c-0x91724 / 0x91854-0x9185c：PipStopAllPanels("verified start
      // (singleton)" / "verified fallback start (singleton)")——reason 文案面还原。
      // 前置门 0x91710 ldapr 比对未全解（寄存器复用），非空栈挂载与 [E] 探针 #29
      // （官方双 verified 面板 stack=2）矛盾 → 空栈限定挂载（n=0 无可观测行为，
      // 见 batches/a2-pip-batch10.md 遗留）
      PipStopAllPanelsOnUI(scWindow != nil ? "verified fallback start (singleton)"
                                           : "verified start (singleton)");
    }
    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, width_, height_,
                                       group_, true, scWindow, scFilter);
    if (scWindow != nil) [scWindow release];  // worker 解析持有（[w retain]）
    if (ok) {
      // [S] 0x917b0（readiness deadline 后）："verified pip stacked presentation=%u
      // actual=%u pid=%d generation=%llu panels=%zu"（0xaefd8）——generation=全局计数器
      PipLog("verified pip stacked presentation=%u actual=%u pid=%d generation=%llu panels=%zu",
             wid_, actualWid_, pid_, (unsigned long long)g_pipGenerationCounter,
             PipStackCountState());
    }
    deferred_.Resolve(Napi::Boolean::New(Env(), ok));
  }""",
)
edit(
    "A33-worker-members",
    """  bool gateOk_ = false;
  id scWindow_ = nil;  // worker 解析的 SCWindow（MRR：OnOK 消费后 release）
};""",
    """  bool gateOk_ = false;
  bool dismissedByTarget_ = false;  // [E] per-target 粘性拒（OnOK 0x91480 日志门）
  uint8_t stopLatchAtExecute_ = 0;  // [E] 0xbc6c0 捕获（OnOK generation 字段比对）
  id scWindow_ = nil;  // worker 解析的 SCWindow（MRR：OnOK 消费后 release）
};""",
)

# ================================================================ A33b 旧 PipFindPanelUnlocked 移除（A31 后无调用方）
edit(
    "A33b-remove-old-finder",
    """// [S] PipFindPanelForVerifiedPresentation(windowId, pid, bundleId, group)
static DroraPipController *PipFindPanelUnlocked(uint32_t wid, int32_t pid, const std::string &bundle) {
  for (DroraPipController *ctl : g_pipPanels) {
    if ([ctl windowId] == wid && [ctl expectedPid] == pid &&
        bundle == std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: ""))
      return ctl;
  }
  return nullptr;
}
// verified 身份解析（官方走 SCWindow；此处 CGWindowList+NSRunningApplication 等价身份三元组，""",
    """// （旧 PipFindPanelUnlocked 已随 A31 stopTarget 官方判据重写移除——官方无此函数，
// stopTarget 块内联扫描（0x8421c）、verified 检索走 PipFindPanelForVerifiedUnlocked）
// verified 身份解析（官方走 SCWindow；此处 CGWindowList+NSRunningApplication 等价身份三元组，""",
)

# ================================================================ A34 setGroupHidden:NO → PipPromotePanel（官方 0x75320 调用点）
edit(
    "A34-setgrouphidden-promote",
    """  } else if (!_taskCompleted) {
    PipLog("PiP group shown");  // [S]
    [_panel orderFrontRegardless];
    PipPumpMainTick();
  }
}""",
    """  } else if (!_taskCompleted) {
    PipLog("PiP group shown");  // [S]
    [_panel orderFrontRegardless];
    PipPumpMainTick();
    // [E] 官方 setGroupHidden: 0x75320 尾调用 PipPromotePanel——组恢复显示即提升该面板
    PipPromotePanelNow(self);
  }
}""",
)

# ================================================================ A35 ivar 真缺族补齐
edit(
    "A34-ivar-block",
    """  std::atomic<int> _captureInFlight;              // [E] +0x50：截帧 in-flight 门
  std::atomic<int> _pendingPresentations;         // [S] "budget exhausted" pending 计数""",
    """  std::atomic<int> _captureInFlight;              // [E] +0x50：截帧 in-flight 门
  std::atomic<int> _pendingPresentations;         // [S] "budget exhausted" pending 计数
  // —— [批次 a2-pip-batch10] 官方 _interaction* ivar 真缺族补齐（otool -oV 60 项
  //    甄别：41 项已由 C++ 成员异名承载（形态差），以下 19 项为状态真缺失——按官方
  //    反汇编写点接线；消费方（注入握手/外部 monitor）不在本仓→簿记承载 [I]）——
  std::atomic<uint8_t> _interactionEverReady;     // [S] _interactionEverReady（commit 置 1）
  std::atomic<uint8_t> _interactionDragging;      // [S] +0x168（down 置 1/up 清 0）
  std::atomic<uint8_t> _interactionDraining;      // [S] +0x169（tap 失活排空置 1）
  int64_t _interactionDrainStartedTimeNs;         // [S] _interactionDrainStartedTimeNs
  int64_t _interactionDrainLastEventTimeNs;       // [S] _interactionDrainLastEventTimeNs
  uint8_t _interactionDrainCheckPending;          // [S] _interactionDrainCheckPending
  uint8_t _interactionDispatchPending;            // [S] _interactionDispatchPending
  CGPoint _interactionLastPoint;                  // [S] _interactionLastPoint
  CGPoint _interactionGestureStartPoint;          // [S] _interactionGestureStartPoint
  CGPoint _interactionGestureGrabOffset;          // [S] _interactionGestureGrabOffset
  CGSize _interactionGesturePanelSize;            // [S] _interactionGesturePanelSize
  int32_t _interactionGestureSourcePid;           // [S] _interactionGestureSourcePid
  uint64_t _interactionGestureSourceUserData;     // [S] _interactionGestureSourceUserData
  uint8_t _interactionGestureTrustedLocalSynthetic;  // [S] …TrustedLocalSynthetic
  uint32_t _interactionGestureUnderlyingWindowId;    // [S] …GestureUnderlyingWindowId
  uint64_t _interactionGestureVisibilityEpochSlot;   // [S] …GestureVisibilityEpoch
  uint8_t _interactionReleaseHandoffValid;        // [S] _interactionReleaseHandoff 族 7 项
  uint64_t _interactionReleaseHandoffGeneration;
  uint64_t _interactionReleaseHandoffVisibilityEpoch;
  CGPoint _interactionReleaseHandoffPoint;
  CGRect _interactionReleaseHandoffBounds;
  uint32_t _interactionReleaseHandoffUnderlyingWindowId;
  int64_t _interactionReleaseHandoffTimeNs;
  uint64_t _interactionSyntheticReservationGeneration;   // [S] 预约世代/epoch/序号
  uint64_t _interactionSyntheticReservationVisibilityEpoch;
  uint64_t _interactionSyntheticReservationRequestSerial;""",
)

# ================================================================ A35 ivar 接线：init 清零
edit(
    "A35-ivar-init",
    """  _captureInFlight.store(0);
  _pendingPresentations.store(0);""",
    """  _captureInFlight.store(0);
  _pendingPresentations.store(0);
  // [批次 a2-pip-batch10] 真缺族清零（官方 init 逐槽清零同构）
  _interactionEverReady.store(0);
  _interactionDragging.store(0);
  _interactionDraining.store(0);
  _interactionDrainStartedTimeNs = 0;
  _interactionDrainLastEventTimeNs = 0;
  _interactionDrainCheckPending = 0;
  _interactionDispatchPending = 0;
  _interactionLastPoint = CGPointZero;
  _interactionGestureStartPoint = CGPointZero;
  _interactionGestureGrabOffset = CGPointZero;
  _interactionGesturePanelSize = CGSizeZero;
  _interactionGestureSourcePid = 0;
  _interactionGestureSourceUserData = 0;
  _interactionGestureTrustedLocalSynthetic = 0;
  _interactionGestureUnderlyingWindowId = 0;
  _interactionGestureVisibilityEpochSlot = 0;
  _interactionReleaseHandoffValid = 0;
  _interactionReleaseHandoffGeneration = 0;
  _interactionReleaseHandoffVisibilityEpoch = 0;
  _interactionReleaseHandoffPoint = CGPointZero;
  _interactionReleaseHandoffBounds = CGRectZero;
  _interactionReleaseHandoffUnderlyingWindowId = 0;
  _interactionReleaseHandoffTimeNs = 0;
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;""",
)

# ================================================================ A36 ivar 接线：handle down/drag/drain
edit(
    "A36-handle-down",
    """  if (event == nullptr) return nullptr;
  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac
  if (type == (int)kCGEventLeftMouseDown) {""",
    """  if (event == nullptr) return nullptr;
  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac
  {
    // [批次 a2-pip-batch10] 官方 ivar 簿记（[S] _interactionLastPoint/_interactionDrain*）
    std::lock_guard<std::mutex> g(_interactionMutex);
    _interactionLastPoint = loc;
    int64_t nowNs = PipSteadyNs();
    if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = nowNs;
    _interactionDrainLastEventTimeNs = nowNs;
  }
  if (type == (int)kCGEventLeftMouseUp) {
    // [S] 官方 up 分支（0x79 释放交接族）：dragging 清 0 + drain 时戳推进
    std::lock_guard<std::mutex> g(_interactionMutex);
    _interactionDragging.store(0);
    _interactionDrainLastEventTimeNs = PipSteadyNs();
    return event;
  }
  if (type == (int)kCGEventLeftMouseDown) {""",
)
edit(
    "A36-handle-down-dragging",
    """    // down 命中面板 → 提升为 lead（官方 0x79b1x 族传 visibilityEpoch [E]——
    // PipSchedulePromotePanel(ctl, epoch)，第二参非 BOOL）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());
    }""",
    """    // down 命中面板 → 提升为 lead（官方 0x79b1x 族传 visibilityEpoch [E]——
    // PipSchedulePromotePanel(ctl, epoch)，第二参非 BOOL）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height) {
        {
          // [S] 官方 down 命中置 _interactionDragging=1（+0x168）+ 手势起点/面板尺寸
          std::lock_guard<std::mutex> g(_interactionMutex);
          _interactionDragging.store(1);
          _interactionGestureStartPoint = loc;
          _interactionGesturePanelSize = CGSizeMake(f.size.width, f.size.height);
          _interactionGestureGrabOffset =
              CGPointMake(loc.x - f.origin.x, loc.y - f.origin.y);
        }
        PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());
      }
    }""",
)
edit(
    "A36-handle-tapdrain",
    """    if (tap != nullptr) {
      CGEventTapEnable(tap, true);  // [E] tap 失活自愈（re-enable + drain deadline）
      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];
      CFRelease(tap);
    }""",
    """    if (tap != nullptr) {
      CGEventTapEnable(tap, true);  // [E] tap 失活自愈（re-enable + drain deadline）
      {
        // [S] 官方 -1/-2 分支：_interactionDraining=1（+0x169）+ drain 起始时戳 +
        // 排空检查挂起位（0x798 族写点 [I]——消费方为排空截止调度）
        std::lock_guard<std::mutex> g(_interactionMutex);
        _interactionDraining.store(1);
        if (_interactionDrainStartedTimeNs == 0)
          _interactionDrainStartedTimeNs = PipSteadyNs();
        _interactionDrainCheckPending = 1;
      }
      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];
      CFRelease(tap);
    }""",
)

# ================================================================ A37 ivar 接线：commit everReady
edit(
    "A37-commit-everready",
    """  PipStackSetPublishedBounds(self, b, true);  // [E] 0x76acc
  [_panel setIgnoresMouseEvents:NO];          // [E] 0x76b24：commit 后面板可命中
  _interactionMonitorActive.store(1);         // [E] stlrb +0x104=1""",
    """  PipStackSetPublishedBounds(self, b, true);  // [E] 0x76acc
  [_panel setIgnoresMouseEvents:NO];          // [E] 0x76b24：commit 后面板可命中
  _interactionMonitorActive.store(1);         // [E] stlrb +0x104=1
  _interactionEverReady.store(1);             // [S] _interactionEverReady（ready 首达置 1）""",
)

# ================================================================ A38 ivar 接线：预约/交接族扩展
edit(
    "A38-invalidate-reservation",
    """- (void)invalidateSyntheticPointerDownReservationLocked {
  _syntheticReservationValid = 0;   // [E] +0xa78
  _syntheticReservationToken = 0;   // [E] +0xa80 q0
  _syntheticReservationToken2 = 0;  // [E] +0xa90 q0
  _syntheticReservationFlags = 0;
  _syntheticReservationPoint = CGPointZero;  // [E] +0xaa0 CGPointZero
  _syntheticReservationUnderWid = 0;         // [E] +0xab0
  _syntheticReservationTimeNs = 0;           // [E] +0xab8
}""",
    """- (void)invalidateSyntheticPointerDownReservationLocked {
  _syntheticReservationValid = 0;   // [E] +0xa78
  _syntheticReservationToken = 0;   // [E] +0xa80 q0
  _syntheticReservationToken2 = 0;  // [E] +0xa90 q0
  _syntheticReservationFlags = 0;
  _syntheticReservationPoint = CGPointZero;  // [E] +0xaa0 CGPointZero
  _syntheticReservationUnderWid = 0;         // [E] +0xab0
  _syntheticReservationTimeNs = 0;           // [E] +0xab8
  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
}""",
)
edit(
    "A38-release-handoff",
    """  if (!CGRectContainsPoint(bounds, pt)) return;
  _syntheticReservationValid = 1;
  _syntheticReservationPoint = pt;
  _syntheticReservationUnderWid = uwid;
  _syntheticReservationTimeNs = PipSteadyNs();
}""",
    """  if (!CGRectContainsPoint(bounds, pt)) return;
  _syntheticReservationValid = 1;
  _syntheticReservationPoint = pt;
  _syntheticReservationUnderWid = uwid;
  _syntheticReservationTimeNs = PipSteadyNs();
  // [S] 官方 _interactionReleaseHandoff 族 7 项全记录（0x7874c 重验后写——旧稿仅
  // 写预约 4 项=真缺补齐；消费方=外部注入方 down 匹配，本仓簿记 [I]）
  _interactionReleaseHandoffValid = 1;
  _interactionReleaseHandoffGeneration = gen;
  _interactionReleaseHandoffVisibilityEpoch = epoch;
  _interactionReleaseHandoffPoint = pt;
  _interactionReleaseHandoffBounds = bounds;
  _interactionReleaseHandoffUnderlyingWindowId = uwid;
  _interactionReleaseHandoffTimeNs = PipSteadyNs();
}""",
)
edit(
    "A38-prepare-gesture",
    """  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _syntheticReservationValid = 1;
    _syntheticReservationToken = token;
    _syntheticReservationPoint = pt;
    _syntheticReservationTimeNs = PipSteadyNs();
  }
  g_pipExactPointAdmission.store(0);""",
    """  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _syntheticReservationValid = 1;
    _syntheticReservationToken = token;
    _syntheticReservationPoint = pt;
    _syntheticReservationTimeNs = PipSteadyNs();
    // [S] 官方预约世代/epoch/序号与手势源登记（arc4random 令牌后写点 0x783ec 族）
    _interactionSyntheticReservationGeneration = _interactionGeneration.load();
    _interactionSyntheticReservationVisibilityEpoch = _interactionVisibilityEpoch.load();
    _interactionSyntheticReservationRequestSerial =
        _interactionSyntheticReservationRequestSerial + 1;
    _interactionGestureSourcePid = (int32_t)getpid();  // [S] 本地合成源 pid（官方 getpid）
    _interactionGestureSourceUserData = 0;              // [S] 合成预约 userData=0
    _interactionGestureTrustedLocalSynthetic = 1;
    _interactionGestureUnderlyingWindowId = _interactionPanelWindowId.load();
    _interactionGestureVisibilityEpochSlot = _interactionVisibilityEpoch.load();
  }
  g_pipExactPointAdmission.store(0);""",
)


# ================================================================ A39 unhealthy 门生产方接线
edit(
    "A39-unhealthy-writer",
    """  uint64_t token = 0;
  arc4random_buf(&token, sizeof(token));  // [E] 0x783ec 令牌
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);""",
    """  uint64_t token = 0;
  arc4random_buf(&token, sizeof(token));  // [E] 0x783ec 令牌
  uint64_t packed = 0;
  uint32_t best = 0;
  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);
  // [E] 0x78074-0x78080：采样无效 → 0xbc673 unhealthy=1；0x784b0-0x784bc 成功路径
  // 清零（0xbc673+0xbc675 双字节）——startInteractionMonitor 0x75de4 健康门唯一生产方。
  // 旧稿无写点：单 TU -O2 将恒 false 原子载入折叠 → 健康门分支连带
  // "PiP interaction monitor refused while ownership query is unhealthy" 文案被编译器
  // 整体删除（binary 0 命中实证）——补写点后分支与文案恢复编译
  g_pipOwnershipQueryUnhealthy.store(packed == 0);""",
)

# ================================================================ A42 verified SCK 定时器身份复核
edit(
    "A42-watchdog-decl",
    """- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen;
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg;""",
    """- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen;
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg;
// [批次 a2-pip-batch10] SCK 定时器身份复核（官方 startWithVerifiedWindow
// block_invoke.173 0x82920 同族——独立于 fallback 变体 0xadfd5 的第二条管线）
- (void)noteVerifiedTimerIdentityWatchdog;""",
)
edit(
    "A42-watchdog-timer-hook",
    """  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      if (![timerCtl isRunningFlag]) return;
      id cfg2 = [timerCtl buildVerifiedConfigurationForContentSize:contentSize
                                                        sourceRect:CGRectNull];
      if (cfg2 != nil) [timerCtl captureVerifiedOnceWithFilter:timerFilter configuration:cfg2];
    }
  });""",
    """  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      if (![timerCtl isRunningFlag]) return;
      [timerCtl noteVerifiedTimerIdentityWatchdog];  // [E] 0x82920 族：每拍身份复核
      id cfg2 = [timerCtl buildVerifiedConfigurationForContentSize:contentSize
                                                        sourceRect:CGRectNull];
      if (cfg2 != nil) [timerCtl captureVerifiedOnceWithFilter:timerFilter configuration:cfg2];
    }
  });""",
)
edit(
    "A42-watchdog-impl",
    """- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg {""",
    """// [E] 官方 startWithVerifiedWindow block_invoke.173（0x82920 [S] 文案挂载点）：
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
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg {""",
)

# ================================================================ A43 watchdog 计数 ivar
edit(
    "A43-watchdog-ivar",
    """  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d\"""",
    """  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d"
  int _consecutiveVerifiedIdentityFailures;        // [E] SCK 定时器身份复核计数（0x82920 族）""",
)


# ================================================================ A44 [A7 移交] _interactionVisibleScreenBounds 类型化缓存
edit(
    "A44-snapshot-struct",
    """struct PipScreenSnapshot { uint8_t data[1024]; void *marker; };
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
}""",
    """// [批次 a2-pip-batch10 / A7 移交] 官方 _interactionVisibleScreenBounds（+0x608，
// std::array<CGRect,32>=0x400B）+_interactionVisibleScreenCount（+0xa08）类型化缓存
// ——ClampPipBoundsToVisibleScreens@0x7aee8 第二参消费（handle 0x7a048/
// applyQueued 0x7b890/move 0x7bfe0 三调用点均传控制器缓存数组）。旧稿以
// uint8_t[1024]+void* 标记字节承载（布局 [I]）——本批升为官方命名/类型/计数，
// 内容=快照时刻全部可视屏族（有效性=主屏存在，count=0 表无效=旧 null 标记）
struct PipScreenSnapshot { CGRect bounds[32]; uint32_t count; };
static bool PipCopyVisibleScreenSnapshot(NSScreen *screen, PipScreenSnapshot *out) {
  if (out == nullptr) return false;
  memset(out->bounds, 0, sizeof(out->bounds));
  out->count = 0;
  if (screen == nil) return false;
  NSRect v = [screen visibleFrame];
  if (CGRectIsNull(v) || CGRectIsEmpty(v)) return false;
  for (NSScreen *scr in [NSScreen screens]) {
    if (out->count >= 32) break;
    out->bounds[out->count++] = (CGRect)[scr visibleFrame];
  }
  return out->count > 0;  // 快照有效（官方语义：空→commit fail）
}""",
)
edit(
    "A44-ivar-retype",
    """  uint8_t _screenSnapshot[1024];                  // [E] +0x608：commit memcpy 0x400（布局 [I]）
  void *_screenSnapshotMarker;                    // [E] +0xa08：快照非空标记（null→fail）""",
    """  CGRect _interactionVisibleScreenBounds[32];     // [S] +0x608：可视屏族缓存（array<CGRect,32>）
  uint32_t _interactionVisibleScreenCount;        // [S] +0xa08：缓存屏数（0=无效）""",
)
edit(
    "A44-clamp-cached",
    """// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）
static NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {""",
    """// [S] ClampPipBoundsToVisibleScreens（0x7aee8 [E] 前段门族）：Null/Empty/计数 0 →
// 原样返回；此后选交集最大屏夹边——本仓以 Global 同公式（中心点所在屏不动/就近屏
// 8px 内缩夹原点）对缓存数组承载（公式 [I] 旧稿探针面已验证，门族与消费契约 [E]）
static NSRect ClampPipBoundsToVisibleScreensCached(NSRect frame, const CGRect *bounds,
                                                   uint32_t count) {
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame) || bounds == nullptr || count == 0)
    return frame;  // [E] 0x7af24-0x7af50 三连门
  uint32_t n = count < 32 ? count : 32;  // [E] 0x7af54-0x7af5c csel #0x20
  for (uint32_t i = 0; i < n; i++) {
    NSRect v = bounds[i];
    if (NSMidX(frame) >= v.origin.x && NSMidX(frame) <= v.origin.x + v.size.width &&
        NSMidY(frame) >= v.origin.y && NSMidY(frame) <= v.origin.y + v.size.height)
      return frame;  // 中心点所在屏不动
  }
  NSRect best = CGRectNull;
  CGFloat bestDist = MAXFLOAT;
  for (uint32_t i = 0; i < n; i++) {
    CGFloat dist = hypot(NSMidX(frame) - NSMidX(bounds[i]),
                         NSMidY(frame) - NSMidY(bounds[i]));
    if (dist < bestDist) {
      bestDist = dist;
      best = bounds[i];
    }
  }
  if (CGRectIsNull(best)) return frame;
  frame.origin.x = MAX(best.origin.x + 8,
                       MIN(frame.origin.x, best.origin.x + best.size.width - frame.size.width - 8));
  frame.origin.y = MAX(best.origin.y + 8,
                       MIN(frame.origin.y, best.origin.y + best.size.height - frame.size.height - 8));
  return frame;
}
// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）
static NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {""",
)

# ================================================================ A45 [A1 移交] UNCLAIMED-PRESS 升级诊断
edit(
    "A45-unclaimed-press",
    """             (int)(_syntheticReservationValid != 0), 0, (int)(_interactionPanelBoundsValid != 0),
             (int)_geometryUpdateActive);
    }""",
    """             (int)(_syntheticReservationValid != 0), 0, (int)(_interactionPanelBoundsValid != 0),
             (int)_geometryUpdateActive);
    // [S] 0x7a4d8-0x7a4f0 [E]：REJECTED 后若本面板仍为该点栈 lead 且 monitor tapLive
    // （leadsStackAtPointUnlocked: + +0x100==2 合成位 0x7a42c-0x7a458）→ 升级诊断
    // "down UNCLAIMED-PRESS REJECTED despite criteria point=(%.0f,%.0f)"（0xad7e4；
    // A1 域移交项——挂载点在 ZcPipController 交互监视，非输入注入引擎）
    {
      bool leadsLive = false;
      { std::lock_guard<std::mutex> g(g_pipMutex); leadsLive = [self leadsStackAtPointUnlocked:loc]; }
      if (leadsLive && _interactionMonitorState.load() == 2)
        PipLog("down UNCLAIMED-PRESS REJECTED despite criteria point=(%.0f,%.0f)",
               loc.x, loc.y);  // [S] 0xad7e4 逐字
    }
    }""",
)

# ================================================================ A46 [A7 移交] 缓存消费点接线（drag/move）+ memcpy 类型化
edit(
    "A46-dragapply-cached",
    """    f.origin.x += dx;
    f.origin.y += dy;
    f = ClampPipBoundsToVisibleScreensGlobal(f);  // [S] ClampPipBoundsToVisibleScreens
    [_panel setFrameOrigin:f.origin];""",
    """    f.origin.x += dx;
    f.origin.y += dy;
    // [E] 官方 0x7a048/0x7b890：拖拽增量夹边消费控制器缓存数组（commit/move/finish 写入）
    f = ClampPipBoundsToVisibleScreensCached(f, _interactionVisibleScreenBounds,
                                             _interactionVisibleScreenCount);
    [_panel setFrameOrigin:f.origin];""",
)
edit(
    "A46-move-cached-swap",
    """  NSRect clamped = ClampPipBoundsToVisibleScreensGlobal(
      NSMakeRect(nx, ny, rect.size.width, rect.size.height));  // [E] 0x7bfe0""",
    """  // [E] 0x7bfe0：官方 move 消费控制器缓存（快照先写 +0x608 族再夹边）——先落缓存
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    for (uint32_t i = 0; i < snap.count && i < 32; i++)
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;
  }
  NSRect clamped = ClampPipBoundsToVisibleScreensCached(
      NSMakeRect(nx, ny, rect.size.width, rect.size.height),
      _interactionVisibleScreenBounds, _interactionVisibleScreenCount);  // [E] 0x7bfe0""",
)

# ================================================================ A47 memcpy 类型化（commit/finish/move 尾/clear）
edit(
    "A47-commit-memcpy",
    """    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));  // [E] memcpy 0x400
    _screenSnapshotMarker = snap.marker;   // [E] +0xa08
    _interactionPanelWindowId = pwid;      // [E] stlr → +0x110""",
    """    for (uint32_t i = 0; i < snap.count && i < 32; i++)  // [E] memcpy 0x400（类型化）
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;  // [E] +0xa08
    _interactionPanelWindowId = pwid;      // [E] stlr → +0x110""",
)
edit(
    "A47-finish-memcpy",
    """    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));
    _screenSnapshotMarker = snap.marker;
    [self invalidateSyntheticPointerDownReservationLocked];""",
    """    for (uint32_t i = 0; i < snap.count && i < 32; i++)
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;
    [self invalidateSyntheticPointerDownReservationLocked];""",
)
edit(
    "A47-move-tail-memcpy",
    """    memcpy(_screenSnapshot, snap.data, sizeof(_screenSnapshot));  // [E] 0x7c100 memcpy 0x400
    _screenSnapshotMarker = snap.marker;      // [E] 0x7c10c +0xa08""",
    """    for (uint32_t i = 0; i < snap.count && i < 32; i++)  // [E] 0x7c100 memcpy 0x400
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;  // [E] 0x7c10c +0xa08""",
)
edit(
    "A47-clear-snapshot",
    """    memset(_screenSnapshot, 0, sizeof(_screenSnapshot));
    _screenSnapshotMarker = nullptr;""",
    """    memset(_interactionVisibleScreenBounds, 0, sizeof(_interactionVisibleScreenBounds));
    _interactionVisibleScreenCount = 0;""",
)


def main():
    with open(TARGET, "r", encoding="utf-8") as f:
        src = f.read()
    # --check：链式感知——逐锚在「基线+先前锚已应用」的滚动文本上验证（A30→A36 等
    # 后继锚的旧文本=前驱锚的新文本；对基线直接全文 grep 会假红）
    check_only = "--check" in sys.argv
    applied = 0
    for name, old, new in EDITS:
        n = src.count(old)
        if n != 1:
            print("ANCHOR FAILED (%d hits): %s" % (n, name))
            return 1
        if not check_only:
            src = src.replace(old, new, 1)
        else:
            src = src.replace(old, new, 1)  # check 模式同样滚动（只读校验不落盘）
        applied += 1
    if check_only:
        print("all %d anchors present (chain-aware)" % len(EDITS))
        return 0
    with open(TARGET, "w", encoding="utf-8") as f:
        f.write(src)
    print("applied %d/%d edits to %s" % (applied, len(EDITS), TARGET))
    return 0


if __name__ == "__main__":
    sys.exit(main())
