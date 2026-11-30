#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""bgfix25 后台会话 End 相位 2 记录条件极性修正（批次 25 补，2026-11-24）——bgfix25-batch25.py

现象（[E] 时间线采样 /tmp/cua-parity/probe-bg-active.mjs，锁屏态，测试靶状态文件）：
  Begin 后目标 active=1（两侧一致，cps_activation_pair=1）；End 后我方目标回到 active=0，
  官方保持 active=1 且 3 秒内不回落。矩阵 B/bg/session-* 的唯一残留差异即此
  （parity/runs/locked2：state.active 官=1 我=0，自噪音双侧 exact）。

根因（[S] 官方 EndFocusLocked@0x5aa58）：
  0x5ac54 ldrb w9,[sp,#0x19]（快照 frontmostMismatch）；cmp #1；b.ne 0x5ad1c（不匹配→跳过）
  0x5ac4c add x8,x8,#0x1a0；0x5ac50 ldaprb w8,[x8]（0xbc1a0 = setCpsActivationDisabled 位，
    0x52784 SetCpsActivationDisabled 内 stlrb 写）；tbz w8,#0,0x5ad1c（位为 0→跳过投递）
  → 仅 frontmostMismatch && cpsActivationDisabled==1 才加锁（0xbc1b0 互斥量）投递相位 2 记录，
    随后固定 40ms。默认模式（未禁用 CPS 激活）官方 End 不投递任何恢复记录。
  Begin 侧对照（0x5a888-0x5a8a4）：EnforceActiveState 仅在 frontmostMismatch &&
  cpsActivationDisabled==0（tbnz w8,#0 跳过）时调用——我方 Begin 极性正确，仅 End 写反。

修改（1 op）：EndFocusLocked 的 `!g_cpsActivationDisabled` → `g_cpsActivationDisabled`。

用法：
  python3 bgfix25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [BGFIX25-BATCH25-APPLIED]"
OLD = "  if (snap.frontmostMismatch && !g_cpsActivationDisabled) {\n    recordAttempted = true;"
NEW = ("  // [批次25 bgfix25] [S] 官方 End@0x5ac50 ldaprb 0xbc1a0（cpsActivationDisabled 位）\n"
       "  // tbz #0→跳过：仅 frontmostMismatch && cpsActivationDisabled 才投递相位 2 记录；\n"
       "  // 默认模式不恢复（目标保持 active）。旧稿极性写反（!g_cpsActivationDisabled）。\n"
       "  if (snap.frontmostMismatch && g_cpsActivationDisabled) {\n    recordAttempted = true;")


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: bgfix25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src or NEW in src:
        print(f"[bgfix25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    n = src.count(OLD)
    if n != 1:
        print(f"[bgfix25-batch25] 锚校验失败：命中 {n} 次（需 1）")
        return 2
    if check:
        print("[bgfix25-batch25] --check 通过（1 锚唯一命中，未写入）")
        return 0
    src = src.replace(OLD, NEW, 1)
    if not src.endswith("\n"):
        src += "\n"
    src += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(src)
    print("[bgfix25-batch25] 应用完成：1 op → " + path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
