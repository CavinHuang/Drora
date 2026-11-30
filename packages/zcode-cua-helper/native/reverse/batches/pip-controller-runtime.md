# PiP 控制器运行时方法域 对照清单（批次 pip-controller-runtime · 2026-11-20）

域范围：DroraPipController 官方独有方法差集·**运行时组**——interaction monitor 状态机
（tap/publish/commit 链官方拓扑重写）、ownership probe（pip.ownership.probe 真 signpost 族）、
displayLink 帧驱动（单槽串行呈现门）、verified 模式残段（源刷新三元组/面板生命周期/stop/身份链）。
与另一 PiP 域（delegate/测试钩子）划界：本域改 interaction/ownership/displayLink/verified 段锚区，
simulate×6/InteractionTestPanel×2/showTaskCompletionBadge/init 留对方域（两域锚区不重叠）。

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.18.2 发行 bundle，sha256 a468e3b1…27cb5d——勘误于批次 6：原记 0.6.5 发行 bundle 为旧基准）
- 自建 addon：演练产物 `/tmp/pcr2/packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`
  （生成器副本打补丁→生成→node-gyp configure→make，mac target **0 error**，645,560 字节）
- 补丁脚本：`batches/pip-controller-runtime.py`（22 锚，失败非零退出打印锚名；对 8007 行基线全命中）
- 行为对照法：node 直调双 addon 同输入（垃圾参 38 项矩阵 + 真读 11 步生命周期矩阵，进程隔离双跑 diff）；
  真读目标=**自建 1×1 像素测试图窗**（`/tmp/pcr2/testapp.app`，`dev.zcode.pip-test`，120×152，本批因 /tmp 清理重建）
- 线程/泵形态取证：`sample <pid>` 线程栈采样（官方 83396/84120、自建 84196、裸 node 84319）
- 每行 [S]=官方二进制 strings/符号逐字；[E]=反汇编逐条或双 addon 探针实测；[I]=证据族推断

## 一、二进制取证（官方 otool -tV + capstone 补解原子指令，[S]/[E]）

nm -p 双方方法差集（剥类前缀）：官方 ZcPipController 116 法（勘误于批次 6：原记 114 为漏计——
nm -p 剥 `_block_invoke` 后 `-`/`+` 选择子去重=116）vs 打补丁前自建 87 法 → 本批后自建 138 法；
**剩余官方独有 10 法全部为对方域**（simulate×6 测试钩子、startInteractionTestPanelWidth:height:/
moveInteractionTestPanelToPoint: 测试面板、showTaskCompletionBadge、init——构造面差异，自建走
initWithWindowId:actualWindowId:expectedPid:expectedBundleId:groupKey:）。本域差集清零。

