#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次补丁：PiP 帧流与交互域（pip-frame-stream）。

对官方 0.6.5 ax_native.node（sha256 a468e3b1…）本域证据的实现化补丁：
  1. ObjC 类改名（防双 addon 同进程 ObjC 类冲突）：ZcPipController→DroraPipController、
     ZcPipImageView→DroraPipImageView、ZcPipCloseButtonView→DroraPipCloseButtonView、
     ZcPipCompletionBadgeView→DroraPipCompletionBadgeView、ZCodeCuaPasteDataProvider→
     DroraCuaPasteDataProvider。注释行（引用官方符号的 [S] 证据）不改名。
  2. 帧流：CVDisplayLink 帧泵（dlopen CoreVideo，官方六符号+日志）、lead 200ms/栈 1s 节流、
     in-flight 门 + 2s 调度限速、身份逐帧复核、3 连败身份熔断（epoch 守卫）、
     30 连败截帧熔断（2s 窗口）、verified SCScreenshotManager 截帧路径（dlopen SCK）。
  3. 交互：NSEvent 泵拖拽（nextEventMatchingMask 形态）、close 热区日志、
     ownership monitor（listen-only CGEventTap + 分布式通知 + 3.5s 就绪 deadline）。
  4. PipLog（官方逐字节：ZCODE_CUA_PIP_DEBUG 门 + /tmp/pip-debug.log + "[%lld] " 前缀）。

用法：python3 batches/pip-frame-stream.py <生成器路径> [输出路径]
锚失败 → 非零退出并打印锚名。
"""
import sys
import os

RENAME_MAP = {
    "ZcPipController": "DroraPipController",
    "ZcPipImageView": "DroraPipImageView",
    "ZcPipCloseButtonView": "DroraPipCloseButtonView",
    "ZcPipCompletionBadgeView": "DroraPipCompletionBadgeView",
    "ZCodeCuaPasteDataProvider": "DroraCuaPasteDataProvider",
}


def rename_code_lines(text: str) -> str:
    """逐行类名改名：注释行（lstrip 以 // 开头）保留官方符号引用（[S] 证据不可篡改）。"""
    out_lines = []
    for line in text.split("\n"):
        stripped = line.lstrip()
        if stripped.startswith("//"):
            out_lines.append(line)
            continue
        for old, new in RENAME_MAP.items():
            line = line.replace(old, new)
        out_lines.append(line)
    return "\n".join(out_lines)


def assert_anchor(text: str, anchor: str, name: str) -> None:
    if anchor not in text:
        print(f"ANCHOR FAILED: {name}", file=sys.stderr)
        sys.exit(2)


def replace_once(text: str, old: str, new: str, name: str) -> str:
    assert_anchor(text, old, name)
    if text.count(old) != 1:
        print(f"ANCHOR NOT UNIQUE ({text.count(old)}x): {name}", file=sys.stderr)
        sys.exit(3)
    return text.replace(old, new, 1)


# ---------------------------------------------------------------------------
# OP-A：基础设施（PipLog + CVDisplayLink dlsym 桥 + SCK stub 桥 + 前置声明）。
# 插在 g_pipAppKitTouchedMain 之后（视图类与控制器之前）。
# ---------------------------------------------------------------------------
OP_A = r'''
// ===== PiP 域日志（[S] 官方 PipLog 逐字节复刻：getenv 门 0xaea8c "ZCODE_CUA_PIP_DEBUG"、
// fopen("/tmp/pip-debug.log","a") 0xaeaa0、"[%lld] " 时间前缀 0xaeab3、vfprintf + '\n' +
// fclose；官方源文件 pip_window.mm（构建路径串 0x104bf9）同族）=====
#include <cstdarg>
#include <ctime>
#include <chrono>
#include <cmath>
#include <dlfcn.h>
static void PipLog(const char *fmt, ...) {
  const char *gate = getenv("ZCODE_CUA_PIP_DEBUG");
  if (gate == nullptr) return;
  if (gate[0] == '\0') return;
  FILE *f = fopen("/tmp/pip-debug.log", "a");
  if (f == nullptr) return;
  time_t now = time(nullptr);
  va_list ap;
  va_start(ap, fmt);
  fprintf(f, "[%lld] ", (long long)now);
  vfprintf(f, fmt, ap);
  fputc('\n', f);
  va_end(ap);
  fclose(f);
}
static int64_t PipSteadyNs() {
  return (int64_t)std::chrono::steady_clock::now().time_since_epoch().count();
}

// ===== CVDisplayLink 桥（[S] 官方六符号：CVDisplayLinkCreateWithActiveCGDisplays/
// Release/SetCurrentCGDisplay/SetOutputCallback/Start/Stop + 日志 "CVDisplayLink started
// wid=%u" 0xae280；binding.gyp 未链 CoreVideo → dlopen+dlsym 等价调用，零构建面改动）=====
#include <CoreVideo/CVDisplayLink.h>
typedef CVReturn (*PipCVCreateFn)(CVDisplayLinkRef *);
typedef CVReturn (*PipCVSetDisplayFn)(CVDisplayLinkRef, CGDirectDisplayID);
typedef CVReturn (*PipCVSetCallbackFn)(CVDisplayLinkRef, CVDisplayLinkOutputCallback, void *);
typedef CVReturn (*PipCVStartFn)(CVDisplayLinkRef);
typedef CVReturn (*PipCVStopFn)(CVDisplayLinkRef);
typedef void (*PipCVReleaseFn)(CVDisplayLinkRef);
static PipCVCreateFn g_pipCVCreate = nullptr;
static PipCVSetDisplayFn g_pipCVSetDisplay = nullptr;
static PipCVSetCallbackFn g_pipCVSetCallback = nullptr;
static PipCVStartFn g_pipCVStart = nullptr;
static PipCVStopFn g_pipCVStop = nullptr;
static PipCVReleaseFn g_pipCVRelease = nullptr;
static bool g_pipCVBridgeReady = false;
static void PipLoadCoreVideoBridge() {
  if (g_pipCVBridgeReady) return;
  void *h = dlopen("/System/Library/Frameworks/CoreVideo.framework/Versions/A/CoreVideo",
                   RTLD_LAZY | RTLD_LOCAL);
  if (h == nullptr) return;
  g_pipCVCreate = (PipCVCreateFn)dlsym(h, "CVDisplayLinkCreateWithActiveCGDisplays");
  g_pipCVRelease = (PipCVReleaseFn)dlsym(h, "CVDisplayLinkRelease");
  g_pipCVSetDisplay = (PipCVSetDisplayFn)dlsym(h, "CVDisplayLinkSetCurrentCGDisplay");
  g_pipCVSetCallback = (PipCVSetCallbackFn)dlsym(h, "CVDisplayLinkSetOutputCallback");
  g_pipCVStart = (PipCVStartFn)dlsym(h, "CVDisplayLinkStart");
  g_pipCVStop = (PipCVStopFn)dlsym(h, "CVDisplayLinkStop");
  g_pipCVBridgeReady = g_pipCVCreate != nullptr && g_pipCVRelease != nullptr &&
                       g_pipCVSetDisplay != nullptr && g_pipCVSetCallback != nullptr &&
                       g_pipCVStart != nullptr && g_pipCVStop != nullptr;
}

// ===== ScreenCaptureKit 桥（[S] 官方 LC_LOAD_DYLIB ScreenCaptureKit + 选择子逐字：
// initWithDesktopIndependentWindow: / getShareableContentExcludingDesktopWindows:
// onScreenWindowsOnly:completionHandler: / captureImageWithFilter:configuration:
// completionHandler: / windowID / owningApplicationPID /
// owningApplicationBundleIdentifier / setWidth: / setHeight: / setShowsCursor: /
// setQueueDepth: / setSourceRect:。探针环境 SCK 不可观测（TCC 门）——形态复刻标 [I]，
// dlopen+NSClassFromString 动态调用，类缺失时优雅回退 CG 路径。=====
@interface DroraSCStubSCContentFilter : NSObject
- (instancetype)initWithDesktopIndependentWindow:(id)window;
@end
@implementation DroraSCStubSCContentFilter
- (instancetype)initWithDesktopIndependentWindow:(id)window { (void)window; return nil; }
@end
@interface DroraSCStubSCStreamConfiguration : NSObject
- (void)setWidth:(int)w;
- (void)setHeight:(int)h;
- (void)setShowsCursor:(BOOL)s;
- (void)setQueueDepth:(int)d;
- (void)setSourceRect:(CGRect)r;
@end
@implementation DroraSCStubSCStreamConfiguration
- (void)setWidth:(int)w { (void)w; }
- (void)setHeight:(int)h { (void)h; }
- (void)setShowsCursor:(BOOL)s { (void)s; }
- (void)setQueueDepth:(int)d { (void)d; }
- (void)setSourceRect:(CGRect)r { (void)r; }
@end
@interface DroraSCStubSCRunningApplication : NSObject
- (int32_t)processID;
- (NSString *)bundleIdentifier;
@end
@implementation DroraSCStubSCRunningApplication
- (int32_t)processID { return 0; }
- (NSString *)bundleIdentifier { return nil; }
@end
@interface DroraSCStubSCWindow : NSObject
- (uint32_t)windowID;
- (id)owningApplication;
- (CGRect)frame;
@end
@implementation DroraSCStubSCWindow
- (uint32_t)windowID { return 0; }
- (id)owningApplication { return nil; }
- (CGRect)frame { return CGRectZero; }
@end
@interface DroraSCStubSCShareableContent : NSObject
- (void)getShareableContentExcludingDesktopWindows:(BOOL)x
                                onScreenWindowsOnly:(BOOL)o
                                  completionHandler:(void (^)(id content, NSError *error))h;
@end
@implementation DroraSCStubSCShareableContent
- (void)getShareableContentExcludingDesktopWindows:(BOOL)x onScreenWindowsOnly:(BOOL)o
    completionHandler:(void (^)(id, NSError *))h {
  (void)x; (void)o; (void)h;
}
@end
@interface DroraSCStubSCScreenshotManager : NSObject
- (void)captureImageWithFilter:(id)filter configuration:(id)cfg
             completionHandler:(void (^)(CGImageRef image, NSError *error))h;
@end
@implementation DroraSCStubSCScreenshotManager
- (void)captureImageWithFilter:(id)filter configuration:(id)cfg
             completionHandler:(void (^)(CGImageRef, NSError *))h {
  (void)filter; (void)cfg; (void)h;
}
@end
// [I] stub 实类从不实例化——仅向编译器声明选择子签名；运行时把 SCK Class 对象
// （NSClassFromString 结果）cast 到 stub 指针后发消息，objc_msgSend 按 SCK 真类分发。
// SCK 需显式 dlopen（NSClassFromString 不自动加载未链 framework；系统 framework 双加载
// 同一 image，与官方 addon 共存无冲突）
static bool g_pipSCKLoaded = false;
static bool PipSCKFrameworkLoaded() {
  if (g_pipSCKLoaded) return true;
  void *h = dlopen(
      "/System/Library/Frameworks/ScreenCaptureKit.framework/Versions/A/ScreenCaptureKit",
      RTLD_LAZY | RTLD_LOCAL);
  if (h == nullptr) return false;
  g_pipSCKLoaded = (NSClassFromString(@"SCScreenshotManager") != nil);
  return g_pipSCKLoaded;
}
static bool PipSCKAvailable() { return PipSCKFrameworkLoaded(); }

// ===== 前置声明（定义位于 DroraPipController 类扩展之后的全局块）=====
@class DroraPipController;
static CVReturn PipDisplayLinkCallback(CVDisplayLinkRef, const CVTimeStamp *,
                                       const CVTimeStamp *, CVOptionFlags, CVOptionFlags *,
                                       void *);
static CGEventRef PipInteractionEventTapCallback(CGEventTapProxy, CGEventType, CGEventRef,
                                                 void *);
static void PipEnqueueImageOnMain(DroraPipController *__strong ctl, CGImageRef img,
                                  uint64_t generation);
static bool PipWindowMatchesIdentity(uint32_t windowId, int32_t expectedPid,
                                     const std::string &expectedBundle);
static bool PipWindowIsOnscreen(uint32_t windowId);
static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle);
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag);
static bool PipStackContainsCtl(DroraPipController *ctl);
static void PipStackRemoveCtl(DroraPipController *ctl);
static void PipStackPushFrontUnlocked(DroraPipController *ctl);
static void PipSchedulePromotePanel(DroraPipController *ctl, BOOL byPointerDown);
static void PipDismissPanel(DroraPipController *ctl);
static void PipPostDistributedFrameNote(DroraPipController *ctl);
static void PipPostDistributedOwnershipNote(DroraPipController *ctl, uint32_t pwid, CGRect b);
static NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame);
struct PipPublishedBounds { CGRect bounds; uint8_t flag; };  // [S] 0x0f5227 mangled 符号
static std::mutex g_pipMutex;
static std::vector<DroraPipController *> g_pipPanels;  // [S] vector<ZcPipController*> 栈，front=lead
static std::vector<std::string> g_pipTargetDismissals;
static std::unordered_map<uint64_t, PipPublishedBounds> g_pipPublishedBounds;
static uint64_t g_pipGenerationCounter = 0;
static std::atomic<bool> g_pipOwnershipQueryUnhealthy{false};
'''

# ---------------------------------------------------------------------------
# OP-C：controller ivar 块替换（官方 ivar 族 + 原子计数 + 交互状态）
# ---------------------------------------------------------------------------
OP_C_OLD = '''@interface DroraPipController : NSObject {
  NSPanel *_panel;
  DroraPipImageView *_imageView;
  DroraPipCloseButtonView *_closeButton;
  DroraPipCompletionBadgeView *_completionBadge;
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
@end'''

