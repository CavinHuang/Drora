# PiP 委托与测试钩子域对照清单（批次 pip-test-hooks，2026-11-20）

官方=~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node（1,088,928B）；
自建=批次 4 后 8007 行生成器 + 本批 12 点补丁（batches/pip-test-hooks.py，P0-P8）。
取证手段=otool -tV 反汇编逐条 / otool -oV ObjC 元数据 / nm -p 符号面 / python3 字节扫描 /
双 addon node 直调探针（垃圾参安全；真读链 pid 705）。**全程无 CGEventPost、无真实截屏、
渲染仅自建纯色测试图、官方目录与剪贴板零触碰、演练仅 /tmp/pip-test-hooks-rehearsal 副本。**

## 一、交付面与证据

### A. NSWindowDelegate 事件族（生成器 P5 替换旧四事件）

官方证据：类协议表 `__OBJC_CLASS_PROTOCOLS_$_ZcPipController` 仅 **NSWindowDelegate** 一项
（count=1，otool -oV）；INSTANCE_METHODS 116 项中事件四方法地址如下。

| 方法 | 官方地址 | 断言行号 | 官方体（[E] 反汇编逐条） | 本仓对齐 |
| --- | --- | --- | --- | --- |
| windowDidMove: | 0x80f8c | 0x142a=5162 | isMainThread 断言 → `[[n object]==[self panel]]` 指针比对 → `refreshInteractionGeometryCancelGesture:NO`（0x80ff8 w2=0）——**无** published bounds 写 | ✅ 替换（旧实现多写 PipStackSetPublishedBounds——已删） |
| windowDidResize: | 0x810dc | 0x1433=5171 | 同上门 + w2=1 | ✅ 替换（旧实现 layoutCloseButton+bounds——已删） |
| windowDidChangeScreen: | 0x80ddc | —（0xae0cc） | object==panel → gesture:NO；verified 链：`verified && !identityVerifiedWindowIdCapture && verifiedWindow!=nil && acceptsGeneration:currentGeneration` → `refreshVerifiedCaptureSource`（0x80eac） | ✅ |
| screenParametersDidChange: | 0x8122c | — | **无** object 比对：`panel!=nil && running` 门 → gesture:YES + 同 verified 链 | ✅ |
| windowWillClose: | **不存在** | — | nm 116 方法+INSTANCE_METHODS 均无；仅选择子字符串 0xa87de 在池（协议签名表来源） | ⛔ ask 所列 windowWillClose 与二进制矛盾——按证据实现四事件（见"限制"1） |

`refreshInteractionGeometryCancelGesture:`（[S] 0x9028，断言行 0xbe9=3049）[E] 结构：
isMainThread → `_interactionVisible`(+0x104 ldarb) 门 → panel 非空 →
`_interactionGeometryUpdating`(+0x114) 门 → ldar gen(+0xf8)/pwid(+0x110) →
`beginInteractionGeometryUpdateCancelGesture:`(flag 直传) →
`finishInteractionGeometryUpdateForWindowId:` bit0==0 → `failInteractionMonitorForGeneration:`（尾调用）。
依赖 begin/finish（0x7896c/0x78ad0）属 **A-M 对方域** 103 方法缺口 → 本域调用安全最小桩
（begin 空体/finish 恒 YES——不触发 fail 分支），对方域批次落地时整段替换（生成器内已留锚注释）。
`refreshVerifiedCaptureSource`（0x7e824，~970B）属 verified 捕获域缺口 → 同样最小桩+锚。

### B. simulate* 六钩子 + 交互测试面板（生成器 P5）

全部 [E] 反汇编逐条复刻；**事件只建不发**（CGEventCreateMouseEvent+字段标注+
handleInteractionEventType 内部分发，零 CGEventPost）：

