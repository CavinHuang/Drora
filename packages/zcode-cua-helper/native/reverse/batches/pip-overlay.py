#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PiP 画窗域补丁（批次3）：5f PiP 控制面从恒 false/true 桩 → NSWindow 无边框置顶 overlay 真渲染。

整合工程师串行合入用：读 generate-mac-rebuilt.py → 对每个锚 assert 旧文本存在且唯一 →
逐点替换/插入 → 写回。assert 失败即非零退出并打印锚名，不做部分写入。

修改点：
  A1 include 区补 AppKit umbrella（NSPanel/NSImageView/NSBezierPath 等）
  A2 5b 段 Mac_pipIsRunning/Mac_pipStackCount 换真状态（前向声明 5f 段状态函数）
  A3 5f 段整体替换（ObjC 四类 + 泵线程 + 面板栈状态机 + 18 个 Napi 函数实现）

证据等级注释随代码内嵌（[S]=官方二进制 strings/符号逐字；[E]=2026-11-20 双 addon 探针实测；
[I]=按证据族推断）。对照清单见同目录 pip-overlay.md。
"""
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.join(HERE, "..", "generate-mac-rebuilt.py")

ANCHOR_5F_START = "// —— 5f PiP 控制面（[E] 未激活环境全返回形状；窗口 UI=官方 ZcPip 类真机形态）——"
ANCHOR_5G_START = "// —— 5g ghost 状态机（[E] 全部转移实测；视觉层=真机 P6）——"

OLD_5B = """Napi::Value Mac_pipIsRunning(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_pipStackCount(const Napi::CallbackInfo &info) {
  return Napi::Number::New(info.Env(), 0);
}
"""

NEW_5B = """// [E] 2026-11-20 PiP 实现化：Mac_pipIsRunning/Mac_pipStackCount 整体挪至 5f PiP 段
//（ObjC @interface/@implementation 不能出现在匿名 namespace 内，而这两个函数需要
// 访问 5f 段全局作用域的面板栈状态函数；仅前向声明会因作用域不同产生未定义内部符号，
// node-2026-11-20-120457.ips 崩溃实证）——
"""


def die(anchor):
    sys.stderr.write("ANCHOR-FAIL: %s\n" % anchor)
    sys.exit(1)


def main():
    text = io.open(GEN, encoding="utf-8").read()

    # A1 include 区补 AppKit umbrella
    old_inc = "#import <AppKit/NSEvent.h>"
    if text.count(old_inc) != 1:
        die("A1-appkit-umbrella")
    text = text.replace(old_inc,
        "#import <AppKit/AppKit.h>  // PiP 段 ObjC 类（NSPanel/NSImageView/NSBezierPath）\n"
        "#include <pthread.h>  // pthread_main_np（PiP 主线程判定）\n"
        "#include <atomic>  // PiP 帧投递限流计数\n"
        "#import <AppKit/NSEvent.h>", 1)

    # A2 5b 段状态函数转发
    if text.count(OLD_5B) != 1:
        die("A2-pip-5b-state-forward")
    text = text.replace(OLD_5B, NEW_5B, 1)

    # A3 5f 段整体替换（起锚→5g 锚前）
    i = text.find(ANCHOR_5F_START)
    if i < 0:
        die("A3-5f-start")
    j = text.find(ANCHOR_5G_START)
    if j <= i:
        die("A3-5g-start")
    text = text[:i] + NEW_5F + text[j:]

    io.open(GEN, "w", encoding="utf-8").write(text)
    print("pip-overlay patch applied: A1+A2+A3 OK")


NEW_5F = r"""}  // namespace —— 5f PiP 段放匿名 namespace 外（ObjC @interface/@implementation 不能出现在 namespace 内；
// static 函数/变量在全局作用域同样内部链接，语义不变；对 namespace 内辅助 PromiseBool/IsArg* 的
// 引用经无名 namespace 的隐式 using 直达）——
// —— 5f PiP 控制面（2026-11-20 实现化：NSWindow 无边框置顶 overlay 真渲染，替换恒 false/true 桩）——
// 官方形态来源：
// [S] 二进制符号/strings：ObjC 类 ZcPipController/ZcPipImageView/ZcPipCloseButtonView/
//     ZcPipCompletionBadgeView（_OBJC_CLASS_$_ 族）；内部函数 PipPromotePanel/PipDismissPanel/
//     PipStopAllPanels/PipStackPushFront/PipStackContains/PipStackRemove/PipStackCount/
//     PipGroupIsActive/PipTargetKey/PipIsTargetDismissed/PipClearTargetDismissalsForGroup/
//     PipFindPanelForVerifiedPresentation/PipRunOnMainSync/PipStartLegacy/
//     VerifiedPipStartWorker(Napi AsyncWorker)；ivar _panel/_imageView/_closeButton/
//     _completionBadge/_windowId/_actualWindowId/_expectedPid/_expectedBundleId/_width/_height/
//     _running/_groupKey/_groupHidden/_taskCompleted/_hasPresentedFrame/_frameTimer/
//     _consecutiveCaptureFailures/_generation；日志串 pip_start wid=%u verified=0 replacing=%zu /
//     pip_stop_target wid=%u pid=%d stopped=%d / pip_set_enabled(off) / pip_dismiss / pip_stop /
//     verified pip presentation dismissed; skipping。
// [E] 2026-11-20 官方 addon node 直调行为矩阵（探针记录见 batches/pip-overlay.md）：
//     enabled 默认 true；dismissed 进程级粘性；legacy start 对存在窗口 true/BAD wid false；
//     async 系恒 Promise（垃圾参 resolve false）；身份不匹配 resolve false；stopTarget 命中
//     verified 面板即关、legacy 面板(pid=0)不命中也不关；同窗重复 start 替换不叠层；
//     setEnabled(false) 关全部面板；dismiss 后 start 全拒、clearDismissed 恢复。
// [I] 无 strings 证据的视觉细节（层级值/初始位置/圆角/帧率/停面阈值），按 PiP 覆盖层惯例推断，P6 复核。

