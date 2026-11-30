#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""axgate25 未授权态（辅助功能不受信）门对齐（批次 25，2026-11-24）——axgate25-batch25.py

取证方法：lldb 启动的进程拿不到辅助功能信任（responsibility 归 lldb），用它当「未授权宿主」，
两侧各跑一遍对照（/tmp/cua-parity/repro-untrusted*.cjs、repro-order.cjs）。

实测（未授权态）：
  导出                                  官方                                   我方（修前）
  typeTextToPid / pressKeyToPid /
  holdKeyToPid                           promise false                          promise true（并真的发了事件）
  三个 *ToPidVerified                    {ok:false,error:"rejected"}            {ok:true,error:null}
  moveToPid / dragToPid / scrollToPid    false                                  true
  mouseDownToPid / mouseUpToPid           false                                  true
  mouseDown/Up(button)、clickAtPoint、
  scrollAt、drag、dragAsync               false（dragAsync=promise false）        无门
  moveTo                                 false                                  无门（干跑沙箱实证走到投递）
  captureApp / captureAppAsync /
  captureAppDiagnostic                   null                                   返回对象/继续执行
  policyIdentityAtPoint                  null                                   继续执行
  activateWindow                         false                                   继续执行
  probeAccessibilityStatus               {"ok":false,"axError":"api_disabled"}  {"ok":false,"axError":null}

官方门序（[E] repro-order.cjs）：类型/元数校验(TypeError) → 数值校验(pid<1/坐标有限/点击次数
1..3 → TypeError) → AX 信任门 → 枚举校验(按钮名/方向名)。未授权时 mouseDown("thumb") 返回
false 而非 TypeError（信任门先于枚举）；mouseUp("x") 仍 TypeError（枚举先于信任门）。
Verified：text_too_long → invalid_target（bundle 空 / pid<1）→ AX 信任门 rejected → cancelled →
input_busy → bundle 比对 / 和弦校验（关队列后未授权：官方 rejected、我方修前 cancelled）。

官方 probeAccessibilityStatus（[S] 0x5c78）= AxOutcome(env, r&1, (AXError)(r>>32))，
r = RunAccessibilityProbe()@0x27a28（274 条）；候选 λ $_0::operator()@0x27e70（117 条）：
  候选 pid（int32 向量）= 前台应用 → 首个 Finder（com.apple.finder，命中即止）→
  activationPolicy==Regular 的应用（循环头 size()>4 即止）；λ：nil / isTerminated / pid<1 /
  pid==getpid / size()>4 任一 → 不入；std::find 已有 → 不入。
  探针：AXUIElementCreateApplication（null → 跳过）→ SetMessagingTimeout(0.75f) →
  CopyAttributeValue("AXRole")：err!=0 或值 null → 不成功；CFGetTypeID==CFStringGetTypeID 且
  CFEqual "AXApplication" → 成功；释放值 → SetMessagingTimeout(0.3f) → 释放元素。
  成功 → (0<<32)|1；err==cannot_complete(-25203) → 即止；否则记 err（err==0 →
  attribute_unsupported(-25204)）继续下一个（末次胜出）。无候选 → (failure<<32)|0。
  未授权时逐个 -25211 → {"ok":false,"axError":"api_disabled"}。

修改：
  AG25-A（×13）数值/类型校验块之后插入信任门（按各自 TypeError 文案定位）
  AG25-B 前向声明 AxTrustedNoPrompt（供定义点之前的 PolicyIdentityAtPoint 使用）
  AG25-C 键盘：Queue{Hold,TypeText,Press}KeyToPid 包装层 promise false；Verified 三变体 rejected
  AG25-D 截图家族 null；ActivateWindow false
  AG25-E Probe：RunAccessibilityProbe 官方形实现（替换 b22d1-A 零调用桩）+ Status 改官方形

用法：
  python3 axgate25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import re
import sys

SENTINEL_MARKER = "# [AXGATE25-BATCH25-APPLIED]"
TAG = "[批次25 axgate25]"
G_SYNC = ("if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // " + TAG +
          " [E] 未授权态官方 false（[S] 数值校验之后、枚举校验之前）\n")
G_PROMISE = "if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(env, false);  // " + TAG + " [E] 未授权态官方 promise false\n"
G_NULL = "if (!AxTrustedNoPrompt()) return env.Null();  // " + TAG + " [E] 未授权态官方 null\n"

