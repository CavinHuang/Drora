# PiP 方法收零域 对照清单（批次 pip-methods-final · 2026-11-21）

官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（sha256 `a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d`，1,088,928B，
3.18.2 发行物——批次 5 复核定案）；
自建=演练产物 `/tmp/pip-methods-final/build/Release/ax_native_mac_rebuilt.node`
（765,592B；副本生成器 11949 行基线 + 本批 28 锚补丁）；
补丁脚本=`batches/pip-methods-final.py`（28 锚，对 11949 行基线全命中，失败非零退出打印锚名）；
取证手段=otool -tV 反汇编逐条 / capstone 5.0.7 补解 `.long` 原子指令（ldapr 族）/
nm -p 符号面 / python3 字节扫描与全二进制引用扫描 / 双 addon node 直调探针（垃圾参
安全；真读链=自建 1×1 测试图窗 `/tmp/pip-methods-final/testapp.app`，swiftc 编译，
1200s 自退，测毕已 kill）。**全程无 CGEventPost、无真实截屏、渲染仅自建 1×1 测试图、
官方目录与剪贴板零触碰、演练仅 /tmp/pip-methods-final 独占副本、真生成器未动。**
每行 [S]=官方二进制 strings/符号逐字；[E]=反汇编逐条或双 addon 探针实测；[I]=证据族推断。

## 一、ask ① 方法差集 3 → 0（nm 双测）

nm -p 剥类前缀 comm：官方 ZcPipController **116 法**（勘误于批次 7·micro-stray：原记
114 为漏计，勘正依据 batches/review-errata.md §6 命令本批复跑同得 116）vs 打补丁前自建
143 法——官方独有
恰 3：`init` / `moveInteractionTestPanelToPoint:` / `showTaskCompletionBadge`（无参）。
本批后自建 **146 法**，官方独有差集=**0**（见"演练验证"步骤 8 命令与输出）。
自建独有 30 法（146−116；init/showTaskCompletionBadge: 等带参/结构变体与 dealloc/startOnUI 等
内部件）为批次 4/5 已登记的自建结构差异，官方无对应面。

### A. `- (instancetype)init`（官方 0x731a8，唯一指定构造器）[S][E]

- 官方体：super init（0x731d4 `[[x0 super] init]`）→ nil 直回 → 全 ivar 清零
  （+0x10/+0x18/+0x19/+0x1c/+0x20/+0x24/+0x28/+0x2c/+0x30/+0x38/+0x40/+0x48/+0x50/
  +0x58/+0x60/+0x68/+0xb50/+0xb51/+0xb58/+0xb60/+0xb68/+0xb70/+0xb78 逐槽 str/stp/strb
  + CGPointZero/CGSizeZero/CGRectZero 字面量 0x73310-0x73330 + bzero 0x420 区）→
  **急建三串行队列**：`dev.zcode.cua-helper.pip-frames`→+0xd8（0x3264 字面量 0xacdad）、
  `dev.zcode.cua-helper.pip-input`→+0xe8（0x3290/0xacdcd）、
  `dev.zcode.cua-helper.pip-input-ownership`→+0xf0（0x32b0/0xacdec）。
- 调用点（官方）：PipStartLegacy block 0x908ac 与 PipStartInteractionTestPanel block
  0x887a4 的 `alloc init`——身份由 startLegacyWithWindowId:width:height: /
  startInteractionTestPanelWidth:height: 事后置位。
- 本仓承载：`init` 经自建 `initWithWindowId:…`（保留变体）全零入参取得等价零态，再建
  三队列（ivar `_pipFramesQueue/_pipInputQueue/_pipInputOwnershipQueue`，dealloc 释放）。
  [I] 本仓运行链未消费此三队列（pip-controller-runtime 批的惰性 pip-monitor 队列族在
  用）——官方 init 形态完整件保留。

### B. `- (void)showTaskCompletionBadge`（官方无参 0x75b0c；带参自建变体保留）[S][E]

