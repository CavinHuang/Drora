#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""窗口事件掩码域 ARC 迁移（批次 21，2026-11-22）——arc-weme-batch21.py

任务=迁移施工4·全域 ARC 迁移首域批：weme 域（官方 window_event_mask_macos.mm）
从 MRC 主目标迁出为按域 ARC 静态库组（waitstate_arc 双目标先例 binding.gyp:57-92
扩展）：
  ① binding.gyp 新 static_library 目标 ax_native_mac_weme_arc（-fobjc-arc，
     旗面/部署目标与主目标逐字同）+主目标 dependencies 增项（GY01）；
  ② 生成器 CuaCopyWindowAcceptsLeftMouseDown 定义迁入第三输出
     src/ax_native_mac_weme_arc.mm（主 .mm 留 extern 声明，Sl 薄壳+ghost 域
     直调两消费面调用文本零改动，WM01）；WEME21_ARC_BLOCK+dst_weme/out_weme
     第三输出（WM02）；--verify 扩三文件逐字节门（WM03）；尾部 APPLIED 标记
     （WM04）。
  ③ 域内出参宽度勘正（行为修复，随域迁移交付）：SLSGetWindowEventMask 实写
     4 字节（[T] 探针 /tmp/batch21-weme/minirepro/probe_slwrite.mm 实测
     changed=[16..19]；官方 0x92abc str wzr 4 字节槽+0x92ae4 ldrb/ubfx bit1
     低字节读取 [S] 官方反汇编）。旧稿 uint8_t mask=1 字节槽=SkyLight 越写
     3 字节的潜伏栈污（单 TU 内联着色侥幸掩盖；本批 TU 拆分外联调用后暴露
     ——churn 最小重现实测 SIGSEGV/NSException index==bounds 双形态；4 字节
     槽修复后受控 churn 200×2 轮零崩 [T]）。该修复同时收敛现役单 TU 产物的
     同源潜伏面（整合员随本批统一应用）。
官方界址证据（nm 地址序 [S]）：__GLOBAL__sub_I 界标 ax 0x522c8 / bg 0x5ccfc /
ghost 0x70b9c / pip 0x92954 后首符号=CuaCopy T@0x92a38+WindowEventMask()::$0
t@0x92b90；weme 侧零 GLOBAL__sub_I——本域同形（迁移后 nm 实测 __GLOBAL__sub_I
×1，仅主 TU）。
导出面 136 不变；t/T 符号集与基线逐名同一（1,215 枚 diff=0 实测）；canon v2
official-only 151/43,372B 不变、ours-extra 222 不增（+12B addr-gap=TU 布局
位移，登记 md §五）。域内零 ObjC 对象/零手动引用计数（retain/release/
autorelease 逐面 grep=0）——ARC 旗对纯 C++ 面为语义空操作，本批=纯 TU 翻旗
迁移+栈污勘正。跨 TU 所有权接口：出参 bool* 纯值语义，无 ObjC 移交/无桥
（外部链接直调）。
用法：
  python3 arc-weme-batch21.py <generate-mac-rebuilt.py> [binding.gyp]   # 应用
  python3 arc-weme-batch21.py <generate-mac-rebuilt.py> --check        # 只验锚
