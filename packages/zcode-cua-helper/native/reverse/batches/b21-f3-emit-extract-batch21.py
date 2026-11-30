#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""merged 形态发射域批次 21（A3+A'1+B8+C13=25 枚）——b21-f3-emit-extract-batch21.py

任务=施工3·F3 merged 形态发射域：账簿 merged 桶 29 行中 25 枚逐枚改源发射
（used/匿名 ns 复合/签名改形/宿主逻辑提取）；4 枚零名载体项留桶（md 登记）。
  A 档×3（used 发射）：LookupProvidedPaste / GhostCursorOverlayEnabled /
     IsCuaHelperGhostOverlay（后者含匿名 ns 迁移）；
  A'档×1（匿名 ns 枚举复合）：AxCapturePhaseName（enum AxCapturePhase 形参）；
  B 档×8（签名改形+调用点重排）：AxCaptureOperationName（enum 形参）/
     ResolvedInputOutcomePromise(Env,bool,char*) / BeginDirectFeedback(GhostGroup&,
     d,d,b) / StableSessionIndex(const char*,int=模数[前置门反汇编定谳]) /
     SessionStrokeForFill(Rgba8 值参,ghost_motion 迁驻) /
     LivePidMatchesExpectedBundle(int,NSString*) /
     CopyLiveWindowSizeForIdentity(j,i,CGSize*,CGRect*) /
     CopyInteractiveWindowsAtPoint(CGPoint,j) 返回 {packed,bestWid}；
  C 档×13（宿主逻辑提取）：CopyDictionaryInt64 / CopyCGWindowsForPid（sret 向量形）/
     FindBestCGWindowForPid / CaptureEpochGuard::Commit / ProbeAxWindowAttribute（λ 提取）/
     CopyOptionalBoolAttr / MouseDownOutcomeToJs（OnOK 提取+MouseDownOutcome 复合）/
     GlobalDipToWindowContent / OptionalSessionArg（extern __Z18 形）/
     CurrentDisplayFrames / VisibilityTimer（uv 回调面发射件）/
     BuildMotionBezier（MoveTo 内联提取）/
     SeedPosition（ghost_geometry 域+DisplayFrame 别名直承）。
零行为改变预期（形态类全套=136 导出维持+25 枚实名清零断言+探针严格态
D(new,base)=∅+二次应用一致）；排除 4 枚=SessionFillAt/CopyPanelBoundsInQuartz
Coordinates/ParseIntegerArgument/ParseOptionalDimension（源内零名载体——行为面
重建域，本批不预支）。
用法：
  python3 b21-f3-emit-extract-batch21.py <generate-mac-rebuilt.py>   # 应用
  python3 b21-f3-emit-extract-batch21.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与演练记录见 batches/b21-f3-emit-extract-batch21.md。
