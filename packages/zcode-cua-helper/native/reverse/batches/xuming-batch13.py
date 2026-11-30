#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""xuming-batch13 —— 续名收敛域补丁（批次 13，2026-11-21）

执行：续名收敛专员。使命=把「我方功能在位但符号名/命名空间/形参形态不同」的
异名等价承载改为官方 ax_native.node 的 nm 符号形态（官方基准 3.19.1，
/Applications/ZCode.app/.../ax_native.node，1,088,928B 只读取证）。
零行为改变纪律：只改名/挪命名空间/机械形参形态/按官方拆分形态抽函数，不动
逻辑体；形参源迁移的等价性证明逐项见 batches/xuming-batch13.md。

用法：
  python3 xuming-batch13.py <TARGET>          # 应用（TARGET=generate-mac-rebuilt.py）
  python3 xuming-batch13.py <TARGET> --check  # 只验锚

退出码：0=应用成功/--check 全过/已应用且新形态全在；2=锚破坏或计数不符；
3=未用（保留段）；已应用判定走标记检查。
"""

import sys

# ---------------------------------------------------------------------------
# 键序数据（[S] 官方 Init@0x2f44/RegisterBackgroundInput@0x52a04/
# RegisterGhostCursor@0x6d188/RegisterPip@0x8dbcc 反汇编 cstring 序 +
# [E] 双 addon Object.keys dump 序双证一致；LIVE 门位=Init 0x41c8 /
# RegisterPip 0x8e270）。
# ---------------------------------------------------------------------------

INIT_INLINE_KEYS = [
    "isTrusted", "probeAccessibility", "probeAccessibilityStatus", "getPeerCredentials",
    "verifyProcessCodeSignature", "verifyProcessCodeSignatureWithAuditToken",
    "parentProcessPid", "responsibleProcessPid", "peerCodeSigningSummary", "promptTrust",
    "listApplications", "applicationInfo", "applicationIconPngAsync",
    "screenCaptureProbeWindows", "inspectPngContent", "listWindows", "captureApp",
    "captureAppAsync", "captureAppDiagnostic", "ackCaptureEpoch", "releaseCaptureEpoch",
    "readElement", "elementAtPoint", "policyIdentityAtPoint", "clickElementAtPoint",
    "preventActivation", "reenableActivation", "isFocusStealPrevented",
    "openApplicationInBackground", "openApplicationInBackgroundAsync",
    "activateApplication", "activateWindow", "activateAppFrameSurface",
    "terminateApplicationVerified", "performAction", "setValue", "setFocused",
    "selectText", "getWindowId", "captureWindowImage", "captureWindowImageVerified",
    "captureWindowImageVerifiedAsync",
    # ↑ 官方 LIVE 门（Init 0x41c8）在此位注册 projectFrameContentForTest（生成器内联）
    "typeTextToPid", "pressKeyToPid", "holdKeyToPid", "typeTextToPidVerified",
    "pressKeyToPidVerified", "holdKeyToPidVerified", "screenCaptureStatus",
    "requestScreenCaptureAccess", "readTccDbGranted", "displays", "cursorPoint",
    "clickAtPoint", "moveTo", "scrollAt", "drag", "dragAsync", "mouseDown", "mouseUp",
    "moveToPid", "scrollToPid", "dragToPid", "mouseDownToPid", "mouseUpToPid",
    "typeTextGlobal", "pressKeyGlobal", "pasteboardBeginProvidedPaste",
    "pasteboardAwaitProvidedRead", "pasteboardMarkProvidedPasteDispatched",
    "pasteboardFinishProvidedPaste", "holdKeyGlobal", "holdKeyGlobalAsync",
    "cancelInputHoldsForSession", "cancelPendingInputHolds", "keyDownGlobal",
    "keyUpGlobal",
]
REGISTER_BGI_KEYS = [
    "setCpsActivationDisabled", "beginBackgroundWindowInput",
    "beginBackgroundWindowInputDetailed", "endBackgroundWindowInput", "clickToWindow",
    "moveToWindow", "scrollToWindow", "dragToWindow", "mouseDownToWindow",
    "mouseUpToWindow", "beginBackgroundWindowInputDetailedAsync",
    "endBackgroundWindowInputAsync", "endBackgroundWindowInputDetailedAsync",
    "clickToWindowAsync", "moveToWindowAsync", "scrollToWindowAsync",
    "dragToWindowAsync", "mouseDownToWindowDetailedAsync", "mouseUpToWindowAsync",
]
REGISTER_GC_KEYS = [
    "ghostInit", "ghostShow", "ghostMove", "ghostMoveTarget", "ghostClickRipple",
    "ghostHide", "ghostState", "ghostRenderPng", "ghostSetEnabled", "ghostSetCapture",
    "ghostSetControllerStatus", "ghostBeginAction", "ghostEndAction",
    "ghostShowFocusRect", "ghostBeginActionWithTitle", "ghostSetRequestSession",
    "ghostSetMultiCursorEnabled", "ghostSessionTurnEnd", "ghostRemoveSession",
    "ghostPaletteSelftest", "ghostMotionSelftest", "ghostGeometrySelftest",
]
REGISTER_PIP_KEYS = [
    "pipStart", "pipStartVerified", "pipStartVerifiedAsync",
    "pipStartVerifiedCompositeAsync", "pipStop", "pipDismiss", "pipIsRunning",
    "pipStopTarget", "pipGetLeadTarget", "pipStackCount", "pipSetActiveGroup",
    "pipBeginTurn", "pipTaskCompleted", "pipFreezeGroup", "pipIsInteractionReady",
]
# [E] 官方 LIVE=1 Object.keys 实证：RegisterPip = 15 键 + LIVE 门 15 键 + 尾 3 键
# （反汇编 cstring 线性序把门块读作「18 基线后」——以 [E] 键序为准）。
REGISTER_PIP_TAIL_KEYS = [
    "pipIsDismissed", "pipClearDismissed", "pipSetEnabled",
]
REGISTER_PIP_LIVE_KEYS = [
    "pipGetWindowBounds", "pipSetLiveLegacyCaptureDelay",
    "pipGetLiveLegacyCaptureDiagnostics", "pipGetStackTargets",
    "pipStartInteractionTestPanel", "pipMoveInteractionTestPanelToPoint",
    "pipSampleInteractionOwnershipAtPoint", "pipVerifyInitialHitSurface",
    "pipEvaluateDoubleClickActivation", "pipSimulateUserInputDisableReleaseRace",
    "pipSimulateSyntheticAdmissionTimeoutFencing",
    "pipSimulateSyntheticReservationInterleaving",
    "pipSimulateForeignContinuationPassThrough",
    "pipSimulatePersistentCaptureFailures", "pipSimulateTimeoutDrainRecovery",
]


def _pylist(var, keys):
    return var + " = [\n" + "".join('    "%s",\n' % k for k in keys) + "]\n"


def _emit_reg_fn_body():
    out = []
    out.append("def _emit_reg_fn(cpp_name, keys, live_keys, comment, tail_keys=None):")
    out.append("    parts.append('// —— xuming-batch13：官方 %s（T 符号）注册 helper ——' % cpp_name)")
    out.append("    parts.append(comment)")
    out.append("    parts.append('void %s(Napi::Object exports) {' % cpp_name)")
    out.append("    parts.append('  Napi::Env env = exports.Env();')")
    out.append("    for n in keys:")
    out.append("        parts.append(f'  exports.Set(\"{n}\", Napi::Function::New(env, {c_ident(n)}, \"{n}\"));')")
    out.append("    if live_keys:")
    out.append("        parts.append('  // [S][E] 官方 LIVE 门（RegisterPip 0x8e270）：15 基线键后追加 15 live 键再尾 3 键（[E] LIVE=1 Object.keys 实证）')")
    out.append("        parts.append('  if (PipLiveNativeTestHooksEnabled()) {')")
    out.append("        for n in live_keys:")
    out.append("            parts.append(f'    exports.Set(\"{n}\", Napi::Function::New(env, {c_ident(n)}, \"{n}\"));')")
    out.append("        parts.append('  }')")
    out.append("    for n in (tail_keys or []):")
    out.append("        parts.append(f'  exports.Set(\"{n}\", Napi::Function::New(env, {c_ident(n)}, \"{n}\"));')")
    out.append("    parts.append('}')")
    out.append("    parts.append('')")
    return "\n".join(out)


def _build_new_init_block():
    L = []
    L.append("# —— xuming-batch13：官方注册面拆分形态 + 导出键插入序（[S] 官方 Init@0x2f44")
    L.append("# 内联 77 键 + 尾三调用 RegisterBackgroundInput(bl 0x5258)/RegisterGhostCursor")
    L.append("# (bl 0x5264)/RegisterPip(bl 0x5270)；键序=反汇编 cstring 序与 [E] Object.keys")
    L.append("# dump 序双证一致；LIVE 门位=官方 Init 0x41c8（captureWindowImageVerifiedAsync")
    L.append("# 之后、typeTextToPid 之前注册 projectFrameContentForTest）；RegisterPip LIVE")
    L.append("# 门 0x8e270（18 基线键后 15 键）。旧行为差：旧我方按 NAMES 字典序注册（键序")
    L.append("# 可观测面与官方不符），本批按官方序收口。——")
    L.append(_pylist("INIT_INLINE_KEYS", INIT_INLINE_KEYS))
    L.append(_pylist("REGISTER_BGI_KEYS", REGISTER_BGI_KEYS))
    L.append(_pylist("REGISTER_GC_KEYS", REGISTER_GC_KEYS))
    L.append(_pylist("REGISTER_PIP_KEYS", REGISTER_PIP_KEYS))
    L.append(_pylist("REGISTER_PIP_TAIL_KEYS", REGISTER_PIP_TAIL_KEYS))
    L.append(_pylist("REGISTER_PIP_LIVE_KEYS", REGISTER_PIP_LIVE_KEYS))
    L.append(_emit_reg_fn_body())
    L.append('')
    L.append('_emit_reg_fn("RegisterBackgroundInput", REGISTER_BGI_KEYS, None,')
    L.append('    "// [S] 官方 RegisterBackgroundInput@0x52a04（Init 0x5258 调用；setCpsActivationDisabled 起头 19 键，反汇编 cstring 序逐键）。")')
    L.append('_emit_reg_fn("RegisterGhostCursor", REGISTER_GC_KEYS, None,')
    L.append('    "// [S] 官方 RegisterGhostCursor@0x6d188（Init 0x5264 调用；22 键）。")')
    L.append('_emit_reg_fn("RegisterPip", REGISTER_PIP_KEYS, REGISTER_PIP_LIVE_KEYS,')
    L.append('    "// [S] 官方 RegisterPip@0x8dbcc（Init 0x5270 调用；15 基线键 + LIVE 门 15 键 + 尾 3 键）。",')
    L.append('    REGISTER_PIP_TAIL_KEYS)')
    L.append('parts.append("Napi::Object Init(Napi::Env env, Napi::Object exports) {")')
    L.append("parts.append('  // [S][E] misc-review 批：ZCODE_CUA_CURSOR_OVERLAY ∈ {\"1\",\"true\",\"on\"}（忽略大小写）')")
    L.append("parts.append('  // 预置 ghost enabled（GhostCursorOverlayEnabled@0x5d324 读点；官方探针')")
    L.append("parts.append('  // ghostInit 前 ghostState().enabled 即真）。')")
    L.append("parts.append('  g_ghostEnabled = AxEnvFlag(\"ZCODE_CUA_CURSOR_OVERLAY\");')")
    L.append('_LIVE_AT = INIT_INLINE_KEYS.index("captureWindowImageVerifiedAsync") + 1')
    L.append('# cursorPoint 双重载（NAPI 形 + 官方无参 CGPoint 重载=本批 J2）注册需显式定型')
    L.append('_FN_CAST = {"cursorPoint": "static_cast<Napi::Value (*)(const Napi::CallbackInfo &)>(&CursorPoint)"}')
    L.append("for _i, n in enumerate(INIT_INLINE_KEYS):")
    L.append("    if _i == _LIVE_AT:")
    L.append("        # [S] 官方 LIVE 门（Init 0x41c8）：projectFrameContentForTest 单键位")
    L.append("        parts.append('  if (PipLiveNativeTestHooksEnabled()) {')")
    L.append("        parts.append('    exports.Set(\"projectFrameContentForTest\", Napi::Function::New(env, static_cast<Napi::Value (*)(const Napi::CallbackInfo &)>(&ProjectFrameContentForTest), \"projectFrameContentForTest\"));')")
    L.append("        parts.append('  }')")
    L.append("    parts.append(f'  exports.Set(\"{n}\", Napi::Function::New(env, {_FN_CAST.get(n, c_ident(n))}, \"{n}\"));')")
    L.append('parts.append("  RegisterBackgroundInput(exports);")')
    L.append('parts.append("  RegisterGhostCursor(exports);")')
    L.append('parts.append("  RegisterPip(exports);")')
    L.append('parts.append("  return exports;\\n}\\n\\nNODE_API_MODULE(ax_native, Init)")')
    return "\n".join(L) + "\n"


NEW_INIT_BLOCK_PY = _build_new_init_block()

OLD_INIT_BLOCK = '''parts.append("Napi::Object Init(Napi::Env env, Napi::Object exports) {")
parts.append('  // [S][E] misc-review 批：ZCODE_CUA_CURSOR_OVERLAY ∈ {"1","true","on"}（忽略大小写）')
parts.append('  // 预置 ghost enabled（GhostCursorOverlayEnabled@0x5d324 读点；官方探针')
parts.append('  // ghostInit 前 ghostState().enabled 即真）。')
parts.append('  g_ghostEnabled = AxEnvFlag("ZCODE_CUA_CURSOR_OVERLAY");')
for n in NAMES:
    parts.append(f'  exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')
# —— PiP 委托与测试钩子域（批次 pip-test-hooks）：ZCODE_CUA_LIVE_NATIVE=="1" 门下
# 注册本域 8 钩子（[E] 官方 RegisterPip 0x8e270-0x8e290 + Init 0x41c8-0x42f8；
# 基线 136 导出面不变——官方默认探针 136=136 一致）。live 块其余 8 名
# （pipGetWindowBounds/pipSetLiveLegacyCaptureDelay/pipGetLiveLegacyCaptureDiagnostics/
# pipGetStackTargets/pipMoveInteractionTestPanelToPoint/pipSampleInteractionOwnershipAtPoint/
# pipVerifyInitialHitSurface/pipEvaluateDoubleClickActivation）属 A-M/诊断域，
# 由对应批次在同一门内追加（对接锚）。——
PIP_TEST_HOOKS = [
    "pipStartInteractionTestPanel",
    "pipSimulateUserInputDisableReleaseRace",
    "pipSimulateSyntheticAdmissionTimeoutFencing",
    "pipSimulateSyntheticReservationInterleaving",
    "pipSimulateForeignContinuationPassThrough",
    "pipSimulatePersistentCaptureFailures",
    "pipSimulateTimeoutDrainRecovery",
    "projectFrameContentForTest",
]
parts.append(
    "  // [S] ZCODE_CUA_LIVE_NATIVE==\\"1\\" 测试钩子门（官方 RegisterPip 0x8e270 +\\n"
    "  // Init 0x41c8 [E]；基线 136 不变）——pip-test-hooks 批次\\n"
    "  if (PipLiveNativeTestHooksEnabled()) {")
for _h in PIP_TEST_HOOKS:
    parts.append(
        f'    exports.Set("{_h}", Napi::Function::New(env, {c_ident(_h)}, "{_h}"));')  # C1SYM12
# —— misc-review 批：同一门内追加其余 8 个 A-M/诊断域钩子（c_ident→P5a 桩实现；
# [E] 官方 LIVE_NATIVE=1 导出 136→152=136+8+8）——
for n in LIVE_NAMES:
    parts.append(f'    exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')
parts.append("  }")
parts.append("  return exports;\\n}\\n\\nNODE_API_MODULE(ax_native, Init)")'''

# ---------------------------------------------------------------------------
# literal 锚替换 ops：(tag, old, new)——old 在 pristine 基线必须唯一命中。
# ---------------------------------------------------------------------------
OPS = []


def op(tag, old, new):
    OPS.append((tag, old, new))


# ===== A. DroraBackgroundInputWorker → BackgroundInputWorker（官方全 local
#           t/s——nm 取证 5 方法 t + vtable s 全内部链接，双 addon 同进程无冲突）=====
op("A1-类定义", "class DroraBackgroundInputWorker : public Napi::AsyncWorker {",
   "class BackgroundInputWorker : public Napi::AsyncWorker {  // xuming-batch13：官方 (anonymous namespace)::BackgroundInputWorker 形态（nm 全 local t/s，双 addon 同进程无链接冲突）")
op("A2-ctor名", "  DroraBackgroundInputWorker(Napi::Env env, DroraBgInputOp op,",
   "  BackgroundInputWorker(Napi::Env env, DroraBgInputOp op,")
op("A3-worker指针", "DroraBackgroundInputWorker *worker =",
   "BackgroundInputWorker *worker =")
op("A4-new实参", "new (std::nothrow) DroraBackgroundInputWorker(env, op, req);",
   "new (std::nothrow) BackgroundInputWorker(env, op, req);")

# ===== B. Ghost 簇：sessionKey 字段 + 组内自取键官方签名 =====
op("B1-sessionKey字段", """  uint64_t createSeq = 0;
  // [批次 a4-ghost-batch10] 活动租约态（官方 GhostGroup 逐字段）：""",
   """  uint64_t createSeq = 0;
  // [xuming-batch13] 官方组内 sessionKey（建组 0x1a8 清零族+sessionKey assign——
  // BuildGroupLayers/GroupStrokeColor/RebuildGroupBadge/GhostClickRippleInternal/
  // BeginTrackedFeedback 官方形态均组内自取键，本批补字段；GhostGroupsGet 建组时
  // 写入=map 键，既有调用点逐点核对键等价——md §B）。
  std::string sessionKey;
  // [批次 a4-ghost-batch10] 活动租约态（官方 GhostGroup 逐字段）：""")
