#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A6 合成焦点/SkyLight 域补丁（批次 10，2026-11-21 取证）。

对 generate-mac-rebuilt.py 应用合成焦点域值语义对齐（官方 ax_native.node
反汇编逐指令+逐键还原），共 5 点：

  A1  terminateApplicationVerified 终止选择器修正：官方 TerminateApplicationVerified
      @0x12ae4 于 0x12ff4 发送 forceTerminate（选择器字面量 0xa6c83）并以其 BOOL
      为返回值；旧实现 [app terminate]+恒 true。
  A2  frontmost/cursor 读源族补齐：
      * FocusReadFrontmostNS=FrontmostPid@0x5aee4（autoreleasepool+NSWorkspace
        frontmostApplication，nil→0）——BeginFocusLockedDetailed(0x5a7c8)/
        EndFocusLocked(0x5ad1c)/EnforceActiveState(0x5b03c 内联) 三消费点；
        旧实现误用 LiveFrontmostPid（Carbon 主路径，0x288d8，nil→0）。
      * FocusCursorPointCg=CursorPoint@0x5af94（CGEventCreate(NULL)+
        CGEventGetLocation+CFRelease，null→CGPointZero）——begin origCursor
        (0x5a7d0)与 end liveCursor(0x5ad2c-0x5ad50)同源；旧实现 NSEvent 翻转近似。
      * DroraEnforceActiveState 前台读取改 NSWorkspace 版（0x5b03c-0x5b088
        cbz→w19=0，nil→0）。
  A3  WindowTarget/BeginFocusOutcome/EndFocusOutcome/MissingSkyLightSymbols 结构化：
      * DroraParseWindowTarget=ParseWindowTarget@0x5373c：argc≥4；argv0 number
        （pid=Int32Value≥1）；argv1 string 非空；argv2 number 且 0<id≤
        4294967295.9375（0x41EFFFFFFFFE0000，fcmp 链 0x53bec-0x53c24）整值；
        argv3 必须长度==4 的 number 数组（ParseBounds@0x55200：napi_is_array+
        get_array_length==4+get_element×4+typeof==number+abs(bits)≤
        0x7fefffffffffffff 有限门）→ expectedBounds。
      * MissingSkyLightSymbols（5 字节）：{SLEventPostToPid, SLEventSetIntegerValueField,
        CGEventSetWindowLocation, SLPSPostEventRecordTo, GetProcessForPID}——
        BackgroundInputWorker::Execute@0x58cd4-0x58d2c 于 op=0
        BeginFocusLockedDetailed 返回后由 SkyLight()（0xbc1e0 五槽结构）实时
        null 比对填充（strb w8,[x20,#0x20c]+str w9,[x20,#0x208]）；
        sync stub（0x53494 strb wzr/str wzr）与 QueueBackgroundInput reject
        lambda（0x56ef8-0x56f04）恒零——missing_symbols=[]。
      * BeginOutcomeToJs@0x53d50 12 键序：ok/reason/native_status/
        cps_activation_pair/pid/window_id/expected_bounds/live_owner_pid/
        live_on_screen/live_on_screen_list/live_bounds/missing_symbols；
        pid/window_id 由 detailed 门（0x5417c/0x54244 fcsel→0）；expected_bounds
        detailed?BoundsToJs(target+0x28):null（0x54314）；optional→null；
        missing_symbols napi_create_array 起步按序 append（0x5495c-0x54db4：
        get_array_length+String::New+napi_set_element）。
      * EndOutcomeToJs@0x57314 9 键序：ok/reason/native_status/pid/window_id/
        original_frontmost_pid/live_frontmost_pid/original_cursor/live_cursor；
        original_frontmost_pid has 位在 EndFocusLocked 0x5ad54 恒置 1。
  A4  Begin 门序+值语义重写（BeginFocusLockedDetailed@0x5a290 全门序 [S]）：
      input_expired(now≥deadline，预算=2s：QueueBackgroundInput 0x5647c
      0x77359400ns)→session_busy(0x5a314 读 0xbc208)→accessibility_untrusted
      (0x5a330 裸 AXIsProcessTrusted)→skylight_unavailable(0x5a348-0x5a374
      五符号 cmeq.2d/umaxv 或门)→bundle_mismatch(0x5a384-0x5a430
      runningApplicationWithProcessIdentifier+isTerminated+caseInsensitiveCompare)
      →window_missing(CGWindowListCopyWindowInfo(8,wid) null/count!=1，0x5a484)
      →live 三元组填充(owner CFNumber int32 读失败→has=0；onScreen CFBoolean
      型才 has；bounds CGRectMakeWithDictionaryRepresentation→has)→
      owner_mismatch(0x5a5b4 owner!=target.pid)→window_offscreen(onScreen
      value==0 或 onScreen.has==0 且 0x11 在屏列表无窗号——0x5a610-0x5a6e0；
      target+0x48 逃生旗恒 0)→bounds_mismatch(四字段容差 1.0，0x5a6ec-0x5a744)
      →deadline#2(0x5a75c)→快照(FrontmostPid/CursorPoint，0x5a7c8-0x5a7d4)
      →deadline#3(0x5a7d8)→GetProcessForPID dlsym 调用(0x5a7e4-0x5a7f8，
      非 0→get_process_failed+native_status)→deadline#4(0x5a860)→engaged/
      mismatch(0x5a86c-0x5a884)→EnforceActiveState(仅 mismatch 且未禁用 CPS，
      0x5a88c-0x5a8a4；返回值入 cps_activation_pair=0x5a8a4 str w0,[x19])
      →PostFocusRecordStatus(true)(mismatch，0x5a8b4-0x5a8bc；非 0→
      focus_record_failed+native_status)→deadline#5(0x5a8f8 过期→
      PostFocusRecord 相位 2 补偿+input_expired，0x5a988)→commit(stlrb，
      0x5a904-0x5a95c)→mismatch sleep 40ms(0x2625a00)→ok=1(reason 保持 null)。
      旧实现失真修正：begin 不投递任何鼠标事件（删除发明的
      PostBackgroundMouseEvent mouseMoved）；get_process_failed 移到窗验证后；
      删除发明的 front==nil→focus_record_failed 门；cps_activation_pair 由
      PSN 位串改 EnforceActiveState 返回值；成功 reason 由 "ok" 改 null；
      native_status 成功面恒 null；live_on_screen_list 由 id 数组改 bool。
  A5  入口形态对齐（RegisterBackgroundInput@0x52a04 注册面）：
      * beginBackgroundWindowInput/endBackgroundWindowInput(sync)=
        LegacyBackgroundInputRejected@0x53694 恒 false（0x533f4/0x53510 尾跳；
        旧实现真 begin/end 会话语义——合法目标会真实建会话+投递，安全违规）。
      * beginBackgroundWindowInputDetailed(sync)=0x533fc stub：ParseWindowTarget
        门控，成功→{12 键,ok:false,reason:async_required,pid/window_id/
        expected_bounds=目标值}；失败→{12 键,invalid_target,pid:0}；恒不建会话。
      * beginBackgroundWindowInputDetailedAsync=QueueBackgroundInput(op=0)：
        parse 失败→resolve 12 键 invalid_target（detailed=false，pid:0）；
        成功→worker 语义（A4 门序，detailed=true，missing 实时）。
      * endBackgroundWindowInputAsync=op=1：parse 失败→promise(false)；成功→
        EndFocusLocked(detailed=false)→resolve outcome.ok（action_failed 面）。
      * endBackgroundWindowInputDetailedAsync=op=2：parse 失败→resolve 9 键
        invalid_target；成功→EndFocusLocked(detailed=true)。
      * EndFocusLocked@0x5aa58 值语义：pid/windowId 双维比对（0x5aab0-0x5aad4
      ccmp）不配→session_mismatch 且【不清会话】；配→快照+立即清全局→
      sleep 100ms(0x5f5e100)→mismatch 且未禁 CPS→SLPS 相位 2 unfocus 记录
      （非 0→native_status）→40ms→liveFront=FrontmostPid/liveCursor=
      CGEventGetLocation→判定链（!detailed→action_failed；记录失败→
      unfocus_record_failed；前台变→frontmost_changed；光标容差 0.5→
      cursor_moved；否则 ok=1，reason 保持 null）→mismatch 账本 stlr 提交
      （0x5adcc-0x5ae0c）。

