#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SCK 帧流完整实现补丁（批次 sck-frame-stream · 2026-11-21）。

域范围（CaptureWindowImageViaSC 0x3e5a4 从 dlsym 桥近似升级为官方完整形态）：
  E1 SCStream 桩补 stopCaptureWithCompletionHandler: 选择子（官方 0x40298/
     0x3eb48 调用面；旧稿裸 stopCapture 无参形态勘正）+ SCK dlopen 句柄保留
     （帧信息键数据符号 dlsym 用）。
  E2 DroraOneShotStreamOutput 块签名升级 CGImageRef→DroraCMSampleBufferRef
     （官方 setFrameHandler: 栈块 0x4003c 以 x1=CMSampleBufferRef 承接，四键解析
     在块内完成）+ MRC dealloc 补官方 .cxx_destruct（0x150c）释放序。
  E3 整域段重写（官方反汇编逐块全量）：
     - FrameInfoPositiveNumber（0x4089c）/FrameInfoRect（0x409c8）两解析器
     - CopyBgraImageFromSampleBuffer（0x40b50）官方拷贝语义（CFDataCreate，
       旧稿零拷贝 DataProvider 近似勘正）+ CMSampleBufferIsValid/BGRA 格式门
     - ComputeFrameContentProjection（0x40cf0）+ FrameContentProjection 布局
     - 帧块 0x4003c 四键解析（Status/ContentScale/ScaleFactor/ContentRect/
       ScreenRect）→ BGRA 拷贝 → 投影 → CGImageCreateWithImageInRect → 摘
       handlers → stopCapture（空完成块）→ Complete
     - 错误块 0x40470 / startCapture 完成块 0x405c4（error==nil 零动作）
     - WaitState 布局勘正：lease shared_ptr@+0xb0（Complete 0x3ff84 摘取——
       旧稿误释 stream/output 两槽，两槽生命周期归析构 0x407f0）
     - 身份匹配勘正：flag 门（pid>0||bundle 非空）+ caseInsensitiveCompare
       （旧稿 isEqualToString）+ LivePidMatchesExpectedBundle
     - 主线程超时路径 0x3eaf8：自置 stage → 锁内摘 handlers → 锁外 stopCapture
     - outRect 仅成功单点写入（旧稿前置清零勘正）；1920 缩放链按 0x3f948 官方
       ceil/截断/下限 1 逐条形态
  [I] 本机无屏录 TCC——整链运行时行为不可端到端验证；代码按反汇编逐块完整写出。

用法：python3 sck-frame-stream.py [生成器路径]（默认同目录 ../generate-mac-rebuilt.py）。
锚失败 → 非零退出并打印失败锚名。不改真生成器由调用方以副本演练保证。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))
TARGET = sys.argv[1] if len(sys.argv) > 1 else DEFAULT

EDITS = []  # (锚名, 旧文本, 新文本)


def edit(name, old, new):
    EDITS.append((name, old, new))


# ------------------------------------------------------------- E1a SCStream 桩
edit(
    "E1a-scstream-stopcapture-selector",
    """// [批次 pip-methods-final] SCStream 桩（[S] CaptureWindowImageViaSC 0x3f9fc class ref：
// initWithFilter:configuration:delegate: 0x3fa14 / addStreamOutput:type:
// sampleHandlerQueue:error: 0x3fb44 / startCaptureWithCompletionHandler: 0x3fc38——
// stopCapture 同族 [I]；仅声明选择子签名，运行时对 SCK 真类分发）
@interface DroraSCStubSCStream : NSObject
- (instancetype)initWithFilter:(id)filter configuration:(id)cfg delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(int)type sampleHandlerQueue:(dispatch_queue_t)queue
                  error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
- (void)stopCapture;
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
- (void)stopCapture {}
@end""",
    """// [批次 pip-methods-final] SCStream 桩（[S] CaptureWindowImageViaSC 0x3f9fc class ref：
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
@end""",
)

# --------------------------------------------------------- E1b SCK 句柄保留
edit(
    "E1b-sck-handle-keep",
    """static bool g_pipSCKLoaded = false;
static bool PipSCKFrameworkLoaded() {
  if (g_pipSCKLoaded) return true;
  void *h = dlopen(
      "/System/Library/Frameworks/ScreenCaptureKit.framework/Versions/A/ScreenCaptureKit",
      RTLD_LAZY | RTLD_LOCAL);
  if (h == nullptr) return false;
  g_pipSCKLoaded = (NSClassFromString(@"SCScreenshotManager") != nil);
  return g_pipSCKLoaded;
}""",
    """static bool g_pipSCKLoaded = false;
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
}""",
)