OP_C_NEW = '''@interface DroraPipController : NSObject {
  NSPanel *_panel;
  DroraPipImageView *_imageView;
  DroraPipCloseButtonView *_closeButton;
  DroraPipCompletionBadgeView *_completionBadge;
  CVDisplayLinkRef _displayLink;  // [S] _displayLink ivar（官方帧泵=CVDisplayLink）
  dispatch_source_t _verifiedCaptureTimer;  // [S] "verified SCScreenshotManager timer started"
  id _verifiedFilter;  // [S] _verifiedFilter（SCContentFilter；经 SCK stub 动态类型 [I]）
  id _verifiedWindow;  // [S] _verifiedWindow（SCWindow）
  uint32_t _windowId;             // 展示身份（stopTarget/leadTarget 匹配键）
  uint32_t _presentationWindowId; // [S] presentationWindowId ivar（composite 展示窗）
  uint32_t _actualWindowId;       // 截图像源（composite 与展示身份分离，[S] actualWindowId）
  int32_t _expectedPid;
  NSString *_expectedBundleId;
  int _width, _height;
  int _requestedWidth, _requestedHeight;  // [S] requestedWidth/Height ivar
  BOOL _verified;  // [S] _verified ivar（verified 面板走 SCK 截帧路径）
  BOOL _identityVerifiedWindowIdCapture;  // [S] 同名 ivar（SCK 不可用回退窗口 id 截帧）
  BOOL _running;
  BOOL _groupHidden;
  BOOL _taskCompleted;
  BOOL _hasPresentedFrame;
  NSString *_groupKey;
  // —— 帧流健康度（[E] 官方偏移同族语义，反汇编逐条见各方法注释）——
  uint64_t _generation;                            // [E] +0x10（acceptsGeneration 比对源）
  std::atomic<uint64_t> _interactionGeneration; // [S] _interactionGeneration ivar
  std::atomic<int> _consecutiveCaptureFailures; // [S] +0x28：30 连败截帧熔断
  std::atomic<int> _consecutiveIdentityFailures;  // [S] +0x30：3 连败身份熔断
  std::atomic<uint64_t> _identityFailureEpoch;    // [S] +0x38：身份成功即 +1
  std::atomic<int64_t> _lastFrameActivityNs;      // [E] +0x60：2s 窗口时间戳
  std::atomic<int64_t> _lastLegacyCaptureTimeNs;  // [E] +0x48：lead 200ms/栈 1s 节流
  std::atomic<int64_t> _lastCaptureScheduleTimeNs;// [E] +0x58：2s 调度限速
  std::atomic<int> _captureInFlight;              // [E] +0x50：截帧 in-flight 门
  std::atomic<int> _pendingPresentations;         // [S] "budget exhausted" pending 计数
  std::atomic<uint8_t> _hideRequested;            // [E] +0xb50
  std::atomic<uint8_t> _captureHidden;            // [E] +0xb51
  // —— 交互监控（ownership monitor）——
  std::atomic<int> _interactionMonitorState;      // [E] +0x100：0 off/1 publishing/2 committed
  std::atomic<uint8_t> _interactionMonitorActive; // [E] +0x104
  std::atomic<uint64_t> _interactionVisibilityEpoch;  // [E] +0x108：拖拽增量时效门
  std::atomic<uint8_t> _interactionCancelled;     // [E] +0x114：几何取消手势置位
  std::mutex _interactionMutex;                      // [E] +0x118：官方 std::mutex 成员
  CFMachPortRef _eventTap;                           // [E] +0x158：listen-only CGEventTap
  CFRunLoopSourceRef _eventTapSource;
  std::atomic<uint8_t> _panelDragActive;          // [S] isPanelDragActive
  double _pendingDragDX, _pendingDragDY;             // [E] +0xb30：拖拽增量累积
  std::atomic<uint8_t> _pendingDragApply;         // [E] +0xb40
  int64_t _pendingDragEnqueueNs;                     // [E] +0xb48
  std::atomic<uint64_t> _readinessDeadlineEpoch;  // [E] +0xb58：3.5s deadline 时效
  std::atomic<int> _pendingVerifiedCaptures;      // [S] "verified … pending=%d"
  std::atomic<uint8_t> _verifiedStopping;         // [I] 预算熔断只记一次守卫
}
@end'''

# ---------------------------------------------------------------------------
# OP-D：类扩展 = 全方法面声明；其后为全局块（helpers + 两个回调 + enqueue + 拖拽内容视图）
# ---------------------------------------------------------------------------
OP_D_OLD = '''@interface DroraPipController ()
@property (nonatomic, retain) NSPanel *panel;
@property (nonatomic, retain) DroraPipImageView *imageView;
@property (nonatomic, retain) DroraPipCloseButtonView *closeButton;
@property (nonatomic, retain) DroraPipCompletionBadgeView *completionBadge;
@property (nonatomic, retain) dispatch_source_t frameTimer;
@property (nonatomic, copy) NSString *expectedBundleId;
@end
@implementation DroraPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            completionBadge = _completionBadge, frameTimer = _frameTimer,
            expectedBundleId = _expectedBundleId;'''

OP_D_NEW = '''@interface DroraPipController ()
@property (nonatomic, retain) NSPanel *panel;
@property (nonatomic, retain) DroraPipImageView *imageView;
@property (nonatomic, retain) DroraPipCloseButtonView *closeButton;
@property (nonatomic, retain) DroraPipCompletionBadgeView *completionBadge;
@property (nonatomic, retain) dispatch_source_t verifiedCaptureTimer;
@property (nonatomic, retain) id verifiedFilter;
@property (nonatomic, retain) id verifiedWindow;
@property (nonatomic, copy) NSString *expectedBundleId;
// —— 方法面（供 @implementation 内前向引用与下方全局 helper 调用；全部对应官方
//    ZcPipController 选择子，见各实现处 [S] 注释）——
- (void)setVerifiedMode:(BOOL)verified scWindow:(id)scWindow scFilter:(id)scFilter;
- (void)startOnUI;
- (void)stopOnUI;
- (void)freezeCapture;
- (void)unfreezeCapture;
- (BOOL)buildPanelOnUI:(int)width height:(int)height;
- (void)closeTapped:(id)sender;
- (void)presentFrame:(CGImageRef)image;
- (BOOL)shouldCaptureLegacyFrame;
- (void)scheduleWindowIdCaptureForGeneration:(uint64_t)gen;
- (void)runWindowIdCaptureForGeneration:(uint64_t)gen;
- (void)requestHideForGeneration:(uint64_t)gen;
- (void)hideCaptureUntilNextFrame;
- (void)noteDisplayLinkFrameFailureForGeneration:(uint64_t)gen immediate:(BOOL)immediate;
- (void)noteDisplayLinkFrameSuccess;
- (void)noteDisplayLinkIdentityFailureForGeneration:(uint64_t)gen;
- (void)noteDisplayLinkIdentitySuccess;
- (void)syncVerifiedGeometryToSourceBounds:(CGRect)srcBounds;
- (BOOL)startDisplayLinkLocked;
- (void)stopDisplayLinkLocked;
- (void)stopVerifiedCaptureTimerLocked;
- (uint64_t)currentGeneration;
- (BOOL)acceptsGeneration:(uint64_t)gen;
- (BOOL)acceptsInteractionGeneration:(uint64_t)gen;
- (uint32_t)windowId;
- (uint32_t)actualWindowId;
- (int32_t)expectedPid;
- (BOOL)isRunningFlag;
- (BOOL)verifiedFlag;
- (BOOL)identityVerifiedWindowIdCaptureFlag;
- (BOOL)isPanelDragActive;
- (BOOL)hasPresentedFrameFlag;
- (int)noteQueuedPresentation;
- (void)notePresentationDrained;
- (void)noteVerifiedCaptureDrained;
- (NSString *)groupKeyOfPanel;
- (NSString *)expectedBundleIdOfPanel;
- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle;
- (void)setGroupHidden:(BOOL)hidden;
- (void)showTaskCompletionBadge:(BOOL)success;
- (void)layoutCloseButton;
- (void)windowDidMove:(NSNotification *)n;
- (void)windowDidResize:(NSNotification *)n;
- (void)windowDidChangeScreen:(NSNotification *)n;
- (void)screenParametersDidChange:(NSNotification *)n;
- (void)startInteractionMonitor;
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen attempt:(int)attempt;
- (void)commitInteractionMonitorForGeneration:(uint64_t)gen
                               panelWindowId:(uint32_t)pwid
                                      bounds:(CGRect)b;
- (void)scheduleInteractionReadinessDeadline;
- (void)failInteractionMonitorForGeneration:(uint64_t)gen;
- (BOOL)isInteractionReady;
- (void)stopInteractionMonitor;
- (void)handleInteractionEventType:(int)type event:(CGEventRef)event;
- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen;
- (void)beginPanelDragWithEvent:(NSEvent *)downEvent;
- (void)enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:(uint64_t)epoch;
- (void)applyQueuedInteractionForGeneration:(uint64_t)gen visibilityEpoch:(uint64_t)epoch;
- (void)refreshInteractionOwnershipSampleAfterDrag;
- (void)activateTargetForDoubleClick;
- (void)notePointerDownOnPanel;
- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect;
- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen;
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg;
- (void)startVerifiedScreenshotPipeline;
@end

// ===== PiP 全局 helper 与回调（置于类扩展之后：控制器方法面可见；@implementation 之前：
// 控制器方法体可引用）=====
// [S] PipTargetKey（"%s|%d:%u" 0xaeca0 键格式逐字）
static std::string PipTargetKey(uint32_t wid, int32_t pid, const std::string &bundle) {
  char buf[512];
  snprintf(buf, sizeof(buf), "%s|%d:%u", bundle.c_str(), pid, wid);
  return std::string(buf);
}
// [S] PipStackSetPublishedBounds(ctl, CGRect, bool)（0x0f57d2 同名符号）
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag) {
  if (ctl == nil) return;
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipPublishedBounds[[ctl windowId]] = PipPublishedBounds{b, flag ? (uint8_t)1 : (uint8_t)0};
}
// 调用方持 g_pipMutex
static bool PipStackContainsCtl(DroraPipController *ctl) {
  for (DroraPipController *p : g_pipPanels)
    if (p == ctl) return true;
  return false;
}
// [S] PipStackRemove 同名语义：栈移除 + published bounds 清（熔断/停面主队列侧调用）
static void PipStackRemoveCtl(DroraPipController *ctl) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it);
      g_pipPublishedBounds.erase([ctl windowId]);
      return;
    }
  }
}
// [E] PipStackPushFront cap=4（0x889c0 cmp #0x20 字节=8 指针×4；超限逐出最旧非 lead，
// [S] "PiP stack cap reached; evicting oldest non-lead panel" 0xaf087）；调用方持锁
static void PipStackPushFrontUnlocked(DroraPipController *ctl) {
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it);
      break;
    }
  }
  g_pipPanels.insert(g_pipPanels.begin(), ctl);
  if (g_pipPanels.size() > 4) {
    PipLog("PiP stack cap reached; evicting oldest non-lead panel");  // [S]
    DroraPipController *victim = g_pipPanels.back();
    if (victim != nullptr && victim != g_pipPanels.front()) {
      g_pipPanels.pop_back();
      g_pipPublishedBounds.erase([victim windowId]);
      [victim retain];
      dispatch_async(dispatch_get_main_queue(), ^{
        [victim stopOnUI];
        [victim release];
      });
    }
  }
}
// [S] PipPromotePanel（0x0aeb0a 签名；断言 0xaeb3a；"withheld" 0xaeb59；"promoted by
// pointer-down" 0xaeca9）
static void PipPromotePanelNow(DroraPipController *ctl, bool byPointerDown) {
  if (pthread_main_np() != 1) {
    PipLog("PiP promotion must run on main");  // [S]
    return;
  }
  if (![ctl hasPresentedFrameFlag]) {
    PipLog("PiP promotion withheld: no frame presented yet");  // [S]
    return;
  }
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    PipStackPushFrontUnlocked(ctl);
  }
  if (byPointerDown) PipLog("PiP panel promoted by pointer-down wid=%u", [ctl windowId]);  // [S]
}
// [S] PipSchedulePromotePanel(ZcPipController*, BOOL)（符号 0x7ae40）
static void PipSchedulePromotePanel(DroraPipController *ctl, BOOL byPointerDown) {
  [ctl retain];
  bool pd = byPointerDown != NO;
  dispatch_async(dispatch_get_main_queue(), ^{
    PipPromotePanelNow(ctl, pd);
    [ctl release];
  });
}
// [S] PipDismissPanel（0x0aec12 签名；断言 0xaec42；"closed by user" 0xaec67）：
// close 按钮 → per-target dismiss（键 "%s|%d:%u"）+ 栈移除 + 停面
static void PipDismissPanel(DroraPipController *ctl) {
  uint32_t wid = 0;
  int32_t pid = 0;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    wid = [ctl windowId];
    pid = [ctl expectedPid];
    std::string group = std::string([[ctl groupKeyOfPanel] UTF8String] ?: "");
    std::string key = PipTargetKey(wid, pid, group);  // [S] "%s|%d:%u"
    bool present = false;
    for (const std::string &k : g_pipTargetDismissals)
      if (k == key) { present = true; break; }
    if (!present) g_pipTargetDismissals.push_back(key);
    for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
      if (*it == ctl) {
        g_pipPanels.erase(it);
        break;
      }
    }
  }
  if (pthread_main_np() == 1) {
    // [S] "PiP panel dismissal must run on main" 0xaec42 为官方非主线程断言文案（本路径
    // 恒主线程——close 按钮事件仅在主线程到达，此处不重复记录）
    PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);  // [S] 0xaec67
    [ctl stopOnUI];
    [ctl release];  // 栈内引用释放（入栈时 retain）
  } else {
    dispatch_async(dispatch_get_main_queue(), ^{
      PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);
      [ctl stopOnUI];
      [ctl release];
    });
  }
}
// [E] CG 身份复核：窗口存在 + ownerPID 匹配 + bundle 匹配（verified 逐帧复核同判据）
static bool PipWindowMatchesIdentity(uint32_t windowId, int32_t expectedPid,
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
    found = true;
    if (expectedPid > 0) {
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr)
        CFNumberGetValue(r, kCFNumberIntType, &ownerPid);
      if (ownerPid != expectedPid) { found = false; break; }
      if (!expectedBundle.empty()) {
        NSRunningApplication *app =
            [NSRunningApplication runningApplicationWithProcessIdentifier:ownerPid];
        NSString *bid = [app bundleIdentifier];
        if (bid == nil || expectedBundle != std::string([bid UTF8String])) { found = false; break; }
      }
    }
  }
  CFRelease(list);
  return found;
}
// [I] 面板可见性（commit 判据；官方同用 windowserver 查询族 "windowserver_frontmost" 串）
static bool PipWindowIsOnscreen(uint32_t windowId) {
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID);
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
// [S] 分布式通知（dev.zcode.cua-helper.pip-frames 0xacdad / pip-input-ownership 0xacdec；
// payload 官方不可取证 → nil [I]）
static void PipPostDistributedFrameNote(DroraPipController *ctl) {
  (void)ctl;
  [[NSDistributedNotificationCenter notificationCenterForType:NSLocalNotificationCenterType]
      postNotificationName:@"dev.zcode.cua-helper.pip-frames"
                    object:nil
                  userInfo:nil
        deliverImmediately:YES];
}
static void PipPostDistributedOwnershipNote(DroraPipController *ctl, uint32_t pwid, CGRect b) {
  (void)ctl; (void)pwid; (void)b;
  [[NSDistributedNotificationCenter notificationCenterForType:NSLocalNotificationCenterType]
      postNotificationName:@"dev.zcode.cua-helper.pip-input-ownership"
                    object:nil
                  userInfo:nil
        deliverImmediately:YES];
}
// [S] ClampPipBoundsToVisibleScreens 同名（bounds 夹回可视屏族；多屏就近夹边）
static NSRect ClampPipBoundsToVisibleScreensGlobal(NSRect frame) {
  for (NSScreen *scr in [NSScreen screens]) {
    NSRect v = [scr visibleFrame];
    if (NSMidX(frame) >= v.origin.x && NSMidX(frame) <= v.origin.x + v.size.width &&
        NSMidY(frame) >= v.origin.y && NSMidY(frame) <= v.origin.y + v.size.height)
      return frame;  // 中心点所在屏不动
  }
  NSScreen *best = nil;
  CGFloat bestDist = MAXFLOAT;
  for (NSScreen *scr in [NSScreen screens]) {
    NSRect v = [scr visibleFrame];
    CGFloat dist = hypot(NSMidX(frame) - NSMidX(v), NSMidY(frame) - NSMidY(v));
    if (dist < bestDist) {
      bestDist = dist;
      best = scr;
    }
  }
  if (best == nil) return frame;
  NSRect v = [best visibleFrame];
  frame.origin.x = MAX(v.origin.x + 8, MIN(frame.origin.x, v.origin.x + v.size.width - frame.size.width - 8));
  frame.origin.y = MAX(v.origin.y + 8, MIN(frame.origin.y, v.origin.y + v.size.height - frame.size.height - 8));
  return frame;
}
// [S] enqueueImageForPresentation:generation:（符号 0x7f7082）：截帧后台 → 主线程投递，
// generation 过期帧丢弃。无泵宿主（node）主队列死信：限流计数防积压 + pending 预算熔断
// （[S] "legacy capture budget exhausted; stopping wid=%u"）。
static std::atomic<int> g_pipMainInFlight{0};
static void PipEnqueueImageOnMain(DroraPipController *__strong ctl, CGImageRef img,
                                  uint64_t generation) {
  if (img == nullptr) return;
  if (g_pipMainInFlight.load() > 4) { CGImageRelease(img); return; }  // 无泵宿主防积压
  g_pipMainInFlight.fetch_add(1);
  [ctl retain];
  int pending = [ctl noteQueuedPresentation];
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      // 所有权：presentFrame: 内部 CGImageRelease（[S] presentFrame 语义）；面板已停/世代
      // 过期时此处释放。双重释放曾致 EXC_BREAKPOINT（node-2026-11-20-121856.ips）
      if ([ctl isRunningFlag] && [ctl acceptsGeneration:generation]) [ctl presentFrame:img];
      else CGImageRelease(img);
    }
    [ctl notePresentationDrained];
    [ctl release];
    g_pipMainInFlight.fetch_sub(1);
  });
  if (pending > 8) {  // [S] 预算耗尽自停（pending 积压=无泵宿主，官方同出口）；阈值 [I] 8
    PipLog("legacy capture budget exhausted; stopping wid=%u", [ctl windowId]);
    [ctl retain];
    dispatch_async(dispatch_get_main_queue(), ^{
      [ctl stopOnUI];
      PipStackRemoveCtl(ctl);
      [ctl release];
    });
  }
}
// ===== CVDisplayLink 帧泵回调（[E] DisplayLinkCallback 0x8165c 反汇编逐条）：
// 每 tick——verified 面板走 SCK 路径（display link 不截帧），identity fallback 与 legacy
// 走窗口 id 截帧；节流/拖拽/遮蔽门全在 shouldCaptureLegacyFrame。=====
static CVReturn PipDisplayLinkCallback(CVDisplayLinkRef link, const CVTimeStamp *nowTs,
                                       const CVTimeStamp *outTs, CVOptionFlags flagsIn,
                                       CVOptionFlags *flagsOut, void *userInfo) {
  (void)link; (void)nowTs; (void)outTs; (void)flagsIn; (void)flagsOut;
  DroraPipController *ctl = (DroraPipController *)userInfo;  // [E] 官方 retain/use/release
  [ctl retain];
  uint64_t gen = [ctl currentGeneration];
  if (![ctl verifiedFlag] || [ctl identityVerifiedWindowIdCaptureFlag]) {  // [E] 0x81684
    if ([ctl acceptsGeneration:gen] && [ctl shouldCaptureLegacyFrame])
      [ctl scheduleWindowIdCaptureForGeneration:gen];  // [S] 同名方法
  }
  [ctl release];
  return 0;  // kCVReturnSuccess
}
// [E] listen-only tap 回调（官方 handleInteractionEventType:event: 0x796c4 为合成事件注入
// 握手——真实注入属安全边界外；本仓安全子集：tap 失活自愈 + down 命中提升 + 拖拽增量）
static CGEventRef PipInteractionEventTapCallback(CGEventTapProxy proxy, CGEventType type,
                                                 CGEventRef event, void *userInfo) {
  (void)proxy;
  DroraPipController *ctl = (DroraPipController *)userInfo;
  if (ctl == nil) return event;
  [ctl retain];
  @try {
    [ctl handleInteractionEventType:(int)type event:event];
  } @catch (id e) {
    (void)e;
  }
  [ctl release];
  return event;  // listen-only：不改不吞事件
}

// ===== 面板内容视图（NSEvent 泵拖拽宿主；官方无同名类——官方拖拽走事件 tap 增量，
// 本仓按批次指令以 NSTrackingArea/nextEventMatchingMask 形态承载 [I]）=====
@interface DroraPipPanelContentView : NSView {
  DroraPipController *_controller;  // assign：控制器拥有面板→内容视图，防环
}
- (void)setController:(DroraPipController *)ctl;
- (DroraPipController *)pipController;
@end
@implementation DroraPipPanelContentView
- (void)setController:(DroraPipController *)ctl { _controller = ctl; }
- (DroraPipController *)pipController { return _controller; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea *ta in [self trackingAreas]) [self removeTrackingArea:ta];
  NSTrackingArea *area = [[NSTrackingArea alloc]
      initWithRect:[self bounds]
           options:NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways |
                   NSTrackingEnabledDuringMouseDrag
             owner:self userInfo:nil];
  [self addTrackingArea:area];
  [area release];
}
- (void)mouseDown:(NSEvent *)event {
  DroraPipController *ctl = _controller;
  if (ctl == nil) return [super mouseDown:event];
  [ctl notePointerDownOnPanel];  // [S] "PiP panel promoted by pointer-down wid=%u"
  if ([event clickCount] >= 2) {
    [ctl activateTargetForDoubleClick];  // [S] 同名方法
    return;
  }
  // 无泵宿主（node）：本事件来自 PipPumpMainTick 短泵 sendEvent 而非真实 runloop 派发，
  // 进入 nextEventMatchingMask 模态等待会永久挂起 JS 线程（2026-11-20 探针实证）——
  // 官方 node 形态本就无交互（isInteractionReady 恒 false [E]），此处同样不进拖拽泵。
  if (NSApp == nil || ![NSApp isRunning]) return;
  [ctl beginPanelDragWithEvent:event];  // NSEvent 泵拖拽（官方同语义经 tap 增量）
}
@end

@implementation DroraPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            completionBadge = _completionBadge, verifiedCaptureTimer = _verifiedCaptureTimer,
            verifiedFilter = _verifiedFilter, verifiedWindow = _verifiedWindow,
            expectedBundleId = _expectedBundleId;'''

