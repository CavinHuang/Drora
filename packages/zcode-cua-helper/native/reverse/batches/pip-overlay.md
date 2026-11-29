# PiP 画窗域 对照清单（批次3 · 2026-11-20）

域范围：`pipStart(Verified/VerifiedAsync/VerifiedCompositeAsync)` / `pipStop(StopTarget)` /
`pipSetActiveGroup` / `pipFreezeGroup` / `pipGetLeadTarget` / `pipBeginTurn` /
`pipTaskCompleted` / `pipClearDismissed/Dismiss/IsDismissed/IsRunning/IsInteractionReady/SetEnabled/StackCount` —— 共 18 个 JS 导出。

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原记「sha 对齐 3.17.2 parity 锚」为旧基准）
- 自建 addon：本仓 `reverse/build/Release/ax_native_mac_rebuilt.node`（补丁演练产物，2026-11-20 12:1x 构建）
- 行为对照法：node 直调双 addon 同输入比形态（垃圾参/真读）；真读目标=自建 1×1 像素 PNG 测试图窗口
  （`dev.zcode.pip-test` bundle，120×120，非真实屏幕内容）；overlay 渲染验证用 CGWindowList
  （layer/onscreen/bounds）+ `screencapture -l<wid>` 像素采样。
- 每行 [E]=双 addon 探针实测（2026-11-20）；[S]=官方二进制 strings/符号逐字；[I]=证据族推断。

## 一、二进制取证（官方 strings/符号，[S]）

python3 对官方 .node 提取 593 条 PiP 相关字符串/符号，关键结论：

| 类别 | 官方证据（逐字） |
| --- | --- |
| ObjC 类 | `ZcPipController` `ZcPipImageView` `ZcPipCloseButtonView` `ZcPipCompletionBadgeView`（`_OBJC_CLASS_$_` 族 4+4 条） |
| Controller 方法 | `startLegacyWithWindowId:width:height:` `startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:` `startWithVerifiedWindowId:expectedPid:expectedBundleId:sourceSize:width:height:` `stop` `presentFrame:` `freezeCapture` `showTaskCompletionBadge` `setGroupHidden:` `startInteractionMonitor` `isInteractionReady` `createPanelForVerifiedMode:` `layoutCloseButton` `refreshVerifiedCompositeWindow:actualWindowId:` `syncVerifiedGeometryToSourceBounds:` `windowDidMove/Resize:` `screenParametersDidChange:` 等 90+ |
| Controller ivar | `_panel _imageView _closeButton _completionBadge _displayLink _verifiedWindow _verifiedFilter _verifiedConfiguration _windowId _presentationWindowId _actualWindowId _expectedPid _expectedBundleId _width _height _requestedWidth _requestedHeight _running _groupKey _groupHidden _taskCompleted _hasPresentedFrame _consecutiveCaptureFailures _generation _identityFailureEpoch _appkitPumpLease` 等 90+ |
| 内部函数 | `PipPromotePanel` `PipDismissPanel` `PipStopAllPanels(const char*)` `PipStartResolvedVerifiedWindow(SCWindow*,…)` `PipStackPushFront/Contains/Remove/Count/PromoteImmediately` `PipGroupIsActive` `PipTargetKey` `PipIsTargetDismissed` `PipClearTargetDismissalsForGroup` `PipFindPanelForVerifiedPresentation` `PipRunOnMainSync` `PipRunOnMainSyncInt64` `PipStartLegacy` `ClampPipBoundsToVisibleScreens` `VerifiedPipStartWorker(Napi AsyncWorker)` |
| TypeError 文案 | `pipStopTarget requires windowId, pid, bundleId` `pipSetActiveGroup requires a group string` `pipBeginTurn requires a group string` `pipTaskCompleted requires group, success` `pipFreezeGroup requires a group string` |
| 日志串 | `pip_start wid=%u verified=0 replacing=%zu` `pip_stop_target wid=%u pid=%d stopped=%d` `pip_set_enabled(off)` `pip_dismiss` `pip_stop` `verified pip stacked presentation=%u actual=%u pid=%d generation=%llu panels=%zu` `verified pip presentation dismissed; skipping presentation=%u actual=%u pid=%d` |
| 通知名 | `dev.zcode.cua-helper.pip-frames` `dev.zcode.cua-helper.pip-input` `dev.zcode.cua-helper.pip-input-ownership` |
| JS 面未导出钩子 | `pipGetWindowBounds` `pipSetLiveLegacyCaptureDelay` `pipGetLiveLegacyCaptureDiagnostics` `pipGetStackTargets` `pipStartInteractionTestPanel` `pipMoveInteractionTestPanelToPoint` `pipSampleInteractionOwnershipAtPoint` `pipVerifyInitialHitSurface` `pipEvaluateDoubleClickActivation` `pipSimulate*`×6（符号表存在、导出面无——自建同样不导出） |

