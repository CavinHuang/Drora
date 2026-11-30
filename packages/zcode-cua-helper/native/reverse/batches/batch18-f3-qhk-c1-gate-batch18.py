#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""收官施工3·F3·◐对齐-门族——QHK C1 内联阈门（批次 18，2026-11-22）
——batch18-f3-qhk-c1-gate-batch18.py

任务面=std-template 桶 QHK C1 内联阈门 2 枚/320B：
  C1<$_0,void>@0x4c490（168B）/C1<$_1,void>@0x4c538（152B）——
  std::__1::function<bool ()>::function<(anonymous namespace)::
  QueueHoldKeyToPid(...)::$_0/$_1, void> 转换构造（完整 mangled 名见
  同名 .md §四）。

【终局=无源差分（触发器均不成立或不合规）+证人锚脚本】
候选矩阵 9 族 20 档逐枚实测（同名 .md §三）：唯一能独立发射两枚 C1 的
触发器=QHK 函数体 __attribute__((optnone))——但伴发 17 枚 ours-extra
（lock_guard/chrono/string/vector/$_1 拷贝构造+析构/InputWorker::Promise
等 QHK 调用面整体去内联），违反 canon 净差 0 新增门，不合规不施工；
其余候选（optimize Os/O1/O2/minsize 属性、λ noinline 先例形、lvalue/
具名/双构造点/noinline 垫片调用点形、全局 -O2/-Os/-Oz/-O1/
-mllvm -inline-threshold、SDK 26.2 对照）全部 0 发射。定谳=编译器内联
代价模型门（工具链代差，物理差走升级裁定先例第五类提案），详见 .md §五。

本脚本=证人锚（witness）验证器：QHK 源已对齐官方形（签名/λ 捕获集/
InputWorker 值参调用点/门注释）是 2 枚 C1 门定谳的前提形态，锚在位=
形态未被后续批次悄然回退。本批无源差分→apply 模式不写入任何字节。

用法：
  python3 batch18-f3-qhk-c1-gate-batch18.py <generate-mac-rebuilt.py>          # 证人验证（不写入）
  python3 batch18-f3-qhk-c1-gate-batch18.py <generate-mac-rebuilt.py> --check  # 只验锚
两模式同义：锚全部在位且唯一 → 退出 0；任一锚缺失/不唯一 → 退出 2。
（无源差分批次：无 SENTINEL 写入路径，重复执行恒退出 0——与既批
「重复应用退出 3」的差异=无应用面所致，见 .md §六。）
"""

import sys

# —— 证人锚清单（6 锚，均实测 repo 生成器唯一命中 1 次）——
# F3W1 QHK 官方值参形签名（shuru-batch14 SH25 对齐形——C1 门定谳的宿主形态）
# F3W2 $_0 λ 值捕头部（buhuo15 BH01 七族+检索位/token 捕获集——官方 0x4c010 族形）
# F3W3 $_1 λ 值捕头部（buhuo15 BH02/03 官方 0x4c0d8 值捕 session 形）
# F3W4 InputWorker 调用点 lvalue 传递形（官方 0x4c140 ctor 调用点同构面）
# F3W5 buhuo15 C1 内联阈门台账注释在位（三档捕获集实测均未触发的登记）
# F3W6 InputWorker ctor 值参 std::function<bool()> 形（官方 0x45bc8 ctor 签名对齐面，
#       转换发生在 QHK 调用点而非 ctor 体内——官方 0x4c074/0x4c0ec bl 实录同构）
ANCHORS = [
    {
        "id": "F3W1-QHK-official-signature",
        "text": (
            "static Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,"
        ),
    },
    {
        "id": "F3W2-lambda0-capture-head",
        "text": (
            "auto perform = [holdId, pid, holdKey, durationSeconds, holdSession, verifiedResolve,"
        ),
    },
    {
        "id": "F3W3-lambda1-capture-head",
        "text": "auto failureProbe = [holdSession]() -> bool {",
    },
    {
        "id": "F3W4-worker-call-lvalue-site",
        "text": "env, perform, verifiedResolve,",
    },
    {
        "id": "F3W5-buhuo15-gate-annotation",
        "text": "C1 形态登记内联阈门，见台账",
    },
    {
        "id": "F3W6-InputWorker-byvalue-fn-ctor",
        "text": (
            "InputWorker(Napi::Env env, std::function<bool()> perform, bool verified,"
        ),
    },
]


def main() -> int:
    args = [a for a in sys.argv[1:]]
    check_only = "--check" in args
    targets = [a for a in args if not a.startswith("--")]
    if len(targets) != 1:
        print("usage: batch18-f3-qhk-c1-gate-batch18.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = targets[0]
    try:
        with open(path, "r", encoding="utf-8") as f:
            src = f.read()
    except OSError as e:
        print(f"F3W-ANCHOR-FAIL: cannot read {path}: {e}")
        return 2

    bad = []
    for a in ANCHORS:
        n = src.count(a["text"])
        if n != 1:
            bad.append((a["id"], n))
    if bad:
        for aid, n in bad:
            print(f"F3W-ANCHOR-FAIL: {aid} 命中 {n} 次（须唯一 1 次）")
        return 2

    mode = "check" if check_only else "witness"
    print(f"F3W-{mode}-OK: 6/6 证人锚在位且唯一（{path}）")
    print("F3W-NOTE: 本批无源差分（触发器均不成立或不合规）——apply 模式不写入；"
          "2 枚 C1 门定谳与豁免升级提案见同名 .md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
