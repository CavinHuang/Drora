#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 还原自发行 bundle —— win32 addon 逆向还原线生成器（纪律见下），产物为还原文件。
#
# 还原纪律（本仓 AGENTS.md / specs/cua-restoration-manifest.md）：
#   - 冻结还原资产零触碰（upstream/ 切段、官方参照副本、vendored 字节）；
#   - 还原代码改动须带官方证据注释（文件 + 行号/字节偏移），本脚本的
#     「前体/中部/尾部 sha256 锁 + 机器管理实现块 + 机器管理注册表」即零漂移铁律
#     的体现——三段锁区任何手改都会被 --verify 拦下，两机器区只能经本脚本重生；
#   - 产物 src/ax_native_win.cc：改实现/改面清单改本脚本再重跑，勿手编
#     （mac 线手编残体事故教训见 generate-mac-rebuilt.py 头注）。
#
# 设计文档：specs/win32-cua-0.6.5-implementation-design.md
#   §四 L0.2 生成器脚手架（本脚本；不泛化 mac 生成器——win 无符号表、注册表由
#            data JSON 驱动；mac 为全文内嵌实现区，win 因 0.5.13 语义底座体量与
#            CRLF/BOM 字节保真采用「三段 sha256 锁 + 机器管理实现块」等价模型）
#   §四 L1  三批施工（W1 追赶 3〔2026-11-10 已落地〕/ W2 mac 血统 22 / W3 win 专属 22）
#   §五     施工序 W0-W4；§六 验收矩阵 L0 行「生成器 dry-run 注册面=目标面」
#
# 数据基座：data/win32-3.17.2-napi-functions.json —— 官方 0.6.5 win32-x64 addon
# 96 面（sha 11f8bc9c…）。W1 后 faces：官方 96 / vendored 0.6.3 官方 52 /
# 还原线 52（追赶 3 已并入 WIN_IMPLEMENTED，delta_repo…missing 已清空）。
"""ax_native_win.cc 生成器（win32 CUA 0.6.5 对齐；W1 批已收）。

产物结构（specs §L0.2 等价模型；消费方 reverse/binding.gyp:9 零改动）：

  src/ax_native_win.cc = 前体（BOM 起至「注册」banner 前 —— 0.5.13/0.6.3 语义底座，
                          sha256 锁 PRE_SHA；手改即 FAIL）
                       + 机器管理实现块（标记包裹，本脚本所有——W1 追赶 3 面落此，
                          W2/W3 批逐批追加；块内手改会在重跑时被覆盖，--verify 报漂移）
                       + 中部（banner + InitModule 开脸 + reg lambda，sha256 锁 MID_SHA）
                       + 注册表（WIN_IMPLEMENTED 生成，机器管理区）
                       + 尾部（return exports 至文件尾，sha256 锁 TAIL_SHA）

行尾与 BOM：读取时把 CRLF 规范化为 LF（win 机 autocrlf 检出为 CRLF、mac/git index 为
LF——mac W0 版生成器的 LF-only 正则在 win 检出下失配即此坑），产物恒写 LF+BOM，
与 git index 字节一致（git status 恒净）。

用法（在 native/reverse/ 下运行）：
  python3 generate-win-rebuilt.py                 # 生成（字节不变时零写入）
  python3 generate-win-rebuilt.py --verify        # 零漂移铁门：产物写临时文件与现
                                                  # src/ax_native_win.cc 逐字节比对
                                                  # （LF 规范化后），不一致 exit 1
  python3 generate-win-rebuilt.py --list-pending  # 按批次（W1/W2/W3）打印待实现面
"""

import argparse
import hashlib
import json
import os
import os.path as osp
import re
import sys
import tempfile

HERE = osp.dirname(osp.abspath(__file__))
DATA_REL = "data/win32-3.17.2-napi-functions.json"
SRC_REL = "src/ax_native_win.cc"
DATA_PATH = osp.join(HERE, DATA_REL)
SRC_PATH = osp.join(HERE, SRC_REL)

# ---------------------------------------------------------------------------
# 已实现面（WIN_IMPLEMENTED）—— 52 面（W1 批 2026-11-10 收 3：activateWindow /
# launchApplicationAsync / listInstalledApplicationsAsync，vendored 0.6.3 已有、
# 还原线自 0.5.13 期参照起从未追赶，本轮以官方 0.6.5 addon 探针对齐补齐）。
#
# 机械提取自 src/ax_native_win.cc 的 reg() 调用序列（顺序保持文件内字母序）。
# 还原线面账 = data JSON faces.repo_reverse_line_ax_native_win_cc:52。
# ---------------------------------------------------------------------------
WIN_IMPLEMENTED = [
    "activateApplication",
    "activateApplicationByAumid",
    "activateWindow",                      # W1 追赶批
    "applicationIconPngAsync",
    "applicationInfo",
    "applicationInfoByAumid",
    "cancelInputHoldsForSession",
    "cancelPendingInputHolds",
    "captureApp",
    "captureMonitorPngAsync",
    "captureWindowImage",
    "captureWindowPngCompositeAsync",     # W3 win 专属批
    "captureWindowPngVerifiedAsync",
    "classifyPostMessageDelivery",        # W3 win 专属批
    "clickAtPoint",
    "clickAtPointAsync",                  # W3 win 专属批
    "cursorPoint",
    "displays",
    "dpiAwarenessInfo",
    "drag",
    "elementAtPoint",
    "elementPatternCallAsync",            # W3 win 专属批
    "elementValueReadAsync",              # W3 win 专属批
    "enumerateSurfacesForFrame",          # W3 win 专属批
    "ghostBeginAction",                    # W2 mac 血统批
    "ghostBeginActionWithTitle",
    "ghostClickRipple",
    "ghostEndAction",
    "ghostHide",
    "ghostInit",
    "ghostMove",
    "ghostPaletteSelftest",
    "ghostRemoveSession",
    "ghostSessionTurnEnd",
    "ghostSetCapture",
    "ghostSetEnabled",
    "ghostSetMultiCursorEnabled",
    "ghostSetRequestSession",
    "ghostShow",
    "ghostState",
    "frameWindowContext",                 # W3 win 专属批
    "getDispatchWindowId",                # W3 win 专属批
    "getForegroundRootWindowId",          # W3 win 专属批
    "getWindowId",                         # W2 mac 血统批（杂项）
    "hasActiveInputHolds",                 # W2 mac 血统批（杂项）
    "hitTestInvokeAtPointAsync",          # W3 win 专属批
    "holdKeyGlobal",
    "holdKeyGlobalAsync",
    "invokeAcceleratorAsync",             # W3 win 专属批
    "isFocusStealPrevented",
    "isInteractiveSession",
    "isScreenCaptureSupported",
    "isTargetElevated",
    "isTrusted",
    "keyDownGlobal",
    "keyUpGlobal",
    "launchApplicationAsync",              # W1 追赶批
    "listApplications",
    "listInstalledApplicationsAsync",      # W1 追赶批
    "listWindows",
    "mouseDown",
    "mouseUp",
    "moveTo",
    "pasteboardAwaitProvidedRead",         # W2 mac 血统批
    "pasteboardBeginProvidedPaste",
    "pasteboardFinishProvidedPaste",
    "pasteboardMarkProvidedPasteDispatched",
    "performAction",
    "postMessageCharAsync",               # W3 win 专属批
    "postMessageClickAsync",
    "postMessageDragAsync",
    "postMessageKeyAsync",
    "postMessageScrollAsync",
    "pressKeyGlobal",
    "preventActivation",
    "probeAccessibility",
    "probeAccessibilityStatus",
    "processExecutablePath",
    "readClipboardTextAsync",
    "readElement",
    "reenableActivation",
    "restoreForegroundWindow",            # W3 win 专属批
    "screenCaptureProbeWindows",
    "screenCaptureStatus",
    "scrollAt",
    "scrollElement",                      # W3 win 专属批
    "selectText",
    "setFocused",
    "setValue",
    "setValueReadbackAsync",              # W3 win 专属批
    "startupError",
    "typeTextGlobal",
    "typeTextGlobalAsync",                # W3 win 专属批
    "winAxElementFromToken",              # W3 win 专属批
    "winAxElementRelease",                # W3 win 专属批
    "windowsOperationScene",              # W4 收口批（97 面）
    "writeClipboardTextAsync",
]

# 注册符号约定：reg("<name>", <Name 首字母大写>)。现 52 面全部符合；未来面若
# 不符合（如 $ 字符或前缀风格不同），在此登记显式符号，勿改约定推导。
SYMBOL_OVERRIDES = {}

# ---------------------------------------------------------------------------
# 批次表 —— 出处：specs/win32-cua-0.6.5-implementation-design.md §四 L1
# 「addon 逆向重建（win 机主战场，三批）」+ §五施工序 W1/W2/W3。
# 批次表与数据基座的一致性由 validate_data() 逐项断言（W1 == data JSON
# delta_repo_reverse_line_vs_vendored_0_6_3.missing〔W1 后已清空〕；
# W2∪W3 == delta_vs_vendored added 44 面；pending 恰为 96 − 52 = 44，0/22/22）。
# ---------------------------------------------------------------------------

# W1 批（追赶 3 + ABI 切换）——2026-11-10 已落地并入 WIN_IMPLEMENTED：
# activateWindow / launchApplicationAsync / listInstalledApplicationsAsync
# （AUMID 激活链；vendored 0.6.3 JS 引用 7/3/1 次，strings 实证；行为锚=官方
# 0.6.5 addon fresh-process 探针，证据注释见机器管理实现块内逐条 [E] 标注）。
W1_CATCH_UP = []

# W2 批（mac 血统 22）——2026-11-11 已落地并入 WIN_IMPLEMENTED：ghost 16 +
# pasteboard 4 + getWindowId + hasActiveInputHolds。行为锚=官方 0.6.5 win addon
# fresh-process 探针（probe-one-win ghost/pasteboard/getWindowId/
# hasActiveInputHolds 四面 + 三轮判别探针）；ghost 常量走
# ghost-shared-constants.json 单一出处（palette.rgb 注入 ghostPaletteSelftest）。
# 注：win 官方 ghost 形态较 mac 大幅薄化（state 8 键/无组状态机/multiCursorEnabled
# 恒 true/ready=enabled∧move|ripple），见 W2_IMPL 段注释逐条 [E]。
W2_GHOST = []
W2_PASTEBOARD = []
W2_MISC = []
W2_MAC_LINEAGE = []

# ghost 共享常量单一出处 data/ghost-shared-constants.json（specs §四 L0.3）：
# W2 批起由本生成器消费（palette.rgb 注入 ghostPaletteSelftest；motion 采样与
# geometry 键为 mac 专属自检面，win 96 面无此二导出，暂不注入）。
GHOST_SHARED_CONSTANTS_PATH = "data/ghost-shared-constants.json"

W3_POST_MESSAGE = []
W3_UIA_LADDER = []
W3_SURFACE = []
W3_MISC = []
W3_WIN_DEEP = []
# W3 批（win 专属 22）——2026-11-11 已落地并入 WIN_IMPLEMENTED（faces 96/96 齐）。
# 逐域实现见 W3_IMPL 段（postMessage 5/UIA 梯 4/surface 6/杂项 7）；[I] 项
#（layer 内部计数/焦点守卫方向/owned 关系名等）逐函数注释如实标注。

# ---------------------------------------------------------------------------
# 产物四区模型：前体 / 机器管理实现块 / 中部 / 注册表 / 尾部。
# 前体、中部、尾部为锁区（sha256 钉扎现字节——0.5.13/0.6.3 语义底座原样透传，
# 手改即 FAIL）；机器管理实现块与注册表为本脚本所有（重跑即覆盖手改）。
# ---------------------------------------------------------------------------

BANNER = (
    "// ============================================================================\n"
    "// 注册\n"
    "// ============================================================================\n"
)

# 三段锁（LF 规范化字节口径；前体锁含 PRECURSOR_PATCHES 补丁后字节——
# 2026-11-10 W1 批初钉，2026-11-11 W2 批随锁区补丁 1 重钉）。改锁区必须带官方
# 证据链并经 PRECURSOR_PATCHES + 重锁本值——与手改 .cc 等价违规。
# 2026-11-11 W4 批随锁区补丁 2-7 重钉（probeWindows/listApplications 键形与滤集/
# ref :generation: 尾标——parity-native 基面差距四项六补丁）
PRE_SHA = "4f4e2acd759326a1d702ee6fc8a978b603bfc04dedd17922d9d1e5d161673a73"
# （2026-11-11 W4 二轮：补丁 1b TOOLWINDOW 条件化 + 7 ParseRef 负段）
MID_SHA = "93afb3a38fee51558519ccd669df18ce6f3693a707cdb3289234a5cc12a5c541"
TAIL_SHA = "8a9ce88717651859c4256abb967b0db049330565a0cbc984d653d96a2dc6d743"

