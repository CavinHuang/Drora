#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghost25 Ghost 虚拟光标域对齐批（批次 25，2026-11-24）——ghost25-batch25.py

战役：ax_native.node 自建实现对齐官方 3.19.1。本域=ghost 光标状态机 + Ghost* NAPI
面 + _ghost_* C-ABI 面。证据级：[S]=官方反汇编逐字（/tmp/cua-parity/off.dis，地址=arm64
vaddr）、[E]=矩阵/探针实测、[I]=反汇编推断。完整证据链见 batches/ghost25-batch25.md。

行为轴根因（扩展矩阵 /tmp/cua-parity/runs/ext1，C 层 11 例 stable）——逐例对到官方证据：
  C/ghost/move|move-frac|move-twice（像素差 6.1%）  GhostState x/y 官方=层位置反推
      （$_0 0x6a198：[groupLayer position]+窗帧），我方直读 motion.pos——落点亚像素差。
  C/ghost/move-second-display                        windowFrame=screens[max(def.screenIdx,0)]
      （0x6909c）、windowOrderedIn=[screens[0].win isVisible]（0x68c30）；我方标志位。
  C/ghost/enabled-gate                               begin_action_session_impl 先建组后
      EnsureGhostInit（0x5da84→0x5db5c），EnsureInit 尾 RebuildScreenWindows 对既有组
      AttachGroupToScreen→screenIdx=0；我方反序恒 -1。
  C/ghost/beginActionWithTitle|multi-cursor|
      turn-end-remove-fresh                          NAPI GhostBeginActionWithTitle=
      尾调 _ghost_cursor_update_badge（0x650b4，建组不 init、不显示、multi 门）；我方自建
      「建隐藏组」路径。
  C/ghost/beginAction-with-move                      settle 终止阈值 [S] 0xa5170=(2.0,0.3)
      （Tick 0x71828-0x71844），我方历史拟合值 3.0 提前终止。
  C/ghost/action-kinds                               update_badge/end_action_session/
      GhostInit(!screens.empty()) 组合（同上三项）。
  C/ghost/request-session|showFocusRect              _ghost_cursor_show_focus_rect 首行
      GhostCursorOverlayEnabled 门（0x61cac cbz），我方无门→禁用态仍画框计 ripples。

代码轴（/tmp/cua-parity/codeparity-ghost.md 32 函数）缺失逻辑按函数补齐：泵四 handle 一次
init（EnsureAppKitPump 0x5cefc）、停泵公共谓词（9 处内联同式）、HideGroup 全量
（0x62cac）、IdleScanTimer 续约重挂+尾停探测（0x70204）、GhostClickRippleInternal 启泵+
pendingFx（0x5f83c）、GhostState 23 键逐源（0x68060）、OverlayEnabled 惰性 env 缓存
（0x5d2ac）、各 NAPI 包装参数门与尾调面。

用法：
  python3 ghost25-batch25.py <generate-mac-rebuilt.py>          # 应用
  python3 ghost25-batch25.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符/区间重叠退出 2。

锚形（两种，均「先全量校验、后一次性写入」）：
  ("line", 名, 旧行全文, 新文本, 期望次数)   旧行须以整行形式恰好出现「期望次数」次
  ("span", 名, 起始行全文, 结束行, 新文本)   起始行唯一；结束行唯一或为 "@close"（=起始行之后
                                             第一个顶格 "}" 所在行，含）或 "@close:<行全文>"
                                             （该行唯一，取其后第一个顶格 "}"）；整段替换
OPS_SRC  作用于生成器源码文本（IMPL raw 串内 ghost 段 + _duotu_split 的 ghost 域锚）
OPS_CABI 作用于 CABI_ZONES 字面量解码后的文本（ghost 域 22 枚 gu-cabi 定义），写回时按
          原风格（单引号+\\n \\' \\\\ 转义）重新编码——回编码对未改动文本逐字节还原。