# ---------------------------------------------------------------------------
# OP-E：dealloc/访问器块替换
# ---------------------------------------------------------------------------
OP_E_OLD = '''- (void)dealloc {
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
- (NSString *)expectedBundleIdOfPanel { return _expectedBundleId == nil ? @"" : _expectedBundleId; }'''

OP_E_NEW = '''- (void)dealloc {
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  [self stopInteractionMonitor];
  self.panel = nil;  // MRR setter 置 nil → release
  self.imageView = nil;
  self.closeButton = nil;
  self.completionBadge = nil;
  self.verifiedFilter = nil;
  self.verifiedWindow = nil;
  self.expectedBundleId = nil;
  [_groupKey release];
  [super dealloc];
}
- (void)stopDisplayLinkLocked {
  if (_displayLink != nullptr) {
    if (g_pipCVStop != nullptr) g_pipCVStop(_displayLink);
    if (g_pipCVRelease != nullptr) g_pipCVRelease(_displayLink);
    _displayLink = nullptr;
  }
}
- (void)stopVerifiedCaptureTimerLocked {
  if (_verifiedCaptureTimer != NULL) {
    dispatch_source_cancel(_verifiedCaptureTimer);
    self.verifiedCaptureTimer = NULL;
  }
}
// [S] CVDisplayLink 启停（日志 0xae280 "CVDisplayLink started wid=%u" / 0xaeabb
// "legacy capture released wid=%u"）
- (BOOL)startDisplayLinkLocked {
  if (_displayLink != nullptr) return YES;
  PipLoadCoreVideoBridge();
  if (!g_pipCVBridgeReady) return NO;
  CVDisplayLinkRef link = nullptr;
  if (g_pipCVCreate(&link) != 0 || link == nullptr) return NO;
  if (g_pipCVSetDisplay(link, CGMainDisplayID()) != 0 ||
      g_pipCVSetCallback(link, PipDisplayLinkCallback, (__bridge void *)self) != 0) {
    g_pipCVRelease(link);
    return NO;
  }
  if (g_pipCVStart(link) != 0) {
    g_pipCVRelease(link);
    return NO;
  }
  _displayLink = link;
  PipLog("CVDisplayLink started wid=%u", _windowId);  // [S]
  return YES;
}
- (uint32_t)windowId { return _windowId; }
- (uint32_t)actualWindowId { return _actualWindowId; }
- (int32_t)expectedPid { return _expectedPid; }
- (BOOL)isRunningFlag { return _running; }
- (uint64_t)currentGeneration { return _generation; }             // [S] currentGeneration
- (BOOL)acceptsGeneration:(uint64_t)gen { return _running && _generation == gen; }  // [E] 0x73400
- (BOOL)acceptsInteractionGeneration:(uint64_t)gen {              // [S] 同名方法
  return [self isRunningFlag] && _interactionGeneration.load() == gen;
}
- (BOOL)verifiedFlag { return _verified; }
- (BOOL)identityVerifiedWindowIdCaptureFlag { return _identityVerifiedWindowIdCapture; }
- (BOOL)isPanelDragActive { return _panelDragActive.load() != 0; }  // [S] 同名方法
- (BOOL)hasPresentedFrameFlag { return _hasPresentedFrame; }
- (int)noteQueuedPresentation { return _pendingPresentations.fetch_add(1) + 1; }
- (void)notePresentationDrained { _pendingPresentations.fetch_sub(1); }
- (void)noteVerifiedCaptureDrained { _pendingVerifiedCaptures.fetch_sub(1); }
- (NSString *)groupKeyOfPanel { return _groupKey == nil ? @"" : _groupKey; }
- (NSString *)expectedBundleIdOfPanel { return _expectedBundleId == nil ? @"" : _expectedBundleId; }'''

# ---------------------------------------------------------------------------
# OP-B：presentFrame→PipStartFrameTimerLocked 整块替换（控制器帧泵/熔断方法）
# ---------------------------------------------------------------------------
OP_B_OLD = '''// [S] -[ZcPipController presentFrame:]：目标窗口帧 → 内容图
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
static void PipEnqueueFrameOnMain(DroraPipController *__strong ctl, CGImageRef img) {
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
static void PipStartFrameTimerLocked(DroraPipController *__strong ctl) {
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
}'''

