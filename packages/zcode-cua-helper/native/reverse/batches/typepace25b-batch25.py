#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""typepace25b 打字节拍三处对账：typeTextGlobal 两处 8ms、typeTextToPid 闭包 shift 字符的 Shift 键事件与 6ms
——typepace25b-batch25.py（批次 25，2026-11-25）

发现方式：holdasync25 修完后复测 keyDownUp/hold（/tmp/cua-parity/runs/hold1），`keyDownUpGlobal/shift+type+up`
（shift 按下 → typeTextGlobal("ab") → shift 抬起）四轮都是：字母 up → shift up 官方 18–22ms、我方 33–35ms。
顺着查到 b2-front 的 typeTextGlobal 两例早就同向：
  line1_line2：块 up → enter down 官方 9–11ms 我方 18–25ms；enter up → 块 down 官方 9–10ms 我方 0ms。
  tab_here：  块 up → tab down   官方 9–10ms 我方 18–23ms；tab up → 块 down   官方 7–12ms 我方 0ms。
于是把官方二进制全部 85 处 sleep 调用点的立即数扫了一遍（/tmp/cua-parity/sleeps.py → off.sleeps.txt），
与我方逐处对账。键盘族有三处不符：

## [S] 官方证据
  TypeTextGlobal@0x22108：
    0x22078 mov w8,#0x1200；0x2207c movk w8,#0x7a,lsl#16；0x22088 bl sleep_for —— tab/enter 键码 tap 之后
      （无条件，PostKeyEventGlobal 返回与否都睡）0x7a1200 = 8,000,000ns = 8ms。我方无。
    0x221a4 mov w8,#0x1200；0x221a8 movk w8,#0x7a,lsl#16；0x221b4 bl sleep_for —— unicode 块 down/up 投递后
      同样 8ms。我方 20ms（旧注「批间 20ms pacing（0x221b4）」誊错——20ms 的 0x1312d00 是 PressKeyGlobal
      0x2294c/0x22a08 的）。
  QueueTypeTextToPid $_0（键码字符段 0x469d8-0x46c00，w22=shift 位、w24=键码、w23=逐事件结果）：
    shift 字符：0x469e8 Shift(0x38=56) down → SetFlags 0x20000（0x46a04）→ 投递 → 0x46aa4 字符 down →
      SetFlags 0x20000（0x46abc）→ 投递 → 0x46af8 字符 up → shift 时 SetFlags 0x20000（0x46b10）→ 投递 →
      0x46b78 cbz w22 跳过 → 0x46b7c Shift up → SetFlags 0（0x46b98）→ 投递 → 0x46be8 sleep 0x5b8d80（6ms）
      → 0x46bfc sleep 0x7a1200（8ms）。
    非 shift 字符：0x46a44 字符 down（不 SetFlags，0x46a5c w23=1 直投）→ 字符 up（不 Set）→ 0x46bec 8ms。
    投递两路：windowId≠0 → ZCodePostKeyboardEventToWindow 直返其果（相与进 w23）；否则 CGEventPostToPid，
    w23 保持建事件成功位。建事件失败 w23=0 但继续走完后面的 sleep。
  PostUnicodeTextToPid：0x4750c/0x47510 x26=0x7a1200（8ms），两处投递后各睡一次——我方值已对。
  其余键盘族（PressKeyGlobal 0x2294c/0x22a08 = 20ms、HoldKeyChordGlobal 0x51200 = 20ms、QueuePressKeyToPid
  0x49890/0x49a1c、QueueHoldKeyToPid 0x4cfec、Drag/WaitForCursorNear 族）与我方一致。

## 我方旧稿
  PostUnicodeChunkGlobal 尾部 20ms；TypeTextGlobal 键码 tap 后无 sleep。
  typeTextToPid 闭包：shift 并进字符事件 flags（自建 PostKeyEventToPid 键码重载）、不发 Shift 键事件、只睡 8ms。
  注释把 0x7a1200 写成「7.905ms」——是 8,000,000ns = 8ms（代码值一直是对的，只是注释换算错）。

修改（4 op）：
  TP25B-1  PostUnicodeChunkGlobal 尾部 20ms → 0x7a1200；头注勘正
  TP25B-2  TypeTextGlobal：键码 tap 之后补 8ms；注释勘正
  TP25B-3  typeTextToPid 闭包键码字符段改官方逐事件形（Shift 键 down/up、6ms + 8ms）
  TP25B-4  退役自建 PostKeyEventToPid 键码重载（唯一调用点随 TP25B-3 消失）

