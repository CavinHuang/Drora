#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AX 动作与定向注入 E2E 域补丁（批次 ax-actions-e2e，2026-11-21）。

能力域：typeTextToPidVerified / pressKeyToPidVerified / holdKeyToPidVerified
（Verified 三族返回形态+门序+修饰键投递序列）。

用法（整合工程师串行合入）：
  python3 batches/ax-actions-e2e.py [生成器路径]
  缺省路径 = 本脚本同级的 ../generate-mac-rebuilt.py。
每个锚先 assert 旧文本唯一存在再替换；锚缺失/不唯一 → 非零退出并打印锚名。
执行后需重跑 generate-mac-rebuilt.py 并 node-gyp 重建 addon。

锚文本基线：2026-11-21 生成器现状（批次 1-3 已合入）。

证据（全部 2026-11-21 本机受控 E2E，官方 addon
~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node
对照自建 ax_native_mac.node；受控目标=/tmp/axact-e2e/T2.app
（bundle com.drora.axact-e2e2，swift 编译测试窗）+ 裸二进制实例（bundleId nil）；
对照记录详见同目录 ax-actions-e2e.md）：

① Verified 三族成功面=对象 {ok:true,error:null}（非 bool）——批次 3 NP 探针只覆盖
  拒绝面，成功面从未观测。实测 bundled+right bundle：type/press/hold(dur 有效/0)
  → {ok:true,error:null}；自建旧版 resolve true/false。
② 非法 chord 在 Verified 面=rejected（真 bundle+notakeyz/cmd+c+v →
  {ok:false,error:"rejected"}）——批次 3 [I] 推断"与非 Verified 一致 false"就此勘误。
③ 门序（fresh 进程逐点二分）：
  type: text_too_long(>1024) → invalid_target(bundle=="") → cancelled → input_busy → rejected
    （empty+1025→text_too_long；cancel+1025→text_too_long；busy+1025→text_too_long；
     cancel+empty→invalid_target；busy+empty→invalid_target；" "(空白非空)→rejected）
  press: invalid_target → cancelled → input_busy → rejected
    （cancel+empty→invalid_target；busy+empty→invalid_target；cancel+nochord→cancelled）
  hold: invalid_key_chord(duration<0||>30) → invalid_target → cancelled → input_busy →
    rejected（bundle）→ rejected（chord）
    （empty+dur-5→invalid_key_chord；cancel/busy+dur-5→invalid_key_chord；
     dur 30.0001/31→invalid_key_chord；dur==0 不属此列）
  旧自建：cancelled → input_busy → 长度/bundle → rejected（全族门序错位）。
④ hold duration==0：过全部门后立即投递 keydown+keyup 且 resolve {ok:true,error:null}
  （受控窗 state.log 单字符 "m" 落地）；dur<0 或 >30 → invalid_key_chord。
  旧自建：duration≤0 一律 false 不投递（与非 Verified holdKeyToPid 同路径）。
⑤ Verified hold 被取消（cancelPendingInputHolds / cancelInputHoldsForSession 首调）
  → {ok:false,error:"cancelled"}（旧自建 resolve false）。
⑥ 修饰键 token 键码缺失→幽灵插入：官方 shift+a→"A"、option+a→"å"（单字符）；
  自建 shift+a→"AA"、shift+b→"AB"、option+a→"åå"。根因=ParseKeyToken 修饰分支
  不设 keycode（留 0=kVK_ANSI_A），PostKeyChordOfficial 的修饰键 down 事件实际
  携带 'a' 键码+修饰 flags → 目标窗多插一个 (修饰+a) 字符。官方纯修饰 chord 路径
  0x497c4 查 KeycodeForKey 表发键码（表已含 command=55/shift=56/alt=58/ctrl=59）。
⑦ setValue/selectText 严格 ok：官方（2026-11-21 受控窗退化元素 ref 实测）
  setValue→{ok:false,axError:"attribute_unsupported"}、selectText(0,0)→同形；
  自建旧版 AxResultLenient（2026-11-10 "AXGroup 设值/选择→true"）在同等
  attribute_unsupported 下 ok:true。以当日官方为准改严格（AxResultObj）；
  2026-11-10 旧观察与本条冲突（无留档探针，无法复核），登记为解锁后复验项
  （真元素 settable 面是否残留宽容语义）。
⑧ performAction pressFocusDiagnostics 三态：官方 elementFocusedBefore/
  elementSelectedBefore/elementSelectedAfterPress 属性读失败→-1（受控窗退化
  元素实测 -1，frontmostPid=loginwindow 等其余 12 键逐字段一致）；自建旧版
  AxBoolAttr 失败塌缩为 0。加 AxTriBoolAttr（-1 读失败/0 false/1 true）。
