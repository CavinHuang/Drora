#!/usr/bin/env python3
"""ghost 渲染层域补丁（批次 6，2026-11-21）。

官方 3.18.2（sha256 a468e3b1…）ax_native.node 反汇编取证复刻 ghost 的
NSWindow+CALayer 真渲染栈：RebuildScreenWindows/BuildGroupLayers/
AttachGroupToScreen/UpdateGroupLayout/ApplyGroupAlpha/GroupFxLayer/
GhostClickRippleInternal/SessionStrokeForFill（dlsym 直调 11 色真值表验证）+
ghost_cursor_window_id 真值接线（批次 5 恒 0 → 渲染窗 windowNumber）。
详见 batches/ghost_render.md。

用法：python3 batches/ghost_render.py <生成器路径>（可选第二参 binding.gyp 路径）。
锚未命中打印锚名并退出 2。
"""
import sys

RENDER_STACK = r'''
// ===== [批次 ghost-render] 5g 渲染栈（NSWindow+CALayer 真渲染）=====
// [S] 官方符号族（nm/otool -tV 反汇编，地址=arm64 vaddr）：
//  RebuildScreenWindows 0x6e14c / BuildGroupLayers 0x5df24 /
//  AttachGroupToScreen 0x6ded4 / UpdateGroupLayout 0x5f608 /
//  ApplyGroupAlpha 0x6ede4 / GroupFxLayer 0x626b4 /
//  GhostClickRippleInternal 0x5f83c / RenewActivityLease 0x5eeb4 /
//  PrimaryScreenFrame 0x6eb00 / GroupStrokeColor 0x6259c /
//  SessionStrokeForFill 0x71b30（dlsym 直调 11 色真值表 11/11 零差）。
// 行为对照=batches/ghost_render.md（CGWindowList 窗口参数对照+像素采样）。
// —— GhostScreenWindow（官方 0xbc2a0 vector 元素，0x50 步进）——
struct GhostScreenWindow {
  NSWindow *win = nil;     // +0x00（官方 retain）
  NSView *view = nil;      // +0x08（官方 retain）
  double x = 0, y = 0, w = 0, h = 0;  // +0x10 DisplayFrame（CG 坐标）
  int32_t displayIdx = 0;  // +0x48
  int32_t windowNumber = 0;  // +0x4c（ghost_cursor_window_id 0x605c4 真值源）
};
static std::vector<GhostScreenWindow> g_ghostScreens;
static bool g_ghostNsAppReady = false;
// [E] groups 创建序（ghostState 输出按 seq 排序=官方 vector 插入序）
static uint64_t g_ghostGroupSeq = 0;
static GhostGroup &GhostGroupsGet(const std::string &key) {
  auto it = g_ghostGroups.find(key);
  if (it == g_ghostGroups.end()) {
    it = g_ghostGroups.emplace(key, GhostGroup()).first;
    it->second.createSeq = ++g_ghostGroupSeq;
  }
  return it->second;
}
// 前向声明（RebuildScreenWindows 早于布局函数定义，官方同文件序）
static void GhostAttachGroupToScreen(GhostGroup &g);
static void GhostUpdateGroupLayout(GhostGroup &g);
// ghost_cursor_window_id（官方 C 导出 0x605c4）：会话表（screens vector）
// 非空时读首元素 +0x4c 的 NSWindow windowNumber；空表恒 0（官方 cbz 分支同形）。
// 批次 5 前恒 0（无窗口等价「无 ghost 光标窗在屏」）；本批接线渲染真值。
static uint32_t AxGhostCursorWindowId() {
  if (g_ghostScreens.empty()) return 0;
  return (uint32_t)g_ghostScreens[0].windowNumber;
}
static void GhostPrepareNSApp() {
  // [S] EnsureGhostInit 0x5ec14-0x5ec40：sharedApplication →
  // setActivationPolicy:1（NSApplicationActivationPolicyAccessory）→
  // finishLaunching。headless node 可安全执行（pip-controller-runtime 批先例）。
  if (g_ghostNsAppReady) return;
  g_ghostNsAppReady = true;
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
    [app finishLaunching];
  }
}
static double GhostPrimaryScreenHeight() {
  // [S] PrimaryScreenFrame 0x6eb00：[NSScreen.screens firstObject frame].size
  // （仅取 w/h，d8=d2/d9=d3）；无屏返回 0。UpdateGroupLayout/涟漪的 y 翻转源。
  @autoreleasepool {
    NSArray<NSScreen *> *s = [NSScreen screens];
    if (s.count == 0) return 0;
    return [s.firstObject frame].size.height;
  }
}
// [S] ghost_motion::SessionStrokeForFill 0x71b30 逐指令：RGB→HSL（max/min、
// L=(max+min)/2、S=Δ/(2-max-min) 或 Δ/(max+min) 按 L>0.5、H 四分支 ×60）→
// (H, S, 0.55×L) → HSL→RGB（q/p 色彩剪裁）。[E] dlsym 直调官方 11 色
// 真值表 11/11 零差（#FFE485→(213,166,0) … #BCACDD→(92,63,153)，
// /tmp 取证 2026-11-21；round=fcvtas 半远离零）。
static void GhostSessionStrokeForFill(int r, int g, int b, double out[3]) {
  double rr = r / 255.0, gg = g / 255.0, bb = b / 255.0;
  double mx = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);
  double mn = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);
  double l = (mx + mn) * 0.5;
  double d = mx - mn;
  if (d == 0) { out[0] = rr; out[1] = gg; out[2] = bb; return; }  // 灰度直通
  double s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  double hp;
  if (mx == rr) hp = std::fmod((gg - bb) / d + 6.0, 6.0);
  else if (mx == gg) hp = (bb - rr) / d + 2.0;
  else hp = (rr - gg) / d + 4.0;
  double L = 0.55 * l;
  double c = (1 - std::fabs(2 * L - 1)) * s;
  double x = c * (1 - std::fabs(std::fmod(hp, 2.0) - 1));
  double r1, g1, b1;
  if (hp < 1) { r1 = c; g1 = x; b1 = 0; }
  else if (hp < 2) { r1 = x; g1 = c; b1 = 0; }
  else if (hp < 3) { r1 = 0; g1 = c; b1 = x; }
  else if (hp < 4) { r1 = 0; g1 = x; b1 = c; }
  else if (hp < 5) { r1 = x; g1 = 0; b1 = c; }
  else { r1 = c; g1 = 0; b1 = x; }
  double m = L - c * 0.5;
  out[0] = r1 + m; out[1] = g1 + m; out[2] = b1 + m;
}
// GhostGroup 渲染指针在 GhostGroup 结构体（本批补丁注入）。[S] 0x5dfb8-0x5e00c：
// multi → SessionFillForId(name) RGB；非 multi → 字面 (31,140,255)（default
// 蓝 #1F8CFF，不走 palette——[E] 本批像素对照实测官方 default 箭头即此色）。
static void GhostFillRgbForKey(bool multi, const std::string &key, double out[3]) {
  if (!multi) { out[0] = 31 / 255.0; out[1] = 140 / 255.0; out[2] = 1.0; return; }
  const char *hex = SessionFillForId(key);
  unsigned v = 0;
  if (hex != nullptr && hex[0] == '#' && sscanf(hex + 1, "%x", &v) == 1) {
    out[0] = ((v >> 16) & 0xff) / 255.0;
    out[1] = ((v >> 8) & 0xff) / 255.0;
    out[2] = (v & 0xff) / 255.0;
  } else { out[0] = 31 / 255.0; out[1] = 140 / 255.0; out[2] = 1.0; }
}
static NSColor *GhostGroupStrokeColor(const GhostGroup &g, const std::string &key,
                                       double alpha) {
  // [S] GroupStrokeColor 0x6259c：multi → SessionFillForId→SessionStrokeForFill
  // (r,g,b)/255；非 multi → 字面 (0.12, 0.55, 1.0)（0x3fbeb851…/0x3fe19999…/1.0）。
  if (g.multi) {
    const char *hex = SessionFillForId(key);
    unsigned v = 0;
    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, "%x", &v);
    int r = (v >> 16) & 0xff, gg = (v >> 8) & 0xff, b = v & 0xff;
    double s[3];
    GhostSessionStrokeForFill(r, gg, b, s);
    return [NSColor colorWithRed:s[0] green:s[1] blue:s[2] alpha:alpha];
  }
  return [NSColor colorWithRed:0.12 green:0.55 blue:1.0 alpha:alpha];
}
static void GhostRebuildScreenWindows() {
  // [S] RebuildScreenWindows 0x6e14c 全流程：清组层（removeFromSuperlayer+
  // fxLayers 清空+screenIdx=-1）→ 清旧窗（win/view release）→
  // CurrentDisplayFrames（CGGetActiveDisplayList+CGDisplayBounds；镜像屏记
  // mirrored 标志）→ 每非镜像屏 NSScreen.screens 匹配（x/w/h 三验 fabs<0.5，
  // 0x6e30c-0x6e338；y 不验——AppKit 翻转）→ NSWindow 全参数创建 →
  // displayGeneration+1（0x6e754）→ 组重挂+条件 orderFront。
  @autoreleasepool {
    GhostPrepareNSApp();
    for (auto &kv : g_ghostGroups) {
      GhostGroup &g = kv.second;
      if (g.groupLayer != nil) [g.groupLayer removeFromSuperlayer];
      for (CALayer *l : g.fxLayers) {
        [l removeFromSuperlayer];
        [l release];
      }
      g.fxLayers.clear();
      g.screenIdx = -1;
    }
    for (const GhostScreenWindow &sw : g_ghostScreens) {
      [sw.view release];
      [sw.win release];  // setReleasedWhenClosed:NO：release 不关窗
    }
    g_ghostScreens.clear();
    GhostCollectFrames();  // DisplayFrame 收集（CGDisplayBounds 原值，批次3 同源）
    // CG display 明细（镜像判定需要 displayId；帧值与 g_ghostFrames 同源）
    CGDirectDisplayID ids[16] = {0};
    uint32_t count = 0;
    if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) count = 0;
    NSArray<NSScreen *> *screens = [NSScreen screens];
    for (uint32_t i = 0; i < count; i++) {
      // [S] 0x6e290：镜像屏（CGDisplayMirrorsDisplay!=0）跳过建窗（帧仍入表）
      if (CGDisplayMirrorsDisplay(ids[i]) != 0) continue;
      CGRect df = CGDisplayBounds(ids[i]);
      NSScreen *matched = nil;
      for (NSScreen *sc in screens) {
        NSRect f = [sc frame];
        if (std::fabs(f.origin.x - df.origin.x) < 0.5 &&
            std::fabs(f.size.width - df.size.width) < 0.5 &&
            std::fabs(f.size.height - df.size.height) < 0.5) { matched = sc; break; }
      }
      if (matched == nil) continue;  // [S] 0x6e374：无匹配 NSScreen 跳过
      // [S] 0x6e394-0x6e434 窗口参数逐条：borderless(styleMask=0)/backing=2
      // (Buffered)/defer:NO + setOpaque:NO + clearColor + setHasShadow:NO +
      // setIgnoresMouseEvents:YES + setLevel:1000(0x3e8) +
      // setCollectionBehavior:0x111(CanJoinAllSpaces|FullScreenAuxiliary|
      // IgnoresCycle) + setReleasedWhenClosed:NO
      NSWindow *win = [[NSWindow alloc]
          initWithContentRect:[matched frame] styleMask:0
               backing:NSBackingStoreBuffered defer:NO];
      [win setOpaque:NO];
      [win setBackgroundColor:[NSColor clearColor]];
      [win setHasShadow:NO];
      [win setIgnoresMouseEvents:YES];
      [win setLevel:1000];  // [E] CGWindowList 实测官方 ghost 窗 layer=1000
      [win setCollectionBehavior:(NSWindowCollectionBehaviorCanJoinAllSpaces |
                                  NSWindowCollectionBehaviorFullScreenAuxiliary |
                                  NSWindowCollectionBehaviorIgnoresCycle)];
      [win setReleasedWhenClosed:NO];
      // [S] 0x6e434-0x6e484：ZCODE_CUA_GHOST_CAPTURE ∈ {'1','T','t'} →
      // setSharingType:1(ReadOnly) else 0(None)
      const char *capEnv = getenv("ZCODE_CUA_GHOST_CAPTURE");
      bool capture = capEnv != nullptr &&
                     (capEnv[0] == '1' || capEnv[0] == 'T' || capEnv[0] == 't');
      [win setSharingType:capture ? NSWindowSharingReadOnly : NSWindowSharingNone];
      int32_t wid = (int32_t)[win windowNumber];  // [S] 0x6e490-0x6e498
      // [S] 0x6e4a0-0x6e528：NSView initWithFrame:contentView.bounds +
      // setWantsLayer:YES + layer.contentsScale=CGDisplayPixelsWide/bounds.width
      // + setContentView:
      NSView *oldCv = [win contentView];  // 非拥有引用（getter），不 release
      NSView *view = [[NSView alloc] initWithFrame:[oldCv bounds]];
      [view setWantsLayer:YES];
      double scale = 1.0;
      if (df.size.width > 0) {
        scale = (double)CGDisplayPixelsWide(ids[i]) / df.size.width;
      }
      [view layer].contentsScale = scale;
      [win setContentView:view];
      GhostScreenWindow sw;
      sw.win = win;    // alloc 所有权转移进 vector（清旧时 release）
      sw.view = view;  // alloc 所有权（setContentView 已让 window +1）
      sw.x = df.origin.x; sw.y = df.origin.y;
      sw.w = df.size.width; sw.h = df.size.height;
      sw.displayIdx = (int32_t)i;
      sw.windowNumber = wid;
      g_ghostScreens.push_back(sw);
    }
    g_ghostGen += 1;  // [S] 0x6e754：displayGeneration 递增点（EnsureInit 单次调用→批次3 一次性 +1 等价）
    for (auto &kv : g_ghostGroups) {
      GhostGroup &g = kv.second;
      g.screenIdx = -1;
      if (g.groupLayer != nil) {
        GhostAttachGroupToScreen(g);
        GhostUpdateGroupLayout(g);
      }
    }
    // [S] 0x6e7b4-0x6e818：任一组 idleAlpha×occlusionAlpha>0.004 → 全窗
    // orderFrontRegardless
    bool anyVisible = false;
    for (const auto &kv : g_ghostGroups) {
      if (kv.second.idleAlpha * kv.second.occlusionAlpha > 0.0039062501) {
        anyVisible = true; break;
      }
    }
    if (anyVisible) {
      for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderFrontRegardless];
    }
  }
}
// [S] BuildGroupLayers 0x5df24：幂等（groupLayer 已建即返回）；箭头
// CAShapeLayer（贝塞尔 path 直读常量）+8 层光晕（__const 0xa50e8 表
// (lineWidth,opacity) 对——批次4 曾记「涟漪时长表」，本批勘误：消费点即
// 此处光晕描边参数，涟漪时长是 0.4s 常量）+badge 容器/CATextLayer（初始隐藏）。
static void GhostBuildGroupLayers(const std::string &key, GhostGroup &g) {
  if (g.groupLayer != nil) return;
  @autoreleasepool {
    double fill[3];
    GhostFillRgbForKey(g.multi, key, fill);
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
    [g.groupLayer release];
    g.groupLayer = [root retain];
    [g.groupLayer setOpacity:0];
    // 光标主层 +0x28：bounds(0,0,128,128)/anchor(0.357421875,0.75)/
    // position=Zero/stroke=white/fill=fill 色/lineWidth=5/round cap+join
    // （0x5e22c-0x5e370）
    CAShapeLayer *cur = [CAShapeLayer layer];
    [g.cursorLayer release];
    g.cursorLayer = [cur retain];
    [g.cursorLayer setPath:path];
    [g.cursorLayer setBounds:CGRectMake(0, 0, 128, 128)];
    [g.cursorLayer setAnchorPoint:CGPointMake(0.421875, 0.75)];  // 27/64×128=54
    [g.cursorLayer setPosition:CGPointZero];
    [g.cursorLayer setStrokeColor:[[NSColor whiteColor] CGColor]];
    [g.cursorLayer setFillColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                 blue:fill[2] alpha:1.0].CGColor];
    [g.cursorLayer setLineWidth:5];
    [g.cursorLayer setLineCap:kCALineCapRound];
    [g.cursorLayer setLineJoin:kCALineJoinRound];
    [g.groupLayer addSublayer:g.cursorLayer];
    // 8 层光晕（0x5e388-0x5e4a0 循环 w25=8；x27=0xa50f0 表项步进 0x10）：
    // path 同主层、bounds/anchor 继承、position=(55,96)（0x5e3c8-0x5e3dc）、
    // stroke=fill 色 alpha 1、fill=clear、lineWidth/opacity=表对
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
    // badge 容器 +0x30（anchor/position=Zero；0x5e4ac-0x5e500）
    CALayer *badgeBox = [CALayer layer];
    [g.badgeLayer release];
    g.badgeLayer = [badgeBox retain];
    [g.badgeLayer setAnchorPoint:CGPointZero];
    [g.badgeLayer setPosition:CGPointZero];
    [g.groupLayer addSublayer:g.badgeLayer];
    // 中间容器 + badge 文本 CATextLayer +0x40（contentsScale=首屏 layer 值或 2；
    // alignment=center；双 hidden；0x5e508-0x5e604）
    CALayer *badgeWrap = [CALayer layer];
    CATextLayer *text = [CATextLayer layer];
    double textScale = 2.0;
    if (!g_ghostScreens.empty()) textScale = [g_ghostScreens[0].view layer].contentsScale;
    [text setContentsScale:textScale];
    [text setAlignmentMode:kCAAlignmentCenter];
    [badgeWrap addSublayer:text];
    [badgeWrap setHidden:YES];
    [g.badgeTextBox release];
    g.badgeTextBox = [badgeWrap retain];
    [g.badgeTextLayer release];
    g.badgeTextLayer = [text retain];
    [g.groupLayer addSublayer:g.badgeTextBox];
    [g.cursorLayer setHidden:YES];  // [S] 0x5e5f4：初始隐藏（首次 move 显）
  }
}
// [S] AttachGroupToScreen 0x6ded4：screens 空或 groupLayer 空即返；idx=
// ScreenIndexForPoint(pos)（负钳 0，bic）；idx==screenIdx 且 superlayer 非空
// → 已挂即返；否则 removeFromSuperlayer + screens[idx].view.layer
// addSublayer + screenIdx=idx。
static void GhostAttachGroupToScreen(GhostGroup &g) {
  if (g_ghostScreens.empty() || g.groupLayer == nil) return;
  int idx = GhostScreenIndexForPoint(g.motion.pos.x, g.motion.pos.y);
  if (idx < 0) idx = 0;
  if ((size_t)idx >= g_ghostScreens.size()) return;
  if (g.screenIdx == idx && [g.groupLayer superlayer] != nil) return;
  [g.groupLayer removeFromSuperlayer];
  [[g_ghostScreens[(size_t)idx].view layer] addSublayer:g.groupLayer];
  g.screenIdx = idx;
}
// [S] UpdateGroupLayout 0x5f608：CATransaction+setDisableActions:YES；
// layer.position=(pos.x-winFrame.x, primaryH-pos.y-winFrame.y)（frame 取
// screens[idx].win.frame，y 翻转）；cursorLayer.transform=Concat(Rotation(
// -(heading+3π/4)),Scale(21/64,21/64,1))；badge 层位置钳制窗内 4pt 边距；
// commit。
static void GhostUpdateGroupLayout(GhostGroup &g) {
  if (g.groupLayer == nil) return;
  if (g.screenIdx < 0 || (size_t)g.screenIdx >= g_ghostScreens.size()) return;
  const GhostScreenWindow &sw = g_ghostScreens[(size_t)g.screenIdx];
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    double primaryH = GhostPrimaryScreenHeight();
    NSRect wf = [sw.win frame];
    [g.groupLayer setPosition:CGPointMake(g.motion.pos.x - wf.origin.x,
                                          primaryH - g.motion.pos.y - wf.origin.y)];
    if (g.cursorLayer != nil) {
      CATransform3D rot = CATransform3DMakeRotation(
          -(g.motion.heading + 2.356194490192345), 0, 0, 1);  // 3π/4
      CATransform3D scl = CATransform3DMakeScale(0.328125, 0.328125, 1);  // 21/64
      [g.cursorLayer setTransform:CATransform3DConcat(rot, scl)];
    }
    // [S] 0x5f738-0x5f814：badge 层位置=groupLayer.position+位移补偿，使
    // [pos-w/2,pos+w/2] 保持在屏 frame [4,w-4]/[4,h-4] 内（4pt 边距；badge
    // 文本更新面本批未接（无 NAPI 可观测差），bounds=0 → 补偿恒 0）
    if (g.badgeLayer != nil && g.badgeTextLayer != nil && !g.badgeText.empty()) {
      CGPoint gp = [g.groupLayer position];
      CGFloat bw = [g.badgeTextLayer bounds].size.width;
      CGFloat bh = [g.badgeTextLayer bounds].size.height;
      double hw = bw * 0.5, hh = bh * 0.5;
      double sx = 0, sy = 0;
      if (gp.x - hw < 4) sx = 4 - (gp.x - hw);
      else if (gp.x + hw > sw.w - 4) sx = (sw.w - 4) - (gp.x + hw);
      if (gp.y - hh < 4) sy = 4 - (gp.y - hh);
      else if (gp.y + hh > sw.h - 4) sy = (sw.h - 4) - (gp.y + hh);
      [g.badgeLayer setPosition:CGPointMake(gp.x + sx, gp.y + sy)];
    }
    [CATransaction commit];
  }
}
// [S] ApplyGroupAlpha 0x6ede4：alpha=idleAlpha×occlusionAlpha（float 截断）；
// groupLayer+fxLayers setOpacity、cursorLayer setHidden:NO；
// alpha>0.004 且屏有效 → screens[idx].win orderFrontRegardless（官方
// windowOrderedIn 驱动点）。shown(+0x150) 官方在此写（alpha>阈值）——批次3
// 状态机已等价管理，状态面不动（渲染侧只读 alphas）。
static void GhostApplyGroupAlpha(const GhostGroup &g) {
  if (g.groupLayer == nil) return;
  double alpha = g.idleAlpha * g.occlusionAlpha;
  float fa = (float)alpha;
  @autoreleasepool {
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.groupLayer setOpacity:fa];
    for (CALayer *l : g.fxLayers) [l setOpacity:fa];
    if (g.cursorLayer != nil) [g.cursorLayer setHidden:NO];
    [CATransaction commit];
  }
  if (alpha > 0.0039062501 && g.screenIdx >= 0 &&
      (size_t)g.screenIdx < g_ghostScreens.size()) {
    [g_ghostScreens[(size_t)g.screenIdx].win orderFrontRegardless];
  }
}
// [S] GroupFxLayer 0x626b4：屏索引越界返 nil；fxLayers 槽池（不足补空）；
// 槽空则建 CALayer：frame=screens[idx].view.layer.bounds、opacity=
// idle×occl、addSublayer 到窗层、存槽。
static CALayer *GhostGroupFxLayer(GhostGroup &g, int idx) {
  if (idx < 0 || (size_t)idx >= g_ghostScreens.size()) return nil;
  if (g.fxLayers.size() <= (size_t)idx) g.fxLayers.resize((size_t)idx + 1, nil);
  if (g.fxLayers[(size_t)idx] != nil) return g.fxLayers[(size_t)idx];
  @autoreleasepool {
    CALayer *l = [CALayer layer];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [l setFrame:[g_ghostScreens[(size_t)idx].view layer].bounds];
    float fa = (float)(g.idleAlpha * g.occlusionAlpha);
    [l setOpacity:fa];
    [CATransaction commit];
    [[g_ghostScreens[(size_t)idx].view layer] addSublayer:l];
    g.fxLayers[(size_t)idx] = [l retain];
    return l;
  }
}
// [S] GhostClickRippleInternal 0x5f83c：ScreenIndexForPoint→GroupFxLayer→
// 涟漪层（bounds(-6,-6,12,12)/cornerRadius 6/borderWidth 2/borderColor=
// GroupStrokeColor(g,0.8)）→ fxLayer addSublayer → ripples 计数 +1 →
// CAAnimationGroup{transform.scale→3.5, opacity→0} 各 0.4s，
// addAnimation:forKey:@"ripple" → dispatch_after(main, 500ms) 移除层并
// ripples-1（探针环境 main queue 不被服务→恒累计，批次3 观测形态）。
static void GhostClickRippleInternal(const std::string &key, GhostGroup &g,
                                     double x, double y) {
  if (g_ghostScreens.empty()) return;
  int idx = GhostScreenIndexForPoint(x, y);
  if (idx < 0) idx = 0;
  @autoreleasepool {
    CALayer *fx = GhostGroupFxLayer(g, idx);
    if (fx == nil) return;
    CALayer *rip = [CALayer layer];
    [rip setBounds:CGRectMake(-6, -6, 12, 12)];
    double primaryH = GhostPrimaryScreenHeight();
    NSRect wf = [g_ghostScreens[(size_t)idx].win frame];
    [rip setPosition:CGPointMake(x - wf.origin.x, primaryH - y - wf.origin.y)];
    [rip setCornerRadius:6];
    NSColor *stroke = GhostGroupStrokeColor(g, key, 0.8);
    [rip setBorderColor:[stroke CGColor]];
    [rip setBorderWidth:2];
    [fx addSublayer:rip];
    g_ghostRipples += 1;
    CABasicAnimation *scaleA =
        [CABasicAnimation animationWithKeyPath:@"transform.scale"];
    scaleA.fromValue = @1.0;
    scaleA.toValue = @3.5;  // [S] 0xb6388 doubleobj
    scaleA.duration = 0.4;  // [S] 0x3fd999999999999a
    CABasicAnimation *fadeA = [CABasicAnimation animationWithKeyPath:@"opacity"];
    fadeA.fromValue = @1.0;
    fadeA.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
    fadeA.duration = 0.4;
    CAAnimationGroup *grp = [CAAnimationGroup animation];
    grp.animations = @[scaleA, fadeA];
    grp.duration = 0.4;
    grp.removedOnCompletion = YES;
    [rip addAnimation:grp forKey:@"ripple"];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{
      // [S] block 0x628ac：removeFromSuperlayer + ripples-1（下溢保护）
      [rip removeFromSuperlayer];
      if (g_ghostRipples > 0) g_ghostRipples -= 1;
    });
  }
}
// [S] PumpNSRunLoop 0x6dd04 逐指令：autoreleasepool + 循环 ≤64 次
// [NSApp nextEventMatchingMask:-1 untilDate:[NSDate distantPast]
// inMode:NSDefaultRunLoopMode dequeue:YES]（nil 即断）→ sendEvent: →
// CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.0, false)。这是窗口
// frame/level/order 提交 WindowServer 的驱动（[E] 本批实测：无此排空则
// NSWindow 内存 frame=1512×982/level=1000 但 CGWindowList 报 0×0/layer0）。
static void GhostPumpNSRunLoop() {
  @autoreleasepool {
    for (int i = 0; i < 64; i++) {
      NSEvent *ev = [NSApp nextEventMatchingMask:ULONG_MAX
                                       untilDate:[NSDate distantPast]
                                          inMode:NSDefaultRunLoopMode
                                         dequeue:YES];
      if (ev == nil) break;
      [NSApp sendEvent:ev];
    }
    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.0, false);
  }
}
// [S] EnsureAppKitPump 0x5cefc：uv_prepare 挂 default loop（NSApp 排空），
// 常驻不随泵停（官方 HideGroup 只停 uv_timer×2，prepare 不断）；uv_unref 不阻退出。
static uv_prepare_t g_ghostPrepare;
static bool g_ghostPrepareInited = false;
static void GhostEnsureAppKitPump() {
  if (g_ghostPrepareInited) return;
  g_ghostPrepareInited = true;
  uv_prepare_init(uv_default_loop(), &g_ghostPrepare);
  uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPrepare));
  uv_prepare_start(&g_ghostPrepare, [](uv_prepare_t *) { GhostPumpNSRunLoop(); });
}
// [S] HideGroup 0x62cac 渲染面：removeAnimationForKey:@"idleFade"(0xb5bf8) +
// ApplyGroupAlpha + cursorLayer setHidden:YES；arg=true 且全组 alpha≤0.004
// → 全窗 orderOut（0x62da0-0x62db0）。停泵已由 5h GhostStopPumpTimer 承担
// （官方同函数 uv_timer_stop ×2）。
static void GhostRenderHideGroup(GhostGroup &g, bool alsoOrderOut) {
  if (g.groupLayer == nil) return;
  @autoreleasepool {
    [g.groupLayer removeAnimationForKey:@"idleFade"];
    GhostApplyGroupAlpha(g);
    if (g.cursorLayer != nil) [g.cursorLayer setHidden:YES];
    if (alsoOrderOut) {
      bool anyVisible = false;
      for (const auto &kv : g_ghostGroups) {
        if (kv.second.idleAlpha * kv.second.occlusionAlpha > 0.0039062501) {
          anyVisible = true; break;
        }
      }
      if (!anyVisible) {
        for (const GhostScreenWindow &sw : g_ghostScreens) [sw.win orderOut:nil];  // [S] 0x62da8 w2=0
      }
    }
  }
}
'''