## 二、官方运行时行为矩阵（[E] node 直调实测）

垃圾参矩阵（探针 `/tmp/pip_probe.mjs`，双 addon 同输入 50 项逐项一致）与真读矩阵（测试窗
wid=8849/8857/8862/8863/8897/8898，pid 对应，bundle=`dev.zcode.pip-test`）：

| # | 调用 | 官方实测 | 自建实测 | 一致 |
| --- | --- | --- | --- | --- |
| 1 | `pipIsRunning()` 初始 | `false` | `false` | ✅ |
| 2 | `pipStackCount()` 初始 | `0` | `0` | ✅ |
| 3 | `pipGetLeadTarget()` 初始 | `null` | `null` | ✅ |
| 4 | `pipIsDismissed()/IsInteractionReady()` 初始 | `false`/`false` | 同 | ✅ |
| 5 | `pipStop()/Dismiss()/ClearDismissed()` | `true`×3 | 同 | ✅ |
| 6 | `pipSetEnabled(true/false/无参/'x')` | `true`×4（垃圾参不改门，恒 true） | 同 | ✅ |
| 7 | `pipSetActiveGroup('g1')` 合法 | `true` | `true` | ✅ |
| 8 | `pipSetActiveGroup()` / `(42)` | TypeError `pipSetActiveGroup requires a group string` | 同文案 | ✅ |
| 9 | `pipBeginTurn('g1')` / 垃圾 | `true` / TypeError `pipBeginTurn requires a group string` | 同 | ✅ |
| 10 | `pipTaskCompleted('g1',true)` / `('g1')` / `('g1','x')` / `()` | `true` / TypeError `pipTaskCompleted requires group, success`×3 | 同 | ✅ |
| 11 | `pipFreezeGroup('g1')` / `(3.5)` | `true` / TypeError `pipFreezeGroup requires a group string` | 同 | ✅ |
| 12 | `pipStopTarget(1,2,'com.x')` / 全部垃圾形态 | `true` / TypeError `pipStopTarget requires windowId, pid, bundleId`（缺任一必抛） | 同 | ✅ |
| 13 | `pipStart()` / `('a')` / `(BAD)` / `(BAD,64,64)` / `(BAD,64,64,'extra')` | 全 `false`（**无 TypeError**） | 同 | ✅ |
| 14 | `pipStartVerified()` / `('a')` / `(BAD,pid,bid[,w,h])` | 全 `false`（同步布尔，无 TypeError） | 同 | ✅ |
| 15 | `pipStartVerifiedAsync()` 无参/垃圾/`(BAD,999999,'nonexistent.bundle',64,64)` | 恒 `Promise` → resolve `false`（探针 fmt 的 `boolean false` 为 await 后值；5 轮进程复测恒 Promise，首误读"同步 false"系探针解析假象） | 恒 `Promise` → resolve `false` | ✅ |
| 16 | `pipStartVerifiedCompositeAsync()` 垃圾/不存在窗 | 恒 `Promise` → resolve `false` | 同 | ✅ |
| 17 | `pipSetEnabled(true)` 后 `pipStart(真窗,120,120)` | `true`；overlay 真显示（CGWindowList：`layer=3 onscreen=1 120x121 @右上角`，owner=node） | `true`；overlay 真显示（`layer=3 onscreen=1 120x120 @ (1376,49)`，像素采样 (250,202,205)=红色测试图） | ✅ |
| 18 | start 后 `pipIsRunning()/pipStackCount()` | `true`/`1` | 同 | ✅ |
| 19 | start 后 `pipGetLeadTarget()`（legacy） | `{"window_id":8849,"pid":0,"bundle_id":""}`（键序 window_id,pid,bundle_id；legacy pid=0/bundle 空串） | `{"window_id":8897,"pid":0,"bundle_id":""}` 同构 | ✅ |
| 20 | start 后 `pipIsInteractionReady()` | `false`（成功面板后 8×300ms 仍 false） | `false`（恒，见分歧 3） | ✅ |
| 21 | 同窗重复 `pipStart` | `true`，stack 仍 1（`replacing=%zu` 替换不叠层） | 同 | ✅ |
| 22 | `pipStopTarget(真窗,pid,bid)` 对 legacy 面板(pid=0) | `true` 但不关（身份三元组不匹配） | 同 | ✅ |
| 23 | `pipDismiss()` 后 | `pipIsDismissed()=true`、running=false、stack=0、lead=null | 同 | ✅ |
| 24 | dismissed 后 `pipStart` | `false`（进程级粘性全局拒） | 同 | ✅ |
| 25 | `pipClearDismissed()` 后 `pipStart` | `true` 恢复 | 同 | ✅ |
| 26 | `pipStartVerifiedAsync(真窗,错bundle)` / `(真窗,错pid)` | Promise → resolve `false`，stack 0 | 同 | ✅ |
| 27 | `pipStartVerifiedAsync(真窗,真pid,真bid,120,120)` | Promise → resolve `true`（SCK 链路 node 环境下不稳，成功样本已取证）；lead 全填充 `{"window_id":8857,"pid":72446,"bundle_id":"dev.zcode.pip-test"}` | Promise → `true`（CG 同步解析稳定）；lead 全填充同构 | ✅（成功率差异见分歧 2） |
| 28 | `pipStartVerifiedCompositeAsync(pwid,wid,pid,bid[,w,h,group])` | Promise → `true`；stack +1；lead=新窗 | 同 | ✅ |
| 29 | 双窗叠层（W1 async + W2 composite） | stack `2`，lead=W2 | 同 | ✅ |
| 30 | `pipStopTarget(W1,真pid,真bid)` 命中 | 关 W1：running 保持 true（W2 在）、stack 2→1、lead=W2 | 同 | ✅ |
| 31 | `pipSetEnabled(false)` 时有活动面板 | 面板全关（running→false、stack→0） | 同 | ✅ |
| 32 | enabled=false 时 legacy `pipStart` | `false` | 同 | ✅ |
| 33 | enabled 门默认值 | 默认 true（未 setEnabled 时 legacy start 可成功；`pip_set_enabled(off)` 日志证实门存在） | 同（`g_pipEnabled=true` 初值） | ✅ |
| 34 | group 系对栈/lead 的影响 | `setActiveGroup/BeginTurn/TaskCompleted/FreezeGroup` 全 `true`，stack/running 不变 | 同（freeze=组面板 orderOut 隐藏、taskCompleted=徽章显示，视觉层 [I]） | ✅ |

