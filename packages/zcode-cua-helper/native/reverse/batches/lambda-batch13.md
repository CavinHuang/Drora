# lambda 真块与全局尾巴域（批次 13，2026-11-21）——lambda-batch13.py

执行：lambda 与尾巴专员。任务=①lambda 家族逐体甄别（批次 7 lambda-blocks.md
分类法）②剩余串重新生成差集逐串 xref 定位收口 ③EH 表差观测 ④C1 克隆登记翻案复核。
补丁：`batches/lambda-batch13.py`（4 ops：1 串字面量 + 3 ivar 官方名改名；重复应用
退出 3、已应用 `--check` 退出 0、锚破坏退出 2、fresh 二次应用逐字节一致——均实演）。
官方基准：`/Applications/ZCode.app/…/ax_native.node`（3.19.1，1,088,928B，只读）。
我方基线：repo 生成器 **19,165 行**（md5 519e85c2…；沙箱全新构建 878,584B/136 导出）。
沙箱：`/tmp/batch13-lambda`（node 24.14.0 + 仓 node-gyp，cp -R 同构 include 路径）。
标注：[S]=官方二进制反汇编/节区字节直读；[E]=双 addon 探针实测；[I]=证据族推断。

## 一、lambda 家族甄别（任务①④）

### 1.1 方法与总量（可复现命令）

`nm -p` 双侧 t/T → 过滤 `block_invoke|__func|$_N|lambda|__clone|operator()` →
归一化 canon（**长度前缀感知**：`NNZcPip*`→`NN+3 DroraPip*`、`ZCode→Drora` 等长、
块描述符 `___NN-[Cls sel]` 与 mangled `ZNN-[Cls sel]` 长度随类名差 +3——C1
「15ZcPipController≠15DroraPipController」纪律在 block 符号面的延伸），差集按
地址差计尺寸（macOS nm 无 -S）。脚本 /tmp/batch13-lambda/lambdadiff3.mjs。

**勘误记录（方法）**：朴素 canon（只换类名不修长度前缀）会把
`____ZL23PipSchedulePromotePanelP15ZcPipControllery_block_invoke` 误报为
official-only——我方 `P18DroraPipController` 同函数真 block 在位（nm 实证），系
嵌套 mangled 类型长度前缀未修正的假差。修正后收敛。

| 类别 | 数量 | 尺寸（地址差，含对齐 padding，近似） |
| --- | ---: | ---: |
| 真 block（非 .NNN/.cold） | 40 | 16,880B |
| 块克隆（.NNN/.cold.N） | 15 | 2,104B |
| lambda/闭包体（clEv/clEOS/$_Ncl 等） | 35 | 18,712B |
| 克隆管道（__clone/destroy/D0/D1） | 52 | 4,696B |
| 合计 | **142** | 42,392B |

（任务书「54 体 16.3KB」为本差集真块+块克隆两档的概数口径；本表为当前基线
authoritative 实测，补丁前后逐档不变。）

### 1.2 真 block 40 项逐项归档（全部落入既有裁定——零新真块转换）

