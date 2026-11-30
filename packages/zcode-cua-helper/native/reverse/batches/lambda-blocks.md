# lambda 回调结构化（lambda-blocks）对照清单（2026-11-21 批次 7）

- 官方：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
  （sha256 `a468e3b1…`，3.18.2）
- 自建基线：`build/Release/ax_native_mac_rebuilt.node`（838,936B，生成器 14159 行批次基线）
- 取证：`otool -tV` 反汇编（/tmp/official_disasm.txt）+ `nm -p` 符号表 + python3 cfstring
  反解 + 立即数 struct 复算（0.95 / 2s / 250ms / 100ms / 8ms / 0x004）
- 演练：`/tmp/lambda-blocks-502`（生成器副本 → `batches/lambda-blocks.py` 8 补丁 →
  重生成 .mm → node-gyp 全新构建 → 双 addon 对照回归）

## 一、盘点结论（nm block_invoke 形态差集）

官方 99 个 `block_invoke` 符号 vs 自建 72 个。逐名归一（Zc↔Drora、Pip↔Mac_pip 前缀差）
后分三类：

1. **等价承载（自建已用真 block，符号名因承载函数改名而异）——不动**：
   pip_stop_target/pip_begin_turn/pip_task_completed/pip_freeze_group/
   pip_set_active_group/pip_is_interaction_ready 族（PipRunOnMainSync 块）、
   PipStartLegacy↔PipStartPanel、PipDismissPanel、PipSchedulePromotePanel
   （官方块体=锁内栈前插，自建 PipPromotePanelNow 函数承载，块外壳均在）、
   ResolveVerifiedWindow 完成块↔PipSCKResolveSCWindow completionHandler+信号量、
   EnsureGhostInit↔GhostEnsureInit、GhostClickRippleInternal（涟漪 500ms 移除块）、
   OpenApplicationInBackground(Async)、SyntheticFocusGuard、Pasteboard Begin/Finish。
2. **本批改写（官方真 block，自建为直调/缺位等价承载，行为/时序有差）**——R1-R4，见 §二。
3. **登记不追（编译器分裂 / 他域裁定 / 裁禁面 / 缺位特性）**——见 §三。

补丁后自建 72→**75** 个 block_invoke：新增
`___50-[DroraPipController activateTargetForDoubleClick]_block_invoke`、
`___54-[DroraPipController performInteractionOwnershipProbe]_block_invoke_2`、
`___62-[DroraPipController adaptSourceRectModeFromFrame:generation:]_block_invoke`
——与官方对应方法逐一同名族收敛（activateTarget 官方 1↔自建 1；probe 官方
_invoke+_2 ↔ 自建同；adapt 官方 1↔自建 1；完成回调块体在既有
captureVerifiedOnce 块内接线，不新增符号）。

## 二、改写四项（真 block 化；行为等价底线）

### R1 activateTargetForDoubleClick（0x7b138 / block_invoke 0x7b1d4）

旧稿：同步直调 activateWithOptions（无块、无 terminated 门、无 AX 提窗、无
actualWindowId 优先）。官方：

- 门：`expectedPid`(w19) + 窗口号（`actualWindowId` 非零取之，否则 `windowId`）→
  pid>=1（0x7b168/0x7b1cc `cmp #1`）
- 栈块 {pid(+0x28), wid(+0x24)} → `dispatch_async(__dispatch_main_q)`（0x7b1ac）
- 块体：autoreleasepool → `NSRunningApplication runningApplicationWithProcessIdentifier:`
  → nil/`isTerminated` 跳过 → `activateWithOptions:1`（NSApplicationActivateAllWindows）
  → wid!=0 时 AX 提窗：`AXUIElementCreateApplication(pid)` →
  `AXUIElementCopyAttributeValue(app,"AXWindows")`（cfstr@0xb5678 逐字，python 反解）
  → CFArray 门 → 逐项 `AXUIElementGetTypeID` 过滤 → `_AXUIElementGetWindow`==wid →
  `AXUIElementPerformAction(elem,"AXRaise")`（cfstr@0xb5af8）→ CFRelease 双清。
- 时序差（旧稿同步 vs 官方异步）+缺位 AXRaise 全额补齐；[I] AX 提窗真机双击
  路径不可观测（TCC+真实面板），按反汇编逐块写全。

