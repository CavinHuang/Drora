#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipframe26 PiP 面板三处勘正：legacy 截帧带进了窗口阴影、verified 请求宽高被抬到下限、取整方式（批次 26，2026-11-26）
——pipframe26-batch26.py

发现方式：定版 5db2f04d 的解锁屏 C 层 70 例判出 16 例 stable，其中 PiP 面板两类：

  ① 几何相同、像素不同（start-legacy / default-size / deadWid、dismiss-flow、enabled-gate、
     stack-two-groups、interaction-ready-timeline）：中立截图里我方内容只占 x[20,299] y[10,211]
    （280×202），四周黑边；官方满铺 320×230。蓝条宽度我方 87px、官方 101px（源宽 188pt）。
  ② verified / composite 异步启动面板尺寸不同：请求 (320,230)，官方面板 319×230，我方 333×240。

## [S] 官方证据

① legacy 截帧 0x73f88-0x73fbc（CVDisplayLink 块内静态局部函数指针，blr x22）：
     CGRectNull 走 d0–d3（HFA），整型参依次 x0=listOption=0x8（kCGWindowListOptionIncludingWindow）、
     x1=windowId、x2=imageOption=**0x1 = kCGWindowImageBoundsIgnoreFraming**。
   旧稿第四参写成 kCGWindowImageNominalResolution（0x10），把窗口阴影一并截进帧里，等比缩小后
   内容缩成 280×202。旧注「（0x8/0x1）」记对了数，常量名写错。

② startWithVerifiedWindow: 0x81e84-0x81ea8：
     mov w8,#0x168 ; cmp w26,#0 ; csel w2, w26, w8, gt → setRequestedWidth:
     mov w8,#0xf0  ; cmp w25,#0 ; csel w2, w25, w8, gt → setRequestedHeight:
   即「入参 > 0 才取入参，否则 360 / 240」。旧稿写成 MAX(w,360) / MAX(h,240)：320×230 被抬到
   360×240，createPanel 按源窗口宽高比（600:432）等比收敛成 333×240。官方 320×230 → 319×230。
   同类的 startWithVerifiedWindowId:（0x81a7c-0x81aa0）旧稿本来就是 (w > 0) ? w : 360，两处不一致。

③ 取整：三处面板尺寸收敛（legacy 0x814c0/0x814d0、identity 0x81afc/0x81b18、geometry sync
   0x7f2d8/0x7f2e8、verified 0x81f0c/0x81f28）官方都是 frinta（四舍五入、.5 远离零）接 fmaxnm。
   旧稿 rint()（.5 取偶，随浮点环境），仅在乘积恰为 x.5 时差 1；同批一并改成 round()。
   verified 的头注把 frinth/frinta 写成了「frinth」，一并勘正。

修改（6 op）：
  PF26-1  legacy 截帧 imageOption → kCGWindowImageBoundsIgnoreFraming
  PF26-2  verified 请求宽高 → (w > 0) ? w : 360 / (h > 0) ? h : 240
  PF26-3  verified 头注两处表述勘正
  PF26-4  六处 fmax(rint(…)) → fmax(round(…))
  PF26-5  identity 头注「max(rint(f·scale),1)」→ round
  PF26-6  verified 头注「frinth」→ frinta

用法：
  python3 pipframe26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPFRAME26-BATCH26-APPLIED]"

A1_OLD = '''      CGImageRef img = createImage(CGRectNull, kCGWindowListOptionIncludingWindow,  // [S] 0x73f88-0x73fbc（0x8/0x1）
                                   (CGWindowID)[ctl windowId],
                                   kCGWindowImageNominalResolution);
'''
A1_NEW = '''      CGImageRef img = createImage(CGRectNull, kCGWindowListOptionIncludingWindow,  // [S] 0x73f88-0x73fbc（0x8/0x1）
                                   (CGWindowID)[ctl windowId],
                                   // [批次26 pipframe26] [S] 第四参官方是 0x1 = kCGWindowImageBoundsIgnoreFraming
                                   //（x2），旧稿写成 kCGWindowImageNominalResolution（0x10）：帧里带进了窗口阴影，
                                   // 等比缩小后内容只占 280×202、四周黑边；官方满铺。
                                   kCGWindowImageBoundsIgnoreFraming);
'''

A2_OLD = '''  [self setRequestedWidth:MAX(w, 360)];                    // [E] 0x168
  [self setRequestedHeight:MAX(h, 240)];                   // [E] 0xF0
'''
A2_NEW = '''  // [批次26 pipframe26] [S] 0x81e84-0x81ea8：mov w8,#0x168 ; cmp w26,#0 ; csel w2,w26,w8,gt——
  // 入参 > 0 才取入参，否则 360 / 240。旧稿写成 MAX(w,360) / MAX(h,240)，320×230 被抬到 360×240，
  // createPanel 按源窗口宽高比收敛成 333×240（官方 319×230）。
  [self setRequestedWidth:(w > 0) ? w : 360];              // [S] 0x81e84-0x81e94 csel gt
  [self setRequestedHeight:(h > 0) ? h : 240];             // [S] 0x81e98-0x81ea8 csel gt
'''

A3_OLD = "// requestedWidth=max(w,0x168)/requestedHeight=max(h,0xF0) → [scWindow frame] 等比宽高"
A3_NEW = "// requestedWidth=(w>0?w:0x168)/requestedHeight=(h>0?h:0xF0) → [scWindow frame] 等比宽高"

A5_OLD = "// width/height=max(rint(f·scale),1)）→ createPanelForVerifiedMode:YES → CVDisplayLink 链"
A5_NEW = "// width/height=max(round(f·scale),1)，frinta）→ createPanelForVerifiedMode:YES → CVDisplayLink 链"

A6_OLD = "// round、下限 1——frinth/fmaxnm/fcvtzs 链）"
A6_NEW = "// round（frinta）、下限 1——frinta/fmaxnm/fcvtzs 链）"


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipframe26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[pipframe26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = [
        ("PF26-1 legacy 截帧 imageOption", A1_OLD, A1_NEW, 1),
        ("PF26-2 verified 请求宽高", A2_OLD, A2_NEW, 1),
        ("PF26-3 verified 头注请求宽高", A3_OLD, A3_NEW, 1),
        ("PF26-4 六处 rint → round", "fmax(rint(", "fmax(round(", 6),
        ("PF26-5 identity 头注取整", A5_OLD, A5_NEW, 1),
        ("PF26-6 verified 头注 frinth", A6_OLD, A6_NEW, 1),
    ]
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 {c}）" for n, a, _, c in ops if src.count(a) != c]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    for _, a, b, _ in ops:
        out = out.replace(a, b)
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    for n, _, _, _ in ops:
        print(f"{tag} 应用 {n}")
    print(f"{tag} 应用完成：{len(ops)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