| # | 官方符号（归一后） | 尺寸 | 终判 | 依据（既有登记+本批复核） |
| --- | --- | ---: | --- | --- |
| 1-4 | handleInteractionEventType:event: _2/_3/_4/_5 | 12/324/820/8 | **裁禁不追** | 合成注入握手路径（b1 #1/批次8 #3 维持；[S] _2/_5 为 12/8B 桩，语义在 _3/_4） |
| 5 | prepareSyntheticPointerDownAtPoint: _invoke | 680 | **裁禁不追** | b1 #2 维持 |
| 6 | scheduleWindowIdCaptureForGeneration: _2 | 1276 | **等价承载** | ↔我方 runWindowIdCaptureForGeneration: 拆分承载（b1 #5，P3 已对齐块体；我方 `_block_invoke`+`.220` 在位） |
| 7-10 | startWithVerifiedWindow:… _invoke/_2/_3/_4 | 1612/112/408/92 | **域架构维持** | 官方 SCStream 常驻流 vs 我方 SCScreenshotManager 单发+startVerifiedPersistentStream 块族（.315/.319/.320/.323/.326 在位，sck-frame-stream [S]；b1 #3） |
| 11 | pip_dismiss block | 32 | **等价承载（host 模）** | 官方 C-ABI T 面 `pip_stop` 族 12 函数（nm 实证）函数体=PipRunOnMainSync 尾跳；node 宿主以 napi wrapper 承载（b1 #7/notpursued #4 维持） |
| 12 | PipStartLegacyjii block | 516 | **等价承载** | ↔我方 PipStartPaneljj…RKNSt3__1… 同族（lambda-blocks §一.1） |
| 13 | PipRunOnMainSyncInt64 block | 52 | **官方死码不追** | 零调用点（b1 #15/notpursued #5）；其块描述符签名串 `q8@?0` 见 §二 |
| 14 | ResolveVerifiedWindow block | 972 | **等价承载** | ↔我方 PipSCKResolveSCWindow completionHandler+信号量块（lambda-blocks §一.1；我方符号在位 nm 实证） |
| 15 | BeginGroupIdleFade block | 360 | **等价承载（host 模）** | dispatch_after(main) node 无泵死信；A4 直调等价淡出 [E] 21.5s（b1 #10） |
| 16 | RunOnMainThreadSync<ProvidedPasteReadWorker::Execute> block | 92 | **等价承载** | pasteboard changeCount 轮询+ProbeMainPumped（[E] 406ms；notpursued #6） |
| 17-18 | SyntheticFocusGuard ctor _invoke/_2 | 252/272 | **类型形态差·移交（focus/续名域）** | 我方 **真 block 已在位**（`DroraSyntheticFocusGuardC2EiPbPPKc` ×2，nm 实证）；符号差=类名 Drora 前缀+ctor 形参 `(int,bool*,const char**)` vs 官方 `(int,PressFocusDiagnostics*)`（诊断参聚合类型未重建，a6 域 C1 4a 登记族） |
| 19 | UpdateGhostDuringDrag block | 108 | **等价承载** | ghost_motion 状态机直更（b1 #11，r2-r10 [E]） |
| 20-23 | CaptureWindowImageViaSCE _invoke/_2/_3/_4 | 376/2248/840/4 | **签名分解差·移交（verified admission 域）** | 我方同名函数真 block ×4 在位（`…CaptureWindowImageViaSCEjdiRKNSt3__1…` 族）；差=官方多 `shared_ptr<WorkerAdmissionLease>` 参（sck-frame-stream：两探针调用点均 null [I]，lease 参省略登记） |
| 24-25 | ScheduleVisibilityProbe _invoke/_2 | 340/680 | **真缺失·移交（A4 遮蔽探测）** | WindowListSnapshot/OwnerAtPointInSnapshot 子系统未复刻；[E] 探针环境 occl 恒 0 同形（b1 #12） |
| 26 | GhostClickRippleInternal block | 416 | **签名分解差·移交（ghost 域）** | 我方真 block 在位（`(std::string const&,GhostGroup&,double,double)` vs 官方 `(GhostGroup*,double,double)`，C1 4a session 键来源不同） |
| 27 | ResolveVerifiedFallbackSizeBeforeDeadline block | 172 | **真缺失·移交（verified 回取）** | 调用方路径整体缺位（fallback 恒静态 320×240；notpursued #7/b1 #14） |
| 28 | ghost_cursor_show_focus_rect block | 416 | **等价承载（host 模）** | ↔我方 `GhostShowFocusRectRKN…` napi wrapper block（C-ABI 直调面族，b1 #7 同族） |
| 29-40 | pip C 面 12 族 block（stop/stop_target/begin_turn/task_completed/freeze_group/set_active_group/set_enabled/clear_dismissed/is_dismissed/is_running/is_interaction_ready/prepare_synthetic_pointer_down） | 28-592 | **等价承载（host 模）/裁禁** | 6 族 rename 对消（我方 `____Z…PipXxxRKN4Napi12CallbackInfoE_block_invoke` 在位 nm 实证）+6 族 PipRunOnMainSync 双宿主（b1 #7）+prepare_synthetic 裁禁（b1 #8） |

