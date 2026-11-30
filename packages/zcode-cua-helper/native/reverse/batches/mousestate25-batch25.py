#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
【勘正 2026-11-25】本补丁把事件源状态读错了（写成 HIDSystemState）。官方是 CombinedSessionState(0)——紧邻 bl CGEventSourceCreate
的是 mov w0,#0x0。已由 batches/srcstate25-batch25.py 改回；证据见 batches/bgclick25-batch25.md §二·事件源状态。
mousestate25 全局合成鼠标族：状态机、事件源、moveTo 事件类型、drag 编舞、幽灵轨迹、同一把输入闸
（批次 25，2026-11-25）——mousestate25-batch25.py

发现方式：B 层全局注入段 `B/mouseDownUp/up-without-down` stable（官方 mouseUp("left") 无对应
mouseDown → false，我方照发）。顺藤摸瓜把 0xbbe74 状态字的 19 处访问点（ClickAtPoint 3 /
MoveTo 1 / ScrollAt 1 / MouseDown 5 / MouseUp 2 / PerformGlobalDrag 7）逐条读完，连带读出
同一批函数里另外五处此前只有片段覆盖的差异。

## 一、状态机（官方 _MergedGlobals.1555：+4 = 状态字 0xbbe74，+0x124 = 点击/令牌 0xbbf98）
  0 空闲；1 mouseDown("left") 已占位尚未投递；2 左键由我方按住；3 复合操作进行中。
  MouseDown@0x1cf54：left → CAS 0→1（失败 false，0x1d32c-0x1d354）→ 取光标位 → left 先
    pip_prepare_synthetic_pointer_down（-1 → 回滚 false，0x1d51c-0x1d538）→ 自建事件源（失败回滚
    false）→ down 事件（OtherMouse 系置 buttonNumber；令牌 ≥1 置 userData(field 42)）→ 投递 →
    ghost 开启则 ghost_cursor_move_to_current_target → left：令牌入 0xbbf98、状态=2 →
    事件建成失败且已占位 → 清零（0x1d470-0x1d488）。
  MouseUp@0x1d684：left → 状态≠2 即 false（0x1d978-0x1d988，**不查 AX 信任**）；非 left →
    AXIsProcessTrustedWithOptions（0x1d9c0-0x1da20）→ 取光标位 → up 事件带 0xbbf98 令牌（≥1）→
    投递 → left：0xbbf98 清零、状态=0（0x1dc20-0x1dc30）。
  ClickAtPoint 0x1a810 / ScrollAt 0x1bb30 / MoveTo 空闲支 0x1b3a4 / PerformGlobalDrag 0x4e5dc：
    CAS 0→3，失败 false；收尾写回 0（ScrollAt 事件源失败 0x1bc0c、MoveTo 事件源失败 0x1b4b0 同）。

## 二、moveTo 的事件类型（MoveTo@0x1ade8）
  状态 2 → LeftMouseDragged(6)@(x,y)（0x1b280 mov w1,#0x6）；状态 0 → CAS 0→3 后：ghost 开启只
  PublishGhostMoveForTarget、不发真实事件（0x1b3b4-0x1b3dc）；关闭则 MouseMoved(5)（0x1b424
  mov w1,#0x5）；状态 1/3 → false。
  我方旧稿恒发 type 6：批次 7 为修「hover 不动」把 type5 改成 type6，真因是共享
  CombinedSessionState 事件源——官方这六个函数每次调用都自建 kCGEventSourceStateHIDSystemState 源
  （CGEventSourceCreate(0)：0x1d3a8 / 0x1dae4 / 0x1a830 / 0x1b270、0x1b414 / 0x1bb50 / 0x4e624）。

## 三、同一把输入闸
  InputWorker::Execute 0x47ab0-0x47ab4（adrp 0xbb000 + 0xc00）、TryRunSynchronousInputSequence
  0x4e48c（+0xc00）、typeTextGlobal 0x21f0c 起的 try_lock——同一地址 0xbbc00。我方拆成
  g_inputPostMutex（全局键盘四面 + TryRun）与 g_inputWorkerGate（Execute）两把，
  「ToPid worker 在途时 drag()/typeTextGlobal()」两侧互不排斥；官方均 false。本批并回一把。

## 四、drag 编舞（PerformGlobalDrag@0x4e59c，533 条）
  moved(5)@from → ghost 轨迹 → 睡 50ms（0x02faf080）→ left 先 pip_prepare（-1 → false）→ 预建
  down/up@from → 投递 down → i=1..10 dragged@from+i/10·Δ，每步后睡 18ms（0x0112a880）→ 走完
  WaitForCursorNear(to)@0x4edec（先睡 30ms，再每 10ms 取光标位，两轴距 to 均 ≤1 或满 100ms 止）
  → up 经 CGEventSetLocation(to) 投递 → flags≠0 才尾随 moved@(to) flags=0 → 走完且 ghostTrail
  → 幽灵到 to。返回 = 10 步是否走完。
  Drag@0x1bdb0：TryRun 0x4e504 在闸内取 ghost_cursor_enabled() 作 ghostTrail（w6），w7=0；
  第 6/7 参 = OptionalGhostTargetPid/WindowId（0x1c318/0x1c328）。DragAsync 闭包 0x4f1b4：w7=1
  （幽灵走 dispatch_async(main)，块 0x4eec4）。我方旧稿两 bool 与 pid/windowId 全部丢弃。
  我方旧稿常量 18.044032ms / 50.000832ms 与官方 18.000000 / 50.000000 不等；尾随 moved 无条件发。

