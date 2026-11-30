#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""键盘交互 E2E 批次补丁（2026-11-21）。

域名：keyboard-e2e（键盘交互 E2E 对齐——真实注入对照修复）
官方=3.18.2 发行物 ax_native.node（sha256 a468e3b1…c27cb5）；自建=生成器基线产物。
证据基线：官方全量反汇编 /tmp/cua-kb/official-full.asm（151131 指令，批次 6 存货）
+ E2E 受控对照（/tmp/cua-kb-e2e/kb-e2e.mjs，受控目标 CUA-E2E-Target）。

差异族（官方反汇编 [S] 锚 + E2E [E] 对照）：
  D1 全局键盘系解析器：官方 PressKeyGlobal@0x225ac/#2@0x22700、KeyDownGlobal@0x264d8、
     KeyUpGlobal@0x269c0、HoldKeyGlobal@0x252f4、HoldKeyGlobalAsync@0x25998 全部
     bl ParseKeyChord(string)（token vector 族）+ ModifierFlag/KeycodeForKey；
     PostKeyEventGlobal@0x4f21c 纯键码（无 unicode 兜底）。旧自建全局系用推断族
     ResolveKeyChord/KeyNameToCode/CharToAnsiCode：enter→小键盘 76（官方 36）、
     capslock 在表（官方 84 表无）、单字符非字母走 unicode 兜底（官方 false）、
     无 none 跳过/9-token 上限/别名归一化（⌘/return/escape/control）。
  D2 typeTextGlobal 混合路径：官方 TypeTextGlobal@0x21f34-0x221b4 逐 UTF-16 单元，
     bitmap 0x2600={\\t(9),\\n(10),\\r(13)}（0x21fa8 cmp #0xd + 0x21fb0 and 0x2600）
     → \\t 走 "tab"、\\n/\\r（\\r\\n 相邻合并 0x21fe4-0x21ffc）走 "enter" 的
     PostKeyEventGlobal 键码 tap（0x22054/0x22068）；其余累积批（批满 20 或键码单元
     先行 flush，0x220d0 cmp #0x13）→ 每批 down+up 两事件（SetUnicodeString+显式
     SetFlags(0) 0x22150-0x22178）+批间 20ms pacing（0x01312d00ns 0x221b4）。
     旧自建整串单事件对≤255 units（>255 静默截断）+ \\t/\\n 走 unicode 字符串
     （tab 键码=焦点移动 vs \\t 字符插入；enter 键码=提交编辑 vs \\n 插入）。
  D3 holdKeyGlobalAsync 桩替换：官方 ParseKeyChord@0x25998 → FreshAXIsTrusted@0x259f8
     → InputHoldCancelledForSession@0x25a04 → InputWorker(env,fn,b,steady_clock
     deadline,fn,int,session)@0x25bf8（异步 down→等 deadline 可取消→up，lambda
     0x51048-0x511dc 键码事件流）。旧自建=单 unicode keyDown 桩（无时长/无会话/
     无 up——键码 0 自动重复失控风险）。
  D4 holdKeyToPid 和弦流：官方 QueueHoldKeyToPid $_0 lambda（0x4cad0-0x4cfe0）
     逐 token ModifierFlag/KeycodeForKey→CGEventCreateKeyboardEvent→SetFlags→
     PostToPid（20ms pacing 0x4cfdc-0x4cfe0）；旧自建单事件 flags 位承载。
  D5 typeTextToPidVerified 混合路径：官方 TypeTextToPidVerified@0x17898 调
     QueueTypeTextToPid(env,pid,u16text,bundle,verified,windowId)——与非 Verified
     同一混合注入队列；旧自建纯 PostUnicodeTextToPid 对。

本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换 → 写回。
--verify 模式只比对不写。锚失败非零退出并打印锚名。
用法：python3 keyboard-e2e-patch.py [generator.py 路径] [--verify]
"""
import sys
from pathlib import Path

PATCHES = []


def anchor(name, old, new):
    PATCHES.append((name, old, new))


# ============================================================
# P1 旧推断族退役 + 新全局键码/和弦/unicode 批助手（含前置声明）
# ============================================================
anchor(
    "P1a-unicode-global-helpers",
    """static bool PostUnicodeText(const std::string &text, bool keyDown, CGEventFlags flags = 0) {
  NSString *ns = [NSString stringWithUTF8String:text.c_str()];
  UniChar buf[256] = {0};
  NSUInteger len = MIN([ns length], (NSUInteger)255);
  [ns getCharacters:buf range:NSMakeRange(0, len)];
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), 0, keyDown);
  if (e == nullptr) return false;
  CGEventKeyboardSetUnicodeString(e, (UniCharCount)len, buf);
  if (flags != 0) CGEventSetFlags(e, flags);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}""",
    """// —— keyboard-e2e 批（2026-11-21）：全局键盘系切官方 ParseKeyChord 解析族 ——