**结论（任务①）**：40 真块无一例需要新的「直调→真 block」转换——批次 7 R1-R4
先例之后，官方独有真块全部是**已裁定的形态/域架构/裁禁/死码/移交项**，或
**我方已有真 block 仅符号因类名/签名/承载函数而异**（17-18/20-23/26/28 与
12 族 C 面，本批 nm 逐一复核在位）。强行对齐需要越权改他域行为面或伪造死码，
如实登记不硬凑。

### 1.3 块克隆 15 项（纯编译器克隆维持——家族计数对齐）

.NNN=TU 局部符号序差、.cold.N=冷路径分裂：prepareSynthetic `.89`（裁禁族）、
scheduleWindowIdCapture `.37`↔我方 `.220`、simulateSyntheticAdmissionTimeoutFencing
`.135`↔`.254`、schedulePendingPresentation `.cold.1/2/3`（我方 cold 形态随编译器，
b1 P8 后维持）、publishInteractionMonitor `.76`↔`.269`、startWithVerifiedWindow
`.173/.175/.176/.cold.1/_2.177` 5 枚↔我方 startVerifiedPersistentStream 5 枚
（`.315/.319/.320/.323/.326`，**5↔5 计数对齐**）、CaptureWindowImageViaSCE
`.478/.480/.482`↔`.1510/.1513/.1515`（**3↔3**）。逐项行为无义，维持登记。

### 1.4 lambda 体 35 项（C1 4b 延续+新增归档）

- **C1 4b 登记的 16 项 operator() 中 1 项已回落**：`Napi::ThreadSafeFunction::CallJS`
  （我方 nm `__ZN4Napi18ThreadSafeFunction6CallJSE…` T 符号在位——C2 落地后自然
  回落，验证 C1「随 4a 收口自然回落」预测）。
- **其余 15 项 operator() 体维持内联形态差**：GhostState(872B)/GhostMotionSelftest(2092B)/
  GhostPaletteSelftest(528B)/PeerCodeSigningSummary(420B)/PipStart(1112B)/
  CaptureAppAsync(392B)/QueueBackgroundInput(1092B)/RunAccessibilityProbe(468B)/
  ActivateAppFrameSurface $_2(548B)+$_3(368B)/CopyRequestedSurfaceById $_2(384B)/
  ProjectFrameContentForTest(652B)/CopyPipVisibleScreenSnapshot(404B)/
  PasteboardBeginProvidedPaste $_1(848B)/SkyLight(260B)。[S] 抽样实证（PipStart
  $_0：官方两处 `bl` 直调 0x85554/0x8556c=同步参数解析闭包（1920/1080 宽高数组
  下标 0x780/0x438），非 dispatch 回调）——全部为包装内联/worker 同步闭包，
  **无独立回调语义**，我方同名逻辑内联承载（a1/ghost/快照域既有登记）。
- **C1 4b 克隆族枚举的 8 项闭包调用体（clEv）维持**：QueueHoldKeyToPid $_0(1960B)/
  $_1(156B)/HoldKeyGlobalAsync $_0(36B)/QueuePressKeyToPid $_0(2000B)/
  QueueTypeTextToPid $_0(1200B)/DragAsync $_0(68B)/OpenApplicationInBackgroundAsync
  $17(268B)/TSF NonBlockingCall $18(548B)——std::function 闭包 out-of-line 发射
  vs 我方全内联（a1「异名等价/内联形态」登记延续）。