## 五、其它
  scrollAt：官方对滚轮事件不调 CGEventSetLocation（0x1bb90-0x1bba8 直入 Event2 六参）；
    我方旧稿多调一次。事件建成后才发布幽灵移动（0x1bbd8 在 cbz 之内）。
  clickAtPoint：每对点击 left 先 pip_prepare；令牌 ≥1 置 userData；clickState(field 1)=i；
    尾随 moved 仅 flags≠0；幽灵点击发布门 = 首对事件建成（官方 [sp+0x14]，0x1a844-0x1a8e8）。
  pip_prepare_synthetic_pointer_down 返回 int64（-1 / 0 / 令牌），跨 TU 声明同步改（pip 域实现见
    piphs25-batch25.py）。

修改（12 op）：
  MS25-1  状态字/令牌 + 助手（SyntheticPointerLocation / PostSyntheticMouseButtonEvent /
          UpdateGhostDuringDrag / WaitForCursorNear）+ ResolveMouseButton 前向声明
  MS25-2  g_inputWorkerGate 并回 g_inputPostMutex
  MS25-3  ClickAtPoint 核心
  MS25-4  MouseDown
  MS25-5  MouseUp
  MS25-6  MoveTo 后段
  MS25-7  ScrollAt 后段
  MS25-8  PerformGlobalDrag
  MS25-9  Drag 闭包（ghostTrail / ghost 目标参）
  MS25-10 DragAsync 闭包形参名（pipPrepare → ghostAsync）
  MS25-11 pip_prepare_synthetic_pointer_down 声明改 int64_t

用法：
  python3 mousestate25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [MOUSESTATE25-BATCH25-APPLIED]"

HELPERS = r'''// —— [批次25 mousestate25] 全局合成鼠标状态机（官方 _MergedGlobals.1555：+4 = 状态字
// 0xbbe74，+0x124 = 点击/令牌 0xbbf98；MouseDown/MouseUp/ClickAtPoint/MoveTo/ScrollAt/
// PerformGlobalDrag 六函数共 19 处访问）。状态字：0 空闲；1 mouseDown("left") 已占位尚未
// 投递；2 左键由我方按住（moveTo 此时发 LeftMouseDragged、mouseUp("left") 仅此态可发）；
// 3 复合操作进行中（clickAtPoint / drag / scrollAt / moveTo 空闲支先 CAS 0→3，收尾写回 0）。
// [E] B/mouseDownUp/up-without-down：官方 mouseUp("left") 无对应 mouseDown → false，旧稿照发。
extern "C" bool ghost_cursor_enabled(void);
extern "C" bool ghost_cursor_get_position(double *outX, double *outY);
extern "C" void ghost_cursor_move_to_current_target(double x, double y);
extern "C" void ghost_cursor_move_to(double x, double y);
extern "C" void ghost_cursor_move_to_target(double x, double y, int32_t kind, uint32_t j,
                                            bool trusted);
static bool ResolveMouseButton(const std::string &buttonStr, CGEventType &downType,
                               CGEventType &upType, CGEventType &dragType,
                               CGMouseButton &button);
static std::atomic<int32_t> g_syntheticMouseState{0};
static std::atomic<int64_t> g_syntheticMouseClick{0};
// [S] OtherMouse 系（down 25 / up 26 / dragged 27）才显式置 buttonNumber（cmp type-0x19≤2 门）。
static bool IsOtherMouseType(CGEventType t) { return (uint32_t)((int)t - 0x19) <= 2; }
static bool CasSyntheticMouseState(int32_t expected, int32_t desired) {
  return g_syntheticMouseState.compare_exchange_strong(expected, desired,
                                                       std::memory_order_acq_rel,
                                                       std::memory_order_acquire);
}
static void ResetSyntheticMouseState() {
  g_syntheticMouseClick.store(0, std::memory_order_release);  // [S] stlr xzr,[+0x124]
  g_syntheticMouseState.store(0, std::memory_order_release);  // [S] stlr wzr,[+4]
}
// [S] MouseDown 0x1d2dc-0x1d364 / MouseUp 0x1da24-0x1adac：取光标位——ghost_cursor_get_position
// 优先；失败回 CGEventCreate(NULL)→CGEventGetLocation；再失败 {0,0}。
// 旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系），官方无此路径。
static CGPoint SyntheticPointerLocation() {
  double x = 0.0, y = 0.0;
  if (ghost_cursor_get_position(&x, &y)) return CGPointMake(x, y);
  CGEventRef e = CGEventCreate(NULL);
  if (e == nullptr) return CGPointZero;
  const CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}
// [S] 六函数共用的投递原语：OtherMouse 系置 buttonNumber(field 3)，令牌 ≥1 置
// kCGEventSourceUserData(field 42)，CGEventPost(kCGHIDEventTap)。flags 由调用方按需先置。
static bool PostSyntheticMouseButtonEvent(CGEventSourceRef src, CGEventType type, CGPoint pt,
                                          CGMouseButton button, int64_t userData) {
  CGEventRef e = CGEventCreateMouseEvent(src, type, pt, button);
  if (e == nullptr) return false;
  if (IsOtherMouseType(type))
    CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
  if (userData >= 1) CGEventSetIntegerValueField(e, kCGEventSourceUserData, userData);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
// [S] PerformGlobalDrag 0x4e680-0x4e70c / 块 0x4eec4：ghost 开启时，pid≥1 →
// ghost_cursor_move_to_target(x,y,pid,windowId,false)，否则 ghost_cursor_move_to(x,y)。
// ghostAsync（官方 w7=1，DragAsync 闭包）→ dispatch_async(main)；w7=0（同步 Drag）→ 当前线程直调。
static void UpdateGhostDuringDrag(double x, double y, bool ghostAsync, int32_t pid,
                                  uint32_t windowId) {
  void (^update)(void) = ^{
    if (!ghost_cursor_enabled()) return;
    if (pid >= 1)
      ghost_cursor_move_to_target(x, y, pid, windowId, false);
    else
      ghost_cursor_move_to(x, y);
  };
  if (ghostAsync)
    dispatch_async(dispatch_get_main_queue(), update);
  else
    update();
}
// [S] WaitForCursorNear@0x4edec（54 条；int/int/double 三参为内联常量）：先睡 30ms
// （0x01c9c380）→ 死线 = now+100ms（0x05f5e100）→ 循环：过死线即返；CGEventCreate(NULL) 取
// 当前光标位（建成失败睡 10ms 续轮）；|px-x|≤1 且 |py-y|≤1 即返；否则睡 10ms（0x00989680）。
static void WaitForCursorNear(double x, double y) {
  std::this_thread::sleep_for(std::chrono::nanoseconds(30000000));
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(100000000);
  while (std::chrono::steady_clock::now() < deadline) {
    CGEventRef e = CGEventCreate(NULL);
    if (e == nullptr) {
      std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
      if (std::chrono::steady_clock::now() >= deadline) return;
      continue;
    }
    const CGPoint p = CGEventGetLocation(e);
    CFRelease(e);
    if (std::fabs(p.x - x) <= 1.0 && std::fabs(p.y - y) <= 1.0) return;
    std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));
  }
}
'''