# ---- A1: AxGhostCursorWindowId 定义改晚绑定声明（真值实现移入渲染栈段）----
A1_OLD = '''// [S+二进制] ghost_cursor_window_id（0x605c4）：官方读全局会话表首元素 +0x4c 的
// NSWindow windowNumber。[I] 重建 5g ghost 引擎为纯逻辑态（无真实 NSWindow），
// 恒 0 等价「无 ghost 光标窗在屏」（官方 0x77bbc cbz w22 分支同形）。
[[maybe_unused]] static uint32_t AxGhostCursorWindowId() { return 0; }'''
A1_NEW = '''// [S+二进制] ghost_cursor_window_id（0x605c4）：官方读全局会话表（0xbc2a0
// screens vector）首元素 +0x4c 的 NSWindow windowNumber；空表恒 0（cbz 分支）。
// [批次 ghost-render] 定义移至 5g 渲染栈段（读 g_ghostScreens 真值）；
// 本处保留声明供 5i 窗口分类（ghost 光标特例）与 PiP 域 stub 调用。
static uint32_t AxGhostCursorWindowId();'''

# ---- A2: PipGhostCursorWindowIdStub 接真值 ----
A2_OLD = '''static uint64_t PipGhostCursorWindowIdStub() {
  // [I] 官方 ghost_cursor_window_id() 全局（0x77ba0 调用点）；ghost 域在本仓无跨域访问器，
  // 取 0——ghost 光标排除并入下方自属 overlay 判定
  return 0;
}'''
A2_NEW = '''static uint64_t PipGhostCursorWindowIdStub() {
  // [S] 官方 0x77ba0 调用点直调全局 ghost_cursor_window_id()；[批次 ghost-render]
  // 接线 AxGhostCursorWindowId()（screens 首窗 windowNumber 真值；无窗=0）
  return (uint64_t)AxGhostCursorWindowId();
}'''