- **新增 12 项归档**（C1 清单外新现身）：`WindowEventMask()::$_0cl`（112B）——
  **官方死码实锤**：dlopen SkyLight→dlsym SLSMainConnectionID/SLSGetWindowEventMask
  双指针返回体；全二进制零 bl 调用+零数据引用（LE64 扫描仅 4 命中=LINKEDIT
  nlist 符号表项），交互 tap 掩码实为常量 0x66（0x75fdc `mov w3,#0x66`，我方
  [E] 0x66 已对齐）→死码登记不追；`any_of<AxSurfaceSnapshotData,$_0/$_1>` ×2
  （算法实例化形态——我方手写循环承载，编译器形态差）；`std::function<bool()>
  ctor<$_0/$_1>` ×3+`QueueHoldKeyToPid $_0` 拷贝构造 ×1（模板实例化形态）；
  `TryRunSynchronousInputSequence<HoldKeyGlobal/Drag $_0>` ×2（a1 登记族）；
  `Napi::details::CallbackData Wrapper/default_finalizer/ThreadSafeFinalize Wrapper`
  ×3（C1 4c 头模板实例化形态，维持）。
- **任务④（C1 41 克隆翻案）结论：零翻案**。C1 4b 41 项中 CallJS 已回落、
  15 operator() 体+25 克隆管道维持「内联/实例化形态差」登记；[S] 依据=上表
  抽样直调证据+全部为 std::function 闭包（无 dispatch/NSEvent/异步尾链语义）。
  无一项具备翻案为「真块」的 [S]/[E] 证据。

## 二、剩余串收口（任务②）

### 2.1 差集重新生成（同法）

四节区（__cstring/__objc_methname/__objc_methtype/__objc_classname）NUL 切分、
双侧集合差 official-only（/tmp/batch13-lambda/strdiff.mjs，otool -X -v；排除
otool 转义形态）。**当前差集 97 项**（batch12 114 版清单中 73 已落，42 仍在）
+ 基线演进新差 55 项。逐串 xref 定位（/tmp/batch13-lambda/xref.py：节区字节
定位 vaddr → adrp/add/ldr 代码引用扫描 → LE64 数据引用扫描）。

### 2.2 本批落位 4 串（补丁 L1-L4，全部 [S]）

| 串 | 官方证据 | 落位 |
| --- | --- | --- |
| `pip`（__cstring） | **13 处 `os_log_create("dev.zcode.cua-helper","pip")`**（cold 节 0x936d4/0x9371c/0x93764/0x937a4/0x937ec/0x93834/0x93874/0x938b4/0x938f4/0x93934/0x9397c/0x939c4/0x93a04，x0/x1 双 literal 逐字）；官方全二进制无 "PointsOfInterest" | L1：我方唯一 os_log 发射器 PipSignpostLog 类别 "PointsOfInterest"→"pip"（日志类别面，非身份串——drora-rename 豁免区 2 只 Drora 化 bundle id；单全局 vs 13 函数局部 static=形态差登记） |
| `_visibilityEpoch`（methname） | 官方 ivar 名清单（__objc_methname 节 123 名 diff）；我方注释本就标注「+0x70 _visibilityEpoch：呈现/遮蔽序」 | L2：`_presentationSerial`→`_visibilityEpoch`（8 处纯改名；**翻案 c4 §一 A2/A4「无承载可挂」误判**——承载在位仅名异） |
| `_interactionGestureVisibilityEpoch` | 同上官方名清单逐字 | L3：`_interactionGestureVisibilityEpochSlot`→官方名（4 处；Slot 后缀为我方派生） |
| `_interactionSyntheticReservationToken` | 同上（官方另有独立 `_interactionSyntheticReservationRequestSerial`/`_interactionSyntheticReservationPoint` 等 9 名族，我方 7 名全对齐+本名漏 interaction 前缀） | L4：`_syntheticReservationToken`→官方名（4 处；与既有 `_interactionGestureReservationToken` 同族形态） |

### 2.3 登记 93 项明细（不追/移交/豁免——逐串有据）

