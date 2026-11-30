#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""B2 残留移交域补丁（批次 11，2026-11-21）。

收口批次 10 各域专员移交登记的散项，对象：官方 3.19.1 ax_native.node
（/Applications/ZCode.app/.../ax_native.node，1,088,928B，与 3.18.2 符号/strings
零差分）反汇编取证（/tmp/batch10-a3/disasm/official-full.txt + otool/dyld_info
复核）。详见 batches/b2-residual-batch11.md。

  B01 完成徽章视图全量复刻（0x72a48 initWithFrame + 0x7306c drawRect）：
      completion-badge-scale（0.35s transform 0.55→identity easeOut）+
      completion-badge-fade（0.2s opacity @0→@1）双动画；官方 intobj 表第二对
      @0/@1（0xb6308/0xb6320）按官方 24B 字段布局手工补发射（官方多 TU 两次
      发射 vs 本仓单 TU clang 按值去重）——intobj 节区级 96B=96B。
  B02 startInteractionTestPanelWidth:height: 尾段 NSImage/lockFocus 绘制路径
      （0x817cc-0x818bc；A3 移交登记"startLegacy 路径"系函数归属勘正——
      0x817dc-0x818a8 落在 startInteractionTestPanelWidth:height:，非 legacy）。
  B03 pasteboardBeginProvidedPaste 重构（0x23060-0x4f9f4）：合法格式集
      text/html/md（md→net.daringfireball.markdown，批次 10 探针未测 md 系盲区，
      旧实现误拒 unsupported_format——真行为缺失）；dataUsingEncoding:UTF8 一次
      性编码入 NSMutableDictionary、types=[dict allKeys]、注册表先登记后写、
      setDataProvider:/writeObjects: 双失败位→RestorePasteboardItems+注销。

用法：
  python3 batches/b2-residual-batch11.py <生成器路径>        # 应用
  python3 batches/b2-residual-batch11.py <生成器路径> --check # 只检锚（不写）
