# pip25 PiP 生命周期与面板对齐批（批次 25，2026-11-24）——pip25-batch25.md

域键 pip25。补丁：`batches/pip25-batch25.py`（87 op = 42 exact + 45 span，锚替换 + `--check` 三态 + 45 个
span 区段 sha1 指纹 + 49 项模拟应用后置条件门）。范围：PiP 控制器 启动/准入门/建面板/采集链/几何/分组显隐/
停止、pip_* C-ABI 薄壳与其 NAPI 包装、VerifiedPipStartWorker。交互监控域函数不在本批（见 §八 跨域移交）。

证据级：[S] 逐字（反汇编/符号/字符串）；[I] 反汇编推断；[E] 实测（本轮全部为**锁定态**，屏幕自始至终
`CGSSessionScreenIsLocked=True`、前台 loginwindow；解锁态矩阵见 §七「待解锁复测」）。

> 取证工具：官方反汇编缓存 `/tmp/cua-parity/off.dis`；`.long` 内联原子指令字（ldsetal/swpalb/casalb/
> ldapr 等 88 种）经「clang 汇编→llvm-objdump 反解」得到真名；41 处 NSAssert 站点的（签名串/行号/文案）
> 由脚本对 cfstring/literal pool 反解，全表在 `/tmp/batch25-pip/asserts-pip.txt`。

## 一、结论

| 项 | 状态 | 证据级 |
|---|---|---|
| ① enabled 门 | **闭合** | [S]+[E] 锁定态 |
| ② 真实建面板（层级/尺寸/位置与官方一致） | **闭合**（建板与几何）；解锁态在屏/像素 | [S]+[E] 锁定态；解锁态待复测 |
| ③ 显示链队列先于 Start、stop 时 Stop/Release | **结构闭合**；运行期待解锁 | [S] 二进制；运行期待复测 |
| ④ ghostInit() 后 pipStart 不死锁 | **锁定态闭合**；解锁态（显示链活跃）待复测 | [E] 锁定态 |
| 沙箱构建/门禁 | 通过 | `--verify` 7 文件 + 136 导出；make 0 error；linkgate 99 系统/0 内部 |
| 代码轴 | 域内缺口函数 65→47，missing 全闭合 19 | codeparity 前后对比 |
| 矩阵 C/pip | **待解锁复测** | 一次 `--wait-unlock --wait-min 60` 未等到解锁 |

锁定态官方 vs pip25（全新宿主锁步、类型保真返回值 + PiP 调试日志逐行对照）：**23 个场景 23 SAME**
（§四），含返回值、状态查询、窗口服务器视图、调试日志序列。

## 二、四项缺陷：官方证据与根因

### ① enabled 门
- [S] 官方 `0xbc671` 位于 `__DATA,__bss`（zerofill，初值 0）；全二进制**唯一写点** =
  `___pip_set_enabled_block_invoke`@0x852f0 `strb w9,[x10,#0x671]`（`enabled = flag != 0`）。读点五处
  （PipStartLegacy 块 0x90750、PipStartVerifiedAsync 0x85fa8、CompositeAsync 0x870a0、测试面板块 0x88744、
  OnOK 0x91438）均 `cmp #1` 才放行。
- [S] `PipSetEnabled`@0x8ac5c：仅当 `typeof(argv[0])==napi_boolean` 才取值；**无参/非布尔 → flag=0（关门）**。
- 根因：旧稿 `g_pipEnabled = true`，且注释把 2026-11-20 的探针结论写成「enabled 默认 true」。

### ② 建面板
- [S] `createPanelForVerifiedMode:`@0x74984：AppKit 泵租约（`ghost_appkit_pump_acquire`，+0xb2a）→
  `NSPanel(NonactivatingPanel=0x80, Buffered, defer:NO)` → `setIgnoresMouseEvents:YES` → `setLevel:3` →
  `setCollectionBehavior:0x101` → `setReleasedWhenClosed:NO` → 裸 `NSView` 内容视图（layer 圆角 10、
  `kCACornerCurveContinuous`）→ 锚点 `x=max(vf.x, vf.x+vf.w-w-20)`、`y=max(vf.y, vf.y+vf.h-h-vf.h/3)`；
  面板**建后保持隐藏**（orderFront 归 monitor publish）。
- 根因：旧稿自建 `buildPanelOnUI:height:`（右上 16pt 边距、立即 `orderFrontRegardless`、调用内
  `PipPumpMainTick` 短泵、自建内容视图类）。

### ③ 显示链队列
- [S] 官方 `init`@0x731a8 急建三串行队列（`+0xd8 "dev.zcode.cua-helper.pip-frames"` / `+0xe8 pip-input` /
  `+0xf0 pip-input-ownership`）；`scheduleWindowIdCaptureForGeneration:`@0x73734 取 `[+0xd8]` 投 worker。
- 根因：旧稿 legacy 路径走自建 `initWithWindowId:…`（不建队列）→ 帧队列 NULL → CVDisplayLink 回调里
  `dispatch_async(NULL)` SIGSEGV（进程即死，后续「宿主名下无窗口」是进程已亡的表象）。

### ④ 泵宿主死锁
- [S] 官方 PiP 启动路径**不在调用内泵**：`PipStartLegacy` 块先 `ghost_ensure_nsapp`（0x9087c），
  `createPanelForVerifiedMode:` 取泵租约、`stop` 释放（0x82fd4 尾调 `ghost_appkit_pump_release`）——主队列块
  由 uv_prepare AppKit 泵在 node 回到事件循环时排空。
- 根因 [I]：旧稿在 `pipStart` 调用内做 `PipPumpMainTick` 嵌套排空，与 ghost 域已启动的 uv_prepare 泵在
  显示链活跃时互相重入。本批把 PiP 生命周期路径内的全部调用内短泵移除。**解锁态根因确认待复测**
  （锁定态显示链不活跃，基线同样不死锁，无法在该状态取证）。

## 三、逐函数对齐登记

状态：**已对齐**=按官方反汇编重写且代码轴缺口闭合；**断言形对齐**=逻辑前批已对齐、本批换成官方
NSAssertionHandler 断言形；**等价承载**=逻辑同、形态差已登记；**退役**=官方无此实现。

