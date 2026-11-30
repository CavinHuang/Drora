#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""kbworker25 键盘打字/按键路径接回 InputWorker（批次 25，2026-11-24）——kbworker25-batch25.py

现象（[E] 2026-11-24 /tmp/cua-parity/probe-busy.mjs、probe-busy2.mjs，每场景一对全新宿主）：
  长文本打字进行中连发 pressKeyToPid / typeTextToPid(Verified) / pressKeyToPidVerified / holdKeyToPid：
    官方  false / {ok:false,error:"input_busy"} / {ok:false,error:"input_busy"} / false（13–15ms 落定）
    我方  true / {ok:true,error:null}  / {ok:true,error:null}  / false —— 我方在 JS 线程同步打字，
          第二个调用排队到第一个结束后才执行并放行；scrollToPid 两侧均 true。

根因：我方 QueueTypeTextToPid / QueuePressKeyToPid 的闭包在 JS 线程同步直调（生成器旧注「本仓闭包
同步直调承载」），Verified 变体直接调 TypeTextToPidMixed / PostKeyChordOfficial；只有 hold 站点经
InputWorker。官方三条键盘路径的 $_0 闭包一律经 InputWorker（[S] QueueTypeTextToPid@0x4522c
ctor 调用、0x452f4 napi_queue_async_work；OnOK@0x47bd4 按 kind≠0 收口 ghost），其 Execute 的
单槽门（try_lock 失败 → "input_busy"）就是重叠拒绝的来源。我方 InputWorker 已是该 worker 的
忠实移植（gongren-batch14），只是没接到这两条路径上。

修改（5 op）：
  KW25-0 新增 QueueKeyboardInputWorker(env, perform, verified, slot, failureProbe) 薄壳
  KW25-1 QueueTypeTextToPid（普通）：闭包经 worker，kind=1
  KW25-2 QueuePressKeyToPid（普通）：闭包经 worker，kind=2
  KW25-3 typeTextToPidVerified：经 worker（verified=true），补 ghost begin(kind=1)
  KW25-4 pressKeyToPidVerified：经 worker（verified=true），补 ghost begin(kind=2）

用法：
  python3 kbworker25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [KBWORKER25-BATCH25-APPLIED]"
OPS = [
  ('KW25-0-helper', 1,
   'static Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,\n',
   '// [批次25 kbworker25] [S] 官方 Queue{TypeText,PressKey,HoldKey}ToPid 的 $_0 闭包一律经\n// InputWorker（QueueTypeTextToPid ctor@0x4522c、QueuePressKeyToPid 同形；OnOK@0x47bd4 按\n// kind≠0 收口 ghost 动作）。本仓此前仅 hold 站点经 worker，type/press 闭包在 JS 线程同步\n// 直调——JS 线程被整段打字阻塞，且重叠的键盘操作排队后放行。worker 级单槽门\n//（InputWorker::Execute try_lock→"input_busy"）给出官方的可观测语义：[E] probe-busy2\n//（2026-11-24）打字进行中连发：pressKeyToPid→false、Verified→{ok:false,error:"input_busy"}、\n// holdKeyToPid→false；scrollToPid 不受影响。\nstatic Napi::Value QueueKeyboardInputWorker(Napi::Env env, std::function<bool()> perform,\n                                            bool verified, int slot,\n                                            std::function<bool()> failureProbe = nullptr) {\n  InputWorker *w = new InputWorker(env, std::move(perform), verified,\n                                   std::chrono::steady_clock::now() +\n                                       std::chrono::nanoseconds(2000000000),\n                                   std::move(failureProbe), slot, ghost_cursor_request_session());\n  w->Queue();\n  return w->Promise();\n}\nstatic Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,\n'),
  ('KW25-1-type-plain', 1,
   '  if (text.size() <= 1024) {\n    GhostInputActionBegin(1);\n    const bool jh24Ok = run();\n    ghost_cursor_end_action_session(ghost_cursor_request_session().c_str());\n    return ResolvedBoolPromise(env, jh24Ok);\n  }\n  return ResolvedBoolPromise(env, run());\n}\n',
   '  if (text.size() > 1024) return ResolvedBoolPromise(env, run());\n  // [批次25 kbworker25] 经 InputWorker（见 QueueKeyboardInputWorker 注）；end_action 由\n  // OnOK 在注入完成时刻收口（官方同位点），不再同步直调闭包。\n  GhostInputActionBegin(1);\n  return QueueKeyboardInputWorker(env, run, false, 1);\n}\n'),
  ('KW25-2-press-plain', 1,
   '      GhostInputActionBegin(2);\n      const bool jh24Ok = run();\n      ghost_cursor_end_action_session(ghost_cursor_request_session().c_str());\n      return ResolvedBoolPromise(env, jh24Ok);\n',
   '      GhostInputActionBegin(2);\n      // [批次25 kbworker25] 经 InputWorker（kind=2；OnOK 收口 end_action）\n      return QueueKeyboardInputWorker(env, run, false, 2);\n'),
  ('KW25-3-type-verified', 1,
   '  return PromiseVerified(info, TypeTextToPidMixed(pid, text, 0));\n',
   '  // [批次25 kbworker25] 经 InputWorker（verified=true → {ok,error} 对象面；重叠→input_busy）。\n  // 官方 Verified 走同一 QueueTypeTextToPid 包装（ghost begin(kind=1) + OnOK end_action）。\n  GhostInputActionBegin(1);\n  return QueueKeyboardInputWorker(\n      env, [pid, text]() -> bool { return TypeTextToPidMixed(pid, text, 0); }, true, 1,\n      []() -> bool { return KeyboardVerifiedGateState() == 1; });\n'),
  ('KW25-4-press-verified', 1,
   '  return PromiseVerified(info, PostKeyChordOfficial(pid, modTokens, finalKey, 0));\n',
   '  // [批次25 kbworker25] 经 InputWorker（verified=true；kind=2；重叠→input_busy）。\n  GhostInputActionBegin(2);\n  return QueueKeyboardInputWorker(\n      env, [pid, modTokens, finalKey]() -> bool {\n        return PostKeyChordOfficial(pid, modTokens, finalKey, 0);\n      },\n      true, 2, []() -> bool { return KeyboardVerifiedGateState() == 1; });\n'),
]

def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: kbworker25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[kbworker25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, want, old, _new in OPS:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
    if bad:
        print("[kbworker25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[kbworker25-batch25] --check 通过（{len(OPS)} 锚全部唯一命中，未写入）")
        return 0
    for name, _want, old, new in OPS:
        src = src.replace(old, new, 1)
        print(f"[kbworker25-batch25] 应用 {name}")
    if not src.endswith("\n"):
        src += "\n"
    src += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(src)
    print(f"[kbworker25-batch25] 应用完成：{len(OPS)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
