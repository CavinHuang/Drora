#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SCK 与系统框架直链化补丁（批次 sck-framework-directlink · 2026-11-21）。

域范围（批次 8 · 编译/链接形态改动优先于源码改动）：
  ① binding.gyp OTHER_LDFLAGS 补链 ScreenCaptureKit/CoreMedia/CoreVideo 三框架
    （官方 otool -L 实证三条 LC_LOAD_DYLIB，批次 7 已取证）；
  ② CVDisplayLink 桥（dlopen CoreVideo + dlsym 六符号）→ 头文件原型直调；
  ③ CoreMedia/CoreVideo 桥（dlopen+dlsym 十符号：CMSampleBuffer 三 + CVPixelBuffer 七）
    → #include <CoreMedia/CMSampleBuffer.h> + <CoreVideo/CVPixelBuffer.h> 直调，
    不透明 DroraCMSampleBufferRef typedef 退役（改用真 CMSampleBufferRef）；
  ④ SCK 桥（dlopen + NSClassFromString 动态分发 + dlsym SCStreamFrameInfo* 五常量）
    → 桩类晋升 SCK 真名 @interface（无 @implementation，类实体来自直链框架，
    _OBJC_CLASS_$_SC* 五类 U 符号对齐官方 nm -u）+ SCStreamFrameInfo* extern 直引用；
  ⑤ 上述直链后死代码面移除（官方纯直链无兜底）：PipLoadCoreVideoBridge/
    g_pipCV* 六指针、DroraCMBridgeLoad/g_pipCMBridge、PipSCKFrameworkLoaded/
    g_pipSCKLoaded/g_pipSCKHandle/PipSCKAvailable、DroraFrameInfoKeysLoad/
    g_pipFrameInfoKeys、各调用点的桥载入门与类缺失回退分支。
  审视项：CFAbsoluteTimeGetCurrent 等 CF dlsym 桥——全文件 grep 无此桥
  （CoreFoundation 自基线即直链，见本批 md 记录），无改动。

用法：python3 sck-framework-directlink.py [生成器路径] [binding.gyp 路径]
  （默认分别为同目录 ../generate-mac-rebuilt.py 与 ../binding.gyp）。
锚失败 → 非零退出并打印失败锚名。不改真生成器/gyp 由调用方以副本演练保证
（/tmp 独占目录 gyp+生成器一起拷贝，删 build/ 后 node-gyp configure build 重跑）。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_GEN = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))
DEFAULT_GYP = os.path.normpath(os.path.join(HERE, "..", "binding.gyp"))
GEN = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_GEN
GYP = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_GYP

GYP_EDITS = []  # binding.gyp 侧 (锚名, 旧文本, 新文本)
EDITS = []  # 生成器侧 (锚名, 旧文本, 新文本)


def edit(name, old, new):
    EDITS.append((name, old, new))


# ================================================================ binding.gyp
GYP_EDITS.append((
    "gyp-ldflags-three-frameworks",
    """                "-framework",
                "AppKit",
                "-framework",
                "ApplicationServices",
                "-framework",
                "CoreGraphics"
              ]""",
    """                "-framework",
                "AppKit",
                "-framework",
                "ApplicationServices",
                "-framework",
                "CoreGraphics",
                "-framework",
                "ScreenCaptureKit",
                "-framework",
                "CoreMedia",
                "-framework",
                "CoreVideo"
              ]""",
    ),
)

# ================================================================ 生成器
# —— ① CVDisplayLink 桥段头 + include 扩展 + 桥体退役 ——
edit(
    "cvdisplay-directlink-header",
    """// ===== CVDisplayLink 桥（[S] 官方六符号：CVDisplayLinkCreateWithActiveCGDisplays/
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
""",
    """// ===== CVDisplayLink 直链（[S] 官方六符号：CVDisplayLinkCreateWithActiveCGDisplays/
// Release/SetCurrentCGDisplay/SetOutputCallback/Start/Stop + 日志 "CVDisplayLink started
// wid=%u" 0xae280；[批次 sck-framework-directlink] binding.gyp 补链 CoreVideo——
// 官方 LC_LOAD_DYLIB 直链形态（otool -L 实证），dlopen+dlsym 桥退役，六 U 符号
// 直涌现）=====
#include <CoreVideo/CVDisplayLink.h>
#include <CoreVideo/CVPixelBuffer.h>  // CVPixelBuffer 七符号（同批直链）
#include <CoreMedia/CMSampleBuffer.h>  // CMSampleBuffer 三符号（同批直链）
""",
)

# —— ② SCK 桥段头注释（形态说明改为直链） ——
edit(
    "sck-section-comment",
    """// setQueueDepth: / setSourceRect:。探针环境 SCK 不可观测（TCC 门）——形态复刻标 [I]，
// dlopen+NSClassFromString 动态调用，类缺失时优雅回退 CG 路径。=====""",
    """// setQueueDepth: / setSourceRect:。探针环境 SCK 不可观测（TCC 门）——形态复刻标 [I]。
// [批次 sck-framework-directlink] 直链形态：binding.gyp 补链 ScreenCaptureKit，
// 桩类晋升 SCK 真名 @interface（类 ref 对齐官方 _OBJC_CLASS_$_SC* 五类 U 符号；
// SCWindow/SCRunningApplication 仅实例类型引用——官方无该二类 ref，本仓同样
// 不以类名发消息）。=====""",
)