**改名豁免（repo 有意分歧，46 项）**：36×`-[ZcPipController …]` 方法名断言串
（我方 1/36 在位=`-[DroraPipController copyInitialHitSurface]`（c4 E12a）；其余
35=c4「39 断言站维持 PipLog 软断言」域裁定，node 宿主 raise 面防御）；7×Zc 类
名族（classname `ZcPipController`/`ZcPipImageView`/`ZcPipCloseButtonView`/
`ZcPipCompletionBadgeView`+methtype `@"ZcPipCloseButtonView"`/`@"ZcPipCompletion
BadgeView"`+属性编码 `T@"ZcPipCloseButtonView",&,V_closeButton`——我方 Drora 全
对位，drora-rename 规则 4 有意改名）；3×`void Pip{DismissPanel,PromotePanel,
StackPushFront}(ZcPipController*…)` pretty-function（我方 Drora 形在位，c4 E12b
已落机制）。**KEEP 41 项维持 c4 §一表**（A5 探测 2：AXApplication/
com.apple.finder；A2/A6 面板链 17+removeObserver 1；5i 窗口分类 3：Window
Server/certificate leaf/dev.zcode.cua-helper.dev（身份串 Drora 化豁免）；OKButton
（elements 域）；a1 输入域 4：begin_rejected/event_source_unavailable/
event_allocation_failed/post_dispatch_invariant_changed；真缺位 ivar 9：
_appKitPumpLease/_dragScreenSnapshot×3/_lastValidFrameTimeNs/_legacyCapture×2/
_observingScreenParameters/_sampleQueue；groupKey 属性编码（[E] 行为保留分歧）；
AXButton（官方死串零引用））。**新增登记 6**：`action_failed`（官方
EndFocusLocked(detailed=0) 尾链可达（0x59388/0x59620 `mov w3,#0x0` 实证，op3-6
worker 尾+点击白名单 {frontmost_changed,cursor_moved} 0x59968-0x599bc）；我方
RunClick/RunMove/RunScroll/RunDrag 无 EndFocus 尾=c2-deep「全门序 [I] 未复算」
登记域——落位需改输入域已 [E] 验证的行为面，移交不越权）；
`_interactionSyntheticRequestSerial`（官方独立 ivar，合成握手=裁禁域 §三.3，
不造假空 ivar）；`%s`（0xae593 零引用死串）；`key`（0xac806 零引用死串，
ghost 诊断键族残留）；`q8@?0`（0xae525——PipRunOnMainSyncInt64 死块描述符签名，
数据引用仅 __const 描述符 0xb5210，随死码登记）；`Dock`（CFSTR 活串@0xb6168→
0x77b68 CopyInteractiveWindowsAtPoint CFStringCompare——5i 域「≥20 Dock/
WindowServer 弃窗门」既有登记族，[E] 探针 0 差异不动维持）。
**修正说明**：`:7.=1(%"`/`@333333`（c4 编译形态 2 项）不在本批四节区差集内
（__const 伪影，非本口径）。

### 2.4 串面收敛数值

| 口径 | 批前 | 批后 |
| --- | ---: | ---: |
| 四节区 official-only | 97 | **93**（−4=本批落位） |
| batch12 114 清单仍在 | 42 | 41（_visibilityEpoch 翻案落位） |
| __cstring 尺寸 | 21,920（0x55a0） | 21,907（0x5593；−13B=PointsOfInterest(17)→pip(4) 精确差） |

## 三、EH 表与观察项（任务③）

| 节区 | 官方 | 我方（基线=补丁后，**逐字节不变**） | 差 |
| --- | ---: | ---: | ---: |
| __TEXT __gcc_except_tab | 48,104（0xbbe8） | 30,084（0x7584） | **18,020**（任务书「18KB」核对✓） |
| __TEXT __unwind_info | 8,256（0x2040） | 6,328（0x18b8） | **1,928**（「1.9KB」✓） |

本批 4 ops 均为串/ivar 改名，EH 面零扰动（数值前后逐字节一致）。差值主体=
1.2 表 40 真块+35 体+52 克隆管道的既有裁定缺位（裁禁/域架构/等价承载域），
随各域落地自然回落，本批不凑数。

**观察项（先在分歧，非本批引入——落 elements 域登记）**：G2/elementAtPoint
[400,300] `selected_text_range`——我方三跑（基线×2+补丁×1）恒
`[9223372036854776000,0]`（kAXNotFound 标记形），官方四跑恒缺键；基线对照
（未含本补丁的两 our 构建）diff=1（captureApp 噪声族）证明与本批无关。值面
差异登记移交 ax-batch-read/elements 域。