"""
import ast
import sys

SENTINEL_MARKER = "# [GHOST25-BATCH25-APPLIED]"

# ============================================================ 新实现文本（生成器源码面）
N_TICK = r'''      // [E] 终止阈值行为实测：|vel|<3.0 且 |delta|<0.3（三场景 45/56/35 步逐位复现，
      // 终止时模型 |vel|∈{2.94,2.84,2.45}、前一 tick∈{4.13,4.64,3.61}，窗口
      // (2.94,3.61]）。二进制常量 0xa5170=(2.0,0.3) 与实测不符——取行为值 3.0，
      // 详见 batches/ghost_animation.md 限制清单第 1 条。
      // [批次25 ghost25 勘误] 官方 Tick@0x71688 逐指令：0x71828 ldr q1,[0xa5170]
      // =(2.0,0.3)（3.19.1 bundle dd 实读同值）；0x71830 fcmgt.2d v0,v1,v0（阈值>
      // 幅值）+0x71840 and 双真才终止——阈值即 2.0/0.3。旧「实测不符」=旧步长假设
      // 下的窗口估计；[E] C/ghost/beginAction-with-move 900ms 官方 animating=true
      //（vmag 落 (2,3) 段）我方 false，按 [S] 回正 2.0。
      if (vmag < 2.0 && dmag < 0.3) {'''

N_FIELD_ALPHA = r'''  double idleAlpha = 0, occlusionAlpha = 1.0;  // [批次25 ghost25] [S] 官方建组默认 occl=1.0（0x5eae8 / 0x5db04 / 0x610e8 / 0x614c? 见 md：str 0x3ff0000000000000 [+0x148]）、idle=0；无独立 feedbackAlpha：GhostState 输出=派生 idle×occl（0x68644 顶层/0x69788 组级 fmul）。旧稿默认 0、靠各调用方显式写 1 补偿'''

N_FIELD_PLACED = r'''  // [批次25 ghost25] 官方无独立 placed/pendingRipple 字段：placed=motion.hasPos
  //（0x698e8 ldrb [+0x50]）、pendingRipple=probeRipplePending（0x69874 ldrb [+0x162]）；
  // animating=moving||settling（0x6995c/0x6996c）。'''

N_FIELD_FILL = r'''  std::string badgeText = "";  // [批次25 ghost25] 官方无 fillHex 存储：GhostState 运行期 snprintf("#%02X%02X%02X")（0x69ac4-0x69b14）'''

N_GLOBALS = r'''static bool g_ghostEnabled = false;  // 官方 0xbc280 bit0（_ghost_cursor_set_enabled 0x5d5cc / NAPI GhostSetEnabled 0x64a78 写）
static bool g_ghostEnvEvaluated = false;  // 官方 0xbc289（env 已评估位）
static bool g_ghostEnvEnabled = false;    // 官方 0xbc28a（env 缓存值）
// [批次25 ghost25] 官方 GhostCursorOverlayEnabled()@0x5d2ac（788B/197 insns）逐指令：
// 0xbc280 bit0 置位快路径返 1（0x5d2c4 ldrb+tbz#0→0x5d2cc mov w19,#1）→ 0xbc289==1
// 命中返 0xbc28a&1（0x5d2ec-0x5d314）→ 否则置评估位（0x5d318 strb #1）+ getenv
// ("ZCODE_CUA_CURSOR_OVERLAY"，0x5d324 字面量池 0xacc10）→ NULL→0（0x5d32c cbz→
// 0x5d4c0）→ 非 NULL 构造 std::string（strlen 0x5d334/memmove 0x5d394）→ 逐字节
// ___tolower（0x5d3c8-0x5d3d8）→ 按长度派发（0x5d3f4 ldrb+sxtb；len∈{1,2,3,4,6}）
// 字面比较 1:"1"(0x5d48c)/2:"on"(0x5d418,0x5d508)/3:"auto"(0x5d484,0x5d52c)/
// 4:"true"(0x5d440-0x5d454)/6:"always"(0x5d51c-0x5d544)→存 0xbc28a（0x5d4c8/0x5d4ec/
// 0x5d550/0x5d57c）。
// 旧承载=RegisterGhostCursor 注册期 AxEnvFlag 预置进 g_ghostEnabled（与 set_enabled
// 同槽）：env 位会被 setEnabled(false) 清掉、求值时点前移到进程装载期；本批改独立
// 缓存槽（官方 0xbc289/0xbc28a 同构）。
static bool GhostCursorOverlayEnabled() {
  if (g_ghostEnabled) return true;                        // [S] 0x5d2c4-0x5d2e4
  if (g_ghostEnvEvaluated) return g_ghostEnvEnabled;      // [S] 0x5d2ec-0x5d314
  g_ghostEnvEvaluated = true;                             // [S] 0x5d318-0x5d31c
  bool result = false;
  const char *v = getenv("ZCODE_CUA_CURSOR_OVERLAY");     // [S] 0x5d320-0x5d328
  if (v != nullptr) {
    std::string s(v);                                     // [S] 0x5d334-0x5d398
    for (char &c : s) c = (char)tolower((unsigned char)c);  // [S] 0x5d3c8-0x5d3d8
    switch (s.size()) {                                   // [S] 0x5d3f4-0x5d404 长度派发
      case 1: result = s == "1"; break;                   // [S] 0x5d48c-0x5d494
      case 2: result = s == "on"; break;                  // [S] 0x5d418-0x5d420
      case 3: result = s == "auto"; break;                // [S] 0x5d484-0x5d52c
      case 4: result = s == "true"; break;                // [S] 0x5d440-0x5d454
      case 6: result = s == "always"; break;              // [S] 0x5d51c-0x5d544
      default: result = false; break;                     // [S] 0x5d4c0
    }
  }
  g_ghostEnvEnabled = result;                             // [S] 0x5d4c8/0x5d4ec/0x5d550/0x5d57c
  return result;
}
static bool g_ghostMultiCursor = true;  // 官方 0xbbd00（set_multi_session_enabled 0x5d63c 同槽）
static bool g_ghostCapture = false;     // 官方 0xbc281（set_capture 0x5d5f4 写；建窗 sharingType 0x6e444 读）
static bool g_ghostController = false;  // 官方 0xbc282（GhostSetControllerStatus 写；GhostState controllerActive 0x68bcc 读；停泵判定保持位）
static int g_ghostGen = 1;              // 官方 0xbbd08 u64（RebuildScreenWindows 0x6e754 +1）
static int32_t g_ghostPendingFx = 0;     // 官方 0xbc294（涟漪/焦点框在途计数，GhostState.ripples 源 0x68344）'''

N_FRAMES_DECL = r'''// [批次25 ghost25] 官方无全局帧表：三处（AttachGroupToScreen 0x6df1c /
// RippleInternal 0x5f8d4 / show_focus_rect 0x61cf0）均由 screens 逐屏 +0x10 起 0x38B
// 现构 DisplayFrame 表；GhostState.windowFrames 亦直读 screens（0x68cbc）。
// 旧 g_ghostFrames/GhostCollectFrames（CGGetActiveDisplayList 全量，含镜像屏→与
// screens 索引错位）随消费面迁出退役。'''

N_SHARING = r'''      // [批次25 ghost25] [S] 0x6e434-0x6e484：getenv 后先看 capture 位 0xbc281
      //（bit0 置→setSharingType:1）；未置→env NULL→0；env[0]∈{'T','t','1'}→1。
      //（旧稿漏 capture 位——ghostSetCapture 后新屏/重建窗不生效。）
      const char *capEnv = getenv("ZCODE_CUA_GHOST_CAPTURE");
      const bool capture = g_ghostCapture || (capEnv != nullptr &&
                     (capEnv[0] == '1' || capEnv[0] == 'T' || capEnv[0] == 't'));
      [win setSharingType:capture ? NSWindowSharingReadOnly : NSWindowSharingNone];'''

N_FWD = r'''static void AttachGroupToScreen(GhostGroup &g);
static void UpdateGroupLayout(GhostGroup &g);
static void StartAppKitPumpTimer();  // [批次25 ghost25] RippleInternal(0x5fa30)/HideGroup 前置声明
static void GhostStopPumpIfIdle();  // [批次25 ghost25] RippleInternal 移除块(0x6ffcc)前置声明
static void IdleScanTimer(uv_timer_t *);  // [批次25 ghost25] GhostArmIdleScan 重挂回调前置声明
static void GhostBeginGroupIdleFade(GhostGroup &g);'''

N_ATTACH = r'''static void AttachGroupToScreen(GhostGroup &g) {
  // [批次25 ghost25] [S] 0x6ded4 逐指令：screens 空（0x6df00 b.eq）或 groupLayer
  //（+0x20）空（0x6df0c cbz）即返 → frames=screens 逐屏拷贝（0x6df1c-0x6e050）→
  // idx=ScreenIndexForPoint(pos.x(+0x58),pos.y(+0x60))（0x6e05c-0x6e064）→ 负值清零
  //（0x6e068 bic asr#31）→「screenIdx==idx 且 superlayer!=nil」已挂即返（0x6e06c-
  // 0x6e090）→ removeFromSuperlayer + screens[idx].view.layer addSublayer +
  // screenIdx=idx（0x6e094-0x6e0d0）。旧稿差：帧表取 CG 全量帧、多 idx>=size 守卫
  //（官方无——idx 恒在界内）。
  if (g_ghostScreens.empty() || g.groupLayer == nil) return;
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int idx = ghost_geometry::ScreenIndexForPoint(frames, g.motion.pos.x, g.motion.pos.y);
  if (idx < 0) idx = 0;
  if (g.screenIdx == idx && [g.groupLayer superlayer] != nil) return;
  [g.groupLayer removeFromSuperlayer];
  [[g_ghostScreens[(size_t)idx].view layer] addSublayer:g.groupLayer];
  g.screenIdx = idx;
}'''

N_APPLY_ALPHA = r'''// [S] ApplyGroupAlpha 0x6ede4 逐指令（批次25 ghost25 复核）：alpha=idle×occl
//（0x6ee00-0x6ee04）；vis=alpha>0.004（0x6ee08-0x6ee20，0x3f70624dd2f1a9fc）；
// CATransaction begin/disableActions（0x6ee24-0x6ee38）→ groupLayer(+0x20)
// setOpacity:(float)alpha（fcvt s8，0x6ee3c-0x6ee48）→ fxLayers(+0x128) 逐层
// setOpacity（0x6ee4c-0x6ee7c）→ cursorLayer(+0x28) setHidden:NO（0x6ee80）→
// commit（0x6ee8c）→ shown(+0x150)=vis（0x6ee94 strb w21）→ vis 且 screenIdx
//（+0x48）∈[0,screens.size)（0x6eeb4-0x6eedc）→ screens[idx].win
// orderFrontRegardless（0x6eee4 尾跳）。官方入口无 nil 门（msgSend nil=no-op）。
// [批次25 ghost25] shown 在此唯一写点（旧稿由各调用方分散写）；官方无独立
// ordered 标志——GhostState.windowOrderedIn=[screens[0].win isVisible]（0x68c30）。
static void ApplyGroupAlpha(GhostGroup &g) {  // C1SYM12：官方 ApplyGroupAlpha((anonymous namespace)::GhostGroup&) 非 const（体只读，形态对齐）
  double alpha = g.idleAlpha * g.occlusionAlpha;
  float fa = (float)alpha;
  const bool vis = alpha > 0.004;
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.groupLayer setOpacity:fa];
    for (CALayer *l : g.fxLayers) [l setOpacity:fa];
    [g.cursorLayer setHidden:NO];
    [CATransaction commit];
  }
  g.shown = vis;  // [S] 0x6ee94
  if (vis && g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size())
    [g_ghostScreens[(size_t)g.screenIdx].win orderFrontRegardless];
}'''

N_RIPPLE = r'''// [S] GhostClickRippleInternal 0x5f83c 逐指令（批次25 ghost25 复核+对齐）：
// gp 空（0x5f88c）或 screens 空（0x5f888 b.eq→0x5fd0c）即返 → frames=screens 表
//（0x5f8d4-0x5f9d8）→ idx=ScreenIndexForPoint(x,y) 负值清零（0x5f9ec-0x5fa08）→
// fx=GroupFxLayer(g,idx)（0x5fa1c）空即返（0x5fa2c cbz）→ StartAppKitPumpTimer
// 内联（0x5fa30-0x5fa6c：pumpInited(0xbc284)&&!running(0xbc288)→uv_timer_start
// (0,16)）→ 涟漪层 bounds(-6,-6,12,12)/position=(x−screens[0].win.frame.origin.x,
// primaryH−y−screens[0].win.frame.origin.y)（0x5fa9c-0x5fad0：窗帧取 [x21]=
// screens.begin()，非 screens[idx]）/cornerRadius 6（0x5fad4）/borderColor=
// GroupStrokeColor(g,0.8)（0x5fae0-0x5fb18）/borderWidth 2（0x5fb24）→ fx
// addSublayer（0x5fb38）→ pendingFx(0xbc294)+1（0x5fb3c-0x5fb48）→ CAAnimationGroup
// {transform.scale @1→@3.5、opacity @1→@0}各 0.4s removedOnCompletion forKey:
// @"ripple"（0x5fb4c-0x5fc74）→ dispatch_after(main, 0x1dcd6500ns=0.5s) 移除块
// 0x6ff94（removeFromSuperlayer+pendingFx−1+停泵判定）。
// 旧稿差：无启泵、窗帧取 screens[idx]、涟漪专用计数与 focusRect 计数分槽。
static void GhostClickRippleInternal(GhostGroup *gp, double x,
                                     double y) {  // xuming-batch13：官方 GhostClickRippleInternal(GhostGroup*, double, double)@0x5f83c 指针形态——键组内自取
  if (gp == nullptr || g_ghostScreens.empty()) return;
  GhostGroup &g = *gp;
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int idx = ghost_geometry::ScreenIndexForPoint(frames, x, y);
  if (idx < 0) idx = 0;
  CALayer *fx = GroupFxLayer(g, idx);
  if (fx == nil) return;
  StartAppKitPumpTimer();  // [S] 0x5fa30-0x5fa6c
  @autoreleasepool {
    CALayer *rip = [CALayer layer];
    [rip setBounds:CGRectMake(-6, -6, 12, 12)];
    double primaryH = PrimaryScreenFrame().size.height;
    NSRect wf = [g_ghostScreens[0].win frame];  // [S] 0x5faac ldr [x21]=screens.begin()
    [rip setPosition:CGPointMake(x - wf.origin.x, primaryH - y - wf.origin.y)];
    [rip setCornerRadius:6];
    NSColor *stroke = GroupStrokeColor(g, 0.8);
    [rip setBorderColor:[stroke CGColor]];
    [rip setBorderWidth:2];
    [fx addSublayer:rip];
    g_ghostPendingFx += 1;  // [S] 0x5fb3c-0x5fb48
    CABasicAnimation *scaleA =
        [CABasicAnimation animationWithKeyPath:@"transform.scale"];
    scaleA.fromValue = @1;  // [S] A3 批 0x5fb6c setFromValue: = intobj @1（0xb62d8）
    scaleA.toValue = @3.5;  // [S] 0xb6388 doubleobj
    scaleA.duration = 0.4;  // [S] 0x3fd999999999999a
    CABasicAnimation *fadeA = [CABasicAnimation animationWithKeyPath:@"opacity"];
    fadeA.fromValue = @1;  // [S] A3 批 0x5fbc0 setFromValue: = intobj @1（0xb62d8）
    fadeA.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
    fadeA.duration = 0.4;
    CAAnimationGroup *grp = [CAAnimationGroup animation];
    grp.animations = @[scaleA, fadeA];
    grp.duration = 0.4;
    grp.removedOnCompletion = YES;
    [rip addAnimation:grp forKey:@"ripple"];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
      // [S] block 0x6ff94：removeFromSuperlayer（0x6ffb0）→ pendingFx−1（0x6ffb4-
      // 0x6ffc4，b.lt 下溢不写回）→ 停泵判定（0x6ffcc-0x70110；减后仍非零=
      // wasNonZero 并入 users>0 同义位）。[E] 官方 C/ghost/clickRipple state970
      // ripples=0——node 宿主 main queue 块经 PumpNSRunLoop 的
      // CFRunLoopRunInMode 实际被执行。
      [rip removeFromSuperlayer];
      if (g_ghostPendingFx > 0) g_ghostPendingFx -= 1;
      GhostStopPumpIfIdle();
    });
  }
}'''

N_PUMP = r'''// [批次25 ghost25] 泵状态面（官方 0xbc280 族逐字节；符号反查见 md §三 表）：
//   句柄/inited 位四对（EnsureAppKitPump 0x5cf58-0x5d048 逐段，add 偏移实算）：
//     0xbc380 泵 timer        —— inited 位 0xbc284（x20+0xfc）、running 位 0xbc288（+0x8=0xbc290 int32 pumpUsers）
//     0xbc418 idle 扫描 timer  —— inited 位 0xbc285（x20+0x193）
//     0xbc4b0 备位 timer       —— inited 位 0xbc286（x20+0x22a）；[S] 全二进制引用枚举：仅本函数
//              init/unref，无任何 start/stop/访问点（官方同构保留，见 GhostSpareTimer 注）
//     0xbc548 可见性探测 timer —— inited 位 0xbc287（x20+0x2c1）、running 位 0xbc28b
//   0xbc283 prepareInited；0xbc294 int32 pendingFx（涟漪/焦点框在途计数，GhostState.ripples 源 0x68344）
// 旧稿差：0xbc284（=pumpInited）被误读为 enabled 门（ProbeMarkVisible/
// BeginTracked 多出 enabled 门）；泵/扫描定时器惰性 init 在 napi event loop。
static uv_prepare_t g_ghostPrepare;
static bool g_ghostPrepareInited = false;   // 官方 0xbc283
static uv_timer_t g_ghostPumpTimer;         // 官方句柄 0xbc380
static bool g_ghostPumpInited = false;      // 官方 0xbc284
static bool g_ghostPumpRunning = false;     // 官方 0xbc288 bit0
static int32_t g_ghostPumpUsers = 0;        // 官方 0xbc290（pump_acquire/release 引用计数）
static uv_timer_t g_ghostIdleScanTimer;     // 官方句柄 0xbc418
static bool g_ghostIdleScanInited = false;  // 官方 0xbc285
static uv_timer_t g_ghostSpareTimer;        // 官方句柄 0xbc4b0（inited 位 0xbc286）——见下注
static bool g_ghostSpareInited = false;     // 官方 0xbc286
static uv_timer_t g_ghostVisTimer;          // 官方句柄 0xbc548
static bool g_ghostVisInited = false;       // 官方 0xbc287
static bool g_ghostVisRunning = false;      // 官方 0xbc28b bit0
static std::atomic<uint8_t> g_ghostProbeInFlight{0};   // 官方 0xbc28c（ldsetab 0x6efb4）
static std::atomic<uint8_t> g_ghostProbeRescan{0};     // 官方 0xbc28d（stlrb 0x6f378）
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义；官方 EnsureAppKitPump()@0x5cefc
static void EnsureAppKitPump() {
  // [批次25 ghost25] [S] 0x5cf08-0x5d054：uv_default_loop（0x5cf08）→ !prepareInited:
  // uv_prepare_init（0x5cf68）/uv_prepare_start(PumpNSRunLoop)（0x5cf78）/uv_unref
  //（0x5cf80）→ !pumpInited: uv_timer_init(+0xfc)（0x5cfa8）/uv_unref（0x5cfac）→
  // !idleScanInited: uv_timer_init(+0x193)（0x5cfd8）/uv_unref → ![0xbc286]:
  // uv_timer_init(+0x22a=0xbc4b0)（0x5d000/0x5d008）/uv_unref（0x5d00c）→ ![0xbc287]:
  // uv_timer_init(+0x2c1=0xbc548)（0x5d030/0x5d038）/uv_unref（0x5d03c）。计 1×
  // uv_prepare_init+4×uv_timer_init、5×uv_unref，同 loop（node 主线程=default loop）。
  uv_loop_t *loop = uv_default_loop();
  if (!g_ghostPrepareInited) {
    uv_prepare_init(loop, &g_ghostPrepare);
    uv_prepare_start(&g_ghostPrepare, PumpNSRunLoop);  // [S] 0x5cf78 直接回调形态
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPrepare));
    g_ghostPrepareInited = true;
  }
  if (!g_ghostPumpInited) {
    uv_timer_init(loop, &g_ghostPumpTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPumpTimer));  // [S] 0x5cfac
    g_ghostPumpInited = true;
  }
  if (!g_ghostIdleScanInited) {
    uv_timer_init(loop, &g_ghostIdleScanTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostIdleScanTimer));
    g_ghostIdleScanInited = true;
  }
  if (!g_ghostSpareInited) {  // [S] 0x5cff8-0x5d018：官方第 4 个 timer 句柄（0xbc4b0）仅在此 init+
    // unref——全二进制对 0xbc286/0xbc4b0 的引用枚举无任何 start/stop（dead handle 在官方
    // 即如此）。本仓同构 init 以保持 EnsureAppKitPump 调用面（4×uv_timer_init、5×uv_unref）
    // 与启动期句柄布局一致；不接回调。
    uv_timer_init(loop, &g_ghostSpareTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostSpareTimer));
    g_ghostSpareInited = true;
  }
  if (!g_ghostVisInited) {
    uv_timer_init(loop, &g_ghostVisTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostVisTimer));
    g_ghostVisInited = true;
  }
}
// [批次25 ghost25] 任一组可见（alpha>0.004）——官方 HideGroup 0x62d14-0x62d50 /
// hide 0x62abc-0x62ae4 / remove_session 0x60358-0x60390 / SetControllerStatus
// 0x6719c-0x671f0 内联同式。
static bool GhostAnyGroupVisible() {
  for (const auto &kv : g_ghostGroups)
    if (kv->idleAlpha * kv->occlusionAlpha > 0.004) return true;
  return false;
}
// [批次25 ghost25] 停泵判定（官方 9 处内联同式：pump_release 0x5d15c-0x5d298 /
// end_action_session 0x61ab8-0x61bec / remove_session 0x603fc-0x60530 / focusRect
// 块 0x628e4-0x62a28 / hide 0x62b3c-0x62c90 / HideGroup 0x62db4-0x62ef0 / ripple
// 块 0x6ffcc-0x70110 / IdleScanTimer 0x70540-0x70658 / 淡出块 0x70764+）：
// ①任一组 idle×occl>0.004 或 moving||settling → 不停；②否则任一组 actionKind!=0
// → 不停；③pumpInited 且（①②真 || pumpUsers>0 || !running）→ 不停；④controllerHold
//（0xbc282）或 pendingFx（0xbc294）>0 → 不停；⑤uv_timer_stop(+0xf8)+running=0。
// ripple/focusRect 块的 wasNonZero（减后仍非零）= ④的 pendingFx>0 同义。
static void GhostStopPumpIfIdle() {
  bool keep = false;
  for (const auto &kv : g_ghostGroups) {
    const GhostGroup &g = *kv;
    if (g.idleAlpha * g.occlusionAlpha > 0.004 || g.motion.moving || g.motion.settling) {
      keep = true;
      break;
    }
  }
  if (!keep) {
    for (const auto &kv : g_ghostGroups) {
      if (kv->actionKind != 0) { keep = true; break; }
    }
  }
  if (!g_ghostPumpInited || keep || g_ghostPumpUsers > 0 || !g_ghostPumpRunning) return;
  if (g_ghostController || g_ghostPendingFx > 0) return;
  uv_timer_stop(&g_ghostPumpTimer);
  g_ghostPumpRunning = false;
}
// [批次25 ghost25] 停可见性探测定时器（官方 remove_session 0x6038c-0x603cc /
// hide 0x62ae4-0x62b18 / HideGroup 0x62d54-0x62d88 / IdleScanTimer 0x70688-0x706ec
// 同式；触发条件由调用方判定）：visInited&&visRunning → uv_timer_stop(+0x2bd)
// +running=0（strb wzr,[x19],#0x2 后 x19=0xbc28d）+probeRescan(0xbc28d)=0（stlrb）。
static void GhostStopVisTimer() {
  if (!g_ghostVisInited || !g_ghostVisRunning) return;
  uv_timer_stop(&g_ghostVisTimer);
  g_ghostVisRunning = false;
  g_ghostProbeRescan.store(0, std::memory_order_release);
}
// [批次25 ghost25] idle 扫描一次拍重挂（官方 RenewActivityLease 0x5ef3c-0x5efd0 与
// IdleScanTimer 续约路径 0x702c4-0x70530 内联同式）：idleScanInited → 取全体
// flag160&1 组最小 lease → 有则 remain=min−uv_now（<=0 取 1）uv_timer_start(cb,remain,0)。
static void GhostArmIdleScan() {
  if (!g_ghostIdleScanInited) return;
  uint64_t minLease = 0;
  bool any = false;
  for (const auto &kv : g_ghostGroups) {
    if (!(kv->firstCheckSynced & 1)) continue;
    if (!any || kv->leaseAtMs < minLease) minLease = kv->leaseAtMs;
    any = true;
  }
  if (!any) return;
  int64_t remain = (int64_t)minLease - (int64_t)uv_now(uv_default_loop());
  uv_timer_start(&g_ghostIdleScanTimer, IdleScanTimer,
                 (uint64_t)(remain > 0 ? remain : 1), 0);
}
// [批次25 ghost25] 主线程封送（官方 C-ABI 直体无门——helper 宿主/后台线程调用面的
// 既有语义承载，形态差登记）：离主时 dispatch_sync 到主线程执行 reenter 后返回 true
//（调用方即返）；主线程返回 false（调用方继续执行本函数体内联逻辑）。reenter 只做
// 一次尾调用重入同名 C 函数，函数体单份留在同名符号内——旧 PipRunOnMainSync(^{…})
// 形态把函数体编进 block invoke 符号，代码轴同名配对面恒为薄壳（[E] 复测：
// _ghost_cursor_show_focus_rect 官464/我21，而 ___…_block_invoke 我377）。
template <typename F> static inline bool GhostMarshalToMain(F reenter) {
  if ([NSThread isMainThread]) return false;
  dispatch_sync(dispatch_get_main_queue(), reenter);
  return true;
}'''

N_HIDE = r'''// [S] HideGroup@0x62cac 逐指令（批次25 ghost25 全量对齐）：hideCount(+0x168)+1
//（0x62cc4-0x62ccc）→ idle/occl(+0x140/+0x148)=0（0x62cd4 stp xzr,xzr）、
// shown(+0x150)=0（0x62cd8）→ target 12B(+0x154)+flag160(+0x160)+probeSynced
//（+0x161）+probeRipplePending(+0x162) 清零（0x62cdc str xzr / 0x62ce0 stur xzr,#7）
// → groupLayer removeAnimationForKey:@"idleFade"（0x62ce4-0x62cf0，无 nil 门）→
// ApplyGroupAlpha（0x62cf8）→ cursorLayer setHidden:YES（0x62cfc-0x62d04）→
// alsoOrderOut 且无组 alpha>0.004（0x62d14-0x62d50）：停 visTimer（0x62d54-0x62d88）
// +全窗 orderOut:nil（0x62d8c-0x62db0）→ 停泵判定（0x62db4-0x62ef0）。
// 旧稿=纯渲染面（状态清零由各调用方分散写；无 hideCount/target/flag160 清零、
// 无停 visTimer、无停泵）。
static void HideGroup(GhostGroup &g, bool alsoOrderOut) {  // xuming-batch13：官方 HideGroup(GhostGroup&, bool)@0x62cac
  g.hideCount += 1;
  g.idleAlpha = 0;
  g.occlusionAlpha = 0;
  g.shown = false;
  g.target = GhostTarget{};
  g.firstCheckSynced = false;
  g.probeSynced = false;
  g.probeRipplePending = false;
  [g.groupLayer removeAnimationForKey:@"idleFade"];
  ApplyGroupAlpha(g);
  [g.cursorLayer setHidden:YES];
  if (alsoOrderOut && !GhostAnyGroupVisible()) {
    GhostStopVisTimer();
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x62da4 w2=0
  }
  GhostStopPumpIfIdle();
}'''

N_LEASE_DECL = r'''static void IdleScanTimer(uv_timer_t *);  // [批次25 ghost25] 泵状态面已前移（EnsureAppKitPump 段）'''

N_RETIRED_NOTE_SYNC = r'''// [批次25 ghost25] 旧 GhostTrySyncFirstCheck(flags 兼容入口) 退役：官方
// RenewActivityLease 0x5eed4 直调 TrySyncFirstCheck(g, g.target)。'''

N_RENEW = r'''// [S] RenewActivityLease@0x5eeb4 逐指令（批次25 ghost25 全量对齐，官方单参
// 形态=唯一定义；旧 env 形承载退役）：
// ①flag160(+0x160) bit0 未置（0x5eec8 tbz）：target.flags(+0x154)==0→occl=1
//   （0x5eef4）；否则 TrySyncFirstCheck(g,g.target)（0x5eedc）真→1 假→0（fcsel）
// ②flag160=1（0x5ef00）、idle(+0x140)=1（0x5ef04-0x5ef08）
// ③[groupLayer removeAnimationForKey:@"idleFade"]（0x5ef0c-0x5ef18，无 nil 门）
// ④ApplyGroupAlpha（0x5ef20）
// ⑤lease(+0x178)=uv_now(uv_default_loop)+20000（0x5ef24-0x5ef34）
// ⑥idleScanInited（0x5ef3c）→ 全体已同步组最小 lease 一次拍重挂（0x5ef48-0x5efd0）
// ⑦target.flags!=0（0x5efd4 cbz 跳过）→ StartAppKitPumpTimer 内联（0x5efdc-
//   0x5f01c）→ visInited&&!visRunning（0x5f020-0x5f038）→ uv_timer_start
//   (+0x2bd=0xbc548, VisibilityTimer, 0, repeat=0x64=100ms)（0x5f03c-0x5f05c）
// ⑧尾跳 ScheduleVisibilityProbe（0x5f06c）
// 旧稿差：无 ⑦ 探测定时器（100ms 周期）；泵/扫描用 napi loop 缓存。
static void RenewActivityLease(GhostGroup &g) {
  if (!(g.firstCheckSynced & 1)) {
    g.occlusionAlpha = g.target.flags == 0 ? 1.0
                      : (TrySyncFirstCheck(g, g.target) ? 1.0 : 0.0);
  }
  g.firstCheckSynced = true;
  g.idleAlpha = 1.0;
  [g.groupLayer removeAnimationForKey:@"idleFade"];
  ApplyGroupAlpha(g);
  g.leaseAtMs = uv_now(uv_default_loop()) + 20000;
  GhostArmIdleScan();
  if (g.target.flags != 0) {
    StartAppKitPumpTimer();
    if (g_ghostVisInited && !g_ghostVisRunning) {
      uv_timer_start(&g_ghostVisTimer, VisibilityTimer, 0, 100);  // [S] 0x5f054 mov w3,#0x64
      g_ghostVisRunning = true;
    }
  }
  ScheduleVisibilityProbe();
}'''

N_IDLE_SCAN = r'''// [批次25 ghost25] [S] IdleScanTimer@0x70204 逐指令（全量对齐）：now=uv_now
//（0x70224）→ groups 空→尾段（0x7023c）→ 逐组 flag160!=1 跳过（0x7028c）：
// lease>now（0x7029c b.hi）→ 记入最小 lease（0x70268-0x7027c）→ 过期且 actionKind==1
//（0x702a4 cmp #1）：续约 lease=uv_now+20000（0x702b0-0x702c0）+ idleScanInited 时按
// 全体最小 lease 重挂一次拍（0x702c4-0x70530）→ 过期且 kind!=1：淡出（0x70330 起
// 内联 BeginGroupIdleFade 体）→ 循环毕 any→按最小 lease 重挂（0x70664-0x70684）→
// 尾段：无任一组 flag160&1 → 停 visTimer（0x70688-0x706ec）。
// 旧稿差：续约路径漏重挂、尾段无停探测、旧「淡出后即时停泵」只在淡出路径。
static void IdleScanTimer(uv_timer_t *) {
  if (g_ghostGroups.empty()) return;
  const uint64_t now = uv_now(uv_default_loop());
  bool any = false;
  uint64_t minLease = 0;
  for (const auto &kv : g_ghostGroups) {
    GhostGroup &g = *kv;
    if (!(g.firstCheckSynced & 1)) continue;
    if (g.leaseAtMs > now) {
      if (!any || g.leaseAtMs < minLease) minLease = g.leaseAtMs;
      any = true;
      continue;
    }
    if (g.actionKind == 1) {  // [S] 0x702a8 → 续约（beginAction arg0==1 keep-alive）
      g.leaseAtMs = uv_now(uv_default_loop()) + 20000;
      GhostArmIdleScan();
      continue;
    }
    GhostBeginGroupIdleFade(g);
  }
  if (any) {
    int64_t remain = (int64_t)minLease - (int64_t)now;
    uv_timer_start(&g_ghostIdleScanTimer, IdleScanTimer,
                   (uint64_t)(remain > 0 ? remain : 1), 0);
  }
  bool anySynced = false;
  for (const auto &kv : g_ghostGroups) {
    if (kv->firstCheckSynced & 1) { anySynced = true; break; }
  }
  if (!anySynced) GhostStopVisTimer();  // [S] 0x70688-0x706ec
}'''

N_IDLE_FADE = r'''// [S] 淡出体（IdleScanTimer 0x70330-0x70538 内联；block 符号名
// BeginGroupIdleFade(GhostGroup&)_block_invoke@0x70754 证源码为独立函数）——批次25
// ghost25 全量对齐：hideCount+1（0x70330-0x70338）→ flag160/probeSynced 清零
//（0x7033c strh wzr,+0x160）→ probeRipplePending=0（0x70340）→ shown(+0x150)=0
//（0x70344）→ groupLayer 空或 idle<=0（0x70348-0x70358）→ 跳渲染段（状态面已清）
// → StartAppKitPumpTimer 内联（0x7035c-0x703a0）→ alpha=idle×occl（0x703a4-
// 0x703ac）→ idle(+0x140)=0（0x703b0 str xzr 8B——仅 idle，occl 不动）→ alpha>
// 0.004：CATransaction 置 0+组层/fx 层 setOpacity:0（0x703c0-0x70420）+CABasicAnimation
// "opacity" from=[NSNumber numberWithDouble:alpha]（0x70444-0x70480）to=@0 duration
// =0.18（0x3fc70a3d70a3d70a）removedOnCompletion forKey:@"idleFade"（0x70484-
// 0x704d4）+dispatch_after(main, 0x0db5857fns=0.23s) 停泵判定块（0x704d8-0x704f8）
// → alpha<=0.004：ApplyGroupAlpha（0x70538）→ 停泵判定（0x70540-0x70660）。
// 旧稿差：少启泵、少 0.23s 块、alpha<=0.004 支无停泵、未清 probeSynced/pending。
static void GhostBeginGroupIdleFade(GhostGroup &g) {
  g.hideCount += 1;
  g.firstCheckSynced = false;
  g.probeSynced = false;
  g.probeRipplePending = false;
  g.shown = false;
  if (g.groupLayer == nil || g.idleAlpha <= 0.0) return;
  StartAppKitPumpTimer();
  const double alpha = g.idleAlpha * g.occlusionAlpha;
  g.idleAlpha = 0;  // [S] 0x703b0 str xzr,+0x140（8B：occl 保留）
  if (alpha > 0.004) {
    @autoreleasepool {
      [CATransaction begin];
      [CATransaction setDisableActions:YES];
      [g.groupLayer setOpacity:0.0];
      for (CALayer *slot : g.fxLayers) [slot setOpacity:0.0];
      [CATransaction commit];
      CABasicAnimation *fade =
          [CABasicAnimation animationWithKeyPath:@"opacity"];
      fade.fromValue = [NSNumber numberWithDouble:alpha];
      fade.toValue = @0.0;
      fade.duration = 0.18;
      fade.removedOnCompletion = YES;
      [g.groupLayer addAnimation:fade forKey:@"idleFade"];
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.23 * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
      GhostStopPumpIfIdle();  // [S] block 0x70754
    });
    return;
  }
  ApplyGroupAlpha(g);
  GhostStopPumpIfIdle();
}'''

N_PUMP_TIMER = r'''// —— 5h 泵与反馈管线 ——
// [S] 官方线程模型：EnsureAppKitPump（0x5cefc）在 uv_default_loop 挂 uv_prepare
//（PumpNSRunLoop 排空 NSApp 事件+CFRunLoopRunInMode）+ 泵/扫描/探测三 timer 句柄；
// StartAppKitPumpTimer（0x5d0c8）pumpInited&&!running→uv_timer_start(cb,0,16ms)，
// 已运行则跳过；PumpNSRunLoopTimer（0x6de38）=PumpNSRunLoop+每组（moving||
// settling）CursorMotion::Tick(dt=0.016，0x6de68 0x3f90624dd2f1a9fc)+AttachGroupToScreen
// +UpdateGroupLayout。停泵=GhostStopPumpIfIdle 公共谓词（9 处内联）。
// Tick 与 NAPI 调用同在 JS 线程（uv loop 串行），无锁。
static void PumpNSRunLoopTimer(uv_timer_t *) {
  PumpNSRunLoop(nullptr);  // [S] PumpNSRunLoopTimer 0x6de48 首拍排空 NSApp 事件
  for (auto &kv : g_ghostGroups) {
    CursorMotion &m = kv->motion;
    // [S] PumpNSRunLoopTimer 0x6dea8-0x6de9c：moving||settling 组 Tick 后
    // AttachGroupToScreen+UpdateGroupLayout（非 animating 组整体跳过）
    if (m.moving || m.settling) {
      m.Tick(0.016, kGmMotionParams);
      AttachGroupToScreen(*kv);
      UpdateGroupLayout(*kv);
    }
  }
}
static void EnsureGhostInit();
static void RenewActivityLease(GhostGroup &g);
// [批次25 ghost25] [S] StartAppKitPumpTimer@0x5d0c8：pumpInited(0xbc284)!=1 或
// running(0xbc288 bit0) 已置 → 返；否则 uv_timer_start(+0xf8,PumpNSRunLoopTimer,0,16)
// +running=1（0x5d0f0-0x5d114）。无 enabled 门。
static void StartAppKitPumpTimer() {
  if (!g_ghostPumpInited || g_ghostPumpRunning) return;
  uv_timer_start(&g_ghostPumpTimer, PumpNSRunLoopTimer, 0, 16);
  g_ghostPumpRunning = true;
}'''

N_PROBE_VISIBLE = r'''  g.probeSynced = true;
  StartAppKitPumpTimer();  // [批次25 ghost25] [S] 0x6fc8c-0x6fcb4：pumpInited&&!running 即启——无 enabled 门（0xbc284=pumpInited，旧稿误读为 enabled）'''

N_GROUP_FOR_REQUEST = r'''static GhostGroup *GroupForRequest() {
  // [批次25 ghost25] [S] GroupForRequest@0x5e7d8 逐指令：EnsureGhostInit（0x5e7f0）
  // → key="default"；multiSession(0xbbd00) 置且请求会话(0xbc2f0)非空非"default"
  //（0x5e7f8-0x5e854）→ key=请求会话拷贝（0x5e858 SSO/0x5e8bc 长串）→ key 非空非
  // "default" 且 deny 名单(0xbc2d8)命中（0x5e95c-0x5e9c8）→ nullptr（0x5e9d0）→
  // 0x5e9dc 找（线性 memcmp）命中返 → 未命中 new GhostGroup（默认 screenIdx=-1/
  // occlusionAlpha=1/timeScale=1，0x5ea6c-0x5eb08）+sessionKey=key（0x5eb10）+
  // multi=(key!="default")（0x5eb14-0x5eb68）+BuildGroupLayers（0x5eb70）+push_back
  //（0x5eb78）。旧稿差：无 deny 门、建组不建层、非 default 请求会话 multi 恒 false。
  EnsureGhostInit();
  std::string key = "default";
  if (g_ghostMultiCursor && !g_ghostRequestSession.empty() && g_ghostRequestSession != "default")
    key = g_ghostRequestSession;
  if (key.empty() || key == "default" || !GhostSessionRemoved(key))
    return GhostFindOrCreateGroup(key);
  return nullptr;
}'''

N_TRACKED = r'''static void BeginTrackedFeedback(GhostGroup &g,
                                 double x, double y, const GhostTarget &t,
                                 bool ripple) {  // xuming-batch13：官方 BeginTrackedFeedback(GhostGroup&,double,double,GhostTarget const&,bool)@0x6071c——键组内自取（体内键仅涟漪调用用，H9 已改组指针形）
  // [批次25 ghost25] [S] 0x6071c 逐指令（全量对齐）：EnsureGhostInit（0x6074c）→
  // sameTarget=flag160&1 且组 target 三元组==t（0x60750-0x60788 cset）→ 栈上
  // MotionParams{0.3,0.3,0.25,0,0.72,900,300,200,0.8}（0x60794-0x607cc）→ !hasPos
  //（0x607d4 tbnz 跳过）：CurrentDisplayFrames（0x607e4）→idx=ScreenIndexForPoint
  //（0x607f4）→idx>=0 取帧/否则 nullptr（0x607f8 tbnz#31）→SeedPosition→SnapTo
  //（−3π/4，0x60838-0x60854）→ MoveTo(x,y,−3π/4)（0x6088c）→ lastPoint=(x,y)+
  // pointValid=1（0x60890/0x60898）→ AttachGroupToScreen+UpdateGroupLayout（0x608a0/
  // 0x608a8）→ flag160=1（0x608ac）→ !sameTarget（0x608b0）：hideCount+1、组
  // target=t（0x608c0-0x608d0）、probeSynced/probeRipplePending=0（0x608d8 strh）、
  // misses=0（0x608dc）→ TrySyncFirstCheck（0x608e8）：真→泵起（0x608f0-0x60930）
  // +occl=1+misses=0+ApplyGroupAlpha+probeSynced=1（0x60934-0x6094c）；假→occl=0
  // +shown=0（0x609e4/0x609e8）+ripple 时 pending=0（0x609ec）→ ripple→pending=1
  //（0x60950-0x60958）→ probeSynced==1（0x6095c）：泵起+occl=1+misses=0+
  // ApplyGroupAlpha（0x60968-0x609bc）+pending==1→清位+GhostClickRippleInternal
  //（0x609c0-0x609dc）→ RenewActivityLease（0x609f8）。
  // 旧稿差：尾写 placed/idle/screenIdx（官方无）；泵起带 enabled 门。
  EnsureGhostInit();
  const bool sameTarget = (g.firstCheckSynced & 1) && g.target.flags == t.flags &&
                          g.target.kind == t.kind && g.target.j == t.j;
  if (!g.motion.hasPos) {
    const std::vector<GhostFrame> frames = CurrentDisplayFrames();
    const int idx = ghost_geometry::ScreenIndexForPoint(frames, x, y);
    double sx = 0.0, sy = 0.0;
    ghost_geometry::SeedPosition(x, y, idx >= 0 ? &frames[(size_t)idx] : nullptr, &sx, &sy);
    g.motion.SnapTo(sx, sy, -2.356194490192345);
  }
  g.motion.MoveTo(x, y, -2.356194490192345, kGmMotionParams);
  g.lastPoint = CGPointMake(x, y);
  g.pointValid = true;
  AttachGroupToScreen(g);
  UpdateGroupLayout(g);
  g.firstCheckSynced = true;
  if (!sameTarget) {
    g.hideCount++;
    g.target = t;
    g.probeSynced = false;
    g.probeRipplePending = false;
    g.occlusionUncertainMisses = 0;
    if (TrySyncFirstCheck(g, t)) {
      StartAppKitPumpTimer();
      g.occlusionAlpha = 1.0;
      g.occlusionUncertainMisses = 0;
      ApplyGroupAlpha(g);
      g.probeSynced = true;
    } else {
      g.occlusionAlpha = 0.0;
      g.shown = false;
      if (ripple) g.probeRipplePending = false;
    }
  }
  if (ripple) g.probeRipplePending = true;  // [S] 0x60950-0x60958（fresh 块之后无条件）
  if (g.probeSynced) {
    StartAppKitPumpTimer();
    g.occlusionAlpha = 1.0;
    g.occlusionUncertainMisses = 0;
    ApplyGroupAlpha(g);
    if (g.probeRipplePending) {
      g.probeRipplePending = false;
      GhostClickRippleInternal(&g, x, y);
    }
  }
  RenewActivityLease(g);
}'''

N_DIRECT = r'''__attribute__((used))  // [批次25 ghost25] 官方独立 t 0x63674 在位——单调用点(GhostMoveCommon)下防 -O 内联消除
// [S] BeginDirectFeedback@0x63674 逐指令（全量对齐）：
// EnsureGhostInit（0x6369c）→ hideCount+1（0x636a0）→ flag160=1（0x636b0）→
// target={0,0,0}（0x636b4 str wzr/0x636b8 str xzr）→ probeSynced=1、
// probeRipplePending=0（0x636bc strh w22=0x0001 → [0x161]=1,[0x162]=0）→ 栈上
// MotionParams（0x636c4-0x636f8）→ !hasPos：CurrentDisplayFrames+ScreenIndexForPoint
// +SeedPosition+SnapTo（0x63704-0x63784）→ MoveTo（0x637bc）→ lastPoint/pointValid
//（0x637c0/0x637c4）→ AttachGroupToScreen+UpdateGroupLayout（0x637cc/0x637d4）→
// StartAppKitPumpTimer 内联（0x637d8-0x63818）→ occl=1（0x63820）+misses=0
//（0x63824）→ ApplyGroupAlpha（0x6382c）→ RenewActivityLease（0x63834）→ ripple
// → GhostClickRippleInternal（0x63838-0x63848）。
// 旧 GhostMotionBeginGlide(env) 包装层退役（官方无此层；泵四 handle 已在
// EnsureAppKitPump 一次 init，无需 napi loop）。
static void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple) {
  EnsureGhostInit();
  g.hideCount++;
  g.firstCheckSynced = true;
  g.target = GhostTarget{};
  g.probeSynced = true;
  g.probeRipplePending = false;
  if (!g.motion.hasPos) {
    const std::vector<GhostFrame> frames = CurrentDisplayFrames();
    const int idx = ghost_geometry::ScreenIndexForPoint(frames, tx, ty);
    double sx = 0.0, sy = 0.0;
    ghost_geometry::SeedPosition(tx, ty, idx >= 0 ? &frames[(size_t)idx] : nullptr, &sx, &sy);
    g.motion.SnapTo(sx, sy, -2.356194490192345);
  }
  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);
  g.lastPoint = CGPointMake(tx, ty);
  g.pointValid = true;
  AttachGroupToScreen(g);
  UpdateGroupLayout(g);
  StartAppKitPumpTimer();
  g.occlusionAlpha = 1.0;
  g.occlusionUncertainMisses = 0;
  ApplyGroupAlpha(g);
  RenewActivityLease(g);
  if (ripple) GhostClickRippleInternal(&g, tx, ty);
}'''

N_ENSURE_INIT = r'''static void EnsureGhostInit() {
  // [批次25 ghost25] [S] EnsureGhostInit@0x5ebd0 逐指令（全量对齐）：幂等门=
  // screens 非空（0x5ebe8-0x5ebf8 ldp/cmp/b.eq→直返；旧稿 ready 标志位）→
  // @autoreleasepool：[NSApplication sharedApplication]（0x5ec20）+
  // setActivationPolicy:1（Accessory，0x5ec34）+finishLaunching（0x5ec40）→
  // RebuildScreenWindows（0x5ec44）→ groups 无 "default" 组时建（0x5ec48-0x5ed90：
  // new GhostGroup 默认态+sessionKey="default"+multi=false+BuildGroupLayers+
  // push_back）→ NSNotificationCenter defaultCenter addObserverForName:
  // NSApplicationDidChangeScreenParametersNotification object:nil queue:mainQueue
  // usingBlock:→RebuildScreenWindows（0x5ed94-0x5ede8）→ EnsureAppKitPump（0x5ee18）。
  // 触发面实测：init/GroupForRequest/GroupForExplicitSession/Begin*Feedback/
  // update_badge 外的 begin/update/beginAction 路径、SetControllerStatus 非空支。
  if (!g_ghostScreens.empty()) return;
  @autoreleasepool {
    GhostPrepareNSApp();
    RebuildScreenWindows();
    if (FindGroup("default") == nullptr) GhostNewGroup("default", false);
    // [S] 0x5ed94-0x5ede8：NSApplicationDidChangeScreenParametersNotification →
    // 主队列 block 调 RebuildScreenWindows（探针环境不触发，形态对齐）
    static id s_ghostScreenObserver = nil;
    if (s_ghostScreenObserver == nil) {
      s_ghostScreenObserver = [[NSNotificationCenter defaultCenter]
        addObserverForName:NSApplicationDidChangeScreenParametersNotification
                    object:nil queue:[NSOperationQueue mainQueue]
               usingBlock:^(NSNotification *) {
        RebuildScreenWindows();
      }];
    }
    EnsureAppKitPump();  // [S] 0x5ee18：EnsureGhostInit 尾部挂 AppKit 泵
  }
}'''
N_FIELD_CURSOR_CONTAINER = r'''  CALayer *cursorContainer = nil;  // +0x30 光标容器（keyPulse 动画宿主；层级 groupLayer→cursorContainer→cursorLayer，[S] 0x5e4b4-0x5e500）'''

N_FIELD_BADGE = r'''  CALayer *badgeLayer = nil;       // +0x38 badge 胶囊容器（背景+边框+圆角，内含文本层 +0x40——[批次25 ghost25] [S] 0x5e4ac-0x5e5e4/0x5f2f8-0x5f474：官方无独立背景层）'''

N_CREATENOTE = r'''  // [批次25 ghost25] createSeq 退役（d3 批后无读者：GhostState 迭代序=vector 插入序）。'''

N_SCREENS_FN = r'''static std::vector<GhostScreenWindow> g_ghostScreens;
// [批次25 ghost25] [S] 官方三处（AttachGroupToScreen 0x6df1c / RippleInternal
// 0x5f8d4 / show_focus_rect 0x61cf0）同式：screens 逐屏 +0x10 起 0x38B 现构
// DisplayFrame 表（官方为栈上 vector 现构；本函数值返等价承载）。
static std::vector<GhostFrame> GhostScreenFrames() {
  std::vector<GhostFrame> frames;
  frames.reserve(g_ghostScreens.size());
  for (const GhostScreenWindow &sw : g_ghostScreens)
    frames.push_back(GhostFrame{sw.x, sw.y, sw.w, sw.h});
  return frames;
}'''

N_GROUP_HELPERS = r'''static void BuildGroupLayers(GhostGroup &g);
static GhostGroup *FindGroup(const std::string &key);
static std::vector<std::string> g_ghostRemovedSessions;  // 官方 0xbc2d8（remove_session 0x601ec push；"default"/空跳过）
// [批次25 ghost25] 官方建组同式（GroupForRequest 0x5ea6c / GroupForExplicitSession
// 0x61068 / begin impl 0x5da84 / EnsureGhostInit 0x5ecc8 / update_badge 0x614bc 五处
// 同体）：new GhostGroup（默认 screenIdx=-1/occlusionAlpha=1/timeScale=1）+
// sessionKey=key+multi+BuildGroupLayers+push_back（0x5de6c make_unique/0x5e6d0）。
static GhostGroup *GhostNewGroup(const std::string &key, bool multi) {
  std::unique_ptr<GhostGroup> g = std::make_unique<GhostGroup>();
  g->sessionKey = key;
  g->multi = multi;
  BuildGroupLayers(*g);
  g_ghostGroups.push_back(std::move(g));
  return g_ghostGroups.back().get();
}
// [批次25 ghost25] 会话 deny 名单（官方 0xbc2d8 vector<string>）命中判定——官方
// GroupForRequest 0x5e95c-0x5e9c8 / GroupForExplicitSession 0x60ec4-0x60f64 / begin
// impl 0x5d79c-0x5d830 / end_action_session 0x61818-0x618cc / update_badge
// 0x6138c-0x61434 各自内联线性 memcmp。
static bool GhostSessionRemoved(const std::string &key) {
  for (const std::string &s : g_ghostRemovedSessions)
    if (s == key) return true;
  return false;
}
// [批次25 ghost25] GroupForRequest 名找步（官方 0x5e9dc-0x5ea4c 线性 memcmp；
// 未命中建组 multi=(key!="default")）。
static GhostGroup *GhostFindOrCreateGroup(const std::string &key) {
  GhostGroup *existing = FindGroup(key);
  if (existing != nullptr) return existing;
  return GhostNewGroup(key, key != "default");
}'''

N_BUILD_LAYERS = r'''__attribute__((used))  // [批次25 ghost25] 官方独立 t 0x5df24 在位——单调用点(GhostNewGroup)下防 -O 内联消除
static void BuildGroupLayers(GhostGroup &g) {  // xuming-batch13：官方 BuildGroupLayers(GhostGroup&)@0x5df7c——键组内自取（g.sessionKey=map 键，值面不变）
  // [批次25 ghost25] 幂等门说明：官方 0x5df84-0x5dfa8 无幂等门（每次重建并
  // release 旧 +0x20）；本仓全部调用点=GhostNewGroup 新组首建（等价承载）。
  if (g.groupLayer != nil) return;
  @autoreleasepool {
    double fill[3];
    GhostFillRgbForKey(g.multi, g.sessionKey, fill);
    CGMutablePathRef path = CGPathCreateMutable();
    // [S] 0x5e018-0x5e228 逐常量（mov/movk 位段解码 + 寄存器流模拟）：
    CGPathMoveToPoint(path, nullptr, 55.0, 98.0);
    CGPathAddCurveToPoint(path, nullptr, 48.0, 100.0, 42.0, 95.0, 43.0, 87.0);
    CGPathAddCurveToPoint(path, nullptr, 43.0, 87.0, 64.0, 30.0, 64.0, 30.0);
    CGPathAddCurveToPoint(path, nullptr, 67.0, 22.0, 73.0, 22.0, 77.0, 29.0);
    CGPathAddCurveToPoint(path, nullptr, 77.0, 29.0, 86.0, 49.0, 86.0, 49.0);
    CGPathAddCurveToPoint(path, nullptr, 88.0, 53.0, 91.0, 56.0, 95.0, 58.0);
    CGPathAddCurveToPoint(path, nullptr, 95.0, 58.0, 108.0, 65.0, 108.0, 65.0);
    CGPathAddCurveToPoint(path, nullptr, 115.0, 69.0, 114.0, 75.0, 107.0, 78.0);
    CGPathAddCurveToPoint(path, nullptr, 107.0, 78.0, 55.0, 98.0, 55.0, 98.0);
    CGPathCloseSubpath(path);
    // 根层 +0x20：setOpacity:0（0x5dfac）
    CALayer *root = [CALayer layer];
    g.groupLayer = root;  // [shouwei20] ARC 强成员存（释旧保新同构）
    [g.groupLayer setOpacity:0];
    // 光标主层 +0x28：bounds(0,0,128,128)（0x5e268）/anchor=(0.4296875,0.765625)
    //（[批次25 ghost25 勘误] [S] 0x5e270-0x5e288 mov 0x800000000000+movk 0x3fdb /
    // 0x800000000000+movk 0x3fe8 → 0x3fdb800000000000/0x3fe8800000000000 =
    // 55/128、98/128=path 尖点 (55,98)；旧稿 (0.421875,0.75)=54/128、96/128 偏
    // 1/128、2/128——[E] C/ghost/move 质心差 +0.47/−0.65px 的来源）/position=Zero
    //（CGPointZero，0x5e290-0x5e29c）/stroke=white/fill=fill 色 alpha 1/lineWidth=5
    // /round cap+join（0x5e2a0-0x5e370）
    CAShapeLayer *cur = [CAShapeLayer layer];
    g.cursorLayer = cur;
    [g.cursorLayer setBounds:CGRectMake(0, 0, 128, 128)];
    [g.cursorLayer setAnchorPoint:CGPointMake(0.4296875, 0.765625)];
    [g.cursorLayer setPosition:CGPointZero];
    [g.cursorLayer setStrokeColor:[[NSColor whiteColor] CGColor]];
    [g.cursorLayer setFillColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                 blue:fill[2] alpha:1.0].CGColor];
    [g.cursorLayer setLineWidth:5];
    [g.cursorLayer setLineCap:kCALineCapRound];
    [g.cursorLayer setLineJoin:kCALineJoinRound];
    [g.cursorLayer setPath:path];
    // 8 层光晕（0x5e388-0x5e4a0 循环 w25=8；kCursorGlowStrokes @0xa50e8，
    // __const 8×(lineWidth,opacity) 对——bundle dd 实读 44/0.02、36/0.024、
    // 29/0.03、23/0.038、18/0.048、14/0.06、10/0.075、7/0.095）：path 同主层、
    // bounds/anchor 继承、position=(55,96)（0x5e3c8-0x5e3dc：0x404b800000000000
    // /0x4058000000000000）、stroke=fill 色 alpha 1、fill=clear、lineWidth/opacity
    // =表对（0x5e450 ldur [x27,#-8]/0x5e45c ldr [x27] fcvt s0）
    static const struct { double lineWidth, opacity; } kGlowStrokes[8] = {
        {44.0, 0.02}, {36.0, 0.024}, {29.0, 0.03}, {23.0, 0.038},
        {18.0, 0.048}, {14.0, 0.06}, {10.0, 0.075}, {7.0, 0.095}};
    for (int i = 0; i < 8; i++) {
      CAShapeLayer *glow = [CAShapeLayer layer];
      [glow setPath:path];
      [glow setBounds:[g.cursorLayer bounds]];
      [glow setAnchorPoint:[g.cursorLayer anchorPoint]];
      [glow setPosition:CGPointMake(55.0, 96.0)];
      [glow setStrokeColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                            blue:fill[2] alpha:1.0].CGColor];
      [glow setFillColor:[[NSColor clearColor] CGColor]];
      [glow setLineWidth:kGlowStrokes[i].lineWidth];
      [glow setOpacity:(float)kGlowStrokes[i].opacity];
      [glow setLineCap:kCALineCapRound];
      [glow setLineJoin:kCALineJoinRound];
      [g.cursorLayer addSublayer:glow];
    }
    CGPathRelease(path);
    // [批次25 ghost25] [S] 光标容器 +0x30（0x5e4ac-0x5e500）=[CALayer layer]，
    // anchorPoint=CGPointZero、position=CGPointZero；[container addSublayer:
    // cursor(+0x28)]（0x5e4f0 ldp x2,x0,[g,#0x28]：x2=+0x28、x0=+0x30）→
    // [groupLayer addSublayer:container]（0x5e4f8）。keyPulse 动画（begin impl
    // 0x6dcec addAnimation:forKey:@"keyPulse" 于 [+0x30]）宿主=本容器——与
    // cursorLayer 的 rotation transform（UpdateGroupLayout 0x5f70c）互不覆盖。
    // 旧稿差：无容器层，cursorLayer 直挂 groupLayer、keyPulse 加在 cursorLayer
    //（transform.scale 非 additive 动画期间覆盖 rotation）。
    CALayer *container = [CALayer layer];
    g.cursorContainer = container;
    [g.cursorContainer setAnchorPoint:CGPointZero];
    [g.cursorContainer setPosition:CGPointZero];
    [g.cursorContainer addSublayer:g.cursorLayer];
    [g.groupLayer addSublayer:g.cursorContainer];
    // [批次25 ghost25] [S] badge 胶囊 +0x38（0x5e508-0x5e5f0）=[CALayer layer]
    //（无属性设置）+ 文本 CATextLayer +0x40（contentsScale=screens[screenIdx]
    // .view.layer.contentsScale，screenIdx<0 或越界→2.0，0x5e530-0x5e590；
    // alignment=kCAAlignmentCenter，0x5e5b4）→ [wrap addSublayer:text]（0x5e5c0）
    // → wrap setHidden:YES（0x5e5cc）→ +0x38=wrap/+0x40=text（0x5e5d0-0x5e5e4
    // storeStrong）→ [groupLayer addSublayer:wrap]（0x5e5ec）→ cursor
    // setHidden:YES（0x5e5f4）。旧稿差：独立背景层与 hidden 文本容器并列
    //（文本永不显示）、contentsScale 取首屏。
    CALayer *badgeWrap = [CALayer layer];
    CATextLayer *text = [CATextLayer layer];
    double textScale = 2.0;
    if (g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size())
      textScale = [[g_ghostScreens[(size_t)g.screenIdx].view layer] contentsScale];
    [text setContentsScale:textScale];
    [text setAlignmentMode:kCAAlignmentCenter];
    [badgeWrap addSublayer:text];
    [badgeWrap setHidden:YES];
    g.badgeLayer = badgeWrap;
    g.badgeTextLayer = text;
    [g.groupLayer addSublayer:g.badgeLayer];
    [g.cursorLayer setHidden:YES];
  }
}'''

N_UPDATE_LAYOUT = r'''// [批次25 ghost25] [S] UpdateGroupLayout@0x5f608 逐指令（全量对齐）：
// groupLayer 空或 screenIdx 越界即返（0x5f608-0x5f63c）→ CATransaction begin/
// disableActions → groupLayer.position=(pos.x−wf.x, (primaryH−pos.y)−wf.y)
//（0x5f684-0x5f6b0；两次 frame 取 origin，fsub 次序见寄存器流）→ cursorLayer
//（+0x28）transform=Concat(Rotation(−(heading+3π/4),0,0,1), Scale(21/64,21/64,1))
//（0x5f6b4-0x5f734）→ badge（+0x38 非空且 badgeText.size>0，0x5f738-0x5f754）：
// bw/bh=[+0x38 bounds]（0x5f758-0x5f768）、gp=[groupLayer position]（两次取，
// 0x5f76c-0x5f77c）、w/h=screens[idx]+0x20/+0x28（0x5f780 ldp）→
//   hw=bw×0.5；sx=0；若 gp.x+sx−hw<4 → sx=(4−gp.x)+hw（0x5f788-0x5f7a8）；
//   若 gp.x+sx+hw>w−4 → sx=((w−4)−gp.x)−hw（0x5f7ac-0x5f7c8）；
//   sy=sx（0x5f7c8 fcsel d2,d6,d3,gt 的 else 支=d3 即 x 向钳制量——官方无
//   sy 归零指令）；若 gp.y−45+hh>h−4 → sy=((h−4)−gp.y)−hh（0x5f7d8-0x5f7c4）；
//   若 gp.y+sy−hh<4 → sy=hh+(4−gp.y)（0x5f7f8-0x5f80c）→ [+0x38 setPosition:
//   (sx,sy)]（0x5f810）。旧稿差：位置=gp+补偿、以文本层 bounds 为尺、无 −45 基线。
static void UpdateGroupLayout(GhostGroup &g) {
  if (g.groupLayer == nil) return;
  if (g.screenIdx < 0 || (size_t)g.screenIdx >= g_ghostScreens.size()) return;
  const GhostScreenWindow &sw = g_ghostScreens[(size_t)g.screenIdx];
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    double primaryH = PrimaryScreenFrame().size.height;
    NSRect wf = [sw.win frame];
    [g.groupLayer setPosition:CGPointMake(g.motion.pos.x - wf.origin.x,
                                          (primaryH - g.motion.pos.y) - wf.origin.y)];
    CATransform3D rot = CATransform3DMakeRotation(
        -(g.motion.heading + 2.356194490192345), 0, 0, 1);  // 3π/4（0x4002d97c7f3321d2）
    CATransform3D scl = CATransform3DMakeScale(0.328125, 0.328125, 1);  // 21/64
    [g.cursorLayer setTransform:CATransform3DConcat(rot, scl)];
    if (g.badgeLayer != nil && !g.badgeText.empty()) {
      const double bw = [g.badgeLayer bounds].size.width;
      const double bh = [g.badgeLayer bounds].size.height;
      const CGPoint gp = [g.groupLayer position];
      const double hw = bw * 0.5, hh = bh * 0.5;
      double sx = 0.0;
      if (gp.x + sx - hw < 4.0) sx = (4.0 - gp.x) + hw;
      if (gp.x + sx + hw > sw.w - 4.0) sx = ((sw.w - 4.0) - gp.x) - hw;
      double sy = sx;
      if (gp.y - 45.0 + hh > sw.h - 4.0) sy = ((sw.h - 4.0) - gp.y) - hh;
      if (gp.y + sy - hh < 4.0) sy = hh + (4.0 - gp.y);
      [g.badgeLayer setPosition:CGPointMake(sx, sy)];
    }
    [CATransaction commit];
  }
}'''

N_REBUILD_BADGE = r'''// [批次25 ghost25] [S] RebuildGroupBadge@0x5f07c 逐指令（全量对齐）：
// +0x38 空（0x5f0bc）或 +0x40 空（0x5f0c4）即返 → badgeText.size==0（0x5f0d8）
// → [+0x38 setHidden:YES]（0x5f4e8 尾跳）→ font=[NSFont systemFontOfSize:12
// weight:NSFontWeightMedium]（0x5f108-0x5f11c）→ attrs={NSFontAttributeName:
// font, NSForegroundColorAttributeName: whiteColor}（0x5f140-0x5f16c）→
// [[NSAttributedString alloc] initWithString:[NSString stringWithUTF8String:
// badgeText.c_str()] attributes:attrs]（0x5f190-0x5f1d8）→ mutableCopy（0x5f1ec）
// → while size.width>188（0x4067800000000000，0x5f1f4-0x5f214）：length<2 退
//（0x5f220）；删尾 1 字符（0x5f228-0x5f250）；length==0 回 size 判（0x5f264）；
// 尾位替换 "…"（cfstring 0xb5c18=U+2026，0x5f26c-0x5f294）→ sz=size（0x5f2a8）
// → CATransaction begin/disableActions → [+0x40 setString:ms]（0x5f2cc-0x5f2d4）
// → tw=ceil(sz.w)/th=ceil(sz.h)（frintp，0x5f2d8/0x5f2dc）→ [+0x40 setBounds:
// (0,0,tw,th)]（0x5f2f4）→ bw=tw+20/bh=th+10（0x5f2f8-0x5f304）→ [+0x40
// setPosition:(bw×0.5,bh×0.5)]（0x5f308-0x5f31c）→ [+0x38 setBounds:(0,0,bw,bh)]
//（0x5f334）/cornerRadius=bh×0.5（0x5f340）/masksToBounds:YES（0x5f34c）→
// fill=SessionFillForId(sessionKey)（0x5f354-0x5f360，总走——default 即 31,140,255）
// → stroke=SessionStrokeForFill(fill)（0x5f36c）→ [+0x38 setBackgroundColor:
// fill/255 α0.92]（0x5f378-0x5f3e0）→ [+0x38 setBorderColor:stroke/255 α0.9]
//（0x5f3ec-0x5f454）→ borderWidth 1.0（0x5f468）→ [+0x38 setHidden:NO]
//（0x5f474 w2=0）→ commit。
// 旧稿差：背景/边框/圆角设在独立背景层，文本层留在 hidden 容器内（badge 无
// 文字）；缺文本层 setPosition。
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义（C1SYM12 同款）；官方 RebuildGroupBadge(GhostGroup&)@0x5f07c——键组内自取
static void RebuildGroupBadge(GhostGroup &g) {
  const std::string &key = g.sessionKey;
  if (g.badgeTextLayer == nil || g.badgeLayer == nil) return;
  @autoreleasepool {
    if (g.badgeText.empty()) {
      [g.badgeLayer setHidden:YES];
      return;
    }
    NSFont *font = [NSFont systemFontOfSize:12.0 weight:0.23];
    NSDictionary *attrs =
        @{NSFontAttributeName: font,
          NSForegroundColorAttributeName: [NSColor whiteColor]};
    NSMutableAttributedString *ms = [[[NSAttributedString alloc]
        initWithString:[NSString stringWithUTF8String:g.badgeText.c_str()]
          attributes:attrs] mutableCopy];
    while ([ms size].width > 188.0) {
      if ([ms length] < 2) break;
      [[ms mutableString] deleteCharactersInRange:NSMakeRange([ms length] - 1, 1)];
      if ([ms length] == 0) break;
      [[ms mutableString] replaceCharactersInRange:NSMakeRange([ms length] - 1, 1)
                                        withString:@"…"];
    }
    NSSize sz = [ms size];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.badgeTextLayer setString:ms];
    double tw = std::ceil(sz.width), th = std::ceil(sz.height);  // [S] frintp
    [g.badgeTextLayer setBounds:CGRectMake(0, 0, tw, th)];
    double bw = tw + 20.0, bh = th + 10.0;
    [g.badgeTextLayer setPosition:CGPointMake(bw * 0.5, bh * 0.5)];  // [S] 0x5f31c
    [g.badgeLayer setBounds:CGRectMake(0, 0, bw, bh)];
    [g.badgeLayer setCornerRadius:bh * 0.5];
    [g.badgeLayer setMasksToBounds:YES];
    double fill[3];
    GhostFillRgbForKey(true, key, fill);
    unsigned v = 0;
    const char *hex = SessionFillForId(key.c_str());
    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, "%x", &v);
    // [b21-f3-B4] 官方形直调（hex 三通道 Rgba8 装配；stroke 数组消费面随改）
    StrokeRgb stroke = SessionStrokeForFill(Rgba8{(uint8_t)((v >> 16) & 0xff),
                                                  (uint8_t)((v >> 8) & 0xff),
                                                  (uint8_t)(v & 0xff)});
    [g.badgeLayer setBackgroundColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                    blue:fill[2] alpha:0.92].CGColor];
    [g.badgeLayer setBorderColor:[NSColor colorWithRed:stroke.c[0] green:stroke.c[1]
                                                 blue:stroke.c[2] alpha:0.9].CGColor];
    [g.badgeLayer setBorderWidth:1.0];
    [g.badgeLayer setHidden:NO];
    [CATransaction commit];
  }
}'''

N_KEYPULSE = r'''static void GhostAddKeyPulse(GhostGroup &g) {
  // [批次25 ghost25] [S] 宿主层勘误：begin impl 0x6dc78 ldr x8,[x22,#0x30]（光标
  // 容器）cbz → 跳过；0x6dcec ldr x0,[x22,#0x30] addAnimation:forKey:@"keyPulse"
  // ——动画加在 +0x30 容器而非 +0x28 cursorLayer（旧稿）；门=容器非空且 idle×
  // occl>0（0x6dc80-0x6dc8c）。
  if (g.cursorContainer == nil) return;
  if (!(g.idleAlpha * g.occlusionAlpha > 0.0)) return;  // [S] 0x6dc8c b.le
  @autoreleasepool {
    CAKeyframeAnimation *kp =
        [CAKeyframeAnimation animationWithKeyPath:@"transform.scale"];
    // [S] A3 批字面量承载收口：官方 arrayobj 0xb63d8/0xb63f0 的首尾元素=intobj
    // @1/@0（0xb62d8/0xb62f0），中段 0.92/1.03 与 0.4/0.75=doubleobj。
    kp.values = @[@1, @0.92, @1.03, @1];
    kp.keyTimes = @[@0, @0.4, @0.75, @1];
    kp.duration = 0.35;
    kp.removedOnCompletion = YES;
    [g.cursorContainer addAnimation:kp forKey:@"keyPulse"];
  }
}'''

N_LEASE_DECL = r'''static void IdleScanTimer(uv_timer_t *);  // [批次25 ghost25] 泵状态面已前移（EnsureAppKitPump 段）
static void GhostBeginGroupIdleFade(GhostGroup &g);
static void VisibilityTimer(uv_timer_s *);  // [批次25 ghost25] Renew 尾段启 100ms 探测定时器（0x5f020-0x5f05c）'''

N_GROUP_FOR_REQUEST = r'''static GhostGroup *GroupForRequest() {
  // [批次25 ghost25] [S] GroupForRequest@0x5e7d8 逐指令：EnsureGhostInit（0x5e7f0）
  // → key="default"；multiSession(0xbbd00) 置且请求会话(0xbc2f0)非空非"default"
  //（0x5e7f8-0x5e854）→ key=请求会话拷贝（0x5e858 SSO/0x5e8bc 长串）→ key 非空非
  // "default" 且 deny 名单(0xbc2d8)命中（0x5e95c-0x5e9c8）→ nullptr（0x5e9d0）→
  // 0x5e9dc 找（线性 memcmp）命中返 → 未命中 new GhostGroup+sessionKey=key+
  // multi=(key!="default")（0x5eb14-0x5eb68）+BuildGroupLayers+push_back。
  // 旧稿差：无 deny 门、建组不建层、非 default 请求会话 multi 恒 false。
  EnsureGhostInit();
  std::string key = "default";
  if (g_ghostMultiCursor && !g_ghostRequestSession.empty() && g_ghostRequestSession != "default")
    key = g_ghostRequestSession;
  if (key.empty() || key == "default" || !GhostSessionRemoved(key))
    return GhostFindOrCreateGroup(key);
  return nullptr;
}'''

N_GROUP_EXPLICIT = r'''static GhostGroup *GroupForExplicitSession(const char *session) {
  // [批次25 ghost25] [S] 0x60cc8 逐指令：EnsureGhostInit（0x60ce8，先于一切）→
  // session 空/"default" 尾跳 GroupForRequest（0x60cec-0x60d60/0x60dd4-0x60df8）
  // → deny 名单命中 → nullptr（0x60ec4-0x60f48）→ groups 名找（0x60f64-0x61064）
  // 命中返 → 未命中 new GhostGroup+sessionKey.assign(session)+multi=1+
  // BuildGroupLayers+push_back（0x61068-0x6112c）。
  EnsureGhostInit();
  if (session == nullptr || session[0] == '\0' || strcmp(session, "default") == 0)
    return GroupForRequest();
  if (GhostSessionRemoved(session)) return nullptr;
  GhostGroup *existing = FindGroup(std::string(session));
  if (existing != nullptr) return existing;
  return GhostNewGroup(session, true);
}'''

N_SIX = r'''// [S] ghost_cursor_move_to/_target/click_ripple/_target C-ABI 族（0x606c4/
// 0x60a34/0x60b40/0x60b98）+ move_to_current_target（0x60ac8）+ move_to_target_
// session/click_ripple_target_session（0x60c2c/0x6116c）：GhostCursorOverlayEnabled
// 门（move_to 0x606dc/0x606e0 cbz；[批次25 ghost25] 旧稿直读 g_ghostEnabled 漏
// env 缓存位）→ GroupForRequest/GroupForExplicitSession（NULL 早退 0x606e8/
// 0x611ac）→ {flags=1,0,0}/打包 target（0x60a70-0x60a98 ccmp/cinc/csel/csinc 链
// =GhostPackTarget 同式）→ BeginTrackedFeedback（move 尾 false/click 尾 true）。
// T 导出面=host-model 分歧（B1 §六.5 登记），本仓匿名 C++ 承载（形参序=内部缝序）。
static void GhostCursorMoveTo(double x, double y) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostTarget{1, 0, 0}, false);
}
static void GhostCursorMoveToTarget(double x, double y, int32_t kind, uint32_t j,
                                    bool trusted) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostPackTarget(kind, j, trusted), false);
}
static void GhostCursorClickRipple(double x, double y) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostTarget{1, 0, 0}, true);
}
static void GhostCursorClickRippleTarget(double x, double y, int32_t kind, uint32_t j,
                                         bool trusted) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y,
                                GhostPackTarget(kind, j, trusted), true);
}
// [S] ghost_cursor_move_to_target_session/click_ripple_target_session（0x60c2c/
// 0x6116c）：GhostCursorOverlayEnabled 门 → GroupForExplicitSession（NULL 早退）
// → target 打包 → BeginTrackedFeedback（move false/click true）。
static void GhostCursorMoveToTargetSession(double x, double y, int32_t kind, uint32_t j,
                                           bool trusted, const char *session) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForExplicitSession(session);
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y, GhostPackTarget(kind, j, trusted),
                                false);
}
static void GhostCursorClickRippleTargetSession(double x, double y, int32_t kind,
                                                uint32_t j, bool trusted,
                                                const char *session) {
  if (!GhostCursorOverlayEnabled()) return;
  GhostGroup *g = GroupForExplicitSession(session);
  if (g == nullptr) return;
  BeginTrackedFeedback(*g, x, y, GhostPackTarget(kind, j, trusted),
                                true);
}'''

N_PROBE_BLOCKS = r'''// [批次25 ghost25] [S] 官方探测双块拆分对齐：块_1（invoke 0x6f970，UTILITY
// 全局队列 0x11——0x6f3b0 dispatch_get_global_queue/0x6f414 dispatch_async）=
// CGWindowListCopyWindowInfo(0x11,0)（0x6f9d0）→ 逐 entry OwnerAtPointInSnapshot
// → results（0x6f9e4-0x6fac0）→ dispatch_async(main, 块_2)（0x6fac0）；块_2
//（invoke 0x6fac4，主队列）= 释放序列化字节 0xbc28c（0x6fae8 stlr wzr）→
// 逐 entry 按名找组做状态迁移（0x6fb2c-0x6fc80）→ 尾重排位→重调
// ScheduleVisibilityProbe（0x6fc8c-0x6fd4c）。
// 旧稿把两块合并在 UTILITY 线程同步执行（后台线程写组状态=与 JS 线程竞态；
// 本批 Renew 新增 100ms 周期探测定时器后每拍触发）——改回主队列派发。
// [E] node 宿主 main queue 块经 PumpNSRunLoop 的 CFRunLoopRunInMode 实际被执行
//（官方 C/ghost/clickRipple state970 ripples=0：0.5s 移除块已跑）。
static void GhostProbeBlock2(GhostVisibilityProbe *probe) {
  g_ghostProbeInFlight.store(0, std::memory_order_release);  // [S] 0x6fae8
  if (probe->entries.empty()) return;
  if (g_ghostGroups.empty()) return;
  for (size_t i = 0; i < probe->entries.size(); i++) {
    const GhostProbeEntry &e = probe->entries[i];
    GhostGroup *found = nullptr;
    for (auto &gp : g_ghostGroups)
      if (gp->sessionKey == e.sessionKey) { found = gp.get(); break; }
    if (found == nullptr) continue;
    GhostGroup &g = *found;
    if (!g.firstCheckSynced) continue;                    // [S] 0x6fbd4
    if (g.hideCount != e.hideCountAtSchedule) continue;   // [S] 0x6fbec 陈旧判定
    const GhostWindowOwner r =  // [kuaizhao15] 官方类型名
        i < probe->results.size() ? probe->results[i] : GhostWindowOwner{};
    const bool hit = (r.packed & 1) != 0;
    const uint32_t owner = (uint32_t)(r.packed >> 32);
    if (g.target.flags == 1 && hit) {
      // [S] 0x6fc0c-0x6fc1c：无目标形态命中 → flags=2 升格+owner 入目标位
      //（未命中不在此分支——0x6fc0c tbz 落下方 misses 路径；旧稿直接遮蔽）
      g.target.flags = 2;
      g.target.kind = (int32_t)owner;
      g.target.j = r.window;
    }
    if (!hit) {
      // [S] 0x6fc58：未命中 → misses++；旧值>1（0x6fc68 b.gt）或 shown=0
      //（0x6fc6c ldrb [+0x150] tbz）→ 遮蔽；否则保持等待
      const int32_t oldMisses = g.occlusionUncertainMisses;
      g.occlusionUncertainMisses = oldMisses + 1;
      if (oldMisses <= 1 && g.shown) continue;
      GhostProbeMarkOccluded(g);
      continue;
    }
    bool visible = e.target.flags == 1;                   // [S] 0x6fc2c-0x6fc30 命中即可见
    if (e.target.flags == 3) {
      // [批次25 ghost25 勘误] [S] 0x6fc78 ldp w10,w11,[x28,#0x34]=entry.kind/j
      //（旧稿误比 entry.flags）；ccmp w8,w11,#0,eq → owner==kind 且 window==j
      visible = owner == (uint32_t)e.target.kind && r.window == e.target.j;
    } else if (e.target.flags == 2) {
      visible = owner == (uint32_t)e.target.kind;         // [S] 0x6fc44-0x6fc50
    } else if (e.target.flags != 1) {
      visible = false;                                     // flags==0 → 0x6fb2c 遮蔽
    }
    if (visible) GhostProbeMarkVisible(e.sessionKey, g);
    else GhostProbeMarkOccluded(g);                       // flags∉{1,2,3} 亦遮蔽（0x6fc40）
  }
  if (g_ghostProbeRescan.load(std::memory_order_acquire) & 1u) {
    g_ghostProbeRescan.store(0, std::memory_order_release);
    ScheduleVisibilityProbe();
  }
}
static void GhostProbeBlock1(std::shared_ptr<GhostVisibilityProbe> probe) {
  // —— 块_1 体（UTILITY 队列）——
  CFArrayRef snap = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
      kCGNullWindowID);
  WindowListSnapshot snapshot{snap};
  probe->results.clear();
  for (const GhostProbeEntry &e : probe->entries) {
    GhostWindowOwner r;  // [kuaizhao15] 官方类型名
    const GhostOwnerResult hit =
        OwnerAtPointInSnapshot(snapshot, e.point, probe->windowIds);
    r.packed = hit.packed;
    r.window = hit.window;
    probe->results.push_back(r);
  }
  if (snap != nullptr) CFRelease(snap);
  dispatch_async(dispatch_get_main_queue(), ^{ GhostProbeBlock2(probe.get()); });  // [S] 0x6fac0
}'''

N_NAPI = r'''// [批次25 ghost25] C-ABI 尾调面前置声明（定义在本 TU 尾 gu-cabi zone，全局作用域
// extern "C"）：官方 NAPI 包装即尾调 _ghost_cursor_* T 导出——GhostBeginAction
// 0x660e4→begin_action_session_impl / GhostBeginActionWithTitle 0x650b4→update_badge
// / GhostEndAction 0x662ac→end_action_session / GhostSessionTurnEnd 0x65b64→
// session_turn_ended / GhostRemoveSession 0x65dbc→remove_session / GhostHide 0x647e0
// →hide / GhostShowFocusRect 0x66a20→show_focus_rect。旧稿在 NAPI 包装内各自
// 内联一份状态写入（同一状态多条写入路径），本批收敛为 C-ABI 单一出处。
extern "C" {
void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session, const char *title);
void ghost_cursor_update_badge(const char *session, const char *title);
void ghost_cursor_end_action_session(const char *session);
void ghost_cursor_session_turn_ended(const char *session);
void ghost_cursor_remove_session(const char *session);
void ghost_cursor_hide(void);
void ghost_cursor_show_focus_rect(double x, double y, double w, double h);
}
std::string OptionalSessionArg(const Napi::CallbackInfo &info, size_t idx);  // 定义在 GhostRenderPng 前（T 导出）
// [批次25 ghost25] [S] 官方 GhostState::$_0::operator()(GhostGroup&, Napi::Object)
// @0x6a198（218B）逐指令——仅写 x/y 两键：hasPos(+0x50)==1（0x6a1c0）且
// screenIdx(+0x48)>=0（0x6a1d0 tbnz#31）且 <screens.size()（0x6a1f4）→ lp=
// [groupLayer position]（0x6a204-0x6a20c）→ x=lp.x+screens[idx].win.frame.origin.x
//（0x6a214-0x6a21c fadd d11,d9,d0）→ y=PrimaryScreenFrame().size.height−(lp.y+
// wf.origin.y)（0x6a220-0x6a2a0 fadd d0,d8,d9 / fsub d0,d10,d0）；顶层（0x68bb4）
// 与逐组（0x69b94）共用；否则 null（0x6a2dc-0x6a428）。
// 旧稿直读 motion.pos（模型位）——[E] C/ghost/move-glide-sequence y 末位差
//（95.32916745173543 vs …51）即层位置往返舍入。
static void GhostEmitPosition(GhostGroup &g, Napi::Object o) {
  Napi::Env env = o.Env();
  if (g.motion.hasPos && g.screenIdx >= 0 && (size_t)g.screenIdx < g_ghostScreens.size()) {
    const CGPoint lp = [g.groupLayer position];
    const NSRect wf = [g_ghostScreens[(size_t)g.screenIdx].win frame];
    o.Set("x", Napi::Number::New(env, lp.x + wf.origin.x));
    o.Set("y", Napi::Number::New(env, PrimaryScreenFrame().size.height - (lp.y + wf.origin.y)));
  } else {
    o.Set("x", env.Null());
    o.Set("y", env.Null());
  }
}
Napi::Value GhostState(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostState@0x68060（2126B/23 顶层键）逐键溯源：
  //  ready=!screens.empty()（0x68184-0x6819c）；enabled=GhostCursorOverlayEnabled
  // （0x68200）；shown=default 组 +0x150（0x68268）；tracking=false（0x682e0）；
  //  ripples=pendingFx(0xbc294) int32（0x68340-0x6835c）；ignoresMouseEvents=
  //  screens 空?false:[screens[0].win ignoresMouseEvents]（0x683a8-0x683ec）；
  //  multiCursorEnabled=0xbbd00（0x68430）；displayGeneration=(double)u64
  //  0xbbd08（0x68498 ucvtf）；sessionCount=(u32)groups.size()（0x68504）；
  //  idle/occl=default 组、feedbackAlpha=idle×occl（0x68644 fmul）、misses=+0x170
  //  /pendingRipple=probeRipplePending(+0x162)（0x68710）、keyPulseActive=
  //  [+0x30 animationForKey:@"keyPulse"]!=nil（0x68774-0x6879c）；cue=+0x180
  //  ==2?"key":==1?"text":"none"（0x68b28-0x68b70）；x/y=$_0(default 组)
  //  （0x68bb4）；controllerActive=0xbc282（0x68bcc）；windowOrderedIn=screens
  //  空?false:[screens[0].win isVisible]（0x68c30-0x68c5c）；windowFrames=
  //  screens 逐屏 [x,y,w,h]（0x68cbc-0x69058）；windowFrame=screens[max(def.
  //  screenIdx,0)]（0x6909c-0x69318，screens 空→null，无 default→screens[0]）；
  //  groups=逐组 {multi,shown,idleAlpha,occlusionAlpha,feedbackAlpha=idle×occl,
  //  misses,pendingRipple,placed=hasPos(+0x50),animating=moving||settling,
  //  screenIdx,badgeText(+0x190),fillHex=snprintf("#%02X%02X%02X",multi?
  //  SessionFillForId:31,140,255)（0x69ac4-0x69b34）,x/y}（0x695b4-0x69b94）。
  // 旧稿差：ready/ordered=本仓标志位、x/y=模型位、ripples=涟漪专用计数、
  //  cue 恒 "none"、pendingRipple 恒 false、placed/fb=独立字段、frames 取 CG 全量帧。
  Napi::Env env = info.Env();
  Napi::Object r = Napi::Object::New(env);
  GhostGroup *dit = FindGroup("default");
  GhostGroup *def = dit;
  r.Set("ready", Napi::Boolean::New(env, !g_ghostScreens.empty()));
  r.Set("enabled", Napi::Boolean::New(env, GhostCursorOverlayEnabled()));
  r.Set("shown", Napi::Boolean::New(env, def ? def->shown : false));
  r.Set("tracking", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, (double)g_ghostPendingFx));
  r.Set("ignoresMouseEvents", Napi::Boolean::New(env, g_ghostScreens.empty()
                                                    ? false
                                                    : [g_ghostScreens[0].win ignoresMouseEvents]));
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, g_ghostMultiCursor));
  r.Set("displayGeneration", Napi::Number::New(env, (double)(uint64_t)g_ghostGen));
  r.Set("sessionCount", Napi::Number::New(env, (double)(uint32_t)g_ghostGroups.size()));
  const double dIdle = def ? def->idleAlpha : 0.0;
  const double dOccl = def ? def->occlusionAlpha : 0.0;
  r.Set("idleAlpha", Napi::Number::New(env, dIdle));
  r.Set("occlusionAlpha", Napi::Number::New(env, dOccl));
  r.Set("feedbackAlpha", Napi::Number::New(env, dIdle * dOccl));
  r.Set("occlusionUncertainMisses", Napi::Number::New(env, (double)(def ? def->occlusionUncertainMisses : 0)));
  r.Set("pendingRipple", Napi::Boolean::New(env, def ? def->probeRipplePending : false));
  bool kpActive = false;
  if (def != nullptr && def->cursorContainer != nil) {
    @autoreleasepool {
      kpActive = [def->cursorContainer animationForKey:@"keyPulse"] != nil;  // [S] 0x68774-0x6879c
    }
  }
  r.Set("keyPulseActive", Napi::Boolean::New(env, kpActive));
  r.Set("cue", Napi::String::New(env, def == nullptr ? "none"
                                  : def->actionKind == 2 ? "key"
                                  : def->actionKind == 1 ? "text" : "none"));  // [S] 0x68b28-0x68b70
  if (def != nullptr) {
    GhostEmitPosition(*def, r);  // [S] 0x68bb4：顶层 x/y 同闭包作用于 default 组
  } else {
    r.Set("x", env.Null());
    r.Set("y", env.Null());
  }
  r.Set("controllerActive", Napi::Boolean::New(env, g_ghostController));
  r.Set("windowOrderedIn", Napi::Boolean::New(env, g_ghostScreens.empty()
                                                 ? false
                                                 : [g_ghostScreens[0].win isVisible]));
  Napi::Array frames = Napi::Array::New(env, (uint32_t)g_ghostScreens.size());
  for (size_t i = 0; i < g_ghostScreens.size(); i++) {
    Napi::Array f = Napi::Array::New(env, 4);
    f[(uint32_t)0] = Napi::Number::New(env, g_ghostScreens[i].x);
    f[(uint32_t)1] = Napi::Number::New(env, g_ghostScreens[i].y);
    f[(uint32_t)2] = Napi::Number::New(env, g_ghostScreens[i].w);
    f[(uint32_t)3] = Napi::Number::New(env, g_ghostScreens[i].h);
    frames[(uint32_t)i] = f;
  }
  r.Set("windowFrames", frames);
  if (g_ghostScreens.empty()) {
    r.Set("windowFrame", env.Null());
  } else {
    size_t fi = (def != nullptr && def->screenIdx > 0) ? (size_t)def->screenIdx : 0;
    if (fi >= g_ghostScreens.size()) fi = 0;  // 官方无上界门（bic 负清零后直索引）；防御位
    Napi::Array f0 = Napi::Array::New(env, 4);
    f0[(uint32_t)0] = Napi::Number::New(env, g_ghostScreens[fi].x);
    f0[(uint32_t)1] = Napi::Number::New(env, g_ghostScreens[fi].y);
    f0[(uint32_t)2] = Napi::Number::New(env, g_ghostScreens[fi].w);
    f0[(uint32_t)3] = Napi::Number::New(env, g_ghostScreens[fi].h);
    r.Set("windowFrame", f0);
  }
  Napi::Object groups = Napi::Object::New(env);
  // [S] 批次14：官方 GhostState $_0::operator()((anon ns)::GhostGroup&, Napi::Object)
  // @0x6a198（872B）——逐组序列化闭包（官方同步直调无独立回调语义，lambda-batch13
  // §1.4 登记；本批以 used 函数指针表真实引用站单点收敛：+转换取地址+循环调用
  // 站（muban §三 D 先例——非孤立取地址）。序列化体=原 GhostGroupObj 15 键原样
  // 迁入（[E] 键序/值面历批锁定；env 经 o.Env() 取——非捕获形）。$_0 编号位=
  // 本函数首个 λ（下方 sort 比较器顺延 $_1，官方键序=创建序不排序面不变）。
  // 批次14 双 odr-use 站（单点收敛）：
  // ① volatile 函数指针表=真实间接调用站（+ 转换发射 $_0::__invoke thunk——
  //   实测单 TU -O3 下 operator() 被 thunk 吸收不独立发射）；
  // ② used 成员指针表=&decltype(emit)::operator() 直取 operator() 地址
  //   （muban §三 D 取地址表机制——odr-use 强制 $_0cl 独立发射）。
  const auto ghostStateEmit = [](GhostGroup &g, Napi::Object o) {
        Napi::Env env = o.Env();
        o.Set("multi", Napi::Boolean::New(env, g.multi));
        o.Set("shown", Napi::Boolean::New(env, g.shown));
        o.Set("idleAlpha", (double)(g.idleAlpha));
        o.Set("occlusionAlpha", (double)(g.occlusionAlpha));
        o.Set("feedbackAlpha", (double)(g.idleAlpha * g.occlusionAlpha));  // [S] 0x69788 fmul
        o.Set("occlusionUncertainMisses", (double)(g.occlusionUncertainMisses));
        o.Set("pendingRipple", Napi::Boolean::New(env, g.probeRipplePending));  // [S] 0x69874
        o.Set("placed", Napi::Boolean::New(env, g.motion.hasPos));  // [S] 0x698e8 ldrb [+0x50]
        o.Set("animating", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));
        o.Set("screenIdx", (double)(g.screenIdx));
        o.Set("badgeText", Napi::String::New(env, g.badgeText));
        // [S] 0x69ac4-0x69b14：multi→SessionFillForId(sessionKey) 三字节，否则字面
        // (31,140,255)（0x69af4-0x69afc）；snprintf(buf,8,"#%02X%02X%02X",r,g,b)
        char hex[8];
        unsigned v = 0x1f8cffu;  // 31,140,255
        if (g.multi) {
          const char *fillHex = SessionFillForId(g.sessionKey.c_str());
          if (fillHex != nullptr && fillHex[0] == '#') sscanf(fillHex + 1, "%x", &v);
        }
        snprintf(hex, sizeof(hex), "#%02X%02X%02X", (v >> 16) & 0xffu, (v >> 8) & 0xffu, v & 0xffu);
        o.Set("fillHex", Napi::String::New(env, hex));
        GhostEmitPosition(g, o);
      };
  __attribute__((used)) static auto const kGhostStateGroupOp =
      &decltype(ghostStateEmit)::operator();  // ② 取 operator() 地址 odr-use
  static void (*volatile kGhostStateGroupEmitter)(GhostGroup &, Napi::Object) =
      +ghostStateEmit;  // ① 真实间接调用站
  // [d3-structs-batch22] vector 选型下迭代序=插入序（官方 vector 同序）
  (void)0;
  for (const auto &kv : g_ghostGroups) {
    Napi::Object go = Napi::Object::New(env);
    kGhostStateGroupEmitter(*kv, go);
    groups.Set(kv->sessionKey, go);
  }
  r.Set("groups", groups);
  return r;
}
Napi::Value GhostInit(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostInit@0x62f04：@autoreleasepool{EnsureGhostInit}
  //（0x62f18-0x62f28）→ Boolean(!screens.empty())（0x62f30-0x62f4c cset ne）。
  // 旧稿恒 true（[E] 锁屏/无屏宿主官方 false）。
  (void)info;
  @autoreleasepool { EnsureGhostInit(); }
  return Napi::Boolean::New(info.Env(), !g_ghostScreens.empty());
}
// [批次25 ghost25] GhostShow（=GhostMove 尾跳目标，0x63884 单指令 b GhostShow）与
// GhostClickRipple（0x64250）三体同构承载：[S] GhostShow@0x63154：argc>=2 且
// argv[0..1] typeof==napi_number（0x63170-0x63298）→ 否则 false（0x63314）→
// session=OptionalSessionArg(info,2)（0x632a4）→ g_requestSession.assign(空→"")
//（0x632b4-0x632d4）→ GroupForRequest（0x632e8）空→false（0x632ec）→
// @autoreleasepool{ x/y=DoubleValue（0x63408/0x634d8）→ BeginDirectFeedback(g,x,y,
// ripple)（0x63534 w1=0 / 0x64630 w1=1）} → true。旧稿：GhostShow 为恒 false 桩、
// GhostMove/ClickRipple 自写显形态（重复状态写入）。
static Napi::Value GhostMoveCommon(const Napi::CallbackInfo &info, bool ripple) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber())
    return Napi::Boolean::New(env, false);
  g_ghostRequestSession.assign(OptionalSessionArg(info, 2));
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return Napi::Boolean::New(env, false);
  @autoreleasepool {
    const double x = info[0].As<Napi::Number>().DoubleValue();
    const double y = info[1].As<Napi::Number>().DoubleValue();
    BeginDirectFeedback(*g, x, y, ripple);
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostShow(const Napi::CallbackInfo &info) { return GhostMoveCommon(info, false); }
Napi::Value GhostHide(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostHide@0x64770：@autoreleasepool{ session=
  // OptionalSessionArg(info,0)（0x647a0）→ g_requestSession.assign(空→"")
  //（0x647a8-0x647cc）→ ghost_cursor_hide()（0x647e0）} → true（0x647f8）。
  Napi::Env env = info.Env();
  @autoreleasepool {
    g_ghostRequestSession.assign(OptionalSessionArg(info, 0));
    ghost_cursor_hide();
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostMove(const Napi::CallbackInfo &info) { return GhostShow(info); }  // [S] 0x63884 尾跳
Napi::Value GhostMoveTarget(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostMoveTarget@0x63888 逐指令（全量对齐）：argc>=4 且
  // argv[0..3] typeof==napi_number（0x638ac-0x63b2c）→ 否则 false → x/y/kind/win=
  // DoubleValue（0x63c0c/0x63cdc/0x63dac/0x63e7c）→ isfinite 四验（0x63ecc-
  // 0x63f0c）→ trunc(kind)==kind 且 trunc(win)==win（0x63f24-0x63f38）→ kind>0
  //（0x63f3c b.ls）→ kind<=2147483647（0x63f44-0x63f54）→ win>=0（0x63f58 b.mi）
  // → win<=4294967295（0x63f60-0x63f70）→ argc>=5 且 argv[4].IsBoolean（0x63f7c-
  // 0x63f9c）→ trusted=BooleanValue，否则 false（0x64014）→ session=OptionalSession
  // Arg(info,6)（0x64028）→ g_requestSession.assign(空→"")（0x6403c-0x64054）→
  // GroupForRequest（0x64068）空→false → target 打包（0x64070-0x640a8）→
  // BeginTrackedFeedback(g,x,y,t,false)（0x640bc）→ true。旧稿=自写显形态+
  // GhostMotionBeginGlide（走 BeginDirectFeedback，target.flags 恒 0）。
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !info[0].IsNumber() || !info[1].IsNumber() ||
      !info[2].IsNumber() || !info[3].IsNumber())
    return Napi::Boolean::New(env, false);
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  const double kindD = info[2].As<Napi::Number>().DoubleValue();
  const double winD = info[3].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(kindD) || !std::isfinite(winD))
    return Napi::Boolean::New(env, false);
  if (std::trunc(kindD) != kindD || std::trunc(winD) != winD)
    return Napi::Boolean::New(env, false);
  if (!(kindD > 0.0) || kindD > 2147483647.0 || winD < 0.0 || winD > 4294967295.0)
    return Napi::Boolean::New(env, false);
  bool trusted = false;
  if (info.Length() >= 5 && info[4].IsBoolean()) trusted = info[4].As<Napi::Boolean>().Value();
  g_ghostRequestSession.assign(OptionalSessionArg(info, 6));
  GhostGroup *g = GroupForRequest();
  if (g == nullptr) return Napi::Boolean::New(env, false);
  BeginTrackedFeedback(*g, x, y,
                       GhostPackTarget((int32_t)kindD, (uint32_t)winD, trusted), false);
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostBeginAction(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostBeginAction@0x65e84：argc>=1（0x65e9c ldr+0x65ea0 cbz
  //——仅查零，无 >=2 门；[E] 形态电池 ghostBeginAction([0]) 官方 true）且 argv[0]
  // 非空（0x65eac cbz）且 typeof==napi_number（0x65ebc-0x65f0c）→ 否则 false
  //（0x65f50）；session=
  // OptionalSessionArg(info,1)（0x65f18）、title=OptionalSessionArg(info,2)
  //（0x65f24）→ @autoreleasepool{ kind=napi_get_value_int32(info[0])（0x66040-
  // 0x66044）→ 空串→nullptr（0x6608c-0x660e0）→ ghost_cursor_begin_action_
  // session_impl(kind,session,title)（0x660e4）} → true（0x660f8-0x66100）。
  // 旧稿：arg1 须 string|number（官方任意类型→空串→请求组）、kind 走 double、
  // 包装内自写一份状态。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsNumber())
    return Napi::Boolean::New(env, false);
  const std::string session = OptionalSessionArg(info, 1);
  const std::string title = OptionalSessionArg(info, 2);
  @autoreleasepool {
    ghost_cursor_begin_action_session_impl(info[0].As<Napi::Number>().Int32Value(),
                                           session.empty() ? nullptr : session.c_str(),
                                           title.empty() ? nullptr : title.c_str());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostClickRipple(const Napi::CallbackInfo &info) { return GhostMoveCommon(info, true); }
Napi::Value GhostBeginActionWithTitle(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostBeginActionWithTitle@0x64b28：argc>=3 且 typeof
  // argv[0]==napi_number（0x64bac）、argv[1]==napi_string（0x64de4）、argv[2]==
  // napi_string（0x66044）→ 否则 false；session/title=Utf8Value（0x64ff4/0x65070）
  // → @autoreleasepool{ ghost_cursor_update_badge(空串→nullptr)（0x650b4）} → true。
  // 不写请求会话全局、不 EnsureInit、不置显示。旧稿=自建「隐藏会话组」并写入
  // badgeText/fillHex（[E] multi-cursor/turn-end-remove-fresh 的 sessionCount 差）。
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber() || !info[1].IsString() || !info[2].IsString())
    return Napi::Boolean::New(env, false);
  const std::string session = info[1].As<Napi::String>().Utf8Value();
  const std::string title = info[2].As<Napi::String>().Utf8Value();
  @autoreleasepool {
    ghost_cursor_update_badge(session.empty() ? nullptr : session.c_str(),
                              title.empty() ? nullptr : title.c_str());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostEndAction(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostEndAction@0x66238：@autoreleasepool{ session=
  // OptionalSessionArg(info,0)（0x66268）→ g_requestSession.assign(空→"")
  //（0x66274-0x66294）→ ghost_cursor_end_action_session(NULL)（0x662a8 mov x0,#0
  //——实参恒空指针，经 GroupForRequest 作用于请求会话组；[E] 锁屏探针 bat→end：
  // sessionCount 1→2/displayGeneration +1 即此 EnsureGhostInit 副作用）} → true。
  // 旧稿=会话缺席建墓碑组（官方无此路径）。
  Napi::Env env = info.Env();
  const std::string session = OptionalSessionArg(info, 0);
  g_ghostRequestSession.assign(session);
  @autoreleasepool { ghost_cursor_end_action_session(nullptr); }  // [S] 0x662a8 mov x0,#0
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostShowFocusRect(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostShowFocusRect@0x66378：argc>=4 且 argv[0..3]
  // typeof==napi_number（0x66398-0x6661c）→ 否则 false → session=OptionalSession
  // Arg(info,4)（0x6662c）→ g_requestSession.assign(空→"")（0x6663c-0x6665c）→
  // @autoreleasepool{ x/y/w/h=DoubleValue（0x66754-0x669c4）→ ghost_cursor_show_
  // focus_rect(x,y,w,h)（0x66a20）} → true。旧稿=包装内自画（无 enabled 门、
  // 涟漪专用计数、不写请求会话）。
  Napi::Env env = info.Env();
  if (info.Length() < 4 || !info[0].IsNumber() || !info[1].IsNumber() ||
      !info[2].IsNumber() || !info[3].IsNumber())
    return Napi::Boolean::New(env, false);
  g_ghostRequestSession.assign(OptionalSessionArg(info, 4));
  @autoreleasepool {
    ghost_cursor_show_focus_rect(info[0].As<Napi::Number>().DoubleValue(),
                                 info[1].As<Napi::Number>().DoubleValue(),
                                 info[2].As<Napi::Number>().DoubleValue(),
                                 info[3].As<Napi::Number>().DoubleValue());
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetEnabled(const Napi::CallbackInfo &info) {
  // [E] bool→true 并写 enabled；其他形态→false。
  if (!IsArgBool(info, 0)) return Napi::Boolean::New(info.Env(), false);
  g_ghostEnabled = info[0].As<Napi::Boolean>().Value();  // [S] GhostSetEnabled 0x64a78 strb [0xbc280]
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostSetMultiCursorEnabled(const Napi::CallbackInfo &info) {
  if (!IsArgBool(info, 0)) return Napi::Boolean::New(info.Env(), false);
  g_ghostMultiCursor = info[0].As<Napi::Boolean>().Value();  // [S] GhostSetMultiCursorEnabled 0x65758 同构（0xbbd00）
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostSetCapture(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSetCapture@0x66bf0：argv[0] typeof==napi_boolean →
  // 否则 false；capture(0xbc281)=值（0x66dc8）→ 逐屏 [win setSharingType:capture]
  //（0x66dcc-0x66df0，1=ReadOnly/0=None）→ true。旧稿只存位不更新既有窗。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsBoolean())
    return Napi::Boolean::New(env, false);
  g_ghostCapture = info[0].As<Napi::Boolean>().Value();
  for (const GhostScreenWindow &sw : g_ghostScreens)
    [sw.win setSharingType:(g_ghostCapture ? NSWindowSharingReadOnly : NSWindowSharingNone)];
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetControllerStatus(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSetControllerStatus@0x66ea4：argv[0] typeof∈
  // {napi_string,napi_null}（0x66ec0-0x67168）→ 否则 false；null→
  // controllerHold(0xbc282)=0、空位=1（0x6716c-0x67178）；string→Utf8Value→
  // controllerHold=!empty（0x67378-0x673a0）→ 非空（0x673a4 cbz x8 跳隐藏路径）：
  // EnsureGhostInit（0x673a8）+StartAppKitPumpTimer 内联（0x673ac-0x673ec）→ true；
  // 空/null：screens 非空且无组可见→全窗 orderOut:nil（0x6717c-0x671f8）→ 停泵
  // 判定（0x671f8-0x6730c）→ true。旧稿：无条件 EnsureInit、无启停泵/orderOut。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !(info[0].IsString() || info[0].IsNull()))
    return Napi::Boolean::New(env, false);
  bool active;
  if (info[0].IsNull()) {
    active = false;
  } else {
    active = !info[0].As<Napi::String>().Utf8Value().empty();
  }
  g_ghostController = active;
  if (active) {
    EnsureGhostInit();
    StartAppKitPumpTimer();
    return Napi::Boolean::New(env, true);
  }
  if (!g_ghostScreens.empty() && !GhostAnyGroupVisible()) {
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];
  }
  GhostStopPumpIfIdle();
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSetRequestSession(const Napi::CallbackInfo &info) {
  // [E] string|null→true（r2 setRequestSession(null)→true——生产 finally 链
  // setRequestSession(null)；r7 f0/f1 零状态副作用）；其他形态→false。
  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  // [S] GhostSetRequestSession 0x652c8：null→assign("")（0x65578）；string→
  // Utf8Value 空串→"" 字面量 assign（0x6561c-0x65640）——写 0xbc2f0 请求会话全局。
  if (info[0].IsNull()) {
    g_ghostRequestSession.clear();
  } else {
    g_ghostRequestSession = info[0].As<Napi::String>().Utf8Value();
  }
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value GhostRemoveSession(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostRemoveSession@0x65c2c：argv[0] typeof==napi_string
  // → 否则 false；Utf8Value.c_str()→ghost_cursor_remove_session（0x65dbc）；无
  // @autoreleasepool（官方直调）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsString())
    return Napi::Boolean::New(env, false);
  ghost_cursor_remove_session(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
Napi::Value GhostSessionTurnEnd(const Napi::CallbackInfo &info) {
  // [批次25 ghost25] [S] GhostSessionTurnEnd@0x659d4：argv[0] typeof==napi_string
  // → 否则 false；Utf8Value.c_str()→ghost_cursor_session_turn_ended（0x65b64）。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || info[0].IsEmpty() || !info[0].IsString())
    return Napi::Boolean::New(env, false);
  ghost_cursor_session_turn_ended(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}'''

N_RENDER_SESSION_A = r'''  // [批次25 ghost25] [I] 0x679f8-0x67b48：session=OptionalSessionArg(info,3) 原串→
  // g_requestSession.assign（0x67a04-0x67a28，空串亦写）→ key=multi 且请求会话
  // 非空非 "default" ? 请求会话 : "default"（0x67a30-0x67b48，ResolveKey 同式）。
  // 旧稿经带折回的 OptionalSessionArg 直取且不写请求会话全局。
  const std::string session = OptionalSessionArg(info, 3);  // [b21-f3-C12] 提取件承载（0x679f8 官方调用面）
  g_ghostRequestSession.assign(session);'''

N_RENDER_SESSION_B = r'''  GhostGroup *it = FindGroup(ResolveKey());  // [批次25 ghost25] 0x67a30-0x67b48 折回式'''

N_OPTIONAL_SESSION = r'''// [b21-f3-C12] 官方 __Z18OptionalSessionArgRKN4Napi12CallbackInfoEm
// @0x62fd8（380B）全 TU 导出（T 形）。
// [批次25 ghost25] [S] 0x62fec-0x63124 逐指令：Length>idx 且 argv[idx] 非空且
// typeof==napi_string（0x62ff4-0x6306c）→ Utf8Value（0x63110）；否则空串——
// **无 multi/default 折回**（折回在各消费方：GroupForRequest 0x5e800 /
// ResolveKey 0x624c4 / GhostRenderPng 0x67a30 内联）。旧稿在此折回 "default"
// 会污染请求会话全局（ghost_cursor_request_session() 的 .empty() 语义）。
std::string OptionalSessionArg(const Napi::CallbackInfo &info, size_t idx) {
  std::string session;
  if (info.Length() > idx && info[idx].IsString())
    session = info[idx].As<Napi::String>().Utf8Value();
  return session;
}'''

N_REGGC = r'''        "  // [批次25 ghost25] 官方 RegisterGhostCursor@0x6d188 仅注册 22 键——不读 env、\n"
        "  // 不写 enabled（GhostCursorOverlayEnabled 自带惰性 env 缓存 0xbc289/0xbc28a）；\n"
        "  // 旧注册期 AxEnvFlag 预置行退役。\n")'''

# ============================================================ CABI zone（解码文本面）
N_CABI_PUMP_ACQUIRE = r'''// _ghost_appkit_pump_acquire@0x5d058：[批次25 ghost25] [S] EnsureAppKitPump
//（0x5d064）→ users(+0xc)+1（0x5d070-0x5d078）→ pumpInited&&!running（0x5d07c-
// 0x5d090）→ uv_timer_start(+0xf8,0,16)+running=1（0x5d0a4-0x5d0b8）。旧稿省略
// 启泵、users 为未入停泵判定的私有计数。
extern "C" void ghost_appkit_pump_acquire(void) {
  if (GhostMarshalToMain(^{ ghost_appkit_pump_acquire(); })) return;
  EnsureAppKitPump();
  g_ghostPumpUsers += 1;
  StartAppKitPumpTimer();
}'''

N_CABI_PUMP_RELEASE = r'''// _ghost_appkit_pump_release@0x5d124：[批次25 ghost25] [S] users−1（0x5d134-
// 0x5d140，subs b.lt 下溢不写回）→ 停泵判定（0x5d144-0x5d298：任一组 alpha>0.004
// 或 moving/settling、任一组 actionKind!=0、users>0、!running、controllerHold、
// pendingFx>0 任一为真不停；否则 uv_timer_stop+running=0）。
extern "C" void ghost_appkit_pump_release(void) {
  if (GhostMarshalToMain(^{ ghost_appkit_pump_release(); })) return;
  if (g_ghostPumpUsers > 0) g_ghostPumpUsers -= 1;
  GhostStopPumpIfIdle();
}'''

N_CABI_IS_READY = r'''// _ghost_cursor_is_ready@0x605ac：[批次25 ghost25] [S] screens 非空 cset
//（0x605b4-0x605bc begin!=end）——旧稿读组表非空。
extern "C" bool ghost_cursor_is_ready(void) {
  return !g_ghostScreens.empty();
}'''

N_CABI_GET_POSITION = r'''// _ghost_cursor_get_position@0x605e8：[批次25 ghost25] [S] 逐指令：双出参非空
//（0x605f0/0x605f4 cbz）→ GhostCursorOverlayEnabled（0x60614）→ GroupForRequest
//（0x6061c）空退 → hasPos(+0x50)==1（0x60624-0x6062c）→ lp=[groupLayer position]
//（0x60648）+screens[screenIdx].win.frame.origin（0x60658-0x6066c）→ *x=lp.x+
// wf.x、*y=PrimaryScreenFrame().size.height−(lp.y+wf.y)（0x60670-0x6067c）→
// 返回 isfinite(x)&&isfinite(y)（0x60680-0x606bc）。旧稿直读 motion.pos 且恒
// true；screenIdx<0 越界守卫为官方所无（官方 umull 直索引——本仓保留防御位，
// 登记分歧）。
extern "C" bool ghost_cursor_get_position(double *outX, double *outY) {
  if ([NSThread isMainThread]) {
    if (outX == nullptr || outY == nullptr) return false;
    if (!GhostCursorOverlayEnabled()) return false;
    GhostGroup *g = GroupForRequest();
    if (g == nullptr || !g->motion.hasPos) return false;
    if (g->screenIdx < 0 || (size_t)g->screenIdx >= g_ghostScreens.size()) return false;
    const CGPoint lp = [g->groupLayer position];
    const NSRect wf = [g_ghostScreens[(size_t)g->screenIdx].win frame];
    const double x = lp.x + wf.origin.x;
    const double y = PrimaryScreenFrame().size.height - (lp.y + wf.origin.y);
    *outX = x;
    *outY = y;
    return std::isfinite(x) && std::isfinite(y);
  }
  __block bool r = false;
  dispatch_sync(dispatch_get_main_queue(), ^{ r = ghost_cursor_get_position(outX, outY); });
  return r;
}'''

N_CABI_ACTIONS = r'''// _ghost_cursor_begin_action_session_impl@0x5d688：官方 w0=kind(int)/x1=session/
// x2=title。[批次25 ghost25] [S] 逐指令全量对齐：GhostCursorOverlayEnabled 门
//（0x5d6b4 cbz→ret）→ session 空（0x5d6bc）或 multiSession(0xbbd00) 关（0x5d6c8）
// 或 session 空串/"default"（0x5d754-0x5d798）或 deny 名单命中（0x5d79c-0x5d830）
// → GroupForRequest（0x5db50）；否则 groups 名找命中→复用、未命中 new GhostGroup
//（0x5da84-0x5db48：默认态+sessionKey.assign+multi=1+BuildGroupLayers+push_back）
// → 组空退（0x5dd28）→ EnsureGhostInit（0x5db5c——建组之后）→ hideCount+1
//（0x5db60）→ actionKind(+0x180)=kind==1?1:2（0x5db6c cinc）→ StartAppKitPump
// Timer 内联（0x5db7c-0x5dbbc）→ RenewActivityLease（0x5dbc4）→ title 非空
//（0x5dbc8 cbz/0x5dbcc ldrb）：SanitizeBadgeText（0x5dbe0）≠badgeText（memcmp
// 0x5dc30）→ assign+RebuildGroupBadge+UpdateGroupLayout（0x5dc38-0x5dc50）→
// actionKind==1 且 shown(+0x150)（0x5dd10-0x5dd18）→ GhostClickRippleInternal
//（当前位 +0x58/+0x60，0x5dd1c-0x5dd24）；==2 且 cursorContainer(+0x30) 非空且
// idle×occl>0（0x6dc78-0x6dc8c）→ CAKeyframeAnimation "transform.scale"
// values=@[@1,@0.92,@1.03,@1] keyTimes=@[@0,@0.4,@0.75,@1] duration=0.35
// removedOnCompletion forKey:@"keyPulse"（0x6dc90-0x6dd00）→ actionKind=0
//（0x5dd08 str wzr）。旧稿差：EnsureInit 先于建组（新组错过 RebuildScreenWindows
// 尾重挂→screenIdx 恒 -1）、无 hideCount/启泵、无 multi/deny 门、显式写 shown/
// 三 alpha、涟漪无 shown 门且取 (0,0)、keyPulse 后不清 actionKind。
extern "C" void ghost_cursor_begin_action_session_impl(int32_t kind, const char *session,
                                                        const char *title) {
  if (GhostMarshalToMain(^{ ghost_cursor_begin_action_session_impl(kind, session, title); })) return;
  if (!GhostCursorOverlayEnabled() || session == nullptr) return;  // [S] 0x5d6b4/0x5d6bc
  GhostGroup *g = nullptr;
  if (!g_ghostMultiCursor || session[0] == '\0' || strcmp(session, "default") == 0 ||
      GhostSessionRemoved(session)) {
    g = GroupForRequest();  // [S] 0x5db50（session 空串/default/multi 关/deny 命中四路汇合）
  } else {
    g = FindGroup(std::string(session));
    if (g == nullptr) g = GhostNewGroup(session, true);  // [S] 0x5da84-0x5db48
  }
  if (g == nullptr) return;      // [S] 0x5dd28
  EnsureGhostInit();                  // [S] 0x5db5c（建组之后）
  g->hideCount += 1;                  // [S] 0x5db60-0x5db68
  g->actionKind = kind == 1 ? 1 : 2;  // [S] 0x5db6c-0x5db78 cinc
  StartAppKitPumpTimer();             // [S] 0x5db7c-0x5dbbc
  RenewActivityLease(*g);             // [S] 0x5dbc4
  if (title != nullptr && title[0] != '\0') {  // [S] 0x5dbc8/0x5dbcc
    std::string t = SanitizeBadgeText(title);  // [S] 0x5dbe0
    if (t != g->badgeText) {                  // [S] memcmp 0x5dc30
      g->badgeText = t;
      RebuildGroupBadge(*g);
      UpdateGroupLayout(*g);
    }
  }
  if (g->actionKind == 1) {           // [S] 0x5dd10
    if (g->shown) GhostClickRippleInternal(g, g->motion.pos.x, g->motion.pos.y);
  } else if (g->actionKind == 2) {    // [S] 0x5dc70
    GhostAddKeyPulse(*g);              // 门=cursorContainer 非空 && idle×occl>0
    g->actionKind = 0;                 // [S] 0x5dd08
  }
}
// _ghost_cursor_begin_action@0x61208：x1=x2=0 尾跳 impl（无会话形，[S] 3 insns）。
extern "C" void ghost_cursor_begin_action(int32_t kind) {
  ghost_cursor_begin_action_session_impl(kind, nullptr, nullptr);
}
// _ghost_cursor_begin_action_session@0x61214：x2=0 尾跳 impl（[S] 2 insns）。
extern "C" void ghost_cursor_begin_action_session(int32_t kind, const char *session) {
  ghost_cursor_begin_action_session_impl(kind, session, nullptr);
}
// _ghost_cursor_begin_action_session3@0x61654：三参纯尾跳 impl（[S] 1 insn）。
extern "C" void ghost_cursor_begin_action_session3(int32_t kind, const char *session,
                                                    const char *title) {
  ghost_cursor_begin_action_session_impl(kind, session, title);
}
// _ghost_cursor_end_action@0x61658：[S] 2 insns（mov x0,#0; b）尾跳
// end_action_session(NULL)——[批次25 ghost25 勘误] NULL 非即退（旧稿 no-op）：
// 0x6167c cbz x0→0x619d4 = GroupForRequest（结束请求组动作）。
extern "C" void ghost_cursor_end_action(void) {
  ghost_cursor_end_action_session(nullptr);
}
// _ghost_cursor_end_action_session@0x61660：[批次25 ghost25] [S] 逐指令全量对齐：
// session==NULL（0x6167c cbz→0x619d4——NAPI GhostEndAction 0x662a8 恒传 x0=0、
// _ghost_cursor_end_action 0x61658 亦 x0=0 尾跳：结束「请求组」动作）或 multi 关或
// session 空串/"default"（0x61894）或 deny 命中（0x618b0-0x618cc）→ GroupForRequest
//（0x619d4，含 EnsureGhostInit 副作用）；否则 groups 名找命中→用之、未命中→亦
// GroupForRequest（0x619d0 cbnz/0x619d4）→ 组空退（0x619dc）→
// hideCount+1（0x619e0）→ actionKind 保存后清零（0x619ec-0x619f0）→ 旧 kind==1
// 且 flag160（0x619f4-0x619fc）：lease=uv_now+20000（0x61a08-0x61a18）+idle 扫描
// 一次拍重挂（0x61a1c-0x61ab4）→ 停泵判定（0x61ab8-0x61bec）。旧稿=「会话
// 缺席建墓碑组」（官方无此路径：缺席回落请求组）。
extern "C" void ghost_cursor_end_action_session(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_end_action_session(session); })) return;
  GhostGroup *g = nullptr;
  if (session == nullptr || !g_ghostMultiCursor || session[0] == '\0' ||
      strcmp(session, "default") == 0 || GhostSessionRemoved(session)) {
    g = GroupForRequest();               // [S] 0x6167c cbz→0x619d4 / 0x618cc
  } else {
    g = FindGroup(std::string(session));
    if (g == nullptr) g = GroupForRequest();  // [S] 0x619d0 cbnz→0x619e0；否则 0x619d4
  }
  if (g == nullptr) return;         // [S] 0x619dc
  g->hideCount += 1;                     // [S] 0x619e0-0x619e8
  const int32_t oldKind = g->actionKind;
  g->actionKind = 0;                     // [S] 0x619ec-0x619f0
  if (oldKind == 1 && (g->firstCheckSynced & 1)) {  // [S] 0x619f4-0x619fc
    g->leaseAtMs = uv_now(uv_default_loop()) + 20000;  // [S] 0x61a08-0x61a18
    GhostArmIdleScan();                  // [S] 0x61a1c-0x61ab4
  }
  GhostStopPumpIfIdle();                 // [S] 0x61ab8-0x61bec
}
// _ghost_cursor_update_badge@0x6121c：[批次25 ghost25] [S] 逐指令全量对齐（NAPI
// GhostBeginActionWithTitle 0x650b4 尾调本函数）：session 空/空串（0x61234/
// 0x6123c）或 multi 关（0x61248）即退 → title 空（0x61434）或 deny 命中
//（0x61438）或 title 空串（0x6143c）即退 → groups 名找，未命中建组（0x614bc-
// 0x614f0：默认态+sessionKey+multi=1+BuildGroupLayers+push_back；**不
// EnsureGhostInit**）→ SanitizeBadgeText（0x61500）≠badgeText（0x61504-
// 0x61558）→ assign+RebuildGroupBadge（0x61564-0x6156c）+superlayer 非空才
// UpdateGroupLayout（0x61570-0x61590）。旧稿差：未命中直接返回（不建组）、
// title 空串未短路、UpdateGroupLayout 无 superlayer 门。
extern "C" void ghost_cursor_update_badge(const char *session, const char *title) {
  if (GhostMarshalToMain(^{ ghost_cursor_update_badge(session, title); })) return;
  if (session == nullptr || session[0] == '\0' || !g_ghostMultiCursor) return;
  if (title == nullptr || GhostSessionRemoved(session)) return;  // [S] 0x61434/0x61438
  if (title[0] == '\0') return;                                  // [S] 0x6143c
  GhostGroup *g = FindGroup(std::string(session));
  if (g == nullptr) g = GhostNewGroup(session, true);                 // [S] 0x614bc-0x614f0
  std::string t = SanitizeBadgeText(title);                           // [S] 0x61500
  if (t != g->badgeText) {                                            // [S] 0x61504-0x61558
    g->badgeText = t;
    RebuildGroupBadge(*g);                                            // [S] 0x6156c
    if ([g->groupLayer superlayer] != nil) UpdateGroupLayout(*g);     // [S] 0x61570-0x61590
  }
}
// _ghost_cursor_session_turn_ended@0x5fe24：[批次25 ghost25] [S] 逐指令全量对齐：
// session 空（0x5fe40）即退 → @autoreleasepool → groups 名找（0x5fed8-0x5ffa8；
// 不查 deny/multi、不 EnsureInit），未命中即退（0x5ffa8）→ session=="default"
//（0x5ffe4-0x60030）且任一 multi(+0x18) 组 idle×occl>0.004 → 不隐藏 → 否则
// HideGroup(g, true)（0x5ffb0 w1=1——含 orderOut 面）。旧稿=HideGroup(false)+
// 调用方自清状态、无 default/多光标门。
extern "C" void ghost_cursor_session_turn_ended(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_session_turn_ended(session); })) return;
  if (session == nullptr) return;  // [S] 0x5fe40
  @autoreleasepool {
    GhostGroup *g = FindGroup(std::string(session));
    if (g == nullptr) return;      // [S] 0x5ffa8
    if (strcmp(session, "default") == 0) {  // [S] 0x5ffe4
      for (const auto &kv : g_ghostGroups)
        if (kv->multi && kv->idleAlpha * kv->occlusionAlpha > 0.004) return;
    }
    HideGroup(*g, true);                // [S] 0x5ffb0
  }
}
// _ghost_cursor_remove_session@0x60054：[批次25 ghost25] [S] 逐指令全量对齐：
// session 空（0x60074）即退 → @autoreleasepool → 空串/"default"（0x60104/0x60148）
// 即退 → deny 名单未含则 push（0x6014c-0x60218）→ groups 名找命中：
// [groupLayer removeFromSuperlayer]（0x602a4-0x602a8）+ fxLayers 逐层
// removeFromSuperlayer（0x602ac-0x602f0）+clear+vector 擦除（0x602f8-0x60350）
// → 无组 alpha>0.004（0x60358-0x60390）：停 visTimer（0x6038c-0x603cc）+全窗
// orderOut:nil（0x603d0-0x603f8）→ 停泵判定（0x603fc-0x60530）。旧稿=仅 deny
// push+erase（层留在屏上、无 orderOut/停泵）。
extern "C" void ghost_cursor_remove_session(const char *session) {
  if (GhostMarshalToMain(^{ ghost_cursor_remove_session(session); })) return;
  if (session == nullptr) return;  // [S] 0x60074
  @autoreleasepool {
    const std::string s(session);
    if (s.empty() || s == "default") return;  // [S] 0x60104/0x60148
    if (!GhostSessionRemoved(s)) g_ghostRemovedSessions.push_back(s);  // [S] 0x6014c-0x60218
    for (auto it = g_ghostGroups.begin(); it != g_ghostGroups.end(); ++it) {
      GhostGroup &g = **it;
      if (g.sessionKey != s) continue;
      [g.groupLayer removeFromSuperlayer];                         // [S] 0x602a4
      for (CALayer *l : g.fxLayers) [l removeFromSuperlayer];        // [S] 0x602ac-0x602f0
      g.fxLayers.clear();                                           // [S] 0x602f4
      g_ghostGroups.erase(it);                                      // [S] 0x602f8-0x60350
      break;
    }
    if (!GhostAnyGroupVisible()) {                                  // [S] 0x60358-0x60390
      GhostStopVisTimer();                                          // [S] 0x6038c-0x603cc
      for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x603d0
    }
    GhostStopPumpIfIdle();                                          // [S] 0x603fc-0x60530
  }
}
// _ghost_cursor_hide@0x62a5c：[批次25 ghost25] [S] 逐指令全量对齐（NAPI GhostHide
// 0x647e0 尾调）：screens 空（0x62a78-0x62a80）即退 → enabled（0x62a8c）：
// GroupForRequest 非空→HideGroup(g,true)（0x62a94-0x62aa0）后返 → 未 enabled：
// 逐组 HideGroup(g,false)（0x62abc-0x62ae0）→ 停 visTimer（0x62ae4-0x62b18）→
// 全窗 orderOut:nil（0x62b1c-0x62b38）→ 停泵判定（0x62b3c-0x62c90）。
// 旧稿=enabled 时仅请求组 HideGroup(true)，否则仅全组 HideGroup(true)。
extern "C" void ghost_cursor_hide(void) {
  if (GhostMarshalToMain(^{ ghost_cursor_hide(); })) return;
  if (g_ghostScreens.empty()) return;  // [S] 0x62a78-0x62a80
  @autoreleasepool {
    if (GhostCursorOverlayEnabled()) {      // [S] 0x62a8c
      GhostGroup *g = GroupForRequest();    // [S] 0x62a94
      if (g != nullptr) HideGroup(*g, true);  // [S] 0x62a9c w1=1
      return;
    }
    for (const auto &kv : g_ghostGroups) HideGroup(*kv, false);  // [S] 0x62abc-0x62ae0 w1=0
    GhostStopVisTimer();                                          // [S] 0x62ae4-0x62b18
    for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x62b1c
    GhostStopPumpIfIdle();                                        // [S] 0x62b3c
  }
}
// _ghost_cursor_show_focus_rect@0x61c28：4 double（d0-d3=x,y,w,h）。[批次25
// ghost25] [S] 逐指令全量对齐：GhostCursorOverlayEnabled 门（0x61c74 bl→
// 0x61cac cbz w0 退——官方先调 OverlayEnabled 再验参）→ isfinite(x/y/w/h) 四验
//（0x61c78-0x61cd4，w/h 另 b.ls 须 >0）→ EnsureGhostInit（0x61cd8）→ screens 空
// 退（0x61ce8）→ idx=ScreenIndexForPoint(frames, x+w/2, y+h/2) 负清零（0x61e40-
// 0x61f20）→ StartAppKitPumpTimer（0x61e68）→ 描边色 (0.12,0.55,1.0)×0.95
//（0x61e70-0x61ea8），ResolveKey 命中 multi 组→GroupStrokeColor(g,0.95)（0x61ebc-
// 0x61f10）→ 圆角矩形 path（半径 2，MoveTo+3×LineTo+4×ArcToPoint+Close，0x61f58-
// 0x62070）→ CAShapeLayer path/stroke/clear fill/lineWidth 1.5（0x61f40-0x620d8）
// → position=(w/2+GlobalDipToWindowContent(screens[idx],x,y).x, local.y−h/2)
//（0x620dc-0x620ec）/opacity 0（0x620f0）→ 宿主=GroupFxLayer(g,idx) 或
// screens[idx].view.layer addSublayer（0x620fc-0x6214c）→ pendingFx+1（0x6215c-
// 0x62168）→ CABasicAnimation "opacity" @1→@0 duration 0.6 removedOnCompletion
// forKey:@"focusFade"（0x6216c-0x621d8）→ dispatch_after(main, 0x29b92700ns=0.7s)
// 块 0x628ac（removeFromSuperlayer+pendingFx−1+停泵判定）。旧稿=无 enabled 门
//（[E] C/ghost/showFocusRect 禁用态仍计 ripples=1）、涟漪专用计数、无启泵、
// 块无停泵。
extern "C" void ghost_cursor_show_focus_rect(double fx, double fy, double fw, double fh) {
  if (GhostMarshalToMain(^{ ghost_cursor_show_focus_rect(fx, fy, fw, fh); })) return;
  if (!GhostCursorOverlayEnabled()) return;  // [S] 0x61c74-0x61cac
  if (!std::isfinite(fx) || !std::isfinite(fy) || !std::isfinite(fw) || !std::isfinite(fh) ||
      !(fw > 0.0) || !(fh > 0.0))
    return;  // [S] 0x61c78-0x61cd4：四参 |v|<=DBL_MAX（x/y 0x61cac/0x61ca4 cbz；w 0x61c9c b.gt；h 0x61cd4 tbnz）且 w/h>0（b.ls）——均在 EnsureGhostInit 之前
  EnsureGhostInit();                                 // [S] 0x61cd8
  if (g_ghostScreens.empty()) return;           // [S] 0x61ce8
  const std::vector<GhostFrame> frames = GhostScreenFrames();
  int sidx = ghost_geometry::ScreenIndexForPoint(frames, fw * 0.5 + fx, fh * 0.5 + fy);
  if (sidx < 0) sidx = 0;                            // [S] 0x61f20 bic
  if ((size_t)sidx >= g_ghostScreens.size()) return;  // 官方无（idx 恒在界内）
  StartAppKitPumpTimer();                            // [S] 0x61e68
  @autoreleasepool {
    NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:0.95];
    // [kuaizhao15] 官方形 ResolveKey() 承载（0x61ebc 消费面）。
    const std::string req = ResolveKey();
    GhostGroup *git = FindGroup(req);
    if (git != nullptr && git->multi)
      stroke = GroupStrokeColor(*git, 0.95);         // [S] 0x61ee8-0x61f10
    double hw = fw * 0.5, hh = fh * 0.5;
    CGMutablePathRef p = CGPathCreateMutable();
    CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);
    CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);
    CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh + 2, 2);
    CGPathAddLineToPoint(p, nullptr, hw, hh - 2);
    CGPathAddArcToPoint(p, nullptr, hw, hh, hw - 2, hh, 2);
    CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);
    CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);
    CGPathAddLineToPoint(p, nullptr, -hw, -hh + 2);
    CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);
    CGPathCloseSubpath(p);
    CAShapeLayer *shape = [CAShapeLayer layer];
    [shape setPath:p];
    CGPathRelease(p);
    [shape setStrokeColor:[stroke CGColor]];
    [shape setFillColor:[[NSColor clearColor] CGColor]];
    [shape setLineWidth:1.5];
    // [b21-f3-C11] 提取件承载（[S] 0x620dc-0x620ec：fadd d0,d8(w/2),d0(local.x)
    // / fsub d1,d1(local.y),d9(h/2)）
    CGPoint dip = GlobalDipToWindowContent(g_ghostScreens[(size_t)sidx], fx, fy);
    [shape setPosition:CGPointMake(hw + dip.x, dip.y - hh)];
    [shape setOpacity:0.0];
    CALayer *parent = nil;
    if (git != nullptr)
      parent = GroupFxLayer(*git, sidx);
    if (parent == nil) parent = [g_ghostScreens[(size_t)sidx].view layer];
    [parent addSublayer:shape];
    g_ghostPendingFx += 1;  // [S] 0x6215c-0x62168
    CABasicAnimation *fade =
        [CABasicAnimation animationWithKeyPath:@"opacity"];
    fade.fromValue = @1;  // [S] A3 批 0x62190 = intobj @1（0xb62d8）
    fade.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
    fade.duration = 0.6;  // [S] 0x3fe3333333333333
    fade.removedOnCompletion = YES;
    [shape addAnimation:fade forKey:@"focusFade"];
    dispatch_after(
        dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),
        dispatch_get_main_queue(), ^{
          // [S] block 0x628ac：removeFromSuperlayer（0x628c8）→ pendingFx−1
          //（0x628d0-0x628dc，b.lt 下溢不写回）→ 停泵判定（0x628e4-0x62a28）。
          [shape removeFromSuperlayer];
          if (g_ghostPendingFx > 0) g_ghostPendingFx -= 1;
          GhostStopPumpIfIdle();
        });
  }
}'''

# ============================================================ ops（生成器源码文本面）
_L, _S = "line", "span"
OPS_SRC = [
    (_S, "G25-01 tick-settle-threshold",
     "      // [E] 终止阈值行为实测：|vel|<3.0 且 |delta|<0.3（三场景 45/56/35 步逐位复现，",
     "      if (vmag < 3.0 && dmag < 0.3) {", N_TICK),
    (_L, "G25-02 field-alpha", "  double idleAlpha = 0, occlusionAlpha = 0, feedbackAlpha = 0;", N_FIELD_ALPHA, 1),
    (_L, "G25-03 field-placed",
     "  bool pendingRipple = false, placed = false;  // animating 改由 motion 派生（官方组态=moving||settling）", N_FIELD_PLACED, 1),
    (_L, "G25-04 field-fill", '  std::string badgeText = "", fillHex = "#1F8CFF";', N_FIELD_FILL, 1),
    (_L, "G25-05 field-cursor-container", "  CALayer *badgeLayer = nil;       // +0x38 badge 容器（锚定层）",
     N_FIELD_CURSOR_CONTAINER, 1),
    (_L, "G25-06 field-badge", "  CALayer *badgeTextBox = nil;     // 官方 +0x38 存的中间容器（含文本层）",
     N_FIELD_BADGE, 1),
    (_S, "G25-07 field-createnote",
     "  // [E] 本批双 addon 对照实测：官方 groups 输出序=创建序（vector 插入序），",
     "  uint64_t createSeq = 0;", N_CREATENOTE),
    (_S, "G25-08 globals+OverlayEnabled", "static bool g_ghostEnabled = false;", "static int g_ghostRipples = 0;", N_GLOBALS),
    (_S, "G25-09 frames-retire", "static std::vector<GhostFrame> g_ghostFrames;", "@close", N_FRAMES_DECL),
    (_S, "G25-10 group-helpers", "// [E] groups 创建序（ghostState 输出按 seq 排序=官方 vector 插入序）", "@close", N_GROUP_HELPERS),
    (_S, "G25-11 fwd-decls", "static void AttachGroupToScreen(GhostGroup &g);",
     "static void UpdateGroupLayout(GhostGroup &g);", N_FWD),
    (_S, "G25-12 sharingType", '      const char *capEnv = getenv("ZCODE_CUA_GHOST_CAPTURE");',
     "      [win setSharingType:capture ? NSWindowSharingReadOnly : NSWindowSharingNone];", N_SHARING),
    (_L, "G25-13 threshold-rebuild", "      if (kv->idleAlpha * kv->occlusionAlpha > 0.0039062501) {",
     "      if (kv->idleAlpha * kv->occlusionAlpha > 0.004) {  // [批次25 ghost25] [S] 0x6e7c4-0x6e7dc（0x3f70624dd2f1a9fc=0.004）", 1),
    (_L, "G25-14 drop-collect-frames-call", "    GhostCollectFrames();  // DisplayFrame 收集（CGDisplayBounds 原值，批次3 同源）",
     "    // [批次25 ghost25] 全局帧表退役（官方无；帧由 screens 派生，见 GhostScreenFrames）", 1),
    (_L, "G25-15 screens+GhostScreenFrames", "static std::vector<GhostScreenWindow> g_ghostScreens;", N_SCREENS_FN, 1),
    (_S, "G25-16 BuildGroupLayers", "@prefix:static void BuildGroupLayers(GhostGroup &g) {", "@close", N_BUILD_LAYERS),
    (_S, "G25-17 AttachGroupToScreen", "@prefix:static void AttachGroupToScreen(GhostGroup &g) {", "@close", N_ATTACH),
    (_S, "G25-18 UpdateGroupLayout", "// [S] UpdateGroupLayout 0x5f608：CATransaction+setDisableActions:YES；", "@close", N_UPDATE_LAYOUT),
    (_S, "G25-19 ApplyGroupAlpha", "// [S] ApplyGroupAlpha 0x6ede4：alpha=idleAlpha×occlusionAlpha（float 截断）；", "@close", N_APPLY_ALPHA),
    (_S, "G25-20 GhostClickRippleInternal", "// [S] GhostClickRippleInternal 0x5f83c：ScreenIndexForPoint→GroupFxLayer→", "@close", N_RIPPLE),
    (_S, "G25-21 pump+EnsureAppKitPump+stop-predicates", "// [S] EnsureAppKitPump 0x5cefc：uv_prepare 挂 default loop（NSApp 排空），", "@close", N_PUMP),
    (_S, "G25-22 HideGroup", '// [S] HideGroup 0x62cac 渲染面：removeAnimationForKey:@"idleFade"(0xb5bf8) +', "@close", N_HIDE),
    (_S, "G25-23 lease-decls", "static void GhostStartPumpTimer(Napi::Env env);",
     "static bool g_ghostIdleScanInited = false;", N_LEASE_DECL),
    (_S, "G25-24 retire-GhostTrySyncFirstCheck", "// flags 兼容入口（RenewActivityLease 旧调用面——flags 与组 target 一致时读组，", "@close", N_RETIRED_NOTE_SYNC),
    (_S, "G25-25 GhostAddKeyPulse", "@prefix:static void GhostAddKeyPulse(GhostGroup &g) {", "@close", N_KEYPULSE),
    (_S, "G25-26 RenewActivityLease", "// [S] RenewActivityLease 0x5eeb4 逐指令：", "@close", N_RENEW),
    (_S, "G25-27 IdleScanTimer", "// [S] IdleScanTimer 0x70204：flag160==1 组逐个：lease>now → 记最小值；", "@close", N_IDLE_SCAN),
    (_S, "G25-28 GhostBeginGroupIdleFade", "// [S] 淡出（IdleScanTimer 0x70330-0x704d8 + [E] 21s 状态形态）：hideCount+1", "@close", N_IDLE_FADE),
    (_S, "G25-29 RebuildGroupBadge", "// [S] RebuildGroupBadge 0x5f07c（批次6 限制5 收口）：textLayer(+0x40)/容器", "@close", N_REBUILD_BADGE),
    (_S, "G25-30 pump-timer-section", "// —— 5h 泵与反馈管线 ——",
     "@close:@prefix:static void StartAppKitPumpTimer() {", N_PUMP_TIMER),
    (_L, "G25-31 probe-inflight-def-moved", "static std::atomic<uint8_t> g_ghostProbeInFlight{0};",
     "// [批次25 ghost25] g_ghostProbeInFlight/g_ghostProbeRescan 定义前移至泵状态面（GhostStopVisTimer 消费）", 1),
    (_L, "G25-32 probe-rescan-def-moved", "static std::atomic<uint8_t> g_ghostProbeRescan{0};", "", 1),
    (_S, "G25-33 probe-block-split", "@prefix:// [S] 探测双块（0x6f970/0x6fac4）。块_1（UTILITY 队列）", "@close", N_PROBE_BLOCKS),
    (_L, "G25-34 probe-dispatch-note", "    // [S] 块_1+主队列块_2 派发链（node 宿主主队列死信 [I]）",
     "    // [批次25 ghost25] 块_1（UTILITY 队列）→ 块_2 dispatch_async(main)（官方 0x6fac0）；\n"
     "    // [E] main queue 块经 PumpNSRunLoop 的 CFRunLoopRunInMode 实际被执行", 1),
    (_L, "G25-35 probe-dispatch-call", "    GhostVisibilityProbeRunBlocks(kept.get());", "    GhostProbeBlock1(kept);", 1),
    (_L, "G25-36 deny-list-def-moved", "static std::vector<std::string> g_ghostRemovedSessions;",
     "// [批次25 ghost25] g_ghostRemovedSessions 定义前移至组表定义处（GroupForRequest/ExplicitSession 消费面之前）", 1),
    (_L, "G25-37 GroupForRequest", "static GhostGroup *GroupForRequest() { return &GhostGroupsGet(ResolveKey()); }",
     N_GROUP_FOR_REQUEST, 1),
    (_S, "G25-38 GroupForExplicitSession", "@prefix:static GhostGroup *GroupForExplicitSession(const char *session) {", "@close", N_GROUP_EXPLICIT),
    (_S, "G25-39 BeginTrackedFeedback", "// [S] BeginTrackedFeedback@0x6071c 全量（move 族尾参 false/click 族 true）：", "@close", N_TRACKED),
    (_S, "G25-40 retire-old-RenewActivityLease", "// [S] RenewActivityLease@0x5eeb4 的无 env 承载（发布链 worker/主队列块上下文）：", "@close",
     "// [批次25 ghost25] 旧 RenewActivityLease(GhostGroup&) 无 loop 缓存承载退役——官方单参形态为唯一定义（见上方 G25-26）。"),
    (_S, "G25-41 six-move-ripple-cabi", "// [S] ghost_cursor_move_to/_target/click_ripple/_target C-ABI 族（0x606c4/",
     "@close:@prefix:static void GhostCursorClickRippleTargetSession(double x, double y, int32_t kind,", N_SIX),
    (_S, "G25-42 BeginDirectFeedback", "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {",
     "@close:  if (ripple) GhostClickRippleInternal(&g, tx, ty);", N_DIRECT),
    (_S, "G25-43 EnsureGhostInit", "static void EnsureGhostInit() {", "@close:  RenewActivityLease(env, g, 0);", N_ENSURE_INIT),
    (_S, "G25-44 NAPI-face", "Napi::Value GhostState(const Napi::CallbackInfo &info) {",
     '@close:    HideGroup(*it, false);  // [S] HideGroup(false)：不 orderOut 全窗', N_NAPI),
    (_L, "G25-45 OptionalSessionArg-contract", "  const std::string session = OptionalSessionArg(info, 3);  // [b21-f3-C12] 提取件承载（0x679f8 官方调用面）",
     N_RENDER_SESSION_A, 1),
    (_L, "G25-46 RenderPng-key-foldback", "  GhostGroup *it = FindGroup(session);", N_RENDER_SESSION_B, 1),
    (_S, "G25-47 OptionalSessionArg", "@prefix:// [b21-f3-C12] 官方 __Z18OptionalSessionArgRKN4Napi12CallbackInfoEm", "@close", N_OPTIONAL_SESSION),
    # —— _duotu_split 的 ghost 域切分锚同步（生成器 Python 代码面）——
    (_L, "G25-48 duotu-M_GMBG-anchor",
     '    M_GMBG = "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {"',
     '    M_GMBG = "static void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple) {"  # [批次25 ghost25] GhostMotionBeginGlide 退役→切分锚改 BeginDirectFeedback 定义行', 1),
    (_L, "G25-49 duotu-enabled-replace-target",
     "        'extern \"C\" bool ghost_cursor_enabled() { return g_ghostEnabled; }')",
     "        'extern \"C\" bool ghost_cursor_enabled() { return GhostCursorOverlayEnabled(); }')  # [批次25 ghost25] 官方 0x5d2a8 尾跳 GhostCursorOverlayEnabled", 1),
    (_S, "G25-50 duotu-reggc-env-preset",
     '        "  // [duotu19] 官方 GhostCursorOverlayEnabled@0x5d324 读点等价面：env 预置\\n"',
     '        "  g_ghostEnabled = AxEnvFlag(\\"ZCODE_CUA_CURSOR_OVERLAY\\");\\n")', N_REGGC),
]

N_CABI_ENSURE_NSAPP = r'''extern "C" void ghost_ensure_nsapp(void) {
  if (GhostMarshalToMain(^{ ghost_ensure_nsapp(); })) return;  // [批次25 ghost25] 离主封送后重入（函数体单份留同名符号）
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
    [app finishLaunching];
    EnsureAppKitPump();
  }
}'''

# ============================================================ ops（CABI_ZONES 解码文本面）
OPS_CABI = [
    (_S, "G25-C00 ensure_nsapp-reentrant", '@prefix:extern "C" void ghost_ensure_nsapp(void) {', "@close", N_CABI_ENSURE_NSAPP),
    (_S, "G25-C01 pump-users-def-retire", "// 官方 +0xc 泵引用计数面（数据符号不入 canon t/T 口径）。",
     "static int32_t g_ghostAppKitPumpUsers = 0;",
     "// [批次25 ghost25] 引用计数并入泵状态面 g_ghostPumpUsers（官方 0xbc290，参与停泵判定）。"),
    (_S, "G25-C02 pump_acquire", "@prefix:// _ghost_appkit_pump_acquire@0x5d058：", "@close", N_CABI_PUMP_ACQUIRE),
    (_S, "G25-C03 pump_release", "@prefix:// _ghost_appkit_pump_release@0x5d124：", "@close", N_CABI_PUMP_RELEASE),
    (_S, "G25-C04 is_ready", "@prefix:// _ghost_cursor_is_ready@0x605ac：", "@close", N_CABI_IS_READY),
    (_S, "G25-C05 get_position", "@prefix:// _ghost_cursor_get_position@0x605e8：", "@close", N_CABI_GET_POSITION),
    (_S, "G25-C06 action/session/hide/focus-rect",
     "@prefix:// _ghost_cursor_begin_action@0x61208：",
     '@close:@prefix:extern "C" void ghost_cursor_show_focus_rect(', N_CABI_ACTIONS),
]


def _enc(text):
    """CABI_ZONES 字面量回编码（与原书写风格一致：单引号 + \\n \\' \\\\ 转义）。"""
    return "'" + text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n") + "'"