# ---------------------------------------------------------------------------
# 锁区补丁（前体 byte 级有据变更）：每条 = (原字节段, 新字节段, 证据注)。锁的
# PRE_SHA 恒对「补丁后」字节；补丁表即锁区变更审计账（apply 时旧段恰一次命中或
# 新段已在场，否则 FAIL）。经生成器落锁区改动，仍禁止手改 .cc。
# ---------------------------------------------------------------------------
PRECURSOR_PATCHES = [
    (
        "  result.Set(\"ok\", Napi::Boolean::New(env, ok));\n"
        "  result.Set(\"text\", ok ? Napi::Value(Napi::String::New(env, Narrow(text)))"
        " : env.Null());\n",
        "  // [E] 官方 0.6.5 win 探针（2026-11-11，provided-paste 接管态读取）失败路径：\n"
        "  // {ok:false, error:\"invalid_data\"}（无 text 槽）；成功 {ok:true, text} 原形。\n"
        "  if (!ok) {\n"
        "    auto errObj = Napi::Object::New(env);\n"
        "    errObj.Set(\"ok\", Napi::Boolean::New(env, false));\n"
        "    errObj.Set(\"error\", Napi::String::New(env, \"invalid_data\"));\n"
        "    deferred.Resolve(errObj);\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  result.Set(\"ok\", Napi::Boolean::New(env, true));\n"
        "  result.Set(\"text\", Napi::String::New(env, Narrow(text)));\n",
        "readClipboardTextAsync 失败形状对齐（W2 批 pasteboard 探针发现的相邻面差距："
        "接管态官方 {ok:false,error:invalid_data}，0.5.13 还原稿为 {ok:false,text:null}）",
    ),
    ("        LONG_PTR ex = GetWindowLongW(hwnd, GWL_EXSTYLE);\n        if (ex & WS_EX_TOOLWINDOW) return TRUE;\n", "        // [E] 2026-11-11 parity-native：官方 0.6.5 probeWindows/listApplications\n        // 含 TOOLWINDOW 系（PixPin/ZcodeGhostCursorOverlay/NVIDIA Overlay 等 12 窗\n        // 实证差集）——TOOLWINDOW 滤除废除（0.5.13 期口径）。\n",
        "EnumTopWindows：TOOLWINDOW 滤除废除（W4 parity 差集实证）"),
    ("        int len = GetWindowTextLengthW(hwnd);\n        if (len == 0) return TRUE;\n        WindowEntry e;\n", "        // [E] 2026-11-11 parity-native：官方 listApplications 含空名条目\n        //（explorer pid 16832 name=\"\" 实证）——空标题滤除废除。\n        WindowEntry e;\n",
        "EnumTopWindows：空标题滤除废除（W4 parity 实证）"),
    ("static Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active) {\n  auto obj = Napi::Object::New(env);\n  obj.Set(\"pid\", Napi::Number::New(env, (double)e.pid));\n  obj.Set(\"name\", Napi::String::New(env, Narrow(e.title)));\n  obj.Set(\"bundle_id\", Napi::String::New(env, Narrow(e.exe_path)));\n  obj.Set(\"aumid\", e.aumid.empty() ? env.Null() : Napi::Value(Napi::String::New(env, Narrow(e.aumid))));\n  obj.Set(\"active\", Napi::Boolean::New(env, active));\n  return obj;\n}\n", "static Napi::Object AppEntryToJs(Napi::Env env, const WindowEntry& e, bool active) {\n  // [E] 2026-11-11 parity-native：官方 0.6.5 app 条目 6 键（尾键 window_id=该条目\n  // 窗口 HWND——listApplications=逐窗条目制，官方 explorer 空名窗实证）。\n  auto obj = Napi::Object::New(env);\n  obj.Set(\"pid\", Napi::Number::New(env, (double)e.pid));\n  obj.Set(\"name\", Napi::String::New(env, Narrow(e.title)));\n  obj.Set(\"bundle_id\", Napi::String::New(env, Narrow(e.exe_path)));\n  obj.Set(\"aumid\", e.aumid.empty() ? env.Null() : Napi::Value(Napi::String::New(env, Narrow(e.aumid))));\n  obj.Set(\"active\", Napi::Boolean::New(env, active));\n  obj.Set(\"window_id\", Napi::Number::New(env, (double)(uintptr_t)e.hwnd));\n  return obj;\n}\n",
        "AppEntryToJs：+window_id 尾键（W4 parity 实证 6 键形）"),
    ("static std::optional<RefData> ParseRef(const std::string& ref) {\n  // \"rt:<pid>:<id>-<id>-...\"\n", "static std::optional<RefData> ParseRef(const std::string& refIn) {\n  // \"rt:<pid>:<id>-<id>-...\"；0.6.5 官方尾部 \":generation:N\" 代际标记——剥除后解析\n  std::string ref = refIn;\n  size_t genMark = ref.rfind(\":generation:\");\n  if (genMark != std::string::npos) ref = ref.substr(0, genMark);\n",
        "ParseRef：容忍 :generation:N 尾标（W4 ref 形态对齐配套）"),
    ("  SafeArrayDestroy(sa);\n  return ref;\n}\n", "  SafeArrayDestroy(sa);\n  // [E] 2026-11-11 官方 0.6.5 ref 形态：\"rt:<pid>:<ids>:generation:N\"（探针全样本\n  // 恒 N=1；win.ts:31017/:31044-31053 消费面按 \":generation:\\d+\" 处理）——补尾标。\n  return ref + \":generation:1\";\n}\n",
        "MakeRef：+ :generation:1 尾标（W4 ref 形态对齐——readElement 跨端往返实证差距）"),
    ("    obj.Set(\"ownerActive\", Napi::Boolean::New(env, w.pid == fg_pid));\n    obj.Set(\"title\", Napi::String::New(env, Narrow(w.title)));\n", "    obj.Set(\"ownerActive\", Napi::Boolean::New(env, w.pid == fg_pid));\n    // [E] 2026-11-11 parity-native：官方 0.6.5 probeWindows 10 键（+acceptsLeftMouseDown，\n    // 键序在 ownerActive 后）；值=!(WS_EX_TRANSPARENT)——GhostCursor/dl-app/clash-verge\n    // 等 12 窗差集实证全部吻合（layered 非 transparent 的 PixPin 工具条=true）。\n    LONG_PTR exStyle = GetWindowLongPtrW(w.hwnd, GWL_EXSTYLE);\n    obj.Set(\"acceptsLeftMouseDown\",\n            Napi::Boolean::New(env, (exStyle & WS_EX_TRANSPARENT) == 0));\n    obj.Set(\"title\", Napi::String::New(env, Narrow(w.title)));\n",
        "ScreenCaptureProbeWindows：+acceptsLeftMouseDown（W4 parity 10 键形）"),
    ("  win.Set(\"main\", Napi::Boolean::New(env, fg));\n  win.Set(\"focused\", Napi::Boolean::New(env, fg));\n  snap.Set(\"window\", win);\n", "  win.Set(\"main\", Napi::Boolean::New(env, fg));\n  win.Set(\"focused\", Napi::Boolean::New(env, fg));\n  // [E] 2026-11-11 parity-native-full：官方 0.6.5 captureApp window 8 键（尾双键\n  // cloaked/minimized）——补齐（DWMWA_CLOAKED 查询 + IsIconic）。\n  int cloakedState = 0;\n  if (SUCCEEDED(DwmGetWindowAttribute(target->hwnd, DWMWA_CLOAKED, &cloakedState,\n                                      sizeof(cloakedState)))) {\n  }\n  win.Set(\"cloaked\", Napi::Boolean::New(env, cloakedState != 0));\n  win.Set(\"minimized\", Napi::Boolean::New(env, IsIconic(target->hwnd) != FALSE));\n  snap.Set(\"window\", win);\n",
        "captureApp window：+cloaked/+minimized 尾键（W4 parity-full 8 键形）"),
    ("  // [E] 2026-11-11 官方 0.6.5 ref 形态：\"rt:<pid>:<ids>:generation:N\"（探针全样本\n  // 恒 N=1；win.ts:31017/:31044-31053 消费面按 \":generation:\\d+\" 处理）——补尾标。\n  return ref + \":generation:1\";\n", "  // [E] 2026-11-11 parity-native-full 勘正：N 为进程级递增计数器（非恒 1——\n  // captureApp(ZCode) 首元素官方 :generation:61 实证，多次注册/查询后增长）。\n  // win.ts:31017/:31044-31053 消费面按 \":generation:\\d+\" 处理。\n  static LONG g_refGeneration = 0;\n  return ref + \":generation:\" + std::to_string(++g_refGeneration);\n",
        "MakeRef：代数=递增计数器（W4 parity-full 勘正 :generation:61）"),
    ("  // [E] 2026-11-11 parity-native-full 勘正：N 为进程级递增计数器（非恒 1——\n  // captureApp(ZCode) 首元素官方 :generation:61 实证，多次注册/查询后增长）。\n  // win.ts:31017/:31044-31053 消费面按 \":generation:\\d+\" 处理。\n  static LONG g_refGeneration = 0;\n  return ref + \":generation:\" + std::to_string(++g_refGeneration);\n", "  // [E] 2026-11-11 W5 勘正：MakeRef 保持裸 \"rt:<pid>:<ids>\"（ResolveRefToElement\n  // 的树走比对与注册表查找键均以裸形态比对——尾标由 ElementToJs 出口附加，\n  // 否则 want(裸) vs MakeRef(带尾标) 恒不等、四老面全 invalid_element）。\n  return ref;\n",
        "MakeRef：尾标回撤至裸形态（W5 根修——树走比对撕裂）"),
    ("static Napi::Object ElementToJs(Napi::Env env, IUIAutomationElement* el, DWORD owner_pid,\n                                bool with_children, int depth) {\n  auto obj = Napi::Object::New(env);\n  std::string ref = MakeRef(owner_pid, el);\n  RegisterElementRef(ref, el);\n", "static Napi::Object ElementToJs(Napi::Env env, IUIAutomationElement* el, DWORD owner_pid,\n                                bool with_children, int depth) {\n  auto obj = Napi::Object::New(env);\n  // [E] 2026-11-11 W5：代数尾标在 JS 出口附加（:generation:N 递增计数器——官方\n  // captureApp(ZCode) :61 实证）；注册表键=带尾标全文（LookupElementRef 精确命中），\n  // MakeRef 裸形态供 ResolveRefToElement 树走比对（W4 补丁 5 原位加尾标致四老面\n  // 全 invalid_element 的根修）。\n  static LONG g_refGeneration = 0;\n  std::string ref = MakeRef(owner_pid, el) + \":generation:\" +\n                  std::to_string(++g_refGeneration);\n  RegisterElementRef(ref, el);\n",
        "ElementToJs：出口加代数尾标+注册带尾标 ref（W5 根修）"),
    ("  auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n  if (!ref) return AxErrorResult(env, \"invalid_element\");\n  IUIAutomationElement* el = ResolveRefToElement(*ref);\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  IUIAutomationValuePattern* p = nullptr;\n", "  // [E] W5：注册表优先（同注册表 ref 精确命中——Chromium 树走不稳已知边界）\n  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());\n  if (!el) {\n    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n    if (!ref) return AxErrorResult(env, \"invalid_element\");\n    el = ResolveRefToElement(*ref);\n  }\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  IUIAutomationValuePattern* p = nullptr;\n",
        "setValue：注册表优先（W5——Chromium 树走 miss 边界）"),
    ("  auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n  if (!ref) return AxErrorResult(env, \"invalid_element\");\n  IUIAutomationElement* el = ResolveRefToElement(*ref);\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  std::string action = info[1].As<Napi::String>().Utf8Value();\n", "  // [E] W5：注册表优先（同 setValue 注）\n  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());\n  if (!el) {\n    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n    if (!ref) return AxErrorResult(env, \"invalid_element\");\n    el = ResolveRefToElement(*ref);\n  }\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  std::string action = info[1].As<Napi::String>().Utf8Value();\n",
        "performAction：注册表优先（W5——Chromium 树走 miss 边界）"),
    ("  if (info.Length() < 1 || !IsStr(info[0]))\n    return AxErrorResult(env, \"illegal_argument\");\n  auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n  if (!ref) return AxErrorResult(env, \"invalid_element\");\n  IUIAutomationElement* el = ResolveRefToElement(*ref);\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n", "  if (info.Length() < 1 || !IsStr(info[0]))\n    return AxErrorResult(env, \"illegal_argument\");\n  // [E] W5：注册表优先（同 setValue 注——Chromium 树走 miss 边界）\n  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());\n  if (!el) {\n    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n    if (!ref) return AxErrorResult(env, \"invalid_element\");\n    el = ResolveRefToElement(*ref);\n  }\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n",
        "setFocused：注册表优先（W5——Chromium 树走 miss 边界）"),
    ("  auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n  if (!ref) return AxErrorResult(env, \"illegal_argument\");\n  IUIAutomationElement* el = ResolveRefToElement(*ref);\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  el->Release();\n", "  // [E] W5：注册表优先（同 setValue 注）\n  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());\n  if (!el) {\n    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());\n    if (!ref) return AxErrorResult(env, \"illegal_argument\");\n    el = ResolveRefToElement(*ref);\n  }\n  if (!el) return AxErrorResult(env, \"invalid_element\");\n  el->Release();\n",
        "selectText：注册表优先（W5——Chromium 树走 miss 边界）"),




    ("        // [E] 2026-11-11 parity-native：官方 0.6.5 probeWindows/listApplications\n        // 含 TOOLWINDOW 系（PixPin/ZcodeGhostCursorOverlay/NVIDIA Overlay 等 12 窗\n        // 实证差集）——TOOLWINDOW 滤除废除（0.5.13 期口径）。\n", "        // [E] 2026-11-11 parity 二轮勘正：TOOLWINDOW 系仅在 probeWindows 面\n        //（filter_cloaked=true）收录（PixPin/GhostCursor/NVIDIA Overlay 差集实证）；\n        // listApplications 仍滤除（官方 apps 无 PixPin/ZCode/svchost 条目实证——\n        // 一轮全删致 rest-only=3 差集）。\n",
        "EnumTopWindows：TOOLWINDOW 条件化（仅 listApplications 滤除——W4 parity 二轮勘正）"),
    ("    if (part.empty()) return std::nullopt;\n    out.runtime_ids.push_back(atoi(part.c_str()));\n", "    if (part.empty()) {\n      // UIA RuntimeId 可为负：'-' 连接序列化产生 \"4--2995\" 空段（负数标记）——\n      // 下一段按负值并入，不整体判 null（W4 parity：官方 ref 负段实测）。\n      size_t nextDash = ids.find('-', dash + 1);\n      std::string negPart = ids.substr(dash + 1, nextDash == std::string::npos ? std::string::npos : nextDash - dash - 1);\n      if (negPart.empty()) return std::nullopt;\n      out.runtime_ids.push_back(-atoi(negPart.c_str()));\n      if (nextDash == std::string::npos) break;\n      pos = nextDash + 1;\n      continue;\n    }\n    out.runtime_ids.push_back(atoi(part.c_str()));\n",
        "ParseRef：负数 RuntimeId 段并入（W4 parity readElement 跨端往返）"),
    ("        // [E] 2026-11-11 parity 二轮勘正：TOOLWINDOW 系仅在 probeWindows 面\n        //（filter_cloaked=true）收录（PixPin/GhostCursor/NVIDIA Overlay 差集实证）；\n        // listApplications 仍滤除（官方 apps 无 PixPin/ZCode/svchost 条目实证——\n        // 一轮全删致 rest-only=3 差集）。\n", "        // [E] 2026-11-11 parity 二/三轮勘正：TOOLWINDOW 与 LAYERED 系仅在\n        // probeWindows 面（filter_cloaked=true）收录（PixPin/GhostCursor/NVIDIA\n        // Overlay 差集实证）；listApplications 仍滤除两系（官方 apps 无\n        // PixPin/ZCode/svchost 条目实证——三轮差集均为 WS_EX_LAYERED 浮窗）。\n        if (!c->filter_cloaked) {\n          LONG_PTR exL = GetWindowLongW(hwnd, GWL_EXSTYLE);\n          if ((exL & WS_EX_TOOLWINDOW) || (exL & WS_EX_LAYERED)) return TRUE;\n        }\n",
        "EnumTopWindows：listApplications 滤 TOOLWINDOW+LAYERED（W4 三轮实证）"),

    # ---- W6（2026-12-01 台账 98）：官网 4.0.0 Win11 真机实测（ZCode-4.0.0-win-arm64.exe）
    # 推翻 0.5.13 无头 CI 环境下误封的五处桩 + dpiAwarenessInfo.scope 进程/线程回退跟踪 ----
    (
        "static bool EnsureWinrtApartment() {\n"
        "  if (!g_winrt_ready) {\n"
        "    try {\n"
        "      winrt::init_apartment(winrt::apartment_type::single_threaded);\n"
        "      g_winrt_ready = true;\n"
        "    } catch (...) {\n"
        "      g_winrt_ready = false;\n"
        "    }\n"
        "  }\n"
        "  return g_winrt_ready;\n"
        "}\n",
        "static bool EnsureWinrtApartment() {\n"
        "  if (!g_winrt_ready) {\n"
        "    try {\n"
        "      winrt::init_apartment(winrt::apartment_type::single_threaded);\n"
        "      g_winrt_ready = true;\n"
        "    } catch (const winrt::hresult_error& e) {\n"
        "      // 台账 98：Electron / UIA 已在主线程初始化过 COM apartment 时抛 RPC_E_CHANGED_MODE，\n"
        "      // 说明当前线程已有合法套间，WGC 可直接工作，不能判失败。\n"
        "      g_winrt_ready = (e.code() == RPC_E_CHANGED_MODE);\n"
        "    } catch (...) {\n"
        "      g_winrt_ready = false;\n"
        "    }\n"
        "  }\n"
        "  return g_winrt_ready;\n"
        "}\n",
        "EnsureWinrtApartment：容忍 RPC_E_CHANGED_MODE（台账 98 WGC 真机接入前置）",
    ),
    (
        "    if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags, nullptr, 0,\n"
        "                                 D3D11_SDK_VERSION, &d3d_raw, nullptr, nullptr))) {\n"
        "      return std::nullopt;\n"
        "    }\n",
        "    if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags, nullptr, 0,\n"
        "                                 D3D11_SDK_VERSION, &d3d_raw, nullptr, nullptr))) {\n"
        "      // 虚拟显卡/无硬件 D3D11 节点回退 WARP 软件设备（无头 Session 0 下 WGC 仍返回 nullopt）。\n"
        "      if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, flags, nullptr, 0,\n"
        "                                   D3D11_SDK_VERSION, &d3d_raw, nullptr, nullptr))) {\n"
        "        return std::nullopt;\n"
        "      }\n"
        "    }\n",
        "CaptureViaGraphicsCapture：D3D11 HARDWARE 失败回退 WARP（台账 98）",
    ),
    (
        "static Napi::Value DpiAwarenessInfo(const Napi::CallbackInfo& info) {\n"
        "  auto env = info.Env();\n"
        "  auto obj = Napi::Object::New(env);\n"
        "  DPI_AWARENESS_CONTEXT ctx = GetThreadDpiAwarenessContext();\n"
        "  obj.Set(\"awareness\",\n"
        "          Napi::Number::New(env, (double)GetAwarenessFromDpiAwarenessContext(ctx)));\n"
        "  obj.Set(\"per_monitor_v2\",\n"
        "          Napi::Boolean::New(env, AreDpiAwarenessContextsEqual(\n"
        "                                      ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != 0));\n"
        "  obj.Set(\"scope\", Napi::String::New(env, \"process\"));\n"
        "  return obj;\n"
        "}\n"
        "\n"
        "static Napi::Value ProcessExecutablePath(const Napi::CallbackInfo& info) {\n"
        "  // 原版实测:无 startup 上下文时返回 null\n"
        "  return info.Env().Null();\n"
        "}\n",
        "static const char* g_dpi_awareness_scope = \"process\";\n"
        "\n"
        "static Napi::Value DpiAwarenessInfo(const Napi::CallbackInfo& info) {\n"
        "  auto env = info.Env();\n"
        "  auto obj = Napi::Object::New(env);\n"
        "  DPI_AWARENESS_CONTEXT ctx = GetThreadDpiAwarenessContext();\n"
        "  obj.Set(\"awareness\",\n"
        "          Napi::Number::New(env, (double)GetAwarenessFromDpiAwarenessContext(ctx)));\n"
        "  obj.Set(\"per_monitor_v2\",\n"
        "          Napi::Boolean::New(env, AreDpiAwarenessContextsEqual(\n"
        "                                      ctx, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != 0));\n"
        "  // 台账 98 实测：裸 node.exe 下 SetProcessDpiAwarenessContext 成功 → \"process\"；\n"
        "  // Electron（ZCode.exe manifest 已锁定进程 DPI）失败回退 SetThreadDpiAwarenessContext → \"thread\"。\n"
        "  obj.Set(\"scope\", Napi::String::New(env, g_dpi_awareness_scope));\n"
        "  return obj;\n"
        "}\n"
        "\n"
        "static Napi::Value ProcessExecutablePath(const Napi::CallbackInfo& info) {\n"
        "  // 台账 98 真机实测（官方 4.0.0 Win11）：无参/非数/<=0/无权 pid → null（不抛）；\n"
        "  // 合法 pid 返回 QueryFullProcessImageNameW 全路径（原 0.5.13 误封恒 null）。\n"
        "  Napi::Env env = info.Env();\n"
        "  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();\n"
        "  double raw = info[0].As<Napi::Number>().DoubleValue();\n"
        "  if (!std::isfinite(raw) || raw <= 0.0 || raw > 4294967295.0) return env.Null();\n"
        "  std::wstring path = QueryProcessImagePath((DWORD)raw);\n"
        "  if (path.empty()) return env.Null();\n"
        "  return Napi::String::New(env, Narrow(path));\n"
        "}\n",
        "DpiAwarenessInfo.scope 跟踪 + ProcessExecutablePath 真实现（台账 98 真机实测）",
    ),
    (
        "static Napi::Value ListWindows(const Napi::CallbackInfo& info) {\n"
        "  // 原版 0.5.13 win32 实测返回空数组\n"
        "  return Napi::Array::New(info.Env(), 0);\n"
        "}\n",
        "static RECT GetExtendedWindowRect(HWND hwnd) {\n"
        "  RECT r{};\n"
        "  if (FAILED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof(r))) ||\n"
        "      (r.right - r.left <= 0 && r.bottom - r.top <= 0)) {\n"
        "    GetWindowRect(hwnd, &r);\n"
        "  }\n"
        "  return r;\n"
        "}\n"
        "\n"
        "static Napi::Value ListWindows(const Napi::CallbackInfo& info) {\n"
        "  // 台账 98 真机实测（官方 4.0.0 Win11）：无参/非数/<=0/无窗 pid → []（不抛）；\n"
        "  // 合法 pid 返回 [{index,title,bounds:[x,y,w,h],window_id,main,focused,cloaked,minimized}]。\n"
        "  Napi::Env env = info.Env();\n"
        "  if (info.Length() < 1 || !IsNum(info[0])) return Napi::Array::New(env, 0);\n"
        "  double raw = info[0].As<Napi::Number>().DoubleValue();\n"
        "  if (!std::isfinite(raw) || raw <= 0.0 || raw > 4294967295.0) return Napi::Array::New(env, 0);\n"
        "  DWORD wantPid = (DWORD)raw;\n"
        "  struct Ctx { DWORD pid; std::vector<HWND> hwnds; } ctx{wantPid, {}};\n"
        "  EnumWindows([](HWND hwnd, LPARAM lp) -> BOOL {\n"
        "    auto* c = (Ctx*)lp;\n"
        "    if (!IsWindowVisible(hwnd)) return TRUE;\n"
        "    DWORD wpid = 0;\n"
        "    GetWindowThreadProcessId(hwnd, &wpid);\n"
        "    if (wpid != c->pid) return TRUE;\n"
        "    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);\n"
        "    if ((ex & WS_EX_TOOLWINDOW) != 0) return TRUE;\n"
        "    if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;\n"
        "    c->hwnds.push_back(hwnd);\n"
        "    return TRUE;\n"
        "  }, (LPARAM)&ctx);\n"
        "  HWND fg = GetForegroundWindow();\n"
        "  auto arr = Napi::Array::New(env, ctx.hwnds.size());\n"
        "  for (size_t i = 0; i < ctx.hwnds.size(); i++) {\n"
        "    HWND h = ctx.hwnds[i];\n"
        "    wchar_t titleBuf[512]{};\n"
        "    GetWindowTextW(h, titleBuf, 512);\n"
        "    RECT r = GetExtendedWindowRect(h);\n"
        "    int cloaked = 0;\n"
        "    DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));\n"
        "    auto obj = Napi::Object::New(env);\n"
        "    obj.Set(\"index\", Napi::Number::New(env, (double)i));\n"
        "    obj.Set(\"title\", Napi::String::New(env, Narrow(titleBuf)));\n"
        "    obj.Set(\"bounds\", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));\n"
        "    obj.Set(\"window_id\", Napi::Number::New(env, (double)(uintptr_t)h));\n"
        "    obj.Set(\"main\", Napi::Boolean::New(env, i == 0));\n"
        "    obj.Set(\"focused\", Napi::Boolean::New(env, h == fg));\n"
        "    obj.Set(\"cloaked\", Napi::Boolean::New(env, cloaked != 0));\n"
        "    obj.Set(\"minimized\", Napi::Boolean::New(env, IsIconic(h) != FALSE));\n"
        "    arr.Set((uint32_t)i, obj);\n"
        "  }\n"
        "  return arr;\n"
        "}\n",
        "ListWindows：真机 Win32 窗口枚举实现（台账 98，替换 0.5.13 恒空数组桩）",
    ),
    (
        "static Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  // 原版矩阵实测:无参数校验,任何输入 → resolve(null)(本机行为;图标提取\n"
        "  // 走窗口 HICON,无窗口/提取失败均为 null)\n"
        "  deferred.Resolve(env.Null());\n"
        "  return deferred.Promise();\n"
        "}\n",
        "static std::string Base64Encode(const std::vector<uint8_t>& data) {\n"
        "  static const char kTbl[] = \"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/\";\n"
        "  std::string out;\n"
        "  out.reserve(((data.size() + 2) / 3) * 4);\n"
        "  size_t i = 0;\n"
        "  while (i + 3 <= data.size()) {\n"
        "    uint32_t v = ((uint32_t)data[i] << 16) | ((uint32_t)data[i + 1] << 8) | data[i + 2];\n"
        "    out.push_back(kTbl[(v >> 18) & 63]);\n"
        "    out.push_back(kTbl[(v >> 12) & 63]);\n"
        "    out.push_back(kTbl[(v >> 6) & 63]);\n"
        "    out.push_back(kTbl[v & 63]);\n"
        "    i += 3;\n"
        "  }\n"
        "  if (i < data.size()) {\n"
        "    uint32_t v = (uint32_t)data[i] << 16;\n"
        "    if (i + 1 < data.size()) v |= (uint32_t)data[i + 1] << 8;\n"
        "    out.push_back(kTbl[(v >> 18) & 63]);\n"
        "    out.push_back(kTbl[(v >> 12) & 63]);\n"
        "    out.push_back(i + 1 < data.size() ? kTbl[(v >> 6) & 63] : '=');\n"
        "    out.push_back('=');\n"
        "  }\n"
        "  return out;\n"
        "}\n"
        "\n"
        "static std::optional<std::string> ExtractIconBase64Png(DWORD pid, HWND preferredHwnd) {\n"
        "  HICON hicon = nullptr;\n"
        "  bool owned = false;\n"
        "  HWND hwnd = (preferredHwnd && IsWindow(preferredHwnd)) ? preferredHwnd : nullptr;\n"
        "  if (!hwnd) {\n"
        "    auto wins = EnumTopWindows(false);\n"
        "    for (const auto& w : wins) { if (w.pid == pid) { hwnd = w.hwnd; break; } }\n"
        "  }\n"
        "  if (hwnd) {\n"
        "    DWORD_PTR res = 0;\n"
        "    if (SendMessageTimeoutW(hwnd, WM_GETICON, ICON_BIG, 0, SMTO_ABORTIFHUNG, 100, &res) && res)\n"
        "      hicon = (HICON)res;\n"
        "    if (!hicon && SendMessageTimeoutW(hwnd, WM_GETICON, ICON_SMALL2, 0, SMTO_ABORTIFHUNG, 100, &res) && res)\n"
        "      hicon = (HICON)res;\n"
        "    if (!hicon) hicon = (HICON)GetClassLongPtrW(hwnd, GCLP_HICON);\n"
        "    if (!hicon) hicon = (HICON)GetClassLongPtrW(hwnd, GCLP_HICONSM);\n"
        "  }\n"
        "  if (!hicon) {\n"
        "    std::wstring exe = QueryProcessImagePath(pid);\n"
        "    if (!exe.empty()) {\n"
        "      SHFILEINFOW sfi{};\n"
        "      if (SHGetFileInfoW(exe.c_str(), 0, &sfi, sizeof(sfi), SHGFI_ICON | SHGFI_LARGEICON) && sfi.hIcon) {\n"
        "        hicon = sfi.hIcon;\n"
        "        owned = true;\n"
        "      }\n"
        "    }\n"
        "  }\n"
        "  if (!hicon) return std::nullopt;\n"
        "  const int kSize = 32;\n"
        "  BITMAPINFO bmi{};\n"
        "  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);\n"
        "  bmi.bmiHeader.biWidth = kSize;\n"
        "  bmi.bmiHeader.biHeight = -kSize;\n"
        "  bmi.bmiHeader.biPlanes = 1;\n"
        "  bmi.bmiHeader.biBitCount = 32;\n"
        "  bmi.bmiHeader.biCompression = BI_RGB;\n"
        "  void* bits = nullptr;\n"
        "  HDC screenDc = GetDC(nullptr);\n"
        "  HDC memDc = CreateCompatibleDC(screenDc);\n"
        "  HBITMAP dib = CreateDIBSection(memDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);\n"
        "  std::optional<std::string> encoded;\n"
        "  if (dib && bits) {\n"
        "    memset(bits, 0, (size_t)kSize * kSize * 4);\n"
        "    HGDIOBJ oldBmp = SelectObject(memDc, dib);\n"
        "    if (DrawIconEx(memDc, 0, 0, hicon, kSize, kSize, 0, nullptr, DI_NORMAL)) {\n"
        "      auto* px = (uint8_t*)bits;\n"
        "      bool anyAlpha = false;\n"
        "      for (int i = 0; i < kSize * kSize; i++) { if (px[i * 4 + 3] != 0) { anyAlpha = true; break; } }\n"
        "      if (!anyAlpha) {\n"
        "        for (int i = 0; i < kSize * kSize; i++) {\n"
        "          if (px[i * 4] | px[i * 4 + 1] | px[i * 4 + 2]) px[i * 4 + 3] = 255;\n"
        "        }\n"
        "      }\n"
        "      auto png = EncodePng(px, kSize, kSize, (size_t)kSize * 4);\n"
        "      encoded = Base64Encode(png);\n"
        "    }\n"
        "    SelectObject(memDc, oldBmp);\n"
        "  }\n"
        "  if (dib) DeleteObject(dib);\n"
        "  if (memDc) DeleteDC(memDc);\n"
        "  if (screenDc) ReleaseDC(nullptr, screenDc);\n"
        "  if (owned) DestroyIcon(hicon);\n"
        "  return encoded;\n"
        "}\n"
        "\n"
        "static Napi::Value ApplicationIconPngAsync(const Napi::CallbackInfo& info) {\n"
        "  // 台账 98 真机实测（官方 4.0.0 Win11）：双参 (pid, windowId?)，非法/无图标 resolve(null)；\n"
        "  // 有效 pid 返回 32x32 base64 PNG 字符串（原 0.5.13 误封为恒 null）。\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  if (info.Length() < 1 || !IsNum(info[0])) {\n"
        "    deferred.Resolve(env.Null());\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  double rawPid = info[0].As<Napi::Number>().DoubleValue();\n"
        "  if (!std::isfinite(rawPid) || rawPid <= 0.0 || rawPid > 4294967295.0) {\n"
        "    deferred.Resolve(env.Null());\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  HWND preferredHwnd = nullptr;\n"
        "  if (info.Length() >= 2 && IsNum(info[1])) {\n"
        "    double rawHwnd = info[1].As<Napi::Number>().DoubleValue();\n"
        "    if (std::isfinite(rawHwnd) && rawHwnd > 0.0)\n"
        "      preferredHwnd = (HWND)(uintptr_t)(int64_t)rawHwnd;\n"
        "  }\n"
        "  auto b64 = ExtractIconBase64Png((DWORD)rawPid, preferredHwnd);\n"
        "  if (!b64 || b64->empty()) {\n"
        "    deferred.Resolve(env.Null());\n"
        "  } else {\n"
        "    deferred.Resolve(Napi::String::New(env, *b64));\n"
        "  }\n"
        "  return deferred.Promise();\n"
        "}\n",
        "ApplicationIconPngAsync：窗口/exe HICON → 32x32 base64 PNG 实现（台账 98 真机实测）",
    ),
    (
        "static Napi::Value CaptureWindowPngVerifiedAsync(const Napi::CallbackInfo& info) {\n"
        "  // 原版实测:失败 → Promise<{ok:false, error:\"invalid_target\"}>(结果对象)\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  // 原版 0.5.13 win32 矩阵实测:任何输入恒 resolve({ok:false,error:\"invalid_target\"})\n"
        "  auto err = Napi::Object::New(env);\n"
        "  err.Set(\"ok\", Napi::Boolean::New(env, false));\n"
        "  err.Set(\"error\", Napi::String::New(env, \"invalid_target\"));\n"
        "  deferred.Resolve(err);\n"
        "  return deferred.Promise();\n"
        "}\n"
        "\n"
        "static Napi::Value CaptureMonitorPngAsync(const Napi::CallbackInfo& info) {\n"
        "  // 原版实测:失败 → Promise<{ok:false, error:\"invalid_target\"}>\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  // 原版 0.5.13 win32 矩阵实测:任何输入恒 resolve({ok:false,error:\"invalid_target\"})\n"
        "  auto err = Napi::Object::New(env);\n"
        "  err.Set(\"ok\", Napi::Boolean::New(env, false));\n"
        "  err.Set(\"error\", Napi::String::New(env, \"invalid_target\"));\n"
        "  deferred.Resolve(err);\n"
        "  return deferred.Promise();\n"
        "}\n",
        "static Napi::Object CaptureFailureObj(Napi::Env env, const char* code) {\n"
        "  auto err = Napi::Object::New(env);\n"
        "  err.Set(\"ok\", Napi::Boolean::New(env, false));\n"
        "  err.Set(\"error\", Napi::String::New(env, code));\n"
        "  return err;\n"
        "}\n"
        "\n"
        "static bool ParseBoundsTuple(Napi::Value val, LONG out[4]) {\n"
        "  if (!val.IsArray()) return false;\n"
        "  auto arr = val.As<Napi::Array>();\n"
        "  if (arr.Length() != 4) return false;\n"
        "  for (uint32_t i = 0; i < 4; i++) {\n"
        "    Napi::Value v = arr.Get(i);\n"
        "    if (!IsNum(v)) return false;\n"
        "    double d = v.As<Napi::Number>().DoubleValue();\n"
        "    if (!std::isfinite(d)) return false;\n"
        "    out[i] = (LONG)std::llround(d);\n"
        "  }\n"
        "  return out[2] > 0 && out[3] > 0;\n"
        "}\n"
        "\n"
        "static Napi::Object CaptureSuccessObj(Napi::Env env, const std::vector<uint8_t>& png,\n"
        "                                      LONG bx, LONG by, LONG bw, LONG bh) {\n"
        "  uint32_t pw = (uint32_t)bw, ph = (uint32_t)bh;\n"
        "  if (png.size() >= 24) {\n"
        "    pw = ((uint32_t)png[16] << 24) | ((uint32_t)png[17] << 16) | ((uint32_t)png[18] << 8) | png[19];\n"
        "    ph = ((uint32_t)png[20] << 24) | ((uint32_t)png[21] << 16) | ((uint32_t)png[22] << 8) | png[23];\n"
        "  }\n"
        "  auto ok = Napi::Object::New(env);\n"
        "  ok.Set(\"ok\", Napi::Boolean::New(env, true));\n"
        "  ok.Set(\"format\", Napi::String::New(env, \"png\"));\n"
        "  ok.Set(\"data\", PngBuffer(env, png));\n"
        "  ok.Set(\"width\", Napi::Number::New(env, (double)pw));\n"
        "  ok.Set(\"height\", Napi::Number::New(env, (double)ph));\n"
        "  ok.Set(\"bounds\", BoundsArray(env, bx, by, bw, bh));\n"
        "  return ok;\n"
        "}\n"
        "\n"
        "static Napi::Value CaptureWindowPngVerifiedAsync(const Napi::CallbackInfo& info) {\n"
        "  // 台账 98 真机实测（官方 4.0.0 Win11）：契约 (windowId, pid, expectedCanonicalBundleId, expectedBounds?)。\n"
        "  // 校验窗口存在/可见/非最小化 + pid 与 exe 全路径匹配 + 可选 bounds 匹配后走 CaptureViaGraphicsCapture。\n"
        "  // 无头 CI 或非法目标按官方一致回退 {ok:false, error:\"invalid_target\"}。\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2])) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  double rawWid = info[0].As<Napi::Number>().DoubleValue();\n"
        "  double rawPid = info[1].As<Napi::Number>().DoubleValue();\n"
        "  std::wstring expectedBundle = Widen(info[2].As<Napi::String>().Utf8Value());\n"
        "  if (!std::isfinite(rawWid) || rawWid <= 0.0 || !std::isfinite(rawPid) || rawPid <= 0.0 ||\n"
        "      expectedBundle.empty()) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  HWND hwnd = (HWND)(uintptr_t)(int64_t)rawWid;\n"
        "  DWORD wantPid = (DWORD)rawPid;\n"
        "  if (!hwnd || !IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  DWORD actualPid = 0;\n"
        "  GetWindowThreadProcessId(hwnd, &actualPid);\n"
        "  std::wstring actualExe = QueryProcessImagePath(actualPid);\n"
        "  if (actualPid != wantPid || actualExe.empty() || _wcsicmp(actualExe.c_str(), expectedBundle.c_str()) != 0) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  RECT r = GetExtendedWindowRect(hwnd);\n"
        "  LONG bw = r.right - r.left, bh = r.bottom - r.top;\n"
        "  if (bw <= 0 || bh <= 0) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  if (info.Length() >= 4 && !info[3].IsUndefined() && !info[3].IsNull()) {\n"
        "    LONG exp[4]{};\n"
        "    if (!ParseBoundsTuple(info[3], exp) ||\n"
        "        exp[0] != r.left || exp[1] != r.top || exp[2] != bw || exp[3] != bh) {\n"
        "      deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "      return deferred.Promise();\n"
        "    }\n"
        "  }\n"
        "  auto png = CaptureViaGraphicsCapture(hwnd, nullptr);\n"
        "  if (!png || png->empty()) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  DWORD afterPid = 0;\n"
        "  GetWindowThreadProcessId(hwnd, &afterPid);\n"
        "  if (!IsWindow(hwnd) || afterPid != wantPid) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"target_changed\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  deferred.Resolve(CaptureSuccessObj(env, *png, r.left, r.top, bw, bh));\n"
        "  return deferred.Promise();\n"
        "}\n"
        "\n"
        "static Napi::Value CaptureMonitorPngAsync(const Napi::CallbackInfo& info) {\n"
        "  // 台账 98 真机实测（官方 4.0.0 Win11）：契约 (bounds: [x,y,w,h])。\n"
        "  // 仅接受与某块真实监视器整屏 bounds 精确一致的四元组，命中后走 CaptureViaGraphicsCapture(nullptr, hmon)。\n"
        "  Napi::Env env = info.Env();\n"
        "  auto deferred = Napi::Promise::Deferred::New(env);\n"
        "  LONG want[4]{};\n"
        "  if (info.Length() < 1 || !ParseBoundsTuple(info[0], want)) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  struct MonCtx { LONG want[4]; HMONITOR hit; } ctx{{want[0], want[1], want[2], want[3]}, nullptr};\n"
        "  EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR mon, HDC, LPRECT rect, LPARAM lp) -> BOOL {\n"
        "    auto* c = (MonCtx*)lp;\n"
        "    if (rect->left == c->want[0] && rect->top == c->want[1] &&\n"
        "        (rect->right - rect->left) == c->want[2] && (rect->bottom - rect->top) == c->want[3]) {\n"
        "      c->hit = mon;\n"
        "      return FALSE;\n"
        "    }\n"
        "    return TRUE;\n"
        "  }, (LPARAM)&ctx);\n"
        "  if (!ctx.hit) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  auto png = CaptureViaGraphicsCapture(nullptr, ctx.hit);\n"
        "  if (!png || png->empty()) {\n"
        "    deferred.Resolve(CaptureFailureObj(env, \"invalid_target\"));\n"
        "    return deferred.Promise();\n"
        "  }\n"
        "  deferred.Resolve(CaptureSuccessObj(env, *png, want[0], want[1], want[2], want[3]));\n"
        "  return deferred.Promise();\n"
        "}\n",
        "CaptureWindowPngVerifiedAsync + CaptureMonitorPngAsync：接入既有 WGC 管线（台账 98 真机实测）",
    ),

    # ---- W7（2026-12-01 台账 99）：全 7 域 Win11 真机 E2E 暴露的 13 项行为/性能差距对齐 ----
    (
        "#include <dxgi1_2.h>\n",
        "#include <dxgi1_2.h>\n"
        "#include <wincodec.h>\n"
        "#include <condition_variable>\n",
        "W7：引入 wincodec.h（WIC 真压缩 PNG）与 condition_variable（ProvidedPaste 延迟渲染唤醒）",
    ),
    (
        "#pragma comment(lib, \"dwmapi.lib\")\n",
        "#pragma comment(lib, \"dwmapi.lib\")\n"
        "#pragma comment(lib, \"windowscodecs.lib\")\n",
        "W7：链接 windowscodecs.lib（WIC PNG 编码器）",
    ),
    (
        "// rows: BGRA 自顶向下;返回 PNG Buffer\n"
        "static std::vector<uint8_t> EncodePng(const uint8_t* bgra, size_t width, size_t height, size_t stride) {\n",
        "// W7：优先用 Windows 内置 WIC（GUID_ContainerFormatPng）输出真压缩 PNG（较 stored-block 体积降 ~500 倍，\n"
        "// 对齐官方 52KB/1.7MB 量级）；COM/WIC 不可用时无缝回退既有 stored-block 编码器。\n"
        "static std::optional<std::vector<uint8_t>> EncodePngWic(const uint8_t* bgra, size_t width, size_t height, size_t stride) {\n"
        "  if (!bgra || width == 0 || height == 0 || width > 16384 || height > 16384) return std::nullopt;\n"
        "  IWICImagingFactory* factory = nullptr;\n"
        "  HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory));\n"
        "  if (hr == CO_E_NOTINITIALIZED) {\n"
        "    CoInitializeEx(nullptr, COINIT_MULTITHREADED);\n"
        "    hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory));\n"
        "  }\n"
        "  if (FAILED(hr) || !factory) return std::nullopt;\n"
        "  IStream* stream = nullptr;\n"
        "  IWICBitmapEncoder* encoder = nullptr;\n"
        "  IWICBitmapFrameEncode* frame = nullptr;\n"
        "  std::optional<std::vector<uint8_t>> result;\n"
        "  do {\n"
        "    if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &stream)) || !stream) break;\n"
        "    if (FAILED(factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder)) || !encoder) break;\n"
        "    if (FAILED(encoder->Initialize(stream, WICBitmapEncoderNoCache))) break;\n"
        "    if (FAILED(encoder->CreateNewFrame(&frame, nullptr)) || !frame) break;\n"
        "    if (FAILED(frame->Initialize(nullptr))) break;\n"
        "    if (FAILED(frame->SetSize((UINT)width, (UINT)height))) break;\n"
        "    WICPixelFormatGUID pf = GUID_WICPixelFormat32bppBGRA;\n"
        "    if (FAILED(frame->SetPixelFormat(&pf))) break;\n"
        "    if (!IsEqualGUID(pf, GUID_WICPixelFormat32bppBGRA)) break;\n"
        "    if (FAILED(frame->WritePixels((UINT)height, (UINT)stride, (UINT)(stride * height), (BYTE*)bgra))) break;\n"
        "    if (FAILED(frame->Commit())) break;\n"
        "    if (FAILED(encoder->Commit())) break;\n"
        "    HGLOBAL hg = nullptr;\n"
        "    if (FAILED(GetHGlobalFromStream(stream, &hg)) || !hg) break;\n"
        "    STATSTG st{};\n"
        "    SIZE_T sz = SUCCEEDED(stream->Stat(&st, STATFLAG_NONAME)) ? (SIZE_T)st.cbSize.QuadPart : GlobalSize(hg);\n"
        "    if (sz > 8) {\n"
        "      if (const auto* ptr = (const uint8_t*)GlobalLock(hg)) {\n"
        "        result.emplace(ptr, ptr + sz);\n"
        "        GlobalUnlock(hg);\n"
        "      }\n"
        "    }\n"
        "  } while (false);\n"
        "  if (frame) frame->Release();\n"
        "  if (encoder) encoder->Release();\n"
        "  if (stream) stream->Release();\n"
        "  factory->Release();\n"
        "  return result;\n"
        "}\n"
        "\n"
        "// rows: BGRA 自顶向下;返回 PNG Buffer\n"
        "static std::vector<uint8_t> EncodePng(const uint8_t* bgra, size_t width, size_t height, size_t stride) {\n"
        "  if (auto wic = EncodePngWic(bgra, width, height, stride); wic && !wic->empty()) return *wic;\n",
        "W7：EncodePng 接入 WIC 真压缩 PNG 编码器（540x 体积收敛，与官方一致）",
    ),
    (
        "static std::vector<WindowEntry> EnumTopWindows(bool filter_cloaked) {\n",
        "static RECT GetExtendedWindowRect(HWND hwnd) {\n"
        "  RECT r{};\n"
        "  if (FAILED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof(r))) ||\n"
        "      (r.right - r.left <= 0 && r.bottom - r.top <= 0)) {\n"
        "    GetWindowRect(hwnd, &r);\n"
        "  }\n"
        "  return r;\n"
        "}\n"
        "\n"
        "static std::vector<WindowEntry> EnumTopWindows(bool filter_cloaked) {\n",
        "W7：GetExtendedWindowRect 提前至 EnumTopWindows 之前供全链共享",
    ),
    (
        "        if (!c->filter_cloaked) {\n"
        "          LONG_PTR exL = GetWindowLongW(hwnd, GWL_EXSTYLE);\n"
        "          if ((exL & WS_EX_TOOLWINDOW) || (exL & WS_EX_LAYERED)) return TRUE;\n"
        "        }\n",
        "        if (!c->filter_cloaked) {\n"
        "          // W7 真机实测：Win11 控制台窗口（cmd.exe ConsoleWindowClass）带 WS_EX_LAYERED |\n"
        "          // WS_EX_APPWINDOW（0x000C0110），官方 listApplications 收录它而滤除浮窗覆盖层。\n"
        "          LONG_PTR exL = GetWindowLongW(hwnd, GWL_EXSTYLE);\n"
        "          if ((exL & WS_EX_TOOLWINDOW) || ((exL & WS_EX_LAYERED) && !(exL & WS_EX_APPWINDOW))) return TRUE;\n"
        "        }\n",
        "W7：EnumTopWindows 豁免 WS_EX_APPWINDOW 分层窗口（修复 listApplications 漏收 cmd.exe）",
    ),
    (
        "        GetWindowRect(hwnd, &e.rect);\n"
        "        c->list->push_back(std::move(e));\n",
        "        // W7 真机实测：官方 CaptureApp / ScreenCaptureProbeWindows / listWindows 统一使用\n"
        "        // DWMWA_EXTENDED_FRAME_BOUNDS 去 11px DWM 阴影，确保 capture_app(include_screenshot:true)\n"
        "        // 传给 captureWindowPngVerifiedAsync 的 expectedBounds 精确一致。\n"
        "        e.rect = GetExtendedWindowRect(hwnd);\n"
        "        c->list->push_back(std::move(e));\n",
        "W7：EnumTopWindows 使用 GetExtendedWindowRect（修复 capture_app 截图 bounds 失配）",
    ),
    (
        "static RECT GetExtendedWindowRect(HWND hwnd) {\n"
        "  RECT r{};\n"
        "  if (FAILED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof(r))) ||\n"
        "      (r.right - r.left <= 0 && r.bottom - r.top <= 0)) {\n"
        "    GetWindowRect(hwnd, &r);\n"
        "  }\n"
        "  return r;\n"
        "}\n"
        "\n"
        "static Napi::Value ListWindows(const Napi::CallbackInfo& info) {\n",
        "// GetExtendedWindowRect 已提前至 EnumTopWindows 之前（W7）\n"
        "static Napi::Value ListWindows(const Napi::CallbackInfo& info) {\n",
        "W7：移除 ListWindows 前重复的 GetExtendedWindowRect 定义",
    ),
    (
        "  if (!el) return AxErrorResult(env, \"invalid_element\");\n"
        "  el->Release();\n"
        "  return OkResult(env);\n"
        "}\n",
        "  if (!el) return AxErrorResult(env, \"invalid_element\");\n"
        "  // W7 真机实测：官方 SelectText 走 IUIAutomationTextPattern；不支持 TextPattern 或\n"
        "  // SupportedTextSelection_None（如经典记事本 Edit）返回 {ok:false, axError:\"action_unsupported\"}。\n"
        "  IUIAutomationTextPattern* tp = nullptr;\n"
        "  if (FAILED(el->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern), (void**)&tp)) || !tp) {\n"
        "    el->Release();\n"
        "    return AxErrorResult(env, \"action_unsupported\");\n"
        "  }\n"
        "  SupportedTextSelection selMode = SupportedTextSelection_None;\n"
        "  if (FAILED(tp->get_SupportedTextSelection(&selMode)) || selMode == SupportedTextSelection_None) {\n"
        "    tp->Release();\n"
        "    el->Release();\n"
        "    return AxErrorResult(env, \"action_unsupported\");\n"
        "  }\n"
        "  IUIAutomationTextRange* range = nullptr;\n"
        "  if (FAILED(tp->get_DocumentRange(&range)) || !range) {\n"
        "    tp->Release();\n"
        "    el->Release();\n"
        "    return AxErrorResult(env, \"action_unsupported\");\n"
        "  }\n"
        "  int start = info[1].As<Napi::Number>().Int32Value();\n"
        "  int length = info[2].As<Napi::Number>().Int32Value();\n"
        "  int moved = 0;\n"
        "  range->MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Document, -1, &moved);\n"
        "  if (start > 0) range->MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, start, &moved);\n"
        "  range->MoveEndpointByRange(TextPatternRangeEndpoint_End, range, TextPatternRangeEndpoint_Start);\n"
        "  if (length > 0) range->MoveEndpointByUnit(TextPatternRangeEndpoint_End, TextUnit_Character, length, &moved);\n"
        "  HRESULT selHr = range->Select();\n"
        "  range->Release();\n"
        "  tp->Release();\n"
        "  el->Release();\n"
        "  if (FAILED(selHr)) return AxErrorResult(env, \"action_unsupported\");\n"
        "  return OkResult(env);\n"
        "}\n",
        "W7：SelectText 真 UIA TextPattern 实现（修复对不支持控件假成功）",
    ),
    (
        "    else {\n"
        "      SHORT vk = VkKeyScanW((WCHAR)(unsigned char)t[0]);\n"
        "      if (vk == -1) return std::nullopt;\n"
        "      out.keys.push_back((WORD)(vk & 0xFF));\n"
        "    }\n",
        "    else {\n"
        "      // W8 真机实测：官方 key chord 支持全键名（enter/tab/escape/f1..f24/方向键/space/backspace/\n"
        "      // delete/home/end/pageup/pagedown/insert），单字符才走 VkKeyScanW——旧稿把 \"enter\" 当字母 e。\n"
        "      WORD vk = 0;\n"
        "      if (lower.size() == 1) {\n"
        "        SHORT s = VkKeyScanW((WCHAR)(unsigned char)t[0]);\n"
        "        if (s == -1) return std::nullopt;\n"
        "        vk = (WORD)(s & 0xFF);\n"
        "      } else if (lower == \"enter\" || lower == \"return\") vk = VK_RETURN;\n"
        "      else if (lower == \"tab\") vk = VK_TAB;\n"
        "      else if (lower == \"escape\" || lower == \"esc\") vk = VK_ESCAPE;\n"
        "      else if (lower == \"space\") vk = VK_SPACE;\n"
        "      else if (lower == \"backspace\") vk = VK_BACK;\n"
        "      else if (lower == \"delete\" || lower == \"del\") vk = VK_DELETE;\n"
        "      else if (lower == \"insert\") vk = VK_INSERT;\n"
        "      else if (lower == \"home\") vk = VK_HOME;\n"
        "      else if (lower == \"end\") vk = VK_END;\n"
        "      else if (lower == \"pageup\" || lower == \"prior\") vk = VK_PRIOR;\n"
        "      else if (lower == \"pagedown\" || lower == \"next\") vk = VK_NEXT;\n"
        "      else if (lower == \"up\" || lower == \"arrowup\") vk = VK_UP;\n"
        "      else if (lower == \"down\" || lower == \"arrowdown\") vk = VK_DOWN;\n"
        "      else if (lower == \"left\" || lower == \"arrowleft\") vk = VK_LEFT;\n"
        "      else if (lower == \"right\" || lower == \"arrowright\") vk = VK_RIGHT;\n"
        "      else if (lower.size() >= 2 && lower[0] == 'f') {\n"
        "        int fn = atoi(lower.c_str() + 1);\n"
        "        if (fn < 1 || fn > 24) return std::nullopt;\n"
        "        vk = (WORD)(VK_F1 + (fn - 1));\n"
        "      } else return std::nullopt;\n"
        "      out.keys.push_back(vk);\n"
        "    }\n",
        "W8：ParseChord 全键名表（修复 press_key(\"enter\") 打出字母 e）",
    ),
    (
        "  std::string dir = info[3].As<Napi::String>().Utf8Value();\n"
        "  if (dir != \"up\" && dir != \"down\") return Napi::Boolean::New(env, false);\n"
        "  double delta = info[2].As<Napi::Number>().DoubleValue();\n"
        "  AbsoluteMove(info[0].As<Napi::Number>().DoubleValue(),\n"
        "               info[1].As<Napi::Number>().DoubleValue());\n"
        "  INPUT in{};\n"
        "  in.type = INPUT_MOUSE;\n"
        "  in.mi.mouseData = (DWORD)(dir == \"up\" ? -delta : delta);\n"
        "  in.mi.dwFlags = MOUSEEVENTF_WHEEL;\n"
        "  SendInput(1, &in, sizeof(INPUT));\n"
        "  // 原版实测(本机 Win11 24H2):scrollAt 恒返回 false —— wheel 注入路径在该\n"
        "  // 环境回报失败;与原版行为对齐。\n"
        "  return Napi::Boolean::New(env, false);\n",
        "  std::string dir = info[3].As<Napi::String>().Utf8Value();\n"
        "  double delta = info[2].As<Napi::Number>().DoubleValue();\n"
        "  // W9 真机实测：官方 scrollAt 要求 delta > 0（parity-native-full 传 -120 才得 false），\n"
        "  // 支持 up/down/left/right 四向，按 WHEEL_DELTA(120) 注入并返回 SendInput 结果。\n"
        "  if (delta <= 0.0) return Napi::Boolean::New(env, false);\n"
        "  DWORD flag = 0;\n"
        "  LONG wheelData = 0;\n"
        "  LONG mag = (LONG)std::llround(delta * WHEEL_DELTA);\n"
        "  if (mag <= 0) mag = WHEEL_DELTA;\n"
        "  if (dir == \"up\") { flag = MOUSEEVENTF_WHEEL; wheelData = mag; }\n"
        "  else if (dir == \"down\") { flag = MOUSEEVENTF_WHEEL; wheelData = -mag; }\n"
        "  else if (dir == \"right\") { flag = MOUSEEVENTF_HWHEEL; wheelData = mag; }\n"
        "  else if (dir == \"left\") { flag = MOUSEEVENTF_HWHEEL; wheelData = -mag; }\n"
        "  else return Napi::Boolean::New(env, false);\n"
        "  AbsoluteMove(info[0].As<Napi::Number>().DoubleValue(),\n"
        "               info[1].As<Napi::Number>().DoubleValue());\n"
        "  INPUT in{};\n"
        "  in.type = INPUT_MOUSE;\n"
        "  in.mi.mouseData = (DWORD)wheelData;\n"
        "  in.mi.dwFlags = flag;\n"
        "  UINT sent = SendInput(1, &in, sizeof(INPUT));\n"
        "  return Napi::Boolean::New(env, sent == 1);\n",
        "W9：ScrollAt 补齐四向 WHEEL_DELTA 真滚动与 delta>0 门控",
    ),
]

