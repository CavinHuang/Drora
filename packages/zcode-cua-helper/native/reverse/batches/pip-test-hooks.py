#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PiP 委托与测试钩子域补丁（批次 pip-test-hooks，2026-11-20 取证）。

对 generate-mac-rebuilt.py 内嵌 C++/ObjC 模板做 12 点替换/插入，覆盖本域四组面：
  A. NSWindowDelegate 三事件 + screenParametersDidChange 对齐官方反汇编
     （windowDidMove: 0x80f8c / windowDidResize: 0x810dc / windowDidChangeScreen:
     0x80ddc / screenParametersDidChange: 0x8122c——官方均为 object==panel 门 +
     refreshInteractionGeometryCancelGesture:；windowWillClose: 经查官方类不存在
     （nm 116 方法 + __OBJC_$_INSTANCE_METHODS 均无；仅选择子字符串 0xa87de 在
     池中）——ask 所列 windowWillClose 系笔误，按二进制证据实现四事件）。
  B. simulate* 六测试钩子（0x7d0e4/0x7d3e4/0x7d8c4/0x7dbac/0x7de94/0x7e4e4）+
     startInteractionTestPanelWidth:height:（0x816e8）——事件只建不发
     （CGEventCreateMouseEvent + 字段标注 + handleInteractionEventType 内部分发，
     无 CGEventPost——安全边界内）；prepareSyntheticPointerDownAtPoint: 官方为
     真实注入握手（本仓安全边界禁做）→ PipSyntheticReservationSerial 恒 0=握手
     失败路径 [I]。
  C. ZCodeOneShotStreamOutput 委托类（0x13e8-0x150c 七方法）→ Drora 前缀复刻；
     创建路径已取证=CaptureWindowImageViaSC（0x3f9ec class ref）——属 verified 窗口
     捕获域缺口，本域按死代码面登记。
  D. NAPI 八钩子：pipStartInteractionTestPanel（0x88678）+ pipSimulate*×6
     （0x8a1c0 族）+ projectFrameContentForTest（0x15c0c +
     TestProjectionRect 0x43f1c + ComputeFrameContentProjection 0x40cf0 纯几何，
     官方行为矩阵 15 用例对照）——注册面走 ZCODE_CUA_LIVE_NATIVE=="1" 门
     （RegisterPip 0x8e270-0x8e290 + Init 0x41c8-0x42f8 [E]）。

证据标注：[S]=strings/符号逐字（含地址）/ [E]=反汇编逐条或双 addon 探针实测
（2026-11-20，本文件同目录 pip-test-hooks.md 有逐条对照）/ [I]=按证据族推断或
安全边界替代。锚文本以批次 4 后生成器现状（8007 行）为准；assert 失败即非零退出。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
# 目标生成器：缺省=本脚本所在 batches/ 的上一级（仓库内 generate-mac-rebuilt.py）；
# 传参可指向副本（演练用：python3 pip-test-hooks.py /tmp/xxx/generate-mac-rebuilt.py）。
GEN = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else (HERE.parents[1] / "generate-mac-rebuilt.py")

FAILED: list[str] = []


def apply(text: str, anchor: str, old: str, new: str) -> str:
    n = text.count(old)
    if n != 1:
        FAILED.append(f"{anchor}: 出现 {n} 次（应为 1）")
        return text
    return text.replace(old, new, 1)


src = GEN.read_text(encoding="utf-8")


def rename(text: str, anchor: str, old: str, new: str, expect: int) -> str:
    n = text.count(old)
    if n != expect:
        FAILED.append(f"{anchor}: 出现 {n} 次（应为 {expect}）")
        return text
    return text.replace(old, new)


# ================================================================ CR 冲突解决预备段
# 【整合工程师 2026-11-20】本批次原锚以 8007 行基线为准，但合入序要求先落
# 批次 pip-controller-runtime（其对同一官方 ivar 族（+0x5e0/+0x600/+0x110）与
# commit 回写、begin/finish/refresh 几何面已按 0x768a8/0x7896c/0x78ad0/0x79028
# 实现，命名与签名不同）。统一规则（证据取强方）：
#   CR1 ivar 三件套统一为本批次命名/原子型（官方 otool -oV 偏移一致；
#        simulate* 钩子 .load() 消费面要求原子）；
#   CR2 begin/finish/refresh 签名统一 BOOL 形（官方调用方 0x80ff8/0x8114c/0x81284
#        w2 传立即数 0/1——NSEvent* 形不成立）；finish 返回 BOOL（官方 0x790a8
#        tbz→fail 门消费），早退=NO/收口=YES；
#   CR3 批次1 的 refresh…(NSEvent*) 近似实现删除，由本批次 P5 的官方结构版
#        （0x79028：state==2 门+ldar gen/pwid+begin 直传+finish BOOL→fail 分支）承载；
#   CR4 批次1 已声明 refreshVerifiedCaptureSource 为 BOOL 返回（5161 行），保留，
#        不引入 void 重复声明（选择子冲突）。
src = rename(src, "CR1a-ivar-bounds", "_publishedInteractionBounds", "_interactionPanelBounds", 19)
src = rename(src, "CR1b-ivar-valid", "_publishedBoundsValid", "_interactionPanelBoundsValid", 13)
src = apply(src, "CR1c-decl-windowid", """  uint32_t _interactionPanelWindowId;             // [E] +0x110：commit stlr 写入（interactionPanelWindowId）
  CGRect _interactionPanelBounds;             // [E] +0x5e0..0x5f8：commit/finish 写入的已发布面
  uint8_t _interactionPanelBoundsValid;                  // [E] +0x600：publishing 态（commit=1/begin=0）""", """  std::atomic<uint32_t> _interactionPanelWindowId;    // [S] 官方 +0x110(272)（pip-test-hooks 统一原子承载）
  CGRect _interactionPanelBounds;  // [S] 官方 +0x5e0(1504)（commit 0x76a7c/finish 0x78ad0 回写）
  std::atomic<uint8_t> _interactionPanelBoundsValid;  // [S] 官方 +0x600(1536)（commit=1/begin=0）""")
# CR2a 声明签名统一（批次1 声明块内三行）
src = apply(src, "CR2a-decl-geo-trio", """- (void)beginInteractionGeometryUpdateCancelGesture:(NSEvent *)e;
- (void)refreshInteractionGeometryCancelGesture:(NSEvent *)e;
- (void)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid;""", """- (void)beginInteractionGeometryUpdateCancelGesture:(BOOL)flag;  // [S] 0x7896c（CR 统一 BOOL 形）
- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag;  // [S] 0x79028（CR 统一 BOOL 形）
- (BOOL)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid;  // [S] 0x78ad0（CR 统一 BOOL 返回）""")
# CR2b begin 实现签名（参数原样忽略）
src = apply(src, "CR2b-begin-impl", """- (void)beginInteractionGeometryUpdateCancelGesture:(NSEvent *)e {
  (void)e;""", """- (void)beginInteractionGeometryUpdateCancelGesture:(BOOL)flag {
  (void)flag;""")
# CR2c finish 实现：void→BOOL（官方 0x790a8 tbz 消费 bit0；早退=NO/收口=YES）
src = apply(src, "CR2c-finish-impl", """- (void)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid {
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
  if (CGRectIsNull(rect) || CGRectIsEmpty(rect)) return;""", """- (BOOL)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid {
  if (pthread_main_np() != 1) {
    PipLog("PiP geometry publication must run on main");  // [S] 0xad519
    return NO;  // [E] 0x790a8 tbz→fail 位（CR：官方收口失败位）
  }
  NSScreen *screen = _panel != nil ? [_panel screen] : nil;
  if (screen == nil) screen = [NSScreen mainScreen];
  PipScreenSnapshot snap;
  if (!PipCopyVisibleScreenSnapshot(screen, &snap)) return NO;
  if (_panel == nil) return NO;
  if (wid != 0 && (uint32_t)[_panel windowNumber] != wid) return NO;  // [E] 0x78bb8
  NSRect nf = ClampPipBoundsToVisibleScreensGlobal([_panel frame]);  // [I] 屏夹边承载官方尾段
  CGRect rect = (CGRect)nf;  // NSRect==CGRect 同型直赋
  if (CGRectIsNull(rect) || CGRectIsEmpty(rect)) return NO;""")