# —— ③ 七桩类 @interface+@implementation → SCK 真名纯 @interface ——
edit(
    "sc-stubs-promote-real-names",
    """@interface DroraSCStubSCContentFilter : NSObject
- (instancetype)initWithDesktopIndependentWindow:(id)window;
- (CGRect)contentRect;  // [S] CaptureWindowImageViaSC 0x3f8f4 [filter contentRect]
@end
@implementation DroraSCStubSCContentFilter
- (instancetype)initWithDesktopIndependentWindow:(id)window { (void)window; return nil; }
@end
@interface DroraSCStubSCStreamConfiguration : NSObject
// [批次 pip-methods-final] CaptureWindowImageViaSC 增选子（[S] 0x3f8e8
// setIgnoreShadowsSingleWindow:YES / 0x3f9d4 setPixelFormat:'ARGB'=0x42475241）
- (void)setIgnoreShadowsSingleWindow:(BOOL)s;
- (void)setPixelFormat:(int)fourcc;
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
- (void)setIgnoreShadowsSingleWindow:(BOOL)s { (void)s; }
- (void)setPixelFormat:(int)fmt { (void)fmt; }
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
// [批次 pip-methods-final] SCStream 桩（[S] CaptureWindowImageViaSC 0x3f9fc class ref：
// initWithFilter:configuration:delegate: 0x3fa14 / addStreamOutput:type:
// sampleHandlerQueue:error: 0x3fb44 / startCaptureWithCompletionHandler: 0x3fc38）
// [批次 sck-frame-stream] stopCapture 面定谳（[S] 帧块 0x40298 与主线程超时路径
// 0x3eb48 两调用点均为 stopCaptureWithCompletionHandler:（完成块=全局空块
// 0x407bc ret），无裸 stopCapture 调用面）——旧稿无参形态勘正；仅声明选择子
// 签名，运行时对 SCK 真类分发）
@interface DroraSCStubSCStream : NSObject
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
@end
@implementation DroraSCStubSCStream
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate {
  (void)filter; (void)cfg; (void)delegate; return nil;
}
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error {
  (void)output; (void)type; (void)queue; (void)error; return NO;
}
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *))handler { (void)handler; }
- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *))handler { (void)handler; }
@end
// [I] stub 实类从不实例化——仅向编译器声明选择子签名；运行时把 SCK Class 对象
// （NSClassFromString 结果）cast 到 stub 指针后发消息，objc_msgSend 按 SCK 真类分发。
// SCK 需显式 dlopen（NSClassFromString 不自动加载未链 framework；系统 framework 双加载
// 同一 image，与官方 addon 共存无冲突）
static bool g_pipSCKLoaded = false;
// [批次 sck-frame-stream] 保留 dlopen 句柄——SCStreamFrameInfo* 帧信息键为 SCK
// 导出的 CFStringRef 常量数据符号（官方 0x400d4-0x40198 字面量池间接引用），本仓
// 经句柄 dlsym 取数据符号地址再解引用（见 DroraFrameInfoKeysLoad）。
static void *g_pipSCKHandle = nullptr;
static bool PipSCKFrameworkLoaded() {
  if (g_pipSCKLoaded) return true;
  void *h = dlopen(
      "/System/Library/Frameworks/ScreenCaptureKit.framework/Versions/A/ScreenCaptureKit",
      RTLD_LAZY | RTLD_LOCAL);
  if (h == nullptr) return false;
  g_pipSCKLoaded = (NSClassFromString(@"SCScreenshotManager") != nil);
  if (g_pipSCKLoaded) g_pipSCKHandle = h;
  return g_pipSCKLoaded;
}
static bool PipSCKAvailable() { return PipSCKFrameworkLoaded(); }
""",
    """// [批次 sck-framework-directlink] 七桩类晋升 SCK 真名 @interface：仅声明选择子签名
// （签名面与旧桩逐字一致），无 @implementation——类实体由直链 ScreenCaptureKit 框架
// 提供，[SCXxx ...] 类名直发生成 _OBJC_CLASS_$_SCXxx 外部引用（官方 nm -u 五类 ref
// 逐字对齐：SCContentFilter/SCScreenshotManager/SCShareableContent/SCStream/
// SCStreamConfiguration）。旧稿 dlopen+NSClassFromString 桥与类缺失回退 CG 路径一并
// 退役（官方纯直链无兜底）。
@interface SCContentFilter : NSObject
- (instancetype)initWithDesktopIndependentWindow:(id)window;
- (CGRect)contentRect;  // [S] CaptureWindowImageViaSC 0x3f8f4 [filter contentRect]
@end
@interface SCStreamConfiguration : NSObject
// [批次 pip-methods-final] CaptureWindowImageViaSC 增选子（[S] 0x3f8e8
// setIgnoreShadowsSingleWindow:YES / 0x3f9d4 setPixelFormat:'ARGB'=0x42475241）
- (void)setIgnoreShadowsSingleWindow:(BOOL)s;
- (void)setPixelFormat:(int)fourcc;
- (void)setWidth:(int)w;
- (void)setHeight:(int)h;
- (void)setShowsCursor:(BOOL)s;
- (void)setQueueDepth:(int)d;
- (void)setSourceRect:(CGRect)r;
@end
@interface SCRunningApplication : NSObject
- (int32_t)processID;
- (NSString *)bundleIdentifier;
@end
@interface SCWindow : NSObject
- (uint32_t)windowID;
- (id)owningApplication;
- (CGRect)frame;
@end
@interface SCShareableContent : NSObject
// [S] 类方法（SDK SCShareableContent.h:162 同为 +，ABI=对类对象 objc_msgSend）
+ (void)getShareableContentExcludingDesktopWindows:(BOOL)x
                                onScreenWindowsOnly:(BOOL)o
                                  completionHandler:(void (^)(id content, NSError *error))h;
@end
@interface SCScreenshotManager : NSObject
// [S] 类方法（SDK SCScreenshotManager.h:152 同为 +，macOS 14.0 门在调用点运行时判）
+ (void)captureImageWithFilter:(id)filter configuration:(id)cfg
             completionHandler:(void (^)(CGImageRef image, NSError *error))h;
@end
// [批次 pip-methods-final] SCStream 声明（[S] CaptureWindowImageViaSC 0x3f9fc class ref：
// initWithFilter:configuration:delegate: 0x3fa14 / addStreamOutput:type:
// sampleHandlerQueue:error: 0x3fb44 / startCaptureWithCompletionHandler: 0x3fc38）
// [批次 sck-frame-stream] stopCapture 面定谳（[S] 帧块 0x40298 与主线程超时路径
// 0x3eb48 两调用点均为 stopCaptureWithCompletionHandler:（完成块=全局空块
// 0x407bc ret），无裸 stopCapture 调用面）——旧稿无参形态勘正；仅声明选择子
// 签名，运行时对 SCK 真类分发）
@interface SCStream : NSObject
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
@end
""",
)