MIDDLE_PATCHES = [
    (
        "  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);\n",
        "  if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {\n"
        "    g_dpi_awareness_scope = \"process\";\n"
        "  } else {\n"
        "    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);\n"
        "    g_dpi_awareness_scope = \"thread\";\n"
        "  }\n",
        "InitModule：记录 DPI 感知作用域（process / thread 回退，台账 98）",
    ),
    (
        "  if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {\n"
        "    g_dpi_awareness_scope = \"process\";\n"
        "  } else {\n"
        "    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);\n"
        "    g_dpi_awareness_scope = \"thread\";\n"
        "  }\n",
        "  if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {\n"
        "    g_dpi_awareness_scope = \"process\";\n"
        "  } else if (SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) != nullptr) {\n"
        "    g_dpi_awareness_scope = \"thread\";\n"
        "  } else {\n"
        "    g_dpi_awareness_scope = \"none\";\n"
        "  }\n",
        "InitModule：补齐三态 none 回退（台账 98 复核）",
    ),
]

# 机器管理实现块标记（行首锚定；块内内容全部由本脚本重生成）。
MANAGED_BEGIN = "// >>> [机器管理实现区 begin —— generate-win-rebuilt.py 所有，勿手编] >>>"
MANAGED_END = "// <<< [机器管理实现区 end] <<<"
MANAGED_BEGIN_RE = re.compile(re.escape(MANAGED_BEGIN) + r"\n")
MANAGED_END_RE = re.compile(re.escape(MANAGED_END) + r"\n")

# ---------------------------------------------------------------------------
# ghost 共享常量单一出处（specs §四 L0.3：palette 44 键 / motion 采样 / geometry
# 14 键 / StableSessionIndex 探针表 / fnv1a 兜底）——与 generate-mac-rebuilt.py
# 消费同一 JSON，win ghost 与 mac ghost 是同一官方实现族，防双份漂移。
# W2 批消费 palette.rgb（ghostPaletteSelftest 输出）；motion/geometry 为 mac 专属
# 自检面（win 96 面无此二导出），暂不注入。
# ---------------------------------------------------------------------------
GHOST_SHARED = json.load(open(osp.join(HERE, GHOST_SHARED_CONSTANTS_PATH), encoding="utf-8"))

# ---------------------------------------------------------------------------
# 机器管理实现块 —— W1 追赶批（3 面）
#
# 行为锚 = 官方 0.6.5 win32-x64 addon（native/reverse/reference/win32-0.6.5/
# build/Release/ax_native.node，sha 11f8bc9c…）fresh-process 探针实测，
# 2026-11-10 win 机 tools/probe-one-win.cjs 采集；API 面锚 = 官方 PE 导入表
# （CreateProcessW / QueryFullProcessImageNameW / SHCreateItemFromParsingName /
# CoInitializeEx / VERSION.dll / lstrcmpiW 在场；ShellExecuteEx 缺席）与
# UTF-16 strings（shell:AppsFolder；LaunchApplicationWorker /
# InstalledApplicationsWorker = async 资源名）。证据等级：[S]=导入表/strings 逐字、
# [E]=探针实测、[I]=按证据族推断。
# ---------------------------------------------------------------------------

