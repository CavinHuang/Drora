#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pressmod25 press 路径带修饰键的事件序列对齐（批次 25，2026-11-24）——pressmod25-batch25.py

发现方式：行为矩阵的键日志只记 keyDown/keyUp，修饰键事件（flagsChanged）看不见。给测试靶加
原始事件日志（v3.3 --rlog，sendEvent 收到的每个键盘类事件）后才看见两侧实际发出的序列：

  pressKeyToPid("cmd+a")   官方  [a↓ flags=cmd] [a↑ flags=cmd]
                           我方  [cmd↓] [a↓ flags=cmd] [a↑ flags=cmd] [cmd↑]     ← 多一对修饰键事件
  pressKeyToPid("cmd+")    两侧  [cmd↓] [cmd↑]
  pressKeyToPid("cmd+shift") 两侧 [cmd↓] [shift↓] [shift↑] [cmd↑]
  holdKeyToPid("cmd+a")    两侧  [cmd↓] [a↓] (保持) [a↑] [cmd↑]

此前它只表现成键日志里的怪象：我方正式键 down 的 dt=0（修饰键事件刷新了测试靶的上一事件
时间戳），B 层 18 个「timing（两侧各自 exact）」判定说的就是这个固定差异。

[S] QueuePressKeyToPid 闭包 0x49410：token 分进 mods / keys 两个表（0x49514-0x495bc）；
keys 多于 1 个 → false（0x495e0）；keys 恰 1 个 → 0x49604 逐修饰键 ModifierFlag 累进成
acc，0x49744 终键 down（SetFlags acc）→ 0x49828 终键 up（同 flags）→ 0x49880 尾部 20ms——
不发修饰键本身的事件；keys 为空（纯修饰）→ 0x4963c 前向修饰键 down（flags 累进）→
0x49958 起倒序 up（flags 递减）→ 尾部 20ms。事件间隔实测全为 0（两阶段之间无 sleep）。

修改（2 op）：
  PM25-1 PostKeyChordOfficial：有终键 → 只发终键 down/up（flags=全部修饰键累进）；
        无终键 → 维持「前向修饰键 down → 倒序 up」。hold 路径（PostKeyChordToPidDown/Up）不动。
  PM25-2 更新其上方已过时的序列注释（旧注把纯修饰分支的序列写成了全部分支，且自注
        「NP 死 pid 投递不可观测 [I]」）。

用法：
  python3 pressmod25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PRESSMOD25-BATCH25-APPLIED]"

OLD_COMMENT = r'''// [S+二进制] micro-stray S5：官方 chord 逐修饰键注入序列（QueuePressKeyToPid
// lambda 0x49410-0x49a68 反汇编逐块，批次 6 限制 5「flags 位承载」收口）：
//  ① 前向 down：逐修饰 token——ModifierFlag→f（0x49620/0x49684）、KeycodeForKey→kc
//    （0x49698/0x4969c），CGEventCreateKeyboardEvent(NULL,kc,down=true)（0x496ac
//    w2=1），flags 累进（acc|=f 后 SetFlags(acc)，0x496b8 orr + 0x496c4 SetFlags）；
//    windowId!=0 走 ZCodePostKeyboardEventToWindow(e,pid,wid)（0x496d4）否则
//    CGEventPostToPid(pid,e)（0x496ec）→CFRelease；token 入 pressed 列（0x49700）。
//    任一步失败（解析 0x4995c 段/事件创建 0x496b4/post 0x496fc）整体 false，up
//    阶段仍尽力释放剩余。
//  ② 终键（非修饰 token，可空=纯修饰 chord）：keyDown 带全量 acc（0x497b8-0x497e8）
//    + keyUp 同 flags（0x49828-0x4985c；官方经 PostKeyEventToPid(pid,key,down=false,
//    acc,wid) 0x498b4-0x498c8）。
//  ③ 倒序 up：pressed 自尾向前（0x49968 ldr/sub #0x18 反向游标）——acc &= ~f
//    （0x4999c bic）后 keyUp 带剩余 flags（0x499c0 SetFlags(x21)）→ post → release。
//  ④ 尾部 20ms pacing（0x49880/0x49a0c 两点 sleep 0x1312d00ns=20ms——down/up 段间
//    官方固定节拍；单键 tap 路径 0x49740-0x49954 同款尾部）。
// 注意：KeycodeForKey 无 shift 出参（批次 6 P3）——本序列不带 needShift 位；
// NP 死 pid 投递不可观测（[E] 全 true 双侧一致），注入保真按反汇编逐块对齐 [I]。
'''