# —— ④ OneShotStreamOutput 块签名注释 + 不透明 typedef 退役 ——
edit(
    "cmsample-typedef-retire",
    """// [S][E] 块签名（批次 sck-frame-stream 定谳）：_frameHandler 形参为
// CMSampleBufferRef——didOutputSampleBuffer 原样透传，setFrameHandler: 栈块
// （0x4003c）以 x1=sample 承接后在块内做 FrameInfo 四键解析+BGRA 拷贝；本仓以
// 不透明 DroraCMSampleBufferRef 承载（SCK/CoreMedia 头不引入，运行时同实体）。
typedef struct opaqueDroraCMSampleBuffer *DroraCMSampleBufferRef;
@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(DroraCMSampleBufferRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);               // [S] _errorHandler@+16（@? block）
}
@property (atomic, copy) void (^frameHandler)(DroraCMSampleBufferRef);""",
    """// [S][E] 块签名（批次 sck-frame-stream 定谳）：_frameHandler 形参为
// CMSampleBufferRef——didOutputSampleBuffer 原样透传，setFrameHandler: 栈块
// （0x4003c）以 x1=sample 承接后在块内做 FrameInfo 四键解析+BGRA 拷贝；[批次
// sck-framework-directlink] CoreMedia 直链后改用头文件真类型（旧稿不透明
// typedef 承载退役）。
@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(CMSampleBufferRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);               // [S] _errorHandler@+16（@? block）
}
@property (atomic, copy) void (^frameHandler)(CMSampleBufferRef);""",
)

edit(
    "oneshot-method-signature",
    """- (void)stream:(id)stream
    didOutputSampleBuffer:(DroraCMSampleBufferRef)sampleBuffer
                  ofType:(int)type {""",
    """- (void)stream:(id)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                  ofType:(int)type {""",
)

edit(
    "oneshot-handler-local",
    """  void (^handler)(DroraCMSampleBufferRef) = self.frameHandler;  // [E] 0x1408""",
    """  void (^handler)(CMSampleBufferRef) = self.frameHandler;  // [E] 0x1408""",
)

# —— ⑤ 官方形态来源注释（dlopen 桥叙述改直链） ——
edit(
    "via-sc-comment-directlink",
    """// 反汇编逐块完整写出。官方 LC_LOAD_DYLIB 直链 ScreenCaptureKit/CoreMedia/
// CoreVideo 三框架（otool -L 实证）；本仓 dlopen 桥 + NSClassFromString 动态
// 分发（binding.gyp 未链三框架，循 CVDisplayLink 桥先例）。""",
    """// 反汇编逐块完整写出。官方 LC_LOAD_DYLIB 直链 ScreenCaptureKit/CoreMedia/
// CoreVideo 三框架（otool -L 实证）；[批次 sck-framework-directlink] 本仓同直链
// （binding.gyp 补链三框架，类 ref/常量/函数 U 符号直涌现，dlopen 桥退役）。""",
)