W1_IMPL = r'''#include <initguid.h>
#include <shlguid.h>  // BHID_EnumItems / CLSID_ShellLink（ShObjIdl_core.h 不含 ShlGuid.h，
                     // 需显式引入；前置 initguid.h 使 DEFINE_GUID 在本翻译单元物化定义，免 uuid.lib 依赖）
#include <winver.h>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <map>
#include <memory>
#pragma comment(lib, "version.lib")
// （include/pragma 置于实现块顶部而非锁区文件头：锁区前体为 0.5.13/0.6.3 语义
//  底座字节锁，W1 只经生成器追加，不动锁区。winver/version/shlguid/map 仅本块消费。）

static bool WindowMatchesTarget(HWND hwnd, DWORD pid, const std::wstring& bundle) {
  // [E] 官方探针（2026-11-10）：wrong-pid → false（pid 与窗口交叉核验）；
  //     bundleId 内容交叉核验——仅进程全路径命中（垃圾串/短名/空串/null → false），
  //     QueryFullProcessImageNameW + lstrcmpiW 均在官方导入表。
  if (!hwnd || !IsWindow(hwnd)) return false;
  DWORD wpid = 0;
  GetWindowThreadProcessId(hwnd, &wpid);
  if (wpid != pid || bundle.empty()) return false;
  HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, wpid);
  if (!h) return false;
  wchar_t img[1024]{};
  DWORD n = 1024;
  BOOL ok = QueryFullProcessImageNameW(h, 0, img, &n);
  CloseHandle(h);
  return ok && lstrcmpiW(img, bundle.c_str()) == 0;
}

static Napi::Value ActivateWindow(const Napi::CallbackInfo& info) {
  // W1 追赶批：vendored 0.6.3 已有（JS 引用 7 次），还原线自 0.5.13 期参照起未实现。
  // 契约 (pid, bundleId, windowId) => boolean；官方 JS 消费面 :23781/:24642-24652
  // （:24647-24652 拒文案 "could not be atomically raised, focused, activated,
  // and verified"）。[E] 探针：坏参/零值/非串 bundleId/错 pid → false 不抛；
  // 可激活真窗 → true 且前台实切；不可激活窗（StatusBarWnd/Program Manager）→ false
  // （激活后 GetForegroundWindow 复核 = "verified" 语义）。
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsStr(info[1]) || !IsNum(info[2]))
    return Napi::Boolean::New(env, false);
  DWORD pid = (DWORD)info[0].As<Napi::Number>().Int32Value();
  std::wstring bundle = Widen(info[1].As<Napi::String>().Utf8Value());
  HWND hwnd = (HWND)(uintptr_t)(int64_t)info[2].As<Napi::Number>().Int64Value();
  if (!WindowMatchesTarget(hwnd, pid, bundle)) return Napi::Boolean::New(env, false);
  if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
  DWORD fg_thread = GetWindowThreadProcessId(GetForegroundWindow(), nullptr);
  DWORD this_thread = GetCurrentThreadId();
  DWORD target_thread = GetWindowThreadProcessId(hwnd, nullptr);
  AttachThreadInput(this_thread, fg_thread, TRUE);
  AttachThreadInput(this_thread, target_thread, TRUE);
  BringWindowToTop(hwnd);
  SetForegroundWindow(hwnd);
  AttachThreadInput(this_thread, target_thread, FALSE);
  AttachThreadInput(this_thread, fg_thread, FALSE);
  return Napi::Boolean::New(env, GetForegroundWindow() == hwnd);
}

class LaunchApplicationWorker : public Napi::AsyncWorker {
  // [S] 官方 strings async 资源名 "LaunchApplicationWorker"；AUMID 激活链与
  // activateApplicationByAumid 同源（ApplicationActivationManager 外部 COM 服务器，
  // 仅需 CoCreateInstance——官方导入表无 ShellExecuteEx）。
 public:
  LaunchApplicationWorker(Napi::Env env, std::wstring aumid, std::wstring target,
                          std::wstring args)
      : Napi::AsyncWorker(env, "LaunchApplicationWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        aumid_(std::move(aumid)), target_(std::move(target)), args_(std::move(args)) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  void Execute() override {
    // [E] 官方探针：aumid 优先且失败不回退 targetPath（bogus AUMID + 有效 target
    //     → null）；伪 AUMID ~40ms COM 尝试后失败 → null。
    if (!aumid_.empty()) {
      // [I] worker 线程自管 COM（官方导入 CoInitializeEx/CoUninitialize）；
      //     shell 激活选 STA。
      HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      if (SUCCEEDED(hr)) {
        IApplicationActivationManager* mgr = nullptr;
        if (SUCCEEDED(CoCreateInstance(CLSID_ApplicationActivationManager, nullptr,
                                       CLSCTX_LOCAL_SERVER, IID_PPV_ARGS(&mgr))) && mgr) {
          DWORD pid = 0;
          hr = mgr->ActivateApplication(aumid_.c_str(),
                                        args_.empty() ? L"" : args_.c_str(), AO_NONE, &pid);
          mgr->Release();
          if (SUCCEEDED(hr) && pid > 0) pid_ = (int64_t)pid;
        }
        CoUninitialize();
      }
      return;
    }
    if (!target_.empty()) {
      // [S] CreateProcessW 在官方导入表；[E] 不存在路径 → null（快失败）。
      std::wstring cmdline = L"\"" + target_ + L"\"";
      if (!args_.empty()) cmdline += L" " + args_;
      std::vector<wchar_t> cmdbuf(cmdline.begin(), cmdline.end());
      cmdbuf.push_back(L'\0');
      STARTUPINFOW si{};
      si.cb = sizeof(si);
      PROCESS_INFORMATION pi{};
      if (CreateProcessW(nullptr, cmdbuf.data(), nullptr, nullptr, FALSE, 0, nullptr,
                         nullptr, &si, &pi)) {
        pid_ = (int64_t)pi.dwProcessId;
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
      }
    }
  }
  void OnOK() override {
    // [E] 失败 resolve null（非 0 非 reject）；成功 resolve pid（Win11 packaged
    //     notepad 垫片 pid 亦如实返回）。
    deferred_.Resolve(pid_ > 0 ? Napi::Value(Napi::Number::New(Env(), (double)pid_))
                               : Env().Null());
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::wstring aumid_, target_, args_;
  int64_t pid_ = 0;
};

static Napi::Value LaunchApplicationAsync(const Napi::CallbackInfo& info) {
  // W1 追赶批：vendored 0.6.3 已有（JS 引用 3 次）。契约
  // (aumid: string|null, target_path: string|null, arguments: string|null)
  // => Promise<number|null>（官方 entry :30643-30648 消费：>0 有效，否则视为 null）。
  // [E] 非字符串参数按缺省处理（全空 → resolve null，不抛不 reject）。
  Napi::Env env = info.Env();
  std::wstring aumid, target, args;
  if (info.Length() >= 1 && info[0].IsString())
    aumid = Widen(info[0].As<Napi::String>().Utf8Value());
  if (info.Length() >= 2 && info[1].IsString())
    target = Widen(info[1].As<Napi::String>().Utf8Value());
  if (info.Length() >= 3 && info[2].IsString())
    args = Widen(info[2].As<Napi::String>().Utf8Value());
  auto* worker = new LaunchApplicationWorker(env, std::move(aumid), std::move(target),
                                             std::move(args));
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

struct InstalledAppRecordData {
  std::string name, aumid, target, args, desc;
};

static std::wstring Hex4Word(unsigned v) {
  const wchar_t* digits = L"0123456789abcdef";
  std::wstring s(4, L'0');
  for (int i = 3; i >= 0; i--) {
    s[i] = digits[v & 0xf];
    v >>= 4;
  }
  return s;
}

static std::string FileDescriptionOf(const std::wstring& exePath) {
  // [S] VERSION.dll（GetFileVersionInfoW）在官方导入表；[E] description = 目标 exe 的
  // FileDescription（cmd → "Windows 命令处理程序"、Electron 系 → "Electron"），
  // 无版本资源/无该字段 → null（"123云盘" 实证）。
  DWORD handle = 0;
  DWORD size = GetFileVersionInfoSizeW(exePath.c_str(), &handle);
  if (!size) return {};
  std::vector<BYTE> buf(size);
  if (!GetFileVersionInfoW(exePath.c_str(), 0, size, buf.data())) return {};
  struct LangCodePage {
    WORD lang, code;
  };
  LangCodePage* tr = nullptr;
  UINT trLen = 0;
  if (!VerQueryValueW(buf.data(), L"\\VarFileInfo\\Translation", (void**)&tr, &trLen) ||
      !tr || trLen < sizeof(*tr))
    return {};
  std::wstring key =
      L"\\StringFileInfo\\" + Hex4Word(tr[0].lang) + Hex4Word(tr[0].code) + L"\\FileDescription";
  wchar_t* desc = nullptr;
  UINT descLen = 0;
  if (VerQueryValueW(buf.data(), key.c_str(), (void**)&desc, &descLen) && desc && desc[0])
    return Narrow(desc);
  return {};
}

static Napi::Object InstalledAppRecord(Napi::Env env, const InstalledAppRecordData& rec) {
  // [E] 官方探针（2026-11-10，本机 252 条）：恒 5 键 name/aumid/target_path/
  // arguments/description（null 槽常在，键序与官方 dump 一致）。packaged = 纯
  // aumid 其余 null；classic = lnk 解析（target_path 仅 .exe，.msi/.chm/.html →
  // null 但记录保留）；lnk 项 aumid 恒 null（Chrome 实证——不读
  // PKEY_AppUserModel_ID）。
  auto obj = Napi::Object::New(env);
  obj.Set("name", Napi::String::New(env, rec.name));
  obj.Set("aumid", rec.aumid.empty() ? env.Null()
                                     : Napi::Value(Napi::String::New(env, rec.aumid)));
  obj.Set("target_path", rec.target.empty() ? env.Null()
                                            : Napi::Value(Napi::String::New(env, rec.target)));
  obj.Set("arguments", rec.args.empty() ? env.Null()
                                        : Napi::Value(Napi::String::New(env, rec.args)));
  obj.Set("description", rec.desc.empty() ? env.Null()
                                          : Napi::Value(Napi::String::New(env, rec.desc)));
  return obj;
}

class InstalledApplicationsWorker : public Napi::AsyncWorker {
  // [S] 官方 strings async 资源名 "InstalledApplicationsWorker"；UTF-16 string
  // "shell:AppsFolder" 在场 + SHCreateItemFromParsingName 导入 → 枚举源定谳
  // （本机对照：枚举 252 项 = 官方记录数 252，前 6 项顺序逐位一致；classic 前
  // packaged 段尾的分组形态同源）。
  //
  // 字段来源（2026-11-10 探针对照迭代定谳，probe-one-win 三轮）：
  //   name/aumid/顺序 ← Apps 枚举（display 名 + '!' 非路径形解析名=AUMID）；
  //   target_path/arguments ← Start Menu lnk 原文（IShellLinkW::GetPath/
  //   GetArguments）——属性存储会吃首尾空格（[E] 卸载向日葵官方 args=
  //   " --mod=uninstall" 带前导空格，store 给修剪版；ADK 项尾随空格同理）；
  //   description ← 目标 exe FileDescription（VERSION.dll），空白串 → null
  //   （[E] Windows 映像和配置设计器官方 null、我方 store/ver 读到 " "）。
  //   [E] 非 .exe 目标（.msc/.msi/.chm/.bat/.html）→ target null 且 arguments
  //   连坐 null（事件查看器/任务计划程序等 MMC 系 target=.msc args="/s" 官方
  //   双 null）；记录本身保留（7-Zip Help 等 name-only 记录）。
 public:
  explicit InstalledApplicationsWorker(Napi::Env env)
      : Napi::AsyncWorker(env, "InstalledApplicationsWorker"),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  void Execute() override {
    // [I] worker 线程自管 COM（STA，shell 枚举面）；失败静默出空表
    // （JS 侧官方本就 catch(() => [])，:30375）。
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(hr)) return;
    BuildStartMenuLnkIndex();
    EnumerateAppsFolder();
    CoUninitialize();
  }
  void OnOK() override {
    Napi::Env env = Env();
    auto arr = Napi::Array::New(env, records_.size());
    for (size_t i = 0; i < records_.size(); i++)
      arr.Set((uint32_t)i, InstalledAppRecord(env, records_[i]));
    deferred_.Resolve(arr);
  }

 private:
  // —— Start Menu lnk 索引：shell:Programs / shell:Common Programs 递归收集 ——
  // .lnk 项（解析名即 .lnk 文件路径），按显示名建索引供 Apps 项原文解析。
  void BuildStartMenuLnkIndex() {
    for (const wchar_t* root : {L"shell:Common Programs", L"shell:Programs"}) {
      IShellItem* folder = nullptr;
      if (FAILED(SHCreateItemFromParsingName(root, nullptr, IID_PPV_ARGS(&folder))) || !folder)
        continue;
      CollectLnkItems(folder);
      folder->Release();
    }
  }

  void CollectLnkItems(IShellItem* folder) {
    IEnumShellItems* en = nullptr;
    if (FAILED(folder->BindToHandler(nullptr, BHID_EnumItems, IID_PPV_ARGS(&en))) || !en)
      return;
    IShellItem* item = nullptr;
    ULONG fetched = 0;
    while (SUCCEEDED(en->Next(1, &item, &fetched)) && fetched == 1 && item) {
      SFGAOF attrs = 0;
      if (SUCCEEDED(item->GetAttributes(SFGAO_FOLDER | SFGAO_STREAM, &attrs)) &&
          (attrs & SFGAO_FOLDER) && !(attrs & SFGAO_STREAM)) {
        CollectLnkItems(item);  // 子目录递归（zip 等 STREAM 伪目录不入）
      } else {
        PWSTR parse = nullptr;
        if (SUCCEEDED(item->GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING, &parse)) && parse) {
          std::wstring lnkPath = parse;
          CoTaskMemFree(parse);
          if (lnkPath.size() > 4 &&
              _wcsicmp(lnkPath.c_str() + lnkPath.size() - 4, L".lnk") == 0) {
            // 索引键 = lnk 项显示名（SIGDN_NORMALDISPLAY）。普通 lnk = 文件名去
            // 扩展；系统 lnk（mmc/ADK 系）显示名来自资源间接串（@dll,-id），与
            // 文件名不同（[E] 部署和映像工具环境官方 args 尾随空格即经此索引命
            // 中；按文件名索引会 miss 落 store 兜底失原样空格）。
            std::wstring name;
            PWSTR dn = nullptr;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_NORMALDISPLAY, &dn)) && dn) {
              name = dn;
              CoTaskMemFree(dn);
            } else {
              name = ShortNameOf(lnkPath);
            }
            if (!name.empty()) {
              LnkRaw raw;
              // [E] 同名 lnk 可重复（云枢/RayLink 各有 Uninstall.lnk）——按名存
              // 多条，消费端以 target 全等配对，勿 first-wins 盲取。
              if (LoadLnkRaw(lnkPath, raw)) lnkIndex_[name].push_back(std::move(raw));
            }
          }
        }
      }
      item->Release();
      item = nullptr;
      fetched = 0;
    }
    en->Release();
  }

  static std::wstring ShortNameOf(const std::wstring& path) {
    // 去目录与 .lnk 扩展（显示名口径）
    size_t cut = path.find_last_of(L"\\/");
    std::wstring base = cut == std::wstring::npos ? path : path.substr(cut + 1);
    if (base.size() > 4 && _wcsicmp(base.c_str() + base.size() - 4, L".lnk") == 0)
      base.resize(base.size() - 4);
    return base;
  }

  struct LnkRaw {
    std::wstring target, args;
  };

  static bool LoadLnkRaw(const std::wstring& lnkPath, LnkRaw& out) {
    // [E] lnk 原文口径：IShellLinkW::GetPath/GetArguments 保留安装器写入的
    // 首尾空格（向日葵/ADK/VMware 实证）——属性存储会给修剪版，故 args 必经本路。
    // 注意 GetPath 对 app-execution-alias 型目标（[E] WSL 条目）可能返回空，
    // 因此 lnk 只作 args 原文源与末位 target 兜底，不覆盖 store 的 target。
    IShellLinkW* link = nullptr;
    if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER,
                                IID_PPV_ARGS(&link))) || !link)
      return false;
    IPersistFile* pf = nullptr;
    bool ok = false;
    if (SUCCEEDED(link->QueryInterface(IID_PPV_ARGS(&pf))) && pf) {
      if (SUCCEEDED(pf->Load(lnkPath.c_str(), STGM_READ))) {
        wchar_t buf[MAX_PATH * 4]{};
        WIN32_FIND_DATAW fdata{};
        if (SUCCEEDED(link->GetPath(buf, (int)(sizeof(buf) / sizeof(wchar_t)), &fdata,
                                    SLGP_UNCPRIORITY)) &&
            buf[0])
          out.target = buf;
        wchar_t abuf[MAX_PATH * 4]{};
        if (SUCCEEDED(link->GetArguments(abuf, (int)(sizeof(abuf) / sizeof(wchar_t)))) &&
            abuf[0])
          out.args = abuf;
        ok = true;
      }
      pf->Release();
    }
    link->Release();
    return ok;
  }

  // —— Apps 文件夹枚举（输出顺序与记录集的驱动源） ——
  void EnumerateAppsFolder() {
    IShellItem* folder = nullptr;
    if (FAILED(SHCreateItemFromParsingName(L"shell:AppsFolder", nullptr,
                                           IID_PPV_ARGS(&folder))) || !folder)
      return;
    IEnumShellItems* en = nullptr;
    if (SUCCEEDED(folder->BindToHandler(nullptr, BHID_EnumItems, IID_PPV_ARGS(&en))) && en) {
      IShellItem* item = nullptr;
      ULONG fetched = 0;
      while (SUCCEEDED(en->Next(1, &item, &fetched)) && fetched == 1 && item) {
        AppendRecord(item);
        item->Release();
        item = nullptr;
        fetched = 0;
      }
      en->Release();
    }
    folder->Release();
  }

  static bool IsPathLike(const std::wstring& s) {
    return s.find(L':') != std::wstring::npos || s.rfind(L"\\\\", 0) == 0 ||
           s.rfind(L"::", 0) == 0 || s.find(L'\\') != std::wstring::npos;
  }

  void AppendRecord(IShellItem* item) {
    InstalledAppRecordData rec;
    PWSTR name = nullptr;
    if (SUCCEEDED(item->GetDisplayName(SIGDN_NORMALDISPLAY, &name)) && name) {
      rec.name = Narrow(name);
      CoTaskMemFree(name);
    }
    PWSTR parse = nullptr;
    if (SUCCEEDED(item->GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING, &parse)) && parse) {
      std::wstring parseW = parse;
      CoTaskMemFree(parse);
      // [E] '!' 判别须先排路径形：IDM「卸载清除」解析名 =
      // D:\software\IDM\IDM\!)卸载.bat（路径内含 '!'）官方按 classic 记（.bat
      // 非 exe → 全 null 槽）。MSIX/immersive 解析名 = AUMID（含 '!' 且无路径）。
      if (parseW.find(L'!') != std::wstring::npos && !IsPathLike(parseW)) {
        rec.aumid = Narrow(parseW);
      } else {
        ResolveClassicFields(item, parseW, rec);
      }
    }
    if (!rec.name.empty()) records_.push_back(std::move(rec));
  }

  void ResolveClassicFields(IShellItem* item, const std::wstring& parse,
                            InstalledAppRecordData& rec) {
    // target 定序（2026-11-11 三轮探针迭代定谳）：
    //   1) store System.Link.TargetParsingPath —— 保留 lnk 存储原 casing
    //      （[E] VS 命令提示符官方 C:\WINDOWS\system32\cmd.exe 混排与 store 一致，
    //       GetPath 会给盘上规范 casing）；对 alias 型目标（WSL）也稳定出值。
    //   2) 路径形解析名兜底。
    //   3) lnk 原文 GetPath（alias 型可能空，仅末位）。
    std::wstring target, storeArgs;
    IShellItem2* item2 = nullptr;
    if (SUCCEEDED(item->QueryInterface(IID_PPV_ARGS(&item2))) && item2) {
      PROPVARIANT pv{};
      if (SUCCEEDED(item2->GetProperty(PKEY_Link_TargetParsingPath, &pv)) &&
          pv.vt == VT_LPWSTR && pv.pwszVal && pv.pwszVal[0])
        target = pv.pwszVal;
      PropVariantClear(&pv);
      PROPVARIANT pva{};
      if (SUCCEEDED(item2->GetProperty(PKEY_Link_Arguments, &pva)) && pva.vt == VT_LPWSTR &&
          pva.pwszVal && pva.pwszVal[0])
        storeArgs = pva.pwszVal;
      PropVariantClear(&pva);
      item2->Release();
    }
    if (target.empty() && IsPathLike(parse)) target = parse;
    auto it = lnkIndex_.find(Widen(rec.name));
    if (target.empty() && it != lnkIndex_.end()) {
      for (const LnkRaw& raw : it->second)
        if (!raw.target.empty()) { target = raw.target; break; }
    }
    // [E] 非 .exe 目标 → target null 且 args/description 连坐 null；记录保留
    //（.msc/.msi/.chm/.bat/.html 全实证）。
    if (!(target.size() >= 4 && towlower(target[target.size() - 1]) == L'e' &&
          towlower(target[target.size() - 2]) == L'x' &&
          towlower(target[target.size() - 3]) == L'e' && target[target.size() - 4] == L'.'))
      return;
    rec.target = Narrow(target);
    // args：lnk 原文优先（保留首尾空格）。同名多条时以 target 全等（大小写无关）
    // 配对（[E] Uninstall 撞名实证）；无 target 全等且无空目标条目 → store 兜底
    //（失原样空格，仅极端缺位路径）。
    std::wstring args = storeArgs;
    if (it != lnkIndex_.end()) {
      const LnkRaw* matched = nullptr;
      const LnkRaw* emptyTargetWithArgs = nullptr;
      for (const LnkRaw& raw : it->second) {
        if (!raw.target.empty() && lstrcmpiW(raw.target.c_str(), target.c_str()) == 0) {
          matched = &raw;
          break;
        }
        if (raw.target.empty() && !raw.args.empty() && !emptyTargetWithArgs)
          emptyTargetWithArgs = &raw;
      }
      if (matched && !matched->args.empty())
        args = matched->args;
      else if (!matched && emptyTargetWithArgs)
        args = emptyTargetWithArgs->args;  // alias 型：target 空但 args 原文在
    }
    if (!args.empty()) rec.args = Narrow(args);
    std::string desc = FileDescriptionOf(target);
    // [E] 空白串 FileDescription → null（Windows 映像和配置设计器官方 null）
    bool blank = !desc.empty() && desc.find_first_not_of(" \t\r\n") == std::string::npos;
    if (!blank) rec.desc = std::move(desc);
  }

  Napi::Promise::Deferred deferred_;
  std::vector<InstalledAppRecordData> records_;
  std::map<std::wstring, std::vector<LnkRaw>> lnkIndex_;
};

static Napi::Value ListInstalledApplicationsAsync(const Napi::CallbackInfo& info) {
  // W1 追赶批：vendored 0.6.3 已有（JS 引用 1 次）。契约
  // () => Promise<installedApp[]>（官方 entry :30375 消费：缺导出 → JS 兜底空表；
  // 本面恒 resolve，失败路径即空表）。
  Napi::Env env = info.Env();
  auto* worker = new InstalledApplicationsWorker(env);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}
'''