// ===== AppKit 泵线程（官方 PipRunOnMainSync 同构；官方在无主线程泵的 node 宿主里 verified
// 同步路径恒 false，本实现用专用串行队列摆脱宿主 runloop 依赖）=====
// 主线程 boot：addon dlopen（node require）发生在宿主主线程，此处先触达 NSApplication，
// 把 AppKit 状态初始化绑定到主线程（[NSApp run] 路径的 NSUpdateCycleInitialize 主线程断言，
// node-2026-11-20-120700.ips SIGTRAP 实证）；非主线程加载则跳过（异常宿主，泵路径自兜底）。
static void PipTouchAppKitMainThread() {
  if (pthread_main_np() != 1) return;
  NSApplication *app = [NSApplication sharedApplication];
  [app setActivationPolicy:NSApplicationActivationPolicyProhibited];  // 无 Dock 抢占
}
static const bool g_pipAppKitTouchedMain = (PipTouchAppKitMainThread(), true);
// [S] 官方 _appkitPumpLease 同构：NSWindow 的 frame/内容向 window server 提交是惰性的
// （依赖 runloop observer），无泵宿主里 orderFront 后窗口停在 0x0/onscreen=false
// （2026-11-20 CGWindowList 实证：wid 有值但 bounds 0x0）。主线程短泵一拍 + updateWindows
// 强制落地；全部调用点均在宿主主线程（JS 线程），updateWindows 的主线程断言安全。
static void PipPumpMainTick() {
  NSApplication *app = [NSApplication sharedApplication];
  if (app == nil) return;
  @try {
    NSDate *past = [NSDate distantPast];
    for (int i = 0; i < 8; i++) {
      NSEvent *e = [app nextEventMatchingMask:NSEventMaskAny untilDate:past
                                      inMode:NSDefaultRunLoopMode dequeue:YES];
      if (e == nil) break;
      [app sendEvent:e];
    }
    [app updateWindows];
  } @catch (id e) { /* 短泵失败不致命：窗口可能仍惰性提交 */ }
}

// [S] PipRunOnMainSync 同名语义：同步跑到宿主主队列取 bool。NSWindow 只能主线程实例化
// （"NSWindow should only be instantiated on the main thread!" 断言，2026-11-20 实证），而
// node 宿主主线程不 drain 主队列 → 2s 超时返回 false——与官方 [E] node 直调 verified 同步版
// 恒 false 同构（官方 uint64_t deadline 参数即此超时）；Electron 等有泵宿主则真执行。
static bool PipRunOnMainSync(bool (^block)(void)) {
  if (pthread_main_np() == 1) return block();  // 已在宿主主线程（JS 调用线程）直接执行
  dispatch_group_t grp = dispatch_group_create();
  dispatch_group_enter(grp);
  __block bool ok = false;
  dispatch_async(dispatch_get_main_queue(), ^{
    @try { ok = block(); } @catch (id e) { ok = false; }
    dispatch_group_leave(grp);
  });
  if (dispatch_group_wait(grp, dispatch_time(DISPATCH_TIME_NOW, (int64_t)2 * NSEC_PER_SEC)) != 0)
    return false;  // 无泵宿主：主队列死信（block 迟到执行的读写竞争可容忍，结果已丢弃）
  return ok;
}

// ===== ObjC 视图（[S] 类名/ivar/选择器逐字对齐官方符号表）=====
// [S] ZcPipImageView 仅 hitTest: 一个实例方法——图区点击透传，交互只走 closeButton
@interface ZcPipImageView : NSImageView
@end
@implementation ZcPipImageView
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }
@end

// [S] ZcPipCloseButtonView：initWithFrame:/setHover:/drawRect:/hitTest: 四方法 + _hover ivar。
// 右上角悬停高亮圆形关闭按钮；点击走 PipDismissPanel 路径（per-target dismiss）。
@interface ZcPipCloseButtonView : NSView {
  BOOL _hover;  // [S] _OBJC_IVAR_$_ZcPipCloseButtonView._hover
}
@property (nonatomic, assign) id target;    // NSView 非 NSControl，自管 target/action
@property (nonatomic, assign) SEL action;
@end
@implementation ZcPipCloseButtonView
@synthesize target = _target, action = _action;
- (instancetype)initWithFrame:(NSRect)frameRect {
  self = [super initWithFrame:frameRect];
  if (self) { _hover = NO; }
  return self;
}
- (BOOL)acceptsFirstResponder { return YES; }
- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea *ta in [self trackingAreas]) [self removeTrackingArea:ta];
  NSTrackingArea *area = [[NSTrackingArea alloc]
      initWithRect:[self bounds]
           options:NSTrackingMouseEnteredAndExited | NSTrackingActiveInActiveApp
             owner:self userInfo:nil];
  [self addTrackingArea:area];
  [area release];
}
- (void)setHover:(BOOL)hover {  // [S] -[ZcPipCloseButtonView setHover:]
  _hover = hover;
  [self setNeedsDisplay:YES];
}
- (void)mouseEntered:(NSEvent *)event { (void)event; [self setHover:YES]; }
- (void)mouseExited:(NSEvent *)event { (void)event; [self setHover:NO]; }
- (NSView *)hitTest:(NSPoint)point {  // [S] hitTest:：圆外点击透传
  NSRect b = [self bounds];
  double dx = point.x - NSMidX(b), dy = point.y - NSMidY(b);
  if (sqrt(dx * dx + dy * dy) > MIN(b.size.width, b.size.height) / 2.0) return nil;
  return self;
}
- (void)drawRect:(NSRect)dirtyRect {  // [S] drawRect:：半透明圆形 × 按钮
  (void)dirtyRect;
  NSRect b = NSInsetRect([self bounds], 1, 1);
  NSBezierPath *circle = [NSBezierPath bezierPathWithOvalInRect:b];
  [[NSColor colorWithCalibratedWhite:0.0 alpha:(_hover ? 0.75 : 0.4)] setFill];
  [circle fill];
  NSDictionary *attrs = @{
    NSFontAttributeName : [NSFont boldSystemFontOfSize:MAX(9.0, (CGFloat)(b.size.width * 0.55))],
    NSForegroundColorAttributeName : [NSColor whiteColor]
  };
  NSAttributedString *mark = [[NSAttributedString alloc] initWithString:@"\u00d7" attributes:attrs];
  [mark drawInRect:b];
  [mark release];
}
- (void)mouseDown:(NSEvent *)event {
  (void)event;
  if (_target != nil && _action != nil)
    [_target performSelector:_action withObject:self];  // → ZcPipController closeTapped:
}
@end