## 三、实现说明（自建 5f 段结构）

- ObjC 四类按官方符号逐字命名：`ZcPipController/ZcPipImageView/ZcPipCloseButtonView/ZcPipCompletionBadgeView`；
  ivar 族 `_panel/_imageView/_closeButton/_completionBadge/_frameTimer/_windowId/_actualWindowId/_expectedPid/_expectedBundleId/_width/_height/_running/_groupKey/_groupHidden/_taskCompleted/_hasPresentedFrame/_consecutiveCaptureFailures`。
- 窗口形态：`NSPanel` borderless、`NSFloatingWindowLevel`（[E] 官方 overlay 实测 CG layer=3）、clearColor 非 opaque、
  shadow、`CanJoinAllSpaces|FullScreenAuxiliary`、`hidesOnDeactivate=NO`；初始位置主屏可视区右上角 margin 16（[I]，
  官方实测也在右上角区域）；`ClampPipBoundsToVisibleScreens`（[S] 同名函数）夹边。
- 帧链路：`CGWindowListCreateImage(IncludingWindow)`（0=宽高时源 bounds 等比缩到最长边 320 [I]）→
  `presentFrame:` → `[window display]` + 主线程短泵（`PipPumpMainTick`：nextEvent drain 一拍 + `updateWindows`，
  对齐官方 `_appkitPumpLease` 惰性提交语义——无泵宿主窗口停在 0x0/onscreen=false 的实证修复）。首帧同步 present
  （start 调用线程=宿主主线程）；后续帧 dispatch 定时器后台 CG 截帧→限流投宿主主队列（无泵宿主死信=与官方
  displayLink→main 同构；限流计数防积压）。
