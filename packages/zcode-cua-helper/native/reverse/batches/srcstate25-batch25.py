#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""srcstate25 事件源状态逐站点勘正：全局鼠标族 / ToPid 鼠标族 0 而非 1，BackgroundInputWorker 1 而非 -1
——srcstate25-batch25.py（批次 25，2026-11-25）

发现方式：追后台窗口输入多击的事件时间戳差异（官方连续几次 down 的 dt=0、我方 85ms）。用 lldb 附加到受信任
宿主，在每次 SLEventPostToPid 打印该事件的全部字段，两侧逐字段对账——十个投递事件只有 f45
（kCGEventSourceStateID）不同：官方 1、我方 1131761079（垃圾值）。再在 CGEventSourceCreate 断点读 x0：
官方 1、我方 0xFFFFFFFF（-1）。于是把官方二进制全部 CGEventSourceCreate 站点的 w0 立即数扫成表
（/tmp/cua-parity/srcsites.py），与我方逐函数对账。

## [S] 官方证据（紧邻 bl CGEventSourceCreate 的 mov w0）
  stateID = 0（kCGEventSourceStateCombinedSessionState）——每次调用自建：
    ClickAtPoint 0x1a82c｜MoveTo 0x1b26c 与 0x1b414（后者 w0 复用 ghost_cursor_enabled 的返回 0）｜
    ScrollAt 0x1bb4c｜MouseDown 0x1d3a4｜MouseUp 0x1dae4｜MouseDownToPid 0x2126c｜MouseUpToPid 0x219c0｜
    MoveToPid 0x1e3d4（w0 同为 ghost 判定后的 0）｜ScrollToPid 0x1eb74｜DragToPid 0x1f418｜
    PerformGlobalDrag 0x4e620｜TypeTextGlobal 0x21f34｜PostKeyEventGlobal 0x4f228。
  stateID = 1（kCGEventSourceStateHIDSystemState）：BackgroundInputWorker::Execute 六个投递段
    0x58730 / 0x588e8（click）/ 0x58dfc / 0x590a0 / 0x591a4 / 0x59470，全部 mov w0,#0x1。
  CoreGraphics 头：kCGEventSourceStatePrivate = -1，CombinedSessionState = 0，HIDSystemState = 1。

## 批次 25 四个补丁的读错（方向相反的两类）
  mousestate25 / topidmouse25 / cursor25：「官方每次调用都自建 HIDSystemState 源」——官方是 0。我方改前共享的
    CombinedSessionState 源状态本来是对的，被改成 1，共 9 处：PostSyntheticMouseButtonEventToPid、MoveTo×2、
    ClickAtPoint、MouseDown、MouseUp、ScrollAt、ScrollToPid、PerformGlobalDrag。
  bginput25：「私有源」——官方是 1。BackgroundInputWorker 六个投递段（RunMouseUp / RunMove / RunScroll /
    RunDrag / RunClick / RunMouseDownDetailed）用了 kCGEventSourceStatePrivate（-1）。

## 可观测后果
  事件源状态是事件记录的一部分（字段 45），目标应用可读；状态 -1 的事件窗口服务器不采信其自带时间戳
  （字段 0x3a），改用投递时刻——官方多击序列各事件同戳（dt=0），我方各事件异戳。状态 0 与 1 的全局事件在
  测试靶日志上未见别的差异，但不是官方形态。

## 未改（登记）
  键盘全局族我方用共享 CuaEventSource()（状态 0），官方 PostKeyEventGlobal / TypeTextGlobal 每次调用自建
  同状态源——状态一致、生命周期形态不同，本补丁不动。

修改（6 op）：
  SS25-1  九处 CGEventSourceCreate(HIDSystemState) → CombinedSessionState
  SS25-2  六处 BackgroundInputWorker CGEventSourceCreate(Private) → HIDSystemState（类头注同句一并改对）
  SS25-3  相关注释「自建 HIDSystemState」→「自建 CombinedSessionState（0）」（8 处）
  SS25-4  BackgroundInputWorker 注释「→ Begin → 私有源」→「→ Begin → HIDSystemState(1) 源」（5 处）与两处零散表述
  SS25-5  ToPid 投递原语上方加勘正注
  SS25-6  RunMouseUp 上方加勘正注

用法：
  python3 srcstate25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [SRCSTATE25-BATCH25-APPLIED]"