op("B2-GroupsGet写入", """    it = g_ghostGroups.emplace(key, GhostGroup()).first;
    it->second.createSeq = ++g_ghostGroupSeq;
  }""",
   """    it = g_ghostGroups.emplace(key, GhostGroup()).first;
    it->second.createSeq = ++g_ghostGroupSeq;
    it->second.sessionKey = key;  // xuming-batch13：官方建组 sessionKey assign
  }""")
op("B3-FindGroup+GFES", """static GhostGroup *GhostGroupForRequest() { return &GhostGroupsGet(GhostRequestSessionKey()); }
// [S] GroupForExplicitSession@0x60cc8 全量：EnsureGhostInit → 空/"default" 尾跳
// GroupForRequest（0x60d34 memcmp "default"）→ deny 名单命中 → NULL → groups 按
// 名找（0x60fcc 线性 memcmp）→ 未命中建组（0x1a8 清零族+sessionKey assign+
// multi(+0x18)=1+BuildGroupLayers+入表）。map 承载：创建面按 beginAction [E]
// 形态补 multi/会话色（官方 +0x18=1 即 multi 位 [I]）。
static GhostGroup *GhostGroupForExplicitSession(const char *session) {
  EnsureGhostInit();
  if (session == nullptr || session[0] == '\\0' || strcmp(session, "default") == 0)
    return GhostGroupForRequest();
  for (const std::string &s : g_ghostRemovedSessions) {
    if (s == session) return nullptr;
  }
  auto it = g_ghostGroups.find(session);
  if (it != g_ghostGroups.end()) return &it->second;
  const bool existed = g_ghostGroups.count(session) > 0;
  GhostGroup &g = GhostGroupsGet(session);""",
   """// [xuming-batch13] 官方 FindGroup(string const&)@0x5ddac（find-only：命中返组
// 指针/未命中 nullptr；官方 0x60fcc 线性 memcmp 名找步的 map 承载；消费点=
// GroupForExplicitSession 名找步+beginAction impl existed 判定）。
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义（C1SYM12 同款）
static GhostGroup *FindGroup(const std::string &key) {
  auto it = g_ghostGroups.find(key);
  return it == g_ghostGroups.end() ? nullptr : &it->second;
}
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义
static GhostGroup *GroupForRequest() { return &GhostGroupsGet(GhostRequestSessionKey()); }
// [S] GroupForExplicitSession@0x60cc8 全量：EnsureGhostInit → 空/"default" 尾跳
// GroupForRequest（0x60d34 memcmp "default"）→ deny 名单命中 → NULL → groups 按
// 名找（FindGroup 承载官方 0x60fcc 名找步）→ 未命中建组（0x1a8 清零族+
// sessionKey assign+multi(+0x18)=1+BuildGroupLayers+入表）。map 承载：创建面按
// beginAction [E] 形态补 multi/会话色（官方 +0x18=1 即 multi 位 [I]）。
static GhostGroup *GroupForExplicitSession(const char *session) {
  EnsureGhostInit();
  if (session == nullptr || session[0] == '\\0' || strcmp(session, "default") == 0)
    return GroupForRequest();
  for (const std::string &s : g_ghostRemovedSessions) {
    if (s == session) return nullptr;
  }
  GhostGroup *existing = FindGroup(session);
  if (existing != nullptr) return existing;
  GhostGroup &g = GhostGroupsGet(session);
  const bool existed = false;  // xuming-batch13：FindGroup 早退后未命中 ⇒ 恒 false（旧 count==0 同值）""")
