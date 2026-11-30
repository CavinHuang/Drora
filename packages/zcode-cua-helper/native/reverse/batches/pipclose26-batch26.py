#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pipclose26 PiP 关闭按钮视图按官方 ZcPipCloseButtonView 四方法重写（批次 26 第三轮，2026-11-26）
——pipclose26-batch26.py

发现方式：定版 361cb9d8 的解锁屏 C 层里 PiP 面板截图（screencapture -l，落盘在 runs/c26-all/shots）
逐对做像素差。verified 面板（319×230）两侧只有右上角 22×22 一块不同（416 px，bbox x[291,312]
y[6,27]），内容逐像素相同；legacy deadWid（无内容）同样只有这一块。放大看：官方是深色圆底加
清晰的白色 ×，我方是淡圆加一个看不清的 × 字形。

## [S] 官方证据（ZcPipCloseButtonView）

符号表（nm）：实例方法恰四个——-[… initWithFrame:]@0x72674 / -[… setHover:]@0x727fc /
-[… drawRect:]@0x728fc / -[… hitTest:]@0x72a40；ivar 仅 _OBJC_IVAR_$_ZcPipCloseButtonView._hover
@0xbb5bc。全二进制无 _objc_msgSend$setHover: 选择子桩（0 处调用），也没有 mouseEntered:/
mouseExited:/updateTrackingAreas/mouseDown:/acceptsFirstResponder/TrackingArea 任何选择子。

initWithFrame:（0x72674-0x72798）
  726a4: bl -[[super] initWithFrame:] ; 726ac: cbz x0 → 返回
  726b8: strb wzr,[x19,ivar]                 ; _hover = NO
  726c4: mov w2,#1 ; setWantsLayer:
  726d4-726e0: x8 = 0x3fe199999999999a       ; 0.55
  726e4: movi d0,#0 ; colorWithWhite:0 alpha:0.55 → CGColor → [layer setBackgroundColor:]
  7274c: fmov d0,#11.0 ; [layer setCornerRadius:11]
  72774: mov w2,#1 ; [layer setMasksToBounds:YES]

setHover:（0x727fc-0x728c8）
  72814-7281c: ldrb _hover ; cmp w9,w2 ; b.ne → 否则 ret   ; 同值即返
  72834: strb w2,[x0,ivar]                                ; _hover = hover
  72844-72860: 0x3fe199999999999a(0.55) / 0x3fe999999999999a(0.8) ; fcsel d1,d1,d0,ne
  7286c: colorWithWhite:0 alpha:(hover ? 0.8 : 0.55) → [layer setBackgroundColor:]
  728b8-728c8: 尾调 setNeedsDisplay:YES

drawRect:（0x728fc-0x72a0c）
  72918: bounds → d9/d8/d11/d10
  72934: [NSBezierPath bezierPath] ; 72944-72950: lineWidth = 0x3ffccccccccccccd = 1.8
  7295c: mov w2,#1 ; setLineCapStyle:（圆帽）
  72964-7297c: moveToPoint(x+8, y+8) ; 72980-729a0: lineToPoint(x+w-8, y+h-8)
  729a4-729b0: moveToPoint(x+w-8, y+8) ; 729b4-729c0: lineToPoint(x+8, y+h-8)
  729c4-729dc: [NSColor whiteColor] setStroke ; 729ec: [path stroke]
  没有圆底（圆底=layer 背景），不调 super，不清底。

hitTest:（0x72a40）
  72a40: mov x0,#0 ; 72a44: ret                          ; 恒 nil

## 我方修前

自建 tracking area（updateTrackingAreas/mouseEntered:/mouseExited: 驱动 setHover:）、acceptsFirstResponder、
target/action 属性、mouseDown:（从未接线：全文件没有 setTarget:/closeTapped:）、hitTest: 圆内返回 self、
drawRect: 画 α0.75/0.4 实心圆加文本 ×。关闭热区的命中官方在控制器 handleInteractionEventType:event:
（0x7a2b8 日志 "PiP close hot-zone hit at %.0f,%.0f — dismissing (async)"）里做，不经本视图；我方
控制器这条路径已在位（C/pip/tap-hotzone same），所以视图侧整套自建可以退役。