"""

import json
import os
import sys

SENTINEL = "[b21-f3-emit-extract]"
OPS_META = json.loads(r"""
[
 {
  "id": "A1-LookupProvidedPaste-used",
  "old": "static std::shared_ptr<ProvidedPasteSession> LookupProvidedPaste(uint64_t token) {\n  // [S] 官方同名义符号 __ZN12_GLOBAL__N_119LookupProvidedPasteEy",
  "new": "__attribute__((used))  // [b21-f3-A1] 官方 __ZN12_GLOBAL__N_119LookupProvidedPasteEy@0x1b80 t 发射（-Os 全内联消除→used 保留定义；四消费点 ProvidedPasteServeData/Begin/Finish/Cancel 调用文本零改动，零行为差）\nstatic std::shared_ptr<ProvidedPasteSession> LookupProvidedPaste(uint64_t token) {\n  // [S] 官方同名义符号 __ZN12_GLOBAL__N_119LookupProvidedPasteEy"
 },
 {
  "id": "A2-GhostCursorOverlayEnabled-used",
  "old": "static bool g_ghostEnabled = false;",
  "new": "static bool g_ghostEnabled = false;\n// [b21-f3-A2] 官方 GhostCursorOverlayEnabled()@0x5d2ac（788B）形态发射件。\n// [S] 0x5d2c0-0x5d2d0：读全局缓存字节 0xbc280 bit0（ldrb+tbz#0），置位快路径\n// 返 1——本函数=该缓存读取薄壳（duotu19 已裁定 env 预置等价：值面/时序面均\n// 不可观测改变，见 ghost_cursor.mm RegisterGhostCursor 前言）；官方 miss 面\n// （bit0=0）为 getenv+tolower 五值集重解析（0x5d2e8-0x5d5b0），本仓承载=登记\n// 注册期一次性预置（AxEnvFlag 同集 {1,true,auto,on,always} 忽略大小写）。\n// 消费面调用文本零改动（各门直读 g_ghostEnabled 同值），used 防 -Os 消除。\n__attribute__((used))\nstatic bool GhostCursorOverlayEnabled() { return g_ghostEnabled; }"
 },
 {
  "id": "A3-IsCuaHelperGhostOverlay-used",
  "old": "[[maybe_unused]] static bool IsCuaHelperGhostOverlay(int32_t pid, int32_t winId,\n                                                     int32_t sharingState, bool fullyOnDisplay) {",
  "new": "[[maybe_unused]] __attribute__((used)) static bool IsCuaHelperGhostOverlay(int32_t pid, int32_t winId,\n                                                     int32_t sharingState, bool fullyOnDisplay) {"
 },
 {
  "id": "A3b-IsCuaHelperGhostOverlay-close",
  "old": "  return verdict;\n}\n// [S+二进制] CopyInteractiveWindowsAtPoint（0x77780 全函数）：WindowServer 点位",
  "new": "  return verdict;\n}  // [b21-f3-A3] used 发射收口（所在域本为匿名 ns——不包裹直挂 used；消费面 0x3163 调用文本零改动）\n// [S+二进制] CopyInteractiveWindowsAtPoint（0x77780 全函数）：WindowServer 点位"
 },
 {
  "id": "AP1-AxCapturePhaseName-enum-compound",
  "old": "static const char *DroraAxCapturePhaseName(int ph) {\n  static const char *const kNames[16] = {",
  "new": "// [b21-f3-A'1] 官方形参类型复合迁移：匿名 ns 枚举 AxCapturePhase（官方 mangled\n// 形参 ENS_14AxCapturePhaseE 的类型载体；枚举值域=官方 phase 表 0..15，\n// kAxCapturePhaseBound=哨兵）。函数名 Drora 前缀退役→官方 AxCapturePhaseName。\nenum AxCapturePhase { kAxCapturePhaseBound = 16 };  // 值域哨兵（枚举底 int，mangling 不含底层型）\n__attribute__((used))  // [b21-f3-A'1] 防 -Os 内联消除（ghostState 单点消费）\nstatic const char *AxCapturePhaseName(AxCapturePhase ph) {\n  static const char *const kNames[16] = {"
 },
 {
  "id": "AP1b-AxCapturePhaseName-body-tail",
  "old": "      \"admitted\", \"worker_started\", \"capture_lock\", \"accessibility_check\",\n      \"identity_check\", \"application_create\", \"cg_window_scan\", \"accessibility_warm\",\n      \"window_resolve\", \"window_stabilize\", \"window_metadata\", \"tree_traversal\",\n      \"menu_traversal\", \"final_identity_check\", \"app_snapshot\", \"native_complete\",\n  };\n  if (ph < 0 || ph > 15) return \"unknown\";\n  return kNames[ph];\n}",
  "new": "      \"admitted\", \"worker_started\", \"capture_lock\", \"accessibility_check\",\n      \"identity_check\", \"application_create\", \"cg_window_scan\", \"accessibility_warm\",\n      \"window_resolve\", \"window_stabilize\", \"window_metadata\", \"tree_traversal\",\n      \"menu_traversal\", \"final_identity_check\", \"app_snapshot\", \"native_complete\",\n  };\n  const int v = (int)ph;  // [b21-f3-A'1] 枚举形参内比较（值域/返回零改动）\n  if (v < 0 || v > 15) return \"unknown\";\n  return kNames[v];\n}"
 },
 {
  "id": "B1-AxCaptureOperationName-enum-param",
  "old": "static const char *DroraAxCaptureOperationName(int op) {\n  static const char *const kNames[32] = {",
  "new": "// [b21-f3-B1] 官方形参类型签名改形：匿名 ns 枚举 AxCaptureOperation（官方\n// ENS_18AxCaptureOperationE 载体；值域=官方 op 表 0..31）。Drora 前缀退役。\nenum AxCaptureOperation { kAxCaptureOperationBound = 32 };  // 值域哨兵\n__attribute__((used))  // [b21-f3-B1] 防 -Os 内联消除（ghostState 单点消费）\nstatic const char *AxCaptureOperationName(AxCaptureOperation op) {\n  static const char *const kNames[32] = {"
 },
 {
  "id": "B1b-AxCaptureOperationName-body-tail",
  "old": "      \"is_attribute_settable:AXValue\",     // 0x1d\n      \"get_window_id\",                     // 0x1e\n      \"app_snapshot\",                      // 0x1f\n  };\n  if (op < 0 || op > 31) return \"unknown\";\n  return kNames[op];\n}",
  "new": "      \"is_attribute_settable:AXValue\",     // 0x1d\n      \"get_window_id\",                     // 0x1e\n      \"app_snapshot\",                      // 0x1f\n  };\n  const int v = (int)op;  // [b21-f3-B1] 枚举形参内比较（值域/返回零改动）\n  if (v < 0 || v > 31) return \"unknown\";\n  return kNames[v];\n}"
 },
 {
  "id": "B1c-ghostState-callsites",
  "old": "  o.Set(\"phase\", Napi::String::New(env, DroraAxCapturePhaseName(st->phase)));  // [S] 0xc318\n  o.Set(\"last_ax_operation\", Napi::String::New(env, DroraAxCaptureOperationName(st->lastOperation)));  // [S] 0xc33c-0xc35c",
  "new": "  o.Set(\"phase\", Napi::String::New(env, AxCapturePhaseName((AxCapturePhase)st->phase)));  // [S] 0xc318（[b21-f3-A'1] 枚举形参适配 cast）\n  o.Set(\"last_ax_operation\", Napi::String::New(env, AxCaptureOperationName((AxCaptureOperation)st->lastOperation)));  // [S] 0xc33c-0xc35c（[b21-f3-B1] 枚举形参适配 cast）"
 },
 {
  "id": "B2-ResolvedInputOutcomePromise-decl",
  "old": "static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);\nstatic Napi::Value PromiseRejected(Napi::Env env, const char *error);  // 批次14：官方值参形配套",
  "new": "static Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);\nstatic Napi::Value ResolvedInputOutcomePromise(Napi::Env env, bool ok, const char *error);  // [b21-f3-B2] 官方 __ZN12_GLOBAL__N_127ResolvedInputOutcomePromiseEN4Napi3EnvEbPKc@0x458c0 签名改形（bool 参=官方形参面；本仓错误 resolve 承载恒 false，值面零改动）"
 },
 {
  "id": "B2b-ResolvedInputOutcomePromise-def",
  "old": "static Napi::Value PromiseRejected(Napi::Env env, const char *error) {\n  // [S] 批次14：官方 ResolvedInputOutcomePromise(Env, bool, char const*) 形的\n  // 本仓承载（{ok:false,error:...} resolve 面 [E] 锁定）；info 形改薄壳。\n  auto d = Napi::Promise::Deferred::New(env);\n  d.Resolve(AxOutcomeFromError(env, error));\n  return d.Promise();\n}\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {\n  return PromiseRejected(info.Env(), error);  // [S] 批次14：info 形薄壳（旧调用面）\n}",
  "new": "static Napi::Value ResolvedInputOutcomePromise(Napi::Env env, bool ok, const char *error) {\n  // [S] 批次14：官方 ResolvedInputOutcomePromise(Env, bool, char const*) 形的\n  // 本仓承载（{ok:false,error:...} resolve 面 [E] 锁定）；info 形改薄壳。\n  // [b21-f3-B2] 签名改形挂 bool 形参（官方 0x458c0 ABI w2 位）；本仓错误\n  // resolve 承载面恒 false，AxOutcomeFromError 值面零改动。\n  (void)ok;\n  auto d = Napi::Promise::Deferred::New(env);\n  d.Resolve(AxOutcomeFromError(env, error));\n  return d.Promise();\n}\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error) {\n  return ResolvedInputOutcomePromise(info.Env(), false, error);  // [S] 批次14：info 形薄壳（旧调用面；[b21-f3-B2] 改形后经官方名中转）\n}"
 },
 {
  "id": "B2c-ResolvedInputOutcomePromise-callsite1",
  "old": "      if (g_inputQueueClosed) return PromiseRejected(env, \"cancelled\");\n      if (!g_inputHolds.empty()) return PromiseRejected(env, \"input_busy\");",
  "new": "      if (g_inputQueueClosed) return ResolvedInputOutcomePromise(env, false, \"cancelled\");\n      if (!g_inputHolds.empty()) return ResolvedInputOutcomePromise(env, false, \"input_busy\");"
 },
 {
  "id": "B2d-ResolvedInputOutcomePromise-callsite2",
  "old": "    if (verifiedResolve) return PromiseRejected(env, \"rejected\");",
  "new": "    if (verifiedResolve) return ResolvedInputOutcomePromise(env, false, \"rejected\");"
 },
 {
  "id": "C1-CopyDictionaryInt64-extract-def",
  "old": "// [S] AxCapturePhaseName 表 @0xb4b58（16 项，>15 → \"unknown\"）——官方二进制仅",
  "new": "// [b21-f3-C1] 官方 __ZN12_GLOBAL__N_119CopyDictionaryInt64EPK14__CFDictionaryPK10__CFStringRx\n// 0x28b18 宿主逻辑提取件（InspectPngContent w/h 读点原内联体上移；[S] 官方\n// 0x28b28 CFDictionaryGetValue→0x28b2c CFGetTypeID CFNumber 门→CFNumberGetValue\n// SInt64 三步同构；返回=bool，出参 Rx=long long&）。\nstatic bool CopyDictionaryInt64(CFDictionaryRef dict, CFStringRef key, long long &out) {\n  CFNumberRef n = (CFNumberRef)CFDictionaryGetValue(dict, key);\n  if (n == nullptr) return false;\n  return CFNumberGetValue(n, kCFNumberSInt64Type, &out);\n}\n// [S] AxCapturePhaseName 表 @0xb4b58（16 项，>15 → \"unknown\"）——官方二进制仅"
 },
 {
  "id": "C1b-CopyDictionaryInt64-host-rewire",
  "old": "  if (ok) {\n    CFNumberRef wn = (CFNumberRef)CFDictionaryGetValue(props, kCGImagePropertyPixelWidth);\n    CFNumberRef hn = (CFNumberRef)CFDictionaryGetValue(props, kCGImagePropertyPixelHeight);\n    ok = wn != nullptr && CFNumberGetValue(wn, kCFNumberSInt64Type, &w) &&\n         hn != nullptr && CFNumberGetValue(hn, kCFNumberSInt64Type, &h);\n  }",
  "new": "  if (ok) {  // [b21-f3-C1] 提取件承载（短路序/键序零改动：w 先 h 后）\n    ok = CopyDictionaryInt64(props, kCGImagePropertyPixelWidth, w) &&\n         CopyDictionaryInt64(props, kCGImagePropertyPixelHeight, h);\n  }"
 },
 {
  "id": "C2-CaptureEpochGuard-Commit-extract",
  "old": "// capture 成功路径发放 epoch：per-pid 计数 +push 已发窗口 + 末 4 裁剪（=官方 Commit）。\nstatic uint64_t EpochIssueForPid(int32_t pid) {\n  std::lock_guard<std::mutex> lk(g_epochMu);\n  uint64_t e = ++g_epochNextByPid[pid];  // 默认 0 → 前置自增首个为 1（[E] 官方首调=1）\n  std::vector<uint64_t> &w = g_epochIssuedByPid[pid];\n  w.push_back(e);\n  if (w.size() * sizeof(uint64_t) >= 0x21) w.erase(w.begin(), w.end() - 4);  // [S] 0x3350\n  return e;\n}",
  "new": "// capture 成功路径发放 epoch：per-pid 计数 +push 已发窗口 + 末 4 裁剪（=官方 Commit）。\n// [b21-f3-C2] 官方 __ZN12_GLOBAL__N_117CaptureEpochGuard6CommitEv@0x33244 形态提取：\n// 发放体上移入 CaptureEpochGuard::Commit()（[S] 0x33260-0x33268 读 guard +0x0 pid/\n// +0x8 epoch 两字段后入发放链——本仓 epoch 字段=发放回写位，构造期 0 占位）。\n// EpochIssueForPid 免除名中间层退役（唯一消费点 0x3649 改走 guard.Commit()）。\nstruct CaptureEpochGuard {\n  int32_t pid;\n  uint64_t epoch;  // [S] 官方 +0x8（本仓=Commit 返回值回写位，体内不读）\n  uint64_t Commit();\n};\nuint64_t CaptureEpochGuard::Commit() {\n  std::lock_guard<std::mutex> lk(g_epochMu);\n  uint64_t e = ++g_epochNextByPid[pid];  // 默认 0 → 前置自增首个为 1（[E] 官方首调=1）\n  std::vector<uint64_t> &w = g_epochIssuedByPid[pid];\n  w.push_back(e);\n  if (w.size() * sizeof(uint64_t) >= 0x21) w.erase(w.begin(), w.end() - 4);  // [S] 0x3350\n  return e;\n}"
 },
 {
  "id": "C2b-CaptureEpochGuard-host-rewire",
  "old": "  d.captureEpoch = EpochIssueForPid(pid);  // [S] Commit（触发A 0x2f298/正常 0x2f694）",
  "new": "  CaptureEpochGuard f3EpochGuard{pid, 0};  // [b21-f3-C2] 官方 guard 形（[S] 触发A 0x2f298/正常 0x2f694 调用面）\n  d.captureEpoch = f3EpochGuard.Commit();"
 },
 {
  "id": "C3-ProbeAxWindowAttribute-def",
  "old": "// [T] LogEmptyCaptureDiagnostics@0x32910（832B）官方签名（el, int, uint,\n// CGWindowCandidate const*, char const*, uint, AXError, long, string*）——\n// 参4 候选指针（nullptr=无 CG 候选；id/onscreen 出自候选字段），参7 AXError\n//（children_error=-25212=kAXErrorCannotComplete 同码位）。\nstatic void LogEmptyCaptureDiagnostics(AXUIElementRef axapp, int pid, uint32_t requestedWindowId,",
  "new": "// [b21-f3-C3] 官方 __ZN12_GLOBAL__N_122ProbeAxWindowAttributeEPK13__AXUIElementPK10__CFString\n// @0x37de4（136B）宿主 λ 提取件：LogEmptyCaptureDiagnostics 内 probeWindow λ 体\n// 上移为匿名 ns 具名函数（[S] 官方 0x37df4-0x37e08 AXUIElementCopyAttributeValue+\n// 出参 null 预置、0x37e1c-0x37e2c CFGetTypeID==AXUIElementGetTypeID 类型门、\n// 0x37e40-0x37e44 _AXUIElementGetWindow 成功取 wid、0x37e50 CFRelease；\n// 0x37e54-0x37e5c 返回 x0={err|isAX<<32}+w1=wid——本仓 ProbeAxWindow 结构体\n// 承载同三值 {err, has, wid}；PK 形参=AXUIElementRef typedef 自带 const）。\nstruct ProbeAxWindow {\n  int32_t err;\n  bool has;\n  int32_t wid;\n};\n__attribute__((used))  // [b21-f3-C3] 防 -Os 内联消除（probeWindow 薄壳单点委托）\nstatic ProbeAxWindow ProbeAxWindowAttribute(AXUIElementRef el, CFStringRef attr) {\n  ProbeAxWindow r{(int32_t)kAXErrorFailure, false, 0};\n  AXUIElementRef w = nullptr;\n  AXError e = AXUIElementCopyAttributeValue(el, attr, (CFTypeRef *)&w);\n  r.err = (int32_t)e;\n  if (e == kAXErrorSuccess && w != nullptr && CFGetTypeID(w) == AXUIElementGetTypeID()) {\n    r.has = true;\n    uint32_t id2 = 0;\n    if (_AXUIElementGetWindow(w, &id2) == kAXErrorSuccess) r.wid = (int32_t)id2;\n  }\n  if (w != nullptr) CFRelease(w);\n  return r;\n}\n// [T] LogEmptyCaptureDiagnostics@0x32910（832B）官方签名（el, int, uint,\n// CGWindowCandidate const*, char const*, uint, AXError, long, string*）——\n// 参4 候选指针（nullptr=无 CG 候选；id/onscreen 出自候选字段），参7 AXError\n//（children_error=-25212=kAXErrorCannotComplete 同码位）。\nstatic void LogEmptyCaptureDiagnostics(AXUIElementRef axapp, int pid, uint32_t requestedWindowId,"
 },
 {
  "id": "C3b-ProbeAxWindowAttribute-lambda-delegate",
  "old": "  auto probeWindow = [](AXUIElementRef app, CFStringRef attr,\n                        int32_t *err, bool *has, int32_t *wid) {\n    AXUIElementRef w = nullptr;\n    AXError e = AXUIElementCopyAttributeValue(app, attr, (CFTypeRef *)&w);\n    *err = (int32_t)e;\n    *has = false;\n    *wid = 0;\n    if (e == kAXErrorSuccess && w != nullptr && CFGetTypeID(w) == AXUIElementGetTypeID()) {\n      *has = true;\n      uint32_t id2 = 0;\n      if (_AXUIElementGetWindow(w, &id2) == kAXErrorSuccess) *wid = (int32_t)id2;\n    }\n    if (w != nullptr) CFRelease(w);\n  };",
  "new": "  // [b21-f3-C3] λ 改薄壳（出参三指针旧调用面保持；体=提取件委托）\n  auto probeWindow = [](AXUIElementRef app, CFStringRef attr,\n                        int32_t *err, bool *has, int32_t *wid) {\n    ProbeAxWindow r = ProbeAxWindowAttribute(app, attr);\n    *err = r.err; *has = r.has; *wid = r.wid;\n  };"
 },
 {
  "id": "C4-CopyOptionalBoolAttr-def",
  "old": "static bool CopyBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {",
  "new": "// [b21-f3-C4] 官方 __ZN12_GLOBAL__N_120CopyOptionalBoolAttrEPK13__AXUIElementPK10__CFString\n// @0x3932c（164B）宿主内联提取件（collect 段 selected 槽 0x35ae0-0x35b4c 原内联体\n// 上移；[S] 官方 0x3932c 出参 null 预置→0x39340-0x3934c AXUIElementCopyAttributeValue\n// （attr 形参）→CFGetTypeID==CFBooleanGetTypeID 门→CFBooleanGetValue→CFRelease；\n// 仅成功读取且 CFBoolean 槽发键——非 CFBoolean 成功值=发 false 键（本仓旧内联\n// 同语义）；返回 {has,value} 二元（官方 w0 单寄存器承载同族值面））。\nstruct OptionalBool {\n  bool has;\n  bool value;\n};\n__attribute__((used))  // [b21-f3-C4] 防 -Os 内联消除（collect selected 槽单点消费）\nstatic OptionalBool CopyOptionalBoolAttr(AXUIElementRef el, CFStringRef attr) {\n  OptionalBool r{false, false};\n  CFTypeRef v = nullptr;\n  if (AxCopyAttr(el, attr, &v)) {\n    if (CFGetTypeID(v) == CFBooleanGetTypeID()) r.value = CFBooleanGetValue((CFBooleanRef)v);\n    CFRelease(v);\n    r.has = true;\n  }\n  return r;\n}\nstatic bool CopyBoolAttr(AXUIElementRef el, CFStringRef attr, bool dflt) {"
 },
 {
  "id": "C4b-CopyOptionalBoolAttr-host-rewire",
  "old": "  } else if (segSelectedOk) {\n    CFTypeRef sel = nullptr;\n    if (AxCopyAttr(el, kAXSelectedAttribute, &sel)) {\n      bool sv = false;\n      if (CFGetTypeID(sel) == CFBooleanGetTypeID()) sv = CFBooleanGetValue((CFBooleanRef)sel);\n      CFRelease(sel);\n      d.selected = sv;\n    }\n  }",
  "new": "  } else if (segSelectedOk) {\n    // [b21-f3-C4] 提取件承载（成功读取即发键、CFBoolean 取值、失败省键——旧内联零差）\n    OptionalBool sel = CopyOptionalBoolAttr(el, kAXSelectedAttribute);\n    if (sel.has) d.selected = sel.value;\n  }"
 },
 {
  "id": "C5-FindBestCGWindowForPid-retire-old-site",
  "old": "static bool CgBestLayer0WindowForPid(int32_t pid, int32_t *outId, double b[4], bool *outOnscreen) {\n  if (outId != nullptr) *outId = 0;\n  if (outOnscreen != nullptr) *outOnscreen = false;\n  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);\n  if (list == nullptr) return false;\n  double bestScore = -1.0;  // [S] d12 初值 -1.0（0x3180c）\n  bool found = false;\n  CFIndex ln = CFArrayGetCount(list);\n  for (CFIndex i = 0; i < ln; i++) {\n    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);\n    int ownerPid = 0, wid = 0, layer = 0;\n    CFNumberRef q;\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &ownerPid);\n    if (ownerPid != pid) continue;\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &layer);\n    if (layer != 0) continue;  // [S] 0x3192c：layer 非 0 即弃\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &wid);\n    if (wid < 1) continue;  // [S] 0x31970：windowId >= 1\n    CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);\n    double v[4] = {0, 0, 0, 0};\n    if (bd != nullptr) {\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"X\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Y\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Width\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Height\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);\n    }\n    if (v[2] < 2.0 || v[3] < 2.0) continue;  // [S] 0x319dc/0x319e4 fcmp #2.0\n    double area = v[2] * v[3];\n    if (area < 4.0) continue;  // [S] 0x319f0 fcmp #4.0\n    bool onscr = false;\n    CFTypeRef onscrRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);\n    if (onscrRef != nullptr && CFGetTypeID(onscrRef) == CFBooleanGetTypeID())\n      onscr = CFBooleanGetValue((CFBooleanRef)onscrRef);\n    double score = area + (onscr ? 1e12 : 0.0);  // [S] 0x31a44 fcsel + 0x31a50 fadd\n    if (found && score <= bestScore) continue;  // [S] 0x31a54 并列保首个（严格大于才替换）\n    bestScore = score;\n    found = true;\n    if (outId != nullptr) *outId = wid;\n    if (b != nullptr) memcpy(b, v, sizeof(double) * 4);\n    if (outOnscreen != nullptr) *outOnscreen = onscr;\n  }\n  CFRelease(list);\n  return found;\n}\n",
  "new": "// [b21-f3-C5] 官方 __ZN12_GLOBAL__N_122FindBestCGWindowForPidEiRNS_17CGWindowCandidateE\n// @0x3174c：CgBestLayer0WindowForPid(pid,&id,bounds[4],&onscreen) 四出参形退役——\n// 定义迁至 CGWindowCandidate 结构体后（形参类型完整位；调用点 0x3369 直改）。\n"
 },
 {
  "id": "C5b-FindBestCGWindowForPid-def-after-struct",
  "old": "struct CGWindowCandidate {\n  uint32_t id;\n  CGRect bounds;\n  std::string name;\n  bool onscreen;\n};",
  "new": "struct CGWindowCandidate {\n  uint32_t id;\n  CGRect bounds;\n  std::string name;\n  bool onscreen;\n};\n// [b21-f3-C5] 官方 __ZN12_GLOBAL__N_122FindBestCGWindowForPidEiRNS_17CGWindowCandidateE\n// @0x3174c（1116B）签名改形：旧四出参形并入 CGWindowCandidate&（+0x00 id/\n// +0x08 bounds/+0x40 onscreen；name 槽官方另有 kCGWindowName 读取面，本仓旧形\n// 未读——值面零改动纪律维持不读，行为面终裁留桶）。体=旧体逐行零改动。\n__attribute__((used))  // [b21-f3-C5] 防 -Os 内联消除（capture 级联单点消费）\nstatic bool FindBestCGWindowForPid(int32_t pid, CGWindowCandidate &cand) {\n  cand.id = 0;\n  cand.onscreen = false;\n  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);\n  if (list == nullptr) return false;\n  double bestScore = -1.0;  // [S] d12 初值 -1.0（0x3180c）\n  bool found = false;\n  CFIndex ln = CFArrayGetCount(list);\n  for (CFIndex i = 0; i < ln; i++) {\n    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);\n    int ownerPid = 0, wid = 0, layer = 0;\n    CFNumberRef q;\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &ownerPid);\n    if (ownerPid != pid) continue;\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &layer);\n    if (layer != 0) continue;  // [S] 0x3192c：layer 非 0 即弃\n    if ((q = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr) CFNumberGetValue(q, kCFNumberIntType, &wid);\n    if (wid < 1) continue;  // [S] 0x31970：windowId >= 1\n    CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);\n    double v[4] = {0, 0, 0, 0};\n    if (bd != nullptr) {\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"X\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[0]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Y\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[1]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Width\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[2]);\n      if ((q = (CFNumberRef)CFDictionaryGetValue(bd, CFSTR(\"Height\"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &v[3]);\n    }\n    if (v[2] < 2.0 || v[3] < 2.0) continue;  // [S] 0x319dc/0x319e4 fcmp #2.0\n    double area = v[2] * v[3];\n    if (area < 4.0) continue;  // [S] 0x319f0 fcmp #4.0\n    bool onscr = false;\n    CFTypeRef onscrRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);\n    if (onscrRef != nullptr && CFGetTypeID(onscrRef) == CFBooleanGetTypeID())\n      onscr = CFBooleanGetValue((CFBooleanRef)onscrRef);\n    double score = area + (onscr ? 1e12 : 0.0);  // [S] 0x31a44 fcsel + 0x31a50 fadd\n    if (found && score <= bestScore) continue;  // [S] 0x31a54 并列保首个（严格大于才替换）\n    bestScore = score;\n    found = true;\n    cand.id = (uint32_t)wid;  // [b21-f3-C5] 出参并入候选槽（+0x00 id）\n    memcpy(&cand.bounds, v, sizeof(double) * 4);  // +0x08 bounds\n    cand.onscreen = onscr;  // +0x40 onscreen\n  }\n  CFRelease(list);\n  return found;\n}\n"
 },
 {
  "id": "C5c-FindBestCGWindowForPid-callsite",
  "old": "  double cgB[4] = {0, 0, 0, 0};\n  bool cgOn = false;\n  DroraDiagSetOp(5);  // [S] cg_window_scan（官方 0x2e984）\n  const bool cgHas = CgBestLayer0WindowForPid(pid, &cgWindowId, cgB, &cgOn);\n  // [T] 官方 FindBestCGWindowForPid→LogEmpty 连带形：候选经 optional\n  // <CGWindowCandidate> 承载（optional<CGWindowCandidate>::operator= lvalue 赋值\n  // =std-type-missing 清单项的自然发射位）；级联3 无候选保持 nullopt（nullptr）。\n  std::optional<CGWindowCandidate> cgCandidate;\n  if (cgHas) {\n    CGWindowCandidate cand{};\n    cand.id = (uint32_t)cgWindowId;\n    memcpy(&cand.bounds, cgB, sizeof(double) * 4);\n    cand.onscreen = cgOn;\n    cgCandidate = cand;\n  }",
  "new": "  double cgB[4] = {0, 0, 0, 0};\n  bool cgOn = false;\n  DroraDiagSetOp(5);  // [S] cg_window_scan（官方 0x2e984）\n  // [b21-f3-C5] 调用点重排：官方 FindBestCGWindowForPid(pid, cand&) 直填候选——\n  // cgB/cgOn/cgWindowId 三局部变量自候选回填（下游消费面零改动）。\n  CGWindowCandidate cgCand{};\n  const bool cgHas = FindBestCGWindowForPid(pid, cgCand);\n  cgWindowId = (int32_t)cgCand.id;\n  memcpy(cgB, &cgCand.bounds, sizeof(double) * 4);\n  cgOn = cgCand.onscreen;\n  // [T] 官方 FindBestCGWindowForPid→LogEmpty 连带形：候选经 optional\n  // <CGWindowCandidate> 承载（optional<CGWindowCandidate>::operator= lvalue 赋值\n  // =std-type-missing 清单项的自然发射位）；级联3 无候选保持 nullopt（nullptr）。\n  std::optional<CGWindowCandidate> cgCandidate;\n  if (cgHas) {\n    cgCandidate = cgCand;\n  }"
 },
 {
  "id": "C6-CopyCGWindowsForPid-sig",
  "old": "static void AxCopyCGWindowsForPid(int32_t pid, std::vector<CGWindowCandidate> *out) {\n  CFArrayRef list = CGWindowListCopyWindowInfo(0, kCGNullWindowID);  // [S] 0x2c604\n  if (list == nullptr) return;\n  const CFIndex count = CFArrayGetCount(list);\n  for (CFIndex i = 0; i < count; i++) {",
  "new": "static std::vector<CGWindowCandidate> CopyCGWindowsForPid(int32_t pid) {\n  // [b21-f3-C6] 官方 __ZN12_GLOBAL__N_119CopyCGWindowsForPidEi@0x2c5cc（1748B）\n  // 返回形提取：vector<CGWindowCandidate> sret（[S] 0x2c5fc-0x2c600 向量头三槽\n  // 预零+0x2cb70 __throw_length_error 族 push_back 链）；过滤+解析全量上移。\n  std::vector<CGWindowCandidate> out;\n  CFArrayRef list = CGWindowListCopyWindowInfo(0, kCGNullWindowID);  // [S] 0x2c604\n  if (list == nullptr) return out;\n  const CFIndex count = CFArrayGetCount(list);\n  for (CFIndex i = 0; i < count; i++) {"
 },
 {
  "id": "C6b-CopyCGWindowsForPid-tail",
  "old": "    v = CFDictionaryGetValue(dict, kCGWindowIsOnscreen);\n    if (v != nullptr && CFGetTypeID(v) == CFBooleanGetTypeID())\n      cand.onscreen = CFBooleanGetValue((CFBooleanRef)v);  // [S] 0x2c92c\n    out->push_back(std::move(cand));\n  }\n  CFRelease(list);\n}",
  "new": "    v = CFDictionaryGetValue(dict, kCGWindowIsOnscreen);\n    if (v != nullptr && CFGetTypeID(v) == CFBooleanGetTypeID())\n      cand.onscreen = CFBooleanGetValue((CFBooleanRef)v);  // [S] 0x2c92c\n    out.push_back(std::move(cand));  // [b21-f3-C6] sret 向量直推（值序零改动）\n  }\n  CFRelease(list);\n  return out;\n}\n__attribute__((used))  // [b21-f3-C6] 旧出参形消费面保留（listWindows 直改官方形；used 防内联消除薄壳）\nstatic void AxCopyCGWindowsForPid(int32_t pid, std::vector<CGWindowCandidate> *out) {\n  *out = CopyCGWindowsForPid(pid);\n}"
 },
 {
  "id": "C6c-CopyCGWindowsForPid-listWindows-callsite",
  "old": "  std::vector<CGWindowCandidate> cands;\n  AxCopyCGWindowsForPid(pid, &cands);",
  "new": "  std::vector<CGWindowCandidate> cands = CopyCGWindowsForPid(pid);  // [b21-f3-C6] 官方形直调（0x9ef0）"
 },
 {
  "id": "B3-StableSessionIndex-sig",
  "old": "static int32_t StableSessionIndex(const std::string &id) {\n  // 规则层 [E]（2026-11-20 r8/r9 扩充：52 键官方实测全对，含大写单字母与 -_. 尾段族）\n  if (id.empty() || id == \"default\") return 0;",
  "new": "int32_t StableSessionIndex(const char *idCStr, int modulus) {\n  // [b21-f3-B3] 官方 __ZN12ghost_motion18StableSessionIndexEPKci@0x71914（388B）\n  // 签名改形（本批前置门反汇编定谳 [S]：int 参=模数——0x71934 cmp w1,#1 b.lt→\n  // 返 0（m<1 卫门）；0x71a1c/0x71a3c-0x71a44 udiv/msub 链 %m 三处；官方调用面\n  // SessionFillForId 0x71ad0 mov w1,#0xb 传 11）。去 static=官方 T 外部链接。\n  // 体=旧形逐点零差（形参名不改 mangling：局部 id 串承载旧体全部表达式，\n  // %11 字面=本仓调用面常量 11——官方 11 色表同源 [S] 0x718e8 mov w10,#0xb）。\n  if (idCStr == nullptr || modulus < 1) return 0;  // [S] 0x71930 cbz x19 / 0x71934 m<1\n  const std::string id(idCStr);\n  if (id.empty() || id == \"default\") return 0;  // default 早退门=[E] 实测面保留（官方 fnv%m 路径值差=行为面终裁留桶）"
 },
 {
  "id": "B3c-StableSessionIndex-callsite",
  "old": "  const int (&p)[3] = kSessionPaletteRgb[StableSessionIndex(id)];",
  "new": "  const int (&p)[3] = kSessionPaletteRgb[StableSessionIndex(id.c_str(), 11)];  // [b21-f3-B3] 官方形（c_str+模数 11——0x71acc mov w20,#0xb 同值）"
 },
 {
  "id": "B4-SessionStrokeForFill-insert-ghost_motion",
  "old": "const char *SessionFillForId(const char *id) {  // C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T（形参形态对齐）",
  "new": "// [b21-f3-B4] 官方 __ZN12ghost_motion20SessionStrokeForFillENS_5Rgba8E@0x71b30\n// （860B）：GhostSessionStrokeForFill(int,int,int,double*) 匿名 ns 四参形迁驻\n// ghost_motion 具名 ns+签名改形（Rgba8 值参——官方 0x71b30-0x71b5c ubfx 三通道\n// 解包/255 同源）。返回载体 StrokeRgb=连续 double 三元（返回型不参与 mangling；\n// 官方 0x71ca4 尾 fcvtas 整化 Rgba8 返值面=行为面终裁留桶项，本仓连续值面维持\n// ——[E] dlsym 直调官方 11 色真值表 11/11 零差为本仓体等价证据）。体内数学\n// 逐行零改动。\nstruct StrokeRgb {\n  double c[3];\n};\nStrokeRgb SessionStrokeForFill(Rgba8 fill) {\n  const int r = fill.r, g = fill.g, b = fill.b;\n  double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;\n  double mx = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);\n  double mn = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);\n  double l = (mx + mn) * 0.5;\n  double d = mx - mn;\n  if (d == 0) { StrokeRgb gray; gray.c[0] = rr; gray.c[1] = gg; gray.c[2] = bb; return gray; }  // 灰度直通\n  double s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);\n  double hp;\n  if (mx == rr) hp = std::fmod((gg - bb) / d + 6.0, 6.0);\n  else if (mx == gg) hp = (bb - rr) / d + 2.0;\n  else hp = (rr - gg) / d + 4.0;\n  double L = 0.55 * l;\n  double c = (1 - std::fabs(2 * L - 1)) * s;\n  double x = c * (1 - std::fabs(std::fmod(hp, 2.0) - 1));\n  double r1, g1, b1;\n  if (hp < 1) { r1 = c; g1 = x; b1 = 0; }\n  else if (hp < 2) { r1 = x; g1 = c; b1 = 0; }\n  else if (hp < 3) { r1 = 0; g1 = c; b1 = x; }\n  else if (hp < 4) { r1 = 0; g1 = x; b1 = c; }\n  else if (hp < 5) { r1 = x; g1 = 0; b1 = c; }\n  else { r1 = c; g1 = 0; b1 = x; }\n  double m = L - c * 0.5;\n  StrokeRgb out;\n  out.c[0] = r1 + m; out.c[1] = g1 + m; out.c[2] = b1 + m;\n  return out;\n}\nconst char *SessionFillForId(const char *id) {  // C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T（形参形态对齐）"
 },
 {
  "id": "B4b-SessionStrokeForFill-old-def-retire",
  "old": "// [S] ghost_motion::SessionStrokeForFill 0x71b30 逐指令：RGB→HSL（max/min、\n// L=(max+min)/2、S=Δ/(2-max-min) 或 Δ/(max+min) 按 L>0.5、H 四分支 ×60）→\n// (H, S, 0.55×L) → HSL→RGB（q/p 色彩剪裁）。[E] dlsym 直调官方 11 色\n// 真值表 11/11 零差（#FFE485→(213,166,0) … #BCACDD→(92,63,153)，\n// /tmp 取证 2026-11-21；round=fcvtas 半远离零）。\nstatic void GhostSessionStrokeForFill(int r, int g, int b, double out[3]) {\n  double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;\n  double mx = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);\n  double mn = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);\n  double l = (mx + mn) * 0.5;\n  double d = mx - mn;\n  if (d == 0) { out[0] = rr; out[1] = gg; out[2] = bb; return; }  // 灰度直通\n  double s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);\n  double hp;\n  if (mx == rr) hp = std::fmod((gg - bb) / d + 6.0, 6.0);\n  else if (mx == gg) hp = (bb - rr) / d + 2.0;\n  else hp = (rr - gg) / d + 4.0;\n  double L = 0.55 * l;\n  double c = (1 - std::fabs(2 * L - 1)) * s;\n  double x = c * (1 - std::fabs(std::fmod(hp, 2.0) - 1));\n  double r1, g1, b1;\n  if (hp < 1) { r1 = c; g1 = x; b1 = 0; }\n  else if (hp < 2) { r1 = x; g1 = c; b1 = 0; }\n  else if (hp < 3) { r1 = 0; g1 = c; b1 = x; }\n  else if (hp < 4) { r1 = 0; g1 = x; b1 = c; }\n  else if (hp < 5) { r1 = x; g1 = 0; b1 = c; }\n  else { r1 = c; g1 = 0; b1 = x; }\n  double m = L - c * 0.5;\n  out[0] = r1 + m; out[1] = g1 + m; out[2] = b1 + m;\n}",
  "new": "// [S] ghost_motion::SessionStrokeForFill 0x71b30 逐指令：RGB→HSL（max/min、\n// L=(max+min)/2、S=Δ/(2-max-min) 或 Δ/(max+min) 按 L>0.5、H 四分支 ×60）→\n// (H, S, 0.55×L) → HSL→RGB（q/p 色彩剪裁）。[E] dlsym 直调官方 11 色\n// 真值表 11/11 零差（#FFE485→(213,166,0) … #BCACDD→(92,63,153)，\n// /tmp 取证 2026-11-21；round=fcvtas 半远离零）。\n// [b21-f3-B4] 旧匿名 ns 四参定义退役——体上移 namespace ghost_motion\n// SessionStrokeForFill(Rgba8)（值面逐行零改动；下方两消费点经 using 直呼）。"
 },
 {
  "id": "B4c-SessionStrokeForFill-using",
  "old": "using ghost_motion::SessionFillRgbForId;\nusing ghost_motion::StableSessionIndex;",
  "new": "using ghost_motion::SessionFillRgbForId;\nusing ghost_motion::StableSessionIndex;\nusing ghost_motion::Rgba8;            // [b21-f3-B4] 值参装配面\nusing ghost_motion::StrokeRgb;        // [b21-f3-B4] 返回载体面\nusing ghost_motion::SessionStrokeForFill;  // [b21-f3-B4] 迁驻后旧调用面直呼（名不变）"
 },
 {
  "id": "B4d-SessionStrokeForFill-callsite-GroupStrokeColor",
  "old": "  if (g.multi) {\n    int rgb[3];\n    SessionFillRgbForId(g.sessionKey, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）\n    double s[3];\n    GhostSessionStrokeForFill(rgb[0], rgb[1], rgb[2], s);\n    return [NSColor colorWithRed:s[0] green:s[1] blue:s[2] alpha:alpha];\n  }",
  "new": "  if (g.multi) {\n    int rgb[3];\n    SessionFillRgbForId(g.sessionKey, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）\n    // [b21-f3-B4] 官方形直调（Rgba8 值参装配）\n    StrokeRgb s = SessionStrokeForFill(Rgba8{(uint8_t)rgb[0], (uint8_t)rgb[1], (uint8_t)rgb[2]});\n    return [NSColor colorWithRed:s.c[0] green:s.c[1] blue:s.c[2] alpha:alpha];\n  }"
 },
 {
  "id": "B4e-SessionStrokeForFill-callsite-badge",
  "old": "    double fill[3], stroke[3];\n    GhostFillRgbForKey(true, key, fill);\n    unsigned v = 0;\n    const char *hex = SessionFillForId(key.c_str());\n    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, \"%x\", &v);\n    GhostSessionStrokeForFill((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, stroke);\n    [g.badgeLayer setBackgroundColor:[NSColor colorWithRed:fill[0] green:fill[1]\n                                                    blue:fill[2] alpha:0.92].CGColor];\n    [g.badgeLayer setBorderColor:[NSColor colorWithRed:stroke[0] green:stroke[1]\n                                                 blue:stroke[2] alpha:0.9].CGColor];",
  "new": "    double fill[3];\n    GhostFillRgbForKey(true, key, fill);\n    unsigned v = 0;\n    const char *hex = SessionFillForId(key.c_str());\n    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, \"%x\", &v);\n    // [b21-f3-B4] 官方形直调（hex 三通道 Rgba8 装配；stroke 数组消费面随改）\n    StrokeRgb stroke = SessionStrokeForFill(Rgba8{(uint8_t)((v >> 16) & 0xff),\n                                                  (uint8_t)((v >> 8) & 0xff),\n                                                  (uint8_t)(v & 0xff)});\n    [g.badgeLayer setBackgroundColor:[NSColor colorWithRed:fill[0] green:fill[1]\n                                                    blue:fill[2] alpha:0.92].CGColor];\n    [g.badgeLayer setBorderColor:[NSColor colorWithRed:stroke.c[0] green:stroke.c[1]\n                                                 blue:stroke.c[2] alpha:0.9].CGColor];"
 },
 {
  "id": "C7-BuildMotionBezier-extract",
  "old": "void CursorMotion::MoveTo(double x, double y, double h, const MotionParams &p) {\n    // [S] 0x7135c：从当前 pos 建贝塞尔（BuildMotionBezier 内联）：\n    //  dist=max(1,|Δ|)；n=单位法向；m=dist×curveAmount；t=(bias+1)/2；\n    //  P1=pos+Δ×handleA+n×(1-0.5t)m；P2=to-Δ×handleB+n×(0.5+0.5t)m；\n    //  弧长=Make 折线；moving=1（保持已置位）；progress=0；\n    //  timeScale=maxGlide>0 ? max(natural/maxGlide,1) : 1（fmaxnm）；\n    //  settling=0；baseHeading=h。\n    // [E] move(1000,800) 与微距 move(618,514) 全曲线逐 tick 复现（1e-6/1e-13）。\n    double dx = x - pos.x, dy = y - pos.y;\n    double dist = std::sqrt(dx * dx + dy * dy);\n    if (dist < 1.0) dist = 1.0;\n    double nx = -dy / dist, ny = dx / dist;\n    double m = dist * p.curveAmount;\n    double t = (p.curveBias + 1.0) * 0.5;\n    double amp1 = (1.0 - 0.5 * t) * m;\n    double amp2 = m * (1.0 - (1.0 - t) * 0.5);\n    Vec2 p1, p2, p3;\n    p1.x = pos.x + dx * p.handleA + nx * amp1;\n    p1.y = pos.y + dy * p.handleA + ny * amp1;\n    p2.x = x - dx * p.handleB + nx * amp2;\n    p2.y = y - dy * p.handleB + ny * amp2;\n    p3.x = x; p3.y = y;\n    path = CubicBezier::Make(pos, p1, p2, p3);\n    moving = true;",
  "new": "// [b21-f3-C7] 官方 __ZN12ghost_motion17BuildMotionBezierENS_4Vec2ES0_dddd\n// @0x71070（508B）MoveTo 内联体提取件（官方 T 外部链接——去 static；控制点\n// 数学 [S] 0x71078-0x710ec 逐指令同构：d4=handleA/d5=handleB/d6=curveAmount/\n// d7=curveBias（0x710a4 m=dist×d6、0x710a8-0x710b0 t=(d7+1)×0.5）；Make 弧长\n// 折线随体（官方内联，本仓调 Make 等价））。\nCubicBezier BuildMotionBezier(Vec2 from, Vec2 to, double handleA, double handleB,\n                              double curveAmount, double curveBias) {\n  double dx = to.x - from.x, dy = to.y - from.y;\n  double dist = std::sqrt(dx * dx + dy * dy);\n  if (dist < 1.0) dist = 1.0;\n  double nx = -dy / dist, ny = dx / dist;\n  double m = dist * curveAmount;\n  double t = (curveBias + 1.0) * 0.5;\n  double amp1 = (1.0 - 0.5 * t) * m;\n  double amp2 = m * (1.0 - (1.0 - t) * 0.5);\n  Vec2 p1, p2, p3;\n  p1.x = from.x + dx * handleA + nx * amp1;\n  p1.y = from.y + dy * handleA + ny * amp1;\n  p2.x = to.x - dx * handleB + nx * amp2;\n  p2.y = to.y - dy * handleB + ny * amp2;\n  p3.x = to.x; p3.y = to.y;\n  return CubicBezier::Make(from, p1, p2, p3);\n}\nvoid CursorMotion::MoveTo(double x, double y, double h, const MotionParams &p) {\n    // [S] 0x7135c：从当前 pos 建贝塞尔（BuildMotionBezier 内联）：\n    //  dist=max(1,|Δ|)；n=单位法向；m=dist×curveAmount；t=(bias+1)/2；\n    //  P1=pos+Δ×handleA+n×(1-0.5t)m；P2=to-Δ×handleB+n×(0.5+0.5t)m；\n    //  弧长=Make 折线；moving=1（保持已置位）；progress=0；\n    //  timeScale=maxGlide>0 ? max(natural/maxGlide,1) : 1（fmaxnm）；\n    //  settling=0；baseHeading=h。\n    // [E] move(1000,800) 与微距 move(618,514) 全曲线逐 tick 复现（1e-6/1e-13）。\n    // [b21-f3-C7] 内联体上移 BuildMotionBezier（提取后调用面；fp 表达式序逐行零改动）\n    path = BuildMotionBezier(pos, Vec2{x, y}, p.handleA, p.handleB, p.curveAmount, p.curveBias);\n    moving = true;"
 },
 {
  "id": "C8-ghost_geometry-ns",
  "old": "}  // namespace ghost_motion —— C1SYM12 批 ——",
  "new": "}  // namespace ghost_motion —— C1SYM12 批 ——\n// [b21-f3-C8] 官方 __ZN14ghost_geometry12SeedPositionEddPKNS_12DisplayFrameEPdS3_\n// @0x724e8（232B）类型域：ghost_geometry 具名命名空间+DisplayFrame\n// （[S] 0x72504-0x72520 帧布局 +0x00 x/+0x08 y/+0x10 w/+0x18 h——GhostFrame\n// 同构四 double，下方别名直承旧名）。SeedPosition 体=本仓 1687/1814 两宿主\n// 内联种子数学上移（[S] 0x724f0-0x724f8 ±140.0 常量 0xc061/0x4061800000000000\n// 与本仓同值；官方另有 |Δ|<8 双轴复检→+140 反向再钳分支（0x7254c-0x72564/\n// 0x725a0-0x725cc）与 w/h>4 门（0x7250c-0x7251c）+无帧 max(·,2) 下限\n// （0x72574-0x72590）——本仓简化形为已登记行为面差，值面维持）。返回=void\n// （[S] 0x72568-0x72570 出参双写后直返，无寄存器返值）。\nnamespace ghost_geometry {\nstruct DisplayFrame {\n  double x, y, w, h;\n};\nvoid SeedPosition(double x, double y, const DisplayFrame *frame, double *outX, double *outY) {\n  double sx = x - 140.0, sy = y - 140.0;\n  if (frame != nullptr) {\n    if (sx < frame->x + 2) sx = frame->x + 2;\n    if (sy < frame->y + 2) sy = frame->y + 2;\n    if (sx > frame->x + frame->w - 2) sx = frame->x + frame->w - 2;\n    if (sy > frame->y + frame->h - 2) sy = frame->y + frame->h - 2;\n  }\n  *outX = sx;\n  *outY = sy;\n}\n}  // namespace ghost_geometry（b21-f3-C8）"
 },
 {
  "id": "C8b-GhostFrame-alias",
  "old": "struct GhostFrame { double x, y, w, h; };",
  "new": "using GhostFrame = ghost_geometry::DisplayFrame;  // [b21-f3-C8] 官方类型名对齐（布局同构四 double；旧名别名承载旧消费面）"
 },
 {
  "id": "C8c-SeedPosition-host-BeginTrackedFeedback",
  "old": "  if (!g.motion.hasPos) {\n    double sx = x - 140.0, sy = y - 140.0;\n    const GhostFrame *f =\n        (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n            ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    if (f != nullptr) {\n      if (sx < f->x + 2) sx = f->x + 2;\n      if (sy < f->y + 2) sy = f->y + 2;\n      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;\n      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;\n    }\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(x, y, -2.356194490192345, kGmMotionParams);\n  g.lastPoint = CGPointMake(x, y);",
  "new": "  if (!g.motion.hasPos) {\n    // [b21-f3-C8] 提取件承载（四向钳制内联体上移；帧选取面零改动）\n    double sx = 0, sy = 0;\n    const GhostFrame *f =\n        (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n            ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    ghost_geometry::SeedPosition(x, y, f, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(x, y, -2.356194490192345, kGmMotionParams);\n  g.lastPoint = CGPointMake(x, y);"
 },
 {
  "id": "C8d-SeedPosition-host-GhostMotionBeginGlide",
  "old": "  if (!g.motion.hasPos) {\n    double sx = tx - 140.0, sy = ty - 140.0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    if (f != nullptr) {\n      if (sx < f->x + 2) sx = f->x + 2;\n      if (sy < f->y + 2) sy = f->y + 2;\n      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;\n      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;\n    }\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }",
  "new": "  if (!g.motion.hasPos) {\n    // [b21-f3-C8] 提取件承载（同 BeginTrackedFeedback 位；四向钳制内联体上移）\n    double sx = 0, sy = 0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    ghost_geometry::SeedPosition(tx, ty, f, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }"
 },
 {
  "id": "C9-CurrentDisplayFrames-extract",
  "old": "static void GhostCollectFrames() {\n  // [E] 官方 init 后 windowFrames=[[0,0,1512,982]]（本机主屏）=CGDisplayBounds 原值；\n  // AppKit overlay 取位数据无 TCC 门（与 displays() 的截屏 preflight 门不同源）。\n  g_ghostFrames.clear();\n  uint32_t ids[16] = {0};\n  uint32_t count = 0;\n  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return;\n  for (uint32_t i = 0; i < count; i++) {  // CGGetActiveDisplayList 首位=主屏\n    CGRect rb = CGDisplayBounds(ids[i]);\n    GhostFrame f = {rb.origin.x, rb.origin.y, rb.size.width, rb.size.height};\n    g_ghostFrames.push_back(f);\n  }\n}",
  "new": "// [b21-f3-C9] 官方 __ZN12_GLOBAL__N_120CurrentDisplayFramesEv@0x6e9a0（328B）\n// GhostCollectFrames 帧收集体提取件（[S] 0x6e9c0-0x6e9c4 全局缓存读+CG 族\n// 同构；返回 vector<DisplayFrame>，错误路径空向量=旧 early-return 同值面）。\n__attribute__((used))  // [b21-f3-C9] 防 -Os 内联消除（GhostCollectFrames 单点消费）\nstatic std::vector<GhostFrame> CurrentDisplayFrames() {\n  std::vector<GhostFrame> frames;\n  uint32_t ids[16] = {0};\n  uint32_t count = 0;\n  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return frames;\n  for (uint32_t i = 0; i < count; i++) {  // CGGetActiveDisplayList 首位=主屏\n    CGRect rb = CGDisplayBounds(ids[i]);\n    GhostFrame f = {rb.origin.x, rb.origin.y, rb.size.width, rb.size.height};\n    frames.push_back(f);\n  }\n  return frames;\n}\nstatic void GhostCollectFrames() {\n  // [E] 官方 init 后 windowFrames=[[0,0,1512,982]]（本机主屏）=CGDisplayBounds 原值；\n  // AppKit overlay 取位数据无 TCC 门（与 displays() 的截屏 preflight 门不同源）。\n  // [b21-f3-C9] 收集体上移 CurrentDisplayFrames（赋值面=clear+push 序零差）\n  g_ghostFrames = CurrentDisplayFrames();\n}"
 },
 {
  "id": "C10-VisibilityTimer-emit",
  "old": "static void ScheduleVisibilityProbe() {  // xuming-batch13：官方形态",
  "new": "// [b21-f3-C10] 官方 __ZN12_GLOBAL__N_115VisibilityTimerEP10uv_timer_s\n// @0x6f96c（4B）=单指令尾跳 ScheduleVisibilityProbe（0x6f96c b 0x6ef34 [S]）。\n// 本仓调度面=dispatch_async 直连（ScheduleVisibilityProbe 体内），无 uv_timer\n// 回调接线位——本函数=官方 uv 回调面形态发射件（used 防消除；哑参 timer 与\n// 官方同忽略）。零行为面（无调用方）。\n__attribute__((used))\nstatic void VisibilityTimer(uv_timer_s *) { ScheduleVisibilityProbe(); }\nstatic void ScheduleVisibilityProbe() {  // xuming-batch13：官方形态"
 },
 {
  "id": "C11-GlobalDipToWindowContent-def",
  "old": "static CGRect PrimaryScreenFrame() {  // xuming-batch13：官方 PrimaryScreenFrame()@0x6eb00 返 CGRect（消费点取 .size.height，值面不变；无屏 CGRectNull.height=0 同旧 0）",
  "new": "// [b21-f3-C11] 官方 __ZN12_GLOBAL__N_124GlobalDipToWindowContentERKNS_17GhostScreenWindowEdd\n// @0x6265c（88B）focusRect 宿主内联体提取件（[S] 0x6267c-0x62680 首行即\n// PrimaryScreenFrame() 取高——AppKit 翻转 y；窗本地 x=global-wf.origin.x、\n// y=primaryH-global-wf.origin.y）。±(w/2,-h/2) 中心偏移留宿主（官方同位消费）。\nstatic CGRect PrimaryScreenFrame();  // [b21-f3-C11] 前向声明（定义紧随其后；E 段定义位在前）\n__attribute__((used))  // [b21-f3-C11] 防 -Os 内联消除（focusRect 单点消费）\nstatic CGPoint GlobalDipToWindowContent(const GhostScreenWindow &sw, double gx, double gy) {\n  const double primaryH = PrimaryScreenFrame().size.height;\n  NSRect wf = [sw.win frame];\n  return CGPointMake(gx - wf.origin.x, primaryH - gy - wf.origin.y);\n}\nstatic CGRect PrimaryScreenFrame() {  // xuming-batch13：官方 PrimaryScreenFrame()@0x6eb00 返 CGRect（消费点取 .size.height，值面不变；无屏 CGRectNull.height=0 同旧 0）"
 },
 {
  "id": "C11b-GlobalDipToWindowContent-host",
  "old": "          double primaryH = PrimaryScreenFrame().size.height;\n          NSRect wf = [sw.win frame];\n          [shape setPosition:CGPointMake(fx - wf.origin.x + hw,\n                                         primaryH - fy - wf.origin.y - hh)];",
  "new": "          // [b21-f3-C11] 提取件承载（+hw/-hh 中心偏移留宿主；值面零差：\n          // primaryH/wf 两读取上移函数内，纯读无时序面）\n          CGPoint dip = GlobalDipToWindowContent(sw, fx, fy);\n          [shape setPosition:CGPointMake(dip.x + hw, dip.y - hh)];"
 },
 {
  "id": "C12-OptionalSessionArg-def",
  "old": "  Napi::Env env = info.Env();\n  if (info.Length() < 3) return Napi::Boolean::New(env, false);\n  if (!IsArgString(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2))\n    return Napi::Boolean::New(env, false);\n  const int32_t width = info[1].As<Napi::Number>().Int32Value();\n  const int32_t height = info[2].As<Napi::Number>().Int32Value();\n  if (width < 4 || width > 4096 || height < 4 || height > 4096)\n    return Napi::Boolean::New(env, false);\n  const std::string outPath = info[0].As<Napi::String>().Utf8Value();\n  std::string session;  // OptionalSessionArg(info,3) 等价\n  if (info.Length() > 3 && info[3].IsString())\n    session = info[3].As<Napi::String>().Utf8Value();\n  if (!g_ghostMultiCursor || session.empty() || session == \"default\")\n    session = \"default\";",
  "new": "  Napi::Env env = info.Env();\n  if (info.Length() < 3) return Napi::Boolean::New(env, false);\n  if (!IsArgString(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2))\n    return Napi::Boolean::New(env, false);\n  const int32_t width = info[1].As<Napi::Number>().Int32Value();\n  const int32_t height = info[2].As<Napi::Number>().Int32Value();\n  if (width < 4 || width > 4096 || height < 4 || height > 4096)\n    return Napi::Boolean::New(env, false);\n  const std::string outPath = info[0].As<Napi::String>().Utf8Value();\n  const std::string session = OptionalSessionArg(info, 3);  // [b21-f3-C12] 提取件承载（0x679f8 官方调用面）"
 },
 {
  "id": "B5-BeginDirectFeedback-restructure",
  "old": "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {\n  // [S] BeginDirectFeedback（0x63674）/BeginTrackedFeedback（0x6071c）共同管线：\n  // !hasPos → SeedPosition+SnapTo(seed, -3π/4)；随后 MoveTo(target, -3π/4)；\n  // StartAppKitPumpTimer。首放 seed=target-(140,140)+frame±2 钳制（[E] 批次3 四证）；\n  // -3π/4 = 官方 imm 0xC002D97C7F3321D2（仅入 baseHeading 渲染朝向，不影响位置数学）。\n  if (!g.motion.hasPos) {\n    // [b21-f3-C8] 提取件承载（同 BeginTrackedFeedback 位；四向钳制内联体上移）\n    double sx = 0, sy = 0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    ghost_geometry::SeedPosition(tx, ty, f, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);\n  // [S] BeginDirectFeedback 0x637cc-0x637d4 / BeginTrackedFeedback\n  // 0x608a0-0x608a8：MoveTo 后同步 AttachGroupToScreen+UpdateGroupLayout\n  // （先于泵起；批次10 前我方延迟到首泵拍挂树）。[E] 本批：同步挂树使\n  // keyPulse 等显式动画在首拍 commit 前已在层树内——否则动画加于离树子树，\n  // 首拍 attach+commit 即被清（move(450,450)+beginAction 竞态实测，\n  // move(1000,800) 偶存＝竞态窗口）。\n  AttachGroupToScreen(g);\n  UpdateGroupLayout(g);\n  GhostStartPumpTimer(env);\n}",
  "new": "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {\n  // [S] BeginDirectFeedback（0x63674）/BeginTrackedFeedback（0x6071c）共同管线：\n  // !hasPos → SeedPosition+SnapTo(seed, -3π/4)；随后 MoveTo(target, -3π/4)；\n  // StartAppKitPumpTimer。首放 seed=target-(140,140)+frame±2 钳制（[E] 批次3 四证）；\n  // -3π/4 = 官方 imm 0xC002D97C7F3321D2（仅入 baseHeading 渲染朝向，不影响位置数学）。\n  if (!g.motion.hasPos) {\n    // [b21-f3-C8] 提取件承载（同 BeginTrackedFeedback 位；四向钳制内联体上移）\n    double sx = 0, sy = 0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    ghost_geometry::SeedPosition(tx, ty, f, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);\n  // [S] BeginDirectFeedback 0x637cc-0x637d4 / BeginTrackedFeedback\n  // 0x608a0-0x608a8：MoveTo 后同步 AttachGroupToScreen+UpdateGroupLayout\n  // （先于泵起；批次10 前我方延迟到首泵拍挂树）。[E] 本批：同步挂树使\n  // keyPulse 等显式动画在首拍 commit 前已在层树内——否则动画加于离树子树，\n  // 首拍 attach+commit 即被清（move(450,450)+beginAction 竞态实测，\n  // move(1000,800) 偶存＝竞态窗口）。\n  AttachGroupToScreen(g);\n  UpdateGroupLayout(g);\n  GhostStartPumpTimer(env);\n}\n// [b21-f3-B5] 官方 __ZN12_GLOBAL__N_119BeginDirectFeedbackERNS_10GhostGroupEddb\n// @0x63674（528B）四参形发射件（used 防 -Os 消除；体=上方 GBG 管线同构\n// seed/MoveTo/Attach/Update 四步 [S] 0x636d8-0x637d4——泵起=StartAppKitPumpTimer()\n// 无 env 官方形（xuming-batch13 先例——未初始化位早退同值面）。bool 参=官方\n// x1/w1 调用面（0x6368c mov x20,x1）——本仓涟漪位承载面在 BeginTrackedFeedback，\n// 此形参无对应消费（哑参）。零行为面：无调用方（生成器 seam 切界以 GBG 签名行\n// 为锚——官方调用面由 GBG 等价承载，本函数为形态发射件）。\n__attribute__((used))\nstatic void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool /*ripple*/) {\n  if (!g.motion.hasPos) {\n    double sx = 0, sy = 0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    ghost_geometry::SeedPosition(tx, ty, f, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);\n  AttachGroupToScreen(g);\n  UpdateGroupLayout(g);\n  StartAppKitPumpTimer();\n}"
 },
 {
  "id": "C12b-OptionalSessionArg-def",
  "old": "Napi::Value GhostRenderPng(const Napi::CallbackInfo &info) {\n  // [S] A3 批 GhostRenderPng@0x67518 全量复刻（全局符号 __Z14GhostRenderPng）：",
  "new": "// [b21-f3-C12] 官方 __Z18OptionalSessionArgRKN4Napi12CallbackInfoEm\n// @0x62fd8（380B）GhostRenderPng 宿主内联体提取件（外部链接 __Z18 形——非\n// static/非匿名 ns；[S] 0x62fec-0x62ff8 Length>idx 门+缺省/default→\"default\"、\n// multi-session 位关→恒 \"default\"（0xbb0d0 bit0）——返回 std::string sret）。\nstd::string OptionalSessionArg(const Napi::CallbackInfo &info, size_t idx) {\n  std::string session;\n  if (info.Length() > idx && info[idx].IsString())\n    session = info[idx].As<Napi::String>().Utf8Value();\n  if (!g_ghostMultiCursor || session.empty() || session == \"default\")\n    session = \"default\";\n  return session;\n}\nNapi::Value GhostRenderPng(const Napi::CallbackInfo &info) {\n  // [S] A3 批 GhostRenderPng@0x67518 全量复刻（全局符号 __Z14GhostRenderPng）："
 },
 {
  "id": "C13-MouseDownOutcomeToJs-def",
  "old": "class BackgroundInputWorker : public Napi::AsyncWorker {  // xuming-batch13：官方 (anonymous namespace)::BackgroundInputWorker 形态（nm 全 local t/s，双 addon 同进程无链接冲突）",
  "new": "// [b21-f3-C13] 官方 __ZN12_GLOBAL__N_120MouseDownOutcomeToJsEN4Napi3EnvERKNS_16MouseDownOutcomeE\n// @0x58264（780B）OnOK 提取件前置类型+函数（类外匿名 ns 定义——官方为自由函数；\n// [S] worker +0x210 内嵌 MouseDownOutcome 位——本仓扁平成员同值承载，调用点\n// 装配值参）。序列化键序（0x59e70 族 [E]）：ok → 失败面（!ok && reason）\n// {delivery_state, reason} / 成功面 {delivery_state, native_status(double)}\n// ——comma 序保留（键序=序列化字节序探针面）。类定义域为全局 static（BeginOutcomeToJs\n// 同域 __ZL 形先例）——本对（类型+函数）以匿名 ns 块包裹发射官方 __ZN12_GLOBAL__N_1 形。\nnamespace {  // [b21-f3-C13] 官方匿名 ns 形态块\nstruct MouseDownOutcome {\n  bool ok;\n  int64_t status;\n  const char *state;\n  const char *reason;\n};\n__attribute__((used))  // [b21-f3-C13] 防 -Os 内联消除（OnOK 单点消费）\nstatic Napi::Value MouseDownOutcomeToJs(Napi::Env env, const MouseDownOutcome &mo) {\n  Napi::Object o = Napi::Object::New(env);\n  o.Set(\"ok\", Napi::Boolean::New(env, mo.ok));\n  if (!mo.ok && mo.reason != nullptr)\n    o.Set(\"delivery_state\", Napi::String::New(env, mo.state)),\n    o.Set(\"reason\", Napi::String::New(env, mo.reason));\n  else\n    o.Set(\"delivery_state\", Napi::String::New(env, mo.state)),\n    o.Set(\"native_status\", (double)((double)mo.status));\n  return o;\n}  // [b21-f3-C13] MouseDownOutcomeToJs 匿名 ns 块收口\n}  // namespace（b21-f3-C13）\nclass BackgroundInputWorker : public Napi::AsyncWorker {  // xuming-batch13：官方 (anonymous namespace)::BackgroundInputWorker 形态（nm 全 local t/s，双 addon 同进程无链接冲突）"
 },
 {
  "id": "C13b-MouseDownOutcomeToJs-OnOK-rewire",
  "old": "      case DroraBgInputOp::kMouseDownDetailed: {\n        // [S] 0x59e70 MouseDownOutcomeToJs（本仓 [E] 键形承载：失败面带\n        // reason，成功面 native_status）\n        Napi::Object o = Napi::Object::New(env);\n        o.Set(\"ok\", Napi::Boolean::New(env, mdoOk_));\n        if (!mdoOk_ && mdoReason_ != nullptr)\n          o.Set(\"delivery_state\", Napi::String::New(env, mdoState_)),\n          o.Set(\"reason\", Napi::String::New(env, mdoReason_));\n        else\n          o.Set(\"delivery_state\", Napi::String::New(env, mdoState_)),\n          o.Set(\"native_status\", (double)((double)mdoStatus_));\n        deferred_.Resolve(o);\n        break;\n      }",
  "new": "      case DroraBgInputOp::kMouseDownDetailed: {\n        // [S] 0x59e70 MouseDownOutcomeToJs（[b21-f3-C13] 提取件承载——扁平成员\n        // 值参装配，键序/值面零差）\n        deferred_.Resolve(MouseDownOutcomeToJs(env, MouseDownOutcome{\n            mdoOk_, mdoStatus_, mdoState_, mdoReason_}));\n        break;\n      }"
 },
 {
  "id": "B6-LivePidMatchesExpectedBundle-pip",
  "old": "static bool PipLivePidMatchesExpectedBundle(int32_t pid, NSString *expectedBundle) {",
  "new": "namespace {  // [b21-f3-B6] 官方 __ZN12_GLOBAL__N_128LivePidMatchesExpectedBundleEiP8NSString@0x74368 匿名 ns 形态迁移（__ZL31Pip… 形退役；调用面 3 处随正名）\nstatic bool LivePidMatchesExpectedBundle(int32_t pid, NSString *expectedBundle) {"
 },
 {
  "id": "B6b-LivePidMatchesExpectedBundle-pip-close",
  "old": "  return [bid caseInsensitiveCompare:expectedBundle] == NSOrderedSame;\n}",
  "new": "  return [bid caseInsensitiveCompare:expectedBundle] == NSOrderedSame;\n}  // [b21-f3-B6] 匿名 ns 迁移收口\n}  // namespace（b21-f3-B6）"
 },
 {
  "id": "B6c-LivePidMatchesExpectedBundle-pip-callsites",
  "old": "      if (PipLivePidMatchesExpectedBundle(pid, bundleCopy)) {  // [E] 0x82384-0x82390",
  "new": "      if (LivePidMatchesExpectedBundle(pid, bundleCopy)) {  // [E] 0x82384-0x82390（[b21-f3-B6] 正名）"
 },
 {
  "id": "B6d-LivePidMatchesExpectedBundle-pip-callsites2",
  "old": "                    !PipLivePidMatchesExpectedBundle(pidSnap, bundleCopy)) {  // 0x828f8",
  "new": "                    !LivePidMatchesExpectedBundle(pidSnap, bundleCopy)) {  // 0x828f8（[b21-f3-B6] 正名）"
 },
 {
  "id": "B6e-LivePidMatchesExpectedBundle-pip-callsites3a",
  "old": "  if (_expectedPid < 1) return NO;\n  if (_expectedBundleId == nil) return NO;\n  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;\n  id app = [(SCWindow *)scWindow owningApplication];",
  "new": "  if (_expectedPid < 1) return NO;\n  if (_expectedBundleId == nil) return NO;\n  if (!LivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;  // [b21-f3-B6] 正名\n  id app = [(SCWindow *)scWindow owningApplication];"
 },
 {
  "id": "B6e2-LivePidMatchesExpectedBundle-pip-callsites3b",
  "old": "  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;\n  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;",
  "new": "  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;\n  if (!LivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;  // [b21-f3-B6] 正名"
 },
 {
  "id": "B7-CopyLiveWindowSizeForIdentity-pip",
  "old": "static bool PipCopyLiveWindowSizeForIdentity(uint32_t windowId, int32_t pid, CGSize *outSize,\n                                             CGRect *outRect) {",
  "new": "namespace {  // [b21-f3-B7] 官方 __ZN12_GLOBAL__N_129CopyLiveWindowSizeForIdentityEjiP6CGSizeP6CGRect@0x744cc 匿名 ns 迁移+正名（__ZL…Pip 形退役；签名 j,i,CGSize*,CGRect* 逐参同构零改）\nstatic bool CopyLiveWindowSizeForIdentity(uint32_t windowId, int32_t pid, CGSize *outSize,\n                                          CGRect *outRect) {"
 },
 {
  "id": "B7b-CopyLiveWindowSizeForIdentity-pip-close",
  "old": "  CFRelease(list);\n  return ok;\n}\n// [I] 面板可见性（commit 判据；官方同用 windowserver 查询族 \"windowserver_frontmost\" 串）\nstatic bool PipWindowIsOnscreen(uint32_t windowId) {",
  "new": "  CFRelease(list);\n  return ok;\n}  // [b21-f3-B7] 匿名 ns 迁移收口\n}  // namespace（b21-f3-B7）\n// [I] 面板可见性（commit 判据；官方同用 windowserver 查询族 \"windowserver_frontmost\" 串）\nstatic bool PipWindowIsOnscreen(uint32_t windowId) {"
 },
 {
  "id": "B7c-CopyLiveWindowSizeForIdentity-pip-callsite",
  "old": "                bool got = PipCopyLiveWindowSizeForIdentity(probeWid, pid, &size, &rect);",
  "new": "                bool got = CopyLiveWindowSizeForIdentity(probeWid, pid, &size, &rect);  // [b21-f3-B7] 正名"
 },
 {
  "id": "B8-CopyInteractiveWindowsAtPoint-sig",
  "old": "static void PipCopyInteractiveWindowsAtPoint(CGPoint pt, uint32_t targetWid,\n                                             uint64_t *packed, uint32_t *bestWidOut) {\n  *packed = 0;\n  *bestWidOut = 0;\n  if (targetWid == 0) return;",
  "new": "namespace {  // [b21-f3-B8] 官方 __ZN12_GLOBAL__N_129CopyInteractiveWindowsAtPointE7CGPointj\n// @0x77780（1220B）签名改形：旧 Pip 形四参（pt,targetWid,packed*,bestWidOut*）\n// → 官方二参+返回 {packed,bestWid}（[S] 0x77bf4-0x77c24 返回尾：orr x0=packed/\n// mov w1=bestWid——12B 值对 x0+w1 承载；本仓结构体返回同值面）。匿名 ns 迁移\n// （__ZL32Pip… 形退役）。体=七键过滤/早退/尾返回逐行零改动。\nstruct InteractiveWindowsAtPoint {\n  uint64_t packed;\n  uint32_t bestWid;\n};\nstatic InteractiveWindowsAtPoint CopyInteractiveWindowsAtPoint(CGPoint pt, uint32_t targetWid) {\n  InteractiveWindowsAtPoint r{0, 0};\n  if (targetWid == 0) return r;"
 },
 {
  "id": "B8a-CopyInteractiveWindowsAtPoint-early-return",
  "old": "  CFArrayRef list = CGWindowListCopyWindowInfo(\n      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);\n  if (list == nullptr) return;",
  "new": "  CFArrayRef list = CGWindowListCopyWindowInfo(\n      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);\n  if (list == nullptr) return r;  // [b21-f3-B8] 返回形适配"
 },
 {
  "id": "B8b-CopyInteractiveWindowsAtPoint-body-outparams",
  "old": "    // 非自属交互窗：首个即结果（[E] 0x77c28 早退——packed 高位带该窗 wid）\n    if (matchedTarget)\n      *packed = (uint64_t)foundTargetWid | ((uint64_t)(uint32_t)wid << 32);\n    else\n      *packed = (uint64_t)(uint32_t)wid;\n    *bestWidOut = bestWid;\n    CFRelease(list);\n    return;\n  }\n  // [E] 循环自然结束：无真交互窗——返回目标命中（若有）+bestWid\n  *packed = matchedTarget ? (uint64_t)foundTargetWid : 0;\n  *bestWidOut = bestWid;\n  CFRelease(list);\n}",
  "new": "    // 非自属交互窗：首个即结果（[E] 0x77c28 早退——packed 高位带该窗 wid）\n    if (matchedTarget)\n      r.packed = (uint64_t)foundTargetWid | ((uint64_t)(uint32_t)wid << 32);\n    else\n      r.packed = (uint64_t)(uint32_t)wid;\n    r.bestWid = bestWid;\n    CFRelease(list);\n    return r;\n  }\n  // [E] 循环自然结束：无真交互窗——返回目标命中（若有）+bestWid\n  r.packed = matchedTarget ? (uint64_t)foundTargetWid : 0;\n  r.bestWid = bestWid;\n  CFRelease(list);\n  return r;\n}  // [b21-f3-B8] 匿名 ns 迁移收口\n}  // namespace（b21-f3-B8）"
 },
 {
  "id": "B8c-CopyInteractiveWindowsAtPoint-callsite1",
  "old": "        uint64_t packed = 0;\n        uint32_t best = 0;\n        PipCopyInteractiveWindowsAtPoint(loc, _interactionPanelWindowId, &packed, &best);\n        topmost = (long long)((uint32_t)(packed & 0xffffffffull));",
  "new": "        // [b21-f3-B8] 官方形返回值拆装（调用点重排）\n        InteractiveWindowsAtPoint iwap = CopyInteractiveWindowsAtPoint(loc, _interactionPanelWindowId);\n        topmost = (long long)((uint32_t)(iwap.packed & 0xffffffffull));"
 },
 {
  "id": "B8d-CopyInteractiveWindowsAtPoint-callsite2",
  "old": "  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &bestWid);",
  "new": "  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId); packed = r.packed; bestWid = r.bestWid; }  // [b21-f3-B8]"
 },
 {
  "id": "B8e-CopyInteractiveWindowsAtPoint-callsite3",
  "old": "  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);\n  // [E] 0x78074-0x78080：采样无效 → 0xbc673 unhealthy=1；0x784b0-0x784bc 成功路径",
  "new": "  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId); packed = r.packed; best = r.bestWid; }  // [b21-f3-B8]\n  // [E] 0x78074-0x78080：采样无效 → 0xbc673 unhealthy=1；0x784b0-0x784bc 成功路径"
 },
 {
  "id": "B8e2-CopyInteractiveWindowsAtPoint-callsite4",
  "old": "  PipCopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId, &packed, &best);\n  uint32_t front = (uint32_t)(packed & 0xffffffffull);",
  "new": "  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId); packed = r.packed; best = r.bestWid; }  // [b21-f3-B8]\n  uint32_t front = (uint32_t)(packed & 0xffffffffull);"
 },
 {
  "id": "B8f-CopyInteractiveWindowsAtPoint-callsite5",
  "old": "  PipCopyInteractiveWindowsAtPoint(mid, _interactionPanelWindowId, &packed, &best);",
  "new": "  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(mid, _interactionPanelWindowId); packed = r.packed; best = r.bestWid; }  // [b21-f3-B8]"
 },
 {
  "id": "Z1-tail-sentinel",
  "old": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。",
  "new": "# 差；跨 TU 接口=外部链接直调（纯值参，无所有权迁移，无桥）。--verify 扩为三文件\n# 逐字节门。证据链见 batches/arc-weme-batch21.md。\n\n# [b21-f3-emit-extract] merged 形态发射域批（批次 21，A3+A'1+B8+C13=25 枚）：\n# 账簿 merged 桶 29 行中 25 枚逐枚改源发射——A 档 used×3（LookupProvidedPaste/\n# GhostCursorOverlayEnabled/IsCuaHelperGhostOverlay）+A' 档匿名 ns 枚举复合×1\n# （AxCapturePhaseName）+B 档签名改形×8（AxCaptureOperationName/\n# ResolvedInputOutcomePromise/BeginDirectFeedback/StableSessionIndex(int=模数)/\n# SessionStrokeForFill(Rgba8)/LivePidMatchesExpectedBundle(NSString*)/\n# CopyLiveWindowSizeForIdentity/CopyInteractiveWindowsAtPoint 返回对）+C 档宿主\n# 提取×13（CopyDictionaryInt64/CopyCGWindowsForPid/FindBestCGWindowForPid/\n# CaptureEpochGuard::Commit/ProbeAxWindowAttribute/CopyOptionalBoolAttr/\n# MouseDownOutcomeToJs/GlobalDipToWindowContent/OptionalSessionArg(extern)/\n# CurrentDisplayFrames/VisibilityTimer/BuildMotionBezier/SeedPosition）。零行为\n# 改变预期（136 导出+探针严格态净差 0+二次应用一致）；4 枚零名载体留桶\n# （SessionFillAt/CopyPanelBoundsInQuartzCoordinates/ParseIntegerArgument/\n# ParseOptionalDimension）。证据链见 batches/b21-f3-emit-extract-batch21.md。"
 },
 {
  "id": "B6f-LivePidMatchesExpectedBundle-pip-callsites4",
  "old": "  if (!PipLivePidMatchesExpectedBundle(pid, bundle)) return NO;  // [E] 0x81a0c",
  "new": "  if (!LivePidMatchesExpectedBundle(pid, bundle)) return NO;  // [E] 0x81a0c（[b21-f3-B6] 正名）"
 },
 {
  "id": "B6g-LivePidMatchesExpectedBundle-pip-callsites5",
  "old": "    identityOk = PipLivePidMatchesExpectedBundle(pid, bundle);  // [E] 0x81e10",
  "new": "    identityOk = LivePidMatchesExpectedBundle(pid, bundle);  // [E] 0x81e10（[b21-f3-B6] 正名）"
 },
 {
  "id": "B7d-CopyLiveWindowSizeForIdentity-dup-retire",
  "old": "// [S] CopyLiveWindowSizeForIdentity@0x744cc：windowId!=0/pid≥1/outSize 非空 →\n// CGWindowListCopyWindowInfo(8=IncludingWindow, windowId)（单窗门 count==1）→\n// kCGWindowOwnerPID int32==pid（0x745d4）→ kCGWindowNumber int32==windowId\n// （0x745e0）→ kCGWindowBounds 字典解析（0x745f0）→ w/h>0（0x74604 fcmp #0.0\n// b.le）→ 写 outSize/outFrame（frame 可空参）→ true。\nstatic bool CopyLiveWindowSizeForIdentity(uint32_t windowId, pid_t pid,\n                                          CGSize *outSize, CGRect *outFrame) {\n  if (windowId == 0 || pid < 1 || outSize == nullptr) return false;\n  CFArrayRef list =\n      CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, windowId);\n  if (list == nullptr) return false;\n  bool ok = false;\n  if (CFArrayGetCount(list) == 1) {\n    CFDictionaryRef dict = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);\n    CFNumberRef pidRef = (CFNumberRef)CFDictionaryGetValue(dict, kCGWindowOwnerPID);\n    CFNumberRef numRef = (CFNumberRef)CFDictionaryGetValue(dict, kCGWindowNumber);\n    CFDictionaryRef boundsVal =\n        (CFDictionaryRef)CFDictionaryGetValue(dict, kCGWindowBounds);\n    int32_t ownerPid = 0, winNum = 0;\n    CGRect frame = CGRectNull;\n    if (pidRef != nullptr && numRef != nullptr && boundsVal != nullptr &&\n        CFNumberGetValue(pidRef, kCFNumberSInt32Type, &ownerPid) &&\n        CFNumberGetValue(numRef, kCFNumberSInt32Type, &winNum) &&\n        ownerPid == pid && winNum == (int32_t)windowId &&\n        CGRectMakeWithDictionaryRepresentation(boundsVal, &frame) &&\n        frame.size.width > 0.0 && frame.size.height > 0.0) {\n      *outSize = frame.size;\n      if (outFrame != nullptr) *outFrame = frame;\n      ok = true;\n    }\n  }\n  CFRelease(list);\n  return ok;\n}\n",
  "new": "// [b21-f3-B7d] 0x744cc 预存双拷贝去重：本第二定义（c2-deep-batch12 verified\n// 回取域重建件）退役——门序/键序/值面与 1329 域官方形迁移件逐一等价\n//（windowId/pid/outSize 三门→IncludingWindow 单窗→count==1→OwnerPID/Number/\n// Bounds 三键→w/h>0→写 outSize/outFrame），唯一消费点（本域回取块）改走\n// 匿名 ns 官方形单一定义（pid_t 与 int32_t 同 mangle 'i'，调用文本零改动）。\n// [S] CopyLiveWindowSizeForIdentity@0x744cc 证据注释保留（同源官方反汇编）。"
 }
]""")


def apply_or_check(path, ops, check_only):
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    n_ok = 0
    for i, op in enumerate(ops):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            sys.exit(2)
        text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if not check_only:
        open(path, "w", encoding="utf-8").write(text)
    return n_ok


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    gen = args[0]
    if os.path.isfile(gen):
        t = open(gen, encoding="utf-8").read()
        if t.count(SENTINEL) >= 1:
            print(f"已应用（检测到 {SENTINEL} 标记）")
            sys.exit(0 if check_only else 3)
    n = apply_or_check(gen, OPS_META, check_only)
    if check_only:
        print(f"check OK: gen {n}/{len(OPS_META)} ops 按序全命中")
    else:
        print(f"applied gen {n}/{len(OPS_META)} ops（b21-f3-emit-extract merged 形态发射域 25 枚）")


if __name__ == "__main__":
    main()
