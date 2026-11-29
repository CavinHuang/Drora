#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""jihuo24（激活语义域）G5/G6 对齐补丁（批次 24，2026-11-23）——jihuo24-batch24.py

矩阵差距（parity-findings.md G5/G6；运行记录 /tmp/cua-parity/runs/b-v2）：

G5 activateWindow 带错误 windowId 放行：
  activateWindow(pid,bundle,999999999) 官方 false（校验拒绝、不动前台）；
  我方 true 且真激活（校验过松）。反汇编官方 ActivateWindow@0x1148c-0x11d0c
  全函数（otool -tV 基准 befbf878…）：windowId 经 napi_get_value_double（非
  Int32），校验链 pid>=1 → isfinite → <=4294967295.0（常量 0x41efffffffFE0000）
  → >0.0 → floor==self → LivePidMatchesExpectedBundle → AXUIElementCreateApp
  lication → CopyWindowById(app,wid,now+500ms)（AXWindows 数组单趟扫描+
  _AXUIElementGetWindow 比对，逐项 deadline 检查点）→ 命中后 AXRaise+
  AXMain/AXFocused=true → RA 缺失/isTerminated→false → activateWithOptions:2
  → 确认环 ≤20×10ms（AXFocusedWindow 窗口号==wid 且 RA isActive）→ true。
  wrongWid 在 CopyWindowById 处被拒。旧实现只查 windowId>0+BundleMatches
  （大小写敏感、无活性面）→ 双重过松。

G6 to-pid 注入的「目标激活」语义：
  官方 pressKeyToPid 修饰键组合注入后 subject active/key=1、decoy 失焦；我方
  不激活。事件逐字节一致——纯激活语义差。反汇编+隔离探针（P1-P8，
  /tmp/batch24-jihuo/probe2）定性机制：官方注入包装 ghost 动作三连
  （enabled → begin_action_session(kind)，kind：type=1/press=2/hold=1）+
  InputWorker::OnOK 无条件（kind!=0）ghost_cursor_end_action_session(worker
  session)——end_action → 组缺 → EnsureGhostInit → NSApp finishLaunching +
  EnsureAppKitPump（uv_prepare 挂 default loop 排空 NSRunLoop/主派发队列）。
  宿主首个 ghost 族调用点=泵启动点；泵排空时，同宿主此前 performAction
  (AXPress) 残留 SyntheticFocusGuard 的 350ms dispatch_after 还原块（无泵
  期间挂起）执行 → FocusGuardRestoreFrontmost 以 activateWithOptions:0
  激活守卫原前台 pid。矩阵 B 层官方侧（中立 AXPress 观测者+注入者同宿主）
  reproducible 激活 subject=P1 定量复现；P2（无 subject 前台残留）/P3（无
  AXPress）/P4（仅 subject 复位）均阴性——激活非 pressKeyToPid 本体行为，
  而是 end_action 泵启动的宿主级涌现面。sample 实录（probe4）：PumpNSRunLoop
  (uv_prepare) → __CFRUNLOOP_IS_SERVICING_THE_MAIN_DISPATCH_QUEUE__ →
  SyntheticFocusGuard ctor block_invoke(0x3f224) → FocusGuardRestoreFrontmost
  → -[NSRunningApplication activateWithOptions:] → SLSSetFrontProcessWithInfo。
  本批补齐官方三连+OnOK 收口（同步承载面：闭包直调后即 end，官方异步 OnOK
  同序）；官方包装层早退面（press: ParseKeyChord 0x482b4 先于三连/type:
  u16>1024 0x44884 先于三连）以纯函数双跑同判门控。旧行为注记收敛：
  InputWorker +0xe8 int 参（旧 [I]「消费面未溯」）=ghost 动作 kind（OnOK
  0x47bec kind!=0 → end_action），本批收溯。global/drag 族 ctor w6=0
  （0x25bf8/0x1ccf4 实录）不收口——本仓既有 slot=0 调用面不动。

