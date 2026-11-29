#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""typepace25 键码字符逐字节拍（批次 25，2026-11-24）——typepace25-batch25.py

发现方式：测试靶 v3.3 原始事件日志（pressmod25 同批加的 --rlog）测打字节拍：
  typeTextToPid("=-+")  官方相邻键码字符 down 的间隔 15ms / 5ms，我方 0ms / 0ms
（"=-+" 三个字符都在官方的键码位图里，逐字符走键码 down/up 对，不走 unicode 批）。

[S] QueueTypeTextToPid 闭包 0x4680c 的键码分支：0x469f4/0x46a44 建 down（需 shift 时
SetFlags 0x20000）→ 0x46af8 建 up（同 flags）→ 0x46bec sleep_for(0x7a1200ns = 7.905ms)
→ 0x46c04 回循环头（含最后一个字符）。0x46b7c 起是事件创建失败时的错误路径：补发一枚
kc56 抬起（flags 0）再 sleep 0x5b8d80ns（6ms）+ 7.9ms——正常路径不走。

修改（1 op）：
  TP25-1 TypeTextToPidMixedUnits：每个键码字符 down/up 对之后 sleep 7.905ms。

用法：
  python3 typepace25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [TYPEPACE25-BATCH25-APPLIED]"

OLD = r'''    ok = PostKeyEventToPid(pid, kc, 0, shift, true, windowId) &&
         PostKeyEventToPid(pid, kc, 0, shift, false, windowId);
  }
  if (ok && !pending.empty()) {'''
NEW = r'''    ok = PostKeyEventToPid(pid, kc, 0, shift, true, windowId) &&
         PostKeyEventToPid(pid, kc, 0, shift, false, windowId);
    // [批次25 typepace25] [S] 0x46bec：每个键码字符的 down/up 对之后固定 sleep 0x7a1200ns
    //=7.905ms（含最后一个字符，随后回循环头）。[E] 测试靶原始事件日志：typeTextToPid("=-+")
    // 官方相邻字符 down 的间隔 15/5ms，我方修前 0/0ms。
    if (ok) std::this_thread::sleep_for(std::chrono::nanoseconds(0x7a1200));
  }
  if (ok && !pending.empty()) {'''

OPS = [("TP25-1 键码字符节拍", OLD, NEW)]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: typepace25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[typepace25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[typepace25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[typepace25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[typepace25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[typepace25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