## 四、演练与探针记录（本机实跑，2026-11-21）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 锚检（repo 真基线 19,165 行） | `python3 batches/lambda-batch13.py generate-mac-rebuilt.py --check` | check OK（4 ops），exit 0 |
| 锚破坏演练 | 改 L1 锚文本后 `--check` | FAIL: anchor count 0 != 1，exit 2 |
| 沙箱应用 | 同命令（/tmp 副本） | applied 4 ops（L1×1/L2×8/L3×4/L4×4）；19,165→19,168 行 |
| 重复应用 | 再跑 | exit 3（拒绝）；已应用 `--check` exit 0 |
| fresh 二次应用 | verify2 全新副本重放 | **逐字节一致**（sha256 9daa0af9… 双侧同） |
| 重生成 | `python3 generate-mac-rebuilt.py` | 136 exports / 136 implemented / 0 placeholders |
| 编译 | node-gyp configure + make（增量+touch 重编） | **0 error；18 warnings=基线全量同集零新增**（unused-function×9/receiver×2/存量族）；产物 878,600B（基线 878,584B，+16B=注释行+ivar 名 3 处变长） |
| 导出面 | `node -e require` | 136 键 |
| 串收敛 | strdiff.mjs 重跑 | official-only 97→**93**；4 串在位（pip cstring+3 ivar methname 直查✓） |
| lambda 面 | lambdadiff3.mjs 重跑 | 142（40/15/35/52）逐档与基线相同——零回归 |
| probe-matrix-v2（Finder 650 活靶） | 补丁后 reb×1 + off×2 同刻交替 + **基线 reb×2 直查** | off 叶 626 vs reb 628；diff 3=噪声 1（captureApp，off 自跑同差）+先在 selected_text_range 2（§三，基线 reb 两跑同值、与补丁无关）；**基线-reb vs 补丁-reb 直差=1（captureApp 噪声）→ 本批净新增差异 0** |

## 五、锚清单（补丁 4 ops）

1. `L1-oslog-category-pip`：`g_pipSignpostLog = os_log_create("dev.zcode.cua-helper", "PointsOfInterest");`（×1，生成器 11441 行）→ `"pip"` + LBT13 证据注释 3 行。
2. `L2-ivar-visibilityEpoch`：`_presentationSerial`（×8：10693/11704/12095/12099/14172/14176/14227/14872）→ `_visibilityEpoch`（预存 3 处注释引用保留）。
3. `L3-ivar-gestureVisibilityEpoch`：`_interactionGestureVisibilityEpochSlot`（×4：10614/12128/14056/14844）→ `_interactionGestureVisibilityEpoch`。
4. `L4-ivar-syntheticReservationToken`：`_syntheticReservationToken`（×4：10686/11698/13959/14044）→ `_interactionSyntheticReservationToken`。

（行号=当前 repo 基线 md5 519e85c2；并行域合入致基线前移时须重跑 `--check` 验锚。）

## 六、安全声明与限制

- 全程未真实注入输入（探针=probe-matrix-v2 组1-4 安全分类）、未触碰剪贴板、
  未真实画窗/截屏写盘；repo 侧仅写交付物两件（batches/lambda-batch13.py 与
  本 .md），repo 生成器未触碰（`--check` 验锚通过，主会话验收后自行应用）；
  build-cua-helper-app.mjs 第八十二轮 sha 常量未动。
- 限制（如实）：1.2 表尺寸为地址差近似（含对齐 padding）；`action_failed` 的
  官方尾链语义（op3-6 EndFocus 尾+白名单）只登记未复刻（输入域 [I] 全门序）；
  os_log 单全局 vs 13 局部 static、SyntheticFocusGuard/CaptureWindowImageViaSCE
  块签名差为移交登记非本批可收；selected_text_range 观察项归 elements 域，
  本批仅登记。
