# 批次 25 · pipx 域（PiP 窗口交互与监控）代码轴对齐——pipx25-batch25.md

日期：2026-11-24。执行者：PiP 交互/监控域专员。补丁：`batches/pipx25-batch25.py`
（60 组 op = 47 组精确锚 + 13 组区间锚；区间锚带旧区段 sha1；模拟应用后 30 项后置条件）。

基准：官方 3.19.1 `ax_native.node`（sha256 前缀 `cfb4cd98194cdea6`，1,088,928B）。本文地址全部是该二进制的
地址，反汇编取自 lldb（`llvm-objdump` 会把 `casal`/`ldaprb`/`stlrb` 等原子与 acquire/release 指令印成
`.long`，本域这类指令很多，所以没有用 `off.dis` 缓存作依据）。

证据级：`[S]` 官方反汇编逐指令（写地址）；`[E]` 实测；`[I]` 推断。**本批没有 `[E]`**——全程只有静态取证。

**本批没有做任何运行时行为验证。** 取证时机器解锁、用户在用：没有调用任何 `pip*` / ghost / 注入类导出，
没有启动测试靶，没有运行 `parity-matrix.mjs`，没有读写剪贴板。唯一的"运行"是沙箱构建、
`--verify`、`linkgate`、`codeparity`（后两者只读两个 `.node` 文件）。所有修改只有静态依据 +
编译/链接门通过，解锁后需要行为矩阵复测（清单见 §四）。

分工（主会话裁定，2026-11-24）：`buildVerifiedConfigurationForContentSize:sourceRect:` 与
`@interface SCStreamConfiguration` 归主会话 `pipcfg25`，本补丁不以它们作锚、不修改；
`publishInteractionMonitorForGeneration:attempt:` 的"无泵宿主"内联兜底保留不改（§六）。

---

## 一、逐项：官方证据 → 我方修前 → 修改 → 未验证项

取证中最要紧的一条贯穿多个函数：**我方把 AppKit 坐标系的矩形直接拿去和 Quartz 坐标系的点比较**。
`CGEventGetLocation` 给的是 Quartz 系（原点在主屏左上，y 向下）；`[_panel frame]`、
`[_closeButton convertRectToScreen:]`、`[NSScreen visibleFrame]` 给的是 AppKit 系（y 向上）。
旧稿在拖拽命中、关闭热区、几何收口、拖拽夹边四处都这样混用，结果是命中区和热区被镜像到面板的另一半
（面板贴着屏幕顶部摆放，所以镜像后基本完全错开）。下面各项分别修。

### A. 交互监视器与就绪

**A1 `acceptsGeneration:`（0x73400）**
- `[S]` `add x8,x0,#0x18; ldaprb w8,[x8]; tbz w8,#0 → 返回 0`；`add x8,x0,#0x10; ldapr x8,[x8];
  cmp x8,x2; cset w0,eq`。即 `_acceptingFrames(+0x18) && _generation(+0x10) == gen`。`+0x18` 的写点：
  init 0x731e0（0）、`startLegacy…` 0x81560（1）、`startInteractionTestPanelWidth:height:` 0x817b8（1）、
  `startWithVerifiedWindowId…` 0x81bd0（1）、`startWithVerifiedWindow…` 0x81f70（1）、`stop` 0x82e18（0）。
- 我方修前：`return _running && _generation == gen;`——读的是 `_running` 而不是 `+0x18`。
- 修改：改读 `_acceptingFrames`（acquire）。**连带**：`startInteractionTestPanelWidth:height:` 旧稿只写
  `_generation = 1; _running = YES;`，缺 `+0x18 = 1`（官方 0x817b8–0x817bc）——不改的话测试面板路径在
  `acceptsGeneration:` 改读 `+0x18` 之后会恒判世代失效，所以同时补上；该函数的主线程断言换成 NSAssert 形
  （官方 0x818dc–0x81944，行 5242）。
- 未验证：`_running` 与 `+0x18` 不同步的窗口（stop 中两者写点相隔 0x82e18–0x82e7c）里的异步块行为。

**A2 `acceptsInteractionGeneration:`（0x73428）**
- `[S]` `ldapr x8,[x0+0xf8]; cmp x8,x2; cset w0,eq`——只比对交互世代，没有 running 门（官方的 running 门
  在各调用方自己判，例如 `failInteractionMonitorForGeneration:` 0x795d4）。
- 我方修前：`[self isRunningFlag] && gen 相等`。修改：去掉 running 门。

**A3 `startInteractionMonitor`（0x75d9c）——tap 块投递队列**
- `[S]` 0x75e4c `ldr x19,[x0,#0xe8]`，0x75e90 `dispatch_async(x19, block)`。全二进制 `+0xe8` 只有两个读点：
  init（0x7329c，存入 0x732a0）和这里。即 tap 块跑在 init 急建的 `+0xe8` 串行队列上。
- 我方修前：惰性 `dispatch_queue_create("dev.zcode.cua-helper.pip-monitor")`，为空时兜底到全局
  utility 队列。修改：改投 `_interactionQueue`（init 已建的 `dev.zcode.cua-helper.pip-input`），惰性队列退役。
- 同函数的主线程断言换 NSAssert 形（官方 0x75ee4–0x75f4c，行 2266）。
- **未动，需裁定（§三.1）**：官方 `CGEventTapCreate` 0x75fd0–0x75fe0 的实参是
  `(kCGSessionEventTap=1, kCGHeadInsertEventTap=0, options=0, mask=0x66, cb, self)`——`options=0` 是可改写/
  可吞事件的主动 tap，掩码 `0x66` = down|up|moved|dragged；我方是 `kCGEventTapOptionListenOnly`、
  掩码 `0x62`（缺 moved）。

**A4 `publishInteractionMonitorForGeneration:attempt:`（0x763cc）**
- 只把主线程断言换成 NSAssert 形（官方 0x7663c–0x766b0，行 2380）。门族、16ms 重试、utility 队列查询块
  逐条对读与官方一致，未改。`pumped` 门与"无泵宿主"内联支按主会话裁定保留（§六）。

**A5 `commitInteractionMonitorForGeneration:panelWindowId:bounds:`（0x768a8）**
- `[S]` pwid 门 0x7695c–0x76968：`cmp w20,#0; eor w8,w0,#1; csinc w8,w8,wzr,ne; tbnz w8,#0 → 返回`——
  `pwid==0` 或不在栈都返回（`csinc` 在 `pwid==0` 时给 1）。
- `[S]` 0x76ad8 `ldaddal x22(1), x22, [+0x108]`（x22=旧 epoch）→ 0x76ae8 `ldrb w8,[+0x168]` →
  0x76ae8–0x76af4 `非拖拽时 [+0x578] = x22+1`。即 `+0x578` 存的是"提交时的可见性 epoch"，不是计数。
- `[S]` 函数尾 0x76b6c–0x76b78 只有 `PipLog("PiP interaction ready and panel visible window=%u
  generation=%llu", pwid, gen)`，之后返回。官方全二进制 `NSDistributedNotificationCenter` 引用数 = 0
  （`nm -u` 计数）。
- 我方修前：pwid 门是 `pwid != 0 && !PipStackContains`（pwid==0 放行）；`+0x168` 门读的是 `+0x114`；
  `+0x578` 当计数器自增（`_publishedInteractionCount`）；尾上多发一条分布式通知
  `dev.zcode.cua-helper.pip-input-ownership`。
- 修改：三处按官方改；`_publishedInteractionCount` 退役，`+0x578` 只由 `_interactionGestureVisibilityEpoch`
  承载；分布式通知函数与两处调用退役；断言换 NSAssert 形（0x76b80–0x76bf8，行 2436）。