### 启动/准入门
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `g_pipEnabled` 默认值 | 已对齐 | [S] 0xbc671 `__bss`；默认 false |
| `PipSetEnabled` | 已对齐 | [S] 0x8ac5c；非布尔参=关 |
| `_pip_set_enabled` / `pip_set_enabled` | 已对齐（原同构） | [S] 0x85224/0x852e0 |
| `PipStart` | 已对齐 | [S] 0x85320：typeof==number、`1≤d≤4294967295` 且整值、宽高走 `ParseOptionalDimension(1920/1080)`；不读第 4 参 |
| `PipStartLegacy`（主线程块） | 已对齐（新增，块符号名同官方） | [S] 0x90738：enabled→dismissed→测试会话→wid≠0→per-target dismissed→latch=1→dedup→会话位→`ghost_ensure_nsapp`→日志→`PipStopAllPanels("legacy start")`→`alloc init`→`startLegacy…`→入栈+readiness deadline |
| `_pip_start` | 已对齐 | → `PipStartLegacy` |
| `PipStartVerified` | 已对齐 | [S] 0x85b14 全函数 = `napi_get_boolean(false)`；旧稿「同步真启动」分歧退役 |
| `PipStartVerifiedAsync` | 已对齐 | [S] 0x85bc0：入参门、空 bundle 门、main/enabled/dismissed（已有同身份面板→true）/在途字节 0xbc677、latch fetch_add、deadline **3.5s**（旧稿 2s） |
| `PipStartVerifiedCompositeAsync` | 已对齐 | [S] 0x86c0c：dismissed 时用既有面板自身 `verifiedWindow` 刷新 composite |
| `VerifiedPipStartWorker::Execute` | 已对齐（SCK 解析段经 ARC TU 桥承载） | [S] 0x90e4c：latch→deadline→bundle→wid/pid/非空→解析→回取门→尾校验作废 |
| `VerifiedPipStartWorker::OnOK` | 已对齐 | [S] 0x912fc（`PipStartResolvedVerifiedWindow` 官方内联）：门在主线程重判；per-target dismissed → **resolve true**（旧稿 false）；激活组新板 `setGroupHidden:YES` |
| `Resolve` / `OnError` | 已对齐 | [S] 0x92570 首调清 0xbc677；0x91afc |
| SCK 解析桥 `PipSCKResolveSCWindow`（ARC TU） | 已对齐 | [S] 块 0x91e5c：`excludingDesktopWindows:NO`、error `none`、`caseInsensitiveCompare`、单次结果日志、等至 worker deadline |

### 建面板/启停
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `-[DroraPipController init]` | 已对齐 | [S] 0x731a8：super init → bzero → 三队列；150/160 指令（前 150/39） |
| `createPanelForVerifiedMode:` | 已对齐（Zc→Drora 类名为有意改名） | [S] 0x74984；541/506（前 541/31） |
| `startLegacyWithWindowId:width:height:` | 已对齐 | [S] 0x813d8：尺寸收敛缺省 **360×240**（旧稿 320×240）、CVDisplayLink 六符号内联；161/163 |
| `startWithVerifiedWindowId:…` | 已对齐 | [S] 0x819a8：`srcSize` 宽高 >0 门、按 requested 尺寸收敛；213/256 |
| `startWithVerifiedWindow:…` | 断言形对齐 | [S] 0x820f0（行 5323） |
| `stop` | 已对齐 | [S] 0x82de8：官方序；不调 `[panel close]`、不清 closeButton、复位族按官方；泵租约释放；177/173 |
| `stopOnUI` | 转发 `stop` | 停面唯一实现（历史内部名，交互域调用面沿用） |
| `startOnUI`、`buildPanelOnUI:height:`、`initWithWindowId:…`、`startDisplayLinkLocked`/`stopDisplayLinkLocked`/`stopVerifiedCaptureTimerLocked`、`startVerifiedScreenshotPipeline`、`unfreezeCapture`、`closeTapped:`、`DroraPipPanelContentView` | 退役 | 官方无 |

### 采集链/呈现
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `shouldCaptureLegacyFrame` | 已对齐 | [S] 0x734d0：lead 200ms/其余 1s，`casal` 抢占时间戳 |
| `scheduleWindowIdCaptureForGeneration:`（+ 三块） | 已对齐 | [S] 0x73600：在飞停滞 2s（`+0x58`）+ 背压位 `+0x24`、全局单飞 0xbc678（budget exhausted）、worker 弱引用；worker 截帧函数 `dlsym("CGWindowListCreateImage")`（官方 U 集无直链）；worker 尾段不再复位 +0xb50/+0xb51 |
| `presentFrame:` | 已对齐 | [S] 0x80c2c：形参 NSImage、首帧 `invalidateShadow`+`startInteractionMonitor` |
| `schedulePendingPresentationForGeneration:` 呈现段 | 已对齐 | [S] 0x807b4：CGImage→NSImage（宽高 0 回落面板尺寸） |
| `hideCaptureUntilNextFrame` | 断言形对齐 | [S] 0x80b3c（行 5112） |
| `enqueueImageForPresentation:`、`requestHideForGeneration:`、`noteDisplayLink*`、`DisplayLinkCallback`、`startVerifiedPersistentStream` | 前批已对齐（本批复核零改） | 代码轴 0 缺口 |
| `PipEnqueueImageOnMain`、`PipWindowMatchesIdentity`、`PipLegacyWindowExists`、`PipResolveVerifiedIdentity`、`noteQueuedPresentation`/`notePresentationDrained`、`PipRasterizeTestImage`、`PipPostDistributedFrameNote`、`g_pipGenerationCounter` | 退役 | 官方无；全二进制零 `DistributedNotificationCenter` 引用 |

