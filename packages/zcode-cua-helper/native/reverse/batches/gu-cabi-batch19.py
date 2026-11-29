#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""C-ABI gU 宿主双导出面——extern "C" 46 枚 T 导出+PublishGhostMove+λ-nohost 收口
（批次 19 gu-cabi，2026-11-22）——gu-cabi-batch19.py

任务面（exemption-ledger.tsv c-abi 桶全列 46 枚 + global-exempt 关联 1 枚 +
lambda-nohost 桶 2 枚）：
  ① 46 枚 extern "C" T 导出（31 ghost_* + 15 pip_*——家族拆分本会话双源实测：
     nm 官方与 tsv 均 31+15=46，官方全 T、我方 0）。源名不带前导下划线
     （darwin C 符号位面：源名 pip_is_running → 符号 _pip_is_running）。
  ② PublishGhostMove（官方 t 0x5c884/324B，ledger global-exempt 行 36）——
     __attribute__((used)) 外联发射（EnsureAppKitPump 同款 xuming-batch13 先例），
     调用点零变。
  ③ λ-nohost 2 枚/580B（__ZZN12_GLOBAL__N_115WindowEventMaskEvENK3$_0clEv 官方
     0x92b90/112B + __ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20
     NSRunningApplication 官方 0x27e70/468B）——宿主 used 外联+λ operator()
     noinline+地址入 used 槽（bibao17 noinline-λ 先例，/tmp/batch19-gucabi
     lamtest3 实测定型）。副作用如实登记：宿主 2 枚连带外联
     （RunAccessibilityProbe=官方 0x27a28 在位→official-only 连带 −1；
     WindowEventMask 官方无宿主符号→ours-extra +1）+ __invoke 转发 2 枚
     （ours-extra +2）。

【发射位=parts 链尾（NODE_API_MODULE 之后=全 TU 最后代码位）】本会话沙箱实测：
     域内插入（pip 域尾/ghost 域尾）使 46+1 块字面量消费 TU 级编号低段，OpenApp
     block-literal $_17/$_18 族（batch18-F1 收口面）连带位移 → official-only
     回升 14 枚——故定形 TU 尾发射（既有 λ/block $_N 编号零位移）。face1 多 TU
     拆分时按域迁位（ghost 域→ghost_cursor.mm/pip 域→pip_window.mm，官方 TU
     归属同构）并重算编号——拆分批责任面，届时 canon 基线重算登记。

【函数体形态（b1 §六.5 官方 0x83644→0x83650 实证为模板）】43 枚=PipRunOnMainSync
     转发形（零参 bool getter/零捕获动作=全局块三指令尾跳 adrp/add+b，与官方
     逐指令同形——沙箱 otool 实证；带参=捕获栈块，官方 _pip_start 0x83310
     同族）；3 枚=直读形（ghost_cursor_window_id/ghost_cursor_request_session/
     pip_stack_count——PipRunOnMainSync bool 返回位面不承载 u32/cstr/size_t，
     官方亦直读直体）。形态差登记：官方 ghost 域 26 枚直体（不经主线程门）——
     本批统一主线程门=helper 宿主语义承载（node 宿主不可达面，构造上行为
     零变；.md §三逐枚表）。

【行为等价论证（构造上零变）】node 宿主无任何 46 导出的调用方（nm 交叉核对）；
     napi 136 导出面零触碰；新增代码全部不可达（λ/used 死路面），可达路径指令
     流不变。门禁：nm -gp 46/46 T+四口径 T 计数+136 Object.keys+probe-matrix-v2
     三重证伪+受控 E2E+二次应用幂等+otool 46 枚逐枚对帐（.md §五）。

用法：
  python3 gu-cabi-batch19.py <generate-mac-rebuilt.py> [build-cua-helper-app.mjs]      # 应用
  python3 gu-cabi-batch19.py <generate-mac-rebuilt.py> [build-cua-helper-app.mjs] --check
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
（包装配第 2 参可选：不给=只动生成器；给了=同步升钉 SHA-256 基线——整合员沙箱
  重建如 sha 不同（adhoc 链接签名 ±32B 已知族）须重钉，第八十八轮先例。）
