# 日志站点域批次 14（rizhi）——os_log 站面 P0：删 9 站+guard 站形重排

- 日期：2026-11-22；域=日志站点（os_log/os_signpost 发射面）；交付=`rizhi-batch14.py`（9 编辑点，仅 `generate-mac-rebuilt.py` 一文件）+本 md。
- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1,088,928B，只读）。
- 批前我方产物：`ax_native_mac.node`（883,992B，第八十三轮 sha 钉扎，本批未动——整合员升第八十四轮）。
- 环境门实测：`env -i /usr/bin/xcrun --sdk macosx --show-sdk-path` → `MacOSX26.2.sdk`（Xcode 26.2）；ODR tag `nm -p | grep -c B8nn200100` 官方 106 / 我方 109，双侧 `nqn210106`=0（健康基线一致）。

## 一、(A) format 串逐站对照表（P0 前置门）

**恒同项**：subsystem/category 双侧全部站点逐字 `("dev.zcode.cua-helper","pip")`（官方字面量 0xaeb97/0xaebac，13/13；我方批前 18/18、批后 9/9）。**站唯一身份=消息 format 串/日志事件**（非地址序）。

**官方 13 站（全 .cold，0x936ac-0x93a20；nm 归函数）**：

| # | 官方站（bl 地址） | 服务事件（使用点） | format/名字面量 | 热路径调用 |
|---|---|---|---|---|
| 1 | performInteractionOwnershipProbe.cold.1（0x936d4） | `os_signpost_id_generate` 载入点 | —（signpost id） | 0x7734c |
| 2 | …probe.cold.2（0x9371c） | interval **begin** enabled+emit | `"pip.ownership.probe"`@0xaf283 | `__os_signpost_emit_with_name_impl` 0x773bc |
| 3 | …probe.cold.3（0x93764） | interval **end** enabled+emit | `"pip.ownership.probe"`@0xaf283 | impl 0x77438 |
| 4 | applyQueued….cold.1（0x937a4） | `os_signpost_id_generate` 载入点 | — | 0x7b5ac |
| 5 | …cold.2（0x937ec） | emit #1 | `"pip.drag.apply"`@0xaf297 | 0x7b614 |
| 6 | …cold.3（0x93834） | emit #2 | `"pip.drag.apply"`@0xaf297 | 0x7b778 |
| 7 | …cold.4（0x93874） | emit #3 | `"pip.drag.apply"`@0xaf297 | 0x7ba1c |
| 8 | …cold.5（0x938b4） | emit #4 | `"pip.drag.apply"`@0xaf297 | 0x7bab0 |
| 9 | …cold.6（0x938f4） | emit #5 | `"pip.drag.apply"`@0xaf297 | 0x7bb40 |
| 10 | schedBlock.cold.1（0x93934） | `os_signpost_id_generate` 载入点 | — | 0x806d8 |
| 11 | schedBlock.cold.2（0x9397c） | interval begin enabled+emit | `"pip.frame.present"`@0xaf2a6 | 0x80740 |
| 12 | schedBlock.cold.3（0x939c4） | interval end enabled+emit（**@finally 区内**） | `"pip.frame.present"`@0xaf2a6 | 0x8089c |
| 13 | startWithVerifiedWindow block.cold.1（0x93a04） | event emit（宏内 enabled 门融合单站） | `"pip.capture.skipped.drag"`@0xaf2b8 | 0x822f0 |

**[T] 站形实测勘正（任务书先验修正）**：13 站**共享同一静态槽 0xbc6b0+guard 0xbc6b8**（逐站 adrp/add 提取），非"每函数一槽的函数局部 static"；每使用点一个专属 guard 初始化存根（`__cxa_guard_acquire`→`os_log_create`→`OUTLINED_FUNCTION_1` 存槽→`__cxa_guard_release`）。每站发 enabled+emit 对只占**一次** guard 载入（SDK 宏 `_os_signpost_emit_with_type` 的 `_log_tmp` 单次求值，signpost.h:380-391）。

