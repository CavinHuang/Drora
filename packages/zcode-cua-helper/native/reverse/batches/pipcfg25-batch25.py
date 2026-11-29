#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipcfg25 PiP 采集流配置对齐官方（批次 25，2026-11-24）——pipcfg25-batch25.py

发现方式：行为矩阵 C 层（解锁、机器空闲时跑）面板截图——`C/pip/start-legacy` 等 17 例 stable。
同一面 320×231 的面板：

  官方  内容满铺整块面板（亮像素包围盒 x[0,319] y[0,230]）
  我方  内容只有 x[21,298] y[12,211]（约 278×200），四周黑边——窗口阴影被一起采进了帧，
        再按 preserveAspectRatio 缩进面板

根因 [S]：官方 `-[ZcPipController buildVerifiedConfigurationForContentSize:sourceRect:]@0x7ec08`
（172 条）逐指令：

  cfg = [[SCStreamConfiguration alloc] init]                                      0x7ec50
  screen = [[self panel] screen]；nil → [NSScreen mainScreen]；仍 nil → 缩放取 1.0
                                                                                0x7ec5c-0x7eca c / 0x7ee40
  scale = MAX(screen.backingScaleFactor, 1.0)                                     0x7ecb4-0x7ecbc fmaxnm
  cfg.width  = MIN(ceil(contentSize.width  * scale), 2046.0)                      0x7ecc0-0x7ed00
  cfg.height = MIN(ceil(contentSize.height * scale), 1920.0)                      0x7ed04-0x7ed24
  cfg.showsCursor = NO                                                            0x7ed2c
  cfg.ignoreShadowsSingleWindow = YES                                             0x7ed38
  cfg.scalesToFit = YES                                                           0x7ed44
  cfg.preservesAspectRatio = NO                                                   0x7ed50
  cfg.shouldBeOpaque = NO                                                         0x7ed5c
  macOS 14.2+ → cfg.includeChildWindows = YES                                     0x7ed64-0x7ed84
  _sourceRectUseGlobal（+0xb60）置位且 srcRect 非 CGRectNull → cfg.sourceRect    0x7ed88-0x7ee14
  不设 queueDepth

我方修前：width/height 不乘 backingScaleFactor（Retina 上按点数采、发糊）、showsCursor=NO、
queueDepth=3（官方不设）、srcRect 非空就设 sourceRect；其余四项都没设（SCK 默认
ignoreShadowsSingleWindow=NO → 帧里带阴影；preservesAspectRatio=YES）。

修改（1 op）：
  PC25-2 `buildVerifiedConfigurationForContentSize:sourceRect:` 改官方形；其前以类扩展声明补四个
  setter（scalesToFit / preservesAspectRatio / shouldBeOpaque / includeChildWindows）

用法：
  python3 pipcfg25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPCFG25-BATCH25-APPLIED]"

OPS = [
    ("PC25-2 PiP 采集流配置改官方形",
     '''- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect {
  SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
  if (cfg == nil) return nil;
  [cfg setWidth:(int)contentSize.width];
  [cfg setHeight:(int)contentSize.height];
  [cfg setShowsCursor:NO];
  [cfg setQueueDepth:3];
  if (srcRect.size.width > 0 && srcRect.size.height > 0)
    [cfg setSourceRect:srcRect];
  return cfg;
}
''',
     '''// [批次25 pipcfg25] [S] 0x7ed38-0x7ed84 增选子（PiP 采集流配置用）。类扩展声明——
// SCStreamConfiguration 的 stub 接口在 pip_window.mm 与 waitstate_arc.mm 两个 TU 各有一份，不动它们。
@interface SCStreamConfiguration (PipCfg25)
- (void)setScalesToFit:(BOOL)s;
- (void)setPreservesAspectRatio:(BOOL)s;
- (void)setShouldBeOpaque:(BOOL)s;
- (void)setIncludeChildWindows:(BOOL)s;
@end

- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect {
  // [批次25 pipcfg25] [S] 官方 0x7ec08（172 条）逐指令，见补丁 docstring。
  // [E] C/pip/start-legacy 面板截图：修前我方内容只占 x[21,298] y[12,211]、四周黑边（帧里带窗口
  // 阴影），官方满铺 320×231。
  SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
  if (cfg == nil) return nil;
  NSScreen *screen = [[self panel] screen];
  if (screen == nil) screen = [NSScreen mainScreen];
  const CGFloat scale = screen != nil ? MAX(screen.backingScaleFactor, 1.0) : 1.0;
  [cfg setWidth:(int)std::min(std::ceil(contentSize.width * scale), 2046.0)];
  [cfg setHeight:(int)std::min(std::ceil(contentSize.height * scale), 1920.0)];
  [cfg setShowsCursor:NO];
  [cfg setIgnoreShadowsSingleWindow:YES];
  [cfg setScalesToFit:YES];
  [cfg setPreservesAspectRatio:NO];
  [cfg setShouldBeOpaque:NO];
  if (@available(macOS 14.2, *)) [cfg setIncludeChildWindows:YES];
  if (_sourceRectUseGlobal.load() && !CGRectIsNull(srcRect)) [cfg setSourceRect:srcRect];
  return cfg;
}
'''),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipcfg25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[pipcfg25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[pipcfg25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[pipcfg25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[pipcfg25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[pipcfg25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