src = apply(src, "CR2d-finish-tail", """  PipStackSetPublishedBounds(self, rect, true);
  g_pipGeometryUpdateActive.store(0);  // [E] 0x78cdc stlrb 0
}""", """  PipStackSetPublishedBounds(self, rect, true);
  g_pipGeometryUpdateActive.store(0);  // [E] 0x78cdc stlrb 0
  return YES;  // [E] 收口成功位 bit0=1（refresh 0x790a8 门）
}""")
# CR3 批次1 refresh 近似实现删除（本批次 P5 落官方结构版 0x79028）
src = apply(src, "CR3-drop-old-refresh", """// [E] refreshInteractionGeometryCancelGesture:（0x79028）：主线程断言（0xad57f）→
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
""", """// 【CR3】refreshInteractionGeometryCancelGesture:（0x79028）旧近似实现已移除——
// 由本批次 P5 的官方结构版（state==2 门 + ldar gen/pwid + begin(flag) 直传 +
// finish BOOL→failInteractionMonitorForGeneration:）整段承载。
""")

# ---------------------------------------------------------------- P0 头文件
# [S] 官方 simulate 阻塞块 usleep（0x7e3fc）+ getpid 字段标注（0x7d208）→ <unistd.h>
src = apply(src, "P0-include-unistd", """#include <thread>
#include <dispatch/dispatch.h>""", """#include <thread>
#include <dispatch/dispatch.h>
#include <unistd.h>  // pip-test-hooks：usleep（官方 0x7e3fc）+ getpid（0x7d208）""")

# ---------------------------------------------------------------- P1 ivar 增补
# [S] 官方 ivar 偏移取证（otool -oV __OBJC_$_INSTANCE_VARIABLES_ZcPipController 逐条）：
#   +0x5e0(1504)=_interactionPanelBounds / +0x600(1536)=_interactionPanelBoundsValid /
#   +0x110(272)=_interactionPanelWindowId——官方 commitInteractionMonitor…
#   panelWindowId:bounds:（0x76a74 lock 后 0x76a7c str d11…）回写三件套。
# 【整合修订】批次 pip-controller-runtime 已以别名（_publishedInteractionBounds/
#   _publishedBoundsValid/_interactionPanelWindowId）落地同一官方 ivar 族；CR1 段已
#   就地统一为本批次命名与原子型——此处不再二次插入（避免重复 ivar 定义）。
# 断言三项统一后确实存在（早失败优于静默漏项）：
assert src.count("CGRect _interactionPanelBounds;") >= 1, "CR1 统一后 _interactionPanelBounds 缺失"
assert src.count("std::atomic<uint8_t> _interactionPanelBoundsValid;") == 1, "CR1 统一后 _interactionPanelBoundsValid 缺失"
assert src.count("std::atomic<uint32_t> _interactionPanelWindowId;") == 1, "CR1 统一后 _interactionPanelWindowId 缺失"

# ---------------------------------------------------------------- P2 类扩展方法声明
# ---------------------------------------------------------------- P2 类扩展方法声明
# 旧 handleInteractionEventType void 声明（接口处）替换为 CGEventRef 返回
#（实现签名由 P3 对齐）——simulate* 钩子消费返回值。
src = apply(src, "P2-handle-decl", """- (void)handleInteractionEventType:(int)type event:(CGEventRef)event;""",
            """- (CGEventRef)handleInteractionEventType:(int)type event:(CGEventRef)event;""")
# 【整合修订】原锚（startResolvedVerifiedWindow…startVerifiedScreenshotPipeline;@end）
# 已被批次 pip-controller-runtime 的 A2 追加声明位移；锚改挂当前声明块尾部。
# refresh/begin/finish…CancelGesture 三声明与 refreshVerifiedCaptureSource 已由
# 批次1 声明块承载（CR2a/CR4 统一签名后），此处不重复声明（避免同选择子异签名）。
src = apply(src, "P2-iface-decls", """- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h;
@end""", """- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h;
// —— PiP 委托与测试钩子域（批次 pip-test-hooks）：方法面声明 ——
// （refresh/begin/finish…CancelGesture 族与 refreshVerifiedCaptureSource(BOOL)
//  已由批次 pip-controller-runtime 声明并实现，签名经 CR 统一——不重复声明）
- (BOOL)simulateUserInputDisableReleaseRace;  // [S] 0x7d0e4
- (BOOL)simulateSyntheticReservationInterleaving;  // [S] 0x7d3e4
- (BOOL)simulateForeignContinuationPassThrough;  // [S] 0x7d8c4
- (BOOL)simulatePersistentCaptureFailures;  // [S] 0x7dbac
- (BOOL)simulateSyntheticAdmissionTimeoutFencing;  // [S] 0x7de94
- (BOOL)simulateTimeoutDrainRecovery;  // [S] 0x7e4e4
- (BOOL)startInteractionTestPanelWidth:(int)width height:(int)height;  // [S] 0x816e8
@end""")

# ---------------------------------------------------------------- P3 handleInteractionEventType 签名对齐
# [E] 官方 handleInteractionEventType:event:（0x796c4）返回 CGEventRef：
#   0x796f0 mov x20,x3（event）→ 各出口 mov x0,x20（0x79b40）/ mov x0,#0（0x79878 认领路径）
#   ——simulate* 钩子以返回值判"认领/透传"（ForeignContinuation 比对指针同一性）。
#   官方 -1/-2 分支在事件解引用之前（0x796f8 入口即 cmn w2——tap 失活通知携 nil
#   事件），本仓随之把 -1/-2 分支前移到 null 检查前。
src = apply(src, "P3-handle-sig", """- (void)handleInteractionEventType:(int)type event:(CGEventRef)event {
  if (event == nullptr) return;
  if (type == (int)kCGEventTapDisabledByTimeout ||
      type == (int)kCGEventTapDisabledByUserInput) {  // [E] 0x796f8 -1/-2 分支""", """- (CGEventRef)handleInteractionEventType:(int)type event:(CGEventRef)event {
  // [E] 官方返回 CGEventRef（透传=原事件 / 认领=NULL）；本仓 listen-only 子集不认领；
  // -1/-2 分支在事件解引用前（官方 0x796f8 入口 cmn w2——tap 失活通知携 nil 事件）
  if (type == (int)kCGEventTapDisabledByTimeout ||
      type == (int)kCGEventTapDisabledByUserInput) {  // [E] 0x796f8 -1/-2 分支""")
src = apply(src, "P3-handle-tapdisabled-return", """      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];
      CFRelease(tap);
    }
    return;
  }
  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac""", """      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];
      CFRelease(tap);
    }
    return event;  // [I] 官方 -1/-2 分支出口（本仓子集不吞事件）
  }
  if (event == nullptr) return nullptr;
  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac""")
src = apply(src, "P3-handle-tail-return", """    [self enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:epoch];
  }
}
// [S] scheduleInteractionDrainDeadlineForGeneration:""", """    [self enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:epoch];
  }
  return event;  // [E] 0x79b40 mov x0,x20：透传未认领事件
}
// [S] scheduleInteractionDrainDeadlineForGeneration:""")