### R2 adaptSourceRectModeFromFrame:generation:（0x7f774 / block_invoke 0x7fd44）

**勘误**：批次 pip-controller-runtime.md（L41/L104）登记的「中线 8 像素 alpha 全
<0x28」为形态误读。反汇编实证：宽高各**截断 96**（csel `min(w,0x60)`，小帧原样、
大帧降采样——0x7f7ec/0x7f7f4）→ DeviceRGB 位图（0x4001；缓冲 0x9000=96×96×4）→
kCGBlendModeCopy 绘制 → **全帧包围盒**（alpha>=0x28 记 minX/minY/maxX/maxY，初值
-1；无不透明像素 tbnz #0x3f 早退）→ fillW/H=(max-min+1)/cap → 双 **>=0.95**
（0x3fee6666666666666，`struct.unpack('>d')` 复算=0.95）满铺 → +0xb70 计数 stlr
清零返回（0x7fcf8）；任一 <0.95 → ldar(+0xb68) 去抖截止门 → ldumax(+0xb70) 旧值
<=1 门 → stlr 截止=now+0x77359400(2s) → ldarb/stlrb 模式位翻转（新=1&~旧）→
逐字日志 0xadf5a → **弱引用块**（objc_initWeak+copyWeak 捕获 {weak self,gen}）→
dispatch_async(main)（0x7fce0）。块体（0x7fd44）：loadWeakRetained →
`acceptsGeneration:` → `verified` → `refreshVerifiedCaptureSource` → release。

- 旧稿无刷新块、无计数门、时间戳非原子；本批一并补齐（ivar 三件 atomic 化对齐
  ldar/stlr/ldumax 序；MRR 禁 `__weak` 声明 → malloc 弱单元+objc_initWeak/
  loadWeakRetained/destroyWeak 手工承载，运行时调用族与官方块 helper 同源）。
- [I] +0xb70 递增写点不在本函数（未定位；恒 0 时门恒过，2s 去抖主导）；
  [I] 翻转后 sourceRect 消费接线（setSourceRect 侧）非本批域（§三.11）。

### R3 performInteractionOwnershipProbe 重探环（block_invoke_2 0x77c4c）

- 样本落库尾（0x7752c-0x775a0）：官方栈块 {strong self,serial,gen,pt} →
  `dispatch_after(250ms=0xee6b280, [self +0xf0 所有权队列])`；块体锁内五门
  （serial+0xa18 未变 / gen+0xf8 ldar 未变 / active+0x104 / boundsValid+0x600==1 /
  已发布面含捕获点）→ 解锁 → 尾调 `scheduleInteractionOwnershipProbeAtPoint:
  generation:`。旧稿为直调 perform 简单块——行为差：官方环每拍 serial 自增+重走
  调度门（100ms 限速/在飞位/外扩半宽样本作废），新调度抢环时旧环让位。
- 补「查询期被超越」追赶块（0x774a8 `b.ne 0x775e8`-0x776d4）：serial 查询期间被
  新调度超越且新环有效（槽位 epoch==当前 gen+active+boundsValid）→
  `dispatch_after(100ms=0x5f5e100, QOS 0x11 全局队列, 简单 perform 块@0x77c44)`。
  场景：新 schedule 因在飞位被本探针占用未派发——旧稿纯 return 无人续探。
  【勘误于批次 8·recheck7】w20 门定谳（寄存器源已全溯）：w20=CGRectContainsPoint
  (已发布面, **槽位点** +0xa30/+0xa38 最新调度点) 结果（0x77630 `mov x20,x0` /
  0x77648 `cbz w20`，解锁后判）——[I]「本环仍持在飞位 `_probeScheduled!=0`」承载
  作废；另补 +0xa10 重挂写（0x77634 `strb w0`=含点结果——含点置 1 为追赶块占
  在飞位/不含点清 0；三门失败 0x776ec 清 +0xa10）。勘正落点=生成器（recheck7
  G2）+ lambda-blocks.py P5_NEW（B2，防重放回退）。
- 既有 CAS 失败路径（0x775a8：serial 未变→清 +0xa10）与旧稿逐位一致，不动。

### R4 captureVerifiedOnceWithFilter 完成回调对齐（block_invoke_3 0x82bf4 族）

