# A2 PiP 面板栈管理+交互监视域 对照清单（批次 10 · 2026-11-21）

域范围（batches/batch10-gap-inventory.md A2 节）：官方独有 C++ 面板栈管理族 12 函数、
PipInteractionEventCallback（CGEventTap 回调）、`_interaction*` ivar 面 60 项、
VerifiedPipStartWorker、14 条主线程守卫文案 + verified 生命周期/legacy 诊断指纹、
`void PipStopAllPanels(const char *)` 断言签名串、PipStartResolvedVerifiedWindow 签名。
含 A7/A1 移交三项定谳（§五）。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.19.1，1,088,928B——与 3.18.2 符号/strings 零差分）
- 基线：**当前 repo 生成器（含 A1 输入域 13 锚 + A5 + A7 协议域 4 锚已合入）**，15,443 行
- 补丁：`batches/a2-pip-batch10.py`（**67 锚**，链式感知 --check，失败非零退出打印锚名）
- 演练：沙箱 `/tmp/batch10-a2/` 独占副本（真生成器未动——集成者对 repo 执行本脚本即得同产物）
- 取证：otool -tV 反汇编逐条 / capstone 补解原子指令 / `__cfstring` 表逐串（0xb55d8 起
  64 对象全解）/ otool -oV ivar 名单 / python3 字节扫描与指针 xref / 双 addon 探针实测
- 每行 [S]=官方二进制 strings/符号逐字；[E]=反汇编逐条或探针实测；[I]=证据族推断

## 一、面板栈管理族 12 函数甄别（ask ①）

