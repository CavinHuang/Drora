#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""块码/byref 豁免登记域（批次 16，2026-11-22）——byref-batch16.py

任务=施工3·块码补齐：A=短码块 5 对 10 枚（copy/destroy helper）+B=byref .NNN
3 对 6 枚。本批终裁=全 16 枚豁免申请（零施工，生成器零语义改动——仅尾部登记
标记 1 枚，与其他批次 RIZHI14/SHOUWEI15 标记同惯例）。

【A 部裁定：ARC 旗门（a 旗）逐枚不可达，全 10 枚豁免申请】
目标 10 枚名前缀均含 `a`（ea8_）：clang CGBlocks.cpp getCopyDestroyHelperFuncName
的 `a`=ObjCAutoRefCountExceptions，需 -fobjc-arc TU；s/w 捕获码同为 ARC 专属。
本会话独立复核 [T]（/tmp/blktest/t1-t4.mm，Apple clang 17.0.0）：
  - MRC 单 strong id 捕获 → e8_32o；+(-fobjc-arc) → ea8_32s（官方①对名逐字节复现）；
  - ARC 下 weak→ea8_32w（②）、三 strong→ea8_32s40s48s（③）、strong+weak→
    ea8_32s40w（④）、block+__block→ea8_32b40r/ea8_32s40r（⑤官方不对称双名复现）；
  - MRC 下同源 → e8_32b40r/e8_32b40r（对称、无 a）——⑤即翻 #if 也不收敛；
  - MRC 显式 __attribute__((objc_ownership(strong))) → 仍 e8_32o（声明级不可达）；
  - 单 -fobjc-arc-exceptions → unused argument，仍 e8_32o。
同仓终裁先例=batches/buhuo-batch15.md 台账二行 33/38/39/40/44/45/58/59/60/61
（全部 ✗旗门）+取证③（a=ObjCAutoRefCountExceptions；全文件 ARC=631 error/约
330 行，跨批行为面决策非本域权限，gongren-batch14 §3.1 定谳同源，移交方案师
裁定=§五.1 专项「ARC 迁移批」）。本任务书 A 部机制预设「改捕获集合即可成短码」
与该终裁矛盾：实测我方③宿主块捕获集合已在位同构（releaseVerified 三元
o@32/o@40/o@48=官方 s/s/s 同偏移，helper=e8_32o40o48o vs 官方 ea8_32s40s48s），
差距纯为编译旗——按同仓终裁从先，逐枚豁免申请，不强造假块。

【B 部裁定：byref .NNN 6 枚豁免确认（复核维持）】
buhuo-batch15.md 取证⑤终裁：clang 匿名实体 TU 序号，TU 全序重排不可局造
（gongren §3.2「TU 序号差」先例天花板，另有 a 旗门）。本会话复核实测留档：
  - 官方 byref 全库 10 枚=2 无编号对（0x4fb10/0x4fb24、0x89dd8/0x89de4）+
    3 编号对（.689/.690、.723/.724、.731/.732）；我方=1 无编号对
    （0x262b4/0x262e0，Set 语义吸收官方 4 枚无编号，canon ouronly=0）。
  - 同宿主编号差实证：CaptureWindowImageViaSCEjdi block_invoke 官方
    .478/.480/.482（4 TU 结构之 TU-B 序）vs 我方 .1620/.1623/.1625（单 TU）。
  - 可局造性排查：.NNN=同 TU 同基名实体计数序；伪造 .689 须先垫 688 枚
    byref 实体（假块铁律禁止）且掀翻全 TU 匿名实体序（现匹配 .1620 族回归
    风险）——无可局造路径，豁免维持。
  - 官方 4 TU 分序佐证：编号族 .173-.177（TU-A）与 .478-.482+.689-.732（TU-B）
    两族并存；我方单 TU 一族至 .1625。

【回归断言（本批零语义改动，实测）】沙箱演练 official-only 188/49,704B、
ours-extra 237/62,812B 与基线逐枚一致（missing.txt/extra.txt 双 diff 空），
无编号 byref 4 枚维持吸收态（不在 official-only）。

用法：
  python3 byref-batch16.py <generate-mac-rebuilt.py>          # 应用（登记标记）
  python3 byref-batch16.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用（证人在位）退出 0；锚缺失/不唯一退出 2。
"""

import sys

SENTINEL = "[BYREF16-APPLIED]"

# 登记 op：生成器尾部标记（与 RIZHI14/SHOUWEI15 同位惯例）。零语义改动——
# python 注释位于 sys.exit(main()) 之后死区，不影响生成产物。
OPS_META = [
    {
        "id": "BYREF16-REG-tail-marker",
        "old": "# [SHOUWEI15-APPLIED] 形态收尾域批次15：formdiff 13→0+Set×2 消+l 收敛+os_log 9→13",
        "new": (
            "# [SHOUWEI15-APPLIED] 形态收尾域批次15：formdiff 13→0+Set×2 消+l 收敛+os_log 9→13\n"
            "\n"
            "# [BYREF16-APPLIED] 块码/byref 豁免登记域批次16：A 部短码块 5 对 10 枚\n"
            "# （ea8_32s/32w/32s40s48s/32s40w/32b40r+32s40r）+B 部 byref .NNN 3 对 6 枚\n"
            "# （.689/.690、.723/.724、.731/.732）全 16 枚豁免申请——a 旗门（-fobjc-arc\n"
            "# TU 专属，buhuo15 台账二同款终裁+本会话 /tmp/blktest t1-t4 复核）+TU 匿名实体\n"
            "# 序号天花板（gongren §3.2 先例）。零语义改动；豁免证据链与逐枚甄别表见\n"
            "# batches/byref-batch16.md；解锁=方案师专项「ARC 迁移批」（buhuo §五.1）。"
        ),
    }
]

# 证人锚（豁免前提在位性——失配=豁免前提变动须重验，含 --check 且已应用态）：
# ①⑤宿主 PipRunOnMainSync 双形态开关（官方 helper 形态 dispatch_sync 死锁门）；
# ③宿主 releaseVerified 三元捕获块（捕获集合已在位同构=纯旗差实证）。
WITNESSES = [
    ("W1-piprunt-onmainsync-dualform", "#if defined(DRORA_PIP_HOST_HELPER)"),
    (
        "W2-releaseverified-3cap-block",
        "  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n"
        "    [cfg release];\n"
        "    [filter release];\n"
        "    [win release];\n"
        "  });",
    ),
]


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
    applied = text.count(SENTINEL) >= 1
    # 证人锚恒验（豁免前提在位性；失配=2 须重验，不静默放行）
    for wid, pat in WITNESSES:
        cnt = text.count(pat)
        if cnt != 1:
            print(f"WITNESS-FAIL: {wid} count={cnt} != 1（豁免前提变动，须重验）")
            return 2
    if applied:
        print("已应用（检测到 byref-batch16 标记，证人锚全在位）")
        return 0 if check_only else 3
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
        if not check_only:
            text = text.replace(op["old"], op["new"], 1)
    if check_only:
        print(f"check OK: {len(OPS_META)}/{len(OPS_META)} ops + "
              f"{len(WITNESSES)}/{len(WITNESSES)} witnesses 全命中（未应用态）")
        return 0
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {len(OPS_META)}/{len(OPS_META)} ops + witnesses {len(WITNESSES)} -> {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