# ---- A3: GhostGroup 渲染指针字段 ----
A3_OLD = '''struct GhostGroup {
  bool multi = false, shown = false;
  double idleAlpha = 0, occlusionAlpha = 0, feedbackAlpha = 0;
  int occlusionUncertainMisses = 0;
  bool pendingRipple = false, placed = false;  // animating 改由 motion 派生（官方组态=moving||settling）
  int screenIdx = -1;
  std::string badgeText = "", fillHex = "#1F8CFF";
  GmCursorMotion motion;  // [S] 官方 GhostGroup+0x50 起内嵌 CursorMotion（x/y/animating 源）
};'''
A3_NEW = '''struct GhostGroup {
  bool multi = false, shown = false;
  double idleAlpha = 0, occlusionAlpha = 0, feedbackAlpha = 0;
  int occlusionUncertainMisses = 0;
  bool pendingRipple = false, placed = false;  // animating 改由 motion 派生（官方组态=moving||settling）
  int screenIdx = -1;
  std::string badgeText = "", fillHex = "#1F8CFF";
  GmCursorMotion motion;  // [S] 官方 GhostGroup+0x50 起内嵌 CursorMotion（x/y/animating 源）
  // [批次 ghost-render] 渲染指针（官方 +0x20/+0x28/+0x38/+0x40/+0x128 槽位语义；
  // C++ 侧手动 retain/release，进程级持有）
  CALayer *groupLayer = nil;       // +0x20 根层（挂 screens[idx].view.layer）
  CAShapeLayer *cursorLayer = nil;  // +0x28 光标箭头+光晕
  CALayer *badgeLayer = nil;       // +0x38 badge 容器（锚定层）
  CALayer *badgeTextBox = nil;     // 官方 +0x38 存的中间容器（含文本层）
  CATextLayer *badgeTextLayer = nil;  // +0x40 badge 文本
  std::vector<CALayer *> fxLayers;  // +0x128 per-screen 特效层池（涟漪宿主）
  // [E] 本批双 addon 对照实测：官方 groups 输出序=创建序（vector 插入序），
  // 自建 std::map 为字典序（sessA/sH2/sW 组合暴露批次3 未触发的偏差）——
  // seq 修正输出序，不改动存储结构。
  uint64_t createSeq = 0;
};'''

