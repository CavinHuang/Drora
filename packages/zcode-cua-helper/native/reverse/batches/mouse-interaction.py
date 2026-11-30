#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""鼠标交互 E2E 双注入批次补丁（2026-11-21，批次 7）。

域名：mouse-interaction（鼠标交互 E2E——同目标同初态双注入读回比对）。
官方=3.18.2 发行物 ax_native.node（sha256 a468e3b1…）；自建=生成器 14876 行工作树基线。
受控目标=/tmp/cua-e2e-target/CUA-E2E-Target.app（open -n；bundle com.cua.e2etarget），
harness=/tmp/cua-e2e-target/mouse-e2e.mjs（重置→预置→注入→读回→归一化比对）。

范围（证据=官方 .node 反汇编 /tmp/cua-kb/official-full.asm + 受控 E2E）：
  P1  PostMouseEvent 扩展：OtherMouse 系置 kCGMouseEventButtonNumber(field3)（clickAtPoint
      0x1a94c-0x1a98c / drag 0x4e7d0/0x4e8ac 同形）；clickState≥1 置
      kCGMouseEventClickState(field1)。
  P2  clickAtPoint：每对 down/up clickState=i（i=1..clicks；0x1a9b8-0x1a9d4/0x1ab24-0x1ab40）
      ——doubleClick 选词的 AppKit clickCount 语义；flags≠0 时尾随 SetFlags(0) 的
      mouseMoved@pt（0x1abb4-0x1abf8，创建失败整体 false）。
  P3  moveTo：事件类型 kCGEventLeftMouseDragged(6)（0x1b280 mov w1,#0x6）——
      CGEventPost type5 不移动系统光标、type6 移动（hover 态可观测差异）。
  P4  scrollAt：滚轮前先 post mouseMoved(5)@(x,y)（0x1bb5c-0x1bb8c，创建失败软跳过）；
      滚轮事件本身无 CGEventSetLocation（落点语义由前置 move 承载——旧注释勘误）。
  P5  scrollToPid：先 PostToPid mouseMoved(5)@(x,y)（0x1eb88-0x1ebac，软失败）再投滚轮。
  P6  drag 全局：PerformGlobalDrag@0x4e5d0 编舞复刻——moved(5)@from → sleep 50.000832ms
      （0x2faf080ns 0x4e640）→ down@from → i=1..10 dragged@from+(to-from)*i/10（fmadd 插值
      0x4e98c-0x4e99c，每步后 sleep 18.044032ms=0x112a880ns）→ up@to → 尾随 moved(5)@to
      （SetFlags(0) 语义 0x4ec30-0x4ec5c）。
  P7  dragToPid：同编舞改 PostToPid（0x1f41c-0x1f898：type5 前置 move、field3-Other、
      10 步插值、事件间 sleep）。
  P8-P13  窗口 sync 族 6 函数（clickToWindow/moveToWindow/scrollToWindow/dragToWindow/
      mouseDownToWindow/mouseUpToWindow）→ LegacyBackgroundInputRejected 恒 false 零投递
      （0x53518-0x53544 无条件尾跳；批次 3 "[I] CGEventPostToPid 真投递分支"证伪退役）。
  P14-P18 窗口 async 族 5 函数 → QueueBackgroundInput(op3-8) 无 begin 会话 → promise false
      零投递（失败 reason 池 0x55ba8-0x565e4；Detailed 变体 invalid_target/definitely_unsent
      先例 + NP 探针双侧 false；受控 E2E 验证）。

