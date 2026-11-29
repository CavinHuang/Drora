#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""glob25 全局注入族：按键修饰键事件、keyDown/UpGlobal 抬起半段、按钮名大小写（批次 25，2026-11-24）
——glob25-batch25.py

发现方式：行为矩阵 B 层全局注入段（`--only-global`，需要测试靶在前台，解锁且机器空闲才跑）第一次
用测试靶原始事件日志（v3.3 --rlog）作证据。133 例 = 90 same + 21 stable + 3 timing + 15 noisy +
4 order-sensitive。stable 的 17 例指向三处：

## 一、pressKeyGlobal("shift+a") 多发一对修饰键事件（8 例：shift+a / cmd+a / ctrl+a / alt+a /
##     cmd+shift+a / cmd+left / alt+left / cmd+right）
  官方  [a↓ flags=shift] [a↑ flags=shift]
  我方  [shift↓ flags=shift] [a↓ flags=shift] [a↑ flags=shift] [shift↑ flags=0]
和 pressmod25（ToPid 路径）是同一个错：全局路径的 `PostKeyChordGlobal` 也把 hold 的序列
（修饰键 down → 终键 → 修饰键 up）用在了 press 上。

[S] PressKeyGlobal@0x2236c 核心段（0x2286c–0x22a08）：
  终键分支：0x22904/0x22908 → 终键 down（flags = 全部修饰键累进）0x22914 → 终键 up 0x2292c →
            sleep 20ms（0x2294c，0x1312d00ns）→ 直接去 0x22a54 收尾（不经修饰键 down/up）
  纯修饰分支：0x22898 循环——acc |= ModifierFlag(m) → PostKeyEventGlobal(m, true, acc) 0x228bc
            （0x22974/0x22978：keys 为空 → 0x229a8）→ 倒序循环 ModifierFlag → acc &= ~f →
            PostKeyEventGlobal(m, false, acc) 0x229e4 → sleep 20ms（0x22a08）
  两段之间没有 sleep。

## 二、keyDownGlobal / keyUpGlobal 的抬起半段（9 例：shift / cmd / alt / ctrl / cmd+shift / SHIFT /
##     up-without-down / mismatch / cmd+press+up）
  keyUpGlobal("cmd+shift")  官方 [shift↑ flags=cmd] [cmd↑ flags=0]      我方 [cmd↑ cmd] [shift↑ cmd|shift]
  keyUpGlobal("shift")      官方 [shift↑ flags=0]                       我方 [shift↑ flags=shift]
  keyUpGlobal("cmd")（没有按下的 shift）官方 [cmd↑ flags=0]             我方 [cmd↑ flags=cmd]
即官方抬起半段是倒序、且 flags 是「松开这一个之后还按着的」。

[S] PostChordHalfGlobal@0x51d50：0x51eb8–0x51ecc 先把全部修饰键位 OR 成 total；
  按下半段（w19=1）0x51ed0 起：前向 acc |= f → PostKeyEventGlobal(m, true, acc) 0x51f30 → 终键 down；
  抬起半段（w19=0 → 0x51f98）：终键 up（flags=total）0x51fac → 倒序 total &= ~f →
  PostKeyEventGlobal(m, false, total) 0x51fe0–0x51ff8 → 尾部 20ms。
  「终键 + 修饰键」的半段形态没有实测用例，按该读法实现。

## 三、按钮名大小写（2 例：clickAtPoint "LEFT"、drag "LEFT"）
  官方 true（照常点击 / 拖拽）；我方 TypeError "… button must be 'left', 'right', or 'middle'"。
[S] 官方在解析按钮前先过 `LowerTrim`（转小写 + 去首尾空白）：ClickAtPoint@0x1a1ec、Drag@0x1bdd4、
  DragToPid、MouseDown@0x1cf54（0x1d1fc）、MouseUp@0x1d684（0x1d898）、MouseDownToPid、
  MouseUpToPid 各一处 LowerTrim 调用，随后 ResolveMouseButton 做字节比对。scrollAt / scrollToPid 的
  方向名我方早已 LowerTrim。

