#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""λ 类型参数 __func 族·DragAsync $_0 bool()（批次 18-F2，2026-11-22）——
batch18-f2-dragasync-lambda-batch18.py

任务=收官施工2 F2：DragAsync $_0 std::function 族 8 枚/712B（std-template 桶，
0x4ef30-0x4f1b4；missing.txt:46-53）。终局=8/8 双侧完整 mangled 名 join 收敛，
official-only 173→165（−712B 恰删 8 行、ADDED=0）。

【计数域护栏（本批独立性判据）】DragAsync λ=函数体直系（ZN…DragAsync…EE3$_0
单层作用域，编号=函数内序 bibao17 §一.2:27）；λ 未入任何 block 载体（bibao17
Pasteboard writeBlock 先例路径禁令）——与 F1（OpenApp block-literal 域）正交。

【施工面】本仓 DragAsync 旧=纯验证桩（粗校验→ResolvedBoolPromise(ok)，无
worker/无 λ）；官方 0x1c598 成功路径=细解析→λ $_0→C1 转换→nothrow new
InputWorker→Queue→worker promise。本批按官方实录重建成功路径：
- λ 捕获集 13 字段/92B 逐位（C1@0x4ef30 反汇编：4×double[+0x00..0x1f]+string
  值捕[+0x20..0x37]+down/up/dragType/button[+0x38..0x47]+flags u64[+0x48]+
  ghost 采样 bool[+0x50]+pid i32[+0x54]+windowId u32[+0x58]）；
- λ 体=PerformGlobalDrag 直调（clEv@0x4f1b4 载出 13 值+w7=pipPrepare 恒 1）；
- InputWorker 参形=0x1ccf4 实录 (env,fn,verified=false,now+2s,空 failureProbe,
  slot=0,空 session)；nothrow new(264B) 失败→promise false（0x1cc58）；
- 门序=ResolveMouseButton 假→promise false（0x1cb80）→FreshAXIsTrusted 假→
  同（0x1cb48）；粗校验/元数 TypeError 桩面原样保留（[E] 信封不动）。

【触发策略（候选矩阵，沙箱逐个独立发射实测）】
- Cand-A（采）=QHK 形 lvalue 传递+13 捕获集：C1 体积自然越内联阈（QHK 7 捕获
  三档均内联=buhuo15 台账；本批 13 捕获/92B+string 深拷贝 EH 面）→ C1+__func
  7 枚全外联，8/8 一次到位，无需属性钩子；
- Cand-A2 宿主 no_outline：_OUTLINED_FUNCTION_5 未除（冷分裂段不受属性覆盖）✗；
- Cand-B 宿主 optnone（含访问器双保险形）：C1 在位但 extra +14（λ 拷贝构造/
  析构 $_0C1ERKS4_/$_0D1Ev+Napi 访问器+chrono 族 -O0 外联泄漏）✗；
- Cand-C ctor noinline：外联化 InputWorkerC1 调用但双 function 参数临时析构
  仍在调用方帧（by-value 参数构造/析构恒在 caller）✗。

【副作用面（实测登记，交整合员）】
- OpenApp block-literal 族 7 枚 $_16→$_17 族内改名（extra 归属不变 7→7）：
  本批 λ 落 DragAsync 宿主（TU 序先于 OpenApp）消耗 1 个 TU 级编号——向官方
  $_17 靠近 1 步（先例=bibao17 §四.3 $_14→$_16；该族=buhuo15 行 28-66 移交
  F1 续批面，合并序 F1 先并→F2 后并，重建后计数基线=合并后态 bibao17 §七.2）；
- machine outliner 工件 _OUTLINED_FUNCTION_5（12B，extra +1）：DragAsync.cold.1
  两枚 std::function 参数临时析构同形段（虚派发尾 ldr/ldr/br）——Cand-A2/B/C
  三档抑制均失败（见上矩阵），编译形态工件登记（同族基线 _3/_4=既有登记面）；
  ours-extra 229→230（净 +1）。

【[E] 行为分歧登记（官方在位、本批不承载）】
- modifiers 缺/空串官方回取实况修饰键 CGEventSourceFlagsState(0)&0x9e0000
  （0x1cbbc-0x1cbc8）——micro-stray 限制 4 域外登记族，沿 sync Drag 既有承载
  flags=0；