OP_B_NEW = '''// [S] -[ZcPipController presentFrame:]：帧 → 内容图。官方断言文案
// "PiP frame presentation must run on the main thread"（0xae099）。
- (void)presentFrame:(CGImageRef)image {
  if (image == nullptr) return;
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止防探针宿主崩溃
    PipLog("PiP frame presentation must run on the main thread");
    CGImageRelease(image);
    return;
  }
  if (_imageView != nil) {
    NSImage *img = [[NSImage alloc] initWithCGImage:image size:NSZeroSize];
    if (img != nil) {
      [_imageView setImage:img];
      [img release];
      [[_imageView window] display];  // 无 NSApp run → 无 update cycle，主动同步绘制
      PipPumpMainTick();
      _hideRequested.store(0);  // requestHide 复位（新帧已到）
      _captureHidden.store(0);
      [_imageView setHidden:NO];
      PipLog("pip.frame.present");  // [S] 0xaf2a6 事件名（signpost 族 [I] 映射为日志）
      if (!_hasPresentedFrame) {
        _hasPresentedFrame = YES;  // [S] hasPresentedFrame ivar
        PipPostDistributedFrameNote(self);  // [S] dev.zcode.cua-helper.pip-frames（payload [I]）
        [self startInteractionMonitor];     // 首帧后启动 ownership monitor（点位 [I]）
      }
      [self noteDisplayLinkFrameSuccess];   // [S] 帧成功复位连败 + 时间戳
    }
  }
  CGImageRelease(image);
}
// [S] -[ZcPipController shouldCaptureLegacyFrame]（0x734d0 反汇编 [E]）：
// 拖拽中冻结；hideRequested/hidden 字节门；节流 = lead 面板 200ms / 栈内其余 1s。
- (BOOL)shouldCaptureLegacyFrame {
  if ([self isPanelDragActive]) {
    PipLog("pip.capture.skipped.drag");  // [S] 0xaf2b8 事件名
    return NO;
  }
  if (_hideRequested.load() != 0) return NO;  // [E] +0xb50
  if (_captureHidden.load() != 0) return NO;  // [E] +0xb51
  int64_t nowNs = PipSteadyNs();
  bool isLead = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    isLead = !g_pipPanels.empty() && g_pipPanels.front() == self;
  }
  int64_t interval = isLead ? 200000000LL : 1000000000LL;  // [E] 0x735a4（200ms/1s）
  int64_t last = _lastLegacyCaptureTimeNs.load();
  if (last >= 1 && nowNs - last < interval) return NO;
  _lastLegacyCaptureTimeNs.store(nowNs);
  return YES;
}
// [S] -[ZcPipController scheduleWindowIdCaptureForGeneration:]（0x73600 [E]）：
// in-flight 原子门（+0x50）→ 2s 调度限速（+0x58）→ requestHide 先遮旧帧 → 后台截帧。
- (void)scheduleWindowIdCaptureForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;
  int64_t nowNs = PipSteadyNs();
  int idle = 0;
  if (!_captureInFlight.compare_exchange_strong(idle, 1)) return;  // [E] +0x50
  int64_t lastSched = _lastCaptureScheduleTimeNs.load();
  if (lastSched >= 1 && nowNs - lastSched < 2000000000LL) {  // [E] 2s 调度限速
    _captureInFlight.store(0);
    return;
  }
  _lastCaptureScheduleTimeNs.store(nowNs);
  // [E] 遮蔽门在截帧尝试完成时复位（worker 侧——见 runWindowIdCapture；此处只 requestHide
  // 先遮旧帧（0x73670），持续失败轮次仍可推进计数）
  [self requestHideForGeneration:gen];
  PipLog("legacy capture admitted wid=%u", _windowId);  // [S] 0xace6e
  [self retain];
  dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
    @autoreleasepool { [self runWindowIdCaptureForGeneration:gen]; }
    [self release];
  });
}
// 窗口 id 截帧 + 身份复核（后台线程；CG 纯 API 无主线程约束）。
- (void)runWindowIdCaptureForGeneration:(uint64_t)gen {
  bool identityOk = true;
  if (_expectedPid != 0)
    identityOk = PipWindowMatchesIdentity(_windowId, _expectedPid,
                                          std::string([_expectedBundleId UTF8String] ?: ""));
  CGImageRef img = nullptr;
  if (identityOk) {
    uint32_t src = _actualWindowId != 0 ? _actualWindowId : _windowId;
    img = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                  (CGWindowID)src, kCGWindowImageNominalResolution);
  }
  int hasImage = img != nullptr ? 1 : 0;
  PipLog("legacy capture returned wid=%u image=%d", _windowId, hasImage);  // [S] 0xace8d
  // [E] 官方线程模型：连败计数在截帧线程原子累加（note* 内部仅最终 stop 块投主队列——
  // 无泵宿主死信、面板存活=官方 node 形态）；present 路径才需主线程。
  if (!identityOk) {
    // [S] 身份失配 → 逐帧复核走 3 连败熔断（"verified fallback identity invalid" 路径）
    [self noteDisplayLinkIdentityFailureForGeneration:gen];
    _hideRequested.store(0);  // 本轮尝试结束：遮蔽门复位（下轮 tick 可再捕获；否则计数卡死 1）
    _captureHidden.store(0);
  } else if (img == nullptr) {
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
    _hideRequested.store(0);
    _captureHidden.store(0);
  } else {
    // 遮蔽门在本轮尝试完成时复位（含成功路径——presentFrame 内的复位为幂等兜底）；
    // 无泵宿主 present 死信下若只在 present 复位，门永置位 → 截帧环停摆（连败永不累积）
    _hideRequested.store(0);
    _captureHidden.store(0);
    [self retain];
    CGImageRef captured = img;
    dispatch_async(dispatch_get_main_queue(), ^{
      @autoreleasepool {
        if ([self acceptsGeneration:gen]) {
          PipEnqueueImageOnMain(self, captured, gen);  // 所有权移交 presentFrame:（其内部释放）
        } else {
          CGImageRelease(captured);  // 世代过期：所有权归本块
        }
      }
      [self release];
    });
  }
  _captureInFlight.store(0);
}
// [S] -[ZcPipController requestHideForGeneration:]（0x7f7161）+ hideCaptureUntilNextFrame
// （0x7f718e；断言文案 "PiP capture hiding must run on the main thread" 0xae049）：
// 截帧前遮旧帧；presentFrame 新帧到达后复位。
- (void)requestHideForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;
  _hideRequested.store(1);
  if (pthread_main_np() == 1) {
    [self hideCaptureUntilNextFrame];
  } else {
    [self retain];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self hideCaptureUntilNextFrame];
      [self release];
    });
  }
}
- (void)hideCaptureUntilNextFrame {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert 文案 [S]；日志代中止
    PipLog("PiP capture hiding must run on the main thread");
    return;
  }
  _captureHidden.store(1);
  if (_imageView != nil && _hasPresentedFrame) {
    [_imageView setHidden:YES];  // 旧帧遮蔽，直到下一帧 present 复位
    PipPumpMainTick();
  }
}
// [S] -[ZcPipController noteDisplayLinkFrameFailureForGeneration:immediate:]
// （0x7ff98 反汇编 [E] 逐条）：已隐藏早退 ×2 字节 → 连败 +1（2s 窗口内且 <9 且非
// immediate 则不动作）→ requestHide → 第 30 连败（旧值 29）派发主队列熔断块
// （栈成员 + generation + 计数≥30 守卫）→ 日志 + stop + PipStackRemove。
- (void)noteDisplayLinkFrameFailureForGeneration:(uint64_t)gen immediate:(BOOL)immediate {
  if (_captureHidden.load() != 0) return;   // [E] +0xb51
  if (_hideRequested.load() != 0) return;   // [E] +0xb50
  int prev = _consecutiveCaptureFailures.fetch_add(1);
  int64_t nowNs = PipSteadyNs();
  int64_t lastActivity = _lastFrameActivityNs.load();
  bool withinWindow = lastActivity >= 1 && (nowNs - lastActivity) < 2000000000LL;  // [E] 2s 窗口
  _lastFrameActivityNs.store(nowNs);
  bool act = (immediate || !withinWindow || prev >= 9);  // [E] 0x80034-0x80040
  if (!act) return;
  [self requestHideForGeneration:gen];
  if (prev != 29) return;  // [E] 0x1d=29 → 第 30 连败触发
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    bool found = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); found = PipStackContainsCtl(self); }
    if (found && [self acceptsGeneration:gen] &&
        self->_consecutiveCaptureFailures.load() >= 30) {  // [E] ≥0x1e
      PipLog("persistent PiP capture failures; stopping wid=%u failures=%d",  // [S] 0xadf98
             [self windowId], (int)self->_consecutiveCaptureFailures.load());
      [self stopOnUI];
      PipStackRemoveCtl(self);
    }
    [self release];
  });
}
// [S] -[ZcPipController noteDisplayLinkFrameSuccess]（0x804e4 [E]）：
// 连败清零 + 帧活动时间戳刷新。
- (void)noteDisplayLinkFrameSuccess {
  _consecutiveCaptureFailures.store(0);
  _lastFrameActivityNs.store(PipSteadyNs());
}
// [S] -[ZcPipController noteDisplayLinkIdentityFailureForGeneration:]（0x80270 [E]）：
// requestHide → 连败 +1（旧值 2=第 3 连败才派发）→ 主队列块守卫
// （栈成员 + acceptsGeneration + identityFailureEpoch 未变 + 计数≥3）→ 日志 + stop + 移除。
- (void)noteDisplayLinkIdentityFailureForGeneration:(uint64_t)gen {
  [self requestHideForGeneration:gen];
  int prev = _consecutiveIdentityFailures.fetch_add(1);
  uint64_t epoch = _identityFailureEpoch.load();  // [E] 块捕获 epoch
  if (prev != 2) return;                          // [E] 第 3 连败触发
  [self retain];
  dispatch_async(dispatch_get_main_queue(), ^{
    bool found = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); found = PipStackContainsCtl(self); }
    if (found && [self acceptsGeneration:gen] &&
        self->_identityFailureEpoch.load() == epoch &&  // [E] 期间无成功即 epoch 未变
        self->_consecutiveIdentityFailures.load() >= 3) {
      PipLog("verified fallback identity invalid; stopping wid=%u pid=%d failures=%d",  // [S] 0xadfd5
             [self windowId], [self expectedPid],
             (int)self->_consecutiveIdentityFailures.load());
      [self stopOnUI];
      PipStackRemoveCtl(self);
    }
    [self release];
  });
}
// [S] -[ZcPipController noteDisplayLinkIdentitySuccess]（0x804cc [E]）：
// 身份连败清零 + _identityFailureEpoch 自增（使在途失败块失配作废）。
- (void)noteDisplayLinkIdentitySuccess {
  _consecutiveIdentityFailures.store(0);
  _identityFailureEpoch.fetch_add(1);
}
// [S] -[ZcPipController syncVerifiedGeometryToSourceBounds:]（0xf6d5f；日志 0xaded0/
// 0xadf01/0xadf2f [S]）：源窗尺寸变化 → 面板同步缩放；拖拽中延后。
- (void)syncVerifiedGeometryToSourceBounds:(CGRect)srcBounds {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert 文案 [S]；日志代中止
    PipLog("PiP geometry updates must run on the main thread");
    return;
  }
  if ([self isPanelDragActive]) {
    PipLog("geometry sync deferred during active PiP drag");  // [S] 0xadf01
    return;
  }
  if (_panel == nil || srcBounds.size.width <= 0 || srcBounds.size.height <= 0) return;
  if (_width <= 0 || _height <= 0) return;
  double s = MIN((double)_width / srcBounds.size.width, (double)_height / srcBounds.size.height);
  int dw = (int)MAX(1.0, srcBounds.size.width * s), dh = (int)MAX(1.0, srcBounds.size.height * s);
  if (dw == _width && dh == _height) return;
  // [I] 等比缩到面板当前尺寸框架内（官方 fill 语义细节不可观测）
  PipLog("geometry synced source=%.0fx%.0f pip=%dx%d",  // [S] 0xadf2f
         srcBounds.size.width, srcBounds.size.height, dw, dh);
  [_imageView setFrameSize:NSMakeSize(dw, dh)];
  [self layoutCloseButton];
  PipStackSetPublishedBounds(self, [_panel frame], false);
}'''

# ---------------------------------------------------------------------------
# OP-F：buildPanelOnUI 尾部（contentView/delegate/通知接线 + 官方位置日志）
# ---------------------------------------------------------------------------
OP_F_OLD = '''  self.panel = panel;
  self.imageView = iv;
  self.closeButton = cb;
  self.completionBadge = badge;
  [iv release];
  [cb release];
  [badge release];
  [panel release];
  [panel orderFrontRegardless];
  PipPumpMainTick();  // 惰性提交落地（0x0 bounds 修复）'''

OP_F_NEW = '''  // [S] "NSPanel created hidden mode=%s"（0xaceb5）+ 面板内容视图（NSEvent 泵拖拽宿主）
  DroraPipPanelContentView *contentView =
      [[DroraPipPanelContentView alloc] initWithFrame:NSMakeRect(0, 0, width, height)];
  [contentView setController:self];
  [content addSubview:contentView positioned:NSWindowBelow relativeTo:nil];
  [contentView release];
  self.panel = panel;
  self.imageView = iv;
  self.closeButton = cb;
  self.completionBadge = badge;
  [iv release];
  [cb release];
  [badge release];
  [panel release];
  [panel setDelegate:self];  // [S] windowDidMove/Resize/DidChangeScreen:（NSWindowDelegate）
  PipLog("NSPanel created hidden mode=%s",
         _verified ? (_identityVerifiedWindowIdCapture ? "verified-fallback" : "verified")
                   : "legacy");  // [S]（mode 串 [I]）
  [panel orderFrontRegardless];
  PipPumpMainTick();  // 惰性提交落地（0x0 bounds 修复）
  PipLog("position: x=%.0f y=%.0f (visible-screen anchor)",  // [S] 0xaeada
         frame.origin.x, frame.origin.y);
  // [S] screenParametersDidChange:（NSApplicationDidChangeScreenParametersNotification）
  [[NSNotificationCenter defaultCenter] addObserver:self
                                           selector:@selector(screenParametersDidChange:)
                                               name:NSApplicationDidChangeScreenParametersNotification
                                             object:nil];
  PipStackSetPublishedBounds(self, frame, true);'''

# ---------------------------------------------------------------------------
# OP-G：closeTapped → PipDismissPanel
# ---------------------------------------------------------------------------
OP_G_OLD = '''- (void)closeTapped:(id)sender {
  // [S] PipDismissPanel 路径：close 按钮 → per-target dismiss + 栈移除 + 停面
  (void)sender;
  PipNotePanelClosed(self);
}'''

OP_G_NEW = '''- (void)closeTapped:(id)sender {
  // [S] PipDismissPanel 路径（0x0aec12 符号 + 文案 0xaec67）：
  // close 按钮 → per-target dismiss + 栈移除 + 停面
  (void)sender;
  PipDismissPanel(self);
}'''

# ---------------------------------------------------------------------------
# OP-H：startOnUI/stopOnUI 替换
# ---------------------------------------------------------------------------
OP_H_OLD = '''- (void)startOnUI {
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
- (void)resetConsecutiveCaptureFailures { _consecutiveCaptureFailures = 0; }'''

