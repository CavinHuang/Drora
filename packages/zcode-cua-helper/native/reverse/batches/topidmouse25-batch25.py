#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
【勘正 2026-11-25】本补丁把事件源状态读错了（写成 HIDSystemState）。官方是 CombinedSessionState(0)——紧邻 bl CGEventSourceCreate
的是 mov w0,#0x0。已由 batches/srcstate25-batch25.py 改回；证据见 batches/bgclick25-batch25.md §二·事件源状态。
topidmouse25 ToPid 鼠标三件套：事件源 / buttonNumber / 幽灵光标分支（批次 25，2026-11-25）
——topidmouse25-batch25.py

发现方式：mousestate25 合入后重跑 codeparity，「官方有调用而我方缺」清单里剩
MouseDownToPid 469/368、MouseUpToPid 469/368、MoveToPid 497/291 三行——缺
_CGEventSourceCreate / _CGEventCreate / _CGEventGetLocation / _CGEventSetIntegerValueField。
逐条读完三个函数的投递核心。

## 官方语义
  MouseDownToPid@0x20d38（MouseUpToPid@0x2148c 同形）：门序（类型 → pid<1 TypeError → AX 信任 →
    LowerTrim → ResolveMouseButton TypeError）我方已对；投递核心 0x21204-0x21308：
      p = CGEventCreate(NULL) ? CGEventGetLocation(e) : {0,0}（0x21204-0x21264）
      src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState)；失败 false（0x21310）
      ev = CGEventCreateMouseEvent(src, downType|upType, p, button)；失败 false（0x212f4）
      OtherMouse 系 → CGEventSetIntegerValueField(ev, 3, button)（0x212a4-0x212bc）
      CGEventPostToPid(pid, ev)（0x212c8）→ ghost 开启 → ghost_cursor_move_to_target(p, pid, 0, NO)
      返回「事件建成」（0x212fc）
  MoveToPid@0x1ddb0：门序我方已对；核心 0x1e310-0x1e424：FreshAXIsTrusted → ghost 开启 →
      ghost_cursor_move_to_target(x, y, pid, 0, NO) 并直接 true，**不向 pid 投递**（0x1e318-0x1e340）；
      否则自建 HIDSystemState 源 → MouseMoved(5)@(x,y) → CGEventPostToPid → 返回「事件建成」。

## 我方旧稿
  PostToPidMouseEvent：共享 CombinedSessionState 源、[NSEvent mouseLocation] 按主屏高度翻 y 取位、
  不置 buttonNumber、不吃 ghost（moveToPid 恒投递）。行为面在 ghost 关闭 + 左/右键 + 主屏内的
  矩阵用例上与官方等价（B 层 mouseDownUpToPid/* 一直 same），差异只在 OtherMouse 字段、事件源
  状态与 ghost 开启态。

修改（3 op）：
  TM25-1  助手：CurrentCursorLocation / PostSyntheticMouseButtonEventToPid（紧随 mousestate25 的助手块）
  TM25-2  MouseDownToPid / MouseUpToPid 投递调用改官方形（两处同一锚）
  TM25-3  MoveToPid 核心改官方形（ghost 分支 + 自建源）

PostToPidMouseEvent / PostToPidMouseEventMod 保留给 dragToPid / click 窗口系等既有调用方。

用法：
  python3 topidmouse25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [TOPIDMOUSE25-BATCH25-APPLIED]"

HELPERS_ANCHOR = "// [S] PerformGlobalDrag 0x4e680-0x4e70c / 块 0x4eec4：ghost 开启时，pid≥1 →\n"

HELPERS_NEW = r'''// [批次25 topidmouse25] [S] MouseDownToPid 0x21204-0x21264 / MouseUpToPid 0x21958-0x219b4：取当前光标位
// （CG 系）——CGEventCreate(NULL)→CGEventGetLocation，失败 {0,0}。不问 ghost（与 MouseDown/MouseUp 的
// SyntheticPointerLocation 不同）。旧稿 [NSEvent mouseLocation] 按主屏高度翻 y（AppKit 系）。
static CGPoint CurrentCursorLocation() {
  CGEventRef e = CGEventCreate(NULL);
  if (e == nullptr) return CGPointZero;
  const CGPoint p = CGEventGetLocation(e);
  CFRelease(e);
  return p;
}
// [S] ToPid 鼠标投递原语：自建 HIDSystemState 事件源（失败 false）→ CreateMouseEvent（失败 false）→
// OtherMouse 系置 buttonNumber(field 3) → CGEventPostToPid → ghost 开启 →
// ghost_cursor_move_to_target(x,y,pid,0,NO) → 返回「事件建成」。不带 userData（官方三函数均无）。
static bool PostSyntheticMouseButtonEventToPid(int32_t pid, CGEventType type, CGPoint pt,
                                               CGMouseButton button) {
  CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
  if (src == nullptr) return false;
  CGEventRef e = CGEventCreateMouseEvent(src, type, pt, button);
  const bool ok = e != nullptr;
  if (e != nullptr) {
    if (IsOtherMouseType(type))
      CGEventSetIntegerValueField(e, kCGMouseEventButtonNumber, (int64_t)button);
    CGEventPostToPid((pid_t)pid, e);
    CFRelease(e);
    if (ghost_cursor_enabled()) ghost_cursor_move_to_target(pt.x, pt.y, pid, 0, false);
  }
  CFRelease(src);
  return ok;
}
'''

CALL_OLD = "PostToPidMouseEvent(pid, type, CurrentCGPoint(), button)"
CALL_NEW = "PostSyntheticMouseButtonEventToPid(pid, type, CurrentCursorLocation(), (CGMouseButton)button)"

MOVE_OLD = '''  CGPoint pt = CGPointMake(mx, my);
  return ResolveBool(info, PostToPidMouseEvent(pid, kCGEventMouseMoved, pt, 0));
}
'''
MOVE_NEW = '''  // [批次25 topidmouse25] [S] MoveToPid 0x1e310-0x1e424：ghost 开启 → 只移幽灵（pid 为目标）、不向 pid
  // 投递、true（0x1e318-0x1e340）；否则 MouseMoved(5)@(x,y) 经自建 HIDSystemState 源投到 pid。
  // 旧稿恒投递、用共享 CombinedSessionState 源、不吃 ghost。
  if (ghost_cursor_enabled()) {
    ghost_cursor_move_to_target(mx, my, pid, 0, false);
    return Napi::Boolean::New(env, true);
  }
  return ResolveBool(info, PostSyntheticMouseButtonEventToPid(
                              pid, kCGEventMouseMoved, CGPointMake(mx, my), kCGMouseButtonLeft));
}
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: topidmouse25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[topidmouse25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    checks = [("TM25-1 助手锚", HELPERS_ANCHOR, 1), ("TM25-2 down/up 投递调用", CALL_OLD, 2),
              ("TM25-3 MoveToPid 核心", MOVE_OLD, 1)]
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 {c}）" for n, a, c in checks if src.count(a) != c]
    if bad:
        print("[topidmouse25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[topidmouse25-batch25] --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src.replace(HELPERS_ANCHOR, HELPERS_NEW + HELPERS_ANCHOR)
    print("[topidmouse25-batch25] 应用 TM25-1 助手")
    out = out.replace(CALL_OLD, CALL_NEW)
    print("[topidmouse25-batch25] 应用 TM25-2 MouseDownToPid / MouseUpToPid 投递调用")
    out = out.replace(MOVE_OLD, MOVE_NEW)
    print("[topidmouse25-batch25] 应用 TM25-3 MoveToPid 核心")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[topidmouse25-batch25] 应用完成：3 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