# (名称, TypeError 文案, 门)
MSG_OPS = [
    ("mouseDownToPid-pid", "mouseDownToPid requires a positive pid", G_SYNC),
    ("mouseUpToPid-pid", "mouseUpToPid requires a positive pid", G_SYNC),
    ("moveToPid-coords", "moveToPid requires a positive pid and finite coordinates", G_SYNC),
    ("dragToPid-coords", "dragToPid requires a positive pid and finite coordinates", G_SYNC),
    ("scrollToPid-coords",
     "scrollToPid requires a positive pid, finite coordinates, and an integer delta from 1 to 100", G_SYNC),
    ("mouseDown-type", "mouseDown(button) expects a button string", G_SYNC),
    ("mouseUp-enum", "mouseUp: button must be 'left', 'right', or 'middle'", G_SYNC),
    ("clickAtPoint-layer2a", "clickAtPoint requires finite coordinates and 1..3 clicks", G_SYNC),
    ("scrollAt-coords", "scrollAt requires finite coordinates and an integer delta from 1 to 100", G_SYNC),
    ("drag-coords", "drag coordinates must be finite", G_SYNC),
    ("dragAsync-arity",
     "dragAsync(fromX, fromY, toX, toY, button, modifiers?) expects four numbers, a button string, and optional modifiers",
     G_PROMISE),
    ("policyIdentityAtPoint-type", "policyIdentityAtPoint(x, y) expects global point coordinates", G_NULL),
    # moveTo：干跑沙箱无信任宿主实测（[E] 全局注入族 27 形态唯一真差）：官方 false、我方走到投递。
    # [S] MoveTo@0x1ade8：类型校验 → isfinite（0x1b2e8 TypeError）→ OptionalGhostTarget* 解析
    #（0x1b1c8/0x1b1d8，非 number → 0 不抛）→ 0x1b1e0-0x1b244 信任门（cbnz → 0x1b394 false）→ 投递。
    ("moveTo-coords", "moveTo coordinates must be finite", G_SYNC),
]

PROBE_OLD = r'''__attribute__((used))
static void RunAccessibilityProbe() {
  // 官方 __ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication
  //（0x27e70/468B——15 项 operator() 内联形态差族）。λ 体官方 468B 未逐指令
  // 复刻 [I]：宿主收口发射=符号面收口，体=应用项谓词最小同义承载（零调用）。
  auto pred = [](NSRunningApplication *app) __attribute__((noinline)) -> bool {
    return app != nil && [[app bundleIdentifier] lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 0;
  };
  __attribute__((used)) static bool (*const kRunAccessibilityProbeKeep)(NSRunningApplication *) = +pred;
  (void)kRunAccessibilityProbeKeep;
}
'''

PROBE_NEW = r'''__attribute__((used))
// [批次25 axgate25] [S] 官方 RunAccessibilityProbe@0x27a28（274 条）+ 候选 λ $_0::operator()
// 0x27e70（117 条）逐段还原；旧稿=应用项谓词零调用承载 [I]（b22d1），本批换官方形并由
// ProbeAccessibilityStatus 消费。候选 pid（int32 向量）= 前台应用 → 首个 Finder
//（com.apple.finder，命中即止）→ activationPolicy==Regular 的应用（循环头 size()>4 即止）；
// λ：nil / isTerminated / pid<1 / pid==getpid / size()>4 任一 → 不入，std::find 已有 → 不入。
// 探针：AXUIElementCreateApplication（null → 跳过）→ SetMessagingTimeout(0.75f) →
// CopyAttributeValue("AXRole")：err!=0 或值 null → 不成功；CFGetTypeID==CFStringGetTypeID 且
// CFEqual "AXApplication" → 成功；释放值 → SetMessagingTimeout(0.3f) 复位 → 释放元素。
// 成功 → (0<<32)|1；err==cannot_complete → 即止；否则记 err（err==0 → attribute_unsupported）
// 继续下一个（末次胜出）。返回 (err<<32)|ok；无候选 → (failure<<32)|0。未授权态逐个
// -25211 → {"ok":false,"axError":"api_disabled"}（[E] lldb 无信任宿主）。
static uint64_t RunAccessibilityProbe() {
  std::vector<int32_t> pids;
  auto add = [&pids](NSRunningApplication *app) __attribute__((noinline)) -> void {
    if (app != nil && ![app isTerminated] && [app processIdentifier] >= 1 &&
        [app processIdentifier] != getpid() && pids.size() <= 4) {
      const int32_t pid = [app processIdentifier];
      if (std::find(pids.begin(), pids.end(), pid) == pids.end()) pids.push_back(pid);
    }
  };
  NSWorkspace *ws = [NSWorkspace sharedWorkspace];
  add([ws frontmostApplication]);
  for (NSRunningApplication *app in [ws runningApplications]) {
    if ([[app bundleIdentifier] isEqualToString:@"com.apple.finder"]) {
      add(app);
      break;
    }
  }
  for (NSRunningApplication *app in [ws runningApplications]) {
    if (pids.size() > 4) break;
    if ([app activationPolicy] != NSApplicationActivationPolicyRegular) continue;
    add(app);
  }
  int32_t err = kAXErrorFailure;
  bool ok = false;
  if (pids.empty()) return ((uint64_t)(uint32_t)err) << 32;
  for (int32_t pid : pids) {
    AXUIElementRef el = AXUIElementCreateApplication(pid);
    if (el == nullptr) continue;
    AXUIElementSetMessagingTimeout(el, 0.75f);
    CFTypeRef value = nullptr;
    const AXError e = AXUIElementCopyAttributeValue(el, CFSTR("AXRole"), &value);
    bool roleOk = false;
    if (e == kAXErrorSuccess && value != nullptr && CFGetTypeID(value) == CFStringGetTypeID())
      roleOk = CFEqual(value, CFSTR("AXApplication"));
    if (value != nullptr) CFRelease(value);
    AXUIElementSetMessagingTimeout(el, 0.3f);
    CFRelease(el);
    if (roleOk) {
      ok = true;
      err = 0;
      break;
    }
    if (e == kAXErrorCannotComplete) {
      err = kAXErrorCannotComplete;
      break;
    }
    err = e == kAXErrorSuccess ? kAXErrorAttributeUnsupported : e;
  }
  return ((uint64_t)(uint32_t)err << 32) | (ok ? 1ull : 0ull);
}
'''

