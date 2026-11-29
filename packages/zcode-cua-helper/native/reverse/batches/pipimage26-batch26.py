#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipimage26 PiP 图像视图 imageScaling 枚举值勘正：0 → 1 = NSImageScaleAxesIndependently（批次 26 第三轮，2026-11-26）
——pipimage26-batch26.py

发现方式：定版 361cb9d8 的解锁屏 C 层里 legacy 面板截图除关闭按钮外整面内容都不同——
start-legacy（320×230，15% 像素）、default-size / zero（360×240，29%）、tiny（24×18，65%）、
huge（1920×1080，61%）。按特征量位置（蓝色高亮条、Reset 按钮、不透明像素 bbox）：

                       官方                              我方修前
  360×240（源 600×432） 蓝条 x[234,347] 宽 114；两侧不留边   蓝条 x[229,334] 宽 106；左右各 13pt 透明带
                       x 方向 0.6=360/600、y 方向 0.5556=240/432（两轴独立）
  1920×1080             满铺 1920×1080（横向 3.2、纵向 2.5）  图像按 1200×864 原样画在中间（只缩不放）
  800×576               与源同比例 → 两侧内容一致           同左
即官方把截帧图像两轴独立拉伸填满图像视图；我方等比缩小、不放大。

## [S] 官方证据（createPanelForVerifiedMode: 0x74e5c-0x74ef4）

  74e5c: [ZcPipImageView initWithFrame:[contentView bounds]]
  74ea4: mov w2,#0x12 ; setAutoresizingMask:
  74ec8: mov w2,#0x1 ; setImageScaling:                  ← 1
  74eec: mov x2,#0x0 ; setImageAlignment:                ← 0（Center）
  全二进制 setImageScaling: 只有这一个调用点。

NSImageScaling（SDK NSCell.h）：
  NSImageScaleProportionallyDown = 0     // Scale image down if it is too large. Preserve aspect ratio.
  NSImageScaleAxesIndependently    = 1   // Scale each dimension to exactly fit destination.
  NSImageScaleNone                 = 2
  NSImageScaleProportionallyUpOrDown = 3
旧稿把官方立即数 1 抄成了 NSImageScaleProportionallyDown（=0）——枚举值记错一位。

图像视图收到的 NSImage 尺寸 = 截帧 CGImage 的像素宽高（0x807b4-0x80824：CGImageGetWidth/Height →
initWithCGImage:size:），所以 AxesIndependently 的效果就是把截帧铺满 360×240 / 1920×1080 / 24×18
的内容视图。

修改（2 op）：
  PI26-1  setImageScaling:NSImageScaleProportionallyDown → NSImageScaleAxesIndependently
  PI26-2  createPanel 头注里的「imageScaling 1(ProportionallyDown)」勘正

用法：
  python3 pipimage26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPIMAGE26-BATCH26-APPLIED]"

A1_OLD = "  [[self imageView] setImageScaling:NSImageScaleProportionallyDown];  // [S] 0x74ecc（1）\n"
A1_NEW = ("  // [批次26 pipimage26] [S] 0x74ec8 mov w2,#0x1：NSImageScaleAxesIndependently（NSCell.h：0=ProportionallyDown、\n"
          "  // 1=AxesIndependently、2=None、3=ProportionallyUpOrDown）。旧稿把立即数 1 抄成 ProportionallyDown（=0），\n"
          "  // 截帧等比缩小不放大——360×240 面板左右各留 13pt 透明带、1920×1080 面板图像只画 1200×864；\n"
          "  // 官方两轴独立拉伸铺满内容视图（NSImage 尺寸=截帧 CGImage 像素宽高，0x807b4-0x80824）。\n"
          "  [[self imageView] setImageScaling:NSImageScaleAxesIndependently];         // [S] 0x74ecc（1）\n")

A2_OLD = "//     → ZcPipImageView frame=bounds、autoresizing 0x12、imageScaling 1(ProportionallyDown)、\n"
A2_NEW = "//     → ZcPipImageView frame=bounds、autoresizing 0x12、imageScaling 1(AxesIndependently)、\n"


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipimage26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[pipimage26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("PI26-1 setImageScaling 枚举值", A1_OLD, A1_NEW), ("PI26-2 createPanel 头注勘正", A2_OLD, A2_NEW))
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
