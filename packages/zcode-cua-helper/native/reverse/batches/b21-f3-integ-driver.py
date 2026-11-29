#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""b21-f3 整合适配驱动（整合员·第九十一轮，2026-11-23）——/tmp/batch21-integ/f3-integ-driver.py

背景：b21-f1/f2/f3/f4 四补丁各自对第九十轮 pristine 基线演练，串行组合存在两族
互斥（本轮 /tmp/batch21-integ 实测）：
  ① F1 应用后 F3 op47 C13b 锚 count=0（F1 R1 已将 DroraBgInputOp 全局改名
     BackgroundInputOperation）；且 F1 S1 已将 bg TU 整域包入匿名 ns，F3 C13 自带
     匿名 ns 块会成双层包裹（…N_112_GLOBAL__N_1… 双层名——F3 md A3 档同款先例）。
  ② F3 与 F4 在 merged 三枚（SeedPosition/CurrentDisplayFrames/BeginDirectFeedback）
     上重叠：F3-after-F4 op38 C8d 锚 count=0、F4-after-F3 op5 GG05 锚 count=0（双向
     实测）；F3 的 C8/C9 若在 F4 后应用将与 GS03/GC04 重复定义 ghost_geometry/
     CurrentDisplayFrames。
裁定（附记 20 §1 详载）：F4 行为版承载 merged 三枚（F4 md 台账归属+受控 E2E 四面；
F3 md §七.1 自认 B5 为 seam 受限回退形）；F1 先行（R1 官方类型名+bg 域匿名 ns 为
F1 域既定面）。本驱动=b21-f3 其余 62 ops 原样应用+3 ops 适配+4 ops 跳过，全锚
count==1 纪律，原子写（任一失败零写入）。
用法：python3 f3-integ-driver.py <generate-mac-rebuilt.py> [--check]
"""

import importlib.util
import os
import sys

DELIVERED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "b21-f3-emit-extract-batch21.py")
SENTINEL = "[b21-f3-emit-extract]"

SKIP_IDS = [
    "C8-ghost_geometry-ns",                # F4 GS03 已定义 ghost_geometry（重复定义）
    "C8d-SeedPosition-host-GhostMotionBeginGlide",  # F4 GG05 已改包装形（锚互斥实证）
    "C9-CurrentDisplayFrames-extract",     # F4 GC04 已定义（F4 行为版=现收数据流）
    "B5-BeginDirectFeedback-restructure",  # F4 GB06 已定义真调用形（F4 行为版承载）
]

C13_ADAPT_NOTE = (
    "// [b21-f3-C13·integ] 整合适配：bg 域已由 b21-f1 S1 包入匿名 ns——本块去内层\n"
    "// 包裹直挂 static（双层包裹=N_112_GLOBAL__N_1 双层名，A3 档同款先例去包裹）；\n"
    "// 单层匿名 ns 发射官方 __ZN12_GLOBAL__N_1 形不变。\n"
)


def load_ops():
    spec = importlib.util.spec_from_file_location("b21f3", DELIVERED)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.OPS_META


def adapt(op):
    """返回 [{id,old,new},...]（普通 op=单元素原样；适配 op 可展开为复合步）。"""
    if op["id"] == "C8b-GhostFrame-alias":
        # 复合适配（v1 构建失败实录：别名直落 17344 位先于 F4 GS03 块 →
        # use of undeclared 'ghost_geometry'；别名需完整型在先——static vector
        # 定义位不可用不完整型）。三步：①别名替 struct（交付原文）；②别名+
        # g_ghostFrames 两行自 marker 前摘除；③复开后回插——净效果=两行越过
        # ghost_geometry 块下移，落回复开的同一无名 ns（同实体，mangle 单层
        # N_1 不变，g_ghostFrames 链接性不变）。
        marker = "}  // —— [F4-b21] 匿名 ns 暂闭：ghost_geometry 顶层面插入位（官方 0x724e8 T 形）——"
        reopen = "namespace {  // —— [F4-b21] 匿名 ns 复开 ——"
        alias = "using GhostFrame = ghost_geometry::DisplayFrame;  // [b21-f3-C8] 官方类型名对齐（布局同构四 double；旧名别名承载旧消费面）"
        gvar = "static std::vector<GhostFrame> g_ghostFrames;"
        gcf = "static void GhostCollectFrames() {"
        return [
            {"id": op["id"], "old": op["old"], "new": op["new"]},
            {
                "id": "C8b0-别名+g_ghostFrames 摘离 marker 前",
                "old": alias + "\n" + gvar + "\n" + marker,
                "new": marker,
            },
            {
                "id": "C8b1-复开 ns 内回插（完整型在先）",
                "old": reopen + "\n" + gcf,
                "new": reopen + "\n" + alias + "\n" + gvar + "\n" + gcf,
            },
        ]
    if op["id"] == "C13-MouseDownOutcomeToJs-def":
        new = op["new"]
        # 1) 摘除内层 namespace 开块行
        opener = "namespace {  // [b21-f3-C13] 官方匿名 ns 形态块\n"
        assert new.count(opener) == 1, "C13 opener anchor"
        new = new.replace(opener, C13_ADAPT_NOTE, 1)
        # 2) 摘除闭合行（保留函数尾注释行，改措辞）
        closer = "}  // [b21-f3-C13] MouseDownOutcomeToJs 匿名 ns 块收口\n}  // namespace（b21-f3-C13）\n"
        assert new.count(closer) == 1, "C13 closer anchor"
        new = new.replace(
            closer,
            "}  // [b21-f3-C13·integ] MouseDownOutcomeToJs 收口（bg 域匿名 ns 内直挂）\n",
            1,
        )
        return [{"id": op["id"] + "·integ(去内层 ns 包裹)", "old": op["old"], "new": new}]
    if op["id"] == "C13b-MouseDownOutcomeToJs-OnOK-rewire":
        # F1 R1 全局改名后锚与新文随正名
        old = op["old"].replace("DroraBgInputOp", "BackgroundInputOperation")
        new = op["new"].replace("DroraBgInputOp", "BackgroundInputOperation")
        return [{"id": op["id"] + "·integ(F1 改名适配)", "old": old, "new": new}]
    if op["id"] == "Z1-tail-sentinel":
        new = op["new"] + (
            "\n# [b21-f3·integ] 整合适配登记（第九十一轮整合员）：本批 69 ops 中 62 原样应用；\n"
            "# 4 ops（C8/C8d/C9/B5）跳过——merged 三枚（ghost_geometry::SeedPosition/\n"
            "# CurrentDisplayFrames/BeginDirectFeedback）由 b21-f4 行为版承载（锚互斥双向\n"
            "# 实测+F4 md 台账归属；本批 md §七.1 自认 B5 为 seam 受限回退形）；C8b/C8c\n"
            "# 保留（C8b 复合适配三步：别名替 struct+两行越过 ghost_geometry 块下移回插\n"
            "# 复开 ns=完整型在先门；vector<GhostFrame>→vector<DisplayFrame> 官方形 join\n"
            "# 连带）；C13/C13b 适配（F1 R1 改名+bg 域匿名 ns 去内层包裹防双层名）。\n"
            "# merged 桶 25 枚收敛不变（22 本批+3 F4 承载）。\n"
        )
        return [{"id": op["id"] + "·integ(整合登记)", "old": op["old"], "new": new}]
    return [{"id": op["id"], "old": op["old"], "new": op["new"]}]


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if not args:
        print(__doc__)
        return 2
    path = args[0]
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: 目标不存在 {path}")
        return 2
    text = open(path, encoding="utf-8").read()
    if text.count(SENTINEL) >= 1:
        print(f"已应用（检测到 {SENTINEL} 标记）")
        return 0 if check_only else 3
    ops = load_ops()
    n_ok = n_skip = n_adapt = 0
    for op in ops:
        if op["id"] in SKIP_IDS:
            n_skip += 1
            continue
        for step in adapt(op):
            oid, old, new = step["id"], step["old"], step["new"]
            cnt = text.count(old)
            if cnt != 1:
                print(f"ANCHOR-FAIL: op {oid} count={cnt} != 1")
                return 2
            text = text.replace(old, new, 1)
            if oid != op["id"]:
                n_adapt += 1
            else:
                n_ok += 1
    if check_only:
        print(f"check OK: {n_ok} verbatim + {n_adapt} adapted(+复合步) + {n_skip} skipped（原子门全过，未写入）")
        return 0
    open(path, "w", encoding="utf-8").write(text)
    print(f"applied: {n_ok} verbatim + {n_adapt} adapted(+复合步) + {n_skip} skipped = {len(ops)} ops（b21-f3·integ）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