| 机制（方法@地址） | 官方证据 |
| --- | --- |
| **monitor 状态机** startInteractionMonitor@0x75d9c | [E] 主线程断言(0xad077)→健康门(0xbc673)→**CAS(+0x100:0→1)**：旧 0=首发(gen=fetch_add(+0xf8)+1+tap 块投 **ivar+0xe8 队列**)、旧 2=重 publish、旧 1=no-op。tap 块(0x75f80)：mask=**0x66**(down\|up\|dragged)、CGEventTapCreate(Session,HeadInsert,**options=0**)→失败三路逐字日志(0xad0ea/0xad117/0xad14a)+主队列 ^fail(block_invoke_2/3/4)→成功 **stlr 2**(0x76084)+主队列 ^publish(_5)→**100ms 泵循环**(CFRunLoopRunInMode 0.1s；0x3fb9999… 位型)→退休：拆源+**swpal(+0x100→0)**，旧 2→主队列 ^fail(_6)。队列名=**dev.zcode.cua-helper.pip-input**（sample 实测 DispatchQueue 名） |
| publishInteractionMonitorForGeneration:attempt:@0x763cc | [E] 门族：+0xf8 世代/+0xb50 未隐藏/+0x100==2(tapLive)/+0x2c 已呈帧/running/panel/栈内/+0x104 未 commit→attempt==0 orderFrontRegardless→pwid=windowNumber→**attempt>31 或 pwid≤0→tail fail**→CAS(0xbc5e0:0→1) 面窗查询在飞→utility 块 CGWindowListCopyWindowInfo(**IncludingWindow=0x8**,pwid) count==1→kCGWindowBounds→rect 有效→主队列 ^commit(block_invoke_2)→恒 dispatch_after(**16ms**,0xf42400) 重试(_76) |
| commit…panelWindowId:bounds:@0x768a8 | [E] 门族同 publish+pwid==windowNumber+bounds 有效→CopyPipVisibleScreenSnapshot(panel.screen?:mainScreen)（空→tail fail 0x76b6c）→锁内：+0x5e0..0x5f8=已发布面/+0x600=1/memcpy **0x400**→+0x608/+0xa08 标记/stlr pwid→**+0x110**/**ldaddal +0x108**(epoch+1)/cancelled==0 时 +0x578 计数/+0xb40=0/+0xb30..b3f=0→PipStackSetPublishedBounds(b,true)→[panel setIgnoresMouseEvents:NO]→stlrb 1→**+0x104**、1→+0x105→CGEventCreate(NULL)+GetLocation→scheduleProbe→逐字日志(0xad267) |
| fail…@0x795a4 | [E] 主线程断言(0xad67a)→世代→running→stlr 0→**[self stop]→PipStackRemove**→逐字日志(0xad6a3)。**无 hadTap 条件**——node 面板存活形态由主队列死信涌现（勘正批次4 设计） |
| stopInteractionMonitor@0x7cc5c | [E] **纯信号式**：ldaddal +0x108/+0x104 清/+0x114 cancelled/[panel setIgnoresMouseEvents:YES]/+0x110 清/世代失效/预约作废——**不触碰 tap/source**（拆除由 tap 块泵循环退出自 retire，单一属主） |
| stop@0x82df4 | [E] PipLog("stop")0xae511→世代 fetch_add+计数族清(+0x18..+0x70)→setRunning:NO→stopInteractionMonitor→锁内释单槽帧→panel 拆除(delegate nil/orderOut/setPanel nil)→CVDisplayLink Stop/Release→timer cancel→setImageView:nil→releaseVerifiedCaptureResourcesOffMain |
| **ownership probe** performInteractionOwnershipProbe@0x7726c | [E] 锁内门族(+0x168/+0xf8==+0xa28/+0x104/+0x600==1/已发布面含点)→+0xa40=now→**CAS(0xbc674:0→1)** 查询锁→**os_signpost_id_generate+emit begin/end "pip.ownership.probe"**(0x7739c/0x77418)→CopyInteractiveWindowsAtPoint→耗时≥**8ms**(0x7a1201) 时逐字日志(0xad36b)→stlrb 0 释锁→锁内重验存样本(+0xa48 命中/+0xa50 点/+0xa60 hit wid/+0xa64 底层 wid/+0xa68 ghost wid/+0xa70 时戳/+0xa10 清)→dispatch_after(**250ms**,0xee6b280,+0xf0 队列,重探环) |
| scheduleInteractionOwnershipProbeAtPoint:generation:@0x76e5c | [E] 门族(+0x168/+0xf8==gen/+0x104)→写 +0xa28/+0xa30/+0xa38、+0xa18 自增→已发布面 **CGRectInset(rect,-w/2,-h/2) 外扩**含点+/0x600==1 否则样本作废→+0xa10 在飞门→**100ms 限速**(0x5f5e100，delay=剩余)→dispatch_after(QOS_UTILITY=**0x11**,{performProbe}) |
| CopyInteractiveWindowsAtPoint@0x77780 | [E] CGWindowListCopyWindowInfo(**0x11**=OnScreenOnly\|ExcludeDesktopElements,0)→七键过滤(Number/OwnerPID/Layer/Alpha/SharingState/Bounds/OwnerName)→wid≥1/bounds 含点/**alpha∈(0,1] 位级判定**(0x779f4)→**目标窗命中即计短路**(0x77a24)→完整显示器包含双验(CGGetActiveDisplayList+CGDisplayBounds+ContainsPoint/ContainsRect)→**own-pid ghost 光标排除**(wid==ghostWid&&sharing==None&&layer≤999，0x77bb4)→IsCuaHelperGhostOverlay 族(0x77888)→自属 overlay 记 bestWid 继续(0x77894)/真交互窗早退(0x77c28)→返回 {packed(低32=target\|高32=底层<<32), bestWid} |
| leadsStackAtPointUnlocked:@0x757fc | [E] 持 g_pipMutex 前到后扫栈：先遇覆盖窗(publishedBounds.**flag==1** 且含点)→NO；先遇 self→YES。**map 键=控制器指针**（循环内无 windowId msgSend，ctl 指针直接查桶——勘正旧 windowId 键） |
| 几何取消手势族 | [E] begin@0x7896c（断言 0xad4b4「PiP geometry fencing must run on main」；预约作废/+0x600=0/发布面清零/样本作废/+0xac0=0/拖拽增量清）；finish@0x78ad0（0xad519；快照+pwid 匹配+重发布面+**stlrb 0 清全局标记**；尾段屏夹边族 0x78e3c deviceDescription[NSScreenNumber]→CGDisplayBounds）；refresh@0x79028（0xad57f；begin+finish 重试环） |
| 合成按下预约族 | [E] prepareSyntheticPointerDownAtPoint:@0x77d5c——**方法体内无任何 CGEventPost/CGEventCreateMouseEvent**（纯预约登记+arc4random_buf 令牌+cv 等待）；准入拒绝 0xad399/采样日志 0xad3cb/超时 0xad438 逐字；invalidate@0x77d30 清零族(+0xa78/+0xa80 q×2/+0xaa0 CGPointZero/+0xab0/+0xab8)；publishInteractionReleaseOwnership…@0x7874c（门族+0xf8/+0xa28/+0x104/uwid≠0/handoffBounds 有效含点→写预约记录） |
| **displayLink 帧驱动** enqueueImageForPresentation:generation:@0x80510 | [E] fetch-add 序号(+0x70)→CGImageRetain→锁内(+0x80)重读 +0x70 仍本序号且 presentedSerial(+0xc8)不超前才入槽(旧帧释/+0xd0 清)→尾调 schedule；schedulePendingPresentationForGeneration:@0x805ec：+0xd1 CAS 置 1→主队列块取槽清门→**signpost "pip.frame.present"**(0x80720 真 signpost)→presentFrame: |
| verified 残段 | [E] refreshVerifiedCaptureSource@0x7e824（0xaddc9 断言；LivePidMatchesExpectedBundle+owningApplication.processID+bundleIdentifier caseInsensitiveCompare 全验→SCContentFilter 重建→buildVerifiedConfiguration→逐字日志 0xade00）；refreshVerifiedCompositeWindow:actualWindowId:@0x7eeb8（0xade72；windowID==presentationWindowId+三元组→setActualWindowId+setVerifiedWindow+refreshSource）；releaseVerifiedCaptureResourcesOffMain@0x7fdac（三元读出置 nil→异步队列释放）；createPanelForVerifiedMode:@0x74984（**"NSPanel created hidden mode=%s" 模式串定案："verified"(0xaced4)/"legacy"(0xacedd)**——勘正批次4 [I]）；startLegacy@0x813d8/startWithVerifiedWindowId@0x819a8（身份置位+宽高比收敛+CVDisplayLink 链+逐字日志）；adaptSourceRectModeFromFrame:generation:@0x7f774（**≥96px(0x60) 门+中线 8 像素 alpha 全<0x28(40)=不满铺+去抖+模式翻转 "global"/"none" 逐字日志 0xadf5a**） |
| 访问子面 | [E] 0x83120-0x83210 簇：verifiedConfiguration(objc_getProperty+0xbd0)/setWindowId(+0xb84)/presentationWindowId(+…)/setActualWindowId/setExpectedPid/verified(+0xb80)/identityVerifiedWindowIdCapture/width(+0xb94)/height/requestedWidth(+0xb9c)/requestedHeight/running(+0xb82)/setRunning/groupKey(objc_getProperty+0xbe0)/displayLink(+0xbb8 直存)/setDisplayLink:；hasPresentedFrame=**+0x2c**；isGroupHiddenFlag=**+0xb50**；isTaskCompletedFlag=**+0xb51**；hasCompletionBadge=+0xb78 徽标指针互斥判空；interactionPanelWindowId=+0x104 锁存门+ldapr(+0x110)；acceptsInteractionVisibilityEpoch:@0x7343c=running&&+0x104&&ldapr(+0x108)==epoch |

## 二、实现说明（补丁 22 项：A1 ivar 族/A2 声明面/A3-A7 **map 键指针勘正**/A8 全局 helper 族/
## A9 init/A10 dealloc/A11-A13 **monitor 官方拓扑三连重写**/A14 handle down 分支/A15 运行时方法块/
## A16 verified 残段/A17 呈现链接单槽/A18-A20 signpost 化/A27 stopInteractionMonitor 信号式/A29 挂起泄放）

