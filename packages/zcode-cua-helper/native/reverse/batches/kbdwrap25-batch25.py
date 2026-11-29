#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""kbdwrap25 键盘包装层按官方结构重排（批次 25，2026-11-24）——kbdwrap25-batch25.py

起因（三步重叠序列探针 /tmp/cua-parity/probe-holdstale.cjs，死 pid）：
  typeTextToPid 在途时调一次 holdKeyToPid（被拒）→ 等打字结束 → 再调 holdKeyToPid
  官方 true，我方 false 且此后一直 false——被 worker try_lock 拒掉的 hold 条目留在注册表里，
  包装点的「注册表非空 → 拒绝」门把之后的 hold 全挡了。行为矩阵（两步用例）没覆盖到。

复读官方（lldb 反汇编；llvm-objdump 把 casal/ldapr 印成 .long）得到完整结构：
  QueueTypeTextToPid@0x44840  u16>1024 → text_too_long；pid<1/bundle 空 → invalid_target；
                             AX 信任门 → rejected；关队列字节（ldaprb×3）→ cancelled；
                             在途 worker 槽 >7 → input_busy；ghost begin(kind=1) → nothrow new
  QueuePressKeyToPid@0x48264  ParseKeyChord 失败 → invalid_key_chord；pid<1/bundle 空 →
                             invalid_target；AX → rejected；槽 >7 → input_busy（包装层无关队列检查）
  QueueHoldKeyToPid@0x4bc28   和弦失败或 duration∉[0,30] → invalid_key_chord；pid<1/bundle 空 →
                             invalid_target；AX → rejected；锁内关队列字节/会话在取消集 → cancelled；
                             槽 >7 → input_busy；包装层不登记条目
  InputWorker::Execute@0x47a90 期限 → input_expired；try_lock 失败 → input_busy；取闸后复查
                             关队列字节 → cancelled；perform 失败 → failureProbe ? cancelled : rejected
  三个闭包（0x4680c / 0x49410 / 0x4ca50，取闸之后执行）  AX 复查 → verified 时
                             LivePidMatchesExpectedBundle（大小写不敏感 + isTerminated）→ 投递
  在途 worker 槽计数 0xbbee8   >7 拒；casal 自增；nothrow new 失败回滚（verified → worker_error）；
                             ~InputWorker@0x478a4 自减
  Verified NAPI 包装（0x173a0 / 0x181e0 等）  只做类型校验 + 可选窗口号
                             （ParseOptionalKeyboardWindowId@0x4d930：在场且非法 → invalid_target）
                             后直调 Queue*（verified=true），自身不带门

我方旧稿把 Verified 的门复制在 NAPI 函数里，与官方的出入（[E] probe-holdv / probe-wid）：
  pid<1 与 cancelled/input_busy 的先后反了（官方 invalid_target 在前，5 行差异）
  bundle 比对在取闸之前且用大小写敏感的 BundleMatches（别的输入在途 + bundle 不符：
    官方 input_busy、我方 rejected）
  非法和弦报 rejected（官方 invalid_key_chord）
  可选窗口号在场且非法不报 invalid_target（type/press 第 4 参、hold 第 6 参）
  在途 worker 槽门缺失（连发 12 个：官方第 9 个起在同步循环后立即落定）
  hold 条目在包装点登记（永久 false bug）

修改（13 op）：
  KW25-01 ParseOptionalKeyboardWindowId 改官方 bool 形（plain 调用点忽略返回值）
  KW25-02 InputWorker::Execute 取闸后复查关队列 → cancelled
  KW25-03 在途槽计数 + Acquire/Release；KW25-04 ~InputWorker 自减
  KW25-05 QueueKeyboardInputWorker 槽门 + nothrow + 回滚
  KW25-06/07/08 三个 Queue* 包装按官方门序重写（plain 与 Verified 同一包装）
  KW25-09/10/11 三个 Verified NAPI 函数降为「类型校验 + 可选窗口号 + 直调」
  KW25-12/13 HoldKeyGlobalAsync / DragAsync 槽门 + 回滚
  KW25-14 摘除无调用点的 PromiseRejected（前向声明+定义）与 TypeTextToPidMixed

用法：
  python3 kbdwrap25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [KBDWRAP25-BATCH25-APPLIED]"
TAG = "[批次25 kbdwrap25]"

NEW_PARSE = r'''static bool __attribute__((used)) ParseOptionalKeyboardWindowId(
    const Napi::CallbackInfo &info, size_t idx, uint32_t &windowId) {  // used：薄壳内联防御
  // ''' + TAG + r''' [S] 官方 0x4d930（bool 返回）：实参缺席 / undefined / null → true（windowId=0）；
  // 在场则必须是 [1, 2^32-1] 的整数 → windowId；否则 false。Verified 面据此回 invalid_target
  //（[E] type/press 第 4 参、hold 第 6 参：0 / 1.5 / -1 / NaN / Inf / 2^32 / 非数值 → invalid_target，
  // 1 与 2^32-1 放行）；plain 面忽略返回值、windowId 保持 0（[E] 死 pid 各形态均 true）。
  windowId = 0;
  if (info.Length() <= idx) return true;
  if (info[idx].IsUndefined() || info[idx].IsNull()) return true;
  if (!info[idx].IsNumber()) return false;
  const double v = info[idx].As<Napi::Number>().DoubleValue();
  if (!(v >= 1.0 && v <= 4294967295.0 && std::floor(v) == v)) return false;
  windowId = (uint32_t)v;
  return true;
}
'''