# --------------------------------------- E2 OneShotStreamOutput 块签名升级
edit(
    "E2-oneshot-signature",
    """// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻，官方
// __objc_classname 独有；改名 Drora 前缀——对齐 ZcPip*→DroraPip* 改名约定）=====
// [S] 官方元数据（otool -oV）：NSObject 子类，INSTANCE_METHODS 7 项、ivar 2 项
// （_frameHandler@+8 / _errorHandler@+16，类型 @?=block，atomic+copy 属性——
// getter objc_getProperty / setter objc_setProperty_atomic_copy）、协议表
// SCStreamOutput(+1 项) 共 2 项（第二项=SCStreamDelegate——initWithFilter:
// configuration:delegate: 以本实例充 delegate [E] 0x3fa14）。
// [E] 七方法反汇编（0x13e8-0x150c）逐条：
//   stream:didOutputSampleBuffer:ofType:——type!=0（SCStreamOutputTypeScreen）直接
//   返回；取 frameHandler block 非空调 block(sampleBuffer)（0x141c ldr x8,[x19,#0x10]
//   block 调用约定）；stream:didStopWithError:——retain(error) → errorHandler block
//   非空调 block(error)；frameHandler/errorHandler=getProperty(atomic)；setFrameHandler:
//   /setErrorHandler:=setProperty_atomic_copy；.cxx_destruct=storeStrong nil（先
//   +0x10 errorHandler 后 +0x8 frameHandler）。
// 【死代码面登记：创建路径已取证=CaptureWindowImageViaSC（0x3f9ec class ref：
//   SCStreamConfiguration setWidth/Height aspect-fit + setPixelFormat:'ARGB'
//   (0x42475241) + setQueueDepth:1 → [[本类 alloc] init] → [[SCStream alloc]
//   initWithFilter:configuration:delegate:本实例] → setFrameHandler:/setErrorHandler:
//   栈块 → dispatch_queue_create("dev.zcode.cua-helper.window-capture-sample") →
//   addStreamOutput:type:0 → startCaptureWithCompletionHandler:）——该函数属
//   verified 窗口捕获域缺口，落地前本类无实例化路径（保留为已复刻死代码）】
@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(CGImageRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);   // [S] _errorHandler@+16（@? block）
}
// [I] 块签名：frame=didOutputSampleBuffer 透传样本承载（本仓以 CGImageRef 代
// CMSampleBufferRef——SCK 头不可用，死代码面无运行时差异）；error=didStopWithError
@property (atomic, copy) void (^frameHandler)(CGImageRef);
@property (atomic, copy) void (^errorHandler)(NSError *);
@end
@implementation DroraOneShotStreamOutput
// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回
- (void)stream:(id)stream didOutputSampleBuffer:(CGImageRef)sampleBuffer ofType:(int)type {
  (void)stream;
  if (type != 0) return;
  void (^handler)(CGImageRef) = self.frameHandler;  // [E] 0x1408 msgSend$frameHandler
  if (handler != nil) handler(sampleBuffer);        // [E] 0x141c-0x1428 block 调用
}
// [E] 0x1450-0x1498：retain(error) → errorHandler block 非空调 block(error)
- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
@end""",
    """// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻 + sck-frame-stream
// 块签名定谳；官方 __objc_classname 独有；改名 Drora 前缀——对齐 ZcPip*→DroraPip*
// 改名约定）=====
// [S] 官方元数据（otool -oV）：NSObject 子类，INSTANCE_METHODS 7 项、ivar 2 项
// （_frameHandler@+8 / _errorHandler@+16，类型 @?=block，atomic+copy 属性——
// getter objc_getProperty / setter objc_setProperty_atomic_copy）、协议表
// SCStreamOutput(+1 项) 共 2 项（第二项=SCStreamDelegate——initWithFilter:
// configuration:delegate: 以本实例充 delegate [E] 0x3fa14）。
// [E] 七方法反汇编（0x13e8-0x150c）逐条：
//   stream:didOutputSampleBuffer:ofType:（0x13e8）——type!=0（SCStreamOutputTypeScreen）
//   直接返回（0x13f4 cbz x4）；frameHandler block 非空调 block(sampleBuffer)
//   （0x141c ldr x8,[x19,#0x10] block 调用约定）；
//   stream:didStopWithError:（0x1450）——retain(error) → errorHandler block 非空
//   调 block(error)（0x1488-0x1494）；
//   frameHandler（0x14e4）/errorHandler（0x14f8）=objc_getProperty(atomic)；
//   setFrameHandler:（0x14f0）/setErrorHandler:（0x1504）=objc_setProperty_atomic_copy；
//   .cxx_destruct（0x150c）=storeStrong nil（先 +0x10 errorHandler 后 +0x8
//   frameHandler——MRC 下以 dealloc 手工释放，序一致）。
// [S][E] 块签名（批次 sck-frame-stream 定谳）：_frameHandler 形参为
// CMSampleBufferRef——didOutputSampleBuffer 原样透传，setFrameHandler: 栈块
// （0x4003c）以 x1=sample 承接后在块内做 FrameInfo 四键解析+BGRA 拷贝；本仓以
// 不透明 DroraCMSampleBufferRef 承载（SCK/CoreMedia 头不引入，运行时同实体）。
typedef struct opaqueDroraCMSampleBuffer *DroraCMSampleBufferRef;
@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(DroraCMSampleBufferRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);               // [S] _errorHandler@+16（@? block）
}
@property (atomic, copy) void (^frameHandler)(DroraCMSampleBufferRef);
@property (atomic, copy) void (^errorHandler)(NSError *);
@end
@implementation DroraOneShotStreamOutput
// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回
- (void)stream:(id)stream
    didOutputSampleBuffer:(DroraCMSampleBufferRef)sampleBuffer
                  ofType:(int)type {
  (void)stream;
  if (type != 0) return;
  void (^handler)(DroraCMSampleBufferRef) = self.frameHandler;  // [E] 0x1408
  if (handler != nil) handler(sampleBuffer);  // [E] 0x141c-0x1428 block 调用
}
// [E] 0x1450-0x14b0：retain(error) → errorHandler block 非空调 block(error)
- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
// [E] 0x150c .cxx_destruct 官方释放序（先 errorHandler@+0x10 后 frameHandler@+0x8）
// ——ARC 编译器生成面；本仓 MRC 以 dealloc 等价承载（块属性由 setter copy 持有）
- (void)dealloc {
  [_errorHandler release];
  [_frameHandler release];
  [super dealloc];
}
@end""",
)


def span_replace(src, name, start_mark, end_mark, new_text):
    """锚定段替换：start/end 标记各须唯一命中；替换 [start, end+len(end)) 全段。"""
    if src.count(start_mark) != 1:
        return None, f"{name}(start 标记非唯一:{src.count(start_mark)})"
    if src.count(end_mark) != 1:
        return None, f"{name}(end 标记非唯一:{src.count(end_mark)})"
    i = src.index(start_mark)
    j = src.index(end_mark) + len(end_mark)
    return src[:i] + new_text + src[j:], None


