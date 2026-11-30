#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""焦点守卫与后台 worker 域补丁（2026-11-20 取证）。

对 generate-mac-rebuilt.py 内嵌 C++/ObjC++ 模板实现焦点域深层（官方
ax_native.node 反汇编逐指令还原），共 10 点：

  1   SyntheticFocusGuard 族插入（DroraSyntheticFocusGuard/FocusFrontmostPid/
      FocusGuardRestoreFrontmostEq + NSWorkspaceDidActivateApplicationNotification
      观测块 + 350ms dispatch_after 超时还原；ctor@0x3edf4、block_invoke_1@0x3f128、
      block_invoke_2@0x3f224、FocusGuardRestoreFrontmost@0x3f334）
  2   BackgroundInputSessionState 扩展（SyntheticFocusSession@0x5a290 栈布局增量：
      psn+0x70/frontmostMismatch+0x01/expectedBounds+0x30）+ 焦点账本原子对
      （0xbc1a4 pid / 0xbc1a8 focusEndMs，stlr/ldar 对）
  3   ClockUptimeNanos 消费收口（批次 4 预留→EnforceActiveState 5 处
      CGEventSetTimestamp(e, clock_gettime_nsec_np(CLOCK_UPTIME_RAW)) 接入）
  4   SLPSPostEventRecordTo 消费收口（结构布局已核实：(&psn, rec248)，
      rec{+4:0xf8,+8:0xd,+0x3c:windowId LE,+0x8a:相位 1=focus/2=unfocus}；
      PostFocusRecordStatus@0x5bd54 / PostFocusRecord@0x5be7c）
  5   焦点会话状态机插入（DroraPostFocusRecord 族 / DroraMakeSyntheticActivationClick
      @0x5c0c4 / DroraEnforceActiveState@0x5b004：unordered_map<int,Ledger> 语义面 +
      NSEvent type13/21 合成事件 + AX 窗口扫描 AXWindows/AXPosition/AXSize/
      AXActivationPoint 容差 1.0 + 返回码 0/1/3）
  6   performAction AXPress 接入真守卫（guardEngaged/focusSetStatus 由
      SyntheticFocusGuard 产物驱动，替换硬编码 "invalid_element"）
  7   BeginBackgroundWindowInputDetailedCore 深化（FrontmostPid/快照 psn/
      frontmostMismatch → EnforceActiveState（CPS 禁用门 0xbc1a0）→
      PostFocusRecordStatus(true) → focus_record_failed 上报 → commit 后 40ms）
  8   EndBackgroundWindowInputDetailedCore 深化（session_mismatch 增 windowId 维 /
      快照清全局后 100ms → SLPS unfocus 记录（相位 2）+ native_status → 40ms →
      光标容差 0.5 → 账本 stlr 提交）
  9   OpenApplicationInBackground(Async) 重写（双空→false / >4096 字节→false /
      name→fullPathForApplication: 路径 / [NSWorkspaceOpenConfiguration configuration]
      + setActivates:NO + setAllowsRunningApplicationSubstitution:YES /
      同步版 completion_error=%ld NSLog / 异步版 TSFN
      "zcode-cua-background-application-open" + BackgroundApplicationOpenResult
      {ok,code,pid} + shared_ptr<atomic<bool>> 单次完成门）
  10  导出 C 符号 background_input_ms_since_focus_end_for_pid@0x52580
      （ldar 账本 → pid 不符/endMs==0 → -1；否则 now_ms−endMs，魔数除法
      0x431bde82d7b634db>>18 = ÷1e6 已 python 复算核实）

取证：官方 addon otool -tV 反汇编 + nm -p 符号表 + python3 字节扫描
（cfstring 反解 AXWindows/AXPosition/AXSize/AXActivationPoint/AXFocusedApplication）。
标注：[S]=反汇编/字节逐字；[E]=官方 addon 实测；[I]=按证据族推断。
锚文本以批次 4 合入后的生成器现状（8007 行）为准；assert 失败即非零退出
并打印锚名。安全铁律：合成事件/守卫按反汇编实现，演练仅垃圾参形态——
合法目标的真投递路径不执行（见 focus-guard-bg-worker.md 登记）。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
# 目标生成器：缺省=本脚本所在 batches/ 的上一级（仓库内 generate-mac-rebuilt.py）；
# 显式传参时以参数为准（/tmp 演练副本用）。本脚本自身不改任何其他文件。
TARGET = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / "generate-mac-rebuilt.py"


def die(anchor: str) -> None:
    print(f"[focus-guard-bg-worker] 锚未命中或计数异常: {anchor}", file=sys.stderr)
    sys.exit(1)


def apply(text: str, old: str, new: str, name: str, count: int = 1) -> str:
    n = text.count(old)
    if n != count:
        die(name + f" (count={n}, want={count})")
    print(f"[focus-guard-bg-worker] 锚 {name}: {n} 处替换")
    return text.replace(old, new, count)