改动面（7 ops，全部 generate-mac-rebuilt.py）：
  g5-1 ActivateWindow 官方全函数重写 + CopyWindowById 助手；
  g6-1 ghost C-ABI 外联声明 + GhostInputActionBegin（InputWorker 前）；
  g6-2 InputWorker 布局注记 +0xe8 收溯；
  g6-3 InputWorker::OnOK end_action；
  g6-4 QueueTypeTextToPid begin(1)/end；
  g6-5 QueuePressKeyToPid begin(2)/end；
  g6-6 QueueHoldKeyToPid begin(1)（end 走 OnOK，hold 完成时刻官方一致）。

用法：
  python3 jihuo24-batch24.py [generate-mac-rebuilt.py] [--check]
  缺省目标=本脚本相对路径 ../generate-mac-rebuilt.py
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
回滚=git checkout generate-mac-rebuilt.py + 重生成（--verify 七文件门自动复位）。
不触 sha 常量、不 commit、不改 parity/ 代码。
"""

import sys

OPS = [
    (
        "gen",
        "g5-1-activate-window",
        """Napi::Value ActivateWindow(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "activateWindow(pid, expectedBundleId, windowId) expects number,string,number")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 0x11698 校验后门控（[E] gated activateWindow(705,"x",158) → false 不激活）。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  int32_t windowId = info[2].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle) || windowId <= 0) return Napi::Boolean::New(env, false);
  [app activateWithOptions:NSApplicationActivateIgnoringOtherApps];  // [I]
  return Napi::Boolean::New(env, true);
}""",
        """// [jihuo24-batch24] [S] 窗口解析复用既有 CopyWindowById（0x37938 逐指令