NEW_COMMENT = r'''// [S+二进制] micro-stray S5：官方 QueuePressKeyToPid lambda（0x49410-0x49a68）逐块。
// [批次25 pressmod25 勘误] 旧注把「纯修饰和弦」分支的序列写成了全部分支。token 先分进
// mods / keys 两个表（ModifierFlag 0x49514-0x495bc）；keys 多于 1 个 → false（0x495e0）。
//  有终键（keys 恰 1 个，0x49604-0x49880）：修饰键只经 ModifierFlag 累进成 acc，不发修饰键
//    本身的事件 → 终键 keyDown（SetFlags acc，0x49744-0x49824）→ 终键 keyUp（同 flags，
//    0x49828-0x4985c）→ 尾部 20ms（0x49880，0x1312d00ns）。
//  纯修饰（keys 空，0x4963c-0x49a0c）：
//   ① 前向 down：逐修饰 token——ModifierFlag→f、KeycodeForKey→kc（0x49698/0x4969c），
//     CGEventCreateKeyboardEvent(NULL,kc,down=true)（0x496ac w2=1），flags 累进
//     （acc|=f 后 SetFlags(acc)，0x496b8 orr + 0x496c4 SetFlags）；windowId!=0 走
//     ZCodePostKeyboardEventToWindow(e,pid,wid)（0x496d4）否则 CGEventPostToPid(pid,e)
//     （0x496ec）→CFRelease；token 入 pressed 列（0x49700）。任一步失败整体 false。
//   ② 倒序 up：pressed 自尾向前（0x49968 ldr/sub #0x18 反向游标）——acc &= ~f
//     （0x4999c bic）后 keyUp 带剩余 flags（0x499c0 SetFlags(x21)）→ post → release。
//   ③ 尾部 20ms pacing（0x49a0c sleep 0x1312d00ns=20ms）。
//  [E] 测试靶原始事件日志（v3.3 --rlog，2026-11-24）：cmd+a → [a↓ cmd][a↑ cmd]；
//  cmd+shift → [cmd↓][shift↓][shift↑][cmd↑]；各事件间隔 0ms。hold 路径
//  （PostKeyChordToPidDown/Up，官方 hold lambda 0x4ca50）两种情况都发修饰键事件，两侧同。
// 注意：KeycodeForKey 无 shift 出参（批次 6 P3）——本序列不带 needShift 位。
'''

OLD_FUNC = r'''static bool PostKeyChordOfficial(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId)) return false;
  bool ok = PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // ④ 0x1312d00ns
  return ok;
}
'''

NEW_FUNC = r'''static bool PostKeyChordOfficial(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  // [批次25 pressmod25] [S] 0x495fc cmp #0x18 按 keys 个数分两支；[E] 见上方勘误注。
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty()) {
    // 有终键：修饰键只并入 flags，不发修饰键本身的事件
    if (!PostKeyChordOneToPid(pid, finalKey, acc, true, windowId)) return false;
    ok = PostKeyEventToPid(pid, finalKey, false, acc, windowId);
  } else {
    // 纯修饰：前向修饰键 down（flags 累进）→ 倒序 up（flags 递减）
    if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId)) return false;
    ok = PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // 尾部 0x1312d00ns
  return ok;
}
'''

OPS = [
    ("PM25-1 PostKeyChordOfficial", OLD_FUNC, NEW_FUNC),
    ("PM25-2 序列注释勘误", OLD_COMMENT, NEW_COMMENT),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pressmod25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[pressmod25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[pressmod25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[pressmod25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[pressmod25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[pressmod25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
