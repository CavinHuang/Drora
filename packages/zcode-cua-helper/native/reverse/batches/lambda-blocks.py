#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""lambda 回调结构化域补丁（2026-11-21 批次 7 取证）。

对 generate-mac-rebuilt.py 的 4 处「等价承载（非 block）」改写为真 block/lambda
结构 + 2 处配套接线（官方 ax_native.node 反汇编逐条；行为等价底线——返回值/时序
不改，仅把官方以 block 承载的异步回调体从直调/缺位形态收敛为 block 形态）：

  R1  activateTargetForDoubleClick 改写（方法@0x7b138 / block_invoke@0x7b1d4）：
      旧稿=同步直调 activateWithOptions（无块、无 terminated 门、无 AX 提窗）。
      官方：expectedPid+(actualWindowId?:windowId) 门 → pid>=1 → 栈块{pid,wid} →
      dispatch_async(main)（0x7b1ac）。块体：autoreleasepool → NSRunningApplication
      → nil/isTerminated 跳过 → activateWithOptions:1 → wid!=0 时 AXUIElement
      CreateApplication → CopyAttributeValue("AXWindows" cfstr@0xb5678) → CFArray
      逐项 _AXUIElementGetWindow==wid → AXUIElementPerformAction("AXRaise"
      cfstr@0xb5af8)。AX 提窗面真机不可观测（TCC）→ [I] 按反汇编完整写全。
  R2  adaptSourceRectModeFromFrame 改写（方法@0x7f774 / block_invoke@0x7fd44）：
      旧稿=「中线 8 采样」+无刷新块。官方：宽高各截断 96（csel min）→ DeviceRGB
      位图（0x4001）→ kCGBlendModeCopy 绘制 → 全帧 alpha>=0x28 包围盒 →
      fillW/fillH=(max-min+1)/cap → 双 >=0.95（0x3fee6666666666666，python 复算
      =0.95）满铺：+0xb70 计数清零返回；否则 ldar +0xb68 去抖截止门 → ldumax
      +0xb70 旧值<=1 门 → stlr 截止=now+0x77359400(2s) → ldarb/stlrb 模式位翻转
      → 逐字日志 0xadf5a → 弱引用栈块 {weak self,gen} → dispatch_async(main)
      （0x7fce0）。块体（0x7fd44）：objc_loadWeakRetained → acceptsGeneration: →
      verified → refreshVerifiedCaptureSource。配套：ivar 三件改 atomic（对齐
      ldar/stlr/ldumax 原子序）+ init 置零。
  R3  performInteractionOwnershipProbe 重探环块（block_invoke_2@0x77c4c）：
      旧稿=250ms dispatch_after 直调 perform（块体=官方 schedule 域简单块）。
      官方样本落库尾（0x7752c-0x775a0）：栈块 {strong self,serial,gen,pt} →
      dispatch_after(250ms, [self +0xf0 所有权队列])。块体：锁内五门（serial
      +0xa18 未变 / gen +0xf8 ldar 未变 / active +0x104 / boundsValid +0x600==1 /
      已发布面含点）→ 解锁 → 尾调 scheduleInteractionOwnershipProbeAtPoint:
      generation:（重走调度门：serial 自增/100ms 限速/在飞位/样本作废路径）。
      另补「查询期被新调度超越」追赶块（0x774a8 b.ne → 0x775e8-0x776d4）：
      槽位 epoch==当前 gen+active+boundsValid+含点 → dispatch_after(100ms
      =0x5f5e100, QOS_UTILITY 全局队列, 简单 perform 块@0x77c44)——旧稿该路径
      纯 return（新调度在飞位被本探针占用时无人续探）。w20 门 [I]（寄存器源
      未及全溯，按「本环仍持在飞位」承载）。
  R4  captureVerifiedOnceWithFilter 完成回调对齐（block_invoke_3@0x82bf4 族）：
      官方完成块：error 非空 → 帧失败路径；ImageHasVisiblePixels（0x74664 逐条
      复刻：32px 截断位图+alpha 字节>0xf 早退门）为假 → 帧失败；真帧 →
      noteDisplayLinkFrameSuccess → adaptSourceRectModeFromFrame:generation:
      （回调线程位）→ enqueueImageForPresentation。旧稿缺像素可见性门与 adapt
      接线（adapt 方法此前无任何调用点）。0x82cf4 +0x28==10 → 刷新块
      （block_invoke_4@0x82d8c：weak self+gen → acceptsGeneration →
      refreshVerifiedCaptureSource）——ivar +0x28 身份未定，登记不接（见 md）。

