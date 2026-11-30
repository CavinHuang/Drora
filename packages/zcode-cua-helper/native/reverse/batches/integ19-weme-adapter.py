#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""整合适配层 2（批次 21 arc-weme × duotu 组合，整合员轮 2026-11-22）——integ19-weme-adapter.py

背景：arc-weme-batch21 的 WM03（--verify 扩三文件门）锚=duotu-split 批前的双文件
verify 门文本；duotu 已将其整替为 N 文件循环门 → WM03 逐字应用实测 count=0
（/tmp/integ19 实录）。本适配承载 WM03 的意图（weme ARC TU 进 --verify 门+写盘）
=DUOTU_FILES 增第 7 元组；另将 GY01 插入的 weme 目标 -isysroot 由动态 xcrun 解析
钉扎为 sdk262 同款探测串（批次 20 钉扎既定口径：编译/链接双轨确定性+xcode-select
漂移免疫；GY01 原文=批次 20 组合前形态）。

用法（前置=duotu-split+gu-cabi+integ19-adapter+sdk262+arc-weme WM01/02/04+GY01 已应用）：
  python3 integ19-weme-adapter.py <reverse-dir>           # 应用
  python3 integ19-weme-adapter.py <reverse-dir> --check   # 验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
"""

import os
import sys

SENTINEL = "[integ19-weme-adapter]"

PROBE = (
    "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/"
    "Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\"$S\\\" ]; then echo \\\"$S\\\"; "
    "else echo \\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S "
    "(no silent fallback; install Xcode 26.2 SDK or revert the pin per "
    "batches/batches/sdk262-pin-batch20.py-batch19.md)\\\" >&2; exit 2; fi)"
)

WM03A_OLD = '''    ("src/ax_native_mac_waitstate_arc.mm", out_arc),
]'''
WM03A_NEW = '''    ("src/ax_native_mac_waitstate_arc.mm", out_arc),
    # [integ19-weme-adapter] arc-weme WM03 意图承载：weme ARC TU 进 N 文件门+写盘
    #（WM03 原锚=批前双文件门，duotu N 文件门整替后 count=0——意图等价落位）。
    ("src/ax_native_mac_weme_arc.mm", out_weme),
]'''

GYPIN_OLD = '''                "-isysroot",
                "<!(xcrun --sdk macosx --show-sdk-path)",
                "-fobjc-arc"'''
GYPIN_NEW = '''                "-isysroot",
                "''' + PROBE + '''",
                "-fobjc-arc"'''


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    args = [a for a in argv if not a.startswith("--")]
    if len(args) != 1:
        print(__doc__)
        return 2
    root = args[0]
    gen_path = os.path.join(root, "generate-mac-rebuilt.py")
    gyp_path = os.path.join(root, "binding.gyp")
    gen = open(gen_path, encoding="utf-8").read()
    gyp = open(gyp_path, encoding="utf-8").read()
    if gen.count(SENTINEL) >= 1:
        print(f"已应用（检测到 {SENTINEL} 标记）")
        return 0 if check_only else 3
    for label, text, pat in (("WM03A", gen, WM03A_OLD), ("GYPIN", gyp, GYPIN_OLD)):
        cnt = text.count(pat)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {label} count={cnt} != 1")
            return 2
    if check_only:
        print("check OK: 双锚唯一（DUOTU_FILES 第 7 元组位+weme 目标 -isysroot 钉扎位）")
        return 0
    gen = gen.replace(WM03A_OLD, WM03A_NEW, 1)
    gyp = gyp.replace(GYPIN_OLD, GYPIN_NEW, 1)
    open(gen_path, "w", encoding="utf-8").write(gen)
    open(gyp_path, "w", encoding="utf-8").write(gyp)
    import json
    json.loads(gyp)  # binding.gyp 仍为合法 JSON
    print("applied: WM03 意图承载（DUOTU_FILES 第 7 文件）+ weme 目标 -isysroot 钉扎（sdk262 同款）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