修改（5 op）：
  PC26-1  类头注释 + 接口（去 target/action 属性）
  PC26-2  去掉 @synthesize、acceptsFirstResponder、updateTrackingAreas；initWithFrame: 改官方形
  PC26-3  setHover: 改官方形（同值即返 + layer 背景 α0.8/0.55）；去 mouseEntered:/mouseExited:；hitTest: 恒 nil
  PC26-4  drawRect: 改两条白色线 ×
  PC26-5  去 mouseDown:

用法：
  python3 pipclose26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [PIPCLOSE26-BATCH26-APPLIED]"

A1_OLD = r'''// [S] ZcPipCloseButtonView：initWithFrame:/setHover:/drawRect:/hitTest: 四方法 + _hover ivar。
// 右上角悬停高亮圆形关闭按钮；点击走 PipDismissPanel 路径（per-target dismiss）。
@interface DroraPipCloseButtonView : NSView {
  BOOL _hover;  // [S] _OBJC_IVAR_$_DroraPipCloseButtonView._hover
}
@property (nonatomic, assign) id target;    // NSView 非 NSControl，自管 target/action
@property (nonatomic, assign) SEL action;
@end
'''
A1_NEW = r'''// [S] ZcPipCloseButtonView：实例方法恰四个——initWithFrame:/setHover:/drawRect:/hitTest:
//（__OBJC_$_INSTANCE_METHODS_ZcPipCloseButtonView@0x98858），ivar 仅 _hover（0xbb5bc）。
// [批次26 pipclose26] 勘正：官方全二进制没有 setHover: 调用点（连选择子桩都没有），也没有
// mouseEntered:/mouseExited:/updateTrackingAreas/mouseDown:/acceptsFirstResponder 任何选择子。
// 旧稿的 tracking area 悬停、target/action、mouseDown: 都是自建，退役。关闭热区的命中由控制器
// handleInteractionEventType:event:（0x7a2b8）承担，不经本视图；本视图 hitTest: 恒 nil。
@interface DroraPipCloseButtonView : NSView {
  BOOL _hover;  // [S] _OBJC_IVAR_$_ZcPipCloseButtonView._hover
}
@end
'''

A2_OLD = r'''@implementation DroraPipCloseButtonView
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
}
'''
A2_NEW = r'''@implementation DroraPipCloseButtonView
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
'''

A3_OLD = r'''- (void)setHover:(BOOL)hover {  // [S] -[DroraPipCloseButtonView setHover:]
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
'''
A3_NEW = r'''// [S] -[ZcPipCloseButtonView setHover:]（0x727fc-0x728c8）：同值即返（0x72814-0x7281c）→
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
'''

A4_OLD = r'''- (void)drawRect:(NSRect)dirtyRect {  // [S] drawRect:：半透明圆形 × 按钮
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
}
'''
A4_NEW = r'''// [S] -[ZcPipCloseButtonView drawRect:]（0x728fc-0x72a0c）：b=bounds（0x72918）→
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
'''

A5_OLD = r'''- (void)mouseDown:(NSEvent *)event {
  NSPoint p = [self convertPoint:[event locationInWindow] fromView:nil];
  PipLog("PiP close hot-zone hit at %.0f,%.0f ", p.x, p.y);  // [S] 0xad6e8（尾随空格逐字）
  if (_target != nil && _action != nil)
    [_target performSelector:_action withObject:self];  // → DroraPipController closeTapped:
}
@end
'''
A5_NEW = r'''@end
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: pipclose26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[pipclose26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("PC26-1 类头注释+接口", A1_OLD, A1_NEW), ("PC26-2 去 synthesize/acceptsFirstResponder/updateTrackingAreas", A2_OLD, A2_NEW),
           ("PC26-3 setHover: 官方形 + hitTest: 恒 nil", A3_OLD, A3_NEW), ("PC26-4 drawRect: 两条白色线", A4_OLD, A4_NEW),
           ("PC26-5 去 mouseDown:", A5_OLD, A5_NEW))
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 1）" for n, a, _ in ops if src.count(a) != 1]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    for _, a, b in ops:
        out = out.replace(a, b)
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    for n, _, _ in ops:
        print(f"{tag} 应用 {n}")
    print(f"{tag} 应用完成：{len(ops)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
