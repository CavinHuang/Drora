#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ARC 迁移·ax_macos 域（批次 20，2026-11-22）——arc-mrc-axmacos-batch20.py

任务=批次 19 根因路线图主体：ax_macos.mm 从 MRC 迁移 ARC（官方对应 TU 即 ARC
编译——我方 10 处编译 error 位点+4 处静默双计位点全部逐位有官方反汇编预决）。
  ① binding.gyp：新 static_library 目标 ax_native_mac_axmacos_arc（-fobjc-arc，
     旗面/SDK 钉扎与 waitstate/weme 目标逐字同），主目标 sources 摘除 src/ax_macos.mm
     +dependencies 增项（GY01）。跨 TU 拉入保证=background_input_macos.mm:516
     BundleMatches（定义在 ax_macos.mm，经 ax_native_shared.h:71 声明）未定义引用
     归档成员拉入（weme/waitstate 先例同机制）；napi 注册面（NODE_API_MODULE）
     随成员整体入链，136 导出验收门把关。
  ② 生成器 10 ops：11 个 MRC 位点 ARC 化（逐位预决表全部「strong 化」，无
     CFBridgingRetain-存-void* 位——本域官方全数 strong 形，证据引文见
     batches/arc-mrc-axmacos-batch20.md §二）+尾部 APPLIED 标记（AM11）。
官方预决引文（otool 实录，[S]）：
  - 会话 dtor：__on_zero_shared@0x4f620 四成员 +0x18/+0x20/+0x28/+0x38 逆序
    objc_release×4（ARC 编译器生成面，非 CFRelease）→ strong 成员+删手工 dtor。
  - 守卫观测者：注册 0x3f014 retainAutoreleasedReturnValue+0x3f020 存全局+0x3f028
    release 旧值；移除 0x3f288 load+0x3f28c str xzr+0x3f290 objc_release →
    strong 全局，删 CFRetain/CFRelease（保留=双计：泄漏/过度释放）。
  - LivePid：0x31664-0x31668 mov x0,x21+objc_release=ARC 作用域尾 → 删显式
    [expected release]。
  - Restore/write 块：0x4fc30/0x4f934 objc_alloc_init 后无 autorelease → 删
    autorelease；失败面 0x4f9d4-0x4f9fc 无显式 prov release（作用域尾承载）→
    删 [prov release]；成员赋值 0x4f908-0x4f920（store+release-old）与 0x4f9ac
    objc_storeStrong → 删手工 CFRetain×3（saved/dataMap/types）。
  - activateWithOptions×2：官方 0x126a4/0x127d0 msgSend 直发 AX 元素、零
    retain 流量 → (id)__bridge cast（接收者型编译位，零运行时）。
导出面 136 不变；账簿 arc 桶预期回收 2 枚（___copy/destroy_helper_block_
ea8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE——载体 OpenApplication-
InBackgroundAsync TSF 回调块在 ax_macos TU，行 85/86；余 arc 桶枚属 ghost/
pip/bg 域批）。本域另 e8_32c27_ZTSNSt3__110shared_ptrIbEE（ProbeMainPumped
keeper 块）随翻旗改名 ea8_ 无官方对应名，仍 ours-extra 不变。
用法：
  python3 arc-mrc-axmacos-batch20.py <generate-mac-rebuilt.py> [binding.gyp]   # 应用
  python3 arc-mrc-axmacos-batch20.py <generate-mac-rebuilt.py> --check       # 只验锚