OP_H_NEW = '''- (void)startOnUI {
  // 调用方=宿主主线程（JS 调用线程；NSWindow 主线程断言）。
  _running = YES;  // [S] _running ivar
  _generation = ++g_pipGenerationCounter;  // [S] _generation/currentGeneration（每次 start 新）
  if (_verified && _verifiedFilter != nil) {
    // [S] verified 路径：SCScreenshotManager 截帧（"verified SCScreenshotManager timer
    // started wid=%u pid=%d" 0xae49c）；身份复核 3 连败同族（"verified identity invalid;
    // stopping wid=%u pid=%d failures=%d" 0xae401 [I] 同阈值）
    [self startVerifiedScreenshotPipeline];
    return;
  }
  if (_verified) {
    // [S] SCK 不可用回退：identity-verified window-id 截帧（"identity-verified window-id
    // capture started wid=%u pid=%d" 0xae368）——display link 驱动 + 逐帧身份复核。
    _identityVerifiedWindowIdCapture = YES;
    PipLog("identity-verified window-id capture started wid=%u pid=%d", _windowId, _expectedPid);
  }
  // 首帧同步 present（渲染链路立即可见；官方 pipStart 同步首帧同构）
  uint32_t src0 = _actualWindowId != 0 ? _actualWindowId : _windowId;
  CGImageRef first = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                             (CGWindowID)src0, kCGWindowImageNominalResolution);
  if (first != nullptr) {
    [self presentFrame:first];
  } else {
    [self noteDisplayLinkFrameFailureForGeneration:_generation immediate:YES];
  }
  if (_expectedPid == 0 ||
      PipWindowMatchesIdentity(_windowId, _expectedPid,
                               std::string([_expectedBundleId UTF8String] ?: "")))
    [self noteDisplayLinkIdentitySuccess];
  [self startDisplayLinkLocked];  // [S] CVDisplayLink 帧泵
}
// [S] -[ZcPipController stop]（断言文案 "PiP UI must stop on the main thread" 0xae4ed +
// "pip_stop" 0xae516 + "PiP completion tore down a mirror that never presented a frame"
// 0xae554 + "legacy capture released wid=%u" 0xaeabb）
- (void)stopOnUI {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP UI must stop on the main thread");
    return;
  }
  bool wasLegacy = !_verified || _identityVerifiedWindowIdCapture;
  _running = NO;
  [self stopInteractionMonitor];  // [S] stopInteractionMonitor
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  if (wasLegacy) PipLog("legacy capture released wid=%u", _windowId);  // [S]
  if (!_hasPresentedFrame)
    PipLog("PiP completion tore down a mirror that never presented a frame");  // [S]
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  if (_panel != nil) {
    [_panel orderOut:nil];
    PipPumpMainTick();
    [_panel close];
    self.panel = nil;
    self.imageView = nil;
    self.closeButton = nil;
    self.completionBadge = nil;
  }
  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipPublishedBounds.erase(_windowId); }
  PipLog("pip_stop");  // [S]
}'''

# ---------------------------------------------------------------------------
# OP-I：freeze/group/badge/NSWindowDelegate 方法
# ---------------------------------------------------------------------------
OP_I_OLD = '''// [S] -[ZcPipController setGroupHidden:]：freeze 组 → 面板隐藏（栈位保留）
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
}'''

OP_I_NEW = '''// [S] -[ZcPipController freezeCapture]（0xacf5f；文案 0xacf80/0xacfa4）：
// 会话结束冻结截帧（taskCompleted 配对文案 "PiP task completed badge shown; capture
// frozen" 0xad01d）
- (void)freezeCapture {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP capture freeze must run on main");
    return;
  }
  [self stopDisplayLinkLocked];
  [self stopVerifiedCaptureTimerLocked];
  PipLog("PiP capture frozen (session ended)");  // [S]
}
- (void)unfreezeCapture {
  if (!_taskCompleted) [self startDisplayLinkLocked];
}
// [S] -[ZcPipController setGroupHidden:]（0xacee4；文案 0xacf07/0xacf15/0xacf3e/0xacf4f）：
// freeze 组 → 面板隐藏（栈位保留）
- (void)setGroupHidden:(BOOL)hidden {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP group visibility must change on main");
    return;
  }
  _groupHidden = (BOOL)hidden;
  if (_panel == nil) return;
  if (hidden) {
    PipLog("PiP group hidden");  // [S]
    [_panel orderOut:nil];
    PipPumpMainTick();
  } else if (!_taskCompleted) {
    PipLog("PiP group shown");  // [S]
    [_panel orderFrontRegardless];
    PipPumpMainTick();
  }
}
// [S] -[ZcPipController showTaskCompletionBadge]（0xacfc7；文案 0xacff2/0xad01d）
- (void)showTaskCompletionBadge:(BOOL)success {
  if (pthread_main_np() != 1) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP completion badge must be added on main");
    return;
  }
  _taskCompleted = YES;
  [_completionBadge setSuccess:(BOOL)success];
  [_completionBadge setHidden:NO];
  [_completionBadge setNeedsDisplay:YES];
  PipPumpMainTick();
  PipLog("PiP task completed badge shown; capture frozen");  // [S]
  [self freezeCapture];  // [S] badge 与 capture frozen 官方配对
}
// [S] layoutCloseButton（0xf575b）：尺寸变化后重排 close 按钮/徽章
- (void)layoutCloseButton {
  if (_closeButton == nil || _panel == nil) return;
  NSRect b = [[_panel contentView] bounds];
  [_closeButton setFrame:NSMakeRect(b.size.width - 24, b.size.height - 24, 18, 18)];
  if (_completionBadge != nil)
    [_completionBadge setFrame:NSMakeRect(b.size.width - 42, 8, 34, 20)];
}
// [S] NSWindowDelegate 四通知（windowDidMove/Resize/DidChangeScreen:/
// screenParametersDidChange:；断言文案 0xae0cc-0xae1f5 [S] 逐字）
- (void)windowDidMove:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP window moves must run on the main thread"); return; }
  if (_panel != nil) PipStackSetPublishedBounds(self, [_panel frame], false);
}
- (void)windowDidResize:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP window resizes must run on the main thread"); return; }
  [self layoutCloseButton];
  if (_panel != nil) PipStackSetPublishedBounds(self, [_panel frame], false);
}
- (void)windowDidChangeScreen:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP screen changes must run on the main thread"); return; }
}
- (void)screenParametersDidChange:(NSNotification *)n {
  (void)n;
  if (pthread_main_np() != 1) { PipLog("PiP screen topology changes must run on main"); return; }
  if (_panel != nil) {
    NSRect clamped = ClampPipBoundsToVisibleScreensGlobal([_panel frame]);
    [_panel setFrameOrigin:clamped.origin];
    PipPumpMainTick();
    PipStackSetPublishedBounds(self, [_panel frame], false);
  }
}'''

# ---------------------------------------------------------------------------
# OP-J：控制器交互/拖拽/verified 管线方法（matchesWindowId 后、@end 前插入）
# ---------------------------------------------------------------------------
OP_J_OLD = '''- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle {
  if (wid != _windowId) return NO;
  if (pid != _expectedPid) return NO;
  NSString *given = bundle == nil ? @"" : bundle;
  return [[self expectedBundleIdOfPanel] isEqualToString:given];
}
@end'''