op("B4-BuildGroupLayers定义",
   "static void GhostBuildGroupLayers(const std::string &key, GhostGroup &g) {\n  if (g.groupLayer != nil) return;\n  @autoreleasepool {\n    double fill[3];\n    GhostFillRgbForKey(g.multi, key, fill);",
   "static void BuildGroupLayers(GhostGroup &g) {  // xuming-batch13：官方 BuildGroupLayers(GhostGroup&)@0x5df7c——键组内自取（g.sessionKey=map 键，值面不变）\n  if (g.groupLayer != nil) return;\n  @autoreleasepool {\n    double fill[3];\n    GhostFillRgbForKey(g.multi, g.sessionKey, fill);")
op("B5-GroupStrokeColor定义", """static NSColor *GhostGroupStrokeColor(const GhostGroup &g, const std::string &key,
                                       double alpha) {
  // [S] GroupStrokeColor 0x6259c：multi → SessionFillForId→SessionStrokeForFill
  // (r,g,b)/255；非 multi → 字面 (0.12, 0.55, 1.0)（0x3fbeb851…/0x3fe19999…/1.0）。
  if (g.multi) {
    int rgb[3];
    SessionFillRgbForId(key, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）""",
   """static NSColor *GroupStrokeColor(const GhostGroup &g,
                                  double alpha) {  // xuming-batch13：官方 GroupStrokeColor(GhostGroup const&, double)@0x6259c——键组内自取
  // [S] GroupStrokeColor 0x6259c：multi → SessionFillForId→SessionStrokeForFill
  // (r,g,b)/255；非 multi → 字面 (0.12, 0.55, 1.0)（0x3fbeb851…/0x3fe19999…/1.0）。
  if (g.multi) {
    int rgb[3];
    SessionFillRgbForId(g.sessionKey, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）""")
