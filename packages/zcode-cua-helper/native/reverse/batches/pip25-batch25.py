#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pip25 PiP 生命周期与面板对齐批（批次 25，2026-11-24）——pip25-batch25.py

域键 pip25。范围：PiP 控制器 启动/准入门/建面板/采集链/几何/分组显隐/停止 + pip_* C-ABI 薄壳 +
VerifiedPipStartWorker + 其 NAPI 包装。交互监控域函数（handleInteractionEventType:/start/stop/
publish/commit/failInteractionMonitor*/…GeometryUpdate*/测试面板夹具/徽章/关闭按钮视图）不在本批；
仅因 presentFrame: 形参与建板入口变更，对 startInteractionTestPanelWidth:height: 做两行编译强制适配。

四项行为缺陷与根因（证据级与逐函数登记见 pip25-batch25.md）：
  ① enabled 门：官方 0xbc671 在 __DATA,__bss（零填充）且全二进制唯一写点=___pip_set_enabled_block_invoke
     → 默认 0；旧稿 g_pipEnabled=true。
  ② 面板：官方 createPanelForVerifiedMode:（0x74984）=隐藏建板（NonactivatingPanel/level 3/
     collectionBehavior 0x101/锚 x=vf.x+vf.w-w-20、y=vf.y+vf.h-h-vf.h/3）+ AppKit 泵租约；
     旧稿自建 buildPanelOnUI:height:（右上 16pt 边距、立即 orderFront、调用内短泵）。
  ③ 采集链崩溃：官方 init（0x731a8）急建三串行队列（+0xd8 pip-frames）；旧稿 legacy 路径走
     initWithWindowId:…（不建队列）→ CVDisplayLink 回调 dispatch_async(NULL 队列) SIGSEGV。
  ④ 泵宿主死锁：旧稿在 pipStart 调用内做 PipPumpMainTick 嵌套排空；官方不在调用内泵——靠
     ghost_ensure_nsapp + createPanel 取/stop 释放的 uv_prepare AppKit 泵租约排空主队列。

op 形态：
  exact  (name, old, new, want)         精确替换，old 须命中 want 次
  span   (name, start, end, new, sha1)  区段替换：start 唯一；end 取 start 之后首个；旧区段 sha1 须相符
        （基线被并行域改动时 sha1 不符即拒绝，需按证据重对位）