HID_CREATE = "CGEventSourceCreate(kCGEventSourceStateHIDSystemState)"
COMBINED_CREATE = "CGEventSourceCreate(kCGEventSourceStateCombinedSessionState)"
PRIVATE_CREATE = "CGEventSourceCreate(kCGEventSourceStatePrivate)"
COMMENT_HID_OLD = "自建 HIDSystemState"
COMMENT_HID_NEW = "自建 CombinedSessionState（0）"
BG_OLD = "→ Begin → 私有源"
BG_NEW = "→ Begin → HIDSystemState(1) 源"
BG_OLD2 = "私有源未建成"
BG_NEW2 = "事件源未建成"

TOPID_ANCHOR = "// [S] ToPid 鼠标投递原语："
TOPID_NOTE = (
    "// [批次25 srcstate25] 勘正：官方这些函数每次调用自建的是 CombinedSessionState(0) 源——紧邻 bl CGEventSourceCreate\n"
    "// 的都是 mov w0,#0x0（ClickAtPoint 0x1a82c、MoveTo 0x1b26c/0x1b414、ScrollAt 0x1bb4c、MouseDown 0x1d3a4、\n"
    "// MouseUp 0x1dae4、MouseDownToPid 0x2126c、MouseUpToPid 0x219c0、MoveToPid 0x1e3d4、ScrollToPid 0x1eb74、\n"
    "// DragToPid 0x1f418、PerformGlobalDrag 0x4e620）。mousestate25 / topidmouse25 / cursor25 把 0 读成了\n"
    "// HIDSystemState(1)（CoreGraphics：Private=-1、CombinedSessionState=0、HIDSystemState=1），本批改回。\n"
)
BG_ANCHOR = "  bool RunMouseUp() {\n"
BG_NOTE = (
    "  // [批次25 srcstate25] 勘正：BackgroundInputWorker::Execute 六个投递段（0x58730 / 0x588e8 / 0x58dfc / 0x590a0 /\n"
    "  // 0x591a4 / 0x59470）官方都是 mov w0,#0x1 = HIDSystemState；bginput25 读成了 Private(-1)。事件源状态非法时\n"
    "  // 窗口服务器不采信事件自带的时间戳（字段 0x3a），目标收到的是投递时刻——2026-11-25 lldb 逐字段对照坐实\n"
    "  //（官方多击序列各事件同戳，我方修前异戳）。\n"
)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: srcstate25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[srcstate25-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    checks = [
        ("SS25-1 HIDSystemState 建源", HID_CREATE, 9),
        ("SS25-2 Private 建源（代码 6 + 注释 1）", PRIVATE_CREATE, 7),
        ("SS25-3 「自建 HIDSystemState」注", COMMENT_HID_OLD, 8),
        ("SS25-4 「→ Begin → 私有源」注", BG_OLD, 5),
        ("SS25-4 「私有源未建成」注", BG_OLD2, 1),
        ("SS25-5 ToPid 原语注释锚", TOPID_ANCHOR, 1),
        ("SS25-6 RunMouseUp 锚", BG_ANCHOR, 1),
    ]
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 {c}）" for n, a, c in checks if src.count(a) != c]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    # 顺序要紧：先把九处 HIDSystemState 改成 CombinedSessionState，再把七处 Private（六处代码 + 类头注一处）
    # 改成 HIDSystemState——反过来会把刚改对的六处又扫成 Combined。类头注随同一步改成正确表述。
    out = out.replace(COMMENT_HID_OLD, COMMENT_HID_NEW).replace(BG_OLD, BG_NEW).replace(BG_OLD2, BG_NEW2)
    out = out.replace(HID_CREATE, COMBINED_CREATE)
    out = out.replace(PRIVATE_CREATE, HID_CREATE)
    if out.count(COMBINED_CREATE) != 9 + src.count(COMBINED_CREATE) or out.count(HID_CREATE) != 7:
        print(f"{tag} 锚校验失败：替换后 CombinedSessionState 建源 {out.count(COMBINED_CREATE) - src.count(COMBINED_CREATE)} 处（需 9）、HIDSystemState 建源 {out.count(HID_CREATE)} 处（需 7）")
        return 2
    # 勘正注
    out = out.replace(TOPID_ANCHOR, TOPID_NOTE + TOPID_ANCHOR)
    out = out.replace(BG_ANCHOR, BG_NOTE + BG_ANCHOR)
    resid = out.count(PRIVATE_CREATE)
    if resid:
        print(f"{tag} 锚校验失败：替换后仍有 {resid} 处 Private 建源")
        return 2
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    print(f"{tag} 应用 SS25-1 九处 HIDSystemState → CombinedSessionState")
    print(f"{tag} 应用 SS25-2 六处 Private → HIDSystemState")
    print(f"{tag} 应用 SS25-3/4 注释勘正")
    print(f"{tag} 应用 SS25-5/6 勘正注")
    print(f"{tag} 应用完成：6 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