**A6 `scheduleInteractionReadinessDeadline`（0x79274）+ 块（0x793ec）**
- `[S]` 函数：`currentGeneration`（+0x10 帧世代，不是 +0xf8）→ 0x792a8–0x792b4 `ldaddal(+0xb58)` 旧值+1 →
  0x792c4–0x792d0 `dispatch_after(0xd09dc300 = 3.5s, main)`。
- `[S]` 块：0x79410–0x79478 在栈锁内 `std::find` 查 self（不在栈 → 返回）→ 0x79488 `running` 门 →
  0x79498 `acceptsGeneration:` → 0x794a8–0x794b4 `ldapr(+0xb58) == 捕获 epoch` → 0x794bc–0x794c4
  `ldaprb(+0xb50)` 隐藏位（已隐藏 → 返回）→ 0x794cc–0x794d4 `ldaprb(+0x105)` everReady 位（已就绪 → 返回）
  → 0x79558 `PipLog("PiP interaction readiness deadline expired wid=%u")` → 0x79568 `[self stop]` →
  0x79580 尾调 `PipStackRemove`。
- 我方修前：只判 `acceptsGeneration && epoch 相符 && state != 2`，然后调
  `failInteractionMonitorForGeneration:`——缺栈成员、隐藏位、everReady 三门，用 `state!=2` 代替
  `!everReady`，且走 fail 路径会多打一条 `PiP stopped because owning interaction monitoring became
  unavailable`。
- 修改：块按官方重写（直调 stop + PipStackRemove）；断言换 NSAssert 形（0x79350–0x793b8，行 3084）。

**A7 `failInteractionMonitorForGeneration:`（0x79598）**
- 断言换 NSAssert 形（0x7960c–0x79680，行 3109）。其余（世代门 → running 门 → `+0x100=0` → stop →
  PipStackRemove → 日志）与官方一致，未改。

**A8 `isInteractionReady`（0x7917c）**
- `[S]` 0x79194 `add x8,x19,#0x105; ldaprb w8,[x8]; tbz → 返回 NO`——判的是 `+0x105`（everReady）。`+0x105`
  全部访问点：init 0x732d8（0）、`setGroupHidden:` 读 0x75334、commit 写 1（0x76b3c）、本函数读、
  就绪截止块读。
- 我方修前：判 `_interactionVisible`（`+0x104`，commit 置 1、stop/hide/`setGroupHidden:` 清 0）。
- 修改：改读 `_interactionEverReady`（`+0x105`）。入口处的"无泵宿主挂起发布"触发块未动。

**A9 `stopInteractionMonitor`（0x7cc4c）——按官方重写**
- `[S]` 顺序：0x7cc64–0x7cc6c `ldaddal(+0x108)` → 0x7cc70 `+0x104 = 0` → 0x7cc78 **`+0x114 = 0`** →
  0x7cc94 `[panel setIgnoresMouseEvents:1]` → 0x7cca0 `+0x110 = 0` → 0x7cca8 取 `+0xf8` → 0x7ccb0 加锁 →
  0x7ccb8 `ldrb [+0x168]`，0x7ccbc 存入 `+0x169`。此后分两支：
  - 拖拽中：0x7ccc8–0x7ccdc（`+0xb18==0` 才写 now）`+0xb20 = now`，保留手势记录；
  - 未拖拽：0x7cce4–0x7cd28 清手势记录与 `+0xb18..+0xb27`。
  - 公共尾 0x7cd2c–0x7cd68：`+0x5e0` 已发布面 ← 零矩形、`+0x600=0`、预约失效、样本四槽清、`+0xac0=0`、
    拖拽增量清；0x7cd6c–0x7cd98 **未拖拽时**才 `CFRetain` `+0x158` tap / `+0x160` runloop → 解锁 →
    0x7cdb4 `PipStackSetPublishedBounds(零,false)`。
  - 拖拽中 → 0x7cdd4 尾调 `scheduleInteractionDrainDeadlineForGeneration:`。
  - 未拖拽 → 0x7cdd8 `+0x100 = 0` → 0x7cde0 `+0xf8 += 1` → 0x7cdf4 `CFMachPortInvalidate(tap)` →
    0x7cdfc `CFRelease(tap)`（只释上面那次 retain）→ 0x7ce08 `CFRunLoopStop(rl)` → 0x7ce20 `CFRelease(rl)`。
- 我方修前（35 条指令）：`+0x114` 写 **1**；不碰 tap/source；不做任何复位。
  旧注释写"官方不触碰 tap/source"，与 0x7cdf4/0x7ce08 不符；旧注释同时记录了更早一版实现的崩溃
  （`CFRunLoopSourceInvalidate EXC_BREAKPOINT`，2026-11-20），原因是主线程直接释放 tap 块自有的
  source/tap 引用造成双重释放。本次照官方只做"作废端口 + 唤醒循环"，块自有的引用仍由块退出后自己释放。
- 修改：按官方重写（136 条指令，官方 133）。`+0x114` 的语义由此厘清：它是"几何取消手势/拖拽应用期"
  的屏蔽位（`begin…CancelGesture:` 置 1、`finish…` 清 0、`applyQueued…` 期间置 1），不是"已取消"锁存。
- 未承载：`+0x16a`（手势屏快照位）我方无对应成员（§三.6）。
- 未验证：见 §四.4、§六 `[I]` 第 3 条。

**A10 `scheduleInteractionDrainDeadlineForGeneration:`（0x7c86c）+ 块（0x7c99c）——按官方重写**
- `[S]` 函数：锁内 0x7c890–0x7c8b4 三门（`+0xf8==gen`、`+0x169==1`、`+0x168==1`）→ 0x7c8b8–0x7c8f4
  （`+0xb18` 非零时 `+0xb28==1` 即返回；为零则写 now 后同样判 `+0xb28`）→ 0x7c8f8 `+0xb28 = 1` →
  0x7c914–0x7c920 `dispatch_after(0xee6b280 = 250ms, [+0xf0])`。
- `[S]` 块：0x7c9c8 `+0xb28 = 0` → 三门重验 → 取 `+0x588`(源 pid)、`+0xb18`、`+0xb20`、`+0x584`(matched) →
  解锁 → 0x7ca10–0x7ca1c `CGEventSourceButtonState(1, 0)` → 0x7ca20–0x7ca48 `pid>=1` 时
  `kill(pid,0)!=0 && errno!=EPERM` → drainedFor = now − `+0xb18` →
  keep = `源已亡 && drainedFor<=0x12a05f1ff(5s)` ? 0 : `(pid>0 || buttonDown) && (!matched || buttonDown)
  && (now − +0xb20) < 0x2cb41780(750ms)`；`drainedFor > 0x6fc23abff(30s)` 时 keep=0（0x7cad0）→
  0x7cadc–0x7cb10 锁内再验（gen、`+0x169==1`、`+0x168==1` 且 `!keep`）→ 收口 0x7cb38–0x7cbc0（清手势记录、
  `+0xb18/+0xb20`、拖拽增量）→ 0x7cbc4 `+0x100=0` → 0x7cbd0 `+0xf8+=1` → 0x7cbf4 `CFRunLoopWakeUp` →
  0x7cc18 `PipLog("PiP retiring interaction tap reached source-aware drain deadline")`；否则 0x7cb34 重挂。
- 我方修前（31 条）：500ms 主队列块里"就绪则打同一句日志"的日志桩，没有状态机，不收口。
- 修改：按官方重写（62 条）。`+0xb18/+0xb20/+0xb28` 三个槽从此只归排空状态机写（见 C6）。
- 未验证：§四.4。

**A11 `refreshInteractionOwnershipSampleAfterDrag`（0x77040）——按官方重写**
- `[S]` 0x77070 autoreleasepool → 0x77078 `CGEventCreate(NULL)` → 0x77088 `CGEventGetLocation`（失败才
  0x7711c `[NSEvent mouseLocation]`，按 0x77134–0x77188 `mainScreen ?: screens.firstObject` 的
  `frame.height` 翻转，0x77194 `fsub d9, d10, d9`）→ 读 `+0x600/+0x5e0/+0x104` → 0x771cc
  `PipLog("post-drag reseed cursor=(%.0f,%.0f) boundsValid=%d bounds=(%.0f,%.0f,%.0f,%.0f) visible=%d")` →
  0x771dc–0x77208 尾调 `scheduleInteractionOwnershipProbeAtPoint:generation:`。
