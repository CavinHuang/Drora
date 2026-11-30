#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
【勘正 2026-11-25】本补丁把后台输入的事件源状态读成了 Private(-1)。官方 BackgroundInputWorker 六个投递段都是
mov w0,#0x1 = HIDSystemState。已由 batches/srcstate25-batch25.py 改；点击段建对范围与多击节拍另由 bgclick25 勘正。
bginput25 后台窗口输入域对齐批（批次 25，2026-11-24）——bginput25-batch25.py

取证基准：官方 ax_native.node（sha256 befbf878…cc93f，1,088,928B，只读）
xcrun llvm-objdump 全量反汇编 + nm；行为基准 /tmp/cua-parity/runs/ext1（B/bg 40 例）。
基线生成器 sha256 前缀 a5f2ac60bb44dc59（批次 25 开局 repo 生成器，含 link25）。
证据链见 batches/bginput25-batch25.md。

## 根因（逐条 [S] 反汇编）
1. 门字节 0xbc1a1 误读：旧注记「QueueBackgroundInput 0x55b94 ldsetab 置位=op3-5 序列化门」
   实为 .long 0x38bfc108 = ldaprb w8,[0xbc1a1]（LLVM 未解码的 acquire 读）。0xbc1a1 是
   「会话 engaged」原子位：Begin commit 置 1（0x5a95c stlrb）、End 命中清 0（0x5ac20）、
   Queue op3-5 入口读（0x55b9c）。官方没有 op 序列化门；会话内 click/move/scroll 在
   入队前即 reject "session_busy"。0xbc1a2 才是 worker 在途门（0x5631c casalb）。
2. op3-8 投递体门序/编舞整体不同：官方每 op 自带 bounds 门 → ResolveMouseButton →
   锁 → BeginFocusLockedDetailed（会话已 engaged → session_busy 即败、零事件）→
   私有源 + SkyLightPostToWindow 编舞 → EndFocusLocked → 结果折算。旧稿以
   MouseTargetGate（会话命中才放行）+ 前台族 PostToPidMouseEventMod 承载：会话内
   scroll/move/up 返回 true 且真发事件，mouseDown 伪 begin 无副作用。
3. MouseDownOutcome 键面：官方恒三键 {ok, delivery_state, reason(串|null)}，无
   native_status；旧稿成功面 {ok, delivery_state, native_status} 为自造。
4. clickToWindowAsync 第 9 参 modifiers（串）未解析；各 op 末位可选 detailed 布尔未解析；
   reject lambda 对 op0/op2 硬编码 detailed=false——官方取 ParseWindowTarget 结果字节
   （0x55b7c 捕获 sp+0x14f），故 session_busy/input_busy/worker_queue_failed 的 pid/
   window_id/expected_bounds 三键应为目标值。
5. 代码轴等价承载归一：SkyLight 表五槽形、ResolveMouseButton bg 副本、Enforce 的
   NSWorkspace/clock_gettime_nsec_np/CGRectGet* 内联、账本去锁、Begin bundle 门内联、
   End cursor 内联、点击对矩形=expectedBounds（旧传 AX 命中窗，≤1px 偏差）。

## op 清单
  BG25-1-session-engaged+skylight              区段替换（旧 77 行 / sha cadc8370fa80903b）
  BG25-2-resolvebutton                         区段替换（旧 29 行 / sha c84939193b321211）
  BG25-3-drop-cgwindowliveinfo                 区段替换（旧 45 行 / sha 8a58241bc71c4cf1）
  BG25-4a-drop-windowtargetok                  区段替换（旧 12 行 / sha ef3b541f54ceacd3）
  BG25-5a-enforce-ledger+frontmost             区段替换（旧 29 行 / sha a1b7ece69c737f02）
  BG25-5g-enforce-state1-post                  区段替换（旧 20 行 / sha 9ae8c78dffe0a061）
  BG25-6a-drop-dead-beginworkercore            区段替换（旧 11 行 / sha 9c7fc82d5b18d185）
  BG25-6b-drop-dead-endworkercore              区段替换（旧 5 行 / sha 03a60008e212ba34）
  BG25-7a-drop-bundlegateok                    区段替换（旧 15 行 / sha 84b8133a50c429cd）
  BG25-9-worker+queue                          区段替换（旧 468 行 / sha 21ac3dd88326b49b）
  BG25-5b-enforce-rectgetters                  锚替换 ×1
  BG25-5c-enforce-drop-found-decl              锚替换 ×1
  BG25-5d-enforce-drop-found-set               锚替换 ×1
  BG25-5e-enforce-click-rect=expectedBounds    锚替换 ×1
  BG25-5f-enforce-clock-inline                 锚替换 ×1
  BG25-7b-begin-bundlegate-inline              锚替换 ×1
  BG25-5h-enforce-clickpair-gate               锚替换 ×1
  BG25-8-end-cursor-inline                     锚替换 ×1
  BG25-10-bg-cursorpoint-noinline              锚替换 ×1
  BG25-11-split-marker-windowtargetok          锚替换 ×1

用法：
  python3 bginput25-batch25.py <generate-mac-rebuilt.py>          # 应用
  python3 bginput25-batch25.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符/区段摘要不符退出 2。
