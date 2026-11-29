#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""多TU施工2·F2·lambda 编号域（批次 21，2026-11-23）——b21-f2-lambda-order-batch21.py

任务面=multitu④ lambda 编号域 14 枚（台账行 77-90，multitu-form 桶）：
  OpenApplicationInBackgroundAsync block-literal 双子族——官方
  'block-literal'::$_17（plain 七件套 D1/D0/__clone/__clone(void*)/destroy/
  destroy_deallocate/cl @0x41b58-0x41bb4/360B）+ NonBlockingCall
  <BackgroundApplicationOpenResult,$_18>（七件套 @0x41cc0-0x41d20/644B）；
  我方同构族编号 $_11/$_12（@0x381b8-0x38314）——差=纯闭包号 −6。

【终局=预降级维持（无源差分）+证人锚脚本】
钉位实验（沙箱 /tmp/batch21-f2，构建口径同 F1）定谳：
  ① 机理（E1/E2）：block-λ 闭包号由 TU 级「λ 模板实参 mangling 事件」序推进——
     OpenApp 前插 1 事件→双号 +1；+6 事件→$_17/$_18 与官方 raw mangled 名
     逐字节同（join 16/16 含 vtable 2 附验；canon official-only 140→126）。
  ② 反向（E3r）：普通 λ（非模板实参）宿主整函数搬移不占号（OpenApp 号不动、
     宿主自身 $_0 不动）——无「重排免垫」钉位通道。
  ③ 成本：每事件净造 ≥1 枚假 t 符号（B21F2PadN 实测；canon ours-extra
     288→280=−14 join+6 假垫）——违 byref-batch16 终裁「禁垫假块」纪律，
     且 +6 假符号无官方对应物（保真面否决）。
  ④ 编号差源头=批次 19/21 多 TU 迁移波（duotu-split+arc-weme 域迁）——官方
     ax_macos TU 内 OpenApp 前有 6 枚计数事件随域迁出（bg/weme/pip 域+组成
     分歧面，duotu md §一登记），非本域源码差。
处置=预降级维持（垫块禁令优先于计数改善）；升裁材料=证据包
/tmp/batch21-f2/evidence/（nm 双侧闭包号全集+宿主作用域+七件套同构断言+
五宿主 before=after+探针 D=0×4 组+二次应用一致），详见同名 .md。

本脚本=证人锚（witness）验证器：OpenApp 宿主双 block-λ 形态+TU 级
BackgroundApplicationOpenResult 载体是编号域定谳的前提形态，锚在位=形态
未被后续批次悄然回退（升裁翻案时钉位实验前提仍成立）。本批无源差分→
apply 模式不写入任何字节。

用法：
  python3 b21-f2-lambda-order-batch21.py <generate-mac-rebuilt.py>          # 证人验证（不写入）
  python3 b21-f2-lambda-order-batch21.py <generate-mac-rebuilt.py> --check  # 只验锚
两模式同义：锚全部在位且唯一 → 退出 0；任一锚缺失/不唯一 → 退出 2。
（无源差分批次：无 SENTINEL 写入路径，重复执行恒退出 0——batch18-f3 先例。）
"""

import sys

# —— 证人锚清单（7 锚，均实测 repo 生成器唯一命中 1 次，2026-11-23 本会话）——
# F2W1 OpenApp 宿主签名（编号域宿主形态）
# F2W2 jsCb λ$_0 头（Function::New<$_0> 模板实参事件——计数事件 #0 面）
# F2W3 finalizer λ$_1（TSF::New<String,$_1> 模板实参事件——计数事件 #1 面）
# F2W4 block-λ 其一（alloc 失败面 NonBlockingCall 单参重载——官方 $_17 族源）
# F2W5 block-λ 其二（成功面 NonBlockingCall 双参重载——官方 $_18 族源）
# F2W6 TU 级 BackgroundApplicationOpenResult（batch18-f1 ① TU 匿名 ns 载体——
#       编号域=TU 级的物理前提；回退函数域形即编号域瓦解）
# F2W7 batch18-f1 应用标记（域史证人——$_17/$_18 单 TU 时代曾 join 的先例）
ANCHORS = [
    {
        "id": "F2W1-openapp-host-signature",
        "text": (
            "Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {"
        ),
    },
    {
        "id": "F2W2-jscb-lambda0-template-arg-event",
        "text": (
            "Napi::Function jsCb = Napi::Function::New(env, [](const Napi::CallbackInfo &) -> void {"
        ),
    },
    {
        "id": "F2W3-finalizer-lambda1-template-arg-event",
        "text": "0, 1, [d](Napi::Env) { delete d; });",
    },
    {
        "id": "F2W4-block-lambda-failure-path-head",
        "text": "tsfn.NonBlockingCall([d](Napi::Env e, Napi::Function) {",
    },
    {
        "id": "F2W5-block-lambda-success-path-head",
        "text": (
            "if (tsfn.NonBlockingCall(r, [d](Napi::Env e, Napi::Function,"
        ),
    },
    {
        "id": "F2W6-tu-level-result-struct-carrier",
        "text": (
            "struct BackgroundApplicationOpenResult { bool ok; int64_t code; int32_t pid; };"
        ),
    },
    {
        "id": "F2W7-batch18f1-domain-history-marker",
        "text": "[BATCH18-F1-OPENAPP-APPLIED]",
    },
]


def main() -> int:
    args = [a for a in sys.argv[1:]]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        return 2
    path = args[0]
    try:
        text = open(path, encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 无法读取 {path}: {e}")
        return 2
    mode = "check" if check_only else "witness"
    ok = 0
    for a in ANCHORS:
        cnt = text.count(a["text"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: {mode} {a['id']} count={cnt} != 1")
            return 2
        ok += 1
    print(
        f"{mode} OK: {ok}/{len(ANCHORS)} 锚在位且唯一（b21-f2 lambda 编号域·预降级维持"
        f"证人锚；无源差分，未写入任何字节）"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