OLD_PARSE = r'''static void __attribute__((used)) ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx,
                                          uint32_t &windowId) {  // used：薄壳内联防御
  windowId = 0;
  if (info.Length() > idx && info[idx].IsNumber()) {
    double v = info[idx].As<Napi::Number>().DoubleValue();
    if (v > 0 && v <= 4294969344.0) windowId = (uint32_t)v;
  }
}
'''

OLD_EXECUTE_TRYLOCK = r'''    if (!g_inputWorkerGate.try_lock()) {
      ok_ = false;
      error_ = "input_busy";
      return;
    }
    // [S] 0x47b50-0x47bb4：perform 闭包（down→wait→up 全序列，官方 $_0 形）；
    // 失败经 failureProbe（官方 $_1 形）区分 rejected/cancelled。
    ok_ = perform_ ? perform_() : false;
    if (!ok_) {
      const char *e = "rejected";
      if (failureProbe_ && failureProbe_()) e = "cancelled";
      error_ = e;
    }
    g_inputWorkerGate.unlock();
'''

NEW_EXECUTE_TRYLOCK = r'''    // [批次25 kbdwrap25] RAII 持闸：Execute 的每条出口（含下方关队列复查的早退）都释放闸。
    // [S] 0x47ab0-0x47b4c：worker 级单槽门（try_lock → "input_busy"）——队列级
    // 单槽门之上的官方串行化，真并发才可达。旧形裸 try_lock + 函数尾 unlock：插入早退
    // 分支时漏解锁会让闸永久锁死（之后所有 worker input_busy），三步重叠序列探针
    //（/tmp/cua-parity/probe-slotleak2.cjs busyHold）实测抓到后改 RAII。
    std::unique_lock<std::mutex> gate(g_inputWorkerGate, std::try_to_lock);
    if (!gate.owns_lock()) {
      ok_ = false;
      error_ = "input_busy";
      return;
    }
    // [S] 0x47ac0-0x47b0c：取闸后在 0xbc0 锁内复查关队列字节（0xe72）==1 →
    // "cancelled"、不执行闭包（所有 InputWorker 同门；press/hold 的 Verified 关队列
    // "cancelled" 即此来源）。被拒的 worker 不会登记 hold 条目。
    {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      if (g_inputQueueClosed) {
        ok_ = false;
        error_ = "cancelled";
        return;
      }
    }
    // [S] 0x47b50-0x47bb4：perform 闭包（down→wait→up 全序列，官方 $_0 形）；
    // 失败经 failureProbe（官方 $_1 形）区分 rejected/cancelled。
    ok_ = perform_ ? perform_() : false;
    if (!ok_) {
      const char *e = "rejected";
      if (failureProbe_ && failureProbe_()) e = "cancelled";
      error_ = e;
    }
'''

OLD_DTOR_ANCHOR = (
    "  Napi::Promise Promise() { return deferred_.Promise(); }\n"
    "  void Execute() override {\n"
    "    // [S] 0x47aa0-0x47b2c：worker 启动期限首查（now+2s 硬顶）。\n")
NEW_DTOR_ANCHOR = (
    "  Napi::Promise Promise() { return deferred_.Promise(); }\n"
    "  // " + TAG + " [S] ~InputWorker@0x478a4：在途槽计数自减（为 0 不减）\n"
    "  ~InputWorker() override { InputWorkerSlotRelease(); }\n"
    "  void Execute() override {\n"
    "    // [S] 0x47aa0-0x47b2c：worker 启动期限首查（now+2s 硬顶）。\n")

OLD_COUNTER_ANCHOR = (
    "// [S][gongren-batch14] Execute 单槽门全局（官方 0xbbc00 mutex 对）。\n"
    "std::mutex g_inputWorkerGate;\n"
    "class InputWorker : public Napi::AsyncWorker {\n")