- **状态机重写**（A11/A12/A13/A27）：+0x100 语义勘正为 0=off/1=starting/**2=tapLive**（tap 使能即置，
  非"committed"——isInteractionReady/publish/commit 门族的真值来源）；tap 块跑独立串行队列
  `dev.zcode.cua-helper.pip-monitor`（官方 pip-input 队列同构）+100ms 泵循环+退休自拆；
  publish/commit 门族/16ms 重试/32 上限/快照 memcpy/epoch 自增/setIgnoresMouseEvents:NO/
  commit 尾 scheduleProbe 全 [E] 逐条；fail 无条件停面（死信涌现勘正）；stopInteractionMonitor
  纯信号式（**探针实证根治双重释放**：旧实现主线程直释 tap/source 与块退休路径竞争→
  CFRunLoopSourceInvalidate EXC_BREAKPOINT，node-2026-11-20-205714.ips）。
- **probe 环**（A15）：schedule 门族+100ms 限速+外扩含点；perform 门族+CAS 查询锁+**真 os_signpost
  begin/end（os_log_create("dev.zcode.cua-helper","PointsOfInterest")；宏链要求字面量——SDK 头实测
  后以调用点字面量宏承载）**+8ms 阈值日志+样本六字段+250ms 重探环；CopyInteractiveWindowsAtPoint
  七键过滤+alpha 位级+目标短路+显示器双验+ghost 排除+返回打包（自属 overlay 判定 [I] 近似，见 limits）。
- **displayLink 单槽呈现**（A15/A17）：官方 0x80510/0x805ec 逐条（序号门/槽置换/presentedSerial 门/
  合并调度门/signpost）；PipEnqueueImageOnMain 主线程块改经 enqueueImageForPresentation
  （所有权 CGImageRetain 自持移交语义）。
- **verified 残段**（A16）：refresh 三元组/release 离主释放/createPanelForVerifiedMode（收敛
  buildPanelOnUI+模式串日志）/startLegacy/startWithVerifiedWindowId/startWithVerifiedWindow 三入口/
  stop（0x82df4 全结构）/adaptSourceRectMode（位级扫描+去抖+模式翻转）。
- **down 分支扩展**（A14）：close 热区（逐字含 em dash "— dismissing (async)"）→已 commit 在 down 点
  scheduleProbe→未 commit 走 down REJECTED 诊断（0xad723 全字段逐字——listen-only tap 观察性日志）。
- **无泵宿主承载**（A11 挂起+A29 泄放+A12 内联查询）：官方主队列泄放机制（sample 官方进程
  uv_run+1304→CFRunLoopRun→_dispatch_main_queue_callback_4CF）在本仓 node 宿主不成立
  （自建/裸 node sample：main=纯 kevent；CFRunLoopRunInMode 全窗亦不泄——A26/A28 两方案实证无效已撤）；
  且 PipStartPanel 入栈晚于 startOnUI（内联发布必早于栈登记——探针实证 stack-gate n=0）→ 挂起待定+
  下一主线程 JS 入口（isInteractionReady 头）懒触发+内联 16ms 重试查询——官方「主队列迟到执行」
  的行为等价承载；**有泵宿主走官方异步链不进此支**。

## 三、行为对照（本批实测，进程隔离双跑 diff）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 补丁锚 | `python3 batches/pip-controller-runtime.py <副本>` | **22 锚全部命中**（8007 行基线） |
| 编译 | `node-gyp configure` + `make -C build Release/ax_native_mac_rebuilt.node` | **0 error**（既有警告 10 条，无新增类别） |
| 方法差集 | `nm -p` 双方 + 剥类前缀 comm | 官方 116（勘误于批次 6：原记 114 为漏计）：**本域差集清零**；批时余 10 为对方域（simulate×6/测试面板×2/badge/init）——批次 6 现测双方现行产物 comm：官方独有=3（init/moveInteractionTestPanelToPoint:/showTaskCompletionBadge；simulate×6 与 startInteractionTestPanelWidth:height: 等已由 pip-test-hooks 批落地，现行自建 145 法） |
| 垃圾参矩阵 | `node matrix.mjs <addon>` 双跑 diff（38 项：18 导出全垃圾形态+7 TypeError 文案） | **38/38 逐行一致**（含 Promise 形态/文案逐字） |
| 真读生命周期 | `node real.mjs <addon>` 双跑 diff（11 步：start/ready×6 轮询/restart/freeze/beginTurn/taskCompleted/stopTarget(legacy 三元组拒)/setEnabled off） | **11/11 逐行一致**——含 **isInteractionReady=true 全程**（本机 TCC 在位；官方同 true）、restart 无崩溃（A27 根治）、stopTarget(93,pid,bid) 对 legacy 面板(pid=0,"") 不关（三元组不匹配）、setEnabled(false) 清场 |
| 关键日志 | `ZCODE_CUA_PIP_DEBUG=1` + `/tmp/pip-debug.log` | `NSPanel created hidden mode=legacy`（**模式串定案勘正**）、`PiP interaction ready and panel visible window=%u generation=%llu` 逐字 ×2（两次 start 各一次）、`pip.frame.present`/capture admitted/returned 正常环 |
| 崩溃回归 | 演练全流程 + `~/Library/Logs/DiagnosticReports` 巡检 | 修复后**零新增 .ips**（205714 为修复前双重释放样本，已作 A27 证据） |

真读目标：自建 1×1 像素测试图窗（本批重建 `/tmp/pcr2/testapp.app`，swiftc 编译，20 分钟自退）。

## 四、已知分歧与未验证项（limitations，如实）

1. **无泵宿主承载载体分歧**：官方主队列泄放（sample：uv_run+1304→CFRunLoopRun→
   _dispatch_main_queue_callback_4CF）在本仓 node 宿主实测不存在（裸 node/自建 sample：main=kevent；
   CFRunLoopRunInMode 全窗不泄）→ 以「挂起标记+isInteractionReady 头懒触发+内联 16ms 重试」等价承载。
   行为面（ready 值/时点/日志）与官方一致（真读矩阵 [E]），**载体与官方不同** [I]；触发依赖后续 JS 调用
   （无后续调用的纯 idle 场景官方可 ready 而自建不触发——本批探针每秒轮询即触发，纯 idle 差异未单测）。
2. **tap ListenOnly 分歧**（安全铁律）：官方 options=0（active tap）；本仓 ListenOnly（不吞不改真实
   用户事件）。官方回调对非合成事件亦直通，行为面等价 [I]；仅吞事件能力（合成握手语境）不可用。
3. **合成握手族=纯簿记**：prepare/publishRelease/invalidate 复刻登记/门族/令牌/逐字日志；反汇编核实
   方法体内无注入原语，但**预约的匹配消费方（外部注入方）不在本仓**——cv 等待语义以「恒超时路径」
   承载 [I]；down REJECTED 诊断为观察性输出（无预约语境下官方语义对真实 down 同格式）。
4. **CopyPipVisibleScreenSnapshot 内容布局 [I]**：0x420 栈结构/0x400 memcpy/判空标记 [E]；缓冲内容
   以可视屏几何填充（无消费者读内容——仅判空+memcpy 语义可达）。
5. **IsCuaHelperGhostOverlay 谓词体未反汇编**：以 own-pid && layer≥3 近似 [I]；
   ghost_cursor_window_id() 在本仓无跨域访问器→取 0（ghost 光标排除并入自属判定）。
6. **adaptSourceRectModeFromFrame**：96px 门/8 像素 0x28 阈值/模式串/日志 [E]；宽高比判定族、去抖窗
   （取 2s）、翻转后主队列弱引用块体 [I]（块未读，几何同步以既有 syncVerifiedGeometry 承载语境）。
7. **verified SCK 链端到端不可观测**：refresh 三元组/SCContentFilter 重建按 [E] 反汇编复刻，本机无
   屏幕录制 TCC→SCK 不可用路径无法真读验证（形态编译对齐）。
8. **probe signpost 带宽内未开 Instruments 观测**：API 面（interval begin/end+id_generate）与调用点 [E]
   （0x7739c/0x77418/0x80720 同族）；os_log_create 子系统 "dev.zcode.cua-helper" 为 [I] 取值
   （官方日志子系统串未取证）。
9. **isGroupHiddenFlag/isTaskCompletedFlag 语义对应**：官方偏移 +0xb50/+0xb51 [E] 与批次4 的
   hideRequested/captureHidden 双字节门同址——getter 命名按官方，字节由既有门读写（命名vs语义对应 [I]）。
10. **finishInteractionGeometryUpdate 尾段**：官方 deviceDescription[NSScreenNumber]→CGDisplayBounds
    屏夹边族以 ClampPipBoundsToVisibleScreensGlobal 承载 [I]。
11. **2s 截帧限速跨域疑点登记**：本轮官方日志实测 5 admits/s（200ms 节奏）与批次4「2s 调度限速 [E]」
    解读矛盾（限速存储条件存疑——批次4 自己的 limitation #4 亦存疑）；该域锚区未动，证据在此登记
    供 pip-frame-stream 域复核。后果：自建后续帧呈现稀疏（2s 一帧 vs 官方 200ms）。
12. **对方域 10 方法未实现**：simulate×6/startInteractionTestPanel×2/moveInteractionTestPanelToPoint/
    showTaskCompletionBadge（重建已有带参变体）/init——划界归属对方域。
13. 首帧呈现仍为同步路径（批次3 既有形态）；后续帧经官方单槽链=无泵宿主主队列死信（官方 node idle
    同构——sample 实证官方 idle 时 main=kevent，present 块同样积压）。
14. **monitor 泵队列标签分歧（勘误于批次 6 登记）**：自建 `dev.zcode.cua-helper.pip-monitor`
    （生成器 8629 行 dispatch_queue_create）vs 官方 `dev.zcode.cua-helper.pip-input`（cfstring
    0xacdcd；§一 monitor 行 sample 实测 DispatchQueue 名同此）——官方二进制字节扫描无
    `pip-monitor` 串（0 命中；pip-frames 0xacdad / pip-input-ownership 0xacdec 各 1 处）。
    诊断面标签 [I] 分歧未映射（无 Drora 侧对应契约），登记待定夺（batches/review-errata.md §5）。
    （本条曾因批次 6 复核插入事故重复两份，批次 7 micro-stray 去重为一份。）

## 五、遗留物

- 演练目录 `/tmp/pcr2/`（生成器副本/补丁产物/编译树/探针脚本/测试窗 app）
- 证据日志 `/tmp/pip-debug.log`（ZCODE_CUA_PIP_DEBUG=1 运行产物）
- 测试窗 `/tmp/pcr2/testapp.app`（自建 1×1 测试图，20 分钟自退计时）
