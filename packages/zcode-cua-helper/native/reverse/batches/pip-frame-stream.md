# PiP 帧流与交互域 对照清单（批次 pip-frame-stream · 2026-11-20）

域范围：SCStream/SCScreenshotKit 实时帧流（verified 路径）、CVDisplayLink 帧泵（legacy/identity
fallback 路径）、面板拖拽（NSEvent 泵 nextEventMatchingMask 形态）、close 按钮事件、身份失败熔断
（_consecutiveIdentityFailures/_identityFailureEpoch 3 连败）、pipIsInteractionReady 的 ownership
monitor（listen-only CGEventTap + commit + 3.5s deadline）；同批 ObjC 类改名 5 类
（ZcPip*→Drora*，防双 addon 同进程类冲突）；PipLog 官方逐字节复刻。

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b1…27cb5d，3.18.2 发行 bundle——勘误于批次 6：sha 原引已对，版本原记 0.6.5 为旧基准）
- 自建 addon：演练产物 `/tmp/pip-frame-stream-rehearsal/p1/p2/p3/reverse/build/Release/ax_native_mac_rebuilt.node`（生成器副本打补丁→生成→node-gyp configure→make，mac target 0 error）
- 补丁脚本：`batches/pip-frame-stream.py`（21 个锚点 assert，失败非零退出）
- 行为对照法：node 直调双 addon 同输入比形态（垃圾参 26 项 + 真读 31 步全流程矩阵，进程隔离各跑一遍后逐行 diff）
- 真读目标：自建 1×1 像素测试图窗口（`/tmp/pip-test.app`，bundle `dev.zcode.pip-test`，120×152，非真实屏幕内容；该 app 内含 20 分钟自退计时——本轮两例"窗口消失"均为自退，非本域副作用）
- 每行 [S]=官方二进制 strings/符号逐字（含偏移）；[E]=反汇编逐条或双 addon 探针实测；[I]=按证据族推断

## 一、二进制取证（官方 strings/符号/反汇编，[S]/[E]）

官方构建路径泄漏（0x104697 族）：`packages/zcode-cua/build/../src/native/pip_window.o` 等——本域官方
源文件 = **pip_window.mm**（0xacf07 逐字）。

