#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""jpegq25 JPEG 截图默认质量 0.55 → 0.6（批次 25，2026-11-25）——jpegq25-batch25.py

发现方式：B 层 `clickElementAtPoint/btn-shot-jpeg` stable。两份 JPEG 逐段比对：JFIF / Exif / ICC /
SOF0（1200×864）/ 四张 Huffman 表逐字节相同，只有两张 DQT 量化表不同——官方 126,750B，我方
118,754B。用 ImageIO 对同一张图扫质量值：0.55 的量化表与我方截图逐值相同，0.6 的与官方逐值相同。

[S] 官方两处立即数：
  ClickElementAtPoint 0xed10-0xed18：mov x8,#0x3333333333333333; movk x8,#0x3fe3,lsl#48 →
    0x3FE3333333333333 = 0.6 → fmov d0 → EncodeImage(env, cg, shotFormat, d0)（0xed28）
  CaptureWindowImage 0x14d90-0x14d98：同一立即数 → fmov d8（argc<3 的缺省质量）
我方两处代码都写成 0.55，而同处的注释引的正是 0x3fe3333333333333——誊写错误（0x3FE199999999999A 才是
0.55）。[E] 量化表对照覆盖 ClickElementAtPoint 一处；CaptureWindowImage 缺省质量只有 [S]。

修改（5 op，全是 0.55 → 0.6 的字面替换与注释同步）。

用法：
  python3 jpegq25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [JPEGQ25-BATCH25-APPLIED]"

OPS = [
    ("JQ25-1 CaptureWindowImage 注释",
     "// 0x14d80-0x14e60）同步形态复刻：argc<3 → quality=0.55（[S] 立即数\n",
     "// 0x14d80-0x14e60）同步形态复刻：argc<3 → quality=0.6（[S] 立即数\n"),
    ("JQ25-2 CaptureWindowImage 缺省质量",
     "  double quality = 0.55;  // [S] 0x14d94 默认\n",
     "  double quality = 0.6;  // [批次25 jpegq25] [S] 0x14d90-0x14d98 立即数 0x3fe3333333333333 = 0.6（旧稿 0.55 誊错）\n"),
    ("JQ25-3 ClickElementAtPoint 注释",
     "  // （0xecc8-0xecec，x4=#0x0）；得图 → EncodeImage(env, cg, shotFormat, 0.55)\n",
     "  // （0xecc8-0xecec，x4=#0x0）；得图 → EncodeImage(env, cg, shotFormat, 0.6)\n"),
    ("JQ25-4 ClickElementAtPoint 截图质量",
     "            const Napi::Value shotVal = EncodeImage(env, shot, shotFormat, 0.55);\n",
     "            // [批次25 jpegq25] [S] 0xed10-0xed18 立即数 0x3fe3333333333333 = 0.6（旧稿 0.55 誊错；\n"
     "            // [E] 量化表对照：0.6 与官方截图逐值相同）\n"
     "            const Napi::Value shotVal = EncodeImage(env, shot, shotFormat, 0.6);\n"),
    ("JQ25-5 EncodeImage 域注释",
     "// macOS14 门（0x3e5f0）与 quality 0.55 链保持批次 6 已验形态（本域不动）。\n",
     "// macOS14 门（0x3e5f0）与 quality 0.6 链保持已验形态（缺省质量见 jpegq25）。\n"),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: jpegq25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[jpegq25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[jpegq25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[jpegq25-batch25] --check 通过（5 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[jpegq25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[jpegq25-batch25] 应用完成：5 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
