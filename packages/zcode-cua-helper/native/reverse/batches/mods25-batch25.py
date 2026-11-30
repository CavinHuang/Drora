#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""mods25 clickAtPoint / drag / dragAsync 的修饰键解析与实况回落（批次 25，2026-11-24）——mods25-batch25.py

代码轴复查（/tmp/cua-parity/cp25-input.md）里 Drag / DragAsync「missing _CGEventSourceFlagsState」
与 ClickAtPoint「missing」项，对读官方三处：

  ClickAtPoint@0x1a7a0   x23 = ParseModifierFlags(第 5 参)；非零短路；为 0 且串空 →
                         x23 = CGEventSourceFlagsState(0) & 0x9e0000（0x1a800-0x1a80c）；
                         非空串解析为 0 → 恒 0（0x1a7c4）
  Drag@0x1c350           同形（0x1c358 cbnz / 0x1c370 cbnz / 0x1c374-0x1c384）
  DragAsync@0x1cb54      同形（0x1cb5c cbnz / 0x1cb74 cbz / 0x1cbbc-0x1cbc8）

三处用的都是 `ParseModifierFlags@0x4e334`（'+' 分段、trim、大小写不敏感、cmd/⌘→command、
option→alt、control→ctrl 别名归一，未知 token 忽略）。

我方修前：
  ClickAtPoint  实况回落已有，但解析用子串搜索的 `ModifierFlags@0x5c464`（大小写敏感、无 '+' 分段）
  Drag          同上，且没有实况回落（flags 恒取解析值）
  DragAsync     解析对，没有实况回落（旧注「行为分歧登记，不跨域补写」）

后果（事件 flags 面）：
  modifiers="Shift"        官方 shift 位          我方修前 0
  modifiers="CMD+a"        官方 cmd 位            我方修前 0（子串 "cmd" 大小写不敏感？否——0）
  modifiers="xx cmd xx"    官方 0（未知 token）   我方修前 cmd 位（子串命中）
  modifiers 缺席 / ""      官方继承用户实况按住的修饰键（shift|ctrl|alt|cmd|fn）
                           我方 Drag / DragAsync 恒 0

修改（4 op）：
  M25-1 ParseModifierFlags 前向声明（ClickAtPoint / Drag 位于其定义点之前）
  M25-2 ClickAtPoint 改用 ParseModifierFlags
  M25-3 Drag 改用 ParseModifierFlags + 实况回落
  M25-4 DragAsync 补实况回落

`ModifierFlags@0x5c464`（官方 background_input TU 的子串形）保留定义以对齐符号面，主 TU 内已无调用点。

用法：
  python3 mods25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [MODS25-BATCH25-APPLIED]"

OPS = [
    ("M25-1 ParseModifierFlags 前向声明",
     '''  if (s.find("ctrl") != std::string::npos || s.find("control") != std::string::npos)
    f |= kCGEventFlagMaskControl;
  return f;
}
''',
     '''  if (s.find("ctrl") != std::string::npos || s.find("control") != std::string::npos)
    f |= kCGEventFlagMaskControl;
  return f;
}
// [批次25 mods25] ClickAtPoint / Drag 位于 ParseModifierFlags 定义点（下方 ToPid 段）之前，先行声明。
static uint32_t ParseModifierFlags(const std::string &s);
'''),
    ("M25-2 ClickAtPoint 改用 ParseModifierFlags",
     '''    const uint64_t parsed = hasModArg ? ModifierFlags(modStr) : 0;
''',
     '''    // [批次25 mods25] [S] 0x1a7a0：官方用 ParseModifierFlags（'+' 分段、大小写不敏感、别名归一），
    // 不是子串搜索的 ModifierFlags。缺席时 modStr 为空 → 解析为 0 → 走实况回落。
    const uint64_t parsed = ParseModifierFlags(modStr);
'''),
    ("M25-3 Drag 改用 ParseModifierFlags + 实况回落",
     '''  // [S] modifiers 同 clickAtPoint：官方 ModifierFlags 子串搜索（永不失败）。
  uint64_t flags = 0;
  if (info.Length() > 5 && info[5].IsString())
    flags = ModifierFlags(info[5].As<Napi::String>().Utf8Value());
''',
     '''  // [批次25 mods25] [S] 官方 Drag@0x1c350：ParseModifierFlags(第 6 参)；解析为 0 且串为空（缺席/空串）
  // → 取实况修饰键 CGEventSourceFlagsState(CombinedSessionState) & 0x9e0000（0x1c374-0x1c384，五位
  //= fn|cmd|alt|ctrl|shift）；非空串解析为 0 → 恒 0。旧稿用子串搜索的 ModifierFlags 且不回落实况。
  std::string dragMods;
  if (info.Length() > 5 && info[5].IsString())
    dragMods = info[5].As<Napi::String>().Utf8Value();
  uint64_t flags = ParseModifierFlags(dragMods);
  if (flags == 0 && dragMods.empty())
    flags = CGEventSourceFlagsState((CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) &
            0x9e0000;
'''),
    ("M25-4 DragAsync 补实况回落",
     '''  // [S] 0x1cb54 ParseModifierFlags(第5参)。[E] 缺/空串官方回取实况修饰键
  // CGEventSourceFlagsState(0)&0x9e0000（0x1cbbc-0x1cbc8）——micro-stray 限制 4
  // 域外登记族，本仓沿 sync Drag 既有承载 flags=0（行为分歧登记，不跨域补写）。
  uint64_t flags = 0;
  if (info.Length() > 5 && info[5].IsString())
    flags = ParseModifierFlags(info[5].As<Napi::String>().Utf8Value());
''',
     '''  // [批次25 mods25] [S] 0x1cb54 ParseModifierFlags(第 6 参)；解析为 0 且串空 → 实况修饰键
  // CGEventSourceFlagsState(0)&0x9e0000（0x1cbbc-0x1cbc8）；非空串解析为 0 → 恒 0。旧注「行为
  // 分歧登记」项本批闭合。
  std::string dragMods;
  if (info.Length() > 5 && info[5].IsString())
    dragMods = info[5].As<Napi::String>().Utf8Value();
  uint64_t flags = ParseModifierFlags(dragMods);
  if (flags == 0 && dragMods.empty())
    flags = CGEventSourceFlagsState((CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) &
            0x9e0000;
'''),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: mods25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[mods25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[mods25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[mods25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[mods25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[mods25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