# —— ⑥ CoreMedia/CoreVideo 桥（struct+loader）退役 ——
edit(
    "cm-cv-bridge-retire",
    """// [I] CoreMedia/CoreVideo dlsym 桥（binding.gyp 未链；官方 LC_LOAD_DYLIB 直链；
// CVDisplayLink 桥同款零构建面）。批次 sck-frame-stream 增：CMSampleBufferIsValid
// （0x40b6c）/ CMSampleBufferGetSampleAttachmentsArray（0x400a0）/
// CVPixelBufferGetPixelFormatType（0x40b84）。
static struct {
  void *coreMedia = nullptr, *coreVideo = nullptr;
  bool resolved = false;
  Boolean (*isValid)(DroraCMSampleBufferRef) = nullptr;
  CFArrayRef (*getAttachmentsArray)(DroraCMSampleBufferRef, Boolean) = nullptr;
  CVImageBufferRef (*getImageBuffer)(DroraCMSampleBufferRef) = nullptr;
  uint32_t (*getPixelFormatType)(CVImageBufferRef) = nullptr;
  CVReturn (*lockBase)(CVImageBufferRef, uint64_t) = nullptr;
  CVReturn (*unlockBase)(CVImageBufferRef, uint64_t) = nullptr;
  size_t (*getWidth)(CVImageBufferRef) = nullptr;
  size_t (*getHeight)(CVImageBufferRef) = nullptr;
  size_t (*getBytesPerRow)(CVImageBufferRef) = nullptr;
  void *(*getBaseAddress)(CVImageBufferRef) = nullptr;
} g_pipCMBridge;
static bool DroraCMBridgeLoad() {
  if (g_pipCMBridge.resolved) return g_pipCMBridge.getImageBuffer != nullptr;
  g_pipCMBridge.resolved = true;
  g_pipCMBridge.coreMedia =
      dlopen("/System/Library/Frameworks/CoreMedia.framework/Versions/A/CoreMedia",
             RTLD_LAZY | RTLD_LOCAL);
  g_pipCMBridge.coreVideo =
      dlopen("/System/Library/Frameworks/CoreVideo.framework/Versions/A/CoreVideo",
             RTLD_LAZY | RTLD_LOCAL);
  if (g_pipCMBridge.coreMedia == nullptr || g_pipCMBridge.coreVideo == nullptr) return false;
  g_pipCMBridge.isValid = (Boolean (*)(DroraCMSampleBufferRef))dlsym(
      g_pipCMBridge.coreMedia, "CMSampleBufferIsValid");
  g_pipCMBridge.getAttachmentsArray =
      (CFArrayRef (*)(DroraCMSampleBufferRef, Boolean))dlsym(
          g_pipCMBridge.coreMedia, "CMSampleBufferGetSampleAttachmentsArray");
  g_pipCMBridge.getImageBuffer = (CVImageBufferRef (*)(DroraCMSampleBufferRef))dlsym(
      g_pipCMBridge.coreMedia, "CMSampleBufferGetImageBuffer");
  g_pipCMBridge.getPixelFormatType = (uint32_t (*)(CVImageBufferRef))dlsym(
      g_pipCMBridge.coreVideo, "CVPixelBufferGetPixelFormatType");
  g_pipCMBridge.lockBase =
      (CVReturn (*)(CVImageBufferRef, uint64_t))dlsym(g_pipCMBridge.coreVideo,
                                                      "CVPixelBufferLockBaseAddress");
  g_pipCMBridge.unlockBase =
      (CVReturn (*)(CVImageBufferRef, uint64_t))dlsym(g_pipCMBridge.coreVideo,
                                                      "CVPixelBufferUnlockBaseAddress");
  g_pipCMBridge.getWidth =
      (size_t (*)(CVImageBufferRef))dlsym(g_pipCMBridge.coreVideo, "CVPixelBufferGetWidth");
  g_pipCMBridge.getHeight =
      (size_t (*)(CVImageBufferRef))dlsym(g_pipCMBridge.coreVideo, "CVPixelBufferGetHeight");
  g_pipCMBridge.getBytesPerRow = (size_t (*)(CVImageBufferRef))dlsym(
      g_pipCMBridge.coreVideo, "CVPixelBufferGetBytesPerRow");
  g_pipCMBridge.getBaseAddress = (void *(*)(CVImageBufferRef))dlsym(
      g_pipCMBridge.coreVideo, "CVPixelBufferGetBaseAddress");
  return g_pipCMBridge.getImageBuffer != nullptr && g_pipCMBridge.isValid != nullptr &&
         g_pipCMBridge.getAttachmentsArray != nullptr &&
         g_pipCMBridge.getPixelFormatType != nullptr && g_pipCMBridge.lockBase != nullptr &&
         g_pipCMBridge.unlockBase != nullptr && g_pipCMBridge.getWidth != nullptr &&
         g_pipCMBridge.getHeight != nullptr && g_pipCMBridge.getBytesPerRow != nullptr &&
         g_pipCMBridge.getBaseAddress != nullptr;
}
""",
    """// [批次 sck-framework-directlink] CoreMedia/CoreVideo dlsym 桥退役：binding.gyp 补链
// 两框架后 CMSampleBuffer*/CVPixelBuffer* 头文件原型直调（U 符号涌现，官方 nm -u
// 同名十符号）。批次 sck-frame-stream 的符号备注随桥退役留档：CMSampleBufferIsValid
// （0x40b6c）/ CMSampleBufferGetSampleAttachmentsArray（0x400a0）/
// CVPixelBufferGetPixelFormatType（0x40b84）。
""",
)

# —— ⑦ FrameInfo 五常量：dlsym 句柄解析 → extern 直引用 ——
edit(
    "frameinfo-keys-extern",
    """// [S] SCStreamFrameInfo 五键（Status/ContentScale/ScaleFactor/ContentRect/
// ScreenRect）为 SCK 导出的 CFStringRef 常量数据符号——官方字面量池间接引用
// （0x400d4 Status / 0x40120 ContentScale / 0x4013c ScaleFactor / 0x4016c
// ContentRect / 0x40188 ScreenRect）；本仓经 dlopen 句柄 dlsym 取地址解引用。
static struct {
  bool resolved = false;
  CFStringRef status = nullptr, contentScale = nullptr, scaleFactor = nullptr,
              contentRect = nullptr, screenRect = nullptr;
} g_pipFrameInfoKeys;
static bool DroraFrameInfoKeysLoad() {
  if (g_pipFrameInfoKeys.resolved) return g_pipFrameInfoKeys.status != nullptr;
  g_pipFrameInfoKeys.resolved = true;
  if (!PipSCKFrameworkLoaded() || g_pipSCKHandle == nullptr) return false;
  auto pick = [](const char *sym) -> CFStringRef {
    void *addr = dlsym(g_pipSCKHandle, sym);
    return addr == nullptr ? nullptr : *(CFStringRef *)addr;
  };
  g_pipFrameInfoKeys.status = pick("SCStreamFrameInfoStatus");
  g_pipFrameInfoKeys.contentScale = pick("SCStreamFrameInfoContentScale");
  g_pipFrameInfoKeys.scaleFactor = pick("SCStreamFrameInfoScaleFactor");
  g_pipFrameInfoKeys.contentRect = pick("SCStreamFrameInfoContentRect");
  g_pipFrameInfoKeys.screenRect = pick("SCStreamFrameInfoScreenRect");
  return g_pipFrameInfoKeys.status != nullptr && g_pipFrameInfoKeys.contentScale != nullptr &&
         g_pipFrameInfoKeys.scaleFactor != nullptr &&
         g_pipFrameInfoKeys.contentRect != nullptr &&
         g_pipFrameInfoKeys.screenRect != nullptr;
}
""",
    """// [S] SCStreamFrameInfo 五键（Status/ContentScale/ScaleFactor/ContentRect/
// ScreenRect）为 SCK 导出的常量数据符号——官方字面量池间接引用（0x400d4 Status /
// 0x40120 ContentScale / 0x4013c ScaleFactor / 0x4016c ContentRect / 0x40188
// ScreenRect；官方 nm -u _SCStreamFrameInfo* 五 U 符号实证）。[批次
// sck-framework-directlink] 直链 ScreenCaptureKit → 声明即引用（U 符号涌现），
// dlsym 句柄解析桥退役。SDK 头原型为 SCStreamFrameInfo const（= NSString *const，
// SCStream.h:390 typedef NSString * SCStreamFrameInfo NS_TYPED_ENUM），此处
// extern "C" 手写等价声明，不引入 SCK 头（防与官方头可用性宏纠缠）。
extern "C" {
extern NSString *const SCStreamFrameInfoStatus;
extern NSString *const SCStreamFrameInfoContentScale;
extern NSString *const SCStreamFrameInfoScaleFactor;
extern NSString *const SCStreamFrameInfoContentRect;
extern NSString *const SCStreamFrameInfoScreenRect;
}
""",
)