取证：官方 addon otool -tV 反汇编 + nm -p 符号表 + strings 偏移核对。
标注：[S]=反汇编/字节逐字；[E]=官方 addon 实测；[I]=按证据族推断。
锚文本以批次 9 合入后的生成器现状（15,215 行）为准；assert 失败即非零退出
并打印锚名。安全铁律：合法目标的真投递路径（EnforceActiveState 合成事件对/
PostFocusRecord/守卫 AX set）维持「实现不执行」——演练仅垃圾参形态。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
_ARGS = [a for a in sys.argv[1:] if not a.startswith("-")]
TARGET = pathlib.Path(_ARGS[0]) if _ARGS else HERE.parent.parent / "generate-mac-rebuilt.py"


def die(anchor: str) -> None:
    print(f"[a6-focus-batch10] 锚未命中或计数异常: {anchor}", file=sys.stderr)
    sys.exit(1)


def apply(text: str, old: str, new: str, name: str, count: int = 1) -> str:
    n = text.count(old)
    if n != count:
        die(name + f" (count={n}, want={count})")
    print(f"[a6-focus-batch10] 锚 {name}: {n} 处替换")
    return text.replace(old, new, count)


def replace_span(text: str, start_marker: str, end_marker: str, new_block: str, name: str) -> str:
    """以 start_marker 起始、end_marker 结束（含）的整段替换。"""
    i = text.find(start_marker)
    if i < 0:
        die(name + " (start 未命中)")
    j = text.find(end_marker, i)
    if j < 0:
        die(name + " (end 未命中)")
    j += len(end_marker)
    if text.find(start_marker, i + 1) >= 0:
        die(name + " (start 非唯一)")
    print(f"[a6-focus-batch10] 锚 {name}: 段替换 {j - i} 字符")
    return text[:i] + new_block + text[j:]


