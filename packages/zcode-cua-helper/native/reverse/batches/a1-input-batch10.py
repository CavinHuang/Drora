#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次 10 A1 输入注入引擎域补丁（2026-11-21）。

域名：a1-input（输入注入引擎剩余路径对齐）
官方=3.19.1 种子 ax_native.node（/Applications/ZCode.app 内 CUA Helper，1,088,928B，
sha256 befbf878…cc93f，符号/strings 与 3.18.2 零差分）；自建=生成器基线产物
（136 exports）。取证：/tmp/batch10-a1/official/{official-full.asm,official-nm.txt}
+ 双 addon 安全探针（NP 死 pid/形参校验/假 window；同步 begin=官方纯桩零副作用）。

修复族（[S] 反汇编锚 + [E] 官方实测）：
  F1 holdKeyToPid duration==0（批次9 P19 裁决）：
     官方 QueueHoldKeyToPid@0x4bc28 位级时长门（0x4bc94-0x4bcc4 = "有限且非负"，
     +0/-0/正数过、NaN/±Inf/负数拒）+ fcmp 30.0 上限（0x4bcd0 b.gt 拒）→ [0,30] 闭区间
     全部入队；duration==0 → worker 内 down→WaitForInputHold(0)（0x4d318：deadline
     已过 → 立即出循环 → 未取消返回 1，0x4d658-0x4d6d4）→up→resolve TRUE。
     [E] 官方 holdKeyToPid(NP,"a",0)→true、(NP,"a",-5)→false。旧自建 `>0` 门把
     dur==0 拒成 false=真差（批次9 K10 已证 Verified 面 dur0 投递，非 Verified 同源）。
  F2 dragToPid 按钮门：官方 DragToPid@0x1edd4 层序=元数/类型→pid/坐标层2（0x1f3b0）
     →ResolveMouseButton@0x1f404 失败→0x1faec TypeError
     "dragToPid: button must be 'left', 'right', or 'middle'"（逐字）。旧自建无按钮门
     （ButtonForString 未知名静默映射 middle）。[E] 官方 (NP,1,2,3,4,"zzz")→THROW、
     (0,…,"zzz")→pid 错先抛。
  F3 begin 族同步桩：
     官方 beginBackgroundWindowInput@0x533f4=LegacyBackgroundInputRejected 无条件尾跳
     （恒 false 零解析零会话）；同步 Detailed@0x533fc=ParseWindowTarget@0x5373c 纯形参
     门（元数≥4、pid≥1、bundle 非空、windowId 正整数≤INT32_MAX、arg3=ParseBounds
     4 元数组 w>0/h>0）→BeginOutcomeToJs(reason=invalid_target|async_required)——
     形参合法也只回 async_required 失败形状（携带 pid/window_id/expected_bounds），
     绝不启会话；真 begin 只在 DetailedAsync（QueueBackgroundInput(op0)→worker）。
     旧自建三个入口共用会启动真会话的核心（焦点记录+合成激活+鼠标事件）——既分歧
     又有副作用风险。[E] 官方：plain 0/3/4 参全 false；det(NP,"x",1,[0,0,100,100])
     →async_required+目标字段；det 3 参/零 bounds/对象 bounds→invalid_target。
  F4 begin 核心门序（worker 等价，DetailedAsync 面）：官方 BeginFocusLockedDetailed
     字面量序 0x5a328→0x5a8c8：session_busy→bundle_mismatch→accessibility_untrusted
     →skylight_unavailable→window_missing→owner_mismatch→window_offscreen→
     bounds_mismatch（±1.0 四分量 fabd，0x5a6ec-0x5a744）→get_process_failed→
     focus_record_failed。失败形状：形参后失败携带 pid/window_id/expected_bounds；
     window 命中后 live_owner_pid/live_on_screen/live_bounds 填充（live_on_screen_list
     失败面恒 null）。[E] adet(NP,"x",1,bb)→bundle_mismatch、(真bundle,假wid)→
     window_missing（live null）、(真pid真bundle真wid 错bounds)→bounds_mismatch（live
     填充）、(Dock pid+Finder wid)→owner_mismatch（live 填充）。
  F5 hold worker 结构对齐（input_expired 指纹落地）：官方 InputWorker 构造一律传
     deadline=now+2s（QueueHoldKeyToPid 0x4c118-0x4c124 / HoldKeyGlobalAsync
     0x25bc8-0x25bdc，均 0x77359400ns）；Execute@0x47a90 首查 now>=deadline→
     error="input_expired"（0x47b10）零事件返回；down 半段在 worker 内投递（$_0
     lambda 0x4ca50：信任/bundle 复查→ParseKeyChord→前向修饰 down→终键 down→
     WaitForInputHold→up），down 失败→error="rejected"（Execute 0x47b74）。
     旧自建 down 在队列时投递（捷径）且无 worker 启动期限。本批 down 移入 worker
     （官方同构；late-start 路径无滞留键）+ 2s input_expired 门 + verified 错误
     分类（cancelled/rejected/input_expired）。
  F6 ModifiersForString 令牌化：官方 dragToPid/窗口系 modifiers 经
     ParseModifierFlags@0x4e334=ParseKeyChord('+' 分割+trim+LowerTrim 别名归一)逐
     token ModifierFlag@0x49be0（alt/opt→0x80000、ctrl→0x40000、shift→0x20000、
     command→0x100000；未知名忽略、永不失败）。旧自建 ',/空格' 额外分隔+无 trim
     系捷径，本批对齐（flags 值不变，NP 探针不可区分，[I] 保真项）。

用法：python3 a1-input-batch10.py [generator.py 路径] [--check]
  --check 只校验锚（存在且唯一），不写。