# —— ⑧ CopyBgraImageFromSampleBuffer 直调 ——
edit(
    "copybgra-direct-calls",
    """static CGImageRef DroraCopyBgraImageFromSampleBuffer(DroraCMSampleBufferRef sample) {
  if (!DroraCMBridgeLoad()) return nullptr;  // [I] 官方直链无此门（符号必在）；桥需
  const auto &b = g_pipCMBridge;
  if (!b.isValid(sample)) return nullptr;   // [E] 0x40b6c
  CVImageBufferRef pb = b.getImageBuffer(sample);  // [E] 0x40b78
  if (pb == nullptr) return nullptr;               // [E] 0x40b7c
  if (b.getPixelFormatType(pb) != 0x42475241u) return nullptr;  // [E] 0x40b84-0x40b94 'BGRA'
  if (b.lockBase(pb, 0x1) != 0) return nullptr;    // [E] 0x40ba0（锁定失败无解锁）
  const size_t w = b.getWidth(pb), h = b.getHeight(pb), bpr = b.getBytesPerRow(pb);
  void *base = b.getBaseAddress(pb);  // [E] 0x40bec
  if (base == nullptr || w == 0 || h == 0 || bpr < w * 4) {  // [E] 0x40bf0-0x40c04
    b.unlockBase(pb, 0x1);           // [E] 0x40c10-0x40c18 解锁+null
    return nullptr;
  }
  if (h != 0 && static_cast<unsigned long long>(bpr) > UINT64_MAX / h) {  // [E] 0x40c08 umulh 高字!=0
    b.unlockBase(pb, 0x1);
    return nullptr;
  }
  CFDataRef data =
      CFDataCreate(kCFAllocatorDefault, (const UInt8 *)base, (CFIndex)(bpr * h));  // 0x40c4c
  b.unlockBase(pb, 0x1);  // [E] 0x40c5c""",
    """static CGImageRef DroraCopyBgraImageFromSampleBuffer(CMSampleBufferRef sample) {
  if (!CMSampleBufferIsValid(sample)) return nullptr;   // [E] 0x40b6c
  CVImageBufferRef pb = CMSampleBufferGetImageBuffer(sample);  // [E] 0x40b78
  if (pb == nullptr) return nullptr;               // [E] 0x40b7c
  if (CVPixelBufferGetPixelFormatType(pb) != 0x42475241u) return nullptr;  // [E] 0x40b84-0x40b94 'BGRA'
  if (CVPixelBufferLockBaseAddress(pb, 0x1) != 0) return nullptr;    // [E] 0x40ba0（锁定失败无解锁）
  const size_t w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb),
               bpr = CVPixelBufferGetBytesPerRow(pb);
  void *base = CVPixelBufferGetBaseAddress(pb);  // [E] 0x40bec
  if (base == nullptr || w == 0 || h == 0 || bpr < w * 4) {  // [E] 0x40bf0-0x40c04
    CVPixelBufferUnlockBaseAddress(pb, 0x1);           // [E] 0x40c10-0x40c18 解锁+null
    return nullptr;
  }
  if (h != 0 && static_cast<unsigned long long>(bpr) > UINT64_MAX / h) {  // [E] 0x40c08 umulh 高字!=0
    CVPixelBufferUnlockBaseAddress(pb, 0x1);
    return nullptr;
  }
  CFDataRef data =
      CFDataCreate(kCFAllocatorDefault, (const UInt8 *)base, (CFIndex)(bpr * h));  // 0x40c4c
  CVPixelBufferUnlockBaseAddress(pb, 0x1);  // [E] 0x40c5c""",
)

# —— ⑨ CaptureWindowImageViaSC 派发块：门+类查找退役 ——
edit(
    "via-sc-dispatch-gate",
    """  dispatch_async(qos, ^{
    // [I] 官方直链 SCK 类（0x3f4d4 类 ref 直发，类必在）；本仓 dlopen 桥——加载
    // 失败/类缺失 → Complete(null)
    if (!PipSCKFrameworkLoaded()) {
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }
    Class shareCls = NSClassFromString(@"SCShareableContent");
    if (shareCls == Nil) {
      DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
      return;
    }
    [(DroraSCStubSCShareableContent *)shareCls
        getShareableContentExcludingDesktopWindows:NO   // [E] 0x3f570 w2=0""",
    """  dispatch_async(qos, ^{
    // [批次 sck-framework-directlink] 官方直链 SCK 类（0x3f4d4 类 ref 直发，类必在）
    // ——本仓同直链，dlopen 桥与类缺失回退退役
    [SCShareableContent
        getShareableContentExcludingDesktopWindows:NO   // [E] 0x3f570 w2=0""",
)