PROBE_STATUS_OLD = (
    "Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo &info) {\n"
    "  Napi::Env env = info.Env();\n"
    '  Napi::Object r = Napi::Object::New(env);\n'
    '  r.Set("ok", Napi::Boolean::New(env, AXIsProcessTrustedWithOptions(nullptr)));\n'
    '  r.Set("axError", env.Null());\n'
    "  return r;\n"
    "}\n"
)
PROBE_STATUS_NEW = (
    "// [批次25 axgate25] [S] 0x5c78 ProbeAccessibilityStatus（12 条）= 尾调\n"
    "// AxOutcome(info.Env(), RunAccessibilityProbe() & 1, (AXError)(r >> 32))；旧稿\n"
    "// 只回 AXIsProcessTrustedWithOptions(nullptr)（axError 恒 null）——未授权态官方\n"
    "// {ok:false,axError:\"api_disabled\"}、授权态走真实 AX 探针，[E] lldb 无信任宿主实证。\n"
    "static uint64_t RunAccessibilityProbe();  // 官方位定义在 HoldKeyGlobalAsync 域后 / Drag 域前（b22d1-A）\n"
    "__attribute__((noinline)) static Napi::Object AxOutcome(Napi::Env env, bool ok, AXError e);\n"
    "Napi::Value ProbeAccessibilityStatus(const Napi::CallbackInfo &info) {\n"
    "  const uint64_t r = RunAccessibilityProbe();\n"
    "  return AxOutcome(info.Env(), (r & 1ull) != 0, (AXError)(uint32_t)(r >> 32));\n"
    "}\n"
)

EXPLICIT_OPS = [
    ("forward-decl", 1,
     "Napi::Value PolicyIdentityAtPoint(const Napi::CallbackInfo &info) {\n",
     "static bool AxTrustedNoPrompt();  // " + TAG + " 前向声明（定义在下方；截图家族/本函数位于定义点之前）\n"
     "Napi::Value PolicyIdentityAtPoint(const Napi::CallbackInfo &info) {\n"),
    ("QueueHoldKeyToPid", 1,
     "  if (pid < 1) return ResolvedBoolPromise(env, false);\n",
     "  if (pid < 1) return ResolvedBoolPromise(env, false);\n  " + G_PROMISE),
    ("QueueTypeTextToPid", 1,
     "  if (text.size() > 1024) return ResolvedBoolPromise(env, run());\n",
     "  if (text.size() > 1024) return ResolvedBoolPromise(env, run());\n  " + G_PROMISE),
    ("QueuePressKeyToPid", 1,
     "      GhostInputActionBegin(2);\n      // [批次25 kbworker25] 经 InputWorker（kind=2；OnOK 收口 end_action）\n",
     "      " + G_PROMISE +
     "      GhostInputActionBegin(2);\n      // [批次25 kbworker25] 经 InputWorker（kind=2；OnOK 收口 end_action）\n"),
    ("Verified-x3", 3,
     '  if (pid < 1) return PromiseRejected(info, "invalid_target");\n'
     '  if (!BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");\n',
     '  if (pid < 1) return PromiseRejected(info, "invalid_target");\n'
     '  if (!AxTrustedNoPrompt()) return PromiseRejected(info, "rejected");  // ' + TAG +
     ' [E] 未授权态官方 rejected（先于 cancelled/input_busy/bundle 比对/和弦校验）\n'
     '  if (!BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");\n'),
    ("CaptureApp", 1,
     "if (info.Length() < 1 || !info[0].IsNumber()) return info.Env().Null();\n",
     "if (info.Length() < 1 || !info[0].IsNumber()) return info.Env().Null();\n"
     "  if (!AxTrustedNoPrompt()) return info.Env().Null();  // " + TAG + " [E] 未授权态官方 null\n"),
    ("CaptureAppAsync", 1,
     "if (info.Length() < 1 || !info[0].IsNumber()) { resolveNull(); return deferred.Promise(); }\n",
     "if (info.Length() < 1 || !info[0].IsNumber()) { resolveNull(); return deferred.Promise(); }\n"
     "  if (!AxTrustedNoPrompt()) { resolveNull(); return deferred.Promise(); }  // " + TAG +
     " [E] 未授权态官方 resolve null\n"),
    ("CaptureAppDiagnostic", 1,
     "if (info.Length() < 1 || !info[0].IsNumber()) return env.Null();\n",
     "if (info.Length() < 1 || !info[0].IsNumber()) return env.Null();\n  " + G_NULL),
    ("ActivateWindow", 1,
     "  if (!LivePidMatchesExpectedBundle(pid, bundle)) return Napi::Boolean::New(env, false);\n",
     "  " + G_SYNC +
     "  if (!LivePidMatchesExpectedBundle(pid, bundle)) return Napi::Boolean::New(env, false);\n"),
    ("Probe-impl", 1, PROBE_OLD, PROBE_NEW),
    ("Probe-body", 1, PROBE_STATUS_OLD, PROBE_STATUS_NEW),
]