### 几何/分组显隐/委托
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `setGroupHidden:` | 已对齐 | [S] 0x751f8；+0xb50 单槽（旧稿写独立 BOOL，`isGroupHiddenFlag` 恒 false） |
| `freezeCapture` | 已对齐 | [S] 0x75a08：仅置 +0xb51 + 日志（旧稿停 displayLink/timer） |
| `layoutCloseButton` | 已对齐 | [S] 0x747ec：22×22，右上内缩 22+6 |
| `syncVerifiedGeometryToSourceBounds:` | 已对齐 | [S] 0x7f184：保右上角夹回可视区、几何更新手势、重建配置；380/371（前 380/89） |
| `windowDidChangeScreen:` / `Move:` / `Resize:`、`screenParametersDidChange:` | 已对齐 | [S] 0x80ddc–0x813d8（行 5149/5162/5171/5177） |
| `groupKey` / `setGroupKey:` | 已对齐 | [S] 0x83204/0x83210 `objc_getProperty`/`objc_setProperty_atomic_copy`（未设组返回 nil） |
| `isGroupHiddenFlag` / `isTaskCompletedFlag` | 已对齐 | 单一事实源 = +0xb50/+0xb51 原子槽 |
| `refreshVerifiedCaptureSource`、`refreshVerifiedCompositeWindow:actualWindowId:` | 断言形对齐 | [S] 0x7eb08/0x7f0b0 |
| `ClampPipBoundsToVisibleScreens` | **未对齐** | 146/120：官方 `CGRectIntersection/MinX/MaxX…`，本仓中心点+`hypot` 近似 |
| `buildVerifiedConfigurationForContentSize:sourceRect:` | **未对齐** | 172/55：缺 `CGRectIsNull×2/CGRectIsEmpty/NSScreen` |
| `adaptSourceRectModeFromFrame:generation:` | **未对齐** | `bzero` vs `calloc/free` 形态 |

### 栈/停面助手
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `PipStopAllPanels` | 已对齐 | [S] 0x833d0；逐面板直调 `[ctl stop]` |
| `PipStackPushFront` / `PipPromotePanel` | 断言形对齐 | [S] 0x88c9c/0x75704（断言后坠入常规流） |
| `PipDismissPanel` | 等价承载 | 官方内联于 tap 主队列块；本仓调用点在 tap 线程，保留主队列封送 |
| `PipIsTargetDismissed`、`PipFindPanelForVerifiedPresentation` | 等价承载（形态未对齐） | 官方 `NSString caseInsensitiveCompare`；本仓 std::string+tolower |
| `PipStackRemove/Contains/Count`、`PipStackSetPublishedBounds`、`PipSchedulePromotePanel`、`PipGroupIsActive`、`PipClearTargetDismissalsForGroup`、`PipTargetKey`、`PipRunOnMainSync` | 前批已对齐 | 代码轴 0 缺口 |

### 组操作与状态查询（NAPI → C-ABI 单实现）
| 函数 | 状态 | 官方证据 / 修改点 |
|---|---|---|
| `pip_stop_target` / `PipStopTarget` | 已对齐 | [S] 块 0x8421c：逐命中 latch++/stop/PipStackRemove |
| `pip_set_active_group` / `PipSetActiveGroup` | 已对齐 | [S] 块 0x84600：激活组 shown、**其余面板 hidden** |
| `pip_begin_turn` / `PipBeginTurn` | 已对齐 | [S] 块 0x848ec：latch++ → **停掉该组面板** → 清粘性拒（旧稿恢复显示，与官方相反） |
| `pip_task_completed` / `PipTaskCompleted` | 已对齐 | [S] 块 0x84bc0：success=0 整组拆除；未呈帧面板拆除；否则徽章 |
| `pip_freeze_group` / `PipFreezeGroup` | 已对齐 | [S] 块 0x84edc：→ `freezeCapture`（旧稿隐藏面板） |
| `pip_get_lead_target` / `PipGetLeadTarget` | 已对齐 | [S] 0x8c298（经 C-ABI，256 字节 bundle 缓冲） |
| `pip_stop`/`PipStop`/`PipDismiss`/`pip_clear_dismissed`/`PipClearDismissed`/`pip_is_dismissed`/`PipIsDismissed`/`pip_is_running`/`PipIsRunning`/`pip_stack_count`/`PipGetStackCount` | 前批已对齐 | 代码轴余项=裸 `napi_*` vs `Napi::` 包装（等价承载） |
| `PipGetStackTargets`、`PipGetWindowBounds` | 前批已对齐 | 同上；block 余 `strlen/memmove` 小缺口 |
| `RegisterPip` | 未改 | 导出序一致（矩阵 `keys` 同） |

## 四、四项缺陷闭合证据（锁定态实测 + 二进制静态）

实测条件：node 24.14.0 全新宿主锁步（每场景官方/pip25 各一枚），受控测试靶，`winq` 窗口服务器视图，
`ZCODE_CUA_PIP_DEBUG=1` 调试日志。工具与原始输出：`/tmp/batch25-pip/probe/`（`cmpseq.mjs`、`runcmp.sh`、
`cmp-run3.txt`、`pipprobe.mjs`、`pumplog-*.txt`）。

锁定态限制 [E]：`CGGetActiveDisplayList` count=0 → `CVDisplayLinkCreateWithActiveCGDisplays` 返回
**-6661**、link=NULL（`/tmp/batch25-pip/cvprobe/cvprobe`）。因此官方与 pip25 的 legacy/verified-fallback
启动在建板后于 display link 处失败并 `[self stop]`、返回 false——**双方同路径同结果**，但显示链活跃时的
行为（帧采集、面板在屏、死锁）在该状态不可达。

| 缺陷 | 官方 | pip25 | 判定 |
|---|---|---|---|
| ① 未开门 `pipStart(W,320,230)` | false；running/stack=0 | 同 | SAME |
| ① `pipSetEnabled(true)`→`pipSetEnabled("yes"/[]/5/null)`→`pipStart` | true→false | 同 | SAME（4 场景） |
| ② 开门后 `pipStart(W,320,230)` | false*；`winq`=`L3 320x231@2220,481 on=0 a=1` | false*；同 | SAME |
| ② `pipStart(W)` / `(W,0,0)` 缺省尺寸 | 面板 `360x241@2180,481` | 同 | SAME |
| ② `verified-async` 面板 | position `x=2221 y=729` | 同 | SAME（日志 10 行逐字） |
| ③ `init` 建队列 | super init→bzero→`dispatch_queue_create`×3 | 同 | [S] 调用序同 |
| ③ 帧队列来源 | `[+0xd8]`（`_sampleQueue`） | `ldr x20,[x20,#0x278]`→`dispatch_async` | [S] 同构 |
| ③ `stop` | …→`CVDisplayLinkStop`→`CVDisplayLinkRelease`→`dispatch_source_cancel`→…→`pump_release` | 同序 | [S] 同 |
| ④ `ghostInit`→`pipStart` | 15.2ms 返回，无 HANG | 14.5ms，无 HANG | SAME；日志逐字 |

