#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""输入时序语义（批次 24，2026-11-23）——shuru24-batch24.py

任务=矩阵实锤 4 项行为差距对齐官方（parity-findings.md G1/G2/G3/G10，运行记录
/tmp/cua-parity/runs/ a-generic+full-unlocked+b-v2；逐项 [S] 反汇编证据与复测
见 shuru24-batch24.md）：
  G1  pressKeyToPid/Verified("return"/"escape") 残缺序列——官方 LowerTrim@0x48c58
      尾段别名归一化（return→enter 0x490ac/escape→esc 0x490e0 等）缺位，终键 up
      thin 形（0x49d90 直查 84 表）miss → 只发 keyDown、promise false。补归一化
      （消费端 ParseKeyToken 幂等，解析面零变化）。
  G2  cancelInputHoldsForSession——官方（0x25e4c）空串返 false、非空 per-key
      一次性锁存（0x26060 emplace→pair.second）、无跨会话取消；g_anySessionCancelDone
      并集承载退役；holdKeyGlobal/holdKeyToPidVerified 会话键透传（官方 wrapper
      0x2502c/0x18808 读参面）；ToPid hold λ/全局同步/异步 hold 补官方取消门。
  G3  cancelPendingInputHolds——官方字节置位+notify_all（0x261ec/0x261fc）唤醒
      在途全局异步 hold；旧实现漏槽 → 等满时长 true 落定。补槽取消。
  G10 holdKey dur=0 族——(a) holdKeyToPidVerified dur==0 捷径（keycode 形
      PostKeyEventToPid，CuaEventSource 源继承 0x20000000）退役，官方 0x188c0
      直调 QueueHoldKeyToPid worker（mods=0/dt=0）；(b) HoldKeyChordGlobal 官方
      序列重排：down/up 无逐键 pacing、时长等待=WaitForInputHold（可取消）、
      全序列尾单点 20ms（0x511f0）——旧终键 down 后 20ms（dt=21/64/228）收口。