# ---- A4: 泵 tick 加 Attach/Update（官方 0x6de8c-0x6de98 在 animating 组内）----
A4_OLD = '''static void GhostPumpTick(uv_timer_t *) {
  for (auto &kv : g_ghostGroups) {
    GmCursorMotion &m = kv.second.motion;
    if (m.moving || m.settling) m.Tick(0.016, kGmMotionParams);
  }
}'''
A4_NEW = '''static void GhostPumpTick(uv_timer_t *) {
  GhostPumpNSRunLoop();  // [S] PumpNSRunLoopTimer 0x6de48 首拍排空 NSApp 事件
  for (auto &kv : g_ghostGroups) {
    GmCursorMotion &m = kv.second.motion;
    // [S] PumpNSRunLoopTimer 0x6dea8-0x6de9c：moving||settling 组 Tick 后
    // AttachGroupToScreen+UpdateGroupLayout（非 animating 组整体跳过）
    if (m.moving || m.settling) {
      m.Tick(0.016, kGmMotionParams);
      GhostAttachGroupToScreen(kv.second);
      GhostUpdateGroupLayout(kv.second);
    }
  }
}'''

# ---- A5: EnsureInit 接窗口创建 ----
A5_OLD = '''  if (g_ghostReady) return;
  g_ghostReady = true;
  GhostCollectFrames();
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;  // [E] init 后默认组 occl=1 余零
  g.occlusionUncertainMisses = 0;
  g.pendingRipple = false; g.placed = false;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g.motion = GmCursorMotion();  // 位置/滑翔态归零（hasPos=false→x/y null）
  g_ghostGen += 1;  // [E] 1→2 一次性（后续 move/ripple/moveTarget/ctl 均不再加）'''