**非 os_log 面（防误删）**：`"ownership probe took %.1fms point=(%.0f,%.0f)"`@0xad36b → `bl __ZN12_GLOBAL__N_16PipLogEPKcz`（0x77480，文件日志器）；`"drag apply wait=%.1fms apply=%.1fms delta=(%.0f,%.0f)"`@0xad89f → PipLog 同族。二者双侧均已由 PipLog 复刻，与本批站点无关。

**我方批前 18 站（nm 归函数；每站=一次 `PipSignpostLog()` 内联的全局槽判空惰性分支）**：

| 我方站 | 宿主函数 | 宏使用点 | 事件 |
|---|---|---|---|
| 0x5544 / 0x5570 | `presentFrame:` | EVENT enabled / event_emit | `"pip.frame.present"` |
| 0x56d0 / 0x56f8 | `shouldCaptureLegacyFrame` | EVENT enabled / event_emit | `"pip.capture.skipped.drag"` |
| 0xb498 / 0xb4c4 | `applyQueuedInteraction…` | EVENT enabled / event_emit | `"pip.drag.apply"` |
| 0xbe00 / 0xbec0 / 0xbef4 | `performInteractionOwnershipProbe` | BEGIN enabled / id_generate / interval_begin | `"pip.ownership.probe"` |
| 0xc1a8 / 0xc1d0 | 同上 | END enabled / interval_end | `"pip.ownership.probe"` |
| 0xd1d8 / 0xd230 / 0xd258 | schedBlock（`___63-…schedulePendingPresentationForGeneration:]_block_invoke`） | BEGIN 三使用点 | `"pip.frame.present"` |
| 0xd300 / 0xd338 | 同上 | END 两使用点 | `"pip.frame.present"` |
| 0xddf0 / 0xde1c | svBlock（`___51-…startVerifiedPersistentStream]_block_invoke`） | EVENT enabled / event_emit | `"pip.capture.skipped.drag"` |

末站 bl 0xde1c（our-disasm.txt:13230，前一条 0xde18 为 add x1 字面量装载）——与任务书坐标一致复现。

## 二、(B) 删 9 站逐站证据（事件匹配驱动，非地址序）

| 删站 | 事件面证据 | 处置 |
|---|---|---|
| presentFrame: ×2（0x5544/0x5570） | 官方 `presentFrame:`（0x80c2c）**零** os_log_create；`"pip.frame.present"` 串在官方仅 schedBlock 两使用点（0x80720/0x8089c） | 语句整体删（`PIP_SIGNPOST_EVENT`），PipLog 调试串保留 |
| shouldCaptureLegacyFrame ×2（0x56d0/0x56f8） | 官方该函数（0x734d0）**零** os_log_create；串仅 svBlock 单站 | 同上 |
| performProbe 5→3（删 2） | 官方三站=idgen 载入+begin 对+end 对；我方 BEGIN 的 enabled 门使用点（0xbe00）与 idgen/begin 各自载入（0xbec0/0xbef4）→改为官方形：id_generate 无门独立站+SDK 宏 begin/end 各单载入；END 外置 enabled 门站（0xc1a8）删，spid 校验移入宏内（官方 sub x27,x23,#1/cmn/b.hi 同族在 SDK 宏内生成） | 源形重排，事件 begin/end 均保留 |
| schedBlock 5→3（删 2） | 同 performProbe 形（官方 0x806d8/0x80720/0x8089c） | 同上 |
| svBlock 2→1（删 1） | **双宿主甄别结论**：两站（0xddf0/0xde1c）=**同一句** `PIP_SIGNPOST_EVENT("pip.capture.skipped.drag")` 的两处惰性初始化分支——同一函数（0xdd80 起）、同一 `isPanelDragActive` 分支、同一事件，**非双事件宿主**；官方同事件单站（宏内 enabled+emit 融合） | 收敛单站形，事件面不变，无需上报定夺 |

