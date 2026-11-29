#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""λ 双子族编号域+multiTU byref 重测（批次 22 D1，2026-11-23）——d1-lambdaordinal-batch22.py

任务=批次 22 D1「外联编号域专员」两域：
  域1 λ 双子族 14 枚（台账 multitu-form 桶，官方 $_17/$_18 七件套×2 vs 我方 $_11/$_12）：
    编号机理本批定谳（11 项受控实验+3 项最小复现+双侧组成考古，沙箱
    /tmp/batch22-d1）：OpenApp block-literal 双子族闭包号=ax TU「λ 模板实参
    mangling 事件」实例化级联序计数——非源序单调（RAP 宿主移入 OpenApp 后位仍
    +1；PCS 移文件头 −1；IIFE 删除反 +1；CAA 整函数跨位 ±0——七测在案），每
    事件=闭包类型名以模板实参进入任一实例化（std::function ctor/__func/New<>/
    NonBlockingCall/call_once_proxy/+λ used 槽），块字面量与直调 λ 不占池
    （T-C/E3r 双证）。本批 6 探针复加=官方号 $_17/$_18 逐字节复现（Q 系实验）
    ——但禁垫假块终裁（byref-batch16）维持，合成探针不入场。官方缺口 6 枚中
    仅 1 枚有官方组成锚（RunAccessibilityProbe 宿主官方在 ax TU@0x27a28），
    余 5 枚=官方不可见实例化抽取（官方源不可得，无锚可迁）——**域维持豁免**，
    重开条件见 md §六。
    本批施工面（官方锚定两 op，canon 零差、行为零差、编号 +1 收敛面）：
    A1/A2=RunAccessibilityProbe 宿主自 waitstate ARC TU 回迁 ax TU 官方位
    （0x27a28=HoldKeyGlobalAsync 0x25524 域后/Drag 前；gu-cabi 注记「face1
    拆分时按官方 TU 归属移位…并重算编号」落地；waitstate TU 隔离使命完成）；
    D=PBPP writeBlock 以 std::move 传参（官方 RunOnMainThreadSync<PBPP()::$0>
    按值形 IZ@0x4fb28——旧稿 lvalue 传参=IRZ 引用形名面差；单用途 move 语义
    零行为差，写后无第二引用点 grep 实证）。
  域2 multiTU byref 6 枚（.689/.690/.723/.724/.731/.732）：5-TU+SDK26.2+ARC
    落点重测=我方 1 对无编号（pip TU）vs 官方 10 符号（5 对：ax 2+pip 3），
    编号天花板 .689≈688 枚匿名实体维持——豁免不变，重开条件更新见 md §五。
用法：
  python3 d1-lambdaordinal-batch22.py <generate-mac-rebuilt.py>   # 应用
  python3 d1-lambdaordinal-batch22.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验收记录见 batches/d1-lambdaordinal-batch22.md。