取证：官方 addon（sha a468e3b1…/3.18.2）otool -tV 反汇编逐条 + nm -p 符号表 +
python3 cfstring 反解（AXWindows/AXRaise）+ 立即数复算（0.95/2s/250ms/100ms/8ms）。
锚文本以批次 deadcode-review 合入后的生成器现状（14159 行）为准；assert 失败即
非零退出并打印锚名。本脚本默认目标是仓库内真生成器（收口阶段执行）；演练时显式
传 /tmp 副本路径（不落真生成器）。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
TARGET = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / "generate-mac-rebuilt.py"


def die(anchor: str) -> None:
    print(f"[lambda-blocks] 锚未命中或计数异常: {anchor}", file=sys.stderr)
    sys.exit(1)


# ---------------------------------------------------------------------------
# P1：R2 配套 ivar 三件（atomic 化，对齐官方 ldar/stlr/ldumax 原子序）
# ---------------------------------------------------------------------------
P1_OLD = """  int64_t _sourceRectFlipNs;                      // [I] adaptSourceRect 去抖时间戳
  BOOL _sourceRectModeGlobal;                     // [I] sourceRect 模式（"global"/"none"）
"""
P1_NEW = """  // —— [批次 lambda-blocks] adaptSourceRect 原子三件（官方 +0xb68/+0xb60/+0xb70，
  // ldar/stlr/ldumax 原子序——回调线程翻转、主线程读模式位）——
  std::atomic<int64_t> _sourceRectFlipDeadlineNs;  // [E] +0xb68：翻转去抖截止（now+2s）
  std::atomic<uint8_t> _sourceRectModeGlobal;      // [E] +0xb60：模式位（1=global，翻转=1&~旧）
  std::atomic<int32_t> _sourceRectLetterboxCount;  // [E] +0xb70：不满铺帧计数门（旧值>1 禁翻）
"""

P2_OLD = """    _sourceRectFlipNs = 0;
    _sourceRectModeGlobal = NO;
"""
P2_NEW = """    _sourceRectFlipDeadlineNs.store(0);
    _sourceRectModeGlobal.store(0);
    _sourceRectLetterboxCount.store(0);
"""

# ---------------------------------------------------------------------------
# P3：R1 activateTargetForDoubleClick 真异步块改写
# ---------------------------------------------------------------------------
P3_OLD = """// [S] activateTargetForDoubleClick（0xf663d；双击面板 → 激活目标应用 [I] 语义）
- (void)activateTargetForDoubleClick {
  if (_expectedPid <= 0) return;
  NSRunningApplication *app =
      [NSRunningApplication runningApplicationWithProcessIdentifier:_expectedPid];
  [app activateWithOptions:NSApplicationActivateAllWindows];
}
"""
P3_NEW = """// [E] activateTargetForDoubleClick（方法@0x7b138 / block_invoke@0x7b1d4；批次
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
"""