// 还原=读链域在位：AXWindows 单趟扫描+逐项 deadline 闸+类型门+
// _AXUIElementGetWindow 比对+CFRetain 命中；含 0x3797c DroraDiagSetOp(0x18)
// 探针点）。本批 ActivateWindow 重写为消费方。
Napi::Value ActivateWindow(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) {
    Napi::TypeError::New(env,
        "activateWindow(pid, expectedBundleId, windowId) expects number,string,number")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 0x11698 校验后门控（[E] gated activateWindow(705,"x",158) → false 不激活）。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  // [jihuo24-batch24] [S] 0x1196c-0x11974：windowId 经 napi_get_value_double
  //（非 Int32）——DoubleValue 承载。
  const double windowIdD = info[2].As<Napi::Number>().DoubleValue();
  // [S] 0x119c4-0x11a20 校验链（任一失败 → 0x11afc false）：pid>=1（0x119c4
  // b.lt）；isfinite(windowId)（0x119e4 |x|<Inf 位型）；windowId<=4294967295.0
  //（0x119fc 常量 0x41efffffffFE0000=2^32-1）；windowId>0.0（0x11a10 b.ls）；
  // floor(windowId)==windowId（0x11a18 frintm——非整数值拒绝）。bundle cstr
  // 非空检查（0x119f4 cbz x9）为 std::string 不变量恒过 [I]。
  if (pid < 1) return Napi::Boolean::New(env, false);
  if (!(std::isfinite(windowIdD) && windowIdD <= 4294967295.0 && windowIdD > 0.0 &&
        std::floor(windowIdD) == windowIdD))
    return Napi::Boolean::New(env, false);
  // [S] 0x11a2c：LivePidMatchesExpectedBundle（case-insensitive+isTerminated
  // 活性面；旧 BundleMatches 大小写敏感+无活性=G5 过松根因之一）。
  if (!LivePidMatchesExpectedBundle(pid, bundle)) return Napi::Boolean::New(env, false);
  // [S] 0x11a38：AXUIElementCreateApplication——null → false（0x11b78）。
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  if (app == nullptr) return Napi::Boolean::New(env, false);
  // [S] 0x11a44-0x11a60：fcvtzu windowId + now+500ms（0x1dcd6500ns）期限
  // CopyWindowById——解析不到该 pid 的 AX 窗口 → CFRelease 后 false（0x11b88）
  //（G5 wrongWid 拒绝面本体）。
  const uint32_t wid = (uint32_t)windowIdD;
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(500000000);
  AXUIElementRef win = CopyWindowById(app, wid, deadline);
  if (win == nullptr) {
    CFRelease(app);
    return Napi::Boolean::New(env, false);
  }
  // [S] 0x11a6c-0x11ab4：AXRaise（PerformAction 0xb5af8）+ AXMain（0xb5758）/
  // AXFocused（0xb5778）=kCFBooleanTrue 双 Set 后 CFRelease(win)。
  AXUIElementPerformAction(win, CFSTR("AXRaise"));
  AXUIElementSetAttributeValue(win, CFSTR("AXMain"), kCFBooleanTrue);
  AXUIElementSetAttributeValue(win, CFSTR("AXFocused"), kCFBooleanTrue);
  CFRelease(win);
  // [S] 0x11abc-0x11ae0：NSRunningApplication 缺失/isTerminated → CFRelease
  // 后 false（激活不发生）。
  @autoreleasepool {
    NSRunningApplication *ra = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (ra == nil || ra.isTerminated) {
      CFRelease(app);
      return Napi::Boolean::New(env, false);
    }
    // [S] 0x11ba4-0x11bac：activateWithOptions:2（NSApplicationActivateIgnoring
    // OtherApps——w2=#0x2 实录）。
    [ra activateWithOptions:NSApplicationActivateIgnoringOtherApps];
    // [S] 0x11bb0-0x11c94 确认环 ≤20×10ms（w28=0x14 起，usleep 0x2710）：每轮
    // LivePidMatchesExpectedBundle（失配 → 0x11c68 false）+ 新取 RA2（nil/
    // isTerminated → active=0，否则 isActive，0x11bcc-0x11c0c）+
    // AXFocusedWindow（0xb56f8）读值 _AXUIElementGetWindow 取 got（0x11c10-
    // 0x11c38，err/null → got 保持 0）；got==wid 且 active → CFRelease 后
    // true（0x11c94）；20 轮未确认 → false。
    for (int i = 0; i < 20; i++) {
      if (!LivePidMatchesExpectedBundle(pid, bundle)) break;
      NSRunningApplication *ra2 = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
      const bool active = (ra2 != nil && !ra2.isTerminated) && ra2.isActive;
      uint32_t got = 0;
      CFTypeRef v = nullptr;
      if (AXUIElementCopyAttributeValue(app, CFSTR("AXFocusedWindow"), &v) == kAXErrorSuccess &&
          v != nullptr) {
        _AXUIElementGetWindow((AXUIElementRef)v, &got);
        CFRelease(v);
      }
      if (got == wid && active) {
        CFRelease(app);
        return Napi::Boolean::New(env, true);
      }
      usleep(10000);  // [S] 0x2710=10ms
    }
  }
  CFRelease(app);
  return Napi::Boolean::New(env, false);
}""",
    ),
    (
        "gen",
        "g6-1-ghost-decls",
        """// [S][gongren-batch14] Execute 单槽门全局（官方 0xbbc00 mutex 对）。
std::mutex g_inputWorkerGate;""",
        """// [jihuo24-batch24] [S] 注入包装 ghost 动作三连 + InputWorker::OnOK