W2_IMPL = r'''
// —— ghost 16 面（mac 血统同族；win 官方形态大幅薄化）——
// [E] 官方 0.6.5 win fresh-process 探针（2026-11-11，probe-one-win ghost face 全
// 转移序列 + 两轮判别探针）：
//   ghostState 恒 8 键 {enabled,shown,multiCursorEnabled,displayGeneration,
//   sessionCount,ready,ripples,groups}；groups 恒空、displayGeneration 恒 1、
//   sessionCount 恒 0、ripples 恒 0、shown 恒 false（探针环境无 overlay 后端，
//   [I] 渲染通道不可观测）；multiCursorEnabled 恒 true（setter 成功返回但状态不翻）。
//   ready 唯一观测转移：enabled 状态下 move/ripple 成功 → true（未 enabled 时 move
//   返回 true 但 ready 不动；move/ripple 两数字参数否则 false）。
//   返回值：init/show/beginAction → false；hide/endAction → true；
//   beginActionWithTitle(kind,session,title) 三参形态 → true（无组副作用）；
//   setEnabled/ setMultiCursorEnabled/ setCapture 接受 bool → true（enabled 随 setter，
//   其余无可观测存储）；setRequestSession/removeSession/sessionTurnEnd 接受字符串 →
//   true（无状态副作用，default 亦可移除形参）。坏参一律 false 不抛。
static bool g_w2GhostEnabled = false;
static bool g_w2GhostReady = false;

static HWND g_w2GhostOverlayHwnd = nullptr;
static std::atomic<bool> g_w2GhostClassRegistered{false};
static std::thread g_w2GhostThread;

static LRESULT CALLBACK W2GhostOverlayWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  if (msg == WM_DESTROY) { PostQuitMessage(0); return 0; }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

static bool W2EnsureGhostOverlayWindow() {
  if (g_w2GhostReady && g_w2GhostOverlayHwnd && IsWindow(g_w2GhostOverlayHwnd)) return true;
  HDESK desk = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
  if (!desk) return false;
  CloseDesktop(desk);
  if (!g_w2GhostClassRegistered.exchange(true)) {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = W2GhostOverlayWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"ZCODE_CUA_CURSOR_OVERLAY";
    RegisterClassExW(&wc);
  }
  struct InitSync { std::mutex m; std::condition_variable cv; bool done = false; HWND hwnd = nullptr; };
  auto sync = std::make_shared<InitSync>();
  std::thread t([sync]() {
    int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
    int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
    int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
    int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if (vw <= 0 || vh <= 0) { vw = 1; vh = 1; }
    HWND hwnd = CreateWindowExW(
        WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        L"ZCODE_CUA_CURSOR_OVERLAY", L"", WS_POPUP, vx, vy, vw, vh,
        nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    if (hwnd) {
      SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
      SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA);
    }
    {
      std::lock_guard<std::mutex> lk(sync->m);
      sync->hwnd = hwnd;
      sync->done = true;
    }
    sync->cv.notify_all();
    if (!hwnd) return;
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  });
  std::unique_lock<std::mutex> lk(sync->m);
  sync->cv.wait(lk, [&]() { return sync->done; });
  if (sync->hwnd) {
    t.detach();
    g_w2GhostOverlayHwnd = sync->hwnd;
    g_w2GhostReady = true;
    return true;
  }
  if (t.joinable()) t.join();
  return false;
}

static Napi::Value GhostInit(const Napi::CallbackInfo& info) {
  (void)info;
  // W9 真机实测：官方 ghostInit 在 ghostSetEnabled(true) 后建真实 ZCODE_CUA_CURSOR_OVERLAY
  // 分层覆盖窗（WDA_EXCLUDEFROMCAPTURE）并置 ready=true 返回 true；未启用或无头桌面返回 false。
  if (!g_w2GhostEnabled) return Napi::Boolean::New(info.Env(), false);
  bool ok = W2EnsureGhostOverlayWindow();
  return Napi::Boolean::New(info.Env(), ok);
}
static Napi::Value GhostShow(const Napi::CallbackInfo& info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
static Napi::Value GhostHide(const Napi::CallbackInfo& info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), true);
}
static Napi::Value GhostMove(const Napi::CallbackInfo& info) {
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1]))
    return Napi::Boolean::New(info.Env(), false);
  if (g_w2GhostEnabled) g_w2GhostReady = true;
  return Napi::Boolean::New(info.Env(), true);
}
static Napi::Value GhostClickRipple(const Napi::CallbackInfo& info) {
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1]))
    return Napi::Boolean::New(info.Env(), false);
  if (g_w2GhostEnabled) g_w2GhostReady = true;
  return Napi::Boolean::New(info.Env(), true);
}
static Napi::Value GhostBeginAction(const Napi::CallbackInfo& info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
static Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo& info) {
  if (info.Length() < 3 || !IsNum(info[0]) || !IsStr(info[1]) || !IsStr(info[2]))
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), true);
}
static Napi::Value GhostEndAction(const Napi::CallbackInfo& info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), true);
}
static Napi::Value GhostSetEnabled(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  g_w2GhostEnabled = info[0].As<Napi::Boolean>().Value();
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo& info) {
  // [E] setter 成功但 ghostState().multiCursorEnabled 恒 true（无可观测存储）
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostSetCapture(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostSetRequestSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostRemoveSession(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0])) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env, true);
}
static Napi::Value GhostState(const Napi::CallbackInfo& info) {
  // [E] 8 键（win 官方形态；W7 真机对齐官方键序：ready, enabled, shown, ripples, multiCursorEnabled, sessionCount, displayGeneration, groups）
  Napi::Env env = info.Env();
  auto r = Napi::Object::New(env);
  r.Set("ready", Napi::Boolean::New(env, g_w2GhostReady));
  r.Set("enabled", Napi::Boolean::New(env, g_w2GhostEnabled));
  r.Set("shown", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, 0));
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, true));
  r.Set("sessionCount", Napi::Number::New(env, 0));
  r.Set("displayGeneration", Napi::Number::New(env, 1));
  r.Set("groups", Napi::Object::New(env));
  return r;
}
static Napi::Value GhostPaletteSelftest(const Napi::CallbackInfo& info) {
  // [E] 官方 win 输出（2026-11-11 探针逐值采集）：palette=11 色 rgb 表，
  // samples={default:#1F8CFF(31,140,255), agent-3:palette[2]}（StableSessionIndex
  // 尾数规则 (3-1)%11=2，与 mac 同族映射）。rgb 注入自 ghost-shared-constants.json
  // 单一出处，禁止手抄双份漂移。
  Napi::Env env = info.Env();
  auto r = Napi::Object::New(env);
  auto pal = Napi::Object::New(env);
@@W2_GHOST_PALETTE_RGB@@
  r.Set("palette", pal);
  auto samples = Napi::Object::New(env);
  {
    auto d = Napi::Object::New(env);
    d.Set("r", Napi::Number::New(env, 31));
    d.Set("g", Napi::Number::New(env, 140));
    d.Set("b", Napi::Number::New(env, 255));
    samples.Set("default", d);
  }
@@W2_GHOST_PALETTE_SAMPLE_AGENT3@@
  r.Set("samples", samples);
  return r;
}

// —— pasteboard 4 面（provided-paste 会话；JS 消费面 :28535-28575/:31362-31383）——
// [E] 官方 0.6.5 win 探针（2026-11-11）：
//   begin(text, format, readerPid)：非双字符串 → TypeError
//   "pasteboardBeginProvidedPaste(text, format) expects two strings"；format 仅
//   "html"/"text"（"text/html"/"HTML Format"/"text/plain"/"image/png"/"rtf"/"" →
//   {ok:false,error:"unsupported_format",token:0}）；成功 {ok:true,error:null,token:N}
//   自增数值 token，接管剪贴板（接管态读文本 → {ok:false,error:"invalid_data"}）。
//   markDispatched(token)：非数 → TypeError "pasteboardMarkProvidedPasteDispatched(token)
//   expects a token"；unknown/已完结 → false；活跃 → true。
//   awaitRead(token,t,g,m)：非数 token → TypeError "pasteboardAwaitProvidedRead(token,
//   timeoutMs, graceMs, minHoldMs) expects a token"；unknown → 8 键 {ok:false,reads:0,
//   readsBeforeDispatch:0,holdMs:0,readerPid:0,refusedReads:0,unverifiedReads:0,error:
//   "unknown_paste_token"}；活跃未读 → 同形 error:"pasteboard_read_timed_out"（超时
//   后返回）。[S] "ProvidedPasteReadWorker"/"ZCodeCuaProvidedPasteOwner"/
//   RegisterClipboardFormatW/GetClipboardOwner/GetOpenClipboardWindow 官方在场。
//   finish(token)：非数 → TypeError "pasteboardFinishProvidedPaste(token) expects a
//   token"；任何数值 token（含 unknown/已完结）→ true；活跃 token 恢复 begin 前剪贴板
//   文本（clipBefore==clipAfter 实证）。
struct W2PasteToken {
  bool active = true;
  bool dispatched = false;
  bool hadText = false;
  std::wstring savedText;
  std::wstring payloadText;
  std::wstring payloadFormat;
  DWORD expectedReaderPid = 0;
  HWND ownerHwnd = nullptr;
  std::thread pumpThread;
  int reads = 0;
  int readsBeforeDispatch = 0;
  DWORD readerPid = 0;
  int refusedReads = 0;
  int unverifiedReads = 0;
  ULONGLONG startTick = 0;
  ULONGLONG lastReadTick = 0;
  std::mutex mtx;
  std::condition_variable cv;
};
static std::map<int, std::shared_ptr<W2PasteToken>> g_w2PasteTokens;
static std::mutex g_w2PasteMutex;
static int g_w2PasteNextToken = 0;
static UINT g_w2HtmlFormat = 0;
static std::atomic<bool> g_w2PasteClassRegistered{false};

static std::string W2BuildCfHtml(const std::string& utf8Html) {
  const std::string headerTmpl =
      "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\n"
      "StartFragment:0000000000\r\nEndFragment:0000000000\r\n";
  const std::string pre = "<html><body><!--StartFragment-->";
  const std::string post = "<!--EndFragment--></body></html>";
  size_t startHtml = headerTmpl.size();
  size_t startFrag = startHtml + pre.size();
  size_t endFrag = startFrag + utf8Html.size();
  size_t endHtml = endFrag + post.size();
  char hdr[160];
  snprintf(hdr, sizeof(hdr),
           "Version:0.9\r\nStartHTML:%010zu\r\nEndHTML:%010zu\r\n"
           "StartFragment:%010zu\r\nEndFragment:%010zu\r\n",
           startHtml, endHtml, startFrag, endFrag);
  return std::string(hdr) + pre + utf8Html + post;
}

static LRESULT CALLBACK W2ProvidedPasteWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  auto* tok = (W2PasteToken*)GetWindowLongPtrW(hwnd, GWLP_USERDATA);
  if (msg == WM_NCCREATE) {
    auto* cs = (CREATESTRUCTW*)lParam;
    SetWindowLongPtrW(hwnd, GWLP_USERDATA, (LONG_PTR)cs->lpCreateParams);
    return TRUE;
  }
  if (msg == WM_RENDERFORMAT && tok) {
    UINT fmt = (UINT)wParam;
    HWND opener = GetOpenClipboardWindow();
    DWORD rpid = 0;
    if (opener) GetWindowThreadProcessId(opener, &rpid);
    // 同进程 readClipboardTextAsync 在接管态读文本必须拿不到数据（对齐官方 invalid_data 探针）
    if (rpid == GetCurrentProcessId()) return 0;
    std::lock_guard<std::mutex> lk(tok->mtx);
    if (!tok->active) return 0;
    if (tok->expectedReaderPid > 0 && rpid != 0 && rpid != tok->expectedReaderPid) {
      tok->refusedReads++;
      tok->cv.notify_all();
      return 0;
    }
    bool supplied = false;
    if (fmt == CF_UNICODETEXT) {
      SIZE_T bytes = (tok->payloadText.size() + 1) * sizeof(wchar_t);
      HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
      if (h) {
        memcpy(GlobalLock(h), tok->payloadText.c_str(), bytes);
        GlobalUnlock(h);
        if (SetClipboardData(CF_UNICODETEXT, h)) supplied = true;
        else GlobalFree(h);
      }
    } else if (g_w2HtmlFormat && fmt == g_w2HtmlFormat && tok->payloadFormat == L"html") {
      std::string cf = W2BuildCfHtml(Narrow(tok->payloadText));
      HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, cf.size() + 1);
      if (h) {
        memcpy(GlobalLock(h), cf.c_str(), cf.size() + 1);
        GlobalUnlock(h);
        if (SetClipboardData(g_w2HtmlFormat, h)) supplied = true;
        else GlobalFree(h);
      }
    }
    if (supplied) {
      tok->reads++;
      if (!tok->dispatched) tok->readsBeforeDispatch++;
      if (rpid != 0) tok->readerPid = rpid;
      else tok->unverifiedReads++;
      tok->lastReadTick = GetTickCount64();
      tok->cv.notify_all();
    }
    return 0;
  }
  if (msg == WM_RENDERALLFORMATS) return 0;
  if (msg == WM_DESTROY) {
    PostQuitMessage(0);
    return 0;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

static bool W2StartProvidedPasteOwner(const std::shared_ptr<W2PasteToken>& tok) {
  if (!g_w2PasteClassRegistered.exchange(true)) {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = W2ProvidedPasteWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"ZCodeCuaProvidedPasteOwner";
    RegisterClassExW(&wc);
  }
  if (!g_w2HtmlFormat) g_w2HtmlFormat = RegisterClipboardFormatW(L"HTML Format");

  struct InitSync {
    std::mutex m;
    std::condition_variable cv;
    bool done = false;
    bool ok = false;
  };
  auto sync = std::make_shared<InitSync>();
  tok->pumpThread = std::thread([tok, sync]() {
    HWND hwnd = CreateWindowExW(0, L"ZCodeCuaProvidedPasteOwner", L"", 0, 0, 0, 0, 0,
                                HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), tok.get());
    bool acquired = false;
    if (hwnd && OpenClipboard(hwnd)) {
      if (IsClipboardFormatAvailable(CF_UNICODETEXT)) {
        HANDLE h = GetClipboardData(CF_UNICODETEXT);
        if (h) {
          if (auto* w = (const wchar_t*)GlobalLock(h)) {
            tok->savedText = w;
            tok->hadText = true;
            GlobalUnlock(h);
          }
        }
      }
      if (EmptyClipboard()) {
        // Windows 延迟渲染：传入 nullptr，目标进程 Ctrl+V 读剪贴板时系统回调 WM_RENDERFORMAT
        SetClipboardData(CF_UNICODETEXT, nullptr);
        if (tok->payloadFormat == L"html" && g_w2HtmlFormat) {
          SetClipboardData(g_w2HtmlFormat, nullptr);
        }
        tok->ownerHwnd = hwnd;
        tok->startTick = GetTickCount64();
        acquired = true;
      }
      CloseClipboard();
    }
    {
      std::lock_guard<std::mutex> lk(sync->m);
      sync->ok = acquired;
      sync->done = true;
    }
    sync->cv.notify_all();
    if (!acquired) {
      if (hwnd) DestroyWindow(hwnd);
      return;
    }
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  });
  std::unique_lock<std::mutex> lk(sync->m);
  sync->cv.wait(lk, [&]() { return sync->done; });
  if (!sync->ok && tok->pumpThread.joinable()) tok->pumpThread.join();
  return sync->ok;
}

class ProvidedPasteBeginWorker : public Napi::AsyncWorker {
 public:
  ProvidedPasteBeginWorker(Napi::Env env, std::wstring text, std::wstring fmt, DWORD readerPid)
      : Napi::AsyncWorker(env, "ProvidedPasteBeginWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        text_(std::move(text)), fmt_(std::move(fmt)), readerPid_(readerPid) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  void Execute() override {
    auto tok = std::make_shared<W2PasteToken>();
    tok->payloadText = std::move(text_);
    tok->payloadFormat = std::move(fmt_);
    tok->expectedReaderPid = readerPid_;
    if (W2StartProvidedPasteOwner(tok)) {
      std::lock_guard<std::mutex> lock(g_w2PasteMutex);
      token_ = ++g_w2PasteNextToken;
      g_w2PasteTokens[token_] = std::move(tok);
    }
  }
  void OnOK() override {
    Napi::Env env = Env();
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, token_ > 0));
    obj.Set("error", token_ > 0 ? env.Null() : Napi::Value(Napi::String::New(env, "pasteboard_write_failed")));
    obj.Set("token", Napi::Number::New(env, (double)token_));
    deferred_.Resolve(obj);
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::wstring text_, fmt_;
  DWORD readerPid_ = 0;
  int token_ = 0;
};

static Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsStr(info[0]) || !IsStr(info[1]))
    return TypeErrorThrow(env, "pasteboardBeginProvidedPaste(text, format) expects two strings");
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  std::wstring fmt = Widen(info[1].As<Napi::String>().Utf8Value());
  if (!(fmt == L"html" || fmt == L"text")) {
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("error", Napi::String::New(env, "unsupported_format"));
    obj.Set("token", Napi::Number::New(env, 0));
    return obj;
  }
  DWORD readerPid = 0;
  if (info.Length() >= 3 && IsNum(info[2])) {
    double r = info[2].As<Napi::Number>().DoubleValue();
    if (std::isfinite(r) && r > 0.0) readerPid = (DWORD)r;
  }
  auto* worker = new ProvidedPasteBeginWorker(env, std::move(text), std::move(fmt), readerPid);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

static Napi::Value PasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0]))
    return TypeErrorThrow(env, "pasteboardMarkProvidedPasteDispatched(token) expects a token");
  int token = (int)info[0].As<Napi::Number>().Int32Value();
  std::shared_ptr<W2PasteToken> tok;
  {
    std::lock_guard<std::mutex> lock(g_w2PasteMutex);
    auto it = g_w2PasteTokens.find(token);
    if (it != g_w2PasteTokens.end()) tok = it->second;
  }
  if (!tok) return Napi::Boolean::New(env, false);
  std::lock_guard<std::mutex> lk(tok->mtx);
  if (!tok->active) return Napi::Boolean::New(env, false);
  tok->dispatched = true;
  return Napi::Boolean::New(env, true);
}

class ProvidedPasteFinishWorker : public Napi::AsyncWorker {
 public:
  ProvidedPasteFinishWorker(Napi::Env env, int token)
      : Napi::AsyncWorker(env, "ProvidedPasteFinishWorker"),
        deferred_(Napi::Promise::Deferred::New(env)), token_(token) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  void Execute() override {
    std::shared_ptr<W2PasteToken> tok;
    {
      std::lock_guard<std::mutex> lock(g_w2PasteMutex);
      auto it = g_w2PasteTokens.find(token_);
      if (it != g_w2PasteTokens.end()) {
        tok = it->second;
        g_w2PasteTokens.erase(it);
      }
    }
    if (!tok) return;
    HWND hwnd = nullptr;
    {
      std::lock_guard<std::mutex> lk(tok->mtx);
      tok->active = false;
      hwnd = tok->ownerHwnd;
      tok->ownerHwnd = nullptr;
      tok->cv.notify_all();
    }
    if (hwnd) PostMessageW(hwnd, WM_CLOSE, 0, 0);
    if (tok->pumpThread.joinable()) tok->pumpThread.join();
    if (OpenClipboard(nullptr)) {
      EmptyClipboard();
      if (tok->hadText) {
        SIZE_T bytes = (tok->savedText.size() + 1) * sizeof(wchar_t);
        HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, bytes);
        if (h) {
          memcpy(GlobalLock(h), tok->savedText.c_str(), bytes);
          GlobalUnlock(h);
          if (!SetClipboardData(CF_UNICODETEXT, h)) GlobalFree(h);
        }
      }
      CloseClipboard();
    }
  }
  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), true)); }

 private:
  Napi::Promise::Deferred deferred_;
  int token_;
};

static Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0]))
    return TypeErrorThrow(env, "pasteboardFinishProvidedPaste(token) expects a token");
  int token = (int)info[0].As<Napi::Number>().Int32Value();
  auto* worker = new ProvidedPasteFinishWorker(env, token);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

class ProvidedPasteReadWorker : public Napi::AsyncWorker {
 public:
  ProvidedPasteReadWorker(Napi::Env env, std::shared_ptr<W2PasteToken> tok,
                          DWORD timeoutMs, DWORD graceMs, DWORD minHoldMs)
      : Napi::AsyncWorker(env, "ProvidedPasteReadWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        tok_(std::move(tok)), timeoutMs_(timeoutMs), graceMs_(graceMs), minHoldMs_(minHoldMs) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  void Execute() override {
    if (!tok_) {
      error_ = "unknown_paste_token";
      return;
    }
    auto waitDeadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs_);
    {
      std::unique_lock<std::mutex> lk(tok_->mtx);
      if (!tok_->active) {
        error_ = "unknown_paste_token";
        return;
      }
      tok_->cv.wait_until(lk, waitDeadline, [&]() { return !tok_->active || tok_->reads > 0; });
      reads_ = tok_->reads;
      readsBeforeDispatch_ = tok_->readsBeforeDispatch;
      readerPid_ = tok_->readerPid;
      refusedReads_ = tok_->refusedReads;
      unverifiedReads_ = tok_->unverifiedReads;
    }
    if (reads_ > 0) {
      DWORD hold = graceMs_ > minHoldMs_ ? graceMs_ : minHoldMs_;
      if (hold > 0 && hold <= 500) Sleep(hold);
      std::lock_guard<std::mutex> lk(tok_->mtx);
      reads_ = tok_->reads;
      readsBeforeDispatch_ = tok_->readsBeforeDispatch;
      readerPid_ = tok_->readerPid;
      refusedReads_ = tok_->refusedReads;
      unverifiedReads_ = tok_->unverifiedReads;
      ULONGLONG now = GetTickCount64();
      holdMs_ = tok_->startTick > 0 && now >= tok_->startTick ? (double)(now - tok_->startTick) : 0.0;
      ok_ = true;
    } else {
      error_ = "pasteboard_read_timed_out";
    }
  }
  void OnOK() override {
    Napi::Env env = Env();
    auto r = Napi::Object::New(env);
    r.Set("ok", Napi::Boolean::New(env, ok_));
    r.Set("reads", Napi::Number::New(env, (double)reads_));
    r.Set("readsBeforeDispatch", Napi::Number::New(env, (double)readsBeforeDispatch_));
    r.Set("holdMs", Napi::Number::New(env, holdMs_));
    r.Set("readerPid", Napi::Number::New(env, (double)readerPid_));
    r.Set("refusedReads", Napi::Number::New(env, (double)refusedReads_));
    r.Set("unverifiedReads", Napi::Number::New(env, (double)unverifiedReads_));
    r.Set("error", ok_ ? env.Null() : Napi::Value(Napi::String::New(env, error_.c_str())));
    deferred_.Resolve(r);
  }

 private:
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<W2PasteToken> tok_;
  DWORD timeoutMs_ = 0, graceMs_ = 0, minHoldMs_ = 0;
  bool ok_ = false;
  int reads_ = 0, readsBeforeDispatch_ = 0, refusedReads_ = 0, unverifiedReads_ = 0;
  DWORD readerPid_ = 0;
  double holdMs_ = 0.0;
  std::string error_;
};

static Napi::Value PasteboardAwaitProvidedRead(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0]))
    return TypeErrorThrow(env,
                          "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs, minHoldMs) "
                          "expects a token");
  int token = (int)info[0].As<Napi::Number>().Int32Value();
  DWORD timeoutMs = info.Length() > 1 && IsNum(info[1]) ? (DWORD)info[1].As<Napi::Number>().Uint32Value() : 0;
  DWORD graceMs = info.Length() > 2 && IsNum(info[2]) ? (DWORD)info[2].As<Napi::Number>().Uint32Value() : 0;
  DWORD minHoldMs = info.Length() > 3 && IsNum(info[3]) ? (DWORD)info[3].As<Napi::Number>().Uint32Value() : 0;
  std::shared_ptr<W2PasteToken> tok;
  {
    std::lock_guard<std::mutex> lock(g_w2PasteMutex);
    auto it = g_w2PasteTokens.find(token);
    if (it != g_w2PasteTokens.end()) tok = it->second;
  }
  auto* worker = new ProvidedPasteReadWorker(env, std::move(tok), timeoutMs, graceMs, minHoldMs);
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}

// —— getWindowId / hasActiveInputHolds ——
static Napi::Value GetWindowId(const Napi::CallbackInfo& info) {
  // [E] 非字符串 → TypeError "getWindowId(ref) expects a string"；空/不在场的 ref
  // → null（非 0 非抛——纯解析形态与硬编码字符串均 null 实证：值取自元素注册表
  // elementAtPoint/readElement 产出，非 ref 文本解析）；活跃元素 ref → 宿主窗 HWND
  // 数值（Pane 等非窗口元素 → 原生窗上溯至首个非零 NativeWindowHandle）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0]))
    return TypeErrorThrow(env, "getWindowId(ref) expects a string");
  // 注册表先行（负 RuntimeId 段 rt: ref 不可解析——同 ResolveRefWindowId 注）
  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());
  if (!el) {
    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());
    if (!ref) return env.Null();
    el = ResolveRefToElement(*ref);
  }
  if (!el) return env.Null();
  UIA_HWND hwnd = 0;
  el->get_CurrentNativeWindowHandle(&hwnd);
  if (!hwnd) {
    // 宿主窗上溯：RawViewWalker 逐级父元素至首个非零 NativeWindowHandle（Chromium 深树 ≤256 级）
    IUIAutomation* uia = GetUia();
    IUIAutomationTreeWalker* walker = nullptr;
    if (uia && SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
      IUIAutomationElement* cur = el;
      cur->AddRef();
      for (int i = 0; i < 256 && cur; i++) {
        IUIAutomationElement* parent = nullptr;
        if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
          cur->Release();
          cur = nullptr;
          break;
        }
        cur->Release();
        cur = parent;
        UIA_HWND ph = 0;
        cur->get_CurrentNativeWindowHandle(&ph);
        if (ph) {
          hwnd = ph;
          break;
        }
      }
      if (cur) cur->Release();
      walker->Release();
    }
  }
  el->Release();
  if (hwnd) {
    // W7 真机实测：官方 getWindowId/getDispatchWindowId 返回顶层根窗 HWND（GA_ROOT），
    // 而非 Edit 等子控件 HWND。
    HWND root = GetAncestor((HWND)hwnd, GA_ROOT);
    if (root) hwnd = (UIA_HWND)root;
  }
  return hwnd ? Napi::Number::New(env, (double)(uintptr_t)hwnd) : env.Null();
}

static Napi::Value HasActiveInputHolds(const Napi::CallbackInfo& info) {
  // [E] 官方探针：fresh 进程 / holdKeyGlobal 建压后 / cancel 后 均 false（恒 false
  // 不抛；hold 记账与本面解耦——win 官方 holdKeyGlobal 不驱动此布尔）。
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
'''

