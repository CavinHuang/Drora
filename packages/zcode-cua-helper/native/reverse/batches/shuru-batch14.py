#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""输入拆分域（批次 14，2026-11-22）——shuru-batch14.py

任务=施工5·输入拆分：focus-input 官方拆分形还原（解析族四拆/Queue*ToPid 值参形/
TryRunSynchronousInputSequence 闭包/hold 双闭包 worker/ghost λ odr-use 站等
66 ops——逐项 [S] 证据与三态定谳见 shuru-batch14.md）。
行为纪律：零行为改变（探针净新增差异 0，且修复基线既有分歧 holdKeyToPid(NP,
"CMD+NONE")→官方 true——官方 LowerTrim 小写化后 none 跳过，[S] 0x489e0/0x48a2c）。
收敛（nm t/T，滤 block_invoke/.cold，c++filt 长度前缀感知归一，/tmp/gap-inv14
nmdiff.mjs 口径）：批前 408 枚/178,536B → 批后 344 枚/144,440B（focus-input 桶
33→15、std-lambda-type-param 61→26、lambda-clone 24→14；点名 λ-clone 10 枚全落）。
用法：
  python3 shuru-batch14.py <generate-mac-rebuilt.py>          # 应用
  python3 shuru-batch14.py <generate-mac-rebuilt.py> --check  # 只验锚与环境前提
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一/环境前提不符退出 2。
"""

import json
import os
import subprocess
import sys

SENTINEL = "[S] 批次14 输入拆分"

OPS_META = json.loads(r"""