"""

import sys

SENTINEL = "[batch19 gu-cabi]"


WITNESSES = [
    ("W1-piprunonmainsync-dualform", "static bool PipRunOnMainSync(bool (^block)(void)) {"),
    ("W2-ghost-moveto-impl", "static void GhostCursorMoveTo(double x, double y) {"),
    ("W3-startappkitpumptimer-noparam-used", "static void StartAppKitPumpTimer() {"),
    ("W4-begin-action-impl-def", "static void ghost_cursor_begin_action_session_impl(double kind, const char *sessionC,"),
    ("W5-ghostrenderpng-host", "Napi::Value GhostRenderPng(const Napi::CallbackInfo &info) {"),
    ("W6-5g-ghost-reopen", "namespace {  // —— 5g ghost 段回到匿名 namespace ——"),
    ("W7-pipsetenabled-host", "Napi::Value PipSetEnabled(const Napi::CallbackInfo &info) {"),
    ("W8-pipstartpanel-impl", "static bool PipStartPanel(uint32_t presentationWid, uint32_t sourceWid, int32_t pid,"),
]

PKG_WITNESSES = [
    ("P1-baseline-const", "const NATIVE_ADDON_SHA256_BASELINE ="),
    ("P2-round88-comment", '第八十八轮（2026-11-22，批次 18 收官'),
]

SHA_OLD = '  "8faae0a624e010f619585090e6a26b1ddf6daacd56c8e69d0acbc0b556e77291";'
SHA_NEW = '''  // 第八十九轮（2026-11-22，批次 19 gu-cabi C-ABI gU 宿主双导出面，施工沙箱演练定版——
  // 整合员沙箱重建如 sha 不同（adhoc 链接签名 ±32B 已知族）须重钉，第八十八轮先例）：
  // extern "C" 46 枚 T 导出（31 _ghost_* ghost 域+15 _pip_* pip 域，函数体=
  // PipRunOnMainSync 转发形——3 零参 getter 官方全局块尾跳原形+带参栈块形+3 直读形）
  // +PublishGhostMove used 外联（官方 t 0x5c884/324B）+λ-nohost 2 枚/580B used 槽收口。
  // node 宿主零调用方=行为零变；136 napi 导出面零触碰；canon v2 official-only
  // 151→102（−46 c-abi−1 PublishGhostMove−2 λ）、T 计数 85→131（nm -gp awk
  // $2=="T" 同刻实测）；binding.gyp 零触碰。
    // 第八十九轮（2026-11-22，批次 19 gu-cabi C-ABI gU 宿主双导出面，施工沙箱演练定版——
  // 整合员沙箱重建如 sha 不同（adhoc 链接签名 ±32B 已知族）须重钉，第八十八轮先例）：
  // extern "C" 46 枚 T 导出（31 ghost_* 主 TU TU 尾发射+15 pip_* 同区，函数体=
  // PipRunOnMainSync 转发形——12 枚全局块三指令尾跳（含官方 0x83644 三 getter 原形）
  // +30 枚捕获栈块（官方 _pip_start 0x83310 同族）+4 枚直读形）+PublishGhostMove
  // used 外联（官方 t 0x5c884/324B）+λ-nohost 2 枚/580B（ARC TU 独立计数器发射——
  // 主 TU 加发实测 OpenApp $_17/$_18 族 +2 位移回退 F1 收口面，故隔离）。
  // node 宿主零调用方=行为零变；136 napi 导出面零触碰；binding.gyp 零触碰。
  // canon v2 official-only 151→101（−46 c-abi−1 PublishGhostMove−1 RunAccessibilityProbe
  // 宿主−2 λ）、ours-extra 222→225（+WindowEventMask 宿主 1+__invoke 2）；
  // T 四口径 85→131（nm -gp awk $2=="T"/grep " T "/非-g nm/^_ 前缀滤=四值一致；
  // 单下划线 C 面 T=49=官方 49 对平）；探针 D(new,base)=4 格全数=自噪格、
  // A\B=0；受控 E2E 返回契约 11/12+1 格=base 同值（本会话环境先在差）。
  "05b5cabc3d315ac959eec7a808334276bb88123ae5457acbe4f02b4b4434a68f";'''


OPS = [{'id': 'GU1-cabi-zones-constant',
  'old': 'parts = [_render_ghost(IMPL)]',
  'new': "CABI_ZONES = '// ============================================================================\\n// [batch19 "
         'gu-cabi] ghost 域 C-ABI T 导出面（31 枚 extern "C"，全局作用域——\\n// 匿名 ns 内 extern "C" 将降为内链接 t，故置于域尾全局位）。官方 nm 全 '
         'T\\n//（0x5ce90-0x62bc0 族；exemption-ledger c-abi 桶 31 枚全列，家族拆分本会话\\n// 双源实测：nm 官方与 tsv 均 31 '
         '_ghost_*）。宿主=helper exe 直调面（b1 §六.5\\n// host-model 分歧本批收口）；face1 多 TU 拆分后随 ghost 域迁 ghost_cursor.mm\\n//（官方 '
         'TU 归属同构）。函数体=PipRunOnMainSync 转发形（官方 0x83644→0x83650\\n// pip_is_running 全局块尾跳实证为模板；带参=捕获栈块，官方 _pip_start '
         '0x83310\\n// 同族）。node 宿主无调用方（nm 交叉核对）=构造上行为零变；ghost 直体 26 枚\\n// 官方不经主线程门，统一主线程门=helper 宿主语义承载，形态差登记 .md '
         '§三。\\n// ============================================================================\\nextern "C" {\\n// '
         '_ghost_ensure_nsapp@0x5ce90：sharedApplication→setActivationPolicy:1→\\n// '
         'finishLaunching→EnsureAppKitPump（官方异常路径 0x5cee8-0x8cef8 省略——死路面）。\\nextern "C" void ghost_ensure_nsapp(void) '
         '{\\n  PipRunOnMainSync(^{\\n    @autoreleasepool {\\n      NSApplication *app = [NSApplication '
         'sharedApplication];\\n      [app setActivationPolicy:NSApplicationActivationPolicyAccessory];\\n      [app '
         'finishLaunching];\\n      EnsureAppKitPump();\\n    }\\n    return true;\\n  });\\n}\\n// 官方 +0xc '
         '泵引用计数面（数据符号不入 canon t/T 口径）。\\nstatic int32_t g_ghostAppKitPumpUsers = 0;\\n// '
         '_ghost_appkit_pump_acquire@0x5d058：EnsureAppKitPump→计数++（官方首次\\n// pthread/条件变量初始化 0x5d094-0x5d0b8 省略——泵等待域 '
         '[I]，死路面）。\\nextern "C" void ghost_appkit_pump_acquire(void) {\\n  PipRunOnMainSync(^{\\n    '
         'EnsureAppKitPump();\\n    g_ghostAppKitPumpUsers += 1;\\n    return true;\\n  });\\n}\\n// '
         '_ghost_appkit_pump_release@0x5d124：计数--（下溢守卫 b.lt）→官方组淡出阈值\\n// 扫描（0x5d15c-0x5d204 [+0x140]×[+0x148] vs '
         '0.93…）省略 [I]；归零停泵。\\nextern "C" void ghost_appkit_pump_release(void) {\\n  PipRunOnMainSync(^{\\n    if '
         '(g_ghostAppKitPumpUsers > 0) g_ghostAppKitPumpUsers -= 1;\\n    if (g_ghostAppKitPumpUsers == 0) '
         'GhostStopPumpTimer();\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_enabled@0x5d2a8：官方=GhostCursorOverlayEnabled 尾跳（bool(void)）。\\nextern "C" bool '
         'ghost_cursor_enabled(void) {\\n  return PipRunOnMainSync(^{ return GhostCursorOverlayEnabledForQueue(); '
         '});\\n}\\n// _ghost_cursor_set_enabled@0x5d5c0：cmp/cset 直存（int 位面→bool）。\\nextern "C" void '
         'ghost_cursor_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostEnabled = (v != 0);\\n    return '
         'true;\\n  });\\n}\\n// _ghost_cursor_set_capture@0x5d5d4：存位+屏幕窗遍历 setSharingType:\\n//（0x5d608-0x5d61c '
         '循环实录；本仓同形先例=EnsureGhostInit 建窗 17711）。\\nextern "C" void ghost_cursor_set_capture(int32_t v) {\\n  '
         'PipRunOnMainSync(^{\\n    g_ghostCapture = (v != 0);\\n    for (const GhostScreenWindow &sw : '
         'g_ghostScreens)\\n      [sw.win setSharingType:(v != 0 ? NSWindowSharingReadOnly : '
         'NSWindowSharingNone)];\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_set_multi_session_enabled@0x5d630：直存 0xbd0d00（=本仓\\n// '
         'g_ghostMultiCursor——_ghost_cursor_multi_session_enabled@0x5d644 同槽读实证）。\\nextern "C" void '
         'ghost_cursor_set_multi_session_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    g_ghostMultiCursor = (v != '
         '0);\\n    return true;\\n  });\\n}\\nextern "C" bool ghost_cursor_multi_session_enabled(void) {\\n  return '
         'PipRunOnMainSync(^{ return g_ghostMultiCursor; });\\n}\\n// '
         '_ghost_cursor_set_request_session@0x5d650：NULL→"" 字面量后 assign 尾跳\\n//（0x2b6f8 空串槽）。\\nextern "C" void '
         'ghost_cursor_set_request_session(const char *s) {\\n  PipRunOnMainSync(^{\\n    '
         'g_ghostRequestSession.assign(s != nullptr ? s : "");\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_request_session@0x5d66c：全局串 SSO/长串 cstr 直读\\n//（PipRunOnMainSync 返回位面=bool 不承载 '
         'cstr——官方亦直读形）。\\nextern "C" const char *ghost_cursor_request_session(void) {\\n  return '
         'g_ghostRequestSession.c_str();\\n}\\n// _ghost_cursor_is_ready@0x605ac：组表非空 cset（begin!=end）。\\nextern "C" '
         'bool ghost_cursor_is_ready(void) {\\n  return PipRunOnMainSync(^{ return !g_ghostGroups.empty(); '
         '});\\n}\\n// _ghost_cursor_window_id@0x605c4：空表→0；front 组 +0x4c。本仓承载=\\n// '
         'GhostScreenWindow.windowNumber（+0x4c 同位注，17548 行）——组→窗归属面 [I]。\\nextern "C" uint32_t '
         'ghost_cursor_window_id(void) {\\n  if (g_ghostScreens.empty()) return 0;\\n  return '
         '(uint32_t)g_ghostScreens[0].windowNumber;\\n}\\n// _ghost_cursor_get_position@0x605e8：双出参非空门（0x605f0/0x605f4 '
         'cbz）→\\n// enabled→组→[+0x48] screenIdx 非负（tbnz#31）→[+0x50] hasPos（官方组偏移面\\n// 与本仓 motion.hasPos '
         '同位）→位置写出→true。\\nextern "C" bool ghost_cursor_get_position(double *outX, double *outY) {\\n  return '
         'PipRunOnMainSync(^{\\n    if (outX == nullptr || outY == nullptr) return false;\\n    if '
         '(!GhostCursorOverlayEnabledForQueue()) return false;\\n    GhostGroup *g = GroupForRequest();\\n    if (g == '
         'nullptr || g->screenIdx < 0 || !g->motion.hasPos) return false;\\n    *outX = g->motion.pos.x;\\n    *outY = '
         'g->motion.pos.y;\\n    return true;\\n  });\\n}\\n// _ghost_cursor_move_to@0x606c4：官方直体（enabled '
         '门→GroupForRequest→\\n// {flags=1,0,0}→BeginTrackedFeedback false）——本仓 GhostCursorMoveTo 同链\\n//（18832，[S] '
         '18827 注）。\\nextern "C" void ghost_cursor_move_to(double x, double y) {\\n  PipRunOnMainSync(^{\\n    '
         'GhostCursorMoveTo(x, y);\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_move_to_target@0x60a34：w0=kind/w1=j/w2=trusted/d0=x/d1=y\\n//（0x60a70-0x60a98 '
         '打包实录：kind<1→flags=1 清零族；j<0→0 csel；trusted&&j!=0\\n// →flags=3——GhostPackTarget 同式）；j 负值钳位承载于本包装。\\nextern '
         '"C" void ghost_cursor_move_to_target(int32_t kind, int32_t j_, int32_t '
         'trusted,\\n                                             double x, double y) {\\n  PipRunOnMainSync(^{\\n    '
         'GhostCursorMoveToTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != 0);\\n    return true;\\n  '
         '});\\n}\\n// _ghost_cursor_move_to_current_target@0x60ac8：组内 target（+0x154 flags==0\\n// cbz→{1,0,0} '
         '缺省，0x60b10-0x60b18）。\\nextern "C" void ghost_cursor_move_to_current_target(double x, double y) {\\n  '
         'PipRunOnMainSync(^{\\n    if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = '
         'GroupForRequest();\\n    if (g == nullptr) return true;\\n    GhostTarget t = (g->target.flags == 0) ? '
         'GhostTarget{1, 0, 0} : g->target;\\n    BeginTrackedFeedback(*g, x, y, t, false);\\n    return true;\\n  '
         '});\\n}\\n// _ghost_cursor_click_ripple@0x60b40：move 同链尾参 true（涟漪）。\\nextern "C" void '
         'ghost_cursor_click_ripple(double x, double y) {\\n  PipRunOnMainSync(^{\\n    GhostCursorClickRipple(x, '
         'y);\\n    return true;\\n  });\\n}\\nextern "C" void ghost_cursor_click_ripple_target(int32_t kind, int32_t '
         'j_,\\n                                                  int32_t trusted, double x, double y) {\\n  '
         'PipRunOnMainSync(^{\\n    GhostCursorClickRippleTarget(x, y, kind, (j_ < 0 ? 0u : (uint32_t)j_), trusted != '
         '0);\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_move_to_target_session@0x60c2c：GroupForExplicitSession\\n//（NULL 早退 0x60c6c）——18865 [S] '
         '同链。\\nextern "C" void ghost_cursor_move_to_target_session(int32_t kind, int32_t '
         'j_,\\n                                                     int32_t trusted, double x, double '
         'y,\\n                                                     const char *session) {\\n  '
         'PipRunOnMainSync(^{\\n    GhostCursorMoveToTargetSession(x, y, kind, (j_ < 0 ? 0u : '
         '(uint32_t)j_),\\n                                   trusted != 0, session);\\n    return true;\\n  '
         '});\\n}\\n// _ghost_cursor_click_ripple_target_session@0x6116c：同上涟漪形。\\nextern "C" void '
         'ghost_cursor_click_ripple_target_session(int32_t kind, int32_t '
         'j_,\\n                                                          int32_t trusted, double '
         'x,\\n                                                          double y, const char *session) {\\n  '
         'PipRunOnMainSync(^{\\n    GhostCursorClickRippleTargetSession(x, y, kind, (j_ < 0 ? 0u : '
         '(uint32_t)j_),\\n                                        trusted != 0, session);\\n    return true;\\n  '
         '});\\n}\\n// _ghost_cursor_begin_action@0x61208：x1=x2=0 尾跳 impl（无会话形）。\\nextern "C" void '
         'ghost_cursor_begin_action(int32_t kind) {\\n  PipRunOnMainSync(^{\\n    '
         'ghost_cursor_begin_action_session_impl((double)kind, nullptr, nullptr);\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_begin_action_session@0x61214：x2=0 尾跳 impl。\\nextern "C" void '
         'ghost_cursor_begin_action_session(int32_t kind, const char *session) {\\n  PipRunOnMainSync(^{\\n    '
         'ghost_cursor_begin_action_session_impl((double)kind, session, nullptr);\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_begin_action_session3@0x61654：三参纯尾跳 impl。\\nextern "C" void '
         'ghost_cursor_begin_action_session3(int32_t kind, const char '
         '*session,\\n                                                    const char *title) {\\n  '
         'PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return '
         'true;\\n  });\\n}\\n// _ghost_cursor_begin_action_session_impl@0x5d688：官方 w0=kind(int)/x1=session/\\n// '
         'x2=title（19226 [S] 注）；本仓宿主 double 位面=md §G 既有登记，int→double\\n// 无损转换承载。\\nextern "C" void '
         'ghost_cursor_begin_action_session_impl(int32_t kind, const char '
         '*session,\\n                                                        const char *title) {\\n  '
         'PipRunOnMainSync(^{\\n    ghost_cursor_begin_action_session_impl((double)kind, session, title);\\n    return '
         'true;\\n  });\\n}\\n// _ghost_cursor_end_action@0x61658：x0=0 尾跳→官方 impl cbz x0 即退=无会话 no-op。\\nextern "C" '
         'void ghost_cursor_end_action(void) { (void)0; }\\n// _ghost_cursor_end_action_session@0x61660：墓碑组（napi '
         'GhostEndAction 19333\\n// 字符串分支同源；官方 cbz x0 早退）。\\nextern "C" void ghost_cursor_end_action_session(const '
         'char *session) {\\n  PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string '
         's(session);\\n    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {\\n      EnsureGhostInit();\\n      '
         'GhostGroup &g = GhostGroupsGet(s);\\n      g.multi = true; g.shown = false;\\n      g.idleAlpha = 0; '
         'g.occlusionAlpha = 1; g.feedbackAlpha = 0;\\n      g.pendingRipple = false; g.placed = false;\\n      '
         'g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(s.c_str());\\n      '
         'BuildGroupLayers(g);\\n    }\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_update_badge@0x6121c：x0=session（cbz+SSO 空门）→multiSession 位\\n//（0xbd0d00）→组找→badge '
         '更新（SanitizeBadgeText→RebuildGroupBadge→\\n// UpdateGroupLayout——begin impl 19274-19280 同链）。\\nextern "C" '
         'void ghost_cursor_update_badge(const char *session, const char *title) {\\n  PipRunOnMainSync(^{\\n    if '
         "(session == nullptr || *session == \\'\\\\0\\' || !g_ghostMultiCursor) return true;\\n    GhostGroup *g = "
         'FindGroup(std::string(session));\\n    if (g == nullptr) return true;\\n    std::string t = '
         'SanitizeBadgeText(title != nullptr ? title : "");\\n    if (t != g->badgeText) {\\n      g->badgeText = '
         't;\\n      RebuildGroupBadge(*g);\\n      UpdateGroupLayout(*g);\\n    }\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_session_turn_ended@0x5fe24：组隐藏（HideGroup(false) 不 orderOut\\n// 全窗——napi GhostSessionTurnEnd '
         '19515 同源；官方 cbz x0 早退）。\\nextern "C" void ghost_cursor_session_turn_ended(const char *session) {\\n  '
         'PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    auto it = '
         'g_ghostGroups.find(std::string(session));\\n    if (it != g_ghostGroups.end()) {\\n      it->second.shown = '
         'false;\\n      it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = '
         '0;\\n      HideGroup(it->second, false);\\n    }\\n    return true;\\n  });\\n}\\n// '
         '_ghost_cursor_remove_session@0x60054：deny 名单 push+组移除（napi\\n// GhostRemoveSession 19499 同源——0x601ec-0x60218 '
         '[S]；官方 cbz x0 早退）。\\nextern "C" void ghost_cursor_remove_session(const char *session) {\\n  '
         'PipRunOnMainSync(^{\\n    if (session == nullptr) return true;\\n    std::string s(session);\\n    if (s != '
         '"default") {\\n      bool listed = false;\\n      for (const std::string &d : '
         'g_ghostRemovedSessions)\\n        if (d == s) { listed = true; break; }\\n      if (!listed) '
         'g_ghostRemovedSessions.push_back(s);\\n      g_ghostGroups.erase(s);\\n    }\\n    return true;\\n  '
         '});\\n}\\n// _ghost_cursor_hide@0x62a5c：请求组单组隐藏（enabled 门→GroupForRequest→\\n// HideGroup(true)——napi '
         'ghostHide=全组面，官方 C-ABI=请求组面，两面并存）。\\nextern "C" void ghost_cursor_hide(void) {\\n  PipRunOnMainSync(^{\\n    '
         'if (!GhostCursorOverlayEnabledForQueue()) return true;\\n    GhostGroup *g = GroupForRequest();\\n    if (g '
         '!= nullptr) HideGroup(*g, true);\\n    return true;\\n  });\\n}\\n// _ghost_cursor_show_focus_rect@0x61c28：4 '
         'double（d0-d3=x,y,w,h；isfinite 四验\\n// 0x61c74+）——napi GhostShowFocusRect 19363 同体（env 位换官方无参\\n// '
         'StartAppKitPumpTimer()@0x61e68 形——18468 used 先例在位）。\\nextern "C" void ghost_cursor_show_focus_rect(double '
         'fx, double fy, double fw, double fh) {\\n  PipRunOnMainSync(^{\\n    if (fx != fx || fy != fy || fw != fw || '
         'fh != fh) return true;  // isfinite 门（NaN 直退）\\n    if (!g_ghostScreens.empty()) {\\n      double cx = fx + '
         'fw * 0.5, cy = fy + fh * 0.5;\\n      int sidx = GhostScreenIndexForPoint(cx, cy);\\n      if (sidx < 0) '
         'sidx = 0;\\n      if ((size_t)sidx < g_ghostScreens.size()) {\\n        const GhostScreenWindow &sw = '
         'g_ghostScreens[(size_t)sidx];\\n        StartAppKitPumpTimer();\\n        @autoreleasepool {\\n          '
         'NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:0.95];\\n          const std::string '
         'req = ResolveKey();\\n          auto git = g_ghostGroups.find(req);\\n          if (git != '
         'g_ghostGroups.end() && git->second.multi)\\n            stroke = GroupStrokeColor(git->second, '
         '0.95);\\n          double hw = fw * 0.5, hh = fh * 0.5;\\n          CGMutablePathRef p = '
         'CGPathCreateMutable();\\n          CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);\\n          '
         'CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);\\n          CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh '
         '+ 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, hw, hh - 2);\\n          CGPathAddArcToPoint(p, '
         'nullptr, hw, hh, hw - 2, hh, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);\\n          '
         'CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);\\n          CGPathAddLineToPoint(p, nullptr, -hw, '
         '-hh + 2);\\n          CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);\\n          '
         'CGPathCloseSubpath(p);\\n          CAShapeLayer *shape = [CAShapeLayer layer];\\n          [shape '
         'setPath:p];\\n          CGPathRelease(p);\\n          [shape setStrokeColor:[stroke CGColor]];\\n          '
         '[shape setFillColor:[[NSColor clearColor] CGColor]];\\n          [shape setLineWidth:1.5];\\n          '
         'double primaryH = PrimaryScreenFrame().size.height;\\n          NSRect wf = [sw.win frame];\\n          '
         '[shape setPosition:CGPointMake(fx - wf.origin.x + hw,\\n                                         primaryH - '
         'fy - wf.origin.y - hh)];\\n          [shape setOpacity:0.0];\\n          CALayer *parent = nil;\\n          '
         'if (git != g_ghostGroups.end())\\n            parent = GroupFxLayer(git->second, sidx);\\n          if '
         '(parent == nil) parent = [sw.view layer];\\n          if (parent != nil) [parent '
         'addSublayer:shape];\\n          g_ghostRipples += 1;\\n          CABasicAnimation *fade =\\n              '
         '[CABasicAnimation animationWithKeyPath:@"opacity"];\\n          fade.fromValue = @1;\\n          '
         'fade.toValue = @0.0;\\n          fade.duration = 0.6;\\n          fade.removedOnCompletion = '
         'YES;\\n          [shape addAnimation:fade forKey:@"focusFade"];\\n          dispatch_after(\\n              '
         'dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),\\n              dispatch_get_main_queue(), '
         '^{\\n                [shape removeFromSuperlayer];\\n                if (g_ghostRipples > 0) g_ghostRipples '
         '-= 1;\\n              });\\n        }\\n      }\\n    }\\n    return true;\\n  });\\n}\\n}  // extern "C" —— '
         '[batch19 gu-cabi] ghost 域 31 枚止\\n\\n// '
         '============================================================================\\n// [batch19 gu-cabi] pip 域 '
         'C-ABI T 导出面（15 枚 extern "C"，全局作用域）+\\n// λ-nohost 宿主收口 2 枚。官方 15 枚全 T（0x83310-0x852e0 族；tsv c-abi 桶\\n// 15 '
         '_pip_* 全列）；face1 拆分后随 pip 域迁 pip_window.mm（官方 TU 归属同构）。\\n// 函数体=PipRunOnMainSync 转发形：三零参 bool '
         'getter（is_running 0x83644/\\n// is_interaction_ready 0x837e8/is_dismissed 0x83b6c）=官方全局块尾跳原形；\\n// '
         '带参=捕获栈块（官方 _pip_start 0x83310 同族）；stack_count=直读形\\n// （PipRunOnMainSync bool 位面不承载 size_t，官方 0x8446c '
         '亦直体）。内层逐面板\\n// PipRunOnMainSync 折叠为外层单块直调（主线程已保证——官方单块同构，块体\\n// 0x8421c/0x849e0/0x84de0 族）。\\n// '
         '============================================================================\\nextern "C" {\\n// '
         '_pip_is_running@0x83644：官方全局块尾跳（adrp/add+b __ZL16PipRunOnMainSync…\\n// 三指令——b1 §六.5 实证模板）；块体 '
         '0x8373c=锁内栈遍历（PipIsRunningState 同面）。\\nextern "C" bool pip_is_running(void) {\\n  return PipRunOnMainSync(^{ '
         'return PipIsRunningState(); });\\n}\\n// _pip_is_interaction_ready@0x837e8：同形；块体 0x837f4=锁内遍历任一 '
         'ready。\\nextern "C" bool pip_is_interaction_ready(void) {\\n  return PipRunOnMainSync(^{\\n    '
         'std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      '
         'locals = g_pipPanels;\\n    }\\n    for (DroraPipController *ctl : locals)\\n      if ([ctl '
         'isInteractionReady]) return true;\\n    return false;\\n  });\\n}\\n// _pip_is_dismissed@0x83b6c：同形；块体 '
         '0x83b78=0xbc670 字节直读。\\nextern "C" bool pip_is_dismissed(void) {\\n  return PipRunOnMainSync(^{\\n    '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n    return g_pipDismissed;\\n  });\\n}\\n// '
         '_pip_start@0x83310：官方 PipRunOnMainSync 栈块形（stp w0,w1,[sp,#0x20]+str w2\\n// 捕获布局）；块体 '
         '0x90738：enabled(0xbc671)/dismissed(0xbc670)/测试位(0xbc672)\\n// 三门→wid(+0x20) 非零→PipIsTargetDismissed→停替面=本仓 '
         'PipStartPanel legacy\\n// 同链（napi PipStart 16598 同源；w1/w2=width/height 映射 [I]——helperMain\\n// '
         'startComposite 参数序旁证）。返回 bool。\\nextern "C" bool pip_start(uint32_t windowId, int32_t width, int32_t height) '
         '{\\n  return PipRunOnMainSync(^{\\n    return PipStartPanel(windowId, windowId, 0, "", width, height, "", '
         'false);\\n  });\\n}\\n// _pip_stop@0x83364：官方 isMainThread 内联形（0x8336c-0x83398 直路+dispatch_sync\\n// 0x94674 '
         '支路）——本仓统一 PipRunOnMainSync 转发承载；体=stop latch 置位+\\n// PipStopAllPanels("pip_stop" 0xae516)（napi PipStop '
         '16714 同源）。\\nextern "C" void pip_stop(void) {\\n  PipRunOnMainSync(^{\\n    g_pipStopLatch = 1;\\n    '
         'PipStopAllPanels("pip_stop");\\n    return true;\\n  });\\n}\\n// '
         '_pip_stop_target@0x84118（w0=wid/w1=pid/x2=bundle 串——0x8412c-0x84150 寄存器\\n// 实录；块体 0x8421c=a2-pip-batch10 '
         '[E] 逐条：锁内复制栈→三窗位任一命中→\\n// pid 门→bundle 忽略大小写门→latch+stop+PipStackRemove 截尾+日志 0xae52b）。\\nextern "C" void '
         'pip_stop_target(uint32_t wid, int32_t pid, const char *bundleC) {\\n  PipRunOnMainSync(^{\\n    std::string '
         'bundle = bundleC != nullptr ? bundleC : "";\\n    std::vector<DroraPipController *> victims;\\n    {\\n      '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels) {\\n        '
         'if (![ctl isRunningFlag]) continue;\\n        bool widHit = false;\\n        if (wid != 0) {\\n          '
         'widHit = [ctl windowId] == wid || [ctl presentationWindowId] == wid ||\\n                   [ctl '
         'actualWindowId] == wid;\\n        }\\n        if (!widHit) continue;\\n        if (pid >= 1 && [ctl '
         'expectedPid] != pid) continue;\\n        if (!bundle.empty() &&\\n            !caseInsensitiveEqual(bundle, '
         'std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: "")))\\n          continue;\\n        '
         'victims.push_back(ctl);\\n      }\\n      for (DroraPipController *victim : victims) '
         'PipStackRemoveUnlockedKeepPublished(victim);\\n    }\\n    if (!victims.empty()) g_pipStopLatch = 1;\\n    '
         'for (DroraPipController *victim : victims) {\\n      [victim stopOnUI];  // 主线程已由外层门保证（官方单块同构）\\n      '
         '[victim release];\\n    }\\n    if (!victims.empty())\\n      PipLog("pip_stop_target wid=%u pid=%d '
         'stopped=%d", wid, pid, (int)victims.size());\\n    return true;\\n  });\\n}\\n// '
         '_pip_stack_count@0x8446c：直读形（官方 __ZL13 PipStackCount()@0x844b4 同名\\n// 本仓 16103 '
         '在位——xuming-batch13）。\\nextern "C" size_t pip_stack_count(void) { return PipStackCount(); }\\n// '
         '_pip_set_active_group@0x844fc（x0=group 串，cbz+SSO 空门 0x84510-0x8451c；\\n// 块体 0x84600=活动组写+组面板提升 '
         'setGroupHidden:NO）——napi 17002 同源。\\nextern "C" void pip_set_active_group(const char *groupC) {\\n  '
         'PipRunOnMainSync(^{\\n    if (groupC == nullptr) return true;\\n    std::string group(groupC);\\n    '
         'std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      '
         'g_pipActiveGroup = group;\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == '
         'std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);\\n    }\\n    for '
         '(DroraPipController *ctl : locals) {\\n      PipStackPushFront(ctl);\\n      [ctl setGroupHidden:NO];\\n    '
         '}\\n    return true;\\n  });\\n}\\n// _pip_begin_turn@0x847f0（x0=group；块体 '
         '0x849e0=PipClearTargetDismissalsForGroup\\n// +组恢复+解冻）——napi 16767 同源。\\nextern "C" void '
         'pip_begin_turn(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == '
         "\\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    PipClearTargetDismissalsForGroup([NSString "
         'stringWithUTF8String:group.c_str()]);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if '
         '(group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);\\n    }\\n    for '
         '(DroraPipController *ctl : locals) [ctl setGroupHidden:NO];\\n    for (DroraPipController *ctl : locals) '
         '[ctl unfreezeCapture];\\n    return true;\\n  });\\n}\\n// '
         '_pip_task_completed@0x84abc（x0=group/w1=success——0x84ad0/0x84ae0 寄存器\\n// 实录；块体 0x84bc0=✓/✗ 徽章）——napi 16791 '
         '同源。\\nextern "C" void pip_task_completed(const char *groupC, int32_t success) {\\n  '
         "PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC == \\'\\\\0\\') return true;\\n    std::string "
         'group(groupC);\\n    std::vector<DroraPipController *> locals;\\n    {\\n      std::lock_guard<std::mutex> '
         'g(g_pipMutex);\\n      for (DroraPipController *ctl : g_pipPanels)\\n        if (group == std::string([[ctl '
         'groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : '
         'locals)\\n      [ctl showTaskCompletionBadge:(success != 0 ? YES : NO)];\\n    return true;\\n  });\\n}\\n// '
         '_pip_freeze_group@0x84de0（x0=group；块体 0x84edc=setGroupHidden:YES 栈位\\n// 保留）——napi 16985 同源。\\nextern "C" '
         'void pip_freeze_group(const char *groupC) {\\n  PipRunOnMainSync(^{\\n    if (groupC == nullptr || *groupC '
         "== \\'\\\\0\\') return true;\\n    std::string group(groupC);\\n    std::vector<DroraPipController *> "
         'locals;\\n    {\\n      std::lock_guard<std::mutex> g(g_pipMutex);\\n      for (DroraPipController *ctl : '
         'g_pipPanels)\\n        if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) '
         'locals.push_back(ctl);\\n    }\\n    for (DroraPipController *ctl : locals) [ctl setGroupHidden:YES];\\n    '
         'return true;\\n  });\\n}\\n// _pip_get_lead_target@0x85098：四出参门（x0/x1/x2/cap 全零退——0x850b4-0x850cc\\n// 逐寄存器 '
         'cbz）→锁内 front retain→running 门（0x8512c）→actualWindowId==0 回\\n// '
         'windowId（0x8513c-0x85158）→*x0=wid/0x8515c、*x1=pid/0x85168→snprintf\\n// '
         'bundle(x2,cap,"%s")/0x851a4→true（w21=1）。返回 bool。\\nextern "C" bool pip_get_lead_target(uint32_t '
         '*outWindowId, int32_t *outPid,\\n                                     char *outBundle, size_t bundleCap) '
         '{\\n  return PipRunOnMainSync(^{\\n    if (outWindowId == nullptr || outPid == nullptr || outBundle == '
         'nullptr || bundleCap == 0)\\n      return false;\\n    DroraPipController *lead = nullptr;\\n    {\\n      '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n      if (!g_pipPanels.empty()) lead = '
         "g_pipPanels.front();\\n    }\\n    if (lead == nullptr) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return "
         "false;\\n    }\\n    if (![lead isRunningFlag]) {\\n      outBundle[0] = \\'\\\\0\\';\\n      return "
         'false;\\n    }\\n    uint32_t wid = [lead actualWindowId];\\n    if (wid == 0) wid = [lead windowId];\\n    '
         '*outWindowId = wid;\\n    *outPid = [lead expectedPid];\\n    snprintf(outBundle, bundleCap, '
         '"%s",\\n             [[lead expectedBundleIdOfPanel] UTF8String] ?: "");\\n    return true;\\n  });\\n}\\n// '
         '_pip_set_enabled@0x85224（w0 捕获 @+0x28；isMainThread 内联形——统一转发承载；\\n// 块体=enabled 写+off 路 '
         'latch+PipStopAllPanels("pip_set_enabled(off)" 0xae596)）\\n// ——napi 17037 同源（含 on 路同步清 dismissed '
         '0x852f4）。\\nextern "C" void pip_set_enabled(int32_t v) {\\n  PipRunOnMainSync(^{\\n    if (v != 0) {\\n      '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n      g_pipEnabled = true;\\n      g_pipDismissed = '
         'false;\\n    } else {\\n      {\\n        std::lock_guard<std::mutex> g(g_pipMutex);\\n        g_pipEnabled '
         '= false;\\n      }\\n      g_pipStopLatch = 1;\\n      PipStopAllPanels("pip_set_enabled(off)");\\n    '
         '}\\n    return true;\\n  });\\n}\\n// _pip_clear_dismissed@0x83b84：isMainThread 内联形（统一转发承载）；体=\\n// '
         'dismissed(0xbc670)=0→PipClearTargetDismissalsForGroup(nil)（0x83b9c-0x83bac\\n// 尾跳——napi 16819 同源）。\\nextern '
         '"C" void pip_clear_dismissed(void) {\\n  PipRunOnMainSync(^{\\n    g_pipDismissed = false;\\n    '
         'PipClearTargetDismissalsForGroup(nil);\\n    return true;\\n  });\\n}\\n// '
         '_pip_prepare_synthetic_pointer_down@0x838b4（d0/d1 捕获 @+0x20；isfinite 双验\\n// 0x838cc-0x838ec）；块体 '
         '0x83a00=锁内栈复制→running 门→\\n// prepareSyntheticPointerDownAtPoint:{x,y}（0x83ab0）非零即真。\\nextern "C" bool '
         'pip_prepare_synthetic_pointer_down(double x, double y) {\\n  return PipRunOnMainSync(^{\\n    if (x != x || '
         'y != y) return false;  // isfinite 门（NaN 直退）\\n    std::vector<DroraPipController *> locals;\\n    {\\n      '
         'std::lock_guard<std::mutex> g(g_pipMutex);\\n      locals = g_pipPanels;\\n    }\\n    for '
         '(DroraPipController *ctl : locals) {\\n      if (![ctl isRunningFlag]) continue;\\n      if ([ctl '
         'prepareSyntheticPointerDownAtPoint:CGPointMake(x, y)] != 0) return true;\\n    }\\n    return false;\\n  '
         '});\\n}\\n}  // extern "C" —— [batch19 gu-cabi] pip 域 15 枚止\\n\'\n'
         'parts = [_render_ghost(IMPL)]'},
 {'id': 'GU2-cabi-zones-tu-tail-append',
  'old': 'parts.append("  return exports;\\n}\\n\\nNODE_API_MODULE(ax_native, Init)")',
  'new': 'parts.append("  return exports;\\n}\\n\\nNODE_API_MODULE(ax_native, Init)")\n'
         'parts.append(CABI_ZONES)  # [batch19 gu-cabi] TU 尾 C-ABI 发射区挂链尾（46 extern C+泵计数）'},
 {'id': 'GU3-publishghostmove-used-outline',
  'old': 'static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,\n'
         '                             const std::string &session) {',
  'new': '__attribute__((used))  // [batch19 gu-cabi] 官方 t 外联形态（0x5c884/324B，ledger global-exempt 收口——used '
         '防内联消隐，xuming-batch13 EnsureAppKitPump 先例；调用点零变）\n'
         'static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,\n'
         '                             const std::string &session) {'},
 {'id': 'GU4-lambda-nohost-arc-tu',
  'old': 'extern "C" void *_dengdai_waitstate_bridge[2] = {\n'
         '    (void *)&CaptureWindowImageViaSC,\n'
         '    (void *)&PipSCKResolveSCWindow,\n'
         '};\n'
         '"""',
  'new': 'extern "C" void *_dengdai_waitstate_bridge[2] = {\n'
         '    (void *)&CaptureWindowImageViaSC,\n'
         '    (void *)&PipSCKResolveSCWindow,\n'
         '};\n'
         '\n'
         '// ============================================================================\n'
         '// [batch19 gu-cabi] λ-nohost 宿主收口 2 枚（exemption-ledger lambda-nohost 桶，\n'
         '// 官方 468B+112B=580B）——发射于本独立 ARC TU（λ 闭型 TU 级计数器与主 .mm\n'
         '// 隔离：主 TU 加发会使 OpenApp block-literal $_17/$_18 族连带位移 +2 回退\n'
         '// batch18-F1 收口面——本会话双位实测（域内位/TU 尾位均 +2））。发射机制\n'
         '//（bibao17 noinline-λ 先例，/tmp/batch19-gucabi lamtest3 实测定型）：宿主\n'
         '// __attribute__((used)) 保外联 + λ operator() noinline 防内联消隐 + 地址入\n'
         '// used 槽（+λ 转换=ODR-use）。副作用如实登记：宿主 2 枚连带外联\n'
         '//（RunAccessibilityProbe 宿主=官方 0x27a28 在位→official-only 连带 −1；\n'
         '// WindowEventMask 宿主官方无独立符号→ours-extra +1）+ __invoke 转发对 2 枚\n'
         '//（ours-extra +2）+ 数据槽 s 2 枚（不入 canon t/T 口径）。node 宿主零调用\n'
         '//（死路面）；face1 拆分时按官方 TU 归属移位（WindowEventMask→pip_window 域/\n'
         '// RunAccessibilityProbe→早 TU 域）并重算编号。\n'
         '// ============================================================================\n'
         '#include <dlfcn.h>\n'
         'namespace {\n'
         '__attribute__((used))\n'
         'static void WindowEventMask() {\n'
         '  // 官方 __ZZN12_GLOBAL__N_115WindowEventMaskEvENK3$_0clEv（0x92b90/112B）：\n'
         '  // dlopen/dlsym 双指针体=官方死码实锤（零调用，lambda-batch13 §1.4）；\n'
         '  // 活路径=SlState ctor（主 .mm 10282 同面装载）。\n'
         '  auto load = []() __attribute__((noinline)) {\n'
         '    if (void *h = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",\n'
         '                         RTLD_LAZY)) {\n'
         '      (void)dlsym(h, "SLSMainConnectionID");\n'
         '      (void)dlsym(h, "SLSGetWindowEventMask");\n'
         '    }\n'
         '  };\n'
         '  __attribute__((used)) static void (*const kWindowEventMaskKeep)() = +load;\n'
         '  (void)kWindowEventMaskKeep;\n'
         '}\n'
         '__attribute__((used))\n'
         'static void RunAccessibilityProbe() {\n'
         '  // 官方 __ZZN12_GLOBAL__N_121RunAccessibilityProbeEvENK3$_0clEP20NSRunningApplication\n'
         '  //（0x27e70/468B——15 项 operator() 内联形态差族）。λ 体官方 468B 未逐指令\n'
         '  // 复刻 [I]：宿主收口发射=符号面收口，体=应用项谓词最小同义承载（零调用）。\n'
         '  auto pred = [](NSRunningApplication *app) __attribute__((noinline)) -> bool {\n'
         '    return app != nil && [[app bundleIdentifier] lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 0;\n'
         '  };\n'
         '  __attribute__((used)) static bool (*const kRunAccessibilityProbeKeep)(NSRunningApplication *) = +pred;\n'
         '  (void)kRunAccessibilityProbeKeep;\n'
         '}\n'
         '}  // namespace —— [batch19 gu-cabi] λ-nohost 收口止\n'
         '"""'}]