"""

import json
import os
import sys

SENTINEL = "b22d1-lambdaordinal-APPLIED"
OPS_META = json.loads(r"""[
 {
  "id": "A1-waitstateTU移除RAP",
  "old": "__attribute__((used))\nstatic void RunAccessibilityProbe() {\n  // 官方 __ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication\n  //（0x27e70/468B——15 项 operator() 内联形态差族）。λ 体官方 468B 未逐指令\n  // 复刻 [I]：宿主收口发射=符号面收口，体=应用项谓词最小同义承载（零调用）。\n  auto pred = [](NSRunningApplication *app) __attribute__((noinline)) -> bool {\n    return app != nil && [[app bundleIdentifier] lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 0;\n  };\n  __attribute__((used)) static bool (*const kRunAccessibilityProbeKeep)(NSRunningApplication *) = +pred;\n  (void)kRunAccessibilityProbeKeep;\n}\n",
  "new": "// [b22d1-A] RunAccessibilityProbe 宿主已回迁 ax TU 官方位（见 Drag 前落位；\n// gu-cabi「face1 拆分时按官方 TU 归属移位」落地——本 TU 隔离使命完成）。\n"
 },
 {
  "id": "A2-axTU官方位落位（Drag前）",
  "old": "Napi::Value Drag(const Napi::CallbackInfo &info) {",
  "new": "// [b22d1-A] RunAccessibilityProbe 回迁 ax TU 官方位（宿主官方 0x27a28：\n// HoldKeyGlobalAsync 0x25524 域后/Drag 域前；λ $_0 官方 0x27e70）。原 waitstate\n// ARC TU 载体=b19 gu-cabi 编号隔离措施（防主 TU $_17/$_18 连带位移），批次 19\n// 5-TU 拆分后隔离使命完成，按官方 TU 归属回位。\n__attribute__((used))\nstatic void RunAccessibilityProbe() {\n  // 官方 __ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication\n  //（0x27e70/468B——15 项 operator() 内联形态差族）。λ 体官方 468B 未逐指令\n  // 复刻 [I]：宿主收口发射=符号面收口，体=应用项谓词最小同义承载（零调用）。\n  auto pred = [](NSRunningApplication *app) __attribute__((noinline)) -> bool {\n    return app != nil && [[app bundleIdentifier] lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 0;\n  };\n  __attribute__((used)) static bool (*const kRunAccessibilityProbeKeep)(NSRunningApplication *) = +pred;\n  (void)kRunAccessibilityProbeKeep;\n}\nNapi::Value Drag(const Napi::CallbackInfo &info) {"
 },
 {
  "id": "D-PBPP按值形IZ",
  "old": "  RunOnMainThreadSync(writeBlock);  // λ $_0 载体（前置定义，块体逐字同旧）",
  "new": "  RunOnMainThreadSync(std::move(writeBlock));  // [b22d1-D] 官方按值形 IZ（旧 lvalue 传参=IRZ 引用形名面差；写后无第二引用点，move 语义零行为差）"
 }
]""")

TAIL_OP = {
    "id": "W-尾部证人锚",
    "old": "# [b21-f1-ns-migrate-batch21-APPLIED] 匿名 ns 名形迁移域（批次 21 施工1·F1：",
    "new": ("# [b22d1-lambdaordinal-APPLIED] λ 双子族编号域+byref 重测批（批次 22 D1）：\n"
            "# A=RunAccessibilityProbe 回迁 ax TU 官方位（waitstate ARC TU 退役该载体）；\n"
            "# D=PBPP writeBlock 按值形（IRZ→IZ 名面收敛）。编号面：OpenApp block-literal\n"
            "# 双子族 $_11/$_12→$_12/$_13（RAP 池事件 +1）；canon 零差（A 两面双侧本就\n"
            "# join，D 面=block_invoke 被 canon measFilter 排除）；探针严格态 D(new,base)=0\n"
            "# ×4（119 格）；λ 14 枚维持豁免（缺口余 5=官方不可见实例化抽取，无锚可迁，\n"
            "# 机理 11 实验定谳见 batches/d1-lambdaordinal-batch22.md）；byref 6 枚豁免\n"
            "# 维持（重测：官方 10 符号/我方 1 对无编号，.689≈688 实体天花板不变）。\n\n"
            "# [b21-f1-ns-migrate-batch21-APPLIED] 匿名 ns 名形迁移域（批次 21 施工1·F1："),
}


def apply_or_check(path, ops, check_only, label):
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: {label} 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    n_ok = 0
    for i, op in enumerate(ops):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: {label} op {i} {op['id']} count={cnt} != 1")
            sys.exit(2)
        text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if not check_only:
        open(path, "w", encoding="utf-8").write(text)
    return n_ok


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    gen = args[0]
    if os.path.isfile(gen):
        t = open(gen, encoding="utf-8").read()
        if t.count(SENTINEL) >= 1:
            print(f"已应用（检测到 {SENTINEL} 标记）")
            sys.exit(0 if check_only else 3)
    ops = OPS_META + [TAIL_OP]
    n = apply_or_check(gen, ops, check_only, "gen")
    if check_only:
        print(f"check OK: gen {n}/{len(ops)} ops 按序全命中（批前形态）")
    else:
        print(f"applied gen {n}/{len(ops)} ops（b22d1-lambdaordinal λ 编号域+byref 重测）")


if __name__ == "__main__":
    main()