OP_J_NEW = '''- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle {
  if (wid != _windowId) return NO;
  if (pid != _expectedPid) return NO;
  NSString *given = bundle == nil ? @"" : bundle;
  return [[self expectedBundleIdOfPanel] isEqualToString:given];
}
// ===== ownership monitor（[S] 方法族 + 断言文案逐字；内部机制经 [E] 反汇编对齐）=====
// 官方探针=exact-point 合成注入握手（prepareSyntheticPointerDownAtPoint: 真实注入，
// 本仓安全边界禁做）；此处以 listen-only 事件 tap + 面板可见性为 commit 判据，
// 就绪判据族与官方 isInteractionReady（0x7917c [E]）一致：running && active && state==2
// && !cancelled && tap CFMachPortIsValid+CGEventTapIsEnabled。
- (void)startInteractionMonitor {
  if (pthread_main_np() != 1) {  // [S] 0xad077（官方 NSAssert；日志代中止）
    PipLog("PiP input monitor must start on the main thread");
    return;
  }
  if (_panel == nil) return;
  if (g_pipOwnershipQueryUnhealthy.load()) {  // [E] 0x75de4 全局健康门（0xbc673 字节）
    PipLog("PiP interaction monitor refused while ownership query is unhealthy");  // [S] 0xad0a7
    [self stopOnUI];
    PipStackRemoveCtl(self);
    return;
  }
  int idle = 0;
  if (!_interactionMonitorState.compare_exchange_strong(idle, 1)) return;  // [E] 0→1
  uint64_t gen = _interactionGeneration.fetch_add(1) + 1;  // [E] +0xf8 自增取新值
  CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) |
                     CGEventMaskBit(kCGEventLeftMouseUp) |
                     CGEventMaskBit(kCGEventLeftMouseDragged);
  // listen-only：被动监听，不注入不修改任何事件（安全边界）
  CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,
                                       kCGEventTapOptionListenOnly, mask,
                                       PipInteractionEventTapCallback, (__bridge void *)self);
  if (tap == nullptr) {
    // node 无 TCC/辅助功能宿主：tap 不可建 → monitor 不可用（面板存活、ready=false，
    // 与官方 node 直调形态 [E] 一致）
    PipLog("PiP owning interaction event tap unavailable");  // [S] 0xad0ea
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
  if (src == nullptr) {
    PipLog("PiP owning interaction run-loop source unavailable");  // [S] 0xad117
    CFRelease(tap);
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  CFRunLoopAddSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
  CGEventTapEnable(tap, true);  // CGEventTapEnable 返回 void（[I] 官方以 IsEnabled 复核）
  if (!CGEventTapIsEnabled(tap)) {
    PipLog("PiP owning interaction event tap could not be enabled");  // [S] 0xad14a
    CFRunLoopRemoveSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
    CFRelease(src);
    CFRelease(tap);
    _interactionCancelled.store(1);
    _interactionMonitorState.store(0);
    return;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _eventTap = tap;
    _eventTapSource = src;
  }
  _interactionMonitorActive.store(1);
  [self scheduleInteractionReadinessDeadline];
  [self publishInteractionMonitorForGeneration:gen attempt:0];
}
// [S] publishInteractionMonitorForGeneration:attempt:（0xad180；断言 0xad1c3）。
// 官方此处做 exact-point 探针（注入）；本仓安全替代：NSApp 泵在跑 + 面板 windowNumber
// 有效 + CGWindowList onscreen → commit。无泵宿主（node）commit 不达 → 3.5s deadline
// 到期 → fail（面板保留——官方 node 形态面板存活、ready=false [E]）。
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen attempt:(int)attempt {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction publication must run on main");  // [S] 0xad1c3
    return;
  }
  if (![self acceptsInteractionGeneration:gen] || _interactionMonitorState.load() != 1) return;
  int64_t t0 = PipSteadyNs();
  NSPoint pt = NSZeroPoint;
  bool visible = false;
  if (NSApp != nil && [NSApp isRunning] && _panel != nil) {
    pt = [_panel mouseLocationOutsideOfEventStream];
    visible = [_panel windowNumber] > 0 &&
              PipWindowIsOnscreen((uint32_t)[_panel windowNumber]);
  }
  PipLog("ownership probe took %.1fms point=(%.0f,%.0f)",  // [S] 0xad36b
         (double)(PipSteadyNs() - t0) / 1e6, pt.x, pt.y);
  PipLog("pip.ownership.probe");  // [S] 0xaf283 事件名（signpost 族 [I] 映射为日志）
  if (visible) {
    [self commitInteractionMonitorForGeneration:gen
                                  panelWindowId:(uint32_t)[_panel windowNumber]
                                         bounds:[_panel frame]];
    return;
  }
  if (attempt < 8) {  // [I] 重试 8×250ms=2s（官方 attempt: 参数形态）
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250 * NSEC_PER_MSEC),
                   dispatch_get_main_queue(), ^{
                     [self publishInteractionMonitorForGeneration:gen attempt:next];
                   });
  }
}
// [S] commitInteractionMonitorForGeneration:panelWindowId:bounds:（0xad1f0；
// 断言 0xad23f；成功日志 0xad267）
- (void)commitInteractionMonitorForGeneration:(uint64_t)gen
                               panelWindowId:(uint32_t)pwid
                                      bounds:(CGRect)b {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction commit must run on main");  // [S] 0xad23f
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;
  _interactionMonitorState.store(2);  // [E] state==2=committed
  PipStackSetPublishedBounds(self, b, true);
  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0xad267
         (unsigned long long)gen);
  PipPostDistributedOwnershipNote(self, pwid, b);  // [S] dev.zcode.cua-helper.pip-input-ownership
}
// [S] scheduleInteractionReadinessDeadline（0x79274 [E] 反汇编逐条：NSAssert 主线程 +
// generation + epoch 自增 + dispatch_after 3.5s）
- (void)scheduleInteractionReadinessDeadline {
  if (pthread_main_np() != 1) {  // [S] 0xad5e6
    PipLog("PiP readiness deadline must start on main");
    return;
  }
  uint64_t gen = [self currentGeneration];
  uint64_t epoch = _readinessDeadlineEpoch.fetch_add(1) + 1;  // [E] +0xb58
  [self retain];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)3500000000LL),  // [E] 3.5s
                 dispatch_get_main_queue(), ^{
                   if ([self acceptsGeneration:gen] &&
                       self->_readinessDeadlineEpoch.load() == epoch &&
                       self->_interactionMonitorState.load() != 2) {
                     PipLog("PiP interaction readiness deadline expired wid=%u",  // [S] 0xad610
                            [self windowId]);
                     [self failInteractionMonitorForGeneration:gen];
                   }
                   [self release];
                 });
}
// [S] failInteractionMonitorForGeneration:（0xad642；断言 0xad67a；停面日志 0xad6a3）。
// 仅在 tap 曾建立（有泵宿主）后失效才停面——node 宿主 tap 未建立即返回，面板存活。
- (void)failInteractionMonitorForGeneration:(uint64_t)gen {
  if (pthread_main_np() != 1) {
    PipLog("PiP interaction failure must run on main");  // [S] 0xad67a
    return;
  }
  if (![self acceptsInteractionGeneration:gen]) return;
  bool hadTap = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    hadTap = _eventTap != nullptr;
  }
  [self stopInteractionMonitor];
  if (hadTap && _running) {
    PipLog("PiP stopped because owning interaction monitoring became unavailable");  // [S] 0xad6a3
    [self stopOnUI];
    PipStackRemoveCtl(self);
  }
}
// [S] isInteractionReady（0x7917c [E] 反汇编逐条）
- (BOOL)isInteractionReady {
  if (!_running) return NO;
  if (_interactionMonitorActive.load() == 0) return NO;  // [E] +0x104
  if (_interactionMonitorState.load() != 2) return NO;   // [E] +0x100==2
  if (_interactionCancelled.load() != 0) return NO;      // [E] +0x114
  _interactionMutex.lock();
  CFMachPortRef tap = _eventTap;
  if (tap != nullptr) CFRetain(tap);  // [E] 持锁 CFRetain 后出锁校验
  _interactionMutex.unlock();
  if (tap == nullptr) return NO;
  BOOL ok = CFMachPortIsValid(tap) && CGEventTapIsEnabled(tap);  // [E]
  CFRelease(tap);
  return ok;
}
// [S] stopInteractionMonitor（0xf68a4）
- (void)stopInteractionMonitor {
  _interactionMonitorActive.store(0);
  _interactionMonitorState.store(0);
  _interactionCancelled.store(1);
  CFMachPortRef tap = nullptr;
  CFRunLoopSourceRef src = nullptr;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    tap = _eventTap;
    src = _eventTapSource;
    _eventTap = nullptr;
    _eventTapSource = nullptr;
  }
  if (tap != nullptr) CGEventTapEnable(tap, false);
  if (src != nullptr) {
    CFRunLoopRemoveSource(CFRunLoopGetMain(), src, kCFRunLoopCommonModes);
    CFRelease(src);
  }
  if (tap != nullptr) CFRelease(tap);
}
// [S] handleInteractionEventType:event:（0x796c4；tap 回调入口）。官方在回调里做合成
// 事件预约匹配（注入握手，安全边界外 [I]）；本仓子集：tap 失活自愈 + down 命中面板
// → 提升 + 拖拽增量并入官方 enqueue/apply 管线。
- (void)handleInteractionEventType:(int)type event:(CGEventRef)event {
  if (event == nullptr) return;
  if (type == (int)kCGEventTapDisabledByTimeout ||
      type == (int)kCGEventTapDisabledByUserInput) {  // [E] 0x796f8 -1/-2 分支
    CFMachPortRef tap = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);
      tap = _eventTap;
      if (tap != nullptr) CFRetain(tap);
    }
    if (tap != nullptr) {
      CGEventTapEnable(tap, true);  // [E] tap 失活自愈（re-enable + drain deadline）
      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load()];
      CFRelease(tap);
    }
    return;
  }
  CGPoint loc = CGEventGetLocation(event);  // [E] 0x797ac
  if (type == (int)kCGEventLeftMouseDown) {
    // down 命中面板 → 提升为 lead（[S] "PiP panel promoted by pointer-down wid=%u"）
    if (_panel != nil) {
      NSRect f = [_panel frame];
      if (loc.x >= f.origin.x && loc.x <= f.origin.x + f.size.width &&
          loc.y >= f.origin.y && loc.y <= f.origin.y + f.size.height)
        PipSchedulePromotePanel(self, YES);
    }
  } else if (type == (int)kCGEventLeftMouseDragged && [self isPanelDragActive]) {
    int64_t dx = CGEventGetIntegerValueField(event, kCGMouseEventDeltaX);  // [E] 字段族
    int64_t dy = CGEventGetIntegerValueField(event, kCGMouseEventDeltaY);
    uint64_t epoch = _interactionVisibilityEpoch.load();
    [self enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:epoch];
  }
}
// [S] scheduleInteractionDrainDeadlineForGeneration:（0xf680e；"PiP retiring interaction
// tap reached source-aware drain deadline" 0xada90）
- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen {
  if (![self acceptsInteractionGeneration:gen]) return;
  [self retain];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)500 * NSEC_PER_MSEC),
                 dispatch_get_main_queue(), ^{  // [I] 排空观察窗 500ms
                   if ([self isInteractionReady])
                     PipLog("PiP retiring interaction tap reached source-aware drain deadline");  // [S]
                   [self release];
                 });
}
// ===== 拖拽（NSEvent 泵形态：官方 nextEventMatchingMask:untilDate:inMode:dequeue:
// 选择子 0x0a724d [S]；官方主路径为事件 tap 增量 → enqueueInteractionDeltaX:deltaY:
// visibilityEpoch:（0x7b3e8 [E]）→ applyQueuedInteractionForGeneration:（0x7b53c））=====
- (void)beginPanelDragWithEvent:(NSEvent *)downEvent {
  if (_panel == nil || _panelDragActive.load() != 0) return;
  _panelDragActive.store(1);  // [S] isPanelDragActive；shouldCaptureLegacyFrame 冻结 [E]
  uint64_t epoch = _interactionVisibilityEpoch.load();
  NSPoint last = [downEvent locationInWindow];
  for (;;) {
    // [S] 选择子逐字；untilDate 有界（15s 无事件即收泵——防孤儿拖拽挂起 [I]）
    NSEvent *e = [NSApp nextEventMatchingMask:NSEventMaskLeftMouseDragged |
                                                  NSEventMaskLeftMouseUp
                                    untilDate:[NSDate dateWithTimeIntervalSinceNow:15.0]
                                       inMode:NSEventTrackingRunLoopMode
                                      dequeue:YES];
    if (e == nil) break;
    if ([e type] == NSEventTypeLeftMouseUp) break;
    NSPoint loc = [e locationInWindow];
    double dx = loc.x - last.x, dy = loc.y - last.y;
    last = loc;
    if (dx == 0.0 && dy == 0.0) continue;
    [self enqueueInteractionDeltaX:dx deltaY:dy visibilityEpoch:epoch];
    [self applyQueuedInteractionForGeneration:_interactionGeneration.load()
                              visibilityEpoch:epoch];
  }
  _panelDragActive.store(0);
  [self refreshInteractionOwnershipSampleAfterDrag];
}
// [S] enqueueInteractionDeltaX:deltaY:visibilityEpoch:（0x7b3e8 [E] 反汇编逐条）
- (void)enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:(uint64_t)epoch {
  if (dx == 0.0 && dy == 0.0) return;  // [E] 0x7b404
  _interactionMutex.lock();
  if (!_interactionMonitorActive.load() ||
      _interactionVisibilityEpoch.load() != epoch) {  // [E] 世代/可见性时效门
    _interactionMutex.unlock();
    return;
  }
  _pendingDragDX += dx;
  _pendingDragDY += dy;
  if (_pendingDragApply.load() == 0) {
    _pendingDragApply.store(1);
    _pendingDragEnqueueNs = PipSteadyNs();
    _interactionMutex.unlock();
    [self retain];
    uint64_t gen = _interactionGeneration.load();
    dispatch_async(dispatch_get_main_queue(), ^{
      [self applyQueuedInteractionForGeneration:gen visibilityEpoch:epoch];
      [self release];
    });
  } else {
    _interactionMutex.unlock();
  }
}
// [S] applyQueuedInteractionForGeneration:visibilityEpoch:（0x7b53c；断言 0xad86d；
// 日志 "drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)" 0xad89f）
- (void)applyQueuedInteractionForGeneration:(uint64_t)gen
                           visibilityEpoch:(uint64_t)epoch {
  (void)gen;
  if (pthread_main_np() != 1) {
    PipLog("PiP drag presentation must run on the main thread");  // [S] 0xad86d
    return;
  }
  int64_t t0 = PipSteadyNs();
  double dx = 0.0, dy = 0.0;
  int64_t waitNs = 0;
  _interactionMutex.lock();
  if (_interactionVisibilityEpoch.load() != epoch) {
    _pendingDragApply.store(0);
    _interactionMutex.unlock();
    return;
  }
  dx = _pendingDragDX;
  dy = _pendingDragDY;
  _pendingDragDX = 0.0;
  _pendingDragDY = 0.0;
  waitNs = t0 - _pendingDragEnqueueNs;
  _pendingDragApply.store(0);
  _interactionMutex.unlock();
  if (dx == 0.0 && dy == 0.0) return;
  if (_panel != nil) {
    NSRect f = [_panel frame];
    f.origin.x += dx;
    f.origin.y += dy;
    f = ClampPipBoundsToVisibleScreensGlobal(f);  // [S] ClampPipBoundsToVisibleScreens
    [_panel setFrameOrigin:f.origin];
    PipPumpMainTick();
    PipStackSetPublishedBounds(self, f, false);
  }
  PipLog("drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)",  // [S] 0xad89f
         (double)waitNs / 1e6, (double)(PipSteadyNs() - t0) / 1e6, dx, dy);
  PipLog("pip.drag.apply");  // [S] 0xaf297 事件名（signpost 族 [I] 映射为日志）
}
// [S] refreshInteractionOwnershipSampleAfterDrag（0xf5de8；断言 0xad2e7；日志 0xad310）
- (void)refreshInteractionOwnershipSampleAfterDrag {
  if (pthread_main_np() != 1) {
    PipLog("post-drag sample reseed must run on main");  // [S] 0xad2e7
    return;
  }
  if (_panel == nil) return;
  NSRect b = [_panel frame];
  int valid = b.size.width > 0 ? 1 : 0;
  int visible = [_panel windowNumber] > 0 ? 1 : 0;
  NSPoint cur = [NSEvent mouseLocation];
  PipLog("post-drag reseed cursor=(%.0f,%.0f) boundsValid=%d bounds=(%.0f,%.0f,%.0f,%.0f) visible=%d",  // [S]
         cur.x, cur.y, valid, b.origin.x, b.origin.y, b.size.width, b.size.height, visible);
  if (_interactionMonitorState.load() == 2) {
    PipStackSetPublishedBounds(self, b, true);
    PipPostDistributedOwnershipNote(self, (uint32_t)[_panel windowNumber], b);
  }
}
// [S] activateTargetForDoubleClick（0xf663d；双击面板 → 激活目标应用 [I] 语义）
- (void)activateTargetForDoubleClick {
  if (_expectedPid <= 0) return;
  NSRunningApplication *app =
      [NSRunningApplication runningApplicationWithProcessIdentifier:_expectedPid];
  [app activateWithOptions:NSApplicationActivateAllWindows];
}
- (void)notePointerDownOnPanel {
  PipSchedulePromotePanel(self, YES);  // [S] PipSchedulePromotePanel(ctl, byPointerDown)
}
// ===== verified SCK 截帧管线（[S] SCScreenshotManager 形态；探针环境不可观测 [I]）=====
- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect {
  Class cfgCls = NSClassFromString(@"SCStreamConfiguration");
  if (cfgCls == Nil) return nil;
  id cfg = [[cfgCls alloc] init];
  if (cfg == nil) return nil;
  [(DroraSCStubSCStreamConfiguration *)cfg setWidth:(int)contentSize.width];
  [(DroraSCStubSCStreamConfiguration *)cfg setHeight:(int)contentSize.height];
  [(DroraSCStubSCStreamConfiguration *)cfg setShowsCursor:NO];
  [(DroraSCStubSCStreamConfiguration *)cfg setQueueDepth:3];
  if (srcRect.size.width > 0 && srcRect.size.height > 0)
    [(DroraSCStubSCStreamConfiguration *)cfg setSourceRect:srcRect];
  return [cfg autorelease];
}
// [S] PipStartResolvedVerifiedWindow（0x0aee62 签名：SCWindow*/uint32/uint32/pid_t/
// NSString*/int/int/uint64_t deadline/string group）——verified 启动收口
- (BOOL)startResolvedVerifiedWindow:(uint64_t)gen {
  (void)gen;
  if (!PipSCKFrameworkLoaded()) return NO;
  Class mgrCls = NSClassFromString(@"SCScreenshotManager");
  if (mgrCls == nil || _verifiedFilter == nil) return NO;
  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);
  id cfg = [self buildVerifiedConfigurationForContentSize:contentSize sourceRect:CGRectNull];
  if (cfg == nil) return NO;
  [self captureVerifiedOnceWithFilter:_verifiedFilter configuration:cfg];
  dispatch_source_t timer = dispatch_source_create(
      DISPATCH_SOURCE_TYPE_TIMER, 0, 0,
      dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0));
  if (timer == nullptr) return YES;  // 首帧已捕获，仅周期截帧缺失
  // [I] 500ms 周期（官方间隔不可观测；节拍族与 legacy lead 200ms 区间内取中）
  dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)0.5 * NSEC_PER_SEC),
                            (uint64_t)0.5 * NSEC_PER_SEC, (uint64_t)0.1 * NSEC_PER_SEC);
  __block DroraPipController *timerCtl = [self retain];
  __block id timerFilter = [_verifiedFilter retain];
  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      if (![timerCtl isRunningFlag]) return;
      id cfg2 = [timerCtl buildVerifiedConfigurationForContentSize:contentSize
                                                        sourceRect:CGRectNull];
      if (cfg2 != nil) [timerCtl captureVerifiedOnceWithFilter:timerFilter configuration:cfg2];
    }
  });
  dispatch_source_set_cancel_handler(timer, ^{
    [timerFilter release];
    [timerCtl release];
  });
  dispatch_resume(timer);
  self.verifiedCaptureTimer = timer;
  dispatch_release(timer);
  PipLog("verified SCScreenshotManager timer started wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xae49c
  return YES;
}
- (void)captureVerifiedOnceWithFilter:(id)filter configuration:(id)cfg {
  if (_pendingVerifiedCaptures.load() > 2) {  // [S] 预算（pending=%d 形态；阈值 [I] 2）
    uint8_t wasStopping = 0;
    if (_verifiedStopping.compare_exchange_strong(wasStopping, (uint8_t)1)) {  // 只记一次+停 timer
      PipLog("verified capture budget exhausted; stopping wid=%u pending=%d",  // [S] 0xae43f
             _windowId, (int)_pendingVerifiedCaptures.load());
      [self stopVerifiedCaptureTimerLocked];  // dispatch_source_cancel 线程安全（timer 线程）
      [self retain];
      dispatch_async(dispatch_get_main_queue(), ^{
        [self stopOnUI];
        PipStackRemoveCtl(self);
        [self release];
      });
    }
    return;
  }
  _pendingVerifiedCaptures.fetch_add(1);
  if (!PipSCKFrameworkLoaded()) {
    _pendingVerifiedCaptures.fetch_sub(1);
    return;
  }
  Class mgrCls = NSClassFromString(@"SCScreenshotManager");
  if (mgrCls == nil) {
    _pendingVerifiedCaptures.fetch_sub(1);
    return;
  }
  uint64_t gen = _generation;
  int32_t expPid = _expectedPid;
  NSString *expBundle = _expectedBundleId;
  // MRR：block 拷贝自动 retain self/expBundle（CGImageRef 为纯指针，所有权手动：
  // present 路径移交 presentFrame:，其余路径本块释放）
  [(DroraSCStubSCScreenshotManager *)mgrCls
      captureImageWithFilter:filter
               configuration:cfg
          completionHandler:^(CGImageRef image, NSError *error) {
            // 完成回调（SCK 内部队列）：身份复核 → 主线程 present/熔断
            bool identityOk = true;
            if (expPid != 0)
              identityOk = PipWindowMatchesIdentity([self windowId], expPid,
                                                    std::string([expBundle UTF8String] ?: ""));
            // [E] 官方线程模型：身份/帧连败计数在回调线程原子累加（仅最终 stop 块投主队列）
            [self noteVerifiedCaptureDrained];  // pending 计数在完成时回落（否则 3 轮即预算耗尽）
            if (!identityOk) {
              [self noteDisplayLinkIdentityFailureForGeneration:gen];  // 3 连败同族 [I]
            } else if (image == nullptr) {
              (void)error;
              [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
            } else {
              // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证：
              // 直接 CGImageRelease=过度释放 EXC_BREAKPOINT，node-2026-11-20-152319.ips）——
              // 显式 CGImageRetain 自持，present/过期路径只释放自持引用
              CGImageRef img = CGImageRetain(image);
              [self retain];
              dispatch_async(dispatch_get_main_queue(), ^{
                @autoreleasepool {
                  if ([self acceptsGeneration:gen]) {
                    [self noteDisplayLinkIdentitySuccess];
                    PipEnqueueImageOnMain(self, img, gen);
                  } else {
                    CGImageRelease(img);
                  }
                }
                [self notePresentationDrained];
                [self release];
              });
            }
          }];
}
- (void)startVerifiedScreenshotPipeline {
  if (![self startResolvedVerifiedWindow:_generation]) {
    // SCK 建流失败 → 回退 identity-verified window-id 截帧（官方同模式）
    _identityVerifiedWindowIdCapture = YES;
    PipLog("identity-verified window-id capture started wid=%u pid=%d", _windowId, _expectedPid);
    uint32_t src0 = _actualWindowId != 0 ? _actualWindowId : _windowId;
    CGImageRef first = CGWindowListCreateImage(CGRectNull, kCGWindowListOptionIncludingWindow,
                                               (CGWindowID)src0, kCGWindowImageNominalResolution);
    if (first != nullptr) {
      [self presentFrame:first];
    } else {
      [self noteDisplayLinkFrameFailureForGeneration:_generation immediate:YES];
    }
    [self startDisplayLinkLocked];
  }
}
@end'''