- 线程模型（踩坑实证，均记录在生成器注释）：
  1. ObjC 类声明不能出现在匿名 namespace 内（"may only appear in global scope"）→ 5f 段整体置于 namespace 外，
     首尾 `} // namespace` / `namespace {` 包夹；`static` 在全局作用域同为内部链接，语义不变。
  2. 仅前向声明跨作用域会产生"未定义内部符号"（node-2026-11-20-120457.ips 崩溃：Mac_pipIsRunning 调 0x0）
     → `Mac_pipIsRunning/Mac_pipStackCount` 整体挪入 5f 段，与状态函数同作用域。
  3. NSWindow 只能宿主主线程实例化（`NSWindow should only be instantiated on the main thread!` 断言，
     2026-11-20 实证）→ UI 全部在 JS 调用线程（=主线程）执行；worker（`VerifiedPipStartWorker`，[S] 官方同名类）
     Execute 只做纯 CG 门检查，OnOK（JS 主线程）才建面板。
  4. `[NSApp run]` 在非主线程 SIGTRAP（`NSUpdateCycleInitialize`）→ 不跑 NSApp run；主线程 dlopen 时静态构造
     触达 sharedApplication（`pthread_main_np` 守卫）。
  5. 帧与 `presentFrame:` 的 CGImage 所有权单点释放（双重释放曾致 EXC_BREAKPOINT，121856.ips）。
- verified 身份解析：官方走 SCWindow（ScreenCaptureKit）；自建用 CGWindowList+NSRunningApplication 等价身份三元组
  （windowId 存在 + ownerPid 匹配 + bundleId 匹配），JS 形态面一致，零新 framework 依赖（binding.gyp 不动）。

## 四、已知分歧与未验证项（limitations）

1. **`pipStartVerified`（同步版）成功路径分歧**：官方 node 直调恒 `false`（主队列死信超时，官方
   `uint64_t deadline` 参数即该超时）；自建在宿主主线程直启身份匹配即 `true`。这是"官方能力还原"（官方在
   有泵宿主同样成功）而非形态偏差；垃圾参/身份不匹配路径两边同为 `false`。P6 真机（Electron helper 宿主）
   复核官方同步版行为后可确认。
2. **verified async 成功率差异**：官方走 SCK 异步链路，node 宿主下多数 resolve false（成功样本已取证但不稳定）；
   自建 CG 同步解析身份匹配稳定 resolve true。resolve 值语义（false=拒绝/true=启动）一致，成功率是链路实现差异。
3. **`pipIsInteractionReady` 恒 false**：官方语义=interaction ownership monitor 就绪（合成保留/握手/ownership
   probe，node 直调恒 false 实测）；自建未实现该机制（P6），恒 false 与官方 node 形态一致，但 helper 真实
   宿主中官方可变 true、自建不会。
4. **interaction/SCStream 高级面未实现**：拖拽面板、close 按钮事件（无 NSEvent 泵不可达）、SCStream 实时帧流
   （自建为 CG 定时截帧 ~10fps）、`_identityFailureEpoch` 连续身份失败熔断（官方 ivar 实锤、阈值不可取证；
   官方疑似存在 per-window 粘性失败——4 次错身份后正确身份仍 false 的观察样本，自建无此熔断）。均 P6 真机收尾。
5. **未验证项**：离屏窗口（如 pid 705 QQLive 的 offscreen 窗）作 pipStart 目标（避免截真实内容未测）；
   `pipStart(BAD,64,64,'extra')` 第 4 参 group 在官方 legacy 面的实际消费（形态对齐 false/true 已验）；
   官方 `dev.zcode.cua-helper.pip-frames` 分布式通知的自发面（自建未发通知——JS 可见面无消费者）。
6. **测试窗口遗留**：`/tmp/pip-test.app`（自建测试目标，1×1 像素图）与 `/tmp/pip_target.swift` 为验证产物，
   已 pkill 清理进程；文件保留供 P6 复验。
