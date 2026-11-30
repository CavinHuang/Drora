#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghostmotion26 光标运动数学按官方指令对齐三处（批次 26 第四轮，2026-11-26）——ghostmotion26-batch26.py

发现方式：矩阵里偶发「x 末位差 1 ulp」——c26-all 的 clickRipple（120ms 采样落第 8 拍：官方 430.4063593052903、
我方 430.4063593052904，y 相同）、glide-sequence 第 7 拍（官方 407.49957568219526、我方 407.4995756821953）。
之前「56 拍位置逐位相同」是拿探针的 9 位小数输出比的，分辨不出 ulp 级差异。改用逐函数浮点指令对照
（/tmp/cua-parity/fncompare.py：官方 objdump 地址段 vs 我方符号行段，去地址、保留助记符+操作数）：

  函数                       官方/我方 浮点指令   结论
  Make                       4 / 4              一致（100/100 条）
  TangentAt / HeadingAt     14 / 14、26 / 26   一致（只有 fcsel 寄存器分配不同）
  SpeedAtFraction           17 / 17            一致
  GlideSecondsPerPoint      23 / 23            一致
  BuildMotionBezier         33 / 33            一致（乘法操作数交换、调度不同）
  PointAt                   15 / 16            **结合序不同**
  SampleAtDistance          50 / 48            退化分支朝向不同 + 内联 PointAt 同上
  MoveTo                    62 / 63            **fmaxnm vs fcmp+fcsel**
  Tick                       38 / 35            官方多一次冗余下界钳位，数值无影响

## [S] 官方证据

PointAt（0x70dd8-0x70e38）
  70df0: fsub d1, d1, d0            ; o = 1 - t
  70df4: fmul d2, d1, d1            ; o·o
  70df8: fmul d3, d1, d2            ; o³
  70dfc: fmul d4, d0, d4(t*t)       ; t²
  70e00: fmul d5, d0, d4            ; t³
  70e04: fmov d6, #3.0
  70e08: fmul d2, d2, d6            ; (o·o)·3
  70e0c: fmul d0, d0, d2            ; b1 = ((o·o)·3)·t
  70e10: fmul d1, d1, d6            ; o·3
  70e14: fmul d1, d4, d1            ; b2 = (t·t)·(o·3)
  70e1c-0x70e2c: fmul P1·b1 ; fmla P0·b0 ; fmla P2·b2 ; fmla P3·b3
我方修前：b1 = t·(o·(o·3))、b2 = t·(t·(o·3))（源码 3*o*o*t / 3*o*t*t 的左结合）。

SampleAtDistance 退化分支（0x7100c-0x7105c）：弧长 <= 0 时 pos=P3，切向 = (P2-P1)·0 + (P1-P0)·0 + (P3-P2)·3
  ——即 HeadingAt(1.0)（t=1 时 o=0 被编译器常量折叠）。旧稿写 HeadingAt(0)。

MoveTo 尾段（0x71600-0x7162c）
  71608: fcmp d0(maxGlide), #0.0 ; b.le
  71618: fmul d1, d5, d1          ; natural = 弧长 × 秒/点
  7161c: fmul d1, d3, d1
  71620: fdiv d0, d1, d0
  71624: fmov d1, #1.0 ; 71628: fmaxnm d1, d0, d1
我方修前 std::max 编译成 fcmp+fcsel（NaN 语义不同）。

修改（3 op）：
  GM26-1  PointAt 基函数 b1 / b2 结合序
  GM26-2  SampleAtDistance 退化分支 HeadingAt(0) → HeadingAt(1.0)（含头注勘正）
  GM26-3  MoveTo timeScale 的 std::max → std::fmax

用法：
  python3 ghostmotion26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [GHOSTMOTION26-BATCH26-APPLIED]"

A1_OLD = "  double b0 = o * o * o, b1 = 3 * o * o * t, b2 = 3 * o * t * t, b3 = t * t * t;\n"
A1_NEW = ("  // [批次26 ghostmotion26] [S] 官方 PointAt@0x70dd8 的基函数结合序：b1=((o·o)·3)·t（0x70df4 o*o → 0x70e08 *3 →\n"
          "  // 0x70e0c *t），b2=(t·t)·(o·3)（0x70dfc t*t → 0x70e10 o*3 → 0x70e14 相乘）。旧稿写成 3*o*o*t / 3*o*t*t，\n"
          "  // 结合序不同，逐拍位置在末位差 1 ulp（clickRipple 120ms：官方 430.4063593052903、我方 …04）。\n"
          "  double b0 = o * o * o, b1 = o * o * 3.0 * t, b2 = 3.0 * o * (t * t), b3 = t * t * t;\n")

A2_OLD = ("    // [S] 0x70f1c：弧长<=0 退化分支 pos=P3、heading=HeadingAt(0)；否则\n"
          "    // u=clamp(d/弧长) 后 PointAt/HeadingAt（线性映射，非真实弧长重参数化）\n"
          "    if (length <= 0) {\n"
          "      *pos = p3;\n"
          "      *heading = HeadingAt(0);\n"
          "      return;\n"
          "    }\n")
A2_NEW = ("    // [S] 0x70f1c：弧长<=0 退化分支 pos=P3、heading=HeadingAt(1)（[批次26 ghostmotion26] 勘正：官方\n"
          "    // 0x7100c-0x7105c 切向=(P2-P1)·0+(P1-P0)·0+(P3-P2)·3，即 t=1、o=0 被常量折叠；旧稿写成 0）；否则\n"
          "    // u=clamp(d/弧长) 后 PointAt/HeadingAt（线性映射，非真实弧长重参数化）\n"
          "    if (length <= 0) {\n"
          "      *pos = p3;\n"
          "      *heading = HeadingAt(1.0);\n"
          "      return;\n"
          "    }\n")

A3_OLD = "    timeScale = p.maxGlide > 0 ? std::max(natural / p.maxGlide, 1.0) : 1.0;\n"
A3_NEW = ("    // [批次26 ghostmotion26] [S] 0x71628 是 fmaxnm（std::fmax）；旧稿 std::max 编译成 fcmp+fcsel，\n"
          "    // NaN 入参时结果不同（fmaxnm 取 1.0，fcsel mi 留 NaN）。\n"
          "    timeScale = p.maxGlide > 0 ? std::fmax(natural / p.maxGlide, 1.0) : 1.0;\n")


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: ghostmotion26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[ghostmotion26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("GM26-1 PointAt 基函数结合序", A1_OLD, A1_NEW), ("GM26-2 SampleAtDistance 退化分支朝向", A2_OLD, A2_NEW),
           ("GM26-3 MoveTo fmaxnm", A3_OLD, A3_NEW))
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