# ---------------------------------------------------------------------------
# OP-K：close 按钮 mouseDown 热区日志
# ---------------------------------------------------------------------------
OP_K_OLD = '''- (void)mouseDown:(NSEvent *)event {
  (void)event;
  if (_target != nil && _action != nil)
    [_target performSelector:_action withObject:self];  // → DroraPipController closeTapped:
}'''

OP_K_NEW = '''- (void)mouseDown:(NSEvent *)event {
  NSPoint p = [self convertPoint:[event locationInWindow] fromView:nil];
  PipLog("PiP close hot-zone hit at %.0f,%.0f ", p.x, p.y);  // [S] 0xad6e8（尾随空格逐字）
  if (_target != nil && _action != nil)
    [_target performSelector:_action withObject:self];  // → DroraPipController closeTapped:
}'''

# ---------------------------------------------------------------------------
# OP-L：旧全局块收缩（保留 enabled/dismissed/activeGroup；其余已前移至 OP-D 块）
# ---------------------------------------------------------------------------
OP_L_OLD = '''// ===== 全局状态（[S] g_pipPanelBoundsQueryActive/g_pipGhostSignatureCache 同族全局区）=====
static std::mutex g_pipMutex;
static std::vector<DroraPipController *> g_pipPanels;  // [S] vector<DroraPipController*> 栈，front=lead
static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive
// [S] PipIsTargetDismissed(windowId,pid,group)/PipClearTargetDismissalsForGroup：
// close 按钮按 target 记 dismissal；clearDismissed 全清
static std::vector<std::tuple<uint32_t, int32_t, std::string>> g_pipTargetDismissals;
static uint64_t g_pipGeneration = 0;  // [S] _generation/currentGeneration：每次成功 start 递增'''

OP_L_NEW = '''// ===== 全局状态（[S] g_pipPanelBoundsQueryActive/g_pipGhostSignatureCache 同族全局区；
// g_pipMutex/g_pipPanels/g_pipTargetDismissals/g_pipPublishedBounds/
// g_pipGenerationCounter/g_pipOwnershipQueryUnhealthy 已前移至控制器类扩展之后——
// 控制器方法体与全局 helper 双向可见）=====
static bool g_pipEnabled = true;    // [E] 默认 true：未 setEnabled 时 legacy start 可成功
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive'''

# ---------------------------------------------------------------------------
# OP-M：IsRunning/StackCount/IsTargetDismissed/StopAll 替换（键式 dismissal）
# ---------------------------------------------------------------------------
OP_M_OLD = '''static bool PipIsRunningState() {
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
static void PipStackRemoveUnlocked(DroraPipController *ctl) {
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) { g_pipPanels.erase(it); return; }
  }
}
// [S] PipDismissPanel：面板关闭回写（close 按钮 / 目标消失自停共用）
static void PipNotePanelClosed(DroraPipController *ctl) {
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
  std::vector<DroraPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
  }
  for (DroraPipController *ctl : locals) {
    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });
    [ctl release];
  }
}'''

OP_M_NEW = '''static bool PipIsRunningState() {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return !g_pipPanels.empty();
}
static size_t PipStackCountState() {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return g_pipPanels.size();
}
// [S] PipIsTargetDismissed（键="%s|%d:%u"）
static bool PipIsTargetDismissedUnlocked(uint32_t wid, int32_t pid, const std::string &group) {
  std::string key = PipTargetKey(wid, pid, group);
  for (const std::string &k : g_pipTargetDismissals)
    if (k == key) return true;
  return false;
}
// [S] PipStackRemove（保留 published bounds——熔断/停面路径由 PipStackRemoveCtl 全清）
static void PipStackRemoveUnlockedKeepPublished(DroraPipController *ctl) {
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) { g_pipPanels.erase(it); return; }
  }
}
// [S] PipStopAllPanels(reason)（断言 0xaed2e；"PiP stack cleared (%zu panels, %s)" 0xaed4c）
static void PipStopAllPanelsOnUI() {
  std::vector<DroraPipController *> locals;
  size_t n = 0;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals.swap(g_pipPanels);
    n = locals.size();
    g_pipPublishedBounds.clear();
  }
  if (pthread_main_np() != 1) PipLog("PiP stop-all must run on main");  // [S] 0xaed2e
  PipLog("PiP stack cleared (%zu panels, %s)", n, "pip_stop_all");  // [S] 0xaed4c（reason [I]）
  for (DroraPipController *ctl : locals) {
    PipRunOnMainSync(^{ [ctl stopOnUI]; return true; });
    [ctl release];
  }
}'''

# ---------------------------------------------------------------------------
# OP-N：PipStartPanel 收口（cap 栈 + 世代 + verified SCK 参数）
# ---------------------------------------------------------------------------
OP_N_OLD = '''// 面板启动核心（调用方线程；UI 操作经 PipRunOnMainSync 派发）。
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
    if (DroraPipController *old = PipFindPanelUnlocked(presentationWid, pid, bundle)) {
      PipStackRemoveUnlocked(old);
      PipRunOnMainSync(^{ [old stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层
      [old release];
    }
  }
  DroraPipController *ctl =
      [[DroraPipController alloc] initWithWindowId:presentationWid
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
}'''

OP_N_NEW = '''// 面板启动核心（调用方线程=宿主主线程；[S] PipStartLegacy/
// PipStartResolvedVerifiedWindow 同族收口）。同窗旧面板先替换（[S] "pip_start wid=%u
// verified=0 replacing=%zu"）。scWindow/scFilter：worker 已解析的 SCK 身份（nil→回退）。
static bool PipStartPanel(uint32_t presentationWid, uint32_t sourceWid, int32_t pid,
                          const std::string &bundle, int width, int height,
                          const std::string &group, bool verified,
                          id scWindow = nil, id scFilter = nil) {
  size_t replacing = 0;
  DroraPipController *oldPanel = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (!g_pipEnabled) return false;   // [E] enabled=false → start 拒绝
    if (g_pipDismissed) return false;  // [E] dismissed 粘性 → start 拒绝（verified … skipped）
    if (verified && !PipResolveVerifiedIdentity(presentationWid, pid, bundle)) return false;
    if (!verified && !PipLegacyWindowExists(presentationWid)) return false;  // [E] BAD wid false
    if (PipIsTargetDismissedUnlocked(presentationWid, pid, group)) return false;  // [S] 跳过
    // [E] 2026-11-20 复测：官方替换键=windowId（legacy(pid=0) 面板被同 wid 的 verified
    // start 替换——verifiedAsync 后官方 stack 仍 1；三元组精确匹配仅用于 stopTarget）
    for (DroraPipController *p : g_pipPanels) {
      if ([p windowId] == presentationWid) {
        PipStackRemoveUnlockedKeepPublished(p);
        replacing = 1;
        oldPanel = p;  // 锁外停面：stopOnUI 尾部要再锁 g_pipMutex（清 published bounds），
        break;         // 持锁同步调 stopOnUI = 非递归 mutex 自锁（2026-11-20 探针死锁实证）
      }
    }
  }
  if (oldPanel != nullptr) {
    PipRunOnMainSync(^{ [oldPanel stopOnUI]; return true; });  // [S] replacing 语义：同窗换新不叠层
    [oldPanel release];
  }
  if (!verified) PipLog("pip_start wid=%u verified=0 replacing=%zu", presentationWid, replacing);  // [S]
  DroraPipController *ctl =
      [[DroraPipController alloc] initWithWindowId:presentationWid
                                 actualWindowId:sourceWid
                                    expectedPid:pid
                              expectedBundleId:[NSString stringWithUTF8String:bundle.c_str()]
                                       groupKey:[NSString stringWithUTF8String:group.c_str()]];
  if (ctl == nil) return false;
  // NSWindow 主线程断言：PipStartPanel 必须宿主主线程调用（JS 线程/OnOK/main 队列均满足）
  if (pthread_main_np() != 1) { [ctl release]; return false; }
  [ctl setVerifiedMode:verified scWindow:scWindow scFilter:scFilter];  // [S] _verified/_verifiedWindow/_verifiedFilter
  bool ok = false;
  @try {
    if (![ctl buildPanelOnUI:width height:height]) ok = false;
    else {
      [ctl startOnUI];  // 首帧 + 帧泵启动（CVDisplayLink / SCScreenshotManager timer）
      ok = true;
    }
  } @catch (id e) { ok = false; }

  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    if (ok) PipStackPushFrontUnlocked(ctl);  // [S] PipStackPushFront（front=lead；cap=4 [E]）
  }
  if (!ok) [ctl release];
  return ok;
}'''

# ---------------------------------------------------------------------------
# OP-O：Mac_pipIsInteractionReady 实现（ownership monitor 汇总）
# ---------------------------------------------------------------------------
OP_O_OLD = '''Napi::Value Mac_pipIsInteractionReady(const Napi::CallbackInfo &info) {
  // [I] 官方语义=interaction ownership monitor 就绪（node 直调恒 false）。自建子集：面板
  // 存活+首帧已渲染 → true；与官方 node 形态的分歧记录于 batches/pip-overlay.md
  // [E] 官方语义=interaction ownership monitor 就绪，node 直调恒 false（探针实测 start 成功后
  // 8x300ms 仍 false）。自建未实现 ownership 监控（合成保留/握手/ownship probe，P6），且无泵
  // 宿主下 closeButton 事件不可达——恒 false 为如实形态。
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}'''

OP_O_NEW = '''Napi::Value Mac_pipIsInteractionReady(const Napi::CallbackInfo &info) {
  // [S][E] 官方语义=interaction ownership monitor 就绪（ZcPipController isInteractionReady
  // 0x7917c [E]：running && active && state==2 && !cancelled && tap CFMachPortIsValid+
  // CGEventTapIsEnabled）。JS 面：任一面板 ready 即 true；node 直调恒 false（探针实测 start
  // 成功后 8x300ms 仍 false——tap 建立需辅助功能 TCC + NSApp 泵，node 宿主两缺）。
  // helper 宿主（有泵+TCC）：monitor commit（"PiP interaction ready and panel visible
  // window=%u generation=%llu" [S]）后可变 true。
  std::vector<DroraPipController *> locals;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    locals = g_pipPanels;
  }
  for (DroraPipController *ctl : locals) {
    if (PipRunOnMainSync(^{ return [ctl isInteractionReady] ? true : false; }))
      return Napi::Boolean::New(info.Env(), true);
  }
  return Napi::Boolean::New(info.Env(), false);
}'''

# ---------------------------------------------------------------------------
# OP-P：worker SCK 解析 + ivar + SCK resolve 函数 + beginTurn 解冻 + setVerifiedMode
# ---------------------------------------------------------------------------
OP_P_OLD = ''' protected:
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
  }'''