NEW_COUNTER_ANCHOR = (
    "// [S][gongren-batch14] Execute 单槽门全局（官方 0xbbc00 mutex 对）。\n"
    "std::mutex g_inputWorkerGate;\n"
    "// " + TAG + " [S] 在途 InputWorker 槽计数（官方 0xbbee8，uint64）：五个建 worker 的包装点在\n"
    "// 创建前先判「>7 → input_busy」再 casal 自增（QueueTypeTextToPid 0x44fa4-0x44ff8 /\n"
    "// QueuePressKeyToPid 0x48444 / QueueHoldKeyToPid 0x4bf50 / HoldKeyGlobalAsync 0x25a10 /\n"
    "// DragAsync 0x1cbd4）；nothrow new 失败回滚自减；~InputWorker（0x478a4）自减（为 0 不减）。\n"
    "// 即至多 8 个 InputWorker 同时存活，第 9 个起在包装点同步拒绝、不建 worker、不发 ghost begin\n"
    "//（[E] 同一 tick 连发 12 个 typeTextToPid：官方第 9-12 个在同步循环后的第一轮微任务落定，\n"
    "// 第 2-8 个经 worker try_lock；我方修前 11 个全经 worker）。旧稿登记为「会话槽计数门\n"
    "// 不承载」——非 ghost 会话域所有物，本批闭合。读写都在 JS 线程（包装点创建、OnOK 后析构），\n"
    "// 无跨线程竞争；atomic 取 casal 的 acq-rel 语义。\n"
    "static std::atomic<uint64_t> g_inputWorkerSlots{0};\n"
    "static bool InputWorkerSlotAcquire() {  // false = 已有 ≥8 个在途 worker\n"
    "  uint64_t cur = g_inputWorkerSlots.load(std::memory_order_relaxed);\n"
    "  while (cur <= 7) {\n"
    "    const uint64_t next = cur + 1;\n"
    "    if (g_inputWorkerSlots.compare_exchange_weak(cur, next, std::memory_order_acq_rel)) return true;\n"
    "  }\n"
    "  return false;\n"
    "}\n"
    "static void InputWorkerSlotRelease() {\n"
    "  uint64_t cur = g_inputWorkerSlots.load(std::memory_order_relaxed);\n"
    "  while (cur != 0 &&\n"
    "         !g_inputWorkerSlots.compare_exchange_weak(cur, cur - 1, std::memory_order_acq_rel)) {\n"
    "  }\n"
    "}\n"
    "class InputWorker : public Napi::AsyncWorker {\n")

OLD_KBHELPER = r'''static Napi::Value QueueKeyboardInputWorker(Napi::Env env, std::function<bool()> perform,
                                            bool verified, int slot,
                                            std::function<bool()> failureProbe = nullptr) {
  InputWorker *w = new InputWorker(env, std::move(perform), verified,
                                   std::chrono::steady_clock::now() +
                                       std::chrono::nanoseconds(2000000000),
                                   std::move(failureProbe), slot, ghost_cursor_request_session());
  w->Queue();
  return w->Promise();
}
'''
NEW_KBHELPER = r'''static Napi::Value QueueKeyboardInputWorker(Napi::Env env, std::function<bool()> perform,
                                            bool verified, int slot,
                                            std::function<bool()> failureProbe = nullptr) {
  // ''' + TAG + r''' [S] 包装点在途槽门（QueueTypeTextToPid 0x44fa4-0x4500c / QueuePressKeyToPid
  // 0x48444-0x484a8）：已有 ≥8 个在途 InputWorker → 不建 worker，verified →
  // {ok:false,error:"input_busy"}、否则 promise false；nothrow new 失败 → 槽回滚 +
  // 非 verified promise false / verified "worker_error"（0x451bc-0x451f4）。
  if (!InputWorkerSlotAcquire())
    return verified ? ResolvedInputOutcomePromise(env, false, "input_busy")
                    : ResolvedBoolPromise(env, false);
  InputWorker *w = new (std::nothrow) InputWorker(env, std::move(perform), verified,
                                                   std::chrono::steady_clock::now() +
                                                       std::chrono::nanoseconds(2000000000),
                                                   std::move(failureProbe), slot,
                                                   ghost_cursor_request_session());
  if (w == nullptr) {
    InputWorkerSlotRelease();
    return verified ? ResolvedInputOutcomePromise(env, false, "worker_error")
                    : ResolvedBoolPromise(env, false);
  }
  w->Queue();
  return w->Promise();
}
'''

