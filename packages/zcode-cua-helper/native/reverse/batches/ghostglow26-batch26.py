#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghostglow26 幽灵光标光晕层位置勘正：(55,96) → (55,98)，与箭头尖点重合（批次 26，2026-11-26）
——ghostglow26-batch26.py

发现方式：定版 5db2f04d 的解锁屏 C 层里 ghost/move、move-frac、move-twice 三例 stable——位置
（ghostState.x/y）两侧相同，只有 ghostRenderPng 的 96×96 精灵图像素不同。把渲染图拆开量：

                    alpha 加权质心        不透明像素（箭头本体）      半透明像素（8 层光晕）
  官方              (53.556, 57.945)     274 px，逐行计数见下       (53.787, 58.211)
  我方修前          (53.559, 58.217)     274 px，**与官方逐像素相同** (53.725, 59.051)

箭头本体两侧完全一致，差的全在光晕：我方光晕低了约 0.84px（2.5 个图层单位）。换目标点、换采样时刻
（1000/1300/2000ms）偏移恒定，与动画相位无关。屏幕实截（screencapture -l，2× 设备像素）同样
可见：蓝色填充质心官方 (905.93, 610.41)，我方 (905.91, 611.14)。

## [S] 官方证据（BuildGroupLayers 光晕循环 0x5e374-0x5e4a0）

  5e378: mov  x26, #0x800000000000
  5e37c: movk x26, #0x4058, lsl #48          ; x26 = 0x4058800000000000 = **98.0**
  5e3c8: mov  x8, #0x800000000000
  5e3cc: movk x8, #0x404b, lsl #48           ; x8  = 0x404b800000000000 = 55.0
  5e3d0: fmov d0, x8 ; fmov d1, x26
  5e3dc: bl "_objc_msgSend$setPosition:"     ; glow.position = (55, 98)

光晕层的 bounds / anchorPoint 取自光标主层（bounds (0,0,128,128)、anchor (55/128, 98/128)），路径
同主层（尖点 (55,98)）。position=(55,98) 即光晕尖点与箭头尖点重合。旧注把 x26 誊成了
0x4058000000000000（= 96.0，丢了低 48 位），我方照 96 写，光晕整体低 2 个图层单位（×21/64 = 0.66pt）。

修改（2 op）：
  GG26-1  光晕层 setPosition (55,96) → (55,98)
  GG26-2  光晕注释里的常数勘正

用法：
  python3 ghostglow26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [GHOSTGLOW26-BATCH26-APPLIED]"

A1_OLD = '''    // bounds/anchor 继承、position=(55,96)（0x5e3c8-0x5e3dc：0x404b800000000000
    // /0x4058000000000000）、stroke=fill 色 alpha 1、fill=clear、lineWidth/opacity
'''
A1_NEW = '''    // bounds/anchor 继承、position=(55,98)（0x5e3c8-0x5e3dc：0x404b800000000000
    // /0x4058800000000000，光晕尖点与箭头尖点重合——[批次26 ghostglow26] 勘正：旧注把第二个常数
    // 誊成 0x4058000000000000=96，光晕整体低 2 个图层单位=0.66pt，渲染图半透明像素质心低 0.27px）、
    // stroke=fill 色 alpha 1、fill=clear、lineWidth/opacity
'''

A2_OLD = "      [glow setPosition:CGPointMake(55.0, 96.0)];\n"
A2_NEW = "      [glow setPosition:CGPointMake(55.0, 98.0)];  // [S] 0x5e3cc-0x5e3dc：x8=55 / x26=0x4058800000000000=98\n"


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: ghostglow26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[ghostglow26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("GG26-1 光晕注释常数", A1_OLD, A1_NEW), ("GG26-2 光晕 setPosition", A2_OLD, A2_NEW))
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