CLICK_AT_POINT_CORE = r'''  CGPoint pt = CGPointMake(x, y);
  const int button = ButtonForString(buttonStr);
  const CGEventType downType = button == 0 ? kCGEventLeftMouseDown
                           : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  const CGEventType upType = button == 0 ? kCGEventLeftMouseUp
                         : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  const bool isLeft = buttonStr == "left";
  const int clicks = (int)clicksD;  // [E] 层2a 已含整数校验，截断仅为类型收敛
  // [批次25 mousestate25] [S] 官方 ClickAtPoint@0x1a810-0x1ac3c 核心：CAS 状态 0→3（失败 false，
  // 0x1a824）→ 每次调用自建 HIDSystemState 事件源（失败清状态 false，0x1a830-0x1a8c0）→ 每一对
  // down/up：left 先 pip_prepare_synthetic_pointer_down（-1 → false，0x1a86c-0x1a888）→ 两事件都
  // 建成才继续（0x1a8d4-0x1a92c）→ flags 非零才 SetFlags → OtherMouse 系置 buttonNumber →
  // 令牌 ≥1 置 userData(field 42) → clickState(field 1)=i → 投递 → 尾随：flags 非零才发
  // moved@pt(flags=0)（建成失败整体 false，0x1abb4-0x1abfc）→ 首对事件建成才发布幽灵点击
  //（官方 [sp+0x14]，0x1a844-0x1a8e8）→ 清令牌/状态字。
  // 旧稿用共享 CombinedSessionState 事件源、无状态机、不置令牌、尾随 moved 仅在成功时发。
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);
  bool ok = true;
  bool firstPairCreated = false;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) {
    ResetSyntheticMouseState();
    return Napi::Boolean::New(env, false);
  }
  for (int i = 1; i <= clicks && ok; i++) {
    int64_t token = 0;
    if (isLeft) {
      token = pip_prepare_synthetic_pointer_down(x, y);
      if (token == -1) {
        ok = false;
        break;
      }
    }
    CGEventRef down = CGEventCreateMouseEvent(src, downType, pt, (CGMouseButton)button);
    CGEventRef up = CGEventCreateMouseEvent(src, upType, pt, (CGMouseButton)button);
    if (down == nullptr || up == nullptr) {
      if (down != nullptr) CFRelease(down);
      if (up != nullptr) CFRelease(up);
      ok = false;
      break;
    }
    if (flags != 0) {
      CGEventSetFlags(down, flags);
      CGEventSetFlags(up, flags);
    }
    if (IsOtherMouseType(downType))
      CGEventSetIntegerValueField(down, kCGMouseEventButtonNumber, (int64_t)button);
    if (IsOtherMouseType(upType))
      CGEventSetIntegerValueField(up, kCGMouseEventButtonNumber, (int64_t)button);
    if (token >= 1) {
      CGEventSetIntegerValueField(down, kCGEventSourceUserData, token);
      CGEventSetIntegerValueField(up, kCGEventSourceUserData, token);
    }
    // [S] 批次 7：每对 down/up 置 clickState=i（首对 0x1a9b8-0x1a9d4、循环对 0x1ab24-0x1ab40）。
    CGEventSetIntegerValueField(down, kCGMouseEventClickState, (int64_t)i);
    CGEventSetIntegerValueField(up, kCGMouseEventClickState, (int64_t)i);
    CGEventPost(kCGHIDEventTap, down);
    CGEventPost(kCGHIDEventTap, up);
    CFRelease(down);
    CFRelease(up);
    if (i == 1) firstPairCreated = true;
  }
  if (flags != 0) {  // [S] 0x1abb4 cbz x23：flags 非零才尾随 moved@pt 并置 flags=0
    CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, pt, kCGMouseButtonLeft);
    if (mv == nullptr) {
      ok = false;
    } else {
      CGEventSetFlags(mv, 0);
      CGEventPost(kCGHIDEventTap, mv);
      CFRelease(mv);
    }
  }
  // [S] 0x1ac00-0x1ac14：投递成功位门（首对事件建成）后 PublishGhostClickForTarget
  //（可选目标参 idx 5/6，批次 c2-deep-batch12）。
  if (firstPairCreated)
    PublishGhostClickForTarget(x, y, OptionalGhostTargetPid(info, 5),
                               OptionalGhostTargetWindowId(info, 6));
  CFRelease(src);
  ResetSyntheticMouseState();  // [S] 0x1ac20-0x1ac30
  return Napi::Boolean::New(env, ok);
}
'''