op("B6-Ripple定义", """static void GhostClickRippleInternal(const std::string &key, GhostGroup &g,
                                     double x, double y) {
  if (g_ghostScreens.empty()) return;""",
   """static void GhostClickRippleInternal(GhostGroup *gp, double x,
                                     double y) {  // xuming-batch13：官方 GhostClickRippleInternal(GhostGroup*, double, double)@0x5f83c 指针形态——键组内自取
  if (gp == nullptr || g_ghostScreens.empty()) return;
  GhostGroup &g = *gp;""")
op("B7-Ripple内Stroke", "    NSColor *stroke = GhostGroupStrokeColor(g, key, 0.8);",
   "    NSColor *stroke = GroupStrokeColor(g, 0.8);")
op("B8-Badge定义", "static void GhostRebuildGroupBadge(const std::string &key, GhostGroup &g) {",
   "__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义（C1SYM12 同款）；官方 RebuildGroupBadge(GhostGroup&)@0x5f07c——键组内自取\nstatic void RebuildGroupBadge(GhostGroup &g) {\n  const std::string &key = g.sessionKey;")
op("B9-BeginTrackedFeedback定义", """static void GhostBeginTrackedFeedbackImpl(const std::string &key, GhostGroup &g,
                                          double x, double y, const GhostTarget &t,
                                          bool ripple) {""",
   """static void BeginTrackedFeedback(GhostGroup &g,
                                 double x, double y, const GhostTarget &t,
                                 bool ripple) {  // xuming-batch13：官方 BeginTrackedFeedback(GhostGroup&,double,double,GhostTarget const&,bool)@0x6071c——键组内自取（体内键仅涟漪调用用，H9 已改组指针形）""")

# ===== C. Pump/泵/Hide/Ensure 族纯改名 =====
op("C1-PumpNSRunLoop", """static void GhostPumpNSRunLoop() {
  @autoreleasepool {""",
   """static void PumpNSRunLoop(uv_prepare_t *) {  // xuming-batch13：官方 PumpNSRunLoop(uv_prepare_s*)@0x6dd04（uv_prepare 回调面）
  @autoreleasepool {""")
op("C2-prepare回调", "  uv_prepare_start(&g_ghostPrepare, [](uv_prepare_t *) { GhostPumpNSRunLoop(); });",
   "  uv_prepare_start(&g_ghostPrepare, PumpNSRunLoop);  // xuming-batch13：官方直接回调形态")
op("C3-EnsureAppKitPump定义", "static void GhostEnsureAppKitPump() {",
   "__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义；官方 EnsureAppKitPump()@0x5cefc\nstatic void EnsureAppKitPump() {")
op("C4-EnsureAppKitPump调用", "  GhostEnsureAppKitPump();  // [S] 0x5ee18：EnsureGhostInit 尾部挂 AppKit 泵",
   "  EnsureAppKitPump();  // [S] 0x5ee18：EnsureGhostInit 尾部挂 AppKit 泵")
op("C5-HideGroup定义", "static void GhostRenderHideGroup(GhostGroup &g, bool alsoOrderOut) {",
   "static void HideGroup(GhostGroup &g, bool alsoOrderOut) {  // xuming-batch13：官方 HideGroup(GhostGroup&, bool)@0x62cac")
op("C6-StartAppKitPumpTimer定义", "static void GhostStartPumpTimerCached() {",
   "__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 StartAppKitPumpTimer()@0x6fc94 无参形态（env 版 GhostStartPumpTimer 保留为本仓内部承载）\nstatic void StartAppKitPumpTimer() {  // xuming-batch13：官方 StartAppKitPumpTimer()@0x6fc94 无参形态（env 版 GhostStartPumpTimer 保留为本仓内部承载）")

# ===== D. TrySyncFirstCheck 官方形态（非 const 组引用）=====
op("D1-TrySync定义",
   "static bool GhostTrySyncFirstCheck(const GhostGroup &g, const GhostTarget &t) {\n  if (t.flags < 2) return true;",
   "static bool TrySyncFirstCheck(GhostGroup &g, const GhostTarget &t) {  // xuming-batch13：官方 TrySyncFirstCheck(GhostGroup&, GhostTarget const&)@0x6ebb0（非 const 组引用）\n  if (t.flags < 2) return true;")
op("D2-TrySync兼容入口", """static bool GhostTrySyncFirstCheck(const GhostGroup &g, uint32_t targetFlags) {
  if (targetFlags < 2) return true;
  GhostTarget t =
      g.target.flags == targetFlags ? g.target : GhostTarget{targetFlags, 0, 0};
  return GhostTrySyncFirstCheck(g, t);
}""",
   """static bool GhostTrySyncFirstCheck(const GhostGroup &g, uint32_t targetFlags) {
  if (targetFlags < 2) return true;
  GhostTarget t =
      g.target.flags == targetFlags ? g.target : GhostTarget{targetFlags, 0, 0};
  return TrySyncFirstCheck(const_cast<GhostGroup &>(g), t);  // xuming-batch13：flags 兼容入口（本仓内部承载，官方无此形）
}""")
op("D3-BTF调用", "  const bool visible = fresh ? GhostTrySyncFirstCheck(g, t) : g.probeSynced;",
   "  const bool visible = fresh ? TrySyncFirstCheck(g, t) : g.probeSynced;")

# ===== E. ScheduleVisibilityProbe 改名 =====
op("E1-前向声明", "static void GhostScheduleVisibilityProbe();",
   "static void ScheduleVisibilityProbe();  // xuming-batch13：官方 ScheduleVisibilityProbe()@0x6ef34")
op("E2-定义", "static void GhostScheduleVisibilityProbe() {",
   "static void ScheduleVisibilityProbe() {  // xuming-batch13：官方形态")

# ===== F. RenewActivityLease 官方形态（单参，组内读 flags）=====
op("F2-定义",
   "static void RenewActivityLeaseCached(GhostGroup &g, uint32_t targetFlags) {\n  if (!g.firstCheckSynced) {",
   "__attribute__((used))  // xuming-batch13：官方 RenewActivityLease(GhostGroup&)@0x5eeb4 单参形态（防内联消除）；flags 组内自取等价证明见 md §F\nstatic void RenewActivityLease(GhostGroup &g) {\n  const uint32_t targetFlags = g.target.flags;  // xuming-batch13：官方组内自取\n  if (!g.firstCheckSynced) {")
