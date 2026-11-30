#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
【勘正 2026-11-25】本补丁把事件源状态读错了（写成 HIDSystemState）。官方是 CombinedSessionState(0)——紧邻 bl CGEventSourceCreate
的是 mov w0,#0x0。已由 batches/srcstate25-batch25.py 改回；证据见 batches/bgclick25-batch25.md §二·事件源状态。
cursor25 CursorPoint / ScrollToPid 官方形（批次 25，2026-11-25）——cursor25-batch25.py

发现方式：mousestate25 / topidmouse25 合入后重跑 codeparity，鼠标族剩两行「官方有调用而我方缺」：
CursorPoint 117/48（缺 _CGEventCreate / _CGEventGetLocation / _CFRelease）、ScrollToPid 536/512
（缺 _CGEventSourceCreate，多一条 _CGEventPost）。

## 官方语义
  CursorPoint@0x1a018：CGEventCreate(NULL) → CGEventGetLocation → {x, y} 直接返回（CG 系）；建成失败回
    CGPointZero（GOT 0xb4008 bind CoreGraphics/_CGPointZero）。**不经过 AppKit、不翻 y。**
  ScrollToPid@0x1e574 投递核心 0x1eb74-0x1ec18：自建 kCGEventSourceStateHIDSystemState 事件源（失败 false，
    0x1ec2c）→ mouseMoved(5)@(x,y) 投到 pid（建成失败软跳过，0x1eba0）→ 滚轮 Pixel / wheelCount 2 / v / h / 0
    投到 pid（0x1ebd0-0x1ebec）→ ghost 开启 → ghost_cursor_move_to_target(x, y, pid, 0, NO)
    （0x1ebf0-0x1ec0c）→ 返回「滚轮事件建成」。函数内没有 CGEventPost。

## 我方旧稿
  CursorPoint：[NSEvent mouseLocation] 按主屏高度翻 y。ScrollToPid：共享 CombinedSessionState 源、不吃 ghost，
  还带一条 pid<0 时全局 CGEventPost 的分支（pid<1 已在值校验抛 TypeError，不可达）。

修改（2 op）：
  CU25-1  CursorPoint 函数体
  CU25-2  ScrollToPid 投递段

用法：
  python3 cursor25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [CURSOR25-BATCH25-APPLIED]"

CURSOR_OLD = '''Napi::Value CursorPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  NSPoint loc = [NSEvent mouseLocation];
  Napi::Object r = Napi::Object::New(env);
  r.Set("x", (double)(static_cast<double>(loc.x)));
  r.Set("y", (double)(static_cast<double>(MainScreenHeight() - loc.y)));
  return r;
}
'''
CURSOR_NEW = '''Napi::Value CursorPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [批次25 cursor25] [S] CursorPoint@0x1a018-0x1a060：CGEventCreate(NULL) → CGEventGetLocation → {x,y}
  //（CG 系，直接返回）；建成失败回 CGPointZero（GOT 0xb4008 bind _CGPointZero）。
  // 旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系）。
  CGPoint p = CGPointZero;
  CGEventRef e = CGEventCreate(NULL);
  if (e != nullptr) {
    p = CGEventGetLocation(e);
    CFRelease(e);
  }
  Napi::Object r = Napi::Object::New(env);
  r.Set("x", (double)(p.x));
  r.Set("y", (double)(p.y));
  return r;
}
'''

SCROLL_START = '''  {
    CGEventRef mv = CGEventCreateMouseEvent(CuaEventSource(), kCGEventMouseMoved,
                                            CGPointMake(sx, sy), (CGMouseButton)0);
'''
SCROLL_END = '''  return ResolveBool(info, ok);
}
'''


def replace_between(src, start_anchor, end_anchor, new_text):
    i = src.index(start_anchor)
    j = src.index(end_anchor, i) + len(end_anchor)
    return src[:i] + new_text + src[j:]


SCROLL_NEW = '''  // [批次25 cursor25] [S] ScrollToPid 0x1eb74-0x1ec18：自建 HIDSystemState 事件源（失败 false，0x1ec2c）→
  // mouseMoved(5)@(x,y) 投到 pid（建成失败软跳过，0x1eba0）→ 滚轮 Pixel / 2 / v / h / 0 投到 pid
  //（0x1ebd0-0x1ebec）→ ghost 开启 → ghost_cursor_move_to_target(x,y,pid,0,NO)（0x1ebf0-0x1ec0c）→
  // 返回「滚轮事件建成」。旧稿用共享 CombinedSessionState 源、不吃 ghost，并带一条 pid<0 时全局
  // CGEventPost 的死分支（pid<1 已在值校验抛 TypeError，不可达；官方本函数无 CGEventPost）。
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) return Napi::Boolean::New(env, false);
  CGEventRef mv = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(sx, sy),
                                          kCGMouseButtonLeft);
  if (mv != nullptr) {
    CGEventPostToPid((pid_t)spid, mv);
    CFRelease(mv);
  }
  CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0);
  if (e != nullptr) {
    CGEventPostToPid((pid_t)spid, e);
    CFRelease(e);
    if (ghost_cursor_enabled()) ghost_cursor_move_to_target(sx, sy, spid, 0, false);
  }
  CFRelease(src);
  return ResolveBool(info, e != nullptr);
}
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: cursor25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[cursor25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    if src.count(CURSOR_OLD) != 1:
        bad.append(f"CU25-1 CursorPoint: 锚命中 {src.count(CURSOR_OLD)} 次（需 1）")
    if src.count(SCROLL_START) != 1:
        bad.append(f"CU25-2 ScrollToPid 起锚: 命中 {src.count(SCROLL_START)} 次（需 1）")
    else:
        i = src.index(SCROLL_START)
        j = src.find(SCROLL_END, i)
        if j < 0 or j - i > 1500 or src.count(SCROLL_END, i, j + len(SCROLL_END)) != 1:
            bad.append("CU25-2 ScrollToPid 止锚：起锚后 1500 字符内未找到唯一的止锚")
    if bad:
        print("[cursor25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[cursor25-batch25] --check 通过（锚唯一命中，未写入）")
        return 0
    out = src.replace(CURSOR_OLD, CURSOR_NEW)
    print("[cursor25-batch25] 应用 CU25-1 CursorPoint")
    out = replace_between(out, SCROLL_START, SCROLL_END, SCROLL_NEW)
    print("[cursor25-batch25] 应用 CU25-2 ScrollToPid 投递段")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[cursor25-batch25] 应用完成：2 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