MOUSE_DOWN = r'''Napi::Value MouseDown(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "mouseDown(button) expects a button string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [批次25 axgate25] [E] 未授权态官方 false（[S] 0x1d040-0x1d068：数值校验之后、枚举校验之前）
  std::string b = info[0].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  b = LowerTrim(b);
  CGEventType downType = kCGEventLeftMouseDown, upType = kCGEventLeftMouseUp,
               dragType = kCGEventLeftMouseDragged;
  CGMouseButton btn = kCGMouseButtonLeft;
  // [E] 二段按钮枚举：官方 ("zzz") → TypeError（[S] 0x1d224-0x1d294 同文案逐字）。
  if (!ResolveMouseButton(b, downType, upType, dragType, btn)) {
    Napi::TypeError::New(env, "mouseDown: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const bool isLeft = b == "left";  // [S] 0x1d228-0x1d2d4
  // [批次25 mousestate25] [S] left：CAS 状态 0→1（失败 false，0x1d32c-0x1d354）；其它按钮不占位。
  bool acquired = false;
  if (isLeft) {
    acquired = CasSyntheticMouseState(0, 1);
    if (!acquired) return Napi::Boolean::New(env, false);
  }
  const CGPoint p = SyntheticPointerLocation();
  int64_t click = 0;
  if (isLeft) {
    // [S] 0x1d510-0x1d538：PiP 合成指针握手；-1 → 已占位则回滚状态、不发事件。
    click = pip_prepare_synthetic_pointer_down(p.x, p.y);
    if (click == -1) {
      if (acquired) g_syntheticMouseState.store(0, std::memory_order_release);
      return Napi::Boolean::New(env, false);
    }
  }
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);  // [S] 0x1d3a8
  if (src == nullptr) {
    if (acquired) g_syntheticMouseState.store(0, std::memory_order_release);  // [S] 0x1d4ec-0x1d4f8
    return Napi::Boolean::New(env, false);
  }
  const bool ok = PostSyntheticMouseButtonEvent(src, downType, p, btn, click);
  if (ok) {
    // [S] 0x1d424-0x1d434：ghost 开启 → ghost_cursor_move_to_current_target。
    if (ghost_cursor_enabled()) ghost_cursor_move_to_current_target(p.x, p.y);
    // [S] 0x1d438-0x1d462：left → 令牌入 0xbbf98、状态=2。
    if (isLeft) {
      g_syntheticMouseClick.store(click, std::memory_order_release);
      g_syntheticMouseState.store(2, std::memory_order_release);
    }
  }
  CFRelease(src);
  // [S] 0x1d46c-0x1d488：事件建成失败且已占位 → 清令牌/状态字。
  if (!ok && acquired) ResetSyntheticMouseState();
  return Napi::Boolean::New(env, ok);
}
'''