op("F3-前向声明", "static void RenewActivityLeaseCached(GhostGroup &g, uint32_t targetFlags);",
   "static void RenewActivityLease(GhostGroup &g);")
op("F4-BFT尾调用", "  RenewActivityLeaseCached(g, t.flags);",
   "  RenewActivityLease(g);  // xuming-batch13：t.flags==g.target.flags（fresh 已 assign/sameTarget 相等——md §F.1）")

# ===== G. begin_action_session_impl 提取 + beginAction 包装瘦身 =====
op("G1-impl头", """Napi::Value GhostBeginAction(const Napi::CallbackInfo &info) {
  // [E] ≥2 参且 arg0 数字、arg1 字符串或数字 → true（("s")/("a","b")→false；(0,5)/(1,2,3)
  // →true，多余参忽略）；组仅在 enabled 且 arg1 为字符串时创建（数字 arg1 → true 零副作用，
  // parity 实测官方不建组；未 enabled 同样零副作用——r7/r8/r10 三态门控）。
  if (info.Length() < 2 || !IsArgNumber(info, 0) ||
      (!IsArgString(info, 1) && !IsArgNumber(info, 1)))
    return Napi::Boolean::New(info.Env(), false);
  if (g_ghostEnabled && IsArgString(info, 1)) {
    std::string session = info[1].As<Napi::String>().Utf8Value();
    bool wasReady = g_ghostReady;
    EnsureGhostInit();  // [E] r10 beginEn：init 副作用齐全（gen+1/frames/默认组）""",
   """// [S] 官方 _ghost_cursor_begin_action_session_impl@0x5d688（C 符号；w0=kind、
// x1=session 串（0x5d6dc strlen）、x2=title 串（0x5dbc8 cbz 空门→0x5dbe0
// SanitizeBadgeText）；GhostCursorOverlayEnabled 门（0x5d6b4）→ 组建/复用
// （0x5d79c 名找）→ RenewActivityLease（0x5dbc4）→ badge → kind 分派
// （0x5db6c-0x5db78 cinc：arg0==1?kind1:kind2）。官方 NAPI GhostBeginAction
// 0x660e4 尾调本 impl。本仓原内联于包装（C1 §四 4a 合并形态登记），本批按
// 官方拆分形态抽出；T 导出面维持 host-model 分歧（B1 §六.5），static t 形
// 承载（符号名收敛，不新增动态导出）。kind 参保持本仓 double 位面（官方 w0
// int 截断位面——非整数 arg0 的边缘位面差登记 md §G）。
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义
static void ghost_cursor_begin_action_session_impl(double kind, const char *sessionC,
                                                   const char *title) {
  if (!g_ghostEnabled || sessionC == nullptr)
    return;  // 官方 enabled 门（0x5d6b4）+ 非串参零副作用（[E] r7/r8 三态门控）
  {
    std::string session(sessionC);
    bool wasReady = g_ghostReady;
    EnsureGhostInit();  // [E] r10 beginEn：init 副作用齐全（gen+1/frames/默认组）""")
op("G2-impl找组", "    bool existed = g_ghostGroups.count(session) > 0;  // Get 会建组，先判定",
   "    bool existed = FindGroup(session) != nullptr;  // xuming-batch13：官方 0x5d79c 名找步（FindGroup 承载）")
op("G3-impl建层",
   "    GhostBuildGroupLayers(session, g);  // [S] 建组即建层（幂等；ApplyGroupAlpha 显示路径）",
   "    BuildGroupLayers(g);  // [S] 建组即建层（幂等；ApplyGroupAlpha 显示路径）")
op("G4-impl尾+包装", """    RenewActivityLease(info.Env(), g, 0);
    if (IsArgString(info, 2)) {
      std::string t = SanitizeBadgeText(info[2].As<Napi::String>().Utf8Value().c_str());
      if (t != g.badgeText) {
        g.badgeText = t;
        GhostRebuildGroupBadge(session, g);
        UpdateGroupLayout(g);
      }
    }
    double arg0 = info[0].As<Napi::Number>().DoubleValue();
    g.actionKind = (arg0 == 1.0) ? 1 : 2;  // [S] 0x5db6c-0x5db78 cinc
    if (g.actionKind == 1) {
      double px = g.motion.hasPos ? g.motion.pos.x : 0.0;
      double py = g.motion.hasPos ? g.motion.pos.y : 0.0;
      GhostClickRippleInternal(session, g, px, py);
    } else {
      GhostAddKeyPulse(g);
    }
  }
  return Napi::Boolean::New(info.Env(), true);
}""",
   """    RenewActivityLease(g);  // xuming-batch13：官方单参形态（beginAction 路径 !firstCheckSynced ⇒ target.flags==0 与旧显式 0 参等价——md §F.2）
    if (title != nullptr) {
      std::string t = SanitizeBadgeText(title);
      if (t != g.badgeText) {
        g.badgeText = t;
        RebuildGroupBadge(g);
        UpdateGroupLayout(g);
      }
    }
    g.actionKind = (kind == 1.0) ? 1 : 2;  // [S] 0x5db6c-0x5db78 cinc
    if (g.actionKind == 1) {
      double px = g.motion.hasPos ? g.motion.pos.x : 0.0;
      double py = g.motion.hasPos ? g.motion.pos.y : 0.0;
      GhostClickRippleInternal(&g, px, py);
    } else {
      GhostAddKeyPulse(g);
    }
  }
}

Napi::Value GhostBeginAction(const Napi::CallbackInfo &info) {
  // [E] ≥2 参且 arg0 数字、arg1 字符串或数字 → true（("s")/("a","b")→false；(0,5)/(1,2,3)
  // →true，多余参忽略）；组仅在 enabled 且 arg1 为字符串时创建（数字 arg1 → true 零副作用，
  // parity 实测官方不建组；未 enabled 同样零副作用——r7/r8/r10 三态门控）。
  // xuming-batch13：内联块按官方拆出 ghost_cursor_begin_action_session_impl
  // （官方 0x660e4 尾调形态）；包装只留参数门+尾调。
  if (info.Length() < 2 || !IsArgNumber(info, 0) ||
      (!IsArgString(info, 1) && !IsArgNumber(info, 1)))
    return Napi::Boolean::New(info.Env(), false);
  std::string session, titleStr;
  const char *sessionC = nullptr, *titleC = nullptr;
  if (IsArgString(info, 1)) {
    session = info[1].As<Napi::String>().Utf8Value();
    sessionC = session.c_str();
  }
  if (IsArgString(info, 2)) {
    titleStr = info[2].As<Napi::String>().Utf8Value();
    titleC = titleStr.c_str();
  }
  ghost_cursor_begin_action_session_impl(
      info[0].As<Napi::Number>().DoubleValue(), sessionC, titleC);
  return Napi::Boolean::New(info.Env(), true);
}""")

# ===== H. Ghost 簇调用点 =====
op("H1-GFES建层", "  GhostBuildGroupLayers(session, g);\n  return &g;",
   "  BuildGroupLayers(g);\n  return &g;")
op("H2-GhostInit建层", "  GhostBuildGroupLayers(\"default\", g);  // [S] 0x5ed7c：建组即建层（初始隐藏）",
   "  BuildGroupLayers(g);  // [S] 0x5ed7c：建组即建层（初始隐藏）")
op("H3-GhostMove建层",
   "  GhostBuildGroupLayers(\"default\", g);  // [S] 建组即建层；alpha=1×0=0 不上屏（ordered 保持 false）",
   "  BuildGroupLayers(g);  // [S] 建组即建层；alpha=1×0=0 不上屏（ordered 保持 false）")