- 我方修前：读 `[_panel frame]`（AppKit 系），用 `frame.width>0` 代替 `+0x600`、`windowNumber>0` 代替
  `+0x104`，不调探针，多出 `PipStackSetPublishedBounds(true)` 和一条分布式通知。
- 修改：按官方重写（140 条，官方 139）。读面与位时加了交互互斥锁（官方是裸读 0x771a0–0x771b8）。
- 说明：我方 handler 没有官方的那几处调用点（tap 失活路径的块 `_block_invoke_3`/`_invoke_5`），所以
  本函数在我方目前没有调用方；重写是为了接口在位时语义正确。

### B. 所有权探针、几何取消手势、夹具

**B1 `scheduleInteractionOwnershipProbeAtPoint:generation:`（0x76e5c）/ `performInteractionOwnershipProbe`（0x7726c）**
- `[S]` 首门是拖拽位：0x76e8c `ldrb w8,[x19,#0x168]; tbnz → 返回`；0x7729c–0x772a0 同。
- `[S]` 探针查询后门族失败的出口 0x776d8–0x776f4：清样本四槽（`+0xa48=0`、`+0xa60` 8 字节清零、
  `+0xa68=0`、`+0xa70=0`）并 **`+0xa10 = 0`**。
- `[S]` 250ms 重探块投 `+0xf0`：0x77548 `ldr x22,[x20,#0xf0]`，0x77598 `dispatch_after`。
- 我方修前：两处首门读的是 `+0x114`；查询后门族失败时什么都不做；重探块投惰性队列。
  旧注释把"不清样本"登记为已知差异（recheck7 限制 3），但没登记**在飞位也滞留**：`+0xa10` 留 1 之后，
  `scheduleInteractionOwnershipProbeAtPoint:` 会在"`+0xa10` 在飞即返回"处永久早退
  （官方没有这条路径——`stopInteractionMonitor` 也不清 `+0xa10`，只靠探针自己清）。
- 修改：首门改读 `_interactionDragging`；补失败出口的清样本与清在飞位；重探块改投
  `_pipInputOwnershipQueue`。
- 未验证：探针点在查询期间离开已发布面后，后续探针能否恢复（修前推测会卡死，未实测）。

**B2 `publishInteractionReleaseOwnershipAtPoint:handoffBounds:underlyingWindowId:generation:visibilityEpoch:`（0x7874c）——按官方重写**
- `[S]` 七门 0x787a4–0x78828：`+0xf8==gen`、**`+0x108==epoch`**、`+0x104`、`+0x168==0`、`pwid!=0`、
  bounds 非 Null 非 Empty 且含点 → 写样本 0x7882c–0x7884c 与交接记录 0x78850–0x7887c（`+0xac0=1`、
  `+0xac8=gen`、`+0xad0=epoch`、`+0xad8` 点、`+0xae8` bounds、`+0xb08=underlying`、`+0xb10=now`）→
  0x7888c 重新加锁取已发布面 → 0x788e4–0x78910 有效且含点才尾调探针。
- 我方修前：epoch 门比对的是 `+0xa28`（请求世代槽，应是 `+0x108`）；缺拖拽门；只写预约槽和交接记录的
  一部分，不写样本，不写 `+0xac0/+0xb08/+0xb10`；不调探针。
- 修改：按官方重写（136 条，官方 136）。`_interactionReleaseHandoffValid` 退役——官方没有独立的
  valid 字节，`+0xac0` 本身就是该位（我方 `_interactionGeometryUpdating`）。
- 说明：官方唯一调用点在 handler 的 up 路径（0x7a240），我方 handler 未承载该路径，所以目前无调用方。

**B3 `sampleInteractionOwnershipAtPoint:requiresNoUnderlay:`（0x7c330）——按官方重写**
- `[S]` 已发布面含点门之后：0x7c474 健康位 → 0x7c47c–0x7c494 `casalb(0xbc675: 0→1)` 准入 → 0x7c4a0
  `CopyInteractiveWindowsAtPoint` → 0x7c4ac 清准入位、0x7c4b0–0x7c4bc 清健康位 → 失配日志 → 0x7c4cc
  取时戳 → 0x7c4d4 加锁 → **0x7c4e0–0x7c524 复核四门**（世代未变、`+0x104`、`+0x600==1`、仍含点）→
  才落样本。
- 我方修前：没有健康位/准入门，没有落库前复核。
- 修改：按官方重写（238 条，官方 335）；断言换 NSAssert 形（0x7c618–0x7c680，行 4061）。
- 这是 NAPI `pipSampleInteractionOwnershipAtPoint` 的入口，JS 可见（§四.8）。

**B4 `copyInitialHitSurface`（0x7ce80）——按官方重写**
- `[S]` `isInteractionReady` 门（不过 → `{0,0}`）→ `ignoresMouseEvents`（是 → `{0,0}`）→ `isVisible`
  （否 → `{0,0}`）→ 此后 0x7cfa4 `mov w8,#1`：**可达字节恒为 1**。锁内 0x7cf14–0x7cf2c
  `+0x600==1 && +0x168==0 && +0x169==0` 才采样，否则 `{1,0}`。采样前 0x7cfa0–0x7cfc0 健康位与准入
  CAS，任一不过也是 `{1,0}`（0x7d068）。0x7cfe0–0x7cfe8 高字节 = `pwid!=0 && pwid==frontmost`。
- 我方修前：无命中返回 `{0,0}`；门用 `state==2`/`+0x104` 代替 `+0x600/+0x168/+0x169`；无健康/准入门。
- 修改：按官方重写（167 条，官方 153）。
- 这是 NAPI `pipVerifyInitialHitSurface` 的入口，JS 可见（§四.7）。

**B5 几何取消手势三件——按官方重写**
- `beginInteractionGeometryUpdateCancelGesture:`（0x7896c）：`[S]` 0x7899c **`+0x114 = 1`** → 0x789a0 加锁 →
  预约失效 → 0x789b0 `+0x600 = 0`（只清有效位）→ 0x789cc **持锁** `PipStackSetPublishedBounds(零,false)` →
  样本四槽清 → 0x789e4 `+0xac0=0` → 形参为真时 0x789ec–0x78a08（`+0x108+=1`、非拖拽则 `+0x578=0`、
  `+0xb40=0`、增量清零）。**全函数没有全局字节写点。**
  我方修前：`(void)flag` 整段形参分支缺失；不写 `+0x114`；把已发布面整个清零；`PipStackSetPublishedBounds`
  在解锁后调；另写一个全局 `g_pipGeometryUpdateActive`——这是把 0x7899c 的 `[x19+0x114]` 误读成了全局字节，
  退役。
- `finishInteractionGeometryUpdateForWindowId:`（0x78ad0）：`[S]` 快照（`panel.screen ?: mainScreen`）→
  `wid!=0 && panel && (uint32)[panel windowNumber]==wid` 时 0x78bd4 `CopyPanelBoundsInQuartzCoordinates(panel,&rect)`
  且宽高>0 且快照非空才 ok → ok：写 `+0x5e0`、`+0x600=1`、`memcpy 0x400`、`+0xa08`；否则 `+0x5e0←零`、
  `+0x600=0`、预约失效、样本四槽清 → `PipStackSetPublishedBounds(rect, ok)` → 0x78cdc `+0x114 = 0`。
  `CopyPanelBoundsInQuartzCoordinates`（0x78e14）：`x = pf.x + db.x − sf.x`、
  `y = sf.y + sf.h + db.y − (pf.y + pf.h)`（db=`CGDisplayBounds`，sf=屏 frame，pf=面板 frame）。
  我方修前：拿 `[_panel frame]` 经 `ClampPipBoundsToVisibleScreensGlobal` 直接当已发布面——AppKit 系
  （坐标系错位）；`CopyPanelBoundsInQuartzCoordinates` 在文件里已有逐位转录件但零调用方。
  修改后 `ClampPipBoundsToVisibleScreensGlobal` 零调用方，退役。