MOUSE_UP = r'''Napi::Value MouseUp(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "mouseUp(button) expects a button string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string b = info[0].As<Napi::String>().Utf8Value();
  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton
  // ——[E] clickAtPoint(…,"LEFT") / drag(…,"LEFT") 官方 true，我方修前 TypeError。
  b = LowerTrim(b);
  CGEventType downType = kCGEventLeftMouseDown, upType = kCGEventLeftMouseUp,
               dragType = kCGEventLeftMouseDragged;
  CGMouseButton btn = kCGMouseButtonLeft;
  // [E] 二段按钮枚举：官方 ("zzz") → TypeError（[S] 0x1d8c8-0x1d940 同文案逐字）。
  if (!ResolveMouseButton(b, downType, upType, dragType, btn)) {
    Napi::TypeError::New(env, "mouseUp: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const bool isLeft = b == "left";
  // [批次25 mousestate25] [S] 官方 MouseUp 两支互斥：left → 状态字须为 2，否则 false
  //（0x1d978-0x1d988，**不查 AX 信任**——左键只可能经已过信任门的 mouseDown 进入状态 2）；
  // 非 left → AXIsProcessTrustedWithOptions（0x1d9c0-0x1da20），不查状态字。
  // [E] B/mouseDownUp/up-without-down：无对应 mouseDown 的 mouseUp("left") 官方 false，旧稿照发。
  if (isLeft) {
    if (g_syntheticMouseState.load(std::memory_order_acquire) != 2)
      return Napi::Boolean::New(env, false);
  } else if (!AxTrustedNoPrompt()) {
    return Napi::Boolean::New(env, false);
  }
  const CGPoint p = SyntheticPointerLocation();
  // [S] 0x1dbc8-0x1dbd4：left 取 0xbbf98 令牌随事件带走；其它按钮 0。
  const int64_t click = isLeft ? g_syntheticMouseClick.load(std::memory_order_acquire) : 0;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);  // [S] 0x1dae4
  if (src == nullptr) return Napi::Boolean::New(env, false);  // [S] 0x1db9c（状态不变）
  const bool ok = PostSyntheticMouseButtonEvent(src, upType, p, btn, click);
  if (ok) {
    if (ghost_cursor_enabled()) ghost_cursor_move_to_current_target(p.x, p.y);  // [S] 0x1db64-0x1db74
    // [S] 0x1dc20-0x1dc30：left → 0xbbf98 清零、状态=0。
    if (isLeft) ResetSyntheticMouseState();
  }
  CFRelease(src);
  return Napi::Boolean::New(env, ok);  // [S] 0x1dc34-0x1dc48：返回「事件建成」；建成失败状态不变
}
'''

MOVE_TO_TAIL = r'''  // [批次25 mousestate25] [S] 官方 MoveTo@0x1ade8 后段（0x1b248-0x1b474）按状态字分三支：
  //   状态 2（左键由 mouseDown("left") 按住）→ 发 LeftMouseDragged(6)@(x,y)，令牌 ≥1 置 userData
  //     （0x1b260-0x1b2e0），状态不变；
  //   状态 0 → CAS 0→3（失败 false）→ 幽灵光标开启：只 PublishGhostMoveForTarget、不发真实事件、
  //     清状态返 true（0x1b3b4-0x1b3dc）；关闭：自建 HIDSystemState 源发 MouseMoved(5)@(x,y)，
  //     清状态返「事件建成」（0x1b414-0x1b470）；
  //   状态 1/3（按下占位中 / 复合操作进行中）→ false（0x1b3e4）。
  // [E] 旧稿恒发 LeftMouseDragged(6)——批次 7 为修「hover 不动」把 type5 改成 type6，真因是共享
  // CombinedSessionState 事件源；官方空闲支是 type5 + 每次自建 HIDSystemState 源。
  // [S] 0x1b1c8/0x1b1d8（批次 c2-deep-batch12）：可选目标参 idx 2/3 解析，投递后
  // PublishGhostMoveForTarget 发布。
  const int32_t gKind = OptionalGhostTargetPid(info, 2);
  const uint32_t gJ = OptionalGhostTargetWindowId(info, 3);
  const int32_t state = g_syntheticMouseState.load(std::memory_order_acquire);
  if (state == 2) {
    const int64_t click = g_syntheticMouseClick.load(std::memory_order_acquire);
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src == nullptr) return Napi::Boolean::New(env, false);  // [S] 0x1b404（状态不变）
    const bool dragged = PostSyntheticMouseButtonEvent(src, kCGEventLeftMouseDragged,
                                                       CGPointMake(x, y), kCGMouseButtonLeft, click);
    CFRelease(src);
    if (dragged) PublishGhostMoveForTarget(x, y, gKind, gJ);  // [S] 0x1b2d8
    return Napi::Boolean::New(env, dragged);
  }
  if (state != 0) return Napi::Boolean::New(env, false);  // [S] 0x1b3e4
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);  // [S] 0x1b3a4-0x1b3f4
  if (ghost_cursor_enabled()) {
    PublishGhostMoveForTarget(x, y, gKind, gJ);
    g_syntheticMouseState.store(0, std::memory_order_release);
    return Napi::Boolean::New(env, true);
  }
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) {
    g_syntheticMouseState.store(0, std::memory_order_release);  // [S] 0x1b4b0
    return Napi::Boolean::New(env, false);
  }
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                          kCGMouseButtonLeft);  // [S] 0x1b424 mov w1,#0x5
  const bool ok = mv != nullptr;
  if (mv != nullptr) {
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
  }
  CFRelease(src);
  g_syntheticMouseState.store(0, std::memory_order_release);
  return Napi::Boolean::New(env, ok);
}
'''