def _line_span(text, line):
    key = "\n" + line + "\n"
    if text.count(key) != 1:
        return None
    i = text.find(key) + 1
    return i, i + len(line)


def _resolve_line(text, spec):
    if spec.startswith("@prefix:"):
        pre = spec[len("@prefix:"):]
        hits = [i for i in range(len(text))
                if (i == 0 or text[i - 1] == "\n") and text.startswith(pre, i)]
        if len(hits) != 1:
            return None
        j = text.find("\n", hits[0])
        return hits[0], (len(text) if j < 0 else j)
    return _line_span(text, spec)


def _close_brace(text, from_idx):
    j = text.find("\n}\n", from_idx)
    return None if j < 0 else (j + 1, j + 2)


def _plan(text, ops, where):
    """全量校验 + 解析为 [(start, end, new, name)]（基于同一份文本的绝对偏移）。"""
    errs, out = [], []
    for op in ops:
        kind, name = op[0], op[1]
        if kind == _L:
            old, new = op[2], op[3]
            want = op[4] if len(op) > 4 else 1
            key = "\n" + old + "\n"
            n = text.count(key)
            if n != want:
                errs.append(f"{where}/{name}: 行锚命中 {n} 次（需 {want}）: {old[:80]!r}")
                continue
            i = 0
            for _ in range(n):
                i = text.find(key, i) + 1
                out.append((i, i + len(old), new, name))
                i += len(old)
            continue
        _, _, start, end, new = op
        s = _resolve_line(text, start)
        if s is None:
            errs.append(f"{where}/{name}: 起始行锚缺失/不唯一: {start[:80]!r}")
            continue
        e = None
        if end == "@close":
            e = _close_brace(text, s[1])
        elif end.startswith("@close:"):
            m = _resolve_line(text, end[len("@close:"):])
            if m is not None and m[0] > s[0]:
                e = _close_brace(text, m[1])
        else:
            e = _resolve_line(text, end)
        if e is None or not e[0] > s[0]:
            errs.append(f"{where}/{name}: 结束锚缺失/不唯一/在起始之前: {end[:80]!r}")
            continue
        out.append((s[0], e[1], new, name))
    out.sort(key=lambda t: (t[0], t[1]))
    for a, b in zip(out, out[1:]):
        if a[1] > b[0]:
            errs.append(f"{where}: 区间重叠 {a[3]} × {b[3]}")
    return out, errs