def main() -> None:
    if "--check" in sys.argv:
        src = TARGET.read_text(encoding="utf-8")
        # 已应用判定：新代码特征在、旧代码特征不在。
        new_marks = ("DroraBeginOutcomeToJs" in src and
                     "BeginBackgroundWindowInputWorkerCore" in src and
                     "DroraParseWindowTarget" in src)
        old_marks = ("BeginDetailedShape" in src or "BeginDetailedFail" in src or
                     "BeginBackgroundWindowInputDetailedCore" in src or
                     "[app terminate];" in src)
        if new_marks and not old_marks:
            print("[a6-focus-batch10] --check: 已应用（新特征在位，旧特征已退役）")
            return
        print(f"[a6-focus-batch10] --check: 未应用或部分应用 "
              f"(new={new_marks}, legacy={old_marks})", file=sys.stderr)
        sys.exit(1)

    src = TARGET.read_text(encoding="utf-8")

    # =====================================================================
    # A1：forceTerminate 选择器修正（TerminateApplicationVerified@0x12ae4）
    # =====================================================================
    src = apply(
        src,
        """  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle)) return Napi::Boolean::New(env, false);
  [app terminate];  // [I] 仅 bundle 匹配才可及
  return Napi::Boolean::New(env, true);""",
        """  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle)) return Napi::Boolean::New(env, false);
  // [S] 批次 10 勘误：官方 0x12ff4 发送 forceTerminate（字面量 0xa6c83）并以
  // 其 BOOL 返回值直上 JS（0x12ff8-0x13000：x1←w0 → Napi::Boolean::New）；
  // 旧 [app terminate]+恒 true 失真（terminate 为礼貌请求，沙盒/后台应用
  // 可拒；forceTerminate 强收）。
  return Napi::Boolean::New(env, [app forceTerminate] != NO);""",
        "A1-forceTerminate")

    # =====================================================================
    # A2：NSWorkspace frontmost / CGEvent cursor 读源族（插入于
    # FocusGuardRestoreFrontmostEq 注释之前）
    # =====================================================================
    src = apply(
        src,
        """    return front == nil ? 0 : front.processIdentifier;
  }
}
// [S] FocusGuardRestoreFrontmost@0x3f334：origPid<1 直返；runningApplications""",
        """    return front == nil ? 0 : front.processIdentifier;
  }
}
// [S] 批次 10 A2：FrontmostPid@0x5aee4（autoreleasepool+NSWorkspace
// frontmostApplication，nil→0）——BeginFocusLockedDetailed(0x5a7c8)/
// EndFocusLocked(0x5ad1c)/EnforceActiveState(0x5b03c 内联同型) 三消费点，
// 与 LiveFrontmostPid(0x288d8，Carbon GetFrontProcess 主路径) 分立。
static int32_t FocusReadFrontmostNS() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;  // [S] 0x5af40 mov w21,#0
  }
}
// [S] 批次 10 A2：CursorPoint@0x5af94——CGEventCreate(NULL)+CGEventGetLocation+
// CFRelease（null→CGPointZero 回落 0xb4008）；begin origCursor(0x5a7d0)与
// end liveCursor(0x5ad2c-0x5ad50)同源（CG 全局坐标，非 NSEvent 翻转近似）。
static CGPoint FocusCursorPointCg() {
  CGEventRef e = CGEventCreate(nullptr);
  if (e == nullptr) return CGPointZero;  // [S] 0x5afe0 回落
  const CGPoint pt = CGEventGetLocation(e);
  CFRelease(e);
  return pt;
}
// [S] FocusGuardRestoreFrontmost@0x3f334：origPid<1 直返；runningApplications""",
        "A2-readers")

    # =====================================================================
    # A3a：EnforceActiveState 前台读取改 NSWorkspace 版
    # =====================================================================
    src = apply(
        src,
        """  static std::mutex ledgerMutex;
  static std::unordered_map<int32_t, FocusLedger> ledgers;
  const int32_t front = FocusFrontmostPid();""",
        """  static std::mutex ledgerMutex;
  static std::unordered_map<int32_t, FocusLedger> ledgers;
  // [S] 批次 10 A3：EnforceActiveState@0x5b03c-0x5b088 内联 NSWorkspace 版
  //（nil→0，0x5b088 mov w19,#0），非 Carbon 腿 LiveFrontmostPid。
  const int32_t front = FocusReadFrontmostNS();""",
        "A3a-enforce-front")

    # =====================================================================
    # A4+A5+A3b：后台输入族整段重写（MissingSymsArray 起 →
    # Mac_endBackgroundWindowInputDetailedAsync 止）
    # =====================================================================
    NEW_BLOCK = r'''// —— A6 批次 10（2026-11-21）：合成焦点域值语义对齐（结构化+逐键序列化）——
// [S] WindowTarget=ParseWindowTarget@0x5373c 产物：pid int32@+0x00、bundle
// std::string@+0x08、windowId uint32@+0x20、expectedBounds CGRect@+0x28（argv[3]
// 解析，必填——argc≥4）；+0x48 逃生旗恒 0（BeginDetailed 0x53438 / worker ctor
// 0x56528 均 strb wzr，无写入点）。
struct DroraWindowTarget {
  int32_t pid = 0;
  std::string bundle;
  uint32_t windowId = 0;
  CGRect expectedBounds = {};
};
// [S] ParseBounds@0x55200：值必须 napi_is_array 且长度==4，逐元 typeof==number
// 且有限（abs(bits)≤0x7fefffffffffffff，NaN/Inf 拒）；undefined/非数组→false。
static bool DroraParseBoundsArray(const Napi::Value &v, CGRect *out) {
  if (!v.IsArray()) return false;
  Napi::Array a = v.As<Napi::Array>();
  if (a.Length() != 4) return false;
  double q[4];
  for (uint32_t i = 0; i < 4; i++) {
    Napi::Value e = a[i];
    if (!e.IsNumber()) return false;
    q[i] = e.As<Napi::Number>().DoubleValue();
    if (q[i] != q[i] || q[i] > 1.7976931348623157e308 ||
        q[i] < -1.7976931348623157e308)
      return false;
  }
  *out = CGRectMake((CGFloat)q[0], (CGFloat)q[1], (CGFloat)q[2], (CGFloat)q[3]);
  return true;
}
// [S] ParseWindowTarget@0x5373c 逐门：argc≥4；argv0 typeof number（pid=
// Int32Value，<1 拒 0x53bc8）；argv1 typeof string 且非空（0x53bd0-0x53bf8
// SSO/long 尺寸门）；argv2 typeof number 且非 NaN/Inf、(0, 4294967295.9375]
// （0x41EFFFFFFFFE0000，0x53c00-0x53c18）、整值（frintz 比对 0x53c1c）→
// uint32；argv3 ParseBounds。官方实参序（x1=target 指针，无基索引）。
static bool DroraParseWindowTarget(const Napi::CallbackInfo &info,
                                   DroraWindowTarget *t) {
  if (info.Length() < 4) return false;
  if (!info[0].IsNumber() || !info[1].IsString() || !info[2].IsNumber())
    return false;
  t->pid = info[0].As<Napi::Number>().Int32Value();
  if (t->pid < 1) return false;
  t->bundle = info[1].As<Napi::String>().Utf8Value();
  if (t->bundle.empty()) return false;
  const double wid = info[2].As<Napi::Number>().DoubleValue();
  if (wid != wid || wid <= 0.0 || wid > 4294967295.9375 || std::floor(wid) != wid)
    return false;
  t->windowId = (uint32_t)wid;
  return DroraParseBoundsArray(info[3], &t->expectedBounds);
}
// [S] BeginFocusOutcome（0x5a2dc-0x5a304 初始化序列逐字段）：cps_activation_pair
// int32@+0x00（初值 -1；EnforceActiveState 返回值回填 0x5a8a4 str w0,[x19]）、
// ok 字节@+0x04、reason char*@+0x08（成功保持 null）、native_status
// {int32@+0x10, has@+0x14}、live_owner_pid {int32@+0x18, has@+0x1c}、
// live_on_screen {value@+0x1d, has@+0x1e}、live_on_screen_list {value@+0x20,
// has@+0x1f}、live_bounds {CGRect@+0x28, has@+0x48}。
struct DroraBeginOutcome {
  int32_t cpsActivationPair = -1;
  bool ok = false;
  const char *reason = nullptr;
  bool hasNativeStatus = false;
  int32_t nativeStatus = 0;
  bool hasLiveOwnerPid = false;
  int32_t liveOwnerPid = 0;
  bool liveOnScreen = false;
  bool hasLiveOnScreen = false;
  bool liveOnScreenList = false;
  bool hasLiveOnScreenList = false;
  CGRect liveBounds = {};
  bool hasLiveBounds = false;
};
// [S] EndFocusOutcome（EndFocusLocked@0x5aa88-0x5aabc 初始化+0x5ac28-0x5ad58
// 回写）：ok 字节@+0x00、reason char*@+0x08、native_status {int32@+0x10,
// has@+0x14}、original_frontmost_pid {int32@+0x18, has@+0x15——0x5ad54 恒置 1}、
// live_frontmost_pid int32@+0x1c（无 optional）、original_cursor CGPoint@+0x20、
// live_cursor CGPoint@+0x30。
struct DroraEndOutcome {
  bool ok = false;
  const char *reason = nullptr;
  bool hasNativeStatus = false;
  int32_t nativeStatus = 0;
  int32_t originalFrontmostPid = 0;
  bool hasOriginalFrontmostPid = false;
  int32_t liveFrontmostPid = 0;
  CGPoint originalCursor = {};
  CGPoint liveCursor = {};
};
// [S] MissingSkyLightSymbols（BeginOutcomeToJs 第 4 参，5 字节）：
// +0x00 SLEventPostToPid / +0x01 SLEventSetIntegerValueField / +0x02
// CGEventSetWindowLocation / +0x03 SLPSPostEventRecordTo / +0x04 GetProcessForPID。
struct DroraMissingSkyLight {
  bool slEventPostToPid = false;
  bool slEventSetIntegerValueField = false;
  bool cgEventSetWindowLocation = false;
  bool slpsPostEventRecordTo = false;
  bool getProcessForPID = false;
};
// [S] BackgroundInputWorker::Execute@0x58cd4-0x58d2c：op=0 在
// BeginFocusLockedDetailed 返回后由 SkyLight()（0xbc1e0 五槽 dlsym 结构）实时
// null 比对填充 worker+0x208 五字节（str w9,[x20,#0x208]+strb,[x20,#0x20c]）。
static DroraMissingSkyLight DroraMissingSkyLightLive() {
  BackgroundInputSyms &s = BgInputSyms();
  DroraMissingSkyLight m;
  m.slEventPostToPid = s.slEventPostToPid == nullptr;
  m.slEventSetIntegerValueField = s.slEventSetIntegerField == nullptr;
  m.cgEventSetWindowLocation = s.cgEventSetWindowLocation == nullptr;
  m.slpsPostEventRecordTo = s.slpsPostEventRecordTo == nullptr;
  m.getProcessForPID = s.getProcessForPID == nullptr;
  return m;
}
static bool DroraMissingAny(const DroraMissingSkyLight &m) {
  return m.slEventPostToPid || m.slEventSetIntegerValueField ||
         m.cgEventSetWindowLocation || m.slpsPostEventRecordTo || m.getProcessForPID;
}
static Napi::Array MissingSymsArray(Napi::Env env, const DroraMissingSkyLight &m) {
  // [S] BeginOutcomeToJs 0x5495c-0x54db4：napi_create_array 空数组起步，按
  // has 逐个 get_array_length+set_element append（顺序=结构体槽序）。
  Napi::Array a = Napi::Array::New(env);
  auto append = [&](bool has, const char *name) {
    if (!has) return;
    a[a.Length()] = Napi::String::New(env, name);
  };
  append(m.slEventPostToPid, "SLEventPostToPid");
  append(m.slEventSetIntegerValueField, "SLEventSetIntegerValueField");
  append(m.cgEventSetWindowLocation, "CGEventSetWindowLocation");
  append(m.slpsPostEventRecordTo, "SLPSPostEventRecordTo");
  append(m.getProcessForPID, "GetProcessForPID");
  return a;
}
static Napi::Array RectToBoundsArray(Napi::Env env, CGRect r) {
  const double b[4] = {r.origin.x, r.origin.y, r.size.width, r.size.height};
  return BoundsArray(env, b);
}
// [S] BeginOutcomeToJs@0x53d50：12 键序 ok/reason/native_status/
// cps_activation_pair/pid/window_id/expected_bounds/live_owner_pid/
// live_on_screen/live_on_screen_list/live_bounds/missing_symbols；
// pid/window_id detailed 门（0x5417c/0x54244 fcsel 0）；expected_bounds
// detailed?BoundsToJs(target.expectedBounds):null（0x54314——目标是 argv[3]
// 解析值，非 live 界）；optional 字段 has==1 才值否则 null；live_on_screen
// /live_on_screen_list 均 boolean（napi_get_boolean 0x54598/0x546fc）。
static Napi::Object DroraBeginOutcomeToJs(Napi::Env env, const DroraBeginOutcome &oc,
                                          const DroraWindowTarget &t, bool detailed,
                                          const DroraMissingSkyLight &miss) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, oc.ok));
  o.Set("reason", oc.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, oc.reason)
                      : (Napi::Value)env.Null());
  o.Set("native_status",
        oc.hasNativeStatus
            ? (Napi::Value)Napi::Number::New(env, (double)oc.nativeStatus)
            : (Napi::Value)env.Null());
  o.Set("cps_activation_pair", Napi::Number::New(env, (double)oc.cpsActivationPair));
  o.Set("pid", Napi::Number::New(env, detailed ? (double)t.pid : 0.0));
  o.Set("window_id", Napi::Number::New(env, detailed ? (double)t.windowId : 0.0));
  o.Set("expected_bounds",
        detailed ? (Napi::Value)RectToBoundsArray(env, t.expectedBounds)
                 : (Napi::Value)env.Null());
  o.Set("live_owner_pid",
        oc.hasLiveOwnerPid
            ? (Napi::Value)Napi::Number::New(env, (double)oc.liveOwnerPid)
            : (Napi::Value)env.Null());
  o.Set("live_on_screen",
        oc.hasLiveOnScreen ? (Napi::Value)Napi::Boolean::New(env, oc.liveOnScreen)
                           : (Napi::Value)env.Null());
  o.Set("live_on_screen_list",
        oc.hasLiveOnScreenList
            ? (Napi::Value)Napi::Boolean::New(env, oc.liveOnScreenList)
            : (Napi::Value)env.Null());
  o.Set("live_bounds",
        oc.hasLiveBounds ? (Napi::Value)RectToBoundsArray(env, oc.liveBounds)
                         : (Napi::Value)env.Null());
  o.Set("missing_symbols", MissingSymsArray(env, miss));
  return o;
}
// [S] EndOutcomeToJs@0x57314：9 键序 ok/reason/native_status/pid/window_id/
// original_frontmost_pid/live_frontmost_pid/original_cursor/live_cursor；
// 尾四键由 original_frontmost_pid has 位整链门控（0x5780c cmp #1 b.ne→
// 0x57888 null 级联：has≠1 时四键全 null，0x57944/0x57ac8/0x57b28 值路径
// 仅 has==1 可达）；original_cursor/live_cursor=PointToJs（[x,y] 数组，
// 0x57ffc create_array_with_length(2)）。
static Napi::Object DroraEndOutcomeToJs(Napi::Env env, const DroraEndOutcome &oc,
                                        const DroraWindowTarget &t, bool detailed) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, oc.ok));
  o.Set("reason", oc.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, oc.reason)
                      : (Napi::Value)env.Null());
  o.Set("native_status",
        oc.hasNativeStatus
            ? (Napi::Value)Napi::Number::New(env, (double)oc.nativeStatus)
            : (Napi::Value)env.Null());
  o.Set("pid", Napi::Number::New(env, detailed ? (double)t.pid : 0.0));
  o.Set("window_id", Napi::Number::New(env, detailed ? (double)t.windowId : 0.0));
  if (oc.hasOriginalFrontmostPid) {
    o.Set("original_frontmost_pid",
          Napi::Number::New(env, (double)oc.originalFrontmostPid));
    o.Set("live_frontmost_pid", Napi::Number::New(env, (double)oc.liveFrontmostPid));
    Napi::Array oc0 = Napi::Array::New(env, 2);
    oc0[(uint32_t)0] = Napi::Number::New(env, oc.originalCursor.x);
    oc0[(uint32_t)1] = Napi::Number::New(env, oc.originalCursor.y);
    o.Set("original_cursor", oc0);
    Napi::Array lc = Napi::Array::New(env, 2);
    lc[(uint32_t)0] = Napi::Number::New(env, oc.liveCursor.x);
    lc[(uint32_t)1] = Napi::Number::New(env, oc.liveCursor.y);
    o.Set("live_cursor", lc);
  } else {
    o.Set("original_frontmost_pid", env.Null());
    o.Set("live_frontmost_pid", env.Null());
    o.Set("original_cursor", env.Null());
    o.Set("live_cursor", env.Null());
  }
  return o;
}
// [S] bundle 门（0x5a384-0x5a430）：runningApplicationWithProcessIdentifier →
// nil/isTerminated/bundleIdentifier nil 均 bundle_mismatch；
// caseInsensitiveCompare:（非精确比对）。
static bool FocusBundleGateOk(int32_t pid, const std::string &expected) {
  @autoreleasepool {
    NSRunningApplication *app =
        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (app == nil || app.isTerminated) return false;
    NSString *bid = app.bundleIdentifier;
    if (bid == nil) return false;
    NSString *want = [NSString stringWithUTF8String:expected.c_str()];
    if (want == nil) return false;
    return [bid caseInsensitiveCompare:want] == NSOrderedSame;
  }
}
// [S] BeginFocusLockedDetailed@0x5a290 全门序（批次 10 A4；官方跑在
// BackgroundInputWorker 线程，本仓同步近似——线程面差异维持限制登记）。
// 返回前统一以 BeginOutcomeToJs(detailed=true, missing=实时) 序列化。
static Napi::Object BeginBackgroundWindowInputWorkerCore(Napi::Env env,
                                                         const DroraWindowTarget &target) {
  DroraBeginOutcome oc;  // cps=-1/ok=false/reason=null/optional 全空（0x5a2dc）
  const DroraMissingSkyLight miss = DroraMissingSkyLightLive();
  const char *fail = nullptr;
  const auto deadline = std::chrono::steady_clock::now() +
                        std::chrono::nanoseconds(2000000000);  // [S] 0x5647c 2s 预算
  int32_t liveOwnerPid = 0;
  // 门 1（0x5a308）：预算耗尽。
  if (std::chrono::steady_clock::now() >= deadline) fail = "input_expired";
  // 门 2（0x5a314）：会话单例（读全局 engaged 字节）。
  if (fail == nullptr) {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    if (g_bgInputSession.active) fail = "session_busy";
  }
  // 门 3（0x5a330）：裸 AXIsProcessTrusted（micro-stray S10）。
  if (fail == nullptr && !AXIsProcessTrusted()) fail = "accessibility_untrusted";
  // 门 4（0x5a338-0x5a374）：SkyLight 五符号齐备（cmeq.2d/umaxv 或门）。
  if (fail == nullptr && DroraMissingAny(miss)) fail = "skylight_unavailable";
  // 门 5（0x5a384-0x5a430）：bundle 归属。
  if (fail == nullptr && !FocusBundleGateOk(target.pid, target.bundle))
    fail = "bundle_mismatch";
  // 门 6-9（0x5a484-0x5a744）：CGWindowList(8,wid) 单窗 → live 三元组 →
  // owner/onscreen/bounds 判定。
  if (fail == nullptr) {
    CFArrayRef list = CGWindowListCopyWindowInfo(
        kCGWindowListOptionIncludingWindow, target.windowId);  // [S] mov w0,#0x8
    bool countOk = list != nullptr && CFArrayGetCount(list) == 1;
    if (!countOk) {
      fail = "window_missing";  // [S] 0x5a51c/0x5a52c（null/count!=1 同串）
    } else {
      CFDictionaryRef dict =
          (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
      CFNumberRef ownerNum =
          (CFNumberRef)CFDictionaryGetValue(dict, kCGWindowOwnerPID);
      CFTypeRef onScreenVal = CFDictionaryGetValue(dict, kCGWindowIsOnscreen);
      CFDictionaryRef boundsVal =
          (CFDictionaryRef)CFDictionaryGetValue(dict, kCGWindowBounds);
      // [S] 0x5a500-0x5a53c：int32 读成功才 has（strb w8,[x19,#0x1c]）。
      if (ownerNum != nullptr &&
          CFNumberGetValue(ownerNum, kCFNumberSInt32Type, &liveOwnerPid)) {
        oc.hasLiveOwnerPid = true;
        oc.liveOwnerPid = liveOwnerPid;
      }
      // [S] 0x5a540-0x5a588：CFBoolean 型才 has（CFGetTypeID==CFBooleanGetTypeID）。
      if (onScreenVal != nullptr &&
          CFGetTypeID(onScreenVal) == CFBooleanGetTypeID()) {
        oc.hasLiveOnScreen = true;
        oc.liveOnScreen = CFBooleanGetValue((CFBooleanRef)onScreenVal) != false;
      }
      // [S] 0x5a58c-0x5a5a4：字典解析成功才 has（strb w0,[x19,#0x48]）。
      if (boundsVal != nullptr &&
          CGRectMakeWithDictionaryRepresentation(boundsVal, &oc.liveBounds))
        oc.hasLiveBounds = true;
      if (!oc.hasLiveOwnerPid || oc.liveOwnerPid != target.pid) {
        fail = "owner_mismatch";  // [S] 0x5a5b4-0x5a5f8
      } else if (oc.hasLiveOnScreen) {
        if (!oc.liveOnScreen) {
          fail = "window_offscreen";  // [S] 0x5a5d0-0x5a5f0（value==0）
        } else if (!oc.hasLiveBounds) {
          fail = "bounds_mismatch";  // [S] value==1 且字典解析失败
        }
      } else {
        // [S] 0x5a610-0x5a6e0：onScreen 键缺失 → 0x11 在屏列表扫窗号
        //（kCGWindowNumber int32 等值）；live_on_screen_list={has:1,value:found}；
        // !found 且 target+0x48 逃生旗（恒 0）→ window_offscreen。
        oc.hasLiveOnScreenList = true;
        bool found = false;
        CFArrayRef onList = CGWindowListCopyWindowInfo(
            kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
            kCGNullWindowID);  // [S] mov w0,#0x11
        if (onList != nullptr) {
          const CFIndex n = CFArrayGetCount(onList);
          for (CFIndex i = 0; i < n && !found; i++) {
            CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(onList, i);
            CFNumberRef wnum = (CFNumberRef)CFDictionaryGetValue(d, kCGWindowNumber);
            int32_t wid = 0;
            if (wnum != nullptr && CFNumberGetValue(wnum, kCFNumberSInt32Type, &wid) &&
                wid == (int32_t)target.windowId)
              found = true;
          }
          CFRelease(onList);
        }
        oc.liveOnScreenList = found;
        if (!found) fail = "window_offscreen";
        else if (!oc.hasLiveBounds) fail = "bounds_mismatch";
      }
      if (fail == nullptr && oc.hasLiveBounds && fail == nullptr) {
        // [S] 0x5a6ec-0x5a744：live 四字段 vs target.expectedBounds 容差 1.0。
        if (fabs(oc.liveBounds.origin.x - target.expectedBounds.origin.x) > 1.0 ||
            fabs(oc.liveBounds.origin.y - target.expectedBounds.origin.y) > 1.0 ||
            fabs(oc.liveBounds.size.width - target.expectedBounds.size.width) > 1.0 ||
            fabs(oc.liveBounds.size.height - target.expectedBounds.size.height) > 1.0)
          fail = "bounds_mismatch";
      }
    }
    if (list != nullptr) CFRelease(list);
  }
  // 门 10（0x5a75c）：deadline#2。
  if (fail == nullptr && std::chrono::steady_clock::now() >= deadline)
    fail = "input_expired";
  BackgroundInputSessionState pending{};
  if (fail == nullptr) {
    // [S] 0x5a768-0x5a7d4：栈会话构建（bundle 拷贝+psn+origFront/origCursor 快照）。
    pending.pid = target.pid;
    pending.windowId = target.windowId;
    pending.bundle = target.bundle;
    pending.expectedBounds = target.expectedBounds;
    pending.originalFrontmostPid = FocusReadFrontmostNS();  // [S] 0x5a7c8 FrontmostPid
    const CGPoint cur = FocusCursorPointCg();               // [S] 0x5a7d0 CursorPoint
    pending.originalCursor[0] = cur.x;
    pending.originalCursor[1] = cur.y;
    // 门 11（0x5a7d8）：deadline#3。
    if (std::chrono::steady_clock::now() >= deadline) fail = "input_expired";
    if (fail == nullptr) {
      // 门 12（0x5a7e4-0x5a818）：GetProcessForPID（dlsym 版）→ 非 0：
      // get_process_failed + native_status。
      BackgroundInputSyms &syms = BgInputSyms();
      const OSStatus psnSt =
          syms.getProcessForPID != nullptr
              ? syms.getProcessForPID(target.pid, &pending.psn)
              : (OSStatus)-1;
      if (psnSt != 0) {
        fail = "get_process_failed";
        oc.hasNativeStatus = true;
        oc.nativeStatus = (int32_t)psnSt;
      }
    }
  }
  if (fail == nullptr) {
    // 门 13（0x5a860）：deadline#4（此门过期无补偿记录）。
    if (std::chrono::steady_clock::now() >= deadline) {
      fail = "input_expired";
    } else {
      // [S] 0x5a86c-0x5a884：engaged=1 + frontmostMismatch=origFront!=pid。
      pending.frontmostMismatch = pending.originalFrontmostPid != target.pid;
      // [S] 0x5a88c-0x5a8a4：仅前台失配且未禁用 CPS（ldarb 0xbc1a0）→
      // EnforceActiveState，返回值入 cps_activation_pair。
      if (pending.frontmostMismatch && !g_cpsActivationDisabled)
        oc.cpsActivationPair = DroraEnforceActiveState(pending);
      // [S] 0x5a8a8-0x5a818：mismatch → PostFocusRecordStatus(相位 1)；非 0 →
      // focus_record_failed + native_status。
      if (pending.frontmostMismatch) {
        const int recSt = DroraPostFocusRecordStatus(pending, true);
        if (recSt != 0) {
          fail = "focus_record_failed";
          oc.hasNativeStatus = true;
          oc.nativeStatus = recSt;
        } else if (std::chrono::steady_clock::now() >= deadline) {
          // 门 14（0x5a8f8）：deadline#5 过期 → PostFocusRecord 相位 2 补偿。
          DroraPostFocusRecordEnd(pending);
          fail = "input_expired";
        }
      }
    }
  }
  if (fail == nullptr) {
    // [S] 0x5a904-0x5a95c：commit（stlrb engaged）→ mismatch sleep 40ms → ok=1
    //（reason 保持 null；begin 不投递任何输入事件——投递在 mouse op 内）。
    {
      std::lock_guard<std::mutex> lock(g_bgInputMutex);
      g_bgInputSession = pending;
      g_bgInputSession.active = true;
    }
    if (pending.frontmostMismatch)
      std::this_thread::sleep_for(std::chrono::nanoseconds(40000000));  // [S] 0x2625a00
    oc.ok = true;
  } else {
    oc.reason = fail;
  }
  return DroraBeginOutcomeToJs(env, oc, target, true, miss);
}
// [S] EndFocusLocked@0x5aa58 值语义（批次 10 A5；worker 同步近似同上）。
static Napi::Object EndBackgroundWindowInputWorkerCore(Napi::Env env,
                                                       const DroraWindowTarget &target,
                                                       bool detailed) {
  DroraEndOutcome oc;
  BackgroundInputSessionState snap{};
  bool matched = false;
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    // [S] 0x5aab0-0x5aad4：engaged==1 且 pid/windowId 双维比对（ccmp）。
    matched = g_bgInputSession.active && g_bgInputSession.pid == target.pid &&
              g_bgInputSession.windowId == target.windowId;
    if (matched) {
      snap = g_bgInputSession;
      // [S] 0x5abc0-0x5ac20：快照后立即清全局（含 stlrb engaged 清零）。
      g_bgInputSession = BackgroundInputSessionState{};
    }
    // session_mismatch 路径【不清会话】（0x5aae4 直返）。
  }
  if (!matched) {
    oc.reason = "session_mismatch";
    return DroraEndOutcomeToJs(env, oc, target, detailed);
  }
  // [S] 0x5ac34-0x5ac44：unfocus 记录前固定 100ms（0x5f5e100）。
  std::this_thread::sleep_for(std::chrono::nanoseconds(100000000));
  int recStatus = 0;
  bool recordAttempted = false;
  if (snap.frontmostMismatch && !g_cpsActivationDisabled) {
    recordAttempted = true;
    recStatus = DroraPostFocusRecordEnd(snap);  // [S] 相位 2 unfocus 记录
    if (recStatus != 0) {
      oc.hasNativeStatus = true;  // [S] 0x5acfc-0x5ad04
      oc.nativeStatus = recStatus;
    }
    // [S] 0x5ad08-0x5ad18：记录后固定 40ms（成功/失败均在分支内）。
    std::this_thread::sleep_for(std::chrono::nanoseconds(40000000));
  }
  // [S] 0x5ad1c-0x5ad58：liveFront=FrontmostPid（NSWorkspace 版）、liveCursor=
  // CGEventCreate(NULL)+CGEventGetLocation（null→CGPointZero）；origFront has 恒置 1。
  oc.originalFrontmostPid = snap.originalFrontmostPid;
  oc.hasOriginalFrontmostPid = true;
  oc.liveFrontmostPid = FocusReadFrontmostNS();
  oc.liveCursor = FocusCursorPointCg();
  oc.originalCursor = CGPointMake(snap.originalCursor[0], snap.originalCursor[1]);
  // [S] 0x5ad5c-0x5ad98 判定链：!detailed→action_failed；记录失败→
  // unfocus_record_failed；前台变→frontmost_changed；光标容差 0.5→cursor_moved；
  // 否则 ok=1（reason 保持 null）。
  if (!detailed) {
    oc.reason = "action_failed";
  } else if (recordAttempted && recStatus != 0) {
    oc.reason = "unfocus_record_failed";
  } else if (oc.liveFrontmostPid != oc.originalFrontmostPid) {
    oc.reason = "frontmost_changed";
  } else if (fabs(oc.liveCursor.x - snap.originalCursor[0]) > 0.5 ||
             fabs(oc.liveCursor.y - snap.originalCursor[1]) > 0.5) {
    oc.reason = "cursor_moved";
  } else {
    oc.ok = true;
  }
  // [S] 0x5adcc-0x5ae0c：快照 mismatch → 账本 stlr 提交（pid+now_ms）。
  if (snap.frontmostMismatch) {
    g_focusLedgerPid.store(snap.pid, std::memory_order_release);
    g_focusLedgerEndMs.store(
        std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now().time_since_epoch()).count(),
        std::memory_order_release);
  }
  return DroraEndOutcomeToJs(env, oc, target, detailed);
}
Napi::Value Mac_beginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  // [S] 批次 10：官方 0x533f4 尾跳 LegacyBackgroundInputRejected@0x53694
  //（napi_get_boolean(false) 直返）——恒 false，无任何参数解析/会话副作用。
  // 旧实现借 DetailedCore 的 ok 值（合法目标会真实建会话）失真。
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_beginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  // [S] 0x533fc-0x534a8 sync stub：ParseWindowTarget 门控——成功 →
  // {12 键, ok:false, reason:async_required, pid/window_id/expected_bounds=目标值
  //（detailed=parse 结果 0x53444 mov x3,x0）}；失败 → {12 键,
  // reason:invalid_target, pid:0, window_id:0, expected_bounds:null}；
  // MissingSkyLightSymbols 恒零（0x53494 strb wzr/str wzr）；恒不建会话。
  Napi::Env env = info.Env();
  DroraWindowTarget target;
  const bool parsed = DroraParseWindowTarget(info, &target);
  DroraBeginOutcome oc;  // ok=false/cps=-1/optional 空/reason 由 csel 定
  oc.reason = parsed ? "async_required" : "invalid_target";  // [S] 0x53484 csel
  return DroraBeginOutcomeToJs(env, oc, target, parsed, DroraMissingSkyLight{});
}
Napi::Value Mac_beginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53548 = QueueBackgroundInput(op=0)：parse 失败 → reject lambda
  //（0x56e30）resolve 12 键 invalid_target（detailed=false，pid:0，
  // missing 恒零 0x56ef8-0x56f04）；成功 → worker 语义（BeginFocusLockedDetailed
  // 全门序，detailed=1，missing 实时）。预算=2s（0x5647c 0x77359400ns）。
  auto d = Napi::Promise::Deferred::New(info.Env());
  DroraWindowTarget target;
  if (!DroraParseWindowTarget(info, &target)) {
    DroraBeginOutcome oc;
    oc.reason = "invalid_target";
    d.Resolve(DroraBeginOutcomeToJs(info.Env(), oc, target, false,
                                    DroraMissingSkyLight{}));
    return d.Promise();
  }
  d.Resolve(BeginBackgroundWindowInputWorkerCore(info.Env(), target));
  return d.Promise();
}
Napi::Value Mac_endBackgroundWindowInput(const Napi::CallbackInfo &info) {
  // [S] 批次 10：官方 0x53510 尾跳 LegacyBackgroundInputRejected——恒 false。
  // 旧实现 had 会话语义（end 即清）失真。
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_endBackgroundWindowInputAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53550 = QueueBackgroundInput(op=1)：parse 失败 → promise(false)
  //（reject lambda 默认支 0x570dc）；成功 → EndFocusLocked(detailed=false)
  // → OnOK 以 worker+0x170 字节（初值 0，action_failed 面一致）resolve bool。
  auto d = Napi::Promise::Deferred::New(info.Env());
  DroraWindowTarget target;
  if (!DroraParseWindowTarget(info, &target)) {
    d.Resolve(Napi::Boolean::New(info.Env(), false));
    return d.Promise();
  }
  const Napi::Object o = EndBackgroundWindowInputWorkerCore(info.Env(), target, false);
  d.Resolve(o.Get("ok"));
  return d.Promise();
}
Napi::Value Mac_endBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53558 = QueueBackgroundInput(op=2)：parse 失败 → resolve 9 键
  // invalid_target（detailed=false）；成功 → EndFocusLocked(detailed=1)。
  auto d = Napi::Promise::Deferred::New(info.Env());
  DroraWindowTarget target;
  if (!DroraParseWindowTarget(info, &target)) {
    DroraEndOutcome oc;
    oc.reason = "invalid_target";
    d.Resolve(DroraEndOutcomeToJs(info.Env(), oc, target, false));
    return d.Promise();
  }
  d.Resolve(EndBackgroundWindowInputWorkerCore(info.Env(), target, true));
  return d.Promise();
}'''

    src = replace_span(
        src,
        "static Napi::Array MissingSymsArray(Napi::Env env, const std::vector<std::string> &names) {",
        """Napi::Value Mac_endBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(EndBackgroundWindowInputDetailedCore(info));
  return d.Promise();
}""",
        NEW_BLOCK,
        "A4A5-bg-input-block")

    # 段替换后旧块退役自检：旧符号名不应残留。
    for stale in ("BeginDetailedShape", "BeginDetailedFail",
                  "BeginBackgroundWindowInputDetailedCore",
                  "EndBackgroundWindowInputDetailedCore"):
        if stale in src:
            die(f"A4A5 退役自检: 旧符号 {stale} 仍残留")

    TARGET.write_text(src, encoding="utf-8")
    print(f"[a6-focus-batch10] 写回 {TARGET}")


if __name__ == "__main__":
    main()