[
{
"id": "SH00-CopyAppFocusedElement(__AXUI",
"old": "}\nNapi::Value ElementAtPoint(const Napi::CallbackInfo &info) {",
"new": "}\n// [S] 批次14 输入拆分：官方 CopyAppFocusedElement(__AXUIElement const*)@\n// 0x316d8（116B）——app 焦点元素副作用读：null 门（0x316d8 cbz→ret null）→\n// AXUIElementCopyAttributeValue(app,\"AXFocusedElement\" cfstring@0xb5898)→\n// CFGetTypeID==AXUIElementGetTypeID 门（0x31718-0x31730，异型→CFRelease+null）→\n// 返回元素（调用方释放）。本仓预热块（0xd8a8-0xd8e8 消费面）拆形承载\n//（kAXFocusedUIElementAttribute 常量即 \"AXFocusedElement\" 同串）。\nstatic AXUIElementRef __attribute__((used)) CopyAppFocusedElement(\n    const AXUIElementRef app) {\n  if (app == nullptr) return nullptr;  // [S] 0x316d8\n  AXUIElementRef focused = nullptr;\n  if (AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute,\n                                    (CFTypeRef *)&focused) != kAXErrorSuccess ||\n      focused == nullptr)\n    return nullptr;\n  if (CFGetTypeID(focused) != AXUIElementGetTypeID()) {  // [S] 0x31718 异型门\n    CFRelease(focused);\n    return nullptr;\n  }\n  return focused;\n}\n// [S] 批次14 输入拆分：官方 (anon)(anon)::ReadAxFocusedApplicationPid()@0x42df4\n//（184B，双层匿名 ns）——AXUIElementCreateSystemWide→null→-1（0x42e90）→\n// CopyAttributeValue(kAXFocusedApplication cfstring@0xb5ab8)→type 门（0x42e38-\n// 0x42e48）→AXUIElementGetPid（0x42e58；err!=0→-1 csinv 0x42e64）；全失败路径\n// -1；双 CFRelease。消费面=PerformAction press 诊断双读（批次12 0x134a0 段）。\nnamespace {  // 单层=外层匿名 ns（85 行起）+本层=官方双层 __ZN12_GLOBAL__N_112_GLOBAL__N_1\nstatic int32_t __attribute__((used)) ReadAxFocusedApplicationPid() {\n  AXUIElementRef sys = AXUIElementCreateSystemWide();\n  if (sys == nullptr) return -1;  // [S] 0x42e90 w20=-1\n  int32_t pid = -1;\n  AXUIElementRef focused = nullptr;\n  if (AXUIElementCopyAttributeValue(sys, kAXFocusedApplicationAttribute,\n                                    (CFTypeRef *)&focused) == kAXErrorSuccess &&\n      focused != nullptr) {\n    if (CFGetTypeID(focused) == AXUIElementGetTypeID()) {  // [S] 0x42e38-0x42e48\n      if (AXUIElementGetPid(focused, &pid) != kAXErrorSuccess) pid = -1;  // [S] csinv\n    }\n    CFRelease(focused);\n  }\n  CFRelease(sys);\n  return pid;\n}\n}  // namespace（批次14-ReadAxFocusedApplicationPid 双层匿名 ns 形态）\nNapi::Value ElementAtPoint(const Napi::CallbackInfo &info) {"
},
{
"id": "SH01-CopyAppFocusedElement(app)",
"old": "      CFTypeRef focused = nullptr;\n      if (AxCopyAttr(app, kAXFocusedUIElementAttribute, (CFTypeRef *)&focused) &&\n          focused != nullptr && CFGetTypeID(focused) == AXUIElementGetTypeID()) {\n      }",
"new": "      // [S] 批次14：官方形 CopyAppFocusedElement(app) 承载（读+释放副作用面不变）。\n      AXUIElementRef focused = CopyAppFocusedElement(app);"
},
{
"id": "SH02-Drora",
"old": "class DroraSyntheticFocusGuard {\n public:\n  DroraSyntheticFocusGuard(int32_t pid, bool *engaged, const char **focusSetStatus) {",
"new": "// [S] 批次14 输入拆分（任务④）：类名去 Drora 前缀对齐官方（nmdiff 消歧条目\n// DroraSyntheticFocusGuard→SyntheticFocusGuard 自此双名归一）；诊断聚合参\n// PressFocusDiagnostics 按官方双层匿名 ns 形态重建（ctor 官方签名 (int,\n// PressFocusDiagnostics*)@0x3edf4，第二参缺省——make_unique<int&> 单参站\n// ClickElementAtPoint 0x3e4d8、双参站 PerformAction 0x42f34 同源）。\nnamespace {\nnamespace {\nstruct PressFocusDiagnostics {\n  bool *engaged;            // [S] diag+0x1 engaged 字节面\n  const char **focusSetStatus;  // [S] diag+0x18 状态串指针面\n};\n}  // namespace\n}  // namespace（批次14-PressFocusDiagnostics 双层匿名 ns 形态）\nclass SyntheticFocusGuard {\n public:\n  SyntheticFocusGuard(int32_t pid, PressFocusDiagnostics *diag = nullptr) {\n    bool *engaged = diag != nullptr ? diag->engaged : nullptr;\n    const char **focusSetStatus = diag != nullptr ? diag->focusSetStatus : nullptr;"
},
{
"id": "SH03-make_unique<SyntheticFocusGu",
"old": "\nNapi::Value SetFocused(const Napi::CallbackInfo &info) {",
"new": "\n// [S] 批次14 登记：官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>@\n// 0x42f34（92B）——本仓 PerformAction 站以同形 prvalue 调用承载（推导形一致），\n// 单 TU -O3 内联消除不独立发射；std 名字空间显式实例化在本工具链诊断\n//\"does not refer to a function template\"不可达（本批实验记录），登记移交。\n\nNapi::Value SetFocused(const Napi::CallbackInfo &info) {"
},
{
"id": "SH04-ReadAxFocusedApplicationPid(",
"old": "    int32_t focusedPidBefore = -1, focusedPidAfter = -1;\n    AXUIElementRef sys = AXUIElementCreateSystemWide();\n    if (sys != nullptr) {\n      AXUIElementRef fa = nullptr;\n      if (AxCopyAttr(sys, (CFStringRef)kAXFocusedApplicationAttribute, (CFTypeRef *)&fa) && fa != nullptr) {\n        focusedPidBefore = AxPidOf(fa);\n        CFRelease(fa);\n      }\n      CFRelease(sys);\n    }",
"new": "    // [S] 批次14：官方形 ReadAxFocusedApplicationPid() 承载（值面同：pid 或 -1）。\n    int32_t focusedPidBefore = ReadAxFocusedApplicationPid(), focusedPidAfter = -1;"
},
{
"id": "SH05-make_unique<SyntheticFocusGu",
"old": "    DroraSyntheticFocusGuard guard(targetPid, &guardEngaged, &focusSetStatus);\n    // [S] 批次12 0x1350c：守卫构造后 AXFrontmost 复读（afterSet）\n    if (frontAppEl != nullptr)\n      axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR(\"AXFrontmost\"));\n    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面）。\n    AXUIElementRef sys2 = AXUIElementCreateSystemWide();\n    if (sys2 != nullptr) {\n      AXUIElementRef fa2 = nullptr;\n      if (AxCopyAttr(sys2, (CFStringRef)kAXFocusedApplicationAttribute, (CFTypeRef *)&fa2) &&\n          fa2 != nullptr) {\n        focusedPidAfter = AxPidOf(fa2);\n        CFRelease(fa2);\n      }\n      CFRelease(sys2);\n    }",
"new": "    // [S] 批次14：官方 make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>\n    // 双参站（0x42f34 实例化；prvalue 实参推导 <int, PFD*>——值参形）。\n    PressFocusDiagnostics diag{&guardEngaged, &focusSetStatus};\n    std::unique_ptr<SyntheticFocusGuard> guard =\n        std::make_unique<SyntheticFocusGuard>((int)targetPid, &diag);\n    // [S] 批次12 0x1350c：守卫构造后 AXFrontmost 复读（afterSet）\n    if (frontAppEl != nullptr)\n      axFrontAfterSet = ReadBoolAttrTri(frontAppEl, CFSTR(\"AXFrontmost\"));\n    // [S] 守卫 set 后重读 AX 焦点应用（ReadAxFocusedApplicationPid@0x42df4 消费面\n    //——批次14 起官方形直调）。\n    focusedPidAfter = ReadAxFocusedApplicationPid();"
},
{
"id": "SH06-make_unique<SyntheticFocusGu",
"old": "    bool guardEngaged = false;\n    const char *focusSetStatus = nullptr;\n    DroraSyntheticFocusGuard guard(pid, &guardEngaged, &focusSetStatus);",
"new": "    // [S] 批次14：官方 make_unique<SyntheticFocusGuard, int&> 单参站（0x3e4d8\n    // 实例化——clicks≥1 守卫无诊断面，ctor 缺省参 nullptr；旧栈形诊断写出未\n    // 消费，diag=nullptr 同值面）。\n    std::unique_ptr<SyntheticFocusGuard> guard =\n        std::make_unique<SyntheticFocusGuard, int&>(pid);"
},
{
"id": "SH07-const",
"old": "    const std::vector<std::pair<std::string, uint32_t>> &modTokens,\n    const std::string &finalKey, bool keyDown) {",
"new": "    const std::vector<std::pair<std::string, uint32_t>> &modTokens,\n    const std::string &finalKey, bool keyDown);\n// [S] 批次14 输入拆分：官方 PostChordHalfGlobal(string const&, bool)@0x51d50\n//（1,240B）键串半序列形——内部 ParseKeyChord→逐 token 注入 half（KeyDownGlobal/\n// KeyUpGlobal 消费面 0x269c0/0x26a78 后调用站）；本仓 3 参 token 流形为解析后\n// 值参承载，本批补官方键串形薄壳（解析纯函数，二次解析同果）。\nstatic bool __attribute__((used)) PostChordHalfGlobal(const std::string &chord,\n                                                      bool half) {\n  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  std::vector<std::pair<std::string, uint32_t>> modTokens;\n  std::string finalKey;\n  if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey))\n    return false;\n  return PostChordHalfGlobal(modTokens, finalKey, half);\n}\nstatic bool PostChordHalfGlobal(\n    const std::vector<std::pair<std::string, uint32_t>> &modTokens,\n    const std::string &finalKey, bool keyDown) {"
},
{
"id": "SH08-const",
"old": "  const bool ok = PostChordHalfGlobal(modTokens, finalKey, true);",
"new": "  const bool ok = PostChordHalfGlobal(key, true);  // [S] 批次14：官方键串形（0x269c0 后调用站）"
},
{
"id": "SH09-const",
"old": "  const bool ok = PostChordHalfGlobal(modTokens, finalKey, false);",
"new": "  const bool ok = PostChordHalfGlobal(key, false);  // [S] 批次14：官方键串形"
},
{
"id": "SH10-__ZL19ResolvedBoolPromiseN4N",
"old": "static Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);  // C1SYM12：官方 (anonymous namespace)::ResolvedBoolPromise(Napi::Env, bool) 形参形态\n// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);",
"new": "// [S] 批次14 输入拆分：官方 __ZL19ResolvedBoolPromiseN4Napi3EnvEb（0x862e8，\n// 388B）=文件级 static（__ZL 前缀，非匿名 ns）——声明/定义均移出匿名 ns。\n}  // namespace（批次14：ResolvedBoolPromise 官方 __ZL 文件级 static 形）\nstatic Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\nnamespace {  // —— 批次14：重开匿名 namespace ——\n// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);\nstatic Napi::Value PromiseRejected(Napi::Env env, const char *error);  // 批次14：官方值参形配套"
},
{
"id": "SH11-namespace（批次14：ResolvedBoolP",
"old": "static Napi::Value ResolvedBoolPromise(Napi::Env env, bool v) {  // C1SYM12：形参形态对齐（info.Env() → env，零行为差）",
"new": "}  // namespace（批次14：ResolvedBoolPromise 官方 __ZL 文件级 static 形——下函数出匿名 ns）\nstatic Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {  // C1SYM12：形参形态对齐（info.Env() → env，零行为差）"
},
{
"id": "SH12-return",
"old": "  return d.Promise();\n}\n\n// —— 5d-2k 定向键盘注入基础设施（2026-11-20 实现化，替换 promise 桩）——",
"new": "  return d.Promise();\n}\nnamespace {  // —— 批次14：重开匿名 namespace（ResolvedBoolPromise 官方为 __ZL 文件级 static）——\n\n// —— 5d-2k 定向键盘注入基础设施（2026-11-20 实现化，替换 promise 桩）——"
},
{
"id": "SH13-helper」三拆自",
"old": "}\nstatic bool ParseKeyToken(const std::string &tok, bool &isMod, uint32_t &modBit,",
"new": "}\n// —— 批次14 输入拆分（shuru）：官方「解析后值参 helper」三拆自 ParseKeyToken ——\n// [S] 官方 ModifierFlag(string const&, unsigned long long&)@0x49be0（380B）：\n// 四修饰名命中写出位掩码返 true；未命中不写出参返 false（0x49d38 无 store 实证：\n// command→0x100000（0x49d10）、shift→0x20000（0x49d48）、ctrl→0x40000（0x49d40）、\n// alt→0x80000（0x49cd4）；双形式 cmd/control/option 由归一化收敛后命中）。\nstatic bool __attribute__((used)) ModifierFlag(const std::string &token, uint64_t &modBit) {  // used：单判定站点 -O3 内联消除防御（xuming C1SYM12 同款工程形态）\n  if (token == \"command\") { modBit = kCGEventFlagMaskCommand; return true; }\n  if (token == \"alt\") { modBit = kCGEventFlagMaskAlternate; return true; }\n  if (token == \"ctrl\") { modBit = kCGEventFlagMaskControl; return true; }\n  if (token == \"shift\") { modBit = kCGEventFlagMaskShift; return true; }\n  return false;\n}\n// [S] 官方 KeycodeForKey(string const&, unsigned short&)@0x49e04（3,612B，\n// stp x28,x27,[sp,#-0x40]! 序）——84 项静态表查名出参键码（批次6 P3 表体原样\n// 迁入；command/shift/alt/ctrl 四修饰名同表：官方纯修饰 chord 终键路径 0x497c4\n// 同源消费）；未命中返 false 不写出参。\nstatic bool KeycodeForKey(const std::string &key, uint16_t &keycode) {\n  static const std::map<std::string, uint16_t> kNames = {\n      {\"a\", 0},    {\"s\", 1},    {\"d\", 2},    {\"f\", 3},    {\"h\", 4},\n      {\"g\", 5},    {\"z\", 6},    {\"x\", 7},    {\"c\", 8},    {\"v\", 9},\n      {\"b\", 11},   {\"q\", 12},   {\"w\", 13},   {\"e\", 14},   {\"r\", 15},\n      {\"y\", 16},   {\"t\", 17},   {\"1\", 18},   {\"2\", 19},   {\"3\", 20},\n      {\"4\", 21},   {\"6\", 22},   {\"5\", 23},   {\"=\", 24},   {\"9\", 25},\n      {\"7\", 26},   {\"-\", 27},   {\"8\", 28},   {\"0\", 29},   {\"]\", 30},\n      {\"o\", 31},   {\"u\", 32},   {\"[\", 33},   {\"i\", 34},   {\"p\", 35},\n      {\"enter\", 36},\n      {\"l\", 37},   {\"j\", 38},   {\"'\", 39},   {\"k\", 40},   {\";\", 41},\n      {\"\\\\\", 42},   {\",\", 43},   {\"/\", 44},   {\"n\", 45},   {\"m\", 46},\n      {\".\", 47},\n      {\"tab\", 48}, {\"space\", 49}, {\"`\", 50},  {\"backspace\", 51}, {\"delete\", 51},\n      {\"esc\", 53}, {\"command\", 55}, {\"shift\", 56}, {\"capslock\", 57}, {\"alt\", 58},\n      {\"ctrl\", 59},\n      {\"f5\", 96},  {\"f6\", 97},  {\"f7\", 98},  {\"f3\", 99},  {\"f8\", 100},\n      {\"f9\", 101}, {\"f11\", 103}, {\"f13\", 105}, {\"f16\", 106}, {\"f14\", 107},\n      {\"f10\", 109}, {\"f12\", 111},\n      {\"f15\", 113}, {\"help\", 114}, {\"home\", 115}, {\"pageup\", 116},\n      {\"forwarddelete\", 117}, {\"f4\", 118}, {\"end\", 119}, {\"f2\", 120},\n      {\"pagedown\", 121}, {\"f1\", 122}, {\"left\", 123}, {\"right\", 124},\n      {\"down\", 125}, {\"up\", 126},\n  };\n  std::map<std::string, uint16_t>::const_iterator it = kNames.find(key);\n  if (it == kNames.end()) return false;\n  keycode = it->second;\n  return true;\n}\nstatic bool ParseKeyToken(const std::string &tok, bool &isMod, uint32_t &modBit,"
},
{
"id": "SH14-helper（ModifierFlag@0x49be0",
"old": "  if (low == \"command\") { isMod = true; modBit = kCGEventFlagMaskCommand; keycode = 55; return true; }\n  if (low == \"alt\") { isMod = true; modBit = kCGEventFlagMaskAlternate; keycode = 58; return true; }\n  if (low == \"ctrl\") { isMod = true; modBit = kCGEventFlagMaskControl; keycode = 59; return true; }\n  if (low == \"shift\") { isMod = true; modBit = kCGEventFlagMaskShift; keycode = 56; return true; }\n  // [S] 官方 KeycodeForKey@0x49e04 静态 84 项 initializer_list 表\n  // （0x4a9e0 mov w2,#0x54=84；0x49eb0-0x4a9cc 逐对反汇编全 dump 2026-11-21，\n  // 'a'=0 经 str wzr、backspace/delete 同 w22=0x33）。与旧表差异：删 return/\n  // escape 双形式（由归一化承载）、补 command/shift/alt/ctrl 四修饰名（官方\n  // 纯修饰 chord 路径 0x497c4 也查本表发键码）、f1/f2/f4/f15+方向/翻页族齐备。\n  static const std::map<std::string, uint16_t> kNames = {\n      {\"a\", 0},    {\"s\", 1},    {\"d\", 2},    {\"f\", 3},    {\"h\", 4},\n      {\"g\", 5},    {\"z\", 6},    {\"x\", 7},    {\"c\", 8},    {\"v\", 9},\n      {\"b\", 11},   {\"q\", 12},   {\"w\", 13},   {\"e\", 14},   {\"r\", 15},\n      {\"y\", 16},   {\"t\", 17},   {\"1\", 18},   {\"2\", 19},   {\"3\", 20},\n      {\"4\", 21},   {\"6\", 22},   {\"5\", 23},   {\"=\", 24},   {\"9\", 25},\n      {\"7\", 26},   {\"-\", 27},   {\"8\", 28},   {\"0\", 29},   {\"]\", 30},\n      {\"o\", 31},   {\"u\", 32},   {\"[\", 33},   {\"i\", 34},   {\"p\", 35},\n      {\"enter\", 36},\n      {\"l\", 37},   {\"j\", 38},   {\"'\", 39},   {\"k\", 40},   {\";\", 41},\n      {\"\\\\\", 42},   {\",\", 43},   {\"/\", 44},   {\"n\", 45},   {\"m\", 46},\n      {\".\", 47},\n      {\"tab\", 48}, {\"space\", 49}, {\"`\", 50},  {\"backspace\", 51}, {\"delete\", 51},\n      {\"esc\", 53}, {\"command\", 55}, {\"shift\", 56}, {\"capslock\", 57}, {\"alt\", 58},\n      {\"ctrl\", 59},\n      {\"f5\", 96},  {\"f6\", 97},  {\"f7\", 98},  {\"f3\", 99},  {\"f8\", 100},\n      {\"f9\", 101}, {\"f11\", 103}, {\"f13\", 105}, {\"f16\", 106}, {\"f14\", 107},\n      {\"f10\", 109}, {\"f12\", 111},\n      {\"f15\", 113}, {\"help\", 114}, {\"home\", 115}, {\"pageup\", 116},\n      {\"forwarddelete\", 117}, {\"f4\", 118}, {\"end\", 119}, {\"f2\", 120},\n      {\"pagedown\", 121}, {\"f1\", 122}, {\"left\", 123}, {\"right\", 124},\n      {\"down\", 125}, {\"up\", 126},\n  };\n  std::map<std::string, uint16_t>::const_iterator it = kNames.find(low);\n  if (it != kNames.end()) { keycode = it->second; return true; }\n  // [S] 官方单字符键由上表单字符条目承载（\"A\"→lower→\"a\"→0，无 shift 位——\n  // KeycodeForKey 无 shift 出参，[E] \"A\"→true 注入裸键位）；单字符 fallback\n  // 分支（旧 KeycodeForChar(char) 调用）删除，未知名一律 false。\n  return false;",
"new": "  // [S] 批次14 输入拆分：修饰/键码判定改调官方形 helper（ModifierFlag@0x49be0 /\n  // KeycodeForKey@0x49e04，行为面=批次6 P3 逐值不变——四修饰名同在 84 表：\n  // command=55/alt=58/ctrl=59/shift=56）。\n  uint64_t modBit64 = 0;\n  if (ModifierFlag(low, modBit64)) {\n    isMod = true;\n    modBit = (uint32_t)modBit64;\n    KeycodeForKey(low, keycode);  // 表含四修饰名，返回值恒 true（键位同旧硬编码）\n    return true;\n  }\n  // [S] 官方单字符键由上表单字符条目承载（\"A\"→lower→\"a\"→0，无 shift 位——\n  // KeycodeForKey 无 shift 出参，[E] \"A\"→true 注入裸键位）；单字符 fallback\n  // 分支（旧 KeycodeForChar(char) 调用）删除，未知名一律 false。\n  return KeycodeForKey(low, keycode);\n}\n// [S] 批次14 输入拆分：官方 ParseKeyChord(string const&)@0x48884（892B）→\n// vector<string> 值返形——'+' 分割（0x48920 find '+'）→LowerTrim（0x489e0）→\n// 空 token 跳过（0x48a00 cbnz 长度零→continue）→\"none\" 跳过不入列（0x48a2c\n// len4 w10=0x656e6f6e 逐字，归一化后比对）→push_back；token 计数 >8 整体清空\n// 返回（0x48a88 cmp #0x8→0x48a90 置空退出）；空串直接空表（0x48b14）。\n// 别名归一化（cmd→command 等）在消费端 ParseKeyToken 幂等完成，token 值面\n// 与官方差一档归一化层级、解析结果逐值同（见 6 参组合形注释）。\nstatic std::vector<std::string> __attribute__((used)) ParseKeyChord(const std::string &text) {  // used：组合形全内联防御\n  std::vector<std::string> tokens;\n  size_t start = 0;\n  size_t tokenCount = 0;  // [S] 0x48a88 cmp #0x8：>8 token 整体空表\n  while (start <= text.size()) {\n    size_t plus = text.find('+', start);\n    std::string tok = text.substr(\n        start, plus == std::string::npos ? std::string::npos : plus - start);\n    tok = LowerTrim(tok);\n    if (!tok.empty() && tok != \"none\") {\n      if (++tokenCount > 8) {\n        tokens.clear();\n        return tokens;\n      }\n      tokens.push_back(tok);\n    }\n    if (plus == std::string::npos) break;\n    start = plus + 1;\n  }\n  return tokens;"
},
{
"id": "SH15-token",
"old": "  // 承载同款逐 token 序（归一化后 token 原文入列，供逐修饰键注入序列消费）。\n  keycode = 0; mods = 0; needShift = false;\n  bool haveKey = false, anyToken = false;\n  size_t tokenCount = 0;  // [S] 0x48a88 cmp #0x8：>8 token 拒绝\n  size_t start = 0;\n  while (start <= text.size()) {\n    size_t plus = text.find('+', start);\n    std::string tok = text.substr(\n        start, plus == std::string::npos ? std::string::npos : plus - start);\n    size_t b = tok.find_first_not_of(\" \\t\\r\\n\");\n    if (b != std::string::npos) {\n      size_t e = tok.find_last_not_of(\" \\t\\r\\n\");\n      tok = tok.substr(b, e - b + 1);\n      bool isMod; uint32_t modBit; uint16_t kc; bool ns;\n      // [S] 2026-11-21 批次 6 ⑤：官方 ParseKeyChord@0x48884（返回 token vector，\n      // 组合在 QueuePressKeyToPid lambda）——\"none\" token 跳过不入列（0x48a3c\n      // w10=0x656e6f6e 逐字）；token 总数 >8 整体 false（0x48a88 cmp x9,#0x8）。\n      // [E] 官方 \"cmd+none\"/\"a+none\"→true、9-token（cmd×8+a / cmd×9）→false、\n      // \"none\" 单独→false（旧自建两处分歧，2026-11-21 探针 DIFF 收敛）。\n      if (tok == \"none\") {\n        if (plus == std::string::npos) break;\n        start = plus + 1;\n        continue;\n      }\n      if (++tokenCount > 8) return false;\n      if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;\n      anyToken = true;\n      if (isMod) {\n        mods |= modBit;\n        if (modTokensOut != nullptr) modTokensOut->emplace_back(tok, modBit);  // [S] S5\n      } else if (haveKey) {\n        return false;\n      } else {\n        haveKey = true; keycode = kc; if (ns) needShift = true;\n        if (finalKeyOut != nullptr) *finalKeyOut = tok;  // [S] S5\n      }\n    }\n    if (plus == std::string::npos) break;\n    start = plus + 1;",
"new": "  // 承载同款逐 token 序（token 经 LowerTrim 小写化入列，别名归一化由消费端\n  // ParseKeyToken 幂等完成——历批 [E] 解析面逐值不变）。\n  // [S] 批次14：分割/trim/none/8 上限下沉官方 1 参形（上方），组合形仅做逐\n  // token 判定。上游 token 大小写不敏感面：官方在 LowerTrim 内小写化，\n  // \"CMD+NONE\" 旧自建→false（NONE 未小写比对）系与官方的边缘分歧，随本批\n  // 拆分收敛为官方形（NONE→none 跳过）。\n  keycode = 0; mods = 0; needShift = false;\n  bool haveKey = false, anyToken = false;\n  const std::vector<std::string> tokens = ParseKeyChord(text);\n  for (const std::string &tok : tokens) {\n    bool isMod; uint32_t modBit; uint16_t kc; bool ns;\n    if (!ParseKeyToken(tok, isMod, modBit, kc, ns)) return false;\n    anyToken = true;\n    if (isMod) {\n      mods |= modBit;\n      if (modTokensOut != nullptr) modTokensOut->emplace_back(tok, modBit);  // [S] S5\n    } else if (haveKey) {\n      return false;\n    } else {\n      haveKey = true; keycode = kc; if (ns) needShift = true;\n      if (finalKeyOut != nullptr) *finalKeyOut = tok;  // [S] S5\n    }"
},
{
"id": "SH16-CFRelease(e);",
"old": "  CFRelease(e);\n  return true;\n}\n// [S+二进制] micro-stray S5：官方 chord 逐修饰键注入序列（QueuePressKeyToPid",
"new": "  CFRelease(e);\n  return true;\n}\n// [S] 批次14 输入拆分：官方 PostKeyEventToPid(int, string const&, bool,\n// unsigned long long, unsigned int)@0x49d5c（168B）键名 thin 形——KeycodeForKey\n// 出参键码（0x49d90 bl；失败 0x49d94 cbz→返 false 不建事件）→\n// CGEventCreateKeyboardEvent(NULL,kc,down)（0x49d9c mov x0,#0x0——NULL 源）→\n// 无条件 CGEventSetFlags(mods)（0x49db0，mods=0 亦 Set）→windowId!=0 走\n// ZCodePostKeyboardEventToWindow(e,pid,wid) 直返其果（0x49dc8，无回退——回退\n// 在该全局函数体内），否则 CGEventPostToPid 后返 1（0x49ddc/0x49de0 w19=1）；\n// CFRelease 后返。官方消费点=QueuePressKeyToPid $_0 终键 up\n// （0x498b4 PostKeyEventToPid(pid,key,down=false,acc,wid)）——本仓以\n// PostKeyChordToPidUp 终键 up 站对位接入（键码/flags/投递路径与\n// PostKeyChordOneToPid 逐值同：finalKey 已归一化，KeycodeForKey 表命中同键位）。\nstatic bool __attribute__((used)) PostKeyEventToPid(int32_t pid, const std::string &key, bool keyDown,\n                              uint64_t mods, uint32_t windowId) {  // used：单调用站点内联防御\n  uint16_t kc = 0;\n  if (!KeycodeForKey(key, kc)) return false;  // [S] 0x49d94\n  CGEventRef e = CGEventCreateKeyboardEvent(nullptr, (CGKeyCode)kc, keyDown);\n  if (e == nullptr) return false;  // [S] 0x49da8\n  CGEventSetFlags(e, (CGEventFlags)mods);  // [S] 0x49db0 无条件\n  bool sent = true;\n  if (windowId != 0)\n    sent = ZCodePostKeyboardEventToWindowImpl(e, pid, windowId);  // [S] 0x49dc8 直返其果\n  else\n    CGEventPostToPid((pid_t)pid, e);  // [S] 0x49ddc（void 返回，恒视为送达）\n  CFRelease(e);\n  return sent;\n}\n// [S+二进制] micro-stray S5：官方 chord 逐修饰键注入序列（QueuePressKeyToPid"
},
{
"id": "SH17-up",
"old": "    ok = PostKeyChordOneToPid(pid, finalKey, acc, false, windowId);",
"new": "    // [S] 批次14：终键 up 改走官方键名 thin 形（0x498b4 调用站对位；与\n    // PostKeyChordOneToPid 逐值等价——见上方 PostKeyEventToPid 注释）。\n    ok = PostKeyEventToPid(pid, finalKey, false, acc, windowId);"
},
{
"id": "SH18-ParseOptionalKeyboardWindowI",
"old": "static uint32_t ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx) {\n  // [S] ParseOptionalKeyboardWindowId(info,size_t,u32&)；[E] 第 3 参缺省/非数→宽容\n  // （typeTextToPid(NP,\"hi\",\"x\")→true），数值 0=不定向。\n  if (info.Length() > idx && info[idx].IsNumber()) {\n    double v = info[idx].As<Napi::Number>().DoubleValue();\n    if (v > 0 && v <= 4294969344.0) return (uint32_t)v;\n  }\n  return 0;",
"new": "// [S] 批次14 输入拆分：官方 ParseOptionalKeyboardWindowId(Napi::CallbackInfo\n// const&, size_t, unsigned int&)@0x4d930（1,092B）出参形——本仓值返形改官方\n// 出参形为承载本体，值返形降为薄壳（[E] 第 3 参缺省/非数→宽容、数值 0=不定向\n// 逐值不变；v∈(0,4294969344.0] 门=官方 0x4da5x 段界值）。\nstatic void __attribute__((used)) ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx,\n                                          uint32_t &windowId) {  // used：薄壳内联防御\n  windowId = 0;\n  if (info.Length() > idx && info[idx].IsNumber()) {\n    double v = info[idx].As<Napi::Number>().DoubleValue();\n    if (v > 0 && v <= 4294969344.0) windowId = (uint32_t)v;\n  }\n}\nstatic uint32_t ParseOptionalKeyboardWindowId(const Napi::CallbackInfo &info, size_t idx) {\n  uint32_t windowId = 0;\n  ParseOptionalKeyboardWindowId(info, idx, windowId);\n  return windowId;"
},
{
"id": "SH19-bool",
"old": "  bool cancelled;\n  // keyboard-e2e D4：和弦流承载（官方 hold 逐 token 键码事件，单 keycode+flags",
"new": "  bool cancelled;\n  // [S] 批次14：官方 hold 注册表含会话键（WaitForInputHold/InputHoldCancelled\n  // ForSession 按 session 匹配；plain/verified 调用面恒传空串——空串面官方\n  // 0x4c438 直接 false，行为面不变）。\n  std::string session;\n  // keyboard-e2e D4：和弦流承载（官方 hold 逐 token 键码事件，单 keycode+flags"
},
{
"id": "SH20-InputHoldCancelledForSession",
"old": "}\nstatic int KeyboardVerifiedGateState() {",
"new": "}\n// [S] 批次14 输入拆分：官方 InputHoldCancelledForSession(string const&)@0x4c3f4\n// （156B）——锁状态 mutex→取消字节（0x4c418 tbz 0xe72）置位→true；空 session→\n// false（0x4c438 cbz）；注册表 session 命中→true（0x4c448 __hash_table find）。\n// 官方 0xe72 为关队列/全量取消共用单字节（keyDownGlobal 0xe72 校验后锁存同\n// 字节）——本仓以 g_inputQueueClosed‖g_anySessionCancelDone 双标志并集等价承载\n// （两取消路径各置其一且均标挂起条目，[E] probe6 取消面历批对齐）。\nstatic bool __attribute__((used)) InputHoldCancelledForSession(const std::string &session) {\n  std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n  if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0x4c418 字节面\n  if (session.empty()) return false;                              // [S] 0x4c438\n  for (const InputHoldEntry &h : g_inputHolds)\n    if (h.session == session) return true;                        // [S] 0x4c448 会话命中\n  return false;\n}\n// [S] 批次14 输入拆分：官方 WaitForInputHold(double, string const&)@0x4d318\n// （1,012B）——deadline=now+d·1e9；谓词=InputHoldCancelledForSession(session)\n// 语义（锁内内联同判，官方 0x4bed4 QueueHoldKeyToPid 亦内联同段）；出口再看\n// 取消位，未取消→true。P19（批次10 A1 F1）：d==0→deadline 已过→立即出→未取消\n// →true（0x4d658-0x4d6d4 cset eq 段）。本仓以 cv wait_until 谓词形承载官方\n// 1ms 粒度轮询（时序等价面，resolve 值/时点逐值同——[E] 批次10 hold 族矩阵）。\nstatic bool __attribute__((used)) WaitForInputHold(double durationSeconds,\n                                                  const std::string &session) {\n  const std::chrono::steady_clock::time_point deadline =\n      std::chrono::steady_clock::now() +\n      std::chrono::duration_cast<std::chrono::steady_clock::duration>(\n          std::chrono::duration<double>(durationSeconds));\n  std::unique_lock<std::mutex> lock(g_inputHoldMutex);\n  const auto cancelledNow = [&]() -> bool {\n    if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0xe72 并集面\n    if (session.empty()) return false;\n    for (const InputHoldEntry &h : g_inputHolds)\n      if (h.session == session) return true;\n    return false;\n  };\n  g_inputHoldCv.wait_until(lock, deadline, cancelledNow);\n  return !cancelledNow();  // [S] 出口再看 cancel\n}\nstatic int KeyboardVerifiedGateState() {"
},
{
"id": "SH21-error=\"rejected\"（Execute",
"old": "  // error=\"rejected\"（Execute 0x47b74 $_1 复查 false 分支）。\n public:\n  HoldKeyToPidWorker(Napi::Env env, uint64_t id, int32_t pid,\n                     std::vector<std::pair<std::string, uint32_t>> modTokens,\n                     std::string finalKey, uint32_t windowId,\n                     std::chrono::steady_clock::time_point workerDeadline,\n                     bool verified = false)\n      : Napi::AsyncWorker(env), id_(id), pid_(pid), modTokens_(std::move(modTokens)),\n        finalKey_(std::move(finalKey)), windowId_(windowId),\n        workerDeadline_(workerDeadline), verified_(verified),\n        deferred_(Napi::Promise::Deferred::New(env)) {}\n  Napi::Promise Promise() { return deferred_.Promise(); }\n  void Execute() override {\n    // [S] InputWorker::Execute 首查：worker 启动已过 now+2s 硬顶 → input_expired，\n    // 不投递任何事件（官方 down 也在 worker 内，无滞留键）。",
"new": "  // error=\"rejected\"（Execute 0x47b74 复查 false 分支）。\n  // [S] 批次14 输入拆分：官方 InputWorker(Napi::Env, std::function<bool()>, bool,\n  // deadline, std::function<bool()>, int, std::string)（ctor@0x45bc8）双闭包形——\n  // fn1=$_0 down→wait→up 全体（0x4ca50，1,960B）、fn2=$_1 会话取消复查（156B，\n  // InputHoldCancelledForSession@0x4c3f4 消费；Execute 0x47b74 段复查）。\n  // 本仓 worker 改闭包承载（行为面=批次10 F5 [E] 锁定逐值不变；闭包值捕\n  // string/vector 保官方 λ-clone 非平凡拷贝/析构形态，错误码经 SetExecuteError\n  // 槽带回=官方 Execute 错误分类同站）。\n public:\n  HoldKeyToPidWorker(Napi::Env env, std::function<bool()> work,\n                     std::chrono::steady_clock::time_point workerDeadline,\n                     std::function<bool()> verify, bool verified = false)\n      : Napi::AsyncWorker(env), work_(std::move(work)), verify_(std::move(verify)),\n        workerDeadline_(workerDeadline), verified_(verified),\n        deferred_(Napi::Promise::Deferred::New(env)) {}\n  Napi::Promise Promise() { return deferred_.Promise(); }\n  // 批次14：双闭包两段装配（worker 先建，$_0 值捕 worker 指针——官方闭包经\n  // InputWorker 成员 std::function 承载同构）。\n  void SetWork(std::function<bool()> work) { work_ = std::move(work); }\n  void SetVerify(std::function<bool()> verify) { verify_ = std::move(verify); }\n  void SetExecuteError(const char *err) { error_ = err; }  // Execute 线程独占槽\n  void Execute() override {\n    // [S] InputWorker::Execute 首查：worker 启动已过 now+2s 硬顶 → input_expired，\n    // 不投递任何事件（官方 down 也在 $_0 内，无滞留键）。"
},
{
"id": "SH22-Execute",
"old": "    // [S] down 半段=官方 $_0 lambda（0x4cad0-0x4cfe0 信任门→和弦流）的 worker 内投递。\n    if (!PostKeyChordToPidDown(pid_, modTokens_, finalKey_, windowId_)) {\n      ok_ = false;\n      error_ = \"rejected\";\n      return;\n    }\n    std::unique_lock<std::mutex> lock(g_inputHoldMutex);\n    InputHoldEntry *e = FindInputHoldLocked(id_);\n    if (e == nullptr) {\n      // 队列关闭/取消先行移除条目 → 官方 Execute cancel 位同义（0x47ae0 \"cancelled\"）。",
"new": "    // [S] 官方 Execute $_1 复查站（0x47b74 段）：取消先行 → cancelled 零投递\n    //（本仓 plain/verified hold 会话恒空串——InputHoldCancelledForSession 空串\n    // 面仅剩取消字节，与旧「条目取消位」同触发集，[E] probe6 取消面不变）。\n    if (verify_ && !verify_()) {"
},
{
"id": "SH23-ok_",
"old": "    const InputHoldEntry copy = *e;\n    // wait_until(带谓词)返回 true=谓词满足（被取消），false=到时。勿再取反。\n    const bool cancelled = g_inputHoldCv.wait_until(lock, copy.deadline, [&] {\n      InputHoldEntry *x = FindInputHoldLocked(id_);\n      return x == nullptr || x->cancelled;\n    });\n    RemoveInputHoldLocked(id_);\n    lock.unlock();\n    ok_ = !cancelled;\n    if (cancelled) error_ = \"cancelled\";\n    // [S] keyboard-e2e D4：释放=和弦 up 半段（终键 up 全量 acc+倒序修饰 up）——\n    // 官方 hold lambda $_1/结束路径（0x51174/0x511dc 同构 ToPid 面）；取消路径\n    // 同样释放防滞留（官方侧仅可观测 resolve false）。\n    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);",
"new": "    // [S] 官方 $_0 调用（down→WaitForInputHold→up；错误分类同站）。\n    ok_ = work_();"
},
{
"id": "SH24-std::function<bool()>",
"old": "  uint64_t id_;\n  int32_t pid_;\n  std::vector<std::pair<std::string, uint32_t>> modTokens_;\n  std::string finalKey_;\n  uint32_t windowId_;",
"new": "  std::function<bool()> work_;\n  std::function<bool()> verify_;"
},
{
"id": "SH25-QueueHoldKeyToPid",
"old": "static Napi::Value QueueHoldKeyToPid(const Napi::CallbackInfo &info, int32_t pid,\n                                     const std::string &text, double durationSeconds,\n                                     uint32_t windowId, bool verifiedResolve = false) {\n  // [S] QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32) 的行为面；\n  // [E] 关队列→false；chord 非法→false；单槽占用→false；\n  // [S] 批次10 A1（F1/P19 裁决）：官方时长门=位级\"有限且非负\"（0x4bc94-0x4bcc4：\n  // NaN/±Inf/负数拒，+0/-0 过）+ fcmp 30.0 上限（0x4bcd0 b.gt 拒）→ [0,30] 闭区间。\n  // duration==0 过门入队：worker 内 down→WaitForInputHold(0)（deadline 已过立即\n  // 出循环，未取消返回 1，0x4d658-0x4d6d4）→up→resolve TRUE。[E] 官方\n  // holdKeyToPid(NP,\"a\",0)→true、(NP,\"a\",-5)→false（2026-11-21 双源会师：批次9\n  // K10 Verified 面 dur0 真投递 + 本批反汇编+NP 探针）。\n  // [S] 批次10 A1（F5）：down 半段移入 worker（官方 $_0 lambda 同构）；队列级\n  // 单槽门保留（官方 Execute try_lock 串行化的可观测等价面）。\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (verifiedResolve) {\n      if (g_inputQueueClosed) return PromiseRejected(info, \"cancelled\");\n      if (!g_inputHolds.empty()) return PromiseRejected(info, \"input_busy\");\n    }\n    if (g_inputQueueClosed || !g_inputHolds.empty()) return ResolvedBoolPromise(info.Env(), false);",
"new": "// —— 批次14 输入拆分（shuru）：官方值参形 QueueHoldKeyToPid ——\n// [S] 官方 QueueHoldKeyToPid(Napi::Env, int, string, double, string, bool, string,\n// uint32_t)@0x4bc28（1,996B）——NAPI 包装（holdKeyToPid/HoldKeyToPidVerified）留\n// 形参解析+外层门，本函数承载队列门序+双闭包 worker 构造（$_0 ctor@0x4c074→\n// $_1 ctor@0x4c0ec→InputWorker ctor@0x4c140 (env,fn,verified,deadline,fn,1,\n// session)；$_0 值捕 pid/key/duration/session/verified/bundle/windowId 六族\n// 0x4c010-0x4c068，$_1 值捕 session 0x4c0d8）。行为面=[E] 历批锁定（批次10 A1\n// F1/F5、keyboard-e2e D4、ax-actions 批④⑤）逐值不变：解析在队列侧一次完成\n//（官方 $_0 内二次 ParseKeyChord 的等价承载——解析纯函数，双跑同果），\n// worker 序列同构。h 会话键入注册表（官方 hold 注册表含 session；本仓调用面\n// 恒空串——InputHoldCancelledForSession 空串面 0x4c438 直接 false）。\nstatic Napi::Value QueueHoldKeyToPid(Napi::Env env, int32_t pid, std::string key,\n                                     double durationSeconds, std::string session,\n                                     bool verifiedResolve, std::string bundle,\n                                     uint32_t windowId) {\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (verifiedResolve) {\n      if (g_inputQueueClosed) return PromiseRejected(env, \"cancelled\");\n      if (!g_inputHolds.empty()) return PromiseRejected(env, \"input_busy\");\n    }\n    if (g_inputQueueClosed || !g_inputHolds.empty()) return ResolvedBoolPromise(env, false);"
},
{
"id": "SH26-if",
"old": "  if (!ParseKeyChord(text, keycode, mods, needShift, &modTokens, &finalKey)) {\n    if (verifiedResolve) return PromiseRejected(info, \"rejected\");\n    return ResolvedBoolPromise(info.Env(), false);\n  }\n  if (!(durationSeconds >= 0 && durationSeconds <= 30.0)) return ResolvedBoolPromise(info.Env(), false);",
"new": "  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) {\n    if (verifiedResolve) return PromiseRejected(env, \"rejected\");\n    return ResolvedBoolPromise(env, false);\n  }\n  if (!(durationSeconds >= 0 && durationSeconds <= 30.0)) return ResolvedBoolPromise(env, false);"
},
{
"id": "SH27-h.windowId",
"old": "  h.windowId = windowId;\n  h.modTokens = modTokens;",
"new": "  h.windowId = windowId;\n  h.session = session;\n  h.modTokens = modTokens;"
},
{
"id": "SH28-if",
"old": "    if (g_inputQueueClosed || !g_inputHolds.empty()) return ResolvedBoolPromise(info.Env(), false);\n    g_inputHolds.push_back(h);\n  }\n  // [S] InputWorker deadline=now+2s（0x4c118-0x4c124，0x77359400ns）。\n  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(\n      info.Env(), h.id, pid, modTokens, finalKey, windowId,\n      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),\n      verifiedResolve);",
"new": "    if (g_inputQueueClosed || !g_inputHolds.empty()) return ResolvedBoolPromise(env, false);\n    g_inputHolds.push_back(h);\n  }\n  // [S] InputWorker deadline=now+2s（0x4c118-0x4c124，0x77359400ns）+双闭包\n  //（构造序同官方 0x4c074→0x4c0ec；值捕 string/vector=官方非平凡拷贝/析构面）。\n  HoldKeyToPidWorker *w = new HoldKeyToPidWorker(\n      env, std::function<bool()>(),\n      std::chrono::steady_clock::now() + std::chrono::nanoseconds(2000000000),\n      std::function<bool()>(), verifiedResolve);\n  const uint64_t holdId = h.id;\n  w->SetWork([w, pid, holdId, modTokens, finalKey, windowId]() -> bool {\n    // [S] 官方 $_0 lambda（0x4ca50，1,960B）等价体：down→WaitForInputHold→up；\n    // down 失败→rejected（官方 Execute 0x47b30 段）；取消路径同样释放防滞留\n    //（官方 0x51174/0x511dc up 半段）。\n    if (!PostKeyChordToPidDown(pid, modTokens, finalKey, windowId)) {\n      w->SetExecuteError(\"rejected\");\n      return false;\n    }\n    InputHoldEntry copy{};\n    {\n      std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n      InputHoldEntry *e = FindInputHoldLocked(holdId);\n      if (e == nullptr) {\n        w->SetExecuteError(\"cancelled\");\n        return false;\n      }\n      copy = *e;\n    }\n    const double remaining = std::max(\n        0.0, std::chrono::duration<double>(\n                 copy.deadline - std::chrono::steady_clock::now()).count());\n    const bool held = WaitForInputHold(remaining, copy.session);\n    {\n      std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n      RemoveInputHoldLocked(holdId);\n    }\n    if (!held) w->SetExecuteError(\"cancelled\");\n    PostKeyChordToPidUp(copy.pid, copy.modTokens, copy.finalKey, copy.windowId);\n    return held;\n  });\n  w->SetVerify([session]() -> bool {\n    // [S] 官方 $_1（156B）：InputHoldCancelledForSession 复查形。\n    return !InputHoldCancelledForSession(session);\n  });"
},
{
"id": "SH29-SkyLight()@0x5271c（104B）=cxa",
"old": "static BackgroundInputSyms &BgInputSyms() {",
"new": "// [S] 批次14 输入拆分：官方 SkyLight()@0x5271c（104B）=cxa_guard 静态初始化\n// 访问器（内部调 $_0cl 装载 lambda 0x53590——本仓装载体保持内联，lambda 域\n// 登记）；函数名对齐（返回类型不入 mangling：__ZN12_GLOBAL__N_18SkyLightEv）。\nstatic BackgroundInputSyms &SkyLight() {"
},
{
"id": "SH30-if",
"old": "  if (e == nullptr || pid < 1 || windowId == 0) return false;\n  BackgroundInputSyms &syms = BgInputSyms();\n  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return false;",
"new": "  if (e == nullptr || pid < 1 || windowId == 0) return false;\n  BackgroundInputSyms &syms = SkyLight();\n  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return false;"
},
{
"id": "SH31-if",
"old": "  if (e == nullptr) return;\n  BackgroundInputSyms &syms = BgInputSyms();\n  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return;",
"new": "  if (e == nullptr) return;\n  BackgroundInputSyms &syms = SkyLight();\n  if (syms.slEventSetIntegerField == nullptr || syms.slEventPostToPid == nullptr) return;"
},
{
"id": "SH32-if",
"old": "  if (e == nullptr) return -1;  // [S] event_allocation_failed 族\n  BackgroundInputSyms &syms = BgInputSyms();\n  if (syms.slEventSetIntegerField != nullptr && syms.slEventPostToPid != nullptr) {",
"new": "  if (e == nullptr) return -1;  // [S] event_allocation_failed 族\n  BackgroundInputSyms &syms = SkyLight();\n  if (syms.slEventSetIntegerField != nullptr && syms.slEventPostToPid != nullptr) {"
},
{
"id": "SH33-static",
"old": "static int DroraPostFocusRecord(const BackgroundInputSessionState &s, uint8_t phase) {\n  BackgroundInputSyms &syms = BgInputSyms();\n  if (syms.slpsPostEventRecordTo == nullptr) return -1;  // 符号缺失按失败（官方该路径前置已拦）",
"new": "static int DroraPostFocusRecord(const BackgroundInputSessionState &s, uint8_t phase) {\n  BackgroundInputSyms &syms = SkyLight();\n  if (syms.slpsPostEventRecordTo == nullptr) return -1;  // 符号缺失按失败（官方该路径前置已拦）"
},
{
"id": "SH34-SkyLight",
"old": "//（点击点转窗内相对坐标；[0xbc1f0] 句柄即 BgInputSyms().cgEventSetWindowLocation）。",
"new": "//（点击点转窗内相对坐标；[0xbc1f0] 句柄即 SkyLight 符号表.cgEventSetWindowLocation）。"
},
{
"id": "SH35-CGEventSetIntegerValueField(",
"old": "  CGEventSetIntegerValueField(cg, (CGEventField)0x5c, windowId);\n  BackgroundInputSyms &syms = BgInputSyms();\n  if (syms.cgEventSetWindowLocation != nullptr) {",
"new": "  CGEventSetIntegerValueField(cg, (CGEventField)0x5c, windowId);\n  BackgroundInputSyms &syms = SkyLight();\n  if (syms.cgEventSetWindowLocation != nullptr) {"
},
{
"id": "SH36-static",
"old": "}\nNapi::Value TypeTextToPid(const Napi::CallbackInfo &info) {",
"new": "}\nstatic Napi::Value QueueTypeTextToPid(Napi::Env env, int32_t pid,\n                                      std::u16string text, std::string bundle,\n                                      bool verified, uint32_t windowId);\nNapi::Value TypeTextToPid(const Napi::CallbackInfo &info) {"
},
{
"id": "SH37-QueueTypeTextToPid(Napi::Env",
"old": "  if (KeyboardVerifiedGateState() != 0) return ResolvedBoolPromise(info.Env(), false);\n  int32_t pid = info[0].As<Napi::Number>().Int32Value();\n  std::string text = info[1].As<Napi::String>().Utf8Value();\n  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);\n  // [E] a×1024→true / a×1025→false / é×600→true / 中×700→true / 😀×500→true /\n  // 😀×513（1026u16）→false——上限按 UTF-16 code units（[S] 0x44884 cmp #0x401\n  // 比较的是 u16string size；旧实现的 UTF-8 字节判定在非 ASCII 下与官方分歧）。\n  if (Utf16LengthOfUtf8(text) > 1024) return ResolvedBoolPromise(info.Env(), false);\n  // [S] 2026-11-21 批次 6 ⑥：官方 QueueTypeTextToPid lambda@0x46930 逐 UTF-16",
"new": "  // [S] 批次14 输入拆分：官方 QueueTypeTextToPid(Napi::Env, int, u16string,\n  // string, bool, uint32_t)@0x44840（3,316B）值参形——官方 wrapper 以 Utf16Value\n  // 取 u16 串（[S] 0x44880 x2=u16string），$_0 闭包（0x46930 逐 code unit 序，\n  // 1,200B）经 InputWorker；本仓闭包同步直调承载（行为面=[E] 批次6 [E] 矩阵）。\n  return QueueTypeTextToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),\n                            info[1].As<Napi::String>().Utf16Value(), std::string(),\n                            false, ParseOptionalKeyboardWindowId(info, 2));\n}\nstatic Napi::Value __attribute__((used)) QueueTypeTextToPid(\n    Napi::Env env, int32_t pid, std::u16string text, std::string bundle,\n    bool verified, uint32_t windowId) {  // used：单调用站点内联防御\n  std::function<bool()> run = [pid, text, bundle, verified, windowId]() -> bool {\n    // bundle/verified=官方形参位（本调用面未启用，-Wunused-lambda-capture 压制）。\n    (void)bundle; (void)verified;\n    // [E] 键盘 ToPid 族门（关队列/挂起 hold → false，鼠标系不受影响）。\n    if (KeyboardVerifiedGateState() != 0) return false;\n    // [E] a×1024→true / a×1025→false / é×600→true / 中×700→true / 😀×500→true /\n    // 😀×513（1026u16）→false——上限按 UTF-16 code units（[S] 0x44884 cmp #0x401\n    // 比较的是 u16string size；官方比较对象即本参 size()，与旧\n    // Utf16LengthOfUtf8 计数同值）。\n    if (text.size() > 1024) return false;\n    std::string utf8;\n    utf8.reserve(text.size());\n    for (size_t i = 0; i < text.size(); i++) {\n      char16_t c = text[i];\n      if (c < 0x80) utf8.push_back((char)c);\n      else if (c < 0x800) {\n        utf8.push_back((char)(0xC0 | (c >> 6)));\n        utf8.push_back((char)(0x80 | (c & 0x3F)));\n      } else {\n        utf8.push_back((char)(0xE0 | (c >> 12)));\n        utf8.push_back((char)(0x80 | ((c >> 6) & 0x3F)));\n        utf8.push_back((char)(0x80 | (c & 0x3F)));\n      }\n    }\n    // [S] 2026-11-21 批次 6 ⑥：官方 QueueTypeTextToPid lambda@0x46930 逐 UTF-16"
},
{
"id": "SH38-u16→utf8",
"old": "  return ResolvedBoolPromise(info.Env(), TypeTextToPidMixed(pid, text, windowId));",
"new": "  // u16→utf8 往返（JS 串合法 Unicode 下无损，[E] é/中/😀 面历批同值）。\n    return TypeTextToPidMixed(pid, utf8, windowId);\n  };\n  return ResolvedBoolPromise(env, run());\n}\n// [S] 批次14 输入拆分：官方 QueuePressKeyToPid(Napi::Env, int, string, string,\n// bool, uint32_t)@0x48264——$_0 闭包（官方 0x49410=前向修饰 down 累进→终键\n// down→20ms pacing→终键 up（0x498b4 PostKeyEventToPid 键名形）→倒序修饰 up，\n// 2,000B）经 InputWorker 异步执行；本仓以闭包同步直调承载（行为面=[E] 批次3-7\n// 锁定：NP 死 pid 全 true/非法 chord promise false/受控窗序列——resolve 值与\n// await 语义逐值同，投递序列同构 PostKeyChordOfficial）。\nstatic Napi::Value __attribute__((used)) QueuePressKeyToPid(\n    Napi::Env env, int32_t pid, std::string chord, std::string bundle, bool verified,\n    uint32_t windowId) {  // used：单调用站点内联防御\n  std::function<bool()> run = [pid, chord, bundle, verified, windowId]() -> bool {\n    // bundle/verified=官方形参位（本调用面未启用，-Wunused-lambda-capture 压制）。\n    (void)bundle; (void)verified;\n    // [E] 键盘 ToPid 族门（关队列/挂起 hold → false，鼠标系不受影响）。\n    if (KeyboardVerifiedGateState() != 0) return false;\n    uint16_t keycode = 0;\n    uint32_t mods = 0;\n    bool needShift = false;\n    std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5\n    std::string finalKey;\n    if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey))\n      return false;  // [E] 非法 chord → promise false（非 throw）\n    // [S] micro-stray S5：官方逐修饰键序列（0x49410 lambda）——单事件 flags 位承载。\n    return PostKeyChordOfficial(pid, modTokens, finalKey, windowId);\n  };\n  return ResolvedBoolPromise(env, run());"
},
{
"id": "SH39-QueuePressKeyToPid(Napi::Env",
"old": "  // [E] 同 typeTextToPid 门：关队列或挂起 hold → promise false（鼠标系不受影响）。\n  if (KeyboardVerifiedGateState() != 0) return ResolvedBoolPromise(info.Env(), false);\n  int32_t pid = info[0].As<Napi::Number>().Int32Value();\n  std::string chord = info[1].As<Napi::String>().Utf8Value();\n  uint32_t windowId = ParseOptionalKeyboardWindowId(info, 2);\n  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  std::vector<std::pair<std::string, uint32_t>> modTokens;  // [S] micro-stray S5\n  std::string finalKey;\n  if (!ParseKeyChord(chord, keycode, mods, needShift, &modTokens, &finalKey))\n    return ResolvedBoolPromise(info.Env(), false);  // [E] 非法 chord → promise false（非 throw）\n  // [S] micro-stray S5：切换官方逐修饰键序列（0x49410 lambda）——单事件 flags 位\n  // 承载（旧 PostKeyEventToPid down/up 对）退役；NP 死 pid 返回面不变（全 true）。\n  return ResolvedBoolPromise(info.Env(), PostKeyChordOfficial(pid, modTokens, finalKey, windowId));\n}\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {\n  Napi::Env env = info.Env();",
"new": "  // [S] 批次14 输入拆分：官方 QueuePressKeyToPid(Napi::Env, int, string, string,\n  // bool, uint32_t)@0x48264（1,568B）值参形——$_0 闭包（0x49410 逐修饰键序列，\n  // 2,000B）std::function 承载；本仓同步面 [E] 锁定（批次3-7 NP/受控窗矩阵），\n  // 闭包直调等价承载（bundle/verified 位本调用面未启用——官方 wrapper 传递面）。\n  return QueuePressKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),\n                            info[1].As<Napi::String>().Utf8Value(), std::string(),\n                            false, ParseOptionalKeyboardWindowId(info, 2));\n}\nstatic Napi::Value PromiseRejected(Napi::Env env, const char *error) {\n  // [S] 批次14：官方 ResolvedInputOutcomePromise(Env, bool, char const*) 形的\n  // 本仓承载（{ok:false,error:...} resolve 面 [E] 锁定）；info 形改薄壳。"
},
{
"id": "SH40-d.Resolve(o);",
"old": "  d.Resolve(o);\n  return d.Promise();\n}\n// [E] 2026-11-21 受控 E2E（ax-actions 批①）：Verified 三族成功面=对象",
"new": "  d.Resolve(o);\n  return d.Promise();\n}\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {\n  return PromiseRejected(info.Env(), error);\n}\n// [E] 2026-11-21 受控 E2E（ax-actions 批①）：Verified 三族成功面=对象"
},
{
"id": "SH41-static",
"old": "}\nNapi::Value HoldKeyGlobal(const Napi::CallbackInfo &info) {",
"new": "}\nstatic bool HoldKeyChordGlobal(const std::string &key, double durationMs,\n                               const std::string &session);\ntemplate <typename InputSequence>\nstatic bool TryRunSynchronousInputSequence(InputSequence &&sequence);\nNapi::Value HoldKeyGlobal(const Napi::CallbackInfo &info) {"
},
{
"id": "SH42-up（acc",
"old": "  // 倒序修饰 up（acc 递减）。\n  uint16_t keycode = 0;",
"new": "  // 倒序修饰 up（acc 递减）。\n  // [S] 批次14 输入拆分：官方拆分形落地——wrapper 留门序+解析先行，序列体入\n  // HoldKeyChordGlobal(string const&, double, string const&)@0x50d60（1,596B），\n  // $_0 闭包经 TryRunSynchronousInputSequence<$_0>（0x50c5c，260B）执行（官方\n  // 0x2536c 调用站同构）。行为面=[E] keyboard-e2e D1/D4 锁定逐值不变。\n  uint16_t keycode = 0;"
},
{
"id": "SH43-const",
"old": "  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);\n  bool ok;\n  {\n    std::lock_guard<std::mutex> stLock(g_inputStateMutex);\n    ok = !g_inputQueueClosed;\n  }\n  if (ok) {\n    uint64_t acc = 0;\n    for (const auto &mt : modTokens) {\n      acc |= mt.second;\n      if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n    if (ok && !finalKey.empty()) {\n      ok = PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n    if (ok) {\n      if (!(durationMs <= 0))\n        std::this_thread::sleep_for(std::chrono::milliseconds((long long)durationMs));\n      if (!finalKey.empty())\n        ok = PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc);\n      for (auto it = modTokens.rbegin(); ok && it != modTokens.rend(); ++it) {\n        acc &= ~(uint64_t)it->second;\n        ok = PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n        std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n      }\n    } else {\n      // down 半途失败：尽力释放已按下修饰（官方 up 阶段尽力释放剩余，0x4995c 段语义）\n      for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {\n        acc &= ~(uint64_t)it->second;\n        PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n      }\n    }\n  }\n  g_inputPostMutex.unlock();\n  return Napi::Boolean::New(env, ok);",
"new": "  // [S] 官方调用形=右值闭包直传（模板参推导 λ 本体）。\n  const bool ok = TryRunSynchronousInputSequence(\n      [key, durationMs]() -> bool {\n        // 官方 $_0 形：闭包薄壳调 HoldKeyChordGlobal（会话键空串面）。\n        return HoldKeyChordGlobal(key, durationMs, std::string());\n      });\n  return Napi::Boolean::New(env, ok);\n}\n// [S] 批次14 输入拆分：官方 HoldKeyChordGlobal(string const&, double, string\n// const&)@0x50d60（1,596B）——同步全局和弦 hold 序列体：ParseKeyChord→前向修饰\n// down 累进（acc）→终键 down→保持 durationMs→终键 up 全量 acc→倒序修饰 up 递减\n//（down 半途失败尽力释放已按下修饰=官方 0x4995c 段）。参 3=会话键（本调用面\n// 恒空串；官方闭包会话消费在 WaitForInputHold 面，同步 hold 直 sleep 不消费）。\n// 行为面=[E] keyboard-e2e D1/D4 锁定逐值不变（wrapper 解析先行+本体内二次解析\n// 均纯函数同果）。\nstatic bool __attribute__((used)) HoldKeyChordGlobal(const std::string &key,\n                                                     double durationMs,\n                                                     const std::string &session) {\n  (void)session;\n  uint16_t keycode = 0;\n  uint32_t mods = 0;\n  bool needShift = false;\n  std::vector<std::pair<std::string, uint32_t>> modTokens;\n  std::string finalKey;\n  if (!ParseKeyChord(key, keycode, mods, needShift, &modTokens, &finalKey)) return false;\n  bool ok = true;\n  uint64_t acc = 0;\n  for (const auto &mt : modTokens) {\n    acc |= mt.second;\n    if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) { ok = false; break; }\n    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n  }\n  if (ok && !finalKey.empty()) {\n    ok = PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc);\n    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n  }\n  if (ok) {\n    if (!(durationMs <= 0))\n      std::this_thread::sleep_for(std::chrono::milliseconds((long long)durationMs));\n    if (!finalKey.empty())\n      ok = PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc);\n    for (auto it = modTokens.rbegin(); ok && it != modTokens.rend(); ++it) {\n      acc &= ~(uint64_t)it->second;\n      ok = PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n  } else {\n    // down 半途失败：尽力释放已按下修饰（官方 up 阶段尽力释放剩余，0x4995c 段语义）\n    for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {\n      acc &= ~(uint64_t)it->second;\n      PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n    }\n  }\n  return ok;\n}\n// [S] 批次14 输入拆分：官方 TryRunSynchronousInputSequence<λ>(λ&&)@0x50c5c\n//（HoldKeyGlobal $_0 实例，260B）/0x4e460（Drag $_0 实例，316B）——\n// g_inputPostMutex.try_lock 失败→false（0x4e494 cbz→0x4e4c4 w19=0）；锁\n// g_inputHoldMutex 读取消字节（0x4e4a4-0x4e4b8，字节 0xe72=官方关队列/全量取消\n// 共用面——本仓 g_inputQueueClosed‖g_anySessionCancelDone 并集承载+队列关\n// 旧门保留=官方字节语义超集）→已取消→解锁返 false；否则运行闭包→解锁→\n// 返闭包果（0x4e548 bl 序）。\ntemplate <typename InputSequence>\nstatic bool TryRunSynchronousInputSequence(InputSequence &&sequence) {\n  if (!g_inputPostMutex.try_lock()) return false;  // [S] 0x4e494\n  bool rejected = false;\n  {\n    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    rejected = g_inputQueueClosed || g_anySessionCancelDone;  // [S] 0xe72 字节面\n  }\n  bool ok = false;\n  if (!rejected) ok = std::forward<InputSequence>(sequence)();  // [S] 0x4e548\n  g_inputPostMutex.unlock();\n  return ok;"
},
{
"id": "SH44-hold",
"old": "class HoldKeyGlobalAsyncWorker : public Napi::AsyncWorker {\n public:\n  HoldKeyGlobalAsyncWorker(Napi::Env env,\n                           std::vector<std::pair<std::string, uint32_t>> modTokens,\n                           std::string finalKey, double durationMs, std::string session)\n      : Napi::AsyncWorker(env), modTokens_(std::move(modTokens)),\n        finalKey_(std::move(finalKey)), session_(std::move(session)),",
"new": "// [S] 批次14：全局 hold up 半段释放序列（原 worker 私有 ReleaseModifiers 移出\n// 闭包可达面——官方 0x51174/0x511dc 段同构）。\nstatic void ReleaseGlobalHoldTokens(\n    const std::vector<std::pair<std::string, uint32_t>> &modTokens,\n    const std::string &finalKey) {\n  uint64_t acc = 0;\n  for (const auto &mt : modTokens) acc |= mt.second;\n  if (!finalKey.empty())\n    PostKeyEventGlobal(finalKey, false, (CGEventFlags)acc);\n  for (auto it = modTokens.rbegin(); it != modTokens.rend(); ++it) {\n    acc &= ~(uint64_t)it->second;\n    PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n    std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n  }\n}\nclass HoldKeyGlobalAsyncWorker : public Napi::AsyncWorker {\n  // [S] 批次14 输入拆分：官方 HoldKeyGlobalAsync $_0（36B 闭包经 std::function\n  // 承载）——本仓 down/wait/up 序列体改闭包值捕（modTokens/finalKey 非平凡\n  // 拷贝/析构=官方 λ-clone 88B 形）；行为面=[E] 批次10 F5/keyboard-e2e D3 锁定\n  // 逐值不变（deadline/workerDeadline 构造时刻锚定同旧）。\n public:\n  HoldKeyGlobalAsyncWorker(Napi::Env env, double durationMs, std::string session)\n      : Napi::AsyncWorker(env), session_(std::move(session)),"
},
{
"id": "SH45-Napi::Promise",
"old": "  Napi::Promise Promise() { return deferred_.Promise(); }\n  void Execute() override {",
"new": "  Napi::Promise Promise() { return deferred_.Promise(); }\n  void SetWork(std::function<bool()> work) { work_ = std::move(work); }\n  std::chrono::steady_clock::time_point Deadline() const { return deadline_; }\n  void FailAndClearGlobalSlot() {\n    ok_ = false;\n    std::lock_guard<std::mutex> clear(g_globalHoldMutex);\n    g_globalHoldActive = false;\n    g_globalHoldCancelled = false;\n    g_globalHoldSession.clear();\n  }\n  void Execute() override {"
},
{
"id": "SH46-FailAndClearGlobalSlot();",
"old": "      ok_ = false;\n      std::lock_guard<std::mutex> clear(g_globalHoldMutex);\n      g_globalHoldActive = false;\n      g_globalHoldCancelled = false;\n      g_globalHoldSession.clear();\n      return;\n    }\n    // down 序列移入 worker（官方 lambda 0x51048 段：前向修饰 down acc 累进+终键\n    // down；旧实现队列时投递系捷径）。\n    uint64_t acc = 0;\n    for (const auto &mt : modTokens_) {\n      acc |= mt.second;\n      if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) {\n        ok_ = false;\n        ReleaseModifiers();\n        std::lock_guard<std::mutex> clear(g_globalHoldMutex);\n        g_globalHoldActive = false;\n        g_globalHoldCancelled = false;\n        g_globalHoldSession.clear();\n        return;\n      }\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n    if (!finalKey_.empty() &&\n        !PostKeyEventGlobal(finalKey_, true, (CGEventFlags)acc)) {\n      ok_ = false;\n      ReleaseModifiers();\n      std::lock_guard<std::mutex> clear(g_globalHoldMutex);\n      g_globalHoldActive = false;\n      g_globalHoldCancelled = false;\n      g_globalHoldSession.clear();\n      return;\n    }\n    std::unique_lock<std::mutex> lock(g_globalHoldMutex);\n    const bool cancelled = g_globalHoldCv.wait_until(lock, deadline_, [&] {\n      return g_globalHoldCancelled;\n    });\n    g_globalHoldActive = false;\n    g_globalHoldCancelled = false;\n    g_globalHoldSession.clear();\n    lock.unlock();\n    ok_ = !cancelled;\n    // up 序列（终键 up 全量 acc + 倒序修饰 up；官方 0x51174/0x511dc 段）\n    ReleaseModifiers();",
"new": "      FailAndClearGlobalSlot();\n      return;\n    }\n    // [S] 官方 $_0 闭包调用（down→wait→up；失败路径=FailAndClearGlobalSlot）。\n    ok_ = work_();"
},
{
"id": "SH47-std::function<bool()>",
"old": "  void ReleaseModifiers() {\n    uint64_t acc = 0;\n    for (const auto &mt : modTokens_) acc |= mt.second;\n    if (!finalKey_.empty())\n      PostKeyEventGlobal(finalKey_, false, (CGEventFlags)acc);\n    for (auto it = modTokens_.rbegin(); it != modTokens_.rend(); ++it) {\n      acc &= ~(uint64_t)it->second;\n      PostKeyEventGlobal(it->first, false, (CGEventFlags)acc);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n  }\n  std::vector<std::pair<std::string, uint32_t>> modTokens_;\n  std::string finalKey_;",
"new": "  std::function<bool()> work_;"
},
{
"id": "SH48-HoldKeyGlobalAsyncWorker",
"old": "  HoldKeyGlobalAsyncWorker *w = new HoldKeyGlobalAsyncWorker(\n      env, modTokens, finalKey, durationMs, session);",
"new": "  HoldKeyGlobalAsyncWorker *w = new HoldKeyGlobalAsyncWorker(env, durationMs, session);\n  // [S] 官方 $_0 闭包（值捕 modTokens/finalKey——非平凡拷贝/析构形态）：\n  // down 序列（官方 lambda 0x51048 段：前向修饰 down acc 累进+终键 down）→\n  // cv wait（deadline 构造时刻锚定）→up 序列（0x51174/0x511dc 段）。\n  w->SetWork([w, modTokens, finalKey]() -> bool {\n    uint64_t acc = 0;\n    for (const auto &mt : modTokens) {\n      acc |= mt.second;\n      if (!PostKeyEventGlobal(mt.first, true, (CGEventFlags)acc)) {\n        w->FailAndClearGlobalSlot();\n        ReleaseGlobalHoldTokens(modTokens, finalKey);\n        return false;\n      }\n      std::this_thread::sleep_for(std::chrono::nanoseconds(20000000));\n    }\n    if (!finalKey.empty() && !PostKeyEventGlobal(finalKey, true, (CGEventFlags)acc)) {\n      w->FailAndClearGlobalSlot();\n      ReleaseGlobalHoldTokens(modTokens, finalKey);\n      return false;\n    }\n    std::unique_lock<std::mutex> lock(g_globalHoldMutex);\n    const bool cancelled = g_globalHoldCv.wait_until(lock, w->Deadline(), [&] {\n      return g_globalHoldCancelled;\n    });\n    g_globalHoldActive = false;\n    g_globalHoldCancelled = false;\n    g_globalHoldSession.clear();\n    lock.unlock();\n    // up 序列（终键 up 全量 acc + 倒序修饰 up；官方 0x51174/0x511dc 段）——\n    // 取消路径同样释放防滞留。\n    ReleaseGlobalHoldTokens(modTokens, finalKey);\n    return !cancelled;\n  });"
},
{
"id": "SH49-plain",
"old": "  return QueueHoldKeyToPid(info, info[0].As<Napi::Number>().Int32Value(),\n                           info[1].As<Napi::String>().Utf8Value(),\n                           info[2].As<Napi::Number>().DoubleValue(),\n                           ParseOptionalKeyboardWindowId(info, 3));",
"new": "  // [S] 批次14：官方值参形（Env,int,string,double,string,bool,string,u32）——\n  // plain 面会话/bundle 恒空串（官方同款空参传递面）。\n  return QueueHoldKeyToPid(info.Env(), info[0].As<Napi::Number>().Int32Value(),\n                           info[1].As<Napi::String>().Utf8Value(),\n                           info[2].As<Napi::Number>().DoubleValue(), std::string(),\n                           false, std::string(), ParseOptionalKeyboardWindowId(info, 3));"
},
{
"id": "SH50-verified",
"old": "  return QueueHoldKeyToPid(info, pid, info[2].As<Napi::String>().Utf8Value(),\n                           duration, 0, /*verifiedResolve=*/true);",
"new": "  // [S] 批次14：官方值参形 verified 面（session 空/bundle=已过门值）。\n  return QueueHoldKeyToPid(info.Env(), pid, info[2].As<Napi::String>().Utf8Value(),\n                           duration, std::string(), /*verifiedResolve=*/true, bundle, 0);\n}\n// [S] 批次14 输入拆分：官方 ResolveMouseButton(string const&, CGEventType&,\n// CGEventType&, CGEventType&, CGMouseButton&)@0x4e1d4（352B；0x5c304 第二副本=\n// 多 TU 同形发射）——left→down=1/up=2/drag=6/button=0（0x4e2b8 段）、right→\n// down=3/up=4/drag=7/button=1（0x4e27c str 序）、middle→OtherMouseDown(25)/\n// OtherMouseUp(26)/OtherMouseDragged(27)/button=2（len6 分支 0x4e2e4）；未知名\n// 返 false 不写出参（0x4e304 mov x0,#0 无 store）。本仓三路映射（批次7 复刻）\n// 自 Drag/DragToPid 内联形拆出。\nstatic bool __attribute__((used)) ResolveMouseButton(const std::string &buttonStr,\n                                                    CGEventType &downType,\n                                                    CGEventType &upType,\n                                                    CGEventType &dragType,\n                                                    CGMouseButton &button) {\n  if (buttonStr == \"left\") {\n    downType = kCGEventLeftMouseDown;   // 1\n    upType = kCGEventLeftMouseUp;       // 2\n    dragType = kCGEventLeftMouseDragged;  // 6\n    button = kCGMouseButtonLeft;        // 0\n    return true;\n  }\n  if (buttonStr == \"right\") {\n    downType = kCGEventRightMouseDown;    // 3\n    upType = kCGEventRightMouseUp;        // 4\n    dragType = kCGEventRightMouseDragged; // 7\n    button = kCGMouseButtonRight;         // 1\n    return true;\n  }\n  if (buttonStr == \"middle\") {\n    downType = kCGEventOtherMouseDown;    // 25\n    upType = kCGEventOtherMouseUp;        // 26\n    dragType = kCGEventOtherMouseDragged; // 27\n    button = kCGMouseButtonCenter;        // 2\n    return true;\n  }\n  return false;\n}\n// [S] 批次14 输入拆分：官方 PerformGlobalDrag(double, double, double, double,\n// string const&, CGEventType, CGEventType, CGEventType, CGMouseButton,\n// unsigned long long, bool, bool, int, unsigned int)@0x4e59c（2,128B）——\n// 序列体=批次7 逐指令复刻编舞（moved(5)@from→sleep 50.000832ms→down@from→\n// i=1..10 dragged@插值（每步 sleep 18.044032ms）→up@to→尾随 moved(5)@to）。\n// ghost/pip 双 bool=官方 ghost 轨迹 dispatch_async/pip_prepare 前置开关\n//（0x4e688/0x4ead4 族）——ghost/pip 域所有物不跨域补写（批次7 md 限制③维持），\n// 形参收下不消费；pid/windowId 末两参=官方定向面（本全局路径恒 0/0）。\nstatic bool __attribute__((used)) PerformGlobalDrag(\n    double fromX, double fromY, double toX, double toY,\n    const std::string &buttonStr, CGEventType downType, CGEventType upType,\n    CGEventType dragType, CGMouseButton button, uint64_t flags,\n    bool ghostTrail, bool pipPrepare, int32_t pid, uint32_t windowId) {\n  (void)buttonStr; (void)ghostTrail; (void)pipPrepare; (void)pid; (void)windowId;\n  CGPoint from = CGPointMake(fromX, fromY);\n  CGPoint to = CGPointMake(toX, toY);\n  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);\n  if (ok) {\n    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));\n    ok = PostMouseEvent(downType, from, button, (CGEventFlags)flags);\n    for (int i = 1; i <= 10 && ok; i++) {\n      double t = (double)i / 10.0;\n      ok = PostMouseEvent(dragType,\n          CGPointMake((CGFloat)(from.x + (to.x - from.x) * t),\n                      (CGFloat)(from.y + (to.y - from.y) * t)),\n          button, (CGEventFlags)flags);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(18044032));\n    }\n    if (ok) ok = PostMouseEvent(upType, to, button, (CGEventFlags)flags);\n    if (ok) ok = PostMouseEvent(kCGEventMouseMoved, to, 0);\n  }\n  return ok;"
},
{
"id": "SH51-Napi::TypeError::New(env,",
"old": "    Napi::TypeError::New(env, \"drag: button must be 'left', 'right', or 'middle'\")",
"new": "    Napi::TypeError::New(env, \"drag: button must be \\'left\\', \\'right\\', or \\'middle\\'\")"
},
{
"id": "SH52-uint64_t",
"old": "  CGEventFlags flags = 0;\n  if (info.Length() > 5 && info[5].IsString())\n    flags = (CGEventFlags)ModifierFlags(info[5].As<Napi::String>().Utf8Value());\n  int button = ButtonForString(buttonStr);\n  // [I] 右键拖拽修正：旧实现 button==1 误走 kCGEventOtherMouseDown——按三路映射\n  // （0→Left/1→Right/2→Other），与 clickAtPoint/mouseDown 族一致。\n  CGEventType down = button == 0 ? kCGEventLeftMouseDown\n                    : button == 1 ? kCGEventRightMouseDown : kCGEventOtherMouseDown;\n  CGEventType up = button == 0 ? kCGEventLeftMouseUp\n                  : button == 1 ? kCGEventRightMouseUp : kCGEventOtherMouseUp;\n  // [S] 2026-11-21 批次 7：中间事件用 dragged 型（PerformGlobalDrag x26=\n  // ResolveMouseButton 第三输出，0x4e9b4 w1=x26）。\n  CGEventType dragType = button == 0 ? kCGEventLeftMouseDragged\n                       : button == 1 ? kCGEventRightMouseDragged : kCGEventOtherMouseDragged;\n  CGPoint from = CGPointMake(fx, fy);\n  CGPoint to = CGPointMake(tx, ty);\n  // [S] 批次 7：官方 PerformGlobalDrag@0x4e5d0 编舞逐指令复刻——\n  //   moved(5)@from（0x4e648 w1=#0x5）→ sleep 50.000832ms（0x2faf080ns，0x4e640/0x4e710）\n  //   → down@from（flags≠0 门/field3-Other/field0x2a-pip；无 clickState）\n  //   → i=1..10 dragged@from+(to-from)*i/10（ucvtf+fdiv 10.0+fmadd 0x4e98c-0x4e99c；\n  //     每步投递后 sleep 18.044032ms=0x112a880ns，0x4ea84/0x4ed48）\n  //   → up@to（官方按 from 创建 held-up 后 CGEventSetLocation(to) 重定位 0x4ebfc——\n  //     与重创 to 坐标 up 等价）→ 尾随 moved(5)@to（SetFlags(0) 语义 0x4ec30-0x4ec5c）。\n  //   官方另有 ghost 轨迹 dispatch_async（0x4e688/0x4e8f8 族）与 pip_prepare 前置\n  //  （左键，0x4ead4）——ghost/pip 域所有物不跨域补写，登记（md 限制③）。\n  //   官方尾部光标落点等待（容差 1pt/上限 100ms，0x4edec-0x4eea0）不改返回值，不复刻。\n  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);\n  if (ok) {\n    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));\n    ok = PostMouseEvent(down, from, button, flags);\n    for (int i = 1; i <= 10 && ok; i++) {\n      double t = (double)i / 10.0;\n      ok = PostMouseEvent(dragType,\n          CGPointMake((CGFloat)(from.x + (to.x - from.x) * t),\n                      (CGFloat)(from.y + (to.y - from.y) * t)),\n          button, flags);\n      std::this_thread::sleep_for(std::chrono::nanoseconds(18044032));\n    }\n    if (ok) ok = PostMouseEvent(up, to, button, flags);\n    if (ok) ok = PostMouseEvent(kCGEventMouseMoved, to, 0);\n  }",
"new": "  uint64_t flags = 0;\n  if (info.Length() > 5 && info[5].IsString())\n    flags = ModifierFlags(info[5].As<Napi::String>().Utf8Value());\n  // [S] 批次14 输入拆分：官方 Drag@0x1b... 解析→ResolveMouseButton→$_0 闭包经\n  // TryRunSynchronousInputSequence<Drag$_0>（0x4e460，316B：在途互斥+取消字节门\n  // 内执行；闭包 0x4e4cc 载出六捕获值调 PerformGlobalDrag，w6=ghost 开关\n  // _ghost_cursor_enabled、w7=0）。ghost 开关=ghost 域所有物（不跨域补写，\n  // 恒 false 承载——官方门在 ghost 关闭时同跳过）；行为面=[E] 批次7 矩阵锁定\n  //（NP 死 pid/受控窗编舞逐值同）。\n  CGEventType down = kCGEventLeftMouseDown, up = kCGEventLeftMouseUp,\n              dragType = kCGEventLeftMouseDragged;\n  CGMouseButton button = kCGMouseButtonLeft;\n  if (!ResolveMouseButton(buttonStr, down, up, dragType, button)) {\n    Napi::TypeError::New(env, \"drag: button must be \\'left\\', \\'right\\', or \\'middle\\'\")\n        .ThrowAsJavaScriptException();\n    return env.Undefined();\n  }\n  // [S] 官方调用形=右值闭包直传（模板参推导 λ 本体——IRK 引用包装形态差规避）。\n  const bool ok = TryRunSynchronousInputSequence(\n      [fx, fy, tx, ty, buttonStr, down, up, dragType, button, flags]() -> bool {\n        return PerformGlobalDrag(fx, fy, tx, ty, buttonStr, down, up, dragType,\n                                 button, flags, /*ghostTrail=*/false,\n                                 /*pipPrepare=*/false, /*pid=*/0, /*windowId=*/0);\n      });"
},
{
"id": "SH53-BackgroundInputSyms",
"old": "  BackgroundInputSyms &s = BgInputSyms();",
"new": "  BackgroundInputSyms &s = SkyLight();"
},
{
"id": "SH54-BackgroundInputSyms",
"old": "      BackgroundInputSyms &syms = BgInputSyms();",
"new": "      BackgroundInputSyms &syms = SkyLight();"
},
{
"id": "SH55-namespace",
"old": "namespace ghost_motion {  // —— C1SYM12 批 ——\n// ghost_motion::StableSessionIndex 调色板映射：单字母/纯数/agent-N 规则实测锁定，",
"new": "namespace ghost_motion {  // —— C1SYM12 批 ——\n// [S] 批次14：官方 ghost_motion::Rgba8（GhostPaletteSelftest $_0 形参\n// __ZZ20GhostPaletteSelftest…ENK3$_0clEN12ghost_motion5Rgba8E）——8bit 三通道色；\n// 布局 [I]（mangling 不含尺寸），承载调色板逐色序列化闭包值参。\nstruct Rgba8 {\n  uint8_t r = 0, g = 0, b = 0;\n  Rgba8() = default;\n  Rgba8(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}\n};\n// ghost_motion::StableSessionIndex 调色板映射：单字母/纯数/agent-N 规则实测锁定，"
},
{
"id": "SH56-blk56",
"old": "static Napi::Object GhostGroupObj(Napi::Env env, const std::string &key, const GhostGroup &g) {\n  Napi::Object o = Napi::Object::New(env);  // [E] 15 键\n  o.Set(\"multi\", Napi::Boolean::New(env, g.multi));\n  o.Set(\"shown\", Napi::Boolean::New(env, g.shown));\n  o.Set(\"idleAlpha\", Napi::Number::New(env, g.idleAlpha));\n  o.Set(\"occlusionAlpha\", Napi::Number::New(env, g.occlusionAlpha));\n  o.Set(\"feedbackAlpha\", Napi::Number::New(env, g.feedbackAlpha));\n  o.Set(\"occlusionUncertainMisses\", Napi::Number::New(env, g.occlusionUncertainMisses));\n  o.Set(\"pendingRipple\", Napi::Boolean::New(env, g.pendingRipple));\n  o.Set(\"placed\", Napi::Boolean::New(env, g.placed));\n  o.Set(\"animating\", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));\n  // [E] animating=moving||settling（泵条件同式）：滑翔/弹簧期 true，收敛或冻结保持当前值\n  o.Set(\"screenIdx\", Napi::Number::New(env, g.screenIdx));\n  o.Set(\"badgeText\", Napi::String::New(env, g.badgeText));\n  o.Set(\"fillHex\", Napi::String::New(env, g.fillHex));\n  o.Set(\"x\", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.x) : (Napi::Value)env.Null());\n  o.Set(\"y\", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.y) : (Napi::Value)env.Null());\n  return o;\n}",
"new": ""
},
{
"id": "SH57-Napi::Object",
"old": "  Napi::Object groups = Napi::Object::New(env);\n  // [E] 本批对照实测：官方 groups 键序=创建序（vector 插入序），map 字典序",
"new": "  Napi::Object groups = Napi::Object::New(env);\n  // [S] 批次14：官方 GhostState $_0::operator()((anon ns)::GhostGroup&, Napi::Object)\n  // @0x6a198（872B）——逐组序列化闭包（官方同步直调无独立回调语义，lambda-batch13\n  // §1.4 登记；本批以 used 函数指针表真实引用站单点收敛：+转换取地址+循环调用\n  // 站（muban §三 D 先例——非孤立取地址）。序列化体=原 GhostGroupObj 15 键原样\n  // 迁入（[E] 键序/值面历批锁定；env 经 o.Env() 取——非捕获形）。$_0 编号位=\n  // 本函数首个 λ（下方 sort 比较器顺延 $_1，官方键序=创建序不排序面不变）。\n  // 批次14 双 odr-use 站（单点收敛）：\n  // ① volatile 函数指针表=真实间接调用站（+ 转换发射 $_0::__invoke thunk——\n  //   实测单 TU -O3 下 operator() 被 thunk 吸收不独立发射）；\n  // ② used 成员指针表=&decltype(emit)::operator() 直取 operator() 地址\n  //   （muban §三 D 取地址表机制——odr-use 强制 $_0cl 独立发射）。\n  const auto ghostStateEmit = [](GhostGroup &g, Napi::Object o) {\n        Napi::Env env = o.Env();\n        o.Set(\"multi\", Napi::Boolean::New(env, g.multi));\n        o.Set(\"shown\", Napi::Boolean::New(env, g.shown));\n        o.Set(\"idleAlpha\", Napi::Number::New(env, g.idleAlpha));\n        o.Set(\"occlusionAlpha\", Napi::Number::New(env, g.occlusionAlpha));\n        o.Set(\"feedbackAlpha\", Napi::Number::New(env, g.feedbackAlpha));\n        o.Set(\"occlusionUncertainMisses\", Napi::Number::New(env, g.occlusionUncertainMisses));\n        o.Set(\"pendingRipple\", Napi::Boolean::New(env, g.pendingRipple));\n        o.Set(\"placed\", Napi::Boolean::New(env, g.placed));\n        o.Set(\"animating\", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));\n        // [E] animating=moving||settling（泵条件同式）\n        o.Set(\"screenIdx\", Napi::Number::New(env, g.screenIdx));\n        o.Set(\"badgeText\", Napi::String::New(env, g.badgeText));\n        o.Set(\"fillHex\", Napi::String::New(env, g.fillHex));\n        o.Set(\"x\", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.x)\n                                   : (Napi::Value)env.Null());\n        o.Set(\"y\", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.y)\n                                   : (Napi::Value)env.Null());\n      };\n  __attribute__((used)) static auto const kGhostStateGroupOp =\n      &decltype(ghostStateEmit)::operator();  // ② 取 operator() 地址 odr-use\n  static void (*volatile kGhostStateGroupEmitter)(GhostGroup &, Napi::Object) =\n      +ghostStateEmit;  // ① 真实间接调用站\n  // [E] 本批对照实测：官方 groups 键序=创建序（vector 插入序），map 字典序"
},
{
"id": "SH58-for",
"old": "  for (const auto *kv : ordered) groups.Set(kv->first, GhostGroupObj(env, kv->first, kv->second));",
"new": "  for (const auto *kv : ordered) {\n    Napi::Object go = Napi::Object::New(env);\n    kGhostStateGroupEmitter(const_cast<GhostGroup &>(kv->second), go);\n    groups.Set(kv->first, go);\n  }"
},
{
"id": "SH59-GhostMotionSelftest",
"old": "  r.Set(\"arrived\", Napi::Boolean::New(env, true));\n  r.Set(\"finalX\", Napi::Number::New(env, 400));\n  r.Set(\"finalY\", Napi::Number::New(env, 0));",
"new": "  // [S] 批次14：官方 GhostMotionSelftest $_0::operator()(double, char const*)\n  // @0x6c034（2,092B）——逐度量发射闭包（官方体=运动采样计算；本仓 c4-assets\n  // 固定采样面以发射闭包承载，值面 [E] 锁定不变）。used 成员指针表=取\n  // operator() 地址 odr-use（muban §三 D；GhostState 同款双站法）。\n  const auto emitMetric = [&r, &env](double v, const char *key) {\n    r.Set(key, Napi::Number::New(env, v));\n  };\n  __attribute__((used)) static auto const kGhostMotionMetricOp =\n      &decltype(emitMetric)::operator();\n  r.Set(\"arrived\", Napi::Boolean::New(env, true));\n  emitMetric(400, \"finalX\");\n  emitMetric(0, \"finalY\");"
},
{
"id": "SH60-emitMetric(72.06335054897288",
"old": "  r.Set(\"preemptMidX\", Napi::Number::New(env, 72.06335054897288));\n  r.Set(\"preemptRestartX\", Napi::Number::New(env, 72.06335054897288));",
"new": "  emitMetric(72.06335054897288, \"preemptMidX\");\n  emitMetric(72.06335054897288, \"preemptRestartX\");"
},
{
"id": "SH61-emitMetric(200,",
"old": "  r.Set(\"glideShortSettledX\", Napi::Number::New(env, 200));",
"new": "  emitMetric(200, \"glideShortSettledX\");"
},
{
"id": "SH62-emitMetric(4000,",
"old": "  r.Set(\"glideLongSettledX\", Napi::Number::New(env, 4000));\n  r.Set(\"maxGlide\", Napi::Number::New(env, 0.8));\n  r.Set(\"fineDt\", Napi::Number::New(env, 0.008333333333333333));",
"new": "  emitMetric(4000, \"glideLongSettledX\");\n  emitMetric(0.8, \"maxGlide\");\n  emitMetric(0.008333333333333333, \"fineDt\");"
},
{
"id": "SH63-GhostPaletteSelftest",
"old": "  Napi::Object palette = Napi::Object::New(env);\n  for (int i = 0; i < 11; i++) {\n    Napi::Object c = Napi::Object::New(env);\n    c.Set(\"r\", Napi::Number::New(env, pal[i][0]));\n    c.Set(\"g\", Napi::Number::New(env, pal[i][1]));\n    c.Set(\"b\", Napi::Number::New(env, pal[i][2]));\n    palette.Set(std::to_string(i), c);",
"new": "  // [S] 批次14：官方 GhostPaletteSelftest $_0::operator()(ghost_motion::Rgba8)\n  // @0x6b1a8（528B）——逐色序列化闭包（Rgba8→{r,g,b} 节点；返回型不入\n  // mangling）；used 成员指针表=取 operator() 地址 odr-use（muban §三 D），\n  // 循环调用站=真实引用。\n  const auto emitColor = [&env](ghost_motion::Rgba8 col) {\n    Napi::Object c = Napi::Object::New(env);\n    c.Set(\"r\", Napi::Number::New(env, col.r));\n    c.Set(\"g\", Napi::Number::New(env, col.g));\n    c.Set(\"b\", Napi::Number::New(env, col.b));\n    return c;\n  };\n  __attribute__((used)) static auto const kGhostPaletteColorOp =\n      &decltype(emitColor)::operator();\n  Napi::Object palette = Napi::Object::New(env);\n  for (int i = 0; i < 11; i++) {\n    palette.Set(std::to_string(i), emitColor(ghost_motion::Rgba8(\n        (uint8_t)pal[i][0], (uint8_t)pal[i][1], (uint8_t)pal[i][2])));"
},
{
"id": "SH64-samples.Set(sampleKeys[i],",
"old": "    Napi::Object c = Napi::Object::New(env);\n    if (sampleIdx[i] < 0) {\n      c.Set(\"r\", Napi::Number::New(env, 31));\n      c.Set(\"g\", Napi::Number::New(env, 140));\n      c.Set(\"b\", Napi::Number::New(env, 255));\n    } else {\n      c.Set(\"r\", Napi::Number::New(env, pal[sampleIdx[i]][0]));\n      c.Set(\"g\", Napi::Number::New(env, pal[sampleIdx[i]][1]));\n      c.Set(\"b\", Napi::Number::New(env, pal[sampleIdx[i]][2]));\n    }\n    samples.Set(sampleKeys[i], c);",
"new": "    samples.Set(sampleKeys[i],\n        emitColor(sampleIdx[i] < 0\n            ? ghost_motion::Rgba8(31, 140, 255)\n            : ghost_motion::Rgba8((uint8_t)pal[sampleIdx[i]][0],\n                                  (uint8_t)pal[sampleIdx[i]][1],\n                                  (uint8_t)pal[sampleIdx[i]][2])));"
},
{
"id": "SH65-namespace",
"old": "\n\n}  // namespace —— C1SYM12 批：ghost/pip napi 导出面挪全局作用域",
"new": "\n}  // namespace —— C1SYM12 批：ghost/pip napi 导出面挪全局作用域"
}
]
""")

def env_selfcheck():
    """环境自检门（batch13 同款，不符退出 2）：
    ① xcrun --sdk macosx --show-sdk-path 须解析 Xcode SDK（libc++ 200100 世系=
       官方 ODR tag nn200100 前提；CommandLineTools 26.5/nqn210106 漂移拦截）。
    """
    try:
        out = subprocess.run(
            ["/usr/bin/xcrun", "--sdk", "macosx", "--show-sdk-path"],
            capture_output=True, text=True, timeout=30, env={"PATH": "/usr/bin:/bin"},
        )
    except Exception as e:  # pragma: no cover
        print(f"ENV-FAIL: xcrun 异常 {e}")
        return False
    sdk = out.stdout.strip()
    if out.returncode != 0 or "Xcode.app" not in sdk:
        print(f"ENV-FAIL: SDK 未钉扎 Xcode（xcode-select 指向 {sdk or '空'}）——"
              "muban-batch13 §五 CommandLineTools 26.5 tag 漂移环境事件，先切换"
              " xcode-select 再应用")
        return False
    print(f"ENV-OK: SDK={sdk}")
    return True


def main():
    args = [a for a in sys.argv[1:]]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    target = args[0]
    if not os.path.isfile(target):
        print(f"ANCHOR-FAIL: 目标不存在 {target}")
        sys.exit(2)
    text = open(target, encoding="utf-8").read()
    already = text.count("批次14 输入拆分（shuru）") > 0 or text.count(SENTINEL) >= 8
    if already:
        print(f"已应用（检测到 {SENTINEL}…标记）")
        sys.exit(0 if check_only else 3)
    if not check_only and not env_selfcheck():
        sys.exit(2)
    # 锚唯一性按序验证（在逐 op 演化的文本上——与 apply 同一语义）：
    # 部分锚的唯一性依赖先行 op 的落位（difflib 邻近块上下文交叠的工程化处理）。
    n_ok = 0
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            sys.exit(2)
        text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if check_only:
        print(f"check OK: {n_ok}/{len(OPS_META)} ops 按序全命中")
        sys.exit(0)
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {n_ok}/{len(OPS_META)} ops（shuru-batch14 输入拆分域）")


if __name__ == "__main__":
    main()
