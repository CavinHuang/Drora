
// ============================================================================
// [dengdai-batch16] 捕获等待域 ARC TU（src/ax_native_mac_waitstate_arc.mm）——
// 由 generate-mac-rebuilt.py 生成（改实现改生成器，勿手编）。
// 本 TU 以 -fobjc-arc 编译（binding.gyp static_library 目标
// ax_native_mac_waitstate_arc + 主目标依赖），承载官方捕获等待族四块宿主：
//   ① setFrameHandler 帧块（官方 invoke 0x4003c；
//      copy/destroy helper ea8_32w40w48c63@0x403e4/0x4043c——w@32 stream、
//      w@40 output、weak_ptr c63@48）
//   ② errorHandler 块（0x40470）+ startCaptureWithCompletionHandler 块（0x405c4）
//      （共用 helper ea8_32w40c63@0x4054c/0x40598——w@32 output、c63@40）
//   ③ getShareableContent completionHandler 块 + 外层 dispatch_async 块
//      （共用 helper ea8_32s40c66…56c66@0x406a8/0x4074c——s@32 bundleNs、
//      shared_ptr c66@40、string c66@56）
//   ④ VerifiedWindowWaitState 解析块（ea8_32s40c51@0x92228/0x92270——
//      s@32 bundleNs、shared_ptr c51@40）
// ARC=官方编译口径（helper 名 ea8 a 旗+s/w 捕获码；批次15 判 36 枚 MRC 旗门
// 不可达——本 TU 以独立编译单元破门，主 .mm 保持 MRC 与 631-error 面不动）。
// 块布局律（[T] ARC 探针 /tmp/batch16-dengdai/probe/{p1,p3,p4}.mm 实测）：
// ObjC 捕获（w/s）先于 C++ 捕获（c）、组内按声明序；四块声明序已按官方布局排定。
// 主 .mm 侧同名实体退役（FrameInfo*/CopyBgra/WaitState/两宿主函数），调用经
// _dengdai_waitstate_bridge（extern "C" 数据符号 slot0/slot1，非 t/T 不入
// canon 口径）回调本 TU。官方 PipSCKResolveSCWindow 为内联消隐（nm 双侧实证），
// 本 TU 因桥取址必发射（+1 ours-extra 登记 dengdai-batch16.md §四）。
// ============================================================================

#include <cstdint>
#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <cstdarg>
#include <ctime>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <string>
#import <Foundation/Foundation.h>
#import <AppKit/NSRunningApplication.h>
#include <CoreGraphics/CoreGraphics.h>
#include <CoreMedia/CMSampleBuffer.h>
#include <CoreVideo/CVPixelBuffer.h>
#import <dispatch/dispatch.h>

// ===== SCK 直链 @interface 声明面（主 .mm 同源复制；无 @implementation，
// 类实体来自直链 ScreenCaptureKit——批次 sck-framework-directlink）=====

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
                                  completionHandler:(void (^)(SCShareableContent *content,
                                                              NSError *error))h;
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


@protocol SCStreamOutput <NSObject>
@optional
- (void)stream:(SCStream *)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                  ofType:(NSInteger)type;
@end

@protocol SCStreamDelegate <NSObject>
@optional
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error;
- (void)outputVideoEffectDidStartForStream:(SCStream *)stream;
- (void)outputVideoEffectDidStopForStream:(SCStream *)stream;
- (void)streamDidBecomeActive:(SCStream *)stream;
- (void)streamDidBecomeInactive:(SCStream *)stream;
@end


// ===== 主 .mm 同名委托类声明面（@implementation 在主 .mm MRC 侧；类符号
// 链接期归一）=====

@interface DroraOneShotStreamOutput : NSObject <SCStreamOutput, SCStreamDelegate> {
  void (^_frameHandler)(CMSampleBufferRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);               // [S] _errorHandler@+16（@? block）
}
@property (atomic, copy) void (^frameHandler)(CMSampleBufferRef);
@property (atomic, copy) void (^errorHandler)(NSError *);
@end


extern "C" {
extern NSString *const SCStreamFrameInfoStatus;
extern NSString *const SCStreamFrameInfoContentScale;
extern NSString *const SCStreamFrameInfoScaleFactor;
extern NSString *const SCStreamFrameInfoContentRect;
extern NSString *const SCStreamFrameInfoScreenRect;
}


