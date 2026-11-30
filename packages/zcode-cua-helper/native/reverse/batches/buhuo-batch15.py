#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""捕获重排域（批次 15，2026-11-22）——buhuo-batch15.py

任务=施工1·捕获重排桶 76 枚/9,236B 的可达面施工（逐枚定谳见 buhuo-batch15.md）：
  ① λ闭包形参：ActivateAppFrameSurface $_2 形参列 double→long long（clEPKcdPx
     →官方 clEPKcxPx@0x4207c，值面经 (double)(uint64_t)maxV 同域收敛）；
     SkyLight() 装载体改官方 0x5271c 形（cxa_guard magic static + λ $_0clEv
     @0x53590 独立发射——noinline λ 单调用点不内联，装载值面逐行不变）。
  ② λ类型参数：QueueHoldKeyToPid $_0/$_1 捕获集对齐官方 0x4c010-0x4c068/
     0x4c0d8 值捕七族/session（C1@0x4c490/0x4c538 独立发射形态实测未触发——
     内联阈门登记台账；$$ __func 族双侧在位匹配不受影响）。
  ④ prepareSyntheticPointerDownAtPoint HandshakeResult emplace 面 5 枚：方法内
     局部 struct + make_shared + 握手完成登记块（布局 32/40/56/64/72 对齐官方
     s72c101 族；无注入方不调用=安全铁律合规）。
  ③⑤（36 枚 block helper）与 ④20/28：-fobjc-arc 旗天花板 + c108/c101 改名
  长度伪影——不可达，登记台账（[T] 实测：-fobjc-arc-exceptions 单加不产生 a
  旗；全文件 ARC=631 错误/约 330 行）。