- `refreshInteractionGeometryCancelGesture:`（0x79028）：`[S]` `+0x104` 门 → panel 非空 → 0x79074–0x7907c
  **`+0x114` 位门** → 取 `+0xf8`/`+0x110` → `begin(flag)` → `finish` 失败则尾调 fail。
  我方修前：用 `state==2` 代 `+0x104`；注释写"本仓无 `+0x114` ivar [I] 跳过"，实际有，只是没读。
- 修改：三件按官方重写（91/176/82 条，官方 89/209/85），断言换 NSAssert 形（行 2983/3010/3049）。

### C. 拖拽几何

**C1 `isPanelDragActive`（0x73490）**
- `[S]` 0x734a4 加锁 → 0x734a8 `ldrb w20,[x19,#0x168]` → 解锁返回。
- 我方修前：读的是另一个成员 `_panelDragActive`——事件 tap 路径从不写它（只有我方自建、且无调用方的
  `beginPanelDragWithEvent:` 写）。后果：handler 的拖拽增量入口 `[self isPanelDragActive]` 恒假，
  **经事件 tap 拖动面板这条路在我方从未生效**。
- 修改：改读 `_interactionDragging`（16 条，官方 13）；`_panelDragActive`、`beginPanelDragWithEvent:` 及其
  声明退役。

**C2 `CopyPipVisibleScreenSnapshot` 的收集闭包（0x8fbe4）**
- `[S]` 0x8fc28–0x8fc5c `deviceDescription[@"NSScreenNumber"]`（空 → 弃）→ 0x8fc60–0x8fc68
  `CGDisplayBounds` → `x = db.x + vf.x − fr.x`（0x8fc98–0x8fc9c）、
  `y = db.y + fr.y + fr.h − (vf.y + vf.h)`（0x8fca0–0x8fcaf）→ Null/Empty 弃（0x8fcb8–0x8fcd4）。
  即屏帧翻到 Quartz 系后入表。
- 我方修前：裸存 `[scr visibleFrame]`（AppKit 系）；旧注释把它登记为"值面分歧"。单看这一处是自洽的
  （被夹矩形也是 AppKit 系），但它一旦和 Quartz 系矩形混用就错位。
- 修改：按官方翻转（闭包 101 条，官方 101）。

**C3 `ClampPipBoundsToVisibleScreens`（0x7aee8）——按官方重写**
- `[S]` ① Null/Empty/count==0 原样返回（0x7af24–0x7af50）；n=min(count,32)。
  ② 0x7afac–0x7b02c 取与 frame **交集面积最大**的屏（严格大于才替换）。
  ③ 0x7b030–0x7b040 `w=min(frame.w,48)`、`h=min(frame.h,48)`（常量 `0x4048000000000000`）；
  0x7b06c–0x7b0fc `x = max(minX, min(maxX−w, frame.x))`，y 同式——把左上角夹在
  `[屏最小, 屏最大−48]` 内；宽高原样返回。
- 我方修前："中心点所在屏不动，否则就近屏内缩 8pt"的近似式（`hypot`）。
- 修改：按官方重写（163 条，官方 146）。`moveInteractionTestPanelToPoint:` 也调它，入参是
  `CGWindowListCopyWindowInfo` 的 Quartz 系 bounds，与此一致。

**C4 `applyQueuedInteractionForGeneration:visibilityEpoch:`（0x7b53c）——按官方重写**
- `[S]` t0 → signpost begin → 栈上 32 槽清零 → 锁内 0x7b64c–0x7b664（世代与 epoch 都相符才继续）→
  取 `+0xb30/+0xb38`、清 `+0xb40`、增量清零、等待时长 = `|t0 − +0xb48|` → 0x7b698–0x7b6f0
  `+0x600==1` 时以已发布面为基准、拷屏快照（手势期取 `+0x170/+0x570`，否则 `+0x608/+0xa08`）→
  解锁 → 0x7b70c–0x7b9bc 七门复核 → 零增量返回 → 面无效或无屏快照 → fail →
  0x7b87c–0x7b890 候选面 `(base.x+dx, base.y−dy, base 尺寸)` 夹边 → 0x7b8a4 `+0x114 = 1` →
  0x7b8b0–0x7b8e4 `+0x600=0`、预约失效、样本清 → 0x7b8c4–0x7b8dc 新 AppKit 原点 =
  `panel.frame 原点 + (夹后原点 − 基准原点)`（y 取负）→ `PipStackSetPublishedBounds(零,false)` →
  `setFrameOrigin:` → 0x7b930–0x7b964 `CopyPanelBoundsInQuartzCoordinates` 重算（Null/Empty 即失败）→
  锁内复核后写 `+0x5e0/+0x600` → `PipStackSetPublishedBounds(新面, ok)` → 0x7bae4 `+0x114 = 0` →
  等待 > `0xb71b00`(12ms) 或耗时 ≥ `0x7a1201`(8ms) 才打 `drag apply wait=…` → `!ok` → fail。
- 我方修前（260 条）：`[_panel frame].origin += (dx, dy)`，不取基准、不复核、不重发布面（拖完之后
  `_interactionPanelBounds` 还停在旧位置）、不置 `+0x114`；尾上多一次调用内 `PipPumpMainTick()` 短泵
  （官方没有；这是 pip25 缺陷④ 同类的嵌套排空）。
- 修改：按官方重写（426 条，官方 522）。未承载：手势屏快照一路（`+0x170/+0x570`，§三.6），目前只有
  提交快照一路。断言换 NSAssert 形（0x7bbbc–0x7bc68，行 3854）。
- `+0x114` 在这里的作用（`[I]`，按调用关系推）：`setFrameOrigin:` 会让委托收到 `windowDidMove:` →
  `refreshInteractionGeometryCancelGesture:` 重入；官方用 `+0x114=1` 挡住它（0x79074 的位门），再在
  `setFrameOrigin:` 之后清掉。`windowDidMove:` 在程序化移动时是否同步派发，我没有实测。

**C5 `enqueueInteractionDeltaX:deltaY:visibilityEpoch:`（0x7b3e8）**
- `[S]` 0x7b42c 锁前 `ldapr(+0xf8)` 存 x21 → 加锁 → 0x7b43c–0x7b440 锁内重读并比对（期间被改即返回）→
  0x7b4e8 块捕获的是锁前那个 x21。
- 我方修前：没有这次复核，块里另读一次世代。修改：按官方。

**C6 `handleInteractionEventType:event:`（0x796c4）——只改七处，其余状态机未动（§三.1）**
- **down 命中判据**。`[S]` 官方 contains 门 0x79d98–0x79e3c（`+0x114==0 ∧ +0x600==1 ∧ 已发布面含点`）→
  0x7a550–0x7a558 `+0x104` 门 → 0x7a55c–0x7a56c `+0x168 = contains|matched` → 0x7a608–0x7a6d8 手势记录 →
  0x7a6e4 `PipSchedulePromotePanel(self, ldapr(+0x108))`。已发布面是 Quartz 系（commit 取
  `CGWindowListCopyWindowInfo` 的 bounds，finish 取 `CopyPanelBoundsInQuartzCoordinates`）。
  我方修前：拿 `[_panel frame]`（AppKit 系）直接比 CG 点，且未提交时也置位。
  修改：改用已发布面在锁内判含点。