// [S] 官方 PressKeyGlobal@0x225ac（首查在 AX 信任门 0x22648 前）/#2@0x22700（在途
// 锁内）、KeyDownGlobal@0x264d8、KeyUpGlobal@0x269c0、HoldKeyGlobal@0x252f4、
// HoldKeyGlobalAsync@0x25998 一律 bl ParseKeyChord(string)（token vector 族）；
// PostKeyEventGlobal@0x4f21c=KeycodeForKey→CGEventSourceCreate→Create→无条件
// SetFlags→CGEventPost（kCGHIDEventTap），无 unicode 兜底。旧推断族
// PostUnicodeText/KeyNameToCode/CharToAnsiCode/ResolveKeyChord/PostKeyEvent 退役。
// 解析器定义在 ToPid 段（下方），此处前置声明（默认实参保留在定义处）。
static bool ParseKeyToken(const std::string &tok, bool &isMod, uint32_t &modBit,
                          uint16_t &keycode, bool &needShift);
static bool ParseKeyChord(const std::string &text, uint16_t &keycode, uint32_t &mods,
                          bool &needShift,
                          std::vector<std::pair<std::string, uint32_t>> *modTokensOut,
                          std::string *finalKeyOut);
// [S] 键码名事件（官方 PostKeyEventGlobal@0x4f21c 等价）：ParseKeyToken 归一化名
// →键码，Create+无条件 SetFlags+Post(kCGHIDEventTap)；名不可解析→false 不注入。
static bool PostKeyEventGlobalByName(const std::string &name, bool keyDown,
                                     CGEventFlags flags) {
  bool isMod = false; uint32_t modBit = 0; uint16_t kc = 0; bool ns = false;
  if (!ParseKeyToken(name, isMod, modBit, kc, ns)) return false;
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), (CGKeyCode)kc, keyDown);
  if (e == nullptr) return false;
  CGEventSetFlags(e, flags);  // [S] 官方无条件 SetFlags（0x4f258）
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
// [S] 全局和弦完整序列（官方 PressKeyGlobal 0x228bc-0x22bac）：前向逐修饰 down
// （acc 累进）→终键 down/up（全量 acc）→20ms（0x2294c）→倒序修饰 up（acc 递减）
// →20ms（0x22a08）。pacing=0x1312d00ns=20ms（0x22940 movk 复核）。
static bool PostKeyChordGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey) {
  uint64_t acc = 0;
  bool ok = true;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobalByName(mt.first, true, (CGEventFlags)acc)) ok = false;
  }
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobalByName(finalKey, true, (CGEventFlags)acc)) ok = false;
    if (!PostKeyEventGlobalByName(finalKey, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x2294c
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
    acc &= ~(uint64_t)it->second;
    if (!PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x22a08
  return ok;
}
// [S] 半序列（官方 PostChordHalfGlobal@0x51d78，KeyDownGlobal/KeyUpGlobal 消费）：
// 前向逐修饰（acc 累进）→终键，均按 half 注入；尾部 20ms。
static bool PostChordHalfGlobal(
    const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, bool keyDown) {
  uint64_t acc = 0;
  bool ok = true;
  for (const auto &mt : modTokens) {
    acc |= mt.second;
    if (!PostKeyEventGlobalByName(mt.first, keyDown, (CGEventFlags)acc)) ok = false;
  }
  if (!finalKey.empty()) {
    if (!PostKeyEventGlobalByName(finalKey, keyDown, (CGEventFlags)acc)) ok = false;
  }
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
  return ok;
}
// [S] 全局 unicode 批（官方 TypeTextGlobal 0x22108-0x221b4）：单批 down+up 两事件，
// 各自 SetUnicodeString+显式 SetFlags(0)（0x22150-0x22178 w1=#0x0），批间 20ms。
static bool PostUnicodeChunkGlobal(const uint16_t *units, size_t n) {
  if (n == 0) return true;
  CGEventRef down = CGEventCreateKeyboardEvent(CuaEventSource(), 0, true);
  CGEventRef up = CGEventCreateKeyboardEvent(CuaEventSource(), 0, false);
  if (down == nullptr || up == nullptr) {
    if (down != nullptr) CFRelease(down);
    if (up != nullptr) CFRelease(up);
    return false;
  }
  CGEventKeyboardSetUnicodeString(down, (UniCharCount)n, units);
  CGEventKeyboardSetUnicodeString(up, (UniCharCount)n, units);
  CGEventSetFlags(down, (CGEventFlags)0);
  CGEventSetFlags(up, (CGEventFlags)0);
  CGEventPost(kCGHIDEventTap, down);
  CGEventPost(kCGHIDEventTap, up);
  CFRelease(down);
  CFRelease(up);
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // [S] 0x221b4
  return true;
}""")

# —— P1b/P1c/P1d/P1e：死代码族删除（锚=函数与注释块整体） ——
anchor(
    "P1b-remove-KeyNameToCode",
    """// [S] 键名→CGKeyCode 表：官方二进制 0xab3a4 起连续字符串簇逐字（return/enter/escape/esc/
// cmd/command/option/alt/control/ctrl/shift/tab/space/backspace/delete/capslock/f1..f16/
// help/home/pageup/forwarddelete/end/pagedown/left/right/down/up）。
static bool KeyNameToCode(const std::string &k, CGKeyCode *code) {
  struct Entry { const char *name; CGKeyCode code; };
  static const Entry table[] = {
    {"return", kVK_Return},          {"enter", kVK_ANSI_KeypadEnter},
    {"escape", kVK_Escape},          {"esc", kVK_Escape},
    {"cmd", kVK_Command},            {"command", kVK_Command},
    {"option", kVK_Option},          {"alt", kVK_Option},
    {"control", kVK_Control},        {"ctrl", kVK_Control},
    {"shift", kVK_Shift},            {"tab", kVK_Tab},
    {"space", kVK_Space},            {"backspace", kVK_Delete},
    {"delete", kVK_Delete},          {"capslock", kVK_CapsLock},
    {"help", kVK_Help},              {"home", kVK_Home},
    {"pageup", kVK_PageUp},          {"forwarddelete", kVK_ForwardDelete},
    {"end", kVK_End},                {"pagedown", kVK_PageDown},
    {"left", kVK_LeftArrow},         {"right", kVK_RightArrow},
    {"down", kVK_DownArrow},         {"up", kVK_UpArrow},
    {"f1", kVK_F1},  {"f2", kVK_F2},  {"f3", kVK_F3},  {"f4", kVK_F4},
    {"f5", kVK_F5},  {"f6", kVK_F6},  {"f7", kVK_F7},  {"f8", kVK_F8},
    {"f9", kVK_F9},  {"f10", kVK_F10}, {"f11", kVK_F11}, {"f12", kVK_F12},
    {"f13", kVK_F13}, {"f14", kVK_F14}, {"f15", kVK_F15}, {"f16", kVK_F16},
  };
  for (const Entry &e : table) {
    if (k == e.name) { *code = e.code; return true; }
  }
  return false;
}
""",
    "")
anchor(
    "P1c-remove-CharToAnsiCode",
    """// [I] 单字符→US ANSI 键码（a-z/A-Z/0-9/空格）；官方单字符路径不可安全观测，按标准键码表。
static bool CharToAnsiCode(char c, CGKeyCode *code) {
  static const CGKeyCode letters[26] = {
    kVK_ANSI_A, kVK_ANSI_B, kVK_ANSI_C, kVK_ANSI_D, kVK_ANSI_E, kVK_ANSI_F, kVK_ANSI_G,
    kVK_ANSI_H, kVK_ANSI_I, kVK_ANSI_J, kVK_ANSI_K, kVK_ANSI_L, kVK_ANSI_M, kVK_ANSI_N,
    kVK_ANSI_O, kVK_ANSI_P, kVK_ANSI_Q, kVK_ANSI_R, kVK_ANSI_S, kVK_ANSI_T, kVK_ANSI_U,
    kVK_ANSI_V, kVK_ANSI_W, kVK_ANSI_X, kVK_ANSI_Y, kVK_ANSI_Z};
  static const CGKeyCode digits[10] = {
    kVK_ANSI_0, kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3, kVK_ANSI_4,
    kVK_ANSI_5, kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8, kVK_ANSI_9};
  if (c >= 'a' && c <= 'z') { *code = letters[c - 'a']; return true; }
  if (c >= 'A' && c <= 'Z') { *code = letters[c - 'A']; return true; }
  if (c >= '0' && c <= '9') { *code = digits[c - '0']; return true; }
  if (c == ' ') { *code = kVK_Space; return true; }
  return false;
}
enum KeyResolveKind { kKeyResolveFail, kKeyResolveCode, kKeyResolveUnicode };
// [I] 按键和弦解析：'+' 分段，前段修饰键→flags，末键→键码或 unicode 单字符；
// 空/未知名/非末键段非修饰 → kKeyResolveFail（调用方返回 false 不注入）。
// 官方 pressKeyToPidVerified 有 invalid_key_chord 拒绝族（[S]），和弦解析形态按此推断。
static KeyResolveKind ResolveKeyChord(const std::string &text, CGEventFlags *flags,
                                      CGKeyCode *code, std::string *unicodeKey) {
  if (text.empty()) return kKeyResolveFail;
  CGEventFlags f = 0;
  size_t start = 0;
  std::string last;
  while (true) {
    size_t plus = text.find('+', start);
    std::string seg = text.substr(start, plus == std::string::npos ? std::string::npos : plus - start);
    if (seg.empty()) return kKeyResolveFail;
    if (plus == std::string::npos) { last = seg; break; }
    if (!ModifierSegFlags(seg, &f)) return kKeyResolveFail;
    start = plus + 1;
  }
  if (KeyNameToCode(last, code)) { *flags = f; return kKeyResolveCode; }
  if (last.size() == 1) {
    if (CharToAnsiCode(last[0], code)) { *flags = f; return kKeyResolveCode; }
    *flags = f; *unicodeKey = last; return kKeyResolveUnicode;  // 其它可打印 ASCII 单字符
  }
  // [I] 仅接受"单个 UTF-8 码点"：首字节决定长度且与总长一致；多字符未知名（如 "zzz"）
  // 一律 kKeyResolveFail → 调用方返回 false 不注入。
  unsigned char c0 = (unsigned char)last[0];
  size_t expect = (c0 >= 0xC2 && c0 <= 0xDF) ? 2
                : (c0 >= 0xE0 && c0 <= 0xEF) ? 3
                : (c0 >= 0xF0 && c0 <= 0xF4) ? 4 : 0;
  if (expect != 0 && last.size() == expect) { *flags = f; *unicodeKey = last; return kKeyResolveUnicode; }
  return kKeyResolveFail;
}
""",
    "")
anchor(
    "P1d-remove-PostKeyEvent",
    """// [I] 键码事件注入：官方导入 CGEventCreateKeyboardEvent/CGEventSetFlags（[S]）同族路径。
static bool PostKeyEvent(CGKeyCode code, bool keyDown, CGEventFlags flags) {
  CGEventRef e = CGEventCreateKeyboardEvent(CuaEventSource(), code, keyDown);
  if (e == nullptr) return false;
  if (flags != 0) CGEventSetFlags(e, flags);
  CGEventPost(kCGHIDEventTap, e);
  CFRelease(e);
  return true;
}
""",
    "")

# ============================================================
# P2 Mac_typeTextGlobal → 官方混合路径（D2）
# ============================================================
anchor(
    "P2-typeTextGlobal-mixed",
    """  if (ok) {
    ok = PostUnicodeText(text, true);
    if (ok) ok = PostUnicodeText(text, false);
  }
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}
Napi::Value Mac_pressKeyGlobal(const Napi::CallbackInfo &info) {""",
    """  if (ok) {
    // [S] keyboard-e2e D2：官方 TypeTextGlobal@0x21f34-0x221b4 逐 UTF-16 单元混合
    // 路径。bitmap 0x2600={\\t(9),\\n(10),\\r(13)}（0x21fa8 cmp #0xd + 0x21fb0 and
    // 0x2600）：\\t→"tab"（0x22010/0x22018 "enter"/"tab" 字面量 csel）、\\n/\\r→
    // "enter" 键码 tap（PostKeyEventGlobal down+up 0x22054/0x22068，flags=0），
    // \\r\\n 相邻合并为单次（0x21fe4-0x21ffc cinc x22）；键码单元出现时 pending 批
    // 先行 flush；批满 20 units flush（0x220d0 cmp #0x13）；每批=unicode down+up
    // 两事件（SetUnicodeString+显式 SetFlags(0)）+批间 20ms pacing（0x221b4）。
    // 旧整串单事件对≤255 units：>255 静默截断（官方全量插入）+ \\t/\\n 走 unicode
    // 字符串（tab 键码=焦点移动 vs \\t 字符插入；enter 键码=提交编辑）。
    NSString *whole = [NSString stringWithUTF8String:text.c_str()];
    std::vector<uint16_t> units((size_t)[whole length]);
    if ([whole length] > 0)
      [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];
    std::vector<uint16_t> pending;
    for (size_t i = 0; i < units.size() && ok; i++) {
      uint16_t ch = units[i];
      if (ch == 9 || ch == 10 || ch == 13) {
        if (!pending.empty()) {
          ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
          pending.clear();
          if (!ok) break;
        }
        const char *name = ch == 9 ? "tab" : "enter";
        if (ch == 13 && i + 1 < units.size() && units[i + 1] == 10) i++;  // [S] \\r\\n 合并
        ok = PostKeyEventGlobalByName(name, true, (CGEventFlags)0) &&
             PostKeyEventGlobalByName(name, false, (CGEventFlags)0) && ok;
      } else {
        pending.push_back(ch);
        if (pending.size() == 20) {
          ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
          pending.clear();
        }
      }
    }
    if (ok && !pending.empty()) ok = PostUnicodeChunkGlobal(pending.data(), pending.size());
  }
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}
Napi::Value Mac_pressKeyGlobal(const Napi::CallbackInfo &info) {""")

# ============================================================
# P3 Mac_pressKeyGlobal → 解析先行 + 全局和弦序列（D1）
# ============================================================
anchor(
    "P3-pressKeyGlobal-chord",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 ("") → false（空键文本不注入直接 false；v1 矩阵同）。
  if (key.empty()) return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x22648 AX 信任门（misc-review 批）
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);  // [I] 未知名不注入
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x22664 在途门（misc-review 批）
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;  // [S] 0xe72 校验后锁存（0xbc0 锁内读，官方锁序）
  }
  if (ok) ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                       : PostUnicodeText(unicodeKey, true, flags);
  if (ok) ok = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                       : PostUnicodeText(unicodeKey, false, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 ("") → false（ParseKeyChord 空表 anyToken=false 等价承载）。
  // [S] keyboard-e2e D1：官方解析先行（ParseKeyChord#1@0x225ac 在 AX 信任门 0x22648
  // 之前）；PostKeyEventGlobal@0x4f21c 纯键码无 unicode 兜底——单字符非表名（é 等）
  // 官方 false，旧自建 unicode 兜底注入=分歧。注入序列=PostKeyChordGlobal（前向
  // 修饰 down→终键 down/up→倒序修饰 up，20ms 双 pacing）。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x22648 AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x22664 在途门（misc-review 批）
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;  // [S] 0xe72 校验后锁存（0xbc0 锁内读，官方锁序）
  }
  if (ok) ok = PostKeyChordGlobal(modTokens, finalKey);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""")

# ============================================================
# P4/P5 Mac_keyDownGlobal / Mac_keyUpGlobal → 半序列（D1）
# ============================================================
anchor(
    "P4-keyDownGlobal-half",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26574 AX 信任门（misc-review 批）
  // [I] 与 pressKeyGlobal 同解析器（[S] 键名表共享）；空/未知名 → false 不注入。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26590 在途门
  const bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                          : PostUnicodeText(unicodeKey, true, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] keyboard-e2e D1：官方 KeyDownGlobal@0x264d8 bl ParseKeyChord（0x269c0 为
  // KeyUpGlobal 同族）→ PostChordHalfGlobal@0x51d78（前向修饰+终键按 half 注入，
  // acc 累进 flags）；纯键码无 unicode 兜底。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26574 AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26590 在途门
  const bool ok = PostChordHalfGlobal(modTokens, finalKey, true);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""")
anchor(
    "P5-keyUpGlobal-half",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26a5c AX 信任门（misc-review 批）
  // [I] 与 keyDownGlobal 对称（仅 keyUp 注入）。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26a78 在途门
  const bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                          : PostUnicodeText(unicodeKey, false, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] keyboard-e2e D1：与 keyDownGlobal 对称（KeyUpGlobal@0x269c0 ParseKeyChord →
  // PostChordHalfGlobal half=false）。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26a5c AX 信任门（misc-review 批）
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26a78 在途门
  const bool ok = PostChordHalfGlobal(modTokens, finalKey, false);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""")

# ============================================================
# P6 Mac_holdKeyGlobal → 官方同步 hold 序列（D1）
# ============================================================
anchor(
    "P6-holdKeyGlobal-seq",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);  // [I] 未知名不注入
  bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                    : PostUnicodeText(unicodeKey, true, flags);
  // [I] hold 语义=按下→保持 durationMs→松开（官方 [S] 导入 this_thread::sleep_for 佐证
  // 阻塞等待；同步布尔返回）。正时长阻塞 JS 线程——真机行为未验证，登记 limitation。
  if (ok) std::this_thread::sleep_for(std::chrono::milliseconds((long long)durationMs));
  bool okUp = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                      : PostUnicodeText(unicodeKey, false, flags);
  return Napi::Boolean::New(env, ok && okUp);
}""",
    """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [S] keyboard-e2e D1/D4：官方 HoldKeyGlobal@0x252f4 ParseKeyChord →
  // FreshAXIsTrusted@0x25354 → TryRunSynchronousInputSequence<lambda>@0x2536c（在途
  // 互斥+队列门内同步执行）。lambda=逐 token 键码事件流（0x4cad0-0x4cfe0 同构：
  // ModifierFlag/KeycodeForKey→Create→SetFlags→Post，20ms pacing 0x4cfdc-0x4cfe0）：
  // 前向修饰 down（acc 累进）→终键 down→保持 durationMs→终键 up（全量 acc）→
  // 倒序修饰 up（acc 递减）。
  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey))
    return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;
  }
  if (ok) {
    uint64_t acc = 0;
    for (const auto &mt : modTokens) {
      acc |= mt.second;
      if (!PostKeyEventGlobalByName(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }
      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    }
    if (ok && !finalKey.empty()) {
      ok = PostKeyEventGlobalByName(finalKey, true, (CGEventFlags)acc);
      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
    }
    if (ok) {
      if (!(durationMs <= 0))
        std::this_thread::sleep_for(std::chrono::milliseconds((long long)durationMs));
      if (!finalKey.empty())
        ok = PostKeyEventGlobalByName(finalKey, false, (CGEventFlags)acc);
      for (auto it = modTokens.rbegin(); ok && it != modTokens.rend(); ++it) {
        acc &= ~(uint64_t)it->second;
        ok = PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc);
        std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));
      }
    } else {
      // down 半途失败：尽力释放已按下修饰（官方 up 阶段尽力释放剩余，0x4995c 段语义）
      for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {
        acc &= ~(uint64_t)it->second;
        PostKeyEventGlobalByName(it->first, false, (CGEventFlags)acc);
      }
    }
  }
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}""")

# ============================================================
# P7 Mac_holdKeyGlobalAsync → InputWorker 等价（D3，桩退役）
# ============================================================
anchor(
    "P7-holdKeyGlobalAsync-worker",
    """Napi::Value Mac_holdKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x25558 前置门控 → resolved-false promise（[E] gated holdKeyGlobalAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return PromiseBool(info, false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(env,
        "holdKeyGlobalAsync(text, durationMs) expects a key text and a duration in milliseconds")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  return PromiseBool(info, PostUnicodeText(info[0].As<Napi::String>().Utf8Value(), true));
}""",
    """// —— keyboard-e2e D3：全局异步 hold 状态槽（官方 InputWorker+InputHoldCancelledForSession