NEW_QTTP = r'''static Napi::Value __attribute__((used)) QueueTypeTextToPid(
    Napi::Env env, int32_t pid, std::u16string text, std::string bundle,
    bool verified, uint32_t windowId) {  // used：单调用站点内联防御
  // ''' + TAG + r''' [S] 官方 QueueTypeTextToPid@0x44840 门序（plain 与 Verified 走同一包装，仅落定面不同）：
  //   u16 长度 >1024（0x44884）                    → text_too_long / false
  //   pid<1（0x448b4）或 bundle 空（0x448c4）      → invalid_target / false
  //   AX 信任门（0x44964-0x449d0）                → rejected / false
  //   关队列取消字节（0x449d4-0x44a00 ldaprb×3）   → cancelled / false
  //   键位表缓存键比对 + 逐 UTF-16 单元键码预解析（0x44a04-0x44f9c）
  //   在途 worker 槽 >7（0x44fa4，QueueKeyboardInputWorker 内）→ input_busy / false
  //   ghost begin(kind=1)（0x4501c）→ nothrow new InputWorker
  // 闭包 $_0（0x4680c，取闸之后执行）：AX 复查（0x46888）→ verified 时
  // LivePidMatchesExpectedBundle（0x468bc）→ 逐 UTF-16 单元投递（0x46930 起，
  // TypeTextToPidMixedUnits 承载）。bundle 比对在取闸之后——「别的输入在途 + bundle 不符」
  // 官方落 input_busy 而非 rejected（[E] probe-holdv）。旧稿把 Verified 的门复制在 NAPI
  // 函数里且顺序不同，见本批 docstring。
  // 长度上限按 UTF-16 code units（[E] a×1024→true / a×1025→false / 😀×512→true /
  // 😀×513（1026u16）→false；[S] 0x44884 cmp #0x401 比较的是 u16string size）。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verified ? ResolvedInputOutcomePromise(env, false, err) : ResolvedBoolPromise(env, false);
  };
  if (text.size() > 1024) return reject("text_too_long");
  // bundle 空检查只对 Verified（官方 0x448bc cbz w20：plain 直接进 AX 门；plain 的 bundle 恒空串）
  if (pid < 1 || (verified && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  if (KeyboardVerifiedGateState() == 1) return reject("cancelled");
  std::function<bool()> perform = [pid, text, bundle, verified, windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x46888 worker 内复查
    if (verified && !LivePidMatchesExpectedBundle(pid, bundle)) return false;  // [S] 0x468bc
    return TypeTextToPidMixedUnits(pid, text, windowId);
  };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x4501c-0x45034（enabled → begin(kind=1)；ctor w6=1）
  // + OnOK 0x47c04 end_action（注入完成时刻收口）。
  GhostInputActionBegin(1);
  return QueueKeyboardInputWorker(env, perform, verified, 1,
                                  []() -> bool { return KeyboardVerifiedGateState() == 1; });
}
'''

NEW_QPKP = r'''static Napi::Value __attribute__((used)) QueuePressKeyToPid(
    Napi::Env env, int32_t pid, std::string chord, std::string bundle, bool verified,
    uint32_t windowId) {  // used：单调用站点内联防御
  // ''' + TAG + r''' [S] 官方 QueuePressKeyToPid@0x48264 门序（plain 与 Verified 同一包装）：
  //   ParseKeyChord 失败（0x482b4）           → invalid_key_chord / false
  //   pid<1（0x48300）或 bundle 空（0x48310） → invalid_target / false
  //   AX 信任门（0x483d8-0x4843c）            → rejected / false
  //   在途 worker 槽 >7（0x48440）            → input_busy / false
  //   ghost begin(kind=2)（0x484c0）→ nothrow new InputWorker
  //（包装层无关队列检查：关队列的 "cancelled" 由 InputWorker::Execute 取闸后复查给出。）
  // 闭包 $_0（0x49410，取闸之后）：AX 复查（0x49488）→ verified LivePidMatchesExpectedBundle
  //（0x494bc）→ 重解析和弦（0x494d4）→ 逐修饰键序列投递（前向修饰 down 累进→终键 down→
  // 20ms pacing→终键 up→倒序修饰 up，PostKeyChordOfficial 承载）。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verified ? ResolvedInputOutcomePromise(env, false, err) : ResolvedBoolPromise(env, false);
  };
  // 包装层只看 token 列表是否为空（官方 ParseKeyChord(string)@0x48884 返回 token vector，
  // 调用点 0x482bc 取 begin/end 比对）；逐 token 解析在闭包里——不可解析的键名（如
  // "notakeyz"）官方报 rejected 而非 invalid_key_chord（[E] probe-holdv）。
  if (KeyChordTokens(chord).empty()) return reject("invalid_key_chord");  // plain → promise false（非 throw）
  // bundle 空检查只对 Verified（官方 0x48308 cbz w20：plain 直接进 AX 门）
  if (pid < 1 || (verified && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  std::function<bool()> perform = [pid, chord, bundle, verified, windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x49488 worker 内复查
    if (verified && !LivePidMatchesExpectedBundle(pid, bundle)) return false;  // [S] 0x494bc
    uint16_t keycode = 0;
    uint32_t mods = 0;
    bool needShift = false;
    std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
    std::string finalKey;
    if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey)) return false;
    // [S] micro-stray S5：官方逐修饰键序列（0x49410 lambda）——单事件 flags 位承载。
    return PostKeyChordOfficial(pid, modTokens, finalKey, windowId);
  };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x484c0-0x484d4（enabled → begin(kind=2)；ctor w6=2）
  // + OnOK end_action（注入完成时刻收口）。官方包装层无 failureProbe（nm 仅 $_0）：闭包失败 → rejected。
  GhostInputActionBegin(2);
  return QueueKeyboardInputWorker(env, perform, verified, 2);
}
'''