- 会话槽计数门（0xbb+0xee8 casal 8 槽上限>7→promise false，0x1cbd8-0x1cc08）
  ——ghost 会话域所有物不跨域补写；
- ghost 采样=GhostCursorOverlayEnabledForQueue() 读 g_ghostEnabled（官方
  _ghost_cursor_enabled@0x5d2a8 同面；恒 false 承载=sync Drag 注释同律）。

用法：
  python3 batch18-f2-dragasync-lambda-batch18.py <generate-mac-rebuilt.py>          # 应用
  python3 batch18-f2-dragasync-lambda-batch18.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用（标记在位）退出 0；锚缺失/不唯一退出 2。
"""

import sys

SENTINEL = "[batch18-F2] 官方 DragAsync@0x1c598 成功路径"

OPS_META = [
    {
        "id": "F2-1-DragAsync-lambda-host-rebuild",
        "old": '  bool ok = IsArgNumber(info, 0) && IsArgNumber(info, 1) && IsArgNumber(info, 2) &&\n            IsArgNumber(info, 3) && IsArgString(info, 4) &&\n            IsValidButton(info[4].As<Napi::String>().Utf8Value());\n  return ResolvedBoolPromise(info.Env(), ok);  // [E] [1,2,3,4,"x"] → promise false\n}',
        "new": '  bool ok = IsArgNumber(info, 0) && IsArgNumber(info, 1) && IsArgNumber(info, 2) &&\n            IsArgNumber(info, 3) && IsArgString(info, 4) &&\n            IsValidButton(info[4].As<Napi::String>().Utf8Value());\n  if (!ok) return ResolvedBoolPromise(info.Env(), false);  // [E] [1,2,3,4,"x"] → promise false\n  // [S][batch18-F2] 官方 DragAsync@0x1c598 成功路径（0x1cb04-0x1cd2c 实录）：\n  // 细解析 → λ $_0 → std::function<bool()> C1 转换 → nothrow new InputWorker →\n  // Queue → worker promise。\n  const double fx = info[0].As<Napi::Number>().DoubleValue();\n  const double fy = info[1].As<Napi::Number>().DoubleValue();\n  const double tx = info[2].As<Napi::Number>().DoubleValue();\n  const double ty = info[3].As<Napi::Number>().DoubleValue();\n  const std::string buttonStr = info[4].As<Napi::String>().Utf8Value();\n  CGEventType down = kCGEventLeftMouseDown, up = kCGEventLeftMouseUp,\n              dragType = kCGEventLeftMouseDragged;\n  CGMouseButton button = kCGMouseButtonLeft;\n  // [S] 0x1cb40 ResolveMouseButton(str,down,up,drag,button) 假 → 0x1cb80\n  // ResolvedBoolPromise(env,false)。\n  if (!ResolveMouseButton(buttonStr, down, up, dragType, button))\n    return ResolvedBoolPromise(env, false);\n  // [S] 0x1cb48 FreshAXIsTrusted 假 → 同 promise false（只读 API）。\n  if (!FreshAXIsTrusted()) return ResolvedBoolPromise(env, false);\n  // [S] 0x1cb54 ParseModifierFlags(第5参)。[E] 缺/空串官方回取实况修饰键\n  // CGEventSourceFlagsState(0)&0x9e0000（0x1cbbc-0x1cbc8）——micro-stray 限制 4\n  // 域外登记族，本仓沿 sync Drag 既有承载 flags=0（行为分歧登记，不跨域补写）。\n  uint64_t flags = 0;\n  if (info.Length() > 5 && info[5].IsString())\n    flags = ParseModifierFlags(info[5].As<Napi::String>().Utf8Value());\n  // [S] 0x1cb14/0x1cb24 ghost 目标 pid（第6参）/windowId（第7参）。\n  const int32_t ghostPid = OptionalGhostTargetPid(info, 6);\n  const uint32_t ghostWindowId = OptionalGhostTargetWindowId(info, 7);\n  // [S] 0x1cbcc _ghost_cursor_enabled 采样值捕获（官方 λ+0x50 位，strb w24）。\n  // 本仓 GhostCursorOverlayEnabledForQueue=同面读 g_ghostEnabled（恒 false 承载\n  // ＝sync Drag λ 注释同律，ghost 域所有物不跨域补写）。\n  const bool ghostEnabled = GhostCursorOverlayEnabledForQueue();\n  // [S][batch18-F2] 官方 λ $_0＝函数体直系（编号=函数内序，本函数唯一 λ）：\n  // C1@0x4ef30 捕获集 13 字段/92B 逐位（4×double[+0x00..0x1f]+string 值捕\n  // [+0x20..0x37]+down/up/dragType/button[+0x38..0x47]+flags u64[+0x48]+ghost\n  // 采样 bool[+0x50]+pid i32[+0x54]+windowId u32[+0x58]）；体＝PerformGlobalDrag\n  // 直调（官方 clEv@0x4f1b4 载出 13 值+w7=pipPrepare 恒 1——与 sync Drag w7=0\n  // 异位为官方实录，非笔误）。\n  // [E] 0x1cbd8-0x1cc08 会话槽计数门（[0xbb+0xee8] casal 8 槽上限，>7 →\n  // ResolvedBoolPromise(false)）不承载——ghost 会话域所有物，登记行为分歧。\n  auto perform = [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags,\n                  ghostEnabled, ghostPid, ghostWindowId]() -> bool {\n    return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType,\n                             button, flags, ghostEnabled, /*pipPrepare=*/true,\n                             ghostPid, ghostWindowId);\n  };\n  // [S] 0x1cc20 nothrow new(0x108=264B) 失败 → 0x1cc58 promise false；\n  // ctor 参=0x1ccf4 实录 (env,fn,verified=false[w3=0],now+2s[0x77359400ns],\n  // 空 failureProbe[x5 空对象],slot=0[w6=0],空 session[x7 全零串])。\n  // lvalue 传递（拷贝转换路径）＝QHK 0x4c490 C1 形态对位同源。\n  InputWorker *w = new (std::nothrow)\n      InputWorker(env, perform, /*verified=*/false,\n                  std::chrono::steady_clock::now() +\n                      std::chrono::nanoseconds(2000000000),\n                  std::function<bool()>(), /*slot=*/0, std::string());\n  if (w == nullptr) return ResolvedBoolPromise(env, false);\n  w->Queue();\n  return w->Promise();\n}',
    },
]

WITNESSES = [
    ('W1-dragasync-host', 'Napi::Value DragAsync(const Napi::CallbackInfo &info) {'),
    ('W2-inputworker-ctor', 'InputWorker(Napi::Env env, std::function<bool()> perform, bool verified,'),
    ('W3-performglobaldrag', 'static bool __attribute__((used)) PerformGlobalDrag('),
    ('W4-resolvemousebutton', 'static bool __attribute__((used)) ResolveMouseButton(const std::string &buttonStr,'),
    ('W5-optionalghost-decl', 'static int32_t OptionalGhostTargetPid(const Napi::CallbackInfo &info, size_t idx);'),
    ('W6-ghost-queue-accessor', 'static bool GhostCursorOverlayEnabledForQueue();'),
    ('W7-holdkey-inputworker-caller', 'InputWorker *w = new InputWorker(\n      env, std::move(performGlobal), false,')
]


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]
    try:
        text = open(target, encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {target}: {e}")
        return 2
    applied = text.count(SENTINEL) >= 1
    for wid, pat in WITNESSES:
        cnt = text.count(pat)
        if cnt != 1:
            print(f"WITNESS-FAIL: {wid} count={cnt} != 1（施工前提变动，须重验）")
            return 2
    if applied:
        print("已应用（检测到 batch18-F2 标记，证人锚全在位）")
        return 0 if check_only else 3
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
        if not check_only:
            text = text.replace(op["old"], op["new"], 1)
    if check_only:
        print(f"check OK: {len(OPS_META)}/{len(OPS_META)} ops + "
              f"{len(WITNESSES)}/{len(WITNESSES)} witnesses 全命中（未应用态）")
        return 0
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {len(OPS_META)}/{len(OPS_META)} ops + witnesses {len(WITNESSES)} -> {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