A5_NEW = '''  if (g_ghostReady) return;
  g_ghostReady = true;
  // [S] 官方 EnsureGhostInit 0x5ebd0：NSApp 准备+RebuildScreenWindows（真建窗，
  // 默认不 orderFront——idle=0 不上屏）→建 default 组→BuildGroupLayers→
  // 屏参变化 observer→EnsureAppKitPump。[批次 ghost-render] gen 递增迁移至
  // RebuildScreenWindows 尾部（0x6e754 官方位；EnsureInit 单次调用→1→2 一次性
  // 等价，批次3 探针 [E] 不变）
  GhostRebuildScreenWindows();
  GhostGroup &g = GhostGroupsGet("default");
  g.multi = false; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;  // [E] init 后默认组 occl=1 余零
  g.occlusionUncertainMisses = 0;
  g.pendingRipple = false; g.placed = false;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g.motion = GmCursorMotion();  // 位置/滑翔态归零（hasPos=false→x/y null）
  GhostBuildGroupLayers("default", g);  // [S] 0x5ed7c：建组即建层（初始隐藏）
  // [S] 0x5ed94-0x5ee18：NSApplicationDidChangeScreenParametersNotification →
  // 主队列 block 调 RebuildScreenWindows（探针环境不触发，形态对齐）
  static id s_ghostScreenObserver = nil;
  if (s_ghostScreenObserver == nil) {
    s_ghostScreenObserver = [[NSNotificationCenter defaultCenter]
        addObserverForName:NSApplicationDidChangeScreenParametersNotification
                    object:nil queue:[NSOperationQueue mainQueue]
               usingBlock:^(NSNotification *) {
      GhostRebuildScreenWindows();
    }];
  }
  GhostEnsureAppKitPump();  // [S] 0x5ee18：EnsureGhostInit 尾部挂 AppKit 泵'''