NEW_QHKP = r'''// ''' + TAG + r''' [S] 官方 QueueHoldKeyToPid 0x4bed4-0x4bf0c 的会话取消集查（锁内 find）
static bool HoldSessionCancelled(const std::string &session) {
  std::lock_guard<std::mutex> lock(g_inputHoldMutex);
  return !session.empty() && g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end();
}
// [批次25 kbdwrap25] [S] 官方包装点只判 ParseKeyChord(string) 的 token vector 是否为空
//（Press 0x482bc / Hold 0x4bc84 调用点各取 begin/end 比对）；本仓 1 参 token 形与 6 参组合形
// 重载，取地址消歧。
static std::vector<std::string> KeyChordTokens(const std::string &text) {
  static std::vector<std::string> (&parse)(const std::string &) = ParseKeyChord;
  return parse(text);
}
static Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,
                                     double durationSeconds, std::string session,
                                     bool verifiedResolve, std::string bundle,
                                     uint32_t windowId) {
  // ''' + TAG + r''' [S] 官方 QueueHoldKeyToPid@0x4bc28 门序（plain 与 Verified 同一包装）：
  //   ParseKeyChord 失败（0x4bc84）或 duration∉[0,30]（0x4bcc4-0x4bd44）→ invalid_key_chord / false
  //   pid<1（0x4bd94）或 verified 且 bundle 空（0x4bda0）           → invalid_target / false
  //   AX 信任门（0x4be28-0x4be8c）                                 → rejected / false
  //   0xbc0 锁内：关队列字节 0xe72==1（0x4bea0）→ cancelled / false；
  //              会话在取消集（0x4bed4-0x4bf0c hash find）→ cancelled / false
  //   在途 worker 槽 >7（0x4bf50）                                 → input_busy / false
  //   ghost begin(kind=1)（0x4bfd0）→ nothrow new InputWorker（失败 0x4c09c：槽回滚 +
  //   false / verified "worker_error"）
  // 闭包 $_0（0x4ca50，取闸之后）：AX 复查（0x4cad8）→ verified LivePidMatchesExpectedBundle
  //（0x4cb04）→ 重解析和弦（0x4cb20）→ 锁内取消集复查（0x4cb38-0x4cba0）→ down→等待→up。
  // 包装层不登记 hold 条目、没有「已有 hold → 拒绝」的门：官方没有 hold 注册表，取消靠
  // 关队列字节 + 会话取消集，重叠 hold 在 worker 的 try_lock 上被拒。旧稿在包装点登记
  // 条目并带两道「注册表非空 → 拒绝」门——被 try_lock 拒掉的 hold 条目永远留在注册表里，
  // 之后所有 holdKeyToPid 恒 false（[E] probe-holdstale：打字在途时调一次 hold 后，官方
  // 下一次 hold true、我方 false）。本仓保留注册表（cancelInputHoldsForSession 的条目面），
  // 但登记移进闭包（取闸之后），投递失败即摘除。
  const auto reject = [&](const char *err) -> Napi::Value {
    return verifiedResolve ? ResolvedInputOutcomePromise(env, false, err)
                           : ResolvedBoolPromise(env, false);
  };
  // 包装层只看 token 列表是否为空 + duration 域；逐 token 解析在闭包里（不可解析的键名
  // 官方报 rejected 而非 invalid_key_chord，[E] probe-holdv "notakeyz" 五行）。
  if (KeyChordTokens(key).empty() || !(durationSeconds >= 0 && durationSeconds <= 30.0))
    return reject("invalid_key_chord");
  if (pid < 1 || (verifiedResolve && bundle.empty())) return reject("invalid_target");
  if (!AxTrustedNoPrompt()) return reject("rejected");
  if (KeyboardVerifiedGateState() == 1 || HoldSessionCancelled(session)) return reject("cancelled");
  // [buhuo-batch15] $_0 捕获集对齐官方 0x4c010-0x4c068 值捕七族
  //（pid/key/duration/session/verified/bundle/windowId）——三 string 值捕使 function<bool()>
  // 转换构造 C1@0x4c490 体积越过内联阈（官方 168B 独立发射——本仓实测三档捕获集均未触发
  // 独立发射，C1 形态登记内联阈门，见台账）。和弦在闭包内解析（官方同位 0x4cb20）。
  const std::string holdKey = key;
  const std::string holdSession = session;
  const std::string holdBundle = bundle;
  auto perform = [pid, key, durationSeconds, holdSession, verifiedResolve, holdBundle,
                  windowId]() -> bool {
    if (!AxTrustedNoPrompt()) return false;  // [S] 0x4cad8 worker 内复查
    if (verifiedResolve && !LivePidMatchesExpectedBundle(pid, holdBundle)) return false;  // [S] 0x4cb04
    // [S] 0x4cb20：闭包内重解析（官方 token vector + ModifierFlag/KeycodeForKey 逐 token）
    uint16_t keycode = 0;
    uint32_t mods = 0;
    bool needShift = false;
    std::vector<std::pair<std::string, uint32_t>> modTokens;
    std::string finalKey;
    if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;
    const std::vector<std::pair<std::string, uint32_t>> &holdTokens = modTokens;
    const std::string &holdFinalKey = finalKey;
    // [S] 批次24 输入时序（G2）：官方 hold λ（0x4cad0-0x4cfe0）down 前取消门
    //（0xe72 字节 + 会话集）——cs 后同会话新 hold 拒发事件，归 "cancelled"。
    if (InputHoldCancelledForSession(holdSession)) return false;
    InputHoldEntry h{};
    h.pid = pid;
    h.keycode = keycode;
    h.mods = mods;
    h.needShift = needShift;
    h.windowId = windowId;
    h.session = holdSession;
    h.modTokens = holdTokens;
    h.finalKey = holdFinalKey;
    // 期限自闭包执行时刻起算（官方 WaitForInputHold(duration, session) 在闭包内取 now）
    h.deadline = std::chrono::steady_clock::now() +
                 std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                     std::chrono::duration<double>(durationSeconds));
    h.cancelled = false;
    {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      if (g_inputQueueClosed) return false;
      h.id = g_nextInputHoldId++;
      g_inputHolds.push_back(h);
    }
    const uint64_t holdId = h.id;
    if (!PostKeyChordToPidDown(pid, holdTokens, holdFinalKey, windowId)) {
      std::lock_guard<std::mutex> lock(g_inputHoldMutex);
      RemoveInputHoldLocked(holdId);  // 投递失败即摘除，不留条目
      return false;
    }
    std::unique_lock<std::mutex> lock(g_inputHoldMutex);
    InputHoldEntry *e = FindInputHoldLocked(holdId);
    if (e == nullptr) return false;
    const InputHoldEntry copy = *e;
    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。
    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(holdId);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(holdId);
    lock.unlock();
    // [S] keyboard-e2e D4：释放=和弦 up 半段（终键 up 全量 acc+倒序修饰 up）——
    // 官方 hold lambda $_1/结束路径（0x51174/0x511de 同构 ToPid 面）；取消路径同样释放防滞留。
    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
    return !cancelled;
  };
  // [buhuo-batch15] $_1（官方 0x4d894，C1@0x4c538 独立发射）= InputHoldCancelledForSession@0x4c3f4：
  // 闭包失败时会话/关队列已取消 → "cancelled"，否则 "rejected"（bundle 不符）。
  auto failureProbe = [holdSession]() -> bool { return InputHoldCancelledForSession(holdSession); };
  // [jihuo24-batch24] [S] 包装 ghost 三连 0x4bfd0-0x4bfe8（enabled → begin(kind=1)；ctor w6=1）
  // ——end_action 由 InputWorker::OnOK（slot=1）在 hold 完成时刻收口（官方同位点）。
  GhostInputActionBegin(1);
  return QueueKeyboardInputWorker(env, perform, verifiedResolve, 1, failureProbe);
}
'''