# ---------------------------------------------------------------- P4 commit 回写三件套
# [E] 官方 commit（0x76a74 mutex lock → 0x76a7c-0x76a84 str d11/d10/d9/…（+0x5e0 族））
# 本仓子集此前未存——simulate* 钩子消费面落地后按官方补齐。
# 【整合修订】批次 pip-controller-runtime 已按同一官方证据（0x768a8 commit 反汇编）
# 在 commitInteractionMonitorForGeneration:panelWindowId:bounds: 的
# std::lock_guard(_interactionMutex) 段内回写三件套（CR1 统一命名后即
# _interactionPanelBounds/_interactionPanelBoundsValid/_interactionPanelWindowId），
# 且含快照 memcpy/epoch 自增等更完整面——本补丁与其语义完全重合，不再二次插入。
# 断言消费面存在（早失败优于静默漏项）：
assert "_interactionPanelWindowId = pwid;" in src or "_interactionPanelWindowId.store(pwid)" in src, \
    "CR 统一后 commit 回写三件套缺失（批次 pip-controller-runtime 面）"

# ---------------------------------------------------------------- P5 委托四事件替换 + refresh* + 桩 + simulate* 六 + 测试面板
src = apply(src, "P5-delegate-events", """// [S] NSWindowDelegate 四通知（windowDidMove/Resize/DidChangeScreen:/
// screenParametersDidChange:；断言文案 0xae0cc-0xae1f5 [S] 逐字）
- (void)windowDidMove:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP window moves must run on the main thread"); return; }
  if (_panel != nil) PipStackSetPublishedBounds(self, [_panel frame], false);
}
- (void)windowDidResize:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP window resizes must run on the main thread"); return; }
  [self layoutCloseButton];
  if (_panel != nil) PipStackSetPublishedBounds(self, [_panel frame], false);
}
- (void)windowDidChangeScreen:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP screen changes must run on the main thread"); return; }
}
- (void)screenParametersDidChange:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP screen topology changes must run on main"); return; }
  if (_panel != nil) {
    NSRect clamped = ClampPipBoundsToVisibleScreensGlobal([_panel frame]);
    [_panel setFrameOrigin:clamped.origin];
    PipPumpMainTick();
    PipStackSetPublishedBounds(self, [_panel frame], false);
  }
}""", """// ===== PiP 委托与测试钩子域（批次 pip-test-hooks，2026-11-20 取证）=====
// [S] NSWindowDelegate 事件族——官方四事件反汇编逐条（类协议表
// __OBJC_CLASS_PROTOCOLS_$_ZcPipController 仅 NSWindowDelegate 一项，count=1）：
// windowWillClose: 在官方类不存在（nm 116 方法 + INSTANCE_METHODS 均无；仅
// 选择子字符串 0xa87de "windowWillClose:" 在选择子池）——按二进制证据实现四事件。
// 官方形态：主线程 NSAssert（函数名字符串 [S] 0xae125/0xae174/0xae0cc + 行号
// 0x142a=5162/0x1433=5171；描述文案为 cfstring 不可解析 [I]——沿用代中止日志）。
- (void)windowDidMove:(NSNotification *)n {
  // [E] 0x80f8c：retain(n) → isMainThread → [[n object] retain] == [self panel] 指针比对
  if (pthread_main_np() != 1) { PipLog("PiP window moves must run on the main thread"); return; }
  if ((id)[n object] == _panel)
    [self refreshInteractionGeometryCancelGesture:NO];  // [E] 0x80ff8 w2=0
}
- (void)windowDidResize:(NSNotification *)n {
  // [E] 0x810dc：同上门 + w2=1
  if (pthread_main_np() != 1) { PipLog("PiP window resizes must run on the main thread"); return; }
  if ((id)[n object] == _panel)
    [self refreshInteractionGeometryCancelGesture:YES];  // [E] 0x8114c w2=1
}
- (void)windowDidChangeScreen:(NSNotification *)n {
  // [E] 0x80ddc：object==panel → refreshGesture:NO；verified 链路刷新门 =
  // verified && !identityVerifiedWindowIdCapture && verifiedWindow!=nil &&
  // acceptsGeneration:currentGeneration → refreshVerifiedCaptureSource
  if (pthread_main_np() != 1) { PipLog("PiP screen changes must run on the main thread"); return; }
  if ((id)[n object] == _panel) {
    [self refreshInteractionGeometryCancelGesture:NO];  // [E] 0x80e4c w2=0
    if (_verified && !_identityVerifiedWindowIdCapture && _verifiedWindow != nil &&
        [self acceptsGeneration:[self currentGeneration]])
      [self refreshVerifiedCaptureSource];  // [E] 0x80eac
  }
}
- (void)screenParametersDidChange:(NSNotification *)n {
  // [E] 0x8122c：无 object 比对——panel!=nil && running 门（0x81250-0x8127c）
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP screen topology changes must run on main"); return; }
  if (_panel == nil || !_running) return;
  [self refreshInteractionGeometryCancelGesture:YES];  // [E] 0x81284 w2=1
  if (_verified && !_identityVerifiedWindowIdCapture && _verifiedWindow != nil &&
      [self acceptsGeneration:[self currentGeneration]])
    [self refreshVerifiedCaptureSource];  // [E] 0x812e0
}
// [S] refreshInteractionGeometryCancelGesture:（0x9028；断言行 0xbe9=3049）。
// [E] 结构：isMainThread → _interactionVisible(+0x104 ldarb) 位门 → panel 非空 →
// _interactionGeometryUpdating(+0x114 ldarb) 位门 → ldar gen(+0xf8)/pwid(+0x110) →
// beginInteractionGeometryUpdateCancelGesture:(flag) → finish…ForWindowId: 失败
// （bit0==0）→ failInteractionMonitorForGeneration:（0x790bc 尾调用）。
- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP geometry cancel gesture must run on the main thread");
    return;
  }
  // [E] +0x104 _interactionVisible 位——本仓映射 state==2（committed 即可见）
  if (_interactionMonitorState.load() != 2) return;
  if (_panel == nil) return;
  // [E] +0x114 _interactionGeometryUpdating 位——本仓无该 ivar [I] 跳过
  uint64_t gen = _interactionGeneration.load();     // [E] 0x79084 ldar +0xf8
  uint32_t pwid = _interactionPanelWindowId.load(); // [E] 0x7908c ldar +0x110
  [self beginInteractionGeometryUpdateCancelGesture:flag];  // [S] 0x79098（flag 直传）
  if (![self finishInteractionGeometryUpdateForWindowId:pwid])  // [E] 0x790a8 tbz→fail
    [self failInteractionMonitorForGeneration:gen];
}
// 【整合修订——原 A-M/verified 域对接桩（begin…CancelGesture:(BOOL){空}/
// finish…{return YES}/refreshVerifiedCaptureSource{空}）已移除：批次
// pip-controller-runtime 已按 0x7896c/0x78ad0/0x7e824 落地完整实现，签名经 CR
// 统一为 BOOL 形（finish BOOL 返回=真实收口位，非恒 YES）——保留桩会构成
// 重复方法定义】
// ===== simulate* 六测试钩子 + 交互测试面板（fixture 面；事件只建不发——
// CGEventCreateMouseEvent + 字段标注 + handleInteractionEventType 内部分发，
// 全程无 CGEventPost，安全边界内）=====
// [I] 官方 prepareSyntheticPointerDownAtPoint: 为 exact-point 合成注入握手（批次
// pip-frame-stream.md 已裁禁做）→ 恒 0 = 官方 prepare<=0 同路径（钩子返回 NO）。
static int64_t PipSyntheticReservationSerial(DroraPipController *ctl, CGPoint mid) {
  (void)ctl; (void)mid;
  PipLog("pip synthetic reservation handshake unavailable (safety boundary)");  // [I]
  return 0;
}
// [S] -[ZcPipController simulateUserInputDisableReleaseRace]（0x7d0e4；断言行
// 0x10fd=4349）。[E] 流：ready 门 → lock → boundsValid(+0x600)==1 && tap(+0x158) →
// mid(+0x5e0 中心) + ldar pwid(+0x110) → prepare>0 → down/up 事件（field 91=pwid /
// 41=getpid / 42=serial）→ r1=handle(1,down)；r1==NULL（认领）→ tap 禁用 +
// handle(-1,nil) + handle(2,up)；返回 r1!=0 || 世代(+0xf8)变化。
- (BOOL)simulateUserInputDisableReleaseRace {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isInteractionReady]) return NO;  // [E] 0x7d118
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;  // [E] 0x7d128 +0x600==1
    if (_eventTap == nullptr) return NO;                      // [E] 0x7d134 +0x158
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));  // [E] 0x7d13c/0x7d164
    pwid = _interactionPanelWindowId.load();                   // [E] 0x7d16c ldar +0x110
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7d19c prepare<=0 路径
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (down == nullptr || up == nullptr) {  // [E] 0x7d1dc/0x7d1e0 事件创建失败门
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return NO;
  }
  CGEventSetIntegerValueField(down, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);  // [E] 0x5b=91
  CGEventSetIntegerValueField(up, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, (int64_t)getpid());  // [E] 0x29=41
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(down, kCGEventSourceUserData, serial);  // [E] 0x2a=42
  CGEventSetIntegerValueField(up, kCGEventSourceUserData, serial);
  CGEventRef r1 = [self handleInteractionEventType:(int)kCGEventLeftMouseDown event:down];
  uint64_t genBefore = _interactionGeneration.load();  // [E] 0x7d268 ldar +0xf8
  if (r1 == nullptr) {  // [E] 0x7d26c cbnz x0：认领（NULL）→ 禁 tap + -1 + up
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_eventTap != nullptr) CGEventTapEnable(_eventTap, false);  // [E] 0x7d278
    [self handleInteractionEventType:-1 event:nil];                 // [E] 0x7d288 w2=-1
    [self handleInteractionEventType:(int)kCGEventLeftMouseUp event:up];  // [E] 0x7d298
  }
  uint64_t genAfter = _interactionGeneration.load();  // [E] 0x7d29c ldar
  CFRelease(down);
  CFRelease(up);
  return r1 != nullptr || genBefore != genAfter;  // [E] 0x7d2b8-0x7d2c0 ccmp 链
}
// [S] -[ZcPipController simulateSyntheticReservationInterleaving]（0x7d3e4；断言行
// 0x1138=4408）。[E] 五事件交错：foreignDown(pid=0)/synthDown(pid=self+token)/
// synthDragged(6)/synthUp/foreignUp——全 field91=pwid；synth 族 field41=getpid、
// field42=serial；两 foreign down/up field41=0。每次 handle 后 lock 查
// dragging(+0x168)&&token(+0x598)；末次 lock：!dragging → finalHeld=(token==0)。
// 返回 = (r5==0) & !((r1!=0)|res1|(r2!=0)|(r3!=0)|(r4!=0)|res2) & finalHeld。
- (BOOL)simulateSyntheticReservationInterleaving {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7d498
  CGEventRef foreignDown = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef synthDown = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef synthDrag = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDragged, mid, kCGMouseButtonLeft);
  CGEventRef synthUp = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  CGEventRef foreignUp = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!foreignDown || !synthDown || !synthDrag || !synthUp || !foreignUp) {
    if (foreignDown) CFRelease(foreignDown);
    if (synthDown) CFRelease(synthDown);
    if (synthDrag) CFRelease(synthDrag);
    if (synthUp) CFRelease(synthUp);
    if (foreignUp) CFRelease(foreignUp);
    return NO;  // [E] 0x7d530-0x7d540 五重创建门
  }
  for (CGEventRef e : {foreignDown, synthDown, synthDrag, synthUp, foreignUp})
    CGEventSetIntegerValueField(e, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  // [E] 0x7d594-0x7d5a0：foreignDown/foreignUp field41=0；0x7d5b4-0x7d5c4：synthDown
  // field41=getpid、field42=serial；dragged/up 同族
  CGEventSetIntegerValueField(foreignDown, kCGEventSourceUnixProcessID, 0);
  CGEventSetIntegerValueField(foreignUp, kCGEventSourceUnixProcessID, 0);
  CGEventSetIntegerValueField(synthDown, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthDown, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(synthDrag, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthDrag, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(synthUp, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthUp, kCGEventSourceUserData, serial);
  // [E] dragging(+0x168)/token(+0x598) 观测——本仓无手势预约 ivar [I] 恒 false/0
  auto reservationHeld = []() { return false; };
  CGEventRef r1 = [self handleInteractionEventType:(int)kCGEventLeftMouseDown event:foreignDown];
  bool res1 = reservationHeld();
  CGEventRef r2 = [self handleInteractionEventType:(int)kCGEventLeftMouseDown event:synthDown];
  CGEventRef r3 = [self handleInteractionEventType:(int)kCGEventLeftMouseDragged event:synthDrag];
  CGEventRef r4 = [self handleInteractionEventType:(int)kCGEventLeftMouseUp event:synthUp];
  bool res2 = reservationHeld();
  CGEventRef r5 = [self handleInteractionEventType:(int)kCGEventLeftMouseUp event:foreignUp];
  // [E] 0x7d6e4-0x7d778：末次 lock——dragging? 0 : (token==0)（[I] token 恒 0 → 1）
  bool finalHeld = true;
  CFRelease(foreignDown);
  CFRelease(synthDown);
  CFRelease(synthDrag);
  CFRelease(synthUp);
  CFRelease(foreignUp);
  // [E] 0x7d780-0x7d800：bic/and 链——foreignUp 认领 且 全部 synth 未透传 且 finalHeld
  return (r5 == nullptr) && !(r1 != nullptr || res1 || r2 != nullptr || r3 != nullptr ||
                              r4 != nullptr || res2) && finalHeld;
}
// [S] -[ZcPipController simulateForeignContinuationPassThrough]（0x7d8c4；断言行
// 0x1199=4505）。[E] 三事件：down(1)/dragged(6)/up(2)——全 field91=pwid；
// down/up field41=41001(0xa029)；dragged field41=41002(0xa02a) +
// field42=987654321(0x3ade68b1)。返回 = r1==NULL && r2==dragged 指针同一 && r3==NULL。
- (BOOL)simulateForeignContinuationPassThrough {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef drag = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDragged, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!down || !drag || !up) {
    if (down) CFRelease(down);
    if (drag) CFRelease(drag);
    if (up) CFRelease(up);
    return NO;
  }
  for (CGEventRef e : {down, drag, up})
    CGEventSetIntegerValueField(e, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, 41001);  // [S] 0xa029
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, 41001);    // [S] 0xa029
  CGEventSetIntegerValueField(drag, kCGEventSourceUnixProcessID, 41002);  // [S] 0xa02a
  CGEventSetIntegerValueField(drag, kCGEventSourceUserData, 987654321);   // [S] 0x3ade68b1
  CGEventRef r1 = [self handleInteractionEventType:(int)kCGEventLeftMouseDown event:down];
  CGEventRef r2 = [self handleInteractionEventType:(int)kCGEventLeftMouseDragged event:drag];
  CGEventRef r3 = [self handleInteractionEventType:(int)kCGEventLeftMouseUp event:up];
  CFRelease(down);
  CFRelease(drag);
  CFRelease(up);
  return r1 == nullptr && r2 == drag && r3 == nullptr;  // [E] 0x7da7c-0x7da88 ccmp 链
}
// [S] -[ZcPipController simulatePersistentCaptureFailures]（0x7dbac；断言行
// 0x11cb=4555）。[E] running 门 → gen → _consecutiveCaptureFailures(+0x28) 清零
// （stlr）→ 30× noteDisplayLinkFrameFailureForGeneration:gen immediate:YES →
// 返回 count > 29（0x1d）。
- (BOOL)simulatePersistentCaptureFailures {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isRunningFlag]) return NO;  // [E] 0x7dbd4 running 门
  uint64_t gen = [self currentGeneration];
  _consecutiveCaptureFailures.store(0);  // [E] 0x7dbec stlr wzr
  for (int i = 0; i < 30; ++i)  // [E] 0x7dbf0-0x7ddcc 30 连发
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:YES];
  return _consecutiveCaptureFailures.load() > 29;  // [E] 0x7ddd4 cmp #0x1d
}
// [S] -[ZcPipController simulateSyntheticAdmissionTimeoutFencing]（0x7de94；断言行
// 0x11db=4571）。[E] QueueBlockerState（144B：mutex/cv(+0x40)/stage(+0x70)/魔数
// 0x32AAABA7(850045863)+0x3CB0B1BB(1018212795)）→ dispatch_async(所有权队列,^{
// stage=1; notify; usleep(250000)}) → 主线程 cv 等待 ≤1s（0x3b9aca00）→ 双
// prepare 计时（间隔 ≤30000000ns=30ms，0x1c9c37f）→ dispatch_sync 排空 → 第三次
// prepare → +0xa20 serial++ → 返回 r1==-1&&r2==-1&&Δt≤30ms&&r3>0 ? w26 : 0。
// [I] 本仓无 _interactionOwnershipQueue(+0xf0) ivar → 每调用私有串行队列承载
// （占用→排空语义同构）；握手禁做（恒 0）→ r1!=−1 路径恒 NO。
- (BOOL)simulateSyntheticAdmissionTimeoutFencing {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    // [E] 0x7df1c-0x7df2c：清 +0xa48/+0xa60/+0xa68/+0xa70 所有权采样四件 +
    // invalidate 预约（本仓无该 ivar 族 [I] 跳过）
  }
  struct PipQueueBlockerState {  // [S] 官方 QueueBlockerState 同构
    std::mutex mutex;
    std::condition_variable cv;  // [E] 对象 +0x40
    uint8_t stage = 0;           // [E] +0x70
    const uint32_t magic0 = 0x32AAABA7u;  // [S] 850045863（对象 +0x00）
    const uint32_t magic1 = 0x3CB0B1BBu;  // [S] 1018212795（对象 +0x40 前段）
  };
  std::shared_ptr<PipQueueBlockerState> blocker = std::make_shared<PipQueueBlockerState>();
  dispatch_queue_t q = dispatch_queue_create("dev.zcode.cua-helper.pip-test-hooks-blocker",
                                             DISPATCH_QUEUE_SERIAL);  // [I] 私有队列代 +0xf0
  std::shared_ptr<PipQueueBlockerState> blk = blocker;
  dispatch_async(q, ^{
    std::unique_lock<std::mutex> lk(blk->mutex);
    blk->stage = 1;  // [E] 0x7e3e4
    lk.unlock();
    blk->cv.notify_one();          // [E] 0x7e3f4（对象 +0x40）
    usleep(250000);                // [E] 0x7e3fc 0x3d090=250000µs
  });
  {
    std::unique_lock<std::mutex> lk(blocker->mutex);
    auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(1000000000);  // [E] 1s
    while (blocker->stage == 0) {
      if (blocker->cv.wait_until(lk, deadline) == std::cv_status::timeout) break;  // [E] 0x7e040
      if (std::chrono::steady_clock::now() >= deadline) break;
    }
  }
  if (blocker->stage == 0) return NO;  // [E] 0x7e170
  int64_t r1 = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做
  int64_t t1 = (int64_t)std::chrono::duration_cast<std::chrono::nanoseconds>(
                   std::chrono::steady_clock::now().time_since_epoch()).count();
  int64_t r2 = PipSyntheticReservationSerial(self, mid);
  int64_t t2 = (int64_t)std::chrono::duration_cast<std::chrono::nanoseconds>(
                   std::chrono::steady_clock::now().time_since_epoch()).count();
  dispatch_sync(q, ^{});  // [E] 0x7e140 block_invoke.135=空块（队列排空）
  // [E] 0x7e150-0x7e19c：w26 = !resValid(+0xa78) && !sampleValid(+0xa48) &&
  // sampleTimeNs(+0xa70)==0（本仓无该 ivar 族 [I] 结构位=1）
  bool w26 = true;
  int64_t r3 = PipSyntheticReservationSerial(self, mid);
  // [E] 0x7e1bc-0x7e1d4：+0xa20 serial++ + invalidate（[I] 跳过）
  if (r1 != -1) return NO;   // [E] 0x7e1dc cmn x20,#1
  if (r2 != -1) return NO;   // [E] 0x7e1e4
  if (t2 - t1 > 30000000LL) return NO;  // [E] 0x7e1f4 0x1c9c37f=29999999
  return r3 > 0 ? w26 : NO;  // [E] 0x7e200 csel le
}
// [S] -[ZcPipController simulateTimeoutDrainRecovery]（0x7e4e4；断言行
// 0x1224=4644）。[E] ready+boundsValid+tap 门 → serial=prepare → down(pid=self+
// token)/up(field41=0 foreign) → r1=handle(1,down)；r1!=NULL → NO；否则
// tap 禁用 + handle(-2,nil)（kCGEventTapDisabledByUserInput）→ r2=handle(1,up) →
// 返回 (draining?dragging:0) && (!draining?!dragging:0) && r2==up。
- (BOOL)simulateTimeoutDrainRecovery {
  if (pthread_main_np() != 1) { PipLog("PiP simulate hook must run on the main thread"); return NO; }
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    if (_eventTap == nullptr) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7e598
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!down || !up) {
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return NO;
  }
  CGEventSetIntegerValueField(down, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(up, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(down, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, 0);  // [E] 0x7e634 up=foreign
  CGEventRef r1 = [self handleInteractionEventType:(int)kCGEventLeftMouseDown event:down];
  if (r1 != nullptr) {  // [E] 0x7e64c cbz x0→禁用路径（未认领→直接 NO）
    CFRelease(down);
    CFRelease(up);
    return NO;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_eventTap != nullptr) CGEventTapEnable(_eventTap, false);  // [E] 0x7e698
  }
  [self handleInteractionEventType:-2 event:nil];  // [E] 0x7e6a0 w2=-2
  // [E] 0x7e6b4-0x7e6c4：w24 = draining(+0x169)==1 ? dragging(+0x168) : 0
  //（本仓无 draining/dragging ivar [I] 恒 0）
  bool w24 = false;
  CGEventRef r2 = [self handleInteractionEventType:(int)kCGEventLeftMouseUp event:up];
  // [E] 0x7e6ec-0x7e700：w25 = !draining ? !dragging : 0（[I] 恒 1）；w23 = r2==up
  bool w25 = true;
  bool w23 = r2 == up;
  CFRelease(down);
  CFRelease(up);
  return w24 && w25 && w23;  // [E] 0x7e714-0x7e718
}
// [S] -[ZcPipController startInteractionTestPanelWidth:height:]（0x816e8；断言行
// 0x147a=5242）。[E] 身份七字段清零 → width=w>0?w:320(0x140) / height=h>0?h:200(0xc8)
// → createPanelForVerifiedMode:NO → generation=1（stlr）+ acceptingFrames=1 +
// running=YES → NSImage(w×h)+lockFocus+colorWithCalibratedRed:0.08 green:0.12
// blue:0.18 alpha:0.92+setFill+NSRectFill+unlockFocus → presentFrame:。
// [I] 本仓面板构造=buildPanelOnUI:height:（等价骨架）；presentFrame:(CGImageRef)
// 子集（官方 presentFrame:(id) 直塞 NSImage setImage:）→ 以同色 CGImage 重建
// 传递；acceptingFrames ivar 无 → 跳过。
static CGImageRef PipSolidColorTestImage(int w, int h) {
  // 自建纯色测试图（非屏幕截取——安全铁律）；色值=官方 [S] 0.08/0.12/0.18/0.92
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  if (cs == nullptr) return nullptr;
  CGContextRef ctx = CGBitmapContextCreate(nullptr, (size_t)w, (size_t)h, 8, 0, cs,
                                           kCGImageAlphaPremultipliedLast);
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) return nullptr;
  CGContextSetRGBFillColor(ctx, 0.08, 0.12, 0.18, 0.92);  // [S] 官方四 double 位型
  CGContextFillRect(ctx, CGRectMake(0, 0, w, h));
  CGImageRef img = CGBitmapContextCreateImage(ctx);
  CGContextRelease(ctx);
  return img;
}
- (BOOL)startInteractionTestPanelWidth:(int)width height:(int)height {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP interaction test panel must start on the main thread");
    return NO;
  }
  _windowId = 0;                        // [E] 0x8171c-0x8176c 身份七字段清零
  _presentationWindowId = 0;
  _actualWindowId = 0;
  _expectedPid = 0;
  self.expectedBundleId = nil;
  _verified = NO;
  _identityVerifiedWindowIdCapture = NO;
  _width = width > 0 ? width : 320;   // [E] 0x81770 csel 0x140
  _height = height > 0 ? height : 200; // [E] 0x81784 csel 0xc8
  if (![self buildPanelOnUI:_width height:_height]) return NO;  // [I] 官方 createPanelForVerifiedMode:NO
  _generation = 1;  // [E] 0x817ac stlr 1
  _running = YES;   // [E] 0x817c8 setRunning:
  CGImageRef img = PipSolidColorTestImage(_width, _height);
  if (img != nullptr) {
    [self presentFrame:img];  // presentFrame 内 CGImageRelease（本仓签名持有语义）
  } else {
    PipLog("PiP interaction test panel image unavailable");  // [I]
  }
  return YES;
}""")