（binding.gyp 缺省=<生成器同目录>/binding.gyp——dengdai-batch16 双目标先例。）
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与六门验证记录见 batches/arc-weme-batch21.md。
"""

import json
import os
import sys

SENTINEL = "[arc-weme-batch21]"
OPS_META = json.loads(r"""[
 {
  "id": "WM01-CuaCopy退役→extern声明",
  "old": "} // namespace  // [muban2-batch14] CuaCopy 移出匿名 ns（官方 __Z33… T 形全局符号@0x92a38；零行为改动）\n__attribute__((used)) bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {\n  if (accepts != nullptr) *accepts = false;\n  if (windowId == 0) return false;\n  static const struct SlState {\n    int (*MainConnectionID)(void);\n    int (*GetWindowEventMask)(int, uint32_t, uint8_t *);\n    int connId;\n    SlState() : MainConnectionID(nullptr), GetWindowEventMask(nullptr), connId(0) {\n      void *h = dlopen(\"/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight\", 1 /*RTLD_LAZY*/);\n      if (h != nullptr) {\n        MainConnectionID = (int (*)(void))dlsym(h, \"SLSMainConnectionID\");\n        GetWindowEventMask = (int (*)(int, uint32_t, uint8_t *))dlsym(h, \"SLSGetWindowEventMask\");\n      }\n      if (MainConnectionID != nullptr) connId = MainConnectionID();\n    }\n  } sl;\n  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;\n  uint8_t mask = 0;\n  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;\n  if (accepts != nullptr) *accepts = ((mask >> 1) & 1) != 0;\n  return true;\n}\nnamespace {  // [muban2-batch14] 重开匿名 ns（Sl 壳与后续符号保持旧域归属）",
  "new": "} // namespace  // [muban2-batch14] CuaCopy 移出匿名 ns（官方 __Z33… T 形全局符号@0x92a38；零行为改动）\n// [arc-weme-batch21] CuaCopyWindowAcceptsLeftMouseDown 定义迁往 weme ARC TU\n// （src/ax_native_mac_weme_arc.mm——binding.gyp static_library 目标\n// ax_native_mac_weme_arc，-fobjc-arc+主目标依赖）。官方 weme TU 界址\n// （__GLOBAL__sub_I 界标定谳）：pip ctor 0x92954 后首符号即本函数 T@0x92a38\n// +WindowEventMask()::$0 t@0x92b90，weme 侧无 GLOBAL__sub_I（零全局构造器）——\n// 本域同形（SlState 函数局部静态=官方 WindowEventMask() 内联承载，随域迁入，\n// 不经全局 ctor）。域内零 ObjC 对象/零手动引用计数（retain/release/autorelease\n// 逐面 grep=0）——ARC 旗对纯 C++ 面为语义空操作。主 .mm 消费面（Sl 薄壳+ghost\n// 域直调）经 extern 声明链接，调用文本零改动。\nextern bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts);\nnamespace {  // [muban2-batch14] 重开匿名 ns（Sl 壳与后续符号保持旧域归属）"
 },
 {
  "id": "WM02-WEME块+第三输出",
  "old": "dst_arc = osp.join(HERE, \"src/ax_native_mac_waitstate_arc.mm\")\nout_arc = DENGDAI16_ARC_BLOCK\n",
  "new": "dst_arc = osp.join(HERE, \"src/ax_native_mac_waitstate_arc.mm\")\nout_arc = DENGDAI16_ARC_BLOCK\n\n\n# [arc-weme-batch21] 窗口事件掩码域 ARC TU（第三编译单元，-fobjc-arc——\n# binding.gyp static_library 目标 ax_native_mac_weme_arc）。全域分批迁出\n# MRC 主目标的首域：CuaCopyWindowAcceptsLeftMouseDown 定义迁入（主 .mm 保留\n# extern 声明），导出面不变（136）。\nWEME21_ARC_BLOCK = r\"\"\"// ============================================================================\n// [arc-weme-batch21] 窗口事件掩码域 ARC TU（src/ax_native_mac_weme_arc.mm）——\n// 由 generate-mac-rebuilt.py 生成（改实现改生成器，勿手编）。\n// 本 TU 以 -fobjc-arc 编译（binding.gyp static_library 目标 ax_native_mac_weme_arc\n// + 主目标依赖），承载官方 window_event_mask_macos.mm 域：\n//   CuaCopyWindowAcceptsLeftMouseDown(unsigned int, bool*)（官方 T 符号\n//   __Z33CuaCopyWindowAcceptsLeftMouseDownjPb@0x92a38：dlopen SkyLight →\n//   dlsym SLSMainConnectionID/SLSGetWindowEventMask，mask bit1=kCGEventLeftMouseDown\n//   事件位）+ WindowEventMask()（官方匿名 ns 符号 0x92b90 仅 λ 存留——本仓\n//   SlState 函数局部静态为其内联承载，随域迁入）。\n// 官方界址证据（[S] nm 地址序）：__GLOBAL__sub_I 界标 ax 0x522c8 / bg 0x5ccfc /\n// ghost 0x70b9c / pip 0x92954 后首符号即本域两枚；weme 侧无 GLOBAL__sub_I\n// （零全局构造器）——本 TU 同形（函数局部静态 __cxa_guard 惰性初始化，不经\n// 全局 ctor，nm 无 __GLOBAL__sub_I_weme 面）。\n// 域内内存管理语义审（[T]）：零 ObjC 对象、零手动引用计数（retain]/release]/\n// autorelease] 逐面 grep=0）——-fobjc-arc 对纯 C++ 面为语义空操作；dlopen/\n// dlsym/函数指针为 POSIX/C 面，无桥接（bridge）需求。本批=纯 TU 迁移翻旗，\n// 域批零行为差。\n// 跨 TU 所有权接口（混链期约定登记）：出参 bool *accepts 纯值语义，无 ObjC\n// 对象移交/无所有权迁移——外部链接直调（非 dengdai 桥式数据槽），主 .mm 两\n// 消费面（ScreenCaptureProbeWindows 经 Sl 薄壳 / ghost 域 acceptsLeftMouseDown\n// 门直调）调用文本零改动。\n// ============================================================================\n\n#include <cstdint>\n#include <dlfcn.h>\n\n__attribute__((used)) bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {\n  if (accepts != nullptr) *accepts = false;\n  if (windowId == 0) return false;\n  static const struct SlState {\n    int (*MainConnectionID)(void);\n    // [arc-weme-batch21] 出参宽度勘正：SLSGetWindowEventMask 实写 4 字节（[T]\n    // 探针 /tmp/batch21-weme/minirepro/probe_slwrite.mm 实测 changed=[16..19]；\n    // 官方 0x92abc str wzr——4 字节槽+0x92ae4 ldrb/ubfx bit1 低字节读取 [S]）。\n    // 旧稿 uint8_t mask=1 字节槽=SkyLight 越写 3 字节的潜伏栈污（单 TU 内联\n    // 着色侥幸掩盖；TU 拆分后外联调用暴露——churn 复现 SIGSEGV/NSException\n    // index==bounds 双形态，最小重现实测；4 字节槽后 churn 200 轮零崩 [T]）。\n    int (*GetWindowEventMask)(int, uint32_t, uint32_t *);\n    int connId;\n    SlState() : MainConnectionID(nullptr), GetWindowEventMask(nullptr), connId(0) {\n      void *h = dlopen(\"/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight\", 1 /*RTLD_LAZY*/);\n      if (h != nullptr) {\n        MainConnectionID = (int (*)(void))dlsym(h, \"SLSMainConnectionID\");\n        GetWindowEventMask = (int (*)(int, uint32_t, uint32_t *))dlsym(h, \"SLSGetWindowEventMask\");\n      }\n      if (MainConnectionID != nullptr) connId = MainConnectionID();\n    }\n  } sl;\n  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;\n  uint32_t mask = 0;  // [S] 官方 0x92abc str wzr 同款 4 字节槽（首写前清零语义同）\n  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;\n  if (accepts != nullptr) *accepts = ((mask >> 1) & 1) != 0;  // [S] 0x92ae4 ldrb+ubfx bit1\n  return true;\n}\n\"\"\"\n\ndst_weme = osp.join(HERE, \"src/ax_native_mac_weme_arc.mm\")\nout_weme = WEME21_ARC_BLOCK\n"
 },
 {
  "id": "WM03-verify/write三文件门",
  "old": "        if out_arc.encode(\"utf-8\") != arc_expected_norm:\n            print(f\"verify FAILED: ARC TU 生成输出与 {dst_arc}（LF 规范化后）存在字节差异\")\n            return 1\n        print(f\"verify OK: {dst_arc} LF 规范化后逐字节一致（{len(arc_expected_norm)} bytes）\")\n        return 0\n    with open(dst, \"w\", encoding=\"utf-8\", newline=\"\") as f:\n        f.write(out)\n    with open(dst_arc, \"w\", encoding=\"utf-8\", newline=\"\") as f:\n        f.write(out_arc)\n    print(f\"generated {dst} + ARC TU {osp.basename(dst_arc)}: {len(NAMES)} exports, \"\n          f\"{len(IMPL_NAMES)} implemented, {len(VALIDATORS)} validators, \"\n          f\"{len(NAMES) - len(IMPL_NAMES) - len(VALIDATORS)} placeholders\")\n    return 0",
  "new": "        if out_arc.encode(\"utf-8\") != arc_expected_norm:\n            print(f\"verify FAILED: ARC TU 生成输出与 {dst_arc}（LF 规范化后）存在字节差异\")\n            return 1\n        print(f\"verify OK: {dst_arc} LF 规范化后逐字节一致（{len(arc_expected_norm)} bytes）\")\n        # [arc-weme-batch21] weme ARC TU 同门校验（三文件门）\n        weme_expected_norm = b\"\"\n        try:\n            with open(dst_weme, \"rb\") as f:\n                weme_expected_norm = f.read().replace(b\"\\r\\n\", b\"\\n\")\n        except FileNotFoundError:\n            print(f\"verify FAILED: {dst_weme} 不存在\")\n            return 1\n        if out_weme.encode(\"utf-8\") != weme_expected_norm:\n            print(f\"verify FAILED: weme ARC TU 生成输出与 {dst_weme}（LF 规范化后）存在字节差异\")\n            return 1\n        print(f\"verify OK: {dst_weme} LF 规范化后逐字节一致（{len(weme_expected_norm)} bytes）\")\n        return 0\n    with open(dst, \"w\", encoding=\"utf-8\", newline=\"\") as f:\n        f.write(out)\n    with open(dst_arc, \"w\", encoding=\"utf-8\", newline=\"\") as f:\n        f.write(out_arc)\n    with open(dst_weme, \"w\", encoding=\"utf-8\", newline=\"\") as f:\n        f.write(out_weme)\n    print(f\"generated {dst} + ARC TU {osp.basename(dst_arc)} + {osp.basename(dst_weme)}: \"\n          f\"{len(NAMES)} exports, \"\n          f\"{len(IMPL_NAMES)} implemented, {len(VALIDATORS)} validators, \"\n          f\"{len(NAMES) - len(IMPL_NAMES) - len(VALIDATORS)} placeholders\")\n    return 0"
 },
 {
  "id": "WM04-尾部APPLIED标记",
  "old": "buhuo15 台账行 28 族移交面）。证据链见 batches/bibao-batch17.md。",
  "new": "buhuo15 台账行 28 族移交面）。证据链见 batches/bibao-batch17.md。\n\n# [WEME21-APPLIED] 窗口事件掩码域 ARC 迁移批（批次 21，全域分批 MRC→ARC 首域）：\n# CuaCopyWindowAcceptsLeftMouseDown 定义迁往 src/ax_native_mac_weme_arc.mm（第三\n# 编译单元，-fobjc-arc——binding.gyp static_library ax_native_mac_weme_arc+主目标\n# 依赖，waitstate_arc 双目标先例扩展为按域静态库组）。官方 weme TU 界址=nm 地址序\n# 定谳（pip ctor 0x92954 后首符号 CuaCopy T@0x92a38+WindowEventMask()::$0 t@0x92b90，\n# weme 侧零 GLOBAL__sub_I）。域内零 ObjC/零手动引用计数——纯 TU 翻旗迁移，零行为\n# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。"
 }
]""")

GYP_META = json.loads(r"""[
 {
  "id": "GY01-weme静态库目标+依赖",
  "old": "    {\n      \"target_name\": \"ax_native_mac_rebuilt\",\n      \"dependencies\": [\n        \"ax_native_mac_waitstate_arc\"\n      ],\n",
  "new": "    {\n      \"target_name\": \"ax_native_mac_weme_arc\",\n      \"type\": \"static_library\",\n      \"sources\": [\n        \"src/ax_native_mac_weme_arc.mm\"\n      ],\n      \"include_dirs\": [\n        \"../../../../node_modules/node-addon-api\"\n      ],\n      \"defines\": [\n        \"NAPI_DISABLE_CPP_EXCEPTIONS\",\n        \"NAPI_VERSION=9\"\n      ],\n      \"conditions\": [\n        [\n          \"OS=='mac'\",\n          {\n            \"xcode_settings\": {\n              \"OTHER_CFLAGS\": [\n                \"-U__cpp_exceptions\",\n                \"-Wno-builtin-macro-redefined\",\n                \"-isysroot\",\n                \"<!(xcrun --sdk macosx --show-sdk-path)\",\n                \"-fobjc-arc\"\n              ],\n              \"CLANG_CXX_LANGUAGE_STANDARD\": \"c++17\",\n              \"GCC_ENABLE_CPP_EXCEPTIONS\": \"YES\",\n              \"MACOSX_DEPLOYMENT_TARGET\": \"11.0\"\n            }\n          }\n        ]\n      ]\n    },\n    {\n      \"target_name\": \"ax_native_mac_rebuilt\",\n      \"dependencies\": [\n        \"ax_native_mac_waitstate_arc\",\n        \"ax_native_mac_weme_arc\"\n      ],\n"
 }
]""")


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
    gyp = args[1] if len(args) > 1 else os.path.join(
        os.path.dirname(os.path.abspath(gen)), "binding.gyp")
    applied = []
    for path, ops, label, thr in ((gen, OPS_META, "gen", 1), (gyp, GYP_META, "gyp", 1)):
        if os.path.isfile(path):
            t = open(path, encoding="utf-8").read()
            if t.count(SENTINEL) >= thr:
                applied.append((label, t.count(SENTINEL)))
    if applied:
        for label, cnt in applied:
            print(f"{label} 已应用（检测到 {SENTINEL} ×{cnt} 标记）")
        sys.exit(0 if check_only else 3)
    n1 = apply_or_check(gen, OPS_META, check_only, "gen")
    n2 = apply_or_check(gyp, GYP_META, check_only, "gyp")
    if check_only:
        print(f"check OK: gen {n1}/{len(OPS_META)} ops + gyp {n2}/{len(GYP_META)} ops 按序全命中")
    else:
        print(f"applied gen {n1}/{len(OPS_META)} ops + gyp {n2}/{len(GYP_META)} ops（arc-weme-batch21 窗口事件掩码域 ARC 迁移）")


if __name__ == "__main__":
    main()