NEW_TTPV = r'''Napi::Value TypeTextToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "typeTextToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // ''' + TAG + r''' [S] 官方 TypeTextToPidVerified@0x173a0 = 四参类型校验 + int32 pid（0x176d8）
  // + bundle Utf8Value（0x177ac）+ text Utf16Value（0x17834）+ 可选第 4 参窗口号
  //（0x17848 ParseOptionalKeyboardWindowId(info,3)，在场且非法 → invalid_target 0x178c4）
  // 后直调 QueueTypeTextToPid(verified=true)（0x17898）——全部门在包装里。
  // [E] 成功面 {ok:true,error:null}（ax-actions 批①：对象非 bool）。
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 3, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueueTypeTextToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[2].As<Napi::String>().Utf16Value(),
                            info[1].As<Napi::String>().Utf8Value(), true, windowId);
}
'''

NEW_PKPV = r'''Napi::Value PressKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env,
        "pressKeyToPidVerified(pid, expectedBundleId, text) expects a pid, bundle id, and key text")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // ''' + TAG + r''' [S] 官方 PressKeyToPidVerified = 四参类型校验 + 可选第 4 参窗口号（在场且非法 →
  // invalid_target）后直调 QueuePressKeyToPid(verified=true)——invalid_key_chord / invalid_target /
  // rejected / input_busy 的先后在包装里。
  // [E] 成功面 {ok:true,error:null}（批①：对象非 bool）。
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 3, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueuePressKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                            info[2].As<Napi::String>().Utf8Value(),
                            info[1].As<Napi::String>().Utf8Value(), true, windowId);
}
'''