SCROLL_AT_TAIL = r'''  // [批次25 mousestate25] [S] 官方 ScrollAt@0x1bb30-0x1bc08：CAS 状态 0→3（失败 false，0x1bb44）
  // → 自建 HIDSystemState 事件源（失败清状态 false，0x1bc0c）→ mouseMoved(5)@(x,y)（建成失败软跳过，
  // 0x1bb78）→ CGEventCreateScrollWheelEvent2(src, Pixel, 2, v, h, 0) 投递（建成后才发布幽灵移动，
  // 0x1bbd8 在 cbz 之内）→ 清状态，返回「滚轮事件建成」。
  // [E] 旧稿对滚轮事件多调一次 CGEventSetLocation（官方本函数无此调用，0x1bb90-0x1bba8 直入
  // Event2 六参；落点完全由前置 move 承载），且无状态机、用共享事件源。
  if (!CasSyntheticMouseState(0, 3)) return Napi::Boolean::New(env, false);
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) {
    g_syntheticMouseState.store(0, std::memory_order_release);
    return Napi::Boolean::New(env, false);
  }
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                          kCGMouseButtonLeft);
  if (mv != nullptr) {
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
  }
  // [S] 2026-11-21 批次 6 ②：官方 scroll 面（0x1bba8）用非 variadic
  // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)（六参；wheel3 恒 0）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0);
  if (e != nullptr) {
    CGEventPost(kCGHIDEventTap, e);
    CFRelease(e);
    // [S] 0x1b99c/0x1b9ac+0x1bbd8（批次 c2-deep-batch12）：可选目标参 idx 4/5，
    // 滚轮投递后 PublishGhostMoveForTarget 发布。
    PublishGhostMoveForTarget(x, y, OptionalGhostTargetPid(info, 4),
                              OptionalGhostTargetWindowId(info, 5));
  }
  CFRelease(src);
  g_syntheticMouseState.store(0, std::memory_order_release);
  return Napi::Boolean::New(env, e != nullptr);
}
'''

PERFORM_GLOBAL_DRAG = r'''// [批次25 mousestate25] [S] 官方 PerformGlobalDrag@0x4e59c（533 条）逐段还原：
//   CAS 状态 0→3（任意按钮；失败即 false，0x4e5e4-0x4e5ec）→ 自建 HIDSystemState 事件源（失败清
//   状态 false，0x4e628→0x4edb0）→ moved(5)@from 投递（建成失败：睡 50ms 后收场 false，0x4e6d0）
//   → ghostTrail 时幽灵移动（x7=1 走 dispatch_async(main)，否则 ghost 开启时直调，0x4e680-0x4e70c）
//   → 睡 50ms（0x02faf080）→ left 先 pip_prepare_synthetic_pointer_down(from)（-1 → false，
//   0x4ead4-0x4eaec）→ 预建 down@from/up@from（任一失败 → false，0x4e7a4-0x4e7ac）→ flags 非零才
//   SetFlags → OtherMouse 系置 buttonNumber → 令牌 ≥1 置 userData(field 42) → 投递 down → i=1..10：
//   dragged@from+i/10·Δ，每步后睡 18ms（0x0112a880），ghostTrail 同步幽灵 → 10 步走完
//   WaitForCursorNear(to)（0x4ebe4）→ up 事件 CGEventSetLocation(to) 后投递（中途建成失败则 up 落
//   在最后成功点且整体 false）→ flags 非零时尾随 moved@(to) flags=0（建成失败 false）→ 走完且
//   ghostTrail 时幽灵移动到 to → 清令牌/状态字（0x4edb0-0x4edb8）。返回 = 10 步是否走完。
//   调用方：Drag@0x1bdb0 经 TryRunSynchronousInputSequence@0x4e460（w6=闸内取 ghost_cursor_enabled()，
//   w7=0）；DragAsync 闭包 0x4f1b4（w7=1）。pid/windowId = 第 6/7 参幽灵目标。
// [E] 旧稿每步 18.044032ms、首睡 50.000832ms（官方 18.000000 / 50.000000），尾随 moved 无条件发
// （官方仅 flags≠0），无 WaitForCursorNear、无状态机、不置令牌、ghost 轨迹与幽灵目标参全部丢弃。
static bool __attribute__((used)) PerformGlobalDrag(
    double fromX, double fromY, double toX, double toY,
    const std::string &buttonStr, CGEventType downType, CGEventType upType,
    CGEventType dragType, CGMouseButton button, uint64_t flags,
    bool ghostTrail, bool ghostAsync, int32_t pid, uint32_t windowId) {
  if (!CasSyntheticMouseState(0, 3)) return false;
  bool ok = false;
  int64_t click = 0;
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) {
    ResetSyntheticMouseState();
    return false;
  }
  const CGPoint from = CGPointMake(fromX, fromY);
  const CGPoint to = CGPointMake(toX, toY);
  // 尾随 moved(5)：flags=0、button=0（0x4ec40-0x4ec50）。
  const auto postTrailingMove = [&](CGPoint p) -> bool {
    CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, p, kCGMouseButtonLeft);
    if (mv == nullptr) return false;
    CGEventSetFlags(mv, 0);
    CGEventPost(kCGHIDEventTap, mv);
    CFRelease(mv);
    return true;
  };
  bool finished = false;  // 10 步是否走完（官方 w23）
  bool last = false;      // 是否已到过 from 或某个插值点（官方 d12/d13 的有效位）
  CGPoint lastPoint = from;
  CGEventRef moved = CGEventCreateMouseEvent(src, kCGEventMouseMoved, from, button);
  if (moved == nullptr) {
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000000));  // [S] 0x4e6d0
  } else {
    CGEventPost(kCGHIDEventTap, moved);
    CFRelease(moved);
    last = true;
    if (ghostTrail) UpdateGhostDuringDrag(fromX, fromY, ghostAsync, pid, windowId);
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000000));  // [S] 0x4e710
    bool aborted = false;
    if (buttonStr == "left") {  // [S] 0x4e71c-0x4e768
      click = pip_prepare_synthetic_pointer_down(fromX, fromY);
      if (click == -1) aborted = true;  // [S] 0x4eae4-0x4eaec
    }
    if (!aborted) {
      CGEventRef down = CGEventCreateMouseEvent(src, downType, from, button);
      CGEventRef up = CGEventCreateMouseEvent(src, upType, from, button);
      if (down == nullptr || up == nullptr) {
        if (down != nullptr) CFRelease(down);
        if (up != nullptr) CFRelease(up);
      } else {
        if (flags != 0) {
          CGEventSetFlags(down, (CGEventFlags)flags);
          CGEventSetFlags(up, (CGEventFlags)flags);
        }
        if (IsOtherMouseType(downType))
          CGEventSetIntegerValueField(down, kCGMouseEventButtonNumber, (int64_t)button);
        if (IsOtherMouseType(upType))
          CGEventSetIntegerValueField(up, kCGMouseEventButtonNumber, (int64_t)button);
        if (click >= 1) {
          CGEventSetIntegerValueField(down, kCGEventSourceUserData, click);
          CGEventSetIntegerValueField(up, kCGEventSourceUserData, click);
        }
        CGEventPost(kCGHIDEventTap, down);
        CFRelease(down);
        const double dx = toX - fromX;
        const double dy = toY - fromY;
        finished = true;
        for (int i = 1; i <= 10; i++) {
          const double t = (double)i / 10.0;
          const CGPoint p = CGPointMake((CGFloat)(fromX + dx * t), (CGFloat)(fromY + dy * t));
          CGEventRef drag = CGEventCreateMouseEvent(src, dragType, p, button);
          if (drag == nullptr) {
            finished = false;
            break;
          }
          if (flags != 0) CGEventSetFlags(drag, (CGEventFlags)flags);
          if (IsOtherMouseType(dragType))
            CGEventSetIntegerValueField(drag, kCGMouseEventButtonNumber, (int64_t)button);
          if (click >= 1) CGEventSetIntegerValueField(drag, kCGEventSourceUserData, click);
          CGEventPost(kCGHIDEventTap, drag);
          CFRelease(drag);
          lastPoint = p;
          if (ghostTrail) UpdateGhostDuringDrag(p.x, p.y, ghostAsync, pid, windowId);
          std::this_thread::sleep_for(std::chrono::nanoseconds(18000000));  // [S] 0x4e96c
        }
        if (finished) {
          WaitForCursorNear(toX, toY);  // [S] 0x4ebe4
          lastPoint = to;
        }
        // [S] 0x4ebf4-0x4ec10：up 事件改址到最后成功点（走完即 to）后投递。
        CGEventSetLocation(up, lastPoint);
        CGEventPost(kCGHIDEventTap, up);
        CFRelease(up);
      }
    }
  }
  // [S] 0x4ec14-0x4ecbc：flags 非零 → 尾随 moved@（走完取 to，否则取最后成功点）flags=0；
  // 官方此支在未走完时同样收场 false（0x4ecb8 tbz w23）。
  if (flags != 0) postTrailingMove(finished ? to : lastPoint);
  ok = finished;
  if (finished && ghostTrail) UpdateGhostDuringDrag(toX, toY, ghostAsync, pid, windowId);  // [S] 0x4ec6c-0x4ecfc
  CFRelease(src);
  ResetSyntheticMouseState();  // [S] 0x4edb0-0x4edb8
  return ok;
}
'''