W3_IMPL = r'''
// —— surface 域 6 面（W3；[E] 官方 0.6.5 win 探针 2026-11-11 全形采集）——
// frameWindowContext 恒 20 键：window_id/window_generation（UIA RuntimeId[2]，与
// 官方 ref ":generation:N" 同源）/producer_id（"<本进程pid>:<FILETIME 100ns 十进制>"，
// 模块级常量）/minimized/pid/tid/bundle_id/owner_window_id/focused_input_window_id
//（GetGUIThreadInfo(hwnd 所属线程).hwndFocus 且根为 hwnd 时取值，否则 0——
// notepad 持焦实测非 0、explorer 后台实测 0）/enabled/visible/is_modal/is_menu/
// bounds[x,y,w,h]/process_start_time（进程创建 FILETIME 十进制串）/
// input{active,focus,capture,menu_owner}（同 GUITHREADINFO 门控）。坏参/坏 hwnd
// → null（不抛）。
static std::string W3ProducerId() {
  static std::string id = [] {
    FILETIME ft{};
    GetSystemTimeAsFileTime(&ft);
    ULONGLONG v = ((ULONGLONG)ft.dwHighDateTime << 32) | ft.dwLowDateTime;
    return std::to_string(GetCurrentProcessId()) + ":" + std::to_string(v);
  }();
  return id;
}
static bool W3IsFiniteInt(const Napi::Value& v) {
  return v.IsNumber() && std::isfinite(v.As<Napi::Number>().DoubleValue()) &&
         v.As<Napi::Number>().DoubleValue() == std::floor(v.As<Napi::Number>().DoubleValue());
}
static int W3WindowGeneration(HWND hwnd) {
  IUIAutomation* uia = GetUia();
  if (!uia) return 1;
  IUIAutomationElement* el = nullptr;
  if (FAILED(uia->ElementFromHandle(hwnd, &el)) || !el) return 1;
  SAFEARRAY* sa = nullptr;
  int gen = 1;
  if (SUCCEEDED(el->GetRuntimeId(&sa)) && sa) {
    LONG lo = 0, hi = 0;
    SafeArrayGetLBound(sa, 1, &lo);
    SafeArrayGetUBound(sa, 1, &hi);
    if (hi - lo + 1 >= 3) {
      int v = 0;
      LONG idx = lo + 2;
      if (SUCCEEDED(SafeArrayGetElement(sa, &idx, &v))) gen = v;
    }
    SafeArrayDestroy(sa);
  }
  el->Release();
  return gen;
}
static std::string W3ProcessStartTime(DWORD pid) {
  HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!h) return "0";
  FILETIME ft{}, dummy1{}, dummy2{}, dummy3{};
  if (!GetProcessTimes(h, &ft, &dummy1, &dummy2, &dummy3)) ft = {};
  CloseHandle(h);
  ULONGLONG v = ((ULONGLONG)ft.dwHighDateTime << 32) | ft.dwLowDateTime;
  return std::to_string(v);
}
static Napi::Value FrameWindowContext(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsNum(info[0])) return env.Null();
  double raw = info[0].As<Napi::Number>().DoubleValue();
  HWND hwnd = (HWND)(uintptr_t)(int64_t)raw;
  if (!hwnd || !IsWindow(hwnd)) return env.Null();
  DWORD pid = 0;
  DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  bool hasGti = GetGUIThreadInfo(tid, &gti) != FALSE;
  auto rootOf = [](HWND w) { HWND r = GetAncestor(w, GA_ROOT); return r ? r : w; };
  double focusedInput = 0;
  double inActive = 0, inFocus = 0, inCapture = 0, inMenu = 0;
  if (hasGti) {
    if (gti.hwndFocus && rootOf(gti.hwndFocus) == hwnd) focusedInput = (double)(uintptr_t)gti.hwndFocus;
    if (gti.hwndActive && rootOf(gti.hwndActive) == hwnd) inActive = (double)(uintptr_t)gti.hwndActive;
    if (focusedInput) inFocus = focusedInput;
    if (gti.hwndCapture && rootOf(gti.hwndCapture) == hwnd) inCapture = (double)(uintptr_t)gti.hwndCapture;
    if (gti.hwndMenuOwner && rootOf(gti.hwndMenuOwner) == hwnd) inMenu = (double)(uintptr_t)gti.hwndMenuOwner;
  }
  wchar_t img[1024]{};
  {
    HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (h) {
      DWORD n = 1024;
      if (!QueryFullProcessImageNameW(h, 0, img, &n)) img[0] = 0;
      CloseHandle(h);
    }
  }
  RECT r = GetExtendedWindowRect(hwnd);
  wchar_t cls[256]{};
  GetClassNameW(hwnd, cls, 256);
  HWND owner = GetWindow(hwnd, GW_OWNER);
  auto obj = Napi::Object::New(env);
  obj.Set("window_id", Napi::Number::New(env, (double)(uintptr_t)hwnd));
  obj.Set("window_generation", Napi::Number::New(env, W3WindowGeneration(hwnd)));
  obj.Set("producer_id", Napi::String::New(env, W3ProducerId()));
  obj.Set("minimized", Napi::Boolean::New(env, IsIconic(hwnd) != FALSE));
  obj.Set("pid", Napi::Number::New(env, (double)pid));
  obj.Set("tid", Napi::Number::New(env, (double)tid));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(img)));
  obj.Set("owner_window_id", Napi::Number::New(env, (double)(uintptr_t)(owner ? owner : 0)));
  obj.Set("focused_input_window_id", Napi::Number::New(env, focusedInput));
  obj.Set("enabled", Napi::Boolean::New(env, IsWindowEnabled(hwnd) != FALSE));
  obj.Set("visible", Napi::Boolean::New(env, IsWindowVisible(hwnd) != FALSE));
  obj.Set("is_modal", Napi::Boolean::New(env, owner != nullptr && !IsWindowEnabled(hwnd)));
  obj.Set("is_menu", Napi::Boolean::New(env, wcscmp(cls, L"#32768") == 0));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  obj.Set("process_start_time", Napi::String::New(env, W3ProcessStartTime(pid)));
  auto input = Napi::Object::New(env);
  input.Set("active", Napi::Number::New(env, inActive));
  input.Set("focus", Napi::Number::New(env, inFocus));
  input.Set("capture", Napi::Number::New(env, inCapture));
  input.Set("menu_owner", Napi::Number::New(env, inMenu));
  obj.Set("input", input);
  return obj;
}
static Napi::Value GetForegroundRootWindowId(const Napi::CallbackInfo& info) {
  // [E] 参数被忽略（坏参同值）；前台根窗 GA_ROOT；无前台 → 0 形态由消费方判
  (void)info;
  HWND fg = GetForegroundWindow();
  HWND root = fg ? GetAncestor(fg, GA_ROOT) : nullptr;
  return Napi::Number::New(info.Env(), (double)(uintptr_t)(root ? root : fg));
}
static Napi::Value ResolveRefWindowId(const Napi::Env& env, const Napi::CallbackInfo& info) {
  // getWindowId 与 getDispatchWindowId 共用（[E] 后者抛 getWindowId 同款文案=同链）。
  // 注册表精确匹配先行：rt: ref 的 RuntimeId 段可为负（实测 "42-10033500-4--4179"），
  // '-' 连接序列化后 ParseRef 空段判 null——解析在查找之后仅作兜底。
  if (info.Length() < 1 || !IsStr(info[0]))
    return TypeErrorThrow(env, "getWindowId(ref) expects a string");
  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());
  if (!el) {
    auto ref = ParseRef(info[0].As<Napi::String>().Utf8Value());
    if (!ref) return env.Null();
    el = ResolveRefToElement(*ref);
  }
  if (!el) return env.Null();
  UIA_HWND hwnd = 0;
  el->get_CurrentNativeWindowHandle(&hwnd);
  if (!hwnd) {
    IUIAutomation* uia = GetUia();
    IUIAutomationTreeWalker* walker = nullptr;
    if (uia && SUCCEEDED(uia->get_RawViewWalker(&walker)) && walker) {
      IUIAutomationElement* cur = el;
      cur->AddRef();
      for (int i = 0; i < 256 && cur; i++) {
        IUIAutomationElement* parent = nullptr;
        if (FAILED(walker->GetParentElement(cur, &parent)) || !parent) {
          cur->Release();
          cur = nullptr;
          break;
        }
        cur->Release();
        cur = parent;
        UIA_HWND ph = 0;
        cur->get_CurrentNativeWindowHandle(&ph);
        if (ph) {
          hwnd = ph;
          break;
        }
      }
      if (cur) cur->Release();
      walker->Release();
    }
  }
  el->Release();
  if (hwnd) {
    // W8 真机实测：官方 getDispatchWindowId 与 getWindowId 同返顶层根窗 HWND（GA_ROOT），
    // 保留 RawViewWalker 祖先回溯与 "getWindowId(ref) expects a string" 校验文案。
    HWND root = GetAncestor((HWND)hwnd, GA_ROOT);
    if (root) hwnd = (UIA_HWND)root;
  }
  return hwnd ? Napi::Number::New(env, (double)(uintptr_t)hwnd) : env.Null();
}
static Napi::Value GetDispatchWindowId(const Napi::CallbackInfo& info) {
  return ResolveRefWindowId(info.Env(), info);
}
static Napi::Value RestoreForegroundWindow(const Napi::CallbackInfo& info) {
  // [E] 非数对 → false；坏 hwnd → false。恢复舞 = W1 activateWindow 同族。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1]))
    return Napi::Boolean::New(env, false);
  HWND prev = (HWND)(uintptr_t)(int64_t)info[0].As<Napi::Number>().DoubleValue();
  HWND target = (HWND)(uintptr_t)(int64_t)info[1].As<Napi::Number>().DoubleValue();
  if (!IsWindow(prev) || !IsWindow(target)) return Napi::Boolean::New(env, false);
  if (IsIconic(target)) ShowWindow(target, SW_RESTORE);
  DWORD fg_thread = GetWindowThreadProcessId(GetForegroundWindow(), nullptr);
  DWORD this_thread = GetCurrentThreadId();
  DWORD target_thread = GetWindowThreadProcessId(target, nullptr);
  AttachThreadInput(this_thread, fg_thread, TRUE);
  AttachThreadInput(this_thread, target_thread, TRUE);
  BringWindowToTop(target);
  SetForegroundWindow(target);
  AttachThreadInput(this_thread, target_thread, FALSE);
  AttachThreadInput(this_thread, fg_thread, FALSE);
  return Napi::Boolean::New(env, GetForegroundWindow() == target);
}

// classifyPostMessageDelivery：[E] 坏类型/坏 kind → false；坏 hwnd 数值 →
// {delivery:"deliverable", host:"unknown"}；Chrome_WidgetWin_*/CefBrowser*（UTF-16
// 指纹 [S] 官方窗口类表族）→ {delivery:"dropped", host:"chromium"}；其余 →
// {delivery:"deliverable", host:"unknown"}（wpf/winui3 等细分由 JS 侧 fallback 承载）。
static Napi::Value ClassifyPostMessageDelivery(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsStr(info[1])) return Napi::Boolean::New(env, false);
  static const char* kKinds[] = {"mouse_click", "text_input", "mouse_scroll",
                                 "mouse_move", "key_combo", "keystroke"};
  std::string kind = info[1].As<Napi::String>().Utf8Value();
  bool known = false;
  for (const char* k : kKinds) if (kind == k) { known = true; break; }
  if (!known) return Napi::Boolean::New(env, false);
  HWND hwnd = (HWND)(uintptr_t)(int64_t)info[0].As<Napi::Number>().DoubleValue();
  wchar_t cls[256]{};
  if (hwnd && IsWindow(hwnd)) GetClassNameW(hwnd, cls, 256);
  std::wstring c(cls);
  bool chromium = c.rfind(L"Chrome_WidgetWin_", 0) == 0 || c.rfind(L"CefBrowser", 0) == 0 ||
                  c.rfind(L"yChrome_WidgetWin_", 0) == 0;
  auto obj = Napi::Object::New(env);
  obj.Set("delivery", Napi::String::New(env, chromium ? "dropped" : "deliverable"));
  obj.Set("host", Napi::String::New(env, chromium ? "chromium" : "unknown"));
  return obj;
}

// enumerateSurfacesForFrame：[E] 非双数 → TypeError；坏 hwnd → null；真窗 →
// {surfaces:[presentation_root(+owned 同 pid 面)], independent_candidates:[同 pid
// 未归属窗 ×attribution_failure:no_owner_no_uia_no_menu_state], decorative_summaries:
// [{label:"Class ×N",count,representative_window_id}], filtered:[其余可见窗 ×reason
// 词表 mandatory:invisible/cloaked:1|2/mandatory:no_client/decorative:shadow_owner_form/
// decorative:layered_clickthrough/unattributed_other_exe]}。layer 为官方内部计数
//（[I] 不可导出，探针归一化）。attribution/classification 词表 [S] strings。
struct W3EnumCtx {
  Napi::Env env;
  DWORD rootPid = 0;
  HWND root = nullptr;
  Napi::Array surfaces, candidates, decorative, filtered;
  std::map<std::wstring, int> decorativeCounts;
  std::map<std::wstring, HWND> decorativeReps;
};
static Napi::Value EnumerateSurfacesForFrame(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1]))
    return TypeErrorThrow(env, "enumerateSurfacesForFrame(pid, rootHwnd) expects two numbers");
  DWORD pid = (DWORD)info[0].As<Napi::Number>().Uint32Value();
  HWND root = (HWND)(uintptr_t)(int64_t)info[1].As<Napi::Number>().DoubleValue();
  if (!root || !IsWindow(root)) return env.Null();
  W3EnumCtx ctx{env, pid, root, Napi::Array::New(env, 0), Napi::Array::New(env, 0),
                Napi::Array::New(env, 0), Napi::Array::New(env, 0)};
  // W7 真机实测：layer 为顶层窗口 Z 序层号（可见顶层窗口越靠前层号越大），bounds 去 DWM 阴影。
  // W9 真机实测：官方 layer 为自顶向下 Z 序下标（越靠前越小，如 #32768 弹窗 19 < 根窗 26，
  // 与 win.ts selectCompositePopups 的 popups.sort((a,b)=>b.layer-a.layer) 画家序一致）；
  // owned 弹窗（含 #32768 菜单）surface_kind="owned_popup", relation="owner_chain"。
  std::vector<HWND> zOrder;
  EnumWindows([](HWND h, LPARAM lp) -> BOOL {
    if (IsWindowVisible(h)) ((std::vector<HWND>*)lp)->push_back(h);
    return TRUE;
  }, (LPARAM)&zOrder);
  auto layerOf = [&](HWND h) -> int {
    for (int i = 0; i < (int)zOrder.size(); i++) if (zOrder[i] == h) return i;
    return (int)zOrder.size();
  };
  auto pushSurface = [&](HWND hwnd, const char* surfaceKind, const char* relation) {
    DWORD wpid = 0;
    DWORD wtid = GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{}, title[512]{};
    GetClassNameW(hwnd, cls, 256);
    GetWindowTextW(hwnd, title, 512);
    RECT r = GetExtendedWindowRect(hwnd);
    auto obj = Napi::Object::New(ctx.env);
    obj.Set("window_id", Napi::Number::New(ctx.env, (double)(uintptr_t)hwnd));
    obj.Set("pid", Napi::Number::New(ctx.env, (double)wpid));
    obj.Set("tid", Napi::Number::New(ctx.env, (double)wtid));
    obj.Set("class_name", Napi::String::New(ctx.env, Narrow(cls)));
    obj.Set("title", title[0] ? Napi::Value(Napi::String::New(ctx.env, Narrow(title))) : ctx.env.Null());
    obj.Set("bounds", BoundsArray(ctx.env, r.left, r.top, r.right - r.left, r.bottom - r.top));
    obj.Set("layer", Napi::Number::New(ctx.env, (double)layerOf(hwnd)));
    obj.Set("surface_kind", Napi::String::New(ctx.env, surfaceKind));
    obj.Set("relation", Napi::String::New(ctx.env, relation));
    ctx.surfaces.Set(ctx.surfaces.Length(), obj);
  };
  pushSurface(root, "window", "presentation_root");
  struct OwnedCtx {
    W3EnumCtx* c;
    std::vector<HWND> hits;
  } octx{&ctx, {}};
  EnumWindows([](HWND hwnd, LPARAM lp) -> BOOL {
    auto* oc = (OwnedCtx*)lp;
    if (hwnd == oc->c->root || !IsWindowVisible(hwnd)) return TRUE;
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    if (wpid != oc->c->rootPid) return TRUE;
    // 沿 GW_OWNER 链检查是否归属 root（含多层子菜单/弹窗）
    HWND cur = GetWindow(hwnd, GW_OWNER);
    for (int depth = 0; depth < 8 && cur; depth++) {
      if (cur == oc->c->root) { oc->hits.push_back(hwnd); return TRUE; }
      cur = GetWindow(cur, GW_OWNER);
    }
    return TRUE;
  }, (LPARAM)&octx);
  for (HWND h : octx.hits) pushSurface(h, "owned_popup", "owner_chain");
  // 全窗分类：candidates（同 pid 未归属）/ filtered（词表）/ decorative 汇总
  struct ClassCtx {
    W3EnumCtx* c;
    std::vector<HWND> candidates, filteredInvisible, filteredCloak1, filteredCloak2,
        filteredNoClient, filteredShadow, filteredClickthrough, filteredOther, decorativeOrder;
  } cctx{&ctx};
  EnumWindows([](HWND hwnd, LPARAM lp) -> BOOL {
    auto* cc = (ClassCtx*)lp;
    if (hwnd == cc->c->root) return TRUE;
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    if (GetWindow(hwnd, GW_OWNER) == cc->c->root) return TRUE;
    wchar_t cls[256]{};
    GetClassNameW(hwnd, cls, 256);
    std::wstring c(cls);
    // 判序（[E] 官方 filtered 词表分布推断）：SysShadow 按类名归因（先于可见性
    // ——影子窗可见态不稳）→ invisible → cloaked → no_client → decorative（精确
    // 类名，substring 会撞 TIMER 含 IME 的假阳性）→ layered_clickthrough → other。
    if (c == L"SysShadow") {
      cc->filteredShadow.push_back(hwnd);
      return TRUE;
    }
    bool visible = IsWindowVisible(hwnd) != FALSE;
    RECT r{};
    GetWindowRect(hwnd, &r);
    bool noClient = r.right - r.left <= 0 || r.bottom - r.top <= 0;
    int cloaked = 0;
    using DwmGetWinAttrFn = HRESULT(WINAPI*)(HWND, DWORD, void*, DWORD);
    static DwmGetWinAttrFn dwmFn = []() -> DwmGetWinAttrFn {
      HMODULE m = GetModuleHandleW(L"dwmapi.dll");
      return m ? (DwmGetWinAttrFn)GetProcAddress(m, "DwmGetWindowAttribute") : nullptr;
    }();
    if (dwmFn) dwmFn(hwnd, 14 /*DWMWA_CLOAKED*/, &cloaked, sizeof(cloaked));
    if (!visible) {
      cc->filteredInvisible.push_back(hwnd);
      return TRUE;
    }
    if (cloaked == 1 || cloaked == 2 || cloaked == 3) {
      (cloaked == 1 ? cc->filteredCloak1 : cc->filteredCloak2).push_back(hwnd);
      return TRUE;
    }
    // decorative 类族（[E] 2026-11-11 shadow-hunt 实证集：Qt5151*QWindow* /
    // default_ime* / CEF-OSC-WIDGET / SoPY_Status / ZcodeGhostCursorOverlay /
    // tooltips/MSCTFIME/Default IME/IME；wetype/WeType 非装饰属 invisible）。
    // 分路（[E] 同类族两出路口径）：owner 链归属本帧 → decorative_summaries；
    // 未归属 → filtered reason decorative:shadow_owner_form（先于 no_client——
    // 影子窗矩形常零尺寸，按类名归因优先）。
    bool decorative = c == L"tooltips_class32" || c == L"MSCTFIME UI" ||
                      c == L"Default IME" || c == L"IME" || c == L"SoPY_Status" ||
                      c == L"CEF-OSC-WIDGET" ||
                      c.rfind(L"ZcodeGhostCursorOverlay", 0) == 0 ||
                      c.rfind(L"default_ime", 0) == 0 ||
                      c.rfind(L"Qt51513QWindowTool", 0) == 0 ||
                      c.rfind(L"Qt51519QWindowTool", 0) == 0 ||
                      c.rfind(L"Qt51513QWindowIcon", 0) == 0;
    if (decorative) {
      HWND w = hwnd;
      bool attributed = false;
      while (w) {
        HWND owner = GetWindow(w, GW_OWNER);
        if (!owner) break;
        if (owner == cc->c->root) {
          attributed = true;
          break;
        }
        w = owner;
      }
      if (attributed) {
        cc->c->decorativeCounts[c]++;
        cc->c->decorativeReps.emplace(c, hwnd);
      } else {
        cc->filteredShadow.push_back(hwnd);
      }
      return TRUE;
    }
    if (noClient) {
      cc->filteredNoClient.push_back(hwnd);
      return TRUE;
    }
    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    bool layeredClickthrough = (ex & WS_EX_LAYERED) && (ex & WS_EX_TRANSPARENT);
    if (layeredClickthrough) {
      cc->filteredClickthrough.push_back(hwnd);
      return TRUE;
    }
    if (wpid == cc->c->rootPid) {
      cc->candidates.push_back(hwnd);
    } else {
      cc->filteredOther.push_back(hwnd);
    }
    return TRUE;
  }, (LPARAM)&cctx);
  auto pushCandidate = [&](HWND hwnd) {
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{}, title[512]{};
    GetClassNameW(hwnd, cls, 256);
    GetWindowTextW(hwnd, title, 512);
    RECT r{};
    GetWindowRect(hwnd, &r);
    auto obj = Napi::Object::New(env);
    obj.Set("window_id", Napi::Number::New(env, (double)(uintptr_t)hwnd));
    obj.Set("pid", Napi::Number::New(env, (double)wpid));
    obj.Set("class_name", Napi::String::New(env, Narrow(cls)));
    obj.Set("title", title[0] ? Napi::Value(Napi::String::New(env, Narrow(title))) : env.Null());
    obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
    obj.Set("layer", Napi::Number::New(env, 0));
    obj.Set("attribution_failure", Napi::String::New(env, "no_owner_no_uia_no_menu_state"));
    ctx.candidates.Set(ctx.candidates.Length(), obj);
  };
  for (HWND h : cctx.candidates) pushCandidate(h);
  auto pushFiltered = [&](HWND hwnd, const char* reason) {
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    wchar_t cls[256]{};
    GetClassNameW(hwnd, cls, 256);
    auto obj = Napi::Object::New(env);
    obj.Set("window_id", Napi::Number::New(env, (double)(uintptr_t)hwnd));
    obj.Set("class_name", Napi::String::New(env, Narrow(cls)));
    obj.Set("pid", Napi::Number::New(env, (double)wpid));
    obj.Set("reason", Napi::String::New(env, reason));
    ctx.filtered.Set(ctx.filtered.Length(), obj);
  };
  for (HWND h : cctx.filteredInvisible) pushFiltered(h, "mandatory:invisible");
  for (HWND h : cctx.filteredCloak1) pushFiltered(h, "cloaked:1");
  for (HWND h : cctx.filteredCloak2) pushFiltered(h, "cloaked:2");
  for (HWND h : cctx.filteredNoClient) pushFiltered(h, "mandatory:no_client");
  for (HWND h : cctx.filteredShadow) pushFiltered(h, "decorative:shadow_owner_form");
  for (HWND h : cctx.filteredClickthrough) pushFiltered(h, "decorative:layered_clickthrough");
  for (HWND h : cctx.filteredOther) pushFiltered(h, "unattributed_other_exe");
  for (auto& [cls, count] : ctx.decorativeCounts) {
    auto d = Napi::Object::New(env);
    d.Set("label", Napi::String::New(env, Narrow(cls) + " ×" + std::to_string(count)));
    d.Set("count", Napi::Number::New(env, (double)count));
    d.Set("representative_window_id",
          Napi::Number::New(env, (double)(uintptr_t)ctx.decorativeReps[cls]));
    ctx.decorative.Set(ctx.decorative.Length(), d);
  }
  auto result = Napi::Object::New(env);
  result.Set("surfaces", ctx.surfaces);
  result.Set("independent_candidates", ctx.candidates);
  result.Set("decorative_summaries", ctx.decorative);
  result.Set("filtered", ctx.filtered);
  return result;
}

// —— postMessage 投递 5 面（[E] notepad 探针全 ok/错误码族；TypeError 文案 [S]）——
// 通用：windowId 非有限整数/坏窗 → {ok:false,error:"invalid_target"}（[E] float/0
// 实测）；scroll 无前台门（explorer 后台 ok 实测）；key/char 有前台焦点门（explorer
// 后台 focus_missing / notepad 持焦 ok 实测）；click/drag/scroll 后台可投（同探针）。
// chromium 窗原生层不拒（[E] chrome 直投 ok——JS 层 classify 预滤是唯一闸）。
static Napi::Object W3PmError(Napi::Env env, const char* err) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, false));
  obj.Set("error", Napi::String::New(env, err));
  return obj;
}
static Napi::Object W3PmOk(Napi::Env env) {
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  return obj;
}
static bool W3PmValidWindow(const Napi::CallbackInfo& info, size_t idx, HWND* out) {
  if (idx >= info.Length() || !W3IsFiniteInt(info[idx])) {
    *out = nullptr;
    return false;
  }
  double raw = info[idx].As<Napi::Number>().DoubleValue();
  HWND h = (HWND)(uintptr_t)(int64_t)raw;
  *out = (h && IsWindow(h)) ? h : nullptr;
  return h != nullptr;  // 数值合法（含 0）→ 走 invalid_target；类型坏 → 抛
}
static HWND W3FocusedChildTarget(HWND root) {
  DWORD tid = GetWindowThreadProcessId(root, nullptr);
  GUITHREADINFO gti{};
  gti.cbSize = sizeof(gti);
  if (!GetGUIThreadInfo(tid, &gti) || !gti.hwndFocus) return nullptr;
  HWND f = gti.hwndFocus;
  if (f == root || GetAncestor(f, GA_ROOT) == root) return f;
  return root;
}
static bool W3ThreadHasFocus(HWND hwnd) {
  return W3FocusedChildTarget(hwnd) != nullptr;
}
static HWND W3ChildAtScreenPoint(HWND root, POINT screenPt, POINT* outClientPt) {
  HWND cur = root;
  for (int depth = 0; depth < 16; depth++) {
    POINT cpt = screenPt;
    ScreenToClient(cur, &cpt);
    HWND child = ChildWindowFromPointEx(cur, cpt, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
    if (!child || child == cur) {
      if (outClientPt) *outClientPt = cpt;
      return cur;
    }
    cur = child;
  }
  POINT cpt = screenPt;
  ScreenToClient(cur, &cpt);
  if (outClientPt) *outClientPt = cpt;
  return cur;
}
static Napi::Value PostMessageScrollAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) || !IsNum(info[3]))
    return TypeErrorThrow(env,
                          "postMessageScrollAsync(windowId, pid, direction, amount) expects "
                          "numbers, a direction string, and an amount");
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!W3PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(W3PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  std::string dir = info[2].As<Napi::String>().Utf8Value();
  UINT msg = WM_VSCROLL;
  WPARAM wp = SB_LINEDOWN;
  if (dir == "down") { msg = WM_VSCROLL; wp = SB_LINEDOWN; }
  else if (dir == "up") { msg = WM_VSCROLL; wp = SB_LINEUP; }
  else if (dir == "left") { msg = WM_HSCROLL; wp = SB_LINELEFT; }
  else if (dir == "right") { msg = WM_HSCROLL; wp = SB_LINERIGHT; }
  else {
    deferred.Resolve(W3PmError(env, "invalid_direction"));
    return deferred.Promise();
  }
  HWND target = W3FocusedChildTarget(hwnd);
  if (!target) target = hwnd;
  int amount = (int)info[3].As<Napi::Number>().Int32Value();
  for (int i = 0; i < (amount > 0 ? amount : 1); i++) PostMessageW(target, msg, wp, 0);
  deferred.Resolve(W3PmOk(env));
  return deferred.Promise();
}
static Napi::Value PostMessageKeyAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]))
    return TypeErrorThrow(env,
                          "postMessageKeyAsync(windowId, pid, chord) expects numbers and a string");
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!W3PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(W3PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  HWND target = W3FocusedChildTarget(hwnd);
  if (!target) {
    deferred.Resolve(W3PmError(env, "focus_missing"));
    return deferred.Promise();
  }
  std::string chord = info[2].As<Napi::String>().Utf8Value();
  std::string low;
  low.reserve(chord.size());
  for (unsigned char ch : chord) low.push_back((char)tolower(ch));
  // W9 真机实测：electronInputHandlers.ts 已在 JS 层对组合键拦截 chord_key_state_unreachable，
  // 原生 postMessageKeyAsync 直调（如 "ctrl+v"、"Enter"）取尾键并向聚焦子控件 hwndFocus 投递。
  size_t plus = low.rfind('+');
  bool hasMod = (plus != std::string::npos);
  std::string key = hasMod ? low.substr(plus + 1) : low;
  UINT vk = 0;
  wchar_t charToPost = 0;
  if (key.size() == 1 && isalnum((unsigned char)key[0])) {
    vk = (UINT)toupper((unsigned char)key[0]);
    if (!hasMod) charToPost = (wchar_t)(unsigned char)chord.back();
  } else if (key == "enter" || key == "return") { vk = VK_RETURN; if (!hasMod) charToPost = L'\r'; }
  else if (key == "tab") { vk = VK_TAB; if (!hasMod) charToPost = L'\t'; }
  else if (key == "escape" || key == "esc") vk = VK_ESCAPE;
  else if (key == "space") { vk = VK_SPACE; if (!hasMod) charToPost = L' '; }
  else if (key == "backspace") { vk = VK_BACK; if (!hasMod) charToPost = L'\b'; }
  else if (key == "delete" || key == "del") vk = VK_DELETE;
  else if (key == "insert") vk = VK_INSERT;
  else if (key == "home") vk = VK_HOME;
  else if (key == "end") vk = VK_END;
  else if (key == "pageup") vk = VK_PRIOR;
  else if (key == "pagedown") vk = VK_NEXT;
  else if (key == "up" || key == "arrowup") vk = VK_UP;
  else if (key == "down" || key == "arrowdown") vk = VK_DOWN;
  else if (key == "left" || key == "arrowleft") vk = VK_LEFT;
  else if (key == "right" || key == "arrowright") vk = VK_RIGHT;
  else if (key.size() >= 2 && key[0] == 'f') {
    int fn = atoi(key.c_str() + 1);
    if (fn >= 1 && fn <= 24) vk = VK_F1 + (fn - 1);
  }
  if (!vk) {
    deferred.Resolve(W3PmError(env, "invalid_key"));
    return deferred.Promise();
  }
  UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  LPARAM lpDown = 1 | ((LPARAM)scan << 16);
  LPARAM lpUp = 1 | ((LPARAM)scan << 16) | (1LL << 30) | (1LL << 31);
  // W9b 真机实测：Notepad Edit 直接响应 WM_KEYDOWN(VK_RETURN) 换行，补发 WM_CHAR 会打出两个 \r\n；
  // 仅发 WM_KEYDOWN + WM_KEYUP 才与官方 "Q\r\n" 逐字符一致。
  (void)charToPost;
  PostMessageW(target, WM_KEYDOWN, vk, lpDown);
  PostMessageW(target, WM_KEYUP, vk, lpUp);
  deferred.Resolve(W3PmOk(env));
  return deferred.Promise();
}
static Napi::Value PostMessageCharAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]))
    return TypeErrorThrow(env,
                          "postMessageCharAsync(windowId, pid, text, elementRef?) expects "
                          "numbers and strings");
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!W3PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(W3PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  HWND target = W3FocusedChildTarget(hwnd);
  if (!target) {
    deferred.Resolve(W3PmError(env, "focus_missing"));
    return deferred.Promise();
  }
  std::wstring text = Widen(info[2].As<Napi::String>().Utf8Value());
  for (wchar_t ch : text) PostMessageW(target, WM_CHAR, (WPARAM)ch, 1);
  deferred.Resolve(W3PmOk(env));
  return deferred.Promise();
}
static Napi::Value PostMessageClickAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3]) || !IsStr(info[4]) || !IsNum(info[5]))
    return TypeErrorThrow(env,
                          "postMessageClickAsync(windowId, pid, x, y, button, clicks) expects "
                          "numbers, a button string, and a click count");
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!W3PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(W3PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  LONG x = (LONG)info[2].As<Napi::Number>().Int32Value();
  LONG y = (LONG)info[3].As<Napi::Number>().Int32Value();
  std::string button = info[4].As<Napi::String>().Utf8Value();
  int clicks = (int)info[5].As<Napi::Number>().Int32Value();
  UINT down = button == "right" ? WM_RBUTTONDOWN : WM_LBUTTONDOWN;
  UINT up = button == "right" ? WM_RBUTTONUP : WM_LBUTTONUP;
  // W9：经 ChildWindowFromPointEx 递归命中子控件并转为子控件客户区坐标投递。
  POINT p{};
  HWND target = W3ChildAtScreenPoint(hwnd, POINT{x, y}, &p);
  LPARAM lp = MAKELPARAM(p.x, p.y);
  WPARAM downW = button == "right" ? MK_RBUTTON : MK_LBUTTON;
  for (int i = 0; i < (clicks > 0 ? clicks : 1); i++) {
    PostMessageW(target, down, downW, lp);
    PostMessageW(target, up, 0, lp);
  }
  deferred.Resolve(W3PmOk(env));
  return deferred.Promise();
}
static Napi::Value PostMessageDragAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 6 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) ||
      !IsNum(info[3]) || !IsNum(info[4]) || !IsNum(info[5]))
    return TypeErrorThrow(env,
                          "postMessageDragAsync(windowId, pid, fromX, fromY, toX, toY) expects "
                          "numbers");
  auto deferred = Napi::Promise::Deferred::New(env);
  HWND hwnd = nullptr;
  if (!W3PmValidWindow(info, 0, &hwnd) || !hwnd) {
    deferred.Resolve(W3PmError(env, "invalid_target"));
    return deferred.Promise();
  }
  POINT from{(LONG)info[2].As<Napi::Number>().Int32Value(),
             (LONG)info[3].As<Napi::Number>().Int32Value()};
  POINT to{(LONG)info[4].As<Napi::Number>().Int32Value(),
           (LONG)info[5].As<Napi::Number>().Int32Value()};
  POINT cFrom{};
  HWND target = W3ChildAtScreenPoint(hwnd, from, &cFrom);
  POINT cTo = to;
  ScreenToClient(target, &cTo);
  PostMessageW(target, WM_MOUSEMOVE, MK_LBUTTON, MAKELPARAM(cFrom.x, cFrom.y));
  PostMessageW(target, WM_LBUTTONDOWN, MK_LBUTTON, MAKELPARAM(cFrom.x, cFrom.y));
  int steps = 8;
  for (int i = 1; i <= steps; i++) {
    LONG x = cFrom.x + (cTo.x - cFrom.x) * i / steps;
    LONG y = cFrom.y + (cTo.y - cFrom.y) * i / steps;
    PostMessageW(target, WM_MOUSEMOVE, MK_LBUTTON, MAKELPARAM(x, y));
  }
  PostMessageW(target, WM_LBUTTONUP, 0, MAKELPARAM(cTo.x, cTo.y));
  deferred.Resolve(W3PmOk(env));
  return deferred.Promise();
}

// —— UIA 模式梯 4 面 + 元素句柄对 ——
// winAxElementFromToken：[E] 非 string → TypeError；"ptr:<pid>:<HEX64>" 原生指针
// 形态；rt: 注册表 ref 亦可解析；未知 → {ok:false, reason:"token_unknown"}；
// 成功 {ok:true, element:BigInt(指针)}。winAxElementRelease：成功 true/坏参 false。
static bool W3ParsePtrRef(const std::string& ref, uintptr_t* out) {
  if (ref.compare(0, 4, "ptr:") != 0) return false;
  size_t c1 = ref.find(':', 4);
  if (c1 == std::string::npos) return false;
  std::string hex = ref.substr(c1 + 1);
  if (hex.empty()) return false;
  for (char ch : hex)
    if (!isxdigit((unsigned char)ch)) return false;
  *out = (uintptr_t)strtoull(hex.c_str(), nullptr, 16);
  return *out != 0;
}
static Napi::Value WinAxElementFromToken(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0]))
    return TypeErrorThrow(env, "winAxElementFromToken(ref) expects a string");
  std::string ref = info[0].As<Napi::String>().Utf8Value();
  uintptr_t ptr = 0;
  if (W3ParsePtrRef(ref, &ptr)) {
    // [E] 任意 hex（如 "ptr:0:DEADBEEF"）→ token_unknown：ptr: 形态须指向
    // 元素注册表内在场指针（活性校验），不接受裸十六进制。
    IUIAutomationElement* live = nullptr;
    {
      std::lock_guard<std::mutex> lock(g_element_map_mutex);
      for (auto& [k, v] : g_element_map) {
        if ((uintptr_t)v == ptr) {
          live = v;
          break;
        }
      }
    }
    if (live) {
      live->AddRef();  // token 持专有引用：winAxElementRelease 消费本引用
      auto obj = Napi::Object::New(env);
      obj.Set("ok", Napi::Boolean::New(env, true));
      obj.Set("element", Napi::BigInt::New(env, (uint64_t)ptr));
      return obj;
    }
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("reason", Napi::String::New(env, "token_unknown"));
    return obj;
  }
  IUIAutomationElement* el = LookupElementRef(ref);
  if (!el) {
    auto pr = ParseRef(ref);
    if (pr) el = ResolveRefToElement(*pr);
  }
  if (!el) {
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("reason", Napi::String::New(env, "token_unknown"));
    return obj;
  }
  // lookup 的 AddRef 引用即 token 所有权：移交（winAxElementRelease 消费）；
  // 就地 Release 会与 Release 面双重释放打穿注册表引用（实测 0xC0000374）。
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("element", Napi::BigInt::New(env, (uint64_t)(uintptr_t)el));
  return obj;
}
static Napi::Value WinAxElementRelease(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBigInt()) return Napi::Boolean::New(env, false);
  bool lossy = false;
  uint64_t raw = info[0].As<Napi::BigInt>().Uint64Value(&lossy);
  auto* el = (IUIAutomationElement*)(uintptr_t)raw;
  if (!el) return Napi::Boolean::New(env, false);
  el->Release();
  return Napi::Boolean::New(env, true);
}
static Napi::Value ElementValueReadAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsBigInt() || !IsNum(info[1]))
    return TypeErrorThrow(env, "elementValueReadAsync(elementRef, hostWindowId) expects a bigint and a number");
  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = (IUIAutomationElement*)(uintptr_t)info[0].As<Napi::BigInt>().Uint64Value(&lossy);
  auto result = Napi::Object::New(env);
  if (!el) {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("value", env.Null());
    deferred.Resolve(result);
    return deferred.Promise();
  }
  IUIAutomationValuePattern* vp = nullptr;
  std::wstring value;
  bool ok = false;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId,
                                        __uuidof(IUIAutomationValuePattern), (void**)&vp)) && vp) {
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v))) {
      value = v ? v : L"";
      ok = true;
      if (v) SysFreeString(v);
    }
    vp->Release();
  }
  result.Set("ok", Napi::Boolean::New(env, ok));
  result.Set("value", ok ? Napi::Value(Napi::String::New(env, Narrow(value))) : env.Null());
  deferred.Resolve(result);
  return deferred.Promise();
}
static Napi::Value SetValueReadbackAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2]))
    return TypeErrorThrow(env,
                          "setValueReadbackAsync(elementRef, hostWindowId, value) expects a "
                          "bigint, a number, and a string");
  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = (IUIAutomationElement*)(uintptr_t)info[0].As<Napi::BigInt>().Uint64Value(&lossy);
  std::wstring value = Widen(info[2].As<Napi::String>().Utf8Value());
  // before 读
  std::wstring before;
  bool hasBefore = false;
  IUIAutomationValuePattern* vp = nullptr;
  if (el && SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId,
                                              __uuidof(IUIAutomationValuePattern), (void**)&vp)) && vp) {
    BSTR v = nullptr;
    if (SUCCEEDED(vp->get_CurrentValue(&v))) {
      before = v ? v : L"";
      hasBefore = true;
      if (v) SysFreeString(v);
    }
    // 写
    BSTR b = SysAllocStringLen(value.data(), (UINT)value.size());
    HRESULT writeHr = vp->SetValue(b);
    SysFreeString(b);
    vp->Release();
    auto result = Napi::Object::New(env);
    bool writeOk = SUCCEEDED(writeHr);
    std::wstring after;
    if (writeOk && SUCCEEDED(el->GetCurrentPatternAs(UIA_ValuePatternId,
                                           __uuidof(IUIAutomationValuePattern), (void**)&vp)) && vp) {
      BSTR v2 = nullptr;
      if (SUCCEEDED(vp->get_CurrentValue(&v2))) {
        after = v2 ? v2 : L"";
        if (v2) SysFreeString(v2);
      }
      vp->Release();
    }
    result.Set("ok", Napi::Boolean::New(env, true));
    result.Set("writeOk", Napi::Boolean::New(env, writeOk));
    result.Set("path", Napi::String::New(env, "ax"));
    result.Set("focus_unchanged", Napi::Boolean::New(env, true));  // [I] 焦点守卫（写路径不迁焦）
    result.Set("dispatch_status", Napi::String::New(env, writeOk ? "sent" : "not_sent"));
    result.Set("before", hasBefore ? Napi::Value(Napi::String::New(env, Narrow(before))) : env.Null());
    result.Set("after", writeOk ? Napi::Value(Napi::String::New(env, Narrow(after))) : env.Null());
    deferred.Resolve(result);
    return deferred.Promise();
  }
  // 无 Value 模式 → ok:false readback_job_unavailable 形态
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, false));
  result.Set("writeOk", Napi::Boolean::New(env, false));
  result.Set("path", Napi::String::New(env, "ax"));
  result.Set("focus_unchanged", Napi::Boolean::New(env, true));
  result.Set("dispatch_status", Napi::String::New(env, "not_sent"));
  result.Set("before", env.Null());
  result.Set("after", env.Null());
  deferred.Resolve(result);
  return deferred.Promise();
}
static Napi::Value ElementPatternCallAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsBigInt() || !IsNum(info[1]) || !IsStr(info[2]))
    return TypeErrorThrow(env,
                          "elementPatternCallAsync(elementRef, hostWindowId, pattern) expects "
                          "a bigint, a number, and a pattern string");
  std::string pattern = info[2].As<Napi::String>().Utf8Value();
  // [E] 未知 pattern 名 → 字面 false（非对象）
  static const char* kPatterns[] = {"invoke", "invoke_double", "expand", "toggle", "select", "legacy"};
  bool known = false;
  for (const char* p : kPatterns) if (pattern == p) { known = true; break; }
  if (!known) return Napi::Boolean::New(env, false);
  auto deferred = Napi::Promise::Deferred::New(env);
  bool lossy = false;
  auto* el = (IUIAutomationElement*)(uintptr_t)info[0].As<Napi::BigInt>().Uint64Value(&lossy);
  auto result = Napi::Object::New(env);
  // W7 真机实测：支持全部 6 个 UIA 模式；元素缺少该模式时返回 {ok:false, result:"miss", pattern_absent:true}。
  bool foundPattern = false;
  bool invokedOk = false;
  if (el) {
    if (pattern == "invoke" || pattern == "invoke_double") {
      IUIAutomationInvokePattern* ip = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern), (void**)&ip)) && ip) {
        foundPattern = true;
        HRESULT hr = ip->Invoke();
        if (SUCCEEDED(hr) && pattern == "invoke_double") hr = ip->Invoke();
        invokedOk = SUCCEEDED(hr);
        ip->Release();
      }
    } else if (pattern == "expand") {
      IUIAutomationExpandCollapsePattern* ep = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ExpandCollapsePatternId, __uuidof(IUIAutomationExpandCollapsePattern), (void**)&ep)) && ep) {
        foundPattern = true;
        invokedOk = SUCCEEDED(ep->Expand());
        ep->Release();
      }
    } else if (pattern == "toggle") {
      IUIAutomationTogglePattern* tp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern), (void**)&tp)) && tp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(tp->Toggle());
        tp->Release();
      }
    } else if (pattern == "select") {
      IUIAutomationSelectionItemPattern* sp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_SelectionItemPatternId, __uuidof(IUIAutomationSelectionItemPattern), (void**)&sp)) && sp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(sp->Select());
        sp->Release();
      }
    } else if (pattern == "legacy") {
      IUIAutomationLegacyIAccessiblePattern* lp = nullptr;
      if (SUCCEEDED(el->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId, __uuidof(IUIAutomationLegacyIAccessiblePattern), (void**)&lp)) && lp) {
        foundPattern = true;
        invokedOk = SUCCEEDED(lp->DoDefaultAction());
        lp->Release();
      }
    }
  }
  if (!foundPattern) {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("result", Napi::String::New(env, "miss"));
    result.Set("pattern_absent", Napi::Boolean::New(env, true));
  } else {
    result.Set("ok", Napi::Boolean::New(env, invokedOk));
    result.Set("result", Napi::String::New(env, invokedOk ? "invoked" : "unavailable"));
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
  }
  deferred.Resolve(result);
  return deferred.Promise();
}
static Napi::Value HitTestInvokeAtPointAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsNum(info[2]) || !IsNum(info[3]))
    return TypeErrorThrow(env, "hitTestInvokeAtPointAsync(windowId, pid, x, y) expects numbers");
  auto deferred = Napi::Promise::Deferred::New(env);
  POINT p{(LONG)info[2].As<Napi::Number>().Int32Value(),
          (LONG)info[3].As<Napi::Number>().Int32Value()};
  auto result = Napi::Object::New(env);
  IUIAutomation* uia = GetUia();
  IUIAutomationElement* el = nullptr;
  if (uia && SUCCEEDED(uia->ElementFromPoint(p, &el)) && el) {
    IUIAutomationInvokePattern* ip = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId,
                                          __uuidof(IUIAutomationInvokePattern), (void**)&ip)) && ip) {
      ip->Invoke();
      ip->Release();
      result.Set("ok", Napi::Boolean::New(env, true));
      result.Set("result", Napi::String::New(env, "invoked"));
    } else {
      result.Set("ok", Napi::Boolean::New(env, false));
      result.Set("result", Napi::String::New(env, "miss"));
    }
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
    el->Release();
  } else {
    result.Set("ok", Napi::Boolean::New(env, false));
    result.Set("result", Napi::String::New(env, "miss"));
    result.Set("pattern_absent", Napi::Boolean::New(env, false));
  }
  deferred.Resolve(result);
  return deferred.Promise();
}

// —— 杂项 7 面 ——
static Napi::Value ScrollElement(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // [E] 非串 ref/坏 direction → {ok:false,axError:"illegal_argument"}（不抛）；
  // 无 ScrollItem 模式 → {ok:false,axError:"action_unsupported"}
  if (info.Length() < 3 || !IsStr(info[0]) || !IsStr(info[1]) || !IsNum(info[2]))
    return AxErrorResult(env, "illegal_argument");
  std::string dir = info[1].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right")
    return AxErrorResult(env, "illegal_argument");
  // 注册表先行（负 RuntimeId 段 rt: ref 同 ResolveRefWindowId 注）
  IUIAutomationElement* el = LookupElementRef(info[0].As<Napi::String>().Utf8Value());
  if (!el) {
    auto pr = ParseRef(info[0].As<Napi::String>().Utf8Value());
    if (!pr) return AxErrorResult(env, "invalid_element");
    el = ResolveRefToElement(*pr);
  }
  if (!el) return AxErrorResult(env, "invalid_element");
  // W9 真机实测：优先走 IUIAutomationScrollPattern::Scroll（可滚动容器/记事本 Edit），
  // 不可滚或无 ScrollPattern 时回退 ScrollItemPattern::ScrollIntoView()。
  int amount = (int)info[2].As<Napi::Number>().Int32Value();
  if (amount <= 0) amount = 1;
  if (amount > 50) amount = 50;
  Napi::Value result;
  bool done = false;
  IUIAutomationScrollPattern* scrollPat = nullptr;
  if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollPatternId,
                                        __uuidof(IUIAutomationScrollPattern), (void**)&scrollPat)) && scrollPat) {
    BOOL canScroll = FALSE;
    ScrollAmount hAmt = ScrollAmount_NoAmount, vAmt = ScrollAmount_NoAmount;
    if (dir == "up") { scrollPat->get_CurrentVerticallyScrollable(&canScroll); vAmt = ScrollAmount_SmallDecrement; }
    else if (dir == "down") { scrollPat->get_CurrentVerticallyScrollable(&canScroll); vAmt = ScrollAmount_SmallIncrement; }
    else if (dir == "left") { scrollPat->get_CurrentHorizontallyScrollable(&canScroll); hAmt = ScrollAmount_SmallDecrement; }
    else if (dir == "right") { scrollPat->get_CurrentHorizontallyScrollable(&canScroll); hAmt = ScrollAmount_SmallIncrement; }
    if (canScroll) {
      HRESULT hr = S_OK;
      for (int i = 0; i < amount; i++) {
        hr = scrollPat->Scroll(hAmt, vAmt);
        if (FAILED(hr)) break;
      }
      if (SUCCEEDED(hr)) { result = OkResult(env); done = true; }
    }
    scrollPat->Release();
  }
  if (!done) {
    IUIAutomationScrollItemPattern* sp = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_ScrollItemPatternId,
                                          __uuidof(IUIAutomationScrollItemPattern), (void**)&sp)) && sp) {
      sp->ScrollIntoView();
      sp->Release();
      result = OkResult(env);
    } else {
      result = AxErrorResult(env, "action_unsupported");
    }
  }
  el->Release();
  return result;
}
static Napi::Value InvokeAcceleratorAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]))
    return TypeErrorThrow(env,
                          "invokeAcceleratorAsync(windowId, pid, chord) expects numbers and a string");
  auto deferred = Napi::Promise::Deferred::New(env);
  // [E] 非 winui3 宿主 → {ok:false,result:"miss",pattern_absent:false}
  //（加速器注册表命中需宿主加速器表，跨进程 TranslateAccelerator 不可达 → miss）
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, false));
  result.Set("result", Napi::String::New(env, "miss"));
  result.Set("pattern_absent", Napi::Boolean::New(env, false));
  deferred.Resolve(result);
  return deferred.Promise();
}
static Napi::Value CaptureWindowPngCompositeAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  // [E] 官方本机探针全形态（含坏 shape）→ {ok:false,error:"invalid_target"}（不抛）；
  // 管线 = WinRT Graphics.Capture（与官方同机制；本上下文不可用即同形失败）
  auto fail = [&]() {
    auto obj = Napi::Object::New(env);
    obj.Set("ok", Napi::Boolean::New(env, false));
    obj.Set("error", Napi::String::New(env, "invalid_target"));
    deferred.Resolve(obj);
  };
  if (info.Length() < 1 || !info[0].IsObject()) {
    fail();
    return deferred.Promise();
  }
  Napi::Object payload = info[0].As<Napi::Object>();
  Napi::Value rootV = payload.Get("root");
  if (!rootV.IsObject()) {
    fail();
    return deferred.Promise();
  }
  Napi::Object root = rootV.As<Napi::Object>();
  Napi::Value widV = root.Get("windowId");
  if (!widV.IsNumber()) {
    fail();
    return deferred.Promise();
  }
  HWND hwnd = (HWND)(uintptr_t)(int64_t)widV.As<Napi::Number>().DoubleValue();
  if (!hwnd || !IsWindow(hwnd)) {
    fail();
    return deferred.Promise();
  }
  // [E] 2026-11-11 判别探针：root.expectedBounds 缺席 → invalid_target；在场且与
  // 当前窗矩形精确一致（前台根窗+新界实测 ok:true PNG）→ 管线捕获；pid 一并核验。
  Napi::Value boundsV = root.Get("expectedBounds");
  bool boundsOk = false;
  if (boundsV.IsArray() && boundsV.As<Napi::Array>().Length() == 4) {
    auto arr = boundsV.As<Napi::Array>();
    bool allNum = true;
    double bv[4]{};
    for (uint32_t i = 0; i < 4; i++) {
      Napi::Value e = arr.Get(i);
      if (!e.IsNumber()) { allNum = false; break; }
      bv[i] = e.As<Napi::Number>().DoubleValue();
    }
    if (allNum) {
      RECT r = GetExtendedWindowRect(hwnd);
      boundsOk = bv[0] == r.left && bv[1] == r.top &&
                 bv[2] == (r.right - r.left) && bv[3] == (r.bottom - r.top);
    }
  }
  Napi::Value pidV = root.Get("pid");
  DWORD wantPid = pidV.IsNumber() ? (DWORD)pidV.As<Napi::Number>().Uint32Value() : 0;
  DWORD realPid = 0;
  GetWindowThreadProcessId(hwnd, &realPid);
  if (!boundsOk || (wantPid && realPid != wantPid)) {
    fail();
    return deferred.Promise();
  }
  auto png = CaptureViaGraphicsCapture(hwnd, nullptr);
  if (!png) {
    fail();
    return deferred.Promise();
  }
  // [E] 官方成功封套 8 键：{ok,format:"png",data:Buffer,width,height,bounds[x,y,w,h],
  // captured:[根面条目],gaps:[]}（fgRoot+精确新界实测；captured/gaps 条目形态 [I] 最小面）
  RECT r = GetExtendedWindowRect(hwnd);
  auto obj = Napi::Object::New(env);
  obj.Set("ok", Napi::Boolean::New(env, true));
  obj.Set("format", Napi::String::New(env, "png"));
  obj.Set("data", PngBuffer(env, *png));
  obj.Set("width", Napi::Number::New(env, (double)(r.right - r.left)));
  obj.Set("height", Napi::Number::New(env, (double)(r.bottom - r.top)));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  auto captured = Napi::Array::New(env, 1);
  auto rootEntry = Napi::Object::New(env);
  rootEntry.Set("window_id", Napi::Number::New(env, (double)(uintptr_t)hwnd));
  rootEntry.Set("pid", Napi::Number::New(env, (double)realPid));
  wchar_t rootImg[1024]{};
  {
    HANDLE hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, realPid);
    if (hp) {
      DWORD nn = 1024;
      if (!QueryFullProcessImageNameW(hp, 0, rootImg, &nn)) rootImg[0] = 0;
      CloseHandle(hp);
    }
  }
  rootEntry.Set("owner_bundle_id", Napi::String::New(env, Narrow(rootImg)));
  rootEntry.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  captured.Set((uint32_t)0, rootEntry);
  obj.Set("captured", captured);
  obj.Set("gaps", Napi::Array::New(env, 0));
  deferred.Resolve(obj);
  return deferred.Promise();
}
static Napi::Value ClickAtPointAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // [E][S] 校验复用同步 clickAtPoint 文案；≤5 参 → SendInput 前台点击 → true；
  // 6-7 参带 pid/windowId → 点击后验证前台根窗==期望窗（不匹配 false——
  // packaged notepad 外壳宿主形态实测 false）。
  if (info.Length() < 4 || !IsNum(info[0]) || !IsNum(info[1]) || !IsStr(info[2]) ||
      !IsNum(info[3]) ||
      (info.Length() >= 5 && !(info[4].IsString() || info[4].IsNull() || info[4].IsUndefined())))
    return TypeErrorThrow(env,
                          "clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, "
                          "a button string, a click count, and an optional modifiers chord");
  auto deferred = Napi::Promise::Deferred::New(env);
  LONG x = (LONG)info[0].As<Napi::Number>().Int32Value();
  LONG y = (LONG)info[1].As<Napi::Number>().Int32Value();
  std::string button = info[2].As<Napi::String>().Utf8Value();
  int clicks = (int)info[3].As<Napi::Number>().Int32Value();
  // SendInput 绝对坐标点击（与基础 clickAtPoint 同族机制）
  DWORD downFlag = button == "right" ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN;
  DWORD upFlag = button == "right" ? MOUSEEVENTF_RIGHTUP : MOUSEEVENTF_LEFTUP;
  auto sendAt = [&](DWORD flags) {
    INPUT in{};
    in.type = INPUT_MOUSE;
    in.mi.dx = x * ((GetSystemMetrics(SM_CXSCREEN) > 0 ? 65535 / GetSystemMetrics(SM_CXSCREEN) : 1));
    in.mi.dy = y * ((GetSystemMetrics(SM_CYSCREEN) > 0 ? 65535 / GetSystemMetrics(SM_CYSCREEN) : 1));
    in.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE | flags;
    SendInput(1, &in, sizeof(INPUT));
  };
  sendAt(0);
  for (int i = 0; i < (clicks > 0 ? clicks : 1); i++) {
    sendAt(downFlag);
    sendAt(upFlag);
  }
  bool ok = true;
  if (info.Length() >= 7 && IsNum(info[6])) {
    HWND expected = (HWND)(uintptr_t)(int64_t)info[6].As<Napi::Number>().DoubleValue();
    HWND fgRoot = GetAncestor(GetForegroundWindow(), GA_ROOT);
    ok = expected && fgRoot == expected;
  }
  deferred.Resolve(Napi::Boolean::New(env, ok));
  return deferred.Promise();
}
static Napi::Value TypeTextGlobalAsync(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsStr(info[0]))
    return TypeErrorThrow(env, "typeTextGlobalAsync(text) expects a string");
  auto deferred = Napi::Promise::Deferred::New(env);
  std::wstring text = Widen(info[0].As<Napi::String>().Utf8Value());
  // SendInput unicode 串（与 typeTextGlobal 同族；[E] {ok,sent,total}）
  int sent = 0;
  std::vector<INPUT> inputs;
  for (wchar_t ch : text) {
    INPUT in{};
    in.type = INPUT_KEYBOARD;
    in.ki.wScan = ch;
    in.ki.dwFlags = KEYEVENTF_UNICODE;
    inputs.push_back(in);
    INPUT up = in;
    up.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
    inputs.push_back(up);
  }
  if (!inputs.empty()) sent = (int)(SendInput((UINT)inputs.size(), inputs.data(), sizeof(INPUT)) / 2);
  auto result = Napi::Object::New(env);
  result.Set("ok", Napi::Boolean::New(env, sent == (int)text.size()));
  result.Set("sent", Napi::Number::New(env, (double)sent));
  result.Set("total", Napi::Number::New(env, (double)text.size()));
  deferred.Resolve(result);
  return deferred.Promise();
}
'''