用法：
  python3 typepace25b-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [TYPEPACE25B-BATCH25-APPLIED]"

# ---------------------------------------------------------------- TP25B-1
CHUNK_COMMENT_OLD = "// 各自 SetUnicodeString+显式 SetFlags(0)（0x22150-0x22178 w1=#0x0），批间 20ms。\n"
CHUNK_COMMENT_NEW = (
    "// 各自 SetUnicodeString+显式 SetFlags(0)（0x22150-0x22178 w1=#0x0），投递后 8ms（0x221a4-0x221b4：\n"
    "// 0x1200 | 0x7a<<16 = 8,000,000ns）。[批次25 typepace25b] 勘正：旧注写「批间 20ms」，20ms 的 0x1312d00 是\n"
    "// PressKeyGlobal 0x2294c/0x22a08 的立即数，这里誊错了。\n"
)
CHUNK_TAIL_OLD = "  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x221b4\n"
CHUNK_TAIL_NEW = "  std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x221b4 = 8ms（批次25 typepace25b：旧稿 20ms）\n"

# ---------------------------------------------------------------- TP25B-2
TT_COMMENT_OLD = "    // 两事件（SetUnicodeString+显式 SetFlags(0)）+批间 20ms pacing（0x221b4）。\n"
TT_COMMENT_NEW = (
    "    // 两事件（SetUnicodeString+显式 SetFlags(0)）+投递后 8ms（0x221b4）。\n"
    "    // [批次25 typepace25b] [S] tab/enter 键码 tap（0x22054 down / 0x22068 up）之后同样固定 8ms\n"
    "    //（0x22078-0x22088，无条件）；旧稿缺这一处，且把块后的 8ms 誊成 20ms。\n"
)
TT_TAP_OLD = """        ok = PostKeyEventGlobal(name, true, (CGEventFlags)0) &&
             PostKeyEventGlobal(name, false, (CGEventFlags)0) && ok;
"""
TT_TAP_NEW = """        ok = PostKeyEventGlobal(name, true, (CGEventFlags)0) &&
             PostKeyEventGlobal(name, false, (CGEventFlags)0) && ok;
        std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x22078-0x22088 = 8ms（无条件）
"""

# ---------------------------------------------------------------- TP25B-3
TOPID_OLD = """    ok = PostKeyEventToPid(pid, kc, 0, shift, true, windowId) &&
         PostKeyEventToPid(pid, kc, 0, shift, false, windowId);
    // [批次25 typepace25] [S] 0x46bec：每个键码字符的 down/up 对之后固定 sleep 0x7a1200ns
    //=7.905ms（含最后一个字符，随后回循环头）。[E] 测试靶原始事件日志：typeTextToPid("=-+")
    // 官方相邻字符 down 的间隔 15/5ms，我方修前 0/0ms。
    if (ok) std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));
"""
TOPID_NEW = """    // [批次25 typepace25b] [S] 0x469d8-0x46c00 官方逐事件形（w22=shift 位、w24=键码、w23=逐事件结果；
    // 投递两路：windowId≠0 → ZCodePostKeyboardEventToWindow 直返其果，否则 CGEventPostToPid 记成功）：
    //   shift 字符：Shift(56) down（SetFlags 0x20000，0x469e8-0x46a24）→ 字符 down（shift 时才 SetFlags
    //     0x20000：0x46abc；非 shift 字符不 Set，0x46a5c 直投）→ 字符 up（同，0x46b10）→ Shift up（SetFlags 0，
    //     0x46b98）→ 6ms（0x5b8d80，0x46be8）→ 8ms（0x7a1200，0x46bfc）。
    //   非 shift 字符：字符 down/up → 8ms。
    // 建事件失败 w23=0 但继续走完后面的 sleep；两段 sleep 无条件。旧稿把 shift 并进字符事件 flags、不发 Shift
    // 键事件、只睡 8ms（typepace25 只对到 0x46bec 一处）。typepace25 记的 typeTextToPid("=-+") 相邻字符 down
    // 间隔 15/5ms = shift 字符 6+8ms 与非 shift 字符 8ms，对得上。
    {
      bool sent = true;
      const auto deliver = [&](CGEventRef e) -> bool {
        if (windowId != 0) return ZCodePostKeyboardEventToWindow(e, pid, windowId);
        CGEventPostToPid((pid_t)pid, e);
        return true;
      };
      const auto tap = [&](uint16_t keyCode, bool down, bool setFlags, CGEventFlags flags) -> void {
        CGEventRef e = CGEventCreateKeyboardEvent(nullptr, keyCode, down);
        if (e == nullptr) {
          sent = false;
          return;
        }
        if (setFlags) CGEventSetFlags(e, flags);
        if (!deliver(e)) sent = false;
        CFRelease(e);
      };
      if (shift) tap(56, true, true, (CGEventFlags)0x20000);
      tap(kc, true, shift, (CGEventFlags)0x20000);
      tap(kc, false, shift, (CGEventFlags)0x20000);
      if (shift) {
        tap(56, false, true, (CGEventFlags)0);
        std::this_thread::sleep_for(std::chrono::nanoseconds(0x5b8d80));  // [S] 0x46be8 = 6ms
      }
      std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));  // [S] 0x46bfc = 8ms（含最后一个字符）
      ok = ok && sent;
    }
"""