def replace_function(src, start_anchor, new_text):
    """把 start_anchor 起至其后首个行首 '}' 的整段（含）替换为 new_text。"""
    i = src.index(start_anchor)
    j = src.index("\n}\n", i) + len("\n}\n")
    return src[:i] + new_text + src[j:]


def replace_tail(src, start_anchor, new_tail):
    """同 replace_function，但 new_tail 自带结尾 '\\n}\\n'。"""
    i = src.index(start_anchor)
    j = src.index("\n}\n", i) + len("\n}\n")
    return src[:i] + new_tail + src[j:]


ANCHORS = [
    ("MS25-1", "static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0,\n"),
    ("MS25-2", "std::mutex g_inputWorkerGate;\n"),
    ("MS25-3", "  CGPoint pt = CGPointMake(x, y);\n  int button = ButtonForString(buttonStr);\n  CGEventType down = button == 0 ? kCGEventLeftMouseDown\n"),
    ("MS25-4", "Napi::Value MouseDown(const Napi::CallbackInfo &info) {\n"),
    ("MS25-5", "Napi::Value MouseUp(const Napi::CallbackInfo &info) {\n"),
    ("MS25-6", "  // [S] 2026-11-21 批次 7：官方 moveTo 事件类型=kCGEventLeftMouseDragged(6)\n"),
    ("MS25-7", "  // [S] 2026-11-21 批次 7：官方 scrollAt 在滚轮前先 post mouseMoved(5)@(x,y)\n"),
    ("MS25-8", "// [S] 批次14 输入拆分：官方 PerformGlobalDrag(double, double, double, double,\n"),
]