- 官方完成块：error 非空（cbnz x22）→ 帧失败路径；`ImageHasVisiblePixels(image)`
  为假 → 帧失败；真帧 → `noteDisplayLinkFrameSuccess` →
  `adaptSourceRectModeFromFrame:generation:`（回调线程位——重扫描不占主）→
  `enqueueImageForPresentation:generation:`。
- `ImageHasVisiblePixels`（0x74664）逐条复刻（插 @implementation 前文件作用域）：
  nil/零尺寸→假；宽高各截断 32（csel min(w,0x20)）→ DeviceRGB 位图（0x1000 缓冲）
  → kCGBlendModeCopy 绘制 → 逐字节扫描（偏移 3 步长 4=RGBA alpha）>0xf(15) 即真
  （ccmp 早退族）。旧稿缺像素门且 **adapt 方法无任何调用点**（悬空方法）——本批
  接线；主队列 enqueue 块（PipEnqueueImageOnMain）保留为 enqueue 承载。
- 0x82cf4 `+0x28==0xa` → 刷新块（block_invoke_4@0x82d8c：weak self+gen →
  acceptsGeneration → refreshVerifiedCaptureSource）：ivar +0x28 身份未定（stop 面
  复位族 +0x19/+0x1c/+0x50 之外），**登记不接**（§三.10）。

## 三、登记不追（形态差/他域/裁禁/缺位——依据）

1. **编译器克隆/EH 分裂**：官方 `.NNN`（scheduleWindowIdCapture `.37`=invoke 克隆；
   startWithVerifiedWindow `.173/.175/.176/.177`；CaptureWindowImageViaSCE
   `.478/.480/.482` vs 自建 `.1128/.1132`）与 `.cold.N`（schedulePendingPresentation
   ×3、startWithVerifiedWindow ×1）——纯形态差，行为无义。
2. **startWithVerifiedWindow 块族（8 符号 vs startResolvedVerifiedWindow 2）**：
   官方 block_invoke（0x82248 SCStream 帧处理器：拖拽跳过 signpost
   "pip.capture.skipped.drag"/+0xb50/+0xb51 门/栈扫）与截帧载体=SCStream 常驻流；
   自建=SCScreenshotManager 定时单发（批次 sck-frame-stream 裁定形态，[S] 注记），
   块外壳（completionHandler/dispatch_async/dispatch_source handler）齐备。
3. **prepareSyntheticPointerDownAtPoint: 双块 + handleInteractionEventType _2.._5**：
   合成注入握手路径（批次 pip-frame-stream 裁禁做——恒 0/观察子集）；块体属
   banned 域，不追。
4. **pip C 面 main-affinity 族**（pip_stop/pip_dismiss/pip_clear_dismissed/
   pip_set_enabled：官方 `isMainThread?直调:dispatch_sync(main,块)`）：
   自建以 PipRunOnMainSync(bool 块)+PipStopAllPanelsOnUI 警告兜底承载——node
   无泵宿主 dispatch_sync 必死锁，批次 pip-* 已裁定宿主模型分歧（生成器
   7899-7906 注记），行为面双 addon 实测一致（§四 48/48）。
5. **PipRunOnMainSync 模板族**：官方 FvvE/FbvE/FxvE 多模板 + dispatch_sync 无超时；
   自建单 bool 模板 + group-wait 2s 超时（无泵宿主 false 同构，7899 注记裁定）。
6. **ProvidedPasteReadWorker::Execute RunOnMainThreadSync lambda**
   （0x505b8）：pasteboard 批次以 changeCount 轮询+ProbeMainPumped 等价承载
   （[E] 406ms 实测），域归 pasteboard_provided。
7. **ResolveVerifiedFallbackSizeBeforeDeadline 块**（0x92398：autoreleasepool →
   CopyLiveWindowSizeForIdentity → 锁内写共享结果（+0x71 ok/+0x78 size/+0x70 done）
   → condvar notify_one → 全局 0xbc668 stlrb 清）+ VerifiedFallbackWindowQueryResult
   （魔数 0x32AAABA7/0x3CB0B1BB 同 QueueBlockerState 族）：**缺位特性**（自建
   fallback 用静态 320×240），域归 verified 回退（pip-methods/verified-start），
   全反汇编证据留档于此供该域取用。