W4_IMPL = r"""
// —— windowsOperationScene（97 面；parity-native 揭出，W4 收口）——
// [E] 官方 0.6.5 探针（2026-11-11）：(rootHwnd, hostHwnd[, elementRef, x, y]) →
// 11 键封套 {root, host, producer_id, monitor_ready:true, mutation_sequence:0,
// external_input_sequence:0, input_monitor_counters{own,other_injected,unmarked,
// truncated_tag}, input{4}, root_input{4}, input_roots:{}, windows:[pid 全部顶层窗
//（含不可见）]}；窗条目 11 键 {window_id,pid,tid,root_window_id,owner_window_id,
// bundle_id,window_generation,visible,bounds,process_start_time,decorative:false}；
// 坏参/坏窗/非数 → null（不抛）。JS 消费面 :20217 readWindowsOperationScene
//（初始 5 参调用→enumerate 存在时 2 参复询）/:25687/:29847/:32055——本面在场即
// 激活 win.ts 投递/菜单机械的 scene 源。
static Napi::Object W4WindowEntry(Napi::Env env, HWND hwnd) {
  DWORD pid = 0;
  DWORD tid = GetWindowThreadProcessId(hwnd, &pid);
  HWND root = GetAncestor(hwnd, GA_ROOT);
  HWND owner = GetWindow(hwnd, GW_OWNER);
  wchar_t img[1024]{};
  {
    HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (h) {
      DWORD n = 1024;
      if (!QueryFullProcessImageNameW(h, 0, img, &n)) img[0] = 0;
      CloseHandle(h);
    }
  }
  RECT r{};
  GetWindowRect(hwnd, &r);
  auto obj = Napi::Object::New(env);
  obj.Set("window_id", Napi::Number::New(env, (double)(uintptr_t)hwnd));
  obj.Set("pid", Napi::Number::New(env, (double)pid));
  obj.Set("tid", Napi::Number::New(env, (double)tid));
  obj.Set("root_window_id", Napi::Number::New(env, (double)(uintptr_t)(root ? root : hwnd)));
  obj.Set("owner_window_id", Napi::Number::New(env, (double)(uintptr_t)(owner ? owner : 0)));
  obj.Set("bundle_id", Napi::String::New(env, Narrow(img)));
  obj.Set("window_generation", Napi::Number::New(env, W3WindowGeneration(hwnd)));
  obj.Set("visible", Napi::Boolean::New(env, IsWindowVisible(hwnd) != FALSE));
  obj.Set("bounds", BoundsArray(env, r.left, r.top, r.right - r.left, r.bottom - r.top));
  obj.Set("process_start_time", Napi::String::New(env, W3ProcessStartTime(pid)));
  obj.Set("decorative", Napi::Boolean::New(env, false));
  return obj;
}
static Napi::Value WindowsOperationScene(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsNum(info[0]) || !IsNum(info[1])) return env.Null();
  HWND root = (HWND)(uintptr_t)(int64_t)info[0].As<Napi::Number>().DoubleValue();
  HWND host = (HWND)(uintptr_t)(int64_t)info[1].As<Napi::Number>().DoubleValue();
  if (!root || !IsWindow(root) || !host || !IsWindow(host)) return env.Null();
  DWORD rootPid = 0;
  GetWindowThreadProcessId(root, &rootPid);
  auto r = Napi::Object::New(env);
  r.Set("root", W4WindowEntry(env, root));
  r.Set("host", W4WindowEntry(env, host));
  r.Set("producer_id", Napi::String::New(env, W3ProducerId()));
  r.Set("monitor_ready", Napi::Boolean::New(env, true));
  r.Set("mutation_sequence", Napi::Number::New(env, 0));
  r.Set("external_input_sequence", Napi::Number::New(env, 0));
  auto imc = Napi::Object::New(env);
  imc.Set("own", Napi::Number::New(env, 0));
  imc.Set("other_injected", Napi::Number::New(env, 0));
  imc.Set("unmarked", Napi::Number::New(env, 0));
  imc.Set("truncated_tag", Napi::Number::New(env, 0));
  r.Set("input_monitor_counters", imc);
  auto mkInput = [&]() {
    auto in = Napi::Object::New(env);
    in.Set("active", Napi::Number::New(env, 0));
    in.Set("focus", Napi::Number::New(env, 0));
    in.Set("capture", Napi::Number::New(env, 0));
    in.Set("menu_owner", Napi::Number::New(env, 0));
    return in;
  };
  r.Set("input", mkInput());
  r.Set("root_input", mkInput());
  r.Set("input_roots", Napi::Object::New(env));
  // windows：root pid 的全部顶层窗（[E] 官方集合含 visible:false 条目——无可见性滤）
  struct W4WinCtx {
    DWORD pid;
    std::vector<HWND> hits;
  } wctx{rootPid, {}};
  EnumWindows([](HWND hwnd, LPARAM lp) -> BOOL {
    auto* c = (W4WinCtx*)lp;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == c->pid) c->hits.push_back(hwnd);
    return TRUE;
  }, (LPARAM)&wctx);
  auto windows = Napi::Array::New(env, wctx.hits.size());
  for (size_t i = 0; i < wctx.hits.size(); i++)
    windows.Set((uint32_t)i, W4WindowEntry(env, wctx.hits[i]));
  r.Set("windows", windows);
  return r;
}
"""