edit(
    "via-sc-window-casts",
    """      for (id w in windows) {  // [E] 0x3f6a4 起 fast 枚举
        if ([(DroraSCStubSCWindow *)w windowID] != windowId) continue;  // 0x3f708-0x3f714
        if (identityFlag == 1) {  // [E] 0x3f718-0x3f720 flag!=1 → 仅 windowID 即中
          id owner = [(DroraSCStubSCWindow *)w owningApplication];  // 0x3f724
          if (owner == nil) continue;  // [E] 0x3f738
          if ([(DroraSCStubSCRunningApplication *)owner processID] != pid) continue;
          if (bundleNs == nil) continue;  // [E] 0x3f750-0x3f754
          NSString *bid = [(DroraSCStubSCRunningApplication *)owner bundleIdentifier];""",
    """      for (id w in windows) {  // [E] 0x3f6a4 起 fast 枚举
        if ([(SCWindow *)w windowID] != windowId) continue;  // 0x3f708-0x3f714
        if (identityFlag == 1) {  // [E] 0x3f718-0x3f720 flag!=1 → 仅 windowID 即中
          id owner = [(SCWindow *)w owningApplication];  // 0x3f724
          if (owner == nil) continue;  // [E] 0x3f738
          if ([(SCRunningApplication *)owner processID] != pid) continue;
          if (bundleNs == nil) continue;  // [E] 0x3f750-0x3f754
          NSString *bid = [(SCRunningApplication *)owner bundleIdentifier];""",
)

edit(
    "via-sc-class-lookups",
    """      Class filterCls = NSClassFromString(@"SCContentFilter");
      Class streamCls = NSClassFromString(@"SCStream");
      Class cfgCls = NSClassFromString(@"SCStreamConfiguration");
      // [I] 官方 0x3f8c4 起对类 ref 直发消息（直链必在无空检）；本仓桥接三查
      if (filterCls == Nil || cfgCls == Nil || streamCls == Nil) {
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      DroraSCStubSCContentFilter *filter = [[(DroraSCStubSCContentFilter *)filterCls alloc]
          initWithDesktopIndependentWindow:found];  // [E] 0x3f8d0
      DroraSCStubSCStreamConfiguration *cfg =
          [[(DroraSCStubSCStreamConfiguration *)cfgCls alloc] init];  // [E] 0x3f8e0""",
    """      // [批次 sck-framework-directlink] 官方 0x3f8c4 起对类 ref 直发消息（直链必在
      // 无空检）——本仓同直链，桥接三查退役
      SCContentFilter *filter = [[SCContentFilter alloc]
          initWithDesktopIndependentWindow:found];  // [E] 0x3f8d0
      SCStreamConfiguration *cfg =
          [[SCStreamConfiguration alloc] init];  // [E] 0x3f8e0""",
)

edit(
    "via-sc-stream-alloc",
    """      DroraSCStubSCStream *stream = [[(DroraSCStubSCStream *)streamCls alloc]
          initWithFilter:filter configuration:cfg delegate:output];  // [E] 0x3fa14""",
    """      SCStream *stream = [[SCStream alloc]
          initWithFilter:filter configuration:cfg delegate:output];  // [E] 0x3fa14""",
)

# —— ⑩ 帧块：块签名 + 桥载入门 + 五键直引用 ——
edit(
    "frameblock-head",
    """      output.frameHandler = ^(DroraCMSampleBufferRef sample) {""",
    """      output.frameHandler = ^(CMSampleBufferRef sample) {""",
)

edit(
    "frameblock-bridge-gate",
    """        if (sample == nullptr) return;
        if (!DroraCMBridgeLoad() || !DroraFrameInfoKeysLoad()) return;  // [I] 桥载入门
        const auto &b = g_pipCMBridge;
        const auto &k = g_pipFrameInfoKeys;
        CFArrayRef attachments = b.getAttachmentsArray(sample, false);  // [E] 0x400a0""",
    """        if (sample == nullptr) return;
        CFArrayRef attachments =
            CMSampleBufferGetSampleAttachmentsArray(sample, false);  // [E] 0x400a0""",
)

edit(
    "frameblock-keys",
    """        NSNumber *statusNum = info[(__bridge id)k.status];""",
    """        NSNumber *statusNum = info[SCStreamFrameInfoStatus];""",
)

edit(
    "frameblock-scale-keys",
    """        if (!DroraFrameInfoPositiveNumber(info, (__bridge NSString *)k.contentScale,
                                          &contentScale))
          return;
        if (!DroraFrameInfoPositiveNumber(info, (__bridge NSString *)k.scaleFactor,
                                          &scaleFactor))
          return;""",
    """        if (!DroraFrameInfoPositiveNumber(info, SCStreamFrameInfoContentScale,
                                          &contentScale))
          return;
        if (!DroraFrameInfoPositiveNumber(info, SCStreamFrameInfoScaleFactor,
                                          &scaleFactor))
          return;""",
)