# ---------------------------------------------------------------------------
# P4：R2 adaptSourceRectModeFromFrame 全帧包围盒 + 翻转 + 弱引用刷新块改写
# ---------------------------------------------------------------------------
P4_OLD = """// [E] adaptSourceRectModeFromFrame:generation:（0x7f774——位级像素扫描）：帧 >=96px
// （0x60）→ CGBitmapContext(kCGBlendModeCopy) 绘制 → 中线行 8 采样像素 alpha 全 <0x28
// （40）=内容不满铺（信箱/柱箱）→ 宽高比失配（填充率计算族）→ 去抖时间门 → sourceRect
// 模式翻转（"global"(0xfc54)/"none"(0x80a) [S]）→ 逐字日志 + stlr 门复位
- (void)adaptSourceRectModeFromFrame:(CGImageRef)frame generation:(uint64_t)gen {
  (void)gen;
  if (frame == nullptr) return;
  size_t w = CGImageGetWidth(frame), h = CGImageGetHeight(frame);
  if (w < 0x60 || h < 0x60) return;  // [E] 0x7f7ec/0x7f7f4：96px 下限
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  if (cs == nullptr) return;
  uint32_t *buf = (uint32_t *)calloc(w * 4, 4);
  CGContextRef ctx = buf != nullptr
                         ? CGBitmapContextCreate(buf, w, h, 8, w * 4, cs,
                                                 kCGImageAlphaPremultipliedLast |
                                                     kCGBitmapByteOrder32Big)
                         : nullptr;
  CGColorSpaceRelease(cs);
  if (ctx == nullptr) { free(buf); return; }
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);  // [E] 0x7f854
  CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), frame);
  // 中线行采样 8 像素（[E] [x2-0xc…x2+0x10] 步长 4 字节族——RGBA alpha 字节）
  size_t row = h / 2;
  bool rowTransparent = true;
  for (int i = 0; i < 8 && rowTransparent; i++) {
    size_t x = w / 8 * (i + 1);
    if (x >= w) x = w - 1;
    uint8_t alpha = (uint8_t)(buf[row * w + x] & 0xff);
    if (alpha >= 0x28) rowTransparent = false;  // [E] 0x28=40 阈值
  }
  CGContextRelease(ctx);
  free(buf);
  if (rowTransparent) {
    int64_t nowNs = PipSteadyNs();
    if (_sourceRectFlipNs != 0 && nowNs - _sourceRectFlipNs < 2000000000LL) return;  // [I] 2s 去抖
    _sourceRectFlipNs = nowNs;
    _sourceRectModeGlobal = !_sourceRectModeGlobal;  // 模式翻转（global↔none）
    double fillW = (double)w, fillH = (double)h;
    PipLog("pip sourceRect mode flip -> %s (fill=%.2fx%.2f) wid=%u",  // [S] 0xadf5a 逐字
           _sourceRectModeGlobal ? "global" : "none", fillW, fillH, _windowId);
  }
}
"""
P4_NEW = """// [E] adaptSourceRectModeFromFrame:generation:（方法@0x7f774 / block_invoke@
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
    _sourceRectLetterboxCount.store(0);                  // [E] 0x7fcf8 stlr wzr 复位
    return;
  }
  int64_t nowNs = PipSteadyNs();                         // [E] 0x7fc04
  if (nowNs < _sourceRectFlipDeadlineNs.load()) return;  // [E] 0x7fc10 cmp b.lt
  if (_sourceRectLetterboxCount.load() > 1) return;      // [E] 0x7fc24 ldumax 旧值门
  _sourceRectFlipDeadlineNs.store(nowNs + 2000000000LL); // [E] 0x7fc38（2s 截止）
  uint8_t oldMode = _sourceRectModeGlobal.load();        // [E] 0x7fc44 ldarb
  _sourceRectModeGlobal.store((uint8_t)(1u & ~oldMode)); // [E] 0x7fc48 bic+stlrb
  PipLog("pip sourceRect mode flip -> %s (fill=%.2fx%.2f) wid=%u",  // [S] 0xadf5a 逐字
         (oldMode & 1u) ? "none" : "global", fillW, fillH, _windowId);
  // [E] 0x7fc88-0x7fce0：弱引用栈块（objc_initWeak+copyWeak 捕获）→
  // dispatch_async(main)。MRR 下 clang 禁 __weak 声明——以 malloc 弱单元 +
  // objc_initWeak/objc_loadWeakRetained/objc_destroyWeak 手工承载（与官方块的
  // copy/destroy helper 同一运行时调用族；块单发后自毁单元=官方 destroyWeak 位）
  id *weakCell = (id *)malloc(sizeof(id));
  objc_initWeak(weakCell, self);                         // [E] 0x7fc90 initWeak
  dispatch_async(dispatch_get_main_queue(), ^{           // [E] 0x7fce0
    DroraPipController *ctl =
        (DroraPipController *)objc_loadWeakRetained(weakCell);  // [E] 0x7fd58
    if (ctl != nil) {                                    // [E] 0x7fd60 cbz
      if ([ctl acceptsGeneration:gen] &&                 // [E] 0x7fd6c
          [ctl verifiedFlag])                            // [E] 0x7fd78 verified 门
        [ctl refreshVerifiedCaptureSource];              // [E] 0x7fd84
      [ctl release];                                     // [E] 0x7fd94 尾 objc_release
    }
    objc_destroyWeak(weakCell);
    free(weakCell);
  });
}
"""

