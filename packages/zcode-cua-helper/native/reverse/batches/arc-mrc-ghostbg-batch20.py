#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ARC 低危双域试点批（批次 20，2026-11-22）——arc-mrc-ghostbg-batch20.py

任务=迁移施工1·全域 ARC 迁移第二程双域批：ghost_cursor+background_input 两在位
TU 翻 -fobjc-arc（批次 19 duotu 已拆独立 TU——本批「在位翻旗」：TU 文件不动，
编译旗经按域静态库组承载，waitstate_arc/weme_arc 先例扩展）：
  ① binding.gyp 三新目标（GY01）：ax_native_mac_bg_arc/ax_native_mac_ghost_arc
     （-fobjc-arc，旗面/SDK 26.2 钉扎与主目标逐字同）+ax_native_mac_pip（无旗
     ——纯拓扑承载）；主目标 dependencies 五库序=bg→ghost→pip→waitstate→weme，
     sources 收敛单 ax_macos.mm。pip 同库化=初始化序门保序实测所迫：探针 A（全
     MRC 拓扑对照，/tmp/batch20-arc-ghostbg/probeA-*.log）实证 bg/ghost 库化而
     pip 留主目标会使 __mod_init_func ctor 序漂移为 ax→pip→bg→ghost；pip 同库化
     后序=基线=官方域序 ax→bg→ghost→pip（探针 J+ARC 终态 7 枚逐一符号化实测）。
  ② 生成器 ghost 域手动 RC 8 位点退役（GB01-GB07：RebuildScreenWindows
     fxLayers 拆层/窗对释放两处+BuildGroupLayers 五对+GroupFxLayer 强槽一处）——
     ARC 强成员/强槽赋值承载（objc_storeStrong 释旧保新/析构释放，官方 ARC 同构）；
     结构体面（GB08/GB09 注释 ARC 化：GhostGroup 渲染指针五枚+vector<CALayer*>、
     GhostScreenWindow win/view 双成员）；块面（GB12 gongren14 变体
     Block_copy/release→[b copy]/作用域释放——仅 GONGREN_BLOCK_SELFTEST 变体
     构建编译，产面零差）；TU 前言 ARC 编译注（GB10/GB11）；尾部 APPLIED 标记
     （GB13）。bg_input 域零代码改——域内 retain]/release]/autorelease] 逐面
     grep=0/0/0（纯 CF 面 CFRetain/CFRelease 15 处 ARC 合法），纯翻旗。
官方基准界址（nm [S]）：__GLOBAL__sub_I ax 0x522c8/bg 0x5ccfc/ghost 0x70b9c/
pip 0x92954（section size 0x20=4×8B 实测）；我方翻旗后 7 枚=上述域序+DroraTuInit
1-3（c4-assets-batch12 既有补发射，pip TU 内位次不变）。
账簿 arc 桶回收（nm 实测）：ea8_32s 对（ghost_cursor_show_focus_rect 块）+
vector<__strong CALayer*> __append/__throw_length_error+ea8_32c64_GhostVisibilityProbe
对+ea8_48c67_string 对=8 枚官方在册符号自然现形（MRC 侧 e8_ 无 a 旗形 6 枚同步
消隐）；canon v2.1 official-only 165→157、ours-extra 305→302（同环境 base/ARC
双侧实测）。导出面 136 不变。
用法：
  python3 arc-mrc-ghostbg-batch20.py <generate-mac-rebuilt.py> [binding.gyp]   # 应用
  python3 arc-mrc-ghostbg-batch20.py <generate-mac-rebuilt.py> --check        # 只验锚
