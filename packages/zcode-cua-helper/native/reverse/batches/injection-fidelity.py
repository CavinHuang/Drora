#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""注入保真收口批次补丁（2026-11-20）。

域名：injection-fidelity（注入保真收口）
范围：上轮全部 [I] 项的实测/反汇编收口——
  ① modifiers 和弦 flags 位运算（ModifierFlags 子串搜索 + NX 位值）
  ② clicks/delta 非整数与 direction 大小写（文案逐字 + LowerTrim 宽容）
  ③ SL 三符号签名核实（SLEventPostToPid/SLEventSetIntegerValueField 接入；
     SLPSPostEventRecordTo 维持 missing 上报）
  ④ CGEventSetTimestamp/PreparedMousePair 复刻
  ⑤ text 1024 上限 = UTF-16 code units（非字节）+ text_too_long 错误码
  ⑥ keyDown/keyUp 空串未知名（false 不抛）+ KeycodeForChar 键码表修正
  ⑦ ToPid 族第二层值校验（2026-11-20 盘点缺口裁决追加）：mouseDownToPid/
     mouseUpToPid/moveToPid/dragToPid/clickElementAtPoint 的 positive pid /
     有限坐标 / button 枚举 / clickCount 1..3（官方独有 cstring requires 族
     7 条；scrollToPid 已由 P2b 覆盖）

证据链全文见 batches/injection-fidelity.md。
本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换/插入 → 写回。
assert 失败非零退出并打印锚名。
"""
import sys
from pathlib import Path

GENERATOR = Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"

# (锚名, 旧文本, 新文本)。旧文本必须在生成器中恰好出现一次。
PATCHES = [
    # ============================================================
    # P0 头文件：clock_gettime_nsec_np（④时间戳模式）
    # ============================================================
    (
        "P0-include-time",
        '#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]',
        '#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]\n'
        '#include <time.h>  // clock_gettime_nsec_np：官方 EnforceActiveState 逐事件时间戳模式',
    ),
    # ============================================================
    # P6a PreparedMousePair + ClockUptimeNanos（插在 PostMouseEvent 后）
    # ============================================================
    (
        "P6a-prepared-mouse-pair",
        """static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0) {
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);  // [S] 官方导入 CGEventSetFlags（修饰 flags 注入路径）
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}""",
        """static bool PostMouseEvent(CGEventType type, CGPoint pt, int button, CGEventFlags flags = 0) {
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);  // [S] 官方导入 CGEventSetFlags（修饰 flags 注入路径）
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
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
// [S] 官方时间戳模式（_CGEventSetTimestamp 为真实导入符号；EnforceActiveState@0x5b73c/
// 0x5bbb0/0x5bbe0/0x5bc04 等 5 处同型）：每事件投递前
// CGEventSetTimestamp(e, clock_gettime_nsec_np(8))（mov w0,#0x8=CLOCK_UPTIME_RAW，纳秒）
// 再 CGEventPostToPid(pid,e)。消费方 SyntheticFocusSession（focus 域）未在本仓实现，
// 助手先落地待 focus 域批次接入（见批次清单 limitation）。
static uint64_t __attribute__((unused)) ClockUptimeNanos() {
  return clock_gettime_nsec_np((clockid_t)8);
}""",
    ),
    # ============================================================
    # P2d LowerTrim 助手（direction 宽容共用）
    # ============================================================
    (
        "P2d-lower-trim",
        "Napi::Value Mac_scrollAt(const Napi::CallbackInfo &info) {",
        """// [S] 官方 LowerTrim(string)（nm 符号 __ZN12_GLOBAL__N_19LowerTrimE…；ScrollAt@