def esc(s):
    return re.escape(s)


def gate_indent(src, m):
    # 门所在层级 = 触发该 TypeError 的 if 行（TypeError 行的上一行）的缩进；
    # TypeError::New 行本身在块内（多缩进一级），不能直接拿它的缩进。
    # 自 TypeError 行向上找最近的 if 行（条件可跨多行），取其缩进；
    # 并要求 TypeError 行恰比它多缩进一级（2 空格）——否则视为形态不符。
    pos = m.start()
    body_ind = m.group("ind")
    while True:
        prev_start = src.rfind("\n", 0, pos - 1) + 1
        prev = src[prev_start:pos - 1]
        if not prev.strip():
            raise ValueError("TypeError 块上方找不到 if 行")
        st = prev.strip()
        if st.startswith("if ("):
            ind = prev[: len(prev) - len(prev.lstrip())]
            if body_ind != ind + "  ":
                raise ValueError(f"TypeError 行缩进 {len(body_ind)} 与 if 行缩进 {len(ind)} 不成一级")
            return ind
        pos = prev_start


def locate_msg(src, msg):
    # Napi::TypeError::New(env, "MSG") … .ThrowAsJavaScriptException(); return env.Undefined(); }
    pat = re.compile(r'(?P<ind>[ \t]*)Napi::TypeError::New\(env,\s*"' + esc(msg) + r'"\)'
                     r'(?P<rest>[ \t]*\n?[ \t]*\.ThrowAsJavaScriptException\(\);[ \t]*\n[ \t]*return env\.Undefined\(\);[ \t]*\n)'
                     r'(?P<close>[ \t]*\}\n)')
    return pat, [m for m in pat.finditer(src)]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: axgate25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[axgate25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, msg, _g in MSG_OPS:
        _pat, ms = locate_msg(src, msg)
        if len(ms) != 1:
            bad.append(f"{name}: TypeError 文案块命中 {len(ms)} 次（需 1）")
            continue
        try:
            gate_indent(src, ms[0])
        except ValueError as e:
            bad.append(f"{name}: {e}")
    for name, want, old, _new in EXPLICIT_OPS:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
    if bad:
        print("[axgate25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[axgate25-batch25] --check 通过（{len(MSG_OPS)} 个校验块 + {len(EXPLICIT_OPS)} 组显式锚全部按期望命中，未写入）")
        return 0
    out = src
    inserts = []
    for name, msg, gate in MSG_OPS:
        _pat, ms = locate_msg(src, msg)
        m = ms[0]
        inserts.append((m.end(), gate_indent(src, m) + gate, name))
    for pos, text, name in sorted(inserts, key=lambda t: -t[0]):  # 自后向前，避免位移
        out = out[:pos] + text + out[pos:]
        print(f"[axgate25-batch25] 应用 AG25-A {name}")
    for name, _want, old, new in EXPLICIT_OPS:
        out = out.replace(old, new)
        print(f"[axgate25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[axgate25-batch25] 应用完成：{len(MSG_OPS) + len(EXPLICIT_OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