**批后 9 站实测**（`otool -tV`，`_os_log_create` bl 逐站归函数）：applyQueued.cold ×2（0x6d36c/0x6d3b4）、performProbe.cold.1/2/3（0x6d3fc/0x6d444/0x6d48c）、schedBlock ×3（0x6d4d0/0x6d518/0x6d560）、svBlock.cold.1（0x6d5a4）——**分布 3/2/3/1**，全部共享静态槽 0x90188+guard 0x90190（与官方 0xbc6b0/0xbc6b8 共享单槽形态一致）；站体=`os_log_create("dev.zcode.cua-helper","pip")`→OUTLINED 存桩→`__cxa_guard_release`（guard 形态达成）。

**登记残差（未对齐，如实）**：
- applyQueued 2 站 vs 官方 6（缺 id_generate 站 + emit×4）——(C) P1 冲刺**未获整合员书面放行，未执行**；
- 总数 9 vs 13（同因）；
- 官方 schedBlock 的 end emit 位于 @finally 区（0x80844-0x808b0 清理区间内）；我方保持 @try 内原位——EH 面位置差登记，不扩大本批改动面。

## 三、(D) 并发首调语义差申报（必登记）

- **批前形态**：单全局槽 `g_pipSignpostLog`（0x90178）`ldr`+`cbnz` 判空→空则 `os_log_create` 回存（our-disasm 0xddd4-0xddf4 实测；任务书坐标 0x5530-0x554c 同形态）——**无锁 benign race**：并发首调可能双创建、后写覆盖先写（丢失一个 os_log_t 句柄；subsystem/category 相同，日志面无差异，句柄计数极端情况下+1）。
- **批后形态**：9 站共享 `__cxa_guard`（0x90190）串行——首调唯一创建，guard acquire/release 协议保证。
- **等价性论据**：①官方即 guard 形态（13 站共享 0xbc6b8 实测）——重排是向官方收敛；②benign race 的唯一可观测差=并发首调多一次 `os_log_create`（等价对象、无日志事件差异）；③node 宿主下首调发生在模块加载后的首个 signpost 调用点，静态初始化先行于任何工作线程该路径调用，实际竞争窗口≈0。
- **裁定**：属可辩护形态面改动（日志面非行为面既定裁定+官方同形），随批登记。

## 四、(E) 断言站甄别表（`-[ZcPipController…]` 串）

**形态**：官方 41 处 `handleFailureInFunction:file:lineNumber:description:`（NSCAssert 族；`w4`=源行号，文件 cfstring 同一 0xb5cb8=pip_window.mm）。串口径：官方 `__cstring` 内 `-[ZcPipController …]` 36 条 + `void Pip…(ZcPipController…)` 3 条（+`PipStopAllPanels(const char*)`/`PipStartResolvedVerifiedWindow`/`VerifiedPipStartWorker::OnOK` 内 1 处）；类名串在 `__objc_methname/classname` 非本表。我方在位：方法串 1/36（`copyInitialHitSurface`@0x7c6ff）+自由函数串 3/3。