NEW_E3 = r'''// ===== [批次 sck-frame-stream] CaptureWindowImageViaSC 官方完整形态（0x3e5a4）=====
// [S][E] 官方四段全量逐块（订阅/回调/帧转换/清理）：
//   主体 0x3e5a4 / 派发块 0x3f4bc / 内容完成块 0x3f634 / Complete 0x3fefc /
//   帧块 0x4003c / 错误块 0x40470 / startCapture 完成块 0x405c4 / stopCapture
//   空完成块 0x407bc / WaitState 析构 0x407f0 / FrameInfoPositiveNumber 0x4089c /
//   FrameInfoRect 0x409c8 / CopyBgraImageFromSampleBuffer 0x40b50 /
//   ComputeFrameContentProjection 0x40cf0。
// macOS14 门（0x3e5f0）与 quality 0.55 链保持批次 6 已验形态（本域不动）。
// [I] 本机无屏录 TCC——整链运行时行为不可端到端验证（批次 5 同裁决）；代码按
// 反汇编逐块完整写出。官方 LC_LOAD_DYLIB 直链 ScreenCaptureKit/CoreMedia/
// CoreVideo 三框架（otool -L 实证）；本仓 dlopen 桥 + NSClassFromString 动态
// 分发（binding.gyp 未链三框架，循 CVDisplayLink 桥先例）。
// 定义置于匿名 namespace（与本 .mm 上方无名命名空间合并）——Mac_captureWindowImage
// 段（匿名 ns 内）的 [前向声明] 与此处 [定义] 必须同实体（否则各归全局/匿名两实体，
// 调用点悬空 undefined symbol，node-gyp 延迟绑定下运行时才爆——2026-11-21 演练实证）。
namespace {
// [S][E] WindowCaptureWaitState（operator new 0xd8=216B=0x18 控制块头+0xc0 对象；
// 布局由 0x3e688 构造与 0x407f0 __on_zero_shared 析构交叉定谳）：
//   +0x00 std::mutex（0x3e6e4 写签名 0x32AAABA7=_PTHREAD_MUTEX_SIG——魔数①即
//   mutex 构造签名，非独立魔数字段）/ +0x40 std::condition_variable（0x3e6fc 写
//   0x3CB0B1BB=_PTHREAD_COND_SIG——魔数②同源）
//   +0x70 stage 首写者字节 / +0x78 CGImageRef / +0x80..0x9f CGRect
//   +0xa0 __strong stream、+0xa8 __strong output（0x3fbcc/0x3fbdc objc_storeStrong
//   写入；析构 0x4083c/0x40844 objc_release 先 output 后 stream——生命周期归
//   WaitState，Complete 不动两槽）
//   +0xb0 shared_ptr<WorkerAdmissionLease>（0x3e714 从参数移入；Complete 0x3ff84
//   摘走锁外释放）——lease 参数两探针调用点（0xecec/0x14e04）均 null 入参 [I]，
//   本仓签名省略该参（批次先例），槽位保留恒空 shared_ptr 对齐布局与摘取语义。
// [S] MRC 禁 __weak（clang "cannot create __weak reference in file using manual
// reference checking" 诊断实证）——官方块弱引用对经 objc runtime C API 复刻：
// objc_initWeak（0x3fa40/0x3fa4c）/ objc_copyWeak（0x3fa9c-0x3faac 帧块 copy
// helper）/ objc_loadWeakRetained（0x40260-0x4026c 帧块 / 0x404ac 错误块 /
// 0x40604 启动块）/ objc_destroyWeak（块销毁）。块按值捕获本结构 → clang 生成
// copy helper 调拷贝构造（objc_copyWeak）、destroy helper 调析构（objc_destroy
// Weak）——与官方 ___copy_helper_block_ea8_32w/___destroy_helper_block 同构。
extern "C" {
id objc_initWeak(id *location, id value);
id objc_loadWeakRetained(id *location);
void objc_copyWeak(id *destination, id *source);
void objc_destroyWeak(id *location);
}
struct DroraWeakRef {
  id slot;
  DroraWeakRef() : slot(nil) {}
  explicit DroraWeakRef(id value) { objc_initWeak(&slot, value); }
  DroraWeakRef(const DroraWeakRef &other) { objc_copyWeak(&slot, (id *)&other.slot); }
  DroraWeakRef &operator=(const DroraWeakRef &) = delete;
  ~DroraWeakRef() { objc_destroyWeak(&slot); }
  // loadWeakRetained：返回 +1 引用，调用方 release（官方 0x402cc-0x402d8 平衡）
  id loadRetained() const { return objc_loadWeakRetained((id *)&slot); }
};
struct DroraWindowCaptureWaitState {
  std::mutex mutex;
  std::condition_variable cv;
  uint8_t completed = 0;      // [E] +0x70 首写者胜标记
  CGImageRef image = nullptr;  // [E] +0x78
  CGRect rect = CGRectNull;   // [E] +0x80..0x9f
  id stream = nil;            // [E] +0xa0（MRC 裸 id——storeStrong 语义手工 retain）
  id output = nil;            // [E] +0xa8
  std::shared_ptr<void> lease;  // [E] +0xb0（恒空 [I]，见上）
  ~DroraWindowCaptureWaitState() {
    // [E] 0x407f0 __on_zero_shared 析构序：CGImageRelease(image@+0x78) → lease
    // 释(+0xb0，成员自动) → objc_release(output@+0xa8) → objc_release(stream@+0xa0)
    // → cv → mutex（cv/mutex 由成员析构逆序承载——cv 先于 mutex，与官方一致）
    if (image != nullptr) CGImageRelease(image);
    [(id)output release];
    [(id)stream release];
  }
};
// [S][E] CompleteWindowCapture（0x3fefc-0x40010）：非空 image 先 CGImageRetain
// （0x3ff2c-0x3ff38）；锁内 stage 位==0 才写 image/rect/置位（0x3ff5c-0x3ff7c
// 直写 1）并摘 +0xb0 lease 对（0x3ff84 ldp x9,x22 → stp xzr,xzr）；锁外败者释
// 自持 image（0x3ff98-0x3ffa0）、释 lease（0x3ffb4 共享计数递减链）；cv.notify_one
// （0x3ffb0，cv@+0x40）。stream/output 槽不动——旧稿在 Complete 内释放两槽为
// 勘误（官方 0x3ff84 摘的是 lease 对）。
static void DroraCompleteWindowCapture(
    const std::shared_ptr<DroraWindowCaptureWaitState> &wait, CGImageRef image, CGRect rect) {
  CGImageRef held = image != nullptr ? CGImageRetain(image) : nullptr;
  std::shared_ptr<void> leaseOut;  // 声明先于锁 → 锁外析构（官方 0x3ff8c 释于解锁后）
  {
    std::lock_guard<std::mutex> g(wait->mutex);
    if ((wait->completed & 1) == 0) {
      wait->completed = 1;
      wait->image = held;
      held = nullptr;
      wait->rect = rect;
      leaseOut = std::move(wait->lease);  // [E] 0x3ff84 摘 lease 对（恒空 [I]）
      wait->lease = nullptr;
    }
  }
  if (held != nullptr) CGImageRelease(held);  // [E] 0x3ff98 败者释放
  leaseOut = nullptr;  // [E] 0x3ffb4 锁外释 lease（空槽无操作）
  wait->cv.notify_one();  // [E] 0x3ffb0
}
// [I] CoreMedia/CoreVideo dlsym 桥（binding.gyp 未链；官方 LC_LOAD_DYLIB 直链；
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
// [S] SCStreamFrameInfo 五键（Status/ContentScale/ScaleFactor/ContentRect/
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
// [S][E] FrameInfoPositiveNumber（0x4089c）(dict, key, double* out)：
// dict/key/out 空 → false（0x408d0/0x408d4）；dict[key] isKindOfClass:[NSNumber]
// （0x408f0-0x40908）→ doubleValue（0x40910）→ 位级正有限判定（0x40914-0x40940
// ccmp 链决策表）。【批次 8 复核勘正（recheck7）】机器解码（ccmp nzcv=#2 路径
// 直解）定谳：通过 ⟺ bits ∈ [1, 0x7FEFFFFFFFFFFFFF]——正 denormal（0x4093c
// GateB bits-1<2^52-1 LO 放行）与正 normal 有限（|bits|<0x7FF0000000000000 →
// x9=(|bits|+0xFFF0000000000000)>>53 ≤0x3FE → 0x40934 cmp LO 直过）过；
// +0.0（0x40928 sub x10,x8,#1 借位全 1 → GateB HS 拒）/负域（0x4092c cmn x8,#1
// gt 假 → nzcv=#2 C=1 → GateB bits-1 巨值恒拒）/±inf/NaN（|bits|≥
// 0x7FF0000000000000 → x9=0x3FF → HS → GateB bits-1≥2^52-1 拒）全拒。原记
// 「+inf/正 NaN 过（IEEE NaN 差异如实复刻）」与解码矛盾，作废；与投影 scale 门
// 0x40dd4-0x40e34（0x3fe/0xffffffffffffe 常量族）数学等价（同通过集）。
static bool DroraFrameInfoPositiveNumber(NSDictionary *dict, NSString *key, double *out) {
  if (dict == nil || out == nullptr) return false;  // [E] 0x408d0/0x408d4
  NSNumber *value = dict[key];  // [E] 0x408e0 objectForKeyedSubscript:
  if (![value isKindOfClass:[NSNumber class]]) return false;  // [E] 0x408f0-0x40908
  const double d = value.doubleValue;  // [E] 0x40910
  uint64_t bits = 0;
  memcpy(&bits, &d, sizeof(bits));
  // [E] 0x40918-0x40940：+0.0/负域/±inf/NaN（bits≥0x7FF0000000000000）全拒——
  // 上限由旧 0x8000000000000000 收紧至 0x7FF0000000000000（批次 8 勘正：旧值
  // 放行 +inf/正 NaN 与官方 ccmp 链矛盾）
  if (bits == 0 || bits >= 0x7FF0000000000000ull) return false;
  *out = d;
  return true;  // [E] 0x40944-0x40948
}
// [S][E] FrameInfoRect（0x409c8）(dict, key, CGRect* out)：dict[key]
// isKindOfClass:[NSDictionary]（0x40a20-0x40a38）→ CGRectMakeWithDictionary
// Representation（CGRectNull 初值 0x40a3c，调 0x40a54）→ CGRectIsNull/CGRectIsEmpty
// 拒（0x40a64/0x40a74）→ 四分量有限性（|bits|<=0x7fefffffffffffff——拒 ±inf/NaN，
// 0x40a7c-0x40ac0 逐分量）→ 写出 true（0x40afc-0x40b04）。
static bool DroraFrameInfoRect(NSDictionary *dict, NSString *key, CGRect *out) {
  if (dict == nil || out == nullptr) return false;  // [E] 0x40a00/0x40a04
  NSDictionary *value = dict[key];  // [E] 0x40a10 objectForKeyedSubscript:
  if (![value isKindOfClass:[NSDictionary class]]) return false;  // [E] 0x40a20-0x40a38
  CGRect r = CGRectNull;  // [E] 0x40a3c 字面量池 _CGRectNull 初值
  if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)value, &r))
    return false;  // [E] 0x40a54
  if (CGRectIsNull(r) || CGRectIsEmpty(r)) return false;  // [E] 0x40a64/0x40a74
  const double comps[4] = {r.origin.x, r.origin.y, r.size.width, r.size.height};
  for (int i = 0; i < 4; i++) {  // [E] 0x40a7c-0x40ac0 逐分量有限性
    uint64_t bits = 0;
    memcpy(&bits, &comps[i], sizeof(bits));
    if ((bits & 0x7fffffffffffffffull) > 0x7fefffffffffffffull) return false;
  }
  *out = r;
  return true;
}
// [S][E] CopyBgraImageFromSampleBuffer（0x40b50）——官方拷贝语义：
// CMSampleBufferIsValid（0x40b6c cbz → null）→ CMSampleBufferGetImageBuffer
// （0x40b78 空/null 路径 0x40b7c）→ CVPixelBufferGetPixelFormatType==0x42475241
// （'BGRA'——0x40b88 movk 组装；与 setPixelFormat 同字面，旧稿注释误标 'ARGB'
// 本批勘正）→ CVPixelBufferLockBaseAddress(pb,1=kReadOnly)（0x40ba0 失败 → null
// 不解锁）→ w/h/bpr/base（0x40bc4-0x40bec）→ base 空或 w/h 零 → 解锁+null
// （0x40bf0-0x40c18）→ bpr>=w*4（0x40bfc b.lo）→ bpr*h 64 位不溢出（0x40c08
// umulh 高字==0）→ CFDataCreate(kCFAllocatorDefault,base,bpr*h) 拷贝（0x40c4c）
// → UnlockBaseAddress(pb,1)（0x40c5c 拷贝后即解锁）→ CGDataProviderCreateWith
// CFData（0x40c68）→ CFRelease(data)（0x40c74）→ CGColorSpaceCreateDeviceRGB
// （0x40c7c）→ CGImageCreate(w,h,8,32,bpr,space,kCGBitmapByteOrder32Little|
// kCGImageAlphaFirst（=0x2002，0x40cac w6）,prov,decode=nullptr（0x40c90
// str xzr）,shouldInterpolate=false（0x40c8c）,kCGRenderingIntentDefault)（0x40cb4）
// → colorspace/provider 逐级 release。解锁后图像持独立字节副本——旧稿零拷贝
// DataProvider 包装为近似，本批对齐（帧缓冲由 SCK 复用，零拷贝悬垂风险一并消除）。
static CGImageRef DroraCopyBgraImageFromSampleBuffer(DroraCMSampleBufferRef sample) {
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
  b.unlockBase(pb, 0x1);  // [E] 0x40c5c
  if (data == nullptr) return nullptr;  // [E] 0x40c60
  CGDataProviderRef prov = CGDataProviderCreateWithCFData(data);  // [E] 0x40c68
  CFRelease(data);  // [E] 0x40c74
  if (prov == nullptr) return nullptr;  // [E] 0x40c78
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();  // [E] 0x40c7c
  CGImageRef img = nullptr;
  if (space != nullptr) {  // [E] 0x40c80 cbz
    img = CGImageCreate(w, h, 8, 32, bpr, space,
                        kCGBitmapByteOrder32Little | kCGImageAlphaFirst,  // [E] 0x2002
                        prov, nullptr, false, kCGRenderingIntentDefault);
    CGColorSpaceRelease(space);  // [E] 0x40cc0
  }
  CGDataProviderRelease(prov);  // [E] 0x40cd0
  return img;
}
// [S][E] FrameContentProjection 布局（0x41090-0x410ac 写出序）：crop@+0x00 /
// pointer@+0x20 / scaleX@+0x40 / scaleY@+0x48 / outW@+0x50 / outH@+0x58（0x60 字节）。
// 【跨段去重（批次 sck-frame-stream）：本结构/函数原定义于 pip-test-hooks 面
// （projectFrameContentForTest 0x15c0c 消费）——同一官方函数 0x40cf0 单一实现，
// 定义前移至本域（编译序在前）；字段/参名保持原面（crop/pointer/scaleX/scaleY/
// outW/outH；content=ContentRect、frame=ScreenRect、scaleX=contentScale、
// scaleY=scaleFactor），pip 面原段改为引用注释。本批勘正：原 isfinite scale 门
// → 官方位级正有限门（0x40dd4-0x40e34 ccmp 链：±0/负/±inf/NaN 拒、正 denormal
// 过——负 scale 官方拒而 isfinite 放行为旧稿缺口）】
struct DroraFrameContentProjection {
  CGRect crop, pointer;
  double scaleX, scaleY;  // [E] 出参 +0x40
  uint64_t outW, outH;    // [E] 出参 +0x50/+0x58
};
// [E] 0x43f1c TestProjectionRect：值非空 → IsArray → length==4 → 四元素 typeof
// number + 有限（0x440c4 |v|<inf 位级检查）→ [x,y,w,h] → CGRect；任一不过 false
// （pip-test-hooks 面原定义随 E3b 去重段并入——编译序前置）
static bool DroraTestProjectionRect(const Napi::Value &v, CGRect *out) {
  if (out == nullptr) return false;
  if (!v.IsArray()) return false;
  Napi::Array arr = v.As<Napi::Array>();
  if (arr.Length() != 4) return false;
  double c[4];
  for (uint32_t i = 0; i < 4; ++i) {
    Napi::Value e = arr[i];
    if (!e.IsNumber()) return false;
    double d = e.As<Napi::Number>().DoubleValue();
    if (!std::isfinite(d)) return false;
    c[i] = d;
  }
  *out = CGRectMake(c[0], c[1], c[2], c[3]);
  return true;
}
// [S][E] ComputeFrameContentProjection（0x40cf0）(content, frame, outW, outH,
// scaleX, scaleY, out*) → bool 逐条（帧块面与 pip 测试面共证）：
//   out 空 → false（0x40cf0）；content Null/Empty → false（0x40d44/0x40d5c）；
//   frame Null/Empty → false（0x40d74/0x40dd0）；outW/outH 零 → false（0x40dc8/
//   0x40dcc）；scaleX/scaleY 位级正有限（0x40dd4-0x40e34）；wsW=frame.w*scaleX /
//   wsH=frame.h*scaleX（两维均乘 scaleX [S] 原样，0x40e38-0x40e68 有限门）；
//   |content.wh − frame.wh*scaleX| ≤ max(2, frame.wh*scaleX*0.02)（0x40e6c-0x40eb0
//   ——0x3f947ae147ae147b=0.02 容差，fmaxnm 下限 2.0）；scaled=content×scaleY
//   非 Null/空/有限拒（0x40eb8-0x40f48）；scaled ⊆ CGRectInset((0,0,outW,outH),
//   -1,-1)（0x40f4c-0x40f78 内嵌 1px 包含检）；isect=Integral(scaled)∩(0,0,outW,
//   outH) Null/Empty 拒（0x40f84-0x40fb4）；pointer=frame.origin+(isect.origin/
//   scaleY−content.origin)*ratio、size=ratio*(isect.size/scaleY)，ratio=frame.wh/
//   content.wh（0x40fb8-0x40fe4）Null/Empty/有限拒（0x4000c-0x4088）；写出返回 true。
static bool DroraComputeFrameContentProjection(CGRect content, CGRect frame,
                                               uint64_t outW, uint64_t outH,
                                               double scaleX, double scaleY,
                                               DroraFrameContentProjection *out) {
  if (out == nullptr) return false;  // [E] 0x40cf0 cbz x2
  if (CGRectIsNull(content) || CGRectIsEmpty(content)) return false;  // 0x40d44-0x40d60
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame)) return false;      // 0x40d74/0x40dd0
  if (outW == 0 || outH == 0) return false;  // [E] 0x40dc8/0x40dcc
  // [E] 0x40dd4-0x40e34 位级正有限（±0/负/±inf/NaN 拒，正 denormal 过——旧稿
  // isfinite 为近似，本批对齐官方 ccmp 链决策表）
  const double scales[2] = {scaleX, scaleY};
  for (int i = 0; i < 2; i++) {
    uint64_t bits = 0;
    memcpy(&bits, &scales[i], sizeof(bits));
    if (bits == 0 || bits >= 0x8000000000000000ull) return false;
    if ((bits & 0x7ff0000000000000ull) == 0x7ff0000000000000ull) return false;
  }
  const double wsW = frame.size.width * scaleX;   // [E] 0x40e38（两维均乘 scaleX [S] 原样）
  const double wsH = frame.size.height * scaleX;  // [E] 0x40e40
  if (!std::isfinite(wsW) || !std::isfinite(wsH)) return false;  // [E] 0x40e48-0x40e68
  const double tolW = wsW * 0.02, tolH = wsH * 0.02;  // [S] 0.02=0x3f947ae147ae147b
  if (fabs(content.size.width - wsW) > (tolW > 2.0 ? tolW : 2.0)) return false;  // 0x40e8c
  if (fabs(content.size.height - wsH) > (tolH > 2.0 ? tolH : 2.0)) return false;  // 0x40ea8
  const CGRect scaled = CGRectMake(content.origin.x * scaleY, content.origin.y * scaleY,
                                   content.size.width * scaleY,
                                   content.size.height * scaleY);  // [E] 0x40eb8-0x40ec8
  if (CGRectIsNull(scaled) || CGRectIsEmpty(scaled)) return false;  // [E] 0x40ed0/0x40ee0
  {
    const double c[4] = {scaled.origin.x, scaled.origin.y, scaled.size.width,
                         scaled.size.height};
    for (int i = 0; i < 4; i++) {
      if (!std::isfinite(c[i])) return false;  // [E] 0x40eec-0x40f48 四元有限
    }
  }
  const CGRect viewport = CGRectMake(0, 0, (double)outW, (double)outH);  // 0x40f4c
  if (!CGRectContainsRect(CGRectInset(viewport, -1.0, -1.0), scaled)) return false;  // 0x40f68
  const CGRect isect = CGRectIntersection(CGRectIntegral(scaled), viewport);  // 0x40f7c
  if (CGRectIsNull(isect) || CGRectIsEmpty(isect)) return false;  // [E] 0x40fa0/0x40fb4
  const double ratioW = frame.size.width / content.size.width;    // [E] 0x40fb8
  const double ratioH = frame.size.height / content.size.height;  // [E] 0x40fbc
  const double px =
      frame.origin.x + (isect.origin.x / scaleY - content.origin.x) * ratioW;  // 0x40fc0
  const double py =
      frame.origin.y + (isect.origin.y / scaleY - content.origin.y) * ratioH;  // 0x40fd4
  const double pw = ratioW * (isect.size.width / scaleY);   // [E] 0x40fe4
  const double ph = ratioH * (isect.size.height / scaleY);  // [E] 0x40ff0
  const CGRect pointer = CGRectMake(px, py, pw, ph);
  if (CGRectIsNull(pointer) || CGRectIsEmpty(pointer)) return false;  // 0x4000c/0x401024
  if (!std::isfinite(px) || !std::isfinite(py) || !std::isfinite(pw) || !std::isfinite(ph))
    return false;  // [E] 0x4030-0x4088
  out->crop = isect;
  out->pointer = pointer;
  out->scaleX = scaleX;
  out->scaleY = scaleY;
  out->outW = outW;
  out->outH = outH;
  return true;  // [E] 0x410a8
}
// [S][E] CaptureWindowImageViaSC 主体（签名 c++filt：CGImage*(uint32,double,int,
// string,shared_ptr<WorkerAdmissionLease>,CGRect*)——lease 参两调用点（0xecec/
// 0x14e04 探针面）均 null 入参 [I] 省略）。
static CGImageRef DroraCaptureWindowImageViaSC(uint32_t windowId, double timeoutSeconds,
                                               int32_t pid, const std::string &bundle,
                                               CGRect *outRect) {
  // [E] 0x3e5f0 __isPlatformVersionAtLeast(1,14,0,0)——macOS<14 → null
  if (@available(macOS 14.0, *)) {
  } else {
    return nullptr;
  }
  const bool hasBundle = !bundle.empty();
  NSString *bundleNs =
      hasBundle ? [NSString stringWithUTF8String:bundle.c_str()] : nil;  // [E] 0x3e618
  // [E] 0x3e5fc-0x3e648 身份匹配门 flag（块捕获 +0x58）：pid>0 → 1（0x3e608 无条件
  // 置 1）；pid<=0 → bundle 非空置 1（短串 0x3e640/长串 0x3e66c size 检）。flag==0
  // 时仅按 windowID 匹配；flag==1 时要求 processID 相等且 bundleNs 非空——pid<=0
  // 而 bundle 非空的组合 processID 永不相等（官方原样，探针面不产生该组合）。
  const uint8_t identityFlag = (pid > 0 || !bundle.empty()) ? 1 : 0;
  auto wait = std::make_shared<DroraWindowCaptureWaitState>();
  // [I] 旧稿此处预写 *outRect=CGRectNull——官方无此步（outRect 仅成功且 rect 非
  // Null 时单点写入 0x3e8a0），勘正删除。
  dispatch_queue_t qos = dispatch_get_global_queue(0x19 /*USER_INITIATED [E] 0x3e718*/, 0);
  const std::string bundleCopy = bundle;  // 块捕获副本（官方 0x3e7a4 深拷贝）
  dispatch_async(qos, ^{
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
        getShareableContentExcludingDesktopWindows:NO   // [E] 0x3f570 w2=0
                              onScreenWindowsOnly:NO    // [E] 0x3f574 x3=0
                                completionHandler:^(id content, NSError *error) {
      // [E] 0x3f680/0x3f684：error 非 nil 或 content nil → Complete(null,CGRectNull)
      if (error != nil || content == nil) {
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      NSArray *windows = [content performSelector:@selector(windows)];  // [S] windows
      id found = nil;
      for (id w in windows) {  // [E] 0x3f6a4 起 fast 枚举
        if ([(DroraSCStubSCWindow *)w windowID] != windowId) continue;  // 0x3f708-0x3f714
        if (identityFlag == 1) {  // [E] 0x3f718-0x3f720 flag!=1 → 仅 windowID 即中
          id owner = [(DroraSCStubSCWindow *)w owningApplication];  // 0x3f724
          if (owner == nil) continue;  // [E] 0x3f738
          if ([(DroraSCStubSCRunningApplication *)owner processID] != pid) continue;
          if (bundleNs == nil) continue;  // [E] 0x3f750-0x3f754
          NSString *bid = [(DroraSCStubSCRunningApplication *)owner bundleIdentifier];
          if (bid == nil) continue;  // [E] 0x3f76c
          // [E] 0x3f770-0x3f78c caseInsensitiveCompare:==NSOrderedSame——旧稿
          // isEqualToString: 勘正（官方 0x3f788 符号实证）
          if ([bid caseInsensitiveCompare:bundleNs] != NSOrderedSame) continue;
          // [E] 0x3f7a4-0x3f7cc：活 pid bundle 二次核对（NSRunningApplication）
          if (!LivePidMatchesExpectedBundle(pid, bundleCopy)) continue;
        }
        found = w;
        break;
      }
      if (found == nil) {  // [E] 0x3f830（windows 空亦至此）
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      // [E] 0x3f838-0x3f894：锁内 stage 已置（超时/他路先完成）→ 摘 lease 锁外释
      // → 整段终止（不建流——官方 0x3fce0 清理路径，本块无自持强引用需释）
      {
        std::shared_ptr<void> leaseOut;  // 先声明 → 后于锁析构（锁外释放）
        {
          std::lock_guard<std::mutex> g(wait->mutex);
          if ((wait->completed & 1) != 0) {
            leaseOut = std::move(wait->lease);  // [E] 0x3f854 ldp x9,x22 [+0xb0]
            wait->lease = nullptr;              // [E] 0x3f858 stp xzr,xzr
          }
        }
      }
      if ((wait->completed & 1) != 0) return;  // 锁外复查（读原子性由锁内快照保证——
      // stage 一旦置位不再回零，锁外读安全）
      Class filterCls = NSClassFromString(@"SCContentFilter");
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
          [[(DroraSCStubSCStreamConfiguration *)cfgCls alloc] init];  // [E] 0x3f8e0
      [cfg setIgnoreShadowsSingleWindow:YES];        // [E] 0x3f8e8 w2=1
      const CGRect contentRect = [filter contentRect];  // [E] 0x3f8f4
      if (CGRectIsNull(contentRect) || CGRectIsEmpty(contentRect)) {  // 0x3f908/0x3f924
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);  // [E] 先 Complete
        [filter release];  // [E] 0x3fcd0 清理段（后释放——官方序）
        [cfg release];
        return;
      }
      // [E] 0x3f948-0x3f9b4：ceilW/H=源>0?ceil(源):0（csinc gt）；任一为 0 → 跳过
      // 缩放（w/h 由下限 1 承接）；edge=max(ceilW,ceilH)；scale=fminnm(1920.0/edge,1)
      // （0x409e000000000000 立即数）；w/h=fcvtmu 截断(scale*ceil) 后 csinc 下限 1
      const double ceilW =
          contentRect.size.width > 0.0 ? ceil(contentRect.size.width) : 0.0;
      const double ceilH =
          contentRect.size.height > 0.0 ? ceil(contentRect.size.height) : 0.0;
      size_t sw = 1, sh = 1;
      if (ceilW > 0.0 && ceilH > 0.0) {
        const double edge = ceilW > ceilH ? ceilW : ceilH;
        double scale = 1920.0 / edge;
        if (!(scale < 1.0)) scale = 1.0;  // fminnm（NaN→1 含量复刻）
        const uint64_t tw = (uint64_t)(scale * ceilW);  // fcvtmu 截断
        const uint64_t th = (uint64_t)(scale * ceilH);
        sw = tw > 1 ? (size_t)tw : 1;  // csinc 下限 1
        sh = th > 1 ? (size_t)th : 1;
      }
      [cfg setWidth:(int)sw];              // [E] 0x3f9bc
      [cfg setHeight:(int)sh];             // [E] 0x3f9c4
      [cfg setPixelFormat:0x42475241];     // [E] 0x3f9d0 'BGRA'（旧稿 'ARGB' 注释勘正）
      [cfg setQueueDepth:1];               // [E] 0x3f9e0
      // ④ 接线点：官方 0x3f9ec-0x3f9f4 [[ZCodeOneShotStreamOutput alloc] init]（本类
      // 唯一创建路径——批次 sck-frame-stream 起死代码面激活）
      DroraOneShotStreamOutput *output = [[DroraOneShotStreamOutput alloc] init];
      DroraSCStubSCStream *stream = [[(DroraSCStubSCStream *)streamCls alloc]
          initWithFilter:filter configuration:cfg delegate:output];  // [E] 0x3fa14
      // [S][E] 块弱引用对（0x3fa40/0x3fa4c objc_initWeak → 0x3fa9c-0x3faac
      // objc_copyWeak 入帧块 copy helper → 0x40260-0x4026c loadWeakRetained →
      // 块销毁 destroyWeak——断 stream→output→block→stream 环，官方同构）。
      // MRC 禁 __weak 局部（clang 诊断实证）——以 DroraWeakRef（runtime C API）
      // 复刻：块按值捕获 → copy helper 走拷贝构造（objc_copyWeak，与官方
      // ___copy_helper_block_ea8_32w 同一 runtime 调用）。
      const DroraWeakRef weakStream(stream);
      const DroraWeakRef weakOutput(output);
      // [S][E] WaitState 弱引用（官方帧/错/启三块均弱捕获 shared_ptr——0x3fa24/
      // 0x3fa8c/0x3fc1c 弱计数 +1，0x40078/0x4048c/0x405e4 lock() 升强）
      const std::weak_ptr<DroraWindowCaptureWaitState> weakWait(wait);
      output.frameHandler = ^(DroraCMSampleBufferRef sample) {
        // ===== 帧块（0x4003c）四段全量 =====
        // [E] 0x4006c-0x40084：weak_ptr lock 升强失败（WaitState 已亡）→ 直接返回
        std::shared_ptr<DroraWindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        // [E] 0x40090-0x400c4：sample 空 / 附件数组空 / count<1 → 丢弃（不 Complete）
        if (sample == nullptr) return;
        if (!DroraCMBridgeLoad() || !DroraFrameInfoKeysLoad()) return;  // [I] 桥载入门
        const auto &b = g_pipCMBridge;
        const auto &k = g_pipFrameInfoKeys;
        CFArrayRef attachments = b.getAttachmentsArray(sample, false);  // [E] 0x400a0
        if (attachments == nullptr) return;
        if (CFArrayGetCount(attachments) < 1) return;  // [E] 0x400b4 b.lt
        NSDictionary *info =
            (__bridge NSDictionary *)CFArrayGetValueAtIndex(attachments, 0);  // 0x400c4
        // [E] 0x400d4-0x40118：Status 键 isKindOfClass:[NSNumber] 且 integerValue==0
        // （SCStreamFrameInfoStatusComplete）——其余状态帧丢弃（等下一帧）
        NSNumber *statusNum = info[(__bridge id)k.status];
        if (![statusNum isKindOfClass:[NSNumber class]]) return;
        if ([statusNum integerValue] != 0) return;
        // [E] 0x4011c-0x40150：ContentScale/ScaleFactor 正数键（FrameInfoPositiveNumber）
        double contentScale = 0.0, scaleFactor = 0.0;
        if (!DroraFrameInfoPositiveNumber(info, (__bridge NSString *)k.contentScale,
                                          &contentScale))
          return;
        if (!DroraFrameInfoPositiveNumber(info, (__bridge NSString *)k.scaleFactor,
                                          &scaleFactor))
          return;
        // [E] 0x40154-0x4019c：ContentRect/ScreenRect（CGRectNull 初值）
        CGRect contentRectFrame = CGRectNull, screenRectFrame = CGRectNull;
        if (!DroraFrameInfoRect(info, (__bridge NSString *)k.contentRect,
                                &contentRectFrame))
          return;
        if (!DroraFrameInfoRect(info, (__bridge NSString *)k.screenRect, &screenRectFrame))
          return;
        // [E] 0x401a4：BGRA 拷贝 → 失败丢弃
        CGImageRef image = DroraCopyBgraImageFromSampleBuffer(sample);
        if (image == nullptr) return;
        // [E] 0x4021c：投影（含 2% 容差一致性门/内嵌 1px 包含/integral∩bounds 裁剪；
        // scaleX=ContentScale、scaleY=ScaleFactor、content=ContentRect、frame=
        // ScreenRect、outW/outH=图像像素维）
        DroraFrameContentProjection proj;
        if (!DroraComputeFrameContentProjection(
                contentRectFrame, screenRectFrame, CGImageGetWidth(image),
                CGImageGetHeight(image), contentScale, scaleFactor, &proj)) {
          CGImageRelease(image);  // [E] 0x402c4
          return;
        }
        // [E] 0x40230-0x40240：按投影裁剪 → 释放原图 → 空丢弃
        CGImageRef cropped = CGImageCreateWithImageInRect(image, proj.crop);
        CGImageRelease(image);
        if (cropped == nullptr) return;
        // [E] 0x4025c-0x40298：弱引用摘 handlers（先 output 两 setter 后 stream）→
        // stream 非空 stopCaptureWithCompletionHandler:（全局空块 0x407bc ret）
        DroraOneShotStreamOutput *strongOutput =
            (DroraOneShotStreamOutput *)weakOutput.loadRetained();  // [E] 0x4026c
        [strongOutput setFrameHandler:nil];                          // [E] 0x40278
        [strongOutput setErrorHandler:nil];                          // [E] 0x40284
        DroraSCStubSCStream *strongStream =
            (DroraSCStubSCStream *)weakStream.loadRetained();  // [E] 0x40260
        if (strongStream != nil) {
          [strongStream stopCaptureWithCompletionHandler:^(NSError *e) {
            (void)e;  // [E] 0x407bc 空完成块
          }];
        }
        // [E] 0x402b4-0x402bc：Complete(cropped, proj.pointer) → 释放 cropped →
        // 平衡两 loadRetained（0x402cc-0x402d8 objc_release）
        DroraCompleteWindowCapture(w, cropped, proj.pointer);
        CGImageRelease(cropped);
        [(id)strongStream release];
        [(id)strongOutput release];
      };
      // [E] 0x40470 错误块（didStopWithError 委托经 errorHandler 透传）：不读 error
      // 参（官方 x1 未用——一律按失败完成）；lock 升强 → output 摘 handlers →
      // Complete(null,CGRectNull)
      output.errorHandler = ^(NSError *err) {
        (void)err;
        std::shared_ptr<DroraWindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        DroraOneShotStreamOutput *strongOutput =
            (DroraOneShotStreamOutput *)weakOutput.loadRetained();  // [E] 0x404ac
        [strongOutput setFrameHandler:nil];  // [E] 0x404b8
        [strongOutput setErrorHandler:nil];  // [E] 0x404c4
        DroraCompleteWindowCapture(w, nullptr, CGRectNull);  // [E] 0x404e0
        [(id)strongOutput release];  // [E] 0x404e4-0x404e8 平衡
      };
      dispatch_queue_t sampleQueue = dispatch_queue_create(
          "dev.zcode.cua-helper.window-capture-sample", nullptr);  // [S] 0xaacb9/0x3fb20
      NSError *addErr = nil;
      const BOOL added = [stream addStreamOutput:output type:0 sampleHandlerQueue:sampleQueue
                                            error:&addErr];  // [E] 0x3fb44（type 0=screen）
      if (!added) {  // [E] 0x3fb9c → Complete(null) → 0x3fc50 清理段
        DroraCompleteWindowCapture(wait, nullptr, CGRectNull);
        [sampleQueue release];
        [addErr release];
        [output release];
        [stream release];
        [filter release];
        [cfg release];
        return;
      }
      bool streamPublished = false;
      {
        std::lock_guard<std::mutex> g(wait->mutex);
        if ((wait->completed & 1) != 0) {  // [E] 0x3fb70 stage==1：已（超时）完成
          [output setFrameHandler:nil];   // [E] 0x3fb78-0x3fb8c（锁内摘 handlers）
          [output setErrorHandler:nil];
        } else {
          wait->stream = [stream retain];  // [E] 0x3fbcc storeStrong +0xa0
          wait->output = [output retain];  // [E] 0x3fbdc storeStrong +0xa8
          streamPublished = true;
        }
      }
      if (!streamPublished) {  // [E] 0x3fb98 → 0x3fc50 清理段（不启 capture）
        [sampleQueue release];
        [addErr release];
        [output release];
        [stream release];
        [filter release];
        [cfg release];
        return;
      }
      [stream startCaptureWithCompletionHandler:^(NSError *err) {
        // [E] 0x405c4：error==nil（成功）零动作（0x405d4 cbz x1 直返）；失败 →
        // lock 升强 → output 摘 handlers → Complete(null,CGRectNull)（不做
        // stopCapture——官方此块无 stream 弱引用）
        if (err == nil) return;
        std::shared_ptr<DroraWindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        DroraOneShotStreamOutput *strongOutput =
            (DroraOneShotStreamOutput *)weakOutput.loadRetained();  // [E] 0x40604
        [strongOutput setFrameHandler:nil];  // [E] 0x40610
        [strongOutput setErrorHandler:nil];  // [E] 0x4061c
        DroraCompleteWindowCapture(w, nullptr, CGRectNull);  // [E] 0x40638
        [(id)strongOutput release];  // [E] 0x4063c-0x40640 平衡
      }];
      // [E] 0x3fc50 起清理段：本块自持强引用全释（stream/output 生命已移交
      // WaitState 槽，官方 0x3fcc0/0x3fcc8 objc_release 对应）
      [sampleQueue release];
      [addErr release];
      [output release];
      [stream release];
      [filter release];
      [cfg release];
    }];
  });
  // [E] 0x3e7d4-0x3e86c：cv 限时等（deadline=now+timeout×1e9 [S]
  // 0x41cdcd6500000000=1e9；到点或 notify 醒后查 stage 位）
  std::unique_lock<std::mutex> lk(wait->mutex);
  const auto deadline =
      std::chrono::steady_clock::now() +
      std::chrono::nanoseconds((int64_t)(timeoutSeconds * 1e9));
  wait->cv.wait_until(lk, deadline, [&wait] { return (wait->completed & 1) != 0; });
  CGImageRef result = nullptr;
  if ((wait->completed & 1) == 0) {
    // [E] 0x3eaf8 超时路径：主线程自置 stage=1（首写者）→ 锁内 retain stream →
    // 锁内摘两 handlers（output 槽直读不 retain——WaitState 持有）→ 解锁 →
    // 锁外 stream 非空 stopCaptureWithCompletionHandler:（空块 0x3eb48）→ 释
    // stream → result=null（0x3eb54）
    wait->completed = 1;  // [E] 0x3eafc strb 1 @+0x70
    DroraSCStubSCStream *timeoutStream = [(id)wait->stream retain];  // [E] 0x3eb00
    [(DroraOneShotStreamOutput *)wait->output setFrameHandler:nil];  // [E] 0x3eb14
    [(DroraOneShotStreamOutput *)wait->output setErrorHandler:nil];  // [E] 0x3eb20
    lk.unlock();  // [E] 0x3eb2c
    if (timeoutStream != nil) {
      [timeoutStream stopCaptureWithCompletionHandler:^(NSError *e) {
        (void)e;  // [E] 0xb618 全局空块（invoke=0x407bc ret）
      }];
    }
    [timeoutStream release];  // [E] 0x3eb50
    result = nullptr;
  } else {
    // [E] 0x3e878-0x3e8a4：成功路径——image/rect 读出；outRect 仅在 image 非空且
    // rect 非 Null 时单点写入（0x3e880-0x3e8a0）；image 槽置空移交所有权（不释放）
    result = wait->image;
    if (result != nullptr && outRect != nullptr && !CGRectIsNull(wait->rect)) {
      *outRect = wait->rect;  // [E] 0x3e8a0 stp q0,q1
    }
    wait->image = nullptr;  // [E] 0x3e8a4
    lk.unlock();
  }
  return result;  // [E] 0x3ead0（x20）
}
}  // namespace（匿名——合并上方无名命名空间）'''