# ---- A6: PlaceDefaultShown 接渲染（建层+ApplyGroupAlpha→orderFront）----
A6_OLD = '''  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = true;
  g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
  g.pendingRipple = false; g.placed = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  GhostMotionBeginGlide(env, g, tx, ty);
}'''
A6_NEW = '''  GhostGroup &g = GhostGroupsGet("default");
  g.multi = false; g.shown = true;
  g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
  g.pendingRipple = false; g.placed = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  // [S] 官方管线建组即建层（EnsureInit）；防御性补建（move 可能在极端时序先行）
  GhostBuildGroupLayers("default", g);
  // [S] RenewActivityLease 0x5ef1c：ApplyGroupAlpha（alpha=1×1>0.004 →
  // orderFrontRegardless——官方 windowOrderedIn 的真实驱动点）
  GhostApplyGroupAlpha(g);
  GhostMotionBeginGlide(env, g, tx, ty);
}'''

# ---- A7: ghostHide 渲染面 ----
A7_OLD = '''  for (auto &kv : g_ghostGroups) {
    kv.second.shown = false;
    kv.second.idleAlpha = 0; kv.second.occlusionAlpha = 0; kv.second.feedbackAlpha = 0;
  }
  g_ghostOrdered = false;
  GhostStopPumpTimer();  // [S] HideGroup 内 uv_timer_stop（0x62d80）：动画冻结'''