edit(
    "frameblock-rect-keys",
    """        if (!DroraFrameInfoRect(info, (__bridge NSString *)k.contentRect,
                                &contentRectFrame))
          return;
        if (!DroraFrameInfoRect(info, (__bridge NSString *)k.screenRect, &screenRectFrame))
          return;""",
    """        if (!DroraFrameInfoRect(info, SCStreamFrameInfoContentRect,
                                &contentRectFrame))
          return;
        if (!DroraFrameInfoRect(info, SCStreamFrameInfoScreenRect, &screenRectFrame))
          return;""",
)

edit(
    "frameblock-strongstream",
    """        DroraSCStubSCStream *strongStream =
            (DroraSCStubSCStream *)weakStream.loadRetained();  // [E] 0x40260""",
    """        SCStream *strongStream =
            (SCStream *)weakStream.loadRetained();  // [E] 0x40260""",
)

edit(
    "timeout-stream-type",
    """    DroraSCStubSCStream *timeoutStream = [(id)wait->stream retain];  // [E] 0x3eb00""",
    """    SCStream *timeoutStream = [(id)wait->stream retain];  // [E] 0x3eb00""",
)

# —— ⑪ CVDisplayLink 启停直调 ——
edit(
    "stopdisplaylink-direct",
    """- (void)stopDisplayLinkLocked {
  if (_displayLink != nullptr) {
    if (g_pipCVStop != nullptr) g_pipCVStop(_displayLink);
    if (g_pipCVRelease != nullptr) g_pipCVRelease(_displayLink);
    _displayLink = nullptr;
  }
}""",
    """- (void)stopDisplayLinkLocked {
  if (_displayLink != nullptr) {
    CVDisplayLinkStop(_displayLink);
    CVDisplayLinkRelease(_displayLink);
    _displayLink = nullptr;
  }
}""",
)

edit(
    "startdisplaylink-direct",
    """  if (_displayLink != nullptr) return YES;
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
  }""",
    """  if (_displayLink != nullptr) return YES;
  CVDisplayLinkRef link = nullptr;
  if (CVDisplayLinkCreateWithActiveCGDisplays(&link) != 0 || link == nullptr) return NO;
  if (CVDisplayLinkSetCurrentCGDisplay(link, CGMainDisplayID()) != 0 ||
      CVDisplayLinkSetOutputCallback(link, PipDisplayLinkCallback, (__bridge void *)self) != 0) {
    CVDisplayLinkRelease(link);
    return NO;
  }
  if (CVDisplayLinkStart(link) != 0) {
    CVDisplayLinkRelease(link);
    return NO;
  }""",
)

# —— ⑫ verified 配置构造/启动/截帧面 ——
edit(
    "buildvcfg-direct",
    """  Class cfgCls = NSClassFromString(@"SCStreamConfiguration");
  if (cfgCls == Nil) return nil;
  id cfg = [[cfgCls alloc] init];
  if (cfg == nil) return nil;
  [(DroraSCStubSCStreamConfiguration *)cfg setWidth:(int)contentSize.width];
  [(DroraSCStubSCStreamConfiguration *)cfg setHeight:(int)contentSize.height];
  [(DroraSCStubSCStreamConfiguration *)cfg setShowsCursor:NO];
  [(DroraSCStubSCStreamConfiguration *)cfg setQueueDepth:3];
  if (srcRect.size.width > 0 && srcRect.size.height > 0)
    [(DroraSCStubSCStreamConfiguration *)cfg setSourceRect:srcRect];
  return [cfg autorelease];""",
    """  SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
  if (cfg == nil) return nil;
  [cfg setWidth:(int)contentSize.width];
  [cfg setHeight:(int)contentSize.height];
  [cfg setShowsCursor:NO];
  [cfg setQueueDepth:3];
  if (srcRect.size.width > 0 && srcRect.size.height > 0)
    [cfg setSourceRect:srcRect];
  return [cfg autorelease];""",
)

edit(
    "startresolved-gate-retire",
    """  if (!PipSCKFrameworkLoaded()) return NO;
  Class mgrCls = NSClassFromString(@"SCScreenshotManager");
  if (mgrCls == nil || _verifiedFilter == nil) return NO;""",
    """  if (_verifiedFilter == nil) return NO;""",
)

edit(
    "captureonce-gate-retire",
    """  _pendingVerifiedCaptures.fetch_add(1);
  if (!PipSCKFrameworkLoaded()) {
    _pendingVerifiedCaptures.fetch_sub(1);
    return;
  }
  Class mgrCls = NSClassFromString(@"SCScreenshotManager");
  if (mgrCls == nil) {
    _pendingVerifiedCaptures.fetch_sub(1);
    return;
  }
  uint64_t gen = _generation;""",
    """  _pendingVerifiedCaptures.fetch_add(1);
  uint64_t gen = _generation;""",
)

edit(
    "captureonce-send-direct",
    """  [(DroraSCStubSCScreenshotManager *)mgrCls
      captureImageWithFilter:filter
               configuration:cfg""",
    """  [SCScreenshotManager
      captureImageWithFilter:filter
               configuration:cfg""",
)

# —— ⑬ verified 源刷新/复合刷新面 ——
edit(
    "refreshsource-direct",
    """  id app = [(DroraSCStubSCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(DroraSCStubSCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(DroraSCStubSCRunningApplication *)app bundleIdentifier];
  if (bid == nil) return NO;
  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  Class filterCls = NSClassFromString(@"SCContentFilter");
  if (filterCls == Nil) return NO;
  id newFilter = [[(DroraSCStubSCContentFilter *)[filterCls alloc]
      initWithDesktopIndependentWindow:scWindow] retain];  // [E] 0x7e9dc 构造
  if (newFilter == nil) return NO;""",
    """  id app = [(SCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(SCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(SCRunningApplication *)app bundleIdentifier];
  if (bid == nil) return NO;
  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  SCContentFilter *newFilter = [[[SCContentFilter alloc]
      initWithDesktopIndependentWindow:scWindow] retain];  // [E] 0x7e9dc 构造
  if (newFilter == nil) return NO;""",
)