// 0x1b980 调用点：Utf8Value 后先 LowerTrim 再 eq "up"/"down"/"left"/"right"）——
// direction 解析前转小写+去首尾空白。[E] 同族 scrollToPid(NP,1,2,3,"UP")→promise true
// （2026-11-20 双addon探针）；ASCII 手写转换避免 locale 头依赖。
static std::string LowerTrim(const std::string &s) {
  size_t b = 0, e = s.size();
  while (b < e && (s[b] == ' ' || s[b] == '\\t' || s[b] == '\\r' || s[b] == '\\n')) b++;
  while (e > b && (s[e - 1] == ' ' || s[e - 1] == '\\t' || s[e - 1] == '\\r' || s[e - 1] == '\\n')) e--;
  std::string out;
  out.reserve(e - b);
  for (size_t i = b; i < e; i++) {
    char c = s[i];
    out.push_back((char)(c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c));
  }
  return out;
}
Napi::Value Mac_scrollAt(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P2c scrollAt direction 经 LowerTrim
    # ============================================================
    (
        "P2c-scrollat-direction",
        "  std::string dir = info[3].As<Napi::String>().Utf8Value();\n"
        "  // [E] 层2a 有限坐标+整数 delta 1..100：(1,2,0,\"up\")/(1,2,101,\"up\")/(NaN,2,0,\"zzz\") 均此错；",
        "  // [S] 官方 ScrollAt@0x1b974-0x1b9c8：Utf8Value 后经 LowerTrim（转小写+trim）再 eq 四向\n"
        "  // ——大小写/首尾空白宽容；[E] 同族 scrollToPid(NP,1,2,3,\"UP\")→true。\n"
        "  std::string dir = LowerTrim(info[3].As<Napi::String>().Utf8Value());\n"
        "  // [E] 层2a 有限坐标+整数 delta 1..100：(1,2,0,\"up\")/(1,2,101,\"up\")/(NaN,2,0,\"zzz\") 均此错；",
    ),
    # ============================================================
    # P2a clickAtPoint clicks 整数校验（层2a）
    # ============================================================
    (
        "P2a-clicks-integer",
        """  // [E] 层2a 有限坐标+1..3 clicks：(1,2,"left",0)/(NaN,2,"left",1)/(1,2,"left",4) 均抛；
  // (NaN,2,"zzz",0) 证明层2a 先于层2b。文案无 integer 字样 → 只校验区间。
  if (!std::isfinite(x) || !std::isfinite(y) || clicksD < 1 || clicksD > 3) {""",
        """  // [E] 层2a 有限坐标+整数 1..3 clicks：(1,2,"left",0)/(NaN,2,"left",1)/(1,2,"left",4)
  // 均抛；(NaN,2,"zzz",0) 证明层2a 先于层2b；(1,2,"zzz",1.5)/(1,2,"zzz",2.5) 亦此层文案
  // （2026-11-20 双addon探针：官方 1.5 抛 "clickAtPoint requires finite coordinates and
  // 1..3 clicks" 而非按钮错）——文案无 integer 字样但含整数校验。
  if (!std::isfinite(x) || !std::isfinite(y) || clicksD < 1 || clicksD > 3 ||
      clicksD != std::floor(clicksD)) {""",
    ),
    (
        "P2a-clicks-trunc-comment",
        "  int clicks = (int)clicksD;  // [I] 区间内非整数截断（如 2.5→2 击）",
        "  int clicks = (int)clicksD;  // [E] 层2a 已含整数校验，截断仅为类型收敛",
    ),
    # ============================================================
    # P1a Utf16 units 助手（插在 PostUnicodeText 前）
    # ============================================================
    (
        "P1a-utf16-length",
        "static bool PostUnicodeText(const std::string &text, bool keyDown, CGEventFlags flags = 0) {",
        """// —— ⑤ text 上限单位收口（2026-11-20）——
// [S] 官方上限比较对象是 UTF-16 code units：TypeTextGlobal@0x21eb8 bl Utf16Value →
// 0x21ec4 ldr x8,[sp,#0x18]（u16string size）→ 0x21ec8 cmp x8,#0x401；
// QueueTypeTextToPid@0x44880 ldr x8,[x2,#8]（u16string size）→ 0x44884 cmp x8,#0x401。
// [E] typeTextToPid(NP, é×600)（1200B/600u16）→true、中×700→true、😀×500→true、
// 😀×513（1026u16）→false（2026-11-20 双addon探针，NP 死 pid 无接收者）。
static size_t Utf16LengthOfUtf8(const std::string &s) {
  size_t units = 0;
  for (size_t i = 0; i < s.size();) {
    unsigned char c = (unsigned char)s[i];
    size_t len = c < 0x80 ? 1 : (c & 0xE0) == 0xC0 ? 2 : (c & 0xF0) == 0xE0 ? 3
               : (c & 0xF8) == 0xF0 ? 4 : 1;
    if (i + len > s.size()) len = 1;
    units += len == 4 ? 2 : 1;  // 增补平面（U+10000..）为代理对 2 units，其余 1
    i += len;
  }
  return units;
}
static bool PostUnicodeText(const std::string &text, bool keyDown, CGEventFlags flags = 0) {""",
    ),
    # ============================================================
    # P1b typeTextGlobal 超限 → false
    # ============================================================
    (
        "P1b-typetextglobal-limit",
        """  std::string text = info[0].As<Napi::String>().Utf8Value();
  bool ok = PostUnicodeText(text, true);""",
        """  std::string text = info[0].As<Napi::String>().Utf8Value();
  // [E] 超限→false 不抛不注入（2026-11-20 双addon探针：官方 typeTextGlobal(a×1025)
  // →false）；[S] 检查点先于事件构造（0x21ec8 cmp #0x401 先于 0x21f34 CGEventSourceCreate），
  // 上限按 UTF-16 units。
  if (Utf16LengthOfUtf8(text) > 1024) return Napi::Boolean::New(env, false);
  bool ok = PostUnicodeText(text, true);""",
    ),
    # ============================================================
    # P1c typeTextToPid units 上限
    # ============================================================
    (
        "P1c-typetexttopid-units",
        "  if (text.size() > 1024) return PromiseBool(info, false);  // [E] 1024→true/1025→false",
        "  // [E] a×1024→true / a×1025→false / é×600→true / 中×700→true / 😀×500→true /\n"
        "  // 😀×513（1026u16）→false——上限按 UTF-16 code units（[S] 0x44884 cmp #0x401\n"
        "  // 比较的是 u16string size；旧实现的 UTF-8 字节判定在非 ASCII 下与官方分歧）。\n"
        "  if (Utf16LengthOfUtf8(text) > 1024) return PromiseBool(info, false);",
    ),
    # ============================================================
    # P1d typeTextToPidVerified：text_too_long 先于 bundle
    # ============================================================
    (
        "P1d-verified-order",
        """  // [E] 门序（2026-11-20 孤立进程对照）：关队列→"cancelled"；挂起 hold→"input_busy"
  // （两者均先于 bundle 校验）；bundle 不匹配/NP→"rejected"。
  const int gate = KeyboardVerifiedGateState();
  if (gate == 1) return PromiseRejected(info, "cancelled");
  if (gate == 2) return PromiseRejected(info, "input_busy");
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  std::string text = info[2].As<Napi::String>().Utf8Value();
  if (text.size() > 1024) return PromiseBool(info, false);  // [I] 与非 Verified 同限
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);""",
        """  // [E] 门序（2026-11-20 孤立进程对照，NP 死 pid）：关队列→"cancelled"；挂起 hold→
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
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);""",
    ),
    # ============================================================
    # P3a KeycodeForChar 键码表修正（[S] 官方 map 逐对反汇编）
    # ============================================================
    (
        "P3a-kchars-fix",
        """      {'0', 29}, {']', 30}, {'o', 31}, {'u', 32}, {'[', 33},  {'p', 34},  {'l', 35},
      {'j', 36}, {'\\'', 37},{'k', 38}, {';', 39}, {'\\\\', 40}, {',', 43},  {'/', 44},
      {'n', 45}, {'m', 46}, {'.', 47},""",
        """      // [S] 2026-11-20 KeycodeForKey@0x49e04 静态 map 逐对反汇编修正（literal 键→
      // 前置 str 值配对）：p 34→35、补 i=34、l 35→37、j 36→38、' 37→39、k 38→40、
      // ; 39→41、\\ 40→42（原表六键偏小 2，值错在 NP 探针不可观测；[E]
      // pressKeyToPid(NP,"i")→false 暴露缺键，官方 map dump 无该缺漏）。
      {'0', 29}, {']', 30}, {'o', 31}, {'u', 32}, {'[', 33},  {'i', 34},  {'p', 35},
      {'l', 37}, {'j', 38}, {'\\'', 39},{'k', 40}, {';', 41}, {'\\\\', 42},  {',', 43},
      {'/', 44}, {'n', 45}, {'m', 46}, {'.', 47},""",
    ),
    # ============================================================
    # P3b kNames enter 76→36（官方 map enter=36=kVK_Return）
    # ============================================================
    (
        "P3b-knames-enter",
        '      {"return", 36},    {"enter", 76},   {"escape", 53},   {"esc", 53},',
        '      // [S] 官方 KeycodeForKey map "enter"→36（kVK_Return；0x4a358 mov #0x24 先于\n'
        '      // 0x4a364 literal "enter"）；"return" 键不在 map dump 但 [E]\n'
        '      // pressKeyToPid(NP,"return")→true，按实测保留 36。旧 enter=76（KeypadEnter）\n'
        '      // 无官方 map 依据，值差异 NP 探针不可观测。\n'
        '      {"return", 36},    {"enter", 36},   {"escape", 53},   {"esc", 53},',
    ),
    # ============================================================
    # P4a MouseModifierFlags（官方子串搜索版，插在 ParseModifierChord 后）
    # ============================================================
    (
        "P4a-mouse-modifier-flags",
        """  *flags = f;
  return true;
}
Napi::Value Mac_moveTo(const Napi::CallbackInfo &info) {""",
        """  *flags = f;
  return true;
}
// [S] 官方 ModifierFlags(const string&)@0x5c464（background_input_macos.mm）逐指令还原：
// 对整个串做子串搜索（memchr 首字符+逐字节比对），命中即 OR 位——cmd|command→0x100000、
// shift→0x20000、opt|alt→0x80000、ctrl|control→0x40000（mov w19,#0x100000 / orr #0x20000 /
// orr #0x80000 / orr #0x40000；与 SDK CGEventTypes.h 的 NX_*/kCGEventFlagMask* 宏值一致，
// 本机头文件已核）。大小写敏感（无 tolower）、无 '+' 分段语义、永不失败（0=无修饰）。
// [E] clickAtPoint(1,2,"zzz",1,"cmd+x+y+垃圾")/42 不因 modifiers 抛错（层2b 按钮错）——
// modifiers 解析不产生用户可见拒绝面；flags 值属 CGEventFlagBandit 不可观测面，按 [S] 复刻。
static uint64_t MouseModifierFlags(const std::string &s) {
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
Napi::Value Mac_moveTo(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P4b clickAtPoint modifiers 消费改子串搜索版
    # ============================================================
    (
        "P4b-clickat-modifiers",
        """  // [I] modifiers：字符串才解析修饰 flags，解析失败按无修饰（不拦截）；非字符串忽略。
  CGEventFlags flags = 0;
  if (info.Length() > 4 && info[4].IsString())
    ParseModifierChord(info[4].As<Napi::String>().Utf8Value(), &flags);""",
        """  // [S] modifiers 走官方 ModifierFlags 子串搜索（MouseModifierFlags，0x5c464 反汇编）：
  // 任意串永不失败（"cmdx" 也命中 cmd 位），非字符串忽略。
  CGEventFlags flags = 0;
  if (info.Length() > 4 && info[4].IsString())
    flags = (CGEventFlags)MouseModifierFlags(info[4].As<Napi::String>().Utf8Value());""",
    ),
    # ============================================================
    # P4c drag modifiers 消费改子串搜索版
    # ============================================================
    (
        "P4c-drag-modifiers",
        """  // [I] modifiers 同 clickAtPoint：字符串才解析，失败按无修饰，非字符串忽略。
  CGEventFlags flags = 0;
  if (info.Length() > 5 && info[5].IsString())
    ParseModifierChord(info[5].As<Napi::String>().Utf8Value(), &flags);""",
        """  // [S] modifiers 同 clickAtPoint：官方 ModifierFlags 子串搜索（永不失败）。
  CGEventFlags flags = 0;
  if (info.Length() > 5 && info[5].IsString())
    flags = (CGEventFlags)MouseModifierFlags(info[5].As<Napi::String>().Utf8Value());""",
    ),
    # ============================================================
    # P5a 移除 CgSetWindowLocationSym，换 ZCode 前置声明
    # ============================================================
    (
        "P5a-remove-setwindowlocation",
        """static void (*CgSetWindowLocationSym())(CGEventRef, long long) {
  // [S] CGEventSetWindowLocation 在官方 dlsym 名单；此处 RTLD_DEFAULT 懒解析 [I]。
  static void (*fn)(CGEventRef, long long) = reinterpret_cast<void (*)(CGEventRef, long long)>(
      dlsym(RTLD_DEFAULT, "CGEventSetWindowLocation"));
  return fn;
}""",
        """// [S] 键盘窗口路径前置声明（实现在 BgInputSyms 之后，依赖 SL 符号表）。
// 官方 PostKeyEventToPid@0x49dc8 在 windowId!=0 时调全局符号
// ZCodePostKeyboardEventToWindow(e,pid,windowId)@0x525f8——旧实现以
// (e, int64 windowId) 调 dlsym 版 CGEventSetWindowLocation 与官方调用形态
// (e, double x, double y)（0x5cc04 fmov d0/d1）不符，本批次弃用该路径。
static bool ZCodePostKeyboardEventToWindowEq(CGEventRef e, int32_t pid, uint32_t windowId);""",
    ),
    # ============================================================
    # P5b PostKeyEventToPid windowId 分支 → ZCode 等价
    # ============================================================
    (
        "P5b-postkey-towindow",
        """  uint32_t flags = mods | (needShift ? (uint32_t)kCGEventFlagMaskShift : 0);
  if (flags != 0) CGEventSetFlags(e, (CGEventFlags)flags);
  if (windowId != 0) {
    void (*setLoc)(CGEventRef, long long) = CgSetWindowLocationSym();
    if (setLoc != nullptr) setLoc(e, (long long)windowId);
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}""",
        """  uint32_t flags = mods | (needShift ? (uint32_t)kCGEventFlagMaskShift : 0);
  if (flags != 0) CGEventSetFlags(e, (CGEventFlags)flags);
  // [S] 官方 PostKeyEventToPid@0x49d5c：windowId!=0 时 bl ZCodePostKeyboardEventToWindow
  // （0x49dc8），成功即短路返回；符号缺失/失败回退 CGEventPostToPid（0x49ddc）。
  if (windowId != 0 && ZCodePostKeyboardEventToWindowEq(e, pid, windowId)) {
    CFRelease(e);
    return true;
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}""",
    ),
    # ============================================================
    # P1e/P5c PostUnicodeTextToPid：20-units 分块 + ZCode 窗口路径
    # ============================================================
    (
        "P1e-postunicode-toplevelid",
        """static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,
                                 uint32_t windowId) {
  // [E] 上限 1024（1024 字节→true / 1025→false）；[I] 其余同全局 PostUnicodeText 构造，
  // 改 CGEventPostToPid + 可选窗口位置；空串仍构造 0 长事件→true [E]。
  NSString *ns = [NSString stringWithUTF8String:text.c_str()];
  UniChar buf[1024] = {0};
  NSUInteger len = MIN([ns length], (NSUInteger)1023);
  [ns getCharacters:buf range:NSMakeRange(0, len)];
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), 0, keyDown);
  if (e == nullptr) return false;
  CGEventKeyboardSetUnicodeString(e, (UniCharCount)len, buf);
  if (windowId != 0) {
    void (*setLoc)(CGEventRef, long long) = CgSetWindowLocationSym();
    if (setLoc != nullptr) setLoc(e, (long long)windowId);
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}""",
        """static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,
                                 uint32_t windowId) {
  // [S] 官方 PostUnicodeTextToPid(int, const u16string&, u32)@0x474e4：入参即 UTF-16 串，
  // 按 20 个 code units 分块构造事件（0x47544 cmp x8,#0x14=20 ——CGEventKeyboardSetUnicodeString
  // 单事件 20 UTF-16 上限），逐块投递；空串仍构造 1 个 0 长事件→true [E]。
  // windowId!=0 时走 ZCodePostKeyboardEventToWindow 等价（[S] 0x525f8 四字段+SL 投递）。
  NSString *ns = [NSString stringWithUTF8String:text.c_str()];
  NSUInteger total = [ns length];
  for (NSUInteger off = 0; off < total || (total == 0 && off == 0); off += 20) {
    NSUInteger len = total == 0 ? 0 : MIN((NSUInteger)20, total - off);
    UniChar buf[20] = {0};
    if (len > 0) [ns getCharacters:buf range:NSMakeRange(off, len)];
    CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), 0, keyDown);
    if (e == nullptr) return false;
    CGEventKeyboardSetUnicodeString(e, (UniCharCount)len, buf);
    if (windowId != 0 && ZCodePostKeyboardEventToWindowEq(e, pid, windowId)) {
      CFRelease(e);
      continue;
    }
    CGEventPostToPid((pid_t)pid, e);
    CFRelease(e);
  }
  return true;
}""",
    ),
    # ============================================================
    # P5d BgInputSyms 结构体签名修正
    # ============================================================
    (
        "P5d-syms-struct",
        """  void (*slpsPostEventRecordTo)(int32_t, CFTypeRef) = nullptr;
  void (*cgEventSetWindowLocation)(CGEventRef, int64_t) = nullptr;""",
        """  // [S] SLPSPostEventRecordTo 签名核实（2026-11-20 反汇编）：3 调用点
  // （EndFocusLocked@0x5ace0/PostFocusRecordStatus@0x5bdfc/PostFocusRecord@0x5bf14）
  // 均为 (ptr, ptr)→返回值一处被比较（0x5acec cmp w0）——参数是 focus record 结构
  // （x1=栈上 record，非 CGEventRef），布局未完整核实，维持仅解析上报不调用。
  int (*slpsPostEventRecordTo)(const void *, const void *) = nullptr;
  // [S] CGEventSetWindowLocation 官方从 SkyLight 句柄 dlsym（SkyLight 初始化 lambda
  // 0x53590-0x53618：五符号中四者取自 slHandle），调用形态 (e, double x, double y)
  // （0x5cc04 fmov d0,d9/fmov d1,d8 传坐标）。
  void (*cgEventSetWindowLocation)(CGEventRef, double, double) = nullptr;""",
    ),
    # ============================================================
    # P5e BgInputSyms dlsym 段修正
    # ============================================================
    (
        "P5e-syms-dlsym",
        """  if (s.slHandle != nullptr) {
    s.slEventPostToPid = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
        dlsym(s.slHandle, "SLEventPostToPid"));
    s.slEventSetIntegerField = reinterpret_cast<void (*)(CFTypeRef, int, int64_t)>(
        dlsym(s.slHandle, "SLEventSetIntegerValueField"));
    s.slpsPostEventRecordTo = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
        dlsym(s.slHandle, "SLPSPostEventRecordTo"));
  }
  if (s.asHandle != nullptr) {
    s.cgEventSetWindowLocation = reinterpret_cast<void (*)(CGEventRef, int64_t)>(
        dlsym(s.asHandle, "CGEventSetWindowLocation"));
    s.getProcessForPID = reinterpret_cast<OSStatus (*)(int32_t, ProcessSerialNumber *)>(
        dlsym(s.asHandle, "GetProcessForPID"));
  }""",
        """  if (s.slHandle != nullptr) {
    // [S] 签名核实（2026-11-20 反汇编，batches/injection-fidelity.md）：
    // SLEventPostToPid(int32 pid /*w0*/, CGEventRef /*x1*/)→void（SkyLightPostToWindow@
    // 0x5cc10-0x5cc34 尾调用 br x2：ldr w0,[target] 32位 pid + x1=e）；
    // SLEventSetIntegerValueField(CGEventRef, uint32 field /*w1*/, int64 value /*x2*/)→void
    // （0x5cb58-0x5cbf8 共 9 处同型调用）。
    s.slEventPostToPid = reinterpret_cast<void (*)(int32_t, CFTypeRef)>(
        dlsym(s.slHandle, "SLEventPostToPid"));
    s.slEventSetIntegerField = reinterpret_cast<void (*)(CFTypeRef, int, int64_t)>(
        dlsym(s.slHandle, "SLEventSetIntegerValueField"));
    s.slpsPostEventRecordTo = reinterpret_cast<int (*)(const void *, const void *)>(
        dlsym(s.slHandle, "SLPSPostEventRecordTo"));
    // [S] CGEventSetWindowLocation 与 SL 三符号同源自 SkyLight 句柄（0x5360c）。
    s.cgEventSetWindowLocation = reinterpret_cast<void (*)(CGEventRef, double, double)>(
        dlsym(s.slHandle, "CGEventSetWindowLocation"));
  }
  if (s.asHandle != nullptr) {
    s.getProcessForPID = reinterpret_cast<OSStatus (*)(int32_t, ProcessSerialNumber *)>(
        dlsym(s.asHandle, "GetProcessForPID"));
  }""",
    ),
    # ============================================================
    # P5f SkyLight 投递等价函数（插在 BgInputSyms 之后）
    # ============================================================
    (
        "P5f-skylight-eq-functions",
        """  if (s.getProcessForPID == nullptr) s.missing.push_back("GetProcessForPID");
  return s;
}""",
        """  if (s.getProcessForPID == nullptr) s.missing.push_back("GetProcessForPID");
  return s;
}
// [S] ZCodePostKeyboardEventToWindow(e, pid, windowId)@0x525f8（全局符号）逐指令还原：
// e 空/pid<1/windowId=0 → false（0x52610-0x52624）；SL 两符号缺任一 → false（0x52640）；
// 否则 SLEventSetIntegerValueField 四连（0x5265c field 0x28←pid、0x5267c 0x33←windowId、
// 0x5268c 0x5b←windowId、0x526a0 0x5c←windowId）后 SLEventPostToPid(pid,e) → true。
static bool ZCodePostKeyboardEventToWindowEq(CGEventRef e, int32_t pid, uint32_t windowId) {
  if (e == nullptr || pid < 1 || windowId == 0) return false;
  BackgroundInputSyms &syms = BgInputSyms();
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
static void SkyLightPostToWindowEq(CGEventRef e, int32_t pid, uint32_t windowNumber,
                                   CGPoint pt, int64_t a4, int64_t a5, int64_t a6,
                                   int64_t timestamp) {
  if (e == nullptr) return;
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return;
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
}""",
    ),
    # ============================================================
    # P5g PostBackgroundMouseEvent：SL 快路径接入
    # ============================================================
    (
        "P5g-postbackground-fastpath",
        """static int64_t PostBackgroundMouseEvent(int32_t pid, uint32_t windowId, CGEventType type,
                                        CGPoint pt, int button) {
  // [I] SL 三符号（SLEventPostToPid/SLEventSetIntegerValueField/SLPSPostEventRecordTo）仅
  // 解析并上报（missing_symbols 面），投递走 CG 公共路径（dlsym 版 CGEventSetWindowLocation +
  // CGEventPostToPid）——SL 快路径签名未经二进制核实，盲调有崩溃风险，留 P6 真机批次接。
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return -1;  // [S] event_allocation_failed 族
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.cgEventSetWindowLocation != nullptr)
    syms.cgEventSetWindowLocation(e, (int64_t)windowId);
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return 0;
}""",
        """static int64_t PostBackgroundMouseEvent(int32_t pid, uint32_t windowId, CGEventType type,
                                        CGPoint pt, int button) {
  // [S] SL 快路径已核实接入（2026-11-20 反汇编）：符号齐备 → SkyLightPostToWindowEq
  // （9 字段+dlsym 版 CGEventSetWindowLocation+SLEventPostToPid）；缺任一 → CG 公共路径
  // 降级（CGEventPostToPid；降级分支的 CGEventSetWindowLocation 签名已修正为
  // (e, pt.x, pt.y)——官方 0x5cc04 以双 double 传坐标，旧实现传 windowId 有误）。
  // SLPSPostEventRecordTo 维持仅上报（focus record 结构布局未核实）。
  CGEventRef e = CGEventCreateMouseEvent(CuaEventSource(), type, pt, (CGMouseButton)button);
  if (e == nullptr) return -1;  // [S] event_allocation_failed 族
  BackgroundInputSyms &syms = BgInputSyms();
  if (syms.slEventSetIntegerField != nullptr && syms.slEventPostToPid != nullptr) {
    // [I] a4/a5/a6/ts 取值按调用点证据族：官方多数调用 ts=0（0x587b8/0x58ec0/0x59128 等），
    // clickState/事件序号由 BackgroundInputWorker 内部状态机给出——本仓单事件投递取
    // 保守零值（字段写入路径与官方同构，值域待窗口域批次校准）。
    SkyLightPostToWindowEq(e, pid, windowId, pt, 0, 0, 0, 0);
  } else {
    if (syms.cgEventSetWindowLocation != nullptr)
      syms.cgEventSetWindowLocation(e, pt.x, pt.y);
    CGEventPostToPid((pid_t)pid, e);
  }
  CFRelease(e);
  return 0;
}""",
    ),
    # ============================================================
    # P2b scrollToPid 层2a + direction 宽容
    # ============================================================
    (
        "P2b-scrolltopid-layer2a",
        """  double delta = info[3].As<Napi::Number>().DoubleValue();
  std::string dir = info[4].As<Napi::String>().Utf8Value();
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    // [E] 官方（2026-11-20 对照）：非四向 direction → TypeError（独立于参数形状消息的
    // 第二段校验，消息逐字）。
    Napi::TypeError::New(env,
        "scrollToPid: direction must be 'up', 'down', 'left', or 'right'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }""",
        """  // [S] 官方 ScrollToPid@0x1e574 族：direction 经 LowerTrim（转小写+trim）后比较——
  // [E] (NP,1,2,3,"UP")/(NP,1,2,3,"Up") → promise true（2026-11-20 双addon探针，NP 死
  // pid 无接收者）；层2a 先于 direction（[E] (NP,1,2,1.5,"zzz") → delta 文案非 direction）。
  double delta = info[3].As<Napi::Number>().DoubleValue();
  std::string dir = LowerTrim(info[4].As<Napi::String>().Utf8Value());
  double sx = info[1].As<Napi::Number>().DoubleValue();
  double sy = info[2].As<Napi::Number>().DoubleValue();
  int32_t spid = info[0].As<Napi::Number>().Int32Value();
  // [E] (NP,1,2,1.5,"up")/(NP,1,2,0,"up") → 此文案 TypeError；[S] 文案逐字
  // （字面量池 0xabb47 起 "scrollToPid requires a positive pid, finite coordinates,
  // and an integer delta from 1 to 100"）；整数校验同 ScrollAt 的 frintz 模式（0x1b944）。
  if (spid < 1 || !std::isfinite(sx) || !std::isfinite(sy) || delta < 1 || delta > 100 ||
      delta != std::floor(delta)) {
    Napi::TypeError::New(env,
        "scrollToPid requires a positive pid, finite coordinates, and an integer delta from 1 to 100")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (dir != "up" && dir != "down" && dir != "left" && dir != "right") {
    // [E] 官方（2026-11-20 对照）：非四向 direction（LowerTrim 后）→ TypeError
    //（独立于参数形状消息的第二段校验，消息逐字）。
    Napi::TypeError::New(env,
        "scrollToPid: direction must be 'up', 'down', 'left', or 'right'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }""",
    ),
    # ============================================================
    # P6b clickToWindow：down/up 走 PreparedMousePair
    # ============================================================
    (
        "P6b-clicktowindow-pair",
        """  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I] 真投递
  if (ok) ok = PostToPidMouseEventMod(pid, down, pt, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, pt, button, mods);
  return ResolveBool(info, ok);
}
Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {""",
        """  // [S] down/up 事件对按官方 PreparedMousePair::Prepare 构造（准备与投递分离、无条件
  // SetFlags；std::array<PreparedMousePair,4> 于 BackgroundInputWorker@0x596e4-0x5973c
  // 同款），move 事件仍单事件构造。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, pt, (CGMouseButton)button, mods))
    return ResolveBool(info, false);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I] 真投递
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return ResolveBool(info, ok);
}
Napi::Value Mac_clickToWindowAsync(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P6c clickToWindowAsync：同款
    # ============================================================
    (
        "P6c-clicktowindowasync-pair",
        """  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, pt, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, pt, button, mods);
  return PromiseBool(info, ok);
}
Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {""",
        """  // [S] 同 Mac_clickToWindow：PreparedMousePair 准备 down/up 对后直接投递。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, pt, (CGMouseButton)button, mods))
    return PromiseBool(info, false);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, pt, 0, mods);  // [I]
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return PromiseBool(info, ok);
}
Napi::Value Mac_dragToWindow(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P6d dragToWindow：down@from + up 定位到 to
    # ============================================================
    (
        "P6d-dragtowindow-pair",
        """  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return ResolveBool(info, ok);
}
Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {""",
        """  // [S] 同 PreparedMousePair 模式；拖拽序列 down@from→move@to→up@to，up 事件投递前
  // 改定位到 to（官方调用点逐事件 CGEventSetLocation 后投递，0x58774 族同型）。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, from, (CGMouseButton)button, mods))
    return ResolveBool(info, false);
  CGEventSetLocation(pair.up, to);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return ResolveBool(info, ok);
}
Napi::Value Mac_dragToWindowAsync(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P6e dragToWindowAsync：同款
    # ============================================================
    (
        "P6e-dragtowindowasync-pair",
        """  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostToPidMouseEventMod(pid, down, from, button, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostToPidMouseEventMod(pid, up, to, button, mods);
  return PromiseBool(info, ok);
}""",
        """  // [S] 同 Mac_dragToWindow 的 PreparedMousePair 模式（up 投递前定位 to）。
  PreparedMousePair pair;
  if (!pair.Prepare(CuaEventSource(), down, up, from, (CGMouseButton)button, mods))
    return PromiseBool(info, false);
  CGEventSetLocation(pair.up, to);
  bool ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, from, 0, mods);  // [I]
  if (ok) ok = PostPreparedToPid(pid, pair.down);
  if (ok) ok = PostToPidMouseEventMod(pid, kCGEventMouseMoved, to, 0, mods);
  if (ok) ok = PostPreparedToPid(pid, pair.up);
  return PromiseBool(info, ok);
}""",
    ),
    # ============================================================
    # P6f PostPreparedToPid 助手（插在 PostToPidMouseEventMod 后）
    # ============================================================
    (
        "P6f-post-prepared",
        """  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static uint32_t ModifiersForString(const std::string &s) {""",
        """  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static bool PostPreparedToPid(int32_t pid, CGEventRef e) {
  // [S] 已 Prepare 的事件直接投递（官方 BackgroundInputWorker 对 pair.down/pair.up 逐个
  // 走 SkyLightPostToWindow；本仓通用窗口路径 CGEventPostToPid，Detailed 路径
  // PostBackgroundMouseEvent）。[E] pid<=0（NP 死 pid）不投递仍 true。
  if (e == nullptr) return false;
  if (pid > 0) CGEventPostToPid((pid_t)pid, e);
  return true;
}
static uint32_t ModifiersForString(const std::string &s) {""",
    ),
    # ============================================================
    # P7 ToPid 族第二层值校验（2026-11-20 盘点缺口裁决①类追加）。
    # 盘点证据（双 addon 实测 /tmp/axdiff/valcheck.mjs）：官方
    # mouseDownToPid(0,"left")→'mouseDownToPid requires a positive pid'、
    # mouseDownToPid(42,"side")→button must be 族、
    # dragToPid(0,1,2,3,4,"left")→'requires a positive pid and finite coordinates'、
    # clickElementAtPoint(1,2,5)→'requires finite coordinates and 1..3 clicks'、
    # moveToPid(0,1,2)→throw；旧自建同参全部不抛（clickElementAtPoint 返回
    # ax_error 对象外，其余直接 true——含真实注入风险）。
    # ============================================================
    (
        "P7a-mousedowntopid-valuecheck",
        """  int button = ButtonForString(info[1].As<Napi::String>().Utf8Value());
  CGEventType type = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  return ResolveBool(info, PostToPidMouseEvent(
      info[0].As<Napi::Number>().Int32Value(), type, CurrentCGPoint(), button));
}
Napi::Value Mac_mouseUpToPid(const Napi::CallbackInfo &info) {""",
        """  // [E] 层2 值校验（2026-11-20 双 addon 实测）：mouseDownToPid(0,"left") →
  // TypeError "mouseDownToPid requires a positive pid"（逐字）；
  // mouseDownToPid(42,"side") → button must be 族（尾段实测；前缀按 mouseDown
  // 同族 "mouseDown: button must be 'left', 'right', or 'middle'" 推断 [I]）。
  // pid 门先于 button 门（同 clickAtPoint 层2a→层2b 序，global-input 批次证据）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bstr = info[1].As<Napi::String>().Utf8Value();
  if (pid < 1) {
    Napi::TypeError::New(env, "mouseDownToPid requires a positive pid")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!IsValidButton(bstr)) {
    Napi::TypeError::New(env,
        "mouseDownToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int button = ButtonForString(bstr);
  CGEventType type = button == 0 ? kCGEventLeftMouseDown
                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;
  return ResolveBool(info, PostToPidMouseEvent(pid, type, CurrentCGPoint(), button));
}
Napi::Value Mac_mouseUpToPid(const Napi::CallbackInfo &info) {""",
    ),
    (
        "P7b-mouseuptopid-valuecheck",
        """  int button = ButtonForString(info[1].As<Napi::String>().Utf8Value());
  CGEventType type = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return ResolveBool(info, PostToPidMouseEvent(
      info[0].As<Napi::Number>().Int32Value(), type, CurrentCGPoint(), button));
}
Napi::Value Mac_scrollToPid(const Napi::CallbackInfo &info) {""",
        """  // [E] 层2 值校验（同 mouseDownToPid 族对称）：官方独有 cstring
  // "mouseUpToPid requires a positive pid"（requires 族成员）+ button must be 族；
  // 2026-11-20 演练双 addon 探针（/tmp/cua-gap-adjudication/probe-gap.mjs）：
  // mouseUpToPid(0,"left") 双侧 TypeError "mouseUpToPid requires a positive pid"
  // 逐字一致——对称推断获官方实测证实。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bstr = info[1].As<Napi::String>().Utf8Value();
  if (pid < 1) {
    Napi::TypeError::New(env, "mouseUpToPid requires a positive pid")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  if (!IsValidButton(bstr)) {
    Napi::TypeError::New(env,
        "mouseUpToPid: button must be 'left', 'right', or 'middle'")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int button = ButtonForString(bstr);
  CGEventType type = button == 0 ? kCGEventLeftMouseUp
                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;
  return ResolveBool(info, PostToPidMouseEvent(pid, type, CurrentCGPoint(), button));
}
Napi::Value Mac_scrollToPid(const Napi::CallbackInfo &info) {""",
    ),
    (
        "P7c-movetopid-valuecheck",
        """  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  CGPoint pt = CGPointMake(info[1].As<Napi::Number>().DoubleValue(),
                           info[2].As<Napi::Number>().DoubleValue());
  return ResolveBool(info, PostToPidMouseEvent(pid, kCGEventMouseMoved, pt, 0));""",
        """  // [E] 层2 值校验：moveToPid(0,1,2) → TypeError（第二层存在，双 addon 实测）；
  // 演练探针证实文案逐字："moveToPid requires a positive pid and finite
  // coordinates"（官方独有 cstring moveToPid requires 族，前缀推断获证实）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  double mx = info[1].As<Napi::Number>().DoubleValue();
  double my = info[2].As<Napi::Number>().DoubleValue();
  if (pid < 1 || !std::isfinite(mx) || !std::isfinite(my)) {
    Napi::TypeError::New(env,
        "moveToPid requires a positive pid and finite coordinates")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  CGPoint pt = CGPointMake(mx, my);
  return ResolveBool(info, PostToPidMouseEvent(pid, kCGEventMouseMoved, pt, 0));""",
    ),
    (
        "P7d-dragtopid-valuecheck",
        """        "dragToPid(pid, fromX, fromY, toX, toY, button, modifiers?) expects a pid, four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }""",
        """        "dragToPid(pid, fromX, fromY, toX, toY, button, modifiers?) expects a pid, four numbers, a button string, and optional modifiers")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验：dragToPid(0,1,2,3,4,"left") → TypeError "requires a positive
  // pid and finite coordinates"（尾段逐字；前缀 [I] 同族）；pid 与四坐标合并一条
  // 消息（与 scrollToPid 分列式不同，盘点实测文案即此）。
  {
    int32_t dpid = info[0].As<Napi::Number>().Int32Value();
    double c[4] = {info[1].As<Napi::Number>().DoubleValue(),
                   info[2].As<Napi::Number>().DoubleValue(),
                   info[3].As<Napi::Number>().DoubleValue(),
                   info[4].As<Napi::Number>().DoubleValue()};
    if (dpid < 1 || !std::isfinite(c[0]) || !std::isfinite(c[1]) ||
        !std::isfinite(c[2]) || !std::isfinite(c[3])) {
      Napi::TypeError::New(env,
          "dragToPid requires a positive pid and finite coordinates")
          .ThrowAsJavaScriptException();
      return env.Undefined();
    }
  }""",
    ),
    (
        "P7e-clickelementatpoint-valuecheck",
        """        "clickElementAtPoint(x, y, clickCount?) expects x, y, optional clickCount")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  Napi::Object o = Napi::Object::New(env);""",
        """        "clickElementAtPoint(x, y, clickCount?) expects x, y, optional clickCount")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 层2 值校验：clickElementAtPoint(1,2,5) → TypeError "requires finite
  // coordinates and 1..3 clicks"（尾段逐字；前缀按 clickAtPoint 同族
  // "clickAtPoint requires finite coordinates and 1..3 clicks" 推断 [I]）；
  // 先于 CGPreflightScreenCaptureAccess 门（旧自建同参返回
  // {ok:false,method:"ax_error"} 不抛 = 盘点差格）。clickCount 缺省合法
  //（[E] (1,2) 返回对象不抛 → 默认 1 [I]）；区间校验同 clickAtPoint 层2a，
  // 非整数不另拦（[I]）。
  {
    double ccx = info[0].As<Napi::Number>().DoubleValue();
    double ccy = info[1].As<Napi::Number>().DoubleValue();
    double clicks = info.Length() > 2 ? info[2].As<Napi::Number>().DoubleValue() : 1;
    if (!std::isfinite(ccx) || !std::isfinite(ccy) || clicks < 1 || clicks > 3) {
      Napi::TypeError::New(env,
          "clickElementAtPoint requires finite coordinates and 1..3 clicks")
          .ThrowAsJavaScriptException();
      return env.Undefined();
    }
  }
  Napi::Object o = Napi::Object::New(env);""",
    ),
]


def main() -> int:
    src = GENERATOR.read_text(encoding="utf-8")
    applied = 0
    for name, old, new in PATCHES:
        count = src.count(old)
        if count != 1:
            print(f"ANCHOR-FAIL {name}: 旧文本出现 {count} 次（要求 1 次）", file=sys.stderr)
            return 2
        src = src.replace(old, new, 1)
        applied += 1
        print(f"ok {name}")
    GENERATOR.write_text(src, encoding="utf-8")
    print(f"applied {applied}/{len(PATCHES)} patches -> {GENERATOR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
