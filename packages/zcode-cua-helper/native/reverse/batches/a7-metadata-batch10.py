#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A7 元数据/协议面补丁（批次 batch10 · 2026-11-21）。

域范围（官方 __objc_protolist 5 协议 vs 我方 2 的缺口三件；纯编译器元数据，
无行为面——声明而不实现不改变运行时分发，仅 conformsToProtocol: 变 true）：

  ① @protocol SCStreamOutput 声明（官方 0xbb9e0，optional 1 项：
     stream:didOutputSampleBuffer:ofType:
     [v40@0:8@"SCStream"16^{opaqueCMSampleBuffer=}24q32]——
     __OBJC_$_PROTOCOL_METHOD_TYPES_SCStreamOutput @0xb8c20 逐字）；
  ② @protocol SCStreamDelegate 声明（官方 0xbba40，optional 5 项，官方声明序：
     stream:didStopWithError: [v32@0:8@"SCStream"16@"NSError"24] /
     outputVideoEffectDidStartForStream: / outputVideoEffectDidStopForStream: /
     streamDidBecomeActive: / streamDidBecomeInactive: [均 v24@0:8@"SCStream"16]）；
     ①② conformance 挂 DroraOneShotStreamOutput（官方
     __OBJC_CLASS_PROTOCOLS_$_ZCodeOneShotStreamOutput @0xb8c68 序=[SCStreamOutput,
     SCStreamDelegate]）；
  ③ DroraPipController 补 <NSWindowDelegate> conformance（官方 @0xb9588）——协议本体
     不本地声明，直接用 SDK AppKit 头（NSWindow.h）：官方 53 项 @optional 全集与
     本机 SDK 声明序逐条核对 53=53 零错位（含 windowForSharingRequestFromWindow:
     macOS15 项 / customWindowsToEnter|ExitFullScreenForWindow: /
     window:startCustomAnimationToEnter|ExitFullScreenWithDuration: 全家桶）；
     官方实现侧 nm 全查=0 实现符号（仅 windowDidChangeScreen:/windowDidMove:/
     windowDidResize: 三项有实现，我方已在位）——纯描述符元数据，无空实现需要；
  ④ DroraOneShotStreamOutput 类方法 ofType: 参数 (int)→(NSInteger)：官方类方法列表
     编码 v40@0:8@16^{opaqueCMSampleBuffer=}24q32（q=NSInteger），我方 (int) 生成
     i32/v36 形态差；行为不变（type!=0 判定对 0/1 枚举值等价）。

类型编码形态学（本批复核）：小方法列表（relative method list）对象参数一律匿名
"@"形态（我方 NSPasteboardItemDataProvider 类列表已同形验证），typed 形态
（@"SCStream"/@"NSWindow"...）只落 __OBJC_$_PROTOCOL_METHOD_TYPES_*——两轨由同一
源声明自动生成，无需手工双轨。

用法：python3 a7-metadata-batch10.py [生成器路径]（默认同目录 ../generate-mac-rebuilt.py）。
锚失败 → 非零退出并打印失败锚名。不改真生成器由调用方以副本演练保证。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))
_ARGS = [a for a in sys.argv[1:] if a != "--check"]
TARGET = _ARGS[0] if _ARGS else DEFAULT

EDITS = []  # (锚名, 旧文本, 新文本)


def edit(name, old, new):
    EDITS.append((name, old, new))


# ------------------------------------------------------- E1 SC 两协议声明（SCStream @interface 之后独立区段）
edit(
    "E1-sc-protocols",
    """- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
@end

// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻 + sck-frame-stream""",
    """- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *error))handler;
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

// ===== ZCodeOneShotStreamOutput 委托类（批次 pip-test-hooks 复刻 + sck-frame-stream""",
)

# ------------------------------------------------------- E2 OneShotStreamOutput conformance
edit(
    "E2-oneshot-conformance",
    """@interface DroraOneShotStreamOutput : NSObject {
  void (^_frameHandler)(CMSampleBufferRef);  // [S] _frameHandler@+8（@? block）""",
    """// [批次 a7-metadata-batch10] conformance 补齐（官方协议表 2 项序=SCStreamOutput→
// SCStreamDelegate）；@optional 全集无实现义务，现有两方法（didOutputSampleBuffer/
// didStopWithError）签名与协议兼容。
@interface DroraOneShotStreamOutput : NSObject <SCStreamOutput, SCStreamDelegate> {
  void (^_frameHandler)(CMSampleBufferRef);  // [S] _frameHandler@+8（@? block）""",
)

