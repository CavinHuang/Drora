# 批次 12 · C3 SCStream 常驻流域 —— B1「域架构差 4 项」消化（tick 常驻流全链重建）

- 域：SCStream 常驻流（B1 §二 #3 `startWithVerifiedWindow:…` 族 `_invoke/_2/_3/_4` 4 体
  「域架构裁定维持」——本批按官方重建常驻路径，B1 判定的「我方 SCScreenshotManager 单发
  等价承载」升级为官方 tick 常驻形态）
- 补丁：`batches/c3-sckstream-batch12.py`（18 锚 anchor replace+`--check`，TARGET=argv[1]，
  失败整体退出非零不落盘——写盘仅在 18 锚全中后一次完成；二次应用 exit 2 零部分落盘实证）
- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B，sha256 befbf878…cc93f，只读取证）
- 我方基线：repo 生成器 md5 `ec6b9db36ed56592f7a6993ef1c8e24d`（B1 后；本批 repo 生成器
  未动——演练于沙箱，交付仅补丁+本 md 两文件）
- 沙箱：`/tmp/batch12-c3/packages/zcode-cua-helper/native/reverse`（同构拷贝 + node-addon-api
  于 /tmp/batch12-c3/node_modules/；node 24.14.0 + 仓 node-gyp）
- 证据四级：[S] 反汇编逐字（/tmp/batch12-c3/official-disasm.txt 151,131 行全量 + ivar 偏移
  表逐值读出）/ [E] 本批实跑（构建/probe/真窗 smoke）/ [I] 按证据族推断 / [T] 消费契约

## 一、B1「域架构差 4 项」甄别定谳