证据链全文见 batches/mouse-interaction.md（含 E2E 对照记录表）。
本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换/插入 → 写回。
assert 失败非零退出并打印锚名。
"""
import sys
from pathlib import Path

GENERATOR = Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"

PATCHES = [
    # ============================================================
    # P1 PostMouseEvent 扩展（field3-Other + clickState）
    # ============================================================
    (
        "P1-postmouseevent-fields",
        """static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0) {
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);  // [S] 官方导入 CGEventSetFlags（修饰 flags 注入路径）
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}""",
        """static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0,
                           int clickState = 0) {
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);  // [S] 官方导入 CGEventSetFlags（修饰 flags 注入路径）
  // [S] 2026-11-21 批次 7（鼠标 E2E）：OtherMouse 系（type 25/26/27）官方显式置
  // kCGMouseEventButtonNumber(field3)=button（clickAtPoint 0x1a94c-0x1a98c 双事件；
  // PerformGlobalDrag 0x4e7d0/0x4e8ac、dragToPid 0x1f4dc 族同形——cmp type-0x19≤2 门）。
  if (type == kCGEventOtherMouseDown || type == kCGEventOtherMouseUp ||
      type == kCGEventOtherMouseDragged)
    CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
  // [S] 批次 7：clickState≥1 时置 kCGMouseEventClickState(field1)——官方 clickAtPoint
  // 每对 down/up 置 i=1..clicks（0x1a9b8-0x1a9d4 首对、0x1ab24-0x1ab40 循环对）；
  // drag 族官方不置（无 field1 调用点）。受控 E2E：无此字段 AppKit clickCount=0、
  // doubleClick 不选词；置后 clickCount=1,2 选词命中（batches/mouse-interaction.md #3）。
  if (clickState >= 1) CGEventSetIntegerValueField(e, kCGMouseEventClickState, (int64_t)clickState);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}""",
    ),
    # ============================================================
    # P2 clickAtPoint：clickState 逐对 + 尾随修饰复位 move
    # ============================================================
    (
        "P2-clickatpoint-clickstate",
        """  int clicks = (int)clicksD;  // [E] 层2a 已含整数校验，截断仅为类型收敛
  bool ok = true;
  for (int i = 0; i < clicks && ok; i++) {
    ok = PostMouseEvent(down, pt, button, flags);
    if (ok) ok = PostMouseEvent(up, pt, button, flags);
  }
  return Napi::Boolean::New(env, ok);
}""",
        """  int clicks = (int)clicksD;  // [E] 层2a 已含整数校验，截断仅为类型收敛
  bool ok = true;
  // [S] 2026-11-21 批次 7：每对 down/up 置 clickState=i（i=1..clicks，官方
  // 0x1a9b8-0x1a9d4 首对 w2=#0x1、0x1ab24-0x1ab40 循环对 w2=x24=2..clicks）。
  for (int i = 1; i <= clicks && ok; i++) {
    ok = PostMouseEvent(down, pt, button, flags, i);
    if (ok) ok = PostMouseEvent(up, pt, button, flags, i);
  }
  // [S] 批次 7：flags≠0 时官方在点击对全部投递后尾随 mouseMoved@pt 并置 flags=0
  //（0x1abb4-0x1abf8：CreateMouseEvent(5,pt,0)+SetFlags(0)+post；创建失败整体 false）
  //——修饰点击后系统修饰态复位。受控 E2E shift-click：官方日志多一行 moved mods=0。
  if (ok && flags != 0) ok = PostMouseEvent(kCGEventMouseMoved, pt, 0);
  return Napi::Boolean::New(env, ok);
}""",
    ),
    # ============================================================
    # P3 moveTo：type 6（leftMouseDragged）承载系统光标移动
    # ============================================================
    (
        "P3-moveto-type6",
        """  return Napi::Boolean::New(env, PostMouseEvent(kCGEventMouseMoved, CGPointMake(x, y), 0));
}""",
        """  // [S] 2026-11-21 批次 7：官方 moveTo 事件类型=kCGEventLeftMouseDragged(6)
  //（0x1b280 mov w1,#0x6；非 type5）——CGEventPost 的 type5 mouseMoved 不更新系统
  // 光标位置、type6 更新（合成移动的经典差异）。受控 E2E hover 垫：官方 enter=1、
  // 旧自建 type5 光标不动 hover=0（batches/mouse-interaction.md #14）。
  // 官方另在 events≥1 时置 field 0x2a（0x1b29c-0x1b2b0，来源 pip/合成指针序号 [I]）
  // 与 PublishGhostMoveForTarget（0x1b2e0，ghost 域）——不跨域补写，登记。
  return Napi::Boolean::New(env, PostMouseEvent(kCGEventLeftMouseDragged, CGPointMake(x, y), 0));
}""",
    ),
    # ============================================================
    # P4 scrollAt：滚轮前置 mouseMoved
    # ============================================================
    (
        "P4-scrollat-leading-move",
        """  // [S] 2026-11-21 批次 6 ②：官方 scroll 面（0x1bba8）用非 variadic
  // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)
  // （六参；SDK 声明 API_AVAILABLE(macos(10.13))；wheel3 恒 0）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(),
      kCGScrollEventUnitPixel, 2, v, h, 0);""",
        """  // [S] 2026-11-21 批次 7：官方 scrollAt 在滚轮前先 post mouseMoved(5)@(x,y)
  //（0x1bb5c-0x1bb8c：CreateMouseEvent(5,pt,0)+CGEventPost；创建失败 cbz 软跳过 0x1bb78
  // ——仅省略该事件，滚轮照发，ret 仍 true）。滚轮事件本身无 CGEventSetLocation
  //（0x1bb90-0x1bba8 直入 Event2 六参）——落点语义完全由前置 move 承载，
  // 批次 6 注释「[I] 滚动事件带目标坐标」就此勘误。
  PostMouseEvent(kCGEventMouseMoved, CGPointMake(x, y), 0);
  // [S] 2026-11-21 批次 6 ②：官方 scroll 面（0x1bba8）用非 variadic
  // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)
  // （六参；SDK 声明 API_AVAILABLE(macos(10.13))；wheel3 恒 0）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(),
      kCGScrollEventUnitPixel, 2, v, h, 0);""",
    ),
    # ============================================================
    # P5 scrollToPid：PostToPid 前置 mouseMoved
    # ============================================================
    (
        "P5-scrolltopid-leading-move",
        """  // [S] 官方 scrollToPid 面（0x1ebd0）同六参 Event2 形态（PostToPid+ghost move）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);""",
        """  // [S] 2026-11-21 批次 7：官方 scrollToPid 先 PostToPid mouseMoved(5)@(x,y)
  //（0x1eb88-0x1ebac：CreateMouseEvent(5,pt,0)+CGEventPostToPid；创建失败 cbz 软跳过
  // 0x1eba0——省略 move、滚轮照发）——pid 定向滚动的落点定位由此承载。受控 E2E：
  // 旧实现无前置 move 时滚轮事件无定位、不落于 scroll 视图（bar 不动），
  // 官方/补丁后落于视图（batches/mouse-interaction.md #10）。
  {
    CGEventRef mv = CGEventCreateMouseEvent(CuaEventSource(), kCGEventMouseMoved,
                                            CGPointMake(sx, sy), (CGMouseButton)0);
    if (mv != nullptr) {
      CGEventPostToPid((pid_t)spid, mv);
      CFRelease(mv);
    }
  }
  // [S] 官方 scrollToPid 面（0x1ebd0）同六参 Event2 形态（PostToPid+ghost move）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);""",
    ),
    # ============================================================
    # P6 drag 全局：10 步插值编舞
    # ============================================================
    (
        "P6-drag-interpolation",
        """  int button = ButtonForString(buttonStr);
  // [I] 右键拖拽修正：旧实现 button==1 误走 kCGEventOtherMouseDown——按三路映射
  // （0→Left/1→Right/2→Other），与 clickAtPoint/mouseDown 族一致。
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  CGPoint from = CGPointMake(fx, fy);
  CGPoint to = CGPointMake(tx, ty);
  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);  // [I] 真拖拽序列 move→down→move→up
  if (ok) ok = PostMouseEvent(down, from, button, flags);
  if (ok) ok = PostMouseEvent(kCGEventMouseMoved, to, 0);
  if (ok) ok = PostMouseEvent(up, to, button, flags);
  return ResolveBool(info, ok);
}""",
        """  int button = ButtonForString(buttonStr);
  // [I] 右键拖拽修正：旧实现 button==1 误走 kCGEventOtherMouseDown——按三路映射
  // （0→Left/1→Right/2→Other），与 clickAtPoint/mouseDown 族一致。
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  // [S] 2026-11-21 批次 7：中间事件用 dragged 型（PerformGlobalDrag x26=
  // ResolveMouseButton 第三输出，0x4e9b4 w1=x26）。
  CGEventType dragType = button == 0 ? kCGEventLeftMouseDragged
                       : button == 1 ? kCGEventRightMouseDragged : kCGEventOtherMouseDragged;
  CGPoint from = CGPointMake(fx, fy);
  CGPoint to = CGPointMake(tx, ty);
  // [S] 批次 7：官方 PerformGlobalDrag@0x4e5d0 编舞逐指令复刻——
  //   moved(5)@from（0x4e648 w1=#0x5）→ sleep 50.000832ms（0x2faf080ns，0x4e640/0x4e710）
  //   → down@from（flags≠0 门/field3-Other/field0x2a-pip；无 clickState）
  //   → i=1..10 dragged@from+(to-from)*i/10（ucvtf+fdiv 10.0+fmadd 0x4e98c-0x4e99c；
  //     每步投递后 sleep 18.044032ms=0x112a880ns，0x4ea84/0x4ed48）
  //   → up@to（官方按 from 创建 held-up 后 CGEventSetLocation(to) 重定位 0x4ebfc——
  //     与重创 to 坐标 up 等价）→ 尾随 moved(5)@to（SetFlags(0) 语义 0x4ec30-0x4ec5c）。
  //   官方另有 ghost 轨迹 dispatch_async（0x4e688/0x4e8f8 族）与 pip_prepare 前置
  //  （左键，0x4ead4）——ghost/pip 域所有物不跨域补写，登记（md 限制③）。
  //   官方尾部光标落点等待（容差 1pt/上限 100ms，0x4edec-0x4eea0）不改返回值，不复刻。
  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);
  if (ok) {
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));
    ok = PostMouseEvent(down, from, button, flags);
    for (int i = 1; i <= 10 && ok; i++) {
      double t = (double)i / 10.0;
      ok = PostMouseEvent(dragType,
          CGPointMake((CGFloat)(from.x + (to.x - from.x) * t),
                      (CGFloat)(from.y + (to.y - from.y) * t)),
          button, flags);
      std::this_thread::sleep_for(std::chrono::nanoseconds(18044032));
    }
    if (ok) ok = PostMouseEvent(up, to, button, flags);
    if (ok) ok = PostMouseEvent(kCGEventMouseMoved, to, 0);
  }
  return ResolveBool(info, ok);
}""",
    ),
    # ============================================================
    # P7 dragToPid：同编舞 PostToPid
    # ============================================================
    (
        "P7-dragtopid-interpolation",
        """  // [E] NP → true（构造成功即 true，不因死 pid 失败）；[I] 四事件序与 drag 同构
  // （move→down→move→up），改 CGEventPostToPid，modifiers 并入 flags。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[1].As<Napi::Number>().DoubleValue(),
                             info[2].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return ResolveBool(info, ok);
}""",
        """  // [E] NP → true（构造成功即 true，不因死 pid 失败）。
  // [S] 2026-11-21 批次 7：官方 dragToPid（0x1f41c-0x1f898+）编舞逐指令复刻——
  //   PostToPid moved(5)@from（0x1f430 w1=#0x5）→ sleep 50.000832ms（0x2faf080ns，0x1f480）
  //   → down@from（SetFlags 0x1f4c8/field3-Other 0x1f4dc；无 clickState/field0x2a）
  //   → i=1..10 dragged@from+(to-from)*i/10（fmadd 0x1f520/0x1f5cc/0x1f660 族；
  //     每步后 sleep 18.044032ms=0x112a880ns，0x1f5a4）→ up@to。
  //   官方另有 FreshAXIsTrusted 前置门（0x1f250）——探针环境受信任不可观测，登记。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[1].As<Napi::Number>().DoubleValue(),
                             info[2].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  CGEventType dragType = button == 0 ? kCGEventLeftMouseDragged
                       : button == 1 ? kCGEventRightMouseDragged : kCGEventOtherMouseDragged;
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);
  if (ok) {
    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));
    ok = PostToPidMouseEventMod(pid, down, from, button, mods);
    for (int i = 1; i <= 10 && ok; i++) {
      double t = (double)i / 10.0;
      ok = PostToPidMouseEventMod(pid, dragType,
          CGPointMake((CGFloat)(from.x + (to.x - from.x) * t),
                      (CGFloat)(from.y + (to.y - from.y) * t)), button, mods);
      std::this_thread::sleep_for(std::chrono::nanoseconds(18044032));
    }
    if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  }
  return ResolveBool(info, ok);
}""",
    ),
    # ============================================================
    # P8 窗口 sync 族：LegacyBackgroundInputRejected 恒 false（clickToWindow）
    # ============================================================
    (
        "P8-clicktowindow-legacy-false",
        """Napi::Value Mac_clickToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgString(info, 5))
    return ResolveBool(info, false);  // [I] 坐标/按键校验
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 6 && info[6].IsString()
                      ? ModifiersForString(info[6].As<Napi::String>().Utf8Value()) : 0;
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  // [S] down/up 事件对按官方 PreparedMousePair::Prepare 构造（准备与投递分离、无条件
  // SetFlags；std::array<PreparedMousePair,4> 于 BackgroundInputWorker@0x596e4-0x5973c
  // 同款），move 事件仍单事件构造。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, pt, (CGMouseButton)button, mods))
    return ResolveBool(info, false);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I] 真投递
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return ResolveBool(info, ok);
}""",
        """Napi::Value Mac_clickToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 clickToWindow=LegacyBackgroundInputRejected 无条件尾跳
  //（0x53518 ldr x0,[x0,#0x8]; b 0x53694——不解析参数、napi_get_boolean(false) 直返、
  // 零投递）。批次 3 directed-input-injection 的「[I] CGEventPostToPid 真投递分支」
  // 由此证伪退役；受控 E2E（真 pid+真 bundle+真 window）：官方 ret=false、按钮零 toggle
  //（batches/mouse-interaction.md #12）。窗口定向真投递面在 async 族（begin 会话后）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P9 scrollToWindow：恒 false
    # ============================================================
    (
        "P9-scrolltowindow-legacy-false",
        """Napi::Value Mac_scrollToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgString(info, 6))
    return ResolveBool(info, false);  // [I]
  std::string dir = info[6].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right")
    return ResolveBool(info, false);  // [I] 窗口系无 throw 面，非法方向按 false
  double delta = info[5].As<Napi::Number>().DoubleValue();
  int32_t v = 0, h = 0;
  if (dir == "up") v = (int32_t)delta;
  else if (dir == "down") v = -(int32_t)delta;
  else if (dir == "left") h = -(int32_t)delta;
  else h = (int32_t)delta;
  // [S] 官方 focus-locked scroll 面（0x59494）同六参 Event2
  // （CGEventSourceCreate(1)=kCGEventSourceStateHIDSystem+CGEventSetLocation）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I] 真投递
    CFRelease(e);
  }
  return ResolveBool(info, ok);
}""",
        """Napi::Value Mac_scrollToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 scrollToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53528 尾跳；零解析零投递）。受控 E2E：官方 ret=false、bar 零增量
  //（batches/mouse-interaction.md #11）。真窗口定向滚动经 scrollToWindowAsync（会话后）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P10 dragToWindow：恒 false
    # ============================================================
    (
        "P10-dragtowindow-legacy-false",
        """Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4) || !IsArgNumber(info, 5) ||
      !IsArgNumber(info, 6) || !IsArgString(info, 7))
    return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[7].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 8 && info[8].IsString()
                      ? ModifiersForString(info[8].As<Napi::String>().Utf8Value()) : 0;
  CGPoint from = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                             info[4].As<Napi::Number>().DoubleValue());
  CGPoint to = CGPointMake(info[5].As<Napi::Number>().DoubleValue(),
                           info[6].As<Napi::Number>().DoubleValue());
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  // [S] 同 PreparedMousePair 模式；拖拽序列 down@from→move@to→up@to，up 事件投递前
  // 改定位到 to（官方调用点逐事件 CGEventSetLocation 后投递，0x58774 族同型）。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, from, (CGMouseButton)button, mods))
    return ResolveBool(info, false);
  CGEventSetLocation(pair.up, to);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return ResolveBool(info, ok);
}""",
        """Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 dragToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53530 尾跳；零解析零投递）。受控 E2E：官方 ret=false、docSel 零选区
  //（batches/mouse-interaction.md #8）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P11 moveToWindow：恒 false
    # ============================================================
    (
        "P11-movetowindow-legacy-false",
        """Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgNumber(info, 3) || !IsArgNumber(info, 4)) return ResolveBool(info, false);  // [I]
  CGPoint pt = CGPointMake(info[3].As<Napi::Number>().DoubleValue(),
                           info[4].As<Napi::Number>().DoubleValue());
  return ResolveBool(info, PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, 0));  // [I]
}""",
        """Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 moveToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53520 尾跳；零解析零投递）。受控 E2E：官方 ret=false、hover 零变化
  //（batches/mouse-interaction.md #16）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P12 mouseDownToWindow：恒 false
    # ============================================================
    (
        "P12-mousedown-towindow-legacy-false",
        """Napi::Value Mac_mouseDownToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgString(info, 3)) return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[3].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 4 && info[4].IsString()
                      ? ModifiersForString(info[4].As<Napi::String>().Utf8Value()) : 0;
  CGEventType down = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  return ResolveBool(info, PostToPidMouseEventMod(pid, down, CurrentCGPoint(), button, mods));  // [I]
}""",
        """Napi::Value Mac_mouseDownToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseDownToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53538 尾跳；零解析零投递）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P13 mouseUpToWindow：恒 false
    # ============================================================
    (
        "P13-mouseup-towindow-legacy-false",
        """Napi::Value Mac_mouseUpToWindow(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return ResolveBool(info, false);
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return ResolveBool(info, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (!WindowTargetOk(pid, info[1].As<Napi::String>().Utf8Value(),
                      info[2].As<Napi::Number>().Int32Value()))
    return ResolveBool(info, false);
  if (!IsArgString(info, 3)) return ResolveBool(info, false);  // [I]
  int button = ButtonForString(info[3].As<Napi::String>().Utf8Value());
  uint32_t mods = info.Length() > 4 && info[4].IsString()
                      ? ModifiersForString(info[4].As<Napi::String>().Utf8Value()) : 0;
  CGEventType up = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return ResolveBool(info, PostToPidMouseEventMod(pid, up, CurrentCGPoint(), button, mods));  // [I]
}""",
        """Napi::Value Mac_mouseUpToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseUpToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53540 尾跳；零解析零投递）。
  return ResolveBool(info, false);
}""",
    ),
    # ============================================================
    # P14-P18 窗口 async 族：无 begin 会话 → promise false 零投递
    # ============================================================
    (
        "P14-clicktowindowasync-session-gate",
        """Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);""",
        """Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 clickToWindowAsync=QueueBackgroundInput(op3)→
  // BackgroundInputWorker（0x53560）；无 begin 会话 → invalid_target 失败 → promise
  // false 零投递（失败 reason 池 0x55ba8-0x565e4；Detailed 变体同门 [E] 先例
  // definitely_unsent）。受控 E2E：官方 resolve false、按钮零 toggle
  //（batches/mouse-interaction.md #13）。
  {
    int32_t apid = info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : 0;
    int32_t awid = info[2].IsNumber() ? info[2].As<Napi::Number>().Int32Value() : 0;
    if (!BgInputSessionMatches(apid, awid)) return PromiseBool(info, false);
  }
  if (info.Length() < 7) return PromiseBool(info, false);""",
    ),
    (
        "P15-dragtowindowasync-session-gate",
        """Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 8) return PromiseBool(info, false);""",
        """Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 dragToWindowAsync=QueueBackgroundInput(op6)（0x53578）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  {
    int32_t apid = info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : 0;
    int32_t awid = info[2].IsNumber() ? info[2].As<Napi::Number>().Int32Value() : 0;
    if (!BgInputSessionMatches(apid, awid)) return PromiseBool(info, false);
  }
  if (info.Length() < 8) return PromiseBool(info, false);""",
    ),
    (
        "P16-scrolltowindowasync-session-gate",
        """Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 7) return PromiseBool(info, false);""",
        """Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 scrollToWindowAsync=QueueBackgroundInput(op5)（0x53570）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  {
    int32_t apid = info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : 0;
    int32_t awid = info[2].IsNumber() ? info[2].As<Napi::Number>().Int32Value() : 0;
    if (!BgInputSessionMatches(apid, awid)) return PromiseBool(info, false);
  }
  if (info.Length() < 7) return PromiseBool(info, false);""",
    ),
    (
        "P17-movetowindowasync-session-gate",
        """Napi::Value Mac_moveToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 5) return PromiseBool(info, false);""",
        """Napi::Value Mac_moveToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 moveToWindowAsync=QueueBackgroundInput(op4)（0x53568）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  {
    int32_t apid = info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : 0;
    int32_t awid = info[2].IsNumber() ? info[2].As<Napi::Number>().Int32Value() : 0;
    if (!BgInputSessionMatches(apid, awid)) return PromiseBool(info, false);
  }
  if (info.Length() < 5) return PromiseBool(info, false);""",
    ),
    (
        "P18-mouseup-towindowasync-session-gate",
        """Napi::Value Mac_mouseUpToWindowAsync(const Napi::CallbackInfo &info) {
  if (info.Length() < 4) return PromiseBool(info, false);""",
        """Napi::Value Mac_mouseUpToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseUpToWindowAsync=QueueBackgroundInput(op8)（0x53588）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  {
    int32_t apid = info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : 0;
    int32_t awid = info[2].IsNumber() ? info[2].As<Napi::Number>().Int32Value() : 0;
    if (!BgInputSessionMatches(apid, awid)) return PromiseBool(info, false);
  }
  if (info.Length() < 4) return PromiseBool(info, false);""",
    ),
]


def apply(path: Path) -> int:
    src = path.read_text(encoding="utf-8")
    for name, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            print(f"ANCHOR-FAIL: {name} (count={n})")
            return 2
        src = src.replace(old, new, 1)
    path.write_text(src, encoding="utf-8", newline="")
    print(f"applied {len(PATCHES)} anchors → {path}")
    return 0


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else GENERATOR
    sys.exit(apply(target))