# ---------------------------------------------------------------------------
# P5：R3 查询期被超越路径（0x775e8 追赶块）
# ---------------------------------------------------------------------------
# 【批次 8 勘正（recheck7 B2）】P5_OLD/P5_NEW 对整体升级：P5_OLD 扩为 fresh
# 基线整段（sampleTime 行起至样本落库尾 `}`），P5_NEW=recheck7 R3_NEW 终态
# （追赶块官方序 0x775e8-0x776d4：w20 门=CGRectContainsPoint(已发布面,槽位点)
# 结果+0xa10 重挂写；旧 [I]「_probeScheduled!=0」承载作废）。与
# batches/recheck7.py G2 锚逐字一致——fresh 链重放直达终态。
P5_OLD = """  int64_t sampleTime = PipSteadyNs();
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) return;  // [E] 0x774a0：期间有新调度
    if (_interactionGeneration.load() != epochSlot) return;
    if (_interactionMonitorActive.load() == 0) return;
    if (_interactionPanelBoundsValid != 1) return;
    if (!CGRectContainsPoint(_interactionPanelBounds, pt)) return;
    uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
    uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
    _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
    _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
    _ownershipSampleHitWid = hitWid;
    _ownershipSampleUnderWid = underWid;
    _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68
    _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70
    _probeScheduled = 0;                                         // [E] 样本新鲜
  }"""
P5_NEW = """  int64_t sampleTime = PipSteadyNs();
  bool probeCatchUp = false, probeCatchUpGo = false;  // 追赶块锁外派发门（批次 8）
  {
    std::lock_guard<std::mutex> g(_interactionMutex);
    if (_probeSerial != serial) {
      // [E] 0x774a8 b.ne 0x775e8（批次 lambda-blocks 补块）：查询期间被新调度超越。
      // 【批次 8 复核勘正（recheck7）】追赶块官方序定谳（0x775e8-0x776d4 逐指令）：
      // 锁内三门=槽位 epoch(+0xa28)==当前 gen（0x775e8 ldr + 0x775f0 ldar 对比）/
      // active(+0x104)（0x77600 ldarb）/ boundsValid(+0x600)==1（0x77608）——任一
      // 失败 → 0x776ec 清 +0xa10 在飞位后锁外返回（无追赶派发）；三门过 → 含点
      // 判定取「槽位点」（+0xa30/+0xa38 最新调度点重读 0x77624/0x77628——非本环
      // 入参 pt，查询期间新调度可改点）→ +0xa10 重挂写=含点结果（0x77634 strb w0
      // ——含点置 1 为追赶 perform 块占在飞位，不含点清 0）→ 解锁 → retain →
      // w20 门=含点结果（0x77630 mov x20,x0；0x77648 cbz w20 不含点不派发——
      // 批次 7 [I]「本环仍持在飞位 _probeScheduled!=0」承载作废）→
      // dispatch_after(100ms=0x5f5e100, QOS 0x11 全局队列, 简单 perform 块@0x77c44)。
      // 场景：新 schedule 因在飞位被本探针占用未派发 perform——无此块则无人续探。
      if (_probeEpochSlot == _interactionGeneration.load() &&  // [E] 0x775e8-0x775f8
          _interactionMonitorActive.load() != 0 &&             // [E] 0x775fc-0x77604
          _interactionPanelBoundsValid == 1) {                 // [E] 0x77608-0x77610
        const CGPoint slotPt = _probePoint;  // [E] 0x77624/0x77628 槽位点（最新调度点）
        const bool slotContains =
            CGRectContainsPoint(_interactionPanelBounds, slotPt);  // [E] 0x7762c
        _probeScheduled = slotContains ? 1 : 0;  // [E] 0x77634 +0xa10 重挂写（含点结果）
        probeCatchUpGo = slotContains;           // [E] w20 门载荷（0x77630 mov x20,x0）
      } else {
        _probeScheduled = 0;  // [E] 0x776ec 追赶门失败清在飞位
      }
      probeCatchUp = true;  // [E] 锁外走 0x77640-0x77700 尾（派发/纯返回）
    } else if (_interactionGeneration.load() == epochSlot &&
               _interactionMonitorActive.load() != 0 &&
               _interactionPanelBoundsValid == 1 &&
               CGRectContainsPoint(_interactionPanelBounds, pt)) {
      // [E] 0x774ac-0x774f0 主路径门族（gen/active/boundsValid/已发布面含入参 pt）
      // ——四门序保留（批次 8 复核：官方门失败走 0x776d8 清样本四槽+清 +0xa10，
      // 本实现保持批次 7 落地形态无操作直出——清样本差异登记 recheck7.md 限制 3）。
      uint32_t hitWid = (uint32_t)(packed & 0xffffffffull);        // [E] str w21→+0xa60
      uint32_t underWid = (uint32_t)(packed >> 32);                // [E] lsr→+0xa64
      _ownershipSampleHasHit = hitWid != 0 ? 1 : 0;                // [E] cset ne→+0xa48
      _ownershipSamplePoint = pt;                                  // [E] +0xa50/+0xa58
      _ownershipSampleHitWid = hitWid;
      _ownershipSampleUnderWid = underWid;
      _ownershipSampleGhostWid = bestWid;                          // [E] x20→+0xa68
      _ownershipSampleTimeNs = sampleTime;                         // [E] +0xa70
      _probeScheduled = 0;                                         // [E] 样本新鲜
    }
  }
  if (probeCatchUp) {
    // [E] 0x77640-0x776d4：解锁后 retain → w20 门（cbz）→ 派发/纯返回（0x77700）
    if (probeCatchUpGo) {  // [E] 0x77648 cbz w20（w20=0x7762c 含点结果）
      [self retain];
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)100000000LL),  // [E] 0x5f5e100
                     dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{      // [E] 0x77664 w0=0x11
        [self performInteractionOwnershipProbe];  // [E] block_invoke@0x77c44 简单块
        [self release];
      });
    }
    return;  // [E] 0x776d4 b 0x77700 / 0x776ec-0x77700
  }"""