| 官方站（bl） | L行 | __PRETTY_FUNCTION__ 串 | 断言 desc 文案（__cstring 实测） |
|---|---|---|---|
| 0x753b4 | 2160 | setGroupHidden: | PiP group visibility must change on main |
| 0x7571c | 1651 | void PipPromotePanel | PiP promotion must run on main |
| 0x75a9c | 2234 | freezeCapture | PiP capture freeze must run on main |
| 0x75bb8 | 2244 | showTaskCompletionBadge | PiP completion badge must be added on main |
| 0x75f38 | 2266 | startInteractionMonitor | PiP input monitor must start on the main thread |
| 0x76690 | 2380 | publishInteractionMonitor… | PiP interaction publication must run on main |
| 0x76bd4 | 2436 | commitInteractionMonitor… | PiP interaction commit must run on main |
| 0x770f4 | 2565 | refreshInteractionOwnershipSampleAfterDrag | post-drag sample reseed must run on main |
| 0x78a74 | 2983 | beginInteractionGeometryUpdateCancelGesture: | PiP geometry fencing must run on main |
| 0x78d54 | 3010 | finishInteractionGeometryUpdateForWindowId: | PiP geometry publication must run on main |
| 0x79128 | 3049 | refreshInteractionGeometryCancelGesture: | PiP external geometry refresh must run on main |
| 0x793a4 | 3084 | scheduleInteractionReadinessDeadline | PiP geometry fencing must run on main（同族） |
| 0x79660 | 3109 | failInteractionMonitorForGeneration: | PiP interaction failure must run on main |
| 0x7ad8c | 1765 | void PipDismissPanel（handleInteractionEventType block 内） | PiP panel dismissal must run on main |
| 0x7bc10 | 3854 | applyQueuedInteraction… | PiP drag presentation must run on the main thread |
| 0x7c22c | 3992 | moveInteractionTestPanelToPoint: | PiP test panel move must run on main |
| 0x7c66c | 4061 | sampleInteractionOwnershipAtPoint:… | PiP ownership fixture must run on main |
| 0x7d044 | 4313 | copyInitialHitSurface | PiP hit-surface fixture must run on main |
| 0x7d368 | 4349 | simulateUserInputDisableReleaseRace | PiP interaction race fixture must run on main |
| 0x7d85c | 4408 | simulateSyntheticReservationInterleaving | PiP reservation interleaving fixture must run on main |
| 0x7db44 | 4505 | simulateForeignContinuationPassThrough | PiP foreign continuation fixture must run on main |
| 0x7de40 | 4555 | simulatePersistentCaptureFailures | PiP persistent capture failure fixture must run on main |
| 0x7e2f0 | 4571 | simulateSyntheticAdmissionTimeoutFencing | PiP admission-timeout fixture must run on main |
| 0x7e7a8 | 4644 | simulateTimeoutDrainRecovery | PiP timeout drain fixture must run on main |
| 0x7eb08 | 4713 | refreshVerifiedCaptureSource | PiP capture source refresh must run on the main thread |
| 0x7f0b0 | 4772 | refreshVerifiedCompositeWindow:… | PiP composite refresh must run on main |
| 0x7f638 | 4797 | syncVerifiedGeometryToSourceBounds: | PiP geometry updates must run on the main thread |
| 0x80b90 | 5112 | hideCaptureUntilNextFrame | PiP capture hiding must run on the main thread |
| 0x80d60 | 5137 | presentFrame: | PiP frame presentation must run on the main thread |
| 0x80f18 | 5149 | windowDidChangeScreen: | PiP screen changes must run on the main thread |
| 0x8106c | 5162 | windowDidMove: | PiP window moves must run on the main thread |
| 0x811bc | 5171 | windowDidResize: | PiP window resizes must run on the main thread |
| 0x81348 | 5177 | screenParametersDidChange: | PiP screen topology changes must run on main |
| 0x81614 | 5191 | startLegacyWithWindowId:… | PiP UI must start on the main thread |
| 0x81930 | 5242 | startInteractionTestPanelWidth:height: | PiP UI must start on the main thread（同族） |
| 0x81c68 | 5273 | startWithVerifiedWindowId:… | PiP UI must start on the main thread（同族） |
| 0x8213c | 5323 | startWithVerifiedWindow:… | PiP UI must start on the main thread（同族） |
| 0x8303c | 5604 | stop | PiP UI must stop on the main thread |
| 0x835a8 | 1747 | void PipStopAllPanels(const char*) | PiP stop-all must run on main |
| 0x88cb0 | 1690 | void PipStackPushFront | PiP stack push must run on main |
| 0x9192c | 5725 | PipStartResolvedVerifiedWindow（VerifiedPipStartWorker::OnOK 内） | verified PiP completion must run on the main thread |