| 机制 | 官方证据 |
| --- | --- |
| 帧泵 | CVDisplayLink 六符号（CreateWithActiveCGDisplays/Release/SetCurrentCGDisplay/SetOutputCallback/Start/Stop）+ ivar `_displayLink`（T^{__CVDisplayLink=},+0x0?）+ 日志 `CVDisplayLink started wid=%u`（0xae280）。DisplayLinkCallback（0x8165c）反汇编逐条 [E]：retain userInfo → currentGeneration → `!verified || identityVerifiedWindowIdCapture` 才走窗口 id 截帧 → acceptsGeneration && shouldCaptureLegacyFrame → scheduleWindowIdCaptureForGeneration |
| verified 帧源 | `verified SCScreenshotManager timer started wid=%u pid=%d`（0xae49c）——verified 连续帧=SCScreenshotManager 定时截帧（非持久 SCStream）；解析链 `getShareableContentExcludingDesktopWindows:onScreenWindowsOnly:completionHandler:` + `windowID` + **`owningApplication`**（0xfbe48 msgSend 存根；→ SCRunningApplication 的 processID/bundleIdentifier）；`initWithDesktopIndependentWindow:` + `captureImageWithFilter:configuration:completionHandler:` + `setWidth:/setHeight:/setShowsCursor:/setQueueDepth:/setSourceRect:`；日志 `verified resolve callback wid=%u pid=%d error=%s windows=%lu`（0xaed71）/`verified resolve result wid=%u matched=%d`（0xaedd8） |
| SCK 回退 | `identity-verified window-id capture started wid=%u pid=%d`（0xae368）——SCK 不可用时 verified 面板回退 CVDisplayLink+CG 截帧（DisplayLinkCallback 的 identityVerifiedWindowIdCapture 分支 [E]） |
| 节流 | shouldCaptureLegacyFrame（0x734d0 [E]）：拖拽冻结 + 遮蔽双字节门（+0xb50/+0xb51）+ lead 200ms / 栈内 1s（0x735a4 立即数 0xbebc200/0x3b9aca00）+ CAS 抢占；scheduleWindowIdCaptureForGeneration（0x73600 [E]）：in-flight 原子门（+0x50）+ 2s 调度限速（0x77359400）+ requestHide 先遮旧帧（0x73670） |
| 截帧熔断 | noteDisplayLinkFrameFailureForGeneration:immediate:（0x7ff98 [E] 逐条）：双字节早退 → 连败+1 → 2s 窗口内且 <9 且非 immediate 不动作 → requestHide → **旧值 29（第 30 连败）派发主队列块**（栈成员+generation+计数≥0x1e 守卫）→ `persistent PiP capture failures; stopping wid=%u failures=%d`（0xadf98）→ stop+PipStackRemove；frameSuccess（0x804e4 [E]）= 计数清零+时间戳 |
| 身份熔断 | noteDisplayLinkIdentityFailureForGeneration:（0x80270 [E] 逐条）：requestHide → 连败+1 → **旧值 2（第 3 连败）派发主队列块**（栈成员+acceptsGeneration+identityFailureEpoch 未变+计数≥3 守卫）→ `verified fallback identity invalid; stopping wid=%u pid=%d failures=%d`（0xadfd5）；identitySuccess（0x804cc [E]）= 计数清零 + **_identityFailureEpoch 自增**（在途失败块失配作废） |
| 交互监控 | `PiP input monitor must start on the main thread`（0xad077）/`PiP interaction monitor refused while ownership query is unhealthy`（0xad0a7；[E] 全局健康门字节 0xbc673）/`PiP owning interaction event tap unavailable`（0xad0ea）/`run-loop source unavailable`（0xad117）/`could not be enabled`（0xad14a）——**listen-only CGEventTap**；isInteractionReady（0x7917c [E] 逐条）= running && active(+0x104) && **state==2(+0x100 committed)** && !cancelled(+0x114) && CFRetain(tap +0x158) 出锁后 CFMachPortIsValid && CGEventTapIsEnabled；commit `PiP interaction ready and panel visible window=%u generation=%llu`（0xad267）；readiness deadline 3.5s（0xd09dc300=3500000000ns）+ epoch(+0xb58)（scheduleInteractionReadinessDeadline 0x79274 [E]）+ `PiP interaction readiness deadline expired wid=%u`（0xad610）+ `PiP stopped because owning interaction monitoring became unavailable`（0xad6a3）；tap 失活自愈（handleInteractionEventType 0x796c8 -1/-2 分支 [E]：re-enable+drain） |
| 拖拽 | `enqueueInteractionDeltaX:deltaY:visibilityEpoch:`（0x7b3e8 [E] 逐条：0 增量早退+世代/可见性双门+增量累积+pending 时间戳）+ `applyQueuedInteractionForGeneration:visibilityEpoch:`（`PiP drag presentation must run on the main thread` 0xad86d + `drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)` 0xad89f）+ `refreshInteractionOwnershipSampleAfterDrag`（`post-drag sample reseed cursor=(%.0f,%.0f) boundsValid=%d bounds=(%.0f,%.0f,%.0f,%.0f) visible=%d` 0xad310）+ isPanelDragActive 冻结截帧 + `geometry sync deferred during active PiP drag`（0xadf01）；官方拖拽主路径=事件 tap 增量，但官方二进制含 `nextEventMatchingMask:untilDate:inMode:dequeue:` 选择子（0x0a724d [S]）——本仓按批次指令以 NSEvent 泵形态承载 |
| close | `PiP close hot-zone hit at %.0f,%.0f `（0xad6e8，**尾随空格逐字**）+ `PiP panel closed by user; target dismissed pid=%d wid=%u`（0xaec67）+ PipDismissPanel（0x0aec12）+ PipTargetKey `"%s|%d:%u"`（0xaeca0） |
| 栈/提升 | PipStackPushFront cap=4（0x889c0 `cmp x8,#0x20`=32 字节÷8 [E]）+ `PiP stack cap reached; evicting oldest non-lead panel`（0xaf087）；PipSchedulePromotePanel(ZcPipController*,BOOL)（0x7ae40）+ `PiP panel promoted by pointer-down wid=%u`（0xaeca9）+ `PiP promotion withheld: no frame presented yet`（0xaeb59）；published bounds=unordered_map<unsigned long,PipPublishedBounds>（0x0f5227 mangled）+ PipStackSetPublishedBounds（0x0f57d2） |
| 管线日志 | `legacy capture admitted/returned wid=%u image=%d/stalled/budget exhausted; stopping wid=%u/released wid=%u`（0xace15-0xaeabb）/`NSPanel created hidden mode=%s`（0xaceb5）/`position: x=%.0f y=%.0f (visible-screen anchor)`（0xaeada）/`pip_stop`（0xae516）/`pip_start wid=%u verified=0 replacing=%zu`/`pip_set_enabled(off)`/`pip_dismiss`/`PiP stack cleared (%zu panels, %s)`（0xaed4c）/`PiP completion tore down a mirror that never presented a frame`（0xae554）/`verified capture budget exhausted; stopping wid=%u pending=%d`（0xae43f）/`PiP task completed badge shown; capture frozen`（0xad01d）/freeze·group·badge·move·resize·screen 断言文案族（0xacf07-0xae25b）/事件名 `pip.ownership.probe`（0xaf283）/`pip.drag.apply`（0xaf297）/`pip.frame.present`（0xaf2a6）/`pip.capture.skipped.drag`（0xaf2b8） |
| PipLog | [S] 逐字节：`getenv("ZCODE_CUA_PIP_DEBUG")`（0xaea8c）非空 → `fopen("/tmp/pip-debug.log","a")`（0xaeaa0）→ `fprintf("[%lld] ", time)`（0xaeab3）→ vfprintf → '\n' → fclose（PipLog 0x73aac 反汇编） |
| 通知 | `dev.zcode.cua-helper.pip-frames`（0xacdad）/`pip-input`（0xacdcd）/`pip-input-ownership`（0xacdec）——payload 不可取证 [I] |