edit(
    "refreshsource-frame",
    """  CGRect frame = [(DroraSCStubSCWindow *)scWindow frame];""",
    """  CGRect frame = [(SCWindow *)scWindow frame];""",
)

edit(
    "refreshcomposite-casts",
    """  if ([(DroraSCStubSCWindow *)scWindow windowID] != (uint32_t)_presentationWindowId) return NO;
  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;
  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;
  id app = [(DroraSCStubSCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(DroraSCStubSCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(DroraSCStubSCRunningApplication *)app bundleIdentifier];""",
    """  if ([(SCWindow *)scWindow windowID] != (uint32_t)_presentationWindowId) return NO;
  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;
  if (!PipLivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;
  id app = [(SCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(SCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(SCRunningApplication *)app bundleIdentifier];""",
)

# —— ⑭ SCWindow 解析 worker 面 ——
edit(
    "resolvescwindow-gate-retire",
    """  *outWindow = nil;
  if (!PipSCKFrameworkLoaded()) return;
  Class shareCls = NSClassFromString(@"SCShareableContent");
  if (shareCls == Nil) return;
  __block id content = nil;
  __block NSError *err = nil;
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  [(DroraSCStubSCShareableContent *)shareCls
      getShareableContentExcludingDesktopWindows:YES""",
    """  *outWindow = nil;
  __block id content = nil;
  __block NSError *err = nil;
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  [SCShareableContent
      getShareableContentExcludingDesktopWindows:YES""",
)

edit(
    "resolvescwindow-casts",
    """  for (id w in windows) {
    if ([(DroraSCStubSCWindow *)w windowID] != windowId) continue;
    // [S] 官方选择子=owningApplication（0x0fbe48 msgSend 存根）→ SCRunningApplication
    // 的 processID/bundleIdentifier（自造 owningApplicationPID 选择子在真类上崩溃，
    // 2026-11-20 探针实证后勘正）
    id owner = [(DroraSCStubSCWindow *)w owningApplication];
    int32_t wpid = owner != nil ? [(DroraSCStubSCRunningApplication *)owner processID] : 0;
    NSString *wbid = owner != nil ? [(DroraSCStubSCRunningApplication *)owner bundleIdentifier] : nil;""",
    """  for (id w in windows) {
    if ([(SCWindow *)w windowID] != windowId) continue;
    // [S] 官方选择子=owningApplication（0x0fbe48 msgSend 存根）→ SCRunningApplication
    // 的 processID/bundleIdentifier（自造 owningApplicationPID 选择子在真类上崩溃，
    // 2026-11-20 探针实证后勘正）
    id owner = [(SCWindow *)w owningApplication];
    int32_t wpid = owner != nil ? [(SCRunningApplication *)owner processID] : 0;
    NSString *wbid = owner != nil ? [(SCRunningApplication *)owner bundleIdentifier] : nil;""",
)

edit(
    "worker-onok-direct",
    """    if (scWindow != nil) {
      Class filterCls = NSClassFromString(@"SCContentFilter");
      if (filterCls != nil) {
        scFilter = [[(DroraSCStubSCContentFilter *)[filterCls alloc]
            initWithDesktopIndependentWindow:scWindow] autorelease];
      }
    }""",
    """    if (scWindow != nil) {
      scFilter = [[[SCContentFilter alloc]
          initWithDesktopIndependentWindow:scWindow] autorelease];
    }""",
)

# ================================================================ 执行
def apply(path, edits, label):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    for name, old, new in edits:
        n = text.count(old)
        if n != 1:
            print(f"[FAIL] {label} 锚 {name}: 命中 {n} 次（要求 1）", file=sys.stderr)
            sys.exit(1)
        text = text.replace(old, new)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"{label}: {len(edits)} 锚全中，已写回 {path}")


def main() -> int:
    apply(GYP, GYP_EDITS, "binding.gyp")
    apply(GEN, EDITS, "generate-mac-rebuilt.py")
    # 残留断言：桥面符号必须全部退役（防漏改）。
    with open(GEN, "r", encoding="utf-8") as f:
        text = f.read()
    for residual in (
        "DroraSCStub",
        "PipSCKFrameworkLoaded",
        "PipSCKAvailable",
        "g_pipSCKLoaded",
        "g_pipSCKHandle",
        "g_pipCMBridge",
        "DroraCMBridgeLoad",
        "g_pipFrameInfoKeys",
        "DroraFrameInfoKeysLoad",
        "DroraCMSampleBufferRef",
        "opaqueDroraCMSampleBuffer",
        "PipLoadCoreVideoBridge",
        "g_pipCVCreate",
        "g_pipCVBridgeReady",
        'NSClassFromString(@"SC',
        'dlopen(\n      "/System/Library/Frameworks/ScreenCaptureKit',
        'dlopen("/System/Library/Frameworks/CoreVideo',
        'dlopen("/System/Library/Frameworks/CoreMedia',
    ):
        if residual in text:
            print(f"[FAIL] 残留 {residual!r} 仍在生成器", file=sys.stderr)
            sys.exit(1)
    with open(GYP, "r", encoding="utf-8") as f:
        gyp = f.read()
    for fw in ("ScreenCaptureKit", "CoreMedia", "CoreVideo"):
        if f'"{fw}"' not in gyp:
            print(f"[FAIL] binding.gyp 缺框架 {fw}", file=sys.stderr)
            sys.exit(1)
    print("残留断言通过：桥面符号 0 残留，三框架已入 OTHER_LDFLAGS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