# ---------------------------------------------------------------------------
# P6：R3 样本落库尾块（guarded schedule 形，block_invoke_2@0x77c4c）
# ---------------------------------------------------------------------------
P6_OLD = """  [self retain];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)250000000LL),  // [E] 0xee6b280=250ms
                 _probeQueue != nullptr ? _probeQueue
                                       : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    [self performInteractionOwnershipProbe];  // [E] block_invoke：重探环
    [self release];
  });
}
"""
P6_NEW = """  // [E] 0x7752c-0x775a0（批次 lambda-blocks 改写真 block）：样本落库后栈块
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
                   _probeQueue != nullptr ? _probeQueue  // [I] 官方 +0xf0 专属队列；本仓沿用
                                       : dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
      bool probeGo = false;
      {
        std::lock_guard<std::mutex> g(probeCtl->_interactionMutex);  // [E] 0x77c6c lock(+0x118)
        probeGo = probeCtl->_probeSerial == probeSerial2 &&          // [E] 0x77c74
                  probeCtl->_interactionGeneration.load() == probeGen2 &&  // [E] 0x77c88
                  probeCtl->_interactionMonitorActive.load() != 0 &&       // [E] 0x77c98
                  probeCtl->_interactionPanelBoundsValid == 1 &&           // [E] 0x77ca8
                  CGRectContainsPoint(probeCtl->_interactionPanelBounds, probePt2);  // 0x77cc8
      }
      if (probeGo)
        [probeCtl scheduleInteractionOwnershipProbeAtPoint:probePt2
                                                 generation:probeGen2];  // [E] 0x77d00 尾调
    });
  }
}
"""

# ---------------------------------------------------------------------------
# P7：R4 ImageHasVisiblePixels 复刻（插 @implementation 前，文件作用域静态函数）
# ---------------------------------------------------------------------------
P7_OLD = """@implementation DroraPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
"""
P7_NEW = """// [S] objc 弱引用运行时族原型（objc/runtime.h；MRR 下 __weak 声明被 clang 禁用，
// adaptSourceRectModeFromFrame 刷新块以 malloc 弱单元手工承载——见该方法注释）
extern "C" {
id objc_initWeak(id *object, id value);
id objc_loadWeakRetained(id *object);
void objc_destroyWeak(id *object);
}
// [E] ImageHasVisiblePixels（0x74664 反汇编逐条；批次 lambda-blocks 复刻——官方
// verified 完成块 0x82cac 的帧有效门）：nil/零尺寸 → 0；宽高各截断 32（csel lo：
// min(w,0x20)——0x746d0/0x746dc）→ DeviceRGB 位图（PremultipliedLast|ByteOrder32Big；
// 栈缓冲 0x1000=32*32*4 0x746e4）→ kCGBlendModeCopy(0x11) 绘制（大帧降采样）→
// 逐字节扫描（偏移 3 步长 4——RGBA alpha 字节）>0xf(15) 即真（ccmp 早退族
// 0x74768-0x7477c）。ctx 失败 → 假（0x747b8 族）。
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

@implementation DroraPipController
@synthesize panel = _panel, imageView = _imageView, closeButton = _closeButton,
"""

