#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""键盘布局与输入微分歧批次补丁（2026-11-21）。

域名：keyboard-input-divergence（键盘布局与输入微分歧）
官方=3.18.2 发行物 ax_native.node（sha256 a468e3b1…）；自建=生成器 11949 行基线产物。
范围（批次 6）：
  ① KeyboardLayoutKeymap() 布局感知键位缓存（TIS/UCKeyTranslate 直链，内联于
     QueueTypeTextToPid@0x44840，锁 0xbbb08/缓存 0xbbfa0/SourceID 0xbbfe0）
     + KeycodeForChar(u16,map&) 新签名与 ASCII fallback 跳转表（0xa4eae 0x76 项全解码）
  ② CGEventCreateScrollWheelEvent2 六参形态（官方 3 调用点 0x1bba8/0x1ebd0/0x59494
     统一 (src, kCGScrollEventUnitPixel, 2, v, h, 0)）替换 4 处 variadic 旧 API
  ③ T 级导出对齐：ZCodePostKeyboardEventToWindow@0x525f8 / SetCpsActivationDisabled@0x52784
     （官方 T 符号；旧自建为匿名 ns 内 t 符号 ZCodePostKeyboardEventToWindowEq /
     Mac_setCpsActivationDisabled，JS 导出面已一致、本批补 C++ 链接器符号面）
  ④ ClickElementAtPoint 第二守卫构造点 0xeba0 接入（make_unique<SyntheticFocusGuard>
     0x3e4d8 实例化 + AXUIElementPerformAction×clicks 循环 0xebd8-0xebf4；
     守卫类批次 5i-1 已建，第一消费点=PerformAction，本批接入登记遗留的第二点）
  ⑤ 批次 4 遗留 'return'/'escape' 解析来源闭合：官方 LowerTrim@0x48c58 是
     lower+trim+别名归一化（cmd/⌘→command 0x49070、return→enter 0x490ac、
     escape→esc 0x490e0、option→alt 0x48ff4、control→ctrl 0x48f48）——
     KeycodeForKey 84 项静态表（0x4a9e0 mov w2,#0x54 全 dump）无 return/escape，
     'return'→'enter'(36)/'escape'→'esc'(53) 经归一化命中；同步修复行为差
     "cmd+none"/"a+none"→true（none 特判 0x48a3c）与 9-token→false（0x48a88 cmp #8）
  ⑥ typeTextToPid 混合注入路径（官方 0x46930 逐 UTF-16 单元：数字快径 0x46948
     + 位图 0x2000ac2000002400 命中 {\\n,\\r,%,*,+,-,/,=} 走 KeycodeForChar 键码对，
     其余累积 u16 批走 PostUnicodeTextToPid；键码字符先行 flush 0x469b0-0x469c0）