B1 §二 #3 所指 4 体 = `-[ZcPipController startWithVerifiedWindow:windowId:expectedPid:
expectedBundleId:width:height:]` 的 `_block_invoke`（0x82248 tick 体）/`_block_invoke_2`
（0x82a8c 几何同步）/`_block_invoke_3`（0x82bf4 截帧完成体）/`_block_invoke_4`（0x82d8c
第 10 连败刷新体）。本批全家族解码（含 B1 归为克隆的 .173/.175/.176/.177——实测各有独立
语义，非纯克隆）：

| 块 | 地址 | 语义（[S] 逐段） |
| --- | --- | --- |
| `_invoke` | 0x82248 | **常驻流 tick 体**（200ms 定时器事件处理器，全链见 §二） |
| `.173` | 0x82894 | 身份 3 连败主队列停面块（epoch 守卫+复核仍失配→`verified identity invalid; stopping`） |
| `.175` | 0x829c0 | 几何探针体（UTILITY 全局队列 `CopyLiveWindowSizeForIdentity`） |
| `_2` | 0x82a8c | 几何同步主队列块（acceptsGeneration+verified→`syncVerifiedGeometryToSourceBounds:`） |
| `.176` | 0x82afc | 19 拍墨停刷新块（主队列 refreshVerifiedCaptureSource） |
| `_2.177` | 0x82b58 | 预算耗尽停面块（主队列：预算仍>=8→`verified capture budget exhausted; stopping`+stop+移除） |
| `_3` | 0x82bf4 | **截帧完成体**（预算/outstanding 回落+新鲜度门+像素门+adapt+enqueue 直调） |
| `_4` | 0x82d8c | 第 10 连败刷新块（主队列 refreshVerifiedCaptureSource） |

**常驻流形态定谳**：官方「SCStream 常驻流」非持久 SCStream 订阅，而是
`dispatch_source_timer(interval 0x0BEBC200=200ms, leeway 0x989680=10ms)` 挂在
**per-controller 串行帧队列**（ivar +0xd8 `_sampleQueue`，init 0x7326c
`dispatch_queue_create("dev.zcode.cua-helper.pip-frames")`）上的常驻截帧环
（[S] 0x81fe8 `ldr x3,[x24,#0xd8]` 第 4 参；0x8201c-0x82028 立即数）——
每拍 `SCScreenshotManager captureImageWithFilter:configuration:completionHandler:`
单发取帧。B1 P2 注「本 timer=官方 SCStream 常驻流的替代承载（全局 UTILITY 队列）」
**勘正**：官方 timer 在串行帧队列（非全局队列）；B1 对齐的 0x823e0 `w0=0x11` 全局队列
用点实为 **.175 几何探针派发**（本批同点承载）。与 OneShot 域（DroraOneShotStreamOutput/
CaptureWindowImageViaSC，sck-frame-stream 批）**并存不悖**：OneShot=截图单帧域（napi
captureWindowImage 族），常驻 tick=PiP 面板帧域——本批不动 OneShot。

## 二、官方常驻流机制逐条定谳（[S] 偏移全部出自反汇编；ivar 偏移=官方
`_OBJC_IVAR_$ZcPipController.*` 符号处 4 字节值逐读）

关键 ivar 偏移表（读值实证）：+0x10 _generation、+0x18 _acceptingFrames、+0x19
_captureInFlight、+0x1c _captureInFlightTicks、+0x20 _outstandingCaptures、+0x24
_captureBackpressureShown、+0x28 _consecutiveCaptureFailures、+0x2c _hasPresentedFrame、
+0x30 _consecutiveIdentityFailures、+0x38 _identityFailureEpoch、+0x40 _captureSequence、
+0x48 _lastLegacyCaptureTimeNs、+0x50 _legacyCaptureInFlight、+0x58 _legacyCaptureStartedNs、
+0x60 _lastValidFrameTimeNs、+0x68 _lastCaptureAdmittedAtNs、+0x70 _visibilityEpoch、
+0x78 _geometryProbeTicks、+0x80 _pendingFrameMutex、+0xc0 _pendingFrameImage、+0xc8
_pendingFrameEpoch、+0xd0 _pendingPresentationIsHide、+0xd1 _framePresentationScheduled、
+0xd8 _sampleQueue、+0xe0 _verifiedTimer、+0xb50 _groupHidden、+0xb51 _taskCompleted。

### 1. 订阅生命周期（start 0x81cfc / stop 0x82de8）
- start：主线程断言 → macOS14 门（`___isPlatformVersionAtLeast(1,14)` cbz→NO）→ SCWindow
  身份链（owningApplication→windowID==wid→processID==pid→bundleIdentifier
  caseInsensitiveCompare→LivePidMatchesExpectedBundle）→ 身份七字段 →
  requestedWidth=max(w,0x168)/requestedHeight=max(h,0xF0) → **[scWindow frame] 等比宽高**
  （fw=max(w,16)/fh=max(h,10)、回退 360/240、scale=min、round、下限 1）→
  createPanelForVerifiedMode:YES → setVerifiedWindow → **refreshVerifiedCaptureSource**
  （失败→stop→NO）→ 复位族（+0x10 ldaddal 世代屏障；+0x18=1；+0x19/+0x1c/+0x24/+0x28/
  +0x2c/+0x30/+0x38/+0x40/+0x78 全清）→ setRunning:YES → timer 创建（+0xe0 槽，旧值
  release）→ set_event_handler（块捕获 {bundle copy strong, weak self, gen, pid}）→
  resume → `verified SCScreenshotManager timer started wid=%u pid=%d`（0xae49c）。
- stop：`stop` 日志 → +0x18=0 → +0x10++ → +0x19/+0x1c=0 → +0x50/+0x58/+0x60=0 →
  **+0x70++（呈现序屏障）** → +0x28/+0x30=0 → +0x38++/+0x40++（在途块作废）→
  setRunning:NO → stopInteractionMonitor → 屏参观察拆除 → **槽锁内清零（image 释放/
  epoch=0/isHide=0；+0xd1 不清——已调度块按 epoch==0 空跳）** → panel 置 nil+orderOut →
  displayLink 停 → **timer cancel+release（+0xe0）** → imageView 置 nil →
  releaseVerifiedCaptureResourcesOffMain → pump lease 释放。
- 我方旧稿差：timer 在全局 UTILITY 队列、500ms [I] 周期、无身份链/等比宽高/refresh 门/
  复位族/世代屏障/槽清零——本批全量对齐（200ms/10ms [S]）。

### 2. tick 准入门链（0x82248-0x825f0）
弱载（loadWeakRetained）→ acceptsGeneration → isPanelDragActive→signpost
`pip.capture.skipped.drag` → +0xb50 groupHidden 门 → +0xb51 taskCompleted 门 →
**非 lead 1s 节流**（全局栈 front 判定 + +0x68 admitted 1s 窗口）→ 每拍
LivePidMatchesExpectedBundle：成功=+0x30 清零+**+0x38 epoch++**（官方 tick 内联，不走
noteDisplayLinkIdentitySuccess）；失败=+0x40 sequence++（在途回调作废）+0x19/+0x1c 清
+计数++（**旧值 2=第 3 连败**→requestHide→主队列 .173 块：epoch 守卫+计数>=3+复核仍
失配→`verified identity invalid; stopping wid=%u pid=%d failures=%d`（0xae401，
failures=3 常量捕获）+stop+PipStackRemove）→本拍不截帧。

### 3. 帧缓冲与背压（0x82460-0x8276c 准入 + 0x82bf4 完成回落）
- 准入：+0x19 swap(1) 抢占；在飞停滞→+0x1c ticks++→**2s 陈旧遮蔽**（+0x60
  lastValidFrameTimeNs，0x77359400）requestHide→**19 拍墨停**（+0x40++/+0x19 清/
  requestHide/主队列 .176 刷新块）。
- 全局预算：0xbc680 int32——准入 CAS +1（>7 熔断，重试环 0x8261c-0x82634）；耗尽→
  +0x19 清+**+0x24 _captureBackpressureShown swap(1) once 门**（旧位置位即跳）→
  requestHide→主队列 .177 块（预算实时值>=8→`verified capture budget exhausted; stopping
  wid=%u pending=%d`（0xae43f，pending=停面时实时读数）+stop+PipStackRemove）。
- 完成回落（_3 0x82bf4）：预算 -1（旧值<=0 钳 0）→ +0x20 outstanding -1（**旧值<=8 清
  背压字节**）→ **+0x40 sequence 新鲜度门**（墨停/身份失败后到的陈旧回调整帧弃置）→
  +0x19/+0x1c 清 → acceptsGeneration → error==nil 且 ImageHasVisiblePixels →
  noteDisplayLinkFrameSuccess+adaptSourceRectModeFromFrame+**enqueueImageForPresentation
  直调（完成线程——官方 enqueue 线程安全）**；失败→noteFailure(immediate:NO)+**第 10
  连败**（==0xa）→主队列 _4 刷新块。
- 源缺失（filter/cfg nil，0x8277c）：预算 -1 钳 0+inFlight 清（不派发）。
- **几何探针**（0x823a8-0x8245c）：+0x78 计数 3 拍一次（旧值>=2 清零）→全局 0xbc676
  CAS 0→1 单飞→UTILITY 全局队列 .175：`CopyLiveWindowSizeForIdentity(wid,pid,&size,&rect)`
  （0x744cc 逐条：wid/pid 门→CGWindowListCopyWindowInfo(0x8,wid) 单窗→OwnerPID/Number
  双验→Bounds dictionary→w>0 h>0）→探针标志清→主队列 _2：acceptsGeneration+verified→
  `syncVerifiedGeometryToSourceBounds:`。
- 我方旧稿差：per-controller `_pendingVerifiedCaptures>2`（阈值 2 [I]）+`_verifiedStopping`
  once 门+完成回落在**主队列**（无泵宿主死信→预算只增不减→**pending=3 伪熔断**——本批
  实跑实证基线在真帧环境 ~0s 即伪停 timer，官方全局 8 上限+完成线程回落无此病）；
  无 in-flight/ticks/墨停/背压字节/几何探针/sequence 新鲜度门。

### 4. 暂停恢复（单槽 epoch 呈现序——hide 与新帧共槽）
- `enqueueImageForPresentation:`（0x80510）：+0x70 fetch-add 序号→CGImageRetain→锁内
  （+0x80）重读 +0x70==序号 且 **+0xc8 槽 epoch<=序号** 才入槽（旧帧释放、槽 epoch=序号、
  **+0xd0 isHide=0**）→尾调 schedule。**无 presentedSerial 簿记**（呈现块取槽即清零槽
  epoch）。
- `requestHideForGeneration:`（0x80970）：同序号分配→锁内同门→置槽 {image=0, epoch=序号,
  **isHide=1}→释放旧帧→尾调 schedule。**不写 +0xb50/+0xb51 门字节**（旧稿
  `_hideRequested.store(1)`+直调 hide=双形态差勘正；门字节专属 freeze/badge 族）。
- `schedulePendingPresentationForGeneration:`（0x805ec）：+0xd1 swap(1) 合并门→主队列块：
  锁内**无条件取槽三元组** {image,epoch,isHide} 并清零（+0xd1 锁内清）→epoch==0 空跳→
  signpost `pip.frame.present` interval→acceptsGeneration→ldapr +0x70==epoch→**isHide 分支
  →hideCaptureUntilNextFrame**（B1 移交 #4 勘正：0x8076c-0x80774 非「already-presented」
  而是**待呈现遮蔽分支**；+0xd0 写点=enqueue(0)/requestHide(1)/呈现块(清)，非
  presentFrame 外部写）→图像分支 **verified&&!identityVerified&&verifiedWindow==nil
  拆除竞态门**（0x80780-0x807b4）→present（官方块内 NSImage 包裹+presentFrame:(id)
  薄体 setImage+首帧 invalidateShadow/startInteractionMonitor；本仓保持 b1 P8 所有权契约
  的 presentFrame:(CGImageRef) 载体——EH @try/@finally 形态原样保留，EH 符号面复验一致）。
- `hideCaptureUntilNextFrame`（0x80a20 全量体）：主线程门→imageView setImage:nil→+0x2c
  清→+0x108 epoch++→+0x104/+0x114 清→互斥段（非拖拽 +0x578 清、+0x5e0 面板界清、
  invalidateSyntheticPointerDownReservationLocked、+0xb40/+0xb30 拖拽增量清）→
  PipStackSetPublishedBounds(zero,false)→panel ignoresMouseEvents+**orderOut:0**
  （下一帧 present 复显）。旧稿=「setHidden:YES 遮蔽」2 行近似——勘正为官方全量体。

## 三、补丁内容（18 锚，全部生成器源码段）

| 锚 | 内容 |
| --- | --- |
| P1 | 全局族 `g_pipVerifiedPendingBudget`(0xbc680)/`g_pipGeometryProbeInFlight`(0xbc676) |
| P2/P2b | ivar 族：旧 3 近似字段→官方 8 常驻流 ivar（acceptingFrames/verifiedCaptureInFlight/ captureInFlightTicks/outstandingCaptures/captureBackpressureShown/captureSequence/lastCaptureAdmittedAtNs/geometryProbeTicks）+ 槽字段语义对齐（_pendingImageSerial→_pendingFrameEpoch 载体、_pendingImagePresented→_pendingPresentationIsHide、_presentedImageSerial 删除） |
| P3a/P3b | init 复位族/槽族对齐 |
| P3c | `PipCopyLiveWindowSizeForIdentity`（0x744cc 逐条，前置 @implementation） |
| P4/P4b/P4c | 声明面（startVerifiedPersistentStream 替换三旧声明；noteVerifiedCaptureDrained 声明+定义删除） |
| P5 | presentFrame 移除门字节复位（官方 0x80c2c 无写——防 present 解冻 task-completed 面板） |
| P6 | requestHideForGeneration 单槽 epoch 序 + hideCaptureUntilNextFrame 官方全量体 |
| P7 | enqueue 门对齐（acquire 重读+槽 epoch 门）+ schedule 块无条件取槽/isHide 分支/拆除竞态门（@try/@finally 保留） |
| P8 | **常驻流核心**（startVerifiedPersistentStream）：refresh 门+复位族+世代屏障+timer 200ms/10ms on _pipFramesQueue+tick 全链（弱单元块承载——objc_initWeak/loadWeakRetained/destroyWeak 与官方块 copy/destroy helper 同运行时族；各派发块弱单元在 tick 位建立，块仅捕获 cell 指针=官方 weak-only 形）+完成块官方体 |
| P9 | startVerifiedScreenshotPipeline 改派官方核心（失败→既有 identity 回退承载） |
| P10 | startWithVerifiedWindow 官方全量体（macOS14 门/身份链/360·240 下限/frame 等比宽高/refresh 门） |
| P11/P11b | stop 对齐（+0x70 屏障+槽三元组清零；verified 域复位族 +0x18=0/+0x38++/+0x40++ 等） |

## 四、验证记录（全部本会话实跑）

| 步骤 | 命令/方法 | 结果 |
| --- | --- | --- |
| 补丁演练 | `python3 batches/c3-sckstream-batch12.py <sandbox>/generate-mac-rebuilt.py` | **18/18 锚命中**；pristine 副本重放 `cmp` **逐字节一致**；二次应用 exit 2 零部分落盘（写盘仅全中后一次） |
| 锚校验 | `--check` 对 repo 生成器 | 18 锚全 applicable；repo 生成器 md5 `ec6b9db3…` 全程未动 |
| 重生成 | `python3 generate-mac-rebuilt.py`（沙箱） | **136 exports / 136 implemented** |
| 编译 | node-gyp configure + `make Release/ax_native_mac_rebuilt.node` | **0 error**；15 告警=既有族（unused-function 等）零新增；产物 **866,904B**（repo 基线 832,136B） |
| 导出面 | node require 双产物键集比对 | 136/136 逐键一致 |
| 符号面 | `nm -p` | 域方法/块族在位：`startVerifiedPersistentStream`+9 块体（_invoke/_2/_3/_4+.NNN）、`startWithVerifiedWindow:…` 全量体、`requestHideForGeneration:`/`hideCaptureUntilNextFrame`/`enqueueImageForPresentation:`/`schedulePendingPresentationForGeneration:`+块；`PipCopyLiveWindowSizeForIdentity` 内联（单调用点） |
| EH 符号面 | `nm -up` 双侧 | 逐项一致：`___gxx_personality_v0`+`___cxa_begin_catch`+`__ZSt9terminatev`+`objc_begin/end_catch`+`objc_exception_rethrow`+`___clang_call_terminate`（b1 P8 形态保持） |
| QOS 面 | `otool -tV` 逐用点立即数 | 我方 8 处=7×0x11+1×0x19 全非零（计数与 B1 后持平：timer 全局队列移除+几何探针 0x823e0 同点新增；官方 7 处=6×0x11+1×0x19） |
| probe 行为门 | `node probe-matrix-v2.mjs <addon> <out> 650`（Finder 650 活靶；reb×5+off×5 两窗口） | 623 叶；官方自差=captureApp 采样/elementAtPoint(400,300) 环境噪音族；**共漂移校正后净新增差异 0**（首轮 623 稳定叶直接 0 差；二轮 5 叶经 off-4/5 同窗复跑定谳=纯环境漂移——同 B1 先例） |
| 双 addon 同载 | 官方+自建同 require | 136/136；pipIsRunning/StackCount/IsDismissed/IsInteractionReady/ghostState/screenCaptureStatus 形态一致；pipStart/pipStartVerified("x") 同 false |
| **真窗常驻流 smoke** | `pipStartVerifiedAsync(Finder wid 286, pid 650, com.apple.finder, 360,240)`（ZCODE_CUA_PIP_DEBUG=1，本机有屏录 TCC——**真帧面实跑**） | `verified resolve callback/result/worker complete`→`NSPanel created hidden mode=verified`→**`verified capture source refreshed`（refresh 门本批接通）→`verified SCScreenshotManager timer started wid=286 pid=650`→每 200ms 真帧：`pip sourceRect mode flip -> global/none (fill=1.00x0.71)`×3（adapt 在完成线程实测跑通）**；4.5s 面板存活（预算正常回落无伪熔断——对比 repo 基线同环境 **~0s 即 `verified capture budget exhausted; stopping wid=286 pending=3` 伪停**：旧稿回落计数在主队列死信路径=不可达，本批完成线程回落=官方形修复）；pipStop 干净拆栈 `PiP completion tore down a mirror that never presented a frame`（无泵宿主呈现死信=官方 node 形态）；进程存活零崩溃 |
| 安全铁律 | 全程 | 未真实注入、未碰剪贴板、repo 生成器未触碰（两交付文件外零写）；smoke 仅对本机自有 Finder 窗只读截帧（与历批 probe 同面） |

## 五、[I] 登记与已知分歧（如实）

1. **真机域清单**（node 探针可达、行为已实测；以下为形态级 [I]/遗留）：
   - 主队列派发族（.173/.176/.177/_4/几何同步 _2/schedule 呈现块）在无泵宿主=死信
     （官方 node 形态同构——官方面板同样不自停、不呈现）；pumped 宿主（Electron helper）
     端到端 [I]。
   - `hideCaptureUntilNextFrame` 的 orderOut 后复显路径（promotion orderFrontRegardless
     0x75688 族/pump 域）未端到端 [I]。
   - 19 拍墨停/2s 陈旧遮蔽/第 10 连败刷新/身份 3 连败停面/预算 8 熔断——常量与结构 [S]，
     触发场景需 TCC 停滞/身份翻转编排，端到端 [I]（预算回落路径已经真帧 smoke 反证伪熔断）。
   - 弱单元块（malloc cell）在死信主队列块中的滞留=官方块被主队列持有同形（分配器不同）
     [I]。
2. **预存分歧（非本批引入，如实登记）**：官方 `pipStartVerifiedAsync(真 wid…)` 在本机
   返回 **false 且零日志**（3 复跑），repo 基线与本批均 **true**（resolve→start 全链跑通）。
   差异位于 VerifiedPipStartWorker/OnOK 前置门域（PipStartPanel 注释登记的 0x91710 未解
   前置门），基线（本批前 repo 产物）行为与本批一致——移交 worker 域复核，不属 C3。
3. **承载形态差（有意保留）**：presentFrame:(CGImageRef) 肥体（泵/分布式通知/signpost/
   门复位——P5 已移除门复位）vs 官方 presentFrame:(id) 薄体（setImage+首帧两动作）——
   b1 P8 所有权契约与无泵宿主适配，A2 移交项继续有效；块内 NSImage 包裹点差异同源。
4. timer 事件块强捕获 bundle copy（官方同 strong 捕获）；弱 self 以 malloc 弱单元承载
   （MRC 禁 __weak 局部——clang 诊断实证，批次 7 先例）。
5. `startWithVerifiedWindow:` 在本仓无调用方（入口经 startOnUI→startVerifiedScreenshotPipeline
   →startVerifiedPersistentStream 分流承载——面板创建在 PipStartPanel 流前置）；方法体按
   官方全量维护（形态 parity），运行链等价位 [I]。
6. 官方 stop 尾部屏参观察拆除（+0xb29 NSNotificationCenter 族）与 pump lease（+0xb2a）
   细节未逐条（A4/A2 域既有承载），本批只对齐 verified 域复位与槽/timer 释放面。

## 六、移交登记

1. **B1 移交 #4 关闭（勘正）**：「already-presented→hideCaptureUntilNextFrame 分支」
   实为**单槽 isHide 待呈现遮蔽分支**（0x8076c-0x80774），+0xd0 写点三方
   （enqueue 0/requestHide 1/呈现块清）本批落地；presentFrame: 异常早退槽引用泄漏项
   （A2）仍开放（本批块取槽改为接管式——槽引用移交块，泄漏面随官方形收敛，A2 复核）。
2. **QOS 计数差**（8 vs 7）维持 B1 登记：多出的 1 个 0x11 为他域既有站点，本批净计数
   不变（timer 队列勘正为串行帧队列——B1 P2 注释中「替代承载=全局队列」表述作废）。