// [S] ZcPipCompletionBadgeView：initWithFrame:/drawRect:/hitTest:。pipTaskCompleted 后显示的
// 完成徽章（✓ 绿 / ✗ 橙），不吃事件。
@interface ZcPipCompletionBadgeView : NSView
@property (nonatomic, assign) BOOL success;
@end
@implementation ZcPipCompletionBadgeView
- (instancetype)initWithFrame:(NSRect)frameRect {
  self = [super initWithFrame:frameRect];
  if (self) { _success = YES; [self setHidden:YES]; }
  return self;
}
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }  // [S] hitTest:
- (void)drawRect:(NSRect)dirtyRect {  // [S] drawRect:
  (void)dirtyRect;
  NSRect b = NSInsetRect([self bounds], 1, 1);
  NSBezierPath *round = [NSBezierPath bezierPathWithRoundedRect:b xRadius:6 yRadius:6];
  NSColor *fill =
      [self success] ? [NSColor colorWithCalibratedRed:0.15 green:0.62 blue:0.32 alpha:0.92]
                     : [NSColor colorWithCalibratedRed:0.9 green:0.55 blue:0.12 alpha:0.92];
  [fill setFill];
  [round fill];
  NSDictionary *attrs = @{
    NSFontAttributeName : [NSFont boldSystemFontOfSize:MAX(10.0, (CGFloat)(b.size.height * 0.6))],
    NSForegroundColorAttributeName : [NSColor whiteColor]
  };
  NSAttributedString *mark = [[NSAttributedString alloc]
      initWithString:([self success] ? @"\u2713" : @"\u2717") attributes:attrs];
  [mark drawInRect:b];
  [mark release];
}
@end

@class ZcPipController;
static void PipNotePanelClosed(ZcPipController *ctl);  // 面板关闭（按钮/目标消失）回写栈

// ===== ZcPipController（[S] ivar 族：_panel/_imageView/_closeButton/_completionBadge/
// _frameTimer/_windowId/_actualWindowId/_expectedPid/_expectedBundleId/_width/_height/
// _running/_groupHidden/_taskCompleted/_hasPresentedFrame/_consecutiveCaptureFailures/_groupKey）=====
@interface ZcPipController : NSObject {
  NSPanel *_panel;
  ZcPipImageView *_imageView;
  ZcPipCloseButtonView *_closeButton;
  ZcPipCompletionBadgeView *_completionBadge;
  dispatch_source_t _frameTimer;  // [S] 帧节拍（官方 _displayLink 同位；dispatch 定时器）
  uint32_t _windowId;        // 展示身份（stopTarget/leadTarget 匹配键）
  uint32_t _actualWindowId;  // 截图像源（composite 与展示身份分离，[S] actualWindowId ivar）
  int32_t _expectedPid;
  NSString *_expectedBundleId;
  int _width, _height;
  BOOL _running;
  BOOL _groupHidden;
  BOOL _taskCompleted;
  BOOL _hasPresentedFrame;
  int _consecutiveCaptureFailures;  // [S] 同名 ivar：目标窗口消失后的自停计数
  NSString *_groupKey;
}
@end
// MRR（binding.gyp 未开 ARC）：retain/copy 属性 + @synthesize 显式绑 ivar（setter 旧值 release）
@interface ZcPipController ()
@property (nonatomic, retain) NSPanel *panel;
@property (nonatomic, retain) ZcPipImageView *imageView;
@property (nonatomic, retain) ZcPipCloseButtonView *closeButton;
@property (nonatomic, retain) ZcPipCompletionBadgeView *completionBadge;
@property (nonatomic, retain) dispatch_source_t frameTimer;
@property (nonatomic, copy) NSString *expectedBundleId;
@end
@implementation ZcPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            completionBadge = _completionBadge, frameTimer = _frameTimer,
            expectedBundleId = _expectedBundleId;