\* 锁定态 display link 不可用所致（见上），非门或建板失败。

`PipStartLegacy` 块调用序（pip25 反汇编）：`PipIsTargetDismissed`→`ghost_ensure_nsapp`→`PipLog`→
`PipStopAllPanels`→`objc_alloc_init`→`startLegacyWithWindowId:width:height:`→`PipStackPushFront`→
`scheduleInteractionReadinessDeadline`（失败支 `stop`）——与官方 0x90738 一致。

23 场景（`cmp-run3.txt`）：gate-noEnable、enable+start、dims-frac/negative/huge2/huge/default/tiny、wid0-bad、
setbad、set-noargs、set-true-noarg-then-bad、dismiss-flow、group-ops-noPanel、bad-args、verified-sync、
verified-async-noEnable、verified-async、verified-async-wrongBundle、verified-async-bundleCase、composite-async、
composite-mismatch、stop-fresh-twice —— **全部 SAME**。

实测中纠正的三处误读（均先有 [E] 差异、再回官方反汇编定位 [S]）：SCK 解析大小写敏感（→
`caseInsensitiveCompare`）、`excludingDesktopWindows:YES`（→ NO，窗数 300→297 与官方同）、空 bundle 未即时
拒绝（→ 官方 0x85e50 空串门）。

## 五、沙箱构建与门禁

- 沙箱：`/tmp/batch25-pip/packages/zcode-cua-helper/native/reverse`（repo 生成器 sha `a5f2ac60…` +
  pip25 补丁）；补丁对**当前 repo 生成器** `--check`：87 锚全部命中、45 sha1 相符、49 后置条件通过。
- `python3 generate-mac-rebuilt.py --verify`：7 文件门 OK，**136 导出 / 136 implemented**。
- `make -j4 Release/ax_native_mac_rebuilt.node`：rc=0，**0 error**；告警多重集（文件:文本归一）与未打补丁
  基线**完全一致**（28=28）。
- `node parity/linkgate.mjs`：动态查找符号 **99（系统 99 / 内部 0）**；基线 98（98/0）。差分：去
  `_CGWindowListCreateImage`（官方 U 集亦无）、去 `_NSZeroRect`、加 `_kCACornerCurveContinuous`（官方有）。
- 产物：基线 1,057,864 B → pip25 **1,035,496 B**（−22,368 B）；sha256 `15aeb91027fab0a3…9dc05`；
  导出 T 149（基线 149，未变）；text 符号 1764→1730（退役 41、新增 7，含官方同名
  `____ZL14PipStartLegacyjii_block_invoke`）。`src/pip_window.mm` 6714→6409 行。

## 六、代码轴复跑（`parity/codeparity.mjs`）

全局（基线→pip25）：fnWithMissingCalls 138→128，missingCallTotal 435→400，extraCallTotal 244→212，
missingStrTotal 102→70，fnBiggerOurs 33→21，onlyOur 327→293，apiGapCount 124→107。

域内（170 个同名函数）：有 missing 缺口 65→47；**missing 全闭合 19**：`freezeCapture`、`groupKey`、
`hideCaptureUntilNextFrame`、`presentFrame:`、`refreshVerifiedCaptureSource`、
`refreshVerifiedCompositeWindow:actualWindowId:`、`screenParametersDidChange:`、`setGroupHidden:`、
`setGroupKey:`、`startLegacyWithWindowId:width:height:`、`startWithVerifiedWindow:…`、
`startWithVerifiedWindowId:…`、`stop`、`syncVerifiedGeometryToSourceBounds:`、`windowDidChangeScreen:`、
`windowDidMove:`、`windowDidResize:`、`PipStopAllPanels`、`PipStart`（内联 λ 退役→共用
`ParseOptionalDimension`）。余 47 见附录（多数为裸 `napi_*` vs `Napi::` 包装、Zc/Drora 类名改名）。

## 七、矩阵复测

**待解锁复测。** 本轮一次 `--wait-unlock --wait-min 60`（后台，日志 `/tmp/batch25-pip/matrix-c-pip.log`），
落笔时会话仍锁定。解锁后确切命令（仓库根相对路径）：

```bash
cd packages/zcode-cua-helper/native/reverse/parity
N="$HOME/.volta/tools/image/node/24.14.0/bin/node"
$N parity-matrix.mjs --tiers C --only 'C/pip/' --skip-global --ours /tmp/batch25-pip/pip25.node --out /tmp/cua-parity/runs/pip25-c
$N parity-matrix.mjs --tiers A --a-kind curated --only 'A/pip' --skip-global --ours /tmp/batch25-pip/pip25.node --out /tmp/cua-parity/runs/pip25-a
node /tmp/cua-parity/pngcmp.mjs   # 面板截图像素残差量化（<out>/shots）
```

基线（ext1，`C/pip/*` stable）19 例：start-legacy ×11、start-verified ×3、start-*-async ×3、dismiss-flow、
enabled-gate、stack-two-groups、stop-twice、interaction-ready-timeline。预期：①②③④ 闭合后多数转 same；
**未验证**的部分如实列出——面板在屏像素残差性质、显示链活跃时 pump 宿主死锁是否消失、
`dims-default` 双面板窗口提交时序（§八）、`interaction-ready-timeline`（交互监控域）。

## 八、未对齐 / 遗留登记与跨域移交

**本域未对齐（在范围内，本批未做）**
1. `ClampPipBoundsToVisibleScreens`（146/120）、`buildVerifiedConfigurationForContentSize:sourceRect:`（172/55）、
   `adaptSourceRectModeFromFrame:generation:`（bzero/calloc）——逻辑近似件，未按官方重写。
2. `PipIsTargetDismissed`、`PipFindPanelForVerifiedPresentation`、`PipGetStackTargets` block——字符串比较/
   构造形态差（行为等价：bundle 大小写不敏感已由 [E] 验证）。
3. NAPI 包装统一用 `Napi::` C++ 包装而非裸 `napi_*`（等价承载，约 35 处 missing N-API 计数）。
4. `Execute` 的 SCK 解析官方内联、本仓在 ARC TU（代码轴显示 `SCShareableContent` 类引用 missing）。

