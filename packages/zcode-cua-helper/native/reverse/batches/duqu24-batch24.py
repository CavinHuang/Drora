#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""duqu24 读链行为对齐域批（批次 24，2026-11-23）——duqu24-batch24.py

任务=矩阵实测 2 项读链行为差距（parity-findings.md G4/G8；运行记录
/tmp/cua-parity/runs/full-unlocked R 层）对齐官方：

  G1（G4）getWindowId 恒 null 桩 → 官方真值链：
    官方 GetWindowId@0x147fc（424B，0x147fc-0x149a4，下一符号
    CaptureWindowImage@0x149a4，nm t 符号逐字）：
      0x1481c ResolveRef(info,&ref)（0x42a00）——argc==0/非 string/未注册 →
        false → napi_get_null（0x14850/0x14878 stub 0x94908）返 null；
      0x14834 _AXUIElementGetWindow(ref.element,&fwid)（stub 0x942fc）+
        0x1483c-0x14844 双门（cmp w0,#0 → ccmp w8,#0：err==0 且 fwid==0 →
        eq 落 null 支）：err==0 && fwid!=0 → 0x148d0 ucvtf d0,w8 →
        napi_create_double(env,(double)fwid)（0x148dc stub 0x947f4）返数；
        否则同 null 支（0x14848）；
      尾部 CFRelease(ref.element)（0x1493c-0x14940，ResolveRef 的 CFRetain
        保留引用，全出口路径；miss 路径槽零置不释放）。
    我方旧桩不读参数恒 null（[E] 注释自称未授权环境恒 null——解锁态官方给
    真值：full-unlocked R/getWindowId/e2e-text/btn/scroll/log 四例官方
    ret.value=5468 vs 我方 null，stable）。

  G2（G8）captureApp window.bounds 读链勘误：
    官方 CollectCaptureAppSnapshot@0x2e660 有窗路径（elsWin=sp+0x38）：
      bounds=选中窗自身 AX frame——CopyPoint/CopySize 作用于 elsWin
        （0x2eccc/0x2ed00 各带 now()>=deadline 跳过闸；0x2ece0/0x2ed14 调用），
        非 children[0]；有效位=pointOK&&sizeOK&&width>0（0x2ed28-0x2ed44 w28）；
      AX 无效 → CG 候选 bounds（0x2edd0-0x2ee2c csel cgHas 支=sp+0xc8 候选
        +0x08），无候选=[0xb4018] 所指 32B 零矩（FindBestCGWindowForPid
        0x319a4 同源——BetterDisplay 1236 官方 [0,0,0,0]）；
      窄窗特殊支（门 0x2ed68-0x2edc8、体 0x2f774）：cgHas &&
        requestedWindowId==0（w25）&& 候选.onscreen（[sp+0x100]=候选+0x40，
        FindBestCGWindowForPid 0x31b1c w28 写位）&& 候选宽>=96（0x2edac
        fcmp 96.0）且高>=64（0x2edc8 fcmp 64.0）时：AX 高<64（0x2f788 fcmp
        64.0）或 AX 无效 → 整块改用 CG 候选（bounds+windowId=candidate.id
        直取 0x2ef78-0x2ef88 跳过 _AXUIElementGetWindow，[sp+0x18]=1 旗）；
      官方无「windowId 反查 CG 全列表 bounds 覆盖」面。
    我方旧实现=children[0]（root）frame + windowId 反查 CgWindowNameForId
    bounds 覆盖——系形态近似（[E] iTerm 69857 样本 AXWindow frame 恰等 CG
    bounds 两规则不可分；Finder 无窗只剩桌面时桌面窗 AX frame
    [0,0,5120,1440] 被反查 CG 5199=[2560,0,2560,30] 菜单栏背板窗覆盖——
    G8 stable 根因，full-unlocked R/finder/captureApp bounds 四值差；
    2026-11-23 双宿主单发复现同形态）。本批按 [S] 反汇编勘误。
    附带对齐：特殊支 CG 接管时 windowId=candidate.id 直取（跳过
    _AXUIElementGetWindow 与其 deadline 闸）。