# ---------------------------------------------------------------------------
# P8：R4 完成回调门 + 成功路径 adapt 接线
# ---------------------------------------------------------------------------
P8_OLD = """            if (!identityOk) {
              [self noteDisplayLinkIdentityFailureForGeneration:gen];  // 3 连败同族 [I]
            } else if (image == nullptr) {
              (void)error;
              [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
            } else {
"""
P8_NEW = """            if (!identityOk) {
              [self noteDisplayLinkIdentityFailureForGeneration:gen];  // 3 连败同族 [I]
            } else if (image == nullptr || error != nil ||
                       !ImageHasVisiblePixels(image)) {
              // [E] 0x82ca4/0x82cac（批次 lambda-blocks 对齐）：error 非空（cbnz
              // x22）或全透明帧（ImageHasVisiblePixels=0）同走帧失败路径；
              // 像素门=32px 截断位图逐 alpha 字节>0xf（0x74664 复刻，见上方）
              [self noteDisplayLinkFrameFailureForGeneration:gen immediate:NO];
            } else {
              // [E] 0x82cb4-0x82cd8（批次 lambda-blocks 接线）：真帧序=
              // noteDisplayLinkFrameSuccess → adaptSourceRectModeFromFrame:
              // generation:（回调线程位——重扫描不占主）→ enqueue（下方主队列块
              // PipEnqueueImageOnMain 承载）。adapt 此前无调用点（旧稿悬空方法）
              [self noteDisplayLinkFrameSuccess];
              [self adaptSourceRectModeFromFrame:image generation:gen];
"""

PATCHES = [
    ("P1-adaptSourceRect-ivars-atomic", P1_OLD, P1_NEW),
    ("P2-adaptSourceRect-init-zero", P2_OLD, P2_NEW),
    ("P3-activateTargetForDoubleClick-block", P3_OLD, P3_NEW),
    ("P4-adaptSourceRectModeFromFrame-rewrite", P4_OLD, P4_NEW),
    ("P5-probe-superseded-catchup-block", P5_OLD, P5_NEW),
    ("P6-probe-resample-guarded-schedule-block", P6_OLD, P6_NEW),
    ("P7-ImageHasVisiblePixels-insert", P7_OLD, P7_NEW),
    ("P8-completion-handler-gate-adapt-wiring", P8_OLD, P8_NEW),
]


def main() -> int:
    src = TARGET.read_text(encoding="utf-8")
    out = src
    for name, old, new in PATCHES:
        n = out.count(old)
        if n != 1:
            print(f"[lambda-blocks] {name}: 锚命中 {n} 次（应为 1）", file=sys.stderr)
            die(name)
        out = out.replace(old, new, 1)
    # 结构自检：新形态关键标记必须恰好出现
    checks = {
        "adapt 弱引用块": out.count("objc_initWeak(weakCell, self)"),
        "activate 异步块": out.count("runningApplicationWithProcessIdentifier:pid]"),
        "probe 尾块调度调用": out.count(
            "scheduleInteractionOwnershipProbeAtPoint:probePt2"),
        "ImageHasVisiblePixels 定义+调用": out.count("ImageHasVisiblePixels"),
        "adapt 调用点": out.count("adaptSourceRectModeFromFrame:image generation:gen"),
    }
    for k, v in checks.items():
        if v < 1:
            print(f"[lambda-blocks] 自检失败: {k} 计数 {v}", file=sys.stderr)
            die(k)
    if out == src:
        die("no-op")
    TARGET.write_text(out, encoding="utf-8")
    print(
        f"[lambda-blocks] applied {len(PATCHES)}/{len(PATCHES)} patches -> {TARGET}"
        f"（{len(out.splitlines())} 行，原 {len(src.splitlines())} 行）"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