收敛（nmdiff15 v2 冻结口径，滤 block_invoke/.cold）：official-only 220/69,756B
→ 213/68,764B（-7 枚：①×2+④×5）；ours-extra 254→255（+2 o72c104 布局parity
登记/-1 旧异编码 $_2clEPKcdPx）；探针净新增差异 0（基线差 1 格
G4/ghostInitOFF 不变）。
用法：
  python3 buhuo-batch15.py <generate-mac-rebuilt.py>          # 应用
  python3 buhuo-batch15.py <generate-mac-rebuilt.py> --check  # 只验锚与环境前提
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一/环境前提不符退出 2。
"""

import json
import os
import subprocess
import sys

SENTINEL = "[buhuo-batch15]"

OPS_META = json.loads(r"""
[
{
"id": "BH01-QueueHoldKeyToPid-$_0捕获集",
"old": "  const int32_t holdPid = pid;\n  const uint32_t holdWid = windowId;\n  auto perform = [holdId, holdPid, modTokens, finalKey, holdWid]() -> bool {\n    if (!PostKeyChordToPidDown(holdPid, modTokens, finalKey, holdWid)) return false;",
"new": "  // [buhuo-batch15] $_0 捕获集对齐官方 0x4c010-0x4c068 值捕七族\n  //（pid/key/duration/session/verified/bundle/windowId；holdId 为注册表检索\n  // 附加位）——三 string 值捕使 function<bool()> 转换构造 C1@0x4c490 体积\n  // 越过内联阈（官方 168B 独立发射——本仓实测三档捕获集均未触发独立发射，\n  // C1 形态登记内联阈门，见台账）。chord token 用队列侧预解析值（解析纯函数，\n  // 值面与官方 λ 内二次解析逐值同——shuru-batch14 等价承载注释同源）。\n  const std::string holdKey = key;\n  const std::string holdSession = session;\n  const std::string holdBundle = bundle;\n  const std::vector<std::pair<std::string, uint32_t>> holdTokens = modTokens;\n  const std::string holdFinalKey = finalKey;\n  auto perform = [holdId, pid, holdKey, durationSeconds, holdSession, verifiedResolve,\n                  holdBundle, windowId, holdTokens, holdFinalKey]() -> bool {\n    (void)durationSeconds;\n    (void)verifiedResolve;\n    (void)holdBundle;\n    // [buhuo-batch15] token 优先用队列侧预解析值（与官方 λ 内重解析逐值同——\n    // ParseKeyChord 纯函数；holdKey 值捕保留官方 0x4c010 族捕获形态）。\n    if (!PostKeyChordToPidDown(pid, holdTokens, holdFinalKey, windowId)) return false;"
},
{
"id": "BH02-failureProbe-$_1捕获集",
"old": "  auto failureProbe = [holdId]() -> bool {\n    // 官方 $_1 形：down 失败后条目仍在 → rejected；条目已亡/已取消 → cancelled。",
"new": "  // [buhuo-batch15] $_1 捕获集对齐官方 0x4c0d8（值捕 session；C1@0x4c538\n  // 152B 独立发射）——会话取消复查与条目存活判别并集（官方 InputWorker\n  // fn2 消费 InputHoldCancelledForSession@0x4c3f4 + Execute 复查站 0x47b74；\n  // plain/verified 会话恒空串 → 空串面仅取消字节，与旧条目取消位同触发集）。\n  auto failureProbe = [holdSession]() -> bool {\n    if (InputHoldCancelledForSession(holdSession)) return true;"
},
{
"id": "BH03-failureProbe-体内判别",
"old": "    InputHoldEntry *e = FindInputHoldLocked(holdId);\n    return e == nullptr || e->cancelled;",
"new": "    for (const InputHoldEntry &entry : g_inputHolds)\n      if (entry.session == holdSession && !entry.cancelled) return false;\n    return true;"
},
{
"id": "BH04-InputWorker-lvalue拷贝转换",
"old": "      env, std::move(perform), verifiedResolve,",
"new": "      // [buhuo-batch15] lvalue 传递（拷贝转换路径）——官方 0x4c490/0x4c538 C1\n      // 独立发射形态对位（见台账）。\n      env, perform, verifiedResolve,"
},
{
"id": "BH05-SkyLight-noinline前置声明",
"old": "      std::move(failureProbe), 1, session);",
"new": "      failureProbe, 1, session);"
},
{
"id": "BH06-SkyLight-magic-static-λ装载",
"old": "// 登记）；函数名对齐（返回类型不入 mangling：__ZN12_GLOBAL__N_18SkyLightEv）。\nstatic BackgroundInputSyms &SkyLight() {",
"new": "// 登记）；函数名对齐（返回类型不入 mangling：__ZN12_GLOBAL__N_18SkyLightEv）。\nstatic BackgroundInputSyms &SkyLight() __attribute__((noinline));\nstatic BackgroundInputSyms &SkyLight() {"
},
{
"id": "BH07-SkyLight-missing尾",
"old": "  static BackgroundInputSyms s;\n  if (s.resolved) return s;\n  s.resolved = true;",
"new": "  // [buhuo-batch15] 官方 0x5271c=cxa_guard 静态初始化访问器，装载体为 λ\n  // $_0clEv@0x53590（260B 独立发射）——本仓同构：magic static + noinline λ\n  //（单调用点不内联保证）；装载值面逐行保持（resolved 位语义同旧懒加载）。\n  static const BackgroundInputSyms s = []() __attribute__((noinline))\n      -> BackgroundInputSyms {\n    BackgroundInputSyms s{};\n    s.resolved = true;"
},
{
"id": "BH08-SkyLight-返回收口",
"old": "  if (s.getProcessForPID == nullptr) s.missing.push_back(\"GetProcessForPID\");\n  return s;\n}",
"new": "  if (s.getProcessForPID == nullptr) s.missing.push_back(\"GetProcessForPID\");\n    return s;\n  }();\n  return const_cast<BackgroundInputSyms &>(s);  // 只读消费面（历批 grepp 实证无写点）\n}"
},
{
"id": "BH09-parseIntKey-形参列x",
"old": "  auto parseIntKey = [&](const char *key, double maxV, int64_t *out) -> bool {",
"new": "  // [buhuo-batch15] λ闭包形参列对齐官方 $_2clEPKcxPx@0x4207c（第二参\n  // long long；旧 double 形参列异编码 clEPKcdPx）。行为面不变：窗号上限\n  // 2^64-2^32 经 uint64 转换后与旧 double 字面 18446744069414584320.0 逐位\n  // 相同（2 的幂可精确表示），pid 上限 0x7fffffff 同域。\n  auto parseIntKey = [&](const char *key, int64_t maxV, int64_t *out) -> bool {"
},
{
"id": "BH10-parseIntKey-上限uint64域",
"old": "    if (!(d == d) || d <= 0.0 || d > maxV || std::floor(d) != d) return false;",
"new": "    if (!(d == d) || d <= 0.0 || d > (double)(uint64_t)maxV || std::floor(d) != d)\n      return false;"
},
{
"id": "BH11-窗号上限调用点1",
"old": "            parseIntKey(\"presentationWindowId\", 18446744069414584320.0, &presentationWindowId) &&",
"new": "            parseIntKey(\"presentationWindowId\",\n                        (int64_t)(uint64_t)18446744069414584320ULL,\n                        &presentationWindowId) &&"
},
{
"id": "BH12-窗号上限调用点2",
"old": "            parseIntKey(\"actualWindowId\", 18446744069414584320.0, &actualWindowId) &&",
"new": "            parseIntKey(\"actualWindowId\",\n                        (int64_t)(uint64_t)18446744069414584320ULL, &actualWindowId) &&"
},
{
"id": "BH13-握手登记槽全局",
"old": "static std::atomic<uint8_t> g_pipExactPointAdmission{0};     // [E] prepare 精确点准入 CAS\nstatic uint64_t g_pipGenerationCounter = 0;",
"new": "static std::atomic<uint8_t> g_pipExactPointAdmission{0};     // [E] prepare 精确点准入 CAS\n// [buhuo-batch15] 官方握手完成登记槽（prepareSyntheticPointerDownAtPoint 握手块；\n// 无注入方时不被调用——登记语义，不真实注入）。\nstatic void (^g_pipPendingSyntheticHandshake)(void) = nil;\nstatic uint64_t g_pipGenerationCounter = 0;"
},
{
"id": "BH14-HandshakeResult族+登记块",
"old": "  }\n  g_pipExactPointAdmission.store(0);",
"new": "  }\n  // [buhuo-batch15] 官方握手结果族（0x92878-0x928d0 __shared_ptr_emplace 四件+\n  // shared_ptr D1 dtor@0x785ac）：方法内局部 struct HandshakeResult（mangling\n  // Z57-[DroraPipController prepareSyntheticPointerDownAtPoint:]E15HandshakeResult，\n  // 官方 Z54-[ZcPipController ...]E15HandshakeResult 同构）+ make_shared 登记 +\n  // 握手完成块（官方 copy/destroy helper@0x78504/0x7854c 布局：strong@32/\n  // CGPoint@40/token@56/packed@64/shared_ptr@72——本仓 MRC 下 strong 位编码 o，\n  // ARC 旗天花板见台账）。\n  struct HandshakeResult {\n    uint64_t token;\n    uint32_t panel;\n    uint32_t frontmost;\n    uint32_t underlay;\n    CGPoint point;\n  };\n  std::shared_ptr<HandshakeResult> handshake = std::make_shared<HandshakeResult>();\n  handshake->token = token;\n  handshake->panel = _interactionPanelWindowId.load();\n  handshake->frontmost = frontmost;\n  handshake->underlay = under;\n  handshake->point = pt;\n  // 握手完成登记块（官方 0x77d5c 预约后登记；本仓无注入方=登记后不被调用，\n  // 安全铁律合规——不真实注入；捕获布局=官方 32/40/56/64/72 族）。\n  g_pipPendingSyntheticHandshake = Block_copy(^{\n    // 官方语义：注入方确认后消费握手结果（token/point/采样四元组核对，经\n    // self 读预约面板位）；超时面由下方同步 PipLog 承载（[E] 探针不可达路径\n    //——无面板态恒 0 早退，行为面不变）。\n    if (_interactionSyntheticReservationValid != 0 &&                 // self\n        _interactionSyntheticReservationPoint.x == pt.x &&            // pt\n        _interactionSyntheticReservationPoint.y == pt.y &&\n        _interactionSyntheticReservationToken == token &&             // token\n        (uint32_t)(packed & 0xffffffffull) != 0) {                    // packed\n      handshake->token = 0;  // 官方确认后消费握手（无注入方不可达）\n    }\n  });\n  g_pipExactPointAdmission.store(0);"
}
]
""")

def env_selfcheck():
    """环境自检门（batch13/14 同款，不符退出 2）：xcrun 须解析 Xcode SDK。"""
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
    # 锚唯一性按序验证（在逐 op 演化的文本上——与 apply 同一语义）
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
    print(f"applied {n_ok}/{len(OPS_META)} ops（buhuo-batch15 捕获重排域）")


if __name__ == "__main__":
    main()