用法：
  python3 pip25-batch25.py <generate-mac-rebuilt.py>                  # 应用
  python3 pip25-batch25.py <generate-mac-rebuilt.py> --check          # 只验锚
  python3 pip25-batch25.py <generate-mac-rebuilt.py> --print-hashes   # 打印各 span 区段 sha1（维护用）
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符/sha1 不符退出 2。
"""
import hashlib
import re
import sys

SENTINEL_MARKER = "# [PIP25-BATCH25-APPLIED]"

OPS = []


def _exact(name, old, new, want=1):
    OPS.append(("exact", name, old, None, new, want, None))


def _span(name, start, end, new, sha1=None):
    OPS.append(("span", name, start, end, new, 1, sha1))


# ---------------------------------------------------------------- 新代码片段（生成器 IMPL 明文）
_FRAGS_RAW = r'''
@@FRAG assert_macro
// ===== [pip25-batch25] 主线程断言（官方 NSAssert 展开形，全部断言站点同构）：NSAssertionHandler
// currentHandler → handleFailureInFunction:[NSString stringWithUTF8String:<函数签名串>]
// file:@"pip_window.mm" lineNumber:<官方行号> description:<文案>，之后坠入常规流（官方断言后
// 不 return）。默认 handler 断言失败抛 NSInternalInconsistencyException——官方同；本仓全部 UI
// 入口经 PipRunOnMainSync / dispatch_async(main) 落主线程，断言分支构造上不可达。
// 断言三元组（签名串/行号/文案）逐站点取自官方反汇编，总表见 batches/pip25-batch25.md §三。
#define PIP_ASSERT_MAIN(fnUtf8, line, desc)                                          \
  do {                                                                               \
    if (![NSThread isMainThread]) {                                                   \
      [[NSAssertionHandler currentHandler]                                            \
          handleFailureInFunction:[NSString stringWithUTF8String:fnUtf8]             \
                                 file:@"pip_window.mm"                               \
                           lineNumber:(NSInteger)(line)                                \
                          description:(desc)];                                        \
    }                                                                                \
  } while (0)
@@FRAG load_touch_note
// ===== [pip25-batch25] 载入期 AppKit 触达退役（旧 PipTouchAppKitMainThread：dlopen 时
// [NSApplication sharedApplication]+setActivationPolicy:Prohibited）。[S] 官方 pip TU 静态初始化器
// __GLOBAL__sub_I_pip_window.mm@0x92954 仅登记 atexit 析构（mutex×2/栈 vector/published bounds
// 哈希/dismissal vector），pip 域全段零 sharedApplication 引用；AppKit 首触达点=
// ghost_ensure_nsapp（PipStartLegacy 0x9087c / verified OnOK 0x91670 / 测试面板 0x88798，均主线程）。
@@FRAG create_panel
// ===== [pip25-batch25] createPanelForVerifiedMode:（官方 0x74984-0x7503c 逐段；旧稿收敛到自建
// buildPanelOnUI:height: 的形态退役）=====
// [S] 泵租约：+0xb2a 位未持 → ghost_appkit_pump_acquire() + 置位（0x749b4-0x749c4）——uv_prepare
//     AppKit 泵随面板生命周期常驻，主队列块（^publish/^commit/呈现块）由此在 node 宿主被排空。
// [S] 尺寸下限：width<1 → 320(0x140)、height<1 → 200(0xc8)（0x749c8-0x74a30）。
// [S] 屏锚：screen=mainScreen?:screens.firstObject；vf=visibleFrame；
//     日志 "position: x=%.0f y=%.0f (visible-screen anchor)"（实参=px-20 / py-vf.h/3）；
//     frame.x=max(vf.x, vf.x+vf.w-w-20)、frame.y=max(vf.y, vf.y+vf.h-h-vf.h/3)
//     （0x74aac-0x74b04 fcsel 链）；无屏 → 原点 (0,0)（0x7502c）。
// [S] NSPanel initWithContentRect:styleMask:0x80(NonactivatingPanel) backing:2(Buffered) defer:NO
//     → setPanel: → setMovableByWindowBackground:NO → setIgnoresMouseEvents:YES（建板即穿透，
//     monitor commit 才收回）→ setLevel:3 → setCollectionBehavior:0x101(CanJoinAllSpaces|
//     FullScreenAuxiliary) → setHidesOnDeactivate:NO → setReleasedWhenClosed:NO → setDelegate:self
//     →（+0xb29 未登记）addObserver:screenParametersDidChange: → setOpaque:NO → setHasShadow:YES
//     → setContentAspectRatio:(w,h) → setBackgroundColor:clearColor。
// [S] 内容视图=裸 NSView（官方无自建内容视图类）：frame(0,0,w,h)→autoresizing 0x12→wantsLayer
//     → layer cornerRadius 10/cornerCurve kCACornerCurveContinuous/masksToBounds → setContentView:
//     → ZcPipImageView frame=bounds、autoresizing 0x12、imageScaling 1(ProportionallyDown)、
//     imageAlignment 0(Center)、addSubview: → 关闭键 22×22@(b.x+b.w-22-6, b.y+b.h-22-6)、
//     autoresizing 9(MinX|MinY margin)、addSubview: → 尾日志 "NSPanel created hidden mode=%s"
//     （verified/legacy）。面板创建后保持隐藏（orderFront 归 monitor publish，官方同）。
- (BOOL)createPanelForVerifiedMode:(BOOL)verifiedMode {
  if (_appKitPumpLease == 0) {                              // [S] 0x749b4-0x749c4
    ghost_appkit_pump_acquire();
    _appKitPumpLease = 1;
  }
  if ([self width] >= 1) {                                  // [S] 0x749c8-0x749e8
    [self setWidth:[self width]];
  } else {
    [self setWidth:320];
  }
  if ([self height] >= 1) {                                 // [S] 0x749ec-0x74a30
    [self setHeight:[self height]];
  } else {
    [self setHeight:200];
  }
  const int w = [self width], h = [self height];
  NSScreen *screen = [NSScreen mainScreen];                 // [S] 0x74a50-0x74a98
  if (screen == nil) screen = [[NSScreen screens] firstObject];
  NSRect frame = NSMakeRect(0.0, 0.0, (CGFloat)w, (CGFloat)h);
  if (screen != nil) {
    const NSRect vf = [screen visibleFrame];                // [S] 0x74aa0
    const CGFloat px = vf.origin.x + vf.size.width - (CGFloat)w;    // [S] 0x74aac-0x74ab4
    const CGFloat py = vf.origin.y + vf.size.height - (CGFloat)h;   // [S] 0x74ac0-0x74ac8
    const CGFloat anchorX = px - 20.0;                      // [S] 0x74ab8-0x74abc
    const CGFloat anchorY = py + vf.size.height / -3.0;     // [S] 0x74acc-0x74ad4
    PipLog("position: x=%.0f y=%.0f (visible-screen anchor)", anchorX, anchorY);  // [S] 0x74adc-0x74ae4
    frame = NSMakeRect(MAX(vf.origin.x, anchorX),           // [S] 0x74ae8-0x74b04 fcsel×4
                       MAX(vf.origin.y, anchorY), (CGFloat)w, (CGFloat)h);
  }
  NSPanel *panel = [[NSPanel alloc]                         // [S] 0x74b10-0x74b38
      initWithContentRect:frame
                styleMask:NSWindowStyleMaskNonactivatingPanel  // 0x80
                  backing:NSBackingStoreBuffered               // 2
                    defer:NO];
  [self setPanel:panel];                                    // [S] 0x74b40-0x74b48
  [[self panel] setMovableByWindowBackground:NO];           // [S] 0x74b68
  [[self panel] setIgnoresMouseEvents:YES];                 // [S] 0x74b8c
  [[self panel] setLevel:3];                                // [S] 0x74bb0
  [[self panel] setCollectionBehavior:NSWindowCollectionBehaviorCanJoinAllSpaces |
                                       NSWindowCollectionBehaviorFullScreenAuxiliary];  // 0x101
  [[self panel] setHidesOnDeactivate:NO];                   // [S] 0x74bfc
  [[self panel] setReleasedWhenClosed:NO];                  // [S] 0x74c20
  [[self panel] setDelegate:self];                          // [S] 0x74c44
  if (_observingScreenParameters == 0) {                    // [S] 0x74c50-0x74c9c
    [[NSNotificationCenter defaultCenter]
        addObserver:self
           selector:@selector(screenParametersDidChange:)
               name:NSApplicationDidChangeScreenParametersNotification
             object:nil];
    _observingScreenParameters = 1;
  }
  [[self panel] setOpaque:NO];                              // [S] 0x74cb8
  [[self panel] setHasShadow:YES];                          // [S] 0x74cdc
  [[self panel] setContentAspectRatio:NSMakeSize((CGFloat)w, (CGFloat)h)];  // [S] 0x74d1c
  [[self panel] setBackgroundColor:[NSColor clearColor]];   // [S] 0x74d30-0x74d58
  NSView *contentView = [[NSView alloc] initWithFrame:NSMakeRect(0.0, 0.0, (CGFloat)w, (CGFloat)h)];
  [contentView setAutoresizingMask:NSViewWidthSizable | NSViewHeightSizable];  // 0x12
  [contentView setWantsLayer:YES];                          // [S] 0x74dbc
  [[contentView layer] setCornerRadius:10.0];               // [S] 0x74dd4
  [[contentView layer] setCornerCurve:kCACornerCurveContinuous];  // [S] 0x74dfc
  [[contentView layer] setMasksToBounds:YES];               // [S] 0x74e24
  [[self panel] setContentView:contentView];                // [S] 0x74e4c
  DroraPipImageView *iv = [[DroraPipImageView alloc] initWithFrame:[contentView bounds]];  // [S] 0x74e5c-0x74e74
  [self setImageView:iv];
  [[self imageView] setAutoresizingMask:NSViewWidthSizable | NSViewHeightSizable];  // [S] 0x74ea8
  [[self imageView] setImageScaling:NSImageScaleProportionallyDown];  // [S] 0x74ecc（1）
  [[self imageView] setImageAlignment:NSImageAlignCenter];             // [S] 0x74ef0（0）
  [contentView addSubview:[self imageView]];                // [S] 0x74f18
  const NSRect b = [contentView bounds];                    // [S] 0x74f38
  DroraPipCloseButtonView *closeButton =
      [[DroraPipCloseButtonView alloc]
          initWithFrame:NSMakeRect(b.origin.x + b.size.width - 22.0 - 6.0,
                                   b.origin.y + b.size.height - 22.0 - 6.0, 22.0, 22.0)];  // [S] 0x74f3c-0x74f68
  [self setCloseButton:closeButton];
  [[self closeButton] setAutoresizingMask:NSViewMinXMargin | NSViewMinYMargin];  // [S] 0x74f98（9）
  [contentView addSubview:[self closeButton]];              // [S] 0x74fc4
  PipLog("NSPanel created hidden mode=%s", verifiedMode ? "verified" : "legacy");  // [S] 0x74fd0-0x74ff4
  return YES;                                               // [S] 0x75000
}
@@FRAG capture_chain
// [S] -[ZcPipController presentFrame:]（0x80c2c-0x80ddc；形参=NSImage）：主线程断言（行 5137）
// → image nil 早退 → imageView/panel 双非空门 → [imageView setImage:image] → 首帧
// （+0x2c _hasPresentedFrame 位交换旧值 0）→ [panel invalidateShadow] → startInteractionMonitor。
// 官方本函数不释放 image（调用方持有）、不 display/不泵、不写分布式通知、不调 frameSuccess。
- (void)presentFrame:(NSImage *)image {
  PIP_ASSERT_MAIN("-[DroraPipController presentFrame:]", 5137,
                  @"PiP frame presentation must run on the main thread");  // [S] 0x80d0c
  if (image == nil) return;                                 // [S] 0x80c5c cbz
  if ([self imageView] == nil || [self panel] == nil) return;  // [S] 0x80c64-0x80c98
  [[self imageView] setImage:image];                        // [S] 0x80cb4
  if (!_hasPresentedFrame) {                                // [S] 0x80cc0-0x80ccc
    _hasPresentedFrame = YES;
    [[self panel] invalidateShadow];                        // [S] 0x80ce4
    [self startInteractionMonitor];                         // [S] 0x80cf4
  }
}
// [S] -[ZcPipController shouldCaptureLegacyFrame]（0x734d0-0x735fc 逐条）：拖拽中 NO →
// +0xb50/+0xb51 位门（ldaprb）NO → now → 锁内取栈 front → last=x[+0x48]：last>=1 且
// now-last < (front==self ? 2e8 : 1e9) → NO → casal(+0x48: last→now) 结果即返回值。
- (BOOL)shouldCaptureLegacyFrame {
  if ([self isPanelDragActive]) return NO;                  // [S] 0x734e4-0x734ec
  if (_hideRequested.load(std::memory_order_acquire) != 0) return NO;  // [S] +0xb50
  if (_captureHidden.load(std::memory_order_acquire) != 0) return NO;  // [S] +0xb51
  const int64_t nowNs = PipSteadyNs();                      // [S] 0x73540
  DroraPipController *lead = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);              // [S] 0x73548-0x73594
    if (!g_pipPanels.empty()) lead = g_pipPanels.front();
  }
  int64_t last = _lastLegacyCaptureTimeNs.load();           // [S] 0x73578 ldr +0x48
  if (last >= 1) {
    const int64_t interval = (lead == self) ? 200000000LL : 1000000000LL;  // [S] 0x735a4-0x735b8
    if (nowNs - last < interval) return NO;                 // [S] 0x735bc-0x735c4
  }
  return _lastLegacyCaptureTimeNs.compare_exchange_strong(last, nowNs);  // [S] 0x735dc casal
}
// [S] -[ZcPipController scheduleWindowIdCaptureForGeneration:]（0x73600-0x73824 逐条）+ 三块：
//   块 0x73828（stalled）/0x73d04（budget exhausted）：锁内 PipStackContains → acceptsGeneration
//   → 逐字日志 → [ctl stop] → PipStackRemove。
//   块 0x73e6c（截帧 worker，跑 +0xd8 pip-frames 串行队列）：弱载 ctl → 世代门 →
//   （identityCapture）截帧前身份门 LivePidMatchesExpectedBundle+CopyLiveWindowSizeForIdentity
//   → live 延迟节流（0xbc67c ms）→ 截帧 → "legacy capture returned" → 空帧/像素门 →
//   noteDisplayLinkFrameFailure:immediate:NO；（identityCapture）截帧后身份复核 →
//   noteDisplayLinkIdentityFailure: → frameSuccess → enqueueImageForPresentation:generation:
//   → CGImageRelease → 尾段（+0x58/+0x50/+0x24 清、全局 active 清/completions++、"legacy
//   capture released"）。尾段不触碰 +0xb50/+0xb51（groupHidden/taskCompleted 仅
//   setGroupHidden:/freezeCapture/徽章 写）——旧稿 worker 每轮复位门字节=解冻隐藏面板，退役。
- (void)scheduleWindowIdCaptureForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;                // [S] 0x7361c-0x73620
  const int64_t nowNs = PipSteadyNs();                      // [S] 0x73624
  if (_legacyCaptureInFlight.exchange(1) != 0) {            // [S] 0x73628-0x73634 swpalb(1)→+0x50
    const int64_t started = _legacyCaptureStartedNs.load(std::memory_order_acquire);  // [S] 0x7363c
    if (started >= 1 && nowNs - started >= 2000000000LL) {  // [S] 0x73640-0x73654（2s 在飞停滞）
      if (_captureBackpressureShown.exchange(1) == 0) {     // [S] 0x73658-0x73664 swpalb(1)→+0x24
        [self requestHideForGeneration:gen];                // [S] 0x73670
        dispatch_async(dispatch_get_main_queue(), ^{        // [S] 块 0x73828
          bool inStack = false;
          { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(self); }
          if (inStack && [self acceptsGeneration:gen]) {
            PipLog("legacy capture stalled; stopping wid=%u", [self windowId]);  // [S] 0xace15
            [self stop];
            PipStackRemove(self);
          }
        });
      }
    }
    return;                                                 // [S] 0x7378c
  }
  uint8_t idle = 0;
  if (!g_pipLiveLegacyActive.compare_exchange_strong(idle, (uint8_t)1)) {  // [S] 0x736cc-0x736e0 casalb→0xbc678
    _legacyCaptureInFlight.store(0, std::memory_order_release);  // [S] 0x737a0-0x737a4
    [self requestHideForGeneration:gen];                    // [S] 0x737b0
    dispatch_async(dispatch_get_main_queue(), ^{            // [S] 块 0x73d04
      bool inStack = false;
      { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(self); }
      if (inStack && [self acceptsGeneration:gen]) {
        PipLog("legacy capture budget exhausted; stopping wid=%u", [self windowId]);  // [S] 0xace3d
        [self stop];
        PipStackRemove(self);
      }
    });
    return;
  }
  PipLog("legacy capture admitted wid=%u", [self windowId]);  // [S] 0x736ec-0x736fc
  g_pipLiveLegacyAttempts.fetch_add(1);                     // [S] 0x7370c ldaddal→0xbc6a0
  _legacyCaptureStartedNs.store(nowNs);                     // [S] 0x73710-0x73714
  _captureBackpressureShown.store(0);                       // [S] 0x73718-0x7371c
  __weak DroraPipController *weakSelf = self;               // [S] 0x73720-0x73728 objc_initWeak
  dispatch_async(_sampleQueue, ^{                           // [S] 0x73734 ldr [+0xd8]；0x73778
    @autoreleasepool {                                      // [S] 0x73e90
      DroraPipController *ctl = weakSelf;                   // [S] 0x73e9c objc_loadWeakRetained
      if (ctl == nil) {                                     // [S] 0x73ea4-0x73eac
        g_pipLiveLegacyActive.store(0);                     // stlrb 0xbc678
        g_pipLiveLegacyCompletions.fetch_add(1);            // ldaddal 0xbc6a8
        return;
      }
      auto releaseCapture = [&]() {                         // [S] 尾段 0x74130/0x740d8/0x741c0/0x74228
        ctl->_legacyCaptureStartedNs.store(0, std::memory_order_release);  // stlr +0x58
        ctl->_legacyCaptureInFlight.store(0, std::memory_order_release);   // stlrb +0x50
        ctl->_captureBackpressureShown.store(0, std::memory_order_release);  // stlrb +0x24
        g_pipLiveLegacyActive.store(0);                     // stlrb 0xbc678
        g_pipLiveLegacyCompletions.fetch_add(1);            // ldaddal 0xbc6a8
        PipLog("legacy capture released wid=%u", [ctl windowId]);  // [S] 0x74118
      };
      if (![ctl acceptsGeneration:gen]) {                   // [S] 0x73ea8-0x73eb4
        releaseCapture();
        return;
      }
      auto identityHolds = [&]() {                          // [S] 0x73ec4-0x73f38 / 0x73ff4-0x74068
        CGSize liveSize = NSZeroSize;                         // [S] 0x73ec8 _NSZeroSize 字面量初值
        return LivePidMatchesExpectedBundle(
                   [ctl expectedPid], std::string([[ctl expectedBundleId] UTF8String] ?: "")) &&
               CopyLiveWindowSizeForIdentity([ctl windowId], [ctl expectedPid], &liveSize, nullptr);
      };
      if ([ctl identityVerifiedWindowIdCaptureFlag] && !identityHolds()) {
        [ctl noteDisplayLinkIdentityFailureForGeneration:gen];  // [S] 0x740c8-0x740d0
        releaseCapture();
        return;
      }
      // [S] 0x74274-0x742a8：截帧函数=块内静态局部（cxa_guard 0xbc698 守卫），首次使用时
      //     dlsym(RTLD_DEFAULT, "CGWindowListCreateImage") 解析——官方 U 集无
      //     _CGWindowListCreateImage 直链（nm -u 实证），本仓旧稿为直链。
      static CGImageRef (*const createImage)(CGRect, CGWindowListOption, CGWindowID,
                                             CGWindowImageOption) =
          (CGImageRef (*)(CGRect, CGWindowListOption, CGWindowID, CGWindowImageOption))
              dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
      const int32_t liveDelay = g_pipLiveLegacyDelay.load();  // [S] 0x73f50 ldapr 0xbc67c
      if (liveDelay >= 1)                                   // [S] 0x73f64-0x73f80（delay ms 节流）
        std::this_thread::sleep_for(
            std::chrono::nanoseconds((int64_t)liveDelay * 1000000));
      CGImageRef img = createImage(CGRectNull, kCGWindowListOptionIncludingWindow,  // [S] 0x73f88-0x73fbc（0x8/0x1）
                                   (CGWindowID)[ctl windowId],
                                   kCGWindowImageNominalResolution);
      PipLog("legacy capture returned wid=%u image=%d", [ctl windowId],  // [S] 0x73fd8-0x73fe0
             img != nullptr ? 1 : 0);
      if (img == nullptr) {                                 // [S] 0x73fe4→0x741b0
        [ctl noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
        releaseCapture();
        return;
      }
      if ([ctl identityVerifiedWindowIdCaptureFlag] && !identityHolds()) {  // [S] 0x73fe8→0x7420c
        CGImageRelease(img);
        [ctl noteDisplayLinkIdentityFailureForGeneration:gen];
        releaseCapture();
        return;
      }
      if (!ImageHasVisiblePixels(img)) {                    // [S] 0x74074→0x741a8
        CGImageRelease(img);
        [ctl noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
        releaseCapture();
        return;
      }
      [ctl noteDisplayLinkFrameSuccess];                    // [S] 0x74084
      [ctl enqueueImageForPresentation:img generation:gen];  // [S] 0x74094（worker 直调；内部锁+主队列）
      CGImageRelease(img);                                  // [S] 0x7409c
      releaseCapture();
    }
  });
}
@@FRAG init
// ===== [pip25-batch25] init（官方 0x731a8-0x733fc 唯一指定构造器）：super init → 全 ivar 清零
// （+0x10..+0xb40 逐槽；CGPointZero/CGSizeZero/CGRectZero 字面量 0x73310-0x73340；+0x608 屏族
// bzero 0x400=0x73350）→ 急建三串行队列（0x73260/0x7328c/0x732ac dispatch_queue_create →
// +0xd8 "dev.zcode.cua-helper.pip-frames" / +0xe8 "…pip-input" / +0xf0 "…pip-input-ownership"）。
// 调用点=PipStartLegacy 0x908ac 与 verified OnOK 的 objc_alloc_init；身份由
// startLegacyWithWindowId:width:height:/startWithVerifiedWindow… 事后置位。旧稿自建
// initWithWindowId:actualWindowId:expectedBundleId:groupKey:（不建队列）退役——legacy 路径
// _sampleQueue 为 NULL 是 CVDisplayLink 回调 dispatch_async(NULL) SIGSEGV 的根因。=====
- (instancetype)init {
  self = [super init];                                      // [S] 0x731bc-0x731d4
  if (self) {
    // —— C++ 成员显式初始化（ObjC ivar 不允许 C++ 初始化器；std::atomic C++17 默认构造
    //    不置零，必须显式 store）——
    _generation = 0;                                        // [S] +0x10
    _acceptingFrames.store(0);                              // [S] +0x18
    _verifiedCaptureInFlight.store(0);                      // [S] +0x19
    _captureInFlightTicks.store(0);                         // [S] +0x1c
    _outstandingCaptures.store(0);                          // [S] +0x20
    _captureBackpressureShown.store(0);                     // [S] +0x24
    _consecutiveCaptureFailures.store(0);                   // [S] +0x28
    _consecutiveIdentityFailures.store(0);                  // [S] +0x30
    _identityFailureEpoch.store(0);                         // [S] +0x38
    _captureSequence.store(0);                              // [S] +0x40
    _lastLegacyCaptureTimeNs.store(0);                      // [S] +0x48
    _legacyCaptureInFlight.store(0);                        // [S] +0x50
    _legacyCaptureStartedNs.store(0);                       // [S] +0x58
    _lastFrameActivityNs.store(0);                          // [S] +0x60
    _lastCaptureAdmittedAtNs.store(0);                      // [S] +0x68
    _visibilityEpoch.store(0);                              // [S] +0x70
    _geometryProbeTicks.store(0);                           // [S] +0x78
    _interactionGeneration.store(0);                        // [S] +0xf8
    _interactionState.store(0);                             // [S] +0x100
    _interactionVisible.store(0);                           // [S] +0x104
    _interactionEverReady.store(0);                         // [S] +0x105
    _interactionVisibilityEpoch.store(0);                   // [S] +0x108
    _interactionPanelWindowId = 0;                          // [S] +0x110
    _interactionCancelled.store(0);                         // [S] +0x114
    _interactionTap = nullptr;                              // [S] +0x158
    _interactionRunLoop = nullptr;                          // [S] +0x160
    _panelDragActive.store(0);                              // [S] +0x168
    _interactionDrainStartedTimeNs = 0;                     // [S] +0xb18
    _interactionDrainLastEventTimeNs = 0;                   // [S] +0xb20
    _interactionDrainCheckPending = 0;                      // [S] +0xb28
    _interactionDispatchPending = 0;                        // [S] +0xb40
    _pendingInteractionEnqueuedAtNs = 0;                    // [S] +0xb48
    _interactionReadinessDeadlineEpoch.store(0);            // [S] +0xb58
    _acceptingFrames.store(0);
    _verifiedCaptureInFlight.store(0);
    _captureInFlightTicks.store(0);
    _outstandingCaptures.store(0);
    _captureBackpressureShown.store(0);
    _captureSequence.store(0);
    _lastCaptureAdmittedAtNs.store(0);
    _geometryProbeTicks.store(0);
    // [批次 pip-controller-runtime] 官方独有 ivar 显式置初值（C++ 成员无默认零值）
    _interactionOwnershipQueue = nullptr;                   // [S] +0xf0（下方 init 尾重建）
    _interactionPanelBounds = CGRectZero;                   // [S] +0x5e0
    _interactionPanelBoundsValid = 0;                       // [S] +0x600
    memset(_interactionVisibleScreenBounds.data(), 0, sizeof(_interactionVisibleScreenBounds));  // [S] 0x73350 bzero 0x400
    _interactionVisibleScreenCount = 0;                     // [S] +0xa08
    _interactionOwnershipProbePending = 0;                  // [S] +0xa10
    _interactionOwnershipRequestSerial = 0;                 // [S] +0xa18
    _interactionOwnershipRequestedGeneration = 0;            // [S] +0xa28
    _interactionOwnershipRequestedPoint = CGPointZero;      // [S] +0xa30/+0xa38
    _interactionOwnershipLastProbeTimeNs = 0;               // [S] +0xa40
    _interactionOwnershipSampleValid = 0;                   // [S] +0xa48
    _interactionOwnershipSamplePoint = CGPointZero;         // [S] +0xa50/+0xa58
    _interactionOwnershipSampleWindowId = 0;                 // [S] +0xa60
    _interactionOwnershipSampleUnderlyingWindowId = 0;      // [S] +0xa64
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;  // [S] +0xa68
    _interactionOwnershipSampleTimeNs = 0;                  // [S] +0xa70
    _publishedInteractionCount = 0;                         // [S] +0x578
    _interactionGeometryUpdating = 0;                       // [S] +0xac0
    _interactionSyntheticReservationValid = 0;              // [S] +0xa78
    _interactionSyntheticReservationToken = 0;              // [S] +0xa80
    _interactionGestureReservationToken = 0;                // [S] +0xa88
    _syntheticReservationFlags = 0;                         // [S] +0xa90
    _interactionSyntheticReservationPoint = CGPointZero;    // [S] +0xaa0
    _interactionSyntheticReservationUnderlyingWindowId = 0;  // [S] +0xab0
    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _pendingFrameImage = nullptr;                           // [S] +0xc0
    _pendingFrameEpoch = 0;                                 // [S] +0xc8
    _pendingPresentationIsHide = 0;                         // [S] +0xd0
    _framePresentationScheduled = false;                    // [S] +0xd1
    _pumplessPublishPending = 0;
    _pumplessPublishGen = 0;
    _sourceRectFlipAllowedAtNs.store(0);                    // [S] +0xb68
    _sourceRectUseGlobal.store(false);                      // [S] +0xb60
    _sourceRectBlindFlips.store(0);                         // [S] +0xb70
    _observingScreenParameters = 0;                         // [S] +0xb29
    _appKitPumpLease = 0;                                   // [S] +0xb2a
    // [S] 0x73260-0x732c8：急建三串行队列（旧值释放后存槽）
    _sampleQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-frames", nullptr);  // +0xd8
    _interactionQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-input", nullptr);  // +0xe8
    _interactionOwnershipQueue =
        dispatch_queue_create("dev.zcode.cua-helper.pip-input-ownership", nullptr);   // +0xf0
  }
  return self;
}
@@FRAG start_legacy
// ===== [pip25-batch25] startLegacyWithWindowId:width:height:（官方 0x813d8-0x81650 逐条）=====
// 主线程断言（行 5191/0x1447）→ 身份七字段置位（wid→windowId/presentationWindowId/actualWindowId；
// pid=0；bundle=nil（x2=0，非 @""）；verified=NO；identityCapture=NO）→ 尺寸收敛：dw=w>0?w:360、
// dh=h>0?h:240、fw=dw>0?dw:16、fh=dh>0?dh:10、scale=min(dw/fw, dh/fh)、
// width=max(rint(fw*scale),1)、height=max(rint(fh*scale),1)（0x81468-0x814ec；缺省=360×240）
// → createPanelForVerifiedMode:NO → CVDisplayLinkCreateWithActiveCGDisplays → setDisplayLink: →
// CVDisplayLinkSetOutputCallback(DisplayLinkCallback,self) → CVDisplayLinkSetCurrentCGDisplay
// (CGMainDisplayID())（返回值不判）→ +0x10 世代++ → +0x18 acceptingFrames=1 → setRunning:YES →
// CVDisplayLinkStart（任一失败 → [self stop] → NO）→ "CVDisplayLink started wid=%u"。
- (BOOL)startLegacyWithWindowId:(uint32_t)wid width:(int)w height:(int)h {
  PIP_ASSERT_MAIN("-[DroraPipController startLegacyWithWindowId:width:height:]", 5191,
                  @"PiP UI must start on the main thread");  // [S] 0x815c0-0x81628
  [self setWindowId:wid];                                   // [S] 0x81414-0x8141c
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:0];                                  // [S] 0x81438-0x81440
  [self setExpectedBundleId:nil];                           // [S] 0x81444-0x8144c（x2=0）
  [self setVerified:NO];
  [self setIdentityVerifiedWindowIdCapture:NO];
  const double dw = (w > 0) ? (double)(unsigned)w : 360.0;  // [S] 0x81468-0x81480
  const double dh = (h > 0) ? (double)(unsigned)h : 240.0;  // [S] 0x8147c-0x81490
  const double fw = (dw > 0.0) ? dw : 16.0;                 // [S] 0x81494-0x8149c
  const double fh = (dh > 0.0) ? dh : 10.0;                 // [S] 0x814a0-0x814a8
  const double scale = (dh / fh < dw / fw) ? dh / fh : dw / fw;  // [S] 0x814ac-0x814b8
  [self setWidth:(int)fmax(rint(fw * scale), 1.0)];         // [S] 0x814bc-0x814e0
  [self setHeight:(int)fmax(rint(fh * scale), 1.0)];        // [S] 0x814cc-0x814ec
  if (![self createPanelForVerifiedMode:NO]) return NO;     // [S] 0x814f0-0x81504
  CVDisplayLinkRef link = nullptr;
  if (CVDisplayLinkCreateWithActiveCGDisplays(&link) != 0 || link == nullptr) {  // [S] 0x81508-0x8151c
    [self stop];                                            // [S] 0x81580-0x81588
    return NO;
  }
  [self setDisplayLink:link];                               // [S] 0x81520-0x81524
  if (CVDisplayLinkSetOutputCallback(link, DisplayLinkCallback, (__bridge void *)self) != 0) {  // [S] 0x81528-0x8153c
    [self stop];
    return NO;
  }
  CVDisplayLinkSetCurrentCGDisplay(link, CGMainDisplayID());  // [S] 0x81540-0x81550（返回值不判）
  _generation = _generation + 1;                            // [S] 0x81554-0x8155c ldaddal +0x10
  _acceptingFrames.store(1, std::memory_order_release);     // [S] 0x81560-0x81564 stlrb +0x18
  [self setRunning:YES];                                    // [S] 0x81568-0x81570
  if (CVDisplayLinkStart(link) != 0) {                      // [S] 0x81574-0x8157c
    [self stop];
    return NO;
  }
  PipLog("CVDisplayLink started wid=%u", wid);              // [S] 0x815a8-0x815b4
  return YES;
}
@@FRAG stop
// ===== [pip25-batch25] stop（官方 0x82de8-0x82fe4 逐条）=====
// 主线程断言（行 5604/0x15e4）→ PipLog("stop") → +0x18=0 → +0x10++ → +0x19=0 → +0x1c=0 → +0x50=0
// → +0x58=0 → +0x60=0 → +0x70++ → +0x28=0 → +0x30=0 → +0x38++ → +0x40++ → setRunning:NO →
// stopInteractionMonitor →（+0xb29==1）removeObserver:name:screenParameters… + 清位 → 锁内
// 清待呈现槽（image 释放/epoch=0/isHide=0）→ panel 非空：setPanel:nil → setDelegate:nil →
// orderOut: → displayLink 非空：CVDisplayLinkStop/Release + setDisplayLink:nil → timer 非空：
// dispatch_source_cancel+置 nil → setImageView:nil → releaseVerifiedCaptureResourcesOffMain →
// （+0xb2a==1）清位 + ghost_appkit_pump_release（尾调）。
// 官方不调 [panel close]（releasedWhenClosed=NO，setPanel:nil 即释放）、不清 closeButton、
// 不复位 _hasPresentedFrame/_interaction* 族、不写 "legacy capture released"/"pip_stop" 日志。
- (void)stop {
  PIP_ASSERT_MAIN("-[DroraPipController stop]", 5604,
                  @"PiP UI must stop on the main thread");  // [S] 0x82fe8-0x83050
  PipLog("stop");                                           // [S] 0x82e0c-0x82e14
  _acceptingFrames.store(0, std::memory_order_release);     // [S] 0x82e18 stlrb +0x18
  _generation = _generation + 1;                            // [S] 0x82e20 ldaddal +0x10
  _verifiedCaptureInFlight.store(0, std::memory_order_release);   // [S] 0x82e2c stlrb +0x19
  _captureInFlightTicks.store(0, std::memory_order_release);      // [S] 0x82e38 stlr +0x1c
  _legacyCaptureInFlight.store(0, std::memory_order_release);     // [S] 0x82e40 stlrb +0x50
  _legacyCaptureStartedNs.store(0, std::memory_order_release);    // [S] 0x82e48 stlr +0x58
  _lastFrameActivityNs.store(0, std::memory_order_release);       // [S] 0x82e50 stlr +0x60
  _visibilityEpoch.fetch_add(1);                            // [S] 0x82e54 ldaddal +0x70
  _consecutiveCaptureFailures.store(0);                     // [S] 0x82e5c stlr +0x28
  _consecutiveIdentityFailures.store(0);                    // [S] 0x82e64 stlr +0x30
  _identityFailureEpoch.fetch_add(1);                       // [S] 0x82e6c ldaddal +0x38
  _captureSequence.fetch_add(1);                            // [S] 0x82e74 ldaddal +0x40
  [self setRunning:NO];                                     // [S] 0x82e7c-0x82e84
  [self stopInteractionMonitor];                            // [S] 0x82e8c
  if (_observingScreenParameters == 1) {                    // [S] 0x82e90-0x82ed4
    [[NSNotificationCenter defaultCenter]
        removeObserver:self
                  name:NSApplicationDidChangeScreenParametersNotification
                object:nil];
    _observingScreenParameters = 0;
  }
  {
    std::lock_guard<std::mutex> g(_pendingFrameMutex);      // [S] 0x82ed8-0x82ef0
    CGImageRef pending = _pendingFrameImage;
    _pendingPresentationIsHide = 0;
    _pendingFrameImage = nullptr;
    _pendingFrameEpoch = 0;
    if (pending != nullptr) CGImageRelease(pending);       // [S] 0x82efc
  }
  NSPanel *panel = [self panel];                            // [S] 0x82f00-0x82f58
  if (panel != nil) {
    [self setPanel:nil];
    [panel setDelegate:nil];
    [panel orderOut:nil];
  }
  if ([self displayLink] != nullptr) {                      // [S] 0x82f5c-0x82f88
    CVDisplayLinkStop([self displayLink]);
    CVDisplayLinkRelease([self displayLink]);
    [self setDisplayLink:nil];
  }
  if (_verifiedTimer != NULL) {                             // [S] 0x82f8c-0x82fa0
    dispatch_source_cancel(_verifiedTimer);
    self.verifiedTimer = NULL;
  }
  [self setImageView:nil];                                  // [S] 0x82fa4-0x82fac
  [self releaseVerifiedCaptureResourcesOffMain];            // [S] 0x82fb0-0x82fb4
  if (_appKitPumpLease == 1) {                              // [S] 0x82fb8-0x82fd4
    _appKitPumpLease = 0;
    ghost_appkit_pump_release();                            // 尾调
  }
}
// [pip25] stopOnUI=本仓历史内部选择子（交互监控域/关闭键路径调用面沿用）；停面唯一实现=stop。
- (void)stopOnUI { [self stop]; }
@@FRAG group_visibility
// ===== [pip25-batch25] setGroupHidden:/freezeCapture（官方 0x751f8-0x75458 / 0x75a08-0x75b0c）=====
// [S] setGroupHidden:：主线程断言（行 2160/0x870）→ +0xb50 位同值早退 → stlrb +0xb50=hidden →
// hidden：+0xb58++ → +0x104=0 → +0x108++ → 锁内（+0x118）非拖拽清 +0x578、+0x5e0 族清零、
// +0x600=0、invalidate 预约、+0xa48=0、+0xa60=0、+0xb30/+0xb38=0、+0xb40=0 →
// PipStackSetPublishedBounds(Zero,false) → panel setIgnoresMouseEvents:YES → orderOut: →
// 尾日志 "PiP group hidden"；shown：PipPromotePanel → publishInteractionMonitorForGeneration:
// (+0xf8 acquire 载) → +0x105(_interactionEverReady)==0 才 scheduleInteractionReadinessDeadline
// → 尾日志 "PiP group shown"。
// [S] freezeCapture（唯一调用点=pip_freeze_group 块 0x84fd0）：主线程断言（行 2234/0x8ba）→
// +0xb51 已置早退 → stlrb 1 → 尾日志 "PiP capture frozen (session ended)"。官方无 unfreeze；
// 旧稿 freezeCapture 停 displayLink/timer、setGroupHidden: 写独立 BOOL（isGroupHiddenFlag 读
// +0xb50 原子=恒 false）、pip_freeze_group 走 setGroupHidden:YES（隐藏面板）均与官方不符，退役。
- (void)setGroupHidden:(BOOL)hidden {
  PIP_ASSERT_MAIN("-[DroraPipController setGroupHidden:]", 2160,
                  @"PiP group visibility must change on main");  // [S] 0x75360-0x753d8
  if ((_hideRequested.load(std::memory_order_acquire) != 0) == (hidden != NO))  // [S] 0x75220-0x75230
    return;
  _hideRequested.store((uint8_t)(hidden ? 1 : 0), std::memory_order_release);  // [S] 0x75234 stlrb +0xb50
  if (hidden) {
    _interactionReadinessDeadlineEpoch.fetch_add(1);        // [S] 0x7523c ldaddal +0xb58
    _interactionVisible.store(0, std::memory_order_release);  // [S] 0x75248 stlrb +0x104
    _interactionVisibilityEpoch.fetch_add(1);               // [S] 0x75250 ldaddal +0x108
    {
      std::lock_guard<std::mutex> g(_interactionMutex);     // [S] 0x75258 lock +0x118
      if (_interactionDragging.load() == 0)                 // [S] 0x75260 ldrb +0x168
        _interactionGestureVisibilityEpoch = 0;             // [S] 0x75268 str +0x578
      _interactionPanelBounds = CGRectZero;                 // [S] 0x7526c-0x7527c
      _interactionPanelBoundsValid = 0;                     // [S] 0x75280
      [self invalidateSyntheticPointerDownReservationLocked];  // [S] 0x75288
      _interactionOwnershipSampleValid = 0;                 // [S] 0x7528c strb +0xa48
      _interactionOwnershipSampleWindowId = 0;              // [S] 0x75290 str +0xa60
      _pendingInteractionDeltaX = 0.0;                      // [S] 0x75298 str q +0xb30
      _pendingInteractionDeltaY = 0.0;
      _interactionDispatchPending = 0;                      // [S] 0x7529c strb +0xb40
    }
    PipStackSetPublishedBounds(self, CGRectZero, false);    // [S] 0x752a8-0x752b8
    [[self panel] setIgnoresMouseEvents:YES];               // [S] 0x752d4
    [[self panel] orderOut:nil];                            // [S] 0x752f8
    PipLog("PiP group hidden");                             // [S] 0x75304-0x75318 尾调
    return;
  }
  PipPromotePanel(self);                                    // [S] 0x75320
  [self publishInteractionMonitorForGeneration:
            _interactionGeneration.load(std::memory_order_acquire)];  // [S] 0x75324-0x75330（ldapr +0xf8）
  if (_interactionEverReady.load(std::memory_order_acquire) == 0)  // [S] 0x75334 ldaprb +0x105
    [self scheduleInteractionReadinessDeadline];            // [S] 0x75344
  PipLog("PiP group shown");                                // [S] 0x75348-0x7535c 尾调
}
// [S] freezeCapture（0x75a08；文案 0xacfa4）
- (void)freezeCapture {
  PIP_ASSERT_MAIN("-[DroraPipController freezeCapture]", 2234,
                  @"PiP capture freeze must run on main");  // [S] 0x75a48-0x75ab8
  if (_captureHidden.load(std::memory_order_acquire) != 0) return;  // [S] 0x75a2c-0x75a34 ldaprb +0xb51
  _captureHidden.store(1, std::memory_order_release);      // [S] 0x75abc-0x75ac0 stlrb 1
  PipLog("PiP capture frozen (session ended)");             // [S] 0x75ac4-0x75ad8 尾调
}
@@FRAG layout_close_button
// [S] layoutCloseButton（0x747ec-0x74980 逐条）：closeButton nil 早退 → panel.contentView nil
// 早退 → b=contentView.bounds → closeButton.setFrame(b.x+b.w-22-6, b.y+b.h-22-6, 22, 22)。
// 官方不重排徽章。
- (void)layoutCloseButton {
  if ([self closeButton] == nil) return;                    // [S] 0x74808-0x74814
  if ([[self panel] contentView] == nil) return;            // [S] 0x7481c-0x74854
  const NSRect b = [[[self panel] contentView] bounds];      // [S] 0x74858-0x7487c
  [[self closeButton] setFrame:NSMakeRect(b.origin.x + b.size.width - 22.0 - 6.0,
                                         b.origin.y + b.size.height - 22.0 - 6.0,
                                         22.0, 22.0)];       // [S] 0x748a4-0x748cc
}
@@FRAG window_did
- (void)windowDidChangeScreen:(NSNotification *)n {
  PIP_ASSERT_MAIN("-[DroraPipController windowDidChangeScreen:]", 5149,
                  @"PiP screen changes must run on the main thread");  // [S] 0x80ec4-0x80f2c
  if ((id)[n object] != _panel) return;                     // [S] 0x80e0c-0x80e44
  [self refreshInteractionGeometryCancelGesture:NO];        // [S] 0x80e4c w2=0
  if (![self verified]) return;                             // [S] 0x80e58
  if ([self identityVerifiedWindowIdCapture]) return;       // [S] 0x80e64
  if ([self verifiedWindow] == nil) return;                 // [S] 0x80e70
  if (![self acceptsGeneration:[self currentGeneration]]) return;  // [S] 0x80e88-0x80e98
  [self refreshVerifiedCaptureSource];                      // [S] 0x80eac
}
- (void)windowDidMove:(NSNotification *)n {
  PIP_ASSERT_MAIN("-[DroraPipController windowDidMove:]", 5162,
                  @"PiP window moves must run on the main thread");  // [S] 0x81018-0x81080
  if ((id)[n object] == _panel)                             // [S] 0x80ff0
    [self refreshInteractionGeometryCancelGesture:NO];      // [S] 0x80ff8 w2=0
}
- (void)windowDidResize:(NSNotification *)n {
  PIP_ASSERT_MAIN("-[DroraPipController windowDidResize:]", 5171,
                  @"PiP window resizes must run on the main thread");  // [S] 0x81168-0x811d0
  if ((id)[n object] == _panel)                             // [S] 0x81140
    [self refreshInteractionGeometryCancelGesture:YES];     // [S] 0x8114c w2=1
}
- (void)screenParametersDidChange:(NSNotification *)n {
  (void)n;
  PIP_ASSERT_MAIN("-[DroraPipController screenParametersDidChange:]", 5177,
                  @"PiP screen topology changes must run on main");  // [S] 0x812f4-0x81360
  if ([self panel] == nil) return;                          // [S] 0x81250-0x81260
  if (![self running]) return;                              // [S] 0x8126c-0x8127c
  [self refreshInteractionGeometryCancelGesture:YES];       // [S] 0x81284 w2=1
  if (![self verified]) return;                             // [S] 0x81290
  if ([self identityVerifiedWindowIdCapture]) return;       // [S] 0x8129c
  if ([self verifiedWindow] == nil) return;                 // [S] 0x812a8
  if (![self acceptsGeneration:[self currentGeneration]]) return;  // [S] 0x812c0-0x812cc
  [self refreshVerifiedCaptureSource];                      // [S] 0x812f0 尾调
}
@@FRAG sync_geometry
// ===== [pip25-batch25] syncVerifiedGeometryToSourceBounds:（官方 0x7f184-0x7f680 逐条）=====
// 主线程断言（行 4797/0x12bd）→ verified 门 → panel 非空 → src 宽高 >0 → 锁内（+0x118）
// 拖拽中（+0x168）或 +0xb40 派发挂起 → "geometry sync deferred during active PiP drag" 早退 →
// 尺寸收敛（requestedWidth/Height>0 否则 360/240；src 宽高>0 否则 16/10；scale=min；rint/max 1）
// → 尺寸未变：仅重建 verifiedConfiguration（buildVerifiedConfigurationForContentSize:
// {width,height} sourceRect:src）→ setVerifiedConfiguration: 返回 → 尺寸已变：frameRectForContentRect:
// (0,0,w,h) → screen=panel.screen?:mainScreen 的 visibleFrame → 新原点=(max(vf.x, min(pf.x+pf.w-
// fr.w, vf.x+vf.w-fr.w)), max(vf.y, min(pf.y+pf.h-fr.h, vf.y+vf.h-fr.h)))（保右上角并夹回可视区）
// →（+0x104 可见）beginInteractionGeometryUpdateCancelGesture:YES → setWidth:/setHeight: →
// setContentAspectRatio: → setFrame:display:YES animate:NO → layoutCloseButton →
// invalidateShadow →（可见）finish…ForWindowId: 失败→failInteractionMonitorForGeneration: 返回
// → 重建 verifiedConfiguration → "geometry synced source=%.0fx%.0f pip=%dx%d"。
- (void)syncVerifiedGeometryToSourceBounds:(CGRect)srcBounds {
  PIP_ASSERT_MAIN("-[DroraPipController syncVerifiedGeometryToSourceBounds:]", 4797,
                  @"PiP geometry updates must run on the main thread");  // [S] 0x7f5e4-0x7f654
  if (![self verified]) return;                             // [S] 0x7f1d8
  if ([self panel] == nil) return;                          // [S] 0x7f1e4-0x7f1f8
  if (!(srcBounds.size.width > 0.0) || !(srcBounds.size.height > 0.0)) return;  // [S] 0x7f1fc-0x7f208
  {
    std::lock_guard<std::mutex> g(_interactionMutex);       // [S] 0x7f20c-0x7f268
    if (_interactionDragging.load() != 0 || _interactionDispatchPending == 1) {
      PipLog("geometry sync deferred during active PiP drag");  // [S] 0x7f228-0x7f230
      return;
    }
  }
  const int rw = [self requestedWidth], rh = [self requestedHeight];  // [S] 0x7f270-0x7f27c
  const double fw = (srcBounds.size.width > 0.0) ? srcBounds.size.width : 16.0;   // [S] 0x7f280-0x7f288
  const double fh = (srcBounds.size.height > 0.0) ? srcBounds.size.height : 10.0;  // [S] 0x7f28c-0x7f294
  const double dw = (rw > 0) ? (double)(unsigned)rw : 360.0;  // [S] 0x7f298-0x7f2ac
  const double dh = (rh > 0) ? (double)(unsigned)rh : 240.0;  // [S] 0x7f2b0-0x7f2c0
  const double scale = (dh / fh < dw / fw) ? dh / fh : dw / fw;  // [S] 0x7f2c4-0x7f2d0
  const int newW = (int)fmax(rint(fw * scale), 1.0);        // [S] 0x7f2d4-0x7f2e0
  const int newH = (int)fmax(rint(fh * scale), 1.0);        // [S] 0x7f2e4-0x7f2f4
  if ([self width] == newW && [self height] == newH) {      // [S] 0x7f2fc-0x7f318
    id same = [self buildVerifiedConfigurationForContentSize:NSMakeSize((CGFloat)[self width], (CGFloat)[self height])
                                                   sourceRect:srcBounds];  // [S] 0x7f31c-0x7f34c
    [self setVerifiedConfiguration:same];                   // [S] 0x7f35c-0x7f364
    return;
  }
  const NSRect pf = [[self panel] frame];                   // [S] 0x7f370-0x7f38c
  const NSRect fr = [[self panel] frameRectForContentRect:NSMakeRect(0.0, 0.0, (CGFloat)newW, (CGFloat)newH)];  // [S] 0x7f3a0-0x7f3c0
  NSScreen *scr = [[self panel] screen];                    // [S] 0x7f3d8-0x7f410
  if (scr == nil) scr = [NSScreen mainScreen];
  const NSRect vf = [scr visibleFrame];                     // [S] 0x7f434
  const CGFloat originX = MAX(vf.origin.x,                  // [S] 0x7f43c-0x7f460
      MIN(pf.origin.x + pf.size.width - fr.size.width, vf.origin.x + vf.size.width - fr.size.width));
  const CGFloat originY = MAX(vf.origin.y,                  // [S] 0x7f464-0x7f478
      MIN(pf.origin.y + pf.size.height - fr.size.height, vf.origin.y + vf.size.height - fr.size.height));
  const uint8_t visible = _interactionVisible.load(std::memory_order_acquire);  // [S] 0x7f47c ldaprb +0x104
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x7f484 ldapr +0xf8
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x7f48c ldapr +0x110
  if (visible != 0)                                         // [S] 0x7f494-0x7f4a0
    [self beginInteractionGeometryUpdateCancelGesture:YES];
  [self setWidth:newW];                                     // [S] 0x7f4a4-0x7f4a8
  [self setHeight:newH];                                    // [S] 0x7f4b0-0x7f4b4
  [[self panel] setContentAspectRatio:NSMakeSize((CGFloat)newW, (CGFloat)newH)];  // [S] 0x7f4c0-0x7f4d4
  [[self panel] setFrame:NSMakeRect(originX, originY, fr.size.width, fr.size.height)
                 display:YES
                animate:NO];                                // [S] 0x7f4e4-0x7f50c
  [self layoutCloseButton];                                 // [S] 0x7f51c
  [[self panel] invalidateShadow];                          // [S] 0x7f524-0x7f534
  if (visible != 0 && ![self finishInteractionGeometryUpdateForWindowId:pwid]) {  // [S] 0x7f540-0x7f550
    [self failInteractionMonitorForGeneration:gen];         // [S] 0x7f5a8-0x7f5b0
    return;
  }
  id cfg = [self buildVerifiedConfigurationForContentSize:NSMakeSize((CGFloat)newW, (CGFloat)newH)
                                                sourceRect:srcBounds];  // [S] 0x7f554-0x7f56c
  [self setVerifiedConfiguration:cfg];                      // [S] 0x7f57c-0x7f584
  PipLog("geometry synced source=%.0fx%.0f pip=%dx%d",      // [S] 0x7f598-0x7f5a0
         srcBounds.size.width, srcBounds.size.height, newW, newH);
}
@@FRAG pip_start_legacy
// ===== [pip25-batch25] PipStartLegacy(uint32_t wid, int width, int height)（官方静态函数体
// 内联于 __Z8PipStart 0x855b4 与 _pip_start 0x83310，主线程块 ____ZL14PipStartLegacyjii_
// block_invoke@0x90738 独立发射；旧稿自建 PipStartPanel（窗口存在性门/同窗替换/自建构造器）退役）=====
// [S] 门序（任一不过 → false，零副作用）：enabled(0xbc671)==1 → dismissed(0xbc670)==0 →
//     测试会话位(0xbc672)==0 → wid!=0 → !PipIsTargetDismissed(0, wid, 空组) → stop latch 置 1
//     （0x907d0 swpal）→ dedup：栈 front running && windowId==wid && !verified && 栈长==1 → true
//     （旧面板保留）→ 会话位置 1 → ghost_ensure_nsapp → "pip_start wid=%u verified=0 replacing=%zu"
//     （replacing=停面前 PipStackCount）→ PipStopAllPanels("legacy start") → [[Controller alloc] init]
//     → startLegacyWithWindowId:width:height: → 成功：PipStackPushFront + scheduleInteractionReadiness
//     Deadline；失败：[ctl stop] → 会话位清 0 → 返回。
// 官方无「窗口存在性」门（dead wid 亦建板，靠 30 连败熔断停面）；无第 4 参 group（PipStart 不读）。
static bool PipStartLegacy(uint32_t wid, int width, int height) {
  return PipRunOnMainSync(^bool{
    if (!g_pipEnabled) return false;                        // [S] 0x9074c-0x90758
    if (g_pipDismissed) return false;                       // [S] 0x9075c-0x90764
    if (g_pipTestPanelSession) return false;                // [S] 0x90768-0x90770
    if (wid == 0) return false;                             // [S] 0x90778-0x9077c
    const std::string noGroup;
    if (PipIsTargetDismissed(0, wid, noGroup)) return false;  // [S] 0x9077c-0x907b0
    g_pipStopLatch.store(1, std::memory_order_release);     // [S] 0x907d0-0x907dc swpal 1→0xbc6c0
    bool dedup = false;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);            // [S] 0x907e0-0x907e8 lock
      if (!g_pipPanels.empty()) {
        DroraPipController *front = g_pipPanels.front();    // [S] 0x907f8 ldr x0,[x8]
        dedup = [front isRunningFlag] && [front windowId] == wid &&  // [S] 0x9082c-0x90848
                ![front verifiedFlag] && g_pipPanels.size() == 1;  // [S] 0x90858 cmp #1
      }
    }
    if (dedup) return true;                                 // [S] 0x90864 mov w19,#1
    g_pipTestPanelSession = true;                           // [S] 0x90874-0x90878 strb 1
    ghost_ensure_nsapp();                                   // [S] 0x9087c
    PipLog("pip_start wid=%u verified=0 replacing=%zu", wid, PipStackCount());  // [S] 0x90884-0x90894
    PipStopAllPanels("legacy start");                       // [S] 0x9089c-0x908a0
    DroraPipController *ctl = [[DroraPipController alloc] init];  // [S] 0x908a8 objc_alloc_init
    const bool ok = [ctl startLegacyWithWindowId:wid width:width height:height] != NO;  // [S] 0x908b4-0x908c0
    if (ok) {
      PipStackPushFront(ctl);                               // [S] 0x908cc
      [ctl scheduleInteractionReadinessDeadline];           // [S] 0x908d4
    } else {
      [ctl stop];                                           // [S] 0x908e0
    }
    g_pipTestPanelSession = false;                          // [S] 0x908e4 strb 0
    return ok;
  });
}
@@FRAG verified_start_id
// ===== [pip25-batch25] startWithVerifiedWindowId:expectedPid:expectedBundleId:sourceSize:width:
// height:（官方 0x819a8-0x81cf8 逐条）=====
// 主线程断言（行 5273/0x1499）→ LivePidMatchesExpectedBundle 门 → srcSize 宽高 >0 门（fcmp b.ls）
// → 身份七字段（verified=YES/identityCapture=YES）→ requestedWidth=w>0?w:360、requestedHeight=h>0?h:240
// → 尺寸收敛（fw/fh=src 宽高（>0 否则 16/10）、dw/dh=w/h（>0 否则 360/240）、scale=min(dw/fw,dh/fh)、
// width/height=max(rint(f·scale),1)）→ createPanelForVerifiedMode:YES → CVDisplayLink 链
// （CreateWithActiveCGDisplays→setDisplayLink:→SetOutputCallback→SetCurrentCGDisplay→世代++
// → acceptingFrames=1→setRunning:YES→Start；失败 [self stop] → NO）→
// "identity-verified window-id capture started wid=%u pid=%d"。
- (BOOL)startWithVerifiedWindowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                      sourceSize:(CGSize)srcSize
                            width:(int)w
                           height:(int)h {
  PIP_ASSERT_MAIN(
      "-[DroraPipController startWithVerifiedWindowId:expectedPid:expectedBundleId:sourceSize:width:height:]",
      5273, @"PiP UI must start on the main thread");      // [S] 0x81c14-0x81c78
  if (!LivePidMatchesExpectedBundle(pid, std::string([bundle UTF8String] ?: "")))  // [S] 0x81a0c
    return NO;
  if (!(srcSize.width > 0.0) || !(srcSize.height > 0.0)) return NO;  // [S] 0x81a18-0x81a24
  [self setWindowId:wid];                                   // [S] 0x81a2c-0x81a78
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:pid];
  [self setExpectedBundleId:bundle];
  [self setVerified:YES];
  [self setIdentityVerifiedWindowIdCapture:YES];
  [self setRequestedWidth:(w > 0) ? w : 360];               // [S] 0x81a7c-0x81a8c
  [self setRequestedHeight:(h > 0) ? h : 240];              // [S] 0x81a90-0x81aa0
  const double fw = (srcSize.width > 0.0) ? srcSize.width : 16.0;    // [S] 0x81aa4-0x81aac
  const double fh = (srcSize.height > 0.0) ? srcSize.height : 10.0;  // [S] 0x81ab0-0x81ab8
  const double dw = (w > 0) ? (double)(unsigned)w : 360.0;  // [S] 0x81abc-0x81ad0
  const double dh = (h > 0) ? (double)(unsigned)h : 240.0;  // [S] 0x81ad4-0x81ae4
  const double scale = (dh / fh < dw / fw) ? dh / fh : dw / fw;  // [S] 0x81ae8-0x81af4
  [self setWidth:(int)fmax(rint(fw * scale), 1.0)];         // [S] 0x81af8-0x81b10
  [self setHeight:(int)fmax(rint(fh * scale), 1.0)];        // [S] 0x81b14-0x81b28
  if (![self createPanelForVerifiedMode:YES]) return NO;    // [S] 0x81b30-0x81b3c
  CVDisplayLinkRef link = nullptr;
  if (CVDisplayLinkCreateWithActiveCGDisplays(&link) != 0 || link == nullptr) {  // [S] 0x81b40-0x81b50
    [self stop];                                            // [S] 0x81b78
    return NO;
  }
  [self setDisplayLink:link];                               // [S] 0x81b58
  if (CVDisplayLinkSetOutputCallback(link, DisplayLinkCallback, (__bridge void *)self) != 0) {  // [S] 0x81b5c-0x81b70
    [self stop];
    return NO;
  }
  CVDisplayLinkSetCurrentCGDisplay(link, CGMainDisplayID());  // [S] 0x81bb0-0x81bc0
  _generation = _generation + 1;                            // [S] 0x81bc4 ldaddal +0x10
  _acceptingFrames.store(1, std::memory_order_release);     // [S] 0x81bd0 stlrb +0x18
  [self setRunning:YES];                                    // [S] 0x81bdc
  if (CVDisplayLinkStart(link) != 0) {                      // [S] 0x81be8
    [self stop];                                            // [S] 0x81bf4
    return NO;
  }
  PipLog("identity-verified window-id capture started wid=%u pid=%d", wid, pid);  // [S] 0x81bfc-0x81c08
  return YES;                                               // [S] 0x81c0c
}
@@FRAG worker_exec
  void Execute() override {
    // [pip25-batch25] 官方 Execute@0x90e4c 逐段（SCK 解析段官方内联 ResolveVerifiedWindow 块
    // 0x91e5c——本仓经 ARC TU 桥 PipSCKResolveSCWindow 等价承载，登记 md）。
    @autoreleasepool {                                      // [S] 0x90e70
      if (stopLatchExpected_ != g_pipStopLatch.load(std::memory_order_acquire))  // [S] 0x90e74-0x90e88
        return;
      if (!(std::chrono::steady_clock::now() < deadline_)) return;  // [S] 0x90e90-0x90ea4
      NSString *bundle = [[NSString alloc] initWithBytes:bundle_.data()
                                                   length:bundle_.size()
                                                 encoding:NSUTF8StringEncoding];  // [S] 0x90ea8-0x90ee4
      if (bundle == nil) return;
      if (@available(macOS 14.0, *)) {                       // [S] 0x90f10 isPlatformVersionAtLeast(1,14,0)
        if (wid_ != 0 && pid_ >= 1 && [bundle length] != 0) {  // [S] 0x90f1c-0x90f30
          PipSCKResolveSCWindow(wid_, pid_, bundle_, deadline_, &scWindow_);  // 解析结果落 +0xd8
        }
        // [S] 0x911a8-0x9120c：回取门=解析空窗 && presentation==actual && now<deadline &&
        //     latch 未变 && LivePidMatchesExpectedBundle → ResolveVerifiedFallbackSizeBeforeDeadline
        if (scWindow_ == nil && wid_ == actualWid_ &&
            std::chrono::steady_clock::now() < deadline_ &&
            stopLatchExpected_ == g_pipStopLatch.load(std::memory_order_acquire) &&
            LivePidMatchesExpectedBundle(pid_, bundle_)) {
          fallbackResolved_ = ResolveVerifiedFallbackSizeBeforeDeadline(wid_, pid_, deadline_, &fallbackSize_);
        }
      }
      // [S] 0x91210-0x9123c：尾校验——latch 已变或超 deadline → 解析结果作废
      if (stopLatchExpected_ != g_pipStopLatch.load(std::memory_order_acquire) ||
          !(std::chrono::steady_clock::now() < deadline_)) {
        scWindow_ = nil;
        fallbackResolved_ = false;
      }
    }
  }
@@FRAG worker_onok
  void OnOK() override {
    // [pip25-batch25] 官方 OnOK@0x912fc 逐段（PipStartResolvedVerifiedWindow 官方内联于此，断言
    // 签名串 0xaee62/行 5725）。门在 OnOK 主线程重判：main / before_deadline / latch 未变 / enabled==1。
    NSString *bundle = [[NSString alloc] initWithBytes:bundle_.data()
                                                 length:bundle_.size()
                                               encoding:NSUTF8StringEncoding];  // [S] 0x91320-0x91348
    id scWindow = scWindow_;                                // [S] 0x9134c-0x91350
    const bool onMain = [NSThread isMainThread] != 0;       // [S] 0x91358-0x91360
    const bool beforeDeadline = std::chrono::steady_clock::now() < deadline_;  // [S] 0x9136c-0x91378
    const bool latchSame =
        stopLatchExpected_ == g_pipStopLatch.load(std::memory_order_acquire);  // [S] 0x9137c-0x9138c
    PipLog("verified worker complete presentation=%u actual=%u target=%d main=%d "
           "before_deadline=%d generation=%d",               // [S] 0xaedd8 逐字
           wid_, actualWid_, scWindow != nil ? 1 : 0, onMain ? 1 : 0, beforeDeadline ? 1 : 0,
           latchSame ? 1 : 0);
    NSString *groupNs = nil;
    if (!group_.empty())
      groupNs = [[NSString alloc] initWithBytes:group_.data() length:group_.size()
                                        encoding:NSUTF8StringEncoding];
    bool ok = false;                                        // [S] w27
    if (scWindow != nil && bundle != nil) {
      if (onMain && beforeDeadline && latchSame) {          // [S] 0x913b4-0x913d8
        PIP_ASSERT_MAIN(
            "bool PipStartResolvedVerifiedWindow(SCWindow *__strong, uint32_t, uint32_t, pid_t, "
            "NSString *__strong, int, int, uint64_t, const std::string &)",
            5725, @"verified PiP completion must run on the main thread");  // [S] 0x918dc-0x9192c
        if (stopLatchExpected_ == g_pipStopLatch.load(std::memory_order_acquire) &&  // [S] 0x91424-0x9142c
            g_pipEnabled) {                                 // [S] 0x91434-0x91440
          if (!g_pipDismissed) {                            // [S] 0x9144c-0x91454
            if (PipIsTargetDismissed(pid_, wid_, group_)) {  // [S] 0x91464
              PipLog("verified pip presentation dismissed; skipping presentation=%u actual=%u pid=%d",
                     wid_, actualWid_, pid_);               // [S] 0x9147c-0x91484
              ok = true;                                    // [S] 0x91488 mov w27,#1
            } else {
              DroraPipController *existing = nullptr;
              {
                std::lock_guard<std::mutex> g(g_pipMutex);
                existing = PipFindPanelForVerifiedPresentation(wid_, pid_, bundle, group_);  // [S] 0x914f0
              }
              if (existing != nullptr) {
                if (![existing refreshVerifiedCompositeWindow:scWindow actualWindowId:actualWid_])  // [S] 0x915f8
                  PipLog("verified composite refresh failed; preserving presentation=%u actual=%u",
                         wid_, actualWid_);                  // [S] 0x9160c
                NSString *gk = [existing groupKey];         // [S] 0x91618
                if (gk != nil && !g_pipActiveGroup.empty() &&
                    caseInsensitiveEqual(std::string([gk UTF8String] ?: ""), g_pipActiveGroup))
                  PipPromotePanel(existing);                // [S] 0x916ec
                ok = true;                                  // [S] 0x91668
              } else {                                      // [S] 0x91670
                ghost_ensure_nsapp();                       // [S] 0x91670
                DroraPipController *ctl = [[DroraPipController alloc] init];  // [S] 0x91678
                if ([ctl startWithVerifiedWindow:scWindow windowId:wid_ expectedPid:pid_
                                  expectedBundleId:bundle width:width_ height:height_]) {  // [S] 0x91698
                  [ctl setPresentationWindowId:wid_];       // [S] 0x916a4
                  [ctl setActualWindowId:actualWid_];       // [S] 0x916ac
                  if (groupNs != nil) [ctl setGroupKey:groupNs];  // [S] 0x916b8-0x91704
                  if (stopLatchExpected_ == g_pipStopLatch.load(std::memory_order_acquire)) {  // [S] 0x91710
                    PipStopAllPanels("verified start (singleton)");  // [S] 0x9171c-0x91724
                    PipStackPushFront(ctl);                 // [S] 0x91728
                    NSString *ctlGroup = [ctl groupKey];
                    if (!g_pipActiveGroup.empty() && ctlGroup != nil && PipGroupIsActive(ctlGroup))
                      [ctl setGroupHidden:YES];              // [S] 0x91784-0x9178c（激活组新板起隐藏）
                    [ctl scheduleInteractionReadinessDeadline];  // [S] 0x91790
                    PipLog("verified pip stacked presentation=%u actual=%u pid=%d generation=%llu "
                           "panels=%zu",                    // [S] 0xaefd8
                           wid_, actualWid_, pid_, (unsigned long long)stopLatchExpected_, PipStackCount());
                    ok = true;                              // [S] 0x917bc
                  } else {
                    [ctl stop];                             // [S] 0x917d4
                  }
                } else {
                  [ctl stop];
                }
              }
            }
          }
        }
      }
    } else if (scWindow == nil && fallbackResolved_ && bundle != nil) {  // [S] 0x91498-0x914ac
      if (onMain && beforeDeadline && latchSame) {          // [S] 0x914b4-0x914d8
        DroraPipController *existing = nullptr;
        {
          std::lock_guard<std::mutex> g(g_pipMutex);
          existing = PipFindPanelForVerifiedPresentation(wid_, pid_, bundle, group_);  // [S] 0x914f0
        }
        if (existing == nullptr) {                          // [S] 0x91500→0x91560
          DroraPipController *ctl = [[DroraPipController alloc] init];  // [S] 0x91564
          if ([ctl startWithVerifiedWindowId:wid_ expectedPid:pid_ expectedBundleId:bundle
                                   sourceSize:fallbackSize_ width:width_ height:height_]) {  // [S] 0x91584
            [ctl setPresentationWindowId:wid_];             // [S] 0x91594
            [ctl setActualWindowId:actualWid_];             // [S] 0x9159c
            if (groupNs != nil) [ctl setGroupKey:groupNs];  // [S] 0x915a4-0x91810
            if (stopLatchExpected_ == g_pipStopLatch.load(std::memory_order_acquire) &&  // [S] 0x9181c
                !PipIsTargetDismissed(pid_, wid_, group_)) {  // [S] 0x9182c-0x9183c
              PipStopAllPanels("verified fallback start (singleton)");  // [S] 0x91854
              PipStackPushFront(ctl);                       // [S] 0x91864
              NSString *ctlGroup = [ctl groupKey];
              if (!g_pipActiveGroup.empty() && ctlGroup != nil && PipGroupIsActive(ctlGroup))
                [ctl setGroupHidden:YES];                    // [S] 0x918bc-0x918c4
              [ctl scheduleInteractionReadinessDeadline];   // [S] 0x918c8
              ok = true;                                    // [S] 0x918d0
            } else {
              [ctl stop];                                   // [S] 0x91840
            }
          } else {
            [ctl stop];
          }
        }
      }
    }
    scWindow_ = nil;                                        // [S] 0x91964-0x91968
    Resolve(ok);                                            // [S] 0x91978
  }
  void OnError(const Napi::Error &e) override {
    (void)e;
    scWindow_ = nil;                                        // [S] 0x91b0c-0x91b10
    Resolve(false);                                         // [S] 0x91b28 尾调
  }
@@FRAG present_block
              if (!tornDown) {
                // [pip25] [S] 0x807b4-0x8083c：CGImage 宽高（0 回落面板 width/height）→
                //     NSImage initWithCGImage:size: → presentFrame:（NSImage）→ release
                CGFloat frameW = (CGFloat)CGImageGetWidth(img), frameH = (CGFloat)CGImageGetHeight(img);
                if (frameW == 0) frameW = (CGFloat)[self width];   // [S] 0x807d8-0x807f4
                if (frameH == 0) frameH = (CGFloat)[self height];  // [S] 0x807fc-0x80814
                NSImage *frameImage = [[NSImage alloc] initWithCGImage:img size:NSMakeSize(frameW, frameH)];
                [self presentFrame:frameImage];             // [S] 0x80834
              }
@@FRAG shell_fwds
// [pip25-batch25] pip_* C-ABI 薄壳前向声明（定义见文件尾 extern "C" 块）：官方 NAPI 包装同构地
// 调 _pip_*（__Z17PipSetActiveGroup 0x8aeec → _pip_set_active_group 0x8bbc 等），单实现。
extern "C" {
extern "C" void pip_set_enabled(int32_t v);
extern "C" void pip_stop_target(uint32_t wid, int32_t pid, const char *bundleC);
extern "C" void pip_set_active_group(const char *groupC);
extern "C" void pip_begin_turn(const char *groupC);
extern "C" void pip_task_completed(const char *groupC, int32_t success);
extern "C" void pip_freeze_group(const char *groupC);
extern "C" bool pip_get_lead_target(uint32_t *outWindowId, int32_t *outPid, char *outBundle,
                                    size_t bundleCap);
}
@@FRAG napi_pip_start
// [pip25-batch25] 官方 __Z8PipStart 0x85320-0x856b8 逐条（旧稿宽松 IsNumber+Int32Value 形退役）：
// argc==0 / argv[0] 空 → false；napi_typeof(argv[0]) 失败→抛后 false、非 napi_number → false；
// napi_get_value_double 失败→抛后 false；值域：有限且 ≤4294967295、≥1、floor(d)==d，否则 false；
// 宽高=ParseOptionalDimension(1,1920)/(2,1080)（内联 λ $_0clEmiPi@0x856bc，任一 false → false；
// 缺省/undefined → 0 → startLegacy 收敛 360×240）；主线程块（捕获 wid/height/width）经
// PipRunOnMainSync 跑 PipStartLegacy 体 → napi_get_boolean。不读第 4 参。
static bool ParseOptionalDimension(const Napi::CallbackInfo &info, size_t idx, int limit, int *out);
Napi::Value PipStart(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() == 0 || info[0] == nullptr) return Napi::Boolean::New(env, false);  // [S] 0x8533c-0x8534c
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, info[0], &type) != napi_ok) {       // [S] 0x85358
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return Napi::Boolean::New(env, false);
  }
  if (type != napi_number) return Napi::Boolean::New(env, false);  // [S] 0x853a4-0x853ac
  double wid = 0.0;
  if (napi_get_value_double(env, info[0], &wid) != napi_ok) {  // [S] 0x85484-0x85490
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return Napi::Boolean::New(env, false);
  }
  if (!(std::isfinite(wid) && wid <= 4294967295.0 && wid >= 1.0 &&  // [S] 0x854dc-0x85530
        std::floor(wid) == wid))                              // [S] 0x85534 frinta/fcmp
    return Napi::Boolean::New(env, false);
  int width = 0, height = 0;
  if (!ParseOptionalDimension(info, 1, 1920, &width)) return Napi::Boolean::New(env, false);   // [S] 0x85544-0x85558
  if (!ParseOptionalDimension(info, 2, 1080, &height)) return Napi::Boolean::New(env, false);  // [S] 0x8555c-0x85570
  return Napi::Boolean::New(env, PipStartLegacy((uint32_t)wid, width, height));  // [S] 0x85574-0x855c0
}
@@FRAG napi_start_verified
// [pip25-batch25] [S] 官方 __Z16PipStartVerified 0x85b14-0x85bc0 全函数=napi_get_boolean(env,false)
// ——恒 false（同步 verified 不建板）。旧稿「自建专用队列真启动」的能力还原性分歧退役：verified
// 启动只走 PipStartVerifiedAsync/PipStartVerifiedCompositeAsync（OnOK 主线程收口）。
Napi::Value PipStartVerified(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), false);
}
@@FRAG napi_verified_async
// [pip25-batch25] [S] 官方 __Z21PipStartVerifiedAsync 0x85bc0-0x862e8 逐条：
//   入参门：argc<3 / argv[2] 空 / typeof(argv[2]) != napi_string → 即时 resolve false；wid∈[1,2^32-1]、
//   pid∈[1,2^31-1]（ParseIntegerArgument，0x41ef…/0x41df…）；bundle 可转 NSString；宽高
//   ParseOptionalDimension(3,1920)/(4,1080)；组=argv[5]（IsString 才取；长度 ≥0x100 → false）。
//   入队门：isMainThread → enabled==1 → dismissed==1 时已有同身份面板 → 即时 true（不再入队）→
//   在途字节 0xbc677 CAS 0→1 失败 → false → stop latch fetch_add(1)（期望值=自增后值）→
//   new(nothrow) Worker(env, wid, wid, pid, bundle, w, h, latch, now+3.5s, group) →
//   napi_queue_async_work → deferred.Promise()。分配失败清在途字节 → false。
//   旧稿差异：无 enabled/main/在途/dismissed 门、latch 只快照不自增、deadline=2s（官方 3.5s）。
Napi::Value PipStartVerifiedAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 3 || info[2] == nullptr || !info[2].IsString())  // [S] 0x85be4-0x85c58
    return ResolvedBoolPromise(env, false);
  double rawWid = 0.0, rawPid = 0.0;
  if (!ParseIntegerArgument(info[0], 1.0, 4294967295.0, &rawWid) ||  // [S] 0x85ce0-0x85cf8
      !ParseIntegerArgument(info[1], 1.0, 2147483647.0, &rawPid))    // [S] 0x85d74-0x85d94
    return ResolvedBoolPromise(env, false);
  const std::string bundle = info[2].As<Napi::String>().Utf8Value();  // [S] 0x85e48（Utf8Value）
  NSString *bundleNs = [[NSString alloc] initWithBytes:bundle.data() length:bundle.size()
                                               encoding:NSUTF8StringEncoding];  // [S] 0x85e60-0x85e84
  if (bundle.empty() || bundleNs == nil) return ResolvedBoolPromise(env, false);  // [S] 0x85e50-0x85e6c 空串门；0x85e8c nil 门
  int width = 0, height = 0;
  if (!ParseOptionalDimension(info, 3, 1920, &width)) return ResolvedBoolPromise(env, false);   // [S] 0x85e9c
  if (!ParseOptionalDimension(info, 4, 1080, &height)) return ResolvedBoolPromise(env, false);  // [S] 0x85eb4
  std::string group;
  if (info.Length() >= 6 && info[5].IsString())              // [S] 0x85ed0-0x85f0c
    group = info[5].As<Napi::String>().Utf8Value();
  if (group.size() >= 0x100) return ResolvedBoolPromise(env, false);  // [S] 0x85f3c
  if (![NSThread isMainThread] || !g_pipEnabled) return ResolvedBoolPromise(env, false);  // [S] 0x85f94-0x85fb0
  if (g_pipDismissed) {                                     // [S] 0x85fb4-0x8606c
    DroraPipController *existing = nullptr;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      existing = PipFindPanelForVerifiedPresentation((uint32_t)rawWid, (int32_t)rawPid, bundleNs, group);
    }
    if (existing != nullptr) return ResolvedBoolPromise(env, true);
  }
  uint8_t idle = 0;
  if (!g_pipVerifiedStartInFlight.compare_exchange_strong(idle, (uint8_t)1))  // [S] 0x86070-0x86088 casalb→0xbc677
    return ResolvedBoolPromise(env, false);
  const uint64_t latch = g_pipStopLatch.fetch_add(1) + 1;   // [S] 0x86094-0x8609c ldaddal（期望=自增后值）
  auto *worker = new (std::nothrow) VerifiedPipStartWorker(  // [S] 0x860a0 operator new(nothrow)
      env, (uint32_t)rawWid, (uint32_t)rawWid, (int32_t)rawPid, bundle, width, height, latch,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(3500000000LL),  // [S] 0x86144-0x8614c（3.5s）
      group);
  if (worker == nullptr) {                                  // [S] 0x860e4
    g_pipVerifiedStartInFlight.store(0);
    return ResolvedBoolPromise(env, false);
  }
  worker->Queue();                                          // [S] 0x861a8 napi_queue_async_work
  return worker->Promise();
}
@@FRAG napi_composite_async
// [pip25-batch25] [S] 官方 __Z30PipStartVerifiedCompositeAsync 0x86c0c-0x874d8 逐条：入参
// (presentationWindowId, windowId, pid, bundleId, width?, height?, group?)——typeof(argv[3])==string 门、
// 三整数门（[1,2^32-1]/[1,2^32-1]/[1,2^31-1]）、宽高 ParseOptionalDimension(4/5)、组=argv[6]；
// 入队门同 VerifiedAsync；dismissed==1 时已有同呈现身份面板 → 用其自身 verifiedWindow 刷新
// composite（verifiedWindow 为空则仅 setActualWindowId:）→ 激活组面板 PipPromotePanel → 即时 true。
Napi::Value PipStartVerifiedCompositeAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 4 || info[3] == nullptr || !info[3].IsString())  // [S] 0x86c38-0x86ca8
    return ResolvedBoolPromise(env, false);
  double rawP = 0.0, rawW = 0.0, rawPid = 0.0;
  if (!ParseIntegerArgument(info[0], 1.0, 4294967295.0, &rawP) ||  // [S] 0x86d34-0x86d48
      !ParseIntegerArgument(info[1], 1.0, 4294967295.0, &rawW) ||  // [S] 0x86dd0-0x86de4
      !ParseIntegerArgument(info[2], 1.0, 2147483647.0, &rawPid))    // [S] 0x86e6c-0x86e80
    return ResolvedBoolPromise(env, false);
  const std::string bundle = info[3].As<Napi::String>().Utf8Value();  // [S] 0x86f3c
  NSString *bundleNs = [[NSString alloc] initWithBytes:bundle.data() length:bundle.size()
                                               encoding:NSUTF8StringEncoding];  // [S] 0x86f50-0x86f78
  if (bundle.empty() || bundleNs == nil) return ResolvedBoolPromise(env, false);  // [S] 0x8704c-0x87068 空串门；nil 门
  int width = 0, height = 0;
  if (!ParseOptionalDimension(info, 4, 1920, &width)) return ResolvedBoolPromise(env, false);   // [S] 0x86f94
  if (!ParseOptionalDimension(info, 5, 1080, &height)) return ResolvedBoolPromise(env, false);  // [S] 0x86fac
  std::string group;
  if (info.Length() >= 7 && info[6].IsString())              // [S] 0x86fc8-0x87004
    group = info[6].As<Napi::String>().Utf8Value();
  if (group.size() >= 0x100) return ResolvedBoolPromise(env, false);  // [S] 0x87034
  if (![NSThread isMainThread] || !g_pipEnabled) return ResolvedBoolPromise(env, false);  // [S] 0x8708c-0x870b8
  const uint32_t pwid = (uint32_t)rawP, wid = (uint32_t)rawW;
  const int32_t pid = (int32_t)rawPid;
  if (g_pipDismissed) {                                     // [S] 0x870b4-0x87248
    DroraPipController *existing = nullptr;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      existing = PipFindPanelForVerifiedPresentation(pwid, pid, bundleNs, group);  // [S] 0x8714c
    }
    if (existing != nullptr) {
      SCWindow *ownWindow = [existing verifiedWindow];      // [S] 0x87168
      if (ownWindow != nil)
        [existing refreshVerifiedCompositeWindow:ownWindow actualWindowId:wid];  // [S] 0x87188
      else
        [existing setActualWindowId:wid];                   // [S] 0x871f8
      if (PipGroupIsActive([existing groupKey])) PipPromotePanel(existing);  // [S] 0x87200-0x87228
      return ResolvedBoolPromise(env, true);                 // [S] 0x87234
    }
  }
  uint8_t idle = 0;
  if (!g_pipVerifiedStartInFlight.compare_exchange_strong(idle, (uint8_t)1))  // [S] 0x87190-0x871a8
    return ResolvedBoolPromise(env, false);
  const uint64_t latch = g_pipStopLatch.fetch_add(1) + 1;   // [S] 0x871b8
  auto *worker = new (std::nothrow) VerifiedPipStartWorker(  // [S] 0x871c4
      env, pwid, wid, pid, bundle, width, height, latch,
      std::chrono::steady_clock::now() + std::chrono::nanoseconds(3500000000LL), group);
  if (worker == nullptr) {
    g_pipVerifiedStartInFlight.store(0);                    // [S] 0x8725c
    return ResolvedBoolPromise(env, false);
  }
  worker->Queue();
  return worker->Promise();
}
@@FRAG napi_set_enabled
// [pip25-batch25] [S] 官方 __Z13PipSetEnabled 0x8ac5c-0x8aeec 逐条：flag=仅当 argv[0] 为
// napi_boolean 时取 napi_get_value_bool，否则（无参/argv[0] 空/非布尔）=0——即 pipSetEnabled("yes")
// 等价 pipSetEnabled(false)（关门+停全部面板）；主线程跑 pip_set_enabled(flag)；恒返回 true。
// 旧稿「垃圾/无参不改状态」为误读，退役。
Napi::Value PipSetEnabled(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  bool turnOn = false;
  if (info.Length() > 0 && info[0] != nullptr) {             // [S] 0x8ac70-0x8ac80
    napi_valuetype type = napi_undefined;
    if (napi_typeof(env, info[0], &type) != napi_ok) {      // [S] 0x8ac90
      Napi::Error::New(env).ThrowAsJavaScriptException();
    } else if (type == napi_boolean) {                      // [S] 0x8acdc cmp #2
      napi_value raw = info[0];
      if (napi_get_value_bool(env, raw, &turnOn) != napi_ok) {  // [S] 0x8ae60
        Napi::Error::New(env).ThrowAsJavaScriptException();
        turnOn = false;
      }
    }
  }
  pip_set_enabled(turnOn ? 1 : 0);                          // [S] 0x8ad00-0x8ad68
  return Napi::Boolean::New(env, true);
}
@@FRAG napi_active_group
// [pip25-batch25] [S] 官方 __Z17PipSetActiveGroup 0x8aeec：argc<1 / argv[0] 空 / typeof 非
// napi_string → TypeError（逐字）；否则 Utf8Value → _pip_set_active_group（0x8b0bc）→ true。
Napi::Value PipSetActiveGroup(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipSetActiveGroup requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  pip_set_active_group(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
@@FRAG napi_begin_turn
// [pip25-batch25] [S] 官方 __Z12PipBeginTurn 0x8b194：同构（0x8b364 → _pip_begin_turn）。
Napi::Value PipBeginTurn(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipBeginTurn requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  pip_begin_turn(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
@@FRAG napi_freeze_group
// [pip25-batch25] [S] 官方 __Z14PipFreezeGroup 0x8b8bc：同构（0x8ba8c → _pip_freeze_group）。
Napi::Value PipFreezeGroup(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipFreezeGroup requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  pip_freeze_group(info[0].As<Napi::String>().Utf8Value().c_str());
  return Napi::Boolean::New(env, true);
}
@@FRAG napi_task_completed
Napi::Value PipTaskCompleted(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x8b458-0x8b57c：argc<2 / argv[0] 空 / typeof(argv[0]) != string / typeof(argv[1]) != boolean
  //     → TypeError "pipTaskCompleted requires group, success"（逐字）
  if (info.Length() < 2 || !IsArgString(info, 0) || !IsArgBool(info, 1)) {
    Napi::TypeError::New(env, "pipTaskCompleted requires group, success").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::string group = info[0].As<Napi::String>().Utf8Value();
  const bool success = info[1].As<Napi::Boolean>().Value();
  pip_task_completed(group.c_str(), success ? 1 : 0);       // [S] 0x8b794/0x8b7c0
  return Napi::Boolean::New(env, true);
}
@@FRAG napi_lead_target
// [pip25-batch25] [S] 官方 __Z16PipGetLeadTarget 0x8c298：经 _pip_get_lead_target（0x8c2f8）。
Napi::Value PipGetLeadTarget(const Napi::CallbackInfo &info) {
  (void)info;
  Napi::Env env = info.Env();
  // [S] 官方 0x8c2f8：pip_get_lead_target(&wid,&pid,buf,cap) → false → null；true →
  //     {window_id,pid,bundle_id}
  uint32_t wid = 0;
  int32_t pid = 0;
  char bundle[256] = {0};                            // [S] 0x8c2c8-0x8c2e4 零清 0x100
  if (!pip_get_lead_target(&wid, &pid, bundle, sizeof(bundle))) return env.Null();
  Napi::Object o = Napi::Object::New(env);
  o.Set("window_id", (double)((double)wid));
  o.Set("pid", (double)((double)pid));
  o.Set("bundle_id", Napi::String::New(env, bundle));
  return o;
}
@@FRAG shell_start
// _pip_start@0x83310：官方栈块捕获 (wid,width,height) → PipRunOnMainSync → PipStartLegacy 体
// （块 0x90738，与 napi PipStart 同源）；旧稿经自建 PipStartPanel，退役。
extern "C" bool pip_start(uint32_t windowId, int32_t width, int32_t height) {
  return PipStartLegacy(windowId, width, height);
}
@@FRAG shell_stop_target
// _pip_stop_target@0x84118（x0=wid/w1=pid/x2=bundle 串——nil 串 → 块捕获 nil NSString）+ 块 0x8421c
// [pip25] [S] 逐条：锁内复制栈 → 逐面板：running 门 → wid!=0 时 windowId/presentationWindowId/
// actualWindowId 三者任一==wid → pid>=1 时 expectedPid==pid → bundle length!=0 时
// caseInsensitiveCompare==0 → 首命中 stop latch ldaddal 1 → stopped++ → [ctl stop] → PipStackRemove
// （截尾）→ stopped>0 时 "pip_stop_target wid=%u pid=%d stopped=%d"。旧稿先批量出栈后停面，次序不符。
extern "C" void pip_stop_target(uint32_t wid, int32_t pid, const char *bundleC) {
  NSString *bundle = (bundleC != nullptr) ? [NSString stringWithUTF8String:bundleC] : nil;  // [S] 0x84134-0x84140
  PipRunOnMainSync(^{
    int stopped = 0;                                        // [S] w23
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);            // [S] 0x8426c 锁内复制
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      if (![ctl isRunningFlag]) continue;                   // [S] 0x842c0-0x842c4
      if (wid != 0 && [ctl windowId] != wid && [ctl presentationWindowId] != wid &&
          [ctl actualWindowId] != wid) continue;            // [S] 0x842cc-0x84308
      if (pid >= 1 && [ctl expectedPid] != pid) continue;   // [S] 0x84310-0x84328
      if ([bundle length] != 0 &&
          [[ctl expectedBundleId] caseInsensitiveCompare:bundle] != NSOrderedSame)  // [S] 0x84330-0x84360
        continue;
      if (stopped == 0) g_pipStopLatch.fetch_add(1);        // [S] 0x84364-0x84368 首命中 ldaddal
      stopped += 1;                                         // [S] 0x8436c
      [ctl stop];                                           // [S] 0x84370
      PipStackRemove(ctl);                                  // [S] 0x84378
    }
    if (stopped > 0)                                        // [S] 0x84380-0x84384
      PipLog("pip_stop_target wid=%u pid=%d stopped=%d", wid, pid, stopped);  // [S] 0xae52b
    return true;
  });
}
@@FRAG shell_set_active_group
// _pip_set_active_group@0x844fc（nil/空串早退 0x84510-0x8451c）+ 块 0x84600 [pip25] [S] 逐条：
// 活动组(0xbc688)=group → 锁内复制栈 → 逐面板 setGroupHidden:(!(running && group 非 nil &&
// groupKey caseInsensitiveCompare:group==0))——激活组面板 shown（setGroupHidden:NO 内含提升+重发布），
// 其余面板 hidden。旧稿仅对组内面板 PipStackPushFront+setGroupHidden:NO（不隐藏他组），不符。
extern "C" void pip_set_active_group(const char *groupC) {
  if (groupC == nullptr || *groupC == '\0') return;
  NSString *group = [NSString stringWithUTF8String:groupC];  // [S] 0x84528
  PipRunOnMainSync(^{
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      g_pipActiveGroup = std::string(groupC);               // [S] 0x84620 objc_storeStrong→0xbc688
    }
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);            // [S] 0x8463c-0x84668
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      BOOL hidden = NO;                                     // [S] 0x84680 w23=0
      if ([ctl isRunningFlag] && group != nil) {            // [S] 0x846b0-0x846bc
        NSString *gk = [ctl groupKey];
        hidden = (gk != nil) ? ([gk caseInsensitiveCompare:group] != NSOrderedSame) : NO;  // [S] 0x846c4-0x84708
      }
      [ctl setGroupHidden:hidden];                          // [S] 0x8468c
    }
    return true;
  });
}
@@FRAG shell_begin_turn
// _pip_begin_turn@0x847f0（nil/空串早退）+ 块 0x848ec [pip25] [S] 逐条：stop latch ldaddal 1 →
// 锁内复制栈 → 组内面板（groupKey caseInsensitiveCompare==0）[ctl stop] + PipStackRemove（截尾）
// → 尾调 PipClearTargetDismissalsForGroup(group)。即 turn 开始=停掉该组全部面板并解除其粘性拒；
// 旧稿恢复显示+解冻截帧（与官方相反）形态，退役。
extern "C" void pip_begin_turn(const char *groupC) {
  if (groupC == nullptr || *groupC == '\0') return;
  NSString *group = [NSString stringWithUTF8String:groupC];  // [S] 0x84818
  PipRunOnMainSync(^{
    g_pipStopLatch.fetch_add(1);                            // [S] 0x84910-0x84918 ldaddal 1
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      locals = g_pipPanels;                                 // [S] 0x84928-0x84954
    }
    for (DroraPipController *ctl : locals) {
      NSString *gk = [ctl groupKey];
      if (gk == nil || [gk caseInsensitiveCompare:group] != NSOrderedSame) continue;  // [S] 0x84980-0x849c4
      [ctl stop];                                           // [S] 0x849cc
      PipStackRemove(ctl);                                  // [S] 0x849d4
    }
    PipClearTargetDismissalsForGroup(group);                // [S] 0x849dc-0x849e0 尾调
    return true;
  });
}
@@FRAG shell_task_completed
// _pip_task_completed@0x84abc（nil/空串早退；捕获 nsGroup + success@+0x28）+ 块 0x84bc0
// [pip25] [S] 逐条：锁内复制栈 → 组内 running 面板：success==0 → stop latch ldaddal 1 + [ctl stop]
// + PipStackRemove（整组拆除）；success!=0 → 未呈帧面板 → "PiP completion tore down a mirror that
// never presented a frame" + latch++ + stop + remove（拆除空镜子）；已呈帧面板 → 组==激活组则
// PipPromotePanel → [ctl showTaskCompletionBadge]（无参）。旧稿带参徽章变体+不拆除，不符。
extern "C" void pip_task_completed(const char *groupC, int32_t success) {
  if (groupC == nullptr || *groupC == '\0') return;
  NSString *group = [NSString stringWithUTF8String:groupC];  // [S] 0x84aec
  PipRunOnMainSync(^{
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);            // [S] 0x84bf4-0x84c1c
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      NSString *gk = [ctl groupKey];
      if (![ctl isRunningFlag] || gk == nil ||
          [gk caseInsensitiveCompare:group] != NSOrderedSame) continue;  // [S] 0x84c70-0x84cbc
      bool teardown = (success == 0);                       // [S] 0x84cc0-0x84cc4
      if (!teardown && ![ctl hasPresentedFrame]) {          // [S] 0x84ccc-0x84cd0
        PipLog("PiP completion tore down a mirror that never presented a frame");  // [S] 0xae554
        teardown = true;
      }
      if (teardown) {
        g_pipStopLatch.fetch_add(1);                        // [S] 0x84cfc ldaddal
        [ctl stop];
        PipStackRemove(ctl);
        continue;
      }
      if (!g_pipActiveGroup.empty() && caseInsensitiveEqual(std::string(groupC), g_pipActiveGroup))
        PipPromotePanel(ctl);                               // [S] 0x84cd4-0x84cec
      [ctl showTaskCompletionBadge];                        // [S] 0x84c48-0x84c4c（无参）
    }
    return true;
  });
}
@@FRAG shell_freeze_group
// _pip_freeze_group@0x84de0（nil/空串早退）+ 块 0x84edc [pip25] [S] 逐条：锁内复制栈 → 组内
// running 面板（groupKey caseInsensitiveCompare==0）→ [ctl freezeCapture]（置 +0xb51 冻结截帧，
// 面板不隐藏）。旧稿走 setGroupHidden:YES（orderOut 隐藏面板），不符。
extern "C" void pip_freeze_group(const char *groupC) {
  if (groupC == nullptr || *groupC == '\0') return;
  NSString *group = [NSString stringWithUTF8String:groupC];  // [S] 0x84e0c
  PipRunOnMainSync(^{
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);            // [S] 0x84f08-0x84f30
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      NSString *gk = [ctl groupKey];
      if (![ctl isRunningFlag] || gk == nil ||
          [gk caseInsensitiveCompare:group] != NSOrderedSame) continue;  // [S] 0x84f7c-0x84fc8
      [ctl freezeCapture];                                  // [S] 0x84fd0
    }
    return true;
  });
}
@@FRAG stop_all_panels
// [S] PipStopAllPanels(const char *reason)（0x833d0 [E] 逐条）：
// 主线程断言（desc [S] "PiP stop-all must run on main" 0xaed2e/0xb6218 + 签名串
// "void PipStopAllPanels(const char *)" 0xaed0a，行 1747/0x6d3——官方断言后坠入常规流）→ 锁内
// 复制栈+清栈+published bounds 表整体清（0xbc6f8-0xbc710 哈希桶链析构 [E]）→ 解锁 →
// 逐面板 [ctl stop]（0x834d0 直调）→ 栈非空才 [S] "PiP stack cleared (%zu panels, %s)"
// （0xaed4c；%s=reason 逐字——pip_stop/pip_set_enabled(off)/pip_dismiss/
// interaction test panel/legacy start/verified start 各调用点）。
static void PipStopAllPanels(const char *reason) {
  PIP_ASSERT_MAIN("void PipStopAllPanels(const char *)", 1747,
                  @"PiP stop-all must run on main");       // [S] 0x83554-0x835bc
  std::vector<DroraPipController *> locals;
  size_t n = 0;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
    n = locals.size();
    g_pipPublishedBounds.clear();
  }
  for (DroraPipController *ctl : locals) {
    [ctl stop];                                             // [E] 官方 0x834d0：逐面板同步 [ctl stop]
  }
  if (n > 0) PipLog("PiP stack cleared (%zu panels, %s)", n, reason);  // [E] 0x834f0 空栈不记
}
@@FRAG sck_resolve
static void PipSCKResolveSCWindow(uint32_t windowId, int32_t pid, const std::string &bundle,
                                  std::chrono::steady_clock::time_point deadline,
                                  __strong id *outWindow) {
  *outWindow = nil;
  // [pip25-batch25] 官方 ResolveVerifiedWindow 完成块 0x91e5c 逐条（Execute 内联，本仓经 ARC TU 桥承载）：
  //   [SCShareableContent getShareableContentExcludingDesktopWindows:NO onScreenWindowsOnly:NO
  //   completionHandler:]（Execute 0x91008：w2=0/w3=0）→ error nil → "none"（0xac80a）→
  //   "verified resolve callback wid=%u pid=%d error=%s windows=%lu" → 逐窗：windowID==wid →
  //   owningApplication 非空 → processID==pid → bundleIdentifier 非空且 caseInsensitiveCompare:
  //   bundleNs==Same（0x9201c）→ LivePidMatchesExpectedBundle（0x92044）→ retain 命中并 break →
  //   "verified resolve result wid=%u matched=%d"（单次，0x920a4）→ 锁内写结果+done=1+notify。
  //   等待方（0x9103c-0x9111c）：done 或至 worker deadline（1000ms 分片 wait）；超时置 done=1
  //   丢弃迟到回调。旧稿四处不符（[E] 锁定态对照实证）：excludingDesktopWindows:YES（窗数 300≠
  //   官方 317）、"(none)"、isEqualToString 大小写敏感（bundle 大写时官方 true 我方 false）、
  //   结果日志两次+超时自造日志、固定 2s 等待。
  auto wait = std::make_shared<VerifiedWindowWaitState>();
  NSString *bundleNs = !bundle.empty() ? [NSString stringWithUTF8String:bundle.c_str()] : nil;
  [SCShareableContent
      getShareableContentExcludingDesktopWindows:NO
                            onScreenWindowsOnly:NO
                              completionHandler:^(id content, NSError *err) {
    NSArray *windows = content != nil ? [content performSelector:@selector(windows)] : nil;
    PipLog("verified resolve callback wid=%u pid=%d error=%s windows=%lu", windowId, pid,
           err != nil ? [[err localizedDescription] UTF8String] : "none",
           (unsigned long)(windows != nil ? [windows count] : 0));
    id found = nil;
    for (id w in windows) {
      if ([(SCWindow *)w windowID] != windowId) continue;        // [S] 0x91fb0-0x91fbc
      id owner = [(SCWindow *)w owningApplication];              // [S] 0x91fc4
      if (owner == nil) continue;                                // [S] 0x91fd4
      if ([(SCRunningApplication *)owner processID] != pid) continue;  // [S] 0x91fdc-0x91fe8
      NSString *wbid = [(SCRunningApplication *)owner bundleIdentifier];  // [S] 0x91ff0
      if (wbid == nil) continue;                                 // [S] 0x92000
      if (bundleNs == nil ||
          [[(SCRunningApplication *)owner bundleIdentifier] caseInsensitiveCompare:bundleNs] != NSOrderedSame)
        continue;                                                // [S] 0x92008-0x92038
      NSRunningApplication *live = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
      NSString *liveBundle = (live != nil && ![live isTerminated]) ? [live bundleIdentifier] : nil;
      if (liveBundle == nil || [liveBundle caseInsensitiveCompare:bundleNs] != NSOrderedSame)
        continue;                                                // [S] 0x92044 LivePidMatchesExpectedBundle
      found = w;                                                 // [S] 0x92070-0x92078 objc_retain
      break;
    }
    PipLog("verified resolve result wid=%u matched=%d", windowId, found != nil ? 1 : 0);  // [S] 0x9209c
    {
      std::lock_guard<std::mutex> g(wait->mutex);
      wait->scWindow = found;
      wait->done = 1;
    }
    wait->cv.notify_all();
  }];
  std::unique_lock<std::mutex> lk(wait->mutex);
  while (!wait->done && std::chrono::steady_clock::now() < deadline) {  // [S] 0x91068-0x91078
    wait->cv.wait_until(lk, deadline);                           // [S] 0x91050 __do_timed_wait
  }
  if (wait->done) {                                              // [S] 0x910f0-0x91110
    *outWindow = wait->scWindow;
    wait->scWindow = nil;                                        // 所有权移交出参
  } else {
    wait->done = 1;                                              // [S] 0x91114-0x9111c 超时：标记，迟到回调结果丢弃
  }
}
'''

# ---------------------------------------------------------------- 片段装载
FRAG = {}


def _load_frags(raw):
    cur = None
    for line in raw.split("\n"):
        if line.startswith("@@FRAG "):
            cur = line[len("@@FRAG "):].strip()
            if cur in FRAG:
                raise SystemExit("pip25: 片段重名 " + cur)
            FRAG[cur] = []
        elif cur is not None:
            FRAG[cur].append(line)
    for k in FRAG:
        FRAG[k] = "\n".join(FRAG[k]).strip("\n") + "\n"


_load_frags(_FRAGS_RAW)
F = lambda name: FRAG[name]


def _esc(text):
    """生成器 CABI_ZONES（单引号 Python 串，\\n 转义行）明文编码：反斜杠/单引号/换行转义"""
    return text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n")


def _span_esc(name, start, end, new, sha1=None):
    """CABI_ZONES 区段替换：三段文本先经 _esc 编码再作锚"""
    _span(name, _esc(start), _esc(end), _esc(new), sha1)

E = ""  # 删除

# ================================================================ op 清单
# —— ① 共享头/全局门 ——
_exact("P25-01-header-pump-externs",
       r'''        'extern "C" bool pip_prepare_synthetic_pointer_down(double x, double y);\n'
''',
       r'''        'extern "C" bool pip_prepare_synthetic_pointer_down(double x, double y);\n'
''' + r'''        "// —— ghost TU AppKit 泵面（pip TU createPanelForVerifiedMode:/stop/PipStartLegacy/OnOK\n"
        "// 消费；官方 T 符号 0x5ce90/0x5d058/0x5d124，定义在 ghost_cursor.mm）——[pip25-batch25] ——\n"
        'extern "C" void ghost_ensure_nsapp(void);\n'
        'extern "C" void ghost_appkit_pump_acquire(void);\n'
        'extern "C" void ghost_appkit_pump_release(void);\n'
''')

_exact("P25-02-enabled-default-off",
       "static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功\n",
       "// [pip25-batch25] [S] 官方 0xbc671 位于 __DATA,__bss（零填充）→ 默认 0；全二进制唯一写点=\n"
       "// ___pip_set_enabled_block_invoke@0x852f0（strb）。读点五处（PipStartLegacy 块 0x90750 /\n"
       "// PipStartVerifiedAsync 0x85fa8 / CompositeAsync 0x870a0 / 测试面板块 0x88744 / OnOK 0x91438）\n"
       "// 均 `== 1` 才放行——旧稿「默认 true」致未 pipSetEnabled(true) 即可启动。\n"
       "static bool g_pipEnabled = false;   // [S] 0xbc671（__bss 零填充；见上）\n")

_exact("P25-03-stop-latch-atomic",
       "static uint8_t g_pipStopLatch = 0;\n",
       "// [pip25-batch25] [S] 官方对 0xbc6c0 的读写全为 LSE 原子（swpal/ldaddal/ldapr；Execute 在\n"
       "// libuv 线程读、主线程写）→ 声明改 atomic<uint8_t>（既有裸读/裸写点经隐式 load/store 生效）。\n"
       "static std::atomic<uint8_t> g_pipStopLatch{0};\n"
       "// [S] 官方 0xbc677：verified 启动在途字节（入队 CAS 0→1，Worker::Resolve 首调清 0）\n"
       "static std::atomic<uint8_t> g_pipVerifiedStartInFlight{0};\n")

_span("P25-04-load-touch-retire",
      "// ===== AppKit 泵线程（官方 PipRunOnMainSync 同构；官方在无主线程泵的 node 宿主里 verified\n",
      "static const bool g_pipAppKitTouchedMain = (PipTouchAppKitMainThread(), true);\n",
      F("load_touch_note"))

_exact("P25-05-assert-macro",
       "static int64_t PipSteadyNs() {\n"
       "  return (int64_t)std::chrono::steady_clock::now().time_since_epoch().count();\n"
       "}\n",
       "static int64_t PipSteadyNs() {\n"
       "  return (int64_t)std::chrono::steady_clock::now().time_since_epoch().count();\n"
       "}\n" + F("assert_macro"))

# —— ② 前向声明/自建助手退役 ——
_exact("P25-06-fwd-enqueue-retire",
       "static void PipEnqueueImageOnMain(DroraPipController *__strong ctl, CGImageRef img,\n"
       "                                  uint64_t generation);\n", E)
_exact("P25-07-fwd-identity-retire",
       "static bool PipWindowMatchesIdentity(uint32_t windowId, int32_t expectedPid,\n"
       "                                     const std::string &expectedBundle);\n", E)
_span("P25-08-identity-def-retire",
      "// [E] CG 身份复核：窗口存在 + ownerPID 匹配 + bundle 匹配（verified 逐帧复核同判据）\n"
      "static bool PipWindowMatchesIdentity(",
      "  CFRelease(list);\n  return found;\n}\n", E)
_span("P25-09-enqueue-on-main-retire",
      "// [S] enqueueImageForPresentation:generation:（符号 0x7f7082）：截帧后台 → 主线程投递，\n",
      "      [ctl stopOnUI];\n      PipStackRemove(ctl);\n    });\n  }\n}\n", E)
_span("P25-10-panel-content-view-retire",
      "// ===== 面板内容视图（NSEvent 泵拖拽宿主；官方无同名类——官方拖拽走事件 tap 增量，\n",
      "  [ctl beginPanelDragWithEvent:event];  // NSEvent 泵拖拽（官方同语义经 tap 增量）\n}\n@end\n",
      "// [pip25-batch25] 自建面板内容视图（NSEvent 泵拖拽宿主）退役：[S] 官方 createPanelForVerifiedMode:\n"
      "// 的 contentView=裸 NSView，点击/拖拽全经 ownership 事件 tap（handleInteractionEventType:）。\n")

# —— ③ ivar/声明面 ——
_exact("P25-11-ivar-sample-queue",
       "  dispatch_queue_t _pipFramesQueue;          // [S] \"dev.zcode.cua-helper.pip-frames\"（+0xd8）\n",
       "  dispatch_queue_t _sampleQueue;             // [S] 官方 ivar _sampleQueue：\"dev.zcode.cua-helper.pip-frames\"（+0xd8；init 急建）\n")
_exact("P25-12-ivar-legacy-started",
       "  std::atomic<int64_t> _lastCaptureScheduleTimeNs;// [E] +0x58：2s 调度限速\n",
       "  std::atomic<int64_t> _legacyCaptureStartedNs;     // [S] 官方 _legacyCaptureStartedNs +0x58：本轮截帧起始（2s 在飞停滞判据）\n")
_exact("P25-13-ivar-legacy-inflight",
       "  std::atomic<int> _captureInFlight;              // [E] +0x50：截帧 in-flight 门\n",
       "  std::atomic<uint8_t> _legacyCaptureInFlight;    // [S] 官方 _legacyCaptureInFlight +0x50（swpalb 字节门）\n")
_exact("P25-14-ivar-pending-presentations-retire",
       "  std::atomic<int> _pendingPresentations;         // [S] \"budget exhausted\" pending 计数\n", E)
_exact("P25-15-ivar-observing-pump-lease",
       "  BOOL _groupHidden;\n  BOOL _taskCompleted;\n",
       "  // [pip25-batch25] [S] 官方 +0xb50=_groupHidden / +0xb51=_taskCompleted 即上方 _hideRequested /\n"
       "  // _captureHidden 两原子槽（同址单槽，shouldCaptureLegacyFrame/noteDisplayLink* 同读）。下列两枚\n"
       "  // BOOL 仅余徽章域（showTaskCompletionBadge 族，交互监控域专员管辖）并写——生命周期路径\n"
       "  // （setGroupHidden:/freezeCapture/isGroupHiddenFlag/isTaskCompletedFlag）事实源=原子槽；\n"
       "  // 旧稿 setGroupHidden: 写 BOOL、isGroupHiddenFlag 读原子→恒 false 的双写路径随本批退役。\n"
       "  BOOL _groupHidden;\n"
       "  BOOL _taskCompleted;\n"
       "  uint8_t _observingScreenParameters;   // [S] 官方 +0xb29 _observingScreenParameters（createPanel 置/stop 清）\n"
       "  uint8_t _appKitPumpLease;             // [S] 官方 +0xb2a _appKitPumpLease（createPanel 取/stop 释放）\n")
_exact("P25-16-decl-startonui-unfreeze-buildpanel",
       "- (void)startOnUI;\n- (void)stopOnUI;\n- (void)freezeCapture;\n- (void)unfreezeCapture;\n"
       "- (BOOL)buildPanelOnUI:(int)width height:(int)height;\n",
       "- (void)stopOnUI;  // [pip25] 历史内部名，转发 stop（交互监控域调用面沿用）\n- (void)freezeCapture;\n")
_exact("P25-17-decl-present-frame-nsimage",
       "- (void)presentFrame:(CGImageRef)image;\n",
       "- (void)presentFrame:(NSImage *)image;  // [S] 官方形参 NSImage（0x80c40 objc_retain 对象）\n")
_exact("P25-18-decl-displaylink-helpers-retire",
       "- (BOOL)startDisplayLinkLocked;\n- (void)stopDisplayLinkLocked;\n- (void)stopVerifiedCaptureTimerLocked;\n",
       E)
_exact("P25-19-decl-note-queued-retire",
       "- (int)noteQueuedPresentation;\n- (void)notePresentationDrained;\n", E)
_exact("P25-20-decl-screenshot-pipeline-retire",
       "- (void)startVerifiedScreenshotPipeline;\n", E)
_exact("P25-21-groupkey-synthesize",
       "            expectedBundleId = _expectedBundleId;\n",
       "            expectedBundleId = _expectedBundleId, groupKey = _groupKey;\n")
_exact("P25-22-groupkey-dynamic-retire",
       "// 访问子为纯存取，行为与旧手写全同）；groupKey 保留 @dynamic+手写（getter nil→@\"\"\n"
       "// 为本仓 [E] 观察行为，见下）\n@dynamic groupKey;\n",
       "// 访问子为纯存取，行为与旧手写全同）。[pip25] [S] groupKey 改 @synthesize：官方\n"
       "// -[ZcPipController groupKey]=objc_getProperty(+0xbe0,atomic) / setGroupKey:=\n"
       "// objc_setProperty_atomic_copy（0x83204/0x83210）——未设组时 getter 返回 nil（非 @\"\"）。\n")
_exact("P25-23-groupkey-handwritten-accessors-retire",
       "- (NSString *)groupKey { return _groupKey == nil ? @\"\" : _groupKey; }\n"
       "- (void)setGroupKey:(NSString *)key {\n"
       "  _groupKey = [key copy];  // [shouwei20] ARC 强 ivar 存（释旧保新同构）\n"
       "}\n", E)

# —— ④ init / 助手退役 ——
_span("P25-24-init-ctor",
      "- (instancetype)initWithWindowId:(uint32_t)wid\n",
      "  return self;\n}\n", F("init"))
_span("P25-25-old-init-wrapper-retire",
      "// ===== [批次 pip-methods-final] 方法差集收零三件（官方 0x731a8/0x75b0c/0x7bd64）=====\n",
      "        dispatch_queue_create(\"dev.zcode.cua-helper.pip-input-ownership\", nullptr);\n  }\n  return self;\n}\n", E)
# [pip25 自纠] 首版此 span 止锚取到 notePresentationDrained，误吞其前的 8 个访问子
# （isRunningFlag/currentGeneration/acceptsGeneration:…hasPresentedFrameFlag）——构建仅出
# -Wincomplete-implementation 告警而 0 error（消息发送对已声明方法可编译，运行期才 unrecognized
# selector）。现拆为 displayLink 三助手 + 两 note* 计数器两段，并加应用后置条件门（见文末）。
_span("P25-26-displaylink-helpers-retire",
      "// [S] CVDisplayLink 启停（日志 0xae280 \"CVDisplayLink started wid=%u\" / 0xaeabb\n",
      "  PipLog(\"CVDisplayLink started wid=%u\", _windowId);  // [S]\n  return YES;\n}\n", E)
_span("P25-26a-stop-displaylink-helper-retire",
      "- (void)stopDisplayLinkLocked {\n",
      "    _displayLink = nullptr;\n  }\n}\n", E)
_span("P25-26c-stop-timer-helper-retire",
      "- (void)stopVerifiedCaptureTimerLocked {\n",
      "    self.verifiedTimer = NULL;\n  }\n}\n", E)
_exact("P25-26b-note-queued-retire",
       "- (int)noteQueuedPresentation { return _pendingPresentations.fetch_add(1) + 1; }\n"
       "- (void)notePresentationDrained { _pendingPresentations.fetch_sub(1); }\n", E)

# —— ⑤ 建板/采集链/呈现 ——
_span("P25-27-build-panel-retire",
      "// [S] -[ZcPipController startLegacyWithWindowId:width:height:] /\n",
      "  PipStackSetPublishedBounds(self, frame, true);\n  return YES;\n}\n", E)
_exact("P25-28-closetapped-retire",
       "- (void)closeTapped:(id)sender {\n"
       "  // [S] PipDismissPanel 路径（0x0aec12 符号 + 文案 0xaec67）：\n"
       "  // close 按钮 → per-target dismiss + 栈移除 + 停面\n"
       "  (void)sender;\n"
       "  PipDismissPanel(self);\n"
       "}\n", E)
_exact("P25-29-closetapped-decl-retire", "- (void)closeTapped:(id)sender;\n", E)
_span("P25-30-capture-chain",
      "// [S] -[ZcPipController presentFrame:]：帧 → 内容图。官方断言文案\n",
      "  PipLog(\"legacy capture released wid=%u\", _windowId);  // [S] 0xaeabb\n  _captureInFlight.store(0);\n}\n",
      F("capture_chain"))
_exact("P25-31-present-block-nsimage",
       "              if (!tornDown) [self presentFrame:img];\n", F("present_block"))
_exact("P25-32-hide-capture-assert",
       "- (void)hideCaptureUntilNextFrame {\n"
       "  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert 文案 [S]；日志代中止\n"
       "    PipLog(\"PiP capture hiding must run on the main thread\");\n"
       "    return;\n"
       "  }\n",
       "- (void)hideCaptureUntilNextFrame {\n"
       "  PIP_ASSERT_MAIN(\"-[DroraPipController hideCaptureUntilNextFrame]\", 5112,\n"
       "                  @\"PiP capture hiding must run on the main thread\");  // [S] 0x80b3c-0x80b90（行 0x13f8）\n")
_exact("P25-33-test-panel-create-panel",
       "  if (![self buildPanelOnUI:_width height:_height]) return NO;  // [I] 官方 createPanelForVerifiedMode:NO\n",
       "  if (![self createPanelForVerifiedMode:NO]) return NO;  // [S] 0x817a0 官方 createPanelForVerifiedMode:NO（pip25 编译强制适配：buildPanelOnUI:height: 退役）\n")
_exact("P25-34-test-panel-present-nsimage",
       "  CGImageRef img = PipRasterizeTestImage(testImage, [self width], [self height]);\n"
       "  if (img != nullptr) {\n"
       "    [self presentFrame:img];  // [S] 0x818b4（presentFrame 内 CGImageRelease）\n"
       "  } else {\n"
       "    PipLog(\"PiP interaction test panel image unavailable\");  // [I]\n"
       "  }\n",
       "  [self presentFrame:testImage];  // [S] 0x818b4 官方直塞 NSImage（pip25 编译强制适配：presentFrame: 形参=官方 NSImage 形）\n")

# —— ⑥ 分组显隐/几何/委托通知 ——
_span("P25-35-sync-geometry",
      "// [S] -[ZcPipController syncVerifiedGeometryToSourceBounds:]（0xf6d5f；日志 0xaded0/\n",
      "  PipStackSetPublishedBounds(self, [_panel frame], false);\n}\n", F("sync_geometry"))
_span("P25-36-group-visibility",
      "// [S] -[ZcPipController freezeCapture]（0xacf5f；文案 0xacf80/0xacfa4）：\n",
      "    PipPromotePanel(self);\n  }\n}\n", F("group_visibility"))
_exact("P25-37-layout-close-button",
       "- (void)layoutCloseButton {\n"
       "  if (_closeButton == nil || _panel == nil) return;\n"
       "  NSRect b = [[_panel contentView] bounds];\n"
       "  [_closeButton setFrame:NSMakeRect(b.size.width - 24, b.size.height - 24, 18, 18)];\n"
       "  if (_completionBadge != nil)\n"
       "    [_completionBadge setFrame:NSMakeRect(b.size.width - 42, 8, 34, 20)];\n"
       "}\n", F("layout_close_button"))
_span("P25-38-window-did",
      "- (void)windowDidMove:(NSNotification *)n {\n",
      "    [self refreshVerifiedCaptureSource];  // [E] 0x812e0\n}\n", F("window_did"))
_exact("P25-39-stack-push-assert",
       "  if (![NSThread isMainThread]) {  // [S] 0xaf067（官方 NSAssert；日志代中止）\n"
       "    PipLog(\"PiP stack push must run on main\");\n"
       "    PipLog(\"void PipStackPushFront(DroraPipController *__strong)\");  // [S] 0xaf035\n"
       "    // 签名串（官方 ZcPipController——Drora 改名=有意分歧）\n"
       "    return;\n"
       "  }\n",
       "  PIP_ASSERT_MAIN(\"void PipStackPushFront(DroraPipController *__strong)\", 1765,\n"
       "                  @\"PiP stack push must run on main\");  // [S] 0x88c9c-0x88cc4（行 0x6e5；断言后坠入常规流）\n")
_exact("P25-40-promote-assert",
       "  if (![NSThread isMainThread]) {\n"
       "    PipLog(\"PiP promotion must run on main\");  // [S] 0xb6118\n"
       "    PipLog(\"void PipPromotePanel(DroraPipController *__strong)\");  // [S] 0xaeb0a 签名串\n"
       "    return;\n"
       "  }\n",
       "  PIP_ASSERT_MAIN(\"void PipPromotePanel(DroraPipController *__strong)\", 1651,\n"
       "                  @\"PiP promotion must run on main\");  // [S] 0x75704-0x75730（行 0x673；断言后坠入常规流）\n")

# —— ⑦ 启停主链 ——
_span("P25-41-start-on-ui-retire",
      "- (void)startOnUI {\n",
      "  PipLog(\"pip_stop\");  // [S]\n}\n",
      "// [pip25-batch25] 旧 startOnUI（首帧同步 present+同步 displayLink 启动）与 stopOnUI 自建停面体\n"
      "// 退役：启动=startLegacyWithWindowId:/startWithVerifiedWindow…（官方形），停面唯一实现=stop。\n")
_span("P25-42-screenshot-pipeline-retire",
      "- (void)startVerifiedScreenshotPipeline {\n",
      "    [self startDisplayLinkLocked];\n  }\n}\n", E)
_span("P25-43-create-panel-official",
      "// [E] createPanelForVerifiedMode:（0x74984——verified 面板骨架；\"NSPanel created hidden\n",
      "           verifiedMode ? \"verified\" : \"legacy\");  // [S] 0xaceb5+0xaced4/0xacedd\n  return ok;\n}\n",
      F("create_panel"))
_span("P25-44-stop-official",
      "// [E] stop（0x82df4 反汇编逐条）：主线程断言 → PipLog(\"stop\")（0xae511 逐字）→ 世代自增\n",
      "  [self releaseVerifiedCaptureResourcesOffMain];\n}\n", F("stop"))
_span("P25-45-start-legacy-official",
      "// [E] startLegacyWithWindowId:width:height:（0x813d8 反汇编逐条）：主线程断言 → 身份\n",
      "  PipLog(\"CVDisplayLink started wid=%u\", wid);  // [S] 0xae280\n  return YES;\n}\n",
      F("start_legacy"))
_span("P25-46-start-verified-id-official",
      "// [E] startWithVerifiedWindowId:…（0x819a8）：主线程断言 → LivePidMatchesExpectedBundle\n",
      "  PipLog(\"identity-verified window-id capture started wid=%u pid=%d\", wid, pid);  // [S] 0xae368\n  return YES;\n}\n",
      F("verified_start_id"))
_exact("P25-47-start-verified-window-assert",
       "  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert 文案 [S]（0x8210c 签名串）；日志代中止\n"
       "    PipLog(\"PiP UI must start on the main thread\");\n"
       "    return NO;\n"
       "  }\n",
       "  PIP_ASSERT_MAIN(\n"
       "      \"-[DroraPipController startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:]\",\n"
       "      5323, @\"PiP UI must start on the main thread\");  // [S] 0x820f0-0x8213c（行 0x14cb）\n")
_exact("P25-48-refresh-capture-source-assert",
       "- (BOOL)refreshVerifiedCaptureSource {\n"
       "  if (![NSThread isMainThread]) {\n"
       "    PipLog(\"PiP capture source refresh must run on the main thread\");  // [S] 0xaddc9\n"
       "    return NO;\n"
       "  }\n",
       "- (BOOL)refreshVerifiedCaptureSource {\n"
       "  PIP_ASSERT_MAIN(\"-[DroraPipController refreshVerifiedCaptureSource]\", 4713,\n"
       "                  @\"PiP capture source refresh must run on the main thread\");  // [S] 0x7eb08（行 0x1269）\n")
_exact("P25-49-refresh-composite-assert",
       "- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid {\n"
       "  if (![NSThread isMainThread]) {\n"
       "    PipLog(\"PiP composite refresh must run on main\");  // [S] 0xade72\n"
       "    return NO;\n"
       "  }\n",
       "- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid {\n"
       "  PIP_ASSERT_MAIN(\"-[DroraPipController refreshVerifiedCompositeWindow:actualWindowId:]\", 4772,\n"
       "                  @\"PiP composite refresh must run on main\");  // [S] 0x7f0b0（行 0x12a4）\n")

# —— ⑧ 启动核心/栈助手 ——
_span("P25-50-start-legacy-core",
      "// legacy 可行性：windowId 存在于窗口列表即允许（[E] BAD wid → false；真实窗口 → true 开窗）\n",
      "  if (pipLegacyTestSessionLatch) g_pipTestPanelSession = false;  // [E] 0x908e4 段尾清零\n  return ok;\n}\n",
      "// [批次 pip-methods-final] 测试会话字节（官方 0xbc672 __DATA 全局，单一定义点；test-hooks 段引用）\n"
      "static bool g_pipTestPanelSession = false;  // [S] 0xbc672：置位 PipStartLegacy 0x90878/段尾清零 0x908e4\n"
      + F("pip_start_legacy"))
_span("P25-51-resolve-identity-retire",
      "// verified 身份解析（官方走 SCWindow；此处 CGWindowList+NSRunningApplication 等价身份三元组，\n",
      "  CFRelease(list);\n  return found;\n}\n", E)
_span("P25-52-stack-remove-keep-published-retire",
      "// [S] PipStackRemove（保留 published bounds——熔断/停面路径由 PipStackRemove 全清）\nstatic void PipStackRemoveUnlockedKeepPublished(",
      "    if (*it == ctl) { g_pipPanels.erase(it); return; }\n  }\n}\n", E)
_span("P25-53-stop-all-panels",
      "// [S] PipStopAllPanels(const char *reason)（0x833d0 [E] 逐条，批次 a2-pip-batch10）：\n",
      "  if (n > 0) PipLog(\"PiP stack cleared (%zu panels, %s)\", n, reason);  // [E] 0x834f0 空栈不记\n}\n",
      F("stop_all_panels"))

# —— ⑨ VerifiedPipStartWorker ——
_exact("P25-54-worker-members",
       "  bool gateOk_ = false;\n"
       "  bool dismissedByTarget_ = false;  // [E] per-target 粘性拒（OnOK 0x91480 日志门）\n"
       "  uint8_t stopLatchAtExecute_ = 0;  // [E] 0xbc6c0 捕获（OnOK generation 字段比对）\n"
       "  id scWindow_ = nil;  // worker 解析的 SCWindow（MRR：OnOK 消费后 release）\n"
       "  // [批次 c2-deep-batch12] verified 回取态（官方 +0xf0 位与 +0xe0 CGSize）\n"
       "  bool fallbackResolved_ = false;\n"
       "  int fallbackWidth_ = 0;\n"
       "  int fallbackHeight_ = 0;\n",
       "  id scWindow_ = nil;  // [S] 官方 +0xd8：worker 解析的 SCWindow（OnOK/OnError 消费后置 nil）\n"
       "  // [批次 c2-deep-batch12] verified 回取态（官方 +0xf0 位与 +0xe0 CGSize）\n"
       "  bool fallbackResolved_ = false;\n"
       "  CGSize fallbackSize_ = CGSizeMake(0, 0);  // [S] 官方 +0xe0：回取 live 窗尺寸\n")
_exact("P25-55-worker-resolve-inflight",
       "  void Resolve(bool ok) {\n"
       "    if ((settled_ & 1) == 0) settled_ = 1;\n"
       "    deferred_.Resolve(Napi::Boolean::New(Env(), ok));\n"
       "  }\n",
       "  void Resolve(bool ok) {\n"
       "    if ((settled_ & 1) == 0) {                           // [S] 0x92584-0x9259c：首调置闩\n"
       "      settled_ = 1;\n"
       "      g_pipVerifiedStartInFlight.store(0);                // [S] 0x92594 stlrb 0→0xbc677（在途字节清）\n"
       "    }\n"
       "    deferred_.Resolve(Napi::Boolean::New(Env(), ok));\n"
       "  }\n")
_span("P25-56-worker-execute-onok",
      "  void Execute() override {\n    // worker 线程只做纯 CG 门检查（enabled/dismissed/per-target/身份三元组），不触 AppKit；\n",
      "    Resolve(ok);\n  }\n  void OnError(const Napi::Error &e) override { Resolve(false); }\n",
      F("worker_exec") + F("worker_onok"))

# —— ⑩ NAPI 包装 ——
_span("P25-57-napi-pip-start",
      "Napi::Value PipStart(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, ok);  // [E] 成功 true / 失败 false\n}\n",
      F("shell_fwds") + F("napi_pip_start"))
_span("P25-58-napi-start-verified-sync-false",
      "Napi::Value PipStartVerified(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, ok);\n}\n", F("napi_start_verified"))
_span("P25-59-napi-verified-async",
      "Napi::Value PipStartVerifiedAsync(const Napi::CallbackInfo &info) {\n",
      "                                            \"\");\n  worker->Queue();\n  return worker->Promise();\n}\n",
      F("napi_verified_async"))
_span("P25-60-napi-composite-async",
      "Napi::Value PipStartVerifiedCompositeAsync(const Napi::CallbackInfo &info) {\n",
      "                                            group);\n  worker->Queue();\n  return worker->Promise();\n}\n",
      F("napi_composite_async"))
_span("P25-61-napi-stop-target",
      "Napi::Value PipStopTarget(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n",
      "// [pip25-batch25] [S] 官方 __Z13PipStopTarget 0x8bb64：argc<3 / typeof(argv[0..1]) != number /\n"
      "// typeof(argv[2]) != string → TypeError（逐字）；双数取整（fcvtzu/fcvtzs）→ _pip_stop_target → true。\n"
      "Napi::Value PipStopTarget(const Napi::CallbackInfo &info) {\n"
      "  Napi::Env env = info.Env();\n"
      "  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgString(info, 2)) {\n"
      "    Napi::TypeError::New(env, \"pipStopTarget requires windowId, pid, bundleId\")\n"
      "        .ThrowAsJavaScriptException();\n"
      "    return env.Undefined();\n"
      "  }\n"
      "  const std::string bundle = info[2].As<Napi::String>().Utf8Value();\n"
      "  pip_stop_target(info[0].As<Napi::Number>().Uint32Value(), info[1].As<Napi::Number>().Int32Value(),\n"
      "                  bundle.c_str());\n"
      "  return Napi::Boolean::New(env, true);\n"
      "}\n")
_span("P25-62-napi-set-enabled",
      "Napi::Value PipSetEnabled(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n", F("napi_set_enabled"))
_span("P25-63-napi-get-lead-target",
      "Napi::Value PipGetLeadTarget(const Napi::CallbackInfo &info) {\n",
      "  return o;  // [E] 键序 window_id,pid,bundle_id\n}\n", F("napi_lead_target"))
_span("P25-64-napi-active-group",
      "Napi::Value PipSetActiveGroup(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n", F("napi_active_group"))
_span("P25-65-napi-begin-turn",
      "Napi::Value PipBeginTurn(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n", F("napi_begin_turn"))
_span("P25-66-napi-task-completed",
      "Napi::Value PipTaskCompleted(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n", F("napi_task_completed"))
_span("P25-67-napi-freeze-group",
      "Napi::Value PipFreezeGroup(const Napi::CallbackInfo &info) {\n",
      "  return Napi::Boolean::New(env, true);\n}\n", F("napi_freeze_group"))

# —— ⑪ C-ABI 薄壳 ——
_span_esc("P25-68-shell-start",
      "// _pip_start@0x83310：官方 PipRunOnMainSync 栈块形（stp w0,w1,[sp,#0x20]+str w2\n",
      "    return PipStartPanel(windowId, windowId, 0, \"\", width, height, \"\", false);\n  });\n}\n",
      F("shell_start"))
_span_esc("P25-69-shell-stop-target",
      "// _pip_stop_target@0x84118（w0=wid/w1=pid/x2=bundle 串——0x8412c-0x84150 寄存器\n",
      "      PipLog(\"pip_stop_target wid=%u pid=%d stopped=%d\", wid, pid, (int)victims.size());\n    return true;\n  });\n}\n",
      F("shell_stop_target"))
_span_esc("P25-70-shell-set-active-group",
      "// _pip_set_active_group@0x844fc（x0=group 串，cbz+SSO 空门 0x84510-0x8451c；\n",
      "      PipStackPushFront(ctl);\n      [ctl setGroupHidden:NO];\n    }\n    return true;\n  });\n}\n",
      F("shell_set_active_group"))
_span_esc("P25-71-shell-begin-turn",
      "// _pip_begin_turn@0x847f0（x0=group；块体 0x849e0=PipClearTargetDismissalsForGroup\n",
      "    for (DroraPipController *ctl : locals) [ctl unfreezeCapture];\n    return true;\n  });\n}\n",
      F("shell_begin_turn"))
_span_esc("P25-72-shell-task-completed",
      "// _pip_task_completed@0x84abc（x0=group/w1=success——0x84ad0/0x84ae0 寄存器\n",
      "      [ctl showTaskCompletionBadge:(success != 0 ? YES : NO)];\n    return true;\n  });\n}\n",
      F("shell_task_completed"))
_span_esc("P25-73-shell-freeze-group",
      "// _pip_freeze_group@0x84de0（x0=group；块体 0x84edc=setGroupHidden:YES 栈位\n",
      "    for (DroraPipController *ctl : locals) [ctl setGroupHidden:YES];\n    return true;\n  });\n}\n",
      F("shell_freeze_group"))



# —— ⑫ 改名余留：官方 ivar 名 _sampleQueue（+0xd8）——verified 常驻流 tick 队列同槽 ——
_exact("P25-74-sample-queue-tick-queue",
       "      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _pipFramesQueue);  // [E] ldr x3,[+0xd8]\n",
       "      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _sampleQueue);  // [E] ldr x3,[+0xd8]\n")
_exact("P25-75-sample-queue-comment",
       "// _pipFramesQueue（+0xd8 串行帧队列——B1 P2 的「全局 UTILITY 队列」勘正：官方\n",
       "// _sampleQueue（+0xd8 串行帧队列——B1 P2 的「全局 UTILITY 队列」勘正：官方\n")

# —— ⑬ 退役余留清理（本批改动致其失去全部调用方的自建件）——
_exact("P25-76-fwd-run-capture-retire", "- (void)runWindowIdCaptureForGeneration:(uint64_t)gen;\n", E)
_span("P25-77-rasterize-test-image-retire",
      "static CGImageRef PipRasterizeTestImage(NSImage *img, int w, int h) {\n",
      "  CGContextRelease(ctx);\n  return cg;\n}\n", E)
_exact("P25-78-fwd-distributed-frame-note-retire",
       "static void PipPostDistributedFrameNote(DroraPipController *ctl);\n", E)
_span("P25-79-distributed-frame-note-retire",
      "static void PipPostDistributedFrameNote(DroraPipController *ctl) {\n",
      "      postNotificationName:@\"dev.zcode.cua-helper.pip-frames\"\n"
      "                    object:nil\n                  userInfo:nil\n        deliverImmediately:YES];\n}\n", E)
_exact("P25-80-generation-counter-retire", "static uint64_t g_pipGenerationCounter = 0;\n", E)
_exact("P25-81-generation-counter-comment-a",
       "// 置位于类扩展之后全局区（控制器方法体与 NAPI 面双向可见——同 g_pipGenerationCounter）\n",
       "// 置位于类扩展之后全局区（控制器方法体与 NAPI 面双向可见）\n")
_exact("P25-82-generation-counter-comment-b",
       "// g_pipMutex/g_pipPanels/g_pipTargetDismissals/g_pipPublishedBounds/\n"
       "// g_pipGenerationCounter/g_pipOwnershipQueryUnhealthy 已前移至控制器类扩展之后——\n",
       "// g_pipMutex/g_pipPanels/g_pipTargetDismissals/g_pipPublishedBounds/\n"
       "// g_pipOwnershipQueryUnhealthy 已前移至控制器类扩展之后——\n")

# —— ⑭ SCK 解析桥（VerifiedPipStartWorker::Execute 内联段 ResolveVerifiedWindow 块 0x91e5c；ARC TU 承载）——
_exact("P25-83-sck-resolve-bridge-macro",
       "#define PipSCKResolveSCWindow(windowId, pid, bundle, outWindow) \\\n"
       "  ((void (*)(uint32_t, int32_t, const std::string &, __strong id *)) \\\n"
       "   _dengdai_waitstate_bridge[1])((windowId), (pid), (bundle), (outWindow))\n",
       "#define PipSCKResolveSCWindow(windowId, pid, bundle, deadline, outWindow) \\\n"
       "  ((void (*)(uint32_t, int32_t, const std::string &, std::chrono::steady_clock::time_point, __strong id *)) \\\n"
       "   _dengdai_waitstate_bridge[1])((windowId), (pid), (bundle), (deadline), (outWindow))\n")
_span("P25-84-sck-resolve-helper-official",
      "static void PipSCKResolveSCWindow(uint32_t windowId, int32_t pid, const std::string &bundle,\n"
      "                                  __strong id *outWindow) {\n",
      "  *outWindow = wait->scWindow;\n  wait->scWindow = nil;  // 所有权移交出参（调用方 OnOK release）\n}\n",
      F("sck_resolve"))

# ---------------------------------------------------------------- span 区段 sha1（基线指纹）
# 各 span op 的旧区段 sha1：并行域先合入致区段内容变化时 --check 退出 2，需按证据重对位后再应用。
# 维护：锚全中时 `python3 pip25-batch25.py <generate-mac-rebuilt.py> --print-hashes` 重出本表。
SPAN_SHA1 = {
    "P25-04-load-touch-retire": "0ef6fe51db6e9426db8fc6d1a59d9b00c07f701f",
    "P25-08-identity-def-retire": "923dd4eb0ba46400052b4ba39262703589f64de9",
    "P25-09-enqueue-on-main-retire": "b2ad15f123c4d43daab28c8b847368864ba460a5",
    "P25-10-panel-content-view-retire": "e54cdbc8d5bf345c1ad838cbc733d2b831f0bd3a",
    "P25-24-init-ctor": "012bf7445ba5c4939db20a167f423ab149daea92",
    "P25-25-old-init-wrapper-retire": "3cbf1f4a0367d7e2ff3d60e61598d49b4420e5fa",
    "P25-26-displaylink-helpers-retire": "4382b5bba5ba6eef7e68e67096d7df40b7c2b771",
    "P25-26a-stop-displaylink-helper-retire": "edd5c88b9f5e7cad1ef1dad27cf769bccff206d1",
    "P25-26c-stop-timer-helper-retire": "594701e9a03e5d9d477c889871220cc998925973",
    "P25-27-build-panel-retire": "4de6f74dcd2cbad5d0ba700d9c832fcaf38a0d85",
    "P25-30-capture-chain": "fc1588864b91e9d12c45fda6e492a7bad03c71ca",
    "P25-35-sync-geometry": "a1e16e76c885d7cbede3f0d6438c1f742c5dc4e2",
    "P25-36-group-visibility": "19a7d4495b3b17df6124c6ae3eb0af92bb4c8c0f",
    "P25-38-window-did": "9bef71292d19e40417d9aeaca458eb405090ebdb",
    "P25-41-start-on-ui-retire": "5cf605707b0c4501fd4275553c94314f9edea112",
    "P25-42-screenshot-pipeline-retire": "7d367e645aae52096097cd1955120c41d86483cf",
    "P25-43-create-panel-official": "1f029300e00755bf41ffd823bc027ddff1451739",
    "P25-44-stop-official": "1efab0a67c67fbe6103aa9f2016c5039288e1154",
    "P25-45-start-legacy-official": "421f1160f4be34547744f88569a78e4e2aa4b654",
    "P25-46-start-verified-id-official": "884a4528aeb9d259c5b9ea5db2fc936c38ffb76a",
    "P25-50-start-legacy-core": "f6c15c1d046bdf5557160dc41044b92365a79e43",
    "P25-51-resolve-identity-retire": "9d7724d613516753d5fdc4ea1de1c43bbcfb01cc",
    "P25-52-stack-remove-keep-published-retire": "262544192f989e8eaec61295d2dd97ffbd71e8bd",
    "P25-53-stop-all-panels": "cc59bd0d5f6323dca94c2ff4d94d088be7334733",
    "P25-56-worker-execute-onok": "bd31b5ba6344260aec4a9704e192b09710be2090",
    "P25-57-napi-pip-start": "4e91056c6797fd30aadc6eb5fad5a6e2faa2f957",
    "P25-58-napi-start-verified-sync-false": "3330f0aef78600a2a546567a67a95bf140e1f8ad",
    "P25-59-napi-verified-async": "cec30da0e5dca4513920a32db734784975021279",
    "P25-60-napi-composite-async": "79cd3c7e3be6135fe80bd3c4e64348776b2d3f7b",
    "P25-61-napi-stop-target": "604852591e5ad1071aa098c64bb5a5fb75d7b9ce",
    "P25-62-napi-set-enabled": "7e46d6311f180d9f17f0ed05ac99632fccd04832",
    "P25-63-napi-get-lead-target": "58560ff90d17e5623508f73f9dd7ae04be327613",
    "P25-64-napi-active-group": "324575034b8584cbd90b8121ffd36c2ca720af2d",
    "P25-65-napi-begin-turn": "b6e4902ccbba1cae178c5392ba0f92ed2abdbebb",
    "P25-66-napi-task-completed": "691b4c047afea46ca03aeac9b54aea99f43c3625",
    "P25-67-napi-freeze-group": "781486d0e2ed4c65919f39d2979c0b409f63064e",
    "P25-68-shell-start": "3a1eff4d058ae8812c109b46dc9a2ac296c640c3",
    "P25-69-shell-stop-target": "c4b04cd3e254d97e76258e8c5249e257bc333823",
    "P25-70-shell-set-active-group": "0436140c511539c7c9abb09e6e9a7c914129578e",
    "P25-71-shell-begin-turn": "33dc2048e3472423cb3486f3fae6a4d1b1a0b04d",
    "P25-72-shell-task-completed": "e13d6d6e2e2e9b9083348a86378f5279dee11146",
    "P25-73-shell-freeze-group": "6e638085370d10e3054976b5e3ce4d9fe66a4016",
    "P25-77-rasterize-test-image-retire": "a4d10710b8cfd3c2f452b442e64df3329b4ee785",
    "P25-79-distributed-frame-note-retire": "090e7500dde39c323b9beeea59dfd3d3d6beb4c1",
    "P25-84-sck-resolve-helper-official": "8ba01fa58fd5bfe6bb09f779ebfad801ba8478cf",
}
for _i, _op in enumerate(OPS):
    if _op[0] == "span":
        _OPS_NEW = list(_op)
        _OPS_NEW[6] = SPAN_SHA1.get(_op[1])
        OPS[_i] = tuple(_OPS_NEW)

# ---------------------------------------------------------------- 引擎
class AnchorError(Exception):
    pass


def _locate(src, op):
    kind, name, a, b, new, want, sha1 = op
    if kind == "exact":
        n = src.count(a)
        if n != want:
            raise AnchorError("%s: 锚命中 %d 次（需 %d）" % (name, n, want))
        return a
    n = src.count(a)
    if n != 1:
        raise AnchorError("%s: 起锚命中 %d 次（需 1）" % (name, n))
    i = src.index(a)
    j = src.find(b, i + len(a))
    if j < 0:
        raise AnchorError("%s: 止锚缺失（起锚之后未找到）" % name)
    old = src[i:j + len(b)]
    if sha1 and hashlib.sha1(old.encode("utf-8")).hexdigest() != sha1:
        raise AnchorError("%s: 旧区段 sha1 不符（基线已变，需按证据重对位）" % name)
    return old


def _strip_comments(src):
    """粗略去注释（逐行 // 到行尾 + 跨行 /* */），供退役标识残留检查用"""
    out = []
    in_block = False
    for line in src.split("\n"):
        if in_block:
            e = line.find("*/")
            if e < 0:
                continue
            line = line[e + 2:]
            in_block = False
        res = []
        i = 0
        n = len(line)
        while i < n:
            if line.startswith("/*", i):
                e = line.find("*/", i + 2)
                if e < 0:
                    in_block = True
                    i = n
                else:
                    i = e + 2
            elif line.startswith("//", i):
                break
            elif line[i] in "\"'":
                q = line[i]
                j = i + 1
                while j < n and line[j] != q:
                    j += 2 if line[j] == "\\" else 1
                res.append(line[i:j + 1])
                i = j + 1
            else:
                res.append(line[i])
                i += 1
        out.append("".join(res))
    return "\n".join(out)


