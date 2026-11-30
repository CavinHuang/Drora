#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""bgsess26 后台窗口输入的会话占用门范围勘正：除 end 族外全体 op（批次 26，2026-11-26）
——bgsess26-batch26.py

发现方式：定版 18e940d0 的解锁屏复验 b3-tail2（余下 15 例重跑）判出第一个 stable 差异——
bg/session-mouseDownUp（异步 begin 会话内调 mouseDownToWindowDetailedAsync）：

            down 的返回
  官方      {ok:false, delivery_state:"definitely_unsent", reason:"session_busy"}   四轮同值
  我方修前  {ok:false, delivery_state:"definitely_unsent", reason:"invalid_target"}  四轮同值

无会话时（noSession-mouseDownUp）两侧都是 invalid_target，所以差别只在「会话已占用」这一支。

## [S] 官方证据（QueueBackgroundInput@0x55ad4，ParseWindowTarget 之后）

  55b84: tbz  w0, #0, 0x55bb8            ; 解析失败位 → reject lambda "invalid_target"
  55b88: sub  w8, w20, #0x3              ; w8 = op - 3
  55b8c: cmn  w8, #0x3                   ; 与 -3 做比较（等价 cmp w8, #0xFFFFFFFD）
  55b90: b.hi 0x55c70                    ; 无符号「大于」才跳过：即 op - 3 ∈ {-2, -1}，op ∈ {1, 2}
  55b94: adrp/add x8 → 0xbc1a1           ; 会话 engaged 字节
  55b9c: .long 0x38bfc108                ; ldaprb w8, [x8]（llvm-objdump 不解码，lldb 复核为纯读）
  55ba0: tbz  w8, #0, 0x55c6c            ; 未占用 → 继续
  55ba4-0x55bb0: reject lambda "session_busy"

即会话占用门对 op0（begin）、op3（click）、op4（move）、op5（scroll）、op6（drag）、op7（mouseDownDetailed）、
op8（mouseUp）生效，只有 op1（end）、op2（endDetailed）跳过。旧稿把 `sub/cmn/b.hi` 这条范围判断读成
「op ≥ 3」，又只给 op3-5 设了门：op6-8 在会话内进了 worker，op7 在 worker 的目标检查上以 invalid_target
失败（op6、op8 两侧都落 false，值面看不出）。op0 的第二次 begin 原先由 worker 内 BeginFocusLocked 的
门 2（0x5a314）拒绝，值面与入口 lambda 相同（beginTwiceAsync 四轮 same），本批一并挪到入口，与官方同位。

修改（4 op）：
  BS26-1  QueueBackgroundInput 骨架头注：门范围表述勘正
  BS26-2  会话占用门：`op ∈ {click, move, scroll}` → `op ∉ {end, endDetailed}`
  BS26-3  BgInputSessionEngaged 上方注释「op3-5 门」勘正
  BS26-4  同函数注释「QueueBackgroundInput op3-5 入口」勘正

用法：
  python3 bgsess26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [BGSESS26-BATCH26-APPLIED]"

A1_OLD = '''// 失败 → reject lambda "invalid_target"）→ op3-5 会话 engaged 门（0x55b88-0x55bb0；
// [批次25 bginput25] 勘正：读的是 0xbc1a1 会话 engaged 位，已置 → reject
// "session_busy"，不置位）→ op 参量解析'''
A1_NEW = '''// 失败 → reject lambda "invalid_target"）→ 会话 engaged 门（0x55b88-0x55bb0；
// [批次25 bginput25] 勘正：读的是 0xbc1a1 会话 engaged 位，已置 → reject
// "session_busy"，不置位。[批次26 bgsess26] 勘正：除 op1/op2（end 族）外全体 op 都过
// 这道门，旧稿记成 op3-5）→ op 参量解析'''

A2_OLD = '''  // —— op3-5 会话 engaged 门（0x55b88-0x55bb0：sub w8,op,#3; cmn w8,#3; b.hi 跳过 →
  //    ldaprb [0xbc1a1]；非 0 → reject "session_busy"）——
  if ((op == BackgroundInputOperation::kClick || op == BackgroundInputOperation::kMove ||
       op == BackgroundInputOperation::kScroll) && BgInputSessionEngaged())
    return reject("session_busy");
'''
A2_NEW = '''  // —— 会话 engaged 门（0x55b88-0x55bb0）：sub w8,op,#3; cmn w8,#3; b.hi 跳过 —— w8 = op-3
  //    与 -3 做无符号比较，「大于 0xFFFFFFFD」即 op-3 ∈ {-2,-1}，只有 op1（kEnd）、op2（kEndDetailed）
  //    跳过；其余 op0（kBegin）与 op3-8 会话已置位即 reject "session_busy"（读 0xbc1a1 engaged
  //    位，不置位）。
  //    [批次26 bgsess26] 勘正：旧稿只给 op3-5 设门（把这条范围判断读成「op ≥ 3」）——op7 mouseDown
  //    在会话内进了 worker、以 invalid_target 失败，官方是入口即拒 session_busy（矩阵
  //    bg/session-mouseDownUp 四轮 stable）；op0 的第二次 begin 原先在 worker 内 BeginFocusLocked
  //    的门 2 拒绝，值面相同，本批一并挪到入口与官方同位。
  if (op != BackgroundInputOperation::kEnd && op != BackgroundInputOperation::kEndDetailed &&
      BgInputSessionEngaged())
    return reject("session_busy");
'''

A3_OLD = '''// [批次25 bginput25] 会话 engaged 读（QueueBackgroundInput op3-5 门，JS 线程调用）。'''
A3_NEW = '''// [批次25 bginput25] 会话 engaged 读（QueueBackgroundInput 会话门：op0 与 op3-8，JS 线程调用；
// [批次26 bgsess26] 旧注「op3-5 门」勘正）。'''

A4_OLD = '''// release 清 0（0x5ac20 stlrb wzr,[0xbc1a1]）、QueueBackgroundInput op3-5 入口
// acquire 读（0x55b9c .long 0x38bfc108 = ldaprb w8,[x8]，x8=0xbc1a1）。'''
A4_NEW = '''// release 清 0（0x5ac20 stlrb wzr,[0xbc1a1]）、QueueBackgroundInput 入口（op0 与 op3-8）
// acquire 读（0x55b9c .long 0x38bfc108 = ldaprb w8,[x8]，x8=0xbc1a1）。'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: bgsess26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[bgsess26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("BS26-1 骨架头注", A1_OLD, A1_NEW), ("BS26-2 会话占用门范围", A2_OLD, A2_NEW),
           ("BS26-3 engaged 读注释", A3_OLD, A3_NEW), ("BS26-4 入口注释", A4_OLD, A4_NEW))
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