# =====================================================================
# 段 1：SyntheticFocusGuard 族（插入 Mac_setFocused 之前；仅依赖 AxErrName@1629）
# =====================================================================
GUARD_FAMILY = r'''
// —— 5i-1 合成焦点守卫族（2026-11-20 焦点域批次，逐指令还原）——
// [S] 官方符号族（nm）：SyntheticFocusGuard::ctor@0x3edf4（int pid,
// PressFocusDiagnostics*）+ ctor 两 block_invoke@0x3f128/0x3f224 +
// FocusGuardRestoreFrontmost@0x3f334 + FrontmostPid@0x5aee4；
// 构造点：PerformAction@0x134f8（AXPress 诊断面）与 ClickElementAtPoint@0xeba0
//（elements 域消费，本仓由 performAction 接入）。
// 全局布局（__data 0xbb0e70 族字节核实）：+0x0 active 字节、+0x8 observer token、
// +0x48 generation 计数（uint64）；g_originalFrontmostPid 独立 int32@0xbbb00。
static int32_t g_guardOriginalFrontmostPid = -1;  // [S] block_invoke_2 尾写 -1 复位
static uint8_t g_guardActive = 0;                 // [S] 0xbb0e70 字节
static id g_guardObserver = nil;                  // [S] 0xbb0e78（MRC 手工持有）
static uint64_t g_guardGeneration = 0;            // [S] 0xbb0eb8 计数
// [S] FrontmostPid@0x5aee4：frontmostApplication pid；nil → 0（非 -1）。
static int32_t FocusFrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}
// [S] FocusGuardRestoreFrontmost@0x3f334：origPid<1 直返；runningApplications
// 原序扫描命中 pid → activateWithOptions:0（x2=#0x0，非 IgnoringOtherApps）后 break。
static void FocusGuardRestoreFrontmostEq() {
  const int32_t orig = g_guardOriginalFrontmostPid;
  if (orig < 1) return;
  for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications) {
    if (app.processIdentifier == orig) {
      [app activateWithOptions:0];
      break;
    }
  }
}
// [S] SyntheticFocusGuard 逐指令还原（消费面=PerformAction 的 PressFocusDiagnostics：
// diag+0x1 engaged 字节、diag+0x18 focusSetStatus 串指针——成功 NULL）。
class DroraSyntheticFocusGuard {
 public:
  DroraSyntheticFocusGuard(int32_t pid, bool *engaged, const char **focusSetStatus) {
    // 0x3ee0c：pid<1 整体 no-op（diag 不动）。
    if (pid < 1) return;
    int32_t originalFront = -1;
    bool alreadyFront = false;
    @autoreleasepool {
      NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
      if (front != nil) {
        if (front.processIdentifier == pid) alreadyFront = true;  // 0x3ee58
        else originalFront = front.processIdentifier;             // 0x3ee60
      }  // front==nil → originalFront 保持 -1（0x3ee70）
    }
    // 0x3f084：目标已前台 → 守卫整体 no-op（无 AX set/无观测/无超时还原）。
    if (alreadyFront) return;
    // 0x3ee74-0x3eec8：系统级 AXFocusedApplication 置目标（合成焦点）。
    AXError err = kAXErrorCannotComplete;  // -25204：双元素分配失败路径（0x3eec0）
    AXUIElementRef sys = AXUIElementCreateSystemWide();
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (sys != nullptr && app != nullptr) {
      // [S] cfstring@0xb5ab8 字节反解=AXFocusedApplication（20 字节含 NUL）。
      err = AXUIElementSetAttributeValue(sys, CFSTR("AXFocusedApplication"), app);
      CFRelease(sys);
    } else if (sys != nullptr) {
      CFRelease(sys);
    }
    if (app != nullptr) CFRelease(app);
    // 0x3eed0-0x3efa8：诊断面（15 案 AXError→名跳转表，与 AxErrName 同表）。
    if (engaged != nullptr) *engaged = true;
    if (focusSetStatus != nullptr)
      *focusSetStatus = AxErrName(err);  // 成功 → nullptr（0x3ef14 x8=0）
    // 0x3efac-0x3efcc：全局发布 + generation 自增。
    g_guardOriginalFrontmostPid = originalFront;
    g_guardActive = 1;
    const uint64_t gen = ++g_guardGeneration;
    // 0x3efd4-0x3f030：观测者单次注册（token 存全局，旧 token 先释放）。
    if (g_guardObserver == nil) {
      g_guardObserver = [[NSNotificationCenter defaultCenter]
          addObserverForName:NSWorkspaceDidActivateApplicationNotification
                      object:nil
                         queue:nil
                  usingBlock:^(NSNotification *note) {
                    // [S] block_invoke_1@0x3f128：守卫激活期他应用激活 → 立即还原
                    //（还原目标自身激活放行；0x3f190 app==nil 直返）。
                    if (g_guardActive != 1) return;
                    NSRunningApplication *activated =
                        note.userInfo[NSWorkspaceApplicationKey];
                    if (activated == nil) return;
                    if (activated.processIdentifier == g_guardOriginalFrontmostPid) return;
                    FocusGuardRestoreFrontmostEq();
                  }];
      CFRetain((CFTypeRef)g_guardObserver);  // MRC：addObserver 返回 autoreleased
    }
    // [S] 0x14dc9380ns=350ms；dispatch_after 主队列；代际校验 block_invoke_2@0x3f224。
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 350 * NSEC_PER_MSEC),
                   dispatch_get_main_queue(), ^{
      if (gen != g_guardGeneration) return;  // 已被新守卫接管
      g_guardActive = 0;
      if (g_guardObserver != nil) {
        [[NSNotificationCenter defaultCenter] removeObserver:g_guardObserver];
        CFRelease((CFTypeRef)g_guardObserver);
        g_guardObserver = nil;
      }
      // [S] 0x3f294-0x3f2e8：origFront>0 → AXFocusedApplication 还原原前台应用。
      const int32_t orig = g_guardOriginalFrontmostPid;
      AXUIElementRef sys2 = AXUIElementCreateSystemWide();
      if (orig > 0) {
        AXUIElementRef app2 = AXUIElementCreateApplication(orig);
        if (sys2 != nullptr && app2 != nullptr) {
          AXUIElementSetAttributeValue(sys2, CFSTR("AXFocusedApplication"), app2);
          CFRelease(app2);
        }
        if (sys2 != nullptr) CFRelease(sys2);
      } else if (sys2 != nullptr) {
        CFRelease(sys2);
      }
      FocusGuardRestoreFrontmostEq();
      g_guardOriginalFrontmostPid = -1;
    });
  }
};

'''

# =====================================================================
# 段 2：会话结构扩展 + 账本原子对
# =====================================================================
STRUCT_OLD = '''struct BackgroundInputSessionState {
  bool active = false;
  int32_t pid = 0;
  uint32_t windowId = 0;
  std::string bundle;
  int32_t originalFrontmostPid = 0;
  double originalCursor[2] = {0.0, 0.0};
};
static BackgroundInputSessionState g_bgInputSession;  // [S] BackgroundInputWorker 会话面
static std::mutex g_bgInputMutex;'''

STRUCT_NEW = '''struct BackgroundInputSessionState {
  bool active = false;
  int32_t pid = 0;
  uint32_t windowId = 0;
  std::string bundle;
  int32_t originalFrontmostPid = 0;
  double originalCursor[2] = {0.0, 0.0};
  // —— 5i-2 焦点域增量（SyntheticFocusSession@0x5a290 栈布局逐字段核实）——
  // +0x70 PSN（GetProcessForPID 产物，SLPSPostEventRecordTo 首参）；
  // +0x01 frontmostMismatch（origFront != target.pid）；
  // +0x30 expectedBounds（官方 3 参 JS 面无界 → CGRectZero，Enforce 点击对
  // 以 CGRectIsEmpty 门跳过）。
  ProcessSerialNumber psn = {0, 0};
  bool frontmostMismatch = false;
  CGRect expectedBounds = {};
};
static BackgroundInputSessionState g_bgInputSession;  // [S] BackgroundInputWorker 会话面
static std::mutex g_bgInputMutex;
// [S] 焦点结束账本原子对（官方 0xbc1a4/0xbc1a8；EndFocusLocked@0x5ade4/0x5ade8
// stlr 写、background_input_ms_since_focus_end_for_pid@0x52580 ldar 读）：
// (pid, focusEndAtMs) 单槽——C 导出面与本仓 end 路径的跨线程握手点。
static std::atomic<int32_t> g_focusLedgerPid{0};
static std::atomic<int64_t> g_focusLedgerEndMs{0};'''