**对位裁定**：36/36 断言文案已在我方生成器以防御分支（`![NSThread isMainThread]` → PipLog 文案逐字+早退/安全清理）承载（脚本交叉验证 36/36 在位，含批后产物 `strings` 复核）。按既定裁定（node 宿主 raise 面防御参数校验优先），**维持不硬加 raise**；唯一双承载=`copyInitialHitSurface`（PipLog 串+selector 串@0x7c6ff，既有批次产物）。无零行为等价还原路径新增项（全部为 raise→防御早退替换面，行为面差异=既有登记）。

## 五、本域 408 三态闭合表（nm/节区前后实测）

| 度量（口径=台账 60 附记 12：c++filt 归一+Zc/ZCode→Drora+滤 block_invoke/.cold） | 批前 | 批后 | 净影响 |
|---|---|---|---|
| official-only 残差 | 408 syms / 178,536B | 408 syms / 178,536B | **0/0**（站点均在既有函数体内，不产 official-only 符号；.cold 滤除口径内无扰动，±0 实测） |
| ours-extra | 294 syms / 118,036B | 295 syms / 118,032B | **+1**（`_OUTLINED_FUNCTION_5`=guard 存桩共用外联助手；官方 OUTLINED_FUNCTION_0-4 同族在位）/ −4B |
| 节区正向差（official>ours 求和） | 178,813B（__text +154,204/gcc_except_tab +18,432/cstring +1,497/cfstring +1,120） | 178,821B（__text +154,236/gcc_except_tab +18,416/cstring +1,497/cfstring +1,120/bss +488） | **+8B**（guard 协议存根略大于判空内联：__text +32、gcc_except_tab −16、bss −8） |

其余面：`.node` 尺寸 883,992 → 885,480B（沙箱构建产物）；`__cstring` 段 21,893B 前后不变；五条字面量（4 事件名+subsystem）双侧计数不变。

## 六、主验收与演练记录（全部本会话实测）

1. `python3 generate-mac-rebuilt.py` → `136 exports, 136 implemented, 0 validators, 0 placeholders` ✓
2. node-gyp configure + `make Release/ax_native_mac_rebuilt.node` → 0 error（18 条 warning 均为既有 unused-function 族）✓
3. `require` 键集 136=136、diff `[]` ✓
4. `otool -tV` `_os_log_create` bl：官方 13 / 我方批前 18 → **批后 9**，分布 **3/2/3/1**，guard 形态+共享单槽（0x90188/0x90190）✓
5. 探针回归 `probe-matrix-v2.mjs`（Finder 活靶 pid=650，组1-4 垃圾参/死 pid/只读面）：119/119 键 **净新增差异 0** ✓
6. 退出码矩阵：`--check` 锚就绪=0 / 已应用验锚=0 / 重复应用=3 / 锚破坏=2（accessor 编辑点人工破坏复测）✓
7. 二次应用演练：repo 生成器新副本应用→与沙箱已应用版 `cmp` **逐字节一致** ✓；写 repo 前对 repo 生成器重跑 `--check`：锚就绪（无并行域基线前移）✓

## 七、移交登记

- 补丁=`batches/rizhi-batch14.py`（锚定 9 编辑点，仅 `generate-mac-rebuilt.py`；含环境自检门：SDK 26.2+libc++ 200100 世系编译实测，不符退出 2）。
- 整合员动作：应用→重跑 generate→node-gyp→make→双 addon 探针复验→`build-cua-helper-app.mjs:244` 升第八十四轮 sha 钉扎（施工域未动该文件与 `ax_native_mac.node`）。
- 并行域：若生成器编辑区与本域 9 锚重叠，`--check` 退出 2=基线前移信号，须回本域重对锚。
- 未执行项：P1 applyQueued 2→6 增站（未获书面放行）；schedBlock end 移入 @finally（EH 面位置差已登记）；断言站 raise 还原（防御承载裁定维持）。