# ---------------------------------------------------------------- TP25B-4
HELPER_START = "static bool PostKeyEventToPid(int32_t pid, uint16_t keycode, uint32_t mods, bool needShift,\n"
HELPER_NOTE_NEW = (
    "// [批次25 typepace25b] 自建 PostKeyEventToPid 键码重载（shift 并进事件 flags）退役：唯一调用点是 typeTextToPid\n"
    "// 闭包的键码字符段，该段已改官方逐事件形。官方同址 0x49d5c 是键名 thin 形（下方保留）。\n"
)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: typepace25b-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[typepace25b-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    checks = [
        ("TP25B-1 块头注", CHUNK_COMMENT_OLD, 1),
        ("TP25B-1 块尾 sleep", CHUNK_TAIL_OLD, 1),
        ("TP25B-2 TypeTextGlobal 注释", TT_COMMENT_OLD, 1),
        ("TP25B-2 键码 tap", TT_TAP_OLD, 1),
        ("TP25B-3 ToPid 键码字符段", TOPID_OLD, 1),
        ("TP25B-4 键码重载定义", HELPER_START, 1),
    ]
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 {c}）" for n, a, c in checks if src.count(a) != c]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    # 键码重载的函数体边界 + 没有其它引用/前向声明
    hs = src.index(HELPER_START)
    he = src.index("\n}\n", hs) + len("\n}\n")
    body = src[hs:he]
    if "CGEventPostToPid((pid_t)pid, e);" not in body or body.count("\n}\n") != 1:
        print(f"{tag} 锚校验失败：键码重载函数体边界不符")
        return 2
    out = src[:hs] + HELPER_NOTE_NEW + src[he:]
    out = out.replace(CHUNK_COMMENT_OLD, CHUNK_COMMENT_NEW).replace(CHUNK_TAIL_OLD, CHUNK_TAIL_NEW)
    out = out.replace(TT_COMMENT_OLD, TT_COMMENT_NEW).replace(TT_TAP_OLD, TT_TAP_NEW)
    out = out.replace(TOPID_OLD, TOPID_NEW)
    residual = [ln.strip() for ln in out.split("\n")
                if "PostKeyEventToPid(" in ln and "uint16_t" in ln and not ln.strip().startswith("//")]
    if residual:
        print(f"{tag} 锚校验失败：键码重载仍有引用/声明 {len(residual)} 处，例如：{residual[0][:100]}")
        return 2
    if out.count("7.905ms"):
        print(f"{tag} 提示：仍有 {out.count('7.905ms')} 处「7.905ms」旧注（不在本补丁锚内）")
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    print(f"{tag} 应用 TP25B-1 PostUnicodeChunkGlobal 尾部 20ms → 8ms")
    print(f"{tag} 应用 TP25B-2 TypeTextGlobal 键码 tap 后补 8ms")
    print(f"{tag} 应用 TP25B-3 typeTextToPid 闭包 shift 字符官方逐事件形 + 6ms")
    print(f"{tag} 应用 TP25B-4 退役自建键码重载")
    print(f"{tag} 应用完成：4 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
