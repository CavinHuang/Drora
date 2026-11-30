#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""双参站回归域（批次 16，2026-11-22）——shuangcan-batch16.py

任务=施工4·双参站回归：修复批次15 jiaodian #14 假绿——官方 0x42f34（92B）
make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*, 0> 双参站弱定义外联
发射。1 op。

【假绿根因】jiaodian-batch15 #14 已把 PerformAction 调用站改为显式模板实参形
（推导形与官方 mangled 一致），但单 TU -O3 下弱定义在调用站内联消除不独立发射；
其验收只看桶内"处置完成"未做双侧 mangled 名 join，报 missing=0 系假绿。

【修法（任务书二选一，实测取①）】
① 取地址 odr-use 发射锚（先例 kuaizhao15 kz15_um_find/kz15_up_reset）：used
  常量持 &std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>，
  数据重定位保活强制弱定义外联发射。沙箱实测：站以 t 符号独立发射@0x2c18
  （92B=官方 0x42f34-0x42f90 同尺寸），mangled 名与官方逐字节一致。
② noinline 薄包装：弃——包装器无法精确落在官方名上，发射即净增 ours-extra。

【实测账（nmdiff15.mjs v2 冻结口径，本域沙箱 /tmp/batch16-shuangcan）】
official-only 188 枚/49,704B → 187 枚/49,612B（−1=本枚，−92B）；
ours-extra 237 枚/62,812B → 237 枚/62,812B（canon 名级+mangled 级双重 diff 均
空=0 净增 0 消失）。验收=生成器自报 136 exports/136 implemented/0 placeholders
+ require 实测 Object.keys=136。PerformAction 旧形态（0x39894 bl 直连 ctor C1）
保持——单 TU -O3 内联决策非符号面，如实登记（站 0 bl 调用者，纯锚保活）。
锚本体为数据符号（s @0x90390），不入 canon t/T 度量面；零行为改变。

用法：
  python3 shuangcan-batch16.py <generate-mac-rebuilt.py>          # 应用
  python3 shuangcan-batch16.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
"""

import json
import sys

SENTINEL = "[shuangcan-batch16]"

OPS_META = json.loads(r"""

[{"id": "SC16-A-mu-guard2-anchor", "old": "// [S] 批次14 登记：官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>@\n// 0x42f34（92B）——本仓 PerformAction 站以同形 prvalue 调用承载（推导形一致），\n// 单 TU -O3 内联消除不独立发射；std 名字空间显式实例化在本工具链诊断\n//\"does not refer to a function template\"不可达（本批实验记录），登记移交。", "new": "// [S][shuangcan-batch16] 批次14 登记→批次16 收口：官方 make_unique<SyntheticFocusGuard,\n// int, PressFocusDiagnostics*>@0x42f34（92B）——PerformAction 站同形 prvalue 调用\n//（推导形与官方 mangled 一致）在单 TU -O3 下弱定义内联消除不独立发射；jiaodian\n// -batch15 #14 报 missing=0 系假绿（其验收未做双侧 mangled 名 join）。本批修法=\n// 机制①取地址 odr-use 发射锚（先例 kuaizhao15 kz15_um_find/kz15_up_reset）：used\n// 常量持函数地址，数据重定位保活强制弱定义外联发射；机制②noinline 薄包装弃——\n// 包装器无法精确落在官方名上，发射即净增 ours-extra。显式实例化路（jiaodian 批15\n// 实验诊断 \"does not refer to a function template\"）不经，取地址显式模板实参直接\n// 命名特化，绕开该诊断。锚本体为数据符号（非 t/T），不入 canon 度量面。\nnamespace { namespace shuangcan {\n__attribute__((used)) std::unique_ptr<SyntheticFocusGuard> (*const sc16_mu_guard2)(\n    int &&, PressFocusDiagnostics *&&) =\n    &std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>;\n} }"}]
""")

def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]
    try:
        text = open(target, encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {target}: {e}")
        return 2
    if text.count(SENTINEL) >= 1:  # 已应用（批内标记 1 处）
        print("已应用（检测到 shuangcan-batch16 标记）")
        return 0 if check_only else 3
    n_ok = 0
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
        if not check_only:
            text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if check_only:
        print(f"check OK: {n_ok}/{len(OPS_META)} ops 全命中")
        return 0
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {n_ok}/{len(OPS_META)} ops -> {target}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