（binding.gyp 缺省=<生成器同目录>/binding.gyp——arc-weme-batch21 双文件先例。）
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验证记录见 batches/arc-mrc-ghostbg-batch20.md。
"""

import json
import os
import sys

SENTINEL = "arc-mrc-ghostbg-batch20"  # 无括号全名（GB13 尾标记 md 引用行恰 1 处；GB01-12 短名 [arc-mrc-ghostbg] 不计）
OPS_META = json.loads("""
[
 {
  "id": "GB01-RebuildScreenWindows-fxLayers拆层退役",
  "old": "      for (CALayer *l : g.fxLayers) {\\n        [l removeFromSuperlayer];\\n        [l release];\\n      }",
  "new": "      for (CALayer *l : g.fxLayers) {\\n        [l removeFromSuperlayer];\\n      }  // [arc-mrc-ghostbg] ARC：元素释旧由 clear() 析构承载（原手动 release 退役）"
 },
 {
  "id": "GB02-RebuildScreenWindows-窗对释放退役",
  "old": "    for (const GhostScreenWindow &sw : g_ghostScreens) {\\n      [sw.view release];\\n      [sw.win release];  // setReleasedWhenClosed:NO：release 不关窗\\n    }\\n    g_ghostScreens.clear();",
  "new": "    // [arc-mrc-ghostbg] ARC：__strong 成员（win/view）随 vector 元素析构释放\\n    //（setReleasedWhenClosed:NO：release 不关窗；析构序=逆声明序 view→win，与原\\n    // 手动 release 序一致）。\\n    g_ghostScreens.clear();"
 },
 {
  "id": "GB03-BuildGroupLayers-groupLayer对",
  "old": "    [g.groupLayer release];\\n    g.groupLayer = [root retain];",
  "new": "    g.groupLayer = root;  // [arc-mrc-ghostbg] ARC 强成员赋值=释旧保新（原手动对等价）"
 },
 {
  "id": "GB04-BuildGroupLayers-cursorLayer对",
  "old": "    [g.cursorLayer release];\\n    g.cursorLayer = [cur retain];",
  "new": "    g.cursorLayer = cur;  // [arc-mrc-ghostbg] 同上（释旧保新）"
 },
 {
  "id": "GB05-BuildGroupLayers-badgeLayer对",
  "old": "    [g.badgeLayer release];\\n    g.badgeLayer = [badgeBox retain];",
  "new": "    g.badgeLayer = badgeBox;  // [arc-mrc-ghostbg] 同上（释旧保新）"
 },
 {
  "id": "GB06-BuildGroupLayers-badgeTextBox+TextLayer两对",
  "old": "    [g.badgeTextBox release];\\n    g.badgeTextBox = [badgeWrap retain];\\n    [g.badgeTextLayer release];\\n    g.badgeTextLayer = [text retain];",
  "new": "    g.badgeTextBox = badgeWrap;    // [arc-mrc-ghostbg] 同上（释旧保新）\\n    g.badgeTextLayer = text;       // [arc-mrc-ghostbg] 同上（释旧保新）"
 },
 {
  "id": "GB07-GroupFxLayer-强槽赋值",
  "old": "    g.fxLayers[(size_t)idx] = [l retain];",
  "new": "    g.fxLayers[(size_t)idx] = l;  // [arc-mrc-ghostbg] ARC 强槽赋值（原手动 retain 等价）"
 },
 {
  "id": "GB08-GhostGroup渲染指针注释ARC化",
  "old": "  // [批次 ghost-render] 渲染指针（官方 +0x20/+0x28/+0x38/+0x40/+0x128 槽位语义；\\n  // C++ 侧手动 retain/release，进程级持有）",
  "new": "  // [批次 ghost-render] 渲染指针（官方 +0x20/+0x28/+0x38/+0x40/+0x128 槽位语义；\\n  // [arc-mrc-ghostbg] ARC __strong 成员——objc_storeStrong 承载释旧保新/析构释放\\n  //（原 C++ 侧手动 retain/release 已退役；官方 ARC 同构））"
 },
 {
  "id": "GB09-GhostScreenWindow成员注释ARC化",
  "old": "struct GhostScreenWindow {\\n  NSWindow *win = nil;     // +0x00（官方 retain）\\n  NSView *view = nil;      // +0x08（官方 retain）",
  "new": "struct GhostScreenWindow {\\n  NSWindow *win = nil;     // +0x00（[arc-mrc-ghostbg] ARC __strong——官方 retain 同构）\\n  NSView *view = nil;      // +0x08（[arc-mrc-ghostbg] ARC __strong）"
 },
 {
  "id": "GB10-ghost_preamble-ARC编译注",
  "old": "    ghost_preamble = (\\n        \\"// ax_native ghost_cursor 语义重建源文件（[duotu19] 自 ax_native_mac.mm 拆出——\\\\n\\"\\n        \\"// 5g ghost 状态机/5h ghost_motion/泵与反馈管线/Ghost* NAPI 面/RegisterGhostCursor\\\\n\\"\\n        \\"// +C-ABI 面 9 枚（官方 _ghost_cursor_* T 符号同构）；本文件由 generate-mac-rebuilt.py\\\\n\\"\\n        \\"// 生成——改实现改生成器，勿手编。\\\\n\\"",
  "new": "    ghost_preamble = (\\n        \\"// ax_native ghost_cursor 语义重建源文件（[duotu19] 自 ax_native_mac.mm 拆出——\\\\n\\"\\n        \\"// 5g ghost 状态机/5h ghost_motion/泵与反馈管线/Ghost* NAPI 面/RegisterGhostCursor\\\\n\\"\\n        \\"// +C-ABI 面 9 枚（官方 _ghost_cursor_* T 符号同构）；本文件由 generate-mac-rebuilt.py\\\\n\\"\\n        \\"// 生成——改实现改生成器，勿手编。\\\\n\\"\\n        \\"// [arc-mrc-ghostbg] 本 TU 以 -fobjc-arc 编译（binding.gyp static_library\\\\n\\"\\n        \\"// ax_native_mac_ghost_arc——官方 ghost_cursor.mm 同为 ARC，账簿 arc 桶\\\\n\\"\\n        \\"// vector<__strong CALayer*> 族/ea8_32s 块 helper 对即本域面）。\\\\n\\""
 },
 {
  "id": "GB11-bg_preamble-ARC编译注",
  "old": "    bg_text = (_tu_preamble(\\"background_input_macos\\",\\n                \\"5i-2 SkyLight/WindowTarget 基础+5i-5 焦点会话状态机+ToWindow/Begin-End 族\\"\\n                \\"+BackgroundInputWorker+PublishGhostMove/Click（官方 0x5c884/0x5cc74 归属）\\"\\n                \\"+ZCodePostKeyboardEventToWindow/SetCpsActivationDisabled/\\"\\n                \\"background_input_ms_since_focus_end_for_pid+RegisterBackgroundInput\\")",
  "new": "    bg_text = (_tu_preamble(\\"background_input_macos\\",\\n                \\"5i-2 SkyLight/WindowTarget 基础+5i-5 焦点会话状态机+ToWindow/Begin-End 族\\"\\n                \\"+BackgroundInputWorker+PublishGhostMove/Click（官方 0x5c884/0x5cc74 归属）\\"\\n                \\"+ZCodePostKeyboardEventToWindow/SetCpsActivationDisabled/\\"\\n                \\"background_input_ms_since_focus_end_for_pid+RegisterBackgroundInput；\\"\\n                \\"[arc-mrc-ghostbg] 本 TU 以 -fobjc-arc 编译（binding.gyp static_library \\"\\n                \\"ax_native_mac_bg_arc）——域内零 ObjC 手动 RC（纯 CF 面 CFRetain/\\"\\n                \\"CFRelease ARC 合法），纯翻旗零代码改\\")"
 },
 {
  "id": "GB12-gongren变体块面ARC化",
  "old": "        \\"\\\\n#if defined(GONGREN_BLOCK_SELFTEST)\\\\n\\"\\n        \\"// [duotu19] gongren14 ghost 族（GhostVisibilityProbe c64 形）——类型在位本 TU，\\\\n\\"\\n        \\"// 经 header 守卫声明供主 TU GongrenBlockSelftest::runAll 外调；仅变体构建编译。\\\\n\\"\\n        \\"int gongren14_ghost_probe_family_selftest() {\\\\n\\"\\n        \\"  auto probe = std::make_shared<GhostVisibilityProbe>();\\\\n\\"\\n        \\"  void (^b)() = ^{ (void)probe; };\\\\n\\"\\n        \\"  int rc = GongrenRoundtripBlock(b, ^{ (void)probe; });\\\\n\\"\\n        \\"  Block_release(b);\\\\n\\"\\n        \\"  return rc;\\\\n\\"\\n        \\"}\\\\n\\"\\n        \\"#include <Block.h>\\\\n\\"\\n        \\"static int GongrenRoundtripBlock(void (^b)(), void (^invoke)()) {\\\\n\\"\\n        \\"  if (b == nullptr) return 1;\\\\n\\"\\n        \\"  void (^heap)() = (void (^)())Block_copy((const void *)b);\\\\n\\"\\n        \\"  if (heap == nullptr) return 2;\\\\n\\"\\n        \\"  invoke();\\\\n\\"\\n        \\"  heap();\\\\n\\"\\n        \\"  Block_release(heap);\\\\n\\"\\n        \\"  return 0;\\\\n\\"\\n        \\"}\\\\n\\"\\n        \\"#endif\\\\n\\")",
  "new": "        \\"\\\\n#if defined(GONGREN_BLOCK_SELFTEST)\\\\n\\"\\n        \\"// [duotu19] gongren14 ghost 族（GhostVisibilityProbe c64 形）——类型在位本 TU，\\\\n\\"\\n        \\"// 经 header 守卫声明供主 TU GongrenBlockSelftest::runAll 外调；仅变体构建编译。\\\\n\\"\\n        \\"// [arc-mrc-ghostbg] 变体面 ARC 化：块对象 ARC 自动管理（[b copy] 承载\\\\n\\"\\n        \\"// Block_copy、出作用域自动释放承载 Block_release——MRC 对退役，产面零行为差）。\\\\n\\"\\n        \\"int gongren14_ghost_probe_family_selftest() {\\\\n\\"\\n        \\"  auto probe = std::make_shared<GhostVisibilityProbe>();\\\\n\\"\\n        \\"  void (^b)() = ^{ (void)probe; };\\\\n\\"\\n        \\"  int rc = GongrenRoundtripBlock(b, ^{ (void)probe; });\\\\n\\"\\n        \\"  return rc;\\\\n\\"\\n        \\"}\\\\n\\"\\n        \\"static int GongrenRoundtripBlock(void (^b)(), void (^invoke)()) {\\\\n\\"\\n        \\"  if (b == nullptr) return 1;\\\\n\\"\\n        \\"  void (^heap)() = [b copy];\\\\n\\"\\n        \\"  if (heap == nullptr) return 2;\\\\n\\"\\n        \\"  invoke();\\\\n\\"\\n        \\"  heap();\\\\n\\"\\n        \\"  return 0;\\\\n\\"\\n        \\"}\\\\n\\"\\n        \\"#endif\\\\n\\")"
 },
 {
  "id": "GB13-尾部APPLIED标记",
  "old": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。",
  "new": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。\\n\\n# [GHOSTBG20-APPLIED] ARC 低危双域试点批（批次 20，arc-mrc-ghostbg）：ghost_cursor+\\n# background_input 两在位 TU 翻 -fobjc-arc（binding.gyp static_library\\n# ax_native_mac_ghost_arc/ax_native_mac_bg_arc）；pip_window.mm 迁无旗静态库\\n# ax_native_mac_pip+主目标源收敛单 ax_macos.mm——探针 A 实证（/tmp/batch20-arc-\\n# ghostbg，全 MRC 拓扑对照）：bg/ghost 库化而 pip 留主目标会使 __mod_init_func\\n# ctor 序漂移为 ax→pip→bg→ghost；pip 同库化后序=基线=官方域序 ax→bg→ghost→pip。\\n# ghost 域手动 RC 8 位点退役（RebuildScreenWindows fxLayers/窗对两处+BuildGroupLayers\\n# 五对+GroupFxLayer 槽一处）——ARC 强成员/强槽赋值承载；gongren14 变体块面\\n# Block_copy/release→[b copy]/作用域释放。bg_input 域零代码改（纯 CF 面 ARC 合法）。\\n# 导出面 136 不变。证据链见 batches/arc-mrc-ghostbg-batch20.md。"
 }
]
""")
GYP_META = json.loads("""
[
 {
  "id": "GY01-三静态库目标+主目标单源",
  "old": "    {\\n      \\"target_name\\": \\"ax_native_mac_rebuilt\\",\\n      \\"dependencies\\": [\\n        \\"ax_native_mac_waitstate_arc\\",\\n        \\"ax_native_mac_weme_arc\\"\\n      ],\\n      \\"sources\\": [\\n        \\"src/ax_macos.mm\\",\\n        \\"src/background_input_macos.mm\\",\\n        \\"src/ghost_cursor.mm\\",\\n        \\"src/pip_window.mm\\"\\n      ],\\n",
  "new": "    {\\n      \\"target_name\\": \\"ax_native_mac_bg_arc\\",\\n      \\"type\\": \\"static_library\\",\\n      \\"sources\\": [\\n        \\"src/background_input_macos.mm\\"\\n      ],\\n      \\"include_dirs\\": [\\n        \\"../../../../node_modules/node-addon-api\\"\\n      ],\\n      \\"defines\\": [\\n        \\"NAPI_DISABLE_CPP_EXCEPTIONS\\",\\n        \\"NAPI_VERSION=9\\"\\n      ],\\n      \\"conditions\\": [\\n        [\\n          \\"OS=='mac'\\",\\n          {\\n            \\"xcode_settings\\": {\\n              \\"OTHER_CFLAGS\\": [\\n                \\"-U__cpp_exceptions\\",\\n                \\"-Wno-builtin-macro-redefined\\",\\n                \\"-isysroot\\",\\n                \\"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\\\\"$S\\\\\\" ]; then echo \\\\\\"$S\\\\\\"; else echo \\\\\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\\\\" >&2; exit 2; fi)\\",\\n                \\"-fobjc-arc\\"\\n              ],\\n              \\"CLANG_CXX_LANGUAGE_STANDARD\\": \\"c++17\\",\\n              \\"GCC_ENABLE_CPP_EXCEPTIONS\\": \\"YES\\",\\n              \\"MACOSX_DEPLOYMENT_TARGET\\": \\"11.0\\"\\n            }\\n          }\\n        ]\\n      ]\\n    },\\n    {\\n      \\"target_name\\": \\"ax_native_mac_ghost_arc\\",\\n      \\"type\\": \\"static_library\\",\\n      \\"sources\\": [\\n        \\"src/ghost_cursor.mm\\"\\n      ],\\n      \\"include_dirs\\": [\\n        \\"../../../../node_modules/node-addon-api\\"\\n      ],\\n      \\"defines\\": [\\n        \\"NAPI_DISABLE_CPP_EXCEPTIONS\\",\\n        \\"NAPI_VERSION=9\\"\\n      ],\\n      \\"conditions\\": [\\n        [\\n          \\"OS=='mac'\\",\\n          {\\n            \\"xcode_settings\\": {\\n              \\"OTHER_CFLAGS\\": [\\n                \\"-U__cpp_exceptions\\",\\n                \\"-Wno-builtin-macro-redefined\\",\\n                \\"-isysroot\\",\\n                \\"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\\\\"$S\\\\\\" ]; then echo \\\\\\"$S\\\\\\"; else echo \\\\\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\\\\" >&2; exit 2; fi)\\",\\n                \\"-fobjc-arc\\"\\n              ],\\n              \\"CLANG_CXX_LANGUAGE_STANDARD\\": \\"c++17\\",\\n              \\"GCC_ENABLE_CPP_EXCEPTIONS\\": \\"YES\\",\\n              \\"MACOSX_DEPLOYMENT_TARGET\\": \\"11.0\\"\\n            }\\n          }\\n        ]\\n      ]\\n    },\\n    {\\n      \\"target_name\\": \\"ax_native_mac_pip\\",\\n      \\"type\\": \\"static_library\\",\\n      \\"sources\\": [\\n        \\"src/pip_window.mm\\"\\n      ],\\n      \\"include_dirs\\": [\\n        \\"../../../../node_modules/node-addon-api\\"\\n      ],\\n      \\"defines\\": [\\n        \\"NAPI_DISABLE_CPP_EXCEPTIONS\\",\\n        \\"NAPI_VERSION=9\\"\\n      ],\\n      \\"conditions\\": [\\n        [\\n          \\"OS=='mac'\\",\\n          {\\n            \\"xcode_settings\\": {\\n              \\"OTHER_CFLAGS\\": [\\n                \\"-U__cpp_exceptions\\",\\n                \\"-Wno-builtin-macro-redefined\\",\\n                \\"-isysroot\\",\\n                \\"<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\\\\"$S\\\\\\" ]; then echo \\\\\\"$S\\\\\\"; else echo \\\\\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\\\\\\" >&2; exit 2; fi)\\"\\n              ],\\n              \\"CLANG_CXX_LANGUAGE_STANDARD\\": \\"c++17\\",\\n              \\"GCC_ENABLE_CPP_EXCEPTIONS\\": \\"YES\\",\\n              \\"MACOSX_DEPLOYMENT_TARGET\\": \\"11.0\\"\\n            }\\n          }\\n        ]\\n      ]\\n    },\\n    {\\n      \\"target_name\\": \\"ax_native_mac_rebuilt\\",\\n      \\"dependencies\\": [\\n        \\"ax_native_mac_bg_arc\\",\\n        \\"ax_native_mac_ghost_arc\\",\\n        \\"ax_native_mac_pip\\",\\n        \\"ax_native_mac_waitstate_arc\\",\\n        \\"ax_native_mac_weme_arc\\"\\n      ],\\n      \\"sources\\": [\\n        \\"src/ax_macos.mm\\"\\n      ],\\n"
 }
]
""")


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
        print(f"applied gen {n1}/{len(OPS_META)} ops + gyp {n2}/{len(GYP_META)} ops（arc-mrc-ghostbg-batch20 ARC 低危双域试点：ghost_cursor+background_input 翻旗）")


if __name__ == "__main__":
    main()