# ---------------------------------------------------------------- P6 ZCodeOneShotStreamOutput 委托类
src = apply(src, "P6-oneshot-class", """static bool PipSCKAvailable() { return PipSCKFrameworkLoaded(); }""", """static bool PipSCKAvailable() { return PipSCKFrameworkLoaded(); }

// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻，官方
// __objc_classname 独有；改名 Drora 前缀——对齐 ZcPip*→DroraPip* 改名约定）=====
// [S] 官方元数据（otool -oV）：NSObject 子类，INSTANCE_METHODS 7 项、ivar 2 项
// （_frameHandler@+8 / _errorHandler@+16，类型 @?=block，atomic+copy 属性——
// getter objc_getProperty / setter objc_setProperty_atomic_copy）、协议表
// SCStreamOutput(+1 项) 共 2 项（第二项=SCStreamDelegate——initWithFilter:
// configuration:delegate: 以本实例充 delegate [E] 0x3fa14）。
// [E] 七方法反汇编（0x13e8-0x150c）逐条：
//   stream:didOutputSampleBuffer:ofType:——type!=0（SCStreamOutputTypeScreen）直接
//   返回；取 frameHandler block 非空调 block(sampleBuffer)（0x141c ldr x8,[x19,#0x10]
//   block 调用约定）；stream:didStopWithError:——retain(error) → errorHandler block
//   非空调 block(error)；frameHandler/errorHandler=getProperty(atomic)；setFrameHandler:
//   /setErrorHandler:=setProperty_atomic_copy；.cxx_destruct=storeStrong nil（先
//   +0x10 errorHandler 后 +0x8 frameHandler）。
// 【死代码面登记：创建路径已取证=CaptureWindowImageViaSC（0x3f9ec class ref：
//   SCStreamConfiguration setWidth/Height aspect-fit + setPixelFormat:'ARGB'
//   (0x42475241) + setQueueDepth:1 → [[本类 alloc] init] → [[SCStream alloc]
//   initWithFilter:configuration:delegate:本实例] → setFrameHandler:/setErrorHandler:
//   栈块 → dispatch_queue_create("dev.zcode.cua-helper.window-capture-sample") →
//   addStreamOutput:type:0 → startCaptureWithCompletionHandler:）——该函数属
//   verified 窗口捕获域缺口，落地前本类无实例化路径（保留为已复刻死代码）】
@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(CGImageRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);   // [S] _errorHandler@+16（@? block）
}
// [I] 块签名：frame=didOutputSampleBuffer 透传样本承载（本仓以 CGImageRef 代
// CMSampleBufferRef——SCK 头不可用，死代码面无运行时差异）；error=didStopWithError
@property (atomic, copy) void (^frameHandler)(CGImageRef);
@property (atomic, copy) void (^errorHandler)(NSError *);
@end
@implementation DroraOneShotStreamOutput
// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回
- (void)stream:(id)stream didOutputSampleBuffer:(CGImageRef)sampleBuffer ofType:(int)type {
  (void)stream;
  if (type != 0) return;
  void (^handler)(CGImageRef) = self.frameHandler;  // [E] 0x1408 msgSend$frameHandler
  if (handler != nil) handler(sampleBuffer);        // [E] 0x141c-0x1428 block 调用
}
// [E] 0x1450-0x1498：retain(error) → errorHandler block 非空调 block(error)
- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
@end""")

