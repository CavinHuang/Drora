#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""bgclick25 后台窗口输入点击段两处勘正：事件对少建一对、多击节拍位置（批次 25，2026-11-25）
——bgclick25-batch25.py

发现方式：把官方二进制全部 85 处 sleep 调用点的立即数扫成表（/tmp/cua-parity/sleeps.py），与我方逐函数对账，
发现 BackgroundInputWorker::Execute 多击循环两处 sleep 位置不对；顺手把矩阵里从没真跑过的点击用例修成合法实参
（旧 clickOp 只给 8 参，两侧都在 invalid_target 上 false、零事件），一跑就是三例 stable：
  noSession-click-btn / double / triple：官方 op=true、按钮收到 1 / 2 / 3 击；我方 op=false、按钮只收到 0 / 1 / 2 击。

## [S] 官方证据（BackgroundInputWorker::Execute，op3 click）
  建事件对（0x58900-0x58978、0x596e0-0x5973c）：
    pairs[0].Prepare(src, down, up, (-1,-1), button, flags)      0x5893c（失败 → 0x59534）
    pairs[1].Prepare(src, down, up, (x,y), button, flags)        0x58968（失败 → 0x59740）
    0x58970 cmp w24(clicks),#1；b.ne 0x596e0
    0x596e0：clicks≠1 → pairs[2].Prepare（0x59704）；0x5970c cmp w24,#2，b.eq 回 0x58978
    0x59714：clicks==3 → pairs[3].Prepare（0x59738），成功回 0x58978
    即 [1..clicks] 全建在 (x,y)，共 clicks+1 对；循环 i=1..clicks 逐击用 pairs[i]。
  编舞：moved(0,2) → PublishGhostMove → 15ms（0x58a64）→ [0].down(-1,-1)(1,1)（0x58a68-0x58aa0）→ 1ms（0x58ab4）→
    [0].up(-1,-1)(1,2)（0x58ab8-0x58af0）→ 100ms（0x58b08）。
  循环（0x58b0c-0x58c1c）：[i].down(i,3) → 1ms（0x58b8c，0xf4240）→ [i].up(i,3) → i≥clicks 或 down 为空 → 出口
    → 否则 80ms（0x58bfc，0x4c4b400）→ i++。
  收尾：投递标志 [sp+0x14] 为真才发 PublishGhostClick（0x596b0-0x596bc）；EndFocusLocked(target, 投递标志)；
    ok 或 reason∈{frontmost_changed, cursor_moved} 为真（0x597e4-0x59828）。

## 我方旧稿（bginput25）
  建对循环 `for (i = 1; i < clicks; i++)`——少建一对：clicks=1 时循环首击 pairs[1] 为空 → 零事件、投递标志 false；
    clicks=2/3 各少一击。证据表把 [1..clicks] 记成了 [1..clicks-1]。
  循环节拍记成「down → 80ms → up → 末击前再 80ms」：down 之后睡 80ms，up 之后再睡 80ms。

修改（4 op）：
  BG25-1  建对循环 i < clicks → i <= clicks
  BG25-2  多击循环：down 之后的 80ms → 1ms
  BG25-3  up 之后 80ms 注释补地址
  BG25-4  RunClick 头注两行勘正

用法：
  python3 bgclick25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [BGCLICK25-BATCH25-APPLIED]"

PREP_OLD = """      for (int32_t i = 1; prepared && i < clicks; i++)
        prepared = pairs[i].Prepare(src, downType, upType, CGPointMake(x, y), button, flags);
"""
PREP_NEW = """      // [批次25 bgclick25] [S] 0x58968/0x596e0-0x5973c：[1] 必建，clicks≥2 建 [2]，clicks==3 建 [3]——循环
      // i=1..clicks 逐击用 [i]。旧稿 `i < clicks` 少建一对：clicks=1 时循环首击 pairs[1] 为空 → 零事件、
      // 投递标志 false；clicks=2/3 各少一击。
      for (int32_t i = 1; prepared && i <= clicks; i++)
        prepared = pairs[i].Prepare(src, downType, upType, CGPointMake(x, y), button, flags);
"""

DOWN_OLD = """              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));  // [S] 0x4c4b400
              if (pairs[i].up == nullptr) {
                dispatched = false;  // 0x59628：序列失败路径标志清零
                break;
              }
"""
DOWN_NEW = """              // [批次25 bgclick25] [S] 0x58b7c-0x58b8c：每一击 down 之后 sleep 0xf4240 = 1ms。bginput25 旧注把这里记成
              // 80ms——80ms 的 0x4c4b400 在 up 之后（下方 0x58bec-0x58bfc）。
              std::this_thread::sleep_for(std::chrono::nanoseconds(1000000));
              if (pairs[i].up == nullptr) {
                dispatched = false;  // 0x59628：序列失败路径标志清零
                break;
              }
"""
UP_OLD = """              if (i >= static_cast<uint32_t>(clicks) || !hasDown) break;
              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));
"""
UP_NEW = """              if (i >= static_cast<uint32_t>(clicks) || !hasDown) break;  // 0x58be0 cmp i,clicks；0x58be8 cbz down
              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));  // [S] 0x58bec-0x58bfc = 0x4c4b400，末击之前
"""

HDR1_OLD = "    // [1..clicks-1] 建在 (x,y)（Prepare 位 0x5893c/0x58968/0x59704/0x59738）→\n"
HDR1_NEW = ("    // [1..clicks] 建在 (x,y)（Prepare 位 0x5893c/0x58968/0x59704/0x59738；共 clicks+1 对——[批次25 bgclick25]\n"
            "    // 勘正，旧注「[1..clicks-1]」差一）→\n")
HDR2_OLD = """    // sleep 100ms → 逐击 i=1..clicks：[i].down（(i,3)）→ sleep 80ms → [i].up（(i,3)）
    // → 未到末击再 sleep 80ms → 结束后投递标志为真时 PublishGhostClick 块（仅
"""
HDR2_NEW = """    // sleep 100ms → 逐击 i=1..clicks：[i].down（(i,3)）→ sleep 1ms → [i].up（(i,3)）
    // → 未到末击再 sleep 80ms → 结束后投递标志为真时 PublishGhostClick 块（仅
"""


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: bgclick25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[bgclick25-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("BG25-1 建对循环", PREP_OLD, PREP_NEW), ("BG25-2 down 后 sleep", DOWN_OLD, DOWN_NEW),
           ("BG25-3 up 后 sleep", UP_OLD, UP_NEW), ("BG25-4 头注·建对范围", HDR1_OLD, HDR1_NEW),
           ("BG25-4 头注·循环节拍", HDR2_OLD, HDR2_NEW))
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
