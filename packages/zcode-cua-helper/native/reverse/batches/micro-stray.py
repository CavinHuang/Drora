#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""微分歧与杂散终结（micro-stray）批次补丁：读生成器 → assert 锚 → 替换/插入 → 写回。

域范围（官方 ax_native.node 3.18.2 发行物，sha256 a468e3b1…c27cb5d，逐地址取证见
batches/micro-stray.md）：
  S1 LiveFrontmostPid：Carbon GetFrontProcess/GetProcessPID 主路径 + NSWorkspace
     回落（官方 0x288d8 双腿；补 U _GetFrontProcess/_GetProcessPID）
  S2 AxStdString → 官方 CFStringToStd@0x2b774 全函数形态：CFStringGetBytes +
     len/maxBytes 双 0x40000 钳 + (maxBytes|7)+1 缓冲（补 U _CFStringGetBytes）
  S3 per-pid 捕获互斥：unordered_map<int,shared_ptr<timed_mutex>>（0xbc070）+
     unique_lock.try_lock_until(deadline)（0x2e7cc；补 U timed_mutex C1/D1/unlock）
  S4 clickAtPoint flags 官方序：ParseModifierFlags 非零短路 / 空串恒 0 / 缺参取
     CGEventSourceFlagsState(0)&0x9e0000 实况五位（0x1a7a0-0x1a80c；补 U 符号）
  S5 chord 逐修饰键注入序列（QueuePressKeyToPid lambda 0x49410-0x49a68）：前向
     down 累进 flags + 终键 tap 全 flags + 倒序 up 递减 flags + 尾部 20ms pacing
  S6 异步 worker nothrow new 契约（官方 16 站点族：__ZnwmRKSt9nothrow_t）——
     captureAppAsync/openApplicationInBackgroundAsync/applicationIconPngAsync 三点
  S7 axh-N 计数 to_string(u64)（官方 StoreToken@0x38620 全局 u64 计数器 0xbbe90）
  S8 parentProcessPid sysctl KERN_PROC_PID 全量（官方 0x1fa8-0x200c；补 U _sysctl）
  S9 ViaSC 块 weak 捕获 + lock（官方 0x40050-0x40080；补 U __shared_weak_count4lock）
  S10 BeginFocusLockedDetailed 信任门换官方裸 AXIsProcessTrusted（0x5a330；补 U）

用法：python3 batches/micro-stray.py [生成器路径]（缺省 ../generate-mac-rebuilt.py）
退出码非 0 = 锚未命中（stderr 打印锚序号与头部）。本补丁不触碰真生成器（/tmp 演练）。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_TARGET = os.path.join(HERE, "..", "generate-mac-rebuilt.py")