- 官方体：主线程 NSAssert（0x75b64 NSAssertionHandler currentHandler +
  handleFailureInFunction:，函数名字符串 `-[ZcPipController showTaskCompletionBadge]`
  0xacfc7、行号 0x8c4=2244——本仓沿用代中止日志 [I]）→ 已有徽章（+0xb78 非空）→
  stlrb 1→+0xb51 → return；panel==nil（0x75bd4）/contentView==nil（0x75c24）→ 直返
  不置位；否则 stlrb 1→+0xb51 → `ZcPipCompletionBadgeView initWithFrame:` 内容视图
  中心 **52×52**（0x75c88/0x75c98 边=size×0.5−26、0x75ca0 边长立即数
  0x404a000000000000=52.0）→ 替换 +0xb78 → `addSubview:positioned:NSWindowAbove(1)
  relativeTo:nil`（0x75cf0）→ 尾调 PipLog（0xad01d 逐字 "PiP task completed badge
  shown; capture frozen"）。**不调 freezeCapture**（冻结由 +0xb51 位承载）。
- [I] 本仓 +0xb51 映射 `_captureHidden`（std::atomic），与 `_taskCompleted`（BOOL）
  双字段并写（官方单槽双语义）。

### C. `- (BOOL)moveInteractionTestPanelToPoint:(NSPoint)`（官方 0x7bd64）[S][E]

官方体逐条（capstone 补解 `.long`：0xf8bfc114 等=**ldapr** 获取语义，非失效写）：
isMainThread 断言（0x7c1d8 同族）→ isInteractionReady 门（0x7bdb0）→ panel 非空
（0x7bdc8）→ 全局栈含 self（0x7bdf0 vector 指针扫描；栈外→NO）→ ldapr 快照
gen(+0xf8)/epoch(+0x108)/pwid(+0x110) → pwid==0→NO → CGWindowListCopyWindowInfo
(0x8 IncludingWindow,pwid) **count==1**+kCGWindowBounds→rect（任一失败→NO）→
宽高>0（0x7bf38/0x7bf48）→ panel.screen?:mainScreen → CopyPipVisibleScreenSnapshot
（空→NO）→ 新原点=pt−尺寸×0.5 → ClampPipBoundsToVisibleScreens → stlrb 1→+0x114 →
锁内 +0x600=0 / invalidate 预约 / 样本六字段清 / 面板新原点=frame 原点+(clamp 后发布
原点−旧发布原点) → PipStackSetPublishedBounds(Null,false) → setFrameOrigin: → 锁内
复核 gen/epoch 不变且 +0x104 位在（失配→NO）→ 发布面 +0x5e0 族/+0x600=1/memcpy
0x400 快照/+0xa08 标记 → PipStackSetPublishedBounds(rect,true) → stlrb 0→+0x114 →
CGRectContainsPoint(新面,pt) 命中才 scheduleProbe（**官方 generation 槽传 x20=保留
panel 指针——编译器寄存器复用工件，照抄承载保证探针门不中** [E]）→ 恒 YES。
全部以现有 ivar/基建（_interactionPanelBounds 族/PipCopyVisibleScreenSnapshot/
ClampPipBoundsToVisibleScreensGlobal/PipStackSetPublishedBounds/invalidate 预约族）
逐条落地。

## 二、ask ② LIVE_NATIVE 8 钩子真接线（键集 152=152 不变；misc-review 恒值桩→官方真链）

基线复核：misc-review 批已把 8 键注册进 LIVE 门（152=152 双侧同），但为**恒值桩**；
本批双 addon 探针实测 5 处深形态 DIFF 并以反汇编收零：

