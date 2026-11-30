#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghostpump26 停泵判定补上「且 alpha > 0」：ghostHide 之后位置冻结在隐藏那一拍（批次 26，2026-11-26）
——ghostpump26-batch26.py

发现方式：定版 5db2f04d 的解锁屏 C 层里三例 stable——ghost/hide-after-move、ghost/show-after-move-
then-hide：ghostMove → 600ms → ghostHide → 300ms 读状态，官方停在 (555.6189, 261.6044)，
我方停在 (553.0513, 261.0118)（离目标点更近）。把逐拍位置对到运动序列上：官方值 = 第 34/35 拍，
我方值 = 第 51–53 拍——两侧的运动方程完全相同（另用密集采样探针实测：56 拍、每拍 x/y 两侧逐位
相同、间隔都是 16ms），差的是**隐藏之后还走不走**。经矩阵宿主重放 hide-after-move：

  官方  hide 前 36 拍，hide 后 0 次变化（停在 (901.645, 600.380)）
  我方  hide 前 37 拍，hide 后又变 18 次（一直走到终点 (900,600)）

## [S] 官方证据（停泵判定，9 处内联同式；hide 副本 0x62b3c-0x62c90）

  ① 逐组：ldp d1,d2,[g+0x140]（idle/occlusion alpha）; fmul; fcmp d1, 0.004; b.gt 不停
  ② 逐组：ldrb w12,[g+0xb8]; tbnz #0 → 0x62b88（moving）
          ldrb w12,[g+0xd0]; cmp #1; b.eq 0x62b88（settling）
     0x62b88: ldp d0,d1,[g+0x140]; fmul; fcmp d0, #0.0; b.gt 不停
     即 moving ‖ settling **且** idle×occl > 0.0 才保持泵运行。
  ③ actionKind(+0x180)≠0 → 不停；④ pumpInited / pumpUsers>0 / !running；⑤ controllerHold /
     pendingFx>0；⑥ uv_timer_stop + running=0。

九处（pump_release 0x5d15c、end_action_session 0x61ab8、remove_session 0x603fc、focusRect 块
0x628e4、hide 0x62b3c、HideGroup 0x62db4、ripple 块 0x6ffcc、IdleScanTimer 0x70540）结构逐一对过。
旧稿把②写成「moving ‖ settling 即不停」，漏了 alpha > 0：HideGroup 把两个 alpha 清零后，官方的
移动中组不再保持泵，泵停、Tick 不再跑，位置冻结（animating 位仍是真）；我方泵照转。

说明：停泵判定在 HideGroup 尾部就会跑一次（每组一次），所以 ghostHide 的第一组 HideGroup 之后泵即停。

修改（2 op）：
  GP26-1  GhostStopPumpIfIdle 的保持条件拆成官方的两段循环
  GP26-2  函数头注①的表述勘正

用法：
  python3 ghostpump26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [GHOSTPUMP26-BATCH26-APPLIED]"

A1_OLD = '''static void GhostStopPumpIfIdle() {
  bool keep = false;
  for (const auto &kv : g_ghostGroups) {
    const GhostGroup &g = *kv;
    if (g.idleAlpha * g.occlusionAlpha > 0.004 || g.motion.moving || g.motion.settling) {
      keep = true;
      break;
    }
  }
'''
A1_NEW = '''static void GhostStopPumpIfIdle() {
  bool keep = false;
  // [批次26 ghostpump26] [S] 官方 9 处内联同式，两段循环（hide 副本 0x62b3c-0x62bc0）：
  //   ① 逐组 idle×occl > 0.004 → 不停（0x62b60-0x62b7c）；
  //   ② 逐组 moving(+0xb8 bit0) ‖ settling(+0xd0)==1 **且** idle×occl > 0.0 → 不停
  //     （0x62ba8 tbnz / 0x62bb0 cmp #1 → 0x62b88：ldp [g+0x140]; fmul; fcmp #0.0; b.gt）。
  // 旧稿把②写成「moving ‖ settling 即不停」，漏了 alpha > 0：HideGroup 把 alpha 清零后我方泵照转，
  // 光标动画在隐藏后继续走到目标点；官方泵停、位置冻结在隐藏那一拍（hide-after-move：官方停在第
  // 36 拍，我方又走了 18 拍到终点）。
  for (const auto &kv : g_ghostGroups) {
    const GhostGroup &g = *kv;
    if (g.idleAlpha * g.occlusionAlpha > 0.004) {
      keep = true;
      break;
    }
  }
  if (!keep) {
    for (const auto &kv : g_ghostGroups) {
      const GhostGroup &g = *kv;
      if ((g.motion.moving || g.motion.settling) && g.idleAlpha * g.occlusionAlpha > 0.0) {
        keep = true;
        break;
      }
    }
  }
'''

A2_OLD = "// ①任一组 idle×occl>0.004 或 moving||settling → 不停；②否则任一组 actionKind!=0"
A2_NEW = "// ①任一组 idle×occl>0.004，或 moving||settling 且 idle×occl>0 → 不停；②否则任一组 actionKind!=0"


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: ghostpump26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[ghostpump26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("GP26-1 保持条件两段循环", A1_OLD, A1_NEW), ("GP26-2 头注①勘正", A2_OLD, A2_NEW))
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