# ---------------------------------------------------------------- P7 PiP 测试钩子全局 + NAPI 包装
src = apply(src, "P7-napi-wrappers", """Napi::Value Mac_pipIsDismissed(const Napi::CallbackInfo &info) {""", """// ===== PiP 测试钩子 NAPI 包装（批次 pip-test-hooks；ZCODE_CUA_LIVE_NATIVE=="1"
// 门下注册——官方 RegisterPip 0x8e270-0x8e290 getenv+"1" 精确比对 [E] + Init
// 0x41c8-0x42f8 projectFrameContentForTest 同门 [E]；基线 136 导出面不变）=====
static bool PipLiveNativeTestHooksEnabled() {
  // [E] 官方 std::string(env)=="1"（0x8e280 cmp '1' + 0x8e290 len==1）；
  // 官方为 Init 时锁存（__DATA 字节 0xbc672 族），本仓每次读取 getenv [I]
  const char *v = getenv("ZCODE_CUA_LIVE_NATIVE");
  return v != nullptr && v[0] == '1' && v[1] == '\\0';
}
static bool g_pipTestPanelSession = false;       // [E] 官方 0xbc672 位（测试会话）
static std::atomic<uint32_t> g_pipTestPanelSerial{0};  // [E] 官方 0xbcc6c0 ldadd 1
// [S] PipStartInteractionTestPanel（0x88678）+ block（0x88734）：
// 三门（enabled(0xbc671)==1 / dismissed(0xbc670)==0 / 测试会话位(0xbc672)&1）→
// serial 原子自增 → PipStopAllPanels("interaction test panel" 0xae5c0) →
// ghost_ensure_nsapp → alloc init → startInteractionTestPanelWidth:320(0x140)
// height:200(0xc8) → 成功：PipStackPushFront + scheduleInteractionReadinessDeadline；
// 失败：stop。
Napi::Value Mac_pipStartInteractionTestPanel(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    if (!g_pipEnabled) return false;          // [E] 0xbc671==1
    if (g_pipDismissed) return false;         // [E] 0xbc670==0（pip_is_dismissed 0x83b7c 同字节）
    if (!g_pipTestPanelSession) return false; // [E] 0xbc672 bit0（见下 [I]）
    g_pipTestPanelSerial.fetch_add(1);        // [E] 0xbcc6c0 ldadd 1（值未消费）
    PipStopAllPanelsOnUI();                   // [S] reason "interaction test panel"
    // [I] ghost_ensure_nsapp()（官方 0x88798）：node 宿主无 NSApp 泵——本仓省略
    DroraPipController *ctl = [[DroraPipController alloc] init];
    bool started = [ctl startInteractionTestPanelWidth:320 height:200] != NO;
    if (started) {
      { std::lock_guard<std::mutex> g(g_pipMutex); PipStackPushFrontUnlocked(ctl); }
      [ctl scheduleInteractionReadinessDeadline];
      g_pipTestPanelSession = true;  // [I] 自锁存；官方另由 PipStartLegacy(0x90878)
                                    // 写（对方域缺口）——落地前 hook 保持门 false
    } else {
      [ctl stopOnUI];  // [S] 官方 [ctl stop]
    }
    [ctl release];
    return started;
  });
  return Napi::Boolean::New(env, ok);
}
// [S] PipSimulate*×6 NAPI 包装（0x8a1c0-0x8a9e8 同构）：PipRunOnMainSync^{
// lock g_pipMutex → 栈空?nil:retain(front) → unlock → ctl nil→false →
// !running→false → [ctl simulate*] → release → 返回布尔 } → napi boolean。
// 六钩子仅选择子不同（[E] 0x8a2ec simulateUserInputDisableReleaseRace 等）。
#define PIP_SIMULATE_HOOK(cname, selectors)                                        \\
Napi::Value Mac_##cname(const Napi::CallbackInfo &info) {                          \\
  Napi::Env env = info.Env();                                                      \\
  bool ok = PipRunOnMainSync(^{                                                    \\
    DroraPipController *ctl = nil;                                                 \\
    { std::lock_guard<std::mutex> g(g_pipMutex);                                   \\
      if (!g_pipPanels.empty()) ctl = [g_pipPanels.front() retain]; }              \\
    if (ctl == nil) return false;                                                  \\
    bool r = false;                                                                \\
    if ([ctl isRunningFlag]) r = [ctl selectors] != NO;  /* [E] running 门 */      \\
    [ctl release];                                                                 \\
    return r;                                                                      \\
  });                                                                              \\
  return Napi::Boolean::New(env, ok);                                              \\
}
PIP_SIMULATE_HOOK(pipSimulateUserInputDisableReleaseRace, simulateUserInputDisableReleaseRace)
PIP_SIMULATE_HOOK(pipSimulateSyntheticAdmissionTimeoutFencing, simulateSyntheticAdmissionTimeoutFencing)
PIP_SIMULATE_HOOK(pipSimulateSyntheticReservationInterleaving, simulateSyntheticReservationInterleaving)
PIP_SIMULATE_HOOK(pipSimulateForeignContinuationPassThrough, simulateForeignContinuationPassThrough)
PIP_SIMULATE_HOOK(pipSimulatePersistentCaptureFailures, simulatePersistentCaptureFailures)
PIP_SIMULATE_HOOK(pipSimulateTimeoutDrainRecovery, simulateTimeoutDrainRecovery)
// ===== projectFrameContentForTest（[S] 0x15c0c + TestProjectionRect 0x43f1c +
// ComputeFrameContentProjection 0x40cf0 + λ CGRect→[x,y,w,h] 数组 0x4438）=====
// [E] 官方行为矩阵 15 用例（batches/pip-test-hooks.md 附对照）：6 参矩形纯几何投影；
// 任一校验不过 → env.Null()；公式=isect=Integral(content×scaleY) ∩ (0,0,outW,outH)，
// crop=isect，pointer=(frame.xy + (isect.xy/scaleY − content.xy)*ratio,
// ratio*(isect.wh/scaleY))，ratio=frame.wh/content.wh（两维容差均对 scaleX）。
struct DroraFrameContentProjection {  // [S] FrameContentProjection（0x40cf0 出参）
  CGRect crop, pointer;
  double scaleX, scaleY;  // [E] 出参 +0x40
  uint64_t outW, outH;    // [E] 出参 +0x50/+0x58
};
// [E] 0x43f1c：值非空 → IsArray → length==4 → 四元素 typeof number + 有限 →
// [x,y,w,h] → CGRect；任一不过返回 false
static bool DroraTestProjectionRect(const Napi::Value &v, CGRect *out) {
  if (out == nullptr) return false;
  if (!v.IsArray()) return false;
  Napi::Array arr = v.As<Napi::Array>();
  if (arr.Length() != 4) return false;
  double c[4];
  for (uint32_t i = 0; i < 4; ++i) {
    Napi::Value e = arr[i];
    if (!e.IsNumber()) return false;
    double d = e.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(d)) return false;  // [E] 0x440c4 |v|<inf 位级检查
    c[i] = d;
  }
  *out = CGRectMake(c[0], c[1], c[2], c[3]);
  return true;
}
// [E] 0x40cf0 逐条（门序按反汇编）：两矩形非 Null/空 → scale 有限 →
// wsW=frame.w*scaleX / wsH=frame.h*scaleX 有限 → 容差 |content.wh − frame.wh*scaleX|
// ≤ max(2, frame.wh*scaleX*0.02) → scaled=content×scaleY 非 Null/空/有限 →
// inset((0,0,outW,outH),−1,−1) ⊇ scaled → isect=Integral(scaled)∩(0,0,outW,outH)
// 非 Null/空 → pointer 公式 → 非 Null/空/有限 → 写出参。
static bool DroraComputeFrameContentProjection(CGRect content, CGRect frame,
                                               uint64_t outW, uint64_t outH,
                                               double scaleX, double scaleY,
                                               DroraFrameContentProjection *out) {
  if (out == nullptr) return false;                                    // [E] 0x40cf0 cbz x2
  if (CGRectIsNull(content) || CGRectIsEmpty(content)) return false;   // [E] 0x40d44-0x40d60
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame)) return false;       // [E] 0x40d74/0x40dd0
  if (!std::isfinite(scaleX) || !std::isfinite(scaleY)) return false;  // [E] 0x40dd4-0x40e34
  double wsW = frame.size.width * scaleX;   // [E] 0x40e38（两维均乘 scaleX [S] 原样）
  double wsH = frame.size.height * scaleX;  // [E] 0x40e40
  if (!std::isfinite(wsW) || !std::isfinite(wsH)) return false;  // [E] 0x40e48-0x40e68
  double tolW = wsW * 0.02, tolH = wsH * 0.02;  // [S] 0.02=0x3f947ae147ae147b
  if (fabs(content.size.width - wsW) > (tolW > 2.0 ? tolW : 2.0)) return false;   // [E] 0x40e8c fabd+fmaxnm 2.0
  if (fabs(content.size.height - wsH) > (tolH > 2.0 ? tolH : 2.0)) return false;  // [E] 0x40ea8
  CGRect scaled = CGRectMake(content.origin.x * scaleY, content.origin.y * scaleY,
                             content.size.width * scaleY,
                             content.size.height * scaleY);  // [E] 0x40eb8-0x40ec8（全乘 scaleY）
  if (CGRectIsNull(scaled) || CGRectIsEmpty(scaled)) return false;  // [E] 0x40ed0/0x40ee0
  if (!std::isfinite(scaled.origin.x) || !std::isfinite(scaled.origin.y) ||
      !std::isfinite(scaled.size.width) || !std::isfinite(scaled.size.height))
    return false;  // [E] 0x40eec-0x40f48 四元有限
  CGRect viewport = CGRectMake(0, 0, (double)outW, (double)outH);  // [E] 0x40f4c ucvtf
  if (!CGRectContainsRect(CGRectInset(viewport, -1, -1), scaled)) return false;  // [E] 0x40f68-0x40f78
  CGRect isect = CGRectIntersection(CGRectIntegral(scaled), viewport);  // [E] 0x40f7c-0x40f98
  if (CGRectIsNull(isect) || CGRectIsEmpty(isect)) return false;  // [E] 0x40fa0/0x40fb4
  double ratioW = frame.size.width / content.size.width;    // [E] 0x40fb8
  double ratioH = frame.size.height / content.size.height;  // [E] 0x40fbc
  double px = frame.origin.x + (isect.origin.x / scaleY - content.origin.x) * ratioW;  // [E] 0x40fc0-0x40fd0
  double py = frame.origin.y + (isect.origin.y / scaleY - content.origin.y) * ratioH;  // [E] 0x40fd4-0x40fe0
  double pw = ratioW * (isect.size.width / scaleY);   // [E] 0x40fe4-0x40fec
  double ph = ratioH * (isect.size.height / scaleY);  // [E] 0x40ff0-0x40ff8
  CGRect pointer = CGRectMake(px, py, pw, ph);
  if (CGRectIsNull(pointer) || CGRectIsEmpty(pointer)) return false;  // [E] 0x1000c/0x1024
  if (!std::isfinite(px) || !std::isfinite(py) || !std::isfinite(pw) || !std::isfinite(ph))
    return false;  // [E] 0x1030-0x1088
  out->crop = isect;        // [E] 0x4090-0x4098
  out->pointer = pointer;   // [E] 0x409c-0x40a0
  out->scaleX = scaleX;
  out->scaleY = scaleY;     // [E] 0x40a4
  out->outW = outW;
  out->outH = outH;         // [E] 0x40ac
  return true;
}
// [E] λ（0x4438）：CGRect → New(env,4) + set_element 0..3 = [x,y,w,h]
static Napi::Array DroraRectToArray(Napi::Env env, CGRect r) {
  Napi::Array a = Napi::Array::New(env, 4);
  a.Set((uint32_t)0, Napi::Number::New(env, r.origin.x));
  a.Set((uint32_t)1, Napi::Number::New(env, r.origin.y));
  a.Set((uint32_t)2, Napi::Number::New(env, r.size.width));
  a.Set((uint32_t)3, Napi::Number::New(env, r.size.height));
  return a;
}
// [S] projectFrameContentForTest（0x15c0c）：info.Length()!=6 → Null；两矩形
// TestProjectionRect；info[2..4] typeof number（缺参=undefined→Null）；info[5]
// IsNumber；info[2]/[3] 有限+≥1+整数（frintm）→ outW/outH；info[4]/[5]=scaleX/
// scaleY；Compute 过 → Object{crop:[…], pointer:[…]}（[S] 键名 0xab1d7/0xab1dc）。
Napi::Value Mac_projectFrameContentForTest(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() != 6) return env.Null();  // [E] 0x15c3c cmp #6
  CGRect content = CGRectNull;
  if (!DroraTestProjectionRect(info[0], &content)) return env.Null();  // [E] 0x15c70
  CGRect frame = CGRectNull;
  if (!DroraTestProjectionRect(info[1], &frame)) return env.Null();  // [E] 0x15c9c
  for (uint32_t i = 2; i <= 4; ++i) {
    Napi::Value v = info.Length() > i ? info[i] : env.Undefined();
    if (!v.IsNumber()) return env.Null();  // [E] 0x15de0/0x15ec0/0x15f70 typeof==3
  }
  if (!info[5].IsNumber()) return env.Null();  // [E] 0x15f9c IsNumber
  double wD = info[2].As<Napi::Number>().DoubleValue();
  double hD = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(wD) || !std::isfinite(hD)) return env.Null();  // [E] 0x15ff0-0x160a4
  if (!(wD >= 1.0) || !(hD >= 1.0)) return env.Null();  // [E] 0x160a8-0x160b8 fcmp 1.0
  if (std::floor(wD) != wD || std::floor(hD) != hD) return env.Null();  // [E] 0x160bc-0x160d0 frintm
  uint64_t outW = (uint64_t)wD, outH = (uint64_t)hD;  // [E] 0x160fc/0x16100 fcvtzu
  double scaleX = info[4].As<Napi::Number>().DoubleValue();  // [E] 0x16118
  double scaleY = info[5].As<Napi::Number>().DoubleValue();  // [E] 0x16134
  DroraFrameContentProjection proj;
  if (!DroraComputeFrameContentProjection(content, frame, outW, outH, scaleX, scaleY,
                                          &proj))
    return env.Null();  // [E] 0x16168
  Napi::Object out = Napi::Object::New(env);       // [E] 0x16174
  out.Set("crop", DroraRectToArray(env, proj.crop));       // [S] "crop" 0xab1d7
  out.Set("pointer", DroraRectToArray(env, proj.pointer)); // [S] "pointer" 0xab1dc
  return out;
}
Napi::Value Mac_pipIsDismissed(const Napi::CallbackInfo &info) {""")