NEW_HKPV = r'''Napi::Value HoldKeyToPidVerified(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2) ||
      !IsArgNumber(info, 3)) {
    Napi::TypeError::New(env,
        "holdKeyToPidVerified(pid, expectedBundleId, text, duration) expects a pid, bundle id, key text, and duration")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // ''' + TAG + r''' [S] 官方 HoldKeyToPidVerified@0x181e0 = 四参类型校验 + int32 pid + bundle/key
  // Utf8Value + duration double（0x187a4）+ 可选第 5 参会话键（0x187f8 argc≥5 且 IsString →
  // Utf8Value，否则空串）+ 可选第 6 参窗口号（0x18854 ParseOptionalKeyboardWindowId(info,5)，
  // 在场且非法 → invalid_target）后直调 QueueHoldKeyToPid(verified=true)（0x188c0）——全部门在
  // 包装里。旧稿在 NAPI 函数里复制了一层门（关队列/在途门先于 pid<1、bundle 比对在取闸之前、
  // 非法和弦报 rejected）。
  // [E] 成功面 {ok:true,error:null}；duration==0 过门后经 worker down→WaitForInputHold(0)→up
  //（官方 [0,30] 闭区间；dur<0 或 >30 → invalid_key_chord）。
  // [S] 批次24（G2）：会话键透传（官方第 5 参面）——cs(会话) 可取消本 hold。
  std::string session = IsArgString(info, 4) ? info[4].As<Napi::String>().Utf8Value()
                                             : std::string();
  uint32_t windowId = 0;
  if (!ParseOptionalKeyboardWindowId(info, 5, windowId))
    return ResolvedInputOutcomePromise(env, false, "invalid_target");
  return QueueHoldKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),
                           info[2].As<Napi::String>().Utf8Value(),
                           info[3].As<Napi::Number>().DoubleValue(), session,
                           /*verifiedResolve=*/true,
                           info[1].As<Napi::String>().Utf8Value(), windowId);
}
'''

OLD_GLOBAL = (
    "  InputWorker *w = new InputWorker(\n"
    "      env, std::move(performGlobal), false,\n"
    "      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),\n"
    "      std::function<bool()>(), 0, session);\n"
    "  w->Queue();\n")
NEW_GLOBAL = (
    "  // " + TAG + " [S] 包装点在途槽门（HoldKeyGlobalAsync 0x25a10-0x25a44，InputHoldCancelledForSession\n"
    "  // 之后）：已有 ≥8 个在途 InputWorker → promise false；nothrow new 失败 → 槽回滚 + promise false\n"
    "  //（0x25b00-0x25b28）。\n"
    "  if (!InputWorkerSlotAcquire()) return ResolvedBoolPromise(env, false);\n"
    "  InputWorker *w = new (std::nothrow) InputWorker(\n"
    "      env, std::move(performGlobal), false,\n"
    "      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),\n"
    "      std::function<bool()>(), 0, session);\n"
    "  if (w == nullptr) {\n"
    "    InputWorkerSlotRelease();\n"
    "    return ResolvedBoolPromise(env, false);\n"
    "  }\n"
    "  w->Queue();\n")

OLD_DRAG_A = (
    "  InputWorker *w = new (std::nothrow)\n"
    "      InputWorker(env, perform, /*verified=*/false,\n")
NEW_DRAG_A = (
    "  // " + TAG + " [S] 0x1cbd4-0x1cc0c 在途槽门（旧注「会话槽计数门不承载」项闭合）：已有 ≥8 个\n"
    "  // 在途 InputWorker → promise false；否则 casal 自增后再建 worker。\n"
    "  if (!InputWorkerSlotAcquire()) return ResolvedBoolPromise(env, false);\n"
    "  InputWorker *w = new (std::nothrow)\n"
    "      InputWorker(env, perform, /*verified=*/false,\n")
OLD_DRAG_B = (
    "  if (w == nullptr) return ResolvedBoolPromise(env, false);\n"
    "  w->Queue();\n"
    "  return w->Promise();\n"
    "}\n"
    "Napi::Value DragToPid(const Napi::CallbackInfo &info) {\n")
NEW_DRAG_B = (
    "  // " + TAG + " [S] 0x1cc58：nothrow new 失败 → 槽回滚 + promise false\n"
    "  if (w == nullptr) {\n"
    "    InputWorkerSlotRelease();\n"
    "    return ResolvedBoolPromise(env, false);\n"
    "  }\n"
    "  w->Queue();\n"
    "  return w->Promise();\n"
    "}\n"
    "Napi::Value DragToPid(const Napi::CallbackInfo &info) {\n")