// [S] LivePidMatchesExpectedBundle(int, const std::string&) 0x31528：pid<1 或
// bundle 串空 → false；NSRunningApplication(pid) null/isTerminated/bundleIdentifier
// null → false；NSString(UTF8 bytes) caseInsensitiveCompare(bundleIdentifier)==
// NSOrderedSame → true。autoreleasePool 包裹（0x31558 push / 0x3161c pop）。
namespace {  // [b21-f1-ns-migrate] waitstate ARC TU 同体副本包裹（主 TU 原位回迁后
// 符号面 join 官方 0x31528 形；行为零改变）
static bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {
  if (pid < 1 || expectedBundle.empty()) return false;
  if (pid < 1 || expectedBundle.empty()) return false;
  @autoreleasepool {
    NSRunningApplication *app =
        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    if (app == nil || app.isTerminated) return false;
    NSString *liveBundle = app.bundleIdentifier;
    if (liveBundle == nil) return false;
    NSString *expected = [[NSString alloc] initWithBytes:expectedBundle.data()
                                                  length:expectedBundle.size()
                                                encoding:NSUTF8StringEncoding];
    if (expected == nil) return false;
    const NSComparisonResult r = [liveBundle caseInsensitiveCompare:expected];
    return r == NSOrderedSame;
  }
}
}  // namespace [b21-f1-ns-migrate]（waitstate LivePidMatchesExpectedBundle 副本）

namespace {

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

}  // namespace

// [dengdai-batch16] WorkerAdmissionLease 匿名 ns 副本（主 .mm 同名实体内链接
// 各自持有；mangled 名 TU 无关——canon Set 语义去重）。签名完整性需要完整类型
//（shared_ptr<WAL> 值参/成员析构）。
namespace {
struct WorkerAdmissionLease {
  void *gate = nullptr;  // [I] 官方 +0x0=&0xbbe68（存址位面，消费未溯）
  bool flag = false;     // [I] 官方 +0x8 构造置 0
};
}  // namespace