修改（10 op）：
  GB25-1/2  ClickAtPoint：LowerTrim 前向声明 + 按钮串 LowerTrim
  GB25-3    MouseDown / MouseUp：按钮串 LowerTrim
  GB25-4    MouseDownToPid / MouseUpToPid：同
  GB25-5/6/7 Drag / DragAsync / DragToPid：同
  GB25-8    PostKeyChordGlobal 改两分支（同 pressmod25 的 ToPid 形）
  GB25-9    PostChordHalfGlobal 抬起半段改倒序递减

未做（见 parity-findings G24）：mouseUp 没有对应 mouseDown 时官方 false（0xbbe74 状态字节，
ClickAtPoint / MoveTo / ScrollAt / MouseDown / MouseUp / PerformGlobalDrag 六个函数共 19 处访问，
是一个完整的合成按键状态机，本批没有读完）；clickElementAtPoint 的 JPEG 截图字节差。

用法：
  python3 glob25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [GLOB25-BATCH25-APPLIED]"

LT = "  // [批次25 glob25] [S] 官方 Utf8Value 后先过 LowerTrim（转小写 + 去首尾空白）再 ResolveMouseButton\n  // ——[E] clickAtPoint(…,\"LEFT\") / drag(…,\"LEFT\") 官方 true，我方修前 TypeError。\n"