- **关闭热区**。`[S]` 0x79d00–0x79d2c 已提交且 `+0x600==1` 且含点时，0x79d34–0x79d5c
  `maxX−x<=28 ∧ y−minY<=28`（`fccmp` 链）→ 0x7a2ac 日志 `PiP close hot-zone hit at %.0f,%.0f —
  dismissing (async)` + 异步 dismiss + 0x7a348 返回 NULL。
  我方修前：关闭键视图经 `convertRectToScreen:` 得到的 AppKit 系矩形直接比 CG 点——热区被镜像到面板
  右下角，真点关闭键不命中。修改：按官方公式；热区命中不再落到拖拽命中（官方该路径直接返回）。
- **排空期的 up 收口**。`[S]` 0x79ba4–0x79c48：up 到达时若 `+0x169==1 && +0x168==1`，清手势记录与
  `+0xb18..+0xb27`、拖拽增量 → `+0x100=0` → `+0xf8+=1` → `CFRunLoopWakeUp(+0x160)`。
  我方修前：up 无条件清拖拽位。这和我方旧的手写排空桩能共存，但 A10 改成官方状态机之后不行：排空期一
  松键，截止块的三门就失配，`+0x100` 永远是 2，tap 泵循环不退出。修改：按官方。
- **tap 失活分支的簿记**。`[S]` -1 分支 0x7971c–0x7974c、-2 分支 0x79750–0x7979c：`dragging=+0x168`、
  `+0x169=dragging`、拖拽中才写 `+0xb18/+0xb20`；0x79954 `cbz w24`——只有拖拽中才调排空截止。官方这里
  **不写 `+0xb28`**。我方修前：无条件置排空位并预置 `+0xb28=1`——后者会让按官方重写的排空截止函数恒走
  "已挂起即返回"。修改：按官方。该分支的其余逻辑（`+0x104=0`、已发布面复位、重启用后 tap 已死的 fail、
  主队列 refresh）未承载。
- **逐事件簿记**。旧稿每个事件都写 `+0xb18/+0xb20`，这会让 A10 的排空时长（now − `+0xb18`）从"第一
  个事件"起算，几乎总是超过 30s 上限。修改：删掉这两处写；`+0xb18/+0xb20` 只由排空状态机写。拖拽分支
  按官方 0x7a078–0x7a088（排空中才推进 `+0xb20`）。
- **拖拽增量取法**。`[S]` 0x7a0b4–0x7a0c4：`dx = loc.x − last.x`、`dy = last.y − loc.y`（y 上移为正），
  0x7a1bc–0x7a1c0 `last ← loc`，0x7a1dc `enqueue(dx, dy, [+0x578])`；世代失配即零增量（0x7a094）。
  我方修前取 `kCGMouseEventDeltaX/Y` 字段。修改：改取位置差，与 `applyQueued` 的 `base.y − dy` 配套。
- **栈锁自锁（修前既有，本批修）**。旧稿 down REJECTED 分支写的是
  `{ std::lock_guard g(g_pipMutex); [self leadsStackAtPointUnlocked:loc]; }`，而
  `leadsStackAtPointUnlocked:` 体内自己也 `lock_guard(g_pipMutex)`。`std::mutex` 不可重入：tap 线程会在
  栈锁上自锁，并且一直持有它。`[S]` 官方 0x7a42c 调用它时只持 `+0x118`，被调方 0x7582c 自取栈锁。
  `[I]` 触发条件（未实测）：monitor 存活期间任何一次落在面板外的左键 down 都走这条分支；此后主线程
  任何取栈锁的调用（`pip_is_running`、stop 等）一并挂住。修改：去掉调用方的栈锁。
- 未动：`-1/-2` 分支其余逻辑、合成握手匹配与认领、moved 事件、双击激活、释放交接（§三.1）。

### D. 帧链路失败处理

**D1 `noteDisplayLinkFrameFailureForGeneration:immediate:`（0x7ff98）**
- `[S]` 0x7ffbc–0x7ffc0 在交互互斥锁内判 `+0xb51` → 锁内读 `+0xb50`、解锁后位在即返回 → 0x80000 连败 +1 →
  0x8000c–0x80030 **只读** `+0x60`：`last>=1 && now−last < 0x77359400(2s)`。`+0x60` 的写点只有
  `noteDisplayLinkFrameSuccess` 0x804f8–0x804fc。
- 我方修前：失败路径也把 now 写回 `+0x60`。于是上次成功早已超过 2s 之后的失败会被误判为 recent，
  在 `prev<9` 且非 immediate 时不隐藏。门族也没进锁。
- 修改：去掉写回；门族进锁（76 条，官方 86）。熔断块（`prev==29` → 主队列 → 栈成员 + `acceptsGeneration:`
  + 计数 ≥30 → 日志 + stop + PipStackRemove）原本就一致。
- 未验证：§四.10。

**D2 `releaseVerifiedCaptureResourcesOffMain`（0x7fdac）**
- `[S]` 0x7fe2c `ldr x22,[x22,#0xd8]` → 0x7fe88 `dispatch_async(x22, block)`，即 `+0xd8` 的
  `pip-frames` 串行队列。
- 我方修前：全局 utility 队列，注释标 `[I]`。修改：改投 `_sampleQueue`。

---

## 二、`cp25-pip.md` 20 个配对函数逐个判定

| 函数 | 官/我 指令（前 → 后） | missing 调用点（前 → 后） | 判定 |
|---|---|---|---|
| `handleInteractionEventType:event:` | 1133/278 → 349 | 11 → 9 | **部分对齐**（C6 六处）；余下全部属合成握手与 tap 失活恢复（§三.1） |
| `simulateTimeoutDrainRecovery` | 208/58 | 6 → 6 | 未看（§三.4） |
| `simulateUserInputDisableReleaseRace` | 192/58 | 6 → 6 | 未看（§三.4） |
| `ClampPipBoundsToVisibleScreens` | 146/120 → 163 | 6 → 0 | 已对齐（C3） |
| `applyQueuedInteractionForGeneration:…` | 522/260 → 426 | 4 → 0 | 已对齐（C4） |
| `simulateSyntheticReservationInterleaving` | 312/56 | 4 → 4 | 未看（§三.4） |
| `stopInteractionMonitor` | 133/35 → 136 | 4 → 0 | 已对齐（A9） |
| `refreshInteractionOwnershipSampleAfterDrag` | 139/93 → 140 | 3 → 1 | 已对齐（A11）；余 1 是官方断言路径上重复的一次 `CGEventCreate`（0x77114） |
| `CopyPipVisibleScreenSnapshot` 闭包 | 101/29 → 101 | 3 → 0 | 已对齐（C2） |
| `buildVerifiedConfigurationForContentSize:sourceRect:` | 172/55 | 2 → 2 | 不归本补丁（主会话 pipcfg25） |
| `PipGetStackTargets` 块 | 293/31 | 2 → 2 | 噪音（`strlen/memmove` 字符串构造形态，pip25 已登记） |
| `sampleInteractionOwnershipAtPoint:…` | 335/162 → 238 | 1 → 0 | 已对齐（B3） |
| `PipVerifyInitialHitSurface` | 213/140 | 1 → 1 | 噪音（`_Block_object_dispose`；我方经 `PipRunOnMainSync` 包装） |
| `_pip_prepare_synthetic_pointer_down` | 83/20 | 1 → 1 | 计数是噪音（同上）；**语义有真差异，需裁定**（§三.2） |
| `VerifiedPipStartWorker::OnOK` | 512/465 | 1 → 1 | 噪音（`Zc`/`Drora` 类名，pip25 已登记） |
| `PipFindPanelForVerifiedPresentation` | 180/319 | 1 → 1 | 噪音（`NSString` 对 `std::string`，pip25 已登记） |
| `_pip_get_lead_target` | 99/21 | 1 → 1 | 噪音（`snprintf`，pip25 已登记） |
| `publishInteractionReleaseOwnershipAtPoint:…` | 136/80 → 136 | 1 → 0 | 已对齐（B2） |
| `PipIsTargetDismissed` | 104/74 | 1 → 1 | 噪音（`objc_alloc`，pip25 已登记） |
| `adaptSourceRectModeFromFrame:generation:` | 372/364 | 1 → 1 | 噪音（`bzero` 对 `calloc/free`，pip25 已登记）；函数体与刷新块对读一致，`_sourceRectUseGlobal` 翻转逻辑未改 |