- (instancetype)initWithWindowId:(uint32_t)wid
                   actualWindowId:(uint32_t)actualWid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                         groupKey:(NSString *)group {
  self = [super init];
  if (self) {
    _windowId = wid;
    _actualWindowId = actualWid;
    _expectedPid = pid;
    _expectedBundleId = [bundle copy];
    _groupKey = [group copy];
    _width = 0;
    _height = 0;
  }
  return self;
}
- (void)dealloc {
  [self stopTimerLocked];
  self.panel = nil;  // MRR setter 置 nil → release
  self.imageView = nil;
  self.closeButton = nil;
  self.completionBadge = nil;
  self.expectedBundleId = nil;
  [_groupKey release];
  [super dealloc];
}
- (void)stopTimerLocked {
  if (_frameTimer != NULL) {
    dispatch_source_cancel(_frameTimer);
    self.frameTimer = NULL;  // release source → handler block 释放 → retain cycle 断
  }
}
- (uint32_t)windowId { return _windowId; }
- (uint32_t)actualWindowId { return _actualWindowId; }
- (int32_t)expectedPid { return _expectedPid; }
- (BOOL)isRunningFlag { return _running; }
- (NSString *)groupKeyOfPanel { return _groupKey == nil ? @"" : _groupKey; }
- (NSString *)expectedBundleIdOfPanel { return _expectedBundleId == nil ? @"" : _expectedBundleId; }
// [S] -[ZcPipController startLegacyWithWindowId:width:height:] /
//     startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height: 收敛为
//     buildPanelOnUI:height:（verified/legacy 共用面板骨架；verified 记身份三元组）
- (BOOL)buildPanelOnUI:(int)width height:(int)height {
  uint32_t sourceWid = _actualWindowId != 0 ? _actualWindowId : _windowId;
  CGRect src = CGRectZero;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    for (CFIndex i = 0; i < n; i++) {
      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
      int wid = 0;
      CFNumberRef r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
      if (r != nullptr) CFNumberGetValue(r, kCFNumberIntType, &wid);
      if ((uint32_t)wid != sourceWid) continue;
      CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
      if (b != nullptr) {
        double bx = 0, by = 0, bw = 0, bh = 0;
        CFNumberRef q;
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("X"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &bx);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Y"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &by);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Width"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &bw);
        if ((q = (CFNumberRef)CFDictionaryGetValue(b, CFSTR("Height"))) != nullptr) CFNumberGetValue(q, kCFNumberDoubleType, &bh);
        src = CGRectMake(bx, by, bw, bh);
      }
      break;
    }
    CFRelease(list);
  }
  if (width <= 0 || height <= 0) {
    // [I] 0/负宽高 → 源窗口 bounds 等比缩放到最长边 320（requestedWidth/Height ivar 存在，
    // 0 的回退策略无 strings 证据）
    if (src.size.width <= 0 || src.size.height <= 0) return NO;
    double scale = 320.0 / MAX(src.size.width, src.size.height);
    width = (int)MAX(1.0, floor(src.size.width * scale));
    height = (int)MAX(1.0, floor(src.size.height * scale));
  }
  _width = width;
  _height = height;
  NSScreen *screen = [NSScreen mainScreen];
  if (screen == nil) return NO;
  NSRect visible = [screen visibleFrame];
  // [I] 初始位置：主屏可视区右上角 margin 16；多面板向下错开（官方位置无 strings 证据）
  NSRect frame = NSMakeRect(visible.origin.x + visible.size.width - width - 16,
                            visible.origin.y + visible.size.height - height - 16,
                            width, height);
  // [S] ClampPipBoundsToVisibleScreens：bounds 夹回可视屏
  frame.origin.x = MAX(visible.origin.x + 8, MIN(frame.origin.x, visible.origin.x + visible.size.width - width - 8));
  frame.origin.y = MAX(visible.origin.y + 8, MIN(frame.origin.y, visible.origin.y + visible.size.height - height - 8));
  NSPanel *panel = [[NSPanel alloc] initWithContentRect:frame
                                              styleMask:NSWindowStyleMaskBorderless  // [E] 无边框覆盖层
                                                backing:NSBackingStoreBuffered
                                                  defer:NO];
  if (panel == nil) return NO;
  [panel setLevel:NSFloatingWindowLevel];  // [E] 官方 overlay 实测 CG layer=3=floating（probeWindows 2026-11-20）
  [panel setOpaque:NO];
  [panel setBackgroundColor:[NSColor clearColor]];
  [panel setHasShadow:YES];
  [panel setHidesOnDeactivate:NO];  // helper 非前台也要显示
  [panel setIgnoresMouseEvents:NO];
  [panel setCollectionBehavior:NSWindowCollectionBehaviorCanJoinAllSpaces |
                                NSWindowCollectionBehaviorFullScreenAuxiliary];
  NSView *content = [panel contentView];
  [content setWantsLayer:YES];
  [content.layer setCornerRadius:8];  // [I] 圆角
  [content.layer setMasksToBounds:YES];
  ZcPipImageView *iv = [[ZcPipImageView alloc] initWithFrame:NSMakeRect(0, 0, width, height)];
  [iv setImageScaling:NSImageScaleProportionallyUpOrDown];
  [content addSubview:iv];
  ZcPipCloseButtonView *cb =
      [[ZcPipCloseButtonView alloc] initWithFrame:NSMakeRect(width - 24, height - 24, 18, 18)];
  [cb setTarget:self];
  [cb setAction:@selector(closeTapped:)];
  [content addSubview:cb];
  ZcPipCompletionBadgeView *badge =
      [[ZcPipCompletionBadgeView alloc] initWithFrame:NSMakeRect(width - 42, 8, 34, 20)];
  [content addSubview:badge];
  self.panel = panel;
  self.imageView = iv;
  self.closeButton = cb;
  self.completionBadge = badge;
  [iv release];
  [cb release];
  [badge release];
  [panel release];
  [panel orderFrontRegardless];
  PipPumpMainTick();  // 惰性提交落地（0x0 bounds 修复）
  return YES;
}
- (void)closeTapped:(id)sender {
  // [S] PipDismissPanel 路径：close 按钮 → per-target dismiss + 栈移除 + 停面
  (void)sender;
  PipNotePanelClosed(self);
}
// [S] -[ZcPipController presentFrame:]：目标窗口帧 → 内容图
- (void)presentFrame:(CGImageRef)image {
  if (image == nullptr) return;
  if (_imageView != nil) {
    NSImage *img = [[NSImage alloc] initWithCGImage:image size:NSZeroSize];
    if (img != nil) {
      [_imageView setImage:img];
      [img release];
      [[_imageView window] display];  // 无 NSApp run → 无 update cycle，主动同步绘制
      PipPumpMainTick();
      _hasPresentedFrame = YES;  // [S] hasPresentedFlag ivar
      _consecutiveCaptureFailures = 0;
    }
  }
  CGImageRelease(image);
}
// [S] shouldCaptureLegacyFrame/lastLegacyCaptureTimeNs：0.1s 节流截窗。截帧在后台全局队列
// （纯 CG API 无主线程约束）；帧的 presentFrame 须主线程——投宿主主队列。无泵宿主（node）
// 主队列死信：限流计数防积压，面板保留首帧——与官方 displayLink→main 的 node 宿主行为同构。
static std::atomic<int> g_pipMainInFlight{0};
static void PipEnqueueFrameOnMain(ZcPipController *__strong ctl, CGImageRef img) {
  if (img == nullptr) return;
  if (g_pipMainInFlight.load() > 4) { CGImageRelease(img); return; }  // 无泵宿主防积压
  g_pipMainInFlight.fetch_add(1);
  [ctl retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      // 所有权：presentFrame: 内部 CGImageRelease（[S] presentFrame 语义）；面板已停时此处释放。
      // 双重释放曾致 EXC_BREAKPOINT（node-2026-11-20-121856.ips，NSCGImageSnapshotRep dealloc）
      if ([ctl isRunningFlag]) [ctl presentFrame:img];
      else CGImageRelease(img);
    }
    [ctl release];
    g_pipMainInFlight.fetch_sub(1);
  });
}
static void PipStartFrameTimerLocked(ZcPipController *__strong ctl) {
  dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0,
                                                   dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0));
  if (timer == nullptr) return;
  dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)0.1 * NSEC_PER_SEC),
                            (uint64_t)0.1 * NSEC_PER_SEC, (uint64_t)0.05 * NSEC_PER_SEC);
  uint32_t sourceWid = [ctl actualWindowId] != 0 ? [ctl actualWindowId] : [ctl windowId];
  dispatch_source_set_event_handler(timer, ^{
    if (![ctl isRunningFlag]) return;
    CGImageRef img = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                             (CGWindowID)sourceWid, kCGWindowImageNominalResolution);
    if (img != nullptr) {
      PipEnqueueFrameOnMain(ctl, img);
      [ctl resetConsecutiveCaptureFailures];
    } else {
      if ([ctl noteCaptureFailure] > 30) {  // [S] _consecutiveCaptureFailures；阈值 [I] ~3s
        [ctl stopTimerLocked];
        PipNotePanelClosed(ctl);
      }
    }
  });
  dispatch_resume(timer);
  [ctl setFrameTimer:timer];
  dispatch_release(timer);
}
// [S] -[ZcPipController setGroupHidden:]：freeze 组 → 面板隐藏（栈位保留）
- (void)setGroupHidden:(BOOL)hidden {
  _groupHidden = (BOOL)hidden;
  if (_panel == nil) return;
  if (hidden) {
    [_panel orderOut:nil];
    PipPumpMainTick();
  } else if (!_taskCompleted) {
    [_panel orderFrontRegardless];
    PipPumpMainTick();
  }
}
// [S] -[ZcPipController showTaskCompletionBadge]：任务完成徽章
- (void)showTaskCompletionBadge:(BOOL)success {
  _taskCompleted = YES;
  [_completionBadge setSuccess:(BOOL)success];
  [_completionBadge setHidden:NO];
  [_completionBadge setNeedsDisplay:YES];
}
- (void)startOnUI {
  // 调用方=宿主主线程（JS 调用线程；NSWindow 主线程断言）。
  _running = YES;  // [S] _running ivar
  // 首帧同步 present（渲染链路立即可见；官方 pipStart 同步首帧同构）
  uint32_t src0 = _actualWindowId != 0 ? _actualWindowId : _windowId;
  CGImageRef first = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                             (CGWindowID)src0, kCGWindowImageNominalResolution);
  if (first != nullptr) [self presentFrame:first];
}
// [S] -[ZcPipController stop]
- (void)stopOnUI {
  _running = NO;
  [self stopTimerLocked];
  if (_panel != nil) {
    [_panel orderOut:nil];
    PipPumpMainTick();
    [_panel close];
    self.panel = nil;
    self.imageView = nil;
    self.closeButton = nil;
    self.completionBadge = nil;
  }
}
- (int)noteCaptureFailure { _consecutiveCaptureFailures++; return _consecutiveCaptureFailures; }
- (void)resetConsecutiveCaptureFailures { _consecutiveCaptureFailures = 0; }
- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle {
  if (wid != _windowId) return NO;
  if (pid != _expectedPid) return NO;
  NSString *given = bundle == nil ? @"" : bundle;
  return [[self expectedBundleIdOfPanel] isEqualToString:given];
}
@end