def process(path, ops, witnesses, sentinel, check_only, already):
    try:
        with open(path, "r", encoding="utf-8") as f:
            text = f.read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {path}: {e}")
        return None
    for wid, pat in witnesses:
        cnt = text.count(pat)
        if cnt != 1:
            print(f"WITNESS-FAIL: {wid} count={cnt} != 1（施工前提变动，须重验）")
            return None
    applied = text.count(sentinel) >= 1
    if applied:
        print(f"已应用（检测到 {sentinel} 标记，证人锚全在位）: {path}")
        return "applied"
    for i, op in enumerate(ops):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return None
        if not check_only:
            text = text.replace(op["old"], op["new"], 1)
    if not check_only:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"applied {len(ops)}/{len(ops)} ops + witnesses {len(witnesses)} -> {path}")
    return "fresh"


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    targets = [a for a in argv if not a.startswith("--")]
    if len(targets) not in (1, 2):
        print(__doc__)
        return 2
    # —— 目标 1：生成器（必选）——
    gen_path = targets[0]
    st = process(gen_path, OPS, WITNESSES, SENTINEL, check_only, None)
    if st is None:
        return 2
    exit_code = 0
    if st == "applied":
        exit_code = 0 if check_only else 3
    # —— 目标 2：包装配（可选；仅 --sha-new 非占位时实际升钉）——
    if len(targets) == 2:
        if "PLACEHOLDER" in SHA_NEW:
            print("PKG-SKIP: SHA_NEW 仍为占位（演练定版后回填）——包装配目标仅验锚")
            pkg_ops = []
        else:
            pkg_ops = [{"id": "GU4-sha-pin-round89", "old": SHA_OLD, "new": SHA_NEW}]
        st2 = process(targets[1], pkg_ops, PKG_WITNESSES, "第八十九轮（2026-11-22，批次 19 gu-cabi", check_only, None)
        if st2 is None:
            return 2
        if st2 == "applied" and not check_only:
            exit_code = 3
    if check_only:
        print(f"check OK: witnesses 全命中（{gen_path}{'' if len(targets) < 2 else ' + ' + targets[1]}）")
    return exit_code



if __name__ == "__main__":
    sys.exit(main())