PATCHES = [
 {
  "id": "S1-frontmost-carbon",
  "old": """// [S] FrontmostPid@0x5aee4：frontmostApplication pid；nil → 0（非 -1）。
static int32_t FocusFrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}""",
  "new": """// [S] LiveFrontmostPid@0x288d8 全函数（批次 7 micro-stray S1 补 Carbon 主路径，
// 官方双腿）：GetFrontProcess(&psn)（0x288f8）≠noErr → NSWorkspace 回落；==noErr →
// GetProcessPID(&psn,&pid)（0x2894c）≠noErr 或 pid≤0（0x28958 cmp/b.le）→ 同回落；
// 否则直返 Carbon pid（0x28960）。回落段=sharedWorkspace.frontmostApplication
// （0x28900-0x28978，retainAutoreleasedReturnValue 链；nil→0）。旧实现仅 NSWorkspace
// 单腿——U 符号 _GetFrontProcess/_GetProcessPID 按官方符号表补。常态下两腿同值
// （Carbon 前台 PSN 与 frontmostApplication 一致），[E] 差异面不可构造。
static int32_t FocusFrontmostPid() {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  ProcessSerialNumber psn = {0, 0};
  int32_t carbonPid = 0;
  if (GetFrontProcess(&psn) == noErr &&           // [S] 0x288f8（cbz w0 → 主路径）
      GetProcessPID(&psn, &carbonPid) == noErr && // [S] 0x2894c（cbnz w0 → 回落）
      carbonPid > 0)                              // [S] 0x28958（b.le → 回落）
    return carbonPid;                             // [S] 0x28960 主路径直返
#pragma clang diagnostic pop
  @autoreleasepool {                              // [S] 0x28900 回落腿
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}""",
 },
 {
  "id": "S2-cfstring-getbytes",
  "old": """static std::string AxStdString(CFStringRef s) {
  if (s == nullptr) return "";
  const char *p = CFStringGetCStringPtr(s, kCFStringEncodingUTF8);
  if (p != nullptr) return p;
  // 修复（2026-11-20 全 JSON 对照实证）：固定 1024 缓冲对超长串（iTerm AXTextArea
  // 滚动全文 ~50K）CFStringGetCString 必败→返回空串，官方输出全文——动态扩缓冲
  CFIndex need = CFStringGetMaximumSizeForEncoding(CFStringGetLength(s), kCFStringEncodingUTF8) + 1;
  if (need < 1024) need = 1024;
  std::string out;
  out.resize((size_t)need);
  if (CFStringGetCString(s, &out[0], need, kCFStringEncodingUTF8)) {
    out.resize(strlen(out.c_str()));
    return out;
  }
  return "";
}""",
  "new": """static std::string AxStdString(CFStringRef s) {
  // [S] 官方 CFStringToStd@0x2b774 全函数逐块（批次 7 micro-stray S2，补 U 符号
  // _CFStringGetBytes；旧实现 CFStringGetCStringPtr/CFStringGetCString 双段改官方
  // 单段形态）：
  //  null → 空串（0x2b790 cbz → SSO 空返回）；
  //  len=CFStringGetLength（0x2b79c），len 钳 0x40000=262144（0x2b7a0-0x2b7a8
  //  csel lt——超长输入按官方截断）；
  //  maxBytes=CFStringGetMaximumSizeForEncoding(len,UTF8)（0x2b7b8）同钳 0x40000
  //  （0x2b7bc-0x2b7c0 csel）；≤1 → 空串（0x2b7c4 cmp #0x1 csinc——0/1 字节无内容）；
  //  缓冲：maxBytes<0x18 走 SSO 23B（0x2b7cc b.ge 0x2b800 分岔），否则堆
  //  (maxBytes|7)+1（0x2b800-0x2b814 csinc——libc++ 容量推荐式，worst-case 字节
  //  数全覆盖不截断多字节；2026-11-20 iTerm AXTextArea 50165B 全文行为保持）；
  //  CFStringGetBytes(s, range(0,len), UTF8, lossByte=0, false, buf, cap, &used)
  //  （0x2b858-0x2b874 六参逐寄存器）；resize(used>0?used:0)（0x2b87c-0x2b888
  //  bic x1,x8,x8,asr#63——负/0 归 0）。
  if (s == nullptr) return "";
  const CFIndex len = CFStringGetLength(s);
  const CFIndex clampedLen = len < 0x40000 ? len : 0x40000;  // [S] 0x2b7a4 csel
  if (clampedLen <= 0) return "";
  const CFIndex maxBytes = CFStringGetMaximumSizeForEncoding(clampedLen, kCFStringEncodingUTF8);
  const CFIndex byteCapRaw = maxBytes < 0x40000 ? maxBytes : 0x40000;  // [S] 0x2b7bc csel
  if (byteCapRaw <= 1) return "";  // [S] 0x2b7c4 csinc（≤1 字节 → 空）
  std::string out((size_t)((byteCapRaw | 7) + 1), '\\0');  // [S] 0x2b800 容量式
  CFIndex used = 0;
  CFStringGetBytes(s, CFRangeMake(0, clampedLen), kCFStringEncodingUTF8, 0, false,
                   (UInt8 *)&out[0], (CFIndex)out.size(), &used);  // [S] 0x2b874
  out.resize(used > 0 ? (size_t)used : 0);  // [S] 0x2b87c bic
  return out;
}""",
 },
 {
  "id": "S3-capture-timed-mutex-globals",
  "old": """static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid, uint32_t requestedWindowId) {""",
  "new": """// [S+二进制] per-pid 捕获互斥表（批次 7 micro-stray S3，官方 CollectCaptureAppSnapshot
// 0x2e6f8-0x2e7bc）：全局 mutex（0xbb000+0xb80）护 unordered_map<int32_t,
// shared_ptr<timed_mutex>>（0xbc000+0x70）；键缺失即 make_shared（0x2e728
// __emplace_unique_key_args / 0x2e738-0x2e760 0x90 控制块+timed_mutex ctor）。
// 官方符号表配套 t 符号：unordered_map<int,shared_ptr<timed_mutex>>::~unordered_map
// @0x1688、try_lock_until<steady_clock> 实例化 @0x37314、__shared_ptr_emplace dtor
// 族 @0x372d0-0x37310（全局表析构链）。本重建 capture 链单线程同步执行——恒即得锁，
// 行为面不变 [I]；符号/结构面按官方符号表补。
static std::mutex g_captureMutexTableLock;                      // [S] 0xbb000+0xb80
static std::unordered_map<int32_t, std::shared_ptr<std::timed_mutex>>
    g_captureMutexByPid;                                        // [S] 0xbc000+0x70

static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid, uint32_t requestedWindowId) {""",
 },
 {
  "id": "S3-capture-timed-mutex-lock",
  "old": """  DroraDiagSetPhase(2);
  DroraDiagSetOp(1);
  // [S] 杂散收口 S3 补齐：phase=3 accessibility_check + op=2 trust_probe（官方
  // 0x2e7f4/0x2e7fc——捕获互斥段后的信任探测位）
  DroraDiagSetPhase(3);
  DroraDiagSetOp(2);""",
  "new": """  DroraDiagSetPhase(2);
  DroraDiagSetOp(1);
  // [S+二进制] micro-stray S3：per-pid 捕获互斥获取（官方 0x2e6f8-0x2e7e4）——
  // 表锁内 emplace/缺省建（0x2e728/0x2e738-0x2e760），表锁即释（0x2e7bc unlock）；
  // unique_lock.try_lock_until(deadline)（0x2e7cc bl t 0x37314——steady_clock
  // 纳秒实例化）失败 → 0x2ea20 超时空快照路径；成功后 now()≥deadline 复验（0x2e7dc
  // cmp b.ge 0x2ea20）同走超时。官方 unique_lock 构造=引用互斥而不持有（defer_lock
  // 形态——否则 try_lock_until 自死锁 "already locked"）；空互斥引用 → libc++
  // unique_lock::try_lock_until 抛 system_error(EPERM,"unique_lock::try_lock_until:
  // references null mutex")（0x2f7c8 __throw_system_error——官方防御位，make_shared
  // 失败不可达 [I]；本仓 -fno-exceptions 下同位为 abort）。
  // 持有至全部出口（官方 unlock 4 点 0x2f72c/0x2f89c/0x2f950/0x2f9a8——本重建以
  // unique_lock RAII 析构同形覆盖全部 return）。
  std::shared_ptr<std::timed_mutex> capMutex;
  {
    std::lock_guard<std::mutex> tbl(g_captureMutexTableLock);  // [S] 0x2e700 lock
    std::shared_ptr<std::timed_mutex> &slot = g_captureMutexByPid[pid];
    if (slot == nullptr) slot = std::make_shared<std::timed_mutex>();  // [S] 0x2e738
    capMutex = slot;
  }  // [S] 0x2e7bc 表锁 unlock
  std::unique_lock<std::timed_mutex> captureLock;  // [S] 0x2e7c0 cbz x19 → 空锁防御位
  if (capMutex != nullptr)
    captureLock = std::unique_lock<std::timed_mutex>(*capMutex, std::defer_lock);
  if (!captureLock.try_lock_until(deadline) ||  // [S] 0x2e7cc；空锁同官方 system_error 位
      std::chrono::steady_clock::now() >= deadline)
    return env.Null();  // [S] 0x2ea20/0x2e7e4 超时 → null 快照（与入口闸同形）
  // [S] 杂散收口 S3 补齐：phase=3 accessibility_check + op=2 trust_probe（官方
  // 0x2e7f4/0x2e7fc——捕获互斥段后的信任探测位）
  DroraDiagSetPhase(3);
  DroraDiagSetOp(2);""",
 },
 {
  "id": "S4-clickatpoint-liveflags",
  "old": """  // [S] modifiers 走官方 ModifierFlags 子串搜索（MouseModifierFlags，0x5c464 反汇编）：
  // 任意串永不失败（"cmdx" 也命中 cmd 位），非字符串忽略。
  CGEventFlags flags = 0;
  if (info.Length() > 4 && info[4].IsString())
    flags = (CGEventFlags)MouseModifierFlags(info[4].As<Napi::String>().Utf8Value());
  CGPoint pt = CGPointMake(x, y);""",
  "new": """  // [S] 官方 flags 解析序（ClickAtPoint 0x1a7a0-0x1a80c，批次 7 micro-stray S4）：
  //  ParseModifierFlags(第5参)（0x1a7a0，本仓 MouseModifierFlags=0x5c464 同构子串
  //  搜索）结果非零 → 直接用解析位（0x1a7a8 cbnz 短路）；结果为 0 时二分：
  //  第5参串非空（0x1a7ac-0x1a7c0 size 判）→ 恒 0 不回落（0x1a7c4 mov x23,#0）；
  //  第5参缺/空串 → 取实况修饰键 CGEventSourceFlagsState(0)&0x9e0000（0x1a800-0x1a80c
  //  ——kCGEventSourceStateCombinedSessionState，0x9e0000=fn|cmd|alt|ctrl|shift 五位
  //  掩码，U 符号 _CGEventSourceFlagsState 补）。注入保真：无 modifiers 参时点击
  //  事件携带用户实况按住的修饰键（每个 down/up 事件 SetFlags，非零时 0x1a92c
  //  cbz 跳过——PostMouseEvent flags!=0 门同形）。
  CGEventFlags flags = 0;
  {
    const bool hasModArg = info.Length() > 4 && info[4].IsString();
    const std::string modStr =
        hasModArg ? info[4].As<Napi::String>().Utf8Value() : std::string();
    const uint64_t parsed = hasModArg ? MouseModifierFlags(modStr) : 0;
    if (parsed != 0)
      flags = (CGEventFlags)parsed;  // [S] 0x1a7a4+0x1a7a8 非零短路
    else if (modStr.empty())
      flags = (CGEventFlags)(CGEventSourceFlagsState(
          (CGEventSourceStateID)kCGEventSourceStateCombinedSessionState) & 0x9e0000);  // [S] 0x1a80c（w0=0）
    // else：非空串解析为 0 → 恒 0（0x1a7c4）
  }
  CGPoint pt = CGPointMake(x, y);""",
 },
 {
  "id": "S5-parsekeychord-tokens",
  "old": """static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift) {
  // [S] ParseKeyChord(string)；[E] '+' 分割、token 前后空白 trim、空 token 跳过、
  // 修饰键任意数量/可重复/位置任意、非修饰键 token 至多 1 个、任一 token 不可解析→false、
  // 全空（""/"++"）→false（纯修饰 "cmd+shift"/"cmd+"→true）。
  keycode = 0; mods = 0; needShift = false;""",
  "new": """static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift,
                          std::vector<std::pair<std::string, uint32_t>> *modTokensOut = nullptr,
                          std::string *finalKeyOut = nullptr) {
  // [S] ParseKeyChord(string)；[E] '+' 分割、token 前后空白 trim、空 token 跳过、
  // 修饰键任意数量/可重复/位置任意、非修饰键 token 至多 1 个、任一 token 不可解析→false、
  // 全空（""/"++"）→false（纯修饰 "cmd+shift"/"cmd+"→true）。
  // [S] micro-stray S5 可选出参：官方 ParseKeyChord 返回 token vector（0x48884），
  // 组合在 QueuePressKeyToPid lambda（0x49410）——本重建以 modTokensOut/finalKeyOut
  // 承载同款逐 token 序（归一化后 token 原文入列，供逐修饰键注入序列消费）。
  keycode = 0; mods = 0; needShift = false;""",
 },
 {
  "id": "S5-parsekeychord-collect",
  "old": """      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
      anyToken = true;
      if (isMod) {
        mods |= modBit;
      } else if (haveKey) {
        return false;
      } else {
        haveKey = true; keycode = kc; if (ns) needShift = true;
      }""",
  "new": """      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
      anyToken = true;
      if (isMod) {
        mods |= modBit;
        if (modTokensOut != nullptr) modTokensOut->emplace_back(tok, modBit);  // [S] S5
      } else if (haveKey) {
        return false;
      } else {
        haveKey = true; keycode = kc; if (ns) needShift = true;
        if (finalKeyOut != nullptr) *finalKeyOut = tok;  // [S] S5
      }""",
 },
 {
  "id": "S5-postkeychord-official",
  "old": """static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,
                                 uint32_t windowId) {""",
  "new": """// [S+二进制] micro-stray S5：官方 chord 逐修饰键注入序列（QueuePressKeyToPid
// lambda 0x49410-0x49a68 反汇编逐块，批次 6 限制 5「flags 位承载」收口）：
//  ① 前向 down：逐修饰 token——ModifierFlag→f（0x49620/0x49684）、KeycodeForKey→kc
//    （0x49698/0x4969c），CGEventCreateKeyboardEvent(NULL,kc,down=true)（0x496ac
//    w2=1），flags 累进（acc|=f 后 SetFlags(acc)，0x496b8 orr + 0x496c4 SetFlags）；
//    windowId!=0 走 ZCodePostKeyboardEventToWindow(e,pid,wid)（0x496d4）否则
//    CGEventPostToPid(pid,e)（0x496ec）→CFRelease；token 入 pressed 列（0x49700）。
//    任一步失败（解析 0x4995c 段/事件创建 0x496b4/post 0x496fc）整体 false，up
//    阶段仍尽力释放剩余。
//  ② 终键（非修饰 token，可空=纯修饰 chord）：keyDown 带全量 acc（0x497b8-0x497e8）
//    + keyUp 同 flags（0x49828-0x4985c；官方经 PostKeyEventToPid(pid,key,down=false,
//    acc,wid) 0x498b4-0x498c8）。
//  ③ 倒序 up：pressed 自尾向前（0x49968 ldr/sub #0x18 反向游标）——acc &= ~f
//    （0x4999c bic）后 keyUp 带剩余 flags（0x499c0 SetFlags(x21)）→ post → release。
//  ④ 尾部 20ms pacing（0x49880/0x49a0c 两点 sleep 0x1312d00ns=20ms——down/up 段间
//    官方固定节拍；单键 tap 路径 0x49740-0x49954 同款尾部）。
// 注意：KeycodeForKey 无 shift 出参（批次 6 P3）——本序列不带 needShift 位；
// NP 死 pid 投递不可观测（[E] 全 true 双侧一致），注入保真按反汇编逐块对齐 [I]。
static bool PostKeyChordOfficial(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  uint64_t acc = 0;
  auto postOne = [&](const std::string &tok, uint64_t flags, bool keyDown) -> bool {
    bool isMod = false; uint32_t modBit = 0; uint16_t kc = 0; bool ns = false;
    if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;  // [S] 0x4969c cbz
    CGEventRef e = CGEventCreateKeyboardEvent(nullptr, (CGKeyCode)kc, keyDown);
    if (e == nullptr) return false;  // [S] 0x496b4 cbz
    CGEventSetFlags(e, (CGEventFlags)flags);  // [S] 0x496c4（官方无条件 SetFlags）
    bool sent = true;
    if (windowId != 0)
      sent = ZCodePostKeyboardEventToWindowImpl(e, pid, windowId);  // [S] 0x496d4
    else
      CGEventPostToPid((pid_t)pid, e);  // [S] 0x496ec（void 返回，恒视为送达）
    CFRelease(e);  // [S] 0x496f4
    return sent;
  };
  for (const auto &mt : modTokens) {  // ① 前向 down（累进）
    acc |= mt.second;                 // [S] 0x496b8 orr（含本位后 SetFlags）
    if (!postOne(mt.first, acc, true)) return false;
  }
  if (!finalKey.empty()) {  // ② 终键 tap（全量 flags）
    if (!postOne(finalKey, acc, true)) return false;   // [S] 0x497b8 段
    if (!postOne(finalKey, acc, false)) return false;  // [S] 0x49828-0x4985c 段
  }
  bool ok = true;
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {  // ③ 倒序 up（递减）
    acc &= ~(uint64_t)it->second;  // [S] 0x4999c bic（先摘位再 SetFlags）
    if (!postOne(it->first, acc, false)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // ④ 0x1312d00ns
  return ok;
}
static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,
                                 uint32_t windowId) {""",
 },
 {
  "id": "S5-presskeytopid-caller",
  "old": """  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(chord, keycode, mods, needShift))
    return PromiseBool(info, false);  // [E] 非法 chord → promise false（非 throw）
  bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, windowId);
  if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, windowId);
  return PromiseBool(info, ok);""",
  "new": """  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
  std::string finalKey;
  if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey))
    return PromiseBool(info, false);  // [E] 非法 chord → promise false（非 throw）
  // [S] micro-stray S5：切换官方逐修饰键序列（0x49410 lambda）——单事件 flags 位
  // 承载（旧 PostKeyEventToPid down/up 对）退役；NP 死 pid 返回面不变（全 true）。
  return PromiseBool(info, PostKeyChordOfficial(pid, modTokens, finalKey, windowId));""",
 },
 {
  "id": "S5-presskeytopidverified-caller",
  "old": """  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift))
    return PromiseBool(info, false);  // [I] bundle 通过后非法 chord 与非 Verified 一致
  bool ok = PostKeyEventToPid(pid, keycode, mods, needShift, true, 0);
  if (ok) ok = PostKeyEventToPid(pid, keycode, mods, needShift, false, 0);
  return PromiseBool(info, ok);""",
  "new": """  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5
  std::string finalKey;
  if (!ParseKeyChord(info[2].As<Napi::String>().Utf8Value(), keycode, mods, needShift,
                     &modTokens, &finalKey))
    return PromiseBool(info, false);  // [I] bundle 通过后非法 chord 与非 Verified 一致
  // [S] micro-stray S5：与非 Verified 同切官方逐修饰键序列（同 lambda 0x49410）。
  return PromiseBool(info, PostKeyChordOfficial(pid, modTokens, finalKey, 0));""",
 },
 {
  "id": "S6-captureappasync-nothrow",
  "old": """  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  auto diag = DroraBeginCaptureDiagnostic(
      pid, reqWid, std::chrono::steady_clock::now() + std::chrono::seconds(12));
  g_active_capture_diagnostic = diag;
  DroraDiagSetPhase(1);  // [S] worker_started
  Napi::Value result = BuildCaptureApp(env, pid, reqWid);
  DroraEndCaptureDiagnostic(diag);
  g_active_capture_diagnostic = nullptr;
  deferred.Resolve(result);
  return deferred.Promise();""",
  "new": """  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  auto diag = DroraBeginCaptureDiagnostic(
      pid, reqWid, std::chrono::steady_clock::now() + std::chrono::seconds(12));
  g_active_capture_diagnostic = diag;
  // [S] micro-stray S6：官方 worker 创建=operator new(std::nothrow)（U 符号
  // __ZnwmRKSt9nothrow_t/__ZSt7nothrow 16 站点族之 CaptureAppAsync 侧）；分配
  // 失败（0xbc18）→ EndCaptureDiagnostic + resolve null。本重建同步链以 nothrow
  // 工作项承载同款分配契约（trivial POD，失败面不可构造 [I]）。
  struct DroraCaptureWorkItem { int32_t pid; uint32_t wid; } *work =
      new (std::nothrow) DroraCaptureWorkItem{pid, reqWid};
  if (work == nullptr) {  // [S] 0xbc18 分配失败面
    DroraEndCaptureDiagnostic(diag);
    g_active_capture_diagnostic = nullptr;
    deferred.Resolve(env.Null());
    return deferred.Promise();
  }
  DroraDiagSetPhase(1);  // [S] worker_started
  Napi::Value result = BuildCaptureApp(env, work->pid, work->wid);
  delete work;
  DroraEndCaptureDiagnostic(diag);
  g_active_capture_diagnostic = nullptr;
  deferred.Resolve(result);
  return deferred.Promise();""",
 },
 {
  "id": "S6-openbgasync-nothrow",
  "old": """  auto d = Napi::Promise::Deferred::New(env);
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url)) {
    d.Resolve(Napi::Boolean::New(env, false));  // [S] 0x10bcc
    return d.Promise();
  }""",
  "new": """  // [S] micro-stray S6：官方 OpenApplicationInBackgroundAsync worker=nothrow new
  //（U __ZnwmRKSt9nothrow_t 站点），null → ResolvedBoolPromise(false)。同步链以
  // nothrow 工作项承载入参拷贝（失败面不可构造 [I]）。
  struct DroraBgOpenWorkItem { std::string bundle; std::string name; } *bgWork =
      new (std::nothrow) DroraBgOpenWorkItem{bundle, name};
  if (bgWork == nullptr) return PromiseBool(info, false);  // [S] 分配失败 → false
  delete bgWork;
  auto d = Napi::Promise::Deferred::New(env);
  NSURL *url = nil;
  if (!BgAppOpenResolveUrl(bundle, name, &url)) {
    d.Resolve(Napi::Boolean::New(env, false));  // [S] 0x10bcc
    return d.Promise();
  }""",
 },
 {
  "id": "S6-iconpnoasync-nothrow",
  "old": """  auto d = Napi::Promise::Deferred::New(env);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] ApplicationIconWorker::Execute@0x29f80-0x2a118：pid→NSRunningApplication→""",
  "new": """  auto d = Napi::Promise::Deferred::New(env);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] micro-stray S6：官方 ApplicationIconPngAsync worker=nothrow new（U
  // __ZnwmRKSt9nothrow_t 站点），null → resolve null。同步链以 nothrow 工作项
  // 承载（失败面不可构造 [I]）。
  struct DroraIconWorkItem { int32_t pid; } *iconWork = new (std::nothrow) DroraIconWorkItem{pid};
  if (iconWork == nullptr) {  // [S] 分配失败 → null
    d.Resolve(env.Null());
    return d.Promise();
  }
  pid = iconWork->pid;
  delete iconWork;
  // [S] ApplicationIconWorker::Execute@0x29f80-0x2a118：pid→NSRunningApplication→""",
 },
 {
  "id": "S7-axhref-u64",
  "old": """static std::string AxhRef(int32_t idx) { return "axh-" + std::to_string(idx); }""",
  "new": """// [S] 官方 StoreToken@0x38620：全局 u64 计数器（0xbbe90）在表 mutex（0xb80）内
// 自增 + CFRetain(el)，token = "axh-" + std::to_string((unsigned long long)计数)
// （0x3864 bl __ZNSt3__19to_stringEy + 0x38678 insert(0,"axh-")）。本重建 append-only
// 注册表 g_axh.size() 与官方计数器序列恒同（StoreToken 一比一）；u64 重载按官方
// 符号表补（U __ZNSt3__19to_stringEy）。
static std::string AxhRef(uint64_t idx) { return "axh-" + std::to_string(idx); }""",
 },
 {
  "id": "S8-parentpid-sysctl",
  "old": """Napi::Value Mac_parentProcessPid(const Napi::CallbackInfo &info) {
  // [E] 官方探针环境亦 -1（helper 上下文外无值）
  return Napi::Number::New(info.Env(), -1);
}""",
  "new": """Napi::Value Mac_parentProcessPid(const Napi::CallbackInfo &info) {
  // [S] 官方 ParentProcessPid@0x1f??-0x200c 全量（批次 7 micro-stray S8，补 U
  // _sysctl；旧实现恒 -1 桩）：
  //  argv[0] 取 int32（≤0/缺 → 直接 -1 返回，0x1fa8 ldr/cmp/b.le 0x202c）；
  //  mib={CTL_KERN(1), KERN_PROC(14), KERN_PROC_PID(1), pid}（字面对 0xa4e60
  //  {1,14} 原始字节 01000000 0e000000 + 0x1fc0 stp {1,pid}；namelen=4）；
  //  oldp=648B kinfo_proc（0x288 sizeof）——sysctl 失败（0x1fec cbnz）或返回
  //  0 字节（0x1ff0 cbz）→ -1（0x208c fmov d0,#-1）；成功 → kp_proc.p_ppid
  //  （0x1ff8 ldr s0 [sp,#0x270] 槽位 sign-extend）→ napi_create_double。
  // [E] 无参面双侧 -1 保持一致（v2 矩阵 parentProcessPid [[]] 格）。
  if (info.Length() < 1 || !info[0].IsNumber())
    return Napi::Number::New(info.Env(), -1);
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();  // [I] w8 32 位域
  if (pid <= 0) return Napi::Number::New(info.Env(), -1);       // [S] 0x1fac b.le
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
  struct kinfo_proc kp;
  size_t kpLen = sizeof(kp);  // [S] 0x288
  if (sysctl(mib, 4, &kp, &kpLen, nullptr, 0) != 0 || kpLen == 0)
    return Napi::Number::New(info.Env(), -1);  // [S] 0x1fec/0x1ff0 → 0x208c
  // [S] 0x1ff8：官方读 kinfo_proc 偏移 0x270 的 4 字节 pid 槽（sign-extend）=
  // 本 SDK kp_eproc.e_ppid（父 pid 文档位）
  return Napi::Number::New(info.Env(), (double)(int32_t)kp.kp_eproc.e_ppid);
}""",
 },
 {
  "id": "S8-sysctl-include",
  "old": """#include <sys/socket.h>
#include <sys/un.h>""",
  "new": """#include <sys/socket.h>
#include <sys/un.h>
#include <sys/sysctl.h>  // micro-stray S8：kinfo_proc/KERN_PROC（官方 ParentProcessPid 0x1fe8 sysctl）[S]""",
 },
 {
  "id": "S9-viasc-weak-decl",
  "old": """  auto wait = std::make_shared<DroraWindowCaptureWaitState>();
  if (outRect != nullptr) *outRect = CGRectNull;  // [E] 0x3e710 出参清零""",
  "new": """  auto wait = std::make_shared<DroraWindowCaptureWaitState>();
  // [S] micro-stray S9：官方 block_invoke 族 weak 捕获 WorkerAdmission/WaitState
  //（0x40050-0x40080：块 +0x38 槽 ldr → bl __ZNSt3__119__shared_weak_count4lockEv
  // → cbz x0 块过期静默跳过——U 符号按官方符号表补）。旧实现块强持 shared_ptr；
  // 本批各块一律 weak 捕获 waitWeak + 入口 lock（空即 return）。
  const std::weak_ptr<DroraWindowCaptureWaitState> waitWeak = wait;
  if (outRect != nullptr) *outRect = CGRectNull;  // [E] 0x3e710 出参清零""",
 },
 {
  "id": "S9-viasc-outer-block",
  "old": """  dispatch_async(qos, ^{
    if (!PipSCKFrameworkLoaded()) {  // [I] 官方直链 SCK；本仓 dlopen 桥（6570 行）
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }""",
  "new": """  dispatch_async(qos, ^{
    // [S] micro-stray S9：weak 捕获入口 lock（0x40078/0x40080——过期块静默返回）
    std::shared_ptr<DroraWindowCaptureWaitState> wait = waitWeak.lock();
    if (wait == nullptr) return;
    if (!PipSCKFrameworkLoaded()) {  // [I] 官方直链 SCK；本仓 dlopen 桥（6570 行）
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }""",
 },
 {
  "id": "S9-viasc-completion-block",
  "old": """                                completionHandler:^(id content, NSError *error) {
      // [E] 0x3f674：error 非 nil 或 content nil → Complete(null,CGRectNull)
      if (error != nil || content == nil) {
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }""",
  "new": """                                completionHandler:^(id content, NSError *error) {
      // [S] micro-stray S9：weak 捕获入口 lock（同 0x40078 形态，捕获 waitWeak）
      std::shared_ptr<DroraWindowCaptureWaitState> wait = waitWeak.lock();
      if (wait == nullptr) return;
      // [E] 0x3f674：error 非 nil 或 content nil → Complete(null,CGRectNull)
      if (error != nil || content == nil) {
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }""",
 },
 {
  "id": "S9-viasc-handler-blocks",
  "old": """      const std::shared_ptr<DroraWindowCaptureWaitState> waitCaptured = wait;
      output.frameHandler = ^(CGImageRef sampleAsPtr) {
        // [I] 块型 (CGImageRef) 为 pip-test-hooks 批 [S] 复刻；SCK 真签名经动态分发
        // 传入 CMSampleBufferRef——官方 0x4003c 块在此做 FrameInfo 解析+BGRA 拷贝。
        CGImageRef img = DroraCopyImageFromSampleBuffer((DroraCMSampleBufferRef)sampleAsPtr);
        if (img == nullptr) {
          DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
          return;
        }
        CGRect r = CGRectMake(0, 0, CGImageGetWidth(img), CGImageGetHeight(img));  // [I] 投影近似
        DroraCompleteWindowCapture(waitCaptured, img, r);
        CGImageRelease(img);
      };
      output.errorHandler = ^(NSError *err) {
        // [E] 0x40470 族：error → Complete(null,CGRectNull)
        (void)err;
        DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
      };""",
  "new": """      // [S] micro-stray S9：帧/错误块 weak 捕获（官方 0x40050/0x40304 块同族），
      // 各块入口 lock（0x40078）后消费。
      const std::weak_ptr<DroraWindowCaptureWaitState> waitWeakHandler = waitWeak;
      output.frameHandler = ^(CGImageRef sampleAsPtr) {
        // [I] 块型 (CGImageRef) 为 pip-test-hooks 批 [S] 复刻；SCK 真签名经动态分发
        // 传入 CMSampleBufferRef——官方 0x4003c 块在此做 FrameInfo 解析+BGRA 拷贝。
        const std::shared_ptr<DroraWindowCaptureWaitState> waitLocked =
            waitWeakHandler.lock();  // [S] 0x40078
        if (waitLocked == nullptr) return;  // [S] 0x40080
        CGImageRef img = DroraCopyImageFromSampleBuffer((DroraCMSampleBufferRef)sampleAsPtr);
        if (img == nullptr) {
          DroraCompleteWindowCapture(waitLocked, nullptr, CGRectNull);
          return;
        }
        CGRect r = CGRectMake(0, 0, CGImageGetWidth(img), CGImageGetHeight(img));  // [I] 投影近似
        DroraCompleteWindowCapture(waitLocked, img, r);
        CGImageRelease(img);
      };
      output.errorHandler = ^(NSError *err) {
        // [E] 0x40470 族：error → Complete(null,CGRectNull)
        (void)err;
        const std::shared_ptr<DroraWindowCaptureWaitState> waitLocked =
            waitWeakHandler.lock();  // [S] 0x40078
        if (waitLocked == nullptr) return;  // [S] 0x40080
        DroraCompleteWindowCapture(waitLocked, nullptr, CGRectNull);
      };""",
 },
 {
  "id": "S9-viasc-startcapture-block",
  "old": """      [stream startCaptureWithCompletionHandler:^(NSError *err) {
        // [E] 0x3fc38；失败路径 Complete(null)（官方 0x405c4 完成块 [I]）
        if (err != nil) DroraCompleteWindowCapture(waitCaptured, nullptr, CGRectNull);
      }];""",
  "new": """      [stream startCaptureWithCompletionHandler:^(NSError *err) {
        // [E] 0x3fc38；失败路径 Complete(null)（官方 0x405c4 完成块 [I]）；
        // [S] micro-stray S9：weak 捕获入口 lock（0x40078 同族）
        if (err != nil) {
          const std::shared_ptr<DroraWindowCaptureWaitState> waitLocked =
              waitWeakHandler.lock();
          if (waitLocked != nullptr) DroraCompleteWindowCapture(waitLocked, nullptr, CGRectNull);
        }
      }];""",
 },
 {
  "id": "S10-beginfocus-axistrusted",
  "old": """  if (!AXIsProcessTrustedWithOptions(nullptr))
    return BeginDetailedFail(env, "accessibility_untrusted", noMissing);  // [S] reason""",
  "new": """  // [S] micro-stray S10：官方 BeginFocusLockedDetailed@0x5a330 信任门=裸
  // AXIsProcessTrusted()（无 options 变体，U 符号 _AXIsProcessTrusted 补；
  // 与 WithOptions(nullptr) 同为无提示只读查询——行为面等价 [E] v2 矩阵
  // beginBackgroundWindowInputDetailed 全形态双侧一致保持）。
  if (!AXIsProcessTrusted())
    return BeginDetailedFail(env, "accessibility_untrusted", noMissing);  // [S] reason""",
 },
]


def main() -> int:
    target = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_TARGET
    with open(target, "r", encoding="utf-8") as f:
        text = f.read()
    applied = 0
    for i, p in enumerate(PATCHES):
        old, new = p["old"], p["new"]
        n = text.count(old)
        if n != 1:
            sys.stderr.write(
                "ANCHOR-FAIL %s (#%d): old text appears %d times (expected 1)\n%s\n"
                % (p["id"], i, n, old[:160])
            )
            return 2
        text = text.replace(old, new, 1)
        applied += 1
    with open(target, "w", encoding="utf-8") as f:
        f.write(text)
    print("micro-stray: applied %d/%d patches -> %s" % (applied, len(PATCHES), target))
    return 0


if __name__ == "__main__":
    sys.exit(main())