| 钩子 | 官方证据 | 基线 DIFF（探针实测） | 本批对齐 |
| --- | --- | --- | --- |
| pipSetLiveLegacyCaptureDelay | 0x8800c：argc==0/argv0 null→false；typeof!=number(3)→false；int32 值**无符号** < 0x2711(10001)（0x881d4 cmp+b.lo，负值 u32 化必 false）→ stlr int32→0xbc67c（0x88210）→ true | (10001)→o false/r true；(−5)→o false/r true | 无符号窗 [0,10000] 判定+全局写回；50/10000/1.7/NaN→true，10001/−5/−2147483648/"5"/无参/null/true→false 全 MATCH |
| pipEvaluateDoubleClickActivation | 0x89eb0：arg0 int64→w21=(v==2)（截断 2.7→2）；arg1/2 double→d8/d9；arg3 bool；结果=(w21&&flag)&&(d8²+d9²≤**16.0**)（0x8a13c fmul/fmadd+0x8a148 fcmp cset ls；NaN→false） | (2,0,0,true)→o true/r false；(2.7,…)→o true/r false | 公式落地；(2,4,0,true)/(2,−4,0,true)→true（16≤16 边界）、(2.1,…)→true（截断）均 MATCH |
| pipGetWindowBounds | 0x878bc：主线程块（栈 front+running→interactionPanelWindowId）→ wid==0→**null**；CGWindowListCopyWindowInfo(0x8,wid) count==1→kCGWindowBounds→对象 {x,y,width,height} double（键 0xaa034-0xaa03e 逐字） | 无（基线恒 null 恰好同形——真链落地后新增面板态观测面） | 真链；真面板探针（未 commit）→null 双侧同 |
| pipGetStackTargets | 0x8c6ec：主线程块锁内复制栈→逐控制器对象 **11 键**（window_id/presentation_window_id/panel_window_id/pid/bundle_id/running/group/group_hidden/completed/badge_shown/lead；wid=actualWindowId?:windowId、pwid=presentationWindowId?:windowId、panelWid=panel?windowNumber:0、bundle/group=UTF8String?:""） | 基线恒 [] 掩盖真面板形态 | 真链；官方真面板参考（2026-11-21 实测）：`[{window_id:0,presentation_window_id:0,panel_window_id:226,pid:0,bundle_id:"",running:true,group:"",group_hidden:false,completed:false,badge_shown:false,lead:true}]`——自建逐字段同 |
| pipVerifyInitialHitSurface | 0x89a84（无参）双主线程块：①栈 front+running→sampleInteractionOwnershipAtPoint:{0,0} requiresNoUnderlay:NO→panel_hit_testable；②栈 front+running→copyInitialHitSurface 非 nil→windowserver_frontmost（0x89e74 strh） | 无（恒 {false,false} 同形） | 真链双块；[S] windowserver_frontmost 诊断码 0xae64c 挂载点不变 |
| pipMoveInteractionTestPanelToPoint | 0x88db8：argc<2/arg0/1 非数→TypeError（逐字）；PipRunOnMainSync 块（0x89298）：栈 front+running→[ctl moveInteractionTestPanelToPoint:{x,y}]（0x89310）→bool | 无（恒 false 同形——ready 门守恒） | 真链；第三参不校验（(10,20,"extra")→false 双侧同） |
| pipSampleInteractionOwnershipAtPoint | 0x89360：argc<2/arg0/1 非数→TypeError；**可选 arg2 非 null 且非 boolean→跳过不抛**（0x89774 cmp #2 b.ne→w8=0——探针勘正：初版误加 TypeError，(5,5,"x")/(5,5,undefined) 双侧 false）；boolean→requiresNoUnderlay | (5,5,"x")→o false/r THROW | arg2 语义勘正；主块 0x899b8 真链 |
| pipGetLiveLegacyCaptureDiagnostics | 0x882d0：{active:ldarb 0xbc678&1, attempts:(double)u64 0xbc6a0, completions:(double)u64 0xbc6a8} | 无（恒 {false,0,0} 同形） | 全局族落地（g_pipLiveLegacy* 四件）；[E] 全二进制扫描：三槽本 build 无生产方——读出恒 0/false 与官方同形 |

## 三、ask ③ PipStartLegacy 写点 0x90878 + testPanel 门极性勘正 [S][E]