# (名称, 旧文本, 新文本)——整段精确替换
EXACT_OPS = [
    ("KW25-01 ParseOptionalKeyboardWindowId", OLD_PARSE, NEW_PARSE),
    ("KW25-02 Execute RAII 持闸 + 取闸后复查关队列", OLD_EXECUTE_TRYLOCK, NEW_EXECUTE_TRYLOCK),
    ("KW25-04 ~InputWorker", OLD_DTOR_ANCHOR, NEW_DTOR_ANCHOR),
    ("KW25-03 槽计数+Acquire/Release", OLD_COUNTER_ANCHOR, NEW_COUNTER_ANCHOR),
    ("KW25-05 QueueKeyboardInputWorker", OLD_KBHELPER, NEW_KBHELPER),
    ("KW25-12 HoldKeyGlobalAsync 槽门", OLD_GLOBAL, NEW_GLOBAL),
    ("KW25-13a DragAsync 槽门", OLD_DRAG_A, NEW_DRAG_A),
    ("KW25-13b DragAsync 回滚", OLD_DRAG_B, NEW_DRAG_B),
    # KW25-14 死代码摘除：Verified NAPI 函数降为直调后无调用点（构建报 unused function）
    ("KW25-14a 删 PromiseRejected 前向声明",
     "static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);\n", ""),
    ("KW25-14b 删 PromiseRejected 定义",
     "static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {\n"
     "  return ResolvedInputOutcomePromise(info.Env(), false, error);  // [S] 批次14：info 形薄壳（旧调用面；[b21-f3-B2] 改形后经官方名中转）\n"
     "}\n", ""),
    ("KW25-14c 删 TypeTextToPidMixed 定义",
     "static bool TypeTextToPidMixed(int32_t pid, const std::string &text, uint32_t windowId) {\n"
     "  NSString *whole = [NSString stringWithUTF8String:text.c_str()];\n"
     "  std::vector<uint16_t> units([whole length]);\n"
     "  if ([whole length] > 0) [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];\n"
     "  return TypeTextToPidMixedUnits(pid, std::u16string(units.begin(), units.end()),\n"
     "                                  windowId);\n"
     "}\n", ""),
]

# (名称, 起始行全文（唯一）, 结束标记（起始行之后首个，唯一）, 新文本)——整函数替换
SPAN_OPS = [
    ("KW25-06 QueueTypeTextToPid",
     "static Napi::Value __attribute__((used)) QueueTypeTextToPid(\n",
     "  return QueueKeyboardInputWorker(env, run, false, 1);\n}\n", NEW_QTTP),
    ("KW25-07 QueuePressKeyToPid",
     "static Napi::Value __attribute__((used)) QueuePressKeyToPid(\n",
     "  return ResolvedBoolPromise(env, run());\n}\n", NEW_QPKP),
    ("KW25-08 QueueHoldKeyToPid",
     "static Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,\n",
     "      failureProbe, 1, session);\n  w->Queue();\n  return w->Promise();\n}\n", NEW_QHKP),
    ("KW25-09 TypeTextToPidVerified",
     "Napi::Value TypeTextToPidVerified(const Napi::CallbackInfo &info) {\n",
     "      []() -> bool { return KeyboardVerifiedGateState() == 1; });\n}\n", NEW_TTPV),
    ("KW25-10 PressKeyToPidVerified",
     "Napi::Value PressKeyToPidVerified(const Napi::CallbackInfo &info) {\n",
     "      true, 2, []() -> bool { return KeyboardVerifiedGateState() == 1; });\n}\n", NEW_PKPV),
    ("KW25-11 HoldKeyToPidVerified",
     "Napi::Value HoldKeyToPidVerified(const Napi::CallbackInfo &info) {\n",
     "                           duration, session, /*verifiedResolve=*/true, bundle, 0);\n}\n", NEW_HKPV),
]


def span_bounds(src, start, end):
    """返回 (s, e)：起始行唯一；结束标记在起始行之后整体唯一。任何不满足返回 None。"""
    if src.count(start) != 1:
        return None
    s = src.index(start)
    if src.count(end) != 1:
        return None
    e = src.index(end)
    if e <= s:
        return None
    return s, e + len(end)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: kbdwrap25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[kbdwrap25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, old, _new in EXACT_OPS:
        n = src.count(old)
        if n != 1:
            bad.append(f"{name}: 锚命中 {n} 次（需 1）")
    for name, start, end, _new in SPAN_OPS:
        if src.count(start) != 1:
            bad.append(f"{name}: 起始行命中 {src.count(start)} 次（需 1）")
        elif src.count(end) != 1:
            bad.append(f"{name}: 结束标记命中 {src.count(end)} 次（需 1）")
        elif span_bounds(src, start, end) is None:
            bad.append(f"{name}: 结束标记不在起始行之后")
    if bad:
        print("[kbdwrap25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[kbdwrap25-batch25] --check 通过（{len(EXACT_OPS)} 组精确锚 + {len(SPAN_OPS)} 组整函数锚全部按期望命中，未写入）")
        return 0
    out = src
    # 整函数替换自后向前，避免位移
    spans = sorted(((span_bounds(src, st, en), new, name) for name, st, en, new in SPAN_OPS),
                   key=lambda t: -t[0][0])
    for (s, e), new, name in spans:
        out = out[:s] + new + out[e:]
        print(f"[kbdwrap25-batch25] 应用 {name}（{src[s:e].count(chr(10))} 行 → {new.count(chr(10))} 行）")
    for name, old, new in EXACT_OPS:
        out = out.replace(old, new)
        print(f"[kbdwrap25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[kbdwrap25-batch25] 应用完成：{len(EXACT_OPS) + len(SPAN_OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