"""
import hashlib
import sys

SENTINEL_MARKER = "# [BGINPUT25-BATCH25-APPLIED]"

# ============ 新文本（C++/Python 源，按官方反汇编逐指令重写；无反斜杠、无三引号） ============
NEW_R1 = r"""// [批次25 bginput25] 会话 engaged 读（QueueBackgroundInput op3-5 门，JS 线程调用）。
// [S] 官方 0xbc1a1 是「会话 engaged」原子位，不是 op 序列化门：BeginFocusLockedDetailed
// commit 末 release 置 1（0x5a95c stlrb w20,[0xbc1a1]）、EndFocusLocked 命中后
// release 清 0（0x5ac20 stlrb wzr,[0xbc1a1]）、QueueBackgroundInput op3-5 入口
// acquire 读（0x55b9c .long 0x38bfc108 = ldaprb w8,[x8]，x8=0xbc1a1）。旧注
// 「0x55b94 ldsetab 置位」是对该未解码 .long 的误读——本批 xcrun llvm-objdump 复核：
// 纯读、不置位；官方全二进制对 0xbc1a1 只有这一处读、上列两处写。本仓不另设
// 镜像原子位（同一事实不落两处写入）：同一把 g_bgInputMutex 下读会话 active 位，
// 真值面与官方 0xbc1a1 逐点一致 [I]（Begin commit 同时置 active、End 命中同时清）。
// 旧稿 BgInputSessionMatches(pid, windowId)（「Detailed 投递仅会话命中放行」）随
// op 体重写退役：官方 op3-8 一律自带 Begin/End，不读既有会话是否命中。
static bool BgInputSessionEngaged() {
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  return g_bgInputSession.active;
}
// [批次25 bginput25] [S] 官方 SkyLight 符号表 = 0xbc1e0 起 5 个函数指针槽（装载
// lambda 0x53590-0x53690 逐指令）：[+0x00] SLEventPostToPid、[+0x08]
// SLEventSetIntegerValueField、[+0x10] CGEventSetWindowLocation、[+0x18]
// SLPSPostEventRecordTo、[+0x20] GetProcessForPID。装载体只有两次 dlopen 与五次
// dlsym：没有 resolved 位、不保存 dlopen 句柄、没有 missing 名单（缺失面由各消费点
// 判空承载）。旧稿的 resolved/slHandle/asHandle/missing(vector) 为本仓自加，且
// missing 只写不读（连带发射官方没有的 BackgroundInputSymsD1Ev 与 atexit 登记）
// ——本批按官方五槽形归一，装载值面不变。
struct BackgroundInputSyms {
  void (*slEventPostToPid)(int32_t, CFTypeRef) = nullptr;
  void (*slEventSetIntegerField)(CFTypeRef, int, int64_t) = nullptr;
  // [S] CGEventSetWindowLocation 官方从 SkyLight 句柄 dlsym（0x5360c），调用形态
  // (e, double x, double y)（0x5cc04 fmov d0,d9/fmov d1,d8 传坐标）。
  void (*cgEventSetWindowLocation)(CGEventRef, double, double) = nullptr;
  // [S] SLPSPostEventRecordTo 签名+布局核实（2026-11-20 焦点域批次收口）：3 调用点
  // （EndFocusLocked@0x5acec/PostFocusRecordStatus@0x5be08/PostFocusRecord@0x5be90）
  // 均为 (&session.psn, &rec248)→OSStatus。rec 全零起步：+0x4=0xf8（248 结构
  // 尺寸自述）、+0x8=0x0d、+0x3c..0x3f=windowId 小端、+0x8a=相位码（1=focus 记录 /
  // 2=unfocus 记录）。消费见 PostFocusRecordStatus/PostFocusRecord。
  int (*slpsPostEventRecordTo)(const void *, const void *) = nullptr;
  OSStatus (*getProcessForPID)(int32_t, ProcessSerialNumber *) = nullptr;
};
// [S] 批次14 输入拆分：官方 SkyLight()@0x5271c（104B）=cxa_guard 静态初始化
// 访问器（内部调 $_0cl 装载 lambda 0x53590——本仓装载体保持内联，lambda 域
// 登记）；函数名对齐（返回类型不入 mangling：__ZN12_GLOBAL__N_18SkyLightEv）。
static BackgroundInputSyms &SkyLight() __attribute__((noinline));
static BackgroundInputSyms &SkyLight() {
  // [S][批次25 bginput25] 装载 lambda 0x53590-0x53690 逐指令：dlopen(SkyLight,9) →
  // dlopen(ApplicationServices,9) → 五槽清零 → SkyLight 句柄非空则四 dlsym 入前
  // 四槽（序：SLEventPostToPid/SLEventSetIntegerValueField/CGEventSetWindowLocation/
  // SLPSPostEventRecordTo，0x535e0-0x53630；句柄为空则前三槽与 +0x18 槽保持零，
  // 0x53660-0x53670）→ ApplicationServices 句柄非空则 dlsym GetProcessForPID 入
  // +0x20 槽（0x53638-0x5364c；为空则 +0x20 槽保持零）。9 = RTLD_LAZY|RTLD_LOCAL。
  // [buhuo-batch15] 官方 0x5271c=cxa_guard 静态初始化访问器，装载体为 λ
  // $_0clEv@0x53590（260B 独立发射）——本仓同构：magic static + noinline λ
  //（单调用点不内联保证）；装载值面逐行保持。
  static const BackgroundInputSyms s = []() __attribute__((noinline))
      -> BackgroundInputSyms {
    BackgroundInputSyms s{};
    void *const slHandle = dlopen(
        "/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",
        RTLD_LAZY | RTLD_LOCAL);
    void *const asHandle = dlopen(
        "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
        RTLD_LAZY | RTLD_LOCAL);
    if (slHandle != nullptr) {
      // [S] 签名核实（2026-11-20 反汇编，batches/injection-fidelity.md）：
      // SLEventPostToPid(int32 pid /*w0*/, CGEventRef /*x1*/)→void（SkyLightPostToWindow@
      // 0x5cc10-0x5cc34 尾调用 br x2：ldr w0,[target] 32位 pid + x1=e）；
      // SLEventSetIntegerValueField(CGEventRef, uint32 field /*w1*/, int64 value /*x2*/)→void
      // （0x5cb58-0x5cbf8 共 9 处同型调用）。
      s.slEventPostToPid = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
          dlsym(slHandle, "SLEventPostToPid"));
      s.slEventSetIntegerField = reinterpret_cast<void (*)(CFTypeRef, int, int64_t)>(
          dlsym(slHandle, "SLEventSetIntegerValueField"));
      s.cgEventSetWindowLocation = reinterpret_cast<void (*)(CGEventRef, double, double)>(
          dlsym(slHandle, "CGEventSetWindowLocation"));
      s.slpsPostEventRecordTo = reinterpret_cast<int (*)(const void *, const void *)>(
          dlsym(slHandle, "SLPSPostEventRecordTo"));
    }
    if (asHandle != nullptr) {
      s.getProcessForPID = reinterpret_cast<OSStatus (*)(int32_t, ProcessSerialNumber *)>(
          dlsym(asHandle, "GetProcessForPID"));
    }
    return s;
  }();
  return const_cast<BackgroundInputSyms &>(s);  // 只读消费面（历批 grepp 实证无写点）
}
"""

NEW_R2 = r"""// [批次25 bginput25] [S] 官方 ResolveMouseButton(string const&, CGEventType&,
// CGEventType&, CGEventType&, CGMouseButton&)@0x5c304——bg TU 第二副本（与主 TU
// 0x4e1d4 同体，各 TU 自持局部 t 形；Execute 4 个调用点 0x58700/0x588b8/0x58dcc/
// 0x59198 均 bl 外联）：left→down=1/up=2/drag=6/button=0（0x5c3d4 段）、right→
// down=3/up=4/drag=7/button=1（0x5c38c）、middle→OtherMouseDown(25)/OtherMouseUp(26)/
// OtherMouseDragged(27)/button=2（0x5c410 len6 分支）；未知名返 false 且不写出参
// （0x5c434 mov w0,#0 无 store）。旧稿 op 体经 ButtonForString + 三目自映射，本批
// 改走官方同名副本。noinline=官方 4 调用点外联形态。
__attribute__((noinline)) static bool ResolveMouseButton(const std::string &buttonStr,
                                                          CGEventType &downType,
                                                          CGEventType &upType,
                                                          CGEventType &dragType,
                                                          CGMouseButton &button) {
  if (buttonStr == "left") {
    downType = kCGEventLeftMouseDown;     // 1
    upType = kCGEventLeftMouseUp;         // 2
    dragType = kCGEventLeftMouseDragged;  // 6
    button = kCGMouseButtonLeft;          // 0
    return true;
  }
  if (buttonStr == "right") {
    downType = kCGEventRightMouseDown;     // 3
    upType = kCGEventRightMouseUp;         // 4
    dragType = kCGEventRightMouseDragged;  // 7
    button = kCGMouseButtonRight;          // 1
    return true;
  }
  if (buttonStr == "middle") {
    downType = kCGEventOtherMouseDown;     // 25
    upType = kCGEventOtherMouseUp;         // 26
    dragType = kCGEventOtherMouseDragged;  // 27
    button = kCGMouseButtonCenter;         // 2
    return true;
  }
  return false;
}
"""

NEW_E1 = r"""// [批次25 bginput25] [S] 官方账本 unordered_map<int, SyntheticFocusLedger> 为命名空间级
// 全局（桶表指针 0xbc1b8/桶数 0xbc1c0，BSS 零初始化、无 cxa_guard）；
// EnforceActiveState 体内零 mutex 调用（0x5b004-0x5bd50 全扫）——串行化由 Execute
// 持 0xbbcc0 锁覆盖全部 Begin/End/Enforce 调用保证。旧稿函数局部 static 两行 +
// ledgerMutex 为本仓自加（单一调用链：worker 在途门串行），本批按官方提到文件级、
// 去锁；迭代器/erase 形态不变。
static std::unordered_map<int32_t, SyntheticFocusLedger> ledgers;
__attribute__((noinline)) static int EnforceActiveState(const SyntheticFocusSession &s) {
  // [S] 批次 10 A3：EnforceActiveState@0x5b03c-0x5b0a0 内联 NSWorkspace 版
  // frontmostApplication（nil→0，0x5b088 mov w19,#0），非 Carbon 腿
  // LiveFrontmostPid；[批次25 bginput25] 官方此处不调 FrontmostPid()（Begin
  // 0x5a7c8/End 0x5ad1c 才外联），旧稿经 FrontmostPid() 助手承载，本批同形内联。
  int32_t front = 0;
  @autoreleasepool {
    NSRunningApplication *frontApp = NSWorkspace.sharedWorkspace.frontmostApplication;
    if (frontApp != nil) front = frontApp.processIdentifier;
  }
  SyntheticFocusLedger *ledger = nullptr;
  {
    // [jiaodian-batch15] 迭代器取 const 形：官方 erase 站（0x5b25c/0x5b270 bl
    // __hash_table<...SyntheticFocusLedger>::erase(__hash_const_iterator)@0x5bf90
    // 308B）——官方工具链 unordered_map::erase(const_iterator) 内联、内层
    // __hash_table::erase(__hash_const_iterator) 独立发射；本 SDK 双重载
    //（const_iterator/iterator）皆转发 __table_.erase(__p.__i_)→同 const 形
    // 实例，显式 const_iterator 声明避免精确匹配 iterator 重载 outline 成
    // unordered_map::erase(iterator) 异名实例（旧 extra 0x55db0 312B）。
    std::unordered_map<int32_t, SyntheticFocusLedger>::const_iterator it =
        ledgers.find(s.pid);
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
"""

NEW_E3 = r"""            // [批次25 bginput25] [S] 0x5b974-0x5b9ec：四字段经 CGRectGetMinX/MinY/
            // Width/Height 取值比对（容差 1.0，b.gt 即跳过本窗）——官方为函数调用形，
            // 旧稿直取 origin/size 成员（值面同）。
            if (fabs(pos.x - CGRectGetMinX(s.expectedBounds)) > 1.0 ||
                fabs(pos.y - CGRectGetMinY(s.expectedBounds)) > 1.0 ||
                fabs(size.width - CGRectGetWidth(s.expectedBounds)) > 1.0 ||
                fabs(size.height - CGRectGetHeight(s.expectedBounds)) > 1.0)
              continue;
"""

NEW_E4 = r"""        // 0x5bb24-0x5bb6c：down/up 对（点击点=AXActivationPoint）。[批次25 bginput25]
        // [S] 窗矩形实参=会话 expectedBounds（0x5bb24-0x5bb38 以 [x20+0x30..0x48]
        // 装载 d11/d10/d9/d8，即 session+0x30 边界），非 AX 命中窗的 pos/size——
        // 旧稿传命中窗矩形，窗内相对点击点最多偏差容差 1.0px，本批勘正。
        clickDown = MakeSyntheticActivationClick(true, (int64_t)wid, s.expectedBounds, activation);
        clickUp = MakeSyntheticActivationClick(false, (int64_t)wid, s.expectedBounds, activation);
"""

NEW_E5 = r"""    // 0x5bbb0-0x5bc10：三投递点逐事件 CLOCK_UPTIME_RAW 时间戳（clock_gettime_nsec_np(8)，
    // 0x5bbb0/0x5bbd4/0x5bbf4 三调用点；state==1 路 0x5b738 另一处）。[批次25 bginput25]
    // 旧稿经 ClockUptimeNanos() 主 TU 助手承载，本批按官方内联。
    CGEventSetTimestamp(base, clock_gettime_nsec_np((clockid_t)8));
    CGEventPostToPid((pid_t)s.pid, base);
    if (rv == 3) {
      CGEventSetTimestamp(clickDown, clock_gettime_nsec_np((clockid_t)8));
      CGEventPostToPid((pid_t)s.pid, clickDown);
      CGEventSetTimestamp(clickUp, clock_gettime_nsec_np((clockid_t)8));
"""

NEW_E5G = r"""    CGEventRef base = nullptr;
    if (state == 1) {
      // 0x5b6cc-0x5b778：NSEvent type 21（subtype -32768/data1=0/data2=0）→ CGEvent →
      // 时间戳=CLOCK_UPTIME_RAW 纳秒 → CGEventPostToPid(pid) → 释放 → posted=1、
      // 返回 1（该路不再合成点击对、不改 state/frontPid）。[批次25 bginput25] [S]
      // 官方此路自带独立投递站（0x5b738-0x5b75c），旧稿并入尾段公共投递站——值面
      // 同，本批按官方分站；事件面缺失（ev 或其 CGEvent 为空）→ 返回 0（0x5bab4）。
      NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)21 location:NSZeroPoint
                                  modifierFlags:0 timestamp:0 windowNumber:0
                                       context:nil subtype:-32768 data1:0 data2:0];
      CGEventRef revive = ev == nil ? nullptr : ev.CGEvent;
      if (revive == nullptr) return 0;
      CFRetain(revive);
      CGEventSetTimestamp(revive, clock_gettime_nsec_np((clockid_t)8));
      CGEventPostToPid((pid_t)s.pid, revive);
      CFRelease(revive);
      ledger->posted = 1;
      return 1;
    }
    // 0x5b77c-0x5b7ec：NSEvent type 13（subtype 1/windowNumber=windowId/
    // data1=0/data2=0/flags=(windowId!=0 ? 0xc0000 : 0)）→ CGEvent。
    NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)13 location:NSZeroPoint
                                modifierFlags:(wid != 0 ? 0xc0000 : 0) timestamp:0
                                  windowNumber:(NSInteger)wid
                                     context:nil subtype:1 data1:0 data2:0];
    base = ev == nil ? nullptr : ev.CGEvent;
    if (base != nullptr) CFRetain(base);
    if (base == nullptr) return 0;  // 事件面缺失 → 无动作