**残留观察（[E]，锁定态）**
- `dims-default`：第二次 `pipStart` 后立即 `winq`，官方两枚面板均已向窗口服务器提交，本仓第二枚尚为
  `0x0@0,0`（返回值/日志相同）。三次复跑 DIFF、DIFF、SAME——时序性；解锁复测时复核
  `C/pip/start-legacy-default-size`。
- 窗口服务器高度比请求值大 1（230→231、240→241）：官方与本仓一致，非差异。

**跨域移交（本批不碰）**
- 交互监控域：`startInteractionTestPanelWidth:height:` 因 `presentFrame:` 形参改 NSImage、
  `buildPanelOnUI:height:` 退役，做了**两行编译强制适配**（`createPanelForVerifiedMode:NO`、
  `presentFrame:testImage`）；`PipRasterizeTestImage` 随之退役。`showTaskCompletionBadge` 族仍并写
  `_groupHidden`/`_taskCompleted` BOOL（已非事实源，可删）。`PipPostDistributedOwnershipNote`
  （`NSDistributedNotificationCenter`）官方全二进制零引用。`refreshInteractionGeometryCancelGesture:` 等仍为
  日志代中止断言形。
- ghost 域：锁定态 `ghostInit` 官方返回 **false**、本仓 **true**（`pumplog-*` 同批探针可见）。
- 官方 `pipStartInteractionTestPanel` 块在 `alloc init` 前调 `ghost_ensure_nsapp`（0x88798），本仓省略。

**纪律声明**：未 commit；未改 `parity/` 矩阵代码与 sha 常量；补丁**尚未应用到 repo 生成器**（只做了
`--check`，等整合轮）；矩阵解锁态结果未产出，本文不含任何编造的复测数字。

## 附录 A：域内代码轴缺口函数前后对照（codeparity，前=基线 1,057,864B，后=pip25 1,035,496B）