def _apply(text, plan):
    for s, e, new, _name in sorted(plan, reverse=True):
        text = text[:s] + new + text[e:]
    return text


def _cabi_literal(src):
    a = src.find("\nCABI_ZONES = '")
    if a < 0:
        return None
    a += 1
    b = src.find("\n", a)
    lit = src[a:b]
    if not (lit.startswith("CABI_ZONES = '") and lit.endswith("'")):
        return None
    return a, b, lit


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: ghost25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[ghost25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    errs = []
    plan, e = _plan(src, OPS_SRC, "src")
    errs += e
    cabi = _cabi_literal(src)
    if cabi is None:
        errs.append("cabi: CABI_ZONES 字面量定位失败")
    else:
        a, _b, lit = cabi
        body = lit[len("CABI_ZONES = "):]
        text = ast.literal_eval(body)
        if _enc(text) != body:
            errs.append("cabi: 回编码风格与原字面量不一致（拒绝写回）")
        cplan, e = _plan(text, OPS_CABI, "cabi")
        errs += e
        if not e:
            new_body = _enc(_apply(text, cplan))
            off = a + len("CABI_ZONES = ")
            plan.append((off, off + len(body), new_body, "CABI_ZONES"))
            plan.sort(key=lambda t: (t[0], t[1]))
            for x, y in zip(plan, plan[1:]):
                if x[1] > y[0]:
                    errs.append(f"src: 区间重叠 {x[3]} × {y[3]}")
    if errs:
        print("[ghost25-batch25] 锚校验失败：\n  " + "\n  ".join(errs))
        return 2
    if check:
        print(f"[ghost25-batch25] --check 通过（{len(OPS_SRC)} 源码锚 + {len(OPS_CABI)} CABI 锚全部按期望命中，未写入）")
        return 0
    out = _apply(src, plan)
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[ghost25-batch25] 应用完成：{len(OPS_SRC) + len(OPS_CABI)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
