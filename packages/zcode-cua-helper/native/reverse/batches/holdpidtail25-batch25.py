#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""holdpidtail25 ToPid hold 闭包两处时序：补收尾 20ms、计时起点挪到 down 投递之后（批次 25，2026-11-25）
——holdpidtail25-batch25.py

发现方式：锁屏态 B 子集（regress-final3）里 holdKeyToPid 一族判了 7 个 timing。按 dt 四轮看，目标实测的按住时长
官方 = 请求值 + 7~8ms、我方 + 3~4ms；再用连发探针（/tmp/cua-parity/probe-tp.mjs）把首调与稳态分开。

同一宿主连发 15 次 holdKeyToPid(a, 0.04s)：

            目标实测 down→up（稳态）   调用总时长（首两调）     调用总时长（稳态）
  官方      38–47 ms                  123 / 82 ms             66–70 ms
  我方修前  36–46 ms                  85 / 66 ms              41–46 ms

  - 按住时长稳态同分布。
  - 调用总时长稳态差 25ms：官方 ≈ 按住 43 + 收尾 20 + 4，我方 ≈ 按住 43 + 1——我方闭包没有收尾 sleep。

每进程只调一次（各 6 个新进程）：目标实测按住时长 官方 40–47ms（≥ 请求值），我方 31–38ms（**短于**请求值
40ms）。我方闭包在 down 投递**之前**就算好截止时刻；官方在 down 之后、WaitForInputHold 内取 now。稳态下 down
路径只要 0.1ms 看不出来，首次调用时 down 路径是冷的（几毫秒），按住时长被吃掉这么多。矩阵每例新宿主，看到的
就是这个首调形态。

## [S] 官方证据（QueueHoldKeyToPid $_0 闭包 0x4cad0-0x4d138；WaitForInputHold 0x4d318）
  … → 0x4cef8 PostKeyEventToPid（终键 down）→ 0x4cf08 push_back → 0x4cf14 bl WaitForInputHold(d, session)：
      0x4d360 lock；取消集命中则出；0x4d3a4 steady_clock::now() → scvtf；0x4d3b8 fmul d1,d8,d1（×1e9）→
      fadd → fcvtzs = 截止时刻；0x4d46c condition_variable::__do_timed_wait。
  返回后 w0 存 x21 → 0x4cf24 pressed 向量为空则跳 0x4cfdc；否则倒序逐个：ModifierFlag（0x4cf58）→ KeycodeForKey
  （0x4cf74）→ CGEventCreateKeyboardEvent(NULL, kc, false)（0x4cf8c）→ CGEventSetFlags(acc 递减)（0x4cfa0）→
  windowId≠0 走 ZCodePostKeyboardEventToWindow（0x4cfb4）否则 CGEventPostToPid（0x4cfc8）→ CFRelease →
  and w21, w25, w21 → 回 0x4cf38。
  0x4cfdc：mov w8,#0x2d00；movk w8,#0x131,lsl#16（0x1312d00 = 20ms）；0x4cfec bl sleep_for —— **无条件**，
  等待成功与被取消两条路径都汇合到这里；早退路径（未授权 / bundle 不符 / 解析失败 / down 前取消）不经此。
  我方闭包在 down 之前算截止时刻、在 PostKeyChordToPidUp 之后直接 return。官方二进制 sleep 站点表里这一行
  （λ:QueueHoldKeyToPid 20ms）在首轮对账时就显示「官方 1 我方 0」，当时被我误归因为辅助函数差异。

修改（2 op）：
  HT25-1  QueueHoldKeyToPid 的 perform 闭包：释放之后 sleep 20ms 再返回
  HT25-2  截止时刻改在 down 投递之后、取得注册表锁时计算（官方 WaitForInputHold 0x4d3a4 的位置）

用法：
  python3 holdpidtail25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [HOLDPIDTAIL25-BATCH25-APPLIED]"

OLD = '''    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
    return !cancelled;
  };
'''
NEW = '''    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
    // [批次25 holdpidtail25] [S] 0x4cfdc-0x4cfec：释放之后固定 sleep 0x1312d00ns = 20ms 再返回（等待成功与被取消
    // 两条路径在 0x4cfdc 汇合，都睡）。旧稿没有这一段：holdKeyToPid 的 promise 在抬键后立即落定，比官方早约
    // 20ms——连发 15 次 holdKeyToPid(a,0.04s) 的稳态调用总时长 官方 66–70ms、我方修前 41–46ms（目标实测的
    // 按住时长两侧同分布）。
    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    return !cancelled;
  };
'''

DL_OLD = '''    // 期限自闭包执行时刻起算（官方 WaitForInputHold(duration, session) 在闭包内取 now）
    h.deadline = std::chrono::steady_clock::now() +
                 std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                     std::chrono::duration<double>(durationSeconds));
    h.cancelled = false;
'''
DL_NEW = '''    // [批次25 holdpidtail25] 截止时刻挪到 down 投递之后计算（见下方取得注册表锁处；官方 WaitForInputHold 在
    // down 之后取 now，0x4d3a4）。旧稿在这里（down 之前）就算好，首次调用时冷的 down 路径会把按住时长吃短。
    h.cancelled = false;
'''

CP_OLD = '''    if (e == nullptr) return false;
    const InputHoldEntry copy = *e;
'''
CP_NEW = '''    if (e == nullptr) return false;
    // [批次25 holdpidtail25] [S] 0x4d3a4：down 投递之后才取 now + d。每进程只调一次 holdKeyToPid(a,0.04s) 的目标
    // 实测按住时长 官方 40–47ms、我方修前 31–38ms（截止时刻早算，被冷 down 路径吃掉几毫秒）。
    e->deadline = std::chrono::steady_clock::now() +
                  std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                      std::chrono::duration<double>(durationSeconds));
    const InputHoldEntry copy = *e;
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: holdpidtail25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[holdpidtail25-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("HT25-1 释放后 return", OLD, NEW), ("HT25-2 期限起点", DL_OLD, DL_NEW), ("HT25-2 取锁后拷贝", CP_OLD, CP_NEW))
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 1）" for n, a, _ in ops if src.count(a) != 1]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    for _, a, b in ops:
        out = out.replace(a, b)
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    for n, _, _ in ops:
        print(f"{tag} 应用 {n}")
    print(f"{tag} 应用完成：{len(ops)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