| 方法 | 地址 | 断言行 | 关键常量/结构 |
| --- | --- | --- | --- |
| simulateUserInputDisableReleaseRace | 0x7d0e4 | 0x10fd=4349 | ready 门；boundsValid(+0x600)==1 && tap(+0x158)；mid=+0x5e0 中心；ldar pwid(+0x110)；prepare>0；down/up 事件 field91=pwid/41=getpid/42=serial；r1==NULL（认领）→tap 禁用+handle(-1,nil)+handle(2,up)；返回 `r1!=0 ‖ gen(+0xf8) 变化` |
| simulateSyntheticReservationInterleaving | 0x7d3e4 | 0x1138=4408 | 五事件交错（foreign down/up pid=0；synth down/drag(6)/up pid=self+token）；每次 handle 后 dragging(+0x168)&&token(+0x598) 观测；末次 !dragging→(token==0)；返回 bic/and 链（r5==0 且无任何透传/预约 且 finalHeld） |
| simulateForeignContinuationPassThrough | 0x7d8c4 | 0x1199=4505 | 三事件（down/up pid=**41001**[0xa029]；dragged pid=**41002**[0xa02a]+userData=**987654321**[0x3ade68b1]）；返回 `r1==NULL && r2==dragged 指针同一 && r3==NULL` |
| simulatePersistentCaptureFailures | 0x7dbac | 0x11cb=4555 | running 门；count(+0x28) 清零（stlr）；**30×** noteDisplayLinkFrameFailureForGeneration:immediate:YES；返回 `count>29` |
| simulateSyntheticAdmissionTimeoutFencing | 0x7de94 | 0x11db=4571 | QueueBlockerState（144B：cv@+0x40/stage@+0x70/魔数 **0x32AAABA7=850045863**+**0x3CB0B1BB=1018212795**）；dispatch_async(所有权队列^{stage=1;notify;usleep(**250000**)}）；cv 等 ≤**1s**(0x3b9aca00)；双 prepare 间隔 ≤**30000000ns**(0x1c9c37f)；dispatch_sync 排空；r1==−1&&r2==−1&&r3>0→w26 |
| simulateTimeoutDrainRecovery | 0x7e4e4 | 0x1224=4644 | serial=prepare；down(pid=self+token)/up(pid=0)；r1!=NULL→NO；否则 tap 禁用+handle(**-2**,nil)；w24=(draining?dragging:0)；r2=handle(1,up)；返回 `w24&&(!draining?!dragging:0)&&(r2==up)` |
| startInteractionTestPanelWidth:height: | 0x816e8 | 0x147a=5242 | 身份七字段清零；w>0?w:**320**(0x140)/h>0?h:**200**(0xc8)；createPanelForVerifiedMode:NO；generation=stlr 1；NSImage(w×h)+lockFocus+`colorWithCalibratedRed:0.08 green:0.12 blue:0.18 alpha:0.92`+setFill+NSRectFill+unlockFocus+presentFrame: |

CGEvent 字段号经 SDK 头核实（CGEventTypes.h）：41=kCGEventSourceUnixProcessID /
42=kCGEventSourceUserData / 91=kCGMouseEventWindowUnderMousePointer。

`prepareSyntheticPointerDownAtPoint:`（真实注入握手）=本仓安全边界禁做（批次 4 既定裁决）→
`PipSyntheticReservationSerial` 恒 0=官方 prepare≤0 同路径（钩子返回 NO）——[I] 登记。
dragging/token/draining/reservation/sample ivar 族（官方 +0x168/+0x598/+0x169/+0xa78 族）本仓无
→ [I] 结构位映射（false/0/true），死分支保留。

### C. ZCodeOneShotStreamOutput 委托类（生成器 P6 → DroraOneShotStreamOutput）

官方元数据 [S]（otool -oV）：NSObject 子类；INSTANCE_METHODS **7** 项；ivar 2 项
（_frameHandler@+8/_errorHandler@+16，类型 @?，atomic+copy）；协议 2 项（SCStreamOutput +
initWithFilter:…delegate: 以本实例充 delegate [E] 0x3fa14）。七方法 [E]：

| 方法 | 地址 | 体 |
| --- | --- | --- |
| stream:didOutputSampleBuffer:ofType: | 0x13e8 | `cbz x4`→ofType==0（screen）才处理；frameHandler block 非空→block(sampleBuffer) |
| stream:didStopWithError: | 0x1450 | retain(error)→errorHandler block 非空→block(error) |
| frameHandler / errorHandler | 0x14e4/0x14f8 | objc_getProperty（atomic，偏移 8/16） |
| setFrameHandler: / setErrorHandler: | 0x14f0/0x1504 | objc_setProperty_atomic_copy |
| .cxx_destruct | 0x150c | storeStrong nil（先 errorHandler@+0x10 后 frameHandler@+0x8） |

**创建路径取证（本批新增，推翻"未取证"记录）**：CaptureWindowImageViaSC（0x3f9ec class
ref）——SCStreamConfiguration setWidth/Height(aspect-fit)/setPixelFormat:**'ARGB'**(0x42475241)/
setQueueDepth:**1** → `[[本类 alloc] init]` → `[[SCStream alloc] initWithFilter:configuration:
delegate:本实例]` → setFrameHandler:/setErrorHandler: 栈块 →
dispatch_queue_create(**"dev.zcode.cua-helper.window-capture-sample"**) → addStreamOutput:type:0 →
startCaptureWithCompletionHandler:。该函数属 verified 窗口捕获域缺口——本类保留为**已复刻
死代码**（无实例化路径），捕获域批次落地即活。

### D. NAPI 八钩子（生成器 P7+P8）

**注册门** [E]：RegisterPip(0x8dbcc) 在 15 个基线 pip* 后 `getenv("ZCODE_CUA_LIVE_NATIVE")`
精确 =="1"（0x8e280 cmp '1' + 0x8e290 len==1）→ 注册 live 块 **15 名**；Init(0x41c8-0x42f8)
同门注册 **projectFrameContentForTest**（第 16 名）。基线导出面 136 不变。
官方探针实测：默认 136 键；env=1 → **152** 键（136+16）。

| 钩子 | 包装地址 | 体 [E] |
| --- | --- | --- |
| pipStartInteractionTestPanel | 0x88678+block 0x88734 | 三门（enabled[0xbc671]==1/dismissed[0xbc670]==0/测试会话位[0xbc672]&1）→serial ldadd 1[0xbcc6c0]→PipStopAllPanels(**"interaction test panel"** 0xae5c0)→ghost_ensure_nsapp→alloc init→startInteractionTestPanelWidth:**320** height:**200**→成功:PipStackPushFront+scheduleInteractionReadinessDeadline/失败:stop |
| pipSimulate*×6 | 0x8a1c0-0x8a9e8 同构 | PipRunOnMainSync^{lock→栈空?nil:retain(front)→unlock→!ctl‖!running→false→[ctl simulate*]→release}→napi boolean |
| projectFrameContentForTest | 0x15c0c+TestProjectionRect 0x43f1c+ComputeFrameContentProjection 0x40cf0+λ 0x4438 | 6 参纯几何：两矩形[4 数组]解析（IsArray/len==4/typeof number/有限）→info[2..4] typeof number→info[5] IsNumber→info[2]/[3] 有限+≥1+整数→outW/outH；Compute 门序=两矩形非 Null/空→scale 有限→**两维容差均对 scaleX**：|content.wh−frame.wh×scaleX|≤max(2, frame.wh×scaleX×**0.02**)→scaled=content×scaleY 非 Null/空/有限→inset((0,0,outW,outH),−1)⊇scaled→isect=Integral(scaled)∩(0,0,outW,outH)→pointer=(frame.xy+(isect.xy/scaleY−content.xy)×ratio, ratio×(isect.wh/scaleY))（ratio=frame.wh/content.wh）→Object{**"crop"**[0xab1d7], **"pointer"**[0xab1dc]} |

**官方行为矩阵对照（双 addon 同输入逐字节）**：projectFrameContentForTest **21/21 用例全同**
（垃圾参 6 例全 null + 一致几何 11 例 + 判别用例 4 例：viewport 宽高序=info[2]/[3]、
px/py 除数=scaleY、pw 含 ratioW×frame.w 依赖）；7 布尔钩子 false==false（无面板宿主形态）。

## 二、演练验证（本 ask 执行，/tmp/pip-test-hooks-rehearsal 独占副本）

1. `python3 batches/pip-test-hooks.py generate-mac-rebuilt.py` → **12 锚全中**。
2. `python3 generate-mac-rebuilt.py` → `136 exports, 136 implemented, 0 validators, 0 placeholders`
   （基线导出面不变）；`--verify` → 逐字节一致（472,472B）。
3. `node-gyp configure && make ax_native_mac_rebuilt`（node 24.14.0 / 仓库 node-gyp）→
   SOLINK 成功；告警 10=10 与未打补丁基线**完全一致**（另建 /tmp/pip-test-hooks-baseline
   空白对照实测），零新增。
4. 双 addon 探针（垃圾参/纯几何/只读真读链 pid 705）：
   - 默认 env 键集 **136=136 逐字相等**；钩子不可见 ✓
   - env=1 键集 144=136+本域 8（官方 152——差 8 名属 A-M/诊断域，见对接锚）✓
   - `node probe-matrix-v2.mjs <addon> out.json 705` 官方 vs 自建 → **0 叶差异**（全量行为矩阵）
   - 7 钩子 false==false；projectFrameContentForTest 21/21 同 ✓

## 三、遗留物

- 演练目录 /tmp/pip-test-hooks-rehearsal/（补丁副本/编译树）与 /tmp/pip-test-hooks-baseline/（空白告警基线）
- 探针脚本 /tmp/probe-pip-hooks-official.mjs、/tmp/probe-pfc-official.mjs、/tmp/probe-pfc2.mjs、/tmp/probe-dual-hooks.mjs
- 探针产物 /tmp/pm-official.json、/tmp/pm-rebuilt.json（probe-matrix-v2 双侧输出）

## 四、限制与未验证项（如实）

1. **windowWillClose: 官方不存在**——ask 域描述所列三事件之一与二进制证据矛盾（见上表）；
   本批按官方四事件实现，如需 windowWillClose: 行为须另行裁决。
2. **live 块其余 8 名未实现**（pipGetWindowBounds/pipSetLiveLegacyCaptureDelay/
   pipGetLiveLegacyCaptureDiagnostics/pipGetStackTargets/pipMoveInteractionTestPanelToPoint/
   pipSampleInteractionOwnershipAtPoint/pipVerifyInitialHitSurface/
   pipEvaluateDoubleClickActivation）——属 A-M/诊断域；env=1 键集 144 vs 官方 152。
3. **prepareSyntheticPointerDownAtPoint: 禁做**（真实注入握手）→ 六钩子中依赖握手的四方法
   （DisableReleaseRace/ReservationInterleaving/Fencing/DrainRecovery）恒走 prepare≤0 路径返回
   NO——与官方失败路径同构，成功路径（有 pumped 宿主+握手）不可达。官方探针同样全 false
   （无面板宿主），对照面一致。
4. **0xbc672 测试会话位语义部分未定**：官方另有 PipStartLegacy 写点（0x90878/0x908e4——对方
   域缺口）；本仓自锁存（首次成功后置位）→ 无 legacy PiP 会话的宿主首调恒 false（与官方
   探针一致）。
5. **A-M 依赖桩**：beginInteractionGeometryUpdateCancelGesture:/finish…ForWindowId: 与
   refreshVerifiedCaptureSource 为最小桩（调用安全返回）；A-M 域批次落地前，
   委托事件的可观测效果止步于 fail 分支不触发/verified 刷新空转。
6. **测试面板图像承载差异**：官方 presentFrame:(id) 直塞 NSImage（setImage:）；本仓
   presentFrame:(CGImageRef) 子集 → 以同色（0.08/0.12/0.18/0.92）CGBitmap 重建传递 [I]；
   calibrated 色彩空间 vs DeviceRGB 近似。
7. **DroraOneShotStreamOutput 为死代码**：创建方 CaptureWindowImageViaSC 属 verified 窗口捕获
   域缺口；块签名以 CGImageRef 代 CMSampleBufferRef（SCK 头不可用；无运行时差异面）。
8. **节点宿主不可达路径未做端到端**：交互测试面板/委托事件需 NSApp 泵宿主（Electron
   helper）；机制经编译+反汇编对齐，未做真实拖拽/换屏运行时验证（注入鼠标=安全边界外）。
9. **handleInteractionEventType 子集返回语义**：官方认领路径返回 NULL（0x79878）本仓
   listen-only 恒透传返回原事件——钩子布尔结果在无认领能力的子集内恒按"未认领"分支计算
   （与官方无 monitor 宿主形态一致）。