证据链全文见 batches/keyboard-input-divergence.md。
本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换/插入 → 写回。
assert 失败非零退出并打印锚名。
"""
import sys
from pathlib import Path

GENERATOR = Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"

# (锚名, 旧文本, 新文本)。旧文本必须在生成器中恰好出现一次。
PATCHES = [
    # ============================================================
    # P1+P2 KeyboardLayoutKeymap 新增 + KeycodeForChar 重构
    # （旧 KeycodeForChar(char) 整函数替换为 map 版+前置新函数）
    # ============================================================
    (
        "P1-P2-keyboard-layout-keymap",
        """static bool KeycodeForChar(char c, uint16_t &keycode, bool &needShift) {
  // [S] 字面量池 0xab2xx 按 kVK ANSI 键码序（a s d f h g z c v q w e r 2 3 4 6 5 …）；
  // x/y/t/1 等字面量疑被链接器与池外同串合并而缺席，按标准 kVK_ANSI_* 表补全 [I]。
  // 注意 'a' 的键码恰为 0——不可用 0 当失败哨兵，改 bool 返回。
  static const std::map<char, uint16_t> kChars = {
      {'a', 0},  {'s', 1},  {'d', 2},  {'f', 3},  {'h', 4},   {'g', 5},   {'z', 6},
      {'x', 7},  {'c', 8},  {'v', 9},  {'b', 11}, {'q', 12},  {'w', 13},  {'e', 14},
      {'r', 15}, {'y', 16}, {'t', 17}, {'1', 18}, {'2', 19},  {'3', 20},  {'4', 21},
      {'6', 22}, {'5', 23}, {'=', 24},  {'9', 25}, {'7', 26},  {'-', 27},  {'8', 28},
      // [S] 2026-11-20 KeycodeForKey@0x49e04 静态 map 逐对反汇编修正（literal 键→
      // 前置 str 值配对）：p 34→35、补 i=34、l 35→37、j 36→38、' 37→39、k 38→40、
      // ; 39→41、\\ 40→42（原表六键偏小 2，值错在 NP 探针不可观测；[E]
      // pressKeyToPid(NP,"i")→false 暴露缺键，官方 map dump 无该缺漏）。
      {'0', 29}, {']', 30}, {'o', 31}, {'u', 32}, {'[', 33},  {'i', 34},  {'p', 35},
      {'l', 37}, {'j', 38}, {'\\'', 39},{'k', 40}, {';', 41}, {'\\\\', 42},  {',', 43},
      {'/', 44}, {'n', 45}, {'m', 46}, {'.', 47},
  };
  needShift = false;
  if (c >= 'A' && c <= 'Z') {
    std::map<char, uint16_t>::const_iterator it = kChars.find((char)(c - 'A' + 'a'));
    if (it == kChars.end()) return false;
    needShift = true;  // [E] "A"/"B"/"Z"→true
    keycode = it->second;
    return true;
  }
  std::map<char, uint16_t>::const_iterator it = kChars.find(c);
  if (it == kChars.end()) return false;
  keycode = it->second;
  return true;
}""",
        """// —— 6 批（2026-11-21）键盘布局感知：官方 KeyboardLayoutKeymap() 复刻 ——
// [S] 官方无独立符号（整体内联于 QueueTypeTextToPid@0x44840；函数名由
// nm __ZZN12_GLOBAL__N_120KeyboardLayoutKeymapEvE10cacheMutex@0xbbb08 证实）：
// 返回 shared_ptr<const unordered_map<u16,pair<u16,bool>>>（缓存指针 0xbbfa0/
// 控制块 0xbbfa8——0x44f04-0x44f34 旧块 __release_weak 交接；InputSourceID
// 缓存串 0xbbfe0）。currentId=LayoutInputSource→kTISPropertyInputSourceID→
// CFStringGetCString→std::string（0x44900-0x44b4c）；lock 后比对，未命中重建：
// autoreleasepool 内 TISCopyCurrentKeyboardLayoutInputSource →
// TISGetInputSourceProperty(kTISPropertyUnicodeKeyLayoutData) → CFDataGetBytePtr
// （0x44bec-0x44c18），keycode 0..0x7f（0x44c40 cmp #0x7f）双轮 {modifier=0,
// shiftKeyMask=0x200}：UCKeyTranslate(layout, keycode, kUCKeyActionDisplay=3,
// modifier, LMGetKbdType(), 0, &deadState, max=4, &produced, buf)
// （0x44c98-0x44cc4 逐寄存器）；err!=0/produced==0 跳过（0x44cc8/0x44cd0），
// ch=buf[0] 已在表不覆盖（先 keycode 优先、base 优先，0x44cdc-0x44e60 内联
// find），emplace(ch,(keycode,shift))。失败路径（source/layout 缺）产出空表
// 仍缓存并更新 SourceID（0x44e64-0x44f6c）。本实现以 mutex+值缓存等价承载
// （shared_ptr 交换语义 JS 不可观测）。
static const std::unordered_map<uint16_t, std::pair<uint16_t, bool>> &KeyboardLayoutKeymap() {
  static std::mutex s_cacheMutex;      // [S] 0xbbb08
  static std::unordered_map<uint16_t, std::pair<uint16_t, bool>> s_cached;  // [S] 0xbbfa0
  static std::string s_cachedSourceId;  // [S] 0xbbfe0
  std::string sourceId;  // [S] kTISPropertyInputSourceID（0x44a1c literal pool 0xb4298）
  @autoreleasepool {
    TISInputSourceRef src = TISCopyCurrentKeyboardLayoutInputSource();
    if (src != nullptr) {
      CFTypeRef sid = TISGetInputSourceProperty(src, kTISPropertyInputSourceID);
      if (sid != nullptr && CFGetTypeID(sid) == CFStringGetTypeID()) {
        char buf[64];
        if (CFStringGetCString((CFStringRef)sid, buf, sizeof(buf), kCFStringEncodingUTF8))
          sourceId = buf;  // [S] strlen+SSO 构造 0x44aa0-0x44b4c
      }
      CFRelease(src);  // [S] currentId 源 0x44a94
    }
  }
  std::lock_guard<std::mutex> lock(s_cacheMutex);
  if (!s_cachedSourceId.empty() && s_cachedSourceId == sourceId) return s_cached;  // [S] memcmp 快路径 0x44b70-0x44bd0
  s_cached.clear();
  @autoreleasepool {
    TISInputSourceRef src = TISCopyCurrentKeyboardLayoutInputSource();
    if (src != nullptr) {
      CFDataRef layoutData =
          (CFDataRef)TISGetInputSourceProperty(src, kTISPropertyUnicodeKeyLayoutData);
      if (layoutData != nullptr) {  // [S] 0x44c10 cbz → 空表仍缓存
        const UInt8 *layout = CFDataGetBytePtr(layoutData);  // [S] 0x44c14
        for (uint16_t keycode = 0; keycode < 0x80; keycode++) {
          for (int shift = 0; shift < 2; shift++) {
            UniChar buf[4] = {0};
            UniCharCount produced = 0;
            UInt32 deadState = 0;
            OSStatus st = UCKeyTranslate((const UCKeyboardLayout *)layout,
                                         keycode, 3 /*kUCKeyActionDisplay*/,
                                         shift ? 0x200 /*shiftKeyMask*/ : 0,
                                         LMGetKbdType(), 0, &deadState, 4, &produced, buf);
            if (st != 0 || produced == 0) continue;
            if (s_cached.count(buf[0]) == 0)  // [S] 先到先得（keycode 升序=base 优先）
              s_cached.emplace(buf[0], std::make_pair(keycode, shift != 0));
          }
        }
      }
      CFRelease(src);  // [S] 0x44e64
    }
  }
  s_cachedSourceId = sourceId;  // [S] 0x44f6c
  return s_cached;
}
// [S] 官方 KeycodeForChar(u16,u16&,bool&,const unordered_map<u16,pair<u16,bool>>&)@0x46d54：
// 先查布局 map（命中 0x46e90：keycode=[node+0x12]、needShift=[node+0x14]→true）；
// miss 且 ch∈[0x9,0x7e]（0x46e44 sub #0x9/cmp #0x75）走 ASCII fallback 跳转表
// （0xa4eae 0x76 项 python 全解码 2026-11-21）：\\t→48、\\n/\\r→36(0x46eb4)、
// ' '→49、'`'→50、小写/数字/基础标点=旧 kChars 值（与 0.6.5 线一致，批次 5
// 修正表已吻合）、A-Z→+0x20 递归（0x46e68，递归返回值写回 needShift 0x46e7c）、
// shift 标点族各带 needShift=1（共享尾 0x474c8 strb #1）：
//   !→18 "→39 #→20 $→21 %→23 &→26 (→25 )→29 *→28 +→24 :→41 <→43 >→47
//   ?→44 @→19 ^→22 _→27 {→33 |→42 }→30 ~→50
// 其余控制字符（0x0b/0x0c/0x0e-0x1f）false（0x46e80 直 ret）；>0x7e false。
static bool KeycodeForChar(uint16_t c, uint16_t &keycode, bool &needShift,
                           const std::unordered_map<uint16_t, std::pair<uint16_t, bool>> &keymap) {
  std::unordered_map<uint16_t, std::pair<uint16_t, bool>>::const_iterator it = keymap.find(c);
  if (it != keymap.end()) {  // [S] 0x46d6c-0x46dbc 内联 hash find
    keycode = it->second.first;
    needShift = it->second.second;
    return true;
  }
  needShift = false;  // [S] 入口清零 0x46d68
  if (c >= 'A' && c <= 'Z') {  // [S] 0x46e68 add #0x20 递归
    bool r = KeycodeForChar((uint16_t)(c - 'A' + 'a'), keycode, needShift, keymap);
    needShift = r;  // [S] 0x46e7c strb w0,[x19]：递归返回值覆盖 needShift（大写恒 shift 位）
    return r;
  }
  if (c < 0x9 || c > 0x7e) return false;  // [S] 0x46e44-0x46e4c
  switch (c) {
    case '\\t': keycode = 48; return true;              // [S] 0x471f0
    case '\\n': case '\\r': keycode = 36; return true;  // [S] 0x46eb4（kVK_Return）
    case ' ': keycode = 49; return true;
    case '`': keycode = 50; return true;
    // shift 标点族（共享尾 0x474c8：strh 键码 + strb #1 → needShift）
    case '!': keycode = 18; needShift = true; return true;
    case '@': keycode = 19; needShift = true; return true;
    case '#': keycode = 20; needShift = true; return true;
    case '$': keycode = 21; needShift = true; return true;
    case '%': keycode = 23; needShift = true; return true;
    case '^': keycode = 22; needShift = true; return true;
    case '&': keycode = 26; needShift = true; return true;
    case '*': keycode = 28; needShift = true; return true;
    case '(': keycode = 25; needShift = true; return true;
    case ')': keycode = 29; needShift = true; return true;
    case '_': keycode = 27; needShift = true; return true;
    case '+': keycode = 24; needShift = true; return true;
    case ':': keycode = 41; needShift = true; return true;
    case '<': keycode = 43; needShift = true; return true;
    case '>': keycode = 47; needShift = true; return true;
    case '?': keycode = 44; needShift = true; return true;
    case '{': keycode = 33; needShift = true; return true;
    case '}': keycode = 30; needShift = true; return true;
    case '|': keycode = 42; needShift = true; return true;
    case '~': keycode = 50; needShift = true; return true;
    case '"': keycode = 39; needShift = true; return true;
    // 基础面（0.6.5 线 kChars 值与 3.18.2 fallback 表逐值一致——跳转表逐 case 核对）
    case 'a': keycode = 0; return true;
    case 's': keycode = 1; return true;
    case 'd': keycode = 2; return true;
    case 'f': keycode = 3; return true;
    case 'h': keycode = 4; return true;
    case 'g': keycode = 5; return true;
    case 'z': keycode = 6; return true;
    case 'x': keycode = 7; return true;
    case 'c': keycode = 8; return true;
    case 'v': keycode = 9; return true;
    case 'b': keycode = 11; return true;
    case 'q': keycode = 12; return true;
    case 'w': keycode = 13; return true;
    case 'e': keycode = 14; return true;
    case 'r': keycode = 15; return true;
    case 'y': keycode = 16; return true;
    case 't': keycode = 17; return true;
    case '1': keycode = 18; return true;
    case '2': keycode = 19; return true;
    case '3': keycode = 20; return true;
    case '4': keycode = 21; return true;
    case '6': keycode = 22; return true;
    case '5': keycode = 23; return true;
    case '=': keycode = 24; return true;
    case '9': keycode = 25; return true;
    case '7': keycode = 26; return true;
    case '-': keycode = 27; return true;
    case '8': keycode = 28; return true;
    case '0': keycode = 29; return true;
    case ']': keycode = 30; return true;
    case 'o': keycode = 31; return true;
    case 'u': keycode = 32; return true;
    case '[': keycode = 33; return true;
    case 'i': keycode = 34; return true;
    case 'p': keycode = 35; return true;
    case 'l': keycode = 37; return true;
    case 'j': keycode = 38; return true;
    case '\\'': keycode = 39; return true;
    case 'k': keycode = 40; return true;
    case ';': keycode = 41; return true;
    case '\\\\': keycode = 42; return true;
    case ',': keycode = 43; return true;
    case '/': keycode = 44; return true;
    case 'n': keycode = 45; return true;
    case 'm': keycode = 46; return true;
    case '.': keycode = 47; return true;
    default: return false;  // 0x0b/0x0c/0x0e-0x1f 控制字符（0x46e80）
  }
}""",
    ),
    # ============================================================
    # P3 ParseKeyToken：LowerTrim 别名归一化 + KeycodeForKey 84 项官方表
    # ============================================================
    (
        "P3-parse-key-token",
        """  isMod = false; modBit = 0; keycode = 0; needShift = false;
  std::string low;
  low.reserve(tok.size());
  for (size_t i = 0; i < tok.size(); i++) {
    char c = tok[i];
    low.push_back((char)((c >= 'A' && c <= 'Z') ? c - 'A' + 'a' : c));
  }
  if (low == "cmd" || low == "command" || tok == "\\xe2\\x8c\\x98") {
    isMod = true; modBit = kCGEventFlagMaskCommand; return true;
  }
  if (low == "option" || low == "alt") { isMod = true; modBit = kCGEventFlagMaskAlternate; return true; }
  if (low == "control" || low == "ctrl") { isMod = true; modBit = kCGEventFlagMaskControl; return true; }
  if (low == "shift") { isMod = true; modBit = kCGEventFlagMaskShift; return true; }
  static const std::map<std::string, uint16_t> kNames = {
      // [S] 官方 KeycodeForKey map "enter"→36（kVK_Return；0x4a358 mov #0x24 先于
      // 0x4a364 literal "enter"）；"return" 键不在 map dump 但 [E]
      // pressKeyToPid(NP,"return")→true，按实测保留 36。旧 enter=76（KeypadEnter）
      // 无官方 map 依据，值差异 NP 探针不可观测。
      {"return", 36},    {"enter", 36},   {"escape", 53},   {"esc", 53},
      {"tab", 48},       {"space", 49},   {"`", 50},        {"backspace", 51},
      {"delete", 51},    {"capslock", 57},{"help", 114},    {"home", 115},
      {"pageup", 116},   {"forwarddelete", 117}, {"end", 119}, {"pagedown", 121},
      {"left", 123},     {"right", 124},  {"down", 125},    {"up", 126},
      {"f1", 122},       {"f2", 120},     {"f3", 99},       {"f4", 118},
      {"f5", 96},        {"f6", 97},      {"f7", 98},       {"f8", 100},
      {"f9", 101},       {"f10", 109},    {"f11", 103},     {"f12", 111},
      {"f13", 105},      {"f14", 107},    {"f15", 113},     {"f16", 106},
  };
  std::map<std::string, uint16_t>::const_iterator it = kNames.find(low);
  if (it != kNames.end()) { keycode = it->second; return true; }
  if (tok.size() == 1) {  // [E] 单字符；"!"/"é"/"中"→false
    uint16_t kc = 0;
    bool ns = false;
    if (KeycodeForChar(tok[0], kc, ns)) {
      keycode = kc;
      needShift = ns;
      return true;
    }
  }
  return false;
}""",
        """  isMod = false; modBit = 0; keycode = 0; needShift = false;
  std::string low;
  low.reserve(tok.size());
  for (size_t i = 0; i < tok.size(); i++) {
    char c = tok[i];
    low.push_back((char)((c >= 'A' && c <= 'Z') ? c - 'A' + 'a' : c));
  }
  // [S] 2026-11-21 批次 6 ⑤：官方 LowerTrim@0x48c58 = lower+trim+别名归一化
  // （逐指令 0x48e04-0x48f44）：cmd/⌘→command（0x49070 SSO 写 7 字节）、
  // return→enter（0x490ac 写 5 字节）、escape→esc（0x490e0 写 3 字节）、
  // option→alt（0x48ff4）、control→"ctrl"（0x48f48 literal 串构造）。
  // 批次 4 遗留疑问（'return'/'escape' 不在 KeycodeForKey map 但 [E] 有效）
  // 就此闭合：归一化后以 'enter'(36)/'esc'(53) 命中 84 项静态表。
  if (low == "cmd" || tok == "\\xe2\\x8c\\x98") low = "command";
  else if (low == "return") low = "enter";
  else if (low == "escape") low = "esc";
  else if (low == "option") low = "alt";
  else if (low == "control") low = "ctrl";
  // [S] 官方 ModifierFlag@0x49be0：command→0x100000、alt→0x80000（0x49cac len3
  // "alt"）、ctrl→0x40000（0x49c88 len4）、shift→0x20000（0x49c58 len5）；双形式
  // （cmd/control/option）由归一化收敛后命中。
  if (low == "command") { isMod = true; modBit = kCGEventFlagMaskCommand; return true; }
  if (low == "alt") { isMod = true; modBit = kCGEventFlagMaskAlternate; return true; }
  if (low == "ctrl") { isMod = true; modBit = kCGEventFlagMaskControl; return true; }
  if (low == "shift") { isMod = true; modBit = kCGEventFlagMaskShift; return true; }
  // [S] 官方 KeycodeForKey@0x49e04 静态 84 项 initializer_list 表
  // （0x4a9e0 mov w2,#0x54=84；0x49eb0-0x4a9cc 逐对反汇编全 dump 2026-11-21，
  // 'a'=0 经 str wzr、backspace/delete 同 w22=0x33）。与旧表差异：删 return/
  // escape 双形式（由归一化承载）、补 command/shift/alt/ctrl 四修饰名（官方
  // 纯修饰 chord 路径 0x497c4 也查本表发键码）、f1/f2/f4/f15+方向/翻页族齐备。
  static const std::map<std::string, uint16_t> kNames = {
      {"a", 0},    {"s", 1},    {"d", 2},    {"f", 3},    {"h", 4},
      {"g", 5},    {"z", 6},    {"x", 7},    {"c", 8},    {"v", 9},
      {"b", 11},   {"q", 12},   {"w", 13},   {"e", 14},   {"r", 15},
      {"y", 16},   {"t", 17},   {"1", 18},   {"2", 19},   {"3", 20},
      {"4", 21},   {"6", 22},   {"5", 23},   {"=", 24},   {"9", 25},
      {"7", 26},   {"-", 27},   {"8", 28},   {"0", 29},   {"]", 30},
      {"o", 31},   {"u", 32},   {"[", 33},   {"i", 34},   {"p", 35},
      {"enter", 36},
      {"l", 37},   {"j", 38},   {"'", 39},   {"k", 40},   {";", 41},
      {"\\\\", 42},   {",", 43},   {"/", 44},   {"n", 45},   {"m", 46},
      {".", 47},
      {"tab", 48}, {"space", 49}, {"`", 50},  {"backspace", 51}, {"delete", 51},
      {"esc", 53}, {"command", 55}, {"shift", 56}, {"capslock", 57}, {"alt", 58},
      {"ctrl", 59},
      {"f5", 96},  {"f6", 97},  {"f7", 98},  {"f3", 99},  {"f8", 100},
      {"f9", 101}, {"f11", 103}, {"f13", 105}, {"f16", 106}, {"f14", 107},
      {"f10", 109}, {"f12", 111},
      {"f15", 113}, {"help", 114}, {"home", 115}, {"pageup", 116},
      {"forwarddelete", 117}, {"f4", 118}, {"end", 119}, {"f2", 120},
      {"pagedown", 121}, {"f1", 122}, {"left", 123}, {"right", 124},
      {"down", 125}, {"up", 126},
  };
  std::map<std::string, uint16_t>::const_iterator it = kNames.find(low);
  if (it != kNames.end()) { keycode = it->second; return true; }
  // [S] 官方单字符键由上表单字符条目承载（"A"→lower→"a"→0，无 shift 位——
  // KeycodeForKey 无 shift 出参，[E] "A"→true 注入裸键位）；单字符 fallback
  // 分支（旧 KeycodeForChar(char) 调用）删除，未知名一律 false。
  return false;
}""",
    ),
    # ============================================================
    # P4 ParseKeyChord：none 特判 + 8-token 上限
    # ============================================================
    (
        "P4-parse-key-chord-none-limit",
        """      bool isMod; uint32_t modBit; uint16_t kc; bool ns;
      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
      anyToken = true;""",
        """      bool isMod; uint32_t modBit; uint16_t kc; bool ns;
      // [S] 2026-11-21 批次 6 ⑤：官方 ParseKeyChord@0x48884（返回 token vector，
      // 组合在 QueuePressKeyToPid lambda）——"none" token 跳过不入列（0x48a3c
      // w10=0x656e6f6e 逐字）；token 总数 >8 整体 false（0x48a88 cmp x9,#0x8）。
      // [E] 官方 "cmd+none"/"a+none"→true、9-token（cmd×8+a / cmd×9）→false、
      // "none" 单独→false（旧自建两处分歧，2026-11-21 探针 DIFF 收敛）。
      if (tok == "none") {
        if (plus == std::string::npos) break;
        start = plus + 1;
        continue;
      }
      if (++tokenCount > 8) return false;
      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;
      anyToken = true;""",
    ),
    (
        "P4b-parse-key-chord-counter",
        """  keycode = 0; mods = 0; needShift = false;
  bool haveKey = false, anyToken = false;
  size_t start = 0;""",
        """  keycode = 0; mods = 0; needShift = false;
  bool haveKey = false, anyToken = false;
  size_t tokenCount = 0;  // [S] 0x48a88 cmp #0x8：>8 token 拒绝
  size_t start = 0;""",
    ),
    # ============================================================
    # P5 ScrollWheelEvent2 ×4（官方 3 调用点统一六参 (src, pixel, 2, v, h, 0)）
    # ============================================================
    (
        "P5-scroll-at-event2",
        """  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(),
      kCGScrollEventUnitPixel, 2, v, h);
  if (e == nullptr) return Napi::Boolean::New(env, false);""",
        """  // [S] 2026-11-21 批次 6 ②：官方 scroll 面（0x1bba8）用非 variadic
  // CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)
  // （六参；SDK 声明 API_AVAILABLE(macos(10.13))；wheel3 恒 0）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(),
      kCGScrollEventUnitPixel, 2, v, h, 0);
  if (e == nullptr) return Napi::Boolean::New(env, false);""",
    ),
    (
        "P5-scroll-to-pid-event2",
        """  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  bool ok = e != nullptr;""",
        """  // [S] 官方 scrollToPid 面（0x1ebd0）同六参 Event2 形态（PostToPid+ghost move）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  bool ok = e != nullptr;""",
    ),
    (
        "P5-scroll-to-window-event2",
        """  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I] 真投递
    CFRelease(e);
  }
  return ResolveBool(info, ok);
}
Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {""",
        """  // [S] 官方 focus-locked scroll 面（0x59494）同六参 Event2
  // （CGEventSourceCreate(1)=kCGEventSourceStateHIDSystem+CGEventSetLocation）。
  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I] 真投递
    CFRelease(e);
  }
  return ResolveBool(info, ok);
}
Napi::Value Mac_scrollToWindowAsync(const Napi::CallbackInfo &info) {""",
    ),
    (
        "P5-scroll-to-window-async-event2",
        """  CGEventRef e = CGEventCreateScrollWheelEvent(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h);
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I]
    CFRelease(e);
  }
  return PromiseBool(info, ok);
}
Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {""",
        """  CGEventRef e = CGEventCreateScrollWheelEvent2(CuaEventSource(), kCGScrollEventUnitPixel, 2, v, h, 0);  // [S] 六参 Event2（同 P5 scrollToWindow 面）
  bool ok = e != nullptr;
  if (ok) {
    CGEventPostToPid((pid_t)pid, e);  // [I]
    CFRelease(e);
  }
  return PromiseBool(info, ok);
}
Napi::Value Mac_moveToWindow(const Napi::CallbackInfo &info) {""",
    ),
    # ============================================================
    # P6a ZCodePostKeyboardEventToWindow T 级导出（ns 内实现改名 Impl + ns 外真名）
    # ============================================================
    (
        "P6a-zcode-post-forward-decl",
        """static bool ZCodePostKeyboardEventToWindowEq(CGEventRef e, int32_t pid, uint32_t windowId);
static bool PostKeyEventToPid(int32_t pid, uint16_t keycode, uint32_t mods, bool needShift,""",
        """static bool ZCodePostKeyboardEventToWindowImpl(CGEventRef e, int32_t pid, uint32_t windowId);
static bool PostKeyEventToPid(int32_t pid, uint16_t keycode, uint32_t mods, bool needShift,""",
    ),
    (
        "P6a-zcode-post-call-1",
        """  if (windowId != 0 && ZCodePostKeyboardEventToWindowEq(e, pid, windowId)) {
    CFRelease(e);
    return true;
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,""",
        """  if (windowId != 0 && ZCodePostKeyboardEventToWindowImpl(e, pid, windowId)) {
    CFRelease(e);
    return true;
  }
  CGEventPostToPid((pid_t)pid, e);
  CFRelease(e);
  return true;
}
static bool PostUnicodeTextToPid(int32_t pid, const std::string &text, bool keyDown,""",
    ),
    (
        "P6a-zcode-post-call-2",
        """    if (windowId != 0 && ZCodePostKeyboardEventToWindowEq(e, pid, windowId)) {
      CFRelease(e);
      continue;
    }""",
        """    if (windowId != 0 && ZCodePostKeyboardEventToWindowImpl(e, pid, windowId)) {
      CFRelease(e);
      continue;
    }""",
    ),
    (
        "P6a-zcode-post-impl-rename",
        """static bool ZCodePostKeyboardEventToWindowEq(CGEventRef e, int32_t pid, uint32_t windowId) {
  if (e == nullptr || pid < 1 || windowId == 0) return false;""",
        """static bool ZCodePostKeyboardEventToWindowImpl(CGEventRef e, int32_t pid, uint32_t windowId) {
  if (e == nullptr || pid < 1 || windowId == 0) return false;""",
    ),
    (
        "P6b-zcode-post-t-export",
        """// —— 5i-10 官方导出 C 符号（ax_native.node T 表：0x52580）——""",
        """// —— 6 批（2026-11-21）T 级导出对齐：ZCodePostKeyboardEventToWindow@0x525f8 ——
// [S] 官方 nm T 符号（外部链接），被 QueuePressKeyToPid lambda（0x496d8/0x4978c/
// 0x49870/0x49920/0x496a0 等 5 bl 点）跨编译单元调用。旧自建为匿名 ns 内 t 符号
// （ZCodePostKeyboardEventToWindowEq）——JS 导出面一致、本批补 C++ 链接器符号面。
bool ZCodePostKeyboardEventToWindow(CGEventRef e, int32_t pid, uint32_t windowId) {
  return ZCodePostKeyboardEventToWindowImpl(e, pid, windowId);
}
// —— 5i-10 官方导出 C 符号（ax_native.node T 表：0x52580）——""",
    ),
    (
        "P6b-set-cps-t-export",
        """extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid) {""",
        """// —— 6 批（2026-11-21）T 级导出对齐：SetCpsActivationDisabled@0x52784 ——
// [S] 官方 nm T 符号（NAPI wrapper 外部链接；stlrb 落点 0xbc1a0=Enforce 门，
// 批次 5i-3 已消费）。旧自建为匿名 ns 内 Mac_setCpsActivationDisabled（t 符号）。
Napi::Value SetCpsActivationDisabled(const Napi::CallbackInfo &info) {
  return Mac_setCpsActivationDisabled(info);
}
extern "C" int64_t background_input_ms_since_focus_end_for_pid(int32_t pid) {""",
    ),
    (
        "P6b-c-ident-exception",
        """def c_ident(n):
    return "Mac_" + n.replace("$", "_")""",
        """def c_ident(n):
    # 6 批：setCpsActivationDisabled 的实现符号为 ns 外 T 级
    # SetCpsActivationDisabled（官方 0x52784 对齐）；其余沿用 Mac_ 前缀。
    if n == "setCpsActivationDisabled":
        return "SetCpsActivationDisabled"
    return "Mac_" + n.replace("$", "_")""",
    ),
    # ============================================================
    # P7 ClickElementAtPoint 第二守卫构造点 0xeba0 接入
    # ============================================================
    (
        "P7-axhit-test-element",
        """static bool AxHitTest(double x, double y, int32_t *outPid) {
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return false;
  AXUIElementRef el = nullptr;
  bool ok = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el) == kAXErrorSuccess &&
            el != nullptr;
  CFRelease(sys);
  if (!ok) return false;
  if (outPid != nullptr) {
    *outPid = -1;
    AXUIElementGetPid(el, outPid);
  }
  CFRelease(el);
  return true;
}""",
        """static bool AxHitTest(double x, double y, int32_t *outPid,
                      AXUIElementRef *outEl = nullptr) {  // 6 批 P7：可选元素出参
  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return false;
  AXUIElementRef el = nullptr;
  bool ok = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el) == kAXErrorSuccess &&
            el != nullptr;
  CFRelease(sys);
  if (!ok) return false;
  if (outPid != nullptr) {
    *outPid = -1;
    AXUIElementGetPid(el, outPid);
  }
  if (outEl != nullptr) {
    *outEl = el;  // 调用者接管释放（ClickElementAtPoint 守卫域消费）
  } else {
    CFRelease(el);
  }
  return true;
}""",
    ),
    (
        "P7-click-element-guard",
        """  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(), info[1].As<Napi::Number>().DoubleValue(), &pid) || pid < 0) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }
  // [E] 官方形态（2026-11-20 双 addon 对照）：授权环境 hit 命中但 AX 点击路径失败时
  // 返回 {ok:false, method:"ax_error", pid}；真实 AX 点击（press 动作注入）属写域批次，
  // 当前按探针形态等价恒走 ax_error。
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("method", Napi::String::New(env, "ax_error"));
  o.Set("pid", Napi::Number::New(env, pid));
  return o;
}""",
        """  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;
  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(), info[1].As<Napi::Number>().DoubleValue(),
                 &pid, &el) ||
      pid < 0 || el == nullptr) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }
  // [S] 2026-11-21 批次 6 ④：ClickElementAtPoint@0xe288 第二守卫构造点 0xeba0——
  // clicks≥1 时 make_unique<SyntheticFocusGuard>（0x3e4d8 int& 实例化，官方函数
  // 局部 cacheMutex 族见批次 5i-1），守卫域内 AXUIElementPerformAction(el,
  // @"Press") × clicks（0xebd8-0xebf4：fcvtzs d10→w23 计数、subs 循环、任一非
  // kAXErrorSuccess 即失败 0xec00），0xec08 释放守卫后 PublishGhostClick。
  // 守卫类=DroraSyntheticFocusGuard（5i-1 逐指令复刻；第一消费点 PerformAction
  // 0x134f8 已接，本批接入登记遗留的第二点）。
  int clicks = info.Length() > 2 ? (int)info[2].As<Napi::Number>().DoubleValue() : 1;
  bool pressed = false;
  {
    bool guardEngaged = false;
    const char *focusSetStatus = nullptr;
    DroraSyntheticFocusGuard guard(pid, &guardEngaged, &focusSetStatus);
    pressed = true;
    for (int i = 0; i < clicks && pressed; i++)
      pressed = AXUIElementPerformAction(el, kAXPressAction) == kAXErrorSuccess;
  }
  CFRelease(el);
  // [E] 授权环境对象形态（2026-11-21 双 addon 对照）：AXPress 全成功 →
  // {ok:true, method:"ax_press", pid}（(400,300) 命中可 Press 元素，官方实测值；
  // 该对照点已停用——真实 AXPress 属注入，后续对照只用无 Press 动作元素）；
  // hit 命中但 Press 失败（无 Press 动作元素）→ method:"ax_error" 形态维持
  // （2026-11-20 探针）。
  o.Set("ok", Napi::Boolean::New(env, pressed));
  o.Set("method", Napi::String::New(env, pressed ? "ax_press" : "ax_error"));
  o.Set("pid", Napi::Number::New(env, pid));
  return o;
}""",
    ),
    # ============================================================
    # P8 typeTextToPid 混合注入路径（数字+位图键码 / 其余 unicode 批）
    # ============================================================
    (
        "P8-typetext-hybrid",
        """  if (Utf16LengthOfUtf8(text) > 1024) return PromiseBool(info, false);
  bool ok = PostUnicodeTextToPid(pid, text, true, windowId);  // [E] NP 亦 promise true
  if (ok) ok = PostUnicodeTextToPid(pid, text, false, windowId);
  return PromiseBool(info, ok);
}""",
        """  if (Utf16LengthOfUtf8(text) > 1024) return PromiseBool(info, false);
  // [S] 2026-11-21 批次 6 ⑥：官方 QueueTypeTextToPid lambda@0x46930 逐 UTF-16
  // code unit（代理对按单元拆分）：'0'-'9'（0x46948-0x46954 快径）与位图
  // 0x2000ac2000002400 命中字符（0x46960/0x46978 1<<ch 位测；位集=\\n \\r % * + -
  // / =，python 复算核实）走 KeycodeForChar(ch,kc,shift,KeyboardLayoutKeymap())
  // 键码 down/up 对（0x46984-0x46b74）；其余（含大小写字母/空格/tab/所有非
  // ASCII/未命中布局字符）累积 u16 批走 PostUnicodeTextToPid（0x46904
  // push_back），键码字符出现时先行 flush（0x469b0-0x469c0 批非空检查）。
  // NP 探针全 true 与旧全 unicode 路径不可区分（[E] ascii32-7e/é中/😀 各批 SAME）。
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
  return PromiseBool(info, ok);
}""",
    ),
]


def main() -> int:
    # --check：只读校验锚唯一性，不写回（防误执行改真生成器；真生成器补丁
    # 由主控在批次合入时统一执行，本批默认只在 /tmp 副本演练）。
    check_only = "--check" in sys.argv or "--help" in sys.argv or "-h" in sys.argv
    src = GENERATOR.read_text(encoding="utf-8")
    for name, old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            print(f"锚 {name} 失败：出现 {n} 次（要求恰好 1）", file=sys.stderr)
            return 1
        src = src.replace(old, new)
        print(f"锚 {name} OK")
    if check_only:
        print(f"--check：18 锚全部唯一，未写入（真生成器未改动）")
        return 0
    GENERATOR.write_text(src, encoding="utf-8", newline="")
    print(f"{GENERATOR} 已写入 {len(PATCHES)} 个补丁")
    return 0


if __name__ == "__main__":
    sys.exit(main())