# ------------------------------------------------------- E3 ofType 编码勘正 i32→q32（v36→v40）
edit(
    "E3-oftype-encoding-q32",
    """// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回
- (void)stream:(id)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                  ofType:(int)type {""",
    """// [E] 0x13f4 cbz x4：ofType==0（screen）才处理，其余直接返回。
// [批次 a7-metadata-batch10] 参数 (int)→(NSInteger)：官方类方法列表编码
// v40@0:8@16^{opaqueCMSampleBuffer=}24q32（@0x987f8 项 0，q=NSInteger 64 位），
// (int) 生成 i32/v36 形态差；type!=0 判定对枚举值 0/1 行为不变。
- (void)stream:(id)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                  ofType:(NSInteger)type {""",
)

# ------------------------------------------------------- E4 PipController NSWindowDelegate conformance
edit(
    "E4-pipcontroller-conformance",
    """@interface DroraPipController : NSObject {
  NSPanel *_panel;""",
    """// [批次 a7-metadata-batch10] conformance 补齐：官方 __OBJC_CLASS_PROTOCOLS_$
// ZcPipController（@0xb9588）=[NSWindowDelegate]。协议本体不本地声明——官方 53 项
// @optional 全集（含 customWindowsToEnter|ExitFullScreenForWindow: /
// window:startCustomAnimationToEnter|ExitFullScreenWithDuration: /
// window:willPositionSheet:usingRect: / windowWillUseFullScreenPresentationOptions: /
// windowForSharingRequestFromWindow: 等）与本机 SDK NSWindow.h 声明序逐条核对
// 53=53 零错位（METHOD_TYPES @0xb93e0 53 指针逐字）；官方实现侧 nm 全查=0 实现
// 符号（windowDid* 全家桶仅 windowDidChangeScreen:/windowDidMove:/windowDidResize:
// 三项有实现体，我方已在位）——纯描述符元数据，无空实现需要。
@interface DroraPipController : NSObject <NSWindowDelegate> {
  NSPanel *_panel;""",
)


def main() -> int:
    if "--check" in sys.argv:
        # 防再犯门（已应用态）：每锚二选一——旧文本在=未应用（提示应用）；
        # 新文本在且唯一=已应用保持；两者皆无=锚漂移（本批区段被改/被他人覆盖）→ FAIL。
        with open(TARGET, "r", encoding="utf-8", newline="") as f:
            src = f.read()
        drift, unapplied, dupnew = [], [], []
        for n, old, new in EDITS:
            has_old, has_new = old in src, new in src
            if not has_old and not has_new:
                drift.append(n)
            elif has_old and not has_new:
                unapplied.append(n)
            elif has_new and src.count(new) != 1:
                dupnew.append(f"{n}(非唯一:{src.count(new)})")
        if drift or dupnew:
            print("CHECK FAILED（锚漂移/新文本非唯一）：")
            for n in drift:
                print("  - 区段漂移:", n)
            for n in dupnew:
                print("  -", n)
            return 1
        if unapplied:
            print(f"CHECK FAILED（未应用，先运行补丁）：")
            for n in unapplied:
                print("  -", n)
            return 1
        print(f"CHECK OK：{len(EDITS)} 锚已应用且区段完整（防再犯门通过）")
        return 0
    with open(TARGET, "r", encoding="utf-8", newline="") as f:
        src = f.read()
    failures = []
    for name, old, new in EDITS:
        if old not in src:
            failures.append(name)
            continue
        if src.count(old) != 1:
            failures.append(f"{name}(非唯一:{src.count(old)})")
            continue
        src = src.replace(old, new)
    if failures:
        print("PATCH FAILED 锚未命中/非唯一：")
        for n in failures:
            print("  -", n)
        return 1
    with open(TARGET, "w", encoding="utf-8", newline="") as f:
        f.write(src)
    print(f"patched {TARGET}: {len(EDITS)} 锚全中")
    return 0


if __name__ == "__main__":
    sys.exit(main())