# =====================================================================
# 段 3：ClockUptimeNanos 消费收口（注释 + 去 unused）
# =====================================================================
CLOCK_OLD = '''// [S] 官方时间戳模式（_CGEventSetTimestamp 为真实导入符号；EnforceActiveState@0x5b73c/
// 0x5bbb0/0x5bbe0/0x5bc04 等 5 处同型）：每事件投递前
// CGEventSetTimestamp(e, clock_gettime_nsec_np(8))（mov w0,#0x8=CLOCK_UPTIME_RAW，纳秒）
// 再 CGEventPostToPid(pid,e)。消费方 SyntheticFocusSession（focus 域）未在本仓实现，
// 助手先落地待 focus 域批次接入（见批次清单 limitation）。
static uint64_t __attribute__((unused)) ClockUptimeNanos() {
  return clock_gettime_nsec_np((clockid_t)8);
}'''
CLOCK_NEW = '''// [S] 官方时间戳模式（_CGEventSetTimestamp 为真实导入符号；EnforceActiveState@0x5b73c/
// 0x5bbb0/0x5bbe0/0x5bc04 等 5 处同型）：每事件投递前
// CGEventSetTimestamp(e, clock_gettime_nsec_np(8))（mov w0,#0x8=CLOCK_UPTIME_RAW，纳秒）
// 再 CGEventPostToPid(pid,e)。焦点域批次（5i）已接入消费：DroraEnforceActiveState
// 基事件与合成点击 down/up 三投递点逐事件取时（与官方逐点对齐）。
static uint64_t ClockUptimeNanos() {
  return clock_gettime_nsec_np((clockid_t)8);
}'''

# =====================================================================
# 段 4：SLPSPostEventRecordTo 注释收口
# =====================================================================
SLPS_OLD = '''  // [S] SLPSPostEventRecordTo 签名核实（2026-11-20 反汇编）：3 调用点
  // （EndFocusLocked@0x5ace0/PostFocusRecordStatus@0x5bdfc/PostFocusRecord@0x5bf14）
  // 均为 (ptr, ptr)→返回值一处被比较（0x5acec cmp w0）——参数是 focus record 结构
  // （x1=栈上 record，非 CGEventRef），布局未完整核实，维持仅解析上报不调用。
  int (*slpsPostEventRecordTo)(const void *, const void *) = nullptr;'''
SLPS_NEW = '''  // [S] SLPSPostEventRecordTo 签名+布局核实（2026-11-20 焦点域批次收口）：3 调用点
  // （EndFocusLocked@0x5ace0/PostFocusRecordStatus@0x5bdfc/PostFocusRecord@0x5bf14）
  // 均为 (&session.psn /*session+0x70*/, &rec248)→OSStatus（0x5acec cmp w0）。
  // rec 全零起步：+0x4=0xf8（248 结构尺寸自述）、+0x8=0x0d、+0x3c..0x3f=windowId
  // 小端、+0x8a=相位码（1=focus 记录 / 2=unfocus 记录）。消费见
  // DroraPostFocusRecord 族（5i-5）。
  int (*slpsPostEventRecordTo)(const void *, const void *) = nullptr;'''