"""
import sys
from pathlib import Path

PATCHES = []


def anchor(name, old, new):
    PATCHES.append((name, old, new))


# ============================================================
# F1+F5(a) HoldKeyToPidWorker 重构：down 移入 worker + input_expired 期限
# ============================================================
anchor(
    "F5a-hold-worker-class",
    """class HoldKeyToPidWorker : public Napi::AsyncWorker {
  // [S] QueueHoldKeyToPid(...)/WaitForInputHold(double,string) 的异步面；
  // [E] promise 在 duration 秒后 resolve true，被取消则立即 resolve false（实测 ~3ms）。
 public:
  HoldKeyToPidWorker(Napi::Env env, uint64_t id, bool verified = false)
      : Napi::AsyncWorker(env), id_(id), verified_(verified),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() { return deferred_.Promise(); }
  void Execute() override {
    std::unique_lock<std::mutex> lock(g_inputHoldMutex);
    InputHoldEntry *e = FindInputHoldLocked(id_);
    if (e == nullptr) {
      ok_ = false;
      return;
    }
    const InputHoldEntry copy = *e;
    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。
    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(id_);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(id_);
    lock.unlock();
    ok_ = !cancelled;
    // [S] keyboard-e2e D4：释放=和弦 up 半段（终键 up 全量 acc+倒序修饰 up）——
    // 官方 hold lambda $_1/结束路径（0x51174/0x511dc 同构 ToPid 面）；取消路径
    // 同样释放防滞留（官方侧仅可观测 resolve false）。
    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
  }
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑤）：Verified hold 完成→{ok:true,error:null}，
  // 被取消（cancelPendingInputHolds/cancelInputHoldsForSession 首调，挂起中取消 ~3ms）
  // →{ok:false,error:"cancelled"}；非 Verified 保持 bool（批次3 官方对照）。
  void OnOK() override {
    if (!verified_) {
      deferred_.Resolve(Napi::Boolean::New(Env(), ok_));
      return;
    }
    Napi::Object o = Napi::Object::New(Env());
    o.Set("ok", Napi::Boolean::New(Env(), ok_));
    o.Set("error", ok_ ? (Napi::Value)Env().Null()
                       : (Napi::Value)Napi::String::New(Env(), "cancelled"));
    deferred_.Resolve(o);
  }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  uint64_t id_;
  bool verified_ = false;
  bool ok_ = false;
  Napi::Promise::Deferred deferred_;
};""",
    """class HoldKeyToPidWorker : public Napi::AsyncWorker {
  // [S] QueueHoldKeyToPid(...)/WaitForInputHold(double,string) 的异步面；
  // [E] promise 在 duration 秒后 resolve true，被取消则立即 resolve false（实测 ~3ms）。
  // [S] 批次10 A1（F5）：官方 InputWorker 构造一律传 deadline=now+2s（QueueHoldKeyToPid
  // 0x4c118-0x4c124，0x77359400ns）；Execute@0x47a90 首查 now>=deadline →
  // error="input_expired"（0x47b10-0x47b20）零事件返回；down 半段在 worker 内投递
  // （官方 $_0 lambda 0x4ca50：信任/bundle 复查→ParseKeyChord→前向修饰 down→终键
  // down→WaitForInputHold→up；旧实现队列时投递 down 系捷径）。down 失败→
  // error="rejected"（Execute 0x47b74 $_1 复查 false 分支）。
 public:
  HoldKeyToPidWorker(Napi::Env env, uint64_t id, int32_t pid,
                     std::vector<std::pair<std::string, uint32_t>> modTokens,
                     std::string finalKey, uint32_t windowId,
                     std::chrono::steady_clock::time_point workerDeadline,
                     bool verified = false)
      : Napi::AsyncWorker(env), id_(id), pid_(pid), modTokens_(std::move(modTokens)),
        finalKey_(std::move(finalKey)), windowId_(windowId),
        workerDeadline_(workerDeadline), verified_(verified),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() { return deferred_.Promise(); }
  void Execute() override {
    // [S] InputWorker::Execute 首查：worker 启动已过 now+2s 硬顶 → input_expired，
    // 不投递任何事件（官方 down 也在 worker 内，无滞留键）。
    if (std::chrono::steady_clock::now() >= workerDeadline_) {
      ok_ = false;
      error_ = "input_expired";
      return;
    }
    // [S] down 半段=官方 $_0 lambda（0x4cad0-0x4cfe0 信任门→和弦流）的 worker 内投递。
    if (!PostKeyChordToPidDown(pid_, modTokens_, finalKey_, windowId_)) {
      ok_ = false;
      error_ = "rejected";
      return;
    }
    std::unique_lock<std::mutex> lock(g_inputHoldMutex);
    InputHoldEntry *e = FindInputHoldLocked(id_);
    if (e == nullptr) {
      // 队列关闭/取消先行移除条目 → 官方 Execute cancel 位同义（0x47ae0 "cancelled"）。
      ok_ = false;
      error_ = "cancelled";
      return;
    }
    const InputHoldEntry copy = *e;
    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。
    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(id_);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(id_);
    lock.unlock();
    ok_ = !cancelled;
    if (cancelled) error_ = "cancelled";
    // [S] keyboard-e2e D4：释放=和弦 up 半段（终键 up 全量 acc+倒序修饰 up）——
    // 官方 hold lambda $_1/结束路径（0x51174/0x511dc 同构 ToPid 面）；取消路径
    // 同样释放防滞留（官方侧仅可观测 resolve false）。
    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);
  }
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑤）：Verified hold 完成→{ok:true,error:null}，
  // 被取消（cancelPendingInputHolds/cancelInputHoldsForSession 首调，挂起中取消 ~3ms）
  // →{ok:false,error:"cancelled"}；非 Verified 保持 bool（批次3 官方对照）。
  // [S] 批次10 A1：worker 级错误分类补 rejected（down 失败）与 input_expired
  // （启动超期限）——官方 InputWorker::Execute 全族（0x47b10/0x47b30/0x47b74）。
  void OnOK() override {
    if (!verified_) {
      deferred_.Resolve(Napi::Boolean::New(Env(), ok_));
      return;
    }
    Napi::Object o = Napi::Object::New(Env());
    o.Set("ok", Napi::Boolean::New(Env(), ok_));
    o.Set("error", ok_ ? (Napi::Value)Env().Null()
                       : (Napi::Value)Napi::String::New(Env(), error_.c_str()));
    deferred_.Resolve(o);
  }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  uint64_t id_;
  int32_t pid_;
  std::vector<std::pair<std::string, uint32_t>> modTokens_;
  std::string finalKey_;
  uint32_t windowId_;
  std::chrono::steady_clock::time_point workerDeadline_;
  bool verified_ = false;
  bool ok_ = false;
  std::string error_ = "rejected";
  Napi::Promise::Deferred deferred_;
};""",
)

# ============================================================
# F1+F5(b) QueueHoldKeyToPid：duration 门 >=0 + down 移除 + worker 新签名
# ============================================================
anchor(
    "F1-queue-hold-duration-gate",
    """  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；
  // [E] 关队列→false；chord 非法→false；duration≤0 或 >30（秒，30 含/30.0001 不含，
  // 2026-11-20 fresh 进程对照）→false；单槽占用→false；
  // 有效→keydown 即投递，duration 秒后 resolve true / 取消 resolve false。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (verifiedResolve) {
      if (g_inputQueueClosed) return PromiseRejected(info, "cancelled");
      if (!g_inputHolds.empty()) return PromiseRejected(info, "input_busy");
    }
    if (g_inputQueueClosed || !g_inputHolds.empty()) return PromiseBool(info, false);
  }
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(text, keycode, mods, needShift, &modTokens, &finalKey)) {
    if (verifiedResolve) return PromiseRejected(info, "rejected");
    return PromiseBool(info, false);
  }
  if (!(durationSeconds > 0 && durationSeconds <= 30.0)) return PromiseBool(info, false);
  // [S] keyboard-e2e D4：down=和弦流（前向修饰 down 累进+终键 down；官方 $_0
  // lambda 0x4cad0-0x4cfe0），非单事件 flags 位承载。
  if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId))
    return PromiseBool(info, false);
  InputHoldEntry h{};
  h.id = g_nextInputHoldId++;
  h.pid = pid;
  h.keycode = keycode;
  h.mods = mods;
  h.needShift = needShift;
  h.windowId = windowId;
  h.modTokens = modTokens;
  h.finalKey = finalKey;
  h.deadline = std::chrono::steady_clock::now() +
               std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                   std::chrono::duration<double>(durationSeconds));
  h.cancelled = false;
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed || !g_inputHolds.empty()) {
      PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
      return PromiseBool(info, false);
    }
    g_inputHolds.push_back(h);
  }
  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(info.Env(), h.id, verifiedResolve);
  w->Queue();
  return w->Promise();""",
    """  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；
  // [E] 关队列→false；chord 非法→false；单槽占用→false；
  // [S] 批次10 A1（F1/P19 裁决）：官方时长门=位级"有限且非负"（0x4bc94-0x4bcc4：
  // NaN/±Inf/负数拒，+0/-0 过）+ fcmp 30.0 上限（0x4bcd0 b.gt 拒）→ [0,30] 闭区间。
  // duration==0 过门入队：worker 内 down→WaitForInputHold(0)（deadline 已过立即
  // 出循环，未取消返回 1，0x4d658-0x4d6d4）→up→resolve TRUE。[E] 官方
  // holdKeyToPid(NP,"a",0)→true、(NP,"a",-5)→false（2026-11-21 双源会师：批次9
  // K10 Verified 面 dur0 真投递 + 本批反汇编+NP 探针）。
  // [S] 批次10 A1（F5）：down 半段移入 worker（官方 $_0 lambda 同构）；队列级
  // 单槽门保留（官方 Execute try_lock 串行化的可观测等价面）。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (verifiedResolve) {
      if (g_inputQueueClosed) return PromiseRejected(info, "cancelled");
      if (!g_inputHolds.empty()) return PromiseRejected(info, "input_busy");
    }
    if (g_inputQueueClosed || !g_inputHolds.empty()) return PromiseBool(info, false);
  }
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(text, keycode, mods, needShift, &modTokens, &finalKey)) {
    if (verifiedResolve) return PromiseRejected(info, "rejected");
    return PromiseBool(info, false);
  }
  if (!(durationSeconds >= 0 && durationSeconds <= 30.0)) return PromiseBool(info, false);
  InputHoldEntry h{};
  h.id = g_nextInputHoldId++;
  h.pid = pid;
  h.keycode = keycode;
  h.mods = mods;
  h.needShift = needShift;
  h.windowId = windowId;
  h.modTokens = modTokens;
  h.finalKey = finalKey;
  h.deadline = std::chrono::steady_clock::now() +
               std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                   std::chrono::duration<double>(durationSeconds));
  h.cancelled = false;
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed || !g_inputHolds.empty()) return PromiseBool(info, false);
    g_inputHolds.push_back(h);
  }
  // [S] InputWorker deadline=now+2s（0x4c118-0x4c124，0x77359400ns）。
  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(
      info.Env(), h.id, pid, modTokens, finalKey, windowId,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),
      verifiedResolve);
  w->Queue();
  return w->Promise();""",
)

# ============================================================
# F1(c) Mac_holdKeyToPid 注释勘误（duration≤0→false 旧结论）
# ============================================================
anchor(
    "F1c-hold-comment",
    """  // [E] duration 单位=秒（2→2.12s resolve true；0.2→0.32s）；≤0→立即 false；
  // 非法 chord→立即 false；单槽；cancelPendingInputHolds 关队列后→false。
  return QueueHoldKeyToPid(info, info[0].As<Napi::Number>().Int32Value(),""",
    """  // [E] duration 单位=秒（2→2.12s resolve true；0.2→0.32s）；<0/NaN/>30→立即
  // false；==0→入队后立即 down+up resolve true（批次10 A1 F1/P19：官方 [0,30] 闭
  // 区间+WaitForInputHold(0) 返 1；旧注释"≤0→false"系 2026-11-20 单源误记，勘误）；
  // 非法 chord→立即 false；单槽；cancelPendingInputHolds 关队列后→false。
  return QueueHoldKeyToPid(info, info[0].As<Napi::Number>().Int32Value(),""",
)

# ============================================================
# F1(d) Mac_holdKeyToPidVerified 注释勘误（"与非 Verified 不同路径"旧结论）
# ============================================================
anchor(
    "F1d-hold-verified-comment",
    """//（chord 非法，批②）→ hold worker（批⑤：完成 {ok:true,error:null}/取消
  // {ok:false,error:"cancelled"}）。duration==0（批④）：过全部门后立即投递
  // keydown+keyup 并 resolve {ok:true,error:null}（受控窗 state.log 单字符落地实证），
  // 与非 Verified holdKeyToPid 的 duration≤0→false 不同路径。""",
    """//（chord 非法，批②）→ hold worker（批⑤：完成 {ok:true,error:null}/取消
  // {ok:false,error:"cancelled"}）。duration==0（批④）：过全部门后立即投递
  // keydown+keyup 并 resolve {ok:true,error:null}（受控窗 state.log 单字符落地实证）。
  // 批次10 A1 勘误：非 Verified holdKeyToPid 的 duration==0 同为过门即投递
  // （官方 [0,30] 闭区间，旧"duration≤0→false 不同路径"结论仅 <0 半段成立）。""",
)

# ============================================================
# F2 dragToPid 按钮门（pid/坐标层2 之后、投递之前）
# ============================================================
anchor(
    "F2-dragtopid-button-gate",
    """  // [E] NP → true（构造成功即 true，不因死 pid 失败）。
  // [S] 2026-11-21 批次 7：官方 dragToPid（0x1f41c-0x1f898+）编舞逐指令复刻——""",
    """  // [S] 批次10 A1（F2）：官方 DragToPid@0x1f404 ResolveMouseButton 失败 → 0x1faec
  // TypeError（逐字）："dragToPid: button must be 'left', 'right', or 'middle'"，
  // 门序=p pid/坐标层2 之后（[E] (0,1,2,3,4,"zzz")→pid 错先抛、(NP,…,"zzz")→本错）。
  // 旧自建无按钮门（未知名静默映射 middle 继续投递）。
  if (!IsValidButton(info[5].As<Napi::String>().Utf8Value())) {
    Napi::TypeError::New(env,
        "dragToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] NP → true（构造成功即 true，不因死 pid 失败）。
  // [S] 2026-11-21 批次 7：官方 dragToPid（0x1f41c-0x1f898+）编舞逐指令复刻——""",
)

# ============================================================
# F3(a) begin 核心重构：ParseWindowTargetShape + 官方门序 + 失败形状携带目标字段
# ============================================================
anchor(
    "F3a-begin-core",
    """static Napi::Object BeginBackgroundWindowInputDetailedCore(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  const bool argsOk =
      info.Length() >= 3 && IsArgNumber(info, 0) && IsArgString(info, 1) && IsArgNumber(info, 2);
  const int32_t pid = argsOk ? info[0].As<Napi::Number>().Int32Value() : 0;
  const int32_t windowId = argsOk ? info[2].As<Napi::Number>().Int32Value() : 0;
  const std::string bundle = argsOk ? info[1].As<Napi::String>().Utf8Value() : "";
  const Napi::Array noMissing = Napi::Array::New(env, 0);
  if (!argsOk || !WindowTargetOk(pid, bundle, windowId))
    return BeginDetailedFail(env, "invalid_target", noMissing);  // [E] 一切非法目标
  // [S] micro-stray S10：官方 BeginFocusLockedDetailed@0x5a330 信任门=裸
  // AXIsProcessTrusted()（无 options 变体，U 符号 _AXIsProcessTrusted 补；
  // 与 WithOptions(nullptr) 同为无提示只读查询——行为面等价 [E] v2 矩阵
  // beginBackgroundWindowInputDetailed 全形态双侧一致保持）。
  if (!AXIsProcessTrusted())
    return BeginDetailedFail(env, "accessibility_untrusted", noMissing);  // [S] reason
  BackgroundInputSyms &syms = BgInputSyms();
  if (!syms.missing.empty())
    return BeginDetailedFail(env, "skylight_unavailable",
                             MissingSymsArray(env, syms.missing));  // [S] missing_symbols 上报
  ProcessSerialNumber psn = {0, 0};
  if (syms.getProcessForPID == nullptr || syms.getProcessForPID(pid, &psn) != noErr)
    return BeginDetailedFail(env, "get_process_failed", noMissing);  // [S]
  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  if (front == nil) return BeginDetailedFail(env, "focus_record_failed", noMissing);  // [S]
  // [S] BeginFocusLockedDetailed@0x5a7c8-0x5a7d8：origFront=FrontmostPid()（nil→0），
  // origCursor=CursorPoint()；前台失配位 0x5a874-0x5a884（origFront != pid）。
  const int32_t origFront = FocusFrontmostPid();
  CGPoint cur = CurrentCGPoint();
  const bool frontmostMismatch = origFront != pid;
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active)
      return BeginDetailedFail(env, "session_busy", noMissing);  // [S] 会话单例
  }
  double lb[4] = {0, 0, 0, 0};
  int32_t ownerPid = 0;
  bool onScreen = false;
  std::vector<int32_t> onScreenIds;
  if (!CgWindowLiveInfo(windowId, &ownerPid, &onScreen, lb, &onScreenIds))
    return BeginDetailedFail(env, "window_missing", noMissing);  // [S]""",
    """// [S] 批次10 A1（F3）：官方 ParseWindowTarget@0x5373c——纯形参校验（无 live 查询）：
// 元数≥4（0x53754 cmp #0x4）、arg0 number（int32 pid，pid≥1 0x53bc8）、arg1 非空
// string（0x53bd0-0x53bf8）、arg2 number 正整数（0x53bfc-0x53c24：非 NaN/Inf、
// >0、≤0x41efffffffffe000≈INT32_MAX、frintz 整数）、arg3=ParseBounds@0x55200
// （4 元数组逐元 number+有限，w>0、h>0 严格 0x555dc-0x555e8）。失败→invalid_target
// 零字段形状（BeginOutcomeToJs 无 target 时 pid=0/window_id=0/expected_bounds=null）。
static bool ParseWindowTargetShape(const Napi::CallbackInfo &info, int32_t &pid,
                                   std::string &bundle, uint32_t &windowId,
                                   double bounds[4]) {
  if (info.Length() < 4) return false;
  if (!IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgNumber(info, 2)) return false;
  pid = info[0].As<Napi::Number>().Int32Value();
  bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid < 1 || bundle.empty()) return false;
  const double wid = info[2].As<Napi::Number>().DoubleValue();
  if (!(wid > 0.0) || wid > 2147483647.0 || wid != std::floor(wid)) return false;
  windowId = (uint32_t)wid;
  if (!info[3].IsArray() || info[3].As<Napi::Array>().Length() != 4) return false;
  for (int i = 0; i < 4; i++) {
    Napi::Value v = info[3].As<Napi::Array>()[(uint32_t)i];
    if (!v.IsNumber()) return false;
    bounds[i] = v.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(bounds[i])) return false;
  }
  if (!(bounds[2] > 0.0) || !(bounds[3] > 0.0)) return false;
  return true;
}
static Napi::Object BeginBackgroundWindowInputDetailedCore(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 批次10 A1（F4）：官方 worker 面=BeginFocusLockedDetailed 字面量序
  //（0x5a328 session_busy → 0x5a438 bundle_mismatch → 0x5a448
  // accessibility_untrusted → 0x5a454 skylight_unavailable → 0x5a520/30
  // window_missing → owner/onScreen/bounds（0x5a5f8 owner_mismatch / 0x5a5dc
  // window_offscreen / 0x5a6ec-0x5a744 bounds_mismatch 四分量 ±1.0）→ 0x5a804
  // get_process_failed → 0x5a8c8 focus_record_failed）。形参后失败形状携带
  // pid/window_id/expected_bounds；window 命中后 live_owner_pid/live_on_screen/
  // live_bounds 填充（live_on_screen_list 失败面恒 null）。[E] 四形状点：NP→
  // bundle_mismatch、真 bundle+假 wid→window_missing（live null）、真 wid 错
  // bounds→bounds_mismatch（live 填充）、他 pid 真 wid→owner_mismatch（live 填充）。
  int32_t pid = 0;
  std::string bundle;
  uint32_t windowId = 0;
  double bounds[4] = {0, 0, 0, 0};
  const bool shape = ParseWindowTargetShape(info, pid, bundle, windowId, bounds);
  const Napi::Array noMissing = Napi::Array::New(env, 0);
  if (!shape) return BeginDetailedFail(env, "invalid_target", noMissing);  // [E] 形参门
  Napi::Array expB = BoundsArray(env, bounds);
  const Napi::Value nul = env.Null();
  auto FailT = [&](const char *reason, Napi::Value liveOwner, Napi::Value liveOnScreen,
                   Napi::Value liveBounds, Napi::Array miss) {
    return BeginDetailedShape(env, false, reason, env.Null(), -1, pid, (int32_t)windowId,
                              expB, liveOwner, liveOnScreen, env.Null(), liveBounds, miss);
  };
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active)
      return FailT("session_busy", nul, nul, nul, noMissing);  // [S] 会话单例（序首）
  }
  if (!BundleMatches(pid, bundle))
    return FailT("bundle_mismatch", nul, nul, nul, noMissing);  // [E] NP/错 bundle
  // [S] micro-stray S10：官方 BeginFocusLockedDetailed@0x5a330 信任门=裸
  // AXIsProcessTrusted()（无 options 变体，U 符号 _AXIsProcessTrusted 补；
  // 与 WithOptions(nullptr) 同为无提示只读查询——行为面等价 [E] v2 矩阵
  // beginBackgroundWindowInputDetailed 全形态双侧一致保持）。
  if (!AXIsProcessTrusted())
    return FailT("accessibility_untrusted", nul, nul, nul, noMissing);  // [S] reason
  BackgroundInputSyms &syms = BgInputSyms();
  if (!syms.missing.empty())
    return FailT("skylight_unavailable", nul, nul, nul,
                 MissingSymsArray(env, syms.missing));  // [S] missing_symbols 上报
  double lb[4] = {0, 0, 0, 0};
  int32_t ownerPid = 0;
  bool onScreen = false;
  std::vector<int32_t> onScreenIds;
  if (!CgWindowLiveInfo((int32_t)windowId, &ownerPid, &onScreen, lb, &onScreenIds))
    return FailT("window_missing", nul, nul, nul, noMissing);  // [E] 假 window
  Napi::Number liveOwner = Napi::Number::New(env, ownerPid);
  Napi::Boolean liveOn = Napi::Boolean::New(env, onScreen);
  Napi::Array liveB = BoundsArray(env, lb);
  if (ownerPid != pid)
    return FailT("owner_mismatch", liveOwner, liveOn, liveB, noMissing);  // [E]
  if (!onScreen)
    return FailT("window_offscreen", liveOwner, liveOn, liveB, noMissing);  // [S] 0x5a6d8
  // [S] 0x5a6ec-0x5a744：x/y/w/h 四分量 fabd/fabs，容差 1.0（fmov d0,#1.0）。
  if (std::fabs(bounds[0] - lb[0]) > 1.0 || std::fabs(bounds[1] - lb[1]) > 1.0 ||
      std::fabs(bounds[2] - lb[2]) > 1.0 || std::fabs(bounds[3] - lb[3]) > 1.0)
    return FailT("bounds_mismatch", liveOwner, liveOn, liveB, noMissing);  // [E]
  ProcessSerialNumber psn = {0, 0};
  if (syms.getProcessForPID == nullptr || syms.getProcessForPID(pid, &psn) != noErr)
    return FailT("get_process_failed", liveOwner, liveOn, liveB, noMissing);  // [S]
  // [S] BeginFocusLockedDetailed@0x5a7c8-0x5a7d8：origFront=FrontmostPid()（nil→0），
  // origCursor=CursorPoint()；前台失配位 0x5a874-0x5a884（origFront != pid）。
  const int32_t origFront = FocusFrontmostPid();
  NSRunningApplication *front = [NSWorkspace sharedWorkspace].frontmostApplication;
  if (front == nil)
    return FailT("focus_record_failed", liveOwner, liveOn, liveB, noMissing);  // [S]
  CGPoint cur = CurrentCGPoint();
  const bool frontmostMismatch = origFront != pid;""",
)

# ============================================================
# F3(b) focus_record_failed（PostFocusRecordStatus 非 0）携带目标/live 字段 + native_status
# ============================================================
anchor(
    "F3b-focus-record-status-fail",
    """  if (frontmostMismatch && DroraPostFocusRecordStatus(pending, true) != 0) {
    Napi::Array miss = MissingSymsArray(env, syms.missing);
    return BeginDetailedShape(env, false, "focus_record_failed", env.Null(), -1, 0, 0,
                              env.Null(), env.Null(), env.Null(), env.Null(),
                              env.Null(), miss);
  }""",
    """  int32_t recStatus = 0;
  if (frontmostMismatch) recStatus = (int32_t)DroraPostFocusRecordStatus(pending, true);
  if (recStatus != 0) {
    // [S] 批次10 A1（F4）：官方 0x5a808 str w0,[x19,#0x10]——native_status=记录
    // OSStatus（非 null）；失败形状携带目标与 live 字段（旧零字段形状勘误）。
    Napi::Array miss = MissingSymsArray(env, syms.missing);
    return BeginDetailedShape(env, false, "focus_record_failed",
                              Napi::Number::New(env, (double)recStatus), -1, pid,
                              (int32_t)windowId, expB, liveOwner, liveOn, env.Null(),
                              liveB, miss);
  }""",
)

# ============================================================
# F3(c) begin 三入口：plain=纯桩 false；同步 Detailed=形参门+async_required；
#       DetailedAsync=核心（worker 等价）保留
# ============================================================
anchor(
    "F3c-begin-entries",
    """Napi::Value Mac_beginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(
      info.Env(),
      BeginBackgroundWindowInputDetailedCore(info).Get("ok").As<Napi::Boolean>().Value());
}
Napi::Value Mac_beginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  return BeginBackgroundWindowInputDetailedCore(info);
}
Napi::Value Mac_beginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(BeginBackgroundWindowInputDetailedCore(info));
  return d.Promise();
}""",
    """Napi::Value Mac_beginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  // [S] 批次10 A1（F3）：官方 beginBackgroundWindowInput@0x533f4 =
  // LegacyBackgroundInputRejected 无条件尾跳（零解析零会话零投递，恒 false；
  // [E] 官方 0/3/4 参全 false）。旧实现复用 Detailed 核心会在合法目标上启动真会话
  //（焦点记录+合成激活+鼠标事件）——既分歧又有副作用风险，本批对齐为纯桩。
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_beginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  // [S] 批次10 A1（F3）：官方同步 Detailed@0x533fc = ParseWindowTarget 形参门 →
  // BeginOutcomeToJs(reason = 形参合法 ? "async_required" : "invalid_target")
  //（0x53478-0x53488 csel）——同步面纯桩：形参合法（含 bounds 数组）也只回
  // async_required 失败形状（携带 pid/window_id/expected_bounds），绝不启会话不
  // 投递；真 begin 只在 Async 变体（QueueBackgroundInput(op0)→BackgroundInputWorker）。
  // [E] 官方：det(NP,"x",1,[0,0,100,100])→async_required+目标字段；3 参/零 bounds
  // w/h/对象 bounds/类型错→invalid_target。
  Napi::Env env = info.Env();
  int32_t pid = 0;
  std::string bundle;
  uint32_t windowId = 0;
  double bounds[4] = {0, 0, 0, 0};
  if (!ParseWindowTargetShape(info, pid, bundle, windowId, bounds))
    return BeginDetailedFail(env, "invalid_target", Napi::Array::New(env, 0));
  return BeginDetailedShape(env, false, "async_required", env.Null(), -1, pid,
                            (int32_t)windowId, BoundsArray(env, bounds), env.Null(),
                            env.Null(), env.Null(), env.Null(), Napi::Array::New(env, 0));
}
Napi::Value Mac_beginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [S] 批次10 A1（F3/F4）：官方=QueueBackgroundInput(op0)→BackgroundInputWorker
  //（形参失败→$_0cl 十二键 invalid_target resolve [E]；形参合法→worker 内
  // BeginFocusLockedDetailed 门序）。本仓以同步执行核心等价承载（resolve 值/
  // 形状一致；worker 线程化为批次 10 已登记的形态差）。
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(BeginBackgroundWindowInputDetailedCore(info));
  return d.Promise();
}""",
)

# ============================================================
# F3(d) ok 形状：expected_bounds=请求值（旧以 live lb 近似）+ 去重复声明
# ============================================================
anchor(
    "F3d-begin-ok-shape",
    """  const uint64_t psnBits = ((uint64_t)psn.highLongOfPSN << 32) | psn.lowLongOfPSN;
  Napi::Array expB = BoundsArray(env, lb);
  Napi::Array liveB = BoundsArray(env, lb);
  Napi::Array ids = Napi::Array::New(env, onScreenIds.size());
  for (size_t i = 0; i < onScreenIds.size(); i++)
    ids[(uint32_t)i] = Napi::Number::New(env, onScreenIds[i]);
  // [I] cps_activation_pair=目标 PSN 数值（GetProcessForPID 族证据），CPS 禁用时 -1。
  return BeginDetailedShape(env, true, "ok", Napi::Number::New(env, (double)status),
                            g_cpsActivationDisabled ? -1 : (double)psnBits, pid, windowId,
                            expB, Napi::Number::New(env, ownerPid),
                            Napi::Boolean::New(env, onScreen), ids, liveB, noMissing);""",
    """  const uint64_t psnBits = ((uint64_t)psn.highLongOfPSN << 32) | psn.lowLongOfPSN;
  Napi::Array ids = Napi::Array::New(env, onScreenIds.size());
  for (size_t i = 0; i < onScreenIds.size(); i++)
    ids[(uint32_t)i] = Napi::Number::New(env, onScreenIds[i]);
  // [I] cps_activation_pair=目标 PSN 数值（GetProcessForPID 族证据），CPS 禁用时 -1。
  // [S] 批次10 A1（F4）：expected_bounds=请求值（形参门产物，官方 BeginOutcomeToJs
  // 携带 target.bounds）；旧实现以 live lb 同时近似两字段，勘误。live_on_screen_list
  // 在 ok 面填充在屏 id 表（失败面恒 null，见 FailT）。
  return BeginDetailedShape(env, true, "ok", Napi::Number::New(env, (double)status),
                            g_cpsActivationDisabled ? -1 : (double)psnBits, pid,
                            (int32_t)windowId, expB, liveOwner,
                            liveOn, ids, liveB, noMissing);""",
)

# ============================================================
# F5(c) HoldKeyGlobalAsyncWorker：down 移入 Execute + input_expired 期限
# ============================================================
anchor(
    "F5c-global-hold-worker",
    """  Napi::Promise Promise() { return deferred_.Promise(); }
  void Execute() override {
    std::unique_lock<std::mutex> lock(g_globalHoldMutex);
    const bool cancelled = g_globalHoldCv.wait_until(lock, deadline_, [&] {
      return g_globalHoldCancelled;
    });
    g_globalHoldActive = false;
    g_globalHoldCancelled = false;
    g_globalHoldSession.clear();
    lock.unlock();
    ok_ = !cancelled;
    // up 序列（终键 up 全量 acc + 倒序修饰 up；官方 0x51174/0x511dc 段）
    uint64_t acc = 0;
    for (const auto &mt : modTokens_) acc |= mt.second;
    if (!finalKey_.empty())
      PostKeyEventGlobalByName(finalKey_, false, (CGEventFlags)acc);
    for (auto it = modTokens_.rbegin(); it != modTokens_.rend(); ++it) {
      acc &= ~(uint64_t)it->second;
      PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc);
      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    }
  }
  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), ok_)); }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  std::vector<std::pair<std::string, uint32_t>> modTokens_;
  std::string finalKey_;
  std::string session_;
  std::chrono::steady_clock::time_point deadline_;
  bool ok_ = false;
  Napi::Promise::Deferred deferred_;
};""",
    """  Napi::Promise Promise() { return deferred_.Promise(); }
  void Execute() override {
    // [S] 批次10 A1（F5）：InputWorker::Execute@0x47a90 首查——worker 启动已过
    // now+2s 硬顶（HoldKeyGlobalAsync 0x25bc8-0x25bdc 同 0x77359400ns）→
    // input_expired 零事件返回（down 也在 worker 内，无滞留修饰键）。
    if (std::chrono::steady_clock::now() >= workerDeadline_) {
      ok_ = false;
      std::lock_guard<std::mutex> clear(g_globalHoldMutex);
      g_globalHoldActive = false;
      g_globalHoldCancelled = false;
      g_globalHoldSession.clear();
      return;
    }
    // down 序列移入 worker（官方 lambda 0x51048 段：前向修饰 down acc 累进+终键
    // down；旧实现队列时投递系捷径）。
    uint64_t acc = 0;
    for (const auto &mt : modTokens_) {
      acc |= mt.second;
      if (!PostKeyEventGlobalByName(mt.first, true, (CGEventFlags)acc)) {
        ok_ = false;
        ReleaseModifiers();
        std::lock_guard<std::mutex> clear(g_globalHoldMutex);
        g_globalHoldActive = false;
        g_globalHoldCancelled = false;
        g_globalHoldSession.clear();
        return;
      }
      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    }
    if (!finalKey_.empty() &&
        !PostKeyEventGlobalByName(finalKey_, true, (CGEventFlags)acc)) {
      ok_ = false;
      ReleaseModifiers();
      std::lock_guard<std::mutex> clear(g_globalHoldMutex);
      g_globalHoldActive = false;
      g_globalHoldCancelled = false;
      g_globalHoldSession.clear();
      return;
    }
    std::unique_lock<std::mutex> lock(g_globalHoldMutex);
    const bool cancelled = g_globalHoldCv.wait_until(lock, deadline_, [&] {
      return g_globalHoldCancelled;
    });
    g_globalHoldActive = false;
    g_globalHoldCancelled = false;
    g_globalHoldSession.clear();
    lock.unlock();
    ok_ = !cancelled;
    // up 序列（终键 up 全量 acc + 倒序修饰 up；官方 0x51174/0x511dc 段）
    ReleaseModifiers();
  }
  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), ok_)); }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  void ReleaseModifiers() {
    uint64_t acc = 0;
    for (const auto &mt : modTokens_) acc |= mt.second;
    if (!finalKey_.empty())
      PostKeyEventGlobalByName(finalKey_, false, (CGEventFlags)acc);
    for (auto it = modTokens_.rbegin(); it != modTokens_.rend(); ++it) {
      acc &= ~(uint64_t)it->second;
      PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc);
      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    }
  }
  std::vector<std::pair<std::string, uint32_t>> modTokens_;
  std::string finalKey_;
  std::string session_;
  std::chrono::steady_clock::time_point deadline_;
  std::chrono::steady_clock::time_point workerDeadline_;
  bool ok_ = false;
  Napi::Promise::Deferred deferred_;
};""",
)

# ============================================================
# F5(d) HoldKeyGlobalAsyncWorker ctor：加 workerDeadline
# ============================================================
anchor(
    "F5d-global-hold-ctor",
    """        deadline_(std::chrono::steady_clock::now() +
                  std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                      std::chrono::duration<double>(durationMs / 1000.0))),
        deferred_(Napi::Promise::Deferred::New(env)) {}""",
    """        deadline_(std::chrono::steady_clock::now() +
                  std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                      std::chrono::duration<double>(durationMs / 1000.0))),
        workerDeadline_(std::chrono::steady_clock::now() +
                        std::chrono::nanoseconds(2000000000)),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  // [S] 批次10 A1（F5）：workerDeadline=官方 InputWorker deadline（now+2s）。""",
)

# ============================================================
# F5(e) Mac_holdKeyGlobalAsync：down 半段移交 worker（队列侧只留门+登记）
# ============================================================
anchor(
    "F5e-global-hold-queue",
    """  // down 序列（同步；官方 lambda 0x51048 段：前向修饰 down acc 累进+终键 down）
  uint64_t acc = 0;
  bool ok = true;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobalByName(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }
    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
  }
  if (ok && !finalKey.empty())
    ok = PostKeyEventGlobalByName(finalKey, true, (CGEventFlags)acc);
  if (!ok) {
    // down 失败尽力释放
    for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
      acc &= ~(uint64_t)it->second;
      PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc);
    }
    return PromiseBool(info, false);
  }
  {
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    g_globalHoldActive = true;
    g_globalHoldCancelled = false;
    g_globalHoldSession = session;
  }""",
    """  // [S] 批次10 A1（F5）：down 半段移入 worker（官方 $_0 lambda 0x51048 同构；
  // 队列时投递系旧捷径——late-start input_expired 路径官方零事件，队列侧投递会
  // 造成滞留修饰键）。down 失败分类=worker 内 resolve false（官方 Execute
  // $_1 复查 false→"rejected"，非 Verified 全局面=bool false）。
  {
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    g_globalHoldActive = true;
    g_globalHoldCancelled = false;
    g_globalHoldSession = session;
  }""",
)

# ============================================================
# F6 ModifiersForString：官方 ParseModifierFlags 令牌化对齐
# ============================================================
anchor(
    "F6-modifiers-tokenize",
    """static uint32_t ModifiersForString(const std::string &s) {
  // [I] 修饰键串（drag/click 可选参数）：cmd/command/⌘、ctrl/control、alt/option、shift，
  // '+'、',' 或空格分隔。
  if (s.empty()) return 0;
  uint32_t flags = 0;
  std::string low;
  for (size_t i = 0; i < s.size(); i++) {
    unsigned char c = (unsigned char)s[i];
    low.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  size_t start = 0;
  while (start <= low.size()) {
    size_t sep = low.find_first_of("+, ", start);
    std::string tok = low.substr(
        start, sep == std::string::npos ? std::string::npos : sep - start);
    if (!tok.empty()) {
      if (tok == "cmd" || tok == "command" || tok == "\\xe2\\x8c\\x98") flags |= kCGEventFlagMaskCommand;
      else if (tok == "ctrl" || tok == "control") flags |= kCGEventFlagMaskControl;
      else if (tok == "alt" || tok == "option") flags |= kCGEventFlagMaskAlternate;
      else if (tok == "shift") flags |= kCGEventFlagMaskShift;
    }
    if (sep == std::string::npos) break;
    start = sep + 1;
  }
  return flags;
}""",
    """static uint32_t ModifiersForString(const std::string &s) {
  // [S] 批次10 A1（F6）：官方 dragToPid（0x1f410）/窗口系 modifiers 经
  // ParseModifierFlags@0x4e334 = ParseKeyChord（'+' 分割+token trim+LowerTrim 别名
  // 归一）逐 token ModifierFlag@0x49be0：alt/opt→0x80000、ctrl→0x40000、shift→
  // 0x20000、command→0x100000；未知名忽略、永不失败。旧实现 ',/空格' 额外分隔+
  // 无 trim 系捷径（flags 值面不变，NP 不可区分，保真对齐）。
  if (s.empty()) return 0;
  uint32_t flags = 0;
  std::string low;
  for (size_t i = 0; i < s.size(); i++) {
    unsigned char c = (unsigned char)s[i];
    low.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  size_t start = 0;
  while (start <= low.size()) {
    size_t sep = low.find('+', start);
    std::string tok = low.substr(
        start, sep == std::string::npos ? std::string::npos : sep - start);
    size_t b = tok.find_first_not_of(" \\t");
    size_t e = tok.find_last_not_of(" \\t");
    if (b != std::string::npos) {
      tok = tok.substr(b, e - b + 1);
      // LowerTrim 别名归一（批次6 ⑤：cmd/⌘→command、option→alt、control→ctrl）
      if (tok == "cmd" || tok == "\\xe2\\x8c\\x98") tok = "command";
      else if (tok == "option") tok = "alt";
      else if (tok == "control") tok = "ctrl";
      if (tok == "command") flags |= kCGEventFlagMaskCommand;
      else if (tok == "ctrl") flags |= kCGEventFlagMaskControl;
      else if (tok == "alt" || tok == "opt") flags |= kCGEventFlagMaskAlternate;
      else if (tok == "shift") flags |= kCGEventFlagMaskShift;
    }
    if (sep == std::string::npos) break;
    start = sep + 1;
  }
  return flags;
}""",
)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = [a for a in sys.argv[1:] if a.startswith("--")]
    check_only = "--check" in flags
    path = Path(args[0]) if args else Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"
    src = path.read_text(encoding="utf-8")
    failures = []
    for name, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            failures.append(f"ANCHOR-FAIL: {name} (count={n})")
            continue
        if not check_only:
            src = src.replace(old, new, 1)
    if failures:
        print("\n".join(failures))
        sys.exit(2)
    if check_only:
        print(f"check OK: {len(PATCHES)} anchors all unique in {path}")
        return
    path.write_text(src, encoding="utf-8")
    print(f"applied {len(PATCHES)}/{len(PATCHES)} patches to {path}")


if __name__ == "__main__":
    main()