// 的行为面等价承载；会话 key 归属：cancelInputHoldsForSession 按 session 匹配取消）。
static std::mutex g_globalHoldMutex;
static std::condition_variable g_globalHoldCv;
static bool g_globalHoldActive = false;
static bool g_globalHoldCancelled = false;
static std::string g_globalHoldSession;
// [S] 官方 HoldKeyGlobalAsync@0x25524：ParseKeyChord@0x25998 → FreshAXIsTrusted@0x259f8
// → InputHoldCancelledForSession@0x25a04（早退 promise false 两点 0x25a8c/0x25b28）→
// InputWorker(env,fn,b,steady_clock deadline,fn,int,session)@0x25bf8：异步 down 序列
// （lambda 0x51048 段键码事件）→等 deadline（可取消）→up 序列（0x51174/0x511dc）。
// 旧自建=单 unicode keyDown 桩（无时长/无会话/无 up，键码 0 自动重复失控风险）。
class HoldKeyGlobalAsyncWorker : public Napi::AsyncWorker {
 public:
  HoldKeyGlobalAsyncWorker(Napi::Env env,
                           std::vector<std::pair<std::string, uint32_t>> modTokens,
                           std::string finalKey, double durationMs, std::string session)
      : Napi::AsyncWorker(env), modTokens_(std::move(modTokens)),
        finalKey_(std::move(finalKey)), session_(std::move(session)),
        deadline_(std::chrono::steady_clock::now() +
                  std::chrono::duration_cast<std::chrono::steady_clock::duration>(
                      std::chrono::duration<double>(durationMs / 1000.0))),
        deferred_(Napi::Promise::Deferred::New(env)) {}
  Napi::Promise Promise() { return deferred_.Promise(); }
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
};
Napi::Value Mac_holdKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x25558 前置门控 → resolved-false promise（[E] gated holdKeyGlobalAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return PromiseBool(info, false);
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
    return PromiseBool(info, false);
  if (!AxTrustedNoPrompt()) return PromiseBool(info, false);
  {
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    if (g_globalHoldActive) return PromiseBool(info, false);  // 单槽
  }
  // down 序列（同步；官方 lambda 0x51048 段：前向修饰 down acc 累进+终键 down）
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
  }
  HoldKeyGlobalAsyncWorker *w = new HoldKeyGlobalAsyncWorker(
      env, modTokens, finalKey, durationMs, session);
  w->Queue();
  return w->Promise();
}""")

# ============================================================
# P8 cancelInputHoldsForSession → 增会话匹配的全局槽取消
# ============================================================
anchor(
    "P8-cancel-session-global-slot",
    """  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (!g_anySessionCancelDone) {
      g_anySessionCancelDone = true;
      CancelAllInputHoldsLocked();
    }
  }
  return Napi::Boolean::New(env, true);
}""",
    """  {
    std::lock_guard<std::mutex> lock(g_inputHoldMutex);
    if (!g_anySessionCancelDone) {
      g_anySessionCancelDone = true;
      CancelAllInputHoldsLocked();
    }
  }
  // keyboard-e2e D3：全局异步 hold 槽按 session 匹配取消（官方
  // InputHoldCancelledForSession(session) 会话归属语义的承载面）。
  {
    std::string session = info[0].As<Napi::String>().Utf8Value();
    std::lock_guard<std::mutex> lock(g_globalHoldMutex);
    if (g_globalHoldActive && (session == g_globalHoldSession || session.empty())) {
      g_globalHoldCancelled = true;
      g_globalHoldCv.notify_all();
    }
  }
  return Napi::Boolean::New(env, true);
}""")

# ============================================================
# P9 typeTextToPid 混合路径抽共享 helper + Verified 复用（D5）
# ============================================================
anchor(
    "P9a-typetext-mixed-helper",
    """  NSString *whole = [NSString stringWithUTF8String:text.c_str()];
  std::vector<uint16_t> units([whole length]);
  if ([whole length] > 0) [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];
  const uint64_t kKeycodeBitmap = 0x2000ac2000002400ULL;  // [S] 0x4696c-0x46974 逐字
  std::vector<uint16_t> pending;
  bool ok = true;
  for (size_t i = 0; i < units.size() && ok; i++) {
    uint16_t ch = units[i];
    bool digit = ch >= 0x30 && ch <= 0x39;  // [S] 0x46948
    bool bitmap = ch <= 0x3d && ((kKeycodeBitmap >> ch) & 1ULL) != 0;  // [S] 0x46960/0x46978
    uint16_t kc = 0;
    bool shift = false;
    if ((!digit && !bitmap) ||
        !KeycodeForChar(ch, kc, shift, KeyboardLayoutKeymap())) {  // [S] 0x46994 miss→批
      pending.push_back(ch);
      continue;
    }
    if (!pending.empty()) {  // [S] 0x469b0 批非空先行 flush
      NSString *batch = [NSString stringWithCharacters:(const unichar *)pending.data()
                                                length:pending.size()];
      ok = PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", true, windowId) &&
           PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", false, windowId);
      pending.clear();
      if (!ok) break;
    }
    ok = PostKeyEventToPid(pid, kc, 0, shift, true, windowId) &&
         PostKeyEventToPid(pid, kc, 0, shift, false, windowId);
  }
  if (ok && !pending.empty()) {
    NSString *batch = [NSString stringWithCharacters:(const unichar *)pending.data()
                                              length:pending.size()];
    ok = PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", true, windowId) &&
         PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", false, windowId);
  }
  return PromiseBool(info, ok);
}""",
    """  return PromiseBool(info, TypeTextToPidMixed(pid, text, windowId));
}""")
anchor(
    "P9b-typetext-mixed-helper-def",
    """Napi::Value Mac_typeTextToPid(const Napi::CallbackInfo &info) {""",
    """// [S] keyboard-e2e D5：官方 TypeTextToPidVerified@0x17898 调同一
// QueueTypeTextToPid(env,pid,u16text,bundle,verified,windowId)——Verified 与非
// Verified 共用混合注入队列；旧自建 Verified 纯 PostUnicodeTextToPid 对=分歧
//（键码单元保真：数字/位图字符走真实键码 down/up）。
static bool TypeTextToPidMixed(int32_t pid, const std::string &text, uint32_t windowId) {
  NSString *whole = [NSString stringWithUTF8String:text.c_str()];
  std::vector<uint16_t> units([whole length]);
  if ([whole length] > 0) [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];
  const uint64_t kKeycodeBitmap = 0x2000ac2000002400ULL;  // [S] 0x4696c-0x46974 逐字
  std::vector<uint16_t> pending;
  bool ok = true;
  for (size_t i = 0; i < units.size() && ok; i++) {
    uint16_t ch = units[i];
    bool digit = ch >= 0x30 && ch <= 0x39;  // [S] 0x46948
    bool bitmap = ch <= 0x3d && ((kKeycodeBitmap >> ch) & 1ULL) != 0;  // [S] 0x46960/0x46978
    uint16_t kc = 0;
    bool shift = false;
    if ((!digit && !bitmap) ||
        !KeycodeForChar(ch, kc, shift, KeyboardLayoutKeymap())) {  // [S] 0x46994 miss→批
      pending.push_back(ch);
      continue;
    }
    if (!pending.empty()) {  // [S] 0x469b0 批非空先行 flush
      NSString *batch = [NSString stringWithCharacters:(const unichar *)pending.data()
                                                length:pending.size()];
      ok = PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", true, windowId) &&
           PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", false, windowId);
      pending.clear();
      if (!ok) break;
    }
    ok = PostKeyEventToPid(pid, kc, 0, shift, true, windowId) &&
         PostKeyEventToPid(pid, kc, 0, shift, false, windowId);
  }
  if (ok && !pending.empty()) {
    NSString *batch = [NSString stringWithCharacters:(const unichar *)pending.data()
                                              length:pending.size()];
    ok = PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", true, windowId) &&
         PostUnicodeTextToPid(pid, batch ? [batch UTF8String] : "", false, windowId);
  }
  return ok;
}
Napi::Value Mac_typeTextToPid(const Napi::CallbackInfo &info) {""")
anchor(
    "P9c-typetext-verified-mixed",
    """  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  bool ok = PostUnicodeTextToPid(pid, text, true, 0);
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, 0);
  return PromiseBool(info, ok);
}""",
    """  // [E] keyboard-e2e（2026-11-21 官方实测）：expectedBundleId 为空串 →
  // {"ok":false,"error":"invalid_target"}（非 "rejected"）；[S] 官方
  // TypeTextToPidVerified@0x178c8 "invalid_target" 字面量同源（QueueTypeTextToPid
  // 内部对空 bundle 的验证前置拒绝）。非空不匹配/NP → "rejected" 不变。
  if (bundle.empty()) return PromiseRejected(info, "invalid_target");
  if (pid <= 0 || !BundleMatches(pid, bundle)) return PromiseRejected(info, "rejected");
  return PromiseBool(info, TypeTextToPidMixed(pid, text, 0));
}""")

# ============================================================
# P10 PostKeyChordOfficial 拆 Down/Up 半段（供 holdKeyToPid 复用）
# ============================================================
anchor(
    "P10-chord-half-split",
    """static bool PostKeyChordOfficial(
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
}""",
    """static bool PostKeyChordOneToPid(int32_t pid, const std::string &tok, uint64_t flags,
                                bool keyDown, uint32_t windowId) {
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
}
// [S] keyboard-e2e D4：down 半段（前向修饰 down 累进+终键 down）——官方 hold
// lambda $_0（0x4cad0-0x4cfe0）同构，pressKeyToPid 序列前半复用。
static bool PostKeyChordToPidDown(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  uint64_t acc = 0;
  for (const auto &mt : modTokens) {  // ① 前向 down（累进）
    acc |= mt.second;                 // [S] 0x496b8 orr（含本位后 SetFlags）
    if (!PostKeyChordOneToPid(pid, mt.first, acc, true, windowId)) return false;
  }
  if (!finalKey.empty()) {  // ② 终键 down（全量 flags）
    if (!PostKeyChordOneToPid(pid, finalKey, acc, true, windowId)) return false;
  }
  return true;
}
// [S] keyboard-e2e D4：up 半段（终键 up 全量 acc+倒序修饰 up 递减）——官方 hold
// 结束/取消释放路径与 pressKeyToPid 序列后半同构。
static bool PostKeyChordToPidUp(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  uint64_t acc = 0;
  for (const auto &mt : modTokens) acc |= mt.second;
  bool ok = true;
  if (!finalKey.empty())
    ok = PostKeyChordOneToPid(pid, finalKey, acc, false, windowId);
  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {  // ③ 倒序 up（递减）
    acc &= ~(uint64_t)it->second;  // [S] 0x4999c bic（先摘位再 SetFlags）
    if (!PostKeyChordOneToPid(pid, it->first, acc, false, windowId)) ok = false;
  }
  return ok;
}
static bool PostKeyChordOfficial(
    int32_t pid, const std::vector<std::pair<std::string, uint32_t>> &modTokens,
    const std::string &finalKey, uint32_t windowId) {
  if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId)) return false;
  bool ok = PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
  std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));  // ④ 0x1312d00ns
  return ok;
}""")

# ============================================================
# P11 holdKeyToPid → 和弦流 down/up（D4）
# ============================================================
anchor(
    "P11a-hold-entry-chord",
    """struct InputHoldEntry {
  uint64_t id;
  int32_t pid;
  uint16_t keycode;
  uint32_t mods;
  bool needShift;
  uint32_t windowId;
  std::chrono::steady_clock::time_point deadline;
  bool cancelled;
};""",
    """struct InputHoldEntry {
  uint64_t id;
  int32_t pid;
  uint16_t keycode;
  uint32_t mods;
  bool needShift;
  uint32_t windowId;
  std::chrono::steady_clock::time_point deadline;
  bool cancelled;
  // keyboard-e2e D4：和弦流承载（官方 hold 逐 token 键码事件，单 keycode+flags
  // 不再是全部信息）
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
};""")
anchor(
    "P11b-hold-worker-up",
    """    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
      InputHoldEntry *x = FindInputHoldLocked(id_);
      return x == nullptr || x->cancelled;
    });
    RemoveInputHoldLocked(id_);
    lock.unlock();
    ok_ = !cancelled;
    // [I] 取消路径同样补发 keyUp 防按键滞留（官方侧仅可观测 resolve false）。
    PostKeyEventToPid(copy.pid, copy.keycode, copy.mods, copy.needShift, false, copy.windowId);
  }""",
    """    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {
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
  }""")
anchor(
    "P11c-hold-queue-chord",
    """  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  if (!ParseKeyChord(text, keycode, mods, needShift)) return PromiseBool(info, false);
  if (!(durationSeconds > 0 && durationSeconds <= 30.0)) return PromiseBool(info, false);
  if (!PostKeyEventToPid(pid, keycode, mods, needShift, true, windowId))
    return PromiseBool(info, false);
  InputHoldEntry h{};
  h.id = g_nextInputHoldId++;
  h.pid = pid;
  h.keycode = keycode;
  h.mods = mods;
  h.needShift = needShift;
  h.windowId = windowId;""",
    """  uint16_t keycode = 0;
  uint32_t mods = 0;
  bool needShift = false;
  std::vector<std::pair<std::string, uint32_t>> modTokens;
  std::string finalKey;
  if (!ParseKeyChord(text, keycode, mods, needShift, &modTokens, &finalKey))
    return PromiseBool(info, false);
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
  h.finalKey = finalKey;""")
anchor(
    "P11d-hold-queue-race-up",
    """    if (g_inputQueueClosed || !g_inputHolds.empty()) {
      PostKeyEventToPid(pid, keycode, mods, needShift, false, windowId);
      return PromiseBool(info, false);
    }""",
    """    if (g_inputQueueClosed || !g_inputHolds.empty()) {
      PostKeyChordToPidUp(pid, modTokens, finalKey, windowId);
      return PromiseBool(info, false);
    }""")


def main() -> int:
    argv = [a for a in sys.argv[1:] if a != "--verify"]
    verify = "--verify" in sys.argv[1:]
    gen = Path(argv[0]) if argv else Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"
    src = gen.read_text(encoding="utf-8")
    applied = 0
    for name, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            print(f"ANCHOR-FAIL {name}: count={n}")
            return 1
        if not verify:
            src = src.replace(old, new, 1)
        applied += 1
    if not verify:
        gen.write_text(src, encoding="utf-8")
        print(f"applied {applied} patches → {gen}")
    else:
        print(f"verify: {applied} anchors all unique in {gen} (no write)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