8. **ghost 族块**（PublishGhostMove 0x5ca64/PublishGhostClick 0x5cc74/
   BeginGroupIdleFade 0x70754/UpdateGhostDuringDrag 0x4eec4/ScheduleVisibilityProbe
   ×2 0x6f970/0x6fac4/ghost_cursor_show_focus_rect 块 0x628ac——removeFromSuperlayer+
   0xbc294 计数+0x004 alpha 门 0x3f70624dd2f1a9fc 复算）：ghost 批次（ghost/
   ghost_animation/ghost_render）已按 r2-r10 探针改写为状态机引擎并 [E] 验证，
   域归 ghost，不在本批翻写。
9. **0xbc6c0 栈世代字节**：pip_stop/pip_dismiss/pip_set_enabled(off)/stop-all 逐出
   （stsetb 1）+ VerifiedPipStartWorker 入口/出口 ldarb 比对（0x90e7c/0x91380）+
   swpl 抢占（0x907d4）=「解析期间栈被清空」世代门。自建 worker 门
   （enabled/dismissed/target/身份）无此世代位——域归 verified-start admission
   （focus-guard-bg-worker WorkerAdmissionLease 同族，登记联动）。
10. **R4 刷新触发 +0x28==10**（0x82cf4 ldarb → dispatch_async(main) block_invoke_4）：
    ivar +0x28 身份未定（非 30 连败 `_consecutiveCaptureFailures`——该门在
    noteDisplayLinkFrameFailureForGeneration 内独立存在）；不接假计数。
11. **R2 翻转模式消费接线**：官方 +0xb60 位由截帧配置侧消费（setSourceRect 族）；
    自建 buildVerifiedConfiguration 恒 CGRectNull——域归 verified 截帧配置。
12. **PipSchedulePromotePanel 参形**：官方 `(ctl, uint64 y)`，自建 `(ctl, BOOL)`——
    块体行为面（锁内栈前插+"promoted by pointer-down" 日志）一致，纯参形差。

## 四、验证记录（2026-11-21 本机执行）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 补丁演练 | `python3 batches/lambda-blocks.py /tmp/lambda-blocks-502/reverse/generate-mac-rebuilt.py` | 8/8 锚命中（14159→14344 行） |
| 重生成 | `python3 generate-mac-rebuilt.py`（/tmp 副本） | 136 exports / 136 implemented |
| 全新构建 | `node-gyp configure && make ax_native_mac_rebuilt`（/tmp，binding.gyp include 本地化） | **0 error**；839,880B（基线 838,936B） |
| nm 收敛 | `nm -p Release/ax_native_mac_rebuilt.node \| grep -ci block_invoke` | 72→**75**；R1/R2/R3 目标块符号同名族出现（§一） |
| 双 addon 回归 | `node /tmp/lambda-blocks-502/regress.mjs`（官方 3.18.2 + 演练产物） | **48/48 MATCH，0 DIFF**（pip C 面/交互面板链含探针环/pipSimulate×6/ghost 自检/verified 拒绝面/导出面） |
| 真生成器未动 | `wc -l generate-mac-rebuilt.py`=14159、`grep -c lambda-blocks`=0、addon sha `a564a2f9…` 不变 | ✅（工作树 M 为前批未提交改动） |

回归覆盖说明：R1（双击激活）与 R2/R4 的 verified SCK 链在本机不可达（无 TCC/
SCK 框架不可观测）——按安全铁律不驱动真实链路；可达面（R3 探针环经
pipStartInteractionTestPanel→move→sample→stop 全序列、pip C 面状态涟漪、
pipSimulate 钩子、ghost 自检）全数双 addon 逐格一致。R1/R2/R4 行为面以反汇编
逐块写全 + 编译验证承载，[I] 如实标注。

## 五、已知限制（[I] 汇总）

- R1 AX 提窗（AXWindows/AXRaise）真机不可观测；R2 刷新块真机不可达（SCK 门）。
- R3 追赶块 w20 门、R4 +0x28 计数身份、R2 +0xb70 递增写点：寄存器/ivar 源未全溯，
  按证据族承载或登记（§二/§三）。
- R2 ldumax RMW 形以 atomic load 承载（C++17 无 fetch_max；非负计数下等价）。
- 本批不改真生成器（收口阶段执行 `batches/lambda-blocks.py`）；md 勘误
  （pip-controller-runtime L41/L104「中线 8 采样」）已在本文件 §二登记，待该批
  收口同步。
