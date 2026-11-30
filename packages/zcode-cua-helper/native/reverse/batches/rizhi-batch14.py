#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""日志站点域（批次 14，2026-11-22）——rizhi-batch14.py

任务：os_log 站面对齐 P0——删 9 站（18→9）+ 四目标函数站形重排为 __cxa_guard 惰性形态。
(A) 前置门结论（format 串逐站对照，删留以事件匹配为准）：
  官方 13 站（全部 .cold，0x936ac-0x93a20）：
    performInteractionOwnershipProbe.cold.1/2/3 = id_generate 站 / interval begin
    "pip.ownership.probe" 站 / interval end "pip.ownership.probe" 站；
    applyQueued.cold.1-6 = id_generate 站 + "pip.drag.apply" emit×5；
    schedulePendingPresentation block.cold.1/2/3 = id_generate 站 + begin/end
    "pip.frame.present" 站；startWithVerifiedWindow block.cold.1 =
    "pip.capture.skipped.drag" event_emit 单站。
  13 站共享同一静态槽 0xbc6b0 + guard 0xbc6b8（实测勘正任务书"函数局部 static"
  先验——官方为共享单槽+每使用点 guard 存根形态）。subsystem/category 双侧恒同
  ("dev.zcode.cua-helper","pip")。
  我方 18 站=PIP_SIGNPOST_EVENT/BEGIN/END 宏展开（每宏 2-3 次 PipSignpostLog()
  内联=每使用点一站，全局槽判空形态）。"ownership probe took %.1fms"/"drag apply
  wait=%.1fms…" 双侧均走 PipLog 文件日志器（getenv 门+fopen+vfprintf），非 os_log 面。
删 9 站（事件匹配驱动）：
  presentFrame: EVENT("pip.frame.present")×2 删——官方 presentFrame: 零 os_log 站
    （"pip.frame.present" 串仅现于官方 schedBlock）；shouldCaptureLegacyFrame
    EVENT("pip.capture.skipped.drag")×2 删——官方该函数零 os_log 站（串仅现于
    startVerified block）；performProbe BEGIN×3+END×2=5→3（id_generate 去门 +
    SDK 宏单载入）；schedBlock BEGIN×3+END×2=5→3（同形）；startVerified block
    EVENT 2 站→1（双宿主甄别=同一句宏同一事件的两处惰性分支，非双事件——收敛为
    官方单站形不改变事件面）；applyQueued 保持 2 站（官方 6 站=P1 冲刺，未放行）。
  结果分布 3/2/3/1（官方 3/6/3/1，applyQueued 2 vs 6 与总数 9 vs 13=登记残差）。
(D) 并发首调语义差申报：全局槽判空 benign race（并发首调可能双创建丢一）→
  __cxa_guard 串行化，形态面改动，md 专节论证。
用法：
  python3 rizhi-batch14.py <generate-mac-rebuilt.py>          # 应用（仅生成器一文件）
  python3 rizhi-batch14.py <generate-mac-rebuilt.py> --check  # 只验锚与环境自检