| 官方函数@地址 | 官方语义（[E] 逐条） | 旧稿状态 | 本批 |
| --- | --- | --- | --- |
| PipTargetKey(int pid, uint wid, NSString\*)@0x90408 | snprintf(buf, 0x180, `"%s|%d:%u"`, group?:\"\", pid, wid)——**%s=group 非 bundle**；官方参序 (pid,wid,group) | 已实现（格式串逐字同） | 注释勘正参序/语义=形态差（A2 锚） |
| PipStackContains@0x73990 | lock→线性查→unlock 返回 | 已实现（PipStackContainsCtl，调用方持锁） | 形态差，不动 |
| PipStackRemove@0x73b5c | lock→查 ctl→**erase(found, end) 截尾**（ctl 及其下全部出栈）→仅 erase publishedBounds[ctl]→unlock | 单点移除 | **A4 重写**：截尾 |
| PipStackPushFront@0x88808 | 主线程断言（desc `PiP stack push must run on main` 0xaf067 + 签名串 0xaf035）→查 ctl：在栈→截尾→insert(begin)→publishedBounds[ctl]={**Zero,false}** 重置→字节数>0x20（>4 面板）→**逐出=激活组内最深非 lead 面板**（groupKey caseInsensitiveCompare 比对 0xbc688）→victim 位截尾+erase→解锁后 `PiP stack cap reached; evicting oldest non-lead panel`(0xaf087)+**[victim stop] 同步** | victim=back() 无组过滤+异步停面+无守卫串 | **A5 重写**（victim 出参，三调用方 A29 接线） |
| PipStackPromoteImmediately@0x8f450 | lock→查 ctl→false/已 front→true 不动→否则 **截尾+insert(begin)**→返回 found | 无此函数 | **A6 新增**（PipStackPromoteImmediatelyUnlocked） |
| PipPromotePanel@0x75618 | 主线程断言（desc 0xb6118+签名 0xaeb0a）→**先 PromoteImmediately**（不在栈整体放弃）→hasPresentedFrame 门（`PiP promotion withheld: no frame presented yet` 0xaeb59）→panel→orderFrontRegardless。**无 byPointerDown 参**（该文案在 Schedule 块尾） | frame 门在提升前+带 byPointerDown 参 | **A6 重写**（次序勘正；调用方=setGroupHidden:NO 0x75320 同构 A34） |
| PipSchedulePromotePanel(ctl, **unsigned long long**)@0x7ae40 | nm 签名 `y`=uint64（**非 BOOL**——第二参=visibilityEpoch）→PromoteImmediately 失败即回→dispatch_async(main) 块（0x90534）：锁内重查在栈→running→acceptsInteractionVisibilityEpoch:epoch→!isGroupHiddenFlag→锁内 front==ctl→[panel orderFrontRegardless]→尾 `PiP panel promoted by pointer-down wid=%u`(0xaeca9)（panel 空仅跳 orderFront 仍记日志） | BOOL byPointerDown 参+直接转发 | **A6+A30 重写**（epoch 参） |
| PipStackSetPublishedBounds@0x75458 | lock→ctl **不在栈→erase 条目**；在→**flag==0 存 CGRectZero**（0x7554c csel）非传入 rect→flag 字节同存 | 直存传入 rect，无栈员门 | **A3 重写** |
| PipGroupIsActive(NSString\*)@0x874d8 | group 与 0xbc688 激活组双非空 && caseInsensitiveCompare==0 | 无独立函数（g_pipActiveGroup 精确 == 使用） | **A27 新增**（PipGroupIsActiveStr，大小写不敏感） |
| PipStopAllPanels(const char\*)@0x833d0 | 主线程断言（desc 0xaed2e+**签名串 0xaed0a**）→lock 复制栈+清栈+published bounds 表全清（0xbc6f8-0xbc710 哈希桶链）→解锁→逐面板 [ctl stop]→**栈非空才** `PiP stack cleared (%zu panels, %s)`（0xaed4c，%s=reason） | 无 reason 参+恒日志+固定 reason | **A22 重写**（5 调用点 reason 逐字：pip_stop/pip_set_enabled(off)/pip_dismiss/interaction test panel/legacy start） |
| PipClearTargetDismissalsForGroup@0x83bd8 | 构造 `group+"|"` 前缀（nil→"|"）→锁内删除 dismissal 键中**含该子串**条目（std::search）；调用方=begin_turn 0x849e0 / PipClearDismissed 0x8ab90（nil=全删）/pip_is_interaction_ready 块 0x8389c | 仅 clearDismissed 全清；begin_turn 无组清理 | **A27+A32 新增** |
| PipFindPanelForVerifiedPresentation@0x8693c | running && verified && presentationWindowId==wid && expectedPid==pid && bundle 大小写不敏感 && groupKey 大小写不敏感 | PipFindPanelUnlocked（windowId 键+精确匹配，为 stopTarget 形态） | **A27 新增**（worker OnOK 消费）；旧 finder A33b 移除（stopTarget A31 内联官方式） |

**PipInteractionEventCallback@0x76378**：4 指令纯转发 trampoline
（`mov x0,x3; mov x3,x2; mov x2,x1; b $handleInteractionEventType:event:`）——
我方 PipInteractionEventTapCallback（9643）retain+转发+release=**已实现等价**（listen-only
安全子集=批次 pip-controller-runtime 既定有意分歧）。**CreateToolboxEventTap：官方
strings/符号/反汇编 0 命中=幽灵名**（实际创建在 startInteractionMonitor tap 块 0x75f80
CGEventTapCreate——已由前批复刻）。

## 二、NAPI 面块级语义甄别（ask ① 附带）

- **pip_stop_target block@0x8421c**：running 门→wid!=0 时 **windowId/presentationWindowId/
  actualWindowId 三者任一命中**（0x842d4/e8/fc 三连比对）→pid>=1 时 expectedPid 精确→
  bundle 非空时大小写不敏感→命中：首命中 ldaddal 0xbc6c0+stop+PipStackRemove（截尾）→
  stopped>0 时 `pip_stop_target wid=%u pid=%d stopped=%d`(0xae52b)。**A31 重写**（旧稿
  windowId 单键+精确 bundle+无日志）。
- **pip_set_enabled@0x852f0**：true 路径同步清 dismissed(0xbc670)=0；false 路径 0xbc6c0
  置 1+StopAllPanels("pip_set_enabled(off)")。**A25 勘正**（旧稿 enable 不清粘性拒）。
- **pip_dismiss@0x87664**：dismissed=1→latch→StopAllPanels("pip_dismiss")。**A24**。
- **PipStartLegacy block@0x90738**：门（enabled/dismissed/target-dismissed）→**dedup 门**
  （0x90828-0x90868：栈 front running && windowId==wid && !verified && stackCount==1 →
  早退 true 旧面板原样保留）→`pip_start wid=%u verified=0 replacing=%zu`（replacing=
  PipStackCount()）→**StopAllPanels("legacy start" 0xaecfd)**→alloc init→startLegacy→
  PushFront+readiness deadline/stop；测试会话字节 0xbc672 置位/段尾清零（前批已复刻）。
  **A28 重写**（旧稿同窗替换：dedup 面板保活+双 legacy 面板官方栈恒 1 两形态差收口；
  [E] 探针实证双 addon stackCount 逐值一致+dedup 后 panel_window_id 双侧均不变）。

## 三、诊断指纹 28 串逐字还原（ask ⑤）

**14 主线程守卫**（cfstring 表 0xb5cd8-0xb6268 全解，挂载点逐 xref 定位）：

| 官方串@cfstring | 挂载函数（xref） | 旧稿 | 锚 |
| --- | --- | --- | --- |
| `PiP UI must start on the main thread`@0xb60b8 | startLegacyWithWindowId:+0x228/startWithVerifiedWindowId:+0x2ac/startWithVerifiedWindow:+0x42c/PipStartPanel 主线程门 | `PiP legacy start must run on main`/`PiP verified start must run on main`[I]+静默 | A18/A19/A20 |
| `PiP admission-timeout fixture must run on main`@0xb5f58 | simulateSyntheticAdmissionTimeoutFencing+0x448 | 泛化串 ×6 | A14 |
| `PiP external geometry refresh must run on main`@0xb5df8 | refreshInteractionGeometryCancelGesture:+0xec | `PiP geometry cancel gesture must run on the main thread`[I] | A9 |
| `PiP foreign continuation fixture must run on main`@0xb5f18 | simulateForeignContinuationPassThrough+0x26c | 同上 | A12 |
| `PiP interaction race fixture must run on main`@0xb5ed8 | simulateUserInputDisableReleaseRace+0x270 | 同上 | A10 |
| `PiP interaction test panel must start on main`@0xb60d8 | startInteractionTestPanelWidth:height:+0x234 | 多 " the" | A16 |
| `PiP panel dismissal must run on main`@0xb61f8 | handleInteractionEventType 块_4+0x26c（PipDismissPanel 断言面） | 仅注释 | A7 |
| `PiP persistent capture failure fixture must run on main`@0xb5f38 | simulatePersistentCaptureFailures+0x280 | 同上 | A13 |
| `PiP reservation interleaving fixture must run on main`@0xb5ef8 | simulateSyntheticReservationInterleaving+0x464 | 同上 | A11 |
| `PiP stack push must run on main`@0xb6258 | PipStackPushFront+0x494 | 无 | A5 |
| `PiP test panel move must run on main`@0xb5e78 | moveInteractionTestPanelToPoint:+0x4b4 | 复数 "moves"[I] | A8 |
| `PiP timeout drain fixture must run on main`@0xb5f78 | simulateTimeoutDrainRecovery+0x2b0 | 同上 | A15 |
| `verified PiP completion must run on the main thread`@0xb6238 | VerifiedPipStartWorker::OnOK+0x61c | 无 | A33 内 |
| `PiP interaction monitor refused while ownership query is unhealthy`@0xad0a7 | startInteractionMonitor+0x54（0xbc673 健康门） | 字面量在源码但**二进制 0 命中**——单 TU -O2 将恒 false 原子载入折叠→分支连带删除 | **A39 补生产方**（prepare 采样失败置位/成功清零——0x78074/0x784b0 写点）后恢复编译 |

**verified 生命周期 7 串**（VerifiedPipStartWorker::OnOK 0x912fc 逐条）：
`verified worker complete presentation=%u actual=%u target=%d main=%d before_deadline=%d generation=%d`@0xaedd8
（OnOK 头恒发；generation=0xbc6c0 stop latch Execute 捕获值比对 [E] 0x91384；deadline
官方 ctor time_point 我仓无参恒 1 [I]）；`verified pip presentation dismissed; skipping …`@0xaef26
（per-target 粘性拒）；`verified composite refresh failed; preserving …`@0xaef75（OnOK
找到同身份面板→refreshVerifiedCompositeWindow 保面板，失败仅日志）；`verified pip stacked
presentation=%u actual=%u pid=%d generation=%llu panels=%zu`@0xaefd8（create 成功尾）；
`verified identity invalid; stopping wid=%u pid=%d failures=%d`@0xae401（**SCK 定时器身份
复核管线**——独立于 fallback 变体 0xadfd5，A42 新管线补齐）；`verified start (singleton)`/
`verified fallback start (singleton)`@0xaefbd/0xaee3e=StopAllPanels reason（见遗留 3）。
**A33/A42 全落地**（singleton 二串见遗留）。

**legacy 4 串**：`legacy capture stalled; stopping wid=%u`@0xace15（in-flight 抢占失败→
主队列块：在栈+acceptsGeneration→停面+截尾移除——**A21 补路径**；旧稿静默 return）；
`legacy start`（StopAll reason，A28）；`pip_stop_target wid=%u pid=%d stopped=%d`@0xae52b
（A31）；`pip_set_enabled(off)`/`pip_dismiss`（A24/A25）。

**断言签名串 4**：`void PipStopAllPanels(const char *)`@0xaed0a（A22）；
`void PipPromotePanel(ZcPipController *__strong)`@0xaeb0a（A6）；
`void PipStackPushFront(ZcPipController *__strong)`@0xaf035（A5）；
`void PipDismissPanel(ZcPipController *__strong)`@0xaec12（A7）——ZcPipController 按改名
豁免以 DroraPipController 承载（有意分歧）。**PipStartResolvedVerifiedWindow 完整签名串**
@0xaee62：已由前批 startResolvedVerifiedWindow: 方法承载（方法面等价；官方签名参数序
SCWindow/uint32/uint32/pid_t/NSString/int/int/uint64 deadline/string group 与我仓 worker
字段族一致=形态差，注释在位）。

## 四、ivar 面 60 项裁决（ask ③）

otool -oV 官方 `_interaction*` 60 项逐项对照我方 C++ 成员：
- **形态差（异名/异型等价承载）41 项**：`_interactionQueue/_interactionOwnershipQueue`
  →_pipInputQueue/_pipInputOwnershipQueue（+0xe8/+0xf0 同槽）；`_interactionState`→
  _interactionMonitorState(+0x100)；`_interactionVisible`→_interactionMonitorActive(+0x104)；
  `_interactionTap`→_eventTap(+0x158)；`_interactionPanelWindowId/_interactionPanelBounds/
  _interactionPanelBoundsValid`→同名(+0x110/+0x5e0/+0x600)；`_interactionVisibleScreenBounds/
  Count`→本批 A44 升类型化 `CGRect[32]`+count(+0x608/+0xa08，旧稿 byte[1024] 形态)；
  probe 六字段族(+0xa10-0xa70)→_probeScheduled/_probeSerial/_probeEpochSlot/_probePoint/
  _probeStartNs/_ownershipSample*（偏移逐一对应）；预约族(+0xa78-0xab8)→
  _syntheticReservation*；`_interactionMutex`→同名(+0x118)；`_interactionReadinessDeadlineEpoch`
  →_readinessDeadlineEpoch(+0xb58)；`_interactionGeometryUpdating`→_interactionCancelled
  (+0x114 双语义位)；`_interactionOwnershipQueue` 队列槽等。
- **真缺 19 项 → 本批 A34/A35 补齐接线**：`_interactionEverReady`（commit 置 1，A37）；
  `_interactionDragging`(+0x168)/`_interactionDraining`(+0x169)/drain 双时戳/
  `_interactionDrainCheckPending`（down/up/tap 失活三分支写点，A36）；
  `_interactionDispatchPending`（簿记位）；`_interactionLastPoint`/gesture 七字段
  （startPoint/grabOffset/panelSize/sourcePid/sourceUserData/trustedLocalSynthetic/
  underlyingWindowId——down 命中与 prepare 写点，A36/A38）；release handoff 七字段
  （publishInteractionReleaseOwnership 全记录——旧稿仅预约 4 项，A38）；预约
  generation/visibilityEpoch/requestSerial 三项（prepare 写/invalidate 清，A38）。
  消费方（外部注入握手/排空调度）不在本仓→**簿记承载 [I]**（写点全 [E] 对齐）。

## 五、A7/A1 移交项定谳

1. **[A7] PipStopAllPanels 断言串 @0xaed22**：0xaed22=签名串 0xaed0a 的**内部指针**
   （`'nst char *)'` 尾段）；全二进制唯一 xref=0x83574（PipStopAllPanels 断言块）指向完整
   串。已由 A22 承载（desc+签名双串）。**legacy start 调用点**=0x9089c-0x908a0（A28 落地）。
2. **[A7] `_interactionVisibleScreenBounds` {array<CGRect,32>}**：官方消费者=
   ClampPipBoundsToVisibleScreens@0x7aee8 第二参（handle 0x7a048/applyQueued 0x7b890/
   move 0x7bfe0 三调用点均传控制器缓存）。A44-A47 落地：快照结构/PipScreenSnapshot 升
   `{CGRect bounds[32]; uint32_t count;}`、成员官方命名、commit/finish/move/clear 四写点
   类型化、drag/move 两消费点改 ClampPipBoundsToVisibleScreensCached（官方门族
   Null/Empty/0→透传+cap32 csel [E]；夹边公式沿我仓探针验证面 [I]）。
3. **[A1] UNCLAIMED-PRESS 串**：`down UNCLAIMED-PRESS REJECTED despite criteria
   point=(%.0f,%.0f)`@0xad7e9——挂载点=handleInteractionEventType down 分支 **REJECTED
   诊断之后**的条件升级（0x7a4d8-0x7a4f0）：leadsStackAtPointUnlocked(pt) 且 +0x100==2
   （tapLive）时追加。**属 ZcPipController 交互监视（本域）非注入引擎**——A45 落地。

## 六、演练与探针（全部执行于 /tmp/batch10-a2 独占副本）

| 步骤 | 结果 |
| --- | --- |
| 锚检查 | `python3 batches/a2-pip-batch10.py generate-mac-rebuilt.py --check`（链式感知）→ **67/67 全中**（对含 A1/A7 合入的当前 repo 基线） |
| 应用+生成 | 67/67 → `136 exports, 136 implemented, 0 placeholders`；`--verify` 逐字节一致（887,833B） |
| 构建 | node-gyp configure + make：**0 error，15 warnings=基线数**（类别逐一同比，零新增；中间态 PipFindPanelUnlocked unused 已随 A33b 移除），807,400B，**136 导出** |
| 垃圾参矩阵 | 31 项双 addon diff=**0**（含 5 TypeError 文案/setEnabled 全形态/dismiss 粘性/clearDismissed） |
| legacy 生命周期 | 双 fixture 窗（pid 83143/83193）22 行 diff=**0**——含 dedup 同窗重启 stack=1、**第二 legacy 窗 stack=1（StopAll("legacy start") 官方同构——旧稿为 2 的形态差收口）**、stopTarget 三窗 id 判据/错 pid 不关/真三元组关、dismiss→start 拒→clearDismissed 恢复 |
| LIVE 面 | ZCODE_CUA_LIVE_NATIVE=1：键集 **152=152**；stack 条目 11 键逐字段同；**dedup 后 panel_window_id 双侧均不变**（官方 1142 vs 我方 1143=窗号分配噪音，官方自跑三连 1146/1147/1148 三重证伪）；getWindowBounds null=同形（未 commit）；sample arg2 语义/delay 10000|10001 窗/dblClick 公式/diag 三槽全同 |
| probe-matrix-v2 | 773 叶 **3 DIFF==repo 基线（未打本补丁）对官方的同款 3 DIFF**（captureApp/applicationInfo bundle_id None-vs-空串——A3/A5 域既有差，非本批引入；官方自跑双次 diff=0 排除噪音） |
| 崩溃 | 演练全程零新增 .ips |
| 幂等 | 双副本应用 cmp 逐字节一致；check 模式（链式感知）预测=应用产物一致 |

## 七、已知分歧与遗留（如实）

1. **singleton StopAll 门未全解**：0x91710 `ldapr x8,[x25]` vs x21 比对（寄存器复用重载）
   无法定谳；非空栈挂载 StopAllPanels("verified start (singleton)") 与 [E] 探针 #29
   （官方双 verified 面板 stack=2）矛盾。两 reason 串以**空栈限定挂载**（n=0 无可观测
   行为，纯文案面还原）；非空栈真语义待后续寄存器级仿真。fallback/primary 串的区分
   依据=scWindow 有无（0x91670 fallback=SCWindow 变体 [E]）。
2. **OnOK generation/before_deadline 字段**：stop latch 比对 [E]（A0/A23/A24/A25 四写点+
   worker 捕获）；deadline 我仓 JS 面无参恒 1 [I]（官方 ctor steady_clock time_point）。
3. **verified composite refresh-preserve**：按官方判据找到同身份面板→refresh 保对象
   （A33）；refresh 失败 resolve true=呈现继续 [I]（官方 resolve 值未逐条）。同窗
   legacy→verified 替换路径保留旧稿替换形态（probe #21-31 验证面）。
4. **ClampPipBoundsToVisibleScreensCached 公式**：门族（Null/Empty/0 透传、cap32）
   [E]；中心点/就近屏/8px 内缩夹边公式沿我仓 [I]（探针面已验证；官方 0x7b030 的
   fminnm 48.0 立即数用途未定谳——寄存器级追踪不足，未盲抄）。
5. **合成握手/排空消费方**：A34/A35 补齐的 19 项 ivar 写点全 [E]，消费方（外部注入
   方/排空截止调度）不在本仓——簿记承载 [I]（前批裁决延续）。
6. **tap ListenOnly/无泵宿主承载**：批次 pip-controller-runtime 既定有意分歧不变。
7. **`legacy capture stalled` 触发面**：依赖 in-flight 抢占失败（截帧完成路径恒清零→
   正常环不可达=官方同构）；stall 块锁序/门族 [E] 逐条。
8. **probe-matrix-v2 3 DIFF（captureApp/applicationInfo bundle_id None vs ""）**：
   repo 基线即有（A3/A5 域）——**登记移交**（非本批引入、非本域）。

## 八、跨域移交登记

- **A3/A5**：captureApp/applicationInfo 的 bundle_id `None` vs `""`（官方 null/我仓空串，
  probe-matrix-v2 三叶，repo 基线复现）。
- **A7**：`_interactionVisibleScreenBounds` 类型化已由本批承载；协议面（NSWindowDelegate
  windowDidMove:/Resize:/DidChangeScreen:/screenParametersDidChange: 四事件+类型编码）
  由 A7 批落地，与本批锚区无重叠（67 锚对本 repo 基线全中实证）。
- **A8**：本批新增 `caseInsensitiveEqual`/`g_pipStopLatch` 全局于类扩展后全局区——
  后续域若需大小写不敏感判据请复用勿另写。
