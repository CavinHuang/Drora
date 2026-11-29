#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D2 零散收口域批（批次 22·D2，2026-11-23）——d2-mop-batch22.py

任务=merged 4 零名载体收敛+shuru-maintu 4/kuaizhao-yield 4 独立分档施工（账簿
merged 桶 4 行+shuru-maintu 4 行+kuaizhao-yield 4 行=12 枚）。改动面=生成器
（binding.gyp/产物零改动）；分档与机制：

  merged 4（used/noinline 发射；零调用方=零行为面，b21-f3 B5/C10 先例）：
    ① SessionFillAt(int)@0x718d4——ghost_motion ns used 发射（idx<0→0→%11→
       kSessionPaletteRgb 三字节条目装 Rgba8；官方 kSessionFills@0xa5190
       11 条与本仓表逐字节同（本会话 dd 实测）；官方消费面 SessionFillForId
       族由 SessionFillRgbForId 同表承载）。
    ② CopyPanelBoundsInQuartzCoordinates(NSPanel*,CGRect*)@0x78e14——pip TU
       匿名 ns used 发射（官方逐位转录：screen?:mainScreen→deviceDescription
       [NSScreenNumber]→CGDisplayBounds→x'=pf.x+db.x-sf.x；y'=(sf.y+sf.h+db.y)-
       (pf.y+pf.h)→Null/Empty 双门→写出；官方调用面 finishInteraction…由
       ClampPipBoundsToVisibleScreensGlobal [I] 同语义承载，不捎带改线）。
    ③ ParseIntegerArgument(Value,double,double,double*)@0x8646c（__ZL 文件级
       static）——typeof/get_value_double 门+min≤d≤max+整值门逐位转录。
    ④ ParseOptionalDimension(CallbackInfo,size_t,int,int*)@0x86604（__ZL）——
       *out=0→越界/undefined→true→ParseIntegerArgument(v,0,limit)→(int)d。
       ③④零调用方（PipStart/PipStartVerifiedAsync/CompositeAsync 宿主维持本仓
       宽松 IsNumber+Int32Value 值域——bibao-batch17 §五 [E] 登记分歧不捎带）。

  shuru-maintu 4（B 档名形签名差改形×3+C 档宿主提取×1）：
    ⑤ ResolvedBoolPromise(anon ns)@0x41328——官方双副本形态收口：ax 定义入
       匿名 ns（旧 extern __Z19 形退役）+pip TU __ZL19 副本（随③④插入）+
       header 外联声明/de-static 表项/drop 调用摘除（F1 H1 先例）。值面零改动。
    ⑥ WaitForCursorNear(dd,i,i,d)@0x4edec——used 发射（30ms 首睡+100ms 预算
       +10ms 轮询+1.0 容差；三形参官方体零读点=哑参保留；官方两调用点返回值
       均弃——批次10 A1 不追裁定维持，零调用方零行为面）。
    ⑦ LegacyBackgroundInputRejected(CallbackInfo&)@0x53694——C 档提取：
       napi_get_boolean(false) 直返具名+8 处 sync 包装（begin/end+mouse 六族）
       改委托尾调（值面同 Boolean(false)）。
    ⑧ ParseWindowTarget(CallbackInfo,size_t,WindowTarget&)@0x5373c——
       DroraParseWindowTarget 前缀退役+签名改形（中位 size_t 哑参=官方
       mangling 载体（官方体 x2 无读点，0x5373c-0x53d58 全扫）；*→&）；
       门序/值域/写位逐行零改动；调用面 2 处传 (info,0,target)。

  kuaizhao-yield 4（B 档×3：前缀差/Cached 换形/内联消除）：
    ⑨ ScreenIndexForPoint(vector<DisplayFrame> const&,dd)@0x723d8——
       GhostScreenIndexForPoint 前缀差退役+ghost_geometry 顶层面签名形
       （帧参显传；7 调用面均传 g_ghostFrames=旧全局读形值面等价；无命中回退
       主屏 0 vs 官方 nearest/-1=已登记分歧维持不捎带）。
    ⑩ ClampPipBoundsToVisibleScreens(CGRect,array<CGRect,32> const&,m)@0x7aee8
       ——Cached 异名退役+签名换形+匿名 ns 迁移（旧 __ZL36 static 形退役）；
       体内公式/门序逐行零改动（2 调用面传成员数组）。
    ⑪ ResolveVerifiedFallbackSizeBeforeDeadline(j,i,time_point,CGSize*)@0x91b2c
       ——内联消除收口：static→匿名 ns+used,noinline（防 Execute 单点内联；
       旧 __ZL41 形退役，体内零改动）。
    ⑫ FlattenCursorArtPt(vector<Vec2>*)@0x721a8——used 发射（官方零调用点同
       形；8 段×12 采样三次贝塞尔×0.328125+(−55,−30)——官方表@0xa51b8 与本仓
       BuildGroupLayers 八段 CGPath 常量逐值同源（y 翻转 128-y 编码，本会话
       解码实证）；零调用方零行为面）。