op("H5-BAT建层", "  GhostBuildGroupLayers(session, g);  // [S] 建组即建层（bat 不触发 EnsureInit，官方同形）",
   "  BuildGroupLayers(g);  // [S] 建组即建层（bat 不触发 EnsureInit，官方同形）")
op("H6-EndAction建层", "      GhostBuildGroupLayers(s, g);  // [S] 建组即建层（墓碑组，hidden 形态）",
   "      BuildGroupLayers(g);  // [S] 建组即建层（墓碑组，hidden 形态）")
op("H7-ClickRipple调用",
   "  GhostClickRippleInternal(\"default\", g_ghostGroups[\"default\"], tx, ty);  // [S] 0x5f83c 渲染涟漪+计数",
   "  GhostClickRippleInternal(&g_ghostGroups[\"default\"], tx, ty);  // [S] 0x5f83c 渲染涟漪+计数")
op("H8-ProbeMarkVisible", "    GhostClickRippleInternal(key, g, pt.x, pt.y);",
   "    GhostClickRippleInternal(&g, pt.x, pt.y);")
op("H9-BTF涟漪", "      GhostClickRippleInternal(key, g, x, y);",
   "      GhostClickRippleInternal(&g, x, y);")
op("H10-FocusRect描边", "            stroke = GhostGroupStrokeColor(git->second, req, 0.95);",
   "            stroke = GroupStrokeColor(git->second, 0.95);")
op("H11-Hide调用1",
   "    GhostRenderHideGroup(kv.second, true);  // [S] HideGroup 0x62cac 渲染面（无可见组→全窗 orderOut）",
   "    HideGroup(kv.second, true);  // [S] HideGroup 0x62cac 渲染面（无可见组→全窗 orderOut）")
op("H12-Hide调用2", "    GhostRenderHideGroup(it->second, false);  // [S] HideGroup(false)：不 orderOut 全窗",
   "    HideGroup(it->second, false);  // [S] HideGroup(false)：不 orderOut 全窗")
op("H13-泵起调用1", "  g.probeSynced = true;\n  if (g_ghostEnabled) GhostStartPumpTimerCached();",
   "  g.probeSynced = true;\n  if (g_ghostEnabled) StartAppKitPumpTimer();")
op("H14-泵起调用2", "    if (g_ghostEnabled) GhostStartPumpTimerCached();",
   "    if (g_ghostEnabled) StartAppKitPumpTimer();")
op("H15-泵起调用3", "  if (targetFlags != 0) GhostStartPumpTimerCached();",
   "  if (targetFlags != 0) StartAppKitPumpTimer();")
op("H16-Timer排空", "  GhostPumpNSRunLoop();  // [S] PumpNSRunLoopTimer 0x6de48 首拍排空 NSApp 事件",
   "  PumpNSRunLoop(nullptr);  // [S] PumpNSRunLoopTimer 0x6de48 首拍排空 NSApp 事件")
op("H17-SchedProbe调用1", "  GhostScheduleVisibilityProbe();\n}\n// [S] IdleScanTimer",
   "  ScheduleVisibilityProbe();\n}\n// [S] IdleScanTimer")
op("H18-SchedProbe调用2", "    GhostScheduleVisibilityProbe();",
   "    ScheduleVisibilityProbe();")

# ===== J. frontmost/cursor 簇 =====
op("J0-LiveFrontmostPid前向声明", """namespace {  // —— C1SYM12：官方双层匿名 ns ——
static int32_t ReadFrontmostPid();
}  // namespace""",
   """static int32_t LiveFrontmostPid();  // xuming-batch13：官方 LiveFrontmostPid@0x288d8（单层匿名 ns——外层声明、定义在 5i-1 段；嵌套 ns 内声明会产生不同 mangling 的未定义内部符号——上方 ips 崩溃注释同族先例）
namespace {  // —— C1SYM12：官方双层匿名 ns ——
static int32_t ReadFrontmostPid();  // 嵌套 ns NSWorkspace-only（官方 0x42d54 同体；符号面保留）
}  // namespace""")
op("J1-FrontmostPid定义", "static int32_t FocusReadFrontmostNS() {",
   "__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 FrontmostPid()@0x5aee4（NSWorkspace frontmostApplication，nil→0）\nstatic int32_t FrontmostPid() {")
op("J2-CursorPoint定义", "static CGPoint FocusCursorPointCg() {",
   "__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 CursorPoint()@0x5af94 无参重载（与 NAPI CursorPoint(CallbackInfo) 并存=官方同款重载对）\nstatic CGPoint CursorPoint() {  // xuming-batch13：官方 CursorPoint()@0x5af94 无参重载（与 NAPI CursorPoint(CallbackInfo) 并存=官方同款重载对）")
op("J3-FrontmostPid调用1", "  const int32_t front = FocusReadFrontmostNS();",
   "  const int32_t front = FrontmostPid();")
op("J4-FrontmostPid调用2",
   "    pending.originalFrontmostPid = FocusReadFrontmostNS();  // [S] 0x5a7c8 FrontmostPid",
   "    pending.originalFrontmostPid = FrontmostPid();  // [S] 0x5a7c8 FrontmostPid")
op("J5-FrontmostPid调用3", "  oc.liveFrontmostPid = FocusReadFrontmostNS();",
   "  oc.liveFrontmostPid = FrontmostPid();")
op("J6-CursorPoint调用1",
   "    const CGPoint cur = FocusCursorPointCg();               // [S] 0x5a7d0 CursorPoint",
   "    const CGPoint cur = CursorPoint();               // [S] 0x5a7d0 CursorPoint")
op("J7-CursorPoint调用2", "  oc.liveCursor = FocusCursorPointCg();",
   "  oc.liveCursor = CursorPoint();")
op("J8-LiveFrontmost/ReadFrontmost分立", """namespace {  // —— C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_116ReadFrontmostPid 双层匿名 ns 形态 ——
static int32_t ReadFrontmostPid() {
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
}
}  // namespace（S3c-ReadFrontmostPid-def）""",
   """// [xuming-batch13] 官方三读分立取证：FrontmostPid@0x5aee4 与嵌套
// (anon)(anon)::ReadFrontmostPid@0x42d54 均为 NSWorkspace-only 同体（0x42d6c-
// 0x42d9c sharedWorkspace/frontmostApplication/processIdentifier 链）；
// LiveFrontmostPid@0x288d8=Carbon GetFrontProcess 主路径+NSWorkspace 回落。
// 本仓原将 LiveFrontmostPid 函数体置于嵌套 ReadFrontmostPid 名下（批次 7 复刻+
// C1 形态收敛的交叉承载），本批按官方分立：LiveFrontmostPid（单层匿名 ns，
// Carbon 双腿=旧 ReadFrontmostPid 体，消费面值不变）+ 嵌套 ReadFrontmostPid
// （NSWorkspace-only 官方同体；本仓消费面已走 LiveFrontmostPid，符号面保留）。
static int32_t LiveFrontmostPid() {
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
}
namespace {  // —— C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_116ReadFrontmostPid 双层匿名 ns 形态 ——
__attribute__((used))  // xuming-batch13：官方嵌套 ReadFrontmostPid@0x42d54=NSWorkspace-only 同体（消费面走 LiveFrontmostPid；符号面保留官方形）
static int32_t ReadFrontmostPid() {
  @autoreleasepool {
    NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
    return front == nil ? 0 : front.processIdentifier;
  }
}
}  // namespace（S3c-ReadFrontmostPid-def）""")