A7_NEW = '''  for (auto &kv : g_ghostGroups) {
    kv.second.shown = false;
    kv.second.idleAlpha = 0; kv.second.occlusionAlpha = 0; kv.second.feedbackAlpha = 0;
    GhostRenderHideGroup(kv.second, true);  // [S] HideGroup 0x62cac 渲染面（无可见组→全窗 orderOut）
  }
  g_ghostOrdered = false;
  GhostStopPumpTimer();  // [S] HideGroup 内 uv_timer_stop（0x62d80）：动画冻结'''

# ---- A8: moveTarget 成功路径补建层（shown=false 不上屏）----
A8_OLD = '''  GhostMotionBeginGlide(info.Env(), g, tx, ty);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_ghostBeginAction(const Napi::CallbackInfo &info) {'''
A8_NEW = '''  GhostBuildGroupLayers("default", g);  // [S] 建组即建层；alpha=1×0=0 不上屏（ordered 保持 false）
  GhostMotionBeginGlide(info.Env(), g, tx, ty);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_ghostBeginAction(const Napi::CallbackInfo &info) {'''

# ---- A9: 会话组建层（beginAction/beginActionWithTitle/endAction 建组点）----
A9_OLD = '''    GhostGroup &g = g_ghostGroups[session];
    g.multi = true; g.shown = true;
    g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
    g.pendingRipple = false; g.placed = false;
    g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(session);
  }
  return Napi::Boolean::New(info.Env(), true);
}'''
A9_NEW = '''    GhostGroup &g = GhostGroupsGet(session);
    g.multi = true; g.shown = true;
    g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
    g.pendingRipple = false; g.placed = false;
    g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(session);
    GhostBuildGroupLayers(session, g);  // [S] 建组即建层（ApplyGroupAlpha 显示路径）
    GhostApplyGroupAlpha(g);  // [S] RenewActivityLease：会话组 alpha=1 → orderFront
  }
  return Napi::Boolean::New(info.Env(), true);
}'''

A10_OLD = '''  GhostGroup &g = g_ghostGroups[session];
  g.multi = true; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = false;
  g.screenIdx = -1; g.badgeText = title; g.fillHex = SessionFillForId(session);
  return Napi::Boolean::New(info.Env(), true);
}'''
A10_NEW = '''  GhostGroup &g = GhostGroupsGet(session);
  g.multi = true; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = false;
  g.screenIdx = -1; g.badgeText = title; g.fillHex = SessionFillForId(session);
  GhostBuildGroupLayers(session, g);  // [S] 建组即建层（bat 不触发 EnsureInit，官方同形）
  return Napi::Boolean::New(info.Env(), true);
}'''

A11_OLD = '''      GhostEnsureInit();
      GhostGroup &g = g_ghostGroups[s];
      g.multi = true; g.shown = false;
      g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
      g.pendingRipple = false; g.placed = false;
      g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(s);'''
A11_NEW = '''      GhostEnsureInit();
      GhostGroup &g = GhostGroupsGet(s);
      g.multi = true; g.shown = false;
      g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
      g.pendingRipple = false; g.placed = false;
      g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(s);
      GhostBuildGroupLayers(s, g);  // [S] 建组即建层（墓碑组，hidden 形态）'''

# ---- A12: ripple 接 GhostClickRippleInternal ----
A12_OLD = '''  GhostEnsureInit();
  GhostPlaceDefaultShown(info.Env(), tx, ty);
  g_ghostOrdered = true;
  g_ghostRipples += 1;
  return Napi::Boolean::New(info.Env(), true);
}'''
A12_NEW = '''  GhostEnsureInit();
  GhostPlaceDefaultShown(info.Env(), tx, ty);
  g_ghostOrdered = true;
  GhostClickRippleInternal("default", g_ghostGroups["default"], tx, ty);  // [S] 0x5f83c 渲染涟漪+计数
  return Napi::Boolean::New(info.Env(), true);
}'''

# ---- A13: turnEnd 渲染面（组 HideGroup）----
A13_OLD = '''  auto it = g_ghostGroups.find(info[0].As<Napi::String>().Utf8Value());
  if (it != g_ghostGroups.end()) {  // [E] 该组 hidden（shown/alphas→0；placed/animating 保留）
    it->second.shown = false;
    it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_ghostRenderPng(const Napi::CallbackInfo &info) {'''
A13_NEW = '''  auto it = g_ghostGroups.find(info[0].As<Napi::String>().Utf8Value());
  if (it != g_ghostGroups.end()) {  // [E] 该组 hidden（shown/alphas→0；placed/animating 保留）
    it->second.shown = false;
    it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;
    GhostRenderHideGroup(it->second, false);  // [S] HideGroup(false)：不 orderOut 全窗
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_ghostRenderPng(const Napi::CallbackInfo &info) {'''

# ---- A14: 渲染栈大块插入（5h 泵段注释前）----
A14_OLD = '''// —— 5h 泵与反馈管线 ——
// [S] 官方线程模型（非 std::thread/dispatch_source）：EnsureAppKitPump（0x5cefc）'''
A14_NEW = RENDER_STACK + '''// —— 5h 泵与反馈管线 ——
// [S] 官方线程模型（非 std::thread/dispatch_source）：EnsureAppKitPump（0x5cefc）'''

# ---- A15: 5h 段注释勘误（渲染层不再省略）----
A15_OLD = '''// PumpNSRunLoopTimer（0x6de38）= PumpNSRunLoop + 每组（moving||settling）
// CursorMotion::Tick(dt=0.016 常量) + AttachGroupToScreen/UpdateGroupLayout
// （NSWindow 渲染层——自建不建窗口，省略；ghostState 不可观测差）。
// Tick 与 NAPI 调用同在 JS 线程（uv loop 串行），无锁。'''
A15_NEW = '''// PumpNSRunLoopTimer（0x6de38）= PumpNSRunLoop + 每组（moving||settling）
// CursorMotion::Tick(dt=0.016 常量) + AttachGroupToScreen/UpdateGroupLayout
// （[批次 ghost-render] 渲染栈已落地，见上方 5g 渲染段；uv_prepare 的 NSApp
// 排空未复刻——批次4 限制清单第 2 条延续）。
// Tick 与 NAPI 调用同在 JS 线程（uv loop 串行），无锁。'''

# ---- A16: 头注释 5 段系补登 ----
A16_OLD = '''// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / 5g ghost 状态机 / 5h ghost_motion 动画引擎 / 5i 窗口分类与对话框面）。'''
A16_NEW = '''// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / 5g ghost 状态机+渲染栈（批次 ghost-render） / 5h ghost_motion 动画引擎 / 5i 窗口分类与对话框面）。'''