- **写点**：官方 PipStartLegacy block（`____ZL14PipStartLegacyjii_block_invoke`）：
  dedup 早退（0x90864 w19=1，运行中同窗 legacy 且 stackCount==1→return 1 不置位）；
  慢路径 0x90874/0x90878 `mov w8,#1; strb w8,[0xbc672]`（测试会话字节置位）→
  ghost_ensure_nsapp → PipLog("pip_start wid=%u verified=0 replacing=%zu" 0xaecd3) →
  PipStopAllPanels("legacy start" 0xaecfd) → `alloc init`（0x908ac）→
  startLegacyWithWindowId:width:height: → 成功 PipStackPushFront+
  scheduleInteractionReadinessDeadline / 失败 stop → **0x908e4 strb wzr 清零**。
- **消费方勘正（重要）**：PipStartInteractionTestPanel block 0x88740-0x8877c 三门=
  enabled(0xbc671)==1、dismissed(0xbc670) bit0==0、**会话位(0xbc672) bit0==0 才放行**
  （0x88760 `tbz w8,#0x0,0x8877c`——位==1 拒绝=重入门）。批次 pip-test-hooks 的
  `[I]` 注释读反（旧码 `if (!g_pipTestPanelSession) return false` 恒假→hook 恒 false）；
  官方真面板探针（2026-11-21）：`pipSetEnabled(true)→pipStartInteractionTestPanel()
  →true`+stack 条目 panel_window_id=226——本批按 tbz 极性勘正+删除旧自锁存。
- 本仓承载：g_pipTestPanelSession（0xbc672 同语义）在 PipStartPanel 的 legacy
  （!verified）路径「建控前置位→全部退出路径清零」，verified 路径不触碰；dedup 语义
  由既有替换键逻辑承载（[E] 批次 4 复测替换键=windowId）。

## 四、ask ④ CaptureWindowImageViaSC → DroraOneShotStreamOutput 接线 [S][E][I]