# ===== K. PrimaryScreenFrame 官方形态（返回 CGRect）=====
op("K1-定义", """static double GhostPrimaryScreenHeight() {
  // [S] PrimaryScreenFrame 0x6eb00：[NSScreen.screens firstObject frame].size
  // （仅取 w/h，d8=d2/d9=d3）；无屏返回 0。UpdateGroupLayout/涟漪的 y 翻转源。
  @autoreleasepool {
    NSArray<NSScreen *> *s = [NSScreen screens];
    if (s.count == 0) return 0;
    return [s.firstObject frame].size.height;
  }
}""",
   """static CGRect PrimaryScreenFrame() {  // xuming-batch13：官方 PrimaryScreenFrame()@0x6eb00 返 CGRect（消费点取 .size.height，值面不变；无屏 CGRectNull.height=0 同旧 0）
  @autoreleasepool {
    NSArray<NSScreen *> *s = [NSScreen screens];
    if (s.count == 0) return CGRectNull;
    return [s.firstObject frame];
  }
}""")
op("K2-调用1", "    double primaryH = GhostPrimaryScreenHeight();\n    NSRect wf = [sw.win frame];",
   "    double primaryH = PrimaryScreenFrame().size.height;\n    NSRect wf = [sw.win frame];")
op("K3-调用2", "    double primaryH = GhostPrimaryScreenHeight();\n    NSRect wf = [g_ghostScreens[(size_t)idx].win frame];",
   "    double primaryH = PrimaryScreenFrame().size.height;\n    NSRect wf = [g_ghostScreens[(size_t)idx].win frame];")
op("K4-调用3", "          double primaryH = GhostPrimaryScreenHeight();",
   "          double primaryH = PrimaryScreenFrame().size.height;")

# ===== L. PiP 簇 =====
op("L1-PipPromotePanel定义", "static void PipPromotePanelNow(DroraPipController *ctl) {",
   "__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义；官方 PipPromotePanel(ZcPipController*)@0x75618（__ZL15 t 符号）\nstatic void PipPromotePanel(DroraPipController *ctl) {  // xuming-batch13：官方 PipPromotePanel(ZcPipController*)@0x75618（__ZL15 t 符号）")
op("L2-PipPromotePanel调用", "    PipPromotePanelNow(self);",
   "    PipPromotePanel(self);")
op("L3-PipStackCount定义", "static size_t PipStackCountState() {",
   "__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 PipStackCount()@0x844b4（__ZL13 t 符号）\nstatic size_t PipStackCount() {  // xuming-batch13：官方 PipStackCount()@0x844b4（__ZL13 t 符号）")
op("L4-调用1", "    if (gateOk_ && PipStackCountState() == 0) {",
   "    if (gateOk_ && PipStackCount() == 0) {")
op("L5-调用2", "             PipStackCountState());",
   "             PipStackCount());")
op("L6-调用3", "  return Napi::Number::New(info.Env(), (double)PipStackCountState());",
   "  return Napi::Number::New(info.Env(), (double)PipStackCount());")
op("L7-PipStackPushFront定义", """// [S] PipPromotePanel（0x75618 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言""",
   """// [xuming-batch13] 官方 PipStackPushFront(ZcPipController*)@0x88808（__ZL17 t
// 符号）形态：锁内截尾插入+cap 逐出后，解锁后 cap 日志+[victim stop]（0x88c14
// 同步）均入函数体。本仓原以 outEvicted 出参将停面交调用方——三调用点
// （PipStartLegacy/TestPanel/SetActiveGroup）解锁后处理与函数内直停逐点等价
// （PipRunOnMainSync 在宿主 JS 线程=isMainThread 时 inline 执行——其实现
// `if ([NSThread isMainThread]) return block();` 取证 md §L）；移入后
// PipStackPushFrontUnlocked 保留为锁内核心（本仓内部承载）。
static void PipStackPushFront(DroraPipController *ctl) {
  DroraPipController *evicted = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    PipStackPushFrontUnlocked(ctl, &evicted);
  }
  if (evicted != nullptr) {
    PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
    [evicted stopOnUI];  // [E] 官方 0x88c04-0x88c14：解锁后 cap 日志 + [victim stop]（同步）
    [evicted release];
  }
}
// [S] PipPromotePanel（0x75618 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言""")
op("L8-PipStartLegacy调用", """  DroraPipController *evicted = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl, &evicted);  // [S] PipStackPushFront（0x88808 官方链）
  }
  if (evicted != nullptr) {
    // [E] 官方 0x88c04-0x88c14：解锁后 cap 日志 + [victim stop]（同步——本路径恒主线程）
    PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
    [evicted stopOnUI];
    [evicted release];
  }""",
   """  if (ok) PipStackPushFront(ctl);  // xuming-batch13：官方形态收口（ok 门保持=ok 时一推；锁内推栈+cap 逐出停面入函数——md §L.4）""")
op("L9-TestPanel调用", """      DroraPipController *evicted = nullptr;
      { std::lock_guard<std::mutex> g(g_pipMutex); PipStackPushFrontUnlocked(ctl, &evicted); }
      if (evicted != nullptr) {
        PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
        [evicted stopOnUI];
        [evicted release];
      }""",
   """      PipStackPushFront(ctl);  // xuming-batch13：官方形态（停面入函数；本路径恒主线程直停等价）""")
op("L10-SetActiveGroup调用", """    DroraPipController *evicted = nullptr;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackPushFrontUnlocked(ctl, &evicted);
    }
    if (evicted != nullptr) {
      PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S] 0xaf087
      PipRunOnMainSync(^{ [evicted stopOnUI]; return true; });
      [evicted release];
    }""",
   """    PipStackPushFront(ctl);  // xuming-batch13：官方形态（PipRunOnMainSync 在 JS 线程 inline=直停等价——md §L.3）""")
op("L11-PipTargetKey定义", """static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle) {
  char buf[512];
  snprintf(buf, sizeof(buf), "%s|%d:%u", bundle.c_str(), pid, wid);
  return std::string(buf);
}""",
   """__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 PipTargetKey(int, unsigned int, NSString*)@0x90408（参数序+NSString）
static std::string PipTargetKey(int32_t pid, uint32_t wid,
                                NSString *bundle) {
  char buf[512];
  const char *g = bundle == nil ? "" : bundle.UTF8String;  // [S] 0x90478 %s=group UTF8 ?: ""
  snprintf(buf, sizeof(buf), "%s|%d:%u", g, pid, wid);
  return std::string(buf);
}""")
op("L12-PipTargetKey前向", "static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle);",
   "static std::string PipTargetKey(int32_t pid, uint32_t wid, NSString *bundle);")

# ===== M. CuaCopyWindowAcceptsLeftMouseDown 全局 T 拆分 =====
op("M1-CuaCopy定义头", """static bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {
  if (windowId == 0) return false;""",
   """// [xuming-batch13] 官方 CuaCopyWindowAcceptsLeftMouseDown(unsigned int, bool*)@
// 0x92a38（全局 T）：dlopen SkyLight→SLSMainConnectionID/SLSGetWindowEventMask；
// connID=0/符号缺失/调用出错 → 返回 false（不写出参）；成功写 mask bit1、
// 返回 true。本仓原 SlWindowAcceptsLeftMouseDown 融合两层（失败⇒false=拒收），
// 本批按官方拆分；Sl 薄壳保持旧值面（CuaCopy 失败⇒false），消费点零变化。
bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {
  if (accepts != nullptr) *accepts = false;
  if (windowId == 0) return false;""")