# =====================================================================
# 段 5：焦点会话状态机（插入 PostBackgroundMouseEvent 之后、CgWindowLiveInfo 之前）
# =====================================================================
SESSION_MACHINERY = r'''
// —— 5i-5 焦点会话状态机（BeginFocusLockedDetailed/EndFocusLocked/EnforceActiveState）——
// [S] SLPSPostEventRecordTo 消费族：PostFocusRecordStatus@0x5bd54（相位 =
// bool ? 1 : 2，cinc 语义）与 PostFocusRecord@0x5be7c（恒相位 2，bool 形参
// 未消费）逐指令同型——构造 rec248 后以 (&psn, &rec) 调用，返回 OSStatus。
static int DroraPostFocusRecord(const BackgroundInputSessionState &s, uint8_t phase) {
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.slpsPostEventRecordTo == nullptr) return -1;  // 符号缺失按失败（官方该路径前置已拦）
  uint8_t rec[248] = {0};
  rec[0x4] = 0xf8;
  rec[0x8] = 0x0d;
  const uint32_t wid = s.windowId;
  rec[0x3c] = (uint8_t)(wid & 0xff);
  rec[0x3d] = (uint8_t)((wid >> 8) & 0xff);
  rec[0x3e] = (uint8_t)((wid >> 16) & 0xff);
  rec[0x3f] = (uint8_t)((wid >> 24) & 0xff);
  rec[0x8a] = phase;
  return syms.slpsPostEventRecordTo(&s.psn, rec);
}
// [S] PostFocusRecordStatus@0x5bd54：BeginFocus 前台失配路径消费（相位 1）。
static int DroraPostFocusRecordStatus(const BackgroundInputSessionState &s, bool focus) {
  return DroraPostFocusRecord(s, focus ? (uint8_t)1 : (uint8_t)2);
}
// [S] PostFocusRecord@0x5be7c：EndFocus unfocus 记录（恒相位 2）。
static int DroraPostFocusRecordEnd(const BackgroundInputSessionState &s) {
  return DroraPostFocusRecord(s, (uint8_t)2);
}
// [S] MakeSyntheticActivationClick(bool,int64,CGRect,CGPoint)@0x5c0c4 逐指令：
// NSEvent mouseEventWithType:(down?1:2) location:pt modifierFlags:0 timestamp:0
// windowNumber:windowId context:nil eventNumber:(down?1:2) clickCount:1 pressure:1.0
// → CGEvent（CFRetain 转持有）→ CGEventSetFlags(0) / CGEventSetLocation(pt) →
// CGEventSetIntegerValueField (e,3,0)/(e,7,3)/(e,0x5b,windowId)/(e,0x5c,windowId) →
// dlsym 版 CGEventSetWindowLocation(e, loc.x−rect.minX, loc.y−rect.minY)
//（点击点转窗内相对坐标；[0xbc1f0] 句柄即 BgInputSyms().cgEventSetWindowLocation）。
static CGEventRef DroraMakeSyntheticActivationClick(bool down, int64_t windowId,
                                                    CGRect rect, CGPoint pt) {
  NSEvent *ev = [NSEvent
      mouseEventWithType:(down ? NSEventTypeLeftMouseDown : NSEventTypeLeftMouseUp)
                 location:pt
           modifierFlags:0
               timestamp:0
            windowNumber:(NSInteger)windowId
                 context:nil
              eventNumber:(down ? 1 : 2)
               clickCount:1
                 pressure:1.0];
  if (ev == nil) return nullptr;
  CGEventRef cg = ev.CGEvent;
  if (cg == nil) return nullptr;
  CFRetain(cg);
  CGEventSetFlags(cg, 0);
  CGEventSetLocation(cg, pt);
  // [S] 字段值逐字（0x5c194/0x5c1a0/0x5c1b4/0x5c1c4：3←0、7←3、0x5b←windowId、
  // 0x5c←windowId）；CGEventField 为枚举，C++ 下需显式转换。
  CGEventSetIntegerValueField(cg, (CGEventField)3, 0);
  CGEventSetIntegerValueField(cg, (CGEventField)7, 3);
  CGEventSetIntegerValueField(cg, (CGEventField)0x5b, windowId);
  CGEventSetIntegerValueField(cg, (CGEventField)0x5c, windowId);
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.cgEventSetWindowLocation != nullptr) {
    const CGPoint loc = CGEventGetLocation(cg);
    syms.cgEventSetWindowLocation(cg, loc.x - CGRectGetMinX(rect),
                                  loc.y - CGRectGetMinY(rect));
  }
  return cg;
}
// [S] EnforceActiveState@0x5b004（unordered_map<int,SyntheticFocusLedger>@0xbc1b8
// 语义面还原；节点布局 {next,hash,key int@0x10,state 字节@0x14,posted 字节@0x15,
// frontPid int@0x18}）。返回码：0=无需动作/已投递/前台已达标；1=仅基事件；
// 3=基事件+合成点击对。BeginFocus 将返回值存入 BeginFocusOutcome.status（-1=未执行）。
static int DroraEnforceActiveState(const BackgroundInputSessionState &s) {
  struct FocusLedger { uint8_t state = 0; uint8_t posted = 0; int32_t frontPid = 0; };
  static std::mutex ledgerMutex;
  static std::unordered_map<int32_t, FocusLedger> ledgers;
  const int32_t front = FocusFrontmostPid();
  FocusLedger *ledger = nullptr;
  {
    std::lock_guard<std::mutex> lock(ledgerMutex);
    auto it = ledgers.find(s.pid);
    if (front == s.pid) {
      // 0x5b25c：目标已前台 → 删除账本（若在）→ 返回 0。
      if (it != ledgers.end()) ledgers.erase(it);
      return 0;
    }
    if (it != ledgers.end() && it->second.frontPid != front)
      ledgers.erase(it);  // 0x5b270：前台已换 → 删除重建；frontPid 相同 → 复用（0x5b264）
    // operator[]：新建条目三字段全零（官方新节点 0x5b358 stp/xzr 初始化）；
    // 复用条目保持原 state/posted（0x5b6b4 posted 位幂等门）。
    ledger = &ledgers[s.pid];
  }
  if (ledger->posted) return 0;  // 0x5b6b4：已投递直返 0
  const uint8_t state = ledger->state;
  const uint32_t wid = s.windowId;
  @autoreleasepool {
    CGEventRef base = nullptr;
    if (state == 1) {
      // 0x5b6cc-0x5b778：NSEvent type 21（subtype -32768/data1=0/data2=0）→ CGEvent →
      // 时间戳=CLOCK_UPTIME_RAW 纳秒 → CGEventPostToPid(pid)。posted=1、返回 1。
      NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)21 location:NSZeroPoint
                                  modifierFlags:0 timestamp:0 windowNumber:0
                                       context:nil subtype:-32768 data1:0 data2:0];
      base = ev == nil ? nullptr : ev.CGEvent;
      if (base != nullptr) CFRetain(base);
    } else {
      // 0x5b77c-0x5b7ec：NSEvent type 13（subtype 1/windowNumber=windowId/
      // data1=0/data2=0/flags=(windowId!=0 ? 0xc0000 : 0)）→ CGEvent。
      NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)13 location:NSZeroPoint
                                  modifierFlags:(wid != 0 ? 0xc0000 : 0) timestamp:0
                                    windowNumber:(NSInteger)wid
                                       context:nil subtype:1 data1:0 data2:0];
      base = ev == nil ? nullptr : ev.CGEvent;
      if (base != nullptr) CFRetain(base);
    }
    if (base == nullptr) return 0;  // 事件面缺失 → 无动作
    int rv = 1;
    CGEventRef clickDown = nullptr, clickUp = nullptr;
    if (state != 1 && wid != 0 && !CGRectIsEmpty(s.expectedBounds)) {
      // 0x5b7f8-0x5ba80：AX 窗口扫描——AXWindows 数组逐窗读 AXPosition/AXSize
      //（AXValue 类型 1/2）与 expectedBounds 四字段差 ≤1.0 命中后，读
      // AXActivationPoint（cfstring@0xb5b58 字节反解）且
      // CGRectContainsPoint(CGRectInset(bounds,-1,-1), pt) → 点击点。
      AXUIElementRef app = AXUIElementCreateApplication(s.pid);
      bool matched = false;
      CGPoint activation = CGPointZero;
      CGRect found = CGRectNull;
      if (app != nullptr) {
        CFArrayRef windows = nullptr;
        if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"),
                                          (CFTypeRef *)&windows) == kAXErrorSuccess &&
            windows != nullptr && CFGetTypeID(windows) == CFArrayGetTypeID()) {
          const CFIndex n = CFArrayGetCount(windows);
          for (CFIndex i = 0; i < n && !matched; i++) {
            AXUIElementRef w = (AXUIElementRef)CFArrayGetValueAtIndex(windows, i);
            if (w == nullptr) continue;
            CGPoint pos = CGPointZero;
            CGSize size = CGSizeZero;
            AXValueRef v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXPosition"), (CFTypeRef *)&v) !=
                    kAXErrorSuccess || v == nullptr)
              continue;
            if (CFGetTypeID(v) != AXValueGetTypeID() ||
                !AXValueGetValue(v, kAXValueTypeCGPoint, &pos)) {
              CFRelease(v);
              continue;
            }
            CFRelease(v);
            v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXSize"), (CFTypeRef *)&v) !=
                    kAXErrorSuccess || v == nullptr)
              continue;
            if (CFGetTypeID(v) != AXValueGetTypeID() ||
                !AXValueGetValue(v, kAXValueTypeCGSize, &size)) {
              CFRelease(v);
              continue;
            }
            CFRelease(v);
            if (fabs(pos.x - s.expectedBounds.origin.x) > 1.0 ||
                fabs(pos.y - s.expectedBounds.origin.y) > 1.0 ||
                fabs(size.width - s.expectedBounds.size.width) > 1.0 ||
                fabs(size.height - s.expectedBounds.size.height) > 1.0)
              continue;
            v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXActivationPoint"),
                                              (CFTypeRef *)&v) != kAXErrorSuccess ||
                v == nullptr)
              continue;
            bool okPt = CFGetTypeID(v) == AXValueGetTypeID() &&
                        AXValueGetValue(v, kAXValueTypeCGPoint, &activation);
            CFRelease(v);
            if (!okPt) continue;
            found = CGRectMake(pos.x, pos.y, size.width, size.height);
            matched = CGRectContainsPoint(
                CGRectInset(s.expectedBounds, -1.0, -1.0), activation);
          }
          CFRelease(windows);
        }
      }
      if (app != nullptr) CFRelease(app);
      if (matched) {
        // 0x5bb24-0x5bb6c：down/up 对（点击点=AXActivationPoint，窗矩形=命中窗）。
        clickDown = DroraMakeSyntheticActivationClick(true, (int64_t)wid, found, activation);
        clickUp = DroraMakeSyntheticActivationClick(false, (int64_t)wid, found, activation);
        rv = (clickDown != nullptr && clickUp != nullptr) ? 3 : 1;
      }
    }
    // 0x5bbb0-0x5bc10：三投递点逐事件 CLOCK_UPTIME_RAW 时间戳（ClockUptimeNanos）。
    CGEventSetTimestamp(base, ClockUptimeNanos());
    CGEventPostToPid((pid_t)s.pid, base);
    if (rv == 3) {
      CGEventSetTimestamp(clickDown, ClockUptimeNanos());
      CGEventPostToPid((pid_t)s.pid, clickDown);
      CGEventSetTimestamp(clickUp, ClockUptimeNanos());
      CGEventPostToPid((pid_t)s.pid, clickUp);
    }
    CFRelease(base);
    if (clickDown != nullptr) CFRelease(clickDown);
    if (clickUp != nullptr) CFRelease(clickUp);
    // 0x5bc40-0x5bc4c：state=0x0101（state=1+posted=1）+ frontPid 记账。
    ledger->state = 1;
    ledger->posted = 1;
    ledger->frontPid = front;
    return rv;
  }
}
'''