用法：
  python3 shuru24-batch24.py <generate-mac-rebuilt.py>          # 应用
  python3 shuru24-batch24.py <generate-mac-rebuilt.py> --check  # 只验锚与环境前提
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一/环境前提不符退出 2。
"""

import json
import os
import subprocess
import sys

SENTINEL = "[S] 批次24 输入时序"

OPS_META = json.loads(r"""
[
 {
  "id": "OP1-LowerTrim 别名归一",
  "old": "  std::string out;\n  out.reserve(e - b);\n  for (size_t i = b; i < e; i++) {\n    char c = s[i];\n    out.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));\n  }\n  return out;\n}\nNapi::Value ScrollAt(const Napi::CallbackInfo &info) {",
  "new": "  std::string out;\n  out.reserve(e - b);\n  for (size_t i = b; i < e; i++) {\n    char c = s[i];\n    out.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));\n  }\n  // [S] 批次24 输入时序（G1）：官方 LowerTrim@0x48c58 尾段别名归一化\n  // （0x48e04-0x490f0 逐字比较+SSO 直写）：cmd/⌘→command（0x49070 写 7B\n  // \"command\"；⌘ 比较点 0x48e98 半字 0x8ce2+字节 0x98）、return→enter（0x490ac\n  // 写 5B；比较点 0x48e18 w11=0x75746572 \"retu\"+0x48e28 w10=0x6e72 \"rn\"）、\n  // escape→esc（0x490e0 写 3B；0x48e50 \"esca\"+0x48e58 \"pe\"）、option→alt\n  // （0x48ff4 写 3B \"alt\"）、control→ctrl（0x48f48 尾调串构造，字面 0xab2e2）。\n  // 根因（G1）：旧实现仅小写+trim，ParseKeyChord 终键 token 裸名入列，ToPid\n  // 终键 up 走官方键名 thin 形（PostKeyEventToPid@0x49d5c 直查 84 表——0x49d90\n  // bl KeycodeForKey 无再归一化）：\"return\"/\"escape\" 不在表 → up 缺发、序列\n  // false（矩阵 B/pressKeyToPid/return|escape：官方 keyDown+keyUp kc=36/53\n  // 成对 ret=true；我方仅 keyDown ret=false）。消费端 ParseKeyToken 自带同款\n  // 幂等归一化（批次6 ⑤ return→enter 段保留），历批解析面零变化；ScrollAt/\n  // ScrollToPid 四向名（up/down/left/right）无别名交叠，值面不变。\n  if (out == \"cmd\" || out == \"\\xe2\\x8c\\x98\") out = \"command\";\n  else if (out == \"return\") out = \"enter\";\n  else if (out == \"escape\") out = \"esc\";\n  else if (out == \"option\") out = \"alt\";\n  else if (out == \"control\") out = \"ctrl\";\n  return out;\n}\nNapi::Value ScrollAt(const Napi::CallbackInfo &info) {"
 },
 {
  "id": "OP2-g_anySessionCa",
  "old": "static bool g_anySessionCancelDone = false;  // [E] 仅首次 cancelInputHoldsForSession 触发取消",
  "new": "// [S] 批次24 输入时序（G2）：官方无「任一 cs 首调全局取消」位——cs 仅向会话\n// 取消集（0xbc0e8）emplace（0x26060），不置 0xbbe72 字节、不扫注册表；旧\n// g_anySessionCancelDone 并集承载（InputHoldCancelledForSession/WaitForInputHold/\n// TryRunSynchronousInputSequence 三消费点）随本批退役。"
 },
 {
  "id": "OP3-InputHoldCance",
  "old": "// [S] 批次14 输入拆分：官方 InputHoldCancelledForSession(string const&)@0x4c3f4\n// （156B）——锁状态 mutex→取消字节（0x4c418 tbz 0xe72）置位→true；空 session→\n// false（0x4c438 cbz）；注册表 session 命中→true（0x4c448 __hash_table find）。\n// 官方 0xe72 为关队列/全量取消共用单字节（keyDownGlobal 0xe72 校验后锁存同\n// 字节）——本仓以 g_inputQueueClosed‖g_anySessionCancelDone 双标志并集等价承载\n// （两取消路径各置其一且均标挂起条目，[E] probe6 取消面历批对齐）。\nstatic bool __attribute__((used)) InputHoldCancelledForSession(const std::string &session) {\n  std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n  if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0x4c418 字节面",
  "new": "// [S] 批次14 输入拆分：官方 InputHoldCancelledForSession(string const&)@0x4c3f4\n// （156B）——锁状态 mutex→取消字节（0x4c418 tbz 0xe72）置位→true；空 session→\n// false（0x4c438 cbz）；注册表 session 命中→true（0x4c448 __hash_table find）。\n// [S] 批次24 输入时序（G2）：0xe72 字节仅 cancelPendingInputHolds 置位\n// （0x261ec strb #1），cs 不触碰——旧 g_inputQueueClosed‖g_anySessionCancelDone\n// 并集超集面退役，字节面=g_inputQueueClosed 单承载（官方 1:1）。\nstatic bool __attribute__((used)) InputHoldCancelledForSession(const std::string &session) {\n  std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n  if (g_inputQueueClosed) return true;  // [S] 0x4c418 字节面（批次24：单承载）"
 },
 {
  "id": "OP4-WaitForInputHo",
  "old": "  const auto cancelledNow = [&]() -> bool {\n    if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0xe72 并集面\n    if (session.empty()) return false;",
  "new": "  const auto cancelledNow = [&]() -> bool {\n    if (g_inputQueueClosed) return true;  // [S] 0xe72 字节面（批次24：单承载）\n    if (session.empty()) return false;"
 },
 {
  "id": "OP13-ToPid hold λ d",
  "old": "  auto perform = [holdId, pid, holdKey, durationSeconds, holdSession, verifiedResolve,\n                  holdBundle, windowId, holdTokens, holdFinalKey]() -> bool {\n    (void)durationSeconds;\n    (void)verifiedResolve;\n    (void)holdBundle;\n    // [buhuo-batch15] token 优先用队列侧预解析值（与官方 λ 内重解析逐值同——\n    // ParseKeyChord 纯函数；holdKey 值捕保留官方 0x4c010 族捕获形态）。\n    if (!PostKeyChordToPidDown(pid, holdTokens, holdFinalKey, windowId)) return false;",
  "new": "  auto perform = [holdId, pid, holdKey, durationSeconds, holdSession, verifiedResolve,\n                  holdBundle, windowId, holdTokens, holdFinalKey]() -> bool {\n    (void)durationSeconds;\n    (void)verifiedResolve;\n    (void)holdBundle;\n    // [S] 批次24 输入时序（G2）：官方 hold λ（0x4cad0-0x4cfe0，与\n    // HoldKeyChordGlobal 同构族）down 前取消门（0xe72 字节+会话集）——cs 后\n    // 同会话新 hold 拒发事件，failureProbe 归 \"cancelled\"（Verified resolve\n    // {ok:false,error:\"cancelled\"}）；旧无门面（down 全投后才等）勘误。\n    if (InputHoldCancelledForSession(holdSession)) return false;\n    // [buhuo-batch15] token 优先用队列侧预解析值（与官方 λ 内重解析逐值同——\n    // ParseKeyChord 纯函数；holdKey 值捕保留官方 0x4c010 族捕获形态）。\n    if (!PostKeyChordToPidDown(pid, holdTokens, holdFinalKey, windowId)) return false;"
 },
 {
  "id": "OP7-HoldKeyGlobal ",
  "old": "  // [E] 官方 (\"a\",-1) → false：负时长在注入前拒绝；NaN 同归 false（NaN>=0 不成立）[I]。\n  if (!(durationMs >= 0)) return Napi::Boolean::New(env, false);\n  std::string key = info[0].As<Napi::String>().Utf8Value();",
  "new": "  // [E] 官方 (\"a\",-1) → false：负时长在注入前拒绝；NaN 同归 false（NaN>=0 不成立）[I]。\n  if (!(durationMs >= 0)) return Napi::Boolean::New(env, false);\n  std::string key = info[0].As<Napi::String>().Utf8Value();\n  // [S] 批次24 输入时序（G2）：官方 wrapper 读可选第 3 参会话键（0x2502c\n  // argc≥2 门+string 校验）传入 λ→HoldKeyChordGlobal 第 3 参（取消谓词消费面\n  // 0x50e00/0x51004/0x5111c find）；旧空串丢弃面退役。\n  std::string session = IsArgString(info, 2) ? info[2].As<Napi::String>().Utf8Value()\n                                             : std::string();"
 },
 {
  "id": "OP8-HoldKeyGlobal ",
  "old": "  const bool ok = TryRunSynchronousInputSequence(\n      [key, durationMs]() -> bool {\n        // 官方 $_0 形：闭包薄壳调 HoldKeyChordGlobal（会话键空串面）。\n        return HoldKeyChordGlobal(key, durationMs, std::string());\n      });",
  "new": "  const bool ok = TryRunSynchronousInputSequence(\n      [key, durationMs, session]() -> bool {\n        // 官方 $_0 形：闭包薄壳调 HoldKeyChordGlobal（批次24 起会话键透传）。\n        return HoldKeyChordGlobal(key, durationMs, session);\n      });"
 },
 {
  "id": "OP6-HoldKeyChordGl",
  "old": "// [S] 批次14 输入拆分：官方 HoldKeyChordGlobal(string const&, double, string\n// const&)@0x50d60（1,596B）——同步全局和弦 hold 序列体：ParseKeyChord→前向修饰\n// down 累进（acc）→终键 down→保持 durationMs→终键 up 全量 acc→倒序修饰 up 递减\n//（down 半途失败尽力释放已按下修饰=官方 0x4995c 段）。参 3=会话键（本调用面\n// 恒空串；官方闭包会话消费在 WaitForInputHold 面，同步 hold 直 sleep 不消费）。\n// 行为面=[E] keyboard-e2e D1/D4 锁定逐值不变（wrapper 解析先行+本体内二次解析\n// 均纯函数同果）。\nstatic bool __attribute__((used)) HoldKeyChordGlobal(const std::string &key,\n                                                     double durationMs,\n                                                     const std::string &session) {\n  (void)session;\n  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  std::vector<std::pair<std::string, uint32_t>> modTokens;\n  std::string finalKey;\n  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;\n  bool ok = true;\n  uint64_t acc = 0;\n  for (const auto &mt : modTokens) {\n    acc |= mt.second;\n    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }\n    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n  }\n  if (ok && !finalKey.empty()) {\n    ok = PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc);\n    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n  }\n  if (ok) {\n    if (!(durationMs <= 0))\n      std::this_thread::sleep_for(std::chrono::milliseconds((long long)durationMs));\n    if (!finalKey.empty())\n      ok = PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc);\n    for (auto it = modTokens.rbegin(); ok && it != modTokens.rend(); ++it) {\n      acc &= ~(uint64_t)it->second;\n      ok = PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n  } else {\n    // down 半途失败：尽力释放已按下修饰（官方 up 阶段尽力释放剩余，0x4995c 段语义）\n    for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {\n      acc &= ~(uint64_t)it->second;\n      PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n    }\n  }\n  return ok;\n}",
  "new": "// [S] 批次24 输入时序（G10b/G2）：官方 HoldKeyChordGlobal@0x50d60 全序列重排\n// 对齐（逐块反汇编 0x50d60-0x513a0）：\n//  ① 入口取消门（0x50db4-0x50e14：锁→0xe72 字节→会话集 find）；\n//  ② 前向修饰 down：每个 down 前同门复查（0x50fd0-0x5101c），PostKeyEventGlobal\n//     acc 累进（0x51048），down 成功才入 pressed 向量（0x51050 push 族）——\n//     无逐键 pacing；\n//  ③ 终键 down（0x51164-0x51178，前置同门复查 0x510dc-0x51130），后入 pressed\n//    （0x5117c-0x51184）；\n//  ④ 时长等待=WaitForInputHold(d, session)（0x51190 bl——字节+会话集可取消\n//     谓词；dur=0 立即过：[E] B/holdKeyGlobal/a/0 官方 keyUp dt=0、/a/40 dt=40、\n//     /return/200 dt=202——down 与 up 间无任何固定 pacing）；\n//  ⑤ 释放=pressed 反向游标 up（0x511a8-0x511ec，csinv 0x511c8——修饰摘位/\n//     终键保 acc），无逐键 pacing；\n//  ⑥ 全序列尾单点 20ms（0x511f0-0x51200 sleep 0x1312d00ns）；\n//  ⑦ 返回=down 族 AND wait AND up 族（0x511e0 and 链）。\n// 旧差异（G10b 根因）：终键 down 后 20ms pacing（dt=21/64/228 三用例实证）+\n// 修饰 down/up 逐键 pacing+失败释放全量 modTokens（官方仅 pressed 面）——本批\n// 收口。会话参（G2）：官方第 3 参消费于①②③门与④等待；旧「同步 hold 直\n// sleep 不消费」注释勘误（[E] 批次10 A1 F1 系 [0,30] 闭区间+官方等待可取消面）。\nstatic bool __attribute__((used)) HoldKeyChordGlobal(const std::string &key,\n                                                     double durationMs,\n                                                     const std::string &session) {\n  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  std::vector<std::pair<std::string, uint32_t>> modTokens;\n  std::string finalKey;\n  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;\n  if (InputHoldCancelledForSession(session)) return false;  // [S] ① 0x50db4 入口门\n  bool ok = true;\n  uint64_t acc = 0;\n  std::vector<std::pair<std::string, uint32_t>> pressed;  // [S] ② 官方 pressed 向量\n  for (const auto &mt : modTokens) {\n    if (InputHoldCancelledForSession(session)) { ok = false; break; }  // [S] ② 0x50fd0 复查\n    acc |= mt.second;\n    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }\n    pressed.push_back(mt);\n  }\n  if (ok && !finalKey.empty()) {\n    if (InputHoldCancelledForSession(session)) ok = false;  // [S] ③ 0x510dc 终键前复查\n    else if (PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc))\n      pressed.push_back({finalKey, 0});\n    else ok = false;\n  }\n  if (ok) {\n    // [S] ④ 官方 0x51190 WaitForInputHold(d, session)（参单位秒，本调用面 ms\n    // /1000.0 等价）——可取消等待，出口未取消→true。\n    ok = WaitForInputHold(durationMs / 1000.0, session);\n    for (auto it = pressed.rbegin(); it != pressed.rend(); ++it) {  // [S] ⑤ 反向释放\n      if (it->second != 0) acc &= ~(uint64_t)it->second;  // [S] csinv：修饰摘位，终键（位 0）保 acc\n      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)acc)) ok = false;\n    }\n  } else {\n    // down 半途失败：仅释放已按下面（官方 pressed 反向，0x4995c 段语义）。\n    for (auto it = pressed.rbegin(); it != pressed.rend(); ++it) {\n      if (it->second != 0) acc &= ~(uint64_t)it->second;\n      PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n    }\n  }\n  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] ⑥ 尾部单点 20ms（0x511f0）\n  return ok;  // [S] ⑦ AND 链（0x511e0）\n}"
 },
 {
  "id": "OP5-TryRunSynchron",
  "old": "// [S] 批次14 输入拆分：官方 TryRunSynchronousInputSequence<λ>(λ&&)@0x50c5c\n//（HoldKeyGlobal $_0 实例，260B）/0x4e460（Drag $_0 实例，316B）——\n// g_inputPostMutex.try_lock 失败→false（0x4e494 cbz→0x4e4c4 w19=0）；锁\n// g_inputHoldMutex 读取消字节（0x4e4a4-0x4e4b8，字节 0xe72=官方关队列/全量取消\n// 共用面——本仓 g_inputQueueClosed‖g_anySessionCancelDone 并集承载+队列关\n// 旧门保留=官方字节语义超集）→已取消→解锁返 false；否则运行闭包→解锁→\n// 返闭包果（0x4e548 bl 序）。\ntemplate <typename InputSequence>\nstatic bool TryRunSynchronousInputSequence(InputSequence &&sequence) {\n  if (!g_inputPostMutex.try_lock()) return false;  // [S] 0x4e494\n  bool rejected = false;\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    rejected = g_inputQueueClosed || g_anySessionCancelDone;  // [S] 0xe72 字节面",
  "new": "// [S] 批次14 输入拆分：官方 TryRunSynchronousInputSequence<λ>(λ&&)@0x50c5c\n//（HoldKeyGlobal $_0 实例，260B）/0x4e460（Drag $_0 实例，316B）——\n// g_inputPostMutex.try_lock 失败→false（0x4e494 cbz→0x4e4c4 w19=0）；锁\n// g_inputHoldMutex 读取消字节（0x4e4a4-0x4e4b8，字节 0xe72=官方关队列/全量取消\n// 共用面——批次24 起本仓 g_inputQueueClosed 单承载=官方字节 1:1；会话取消面\n// 由闭包内 HoldKeyChordGlobal 入口门承载）→已取消→解锁返 false；否则运行\n// 闭包→解锁→返闭包果（0x4e548 bl 序）。\ntemplate <typename InputSequence>\nstatic bool TryRunSynchronousInputSequence(InputSequence &&sequence) {\n  if (!g_inputPostMutex.try_lock()) return false;  // [S] 0x4e494\n  bool rejected = false;\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    rejected = g_inputQueueClosed;  // [S] 0xe72 字节面（批次24：单承载）"
 },
 {
  "id": "OP9-HoldKeyGlobalA",
  "old": "  if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(info.Env(), false);\n  {\n    std::lock_guard<std::mutex> lock(g_globalHoldMutex);\n    if (g_globalHoldActive) return ResolvedBoolPromise(info.Env(), false);  // 单槽\n  }",
  "new": "  if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(info.Env(), false);\n  // [S] 批次24 输入时序（G2）：官方 0x25a04 入口 InputHoldCancelledForSession\n  // 早退（0x25a8c/0x25b28 两点 promise false）——队列已关/会话已取消 → false。\n  if (InputHoldCancelledForSession(session))\n    return ResolvedBoolPromise(info.Env(), false);\n  {\n    std::lock_guard<std::mutex> lock(g_globalHoldMutex);\n    if (g_globalHoldActive) return ResolvedBoolPromise(info.Env(), false);  // 单槽\n  }"
 },
 {
  "id": "OP10-HoldKeyToPidVe",
  "old": "  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift))\n    return PromiseRejected(info, \"rejected\");  // [E] 批②：非法 chord=rejected\n  if (duration == 0) {\n    bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, 0);\n    if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, 0);\n    return PromiseVerified(info, ok);  // [E] 批④：立即 down+up 真投递\n  }\n  // [S] 批次14：官方值参形 verified 面（session 空/bundle=已过门值）。\n  return QueueHoldKeyToPid(info.Env(), pid, info[2].As<Napi::String>().Utf8Value(),\n                           duration, std::string(), /*verifiedResolve=*/true, bundle, 0);",
  "new": "  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift))\n    return PromiseRejected(info, \"rejected\");  // [E] 批②：非法 chord=rejected\n  // [S] 批次24 输入时序（G10a）：官方 wrapper（0x181e0）无 dur==0 捷径——四参\n  // 校验+可选第 5 参会话键（0x18808 operator[](4)+IsString→Utf8Value）后直调\n  // QueueHoldKeyToPid（0x188c0），dur=0 经 worker 走 down→WaitForInputHold(0)\n  // →up（[E] B/holdKeyToPidVerified/a/0 官方 keylog down/up mods=0、dt=0）。\n  // 旧捷径走 keycode 形 PostKeyEventToPid（CuaEventSource=CombinedSessionState\n  // 源+条件 SetFlags——flags=0 不 Set → 事件携带源继承 0x20000000\n  // NonCoalesced 位，矩阵实测我方 mods=536870912 稳定差异）；worker 面\n  // PostKeyChordOneToPid=null 源+无条件 SetFlags（mods=0 亦 Set）→ 双侧逐位\n  // 一致。批④「dur==0 立即投递」勘误（resolve 值面成立、事件 flags 面分歧）。\n  // [S] 批次24（G2）：会话键透传（官方第 5 参面）——cs(会话) 可取消本 hold。\n  std::string session = IsArgString(info, 4) ? info[4].As<Napi::String>().Utf8Value()\n                                             : std::string();\n  return QueueHoldKeyToPid(info.Env(), pid, info[2].As<Napi::String>().Utf8Value(),\n                           duration, session, /*verifiedResolve=*/true, bundle, 0);"
 },
 {
  "id": "OP11-CancelPendingI",
  "old": "  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (g_inputQueueClosed) return Napi::Boolean::New(info.Env(), false);\n    g_inputQueueClosed = true;\n    CancelAllInputHoldsLocked();\n  }\n  return Napi::Boolean::New(info.Env(), true);\n}\nNapi::Value CancelInputHoldsForSessionNapi(const Napi::CallbackInfo &info) {",
  "new": "  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (g_inputQueueClosed) return Napi::Boolean::New(info.Env(), false);\n    g_inputQueueClosed = true;\n    CancelAllInputHoldsLocked();\n  }\n  // [S] 批次24 输入时序（G3）：官方字节置位后 cv notify_all（0x261ec strb #1\n  // →0x261fc notify）——在途 hold（含全局异步槽：等待谓词读 0xbbe72 字节）醒\n  // 来提前 up 并以 false 落定（[E] B/holdKeyGlobalAsync/cancelPendingHolds 官方\n  // hold=false、keyUp dt=114）。旧实现漏全局异步槽 → 我方等满 1500ms 以 true\n  // 落定（G3 差距）；本仓以槽取消标志+notify 等价承载（官方 1ms 轮询读字节\n  // 同义，cancel-midway 会话路径 dt≈112/114 双侧同档互证）。\n  {\n    std::lock_guard<std::mutex> lock(g_globalHoldMutex);\n    if (g_globalHoldActive) {\n      g_globalHoldCancelled = true;\n      g_globalHoldCv.notify_all();\n    }\n  }\n  return Napi::Boolean::New(info.Env(), true);\n}\nNapi::Value CancelInputHoldsForSessionNapi(const Napi::CallbackInfo &info) {"
 },
 {
  "id": "OP12-CancelInputHol",
  "old": "  // [E] 合法 key→恒 true（可重复，cs(a)/cs(b) 连调均 true）；进程内首次调用会顺带取消\n  // 当前挂起的 hold（其 promise resolve false），后续调用不再触发（cs(c) 不取消其后创建\n  // 的 hold——2026-11-20 对照）。会话归属细分语义未及真机验证，按首调一次性取消实现。\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (!g_anySessionCancelDone) {\n      g_anySessionCancelDone = true;\n      CancelAllInputHoldsLocked();\n    }\n    // [d3-structs-batch22] 官方 0x26060：会话入取消集（0xbc0e8 emplace）——\n    // 后续同会话 hold/wait 谓词命中面。具名左值插入=官方 JRKS6_ const& 形\n    // （右值临时形为 JS6_E 异名——[T] nm 对拍，官方 0x5172c 同特化复用）。\n    std::string cancelledSession = info[0].As<Napi::String>().Utf8Value();\n    g_cancelledHoldSessions.insert(cancelledSession);\n  }\n  // keyboard-e2e D3：全局异步 hold 槽按 session 匹配取消（官方\n  // InputHoldCancelledForSession(session) 会话归属语义的承载面）。\n  {\n    std::string session = info[0].As<Napi::String>().Utf8Value();\n    std::lock_guard<std::mutex> lock(g_globalHoldMutex);\n    if (g_globalHoldActive && (session == g_globalHoldSession || session.empty())) {\n      g_globalHoldCancelled = true;\n      g_globalHoldCv.notify_all();\n    }\n  }\n  return Napi::Boolean::New(env, true);\n}",
  "new": "  // [S] 批次24 输入时序（G2）：官方 CancelInputHoldsForSessionNapi@0x25e4c\n  // 语义收口——非字符串/缺参 TypeError（0x25e68/0x25ed4，字面 0xac105 逐字\n  // 同款）；空串 0x26084 直返 false（不 emplace、不取消）；非空 0x26044-\n  // 0x2607c：lock(0xbbbc0)→__emplace_unique_key_args（0x26060，取消集\n  // 0xbc0e8）→unlock→cv notify_all（0x2607c）→返回 pair.second（首次 true/\n  // 同 key 重复 false/异 key 各自首调 true——[E] R/cancelInputHoldsForSession/\n  // twice 官方 a=true,b=false,other=true）。取消作用面=同会话在途 hold 经等待\n  // 谓词醒来（官方 WaitForInputHold 1ms 轮询 InputHoldCancelledForSession；\n  // 本仓注册表条目标记+notify 与全局槽会话匹配取消等价承载——cancel-midway\n  // dt≈114 双侧同档互证）。旧「恒 true+首调全局取消所有 hold（含异会话）」\n  // 双差距（空串 true、二次 true）随本批收口；官方无任何跨会话取消路径。\n  const std::string session = info[0].As<Napi::String>().Utf8Value();\n  if (session.empty()) return Napi::Boolean::New(env, false);\n  bool inserted = false;\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    // [d3-structs-batch22] 官方 0x26060：会话入取消集（0xbc0e8 emplace）——\n    // 后续同会话 hold/wait 谓词命中面。具名左值插入=官方 JRKS6_ const& 形\n    // （右值临时形为 JS6_E 异名——[T] nm 对拍，官方 0x5172c 同特化复用）。\n    inserted = g_cancelledHoldSessions.insert(session).second;\n    if (inserted) {\n      for (InputHoldEntry &h : g_inputHolds)\n        if (h.session == session) h.cancelled = true;  // 同会话注册表条目（官方谓词轮询面）\n      g_inputHoldCv.notify_all();  // [S] 0x2607c 官方尾 notify_all（等待谓词唤醒面）\n    }\n  }\n  // keyboard-e2e D3：全局异步 hold 槽按 session 匹配取消（官方\n  // InputHoldCancelledForSession(session) 会话归属语义的承载面；空串早退已\n  // 上移，旧 session.empty() 通配分支随官方空串拒撤）。\n  {\n    std::lock_guard<std::mutex> lock(g_globalHoldMutex);\n    if (g_globalHoldActive && session == g_globalHoldSession) {\n      g_globalHoldCancelled = true;\n      g_globalHoldCv.notify_all();\n    }\n  }\n  return Napi::Boolean::New(env, inserted);\n}"
 }
]
""")

def env_selfcheck():
    """环境自检门（batch13/14/15 同款，不符退出 2）：xcrun 须解析 Xcode SDK。"""
    try:
        out = subprocess.run(
            ["/usr/bin/xcrun", "--sdk", "macosx", "--show-sdk-path"],
            capture_output=True, text=True, timeout=30, env={"PATH": "/usr/bin:/bin"},
        )
    except Exception as e:  # pragma: no cover
        print(f"ENV-FAIL: xcrun 异常 {e}")
        return False
    sdk = out.stdout.strip()
    if out.returncode != 0 or "Xcode.app" not in sdk:
        print(f"ENV-FAIL: SDK 未钉扎 Xcode（xcode-select 指向 {sdk or '空'}）")
        return False
    print(f"ENV-OK: SDK={sdk}")
    return True


def main():
    args = [a for a in sys.argv[1:]]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    target = args[0]
    if not os.path.isfile(target):
        print(f"ANCHOR-FAIL: 目标不存在 {target}")
        sys.exit(2)
    text = open(target, encoding="utf-8").read()
    already = text.count(SENTINEL) >= 8
    if already:
        print(f"已应用（检测到 {SENTINEL}…标记）")
        sys.exit(0 if check_only else 3)
    if not check_only and not env_selfcheck():
        sys.exit(2)
    # 锚唯一性按序验证（在逐 op 演化的文本上——与 apply 同一语义）。
    n_ok = 0
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            sys.exit(2)
        text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if check_only:
        print(f"check OK: {n_ok}/{len(OPS_META)} ops 按序全命中")
        sys.exit(0)
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {n_ok}/{len(OPS_META)} ops（shuru24-batch24 输入时序语义域）")


if __name__ == "__main__":
    main()