- **官方形态**（0x3e5a4 主干 + block_invoke 0x3f4bc + 完成块 0x3f634-0x3fd2c）：
  __isPlatformVersionAtLeast(macOS 14)（0x3e5f0）→ bundle→NSString（0x3e618）→
  216B WindowCaptureWaitState（魔数 0x32AAABA7@+0x18/0x3CB0B1BB@+0x58——QueueBlockerState
  同族 [S]）→ *outRect 清零（0x3e710）→ dispatch_async(**QOS USER_INITIATED 0x19** 全局
  队列, ^{ SCShareableContent getShareableContentExcludingDesktopWindows:**NO**
  onScreenWindowsOnly:**NO**（0x3f570 w2=0 x3=0）completionHandler:… }）→ 完成块：
  error/nil content→Complete(null)；windows 身份匹配（windowID+pid>0 时 processID+
  bundle 非空时 bundleIdentifier）→ SCContentFilter initWithDesktopIndependentWindow:
  → SCStreamConfiguration setIgnoreShadowsSingleWindow:YES → [filter contentRect]
  Null/Empty→Complete(null) → **长边 cap**：edge=ceil(max(w,h))（<1 取 1）、scale=
  min(1.0,**1920.0**/edge)（立即数 0x409e000000000000）、w/h=max(1,(uint)(scale×ceil(边)))
  → setPixelFormat:**'ARGB'**(0x42475241) → setQueueDepth:**1** →
  **`[[ZCodeOneShotStreamOutput alloc] init]`（0x3f9ec——接线点，本类唯一创建路径）** →
  SCStream initWithFilter:configuration:delegate:本实例（0x3fa14）→ setFrameHandler:/
  setErrorHandler: 栈块 → dispatch_queue_create(**"dev.zcode.cua-helper.window-capture-
  sample"** 0xaacb9 [S] 字节扫描定案) → addStreamOutput:type:0 sampleHandlerQueue:error:
  （0x3fb44）失败→Complete(null) → 锁内 stage(+0x70)==1→摘 handlers 否则 storeStrong
  stream/output(+0xa0/+0xa8) → startCaptureWithCompletionHandler:（0x3fc38）→
  CompleteWindowCapture（0x3fefc：Retain→锁内首写者胜→cv notify_one）→ 调用方 cv 限时等
  （超时=参数秒×1e9，0x41cdcd6500000000）。
- **调用方接线**（官方 CaptureWindowImage worker 0x14d80-0x15060）：argc<3→quality=
  **0.55**（0x3fe3333333333333）；format=arg1（缺省空→png 分支）；主路径=**惰性 dlsym
  CGWindowListCreateImage**（__cxa_guard 0x14f80；CGRectNull+option 0x8+
  kCGWindowImageBoundsIgnoreFraming(1) 0x14dc8）→ 符号缺失或返 null（本机无 TCC）→
  ViaSC(**5.0s**,pid=0,空串,nullptr lease)（0x14e04）→ EncodeImageData→base64。
  探针（2026-11-21 双 addon 8 形态）：垃圾参/不存在 wid 全 null 无 TypeError——参数面
  从宽。
- **[I] 两处不可端到端**（本机无 TCC，批次 5 verified SCK 链同裁决）：①官方帧块
  （0x4003c）SCStreamFrameInfoStatus==0/ContentScale/ScaleFactor/ContentRect/ScreenRect
  解析+CopyBgraImageFromSampleBuffer（0x401a4）——本仓以 CoreMedia/CoreVideo **dlsym 桥**
  （binding.gyp 未链两框架，循 CVDisplayLink 桥先例）像素直转承载，出参 rect 以图像
  尺寸近似；②startCapture 完成块（0x405c4）失败路径→Complete(null)（stopCapture 链
  未逐条）。
- 演练事故与根治：首版定义落在匿名 namespace 外（Mac_captureWindowImage 前向在
  namespace 内）→两实体分离→undefined symbol 延迟绑定→运行时 SIGSEGV/.ips（2026-11-21
  09:57-09:58 三份 node-*.ips 取证）——以「定义包匿名 namespace（合并上方无名命名空间）」
  根治，符号表 `t` 双件（ViaSC/CompleteWindowCapture）复核在案。

## 五、附随勘正：徽章预建（E11）[E]

官方 buildPanel（createPanelForVerifiedMode 0x74984 族）**不预建徽章**——徽章仅在
showTaskCompletionBadge（0x75b0c/0x75c84）内创建；官方真面板探针 badge_shown=false。
自建 buildPanelOnUI 预建徽章使 hasCompletionBadge 恒真——**本批新增的
pipGetStackTargets 观测面（二）暴露该分歧**（官方 false/自建 true），故本批勘正：
buildPanelOnUI 去预建；带参自建变体 showTaskCompletionBadge: 改「缺失先建（官方中心
52×52 几何）再着色」，成功着色行为保留。

## 六、演练验证（本 ask 全部执行于 /tmp/pip-methods-final 独占副本；真生成器未动）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 1 打补丁 | `cp 真生成器副本 && python3 batches/pip-methods-final.py ./generate-mac-rebuilt.py` | **28/28 锚全中**（exit 0） |
| 2 生成 | `python3 ./generate-mac-rebuilt.py` | `136 exports, 136 implemented, 0 placeholders` |
| 3 编译 | `node_modules/.bin/node-gyp configure && build`（node 24.14.0/node-gyp 12.4.0；副本 binding.gyp include_dirs 指真仓 node-addon-api） | SOLINK 成功 765,592B；**0 error**；既有警告族无新增类别（本批新增代码 0 新告警） |
| 4 ① nm 差集 | `nm -p` 双方 + 剥类前缀 comm（官方 116 法，勘误于批次 7·micro-stray——原记 114 漏计） | **official-only=0**（自建 146=116+30 自建结构件） |
| 5 ② 键集 | 双 addon `Object.keys` diff ×2 模式 | base **136=136** diff []；LIVE_NATIVE=1 **152=152** diff [] |
| 6 ② 形态矩阵 | 58 用例双 addon 逐参比对（probe-live-final.mjs，含边界 −2147483648/Infinity/NaN/undefined/null/真值窗） | **58/58 MATCH**（修复前 2 DIFF：sample arg2 语义+5 处深形态） |
| 7 testPanel 生命周期 | probe-panel-lifecycle.mjs 双跑 diff（15 行：setEnabled/start/ready×6s/bounds/move/sample/verify/stack/dismiss/clearDismissed/复启拒绝） | **逐行 IDENTICAL**（含 stack 11 键条目、dismiss 后空栈、粘性拒绝） |
| 8 ③ legacy 生命周期 | probe-legacy-lifecycle.mjs 双跑 diff（14 行，fixture=自建 1×1 测试图窗 pid 38812 wid 360） | **逐行 IDENTICAL**（start/running/stackCount=1/leadTarget/taskCompleted/freeze/stopTarget 三元组不关/setEnabled） |
| 9 ④ 存活 | `R.captureWindowImage(123)` 等垃圾面 | 全 null、进程存活（undefined-symbol 事故修复后零 .ips：`find … -newer 最终产物` = 0） |
| 10 压力 | 5× pipStartInteractionTestPanel 循环双跑 | official/rebuilt 均 true×5、存活（init 三队列 dealloc 释放无泄漏崩溃） |
| 11 回归 v1 | `node probe-matrix.mjs <addon>` 双跑 python diff | 49 面仅 1 叶=cursorPoint 真鼠标位置（两跑间移动，misc-review 批已登记环境噪声） |
| 12 回归 v2 | `node probe-matrix-v2.mjs <addon> 705` 双跑 diff | ~641 叶 2 叶 DIFF（listApplications sample[0].active / clickElementAtPoint pid）——**官方自跑双次 diff 同款 2 叶**（前台应用/点位归属随时间变，环境噪声非代码差） |

## 四'（补）LIVE 门注册面复核

LIVE 门（PipLiveNativeTestHooksEnabled，"1"-精确）与 8+8 键注册序不变（批次
pip-test-hooks/misc-review 既定面）；本批只换实现体，注册代码零改动（生成器输出 diff
仅本批 28 锚区段）。

## 已知限制与未验证项（limitations，如实）

1. **④ 帧链端到端不可验证**：本机无屏录 TCC——getShareableContent 恒错误回调，
   DroraOneShotStreamOutput 的 stream:didOutputSampleBuffer: 路径无法真帧触发；接线
   按反汇编形态+[I]（帧转换 CoreMedia/CoreVideo dlsym 桥近似、ContentRect/ScreenRect
   投影近似、stopCapture 链近似），与批次 5 verified SCK 链同裁决。
2. **moveInteractionTestPanelToPoint: 完整成功路径不可观测**：真面板 ready=false
   （无泵宿主 commit 链不落，批次 5 已登记）→ ready 门后主体在探针面恒走 NO 早退；
   主体按反汇编逐条落地但未真跑成功分支（与官方同门同退——官方探针同样 false）。
3. **scheduleProbe generation 工件照抄**：官方 0x7c174 generation 槽传保留 panel
   指针（寄存器复用工件 [E]）；本仓照抄（探针门恒不中=官方行为），未"修正"为真
   generation——修正会造成官方没有的探针触发。
4. **init 三队列无消费方**：[I] 自建运行链用 pip-controller-runtime 惰性队列族；官方
   队列消费者（pip-frames 呈现/pip-input tap 泵/ownership probe 的官方槽位版）若后续
   批次落地应改挂此三队列。
5. **LIVE 诊断三槽无生产方**：[E] 全二进制扫描官方本 build 亦无生产方（active/attempts/
   completions 读出恒 0/false）；若官方后续版本加 live legacy 泵需同步补写点。
6. **badge_shown 修复域外溢**：E11 勘正改了 buildPanelOnUI/带参 show 变体（面板构建
   域批次 5 资产）——因由为本批新增观测面暴露的官方分歧（官方 0x75b0c 证据+真面板
   探针），属最小修复；带参变体成功着色行为保留（几何从官方中心 52×52）。
7. **cursorPoint/前台应用/点位归属 3 叶环境噪声**：v1/v2 各自双跑与官方自差同款
   （步骤 11/12），非代码差；未做鼠标静止复测。
8. **真生成器未打补丁**：按流程仅交付 batches/pip-methods-final.py；集成者对真
   generate-mac-rebuilt.py 执行本脚本即得同产物（演练副本与真基线同源，28 锚断言
   保护）。