"""
import sys


def main() -> int:
    path = sys.argv[1] if len(sys.argv) > 1 else __file__.rsplit("/", 2)[0] + "/generate-mac-rebuilt.py"
    with open(path, encoding="utf-8") as f:
        src = f.read()
    applied = []

    def patch(anchor, old, new):
        nonlocal src
        cnt = src.count(old)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {anchor} (count={cnt})", file=sys.stderr)
            sys.exit(2)
        src = src.replace(old, new, 1)
        applied.append(anchor)

    # ⑥ ParseKeyToken 修饰分支补键码（官方 0x497c4 查表同源值）
    patch(
        "parse-key-token-mod-keycode",
        '''  if (low == "command") { isMod = true; modBit = kCGEventFlagMaskCommand; return true; }
  if (low == "alt") { isMod = true; modBit = kCGEventFlagMaskAlternate; return true; }
  if (low == "ctrl") { isMod = true; modBit = kCGEventFlagMaskControl; return true; }
  if (low == "shift") { isMod = true; modBit = kCGEventFlagMaskShift; return true; }''',
        '''  // [E] 2026-11-21 受控 E2E（ax-actions 批⑥）：官方 shift+a→"A"/option+a→"å"（单字
  // 符）；旧实现修饰 token 不设 keycode（留 0=kVK_ANSI_A），PostKeyChordOfficial 的
  // 修饰键 down 事件实际携带 'a' 键码+修饰 flags → 受控窗幽灵插入（self shift+a→
  // "AA"、shift+b→"AB"、option+a→"åå"）。官方纯修饰 chord 路径 0x497c4 查
  // KeycodeForKey 表发键码——本表已含 command=55/shift=56/alt=58/ctrl=59，此处同源
  // 设置。ParseKeyChord 对修饰 token 不消费 keycode（仅 modBit），返回面不受影响。
  if (low == "command") { isMod = true; modBit = kCGEventFlagMaskCommand; keycode = 55; return true; }
  if (low == "alt") { isMod = true; modBit = kCGEventFlagMaskAlternate; keycode = 58; return true; }
  if (low == "ctrl") { isMod = true; modBit = kCGEventFlagMaskControl; keycode = 59; return true; }
  if (low == "shift") { isMod = true; modBit = kCGEventFlagMaskShift; keycode = 56; return true; }''',
    )

    # ① PromiseVerified 助手（{ok,error:null} 成功对象）——挂在 PromiseRejected 之后
    patch(
        "promise-verified-helper",
        '''static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", Napi::String::New(env, error));
  d.Resolve(o);
  return d.Promise();
}''',
        '''static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", Napi::String::New(env, error));
  d.Resolve(o);
  return d.Promise();
}
// [E] 2026-11-21 受控 E2E（ax-actions 批①）：Verified 三族成功面=对象
// {ok:true,error:null}（真 bundle 真投递实测；批次3 NP 探针只覆盖拒绝面）。
// 投递构造失败（不可观测路径）error 取池字面量 "error" [I]。
static Napi::Value PromiseVerified(const Napi::CallbackInfo &info, bool ok,
                                   const char *err = nullptr) {
  Napi::Env env = info.Env();
  auto d = Napi::Promise::Deferred::New(env);
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, ok));
  o.Set("error", err != nullptr ? (Napi::Value)Napi::String::New(env, err)
                                : (Napi::Value)env.Null());
  d.Resolve(o);
  return d.Promise();
}''',
    )

    # PromiseRejected 前置声明（QueueHoldKeyToPid 在定义点之前使用，ax-actions 批⑤）
    patch(
        "promise-rejected-forward-decl",
        '''static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v);''',
        '''static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v);
// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。
static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);''',
    )

    # ⑤ HoldKeyToPidWorker：verified 模式 resolve 对象（取消→cancelled，完成→ok:null）
    patch(
        "hold-worker-verified",
        '''  HoldKeyToPidWorker(Napi::Env env, uint64_t id)
      : Napi::AsyncWorker(env), id_(id), deferred_(Napi::Promise::Deferred::New(env)) {}''',
        '''  HoldKeyToPidWorker(Napi::Env env, uint64_t id, bool verified = false)
      : Napi::AsyncWorker(env), id_(id), verified_(verified),
        deferred_(Napi::Promise::Deferred::New(env)) {}''',
    )
    patch(
        "hold-worker-onok",
        '''  void OnOK() override { deferred_.Resolve(Napi::Boolean::New(Env(), ok_)); }
  void OnError(const Napi::Error &err) override { deferred_.Reject(err.Value()); }

 private:
  uint64_t id_;
  bool ok_ = false;
  Napi::Promise::Deferred deferred_;
};''',
        '''  // [E] 2026-11-21 受控 E2E（ax-actions 批⑤）：Verified hold 完成→{ok:true,error:null}，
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
};''',
    )

    # QueueHoldKeyToPid：verified 参（早退/入槽竞态的 verified 拒绝形态）
    patch(
        "queue-hold-verified",
        '''static Napi::Value QueueHoldKeyToPid(const Napi::CallbackInfo &info, int32_t pid,
                                     const std::string &text, double durationSeconds,
                                     uint32_t windowId) {
  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；
  // [E] 关队列→false；chord 非法→false；duration≤0 或 >30（秒，30 含/30.0001 不含，
  // 2026-11-20 fresh 进程对照）→false；单槽占用→false；
  // 有效→keydown 即投递，duration 秒后 resolve true / 取消 resolve false。
  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (g_inputQueueClosed || !g_inputHolds.empty()) return PromiseBool(info, false);
  }
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(text, keycode, mods, needShift)) return PromiseBool(info, false);''',
        '''// [E] 2026-11-21 受控 E2E（ax-actions 批④⑤）：verifiedResolve=true 供
// Mac_holdKeyToPidVerified——内部早退/chord 拒绝面改 {ok:false,error:...}
//（chord→rejected、关队列→cancelled、单槽→input_busy；与外层门同字面量）。
static Napi::Value QueueHoldKeyToPid(const Napi::CallbackInfo &info, int32_t pid,
                                     const std::string &text, double durationSeconds,
                                     uint32_t windowId, bool verifiedResolve = false) {
  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；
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
  if (!ParseKeyChord(text, keycode, mods, needShift)) {
    if (verifiedResolve) return PromiseRejected(info, "rejected");
    return PromiseBool(info, false);
  }''',
    )
    patch(
        "queue-hold-worker-verified",
        '''  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(info.Env(), h.id);
  w->Queue();
  return w->Promise();''',
        '''  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(info.Env(), h.id, verifiedResolve);
  w->Queue();
  return w->Promise();''',
    )

    # ③ typeTextToPidVerified：门序重排（text_too_long 最先）+ ① 成功对象
    patch(
        "type-verified-gates",
        '''  // [E] 门序（2026-11-20 孤立进程对照，NP 死 pid）：关队列→"cancelled"；挂起 hold→
  // "input_busy"；超长（>1024 UTF-16 units）→"text_too_long"（[S] 错误码字面量 0xab214，
  // 与 rejected/input_busy/worker_error/input_expired/cancelled 同池；[E]
  // typeTextToPidVerified(NP,"x",a×1025)→{"ok":false,"error":"text_too_long"}）；
  // 长度通过后 bundle 不匹配/NP→"rejected"（(NP,"x",é×600)→"rejected"）。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  std::string text = info[2].As<Napi::String>().Utf8Value();
  if (Utf16LengthOfUtf8(text) > 1024) return PromiseRejected(info, "text_too_long");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, 0);
  return PromiseBool(info, ok);''',
        '''  // [E] 门序（2026-11-21 受控 E2E 全量重排，真 pid 逐点二分；2026-11-20 NP 版勘误）：
  // text_too_long 最先（empty-bundle+1025→text_too_long；cancel 后+1025→text_too_long；
  // busy+1025→text_too_long）→ invalid_target（bundle==""，先于 cancelled：cancel 后
  // empty→invalid_target；busy+empty→invalid_target；" "空白非空→rejected）→
  // cancelled → input_busy → rejected（pid≤0/bundle 不匹配，NP→rejected）→
  // 成功 {ok:true,error:null}（批①：对象非 bool）。
  std::string text = info[2].As<Napi::String>().Utf8Value();
  if (Utf16LengthOfUtf8(text) > 1024) return PromiseRejected(info, "text_too_long");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (bundle.empty()) return PromiseRejected(info, "invalid_target");
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, 0);
  return PromiseVerified(info, ok);''',
    )

    # ③ pressKeyToPidVerified：invalid_target 前置 + ② chord 拒绝=rejected + ① 成功对象
    patch(
        "press-verified-gates",
        '''  // [E] 门序同 typeTextToPidVerified（2026-11-20 孤立进程对照）。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
  std::string finalKey;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift,
                     &modTokens, &finalKey))
    return PromiseBool(info, false);  // [I] bundle 通过后非法 chord 与非 Verified 一致
  // [S] micro-stray S5：与非 Verified 同切官方逐修饰键序列（同 lambda 0x49410）。
  return PromiseBool(info, PostKeyChordOfficial(pid, modTokens, finalKey, 0));''',
        '''  // [E] 门序（2026-11-21 受控 E2E 重排）：invalid_target（bundle==""，先于 cancelled：
  // cancel 后 empty→invalid_target；busy+empty→invalid_target；NP+empty→invalid_target）
  // → cancelled（cancel+nochord→cancelled）→ input_busy → rejected（pid≤0/bundle 不匹配）
  // → 非法 chord 亦 rejected（批②：真 bundle+notakeyz/cmd+c+v→
  // {ok:false,error:"rejected"}；2026-11-20 [I]"一致 false"就此勘误）→
  // 成功 {ok:true,error:null}（批①：对象非 bool）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (bundle.empty()) return PromiseRejected(info, "invalid_target");
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
  std::string finalKey;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift,
                     &modTokens, &finalKey))
    return PromiseRejected(info, "rejected");  // [E] 批②：非法 chord=rejected（非 false）
  // [S] micro-stray S5：与非 Verified 同切官方逐修饰键序列（同 lambda 0x49410）。
  return PromiseVerified(info, PostKeyChordOfficial(pid, modTokens, finalKey, 0));''',
    )

    # ③④⑤ holdKeyToPidVerified：全门链 + dur==0 真投递 + verified worker
    patch(
        "hold-verified-gates",
        '''  // [E] 门序（2026-11-20 孤立进程对照，替换原 invalid_key_chord 桩——NP/错 bundle 实测
  // 均 → "rejected"，非 "invalid_key_chord"）：cancelled→input_busy→rejected。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  return QueueHoldKeyToPid(info, pid, info[2].As<Napi::String>().Utf8Value(),
                           info[3].As<Napi::Number>().DoubleValue(), 0);''',
        '''  // [E] 门序（2026-11-21 受控 E2E 全量重排；2026-11-20 NP 版勘误——invalid_key_chord
  // 字面量在 duration 边界路径真实激活，非桩）：invalid_key_chord（duration<0 或 >30，
  // 最先：empty-bundle+dur-5→invalid_key_chord；cancel 后+dur-5→invalid_key_chord；
  // busy+dur-5→invalid_key_chord；30.0001/31 同；dur==0 不属此列）→ invalid_target
  //（bundle==""）→ cancelled → input_busy → rejected（bundle 不匹配）→ rejected
  //（chord 非法，批②）→ hold worker（批⑤：完成 {ok:true,error:null}/取消
  // {ok:false,error:"cancelled"}）。duration==0（批④）：过全部门后立即投递
  // keydown+keyup 并 resolve {ok:true,error:null}（受控窗 state.log 单字符落地实证），
  // 与非 Verified holdKeyToPid 的 duration≤0→false 不同路径。
  double duration = info[3].As<Napi::Number>().DoubleValue();
  if (!(duration >= 0 && duration <= 30.0)) return PromiseRejected(info, "invalid_key_chord");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (bundle.empty()) return PromiseRejected(info, "invalid_target");
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift))
    return PromiseRejected(info, "rejected");  // [E] 批②：非法 chord=rejected
  if (duration == 0) {
    bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, 0);
    if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, 0);
    return PromiseVerified(info, ok);  // [E] 批④：立即 down+up 真投递
  }
  return QueueHoldKeyToPid(info, pid, info[2].As<Napi::String>().Utf8Value(),
                           duration, 0, /*verifiedResolve=*/true);''',
    )

    # ⑧ AxTriBoolAttr：pressFocusDiagnostics 三态（读失败=-1）
    patch(
        "ax-tri-bool-attr",
        '''static bool AxBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {''',
        '''// [E] 2026-11-21 受控 E2E（ax-actions 批⑧）：官方 pressFocusDiagnostics 的
// elementFocused/elementSelected 系属性读失败→-1（退化元素实测），非 0。
static int AxTriBoolAttr(AXUIElementRef el, CFStringRef attr) {
  CFTypeRef v = nullptr;
  if (!AxCopyAttr(el, attr, &v)) return -1;
  int r = 0;
  if (CFGetTypeID(v) == CFBooleanGetTypeID()) r = CFBooleanGetValue((CFBooleanRef)v) ? 1 : 0;
  else if (CFGetTypeID(v) == CFNumberGetTypeID()) {
    int i = 0; CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, &i); r = i != 0 ? 1 : 0;
  }
  CFRelease(v);
  return r;
}
static bool AxBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {''',
    )
    patch(
        "perform-diag-tristate",
        '''    d.Set("elementFocusedBefore", Napi::Number::New(env, AxBoolAttr(el, kAXFocusedAttribute, false) ? 1 : 0));
    d.Set("elementSelectedBefore", Napi::Number::New(env, AxBoolAttr(el, kAXSelectedAttribute, false) ? 1 : 0));
    d.Set("elementSelectedAfterPress", Napi::Number::New(env, AxBoolAttr(el, kAXSelectedAttribute, false) ? 1 : 0));''',
        '''    // [E] ax-actions 批⑧：三态读（-1=读失败/0=false/1=true），官方退化元素实测 -1。
    d.Set("elementFocusedBefore", Napi::Number::New(env, AxTriBoolAttr(el, kAXFocusedAttribute)));
    d.Set("elementSelectedBefore", Napi::Number::New(env, AxTriBoolAttr(el, kAXSelectedAttribute)));
    d.Set("elementSelectedAfterPress", Napi::Number::New(env, AxTriBoolAttr(el, kAXSelectedAttribute)));''',
    )

    # ⑦ setValue/selectText 严格 ok + Lenient 退役
    patch(
        "select-text-strict",
        '''  CFRange r = CFRangeMake(info[1].As<Napi::Number>().Int64Value(), info[2].As<Napi::Number>().Int64Value());
  AXValueRef v = AXValueCreate(kAXValueTypeCFRange, &r);
  AXError e = v != nullptr ? AXUIElementSetAttributeValue(el, kAXSelectedTextRangeAttribute, v)
                           : kAXErrorIllegalArgument;
  if (v != nullptr) CFRelease(v);
  return AxResultLenient(env, e);''',
        '''  CFRange r = CFRangeMake(info[1].As<Napi::Number>().Int64Value(), info[2].As<Napi::Number>().Int64Value());
  AXValueRef v = AXValueCreate(kAXValueTypeCFRange, &r);
  AXError e = v != nullptr ? AXUIElementSetAttributeValue(el, kAXSelectedTextRangeAttribute, v)
                           : kAXErrorIllegalArgument;
  if (v != nullptr) CFRelease(v);
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑦）：selectText(退化 ref,0,0)→
  // {ok:false,axError:"attribute_unsupported"}——严格 ok，Lenient 退役。
  return AxResultObj(env, e);''',
    )
    patch(
        "set-value-strict",
        '''  std::string val = info[1].As<Napi::String>().Utf8Value();
  CFStringRef v = CFStringCreateWithCString(nullptr, val.c_str(), kCFStringEncodingUTF8);
  AXError e = AXUIElementSetAttributeValue(el, kAXValueAttribute, v);
  CFRelease(v);
  return AxResultLenient(env, e);''',
        '''  std::string val = info[1].As<Napi::String>().Utf8Value();
  CFStringRef v = CFStringCreateWithCString(nullptr, val.c_str(), kCFStringEncodingUTF8);
  AXError e = AXUIElementSetAttributeValue(el, kAXValueAttribute, v);
  CFRelease(v);
  // [E] 2026-11-21 受控 E2E（ax-actions 批⑦）：setValue(退化 ref,"x")→
  // {ok:false,axError:"attribute_unsupported"}——严格 ok（成功面 {ok:true,axError:null}
  // 由 AxResultObj 同构给出）。2026-11-10 "AXGroup 设值→true" 旧观察与本条冲突且无
  // 留档探针，登记解锁后复验项。
  return AxResultObj(env, e);''',
    )
    patch(
        "lenient-retire",
        '''static Napi::Object AxResultLenient(Napi::Env env, AXError e) {
  // [E] 官方宽容语义：成功/不支持/无法完成 → ok:true（AXGroup 设值/选择实测 true）
  bool ok = e == kAXErrorSuccess || e == kAXErrorAttributeUnsupported || e == kAXErrorCannotComplete;
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, ok));
  o.Set("axError", e == kAXErrorSuccess ? (Napi::Value)env.Null() : (Napi::Value)Napi::String::New(env, AxErrName(e)));
  return o;
}''',
        '''// AxResultLenient 已退役（2026-11-21 ax-actions 批⑦）：该模式唯一依据为
// 2026-11-10 "AXGroup 设值/选择 attribute_unsupported→ok:true"（bf872a6c0，无留档
// 探针）；2026-11-21 受控 E2E 官方 setValue/selectText 同错误码实测 ok:false，
// 两调用点已改 AxResultObj。若解锁后真元素复验恢复宽容面，须以新证据重建。''',
    )

    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"OK: {len(applied)} anchors applied -> {path}")
    for a in applied:
        print(f"  - {a}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