重复应用退出 3；--check 且已应用退出 0；锚破坏/环境前提不符退出 2。
"""

import os
import re
import subprocess
import sys
import tempfile

SENTINEL = "RIZHI14"

# ---------------------------------------------------------------------------
# 环境自检（batch13 同款：SDK 世系 libc++ nn200100 + ODR tag 编译实测）
# ---------------------------------------------------------------------------


def die(msg):
    sys.stderr.write("rizhi-batch14: %s\n" % msg)
    sys.exit(2)


def env_preflight():
    r = subprocess.run(["env", "-i", "/usr/bin/xcrun", "--sdk", "macosx",
                        "--show-sdk-path"], capture_output=True, text=True)
    sdk_path = r.stdout.strip()
    if "Xcode.app" not in sdk_path or "26.2" not in os.path.basename(sdk_path):
        die("环境自检失败：SDK %s 非 Xcode 26.2（muban-batch13.md §五环境漂移先例）"
            % sdk_path)
    src = ("#include <vector>\n"
           "void f(std::vector<unsigned int> &v) { v.push_back(0); }\n")
    td = tempfile.mkdtemp(prefix="rizhi14-env-")
    cc = os.path.join(td, "t.cc")
    ob = os.path.join(td, "t.o")
    with open(cc, "w") as fh:
        fh.write(src)
    r = subprocess.run(["c++", "-std=c++17", "-O3", "-mmacosx-version-min=11.0",
                        "-arch", "arm64", "-U__cpp_exceptions",
                        "-Wno-builtin-macro-redefined", "-isysroot", sdk_path,
                        "-c", cc, "-o", ob], capture_output=True, text=True)
    if r.returncode != 0:
        die("环境自检编译失败:\n%s" % r.stderr[:800])
    nm = subprocess.run(["nm", ob], capture_output=True, text=True).stdout
    # 200100 世系判定：-U__cpp_exceptions 下 libc++ 发射面带 B8nn200100 ABI tag
    # （实测落点 __throw_length_error/__throw_bad_array_new_length；
    # push_back 本身 -O3 全内联不可作判据）
    if "B8nn200100" not in nm or "B8nqn210106" in nm:
        die("环境前提不符：SDK %s 的 libc++ 非 200100 世系（ODR tag 漂移，"
            "muban13 同款门），请 xcode-select --switch /Applications/Xcode.app" % sdk_path)


# ---------------------------------------------------------------------------
# 七处锚定编辑（全部在生成器 IMPL 串内；old 必须唯一）
# ---------------------------------------------------------------------------

EDITS = [
    # ① 访问器：全局槽判空 → static+guard（官方共享单槽 0xbc6b0 形态），宏族删除
    (
        "accessor",
        """static os_log_t g_pipSignpostLog = nullptr;
static os_log_t PipSignpostLog() {
  if (g_pipSignpostLog == nullptr)
    g_pipSignpostLog = os_log_create("dev.zcode.cua-helper", "pip");
  // —— LBT13 批：类别 pip 逐字（官方 13 处 os_log_create 全部为
  // ("dev.zcode.cua-helper","pip")，cold 节 0x936d4-0x93a04；官方二进制
  // 无 PointsOfInterest 串。单全局惰性 vs 官方 13 处函数局部 static=形态差登记 ——
  return g_pipSignpostLog;
}
#define PIP_SIGNPOST_BEGIN(sp_name, spid)                                    \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog())) {                             \\
      (spid) = os_signpost_id_generate(PipSignpostLog());                    \\
      os_signpost_interval_begin(PipSignpostLog(), (spid), sp_name);         \\
    }                                                                        \\
  } while (0)
#define PIP_SIGNPOST_END(sp_name, spid)                                      \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog()) && (spid) != OS_SIGNPOST_ID_INVALID) \\
      os_signpost_interval_end(PipSignpostLog(), (spid), sp_name);           \\
  } while (0)