| 函数 | 指令 官/我 前→后 | 前 missing（调用/类/字符串/N-API） | 后 missing | 后 extra |
|---|---|---|---|---|
| `-[DroraPipController adaptSourceRectModeFromFrame:generation:]` | 372/364 → 372/364 | bzero | bzero | calloc、CGColorSpaceRelease、free×2 |
| `-[DroraPipController buildVerifiedConfigurationForContentSize:sourceRect:]` | 172/55 → 172/55 | CGRectIsNull×2、CGRectIsEmpty / NSScreen | CGRectIsNull×2、CGRectIsEmpty / NSScreen |  |
| `-[DroraPipController createPanelForVerifiedMode:]` | 541/31 → 541/506 | objc_alloc×4、objc_msgSend$screenParametersDidChange: / NSScreen、NSPanel、NSNotificationCenter、NSColor、NSView、ZcPipImageView、ZcPipCloseButtonView | ZcPipImageView、ZcPipCloseButtonView | DroraPipImageView、DroraPipCloseButtonView |
| `-[DroraPipController freezeCapture]` | 65/22 → 65/62 | NSAssertionHandler、NSString / pipwindow.mm、PiP capture freeze must run on main |  |  |
| `-[DroraPipController groupKey]` | 3/6 → 3/3 | objc_getProperty |  |  |
| `-[DroraPipController hideCaptureUntilNextFrame]` | 131/99 → 131/132 | NSAssertionHandler、NSString / pipwindow.mm、PiP capture hiding must run on the main thread |  |  |
| `-[DroraPipController init]` | 150/39 → 150/160 | objc_msgSend$init、bzero / ZcPipController | ZcPipController | DroraPipController |
| `-[DroraPipController presentFrame:]` | 108/98 → 108/106 | NSAssertionHandler、NSString / pipwindow.mm、PiP frame presentation must run on the main thread |  |  |
| `-[DroraPipController refreshInteractionGeometryCancelGesture:]` | 85/43 → 85/43 | NSAssertionHandler、NSString / pipwindow.mm、PiP external geometry refresh must run on main | NSAssertionHandler、NSString / pipwindow.mm、PiP external geometry refresh must run on main |  |
| `-[DroraPipController refreshVerifiedCaptureSource]` | 249/162 → 249/191 | NSAssertionHandler、NSString / pipwindow.mm、PiP capture source refresh must run on the main thread |  |  |
| `-[DroraPipController refreshVerifiedCompositeWindow:actualWindowId:]` | 179/107 → 179/132 | NSAssertionHandler、NSString / pipwindow.mm、PiP composite refresh must run on main |  |  |
| `-[DroraPipController screenParametersDidChange:]` | 107/41 → 107/88 | NSAssertionHandler、NSString / pipwindow.mm、PiP screen topology changes must run on main |  |  |
| `-[DroraPipController setGroupHidden:]` | 152/42 → 152/156 | NSAssertionHandler、NSString / pipwindow.mm、PiP group visibility must change on main |  |  |
| `-[DroraPipController setGroupKey:]` | 2/21 → 2/2 | objc_setProperty_atomic_copy |  |  |
| `-[DroraPipController startLegacyWithWindowId:width:height:]` | 161/85 → 161/163 | CVDisplayLinkCreateWithActiveCGDisplays、CVDisplayLinkSetOutputCallback、CGMainDisplayID、CVDisplayLinkSetCurrentCGDisplay、CVDisplayLinkStart / NSAssertionHandler、NSString / pipwindow.mm、PiP UI must start on the main thread |  |  |
| `-[DroraPipController startWithVerifiedWindow:windowId:expectedPid:expectedBundleI…` | 339/191 → 339/216 | NSAssertionHandler、NSString / pipwindow.mm、PiP UI must start on the main thread |  |  |
| `-[DroraPipController startWithVerifiedWindowId:expectedPid:expectedBundleId:sourc…` | 213/112 → 213/256 | CVDisplayLinkCreateWithActiveCGDisplays、CVDisplayLinkSetOutputCallback、CGMainDisplayID、CVDisplayLinkSetCurrentCGDisplay、CVDisplayLinkStart / NSAssertionHandler、NSString / pipwindow.mm、PiP UI must start on the main thread |  | strlen、memmove |
| `-[DroraPipController stop]` | 177/148 → 177/173 | CVDisplayLinkStop、CVDisplayLinkRelease / NSAssertionHandler、NSString / pipwindow.mm、PiP UI must stop on the main thread |  |  |
| `-[DroraPipController syncVerifiedGeometryToSourceBounds:]` | 380/89 → 380/371 | NSScreen、NSAssertionHandler、NSString / pipwindow.mm、PiP geometry updates must run on the main thread |  |  |
| `-[DroraPipController windowDidChangeScreen:]` | 108/53 → 108/92 | NSAssertionHandler、NSString / pipwindow.mm、PiP screen changes must run on the main thread |  |  |
| `-[DroraPipController windowDidMove:]` | 84/38 → 84/71 | NSAssertionHandler、NSString / pipwindow.mm、PiP window moves must run on the main thread |  |  |
| `-[DroraPipController windowDidResize:]` | 84/38 → 84/71 | NSAssertionHandler、NSString / pipwindow.mm、PiP window resizes must run on the main thread |  |  |
| `__Z10PipDismissRKN4Napi12CallbackInfoE` | 67/25 → 67/25 | NSThread / napi_get_boolean×2、napi_delete_reference | NSThread / napi_get_boolean×2、napi_delete_reference |  |
| `__Z12PipBeginTurnRKN4Napi12CallbackInfoE` | 170/423 → 170/96 | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean |  |
| `__Z12PipIsRunningRKN4Napi12CallbackInfoE` | 46/22 → 46/22 | napi_get_boolean、napi_delete_reference | napi_get_boolean、napi_delete_reference |  |
| `__Z13PipSetEnabledRKN4Napi12CallbackInfoE` | 164/114 → 164/108 | NSThread / napi_typeof、napi_delete_reference×2、napi_get_boolean、napi_get_undefined | NSThread / napi_delete_reference、napi_get_boolean、napi_get_undefined |  |
| `__Z13PipStopTargetRKN4Napi12CallbackInfoE` | 461/646 → 461/223 | napi_typeof×3、napi_delete_reference×8、napi_get_undefined×6、napi_get_value_double×2、napi_get_boolean | napi_typeof×3、napi_delete_reference×8、napi_get_undefined×6、napi_get_value_double×2、napi_get_boolean |  |
| `__Z14PipFreezeGroupRKN4Napi12CallbackInfoE` | 170/369 → 170/96 | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean |  |
| `__Z14PipIsDismissedRKN4Napi12CallbackInfoE` | 46/27 → 46/27 | napi_get_boolean、napi_delete_reference | napi_get_boolean、napi_delete_reference |  |
| `__Z16PipGetLeadTargetRKN4Napi12CallbackInfoE` | 220/111 → 220/83 | napi_create_object、napi_delete_reference×6、napi_get_null、napi_create_double×2、napi_set_named_property×2 | napi_create_object、napi_delete_reference×6、napi_get_null、napi_create_double×2、napi_set_named_property×2 |  |
| `__Z16PipGetStackCountRKN4Napi12CallbackInfoE` | 57/22 → 57/22 | napi_create_double、napi_delete_reference | napi_create_double、napi_delete_reference |  |
| `__Z16PipStartVerifiedRKN4Napi12CallbackInfoE` | 43/265 → 43/3 | napi_get_boolean | napi_get_boolean、napi_delete_reference |  |
| `__Z16PipTaskCompletedRKN4Napi12CallbackInfoE` | 288/436 → 288/156 | napi_typeof×2、napi_delete_reference×5、napi_get_undefined×4、napi_get_boolean | napi_typeof×2、napi_delete_reference×5、napi_get_undefined×4、napi_get_boolean |  |
| `__Z17PipClearDismissedRKN4Napi12CallbackInfoE` | 63/13 → 63/13 | NSThread / napi_get_boolean×2、napi_delete_reference | NSThread / napi_get_boolean×2、napi_delete_reference |  |
| `__Z17PipSetActiveGroupRKN4Napi12CallbackInfoE` | 170/380 → 170/96 | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean | napi_typeof、napi_delete_reference×3、napi_get_undefined×2、napi_get_boolean |  |
| `__Z18PipGetStackTargetsRKN4Napi12CallbackInfoE` | 812/425 → 812/425 | NSThread / napi_create_array_with_length、napi_delete_reference×17、napi_create_object、napi_create_double×4、napi_set_named_property×4、napi_create_string_utf8×2、napi_get_boolean×5 | NSThread / napi_create_array_with_length、napi_delete_reference×17、napi_create_object、napi_create_double×4、napi_set_named_property×4、napi_create_string_utf8×2、napi_get_boolean×5 |  |
| `__Z18PipGetWindowBoundsRKN4Napi12CallbackInfoE` | 423/167 → 423/167 | NSThread / napi_create_object、napi_delete_reference×12、napi_get_null、napi_create_double×5、napi_set_named_property×5 | NSThread / napi_create_object、napi_delete_reference×12、napi_get_null、napi_create_double×5、napi_set_named_property×5 | _Block_object_dispose |
| `__Z21PipIsInteractionReadyRKN4Napi12CallbackInfoE` | 46/117 → 46/117 | napi_get_boolean、napi_delete_reference | napi_get_boolean、napi_delete_reference |  |
| `__Z21PipStartVerifiedAsyncRKN4Napi12CallbackInfoE` | 458/377 → 458/351 | objc_alloc / NSString、NSThread / napi_typeof、napi_get_undefined×3 | napi_typeof、napi_delete_reference×4、napi_get_undefined×3、napi_queue_async_work |  |
| `__Z28PipSetLiveLegacyCaptureDelayRKN4Napi12CallbackInfoE` | 177/94 → 177/94 | napi_typeof、napi_delete_reference×3、napi_get_boolean×3、napi_get_undefined | napi_typeof、napi_delete_reference×3、napi_get_boolean×3、napi_get_undefined |  |
| `__Z30PipStartVerifiedCompositeAsyncRKN4Napi12CallbackInfoE` | 563/541 → 563/398 | objc_alloc / NSString、NSThread / napi_typeof、napi_get_undefined×4 | napi_typeof、napi_delete_reference×5、napi_get_undefined×4、napi_queue_async_work |  |
| `__Z32PipEvaluateDoubleClickActivationRKN4Napi12CallbackInfoE` | 196/300 → 196/300 | napi_get_boolean | napi_get_boolean |  |
| `__Z34PipGetLiveLegacyCaptureDiagnosticsRKN4Napi12CallbackInfoE` | 234/69 → 234/69 | napi_create_object、napi_delete_reference×6、napi_get_boolean、napi_set_named_property×5、napi_create_double×2 | napi_create_object、napi_delete_reference×6、napi_get_boolean、napi_set_named_property×5、napi_create_double×2 |  |
| `__Z7PipStopRKN4Napi12CallbackInfoE` | 66/15 → 66/16 | NSThread / napi_get_boolean×2、napi_delete_reference | NSThread / napi_get_boolean×2、napi_delete_reference |  |
| `__Z8PipStartRKN4Napi12CallbackInfoE` | 231/162 → 231/158 | napi_typeof、napi_delete_reference×3、napi_get_boolean×3、napi_get_undefined | napi_delete_reference×2、napi_get_boolean×3、napi_get_undefined |  |
| `__ZL16PipStopAllPanelsPKc` | 157/129 → 157/144 | NSAssertionHandler、NSString / pipwindow.mm、PiP stop-all must run on main |  |  |
| `__ZL20PipIsTargetDismissedijRKNSt3__112basic_stringIcNS_11char_traitsIcEENS_9allo…` | 104/74 → 104/74 | objc_alloc | objc_alloc |  |
| `__ZL35PipFindPanelForVerifiedPresentationjiP8NSStringRKNSt3__112basic_stringIcNS1…` | 180/319 → 180/319 | objc_alloc / NSString | objc_alloc / NSString | strlen×3、memmove×3、__tolower×4 |
| `__ZN12_GLOBAL__N_130ClampPipBoundsToVisibleScreensE6CGRectRKNSt3__15arrayIS0_Lm32…` | 146/120 → 146/120 | CGRectIsEmpty、CGRectIntersection、CGRectGetMinX、CGRectGetMaxX、CGRectGetMinY、CGRectGetMaxY | CGRectIsEmpty、CGRectIntersection、CGRectGetMinX、CGRectGetMaxX、CGRectGetMinY、CGRectGetMaxY | hypot |
| `__ZN22VerifiedPipStartWorker4OnOKEv` | 512/260 → 512/465 | objc_alloc×2、objc_alloc_init×2 / ZcPipController×2 | objc_alloc / ZcPipController×2 | DroraPipController×2 |
| `__ZN22VerifiedPipStartWorker7ExecuteEv` | 300/87 → 300/113 | objc_alloc / NSString、SCShareableContent | SCShareableContent |  |
| `__ZN22VerifiedPipStartWorker7ResolveEb` | 73/43 → 73/46 | napi_get_boolean、napi_delete_reference、napi_resolve_deferred | napi_get_boolean、napi_delete_reference、napi_resolve_deferred |  |
| `__ZZ8PipStartRKN4Napi12CallbackInfoEENK3$_0clEmiPi` | 278/76 → —/— | napi_typeof×3、napi_delete_reference×6、napi_get_undefined×3、napi_get_value_double | （函数消失） |  |
| `__ZZN12_GLOBAL__N_128CopyPipVisibleScreenSnapshotEP8NSScreenENK3$_0clES1_` | 101/29 → 101/29 | CGDisplayBounds、CGRectIsNull、CGRectIsEmpty / NSScreenNumber | CGDisplayBounds、CGRectIsNull、CGRectIsEmpty / NSScreenNumber |  |
| `____Z18PipGetStackTargetsRKN4Napi12CallbackInfoE_block_invoke` | 293/31 → 293/31 | strlen×2、memmove×2 | strlen×2、memmove×2 |  |
| `____ZL14PipStartLegacyjii_block_invoke` | —/— → 129/145 | （前不存在） | ZcPipController | DroraPipController |
| `_pip_begin_turn` | 63/20 → 63/44 | NSString、NSThread | NSThread |  |
| `_pip_clear_dismissed` | 17/3 → 17/3 | NSThread | NSThread |  |
| `_pip_freeze_group` | 63/20 → 63/44 | NSString、NSThread | NSThread |  |
| `_pip_get_lead_target` | 99/21 → 99/21 | snprintf | snprintf |  |
| `_pip_prepare_synthetic_pointer_down` | 83/20 → 83/20 | _Block_object_dispose / NSThread | _Block_object_dispose / NSThread |  |
| `_pip_set_active_group` | 65/20 → 65/45 | NSString、NSThread | NSThread |  |
| `_pip_set_enabled` | 47/20 → 47/20 | NSThread | NSThread |  |
| `_pip_stop` | 20/3 → 20/3 | NSThread | NSThread |  |
| `_pip_stop_target` | 65/21 → 65/46 | NSString、NSThread | NSThread |  |
| `_pip_task_completed` | 65/21 → 65/47 | NSString、NSThread | NSThread |  |