// end_action（G6 激活语义对齐）。官方位点：QueueTypeTextToPid 0x4501c-0x45034
//（begin kind=1）/ QueuePressKeyToPid 0x484c0-0x484d4（kind=2）/
// QueueHoldKeyToPid 0x4bfd0-0x4bfe8（kind=1）——enabled() 为真才 begin
//（0x484c4 cbz w0 三连跳过；request_session 仍无条件取 0x484d8 传 worker）；
// InputWorker ctor w6 实录：type=1（0x4522c）/press=2（0x48690）/hold=1
//（0x4c140）、global/drag=0（0x25bf8/0x1ccf4——不收口）；OnOK 0x47bec-0x47c04：
// kind(+0xe8)!=0 即 ghost_cursor_end_action_session(+0xf0 session)——不受
// enabled 门。机制（探针 P1-P8，/tmp/batch24-jihuo/probe2；sample 实录
// probe4）：end_action → 组缺 → EnsureGhostInit → NSApp finishLaunching +
// EnsureAppKitPump（uv_prepare 挂 default loop 排空 NSRunLoop=泵启动点）→
// 泵排空主派发队列时，宿主此前 performAction(AXPress) 残留 SyntheticFocusGuard
// 的 350ms dispatch_after 还原块（无泵期间挂起，静置期不自行触发——probe3
// 时间线）执行 → FocusGuardRestoreFrontmost 以 activateWithOptions:0 激活
// 守卫原前台 pid。矩阵 B 层官方 ToPid 注入后 subject active/key=1（官方=中立
// AXPress 观测者+注入者同宿主，ctxReset 装甲与泵启动同进程）即此机制；
// P1 单宿主序列定量复现、P2/P3/P4 阴性对照。跨 TU 直调 ghost C-ABI（外部
// 链接直调先例=bg 域采样面）。
extern "C" bool ghost_cursor_enabled(void);
extern "C" std::string ghost_cursor_request_session();
extern "C" void ghost_cursor_begin_action_session(int32_t kind, const char *session);
extern "C" void ghost_cursor_end_action_session(const char *session);
static void GhostInputActionBegin(int32_t kind) {
  if (!ghost_cursor_enabled()) return;  // [S] 0x484c4 enabled 门
  ghost_cursor_begin_action_session(kind, ghost_cursor_request_session().c_str());
}
// [S][gongren-batch14] Execute 单槽门全局（官方 0xbbc00 mutex 对）。
std::mutex g_inputWorkerGate;""",
    ),
    (
        "gen",
        "g6-2-slot-comment",
        "//   +0xe8 int 参（[I] 官方 OnOK 消费面未溯，本仓不读） / +0xf0..0x107 session string",
        "//   +0xe8 int 参（=ghost 动作 kind；OnOK 0x47bec kind!=0 → end_action——\n"
        "//   [jihuo24-batch24] 收溯，gongren-batch14 旧 [I] 就此销案） /\n"
        "//   +0xf0..0x107 session string（end_action 实参）",
    ),
    (
        "gen",
        "g6-3-onok-end-action",
        """  void OnOK() override {
    if (!verified_) {""",
        """  void OnOK() override {
    // [jihuo24-batch24] [S] 0x47bec-0x47c04：+0xe8 kind 非 0 →
    // ghost_cursor_end_action_session(+0xf0 session c_str)——注入完成回调
    // 收口 ghost 动作（G6 机制注见 g_inputWorkerGate 上方 jihuo24 块）。
    // 官方 kind：hold ToPid=1/type=1/press=2、global/drag=0 不收口——本仓
    // slot=1 仅 hold ToPid 站点，global/drag 既有 0 不动。
    if (slot_ != 0) ghost_cursor_end_action_session(session_.c_str());
    if (!verified_) {""",
    ),
    (
        "gen",
        "g6-4-queue-typetext-ghost",
        """  };
  return ResolvedBoolPromise(env, run());
}
// [S] 批次14 输入拆分：官方 QueuePressKeyToPid""",
        """  };
  // [jihuo24-batch24] [S] QueueTypeTextToPid 包装 ghost 三连 0x4501c-0x45034
  //（enabled → begin(kind=1)；ctor w6=1）+ OnOK 0x47c04 end_action——本仓
  // 同步承载：闭包直调后即收口（官方异步 OnOK 同序）。官方包装层 u16>1024
  // 早退（0x44884）先于三连——闭包内同判，纯函数双跑同果门控。
  if (text.size() <= 1024) {
    GhostInputActionBegin(1);
    const bool jh24Ok = run();
    ghost_cursor_end_action_session(ghost_cursor_request_session().c_str());
    return ResolvedBoolPromise(env, jh24Ok);
  }
  return ResolvedBoolPromise(env, run());
}
// [S] 批次14 输入拆分：官方 QueuePressKeyToPid""",
    ),
    (
        "gen",
        "g6-5-queue-press-ghost",
        """  };
  return ResolvedBoolPromise(env, run());
}
Napi::Value PressKeyToPid(const Napi::CallbackInfo &info) {""",
        """  };
  // [jihuo24-batch24] [S] QueuePressKeyToPid 包装 ghost 三连 0x484c0-0x484d4
  //（enabled → begin(kind=2)；ctor w6=2）+ OnOK end_action（同步承载）。官方
  // 包装层 ParseKeyChord 早退（0x482b4，失败三连不发）先于三连——闭包内解析，
  // 纯函数双跑同判门控（null 出参安全）。
  {
    uint16_t jh24Kc = 0;
    uint32_t jh24Mods = 0;
    bool jh24Shift = false;
    if (ParseKeyChord(chord, jh24Kc, jh24Mods, jh24Shift, nullptr, nullptr)) {
      GhostInputActionBegin(2);
      const bool jh24Ok = run();
      ghost_cursor_end_action_session(ghost_cursor_request_session().c_str());
      return ResolvedBoolPromise(env, jh24Ok);
    }
  }
  return ResolvedBoolPromise(env, run());
}
Napi::Value PressKeyToPid(const Napi::CallbackInfo &info) {""",
    ),
    (
        "gen",
        "g6-6-queue-hold-ghost",
        """  InputWorker *w = new InputWorker(
      // [整合员重对位] SH25 值参形转换后 env 直传""",
        """  // [jihuo24-batch24] [S] QueueHoldKeyToPid 包装 ghost 三连 0x4bfd0-0x4bfe8
  //（enabled → begin(kind=1)；ctor w6=1）——end_action 由 InputWorker::OnOK
  //（slot=1）在 hold 完成时刻收口（官方同位点）；此处=官方三连位（门/解析
  // 后、worker 构造前）。
  GhostInputActionBegin(1);
  InputWorker *w = new InputWorker(
      // [整合员重对位] SH25 值参形转换后 env 直传""",
    ),
]


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    args = [a for a in argv if a != "--check"]
    if len(args) > 1:
        print(__doc__)
        return 2
    script_dir = __file__.rsplit("/", 1)[0]
    gen = args[0] if len(args) >= 1 else script_dir + "/../generate-mac-rebuilt.py"
    try:
        text = open(gen, encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {gen}: {e}")
        return 2

    applied = text.count("[jihuo24-batch24") >= 6
    if applied:
        print("已应用（jihuo24-batch24 标记 [jihuo24-batch24×%d）" % text.count("[jihuo24-batch24"))
        return 0 if check_only else 3

    fail = False
    for key, anchor, old, _new in OPS:
        cnt = text.count(old)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {anchor} (count={cnt}, 期望 1) @ {gen}")
            fail = True
    if fail:
        return 2
    if check_only:
        print("CHECK OK: %d 锚全部在位唯一（generate-mac-rebuilt.py）" % len(OPS))
        return 0

    for key, anchor, old, new in OPS:
        text = text.replace(old, new, 1)
    with open(gen, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print("OK: %d ops applied -> %s" % (len(OPS), gen))
    print("后续：python3 generate-mac-rebuilt.py 重生成 7 TU + node-gyp 重建 + 136 导出门")
    return 0


if __name__ == "__main__":
    sys.exit(main())