## 二、实现说明（生成器 5f 段扩展 + 5d 段改名）

- **类改名**（5 类 + 新增 2 类）：ZcPipController→DroraPipController、ZcPipImageView→DroraPipImageView、
  ZcPipCloseButtonView→DroraPipCloseButtonView、ZcPipCompletionBadgeView→DroraPipCompletionBadgeView、
  ZCodeCuaPasteDataProvider→DroraCuaPasteDataProvider；新增 DroraPipPanelContentView（NSEvent 泵拖拽
  宿主，官方无同名类 [I]）与 5 个 DroraSCStubSC*（SCK 动态调用选择子签名桩，从不实例化）。
  改名只动代码行——注释行保留官方符号引用（[S] 证据不可篡改）。
- **帧泵**：CVDisplayLink 经 dlopen CoreVideo + dlsym 六函数（binding.gyp 不动，官方为直链）；回调结构
  按官方反汇编逐条。节流/限速/双字节遮蔽门/in-flight 门常量全 [E]。
- **verified 管线**：worker（VerifiedPipStartWorker::Execute）内 SCShareableContent 信号量同步解析
  （2s 上限）→ OnOK 建 SCContentFilter（initWithDesktopIndependentWindow:）+ SCStreamConfiguration
  （buildVerifiedConfigurationForContentSize:sourceRect:）→ SCScreenshotManager 首帧 + 500ms [I] 定时
  截帧 + 每帧身份复核（CG 三元组）+ pending 预算熔断（"verified capture budget exhausted"）。
  SCK 不可用/建流失败 → identityVerifiedWindowIdCapture 回退（官方同模式日志）。
- **熔断线程模型**（[E] 官方同构）：连败计数在截帧/回调线程原子累加；仅最终 stop 块投主队列——
  无泵宿主（node）主队列死信 → 面板存活 = 官方 node 形态（[E] 矩阵：官方面板也不自停）。
- **遮蔽门生命周期**：requestHide 先遮旧帧，门在截帧尝试完成（worker 侧，含成功路径）复位；
  presentFrame 内复位为幂等兜底。只在 present 复位会让无泵宿主截帧环停摆（探针实证后勘正）。
- **ownership monitor**：listen-only tap（被动，不注入）→ RunLoopSource → Enable+IsEnabled 复核 →
  publish（官方 exact-point 注入探针 = 安全边界外；替代判据：NSApp isRunning + 面板 windowNumber
  有效 + CGWindowList onscreen，与官方 commit 日志 "panel visible" 语义一致）→ commit（state=2 +
  published bounds + 分布式通知 + 逐字日志）→ 3.5s deadline 失败路径（fail → stop，仅 tap 曾建立时）。
  node 宿主：tap 建立失败（无 TCC）→ ready 恒 false = 官方 [E]；helper 宿主：可 commit 变 true。
- **拖拽**：contentView mouseDown（NSApp 未运行跳过——无泵宿主事件来自短泵 sendEvent，进模态等待
  会挂死 JS 线程，探针实证）→ nextEventMatchingMask 拖拽泵（官方选择子 [S]，untilDate 15s 有界 [I]）
  → enqueue/apply 官方管线（世代/可见性门+累积增量+published bounds+夹边+官方日志）→ mouseUp 后
  post-drag reseed（逐字日志）。双击 → activateTargetForDoubleClick（激活目标 app [I] 语义）。
- **PipStartPanel 替换键**：[E] 复测勘正——官方替换键=windowId（legacy(pid=0,"") 面板被同 wid 的
  verified start 替换，官方 verifiedAsync 后 stack 仍 1；批次 3 的三元组匹配记录据此修正）；
  stopTarget 仍三元组精确匹配（[E] stopTarget(9213,0,"") 关闭 legacy 面板实测）。
