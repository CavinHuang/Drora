// ax_native background_input_macos 语义重建源文件（[duotu19-步2] 自 ax_native_mac.mm 拆出——5i-2 SkyLight/WindowTarget 基础+5i-5 焦点会话状态机+ToWindow/Begin-End 族+BackgroundInputWorker+PublishGhostMove/Click（官方 0x5c884/0x5cc74 归属）+ZCodePostKeyboardEventToWindow/SetCpsActivationDisabled/background_input_ms_since_focus_end_for_pid+RegisterBackgroundInput；
// 本文件由 generate-mac-rebuilt.py 生成——改实现改生成器，勿手编。
#include "ax_native_shared.h"  // [duotu19] 跨 TU 共享面（含公共 include 块）

// [duotu19] TU 私有微型助手（-O3 全内联→零符号发射；与主 TU 同文——纯谓词/
// 纯 env 读，行为面等价，无共享状态；官方各 TU 亦自带局部助手）：
static bool IsArgNumber(const Napi::CallbackInfo &info, size_t i) { return info[i].IsNumber(); }
static bool IsArgString(const Napi::CallbackInfo &info, size_t i) { return info[i].IsString(); }
static bool IsArgBool(const Napi::CallbackInfo &info, size_t i) { return info[i].IsBoolean(); }
static bool AxEnvFlag(const char *name) {
  const char *v = getenv(name);
  if (v == nullptr) return false;
  const char *kTruthies[] = {"1", "true", "auto", "on", "always"};
  for (const char *t : kTruthies) {
    const char *a = v, *b = t;
    while (*a != '\0' && *b != '\0') {
      char ca = *a, cb = *b;
      if (ca >= 'A' && ca <= 'Z') ca = (char)(ca - 'A' + 'a');
      if (cb >= 'A' && cb <= 'Z') cb = (char)(cb - 'A' + 'a');
      if (ca != cb) break;
      a++; b++;
    }
    if (*a == '\0' && *b == '\0') return true;
  }
  return false;
}
static bool PipLiveNativeTestHooksEnabled() {
  const char *v = getenv("ZCODE_CUA_LIVE_NATIVE");
  return v != nullptr && v[0] == '1' && v[1] == '\0';
}

namespace {  // [b21-f1-ns-migrate] bg 域匿名 ns（官方 (anonymous namespace)::
// 形——multitu①53+global-exempt annex 1=54 枚名形迁移；零行为=纯链接形+
// 类型 TU 自持，域内代码零改动）
__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5af58 独立发射在位）
static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {
  Napi::Array a = Napi::Array::New(env, 2);
  a[(uint32_t)0] = Napi::Number::New(env, pt.x);
  a[(uint32_t)1] = Napi::Number::New(env, pt.y);
  return a;
}
__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5aee4 独立发射在位）
static int32_t FrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}
__attribute__((used, noinline))  // [b21-f1] 防内联消隐（官方 0x5af94 独立发射在位；[批次25 bginput25] noinline=官方 Begin 0x5a7d0 bl CursorPoint 外联形，End 0x5ad28 为内联体）
static CGPoint CursorPoint() {
  CGEventRef e = CGEventCreate(nullptr);
  if (e == nullptr) return CGPointZero;
  const CGPoint pt = CGEventGetLocation(e);
  CFRelease(e);
  return pt;
}
__attribute__((used))  // [b21-f1] 防内联消隐（官方 0x5c464 独立发射在位）
static uint64_t ModifierFlags(const std::string &s) {
  uint64_t f = 0;
  if (s.find("cmd") != std::string::npos || s.find("command") != std::string::npos)
    f |= kCGEventFlagMaskCommand;
  if (s.find("shift") != std::string::npos) f |= kCGEventFlagMaskShift;
  if (s.find("opt") != std::string::npos || s.find("alt") != std::string::npos)
    f |= kCGEventFlagMaskAlternate;
  if (s.find("ctrl") != std::string::npos || s.find("control") != std::string::npos)
    f |= kCGEventFlagMaskControl;
  return f;
}

// —— 注入保真收口（2026-11-20 批次，证据链 batches/injection-fidelity.md）——
// [S] 官方 PreparedMousePair{down,up}（nm 符号 __ZN12_GLOBAL__N_117PreparedMousePair7PrepareEP…，
// std::array<PreparedMousePair,4> 于 BackgroundInputWorker::Execute@0x58xxx 使用）。
// Prepare@0x5c790 逐指令还原：释放旧对→清零→CGEventCreateMouseEvent(downType)→
// CGEventCreateMouseEvent(upType)→两事件均活则无条件 CGEventSetFlags（含 flags=0，不判零，
// 0x5c838/0x5c844 无条件 bl）→true；任一失败释放非空者清零→false（0x5c84c-0x5c864）。
struct PreparedMousePair {
  CGEventRef down = nullptr;
  CGEventRef up = nullptr;
  bool Prepare(CGEventSourceRef src, CGEventType downType, CGEventType upType, CGPoint pt,
               CGMouseButton button, uint64_t flags) {
    if (down != nullptr) { CFRelease(down); down = nullptr; }
    if (up != nullptr) { CFRelease(up); up = nullptr; }
    down = CGEventCreateMouseEvent(src, downType, pt, button);
    up = CGEventCreateMouseEvent(src, upType, pt, button);
    if (down != nullptr && up != nullptr) {
      CGEventSetFlags(down, (CGEventFlags)flags);  // [S] 无条件设置（不判 flags==0）
      CGEventSetFlags(up, (CGEventFlags)flags);
      return true;
    }
    if (down != nullptr) { CFRelease(down); down = nullptr; }
    if (up != nullptr) { CFRelease(up); up = nullptr; }
    return false;
  }
  ~PreparedMousePair() {  // [S] 官方 PreparedMousePairD1Ev@0x5ccc0：逐成员判空 CFRelease
    if (down != nullptr) CFRelease(down);
    if (up != nullptr) CFRelease(up);
  }
};

// [duotu19-步2] c2-deep 队列面声明块迁入（BackgroundInputOperation+QueueBackgroundInput）
enum class BackgroundInputOperation : int {
  kBegin = 0,
  kEnd = 1,
  kEndDetailed = 2,
  kClick = 3,
  kMove = 4,
  kScroll = 5,
  kDrag = 6,
  kMouseDownDetailed = 7,
  kMouseUp = 8,
};
static Napi::Value QueueBackgroundInput(const Napi::CallbackInfo &info,
                                        BackgroundInputOperation op);

// [duotu19-步2] 发布链前置（定义在本 TU 尾段——Execute worker 先用）
static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,
                             const std::string &session);
static void PublishGhostClick(bool enabled, CGPoint pt, int32_t kind, uint32_t j,
                              const std::string &session);
// SyntheticFocusSession（dtor@0x52500——56B，仅析构 string 成员；三消费函数
// EnforceActiveState/PostFocusRecord/PostFocusRecordStatus 形参 RKNS_21
// SyntheticFocusSessionE）。旧名 SyntheticFocusSession 为本仓自造异名承载
// （extra.txt 0x5020 dtor + 0x55c9c/0x55d68/0x55db0 族三面），本批双名归一，
// 官方名直接承载。
struct SyntheticFocusSession {
  bool active = false;
  int32_t pid = 0;
  uint32_t windowId = 0;
  std::string bundle;
  int32_t originalFrontmostPid = 0;
  double originalCursor[2] = {0.0, 0.0};
  // —— 5i-2 焦点域增量（SyntheticFocusSession@0x5a290 栈布局逐字段核实）——
  // +0x70 PSN（GetProcessForPID 产物，SLPSPostEventRecordTo 首参）；
  // +0x01 frontmostMismatch（origFront != target.pid）；
  // +0x30 expectedBounds（官方 3 参 JS 面无界 → CGRectZero，Enforce 点击对
  // 以 CGRectIsEmpty 门跳过）。
  ProcessSerialNumber psn = {0, 0};
  bool frontmostMismatch = false;
  CGRect expectedBounds = {};
};
static SyntheticFocusSession g_bgInputSession;  // [S] BackgroundInputWorker 会话面
static std::mutex g_bgInputMutex;
// [S] 焦点结束账本原子对（官方 0xbc1a4/0xbc1a8；EndFocusLocked@0x5ade4/0x5ade8
// stlr 写、background_input_ms_since_focus_end_for_pid@0x52580 ldar 读）：
// (pid, focusEndAtMs) 单槽——C 导出面与本仓 end 路径的跨线程握手点。
static std::atomic<int32_t> g_focusLedgerPid{0};
static std::atomic<int64_t> g_focusLedgerEndMs{0};
// [批次25 bginput25] 会话 engaged 读（QueueBackgroundInput 会话门：op0 与 op3-8，JS 线程调用；
// [批次26 bgsess26] 旧注「op3-5 门」勘正）。
// [S] 官方 0xbc1a1 是「会话 engaged」原子位，不是 op 序列化门：BeginFocusLockedDetailed
// commit 末 release 置 1（0x5a95c stlrb w20,[0xbc1a1]）、EndFocusLocked 命中后
// release 清 0（0x5ac20 stlrb wzr,[0xbc1a1]）、QueueBackgroundInput 入口（op0 与 op3-8）
// acquire 读（0x55b9c .long 0x38bfc108 = ldaprb w8,[x8]，x8=0xbc1a1）。旧注
// 「0x55b94 ldsetab 置位」是对该未解码 .long 的误读——本批 xcrun llvm-objdump 复核：
// 纯读、不置位；官方全二进制对 0xbc1a1 只有这一处读、上列两处写。本仓不另设
// 镜像原子位（同一事实不落两处写入）：同一把 g_bgInputMutex 下读会话 active 位，
// 真值面与官方 0xbc1a1 逐点一致 [I]（Begin commit 同时置 active、End 命中同时清）。
// 旧稿 BgInputSessionMatches(pid, windowId)（「Detailed 投递仅会话命中放行」）随
// op 体重写退役：官方 op3-8 一律自带 Begin/End，不读既有会话是否命中。
static bool BgInputSessionEngaged() {
  std::lock_guard<std::mutex> lock(g_bgInputMutex);
  return g_bgInputSession.active;
}
// [批次25 bginput25] [S] 官方 SkyLight 符号表 = 0xbc1e0 起 5 个函数指针槽（装载
// lambda 0x53590-0x53690 逐指令）：[+0x00] SLEventPostToPid、[+0x08]
// SLEventSetIntegerValueField、[+0x10] CGEventSetWindowLocation、[+0x18]
// SLPSPostEventRecordTo、[+0x20] GetProcessForPID。装载体只有两次 dlopen 与五次
// dlsym：没有 resolved 位、不保存 dlopen 句柄、没有 missing 名单（缺失面由各消费点
// 判空承载）。旧稿的 resolved/slHandle/asHandle/missing(vector) 为本仓自加，且
// missing 只写不读（连带发射官方没有的 BackgroundInputSymsD1Ev 与 atexit 登记）
// ——本批按官方五槽形归一，装载值面不变。
struct BackgroundInputSyms {
  void (*slEventPostToPid)(int32_t, CFTypeRef) = nullptr;
  void (*slEventSetIntegerField)(CFTypeRef, int, int64_t) = nullptr;
  // [S] CGEventSetWindowLocation 官方从 SkyLight 句柄 dlsym（0x5360c），调用形态
  // (e, double x, double y)（0x5cc04 fmov d0,d9/fmov d1,d8 传坐标）。
  void (*cgEventSetWindowLocation)(CGEventRef, double, double) = nullptr;
  // [S] SLPSPostEventRecordTo 签名+布局核实（2026-11-20 焦点域批次收口）：3 调用点
  // （EndFocusLocked@0x5acec/PostFocusRecordStatus@0x5be08/PostFocusRecord@0x5be90）
  // 均为 (&session.psn, &rec248)→OSStatus。rec 全零起步：+0x4=0xf8（248 结构
  // 尺寸自述）、+0x8=0x0d、+0x3c..0x3f=windowId 小端、+0x8a=相位码（1=focus 记录 /
  // 2=unfocus 记录）。消费见 PostFocusRecordStatus/PostFocusRecord。
  int (*slpsPostEventRecordTo)(const void *, const void *) = nullptr;
  OSStatus (*getProcessForPID)(int32_t, ProcessSerialNumber *) = nullptr;
};
// [S] 批次14 输入拆分：官方 SkyLight()@0x5271c（104B）=cxa_guard 静态初始化
// 访问器（内部调 $_0cl 装载 lambda 0x53590——本仓装载体保持内联，lambda 域
// 登记）；函数名对齐（返回类型不入 mangling：__ZN12_GLOBAL__N_18SkyLightEv）。
static BackgroundInputSyms &SkyLight() __attribute__((noinline));
static BackgroundInputSyms &SkyLight() {
  // [S][批次25 bginput25] 装载 lambda 0x53590-0x53690 逐指令：dlopen(SkyLight,9) →
  // dlopen(ApplicationServices,9) → 五槽清零 → SkyLight 句柄非空则四 dlsym 入前
  // 四槽（序：SLEventPostToPid/SLEventSetIntegerValueField/CGEventSetWindowLocation/
  // SLPSPostEventRecordTo，0x535e0-0x53630；句柄为空则前三槽与 +0x18 槽保持零，
  // 0x53660-0x53670）→ ApplicationServices 句柄非空则 dlsym GetProcessForPID 入
  // +0x20 槽（0x53638-0x5364c；为空则 +0x20 槽保持零）。9 = RTLD_LAZY|RTLD_LOCAL。
  // [buhuo-batch15] 官方 0x5271c=cxa_guard 静态初始化访问器，装载体为 λ
  // $_0clEv@0x53590（260B 独立发射）——本仓同构：magic static + noinline λ
  //（单调用点不内联保证）；装载值面逐行保持。
  static const BackgroundInputSyms s = []() __attribute__((noinline))
      -> BackgroundInputSyms {
    BackgroundInputSyms s{};
    void *const slHandle = dlopen(
        "/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",
        RTLD_LAZY | RTLD_LOCAL);
    void *const asHandle = dlopen(
        "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
        RTLD_LAZY | RTLD_LOCAL);
    if (slHandle != nullptr) {
      // [S] 签名核实（2026-11-20 反汇编，batches/injection-fidelity.md）：
      // SLEventPostToPid(int32 pid /*w0*/, CGEventRef /*x1*/)→void（SkyLightPostToWindow@
      // 0x5cc10-0x5cc34 尾调用 br x2：ldr w0,[target] 32位 pid + x1=e）；
      // SLEventSetIntegerValueField(CGEventRef, uint32 field /*w1*/, int64 value /*x2*/)→void
      // （0x5cb58-0x5cbf8 共 9 处同型调用）。
      s.slEventPostToPid = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
          dlsym(slHandle, "SLEventPostToPid"));
      s.slEventSetIntegerField = reinterpret_cast<void (*)(CFTypeRef, int, int64_t)>(
          dlsym(slHandle, "SLEventSetIntegerValueField"));
      s.cgEventSetWindowLocation = reinterpret_cast<void (*)(CGEventRef, double, double)>(
          dlsym(slHandle, "CGEventSetWindowLocation"));
      s.slpsPostEventRecordTo = reinterpret_cast<int (*)(const void *, const void *)>(
          dlsym(slHandle, "SLPSPostEventRecordTo"));
    }
    if (asHandle != nullptr) {
      s.getProcessForPID = reinterpret_cast<OSStatus (*)(int32_t, ProcessSerialNumber *)>(
          dlsym(asHandle, "GetProcessForPID"));
    }
    return s;
  }();
  return const_cast<BackgroundInputSyms &>(s);  // 只读消费面（历批 grepp 实证无写点）
}
// [S] ZCodePostKeyboardEventToWindow(e, pid, windowId)@0x525f8（全局符号）逐指令还原：
// e 空/pid<1/windowId=0 → false（0x52610-0x52624）；SL 两符号缺任一 → false（0x52640）；
// 否则 SLEventSetIntegerValueField 四连（0x5265c field 0x28←pid、0x5267c 0x33←windowId、
// 0x5268c 0x5b←windowId、0x526a0 0x5c←windowId）后 SLEventPostToPid(pid,e) → true。
static bool ZCodePostKeyboardEventToWindowImpl(CGEventRef e, int32_t pid, uint32_t windowId) {
  if (e == nullptr || pid < 1 || windowId == 0) return false;
  BackgroundInputSyms &syms = SkyLight();
  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return false;
  syms.slEventSetIntegerField(e, 0x28, (int64_t)pid);
  syms.slEventSetIntegerField(e, 0x33, (int64_t)windowId);
  syms.slEventSetIntegerField(e, 0x5b, (int64_t)windowId);
  syms.slEventSetIntegerField(e, 0x5c, (int64_t)windowId);
  syms.slEventPostToPid(pid, e);
  return true;
}
// [S] SkyLightPostToWindow(e, target, pt, a4, a5, a6, ts)@0x5caf0 逐指令还原：
// SLEventSetIntegerValueField 九连（调用序 field 0←a5、1←a4、3←a6、7=3 常量、
// 0x28←(int64)(int32)target 首字段 pid（0x5cb9c ldrsw）、0x33←target+0x20、0x3a←ts
// （第 7 参，时间戳）、0x5b/0x5c←target+0x20 同源）→ dlsym 版
// CGEventSetWindowLocation(e, pt.x, pt.y) → SLEventPostToPid(target.pid, e) 尾调。
// 本仓 target 以 (pid, windowNumber) 二元组传入。SLPSPostEventRecordTo 不在此路径
// （focus record 专用，见 BgInputSyms 注释）。
// [S][jiaodian-batch15] 签名官方归一：SkyLightPostToWindow(__CGEvent*,
// WindowTarget const&, CGPoint, x4 long long)@0x5caf0——pid=(int32)target+0x0
// （0x5cb9c ldrsw [x20]）、windowId=target+0x20（0x5cb3c ldr w22,[x20,#0x20]）；
// 旧 Eq 名 (e,pid,windowNumber,…) 异形承载退役，消费面值不变。
// [jiaodian-batch15] WindowTarget 完整定义前置（SkyLightPostToWindow 官方签名
// 取 const WindowTarget& 且 PostBackgroundMouseEvent 构造位面对象——引用声明
// 在前、定义于下方 mouse 域前；原 ParseWindowTarget 文档注释随型搬移）。
// —— A6 批次 10（2026-11-21）：合成焦点域值语义对齐（结构化+逐键序列化）——
// [S] WindowTarget=ParseWindowTarget@0x5373c 产物：pid int32@+0x00、bundle
// std::string@+0x08、windowId uint32@+0x20、expectedBounds CGRect@+0x28（argv[3]
// 解析，必填——argc≥4）；+0x48 逃生旗恒 0（BeginDetailed 0x53438 / worker ctor
// 0x56528 均 strb wzr，无写入点）。
struct WindowTarget {
  int32_t pid = 0;
  std::string bundle;
  uint32_t windowId = 0;
  CGRect expectedBounds = {};
};
static void SkyLightPostToWindow(CGEventRef e, const WindowTarget &target, CGPoint pt,
                                 int64_t a4, int64_t a5, int64_t a6, int64_t timestamp);