行为门（见 duqu24-batch24.md）：136 导出不变；R/getWindowId 四例转 same、
R/getWindowId/noargs 维持；R/finder/captureApp bounds 转相同值
[0,0,5120,1440]；R/captureApp 其余例（pid/pid+wid/decoy/deadPid 等）不回退。
已知登记分歧（不属本批差距面，行为等价维持）：window.title 我方=
windowId 反查 CG 名（官方=elsWin.AXTitle→候选 name 链 0x2ec4c/0x2ec80），
全部观测样本两源同值（目标窗 AXTitle==CG 名、Finder 桌面双 null）。

用法：
  python3 duqu24-batch24.py <generate-mac-rebuilt.py>   # 应用
  python3 duqu24-batch24.py <generate-mac-rebuilt.py> --check   # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验证记录见 batches/duqu24-batch24.md。
"""

import json
import os
import sys

SENTINEL = "[duqu24-batch24]"
OPS_META = json.loads(r"""[
 {
  "id": "G1-getWindowId-真值链",
  "old": "Napi::Value GetWindowId(const Napi::CallbackInfo &info) {\n  return info.Env().Null();  // [E] 未授权环境恒 null\n}",
  "new": "Napi::Value GetWindowId(const Napi::CallbackInfo &info) {\n  // [S+二进制] duqu24-batch24 G4：官方 GetWindowId@0x147fc（424B，下一符号\n  // CaptureWindowImage@0x149a4）全量复刻——\n  // ResolveRef(info,&ref)（0x1481c→0x42a00）：argc==0/非 string/未注册 →\n  // false → napi_get_null（0x14850/0x14878）返 null；命中 →\n  // _AXUIElementGetWindow(ref.element,&fwid)（0x14834）+0x1483c-0x14844 双门\n  //（err==0 且 ccmp fwid==0）：err==0 && fwid!=0 → napi_create_double(env,\n  // (double)fwid)（0x148d0 ucvtf→0x148dc）；否则同 null。尾部 CFRelease\n  // (ref.element)（0x1493c-0x14940，ResolveRef 的 CFRetain 保留引用，全出口\n  // 路径；miss 路径槽零置不释放）。旧桩「不读参数恒 null」退役：解锁态官方\n  // 对有效 ref 返真实 window id（[E] full-unlocked R/getWindowId/e2e-* 四例\n  // 官方 5468 vs 我方 null，stable——G4 根因收口）。\n  Napi::Env env = info.Env();\n  RetainedAxElement axRef;  // [S] sp+0x10 单槽（0x14814 零置）\n  if (!ResolveRef(info, axRef)) return env.Null();\n  uint32_t fwid = 0;  // [S] sp+0xc\n  if (_AXUIElementGetWindow(axRef.element, &fwid) == kAXErrorSuccess && fwid != 0) {\n    Napi::Value r = Napi::Number::New(env, (double)fwid);  // [S] 0x148d0-0x148dc\n    CFRelease(axRef.element);  // [S] 0x1493c-0x14940 保留引用释放\n    return r;\n  }\n  CFRelease(axRef.element);  // [S] 同点释放（err!=0 或 fwid==0 路径）\n  return env.Null();         // [S] 0x14848-0x14850 napi_get_null\n}"
 },
 {
  "id": "G2-captureApp-bounds-elsWin自身frame",
  "old": "    // [E] window/surfaces bounds=CG 边界优先（iTerm 69857：官方 [167,169,810,662]=CG，\n    // AX frame [167,202,810,629] 缺标题栏 33px；Finder/ZCode 两坐标恰好重合），\n    // CG 查不到回落 AX frame\n    // [S] bounds 读 deadline 闸（官方窗口路径 CopyPoint/CopySize 0x2eccc/0x2ed00\n    // 各有 now()>=deadline 跳过闸；超时保持零界——BetterDisplay 1236 官方 [0,0,0,0]）\n    if (root != nullptr && std::chrono::steady_clock::now() < deadline) AxFrameAttr(root, b);\n    // [S+二进制] 官方对选中窗直接 _AXUIElementGetWindow（0x2efb8）；失败回落 CG 候选\n    // id（0x2efcc cgHas → 0x2efd4 str [x21+0x80]=[sp+0xc0]），无候选保持 0（0x2f574\n    // 路径不写 window_id 字段）——旧 \"CG 全列表首个 pid 窗\"（CgFirstWindowIdForPid）\n    // 为无二进制依据的形态近似，勘误删除（旧 [E] 样本 window_id=434 与 layer-0 最大\n    // 候选在该样本恰同窗，无法区分两规则）。\n    uint32_t fwid = 0;\n    if (std::chrono::steady_clock::now() < deadline &&\n        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {\n      windowId = (int32_t)fwid;\n      rawSelWinId = (int32_t)fwid;\n    } else if (cgHas) {\n      windowId = cgWindowId;\n    }\n    double cb[4];\n    if (windowId != 0 && CgWindowNameForId(windowId, nullptr, cb)) memcpy(b, cb, sizeof(double) * 4);",
  "new": "    // [S+二进制] duqu24-batch24 G8 勘误：官方 window.bounds=选中窗自身 AX frame\n    //（CopyPoint/CopySize@0x2eccc/0x2ed00 作用于 elsWin=sp+0x38，非 children[0]\n    // root；有效位 pointOK&&sizeOK&&width>0=0x2ed28-0x2ed44 w28）。AX 无效 →\n    // CG 候选 bounds（0x2edd0-0x2ee2c csel cgHas 支=候选+0x08），无候选=\n    //[0xb4018] 所指 32B 零矩（FindBestCGWindowForPid 0x319a4 同源——\n    // BetterDisplay 1236 官方 [0,0,0,0]）。窄窗特殊支（门 0x2ed68-0x2edc8、\n    // 体 0x2f774）：cgHas && requestedWindowId==0（w25）&& 候选.onscreen\n    //（[sp+0x100]=候选+0x40）&& 候选宽>=96（0x2edac）且高>=64（0x2edc8）时：\n    // AX 高<64（0x2f788）或 AX 无效 → 整块改用 CG 候选（bounds+windowId=\n    // candidate.id 直取 0x2ef78-0x2ef88，跳过 _AXUIElementGetWindow）。旧\n    //「root=children[0] frame+windowId 反查 CgWindowNameForId bounds 覆盖」\n    // 系形态近似（[E] iTerm 69857 样本 AXWindow frame 恰等 CG bounds 两规则\n    // 不可分；Finder 无窗桌面 AX frame [0,0,5120,1440] 被反查 CG 5199=\n    //[2560,0,2560,30] 菜单栏背板窗覆盖=G8 stable 根因），勘误删除。bounds 读\n    // deadline 闸维持（0x2eccc/0x2ed00 各有 now()>=deadline 跳过闸，超时零界）。\n    bool specialCgTake = false;  // [S] 官方 [sp+0x18] 特殊支旗（0x2f7b4=1/0x2f798=0）\n    {\n      CGPoint bp = CGPointZero;  // [S] 0x2ecc0-0x2ecc4 出参零置\n      CGSize bs = CGSizeZero;\n      const bool pOK = std::chrono::steady_clock::now() < deadline && CopyPoint(elsWin, bp);  // [S] 0x2eccc 闸+0x2ece0\n      const bool sOK = std::chrono::steady_clock::now() < deadline && CopySize(elsWin, bs);   // [S] 0x2ed00 闸+0x2ed14\n      const bool axValid = pOK && sOK && bs.width > 0.0;  // [S] 0x2ed28-0x2ed44 宽>0 门\n      bool useAx = axValid;\n      if (cgHas && requestedWindowId == 0 && cgOn && cgB[2] >= 96.0 && cgB[3] >= 64.0) {\n        // [S] 0x2ed68（w25==0）+0x2ed88（onscreen）+0x2edac/0x2edc8（96/64）\n        if (!(axValid && bs.height >= 64.0)) {  // [S] 0x2f788 fcmp #64.0\n          useAx = false;\n          specialCgTake = true;\n        }\n      }\n      if (useAx) {\n        b[0] = bp.x;\n        b[1] = bp.y;\n        b[2] = bs.width;\n        b[3] = bs.height;\n      } else if (cgHas) {\n        memcpy(b, cgB, sizeof(double) * 4);  // [S] 0x2edd0-0x2ee2c csel 候选支\n      }\n    }\n    if (specialCgTake) {\n      windowId = cgWindowId;  // [S] 0x2ef78-0x2ef88：候选 id 直取（0x2efd4 同源，跳过 _AXUIElementGetWindow）\n    } else {\n    // [S+二进制] 官方对选中窗直接 _AXUIElementGetWindow（0x2efb8）；失败回落 CG 候选\n    // id（0x2efcc cgHas → 0x2efd4 str [x21+0x80]=[sp+0xc0]），无候选保持 0（0x2f574\n    // 路径不写 window_id 字段）——旧 \"CG 全列表首个 pid 窗\"（CgFirstWindowIdForPid）\n    // 为无二进制依据的形态近似，勘误删除（旧 [E] 样本 window_id=434 与 layer-0 最大\n    // 候选在该样本恰同窗，无法区分两规则）。\n    uint32_t fwid = 0;\n    if (std::chrono::steady_clock::now() < deadline &&\n        _AXUIElementGetWindow(elsWin, &fwid) == kAXErrorSuccess && fwid != 0) {\n      windowId = (int32_t)fwid;\n      rawSelWinId = (int32_t)fwid;\n    } else if (cgHas) {\n      windowId = cgWindowId;\n    }\n    }"
 },
 {
  "id": "W1-尾部APPLIED标记",
  "old": "# 证据链见 batches/d3-structs-batch22.md。",
  "new": "# 证据链见 batches/d3-structs-batch22.md。\n\n# [DUQU24-BATCH24-APPLIED] duqu24 读链行为对齐域批（批次 24，2026-11-23）\n# ——矩阵 G4/G8 两项差距收口（运行记录 /tmp/cua-parity/runs/full-unlocked）\n# ：G1=GetWindowId@0x147fc 全量复刻（ResolveRef→_AXUIElementGetWindow→\n# Number/null 双门+保留引用尾部释放，旧恒 null 桩退役）；G2=captureApp\n# window.bounds 勘误为选中窗自身 AX frame（0x2eccc/0x2ed00 作用于 elsWin）+\n# CG 候选兜底/CGRectZero+96x64 窄窗特殊支（0x2ed68-0x2edc8+0x2f774，CG 接管\n# 时 windowId=candidate.id 直取），旧「root frame+windowId 反查 CG bounds\n# 覆盖」删除。136 导出不变；R/getWindowId 四例转 same、R/finder/captureApp\n# bounds 转 [0,0,5120,1440] 同值、R/captureApp 其余例不回退。登记分歧：\n# window.title 仍 windowId 反查 CG 名（官方 AXTitle→候选 name 链，观测样本\n# 两源同值）。证据链见 batches/duqu24-batch24.md。"
 }
]
""")


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if len(args) != 1:
        print("usage: duqu24-batch24.py <generate-mac-rebuilt.py> [--check]")
        sys.exit(2)
    path = args[0]
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in text:
        if check_only:
            print(f"[duqu24-batch24] 已应用（哨兵在位）——check OK")
            return 0
        print("[duqu24-batch24] 已应用，重复应用退出 3")
        return 3
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
    if check_only:
        print(f"[duqu24-batch24] 锚就绪：{len(OPS_META)} ops 全部唯一命中")
        return 0
    for op in OPS_META:
        text = text.replace(op["old"], op["new"], 1)
    open(path, "w", encoding="utf-8").write(text)
    print(f"[duqu24-batch24] 应用完成：{len(OPS_META)} ops")
    return 0


SENTINEL_MARKER = "# [DUQU24-BATCH24-APPLIED]"

if __name__ == "__main__":
    sys.exit(main())