锚未命中/不唯一打印锚名并退出 2；已应用（锚缺失+新标记在位）退出 3。
"""
import sys

# ---------------------------------------------------------------------------
# B01：完成徽章视图（含 intobj 手工补发射）
# ---------------------------------------------------------------------------

BADGE_OLD = r'''// [S] ZcPipCompletionBadgeView：initWithFrame:/drawRect:/hitTest:。pipTaskCompleted 后显示的
// 完成徽章（✓ 绿 / ✗ 橙），不吃事件。
@interface DroraPipCompletionBadgeView : NSView
@property (nonatomic, assign) BOOL success;
@end
@implementation DroraPipCompletionBadgeView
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
'''

BADGE_NEW = r'''// ===== [批次 b2-residual-batch11] =====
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
    [fade setFromValue:(id)&kPipBadgeFadeIntFrom];  // [S] intobj @0（0xb6308）
    [fade setToValue:(id)&kPipBadgeFadeIntTo];      // [S] intobj @1（0xb6320）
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
    [mark release];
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
'''

# ---------------------------------------------------------------------------
# B02：startInteractionTestPanel NSImage/lockFocus 官方绘制路径
# ---------------------------------------------------------------------------

ITP_HELPER_OLD = r'''// [I] 本仓面板构造=buildPanelOnUI:height:（等价骨架）；presentFrame:(CGImageRef)
// 子集（官方 presentFrame:(id) 直塞 NSImage setImage:）→ 以同色 CGImage 重建
// 传递；acceptingFrames ivar 无 → 跳过。
static CGImageRef PipSolidColorTestImage(int w, int h) {
  // 自建纯色测试图（非屏幕截取——安全铁律）；色值=官方 [S] 0.08/0.12/0.18/0.92
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  if (cs == nullptr) return nullptr;
  CGContextRef ctx = CGBitmapContextCreate(nullptr, (size_t)w, (size_t)h, 8, 0, cs,
                                           kCGImageAlphaPremultipliedLast);
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) return nullptr;
  CGContextSetRGBFillColor(ctx, 0.08, 0.12, 0.18, 0.92);  // [S] 官方四 double 位型
  CGContextFillRect(ctx, CGRectMake(0, 0, w, h));
  CGImageRef img = CGBitmapContextCreateImage(ctx);
  CGContextRelease(ctx);
  return img;
}
'''

ITP_HELPER_NEW = r'''// [I] 本仓面板构造=buildPanelOnUI:height:（等价骨架）；presentFrame:(CGImageRef)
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
static CGImageRef PipRasterizeTestImage(NSImage *img, int w, int h) {
  // NSImage→CGImage 光栅（presentFrame:(CGImageRef) 承载桥；calibrated 填充的
  // 色彩转换在光栅时完成）。纯离屏位图——无屏幕副作用（安全铁律）。
  if (img == nil || w <= 0 || h <= 0) return nullptr;
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  if (cs == nullptr) return nullptr;
  CGContextRef ctx = CGBitmapContextCreate(nullptr, (size_t)w, (size_t)h, 8, 0, cs,
                                           kCGImageAlphaPremultipliedLast);
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) return nullptr;
  NSGraphicsContext *ns = [NSGraphicsContext graphicsContextWithCGContext:ctx flipped:NO];
  if (ns != nil) {
    [NSGraphicsContext saveGraphicsState];
    [NSGraphicsContext setCurrentContext:ns];
    [img drawInRect:NSMakeRect(0, 0, w, h)
            fromRect:NSZeroRect operation:NSCompositingOperationCopy fraction:1.0];
    [NSGraphicsContext restoreGraphicsState];
  }
  CGImageRef cg = CGBitmapContextCreateImage(ctx);
  CGContextRelease(ctx);
  return cg;
}
'''

ITP_CALL_OLD = r'''  CGImageRef img = PipSolidColorTestImage(_width, _height);
  if (img != nullptr) {
    [self presentFrame:img];  // presentFrame 内 CGImageRelease（本仓签名持有语义）
  } else {
    PipLog("PiP interaction test panel image unavailable");  // [I]
  }
'''

ITP_CALL_NEW = r'''  NSImage *testImage = [[NSImage alloc]
      initWithSize:NSMakeSize((double)[self width], (double)[self height])];  // [S] 0x817fc
  [testImage lockFocus];  // [S] 0x81804
  [[NSColor colorWithCalibratedRed:0.08 green:0.12 blue:0.18 alpha:0.92]
      setFill];  // [S] 0x81860/0x81870（四 double 位型逐位）
  NSRectFill(NSMakeRect(0, 0, (double)[self width], (double)[self height]));  // [S] 0x818a0
  [testImage unlockFocus];  // [S] 0x818a8
  CGImageRef img = PipRasterizeTestImage(testImage, [self width], [self height]);
  [testImage release];
  if (img != nullptr) {
    [self presentFrame:img];  // [S] 0x818b4（presentFrame 内 CGImageRelease）
  } else {
    PipLog("PiP interaction test panel image unavailable");  // [I]
  }
'''

# ---------------------------------------------------------------------------
# B03：pasteboardBeginProvidedPaste 官方字典路径重构
# ---------------------------------------------------------------------------

PB_SESSION_OLD = r'''struct ProvidedPasteSession {
  NSString *text = nil;              // 懒提供载荷；html 模式 string 类型亦回原文 [E]（不剥离）
  NSArray<NSString *> *types = nil;  // [E] text→[String]；html→[String,HTML]（item.types 转储顺序）
  NSArray<NSDictionary<NSString *, NSData *> *> *savedItems = nil;  // begin 前剪贴板物化快照
  DroraCuaPasteDataProvider *provider = nil;
  NSInteger changeCountBaseline = 0;             // 写入后 changeCount（超时分支对照 [I]）
  std::chrono::steady_clock::time_point beginAt{};
  std::atomic<uint32_t> readsTotal{0};           // provideDataForType 累计计数
  uint32_t readsBeforeDispatch = 0;              // markDispatched 时刻 readsTotal 快照 [E]
  std::atomic<bool> dispatched{false};
  std::atomic<bool> awaitedOnce{false};          // 已成功等待过的会话再 await → changed [E]
  ~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）：注册表/会话持有 +1（CFRetain）
    if (text) CFRelease((CFTypeRef)text);
    if (types) CFRelease((CFTypeRef)types);
    if (savedItems) CFRelease((CFTypeRef)savedItems);
    if (provider) CFRelease((CFTypeRef)provider);
  }
};'''

PB_SESSION_NEW = r'''struct ProvidedPasteSession {
  // [S] 官方会话布局（批次11 B2 定谳 0x232e8-0x23304）：+0x0=type→NSData 字典
  // （storeStrong——begin 期 dataUsingEncoding:NSUTF8 一次性编码入库）、+0x8=
  // types=[dict allKeys]（供 setDataProvider:forTypes: 0x4f950）。text 原串
  // 不再单独保存（供数=按请求类型查字典，String/HTML/md 三键同值=UTF8 原文，
  // 与旧按次重编码逐字节等价）。
  NSDictionary<NSString *, NSData *> *dataMap = nil;
  NSArray<NSString *> *types = nil;  // [E] text→[String]；html→[String,HTML]（allKeys 序与 item.types 转储同序）
  NSArray<NSDictionary<NSString *, NSData *> *> *savedItems = nil;  // begin 前剪贴板物化快照
  DroraCuaPasteDataProvider *provider = nil;
  NSInteger changeCountBaseline = 0;             // 写入后 changeCount（超时分支对照 [I]）
  std::chrono::steady_clock::time_point beginAt{};
  std::atomic<uint32_t> readsTotal{0};           // provideDataForType 累计计数
  uint32_t readsBeforeDispatch = 0;              // markDispatched 时刻 readsTotal 快照 [E]
  std::atomic<bool> dispatched{false};
  std::atomic<bool> awaitedOnce{false};          // 已成功等待过的会话再 await → changed [E]
  ~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）：注册表/会话持有 +1（CFRetain）
    if (dataMap) CFRelease((CFTypeRef)dataMap);
    if (types) CFRelease((CFTypeRef)types);
    if (savedItems) CFRelease((CFTypeRef)savedItems);
    if (provider) CFRelease((CFTypeRef)provider);
  }
};'''

PB_SERVE_OLD = r'''NSData *ProvidedPasteServeData(uint64_t token, NSString *type) {
  // 主线程回调（剪贴板服务拉取懒数据）：计读并按请求类型回原文。
  // [E] html 模式 string 类型实测回原文（"<b>bold</b> &amp; plain" 原样返回）；
  // [I] markdown UTI 分支同原文（官方字符串 net.daringfireball.markdown 在列，但
  // item.types 转储从未出现该类型——按防御分支处理）。
  (void)type;
  auto s = LookupProvidedPaste(token);
  if (s == nullptr) return nil;
  s->readsTotal.fetch_add(1, std::memory_order_relaxed);
  return [s->text dataUsingEncoding:NSUTF8StringEncoding];
}'''

PB_SERVE_NEW = r'''NSData *ProvidedPasteServeData(uint64_t token, NSString *type) {
  // 主线程回调（剪贴板服务拉取懒数据）：计读并按请求类型查 begin 期字典
  // （[S] 官方 provideDataForType → 会话 +0x0 字典查找；入库数据=dataUsingEncoding:
  // NSUTF8StringEncoding 0x231e8 一次性编码，String/HTML/md 三键同值=原文 UTF8
  // 字节——[E] html 模式 string 类型回原文实测由该结构天然承载）。
  auto s = LookupProvidedPaste(token);
  if (s == nullptr) return nil;
  s->readsTotal.fetch_add(1, std::memory_order_relaxed);
  return s->dataMap[type];
}'''

PB_BEGIN_OLD = r'''  const std::string text = info[0].As<Napi::String>().Utf8Value();
  const std::string fmt = info[1].As<Napi::String>().Utf8Value();
  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", env.Null());
  o.Set("token", Napi::Number::New(env, 0));
  NSArray<NSString *> *types = nil;
  if (fmt == "text") {
    types = @[NSPasteboardTypeString];  // [E] 官方 item.types 转储=[utf8-plain-text] 单类型
  } else if (fmt == "html") {
    // [E] 官方 item.types 转储顺序=[utf8-plain-text, public.html]
    types = @[NSPasteboardTypeString, NSPasteboardTypeHTML];
  } else {
    // [S] unsupported_format；[E] "markdown"/"xxx" 同形态；失败不触碰剪贴板
    // （begin(xxx) 后旧懒项仍在，pbpaste 仍会向原 provider 拉数据）
    o.Set("error", Napi::String::New(env, "unsupported_format"));
    return o;
  }
  auto session = std::make_shared<ProvidedPasteSession>();
  session->beginAt = std::chrono::steady_clock::now();
  const uint64_t token = ++g_pasteToken;
  bool written = false;
  RunOnMainThreadSync([&] {
    NSPasteboard *pb = [NSPasteboard generalPasteboard];
    // [E] finish 恢复原内容：先物化保存现 items（[S] savedItems 形状
    // NSArray<NSDictionary<NSString*,NSData*>*>——RestorePasteboardItems 签名）
    NSMutableArray<NSDictionary<NSString *, NSData *> *> *saved = [NSMutableArray array];
    for (NSPasteboardItem *it in pb.pasteboardItems) {
      NSMutableDictionary<NSString *, NSData *> *d = [NSMutableDictionary dictionary];
      for (NSString *t in it.types) {
        NSData *x = [it dataForType:(NSPasteboardType)t];
        if (x != nil) d[t] = x;
      }
      [saved addObject:d];
    }
    session->savedItems = saved;
    CFRetain((CFTypeRef)saved);
    session->types = types;
    CFRetain((CFTypeRef)types);
    // [S] objc_msgSend 选择器：setDataProvider:forTypes: / writeObjects（官方逐字）
    [pb clearContents];
    NSPasteboardItem *item = [[[NSPasteboardItem alloc] init] autorelease];
    DroraCuaPasteDataProvider *prov = [[DroraCuaPasteDataProvider alloc] init];
    prov.token = token;
    [item setDataProvider:prov forTypes:types];  // item 保留 provider；本会话持自己的 +1
    session->provider = prov;
    written = [pb writeObjects:@[item]];
    session->changeCountBaseline = pb.changeCount;
  });
  if (!written) {
    // [S] pasteboard_write_failed（写失败路径，未实测触发）
    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));
    return o;
  }
  session->text = [NSString stringWithUTF8String:text.c_str()];
  CFRetain((CFTypeRef)session->text);
  g_providedPastes[token] = session;
  o.Set("ok", Napi::Boolean::New(env, true));
  o.Set("token", Napi::Number::New(env, (double)token));
  return o;  // [E] {ok:true,error:null,token:N}（键序不变）
}'''

PB_BEGIN_NEW = r'''  const std::string text = info[0].As<Napi::String>().Utf8Value();
  const std::string fmt = info[1].As<Napi::String>().Utf8Value();
  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", env.Null());
  o.Set("token", Napi::Number::New(env, 0));
  // [S] 0x23060-0x230c8 合法格式集三枚（std::string 逐字符立即数比对）：
  // "text"（4 字符 0x6574/0x7478）、"html"（4 字符 0x7468/0x6c6d）、"md"
  // （2 字符 0x646d）——md → net.daringfireball.markdown UTI（cfstring
  // 0xb5b38，块内 0x232b8 入库）。批次10 探针只测过 "markdown"/"xxx"
  // （均 unsupported_format [E] 同），"md" 系盲区——旧实现误拒（真行为缺失，
  // 本批收口）；其余串 unsupported_format，失败不触碰剪贴板。
  const bool fmtText = (fmt == "text");
  const bool fmtHtml = (fmt == "html");
  const bool fmtMd = (fmt == "md");
  if (!fmtText && !fmtHtml && !fmtMd) {
    o.Set("error", Napi::String::New(env, "unsupported_format"));
    return o;
  }
  // [S] 会话构建（官方在调用线程内联完成，0x231a8-0x2330c）：文本 →
  // [NSString stringWithUTF8String:]（0x231cc）→ [str dataUsingEncoding:4]
  // （=NSUTF8StringEncoding，0x231e8——A3 移交登记的 dataUsingEncoding 消费点）
  // 一次性编码 → NSMutableDictionary（0x23204）入库 NSPasteboardTypeString
  // （0x23224）；html 追加 NSPasteboardTypeHTML（0x3284）、md 追加
  // net.daringfireball.markdown（0x32b8）→ types=[dict allKeys]（0x232ec-0x23304
  // ——A3 移交登记的 allKeys 消费点）。nil 链任一失败 → pasteboard_write_failed
  // （0x231dc/0x231f8 → 0x23350）。
  NSString *textStr = [NSString stringWithUTF8String:text.c_str()];
  NSData *data = textStr != nil ? [textStr dataUsingEncoding:NSUTF8StringEncoding] : nil;
  NSMutableDictionary<NSString *, NSData *> *dataMap = nil;
  NSArray<NSString *> *types = nil;
  if (data != nil) {
    dataMap = [NSMutableDictionary dictionary];  // [S] 0x23204
    dataMap[NSPasteboardTypeString] = data;      // [S] 0x23224
    if (fmtHtml) {
      dataMap[NSPasteboardTypeHTML] = data;      // [S] 0x3284
    } else if (fmtMd) {
      dataMap[@"net.daringfireball.markdown"] = data;  // [S] 0x32b8（cfstring 0xb5b38）
    }
    types = [dataMap allKeys];                   // [S] 0x232ec（[E] text→[String]、
    // html→[String,HTML] 与官方 item.types 转储同序——同键同 Foundation allKeys）
  }
  if (dataMap == nil) {
    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));  // [S] 0x23350
    return o;
  }
  auto session = std::make_shared<ProvidedPasteSession>();
  session->beginAt = std::chrono::steady_clock::now();
  const uint64_t token = ++g_pasteToken;  // [S] 0x2318c-0x231a4 计数器互斥自增
  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）
  CFRetain((CFTypeRef)dataMap);
  session->types = types;
  CFRetain((CFTypeRef)types);
  // [S] 注册表先登记（0x23318-0x237c4）再写剪贴板（0x237d0+ 写块）——写块内
  // 剪贴板服务首轮拉取即可命中会话；写失败回滚（注销 0x238f0+ + 恢复原内容）。
  g_providedPastes[token] = session;
  bool written = false;
  RunOnMainThreadSync([&] {
    NSPasteboard *pb = [NSPasteboard generalPasteboard];
    // [E] finish/失败恢复原内容：先物化保存现 items（[S] savedItems 形状
    // NSArray<NSDictionary<NSString*,NSData*>*>——RestorePasteboardItems 签名；
    // 官方写块内逐 item dataForType 收集 0x4f76c-0x4f8c8 同构）
    NSMutableArray<NSDictionary<NSString *, NSData *> *> *saved = [NSMutableArray array];
    for (NSPasteboardItem *it in pb.pasteboardItems) {
      NSMutableDictionary<NSString *, NSData *> *d = [NSMutableDictionary dictionary];
      for (NSString *t in it.types) {
        NSData *x = [it dataForType:(NSPasteboardType)t];
        if (x != nil) d[t] = x;
      }
      [saved addObject:d];
    }
    session->savedItems = saved;
    CFRetain((CFTypeRef)saved);
    // [S] objc_msgSend 选择器：clearContents/setDataProvider:forTypes:/writeObjects
    // （官方逐字）。[S] 0x4f950 setDataProvider 返回 BOOL 官方检查（0x4f954 cbz →
    // 0x4f9d4 失败尾）；writeObjects 同检（0x4f984→0x4f994 cbz）——失败路径
    // 0x4f9d4-0x4f9f4 RestorePasteboardItems 恢复 begin 前内容。
    [pb clearContents];
    NSPasteboardItem *item = [[[NSPasteboardItem alloc] init] autorelease];
    DroraCuaPasteDataProvider *prov = [[DroraCuaPasteDataProvider alloc] init];
    prov.token = token;
    if ([item setDataProvider:prov forTypes:types] != NO &&
        [pb writeObjects:@[item]] != NO) {
      session->provider = prov;  // item 保留 provider；本会话持自己的 +1
      session->changeCountBaseline = pb.changeCount;  // [S] 0x4f9b4
      written = true;
    } else {
      [prov release];  // setDataProvider 未成/写失败：会话不接 +1 所有权
      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4
    }
  });
  if (!written) {
    // [S] pasteboard_write_failed：注册表注销（0x238f0+）+ 结果对象（0x238e0）
    g_providedPastes.erase(token);
    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));
    return o;
  }
  o.Set("ok", Napi::Boolean::New(env, true));
  o.Set("token", Napi::Number::New(env, (double)token));
  return o;  // [E] {ok:true,error:null,token:N}（键序不变）
}'''

# ---------------------------------------------------------------------------
# (锚名, 旧文本, 新文本)；全部要求唯一命中
# ---------------------------------------------------------------------------

EDITS = [
    ("B01-badge-view", BADGE_OLD, BADGE_NEW),
    ("B02-itp-helper", ITP_HELPER_OLD, ITP_HELPER_NEW),
    ("B02-itp-call", ITP_CALL_OLD, ITP_CALL_NEW),
    ("B03-pb-session", PB_SESSION_OLD, PB_SESSION_NEW),
    ("B03-pb-serve", PB_SERVE_OLD, PB_SERVE_NEW),
    ("B03-pb-begin", PB_BEGIN_OLD, PB_BEGIN_NEW),
]

MARKER = "[批次 b2-residual-batch11]"


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    path = sys.argv[1]
    check_only = "--check" in sys.argv[2:]
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    already = MARKER in src
    if already:
        if check_only:
            print(f"CHECK-OK (already applied, {len(EDITS)} edits marker present)")
            return 0
        print("ALREADY-APPLIED (marker present & anchors replaced)")
        return 3
    # 锚复核
    fails = []
    for name, old, _new in EDITS:
        n = src.count(old)
        if n != 1:
            fails.append(f"{name}: count={n}")
    if check_only:
        for name, old, _ in EDITS:
            if src.count(old) != 1:
                print(f"CHECK-FAIL {name}: count={src.count(old)}")
        if fails:
            return 2
        print(f"CHECK-OK {len(EDITS)} anchors unique")
        return 0
    if fails:
        for name, old, _ in EDITS:
            if src.count(old) != 1:
                print(f"ANCHOR-FAIL {name}: count={src.count(old)}")
        return 2
    for name, old, new in EDITS:
        src = src.replace(old, new, 1)
    # 已应用标记由 BADGE_NEW 首行注释携带（// ===== [批次 b2-residual-batch11] =====）
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"APPLIED {len(EDITS)} edits -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