"""

NEW_B5 = r"""  // 门 5（0x5a384-0x5a430）：bundle 归属（runningApplicationWithProcessIdentifier →
  // nil/isTerminated/bundleIdentifier nil/stringWithUTF8String nil 均 bundle_mismatch；
  // caseInsensitiveCompare: 非精确比对）。[批次25 bginput25] [S] 官方于
  // BeginFocusLockedDetailed 内联（NSRunningApplication/NSString 类引用 0x5a390/
  // 0x5a3d4；csinc/tbnz 合成「终止或无 bundleId 即败」0x5a3c0-0x5a3cc），旧稿外联
  // FocusBundleGateOk 助手（官方无此符号）——本批同形内联。
  if (fail == nullptr) {
    @autoreleasepool {
      NSRunningApplication *app =
          [NSRunningApplication runningApplicationWithProcessIdentifier:target.pid];
      NSString *bid = (app == nil || app.isTerminated) ? nil : app.bundleIdentifier;
      NSString *want =
          bid != nil ? [NSString stringWithUTF8String:target.bundle.c_str()] : nil;
      if (want == nil || [bid caseInsensitiveCompare:want] != NSOrderedSame)
        fail = "bundle_mismatch";
    }
  }
"""

NEW_D = r"""  // [批次25 bginput25] [S] 0x5ad28-0x5ad50：官方 End 内联 CGEventCreate(NULL)+
  // CGEventGetLocation（null→CGPointZero 回落 0x5adac），不调 CursorPoint()（仅
  // Begin 0x5a7d0 外联）——旧稿两处同调 CursorPoint()，本批 End 改同形内联。
  {
    CGEventRef probe = CGEventCreate(nullptr);
    if (probe != nullptr) {
      oc.liveCursor = CGEventGetLocation(probe);
      CFRelease(probe);
    } else {
      oc.liveCursor = CGPointZero;
    }
  }