# =====================================================================
# 段 6：performAction AXPress 接入真守卫
# =====================================================================
PRESS_OLD = '''    focusedPidAfter = focusedPidBefore;  // 官方内部 set 失败路径 [E] invalid_element
    int32_t targetPid = AxPidOf(el);
    NSRunningApplication *tapp = [NSRunningApplication runningApplicationWithProcessIdentifier:targetPid];
    Napi::Object d = Napi::Object::New(env);
    d.Set("guardEngaged", Napi::Boolean::New(env, tapp == nil || targetPid != frontmost));'''
PRESS_NEW = '''    int32_t targetPid = AxPidOf(el);
    // [S] PerformAction@0x134f8：AXPress 构造 SyntheticFocusGuard(pid,&diag)
    //（ctor@0x3edf4 逐指令复刻，5i-1）：pid<1 或目标已前台 → no-op（diag 不动）；
    // 否则 AXFocusedApplication 置目标 + NSWorkspace 激活观测 + 350ms 超时还原。
    bool guardEngaged = false;
    const char *focusSetStatus = nullptr;
    DroraSyntheticFocusGuard guard(targetPid, &guardEngaged, &focusSetStatus);
    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面）。
    AXUIElementRef sys2 = AXUIElementCreateSystemWide();
    if (sys2 != nullptr) {
      AXUIElementRef fa2 = nullptr;
      if (AxCopyAttr(sys2, (CFStringRef)kAXFocusedApplicationAttribute, (CFTypeRef *)&fa2) &&
          fa2 != nullptr) {
        focusedPidAfter = AxPidOf(fa2);
        CFRelease(fa2);
      }
      CFRelease(sys2);
    }
    Napi::Object d = Napi::Object::New(env);
    d.Set("guardEngaged", Napi::Boolean::New(env, guardEngaged));  // [S] diag+0x1'''

PRESS_STATUS_OLD = '''    d.Set("focusSetStatus", Napi::String::New(env, "invalid_element"));  // [E]'''
PRESS_STATUS_NEW = '''    // [S] diag+0x18：AxErrName(AXFocusedApplication set 结果)，成功 → null。
    //（[E] 既有观察 "invalid_element" = 该环境 set 失败 kAXErrorInvalidUIElement
    // 的真实派生值——真守卫接入后同环境重现同值，非法元素路径不触及。）
    d.Set("focusSetStatus", focusSetStatus != nullptr
                                ? (Napi::Value)Napi::String::New(env, focusSetStatus)
                                : (Napi::Value)env.Null());'''

# =====================================================================
# 段 7：Begin 核心深化
# =====================================================================
BEGIN_OLD = '''  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  if (front == nil) return BeginDetailedFail(env, "focus_record_failed", noMissing);  // [S]
  CGPoint cur = CurrentCGPoint();
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active)
      return BeginDetailedFail(env, "session_busy", noMissing);  // [S] 会话单例
  }'''
BEGIN_NEW = '''  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  if (front == nil) return BeginDetailedFail(env, "focus_record_failed", noMissing);  // [S]
  // [S] BeginFocusLockedDetailed@0x5a7c8-0x5a7d8：origFront=FrontmostPid()（nil→0），
  // origCursor=CursorPoint()；前台失配位 0x5a874-0x5a884（origFront != pid）。
  const int32_t origFront = FocusFrontmostPid();
  CGPoint cur = CurrentCGPoint();
  const bool frontmostMismatch = origFront != pid;
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active)
      return BeginDetailedFail(env, "session_busy", noMissing);  // [S] 会话单例
  }'''

# Begin 侧在窗口校验后、事件投递前插入：会话快照 + EnforceActiveState + 焦点记录
BEGIN_ENFORCE_ANCHOR = "  // [I] 投递点取窗中心（官方字面量含 AXActivationPoint，真值应取 AX 激活点，此处近似）。"
BEGIN_ENFORCE_BLOCK = '''  // —— 5i-7 BeginFocusLockedDetailed 深化（窗口校验后、投递前——官方序）——
  // [S] 会话快照（SyntheticFocusSession@0x5a768-0x5a7f8 字段族）：psn 直存
  // session+0x70（SLPSPostEventRecordTo 首参），frontmostMismatch 位 0x5a874。
  BackgroundInputSessionState pending{};
  pending.pid = pid;
  pending.windowId = (uint32_t)windowId;
  pending.bundle = bundle;
  pending.psn = psn;
  pending.frontmostMismatch = frontmostMismatch;
  pending.expectedBounds = CGRectZero;  // 3 参 JS 面无期望界（官方缺省零矩形）
  pending.originalFrontmostPid = origFront;
  pending.originalCursor[0] = cur.x;
  pending.originalCursor[1] = cur.y;
  // [S] EnforceActiveState 接入（0x5a88c-0x5a8a4）：仅前台失配且未禁用 CPS
  //（ldarb 0xbc1a0 = g_cpsActivationDisabled）时执行合成激活（先于事件投递，
  // 与官方 BeginFocus→worker 投递序一致）；返回值入 BeginFocusOutcome.status
  //（-1=未执行，官方初值；不入 JS 面——BeginOutcomeToJs 无该键）。
  int32_t enforceStatus = -1;
  if (frontmostMismatch && !g_cpsActivationDisabled)
    enforceStatus = DroraEnforceActiveState(pending);
  (void)enforceStatus;
  // [S] 0x5a8b4-0x5a818：前台失配 → PostFocusRecordStatus(session, true)（相位 1）；
  // 非 0 → reason=focus_record_failed + native_status=st（0x5a808 str w0,[x19,#0x10]）。
  if (frontmostMismatch && DroraPostFocusRecordStatus(pending, true) != 0) {
    Napi::Array miss = MissingSymsArray(env, syms.missing);
    return BeginDetailedShape(env, false, "focus_record_failed", env.Null(), -1, 0, 0,
                              env.Null(), env.Null(), env.Null(), env.Null(),
                              env.Null(), miss);
  }
'''