// ===== 全局状态（[S] g_pipPanelBoundsQueryActive/g_pipGhostSignatureCache 同族全局区）=====
static std::mutex g_pipMutex;
static std::vector<ZcPipController *> g_pipPanels;  // [S] vector<ZcPipController*> 栈，front=lead
static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive
// [S] PipIsTargetDismissed(windowId,pid,group)/PipClearTargetDismissalsForGroup：
// close 按钮按 target 记 dismissal；clearDismissed 全清
static std::vector<std::tuple<uint32_t, int32_t, std::string>> g_pipTargetDismissals;
static uint64_t g_pipGeneration = 0;  // [S] _generation/currentGeneration：每次成功 start 递增

static bool PipIsRunningState() {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return !g_pipPanels.empty();
}
static size_t PipStackCountState() {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return g_pipPanels.size();
}
// [S] PipIsTargetDismissed
static bool PipIsTargetDismissedUnlocked(uint32_t wid, int32_t pid, const std::string &group) {
  for (const auto &t : g_pipTargetDismissals) {
    if (std::get<0>(t) == wid && std::get<1>(t) == pid && std::get<2>(t) == group) return true;
  }
  return false;
}
// [S] PipStackRemove
static void PipStackRemoveUnlocked(ZcPipController *ctl) {
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) { g_pipPanels.erase(it); return; }
  }
}
// [S] PipDismissPanel：面板关闭回写（close 按钮 / 目标消失自停共用）
static void PipNotePanelClosed(ZcPipController *ctl) {
  uint32_t wid = 0;
  int32_t pid = 0;
  std::string group;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    wid = [ctl windowId];
    pid = [ctl expectedPid];
    group = std::string([[ctl groupKeyOfPanel] UTF8String] ?: "");
    if (!PipIsTargetDismissedUnlocked(wid, pid, group))
      g_pipTargetDismissals.emplace_back(wid, pid, group);
    PipStackRemoveUnlocked(ctl);
  }
  if (pthread_main_np() == 1) {
    [ctl stopOnUI];
    [ctl release];  // 栈内引用释放（入栈时 retain）
  } else {
    // 帧定时器后台线程触发的自停：NSWindow 操作投主队列（无泵宿主死信=面板残显至进程退出，
    // 有泵宿主正常关闭）；release 投递持有
    dispatch_async(dispatch_get_main_queue(), ^{
      [ctl stopOnUI];
      [ctl release];
    });
  }
}
// [S] PipStopAllPanels(reason)
static void PipStopAllPanelsOnUI() {
  std::vector<ZcPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
  }
  for (ZcPipController *ctl : locals) {
    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });
    [ctl release];
  }
}
// [S] PipFindPanelForVerifiedPresentation(windowId, pid, bundleId, group)
static ZcPipController *PipFindPanelUnlocked(uint32_t wid, int32_t pid, const std::string &bundle) {
  for (ZcPipController *ctl : g_pipPanels) {
    if ([ctl windowId] == wid && [ctl expectedPid] == pid &&
        bundle == std::string([[ctl expectedBundleIdOfPanel] UTF8String] ?: ""))
      return ctl;
  }
  return nullptr;
}
// verified 身份解析（官方走 SCWindow；此处 CGWindowList+NSRunningApplication 等价身份三元组，
// JS 形态面一致：windowId 不存在 / pid 不匹配 / bundle 不匹配 → false）
static bool PipResolveVerifiedIdentity(uint32_t windowId, int32_t expectedPid,
                                       const std::string &expectedBundle) {
  if (windowId == 0) return false;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);
  if (list == nullptr) return false;
  bool found = false;
  CFIndex n = CFArrayGetCount(list);
  for (CFIndex i = 0; i < n && !found; i++) {
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    int wid = 0, ownerPid = 0;
    CFNumberRef r;
    if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr)
      CFNumberGetValue(r, kCFNumberIntType, &wid);
    if ((uint32_t)wid != windowId) continue;
    if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr)
      CFNumberGetValue(r, kCFNumberIntType, &ownerPid);
    if (expectedPid > 0 && ownerPid != expectedPid) continue;  // [E] 错 pid → 不匹配
    found = true;
    if (!expectedBundle.empty()) {
      NSRunningApplication *app =
          [NSRunningApplication runningApplicationWithProcessIdentifier:ownerPid];
      NSString *bid = [app bundleIdentifier];
      if (bid == nil || expectedBundle != std::string([bid UTF8String])) found = false;  // [E] 错 bundle
    }
  }
  CFRelease(list);
  return found;
}
// legacy 可行性：windowId 存在于窗口列表即允许（[E] BAD wid → false；真实窗口 → true 开窗）
static bool PipLegacyWindowExists(uint32_t windowId) {
  if (windowId == 0) return false;
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll, kCGNullWindowID);
  if (list == nullptr) return false;
  bool found = false;
  CFIndex n = CFArrayGetCount(list);
  for (CFIndex i = 0; i < n && !found; i++) {
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    int wid = 0;
    CFNumberRef r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
    if (r != nullptr) CFNumberGetValue(r, kCFNumberIntType, &wid);
    if ((uint32_t)wid == windowId) found = true;
  }
  CFRelease(list);
  return found;
}
// 面板启动核心（调用方线程；UI 操作经 PipRunOnMainSync 派发）。
// 同窗旧面板先替换（[S] "pip_start wid=%u verified=0 replacing=%zu"）。
static bool PipStartPanel(uint32_t presentationWid, uint32_t sourceWid, int32_t pid,
                          const std::string &bundle, int width, int height,
                          const std::string &group, bool verified) {
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (!g_pipEnabled) return false;   // [E] enabled=false → start 拒绝
    if (g_pipDismissed) return false;  // [E] dismissed 粘性 → start 拒绝（verified … skipped）
    if (verified && !PipResolveVerifiedIdentity(presentationWid, pid, bundle)) return false;
    if (!verified && !PipLegacyWindowExists(presentationWid)) return false;  // [E] BAD wid false
    if (PipIsTargetDismissedUnlocked(presentationWid, pid, group)) return false;  // [S] 跳过
    if (ZcPipController *old = PipFindPanelUnlocked(presentationWid, pid, bundle)) {
      PipStackRemoveUnlocked(old);
      PipRunOnMainSync(^{ [old stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层
      [old release];
    }
  }
  ZcPipController *ctl =
      [[ZcPipController alloc] initWithWindowId:presentationWid
                                 actualWindowId:sourceWid
                                    expectedPid:pid
                              expectedBundleId:[NSString stringWithUTF8String:bundle.c_str()]
                                       groupKey:[NSString stringWithUTF8String:group.c_str()]];
  if (ctl == nil) return false;
  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (pthread_main_np() != 1) { [ctl release]; return false; }
  bool ok = false;
  @try {
    if (![ctl buildPanelOnUI:width height:height]) ok = false;
    else {
      [ctl startOnUI];           // 同步首帧（主线程）
      PipStartFrameTimerLocked(ctl);  // 后续帧定时器（后台 CG 截帧→限流投主队列）
      ok = true;
    }
  } @catch (id e) { ok = false; }

  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) {
      g_pipGeneration++;  // [S] generation 递增
      g_pipPanels.insert(g_pipPanels.begin(), ctl);  // [S] PipStackPushFront（front=lead）
    }
  }
  if (!ok) [ctl release];
  return ok;
}
// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名
//     (Env, windowId, actualWindowId, pid, string bundle, w, h, deadline, time_point, group)
//     的可观测子集）：Execute 解析+启动，OnOK resolve bool
class VerifiedPipStartWorker : public Napi::AsyncWorker {
 public:
  VerifiedPipStartWorker(Napi::Env env, uint32_t wid, uint32_t actualWid, int32_t pid,
                         std::string bundle, int width, int height, std::string group)
      : Napi::AsyncWorker(env),
        deferred_(Napi::Promise::Deferred::New(env)),
        wid_(wid), actualWid_(actualWid), pid_(pid), bundle_(std::move(bundle)),
        width_(width), height_(height), group_(std::move(group)) {}
  Napi::Value Promise() { return deferred_.Promise(); }