OP_P_NEW = ''' protected:
  void Execute() override {
    // worker 线程只做纯 CG 门检查（enabled/dismissed/per-target/身份三元组），不触 AppKit；
    // [S] SCK 身份解析（"verified resolve callback/result" 日志族 0xaed71/0xaedd8）——
    // SCShareableContent 异步→信号量同步（2s 上限）；SCK 不可用则 scWindow_ 留 nil（回退）。
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      gateOk_ = g_pipEnabled && !g_pipDismissed &&
                !PipIsTargetDismissedUnlocked(wid_, pid_, group_) &&
                PipResolveVerifiedIdentity(wid_, pid_, bundle_);
    }
    if (gateOk_) PipSCKResolveSCWindow(wid_, pid_, bundle_, &scWindow_);
  }
  void OnOK() override {
    // OnOK 跑在 JS 线程=宿主主线程：此处才允许 NSWindow 实例化（官方 VerifiedPipStartWorker
    // 的 OnOK→主线程 presentation 同构）
    id scWindow = scWindow_;
    scWindow_ = nil;
    id scFilter = nil;
    if (scWindow != nil) {
      Class filterCls = NSClassFromString(@"SCContentFilter");
      if (filterCls != nil) {
        scFilter = [[(DroraSCStubSCContentFilter *)[filterCls alloc]
            initWithDesktopIndependentWindow:scWindow] autorelease];
      }
    }
    bool ok = gateOk_ && PipStartPanel(wid_, actualWid_, pid_, bundle_, width_, height_,
                                       group_, true, scWindow, scFilter);
    if (scWindow != nil) [scWindow release];  // worker 解析持有（[w retain]）
    deferred_.Resolve(Napi::Boolean::New(Env(), ok));
  }'''

OP_P_IVARS_OLD = '''  std::string bundle_, group_;
  int width_, height_;
  bool gateOk_ = false;
};'''

OP_P_IVARS_NEW = '''  std::string bundle_, group_;
  int width_, height_;
  bool gateOk_ = false;
  id scWindow_ = nil;  // worker 解析的 SCWindow（MRR：OnOK 消费后 release）
};'''

OP_P_SCK_OLD = '''// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名'''

OP_P_SCK_NEW = '''// [S] SCShareableContent → SCWindow 解析（"verified resolve callback wid=%u pid=%d
// error=%s windows=%lu" 0xaed71 / "verified resolve result wid=%u matched=%d" 0xaedd8；
// 选择子 getShareableContentExcludingDesktopWindows:onScreenWindowsOnly:
// completionHandler: / windowID / owningApplicationPID /
// owningApplicationBundleIdentifier [S] 逐字）。SCK 探针环境不可观测——[I] 标注。
static void PipSCKResolveSCWindow(uint32_t windowId, int32_t pid, const std::string &bundle,
                                  id *outWindow) {
  *outWindow = nil;
  if (!PipSCKFrameworkLoaded()) return;
  Class shareCls = NSClassFromString(@"SCShareableContent");
  if (shareCls == Nil) return;
  __block id content = nil;
  __block NSError *err = nil;
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  [(DroraSCStubSCShareableContent *)shareCls
      getShareableContentExcludingDesktopWindows:YES
                            onScreenWindowsOnly:NO
                              completionHandler:^(id c, NSError *e) {
                                content = [c retain];
                                err = [e retain];
                                dispatch_semaphore_signal(sem);
                              }];
  if (dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)2 * NSEC_PER_SEC)) != 0) {
    PipLog("verified resolve callback wid=%u pid=%d error=timeout windows=0", windowId, pid);
    return;
  }
  NSArray *windows = nil;
  if (content != nil) windows = [content performSelector:@selector(windows)];
  PipLog("verified resolve callback wid=%u pid=%d error=%s windows=%lu", windowId, pid,
         err != nil ? [[err localizedDescription] UTF8String] : "(none)",
         (unsigned long)(windows != nil ? [windows count] : 0));
  for (id w in windows) {
    if ([(DroraSCStubSCWindow *)w windowID] != windowId) continue;
    // [S] 官方选择子=owningApplication（0x0fbe48 msgSend 存根）→ SCRunningApplication
    // 的 processID/bundleIdentifier（自造 owningApplicationPID 选择子在真类上崩溃，
    // 2026-11-20 探针实证后勘正）
    id owner = [(DroraSCStubSCWindow *)w owningApplication];
    int32_t wpid = owner != nil ? [(DroraSCStubSCRunningApplication *)owner processID] : 0;
    NSString *wbid = owner != nil ? [(DroraSCStubSCRunningApplication *)owner bundleIdentifier] : nil;
    bool match = (pid <= 0 || wpid == pid) &&
                 (bundle.empty() || (wbid != nil && bundle == std::string([wbid UTF8String])));
    PipLog("verified resolve result wid=%u matched=%d", windowId, match ? 1 : 0);
    [content release];
    [err release];
    if (match) *outWindow = [w retain];
    return;
  }
  PipLog("verified resolve result wid=%u matched=0", windowId);
  [content release];
  [err release];
}
// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名'''

OP_P_TURN_OLD = '''  // [I] turn 开始 → 恢复该组显示（groupHidden 清除）
  for (DroraPipController *ctl : locals) PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  return Napi::Boolean::New(env, true);'''

OP_P_TURN_NEW = '''  // [I] turn 开始 → 恢复该组显示（groupHidden 清除）+ 解冻截帧（官方 taskCompleted→
  // freezeCapture 配对的反向动作 [S]）
  for (DroraPipController *ctl : locals)
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  for (DroraPipController *ctl : locals)
    PipRunOnMainSync(^{ [ctl unfreezeCapture]; return true; });
  return Napi::Boolean::New(env, true);'''

OP_P_SETVM_OLD = '''- (instancetype)initWithWindowId:(uint32_t)wid
                   actualWindowId:(uint32_t)actualWid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                         groupKey:(NSString *)group {'''

OP_P_SETVM_NEW = '''// [S] _verified/_verifiedWindow/_verifiedFilter ivar 三元组装配
- (void)setVerifiedMode:(BOOL)verified scWindow:(id)scWindow scFilter:(id)scFilter {
  _verified = verified;
  if (scWindow != nil) self.verifiedWindow = scWindow;  // retain
  if (scFilter != nil) self.verifiedFilter = scFilter;
}
- (instancetype)initWithWindowId:(uint32_t)wid
                   actualWindowId:(uint32_t)actualWid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                         groupKey:(NSString *)group {'''

OP_P_INIT_OLD = '''  self = [super init];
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
}'''

OP_P_INIT_NEW = '''  self = [super init];
  if (self) {
    _windowId = wid;
    _actualWindowId = actualWid;
    _presentationWindowId = wid;
    _expectedPid = pid;
    _expectedBundleId = [bundle copy];
    _groupKey = [group copy];
    _width = 0;
    _height = 0;
    _requestedWidth = 0;
    _requestedHeight = 0;
    _verified = NO;
    _identityVerifiedWindowIdCapture = NO;
    _running = NO;
    _groupHidden = NO;
    _taskCompleted = NO;
    _hasPresentedFrame = NO;
    // —— C++ 成员显式初始化（ObjC ivar 不允许 C++ 初始化器；std::atomic C++17 默认构造
    //    不置零，必须显式 store）——
    _displayLink = nullptr;
    _verifiedCaptureTimer = NULL;
    _verifiedFilter = nil;
    _verifiedWindow = nil;
    _generation = 0;
    _interactionGeneration.store(0);
    _consecutiveCaptureFailures.store(0);
    _consecutiveIdentityFailures.store(0);
    _identityFailureEpoch.store(0);
    _lastFrameActivityNs.store(0);
    _lastLegacyCaptureTimeNs.store(0);
    _lastCaptureScheduleTimeNs.store(0);
    _captureInFlight.store(0);
    _pendingPresentations.store(0);
    _hideRequested.store(0);
    _captureHidden.store(0);
    _interactionMonitorState.store(0);
    _interactionMonitorActive.store(0);
    _interactionVisibilityEpoch.store(0);
    _interactionCancelled.store(0);
    _eventTap = nullptr;
    _eventTapSource = nullptr;
    _panelDragActive.store(0);
    _pendingDragDX = 0.0;
    _pendingDragDY = 0.0;
    _pendingDragApply.store(0);
    _pendingDragEnqueueNs = 0;
    _readinessDeadlineEpoch.store(0);
    _pendingVerifiedCaptures.store(0);
    _verifiedStopping.store(0);
  }
  return self;
}'''

# ---------------------------------------------------------------------------
# OP-Q：残留调用点修复（stopTarget/SetActiveGroup 的旧 PipStackRemoveUnlocked）
# ---------------------------------------------------------------------------
OP_Q_OLD = '''  DroraPipController *victim = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    victim = PipFindPanelUnlocked(wid, pid, bundle);
    if (victim != nullptr) PipStackRemoveUnlocked(victim);
  }'''

OP_Q_NEW = '''  DroraPipController *victim = nullptr;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    victim = PipFindPanelUnlocked(wid, pid, bundle);
    if (victim != nullptr) PipStackRemoveUnlockedKeepPublished(victim);
  }'''

OP_Q2_OLD = '''  // [S] PipPromotePanel/PipStackPushFront：激活组面板提升为栈顶 lead
  for (DroraPipController *ctl : locals) {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackRemoveUnlocked(ctl);
      g_pipPanels.insert(g_pipPanels.begin(), ctl);
    }
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  }
  return Napi::Boolean::New(env, true);'''

OP_Q2_NEW = '''  // [S] PipPromotePanel/PipStackPushFront：激活组面板提升为栈顶 lead（cap=4 逐出 [E]）
  for (DroraPipController *ctl : locals) {
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      PipStackPushFrontUnlocked(ctl);
    }
    PipRunOnMainSync(^{ [ctl setGroupHidden:NO]; return true; });
  }
  return Napi::Boolean::New(env, true);'''

# ---------------------------------------------------------------------------
# OP-R：5f 段头注释增补
# ---------------------------------------------------------------------------
OP_R_OLD = '''// —— 5f PiP 控制面（2026-11-20 实现化：NSWindow 无边框置顶 overlay 真渲染，替换恒 false/true 桩）——'''

OP_R_NEW = '''// —— 5f PiP 控制面（2026-11-20 实现化：NSWindow 无边框置顶 overlay 真渲染，替换恒 false/true 桩）——
// —— 批次 pip-frame-stream（2026-11-20）：PiP 帧流与交互域。ObjC 类改名 ZcPip*→Drora*
// （官方符号引用见各 [S] 注释；代码标识符改名防双 addon 同进程 ObjC 类冲突——上轮探针
// 类冲突警告实证）。帧泵 dispatch 定时器→CVDisplayLink（[S] 官方帧泵），熔断/节流/交互
// 监控按官方反汇编逐条复刻（各方法 [E] 注释 + batches/pip-frame-stream.md）。——'''


def apply(text: str) -> str:
    # 0) 类改名（注释行保护：[S] 官方符号引用不改）
    text = rename_code_lines(text)

    # 1) 段头注释
    text = replace_once(text, OP_R_OLD, OP_R_NEW, "OP-R 5f 段头")

    # 2) OP-A 基础设施插入（视图类与控制器之前）
    anchor_a = "static const bool g_pipAppKitTouchedMain = (PipTouchAppKitMainThread(), true);"
    assert_anchor(text, anchor_a, "OP-A 锚")
    text = text.replace(anchor_a, anchor_a + "\n" + OP_A, 1)

    # 3) 主体替换（唯一锚，逐个断言）
    text = replace_once(text, OP_C_OLD, OP_C_NEW, "OP-C ivar 块")
    text = replace_once(text, OP_D_OLD, OP_D_NEW, "OP-D 类扩展+全局块")
    text = replace_once(text, OP_E_OLD, OP_E_NEW, "OP-E dealloc/访问器")
    text = replace_once(text, OP_B_OLD, OP_B_NEW, "OP-B 帧泵/熔断方法")
    text = replace_once(text, OP_F_OLD, OP_F_NEW, "OP-F buildPanel 尾部")
    text = replace_once(text, OP_G_OLD, OP_G_NEW, "OP-G closeTapped")
    text = replace_once(text, OP_H_OLD, OP_H_NEW, "OP-H start/stop")
    text = replace_once(text, OP_I_OLD, OP_I_NEW, "OP-I freeze/delegate")
    text = replace_once(text, OP_J_OLD, OP_J_NEW, "OP-J 交互/拖拽/verified")
    text = replace_once(text, OP_K_OLD, OP_K_NEW, "OP-K close 热区")
    text = replace_once(text, OP_L_OLD, OP_L_NEW, "OP-L 旧全局块收缩")
    text = replace_once(text, OP_M_OLD, OP_M_NEW, "OP-M 键式 dismissal/stop-all")
    text = replace_once(text, OP_N_OLD, OP_N_NEW, "OP-N PipStartPanel")
    text = replace_once(text, OP_O_OLD, OP_O_NEW, "OP-O isInteractionReady JS")
    text = replace_once(text, OP_P_OLD, OP_P_NEW, "OP-P worker SCK")
    text = replace_once(text, OP_P_IVARS_OLD, OP_P_IVARS_NEW, "OP-P ivars")
    text = replace_once(text, OP_P_SCK_OLD, OP_P_SCK_NEW, "OP-P SCK 解析函数")
    text = replace_once(text, OP_P_TURN_OLD, OP_P_TURN_NEW, "OP-P beginTurn 解冻")
    text = replace_once(text, OP_P_SETVM_OLD, OP_P_SETVM_NEW, "OP-P setVerifiedMode")
    text = replace_once(text, OP_P_INIT_OLD, OP_P_INIT_NEW, "OP-P init 全成员初始化")
    text = replace_once(text, OP_Q_OLD, OP_Q_NEW, "OP-Q stopTarget 调用点")
    text = replace_once(text, OP_Q2_OLD, OP_Q2_NEW, "OP-Q2 setActiveGroup 调用点")
    return text


def main() -> int:
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.dirname(__file__), "..", "generate-mac-rebuilt.py")
    with open(src, "r", encoding="utf-8") as f:
        text = f.read()
    patched = apply(text)
    out_path = sys.argv[2] if len(sys.argv) > 2 else src
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(patched)
    print(f"pip-frame-stream patch applied: {src} -> {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