// [批次25 bginput25] [S] 官方 ResolveMouseButton(string const&, CGEventType&,
// CGEventType&, CGEventType&, CGMouseButton&)@0x5c304——bg TU 第二副本（与主 TU
// 0x4e1d4 同体，各 TU 自持局部 t 形；Execute 4 个调用点 0x58700/0x588b8/0x58dcc/
// 0x59198 均 bl 外联）：left→down=1/up=2/drag=6/button=0（0x5c3d4 段）、right→
// down=3/up=4/drag=7/button=1（0x5c38c）、middle→OtherMouseDown(25)/OtherMouseUp(26)/
// OtherMouseDragged(27)/button=2（0x5c410 len6 分支）；未知名返 false 且不写出参
// （0x5c434 mov w0,#0 无 store）。旧稿 op 体经 ButtonForString + 三目自映射，本批
// 改走官方同名副本。noinline=官方 4 调用点外联形态。
__attribute__((noinline)) static bool ResolveMouseButton(const std::string &buttonStr,
                                                          CGEventType &downType,
                                                          CGEventType &upType,
                                                          CGEventType &dragType,
                                                          CGMouseButton &button) {
  if (buttonStr == "left") {
    downType = kCGEventLeftMouseDown;     // 1
    upType = kCGEventLeftMouseUp;         // 2
    dragType = kCGEventLeftMouseDragged;  // 6
    button = kCGMouseButtonLeft;          // 0
    return true;
  }
  if (buttonStr == "right") {
    downType = kCGEventRightMouseDown;     // 3
    upType = kCGEventRightMouseUp;         // 4
    dragType = kCGEventRightMouseDragged;  // 7
    button = kCGMouseButtonRight;          // 1
    return true;
  }
  if (buttonStr == "middle") {
    downType = kCGEventOtherMouseDown;     // 25
    upType = kCGEventOtherMouseUp;         // 26
    dragType = kCGEventOtherMouseDragged;  // 27
    button = kCGMouseButtonCenter;         // 2
    return true;
  }
  return false;
}
// —— 5i-5 焦点会话状态机（BeginFocusLockedDetailed/EndFocusLocked/EnforceActiveState）——
// [S] SLPSPostEventRecordTo 消费族：PostFocusRecordStatus@0x5bd54（相位 =
// bool ? 1 : 2，cinc 语义）与 PostFocusRecord@0x5be7c（恒相位 2，bool 形参
// 未消费）逐指令同型——构造 rec248 后以 (&psn, &rec) 调用，返回 OSStatus。
// [S][jiaodian-batch15] 官方形独立双函数（旧 helper DroraPostFocusRecord(s,phase)
// 三枚 Drora* 异名承载改按官方 0x5bd54/0x5be7c 两站各自独立构造 rec 的形态
// 归一；两函数 rec 构造逐指令同型为官方原样非注水。rec 取值：+0x4=0xf8、
// +0x8=0x0d、+0x3c..0x3f=windowId 小端（官方 [session+0x28] 读）、+0x8a=相位；
// (&session.psn=session+0x70, &rec)→[0xbc1f8] 槽官方直调无 null 前置——本仓
// 保留 null 防 -1 短路（[E] 探针面装载失败路径不可区分））。
// [S] PostFocusRecordStatus@0x5bd54：BeginFocus 前台失配路径消费（相位 1）。
__attribute__((noinline)) static int PostFocusRecordStatus(const SyntheticFocusSession &s, bool focus) {
  BackgroundInputSyms &syms = SkyLight();
  if (syms.slpsPostEventRecordTo == nullptr) return -1;
  uint8_t rec[248] = {0};
  rec[0x4] = 0xf8;
  rec[0x8] = 0x0d;
  const uint32_t wid = s.windowId;
  rec[0x3c] = (uint8_t)(wid & 0xff);
  rec[0x3d] = (uint8_t)((wid >> 8) & 0xff);
  rec[0x3e] = (uint8_t)((wid >> 16) & 0xff);
  rec[0x3f] = (uint8_t)((wid >> 24) & 0xff);
  rec[0x8a] = focus ? (uint8_t)1 : (uint8_t)2;
  return syms.slpsPostEventRecordTo(&s.psn, rec);
}
// [S] PostFocusRecord@0x5be7c：EndFocus unfocus 记录（恒相位 2，bool 形参
// 未消费——0x5bf08 mov w8,#0x2 直写 +0x8a）。
static int PostFocusRecord(const SyntheticFocusSession &s, bool focus) {
  (void)focus;  // 官方未消费（0x5be7c 收 w1 后无读点）
  BackgroundInputSyms &syms = SkyLight();
  if (syms.slpsPostEventRecordTo == nullptr) return -1;
  uint8_t rec[248] = {0};
  rec[0x4] = 0xf8;
  rec[0x8] = 0x0d;
  const uint32_t wid = s.windowId;
  rec[0x3c] = (uint8_t)(wid & 0xff);
  rec[0x3d] = (uint8_t)((wid >> 8) & 0xff);
  rec[0x3e] = (uint8_t)((wid >> 16) & 0xff);
  rec[0x3f] = (uint8_t)((wid >> 24) & 0xff);
  rec[0x8a] = 2;
  return syms.slpsPostEventRecordTo(&s.psn, rec);
}
// [S] MakeSyntheticActivationClick(bool,int64,CGRect,CGPoint)@0x5c0c4 逐指令：
// NSEvent mouseEventWithType:(down?1:2) location:pt modifierFlags:0 timestamp:0
// windowNumber:windowId context:nil eventNumber:(down?1:2) clickCount:1 pressure:1.0
// → CGEvent（CFRetain 转持有）→ CGEventSetFlags(0) / CGEventSetLocation(pt) →
// CGEventSetIntegerValueField (e,3,0)/(e,7,3)/(e,0x5b,windowId)/(e,0x5c,windowId) →
// dlsym 版 CGEventSetWindowLocation(e, loc.x−rect.minX, loc.y−rect.minY)
//（点击点转窗内相对坐标；[0xbc1f0] 句柄即 SkyLight 符号表.cgEventSetWindowLocation）。
static CGEventRef MakeSyntheticActivationClick(bool down, uint32_t windowId,  // C1SYM12：官方 MakeSyntheticActivationClick(bool, unsigned int, ...) 形态（CGWindowID 值域）
                                                    CGRect rect, CGPoint pt) {
  NSEvent *ev = [NSEvent
      mouseEventWithType:(down ? NSEventTypeLeftMouseDown : NSEventTypeLeftMouseUp)
                 location:pt
           modifierFlags:0
               timestamp:0
            windowNumber:(NSInteger)windowId
                 context:nil
              eventNumber:(down ? 1 : 2)
               clickCount:1
                 pressure:1.0];
  if (ev == nil) return nullptr;
  CGEventRef cg = ev.CGEvent;
  if (cg == nil) return nullptr;
  CFRetain(cg);
  CGEventSetFlags(cg, 0);
  CGEventSetLocation(cg, pt);
  // [S] 字段值逐字（0x5c194/0x5c1a0/0x5c1b4/0x5c1c4：3←0、7←3、0x5b←windowId、
  // 0x5c←windowId）；CGEventField 为枚举，C++ 下需显式转换。
  CGEventSetIntegerValueField(cg, (CGEventField)3, 0);
  CGEventSetIntegerValueField(cg, (CGEventField)7, 3);
  CGEventSetIntegerValueField(cg, (CGEventField)0x5b, windowId);
  CGEventSetIntegerValueField(cg, (CGEventField)0x5c, windowId);
  BackgroundInputSyms &syms = SkyLight();
  if (syms.cgEventSetWindowLocation != nullptr) {
    const CGPoint loc = CGEventGetLocation(cg);
    syms.cgEventSetWindowLocation(cg, loc.x - CGRectGetMinX(rect),
                                  loc.y - CGRectGetMinY(rect));
  }
  return cg;
}
// [S] EnforceActiveState@0x5b004（unordered_map<int,SyntheticFocusLedger>@0xbc1b8
// 语义面还原；节点布局 {next,hash,key int@0x10,state 字节@0x14,posted 字节@0x15,
// frontPid int@0x18}）。返回码：0=无需动作/已投递/前台已达标；1=仅基事件；
// 3=基事件+合成点击对。BeginFocus 将返回值存入 BeginFocusOutcome.status（-1=未执行）。
// [S][jiaodian-batch15] 类型提升：官方账本值类型=匿名 ns 顶层
// (anonymous namespace)::SyntheticFocusLedger（unordered_map<int,SFL> 两枚
// 模板实例 0x5bf90/0x52538 的 mangled 顶层形；旧函数局部 FocusLedger 形致
// 实例名嵌函数域 ZN…11FocusLedger 两面 extra），节点布局 {next,hash,
// key int@0x10,state 字节@0x14,posted 字节@0x15,frontPid int@0x18} 不变。
// [jiaodian-batch15] 四枚单调用点函数（EnforceActiveState/BeginFocusLockedDetailed/
// SkyLightPostToWindow/PostFocusRecordStatus）官方均独立发射（0x5b004/0x5a290/0x5caf0/
// 0x5bd54），本仓 -O3 单调用点内联消隐——noinline 对齐外联形态（mangled 不变）。
struct SyntheticFocusLedger {
  uint8_t state = 0;
  uint8_t posted = 0;
  int32_t frontPid = 0;
};
// [批次25 bginput25] [S] 官方账本 unordered_map<int, SyntheticFocusLedger> 为命名空间级
// 全局（桶表指针 0xbc1b8/桶数 0xbc1c0，BSS 零初始化、无 cxa_guard）；
// EnforceActiveState 体内零 mutex 调用（0x5b004-0x5bd50 全扫）——串行化由 Execute
// 持 0xbbcc0 锁覆盖全部 Begin/End/Enforce 调用保证。旧稿函数局部 static 两行 +
// ledgerMutex 为本仓自加（单一调用链：worker 在途门串行），本批按官方提到文件级、
// 去锁；迭代器/erase 形态不变。
static std::unordered_map<int32_t, SyntheticFocusLedger> ledgers;
__attribute__((noinline)) static int EnforceActiveState(const SyntheticFocusSession &s) {
  // [S] 批次 10 A3：EnforceActiveState@0x5b03c-0x5b0a0 内联 NSWorkspace 版
  // frontmostApplication（nil→0，0x5b088 mov w19,#0），非 Carbon 腿
  // LiveFrontmostPid；[批次25 bginput25] 官方此处不调 FrontmostPid()（Begin
  // 0x5a7c8/End 0x5ad1c 才外联），旧稿经 FrontmostPid() 助手承载，本批同形内联。
  int32_t front = 0;
  @autoreleasepool {
    NSRunningApplication *frontApp = NSWorkspace.sharedWorkspace.frontmostApplication;
    if (frontApp != nil) front = frontApp.processIdentifier;
  }
  SyntheticFocusLedger *ledger = nullptr;
  {
    // [jiaodian-batch15] 迭代器取 const 形：官方 erase 站（0x5b25c/0x5b270 bl
    // __hash_table<...SyntheticFocusLedger>::erase(__hash_const_iterator)@0x5bf90
    // 308B）——官方工具链 unordered_map::erase(const_iterator) 内联、内层
    // __hash_table::erase(__hash_const_iterator) 独立发射；本 SDK 双重载
    //（const_iterator/iterator）皆转发 __table_.erase(__p.__i_)→同 const 形
    // 实例，显式 const_iterator 声明避免精确匹配 iterator 重载 outline 成
    // unordered_map::erase(iterator) 异名实例（旧 extra 0x55db0 312B）。
    std::unordered_map<int32_t, SyntheticFocusLedger>::const_iterator it =
        ledgers.find(s.pid);
    if (front == s.pid) {
      // 0x5b25c：目标已前台 → 删除账本（若在）→ 返回 0。
      if (it != ledgers.end()) ledgers.erase(it);
      return 0;
    }
    if (it != ledgers.end() && it->second.frontPid != front)
      ledgers.erase(it);  // 0x5b270：前台已换 → 删除重建；frontPid 相同 → 复用（0x5b264）
    // operator[]：新建条目三字段全零（官方新节点 0x5b358 stp/xzr 初始化）；
    // 复用条目保持原 state/posted（0x5b6b4 posted 位幂等门）。
    ledger = &ledgers[s.pid];
  }
  if (ledger->posted) return 0;  // 0x5b6b4：已投递直返 0
  const uint8_t state = ledger->state;
  const uint32_t wid = s.windowId;
  @autoreleasepool {
    CGEventRef base = nullptr;
    if (state == 1) {
      // 0x5b6cc-0x5b778：NSEvent type 21（subtype -32768/data1=0/data2=0）→ CGEvent →
      // 时间戳=CLOCK_UPTIME_RAW 纳秒 → CGEventPostToPid(pid) → 释放 → posted=1、
      // 返回 1（该路不再合成点击对、不改 state/frontPid）。[批次25 bginput25] [S]
      // 官方此路自带独立投递站（0x5b738-0x5b75c），旧稿并入尾段公共投递站——值面
      // 同，本批按官方分站；事件面缺失（ev 或其 CGEvent 为空）→ 返回 0（0x5bab4）。
      NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)21 location:NSZeroPoint
                                  modifierFlags:0 timestamp:0 windowNumber:0
                                       context:nil subtype:-32768 data1:0 data2:0];
      CGEventRef revive = ev == nil ? nullptr : ev.CGEvent;
      if (revive == nullptr) return 0;
      CFRetain(revive);
      CGEventSetTimestamp(revive, clock_gettime_nsec_np((clockid_t)8));
      CGEventPostToPid((pid_t)s.pid, revive);
      CFRelease(revive);
      ledger->posted = 1;
      return 1;
    }
    // 0x5b77c-0x5b7ec：NSEvent type 13（subtype 1/windowNumber=windowId/
    // data1=0/data2=0/flags=(windowId!=0 ? 0xc0000 : 0)）→ CGEvent。
    NSEvent *ev = [NSEvent otherEventWithType:(NSEventType)13 location:NSZeroPoint
                                modifierFlags:(wid != 0 ? 0xc0000 : 0) timestamp:0
                                  windowNumber:(NSInteger)wid
                                     context:nil subtype:1 data1:0 data2:0];
    base = ev == nil ? nullptr : ev.CGEvent;
    if (base != nullptr) CFRetain(base);
    if (base == nullptr) return 0;  // 事件面缺失 → 无动作
    int rv = 1;
    CGEventRef clickDown = nullptr, clickUp = nullptr;
    if (wid != 0 && !CGRectIsEmpty(s.expectedBounds)) {
      // 0x5b7f8-0x5ba80：AX 窗口扫描——AXWindows 数组逐窗读 AXPosition/AXSize
      //（AXValue 类型 1/2）与 expectedBounds 四字段差 ≤1.0 命中后，读
      // AXActivationPoint（cfstring@0xb5b58 字节反解）且
      // CGRectContainsPoint(CGRectInset(bounds,-1,-1), pt) → 点击点。
      AXUIElementRef app = AXUIElementCreateApplication(s.pid);
      bool matched = false;
      CGPoint activation = CGPointZero;
      if (app != nullptr) {
        CFArrayRef windows = nullptr;
        if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"),
                                          (CFTypeRef *)&windows) == kAXErrorSuccess &&
            windows != nullptr && CFGetTypeID(windows) == CFArrayGetTypeID()) {
          const CFIndex n = CFArrayGetCount(windows);
          for (CFIndex i = 0; i < n && !matched; i++) {
            AXUIElementRef w = (AXUIElementRef)CFArrayGetValueAtIndex(windows, i);
            if (w == nullptr) continue;
            CGPoint pos = CGPointZero;
            CGSize size = CGSizeZero;
            AXValueRef v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXPosition"), (CFTypeRef *)&v) !=
                    kAXErrorSuccess || v == nullptr)
              continue;
            if (CFGetTypeID(v) != AXValueGetTypeID() ||
                !AXValueGetValue(v, kAXValueTypeCGPoint, &pos)) {
              CFRelease(v);
              continue;
            }
            CFRelease(v);
            v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXSize"), (CFTypeRef *)&v) !=
                    kAXErrorSuccess || v == nullptr)
              continue;
            if (CFGetTypeID(v) != AXValueGetTypeID() ||
                !AXValueGetValue(v, kAXValueTypeCGSize, &size)) {
              CFRelease(v);
              continue;
            }
            CFRelease(v);
            // [批次25 bginput25] [S] 0x5b974-0x5b9ec：四字段经 CGRectGetMinX/MinY/
            // Width/Height 取值比对（容差 1.0，b.gt 即跳过本窗）——官方为函数调用形，
            // 旧稿直取 origin/size 成员（值面同）。
            if (fabs(pos.x - CGRectGetMinX(s.expectedBounds)) > 1.0 ||
                fabs(pos.y - CGRectGetMinY(s.expectedBounds)) > 1.0 ||
                fabs(size.width - CGRectGetWidth(s.expectedBounds)) > 1.0 ||
                fabs(size.height - CGRectGetHeight(s.expectedBounds)) > 1.0)
              continue;
            v = nullptr;
            if (AXUIElementCopyAttributeValue(w, CFSTR("AXActivationPoint"),
                                              (CFTypeRef *)&v) != kAXErrorSuccess ||
                v == nullptr)
              continue;
            bool okPt = CFGetTypeID(v) == AXValueGetTypeID() &&
                        AXValueGetValue(v, kAXValueTypeCGPoint, &activation);
            CFRelease(v);
            if (!okPt) continue;
            matched = CGRectContainsPoint(
                CGRectInset(s.expectedBounds, -1.0, -1.0), activation);
          }
          CFRelease(windows);
        }
      }
      if (app != nullptr) CFRelease(app);
      if (matched) {
        // 0x5bb24-0x5bb6c：down/up 对（点击点=AXActivationPoint）。[批次25 bginput25]
        // [S] 窗矩形实参=会话 expectedBounds（0x5bb24-0x5bb38 以 [x20+0x30..0x48]
        // 装载 d11/d10/d9/d8，即 session+0x30 边界），非 AX 命中窗的 pos/size——
        // 旧稿传命中窗矩形，窗内相对点击点最多偏差容差 1.0px，本批勘正。
        clickDown = MakeSyntheticActivationClick(true, (int64_t)wid, s.expectedBounds, activation);
        clickUp = MakeSyntheticActivationClick(false, (int64_t)wid, s.expectedBounds, activation);
        rv = (clickDown != nullptr && clickUp != nullptr) ? 3 : 1;
      }
    }
    // 0x5bbb0-0x5bc10：三投递点逐事件 CLOCK_UPTIME_RAW 时间戳（clock_gettime_nsec_np(8)，
    // 0x5bbb0/0x5bbd4/0x5bbf4 三调用点；state==1 路 0x5b738 另一处）。[批次25 bginput25]
    // 旧稿经 ClockUptimeNanos() 主 TU 助手承载，本批按官方内联。
    CGEventSetTimestamp(base, clock_gettime_nsec_np((clockid_t)8));
    CGEventPostToPid((pid_t)s.pid, base);
    if (rv == 3) {
      CGEventSetTimestamp(clickDown, clock_gettime_nsec_np((clockid_t)8));
      CGEventPostToPid((pid_t)s.pid, clickDown);
      CGEventSetTimestamp(clickUp, clock_gettime_nsec_np((clockid_t)8));
      CGEventPostToPid((pid_t)s.pid, clickUp);
    }
    CFRelease(base);
    if (clickDown != nullptr) CFRelease(clickDown);
    if (clickUp != nullptr) CFRelease(clickUp);
    // 0x5bc40-0x5bc4c：state=0x0101（state=1+posted=1）+ frontPid 记账。
    ledger->state = 1;
    ledger->posted = 1;
    ledger->frontPid = front;
    return rv;
  }
}
// [b22-d2] 官方 __ZN12_GLOBAL__N_129LegacyBackgroundInputRejectedERKN4Napi12CallbackInfoE
// @0x53694（168B）C 档宿主提取：napi_get_boolean(env,false) 直返（0x536ac
// w1=0→0x948cc stub 实读）；napi 失败面 Error::New 抛出后返 Value(env,nullptr)
//（0x866c0-0x866f4 同族，不可达 [I]）。官方 8 处 sync 包装（begin/end 0x533f4/
// 0x53510+mouse 六族 0x53514-0x53544）无条件尾跳本函数——本仓 8 处由内联
// ResolveBool/Boolean::New(false) 改委托（值面同 Boolean(false)，零行为差）。
static Napi::Value LegacyBackgroundInputRejected(const Napi::CallbackInfo &info) {
  napi_value out = nullptr;
  if (napi_get_boolean(info.Env(), 0, &out) != napi_ok) {
    Napi::Error::New(info.Env()).ThrowAsJavaScriptException();
    return Napi::Value(info.Env(), nullptr);
  }
  return Napi::Value(info.Env(), out);
}
Napi::Value ClickToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 clickToWindow=LegacyBackgroundInputRejected 无条件尾跳
  //（0x53518 ldr x0,[x0,#0x8]; b 0x53694——不解析参数、napi_get_boolean(false) 直返、
  // 零投递）。批次 3 directed-input-injection 的「[I] CGEventPostToPid 真投递分支」
  // 由此证伪退役；受控 E2E（真 pid+真 bundle+真 window）：官方 ret=false、按钮零 toggle
  //（batches/mouse-interaction.md #12）。窗口定向真投递面在 async 族（begin 会话后）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value ClickToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 clickToWindowAsync=QueueBackgroundInput(op3)→
  // BackgroundInputWorker（0x53560）；无 begin 会话 → invalid_target 失败 → promise
  // false 零投递（失败 reason 池 0x55ba8-0x565e4；Detailed 变体同门 [E] 先例
  // definitely_unsent）。受控 E2E：官方 resolve false、按钮零 toggle
  //（batches/mouse-interaction.md #13）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；含官方 0x58a50 发布钩子）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kClick);
}
Napi::Value DragToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 dragToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53530 尾跳；零解析零投递）。受控 E2E：官方 ret=false、docSel 零选区
  //（batches/mouse-interaction.md #8）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value DragToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 dragToWindowAsync=QueueBackgroundInput(op6)（0x53578）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；含官方 0x59268/0x59520 双发布钩子）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kDrag);
}
Napi::Value ScrollToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 scrollToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53528 尾跳；零解析零投递）。受控 E2E：官方 ret=false、bar 零增量
  //（batches/mouse-interaction.md #11）。真窗口定向滚动经 scrollToWindowAsync（会话后）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value ScrollToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 scrollToWindowAsync=QueueBackgroundInput(op5)（0x53570）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；含官方 0x58ee8 发布钩子与单位域 +0x13f 门）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kScroll);
}
Napi::Value MoveToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 moveToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53520 尾跳；零解析零投递）。受控 E2E：官方 ret=false、hover 零变化
  //（batches/mouse-interaction.md #16）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value MoveToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 moveToWindowAsync=QueueBackgroundInput(op4)（0x53568）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；含官方 0x59158 发布钩子）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kMove);
}
Napi::Value MouseDownToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseDownToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53538 尾跳；零解析零投递）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value MouseUpToWindow(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseUpToWindow=LegacyBackgroundInputRejected 恒 false
  //（0x53540 尾跳；零解析零投递）。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）
}
Napi::Value MouseUpToWindowAsync(const Napi::CallbackInfo &info) {
  // [S] 2026-11-21 批次 7：官方 mouseUpToWindowAsync=QueueBackgroundInput(op8)（0x53588）；
  // 无 begin 会话 → promise false 零投递（同 P14 门）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；含官方 0x587d8 发布钩子）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kMouseUp);
}
Napi::Value MouseDownToWindowDetailedAsync(const Napi::CallbackInfo &info) {
  // [E] 三键失败形状：一切非法输入（元数/类型/错 bundle/假 window/NP，乃至真 pid+真 bundle+
  // 真 window 但无活动后台会话——2026-11-20 以 [705,tenvideo,563,10,10,"left","extra"] 实证）
  // 恒 {ok:false, delivery_state:"definitely_unsent", reason:"invalid_target"}；
  // [I] 会话命中后经 CGEventSetWindowLocation+CGEventPostToPid 投递 down，
  // delivery_state="down_posted_or_ambiguous" [S 字面量]，native_status 按 CG 路径 0。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；官方 op7——失败三键形状（definitely_unsent/原因族）由 reject/Execute 门序承载；成功面 delivery_state=down_posted_or_ambiguous + 0x59a20 PublishGhostClick 钩子）。
  return QueueBackgroundInput(info, BackgroundInputOperation::kMouseDownDetailed);
}
// —— 后台输入族（2026-11-20 实现化，替换恒 false 桩；真注入只实现不执行）——
// [S] 字面量池（0xac3xx-0xac6xx）：reason 族 async_required/session_busy/worker_queue_failed/
// accessibility_untrusted/skylight_unavailable/get_process_failed/focus_record_failed/
// bundle_mismatch/window_missing/owner_mismatch/window_offscreen/bounds_mismatch/
// session_mismatch/action_failed/unfocus_record_failed/frontmost_changed/cursor_moved/
// event_source_unavailable/event_allocation_failed/begin_rejected/
// post_dispatch_invariant_changed；delivery_state=definitely_unsent/down_posted_or_ambiguous；
// 线程名 BackgroundInputWorker；AXActivationPoint。
// [E] 本机（AX 已信任、SkyLight 符号齐全）：一切非法目标（错 bundle/假 window/NP/元数
// 不足）→ beginDetailed 恒 12 键 invalid_target 形状（missing_symbols=[]），beginBackground
// -WindowInput 同参→false；end 族无会话→false / 9 键 invalid_target 形状。
// [I] 成功分支门序（未真机验证）：目标校验→AX 信任→符号→GetProcessForPID→焦点/光标
// 记录→会话单例→CG 投递（CGEventSetWindowLocation+CGEventPostToPid）。
__attribute__((noinline)) static void SkyLightPostToWindow(CGEventRef e, const WindowTarget &target, CGPoint pt,
                                 int64_t a4, int64_t a5, int64_t a6, int64_t timestamp) {
  if (e == nullptr) return;
  BackgroundInputSyms &syms = SkyLight();
  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return;
  const int32_t pid = target.pid;          // [S] 0x5cb9c ldrsw [target]
  const uint32_t windowNumber = target.windowId;  // [S] 0x5cb3c ldr [target+0x20]
  syms.slEventSetIntegerField(e, 0, a5);
  syms.slEventSetIntegerField(e, 1, a4);
  syms.slEventSetIntegerField(e, 3, a6);
  syms.slEventSetIntegerField(e, 7, 3);
  syms.slEventSetIntegerField(e, 0x28, (int64_t)(int32_t)pid);
  syms.slEventSetIntegerField(e, 0x33, (int64_t)windowNumber);
  syms.slEventSetIntegerField(e, 0x3a, timestamp);
  syms.slEventSetIntegerField(e, 0x5b, (int64_t)windowNumber);
  syms.slEventSetIntegerField(e, 0x5c, (int64_t)windowNumber);
  if (syms.cgEventSetWindowLocation != nullptr) syms.cgEventSetWindowLocation(e, pt.x, pt.y);
  syms.slEventPostToPid(pid, e);
}