 protected:
  void Execute() override {
    // worker 线程只做纯 CG 门检查（enabled/dismissed/per-target/身份三元组），不触 AppKit
    std::lock_guard<std::mutex> g(g_pipMutex);
    gateOk_ = g_pipEnabled && !g_pipDismissed &&
              !PipIsTargetDismissedUnlocked(wid_, pid_, group_) &&
              PipResolveVerifiedIdentity(wid_, pid_, bundle_);
  }
  void OnOK() override {
    // OnOK 跑在 JS 线程=宿主主线程：此处才允许 NSWindow 实例化（官方 VerifiedPipStartWorker
    // 的 OnOK→主线程 presentation 同构）
    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, width_, height_, group_, true);
    deferred_.Resolve(Napi::Boolean::New(Env(), ok));
  }
  void OnError(const Napi::Error &e) override { deferred_.Reject(e.Value()); }

 private:
  Napi::Promise::Deferred deferred_;
  uint32_t wid_, actualWid_;
  int32_t pid_;
  std::string bundle_, group_;
  int width_, height_;
  bool gateOk_ = false;
};

// —— 5b 段挪入：running=面板栈非空；stackCount=栈计数（[E] 官方形态）——
Napi::Value Mac_pipIsRunning(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), PipIsRunningState());
}
Napi::Value Mac_pipStackCount(const Napi::CallbackInfo &info) {
  return Napi::Number::New(info.Env(), (double)PipStackCountState());
}
Napi::Value Mac_pipStart(const Napi::CallbackInfo &info) {
  // [E] legacy：无参/垃圾参 → false（无 TypeError）；enabled/dismissed/窗口不存在门在前
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) return Napi::Boolean::New(env, false);
  double rawWid = info[0].As<Napi::Number>().DoubleValue();
  if (rawWid <= 0 || rawWid > 4294967295.0) return Napi::Boolean::New(env, false);
  int width = 0, height = 0;
  if (info.Length() > 1 && info[1].IsNumber()) width = info[1].As<Napi::Number>().Int32Value();
  if (info.Length() > 2 && info[2].IsNumber()) height = info[2].As<Napi::Number>().Int32Value();
  std::string group;
  if (info.Length() > 3 && info[3].IsString()) group = info[3].As<Napi::String>().Utf8Value();
  bool ok = PipStartPanel((uint32_t)rawWid, (uint32_t)rawWid, 0, "", width, height, group, false);
  return Napi::Boolean::New(env, ok);  // [E] 成功 true / 失败 false
}
Napi::Value Mac_pipStartVerified(const Napi::CallbackInfo &info) {
  // 同步版。[E] 官方 node 直调恒 false（主线程泵缺失）；自建有专用 AppKit 队列，身份匹配即
  // 真启动——官方能力还原性分歧，记录于 batches/pip-overlay.md。
  Napi::Env env = info.Env();
  if (info.Length() < 3 || !info[0].IsNumber() || !info[1].IsNumber() || !info[2].IsString())
    return Napi::Boolean::New(env, false);
  double rawWid = info[0].As<Napi::Number>().DoubleValue();
  if (rawWid <= 0 || rawWid > 4294967295.0) return Napi::Boolean::New(env, false);
  int32_t pid = info[1].As<Napi::Number>().Int32Value();
  std::string bundle = info[2].As<Napi::String>().Utf8Value();
  int width = 0, height = 0;
  if (info.Length() > 3 && info[3].IsNumber()) width = info[3].As<Napi::Number>().Int32Value();
  if (info.Length() > 4 && info[4].IsNumber()) height = info[4].As<Napi::Number>().Int32Value();
  bool ok = PipStartPanel((uint32_t)rawWid, (uint32_t)rawWid, pid, bundle, width, height, "", true);
  return Napi::Boolean::New(env, ok);
}
Napi::Value Mac_pipStartVerifiedAsync(const Napi::CallbackInfo &info) {
  // [E] 恒 Promise（无参/垃圾/合法均建 Promise）；参数不足或类型不符 → resolve false
  Napi::Env env = info.Env();
  uint32_t wid = 0;
  int32_t pid = 0;
  std::string bundle;
  int width = 0, height = 0;
  bool argsOk = info.Length() >= 3 && info[0].IsNumber() && info[1].IsNumber() && info[2].IsString();
  if (argsOk) {
    double rawWid = info[0].As<Napi::Number>().DoubleValue();
    argsOk = rawWid > 0 && rawWid <= 4294967295.0;
    if (argsOk) {
      wid = (uint32_t)rawWid;
      pid = info[1].As<Napi::Number>().Int32Value();
      bundle = info[2].As<Napi::String>().Utf8Value();
      if (info.Length() > 3 && info[3].IsNumber()) width = info[3].As<Napi::Number>().Int32Value();
      if (info.Length() > 4 && info[4].IsNumber()) height = info[4].As<Napi::Number>().Int32Value();
    }
  }
  if (!argsOk) return PromiseBool(info, false);
  auto *worker = new VerifiedPipStartWorker(env, wid, wid, pid, bundle, width, height, "");
  worker->Queue();
  return worker->Promise();
}
Napi::Value Mac_pipStartVerifiedCompositeAsync(const Napi::CallbackInfo &info) {
  // [E] 恒 Promise。参数序（helperMain startComposite）：presentationWindowId, windowId, pid,
  // bundleId, width, height, group(sessionId)（[S] refreshVerifiedCompositeWindow:actualWindowId:）
  Napi::Env env = info.Env();
  uint32_t pwid = 0, wid = 0;
  int32_t pid = 0;
  std::string bundle, group;
  int width = 0, height = 0;
  bool argsOk = info.Length() >= 4 && info[0].IsNumber() && info[1].IsNumber() &&
                info[2].IsNumber() && info[3].IsString();
  if (argsOk) {
    double rawP = info[0].As<Napi::Number>().DoubleValue();
    double rawW = info[1].As<Napi::Number>().DoubleValue();
    argsOk = rawP > 0 && rawP <= 4294967295.0 && rawW > 0 && rawW <= 4294967295.0;
    if (argsOk) {
      pwid = (uint32_t)rawP;
      wid = (uint32_t)rawW;
      pid = info[2].As<Napi::Number>().Int32Value();
      bundle = info[3].As<Napi::String>().Utf8Value();
      if (info.Length() > 4 && info[4].IsNumber()) width = info[4].As<Napi::Number>().Int32Value();
      if (info.Length() > 5 && info[5].IsNumber()) height = info[5].As<Napi::Number>().Int32Value();
      if (info.Length() > 6 && info[6].IsString()) group = info[6].As<Napi::String>().Utf8Value();
    }
  }
  if (!argsOk) return PromiseBool(info, false);
  auto *worker = new VerifiedPipStartWorker(env, pwid, wid, pid, bundle, width, height, group);
  worker->Queue();
  return worker->Promise();
}
Napi::Value Mac_pipStop(const Napi::CallbackInfo &info) {
  (void)info;
  PipStopAllPanelsOnUI();  // [S] pip_stop / PipStopAllPanels
  return Napi::Boolean::New(info.Env(), true);  // [E] 恒 true
}
Napi::Value Mac_pipStopTarget(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env, "pipStopTarget requires windowId, pid, bundleId")  // [S][E]
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [E] 命中 verified 面板即关；legacy 面板 pid=0 不命中不关；无面板/不命中恒 true
  uint32_t wid = info[0].As<Napi::Number>().Uint32Value();
  int32_t pid = info[1].As<Napi::Number>().Int32Value();
  std::string bundle = info[2].As<Napi::String>().Utf8Value();
  ZcPipController *victim = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    victim = PipFindPanelUnlocked(wid, pid, bundle);
    if (victim != nullptr) PipStackRemoveUnlocked(victim);
  }
  if (victim != nullptr) {
    PipRunOnMainSync(^{ [victim stopOnUI]; return true; });  // [S] pip_stop_target … stopped=%d
    [victim release];
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_pipBeginTurn(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipBeginTurn requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  std::vector<ZcPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (ZcPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }
  // [I] turn 开始 → 恢复该组显示（groupHidden 清除）
  for (ZcPipController *ctl : locals) PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_pipTaskCompleted(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0) || !IsArgBool(info, 1)) {
    Napi::TypeError::New(env, "pipTaskCompleted requires group, success").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  bool success = info[1].As<Napi::Boolean>().Value();
  std::vector<ZcPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (ZcPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }
  // [S] showTaskCompletionBadge/_taskCompleted：组内面板显示 ✓/✗ 徽章
  for (ZcPipController *ctl : locals)
    PipRunOnMainSync(^{ [ctl showTaskCompletionBadge:(success ? YES : NO)]; return true; });
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_pipDismiss(const Napi::CallbackInfo &info) {
  (void)info;
  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipDismissed = true; }  // [E] 进程级粘性
  PipStopAllPanelsOnUI();  // [S] pip_dismiss
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_pipClearDismissed(const Napi::CallbackInfo &info) {
  (void)info;
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipDismissed = false;         // [E] 恢复 start
  g_pipTargetDismissals.clear();  // [S] PipClearTargetDismissalsForGroup 全清
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_pipIsDismissed(const Napi::CallbackInfo &info) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return Napi::Boolean::New(info.Env(), g_pipDismissed);
}
Napi::Value Mac_pipIsInteractionReady(const Napi::CallbackInfo &info) {
  // [I] 官方语义=interaction ownership monitor 就绪（node 直调恒 false）。自建子集：面板
  // 存活+首帧已渲染 → true；与官方 node 形态的分歧记录于 batches/pip-overlay.md
  // [E] 官方语义=interaction ownership monitor 就绪，node 直调恒 false（探针实测 start 成功后
  // 8x300ms 仍 false）。自建未实现 ownership 监控（合成保留/握手/ownship probe，P6），且无泵
  // 宿主下 closeButton 事件不可达——恒 false 为如实形态。
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_pipFreezeGroup(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipFreezeGroup requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  std::vector<ZcPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    for (ZcPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }
  // [S] setGroupHidden:：freeze → 组面板隐藏（栈位保留）
  for (ZcPipController *ctl : locals) PipRunOnMainSync(^{ [ctl setGroupHidden:YES]; return true; });
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_pipSetActiveGroup(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {
    Napi::TypeError::New(env, "pipSetActiveGroup requires a group string").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string group = info[0].As<Napi::String>().Utf8Value();
  std::vector<ZcPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    g_pipActiveGroup = group;  // [S] PipGroupIsActive
    for (ZcPipController *ctl : g_pipPanels)
      if (group == std::string([[ctl groupKeyOfPanel] UTF8String] ?: "")) locals.push_back(ctl);
  }
  // [S] PipPromotePanel/PipStackPushFront：激活组面板提升为栈顶 lead
  for (ZcPipController *ctl : locals) {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackRemoveUnlocked(ctl);
      g_pipPanels.insert(g_pipPanels.begin(), ctl);
    }
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  }
  return Napi::Boolean::New(env, true);
}
Napi::Value Mac_pipGetLeadTarget(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  ZcPipController *lead = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (!g_pipPanels.empty()) lead = g_pipPanels.front();  // [S] front=lead
  }
  if (lead == nullptr) return env.Null();  // [E] 无面板 → null
  Napi::Object o = Napi::Object::New(env);
  o.Set("window_id", Napi::Number::New(env, (double)[lead windowId]));
  o.Set("pid", Napi::Number::New(env, (double)[lead expectedPid]));  // [E] legacy=0/verified=实值
  o.Set("bundle_id", Napi::String::New(env, [[lead expectedBundleIdOfPanel] UTF8String] ?: ""));
  return o;  // [E] 键序 window_id,pid,bundle_id
}
Napi::Value Mac_pipSetEnabled(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [E] 垃圾/无参 → 不改变状态（enabled 维持），返回恒 true
  bool turnOn = true;
  bool explicitBool = info.Length() > 0 && info[0].IsBoolean();
  if (explicitBool) turnOn = info[0].As<Napi::Boolean>().Value();
  if (!explicitBool) {
    std::lock_guard<std::mutex> g(g_pipMutex);
    (void)g_pipEnabled;  // 维持现状
    return Napi::Boolean::New(env, true);
  }
  if (turnOn) {
    std::lock_guard<std::mutex> g(g_pipMutex);
    g_pipEnabled = true;
  } else {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      g_pipEnabled = false;  // [S] pip_set_enabled(off)
    }
    PipStopAllPanelsOnUI();  // [E] off 即关全部面板（running → false）
  }
  return Napi::Boolean::New(env, true);
}

namespace {  // —— 5g ghost 段回到匿名 namespace ——
"""


if __name__ == "__main__":
    main()
