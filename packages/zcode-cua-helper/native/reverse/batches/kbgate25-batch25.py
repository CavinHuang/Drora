#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""kbgate25 键盘定向族 pid<1 门与 Verified 门序（批次 25，2026-11-24）——kbgate25-batch25.py

现象（[E] 2026-11-24 单发对照，每形态一对全新宿主）：
  typeTextToPid(0|-1, "a")   官方 promise false        我方 true
  pressKeyToPid(0|-1, "a")   官方 promise false        我方 true
  holdKeyToPid(0|-1, "a",30) 官方 promise false(0.2ms) 我方 pending→…
  {typeText,pressKey}ToPidVerified 组合矩阵（pid 0/-1/死/活 × bundle 空/不符/相符）：
    官方  bundle=="" → invalid_target；pid<1 且 bundle 非空 → invalid_target；
          pid>=1 且 bundle 不符 → rejected；相符 → {ok:true,error:null}
    我方  pid<1 且 bundle 非空 → rejected（其余一致）——8 处不符。

修改：
  KG25-1（×3）Verified 三变体：`pid <= 0 || !BundleMatches` → rejected 拆成
          `pid < 1` → invalid_target；`!BundleMatches` → rejected（bundle=="" 分支在前面，不动）
  KG25-2（×2）QueueTypeTextToPid / QueuePressKeyToPid 闭包首门：pid<1 → false
  KG25-3      QueueHoldKeyToPid 入口：pid<1 → promise false

用法：
  python3 kbgate25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [KBGATE25-BATCH25-APPLIED]"
OPS = [
    ("KG25-1-verified-invalid-target",
     '  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");\n',
     '  // [批次25 kbgate25] [E] 组合矩阵：pid<1 且 bundle 非空 → invalid_target（先于 bundle 比对）\n'
     '  if (pid < 1) return PromiseRejected(info, "invalid_target");\n'
     '  if (!BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");\n', 3),
    ("KG25-2-lambda-pid-gate",
     "    if (KeyboardVerifiedGateState() != 0) return false;\n",
     "    // [批次25 kbgate25] [E] 官方 pid<1 → promise false（Verified 面 invalid_target）\n"
     "    if (pid < 1) return false;\n"
     "    if (KeyboardVerifiedGateState() != 0) return false;\n", 2),
    ("KG25-3-hold-pid-gate",
     "                                     bool verifiedResolve, std::string bundle,\n"
     "                                     uint32_t windowId) {\n"
     "  {\n"
     "    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n",
     "                                     bool verifiedResolve, std::string bundle,\n"
     "                                     uint32_t windowId) {\n"
     "  // [批次25 kbgate25] [E] 官方 holdKeyToPid(pid<1) → promise false（0.2ms 即落定）\n"
     "  if (pid < 1) return ResolvedBoolPromise(env, false);\n"
     "  {\n"
     "    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n", 1),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: kbgate25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[kbgate25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, old, _new, want in OPS:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
    if bad:
        print("[kbgate25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[kbgate25-batch25] --check 通过（{len(OPS)} 组锚全部按期望次数命中，未写入）")
        return 0
    for name, old, new, _want in OPS:
        src = src.replace(old, new)
        print(f"[kbgate25-batch25] 应用 {name}")
    if not src.endswith("\n"):
        src += "\n"
    src += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(src)
    print(f"[kbgate25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
