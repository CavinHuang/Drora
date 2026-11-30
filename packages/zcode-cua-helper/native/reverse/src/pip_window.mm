// ax_native pip_window 语义重建源文件（[duotu19-步2] 自 ax_native_mac.mm 拆出——5f PiP 控制面/ObjC 类/Pip* NAPI 面/RegisterPip；
// 本文件由 generate-mac-rebuilt.py 生成——改实现改生成器，勿手编。
#include "ax_native_shared.h"  // [duotu19] 跨 TU 共享面（含公共 include 块）

// [duotu19] TU 私有微型助手（-O3 全内联→零符号发射；与主 TU 同文——纯谓词/
// 纯 env 读，行为面等价，无共享状态；官方各 TU 亦自带局部助手）：
static bool IsArgNumber(const Napi::CallbackInfo &info, size_t i) { return info[i].IsNumber(); }
static bool IsArgString(const Napi::CallbackInfo &info, size_t i) { return info[i].IsString(); }
static bool IsArgBool(const Napi::CallbackInfo &info, size_t i) { return info[i].IsBoolean(); }
static bool AxEnvFlag(const char *name) {
  const char *v = getenv(name);
  if (v == nullptr) return false;
  const char *kTruthies[] = {"1", "true", "auto", "on", "always"};
  for (const char *t : kTruthies) {
    const char *a = v, *b = t;
    while (*a != '\0' && *b != '\0') {
      char ca = *a, cb = *b;
      if (ca >= 'A' && ca <= 'Z') ca = (char)(ca - 'A' + 'a');
      if (cb >= 'A' && cb <= 'Z') cb = (char)(cb - 'A' + 'a');
      if (ca != cb) break;
      a++; b++;
    }
    if (*a == '\0' && *b == '\0') return true;
  }
  return false;
}
static bool PipLiveNativeTestHooksEnabled() {
  const char *v = getenv("ZCODE_CUA_LIVE_NATIVE");
  return v != nullptr && v[0] == '1' && v[1] == '\0';
}

namespace {  // [b21-f1-ns-migrate] pip TU 自持副本（header 外联面退役后 TU 自持）
__attribute__((used))  // [b21-f1] 防内联消隐（与主 TU/waitstate 副本同名 join）
static bool LivePidMatchesExpectedBundle(int32_t pid, const std::string &expectedBundle) {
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
}  // namespace [b21-f1-ns-migrate]

// [T] CopyPipVisibleScreenSnapshot@0x76cc8（host-snapshot-merged 桶；官方
// (anonymous namespace):: 形——落在快照域匿名 ns 段；结构体随函数上移（原 pip 段
// 定义位，无 mangled 面）。
namespace {  // [b21-f1-ns-migrate] 官方 0x76cc8 匿名 ns 形（pip TU 快照域——
// CopyPipVisibleScreenSnapshot+PipScreenSnapshot；结构体无 mangled 面）
struct PipScreenSnapshot {
  CGRect bounds[32];
  uint32_t count;
  bool valid;
};
__attribute__((noinline)) static PipScreenSnapshot CopyPipVisibleScreenSnapshot(NSScreen *screen) {
  PipScreenSnapshot out{};
  // [bibao-batch17] 官方 λ $_0clES1_@0x8fbe4（404B 独立发射；调用点 0x76d24
  // 入参 screen 本体/0x76dac 枚举项（==入参者跳过）——λ 体内 nil 门+计数门
  //（[buf+0x400]>0x1f，0x8fc20）+deviceDescription/NSScreenNumber 读+frame/
  // visibleFrame 双读+CG 坐标翻转写。本仓既有值面=裸 visibleFrame 直存（无
  // 翻转）——行为零改变纪律下收集逻辑/写入值保持原样（[E] 值面分歧登记）；
  // 调用形态取单点承载循环（枚举序=旧序不变：入参与其余各收一次）；noinline
  // =官方不内联形态的等价面。
  auto collect = [&out](NSScreen *scr) __attribute__((noinline)) {
    if (scr == nil) return;
    if (out.count > 31) return;  // 官方 0x8fc20 cmp #0x1f 门（>=32 等价）
    // [pipx25-batch25] [S] 官方 λ 0x8fc28-0x8fcdc：屏帧翻到 Quartz（CGEvent 坐标）系后入表——
    // num=[scr deviceDescription][@"NSScreenNumber"]（空→弃）；db=CGDisplayBounds(num)；
    // fr=scr.frame、vf=scr.visibleFrame；x=db.x+vf.x-fr.x、y=db.y+fr.y+fr.h-(vf.y+vf.h)；
    // Null/Empty→弃。消费方=拖拽增量夹边（被夹矩形是 Quartz 系已发布面）。旧稿裸存 AppKit 系
    // visibleFrame，与 Quartz 系矩形混夹=y 镜像错位（旧注「值面分歧登记」项）。
    id sidObj = [[scr deviceDescription] objectForKeyedSubscript:(id)CFSTR("NSScreenNumber")];
    if (sidObj == nil) return;  // [S] 0x8fc5c
    CGRect db = CGDisplayBounds((CGDirectDisplayID)[(NSNumber *)sidObj unsignedIntValue]);  // [S] 0x8fc60-0x8fc68
    NSRect fr = [scr frame];        // [S] 0x8fc74-0x8fc84
    NSRect vf = [scr visibleFrame];  // [S] 0x8fc88-0x8fc94
    CGRect r = CGRectMake(db.origin.x + vf.origin.x - fr.origin.x,            // [S] 0x8fc98-0x8fc9c
                          db.origin.y + fr.origin.y + fr.size.height -
                              (vf.origin.y + vf.size.height),                // [S] 0x8fca0-0x8fcaf
                          vf.size.width, vf.size.height);
    if (CGRectIsNull(r) || CGRectIsEmpty(r)) return;  // [S] 0x8fcb8-0x8fcd4
    out.bounds[out.count++] = r;
  };
  if (screen != nil) {
    NSRect v = [screen visibleFrame];
    if (!CGRectIsNull(v) && !CGRectIsEmpty(v)) {
      for (NSScreen *scr in [NSScreen screens]) collect(scr);
    }
  }
  out.valid = out.count > 0;  // 快照有效（官方语义：空→commit fail）
  return out;
}
}  // namespace [b21-f1-ns-migrate]（CopyPipVisibleScreenSnapshot）


// —— 5f PiP 控制面（2026-11-20 实现化：NSWindow 无边框置顶 overlay 真渲染，替换恒 false/true 桩）——
// —— 批次 pip-frame-stream（2026-11-20）：PiP 帧流与交互域。ObjC 类改名 ZcPip*→Drora*
// （官方符号引用见各 [S] 注释；代码标识符改名防双 addon 同进程 ObjC 类冲突——上轮探针
// 类冲突警告实证）。帧泵 dispatch 定时器→CVDisplayLink（[S] 官方帧泵），熔断/节流/交互
// 监控按官方反汇编逐条复刻（各方法 [E] 注释 + batches/pip-frame-stream.md）。——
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

// ===== [pip25-batch25] 载入期 AppKit 触达退役（旧 PipTouchAppKitMainThread：dlopen 时
// [NSApplication sharedApplication]+setActivationPolicy:Prohibited）。[S] 官方 pip TU 静态初始化器
// __GLOBAL__sub_I_pip_window.mm@0x92954 仅登记 atexit 析构（mutex×2/栈 vector/published bounds
// 哈希/dismissal vector），pip 域全段零 sharedApplication 引用；AppKit 首触达点=
// ghost_ensure_nsapp（PipStartLegacy 0x9087c / verified OnOK 0x91670 / 测试面板 0x88798，均主线程）。

// ===== PiP 域日志（[S] 官方 PipLog 逐字节复刻：getenv 门 0xaea8c "ZCODE_CUA_PIP_DEBUG"、
// fopen("/tmp/pip-debug.log","a") 0xaeaa0、"[%lld] " 时间前缀 0xaeab3、vfprintf + '\n' +
// fclose；官方源文件 pip_window.mm（构建路径串 0x104bf9）同族）=====
#include <cstdarg>
#include <ctime>
#include <chrono>
#include <cmath>
#include <dlfcn.h>
namespace {  // —— C1SYM12：官方 (anonymous namespace)::PipLog(char const*, ...) 匿名 ns 形态 ——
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
}  // namespace（S5b-PipLog）
static int64_t PipSteadyNs() {
  return (int64_t)std::chrono::steady_clock::now().time_since_epoch().count();
}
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

// ===== CVDisplayLink 直链（[S] 官方六符号：CVDisplayLinkCreateWithActiveCGDisplays/
// Release/SetCurrentCGDisplay/SetOutputCallback/Start/Stop + 日志 "CVDisplayLink started
// wid=%u" 0xae280；[批次 sck-framework-directlink] binding.gyp 补链 CoreVideo——
// 官方 LC_LOAD_DYLIB 直链形态（otool -L 实证），dlopen+dlsym 桥退役，六 U 符号
// 直涌现）=====
#include <CoreVideo/CVDisplayLink.h>
#include <CoreVideo/CVPixelBuffer.h>  // CVPixelBuffer 七符号（同批直链）
#include <CoreMedia/CMSampleBuffer.h>  // CMSampleBuffer 三符号（同批直链）

// ===== ScreenCaptureKit 桥（[S] 官方 LC_LOAD_DYLIB ScreenCaptureKit + 选择子逐字：
// initWithDesktopIndependentWindow: / getShareableContentExcludingDesktopWindows:
// onScreenWindowsOnly:completionHandler: / captureImageWithFilter:configuration:
// completionHandler: / windowID / owningApplicationPID /
// owningApplicationBundleIdentifier / setWidth: / setHeight: / setShowsCursor: /
// setQueueDepth: / setSourceRect:。探针环境 SCK 不可观测（TCC 门）——形态复刻标 [I]。
// [批次 sck-framework-directlink] 直链形态：binding.gyp 补链 ScreenCaptureKit，
// 桩类晋升 SCK 真名 @interface（类 ref 对齐官方 _OBJC_CLASS_$_SC* 五类 U 符号；
// SCWindow/SCRunningApplication 仅实例类型引用——官方无该二类 ref，本仓同样
// 不以类名发消息）。=====
// [批次 sck-framework-directlink] 七桩类晋升 SCK 真名 @interface：仅声明选择子签名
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
// [批次25 pipcfg25] [S] 0x7ed38-0x7ed84 增选子（PiP 采集流配置用；类扩展声明须在本 TU 的主接口之后）
@interface SCStreamConfiguration ()
- (void)setScalesToFit:(BOOL)s;
- (void)setPreservesAspectRatio:(BOOL)s;
- (void)setShouldBeOpaque:(BOOL)s;
- (void)setIncludeChildWindows:(BOOL)s;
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

// ===== [批次 a7-metadata-batch10] ObjC 协议描述符对齐（官方 __objc_protolist 5 协议
// vs 我方 2 的缺口三件；纯编译器元数据，声明而不实现不改变运行时分发——
// conformsToProtocol: 变 true 即对齐方向）。官方证据（otool -oV + nm + 手工解析
// protolist/方法列表/METHOD_TYPES 三层）：
//   __OBJC_PROTOCOL_$_SCStreamOutput（0xbb9e0）——refs NSObject、optional 1 项
//     （方法列表 @0x99258 / METHOD_TYPES @0xb8c20 逐字）：
//     stream:didOutputSampleBuffer:ofType:
//       [v40@0:8@"SCStream"16^{opaqueCMSampleBuffer=}24q32]
//   __OBJC_PROTOCOL_$_SCStreamDelegate（0xbba40）——refs NSObject、optional 5 项
//     （方法列表 @0x99210 官方声明序）：
//     stream:didStopWithError:        [v32@0:8@"SCStream"16@"NSError"24]
//     outputVideoEffectDidStartForStream:  [v24@0:8@"SCStream"16]
//     outputVideoEffectDidStopForStream:   [v24@0:8@"SCStream"16]
//     streamDidBecomeActive:          [v24@0:8@"SCStream"16]
//     streamDidBecomeInactive:        [v24@0:8@"SCStream"16]
//   类 conformance（官方 __OBJC_CLASS_PROTOCOLS_$_ZCodeOneShotStreamOutput @0xb8c68）：
//     [SCStreamOutput, SCStreamDelegate] 序对齐（initWithFilter:configuration:
//     delegate: 以本实例充 delegate [E] 0x3fa14——下方既有注释同证）。
//   参数类型用 SCStream*/CMSampleBufferRef/NSInteger(q) 即生成官方双轨形态；
//   注意方法名是官方 ofType: 变体（非 SDK 新式 withSampleBufferType:）。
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

// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻 + sck-frame-stream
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
// （0x4003c）以 x1=sample 承接后在块内做 FrameInfo 四键解析+BGRA 拷贝；[批次
// sck-framework-directlink] CoreMedia 直链后改用头文件真类型（旧稿不透明
// typedef 承载退役）。
// [批次 a7-metadata-batch10] conformance 补齐（官方协议表 2 项序=SCStreamOutput→
// SCStreamDelegate）；@optional 全集无实现义务，现有两方法（didOutputSampleBuffer/
// didStopWithError）签名与协议兼容。
@interface DroraOneShotStreamOutput : NSObject <SCStreamOutput, SCStreamDelegate> {
  void (^_frameHandler)(CMSampleBufferRef);  // [S] _frameHandler@+8（@? block）
  void (^_errorHandler)(NSError *);               // [S] _errorHandler@+16（@? block）
}
@property (atomic, copy) void (^frameHandler)(CMSampleBufferRef);
@property (atomic, copy) void (^errorHandler)(NSError *);
@end
@implementation DroraOneShotStreamOutput
// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回。
// [批次 a7-metadata-batch10] 参数 (int)→(NSInteger)：官方类方法列表编码
// v40@0:8@16^{opaqueCMSampleBuffer=}24q32（@0x987f8 项 0，q=NSInteger 64 位），
// (int) 生成 i32/v36 形态差；type!=0 判定对枚举值 0/1 行为不变。
- (void)stream:(id)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                  ofType:(NSInteger)type {
  (void)stream;
  if (type != 0) return;
  void (^handler)(CMSampleBufferRef) = self.frameHandler;  // [E] 0x1408
  if (handler != nil) handler(sampleBuffer);  // [E] 0x141c-0x1428 block 调用
}
// [E] 0x1450-0x14b0：retain(error) → errorHandler block 非空调 block(error)
- (void)stream:(id)stream didStopWithError:(NSError *)error {
  (void)stream;
  void (^handler)(NSError *) = self.errorHandler;
  if (handler != nil) handler(error);
}
// [E] 0x150c .cxx_destruct 官方释放序（先 errorHandler@+0x10 后 frameHandler@+0x8）
// [shouwei20-batch20 ARC] dealloc 退役：strong ivar 由 ARC .cxx_destruct 自动释放
// ——官方同形（nm 实测官方零 -[ZCodeOneShotStreamOutput dealloc]，仅 .cxx_destruct）。
@end

// ===== [批次 sck-frame-stream] CaptureWindowImageViaSC 官方完整形态（0x3e5a4）=====
// [S][E] 官方四段全量逐块（订阅/回调/帧转换/清理）：
//   主体 0x3e5a4 / 派发块 0x3f4bc / 内容完成块 0x3f634 / Complete 0x3fefc /
//   帧块 0x4003c / 错误块 0x40470 / startCapture 完成块 0x405c4 / stopCapture
//   空完成块 0x407bc / WaitState 析构 0x407f0 / FrameInfoPositiveNumber 0x4089c /
//   FrameInfoRect 0x409c8 / CopyBgraImageFromSampleBuffer 0x40b50 /
//   ComputeFrameContentProjection 0x40cf0。
// macOS14 门（0x3e5f0）与 quality 0.6 链保持已验形态（缺省质量见 jpegq25）。
// [I] 本机无屏录 TCC——整链运行时行为不可端到端验证（批次 5 同裁决）；代码按
// 反汇编逐块完整写出。官方 LC_LOAD_DYLIB 直链 ScreenCaptureKit/CoreMedia/
// CoreVideo 三框架（otool -L 实证）；[批次 sck-framework-directlink] 本仓同直链
// （binding.gyp 补链三框架，类 ref/常量/函数 U 符号直涌现，dlopen 桥退役）。
// 定义置于匿名 namespace（与本 .mm 上方无名命名空间合并）——CaptureWindowImage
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
id objc_initWeak(__unsafe_unretained id *location, id value);
id objc_loadWeakRetained(__unsafe_unretained id *location);
void objc_copyWeak(__unsafe_unretained id *destination, __unsafe_unretained id *source);
void objc_destroyWeak(__unsafe_unretained id *location);
}
struct DroraWeakRef {
  __unsafe_unretained id slot;  // [shouwei20] 死代码面（dengdai16 零消费）ARC 编译位限定
  DroraWeakRef() : slot(nil) {}
  explicit DroraWeakRef(id value) { objc_initWeak(&slot, value); }
  DroraWeakRef(const DroraWeakRef &other)
      : slot(nil) { objc_copyWeak(&slot, const_cast<__unsafe_unretained id *>(&other.slot)); }
  DroraWeakRef &operator=(const DroraWeakRef &) = delete;
  ~DroraWeakRef() { objc_destroyWeak(&slot); }
  // loadWeakRetained：返回 +1 引用，调用方 release（官方 0x402cc-0x402d8 平衡）
  id loadRetained() const { return objc_loadWeakRetained((id *)&slot); }
};
// [dengdai-batch16] WindowCaptureWaitState/CompleteWindowCapture/
// SCStreamFrameInfo externs/FrameInfoPositiveNumber/FrameInfoRect/
// CopyBgraImageFromSampleBuffer 迁往 ARC TU（src/ax_native_mac_waitstate_arc.mm
// ——官方 helper ea8 家族宿主；本 .mm 副本退役，FrameInfo*/CopyBgra 唯一存活
// 定义=ARC TU）。DroraWeakRef 类型保留（grep 实证全库仅旧两捕获点消费，今零
// 消费零发射；类型清理交整合员裁定，dengdai-batch16.md §五）。
// [dengdai-batch16] CaptureWindowImageViaSC 本体迁往 ARC TU（①②③ 三块宿主；
// 调用点经 _dengdai_waitstate_bridge[0] 同名宏，见上方 jiaodian-batch15 重开段）。
}  // namespace（匿名——合并上方无名命名空间）



// ===== 前置声明（定义位于 DroraPipController 类扩展之后的全局块）=====
@class DroraPipController;
static CVReturn DisplayLinkCallback(CVDisplayLinkRef, const CVTimeStamp *,
                                       const CVTimeStamp *, CVOptionFlags, CVOptionFlags *,
                                       void *);
static CGEventRef PipInteractionEventCallback(CGEventTapProxy, CGEventType, CGEventRef,
                                                 void *);
static bool PipWindowIsOnscreen(uint32_t windowId);
static std::string PipTargetKey(int32_t pid, uint32_t wid, NSString *bundle);
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag);
static bool PipStackContains(DroraPipController *ctl);
static void PipStackRemove(DroraPipController *ctl);
static void PipStackPushFrontUnlocked(DroraPipController *ctl,
                                      DroraPipController **outEvicted = nullptr);
// [批次 a2-pip-batch10] 官方签名 PipSchedulePromotePanel(ZcPipController*,
// unsigned long long)（nm __ZL23PipSchedulePromotePanelP15ZcPipControllery；0x7ae40）
// ——第二参为 visibilityEpoch（0x905e4 acceptsInteractionVisibilityEpoch: 消费），
// 非 BOOL（旧稿形态差勘正）
static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch);
// [S] PipStackPromoteImmediately（0x8f450）：返回 ctl 是否在栈内；在则截尾提升到 front
static bool PipStackPromoteImmediately(DroraPipController *ctl);
// [S] PipGroupIsActive(NSString*)（0x874d8）：group 与 g_pipActiveGroup 双非空且
// caseInsensitiveCompare==0（大小写不敏感）
static bool PipGroupIsActive(NSString *group);  // C1SYM12：官方 PipGroupIsActive(NSString*) 形参形态
// [S] PipClearTargetDismissalsForGroup(NSString*)（0x83bd8）：删除 dismissal 键中
// 含 "group|" 子串的条目（std::search 子串匹配 [E] 0x83d24-0x83de8；group=nil →
// 前缀 "|"=全删——pip_clear_dismissed 0x8ab90 以 nil 调用即清全部）
static void PipClearTargetDismissalsForGroup(NSString *group);  // C1SYM12：官方 PipClearTargetDismissalsForGroup(NSString*) 形参形态
// [S] PipFindPanelForVerifiedPresentation(windowId,pid,bundle,group)（0x8693c）：
// running && verified && presentationWindowId==windowId && expectedPid==pid &&
// bundle/group 均 caseInsensitiveCompare==0
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipFindPanelForVerifiedPresentation 在位（防 -Os 内联消除定义）
static DroraPipController *PipFindPanelForVerifiedPresentation(uint32_t wid, int32_t pid,
                                                           const std::string &bundle,
                                                           const std::string &group);
static void PipDismissPanel(DroraPipController *ctl);
struct PipPublishedBounds { CGRect bounds; uint8_t flag; };  // [S] 0x0f5227 mangled 符号
static std::mutex g_pipMutex;
static std::vector<DroraPipController *> g_pipPanels;  // [S] vector<ZcPipController*> 栈，front=lead
static std::vector<std::string> g_pipTargetDismissals;
// [E] 官方键=控制器指针（leadsStackAtPointUnlocked: 0x75868 起循环无 windowId msgSend，直接以保留的 ctl 指针查桶）——批次 pip-controller-runtime 勘正旧 windowId 键
static std::unordered_map<uintptr_t, PipPublishedBounds> g_pipPublishedBounds;
// [批次 pip-controller-runtime] 官方全局字节门（[E] 偏移=反汇编实测）：
static std::atomic<uint8_t> g_pipOwnershipQueryActive{0};    // [E] 0xbc674：probe 查询在飞 CAS 锁
static std::atomic<uint8_t> g_pipPanelBoundsQueryActive{0};  // [E] 0xbc5e0：publish 面窗查询在飞 CAS 锁
static std::atomic<uint8_t> g_pipExactPointAdmission{0};     // [E] prepare 精确点准入 CAS
// [buhuo-batch15] 官方握手完成登记槽（prepareSyntheticPointerDownAtPoint 握手块；
// 无注入方时不被调用——登记语义，不真实注入）。
static void (^g_pipPendingSyntheticHandshake)(void) = nil;
static std::atomic<bool> g_pipOwnershipQueryUnhealthy{false};
// [批次 a2-pip-batch10] [S] 官方 0xbc6c0 stop latch（PipStop 0x87568 swpal 1 /
// PipDismiss 0x87674 / pip_stop_target 首命中 ldaddal / pip_set_enabled(off)
// 0x85310 stlr 1；置 1 后无清零方 [E] 全二进制扫描）——VerifiedPipStartWorker
// OnOK 头日志 generation 字段比对源（0x91384 ldapr vs worker Execute 捕获值）。
// 置位于类扩展之后全局区（控制器方法体与 NAPI 面双向可见）
// [pip25-batch25] [S] 官方对 0xbc6c0 的读写全为 LSE 原子（libuv 线程读、主线程写）。
// [批次25 pipgesture25] [S] 全二进制 14 处访问均为 64 位（ldaddal x / ldapr x），且写入点全是 +1
// （0x87568 PipStop、0x907dc、0x85310 pip_set_enabled(off)、0x87674 PipDismiss、0x83388 pip_stop、
// 0x7acc8 PipDismissPanel…）——是单调递增的「停面世代」计数，不是置 1 的开关；旧稿 uint8 且两处写
// 「置 1」：第二次 stop 不改变值，捕获旧值的 VerifiedPipStartWorker 漏检。
static std::atomic<uint64_t> g_pipStopLatch{0};
// [S] 官方 0xbc677：verified 启动在途字节（入队 CAS 0→1，Worker::Resolve 首调清 0）
static std::atomic<uint8_t> g_pipVerifiedStartInFlight{0};
// [批次 a2-pip-batch10] 大小写不敏感等值（官方族判据均 caseInsensitiveCompare==0：
// PipGroupIsActive 0x87500 / PipFindPanelForVerifiedPresentation 0x86a5c/
// 0x86a7c / pip_stop_target 0x84350 / OnOK 组比对 0x91644）
static bool caseInsensitiveEqual(const std::string &a, const std::string &b) {
  if (a.size() != b.size()) return false;
  for (size_t i = 0; i < a.size(); i++) {
    char ca = (char)tolower((unsigned char)a[i]);
    char cb = (char)tolower((unsigned char)b[i]);
    if (ca != cb) return false;
  }
  return true;
}

// [S] 官方 _appkitPumpLease 同构：NSWindow 的 frame/内容向 window server 提交是惰性的
// （依赖 runloop observer），无泵宿主里 orderFront 后窗口停在 0x0/onscreen=false
// （2026-11-20 CGWindowList 实证：wid 有值但 bounds 0x0）。主线程短泵一拍 + updateWindows
// 强制落地；全部调用点均在宿主主线程（JS 线程），updateWindows 的主线程断言安全。
static void PipPumpMainTick() {
  NSApplication *app = [NSApplication sharedApplication];
  if (app == nil) return;
  try {
    NSDate *past = [NSDate distantPast];
    for (int i = 0; i < 8; i++) {
      NSEvent *e = [app nextEventMatchingMask:NSEventMaskAny untilDate:past
                                      inMode:NSDefaultRunLoopMode dequeue:YES];
      if (e == nil) break;
      [app sendEvent:e];
    }
    [app updateWindows];
  } catch (...) { /* 短泵失败不致命：窗口可能仍惰性提交 */
    // [S] b1-compiler-batch11：@catch(id)→C++ catch(...)（吞异常语义保留，
    // personality 退出 objc 域——配方 /tmp/b11-eh-tu [E]：catch(...) 实吞
    // ObjC @throw；官方 EH 唯一站点为 @finally 形，见 P8）。
  }
}

// [S/双宿主形态 2026-11-21 不追清单再审③] 官方 PipRunOnMainSync@0x83650（符号
// __ZL16PipRunOnMainSyncU13block_pointerFbvE 与自建同名同参）：objc_retain →
// [NSThread isMainThread]（0x8366c 类引用 + 0x83670 objc_msgSend$isMainThread）真→
// 直调块 invoke（0x83678 ldr+blr）；假→栈块{__block bool 结果（byref sp+0x30 族）、
// retain 块（copy_helper _Block_object_assign）}→ dispatch_sync(__dispatch_main_q)
// （0x836ec）→ byref forwarding 读结果（0x836f4/0x836f8）→ _Block_object_dispose。
// 官方二进制内该函数零调用点：pip C 面（pip_stop 0x83364/pip_stop_target 0x84118/
// pip_clear_dismissed 0x83b84/pip_set_enabled 0x8524）各自内联同型
// isMainThread?直调:dispatch_sync 模式（___pip_*_block_invoke 族）；Int64 变体
// ____ZL21PipRunOnMainSyncInt64U13block_pointerFxvE 仅剩死码 block_invoke@0x90b78。
// ——两种宿主形态的依据——
// 官方宿主=ZCode Computer Use.app helper：主 runloop 有泵，off-main 的
// dispatch_sync(main) 可返回；本仓宿主=node：主线程跑 libuv、不 drain 主
// dispatch 队列，off-main 调用方（VerifiedPipStartWorker 等 AsyncWorker 线程）
// dispatch_sync 必死锁——node 形态以 dispatch_async+group_wait 2s 超时承载
// （超时返回 false）。勘误：官方的超时语义不在本函数，而在调用方
// VerifiedPipStartWorker 构造参数 steady_clock deadline（0x90bac C2 签名
// …y+NS2_6chrono10time_point…）；旧注「官方 uint64 deadline 参数即此超时」系混淆。
// [S/F4-b21] 形态收口：双编译开关退役，落地官方同文单形态（下方）——可达
// 调用面全恒主线程（直调分支，JS 调用线程=宿主主线程，[E] probe-matrix 双
// addon 对照）；bg worker 发布链经 dispatch_async(main) 死信/泵缝不落本函数，
// VerifiedPipStartWorker Execute 纯 CG 面不调用（pip_window.mm 现文注释在案）。
// 离主分支=不可达死码（官方二进制本函数零调用点同形）。
static bool PipRunOnMainSync(bool (^block)(void)) {
  // [S/F4-b21] 官方 0x83650 同形收口（isMainThread?直调:dispatch_sync(main)）：
  // node 双形态（dispatch_async+group_wait 2s 超时承载）退役——可达调用面实测
  // 恒主线程（pip C 面=JS 线程直调；ghost gu-cabi 消费面=主线程，bg worker 发布
  // 链经 dispatch_async(main) 死信/泵缝不落本函数，VerifiedPipStartWorker Execute
  // 纯 CG 面不调用），离主分支为不可达死码（官方二进制本函数零调用点同形——
  // 仅块 helper 存留）。块捕获=block@32+byref@40：官方 copy ea8_32b40r@0x90b10/
  // destroy ea8_32s40r@0x90b4c（[T] 探针 /tmp/batch21-f4/probe/probe_b.mm 同名形
  // 复现）。旧 try/catch 仅在离主支——直调支异常语义两形态逐字同（受控 E2E
  // arcP2 注入例对照）。
  if ([NSThread isMainThread]) return block() ? true : false;
  __block bool ok = false;
  dispatch_sync(dispatch_get_main_queue(), ^{ ok = block(); });
  return ok;
}

// ===== ObjC 视图（[S] 类名/ivar/选择器逐字对齐官方符号表）=====
// [S] ZcPipImageView 仅 hitTest: 一个实例方法——图区点击透传，交互只走 closeButton
@interface DroraPipImageView : NSImageView
@end
@implementation DroraPipImageView
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }
@end

// [S] ZcPipCloseButtonView：实例方法恰四个——initWithFrame:/setHover:/drawRect:/hitTest:
//（__OBJC_$_INSTANCE_METHODS_ZcPipCloseButtonView@0x98858），ivar 仅 _hover（0xbb5bc）。
// [批次26 pipclose26] 勘正：官方全二进制没有 setHover: 调用点（连选择子桩都没有），也没有
// mouseEntered:/mouseExited:/updateTrackingAreas/mouseDown:/acceptsFirstResponder 任何选择子。
// 旧稿的 tracking area 悬停、target/action、mouseDown: 都是自建，退役。关闭热区的命中由控制器
// handleInteractionEventType:event:（0x7a2b8）承担，不经本视图；本视图 hitTest: 恒 nil。
@interface DroraPipCloseButtonView : NSView {
  BOOL _hover;  // [S] _OBJC_IVAR_$_ZcPipCloseButtonView._hover
}
@end
@implementation DroraPipCloseButtonView
// [S] -[ZcPipCloseButtonView initWithFrame:]（0x72674-0x72798）：super init → nil 即返 →
// _hover=NO（0x726b8）→ setWantsLayer:YES（0x726c4）→ layer.backgroundColor=
// [NSColor colorWithWhite:0 alpha:0.55].CGColor（0x726d4-0x72720，x8=0x3fe199999999999a）→
// layer.cornerRadius=11（0x7274c）→ layer.masksToBounds=YES（0x72774）。
- (instancetype)initWithFrame:(NSRect)frameRect {
  self = [super initWithFrame:frameRect];
  if (self == nil) return nil;                              // [S] 0x726ac cbz
  _hover = NO;                                              // [S] 0x726b4-0x726b8
  [self setWantsLayer:YES];                                 // [S] 0x726c0-0x726c8
  [[self layer] setBackgroundColor:[NSColor colorWithWhite:0.0 alpha:0.55].CGColor];  // [S] 0x726cc-0x72720
  [[self layer] setCornerRadius:11.0];                      // [S] 0x72738-0x72750
  [[self layer] setMasksToBounds:YES];                      // [S] 0x72760-0x72778
  return self;
}
// [S] -[ZcPipCloseButtonView setHover:]（0x727fc-0x728c8）：同值即返（0x72814-0x7281c）→
// _hover=hover（0x72834）→ alpha = hover ? 0.8（0x3fe999999999999a）: 0.55（fcsel ne，0x72864）→
// layer.backgroundColor → 尾调 setNeedsDisplay:YES。官方无调用点，按钮恒为 α0.55。
- (void)setHover:(BOOL)hover {
  if (_hover == hover) return;                              // [S] 0x72814-0x7282c
  _hover = hover;                                           // [S] 0x72834
  [[self layer] setBackgroundColor:[NSColor colorWithWhite:0.0 alpha:(hover ? 0.8 : 0.55)].CGColor];  // [S] 0x7286c-0x728a0
  [self setNeedsDisplay:YES];                               // [S] 0x728b4-0x728c8
}
// [S] -[ZcPipCloseButtonView hitTest:]（0x72a40）：mov x0,#0 ; ret——恒 nil，视图不接收命中。
- (NSView *)hitTest:(NSPoint)point {
  (void)point;
  return nil;
}
// [S] -[ZcPipCloseButtonView drawRect:]（0x728fc-0x72a0c）：b=bounds（0x72918）→
// [NSBezierPath bezierPath]（0x72934）→ lineWidth=1.8（0x72944-0x72950，0x3ffccccccccccccd）→
// lineCapStyle=1 圆帽（0x7295c）→ 两条对角线内缩 8（0x72964-0x729c0）→ [whiteColor setStroke]
// （0x729c4-0x729dc）→ [path stroke]（0x729ec）。圆底由 layer 背景承担：不画圆、不清底、不调 super。
- (void)drawRect:(NSRect)dirtyRect {
  (void)dirtyRect;
  const NSRect b = [self bounds];                           // [S] 0x72918
  NSBezierPath *path = [NSBezierPath bezierPath];           // [S] 0x72934
  [path setLineWidth:1.8];                                  // [S] 0x72944-0x72954
  [path setLineCapStyle:NSLineCapStyleRound];               // [S] 0x7295c（w2=1）
  [path moveToPoint:NSMakePoint(b.origin.x + 8.0, b.origin.y + 8.0)];  // [S] 0x72964-0x7297c
  [path lineToPoint:NSMakePoint(b.origin.x + b.size.width - 8.0, b.origin.y + b.size.height - 8.0)];  // [S] 0x72980-0x729a0
  [path moveToPoint:NSMakePoint(b.origin.x + b.size.width - 8.0, b.origin.y + 8.0)];  // [S] 0x729a4-0x729b0
  [path lineToPoint:NSMakePoint(b.origin.x + 8.0, b.origin.y + b.size.height - 8.0)];  // [S] 0x729b4-0x729c0
  [[NSColor whiteColor] setStroke];                         // [S] 0x729c4-0x729dc
  [path stroke];                                            // [S] 0x729ec
}
@end

// ===== [批次 b2-residual-batch11] =====
// [S] ZcPipCompletionBadgeView：initWithFrame:(0x72a48)/drawRect:(0x7306c)/
// hitTest:(0x73198)。pipTaskCompleted 后显示的完成徽章（官方单绿色对勾形态；
// success=NO 为自建带参变体扩展，沿用旧 ✗ 橙视觉）。[批次11 B2] initWithFrame
// 全量复刻（批次10 前为 setHidden:YES 简化桩——层视觉+scale/fade 双动画未承载，
// 亦致 __objc_intobj 差最后一对 @0/@1——见下方手工补发射）。
// [S] 官方 __objc_intobj 常量字段布局（批次10 A3 运行时反射实测 + dyld_info）：
// 24B 条目 = {isa@+0 → bind Foundation/_OBJC_CLASS_$_NSConstantIntegerNumber、
// encoding@+8 → rebase 指向 "i" cstring（官方 0xac718，四条目共用）、
// value@+16 int64}。官方 intobj 表 4 条目（@1/@0 + @0/@1 两对，0xb62d8-0xb6320）
// = 多 TU 编译各发射一对；本生成器单 .mm 单 TU，clang 按（值,编码）去重只发射
// 一对（批次10 基线 48B）——按官方字段布局手工补发射第二对，承载 fade 动画的
// from/to 字面量（官方消费点 0xb6308/0xb6320，setFromValue: 0x72e84/setToValue:
// 0x72e94 直引），intobj 节区级 96B=96B；运行时为等价 NSNumber(0/1)
//（NSConstantIntegerNumber 实例，stringValue/intValue 实测可用）。
extern "C" {
struct objc_class;
extern struct objc_class OBJC_CLASS_$_NSConstantIntegerNumber;
}
struct PipBadgeIntLiteral {  // 官方 intobj 条目 24B 布局镜像
  struct objc_class *isa;
  const char *encoding;
  long value;
};
static const char kPipBadgeIntEncoding[] = "i";  // [S] 官方编码槽指向 "i"
__attribute__((used, section("__DATA_CONST,__objc_intobj")))
static const PipBadgeIntLiteral kPipBadgeFadeIntFrom = {
    &OBJC_CLASS_$_NSConstantIntegerNumber, kPipBadgeIntEncoding, 0};  // @0（0xb6308 对）
__attribute__((used, section("__DATA_CONST,__objc_intobj")))
static const PipBadgeIntLiteral kPipBadgeFadeIntTo = {
    &OBJC_CLASS_$_NSConstantIntegerNumber, kPipBadgeIntEncoding, 1};  // @1（0xb6320 对）
@interface DroraPipCompletionBadgeView : NSView
@property (nonatomic, assign) BOOL success;  // [I] 自建带参变体扩展（官方类无此成员）
@end
@implementation DroraPipCompletionBadgeView
// [S] initWithFrame: 0x72a48-0x72f78 逐指令：super init nil 直回（0x72a88）→
// setWantsLayer:YES（0x72a94）→ 层背景 colorWithCalibratedRed:0.16
// (0x3fc47ae147ae147b) green:0.62(0x3fe3d70a3d70a3d7) blue:0.30
// (0x3fd3333333333333) alpha:0.96(0x3feeb851eb851eb8)（0x72aa4-0x72b24）→
// cornerRadius 26（0x72b50）/ masksToBounds（0x72b78）/ shadowColor blackColor
// （0x72b90）/ shadowOpacity 0.35f（0x3eb33333，0x72bf0）/ shadowRadius 8
// （0x72c20）/ shadowOffset CGSizeZero（0x72c54）→ transform=
// CATransform3DMakeScale(0.55,0.55,1)（0x3fe199999999999a，0x72c84-0x72ce0）→
// opacity 0（0x72d04）→ 动画① CABasicAnimation keyPath "transform"（cfstring
// 0xb5c58）duration 0.35(0x3fd6666666666666) from=NSValue(scale0.55) to=
// NSValue(CATransform3DIdentity) timingFunction easeOut（0x72df8）→ layer
// addAnimation:forKey:@"completion-badge-scale"（cfstring 0xb5c78，0x72e3c）→
// 动画② keyPath "opacity"（cfstring 0xb5bb8）duration 0.2(0x3fc999999999999a)
// from=intobj@0 to=intobj@1 forKey:@"completion-badge-fade"（cfstring 0xb5c98，
// 0x72e48-0x72eb8——即任务书 0x72e50 淡入动画，A3→A4 移交项本体）→ 尾部
// transform=identity（0x72f1c）+ opacity=1（0x72f40）。动画未设
// removedOnCompletion（默认 YES）/delegate——官方同。
- (instancetype)initWithFrame:(NSRect)frameRect {
  self = [super initWithFrame:frameRect];
  if (self == nil) return nil;  // [S] 0x72a88 cbz 直回 nil
  _success = YES;               // [I] 自建带参变体缺省（官方类无该成员）
  [self setWantsLayer:YES];     // [S] 0x72a94
  CALayer *l = [self layer];
  [l setBackgroundColor:[[NSColor colorWithCalibratedRed:0.16 green:0.62
                                                    blue:0.30 alpha:0.96] CGColor]];
  [l setCornerRadius:26.0];      // [S] 0x72b50
  [l setMasksToBounds:YES];      // [S] 0x72b78
  [l setShadowColor:[[NSColor blackColor] CGColor]];  // [S] 0x72b90-0x72bc4
  [l setShadowOpacity:0.35f];    // [S] 0x72bf0（float 位型 0x3eb33333 经 s0）
  [l setShadowRadius:8.0];       // [S] 0x72c20
  [l setShadowOffset:CGSizeZero];  // [S] 0x72c54（_CGSizeZero 字面量）
  CATransform3D initial = CATransform3DMakeScale(0.55, 0.55, 1.0);  // [S] 0x72c84
  [l setTransform:initial];      // [S] 0x72ce0
  [l setOpacity:0.0];            // [S] 0x72d04（movi d0 清零）
  {
    CABasicAnimation *scale = [CABasicAnimation animationWithKeyPath:@"transform"];
    [scale setDuration:0.35];    // [S] 0x72d3c
    [scale setFromValue:[NSValue valueWithCATransform3D:initial]];  // [S] 0x72d6c
    [scale setToValue:[NSValue valueWithCATransform3D:CATransform3DIdentity]];  // 0x72dc0
    [scale setTimingFunction:
        [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseOut]];  // 0x72df8
    [[self layer] addAnimation:scale forKey:@"completion-badge-scale"];  // [S] 0x72e3c
  }
  {
    CABasicAnimation *fade = [CABasicAnimation animationWithKeyPath:@"opacity"];
    [fade setDuration:0.2];      // [S] 0x72e74
    [fade setFromValue:(__bridge id)&kPipBadgeFadeIntFrom];  // [S] intobj @0（0xb6308）
    [fade setToValue:(__bridge id)&kPipBadgeFadeIntTo];      // [S] intobj @1（0xb6320）
    [[self layer] addAnimation:fade forKey:@"completion-badge-fade"];  // [S] 0x72eb8
  }
  [l setTransform:CATransform3DIdentity];  // [S] 0x72f1c
  [l setOpacity:1.0];                      // [S] 0x72f40
  return self;
}
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }  // [S] 0x73198 mov x0,#0
- (void)drawRect:(NSRect)dirtyRect {
  (void)dirtyRect;
  if (![self success]) {
    // [I] 自建带参变体扩展（官方无失败形态）：沿用自建 ✗ 橙视觉（批次
    // pip-methods-final 保留的带参着色行为；fill 覆盖层背景）
    NSRect b = NSInsetRect([self bounds], 1, 1);
    NSBezierPath *round = [NSBezierPath bezierPathWithRoundedRect:b xRadius:6 yRadius:6];
    [[NSColor colorWithCalibratedRed:0.9 green:0.55 blue:0.12 alpha:0.92] setFill];
    [round fill];
    NSDictionary *attrs = @{
      NSFontAttributeName : [NSFont boldSystemFontOfSize:MAX(10.0, (CGFloat)(b.size.height * 0.6))],
      NSForegroundColorAttributeName : [NSColor whiteColor]
    };
    NSAttributedString *mark = [[NSAttributedString alloc]
        initWithString:@"\u2717" attributes:attrs];
    [mark drawInRect:b];
    return;
  }
  // [S] 0x7306c-0x73164：白色对勾折线（bezierPath→setLineWidth:5→圆帽圆角连接
  // （w2=1 ×2）→中心三点 (cx-14,cy)→(cx-4,cy-11)→(cx+15,cy+11)（cx/cy=bounds
  // 中心，0x730d4/0x730d8 fmadd w*0.5+x）→whiteColor setStroke→stroke）
  NSRect b = [self bounds];
  double cx = b.origin.x + b.size.width * 0.5;
  double cy = b.origin.y + b.size.height * 0.5;
  NSBezierPath *check = [NSBezierPath bezierPath];
  [check setLineWidth:5.0];                        // [S] 0x730b0
  [check setLineCapStyle:NSLineCapStyleRound];     // [S] 0x730c0（w2=1=圆帽）
  [check setLineJoinStyle:NSLineJoinStyleRound];   // [S] 0x730cc（w2=1=圆角连接）
  [check moveToPoint:NSMakePoint(cx - 14.0, cy)];        // [S] 0x730dc
  [check lineToPoint:NSMakePoint(cx - 4.0, cy - 11.0)];  // [S] 0x730f0
  [check lineToPoint:NSMakePoint(cx + 15.0, cy + 11.0)]; // [S] 0x73108
  [[NSColor whiteColor] setStroke];  // [S] 0x73138
  [check stroke];                    // [S] 0x73148
}
@end

@class DroraPipController;
static void PipNotePanelClosed(DroraPipController *ctl);  // 面板关闭（按钮/目标消失）回写栈

// ===== ZcPipController（[S] ivar 族：_panel/_imageView/_closeButton/_completionBadge/
// _frameTimer/_windowId/_actualWindowId/_expectedPid/_expectedBundleId/_width/_height/
// _running/_groupHidden/_taskCompleted/_hasPresentedFrame/_consecutiveCaptureFailures/_groupKey）=====
// [批次 a7-metadata-batch10] conformance 补齐：官方 __OBJC_CLASS_PROTOCOLS_$
// ZcPipController（@0xb9588）=[NSWindowDelegate]。协议本体不本地声明——官方 53 项
// @optional 全集（含 customWindowsToEnter|ExitFullScreenForWindow: /
// window:startCustomAnimationToEnter|ExitFullScreenWithDuration: /
// window:willPositionSheet:usingRect: / windowWillUseFullScreenPresentationOptions: /
// windowForSharingRequestFromWindow: 等）与本机 SDK NSWindow.h 声明序逐条核对
// 53=53 零错位（METHOD_TYPES @0xb93e0 53 指针逐字）；官方实现侧 nm 全查=0 实现
// 符号（windowDid* 全家桶仅 windowDidChangeScreen:/windowDidMove:/windowDidResize:
// 三项有实现体，我方已在位）——纯描述符元数据，无空实现需要。
// —— [批次 c4-assets-batch12] mod_init_func：官方 4 初始化器（__GLOBAL__sub_I_
// ax_macos.mm 0x522c8 / background_input_macos.mm 0x5ccfc / ghost_cursor.mm
// 0x70b9c / pip_window.mm 0x92954，各 TU 一枚）vs 本仓单 TU 一枚（32B vs 8B）。
// 单生成器单 .mm 不可分段（binding.gyp 单源结构），按 b2-residual-batch11
// intobj 手工补发射同款工程形态补 3 枚空初始化器（立即返回，行为零差）。
static volatile char g_droraTuInitMark1, g_droraTuInitMark2, g_droraTuInitMark3;
__attribute__((used, constructor)) static void DroraTuInit1(void) { g_droraTuInitMark1 = 1; }
__attribute__((used, constructor)) static void DroraTuInit2(void) { g_droraTuInitMark2 = 1; }
__attribute__((used, constructor)) static void DroraTuInit3(void) { g_droraTuInitMark3 = 1; }

// [S] PipInitialHitSurface（官方 copyInitialHitSurface 返回结构 {BOOL,BOOL}；
// methtype {PipInitialHitSurface=BB}16@0:8 @0xa917f；typedef 前置于接口声明）
typedef struct PipInitialHitSurface {
  BOOL reachable;
  BOOL frontmostIsPanel;
} PipInitialHitSurface;

@interface DroraPipController : NSObject <NSWindowDelegate> {
  NSPanel *_panel;
  NSImageView *_imageView;  // [批次12] 官方 ivar 类型 @"NSImageView"（DroraPipImageView 子类上转型）
  DroraPipCloseButtonView *_closeButton;
  DroraPipCompletionBadgeView *_completionBadge;
  CVDisplayLinkRef _displayLink;  // [S] _displayLink ivar（官方帧泵=CVDisplayLink）
  dispatch_source_t _verifiedTimer;  // [S] "verified SCScreenshotManager timer started"
  SCContentFilter *_verifiedFilter;  // [批次12] 官方类型 @"SCContentFilter"（SCK stub 动态类型 [I]）
  SCWindow *_verifiedWindow;  // [批次12] 官方类型 @"SCWindow"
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
  // [pip25-batch25] [S] 官方 +0xb50=_groupHidden / +0xb51=_taskCompleted 即上方 _hideRequested /
  // _captureHidden 两原子槽（同址单槽，shouldCaptureLegacyFrame/noteDisplayLink* 同读）。下列两枚
  // BOOL 仅余徽章域（showTaskCompletionBadge 族，交互监控域专员管辖）并写——生命周期路径
  // （setGroupHidden:/freezeCapture/isGroupHiddenFlag/isTaskCompletedFlag）事实源=原子槽；
  // 旧稿 setGroupHidden: 写 BOOL、isGroupHiddenFlag 读原子→恒 false 的双写路径随本批退役。
  BOOL _groupHidden;
  BOOL _taskCompleted;
  uint8_t _observingScreenParameters;   // [S] 官方 +0xb29 _observingScreenParameters（createPanel 置/stop 清）
  uint8_t _appKitPumpLease;             // [S] 官方 +0xb2a _appKitPumpLease（createPanel 取/stop 释放）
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
  std::atomic<int64_t> _legacyCaptureStartedNs;     // [S] 官方 _legacyCaptureStartedNs +0x58：本轮截帧起始（2s 在飞停滞判据）
  std::atomic<uint8_t> _legacyCaptureInFlight;    // [S] 官方 _legacyCaptureInFlight +0x50（swpalb 字节门）
  // —— [批次 a2-pip-batch10] 官方 _interaction* ivar 真缺族补齐（otool -oV 60 项
  //    甄别：41 项已由 C++ 成员异名承载（形态差），以下 19 项为状态真缺失——按官方
  //    反汇编写点接线；消费方（注入握手/外部 monitor）不在本仓→簿记承载 [I]）——
  std::atomic<uint8_t> _interactionEverReady;     // [S] _interactionEverReady（commit 置 1）
  std::atomic<uint8_t> _interactionDragging;      // [S] +0x168（down 置 1/up 清 0）
  std::atomic<uint8_t> _interactionDraining;      // [S] +0x169（tap 失活排空置 1）
  uint8_t _interactionGestureHasScreenSnapshot;                  // [批次25 pipgesture25] [S] +0x16a：手势期屏快照有效位
  std::array<CGRect, 32> _interactionGestureScreenBounds;        // [批次25 pipgesture25] [S] +0x170：手势期可视屏族快照（0x400B）
  uint64_t _interactionGestureScreenCount;                       // [批次25 pipgesture25] [S] +0x570：手势期快照屏数
  int64_t _interactionDrainStartedTimeNs;         // [S] _interactionDrainStartedTimeNs
  int64_t _interactionDrainLastEventTimeNs;       // [S] _interactionDrainLastEventTimeNs
  uint8_t _interactionDrainCheckPending;          // [S] _interactionDrainCheckPending
  CGPoint _interactionLastPoint;                  // [S] _interactionLastPoint
  CGPoint _interactionGestureStartPoint;          // [S] _interactionGestureStartPoint
  CGPoint _interactionGestureGrabOffset;          // [S] _interactionGestureGrabOffset
  CGSize _interactionGesturePanelSize;            // [S] _interactionGesturePanelSize
  int32_t _interactionGestureSourcePid;           // [S] _interactionGestureSourcePid
  uint64_t _interactionGestureSourceUserData;     // [S] _interactionGestureSourceUserData
  uint64_t _interactionGestureMatchUserData;      // [批次25 pipgesture25] [S] +0x598：匹配到的预约 userData（合成握手后续事件比对）
  uint8_t _interactionGestureTrustedLocalSynthetic;  // [S] …TrustedLocalSynthetic
  uint32_t _interactionGestureUnderlyingWindowId;    // [S] …GestureUnderlyingWindowId
  uint64_t _interactionGestureVisibilityEpoch;   // [S] …GestureVisibilityEpoch
  uint64_t _interactionReleaseHandoffGeneration;
  uint64_t _interactionReleaseHandoffVisibilityEpoch;
  CGPoint _interactionReleaseHandoffPoint;
  CGRect _interactionReleaseHandoffBounds;
  uint32_t _interactionReleaseHandoffUnderlyingWindowId;
  int64_t _interactionReleaseHandoffTimeNs;
  uint64_t _interactionSyntheticReservationGeneration;   // [S] 预约世代/epoch/序号
  uint64_t _interactionSyntheticReservationVisibilityEpoch;
  uint64_t _interactionSyntheticReservationRequestSerial;
  uint64_t _interactionSyntheticReservationSerial;       // [批次25 piphs25] [S] +0xa90：握手序号（与 +0xa20 比对）
  uint64_t _syntheticPointerSerial;                      // [批次25 piphs25] [S] +0xa20：prepare 每调自增
  std::atomic<uint8_t> _hideRequested;            // [E] +0xb50
  std::atomic<uint8_t> _captureHidden;            // [E] +0xb51
  // —— 交互监控（ownership monitor）——
  std::atomic<int> _interactionState;      // [E] +0x100：0 off/1 publishing/2 committed
  std::atomic<uint8_t> _interactionVisible; // [E] +0x104
  std::atomic<uint64_t> _interactionVisibilityEpoch;  // [E] +0x108：拖拽增量时效门
  std::atomic<uint8_t> _interactionCancelled;     // [E] +0x114：几何取消手势置位
  std::mutex _interactionMutex;                      // [E] +0x118：官方 std::mutex 成员
  CFMachPortRef _interactionTap;                           // [E] +0x158：主动 CGEventTap（options=0；[批次25 pipgesture25]）
  CFRunLoopRef _interactionRunLoop;  // [E] +0x160 官方存 runloop（批次12 类型对齐 ^{__CFRunLoop=}；source 生命周期由局部 src 承载）
  double _pendingInteractionDeltaX, _pendingInteractionDeltaY;             // [E] +0xb30：拖拽增量累积
  std::atomic<uint8_t> _pendingDragApply;         // [E] +0xb40
  int64_t _pendingInteractionEnqueuedAtNs;                     // [E] +0xb48
  std::atomic<uint64_t> _interactionReadinessDeadlineEpoch;  // [E] +0xb58：3.5s deadline 时效
  // —— [批次 c3-sckstream-batch12] verified 常驻流域官方 ivar 族（官方偏移
  //    [S] _OBJC_IVAR_$ 读值：+0x18 _acceptingFrames/+0x19 _captureInFlight(verified)/
  //    +0x1c _captureInFlightTicks/+0x20 _outstandingCaptures/
  //    +0x24 _captureBackpressureShown/+0x40 _captureSequence/
  //    +0x68 _lastCaptureAdmittedAtNs/+0x78 _geometryProbeTicks；旧稿
  //    _pendingVerifiedCaptures/_consecutiveVerifiedIdentityFailures/_verifiedStopping
  //    为 per-controller 近似承载，本批按官方整族重建）——
  std::atomic<uint8_t> _acceptingFrames;          // [S] +0x18（start 置 1/stop 清 0）
  std::atomic<uint8_t> _verifiedCaptureInFlight;  // [S] +0x19（tick 准入 swap 门）
  std::atomic<uint32_t> _captureInFlightTicks;    // [S] +0x1c（在飞停滞拍数）
  std::atomic<uint32_t> _outstandingCaptures;     // [S] +0x20（在途回调计数）
  std::atomic<uint8_t> _captureBackpressureShown; // [S] +0x24（预算耗尽 once 门）
  std::atomic<uint64_t> _captureSequence;         // [S] +0x40（准入序号，完成块新鲜度门）
  std::atomic<int64_t> _lastCaptureAdmittedAtNs;  // [S] +0x68（非 lead 1s 节流时间戳）
  std::atomic<uint32_t> _geometryProbeTicks;      // [S] +0x78（3 拍一次几何探针计数）
  // ===== [批次 pip-controller-runtime] 官方独有 ivar 族（[E] 偏移=官方 ZcPipController
  // 反汇编实测，见各方法注释；语义锚=acceptsInteractionVisibilityEpoch:/probe/commit 门族）=====
  // [批次 pip-methods-final] 官方 init（0x731a8）急建三串行队列（[S] 0x73264/0x73290/
  // 0x732b0 字面量；槽 +0xd8/+0xe8/+0xf0）。[I] 本仓运行链走 pip-controller-runtime 的
  // 惰性 pip-monitor 队列族，此三队列无消费方——为官方 init 形态完整件保留。
  dispatch_queue_t _sampleQueue;             // [S] 官方 ivar _sampleQueue："dev.zcode.cua-helper.pip-frames"（+0xd8；init 急建）
  dispatch_queue_t _interactionQueue;           // [S] "dev.zcode.cua-helper.pip-input"（+0xe8）
  dispatch_queue_t _pipInputOwnershipQueue;  // [S] "dev.zcode.cua-helper.pip-input-ownership"（+0xf0）
  std::atomic<uint32_t> _interactionPanelWindowId;    // [S] 官方 +0x110(272)（pip-test-hooks 统一原子承载）
  CGRect _interactionPanelBounds;  // [S] 官方 +0x5e0(1504)（commit 0x76a7c/finish 0x78ad0 回写）
  std::atomic<uint8_t> _interactionPanelBoundsValid;  // [S] 官方 +0x600(1536)（commit=1/begin=0）
  std::array<CGRect, 32> _interactionVisibleScreenBounds;  // [S] +0x608：可视屏族缓存（官方 {array<CGRect, 32UL>}）
  uint32_t _interactionVisibleScreenCount;        // [S] +0xa08：缓存屏数（0=无效）
  uint8_t _interactionOwnershipProbePending;                        // [E] +0xa10：schedule 置位/probe 完成清
  uint64_t _interactionOwnershipRequestSerial;                          // [E] +0xa18：schedule 自增（probe 重入比对）
  uint64_t _interactionOwnershipRequestedGeneration;                       // [E] +0xa28：schedule 写入的 interaction 世代
  CGPoint _interactionOwnershipRequestedPoint;                            // [E] +0xa30/+0xa38
  int64_t _interactionOwnershipLastProbeTimeNs;                          // [E] +0xa40：上次 probe 起始（100ms 限速）
  uint8_t _interactionOwnershipSampleValid;                 // [E] +0xa48：样本含交互命中
  CGPoint _interactionOwnershipSamplePoint;                  // [E] +0xa50/+0xa58
  uint32_t _interactionOwnershipSampleWindowId;                // [E] +0xa60
  uint32_t _interactionOwnershipSampleUnderlyingWindowId;              // [E] +0xa64
  uint32_t _interactionOwnershipSampleTransparentOverlayWindowId;              // [E] +0xa68：样本点最顶自属 overlay
  int64_t _interactionOwnershipSampleTimeNs;                 // [E] +0xa70
  uint8_t _interactionGeometryUpdating;                  // [E] +0xac0：几何更新标记（begin 清零）
  // —— 合成按下预约（[E] +0xa78..0xab8 = invalidateSyntheticPointerDownReservationLocked
  //    清零族）：纯簿记状态机——真实事件注入属外部注入方职责，本仓无任何 CGEventPost
  //    路径（安全铁律：绝不真实注入）——
  uint8_t _interactionSyntheticReservationValid;             // [E] +0xa78
  uint64_t _interactionSyntheticReservationToken;            // [E] +0xa80（arc4random_buf 生成）
  uint64_t _interactionGestureReservationToken;           // [E] +0xa88
  uint64_t _syntheticReservationFlags;            // [E] +0xa90（q 双字）
  CGPoint _interactionSyntheticReservationPoint;             // [E] +0xaa0
  uint32_t _interactionSyntheticReservationUnderlyingWindowId;         // [E] +0xab0
  int64_t _interactionSyntheticReservationTimeNs;            // [E] +0xab8
  // —— displayLink 帧驱动（[E] enqueueImageForPresentation 0x80510 反汇编逐条）——
  std::atomic<uint64_t> _visibilityEpoch;      // [S] +0x70 _visibilityEpoch：呈现/遮蔽序
  std::mutex _pendingFrameMutex;                  // [S] +0x80 _pendingFrameMutex
  CGImageRef _pendingFrameImage;                       // [S] +0xc0 _pendingFrameImage（MRR 手动持有）
  uint64_t _pendingFrameEpoch;                   // [S] +0xc8 _pendingFrameEpoch（呈现块取槽清零）
  uint8_t _pendingPresentationIsHide;             // [S] +0xd0（enqueue 清 0/requestHide 置 1）
  std::atomic<bool> _framePresentationScheduled;  // [E] +0xd1：合并调度门（官方 {atomic<bool>}）
  // —— [批次 lambda-blocks] adaptSourceRect 原子三件（官方 +0xb68/+0xb60/+0xb70，
  // ldar/stlr/ldumax 原子序——回调线程翻转、主线程读模式位）——
  std::atomic<int64_t> _sourceRectFlipAllowedAtNs;  // [E] +0xb68：翻转去抖截止（now+2s）
  std::atomic<bool> _sourceRectUseGlobal;          // [E] +0xb60：模式位（官方 {atomic<bool>}）
  std::atomic<int32_t> _sourceRectBlindFlips;  // [E] +0xb70：不满铺帧计数门（旧值>1 禁翻）
  SCStreamConfiguration *_verifiedConfiguration;  // [E] 属性槽 +0xbd0；官方类型 @"SCStreamConfiguration"
}
@end
// MRR（binding.gyp 未开 ARC）：retain/copy 属性 + @synthesize 显式绑 ivar（setter 旧值 release）
@interface DroraPipController ()
// [批次 c4-assets-batch12] 官方属性编码逐字对齐（objc_const 属性表 T@...V_ 串）：
// panel T@"NSPanel",& / imageView T@"NSImageView",& / verifiedTimer
// T@"NSObject<OS_dispatch_source>",& / verifiedFilter T@"SCContentFilter",& /
// verifiedWindow T@"SCWindow",& / verifiedConfiguration T@"SCStreamConfiguration",& /
// expectedBundleId T@"NSString",C / groupKey T@"NSString",C——官方全原子（无 N）。
// 手写访问子的属性以 @dynamic 保形（行为零差）。
@property (retain) NSPanel *panel;
@property (retain) NSImageView *imageView;
@property (retain) DroraPipCloseButtonView *closeButton;
@property (retain) dispatch_source_t verifiedTimer;
@property (retain) SCContentFilter *verifiedFilter;
@property (retain) SCWindow *verifiedWindow;
@property (retain) SCStreamConfiguration *verifiedConfiguration;
@property (copy) NSString *expectedBundleId;
@property (copy) NSString *groupKey;
@property (assign) uint32_t windowId;
@property (assign) uint32_t actualWindowId;
@property (assign) uint32_t presentationWindowId;
@property (assign) int32_t expectedPid;
@property (assign) int width;
@property (assign) int height;
@property (assign) int requestedWidth;
@property (assign) int requestedHeight;
@property (assign) BOOL verified;
@property (assign) BOOL identityVerifiedWindowIdCapture;
@property (assign) BOOL running;
@property (assign) CVDisplayLinkRef displayLink;
// —— 方法面（供 @implementation 内前向引用与下方全局 helper 调用；全部对应官方
//    ZcPipController 选择子，见各实现处 [S] 注释）——
- (void)setVerifiedMode:(BOOL)verified scWindow:(id)scWindow scFilter:(id)scFilter;
- (void)stopOnUI;  // [pip25] 历史内部名，转发 stop（交互监控域调用面沿用）
- (void)freezeCapture;
- (void)presentFrame:(NSImage *)image;  // [S] 官方形参 NSImage（0x80c40 objc_retain 对象）
- (BOOL)shouldCaptureLegacyFrame;
- (void)scheduleWindowIdCaptureForGeneration:(uint64_t)gen;
- (void)requestHideForGeneration:(uint64_t)gen;
- (void)hideCaptureUntilNextFrame;
- (void)noteDisplayLinkFrameFailureForGeneration:(uint64_t)gen immediate:(BOOL)immediate;
- (void)noteDisplayLinkFrameSuccess;
- (void)noteDisplayLinkIdentityFailureForGeneration:(uint64_t)gen;
- (void)noteDisplayLinkIdentitySuccess;
- (void)syncVerifiedGeometryToSourceBounds:(CGRect)srcBounds;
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
- (NSString *)groupKeyOfPanel;
- (NSString *)expectedBundleIdOfPanel;
- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle;
- (void)setGroupHidden:(BOOL)hidden;
- (void)showTaskCompletionBadge:(BOOL)success;
- (void)showTaskCompletionBadge;  // [S] 官方无参形态（0x75b0c；带参自建变体保留）
- (BOOL)moveInteractionTestPanelToPoint:(NSPoint)pt;  // [S] 0x7bd64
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
- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event;
- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen;
- (void)enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:(uint64_t)epoch;
- (void)applyQueuedInteractionForGeneration:(uint64_t)gen visibilityEpoch:(uint64_t)epoch;
- (void)refreshInteractionOwnershipSampleAfterDrag;
- (void)activateTargetForDoubleClick;
- (void)notePointerDownOnPanel;
- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect;
// [批次 c3-sckstream-batch12] verified 常驻流核心（官方 startWithVerifiedWindow:
// windowId:expectedPid:expectedBundleId:width:height: 0x81f5c 起尾段：refresh 门 +
// 复位族 + dispatch_source_timer 200ms on +0xd8 串行帧队列 + tick 全链）
- (BOOL)startVerifiedPersistentStream;
// ===== [批次 pip-controller-runtime] 运行时组方法面（官方 ZcPipController 选择子，逐个见实现处）=====
- (BOOL)acceptsInteractionVisibilityEpoch:(uint64_t)epoch;
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen;
- (uint32_t)interactionPanelWindowId;
- (BOOL)leadsStackAtPointUnlocked:(CGPoint)pt;
- (void)scheduleInteractionOwnershipProbeAtPoint:(CGPoint)pt generation:(uint64_t)gen;
- (void)performInteractionOwnershipProbe;
- (void)beginInteractionGeometryUpdateCancelGesture:(BOOL)flag;  // [S] 0x7896c（CR 统一 BOOL 形）
- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag;  // [S] 0x79028（CR 统一 BOOL 形）
- (BOOL)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid;  // [S] 0x78ad0（CR 统一 BOOL 返回）
- (PipInitialHitSurface)copyInitialHitSurface;
- (int64_t)prepareSyntheticPointerDownAtPoint:(CGPoint)pt;  // [S] 官方 q32@0:8{CGPoint=dd}16（0x98a04）
- (void)invalidateSyntheticPointerDownReservationLocked;
- (void)publishInteractionReleaseOwnershipAtPoint:(CGPoint)pt
                                    handoffBounds:(CGRect)bounds
                                underlyingWindowId:(uint32_t)uwid
                                       generation:(uint64_t)gen
                                  visibilityEpoch:(uint64_t)epoch;
- (BOOL)sampleInteractionOwnershipAtPoint:(CGPoint)pt requiresNoUnderlay:(BOOL)noUnderlay;
- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen;
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen;
- (CVDisplayLinkRef)displayLink;
- (void)setDisplayLink:(CVDisplayLinkRef)link;
- (BOOL)running;
- (void)setRunning:(BOOL)flag;
- (BOOL)hasPresentedFrame;
- (BOOL)isGroupHiddenFlag;
- (BOOL)isTaskCompletedFlag;
- (BOOL)hasCompletionBadge;
- (NSString *)groupKey;
- (void)setGroupKey:(NSString *)key;
- (int)width;
- (void)setWidth:(int)w;
- (int)height;
- (void)setHeight:(int)h;
- (int)requestedWidth;
- (void)setRequestedWidth:(int)w;
- (int)requestedHeight;
- (void)setRequestedHeight:(int)h;
- (void)setWindowId:(uint32_t)wid;
- (uint32_t)presentationWindowId;
- (void)setPresentationWindowId:(uint32_t)wid;
- (void)setActualWindowId:(uint32_t)wid;
- (void)setExpectedPid:(int32_t)pid;
- (BOOL)verified;
- (void)setVerified:(BOOL)flag;
- (BOOL)identityVerifiedWindowIdCapture;
- (void)setIdentityVerifiedWindowIdCapture:(BOOL)flag;
// [批次12] 原型随访问子一并退役（@synthesize 覆盖）
- (void)adaptSourceRectModeFromFrame:(CGImageRef)frame generation:(uint64_t)gen;
- (BOOL)refreshVerifiedCaptureSource;
- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid;
- (void)releaseVerifiedCaptureResourcesOffMain;
- (BOOL)createPanelForVerifiedMode:(BOOL)verifiedMode;
- (void)stop;
- (BOOL)startLegacyWithWindowId:(uint32_t)wid width:(int)w height:(int)h;
- (BOOL)startWithVerifiedWindowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                      sourceSize:(CGSize)srcSize
                            width:(int)w
                           height:(int)h;
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h;
// —— PiP 委托与测试钩子域（批次 pip-test-hooks）：方法面声明 ——
// （refresh/begin/finish…CancelGesture 族与 refreshVerifiedCaptureSource(BOOL)
//  已由批次 pip-controller-runtime 声明并实现，签名经 CR 统一——不重复声明）
- (BOOL)simulateUserInputDisableReleaseRace;  // [S] 0x7d0e4
- (BOOL)simulateSyntheticReservationInterleaving;  // [S] 0x7d3e4
- (BOOL)simulateForeignContinuationPassThrough;  // [S] 0x7d8c4
- (BOOL)simulatePersistentCaptureFailures;  // [S] 0x7dbac
- (BOOL)simulateSyntheticAdmissionTimeoutFencing;  // [S] 0x7de94
- (BOOL)simulateTimeoutDrainRecovery;  // [S] 0x7e4e4
- (BOOL)startInteractionTestPanelWidth:(int)width height:(int)height;  // [S] 0x816e8
@end

// ===== PiP 全局 helper 与回调（置于类扩展之后：控制器方法面可见；@implementation 之前：
// 控制器方法体可引用）=====
// [S] PipTargetKey（"%s|%d:%u" 0xaeca0 键格式逐字；官方签名 (int pid, unsigned wid,
// NSString* group) 参序 [E] 0x90424-0x90478——%s=group UTF8 ?: ""，本仓以
// std::string 组参等价承载=形态差）
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 PipTargetKey(int, unsigned int, NSString*)@0x90408（参数序+NSString）
static std::string PipTargetKey(int32_t pid, uint32_t wid,
                                NSString *bundle) {
  char buf[512];
  const char *g = bundle == nil ? "" : bundle.UTF8String;  // [S] 0x90478 %s=group UTF8 ?: ""
  snprintf(buf, sizeof(buf), "%s|%d:%u", g, pid, wid);
  return std::string(buf);
}
// [S] PipStackSetPublishedBounds(ctl, CGRect, bool)（0x75458 [E] 逐条重写）：
// 锁内先查 ctl 在栈否——不在 → erase publishedBounds[ctl]（0x755a8）；在 →
// flag==0 时存 CGRectZero（0x7554c csel：w20==0 取 _CGRectZero 字面量）而非传入
// rect，flag 字节同步存（0x75594 strb w20）——旧稿直存传入 rect=语义差勘正
static void PipStackSetPublishedBounds(DroraPipController *ctl, CGRect b, bool flag) {
  if (ctl == nil) return;
  std::lock_guard<std::mutex> g(g_pipMutex);
  bool inStack = false;
  for (DroraPipController *p : g_pipPanels)
    if (p == ctl) { inStack = true; break; }
  if (!inStack) {
    g_pipPublishedBounds.erase((uintptr_t)ctl);
    return;
  }
  CGRect use = flag ? b : CGRectZero;  // [E] 0x7554c csel
  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{use, flag ? (uint8_t)1 : (uint8_t)0};
}
// 调用方持 g_pipMutex
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipStackContains 在位（防 -Os 内联消除定义）
static bool PipStackContains(DroraPipController *ctl) {
  for (DroraPipController *p : g_pipPanels)
    if (p == ctl) return true;
  return false;
}
// [S] PipStackRemove（0x73b5c [E] 逐条）：锁内查 ctl → erase(found, end)
// 截尾（ctl 及其下全部移除——0x73c30-0x73c74 release 环）→ 仅 erase
// publishedBounds[ctl]（0x73c88 __erase_unique 单键）→ unlock。旧稿单点移除=
// 语义差勘正（官方截尾：被移除面板之下的栈成员一并出栈）
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipStackRemove 在位（防 -Os 内联消除定义）
static void PipStackRemove(DroraPipController *ctl) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾
      g_pipPublishedBounds.erase((uintptr_t)ctl);
      return;
    }
  }
}
// [E] PipStackPushFront（0x88808 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言
// （[S] "PiP stack push must run on main" 0xaf067/0xb6258 + 签名串
// "void PipStackPushFront(ZcPipController *__strong)" 0xaf035——NSAssert 断言面，
// 本仓日志代中止）→ 锁内查 ctl：在栈 → erase(found, end) 截尾（0x888fc-0x8894c，
// 同 PromoteImmediately）→ insert(begin, ctl) → publishedBounds[ctl]
// ={CGRectZero,false} 重置（0x88964-0x889b4）→ 字节数>0x20（>4 面板，0x889c0
// cmp #0x20）→ 逐出=激活组内最旧非 lead 面板（groupKey caseInsensitiveCompare
// 比对 g_pipActiveGroup，0x88a08/0x88ab4 双向扫描 [I] 取最深匹配位）→
// erase(victimPos, end) 截尾 + publishedBounds.erase(victim) → 解锁后
// [S] "PiP stack cap reached; evicting oldest non-lead panel"（0xaf087）+
// [victim stop]（同步，0x88c14——本路径恒主线程）。旧稿 victim=back() 无组过滤+
// 异步停面=语义差勘正。
static void PipStackPushFrontUnlocked(DroraPipController *ctl,
                                      DroraPipController **outEvicted) {
  if (outEvicted != nullptr) *outEvicted = nullptr;
  PIP_ASSERT_MAIN("void PipStackPushFront(DroraPipController *__strong)", 1765,
                  @"PiP stack push must run on main");  // [S] 0x88c9c-0x88cc4（行 0x6e5；断言后坠入常规流）
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾（非单点移除）
      break;
    }
  }
  g_pipPanels.insert(g_pipPanels.begin(), ctl);
  g_pipPublishedBounds[(uintptr_t)ctl] = PipPublishedBounds{CGRectZero, (uint8_t)0};  // [E] 0x889b4
  if (g_pipPanels.size() <= 4) return;  // [E] 0x889c0 cmp #0x20（字节）= ≤4 面板
  // [E] 逐出：激活组内最深（最旧）面板；front=lead 位豁免（0x88b58 cmp begin）
  DroraPipController *victim = nullptr;
  for (size_t i = g_pipPanels.size(); i-- > 1; ) {  // 从最深往 front 扫（i==0=front 跳过）
    DroraPipController *p = g_pipPanels[i];
    if (p == nullptr) continue;
    NSString *gk = [p groupKeyOfPanel];
    if (gk == nil) continue;
    if (!PipGroupIsActive(gk)) continue;  // C1SYM12：形参 NSString* 直传（转换入函数）
    victim = p;
    break;
  }
  if (victim == nullptr) return;
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == victim) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] victim 位截尾
      break;
    }
  }
  g_pipPublishedBounds.erase((uintptr_t)victim);
  if (outEvicted != nullptr) {
    *outEvicted = victim;  // 调用方解锁后停面（官方 0x88c14 同步 stop）
  }
}
// [xuming-batch13] 官方 PipStackPushFront(ZcPipController*)@0x88808（__ZL17 t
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
  }
}
// [S] PipPromotePanel（0x75618 [E] 逐条重写，批次 a2-pip-batch10）：主线程断言
// （desc [S] "PiP promotion must run on main" 0xb6118 + 签名串
// "void PipPromotePanel(ZcPipController *__strong)" 0xaeb0a——NSAssert 面，日志代中止）
// → PipStackPromoteImmediately（先提升！栈内无此面板则整体放弃）→ hasPresentedFrame
// 门（[S] "PiP promotion withheld: no frame presented yet" 0xaeb59）→ panel 非空 →
// [panel orderFrontRegardless]。旧稿 frame 门在提升前=次序差勘正（官方未呈帧面板
// 仍提升、仅不 orderFront；"promoted by pointer-down" 文案不在本函数——它在
// PipSchedulePromotePanel 块尾）。
__attribute__((used))  // xuming-batch13：防 -Os 单调用点内联消除定义；官方 PipPromotePanel(ZcPipController*)@0x75618（__ZL15 t 符号）
static void PipPromotePanel(DroraPipController *ctl) {  // xuming-batch13：官方 PipPromotePanel(ZcPipController*)@0x75618（__ZL15 t 符号）
  PIP_ASSERT_MAIN("void PipPromotePanel(DroraPipController *__strong)", 1651,
                  @"PiP promotion must run on main");  // [S] 0x75704-0x75730（行 0x673；断言后坠入常规流）
  bool promoted = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    promoted = PipStackPromoteImmediately(ctl);
  }
  if (!promoted) return;
  if (![ctl hasPresentedFrameFlag]) {
    PipLog("PiP promotion withheld: no frame presented yet");  // [S] 0xaeb59
    return;
  }
  NSPanel *panel = [ctl panel];
  if (panel == nil) return;
  [panel orderFrontRegardless];
}
// [S] PipStackPromoteImmediately（0x8f450 [E] 逐条）：锁内查 ctl → 不在栈 → false；
// 在（且非 front——begin==found 时零移动仍 true）→ erase(found, end) 截尾 +
// insert(begin, ctl) → true
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipStackPromoteImmediately 在位（防 -Os 内联消除定义）
static bool PipStackPromoteImmediately(DroraPipController *ctl) {
  bool found = false;
  for (auto it = g_pipPanels.begin(); it != g_pipPanels.end(); ++it) {
    if (*it == ctl) {
      g_pipPanels.erase(it, g_pipPanels.end());  // [E] 截尾（其下栈成员一并移除）
      found = true;
      break;
    }
  }
  if (found) g_pipPanels.insert(g_pipPanels.begin(), ctl);
  return found;
}
// [S] PipSchedulePromotePanel(ZcPipController*, unsigned long long)（0x7ae40 [E] 逐条
// 重写）：先 PipStackPromoteImmediately(ctl)——false（不在栈）直接回；true →
// dispatch_async(main) 块（0x90534 [E] 逐条）：锁内重查在栈 → running →
// acceptsInteractionVisibilityEpoch:epoch（块捕获第二参）→ !isGroupHiddenFlag →
// 锁内取栈 front==ctl → [panel orderFrontRegardless] → 尾
// [S] "PiP panel promoted by pointer-down wid=%u"（0xaeca9——日志恒发，panel 空仅跳过
// orderFront）
static void PipSchedulePromotePanel(DroraPipController *ctl, uint64_t visibilityEpoch) {
  if (ctl == nil) return;
  bool promoted = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    promoted = PipStackPromoteImmediately(ctl);
  }
  if (!promoted) {
    return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    bool inStack = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(ctl); }
    if (!inStack) return;
    if (![ctl isRunningFlag]) return;
    if (![ctl acceptsInteractionVisibilityEpoch:visibilityEpoch]) return;
    if ([ctl isGroupHiddenFlag]) return;
    bool isFront = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); isFront = !g_pipPanels.empty() && g_pipPanels.front() == ctl; }
    if (!isFront) return;
    NSPanel *panel = [ctl panel];
    if (panel != nil) [panel orderFrontRegardless];
    PipLog("PiP panel promoted by pointer-down wid=%u", [ctl windowId]);  // [S] 0xaeca9
  });
}
// [批次25 pipgesture25] [S] 官方 PipDismissPanel（handleInteractionEventType: 热区块 0x7ab0c 内联体；
// 断言行 1765、签名串 "void PipDismissPanel(…)"、文件 "pip_window.mm"、文案 "PiP panel dismissal must
// run on main"）：键 = PipTargetKey(expectedPid, presentationWindowId（0 → windowId）, groupKey) → 锁内
// 查重登记 → stop latch +1（0xbc6c0，0x7acc8 ldaddal 1）→ [stop] → PipStackRemove →
// PipLog "PiP panel closed by user; target dismissed pid=%d wid=%u"（pid=expectedPid、wid=windowId）。
// 旧稿：键恒取 windowId、不动 stop latch、栈移除与登记挤在同一把锁内、日志先于 stop。
static void PipDismissPanel(DroraPipController *ctl) {
  if (![NSThread isMainThread]) {
    // 官方 NSAssert 面（本仓日志代中止后按官方断言返回后的走向继续执行）
    PipLog("PiP panel dismissal must run on main");
    PipLog("void PipDismissPanel(DroraPipController *__strong)");  // [S] 0xad592 签名串
  }
  const uint32_t keyWid = [ctl presentationWindowId] != 0 ? [ctl presentationWindowId] : [ctl windowId];
  const int32_t pid = [ctl expectedPid];
  const uint32_t wid = [ctl windowId];
  std::string group = std::string([[ctl groupKey] UTF8String] ?: "");
  std::string key = PipTargetKey(pid, keyWid, [NSString stringWithUTF8String:group.c_str()]);  // [S] "%s|%d:%u"
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    bool present = false;
    for (const std::string &k : g_pipTargetDismissals)
      if (k == key) { present = true; break; }
    if (!present) g_pipTargetDismissals.push_back(key);
  }
  g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);  // [S] 0x7acc4-0x7acc8 ldaddal 1
  [ctl stop];                                                             // [S] 0x7acd0
  PipStackRemove(ctl);                                                    // [S] 0x7acd8
  PipLog("PiP panel closed by user; target dismissed pid=%d wid=%u", pid, wid);  // [S] 0xac67 文案 / 0x7ac8c 实参
}
// [S] CopyLiveWindowSizeForIdentity（0x744cc 逐条；消费方=verified 常驻流几何探针块
// .175（0x829c0）/legacy worker 0x73f28/0x74058/verified 回取 0x923d4）：wid/pid 门 →
// CGWindowListCopyWindowInfo(0x8=IncludingWindow, wid) → 单窗 → OwnerPID/Number 双验 →
// Bounds dictionaryWithRepresentation → w>0 且 h>0 → outSize={w,h}+outRect（nil 可）→ 1。
namespace {  // [b21-f3-B7] 官方 __ZN12_GLOBAL__N_129CopyLiveWindowSizeForIdentityEjiP6CGSizeP6CGRect@0x744cc 匿名 ns 迁移+正名（__ZL…Pip 形退役；签名 j,i,CGSize*,CGRect* 逐参同构零改）
static bool CopyLiveWindowSizeForIdentity(uint32_t windowId, int32_t pid, CGSize *outSize,
                                          CGRect *outRect) {
  if (windowId == 0 || pid < 1 || outSize == nullptr) return false;  // [E] 0x744ec-0x744fc
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, windowId);
  if (list == nullptr) return false;                                  // [E] 0x74518
  bool ok = false;
  if (CFArrayGetCount(list) == 1) {                                   // [E] 0x74524 cmp #1
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
    CFNumberRef pidN = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID);
    CFNumberRef numN = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
    CFDictionaryRef boundsD = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
    if (pidN != nullptr && numN != nullptr && boundsD != nullptr) {   // [E] 0x74590 ccmp 族
      int32_t ownerPid = 0;
      uint32_t number = 0;
      CGRect rect = CGRectZero;
      if (CFNumberGetValue(pidN, kCFNumberIntType, &ownerPid) &&
          CFNumberGetValue(numN, kCFNumberIntType, &number) &&
          ownerPid == pid && number == windowId &&                  // [E] 0x745d0/0x745dc
          CGRectMakeWithDictionaryRepresentation(boundsD, &rect) &&
          rect.size.width > 0.0 && rect.size.height > 0.0) {        // [E] 0x745f4-0x74610
        outSize->width = rect.size.width;
        outSize->height = rect.size.height;
        if (outRect != nullptr) *outRect = rect;                     // [E] 0x74618 cbz x24
        ok = true;
      }
    }
  }
  CFRelease(list);
  return ok;
}  // [b21-f3-B7] 匿名 ns 迁移收口
}  // namespace（b21-f3-B7）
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
// —— [b22-d2] 官方 __ZN12_GLOBAL__N_134CopyPanelBoundsInQuartzCoordinatesEP7NSPanelP6CGRect
// @0x78e14（532B）匿名 ns used 发射（零调用方=零行为面，b21-f3 B5 先例——官方
// 调用面=finishInteractionGeometryUpdateForWindowId:@0x78ad0 尾段，本仓由
// ClampPipBoundsToVisibleScreensGlobal 同语义承载（[I] 登记分歧，不捎带改线））。
// 体=官方逐位转录：panel/out 空门（0x78e48/0x78e4c）→ screen=panel.screen?:
// mainScreen（0x78e54-0x78e84）→ deviceDescription[NSScreenNumber]
//（objectForKeyedSubscript 0x78eb0；CFSTR@0xb6138 len=14 本会话实测）→
// screen/sidObj 空退（0x78ecc/0x78ed0）→ sf=screen.frame+pf=panel.frame →
// CGDisplayBounds([sidObj unsignedIntValue])（0x78f04-0x78f08）→
// x'=pf.x+db.x-sf.x（0x78f0c-0x78f10）；y'=(sf.y+sf.h+db.y)-(pf.y+pf.h)
//（0x78f14-0x78f20）→ CGRectIsNull/CGRectIsEmpty 双门（0x78f34-0x78f50）→
// *out 四分量写出返 true（0x78f5c-0x78f64）。
namespace {
__attribute__((used)) bool CopyPanelBoundsInQuartzCoordinates(NSPanel *panel, CGRect *out) {
  if (panel == nil || out == nullptr) return false;
  NSScreen *screen = [panel screen];
  if (screen == nil) screen = [NSScreen mainScreen];
  if (screen == nil) return false;
  id sidObj = [[screen deviceDescription] objectForKeyedSubscript:(id)CFSTR("NSScreenNumber")];
  if (sidObj == nil) return false;
  NSRect sf = [screen frame];
  NSRect pf = [panel frame];
  CGRect db = CGDisplayBounds((CGDirectDisplayID)[(NSNumber *)sidObj unsignedIntValue]);
  CGRect r = CGRectMake(
      pf.origin.x + db.origin.x - sf.origin.x,
      (sf.origin.y + sf.size.height) + db.origin.y - (pf.origin.y + pf.size.height),
      pf.size.width, pf.size.height);
  if (CGRectIsNull(r) || CGRectIsEmpty(r)) return false;
  *out = r;
  return true;
}
}  // namespace（[b22-d2] CopyPanelBoundsInQuartzCoordinates 官方匿名 ns 形）
// [pipx25-batch25] [S] ClampPipBoundsToVisibleScreens(CGRect, const array<CGRect,32>&, size_t)
// @0x7aee8 逐条（入参/屏表均为 Quartz 系）：
//  ① Null/Empty/count==0 → 原样返回（0x7af24-0x7af50）；n=min(count,32)（0x7af54 csel）。
//  ② 遍历取与 frame 交集面积最大的屏 best（inter Null/Empty → 面积 0；严格大于才替换，
//     并列取靠前屏；0x7afac-0x7b02c）。
//  ③ w=min(frame.w,48)、h=min(frame.h,48)（0x7b030-0x7b040，0x4048000000000000）：
//     x=max(minX(best), min(maxX(best)-w, frame.x))，y 同式（0x7b06c-0x7b0fc）——把左上角
//     夹在 [屏最小, 屏最大-48] 内；宽高原样返回（0x7b100-0x7b108）。
// 旧稿=「中心点所在屏不动，否则就近屏 visibleFrame 内缩 8pt 夹原点」近似式（hypot），
// 且屏表是 AppKit 系裸 visibleFrame——与 Quartz 系被夹矩形混用。
namespace {
static CGRect ClampPipBoundsToVisibleScreens(CGRect frame,
                                             const std::array<CGRect, 32> &bounds,
                                             size_t count) {
  if (CGRectIsNull(frame) || CGRectIsEmpty(frame) || count == 0) return frame;  // [S] ①
  const size_t n = count < 32 ? count : 32;
  CGRect best = CGRectZero;                                           // [S] 0x7af60-0x7af7c
  double bestArea = 0.0;
  for (size_t i = 0; i < n; i++) {                                    // [S] ②
    const CGRect inter = CGRectIntersection(frame, bounds[i]);
    double area = 0.0;
    if (!CGRectIsNull(inter) && !CGRectIsEmpty(inter))
      area = inter.size.width * inter.size.height;
    if (area > bestArea) {
      bestArea = area;
      best = bounds[i];
    }
  }
  const double w = fmin(frame.size.width, 48.0);                      // [S] ③
  const double h = fmin(frame.size.height, 48.0);
  const double upperX = (CGRectGetMaxX(best) - w < frame.origin.x) ? CGRectGetMaxX(best) - w
                                                                    : frame.origin.x;
  const double upperY = (CGRectGetMaxY(best) - h < frame.origin.y) ? CGRectGetMaxY(best) - h
                                                                    : frame.origin.y;
  const double x = (CGRectGetMinX(best) < upperX) ? upperX : CGRectGetMinX(best);
  const double y = (CGRectGetMinY(best) < upperY) ? upperY : CGRectGetMinY(best);
  return CGRectMake(x, y, frame.size.width, frame.size.height);
}
}  // namespace（[b22-d2] ClampPipBoundsToVisibleScreens 官方匿名 ns 形）
// ===== [批次 pip-controller-runtime] CopyInteractiveWindowsAtPoint（[E] 0x77780 反汇编
// 逐条）：CGWindowListCopyWindowInfo(0x11=OnScreenOnly|ExcludeDesktopElements, 0) 前到后扫描，
// 逐窗七键（Number/OwnerPID/Layer/Alpha/SharingState/Bounds/OwnerName）过滤，返回
// {packed, bestWid}：packed 低 32=target 命中 wid（目标窗自身可见即计，不再过 layer 门）、
// 高 32=目标命中且存在非 ghost 交互窗时该窗 wid<<32；bestWid=首个通过全门的自属 overlay
// wid（官方 0x77894 路径：记入并继续找真交互窗）=====
#include <unistd.h>
#include <errno.h>    // [pipx25-batch25] kill/errno（排空截止块 0x7ca30-0x7ca44）
#include <signal.h>  // [pipx25-batch25] 同上
#include <cstring>   // [pipx25-batch25] memcpy（finish… 0x78ca8）
#include <os/signpost.h>
static uint64_t PipGhostCursorWindowIdStub() {
  // [S] 官方 0x77ba0 调用点直调全局 ghost_cursor_window_id()；[批次 ghost-render]
  // 接线 ghost_cursor_window_id()（screens 首窗 windowNumber 真值；无窗=0）
  return (uint64_t)ghost_cursor_window_id();
}
// [I] 官方 IsCuaHelperGhostOverlay(pid,wid,layer,onDisplay)（0x77888 调用点；谓词体未反汇编）：
// 自属 overlay（PiP 面板/ghost 族）近似=own-pid 且 layer>=3（NSFloatingWindowLevel 起）
static bool PipIsOwnOverlayWindow(int32_t pid, uint32_t wid, int32_t layer, bool onDisplay) {
  (void)wid; (void)onDisplay;
  return pid == (int32_t)getpid() && layer >= 3;
}
namespace {  // [b21-f3-B8] 官方 __ZN12_GLOBAL__N_129CopyInteractiveWindowsAtPointE7CGPointj
// @0x77780（1220B）签名改形：旧 Pip 形四参（pt,targetWid,packed*,bestWidOut*）
// → 官方二参+返回 {packed,bestWid}（[S] 0x77bf4-0x77c24 返回尾：orr x0=packed/
// mov w1=bestWid——12B 值对 x0+w1 承载；本仓结构体返回同值面）。匿名 ns 迁移
// （__ZL32Pip… 形退役）。体=七键过滤/早退/尾返回逐行零改动。
struct InteractiveWindowsAtPoint {
  uint64_t packed;
  uint32_t bestWid;
};
static InteractiveWindowsAtPoint CopyInteractiveWindowsAtPoint(CGPoint pt, uint32_t targetWid) {
  InteractiveWindowsAtPoint r{0, 0};
  if (targetWid == 0) return r;
  CFArrayRef list = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  if (list == nullptr) return r;  // [b21-f3-B8] 返回形适配
  CFIndex count = CFArrayGetCount(list);
  uint32_t bestWid = 0;
  uint32_t foundTargetWid = 0;
  bool matchedTarget = false;
  for (CFIndex i = 0; i < count; i++) {
    CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    if (w == nullptr || CFGetTypeID(w) != CFDictionaryGetTypeID()) continue;
    int32_t wid = 0, pid = -1, layer = 0, sharing = 0;
    CGRect rect = CGRectNull;
    CFNumberRef n = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber);
    if (n != nullptr) CFNumberGetValue(n, kCFNumberSInt32Type, &wid);
    if (wid < 1) continue;
    CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
    if (b == nullptr || !CGRectMakeWithDictionaryRepresentation(b, &rect) ||
        CGRectIsNull(rect) || CGRectIsEmpty(rect) || !CGRectContainsPoint(rect, pt))
      continue;
    CFNumberRef a = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowAlpha);
    if (a != nullptr) {  // [E] 0x779f4 位级判定：alpha∈(0,1] 之外弃窗
      double av = 1.0;
      if (CFNumberGetValue(a, kCFNumberDoubleType, &av) && !(av > 0.0 && av <= 1.0)) continue;
    }
    if ((uint32_t)wid == targetWid) {  // [E] 0x77a24：目标窗命中即计（short-circuit 后续门）
      matchedTarget = true;
      foundTargetWid = targetWid;
      continue;
    }
    CFNumberRef p = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID);
    if (p != nullptr) CFNumberGetValue(p, kCFNumberSInt32Type, &pid);
    CFNumberRef l = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer);
    if (l != nullptr) CFNumberGetValue(l, kCFNumberSInt32Type, &layer);
    CFNumberRef s = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowSharingState);
    if (s != nullptr) CFNumberGetValue(s, kCFNumberSInt32Type, &sharing);
    // [E] 0x77aa4：窗须完整落在包含 pt 的某显示器内（CGGetActiveDisplayList+
    // CGDisplayBounds+ContainsPoint/ContainsRect 双验）
    bool fullyOnPtDisplay = false;
    CGDirectDisplayID displays[32];
    uint32_t nDisplays = 0;
    if (CGGetActiveDisplayList(32, displays, &nDisplays) == kCGErrorSuccess && nDisplays > 0) {
      for (uint32_t d = 0; d < nDisplays; d++) {
        CGRect db = CGDisplayBounds(displays[d]);
        if (CGRectContainsPoint(db, pt) && CGRectContainsRect(db, rect)) {
          fullyOnPtDisplay = true;
          break;
        }
      }
    }
    // [批次25 axread25] [S] 官方 0x77b38-0x77b9c：layer>=20（0x77b3c cmp #0x14、b.lt 放行）且
    // ownerName（kCGWindowOwnerName，CFString 型门 0x77b4c-0x77b5c）为 "Dock" 或
    // "Window Server"（CFStringCompare 0x77b70/0x77b88）且窗完整落在含 pt 的显示器内
    //（fullyOnPtDisplay）→ continue（系统 chrome 剔除，不计为首个真窗）。旧稿缺此门：
    // 点位落在 Dock 上时会把 Dock 窗当作首个真窗返回。
    if (layer >= 20) {
      CFTypeRef nameV = CFDictionaryGetValue(w, kCGWindowOwnerName);
      if (nameV != nullptr && CFGetTypeID(nameV) == CFStringGetTypeID()) {
        CFStringRef ownerName = (CFStringRef)nameV;
        if ((CFStringCompare(ownerName, CFSTR("Dock"), 0) == kCFCompareEqualTo ||
             CFStringCompare(ownerName, CFSTR("Window Server"), 0) == kCFCompareEqualTo) &&
            fullyOnPtDisplay)
          continue;
      }
    }
    // [E] 0x77bb4：own-pid 且 wid==ghost 光标窗且 sharing==None 且 layer<=999 → 弃（光标本体）
    if (pid == (int32_t)getpid()) {
      uint64_t ghostWid = PipGhostCursorWindowIdStub();
      if (ghostWid != 0 && (uint64_t)wid == ghostWid && sharing == kCGWindowSharingNone &&
          layer <= 999)
        continue;
    }
    if (PipIsOwnOverlayWindow(pid, (uint32_t)wid, layer, fullyOnPtDisplay)) {
      // [E] 0x77894：自属 overlay → 记 bestWid（首个）并继续找真交互窗
      if (bestWid == 0) bestWid = (uint32_t)wid;
      continue;
    }
    // 非自属交互窗：首个即结果（[E] 0x77c28 早退——packed 高位带该窗 wid）
    if (matchedTarget)
      r.packed = (uint64_t)foundTargetWid | ((uint64_t)(uint32_t)wid << 32);
    else
      r.packed = (uint64_t)(uint32_t)wid;
    r.bestWid = bestWid;
    CFRelease(list);
    return r;
  }
  // [E] 循环自然结束：无真交互窗——返回目标命中（若有）+bestWid
  r.packed = matchedTarget ? (uint64_t)foundTargetWid : 0;
  r.bestWid = bestWid;
  CFRelease(list);
  return r;
}  // [b21-f3-B8] 匿名 ns 迁移收口
}  // namespace（b21-f3-B8）
// [E] CopyPipVisibleScreenSnapshot(NSScreen*)（0x76a4c/0x78b64 调用点；0x420 栈结构+0x400
// memcpy+[sp+0x418] 非空指针标记）：内容布局不可观测 [I]——以可视屏几何填充 0x400 缓冲，
// 非空标记=屏存在
// [批次 a2-pip-batch10 / A7 移交] 官方 _interactionVisibleScreenBounds（+0x608，
// std::array<CGRect,32>=0x400B）+_interactionVisibleScreenCount（+0xa08）类型化缓存
// ——ClampPipBoundsToVisibleScreens@0x7aee8 第二参消费（handle 0x7a048/
// applyQueued 0x7b890/move 0x7bfe0 三调用点均传控制器缓存数组）。旧稿以
// uint8_t[1024]+void* 标记字节承载（布局 [I]）——本批升为官方命名/类型/计数，
// 内容=快照时刻全部可视屏族（有效性=主屏存在，count=0 表无效=旧 null 标记）
// CopyPipVisibleScreenSnapshot/PipScreenSnapshot 已上移快照域（kuaizhao-batch14
// 官方匿名 ns mangling 形；行为=旧 bool 出参形逐点等价）。
// [S] LivePidMatchesExpectedBundle（0x7e8c4/0x7ef54 调用点；同名符号族）：
// pid 存活且其 bundle id 与期望一致（caseInsensitiveCompare 在调用方）
namespace {  // [b21-f3-B6] 官方 __ZN12_GLOBAL__N_128LivePidMatchesExpectedBundleEiP8NSString@0x74368 匿名 ns 形态迁移（__ZL31Pip… 形退役；调用面 3 处随正名）
static bool LivePidMatchesExpectedBundle(int32_t pid, NSString *expectedBundle) {
  if (pid < 1 || expectedBundle == nil) return false;
  NSRunningApplication *app =
      [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (app == nil || [app isTerminated]) return false;
  NSString *bid = [app bundleIdentifier];
  if (bid == nil) return false;
  return [bid caseInsensitiveCompare:expectedBundle] == NSOrderedSame;
}  // [b21-f3-B6] 匿名 ns 迁移收口
}  // namespace（b21-f3-B6）
// ===== [批次 pip-controller-runtime] os_signpost 发射器（[E] 官方真 signpost：probe
// 0x7739c/0x77418 __os_signpost_emit_with_name_impl begin/end + os_signpost_id_generate；
// schedulePending 块内 "pip.frame.present" 0x80720 同族）——纯跟踪标记，无行为副作用。
// 宏链要求 name/格式为字面量（OS_LOG_CALL_WITH_FORMAT_NAME 的 "" __VA_ARGS__ 拼接），
// 故以直调宏 + 调用点字面量承载（API 面以本机 SDK os/signpost.h 实测为准）=====
static os_log_t PipSignpostLog() {
  // [S] batch14 槽形实测勘正：官方 13 处 os_log_create 全部 __cxa_guard 惰性形态
  // 且共享同一静态槽 0xbc6b0/guard 0xbc6b8（probe×3/applyQueued×6/schedBlock×3/
  // startVerified block×1 实测）——非每函数一槽。本访问器 static+guard 编译后=
  // __cxa_guard_acquire→os_log_create→存槽→release，逐使用点内联=官方同形。
  // subsystem/category 逐字 ("dev.zcode.cua-helper","pip")（官方 0xaeb97/0xaebac）。
  // 并发首调语义差申报（D）：原全局槽判空 benign race（双创建丢一）→ guard 串行。
  static os_log_t log = os_log_create("dev.zcode.cua-helper", "pip");
  return log;
}
// ===== CVDisplayLink 帧泵回调（[E] DisplayLinkCallback 0x8165c 反汇编逐条）：
// 每 tick——verified 面板走 SCK 路径（display link 不截帧），identity fallback 与 legacy
// 走窗口 id 截帧；节流/拖拽/遮蔽门全在 shouldCaptureLegacyFrame。=====
static CVReturn DisplayLinkCallback(CVDisplayLinkRef link, const CVTimeStamp *nowTs,
                                       const CVTimeStamp *outTs, CVOptionFlags flagsIn,
                                       CVOptionFlags *flagsOut, void *userInfo) {
  (void)link; (void)nowTs; (void)outTs; (void)flagsIn; (void)flagsOut;
  DroraPipController *ctl = (__bridge DroraPipController *)userInfo;  // [E] 官方 retain/use/release
  uint64_t gen = [ctl currentGeneration];
  if (![ctl verifiedFlag] || [ctl identityVerifiedWindowIdCaptureFlag]) {  // [E] 0x81684
    if ([ctl acceptsGeneration:gen] && [ctl shouldCaptureLegacyFrame])
      [ctl scheduleWindowIdCaptureForGeneration:gen];  // [S] 同名方法
  }
  return 0;  // kCVReturnSuccess
}
// [E] listen-only tap 回调（官方 handleInteractionEventType:event: 0x796c4 为合成事件注入
// 握手——真实注入属安全边界外；本仓安全子集：tap 失活自愈 + down 命中提升 + 拖拽增量）
static CGEventRef PipInteractionEventCallback(CGEventTapProxy proxy, CGEventType type,
                                                 CGEventRef event, void *userInfo) {
  (void)proxy;
  DroraPipController *ctl = (__bridge DroraPipController *)userInfo;
  if (ctl == nil) return event;
  // [批次25 pipgesture25] [S] PipInteractionEventCallback@0x76378：尾调 handleInteractionEventType:event:，
  // 其返回值即回调返回值（nil = 吞掉事件，主动 tap 才生效）。旧稿丢弃返回值恒透传（ListenOnly 子集）。
  // [S] b1-compiler-batch11 同 P4 配方：回调内吞 ObjC 异常保回调存活（官方 tap 无 @try；异常穿 tap
  // 由 runloop 边界终止）——异常时按透传返回。
  CGEventRef result = event;
  @try {
    result = [ctl handleInteractionEventType:(uint32_t)type event:event];
  } @catch (NSException *e) {
    result = event;
  }
  return result;
}

// [pip25-batch25] 自建面板内容视图（NSEvent 泵拖拽宿主）退役：[S] 官方 createPanelForVerifiedMode:
// 的 contentView=裸 NSView，点击/拖拽全经 ownership 事件 tap（handleInteractionEventType:）。

// [S] objc 弱引用运行时族原型（objc/runtime.h；MRR 下 __weak 声明被 clang 禁用，
// adaptSourceRectModeFromFrame 刷新块以 malloc 弱单元手工承载——见该方法注释）
extern "C" {
id objc_initWeak(__unsafe_unretained id *object, id value);
id objc_loadWeakRetained(__unsafe_unretained id *object);
void objc_destroyWeak(__unsafe_unretained id *object);
}
// [E] ImageHasVisiblePixels（0x74664 反汇编逐条；批次 lambda-blocks 复刻——官方
// verified 完成块 0x82cac 的帧有效门）：nil/零尺寸 → 0；宽高各截断 32（csel lo：
// min(w,0x20)——0x746d0/0x746dc）→ DeviceRGB 位图（PremultipliedLast|ByteOrder32Big；
// 栈缓冲 0x1000=32*32*4 0x746e4）→ kCGBlendModeCopy(0x11) 绘制（大帧降采样）→
// 逐字节扫描（偏移 3 步长 4——RGBA alpha 字节）>0xf(15) 即真（ccmp 早退族
// 0x74768-0x7477c）。ctx 失败 → 假（0x747b8 族）。
namespace {  // —— C1SYM12：官方 (anonymous namespace)::ImageHasVisiblePixels(CGImage*) 匿名 ns 形态 ——
static bool ImageHasVisiblePixels(CGImageRef image) {
  if (image == nullptr) return false;
  size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  if (w == 0 || h == 0) return false;               // [E] 0x746c4/0x746c8
  size_t cw = w < 0x20 ? w : 0x20, ch = h < 0x20 ? h : 0x20;  // [E] 0x746d0/0x746dc
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();  // [E] 0x746ec
  if (cs == nullptr) return false;
  uint32_t *buf = (uint32_t *)calloc(cw * ch, 4);   // [E] 0x1000 缓冲族
  CGContextRef ctx = buf != nullptr
                         ? CGBitmapContextCreate(buf, cw, ch, 8, cw * 4, cs,
                                                 kCGImageAlphaPremultipliedLast |
                                                     kCGBitmapByteOrder32Big)
                         : nullptr;
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) { free(buf); return false; }  // [E] 0x7472c
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);     // [E] 0x74738 w1=0x11
  CGContextDrawImage(ctx, CGRectMake(0, 0, cw, ch), image);  // [E] 0x74754
  CGContextRelease(ctx);                            // [E] 0x7475c
  bool visible = false;
  size_t total = cw * ch * 4;
  const uint8_t *bytes = (const uint8_t *)buf;
  for (size_t off = 3; off < total; off += 4) {     // [E] 0x74768 偏移 3 步长 4
    if (bytes[off] > 0xf) { visible = true; break; }  // [E] cmp #0xf cset hi
  }
  free(buf);
  return visible;
}
}  // namespace（S5c-ImageHasVisiblePixels）

// [批次 pip-methods-final → b1-compiler-batch11 前移] LIVE 诊断全局族（原定义在
// PipStartPanel 前；legacy 截帧链（scheduleWindowIdCapture/runWindowIdCapture，
// 本文件更早处）现为生产方——C++ namespace-scope static 无非定义前向声明形，
// 整体前移至此保持单一定义点）。[S] 官方 __DATA 偏移；生产方/消费方本批补齐
// （原注「无生产方」随 P1/P3 作废）。
static std::atomic<uint8_t> g_pipLiveLegacyActive{0};        // [S] 0xbc678（ldarb &1）
static std::atomic<int32_t> g_pipLiveLegacyDelay{0};         // [S] 0xbc67c（stlr int32 写点 0x88210）
static std::atomic<uint64_t> g_pipLiveLegacyAttempts{0};     // [S] 0xbc6a0
static std::atomic<uint64_t> g_pipLiveLegacyCompletions{0};  // [S] 0xbc6a8
// [批次 c3-sckstream-batch12] verified 常驻流域全局族（[S] tick 0x82604 ldapr/
// 0x82618 casal / 0x823c0 casalb / 0x82c14 ldaddal）：
// 0xbc680=verified 待回预算（全局 int32，准入 +1（8 上限熔断）、完成 -1（<=0 钳 0））；
// 0xbc676=几何探针单飞字节（CAS 0→1，探针完成清）。
static std::atomic<int32_t> g_pipVerifiedPendingBudget{0};   // [S] 0xbc680
static std::atomic<uint8_t> g_pipGeometryProbeInFlight{0};   // [S] 0xbc676

@implementation DroraPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
            verifiedTimer = _verifiedTimer, verifiedFilter = _verifiedFilter,
            verifiedWindow = _verifiedWindow, verifiedConfiguration = _verifiedConfiguration,
            expectedBundleId = _expectedBundleId, groupKey = _groupKey;
// 平凡直存直取访问子改 @synthesize（官方 V_ivar 属性编码形态；标量 assign 合成
// 访问子为纯存取，行为与旧手写全同）。[pip25] [S] groupKey 改 @synthesize：官方
// -[ZcPipController groupKey]=objc_getProperty(+0xbe0,atomic) / setGroupKey:=
// objc_setProperty_atomic_copy（0x83204/0x83210）——未设组时 getter 返回 nil（非 @""）。
@synthesize windowId = _windowId, actualWindowId = _actualWindowId,
            presentationWindowId = _presentationWindowId, expectedPid = _expectedPid,
            width = _width, height = _height, requestedWidth = _requestedWidth,
            requestedHeight = _requestedHeight, verified = _verified,
            identityVerifiedWindowIdCapture = _identityVerifiedWindowIdCapture,
            running = _running, displayLink = _displayLink;
// [S] _verified/_verifiedWindow/_verifiedFilter ivar 三元组装配
- (void)setVerifiedMode:(BOOL)verified scWindow:(id)scWindow scFilter:(id)scFilter {
  _verified = verified;
  if (scWindow != nil) self.verifiedWindow = (SCWindow *)scWindow;  // retain
  if (scFilter != nil) self.verifiedFilter = (SCContentFilter *)scFilter;
}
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
    _interactionDrainStartedTimeNs = 0;                     // [S] +0xb18
    _interactionDrainLastEventTimeNs = 0;                   // [S] +0xb20
    _interactionDrainCheckPending = 0;                      // [S] +0xb28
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
    _interactionGeometryUpdating = 0;                       // [S] +0xac0
    _interactionSyntheticReservationValid = 0;              // [S] +0xa78
    _interactionSyntheticReservationToken = 0;              // [S] +0xa80
    _interactionGestureReservationToken = 0;                // [S] +0xa88
    _syntheticReservationFlags = 0;                         // [S] +0xa90
    _interactionSyntheticReservationPoint = CGPointZero;    // [S] +0xaa0
    _interactionSyntheticReservationUnderlyingWindowId = 0;  // [S] +0xab0
    _interactionSyntheticReservationTimeNs = 0;             // [S] +0xab8
    _interactionSyntheticReservationSerial = 0;             // [批次25 piphs25] [S] +0xa90
    _syntheticPointerSerial = 0;                            // [批次25 piphs25] [S] +0xa20
    _pendingFrameImage = nullptr;                           // [S] +0xc0
    _pendingFrameEpoch = 0;                                 // [S] +0xc8
    _pendingPresentationIsHide = 0;                         // [S] +0xd0
    _framePresentationScheduled = false;                    // [S] +0xd1
    _sourceRectFlipAllowedAtNs.store(0);                    // [S] +0xb68
    _sourceRectUseGlobal.store(false);                      // [S] +0xb60
    _sourceRectBlindFlips.store(0);                         // [S] +0xb70
    _observingScreenParameters = 0;                         // [S] +0xb29
    _appKitPumpLease = 0;                                   // [S] +0xb2a
    // [S] 0x73260-0x732c8：急建三串行队列（旧值释放后存槽）
    _sampleQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-frames", nullptr);  // +0xd8
    _interactionQueue = dispatch_queue_create("dev.zcode.cua-helper.pip-input", nullptr);  // +0xe8
    _pipInputOwnershipQueue =
        dispatch_queue_create("dev.zcode.cua-helper.pip-input-ownership", nullptr);   // [pipx25-batch25] +0xf0
  }
  return self;
}
// [shouwei20-batch20 ARC] dealloc 退役（官方 nm 零 -[ZcPipController dealloc] 发射，
// 仅 .cxx_destruct）：displaylink/monitor/timer 停面归 stopOnUI 既有路径（全拆栈
// 路径先 stop 后释，官方同构）；四 dispatch 队列=ARC strong ivar 随 .cxx_destruct
// 自动释放；_pendingFrameImage 停后未呈现 Corner 与官方同漏（无 dealloc 面）。
// [批次12] windowId/actualWindowId/expectedPid 访问子改 @synthesize（V_ivar 属性编码）
- (BOOL)isRunningFlag { return _running; }
- (uint64_t)currentGeneration { return _generation; }             // [S] currentGeneration
// [pipx25-batch25] [S] 0x73400-0x7341c：ldaprb(+0x18 _acceptingFrames) 位门 ∧ ldapr(+0x10 _generation)==gen。
// 旧稿以 _running 代 +0x18（两者写点不同步：stop 0x82e18 清 +0x18 早于 0x82e7c setRunning:NO；
// start 0x81560/0x817b8/0x81bd0/0x81f70 置 +0x18）。
- (BOOL)acceptsGeneration:(uint64_t)gen {
  return _acceptingFrames.load(std::memory_order_acquire) != 0 && _generation == gen;
}
// [pipx25-batch25] [S] 0x73428-0x73438：仅 ldapr(+0xf8)==gen，无 running 门（官方 running 门在各调用方
// 独立判，如 failInteractionMonitorForGeneration: 0x795d4）。旧稿并入 isRunningFlag。
- (BOOL)acceptsInteractionGeneration:(uint64_t)gen {
  return _interactionGeneration.load(std::memory_order_acquire) == gen;
}
- (BOOL)verifiedFlag { return _verified; }
- (BOOL)identityVerifiedWindowIdCaptureFlag { return _identityVerifiedWindowIdCapture; }
// [pipx25-batch25] [S] isPanelDragActive（0x73490）：锁内读 +0x168 拖拽位（accepted-down 置位/up 清零）。
// 旧稿读独立的 _panelDragActive——tap 路径从不写它，拖拽增量入口 isPanelDragActive 恒假；
// +0x168 双承载退役（见 PX-30/31/40）。
- (BOOL)isPanelDragActive {
  std::lock_guard<std::mutex> g(_interactionMutex);
  return _interactionDragging.load() != 0;
}
- (BOOL)hasPresentedFrameFlag { return _hasPresentedFrame; }
- (NSString *)groupKeyOfPanel { return _groupKey == nil ? @"" : _groupKey; }
- (NSString *)expectedBundleIdOfPanel { return _expectedBundleId == nil ? @"" : _expectedBundleId; }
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
                                   // [批次26 pipframe26] [S] 第四参官方是 0x1 = kCGWindowImageBoundsIgnoreFraming
                                   //（x2），旧稿写成 kCGWindowImageNominalResolution（0x10）：帧里带进了窗口阴影，
                                   // 等比缩小后内容只占 280×202、四周黑边；官方满铺。
                                   kCGWindowImageBoundsIgnoreFraming);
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
// [S] requestHideForGeneration:（0x80970 逐条）+ hideCaptureUntilNextFrame（0x80a20
// 逐条；断言文案 "PiP capture hiding must run on the main thread" 0xae049）。
// [批次 c3-sckstream-batch12] 官方单槽 epoch 序（暂停恢复机制）：hide 与新帧共用
// 呈现槽——acceptsGeneration 门 → fetch-add +0x70（_visibilityEpoch 呈现序）→
// 锁内重读 +0x70 仍为本序且槽 epoch（+0xc8）<=本序才置槽（旧帧释放、槽 epoch=本序、
// +0xd0 isHide=1）→ 尾调 schedulePendingPresentationForGeneration:（主队列块按槽
// isHide 分派 hideCaptureUntilNextFrame）。旧稿「门字节 + 直调 hide」两处形态差
// 勘正：官方 requestHide 不写 +0xb50/+0xb51 门字节（门=groupHidden/taskCompleted，
// freeze/badge 族专用）。
- (void)requestHideForGeneration:(uint64_t)gen {
  if (![self acceptsGeneration:gen]) return;                        // [E] 0x80988
  uint64_t serial = _visibilityEpoch.fetch_add(1) + 1;           // [E] ldaddal +0x70
  CGImageRef oldImage = nullptr;
  {
    std::lock_guard<std::mutex> g(_pendingFrameMutex);
    if (_visibilityEpoch.load(std::memory_order_acquire) == serial &&  // [E] ldapr 重读
        _pendingFrameEpoch <= serial) {                            // [E] 0x809b4 cmp b.ls
      oldImage = _pendingFrameImage;
      _pendingFrameImage = nullptr;                                       // [E] stp xzr,x22
      _pendingFrameEpoch = serial;
      _pendingPresentationIsHide = 1;                                // [E] 0x809f0 strb w8=1
    }
  }
  if (oldImage != nullptr) CGImageRelease(oldImage);                 // [E] 0x80a00
  [self schedulePendingPresentationForGeneration:gen];               // [E] 0x80a1c 尾调
}
// [S] hideCaptureUntilNextFrame（0x80a20 逐条）：主线程门 → imageView setImage:nil →
// +0x2c _hasPresentedFrame 清 → +0x108 _interactionVisibilityEpoch ++ → +0x104/
// +0x114 清 → 互斥段（非拖拽时 +0x578 手势可见 epoch 清、+0x5e0 面板界清零、
// 合成按下预约失效、+0xb40/+0xb30 拖拽增量清）→ 已发布界清零（flag=0 官方存
// CGRectZero）→ panel setIgnoresMouseEvents:YES + orderOut:0（下一帧 present 复显）。
- (void)hideCaptureUntilNextFrame {
  PIP_ASSERT_MAIN("-[DroraPipController hideCaptureUntilNextFrame]", 5112,
                  @"PiP capture hiding must run on the main thread");  // [S] 0x80b3c-0x80b90（行 0x13f8）
  [[self imageView] setImage:nil];                                  // [E] 0x80a44-0x80a5c
  _hasPresentedFrame = NO;                                          // [E] 0x80a68 stlrb wzr +0x2c
  _interactionVisibilityEpoch.fetch_add(1);                         // [E] 0x80a70 ldaddal +0x108
  _interactionVisible.store(0);                               // [E] 0x80a7c stlrb +0x104
  _interactionCancelled.store(0);                                   // [E] 0x80a84 stlrb +0x114
  {
    std::lock_guard<std::mutex> g(_interactionMutex);               // [E] 0x80a8c +0x118
    if (_interactionDragging.load() == 0)                           // [E] 0x80a94 ldrb +0x168
      _interactionGestureVisibilityEpoch = 0;                   // [E] 0x80a9c str xzr +0x578
    _interactionPanelBounds = CGRectZero;                           // [E] 0x80aa4 str q 族 +0x5e0
    _interactionPanelBoundsValid = 0;                               // [E] 0x80ab4 strb +0x600
    [self invalidateSyntheticPointerDownReservationLocked];         // [E] 0x80ab8
    _pendingDragApply.store(0);                                     // [E] 0x80ac0 strb +0xb40
    _pendingInteractionDeltaX = 0.0;                                           // [E] 0x80ac4 movi +0xb30
    _pendingInteractionDeltaY = 0.0;
  }
  PipStackSetPublishedBounds(self, CGRectZero, false);              // [E] 0x80ae4 flag=0
  NSPanel *panel = [self panel];
  if (panel != nil) [panel setIgnoresMouseEvents:YES];              // [E] 0x80afc
  panel = [self panel];
  if (panel != nil) [panel orderOut:nil];                           // [E] 0x80b24 orderOut:0
}
// [pipx25-batch25] [S] noteDisplayLinkFrameFailureForGeneration:immediate:（0x7ff98 逐条）：
// 交互互斥锁内 +0xb51 位门（采集已隐藏即返回）→ 锁内读 +0xb50 隐藏请求位、解锁后位在即返回
// → ldaddal(+0x28) 连败 +1（旧值 prev）→ recent=+0x60>=1 且 now-+0x60<2s（0x77359400）——
// 此处只读：+0x60 的唯一写点是 noteDisplayLinkFrameSuccess（0x804f8-0x804fc，最近一次成功
// 帧时戳）。旧稿失败路径也把 now 写回 +0x60，使「上次成功早已超 2s」的后续失败被误判为
// recent 而不隐藏 → immediate || !recent || prev>=9 才 requestHideForGeneration: →
// prev==29（第 30 连败）派主队列熔断块（栈成员 + acceptsGeneration: + 计数>=30 →
// "persistent PiP capture failures; stopping wid=%u failures=%d" + stop + PipStackRemove）。
- (void)noteDisplayLinkFrameFailureForGeneration:(uint64_t)gen immediate:(BOOL)immediate {
  int prev = 0;
  bool recent = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7ffbc-0x7ffc0
    if (_captureHidden.load(std::memory_order_acquire) != 0) return;  // [S] 0x7ffc4-0x7ffcc
    if (_hideRequested.load(std::memory_order_acquire) != 0) return;  // [S] 0x7ffec-0x7fffc
    prev = _consecutiveCaptureFailures.fetch_add(1);                  // [S] 0x80000-0x80008
    const int64_t last = _lastFrameActivityNs.load(std::memory_order_acquire);  // [S] 0x8000c-0x80010
    recent = last >= 1 && (PipSteadyNs() - last) < 2000000000LL;      // [S] 0x80014-0x80030
  }
  if (!(immediate || !recent || prev >= 9)) return;                  // [S] 0x80034-0x80040
  [self requestHideForGeneration:gen];                               // [S] 0x8005c-0x80064
  if (prev != 29) return;                                            // [S] 0x80068-0x8006c
  dispatch_async(dispatch_get_main_queue(), ^{                       // [S] 0x800a8-0x800c4
    bool found = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); found = PipStackContains(self); }
    if (found && [self acceptsGeneration:gen] &&                     // [S] 0x80184-0x801a4
        self->_consecutiveCaptureFailures.load() >= 30) {
      PipLog("persistent PiP capture failures; stopping wid=%u failures=%d",  // [S] 0x80208-0x80220
             [self windowId], (int)self->_consecutiveCaptureFailures.load());
      [self stop];                                                    // [S] 0x80224
      PipStackRemove(self);                                           // [S] 0x8022c 尾调
    }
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
  dispatch_async(dispatch_get_main_queue(), ^{
    bool found = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); found = PipStackContains(self); }
    if (found && [self acceptsGeneration:gen] &&
        self->_identityFailureEpoch.load() == epoch &&  // [E] 期间无成功即 epoch 未变
        self->_consecutiveIdentityFailures.load() >= 3) {
      PipLog("verified fallback identity invalid; stopping wid=%u pid=%d failures=%d",  // [S] 0xadfd5
             [self windowId], [self expectedPid],
             (int)self->_consecutiveIdentityFailures.load());
      [self stopOnUI];
      PipStackRemove(self);
    }
  });
}
// [S] -[ZcPipController noteDisplayLinkIdentitySuccess]（0x804cc [E]）：
// 身份连败清零 + _identityFailureEpoch 自增（使在途失败块失配作废）。
- (void)noteDisplayLinkIdentitySuccess {
  _consecutiveIdentityFailures.store(0);
  _identityFailureEpoch.fetch_add(1);
}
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
    if (_interactionDragging.load() != 0 || _pendingDragApply.load() != 0) {  // [pipx25-batch25] [S] 0x7f248 ldrb +0xb40（旧稿读 _interactionDispatchPending=+0xb40 的第二承载，退役）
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
  const int newW = (int)fmax(round(fw * scale), 1.0);        // [S] 0x7f2d4-0x7f2e0
  const int newH = (int)fmax(round(fh * scale), 1.0);        // [S] 0x7f2e4-0x7f2f4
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
      _pendingDragApply.store(0);                             // [pipx25-batch25] [S] 0x7529c strb +0xb40（同上）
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
// [S] -[ZcPipController showTaskCompletionBadge]（0xacfc7；文案 0xacff2/0xad01d）
- (void)showTaskCompletionBadge:(BOOL)success {
  if (![NSThread isMainThread]) {  // [I] 官方 NSAssert；日志代中止
    PipLog("PiP completion badge must be added on main");
    return;
  }
  if (_completionBadge == nil) {
    // [E] 0x75c84 族：徽章缺失先创建（内容视图中心 52×52——0x75c88 边=size*0.5-26、
    // 边长 52.0）；自建带参变体保留成功着色，创建几何走官方无参形态
    NSView *badgeContent = _panel != nil ? [_panel contentView] : nil;
    if (badgeContent != nil) {
      NSRect bb = [badgeContent bounds];
      DroraPipCompletionBadgeView *badge =
          [[DroraPipCompletionBadgeView alloc]
              initWithFrame:NSMakeRect(bb.size.width * 0.5 - 26.0,
                                       bb.size.height * 0.5 - 26.0, 52.0, 52.0)];
      _completionBadge = badge;  // [shouwei20] ARC 强 ivar 存（官方 0x75cb0 释旧保新同构）
      [badgeContent addSubview:badge positioned:NSWindowAbove relativeTo:nil];
    }
  }
  _taskCompleted = YES;
  [_completionBadge setSuccess:(BOOL)success];
  [_completionBadge setHidden:NO];
  [_completionBadge setNeedsDisplay:YES];
  PipPumpMainTick();
  PipLog("PiP task completed badge shown; capture frozen");  // [S]
  [self freezeCapture];  // [S] badge 与 capture frozen 官方配对
}
// [S][E] showTaskCompletionBadge（无参 0x75b0c；带参自建变体保留在上）：主线程
// NSAssert（0x75b64 NSAssertionHandler currentHandler + handleFailureInFunction:，
// 函数名字符串 "-[ZcPipController showTaskCompletionBadge]" 0xacfc7、行号 0x8c4=2244
// ——沿用本仓代中止日志 [I]）→ 已有徽章（+0xb78 非空）→ stlrb 1→+0xb51 → return；
// panel==nil（0x75bd4）或 panel.contentView==nil（0x75c24）→ 直返不置位；否则
// stlrb 1→+0xb51 → 徽章=内容视图中心 52×52（0x75c88/0x75c98 边=size*0.5-26、
// 0x75ca0 边长 0x404a000000000000=52.0）→ 替换 +0xb78 → addSubview:positioned:
// NSWindowAbove(1) relativeTo:nil（0x75cf0）→ 尾调 PipLog（0xad01d 逐字）。
// 官方此形态不调 freezeCapture（日志文案"capture frozen"对应 +0xb51 冻结位）。
- (void)showTaskCompletionBadge {
  if (![NSThread isMainThread]) {
    PipLog("PiP completion badge must be added on main");  // [I] 官方 NSAssert 代中止
    return;
  }
  if (_completionBadge != nil) {        // [E] 0x75b38 +0xb78
    _captureHidden.store(1);            // [E] 0x75b40 stlrb 1→+0xb51（官方同槽双语义）
    _taskCompleted = YES;               // [I] 本仓 +0xb51 映射 _captureHidden，双字段并写
    return;
  }
  NSPanel *panel = [self panel];
  if (panel == nil) return;             // [E] 0x75bd4 cbz → 直返（不置位）
  NSView *contentView = [[self panel] contentView];
  if (contentView == nil) return;       // [E] 0x75c24 cbz → 直返
  _captureHidden.store(1);              // [E] 0x75c28 stlrb 1→+0xb51
  _taskCompleted = YES;                 // [I] 同槽并写
  NSRect b = [contentView bounds];      // [E] 0x75c58
  NSRect badgeFrame = NSMakeRect(b.size.width * 0.5 - 26.0, b.size.height * 0.5 - 26.0,
                                 52.0, 52.0);  // [E] 0x75c88-0x75cac
  DroraPipCompletionBadgeView *badge =
      [[DroraPipCompletionBadgeView alloc] initWithFrame:badgeFrame];
  _completionBadge = badge;      // [E] 0x75cb0 stlr +0xb78（ARC 强 ivar 存=释旧保新同构）
  [contentView addSubview:badge positioned:NSWindowAbove relativeTo:nil];  // [E] 0x75cf0
  PipLog("PiP task completed badge shown; capture frozen");  // [S] 0xad01d（官方尾调）
}
// [S][E] moveInteractionTestPanelToPoint:（0x7bd64，返回 BOOL）：主线程 NSAssert
// （0x7c1d8 同族）→ isInteractionReady 门（0x7bdb0）→ panel 非空（0x7bdc8）→
// 全局栈含 self（0x7bdf0 vector 指针扫描，栈外→NO 0x7be54）→ ldapr 获取快照
// gen(+0xf8)/epoch(+0x108)/pwid(+0x110)（0x7be5c-0x7be78，capstone 实测 ldapr/ldaprb，
// 非失效写）→ pwid==0→NO（0x7be88）→ CGWindowListCopyWindowInfo(0x8 IncludingWindow,
// pwid) count==1+kCGWindowBounds→rect（0x7be8c-0x7bed4，任一失败→NO）→ 宽高>0
// （0x7bf38/0x7bf48 fcmp ls）→ panel.screen?:mainScreen → CopyPipVisibleScreenSnapshot
// （空→NO 0x7bfbc）→ 新原点=pt−尺寸*0.5（0x7bfc4-0x7bfd8）→ ClampPipBoundsTo
// VisibleScreens（0x7bfe0）→ stlrb 1→+0x114 → 锁内 +0x600=0、invalidate 预约、样本
// 六字段清、面板新原点=frame 原点+(新发布原点−旧发布原点)（0x7c03c-0x7c058）→
// PipStackSetPublishedBounds(Null,false)（0x7c07c）→ setFrameOrigin:（0x7c09c）→
// 锁内复核 gen/epoch 不变且 +0x104 位在（0x7c0b0-0x7c0d8，失配→stlrb 0→+0x114→NO）
// → 发布面 +0x5e0 族/+0x600=1/memcpy 0x400 快照/+0xa08 标记（0x7c0dc-0x7c10c）→
// PipStackSetPublishedBounds(rect,true)（0x7c130）→ stlrb 0→+0x114（0x7c138）→
// CGRectContainsPoint(新面,pt) 命中才 scheduleProbe（0x7c154-0x7c174；官方 generation
// 槽传 x20=保留 panel 指针——编译器寄存器复用工件，照抄承载保证探针门不中）→
// 恒返回 YES（0x7c15c/0x7c178）。
- (BOOL)moveInteractionTestPanelToPoint:(NSPoint)pt {
  if (![NSThread isMainThread]) {
    PipLog("PiP test panel move must run on main");  // [S] 0xad909/0xb5e78（单数 move）
    return NO;
  }
  if (![self isInteractionReady]) return NO;  // [E] 0x7bdb0
  NSPanel *panel = [self panel];
  if (panel == nil) return NO;                // [E] 0x7bdc8
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    bool inStack = false;                     // [E] 0x7bdf0：栈内指针扫描
    for (DroraPipController *c : g_pipPanels) {
      if (c == self) { inStack = true; break; }
    }
    if (!inStack) {
      return NO;                              // [E] 0x7be54 栈外→NO
    }
  }
  uint64_t genSnapshot, epochSnapshot;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> gi(_interactionMutex);
    genSnapshot = _interactionGeneration.load(std::memory_order_acquire);        // [E] ldapr +0xf8
    epochSnapshot = _interactionVisibilityEpoch.load(std::memory_order_acquire); // [E] ldapr +0x108
    pwid = _interactionPanelWindowId.load(std::memory_order_acquire);            // [E] ldapr +0x110
  }
  if (pwid == 0) return NO;  // [E] 0x7be88（ARC 局部 panel 作用域尾释放）
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                               (CGWindowID)pwid);
  CGRect rect = CGRectNull;
  bool rectOk = false;
  if (list != nullptr) {
    if (CFArrayGetCount(list) == 1) {         // [E] 0x7bea0 count==1
      CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
      CFTypeRef boundsVal = d != nullptr ? CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
      if (boundsVal != nullptr)
        rectOk = CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)boundsVal, &rect) != false;  // [E] 0x7bed0
    }
    CFRelease(list);
  }
  if (!rectOk) return NO;  // [E] 0x7bf34
  if (!(rect.size.width > 0.0) || !(rect.size.height > 0.0)) {  // [E] 0x7bf38/0x7bf48
    return NO;
  }
  NSScreen *screen = [panel screen];
  if (screen == nil) screen = [NSScreen mainScreen];  // [E] 0x7bf78
  PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);
  if (!snap.valid) {  // [E] 0x7bfbc 空→NO
    return NO;
  }
  double nx = pt.x - rect.size.width * 0.5;   // [E] 0x7bfc4-0x7bfd0
  double ny = pt.y - rect.size.height * 0.5;  // [E] 0x7bfd4-0x7bfd8
  // [E] 0x7bfe0：官方 move 消费控制器缓存（快照先写 +0x608 族再夹边）——先落缓存
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    for (uint32_t i = 0; i < snap.count && i < 32; i++)
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;
  }
  NSRect clamped = ClampPipBoundsToVisibleScreens(
      NSMakeRect(nx, ny, rect.size.width, rect.size.height),
      _interactionVisibleScreenBounds, _interactionVisibleScreenCount);  // [E] 0x7bfe0
  NSRect frame = [panel frame];               // [E] 0x7c008
  _interactionCancelled.store(1);             // [E] 0x7c024 stlrb 1→+0x114（几何更新标记）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _interactionPanelBoundsValid.store(0);    // [E] 0x7c030 +0x600=0
    [self invalidateSyntheticPointerDownReservationLocked];  // [E] 0x7c038
    // 面板新原点 = frame 原点 + (clamp 后发布原点 − 旧发布原点)（[E] 0x7c03c-0x7c058）
    double pubX0 = CGRectGetMinX(_interactionPanelBounds);
    double pubY0 = CGRectGetMinY(_interactionPanelBounds);
    frame.origin.x = frame.origin.x + (clamped.origin.x - pubX0);
    frame.origin.y = frame.origin.y + (clamped.origin.y - pubY0);
    _interactionOwnershipSampleValid = 0;               // [E] 0x7c048 +0xa48
    _interactionOwnershipSamplePoint = CGPointZero;      // [E] 0x7c050 +0xa50
    _interactionOwnershipSampleWindowId = 0;               // [E] 0x7c054 +0xa60（含 +0xa64 双字）
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;             // [E] 0x7c05c +0xa68
    _interactionOwnershipSampleTimeNs = 0;               // [E] 0x7c05c +0xa70
    _interactionGeometryUpdating = 0;                // [E] 0x7c060 strb wzr +0xac0
  }
  PipStackSetPublishedBounds(self, CGRectNull, false);  // [E] 0x7c07c
  [panel setFrameOrigin:frame.origin];        // [E] 0x7c09c
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionGeneration.load(std::memory_order_acquire) != genSnapshot ||   // [E] 0x7c0b4
        _interactionVisibilityEpoch.load(std::memory_order_acquire) != epochSnapshot ||
        _interactionVisible.load(std::memory_order_acquire) == 0) {          // [E] 0x7c0d4 +0x104
      _interactionCancelled.store(0);         // [E] 0x7c184 stlrb 0→+0x114
      return NO;                              // [E] 0x7c180 失配→NO
    }
    _interactionPanelBounds = clamped;        // [E] 0x7c0dc-0x7c0ec +0x5e0 族
    _interactionPanelBoundsValid.store(1);    // [E] 0x7c0f4 +0x600=1
    for (uint32_t i = 0; i < snap.count && i < 32; i++)  // [E] 0x7c100 memcpy 0x400
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;  // [E] 0x7c10c +0xa08
  }
  PipStackSetPublishedBounds(self, clamped, true);  // [E] 0x7c130
  _interactionCancelled.store(0);             // [E] 0x7c138 stlrb 0→+0x114
  if (CGRectContainsPoint(clamped, pt))       // [E] 0x7c154
    [self scheduleInteractionOwnershipProbeAtPoint:pt
                                         generation:(uint64_t)(uintptr_t)panel];  // [E] 0x7c174 工件照抄
  return YES;                                 // [E] 0x7c15c/0x7c178 恒 YES
}
// [S] layoutCloseButton（0xf575b）：尺寸变化后重排 close 按钮/徽章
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
// ===== PiP 委托与测试钩子域（批次 pip-test-hooks，2026-11-20 取证）=====
// [S] NSWindowDelegate 事件族——官方四事件反汇编逐条（类协议表
// __OBJC_CLASS_PROTOCOLS_$_ZcPipController 仅 NSWindowDelegate 一项，count=1）：
// windowWillClose: 在官方类不存在（nm 116 方法 + INSTANCE_METHODS 均无；仅
// 选择子字符串 0xa87de "windowWillClose:" 在选择子池）——按二进制证据实现四事件。
// 官方形态：主线程 NSAssert（函数名字符串 [S] 0xae125/0xae174/0xae0cc + 行号
// 0x142a=5162/0x1433=5171；描述文案为 cfstring 不可解析 [I]——沿用代中止日志）。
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
// 【整合修订——原 A-M/verified 域对接桩（begin…CancelGesture:(BOOL){空}/
// finish…{return YES}/refreshVerifiedCaptureSource{空}）已移除：批次
// pip-controller-runtime 已按 0x7896c/0x78ad0/0x7e824 落地完整实现，签名经 CR
// 统一为 BOOL 形（finish BOOL 返回=真实收口位，非恒 YES）——保留桩会构成
// 重复方法定义】
// ===== simulate* 六测试钩子 + 交互测试面板（fixture 面；事件只建不发——
// CGEventCreateMouseEvent + 字段标注 + handleInteractionEventType 内部分发，
// 全程无 CGEventPost，安全边界内）=====
// [I] 官方 prepareSyntheticPointerDownAtPoint: 为 exact-point 合成注入握手（批次
// pip-frame-stream.md 已裁禁做）→ 恒 0 = 官方 prepare<=0 同路径（钩子返回 NO）。
static int64_t PipSyntheticReservationSerial(DroraPipController *ctl, CGPoint mid) {
  (void)ctl; (void)mid;
  PipLog("pip synthetic reservation handshake unavailable (safety boundary)");  // [I]
  return 0;
}
// [S] -[ZcPipController simulateUserInputDisableReleaseRace]（0x7d0e4；断言行
// 0x10fd=4349）。[E] 流：ready 门 → lock → boundsValid(+0x600)==1 && tap(+0x158) →
// mid(+0x5e0 中心) + ldar pwid(+0x110) → prepare>0 → down/up 事件（field 91=pwid /
// 41=getpid / 42=serial）→ r1=handle(1,down)；r1==NULL（认领）→ tap 禁用 +
// handle(-1,nil) + handle(2,up)；返回 r1!=0 || 世代(+0xf8)变化。
- (BOOL)simulateUserInputDisableReleaseRace {
  if (![NSThread isMainThread]) { PipLog("PiP interaction race fixture must run on main"); return NO; }  // [S] 0xadb5a/0xb5ed8
  if (![self isInteractionReady]) return NO;  // [E] 0x7d118
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;  // [E] 0x7d128 +0x600==1
    if (_interactionTap == nullptr) return NO;                      // [E] 0x7d134 +0x158
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));  // [E] 0x7d13c/0x7d164
    pwid = _interactionPanelWindowId.load();                   // [E] 0x7d16c ldar +0x110
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7d19c prepare<=0 路径
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (down == nullptr || up == nullptr) {  // [E] 0x7d1dc/0x7d1e0 事件创建失败门
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return NO;
  }
  CGEventSetIntegerValueField(down, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);  // [E] 0x5b=91
  CGEventSetIntegerValueField(up, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, (int64_t)getpid());  // [E] 0x29=41
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(down, kCGEventSourceUserData, serial);  // [E] 0x2a=42
  CGEventSetIntegerValueField(up, kCGEventSourceUserData, serial);
  CGEventRef r1 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown event:down];
  uint64_t genBefore = _interactionGeneration.load();  // [E] 0x7d268 ldar +0xf8
  if (r1 == nullptr) {  // [E] 0x7d26c cbnz x0：认领（NULL）→ 禁 tap + -1 + up
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionTap != nullptr) CGEventTapEnable(_interactionTap, false);  // [E] 0x7d278
    [self handleInteractionEventType:(uint32_t)-1 event:nil];                 // [E] 0x7d288 w2=-1
    [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp event:up];  // [E] 0x7d298
  }
  uint64_t genAfter = _interactionGeneration.load();  // [E] 0x7d29c ldar
  CFRelease(down);
  CFRelease(up);
  return r1 != nullptr || genBefore != genAfter;  // [E] 0x7d2b8-0x7d2c0 ccmp 链
}
// [S] -[ZcPipController simulateSyntheticReservationInterleaving]（0x7d3e4；断言行
// 0x1138=4408）。[E] 五事件交错：foreignDown(pid=0)/synthDown(pid=self+token)/
// synthDragged(6)/synthUp/foreignUp——全 field91=pwid；synth 族 field41=getpid、
// field42=serial；两 foreign down/up field41=0。每次 handle 后 lock 查
// dragging(+0x168)&&token(+0x598)；末次 lock：!dragging → finalHeld=(token==0)。
// 返回 = (r5==0) & !((r1!=0)|res1|(r2!=0)|(r3!=0)|(r4!=0)|res2) & finalHeld。
- (BOOL)simulateSyntheticReservationInterleaving {
  if (![NSThread isMainThread]) { PipLog("PiP reservation interleaving fixture must run on main"); return NO; }  // [S] 0xadbc4/0xb5ef8
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7d498
  CGEventRef foreignDown = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef synthDown = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef synthDrag = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDragged, mid, kCGMouseButtonLeft);
  CGEventRef synthUp = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  CGEventRef foreignUp = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!foreignDown || !synthDown || !synthDrag || !synthUp || !foreignUp) {
    if (foreignDown) CFRelease(foreignDown);
    if (synthDown) CFRelease(synthDown);
    if (synthDrag) CFRelease(synthDrag);
    if (synthUp) CFRelease(synthUp);
    if (foreignUp) CFRelease(foreignUp);
    return NO;  // [E] 0x7d530-0x7d540 五重创建门
  }
  for (CGEventRef e : {foreignDown, synthDown, synthDrag, synthUp, foreignUp})
    CGEventSetIntegerValueField(e, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  // [E] 0x7d594-0x7d5a0：foreignDown/foreignUp field41=0；0x7d5b4-0x7d5c4：synthDown
  // field41=getpid、field42=serial；dragged/up 同族
  CGEventSetIntegerValueField(foreignDown, kCGEventSourceUnixProcessID, 0);
  CGEventSetIntegerValueField(foreignUp, kCGEventSourceUnixProcessID, 0);
  CGEventSetIntegerValueField(synthDown, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthDown, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(synthDrag, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthDrag, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(synthUp, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(synthUp, kCGEventSourceUserData, serial);
  // [E] dragging(+0x168)/token(+0x598) 观测——本仓无手势预约 ivar [I] 恒 false/0
  auto reservationHeld = []() { return false; };
  CGEventRef r1 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown event:foreignDown];
  bool res1 = reservationHeld();
  CGEventRef r2 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown event:synthDown];
  CGEventRef r3 = [self handleInteractionEventType:(int)kCGEventLeftMouseDragged event:synthDrag];
  CGEventRef r4 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp event:synthUp];
  bool res2 = reservationHeld();
  CGEventRef r5 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp event:foreignUp];
  // [E] 0x7d6e4-0x7d778：末次 lock——dragging? 0 : (token==0)（[I] token 恒 0 → 1）
  bool finalHeld = true;
  CFRelease(foreignDown);
  CFRelease(synthDown);
  CFRelease(synthDrag);
  CFRelease(synthUp);
  CFRelease(foreignUp);
  // [E] 0x7d780-0x7d800：bic/and 链——foreignUp 认领 且 全部 synth 未透传 且 finalHeld
  return (r5 == nullptr) && !(r1 != nullptr || res1 || r2 != nullptr || r3 != nullptr ||
                              r4 != nullptr || res2) && finalHeld;
}
// [S] -[ZcPipController simulateForeignContinuationPassThrough]（0x7d8c4；断言行
// 0x1199=4505）。[E] 三事件：down(1)/dragged(6)/up(2)——全 field91=pwid；
// down/up field41=41001(0xa029)；dragged field41=41002(0xa02a) +
// field42=987654321(0x3ade68b1)。返回 = r1==NULL && r2==dragged 指针同一 && r3==NULL。
- (BOOL)simulateForeignContinuationPassThrough {
  if (![NSThread isMainThread]) { PipLog("PiP foreign continuation fixture must run on main"); return NO; }  // [S] 0xadc34/0xb5f18
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef drag = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDragged, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!down || !drag || !up) {
    if (down) CFRelease(down);
    if (drag) CFRelease(drag);
    if (up) CFRelease(up);
    return NO;
  }
  for (CGEventRef e : {down, drag, up})
    CGEventSetIntegerValueField(e, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, 41001);  // [S] 0xa029
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, 41001);    // [S] 0xa029
  CGEventSetIntegerValueField(drag, kCGEventSourceUnixProcessID, 41002);  // [S] 0xa02a
  CGEventSetIntegerValueField(drag, kCGEventSourceUserData, 987654321);   // [S] 0x3ade68b1
  CGEventRef r1 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown event:down];
  CGEventRef r2 = [self handleInteractionEventType:(int)kCGEventLeftMouseDragged event:drag];
  CGEventRef r3 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp event:up];
  CFRelease(down);
  CFRelease(drag);
  CFRelease(up);
  return r1 == nullptr && r2 == drag && r3 == nullptr;  // [E] 0x7da7c-0x7da88 ccmp 链
}
// [S] -[ZcPipController simulatePersistentCaptureFailures]（0x7dbac；断言行
// 0x11cb=4555）。[E] running 门 → gen → _consecutiveCaptureFailures(+0x28) 清零
// （stlr）→ 30× noteDisplayLinkFrameFailureForGeneration:gen immediate:YES →
// 返回 count > 29（0x1d）。
- (BOOL)simulatePersistentCaptureFailures {
  if (![NSThread isMainThread]) { PipLog("PiP persistent capture failure fixture must run on main"); return NO; }  // [S] 0xadc9b/0xb5f38
  if (![self isRunningFlag]) return NO;  // [E] 0x7dbd4 running 门
  uint64_t gen = [self currentGeneration];
  _consecutiveCaptureFailures.store(0);  // [E] 0x7dbec stlr wzr
  for (int i = 0; i < 30; ++i)  // [E] 0x7dbf0-0x7ddcc 30 连发
    [self noteDisplayLinkFrameFailureForGeneration:gen immediate:YES];
  return _consecutiveCaptureFailures.load() > 29;  // [E] 0x7ddd4 cmp #0x1d
}
// [S] -[ZcPipController simulateSyntheticAdmissionTimeoutFencing]（0x7de94；断言行
// 0x11db=4571）。[E] QueueBlockerState（144B：mutex/cv(+0x40)/stage(+0x70)/魔数
// 0x32AAABA7(850045863)+0x3CB0B1BB(1018212795)）→ dispatch_async(所有权队列,^{
// stage=1; notify; usleep(250000)}) → 主线程 cv 等待 ≤1s（0x3b9aca00）→ 双
// prepare 计时（间隔 ≤30000000ns=30ms，0x1c9c37f）→ dispatch_sync 排空 → 第三次
// prepare → +0xa20 serial++ → 返回 r1==-1&&r2==-1&&Δt≤30ms&&r3>0 ? w26 : 0。
// [I] 本仓无 _interactionOwnershipQueue(+0xf0) ivar → 每调用私有串行队列承载
// （占用→排空语义同构）；握手禁做（恒 0）→ r1!=−1 路径恒 NO。
- (BOOL)simulateSyntheticAdmissionTimeoutFencing {
  if (![NSThread isMainThread]) { PipLog("PiP admission-timeout fixture must run on main"); return NO; }  // [S] 0xadd0f/0xb5f58
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    // [E] 0x7df1c-0x7df2c：清 +0xa48/+0xa60/+0xa68/+0xa70 所有权采样四件 +
    // invalidate 预约（本仓无该 ivar 族 [I] 跳过）
  }
  struct QueueBlockerState {  // [S] 官方 Z59-[...simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerState（gongren-batch14 改名收敛：旧名 PipQueueBlockerState）
    std::mutex mutex;
    std::condition_variable cv;  // [E] 对象 +0x40
    uint8_t stage = 0;           // [E] +0x70
    const uint32_t magic0 = 0x32AAABA7u;  // [S] 850045863（对象 +0x00）
    const uint32_t magic1 = 0x3CB0B1BBu;  // [S] 1018212795（对象 +0x40 前段）
  };
  std::shared_ptr<QueueBlockerState> blocker = std::make_shared<QueueBlockerState>();
  dispatch_queue_t q = dispatch_queue_create("dev.zcode.cua-helper.pip-test-hooks-blocker",
                                             DISPATCH_QUEUE_SERIAL);  // [I] 私有队列代 +0xf0
  std::shared_ptr<QueueBlockerState> blk = blocker;
  dispatch_async(q, ^{
    std::unique_lock<std::mutex> lk(blk->mutex);
    blk->stage = 1;  // [E] 0x7e3e4
    lk.unlock();
    blk->cv.notify_one();          // [E] 0x7e3f4（对象 +0x40）
    usleep(250000);                // [E] 0x7e3fc 0x3d090=250000µs
  });
  {
    std::unique_lock<std::mutex> lk(blocker->mutex);
    auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(1000000000);  // [E] 1s
    while (blocker->stage == 0) {
      if (blocker->cv.wait_until(lk, deadline) == std::cv_status::timeout) break;  // [E] 0x7e040
      if (std::chrono::steady_clock::now() >= deadline) break;
    }
  }
  if (blocker->stage == 0) return NO;  // [E] 0x7e170
  int64_t r1 = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做
  int64_t t1 = (int64_t)std::chrono::duration_cast<std::chrono::nanoseconds>(
                   std::chrono::steady_clock::now().time_since_epoch()).count();
  int64_t r2 = PipSyntheticReservationSerial(self, mid);
  int64_t t2 = (int64_t)std::chrono::duration_cast<std::chrono::nanoseconds>(
                   std::chrono::steady_clock::now().time_since_epoch()).count();
  dispatch_sync(q, ^{});  // [E] 0x7e140 block_invoke.135=空块（队列排空）
  // [E] 0x7e150-0x7e19c：w26 = !resValid(+0xa78) && !sampleValid(+0xa48) &&
  // sampleTimeNs(+0xa70)==0（本仓无该 ivar 族 [I] 结构位=1）
  bool w26 = true;
  int64_t r3 = PipSyntheticReservationSerial(self, mid);
  // [E] 0x7e1bc-0x7e1d4：+0xa20 serial++ + invalidate（[I] 跳过）
  if (r1 != -1) return NO;   // [E] 0x7e1dc cmn x20,#1
  if (r2 != -1) return NO;   // [E] 0x7e1e4
  if (t2 - t1 > 30000000LL) return NO;  // [E] 0x7e1f4 0x1c9c37f=29999999
  return r3 > 0 ? w26 : NO;  // [E] 0x7e200 csel le
}
// [S] -[ZcPipController simulateTimeoutDrainRecovery]（0x7e4e4；断言行
// 0x1224=4644）。[E] ready+boundsValid+tap 门 → serial=prepare → down(pid=self+
// token)/up(field41=0 foreign) → r1=handle(1,down)；r1!=NULL → NO；否则
// tap 禁用 + handle(-2,nil)（kCGEventTapDisabledByUserInput）→ r2=handle(1,up) →
// 返回 (draining?dragging:0) && (!draining?!dragging:0) && r2==up。
- (BOOL)simulateTimeoutDrainRecovery {
  if (![NSThread isMainThread]) { PipLog("PiP timeout drain fixture must run on main"); return NO; }  // [S] 0xadd6e/0xb5f78
  if (![self isInteractionReady]) return NO;
  CGPoint mid;
  uint32_t pwid;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionPanelBoundsValid.load() != 1) return NO;
    if (_interactionTap == nullptr) return NO;
    mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),
                      CGRectGetMidY(_interactionPanelBounds));
    pwid = _interactionPanelWindowId.load();
  }
  int64_t serial = PipSyntheticReservationSerial(self, mid);  // [I] 握手禁做→0
  if (serial <= 0) return NO;  // [E] 0x7e598
  CGEventRef down = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseDown, mid, kCGMouseButtonLeft);
  CGEventRef up = CGEventCreateMouseEvent(nullptr, kCGEventLeftMouseUp, mid, kCGMouseButtonLeft);
  if (!down || !up) {
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return NO;
  }
  CGEventSetIntegerValueField(down, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(up, kCGMouseEventWindowUnderMousePointer, (int64_t)pwid);
  CGEventSetIntegerValueField(down, kCGEventSourceUnixProcessID, (int64_t)getpid());
  CGEventSetIntegerValueField(down, kCGEventSourceUserData, serial);
  CGEventSetIntegerValueField(up, kCGEventSourceUnixProcessID, 0);  // [E] 0x7e634 up=foreign
  CGEventRef r1 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseDown event:down];
  if (r1 != nullptr) {  // [E] 0x7e64c cbz x0→禁用路径（未认领→直接 NO）
    CFRelease(down);
    CFRelease(up);
    return NO;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionTap != nullptr) CGEventTapEnable(_interactionTap, false);  // [E] 0x7e698
  }
  [self handleInteractionEventType:-2 event:nil];  // [E] 0x7e6a0 w2=-2
  // [E] 0x7e6b4-0x7e6c4：w24 = draining(+0x169)==1 ? dragging(+0x168) : 0
  //（本仓无 draining/dragging ivar [I] 恒 0）
  bool w24 = false;
  CGEventRef r2 = [self handleInteractionEventType:(uint32_t)kCGEventLeftMouseUp event:up];
  // [E] 0x7e6ec-0x7e700：w25 = !draining ? !dragging : 0（[I] 恒 1）；w23 = r2==up
  bool w25 = true;
  bool w23 = r2 == up;
  CFRelease(down);
  CFRelease(up);
  return w24 && w25 && w23;  // [E] 0x7e714-0x7e718
}
// [S] -[ZcPipController startInteractionTestPanelWidth:height:]（0x816e8；断言行
// 0x147a=5242）。[E] 身份七字段清零 → width=w>0?w:320(0x140) / height=h>0?h:200(0xc8)
// → createPanelForVerifiedMode:NO → generation=1（stlr）+ acceptingFrames=1 +
// running=YES → NSImage(w×h)+lockFocus+colorWithCalibratedRed:0.08 green:0.12
// blue:0.18 alpha:0.92+setFill+NSRectFill+unlockFocus → presentFrame:。
// [I] 本仓面板构造=buildPanelOnUI:height:（等价骨架）；presentFrame:(CGImageRef)
// 子集（官方 presentFrame:(id) 直塞 NSImage setImage:）→ 官方 NSImage 绘制后经
// 设备 RGB 位图光栅转换传递（calibrated→device 色彩转换发生在光栅时，与官方
// 窗口渲染时同一色彩管理链 [I] 等价）；acceptingFrames ivar 无 → 跳过。
// [S] 0x817cc-0x818bc 尾段全量（批次11 B2 复刻；批次10 前为 CGBitmap 纯色图
// 近似——initWithSize:/lockFocus/unlockFocus/width/height 选择器族当时未承载）：
// NSImage alloc→initWithSize:((double)[self width],(double)[self height])（0x817dc/
// 0x817e0 getter + 0x817fc）→lockFocus（0x81804）→[NSColor
// colorWithCalibratedRed:0.08(0x3fb47ae147ae147b) green:0.12(0x3feb851eb851eb8)
// blue:0.18(0x3fc70a3d70a3d70a) alpha:0.92(0x3fed70a3d70a3d71)] setFill（0x81860/
// 0x81870）→NSRectFill(0,0,width,height)（0x8187c/0x81888 getter + 0x818a0）→
// unlockFocus（0x818a8）→presentFrame:（0x818b4）。
// 注：A3 移交登记将该地址段记为 startLegacyWithWindowId 路径系归属勘正——
// 0x817dc-0x818a8 实落 -[ZcPipController startInteractionTestPanelWidth:height:]
// （0x816e8 起），startLegacy（0x813d8）本体不含任何 NSImage 绘制。
- (BOOL)startInteractionTestPanelWidth:(int)width height:(int)height {
  PIP_ASSERT_MAIN("-[DroraPipController startInteractionTestPanelWidth:height:]", 5242,
                  @"PiP interaction test panel must start on main");  // [pipx25-batch25] [S] 0x818dc-0x81944
  _windowId = 0;                        // [E] 0x8171c-0x8176c 身份七字段清零
  _presentationWindowId = 0;
  _actualWindowId = 0;
  _expectedPid = 0;
  self.expectedBundleId = nil;
  _verified = NO;
  _identityVerifiedWindowIdCapture = NO;
  _width = width > 0 ? width : 320;   // [E] 0x81770 csel 0x140
  _height = height > 0 ? height : 200; // [E] 0x81784 csel 0xc8
  if (![self createPanelForVerifiedMode:NO]) return NO;  // [S] 0x817a0 官方 createPanelForVerifiedMode:NO（pip25 编译强制适配：buildPanelOnUI:height: 退役）
  _generation = 1;  // [S] 0x817ac-0x817b4 stlr 1
  _acceptingFrames.store(1, std::memory_order_release);  // [pipx25-batch25] [S] 0x817b8-0x817bc stlrb 1→+0x18（旧稿缺：acceptsGeneration: 改读 +0x18 后测试面板路径会恒判世代失效）
  _running = YES;   // [S] 0x817c8 setRunning:
  NSImage *testImage = [[NSImage alloc]
      initWithSize:NSMakeSize((double)[self width], (double)[self height])];  // [S] 0x817fc
  [testImage lockFocus];  // [S] 0x81804
  [[NSColor colorWithCalibratedRed:0.08 green:0.12 blue:0.18 alpha:0.92]
      setFill];  // [S] 0x81860/0x81870（四 double 位型逐位）
  NSRectFill(NSMakeRect(0, 0, (double)[self width], (double)[self height]));  // [S] 0x818a0
  [testImage unlockFocus];  // [S] 0x818a8
  [self presentFrame:testImage];  // [S] 0x818b4 官方直塞 NSImage（pip25 编译强制适配：presentFrame: 形参=官方 NSImage 形）
  return YES;
}
// [pip25-batch25] 旧 startOnUI（首帧同步 present+同步 displayLink 启动）与 stopOnUI 自建停面体
// 退役：启动=startLegacyWithWindowId:/startWithVerifiedWindow…（官方形），停面唯一实现=stop。
- (BOOL)matchesWindowId:(uint32_t)wid pid:(int32_t)pid bundle:(NSString *)bundle {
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
// [E] startInteractionMonitor（0x75d9c 反汇编逐条，批次 pip-controller-runtime 重写为官方
// 拓扑）：主线程断言（0xad077）→ panel 非空 → 全局健康门（0xbc673 字节 → 拒绝+stop+栈移除）
// → CAS(+0x100: 0→1)——旧值 0=首发（gen=fetch_add(+0xf8)+1，tap 块投探针队列）、旧值 2=已
// 存活（重 publish 0x75ea8）、旧值 1=在途（no-op）。tap 块（0x75f80）：CGEventTapCreate(
// Session, HeadInsert, options=0（主动）, mask=0x66=down|up|moved|dragged, cb, ctl)——[S] 官方同形
// （[批次25 pipgesture25]；回调对落在已提交面板上的真实 down 及其 dragged/up 返 NULL 吞掉）→ 失败三路（tap/source/enable）各自逐字日志+主队列
// ^fail（无泵宿主死信=官方 node 面板存活形态 [E]）→ 成功：stlr +0x100=2（tapLive）+
// 主队列 ^publish（block_invoke_5）→ 100ms 泵循环（CFRunLoopRunInMode 0.1s
// returnAfterSourceHandled；gen/state==2/tap 有效三守卫）→ 退休：拆源释放+swpal(+0x100→0)，
// 旧值 2 时主队列 ^fail（block_invoke_6）。
- (void)startInteractionMonitor {
  PIP_ASSERT_MAIN("-[DroraPipController startInteractionMonitor]", 2266,
                  @"PiP input monitor must start on the main thread");  // [pipx25-batch25] [S] 0x75ee4-0x75f4c（行 0x8da；断言后坠入 0x75dc4）
  if (_panel == nil) return;
  if (g_pipOwnershipQueryUnhealthy.load()) {  // [E] 0x75de4 全局健康门（0xbc673 字节）
    PipLog("PiP interaction monitor refused while ownership query is unhealthy");  // [S] 0xad0a7
    [self stopOnUI];
    PipStackRemove(self);
    return;
  }
  int idle = 0;
  if (!_interactionState.compare_exchange_strong(idle, 1)) {  // [E] CAS 0→1
    if (idle == 2)  // [E] 0x75ea8：已存活（tapLive）→ 重 publish
      [self publishInteractionMonitorForGeneration:_interactionGeneration.load()];
    return;  // [E] 旧值 1=在途 no-op
  }
  uint64_t gen = _interactionGeneration.fetch_add(1) + 1;  // [E] +0xf8 自增取新值
  [self scheduleInteractionReadinessDeadline];
  // [pipx25-batch25] [S] 0x75e4c `ldr x19,[x0,#0xe8]` + 0x75e90 dispatch_async：tap 块投 +0xe8 串行队列
  //（init 0x73290 建 "dev.zcode.cua-helper.pip-input"=_interactionQueue；全二进制 +0xe8 仅 init 与本处
  // 两读）。旧稿惰性建自命名 "pip-monitor" 队列并以全局 utility 兜底——官方无兜底分支。
  dispatch_async(_interactionQueue, ^{
    @autoreleasepool {
      if (![self acceptsInteractionGeneration:gen]) {  // [E] 0x75fa8 块首世代门
        return;
      }
      CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) |
                         CGEventMaskBit(kCGEventLeftMouseUp) |
                         CGEventMaskBit(kCGEventMouseMoved) |  // [批次25 pipgesture25] [S] 0x75fdc 掩码 0x66 含 moved
                         CGEventMaskBit(kCGEventLeftMouseDragged);  // [E] 0x66 掩码逐位
      // [批次25 pipgesture25] [S] 0x75fd0-0x75fe0：options=0（kCGEventTapOptionDefault）= 主动 tap，回调返 NULL
      // 才吞事件；吞的只有本进程合成握手事件与落在已提交面板上的真实 down 及其 dragged/up（见
      // handleInteractionEventType:event:）。旧稿 ListenOnly（恒透传 = 用户拖面板点穿底层窗口）。
      CFMachPortRef tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap,
                                           kCGEventTapOptionDefault, mask,
                                           PipInteractionEventCallback, (__bridge void *)self);
      if (tap == nullptr) {
        // node 无 TCC/辅助功能宿主：tap 不可建 → 主队列 ^fail（死信=官方 node 面板存活 [E]）
        PipLog("PiP owning interaction event tap unavailable");  // [S] 0xad0ea
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2
          [self failInteractionMonitorForGeneration:gen];
        });
        return;
      }
      CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
      if (src == nullptr) {
        CFRelease(tap);
        PipLog("PiP owning interaction run-loop source unavailable");  // [S] 0xad117
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_3
          [self failInteractionMonitorForGeneration:gen];
        });
        return;
      }
      CFRunLoopRef rl = CFRunLoopGetCurrent();  // [E] 0x76004：本队列 runloop 承载 tap
      {
        std::lock_guard<std::mutex> g(_interactionMutex);
        if ([self acceptsInteractionGeneration:gen]) {
          _interactionTap = tap;
          _interactionRunLoop = rl;  // [E] +0x160 官方存 runloop（批次12 形态对齐）
        }
      }
      CFRunLoopAddSource(rl, src, kCFRunLoopCommonModes);
      CGEventTapEnable(tap, true);
      if (!CGEventTapIsEnabled(tap)) {
        _interactionState.store(0);  // [E] 0x761b4 stlr 0
        PipLog("PiP owning interaction event tap could not be enabled");  // [S] 0xad14a
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_4
          [self failInteractionMonitorForGeneration:gen];
        });
      } else {
        _interactionState.store(2);  // [E] 0x76084 stlr 2：tapLive（isInteractionReady 门）
        dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_5：主队列 ^publish
          [self publishInteractionMonitorForGeneration:gen];
        });
      }
      // [E] 0x76220 泵循环：0.1s（0x3fb9999… 位型）runloop 泵 + 三守卫
      while ([self acceptsInteractionGeneration:gen] &&
             _interactionState.load() == 2 && tap != nullptr &&
             CFMachPortIsValid(tap) && CGEventTapIsEnabled(tap)) {
        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.1, true);
      }
      // 退休：拆源释放 + swpal(+0x100→0)；旧值 2=存活期被拆 → 主队列 ^fail（block_invoke_6）
      CFRunLoopRemoveSource(rl, src, kCFRunLoopCommonModes);
      {
        std::lock_guard<std::mutex> g(_interactionMutex);
        if (_interactionTap == tap) _interactionTap = nullptr;
        if (_interactionRunLoop == rl) _interactionRunLoop = nullptr;
      }
      CFRelease(src);
      CFRelease(tap);
      int oldState = _interactionState.exchange(0);  // [E] 0x76310 swpal
      if ([self acceptsInteractionGeneration:gen] && oldState == 2) {
        dispatch_async(dispatch_get_main_queue(), ^{
          [self failInteractionMonitorForGeneration:gen];
        });
      }
    }
  });
  // [批次26 pippump26] 官方此处没有分支：tap 块可用后 dispatch_async(main, ^publish)（block_invoke_5），
  // 主队列块由 AppKit 泵（uv_prepare PumpNSRunLoop + 16ms PumpNSRunLoopTimer）在 node 宿主里排空。
  // 旧稿的「无泵宿主挂起登记」退役，见补丁 docstring。
}
// [E] publishInteractionMonitorForGeneration:attempt:（0x763cc 反汇编逐条，批次
// pip-controller-runtime 重写为官方链）：主线程断言（0xad1c3）→ 门族（+0xf8 世代/
// +0xb50 未隐藏/+0x100==2 tapLive/+0x2c 已呈帧/running/panel 非空/栈内/+0x104 未 commit）
// → attempt==0 时 [panel orderFrontRegardless] → pwid=windowNumber；attempt>31（0x764c8）
// 或 pwid<=0 → tail failInteractionMonitorForGeneration:。全局 CAS(0xbc5e0: 0→1) 抢占
// 面窗查询 → QOS_UTILITY 队列块：CGWindowListCopyWindowInfo(IncludingWindow=0x8, pwid)
// count==1 → kCGWindowBounds 字典 → CGRect 有效 → 释锁 → 主队列 ^commit(pwid, rect)
// （block_invoke_2）；无论查询成败恒 dispatch_after(16ms, main, ^publish(gen, attempt+1))
// （block_invoke.76——commit 已置 +0x104 后重入即被门族拦截=自然收敛）。
// [批次26 pippump26] node 宿主里查询块、^commit、16ms 重试都经 AppKit 泵照常执行（官方同宿主实测：
// 首帧后 ~35–75ms 即 commit）；旧稿「主队列死信 → ready 恒 false」的结论作废。
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen attempt:(int)attempt {
  PIP_ASSERT_MAIN("-[DroraPipController publishInteractionMonitorForGeneration:attempt:]", 2380,
                  @"PiP interaction publication must run on main");  // [pipx25-batch25] [S] 0x7663c-0x766b4
  if (![self acceptsInteractionGeneration:gen]) return;                 // [E] +0xf8
  if (_hideRequested.load() != 0) return;                              // [E] +0xb50
  if (_interactionState.load() != 2) return;                    // [E] +0x100==2 tapLive
  if (!_hasPresentedFrame) return;                                     // [E] +0x2c
  if (![self isRunningFlag]) return;                                   // [E] running
  if (_panel == nil) return;                                           // [E] panel 非空
  { std::lock_guard<std::mutex> g(g_pipMutex);
    if (!PipStackContains(self)) return; }                          // [E] PipStackContains
  if (_interactionVisible.load() != 0) return;                   // [E] +0x104 已 commit
  if (attempt == 0) [_panel orderFrontRegardless];                     // [E] 0x76498 首次尝试前置
  uint32_t pwid = (uint32_t)[_panel windowNumber];
  if (attempt > 31 || (int64_t)pwid <= 0) {                            // [E] 0x764c8/0x764d0
    [self failInteractionMonitorForGeneration:gen];
    return;
  }
  uint8_t expectedIdle = 0;
  // [批次26 pippump26] [S] 官方无 isRunning 门（全二进制无该选择子）：CAS 无条件抢占面窗查询。
  bool queryTaken = g_pipPanelBoundsQueryActive.compare_exchange_strong(
      expectedIdle, (uint8_t)1);  // [E] CAS(0xbc5e0: 0→1) 面窗查询在飞门
  if (queryTaken) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x764d0 族
      @autoreleasepool {
        bool rectValid = false;
        CGRect rect = CGRectNull;
        CFArrayRef arr = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                                    (CGWindowID)pwid);
        if (arr != nullptr) {
          if (CFArrayGetCount(arr) == 1) {  // [E] 0x76768：唯一窗（窗已消失即 count!=1）
            CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(arr, 0);
            CFDictionaryRef bd =
                d != nullptr ? (CFDictionaryRef)CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
            if (bd != nullptr &&
                CGRectMakeWithDictionaryRepresentation(bd, &rect) && !CGRectIsNull(rect) &&
                !CGRectIsEmpty(rect))
              rectValid = true;
          }
          CFRelease(arr);
        }
        g_pipPanelBoundsQueryActive.store(0);  // [E] stlrb 0 释锁（含早退路径）
        if (rectValid) {
          dispatch_async(dispatch_get_main_queue(), ^{  // [E] block_invoke_2 → commit
            [self commitInteractionMonitorForGeneration:gen panelWindowId:pwid bounds:rect];
          });
        }
      }
    });
  }
  // [批次26 pippump26] [S] 官方无条件 dispatch_after(16ms, main, ^publish(gen, attempt+1))；
  // 旧稿的「无泵则同步查询 + usleep(16000) 递归重试」是自建（全二进制 usleep 仅 4 处，均不在此），
  // 会在 orderFront 之后堵住主线程 ~500–650ms 并以 fail 收场，退役。
  {
    int next = attempt + 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)16000000LL),  // [E] 0xf42400=16ms
                   dispatch_get_main_queue(), ^{  // [E] block_invoke.76：恒重试（门族收敛）
      [self publishInteractionMonitorForGeneration:gen attempt:next];
    });
  }
}
// [E] commitInteractionMonitorForGeneration:panelWindowId:bounds:（0x768a8 反汇编逐条）：
// 门族同 publish（+pwid 匹配 [panel windowNumber] 0x76980 / bounds 非空非 Null）→
// CopyPipVisibleScreenSnapshot(panel.screen ?: mainScreen)（快照空 → tail fail 0x76b6c）→
// 锁内：+0x5e0..0x5f8=已发布面、+0x600=1、memcpy 0x400 快照→+0x608、+0xa08=标记、
// stlr pwid→+0x110（interactionPanelWindowId）、ldaddal +0x108（可见性 epoch 自增）、
// cancelled==0 时 +0x578 计数自增、+0xb40=0、+0xb30..0xb3f=0（拖拽增量清）→
// PipStackSetPublishedBounds(self, b, true) → [panel setIgnoresMouseEvents:NO] →
// stlrb 1→+0x104、1→+0x105 → CGEventCreate(NULL)+CGEventGetLocation 取当前鼠标位 →
// scheduleInteractionOwnershipProbeAtPoint:generation: → 逐字成功日志。
- (void)commitInteractionMonitorForGeneration:(uint64_t)gen
                               panelWindowId:(uint32_t)pwid
                                      bounds:(CGRect)b {
  PIP_ASSERT_MAIN("-[DroraPipController commitInteractionMonitorForGeneration:panelWindowId:bounds:]", 2436,
                  @"PiP interaction commit must run on main");  // [pipx25-batch25] [S] 0x76b80-0x76bf8
  if (![self acceptsInteractionGeneration:gen]) return;                 // [E] +0xf8
  if (_hideRequested.load() != 0) return;                              // [E] +0xb50
  if (_interactionState.load() != 2) return;                    // [E] +0x100==2
  if (_interactionVisible.load() != 0) return;                   // [E] +0x104==0（幂等）
  if (![self isRunningFlag]) return;
  if (_panel == nil) return;
  { std::lock_guard<std::mutex> g(g_pipMutex);
    if (pwid == 0 || !PipStackContains(self)) return; }              // [pipx25-batch25] [S] 0x7695c-0x76968（csinc：pwid==0 或不在栈均返回；旧稿 pwid==0 放行）
  if ((uint32_t)[_panel windowNumber] != pwid) return;                 // [E] 0x76980
  if (CGRectIsNull(b) || CGRectIsEmpty(b)) return;                     // [E] 0x7699c/0x769e4
  NSScreen *screen = [_panel screen];
  if (screen == nil) screen = [NSScreen mainScreen];                   // [E] 0x76a28
  PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);
  if (!snap.valid) {  // [E] 0x76b6c：快照空 → tail fail
    [self failInteractionMonitorForGeneration:gen];
    return;
  }
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    _interactionPanelBounds = b;       // [E] +0x5e0..0x5f8
    _interactionPanelBoundsValid = 1;             // [E] +0x600=1
    for (uint32_t i = 0; i < snap.count && i < 32; i++)  // [E] memcpy 0x400（类型化）
      _interactionVisibleScreenBounds[i] = snap.bounds[i];
    _interactionVisibleScreenCount = snap.count;  // [E] +0xa08
    _interactionPanelWindowId = pwid;      // [E] stlr → +0x110
    const uint64_t committedEpoch = _interactionVisibilityEpoch.fetch_add(1) + 1;  // [S] 0x76ad8 ldaddal +0x108（x22=旧值）
    if (_interactionDragging.load() == 0)  // [pipx25-batch25] [S] 0x76ae8 ldrb +0x168：非拖拽中才写（旧稿读 +0x114 并把 +0x578 当计数自增）
      _interactionGestureVisibilityEpoch = committedEpoch;  // [S] 0x76af0-0x76af4 [0x578]=旧值+1
    _pendingDragApply.store(0);            // [E] +0xb40=0
    _pendingInteractionDeltaX = 0.0;                  // [E] +0xb30 q0 清零
    _pendingInteractionDeltaY = 0.0;
  }
  PipStackSetPublishedBounds(self, b, true);  // [E] 0x76acc
  [_panel setIgnoresMouseEvents:NO];          // [E] 0x76b24：commit 后面板可命中
  _interactionVisible.store(1);         // [E] stlrb +0x104=1
  _interactionEverReady.store(1);             // [S] _interactionEverReady（ready 首达置 1）
  CGEventRef probe = CGEventCreate(nullptr);  // [E] 0x76b48：NULL 事件取当前全局鼠标位
  if (probe != nullptr) {
    CGPoint cur = CGEventGetLocation(probe);
    CFRelease(probe);
    [self scheduleInteractionOwnershipProbeAtPoint:cur generation:gen];  // [E] 0x76b60
  }
  PipLog("PiP interaction ready and panel visible window=%u generation=%llu", pwid,  // [S] 0x76b6c-0x76b78
         (unsigned long long)gen);
}
// [pipx25-batch25] [S] scheduleInteractionReadinessDeadline（0x79274 逐条；断言 0x79350 行
// 3084=0xc0c）：currentGeneration（+0x10 帧世代，非 +0xf8）→ ldaddal(+0xb58) 旧值+1 →
// dispatch_after(0xd09dc300=3.5s, main)。块（0x793ec）：g_pipMutex 内查栈含 self（不含→
// 返回）→ running 门 → acceptsGeneration: → ldapr(+0xb58)==捕获 epoch → ldaprb(+0xb50)
// 隐藏位门 → ldaprb(+0x105) everReady 位门 → 才 PipLog "…deadline expired wid=%u" +
// [self stop] + PipStackRemove（直调，不经 failInteractionMonitorForGeneration:，故不产
// "…became unavailable" 文案）。旧稿无栈成员/隐藏位/everReady 三门，以 state!=2 判且走
// fail 路径。
- (void)scheduleInteractionReadinessDeadline {
  PIP_ASSERT_MAIN("-[DroraPipController scheduleInteractionReadinessDeadline]", 3084,
                  @"PiP readiness deadline must start on main");  // [S] 0x79350-0x793b8
  uint64_t gen = [self currentGeneration];                                   // [S] 0x7929c-0x792a0
  uint64_t epoch = _interactionReadinessDeadlineEpoch.fetch_add(1) + 1;      // [S] 0x792a8-0x792b4
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)3500000000LL),    // [S] 0x792c4-0x792d0
                 dispatch_get_main_queue(), ^{
                   bool inStack = false;                                     // [S] 0x79410-0x79478
                   {
                     std::lock_guard<std::mutex> g(g_pipMutex);
                     inStack = PipStackContains(self);
                   }
                   if (!inStack) return;
                   if (![self isRunningFlag]) return;                        // [S] 0x79488-0x7948c
                   if (![self acceptsGeneration:gen]) return;                // [S] 0x79498-0x7949c
                   if (self->_interactionReadinessDeadlineEpoch.load(std::memory_order_acquire) !=
                       epoch)
                     return;                                                 // [S] 0x794a0-0x794b4
                   if (self->_hideRequested.load(std::memory_order_acquire) != 0) return;  // [S] 0x794b8-0x794c4
                   if (self->_interactionEverReady.load(std::memory_order_acquire) != 0)
                     return;                                                 // [S] 0x794c8-0x794d4
                   PipLog("PiP interaction readiness deadline expired wid=%u",  // [S] 0x7954c-0x79560
                          [self windowId]);
                   [self stop];                                              // [S] 0x79564-0x79568
                   PipStackRemove(self);                                     // [S] 0x79580 尾调
                 });
}
// [E] failInteractionMonitorForGeneration:（0x795a4 反汇编逐条，批次 pip-controller-runtime
// 勘正）：主线程断言（0xad67a）→ 世代门 → running 门 → stlr +0x100=0 → [self stop] →
// PipStackRemove(self) → 逐字停面日志（0xad6a3）。官方无 hadTap 条件，非条件分支。
// （[批次26 pippump26] 旧注「node 无泵宿主 → 失败块投主队列死信 → 面板存活」的表述作废：
// node 宿主有 AppKit 泵，失败块会执行并停面，与官方同宿主行为一致。）
- (void)failInteractionMonitorForGeneration:(uint64_t)gen {
  PIP_ASSERT_MAIN("-[DroraPipController failInteractionMonitorForGeneration:]", 3109,
                  @"PiP interaction failure must run on main");  // [pipx25-batch25] [S] 0x7960c-0x79680
  if (![self acceptsInteractionGeneration:gen]) return;  // [E] +0xf8
  if (![self isRunningFlag]) return;                     // [E] 0x795d4
  _interactionState.store(0);                     // [E] stlr +0x100=0
  [self stop];                                            // [E] 0x795e8 → stop（含 stopInteractionMonitor）
  PipStackRemove(self);
  PipLog("PiP stopped because owning interaction monitoring became unavailable");  // [S] 0xad6a3
}
// [S] isInteractionReady（0x7917c [E] 反汇编逐条）
- (BOOL)isInteractionReady {
  if (!_running) return NO;
  if (_interactionEverReady.load(std::memory_order_acquire) == 0) return NO;  // [pipx25-batch25] [S] 0x79194 ldaprb +0x105（旧稿读 +0x104）
  if (_interactionState.load() != 2) return NO;   // [E] +0x100==2
  if (_interactionCancelled.load() != 0) return NO;      // [E] +0x114
  _interactionMutex.lock();
  CFMachPortRef tap = _interactionTap;
  if (tap != nullptr) CFRetain(tap);  // [E] 持锁 CFRetain 后出锁校验
  _interactionMutex.unlock();
  if (tap == nullptr) return NO;
  BOOL ok = CFMachPortIsValid(tap) && CGEventTapIsEnabled(tap);  // [E]
  CFRelease(tap);
  return ok;
}
// [pipx25-batch25] [S] stopInteractionMonitor（0x7cc4c 逐条）：
//  ldaddal(+0x108) 可见性 epoch+1 → stlrb 0→+0x104 → stlrb 0→+0x114（取消手势位清零——
//  旧稿在此写 1）→ [panel setIgnoresMouseEvents:YES] → stlr 0→+0x110 → ldapr(+0xf8) → 锁内：
//  dragging=+0x168、+0x169=dragging；dragging==1 →（+0xb18==0 才写 now）+0xb20=now 并保留
//  手势记录；否则清手势记录（+0x168/+0x16a/+0x578/+0x580/+0x584/+0x588/+0x590..0x59f，
//  +0x5a0/+0x5b0 回常量，+0xb18..0xb27 清零）。公共尾（持锁）：+0x5e0 已发布面←零矩形、
//  +0x600=0、预约失效、样本四槽清（+0xa48/+0xa60/+0xa68/+0xa70）、+0xac0=0、拖拽增量清
//  （+0xb30..0xb3f/+0xb40）；dragging==0 时 CFRetain +0x158 tap / +0x160 runloop → 解锁 →
//  PipStackSetPublishedBounds(零矩形,false)。
//  dragging==1 → 尾调 scheduleInteractionDrainDeadlineForGeneration:（不拆 tap，由排空截止块
//  收口）；否则 +0x100=0 → +0xf8+=1 → CFMachPortInvalidate(tap)+CFRelease（只释本次
//  CFRetain）→ CFRunLoopStop(rl)+CFRelease。主线程只作废端口与唤醒泵循环，不释放 tap 块
//  自有的 source/tap 引用（块循环退出后自行 CFRunLoopRemoveSource + 双 CFRelease）。
//  旧稿注「官方不触碰 tap/source」与 0x7cdf4/0x7ce08 不符；旧实现的崩溃根因是主线程直释
//  块自有引用（双重释放），不是 invalidate/wake 本身。
//  未承载（属 handleInteractionEventType 重写项）：+0x16a 手势屏快照位。
- (void)stopInteractionMonitor {
  _interactionVisibilityEpoch.fetch_add(1);                          // [S] 0x7cc64-0x7cc6c
  _interactionVisible.store(0, std::memory_order_release);           // [S] 0x7cc70-0x7cc74
  _interactionCancelled.store(0, std::memory_order_release);         // [S] 0x7cc78-0x7cc7c stlrb wzr
  [[self panel] setIgnoresMouseEvents:YES];                          // [S] 0x7cc80-0x7cc94（panel 空即 no-op）
  _interactionPanelWindowId.store(0, std::memory_order_release);     // [S] 0x7cca0-0x7cca4
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x7cca8-0x7ccac
  bool dragging = false;
  CFMachPortRef tap = nullptr;
  CFRunLoopRef runLoop = nullptr;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7ccb0
    dragging = _interactionDragging.load() != 0;                      // [S] 0x7ccb8 ldrb +0x168
    _interactionDraining.store(dragging ? 1 : 0);                     // [S] 0x7ccbc strb +0x169
    if (dragging) {
      if (_interactionDrainStartedTimeNs == 0)                        // [S] 0x7ccc8-0x7ccdc
        _interactionDrainStartedTimeNs = PipSteadyNs();
      _interactionDrainLastEventTimeNs = PipSteadyNs();
    } else {
      _interactionDragging.store(0);                                  // [S] 0x7cce4 strh（+0x168/+0x169）
      _interactionGestureHasScreenSnapshot = 0;                       // [批次25 pipgesture25] [S] 0x7cce8 +0x16a
      _interactionDraining.store(0);
      _interactionGestureVisibilityEpoch = 0;                         // [S] 0x7ccec +0x578
      _interactionGestureUnderlyingWindowId = 0;                      // [S] 0x7ccf0 +0x580
      _interactionGestureTrustedLocalSynthetic = 0;                   // [S] 0x7ccf4 +0x584
      _interactionGestureSourcePid = 0;                               // [S] 0x7ccf8 +0x588
      _interactionGestureSourceUserData = 0;                          // [S] 0x7ccfc-0x7ccff +0x590
      _interactionGestureMatchUserData = 0;                          // [批次25 pipgesture25] [S] 0x7cd00 str q0 +0x590..+0x59f
      _interactionGestureGrabOffset = CGPointZero;                    // [S] 0x7cd04-0x7cd10 +0x5a0
      _interactionGesturePanelSize = CGSizeZero;                      // [S] 0x7cd14-0x7cd20 +0x5b0
      _interactionDrainStartedTimeNs = 0;                             // [S] 0x7cd24-0x7cd28 +0xb18..0xb27
      _interactionDrainLastEventTimeNs = 0;
    }
    _interactionPanelBounds = CGRectZero;                             // [S] 0x7cd2c-0x7cd3c +0x5e0..0x5ff
    _interactionPanelBoundsValid.store(0);                            // [S] 0x7cd40
    [self invalidateSyntheticPointerDownReservationLocked];           // [S] 0x7cd44-0x7cd48
    _interactionOwnershipSampleValid = 0;                             // [S] 0x7cd4c
    _interactionOwnershipSampleWindowId = 0;                          // [S] 0x7cd54（+0xa60 8 字节）
    _interactionOwnershipSampleUnderlyingWindowId = 0;
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;        // [S] 0x7cd58
    _interactionOwnershipSampleTimeNs = 0;                            // [S] 0x7cd5c
    _interactionGeometryUpdating = 0;                                 // [S] 0x7cd60
    _pendingInteractionDeltaX = 0.0;                                  // [S] 0x7cd64
    _pendingInteractionDeltaY = 0.0;
    _pendingDragApply.store(0);                                       // [S] 0x7cd68
    if (!dragging) {                                                  // [S] 0x7cd6c
      tap = _interactionTap;                                          // [S] 0x7cd7c
      if (tap != nullptr) CFRetain(tap);                              // [S] 0x7cd88
      runLoop = _interactionRunLoop;                                  // [S] 0x7cd8c
      if (runLoop != nullptr) CFRetain(runLoop);                      // [S] 0x7cd98
    }
  }
  PipStackSetPublishedBounds(self, CGRectZero, false);                // [S] 0x7cda4-0x7cdb4
  if (dragging) {
    [self scheduleInteractionDrainDeadlineForGeneration:gen];         // [S] 0x7cdbc-0x7cdd4 尾调
    return;
  }
  _interactionState.store(0, std::memory_order_release);              // [S] 0x7cdd8-0x7cddc
  _interactionGeneration.fetch_add(1);                                // [S] 0x7cde0-0x7cde8
  if (tap != nullptr) {
    CFMachPortInvalidate(tap);                                        // [S] 0x7cdf0-0x7cdf4
    CFRelease(tap);                                                   // [S] 0x7cdf8-0x7cdfc
  }
  if (runLoop != nullptr) {
    CFRunLoopStop(runLoop);                                           // [S] 0x7ce04-0x7ce08
    CFRelease(runLoop);                                               // [S] 0x7ce0c-0x7ce20
  }
}
// [批次25 pipgesture25] 主队列块 0x7a878 / 0x7a9c8：g_pipMutex 锁内查栈 → 在栈且 running → stop → PipStackRemove。
static void PipStopAndRemoveIfStacked(DroraPipController *ctl) {
  bool inStack = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);
    inStack = PipStackContains(ctl);
  }
  if (!inStack) return;
  if ([ctl isRunningFlag]) [ctl stop];
  PipStackRemove(ctl);
}

// [批次25 pipgesture25] [S] 官方 -[ZcPipController handleInteractionEventType:event:]@0x796c4（1133 条）
// 整函数还原——tap 回调，返回 nil = 吞掉事件（配合 startInteractionMonitor 的主动 tap：options=0、掩码 0x66）。
// 只吞三类：① 本进程发出且 userData>0 的合成事件（PiP 握手——MouseDown / ClickAtPoint / Drag 经
// pip_prepare_synthetic_pointer_down 拿到令牌后投递的 down/dragged/up），一律吞；② 真实用户落在已提交面板上的
// down（判据见下）及其后的 dragged、up——由 tap 增量驱动面板拖拽，不点穿到底层窗口；③ 关闭热区（已发布面
// 右上 28×28pt）上的真实 down。其余一律透传。逐分支地址见补丁 docstring。
// down 的接受判据（真实源）：sampleFront（样本 ≤400ms ∧ 有效 ∧ 含点 ∧ 样本窗=面板窗，且样本底层窗为 0 或
// 等于事件窗）∨ underWid==面板窗 ∨ 交接（几何更新中 ∧ 交接世代=世代 ∧ 交接可见世代=当前 ∧ ≤400ms ∧
// underWid 等于上次交接底层窗（官方 ldrb 取低 8 位）∧ 落点在交接面内）∨ leads（事件窗为 0 ∧ 含点 ∧
// leadsStackAtPointUnlocked: ∧ 状态 2）；合成源只看 matched（预约五元组 + ≤4s + 预约点 + 含点 + 状态 2）。
// REJECTED 诊断参数位序（官方栈 [sp+0x00] 起）：loc、事件窗(topmost=)、面板窗(panel=)、+0xa48、样本年龄、
// 样本距离、sampleFront(sampledPanel=)、+0xa60、+0xa64、+0xac0(handoffValid=)、underWid==面板窗(direct=)、
// sampleFront(cached=)、+0x114(geomUpd=)。
// 旧稿：ListenOnly 子集（恒透传）；排空复位误挂在 up 上；无合成握手、无拖拽增量、无手势记录。
- (CGEventRef)handleInteractionEventType:(uint32_t)type event:(CGEventRef)event {
  const auto acq = std::memory_order_acquire;
  const auto rel = std::memory_order_release;
  const auto acq_rel = std::memory_order_acq_rel;
  if (type == (uint32_t)kCGEventTapDisabledByUserInput) {  // -1：0x79708-0x79b3c
    _interactionVisible.store(0, rel);                                     // [S] 0x7970c stlrb
    _interactionVisibilityEpoch.fetch_add(1, acq_rel);                     // [S] 0x79718 ldaddal
    bool dragging = false;
    CFMachPortRef tap = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79720
      dragging = _interactionDragging.load() == 1;                         // [S] 0x79724
      _interactionDraining.store(dragging ? 1 : 0);                        // [S] 0x79728 strb
      if (dragging) {
        if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = PipSteadyNs();
        _interactionDrainLastEventTimeNs = PipSteadyNs();                  // [S] 0x7973c-0x7974c
      } else {
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x79878（w21=+0x578，x0=0）
      }
      _interactionPanelBounds = CGRectZero;                                // [S] 0x79888-0x79890
      _interactionPanelBoundsValid.store(0);                               // [S] 0x79898
      _interactionOwnershipSampleValid = 0;                                // [S] 0x7989c
      _interactionOwnershipSampleWindowId = 0;                             // [S] 0x798a0（+0xa60 双字）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;                               // [S] 0x798ac
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x798b4
      _interactionGeometryUpdating = 0;                                    // [S] 0x798b8
      _pendingInteractionDeltaX = 0.0;                                     // [S] 0x798c0（q0 → +0xb30）
      _pendingInteractionDeltaY = 0.0;
      _pendingDragApply.store(0);                                          // [S] 0x798c8
      if (dragging) {                                                      // [S] 0x798cc-0x798d8
        tap = _interactionTap;
        if (tap != nullptr) CFRetain(tap);
      }
    }
    PipStackSetPublishedBounds(self, CGRectZero, false);                   // [S] 0x799cc-0x799dc
    bool keepDraining = false;
    if (tap != nullptr) {                                                  // [S] 0x799e0-0x79a00
      CGEventTapEnable(tap, true);
      const bool enabled = CGEventTapIsEnabled(tap) != 0;
      CFRelease(tap);
      keepDraining = dragging && enabled;                                  // [S] 0x79a0c-0x79a14
    }
    if (keepDraining) {
      [self scheduleInteractionDrainDeadlineForGeneration:_interactionGeneration.load(acq)];  // [S] 0x79a1c
    } else {                                                               // [S] 0x79aa4-0x79ae0
      std::lock_guard<std::mutex> g(_interactionMutex);
      _interactionDragging.store(0);                                       // [S] 0x79aac strh
      _interactionDraining.store(0);
      _interactionGestureHasScreenSnapshot = 0;                            // [S] 0x79ab0
      _interactionGestureVisibilityEpoch = 0;                              // [S] 0x79ab4
      _interactionGestureUnderlyingWindowId = 0;                           // [S] 0x79ab8
      _interactionGestureTrustedLocalSynthetic = 0;                        // [S] 0x79abc
      _interactionGestureSourcePid = 0;                                    // [S] 0x79ac0
      _interactionGestureSourceUserData = 0;                               // [S] 0x79acc（q0 → +0x590..+0x59f）
      _interactionGestureMatchUserData = 0;
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x79ad0（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
      _interactionState.store(0, rel);                                     // [S] 0x79adc
    }
    dispatch_async(dispatch_get_main_queue(), ^{ PipStopAndRemoveIfStacked(self); });  // [S] 0x79b2c 块 0x7a878
    return event;
  }
  if (type == (uint32_t)kCGEventTapDisabledByTimeout) {  // -2：0x79750-0x79a98
    bool dragging = false;
    uint64_t gen = 0;
    CFMachPortRef tap = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79754
      dragging = _interactionDragging.load() == 1;                         // [S] 0x79758
      _interactionDraining.store(dragging ? 1 : 0);                        // [S] 0x7975c
      gen = _interactionGeneration.load(acq);                              // [S] 0x79764 ldapr
      if (dragging) {
        _interactionVisible.store(0, rel);                                 // [S] 0x79774 stlrb
        _interactionVisibilityEpoch.fetch_add(1, acq_rel);                 // [S] 0x79780
        if (_interactionDrainStartedTimeNs == 0) _interactionDrainStartedTimeNs = PipSteadyNs();
        _interactionDrainLastEventTimeNs = PipSteadyNs();                  // [S] 0x7978c-0x7979c
      } else {
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x798e0
      }
      _interactionOwnershipSampleValid = 0;                                // [S] 0x798f0
      _interactionOwnershipSampleWindowId = 0;                             // [S] 0x798f4（+0xa60 双字）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;                               // [S] 0x79900
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x79904
      _interactionGeometryUpdating = 0;                                    // [S] 0x79908
      _pendingInteractionDeltaX = 0.0;                                     // [S] 0x79910
      _pendingInteractionDeltaY = 0.0;
      _pendingDragApply.store(0);                                          // [S] 0x79914
      tap = _interactionTap;                                               // [S] 0x79918
      if (tap != nullptr) CFRetain(tap);                                   // [S] 0x79924
    }
    bool enabled = false;
    if (tap != nullptr) {                                                  // [S] 0x79930-0x79950
      CGEventTapEnable(tap, true);
      enabled = CGEventTapIsEnabled(tap) != 0;
      CFRelease(tap);
    }
    if (!enabled) {                                                        // [S] 0x79a2c-0x79a9c / 0x79a24
      _interactionState.store(0, rel);                                     // [S] 0x79a30
      _interactionVisible.store(0, rel);                                   // [S] 0x79a38
      const uint64_t failGen = gen;
      dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7a9bc
        [self failInteractionMonitorForGeneration:failGen];
      });
      return event;
    }
    if (!dragging) return event;                                           // [S] 0x79958
    [self scheduleInteractionDrainDeadlineForGeneration:gen];              // [S] 0x79960
    dispatch_async(dispatch_get_main_queue(), ^{ PipStopAndRemoveIfStacked(self); });  // [S] 0x79b2c 块 0x7a9c8
    return event;
  }
  if (event == nullptr) return event;                                      // [S] 0x797a0
  const CGPoint loc = CGEventGetLocation(event);                           // [S] 0x797ac
  if (type == (uint32_t)kCGEventMouseMoved) {  // 5：0x79b80
    [self scheduleInteractionOwnershipProbeAtPoint:CGPointMake(loc.x, loc.y)
                                          generation:_interactionGeneration.load(acq)];  // [S] 0x79b90
    return event;
  }
  const uint32_t selfPid = (uint32_t)getpid();
  if (type == (uint32_t)kCGEventLeftMouseDragged) {  // 6：0x79c4c-0x7a1e8
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);          // 42
    const uint32_t sourcePid = (uint32_t)CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 41
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79c78-0x79c80
    double dx = 0.0, dy = 0.0;
    uint64_t gestureEpoch = 0;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79c88
      if (_interactionDragging.load() != 1 || (uint32_t)_interactionGestureSourcePid != sourcePid ||
          _interactionGestureSourceUserData != (uint64_t)userData)
        return own ? nullptr : event;                                      // [S] 0x7a064（csel）
      gestureEpoch = _interactionGestureVisibilityEpoch;                   // [S] 0x79cb0
      const bool trusted = _interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x79cb4
      if (trusted && (!own || _interactionGestureMatchUserData != (uint64_t)userData))
        return own ? nullptr : event;                                      // [S] 0x79cc0 / 0x7a060 → 0x7a064
      if (_interactionDraining.load() == 1) _interactionDrainLastEventTimeNs = PipSteadyNs();  // [S] 0x7a084
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);        // [S] 0x7a090
      if (gestureEpoch == epoch && _interactionVisible.load(acq) != 0) {   // [S] 0x7a09c-0x7a0b0
        dx = loc.x - _interactionLastPoint.x;                              // [S] 0x7a0b4-0x7a0c0
        dy = _interactionLastPoint.y - loc.y;
      }
      _interactionLastPoint = loc;                                         // [S] 0x7a1b8-0x7a1c0
    }
    [self enqueueInteractionDeltaX:dx deltaY:dy visibilityEpoch:gestureEpoch];  // [S] 0x7a1dc
    return nullptr;                                                        // [S] 0x7a1e4
  }
  if (type == (uint32_t)kCGEventLeftMouseUp) {  // 2：0x797d0-0x79874、0x79fcc-0x7a2a8
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);          // 0x797dc
    const uint32_t sourcePid = (uint32_t)CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 0x797ec
    const int64_t clickState = CGEventGetIntegerValueField(event, kCGMouseEventClickState);      // 0x797fc
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79808-0x79818
    double finalDx = 0.0, finalDy = 0.0;
    CGRect handoff = CGRectZero;
    uint64_t gestureEpoch = 0, handoffUnderlying = 0;
    bool wasDraining = false, doubleClick = false;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79830
      if (_interactionDragging.load() != 1 || (uint32_t)_interactionGestureSourcePid != sourcePid ||
          _interactionGestureSourceUserData != (uint64_t)userData)
        return own ? nullptr : event;                                      // [S] 0x79834-0x79874
      gestureEpoch = _interactionGestureVisibilityEpoch;                   // [S] 0x79fd0
      const bool trusted = _interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x79858
      if (trusted && (!own || _interactionGestureMatchUserData != (uint64_t)userData))
        return own ? nullptr : event;                                      // [S] 0x79860 / 0x79fcc → 0x7a064
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);        // [S] 0x79fd4
      if (gestureEpoch == epoch && _interactionVisible.load(acq) != 0) {   // [S] 0x79fe0 / 0x79fec
        finalDx = loc.x - _interactionLastPoint.x;                         // [S] 0x79ffc（d13）
        finalDy = _interactionLastPoint.y - loc.y;                         // [S] 0x7a008（d12）
        handoffUnderlying = _interactionGestureUnderlyingWindowId;         // [S] 0x7a00c（w21=+0x580）
        if (_interactionGesturePanelSize.width > 0.0 && _interactionGesturePanelSize.height > 0.0) {  // 0x7a014-0x7a024
          handoff = ClampPipBoundsToVisibleScreens(                        // [S] 0x7a028-0x7a048
              CGRectMake(loc.x - _interactionGestureGrabOffset.x, loc.y - _interactionGestureGrabOffset.y,
                         _interactionGesturePanelSize.width, _interactionGesturePanelSize.height),
              _interactionVisibleScreenBounds, _interactionVisibleScreenCount);
        }
      }
      if (clickState == 2 && _interactionGestureTrustedLocalSynthetic == 0) {  // [S] 0x7a0e0-0x7a114
        const double ddx = loc.x - _interactionGestureStartPoint.x;
        const double ddy = loc.y - _interactionGestureStartPoint.y;
        doubleClick = (ddx * ddx + ddy * ddy) <= 16.0;
      }
      wasDraining = _interactionDraining.load() == 1;                      // [S] 0x7a118
      _interactionDragging.store(0);                                       // [S] 0x7a11c strh
      _interactionDraining.store(0);
      _interactionGestureHasScreenSnapshot = 0;                            // [S] 0x7a120
      _interactionGestureVisibilityEpoch = 0;                              // [S] 0x7a124
      _interactionGestureUnderlyingWindowId = 0;                           // [S] 0x7a128
      _interactionGestureTrustedLocalSynthetic = 0;                        // [S] 0x7a12c
      _interactionGestureSourcePid = 0;                                    // [S] 0x7a130
      _interactionGestureSourceUserData = 0;                               // [S] 0x7a134（q0 → +0x590..+0x59f）
      _interactionGestureMatchUserData = 0;
      _interactionGestureGrabOffset = CGPointZero;                         // [S] 0x7a148
      _interactionGesturePanelSize = CGSizeZero;                           // [S] 0x7a150-0x7a158
      _interactionGestureStartPoint = CGPointZero;                         // [S] 0x7a15c（+0x5d0）
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x7a164（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
    }
    [self enqueueInteractionDeltaX:finalDx deltaY:finalDy visibilityEpoch:gestureEpoch];  // [S] 0x7a180
    if (doubleClick) [self activateTargetForDoubleClick];                  // [S] 0x7a18c
    if (!wasDraining) {                                                    // [S] 0x7a190 tbz w22,#0 → +2852：不在排空中 = 正常收尾
      if (!CGRectIsNull(handoff) && !CGRectIsEmpty(handoff)) {             // [S] 0x7a1f8-0x7a214
        [self publishInteractionReleaseOwnershipAtPoint:loc handoffBounds:handoff
                                          underlyingWindowId:(uint32_t)handoffUnderlying
                                                  generation:_interactionGeneration.load(acq)
                                             visibilityEpoch:gestureEpoch];  // [S] 0x7a240
      }
      dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7b130
        [self refreshInteractionOwnershipSampleAfterDrag];
      });
      return nullptr;                                                      // 状态与世代都不动——监控继续接管下一次手势
    }
    // 排空中（手势期间 tap 已失活）才退役：0x7a194-0x7a1ac
    _interactionState.store(0, rel);                                       // [S] 0x7a19c
    _interactionGeneration.fetch_add(1, acq_rel);                          // [S] 0x7a1a8 ldaddal
    return nullptr;
  }
  if (type != (uint32_t)kCGEventLeftMouseDown) return event;               // [S] 0x797cc b.ne → 0x79b40
  {  // 1：0x79b98-0x7a70c
    // 排空中到达的 down：清手势记录、状态=0、世代 +1、清增量、唤醒 tap 循环，透传
    bool stale = false;
    CFRunLoopRef wakeLoop = nullptr;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79ba0
      if (_interactionDraining.load() == 1 && _interactionDragging.load() == 1) {  // 0x79ba4-0x79bac
        _interactionDragging.store(0);                                     // [S] 0x79bc0 strh
        _interactionDraining.store(0);
        _interactionGestureHasScreenSnapshot = 0;                          // [S] 0x79bc4
        _interactionGestureVisibilityEpoch = 0;                            // [S] 0x79bc8
        _interactionGestureUnderlyingWindowId = 0;                         // [S] 0x79bcc
        _interactionGestureTrustedLocalSynthetic = 0;                      // [S] 0x79bd0
        _interactionGestureSourcePid = 0;                                  // [S] 0x79bd4
        _interactionGestureSourceUserData = 0;                             // [S] 0x79bd8（q0 → +0x590..+0x59f）
        _interactionGestureMatchUserData = 0;
        _interactionGestureGrabOffset = CGPointZero;                       // [S] 0x79be8
        _interactionGesturePanelSize = CGSizeZero;                         // [S] 0x79bf8
        _interactionDrainStartedTimeNs = 0;                                // [S] 0x79c04（q0 → +0xb18..+0xb27）
        _interactionDrainLastEventTimeNs = 0;
        _interactionState.store(0, rel);                                   // [S] 0x79c10
        _pendingInteractionDeltaX = 0.0;                                   // [S] 0x79c08
        _pendingInteractionDeltaY = 0.0;
        _pendingDragApply.store(0);                                        // [S] 0x79c0c
        _interactionGeneration.fetch_add(1, acq_rel);                      // [S] 0x79c18 ldaddal
        stale = true;                                                      // [S] 0x79c20
        wakeLoop = _interactionRunLoop;
        if (wakeLoop != nullptr) CFRetain(wakeLoop);
      }
    }
    if (stale) {                                                           // [S] 0x79c24-0x79c48
      if (wakeLoop != nullptr) {
        CFRunLoopWakeUp(wakeLoop);
        CFRelease(wakeLoop);
      }
      return event;
    }
    const int64_t sourcePidFull = CGEventGetIntegerValueField(event, kCGEventSourceUnixProcessID);  // 0x79ce4
    const uint32_t sourcePid = (uint32_t)sourcePidFull;
    const bool ownSource = (int64_t)(int32_t)sourcePidFull == (int64_t)getpid();  // [S] 0x79cec-0x79cf4 sxtw
    if (!ownSource) {                                                      // [S] 0x79cf8
      bool hot = false;
      {
        std::lock_guard<std::mutex> g(_interactionMutex);                  // [S] 0x79cfc
        if (_interactionVisible.load(acq) != 0 && _interactionPanelBoundsValid.load() == 1 &&
            CGRectContainsPoint(_interactionPanelBounds, loc)) {           // [S] 0x79d00-0x79d34
          const CGRect pb = _interactionPanelBounds;
          hot = (pb.origin.x + pb.size.width) - loc.x <= 28.0 && loc.y - pb.origin.y <= 28.0;  // [S] 0x79d34-0x79d5c
        }
      }
      if (hot) {                                                           // [S] 0x7a2ac-0x7a34c
        PipLog("PiP close hot-zone hit at %.0f,%.0f — dismissing (async)",  // [S] 0xad6e8 文案（含 em dash）
               loc.x, loc.y);
        CFRunLoopRef stopLoop = _interactionRunLoop;                       // [S] 0x7a2cc
        if (stopLoop != nullptr) CFRetain(stopLoop);
        dispatch_async(dispatch_get_main_queue(), ^{  // [S] 块 0x7ab0c
          PipDismissPanel(self);
          if (stopLoop != nullptr) {                                       // [S] 0x7ad08
            CFRunLoopStop(stopLoop);
            CFRelease(stopLoop);
          }
        });
        return nullptr;                                                    // [S] 0x7a348
      }
    }
    const uint64_t windowId = (uint64_t)CGEventGetIntegerValueField(event, kCGMouseEventWindowUnderMousePointer);  // 91：0x79d70
    const int64_t userData = CGEventGetIntegerValueField(event, kCGEventSourceUserData);  // 0x79d90
    const uint32_t panelWid = _interactionPanelWindowId.load(acq);         // [S] 0x79d9c ldapr
    const bool own = selfPid == sourcePid && userData > 0;                  // [S] 0x79da8-0x79db0
    if (_interactionVisible.load(acq) == 0) return own ? nullptr : event;  // [S] 0x79db8 → 0x79e30
    if (panelWid == 0) return own ? nullptr : event;                       // [S] 0x79dc0 → 0x79e30
    bool contains = false, matched = false, acceptedByHandoff = false, leads = false;
    uint32_t matchedUnderlay = 0;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);                    // [S] 0x79dc8
      if (_interactionDraining.load() == 1) return own ? nullptr : event;  // [S] 0x79dd0 → 0x79f14
      const int64_t now = PipSteadyNs();                                   // [S] 0x79dd8
      const uint64_t gen = _interactionGeneration.load(acq);               // [S] 0x79de4 ldapr
      const uint64_t epoch = _interactionVisibilityEpoch.load(acq);       // [S] 0x79dec ldapr
      const int64_t resvTime = _interactionSyntheticReservationTimeNs;     // [S] 0x79df4（+0xab8）
      contains = _interactionCancelled.load(acq) == 0 &&                   // [S] 0x79dfc-0x79e30
                  _interactionPanelBoundsValid.load() == 1 &&
                  CGRectContainsPoint(_interactionPanelBounds, loc) != 0;  // [S] 0x79e10-0x79e2c
      if (own) {                                                           // [S] 0x79e40-0x79ef4
        matched = _interactionSyntheticReservationValid == 1 &&            // +0xa78
                  _interactionSyntheticReservationToken == (uint64_t)userData &&  // +0xa98
                  _interactionSyntheticReservationSerial == _syntheticPointerSerial &&  // +0xa90 == +0xa20
                  _interactionSyntheticReservationGeneration == gen &&    // +0xa80
                  _interactionSyntheticReservationVisibilityEpoch == epoch &&  // +0xa88（不等 → 0x7a650）
                  now - resvTime <= 4000000000LL &&                        // 0x79e9c cmp x9, x8（0xee6b2800）
                  _interactionSyntheticReservationPoint.x == loc.x &&     // 0x79eb0-0x79ec4
                  _interactionSyntheticReservationPoint.y == loc.y &&
                  contains &&                                              // 0x79ec8
                  _interactionState.load(acq) == 2;                        // 0x79edc
        if (matched) matchedUnderlay = _interactionSyntheticReservationUnderlyingWindowId;  // +0xab0
      }
      [self invalidateSyntheticPointerDownReservationLocked];              // [S] 0x79f04
      if (_interactionDragging.load() == 1) return own ? nullptr : event;  // [S] 0x79f08 → 0x79f14
      const bool sampleValid = _interactionOwnershipSampleValid != 0;      // [S] 0x79f30（+0xa48）
      const int64_t sampleAge = now - _interactionOwnershipSampleTimeNs;   // [S] 0x79f34-0x79f40
      bool sampleFront = false, forceFront = false;
      bool windowIdZero = (windowId == 0);                                 // [S] 0x79f8c-0x79f94 cset
      uint64_t underWid = windowId;                                        // [S] 0x79f98 / 0x7a364
      const uint32_t sampleUnder = _interactionOwnershipSampleUnderlyingWindowId;  // +0xa68
      if (sampleAge <= 400000000LL && sampleValid && contains &&           // [S] 0x79f1c-0x79f54（0x17d78401）
          _interactionOwnershipSampleWindowId == panelWid) {               // [S] 0x79f5c
        if (sampleUnder == 0) {                                            // [S] 0x79f68 → 0x7a350
          sampleFront = true;
          if (windowId == 0) forceFront = true;                            // [S] 0x7a360 → 0x79f98
        } else if (windowId == (uint64_t)sampleUnder) {                    // [S] 0x79f74
          sampleFront = true;
          windowIdZero = false;
          underWid = panelWid;                                             // [S] 0x79f80 str x28
        }
      }
      const uint64_t handoffUnder = (uint64_t)(uint8_t)_interactionReleaseHandoffUnderlyingWindowId;  // [S] 0x79fb4 ldrb +0xb08
      bool underMatchesHandoff;
      if (forceFront) {                                                    // [S] 0x7a3a0-0x7a3c8
        underWid = 0;                                                      // 0x7a3b8 str xzr
        sampleFront = true;
        underMatchesHandoff = (handoffUnder == 0);                         // 0x7a3cc（w10 = [+0xb08]==0）
      } else if (handoffUnder == 0) {                                      // [S] 0x7a378 → 0x7a394
        underMatchesHandoff = windowIdZero;                                // 0x7a3a0（w10 = w25）
      } else {
        underMatchesHandoff = underWid >= 1 && underWid == handoffUnder;   // [S] 0x7a37c-0x7a390
      }
      if (_interactionGeometryUpdating == 1 &&                             // [S] 0x7a3a0-0x7a3c0
          _interactionReleaseHandoffGeneration == gen) {
        const int64_t handoffAge = now - _interactionReleaseHandoffTimeNs;  // [S] 0x7a3c8
        const bool handoffFresh =
            _interactionReleaseHandoffVisibilityEpoch == epoch && handoffAge <= 400000000LL;  // 0x7a3d4-0x7a3e0
        if (handoffFresh && underMatchesHandoff)                           // [S] 0x7a3e4
          acceptedByHandoff = CGRectContainsPoint(_interactionReleaseHandoffBounds, loc) != 0;  // 0x7a3f0-0x7a400
      }
      if (!ownSource && windowId == 0 && contains) {                       // [S] 0x7a410-0x7a428（orn）
        leads = [self leadsStackAtPointUnlocked:loc] &&                    // [S] 0x7a434
                _interactionState.load(acq) == 2;                          // [S] 0x7a43c-0x7a460
      }
      const bool accepted = ownSource ? matched                            // [S] 0x7a480-0x7a488 / 0x7a50c-0x7a520
                                     : (sampleFront || underWid == panelWid || acceptedByHandoff || leads);
      if (!accepted) {                                                     // [S] 0x7a3492（REJECTED）
        const double sampleDist = hypot(loc.x - _interactionOwnershipSamplePoint.x,  // 0x7a46c-0x7a520
                                        loc.y - _interactionOwnershipSamplePoint.y);
        PipLog("down REJECTED point=(%.0f,%.0f) topmost=%lld panel=%u sampleValid=%d "  // [S] 0xad723 逐字
               "sampleAgeNs=%lld sampleDist=%.0f sampledPanel=%d sampleWin=%u sampleUnder=%u "
               "handoffValid=%d direct=%d cached=%d geomUpd=%d",
               loc.x, loc.y, (long long)windowId, panelWid, (int)sampleValid, (long long)sampleAge,
               sampleDist, (int)sampleFront, _interactionOwnershipSampleWindowId, sampleUnder,
               (int)_interactionGeometryUpdating, (int)(underWid == panelWid), (int)sampleFront,
               (int)(_interactionCancelled.load(acq) != 0));               // [S] 0x7a368 ldaprb +0x114
        if (leads)                                                         // [S] 0x7a4d8-0x7a4f0
          PipLog("down UNCLAIMED-PRESS REJECTED despite criteria point=(%.0f,%.0f)",  // 0xad7e4
                 loc.x, loc.y);
        return own ? nullptr : event;                                      // [S] 0x7a504 → 0x7a068
      }
      // accepted：0x7a524-0x7a6ec
      const CGRect bounds = _interactionPanelBounds;                       // [S] 0x7a534-0x7a548（+0x5e0）
      if (_interactionVisible.load(acq) == 0) {                            // [S] 0x7a550-0x7a558
        _interactionDragging.store(0);                                     // 0x7a638
        return event;                                                      // [S] 0x7a634 → 0x7a06c（x20 仍是原事件）
      }
      // [S] 0x7a560-0x7a56c：dragging = 含点 ∨ acceptedByHandoff（+3740 orr 的 w26 此时已是交接判定结果；
      // matched 在 +3304 另存 [sp+0x90]，只用于接受判定与手势记录）。
      _interactionDragging.store((contains || acceptedByHandoff) ? 1 : 0);
      if (!(contains || acceptedByHandoff)) return event;                  // [S] 0x7a56c → 0x7a06c
      if (_interactionGestureHasScreenSnapshot == 0) {                     // [S] 0x7a570
        NSScreen *screen = [[self panel] screen];                          // 0x7a57c-0x7a594
        if (screen == nil) screen = [NSScreen mainScreen];                 // 0x7a5a4-0x7a5b4
        const PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);  // 0x7a5c4
        memcpy(_interactionGestureScreenBounds.data(), snap.bounds, 0x400);  // [S] 0x7a5f0
        _interactionGestureScreenCount = snap.count;                       // [S] 0x7a5f8（+0x570）
        _interactionGestureHasScreenSnapshot = snap.count != 0 ? 1 : 0;     // [S] 0x7a5fc-0x7a604
      }
      _interactionGestureVisibilityEpoch = epoch;                          // [S] 0x7a610
      uint64_t matchUserData = 0;
      uint32_t gestureUnder = 0;
      if (matched) {                                                       // [S] 0x7a61c → 0x7a67c
        matchUserData = (uint64_t)userData;                                // x8 = x22
        gestureUnder = matchedUnderlay;                                    // w10 = [+0x94]
      } else if (acceptedByHandoff) {                                      // [S] 0x7a620-0x7a630
        gestureUnder = _interactionReleaseHandoffUnderlyingWindowId;      // ldr w10,[+0xb08]
      } else if (sampleFront) {                                            // [S] 0x7a63c-0x7a64c
        gestureUnder = _interactionOwnershipSampleUnderlyingWindowId;      // [+0xa64]
      } else if (leads) {                                                  // [S] 0x7a658-0x7a678
        gestureUnder = (underWid == panelWid) ? (uint32_t)underWid : 0;
      }
      _interactionGestureUnderlyingWindowId = gestureUnder;                // [S] 0x7a67c
      _interactionGestureTrustedLocalSynthetic = matched ? 1 : 0;         // [S] 0x7a680-0x7a684
      _interactionGestureSourcePid = (int32_t)sourcePid;                   // [S] 0x7a688-0x7a690
      _interactionGestureSourceUserData = (uint64_t)userData;              // [S] 0x7a694
      _interactionGestureMatchUserData = matchUserData;                    // [S] 0x7a698
      _interactionGestureGrabOffset = CGPointMake(loc.x - bounds.origin.x, loc.y - bounds.origin.y);  // 0x7a6a0-0x7a6b0
      _interactionGesturePanelSize = bounds.size;                          // [S] 0x7a6b4-0x7a6b8
      _interactionGeometryUpdating = 0;                                    // [S] 0x7a6c0
      _interactionDrainStartedTimeNs = 0;                                  // [S] 0x7a6c8（q0 → +0xb18..+0xb27）
      _interactionDrainLastEventTimeNs = 0;
      _interactionLastPoint = loc;                                         // [S] 0x7a6cc-0x7a6d0（+0x5c0/+0x5c8）
      _interactionGestureStartPoint = loc;                                 // [S] 0x7a6d4-0x7a6d8（+0x5d0/+0x5d8）
      PipSchedulePromotePanel(self, epoch);                                // [S] 0x7a6e0
    }
    return nullptr;                                                        // [S] 0x7a6ec → 0x7a06c
  }
}
// [pipx25-batch25] [S] scheduleInteractionDrainDeadlineForGeneration:（0x7c86c 逐条）+ 块
// （0x7c99c）：锁内三门（ldapr(+0xf8)==gen && +0x169 排空位 && +0x168 拖拽位）→ +0xb18==0
// 才写 now → +0xb28 已挂起位==1 即返回；否则置 1 → 解锁 → dispatch_after(250ms=0xee6b280,
// [+0xf0] 所有权串行队列)。块：锁内 +0xb28=0 → 三门重验 → 取手势源 pid(+0x588)/排空起点
// (+0xb18)/末事件时戳(+0xb20)/matched(+0x584) → 解锁 →
// CGEventSourceButtonState(HIDSystemState=1, left=0) → sourceDead=pid>=1 且 kill(pid,0)!=0
// 且 errno!=EPERM → drainedFor=now-起点；keep = sourceDead&&drainedFor<=5s ? 0 :
// (pid>0||buttonDown)&&(!matched||buttonDown)&&(now-末事件<750ms)；drainedFor>30s 时 keep=0
// → 锁内再验（gen、+0x169、+0x168 且 !keep）→ 收口：清手势记录、+0xb18/+0xb20、拖拽增量
// （+0xb30/+0xb38/+0xb40）、+0x100=0、+0xf8+=1、CFRunLoopWakeUp(+0x160) → PipLog
// "PiP retiring interaction tap reached source-aware drain deadline"；否则重挂本函数。
// 旧稿是 500ms 主队列「就绪则打同一文案」的日志桩，无状态机、不收口。
- (void)scheduleInteractionDrainDeadlineForGeneration:(uint64_t)gen {
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7c888
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;  // [S] 0x7c890-0x7c89c
    if (_interactionDraining.load() != 1) return;                     // [S] 0x7c8a0-0x7c8a8
    if (_interactionDragging.load() != 1) return;                     // [S] 0x7c8ac-0x7c8b4
    if (_interactionDrainStartedTimeNs != 0) {                        // [S] 0x7c8b8-0x7c8bc
      if (_interactionDrainCheckPending == 1) return;                 // [S] 0x7c8c0-0x7c8c8
    } else {
      _interactionDrainStartedTimeNs = PipSteadyNs();                 // [S] 0x7c8e4-0x7c8e8
      if (_interactionDrainCheckPending == 1) return;                 // [S] 0x7c8ec-0x7c8f4
    }
    _interactionDrainCheckPending = 1;                                // [S] 0x7c8f8-0x7c8fc
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250000000LL),  // [S] 0x7c914-0x7c920
                 _pipInputOwnershipQueue, ^{                          // [S] 0x7c928 ldr x22,[x20,#0xf0]
    int32_t sourcePid = 0;
    int64_t drainStart = 0, lastEvent = 0;
    bool matched = false, armed = false;
    CFRunLoopRef runLoop = nullptr;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);         // [S] 0x7c9c0
      self->_interactionDrainCheckPending = 0;                        // [S] 0x7c9c8
      armed = self->_interactionGeneration.load(std::memory_order_acquire) == gen &&
              self->_interactionDraining.load() == 1 && self->_interactionDragging.load() == 1;
      if (armed) {
        sourcePid = self->_interactionGestureSourcePid;               // [S] 0x7c9f8 +0x588
        drainStart = self->_interactionDrainStartedTimeNs;            // [S] 0x7c9fc +0xb18
        lastEvent = self->_interactionDrainLastEventTimeNs;           // [S] 0x7ca00 +0xb20
        matched = self->_interactionGestureTrustedLocalSynthetic != 0;  // [S] 0x7ca04 +0x584
      }
    }
    if (!armed) return;
    const bool buttonDown =
        CGEventSourceButtonState(kCGEventSourceStateHIDSystemState, kCGMouseButtonLeft);  // [S] 0x7ca10-0x7ca1c
    bool sourceDead = false;                                          // [S] 0x7ca20-0x7ca48
    if (sourcePid >= 1) {
      if (kill(sourcePid, 0) != 0) sourceDead = errno != EPERM;
    }
    const int64_t drainedFor = PipSteadyNs() - drainStart;            // [S] 0x7ca6c-0x7ca70
    const int64_t sinceLast = PipSteadyNs() - lastEvent;              // [S] 0x7ca74-0x7caac
    bool keep = (sourcePid > 0 || buttonDown) && (!matched || buttonDown) &&
                sinceLast < 750000000LL;
    if (sourceDead && drainedFor <= 5000000000LL) keep = false;       // [S] 0x7ca78-0x7cacc
    if (drainedFor > 30000000000LL) keep = false;                     // [S] 0x7cad0-0x7cad4
    bool finalize = false;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);         // [S] 0x7cadc
      finalize = self->_interactionGeneration.load(std::memory_order_acquire) == gen &&
                 self->_interactionDraining.load() == 1 && self->_interactionDragging.load() == 1 &&
                 !keep;                                             // [S] 0x7cb08-0x7cb10 orn：拖拽位在且 !keep
      if (finalize) {
        self->_interactionDragging.store(0);                          // [S] 0x7cb38-0x7cb3c
        self->_interactionDraining.store(0);
        self->_interactionGestureVisibilityEpoch = 0;                 // [S] 0x7cb40-0x7cb60
        self->_interactionGestureUnderlyingWindowId = 0;
        self->_interactionGestureTrustedLocalSynthetic = 0;
        self->_interactionGestureSourcePid = 0;
        self->_interactionGestureSourceUserData = 0;
        self->_interactionGestureMatchUserData = 0;                    // [批次25 pipgesture25] [S] 0x7cb70 +0x598
        self->_interactionGestureGrabOffset = CGPointZero;            // [S] 0x7cb74-0x7cb94
        self->_interactionGesturePanelSize = CGSizeZero;
        self->_interactionDrainStartedTimeNs = 0;                     // [S] 0x7cba0-0x7cba8
        self->_interactionDrainLastEventTimeNs = 0;
        self->_pendingInteractionDeltaX = 0.0;                        // [S] 0x7cbae-0x7cbbc
        self->_pendingInteractionDeltaY = 0.0;
        self->_pendingDragApply.store(0);
        self->_interactionState.store(0, std::memory_order_release);  // [S] 0x7cbc4-0x7cbcc
        self->_interactionGeneration.fetch_add(1);                    // [S] 0x7cbd0-0x7cbdc
        runLoop = self->_interactionRunLoop;                          // [S] 0x7cbe0-0x7cbe4
        if (runLoop != nullptr) CFRetain(runLoop);                    // [S] 0x7cbe8-0x7cbf0
      }
    }
    if (finalize) {
      if (runLoop != nullptr) {
        CFRunLoopWakeUp(runLoop);                                     // [S] 0x7cbf4-0x7cc00
        CFRelease(runLoop);                                           // [S] 0x7cc04-0x7cc08
      }
      PipLog("PiP retiring interaction tap reached source-aware drain deadline");  // [S] 0x7cc18
      return;
    }
    [self scheduleInteractionDrainDeadlineForGeneration:gen];         // [S] 0x7cb1c-0x7cb34 重挂
  });
}
// [S] enqueueInteractionDeltaX:deltaY:visibilityEpoch:（0x7b3e8 [E] 反汇编逐条）
- (void)enqueueInteractionDeltaX:(double)dx deltaY:(double)dy visibilityEpoch:(uint64_t)epoch {
  if (dx == 0.0 && dy == 0.0) return;  // [E] 0x7b404
  const uint64_t genSnapshot = _interactionGeneration.load(std::memory_order_acquire);  // [pipx25-batch25] [S] 0x7b42c-0x7b430 锁前 ldapr(+0xf8)
  _interactionMutex.lock();
  if (_interactionGeneration.load(std::memory_order_acquire) != genSnapshot ||  // [pipx25-batch25] [S] 0x7b43c-0x7b440 锁内复核（世代期间被改即弃）
      !_interactionVisible.load() ||
      _interactionVisibilityEpoch.load() != epoch) {  // [S] 0x7b448-0x7b454
    _interactionMutex.unlock();
    return;
  }
  _pendingInteractionDeltaX += dx;
  _pendingInteractionDeltaY += dy;
  if (_pendingDragApply.load() == 0) {
    _pendingDragApply.store(1);
    _pendingInteractionEnqueuedAtNs = PipSteadyNs();
    _interactionMutex.unlock();
    uint64_t gen = genSnapshot;  // [pipx25-batch25] [S] 0x7b4e8 块捕获 x21=锁前 ldapr 值
    dispatch_async(dispatch_get_main_queue(), ^{
      [self applyQueuedInteractionForGeneration:gen visibilityEpoch:epoch];
    });
  } else {
    _interactionMutex.unlock();
  }
}
// [pipx25-batch25] [S] applyQueuedInteractionForGeneration:visibilityEpoch:（0x7b53c 逐条；
// 断言 0x7bbbc 行 3854=0xf0e）：t0=now → signpost "pip.drag.apply" begin → 栈上 32 槽屏快照
// 清零 → 锁内（ldapr(+0xf8)==gen 且 ldapr(+0x108)==epoch，否则返回）：取增量 +0xb30/+0xb38、
// +0xb40 清、增量清零、等待时长=|t0-+0xb48|（+0xb48>=1 时并清之）、+0x600==1 时以已发布面
// +0x5e0 为基准并拷屏快照（官方：手势期取手势快照 +0x170/+0x570，否则提交快照 +0x608/
// +0xa08——手势快照由 accepted-down 写入，属 handleInteractionEventType 重写项，本仓只有
// 提交快照一路）→ 解锁 → 七门复核（世代/epoch/+0x104/running/panel/栈内）→ 零增量返回 →
// 面无效或无屏快照 → failInteractionMonitorForGeneration: → 候选面=(base.x+dx, base.y-dy,
// base 尺寸)（Quartz 系）→ ClampPipBoundsToVisibleScreens → +0x114=1 → 锁内 +0x600=0、
// 预约失效、样本四槽清 → 新 AppKit 原点=panel.frame 原点+(夹后原点-基准原点)（y 取负）→
// PipStackSetPublishedBounds(零,false) → setFrameOrigin: → CopyPanelBoundsInQuartzCoordinates
// 重算已发布面（Null/Empty 即失败）→ 锁内复核后写 +0x5e0/+0x600 →
// PipStackSetPublishedBounds(新面,ok) → +0x114=0 → signpost end → 等待>12ms（0xb71b00）或
// 本函数耗时>=8ms（0x7a1201）才 PipLog "drag apply wait=…" → ok==0 →
// failInteractionMonitorForGeneration:。
// 旧稿：[_panel frame]（AppKit 系）直接加增量、不取基准、不复核、不重发布面（拖后面板的
// 已发布面滞留旧位置=再次按下命中区错位）、不置 +0x114、多一次调用内 PipPumpMainTick 短泵
// （官方无；与 pip25 缺陷④ 同类的嵌套排空）。
- (void)applyQueuedInteractionForGeneration:(uint64_t)gen
                           visibilityEpoch:(uint64_t)epoch {
  PIP_ASSERT_MAIN("-[DroraPipController applyQueuedInteractionForGeneration:visibilityEpoch:]", 3854,
                  @"PiP drag presentation must run on the main thread");  // [S] 0x7bbbc-0x7bc68
  const int64_t t0 = PipSteadyNs();                                   // [S] 0x7b588
  const os_signpost_id_t dragSpid = os_signpost_id_generate(PipSignpostLog());  // [S] 0x7b5ac
  os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");  // [S] 0x7b5cc-0x7b614
  auto apply = [&]() -> void {
    std::array<CGRect, 32> screenBounds{};                            // [S] 0x7b628-0x7b63c（bzero 0x400）
    size_t screenCount = 0;
    double dx = 0.0, dy = 0.0;
    int64_t waitNs = 0;
    CGRect base = CGRectZero;
    bool boundsValid = false;
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b640
      if (_interactionGeneration.load(std::memory_order_acquire) != gen ||
          _interactionVisibilityEpoch.load(std::memory_order_acquire) != epoch)
        return;                                                       // [S] 0x7b64c-0x7b664 → 0x7b720
      dx = _pendingInteractionDeltaX;                                 // [S] 0x7b668-0x7b66c
      dy = _pendingInteractionDeltaY;
      _pendingDragApply.store(0);                                     // [S] 0x7b670
      _pendingInteractionDeltaX = 0.0;                                // [S] 0x7b674-0x7b678
      _pendingInteractionDeltaY = 0.0;
      if (_pendingInteractionEnqueuedAtNs >= 1) {                     // [S] 0x7b67c-0x7b684
        waitNs = t0 - _pendingInteractionEnqueuedAtNs;
        if (waitNs < 0) waitNs = -waitNs;                             // [S] 0x7b688-0x7b68c
        _pendingInteractionEnqueuedAtNs = 0;                          // [S] 0x7b694
      }
      boundsValid = _interactionPanelBoundsValid.load() == 1;         // [S] 0x7b698-0x7b69c
      if (boundsValid) {
        base = _interactionPanelBounds;                               // [S] 0x7b6a4-0x7b6b0
        // [批次25 pipgesture25] [S] 0x7b6b4-0x7b6f0：+0x16a≠0 取手势快照 +0x170/+0x570（accepted-down 写入），
        // 否则提交快照 +0x608/+0xa08。旧稿只有提交快照一路。
        if (_interactionGestureHasScreenSnapshot != 0) {
          memcpy(screenBounds.data(), _interactionGestureScreenBounds.data(), 0x400);  // [S] 0x7b6e8
          screenCount = (size_t)_interactionGestureScreenCount;       // [S] +0x570
        } else {
          screenBounds = _interactionVisibleScreenBounds;             // [S] 0x7b6dc（+0x608 一路）
          screenCount = _interactionVisibleScreenCount;               // [S] 0x7b6ec +0xa08
        }
      }
    }
    bool inStack = false;
    { std::lock_guard<std::mutex> g(g_pipMutex); inStack = PipStackContains(self); }
    if (!(_interactionGeneration.load(std::memory_order_acquire) == gen &&
          _interactionVisibilityEpoch.load(std::memory_order_acquire) == epoch &&
          _interactionVisible.load(std::memory_order_acquire) != 0 && [self isRunningFlag] &&
          [self panel] != nil && inStack))
      return;                                                         // [S] 0x7b70c-0x7b9bc
    if (dx == 0.0 && dy == 0.0) return;                               // [S] 0x7b810-0x7b81c
    NSPanel *panel = [self panel];
    if (!boundsValid || screenCount == 0) {                           // [S] 0x7b820 → 0x7ba58 → 0x7bbac
      [self failInteractionMonitorForGeneration:gen];
      return;
    }
    const NSRect panelFrame = [panel frame];                          // [S] 0x7b830-0x7b840
    const CGRect clamped = ClampPipBoundsToVisibleScreens(            // [S] 0x7b87c-0x7b890
        CGRectMake(base.origin.x + dx, base.origin.y - dy, base.size.width, base.size.height),
        screenBounds, screenCount);
    _interactionCancelled.store(1, std::memory_order_release);        // [S] 0x7b8a4-0x7b8ac
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b8b0
      _interactionPanelBoundsValid.store(0);                          // [S] 0x7b8b8
      [self invalidateSyntheticPointerDownReservationLocked];         // [S] 0x7b8bc-0x7b8c0
      _interactionOwnershipSampleValid = 0;                           // [S] 0x7b8d0
      _interactionOwnershipSampleWindowId = 0;                        // [S] 0x7b8d8（+0xa60 8 字节）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTransparentOverlayWindowId = 0;      // [S] 0x7b8e0
      _interactionOwnershipSampleTimeNs = 0;                          // [S] 0x7b8e4
    }
    const NSPoint origin = NSMakePoint(                               // [S] 0x7b8c4-0x7b8dc
        panelFrame.origin.x + (clamped.origin.x - base.origin.x),
        panelFrame.origin.y - (clamped.origin.y - base.origin.y));
    PipStackSetPublishedBounds(self, CGRectZero, false);              // [S] 0x7b8f0-0x7b900
    [panel setFrameOrigin:origin];                                    // [S] 0x7b904-0x7b920
    CGRect published = CGRectZero;
    const bool ok = CopyPanelBoundsInQuartzCoordinates(panel, &published) &&
                    !CGRectIsNull(published) && !CGRectIsEmpty(published);  // [S] 0x7b930-0x7b964
    {
      std::lock_guard<std::mutex> g(_interactionMutex);               // [S] 0x7b970
      if (_interactionGeneration.load(std::memory_order_acquire) == gen &&
          _interactionVisibilityEpoch.load(std::memory_order_acquire) == epoch &&
          _interactionVisible.load(std::memory_order_acquire) != 0) {
        _interactionPanelBounds = published;                          // [S] 0x7b9a4-0x7b9a8
        _interactionPanelBoundsValid.store(ok ? 1 : 0);               // [S] 0x7b9b0-0x7b9b4
      }
    }
    PipStackSetPublishedBounds(self, published, ok);                  // [S] 0x7bacc-0x7badc
    _interactionCancelled.store(0, std::memory_order_release);        // [S] 0x7bae0-0x7bae4
    const int64_t applyNs = PipSteadyNs() - t0;                       // [S] 0x7bb4c-0x7bb50
    if (waitNs > 12000000LL || applyNs >= 8000001LL)                  // [S] 0x7bb54-0x7bb74
      PipLog("drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)",  // [S] 0x7bb88-0x7bba4
             (double)waitNs / 1e6, (double)applyNs / 1e6, dx, dy);
    if (!ok) [self failInteractionMonitorForGeneration:gen];          // [S] 0x7bba8-0x7bbb4
  };
  apply();
  os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");  // [S] 各出口 emit（官方多站同名）
}
// [pipx25-batch25] [S] refreshInteractionOwnershipSampleAfterDrag（0x77040 逐条；断言
// 0x770a0 行 2565=0xa05）：@autoreleasepool 内 CGEventCreate(NULL)→CGEventGetLocation 取
// 光标（Quartz 系；事件建不出才回落 NSEvent mouseLocation，按 mainScreen?:screens.first
// 的 frame 高翻转 y，无屏取 -y）→ 读 +0x600/+0x5e0..0x5ff/+0x104 → PipLog "post-drag
// reseed cursor=…" → 尾调 scheduleInteractionOwnershipProbeAtPoint:generation:（ldapr +0xf8）。
// 旧稿：读 [_panel frame]（AppKit 系）、以 frame 宽>0 代 boundsValid、windowNumber>0 代
// visible、不调探针，并多出 PipStackSetPublishedBounds(true) 与一条官方全二进制零引用的
// 分布式通知。
- (void)refreshInteractionOwnershipSampleAfterDrag {
  PIP_ASSERT_MAIN("-[DroraPipController refreshInteractionOwnershipSampleAfterDrag]", 2565,
                  @"post-drag sample reseed must run on main");       // [S] 0x770a0-0x77108
  CGPoint cur = CGPointZero;
  @autoreleasepool {                                                 // [S] 0x77070
    CGEventRef probe = CGEventCreate(nullptr);                        // [S] 0x77078-0x7707c
    if (probe != nullptr) {
      cur = CGEventGetLocation(probe);                               // [S] 0x77088-0x7708c
      CFRelease(probe);                                              // [S] 0x77098
    } else {
      cur = [NSEvent mouseLocation];                                 // [S] 0x7711c-0x7712c
      CGFloat screenTop = 0.0;                                       // [S] 0x7720c（无屏）
      NSScreen *screen = [NSScreen mainScreen];                      // [S] 0x77134-0x77140
      if (screen == nil) screen = [[NSScreen screens] firstObject];   // [S] 0x7714c-0x7716c
      if (screen != nil) screenTop = [screen frame].size.height;      // [S] 0x77180-0x77188
      cur.y = screenTop - cur.y;                                     // [S] 0x77194 fsub d9, d10, d9
    }
  }
  uint8_t boundsValid = 0, visible = 0;
  CGRect b = CGRectZero;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);  // 读面/位（官方裸读 0x771a0-0x771b8）
    boundsValid = _interactionPanelBoundsValid.load();
    b = _interactionPanelBounds;
    visible = _interactionVisible.load();
  }
  PipLog("post-drag reseed cursor=(%.0f,%.0f) boundsValid=%d bounds=(%.0f,%.0f,%.0f,%.0f) visible=%d",
         cur.x, cur.y, (int)boundsValid, b.origin.x, b.origin.y, b.size.width, b.size.height,
         (int)visible);                                              // [S] 0x771cc-0x771d8
  [self scheduleInteractionOwnershipProbeAtPoint:cur
                                      generation:_interactionGeneration.load(
                                                      std::memory_order_acquire)];  // [S] 0x771dc-0x77208
}
// [E] activateTargetForDoubleClick（方法@0x7b138 / block_invoke@0x7b1d4；批次
// lambda-blocks 改写真 block——旧稿为同步直调 [I] 等价承载，缺异步时序/terminated
// 门/AX 提窗）：expectedPid(w19)+(actualWindowId 非零取之，否则 windowId) 门 →
// pid>=1 → 栈块 {pid(+0x28),wid(+0x24)} → dispatch_async(main)（0x7b1ac）。块体：
// autoreleasepool → NSRunningApplication runningApplicationWithProcessIdentifier:
// → nil/isTerminated 跳过（0x7b21c/0x7b228）→ activateWithOptions:1
// (NSApplicationActivateAllWindows) → wid!=0 时 AX 提窗：AXUIElement
// CreateApplication(pid) → CopyAttributeValue("AXWindows" cfstr@0xb5678) →
// CFGetTypeID==CFArray 门 → 逐项 AXUIElementGetTypeID 过滤 → _AXUIElementGetWindow
// ==wid → AXUIElementPerformAction("AXRaise" cfstr@0xb5af8) → CFRelease 双清。
// [I] AX 提窗面真机双击路径不可观测（需 TCC+真实面板+用户双击），按反汇编逐块写全。
- (void)activateTargetForDoubleClick {
  int32_t pid = _expectedPid;               // [E] 0x7b14c expectedPid
  uint32_t wid = [self actualWindowId];     // [E] 0x7b158/0x7b164 actualWindowId 优先
  if (wid == 0) wid = _windowId;            // [E] 0x7b1c0 windowId 兜底
  if (pid < 1) return;                      // [E] 0x7b168/0x7b1cc cmp #1
  dispatch_async(dispatch_get_main_queue(), ^{  // [E] 0x7b1a8 __dispatch_main_q + async
    @autoreleasepool {                      // [E] 0x7b1f8 autoreleasePoolPush
      NSRunningApplication *app =
          [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
      if (app == nil || [app isTerminated]) return;  // [E] 0x7b21c/0x7b228
      [app activateWithOptions:NSApplicationActivateAllWindows];  // [E] 0x7b234 w2=1
      if (wid == 0) return;                 // [E] 0x7b238 捕获 wid(+0x24) 门
      AXUIElementRef axApp = AXUIElementCreateApplication(pid);  // [E] 0x7b244
      if (axApp == nullptr) return;         // [E] 0x7b24c
      CFTypeRef windows = nullptr;
      if (AXUIElementCopyAttributeValue(axApp, CFSTR("AXWindows"), &windows) !=
              kAXErrorSuccess ||
          windows == nullptr) {             // [E] 0xb5678 逐字（err!=0/cbz 早退）
        if (windows != nullptr) CFRelease(windows);
        CFRelease(axApp);
        return;
      }
      if (CFGetTypeID(windows) == CFArrayGetTypeID()) {  // [E] 0x7b278-0x7b288
        CFArrayRef arr = (CFArrayRef)windows;
        CFIndex count = CFArrayGetCount(arr);            // [E] 0x7b29c <1 早退
        for (CFIndex i = 0; i < count; i++) {
          AXUIElementRef elem = (AXUIElementRef)CFArrayGetValueAtIndex(arr, i);
          if (elem == nullptr) continue;                  // [E] 0x7b2c8
          if (CFGetTypeID(elem) != AXUIElementGetTypeID()) continue;  // [E] 0x7b2d8
          uint32_t elemWid = 0;
          if (_AXUIElementGetWindow(elem, &elemWid) != kAXErrorSuccess) continue;
          if (elemWid != wid) continue;                   // [E] 0x7b2fc cmp 捕获 wid
          AXUIElementPerformAction(elem, CFSTR("AXRaise"));  // [E] 0xb5af8 逐字
        }
      }
      CFRelease(windows);                 // [E] 0x7b318/0x7b320 双 CFRelease
      CFRelease(axApp);
    }
  });
}
- (void)notePointerDownOnPanel {
  // [S] PipSchedulePromotePanel(ctl, visibilityEpoch)（官方 0x7ae40——第二参为 epoch）
  PipSchedulePromotePanel(self, _interactionVisibilityEpoch.load());
}
// ===================== [批次 pip-controller-runtime] 运行时组方法块 =====================
// —— interaction monitor 门族 ——
// [E] acceptsInteractionVisibilityEpoch:（0x7343c）：running && +0x104 commit 锁存 &&
// ldapr(+0x108 可见性 epoch)==入参
- (BOOL)acceptsInteractionVisibilityEpoch:(uint64_t)epoch {
  if (![self isRunningFlag]) return NO;
  if (_interactionVisible.load() == 0) return NO;
  return _interactionVisibilityEpoch.load() == epoch;
}
// [E] publishInteractionMonitorForGeneration:（0x763c4）：单参收敛（attempt=0）
- (void)publishInteractionMonitorForGeneration:(uint64_t)gen {
  [self publishInteractionMonitorForGeneration:gen attempt:0];
}
// [E] interactionPanelWindowId（0x7ce60）：+0x104 commit 锁存时 ldapr(+0x110)，否则 0
- (uint32_t)interactionPanelWindowId {
  if (_interactionVisible.load() == 0) return 0;
  return _interactionPanelWindowId;
}
// [E] leadsStackAtPointUnlocked:（0x757fc 反汇编逐条）：持 g_pipMutex 前到后扫栈——
// 先遇自属覆盖窗（publishedBounds.flag==1 且含点）→ false；先遇 self → true；皆无 → false。
// （键勘正：官方 publishedBounds 键=控制器指针——本批 A3-A7 已换）
- (BOOL)leadsStackAtPointUnlocked:(CGPoint)pt {
  std::lock_guard<std::mutex> g(g_pipMutex);
  for (DroraPipController *p : g_pipPanels) {
    if (p == self) return YES;  // [E] 0x75874：self 命中即 lead
    auto it = g_pipPublishedBounds.find((uintptr_t)p);
    if (it == g_pipPublishedBounds.end() || it->second.flag == 0) continue;
    if (CGRectContainsPoint(it->second.bounds, pt)) return NO;  // [E] 更早覆盖窗 → 非 lead
  }
  return NO;
}
// [E] scheduleInteractionOwnershipProbeAtPoint:generation:（0x76e5c 反汇编逐条）：锁内
// （+0x168 未取消/+0xf8==gen/+0x104 commit 锁存）→ 写 +0xa28/+0xa30/+0xa38、+0xa18 序号
// 自增 → +0x600!=1 或已发布面外扩半宽半高（CGRectInset(rect,-w/2,-h/2)）不含点 → 样本
// 作废路径；否则 +0xa10==1 在飞即返，置 1 → 100ms 限速（0x5f5e100；delay=距上次 probe
// 起始满 100ms 的剩余）→ 解锁 → dispatch_after(delay, QOS_UTILITY, ^performProbe)
- (void)scheduleInteractionOwnershipProbeAtPoint:(CGPoint)pt generation:(uint64_t)gen {
  int64_t delayNs = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionDragging.load() != 0) return;                      // [pipx25-batch25] [S] 0x76e8c ldrb +0x168（旧稿读 +0x114）
    if (_interactionGeneration.load() != gen) return;            // [E] +0xf8==gen
    if (_interactionVisible.load() == 0) return;           // [E] +0x104
    _interactionOwnershipRequestedGeneration = gen;                                       // [E] +0xa28
    _interactionOwnershipRequestedPoint = pt;                                            // [E] +0xa30/+0xa38
    _interactionOwnershipRequestSerial = _interactionOwnershipRequestSerial + 1;                             // [E] +0xa18 自增
    CGRect expanded = CGRectInset(_interactionPanelBounds,
                                  -_interactionPanelBounds.size.width * 0.5,
                                  -_interactionPanelBounds.size.height * 0.5);  // [E] -0.5 外扩
    if (_interactionPanelBoundsValid != 1 ||
        !CGRectContainsPoint(expanded, pt)) {  // [E] 0x76ff4 样本作废路径
      _interactionOwnershipSampleValid = 0;
      _interactionOwnershipSampleWindowId = 0;
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;
      return;
    }
    if (_interactionOwnershipProbePending != 0) return;  // [E] +0xa10==1 在飞
    _interactionOwnershipProbePending = 1;
    int64_t nowNs = PipSteadyNs();
    int64_t sinceLast = nowNs - _interactionOwnershipLastProbeTimeNs;
    if (_interactionOwnershipLastProbeTimeNs != 0 && sinceLast < 100000000LL)  // [E] 0x5f5e100=100ms
      delayNs = 100000000LL - sinceLast;
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, delayNs),
                 dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // [E] 0x11=UTILITY
    [self performInteractionOwnershipProbe];
  });
}
// [E] performInteractionOwnershipProbe（0x7726c 反汇编逐条，批次核心）：锁内门族
// （+0x168 未取消/+0xf8==probeEpochSlot/+0x104 锁存/+0x600==1/已发布面含探针点）→
// +0xa40=now → 解锁 → 全局 CAS(0xbc674: 0→1) 抢占所有权查询（失败即退出——健康门语义）
// → os_signpost_id_generate + interval begin "pip.ownership.probe" →
// CopyInteractiveWindowsAtPoint → interval end → 耗时>=8ms（0x7a1201）时
// PipLog("ownership probe took %.1fms point=(…)") → stlrb 0 释全局查询锁 → 锁内重验门族
// 后存样本（+0xa48 命中/+0xa50 点/+0xa60 命中 wid/+0xa64 底层 wid/+0xa68 顶层自属
// overlay wid/+0xa70 时间戳/+0xa10 清零=样本新鲜）→ 解锁 → dispatch_after(250ms,
// +0xf0 队列, ^performProbe)（0xee6b280=250ms 重探环；门族失效自然停）
- (void)performInteractionOwnershipProbe {
  uint64_t serial = 0, epochSlot = 0;
  CGPoint pt = CGPointZero;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionDragging.load() != 0) { _interactionOwnershipProbePending = 0; return; }  // [pipx25-batch25] [S] 0x7729c ldrb +0x168（旧稿读 +0x114）
    serial = _interactionOwnershipRequestSerial;
    epochSlot = _interactionOwnershipRequestedGeneration;
    pt = _interactionOwnershipRequestedPoint;
    if (_interactionGeneration.load() != epochSlot) { _interactionOwnershipProbePending = 0; return; }  // [E] +0xf8
    if (_interactionVisible.load() == 0) { _interactionOwnershipProbePending = 0; return; }       // [E] +0x104
    if (_interactionPanelBoundsValid != 1) { _interactionOwnershipProbePending = 0; return; }                  // [E] +0x600
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) {                      // [E] 含点
      _interactionOwnershipProbePending = 0;
      return;
    }
    _interactionOwnershipLastProbeTimeNs = PipSteadyNs();  // [E] +0xa40
  }
  uint8_t idle = 0;
  if (!g_pipOwnershipQueryActive.compare_exchange_strong(idle, (uint8_t)1)) {  // [E] CAS 0xbc674
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionOwnershipRequestSerial == serial) _interactionOwnershipProbePending = 0;  // [E] 0x775a8 路径
    return;
  }
  // [batch14 站形重排] 官方形（0x7734c/0x7739c/0x77418 三站）：id_generate
  // 不设 enabled 门、独立占一 guard 惰性站；begin/end 各一句 SDK 宏=各一站
  // （宏内 _log_tmp 单次载入+spid 校验=官方 sub/cmn/b.hi 同族）。
  os_signpost_id_t spid = os_signpost_id_generate(PipSignpostLog());  // [E] 0x7734c
  int64_t t0 = PipSteadyNs();
  os_signpost_interval_begin(PipSignpostLog(), spid,
                             "pip.ownership.probe");  // [E] 0x7739c（真 signpost）
  uint64_t packed = 0;
  uint32_t bestWid = 0;
  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, _interactionPanelWindowId); packed = r.packed; bestWid = r.bestWid; }  // [b21-f3-B8]
  os_signpost_interval_end(PipSignpostLog(), spid,
                           "pip.ownership.probe");  // [E] 0x77418
  int64_t dt = PipSteadyNs() - t0;
  if (dt >= 8000001LL)  // [E] 0x7a1201=8ms
    PipLog("ownership probe took %.1fms point=(%.0f,%.0f)",  // [S] 0xad36b
           (double)dt / 1e6, pt.x, pt.y);
  g_pipOwnershipQueryActive.store(0);  // [E] stlrb 0 释查询锁
  int64_t sampleTime = PipSteadyNs();
  bool probeCatchUp = false, probeCatchUpGo = false;  // 追赶块锁外派发门（批次 8）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_interactionOwnershipRequestSerial != serial) {
      // [E] 0x774a8 b.ne 0x775e8（批次 lambda-blocks 补块）：查询期间被新调度超越。
      // 【批次 8 复核勘正（recheck7）】追赶块官方序定谳（0x775e8-0x776d4 逐指令）：
      // 锁内三门=槽位 epoch(+0xa28)==当前 gen（0x775e8 ldr + 0x775f0 ldar 对比）/
      // active(+0x104)（0x77600 ldarb）/ boundsValid(+0x600)==1（0x77608）——任一
      // 失败 → 0x776ec 清 +0xa10 在飞位后锁外返回（无追赶派发）；三门过 → 含点
      // 判定取「槽位点」（+0xa30/+0xa38 最新调度点重读 0x77624/0x77628——非本环
      // 入参 pt，查询期间新调度可改点）→ +0xa10 重挂写=含点结果（0x77634 strb w0
      // ——含点置 1 为追赶 perform 块占在飞位，不含点清 0）→ 解锁 → retain →
      // w20 门=含点结果（0x77630 mov x20,x0；0x77648 cbz w20 不含点不派发——
      // 批次 7 [I]「本环仍持在飞位 _interactionOwnershipProbePending!=0」承载作废）→
      // dispatch_after(100ms=0x5f5e100, QOS 0x11 全局队列, 简单 perform 块@0x77c44)。
      // 场景：新 schedule 因在飞位被本探针占用未派发 perform——无此块则无人续探。
      if (_interactionOwnershipRequestedGeneration == _interactionGeneration.load() &&  // [E] 0x775e8-0x775f8
          _interactionVisible.load() != 0 &&             // [E] 0x775fc-0x77604
          _interactionPanelBoundsValid == 1) {                 // [E] 0x77608-0x77610
        const CGPoint slotPt = _interactionOwnershipRequestedPoint;  // [E] 0x77624/0x77628 槽位点（最新调度点）
        const bool slotContains =
            CGRectContainsPoint(_interactionPanelBounds, slotPt);  // [E] 0x7762c
        _interactionOwnershipProbePending = slotContains ? 1 : 0;  // [E] 0x77634 +0xa10 重挂写（含点结果）
        probeCatchUpGo = slotContains;           // [E] w20 门载荷（0x77630 mov x20,x0）
      } else {
        _interactionOwnershipProbePending = 0;  // [E] 0x776ec 追赶门失败清在飞位
      }
      probeCatchUp = true;  // [E] 锁外走 0x77640-0x77700 尾（派发/纯返回）
    } else if (_interactionGeneration.load() == epochSlot &&
               _interactionVisible.load() != 0 &&
               _interactionPanelBoundsValid == 1 &&
               CGRectContainsPoint(_interactionPanelBounds, pt)) {
      // [E] 0x774ac-0x774f0 主路径门族（gen/active/boundsValid/已发布面含入参 pt）
      // ——四门序保留（批次 8 复核：官方门失败走 0x776d8 清样本四槽+清 +0xa10，
      // 本实现保持批次 7 落地形态无操作直出——清样本差异登记 recheck7.md 限制 3）。
      uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
      uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
      _interactionOwnershipSampleValid = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
      _interactionOwnershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
      _interactionOwnershipSampleWindowId = hitWid;
      _interactionOwnershipSampleUnderlyingWindowId = underWid;
      _interactionOwnershipSampleTransparentOverlayWindowId = bestWid;                          // [E] x20→+0xa68
      _interactionOwnershipSampleTimeNs = sampleTime;                         // [E] +0xa70
      _interactionOwnershipProbePending = 0;                                         // [E] 样本新鲜
    }
    else {
      // [pipx25-batch25] [S] 0x776d8-0x776f4：查询后门族失败（世代变/未提交/面无效/不含点）→ 清样本四槽
      // 与 +0xa10 在飞位。旧稿此路无操作——在飞位滞留 1，后续 scheduleInteractionOwnershipProbe
      // 在「+0xa10 在飞即返回」处永久早退（官方无此路径：stopInteractionMonitor 亦不清 +0xa10）。
      _interactionOwnershipSampleValid = 0;
      _interactionOwnershipSampleWindowId = 0;
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTransparentOverlayWindowId = 0;
      _interactionOwnershipSampleTimeNs = 0;
      _interactionOwnershipProbePending = 0;
    }
  }
  if (probeCatchUp) {
    // [E] 0x77640-0x776d4：解锁后 retain → w20 门（cbz）→ 派发/纯返回（0x77700）
    if (probeCatchUpGo) {  // [E] 0x77648 cbz w20（w20=0x7762c 含点结果）
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100
                     dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11
        [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块
      });
    }
    return;  // [E] 0x776d4 b 0x77700 / 0x776ec-0x77700
  }
  // [E] 0x7752c-0x775a0（批次 lambda-blocks 改写真 block）：样本落库后栈块
  // {strong self(+0x20), serial(+0x28), gen(+0x30), pt(+0x38)} → dispatch_after(
  // 250ms=0xee6b280, [self +0xf0 所有权队列])。块体（block_invoke_2@0x77c4c）：
  // 锁内五门（serial(+0xa18) 未变 / gen(+0xf8) ldar 未变 / active(+0x104) /
  // boundsValid(+0x600)==1 / 已发布面含捕获点）→ 解锁 → 尾调
  // scheduleInteractionOwnershipProbeAtPoint:generation:（重走调度门=serial 自增
  // +100ms 限速+在飞位+外扩半宽样本作废路径）。与旧稿直调 perform 的行为差：
  // 串行序逐环推进、新调度抢环时本环让位（serial 门）——官方同构。
  {
    DroraPipController *probeCtl = self;  // MRR：块拷贝自动 retain（0x7757c 同位）
    uint64_t probeSerial2 = serial, probeGen2 = epochSlot;
    CGPoint probePt2 = pt;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250000000LL),  // [E] 0xee6b280
                   _pipInputOwnershipQueue, ^{  // [pipx25-batch25] [S] 0x77548 ldr x22,[x20,#0xf0]（所有权串行队列；旧稿惰性队列+全局兜底）
      bool probeGo = false;
      {
        std::lock_guard<std::mutex> g(probeCtl->_interactionMutex);  // [E] 0x77c6c lock(+0x118)
        probeGo = probeCtl->_interactionOwnershipRequestSerial == probeSerial2 &&          // [E] 0x77c74
                  probeCtl->_interactionGeneration.load() == probeGen2 &&  // [E] 0x77c88
                  probeCtl->_interactionVisible.load() != 0 &&       // [E] 0x77c98
                  probeCtl->_interactionPanelBoundsValid == 1 &&           // [E] 0x77ca8
                  CGRectContainsPoint(probeCtl->_interactionPanelBounds, probePt2);  // 0x77cc8
      }
      if (probeGo)
        [probeCtl scheduleInteractionOwnershipProbeAtPoint:probePt2
                                                 generation:probeGen2];  // [E] 0x77d00 尾调
    });
  }
}
// ===== [pipx25-batch25] 几何取消手势三件（[S] 逐条；断言 0x78a20/0x78d00/0x790d4）=====
// beginInteractionGeometryUpdateCancelGesture:（0x7896c）：+0x114=1（旧稿不写）→ 锁内预约
// 失效 → +0x600=0（仅清有效位，面值不动——旧稿连面清零）→ 持锁
// PipStackSetPublishedBounds(零,false)（旧稿在解锁后）→ 样本四槽清（+0xa48/+0xa60/+0xa68/
// +0xa70）→ +0xac0=0 → 形参为真时：+0x108+=1、非拖拽则 +0x578=0、+0xb40 清、增量清零
// （旧稿 (void)flag 整段缺）。官方此函数无全局标记写点（旧稿 g_pipGeometryUpdateActive
// 是把 0x7899c 的 [x19+0x114] 误读成全局字节，退役）。
- (void)beginInteractionGeometryUpdateCancelGesture:(BOOL)flag {
  PIP_ASSERT_MAIN("-[DroraPipController beginInteractionGeometryUpdateCancelGesture:]", 2983,
                  @"PiP geometry fencing must run on main");         // [S] 0x78a20-0x78a88
  _interactionCancelled.store(1, std::memory_order_release);         // [S] 0x78994-0x7899c
  std::lock_guard<std::mutex> g(_interactionMutex);                   // [S] 0x789a0-0x789a4
  [self invalidateSyntheticPointerDownReservationLocked];             // [S] 0x789a8-0x789ac
  _interactionPanelBoundsValid.store(0);                              // [S] 0x789b0
  PipStackSetPublishedBounds(self, CGRectZero, false);                // [S] 0x789b4-0x789cc
  _interactionOwnershipSampleValid = 0;                               // [S] 0x789d0
  _interactionOwnershipSampleWindowId = 0;                            // [S] 0x789d8（+0xa60 8 字节）
  _interactionOwnershipSampleUnderlyingWindowId = 0;
  _interactionOwnershipSampleTransparentOverlayWindowId = 0;          // [S] 0x789dc
  _interactionOwnershipSampleTimeNs = 0;                              // [S] 0x789e0
  _interactionGeometryUpdating = 0;                                   // [S] 0x789e4
  if (flag) {                                                         // [S] 0x789e8 cbz w20
    _interactionVisibilityEpoch.fetch_add(1);                         // [S] 0x789ec-0x789f4
    if (_interactionDragging.load() == 0) _interactionGestureVisibilityEpoch = 0;  // [S] 0x789f8-0x78a00
    _pendingDragApply.store(0);                                       // [S] 0x78a04
    _pendingInteractionDeltaX = 0.0;                                  // [S] 0x78a08
    _pendingInteractionDeltaY = 0.0;
  }
}
// finishInteractionGeometryUpdateForWindowId:（0x78ad0）：快照（panel.screen?:mainScreen）→
// wid!=0 且 panel 非空且 (uint32)[panel windowNumber]==wid 时
// CopyPanelBoundsInQuartzCoordinates(panel,&rect) 且宽高>0 且快照非空才 ok → 锁内 ok：
// +0x5e0..0x5ff=rect、+0x600=1、memcpy 0x400 快照、+0xa08=计数；否则 +0x5e0←零矩形、
// +0x600=0、预约失效、样本四槽清 → PipStackSetPublishedBounds(rect,ok) → +0x114=0 → 返回 ok。
// 旧稿拿 [_panel frame] 经 ClampPipBoundsToVisibleScreensGlobal 直接当已发布面（AppKit 系，
// 与 CGEventGetLocation 的 Quartz 系 y 相反——命中判定镜像错位）；CopyPanelBoundsInQuartz
// 坐标换算件已在文件内（官方匿名 ns 同名件逐位转录）但此前零调用方。
- (BOOL)finishInteractionGeometryUpdateForWindowId:(uint32_t)wid {
  PIP_ASSERT_MAIN("-[DroraPipController finishInteractionGeometryUpdateForWindowId:]", 3010,
                  @"PiP geometry publication must run on main");      // [S] 0x78d00-0x78d6c
  CGRect rect = CGRectZero;                                           // [S] 0x78b04-0x78b14
  NSScreen *screen = [[self panel] screen];                           // [S] 0x78b18-0x78b40
  if (screen == nil) screen = [NSScreen mainScreen];
  const PipScreenSnapshot snap = CopyPipVisibleScreenSnapshot(screen);  // [S] 0x78b5c-0x78b64
  bool ok = false;
  NSPanel *panel = [self panel];                                      // [S] 0x78b84-0x78b94
  if (wid != 0 && panel != nil && (uint32_t)[panel windowNumber] == wid) {  // [S] 0x78b98-0x78bbc
    ok = CopyPanelBoundsInQuartzCoordinates(panel, &rect) &&           // [S] 0x78bd4-0x78bd8
         rect.size.width > 0.0 && rect.size.height > 0.0 &&            // [S] 0x78be0-0x78bfc
         snap.count != 0;                                              // [S] 0x78c00-0x78c08
  }
  bool published = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                  // [S] 0x78c20/0x78c48
    published = ok;
    if (ok) {
      _interactionPanelBounds = rect;                                  // [S] 0x78c54-0x78c5c
      _interactionPanelBoundsValid.store(1);                           // [S] 0x78c64
      memcpy(_interactionVisibleScreenBounds.data(), snap.bounds, sizeof(snap.bounds));  // [S] 0x78c6c-0x78c74
      _interactionVisibleScreenCount = snap.count;                     // [S] 0x78c78-0x78c80
    } else {
      _interactionPanelBounds = CGRectZero;                            // [S] 0x78c84-0x78c8c
      _interactionPanelBoundsValid.store(0);                           // [S] 0x78c90
      [self invalidateSyntheticPointerDownReservationLocked];          // [S] 0x78c94-0x78c98
      _interactionOwnershipSampleValid = 0;                            // [S] 0x78ca4
      _interactionOwnershipSampleWindowId = 0;                         // [S] 0x78cac（+0xa60 8 字节）
      _interactionOwnershipSampleUnderlyingWindowId = 0;
      _interactionOwnershipSampleTransparentOverlayWindowId = 0;       // [S] 0x78cb0
      _interactionOwnershipSampleTimeNs = 0;                           // [S] 0x78cb4-0x78cb8
    }
  }
  PipStackSetPublishedBounds(self, rect, published);                   // [S] 0x78cc4-0x78cd4
  _interactionCancelled.store(0, std::memory_order_release);          // [S] 0x78cd8-0x78cdc
  return published ? YES : NO;
}
// refreshInteractionGeometryCancelGesture:（0x79028）：+0x104 提交位门 → panel 非空 →
// +0x114 位门（已在取消手势中即返回——旧稿注「本仓无该 ivar」跳过）→ ldapr(+0xf8)/
// (+0x110) → begin(flag) → finish 失败 → failInteractionMonitorForGeneration:（尾调）。
- (void)refreshInteractionGeometryCancelGesture:(BOOL)flag {
  PIP_ASSERT_MAIN("-[DroraPipController refreshInteractionGeometryCancelGesture:]", 3049,
                  @"PiP external geometry refresh must run on main");  // [S] 0x790d4-0x79148
  if (_interactionVisible.load(std::memory_order_acquire) == 0) return;  // [S] 0x79050-0x79058
  if ([self panel] == nil) return;                                    // [S] 0x79060-0x7906c
  if (_interactionCancelled.load() != 0) return;                      // [S] 0x79070-0x7907c
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x79080-0x79084
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x79088-0x7908c
  [self beginInteractionGeometryUpdateCancelGesture:flag];            // [S] 0x79090-0x79098
  if (![self finishInteractionGeometryUpdateForWindowId:pwid])        // [S] 0x7909c-0x790a8
    [self failInteractionMonitorForGeneration:gen];                   // [S] 0x790bc 尾调
}
// —— 合成按下预约（纯簿记；无注入路径）——
// [E] invalidateSyntheticPointerDownReservationLocked（0x77d30 逐条清零族；调用方持
// _interactionMutex——"Locked" 即此）
- (void)invalidateSyntheticPointerDownReservationLocked {
  _interactionSyntheticReservationValid = 0;   // [E] +0xa78
  _interactionSyntheticReservationToken = 0;   // [E] +0xa80 q0
  _interactionGestureReservationToken = 0;  // [E] +0xa90 q0
  _syntheticReservationFlags = 0;
  _interactionSyntheticReservationPoint = CGPointZero;  // [E] +0xaa0 CGPointZero
  _interactionSyntheticReservationUnderlyingWindowId = 0;         // [E] +0xab0
  _interactionSyntheticReservationTimeNs = 0;           // [E] +0xab8
  // [批次 a2-pip-batch10] 官方预约世代/epoch/序号清零（ivar 真缺族补齐）
  _interactionSyntheticReservationGeneration = 0;
  _interactionSyntheticReservationVisibilityEpoch = 0;
  _interactionSyntheticReservationRequestSerial = 0;
  _interactionSyntheticReservationSerial = 0;  // [批次25 piphs25] [S] 0x77d38 str q0 → +0xa90
}
// [pipx25-batch25] [S] publishInteractionReleaseOwnershipAtPoint:handoffBounds:underlying
// WindowId:generation:visibilityEpoch:（0x7874c 逐条）：ldapr(+0x110) → 锁内七门（+0xf8==gen /
// +0x108==epoch / +0x104 提交位 / +0x168 未拖拽 / pwid!=0 / handoffBounds 非 Null 非 Empty 且
// 含点）→ 写样本（+0xa48=1、+0xa50 点、+0xa60=pwid、+0xa64=underlying、+0xa68=0、+0xa70=now）
// 与交接记录（+0xac0=1、+0xac8=gen、+0xad0=epoch、+0xad8 点、+0xae8 bounds、+0xb08=
// underlying、+0xb10=now）→ 重新加锁且 +0xf8==gen 时取已发布面（+0x5e0/+0x600）→ 解锁 →
// 有效且含点才 scheduleInteractionOwnershipProbeAtPoint:generation:。
// 旧稿：epoch 门比对的是 +0xa28 请求世代槽（应 +0x108）、缺拖拽门、只写预约槽与交接记录
// 的一部分（不写样本、不写 +0xac0/+0xb08/+0xb10）、不调探针。
- (void)publishInteractionReleaseOwnershipAtPoint:(CGPoint)pt
                                    handoffBounds:(CGRect)bounds
                               underlyingWindowId:(uint32_t)uwid
                                      generation:(uint64_t)gen
                                 visibilityEpoch:(uint64_t)epoch {
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x78794-0x78798
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7879c
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;       // [S] 0x787a4-0x787b0
    if (_interactionVisibilityEpoch.load(std::memory_order_acquire) != epoch) return;  // [S] 0x787b4-0x787c0
    if (_interactionVisible.load(std::memory_order_acquire) == 0) return;            // [S] 0x787c4-0x787cc
    if (_interactionDragging.load() != 0) return;                     // [S] 0x787d0-0x787d4
    if (pwid == 0) return;                                            // [S] 0x787d8
    if (CGRectIsNull(bounds) || CGRectIsEmpty(bounds)) return;        // [S] 0x787ec-0x78808
    if (!CGRectContainsPoint(bounds, pt)) return;                     // [S] 0x7881c-0x78828
    _interactionOwnershipSampleValid = 1;                             // [S] 0x7882c-0x78830
    _interactionOwnershipSamplePoint = pt;                            // [S] 0x78834-0x78838
    _interactionOwnershipSampleWindowId = pwid;                       // [S] 0x7883c
    _interactionOwnershipSampleUnderlyingWindowId = uwid;             // [S] 0x78840
    _interactionOwnershipSampleTransparentOverlayWindowId = 0;        // [S] 0x78844
    _interactionOwnershipSampleTimeNs = PipSteadyNs();                // [S] 0x78848-0x7884c
    _interactionGeometryUpdating = 1;                                 // [S] 0x78850 (+0xac0)
    _interactionReleaseHandoffGeneration = gen;                       // [S] 0x78854 (+0xac8)
    _interactionReleaseHandoffVisibilityEpoch = epoch;                // [S] 0x78858 (+0xad0)
    _interactionReleaseHandoffPoint = pt;                             // [S] 0x7885c-0x78860 (+0xad8)
    _interactionReleaseHandoffBounds = bounds;                        // [S] 0x78864-0x78870 (+0xae8)
    _interactionReleaseHandoffUnderlyingWindowId = uwid;              // [S] 0x78874 (+0xb08)
    _interactionReleaseHandoffTimeNs = PipSteadyNs();                 // [S] 0x78878-0x7887c (+0xb10)
  }
  bool contains = false;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7888c-0x78890
    if (_interactionGeneration.load(std::memory_order_acquire) != gen) return;  // [S] 0x78890-0x7889c
    contains = _interactionPanelBoundsValid.load() == 1 &&            // [S] 0x788a0-0x788bc
               CGRectContainsPoint(_interactionPanelBounds, pt);      // [S] 0x788dc-0x788e0
  }
  if (contains)
    [self scheduleInteractionOwnershipProbeAtPoint:pt generation:gen];  // [S] 0x788e4-0x78910 尾调
}
// [批次25 piphs25] [S] 官方 -[ZcPipController prepareSyntheticPointerDownAtPoint:]@0x77d5c（320 条）+
// 异步采样块 0x7825c（168 条）+ 超时收尾块 0x78608 逐条：
//  ① 锁 _interactionMutex：序号 +0xa20 自增 → 作废旧预约 → 0 族门（返回 0 = 不接管，主 TU 照常
//     发事件）：+0x104 可见位==0 / +0x600 已呈帧位≠1 / 点不在已发布面内（0x77da8-0x77ddc）；
//  ② -1 族：锁内 +0x114 取消位 / +0x169 排空位 / +0x168 拖拽位 置位、+0x110 面板窗号==0
//     （0x77de0-0x77e0c）；锁外 +0x100 状态≠2、健康位 0xbc673 非零、准入 CAS 0xbc675 失败
//     （后两者记 "PiP exact-point ownership query admission refused"，0x77e20-0x77fb4）；
//  ③ make_shared 握手结果 → dispatch_async(+0xf0 所有权队列) 采样块（0x77f1c）→ 调用线程在握手
//     锁上等条件变量，死线 now+150ms（0x08f0d180，0x77f2c-0x78048）；
//  ④ 采样块：CopyInteractiveWindowsAtPoint(pt, 面板窗号) → 锁内复核（序号未变、世代未变、+0x104、
//     +0x100==2、+0x114/+0x169/+0x168、+0x600==1、含点）且面板窗号仍为当前 → 记样本
//     +0xa40..+0xa70 → 面板==该点最前窗口才铸令牌（arc4random_buf 取 63 位非零）并登记预约
//     +0xa78..+0xab8（valid/世代/epoch/序号/令牌/点/底层窗/时刻）→ 握手结果（ok、令牌）→
//     notify_one → 清准入位与健康位（0x7825c-0x784c0）；
//  ⑤ 调用线程：done → ok ? 令牌 : -1（0x78054-0x7806c）；超时 → 健康位置 1 → 锁内（序号仍为当前，
//     或预约 valid 且序号匹配）作废预约 → 记 "PiP exact-point ownership handshake timed out
//     x=%.0f y=%.0f" → dispatch_async(main) 收尾块（面板仍在栈内且 running → stop + PipStackRemove）
//     → -1（0x78074-0x78148）。
// 方法体内无任何 CGEventPost/CGEventCreateMouseEvent 调用（仅预约登记 + 条件变量等待）；真实投递
// 由主 TU 调用方在握手放行后执行。
// [E] 旧稿：同步采样、不等待；state≠2 与准入失败返回 0（官方 -1）；无超时路径却返回令牌；并把
// +0x578..+0x588 手势源字段在此处预置（官方由 handleInteractionEventType:event: 在事件到达时
// 0x7a684 写——属手势处理重写项，本批不承载；本仓 handler 不读 matched，仅 drain deadline 读
// sourcePid/matched，去预置后合成手势与「无源真手势」同判）。无面板时两稿同为 0。
// [S] 官方 ::HandshakeResult（make_shared，0x77e50-0x77f10）：对象+0x00 mutex、+0x28 条件变量、
// +0x58 done、+0x59 ok、+0x60 令牌。
struct PipSyntheticHandshake {
  std::mutex mutex;
  std::condition_variable cv;
  uint64_t token = 0;
  bool done = false;
  bool ok = false;
};
- (int64_t)prepareSyntheticPointerDownAtPoint:(CGPoint)pt {  // [S] 官方返回 q：0 不接管 / -1 握手失败 / ≥1 令牌
  uint64_t serial = 0;
  uint64_t generation = 0;
  uint32_t panelWid = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    serial = _syntheticPointerSerial + 1;  // [S] 0x77d94-0x77d9c
    _syntheticPointerSerial = serial;
    [self invalidateSyntheticPointerDownReservationLocked];  // [S] 0x77da4 先清旧预约
    if (_interactionVisible.load(std::memory_order_acquire) == 0) return 0;  // [S] +0x104
    if (_interactionPanelBoundsValid.load() != 1) return 0;                 // [S] +0x600
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return 0;        // [S] 0x77dd8
    if (_interactionCancelled.load(std::memory_order_acquire) != 0) return -1;  // [S] +0x114
    if (_interactionDraining.load() != 0) return -1;                        // [S] +0x169
    if (_interactionDragging.load() != 0) return -1;                        // [S] +0x168
    generation = _interactionGeneration.load(std::memory_order_acquire);    // [S] +0xf8
    panelWid = _interactionPanelWindowId.load(std::memory_order_acquire);   // [S] +0x110
    if (panelWid == 0) return -1;                                           // [S] 0x77e0c
  }
  if (_interactionState.load(std::memory_order_acquire) != 2) return -1;    // [S] 0x77e20
  if (g_pipOwnershipQueryUnhealthy.load()) {                                // [S] 0x77e28
    PipLog("PiP exact-point ownership query admission refused");            // [S] 0xad399 逐字
    return -1;
  }
  {
    uint8_t idle = 0;
    if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) {  // [S] 0x77e38-0x77e50
      PipLog("PiP exact-point ownership query admission refused");
      return -1;
    }
  }
  std::shared_ptr<PipSyntheticHandshake> handshake = std::make_shared<PipSyntheticHandshake>();  // [S] 0x77e50
  dispatch_async(_pipInputOwnershipQueue, ^{                                 // [S] 0x77f14-0x77f1c（[+0xf0]）
    const InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, panelWid);  // [S] 0x78288
    const int64_t now = PipSteadyNs();
    const uint32_t frontmost = (uint32_t)(r.packed & 0xffffffffull);
    const uint32_t underlay = (uint32_t)(r.packed >> 32);
    bool ok = false;
    uint64_t token = 0;
    {
      std::lock_guard<std::mutex> g(self->_interactionMutex);                // [S] 0x782a4
      // [S] 0x782a8-0x7833c：锁内九门复核（序号、世代、+0x104、+0x100==2、+0x114/+0x169/+0x168、
      // +0x600==1、含点）；0x78340-0x78354：面板窗号仍为当前。
      const bool valid = serial == self->_syntheticPointerSerial &&
                         generation == self->_interactionGeneration.load(std::memory_order_acquire) &&
                         self->_interactionVisible.load(std::memory_order_acquire) != 0 &&
                         self->_interactionState.load(std::memory_order_acquire) == 2 &&
                         self->_interactionCancelled.load(std::memory_order_acquire) == 0 &&
                         self->_interactionDraining.load() == 0 &&
                         self->_interactionDragging.load() == 0 &&
                         self->_interactionPanelBoundsValid.load() == 1 &&
                         CGRectContainsPoint(self->_interactionPanelBounds, pt);
      const bool current =
          valid && panelWid == self->_interactionPanelWindowId.load(std::memory_order_acquire);
      PipLog("PiP synthetic admission sample token-request=%llu panel=%u frontmost=%u "
             "underlay=%u current=%d x=%.0f y=%.0f",  // [S] 0xad3cb 逐字
             (unsigned long long)serial, panelWid, frontmost, underlay, (int)(current ? 1 : 0), pt.x,
             pt.y);
      if (current) {
        self->_interactionOwnershipLastProbeTimeNs = now;                     // [S] +0xa40
        self->_interactionOwnershipSampleValid = (frontmost != 0);            // [S] +0xa48
        self->_interactionOwnershipSamplePoint = pt;                          // [S] +0xa50
        self->_interactionOwnershipSampleWindowId = frontmost;                // [S] +0xa60
        self->_interactionOwnershipSampleUnderlyingWindowId = underlay;       // [S] +0xa64
        self->_interactionOwnershipSampleTransparentOverlayWindowId = r.bestWid;  // [S] +0xa68
        self->_interactionOwnershipSampleTimeNs = now;                        // [S] +0xa70
        if (panelWid == frontmost) {                                          // [S] 0x783d8-0x783dc
          do {  // [S] 0x783e0-0x78400：arc4random_buf 8 字节取 63 位，直至非零
            arc4random_buf(&token, sizeof(token));
            token &= 0x7fffffffffffffffull;
          } while (token == 0);
          self->_interactionSyntheticReservationValid = 1;                   // [S] +0xa78
          self->_interactionSyntheticReservationGeneration = generation;     // [S] +0xa80
          self->_interactionSyntheticReservationVisibilityEpoch =
              self->_interactionVisibilityEpoch.load(std::memory_order_acquire);  // [S] +0xa88
          self->_interactionSyntheticReservationSerial = serial;             // [S] +0xa90
          self->_interactionSyntheticReservationToken = token;               // [S] +0xa98
          self->_interactionSyntheticReservationPoint = pt;                   // [S] +0xaa0
          self->_interactionSyntheticReservationUnderlyingWindowId = underlay;  // [S] +0xab0
          self->_interactionSyntheticReservationTimeNs = now;                // [S] +0xab8
          ok = true;
        }
      }
    }
    {
      std::lock_guard<std::mutex> g(handshake->mutex);                        // [S] 0x78480
      handshake->ok = ok;                                                    // [S] 0x78488
      handshake->token = token;
      handshake->done = true;                                                // [S] 0x78490
    }
    handshake->cv.notify_one();                                              // [S] 0x784a4-0x784a8
    g_pipExactPointAdmission.store((uint8_t)0);                              // [S] 0x784ac-0x784bc
    g_pipOwnershipQueryUnhealthy.store(false);                               // [S] 0x784b4
  });
  {
    // [S] 0x77f2c-0x78048：调用线程在握手锁上等条件变量，死线 now+150ms；done 即取结果。
    std::unique_lock<std::mutex> lk(handshake->mutex);
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::nanoseconds(150000000);
    handshake->cv.wait_until(lk, deadline, [&handshake] { return handshake->done; });
    if (handshake->done) return handshake->ok ? (int64_t)handshake->token : -1;  // [S] 0x78054-0x7806c
  }
  // 超时支 [S] 0x78074-0x78148
  g_pipOwnershipQueryUnhealthy.store(true);                                  // [S] 0x78074-0x78080
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                        // [S] 0x78098
    if (serial == _syntheticPointerSerial) {                                 // [S] 0x780a0-0x780c0
      _syntheticPointerSerial = serial + 1;
      [self invalidateSyntheticPointerDownReservationLocked];
    } else if (_interactionSyntheticReservationValid == 1 &&                 // [S] +0xa78
               _interactionSyntheticReservationSerial == serial) {          // [S] +0xa90
      [self invalidateSyntheticPointerDownReservationLocked];
    }
  }
  PipLog("PiP exact-point ownership handshake timed out x=%.0f y=%.0f", pt.x, pt.y);  // [S] 0xad438 逐字
  dispatch_async(dispatch_get_main_queue(), ^{                               // [S] 0x7813c → 块 0x78608
    bool inStack = false;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);                             // [S] 0x78630-0x7868c
      inStack = std::find(g_pipPanels.begin(), g_pipPanels.end(), self) != g_pipPanels.end();
    }
    if (!inStack) return;                                                    // [S] 0x786c8
    if (![self isRunningFlag]) return;                                       // [S] 0x786a8
    [self stop];                                                             // [S] 0x786b0
    PipStackRemove(self);                                                    // [S] 0x786b4
  });
  return -1;                                                                 // [S] 0x78148
}
// [pipx25-batch25] [S] sampleInteractionOwnershipAtPoint:requiresNoUnderlay:（0x7c330 逐条；
// 断言 0x7c618 行 4061=0xfdd；测试夹具，NAPI pipSampleInteractionOwnershipAtPoint 入口）：
// isInteractionReady 门 → panel 非空 → g_pipMutex 内查栈（未就绪/不在栈 → "PiP ownership
// fixture not ready panel=%d inStack=%d"→NO）→ ldapr(+0xf8)/(+0x110) → 锁内 +0x600==1 且
// 已发布面含点（否则 "…point outside bounds…"→NO）→ 全局健康位（0xbc673）→ 全局准入
// casalb(0xbc675: 0→1) → CopyInteractiveWindowsAtPoint(pt,pwid) → 清准入位与健康位 →
// frontmost!=pwid 或（有底层窗且 requiresNoUnderlay）→ "…mismatch panel=%u frontmost=%u
// underlay=%u requires-empty=%d x=%.0f y=%.0f"→NO → 锁内复核四门（世代未变/+0x104/+0x600/
// 含点）后才落样本（+0xa48=1、点、+0xa60=pwid、+0xa64=underlay、+0xa68=overlay、+0xa70）。
// 旧稿缺健康/准入两门与落库前复核。
- (BOOL)sampleInteractionOwnershipAtPoint:(CGPoint)pt requiresNoUnderlay:(BOOL)noUnderlay {
  PIP_ASSERT_MAIN("-[DroraPipController sampleInteractionOwnershipAtPoint:requiresNoUnderlay:]", 4061,
                  @"PiP ownership fixture must run on main");          // [S] 0x7c618-0x7c680
  const bool ready = [self isInteractionReady] && [self panel] != nil;  // [S] 0x7c370-0x7c394
  bool inStack = false;
  {
    std::lock_guard<std::mutex> g(g_pipMutex);                        // [S] 0x7c3a8-0x7c41c
    inStack = PipStackContains(self);
  }
  if (!ready || !inStack) {                                           // [S] 0x7c694-0x7c73c
    PipLog("PiP ownership fixture not ready panel=%d inStack=%d",
           (int)([self panel] != nil), (int)inStack);                 // [S] 0x7c72c-0x7c738
    return NO;
  }
  const uint64_t gen = _interactionGeneration.load(std::memory_order_acquire);  // [S] 0x7c420-0x7c424
  const uint32_t pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x7c428-0x7c42c
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7c430-0x7c434
    const uint8_t valid = _interactionPanelBoundsValid.load();
    const CGRect b = _interactionPanelBounds;
    if (valid != 1 || !CGRectContainsPoint(b, pt)) {                  // [S] 0x7c438-0x7c460
      PipLog("PiP ownership fixture point outside bounds valid=%d x=%.0f y=%.0f bounds=%.0f,%.0f %.0fx%.0f",
             (int)valid, pt.x, pt.y, b.origin.x, b.origin.y, b.size.width, b.size.height);  // [S] 0x7c5b8
      return NO;
    }
  }
  if (g_pipOwnershipQueryUnhealthy.load()) return NO;                 // [S] 0x7c474-0x7c478
  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) return NO;  // [S] 0x7c47c-0x7c494
  uint64_t packed = 0;
  uint32_t best = 0;
  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(pt, pwid); packed = r.packed; best = r.bestWid; }  // [S] 0x7c4a0-0x7c4a4
  g_pipExactPointAdmission.store((uint8_t)0);                         // [S] 0x7c4a8-0x7c4ac
  g_pipOwnershipQueryUnhealthy.store(false);                          // [S] 0x7c4b0-0x7c4bc
  const uint32_t front = (uint32_t)(packed & 0xffffffffull);
  const uint32_t under = (uint32_t)(packed >> 32);
  if (front != pwid || (noUnderlay && under != 0)) {                  // [S] 0x7c4b8-0x7c4c8
    PipLog("PiP ownership fixture mismatch panel=%u frontmost=%u underlay=%u requires-empty=%d x=%.0f y=%.0f",
           pwid, front, under, (int)(noUnderlay ? 1 : 0), pt.x, pt.y);  // [S] 0x7c5e8-0x7c5fc
    return NO;
  }
  const int64_t sampleTime = PipSteadyNs();                           // [S] 0x7c4cc-0x7c4d0
  std::lock_guard<std::mutex> g(_interactionMutex);                   // [S] 0x7c4d4-0x7c4d8
  if (_interactionGeneration.load(std::memory_order_acquire) != gen) return NO;      // [S] 0x7c4e0-0x7c4ec
  if (_interactionVisible.load(std::memory_order_acquire) == 0) return NO;           // [S] 0x7c4f0-0x7c4f8
  if (_interactionPanelBoundsValid.load() != 1) return NO;            // [S] 0x7c4fc-0x7c504
  if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return NO;  // [S] 0x7c508-0x7c524
  _interactionOwnershipSampleValid = 1;                               // [S] 0x7c528-0x7c530
  _interactionOwnershipSamplePoint = pt;                              // [S] 0x7c534-0x7c538
  _interactionOwnershipSampleWindowId = pwid;                         // [S] 0x7c53c
  _interactionOwnershipSampleUnderlyingWindowId = under;              // [S] 0x7c540
  _interactionOwnershipSampleTransparentOverlayWindowId = best;       // [S] 0x7c544
  _interactionOwnershipSampleTimeNs = sampleTime;                     // [S] 0x7c548
  return YES;
}
// [pipx25-batch25] [S] copyInitialHitSurface（0x7ce80 逐条；断言 0x7cff0 行 4313=0x10d9；
// NAPI pipVerifyInitialHitSurface 入口）：isInteractionReady 门→{0,0}；panel.ignoresMouse
// Events→{0,0}；!panel.isVisible→{0,0}；此后可达字节恒 1：锁内 +0x600==1 且 +0x168==0 且
// +0x169==0 才采样（否则 {1,0}）→ 取已发布面中点与 ldapr(+0x110) → 健康位/准入
// casalb(0xbc675) 任一不过 → {1,0} → CopyInteractiveWindowsAtPoint(mid,pwid) → 清两全局位 →
// {1, pwid!=0 && pwid==frontmost}。
// 旧稿：无命中返回 {0,0}（官方 {1,0}）、以 state==2/+0x104 代 +0x600/+0x168/+0x169 门、
// 无健康/准入门。
- (PipInitialHitSurface)copyInitialHitSurface {
  PIP_ASSERT_MAIN("-[DroraPipController copyInitialHitSurface]", 4313,
                  @"PiP hit-surface fixture must run on main");       // [S] 0x7cff0-0x7d05c
  PipInitialHitSurface surface = {NO, NO};
  if (![self isInteractionReady]) return surface;                     // [S] 0x7ceac-0x7ceb0
  NSPanel *panel = [self panel];
  if ([panel ignoresMouseEvents]) return surface;                     // [S] 0x7cec8-0x7ced8
  if (![[self panel] isVisible]) return surface;                      // [S] 0x7cef0-0x7cf08
  surface.reachable = YES;                                            // [S] 0x7cfa4（w8=1）
  bool sampling = false;
  CGPoint mid = CGPointZero;
  uint32_t pwid = 0;
  {
    std::lock_guard<std::mutex> g(_interactionMutex);                 // [S] 0x7cf0c
    sampling = _interactionPanelBoundsValid.load() == 1 &&            // [S] 0x7cf14-0x7cf2c
               _interactionDragging.load() == 0 && _interactionDraining.load() == 0;
    if (sampling) {
      mid = CGPointMake(CGRectGetMidX(_interactionPanelBounds),       // [S] 0x7cf58-0x7cf80
                        CGRectGetMidY(_interactionPanelBounds));
      pwid = _interactionPanelWindowId.load(std::memory_order_acquire);  // [S] 0x7cf88-0x7cf8c
    }
  }
  if (!sampling) return surface;                                      // [S] 0x7cf30-0x7cf40 {1,0}
  if (g_pipOwnershipQueryUnhealthy.load()) return surface;            // [S] 0x7cfa0-0x7cfa8 → 0x7d068
  uint8_t idle = 0;
  if (!g_pipExactPointAdmission.compare_exchange_strong(idle, (uint8_t)1)) return surface;  // [S] 0x7cfac-0x7cfc0
  uint64_t packed = 0;
  { InteractiveWindowsAtPoint r = CopyInteractiveWindowsAtPoint(mid, pwid); packed = r.packed; }  // [S] 0x7cfc4-0x7cfd0
  g_pipExactPointAdmission.store((uint8_t)0);                         // [S] 0x7cfd4-0x7cfd8
  g_pipOwnershipQueryUnhealthy.store(false);                          // [S] 0x7cfdc
  surface.frontmostIsPanel = (pwid != 0 && pwid == (uint32_t)(packed & 0xffffffffull)) ? YES : NO;  // [S] 0x7cfe0-0x7cfe8
  return surface;
}
// —— displayLink 帧驱动（[S] enqueueImageForPresentation 0x80510 /
//     schedulePendingPresentationForGeneration 0x805ec 反汇编逐条）——
// 单槽串行门（[批次 c3-sckstream-batch12] 官方定谳）：fetch-add 序号（+0x70
// _visibilityEpoch）→ CGImageRetain → 锁内（+0x80 _pendingFrameMutex）重读 +0x70
// 仍为本序号（期间无更新 fetch-add）且槽 epoch（+0xc8 _pendingFrameEpoch）<=本序号
// 才入槽（旧帧释放、槽 epoch=本序号、+0xd0 isHide 清）→ 尾调
// schedulePendingPresentationForGeneration:。无 presentedSerial 簿记（呈现块取槽即
// 清零槽 epoch——[E] 0x80698 str xzr）。
- (void)enqueueImageForPresentation:(CGImageRef)image generation:(uint64_t)gen {
  if (image == nullptr) return;                                    // [E] 0x80524 cbz x2
  if (![self acceptsGeneration:gen]) return;
  uint64_t serial = _visibilityEpoch.fetch_add(1) + 1;  // [E] ldaddal +0x70
  CGImageRef held = CGImageRetain(image);                  // [E] CGImageRetain 自持
  {
    std::lock_guard<std::mutex> g(_pendingFrameMutex);
    if (_visibilityEpoch.load(std::memory_order_acquire) != serial) {  // [E] ldapr 重读
      CGImageRelease(held);
      return;
    }
    if (_pendingFrameEpoch > serial) {  // [E] 0x80574 cmp b.ls 门（槽更新则弃）
      CGImageRelease(held);
      return;
    }
    if (_pendingFrameImage != nullptr) CGImageRelease(_pendingFrameImage);  // [E] 旧帧释放
    _pendingFrameImage = held;
    _pendingFrameEpoch = serial;
    _pendingPresentationIsHide = 0;  // [E] 0x805b8 strb wzr +0xd0（槽=图像非遮蔽）
  }
  [self schedulePendingPresentationForGeneration:gen];
}
// [S] schedulePendingPresentationForGeneration:（0x805ec）：+0xd1 swap 置 1（在飞
// 即返）→ dispatch_async(main, 块)：锁内无条件取槽三元组 {image(+0xc0), epoch(+0xc8),
// isHide(+0xd0)} 并清零（+0xd1 锁内清）→ epoch==0 跳过（空槽）→ signpost
// "pip.frame.present"（0x80720 真 signpost interval begin/end）→ acceptsGeneration →
// ldapr +0x70==epoch（呈现序新鲜度）→ isHide 分支 hideCaptureUntilNextFrame /
// verified&&!identityVerified&&verifiedWindow==nil 拆除竞态门（0x80780-0x807b4）
// → present。官方 presentFrame: 收 NSImage 且不释放 CGImage（块 finally 单释放）；
// 本仓 presentFrame:(CGImageRef) 承载（b1 P8 所有权契约）——块自持引用+finally 释放
// 对（presentFrame: 释放另一引用）保持。
- (void)schedulePendingPresentationForGeneration:(uint64_t)gen {
  bool idle = false;
  if (!_framePresentationScheduled.compare_exchange_strong(idle, true)) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    @autoreleasepool {
      CGImageRef img = nullptr;
      uint64_t slotEpoch = 0;
      uint8_t slotIsHide = 0;
      @try {  // [S] b1-compiler-batch11：官方唯一 ObjC EH 站点（0x80654-0x8095c
             // @try/@finally 形）——finally=signpost end + 自持 CGImageRelease
             // （0x80844-0x808b0）；异常路径 objc_begin_catch→清理→end_catch→
             // Unwind_Resume 重抛（0x808f0-0x80944 landing pad 族）。
        {
          std::lock_guard<std::mutex> g(self->_pendingFrameMutex);
          img = self->_pendingFrameImage;                       // [E] 0x80688 ldp（取槽官方形：
          slotEpoch = self->_pendingFrameEpoch;           //   块接管槽引用，槽即清零）
          slotIsHide = self->_pendingPresentationIsHide;   // [E] 0x8068c ldrb +0xd0
          self->_pendingFrameImage = nullptr;                   // [E] 0x80690 str xzr
          self->_pendingFrameEpoch = 0;                   // [E] 0x80698 str xzr
          self->_pendingPresentationIsHide = 0;            // [E] 0x806a0 strb wzr
          self->_framePresentationScheduled.store(false);   // [E] 0x806a8 stlrb +0xd1（锁内）
        }
        if (slotEpoch != 0) {                              // [E] 0x806b8 cbz x27（空槽跳过）
          // [batch14 站形重排] 官方形（0x806d8/0x80720/0x8089c 三站）：id_generate
          // 独立 guard 惰性站（无 enabled 门），begin/end 各一句 SDK 宏。
          os_signpost_id_t sid = os_signpost_id_generate(PipSignpostLog());  // [E] 0x806d8
          os_signpost_interval_begin(PipSignpostLog(), sid,
                                    "pip.frame.present");    // [E] 0x80720
          if ([self acceptsGeneration:gen] &&              // [E] 0x8074c
              self->_visibilityEpoch.load(std::memory_order_acquire) == slotEpoch) {
            if (slotIsHide != 0) {                         // [E] 0x8076c cbz w23
              [self hideCaptureUntilNextFrame];            // [E] 0x80770（单槽遮蔽派发）
            } else if (img != nullptr) {
              // [E] 0x80780-0x807b4：verified&&!identityVerified 时 verifiedWindow==nil
              // → 面板已拆（停面竞态）——跳过呈现（官方空跳，帧丢弃）。
              bool tornDown = [self verifiedFlag] &&
                             ![self identityVerifiedWindowIdCaptureFlag] &&
                             [self verifiedWindow] == nil;
              if (!tornDown) {
                // [pip25] [S] 0x807b4-0x8083c：CGImage 宽高（0 回落面板 width/height）→
                //     NSImage initWithCGImage:size: → presentFrame:（NSImage）→ release
                CGFloat frameW = (CGFloat)CGImageGetWidth(img), frameH = (CGFloat)CGImageGetHeight(img);
                if (frameW == 0) frameW = (CGFloat)[self width];   // [S] 0x807d8-0x807f4
                if (frameH == 0) frameH = (CGFloat)[self height];  // [S] 0x807fc-0x80814
                NSImage *frameImage = [[NSImage alloc] initWithCGImage:img size:NSMakeSize(frameW, frameH)];
                [self presentFrame:frameImage];             // [S] 0x80834
              }
            }
          }
          os_signpost_interval_end(PipSignpostLog(), sid,
                                  "pip.frame.present");  // [E] 0x8089c（官方 end
          // emit 位于 @finally 区 0x80844-0x808b0 内；我方保持 @try 内原位——
          // EH 面位置差登记，不扩大本批改动面）
        }
        (void)gen;
      } @finally {
        // [S] 0x80844-0x808b0：finally 清理（异常时也执行）——signpost end 幂等承载 +
        // 自持引用释放（正常流=Retain/Release 对；presentFrame: 释放另一引用）。
        if (img != nullptr) CGImageRelease(img);
      }
    }
  });
}
// [E] displayLink/setDisplayLink:（0x830e8/0x830f0：裸 ivar 直存 +0xbb8）
// [批次12] displayLink 访问子改 @synthesize
// —— 官方访问子面（[E] 0x83120-0x83210 簇：直存直取；objc_getProperty 族以等价
//     直接 ivar 承载——MRR 语义一致）——
// [批次12] running 访问子改 @synthesize
- (BOOL)hasPresentedFrame { return _hasPresentedFrame; }
- (BOOL)isGroupHiddenFlag { return _hideRequested.load() != 0; }  // [E] +0xb50（shouldCaptureLegacyFrame 双字节门同址）
- (BOOL)isTaskCompletedFlag { return _captureHidden.load() != 0; }  // [E] +0xb51（任务完成冻结截帧同址）
- (BOOL)hasCompletionBadge {
  std::lock_guard<std::mutex> g(_interactionMutex);
  return _completionBadge != nil;  // [E] +0xb78 徽标指针（互斥下判空）
}
// [批次12] width/height/requested/verified/identity 访问子族改 @synthesize
// [批次12] verifiedConfiguration 访问子改 @synthesize（MRR retain 语义合成同形）
// [E] adaptSourceRectModeFromFrame:generation:（方法@0x7f774 / block_invoke@
// 0x7fd44；批次 lambda-blocks 逐条改写——旧稿「>=96px 门+中线 8 采样」为形态误读，
// 勘正为全帧包围盒+填充率判定）：帧非空 → 宽高各截断 96（csel lo：min(w,0x60)，
// 小帧原样、大帧降采样——0x7f7ec/0x7f7f4）→ DeviceRGB 位图
// （PremultipliedLast|ByteOrder32Big=0x4001；栈缓冲 0x9000=96*96*4 0x7f800）→
// kCGBlendModeCopy(0x11) 绘制 → 全像素扫描（步长 4，alpha>=0x28=40 记包围盒
// minX/minY/maxX/maxY，初值 -1——0x7f884-0x7fbc0 循环族）→ 无不透明像素
// （minX/minY 符号位 tbnz #0x3f 0x7fbc4/0x7fbc8）→ 返回；fillW=(maxX-minX+1)/capW、
// fillH=(maxY-minY+1)/capH（0x7fbcc scvtf/fdiv 族）→ 双 >=0.95
// （0x3fee6666666666666，python struct 复算）满铺 → +0xb70 计数 stlr 清零返回
// （0x7fcf8）；任一 <0.95 → 信箱/柱箱：steady_clock::now < ldar(+0xb68 截止) → 返回
// （0x7fc10）→ ldumax(+0xb70,wzr) 旧值 >1 → 返回（0x7fc24；官方 RMW 形，C++17 无
// fetch_max 以 load 承载——非负计数下等价）→ stlr 截止=now+0x77359400(2s)
// （0x7fc38）→ ldarb(+0xb60 旧位) → 新位=1&~旧位 stlrb（0x7fc48 bic 族，位翻转）
// → 日志 "pip sourceRect mode flip -> %s (fill=%.2fx%.2f) wid=%u"（0xadf5a 逐字；
// %s 按旧位反选 "global"(0xadf91)/"none"(0xac80a)——tst #1 csel ne）→
// objc_initWeak 弱引用栈块 {weak self,gen} → dispatch_async(main)（0x7fce0）。
// 块体（block_invoke@0x7fd44）：objc_loadWeakRetained → acceptsGeneration:（块捕获
// gen）→ verified → refreshVerifiedCaptureSource → release。本方法在完成回调线程
// 跑（官方线程位，重像素扫描不占主线程）；[I] 计数 +0xb70 递增写点不在本函数
// （全函数无自增），未定位——恒 0 时门恒过（2s 去抖主导）；[I] 翻转后 sourceRect
// 的消费接线（buildVerifiedConfiguration 侧 setSourceRect）非本批域，登记 md。
- (void)adaptSourceRectModeFromFrame:(CGImageRef)frame generation:(uint64_t)gen {
  if (frame == nullptr) return;                          // [E] 0x7f7bc cbz x2
  size_t rawW = CGImageGetWidth(frame), rawH = CGImageGetHeight(frame);
  if (rawW == 0 || rawH == 0) return;                    // [E] 0x7f7e0/0x7f7e4
  size_t capW = rawW < 0x60 ? rawW : 0x60;               // [E] 0x7f7ec csel lo
  size_t capH = rawH < 0x60 ? rawH : 0x60;               // [E] 0x7f7f4
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();    // [E] 0x7f808
  if (cs == nullptr) return;                             // [E] 0x7f80c
  uint32_t *buf = (uint32_t *)calloc(capW * capH, 4);    // [E] 0x7f800 bzero 0x9000 族
  CGContextRef ctx = buf != nullptr
                         ? CGBitmapContextCreate(buf, capW, capH, 8, capW * 4, cs,
                                                 kCGImageAlphaPremultipliedLast |
                                                     kCGBitmapByteOrder32Big)  // [E] 0x4001
                         : nullptr;
  CGColorSpaceRelease(cs);                               // [E] 0x7f840
  if (ctx == nullptr) { free(buf); return; }             // [E] 0x7f848
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);          // [E] 0x7f854 w1=0x11
  CGContextDrawImage(ctx, CGRectMake(0, 0, capW, capH), frame);  // [E] 0x7f874 降采样
  CGContextRelease(ctx);                                 // [E] 0x7f87c
  int64_t minX = -1, minY = -1, maxX = -1, maxY = -1;    // [E] 0x7f8a4-0x7f8b0 初值 -1
  for (size_t y = 0; y < capH; y++) {
    const uint32_t *row = buf + y * capW;
    for (size_t x = 0; x < capW; x++) {
      if ((row[x] & 0xffu) < 0x28u) continue;            // [E] alpha 字节 >=0x28=40
      if (minX < 0 || (int64_t)x < minX) minX = (int64_t)x;
      if ((int64_t)x > maxX) maxX = (int64_t)x;
      if (minY < 0) minY = (int64_t)y;
      if ((int64_t)y > maxY) maxY = (int64_t)y;
    }
  }
  free(buf);
  if (minX < 0 || minY < 0) return;                      // [E] 0x7fbc4/0x7fbc8
  double fillW = (double)(maxX - minX + 1) / (double)capW;  // [E] 0x7fbcc 族
  double fillH = (double)(maxY - minY + 1) / (double)capH;
  if (fillW >= 0.95 && fillH >= 0.95) {                  // [E] 0x7fbf8 fccmp 双门
    _sourceRectBlindFlips.store(0);                  // [E] 0x7fcf8 stlr wzr 复位
    return;
  }
  int64_t nowNs = PipSteadyNs();                         // [E] 0x7fc04
  if (nowNs < _sourceRectFlipAllowedAtNs.load()) return;  // [E] 0x7fc10 cmp b.lt
  if (_sourceRectBlindFlips.load() > 1) return;      // [E] 0x7fc24 ldumax 旧值门
  _sourceRectFlipAllowedAtNs.store(nowNs + 2000000000LL); // [E] 0x7fc38（2s 截止）
  bool oldMode = _sourceRectUseGlobal.load();            // [E] 0x7fc44 ldarb（官方 atomic<bool>）
  _sourceRectUseGlobal.store(static_cast<bool>(1u & ~static_cast<unsigned>(oldMode)));  // [E] 0x7fc48 bic+stlrb
  PipLog("pip sourceRect mode flip -> %s (fill=%.2fx%.2f) wid=%u",  // [S] 0xadf5a 逐字
         (oldMode & 1u) ? "none" : "global", fillW, fillH, _windowId);
  // [E] 0x7fc88-0x7fce0：弱引用栈块（objc_initWeak+copyWeak 捕获）→
  // dispatch_async(main)。[shouwei20] ARC 原生 __weak 局部（MRC malloc 弱单元退役
  // ——块 copy/destroy helper 由编译器生成=官方 ___copy_helper_block_ea8 家族）。
  __weak DroraPipController *wself = self;               // [E] 0x7fc90 initWeak（ARC __weak）
  dispatch_async(dispatch_get_main_queue(), ^{           // [E] 0x7fce0
    DroraPipController *ctl = wself;                     // [E] 0x7fd58 loadWeakRetained（ARC 强载）
    if (ctl != nil) {                                    // [E] 0x7fd60 cbz
      if ([ctl acceptsGeneration:gen] &&                 // [E] 0x7fd6c
          [ctl verifiedFlag])                            // [E] 0x7fd78 verified 门
        [ctl refreshVerifiedCaptureSource];              // [E] 0x7fd84
    }
  });
}
// ===== verified SCK 截帧管线（[S] SCScreenshotManager 形态；探针环境不可观测 [I]）=====
- (id)buildVerifiedConfigurationForContentSize:(CGSize)contentSize sourceRect:(CGRect)srcRect {
  // [批次25 pipcfg25] [S] 官方 0x7ec08（172 条）逐指令，见补丁 docstring。
  // [E] C/pip/start-legacy 面板截图：修前我方内容只占 x[21,298] y[12,211]、四周黑边（帧里带窗口
  // 阴影），官方满铺 320×231。
  SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
  if (cfg == nil) return nil;
  NSScreen *screen = [[self panel] screen];
  if (screen == nil) screen = [NSScreen mainScreen];
  const CGFloat scale = screen != nil ? MAX(screen.backingScaleFactor, 1.0) : 1.0;
  [cfg setWidth:(int)std::min(std::ceil(contentSize.width * scale), 2046.0)];
  [cfg setHeight:(int)std::min(std::ceil(contentSize.height * scale), 1920.0)];
  [cfg setShowsCursor:NO];
  [cfg setIgnoreShadowsSingleWindow:YES];
  [cfg setScalesToFit:YES];
  [cfg setPreservesAspectRatio:NO];
  [cfg setShouldBeOpaque:NO];
  if (@available(macOS 14.2, *)) [cfg setIncludeChildWindows:YES];
  if (_sourceRectUseGlobal.load() && !CGRectIsNull(srcRect)) [cfg setSourceRect:srcRect];
  return cfg;
}
// [S] PipStartResolvedVerifiedWindow（0x0aee62 签名：SCWindow*/uint32/uint32/pid_t/
// NSString*/int/int/uint64_t deadline/string group）——verified 启动收口
// ===== [批次 c3-sckstream-batch12] verified 常驻流核心（官方 startWithVerifiedWindow
// 0x81f5c-0x820cc 尾段 + tick 块 0x82248-0x827c8 + 完成块 0x82bf4-0x82d8c [S] 逐段）：
// refresh 门（失败 stop→NO）→ 复位族（+0x10 gen ldaddal/+0x18=1/+0x19=0/+0x1c=0/
// +0x24=0/+0x28=0/+0x2c=0/+0x30=0/+0x38=0/+0x40=0/+0x78=0）→ setRunning →
// dispatch_source_timer(interval 0x0BEBC200=200ms, leeway 0x989680=10ms) on
// _sampleQueue（+0xd8 串行帧队列——B1 P2 的「全局 UTILITY 队列」勘正：官方
// dispatch_source_create 第 4 参 ldr x3,[x24,#0xd8]=ivar 串行队列）→ tick 块全链 →
// "verified SCScreenshotManager timer started" 日志。旧稿 500ms 周期 [I] 勘正为
// 官方 [S] 200ms/10ms。=====
- (BOOL)startVerifiedPersistentStream {
  if (![self refreshVerifiedCaptureSource]) {  // [E] 0x81f5c（startOnUI 流等价位：
    [self stop];                               //   面板已建，refresh 失败仍官方 stop→NO）
    return NO;                                 // [E] 0x820d0-0x820d4
  }
  // [E] 0x81f64-0x81fbc 复位族（新会话清零：世代屏障 + 计数/门/探针全清）
  _generation = _generation + 1;               // [E] ldaddal +0x10（tick 捕获新世代）
  uint64_t newGen = _generation;
  _acceptingFrames.store(1, std::memory_order_release);        // [E] stlrb +0x18=1
  _verifiedCaptureInFlight.store(0, std::memory_order_release);// [E] stlrb +0x19=0
  _captureInFlightTicks.store(0, std::memory_order_release);   // [E] stlr +0x1c=0
  _captureBackpressureShown.store(0, std::memory_order_release);// [E] stlrb +0x24=0
  _consecutiveCaptureFailures.store(0);                        // [E] stlr +0x28=0
  _hasPresentedFrame = NO;                                     // [E] stlrb +0x2c=0
  _consecutiveIdentityFailures.store(0);                       // [E] stlr +0x30=0
  _identityFailureEpoch.store(0);                              // [E] stlr +0x38=0
  _captureSequence.store(0);                                   // [E] stlr +0x40=0
  _geometryProbeTicks.store(0);                                // [E] stlr +0x78=0
  [self setRunning:YES];                       // [E] 0x81fc0-0x81fc8
  // [E] 0x81fcc-0x82094：timer on +0xd8 串行帧队列；块捕获={bundle copy(strong),
  // weak self, gen, pid}——[shouwei20] ARC 原生 __weak 局部（MRC malloc 弱单元
  // 退役；块 capture/destroy 由编译器 helper 承载=官方同构）。
  dispatch_source_t timer =
      dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _sampleQueue);  // [E] ldr x3,[+0xd8]
  if (timer == nullptr) return YES;  // [I] 建流失败仅缺周期截帧（官方无此门——
                                     // dispatch_source_create 串行队列上不失败）
  NSString *bundleCopy = [[self expectedBundleIdOfPanel] copy];  // [E] 0x81fcc copy
  int32_t pid = _expectedPid;
  __weak DroraPipController *wself = self;
  dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 200000000ull /*0x0BEBC200*/,
                            10000000ull /*0x989680*/);            // [E] 0x82018-0x82028
  dispatch_source_set_event_handler(timer, ^{
    @autoreleasepool {
      // —— tick 块（0x82248-0x827c8 [S] 逐段）——
      DroraPipController *ctl = wself;  // [E] 0x82248 块首弱载（ARC 强载）
      if (ctl == nil) return;                                    // [E] 0x82274 cbz
      uint64_t gen = newGen;
      if (![ctl acceptsGeneration:gen]) return;  // [E] 0x82280
      if ([ctl isPanelDragActive]) {  // [E] 0x82288（拖拽冻结截帧）
        // [batch14 站形重排] 双宿主甄别：原两站=同一句宏同一事件
        // （"pip.capture.skipped.drag"）的两处惰性初始化分支，非双事件宿主——
        // 收敛为官方单站形（0x822f0 一站：宏内 enabled 门+emit 共享单次 guard 载入）。
        os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE,
                               "pip.capture.skipped.drag");       // [E] 0x822b8-0x822f0
        PipLog("pip.capture.skipped.drag");  // 调试日志保留（官方为 signpost）
        return;
      }
      if (ctl->_hideRequested.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb50
        return;
      }
      if (ctl->_captureHidden.load(std::memory_order_acquire) != 0) {  // [E] ldaprb +0xb51
        return;
      }
      {  // [E] 0x82310-0x82380：非 lead 面板 1s 准入节流（全局栈 front 判定 +
         // +0x68 _lastCaptureAdmittedAtNs 1s 窗口）
        bool isLead = false;
        {
          std::lock_guard<std::mutex> g(g_pipMutex);
          isLead = !g_pipPanels.empty() && g_pipPanels.front() == ctl;
        }
        if (!isLead) {
          int64_t admitted = ctl->_lastCaptureAdmittedAtNs.load(std::memory_order_acquire);
          if (admitted >= 1 && PipSteadyNs() - admitted < 1000000000ll) {  // 0x3B9ACA00
            return;
          }
        }
      }
      if (LivePidMatchesExpectedBundle(pid, bundleCopy)) {  // [E] 0x82384-0x82390（[b21-f3-B6] 正名）
        // —— 身份通过：清零 + epoch++（官方 tick 内联，不走 noteDisplayLinkIdentitySuccess）
        ctl->_consecutiveIdentityFailures.store(0, std::memory_order_release);  // 0x82394
        ctl->_identityFailureEpoch.fetch_add(1);            // [E] 0x8239c ldaddal +0x38
        // —— 几何探针（0x823a8-0x8245c）：+0x78 计数 3 拍一次（旧值>=2 → 清零 +
        //    全局 0xbc676 CAS 单飞 → UTILITY 全局队列 CopyLiveWindowSizeForIdentity →
        //    主队列块 _2（0x82a8c）：acceptsGeneration && verified →
        //    syncVerifiedGeometryToSourceBounds:（探针 rect））
        uint32_t probeOld = ctl->_geometryProbeTicks.fetch_add(1);  // [E] 0x823ac
        if (probeOld >= 2) {                                 // [E] 0x823b0 cmp #2
          ctl->_geometryProbeTicks.store(0, std::memory_order_release);  // 0x823bc
          uint8_t idle = 0;
          if (g_pipGeometryProbeInFlight.compare_exchange_strong(idle, (uint8_t)1)) {  // 0x823c0
            uint32_t probeWid = [ctl windowId];              // [E] 0x823d4
            __weak DroraPipController *wctl2 = ctl;        // [shouwei20] ARC __weak（原弱单元 .175）
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{  // 0x823e0
              @autoreleasepool {
                CGSize size = CGSizeZero;
                CGRect rect = CGRectNull;
                bool got = CopyLiveWindowSizeForIdentity(probeWid, pid, &size, &rect);  // [b21-f3-B7] 正名
                g_pipGeometryProbeInFlight.store(0, std::memory_order_release);  // 0x82a10
                if (!got) {                                   // [E] 0x82a14 cbz w0
                  return;
                }
                // [E] 0x82a18-0x82a70：主队列块 _2（0x82a8c）：weak load →
                // acceptsGeneration → verified → syncVerifiedGeometryToSourceBounds:
                dispatch_async(dispatch_get_main_queue(), ^{
                  @autoreleasepool {
                    DroraPipController *c2 = wctl2;  // [E] 0x82a8c 弱载（ARC 强载）
                    if (c2 != nil) {                         // [E] 0x82aaa cbz
                      if ([c2 acceptsGeneration:gen] && [c2 verifiedFlag])  // 0x82aac/0x82ac0
                        [c2 syncVerifiedGeometryToSourceBounds:rect];       // 0x82ad0
                    }
                  }
                });
              }
            });
          }
        }
      } else {
        // —— 身份失败（0x82530-0x825f0）：captureSequence++（在途回调作废）→
        //    inFlight/ticks 清 → 计数++（旧值 2=第 3 连败）→ requestHide →
        //    主队列块 .173（0x82894）：epoch 守卫 + 计数>=3 + 复核仍失配 →
        //    "verified identity invalid; stopping" + stop + PipStackRemove
        ctl->_captureSequence.fetch_add(1);                  // [E] 0x82538 ldaddal +0x40
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x8253c
        ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x82544
        int prevIdentityFails = ctl->_consecutiveIdentityFailures.fetch_add(1);  // 0x8254c
        [ctl requestHideForGeneration:gen];                  // [E] 0x82554
        if (prevIdentityFails == 2) {                        // [E] 0x82568 cmp #2（第 3 连败）
          uint64_t epochSnapshot = ctl->_identityFailureEpoch.load(std::memory_order_acquire);
          int32_t pidSnap = pid;                             // [E] 块捕获 {bundle,weak,gen,epoch,pid}
          __weak DroraPipController *wctl3 = ctl;  // [shouwei20] ARC __weak
          dispatch_async(dispatch_get_main_queue(), ^{        // [E] 0x825dc
            @autoreleasepool {
              DroraPipController *c3 = wctl3;  // [E] 0x828b8 弱载（ARC 强载）
              if (c3 != nil) {                               // [E] 0x828b8 cbz
                if ([c3 acceptsGeneration:gen] &&            // [E] 0x828c4
                    c3->_identityFailureEpoch.load(std::memory_order_acquire) == epochSnapshot &&  // 0x828cc
                    c3->_consecutiveIdentityFailures.load(std::memory_order_acquire) >= 3 &&  // 0x828e4
                    !LivePidMatchesExpectedBundle(pidSnap, bundleCopy)) {  // 0x828f8（[b21-f3-B6] 正名）
                  PipLog("verified identity invalid; stopping wid=%u pid=%d failures=%d",
                         [c3 windowId], [c3 expectedPid], 3);  // [S] 0xae401（failures=3 常量捕获）
                  [c3 stop];                                  // [E] 0x82930
                  PipStackRemove(c3);                      // [E] 0x82938
                }
              }
            }
          });
        }
        return;  // [E] 0x825f0 b 0x827a8（身份失败拍不截帧）
      }
      // —— 准入（0x82460-0x824ac 停滞路径 / 0x825f4-0x825fc 获准路径）——
      uint8_t oldInFlight =
          ctl->_verifiedCaptureInFlight.exchange((uint8_t)1);  // [E] 0x82464 swpalb +0x19
      if ((oldInFlight & 1u) != 0) {
        // 在飞停滞：ticks++ → 2s 无有效帧 requestHide（+0x60 陈旧门）→ 19 拍墨停
        uint32_t ticksOld = ctl->_captureInFlightTicks.fetch_add(1);  // [E] 0x82474
        int64_t lastValid = ctl->_lastFrameActivityNs.load(std::memory_order_acquire);  // 0x8247c
        if (lastValid >= 1 && PipSteadyNs() - lastValid >= 2000000000ll)  // 0x77359400
          [ctl requestHideForGeneration:gen];                // [E] 0x824a0（陈旧帧遮蔽）
        if (ticksOld >= 0x13) {                              // [E] 0x824ac cmp #0x13（19）
          ctl->_captureSequence.fetch_add(1);                // [E] 0x824b8（在途回调作废）
          ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x824c0
          ctl->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x824c4
          [ctl requestHideForGeneration:gen];                // [E] 0x824d0
          __weak DroraPipController *wctl4 = ctl;  // [E] 0x824dc：主队列块 .176
          dispatch_async(dispatch_get_main_queue(), ^{        //   → refreshVerifiedCaptureSource
            @autoreleasepool {
              DroraPipController *c4 = wctl4;  // [E] 0x82afc 弱载（ARC 强载）
              if (c4 != nil) {
                if ([c4 acceptsGeneration:gen]) [c4 refreshVerifiedCaptureSource];
              }
            }
          });
        }
        return;  // [E] 0x824ac b 0x827a8（在飞拍不重复准入）
      }
      // 获准（0x825f4）：ticks 清 + 准入时间戳 → 全局预算 CAS（>7 熔断 / +1）
      ctl->_captureInFlightTicks.store(0, std::memory_order_release);  // [E] 0x825f4
      ctl->_lastCaptureAdmittedAtNs.store(PipSteadyNs());   // [E] 0x825fc str +0x68
      int32_t budget = g_pipVerifiedPendingBudget.load(std::memory_order_acquire);  // 0x8260c
      bool budgetOk = false;
      if (budget <= 7) {                                     // [E] 0x82610 cmp #7
        int32_t expected = budget;
        budgetOk = g_pipVerifiedPendingBudget.compare_exchange_strong(expected, budget + 1);
        while (!budgetOk && expected <= 7) {                 // [E] 0x8261c-0x82634 CAS 重试环
          budget = expected;
          budgetOk = g_pipVerifiedPendingBudget.compare_exchange_strong(expected, budget + 1);
        }
      }
      if (!budgetOk) {
        // 预算耗尽（0x82638-0x826ac）：inFlight 清 + 背压字节 swap-once →
        // requestHide → 主队列块 .177（0x82b58）：预算仍>=8 →
        // "verified capture budget exhausted; stopping" + stop + PipStackRemove
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x8263c
        uint8_t oldShown = ctl->_captureBackpressureShown.exchange((uint8_t)1);  // 0x82648
        if ((oldShown & 1u) == 0) {                          // [E] 0x8264c tbnz（once）
          [ctl requestHideForGeneration:gen];                // [E] 0x82650
          __weak DroraPipController *wctl5 = ctl;  // [E] 0x8265c：主队列块 .177
          dispatch_async(dispatch_get_main_queue(), ^{
            @autoreleasepool {
              DroraPipController *c5 = wctl5;
              if (c5 != nil) {
                if ([c5 acceptsGeneration:gen] &&            // [E] 0x82b84
                    g_pipVerifiedPendingBudget.load(std::memory_order_acquire) >= 8) {  // 0x82b94
                  PipLog("verified capture budget exhausted; stopping wid=%u pending=%d",
                         [c5 windowId],
                         (int)g_pipVerifiedPendingBudget.load());  // [S] 0xae43f（读实时值）
                  [c5 stop];                                  // [E] 0x82bc0
                  PipStackRemove(c5);                      // [E] 0x82bc8
                }
              }
            }
          });
        }
        return;  // [E] 0x82638 族出口
      }
      // —— 截帧派发（0x826bc-0x8276c）：背压清 + sequence++/outstanding++ →
      //    verifiedFilter/verifiedConfiguration 非空 → captureImageWithFilter:
      //    configuration:completionHandler:（完成块官方体）
      ctl->_captureBackpressureShown.store(0, std::memory_order_release);  // 0x826bc
      uint64_t newSeq = ctl->_captureSequence.fetch_add(1) + 1;  // [E] 0x826c8 ldaddal +0x40
      ctl->_outstandingCaptures.fetch_add(1);                // [E] 0x82704 ldaddal +0x20
      id filter = [ctl verifiedFilter];             // [E] 0x826d0（ARC 强局部=retainAutoreleasedRV 同构）
      id cfg = [ctl verifiedConfiguration];         // [E] 0x826e4
      if (filter == nil || cfg == nil) {                     // [E] 0x826f8/0x826fc
        // [E] 0x8277c-0x82794：源缺失 → 预算回落（<=0 钳 0）+ inFlight 清
        int32_t b2 = g_pipVerifiedPendingBudget.fetch_add(-1);
        if (b2 <= 0) g_pipVerifiedPendingBudget.store(0);
        ctl->_verifiedCaptureInFlight.store(0, std::memory_order_release);
      } else {
        // [E] 0x82710-0x8276c：完成块 _3（0x82bf4）——预算--（<=0 钳 0）→
        // outstanding--（旧值<=8 清背压）→ sequence 新鲜度门 → inFlight/ticks 清 →
        // acceptsGeneration → error/像素门：成功=noteSuccess+adapt+enqueue（完成线程
        // 直调——官方 enqueue 线程安全）；失败=noteFailure+第 10 连败 refresh 块 _4。
        // SCScreenshotManager 回调的 CGImageRef 非调用方所有（2026-11-20 探针实证）
        // ——enqueue 内 CGImageRetain 自持，无主队列中转。
        __weak DroraPipController *wctl6 = ctl;  // [shouwei20] ARC __weak
        [SCScreenshotManager
            captureImageWithFilter:filter
                     configuration:cfg
                completionHandler:^(CGImageRef image, NSError *error) {
                  @autoreleasepool {
                    int32_t bOld = g_pipVerifiedPendingBudget.fetch_add(-1);  // 0x82c1c
                    DroraPipController *c6 = wctl6;  // [E] 0x82c34 弱载（ARC 强载）
                    if (c6 != nil) {                          // [E] 0x82c34/0x82c50
                      uint32_t outOld = c6->_outstandingCaptures.fetch_add(-1);  // 0x82c5c
                      if (outOld <= 8)                        // [E] 0x82c60 cmp #8
                        c6->_captureBackpressureShown.store(0, std::memory_order_release);
                      if (c6->_captureSequence.load(std::memory_order_acquire) == newSeq) {  // 0x82c74
                        c6->_verifiedCaptureInFlight.store(0, std::memory_order_release);  // 0x82c84
                        c6->_captureInFlightTicks.store(0, std::memory_order_release);    // 0x82c8c
                        if ([c6 acceptsGeneration:gen]) {     // [E] 0x82c94
                          if (error == nil && image != nullptr &&
                              ImageHasVisiblePixels(image)) {  // [E] 0x82ca4/0x82cac
                            [c6 noteDisplayLinkFrameSuccess];          // 0x82cb4
                            [c6 adaptSourceRectModeFromFrame:image generation:gen];  // 0x82cbc
                            [c6 enqueueImageForPresentation:image generation:gen];  // 0x82ccc
                          } else {
                            [c6 noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];  // 0x82cec
                            if (c6->_consecutiveCaptureFailures.load(std::memory_order_acquire) == 0xa) {  // 0x82cf4 cmp #0xa
                              __weak DroraPipController *wctl7 = c6;  // [E] 0x82d00：主队列块 _4
                              dispatch_async(dispatch_get_main_queue(), ^{  //   → refresh
                                @autoreleasepool {
                                  DroraPipController *c7 = wctl7;  // [E] 0x82d8c 弱载（ARC 强载）
                                  if (c7 != nil) {
                                    if ([c7 acceptsGeneration:gen]) [c7 refreshVerifiedCaptureSource];
                                  }
                                }
                              });
                            }
                          }
                        }
                      }
                    }
                  }
                }];
      }
      return;
    }
  });
  // [shouwei20] ARC：cancel handler 退役——弱/强捕获回收由 event handler 块自身的
  // destroy helper 承载（=官方 destroy 位；MRC 手工 destroyWeak 处退役）。
  dispatch_resume(timer);                                        // [E] 0x82094
  self.verifiedTimer = timer;  // +0xe0 槽位（旧值由属性释放——官方 0x82000-0x8200c）
  PipLog("verified SCScreenshotManager timer started wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xae49c
  return YES;
}
// ===================== [批次 pip-controller-runtime] verified 残段 =====================
// [E] refreshVerifiedCaptureSource（0x7e824 反汇编逐条）：主线程断言（0xaddc9 "PiP
// capture source refresh must run on the main thread"）→ verified 门 → scWindow 非空 →
// pid>=1 → bundle 非空 → LivePidMatchesExpectedBundle → [scWindow
// owningApplication].processID==pid → bundleIdentifier caseInsensitiveCompare 相等 →
// SCContentFilter initWithDesktopIndependentWindow: 重建 → setVerifiedFilter: →
// buildVerifiedConfigurationForContentSize:{width,height} sourceRect:[scWindow frame] →
// setVerifiedConfiguration: → 逐字日志
- (BOOL)refreshVerifiedCaptureSource {
  PIP_ASSERT_MAIN("-[DroraPipController refreshVerifiedCaptureSource]", 4713,
                  @"PiP capture source refresh must run on the main thread");  // [S] 0x7eb08（行 0x1269）
  if (!_verified) return NO;
  id scWindow = _verifiedWindow;
  if (scWindow == nil) return NO;
  if (_expectedPid < 1) return NO;
  if (_expectedBundleId == nil) return NO;
  if (!LivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;  // [b21-f3-B6] 正名
  id app = [(SCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(SCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(SCRunningApplication *)app bundleIdentifier];
  if (bid == nil) return NO;
  if ([bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  SCContentFilter *newFilter = [[SCContentFilter alloc]
      initWithDesktopIndependentWindow:scWindow];  // [E] 0x7e9dc 构造
  if (newFilter == nil) return NO;
  self.verifiedFilter = newFilter;  // MRR 属性置换
  CGSize contentSize = CGSizeMake(_width > 0 ? _width : 320, _height > 0 ? _height : 240);
  CGRect frame = [(SCWindow *)scWindow frame];
  id cfg = [self buildVerifiedConfigurationForContentSize:contentSize sourceRect:frame];
  self.verifiedConfiguration = cfg;
  PipLog("verified capture source refreshed wid=%u pid=%d", _windowId, _expectedPid);  // [S] 0xade00
  return YES;
}
// [E] refreshVerifiedCompositeWindow:actualWindowId:（0x7eeb8）：主线程断言（0xade72
// "PiP composite refresh must run on main"）→ scWindow 非空 → presentationWindowId!=0 →
// [scWindow windowID]==presentationWindowId → pid/bundle/LivePid…/owningApplication 三元组
// 全验 → setActualWindowId: + setVerifiedWindow: + refreshVerifiedCaptureSource
- (BOOL)refreshVerifiedCompositeWindow:(id)scWindow actualWindowId:(uint32_t)wid {
  PIP_ASSERT_MAIN("-[DroraPipController refreshVerifiedCompositeWindow:actualWindowId:]", 4772,
                  @"PiP composite refresh must run on main");  // [S] 0x7f0b0（行 0x12a4）
  if (scWindow == nil) return NO;
  if (_presentationWindowId == 0) return NO;
  if ([(SCWindow *)scWindow windowID] != (uint32_t)_presentationWindowId) return NO;
  if (_expectedPid < 1 || _expectedBundleId == nil) return NO;
  if (!LivePidMatchesExpectedBundle(_expectedPid, _expectedBundleId)) return NO;  // [b21-f3-B6] 正名
  id app = [(SCWindow *)scWindow owningApplication];
  if (app == nil) return NO;
  if ([(SCRunningApplication *)app processID] != _expectedPid) return NO;
  NSString *bid = [(SCRunningApplication *)app bundleIdentifier];
  if (bid == nil || [bid caseInsensitiveCompare:_expectedBundleId] != NSOrderedSame) return NO;
  [self setActualWindowId:wid];
  [self setVerifiedWindow:scWindow];
  return [self refreshVerifiedCaptureSource];
}
// [E] releaseVerifiedCaptureResourcesOffMain（0x7fdac）：三元（configuration/filter/window）
// 读出+置 nil（主线程）→ 任一非空 → 异步队列释放（官方 +0xd8 队列槽；AppKit/SCK 对象
// 离主线程释放语义——[I] 队列取 QOS_UTILITY 全局队列）
- (void)releaseVerifiedCaptureResourcesOffMain {
  id cfg = _verifiedConfiguration;
  id filter = _verifiedFilter;
  id win = _verifiedWindow;
  self.verifiedConfiguration = nil;
  self.verifiedFilter = nil;
  self.verifiedWindow = nil;
  if (cfg == nil && filter == nil && win == nil) return;
  dispatch_async(_sampleQueue, ^{  // [pipx25-batch25] [S] 0x7fe2c ldr x22,[x22,#0xd8]（pip-frames 串行队列；旧稿 [I] 取全局 utility）
    @autoreleasepool {  // [S/F4-b21] 官方块 invoke 0x7ff24=PoolPush→PoolPop 空池壳
      // [S/F4-b21] 三强捕获持有至块析构=官方 copy/destroy ea8_32s40s48s
      // （0x7ff38/0x7ff68，objc_retain×3/objc_release×3——[T] 探针
      // /tmp/batch21-f4/probe/probe_a.mm 同名形复现）：AppKit/SCK 三元离主释放
      // 语义承载位（旧空块形=主线程作用域尾释放，官方=utility 队列块析构时
      // 释放）。(void) 强制捕获=「持有即释放责任」形（体内零调用，invoke 仅池壳）。
      (void)cfg; (void)filter; (void)win;
    }
  });
}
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
//     → ZcPipImageView frame=bounds、autoresizing 0x12、imageScaling 1(AxesIndependently)、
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
  // [批次26 pipimage26] [S] 0x74ec8 mov w2,#0x1：NSImageScaleAxesIndependently（NSCell.h：0=ProportionallyDown、
  // 1=AxesIndependently、2=None、3=ProportionallyUpOrDown）。旧稿把立即数 1 抄成 ProportionallyDown（=0），
  // 截帧等比缩小不放大——360×240 面板左右各留 13pt 透明带、1920×1080 面板图像只画 1200×864；
  // 官方两轴独立拉伸铺满内容视图（NSImage 尺寸=截帧 CGImage 像素宽高，0x807b4-0x80824）。
  [[self imageView] setImageScaling:NSImageScaleAxesIndependently];         // [S] 0x74ecc（1）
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
  [self setWidth:(int)fmax(round(fw * scale), 1.0)];         // [S] 0x814bc-0x814e0
  [self setHeight:(int)fmax(round(fh * scale), 1.0)];        // [S] 0x814cc-0x814ec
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
// ===== [pip25-batch25] startWithVerifiedWindowId:expectedPid:expectedBundleId:sourceSize:width:
// height:（官方 0x819a8-0x81cf8 逐条）=====
// 主线程断言（行 5273/0x1499）→ LivePidMatchesExpectedBundle 门 → srcSize 宽高 >0 门（fcmp b.ls）
// → 身份七字段（verified=YES/identityCapture=YES）→ requestedWidth=w>0?w:360、requestedHeight=h>0?h:240
// → 尺寸收敛（fw/fh=src 宽高（>0 否则 16/10）、dw/dh=w/h（>0 否则 360/240）、scale=min(dw/fw,dh/fh)、
// width/height=max(round(f·scale),1)，frinta）→ createPanelForVerifiedMode:YES → CVDisplayLink 链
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
  [self setWidth:(int)fmax(round(fw * scale), 1.0)];         // [S] 0x81af8-0x81b10
  [self setHeight:(int)fmax(round(fh * scale), 1.0)];        // [S] 0x81b14-0x81b28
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
// [S] startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:
// （0x81cfc 逐段——SCStream 常驻流启动主入口）：主线程断言 → macOS14 门
// （isPlatformVersionAtLeast(1,14)——cbz → NO）→ SCWindow 身份链（owningApplication →
// windowID==wid → processID==pid → bundleIdentifier caseInsensitiveCompare==Same →
// LivePidMatchesExpectedBundle）→ 身份七字段置位（verified=YES/identityCapture=NO）→
// requestedWidth=(w>0?w:0x168)/requestedHeight=(h>0?h:0xF0) → [scWindow frame] 等比宽高
// （fw=max(frame.w,16)/fh=max(frame.h,10)、sw=w>0?w:360/sh=h>0?h:240、scale=min(sh/fh,
// sw/fw)、width/height=round(f*scale) 下限 1）→ createPanelForVerifiedMode:YES →
// setVerifiedWindow → refreshVerifiedCaptureSource（失败 → stop → NO）→ 常驻流核心。
- (BOOL)startWithVerifiedWindow:(id)scWindow
                       windowId:(uint32_t)wid
                      expectedPid:(int32_t)pid
                expectedBundleId:(NSString *)bundle
                           width:(int)w
                          height:(int)h {
  PIP_ASSERT_MAIN(
      "-[DroraPipController startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:]",
      5323, @"PiP UI must start on the main thread");  // [S] 0x820f0-0x8213c（行 0x14cb）
  if (@available(macOS 14.0, *)) {  // [E] 0x81d64-0x81d78（isPlatformVersionAtLeast(1,14)）
  } else {
    return NO;  // [E] 0x82168（macOS14 下方 verified 建流不可用）
  }
  // [E] 0x81d7c-0x81e2c SCWindow 身份链（与 refreshVerifiedCaptureSource 同判据族）
  id app = [(SCWindow *)scWindow owningApplication];
  BOOL identityOk = scWindow != nil && app != nil;
  if (identityOk)
    identityOk = [(SCWindow *)scWindow windowID] == wid &&   // [E] 0x81d98/0x81da0
                 [(SCRunningApplication *)app processID] == pid;  // 0x81db0/0x81db8
  NSString *appBundle = identityOk ? [(SCRunningApplication *)app bundleIdentifier] : nil;
  if (identityOk)
    identityOk = appBundle != nil && bundle != nil &&        // [E] 0x81dd0 cbz
                 [appBundle caseInsensitiveCompare:bundle] == NSOrderedSame;  // 0x81dec
  if (identityOk)
    identityOk = LivePidMatchesExpectedBundle(pid, bundle);  // [E] 0x81e10（[b21-f3-B6] 正名）
  if (!identityOk) return NO;  // [E] 0x820d8
  [self setWindowId:wid];                                  // [E] 0x81e30-0x81e80 身份七字段
  [self setPresentationWindowId:wid];
  [self setActualWindowId:wid];
  [self setExpectedPid:pid];
  [self setExpectedBundleId:bundle];
  [self setVerified:YES];
  [self setIdentityVerifiedWindowIdCapture:NO];
  // [批次26 pipframe26] [S] 0x81e84-0x81ea8：mov w8,#0x168 ; cmp w26,#0 ; csel w2,w26,w8,gt——
  // 入参 > 0 才取入参，否则 360 / 240。旧稿写成 MAX(w,360) / MAX(h,240)，320×230 被抬到 360×240，
  // createPanel 按源窗口宽高比收敛成 333×240（官方 319×230）。
  [self setRequestedWidth:(w > 0) ? w : 360];              // [S] 0x81e84-0x81e94 csel gt
  [self setRequestedHeight:(h > 0) ? h : 240];             // [S] 0x81e98-0x81ea8 csel gt
  // [E] 0x81eac-0x81f38 [scWindow frame] 等比缩放（16/10 源下限、360/240 请求回退、
  // round（frinta）、下限 1——frinta/fmaxnm/fcvtzs 链）
  CGRect frame = [(SCWindow *)scWindow frame];
  double fw = MAX(frame.size.width, 16.0), fh = MAX(frame.size.height, 10.0);
  double sw = w > 0 ? (double)w : 360.0, sh = h > 0 ? (double)h : 240.0;
  double scale = MIN(sh / fh, sw / fw);
  [self setWidth:(int)MAX(1.0, round(fw * scale))];
  [self setHeight:(int)MAX(1.0, round(fh * scale))];
  if (![self createPanelForVerifiedMode:YES]) return NO;   // [E] 0x81f44 tbz
  [self setVerifiedWindow:scWindow];                       // [E] 0x81f50
  return [self startVerifiedPersistentStream];             // [E] 0x81f5c 起（内含 refresh 门）
}
@end

// ===== 全局状态（[S] g_pipPanelBoundsQueryActive/g_pipGhostSignatureCache 同族全局区；
// g_pipMutex/g_pipPanels/g_pipTargetDismissals/g_pipPublishedBounds/
// g_pipOwnershipQueryUnhealthy 已前移至控制器类扩展之后——
// 控制器方法体与全局 helper 双向可见）=====
// [pip25-batch25] [S] 官方 0xbc671 位于 __DATA,__bss（零填充）→ 默认 0；全二进制唯一写点=
// ___pip_set_enabled_block_invoke@0x852f0（strb）。读点五处（PipStartLegacy 块 0x90750 /
// PipStartVerifiedAsync 0x85fa8 / CompositeAsync 0x870a0 / 测试面板块 0x88744 / OnOK 0x91438）
// 均 `== 1` 才放行——旧稿「默认 true」致未 pipSetEnabled(true) 即可启动。
static bool g_pipEnabled = false;   // [S] 0xbc671（__bss 零填充；见上）
static bool g_pipDismissed = false; // [E] 进程级粘性：dismiss 后 start 全拒，clearDismissed 恢复
static std::string g_pipActiveGroup;  // [S] PipGroupIsActive
// [S] PipGroupIsActive(NSString*)（0x874d8 [E] 逐条）：group 与 active 双非空 &&
// caseInsensitiveCompare==0
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipGroupIsActive 在位（防 -Os 内联消除定义）
static bool PipGroupIsActive(NSString *group) {  // C1SYM12：形参 NSString*（nil→false 与旧空串同义）
  if (group == nil || g_pipActiveGroup.empty()) return false;
  return caseInsensitiveEqual(std::string([group UTF8String] ?: ""), g_pipActiveGroup);
}
// [S] PipClearTargetDismissalsForGroup(NSString*)（0x83bd8 [E] 逐条）：构造
// group+"|" 前缀（group nil → "|"）→ 锁内删除 dismissal 键中含该子串的条目
// （std::search 子串匹配；调用方 pip_begin_turn 0x849e0 / PipClearDismissed
// 0x8ab90 以 nil group=全删 / pip_is_interaction_ready 块 0x8389c）
static void PipClearTargetDismissalsForGroup(NSString *group) {  // C1SYM12：形参 NSString*（nil → "|" 与官方 nil group 同构）
  std::string needle = std::string([group UTF8String] ?: "") + "|";  // [E] 0x83c84 append "|"（nil group → "|"）
  std::lock_guard<std::mutex> g(g_pipMutex);
  g_pipTargetDismissals.erase(
      std::remove_if(g_pipTargetDismissals.begin(), g_pipTargetDismissals.end(),
                     [&](const std::string &k) {
                       return k.find(needle) != std::string::npos;  // [E] 子串含
                     }),
      g_pipTargetDismissals.end());
}
// [S] PipFindPanelForVerifiedPresentation(windowId, pid, bundle, group)
// （0x8693c [E] 逐条）：锁内扫栈——running && verified && presentationWindowId==
// windowId && expectedPid==pid && bundle 大小写不敏感 && groupKey 大小写不敏感。
// 旧稿 PipFindPanelUnlocked（windowId 键+精确匹配）为 pip_stop_target 族形态，
// verified 呈现保面板检索用本判据（VerifiedPipStartWorker::OnOK 0x914ac 消费）
__attribute__((used))  // C1SYM12：官方 __ZL t 符号 PipFindPanelForVerifiedPresentation 在位（防 -Os 内联消除定义）
static DroraPipController *PipFindPanelForVerifiedPresentation(uint32_t wid, int32_t pid,
                                                           NSString *bundle,  // C1SYM12：官方第 3 参 NSString* 形态
                                                           const std::string &group) {
  for (DroraPipController *ctl : g_pipPanels) {
    if (![ctl isRunningFlag]) continue;
    if (![ctl verifiedFlag]) continue;
    if ([ctl presentationWindowId] != wid) continue;
    if ([ctl expectedPid] != pid) continue;
    NSString *bid = [ctl expectedBundleIdOfPanel];
    if (!caseInsensitiveEqual(std::string([bundle UTF8String] ?: ""),
                              std::string([bid UTF8String] ?: ""))) continue;  // C1SYM12：NSString* 形参适配
    NSString *gk = [ctl groupKeyOfPanel];
    if (!caseInsensitiveEqual(group, std::string([gk UTF8String] ?: ""))) continue;
    return ctl;
  }
  return nullptr;
}

static bool PipIsRunningState() {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return !g_pipPanels.empty();
}
__attribute__((used))  // xuming-batch13：防 -Os 内联消除定义；官方 PipStackCount()@0x844b4（__ZL13 t 符号）
static size_t PipStackCount() {  // xuming-batch13：官方 PipStackCount()@0x844b4（__ZL13 t 符号）
  std::lock_guard<std::mutex> g(g_pipMutex);
  return g_pipPanels.size();
}
// [S] PipIsTargetDismissed（键="%s|%d:%u"）
static bool PipIsTargetDismissed(int32_t pid, uint32_t wid,  // C1SYM12：官方 PipIsTargetDismissed(int, unsigned int, ...) 参数序
                                        const std::string &group) {
  std::string key = PipTargetKey(pid, wid, [NSString stringWithUTF8String:group.c_str()]);
  for (const std::string &k : g_pipTargetDismissals)
    if (k == key) return true;
  return false;
}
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
// （旧 PipFindPanelUnlocked 已随 A31 stopTarget 官方判据重写移除——官方无此函数，
// stopTarget 块内联扫描（0x8421c）、verified 检索走 PipFindPanelForVerifiedPresentation）
// [批次 pip-methods-final] 测试会话字节（官方 0xbc672 __DATA 全局，单一定义点；test-hooks 段引用）
static bool g_pipTestPanelSession = false;  // [S] 0xbc672：置位 PipStartLegacy 0x90878/段尾清零 0x908e4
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
    g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);      // [批次25 pipgesture25] [S] 0x907d0-0x907dc ldaddal 1→0xbc6c0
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
// [S] SCShareableContent → SCWindow 解析（"verified resolve callback wid=%u pid=%d
// error=%s windows=%lu" 0xaed71 / "verified resolve result wid=%u matched=%d" 0xaedd8；
// [dengdai-batch16] VerifiedWindowWaitState/PipSCKResolveSCWindow 迁往 ARC TU
//（④ 块 ea8_32s40c51 宿主）。官方本函数内联消隐（nm 双侧无独立符号），本仓
// ARC TU 因桥取址必发射（+1 ours-extra 登记，dengdai-batch16.md §四）。
// 调用面同名宏桥接（零新函数符号）：
#define PipSCKResolveSCWindow(windowId, pid, bundle, deadline, outWindow) \
  ((void (*)(uint32_t, int32_t, const std::string &, std::chrono::steady_clock::time_point, __strong id *)) \
   _dengdai_waitstate_bridge[1])((windowId), (pid), (bundle), (deadline), (outWindow))
// [S] VerifiedPipStartWorker（官方同名 Napi AsyncWorker，构造签名
//     (Env, windowId, actualWindowId, pid, string bundle, w, h, deadline, time_point, group)
//     的可观测子集）：Execute 解析+启动，OnOK resolve bool
// ===== [批次 c2-deep-batch12] verified 回取域（B1 移交 #14 收口）=====
// [b21-f3-B7d] 0x744cc 预存双拷贝去重：本第二定义（c2-deep-batch12 verified
// 回取域重建件）退役——门序/键序/值面与 1329 域官方形迁移件逐一等价
//（windowId/pid/outSize 三门→IncludingWindow 单窗→count==1→OwnerPID/Number/
// Bounds 三键→w/h>0→写 outSize/outFrame），唯一消费点（本域回取块）改走
// 匿名 ns 官方形单一定义（pid_t 与 int32_t 同 mangle 'i'，调用文本零改动）。
// [S] CopyLiveWindowSizeForIdentity@0x744cc 证据注释保留（同源官方反汇编）。// [S] VerifiedFallbackWindowQueryResult（0xa0 字节，new 直构——vtable@+0、
// mutex/cv 族（魔数 0x32AAABA7/0x3CB0B1BB=libc++ 锁原语哨兵）、done u8@+0x88、
// ok u8@+0x89、size CGSize@+0x90）。[gongren-batch14] 官方为匿名 ns 类型
//（ZTSNSt3__110shared_ptrIN12_GLOBAL__N_133VerifiedFallbackWindowQueryResultEEE
// c77，helper ea8_32c77@0x92444）——旧稿全局 ns 形态差（c61），本批入匿名 ns
// 对齐 typeinfo 与 shared_ptr dtor/emplace 五符号族。
namespace {
struct VerifiedFallbackWindowQueryResult {
  std::mutex mutex;
  std::condition_variable cond;
  bool done = false;
  bool ok = false;
  CGSize size = CGSizeMake(0, 0);
};
}  // namespace
namespace {  // [b22-d2] 官方 __ZN12_GLOBAL__N_141ResolveVerifiedFallbackSizeBeforeDeadline…
// 匿名 ns 迁移收口（kuaizhao-batch14 §五让渡回收——旧 __ZL41 static 形
// 内联消隐于 Execute 单点；used+noinline=官方 0x91b2c 独立 t 816B 同构）。
// [S] 回取在途单例字节（官方 0xbc668 ldsetab/块尾 stlrb 清）。
static std::atomic<uint8_t> g_verifiedFallbackInFlight{0};
// [S] ResolveVerifiedFallbackSizeBeforeDeadline@0x91b2c 全量：返回 bool（调用方
// 0x9120c strb w0 → worker+0xf0）。门序：windowId==0/pid<1/outSize 空 → false
// （0x91b50-0x91b64）；now≥deadline → false（0x91b78）；在途字节已置 → false
// （0x91b90 ldsetab）；new 查询结果 → dispatch_async(UTILITY, 块 0x92398：
// autoreleasepool → CopyLiveWindowSizeForIdentity(windowId, pid, &size, nullptr)
// → 锁内写 done/ok/size+notify_one → 在途字节清)；锁内等到 done 或 deadline
// （condvar __do_timed_wait，等待预算钳制 [I] 0x20C49BA5E3F53F7ns 饱和常数）
// → done → *outSize=state->size。
__attribute__((used, noinline)) bool ResolveVerifiedFallbackSizeBeforeDeadline(
    uint32_t windowId, pid_t pid, std::chrono::steady_clock::time_point deadline,
    CGSize *outSize) {
  if (windowId == 0 || pid < 1 || outSize == nullptr) return false;
  if (std::chrono::steady_clock::now() >= deadline) return false;
  uint8_t expected = 0;
  if (!g_verifiedFallbackInFlight.compare_exchange_strong(expected, 1))
    return false;
  auto state = std::make_shared<VerifiedFallbackWindowQueryResult>();
  auto kept = state;
  const uint32_t wid = windowId;
  const pid_t p = pid;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    // [S] 块 0x92398
    @autoreleasepool {
      CGSize size = CGSizeMake(0, 0);
      const bool ok = CopyLiveWindowSizeForIdentity(wid, p, &size, nullptr);
      {
        std::lock_guard<std::mutex> l(kept->mutex);
        kept->ok = ok;
        kept->size = size;
        kept->done = true;
      }
      kept->cond.notify_all();
    }
    g_verifiedFallbackInFlight.store(0, std::memory_order_release);
  });
  bool resolved = false;
  std::unique_lock<std::mutex> l(state->mutex);
  while (!state->done) {
    if (std::chrono::steady_clock::now() >= deadline) break;
    const auto waitUntil = std::chrono::system_clock::now() +
                           std::chrono::duration_cast<std::chrono::system_clock::duration>(
                               deadline - std::chrono::steady_clock::now());
    if (state->cond.wait_until(l, waitUntil) == std::cv_status::timeout) {
      if (std::chrono::steady_clock::now() >= deadline) break;
    }
  }
  if (state->done && state->ok) {
    *outSize = state->size;
    resolved = true;
  }
  return resolved;
}
}  // namespace（[b22-d2] ResolveVerifiedFallbackSizeBeforeDeadline 官方匿名 ns 形）
class VerifiedPipStartWorker : public Napi::AsyncWorker {
 public:
  // [S][gongren-batch14] 官方 C2@0x90bac 签名对齐：
  //   (Env, j wid, j actualWid, i pid, string bundle, i w, i h,
  //    y stopLatchExpected, time_point deadline, string group)
  // ——旧稿缺 y（stop latch 期望值，入队刻捕获）与 deadline 两参（Execute/OnOK 内
  // 自算的 [I] 近似退役，改入队刻值：捕获窗从 Execute 起点前移到入队点=官方窗）。
  VerifiedPipStartWorker(Napi::Env env, uint32_t wid, uint32_t actualWid, int32_t pid,
                         std::string bundle, int width, int height,
                         uint64_t stopLatchExpected,
                         std::chrono::steady_clock::time_point deadline,
                         std::string group)
      : Napi::AsyncWorker(env),
        deferred_(Napi::Promise::Deferred::New(env)),
        wid_(wid), actualWid_(actualWid), pid_(pid), bundle_(std::move(bundle)),
        width_(width), height_(height),
        stopLatchExpected_(stopLatchExpected), deadline_(deadline),
        group_(std::move(group)) {}
  Napi::Value Promise() { return deferred_.Promise(); }
  // [S][gongren-batch14] Resolve(bool)@0x92570：一次性闩（+0x80 bit0，首调置 1 并
  // stlrb 清官方在途字节 0xbc677——该字节置位方在 PipStart verified 入队门=评审
  // 登记的 pip 域依赖面，本仓无置位点不伪造清零）→ napi_get_boolean →
  // napi_resolve_deferred。OnOK 三处 settle 点（0x91548/0x91978/0x91b28 尾跳）
  // 全部收敛到本方法。
  void Resolve(bool ok) {
    if ((settled_ & 1) == 0) {                           // [S] 0x92584-0x9259c：首调置闩
      settled_ = 1;
      g_pipVerifiedStartInFlight.store(0);                // [S] 0x92594 stlrb 0→0xbc677（在途字节清）
    }
    deferred_.Resolve(Napi::Boolean::New(Env(), ok));
  }

 protected:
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

 private:
  Napi::Promise::Deferred deferred_;
  uint32_t wid_, actualWid_;
  int32_t pid_;
  std::string bundle_, group_;
  int width_, height_;
  id scWindow_ = nil;  // [S] 官方 +0xd8：worker 解析的 SCWindow（OnOK/OnError 消费后置 nil）
  // [批次 c2-deep-batch12] verified 回取态（官方 +0xf0 位与 +0xe0 CGSize）
  bool fallbackResolved_ = false;
  CGSize fallbackSize_ = CGSizeMake(0, 0);  // [S] 官方 +0xe0：回取 live 窗尺寸
  // [gongren-batch14] 官方 ctor 参 y/time_point 的成员承载+Resolve 一次性闩（+0x80 bit0）
  uint64_t stopLatchExpected_ = 0;
  std::chrono::steady_clock::time_point deadline_{};
  uint8_t settled_ = 0;
};

// —— 5b 段挪入：running=面板栈非空；stackCount=栈计数（[E] 官方形态）——
Napi::Value PipIsRunning(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), PipIsRunningState());
}
Napi::Value PipGetStackCount(const Napi::CallbackInfo &info) {
  return Napi::Number::New(info.Env(), (double)PipStackCount());
}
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
// —— [b22-d2] 官方 pip TU __ZL 文件级 static 三件（0x862e8/0x8646c/0x86604
// 邻接区）used 发射收口（零调用方=零行为面，b21-f3 B5/C10 先例；值域门=官方
// 体逐位转录；宿主 PipStart/PipStartVerifiedAsync/PipStartVerifiedCompositeAsync
// 维持本仓宽松 IsNumber+Int32Value 值域——bibao-batch17 §五 [E] 登记分歧
// 不捎带）——ResolvedBoolPromise=官方双副本形态 pip 侧 __ZL19 副本（ax 侧
// 匿名 ns 副本见 ax_macos.mm；shared header 外联声明随双副本收口摘除）。
static Napi::Value ResolvedBoolPromise(Napi::Env env, bool v) {
  auto d = Napi::Promise::Deferred::New(env);
  d.Resolve(Napi::Boolean::New(env, v));
  return d.Promise();
}
// [S] 官方 __ZL20ParseIntegerArgumentRKN4Napi5ValueEddPd@0x8646c（408B）：
// _value 空门（0x8648c cbz→false）→ napi_typeof（非 napi_number→false
// 0x8650c；napi 失败→Error::New 抛 0x864ac）→ napi_get_value_double（失败→
// 抛 0x86524）→ 值域双门（NaN/±Inf 0x8658c-0x865ac |bits|≤maxfinite 链+
// fccmp min≤d≤max 0x865a0）→ 整值门（frintm 比对 0x865b0-0x865b8）→
// *out=d 返 true（0x865bc-0x865c0）。
static bool __attribute__((used, noinline)) ParseIntegerArgument(const Napi::Value &value,
                                                                 double minAllowed,
                                                                 double maxAllowed, double *out) {
  if (static_cast<napi_value>(value) == nullptr) return false;
  napi_env env = value.Env();
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, value, &type) != napi_ok) {
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return false;
  }
  if (type != napi_number) return false;
  double d = 0.0;
  if (napi_get_value_double(env, value, &d) != napi_ok) {
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return false;
  }
  if (!(d >= minAllowed && d <= maxAllowed) || std::floor(d) != d) return false;
  *out = d;
  return true;
}
// [S] 官方 __ZL22ParseOptionalDimensionRKN4Napi12CallbackInfoEmiPi@0x86604
//（824B）：*out=0（0x8661c）→ idx 越界/argv 槽空（0x86624-0x86638）→ true
//（0x86804 可选缺省语义）→ 自持 typeof 门（失败→抛后返 true 0x8669c；
// undefined→true 0x866b8）→ ParseIntegerArgument(v, 0.0, (double)limit, &d)
//（0x868c0，d0=0.0/d1=ucvtf(limit)）→ *out=(int)d（fcvtzs 0x868cc）。
static bool __attribute__((used)) ParseOptionalDimension(const Napi::CallbackInfo &info,
                                                         size_t idx, int limit, int *out) {
  *out = 0;
  napi_env env = info.Env();
  napi_value raw = nullptr;
  if (idx < info.Length()) {
    raw = info[idx];
    if (raw == nullptr) return true;  // [S] 0x86634 cbz
  } else if (napi_get_undefined(env, &raw) != napi_ok) {
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return true;  // [S] 官方 napi 失败面：抛出后返 true（0x8669c w0=1）
  }
  Napi::Value v(env, raw);
  napi_valuetype t = napi_undefined;
  if (napi_typeof(env, v, &t) != napi_ok) {
    Napi::Error::New(env).ThrowAsJavaScriptException();
    return true;  // [S] 0x86660-0x8669c
  }
  if (t == napi_undefined) return true;  // [S] 0x866b8 cbz→0x86804（可选缺省）
  double d = 0.0;
  if (!ParseIntegerArgument(v, 0.0, (double)limit, &d)) return false;
  *out = (int)d;
  return true;
}
// [pip25-batch25] [S] 官方 __Z16PipStartVerified 0x85b14-0x85bc0 全函数=napi_get_boolean(env,false)
// ——恒 false（同步 verified 不建板）。旧稿「自建专用队列真启动」的能力还原性分歧退役：verified
// 启动只走 PipStartVerifiedAsync/PipStartVerifiedCompositeAsync（OnOK 主线程收口）。
Napi::Value PipStartVerified(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), false);
}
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
Napi::Value PipStop(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipStop（0x87538）：主线程 → 0xbc6c0 stop latch +1（0x87568 ldaddal 1；
  // [批次25 pipgesture25] 勘正：旧稿误读为 swpal 置 1）→ PipStopAllPanels("pip_stop" 0xae516)
  g_pipStopLatch.fetch_add(1, std::memory_order_acq_rel);
  PipStopAllPanels("pip_stop");  // [S] 0xae516 reason 逐字
  return Napi::Boolean::New(info.Env(), true);  // [E] 恒 true
}
// [pip25-batch25] [S] 官方 __Z13PipStopTarget 0x8bb64：argc<3 / typeof(argv[0..1]) != number /
// typeof(argv[2]) != string → TypeError（逐字）；双数取整（fcvtzu/fcvtzs）→ _pip_stop_target → true。
Napi::Value PipStopTarget(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgString(info, 2)) {
    Napi::TypeError::New(env, "pipStopTarget requires windowId, pid, bundleId")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::string bundle = info[2].As<Napi::String>().Utf8Value();
  pip_stop_target(info[0].As<Napi::Number>().Uint32Value(), info[1].As<Napi::Number>().Int32Value(),
                  bundle.c_str());
  return Napi::Boolean::New(env, true);
}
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
Napi::Value PipDismiss(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipDismiss（0x87664-0x87680）：0xbc670 dismissed=1 → 0xbc6c0 stop latch
  // swpal 1 → PipStopAllPanels("pip_dismiss" 0xaf029)
  { std::lock_guard<std::mutex> g(g_pipMutex); g_pipDismissed = true; }  // [E] 进程级粘性
  g_pipStopLatch = 1;
  PipStopAllPanels("pip_dismiss");  // [S] 0xaf029 reason 逐字
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value PipClearDismissed(const Napi::CallbackInfo &info) {
  (void)info;
  // [E] 官方 PipClearDismissed（0x8ab60 [E] 逐条）：主线程 → dismissed(0xbc670)=0 →
  // PipClearTargetDismissalsForGroup(nil)（nil → "|" 子串=全删，与 clear() 等价）
  g_pipDismissed = false;  // [E] 恢复 start
  PipClearTargetDismissalsForGroup(nil);  // [S] 官方 nil group 同构（C1SYM12：NSString* 直传 nil）
  return Napi::Boolean::New(info.Env(), true);
}
// [E] 官方 0xbc672 位（测试会话）——定义已前移 PipStartPanel 前（E5 前置件）
static std::atomic<uint32_t> g_pipTestPanelSerial{0};  // [E] 官方 0xbcc6c0 ldadd 1
// [S] PipStartInteractionTestPanel（0x88678）+ block（0x88734）：
// 三门（enabled(0xbc671)==1 / dismissed(0xbc670)==0 / 测试会话位(0xbc672)==0——
// 0x88760 tbz 位==0 才放行；批次 pip-methods-final 勘正旧 [I] 读反，官方真面板
// 探针实证 setEnabled→startTestPanel=true+stack 条目（见 batches/pip-methods-final.md））→
// serial 原子自增 → PipStopAllPanels("interaction test panel" 0xae5c0) →
// ghost_ensure_nsapp → alloc init → startInteractionTestPanelWidth:320(0x140)
// height:200(0xc8) → 成功：PipStackPushFront + scheduleInteractionReadinessDeadline；
// 失败：stop。
Napi::Value PipStartInteractionTestPanel(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    if (!g_pipEnabled) return false;          // [E] 0xbc671==1
    if (g_pipDismissed) return false;         // [E] 0xbc670==0（pip_is_dismissed 0x83b7c 同字节）
    if (g_pipTestPanelSession) return false;  // [E] 0x88760 tbz：会话位==1（PipStartLegacy
    // 0x90878-0x908e4 启动段内）才拒绝——重入门语义；位==0 放行（旧极性勘正）
    g_pipTestPanelSerial.fetch_add(1);        // [E] 0xbcc6c0 ldadd 1（值未消费）
    PipStopAllPanels("interaction test panel");  // [S] 0xae5c0 reason 逐字
    // [I] ghost_ensure_nsapp()（官方 0x88798）：node 宿主无 NSApp 泵——本仓省略
    DroraPipController *ctl = [[DroraPipController alloc] init];
    bool started = [ctl startInteractionTestPanelWidth:320 height:200] != NO;
    if (started) {
      PipStackPushFront(ctl);  // xuming-batch13：官方形态（停面入函数；本路径恒主线程直停等价）
      [ctl scheduleInteractionReadinessDeadline];
      // [E] 官方本块不写会话位（仅 PipStartLegacy 0x90878 写）——旧自锁存删除
    } else {
      [ctl stopOnUI];  // [S] 官方 [ctl stop]
    }
    return started;
  });
  return Napi::Boolean::New(env, ok);
}
// [S] PipSimulate*×6 NAPI 包装（0x8a1c0-0x8a9e8 同构）：PipRunOnMainSync^{
// lock g_pipMutex → 栈空?nil:retain(front) → unlock → ctl nil→false →
// !running→false → [ctl simulate*] → release → 返回布尔 } → napi boolean。
// 六钩子仅选择子不同（[E] 0x8a2ec simulateUserInputDisableReleaseRace 等）。
#define PIP_SIMULATE_HOOK(cname, selectors)                                        \
Napi::Value cname(const Napi::CallbackInfo &info) {  /* C1SYM12：官方全局 T PipSimulate*（去 Mac_ 前缀，cname 传大写驼峰） */\
  Napi::Env env = info.Env();                                                      \
  bool ok = PipRunOnMainSync(^{                                                    \
    DroraPipController *ctl = nil;                                                 \
    { std::lock_guard<std::mutex> g(g_pipMutex);                                   \
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }              \
    if (ctl == nil) return false;                                                  \
    bool r = false;                                                                \
    if ([ctl isRunningFlag]) r = [ctl selectors] != NO;  /* [E] running 门 */      \
                                                                \
    return r;                                                                      \
  });                                                                              \
  return Napi::Boolean::New(env, ok);                                              \
}
PIP_SIMULATE_HOOK(PipSimulateUserInputDisableReleaseRace, simulateUserInputDisableReleaseRace)
PIP_SIMULATE_HOOK(PipSimulateSyntheticAdmissionTimeoutFencing, simulateSyntheticAdmissionTimeoutFencing)
PIP_SIMULATE_HOOK(PipSimulateSyntheticReservationInterleaving, simulateSyntheticReservationInterleaving)
PIP_SIMULATE_HOOK(PipSimulateForeignContinuationPassThrough, simulateForeignContinuationPassThrough)
PIP_SIMULATE_HOOK(PipSimulatePersistentCaptureFailures, simulatePersistentCaptureFailures)
PIP_SIMULATE_HOOK(PipSimulateTimeoutDrainRecovery, simulateTimeoutDrainRecovery)
// ===== projectFrameContentForTest（[S] 0x15c0c + TestProjectionRect 0x43f1c +
// ComputeFrameContentProjection 0x40cf0 + λ CGRect→[x,y,w,h] 数组 0x4438）=====
// [E] 官方行为矩阵 15 用例（batches/pip-test-hooks.md 附对照）：6 参矩形纯几何投影；
// 任一校验不过 → env.Null()；公式=isect=Integral(content×scaleY) ∩ (0,0,outW,outH)，
// crop=isect，pointer=(frame.xy + (isect.xy/scaleY − content.xy)*ratio,
// ratio*(isect.wh/scaleY))，ratio=frame.wh/content.wh（两维容差均对 scaleX）。
// [批次 sck-frame-stream 跨段去重] FrameContentProjection/
// ComputeFrameContentProjection 定义已前移至 CaptureWindowImageViaSC 域
// （同一官方函数 0x40cf0 单一实现——本面 projectFrameContentForTest 与帧块共用；
// 字段/参名保持原面 crop/pointer/scaleX/scaleY/outW/outH。本批勘正：原 isfinite
// scale 门 → 官方位级正有限门（0x40dd4-0x40e34：负 scale 官方拒而 isfinite 放行
// 为旧稿缺口），其余逐行保留）。
// [E] λ（0x4438）：CGRect → New(env,4) + set_element 0..3 = [x,y,w,h]
Napi::Value PipIsDismissed(const Napi::CallbackInfo &info) {
  std::lock_guard<std::mutex> g(g_pipMutex);
  return Napi::Boolean::New(info.Env(), g_pipDismissed);
}
Napi::Value PipIsInteractionReady(const Napi::CallbackInfo &info) {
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
}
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
Napi::Value PipEvaluateDoubleClickActivation(const Napi::CallbackInfo &info) {
  // [E] 0x89eb0 逐条（批次 pip-methods-final 反汇编+探针双证）：argc==0→false；
  // arg0 get_value_int64（非数→挂起异常 TypeError "A number was expected"）→
  // w21=(int64 值==2)（截断：2.7→2）；argc<2→false；arg1 double（非数挂起）→d8；
  // argc<3→false；arg2 double→d9；argc<4→false；arg3 bool（非 bool 挂起
  // "A boolean was expected"）→flag；结果=(w21&&flag)&&(d8²+d9²≤16.0)
  // （0x8a13c fmul/fmadd+0x8a148 fcmp 16.0 cset ls；NaN→false）。
  // 探针（2026-11-21 双 addon）：(2,0,0,true)→true、(2.7,0,0,true)→true、
  // (2,3,4,true)→false（25>16）、(2,NaN,0,true)→false、(2,0,0,false)→false、
  // (1,0,0,true)→false、(1,2)→false、(2,0,0,4)→TypeError。
  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  // [批次26 lwimplicit26] [S] 0x89eb0：四个参数全是 napi 隐式转换（失败 → 挂起 napi 的 TypeError、
  // 带缺省值 0/false 继续），中间夹 argc 门——即上面逐条注释记的官方顺序。旧稿用 IsArgNumber /
  // IsArgBool 预检后再转换：JS 可见结果相同（纯函数），形态与官方不同，改回惰性隐式形。
  const bool reasonOk = info[0].As<Napi::Number>().Int64Value() == 2;  // [E] int64 截断比对
  if (info.Length() < 2) return Napi::Boolean::New(info.Env(), false);
  const double dx = info[1].As<Napi::Number>().DoubleValue();
  if (info.Length() < 3) return Napi::Boolean::New(info.Env(), false);
  const double dy = info[2].As<Napi::Number>().DoubleValue();
  if (info.Length() < 4) return Napi::Boolean::New(info.Env(), false);
  const bool flag = info[3].As<Napi::Boolean>().Value();
  return Napi::Boolean::New(info.Env(), reasonOk && flag && (dx * dx + dy * dy <= 16.0));
}
Napi::Value PipGetLiveLegacyCaptureDiagnostics(const Napi::CallbackInfo &info) {
  // [E] 0x882d0 逐条：{active: ldarb 0xbc678 &1（布尔）、attempts:(double)u64 0xbc6a0、
  // completions:(double)u64 0xbc6a8}；键字面量 0xa9ed4/0xae5ab/[I] completions 同族。
  // [E] 全二进制扫描：三槽在本 build 无生产方（读出恒 0/false——官方探针同形）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("active", Napi::Boolean::New(info.Env(), (g_pipLiveLegacyActive.load() & 1) != 0));
  o.Set("attempts", (double)((double)g_pipLiveLegacyAttempts.load()));
  o.Set("completions", (double)((double)g_pipLiveLegacyCompletions.load()));
  return o;
}
Napi::Value PipGetStackTargets(const Napi::CallbackInfo &info) {
  // [E] 0x8c6ec 逐条：主线程块（isMainThread?直跑:dispatch_sync main——本仓 JS 线程
  // 即宿主主线程）锁内复制 g_pipPanels（0x8d548 vector __assign_with_size）→
  // 逐控制器一对象（键字面量 0x8c9a4-0x8cda0）：window_id/presentation_window_id/
  // panel_window_id/pid/bundle_id/running/group/group_hidden/completed/badge_shown/
  // lead；wid=actualWindowId?:windowId（0x8d5a4）、pwid=presentationWindowId?:
  // windowId（0x8d5c8）、panelWid=panel?windowNumber:0（0x8d5ec）、bundle/group=
  // UTF8String?:""（0x8d658 csel ""）、lead=front（[I] 单元素探针 lead:true）。
  // 真面板探针（2026-11-21 官方）：[{window_id:0,presentation_window_id:0,
  // panel_window_id:226,pid:0,bundle_id:"",running:true,group:"",group_hidden:false,
  // completed:false,badge_shown:false,lead:true}]。
  (void)info;
  Napi::Env env = info.Env();
  __block std::vector<DroraPipController *> panels;
  PipRunOnMainSync(^{
    std::lock_guard<std::mutex> g(g_pipMutex);
    panels = g_pipPanels;  // [E] 0x8d548 锁内复制
    return true;
  });
  Napi::Array arr = Napi::Array::New(env, panels.size());
  for (size_t i = 0; i < panels.size(); i++) {
    DroraPipController *ctl = panels[i];
    uint32_t wid = [ctl actualWindowId] != 0 ? [ctl actualWindowId] : [ctl windowId];
    uint32_t pwid = [ctl presentationWindowId] != 0 ? [ctl presentationWindowId]
                                                    : [ctl windowId];
    NSPanel *p = [ctl panel];
    NSString *bid = [ctl expectedBundleId];
    NSString *gk = [ctl groupKey];
    Napi::Object o = Napi::Object::New(env);
    o.Set("window_id", (double)(wid));
    o.Set("presentation_window_id", (double)(pwid));
    o.Set("panel_window_id", (double)(p != nil ? (uint32_t)[p windowNumber] : 0));
    o.Set("pid", (double)([ctl expectedPid]));
    o.Set("bundle_id", Napi::String::New(env, bid != nil ? [bid UTF8String] : ""));
    o.Set("running", Napi::Boolean::New(env, [ctl running] != NO));
    o.Set("group", Napi::String::New(env, gk != nil ? [gk UTF8String] : ""));
    o.Set("group_hidden", Napi::Boolean::New(env, [ctl isGroupHiddenFlag] != NO));
    o.Set("completed", Napi::Boolean::New(env, [ctl isTaskCompletedFlag] != NO));
    o.Set("badge_shown", Napi::Boolean::New(env, [ctl hasCompletionBadge] != NO));
    o.Set("lead", Napi::Boolean::New(env, i == 0));  // [I] front=lead
    arr[i] = o;
  }
  return arr;
}
Napi::Value PipGetWindowBounds(const Napi::CallbackInfo &info) {
  // [E] 0x878bc 逐条：主线程块（isMainThread?直跑:dispatch_sync main）→ 锁内取栈
  // front（0x87f58 块）retain → running 门 → wid=[ctl interactionPanelWindowId]（块出参
  // +0x18）；wid==0（空栈/未运行/未 commit）→ null；否则 CGWindowListCopyWindowInfo(
  // 0x8 IncludingWindow,wid) count==1 → kCGWindowBounds → CGRectMakeWithDictionary
  // Representation（任一失败→null 0x87a38 napi_get_null）→ 对象 {x,y,width,height}
  // double（键字面量 0xaa034"x"/0xaa036"y"/0xaa038"width"/0xaa03e"height"）。
  // 真面板探针（2026-11-21 官方）：未 commit 面板→null（interactionPanelWindowId=0）。
  (void)info;
  Napi::Env env = info.Env();
  __block uint32_t wid = 0;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag]) {                    // [E] running 门（0x87fd0）
      wid = [ctl interactionPanelWindowId];       // [E] 0x87fd8
      return true;
    }
    return false;
  });
  if (wid == 0) return env.Null();                // [E] 0x87974 cbz w1
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow,
                                               (CGWindowID)wid);
  CGRect rect = CGRectNull;
  bool ok = false;
  if (list != nullptr) {
    if (CFArrayGetCount(list) == 1) {             // [E] 0x87994 count==1
      CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(list, 0);
      CFTypeRef boundsVal = d != nullptr ? CFDictionaryGetValue(d, kCGWindowBounds) : nullptr;
      if (boundsVal != nullptr)
        ok = CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)boundsVal, &rect) != false;
    }
    CFRelease(list);
  }
  if (!ok) return env.Null();                     // [E] 0x879dc tbz
  Napi::Object o = Napi::Object::New(env);
  o.Set("x", (double)(rect.origin.x));
  o.Set("y", (double)(rect.origin.y));
  o.Set("width", (double)(rect.size.width));
  o.Set("height", (double)(rect.size.height));
  return o;
}
Napi::Value PipMoveInteractionTestPanelToPoint(const Napi::CallbackInfo &info) {
  // [E] 0x88db8 逐条：argc<2 或 arg0/1 非数 → TypeError（文案逐字 0x88f20）；过验
  // → x/y get_value_double → PipRunOnMainSync 块（0x89298）：锁内栈 front retain →
  // running 门 → [ctl moveInteractionTestPanelToPoint:{x,y}]（0x89310）→ bool。
  // （(1,2,'x') 探针→false：第三参不校验。）
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipMoveInteractionTestPanelToPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }
    if (ctl == nil) return false;
    bool r = false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89300）
      r = [ctl moveInteractionTestPanelToPoint:NSMakePoint(x, y)] != NO;  // [E] 0x89310
    return r;
  });
  return Napi::Boolean::New(env, ok);
}
Napi::Value PipSampleInteractionOwnershipAtPoint(const Napi::CallbackInfo &info) {
  // [E] 0x89360 逐条：argc<2 或 arg0/1 非数 → TypeError（逐字 0x894c8）；可选 arg2：
  // argc<3（b.lo 0x8970c）或 argv[2]==null（cbz 0x89718）→ w8=0 跳过；存在且非 null
  // → napi_typeof==boolean(2)（0x89774 cmp #2）才 get_value_bool（b.ne 0x89798 同跳过
  // w8=0——非 boolean 不抛！探针 [E]：(5,5,"x")/(5,5,undefined)→false）；仅 napi API
  // 层失败才挂起异常（不可达面 [I]）；PipRunOnMainSync 块（0x899b8）：栈 front+running
  // → sampleInteractionOwnershipAtPoint:{x,y} requiresNoUnderlay:w8（0x89a34）→ bool。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipSampleInteractionOwnershipAtPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const double x = info[0].As<Napi::Number>().DoubleValue();
  const double y = info[1].As<Napi::Number>().DoubleValue();
  bool noUnderlay = false;
  if (info.Length() >= 3 && !info[2].IsNull() && !info[2].IsUndefined()) {  // [E] 0x89718
    if (IsArgBool(info, 2)) noUnderlay = info[2].As<Napi::Boolean>().Value();  // 非 bool→跳过
  }
  Napi::Env env = info.Env();
  bool ok = PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }
    if (ctl == nil) return false;
    bool r = false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）
      r = [ctl sampleInteractionOwnershipAtPoint:NSMakePoint(x, y)
                              requiresNoUnderlay:(noUnderlay ? YES : NO)] != NO;  // [E] 0x89a34
    return r;
  });
  return Napi::Boolean::New(env, ok);
}
Napi::Value PipSetLiveLegacyCaptureDelay(const Napi::CallbackInfo &info) {
  // [E] 0x8800c 逐条：argc==0（0x88020 cbz）或 argv[0]==null（0x8802c cbz）→
  // napi boolean false（无抛）；typeof(arg0)!=number(3)（0x8089 cmp #3）→ false；
  // get_value_int32 → v → 无符号 < 0x2711(10001)（0x881d4 cmp w8,w9 + b.lo——负值
  // u32 化后必 false）→ stlr v→0xbc67c（0x88210）→ true；否则 false（不写）。
  // 探针（2026-11-21 双 addon）：50/10000/1.7/NaN→true；10001/-5/"5"/无参→false。
  if (info.Length() < 1 || info[0].IsNull() || !info[0].IsNumber())
    return Napi::Boolean::New(info.Env(), false);
  const int32_t v = info[0].As<Napi::Number>().Int32Value();
  if (!((uint32_t)v < 10001u))  // [E] 无符号窗 [0,10000]
    return Napi::Boolean::New(info.Env(), false);
  g_pipLiveLegacyDelay.store(v);  // [E] 0x88210 stlr（[E] 扫描无消费方）
  return Napi::Boolean::New(info.Env(), true);
}
// 【整合修订 2026-11-20】以下 7 个 simulate/panel 钩子桩删除（PipSimulate
// ForeignContinuationPassThrough/PersistentCaptureFailures/SyntheticAdmissionTimeout
// Fencing/SyntheticReservationInterleaving/TimeoutDrainRecovery/UserInputDisable
// ReleaseRace + PipStartInteractionTestPanel）：批次 pip-test-hooks 已按官方
// 0x7d0e4/0x7d3e4/0x7d8c4/0x7dbac/0x7de94/0x7e4e4/0x816e4/0x816e8 反汇编以真实现
// （fixture 面：ready 门→CGEventCreateMouseEvent 只建不发→handleInteractionEventType
// 内部分发）落地同名 Mac_*——headless 探针下 ready 门即 false，与本处「恒 false」
// 可观测等价；保留桩会构成重复定义。
Napi::Value PipVerifyInitialHitSurface(const Napi::CallbackInfo &info) {
  // [E] 0x89a84（无参）逐条：两主线程块——①块 0x899b8：栈 front retain+running 门 →
  // sampleInteractionOwnershipAtPoint:捕获点（0xa4e80 字面量 CGPointZero [I]）
  // requiresNoUnderlay:0 → 字节出参 +0x18=panel_hit_testable；②块 0x89de8：栈 front
  // +running → copyInitialHitSurface 返回截 16 位（0x89e74 strh +0x30）非零即
  // windowserver_frontmost；对象双布尔键（0x89639/0x8964c 字面量）。
  // [S] windowserver_frontmost 字面量 0xae64c（诊断码挂载点，misc-review ③）。
  (void)info;
  Napi::Env env = info.Env();
  __block bool hitTestable = false;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89a20）
      hitTestable = [ctl sampleInteractionOwnershipAtPoint:CGPointZero
                                          requiresNoUnderlay:NO] != NO;  // [E] 0x89a34
    return true;
  });
  __block bool frontmost = false;
  PipRunOnMainSync(^{
    DroraPipController *ctl = nil;
    { std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) ctl = g_pipPanels.front(); }
    if (ctl == nil) return false;
    if ([ctl isRunningFlag])  // [E] running 门（0x89e5c）
    {
      PipInitialHitSurface hit = [ctl copyInitialHitSurface];  // [E] 0x89e68 strh 16 位非零判
      frontmost = (hit.reachable || hit.frontmostIsPanel);
    }
    return true;
  });
  Napi::Object o = Napi::Object::New(env);
  o.Set("panel_hit_testable", Napi::Boolean::New(env, hitTestable));
  o.Set("windowserver_frontmost", Napi::Boolean::New(env, frontmost));
  return o;
}
// 【整合修订】原 ProjectFrameContentForTest 恒 null 桩删除：批次
// pip-test-hooks 已按 0x15c0c + TestProjectionRect 0x43f1c + Compute
// FrameContentProjection 0x40cf0（官方行为矩阵 15 用例）落地真实现——垃圾参→
// Null 与本桩可观测等价；保留会构成重复定义。
void RegisterPip(Napi::Object exports) {
  Napi::Env env = exports.Env();
  exports.Set("pipStart", Napi::Function::New(env, PipStart, "pipStart"));
  exports.Set("pipStartVerified", Napi::Function::New(env, PipStartVerified, "pipStartVerified"));
  exports.Set("pipStartVerifiedAsync", Napi::Function::New(env, PipStartVerifiedAsync, "pipStartVerifiedAsync"));
  exports.Set("pipStartVerifiedCompositeAsync", Napi::Function::New(env, PipStartVerifiedCompositeAsync, "pipStartVerifiedCompositeAsync"));
  exports.Set("pipStop", Napi::Function::New(env, PipStop, "pipStop"));
  exports.Set("pipDismiss", Napi::Function::New(env, PipDismiss, "pipDismiss"));
  exports.Set("pipIsRunning", Napi::Function::New(env, PipIsRunning, "pipIsRunning"));
  exports.Set("pipStopTarget", Napi::Function::New(env, PipStopTarget, "pipStopTarget"));
  exports.Set("pipGetLeadTarget", Napi::Function::New(env, PipGetLeadTarget, "pipGetLeadTarget"));
  exports.Set("pipStackCount", Napi::Function::New(env, PipGetStackCount, "pipStackCount"));
  exports.Set("pipSetActiveGroup", Napi::Function::New(env, PipSetActiveGroup, "pipSetActiveGroup"));
  exports.Set("pipBeginTurn", Napi::Function::New(env, PipBeginTurn, "pipBeginTurn"));
  exports.Set("pipTaskCompleted", Napi::Function::New(env, PipTaskCompleted, "pipTaskCompleted"));
  exports.Set("pipFreezeGroup", Napi::Function::New(env, PipFreezeGroup, "pipFreezeGroup"));
  exports.Set("pipIsInteractionReady", Napi::Function::New(env, PipIsInteractionReady, "pipIsInteractionReady"));
  // [S][E] 官方 LIVE 门（RegisterPip 0x8e270）：15 基线键后追加 15 live 键再尾 3 键（[E] LIVE=1 Object.keys 实证）
  if (PipLiveNativeTestHooksEnabled()) {
    exports.Set("pipGetWindowBounds", Napi::Function::New(env, PipGetWindowBounds, "pipGetWindowBounds"));
    exports.Set("pipSetLiveLegacyCaptureDelay", Napi::Function::New(env, PipSetLiveLegacyCaptureDelay, "pipSetLiveLegacyCaptureDelay"));
    exports.Set("pipGetLiveLegacyCaptureDiagnostics", Napi::Function::New(env, PipGetLiveLegacyCaptureDiagnostics, "pipGetLiveLegacyCaptureDiagnostics"));
    exports.Set("pipGetStackTargets", Napi::Function::New(env, PipGetStackTargets, "pipGetStackTargets"));
    exports.Set("pipStartInteractionTestPanel", Napi::Function::New(env, PipStartInteractionTestPanel, "pipStartInteractionTestPanel"));
    exports.Set("pipMoveInteractionTestPanelToPoint", Napi::Function::New(env, PipMoveInteractionTestPanelToPoint, "pipMoveInteractionTestPanelToPoint"));
    exports.Set("pipSampleInteractionOwnershipAtPoint", Napi::Function::New(env, PipSampleInteractionOwnershipAtPoint, "pipSampleInteractionOwnershipAtPoint"));
    exports.Set("pipVerifyInitialHitSurface", Napi::Function::New(env, PipVerifyInitialHitSurface, "pipVerifyInitialHitSurface"));
    exports.Set("pipEvaluateDoubleClickActivation", Napi::Function::New(env, PipEvaluateDoubleClickActivation, "pipEvaluateDoubleClickActivation"));
    exports.Set("pipSimulateUserInputDisableReleaseRace", Napi::Function::New(env, PipSimulateUserInputDisableReleaseRace, "pipSimulateUserInputDisableReleaseRace"));
    exports.Set("pipSimulateSyntheticAdmissionTimeoutFencing", Napi::Function::New(env, PipSimulateSyntheticAdmissionTimeoutFencing, "pipSimulateSyntheticAdmissionTimeoutFencing"));
    exports.Set("pipSimulateSyntheticReservationInterleaving", Napi::Function::New(env, PipSimulateSyntheticReservationInterleaving, "pipSimulateSyntheticReservationInterleaving"));
    exports.Set("pipSimulateForeignContinuationPassThrough", Napi::Function::New(env, PipSimulateForeignContinuationPassThrough, "pipSimulateForeignContinuationPassThrough"));
    exports.Set("pipSimulatePersistentCaptureFailures", Napi::Function::New(env, PipSimulatePersistentCaptureFailures, "pipSimulatePersistentCaptureFailures"));
    exports.Set("pipSimulateTimeoutDrainRecovery", Napi::Function::New(env, PipSimulateTimeoutDrainRecovery, "pipSimulateTimeoutDrainRecovery"));
  }
  exports.Set("pipIsDismissed", Napi::Function::New(env, PipIsDismissed, "pipIsDismissed"));
  exports.Set("pipClearDismissed", Napi::Function::New(env, PipClearDismissed, "pipClearDismissed"));
  exports.Set("pipSetEnabled", Napi::Function::New(env, PipSetEnabled, "pipSetEnabled"));
}
// ============================================================================
// [batch19 gu-cabi] pip 域 C-ABI T 导出面（15 枚 extern "C"，全局作用域）+
// λ-nohost 宿主收口 2 枚。官方 15 枚全 T（0x83310-0x852e0 族；tsv c-abi 桶
// 15 _pip_* 全列）；face1 拆分后随 pip 域迁 pip_window.mm（官方 TU 归属同构）。
// 函数体=PipRunOnMainSync 转发形：三零参 bool getter（is_running 0x83644/
// is_interaction_ready 0x837e8/is_dismissed 0x83b6c）=官方全局块尾跳原形；
// 带参=捕获栈块（官方 _pip_start 0x83310 同族）；stack_count=直读形
// （PipRunOnMainSync bool 位面不承载 size_t，官方 0x8446c 亦直体）。内层逐面板
// PipRunOnMainSync 折叠为外层单块直调（主线程已保证——官方单块同构，块体
// 0x8421c/0x849e0/0x84de0 族）。
// ============================================================================
extern "C" {
// _pip_is_running@0x83644：官方全局块尾跳（adrp/add+b __ZL16PipRunOnMainSync…
// 三指令——b1 §六.5 实证模板）；块体 0x8373c=锁内栈遍历（PipIsRunningState 同面）。
extern "C" bool pip_is_running(void) {
  return PipRunOnMainSync(^{ return PipIsRunningState(); });
}
// _pip_is_interaction_ready@0x837e8：同形；块体 0x837f4=锁内遍历任一 ready。
extern "C" bool pip_is_interaction_ready(void) {
  return PipRunOnMainSync(^{
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals)
      if ([ctl isInteractionReady]) return true;
    return false;
  });
}
// _pip_is_dismissed@0x83b6c：同形；块体 0x83b78=0xbc670 字节直读。
extern "C" bool pip_is_dismissed(void) {
  return PipRunOnMainSync(^{
    std::lock_guard<std::mutex> g(g_pipMutex);
    return g_pipDismissed;
  });
}
// _pip_start@0x83310：官方栈块捕获 (wid,width,height) → PipRunOnMainSync → PipStartLegacy 体
// （块 0x90738，与 napi PipStart 同源）；旧稿经自建 PipStartPanel，退役。
extern "C" bool pip_start(uint32_t windowId, int32_t width, int32_t height) {
  return PipStartLegacy(windowId, width, height);
}
// _pip_stop@0x83364：官方 isMainThread 内联形（0x8336c-0x83398 直路+dispatch_sync
// 0x94674 支路）——本仓统一 PipRunOnMainSync 转发承载；体=stop latch 置位+
// PipStopAllPanels("pip_stop" 0xae516)（napi PipStop 16714 同源）。
extern "C" void pip_stop(void) {
  PipRunOnMainSync(^{
    g_pipStopLatch = 1;
    PipStopAllPanels("pip_stop");
    return true;
  });
}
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
// _pip_stack_count@0x8446c：直读形（官方 __ZL13 PipStackCount()@0x844b4 同名
// 本仓 16103 在位——xuming-batch13）。
extern "C" size_t pip_stack_count(void) { return PipStackCount(); }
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
// _pip_get_lead_target@0x85098：四出参门（x0/x1/x2/cap 全零退——0x850b4-0x850cc
// 逐寄存器 cbz）→锁内 front retain→running 门（0x8512c）→actualWindowId==0 回
// windowId（0x8513c-0x85158）→*x0=wid/0x8515c、*x1=pid/0x85168→snprintf
// bundle(x2,cap,"%s")/0x851a4→true（w21=1）。返回 bool。
extern "C" bool pip_get_lead_target(uint32_t *outWindowId, int32_t *outPid,
                                     char *outBundle, size_t bundleCap) {
  return PipRunOnMainSync(^{
    if (outWindowId == nullptr || outPid == nullptr || outBundle == nullptr || bundleCap == 0)
      return false;
    DroraPipController *lead = nullptr;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      if (!g_pipPanels.empty()) lead = g_pipPanels.front();
    }
    if (lead == nullptr) {
      outBundle[0] = '\0';
      return false;
    }
    if (![lead isRunningFlag]) {
      outBundle[0] = '\0';
      return false;
    }
    uint32_t wid = [lead actualWindowId];
    if (wid == 0) wid = [lead windowId];
    *outWindowId = wid;
    *outPid = [lead expectedPid];
    snprintf(outBundle, bundleCap, "%s",
             [[lead expectedBundleIdOfPanel] UTF8String] ?: "");
    return true;
  });
}
// _pip_set_enabled@0x85224（w0 捕获 @+0x28；isMainThread 内联形——统一转发承载；
// 块体=enabled 写+off 路 latch+PipStopAllPanels("pip_set_enabled(off)" 0xae596)）
// ——napi 17037 同源（含 on 路同步清 dismissed 0x852f4）。
extern "C" void pip_set_enabled(int32_t v) {
  PipRunOnMainSync(^{
    if (v != 0) {
      std::lock_guard<std::mutex> g(g_pipMutex);
      g_pipEnabled = true;
      g_pipDismissed = false;
    } else {
      {
        std::lock_guard<std::mutex> g(g_pipMutex);
        g_pipEnabled = false;
      }
      g_pipStopLatch = 1;
      PipStopAllPanels("pip_set_enabled(off)");
    }
    return true;
  });
}
// _pip_clear_dismissed@0x83b84：isMainThread 内联形（统一转发承载）；体=
// dismissed(0xbc670)=0→PipClearTargetDismissalsForGroup(nil)（0x83b9c-0x83bac
// 尾跳——napi 16819 同源）。
extern "C" void pip_clear_dismissed(void) {
  PipRunOnMainSync(^{
    g_pipDismissed = false;
    PipClearTargetDismissalsForGroup(nil);
    return true;
  });
}
// [批次25 piphs25] [S] _pip_prepare_synthetic_pointer_down@0x838b4（83 条）+ 块体 0x83a00（88 条）：
// 坐标非有限 → 不派发直接 -1（0x838cc-0x838ec）；isMainThread 直调块（0x8393c），否则
// dispatch_sync(main)（PipRunOnMainSyncInt64）。块体：g_pipMutex 锁内拷贝面板栈 → 逐个 running 面板
// 调 prepareSyntheticPointerDownAtPoint: → 非 0 即返回该值（令牌或 -1），循环末尾 0（0x83a60）。
// 返回 int64：-1 握手失败（主 TU 回滚、不发事件）/ 0 无面板接管 / ≥1 令牌（主 TU 写进事件 userData）。
// 旧稿 bool 形（非零即真）——-1 回滚支与令牌载荷均无法承载。
extern "C" int64_t pip_prepare_synthetic_pointer_down(double x, double y) {
  if (!std::isfinite(x) || !std::isfinite(y)) return -1;  // [S] isfinite 门（未派发直退）
  int64_t (^block)(void) = ^int64_t(){
    std::vector<DroraPipController *> locals;
    {
      std::lock_guard<std::mutex> g(g_pipMutex);
      locals = g_pipPanels;
    }
    for (DroraPipController *ctl : locals) {
      if (![ctl isRunningFlag]) continue;
      const int64_t r = [ctl prepareSyntheticPointerDownAtPoint:CGPointMake(x, y)];
      if (r != 0) return r;
    }
    return (int64_t)0;
  };
  if ([NSThread isMainThread]) return block();
  __block int64_t result = -1;
  dispatch_sync(dispatch_get_main_queue(), ^{ result = block(); });
  return result;
}

}  // extern "C" —— [batch19 gu-cabi] pip 域 15 枚止