#define PIP_SIGNPOST_EVENT(sp_name)                                          \\
  do {                                                                       \\
    if (os_signpost_enabled(PipSignpostLog()))                               \\
      os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE, sp_name); \\
  } while (0)""",
        """static os_log_t PipSignpostLog() {
  // [S] batch14 槽形实测勘正：官方 13 处 os_log_create 全部 __cxa_guard 惰性形态
  // 且共享同一静态槽 0xbc6b0/guard 0xbc6b8（probe×3/applyQueued×6/schedBlock×3/
  // startVerified block×1 实测）——非每函数一槽。本访问器 static+guard 编译后=
  // __cxa_guard_acquire→os_log_create→存槽→release，逐使用点内联=官方同形。
  // subsystem/category 逐字 ("dev.zcode.cua-helper","pip")（官方 0xaeb97/0xaebac）。
  // 并发首调语义差申报（D）：原全局槽判空 benign race（双创建丢一）→ guard 串行。
  static os_log_t log = os_log_create("dev.zcode.cua-helper", "pip");
  return log;
}""",
    ),
    # ② presentFrame: EVENT 删（官方该函数零 os_log 站；串仅现于官方 schedBlock）
    (
        "presentFrame-del",
        """      [_imageView setHidden:NO];
      PIP_SIGNPOST_EVENT("pip.frame.present");  // [E] 0xaf2a6 事件名（批次：真 os_signpost）
      PipLog("pip.frame.present");  // 调试日志保留（ZCODE_CUA_PIP_DEBUG 观测面；官方为 signpost）""",
        """      [_imageView setHidden:NO];
      // [batch14 删站] PIP_SIGNPOST_EVENT("pip.frame.present") 移除：官方
      // presentFrame:（0x80c2c）零 os_log 站——"pip.frame.present" 串（0xaf2a6）
      // 在官方二进制仅现于 schedulePendingPresentation block（0x80720/0x8089c）。
      PipLog("pip.frame.present");  // 调试日志保留（ZCODE_CUA_PIP_DEBUG 观测面）""",
    ),
    # ③ shouldCaptureLegacyFrame: EVENT 删（官方该函数零 os_log 站）
    (
        "shouldCapture-del",
        """  if ([self isPanelDragActive]) {
    PIP_SIGNPOST_EVENT("pip.capture.skipped.drag");  // [E] 0xaf2b8（真 os_signpost）
    PipLog("pip.capture.skipped.drag");  // 调试日志保留
    return NO;
  }""",
        """  if ([self isPanelDragActive]) {
    // [batch14 删站] PIP_SIGNPOST_EVENT("pip.capture.skipped.drag") 移除：官方
    // shouldCaptureLegacyFrame（0x734d0）零 os_log 站——串（0xaf2b8）仅现于官方
    // startWithVerifiedWindow block（0x822f0 单站）。
    PipLog("pip.capture.skipped.drag");  // 调试日志保留
    return NO;
  }""",
    ),
    # ④ applyQueued: 保 2 站（enabled 门+emit 各一站；官方 6 站=P1 未放行残差）
    (
        "applyQueued-keep2",
        """  PIP_SIGNPOST_EVENT("pip.drag.apply");  // [E] 0xaf297（真 os_signpost）
  PipLog("pip.drag.apply");  // 调试日志保留""",
        """  // [batch14 站形重排] applyQueued 保 2 站：enabled 门与 event_emit 各占一次
  // guard 惰性载入（原宏同构，槽改 static+guard）；官方 6 站（id_generate+"pip.
  // drag.apply" emit×5，0x7b5ac-0x7bb40）=P1 冲刺未放行，登记残差。
  if (os_signpost_enabled(PipSignpostLog()))
    os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE,
                           "pip.drag.apply");  // [E] 0xaf297（真 os_signpost）
  PipLog("pip.drag.apply");  // 调试日志保留""",
    ),
    # ⑤ performProbe: 5→3（id_generate 去门独立站 + SDK 宏单载入 begin/end）
    (
        "probe-begin",
        """  os_signpost_id_t spid = OS_SIGNPOST_ID_INVALID;
  int64_t t0 = PipSteadyNs();
  PIP_SIGNPOST_BEGIN("pip.ownership.probe", spid);  // [E] 0x7739c（真 signpost）""",
        """  // [batch14 站形重排] 官方形（0x7734c/0x7739c/0x77418 三站）：id_generate
  // 不设 enabled 门、独立占一 guard 惰性站；begin/end 各一句 SDK 宏=各一站
  // （宏内 _log_tmp 单次载入+spid 校验=官方 sub/cmn/b.hi 同族）。
  os_signpost_id_t spid = os_signpost_id_generate(PipSignpostLog());  // [E] 0x7734c
  int64_t t0 = PipSteadyNs();
  os_signpost_interval_begin(PipSignpostLog(), spid,
                             "pip.ownership.probe");  // [E] 0x7739c（真 signpost）""",
    ),
    (
        "probe-end",
        """  PIP_SIGNPOST_END("pip.ownership.probe", spid);  // [E] 0x77418""",
        """  os_signpost_interval_end(PipSignpostLog(), spid,
                           "pip.ownership.probe");  // [E] 0x77418""",
    ),
    # ⑥ schedBlock: 5→3（同 probe 形）
    (
        "sched-begin",
        """          os_signpost_id_t sid = OS_SIGNPOST_ID_INVALID;
          PIP_SIGNPOST_BEGIN("pip.frame.present", sid);    // [E] 0x80720""",
        """          // [batch14 站形重排] 官方形（0x806d8/0x80720/0x8089c 三站）：id_generate
          // 独立 guard 惰性站（无 enabled 门），begin/end 各一句 SDK 宏。
          os_signpost_id_t sid = os_signpost_id_generate(PipSignpostLog());  // [E] 0x806d8
          os_signpost_interval_begin(PipSignpostLog(), sid,
                                    "pip.frame.present");    // [E] 0x80720""",
    ),
    (
        "sched-end",
        """          PIP_SIGNPOST_END("pip.frame.present", sid);      // finally 内对齐 0x80844 族""",
        """          os_signpost_interval_end(PipSignpostLog(), sid,
                                  "pip.frame.present");  // [E] 0x8089c（官方 end
          // emit 位于 @finally 区 0x80844-0x808b0 内；我方保持 @try 内原位——
          // EH 面位置差登记，不扩大本批改动面）""",
    ),
    # ⑦ startVerified block: 2→1（单句 event_emit=官方单站形；双宿主甄别结论注记）
    (
        "svblock-1",
        """      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）
        PIP_SIGNPOST_EVENT("pip.capture.skipped.drag");           // [E] 0x822b8-0x822f0""",
        """      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）
        // [batch14 站形重排] 双宿主甄别：原两站=同一句宏同一事件
        // （"pip.capture.skipped.drag"）的两处惰性初始化分支，非双事件宿主——
        // 收敛为官方单站形（0x822f0 一站：宏内 enabled 门+emit 共享单次 guard 载入）。
        os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE,
                               "pip.capture.skipped.drag");       // [E] 0x822b8-0x822f0""",
    ),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv[1:]
    if not args:
        die("用法: rizhi-batch14.py <generate-mac-rebuilt.py> [--check]")
    gen_path = os.path.abspath(args[0])
    if not os.path.isfile(gen_path):
        die("生成器不存在: %s" % gen_path)

    env_preflight()

    with open(gen_path, encoding="utf-8") as f:
        gen = f.read()

    applied = SENTINEL + "-APPLIED" in gen
    if applied:
        if check:
            ok = all(new in gen for _, _, new in EDITS) and \
                "PIP_SIGNPOST_BEGIN" not in gen and \
                "g_pipSignpostLog" not in gen
            print("rizhi-batch14 --check: 已应用，锚%s" % ("完整" if ok else "破坏"))
            sys.exit(0 if ok else 2)
        print("rizhi-batch14: 已应用过（哨兵在位），跳过")
        sys.exit(3)

    if check:
        bad = [name for name, old, _ in EDITS if gen.count(old) != 1]
        print("rizhi-batch14 --check: %s" % ("锚就绪（7 编辑点全唯一）" if not bad
                                             else "锚破坏/计数≠1: %s" % bad))
        sys.exit(0 if not bad else 2)

    bad = [name for name, old, _ in EDITS if gen.count(old) != 1]
    if bad:
        die("锚计数≠1: %s（基线前移，需重对锚）" % bad)

    for _, old, new in EDITS:
        gen = gen.replace(old, new, 1)

    gen += "\n# [%s-APPLIED] 日志站点域批次14：删9站+四函数站形 guard 重排（18→9，3/2/3/1）\n" % SENTINEL

    with open(gen_path, "w", encoding="utf-8") as f:
        f.write(gen)
    print("rizhi-batch14: 应用完成（7 编辑点）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