BEGIN_COMMIT_OLD = '''  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    g_bgInputSession.active = true;
    g_bgInputSession.pid = pid;
    g_bgInputSession.windowId = (uint32_t)windowId;
    g_bgInputSession.bundle = bundle;
    g_bgInputSession.originalFrontmostPid = front.processIdentifier;
    g_bgInputSession.originalCursor[0] = cur.x;
    g_bgInputSession.originalCursor[1] = cur.y;
  }'''
BEGIN_COMMIT_NEW = '''  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    g_bgInputSession = pending;
    g_bgInputSession.active = true;
  }
  // [S] 0x5a96c-0x5a97c：前台失配 commit 后固定 sleep 40ms（0x2625a00）。
  if (frontmostMismatch)
    std::this_thread::sleep_for(std::chrono::nanoseconds(40000000));'''

# =====================================================================
# 段 8：End 核心深化
# =====================================================================
END_MISMATCH_OLD = '''  // [S] session_mismatch 字面量；[I] 显式 pid 与会话不符时按其上报。
  if (info.Length() >= 1 && info[0].IsNumber() &&
      info[0].As<Napi::Number>().Int32Value() != g_bgInputSession.pid) {'''
END_MISMATCH_NEW = '''  // [S] session_mismatch 字面量；[I] 显式 pid（或 windowId，EndFocusLocked@0x5aacc
  // 双维比对 g_activeSession.pid/windowId）与会话不符时按其上报。
  if ((info.Length() >= 1 && info[0].IsNumber() &&
       info[0].As<Napi::Number>().Int32Value() != g_bgInputSession.pid) ||
      (info.Length() >= 3 && info[2].IsNumber() &&
       (uint32_t)info[2].As<Napi::Number>().Int32Value() != g_bgInputSession.windowId)) {'''

END_BODY_OLD = '''  // [I] 会话命中：核对 frontmost/cursor（frontmost_changed / cursor_moved → ok:false [S]）
  const int32_t pid = g_bgInputSession.pid;
  const uint32_t windowId = g_bgInputSession.windowId;
  const int32_t origFront = g_bgInputSession.originalFrontmostPid;
  const double origCur[2] = {g_bgInputSession.originalCursor[0], g_bgInputSession.originalCursor[1]};
  g_bgInputSession.active = false;  // [I] end 即关闭会话
  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  const int32_t liveFront = front != nil ? front.processIdentifier : -1;
  CGPoint cur = CurrentCGPoint();
  Napi::Array origCurArr = Napi::Array::New(env, 2);
  origCurArr[(uint32_t)0] = Napi::Number::New(env, origCur[0]);
  origCurArr[(uint32_t)1] = Napi::Number::New(env, origCur[1]);
  Napi::Array liveCurArr = Napi::Array::New(env, 2);
  liveCurArr[(uint32_t)0] = Napi::Number::New(env, cur.x);
  liveCurArr[(uint32_t)1] = Napi::Number::New(env, cur.y);
  const bool frontChanged = liveFront != origFront;
  const bool cursorMoved = cur.x != origCur[0] || cur.y != origCur[1];
  o.Set("ok", Napi::Boolean::New(env, !frontChanged && !cursorMoved));
  o.Set("reason", Napi::String::New(env,
      frontChanged ? "frontmost_changed" : cursorMoved ? "cursor_moved" : "ok"));  // [S]
  o.Set("native_status", Napi::Number::New(env, 0));  // [I] CG 路径 0'''
END_BODY_NEW = '''  // [S] EndFocusLocked@0x5ab1c-0x5ae0c 语义：快照会话 → 立即清全局（含 active
  // release-store 清零）→ 固定 100ms（0x5f5e100）→ 前台失配且未禁用 CPS →
  // SLPS unfocus 记录（相位 2，失败上报 native_status）→ 40ms → 读 live
  // front/cursor → 判定（光标容差 0.5）→ 账本 stlr 提交。
  const int32_t pid = g_bgInputSession.pid;
  const uint32_t windowId = g_bgInputSession.windowId;
  const int32_t origFront = g_bgInputSession.originalFrontmostPid;
  const double origCur[2] = {g_bgInputSession.originalCursor[0], g_bgInputSession.originalCursor[1]};
  const bool snapMismatch = g_bgInputSession.frontmostMismatch;
  const ProcessSerialNumber snapPsn = g_bgInputSession.psn;
  const uint32_t snapWindowId = g_bgInputSession.windowId;
  g_bgInputSession.active = false;  // [I] end 即关闭会话（官方 0x5ac20 stlrb 清零）
  // [S] 0x5ac34-0x5ac44：unfocus 记录前固定 100ms 间隔。
  std::this_thread::sleep_for(std::chrono::nanoseconds(100000000));
  bool recordPosted = true;
  int recStatus = 0;
  if (snapMismatch && !g_cpsActivationDisabled) {
    BackgroundInputSessionState snap{};
    snap.pid = pid;
    snap.windowId = snapWindowId;
    snap.psn = snapPsn;
    recStatus = DroraPostFocusRecordEnd(snap);  // [S] 相位 2 unfocus 记录
    recordPosted = recStatus == 0;
    // [S] 0x5ad08-0x5ad18：记录后固定 sleep 40ms。
    std::this_thread::sleep_for(std::chrono::nanoseconds(40000000));
  }
  const int32_t liveFront = FocusFrontmostPid();  // [S] nil → 0
  CGPoint cur = CurrentCGPoint();
  Napi::Array origCurArr = Napi::Array::New(env, 2);
  origCurArr[(uint32_t)0] = Napi::Number::New(env, origCur[0]);
  origCurArr[(uint32_t)1] = Napi::Number::New(env, origCur[1]);
  Napi::Array liveCurArr = Napi::Array::New(env, 2);
  liveCurArr[(uint32_t)0] = Napi::Number::New(env, cur.x);
  liveCurArr[(uint32_t)1] = Napi::Number::New(env, cur.y);
  // [S] 0x5ad78/0x5ad8c：光标容差 0.5（fabs>0.5 → cursor_moved）。
  const bool frontChanged = liveFront != origFront;
  const bool cursorMoved = fabs(cur.x - origCur[0]) > 0.5 || fabs(cur.y - origCur[1]) > 0.5;
  o.Set("ok", Napi::Boolean::New(env,
                                  !frontChanged && !cursorMoved && recordPosted));
  o.Set("reason", Napi::String::New(env,
      frontChanged ? "frontmost_changed"
                   : cursorMoved ? "cursor_moved"
                                 : recordPosted ? "ok" : "unfocus_record_failed"));  // [S]
  o.Set("native_status", Napi::Number::New(env, (double)recStatus));  // [S] SLPS 记录 OSStatus
  // [S] 0x5add8/0x5ade8：账本 stlr 提交（仅前台失配）——C 导出面消费点。
  if (snapMismatch) {
    const int64_t nowMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count();
    g_focusLedgerPid.store(pid, std::memory_order_release);
    g_focusLedgerEndMs.store(nowMs, std::memory_order_release);
  }'''