def main() -> int:
    with open(TARGET, "r", encoding="utf-8", newline="") as f:
        src = f.read()
    failures = []
    # E1/E2 逐锚字面替换（沿用批次 3-6 edit 列表模式）
    for name, old, new in EDITS:
        if old not in src:
            failures.append(name)
            continue
        if src.count(old) != 1:
            failures.append(f"{name}(非唯一:{src.count(old)})")
            continue
        src = src.replace(old, new)
    # E3 整域段锚定替换（旧段 300+ 行，以首尾标记定位避免整段字面锚）
    if not failures:
        start_mark = "// ===== [批次 pip-methods-final] CaptureWindowImageViaSC（官方 0x3e5a4；④ 接线）====="
        end_mark = "}  // namespace（匿名——合并上方无名命名空间）"
        src, err = span_replace(src, "E3-viaSC-整域段", start_mark, end_mark, NEW_E3 + "\n")
        if err:
            failures.append(err)
    # E3b 跨段去重：pip-test-hooks 面的原 DroraFrameContentProjection/
    # DroraComputeFrameContentProjection 定义（同一官方函数 0x40cf0）改为引用注释
    # ——canonical 定义已随 E3 前移至 CaptureWindowImageViaSC 域（编译序在前，
    # 后段使用处无需改动：字段/参名保持原面）。
    if not failures:
        dup_start = "struct DroraFrameContentProjection {  // [S] FrameContentProjection（0x40cf0 出参）"
        dup_end = """  out->crop = isect;        // [E] 0x4090-0x4098
  out->pointer = pointer;   // [E] 0x409c-0x40a0
  out->scaleX = scaleX;
  out->scaleY = scaleY;     // [E] 0x40a4
  out->outW = outW;
  out->outH = outH;         // [E] 0x40ac
  return true;
}"""
        dup_new = """// [批次 sck-frame-stream 跨段去重] DroraFrameContentProjection/
// DroraComputeFrameContentProjection 定义已前移至 CaptureWindowImageViaSC 域
// （同一官方函数 0x40cf0 单一实现——本面 projectFrameContentForTest 与帧块共用；
// 字段/参名保持原面 crop/pointer/scaleX/scaleY/outW/outH。本批勘正：原 isfinite
// scale 门 → 官方位级正有限门（0x40dd4-0x40e34：负 scale 官方拒而 isfinite 放行
// 为旧稿缺口），其余逐行保留）。"""
        src, err = span_replace(src, "E3b-projection-去重", dup_start, dup_end, dup_new)
        if err:
            failures.append(err)
    if failures:
        print("PATCH FAILED 锚未命中/非唯一：")
        for n in failures:
            print("  -", n)
        return 1
    with open(TARGET, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {TARGET}: E1a/E1b/E2 字面锚 + E3 整域段锚 + E3b 去重锚 全中")
    return 0


if __name__ == "__main__":
    sys.exit(main())