# ---------------------------------------------------------------- P8 InitAll live 门注册（python 段）
src = apply(src, "P8-initall-gate", '''parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")
for n in NAMES:
    parts.append(f'  exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')''', '''parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")
for n in NAMES:
    parts.append(f'  exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')
# —— PiP 委托与测试钩子域（批次 pip-test-hooks）：ZCODE_CUA_LIVE_NATIVE=="1" 门下
# 注册本域 8 钩子（[E] 官方 RegisterPip 0x8e270-0x8e290 + Init 0x41c8-0x42f8；
# 基线 136 导出面不变——官方默认探针 136=136 一致）。live 块其余 8 名
# （pipGetWindowBounds/pipSetLiveLegacyCaptureDelay/pipGetLiveLegacyCaptureDiagnostics/
# pipGetStackTargets/pipMoveInteractionTestPanelToPoint/pipSampleInteractionOwnershipAtPoint/
# pipVerifyInitialHitSurface/pipEvaluateDoubleClickActivation）属 A-M/诊断域，
# 由对应批次在同一门内追加（对接锚）。——
PIP_TEST_HOOKS = [
    "pipStartInteractionTestPanel",
    "pipSimulateUserInputDisableReleaseRace",
    "pipSimulateSyntheticAdmissionTimeoutFencing",
    "pipSimulateSyntheticReservationInterleaving",
    "pipSimulateForeignContinuationPassThrough",
    "pipSimulatePersistentCaptureFailures",
    "pipSimulateTimeoutDrainRecovery",
    "projectFrameContentForTest",
]
parts.append(
    "  // [S] ZCODE_CUA_LIVE_NATIVE==\\"1\\" 测试钩子门（官方 RegisterPip 0x8e270 +\\n"
    "  // Init 0x41c8 [E]；基线 136 不变）——pip-test-hooks 批次\\n"
    "  if (PipLiveNativeTestHooksEnabled()) {")
for _h in PIP_TEST_HOOKS:
    parts.append(f'    exports.Set("{_h}", Napi::Function::New(env, Mac_{_h}, "{_h}"));')
parts.append("  }")''')

if FAILED:
    for f in FAILED:
        print("锚缺失:", f, file=sys.stderr)
    sys.exit(1)

GEN.write_text(src, encoding="utf-8")
print(f"pip-test-hooks 域补丁完成：12 点替换/插入全部命中 → {GEN}")