# =====================================================================
# 段 9：OpenApplicationInBackground(Async) 重写
# =====================================================================
OPEN_SYNC_OLD = '''Napi::Value Mac_openApplicationInBackground(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackground(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [bid length] > 0 ? [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid] : nil;
  if (url == nil) return Napi::Boolean::New(env, false);  // [E] 无此 bundle → false
  NSWorkspaceOpenConfiguration *cfg = [[NSWorkspaceOpenConfiguration alloc] init];  // [I] 真后台启动
  cfg.activates = NO;
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg completionHandler:nil];
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_openApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackgroundAsync(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [bid length] > 0 ? [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid] : nil;
  auto d = Napi::Promise::Deferred::New(env);
  if (url == nil) { d.Resolve(Napi::Boolean::New(env, false)); return d.Promise(); }
  NSWorkspaceOpenConfiguration *cfg = [[NSWorkspaceOpenConfiguration alloc] init];
  cfg.activates = NO;
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg completionHandler:nil];
  d.Resolve(Napi::Boolean::New(env, true));
  return d.Promise();
}'''

OPEN_NEW = '''// —— 5i-9 后台开应用（2026-11-20 焦点域批次重写，OpenApplicationInBackground@
// 0xf208 / Async@0x10010 逐指令；旧实现仅 bundle 路径+alloc init 配置，四处失真）——
// PromiseBool 定义在下方键盘域（2551 行区），此处先行声明供 Async 早退路径复用。
static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v);
// 公共前置门（0xfa0c-0xfa74，双函数同型）：双空 → false；任一串 >4096 字节 → false
//（cmp size, #0x1000——先于一切 NSWorkspace 调用）；URL 解析（0xfaf8-0xfc28）：
// bundleId 非空 → URLForApplicationWithBundleIdentifier:；否则 name 非空 →
// fullPathForApplication: → fileURLWithPath:；配置（0xfc2c-0xfc54）：
// [NSWorkspaceOpenConfiguration configuration] 工厂 + setActivates:NO +
// setAllowsRunningApplicationSubstitution:YES。
static bool BgAppOpenResolveUrl(const std::string &bundle, const std::string &name,
                                NSURL **outUrl) {
  *outUrl = nil;
  @autoreleasepool {
    NSWorkspace *ws = NSWorkspace.sharedWorkspace;
    if (!bundle.empty()) {
      NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
      *outUrl = [ws URLForApplicationWithBundleIdentifier:bid];  // [S] 0xfb38
    } else if (!name.empty()) {
      NSString *nm = [NSString stringWithUTF8String:name.c_str()];
      NSString *full = [ws fullPathForApplication:nm];           // [S] 0xfbe8
      if (full == nil) return false;                             // [S] 0xfbf8 → false
      *outUrl = [NSURL fileURLWithPath:full];                    // [S] 0xfc08
    }
  }
  return *outUrl != nil;
}
static NSWorkspaceOpenConfiguration *BgAppOpenMakeConfig() {
  NSWorkspaceOpenConfiguration *cfg = [NSWorkspaceOpenConfiguration configuration];
  cfg.activates = NO;                          // [S] 0xfc48 setActivates:NO
  cfg.allowsRunningApplicationSubstitution = YES;  // [S] 0xfc54 set...Substitution:YES
  return cfg;
}
Napi::Value Mac_openApplicationInBackground(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackground(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  if (bundle.empty() && name.empty())
    return Napi::Boolean::New(env, false);  // [S] 0xfa34 双空门
  if (bundle.size() > 4096 || name.size() > 4096)
    return Napi::Boolean::New(env, false);  // [S] 0xfa28/0xfa6c 4096 字节门
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url))
    return Napi::Boolean::New(env, false);  // [E] 无此 bundle/name → false
  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();
  // [S] 完成块@0x412c8：error != nil → NSLog 逐字（cfstring@0xb5ad8 反解）
  // "[Computer Use][background-app-open] completion_error=%ld"，实参 [error code]。
  [[NSWorkspace sharedWorkspace]
      openApplicationAtURL:url
              configuration:cfg
        completionHandler:^(NSRunningApplication *app, NSError *error) {
          (void)app;
          if (error != nil)
            NSLog(@"[Computer Use][background-app-open] completion_error=%ld",
                  (long)[error code]);
        }];
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_openApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackgroundAsync(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  if (bundle.empty() && name.empty()) return PromiseBool(info, false);  // [S] 0x10bb0
  if (bundle.size() > 4096 || name.size() > 4096)
    return PromiseBool(info, false);  // [S] 0x1088c ResolvedBoolPromise(env,false)
  auto d = Napi::Promise::Deferred::New(env);
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url)) {
    d.Resolve(Napi::Boolean::New(env, false));  // [S] 0x10bcc
    return d.Promise();
  }
  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();
  // [S] 异步面（0x10a10-0x10c8c）：promise + TSFN（资源名逐字
  // "zcode-cua-background-application-open"，0x10b14）+ 完成块（0x414a8）：
  // done 单次门（shared_ptr<atomic<bool>> 上的 ldaddb 语义 → CAS）→
  // BackgroundApplicationOpenResult{ok=app!=nil&&error==nil, code=[error code]?:0,
  // pid=[app processIdentifier]?:0} → NonBlockingCall → CallJS@0x41bb4：
  // deferred.Resolve(bool(ok))——pid/code 不上 JS 面 → release。
  Napi::Function jsCb =
      Napi::Function::New(env, [](const Napi::CallbackInfo &ci) -> Napi::Value {
        return ci.Env().Undefined();
      });
  struct BackgroundApplicationOpenResult { bool ok; int64_t code; int32_t pid; };
  Napi::ThreadSafeFunction tsfn = Napi::ThreadSafeFunction::New(
      env, jsCb, Napi::String::New(env, "zcode-cua-background-application-open"),
      0, 1);
  auto done = std::make_shared<std::atomic<bool>>(false);
  Napi::Promise::Deferred dd = d;
  [[NSWorkspace sharedWorkspace]
      openApplicationAtURL:url
              configuration:cfg
        completionHandler:^(NSRunningApplication *app, NSError *error) {
          bool expected = false;
          if (!done->compare_exchange_strong(expected, true)) return;  // [S] 0x414e4 单次门
          // [S] 结果堆分配（官方 new(nothrow) 0x18 @0x414f4）——TSFN 异步消费
          // 期间存活，CallJS 内 delete（官方 0x415f4/0x415fc __ZdlPv 对）。
          BackgroundApplicationOpenResult *r = new BackgroundApplicationOpenResult();
          r->ok = app != nil && error == nil;        // [S] 0x41504-0x41510
          r->code = error != nil ? (int64_t)[error code] : 0;  // [S] 0x41518
          r->pid = app != nil ? app.processIdentifier : 0;     // [S] 0x41524
          tsfn.NonBlockingCall(r, [dd](Napi::Env e, Napi::Function,
                                       BackgroundApplicationOpenResult *res) {
            dd.Resolve(Napi::Boolean::New(e, res->ok));  // [S] 0x41bd4 bool 面
            delete res;
          });
          tsfn.Release();  // [S] 0x41600/0x41628（恰一次）
        }];
  return d.Promise();
}'''