- **死锁修复**（探针实证，注释留档）：PipStartPanel 持 g_pipMutex 同步调 stopOnUI（尾清 published
  bounds 再锁同 mutex）→ 自锁；改为锁外停面。
- **SCK 回调所有权**（探针实证）：captureImageWithFilter 回调的 CGImageRef 非调用方所有，直接释放=
  过度释放 EXC_BREAKPOINT（node-2026-11-20-152319.ips）→ CGImageRetain 自持。
- **选择子勘正**（探针实证）：SCWindow 身份选择子为 owningApplication（官方 msgSend 存根 [S]），
  自造 owningApplicationPID 在真类上 NSInvalidArgumentException 崩溃。

## 三、行为对照（全部本 ask 实测，进程隔离双跑 diff）

| 检查 | 命令/方法 | 结果 |
| --- | --- | --- |
| 双 addon 同进程加载 | node dual_load.mjs（官方+自建 require 同进程） | 双 OK 136 exports，**无 ObjC 类冲突警告**（上轮 ZcPipController 冲突消除）；pipIsRunning/StackCount/IsInteractionReady/GetLeadTarget 形态一致 |
| 垃圾参矩阵 26 项 | node matrix.mjs（18 导出全垃圾形态+7 TypeError 文案） | **26/26 一致**（含 pipStartVerifiedAsync 恒 Promise resolve false、pipTaskCompleted('g','x') TypeError 逐字等） |
| 真读矩阵 31 步 | node real_one.mjs 双跑 diff（setEnabled/start/restart/enabled off/on/taskCompleted/freeze/beginTurn/stopTarget/dismiss/clearDismissed/verifiedAsync/composite/stopTarget 命中/pipStop 收尾） | **31/31 逐行一致**（含官方 verifiedAsync=true、composite 替换、stopTarget(0,"") 关 legacy） |
| 1×1 测试图渲染 | render2.mjs：pipStart(120×152) → CGWindowList 面板探针 → screencapture -l<面板wid>（仅自建内容）→ 与源窗直采逐点比对 | 面板 `layer=3 onscreen=1 120x152 @右上角`；6/6 采样点像素一致（面板忠实镜像测试窗内容=帧管线真捕获真呈现） |
| CVDisplayLink 帧泵 | ZCODE_CUA_PIP_DEBUG=1 跑真读矩阵后统计日志 | admitted=18 / returned image=1 ×5 / frame.present ×5 / CVDisplayLink started ×5——真实帧循环运行 |
| 熔断机械（帧失败） | breaker_legacy.mjs：start→2s→杀测试窗→30s 轮询 | kill 后截帧环持续失败（image=0 ×13 连败累积，2.3s 节奏=2s 调度限速 [E]）；终停块主队列死信=官方 node 形态 |
| 熔断机械（SCK 停滞预算） | breaker.mjs：verifiedAsync→杀测试窗 | `verified capture budget exhausted; stopping wid=9245 pending=3` 逐字触发（SCK 回调在无屏录 TCC 宿主停滞=官方该日志的存在场景）+ once 守卫不重复 |
| PipLog 官方形态 | ZCODE_CUA_PIP_DEBUG=1；/tmp/pip-debug.log | `[%lld] ` 时间前缀+逐字文案（pip_start/NSPanel created hidden mode=/position:/legacy capture admitted/returned/ownership probe took/pip.ownership.probe/CVDisplayLink started/…） |
| 编译 | node-gyp configure + make Release/ax_native_mac_rebuilt.node | mac target **0 error**（8 警告：6 个既有 + unused PipSCKAvailable/PipNotePanelClosed 良性） |
| 补丁脚本幂等锚 | python3 batches/pip-frame-stream.py <副本> | 21 锚全部命中（对当前生成器 5424 行基线；打补丁后 6967 行） |

## 四、已知分歧与未验证项（limitations，如实）

1. **SCStream/SCScreenshotManager 路径探针环境不可观测**：本机 node 无屏幕录制 TCC →
   captureImageWithFilter 回调停滞（shareableContent 列表可用、capture 不可用）——verified 连续帧
   管线按官方反汇编+选择子复刻，标 [I]；截帧周期 500ms、queueDepth=3、showsCursor=NO 为 [I] 取值
   （官方仅可见 setWidth/Height/QueueDepth/SourceRect/ShowsCursor 选择子集合）。