用法：
  python3 d2-mop-batch22.py <generate-mac-rebuilt.py>   # 应用
  python3 d2-mop-batch22.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验证记录见 batches/d2-mop-batch22.md。
"""

import json
import os
import sys

SENTINEL = "[D2B22-APPLIED]"
OPS_META = json.loads(r"""[
 {"id":"M1-SessionFillAt-used发射","count":1,
  "old":"// [b21-f3-B4] 官方 __ZN12ghost_motion20SessionStrokeForFillENS_5Rgba8E@0x71b30",
  "new":"// [b22-d2] 官方 __ZN12ghost_motion13SessionFillAtEi@0x718d4（T，64B）used 发射\n//（零调用方=零行为面，b21-f3 B5/C10 先例）：idx<0→0（bic 负值清零 0x718d4）→\n// %11（0x2e8ba2e9 魔数除 0x718e0-0x718ec）→ 调色板三字节条目读 Rgba8（官方\n// kSessionFills@0xa5190 3B/条×11 与本仓 kSessionPaletteRgb 11/11 逐字节同\n//（ffe485/f698db/cdde82/ffd3e4/92d1ff/ffd058/afdfee/ffbdb4/f72967/46c6d7/\n// bcacdd，本会话 dd 实测）；0x71900-0x7190c ldrh+ldrb+orr|0xff000000——alpha\n// 面字节即 0xff）。官方消费面 SessionFillForId@0x71a98 族由本仓\n// SessionFillRgbForId 同表承载（dlsym 11 色真值表 11/11 零差既证）。\n__attribute__((used)) Rgba8 SessionFillAt(int idx) {\n  if (idx < 0) idx = 0;\n  const int (&p)[3] = kSessionPaletteRgb[(unsigned)idx % 11];\n  return Rgba8((uint8_t)p[0], (uint8_t)p[1], (uint8_t)p[2]);\n}\n// [b21-f3-B4] 官方 __ZN12ghost_motion20SessionStrokeForFillENS_5Rgba8E@0x71b30"},
 {"id":"M2-CopyPanelBoundsInQuartzCoordinates-匿名ns-used发射","count":1,
  "old":"// [S] ClampPipBoundsToVisibleScreens（0x7aee8 [E] 前段门族）：Null/Empty/计数 0 →",
  "new":"// —— [b22-d2] 官方 __ZN12_GLOBAL__N_134CopyPanelBoundsInQuartzCoordinatesEP7NSPanelP6CGRect\n// @0x78e14（532B）匿名 ns used 发射（零调用方=零行为面，b21-f3 B5 先例——官方\n// 调用面=finishInteractionGeometryUpdateForWindowId:@0x78ad0 尾段，本仓由\n// ClampPipBoundsToVisibleScreensGlobal 同语义承载（[I] 登记分歧，不捎带改线））。\n// 体=官方逐位转录：panel/out 空门（0x78e48/0x78e4c）→ screen=panel.screen?:\n// mainScreen（0x78e54-0x78e84）→ deviceDescription[NSScreenNumber]\n//（objectForKeyedSubscript 0x78eb0；CFSTR@0xb6138 len=14 本会话实测）→\n// screen/sidObj 空退（0x78ecc/0x78ed0）→ sf=screen.frame+pf=panel.frame →\n// CGDisplayBounds([sidObj unsignedIntValue])（0x78f04-0x78f08）→\n// x'=pf.x+db.x-sf.x（0x78f0c-0x78f10）；y'=(sf.y+sf.h+db.y)-(pf.y+pf.h)\n//（0x78f14-0x78f20）→ CGRectIsNull/CGRectIsEmpty 双门（0x78f34-0x78f50）→\n// *out 四分量写出返 true（0x78f5c-0x78f64）。\nnamespace {\n__attribute__((used)) bool CopyPanelBoundsInQuartzCoordinates(NSPanel *panel, CGRect *out) {\n  if (panel == nil || out == nullptr) return false;\n  NSScreen *screen = [panel screen];\n  if (screen == nil) screen = [NSScreen mainScreen];\n  if (screen == nil) return false;\n  id sidObj = [[screen deviceDescription] objectForKeyedSubscript:(id)CFSTR(\"NSScreenNumber\")];\n  if (sidObj == nil) return false;\n  NSRect sf = [screen frame];\n  NSRect pf = [panel frame];\n  CGRect db = CGDisplayBounds((CGDirectDisplayID)[(NSNumber *)sidObj unsignedIntValue]);\n  CGRect r = CGRectMake(\n      pf.origin.x + db.origin.x - sf.origin.x,\n      (sf.origin.y + sf.size.height) + db.origin.y - (pf.origin.y + pf.size.height),\n      pf.size.width, pf.size.height);\n  if (CGRectIsNull(r) || CGRectIsEmpty(r)) return false;\n  *out = r;\n  return true;\n}\n}  // namespace（[b22-d2] CopyPanelBoundsInQuartzCoordinates 官方匿名 ns 形）\n// [S] ClampPipBoundsToVisibleScreens（0x7aee8 [E] 前段门族）：Null/Empty/计数 0 →"},
 {"id":"M3M4-S1p-pip三件套-ResolvedBoolPromise副本+ParseInteger+ParseOptionalDim","count":1,
  "old":"Napi::Value PipStartVerified(const Napi::CallbackInfo &info) {",
  "new":"// —— [b22-d2] 官方 pip TU __ZL 文件级 static 三件（0x862e8/0x8646c/0x86604\n// 邻接区）used 发射收口（零调用方=零行为面，b21-f3 B5/C10 先例；值域门=官方\n// 体逐位转录；宿主 PipStart/PipStartVerifiedAsync/PipStartVerifiedCompositeAsync\n// 维持本仓宽松 IsNumber+Int32Value 值域——bibao-batch17 §五 [E] 登记分歧\n// 不捎带）——ResolvedBoolPromise=官方双副本形态 pip 侧 __ZL19 副本（ax 侧\n// 匿名 ns 副本见 ax_macos.mm；shared header 外联声明随双副本收口摘除）。\nstatic Napi::Value ResolvedBoolPromise(Napi::Env env, bool v) {\n  auto d = Napi::Promise::Deferred::New(env);\n  d.Resolve(Napi::Boolean::New(env, v));\n  return d.Promise();\n}\n// [S] 官方 __ZL20ParseIntegerArgumentRKN4Napi5ValueEddPd@0x8646c（408B）：\n// _value 空门（0x8648c cbz→false）→ napi_typeof（非 napi_number→false\n// 0x8650c；napi 失败→Error::New 抛 0x864ac）→ napi_get_value_double（失败→\n// 抛 0x86524）→ 值域双门（NaN/±Inf 0x8658c-0x865ac |bits|≤maxfinite 链+\n// fccmp min≤d≤max 0x865a0）→ 整值门（frintm 比对 0x865b0-0x865b8）→\n// *out=d 返 true（0x865bc-0x865c0）。\nstatic bool __attribute__((used, noinline)) ParseIntegerArgument(const Napi::Value &value,\n                                                                 double minAllowed,\n                                                                 double maxAllowed, double *out) {\n  if (static_cast<napi_value>(value) == nullptr) return false;\n  napi_env env = value.Env();\n  napi_valuetype type = napi_undefined;\n  if (napi_typeof(env, value, &type) != napi_ok) {\n    Napi::Error::New(env).ThrowAsJavaScriptException();\n    return false;\n  }\n  if (type != napi_number) return false;\n  double d = 0.0;\n  if (napi_get_value_double(env, value, &d) != napi_ok) {\n    Napi::Error::New(env).ThrowAsJavaScriptException();\n    return false;\n  }\n  if (!(d >= minAllowed && d <= maxAllowed) || std::floor(d) != d) return false;\n  *out = d;\n  return true;\n}\n// [S] 官方 __ZL22ParseOptionalDimensionRKN4Napi12CallbackInfoEmiPi@0x86604\n//（824B）：*out=0（0x8661c）→ idx 越界/argv 槽空（0x86624-0x86638）→ true\n//（0x86804 可选缺省语义）→ 自持 typeof 门（失败→抛后返 true 0x8669c；\n// undefined→true 0x866b8）→ ParseIntegerArgument(v, 0.0, (double)limit, &d)\n//（0x868c0，d0=0.0/d1=ucvtf(limit)）→ *out=(int)d（fcvtzs 0x868cc）。\nstatic bool __attribute__((used)) ParseOptionalDimension(const Napi::CallbackInfo &info,\n                                                         size_t idx, int limit, int *out) {\n  *out = 0;\n  napi_env env = info.Env();\n  napi_value raw = nullptr;\n  if (idx < info.Length()) {\n    raw = info[idx];\n    if (raw == nullptr) return true;  // [S] 0x86634 cbz\n  } else if (napi_get_undefined(env, &raw) != napi_ok) {\n    Napi::Error::New(env).ThrowAsJavaScriptException();\n    return true;  // [S] 官方 napi 失败面：抛出后返 true（0x8669c w0=1）\n  }\n  Napi::Value v(env, raw);\n  napi_valuetype t = napi_undefined;\n  if (napi_typeof(env, v, &t) != napi_ok) {\n    Napi::Error::New(env).ThrowAsJavaScriptException();\n    return true;  // [S] 0x86660-0x8669c\n  }\n  if (t == napi_undefined) return true;  // [S] 0x866b8 cbz→0x86804（可选缺省）\n  double d = 0.0;\n  if (!ParseIntegerArgument(v, 0.0, (double)limit, &d)) return false;\n  *out = (int)d;\n  return true;\n}\nNapi::Value PipStartVerified(const Napi::CallbackInfo &info) {"},
 {"id":"S1a-ResolvedBoolPromise前置声明入重开块","count":1,
  "old":"}  // namespace（批次14：ResolvedBoolPromise 官方 __ZL 文件级 static 形）\nstatic Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\nnamespace {  // —— 批次14：重开匿名 namespace ——\n// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);",
  "new":"}  // namespace（批次14 块尾——[b22-d2] ResolvedBoolPromise 双副本收口：下方重开块承载）\nnamespace {  // —— 批次14：重开匿名 namespace ——\n// [E] ax-actions 批⑤：QueueHoldKeyToPid（verifiedResolve 分支）先于定义点使用。\nNapi::Value ResolvedBoolPromise(Napi::Env env, bool v);  // [b22-d2] 官方双副本形态 ax 侧前置声明（定义在本块尾=同 TU 无名 ns 同体；官方=anon ns 副本@0x41328+pip TU __ZL19 副本@0x862e8——header 外联面摘除，F1 H1 先例）\nstatic Napi::Value PromiseRejected(const Napi::CallbackInfo &info, const char *error);"},
 {"id":"S1b-ResolvedBoolPromise定义入匿名ns+S2-WaitForCursorNear-used发射","count":1,
  "old":"}  // namespace（批次14：ResolvedBoolPromise 官方 __ZL 文件级 static 形——下函数出匿名 ns）\nstatic Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {  // C1SYM12：形参形态对齐（info.Env() → env，零行为差）\n  auto d = Napi::Promise::Deferred::New(env);\n  d.Resolve(Napi::Boolean::New(env, v));\n  return d.Promise();\n}\nnamespace {  // —— 批次14：重开匿名 namespace（ResolvedBoolPromise 官方为 __ZL 文件级 static）——",
  "new":"// [b22-d2] 官方双副本形态收口：ax TU 匿名 ns 副本\n// __ZN12_GLOBAL__N_119ResolvedBoolPromiseEN4Napi3EnvEb@0x41328（本定义移入\n// 匿名 ns；旧 extern __Z19 形退役，pip TU __ZL19 副本随 pip_window.mm 落地）。\n// 体内零改动。\nstatic Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {  // C1SYM12：形参形态对齐（info.Env() → env，零行为差）\n  auto d = Napi::Promise::Deferred::New(env);\n  d.Resolve(Napi::Boolean::New(env, v));\n  return d.Promise();\n}\n// [b22-d2] 官方 __ZN12_GLOBAL__N_117WaitForCursorNearEddiid@0x4edec（216B）used\n// 发射（零调用方=零行为面，b21-f3 B5/C10 先例）：sleep 30ms（0x4ee14-0x4ee24，\n// duration 30000000ns）→ 预算 now+100ms（0x5f5e100）→ CGEventCreate(nullptr)\n// 轮询（0x4ee6c cbz→重睡 10ms=0x989680）→ CGEventGetLocation→CFRelease→\n// |x-tx|、|y-ty| 均 ≤1.0（d12=1.0 常量 0x4ee90-0x4eea0 fabd/fccmp 链）即返。\n// int/int/double 三形参官方体零读点（哑参=mangling 载体）；官方两调用点\n//（DragToPid 0x20a30/PerformGlobalDrag 0x4ebe4）返回值均被丢弃——批次10 A1\n// 不追裁定维持（本仓批次7 编舞复刻无拖尾等待=登记承载差，不捎带改线）。\nstatic void __attribute__((used)) WaitForCursorNear(double tx, double ty, int unused1, int unused2, double unusedTol) {\n  (void)unused1; (void)unused2; (void)unusedTol;\n  std::this_thread::sleep_for(std::chrono::nanoseconds(30000000));\n  const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(100000000);\n  while (std::chrono::steady_clock::now() < deadline) {\n    CGEventRef ev = CGEventCreate(nullptr);\n    if (ev == nullptr) {\n      std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));\n      continue;\n    }\n    CGPoint loc = CGEventGetLocation(ev);\n    CFRelease(ev);\n    if (std::fabs(loc.x - tx) <= 1.0 && std::fabs(loc.y - ty) <= 1.0) return;\n    std::this_thread::sleep_for(std::chrono::nanoseconds(10000000));\n  }\n}\n}  // namespace（批次14 块尾——[b22-d2] ResolvedBoolPromise/WaitForCursorNear 官方匿名 ns 形承载）\nnamespace {  // —— 批次14：重开匿名 namespace ——"},
 {"id":"S1c-deStatic表ResolvedBoolPromise声明项摘除","count":1,
  "old":"        (\"static Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\",\n         \"Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\"),\n        (\"static Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {\",\n         \"Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {\"),",
  "new":"        # [b22-d2] ResolvedBoolPromise 声明对摘除（双副本收口：前置声明已入 ax 匿名\n        # ns 重开块；定义对保留——匿名 ns 内去 static=同 N_1 形）。\n        (\"static Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {\",\n         \"Napi::Value __attribute__((used)) ResolvedBoolPromise(Napi::Env env, bool v) {\"),"},
{"id":"S1d-drop调用摘除","count":1,
  "old":"    main_text = _duotu_drop_line_block(\n        main_text, \"Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\\n\")",
  "new":"    # [b22-d2] ResolvedBoolPromise 声明 drop 摘除（双副本收口：匿名 ns 前置声明\n    # 驻留生成文（非提升面文本），旧 drop 目标不再出现）。"},
 {"id":"S1e-header外联声明摘除","count":1,
  "old":"\"Napi::Value ResolveBool(const Napi::CallbackInfo &info, bool v);\\n\"\n        \"Napi::Value ResolvedBoolPromise(Napi::Env env, bool v);\\n\"",
  "new":"\"Napi::Value ResolveBool(const Napi::CallbackInfo &info, bool v);\\n\""},
 {"id":"S3a-LegacyBackgroundInputRejected-提取定义","count":1,
  "old":"Napi::Value ClickToWindow(const Napi::CallbackInfo &info) {",
  "new":"// [b22-d2] 官方 __ZN12_GLOBAL__N_129LegacyBackgroundInputRejectedERKN4Napi12CallbackInfoE\n// @0x53694（168B）C 档宿主提取：napi_get_boolean(env,false) 直返（0x536ac\n// w1=0→0x948cc stub 实读）；napi 失败面 Error::New 抛出后返 Value(env,nullptr)\n//（0x866c0-0x866f4 同族，不可达 [I]）。官方 8 处 sync 包装（begin/end 0x533f4/\n// 0x53510+mouse 六族 0x53514-0x53544）无条件尾跳本函数——本仓 8 处由内联\n// ResolveBool/Boolean::New(false) 改委托（值面同 Boolean(false)，零行为差）。\nstatic Napi::Value LegacyBackgroundInputRejected(const Napi::CallbackInfo &info) {\n  napi_value out = nullptr;\n  if (napi_get_boolean(info.Env(), 0, &out) != napi_ok) {\n    Napi::Error::New(info.Env()).ThrowAsJavaScriptException();\n    return Napi::Value(info.Env(), nullptr);\n  }\n  return Napi::Value(info.Env(), out);\n}\nNapi::Value ClickToWindow(const Napi::CallbackInfo &info) {"},
 {"id":"S3b-mouse六包装改委托","count":6,
  "old":"return ResolveBool(info, false);",
  "new":"return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方尾跳形收口（值面同 Boolean(false)）"},
 {"id":"S3c-begin包装改委托","count":1,
  "old":"  // 旧实现借 DetailedCore 的 ok 值（合法目标会真实建会话）失真。\n  return Napi::Boolean::New(info.Env(), false);",
  "new":"  // 旧实现借 DetailedCore 的 ok 值（合法目标会真实建会话）失真。\n  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方 0x533f4 尾跳形收口"},
 {"id":"S3d-end包装改委托","count":1,
  "old":"  // 旧实现 had 会话语义（end 即清）失真。\n  return Napi::Boolean::New(info.Env(), false);",
  "new":"  // 旧实现 had 会话语义（end 即清）失真。\n  return LegacyBackgroundInputRejected(info);  // [b22-d2] 官方 0x53510 尾跳形收口"},
 {"id":"S4a-ParseWindowTarget-名形收口","count":1,
  "old":"// uint32；argv3 ParseBounds。官方实参序（x1=target 指针，无基索引）。\nstatic bool DroraParseWindowTarget(const Napi::CallbackInfo &info,\n                                   WindowTarget *t) {\n  if (info.Length() < 4) return false;\n  if (!info[0].IsNumber() || !info[1].IsString() || !info[2].IsNumber())\n    return false;\n  t->pid = info[0].As<Napi::Number>().Int32Value();\n  if (t->pid < 1) return false;\n  t->bundle = info[1].As<Napi::String>().Utf8Value();\n  if (t->bundle.empty()) return false;\n  const double wid = info[2].As<Napi::Number>().DoubleValue();\n  if (wid != wid || wid <= 0.0 || wid > 4294967295.9375 || std::floor(wid) != wid)\n    return false;\n  t->windowId = (uint32_t)wid;\n  return ParseBounds(info[3], t->expectedBounds);  // C1SYM12：引用出参\n}",
  "new":"// uint32；argv3 ParseBounds。\n// [b22-d2] 官方名形收口：__ZN12_GLOBAL__N_117ParseWindowTargetERKN4Napi12CallbackInfoEmRNS_12WindowTargetE\n// @0x5373c——Drora 前缀退役+签名改形（中位 size_t=官方 mangling 载体：官方体\n// x2 无读点（0x5373c-0x53d58 本会话全扫），调用面双站 0x53440/0x55b68 均\n// x1=&target 直传、x2 未置——「官方实参序 x1=target 无基索引」旧注勘正；\n// WindowTarget* → WindowTarget&）。门序/值域/写位逐行零改动；调用面 2 处\n// 传 (info, 0, target)。\nstatic bool ParseWindowTarget(const Napi::CallbackInfo &info, size_t argBase,\n                              WindowTarget &t) {\n  (void)argBase;  // 哑参（官方同——mangling 载体）\n  if (info.Length() < 4) return false;\n  if (!info[0].IsNumber() || !info[1].IsString() || !info[2].IsNumber())\n    return false;\n  t.pid = info[0].As<Napi::Number>().Int32Value();\n  if (t.pid < 1) return false;\n  t.bundle = info[1].As<Napi::String>().Utf8Value();\n  if (t.bundle.empty()) return false;\n  const double wid = info[2].As<Napi::Number>().DoubleValue();\n  if (wid != wid || wid <= 0.0 || wid > 4294967295.9375 || std::floor(wid) != wid)\n    return false;\n  t.windowId = (uint32_t)wid;\n  return ParseBounds(info[3], t.expectedBounds);  // C1SYM12：引用出参\n}"},
 {"id":"S4b-QueueBackgroundInput调用点","count":1,
  "old":"if (!DroraParseWindowTarget(info, &req.target)) return reject(\"invalid_target\");",
  "new":"if (!ParseWindowTarget(info, 0, req.target)) return reject(\"invalid_target\");"},
 {"id":"S4c-BeginDetailed调用点","count":1,
  "old":"const bool parsed = DroraParseWindowTarget(info, &target);",
  "new":"const bool parsed = ParseWindowTarget(info, 0, target);"},
 {"id":"K1a-ScreenIndexForPoint-ghost_geometry签名形","count":1,
  "old":"}  // namespace ghost_geometry",
  "new":"// [b22-d2] 官方 __ZN14ghost_geometry19ScreenIndexForPointERKNSt3__16vectorINS_12DisplayFrameENS0_9allocatorIS2_EEEEdd\n// @0x723d8（T，272B）签名收口：GhostScreenIndexForPoint(double,double) 异名\n// 退役（kuaizhao-batch14 §五让渡回收）——帧参显传（const vector<DisplayFrame>&，\n// 调用面 7 处均传 g_ghostFrames=旧全局读形值面等价）。体内值域维持本仓承载：\n// 点入帧命中即返；无命中回退主屏 0（官方=nearest 屏距离 pass2 0x72464-0x724dc\n// +空表/全跳过 -1 0x724e0——单显示器下同值；多屏外点分歧=xuming §六.6/F4 §一#7\n// 已登记不捎带；官方 [frame+0x28] skip 位门依赖官方 0x38 步进 DisplayFrame\n// 布局，本仓 DisplayFrame=4 double 同构简化，维持）。\nint ScreenIndexForPoint(const std::vector<DisplayFrame> &frames, double x, double y) {\n  for (size_t i = 0; i < frames.size(); i++) {\n    const DisplayFrame &f = frames[i];\n    if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) return (int)i;\n  }\n  return 0;\n}\n}  // namespace ghost_geometry"},
 {"id":"K1b-GhostScreenIndexForPoint退役","count":1,
  "old":"static int GhostScreenIndexForPoint(double x, double y) {\n  // [I] 单显示器实测恒 0；geometry selftest 的 nearest 语义（无命中→主屏 0）\n  for (size_t i = 0; i < g_ghostFrames.size(); i++) {\n    const GhostFrame &f = g_ghostFrames[i];\n    if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) return (int)i;\n  }\n  return 0;\n}",
  "new":"// [b22-d2] GhostScreenIndexForPoint 退役——ghost_geometry::ScreenIndexForPoint\n//（上方 ghost_geometry 块）官方签名形承载；调用面 7 处改传 g_ghostFrames\n//（旧体内读全局=值面等价）。"},
 {"id":"K1c-调用面-AttachGroupToScreen","count":1,
  "old":"int idx = GhostScreenIndexForPoint(g.motion.pos.x, g.motion.pos.y);",
  "new":"int idx = ghost_geometry::ScreenIndexForPoint(g_ghostFrames, g.motion.pos.x, g.motion.pos.y);"},
 {"id":"K1d-调用面-RippleInternal","count":1,
  "old":"int idx = GhostScreenIndexForPoint(x, y);",
  "new":"int idx = ghost_geometry::ScreenIndexForPoint(g_ghostFrames, x, y);"},
 {"id":"K1e-调用面-xyz单站","count":1,
  "old":"g.screenIdx = GhostScreenIndexForPoint(x, y);",
  "new":"g.screenIdx = ghost_geometry::ScreenIndexForPoint(g_ghostFrames, x, y);"},
 {"id":"K1f-调用面-txty双站","count":2,
  "old":"g.screenIdx = GhostScreenIndexForPoint(tx, ty);",
  "new":"g.screenIdx = ghost_geometry::ScreenIndexForPoint(g_ghostFrames, tx, ty);"},
 {"id":"K1g-调用面-cxcy双站(含CABI)","count":2,
  "old":"int sidx = GhostScreenIndexForPoint(cx, cy);",
  "new":"int sidx = ghost_geometry::ScreenIndexForPoint(g_ghostFrames, cx, cy);"},
 {"id":"K2a-ClampPipBounds-名形收口+匿名ns开","count":1,
  "old":"static NSRect ClampPipBoundsToVisibleScreensCached(NSRect frame, const CGRect *bounds,\n                                                   uint32_t count) {",
  "new":"// [b22-d2] 官方名形收口：__ZN12_GLOBAL__N_130ClampPipBoundsToVisibleScreensE6CGRectRKNSt3__15arrayIS0_Lm32EEEm\n// @0x7aee8——Cached 异名退役+签名换形（const CGRect*+uint32 → const\n// array<CGRect,32>&+size_t=官方三参形）+匿名 ns 迁移（旧 __ZL36 static 形\n// 退役）；体内公式/门序逐行零改动（bounds 空指针门随引用形退役——调用面\n// 恒传成员数组，值面等价；count 钳 32 门=官方 0x7af54 csel #0x20 同值）。\nnamespace {\nstatic NSRect ClampPipBoundsToVisibleScreens(NSRect frame,\n                                             const std::array<CGRect, 32> &bounds,\n                                             size_t count) {"},
 {"id":"K2b-三连门空指针位退役","count":1,
  "old":"  if (CGRectIsNull(frame) || CGRectIsEmpty(frame) || bounds == nullptr || count == 0)",
  "new":"  if (CGRectIsNull(frame) || CGRectIsEmpty(frame) || count == 0)"},
 {"id":"K2c-计数钳形","count":1,
  "old":"  uint32_t n = count < 32 ? count : 32;  // [E] 0x7af54-0x7af5c csel #0x20",
  "new":"  size_t n = count < 32 ? count : 32;  // [E] 0x7af54-0x7af5c csel #0x20（size_t 换形=官方 m 参）"},
 {"id":"K2d-匿名ns闭","count":1,
  "old":"// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）\nstatic NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {",
  "new":"}  // namespace（[b22-d2] ClampPipBoundsToVisibleScreens 官方匿名 ns 形）\n// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）\nstatic NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {"},
 {"id":"K2e-调用面-几何发布站","count":1,
  "old":"  NSRect clamped = ClampPipBoundsToVisibleScreensCached(\n      NSMakeRect(nx, ny, rect.size.width, rect.size.height),\n      _interactionVisibleScreenBounds.data(), _interactionVisibleScreenCount);  // [E] 0x7bfe0",
  "new":"  NSRect clamped = ClampPipBoundsToVisibleScreens(\n      NSMakeRect(nx, ny, rect.size.width, rect.size.height),\n      _interactionVisibleScreenBounds, _interactionVisibleScreenCount);  // [E] 0x7bfe0"},
 {"id":"K2f-调用面-拖拽增量站","count":1,
  "old":"    f = ClampPipBoundsToVisibleScreensCached(f, _interactionVisibleScreenBounds.data(),\n                                             _interactionVisibleScreenCount);",
  "new":"    f = ClampPipBoundsToVisibleScreens(f, _interactionVisibleScreenBounds,\n                                       _interactionVisibleScreenCount);"},
 {"id":"K3a-ResolveVerifiedFallback-匿名ns开","count":1,
  "old":"// [S] 回取在途单例字节（官方 0xbc668 ldsetab/块尾 stlrb 清）。\nstatic std::atomic<uint8_t> g_verifiedFallbackInFlight{0};",
  "new":"namespace {  // [b22-d2] 官方 __ZN12_GLOBAL__N_141ResolveVerifiedFallbackSizeBeforeDeadline…\n// 匿名 ns 迁移收口（kuaizhao-batch14 §五让渡回收——旧 __ZL41 static 形\n// 内联消隐于 Execute 单点；used+noinline=官方 0x91b2c 独立 t 816B 同构）。\n// [S] 回取在途单例字节（官方 0xbc668 ldsetab/块尾 stlrb 清）。\nstatic std::atomic<uint8_t> g_verifiedFallbackInFlight{0};"},
 {"id":"K3b-定义used-noinline","count":1,
  "old":"static bool ResolveVerifiedFallbackSizeBeforeDeadline(\n    uint32_t windowId, pid_t pid, std::chrono::steady_clock::time_point deadline,\n    CGSize *outSize) {",
  "new":"__attribute__((used, noinline)) bool ResolveVerifiedFallbackSizeBeforeDeadline(\n    uint32_t windowId, pid_t pid, std::chrono::steady_clock::time_point deadline,\n    CGSize *outSize) {"},
 {"id":"K3c-匿名ns闭","count":1,
  "old":"  return resolved;\n}\nclass VerifiedPipStartWorker : public Napi::AsyncWorker {",
  "new":"  return resolved;\n}\n}  // namespace（[b22-d2] ResolveVerifiedFallbackSizeBeforeDeadline 官方匿名 ns 形）\nclass VerifiedPipStartWorker : public Napi::AsyncWorker {"},
 {"id":"K4-FlattenCursorArtPt-used发射","count":1,
  "old":"struct Vec2 { double x = 0, y = 0; };",
  "new":"struct Vec2 { double x = 0, y = 0; };\n// [b22-d2] 官方 __ZN12ghost_motion18FlattenCursorArtPtEPNSt3__16vectorINS_4Vec2ENS0_9allocatorIS2_EEEE\n// @0x721a8（T，548B）used 发射（官方二进制零调用点同形——b21-f3 B5/C10 先例，\n// 零调用方=零行为面）：8 段×12 采样三次贝塞尔平展——官方表@0xa51b8（48B/段\n// ={P0(2d),P2Δ(2d),P1Δ(2d)}，P1=P0+P1Δ/P2=下段 P0+本段 P2Δ——本会话 dd 解码\n// 实证与本仓 BuildGroupLayers 八段 CGPath 常量逐值同源（y 翻转 128-y 编码：\n// 表首段 P0=(55,30)=MoveTo(55,98) 翻转；段末点=(43,41)=(43,87) 翻转））→\n// B(t)=P0u³+P1·3tu²+P2·3t²u+P3t³（P3=下段 P0，系数链 0x722a4-0x722d8）→\n// +(−55,−30)（v6@0xa5180）→×0.328125（v7，21/64=UpdateGroupLayout 同源）→\n// push_back（首容 96 点预留 0x600B 分配 0x721f0-0x72200；null 出参门 0x721d0）。\n// 渲染消费面=BuildGroupLayers CGPath 直读常量（本仓既定承载，值面同源）。\n__attribute__((used)) void FlattenCursorArtPt(std::vector<Vec2> *pts) {\n  if (pts == nullptr) return;\n  static const double kArt[8][6] = {\n      {55, 30, 0, 0, -7, -2}, {43, 41, -1, -8, 0, 0},\n      {64, 98, 0, 0, 3, 8}, {77, 99, -4, 7, 0, 0},\n      {86, 79, 0, 0, 2, -4}, {95, 70, -4, 2, 0, 0},\n      {108, 63, 0, 0, 7, -4}, {107, 50, 7, 3, 0, 0}};\n  pts->reserve(96);\n  for (int seg = 0; seg < 8; seg++) {\n    const double *e = kArt[seg];\n    const double *eNext = kArt[(seg + 1) & 7];\n    const double p0x = e[0], p0y = e[1];\n    const double p1x = e[0] + e[4], p1y = e[1] + e[5];\n    const double p2x = eNext[0] + eNext[2], p2y = eNext[1] + eNext[3];\n    const double p3x = eNext[0], p3y = eNext[1];\n    for (int i = 0; i < 12; i++) {\n      const double t = (double)i / 12.0;\n      const double u = 1.0 - t;\n      Vec2 p;\n      p.x = (p0x * u * u * u + p1x * 3.0 * t * u * u + p2x * 3.0 * t * t * u +\n             p3x * t * t * t + (-55.0)) * 0.328125;\n      p.y = (p0y * u * u * u + p1y * 3.0 * t * u * u + p2y * 3.0 * t * t * u +\n             p3y * t * t * t + (-30.0)) * 0.328125;\n      pts->push_back(p);\n    }\n  }\n}"},
 {"id":"MK-尾部APPLIED标记","count":1,
  "old":"# ParseOptionalDimension）。证据链见 batches/b21-f3-emit-extract-batch21.md。",
  "new":"# ParseOptionalDimension）。证据链见 batches/b21-f3-emit-extract-batch21.md。\n\n# [D2B22-APPLIED] D2 零散收口域批（批次 22，2026-11-23）：merged 4 零名载体\n# used 发射（SessionFillAt/CopyPanelBoundsInQuartzCoordinates/ParseIntegerArgument/\n# ParseOptionalDimension）+shuru-maintu 4 分档施工（ResolvedBoolPromise 官方双\n# 副本形态/WaitForCursorNear used 发射/LegacyBackgroundInputRejected C 档提取+8\n# 包装改委托/ParseWindowTarget 名形收口）+kuaizhao-yield 4 分档施工\n#（ScreenIndexForPoint 签名形/ClampPipBoundsToVisibleScreens 换形+匿名 ns/\n# ResolveVerifiedFallbackSizeBeforeDeadline 匿名 ns+used,noinline/\n# FlattenCursorArtPt used 发射）。零值面改动（登记分歧维持）；生成器仅本批锚集，\n# 证据链见 batches/d2-mop-batch22.md。"}
]""")


def apply_or_check(path, ops, check_only, label):
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: {label} 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    n_ok = 0
    for i, op in enumerate(ops):
        old, new = op["old"], op["new"]
        expected = op.get("count", 1)
        cnt = text.count(old)
        if cnt != expected:
            print(f"ANCHOR-FAIL: {label} op {i} {op['id']} count={cnt} != {expected}")
            sys.exit(2)
        text = text.replace(old, new)  # count==1 时等价 replace-once；count>1 全量换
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
    t = open(gen, encoding="utf-8").read() if os.path.isfile(gen) else ""
    if t.count(SENTINEL) >= 1:
        print(f"gen 已应用（检测到 {SENTINEL} 标记）")
        sys.exit(0 if check_only else 3)
    n1 = apply_or_check(gen, OPS_META, check_only, "gen")
    if check_only:
        print(f"check OK: gen {n1}/{len(OPS_META)} ops 按序全命中")
    else:
        print(f"applied gen {n1}/{len(OPS_META)} ops（d2 零散收口域批）")


if __name__ == "__main__":
    main()