# =====================================================================
# 段 10：C 导出符号（模板 namespace 闭合后）
# =====================================================================
PARTS_OLD = '''parts.append("}  // namespace\\n")
parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")'''
PARTS_NEW = '''parts.append("}  // namespace\\n")
# —— 5i-10 焦点域批次：官方导出 C 符号复刻 ——
# [S] background_input_ms_since_focus_end_for_pid@0x52580（T 符号，C ABI）：
# ldar 账本 (pid, endMs)——pid 不匹配或 endMs==0 → -1；否则 steady_clock::now()
# 毫秒 − endMs（官方魔数除法 0x431bde82d7b634db smulh+asr#18 = ÷1,000,000，
# 已 python 复算核实）。
parts.append(r"""// —— 5i-10 官方导出 C 符号（ax_native.node T 表：0x52580）——
extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid) {
  const int32_t ledgerPid = g_focusLedgerPid.load(std::memory_order_acquire);
  if (ledgerPid != pid) return -1;
  const int64_t endMs = g_focusLedgerEndMs.load(std::memory_order_acquire);
  if (endMs == 0) return -1;
  const int64_t nowMs = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
  return nowMs - endMs;
}
""")
parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")'''


def main() -> None:
    src = TARGET.read_text(encoding="utf-8")

    # ---- 1 守卫族插入（Mac_setFocused 前）----
    src = apply(src,
                "Napi::Value Mac_setFocused(const Napi::CallbackInfo &info) {",
                GUARD_FAMILY + "Napi::Value Mac_setFocused(const Napi::CallbackInfo &info) {",
                "A1_guard_family")

    # ---- 2 会话结构扩展 + 账本原子对 ----
    src = apply(src, STRUCT_OLD, STRUCT_NEW, "A2_session_struct")

    # ---- 3 ClockUptimeNanos 消费收口 ----
    src = apply(src, CLOCK_OLD, CLOCK_NEW, "A3_clock_consume")

    # ---- 4 SLPSPostEventRecordTo 注释收口 ----
    src = apply(src, SLPS_OLD, SLPS_NEW, "A4_slps_comment")

    # ---- 5 焦点会话状态机插入（PostBackgroundMouseEvent 尾后）----
    src = apply(src,
                "  CFRelease(e);\n  return 0;\n}\nstatic bool CgWindowLiveInfo(",
                "  CFRelease(e);\n  return 0;\n}\n" + SESSION_MACHINERY +
                "static bool CgWindowLiveInfo(",
                "A5_session_machinery")

    # ---- 6 performAction AXPress 真守卫 ----
    src = apply(src, PRESS_OLD, PRESS_NEW, "A6_press_guard")
    src = apply(src, PRESS_STATUS_OLD, PRESS_STATUS_NEW, "A6b_press_status")

    # ---- 7 Begin 核心深化 ----
    src = apply(src, BEGIN_OLD, BEGIN_NEW, "A7a_begin_front")
    src = apply(src, BEGIN_ENFORCE_ANCHOR,
                BEGIN_ENFORCE_BLOCK + BEGIN_ENFORCE_ANCHOR, "A7b_begin_enforce")
    src = apply(src, BEGIN_COMMIT_OLD, BEGIN_COMMIT_NEW, "A7c_begin_commit")

    # ---- 8 End 核心深化 ----
    src = apply(src, END_MISMATCH_OLD, END_MISMATCH_NEW, "A8a_end_mismatch")
    src = apply(src, END_BODY_OLD, END_BODY_NEW, "A8b_end_body")

    # ---- 9 后台开应用重写 ----
    # 【整合修订 2026-11-20】原 OPEN_SYNC_OLD 锚定 8007 基线旧实现（alloc init +
    # 仅 bundle 路径），但合入序要求先落批次 helper-identity-signing——其 P5/P6 已
    # 按同一官方证据（0xf208/0x10010）重写这两函数，原锚文本已不存在。本批次的
    # 重写取证更新且为超集（0xfa0c-0xfa74 双空门+4096 字节门；URL 解析 0xfaf8-
    # 0xfc28 为 bundle 非空→URLFor…/否则 name 非空→fullPath 二选一；完成块
    # 0x41504 ccmp 链 else-flags #0→Z=0→NE，ok=app!=nil&&err==nil——修正了
    # helper-identity 批次「!(app&&err)」的读法；Async done 门+结果结构 pid/code
    # 不上 JS 面），按合入序以本批次为准整段替换。锚改为程序化切片（起=sync 函数
    # 签名行，止=Mac_preventActivation 签名行），避免复制百行文本造成空白失配。
    A9_START = "Napi::Value Mac_openApplicationInBackground(const Napi::CallbackInfo &info) {"
    A9_STOP = "Napi::Value Mac_preventActivation(const Napi::CallbackInfo &info) {"
    if src.count(A9_START) != 1:
        die("A9_open_rewrite (start marker count=%d)" % src.count(A9_START))
    if src.count(A9_STOP) != 1:
        die("A9_open_rewrite (stop marker count=%d)" % src.count(A9_STOP))
    _i = src.index(A9_START)
    _j = src.index(A9_STOP, _i)
    src = src[:_i] + OPEN_NEW + "\n" + src[_j:]
    print("[focus-guard-bg-worker] 锚 A9_open_rewrite: 1 处替换（span 切片）")

    # ---- 10 C 导出符号 ----
    src = apply(src, PARTS_OLD, PARTS_NEW, "A10_c_export")

    # ---- 收尾校验 ----
    for token in ("DroraSyntheticFocusGuard", "DroraEnforceActiveState",
                  "DroraPostFocusRecordEnd", "background_input_ms_since_focus_end_for_pid",
                  "zcode-cua-background-application-open", "allowsRunningApplicationSubstitution",
                  "AXActivationPoint"):
        if token not in src:
            die("A11_final_" + token)
    for bad in ('d.Set("focusSetStatus", Napi::String::New(env, "invalid_element"))',
                "tapp == nil || targetPid != frontmost"):
        if bad in src:
            die("A11_residual_" + bad[:40])
    # 生成器 python 语法校验
    compile(src, str(TARGET), "exec")

    TARGET.write_text(src, encoding="utf-8")
    print(f"[focus-guard-bg-worker] 完成：{TARGET}（10 点全部命中）")


if __name__ == "__main__":
    main()