2. **官方 exact-point 合成注入握手未复刻**（安全边界：真实输入注入禁做）：
   prepareSyntheticPointerDownAtPoint:/publishInteractionReleaseOwnershipAtPoint:/invalidateSyntheticPointerDownReservationLocked/
   down REJECTED…/down UNCLAIMED-PRESS REJECTED…/PiP synthetic admission sample… 文案族与
   handleInteractionEventType 的合成事件预约匹配逻辑——commit 判据以「NSApp 泵 + 面板 onscreen」
   替代（官方 commit 日志即 "panel visible" 语义）；注入侧文案未实现（清单登记）。
3. **熔断终停在无泵宿主不可观测**：30 连败/3 连败的 stop 块在主队列——node 宿主死信（面板存活、
   日志不出）＝官方 node 形态（官方面板同样不自停，[E] 矩阵佐证）；完整停面仅在 pumped 宿主可达，
   未做端到端。**3 连败身份熔断未直接触发**（需同 wid 身份翻转场景：杀 app 后同 wid 被他进程复用，
   不可安全编排）——机制与帧熔断同族（同守卫结构+同常数），常量经反汇编逐条核对。
4. **2s 调度限速的存储条件**（每调度 vs 每失败）未能从反汇编完全定死：按「每调度」实现（探针观测
   2.3s 失败节奏与其一致）；与 lead 200ms 节流的叠加交互（200ms 节流实际被 2s 限速掩盖）[I]。
5. **pipIsInteractionReady 在 helper 宿主变 true 的端到端未验证**：需 Electron helper（NSApp 泵）+
   辅助功能 TCC 宿主；机制就位（tap 建立→publish→commit(state=2)→isInteractionReady 五条件链 +
   3.5s deadline + 官方逐字日志族），node 宿主恒 false 与官方 [E] 一致。
6. **distributed notification payload 官方不可取证** → userInfo nil（通知名逐字 [S]）。
7. **signpost 事件名承载**：pip.ownership.probe/pip.drag.apply/pip.frame.present/pip.capture.skipped.drag
   （[S] 逐字）以 PipLog 行承载 [I]（官方疑为 os_signpost 事件名，未实现 signpost）。
8. **NSAssert 以「PipLog+提前返回」代中止**：官方 release 带活跃断言（文案在案）；代中止防探针宿主
   崩溃，主线程调用路径在本实现中恒满足（不改变可达行为）。
9. **拖拽/close 点击/双击在 node 宿主不可达**（无 AppKit 事件泵，短泵 sendEvent 会被 NSApp isRunning
   门拦下）——官方同形态（官方交互也只在 pumped 宿主活）；AppKit 泵交互逻辑经编译+结构对齐，未做
   真实拖拽运行时验证（需注入鼠标=安全边界外）。
10. **VerifiedPipStartWorker.scWindow_ 在 OnError 路径未释放**（罕见路径泄漏，登记）；栈 cap 逐出在
    无泵宿主下 stopOnUI 死信（victim 面板残显至进程退出，同官方无泵形态）。
11. **官方 "NSPanel created hidden mode=%s" 的 mode 串值不可取证** → legacy/verified/verified-fallback
    [I]；`PiP stack cleared (%zu panels, %s)` 的 reason 串同理（取 pip_stop_all）。
12. 测试窗口 app 自退（20 分钟 Timer）在本轮两次被误判为"窗口消失"——已确认非本域副作用
   （/tmp/pip_target.swift 源码 Timer.scheduledTimer 1200s exit(0) 在案）。
13. **域内未复刻登记（2026-11-20 盘点缺口裁决，③类 deferred——详见
   batches/inventory-cleanup.md 登记表 10/11/12 条）**：①PiP 内部测试钩子字面量族
   12 个（pipSimulate*/InteractionTestPanel/projectFrameContentForTest 等——ZcPipController
   内部方法非 NAPI 导出，方法体未取证）；②ZCodeOneShotStreamOutput 委托类七方法
   （官方 __objc_classname 独有；本域已核实 verified 主路径=SCScreenshotManager 定时
   截帧，OneShot 触发路径未取证）；③ZcPipController 官方独有方法 103 个（nm 实测
   116 vs 31，估 ~1550 行，含 simulate* 8 测试钩子/NSWindowDelegate 三事件）——最大
   单块，留 PiP 域专项批次。

## 五、遗留物

- 演练目录 `/tmp/pip-frame-stream-rehearsal/`（生成器副本/补丁产物/编译树/探针脚本/面板像素样本）
- 证据日志 `/tmp/pip-debug.log`（5.4KB，ZCODE_CUA_PIP_DEBUG=1 运行产物）
- 测试窗 `/tmp/pip-test.app`（批次 3 遗留复用，已 osascript quit）
