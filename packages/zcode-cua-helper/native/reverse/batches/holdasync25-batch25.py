#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""holdasync25 全局键盘两处节拍差：keyDown/keyUp 多余尾部 sleep、holdKeyGlobalAsync 改共用 HoldKeyChordGlobal
——holdasync25-batch25.py（批次 25，2026-11-25）

发现方式：批次 25 解锁屏终验 b2-front（141 例，四轮全量）。矩阵判级只有 4 个 timing，但按事件 dt 逐例看，
两族是确定性的同向节拍差：

  keyDownUpGlobal/* 十例：按下→抬起 官方 9–15ms，我方 25–36ms（a 四轮 10/12/11/11 vs 30/36/33/34）。
  holdKeyGlobalAsync/*：实际按住时长 官方≥请求值（+3..+9ms），我方<请求值（−1..−10ms）；
      a/40 四轮 44/45/44/45 vs 36/36/35/35；cmd/150 153/150/155/149 vs 145/148/152/148。
  holdKeyGlobal（同步）同档无系统差——差别只在异步路径。

## [S] 官方证据
  PostChordHalfGlobal@0x51d50（1,240B，KeyDownGlobal@0x264d8 / KeyUpGlobal@0x2679c 消费）全函数与两个包装
  均无任何 sleep / 时钟调用（lldb 逐条：无 nanosleep/usleep/steady_clock::now/dispatch_after）。包装形=
  ParseKeyChord → AXIsProcessTrustedWithOptions → try_lock(+184) → bl PostChordHalfGlobal（0x2662c）→
  unlock（0x2663c）→ napi_get_boolean。我方 PostChordHalfGlobal 尾部多一句 sleep_for(20ms)——全文件里唯一
  一处没有 [S] 地址的睡眠（相邻的 0x2294c / 0x22a08 / 0x221b4 都有）。
  HoldKeyGlobalAsync@0x25524：… → 0x25ad4 nothrow new(0x108) 建 std::function 包装 → 0x25b38/0x25b68 两次
  string 拷贝（捕获 key / session）→ 0x25bc0 steady_clock::now()+0x77359400（2s）→ 0x25bf8
  InputWorker(env, fn, false, deadline, fn, 0, session)。闭包 operator()@0x516ec-0x51728 全文六条：
      mov x8,x0；ldr d0,[x0,#0x20]（捕获的毫秒时长）；d1=0x408f400000000000（1000.0）；fdiv d0,d0,d1；
      add x0,x0,#8（&key）；add x1,x8,#0x28（&session）；b HoldKeyChordGlobal(string const&,double,string const&)
  即闭包只做一件事：尾调 HoldKeyChordGlobal(key, d 秒, session)——同步路径同一个函数（入口取消门 → down →
  0x51190 WaitForInputHold（函数内取 now+d）→ up → 0x511f0 收尾 20ms）。官方包装里没有「单槽」拒绝，只有
  在途 InputWorker 槽计数门（0x25a10-0x25a44）。

## 我方旧稿
  PostChordHalfGlobal 尾部 sleep 20ms。
  HoldKeyGlobalAsync 另写一段异步序列（gongren-batch14 形）：① 截止点 holdDeadline 在包装函数入队前取
  now+d，worker 排队延迟把按住时长吃掉几毫秒；② 每个修饰键 down/up 后各睡 20ms；③ 无收尾 20ms；
  ④ 包装点 g_globalHoldActive「单槽」立即 false；⑤ 取消经自建全局槽标志（g_globalHoldCancelled + notify）。

修改（5 op）：
  HA25-1  PostChordHalfGlobal：去掉尾部 20ms，声明处注释勘正
  HA25-2  HoldKeyGlobalAsync：状态槽声明、ReleaseGlobalModifiers、手写序列整体退役，闭包尾调 HoldKeyChordGlobal
          （本函数面收毫秒；官方闭包先 ÷1000 再调入参为秒的同名函数，等价）。「单槽」拒绝随官方去掉——并发
          由 InputWorker::Execute 共用闸 try_lock 拒（非 Verified 落定 false），可观测面相同。
  HA25-3  CancelPendingInputHolds：去掉全局槽取消块
  HA25-4  CancelInputHoldsForSessionNapi：去掉全局槽取消块（取消经 HoldKeyChordGlobal 内 WaitForInputHold 谓词）
  HA25-5  取消函数注释里的「全局槽等价承载」表述勘正

用法：
  python3 holdasync25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [HOLDASYNC25-BATCH25-APPLIED]"

# ---------------------------------------------------------------- HA25-1
HALF_COMMENT_OLD = "// 前向逐修饰（acc 累进）→终键，均按 half 注入；尾部 20ms。\n"
HALF_COMMENT_NEW = (
    "// 前向逐修饰（acc 累进）→终键，均按 half 注入；无尾部 sleep。[批次25 holdasync25] 勘正：0x51d50 全函数与其\n"
    "// 两个包装 KeyDownGlobal@0x264d8 / KeyUpGlobal@0x2679c 均无任何 sleep / 时钟调用（旧稿尾部 20ms 没有证据地址）。\n"
)
HALF_TAIL_OLD = """      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)total)) ok = false;
    }
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
  return ok;
"""
HALF_TAIL_NEW = """      if (!PostKeyEventGlobal(it->first, false, (CGEventFlags)total)) ok = false;
    }
  }
  // [批次25 holdasync25] 官方此处直接返回（0x520dc-0x52124 释放并返回 ok）。旧稿多一句尾部 20ms，使
  // keyDownGlobal→keyUpGlobal 之间官方 9–15ms、我方 25–36ms（b2-front 四轮实测十例同向）。
  return ok;
"""

# ---------------------------------------------------------------- HA25-2
ASYNC_START = "// —— keyboard-e2e D3：全局异步 hold 状态槽（官方 InputWorker+InputHoldCancelledForSession\n"
ASYNC_END = "  w->Queue();\n  return w->Promise();\n}\n"
ASYNC_NEW = r'''// [批次25 holdasync25] [S] 官方 HoldKeyGlobalAsync@0x25524-0x25c08（逐段）：解析（0x25998 ParseKeyChord）与
// 时长校验先于信任门 → FreshAXIsTrusted@0x259f8 → InputHoldCancelledForSession@0x25a04（任一失败 → promise
// false，0x25a8c/0x25b28）→ 在途 InputWorker 槽计数 >7 → promise false（0x25a10-0x25a44）→ 0x25ad4 nothrow
// new(0x108) 建 std::function 包装 → 捕获 key / session（0x25b38/0x25b68 两次 string 拷贝）→ 0x25bc0
// steady_clock::now()+0x77359400（2s）→ 0x25bf8 InputWorker(env, fn, false, deadline, fn, 0, session) → Queue。
// 闭包 operator()@0x516ec-0x51728 全文：d0=捕获的毫秒时长（[x0+0x20]）÷1000.0 → 尾调 HoldKeyChordGlobal
// (key, d 秒, session)。即同步与异步共用同一个 HoldKeyChordGlobal（入口取消门 → down → 0x51190
// WaitForInputHold（函数内取 now+d）→ up → 0x511f0 收尾 20ms），时长在 worker 按下之后才起算。
// 旧稿另写了一段异步序列（gongren-batch14 形），2026-11-25 解锁屏 b2-front 四轮实测三处偏离：
//   ① 截止点在包装函数入队前取 now+d → 实际按住时长被 worker 排队延迟吃掉（a/40 官方 44–45ms 我方
//      34–36ms；shift/120 125 vs 119；return/200 205 vs 195；a/400 409 vs 394；同步路径无此差）；
//   ② 每个修饰键 down/up 后各睡 20ms（官方无逐键 pacing）；
//   ③ 缺收尾 20ms。
// 另：旧稿包装点的「单槽」拒绝（g_globalHoldActive → 立即 false）官方没有——并发序列由 InputWorker::Execute
// 的共用闸 try_lock 拒（input_busy → 非 Verified 落定 false），可观测面相同。取消不再经自建全局槽标志：
// HoldKeyChordGlobal 内 WaitForInputHold 的谓词读关队列字节 / 会话取消集（CancelPendingInputHolds /
// CancelInputHoldsForSession 既有的写入与 notify）。
// failureProbe：官方 Execute $_1 位 cbz 跳过形——全局面非 Verified，错误分类不可观测，传空 function。
Napi::Value HoldKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x25558 前置门控 → resolved-false promise（[E] gated holdKeyGlobalAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return ResolvedBoolPromise(info.Env(), false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env,
        "holdKeyGlobalAsync(text, durationMs) expects a key text and a duration in milliseconds")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string key = info[0].As<Napi::String>().Utf8Value();
  double durationMs = info[1].As<Napi::Number>().DoubleValue();
  std::string session = IsArgString(info, 2) ? info[2].As<Napi::String>().Utf8Value()
                                             : std::string();
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  // [S] 官方序：解析（0x25998）与时长校验先于信任门；任一失败 → promise false
  //（0x25a8c/0x25b28 两点 ResolvedBoolPromise(false)）。
  if (!(durationMs >= 0) ||
      !ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return ResolvedBoolPromise(info.Env(), false);
  if (!AxTrustedNoPrompt()) return ResolvedBoolPromise(info.Env(), false);
  // [S] 批次24 输入时序（G2）：官方 0x25a04 入口 InputHoldCancelledForSession
  // 早退（0x25a8c/0x25b28 两点 promise false）——队列已关/会话已取消 → false。
  if (InputHoldCancelledForSession(session))
    return ResolvedBoolPromise(info.Env(), false);
  // [批次25 kbdwrap25] [S] 包装点在途槽门（HoldKeyGlobalAsync 0x25a10-0x25a44，InputHoldCancelledForSession
  // 之后）：已有 ≥8 个在途 InputWorker → promise false；nothrow new 失败 → 槽回滚 + promise false
  //（0x25b00-0x25b28）。
  if (!InputWorkerSlotAcquire()) return ResolvedBoolPromise(env, false);
  // [批次25 holdasync25] [S] 0x516ec-0x51728：闭包只做一件事——尾调 HoldKeyChordGlobal。本函数面收毫秒
  //（官方闭包先 ÷1000 再调入参为秒的同名函数，等价）；时长在闭包内的 WaitForInputHold 起算。
  InputWorker *w = new (std::nothrow) InputWorker(
      env, [key, durationMs, session]() -> bool {
        return HoldKeyChordGlobal(key, durationMs, session);
      },
      false,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),  // [S] 0x25bc0
      std::function<bool()>(), 0, session);
  if (w == nullptr) {
    InputWorkerSlotRelease();
    return ResolvedBoolPromise(env, false);
  }
  w->Queue();
  return w->Promise();
}
'''

# ---------------------------------------------------------------- HA25-3 / HA25-5
CANCEL_ALL_OLD = """  // 落定（G3 差距）；本仓以槽取消标志+notify 等价承载（官方 1ms 轮询读字节
  // 同义，cancel-midway 会话路径 dt≈112/114 双侧同档互证）。
  {
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    if (g_globalHoldActive) {
      g_globalHoldCancelled = true;
      g_globalHoldCv.notify_all();
    }
  }
"""
CANCEL_ALL_NEW = """  // 落定（G3 差距）。[批次25 holdasync25] 全局异步 hold 自本批起经 HoldKeyChordGlobal 的
  // WaitForInputHold 谓词读同一字节（官方 1ms 轮询读字节同义；cancel-midway 会话路径 dt≈112/114 双侧
  // 同档互证），自建全局槽取消标志退役。
"""

# ---------------------------------------------------------------- HA25-4 / HA25-5
CANCEL_SESSION_COMMENT_OLD = "本仓注册表条目标记+notify 与全局槽会话匹配取消等价承载——cancel-midway"
CANCEL_SESSION_COMMENT_NEW = "本仓注册表条目标记+notify 等价承载——cancel-midway"
CANCEL_SESSION_OLD = """  // keyboard-e2e D3：全局异步 hold 槽按 session 匹配取消（官方
  // InputHoldCancelledForSession(session) 会话归属语义的承载面；空串早退已
  // 上移，旧 session.empty() 通配分支随官方空串拒撤）。
  {
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    if (g_globalHoldActive && session == g_globalHoldSession) {
      g_globalHoldCancelled = true;
      g_globalHoldCv.notify_all();
    }
  }
"""
CANCEL_SESSION_NEW = """  // [批次25 holdasync25] 全局异步 hold 的会话取消经 HoldKeyChordGlobal 内 WaitForInputHold 谓词
  //（上方取消集），自建全局槽退役。
"""


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: holdasync25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[holdasync25-batch25]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    checks = [
        ("HA25-1 半序列声明注释", HALF_COMMENT_OLD, 1),
        ("HA25-1 半序列尾部 sleep", HALF_TAIL_OLD, 1),
        ("HA25-2 异步 hold 区起点", ASYNC_START, 1),
        ("HA25-2 异步 hold 区终点", ASYNC_END, 3),  # 三处建 worker 的站点；取起点之后的第一处
        ("HA25-3 CancelPendingInputHolds 全局槽块", CANCEL_ALL_OLD, 1),
        ("HA25-4 会话取消全局槽块", CANCEL_SESSION_OLD, 1),
        ("HA25-5 会话取消注释", CANCEL_SESSION_COMMENT_OLD, 1),
    ]
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 {c}）" for n, a, c in checks if src.count(a) != c]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    # 退役后不得再有全局槽的引用（防漏改：任何残留都会编译失败，这里提前给出可读的失败）
    start = src.index(ASYNC_START)
    end = src.index(ASYNC_END, start) + len(ASYNC_END)
    region = src[start:end]
    if "Napi::Value HoldKeyGlobalAsync(" not in region or "HoldKeyToPid" in region:
        print(f"{tag} 锚校验失败：异步 hold 区边界不符（未包含 HoldKeyGlobalAsync 或越界）")
        return 2
    out = src[:start] + ASYNC_NEW + src[end:]
    out = out.replace(HALF_COMMENT_OLD, HALF_COMMENT_NEW).replace(HALF_TAIL_OLD, HALF_TAIL_NEW)
    out = out.replace(CANCEL_ALL_OLD, CANCEL_ALL_NEW)
    out = out.replace(CANCEL_SESSION_OLD, CANCEL_SESSION_NEW).replace(CANCEL_SESSION_COMMENT_OLD, CANCEL_SESSION_COMMENT_NEW)
    # 退役后不得再有全局槽 / 旧助手的引用（任何残留都会编译失败，这里提前给出可读的失败）
    residual = [ln.strip() for ln in out.split("\n")
                if ("g_globalHold" in ln or "ReleaseGlobalModifiers" in ln) and not ln.strip().startswith("//")]
    if residual:
        print(f"{tag} 锚校验失败：替换后仍有全局槽/旧助手引用 {len(residual)} 行，例如：{residual[0][:90]}")
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，替换后无残留，未写入）")
        return 0
    print(f"{tag} 应用 HA25-2 HoldKeyGlobalAsync 整段（状态槽 / ReleaseGlobalModifiers / 手写序列退役）")
    print(f"{tag} 应用 HA25-1 PostChordHalfGlobal 尾部 sleep")
    print(f"{tag} 应用 HA25-3 CancelPendingInputHolds 全局槽块")
    print(f"{tag} 应用 HA25-4/5 CancelInputHoldsForSession 全局槽块与注释")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"{tag} 应用完成：5 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