- 域内同名函数（任一侧存在）：170；前有 missing 缺口：65；后仍有 missing 缺口：47；missing 全闭合：19
- 域内 missing 全闭合函数：-[DroraPipController freezeCapture]；-[DroraPipController groupKey]；-[DroraPipController hideCaptureUntilNextFrame]；-[DroraPipController presentFrame:]；-[DroraPipController refreshVerifiedCaptureSource]；-[DroraPipController refreshVerifiedCompositeWindow:actualWindowId:]；-[DroraPipController screenParametersDidChange:]；-[DroraPipController setGroupHidden:]；-[DroraPipController setGroupKey:]；-[DroraPipController startLegacyWithWindowId:width:height:]；-[DroraPipController startWithVerifiedWindow:windowId:expectedPid:expectedBundleI…；-[DroraPipController startWithVerifiedWindowId:expectedPid:expectedBundleId:sourc…；-[DroraPipController stop]；-[DroraPipController syncVerifiedGeometryToSourceBounds:]；-[DroraPipController windowDidChangeScreen:]；-[DroraPipController windowDidMove:]；-[DroraPipController windowDidResize:]；__ZL16PipStopAllPanelsPKc；__ZZ8PipStartRKN4Napi12CallbackInfoEENK3$_0clEmiPi
- 域内同名函数消失（我方退役）：1 个：__ZZ8PipStartRKN4Napi12CallbackInfoEENK3$_0clEmiPi
- 域内新增同名函数：____ZL14PipStartLegacyjii_block_invoke

## 附录 B：官方 pip 域 NSAssert 站点（签名串 / 行号 / 文案；地址=handleFailureInFunction: 调用点）

```
0753b4 | 2160 (0x870) | '-[ZcPipController setGroupHidden:]' | 'PiP group visibility must change on main'
07571c | 1651 (0x673) | 'void PipPromotePanel(ZcPipController *__strong)' | 'PiP promotion must run on main'
075a9c | 2234 (0x8ba) | '-[ZcPipController freezeCapture]' | 'PiP capture freeze must run on main'
075bb8 | 2244 (0x8c4) | '-[ZcPipController showTaskCompletionBadge]' | 'PiP completion badge must be added on main'
075f38 | 2266 (0x8da) | '-[ZcPipController startInteractionMonitor]' | 'PiP input monitor must start on the main thread'
076690 | 2380 (0x94c) | '-[ZcPipController publishInteractionMonitorForGeneration:attempt:]' | 'PiP interaction publication must run on main'
076bd4 | 2436 (0x984) | '-[ZcPipController commitInteractionMonitorForGeneration:panelWindowId:bounds:]' | 'PiP interaction commit must run on main'
0770f4 | 2565 (0xa05) | '-[ZcPipController refreshInteractionOwnershipSampleAfterDrag]' | 'post-drag sample reseed must run on main'
078a74 | 2983 (0xba7) | '-[ZcPipController beginInteractionGeometryUpdateCancelGesture:]' | 'PiP geometry fencing must run on main'
078d54 | 3010 (0xbc2) | '-[ZcPipController finishInteractionGeometryUpdateForWindowId:]' | 'PiP geometry publication must run on main'
079128 | 3049 (0xbe9) | '-[ZcPipController refreshInteractionGeometryCancelGesture:]' | 'PiP external geometry refresh must run on main'
0793a4 | 3084 (0xc0c) | '-[ZcPipController scheduleInteractionReadinessDeadline]' | 'PiP readiness deadline must start on main'
079660 | 3109 (0xc25) | '-[ZcPipController failInteractionMonitorForGeneration:]' | 'PiP interaction failure must run on main'
07ad8c | 1765 (0x6e5) | 'void PipDismissPanel(ZcPipController *__strong)' | 'PiP panel dismissal must run on main'
07bc10 | 3854 (0xf0e) | '-[ZcPipController applyQueuedInteractionForGeneration:visibilityEpoch:]' | 'PiP drag presentation must run on the main thread'
07c22c | 3992 (0xf98) | '-[ZcPipController moveInteractionTestPanelToPoint:]' | 'PiP test panel move must run on main'
07c66c | 4061 (0xfdd) | '-[ZcPipController sampleInteractionOwnershipAtPoint:requiresNoUnderlay:]' | 'PiP ownership fixture must run on main'
07d044 | 4313 (0x10d9) | '-[ZcPipController copyInitialHitSurface]' | 'PiP hit-surface fixture must run on main'
07d368 | 4349 (0x10fd) | '-[ZcPipController simulateUserInputDisableReleaseRace]' | 'PiP interaction race fixture must run on main'
07d85c | 4408 (0x1138) | '-[ZcPipController simulateSyntheticReservationInterleaving]' | 'PiP reservation interleaving fixture must run on main'
07db44 | 4505 (0x1199) | '-[ZcPipController simulateForeignContinuationPassThrough]' | 'PiP foreign continuation fixture must run on main'
07de40 | 4555 (0x11cb) | '-[ZcPipController simulatePersistentCaptureFailures]' | 'PiP persistent capture failure fixture must run on main'
07e2f0 | 4571 (0x11db) | '-[ZcPipController simulateSyntheticAdmissionTimeoutFencing]' | 'PiP admission-timeout fixture must run on main'
07e7a8 | 4644 (0x1224) | '-[ZcPipController simulateTimeoutDrainRecovery]' | 'PiP timeout drain fixture must run on main'
07eb08 | 4713 (0x1269) | '-[ZcPipController refreshVerifiedCaptureSource]' | 'PiP capture source refresh must run on the main thread'
07f0b0 | 4772 (0x12a4) | '-[ZcPipController refreshVerifiedCompositeWindow:actualWindowId:]' | 'PiP composite refresh must run on main'
07f638 | 4797 (0x12bd) | '-[ZcPipController syncVerifiedGeometryToSourceBounds:]' | 'PiP geometry updates must run on the main thread'
080b90 | 5112 (0x13f8) | '-[ZcPipController hideCaptureUntilNextFrame]' | 'PiP capture hiding must run on the main thread'
080d60 | 5137 (0x1411) | '-[ZcPipController presentFrame:]' | 'PiP frame presentation must run on the main thread'
080f18 | 5149 (0x141d) | '-[ZcPipController windowDidChangeScreen:]' | 'PiP screen changes must run on the main thread'
08106c | 5162 (0x142a) | '-[ZcPipController windowDidMove:]' | 'PiP window moves must run on the main thread'
0811bc | 5171 (0x1433) | '-[ZcPipController windowDidResize:]' | 'PiP window resizes must run on the main thread'
081348 | 5177 (0x1439) | '-[ZcPipController screenParametersDidChange:]' | 'PiP screen topology changes must run on main'
081614 | 5191 (0x1447) | '-[ZcPipController startLegacyWithWindowId:width:height:]' | 'PiP UI must start on the main thread'
081930 | 5242 (0x147a) | '-[ZcPipController startInteractionTestPanelWidth:height:]' | 'PiP interaction test panel must start on main'
081c68 | 5273 (0x1499) | '-[ZcPipController startWithVerifiedWindowId:expectedPid:expectedBundleId:sourceSize:width:height:]' | 'PiP UI must start on the main thread'
08213c | 5323 (0x14cb) | '-[ZcPipController startWithVerifiedWindow:windowId:expectedPid:expectedBundleId:width:height:]' | 'PiP UI must start on the main thread'
08303c | 5604 (0x15e4) | '-[ZcPipController stop]' | 'PiP UI must stop on the main thread'
0835a8 | 1747 (0x6d3) | 'void PipStopAllPanels(const char *)' | 'PiP stop-all must run on main'
088cb0 | 1690 (0x69a) | 'void PipStackPushFront(ZcPipController *__strong)' | 'PiP stack push must run on main'
09192c | 5725 (0x165d) | 'bool PipStartResolvedVerifiedWindow(SCWindow *__strong, uint32_t, uint32_t, pid_t, NSString *__strong, int, int, uint64_t, const std::string &)' | 'verified PiP completion must run on the main thread'
```
