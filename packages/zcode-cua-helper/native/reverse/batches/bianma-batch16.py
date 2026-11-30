#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""码对收敛域（批次 16，2026-11-22）——bianma-batch16.py

零补丁交付（分级裁定 2026-11-22，先例=批次15 焦点宿主第 14 枚 abi-tag 豁免）。
六对同名异编码 block copy/destroy helper 双胞胎经本会话全证据链实测，均不可经
任务书机制『改块捕获布局/声明』收敛：

  a 旗 = 构建期 -fobjc-arc 编码位（同一源码仅切该旗即 e8_32c40↔ea8_32c40 精确
  翻转；-fobjc-weak / -fclang-abi-compat=15/16/17 / -x objective-c++ / 显式
  __strong 均不触发；双侧 12 个 helper 函数体逐指令一致=a 旗零语义绑定；沙箱
  翻旗致 MRC 单 TU 编译失败 20+ 错——MRC 为生成器登记的架构决策 :9487/:11979/
  :11274/:11818）。裁定：①-⑤ 共 10 枚登记「ARC 构建旗编码位架构豁免」。

  ⑥ c108/c111 = Zc→Drora 改名长度回声（c<N> 实测=ZTS 类型串 strlen+1，8 名
  全拟合；类名 ZcPipController(15)+ARC 微复现与官方 0x7e410 逐字节一致，
  DroraPipController(18)→c111）。canon v2 只归一 IZ59-[Zc→IZ62-[Drora 前缀、
  不归一 c 数字 → 结构性投影。裁定：⑥ 2 枚登记「canon v2 改名回声投影」移交
  整合员终盘度量二选一（canon v3 长度感知归一 / 投影面常驻登记）。禁回改 Zc* 名。

本脚本因此不修改目标文件任何字节（二次应用逐字节一致的平凡满足）。用法：

  python3 bianma-batch16.py <generate-mac-rebuilt.py>          # 验锚+确认零写入
  python3 bianma-batch16.py <generate-mac-rebuilt.py> --check  # 只验锚

锚=六载体现行内容 + 两条 MRC 哨兵（豁免重开条件 R1/R2 的在位证据）。任何锚
失配=基线前移，须按同名 .md §六 重验豁免依据后再动工。退出码：0=全锚在位；
1=锚失配；2=重开条件触发（binding.gyp 出现 ARC 旗）。
"""

import os
import sys

# (锚id, 期望出现次数, 现行内容)——2026-11-22 对 repo 生成器（mtime 10:07，
# sha256 见 .md §六）grep -cF 实测计数；④ 为前置声明(:4683)+定义(:19250)两处。
ANCHORS = [
    ("BM16-A1-OpenApplicationInBackgroundAsync", 1,
     "Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {"),
    ("BM16-A2-GhostVisibilityProbe", 1,
     "struct GhostVisibilityProbe {"),
    ("BM16-A3-VerifiedFallbackWindowQueryResult", 1,
     "struct VerifiedFallbackWindowQueryResult {"),
    ("BM16-A4-PublishGhostMove-decl+def", 2,
     "static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,"),
    ("BM16-A5-PasteboardBeginProvidedPaste", 1,
     "Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {"),
    ("BM16-A6-QueueBlockerState", 1,
     "struct QueueBlockerState {  // [S] 官方 Z59"),
    # MRC 哨兵：豁免重开条件 R1（整体迁移 ARC）/R2（多 TU 拆分）落地前须在位
    ("BM16-S1-MRC-sentinel-ProvidedPasteSession", 1,
     "~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）"),
    ("BM16-S2-MRC-sentinel-synthesize", 1,
     "retain/copy 属性 + @synthesize 显式绑 ivar（setter 旧值 release）"),
]


def check(target: str) -> int:
    try:
        with open(target, "rb") as f:
            data = f.read()
    except OSError as e:
        print(f"[bianma-batch16] 无法读取目标: {e}")
        return 1
    ok = True
    for anchor_id, expect, text in ANCHORS:
        n = data.count(text.encode("utf-8"))
        status = "OK" if n == expect else "FAIL"
        if n != expect:
            ok = False
        print(f"[{status}] {anchor_id}: {n}/{expect} :: {text[:64]}")
    # 重开条件探测：同目录 binding.gyp 若出现 ARC 旗，豁免依据失效
    gyp = os.path.join(os.path.dirname(os.path.abspath(target)), "binding.gyp")
    if os.path.exists(gyp):
        with open(gyp, "rb") as f:
            g = f.read()
        if b"-fobjc-arc" in g or b"CLANG_ENABLE_OBJC_ARC" in g:
            print("[REOPEN] binding.gyp 已含 ARC 旗——R1/R2 重开条件触发，"
                  "ARC 架构豁免失效，须按 .md §五 重裁")
            return 2
        print("[OK] binding.gyp 无 ARC 旗（MRC 架构在位）")
    return 0 if ok else 1


def main() -> int:
    args = [a for a in sys.argv[1:]]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if len(args) != 1:
        print(__doc__)
        return 1
    target = args[0]
    rc = check(target)
    if rc == 0 and not check_only:
        # 零补丁：不写入任何字节；本行即「应用」的全部副作用
        print(f"[bianma-batch16] 零补丁交付：{target} 未被修改（裁定 2026-11-22，"
              "10 枚 ARC 架构豁免 + 2 枚 canon 回声移交，详见同名 .md）")
    return rc


if __name__ == "__main__":
    sys.exit(main())