namespace {

struct WindowCaptureWaitState {
  std::mutex mutex;
  std::condition_variable cv;
  uint8_t completed = 0;      // [E] +0x70 首写者胜标记
  CGImageRef image = nullptr;  // [E] +0x78
  CGRect rect = CGRectNull;   // [E] +0x80..0x9f
  id stream = nil;            // [E] +0xa0（ARC __strong 成员——storeStrong 持有面）
  id output = nil;            // [E] +0xa8
  std::shared_ptr<WorkerAdmissionLease> lease;  // [E] +0xb0（恒空 [I]，见上；gongren-batch14 类型具化）
  ~WindowCaptureWaitState() {
    // [E] 0x407f0 __on_zero_shared 析构序：CGImageRelease(image@+0x78) → lease
    // 释(+0xb0，成员自动) → objc_release(output@+0xa8) → objc_release(stream@+0xa0)
    // → cv → mutex（cv/mutex 由成员析构逆序承载——cv 先于 mutex，与官方一致）
    if (image != nullptr) CGImageRelease(image);
    // [dengdai-batch16] ARC：output/stream 强成员由隐式析构释放
    //（=官方 0x4083c/0x40844 objc_release 面；CGImageRelease 为 CF 手工面保持）
  }
};


// [S][E] CompleteWindowCapture（0x3fefc-0x40010）：非空 image 先 CGImageRetain
// （0x3ff2c-0x3ff38）；锁内 stage 位==0 才写 image/rect/置位（0x3ff5c-0x3ff7c
// 直写 1）；+0xb0 lease 对摘取（0x3ff84 ldp x9,x22 → stp xzr,xzr）为首写者与
// 败者共同汇入点（0x3ff5c tbnz 跳 0x3ff84）——败者同样摘取。锁外序：败者释
// 自持 image（0x3ff98-0x3ffa0）→ cv.notify_one（0x3ffb0，cv@+0x40）→ 释 lease
// （0x3ffb4 起共享计数递减链，减 0 → 0x3ffe4 析构+__release_weak）。
// 【批次 8 复核勘正（recheck7）】两处序差：旧实现摘取困在首写者分支（败者不摘，
// lease 非空时滞留槽位直至 WaitState 析构）+ lease 释于 notify 前（官方 0x3ffb4
// 后于 0x3ffb0——唤醒先于租约析构的 admission 语义序）。空槽（[I] 恒 null）下
// 无行为差，结构对齐。stream/output 槽不动——旧稿在 Complete 内释放两槽为
// 勘误（官方 0x3ff84 摘的是 lease 对）。
static void CompleteWindowCapture(
    const std::shared_ptr<WindowCaptureWaitState> &wait, CGImageRef image, CGRect rect) {
  CGImageRef held = image != nullptr ? CGImageRetain(image) : nullptr;
  std::shared_ptr<WorkerAdmissionLease> leaseOut;  // 声明先于锁 → 锁外析构（官方 0x3ff8c 释于解锁后）
  {
    std::lock_guard<std::mutex> g(wait->mutex);
    if ((wait->completed & 1) == 0) {
      wait->completed = 1;
      wait->image = held;
      held = nullptr;
      wait->rect = rect;
    }
    // [E] 0x3ff5c tbnz 0x3ff84：首写者/败者共同摘取（批次 8 勘正——旧实现困在
    // 首写者分支内）
    leaseOut = std::move(wait->lease);  // [E] 0x3ff84 摘 lease 对（恒空 [I]）
    wait->lease = nullptr;              // [E] 0x3ff88 槽位清零
  }
  if (held != nullptr) CGImageRelease(held);  // [E] 0x3ff98-0x3ffa0 败者释自持 image
  wait->cv.notify_one();  // [E] 0x3ffb0
  // [E] 0x3ffb4-0x40010：lease 释于 notify 之后（批次 8 勘正——旧实现 notify 前释）
  leaseOut = nullptr;
}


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
static bool FrameInfoPositiveNumber(NSDictionary<NSString *, id> *dict, NSString *key, double *out) {  // xuming-batch13：官方泛型标注形态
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


// isKindOfClass:[NSDictionary]（0x40a20-0x40a38）→ CGRectMakeWithDictionary
// Representation（CGRectNull 初值 0x40a3c，调 0x40a54）→ CGRectIsNull/CGRectIsEmpty
// 拒（0x40a64/0x40a74）→ 四分量有限性（|bits|<=0x7fefffffffffffff——拒 ±inf/NaN，
// 0x40a7c-0x40ac0 逐分量）→ 写出 true（0x40afc-0x40b04）。
static bool FrameInfoRect(NSDictionary<NSString *, id> *dict, NSString *key, CGRect *out) {  // C1SYM12：官方 FrameInfoRect(NSDictionary<NSString*, objc_object*>*, ...) 泛型标注形态
  if (dict == nil || out == nullptr) return false;  // [E] 0x40a00/0x40a04
  NSDictionary<NSString *, id> *value = dict[key];  // C1SYM12：局部同泛型标注  // [E] 0x40a10 objectForKeyedSubscript:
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
static CGImageRef CopyBgraImageFromSampleBuffer(CMSampleBufferRef sample) {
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
  CVPixelBufferUnlockBaseAddress(pb, 0x1);  // [E] 0x40c5c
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
struct FrameContentProjection {
  CGRect crop, pointer;
  double scaleX, scaleY;  // [E] 出参 +0x40
  uint64_t outW, outH;    // [E] 出参 +0x50/+0x58
};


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
__attribute__((noinline)) static bool ComputeFrameContentProjection(CGRect content, CGRect frame,
                                               unsigned long outW, unsigned long outH,
                                               double scaleX, double scaleY,
                                               FrameContentProjection *out) {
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
// string,shared_ptr<WorkerAdmissionLease>,CGRect*)——gongren-batch14 补 lease 参
// （官方符号形态收敛；两既有调用点（0xecec/0x14e04 探针面）null 传递 [I] 不变）。
static CGImageRef CaptureWindowImageViaSC(
    uint32_t windowId, double timeoutSeconds, int32_t pid, std::string bundle,
    std::shared_ptr<WorkerAdmissionLease> lease, CGRect *outRect) {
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
  auto wait = std::make_shared<WindowCaptureWaitState>();
  wait->lease = std::move(lease);  // [S][gongren-batch14] 官方 0x3e714 从参数移入 +0xb0 槽
  // [I] 旧稿此处预写 *outRect=CGRectNull——官方无此步（outRect 仅成功且 rect 非
  // Null 时单点写入 0x3e8a0），勘正删除。
  dispatch_queue_t qos = dispatch_get_global_queue(0x19 /*USER_INITIATED [E] 0x3e718*/, 0);
  // [S][gongren-batch14] 官方 getShareableContent 外块的 string 捕获 typeinfo 为
  // ZTSN（非 const，___copy_helper_block_ea8_32s40c66…56c66_ZTSNSt3__112basic_string…
  // @0x406a8）——旧稿 const 局部产生 ZTSK c67 形态差，本批剥 const（块按值副本
  // 语义不变）。
  std::string bundleCopy = bundle;  // 块捕获副本（官方 0x3e7a4 深拷贝）
  dispatch_async(qos, ^{
    // [批次 sck-framework-directlink] 官方直链 SCK 类（0x3f4d4 类 ref 直发，类必在）
    // ——本仓同直链，dlopen 桥与类缺失回退退役
    [SCShareableContent
        getShareableContentExcludingDesktopWindows:NO   // [E] 0x3f570 w2=0
                              onScreenWindowsOnly:NO    // [E] 0x3f574 x3=0
                                completionHandler:^(SCShareableContent *content,
                                                     NSError *error) {
      // [E] 0x3f680/0x3f684：error 非 nil 或 content nil → Complete(null,CGRectNull)
      if (error != nil || content == nil) {
        CompleteWindowCapture(wait, nullptr, CGRectNull);
        return;
      }
      NSArray *windows = [content performSelector:@selector(windows)];  // [S] windows
      id found = nil;
      for (id w in windows) {  // [E] 0x3f6a4 起 fast 枚举
        if ([(SCWindow *)w windowID] != windowId) continue;  // 0x3f708-0x3f714
        if (identityFlag == 1) {  // [E] 0x3f718-0x3f720 flag!=1 → 仅 windowID 即中
          id owner = [(SCWindow *)w owningApplication];  // 0x3f724
          if (owner == nil) continue;  // [E] 0x3f738
          if ([(SCRunningApplication *)owner processID] != pid) continue;
          if (bundleNs == nil) continue;  // [E] 0x3f750-0x3f754
          NSString *bid = [(SCRunningApplication *)owner bundleIdentifier];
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
        CompleteWindowCapture(wait, nullptr, CGRectNull);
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
      // [批次 sck-framework-directlink] 官方 0x3f8c4 起对类 ref 直发消息（直链必在
      // 无空检）——本仓同直链，桥接三查退役
      SCContentFilter *filter = [[SCContentFilter alloc]
          initWithDesktopIndependentWindow:found];  // [E] 0x3f8d0
      SCStreamConfiguration *cfg =
          [[SCStreamConfiguration alloc] init];  // [E] 0x3f8e0
      [cfg setIgnoreShadowsSingleWindow:YES];        // [E] 0x3f8e8 w2=1
      const CGRect contentRect = [filter contentRect];  // [E] 0x3f8f4
      if (CGRectIsNull(contentRect) || CGRectIsEmpty(contentRect)) {  // 0x3f908/0x3f924
        CompleteWindowCapture(wait, nullptr, CGRectNull);  // [E] 先 Complete
        // [dengdai-batch16] ARC：filter/cfg 局部自动释放（0x3fcd0 清理段对位）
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
      SCStream *stream = [[SCStream alloc]
          initWithFilter:filter configuration:cfg delegate:output];  // [E] 0x3fa14
      // [S][E] 块弱引用对（0x3fa40/0x3fa4c objc_initWeak → 0x3fa9c-0x3faac
      // objc_copyWeak 入帧块 copy helper → 0x40260-0x4026c loadWeakRetained →
      // 块销毁 destroyWeak——断 stream→output→block→stream 环，官方同构）。
      // [dengdai-batch16] 官方裸 __weak 指针捕获（ARC TU 内合法）：声明序
      // [weakStream, weakOutput, weakWait] → 块布局 [w@32, w@40, c63@48]
      //=官方 ea8_32w40w48c63（帧块）/ea8_32w40c63（错/启块）helper 名。
      __weak SCStream *weakStream = stream;
      __weak DroraOneShotStreamOutput *weakOutput = output;
      // [S][E] WaitState 弱引用（官方帧/错/启三块均弱捕获 shared_ptr——0x3fa24/
      // 0x3fa8c/0x3fc1c 弱计数 +1，0x40078/0x4048c/0x405e4 lock() 升强）。
      // [gongren-batch14] 官方 weak_ptr 捕获 typeinfo=ZTSN c63（非 const，
      // ea8_32w40c63@0x4054c）——旧稿 const 局部为 ZTSK c64，剥 const 对齐
      //（lock() 为 const 成员，行为面不变；c63 型捕获与上两 __weak 捕获合成
      // 官方复合 helper 名——ARC TU 直达）。
      std::weak_ptr<WindowCaptureWaitState> weakWait(wait);
      output.frameHandler = ^(CMSampleBufferRef sample) {
        // ===== 帧块（0x4003c）四段全量 =====
        // [E] 0x4006c-0x40084：weak_ptr lock 升强失败（WaitState 已亡）→ 直接返回
        std::shared_ptr<WindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        // [E] 0x40090-0x400c4：sample 空 / 附件数组空 / count<1 → 丢弃（不 Complete）
        if (sample == nullptr) return;
        CFArrayRef attachments =
            CMSampleBufferGetSampleAttachmentsArray(sample, false);  // [E] 0x400a0
        if (attachments == nullptr) return;
        if (CFArrayGetCount(attachments) < 1) return;  // [E] 0x400b4 b.lt
        NSDictionary *info =
            (__bridge NSDictionary *)CFArrayGetValueAtIndex(attachments, 0);  // 0x400c4
        // [E] 0x400d4-0x40118：Status 键 isKindOfClass:[NSNumber] 且 integerValue==0
        // （SCStreamFrameInfoStatusComplete）——其余状态帧丢弃（等下一帧）
        NSNumber *statusNum = info[SCStreamFrameInfoStatus];
        if (![statusNum isKindOfClass:[NSNumber class]]) return;
        if ([statusNum integerValue] != 0) return;
        // [E] 0x4011c-0x40150：ContentScale/ScaleFactor 正数键（FrameInfoPositiveNumber）
        double contentScale = 0.0, scaleFactor = 0.0;
        if (!FrameInfoPositiveNumber(info, SCStreamFrameInfoContentScale,
                                          &contentScale))
          return;
        if (!FrameInfoPositiveNumber(info, SCStreamFrameInfoScaleFactor,
                                          &scaleFactor))
          return;
        // [E] 0x40154-0x4019c：ContentRect/ScreenRect（CGRectNull 初值）
        CGRect contentRectFrame = CGRectNull, screenRectFrame = CGRectNull;
        if (!FrameInfoRect(info, SCStreamFrameInfoContentRect,
                                &contentRectFrame))
          return;
        if (!FrameInfoRect(info, SCStreamFrameInfoScreenRect, &screenRectFrame))
          return;
        // [E] 0x401a4：BGRA 拷贝 → 失败丢弃
        CGImageRef image = CopyBgraImageFromSampleBuffer(sample);
        if (image == nullptr) return;
        // [E] 0x4021c：投影（含 2% 容差一致性门/内嵌 1px 包含/integral∩bounds 裁剪；
        // scaleX=ContentScale、scaleY=ScaleFactor、content=ContentRect、frame=
        // ScreenRect、outW/outH=图像像素维）
        FrameContentProjection proj;
        if (!ComputeFrameContentProjection(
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
            weakOutput;  // [E] 0x4026c loadWeakRetained（ARC 弱载+1）
        [strongOutput setFrameHandler:nil];                          // [E] 0x40278
        [strongOutput setErrorHandler:nil];                          // [E] 0x40284
        SCStream *strongStream =
            weakStream;  // [E] 0x40260 loadWeakRetained（ARC 弱载+1）
        if (strongStream != nil) {
          [strongStream stopCaptureWithCompletionHandler:^(NSError *e) {
            (void)e;  // [E] 0x407bc 空完成块
          }];
        }
        // [E] 0x402b4-0x402bc：Complete(cropped, proj.pointer) → 释放 cropped →
        // 两弱载升强的 +1 由 ARC 块尾释放平衡（0x402cc-0x402d8 objc_release）
        CompleteWindowCapture(w, cropped, proj.pointer);
        CGImageRelease(cropped);
        // [dengdai-batch16] ARC：strongStream/strongOutput 块尾自动释放
        //（声明序 output 先/stream 后=逆序释放 stream→output，官方平衡序对位）
      };
      // [E] 0x40470 错误块（didStopWithError 委托经 errorHandler 透传）：不读 error
      // 参（官方 x1 未用——一律按失败完成）；lock 升强 → output 摘 handlers →
      // Complete(null,CGRectNull)
      output.errorHandler = ^(NSError *err) {
        (void)err;
        std::shared_ptr<WindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        DroraOneShotStreamOutput *strongOutput =
            weakOutput;  // [E] 0x404ac loadWeakRetained（ARC 弱载+1）
        [strongOutput setFrameHandler:nil];  // [E] 0x404b8
        [strongOutput setErrorHandler:nil];  // [E] 0x404c4
        CompleteWindowCapture(w, nullptr, CGRectNull);  // [E] 0x404e0
        // [dengdai-batch16] ARC：strongOutput 块尾自动释放（0x404e4-0x404e8 平衡）
      };
      dispatch_queue_t sampleQueue = dispatch_queue_create(
          "dev.zcode.cua-helper.window-capture-sample", nullptr);  // [S] 0xaacb9/0x3fb20
      NSError *addErr = nil;
      const BOOL added = [stream addStreamOutput:output type:0 sampleHandlerQueue:sampleQueue
                                            error:&addErr];  // [E] 0x3fb44（type 0=screen）
      if (!added) {  // [E] 0x3fb9c → Complete(null) → 0x3fc50 清理段
        CompleteWindowCapture(wait, nullptr, CGRectNull);
        // [dengdai-batch16] ARC：sampleQueue/addErr/output/stream/filter/cfg
        // 局部自动释放（官方 0x3fc50 起清理段对位）
        return;
      }
      bool streamPublished = false;
      {
        std::lock_guard<std::mutex> g(wait->mutex);
        if ((wait->completed & 1) != 0) {  // [E] 0x3fb70 stage==1：已（超时）完成
          [output setFrameHandler:nil];   // [E] 0x3fb78-0x3fb8c（锁内摘 handlers）
          [output setErrorHandler:nil];
        } else {
          wait->stream = stream;  // [E] 0x3fbcc storeStrong +0xa0（ARC 直存）
          wait->output = output;  // [E] 0x3fbdc storeStrong +0xa8（ARC 直存）
          streamPublished = true;
        }
      }
      if (!streamPublished) {  // [E] 0x3fb98 → 0x3fc50 清理段（不启 capture）
        // [dengdai-batch16] ARC：sampleQueue/addErr/output/stream/filter/cfg
        // 局部自动释放（官方 0x3fc50 起清理段对位）
        return;
      }
      [stream startCaptureWithCompletionHandler:^(NSError *err) {
        // [E] 0x405c4：error==nil（成功）零动作（0x405d4 cbz x1 直返）；失败 →
        // lock 升强 → output 摘 handlers → Complete(null,CGRectNull)（不做
        // stopCapture——官方此块无 stream 弱引用）
        if (err == nil) return;
        std::shared_ptr<WindowCaptureWaitState> w = weakWait.lock();
        if (w == nullptr) return;
        DroraOneShotStreamOutput *strongOutput =
            weakOutput;  // [E] 0x40604 loadWeakRetained（ARC 弱载+1）
        [strongOutput setFrameHandler:nil];  // [E] 0x40610
        [strongOutput setErrorHandler:nil];  // [E] 0x4061c
        CompleteWindowCapture(w, nullptr, CGRectNull);  // [E] 0x40638
        // [dengdai-batch16] ARC：strongOutput 块尾自动释放（0x4063c-0x40640 平衡）
      }];
      // [E] 0x3fc50 起清理段：本块自持强引用全释（stream/output 生命已移交
      // WaitState 槽，官方 0x3fcc0/0x3fcc8 objc_release 对应）
      // [dengdai-batch16] ARC：六局部尾部自动释放（官方 0x3fc50 段对位）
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
    SCStream *timeoutStream = wait->stream;  // [E] 0x3eb00（ARC 强载 retain 面）
    [(DroraOneShotStreamOutput *)wait->output setFrameHandler:nil];  // [E] 0x3eb14
    [(DroraOneShotStreamOutput *)wait->output setErrorHandler:nil];  // [E] 0x3eb20
    lk.unlock();  // [E] 0x3eb2c
    if (timeoutStream != nil) {
      [timeoutStream stopCaptureWithCompletionHandler:^(NSError *e) {
        (void)e;  // [E] 0xb618 全局空块（invoke=0x407bc ret）
      }];
    }
    // [dengdai-batch16] ARC：timeoutStream 作用域尾自动释放（0x3eb50 对位）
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

}  // namespace



// 选择子 getShareableContentExcludingDesktopWindows:onScreenWindowsOnly:
// completionHandler: / windowID / owningApplicationPID /
// owningApplicationBundleIdentifier [S] 逐字）。SCK 探针环境不可观测——[I] 标注。
// [S][gongren-batch14] VerifiedWindowWaitState（官方全局 ns 类型——ZTS
// NSt3__110shared_ptrI23VerifiedWindowWaitStateEE c51；布局 __on_zero_shared@
// 0x92364：mutex@emplace+0x18（值 +0x00）/cv@+0x58（值 +0x40）/objc_release 单点
// @+0x90（值 +0x78 一个 strong id））。
struct VerifiedWindowWaitState {
  std::mutex mutex;
  std::condition_variable cv;
  uint8_t done = 0;   // [I] +0x70（值域）
  id scWindow = nil;  // [S] +0x78（on_zero_shared objc_release 单点——解析结果持有）
};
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



// [dengdai-batch16] 桥实体：slot0=CaptureWindowImageViaSC / slot1=PipSCKResolveSCWindow
//（匿名 ns/static 实体内链接不可跨 TU 声明——取址入 extern "C" 数据槽，主 .mm
// 经宏转型调用；数据符号不入 canon t/T 口径）。
extern "C" void *_dengdai_waitstate_bridge[2] = {
    (void *)&CaptureWindowImageViaSC,
    (void *)&PipSCKResolveSCWindow,
};

// ============================================================================
// [batch19 gu-cabi] λ-nohost 宿主收口 2 枚（exemption-ledger lambda-nohost 桶，
// 官方 468B+112B=580B）——发射于本独立 ARC TU（λ 闭型 TU 级计数器与主 .mm
// 隔离：主 TU 加发会使 OpenApp block-literal $_17/$_18 族连带位移 +2 回退
// batch18-F1 收口面——本会话双位实测（域内位/TU 尾位均 +2））。发射机制
//（bibao17 noinline-λ 先例，/tmp/batch19-gucabi lamtest3 实测定型）：宿主
// __attribute__((used)) 保外联 + λ operator() noinline 防内联消隐 + 地址入
// used 槽（+λ 转换=ODR-use）。副作用如实登记：宿主 2 枚连带外联
//（RunAccessibilityProbe 宿主=官方 0x27a28 在位→official-only 连带 −1；
// WindowEventMask 宿主官方无独立符号→ours-extra +1）+ __invoke 转发对 2 枚
//（ours-extra +2）+ 数据槽 s 2 枚（不入 canon t/T 口径）。node 宿主零调用
//（死路面）；face1 拆分时按官方 TU 归属移位（WindowEventMask→pip_window 域/
// RunAccessibilityProbe→早 TU 域）并重算编号。
// ============================================================================
#include <dlfcn.h>
namespace {
__attribute__((used))
static void WindowEventMask() {
  // 官方 __ZZN12_GLOBAL__N_115WindowEventMaskEvENK3$_0clEv（0x92b90/112B）：
  // dlopen/dlsym 双指针体=官方死码实锤（零调用，lambda-batch13 §1.4）；
  // 活路径=SlState ctor（主 .mm 10282 同面装载）。
  auto load = []() __attribute__((noinline)) {
    if (void *h = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",
                         RTLD_LAZY)) {
      (void)dlsym(h, "SLSMainConnectionID");
      (void)dlsym(h, "SLSGetWindowEventMask");
    }
  };
  __attribute__((used)) static void (*const kWindowEventMaskKeep)() = +load;
  (void)kWindowEventMaskKeep;
}
// [b22d1-A] RunAccessibilityProbe 宿主已回迁 ax TU 官方位（见 Drag 前落位；
// gu-cabi「face1 拆分时按官方 TU 归属移位」落地——本 TU 隔离使命完成）。
}  // namespace —— [batch19 gu-cabi] λ-nohost 收口止