OPS = [
    ("GB25-1 ClickAtPoint LowerTrim 前向声明", 1,
     "Napi::Value ClickAtPoint(const Napi::CallbackInfo &info) {\n",
     "static std::string LowerTrim(std::string s);  // [批次25 glob25] 定义在 MouseUp 之后；ClickAtPoint 位于定义点之前\n"
     "Napi::Value ClickAtPoint(const Napi::CallbackInfo &info) {\n"),
    ("GB25-2 ClickAtPoint 按钮 LowerTrim", 1,
     "  std::string buttonStr = info[2].As<Napi::String>().Utf8Value();\n"
     "  double clicksD = info[3].As<Napi::Number>().DoubleValue();\n",
     "  std::string buttonStr = info[2].As<Napi::String>().Utf8Value();\n"
     + LT +
     "  buttonStr = LowerTrim(buttonStr);\n"
     "  double clicksD = info[3].As<Napi::Number>().DoubleValue();\n"),
    ("GB25-3 MouseDown/MouseUp 按钮 LowerTrim", 2,
     "  std::string b = info[0].As<Napi::String>().Utf8Value();\n",
     "  std::string b = info[0].As<Napi::String>().Utf8Value();\n"
     + LT +
     "  b = LowerTrim(b);\n"),
    ("GB25-4 MouseDownToPid/MouseUpToPid 按钮 LowerTrim", 2,
     "  std::string bstr = info[1].As<Napi::String>().Utf8Value();\n",
     "  std::string bstr = info[1].As<Napi::String>().Utf8Value();\n"
     + LT +
     "  bstr = LowerTrim(bstr);\n"),
    ("GB25-5 Drag 按钮 LowerTrim", 1,
     "  std::string buttonStr = info[4].As<Napi::String>().Utf8Value();\n"
     "  // [E] 层2a 四坐标有限：(NaN,2,3,4,\"zzz\") → 此错先于按钮错。\n",
     "  std::string buttonStr = info[4].As<Napi::String>().Utf8Value();\n"
     + LT +
     "  buttonStr = LowerTrim(buttonStr);\n"
     "  // [E] 层2a 四坐标有限：(NaN,2,3,4,\"zzz\") → 此错先于按钮错。\n"),
    ("GB25-6 DragAsync 按钮 LowerTrim", 1,
     "  const std::string buttonStr = info[4].As<Napi::String>().Utf8Value();\n",
     (LT + "  const std::string buttonStr = LowerTrim(info[4].As<Napi::String>().Utf8Value());\n")),
    ("GB25-7a DragToPid 按钮 LowerTrim（枚举门）", 1,
     "  if (!IsValidButton(info[5].As<Napi::String>().Utf8Value())) {\n"
     "    Napi::TypeError::New(env,\n"
     "        \"dragToPid: button must be 'left', 'right', or 'middle'\")\n",
     (LT +
     "  const std::string dbtn = LowerTrim(info[5].As<Napi::String>().Utf8Value());\n"
     "  if (!IsValidButton(dbtn)) {\n"
     "    Napi::TypeError::New(env,\n"
     "        \"dragToPid: button must be 'left', 'right', or 'middle'\")\n")),
    ("GB25-7b DragToPid 按钮 LowerTrim（取键）", 1,
     "  int button = ButtonForString(info[5].As<Napi::String>().Utf8Value());\n",
     "  int button = ButtonForString(dbtn);\n"),
    ("GB25-8 PostKeyChordGlobal 两分支", 1,
     '''static bool PostKeyChordGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey) {
  uint64_t acc = 0;
  bool ok = true;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) ok = false;
  }
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) ok = false;
    if (!PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x2294c
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
    acc &= ~(uint64_t)it->second;
    if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x22a08
  return ok;
}
''',
     '''static bool PostKeyChordGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey) {
  // [批次25 glob25] [S] PressKeyGlobal@0x2236c 两分支（同 ToPid 闭包 0x49410 的形）：
  //   有终键：修饰键只并入 flags，不发修饰键本身的事件——终键 down / up（flags=全部修饰键累进）
  //          → 20ms（0x2294c）→ 收尾。
  //   纯修饰：前向 down（flags 累进，0x228bc）→ 倒序 up（flags 递减，0x229e4）→ 20ms（0x22a08）；
  //          两段之间没有 sleep。
  // [E] pressKeyGlobal("shift+a") 官方 [a↓ shift][a↑ shift]；我方修前多发 [shift↓]…[shift↑]。
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) ok = false;
    if (!PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc)) ok = false;
    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x2294c
    return ok;
  }
  acc = 0;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) ok = false;
  }
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
    acc &= ~(uint64_t)it->second;
    if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x22a08
  return ok;
}
'''),
    ("GB25-9 PostChordHalfGlobal 抬起半段", 1,
     '''static bool PostChordHalfGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, bool keyDown) {
  uint64_t acc = 0;
  bool ok = true;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobal(mt.first, keyDown, (CGEventFlags)acc)) ok = false;
  }
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobal(finalKey, keyDown, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
  return ok;
}
''',
     '''static bool PostChordHalfGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, bool keyDown) {
  // [批次25 glob25] [S] PostChordHalfGlobal@0x51d50：
  //   按下半段（w19=1）：前向 acc |= f → PostKeyEventGlobal(m, true, acc) 0x51f30 → 终键 down。
  //   抬起半段（w19=0）：终键 up（flags = 全部修饰键 OR，0x51eb8–0x51ecc）0x51fac → 倒序
  //     total &= ~f → PostKeyEventGlobal(m, false, total) 0x51fe0–0x51ff8。
  //   旧稿两段同一个循环（前向、恒累进），抬起事件带着「自己那一位」。
  // [E] keyUpGlobal("cmd+shift") 官方 [shift↑ cmd][cmd↑ 0]，我方修前 [cmd↑ cmd][shift↑ cmd|shift]。
  uint64_t total = 0;
  for (const auto &mt : modTokens) total |= mt.second;
  bool ok = true;
  if (keyDown) {
    uint64_t acc = 0;
    for (const auto &mt : modTokens) {
      acc |= mt.second;
      if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) ok = false;
    }
    if (!finalKey.empty() && !PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) ok = false;
  } else {
    if (!finalKey.empty() && !PostKeyEventGlobal(finalKey, false, (CGEventFlags)total)) ok = false;
    for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
      total &= ~(uint64_t)it->second;
      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)total)) ok = false;
    }
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
  return ok;
}
'''),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: glob25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[glob25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 {n}）" for name, n, old, _ in OPS if src.count(old) != n]
    if bad:
        print("[glob25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[glob25-batch25] --check 通过（{len(OPS)} 组锚全部按期望次数命中，未写入）")
        return 0
    out = src
    for name, _n, old, new in OPS:
        out = out.replace(old, new)
        print(f"[glob25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[glob25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