---

## 三、需主会话裁定（未硬改）

**三.1 `handleInteractionEventType:event:` 状态机重写与主动 tap。**
官方这个函数 1133 条，是一个完整的所有权状态机：真实用户 down 在面板上时，热区 → 吞掉并 dismiss；
其余按所有权样本判定 accepted（吞掉 down，由 tap 增量驱动拖拽）或 rejected（透传）；自己进程发的合成
down/up 按预约令牌匹配后吞掉（握手）；up 结束手势、判双击（`clickState==2` 且距上次 down 位置 ≤16pt →
`activateTargetForDoubleClick`）、发布释放交接；moved 事件重排探针；tap 失活时解提交、复位、重启、
tap 已死则 fail。要补齐必须整函数重写，并且要把 tap 从 ListenOnly 改成 `options=0`（否则回调返回 NULL
不生效）。这会改变一条既有安全决定——旧稿把"绝不吞改真实用户事件"写成安全铁律。
按官方反汇编，回调只吞**自己进程发的**合成事件和**落在已提交面板上**的真实 down（`getpid()==事件
源 pid ∧ userData>0`，或 accepted-down），其余透传；但这一点我没有实测。需要主会话决定：
(a) 是否接受主动 tap；(b) 是否立一个专项做整函数重写。本批只改了 C6 的七处。

**三.2 合成指针握手：`prepareSyntheticPointerDownAtPoint:`、`_pip_prepare_synthetic_pointer_down` 与输入域调用点。**
- `[S]` `prepareSyntheticPointerDownAtPoint:`（0x77d5c）是真握手：锁内 `++0xa20`、预约失效、七门
  （`+0x104`、`+0x600==1`、含点 → 不过返回 **0**；`+0x114`、`+0x169`、`+0x168`、`pwid==0`、`state!=2`、
  健康位、准入 CAS → 返回 **−1** 并打 `PiP exact-point ownership query admission refused`）→ 查询块投
  `+0xf0` → 主线程在条件变量上等 **150ms**（`0x8f0d180`）→ 成功返回令牌，超时置健康位、
  `PiP exact-point ownership handshake timed out x=%.0f y=%.0f`、主队列块（栈成员且 running → stop +
  PipStackRemove），返回 −1。
- `[S]` `_pip_prepare_synthetic_pointer_down`（0x838b4）返回 **q**（令牌）：x/y 非有限 → −1（0x838cc–0x838f0）；
  块（0x83a00）从栈首到栈尾逐面板调上面的方法，**返回 0 才试下一个，非 0 立即返回**。
- `[S]` 输入域 4 个调用点都是 `cmn x0,#1; b.ne 继续` ——**返回 −1 就整次操作返回 false**：
  `PerformGlobalDrag` 0x4eadc–0x4eaec、`ClickAtPoint` 0x1a874–0x1a888 与 0x1aa40–0x1aa50、`MouseDown`
  0x1d518–0x1d528。我方输入域只有 `PerformGlobalDrag` 一处调用，且是 `(void)` 丢弃返回值
  （`ax_macos.mm`）；`ClickAtPoint`/`MouseDown` 没有调用。
- 我方现状：`prepareSyntheticPointerDownAtPoint:` 不等待、恒返回令牌（非门族路径），C-ABI 返回 `bool`
  （`!= 0` 为真）。也就是说官方返回 −1 的那些失败在我方都成了"成功"。
- 需要裁定的原因：改它要同时动三处——方法体重写、C-ABI 改 `int64_t` 并同步 `ax_native_shared.h`
  的声明（否则按 `bool` 读 `w0` 会把 −1 读成真，而 `-undefined dynamic_lookup` 不报错）、输入域
  三个函数补调用点与事件标记字段。后两处跨到输入域，且会给 `ClickAtPoint`/`MouseDown` 加一条
  "面板盖住目标点时可能拒绝点击"的新行为。我没有动。

**三.3 "无泵宿主"内联兜底（`publishInteractionMonitorForGeneration:attempt:`）——主会话已裁定保留。**
见 §六。

**三.4 `simulate*` 六个自测钩子与测试面板/徽章内部。**
`simulateUserInputDisableReleaseRace`、`simulateSyntheticReservationInterleaving`、
`simulateForeignContinuationPassThrough`、`simulatePersistentCaptureFailures`、
`simulateSyntheticAdmissionTimeoutFencing`、`simulateTimeoutDrainRecovery` 我方都是简化版（官方
186–331 条，我方 56–244 条），且都依赖握手的返回值（我方桩恒 0，官方要 −1 才有后半段）。握手不落地
之前补它们没有意义，本批没有逐指令对读。`moveInteractionTestPanelToPoint:`（371/367）、
`showTaskCompletionBadge`（164/121）同样只看了 codeparity 余项（全是断言类引用与内联计数），没有重读。

**三.5 其余未承载的官方逻辑（都挂在三.1 的重写上）**
- tap 掩码缺 `kCGEventMouseMoved`（官方 0x75fdc `0x66`，我方 `0x62`）及 type 5 → `scheduleInteractionOwnershipProbeAtPoint:`
  （0x79b80–0x79b94）。我方 handler 里所有权样本只用于 REJECTED 日志，加 moved 探针只会多出窗口查询，所以
  没有单独补。
- 手势屏快照：accepted-down 时 0x7a574–0x7a604 把快照拷到 `+0x170`、计数存 `+0x570`、`+0x16a = 计数!=0`；
  `applyQueued` 手势期取它夹边。我方无这三个成员，`applyQueued` 只有提交快照一路。
- 我方多出的一处：down 落在已提交面板内时立即调一次探针。官方 down 路径不做这件事（探针来自 moved、
  commit、释放交接、拖后重排）。无害，未删。
- `activateTargetForDoubleClick`（0x7b138 + 块 0x7b1d4）对读一致（pid≥1、`actualWindowId ?: windowId`、
  主队列块里 `isTerminated` 门、`activateWithOptions:1`、AX 提窗）；调用它的 up 路径在我方未承载，所以
  目前无调用方。

**已对齐、未改（⑤ 面板栈）**：`PipStackPromoteImmediately`（0x8f450）、`PipPromotePanel`（0x75618）、
`PipSchedulePromotePanel`（0x7ae40 + 块 0x90534）、`leadsStackAtPointUnlocked:`（0x757fc）逐指令对读一致。
它们出现在"官方独有"名单里是因为我方把这些函数内联进了调用方，或者名字因内联没有留成独立符号
（`PipStackPushFront`、`PipStackContains`、`PipStackRemove`、`PipStackSetPublishedBounds` 同理，函数体
前批已对齐，本批没有重读）。`scheduleWindowIdCaptureForGeneration:` 与 `schedulePendingPresentationForGeneration:`
的各块属 pip25 范围，前批已对齐，本批没有重读。

---

## 四、解锁后需要行为矩阵复测的可见变化

按风险排序。`C/pip/*` 会开真实面板，需要机器空闲。

1. **面板外的左键点击不再挂死 tap 线程**（C6 栈锁自锁）。复测：monitor 存活时在别处点几下，然后
   `pipIsRunning`/`pipStop`/`pipBeginTurn` 仍能返回。这是修前既有的缺陷，修前是否已在 C 层表现为超时
   我不知道——主会话报告的"带泵宿主 `pipStart` 死锁"（pip25 缺陷④）被归因于嵌套短泵，可以顺带看是否
   也有这条路径。