// [S] ParseBounds@0x55200：值必须 napi_is_array 且长度==4，逐元 typeof==number
// 且有限（abs(bits)≤0x7fefffffffffffff，NaN/Inf 拒）；undefined/非数组→false。
static bool ParseBounds(const Napi::Value &v, CGRect &out) {  // C1SYM12：官方 ParseBounds(Napi::Value const&, CGRect&) 引用出参形态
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
  out = CGRectMake((CGFloat)q[0], (CGFloat)q[1], (CGFloat)q[2], (CGFloat)q[3]);  // C1SYM12：引用出参
  return true;
}
// [S] ParseWindowTarget@0x5373c 逐门：argc≥4；argv0 typeof number（pid=
// Int32Value，<1 拒 0x53bc8）；argv1 typeof string 且非空（0x53bd0-0x53bf8
// SSO/long 尺寸门）；argv2 typeof number 且非 NaN/Inf、(0, 4294967295.9375]
// （0x41EFFFFFFFFE0000，0x53c00-0x53c18）、整值（frintz 比对 0x53c1c）→
// uint32；argv3 ParseBounds。
// [b22-d2] 官方名形收口：__ZN12_GLOBAL__N_117ParseWindowTargetERKN4Napi12CallbackInfoEmRNS_12WindowTargetE
// @0x5373c——Drora 前缀退役+签名改形（中位 size_t=官方 mangling 载体：官方体
// x2 无读点（0x5373c-0x53d58 本会话全扫），调用面双站 0x53440/0x55b68 均
// x1=&target 直传、x2 未置——「官方实参序 x1=target 无基索引」旧注勘正；
// WindowTarget* → WindowTarget&）。门序/值域/写位逐行零改动；调用面 2 处
// 传 (info, 0, target)。
static bool ParseWindowTarget(const Napi::CallbackInfo &info, size_t argBase,
                              WindowTarget &t) {
  (void)argBase;  // 哑参（官方同——mangling 载体）
  if (info.Length() < 4) return false;
  if (!info[0].IsNumber() || !info[1].IsString() || !info[2].IsNumber())
    return false;
  t.pid = info[0].As<Napi::Number>().Int32Value();
  if (t.pid < 1) return false;
  t.bundle = info[1].As<Napi::String>().Utf8Value();
  if (t.bundle.empty()) return false;
  const double wid = info[2].As<Napi::Number>().DoubleValue();
  if (wid != wid || wid <= 0.0 || wid > 4294967295.9375 || std::floor(wid) != wid)
    return false;
  t.windowId = (uint32_t)wid;
  return ParseBounds(info[3], t.expectedBounds);  // C1SYM12：引用出参
}
// [S] BeginFocusOutcome（0x5a2dc-0x5a304 初始化序列逐字段）：cps_activation_pair
// int32@+0x00（初值 -1；EnforceActiveState 返回值回填 0x5a8a4 str w0,[x19]）、
// ok 字节@+0x04、reason char*@+0x08（成功保持 null）、native_status
// {int32@+0x10, has@+0x14}、live_owner_pid {int32@+0x18, has@+0x1c}、
// live_on_screen {value@+0x1d, has@+0x1e}、live_on_screen_list {value@+0x20,
// has@+0x1f}、live_bounds {CGRect@+0x28, has@+0x48}。
struct BeginFocusOutcome {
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
struct EndFocusOutcome {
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
struct MissingSkyLightSymbols {
  bool slEventPostToPid = false;
  bool slEventSetIntegerValueField = false;
  bool cgEventSetWindowLocation = false;
  bool slpsPostEventRecordTo = false;
  bool getProcessForPID = false;
};
// [S] BackgroundInputWorker::Execute@0x58cd4-0x58d2c：op=0 在
// BeginFocusLockedDetailed 返回后由 SkyLight()（0xbc1e0 五槽 dlsym 结构）实时
// null 比对填充 worker+0x208 五字节（str w9,[x20,#0x208]+strb,[x20,#0x20c]）。
static MissingSkyLightSymbols DroraMissingSkyLightLive() {
  BackgroundInputSyms &s = SkyLight();
  MissingSkyLightSymbols m;
  m.slEventPostToPid = s.slEventPostToPid == nullptr;
  m.slEventSetIntegerValueField = s.slEventSetIntegerField == nullptr;
  m.cgEventSetWindowLocation = s.cgEventSetWindowLocation == nullptr;
  m.slpsPostEventRecordTo = s.slpsPostEventRecordTo == nullptr;
  m.getProcessForPID = s.getProcessForPID == nullptr;
  return m;
}
static bool DroraMissingAny(const MissingSkyLightSymbols &m) {
  return m.slEventPostToPid || m.slEventSetIntegerValueField ||
         m.cgEventSetWindowLocation || m.slpsPostEventRecordTo || m.getProcessForPID;
}
static Napi::Array MissingSymsArray(Napi::Env env, const MissingSkyLightSymbols &m) {
  // [S] BeginOutcomeToJs 0x5495c-0x54db4：napi_create_array 空数组起步，按
  // has 逐个 get_array_length+set_element append（顺序=结构体槽序）。
  Napi::Array a = Napi::Array::New(env);
  auto append = [&](bool has, const char *name) {
    if (!has) return;
    napi_set_element(env, a, a.Length(), Napi::String::New(env, name));
  };
  append(m.slEventPostToPid, "SLEventPostToPid");
  append(m.slEventSetIntegerValueField, "SLEventSetIntegerValueField");
  append(m.cgEventSetWindowLocation, "CGEventSetWindowLocation");
  append(m.slpsPostEventRecordTo, "SLPSPostEventRecordTo");
  append(m.getProcessForPID, "GetProcessForPID");
  return a;
}
// [T] BoundsArray(Napi::Env, CGRect)@0x2d97c：官方 CGRect 重载形（与
// double[4] 版并存——官方 BoundsArray 即此签名）。
__attribute__((noinline)) static Napi::Array BoundsArray(Napi::Env env, CGRect r) {
  const double b[4] = {r.origin.x, r.origin.y, r.size.width, r.size.height};
  return ::BoundsArray(env, b);  // [b21-f1] 全局限定（bg 域匿名 ns 包裹后 CGRect
                                    // 重载遮蔽全局 double* 版——跨 TU header 外联面）
}
// [S] BeginOutcomeToJs@0x53d50：12 键序 ok/reason/native_status/
// cps_activation_pair/pid/window_id/expected_bounds/live_owner_pid/
// live_on_screen/live_on_screen_list/live_bounds/missing_symbols；
// pid/window_id detailed 门（0x5417c/0x54244 fcsel 0）；expected_bounds
// detailed?BoundsToJs(target.expectedBounds):null（0x54314——目标是 argv[3]
// 解析值，非 live 界）；optional 字段 has==1 才值否则 null；live_on_screen
// /live_on_screen_list 均 boolean（napi_get_boolean 0x54598/0x546fc）。
static Napi::Object BeginOutcomeToJs(Napi::Env env, const BeginFocusOutcome &oc,
                                          const WindowTarget &t, bool detailed,
                                          const MissingSkyLightSymbols &miss) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, oc.ok));
  o.Set("reason", oc.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, oc.reason)
                      : (Napi::Value)env.Null());
  o.Set("native_status",
        oc.hasNativeStatus
            ? (Napi::Value)Napi::Number::New(env, (double)oc.nativeStatus)
            : (Napi::Value)env.Null());
  o.Set("cps_activation_pair", (double)((double)oc.cpsActivationPair));
  o.Set("pid", (double)(detailed ? (double)t.pid : 0.0));
  o.Set("window_id", (double)(detailed ? (double)t.windowId : 0.0));
  o.Set("expected_bounds",
        detailed ? (Napi::Value)BoundsArray(env, t.expectedBounds)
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
        oc.hasLiveBounds ? (Napi::Value)BoundsArray(env, oc.liveBounds)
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
static Napi::Object EndOutcomeToJs(Napi::Env env, const EndFocusOutcome &oc,
                                        const WindowTarget &t, bool detailed) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, oc.ok));
  o.Set("reason", oc.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, oc.reason)
                      : (Napi::Value)env.Null());
  o.Set("native_status",
        oc.hasNativeStatus
            ? (Napi::Value)Napi::Number::New(env, (double)oc.nativeStatus)
            : (Napi::Value)env.Null());
  o.Set("pid", (double)(detailed ? (double)t.pid : 0.0));
  o.Set("window_id", (double)(detailed ? (double)t.windowId : 0.0));
  if (oc.hasOriginalFrontmostPid) {
    o.Set("original_frontmost_pid", (double)(oc.originalFrontmostPid));
    o.Set("live_frontmost_pid", (double)((double)oc.liveFrontmostPid));
    o.Set("original_cursor", PointToJs(env, oc.originalCursor));
    o.Set("live_cursor", PointToJs(env, oc.liveCursor));
  } else {
    o.Set("original_frontmost_pid", env.Null());
    o.Set("live_frontmost_pid", env.Null());
    o.Set("original_cursor", env.Null());
    o.Set("live_cursor", env.Null());
  }
  return o;
}
// [S] BeginFocusLockedDetailed@0x5a290 全门序（批次 10 A4；官方跑在
// BackgroundInputWorker 线程，本仓同步近似——线程面差异维持限制登记）。
// 返回前统一以 BeginOutcomeToJs(detailed=true, missing=实时) 序列化。
// [S]（批次 c2-deep-batch12）官方 Execute 跑真线程：BeginFocusLockedDetailed
// 在 BackgroundInputWorker::Execute 内执行（0x58ca4 op0）、序列化归 OnOK
// （0x59dfc BeginOutcomeToJs）——本仓拆纯数据核心供 worker 线程消费。
// [S][jiaodian-batch15] 签名官方归一：BeginFocusLockedDetailed(WindowTarget const&,
// steady_clock::time_point)@0x5a290——官方第二参=调用方算好的预算 deadline
//（0x5a308 steady_clock::now 与参值比较；sret 返回 BeginFocusOutcome 不入
// mangling）；预算 2s（0x5647c）由 BackgroundInputWorker ctor 与 JS 同步面
// 两调用方构造。旧 BeginFocusRun(target, missOut) 异形（内部自建 deadline+
// miss 出参）退役，门序值面不变。
__attribute__((noinline)) static BeginFocusOutcome BeginFocusLockedDetailed(
    const WindowTarget &target, std::chrono::steady_clock::time_point deadline) {
  BeginFocusOutcome oc;  // cps=-1/ok=false/reason=null/optional 全空（0x5a2dc）
  const MissingSkyLightSymbols miss = DroraMissingSkyLightLive();
  const char *fail = nullptr;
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
  // 门 5（0x5a384-0x5a430）：bundle 归属（runningApplicationWithProcessIdentifier →
  // nil/isTerminated/bundleIdentifier nil/stringWithUTF8String nil 均 bundle_mismatch；
  // caseInsensitiveCompare: 非精确比对）。[批次25 bginput25] [S] 官方于
  // BeginFocusLockedDetailed 内联（NSRunningApplication/NSString 类引用 0x5a390/
  // 0x5a3d4；csinc/tbnz 合成「终止或无 bundleId 即败」0x5a3c0-0x5a3cc），旧稿外联
  // FocusBundleGateOk 助手（官方无此符号）——本批同形内联。
  if (fail == nullptr) {
    @autoreleasepool {
      NSRunningApplication *app =
          [NSRunningApplication runningApplicationWithProcessIdentifier:target.pid];
      NSString *bid = (app == nil || app.isTerminated) ? nil : app.bundleIdentifier;
      NSString *want =
          bid != nil ? [NSString stringWithUTF8String:target.bundle.c_str()] : nil;
      if (want == nil || [bid caseInsensitiveCompare:want] != NSOrderedSame)
        fail = "bundle_mismatch";
    }
  }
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
  SyntheticFocusSession pending{};
  if (fail == nullptr) {
    // [S] 0x5a768-0x5a7d4：栈会话构建（bundle 拷贝+psn+origFront/origCursor 快照）。
    pending.pid = target.pid;
    pending.windowId = target.windowId;
    pending.bundle = target.bundle;
    pending.expectedBounds = target.expectedBounds;
    pending.originalFrontmostPid = FrontmostPid();  // [S] 0x5a7c8 FrontmostPid
    const CGPoint cur = CursorPoint();               // [S] 0x5a7d0 CursorPoint
    pending.originalCursor[0] = cur.x;
    pending.originalCursor[1] = cur.y;
    // 门 11（0x5a7d8）：deadline#3。
    if (std::chrono::steady_clock::now() >= deadline) fail = "input_expired";
    if (fail == nullptr) {
      // 门 12（0x5a7e4-0x5a818）：GetProcessForPID（dlsym 版）→ 非 0：
      // get_process_failed + native_status。
      BackgroundInputSyms &syms = SkyLight();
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
        oc.cpsActivationPair = EnforceActiveState(pending);
      // [S] 0x5a8a8-0x5a818：mismatch → PostFocusRecordStatus(相位 1)；非 0 →
      // focus_record_failed + native_status。
      if (pending.frontmostMismatch) {
        const int recSt = PostFocusRecordStatus(pending, true);
        if (recSt != 0) {
          fail = "focus_record_failed";
          oc.hasNativeStatus = true;
          oc.nativeStatus = recSt;
        } else if (std::chrono::steady_clock::now() >= deadline) {
          // 门 14（0x5a8f8）：deadline#5 过期 → PostFocusRecord 相位 2 补偿。
          PostFocusRecord(pending, false);  // [S] 相位 2 补偿（bool 形参官方未消费）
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
  return oc;
}
// [S] EndFocusLocked@0x5aa58 值语义（批次 10 A5；worker 同步近似同上）。
// [S][jiaodian-batch15] 函数名官方归一：EndFocusLocked(WindowTarget const&,
// bool)@0x5aa58（1164B）——旧 EndFocusRun 异名承载退役，值面不变。
static EndFocusOutcome EndFocusLocked(const WindowTarget &target, bool detailed) {
  EndFocusOutcome oc;
  SyntheticFocusSession snap{};
  bool matched = false;
  {
    std::lock_guard<std::mutex> lock(g_bgInputMutex);
    // [S] 0x5aab0-0x5aad4：engaged==1 且 pid/windowId 双维比对（ccmp）。
    matched = g_bgInputSession.active && g_bgInputSession.pid == target.pid &&
              g_bgInputSession.windowId == target.windowId;
    if (matched) {
      snap = g_bgInputSession;
      // [S] 0x5abc0-0x5ac20：快照后立即清全局（含 stlrb engaged 清零）。
      g_bgInputSession = SyntheticFocusSession{};
    }
    // session_mismatch 路径【不清会话】（0x5aae4 直返）。
  }
  if (!matched) {
    oc.reason = "session_mismatch";
    return oc;
  }
  // [S] 0x5ac34-0x5ac44：unfocus 记录前固定 100ms（0x5f5e100）。
  std::this_thread::sleep_for(std::chrono::nanoseconds(100000000));
  int recStatus = 0;
  bool recordAttempted = false;
  // [批次25 bgfix25] [S] 官方 End@0x5ac50 ldaprb 0xbc1a0（cpsActivationDisabled 位）
  // tbz #0→跳过：仅 frontmostMismatch && cpsActivationDisabled 才投递相位 2 记录；
  // 默认模式不恢复（目标保持 active）。旧稿极性写反（!g_cpsActivationDisabled）。
  if (snap.frontmostMismatch && g_cpsActivationDisabled) {
    recordAttempted = true;
    recStatus = PostFocusRecord(snap, false);  // [S] 相位 2 unfocus 记录（bool 未消费）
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
  oc.liveFrontmostPid = FrontmostPid();
  // [批次25 bginput25] [S] 0x5ad28-0x5ad50：官方 End 内联 CGEventCreate(NULL)+
  // CGEventGetLocation（null→CGPointZero 回落 0x5adac），不调 CursorPoint()（仅
  // Begin 0x5a7d0 外联）——旧稿两处同调 CursorPoint()，本批 End 改同形内联。
  {
    CGEventRef probe = CGEventCreate(nullptr);
    if (probe != nullptr) {
      oc.liveCursor = CGEventGetLocation(probe);
      CFRelease(probe);
    } else {
      oc.liveCursor = CGPointZero;
    }
  }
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
  return oc;
}
// ===== [批次 c2-deep-batch12] BackgroundInputWorker 真线程面（B1 移交域）=====
// [S] 官方 (anonymous namespace)::BackgroundInputWorker（nm 六符号 D1@0x58570/
// D0@0x58640/Execute@0x58654/OnOK@0x59db0/OnError@0x59fd0 + __ZTV@0xb4cd8）：
// Napi::AsyncWorker 基类 ResourceName "BackgroundInputWorker"（0xac571，ctor
// 0x5640c AsyncWorker(Env, const char*)）；napi_create_promise（0x56428）；
// 字段（构造序 0x56470-0x5659c）：op w32@+0x80、WindowTarget@+0x88（pid@+0x88/
// bundle@+0x90/windowId@+0xa8/expectedBounds@+0xb0）、参量族@+0xc8-+0x148、
// ghostEnabled u8@+0x148、session@+0x150、deadline@+0x168（now+0x77359400ns=2s）、
// ok u8@+0x170、BeginFocusOutcome@+0x178、EndFocusOutcome@+0x1c8、
// MouseDownOutcome@+0x210、missing@+0x208/+0x20c、reason cstr@+0x218（初值
// "worker_error" 0xab236）、finalized u8@+0x220。
// （op 枚举 BackgroundInputOperation 前置于鼠标域入口段——见 P10pre）
// [批次25 bginput25] [S] 官方 BackgroundInputRequest 位面（QueueBackgroundInput 栈对象
// sp+0x150，worker ctor 0x56340-0x56524 逐字搬运）：WindowTarget@+0x00、detailed
// 字节@+0x48（op0-2=argv4 布尔；op3-8=各 op 末位可选布尔——Execute 不读，仅 reject
// lambda 序列化用）、x/y double@+0x50、x2/y2@+0x60、button 串@+0x70、modifiers
// 串@+0x88、direction 串@+0xa0、clicks int32@+0xb8、scrollCount int32@+0xbc、
// ghostEnabled 字节@+0xc0、session 串@+0xc8。modifiers 以原串入队、Execute 内
// ModifierFlags() 现算（0x58900/0x58e0c）。旧稿 delta(double)/strArg/mods(位)
// 三字段为本仓异形承载（click 无 mods 参、scroll 量走 double），本批归一。
struct BackgroundInputRequest {
  WindowTarget target;
  bool detailed = false;       // +0x48
  double x = 0, y = 0;         // +0x50
  double x2 = 0, y2 = 0;       // +0x60
  std::string button;          // +0x70
  std::string mods;            // +0x88（修饰键原串）
  std::string direction;       // +0xa0（滚动方向）
  int32_t clicks = 0;          // +0xb8（点击数）
  int32_t scrollCount = 0;     // +0xbc（滚动格数）
  bool ghostEnabled = false;   // +0xc0
  std::string session;         // +0xc8
};
// [S] worker 在途门 0xbc1a2：QueueBackgroundInput 尾 casalb w8,w9,[0xbc1a2]
// （0x5631c .long 0x08e8fe69 = compare-and-swap acquire-release 0→1 取回旧值）→
// 旧值非 0 即 reject "input_busy"（0x565e0）；释点 = OnOK/OnError/析构的 finalized
// 守卫 stlrb 清（0x59ddc/0x59ffc/0x585dc）与 new 失败（0x565f4）。旧稿另有
// g_bgMouseOpGate（「op3-5 序列化门」）——系对 0x55b9c ldaprb 的误读（官方无此门，
// 见 BgInputSessionEngaged 注），本批删除。
static std::atomic<uint8_t> g_bgWorkerGate{0};
// [b21-f3-C13] 官方 __ZN12_GLOBAL__N_120MouseDownOutcomeToJsEN4Napi3EnvERKNS_16MouseDownOutcomeE
// @0x58264（780B）OnOK 提取件前置类型+函数（类外匿名 ns 定义——官方为自由函数）。
// [批次25 bginput25] [S] 官方 MouseDownOutcome 位面（worker+0x210；Execute 0x592a4/
// 0x59870 写）：ok 字节@+0x00、posted int32@+0x04（投递位：down 事件已经
// SkyLightPostToWindow 发出）、reason cstr@+0x08。MouseDownOutcomeToJs 恒三键：
// ok（napi_get_boolean [+0x00]）→ delivery_state（[+0x04]==0 ?
// "definitely_unsent" : "down_posted_or_ambiguous"，0x583bc-0x583f4）→ reason
// （[+0x08] 非空=串、空=null，0x583f8-0x584b0）。官方没有 native_status 键：旧稿
// 成功面 {ok, delivery_state, native_status(double)}、失败面才出 reason 的两分支形
// 为本仓自造——此前矩阵只走到失败面（reason 非空）故与官方同形，成功面键集不同
// （官方 {ok, delivery_state, reason:null}）。
struct MouseDownOutcome {
  bool ok = false;
  int32_t posted = 0;
  const char *reason = "worker_error";  // worker ctor 初值（0x56594-0x5659c）
};
__attribute__((used))  // [b21-f3-C13] 防 -Os 内联消除（OnOK 单点消费）
static Napi::Value MouseDownOutcomeToJs(Napi::Env env, const MouseDownOutcome &mo) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, mo.ok));
  o.Set("delivery_state",
        Napi::String::New(env, mo.posted != 0 ? "down_posted_or_ambiguous"
                                              : "definitely_unsent"));
  o.Set("reason", mo.reason != nullptr
                      ? (Napi::Value)Napi::String::New(env, mo.reason)
                      : (Napi::Value)env.Null());
  return o;
}
class BackgroundInputWorker : public Napi::AsyncWorker {  // xuming-batch13：官方 (anonymous namespace)::BackgroundInputWorker 形态（nm 全 local t/s，双 addon 同进程无链接冲突）
 public:
  BackgroundInputWorker(Napi::Env env, BackgroundInputOperation op,
                        const BackgroundInputRequest &req)
      : Napi::AsyncWorker(env, "BackgroundInputWorker"),
        deferred_(Napi::Promise::Deferred::New(env)),
        op_(op), req_(req),
        deadline_(std::chrono::steady_clock::now() +
                  std::chrono::nanoseconds(2000000000)) {}  // [S] 0x5647c 2s 预算
  Napi::Value Promise() { return deferred_.Promise(); }
  ~BackgroundInputWorker() override {
    // [S][批次25 bginput25] D1@0x5858c-0x585e0：!finalized → finalized=1 + stlrb 清
    // 0xbc1a2（未走 OnOK/OnError 的销毁路径释放在途门）。
    if (!finalized_) {
      finalized_ = true;
      g_bgWorkerGate.store(0, std::memory_order_release);
    }
  }

 protected:
  void Execute() override {
    @autoreleasepool {
      // [S] 0x58690-0x586a0：now≥deadline → op7 reason@+0x218（0x58850）/
      // op0 reason@+0x180（0x587fc "input_expired"）/其余 ok@+0x170=0。
      if (std::chrono::steady_clock::now() >= deadline_) {
        if (op_ == BackgroundInputOperation::kMouseDownDetailed) mdo_.reason = "input_expired";
        else if (op_ == BackgroundInputOperation::kBegin) begin_.reason = "input_expired";
        else ok_ = false;
        return;
      }
      switch (op_) {
        case BackgroundInputOperation::kBegin:
          // [S] 0x58c8c op0：锁 g_inputStateMutex → BeginFocusLockedDetailed →
          // outcome 拷 +0x178 → missing 实时填充（+0x208/+0x20c）。
          // [jiaodian-batch15] 官方形:deadline 由 worker ctor 预算传入;missing
          // 实时填充(+0x208/+0x20c)——与 BeginFocusLockedDetailed 内部同源。
          begin_ = BeginFocusLockedDetailed(req_.target, deadline_);
          miss_ = DroraMissingSkyLightLive();
          break;
        case BackgroundInputOperation::kEnd:
          // [S] 0x58824 op1：EndFocusLocked(detailed=1) → ok 字节@+0x170。
          ok_ = EndFocusLocked(req_.target, true).ok;
          break;
        case BackgroundInputOperation::kEndDetailed:
          // [S] 0x58d34 op2：EndFocusLocked(detailed=1) → outcome 拷 +0x1c8。
          end_ = EndFocusLocked(req_.target, true);
          break;
        case BackgroundInputOperation::kClick: ok_ = RunClick(); break;
        case BackgroundInputOperation::kMove: ok_ = RunMove(); break;
        case BackgroundInputOperation::kScroll: ok_ = RunScroll(); break;
        case BackgroundInputOperation::kDrag: ok_ = RunDrag(); break;
        case BackgroundInputOperation::kMouseDownDetailed: RunMouseDownDetailed(); break;
        case BackgroundInputOperation::kMouseUp: ok_ = RunMouseUp(); break;
      }
    }
  }
  void OnOK() override {
    // [S] 0x59dc4：!finalized → finalized=1 + stlrb 0xbc1a2 清（在途门释放）。
    FinalizeGates();
    Napi::Env env = Env();
    switch (op_) {
      case BackgroundInputOperation::kBegin:
        deferred_.Resolve(BeginOutcomeToJs(env, begin_, req_.target, true, miss_));
        break;  // [S] 0x59dfc（detailed=1 固定）
      case BackgroundInputOperation::kEndDetailed:
        deferred_.Resolve(EndOutcomeToJs(env, end_, req_.target, true));
        break;  // [S] 0x59e38
      case BackgroundInputOperation::kMouseDownDetailed:
        // [S] 0x59e70：MouseDownOutcomeToJs(worker+0x210)（[批次25 bginput25] 扁平成员
        // mdo* 四枚收拢为 MouseDownOutcome 三字段值参——位面与官方 +0x210 同构）
        deferred_.Resolve(MouseDownOutcomeToJs(env, mdo_));
        break;
      default:
        deferred_.Resolve(Napi::Boolean::New(env, ok_));  // [S] 0x59ea0 [+0x170]
        break;
    }
  }
  void OnError(const Napi::Error &) override {
    // [S] 0x59fd0 OnError：!finalized → finalized=1 + 门清；op0 → 默认
    // BeginOutcome{ok=false, reason="worker_error"（0x5a050 字面量直填）, cps=-1}
    // resolve（非 reject——worker 异常面以 ok=false 值形态落地）；op2 → 默认
    // EndOutcome 同串；其余 resolve(false)。
    FinalizeGates();
    Napi::Env env = Env();
    if (op_ == BackgroundInputOperation::kBegin) {
      BeginFocusOutcome oc;
      oc.reason = "worker_error";
      deferred_.Resolve(BeginOutcomeToJs(env, oc, req_.target, true,
                                              MissingSkyLightSymbols{}));
    } else if (op_ == BackgroundInputOperation::kEndDetailed) {
      EndFocusOutcome oc;
      oc.reason = "worker_error";
      deferred_.Resolve(EndOutcomeToJs(env, oc, req_.target, true));
    } else if (op_ == BackgroundInputOperation::kMouseDownDetailed) {
      // [S][批次25 bginput25] 0x5a134-0x5a150：posted(+0x214)==0 → reason(+0x218)=
      // "worker_error"；posted≠0 保留已投递面；随后同一 MouseDownOutcomeToJs。
      //（旧稿此处手拼 {ok:false, delivery_state, native_status} 三键为自造形。）
      if (mdo_.posted == 0) mdo_.reason = "worker_error";
      deferred_.Resolve(MouseDownOutcomeToJs(env, mdo_));
    } else {
      deferred_.Resolve(Napi::Boolean::New(env, false));
    }
  }

 private:
  void FinalizeGates() {
    if (!finalized_) {
      finalized_ = true;
      g_bgWorkerGate.store(0, std::memory_order_release);  // [S] stlrb wzr [0xbc1a2]
    }
  }
  // ===== [批次25 bginput25] op3-8 投递体：官方 Execute 内联形（0x586cc-0x59a98）
  // 逐指令重写。公共门序：bounds 门 CGRectContainsPoint(expectedBounds, 点) →
  // ResolveMouseButton → 锁 → BeginFocusLockedDetailed（会话已 engaged → 其
  // session_busy 门即败，op 不发任何事件）→ 事件编舞（每 op 现建
  // CGEventSourceCreate(kCGEventSourceStateHIDSystemState) 源 + SkyLightPostToWindow 投递）
  // → EndFocusLocked → 结果折算。旧稿以 MouseTargetGate（bundle/window/会话命中
  // 三门）+ PostToPidMouseEventMod 前台族投递承载：门序与编舞均与官方不同（会话内
  // scroll/move/up 返回 true 且真发事件、mouseDown 伪 begin 无副作用），本批替换。 =====
  // [S] 窗内相对点（7 处内联同体：0x58e98/0x58fbc/0x590f0/0x59210/0x594b8/0x598dc）：
  // 点恰为 (-1,-1) 时原样透传，否则减 expectedBounds.origin（SkyLightPostToWindow
  // 的 pt 实参 → CGEventSetWindowLocation 窗内坐标；CGEventSetLocation 仍写全局位）。
  static CGPoint WindowRelativePoint(CGPoint p, CGRect bounds) {
    const bool sentinel = (p.x == -1.0 && p.y == -1.0);
    return sentinel ? p : CGPointMake(p.x - bounds.origin.x, p.y - bounds.origin.y);
  }
  // [S] 结果折算（0x5996c/0x597e4/0x595bc 三处同体内联）：EndFocusLocked.ok → 真；
  // 否则 reason 为空 → 假；非空则 strcmp "frontmost_changed" 或 "cursor_moved" 计真，
  // 其余（action_failed/unfocus_record_failed/session_mismatch…）计假。
  static bool EndCountsAsSuccess(const EndFocusOutcome &end) {
    if (end.ok) return true;
    const char *r = end.reason;
    if (r == nullptr) return false;
    return std::strcmp(r, "frontmost_changed") == 0 ||
           std::strcmp(r, "cursor_moved") == 0;
  }
  static int64_t SubSecondNanos(std::chrono::steady_clock::time_point now) {
    // [S] 0x589b8-0x589e0：now 纳秒数 % 1e9（msub 取余）——click 序列事件时间戳位。
    return std::chrono::duration_cast<std::chrono::nanoseconds>(now.time_since_epoch())
               .count() % 1000000000;
  }
  // [批次25 srcstate25] 勘正：BackgroundInputWorker::Execute 六个投递段（0x58730 / 0x588e8 / 0x58dfc / 0x590a0 /
  // 0x591a4 / 0x59470）官方都是 mov w0,#0x1 = HIDSystemState；bginput25 读成了 Private(-1)。事件源状态非法时
  // 窗口服务器不采信事件自带的时间戳（字段 0x3a），目标收到的是投递时刻——2026-11-25 lldb 逐字段对照坐实
  //（官方多击序列各事件同戳，我方修前异戳）。
  bool RunMouseUp() {
    // [S] op8（0x586cc-0x587ec → 0x59424/0x5996c）：bounds 门 → ResolveMouseButton →
    // 锁 → Begin → HIDSystemState(1) 源 → up 事件（CGEventCreateMouseEvent(upType, 点, button)，
    // 无 SetFlags）→ SetLocation(全局位) → SkyLightPostToWindow(e, target, 窗内点,
    // clickState=1, eventNumber=3, button, ts=0) → PublishGhostMove → End(detailed=
    // 事件是否建成)。源/事件任一未建成 → End(detailed=0) → action_failed。
    const double x = req_.x, y = req_.y;
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateMouseEvent(src, upType, CGPointMake(x, y), button);
      dispatched = e != nullptr;
      if (e != nullptr) {
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             1, 3, button, 0);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        CFRelease(e);
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  bool RunMove() {
    // [S] op4（0x59058-0x5915c → 0x5937c/0x5996c）：bounds 门 → 锁 → Begin → HIDSystemState(1) 源 →
    // kCGEventMouseMoved(5, 点, button=0) → SetFlags(0) → SetLocation →
    // SkyLightPostToWindow(0, 2, 0, 0) → 释放事件与源 → PublishGhostMove（0x59158）→
    // End(detailed=1)；源/事件未建成 → End(detailed=0)。
    const double x = req_.x, y = req_.y;
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y),
                                             kCGMouseButtonLeft);
      if (e != nullptr) {
        CGEventSetFlags(e, 0);
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             0, 2, 0, 0);
        CFRelease(e);
        CFRelease(src);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        return EndCountsAsSuccess(EndFocusLocked(req_.target, true));
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, false));
  }
  bool RunScroll() {
    // [S] op5（0x58c30-0x58c88 门 → 0x592bc-0x5941c 方向域 → 0x59444 → 0x59448-0x59528
    // → 0x59614/0x597e4）：n>100（无符号）或点出界 → ok=0；方向域 up/down/left/right
    // → wheel1/wheel2（up:+n/0、down:-n/0、left:0/-n、right:0/+n），未知名 ok=0；
    // n==0 → ok=1 不投递（0x5952c）；否则锁 → Begin → HIDSystemState(1) 源 →
    // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, wheel1, wheel2, 0)
    // → SetLocation → SkyLightPostToWindow(0, 3, 0, 0) → 释放 → PublishGhostMove →
    // End(detailed=1)。旧稿方向域外的串一律按 right 处理且无 n 域门。
    const double x = req_.x, y = req_.y;
    const int32_t n = req_.scrollCount;
    const bool inside =
        CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y));
    if (static_cast<uint32_t>(n) > 100u) return false;  // [S] cmp w25,#0x64; b.hi
    if (!inside) return false;
    int32_t wheel1 = 0, wheel2 = 0;
    if (req_.direction == "up") wheel1 = n;
    else if (req_.direction == "down") wheel1 = -n;
    else if (req_.direction == "left") wheel2 = -n;
    else if (req_.direction == "right") wheel2 = n;
    else return false;
    if (n == 0) return true;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src != nullptr) {
      CGEventRef e = CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, wheel1,
                                                    wheel2, 0);
      if (e != nullptr) {
        CGEventSetLocation(e, CGPointMake(x, y));
        SkyLightPostToWindow(e, req_.target,
                             WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                             0, 3, 0, 0);
        CFRelease(e);
        CFRelease(src);
        PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                         req_.target.windowId, req_.session);
        return EndCountsAsSuccess(EndFocusLocked(req_.target, true));
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, false));
  }
  bool RunDrag() {
    // [S] op6（0x58d7c-0x59054 → 0x598bc-0x5996c）：双点 bounds 门 → ResolveMouseButton
    // → 锁 → Begin → HIDSystemState(1) 源 → ModifierFlags → PreparedMousePair(from) → moved
    // （SetFlags(0)、(0,2,button,0)）→ PublishGhostMove(from) → down（(1,3,button,0)）
    // → 10 步线性插值 drag（t=step/10，fma；每步 SetFlags(flags) + 投递 + publish +
    // sleep 18ms）→ up 落在末步点（(1,3,button,0)）→ End(detailed = up 建成且十步
    // 全建成）。旧稿仅 moved→down→moved→up 四事件、无插值、时序族亦不同。
    const double x = req_.x, y = req_.y, x2 = req_.x2, y2 = req_.y2;
    const CGRect bounds = req_.target.expectedBounds;
    if (!CGRectContainsPoint(bounds, CGPointMake(x, y))) return false;
    if (!CGRectContainsPoint(bounds, CGPointMake(x2, y2))) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src != nullptr) {
      const uint64_t flags = ModifierFlags(req_.mods);  // [S] 0x58e0c
      PreparedMousePair pair;
      if (pair.Prepare(src, downType, upType, CGPointMake(x, y), button, flags)) {
        CGEventRef moved =
            CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y), button);
        if (moved != nullptr) {
          CGEventSetFlags(moved, 0);
          CGEventSetLocation(moved, CGPointMake(x, y));
          SkyLightPostToWindow(moved, req_.target,
                               WindowRelativePoint(CGPointMake(x, y), bounds), 0, 2,
                               button, 0);
          CFRelease(moved);
          PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                           req_.target.windowId, req_.session);
          if (pair.down != nullptr) {
            CGEventSetLocation(pair.down, CGPointMake(x, y));
            SkyLightPostToWindow(pair.down, req_.target,
                                 WindowRelativePoint(CGPointMake(x, y), bounds), 1, 3,
                                 button, 0);
          }
          const double dx = x2 - x, dy = y2 - y;
          double cx = x, cy = y;
          bool allSteps = true;
          for (uint32_t step = 1; step <= 10; step++) {
            const double t = static_cast<double>(step) / 10.0;
            const double px = std::fma(dx, t, x), py = std::fma(dy, t, y);
            CGEventRef drag =
                CGEventCreateMouseEvent(src, dragType, CGPointMake(px, py), button);
            if (drag == nullptr) {
              allSteps = false;
              break;
            }
            CGEventSetFlags(drag, static_cast<CGEventFlags>(flags));
            CGEventSetLocation(drag, CGPointMake(px, py));
            SkyLightPostToWindow(drag, req_.target,
                                 WindowRelativePoint(CGPointMake(px, py), bounds), 1, 3,
                                 button, 0);
            CFRelease(drag);
            PublishGhostMove(req_.ghostEnabled, CGPointMake(px, py), req_.target.pid,
                             req_.target.windowId, req_.session);
            std::this_thread::sleep_for(std::chrono::nanoseconds(18000000));  // [S] 0x112a880
            cx = px;
            cy = py;
          }
          if (pair.up != nullptr) {
            CGEventSetLocation(pair.up, CGPointMake(cx, cy));
            SkyLightPostToWindow(pair.up, req_.target,
                                 WindowRelativePoint(CGPointMake(cx, cy), bounds), 1, 3,
                                 button, 0);
          }
          dispatched = allSteps && pair.up != nullptr;
        }
      }
      CFRelease(src);
    }
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  bool RunClick() {
    // [S] op3（0x58870-0x58c1c → 0x596b0-0x59a98 → 0x597c8/0x597e4）：clicks∉{1,2,3}
    // （sub/cmp #2/b.hi）或点出界 → ok=0；ResolveMouseButton → 锁 → Begin → HIDSystemState(1) 源
    // → now → ModifierFlags → std::array<PreparedMousePair,4>：[0] 建在 (-1,-1)、
    // [1..clicks] 建在 (x,y)（Prepare 位 0x5893c/0x58968/0x59704/0x59738；共 clicks+1 对——[批次25 bgclick25]
    // 勘正，旧注「[1..clicks-1]」差一）→
    // 编舞：moved（SetFlags(0)、(0,2,button,ts)）→ publish → sleep 15ms → [0].down
    // （窗内点 (-1,-1)、(1,1,button,ts)）→ sleep 1ms → [0].up（(-1,-1)、(1,2)）→
    // sleep 100ms → 逐击 i=1..clicks：[i].down（(i,3)）→ sleep 1ms → [i].up（(i,3)）
    // → 未到末击再 sleep 80ms → 结束后投递标志为真时 PublishGhostClick 块（仅
    // ghostEnabled，0x596bc-0x59a74）→ End(detailed=投递标志)。
    // SkyLightPostToWindow 第 4/5 参 = clickState/eventNumber（SLEvent 字段 1/0），
    // ts = now 纳秒 % 1e9。旧稿为单对 click + 前台族 moved，无 (-1,-1) 首击对、
    // 无逐击 clickState 编舞。
    const double x = req_.x, y = req_.y;
    const int32_t clicks = req_.clicks;
    const CGRect bounds = req_.target.expectedBounds;
    const bool inside = CGRectContainsPoint(bounds, CGPointMake(x, y));
    if (static_cast<uint32_t>(clicks - 1) > 2u) return false;  // clicks∉{1,2,3}
    if (!inside) return false;
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) return false;
    if (!BeginFocusLockedDetailed(req_.target, deadline_).ok) return false;
    bool dispatched = false;
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src != nullptr) {
      const int64_t ts = SubSecondNanos(std::chrono::steady_clock::now());
      const uint64_t flags = ModifierFlags(req_.mods);
      std::array<PreparedMousePair, 4> pairs{};
      bool prepared = pairs[0].Prepare(src, downType, upType, CGPointMake(-1.0, -1.0),
                                       button, flags);
      // [批次25 bgclick25] [S] 0x58968/0x596e0-0x5973c：[1] 必建，clicks≥2 建 [2]，clicks==3 建 [3]——循环
      // i=1..clicks 逐击用 [i]。旧稿 `i < clicks` 少建一对：clicks=1 时循环首击 pairs[1] 为空 → 零事件、
      // 投递标志 false；clicks=2/3 各少一击。
      for (int32_t i = 1; prepared && i <= clicks; i++)
        prepared = pairs[i].Prepare(src, downType, upType, CGPointMake(x, y), button, flags);
      if (prepared) {
        CGEventRef moved =
            CGEventCreateMouseEvent(src, kCGEventMouseMoved, CGPointMake(x, y), button);
        if (moved != nullptr) {
          CGEventSetFlags(moved, 0);
          CGEventSetLocation(moved, CGPointMake(x, y));
          SkyLightPostToWindow(moved, req_.target,
                               WindowRelativePoint(CGPointMake(x, y), bounds), 0, 2,
                               button, ts);
          CFRelease(moved);
          PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                           req_.target.windowId, req_.session);
          std::this_thread::sleep_for(std::chrono::nanoseconds(15000000));  // [S] 0xe4e1c0
          if (pairs[0].down != nullptr) {
            CGEventSetLocation(pairs[0].down, CGPointMake(-1.0, -1.0));
            SkyLightPostToWindow(pairs[0].down, req_.target, CGPointMake(-1.0, -1.0), 1,
                                 1, button, ts);
          }
          std::this_thread::sleep_for(std::chrono::nanoseconds(1000000));  // [S] 0xf4240
          if (pairs[0].up != nullptr && pairs[0].down != nullptr) {
            CGEventSetLocation(pairs[0].up, CGPointMake(-1.0, -1.0));
            SkyLightPostToWindow(pairs[0].up, req_.target, CGPointMake(-1.0, -1.0), 1, 2,
                                 button, ts);
            std::this_thread::sleep_for(std::chrono::nanoseconds(100000000));  // [S] 0x5f5e100
            for (uint32_t i = 1;; i++) {
              const bool hasDown = pairs[i].down != nullptr;
              dispatched = hasDown;  // [sp+0x14] 投递标志
              if (hasDown) {
                CGEventSetLocation(pairs[i].down, CGPointMake(x, y));
                SkyLightPostToWindow(pairs[i].down, req_.target,
                                     WindowRelativePoint(CGPointMake(x, y), bounds), i, 3,
                                     button, ts);
              }
              // [批次25 bgclick25] [S] 0x58b7c-0x58b8c：每一击 down 之后 sleep 0xf4240 = 1ms。bginput25 旧注把这里记成
              // 80ms——80ms 的 0x4c4b400 在 up 之后（下方 0x58bec-0x58bfc）。
              std::this_thread::sleep_for(std::chrono::nanoseconds(1000000));
              if (pairs[i].up == nullptr) {
                dispatched = false;  // 0x59628：序列失败路径标志清零
                break;
              }
              CGEventSetLocation(pairs[i].up, CGPointMake(x, y));
              SkyLightPostToWindow(pairs[i].up, req_.target,
                                   WindowRelativePoint(CGPointMake(x, y), bounds), i, 3,
                                   button, ts);
              if (i >= static_cast<uint32_t>(clicks) || !hasDown) break;  // 0x58be0 cmp i,clicks；0x58be8 cbz down
              std::this_thread::sleep_for(std::chrono::nanoseconds(80000000));  // [S] 0x58bec-0x58bfc = 0x4c4b400，末击之前
            }
          }
        }
      }
      CFRelease(src);
    }
    if (dispatched)  // [S] 0x596b0-0x596c8：投递标志真且 ghostEnabled 才构造发布块
      PublishGhostClick(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                        req_.target.windowId, req_.session);
    return EndCountsAsSuccess(EndFocusLocked(req_.target, dispatched));
  }
  void RunMouseDownDetailed() {
    // [S] op7（0x59164-0x59290 → 0x59848-0x59884）：点出界或 ResolveMouseButton 败 →
    // {ok:0, posted:0, "invalid_target"}；事件源未建成 → "event_source_unavailable"
    // （0x59308）；down 事件未建成 → "event_allocation_failed"（0x59354）；锁 → Begin
    // 败 → begin.reason（空则 "begin_rejected"，0x59390-0x593b8）；否则 SetLocation →
    // SkyLightPostToWindow(1, 3, button, 0) → PublishGhostMove（0x59268，非 Click 块）
    // → End(detailed=1) → ok=End 折算，posted=1，reason = ok ? null :
    // (End.reason 空则 "post_dispatch_invariant_changed")（0x59858-0x59874）。
    // 旧稿以 bundle/window/会话命中三门伪 begin（无副作用）+ PublishGhostClick 承载。
    const double x = req_.x, y = req_.y;
    const auto fail = [this](const char *reason) {
      mdo_.ok = false;
      mdo_.posted = 0;
      mdo_.reason = reason;
    };
    if (!CGRectContainsPoint(req_.target.expectedBounds, CGPointMake(x, y))) {
      fail("invalid_target");
      return;
    }
    CGEventType downType = static_cast<CGEventType>(0),
                 upType = static_cast<CGEventType>(0),
                 dragType = static_cast<CGEventType>(0);
    CGMouseButton button = kCGMouseButtonLeft;
    if (!ResolveMouseButton(req_.button, downType, upType, dragType, button)) {
      fail("invalid_target");
      return;
    }
    CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (src == nullptr) {
      fail("event_source_unavailable");
      return;
    }
    CGEventRef down = CGEventCreateMouseEvent(src, downType, CGPointMake(x, y), button);
    if (down == nullptr) {
      CFRelease(src);
      fail("event_allocation_failed");
      return;
    }
    const BeginFocusOutcome begin = BeginFocusLockedDetailed(req_.target, deadline_);
    if (!begin.ok) {
      CFRelease(down);
      CFRelease(src);
      fail(begin.reason != nullptr ? begin.reason : "begin_rejected");
      return;
    }
    CGEventSetLocation(down, CGPointMake(x, y));
    SkyLightPostToWindow(down, req_.target,
                         WindowRelativePoint(CGPointMake(x, y), req_.target.expectedBounds),
                         1, 3, button, 0);
    PublishGhostMove(req_.ghostEnabled, CGPointMake(x, y), req_.target.pid,
                     req_.target.windowId, req_.session);
    const EndFocusOutcome end = EndFocusLocked(req_.target, true);
    CFRelease(down);
    CFRelease(src);
    mdo_.ok = EndCountsAsSuccess(end);
    mdo_.posted = 1;
    mdo_.reason = mdo_.ok ? nullptr
                         : (end.reason != nullptr ? end.reason
                                                  : "post_dispatch_invariant_changed");
  }
  Napi::Promise::Deferred deferred_;
  BackgroundInputOperation op_;
  BackgroundInputRequest req_;
  std::chrono::steady_clock::time_point deadline_;
  bool ok_ = false;             // +0x170
  BeginFocusOutcome begin_;     // +0x178
  EndFocusOutcome end_;         // +0x1c8
  MissingSkyLightSymbols miss_;   // +0x208/+0x20c
  MouseDownOutcome mdo_;        // +0x210（ok@+0x210/posted@+0x214/reason@+0x218）
  bool finalized_ = false;      // +0x220
};
// [S] QueueBackgroundInput@0x55ad4 全量骨架：ParseWindowTarget（op0-8 全体先过，
// 失败 → reject lambda "invalid_target"）→ 会话 engaged 门（0x55b88-0x55bb0；
// [批次25 bginput25] 勘正：读的是 0xbc1a1 会话 engaged 位，已置 → reject
// "session_busy"，不置位。[批次26 bgsess26] 勘正：除 op1/op2（end 族）外全体 op 都过
// 这道门，旧稿记成 op3-5）→ op 参量解析（失败 → reject "invalid_target"；各 op
// 末位可选布尔入 detailed）→ ghost 采样（enabled×2 → [+0xc0]；enabled 且
// request_session 非空 → session assign 0x56304）→ 在途门 casalb（"input_busy"）→
// new (nothrow) worker（0x228；分配失败 → 门清 + "worker_queue_failed" 0x565f4）→
// napi_create_promise → Queue → promise。reject lambda（0x56e30）：op0 → 12 键默认
// BeginOutcome（reason；detailed=ParseWindowTarget 结果、missing 恒零）；op2 → 9 键
// 默认（同位）；op7 → MouseDownOutcome{ok:0, posted:0, reason}；其余
// resolve(false)。
static Napi::Value QueueBackgroundInput(const Napi::CallbackInfo &info,
                                        BackgroundInputOperation op) {
  Napi::Env env = info.Env();
  BackgroundInputRequest req;
  bool parsed = false;  // ParseWindowTarget 结果（lambda 捕获其地址）
  auto reject = [&](const char *reason) {
    // [批次25 bginput25] [S] lambda 四支各自建 promise（napi_create_promise 站
    // 0x56eb4/0x56f84/0x57064/0x570f0）——官方不在函数入口预建；旧稿入口即
    // Deferred::New 再按引用捕获（多出一次 create_promise/引用登记）。
    Napi::Promise::Deferred d = Napi::Promise::Deferred::New(env);
    // [批次25 bginput25] [S] lambda 四个捕获 = &op、&info、&target、&parsed（闭包
    // 0x55b64-0x55b80：[+0x18] = sp+0x14f 即 ParseWindowTarget 结果字节）；体内
    // 0x56e64 ldp x20,x8,[x0,#0x10]; ldrb w21,[x8] → 序列化的 detailed 位 = **解析
    // 结果**，与 argv[4] 的 detailed 无关：invalid_target（解析失败）→ 三键为
    // 0/null；session_busy/input_busy/worker_queue_failed（解析已成功）→
    // pid/window_id/expected_bounds 取目标值。旧稿对 op0/op2 硬编码 false，
    // 使后三类 reject 的三键恒 0（[E] 并发探针：官方取目标值）。
    if (op == BackgroundInputOperation::kBegin) {
      BeginFocusOutcome oc;
      oc.reason = reason;
      d.Resolve(BeginOutcomeToJs(env, oc, req.target, parsed,
                                      MissingSkyLightSymbols{}));
    } else if (op == BackgroundInputOperation::kEndDetailed) {
      EndFocusOutcome oc;
      oc.reason = reason;
      d.Resolve(EndOutcomeToJs(env, oc, req.target, parsed));
    } else if (op == BackgroundInputOperation::kMouseDownDetailed) {
      d.Resolve(MouseDownOutcomeToJs(env, MouseDownOutcome{false, 0, reason}));
    } else {
      d.Resolve(Napi::Boolean::New(env, false));
    }
    return d.Promise();
  };
  // —— ParseWindowTarget（全 op 共用，0x55b68；结果字节 @sp+0x14f 供 reject lambda）——
  parsed = ParseWindowTarget(info, 0, req.target);
  if (!parsed) return reject("invalid_target");
  // —— 会话 engaged 门（0x55b88-0x55bb0）：sub w8,op,#3; cmn w8,#3; b.hi 跳过 —— w8 = op-3
  //    与 -3 做无符号比较，「大于 0xFFFFFFFD」即 op-3 ∈ {-2,-1}，只有 op1（kEnd）、op2（kEndDetailed）
  //    跳过；其余 op0（kBegin）与 op3-8 会话已置位即 reject "session_busy"（读 0xbc1a1 engaged
  //    位，不置位）。
  //    [批次26 bgsess26] 勘正：旧稿只给 op3-5 设门（把这条范围判断读成「op ≥ 3」）——op7 mouseDown
  //    在会话内进了 worker、以 invalid_target 失败，官方是入口即拒 session_busy（矩阵
  //    bg/session-mouseDownUp 四轮 stable）；op0 的第二次 begin 原先在 worker 内 BeginFocusLocked
  //    的门 2 拒绝，值面相同，本批一并挪到入口与官方同位。
  if (op != BackgroundInputOperation::kEnd && op != BackgroundInputOperation::kEndDetailed &&
      BgInputSessionEngaged())
    return reject("session_busy");
  // —— op 参量解析（沿各入口 [E] 探针门面逐门保留）——
  bool parseOk = true;
  switch (op) {
    case BackgroundInputOperation::kBegin:
    case BackgroundInputOperation::kEnd:
    case BackgroundInputOperation::kEndDetailed:
      // [S] 0x55c80-0x562b8：argc≥5 且 arg4 typeof boolean → 取值；否则缺省
      // false（非布尔不拒）。
      req.detailed = info.Length() > 4 && info[4].IsBoolean()
                         ? info[4].As<Napi::Boolean>().Value() : false;
      break;
    case BackgroundInputOperation::kClick:
      // [S] 0x56114-0x562b8：argc≥9；argv4/5 number（x/y）、argv6 string（button）、
      // argv7 number（clicks=Int32Value）；argv8 可选 string（modifiers；非串=空串，
      // 0x567a8）；argv9 可选 boolean（detailed，0x567d4-0x567e4）。
      parseOk = info.Length() >= 9 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgString(info, 6) && IsArgNumber(info, 7);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.button = info[6].As<Napi::String>().Utf8Value();
        req.clicks = info[7].As<Napi::Number>().Int32Value();
        if (info[8].IsString()) req.mods = info[8].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 9 && info[9].IsBoolean()
                           ? info[9].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kMove:
      // [S] 0x55e94-0x55f4c：argc≥6；argv4/5 number；argc≥7 且 argv6 boolean →
      // 取值（op4 可选 detailed 位）。
      parseOk = info.Length() >= 6 && IsArgNumber(info, 4) && IsArgNumber(info, 5);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.detailed = info.Length() > 6 && info[6].IsBoolean()
                           ? info[6].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kScroll:
      // [S] 0x55fc0-0x56110：argc≥8；argv4/5/6 number（x/y/滚动格数=Int32Value
      // 0x56088）、argv7 string（方向）；argv8 可选 boolean（detailed，0x560d0）。
      parseOk = info.Length() >= 8 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgNumber(info, 6) && IsArgString(info, 7);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.scrollCount = info[6].As<Napi::Number>().Int32Value();
        req.direction = info[7].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 8 && info[8].IsBoolean()
                           ? info[8].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kDrag:
      // [S] 0x55d08-0x55e84：argc≥10；argv4-7 number（from/to）、argv8 string
      // （button）、argv9 可选 string（modifiers；非串=空串 0x56818）、argv10 可选
      // boolean（detailed，0x56844-0x56854）。
      parseOk = info.Length() >= 10 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgNumber(info, 6) && IsArgNumber(info, 7) && IsArgString(info, 8);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.x2 = info[6].As<Napi::Number>().DoubleValue();
        req.y2 = info[7].As<Napi::Number>().DoubleValue();
        req.button = info[8].As<Napi::String>().Utf8Value();
        if (info[9].IsString()) req.mods = info[9].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 10 && info[10].IsBoolean()
                           ? info[10].As<Napi::Boolean>().Value() : false;
      }
      break;
    case BackgroundInputOperation::kMouseDownDetailed:
    case BackgroundInputOperation::kMouseUp:
      // [S] 0x55f54-0x566c0（op7/8 共 parse）：argc≥7；argv4/5 number（x/y）、
      // argv6 string（button）；argv7 可选 boolean（detailed，0x566c4-0x566d4）。
      parseOk = info.Length() >= 7 && IsArgNumber(info, 4) && IsArgNumber(info, 5) &&
                IsArgString(info, 6);
      if (parseOk) {
        req.x = info[4].As<Napi::Number>().DoubleValue();
        req.y = info[5].As<Napi::Number>().DoubleValue();
        req.button = info[6].As<Napi::String>().Utf8Value();
        req.detailed = info.Length() > 7 && info[7].IsBoolean()
                           ? info[7].As<Napi::Boolean>().Value() : false;
      }
      break;
  }
  if (!parseOk) return reject("invalid_target");
  // —— ghost 采样（0x562e0-0x56308）——
  req.ghostEnabled = ghost_cursor_enabled();
  if (req.ghostEnabled && !ghost_cursor_request_session().empty())
    req.session = ghost_cursor_request_session();
  // —— 在途门（0x5631c casalb 0xbc1a2 → "input_busy"）——
  {
    uint8_t expected = 0;
    if (!g_bgWorkerGate.compare_exchange_strong(expected, 1))
      return reject("input_busy");
  }
  // —— new (nothrow) worker（分配失败 → 门清+worker_queue_failed 0x565f4）——
  BackgroundInputWorker *worker =
      new (std::nothrow) BackgroundInputWorker(env, op, req);
  if (worker == nullptr) {
    g_bgWorkerGate.store(0, std::memory_order_release);
    return reject("worker_queue_failed");
  }
  Napi::Value promise = worker->Promise();
  worker->Queue();  // [S] napi_queue_async_work（失败面官方 delete worker 后 reject
                    // "worker_queue_failed" 0x565cc——napi 面失败不可达 [I]）
  return promise;
}
Napi::Value BeginBackgroundWindowInput(const Napi::CallbackInfo &info) {
  // [S] 批次 10：官方 0x533f4 尾跳 LegacyBackgroundInputRejected@0x53694
  //（napi_get_boolean(false) 直返）——恒 false，无任何参数解析/会话副作用。
  // 旧实现借 DetailedCore 的 ok 值（合法目标会真实建会话）失真。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方 0x533f4 尾跳形收口
}
Napi::Value BeginBackgroundWindowInputDetailed(const Napi::CallbackInfo &info) {
  // [S] 0x533fc-0x534a8 sync stub：ParseWindowTarget 门控——成功 →
  // {12 键, ok:false, reason:async_required, pid/window_id/expected_bounds=目标值
  //（detailed=parse 结果 0x53444 mov x3,x0）}；失败 → {12 键,
  // reason:invalid_target, pid:0, window_id:0, expected_bounds:null}；
  // MissingSkyLightSymbols 恒零（0x53494 strb wzr/str wzr）；恒不建会话。
  Napi::Env env = info.Env();
  WindowTarget target;
  const bool parsed = ParseWindowTarget(info, 0, target);
  BeginFocusOutcome oc;  // ok=false/cps=-1/optional 空/reason 由 csel 定
  oc.reason = parsed ? "async_required" : "invalid_target";  // [S] 0x53484 csel
  return BeginOutcomeToJs(env, oc, target, parsed, MissingSkyLightSymbols{});
}
Napi::Value BeginBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53548 = QueueBackgroundInput(op=0)：parse 失败 → reject lambda
  //（0x56e30）resolve 12 键 invalid_target（detailed=false，pid:0，
  // missing 恒零 0x56ef8-0x56f04）；成功 → worker 语义（BeginFocusLockedDetailed
  // 全门序，detailed=1，missing 实时）。预算=2s（0x5647c 0x77359400ns）。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；官方 Execute 真线程承载落地（OnOK 序列化））。
  return QueueBackgroundInput(info, BackgroundInputOperation::kBegin);
}
Napi::Value EndBackgroundWindowInput(const Napi::CallbackInfo &info) {
  // [S] 批次 10：官方 0x53510 尾跳 LegacyBackgroundInputRejected——恒 false。
  // 旧实现 had 会话语义（end 即清）失真。
  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方 0x53510 尾跳形收口
}
Napi::Value EndBackgroundWindowInputAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53550 = QueueBackgroundInput(op=1)：parse 失败 → promise(false)
  //（reject lambda 默认支 0x570dc）；成功 → EndFocusLocked(detailed=false)
  // → OnOK 以 worker+0x170 字节（初值 0，action_failed 面一致）resolve bool。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；官方 Execute 真线程承载落地（OnOK 序列化））。
  return QueueBackgroundInput(info, BackgroundInputOperation::kEnd);
}
Napi::Value EndBackgroundWindowInputDetailedAsync(const Napi::CallbackInfo &info) {
  // [S] 0x53558 = QueueBackgroundInput(op=2)：parse 失败 → resolve 9 键
  // invalid_target（detailed=false）；成功 → EndFocusLocked(detailed=1)。
  // [批次 c2-deep-batch12] 改接真 worker 线程面（parse/门面沿旧内联
  // [E] 值语义平移至 QueueBackgroundInput；官方 Execute 真线程承载落地（OnOK 序列化））。
  return QueueBackgroundInput(info, BackgroundInputOperation::kEndDetailed);
}
// [duotu19-步2] 发布链 bg 段（官方 background_input_macos.mm 归属 0x5c884/0x5cc74——worker Execute 消费；ghost_cursor_move_to_target_session 等 C-ABI面跨 TU 调用=官方同构缝）
// [S] PublishGhostMove@0x5c884：enabled 门（0x5c898 cbz w0 秒退）→ 串拷贝（SSO/
// __init_copy_ctor_external）→ NSConcreteStackBlock（CGPoint@+0x20、kind/j@+0x48、
// 串@+0x30）→ dispatch_async(main)。块体（0x5ca64）：c_str()（空串→NULL csel）
// → ghost_cursor_move_to_target_session(x,y,kind,j,trusted=1)。PublishGhostClick
// （块体 0x5cc74 同构尾跳 click_ripple_target_session；外层函数体官方内联于
// Execute 0x59a20 块构造，本仓独立承载）。node 宿主主队列无泵=块死信
// （BeginGroupIdleFade 同族有意分歧）——代码全量写出+[I]。
__attribute__((used))  // [batch19 gu-cabi] 官方 t 外联形态（0x5c884/324B，ledger global-exempt 收口——used 防内联消隐，xuming-batch13 EnsureAppKitPump 先例；调用点零变）
static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,
                             const std::string &session) {
  if (!enabled) return;
  const std::string copy(session);
  // [S][gongren-batch14] 官方块布局（0x5ca64 体系载 ldp d0,d1,[+0x20]；helper
  // ___copy_helper_block_ea8_48c67@0x5cab0 ldur q0,[x1,#0x30]）：CGPoint@+0x20
  // （16B POD）、const string@+0x30（0x5ca90 ldr [#0x38] 长串/0x5cacc __init_
  // copy_ctor_external）、kind/j@+0x48。块体先取 x/y 再取串 → 捕获序 pt→copy→
  // kind/j（clang 块捕获按体内首用序），本仓同序（旧稿串首用=+0x20 起）。
  dispatch_async(dispatch_get_main_queue(), ^{
    const double x = pt.x, y = pt.y;  // [S] 首用序：pt 先于 copy
    const char *s = copy.empty() ? nullptr : copy.c_str();  // [S] 0x5ca80 csel
    ghost_cursor_move_to_target_session(x, y, kind, j, true, s);
  });
}
static void PublishGhostClick(bool enabled, CGPoint pt, int32_t kind, uint32_t j,
                              const std::string &session) {
  if (!enabled) return;
  const std::string copy(session);
  // [S][gongren-batch14] 官方块 0x5cc74 同构（PublishGhostClick 外层内联于 Execute，
  // 块布局与 move 块相同 → helper 同名折叠）；捕获序 pt→copy→kind/j 同上。
  dispatch_async(dispatch_get_main_queue(), ^{
    const double x = pt.x, y = pt.y;
    const char *s = copy.empty() ? nullptr : copy.c_str();
    ghost_cursor_click_ripple_target_session(x, y, kind, j, true, s);
  });
}
}  // namespace [b21-f1-ns-migrate] bg 域匿名 ns 闭合（bg_tail 区
// ZCodePost/SetCps/ms_since/RegisterBackgroundInput=官方 T 形留全局）
// —— 6 批（2026-11-21）T 级导出对齐：ZCodePostKeyboardEventToWindow@0x525f8 ——
// [S] 官方 nm T 符号（外部链接），被 QueuePressKeyToPid lambda（0x496d8/0x4978c/
// 0x49870/0x49920/0x496a0 等 5 bl 点）跨编译单元调用。旧自建为匿名 ns 内 t 符号
// （ZCodePostKeyboardEventToWindowEq）——JS 导出面一致、本批补 C++ 链接器符号面。
bool ZCodePostKeyboardEventToWindow(CGEventRef e, int32_t pid, uint32_t windowId) {
  return ZCodePostKeyboardEventToWindowImpl(e, pid, windowId);
}
// —— 5i-10 官方导出 C 符号（ax_native.node T 表：0x52580）——
// —— 6 批（2026-11-21）T 级导出对齐：SetCpsActivationDisabled@0x52784 ——
// [S] 官方 nm T 符号（NAPI wrapper 外部链接；stlrb 落点 0xbc1a0=Enforce 门，
// 批次 5i-3 已消费）。旧自建为匿名 ns 内 Mac_setCpsActivationDisabled（t 符号）。
Napi::Value SetCpsActivationDisabled(const Napi::CallbackInfo &info) {
  return Mac_setCpsActivationDisabled(info);
}
extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid) {
  const int32_t ledgerPid = g_focusLedgerPid.load(std::memory_order_acquire);
  if (ledgerPid != pid) return -1;
  const int64_t endMs = g_focusLedgerEndMs.load(std::memory_order_acquire);
  if (endMs == 0) return -1;
  const int64_t nowMs = std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count();
  return nowMs - endMs;
}
// —— xuming-batch13：官方 RegisterBackgroundInput（T 符号）注册 helper ——
// [S] 官方 RegisterBackgroundInput@0x52a04（Init 0x5258 调用；setCpsActivationDisabled 起头 19 键，反汇编 cstring 序逐键）。
void RegisterBackgroundInput(Napi::Object exports) {
  Napi::Env env = exports.Env();
  exports.Set("setCpsActivationDisabled", Napi::Function::New(env, SetCpsActivationDisabled, "setCpsActivationDisabled"));
  exports.Set("beginBackgroundWindowInput", Napi::Function::New(env, BeginBackgroundWindowInput, "beginBackgroundWindowInput"));
  exports.Set("beginBackgroundWindowInputDetailed", Napi::Function::New(env, BeginBackgroundWindowInputDetailed, "beginBackgroundWindowInputDetailed"));
  exports.Set("endBackgroundWindowInput", Napi::Function::New(env, EndBackgroundWindowInput, "endBackgroundWindowInput"));
  exports.Set("clickToWindow", Napi::Function::New(env, ClickToWindow, "clickToWindow"));
  exports.Set("moveToWindow", Napi::Function::New(env, MoveToWindow, "moveToWindow"));
  exports.Set("scrollToWindow", Napi::Function::New(env, ScrollToWindow, "scrollToWindow"));
  exports.Set("dragToWindow", Napi::Function::New(env, DragToWindow, "dragToWindow"));
  exports.Set("mouseDownToWindow", Napi::Function::New(env, MouseDownToWindow, "mouseDownToWindow"));
  exports.Set("mouseUpToWindow", Napi::Function::New(env, MouseUpToWindow, "mouseUpToWindow"));
  exports.Set("beginBackgroundWindowInputDetailedAsync", Napi::Function::New(env, BeginBackgroundWindowInputDetailedAsync, "beginBackgroundWindowInputDetailedAsync"));
  exports.Set("endBackgroundWindowInputAsync", Napi::Function::New(env, EndBackgroundWindowInputAsync, "endBackgroundWindowInputAsync"));
  exports.Set("endBackgroundWindowInputDetailedAsync", Napi::Function::New(env, EndBackgroundWindowInputDetailedAsync, "endBackgroundWindowInputDetailedAsync"));
  exports.Set("clickToWindowAsync", Napi::Function::New(env, ClickToWindowAsync, "clickToWindowAsync"));
  exports.Set("moveToWindowAsync", Napi::Function::New(env, MoveToWindowAsync, "moveToWindowAsync"));
  exports.Set("scrollToWindowAsync", Napi::Function::New(env, ScrollToWindowAsync, "scrollToWindowAsync"));
  exports.Set("dragToWindowAsync", Napi::Function::New(env, DragToWindowAsync, "dragToWindowAsync"));
  exports.Set("mouseDownToWindowDetailedAsync", Napi::Function::New(env, MouseDownToWindowDetailedAsync, "mouseDownToWindowDetailedAsync"));
  exports.Set("mouseUpToWindowAsync", Napi::Function::New(env, MouseUpToWindowAsync, "mouseUpToWindowAsync"));
}