（binding.gyp 缺省=<生成器同目录>/binding.gyp——arc-weme-batch21 先例。）
重复应用退出 3；--check 且已应用退出 0；锚缺失/计数不符退出 2。
证据链与三段验证记录见 batches/arc-mrc-axmacos-batch20.md。
"""

import json
import os
import sys

SENTINEL = "[arc-mrc-axmacos-batch20]"
GYP_MARK = "ax_native_mac_axmacos_arc"

OPS_META = json.loads(r"""[
 {
  "id": "AM01-守卫观测者CFRetain退役",
  "old": "      CFRetain((CFTypeRef)g_guardObserver);  // MRC：addObserver 返回 autoreleased\n",
  "new": "      // [arc-mrc-axmacos-batch20] ARC strong 全局：赋值即 retainAutoreleasedReturnValue\n      // +release 旧值（官方 0x3f014/0x3f020/0x3f028 实录，无额外 CFRetain）；\n      // MRC 手工 CFRetain 已删（strong 化后保留=双 retain 泄漏）。\n"
 },
 {
  "id": "AM02-守卫观测者CFRelease退役",
  "old": "        [[NSNotificationCenter defaultCenter] removeObserver:g_guardObserver];\n        CFRelease((CFTypeRef)g_guardObserver);\n        g_guardObserver = nil;\n",
  "new": "        [[NSNotificationCenter defaultCenter] removeObserver:g_guardObserver];\n        // [arc-mrc-axmacos-batch20] ARC nil 赋值：load 旧值+store nil+objc_release\n        //（官方 0x3f288/0x3f28c/0x3f290 实录）；MRC 手工 CFRelease 已删（strong 化后\n        // 保留=过度释放）。\n        g_guardObserver = nil;\n"
 },
 {
  "id": "AM03-activateWithOptions接收者桥cast×2",
  "old": "[app2 activateWithOptions:2];",
  "new": "[(__bridge id)app2 activateWithOptions:2];  // [arc-mrc-axmacos-batch20] ARC 接收者 __bridge cast（零 retain 流量；官方 0x126a4/0x127d0 msgSend 直发 AX 元素同形）",
  "n": 2
 },
 {
  "id": "AM04-会话dtor退役",
  "old": "  ~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）：注册表/会话持有 +1（CFRetain）\n    if (dataMap) CFRelease((CFTypeRef)dataMap);\n    if (types) CFRelease((CFTypeRef)types);\n    if (savedItems) CFRelease((CFTypeRef)savedItems);\n    if (provider) CFRelease((CFTypeRef)provider);\n  }\n",
  "new": "  // [arc-mrc-axmacos-batch20] ARC strong 成员：隐式 dtor 逆序 objc_release×4\n  //（官方 __on_zero_shared@0x4f620：+0x18/+0x20/+0x28/+0x38 实录=编译器生成面）。\n  // MRC 手工 CFRelease dtor 已删（strong 成员+手工释放=过度释放）；成员赋值\n  // storeStrong 语义=官方 0x4f9ac。\n"
 },
 {
  "id": "AM05-Restore项autorelease退役",
  "old": "    NSPasteboardItem *it = [[[NSPasteboardItem alloc] init] autorelease];\n",
  "new": "    NSPasteboardItem *it = [[NSPasteboardItem alloc] init];  // [arc-mrc-axmacos-batch20] ARC（官方 0x4fc30 objc_alloc_init 后无 autorelease）\n"
 },
 {
  "id": "AM06-savedItems手工CFRetain退役",
  "old": "    session->savedItems = saved;\n    CFRetain((CFTypeRef)saved);\n",
  "new": "    session->savedItems = saved;  // [arc-mrc-axmacos-batch20] ARC strong 成员赋值（官方 0x4f908-0x4f920：store 新+release 旧，无 CFRetain）\n"
 },
 {
  "id": "AM07-写块项autorelease退役",
  "old": "    NSPasteboardItem *item = [[[NSPasteboardItem alloc] init] autorelease];\n",
  "new": "    NSPasteboardItem *item = [[NSPasteboardItem alloc] init];  // [arc-mrc-axmacos-batch20] ARC（官方 0x4f934 objc_alloc_init 后无 autorelease）\n"
 },
 {
  "id": "AM08-写块prov手工release退役",
  "old": "      [prov release];  // setDataProvider 未成/写失败：会话不接 +1 所有权\n",
  "new": "      // [arc-mrc-axmacos-batch20] ARC：prov strong 局部由作用域尾自动 release\n      //（官方失败面 0x4f9d4-0x4f9fc 无显式 prov release）；会话未接所有权时零净持有。\n"
 },
 {
  "id": "AM09-dataMap/types手工CFRetain退役",
  "old": "  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）\n  CFRetain((CFTypeRef)dataMap);\n  session->types = types;\n  CFRetain((CFTypeRef)types);\n",
  "new": "  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）\n  // [arc-mrc-axmacos-batch20] ARC strong 成员赋值自带 +1（官方 λ$_0clEv\n  // 0x4f908-0x4f920/0x4f9ac 实录无 CFRetain）；MRC 手工 CFRetain×2 已删\n  //（保留=泄漏）。\n  session->types = types;\n"
 },
 {
  "id": "AM10-LivePid显式release退役",
  "old": "    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    [expected release];\n    return r == NSOrderedSame;\n",
  "new": "    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];\n    // [arc-mrc-axmacos-batch20] ARC strong 局部作用域尾 release（官方 0x31664-0x31668\n    // mov x0,x21+objc_release=ARC 生成面）；显式 [expected release] 已删。\n    return r == NSOrderedSame;\n"
 },
 {
  "id": "AM11-尾部APPLIED标记",
  "append": 1,
  "old": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。\n",
  "new": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。\n\n# [AXMACOS20-APPLIED] ax_macos 域 ARC 迁移批（批次 20，批次 19 根因路线图主体）：\n# ax_macos.mm 整 TU 翻 -fobjc-arc（binding.gyp static_library\n# ax_native_mac_axmacos_arc+主目标 sources 摘除+依赖增项；weme/waitstate 按域\n# 静态库组先例第三枚）。11 个 MRC 位点全部「strong 化」逐位预决（官方反汇编\n# 引文：会话 dtor 0x4f620 objc_release×4/守卫观测者 0x3f014+0x3f288 strong 全局\n# 形/LivePid 0x31664 作用域尾/写块 0x4f934 无 autorelease+0x4f9ac storeStrong/\n# activate 0x126a4 零 retain 桥 cast），无 CFBridgingRetain-存-void* 位。账簿 arc\n# 桶回收 2 枚（ea8_32c40 shared_ptr<atomic<bool>> 对，载体 OpenApplication-\n# BackgroundAsync TSF 回调块）。导出面 136 不变。证据链见\n# batches/arc-mrc-axmacos-batch20.md。\n"
 }
]""")

GYP_META = json.loads(r"""[
 {
  "id": "GY01-axmacos静态库目标+主目标摘除",
  "old": "    {\n      \"target_name\": \"ax_native_mac_rebuilt\",\n      \"dependencies\": [\n        \"ax_native_mac_waitstate_arc\",\n        \"ax_native_mac_weme_arc\"\n      ],\n      \"sources\": [\n        \"src/ax_macos.mm\",\n        \"src/background_input_macos.mm\",\n        \"src/ghost_cursor.mm\",\n        \"src/pip_window.mm\"\n      ],\n",
  "new": "    {\n      \"target_name\": \"ax_native_mac_axmacos_arc\",\n      \"type\": \"static_library\",\n      \"sources\": [\n        \"src/ax_macos.mm\"\n      ],\n      \"include_dirs\": [\n        \"../../../../node_modules/node-addon-api\"\n      ],\n      \"defines\": [\n        \"NAPI_DISABLE_CPP_EXCEPTIONS\",\n        \"NAPI_VERSION=9\"\n      ],\n      \"conditions\": [\n        [\n          \"OS=='mac'\",\n          {\n            \"xcode_settings\": {\n              \"OTHER_CFLAGS\": [\n                \"-U__cpp_exceptions\",\n                \"-Wno-builtin-macro-redefined\",\n                \"-isysroot\",\n                \"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\"$S\\\" ]; then echo \\\"$S\\\"; else echo \\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\" >&2; exit 2; fi)\",\n                \"-fobjc-arc\"\n              ],\n              \"CLANG_CXX_LANGUAGE_STANDARD\": \"c++17\",\n              \"GCC_ENABLE_CPP_EXCEPTIONS\": \"YES\",\n              \"MACOSX_DEPLOYMENT_TARGET\": \"11.0\"\n            }\n          }\n        ]\n      ]\n    },\n    {\n      \"target_name\": \"ax_native_mac_rebuilt\",\n      \"dependencies\": [\n        \"ax_native_mac_waitstate_arc\",\n        \"ax_native_mac_weme_arc\",\n        \"ax_native_mac_axmacos_arc\"\n      ],\n      \"sources\": [\n        \"src/background_input_macos.mm\",\n        \"src/ghost_cursor.mm\",\n        \"src/pip_window.mm\"\n      ],\n"
 }
]""")


def file_state(path, ops, mark, mark_min):
    """fresh=0（锚按序可应用）/applied=1（标记在位）/broken=-1。"""
    text = open(path, encoding="utf-8").read()
    if text.count(mark) >= mark_min:
        # 已应用：old 应已消失（append 型 op 的 old 是 new 前缀合法存留，改验 new 在位）
        for i, op in enumerate(ops):
            if op.get("append"):
                if text.count(op["new"]) < 1:
                    print(f"STATE-FAIL: {path} 已有标记但 append op {i} {op['id']} new 不在位")
                    return -1
            elif text.count(op["old"]) != 0:
                print(f"STATE-FAIL: {path} 已有标记但 op {i} {op['id']} old 仍在")
                return -1
        return 1
    for i, op in enumerate(ops):
        cnt = text.count(op["old"])
        want = op.get("n", 1)
        if cnt != want:
            print(f"ANCHOR-FAIL: {path} op {i} {op['id']} count={cnt} != {want}")
            return -1
    return 0


def apply_ops(path, ops):
    text = open(path, encoding="utf-8").read()
    for op in ops:
        n = op.get("n", 1)
        assert text.count(op["old"]) == n
        text = text.replace(op["old"], op["new"])
    open(path, "w", encoding="utf-8").write(text)
    return len(ops)


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    gen = args[0]
    gyp = args[1] if len(args) > 1 else os.path.join(
        os.path.dirname(os.path.abspath(gen)), "binding.gyp")
    states = {}
    for path, ops, mark, label in ((gen, OPS_META, SENTINEL, "gen"),
                                   (gyp, GYP_META, GYP_MARK, "gyp")):
        if not os.path.isfile(path):
            print(f"ANCHOR-FAIL: {label} 目标不存在 {path}")
            sys.exit(2)
        st = file_state(path, ops, mark, 1)
        if st == -1:
            sys.exit(2)
        states[label] = st
    if all(v == 1 for v in states.values()):
        for label in states:
            print(f"{label} 已应用（检测到应用标记）")
        sys.exit(0 if check_only else 3)
    if any(v == 1 for v in states.values()):
        print(f"STATE-FAIL: 部分应用 gen={states.get('gen')} gyp={states.get('gyp')}"
              "（回滚说明见 batches/arc-mrc-axmacos-batch20.md §七）")
        sys.exit(2)
    if check_only:
        print(f"check OK: gen {len(OPS_META)} ops（含 AM03 双位点）+ gyp "
              f"{len(GYP_META)} op 锚计数全命中（未应用态）")
        return
    n1 = apply_ops(gen, OPS_META)
    n2 = apply_ops(gyp, GYP_META)
    print(f"applied gen {n1}/{len(OPS_META)} ops + gyp {n2}/{len(GYP_META)} ops"
          "（arc-mrc-axmacos-batch20 ax_macos 域 ARC 迁移）——"
          "随后 python3 generate-mac-rebuilt.py 重生成+node-gyp 重建")


if __name__ == "__main__":
    main()