2. **关闭键**：点面板右上角现在命中热区并 dismiss（日志 `PiP close hot-zone hit at …`）；修前热区在面板
   右下角。复测 `dismiss-flow`、`stack-two-groups`。
3. **拖拽**：面板现在能被拖动（修前 tap 路径不生效）。要看：四方向都跟手（y 不反）、拖完后再拖仍在
   正确位置命中、拖到屏幕边缘左上角被夹在屏内、多屏、拖拽中帧采集冻结（`isPanelDragActive`）、
   拖拽中目标窗口尺寸变化时 `geometry sync deferred during active PiP drag`。
4. **停止路径**：非拖拽中 stop 立即作废 tap（`CFMachPortInvalidate` + `CFRunLoopStop`）；拖拽中 stop 走
   排空截止（松键即收口，否则 ≥250ms 后收口并打 `PiP retiring interaction tap reached source-aware
   drain deadline`）。复测 `stop-twice`、`dismiss-flow`、拖拽中 `pipStop`/`pipBeginTurn`，以及之后
   `pipStart` 能重新起来（不残留旧 tap）。`tap 被系统禁用`（超时/用户输入）的恢复路径也要走一遍。
5. **就绪截止**：3.5s 内没就绪的面板现在直调 stop + 出栈，不再打
   `PiP stopped because owning interaction monitoring became unavailable`。`interaction-ready-timeline`
   的时序差异预计仍在（§六 的内联兜底）。
6. **`pipIsInteractionReady`** 判据从 `+0x104` 换成 `+0x105`：`hideCaptureUntilNextFrame`/`setGroupHidden:`
   之后、stop 之前，返回值可能与修前不同（和官方一致）。
7. **`pipVerifyInitialHitSurface`**：就绪且可见的面板，无命中时可达字节现在是 1（修前 0）；拖拽中或排空中
   返回 `{1,0}`。
8. **`pipSampleInteractionOwnershipAtPoint`**：多了健康位/准入门和落库前复核，可能多出返回 NO 的情况。
9. **几何同步后**（`syncVerifiedGeometryToSourceBounds:`，目标窗口尺寸变化时）已发布面换成 Quartz 系：
   之后的热区、拖拽命中、探针含点判定都应在正确位置。
10. **帧失败**：上次成功超过 2s 之后的失败现在会立即隐藏（修前不隐藏），30 连败熔断更容易到达。没有屏录
    权限或 display link 异常的场景下，面板 stop 的时机会变。
11. 群组隐藏时清的是 `_pendingDragApply`（修前清的是另一个从不被写的成员）。
12. 不再发 `dev.zcode.cua-helper.pip-input-ownership` 分布式通知。仓库内没有它的消费者；仓库外是否有
    进程在听，我没有查。
13. 主线程断言换成 NSAssert 形的 12 个方法（含重写在内的 `sampleInteractionOwnershipAtPoint:`）：离主
    线程调用会抛异常而不是打日志返回。这些方法在我方的调用链都在主线程，分支应不可达，但这是按调用点
    读出来的，不是测出来的。

`buildVerifiedConfigurationForContentSize:sourceRect:`（面板四周黑边）不在本补丁范围内，上面的复测应
在 pipcfg25 合入之后做，否则截图会混进那一项的差异。

---

## 五、构建与门禁（沙箱，真实输出）

沙箱：`/tmp/batch25-pipx/packages/zcode-cua-helper/native/reverse`（仓库生成器 22:04 的拷贝，sha256
`25a48724fb03…`，+ 本补丁 → `6afc71328d57…`）。`data/*.json` 与 `binding.gyp` 和仓库逐字节一致。
基线对照构建在另一个沙箱 `/tmp/batch25-pipx-base/…`（同一份未打补丁的生成器）。

```
[pipx25-batch25] --check 通过（60 op = 47 exact + 13 span 锚全部命中、span sha1 相符；模拟应用后置条件 30 项通过，未写入）
[pipx25-batch25] 应用完成：60 op → /tmp/batch25-pipx/packages/zcode-cua-helper/native/reverse/generate-mac-rebuilt.py
[pipx25-batch25] 已应用（# [PIPX25-BATCH25-APPLIED] 在位）        ← 应用后 --check，rc=0
[pipx25-batch25] 已应用（# [PIPX25-BATCH25-APPLIED] 在位）        ← 重复应用，rc=3，文件 sha 前后一致
generated 7 TUs: 136 exports, 136 implemented, 0 validators, 0 placeholders
verify OK: 136 exports, 136 implemented, 0 validators, 0 placeholders （N 文件门=7 文件）
build rc=0        （node-gyp build -j 2；error: 0；warning: 33）
[linkgate] /tmp/batch25-pipx/packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node
  动态查找符号 98 个（系统 98 / 内部 0）
linkgate rc=0
```

- 三态实测：未应用 `--check` → 0；已应用 `--check` → 0；重复应用 → 3；把一份未应用副本改掉一个锚 →
  2（`PX-20-acceptsGeneration-acceptingFrames: 锚命中 0 次（需 1）`），未写入。
- 编译告警 33 条，基线 34 条。差的那一条是 `variable 'best' set but not used`（旧 `copyInitialHitSurface`
  里的），**本补丁没有新增告警**。
- linkgate 的口径是"`nm -m` 标 dynamically looked up 且 `__Z` 开头的符号"，基线与打补丁后都是 98/0。
  原始 `nm -u` 的差分是 +6 / −4（497 → 499）：
  加 `_CFMachPortInvalidate`、`_CFRunLoopStop`、`_CFRunLoopWakeUp`、`_CGEventSourceButtonState`、
  `_CGRectGetMaxX`、`_CGRectGetMaxY`；去 `_CGEventGetIntegerValueField`、`_NSEventTrackingRunLoopMode`、
  `_NSLocalNotificationCenterType`、`_OBJC_CLASS_$_NSDistributedNotificationCenter`。
- 产物：`/tmp/batch25-pipx/packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`
  — **1,054,168 字节**，当次构建的 sha256
  `256e1c352f8092bf9d753a75b997937499ba36dc89077f7ceba7622f9e78cd24`。
  基线对照 1,055,912 字节（sha `61f3a6ec5da4fe6f…`）。导出 T 149 → 149（未变）；text 符号 1338 → 1331。
  `src/pip_window.mm` 6423 → 6718 行。
- sha 不能当作产物身份：同一份源码只 touch 后重编，产物有 82 字节不同——`LC_UUID` 16 字节、ad-hoc 代码签名
  64 字节、`__LINKEDIT` 里 2 字节（符号名后缀编号）；只强制重链接则逐字节相同。核对产物请用字节数、
  导出数和 text 符号数。

**codeparity 修前/修后**（`parity/codeparity.mjs`；修前 = 同一沙箱基线构建，`/tmp/batch25-pipx/cp-before.json`；
修后 = `/tmp/batch25-pipx/cp.json`）。修前那份的全库摘要与主会话 22:00 的 `codeparity-b25.json`
逐字段相同（103/302/44/96）。

| 口径 | 修前 | 修后 |
|---|---|---|
| cp25-pip 20 个配对函数：有 missing 的函数 / missing 调用点 | 20 / 60 | 14 / 37 |
| 交互/监控域（正则口径）同名函数：有 missing 的函数 / missing 调用点 | 13 / 51 | 7 / 28 |
| onlyOff 的 pip 函数 | 76 | 79 |
| 全库 fnWithMissingCalls | 103 | 97 |
| 全库 missingCallTotal | 302 | 279 |
| 全库 missingStrTotal | 44 | 19 |
| 全库 apiGapCount | 96 | 93 |