def _apply(src, op):
    kind, name, a, b, new, want, sha1 = op
    old = _locate(src, op)
    if kind == "exact":
        return src.replace(old, new)
    return src.replace(old, new, 1)


def main():
    args = sys.argv[1:]
    check = "--check" in args
    print_hashes = "--print-hashes" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pip25-batch25.py <generate-mac-rebuilt.py> [--check|--print-hashes]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print("[pip25-batch25] 已应用（%s 在位）" % SENTINEL_MARKER)
        return 0 if (check or print_hashes) else 3
    if print_hashes:
        for op in OPS:
            if op[0] == "span":
                old = _locate(src, op[:6] + (None,))  # 重出指纹时不比对旧 sha1
                print('    _span_sha("%s", "%s"),' % (op[1], hashlib.sha1(old.encode("utf-8")).hexdigest()))
        return 0
    bad = []
    for op in OPS:
        try:
            _locate(src, op)
        except AnchorError as e:
            bad.append(str(e))
    if bad:
        print("[pip25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    # —— 应用后置条件门：在内存副本上模拟整批应用，校验关键定义仍在位 / 退役标识已清零 ——
    sim = src
    for op in OPS:
        sim = _apply(sim, op)
    post_bad = []
    for label, text in POST_PRESENT:
        if text not in sim:
            post_bad.append("应用后缺失：%s" % label)
    code_only = _strip_comments(sim)  # 残留检查只看代码（注释里的历史说明允许提及退役名）
    for label, text in POST_ABSENT:
        hit = re.search(text[3:], code_only) if text.startswith("re:") else (text in code_only)
        if hit:
            post_bad.append("应用后残留：%s" % label)
    if post_bad:
        print("[pip25-batch25] 应用后置条件失败：\n  " + "\n  ".join(post_bad))
        return 2
    if check:
        names = {}
        for op in OPS:
            names[op[1]] = names.get(op[1], 0) + 1
        dup = [k for k, v in names.items() if v > 1]
        if dup:
            print("[pip25-batch25] op 名重复：" + ", ".join(dup))
            return 2
        print("[pip25-batch25] --check 通过（%d 锚全部命中且 sha1 相符；模拟应用后置条件 %d 项通过，未写入）"
              % (len(OPS), len(POST_PRESENT) + len(POST_ABSENT)))
        return 0
    src = sim  # 即上面已通过后置条件门的模拟结果（逐 op 顺序与打印一致）
    for op in OPS:
        print("[pip25-batch25] 应用 " + op[1])
    if not src.endswith("\n"):
        src += "\n"
    src += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(src)
    print("[pip25-batch25] 应用完成：%d op → %s" % (len(OPS), path))
    return 0


# ---------------------------------------------------------------- 应用后置条件（模拟应用后校验）
POST_PRESENT = [
    ("访问子 isRunningFlag", "- (BOOL)isRunningFlag { return _running; }\n"),
    ("访问子 currentGeneration", "- (uint64_t)currentGeneration { return _generation; }"),
    ("访问子 acceptsGeneration:", "- (BOOL)acceptsGeneration:(uint64_t)gen { return _running && _generation == gen; }"),
    ("访问子 verifiedFlag", "- (BOOL)verifiedFlag { return _verified; }\n"),
    ("访问子 isPanelDragActive", "- (BOOL)isPanelDragActive { return _panelDragActive.load() != 0; }"),
    ("访问子 hasPresentedFrameFlag", "- (BOOL)hasPresentedFrameFlag { return _hasPresentedFrame; }\n"),
    ("访问子 groupKeyOfPanel", "- (NSString *)groupKeyOfPanel {"),
    ("访问子 expectedBundleIdOfPanel", "- (NSString *)expectedBundleIdOfPanel {"),
    ("requestHideForGeneration:", "- (void)requestHideForGeneration:(uint64_t)gen {\n"),
    ("hideCaptureUntilNextFrame", "- (void)hideCaptureUntilNextFrame {\n"),
    ("enqueueImageForPresentation:generation:", "- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen {"),
    ("schedulePendingPresentationForGeneration:", "- (void)schedulePendingPresentationForGeneration:(uint64_t)gen {"),
    ("startVerifiedPersistentStream", "- (BOOL)startVerifiedPersistentStream {\n"),
    ("refreshVerifiedCaptureSource", "- (BOOL)refreshVerifiedCaptureSource {\n"),
    ("refreshVerifiedCompositeWindow", "- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid {\n"),
    ("releaseVerifiedCaptureResourcesOffMain", "- (void)releaseVerifiedCaptureResourcesOffMain {\n"),
    ("startInteractionMonitor（交互监控域）", "- (void)startInteractionMonitor {\n"),
    ("PipDismissPanel", "static void PipDismissPanel(DroraPipController *ctl) {\n"),
    ("PipPromotePanel", "static void PipPromotePanel(DroraPipController *ctl) {"),
    ("PipStopAllPanels", "static void PipStopAllPanels(const char *reason) {\n"),
    ("PipStartLegacy", "static bool PipStartLegacy(uint32_t wid, int width, int height) {"),
    ("RegisterPip", "void RegisterPip(Napi::Object exports) {"),
    ("pip_set_enabled", "extern \"C\" void pip_set_enabled(int32_t v) {"),
    ("pip_get_lead_target", "extern \"C\" bool pip_get_lead_target("),
    ("PipSCKResolveSCWindow（deadline 形）",
     "std::chrono::steady_clock::time_point deadline,\n                                  __strong id *outWindow) {"),
]
POST_ABSENT = [
    ("PipStartPanel(", "PipStartPanel("),
    ("PipLegacyWindowExists", "PipLegacyWindowExists"),
    ("PipResolveVerifiedIdentity", "PipResolveVerifiedIdentity"),
    ("PipEnqueueImageOnMain", "PipEnqueueImageOnMain"),
    ("PipWindowMatchesIdentity", "PipWindowMatchesIdentity"),
    ("g_pipMainInFlight", "g_pipMainInFlight"),
    ("DroraPipPanelContentView", "DroraPipPanelContentView"),
    ("initWithWindowId:", "initWithWindowId:"),
    ("buildPanelOnUI:", "buildPanelOnUI:"),
    ("closeTapped", "closeTapped"),
    ("startDisplayLinkLocked", "startDisplayLinkLocked"),
    ("stopDisplayLinkLocked", "stopDisplayLinkLocked"),
    ("stopVerifiedCaptureTimerLocked", "stopVerifiedCaptureTimerLocked"),
    ("startVerifiedScreenshotPipeline", "startVerifiedScreenshotPipeline"),
    ("unfreezeCapture", "unfreezeCapture"),
    ("PipTouchAppKitMainThread", "PipTouchAppKitMainThread"),
    ("_pipFramesQueue", "_pipFramesQueue"),
    ("_pendingPresentations", "_pendingPresentations"),
    ("_lastCaptureScheduleTimeNs", "_lastCaptureScheduleTimeNs"),
    ("旧 _captureInFlight（已更名 _legacyCaptureInFlight）", r"re:_captureInFlight(?!Ticks)"),
    ("PipStackRemoveUnlockedKeepPublished", "PipStackRemoveUnlockedKeepPublished"),
    ("PipRasterizeTestImage", "PipRasterizeTestImage"),
    ("PipPostDistributedFrameNote", "PipPostDistributedFrameNote"),
    ("g_pipGenerationCounter", "g_pipGenerationCounter"),
]


if __name__ == "__main__":
    sys.exit(main())