DRAG_OLD = '''  const bool ok = TryRunSynchronousInputSequence(
      [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags]() -> bool {
        return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType,
                                 button, flags, /*ghostTrail=*/false,
                                 /*pipPrepare=*/false, /*pid=*/0, /*windowId=*/0);
      });
'''
DRAG_NEW = '''  // [批次25 mousestate25] [S] 0x1c318/0x1c328：第 6/7 参 = 幽灵目标 pid/windowId（随闭包捕获，
  // TryRun 0x4e50c-0x4e518 载出）；0x4e504 在闸内取 ghost_cursor_enabled() 作 ghostTrail（w6），
  // w7=0 = 幽灵同步形态。旧稿两 bool 与 pid/windowId 恒 false/0/0。
  const int32_t ghostPid = OptionalGhostTargetPid(info, 6);
  const uint32_t ghostWindowId = OptionalGhostTargetWindowId(info, 7);
  const bool ok = TryRunSynchronousInputSequence(
      [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags, ghostPid, ghostWindowId]() -> bool {
        return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags,
                                 ghost_cursor_enabled(), /*ghostAsync=*/false, ghostPid, ghostWindowId);
      });
'''
DRAG_COMMENT_OLD = '''  // _ghost_cursor_enabled、w7=0）。ghost 开关=ghost 域所有物（不跨域补写，
  // 恒 false 承载——官方门在 ghost 关闭时同跳过）；行为面=[E] 批次7 矩阵锁定
'''
DRAG_COMMENT_NEW = '''  // _ghost_cursor_enabled、w7=0）。行为面=[E] 批次7 矩阵锁定
'''
GATE_NEW = '''// [批次25 mousestate25] [S] 官方 InputWorker::Execute（0x47ab0-0x47ab4 → 0xbbc00）与
// TryRunSynchronousInputSequence（0x4e48c → 0xbbc00）/ typeTextGlobal（0x21f0c 起）/ pressKeyGlobal /
// keyDownGlobal / keyUpGlobal 的 try_lock 是**同一把** mutex（_MergedGlobals+184）。旧稿拆成
// g_inputPostMutex 与 g_inputWorkerGate 两把——「ToPid worker 在途时 drag()/全局键盘函数」两侧
// 互不排斥；官方均 false。本批并回一把（引用别名，Execute 调用点不动）。
static std::mutex &g_inputWorkerGate = g_inputPostMutex;
'''
PIP_DECL_OLD = """        'extern "C" bool pip_prepare_synthetic_pointer_down(double x, double y);\\n'\n"""
PIP_DECL_NEW = """        'extern "C" int64_t pip_prepare_synthetic_pointer_down(double x, double y);\\n'\n"""
ASYNC_OLD = "ghostEnabled, /*pipPrepare=*/true,\n"
ASYNC_NEW = "ghostEnabled, /*ghostAsync=*/true,  // [批次25 mousestate25] 官方 w7=1：幽灵走 dispatch_async(main)\n"

SIMPLE = [
    ("MS25-9 Drag 闭包", DRAG_OLD, DRAG_NEW),
    ("MS25-9b Drag 旧注释", DRAG_COMMENT_OLD, DRAG_COMMENT_NEW),
    ("MS25-10 DragAsync 形参名", ASYNC_OLD, ASYNC_NEW),
    ("MS25-11 pip_prepare 声明 int64", PIP_DECL_OLD, PIP_DECL_NEW),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: mousestate25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[mousestate25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, a in ANCHORS:
        if src.count(a) != 1:
            bad.append(f"{name}: 锚命中 {src.count(a)} 次（需 1）")
    for name, old, _ in SIMPLE:
        if src.count(old) != 1:
            bad.append(f"{name}: 锚命中 {src.count(old)} 次（需 1）")
    if bad:
        print("[mousestate25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[mousestate25-batch25] --check 通过（全部锚唯一命中，未写入）")
        return 0
    out = src
    # MS25-1：助手块插在 PostMouseEvent 之前
    a1 = ANCHORS[0][1]
    out = out.replace(a1, HELPERS + a1)
    print("[mousestate25-batch25] 应用 MS25-1 状态字/助手")
    # MS25-2
    out = out.replace(ANCHORS[1][1], GATE_NEW)
    print("[mousestate25-batch25] 应用 MS25-2 输入闸并回一把")
    # MS25-3 ClickAtPoint 核心（尾部替换）
    out = replace_tail(out, ANCHORS[2][1], CLICK_AT_POINT_CORE)
    print("[mousestate25-batch25] 应用 MS25-3 ClickAtPoint 核心")
    # MS25-4 / MS25-5
    out = replace_function(out, ANCHORS[3][1], MOUSE_DOWN)
    print("[mousestate25-batch25] 应用 MS25-4 MouseDown")
    out = replace_function(out, ANCHORS[4][1], MOUSE_UP)
    print("[mousestate25-batch25] 应用 MS25-5 MouseUp")
    # MS25-6 / MS25-7
    out = replace_tail(out, ANCHORS[5][1], MOVE_TO_TAIL)
    print("[mousestate25-batch25] 应用 MS25-6 MoveTo 后段")
    out = replace_tail(out, ANCHORS[6][1], SCROLL_AT_TAIL)
    print("[mousestate25-batch25] 应用 MS25-7 ScrollAt 后段")
    # MS25-8 PerformGlobalDrag（注释头起至函数尾）
    out = replace_function(out, ANCHORS[7][1], PERFORM_GLOBAL_DRAG)
    print("[mousestate25-batch25] 应用 MS25-8 PerformGlobalDrag")
    for name, old, new in SIMPLE:
        out = out.replace(old, new)
        print(f"[mousestate25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[mousestate25-batch25] 应用完成：12 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