# 机器管理实现块逐批拼接：W1/W2 已收；W3 批在此追加（保持批内序）。
MANAGED_IMPL_PARTS = [
    ("W1 追赶批（3 面）——行为锚=官方 0.6.5 addon fresh-process 探针 2026-11-10", W1_IMPL),
    ("W2 批（mac 血统 22 面）——行为锚=官方 0.6.5 addon fresh-process 探针 2026-11-11", W2_IMPL),
    ("W3 批（win 专属 22 面）——行为锚=官方 0.6.5 addon fresh-process 探针 2026-11-11"
     "（TypeError 文案 [S] strings；layer/decorative 词表 [S]+[E]；机制级对齐，"
     "[I] 项见各函数注释）", W3_IMPL),
    ("W4 收口批（parity-native 基面差距）——windowsOperationScene 97 面 + 四锁区补丁"
     "（probeWindows/listApplications 键形与滤集/ref :generation: 尾标）", W4_IMPL),
]


def _w2_palette_lines():
    # ghost-shared-constants.json palette.rgb → C++ 逐色 Set 行（单一出处注入）
    rgb = GHOST_SHARED["palette"]["rgb"]
    assert len(rgb) == 11, f"palette.rgb 非唯一 11 色（{len(rgb)}）"
    lines = []
    for i, c in enumerate(rgb):
        lines.append(
            "  {\n"
            f"    auto c{i} = Napi::Object::New(env);\n"
            f'    c{i}.Set("r", Napi::Number::New(env, {c[0]}));\n'
            f'    c{i}.Set("g", Napi::Number::New(env, {c[1]}));\n'
            f'    c{i}.Set("b", Napi::Number::New(env, {c[2]}));\n'
            f'    pal.Set("{i}", c{i});\n'
            "  }"
        )
    return "\n".join(lines)


def _w2_sample_agent3():
    # StableSessionIndex("agent-3")：agent-N 尾数规则 (3-1)%11=2 → palette[2]
    #（与官方 win selftest 输出逐值一致，[E] 2026-11-11）
    idx = (3 - 1) % 11
    c = GHOST_SHARED["palette"]["rgb"][idx]
    return (
        "  {\n"
        "    auto a3 = Napi::Object::New(env);\n"
        f'    a3.Set("r", Napi::Number::New(env, {c[0]}));\n'
        f'    a3.Set("g", Napi::Number::New(env, {c[1]}));\n'
        f'    a3.Set("b", Napi::Number::New(env, {c[2]}));\n'
        '    samples.Set("agent-3", a3);\n'
        "  }"
    )


def managed_block():
    parts = []
    for title, code in MANAGED_IMPL_PARTS:
        if not code.rstrip():
            continue
        parts.append(f"// —— {title}\n" + code.rstrip("\n") + "\n")
    if not parts:
        return ""
    body = "\n".join(parts)
    body = body.replace("@@W2_GHOST_PALETTE_RGB@@", _w2_palette_lines())
    body = body.replace("@@W2_GHOST_PALETTE_SAMPLE_AGENT3@@", _w2_sample_agent3())
    if "@@" in body:
        fail(f"实现块存在未消费占位符：{sorted(set(__import__('re').findall(r'@@[A-Z0-9_]+@@', body)))}")
    # 块 = BEGIN 行 + 各批段 + END 行（各含行尾 \n）。前体自带尾空行，故 END 后
    # 不再补空行——strip_managed 剥离 [BEGIN 行首, END 行尾] 后恰还原
    # precursor+middle 锁区字节，二轮解析与 --verify 才闭环。
    return (MANAGED_BEGIN + "\n" + body + MANAGED_END + "\n")


def fail(msg):
    print(f"generate-win-rebuilt.py: FAIL: {msg}", file=sys.stderr)
    sys.exit(2)


# ---------------------------------------------------------------------------
# 数据基座校验（设计 §六 L0 门：96/96 唯一、44 增、追赶 3 已并入；所有模式必过）
# ---------------------------------------------------------------------------

def validate_data():
    with open(DATA_PATH, encoding="utf-8") as f:
        data = json.load(f)
    napi = data["napi"]
    if len(napi) != 97 or len(set(napi)) != 97:
        fail(f"{DATA_REL} napi 非唯一 97 面（len={len(napi)}, unique={len(set(napi))}）")
    faces = data["faces"]
    expected_faces = {
        "official_0_6_5": 97,
        "vendored_0_6_3_official": 52,
        "repo_reverse_line_ax_native_win_cc": 97,
    }
    if faces != expected_faces:
        fail(f"{DATA_REL} faces 三段式账与设计 §二（W4 后=97/97 齐）不符：{faces} != {expected_faces}")
    delta = data["delta_vs_vendored_0_6_3"]
    added = delta["added"]
    if len(added) != 45 or len(set(added)) != 45:
        fail(f"{DATA_REL} delta_vs_vendored_0_6_3.added 非唯一 45 面")
    if delta["removed"] != []:
        fail(f"{DATA_REL} delta_vs_vendored_0_6_3.removed 非空（设计 §二：纯增零移除）")
    if delta["old_count"] != 52 or delta["new_count"] != 97:
        fail(f"{DATA_REL} delta_vs_vendored_0_6_3 计数 != 52→97")
    missing = data["delta_repo_reverse_line_vs_vendored_0_6_3"]["missing"]
    if sorted(missing) != sorted(W1_CATCH_UP):
        fail(f"批次表 W1 与 {DATA_REL} delta_repo_reverse_line_vs_vendored_0_6_3.missing 不一致："
             f"{W1_CATCH_UP} vs {missing}")
    w1_completed = {"activateWindow", "launchApplicationAsync", "listInstalledApplicationsAsync"}
    w2_completed = ({"ghostBeginAction", "ghostBeginActionWithTitle", "ghostClickRipple",
                     "ghostEndAction", "ghostHide", "ghostInit", "ghostMove",
                     "ghostPaletteSelftest", "ghostRemoveSession", "ghostSessionTurnEnd",
                     "ghostSetCapture", "ghostSetEnabled", "ghostSetMultiCursorEnabled",
                     "ghostSetRequestSession", "ghostShow", "ghostState",
                     "pasteboardAwaitProvidedRead", "pasteboardBeginProvidedPaste",
                     "pasteboardFinishProvidedPaste", "pasteboardMarkProvidedPasteDispatched",
                     "getWindowId", "hasActiveInputHolds"})
    if len(w2_completed) != 22:
        fail(f"W2 已收集合非 22 面（{len(w2_completed)}）")
    w3_completed = set(added) - w2_completed - {"windowsOperationScene"}
    if len(w3_completed) != 22:
        fail(f"W3 已收集合非 22 面（{len(w3_completed)}）")
    if set(added) != w2_completed | w3_completed | {"windowsOperationScene"}:
        fail("delta_vs_vendored_0_6_3.added(45) != W2(22) ∪ W3(22) ∪ W4(1)")
    if len(WIN_IMPLEMENTED) != 97 or len(set(WIN_IMPLEMENTED)) != 97:
        fail(f"WIN_IMPLEMENTED 非唯一 97 面（len={len(WIN_IMPLEMENTED)}）")
    if not set(WIN_IMPLEMENTED) <= set(napi):
        fail(f"WIN_IMPLEMENTED 存在 96 面之外的名字："
             f"{sorted(set(WIN_IMPLEMENTED) - set(napi))}")
    if not w1_completed <= set(WIN_IMPLEMENTED):
        fail("W1 已收 3 面必须留在 WIN_IMPLEMENTED（还原线账依赖）")
    if not w2_completed <= set(WIN_IMPLEMENTED):
        fail("W2 已收 22 面必须留在 WIN_IMPLEMENTED（还原线账依赖）")
    if not w3_completed <= set(WIN_IMPLEMENTED):
        fail("W3 已收 22 面必须留在 WIN_IMPLEMENTED（还原线账依赖）")
    if "windowsOperationScene" not in set(WIN_IMPLEMENTED):
        fail("W4 已收 windowsOperationScene 必须留在 WIN_IMPLEMENTED（faces=97 依赖）")
    if len(W2_MAC_LINEAGE) != 0 or len(W3_WIN_DEEP) != 0 or len(W1_CATCH_UP) != 0:
        fail(f"批次表计数 != 0/0/0（W1={len(W1_CATCH_UP)}, "
             f"W2={len(W2_MAC_LINEAGE)}, W3={len(W3_WIN_DEEP)}）")
    batches = W1_CATCH_UP + W2_MAC_LINEAGE + W3_WIN_DEEP
    if len(set(batches)) != len(batches):
        fail("批次表 W1/W2/W3 存在重复面")
    if set(batches) & set(WIN_IMPLEMENTED):
        fail(f"批次表与 WIN_IMPLEMENTED 相交（已实现面不得再入批）："
             f"{sorted(set(batches) & set(WIN_IMPLEMENTED))}")
    pending = [n for n in napi if n not in set(WIN_IMPLEMENTED)]
    if pending or batches:
        fail(f"97 面应已全实现且批次表全空（pending={len(pending)}, 批次并集={len(set(batches))}）")
    return napi


# ---------------------------------------------------------------------------
# src/ax_native_win.cc 四区拆分与产物生成
# ---------------------------------------------------------------------------

# 注册行为机器管理区形状：`  reg("name", Symbol);`（LF 规范化后行尾 \n）。
REG_LINE_RE = re.compile(r'^  reg\("([A-Za-z0-9_$]+)", ([A-Za-z0-9_$]+)\);$', re.M)


def normalize(raw: bytes) -> str:
    """CRLF→LF 规范化（BOM 保留为字符 U+FEFF；win 检出/mac 检出/git index 三态统一）。"""
    return raw.decode("utf-8").replace("\r\n", "\n")


def sha256_text(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def strip_managed(text: str) -> str:
    """移除机器管理实现块（标记行含换行整体剥离）；不存在即原样返回。"""
    m_begin = MANAGED_BEGIN_RE.search(text)
    if not m_begin:
        return text
    m_end = MANAGED_END_RE.search(text, m_begin.end())
    if not m_end:
        fail("机器管理实现区 begin 标记在场但 end 标记缺失（标记对被手改）")
    return text[:m_begin.start()] + text[m_end.end():]


def apply_precursor_patches(text: str) -> str:
    """对前体应用锁区补丁（链式：old=前补丁 new）。

    跳过规则：new 已在场（本补丁已应用）；或 old 缺席且任一后继补丁的 new 在场
    （链已越级——如 1→1b→1c 中 1b 应用后 1 的 old/new 均不在场）。其余 old 非恰
    一次命中即 FAIL。
    """
    for i, (old, new, note) in enumerate(PRECURSOR_PATCHES):
        if new in text:
            continue
        n = text.count(old)
        if n == 0:
            superseded = any(later_new in text for _, later_new, _ in PRECURSOR_PATCHES[i + 1:])
            if superseded:
                continue
            fail(f"锁区补丁失配（{note}）：旧字节段命中 0 次（预期 1，且无后继补丁在场）")
        if n != 1:
            fail(f"锁区补丁失配（{note}）：旧字节段命中 {n} 次（预期 1）")
        text = text.replace(old, new)
    return text


def split_canonical(text: str):
    """把（已剥离实现块的）规范文拆为 (前体, 中部, 现有 reg 对, 尾部) 并过三段锁。"""
    b_idx = text.find(BANNER)
    if b_idx < 0:
        fail(f"{SRC_REL} 未找到「注册」banner（中部锚丢失）")
    matches = list(REG_LINE_RE.finditer(text))
    if not matches:
        fail(f"{SRC_REL} 未找到 reg() 注册块（机器管理区缺失或行形状被改动；"
             f"win 机 CRLF 检出请先经本脚本规范化重写）")
    for a, b in zip(matches, matches[1:]):
        if text[a.end():b.start()] != "\n":
            fail(f"{SRC_REL} reg() 注册块不连续（偏移 {a.end()} 与 {b.start()} 之间有非空行）")
    precursor = apply_precursor_patches(text[:b_idx])
    middle = text[b_idx:matches[0].start()]
    for i, (m_old, m_new, m_note) in enumerate(MIDDLE_PATCHES):
        if m_new in middle:
            continue
        n = middle.count(m_old)
        if n == 0 and any(later_new in middle for _, later_new, _ in MIDDLE_PATCHES[i + 1:]):
            continue
        if n != 1:
            fail(f"中部锁区补丁失配（{m_note}）")
        middle = middle.replace(m_old, m_new)
    tail = text[matches[-1].end():]
    if tail and not tail.startswith("\n"):
        fail(f"{SRC_REL} reg() 注册块末行后无换行")
    for name, region, sha in (("前体", precursor, PRE_SHA), ("中部", middle, MID_SHA),
                              ("尾部", tail, TAIL_SHA)):
        if sha256_text(region) != sha:
            fail(f"{SRC_REL} {name}区 sha256 锁失配——锁区（0.5.13/0.6.3 语义底座）被手改或"
                 f"行尾漂移。改锁区实现须带官方证据链并同步生成器锁常量，勿手改 .cc")
    existing = [(m.group(1), m.group(2)) for m in matches]
    return precursor, middle, existing, tail


def symbol_for(name):
    return SYMBOL_OVERRIDES.get(name, name[0].upper() + name[1:])


def build_output():
    """返回（产物 LF 文本, 现有注册名列表）。未实现面（实现区无定义）拒绝生成。"""
    with open(SRC_PATH, "rb") as f:
        text = normalize(f.read())
    canonical = strip_managed(text)
    precursor, middle, existing, tail = split_canonical(canonical)
    block = managed_block()
    impl_region = precursor + block + middle  # 实现可落前体（历史）或实现块（W1+）
    lines = []
    for name in WIN_IMPLEMENTED:
        sym = symbol_for(name)
        # 未实现面绝不注册：注册项的实现函数必须已在实现区定义。
        if f"Napi::Value {sym}(" not in impl_region:
            fail(f"未实现面绝不注册：{name} 的实现 {sym}(…) 在实现区无定义"
                 f"（先落地实现再入 WIN_IMPLEMENTED）")
        lines.append(f'  reg("{name}", {sym});')
    out = precursor + block + middle + "\n".join(lines) + "\n" + tail.lstrip("\n")
    return out, [n for n, _ in existing]


# ---------------------------------------------------------------------------
# 三种模式
# ---------------------------------------------------------------------------

def run_generate():
    out, existing = build_output()
    with open(SRC_PATH, "rb") as f:
        raw = f.read()
    out_bytes = out.encode("utf-8")
    if out_bytes == raw:
        print(f"{SRC_REL}: 零漂移（产物与现文件逐字节一致，{len(out_bytes)} bytes，未写入）")
    else:
        added = [n for n in WIN_IMPLEMENTED if n not in set(existing)]
        removed = [n for n in existing if n not in set(WIN_IMPLEMENTED)]
        with open(SRC_PATH, "wb") as f:
            f.write(out_bytes)
        print(f"{SRC_REL}: 已重写（{len(existing)} → {len(WIN_IMPLEMENTED)} 面；"
              f"+{added} -{removed}；前体/中部/尾部锁区原样透传，{len(out_bytes)} bytes）")
    print(f"注册面 {len(WIN_IMPLEMENTED)}/官方 97；待实现 {97 - len(WIN_IMPLEMENTED)}"
          f"（W1 {len(W1_CATCH_UP)} / W2 {len(W2_MAC_LINEAGE)} / W3 {len(W3_WIN_DEEP)}）")


def run_verify():
    out, _ = build_output()
    out_bytes = out.encode("utf-8")
    with tempfile.NamedTemporaryFile(prefix="ax_native_win.cc.verify.", delete=False, mode="wb") as tmp:
        tmp.write(out_bytes)
        tmp_path = tmp.name
    try:
        with open(tmp_path, "rb") as f:
            written = f.read()
        with open(SRC_PATH, "rb") as f:
            raw = f.read()
        # 比对口径：LF 规范化后逐字节（win 检出 CRLF 与产物 LF 内容一致即零漂移）。
        raw_norm = normalize(raw).encode("utf-8")
        if written == raw_norm:
            print(f"verify: OK —— 产物（临时文件 {tmp_path}，{len(written)} bytes）与现 "
                  f"{SRC_REL} LF 规范化后逐字节一致（含 BOM 与文件尾换行）")
            return 0
        n = min(len(written), len(raw_norm))
        off = next((k for k in range(n) if written[k] != raw_norm[k]), n)
        print(f"verify: DRIFT —— 产物 {len(written)} bytes vs 现文件(LF 规范化) "
              f"{len(raw_norm)} bytes，首个差异偏移 {off}")
        print(f"  产物: {written[max(0, off - 40):off + 40]!r}")
        print(f"  现文件: {raw_norm[max(0, off - 40):off + 40]!r}")
        print("  （锁区被手改/实现块被手改/面清单未同步——改本脚本后重跑生成，勿手改 .cc）")
        return 1
    finally:
        os.unlink(tmp_path)


def run_list_pending():
    print(f"待实现面（官方 97 − 已实现 {len(WIN_IMPLEMENTED)} = {97 - len(WIN_IMPLEMENTED)}，批次出处：设计 §L1）")
    print(f"W1 追赶 vendored 0.6.3 已有 —— {len(W1_CATCH_UP)} 面（✅ 2026-11-10 已收："
          f"activateWindow / launchApplicationAsync / listInstalledApplicationsAsync）")
    for n in W1_CATCH_UP:
        print(f"  {n}")
    print(f"W2 mac 血统 —— {len(W2_MAC_LINEAGE)} 面（✅ 2026-11-11 已收：ghost 16 + "
          f"pasteboard 4 + getWindowId + hasActiveInputHolds）")
    for n in W2_MAC_LINEAGE:
        print(f"  {n}")
    print(f"W3 win 专属 —— {len(W3_WIN_DEEP)} 面（✅ 2026-11-11 已收 22 面）")
    print("W4 收口 —— ✅ 2026-11-11 已收：windowsOperationScene（parity 揭出 97 面）+四锁区补丁")
    for n in W3_WIN_DEEP:
        print(f"  {n}")
    print(f"合计 {len(W1_CATCH_UP) + len(W2_MAC_LINEAGE) + len(W3_WIN_DEEP)} = "
          f"W1 {len(W1_CATCH_UP)} + W2 {len(W2_MAC_LINEAGE)} + W3 {len(W3_WIN_DEEP)}")


def main():
    ap = argparse.ArgumentParser(
        description="ax_native_win.cc 生成器（win32 CUA 0.6.5 对齐，specs §L0.2）。"
                    "默认生成；--verify 为零漂移铁门；--list-pending 按批次打印待实现面。")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--verify", action="store_true",
                   help="产物写临时文件与现 src/ax_native_win.cc LF 规范化后逐字节比对，不一致 exit 1")
    g.add_argument("--list-pending", action="store_true",
                   help="按 W1-W4 批次打印待实现面（0=全收 97 面）")
    args = ap.parse_args()
    validate_data()
    if args.list_pending:
        run_list_pending()
        return 0
    if args.verify:
        return run_verify()
    run_generate()
    return 0


if __name__ == "__main__":
    sys.exit(main())