op("M2-CuaCopy定义尾+Sl薄壳", """  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;
  uint8_t mask = 0;
  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;
  return (mask >> 1) & 1;
}""",
   """  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;
  uint8_t mask = 0;
  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;
  if (accepts != nullptr) *accepts = ((mask >> 1) & 1) != 0;
  return true;
}
static bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {
  bool accepts = false;  // xuming-batch13：旧值面（CuaCopy 失败⇒false=拒收，融合承载登记维持）
  return CuaCopyWindowAcceptsLeftMouseDown(windowId, &accepts) && accepts;
}""")

# ===== N. FrameInfoPositiveNumber 泛型标注 =====
op("N1-FrameInfo泛型", "static bool FrameInfoPositiveNumber(NSDictionary *dict, NSString *key, double *out) {",
   "static bool FrameInfoPositiveNumber(NSDictionary<NSString *, id> *dict, NSString *key, double *out) {  // xuming-batch13：官方泛型标注形态")

# ===== O. PointToJs 官方形态 =====
op("O1-PointToJs调用", """    Napi::Array oc0 = Napi::Array::New(env, 2);
    oc0[(uint32_t)0] = Napi::Number::New(env, oc.originalCursor.x);
    oc0[(uint32_t)1] = Napi::Number::New(env, oc.originalCursor.y);
    o.Set("original_cursor", oc0);
    Napi::Array lc = Napi::Array::New(env, 2);
    lc[(uint32_t)0] = Napi::Number::New(env, oc.liveCursor.x);
    lc[(uint32_t)1] = Napi::Number::New(env, oc.liveCursor.y);
    o.Set("live_cursor", lc);""",
   """    o.Set("original_cursor", PointToJs(env, oc.originalCursor));
    o.Set("live_cursor", PointToJs(env, oc.liveCursor));""")
op("O2-PointToJs定义", "// [S] 批次 10 A2：FrontmostPid@0x5aee4（autoreleasepool+NSWorkspace",
   """// [xuming-batch13] 官方 PointToJs(Napi::Env, CGPoint)@0x5af58 形态（begin/end
// 焦点结果的 [x,y] 数组序列化共用件——原内联两处逐字相同）。
static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {
  Napi::Array a = Napi::Array::New(env, 2);
  a[(uint32_t)0] = Napi::Number::New(env, pt.x);
  a[(uint32_t)1] = Napi::Number::New(env, pt.y);
  return a;
}
// [S] 批次 10 A2：FrontmostPid@0x5aee4（autoreleasepool+NSWorkspace""")

# ---------------------------------------------------------------------------
# 计数式替换（pristine 计数断言 + 应用时 replace-all）：
# (tag, old, new, expect)——expect<0 表示仅要求 >0。
# ---------------------------------------------------------------------------
COUNT_OPS = [
    ("P1-GroupForRequest调用批", "GhostGroupForRequest();", "GroupForRequest();", 5),
    ("P2-GroupForExplicitSession调用批", "GhostGroupForExplicitSession(session);",
     "GroupForExplicitSession(session);", 2),
    ("P3-PipTargetKey调用批", "std::string key = PipTargetKey(wid, pid, group);",
     "std::string key = PipTargetKey(pid, wid, [NSString stringWithUTF8String:group.c_str()]);", 2),
    ("P4-BackgroundInputWorker注释批", "DroraBackgroundInputWorker", "BackgroundInputWorker", -1),
    ("P5-SchedProbe残余调用", "GhostScheduleVisibilityProbe();", "ScheduleVisibilityProbe();", 4),
    ("P6-BuildGroupLayers残余调用", 'GhostBuildGroupLayers("default", g);',
     "BuildGroupLayers(g);", 3),
    ("P7-ReadFrontmostPid消费批", "ReadFrontmostPid() == pid", "LiveFrontmostPid() == pid", 3),
    ("P8-ReadFrontmostPid消费单点", "const int32_t frontPid = ReadFrontmostPid();",
     "const int32_t frontPid = LiveFrontmostPid();", 1),
    ("P8b-Focus域消费1", "const int32_t before = ReadFrontmostPid();",
     "const int32_t before = LiveFrontmostPid();", 1),
    ("P8c-Focus域消费2", "front = ReadFrontmostPid();",
     "front = LiveFrontmostPid();", 1),
    ("P8d-Focus域消费3", "const int32_t f2 = ReadFrontmostPid();",
     "const int32_t f2 = LiveFrontmostPid();", 1),
    ("P9-BTF请求会话调用批", "GhostBeginTrackedFeedbackImpl(GhostRequestSessionKey(), *g, ",
     "BeginTrackedFeedback(*g, ", 4),
    ("P10-BTF显式会话调用批", "GhostBeginTrackedFeedbackImpl(session, *g, ",
     "BeginTrackedFeedback(*g, ", 2),
]


def main():
    argv = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if not argv:
        print("usage: xuming-batch13.py <generate-mac-rebuilt.py> [--check]", file=sys.stderr)
        return 2
    target = argv[0]
    with open(target, encoding="utf-8") as f:
        src = f.read()

    # 已应用判定
    applied_markers = ["ghost_cursor_begin_action_session_impl(double kind",
                       '_emit_reg_fn("RegisterPip"',
                       "static void PipStackPushFront(DroraPipController *ctl) {",
                       "static Napi::Array PointToJs(Napi::Env env, CGPoint pt) {",
                       "static int32_t LiveFrontmostPid();",
                       "class BackgroundInputWorker : public Napi::AsyncWorker {"]
    if all(m in src for m in applied_markers):
        if OLD_INIT_BLOCK in src:
            print("[xuming-batch13] 锚态混合（已应用标记在位但旧 Init 块也在）→ 退出 2",
                  file=sys.stderr)
            return 2
        if check_only:
            print("[xuming-batch13] 已应用（--check 通过：6 新形态标记全在）")
            return 0
        print("[xuming-batch13] 已应用（重复应用不落盘）")
        return 0

    if OLD_INIT_BLOCK not in src:
        print("[xuming-batch13] 锚破坏：Init/注册面旧块未命中（并行域基线前移？）→ 退出 2",
              file=sys.stderr)
        return 2
    failed = []
    for tag, old, new in OPS:
        n = src.count(old)
        if n != 1:
            failed.append((tag, n))
    for tag, old, new, expect in COUNT_OPS:
        n = src.count(old)
        if (expect >= 0 and n != expect) or (expect < 0 and n == 0):
            failed.append((tag + f"(expect {expect})", n))
    if failed:
        for tag, n in failed:
            print(f"[xuming-batch13] 锚计数不符: {tag} 命中 {n}", file=sys.stderr)
        return 2
    if check_only:
        print(f"[xuming-batch13] --check 通过：{len(OPS)} ops + {len(COUNT_OPS)} 计数 ops + Init 块锚全命中")
        return 0

    for tag, old, new in OPS:
        src = src.replace(old, new, 1)
    for tag, old, new, expect in COUNT_OPS:
        src = src.replace(old, new)
    src = src.replace(OLD_INIT_BLOCK, NEW_INIT_BLOCK_PY, 1)
    with open(target, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"[xuming-batch13] 应用完成：{len(OPS)} ops + {len(COUNT_OPS)} 计数 ops + Init 块重写")
    return 0


if __name__ == "__main__":
    sys.exit(main())