# ---- A17: QuartzCore import（CALayer/CAShapeLayer/CATextLayer/CATransaction 面）----
A17_OLD = '''#import <AppKit/AppKit.h>  // PiP 段 ObjC 类（NSPanel/NSImageView/NSBezierPath）'''
A17_NEW = '''#import <AppKit/AppKit.h>  // PiP 段 ObjC 类（NSPanel/NSImageView/NSBezierPath）
#import <QuartzCore/QuartzCore.h>  // [批次 ghost-render] 5g 渲染栈（CAShapeLayer/
// CATextLayer/CATransaction/CABasicAnimation/CAAnimationGroup；binding.gyp 补链）'''

A18_OLD = '  GhostEnsureInit();\n  GhostGroup &g = g_ghostGroups["default"];\n  g.multi = false;'
A18_NEW = '  GhostEnsureInit();\n  GhostGroup &g = GhostGroupsGet("default");  // 幂等命中（EnsureInit 已建，seq 不变）\n  g.multi = false;'
A19_OLD = '  Napi::Object groups = Napi::Object::New(env);\n  for (const auto &kv : g_ghostGroups) groups.Set(kv.first, GhostGroupObj(env, kv.first, kv.second));\n  r.Set("groups", groups);'
A19_NEW = '  Napi::Object groups = Napi::Object::New(env);\n  // [E] 本批对照实测：官方 groups 键序=创建序（vector 插入序），map 字典序\n  // 在 sessA/sH2 等组合下暴露偏差——按 createSeq 排序输出\n  std::vector<const std::pair<const std::string, GhostGroup> *> ordered;\n  for (const auto &kv : g_ghostGroups) ordered.push_back(&kv);\n  std::sort(ordered.begin(), ordered.end(),\n            [](const std::pair<const std::string, GhostGroup> *a,\n               const std::pair<const std::string, GhostGroup> *b) {\n              return a->second.createSeq < b->second.createSeq;\n            });\n  for (const auto *kv : ordered) groups.Set(kv->first, GhostGroupObj(env, kv->first, kv->second));\n  r.Set("groups", groups);'

A20_OLD = '  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||\n      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))\n    return Napi::Boolean::New(info.Env(), false);\n  GhostEnsureInit();\n  return Napi::Boolean::New(info.Env(), true);\n}'
A20_NEW = '  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||\n      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))\n    return Napi::Boolean::New(info.Env(), false);\n  GhostEnsureInit();\n  // [E] 本批双 addon 探针（ripple-src2.cjs）：官方 focusRect 成功→ripples +1\n  // （全局 0xbc294 唯一递增点=GhostClickRippleInternal 0x5fb3c → 内部调用）。\n  // 批次3「组在场纯 no-op」结论限于组状态字段——ripples 面勘误。涟漪坐标\n  // 取焦点框中心 [I]（视觉域，探针不可观测）。\n  {\n    double fx = info[0].As<Napi::Number>().DoubleValue();\n    double fy = info[1].As<Napi::Number>().DoubleValue();\n    double fw2 = info[2].As<Napi::Number>().DoubleValue();\n    double fh2 = info[3].As<Napi::Number>().DoubleValue();\n    GhostClickRippleInternal("default", GhostGroupsGet("default"),\n                             fx + fw2 * 0.5, fy + fh2 * 0.5);\n  }\n  return Napi::Boolean::New(info.Env(), true);\n}'

ANCHORS = [
    ("A17 QuartzCore import", A17_OLD, A17_NEW, 1),
    ("A18 moveTarget 建组统一", A18_OLD, A18_NEW, 1),
    ("A19 groups 创建序输出", A19_OLD, A19_NEW, 1),
    ("A20 focusRect 涟漪", A20_OLD, A20_NEW, 1),
    ("A1 AxGhostCursorWindowId 声明化", A1_OLD, A1_NEW, 1),
    ("A2 PipGhostCursorWindowIdStub 接真值", A2_OLD, A2_NEW, 1),
    ("A3 GhostGroup 渲染字段", A3_OLD, A3_NEW, 1),
    ("A4 泵 tick Attach/Update", A4_OLD, A4_NEW, 1),
    ("A14 渲染栈大块插入", A14_OLD, A14_NEW, 1),
    ("A5 EnsureInit 建窗", A5_OLD, A5_NEW, 1),
    ("A6 PlaceDefaultShown 渲染", A6_OLD, A6_NEW, 1),
    ("A7 ghostHide 渲染面", A7_OLD, A7_NEW, 1),
    ("A8 moveTarget 建层", A8_OLD, A8_NEW, 1),
    ("A9 beginAction 建层", A9_OLD, A9_NEW, 1),
    ("A10 bat 建层", A10_OLD, A10_NEW, 1),
    ("A11 endAction 建层", A11_OLD, A11_NEW, 1),
    ("A12 ripple 渲染", A12_OLD, A12_NEW, 1),
    ("A13 turnEnd 渲染", A13_OLD, A13_NEW, 1),
    ("A15 泵注释勘误", A15_OLD, A15_NEW, 1),
    ("A16 头注释登记", A16_OLD, A16_NEW, 1),
]

# binding.gyp：QuartzCore（CALayer/CATransaction/CAShapeLayer/CATextLayer/
# CABasicAnimation/CAAnimationGroup 链接面；AppKit umbrella 不传递链接）
GYP_OLD = '''              "OTHER_LDFLAGS": [
                "-framework",
                "AppKit",
                "-framework",
                "ApplicationServices",
                "-framework",
                "CoreGraphics"
              ]'''
GYP_NEW = '''              "OTHER_LDFLAGS": [
                "-framework",
                "AppKit",
                "-framework",
                "ApplicationServices",
                "-framework",
                "CoreGraphics",
                "-framework",
                "QuartzCore"
              ]'''


def apply(path: str, pairs) -> None:
    src = open(path, encoding="utf-8").read()
    for name, old, new, expect in pairs:
        n = src.count(old)
        if n != expect:
            print(f"ANCHOR FAIL: {name} (count={n}, expect={expect})", file=sys.stderr)
            sys.exit(2)
        src = src.replace(old, new, expect)
    open(path, "w", encoding="utf-8").write(src)
    print(f"{path}: {len(pairs)} anchors applied")


def main() -> None:
    if len(sys.argv) < 2:
        print("usage: ghost_render.py <generate-mac-rebuilt.py> [binding.gyp]", file=sys.stderr)
        sys.exit(2)
    apply(sys.argv[1], ANCHORS)
    if len(sys.argv) >= 3:
        apply(sys.argv[2], [("G1 QuartzCore 框架", GYP_OLD, GYP_NEW, 1)])


if __name__ == "__main__":
    main()
