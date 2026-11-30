#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipcfg25b pipcfg25 的声明位置勘误（批次 25，2026-11-24）——pipcfg25b-batch25.py

pipcfg25 把 `@interface SCStreamConfiguration (PipCfg25) … @end` 直接放在了
`buildVerifiedConfigurationForContentSize:sourceRect:` 前面——那里已经在控制器的 `@implementation`
里面，编译报 `missing '@end'`（pip_window.mm:4570）。本补丁：

  PB25-1 把类别声明从方法前删掉（方法体不动）；
  PB25-2 在 pip_window.mm 自己的 `SCStreamConfiguration` stub 接口之后补类扩展声明。该 stub 接口
        在 pip_window.mm 与 waitstate_arc.mm 两个 TU 里逐字相同，锚不能直接用它：先定位 pip_window.mm
        独有的一行（`#include <CoreMedia/CMSampleBuffer.h>…`），再在其后找第一处 stub 接口尾部。

用法：
  python3 pipcfg25b-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPCFG25B-BATCH25-APPLIED]"

CATEGORY = '''// [批次25 pipcfg25] [S] 0x7ed38-0x7ed84 增选子（PiP 采集流配置用）。类扩展声明——
// SCStreamConfiguration 的 stub 接口在 pip_window.mm 与 waitstate_arc.mm 两个 TU 各有一份，不动它们。
@interface SCStreamConfiguration (PipCfg25)
- (void)setScalesToFit:(BOOL)s;
- (void)setPreservesAspectRatio:(BOOL)s;
- (void)setShouldBeOpaque:(BOOL)s;
- (void)setIncludeChildWindows:(BOOL)s;
@end

'''

UNIQUE_LINE = "#include <CoreMedia/CMSampleBuffer.h>  // CMSampleBuffer 三符号（同批直链）\n"
IFACE_TAIL = "- (void)setQueueDepth:(int)d;\n- (void)setSourceRect:(CGRect)r;\n@end\n"
# 注意：替换的是整个 IFACE_TAIL（含 setQueueDepth: / setSourceRect: 两行 + @end），所以 EXTENSION
# 必须把这两行原样带回——第一版漏了，pip_window.mm 的 stub 接口丢了 setSourceRect: 直接编不过。
EXTENSION = '''- (void)setQueueDepth:(int)d;
- (void)setSourceRect:(CGRect)r;
@end
// [批次25 pipcfg25] [S] 0x7ed38-0x7ed84 增选子（PiP 采集流配置用；类扩展声明须在本 TU 的主接口之后）
@interface SCStreamConfiguration ()
- (void)setScalesToFit:(BOOL)s;
- (void)setPreservesAspectRatio:(BOOL)s;
- (void)setShouldBeOpaque:(BOOL)s;
- (void)setIncludeChildWindows:(BOOL)s;
@end
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipcfg25b-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[pipcfg25b-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    if src.count(CATEGORY) != 1:
        bad.append(f"PB25-1 类别声明块命中 {src.count(CATEGORY)} 次（需 1）")
    if src.count(UNIQUE_LINE) != 1:
        bad.append(f"PB25-2 pip_window 独有行命中 {src.count(UNIQUE_LINE)} 次（需 1）")
    else:
        i = src.index(UNIQUE_LINE)
        j = src.find(IFACE_TAIL, i)
        if j < 0:
            bad.append("PB25-2 独有行之后找不到 stub 接口尾部")
        elif src.count(IFACE_TAIL) != 2:
            bad.append(f"PB25-2 stub 接口尾部全库命中 {src.count(IFACE_TAIL)} 次（需 2：pip + waitstate）")
    if bad:
        print("[pipcfg25b-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print("[pipcfg25b-batch25] --check 通过（类别声明块唯一；独有行唯一；其后第一处 stub 接口尾部可定位，未写入）")
        return 0
    out = src.replace(CATEGORY, "")
    i = out.index(UNIQUE_LINE)
    j = out.find(IFACE_TAIL, i)
    out = out[:j] + EXTENSION + out[j + len(IFACE_TAIL):]
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print("[pipcfg25b-batch25] 应用 PB25-1 删方法前的类别声明块")
    print("[pipcfg25b-batch25] 应用 PB25-2 stub 接口后补类扩展声明")
    print(f"[pipcfg25b-batch25] 应用完成：2 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