- onlyOff 的 pip 函数 76 → 79 **不是退步**：新增的 3 个是官方
  `applyQueuedInteractionForGeneration:visibilityEpoch:.cold.4/.5/.cold.6` 三段冷路径碎片——我方旧稿恰好
  也有同名碎片，重写后不再产生。去掉 `.cold`、block 的 copy/destroy helper、`__shared_ptr_emplace`、
  vector 模板实例之后，官方独有函数前后都是 60 个，名单不变（全是 block_invoke 符号、`PipStack*`
  内联形态差、握手相关的模板实例，以及上面第三、五节列的未承载逻辑）。
- 交互/监控域余下 7 个函数的 missing：`handleInteractionEventType:event:`（9，§三.1）、三个 `simulate*`
  （§三.4）、`PipVerifyInitialHitSurface`（`_Block_object_dispose`）、`adaptSourceRectModeFromFrame:`
  （`bzero`）、`refreshInteractionOwnershipSampleAfterDrag`（断言路径重复的 `CGEventCreate`）。

本域函数逐个（指令 官/我 前→后；missing 调用点 前→后；missing 类/字符串 前→后）：

| 函数 | 指令 | missing 调用 | missing 类/串 |
|---|---|---|---|
| `acceptsGeneration:` | 10/9 → 9 | 0 → 0 | 0 → 0 |
| `acceptsInteractionGeneration:` | 5/14 → 5 | 0 → 0 | 0 → 0 |
| `startInteractionMonitor` | 121/109 → 117 | 0 → 0 | 4 → 0 |
| `publishInteractionMonitorForGeneration:attempt:` | 214/188 → 217 | 0 → 0 | 4 → 0 |
| `commitInteractionMonitorForGeneration:…` | 264/207 → 234 | 0 → 0 | 4 → 0 |
| `scheduleInteractionReadinessDeadline` | 94/50 → 81 | 0 → 0 | 4 → 0 |
| `failInteractionMonitorForGeneration:` | 75/35 → 71 | 0 → 0 | 4 → 0 |
| `isInteractionReady` | 62/68 → 68 | 0 → 0 | 0 → 0 |
| `stopInteractionMonitor` | 133/35 → 136 | 4 → 0 | 0 → 0 |
| `scheduleInteractionDrainDeadlineForGeneration:` | 76/31 → 62 | 0 → 0 | 0 → 0 |
| `refreshInteractionOwnershipSampleAfterDrag` | 139/93 → 140 | 3 → 1 | 5 → 0 |
| `scheduleInteractionOwnershipProbeAtPoint:generation:` | 119/109 → 109 | 0 → 0 | 0 → 0 |
| `performInteractionOwnershipProbe` | 325/330 → 324 | 0 → 0 | 0 → 0 |
| `publishInteractionReleaseOwnershipAtPoint:…` | 136/80 → 136 | 1 → 0 | 0 → 0 |
| `sampleInteractionOwnershipAtPoint:…` | 335/162 → 238 | 1 → 0 | 4 → 0 |
| `copyInitialHitSurface` | 153/118 → 167 | 0 → 0 | 0 → 0 |
| `beginInteractionGeometryUpdateCancelGesture:` | 89/46 → 91 | 0 → 0 | 4 → 0 |
| `finishInteractionGeometryUpdateForWindowId:` | 209/303 → 176 | 0 → 0 | 4 → 0 |
| `refreshInteractionGeometryCancelGesture:` | 85/43 → 82 | 0 → 0 | 4 → 0 |
| `enqueueInteractionDeltaX:deltaY:visibilityEpoch:` | 81/66 → 73 | 0 → 0 | 0 → 0 |
| `applyQueuedInteractionForGeneration:…` | 522/260 → 426 | 4 → 0 | 4 → 0 |
| `handleInteractionEventType:event:` | 1133/278 → 349 | 11 → 9 | 1 → 1 |
| `isPanelDragActive` | 13/5 → 16 | 0 → 0 | 0 → 0 |
| `noteDisplayLinkFrameFailureForGeneration:immediate:` | 86/60 → 76 | 0 → 0 | 0 → 0 |
| `releaseVerifiedCaptureResourcesOffMain` | 94/84 → 77 | 0 → 0 | 0 → 0 |
| `startInteractionTestPanelWidth:height:` | 176/121 → 153 | 0 → 0 | 4 → 0 |
| `ClampPipBoundsToVisibleScreens` | 146/120 → 163 | 6 → 0 | 0 → 0 |
| `CopyPipVisibleScreenSnapshot` 闭包 | 101/29 → 101 | 3 → 0 | 1 → 0 |

"missing 类/串"从 4 降到 0 的那些，是 NSAssert 形带来的 `NSAssertionHandler`/`NSString`/`pip_window.mm`/
断言文案四项引用。

---

## 六、诚实登记

**主会话已裁定：`publishInteractionMonitorForGeneration:attempt:` 的"无泵宿主"内联兜底保留不改。**
裁定的依据（主会话给出，我没有实测）：`[NSApp isRunning]` 只在 node 宿主（uv 驱动、没有 NSApplication
run loop）里为假；产品 Helper 是 NSApplication 宿主，恒走官方那条 utility 队列 + 主队列 `dispatch_after`
路径。所以这段是矩阵宿主适配，不构成产品行为差。`C/pip/interaction-ready-timeline` 的差异很可能来自它，
产品路径不受影响；等主会话用带泵宿主复测后再定要不要动。本补丁对它只做了 NSAssert 形对齐，`pumped` 门、就地查询、
`usleep(16ms)` 递归、`isInteractionReady` 入口的挂起发布触发块都原样未动。同理未动的还有
`startInteractionMonitor` 尾部的 `_pumplessPublishPending` 置位。

**`[I]` 项**
1. tap 回调的吞事件范围（§三.1）：按 `getpid()`/userData 门读出来的，未实测。
2. 排空截止里 `kill(pid,0)!=0 && errno!=EPERM` 的意图：读出来是"源进程已亡"，并据此在 5s 内直接收口；
   官方为什么这样设计是推断。
3. `stopInteractionMonitor` 在主线程 `CFMachPortInvalidate` 的一个窄竞态：tap 块在"存入 `+0x158/+0x160`"
   与"`CFRunLoopAddSource`"之间（0x76030–0x7605c）如果恰好被 stop 插入，会往 run loop 加一个已作废的
   source。官方序列完全相同，所以官方也有这个窗口；实际是否出问题未测。
4. C6 栈锁自锁的触发条件是静态推出的，没有复现过。
5. 拖拽增量改取位置差之后不再依赖 `kCGMouseEventDeltaY` 的符号约定；官方位置差取负得到"上移为正"
   （0x7a0c4 `fsub d8, d0, d1` = `last.y − loc.y`），与 `applyQueued` 的 `base.y − dy` 配套——四方向跟手
   这一点需要实测确认。

**基线漂移**：我拷贝沙箱生成器之后，仓库生成器又变了三次（25a48724… → b707bc2f… → c62b1935…，最后一次
含 pipcfg25）。本补丁每次都对最新仓库生成器重跑只读 `--check` 并通过；pipcfg25 没有碰到任何锚点。沙箱
构建基于 25a48724…，不含 pipcfg25、displays25、mods25、scgate25。

**没做的事**：没有运行任何 addon 行为验证；没有 commit / push；没有改 `specs/`、仓库生成器、仓库 `src/`、
`native/ax_native_mac.node`；没有调用任何 pip/ghost/注入导出；没有跑矩阵。仓库生成器当前不含本补丁的
哨兵（`# [PIPX25-BATCH25-APPLIED]`）。

**取证工具**（只读官方二进制，在 `/tmp/batch25-pipx/tools/`）：`disbatch.py`（lldb 批量反汇编 +
内部调用目标符号化）、`ivar.py`（按对象偏移索引全 pip 段的取存点——本域多数结论靠它定位 `+0x105`、
`+0x114`、`+0x168`、`+0x169`、`+0x18` 的全部访问点）、`rng.py`、`domstat.py`/`domstat2.py`。