"""

NEW_R9 = r"""// [批次25 bginput25] [S] 官方 BackgroundInputRequest 位面（QueueBackgroundInput 栈对象
// sp+0x150，worker ctor 0x56340-0x56524 逐字搬运）：WindowTarget@+0x00、detailed
// 字节@+0x48（op0-2=argv4 布尔；op3-8=各 op 末位可选布尔——Execute 不读，仅 reject
// lambda 序列化用）、x/y double@+0x50、x2/y2@+0x60、button 串@+0x70、modifiers
// 串@+0x88、direction 串@+0xa0、clicks int32@+0xb8、scrollCount int32@+0xbc、
// ghostEnabled 字节@+0xc0、session 串@+0xc8。modifiers 以原串入队、Execute 内
// ModifierFlags() 现算（0x58900/0x58e0c）。旧稿 delta(double)/strArg/mods(位)
// 三字段为本仓异形承载（click 无 mods 参、scroll 量走 double），本批归一。
struct BackgroundInputRequest {
  WindowTarget target;
  bool detailed = false;       // +0x48
  double x = 0, y = 0;         // +0x50
  double x2 = 0, y2 = 0;       // +0x60
  std::string button;          // +0x70
  std::string mods;            // +0x88（修饰键原串）
  std::string direction;       // +0xa0（滚动方向）
  int32_t clicks = 0;          // +0xb8（点击数）
  int32_t scrollCount = 0;     // +0xbc（滚动格数）
  bool ghostEnabled = false;   // +0xc0
  std::string session;         // +0xc8
};
// [S] worker 在途门 0xbc1a2：QueueBackgroundInput 尾 casalb w8,w9,[0xbc1a2]
// （0x5631c .long 0x08e8fe69 = compare-and-swap acquire-release 0→1 取回旧值）→
// 旧值非 0 即 reject "input_busy"（0x565e0）；释点 = OnOK/OnError/析构的 finalized
// 守卫 stlrb 清（0x59ddc/0x59ffc/0x585dc）与 new 失败（0x565f4）。旧稿另有
// g_bgMouseOpGate（「op3-5 序列化门」）——系对 0x55b9c ldaprb 的误读（官方无此门，
// 见 BgInputSessionEngaged 注），本批删除。
static std::atomic<uint8_t> g_bgWorkerGate{0};
// [b21-f3-C13] 官方 __ZN12_GLOBAL__N_120MouseDownOutcomeToJsEN4Napi3EnvERKNS_16MouseDownOutcomeE
// @0x58264（780B）OnOK 提取件前置类型+函数（类外匿名 ns 定义——官方为自由函数）。
// [批次25 bginput25] [S] 官方 MouseDownOutcome 位面（worker+0x210；Execute 0x592a4/
// 0x59870 写）：ok 字节@+0x00、posted int32@+0x04（投递位：down 事件已经
// SkyLightPostToWindow 发出）、reason cstr@+0x08。MouseDownOutcomeToJs 恒三键：
// ok（napi_get_boolean [+0x00]）→ delivery_state（[+0x04]==0 ?
// "definitely_unsent" : "down_posted_or_ambiguous"，0x583bc-0x583f4）→ reason
// （[+0x08] 非空=串、空=null，0x583f8-0x584b0）。官方没有 native_status 键：旧稿
// 成功面 {ok, delivery_state, native_status(double)}、失败面才出 reason 的两分支形
// 为本仓自造——此前矩阵只走到失败面（reason 非空）故与官方同形，成功面键集不同
// （官方 {ok, delivery_state, reason:null}）。
struct MouseDownOutcome {
  bool ok = false;
  int32_t posted = 0;
  const char *reason = "worker_error";  // worker ctor 初值（0x56594-0x5659c）
};
__attribute__((used))  // [b21-f3-C13] 防 -Os 内联消除（OnOK 单点消费）
static Napi::Value MouseDownOutcomeToJs(Napi::Env env, const MouseDownOutcome &mo) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, mo.ok));
  o.Set("delivery_state",
        Napi::String::New(env, mo.posted != 0 ? "down_posted_or_ambiguous"
                                              : "definitely_unsent"));
  o.Set("reason", mo.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, mo.reason)
                      : (Napi::Value)env.Null());
  return o;
}
class BackgroundInputWorker : public Napi::AsyncWorker {  // xuming-batch13：官方 (anonymous namespace)::BackgroundInputWorker 形态（nm 全 local t/s，双 addon 同进程无链接冲突）
 public:
  BackgroundInputWorker(Napi::Env env, BackgroundInputOperation op,
                        const BackgroundInputRequest &req)
      : Napi::AsyncWorker(env, "BackgroundInputWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        op_(op), req_(req),
        deadline_(std::chrono::steady_clock::now() +
                  std::chrono::nanoseconds(2000000000)) {}  // [S] 0x5647c 2s 预算
  Napi::Value Promise() { return deferred_.Promise(); }
  ~BackgroundInputWorker() override {
    // [S][批次25 bginput25] D1@0x5858c-0x585e0：!finalized → finalized=1 + stlrb 清
    // 0xbc1a2（未走 OnOK/OnError 的销毁路径释放在途门）。
    if (!finalized_) {
      finalized_ = true;
      g_bgWorkerGate.store(0, std::memory_order_release);
    }
  }

 protected:
  void Execute() override {
    @autoreleasepool {
      // [S] 0x58690-0x586a0：now≥deadline → op7 reason@+0x218（0x58850）/
      // op0 reason@+0x180（0x587fc "input_expired"）/其余 ok@+0x170=0。
      if (std::chrono::steady_clock::now() >= deadline_) {
        if (op_ == BackgroundInputOperation::kMouseDownDetailed) mdo_.reason = "input_expired";
        else if (op_ == BackgroundInputOperation::kBegin) begin_.reason = "input_expired";
        else ok_ = false;
        return;
      }
      switch (op_) {
        case BackgroundInputOperation::kBegin:
          // [S] 0x58c8c op0：锁 g_inputStateMutex → BeginFocusLockedDetailed →
          // outcome 拷 +0x178 → missing 实时填充（+0x208/+0x20c）。
          // [jiaodian-batch15] 官方形:deadline 由 worker ctor 预算传入;missing
          // 实时填充(+0x208/+0x20c)——与 BeginFocusLockedDetailed 内部同源。
          begin_ = BeginFocusLockedDetailed(req_.target, deadline_);
          miss_ = DroraMissingSkyLightLive();
          break;
        case BackgroundInputOperation::kEnd:
          // [S] 0x58824 op1：EndFocusLocked(detailed=1) → ok 字节@+0x170。
          ok_ = EndFocusLocked(req_.target, true).ok;
          break;
        case BackgroundInputOperation::kEndDetailed:
          // [S] 0x58d34 op2：EndFocusLocked(detailed=1) → outcome 拷 +0x1c8。
          end_ = EndFocusLocked(req_.target, true);
          break;
        case BackgroundInputOperation::kClick: ok_ = RunClick(); break;
        case BackgroundInputOperation::kMove: ok_ = RunMove(); break;
        case BackgroundInputOperation::kScroll: ok_ = RunScroll(); break;
        case BackgroundInputOperation::kDrag: ok_ = RunDrag(); break;
        case BackgroundInputOperation::kMouseDownDetailed: RunMouseDownDetailed(); break;
        case BackgroundInputOperation::kMouseUp: ok_ = RunMouseUp(); break;
      }
    }
  }
  void OnOK() override {
    // [S] 0x59dc4：!finalized → finalized=1 + stlrb 0xbc1a2 清（在途门释放）。
    FinalizeGates();
    Napi::Env env = Env();
    switch (op_) {
      case BackgroundInputOperation::kBegin:
        deferred_.Resolve(BeginOutcomeToJs(env, begin_, req_.target, true, miss_));
        break;  // [S] 0x59dfc（detailed=1 固定）
      case BackgroundInputOperation::kEndDetailed:
        deferred_.Resolve(EndOutcomeToJs(env, end_, req_.target, true));
        break;  // [S] 0x59e38
      case BackgroundInputOperation::kMouseDownDetailed:
        // [S] 0x59e70：MouseDownOutcomeToJs(worker+0x210)（[批次25 bginput25] 扁平成员
        // mdo* 四枚收拢为 MouseDownOutcome 三字段值参——位面与官方 +0x210 同构）
        deferred_.Resolve(MouseDownOutcomeToJs(env, mdo_));
        break;
      default:
        deferred_.Resolve(Napi::Boolean::New(env, ok_));  // [S] 0x59ea0 [+0x170]
        break;
    }
  }
  void OnError(const Napi::Error &) override {
    // [S] 0x59fd0 OnError：!finalized → finalized=1 + 门清；op0 → 默认
    // BeginOutcome{ok=false, reason="worker_error"（0x5a050 字面量直填）, cps=-1}
    // resolve（非 reject——worker 异常面以 ok=false 值形态落地）；op2 → 默认
    // EndOutcome 同串；其余 resolve(false)。
    FinalizeGates();
    Napi::Env env = Env();
    if (op_ == BackgroundInputOperation::kBegin) {
      BeginFocusOutcome oc;
      oc.reason = "worker_error";
      deferred_.Resolve(BeginOutcomeToJs(env, oc, req_.target, true,
                                              MissingSkyLightSymbols{}));
    } else if (op_ == BackgroundInputOperation::kEndDetailed) {
      EndFocusOutcome oc;
      oc.reason = "worker_error";
      deferred_.Resolve(EndOutcomeToJs(env, oc, req_.target, true));
    } else if (op_ == BackgroundInputOperation::kMouseDownDetailed) {
      // [S][批次25 bginput25] 0x5a134-0x5a150：posted(+0x214)==0 → reason(+0x218)=
      // "worker_error"；posted≠0 保留已投递面；随后同一 MouseDownOutcomeToJs。
      //（旧稿此处手拼 {ok:false, delivery_state, native_status} 三键为自造形。）
      if (mdo_.posted == 0) mdo_.reason = "worker_error";
      deferred_.Resolve(MouseDownOutcomeToJs(env, mdo_));
    } else {
      deferred_.Resolve(Napi::Boolean::New(env, false));
    }
  }

 private:
  void FinalizeGates() {
    if (!finalized_) {
      finalized_ = true;
      g_bgWorkerGate.store(0, std::memory_order_release);  // [S] stlrb wzr [0xbc1a2]
    }
  }
  // ===== [批次25 bginput25] op3-8 投递体：官方 Execute 内联形（0x586cc-0x59a98）
  // 逐指令重写。公共门序：bounds 门 CGRectContainsPoint(expectedBounds, 点) →
  // ResolveMouseButton → 锁 → BeginFocusLockedDetailed（会话已 engaged → 其
  // session_busy 门即败，op 不发任何事件）→ 事件编舞（每 op 现建
  // CGEventSourceCreate(kCGEventSourceStatePrivate) 源 + SkyLightPostToWindow 投递）
  // → EndFocusLocked → 结果折算。旧稿以 MouseTargetGate（bundle/window/会话命中
  // 三门）+ PostToPidMouseEventMod 前台族投递承载：门序与编舞均与官方不同（会话内
  // scroll/move/up 返回 true 且真发事件、mouseDown 伪 begin 无副作用），本批替换。 =====
  // [S] 窗内相对点（7 处内联同体：0x58e98/0x58fbc/0x590f0/0x59210/0x594b8/0x598dc）：
  // 点恰为 (-1,-1) 时原样透传，否则减 expectedBounds.origin（SkyLightPostToWindow
  // 的 pt 实参 → CGEventSetWindowLocation 窗内坐标；CGEventSetLocation 仍写全局位）。
  static CGPoint WindowRelativePoint(CGPoint p, CGRect bounds) {
    const bool sentinel = (p.x == -1.0 && p.y == -1.0);
    return sentinel ? p : CGPointMake(p.x - bounds.origin.x, p.y - bounds.origin.y);
  }
  // [S] 结果折算（0x5996c/0x597e4/0x595bc 三处同体内联）：EndFocusLocked.ok → 真；
  // 否则 reason 为空 → 假；非空则 strcmp "frontmost_changed" 或 "cursor_moved" 计真，
  // 其余（action_failed/unfocus_record_failed/session_mismatch…）计假。
  static bool EndCountsAsSuccess(const EndFocusOutcome &end) {
    if (end.ok) return true;
    const char *r = end.reason;
    if (r == nullptr) return false;
    return std::strcmp(r, "frontmost_changed") == 0 ||
           std::strcmp(r, "cursor_moved") == 0;
  }
  static int64_t SubSecondNanos(std::chrono::steady_clock::time_point now) {
    // [S] 0x589b8-0x589e0：now 纳秒数 % 1e9（msub 取余）——click 序列事件时间戳位。
    return std::chrono::duration_cast<std::chrono::nanoseconds>(now.time_since_epoch())
               .count() % 1000000000;
  }
  bool RunMouseUp() {
    // [S] op8（0x586cc-0x587ec → 0x59424/0x5996c）：bounds 门 → ResolveMouseButton →
    // 锁 → Begin → 私有源 → up 事件（CGEventCreateMouseEvent(upType, 点, button)，
    // 无 SetFlags）→ SetLocation(全局位) → SkyLightPostToWindow(e, target, 窗内点,
    // clickState=1, eventNumber=3, button, ts=0) → PublishGhostMove → End(detailed=
    // 事件是否建成)。源/事件任一未建成 → End(detailed=0) → action_failed。
    const double x = req_.x, y = req_.y;
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateMouseEvent(src, upType, CGPointMake(x, y), button);
      dispatched = e != nullptr;
      if (e != nullptr) {
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             1, 3, button, 0);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        CFRelease(e);
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  bool RunMove() {
    // [S] op4（0x59058-0x5915c → 0x5937c/0x5996c）：bounds 门 → 锁 → Begin → 私有源 →
    // kCGEventMouseMoved(5, 点, button=0) → SetFlags(0) → SetLocation →
    // SkyLightPostToWindow(0, 2, 0, 0) → 释放事件与源 → PublishGhostMove（0x59158）→
    // End(detailed=1)；源/事件未建成 → End(detailed=0)。
    const double x = req_.x, y = req_.y;
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                             kCGMouseButtonLeft);
      if (e != nullptr) {
        CGEventSetFlags(e, 0);
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             0, 2, 0, 0);
        CFRelease(e);
        CFRelease(src);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        return EndCountsAsSuccess(EndFocusLocked(req_.target, true));
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, false));
  }
  bool RunScroll() {
    // [S] op5（0x58c30-0x58c88 门 → 0x592bc-0x5941c 方向域 → 0x59444 → 0x59448-0x59528
    // → 0x59614/0x597e4）：n>100（无符号）或点出界 → ok=0；方向域 up/down/left/right
    // → wheel1/wheel2（up:+n/0、down:-n/0、left:0/-n、right:0/+n），未知名 ok=0；
    // n==0 → ok=1 不投递（0x5952c）；否则锁 → Begin → 私有源 →
    // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, wheel1, wheel2, 0)
    // → SetLocation → SkyLightPostToWindow(0, 3, 0, 0) → 释放 → PublishGhostMove →
    // End(detailed=1)。旧稿方向域外的串一律按 right 处理且无 n 域门。
    const double x = req_.x, y = req_.y;
    const int32_t n = req_.scrollCount;
    const bool inside =
        CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y));
    if (static_cast<uint32_t>(n) > 100u) return false;  // [S] cmp w25,#0x64; b.hi
    if (!inside) return false;
    int32_t wheel1 = 0, wheel2 = 0;
    if (req_.direction == "up") wheel1 = n;
    else if (req_.direction == "down") wheel1 = -n;
    else if (req_.direction == "left") wheel2 = -n;
    else if (req_.direction == "right") wheel2 = n;
    else return false;
    if (n == 0) return true;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, wheel1,
                                                    wheel2, 0);
      if (e != nullptr) {
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             0, 3, 0, 0);
        CFRelease(e);
        CFRelease(src);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        return EndCountsAsSuccess(EndFocusLocked(req_.target, true));
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, false));
  }
  bool RunDrag() {
    // [S] op6（0x58d7c-0x59054 → 0x598bc-0x5996c）：双点 bounds 门 → ResolveMouseButton
    // → 锁 → Begin → 私有源 → ModifierFlags → PreparedMousePair(from) → moved
    // （SetFlags(0)、(0,2,button,0)）→ PublishGhostMove(from) → down（(1,3,button,0)）
    // → 10 步线性插值 drag（t=step/10，fma；每步 SetFlags(flags) + 投递 + publish +
    // sleep 18ms）→ up 落在末步点（(1,3,button,0)）→ End(detailed = up 建成且十步
    // 全建成）。旧稿仅 moved→down→moved→up 四事件、无插值、时序族亦不同。
    const double x = req_.x, y = req_.y, x2 = req_.x2, y2 = req_.y2;
    const CGRect bounds = req_.target.expectedBounds;
    if (!CGRectContainsPoint(bounds, CGPointMake(x, y))) return false;
    if (!CGRectContainsPoint(bounds, CGPointMake(x2, y2))) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src != nullptr) {
      const uint64_t flags = ModifierFlags(req_.mods);  // [S] 0x58e0c
      PreparedMousePair pair;
      if (pair.Prepare(src, downType, upType, CGPointMake(x, y), button, flags)) {
        CGEventRef moved =
            CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y), button);
        if (moved != nullptr) {
          CGEventSetFlags(moved, 0);
          CGEventSetLocation(moved, CGPointMake(x, y));
          SkyLightPostToWindow(moved, req_.target,
                               WindowRelativePoint(CGPointMake(x, y), bounds), 0, 2,
                               button, 0);
          CFRelease(moved);
          PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                           req_.target.windowId, req_.session);
          if (pair.down != nullptr) {
            CGEventSetLocation(pair.down, CGPointMake(x, y));
            SkyLightPostToWindow(pair.down, req_.target,
                                 WindowRelativePoint(CGPointMake(x, y), bounds), 1, 3,
                                 button, 0);
          }
          const double dx = x2 - x, dy = y2 - y;
          double cx = x, cy = y;
          bool allSteps = true;
          for (uint32_t step = 1; step <= 10; step++) {
            const double t = static_cast<double>(step) / 10.0;
            const double px = std::fma(dx, t, x), py = std::fma(dy, t, y);
            CGEventRef drag =
                CGEventCreateMouseEvent(src, dragType, CGPointMake(px, py), button);
            if (drag == nullptr) {
              allSteps = false;
              break;
            }
            CGEventSetFlags(drag, static_cast<CGEventFlags>(flags));
            CGEventSetLocation(drag, CGPointMake(px, py));
            SkyLightPostToWindow(drag, req_.target,
                                 WindowRelativePoint(CGPointMake(px, py), bounds), 1, 3,
                                 button, 0);
            CFRelease(drag);
            PublishGhostMove(req_.ghostEnabled, CGPointMake(px, py), req_.target.pid,
                             req_.target.windowId, req_.session);
            std::this_thread::sleep_for(std::chrono::nanoseconds(18000000));  // [S] 0x112a880
            cx = px;
            cy = py;
          }
          if (pair.up != nullptr) {
            CGEventSetLocation(pair.up, CGPointMake(cx, cy));
            SkyLightPostToWindow(pair.up, req_.target,
                                 WindowRelativePoint(CGPointMake(cx, cy), bounds), 1, 3,
                                 button, 0);
          }
          dispatched = allSteps && pair.up != nullptr;
        }
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  bool RunClick() {
    // [S] op3（0x58870-0x58c1c → 0x596b0-0x59a98 → 0x597c8/0x597e4）：clicks∉{1,2,3}
    // （sub/cmp #2/b.hi）或点出界 → ok=0；ResolveMouseButton → 锁 → Begin → 私有源
    // → now → ModifierFlags → std::array<PreparedMousePair,4>：[0] 建在 (-1,-1)、
    // [1..clicks-1] 建在 (x,y)（Prepare 位 0x5893c/0x58968/0x59704/0x59738）→
    // 编舞：moved（SetFlags(0)、(0,2,button,ts)）→ publish → sleep 15ms → [0].down
    // （窗内点 (-1,-1)、(1,1,button,ts)）→ sleep 1ms → [0].up（(-1,-1)、(1,2)）→
    // sleep 100ms → 逐击 i=1..clicks：[i].down（(i,3)）→ sleep 80ms → [i].up（(i,3)）
    // → 未到末击再 sleep 80ms → 结束后投递标志为真时 PublishGhostClick 块（仅
    // ghostEnabled，0x596bc-0x59a74）→ End(detailed=投递标志)。
    // SkyLightPostToWindow 第 4/5 参 = clickState/eventNumber（SLEvent 字段 1/0），
    // ts = now 纳秒 % 1e9。旧稿为单对 click + 前台族 moved，无 (-1,-1) 首击对、
    // 无逐击 clickState 编舞。
    const double x = req_.x, y = req_.y;
    const int32_t clicks = req_.clicks;
    const CGRect bounds = req_.target.expectedBounds;
    const bool inside = CGRectContainsPoint(bounds, CGPointMake(x, y));
    if (static_cast<uint32_t>(clicks - 1) > 2u) return false;  // clicks∉{1,2,3}
    if (!inside) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src != nullptr) {
      const int64_t ts = SubSecondNanos(std::chrono::steady_clock::now());
      const uint64_t flags = ModifierFlags(req_.mods);
      std::array<PreparedMousePair, 4> pairs{};
      bool prepared = pairs[0].Prepare(src, downType, upType, CGPointMake(-1.0, -1.0),
                                       button, flags);
      for (int32_t i = 1; prepared && i < clicks; i++)
        prepared = pairs[i].Prepare(src, downType, upType, CGPointMake(x, y), button, flags);
      if (prepared) {
        CGEventRef moved =
            CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y), button);
        if (moved != nullptr) {
          CGEventSetFlags(moved, 0);
          CGEventSetLocation(moved, CGPointMake(x, y));
          SkyLightPostToWindow(moved, req_.target,
                               WindowRelativePoint(CGPointMake(x, y), bounds), 0, 2,
                               button, ts);
          CFRelease(moved);
          PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                           req_.target.windowId, req_.session);
          std::this_thread::sleep_for(std::chrono::nanoseconds(15000000));  // [S] 0xe4e1c0
          if (pairs[0].down != nullptr) {
            CGEventSetLocation(pairs[0].down, CGPointMake(-1.0, -1.0));
            SkyLightPostToWindow(pairs[0].down, req_.target, CGPointMake(-1.0, -1.0), 1,
                                 1, button, ts);
          }
          std::this_thread::sleep_for(std::chrono::nanoseconds(1000000));  // [S] 0xf4240
          if (pairs[0].up != nullptr && pairs[0].down != nullptr) {
            CGEventSetLocation(pairs[0].up, CGPointMake(-1.0, -1.0));
            SkyLightPostToWindow(pairs[0].up, req_.target, CGPointMake(-1.0, -1.0), 1, 2,
                                 button, ts);
            std::this_thread::sleep_for(std::chrono::nanoseconds(100000000));  // [S] 0x5f5e100
            for (uint32_t i = 1;; i++) {
              const bool hasDown = pairs[i].down != nullptr;
              dispatched = hasDown;  // [sp+0x14] 投递标志
              if (hasDown) {
                CGEventSetLocation(pairs[i].down, CGPointMake(x, y));
                SkyLightPostToWindow(pairs[i].down, req_.target,
                                     WindowRelativePoint(CGPointMake(x, y), bounds), i, 3,
                                     button, ts);
              }
              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));  // [S] 0x4c4b400
              if (pairs[i].up == nullptr) {
                dispatched = false;  // 0x59628：序列失败路径标志清零
                break;
              }
              CGEventSetLocation(pairs[i].up, CGPointMake(x, y));
              SkyLightPostToWindow(pairs[i].up, req_.target,
                                   WindowRelativePoint(CGPointMake(x, y), bounds), i, 3,
                                   button, ts);
              if (i >= static_cast<uint32_t>(clicks) || !hasDown) break;
              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));
            }
          }
        }
      }
      CFRelease(src);
    }
    if (dispatched)  // [S] 0x596b0-0x596c8：投递标志真且 ghostEnabled 才构造发布块
      PublishGhostClick(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                        req_.target.windowId, req_.session);
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  void RunMouseDownDetailed() {
    // [S] op7（0x59164-0x59290 → 0x59848-0x59884）：点出界或 ResolveMouseButton 败 →
    // {ok:0, posted:0, "invalid_target"}；私有源未建成 → "event_source_unavailable"
    // （0x59308）；down 事件未建成 → "event_allocation_failed"（0x59354）；锁 → Begin
    // 败 → begin.reason（空则 "begin_rejected"，0x59390-0x593b8）；否则 SetLocation →
    // SkyLightPostToWindow(1, 3, button, 0) → PublishGhostMove（0x59268，非 Click 块）
    // → End(detailed=1) → ok=End 折算，posted=1，reason = ok ? null :
    // (End.reason 空则 "post_dispatch_invariant_changed")（0x59858-0x59874）。
    // 旧稿以 bundle/window/会话命中三门伪 begin（无副作用）+ PublishGhostClick 承载。
    const double x = req_.x, y = req_.y;
    const auto fail = [this](const char *reason) {
      mdo_.ok = false;
      mdo_.posted = 0;
      mdo_.reason = reason;
    };
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) {
      fail("invalid_target");
      return;
    }
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) {
      fail("invalid_target");
      return;
    }
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStatePrivate);
    if (src == nullptr) {
      fail("event_source_unavailable");
      return;
    }
    CGEventRef down = CGEventCreateMouseEvent(src, downType, CGPointMake(x, y), button);
    if (down == nullptr) {
      CFRelease(src);
      fail("event_allocation_failed");
      return;
    }
    const BeginFocusOutcome begin = BeginFocusLockedDetailed(req_.target, deadline_);
    if (!begin.ok) {
      CFRelease(down);
      CFRelease(src);
      fail(begin.reason != nullptr ? begin.reason : "begin_rejected");
      return;
    }
    CGEventSetLocation(down, CGPointMake(x, y));
    SkyLightPostToWindow(down, req_.target,
                         WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                         1, 3, button, 0);
    PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                     req_.target.windowId, req_.session);
    const EndFocusOutcome end = EndFocusLocked(req_.target, true);
    CFRelease(down);
    CFRelease(src);
    mdo_.ok = EndCountsAsSuccess(end);
    mdo_.posted = 1;
    mdo_.reason = mdo_.ok ? nullptr
                         : (end.reason != nullptr ? end.reason
                                                  : "post_dispatch_invariant_changed");
  }
  Napi::Promise::Deferred deferred_;
  BackgroundInputOperation op_;
  BackgroundInputRequest req_;
  std::chrono::steady_clock::time_point deadline_;
  bool ok_ = false;             // +0x170
  BeginFocusOutcome begin_;     // +0x178
  EndFocusOutcome end_;         // +0x1c8
  MissingSkyLightSymbols miss_;   // +0x208/+0x20c
  MouseDownOutcome mdo_;        // +0x210（ok@+0x210/posted@+0x214/reason@+0x218）
  bool finalized_ = false;      // +0x220
};
// [S] QueueBackgroundInput@0x55ad4 全量骨架：ParseWindowTarget（op0-8 全体先过，
// 失败 → reject lambda "invalid_target"）→ op3-5 会话 engaged 门（0x55b88-0x55bb0；
// [批次25 bginput25] 勘正：读的是 0xbc1a1 会话 engaged 位，已置 → reject
// "session_busy"，不置位）→ op 参量解析（失败 → reject "invalid_target"；各 op
// 末位可选布尔入 detailed）→ ghost 采样（enabled×2 → [+0xc0]；enabled 且
// request_session 非空 → session assign 0x56304）→ 在途门 casalb（"input_busy"）→
// new (nothrow) worker（0x228；分配失败 → 门清 + "worker_queue_failed" 0x565f4）→
// napi_create_promise → Queue → promise。reject lambda（0x56e30）：op0 → 12 键默认
// BeginOutcome（reason；detailed=ParseWindowTarget 结果、missing 恒零）；op2 → 9 键
// 默认（同位）；op7 → MouseDownOutcome{ok:0, posted:0, reason}；其余
// resolve(false)。
static Napi::Value QueueBackgroundInput(const Napi::CallbackInfo &info,
                                        BackgroundInputOperation op) {
  Napi::Env env = info.Env();
  BackgroundInputRequest req;
  bool parsed = false;  // ParseWindowTarget 结果（lambda 捕获其地址）
  auto reject = [&](const char *reason) {
    // [批次25 bginput25] [S] lambda 四支各自建 promise（napi_create_promise 站
    // 0x56eb4/0x56f84/0x57064/0x570f0）——官方不在函数入口预建；旧稿入口即
    // Deferred::New 再按引用捕获（多出一次 create_promise/引用登记）。
    Napi::Promise::Deferred d = Napi::Promise::Deferred::New(env);
    // [批次25 bginput25] [S] lambda 四个捕获 = &op、&info、&target、&parsed（闭包
    // 0x55b64-0x55b80：[+0x18] = sp+0x14f 即 ParseWindowTarget 结果字节）；体内
    // 0x56e64 ldp x20,x8,[x0,#0x10]; ldrb w21,[x8] → 序列化的 detailed 位 = **解析
    // 结果**，与 argv[4] 的 detailed 无关：invalid_target（解析失败）→ 三键为
    // 0/null；session_busy/input_busy/worker_queue_failed（解析已成功）→
    // pid/window_id/expected_bounds 取目标值。旧稿对 op0/op2 硬编码 false，
    // 使后三类 reject 的三键恒 0（[E] 并发探针：官方取目标值）。
    if (op == BackgroundInputOperation::kBegin) {
      BeginFocusOutcome oc;
      oc.reason = reason;
      d.Resolve(BeginOutcomeToJs(env, oc, req.target, parsed,
                                      MissingSkyLightSymbols{}));
    } else if (op == BackgroundInputOperation::kEndDetailed) {
      EndFocusOutcome oc;
      oc.reason = reason;
      d.Resolve(EndOutcomeToJs(env, oc, req.target, parsed));
    } else if (op == BackgroundInputOperation::kMouseDownDetailed) {
      d.Resolve(MouseDownOutcomeToJs(env, MouseDownOutcome{false, 0, reason}));
    } else {
      d.Resolve(Napi::Boolean::New(env, false));
    }
    return d.Promise();
  };
  // —— ParseWindowTarget（全 op 共用，0x55b68；结果字节 @sp+0x14f 供 reject lambda）——
  parsed = ParseWindowTarget(info, 0, req.target);
  if (!parsed) return reject("invalid_target");
  // —— op3-5 会话 engaged 门（0x55b88-0x55bb0：sub w8,op,#3; cmn w8,#3; b.hi 跳过 →
  //    ldaprb [0xbc1a1]；非 0 → reject "session_busy"）——
  if ((op == BackgroundInputOperation::kClick || op == BackgroundInputOperation::kMove ||
       op == BackgroundInputOperation::kScroll) && BgInputSessionEngaged())
    return reject("session_busy");
  // —— op 参量解析（沿各入口 [E] 探针门面逐门保留）——
  bool parseOk = true;
  switch (op) {
    case BackgroundInputOperation::kBegin:
    case BackgroundInputOperation::kEnd:
    case BackgroundInputOperation::kEndDetailed:
      // [S] 0x55c80-0x562b8：argc≥5 且 arg4 typeof boolean → 取值；否则缺省
      // false（非布尔不拒）。
      req.detailed = info.Length() > 4 && info[4].IsBoolean()
                         ? info[4].As<Napi::Boolean>().Value() : false;
      break;
    case BackgroundInputOperation::kClick:
      // [S] 0x56114-0x562b8：argc≥9；argv4/5 number（x/y）、argv6 string（button）、
      // argv7 number（clicks=Int32Value）；argv8 可选 string（modifiers；非串=空串，
      // 0x567a8）；argv9 可选 boolean（detailed，0x567d4-0x567e4）。
      parseOk = info.Length() >= 9 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgString(info, 6) && IsArgNumber(info, 7);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.button = info[6].As<Napi::String>().Utf8Value();
        req.clicks = info[7].As<Napi::Number>().Int32Value();
        if (info[8].IsString()) req.mods = info[8].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 9 && info[9].IsBoolean()
                           ? info[9].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kMove:
      // [S] 0x55e94-0x55f4c：argc≥6；argv4/5 number；argc≥7 且 argv6 boolean →
      // 取值（op4 可选 detailed 位）。
      parseOk = info.Length() >= 6 && IsArgNumber(info, 4) && IsArgNumber(info, 5);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.detailed = info.Length() > 6 && info[6].IsBoolean()
                           ? info[6].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kScroll:
      // [S] 0x55fc0-0x56110：argc≥8；argv4/5/6 number（x/y/滚动格数=Int32Value
      // 0x56088）、argv7 string（方向）；argv8 可选 boolean（detailed，0x560d0）。
      parseOk = info.Length() >= 8 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgNumber(info, 6) && IsArgString(info, 7);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.scrollCount = info[6].As<Napi::Number>().Int32Value();
        req.direction = info[7].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 8 && info[8].IsBoolean()
                           ? info[8].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kDrag:
      // [S] 0x55d08-0x55e84：argc≥10；argv4-7 number（from/to）、argv8 string
      // （button）、argv9 可选 string（modifiers；非串=空串 0x56818）、argv10 可选
      // boolean（detailed，0x56844-0x56854）。
      parseOk = info.Length() >= 10 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgNumber(info, 6) && IsArgNumber(info, 7) && IsArgString(info, 8);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.x2 = info[6].As<Napi::Number>().DoubleValue();
        req.y2 = info[7].As<Napi::Number>().DoubleValue();
        req.button = info[8].As<Napi::String>().Utf8Value();
        if (info[9].IsString()) req.mods = info[9].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 10 && info[10].IsBoolean()
                           ? info[10].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kMouseDownDetailed:
    case BackgroundInputOperation::kMouseUp:
      // [S] 0x55f54-0x566c0（op7/8 共 parse）：argc≥7；argv4/5 number（x/y）、
      // argv6 string（button）；argv7 可选 boolean（detailed，0x566c4-0x566d4）。
      parseOk = info.Length() >= 7 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgString(info, 6);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.button = info[6].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 7 && info[7].IsBoolean()
                           ? info[7].As<Napi::Boolean>().Value() : false;
      }
      break;
  }
  if (!parseOk) return reject("invalid_target");
  // —— ghost 采样（0x562e0-0x56308）——
  req.ghostEnabled = GhostCursorOverlayEnabledForQueue();
  if (req.ghostEnabled && !GhostRequestSessionForQueue().empty())
    req.session = GhostRequestSessionForQueue();
  // —— 在途门（0x5631c casalb 0xbc1a2 → "input_busy"）——
  {
    uint8_t expected = 0;
    if (!g_bgWorkerGate.compare_exchange_strong(expected, 1))
      return reject("input_busy");
  }
  // —— new (nothrow) worker（分配失败 → 门清+worker_queue_failed 0x565f4）——
  BackgroundInputWorker *worker =
      new (std::nothrow) BackgroundInputWorker(env, op, req);
  if (worker == nullptr) {
    g_bgWorkerGate.store(0, std::memory_order_release);
    return reject("worker_queue_failed");
  }
  Napi::Value promise = worker->Promise();
  worker->Queue();  // [S] napi_queue_async_work（失败面官方 delete worker 后 reject
                    // "worker_queue_failed" 0x565cc——napi 面失败不可达 [I]）
  return promise;
}
"""

# ============ 区段替换 op：(名称, 起始锚, 结束锚, 旧区段行数, 旧区段 sha256 前 16 位, 新文本) ============
# 起始/结束锚全文各须唯一；旧区段 = [起始锚行首, 结束锚行首)，行数与摘要双重核对（并行域前移基线即拒绝）。
REGIONS = [
    ('BG25-1-session-engaged+skylight',
     'static bool BgInputSessionMatches(int32_t pid, int32_t windowId) {\n',
     '// [S] ZCodePostKeyboardEventToWindow(e, pid, windowId)@0x525f8（全局符号）逐指令还原：\n',
     77, 'cadc8370fa80903b', NEW_R1),
    ('BG25-2-resolvebutton',
     'static int64_t PostBackgroundMouseEvent(int32_t pid, uint32_t windowId, CGEventType type,\n',
     '// —— 5i-5 焦点会话状态机（BeginFocusLockedDetailed/EndFocusLocked/EnforceActiveState）——\n',
     29, 'c84939193b321211', NEW_R2),
    ('BG25-3-drop-cgwindowliveinfo',
     'static bool CgWindowLiveInfo(int32_t windowId, int32_t *ownerPid, bool *onScreen,\n',
     '// [S] keyboard-e2e D5：官方 TypeTextToPidVerified@0x17898 调同一\n',
     45, '8a58241bc71c4cf1', ""),
    ('BG25-4a-drop-windowtargetok',
     '// 窗口系：[E] 全系无同步类型校验（[] → false），非法窗口目标 → false\nstatic bool WindowTargetOk(int32_t pid, const std::string &bundle, int32_t windowId) {\n',
     '// [b22-d2] 官方 __ZN12_GLOBAL__N_129LegacyBackgroundInputRejectedERKN4Napi12CallbackInfoE\n',
     12, 'ef3b541f54ceacd3', ""),
    ('BG25-5a-enforce-ledger+frontmost',
     '__attribute__((noinline)) static int EnforceActiveState(const SyntheticFocusSession &s) {\n',
     '  if (ledger->posted) return 0;  // 0x5b6b4：已投递直返 0\n',
     29, 'a1b7ece69c737f02', NEW_E1),
    ('BG25-5g-enforce-state1-post',
     '    CGEventRef base = nullptr;\n    if (state == 1) {\n',
     '    int rv = 1;\n',
     20, '9ae8c78dffe0a061', NEW_E5G),
    ('BG25-6a-drop-dead-beginworkercore',
     '// JS 线程同步消费面保留 env 包装（旧调用点）。\n',
     '// [S] EndFocusLocked@0x5aa58 值语义（批次 10 A5；worker 同步近似同上）。\n',
     11, '9c7fc82d5b18d185', ""),
    ('BG25-6b-drop-dead-endworkercore',
     'static Napi::Object EndBackgroundWindowInputWorkerCore(Napi::Env env,\n',
     '// ===== [批次 c2-deep-batch12] BackgroundInputWorker 真线程面（B1 移交域）=====\n',
     5, '03a60008e212ba34', ""),
    ('BG25-7a-drop-bundlegateok',
     '// [S] bundle 门（0x5a384-0x5a430）：runningApplicationWithProcessIdentifier →\n',
     '// [S] BeginFocusLockedDetailed@0x5a290 全门序（批次 10 A4；官方跑在\n',
     15, '84b8133a50c429cd', ""),
    ('BG25-9-worker+queue',
     'struct BackgroundInputRequest {\n',
     'Napi::Value BeginBackgroundWindowInput(const Napi::CallbackInfo &info) {\n',
     468, '21ac3dd88326b49b', NEW_R9),
]

# ============ 锚替换 op：(名称, 旧串, 新串, 期望命中次数) ============
REPLACES = [
    ('BG25-5b-enforce-rectgetters',
     '            if (fabs(pos.x - s.expectedBounds.origin.x) > 1.0 ||\n                fabs(pos.y - s.expectedBounds.origin.y) > 1.0 ||\n                fabs(size.width - s.expectedBounds.size.width) > 1.0 ||\n                fabs(size.height - s.expectedBounds.size.height) > 1.0)\n              continue;\n',
     NEW_E3, 1),
    ('BG25-5c-enforce-drop-found-decl',
     '      CGRect found = CGRectNull;\n',
     '', 1),
    ('BG25-5d-enforce-drop-found-set',
     '            found = CGRectMake(pos.x, pos.y, size.width, size.height);\n',
     '', 1),
    ('BG25-5e-enforce-click-rect=expectedBounds',
     '        // 0x5bb24-0x5bb6c：down/up 对（点击点=AXActivationPoint，窗矩形=命中窗）。\n        clickDown = MakeSyntheticActivationClick(true, (int64_t)wid, found, activation);\n        clickUp = MakeSyntheticActivationClick(false, (int64_t)wid, found, activation);\n',
     NEW_E4, 1),
    ('BG25-5f-enforce-clock-inline',
     '    // 0x5bbb0-0x5bc10：三投递点逐事件 CLOCK_UPTIME_RAW 时间戳（ClockUptimeNanos）。\n    CGEventSetTimestamp(base, ClockUptimeNanos());\n    CGEventPostToPid((pid_t)s.pid, base);\n    if (rv == 3) {\n      CGEventSetTimestamp(clickDown, ClockUptimeNanos());\n      CGEventPostToPid((pid_t)s.pid, clickDown);\n      CGEventSetTimestamp(clickUp, ClockUptimeNanos());\n',
     NEW_E5, 1),
    ('BG25-7b-begin-bundlegate-inline',
     '  // 门 5（0x5a384-0x5a430）：bundle 归属。\n  if (fail == nullptr && !FocusBundleGateOk(target.pid, target.bundle))\n    fail = "bundle_mismatch";\n',
     NEW_B5, 1),
    ('BG25-5h-enforce-clickpair-gate',
     '    if (state != 1 && wid != 0 && !CGRectIsEmpty(s.expectedBounds)) {\n',
     '    if (wid != 0 && !CGRectIsEmpty(s.expectedBounds)) {\n', 1),
    ('BG25-8-end-cursor-inline',
     '  oc.liveCursor = CursorPoint();\n',
     NEW_D, 1),
    ('BG25-10-bg-cursorpoint-noinline',
     '__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5af94 独立发射在位）',
     '__attribute__((used, noinline))  // [b21-f1] 防内联消隐（官方 0x5af94 独立发射在位；[批次25 bginput25] noinline=官方 Begin 0x5a7d0 bl CursorPoint 外联形，End 0x5ad28 为内联体）', 1),
    ('BG25-11-split-marker-windowtargetok',
     '    M_WTO = "static bool WindowTargetOk(int32_t pid, const std::string &bundle, int32_t windowId) {"',
     '    # [批次25 bginput25] WindowTargetOk 助手已删（官方无此函数，见 BG25-4a）；bg_b 切点\n    # 改落 LegacyBackgroundInputRejected 文档注释首行（全文唯一），bg_b 起点后移。\n    M_WTO = "// [b22-d2] 官方 __ZN12_GLOBAL__N_129LegacyBackgroundInputRejectedERKN4Napi12CallbackInfoE"', 1),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: bginput25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[bginput25-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []

    def locate(text, name, start, end):
        """返回 (i, j)；锚不唯一/次序颠倒时记 bad 并返回 None。"""
        if text.count(start) != 1:
            bad.append(f"{name}: 起始锚命中 {text.count(start)} 次（需 1）")
            return None
        if text.count(end) != 1:
            bad.append(f"{name}: 结束锚命中 {text.count(end)} 次（需 1）")
            return None
        i, j = text.index(start), text.index(end)
        if i >= j:
            bad.append(f"{name}: 起始锚在结束锚之后（次序颠倒）")
            return None
        return i, j

    # —— 区段：锚唯一 + 旧区段行数/sha256 双核对 ——
    for name, start, end, lines, sha, _new in REGIONS:
        pos = locate(src, name, start, end)
        if pos is None:
            continue
        region = src[pos[0]:pos[1]]
        got_lines = region.count("\n")
        got_sha = hashlib.sha256(region.encode("utf-8")).hexdigest()[:16]
        if got_lines != lines or got_sha != sha:
            bad.append(f"{name}: 旧区段摘要不符（行数 {got_lines}/{lines}，sha {got_sha}/{sha}）"
                       f"——基线已被前移，需按证据手工重对位")
    # —— 替换：按期望次数命中，且不落在任一区段内 ——
    for name, old, _new, want in REPLACES:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
            continue
        if any(src.index(start) <= src.index(old) < src.index(end)
               for _n, start, end, _l, _s, _x in REGIONS if src.count(start) == 1 and src.count(end) == 1):
            bad.append(f"{name}: 锚落在区段内（与区段替换重叠）")
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（{len(REGIONS)} 区段 + {len(REPLACES)} 替换锚全部按期望命中，未写入）")
        return 0
    # —— 应用：先锚替换（基于原文），再逐区段重定位替换 ——
    out = src
    for name, old, new, _want in REPLACES:
        out = out.replace(old, new)
        print(f"{tag} 应用 {name}")
    for name, start, end, _lines, _sha, new in REGIONS:
        i, j = out.index(start), out.index(end)
        out = out[:i] + new + out[j:]
        print(f"{tag} 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"{tag} 应用完成：{len(REGIONS)} 区段 + {len(REPLACES)} 替换 → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

