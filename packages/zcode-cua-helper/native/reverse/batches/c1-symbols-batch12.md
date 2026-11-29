# C1 符号面收敛域（批次 12，2026-11-21）——c1-symbols-batch12.py

执行：C1 符号面收敛域专员。使命=把「我方功能在位但符号名不同」的异名等价承载
（Mac_* napi 包装 / Ghost*·Ax*·Drora*·Pip*Xxx 前缀异名 / 匿名↔全局命名空间形态差 /
Gm* motion 引擎 / 形参形态差）改为官方 ax_native.node 的 nm 符号命名形态。
纯符号形态对齐，**零行为改变**纪律：只改名/挪命名空间/机械形参形态（const&→值、
指针→引用、int64→uint32 值域内窄化、NSDictionary 泛型标注、参数序对调），不动逻辑体。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B；nm t/T 全量取证）
- 我方基线：repo 生成器 **17,922 行**（21:51 c3-sckstream-batch12 并行合入后；会话起点
  17,577 行快照作废，全套演练/构建/探针对合并后基线重跑——b2 批「并行基线漂移」先例）
- 补丁：`batches/c1-symbols-batch12.py`（132 ops：literal 锚替换+正则改名+花括号配平
  包裹；`--check` 只验锚；重复应用退出 3、已应用 `--check` 退出 0、锚破坏/计数不符
  退出 2；TARGET=argv[1]）
- 沙箱：/tmp/batch12-c1/packages/zcode-cua-helper/native/reverse（主演练）+
  /tmp/batch12-c1/w/x/y/reverse（pristine 基线 before 实测）+ verify3（二次应用）

## 一、收敛度量（nm t/T、滤 block_invoke/.cold、归一化含长度前缀修正
15ZcPipController→18DroraPip、ZCode→Drora）

| 口径 | 批前（pristine 现基线实测构建） | 批后 | 收敛 |
| --- | ---: | ---: | ---: |
| batch12-remaining-symbols.txt（658 项） | 2/658 在位（656 缺） | **224/658 在位（434 缺）** | **+222** |
| 全量 official-only C++ t/T | 663 | **441** | −222 |

批后 434 项构成：std::__1 模板实例 194 / Napi:: 头模板实例 36 / lambda operator()
与 __func 克隆 41 / worker·快照数据类 37 / 普通函数 126。逐项理由见 §四。

度量勘正记录：c++filt 侧朴素 `Zc→Drora` 文本替换会破坏 mangling 长度前缀
（`15ZcPipController`→错 `15DroraPipController`，应 `18DroraPipController`），
本批差分脚本按长度前缀感知归一，批前实际已有 2 项在位（PipSchedulePromotePanel/
PipStackSetPublishedBounds），非 0。

## 二、本批落地改动（全部生成器源码段，132 ops）

### A. napi 包装面官方命名（157 符号收敛）

1. **`Mac_<camelCase>` → 官方包装名**（官方匿名 ns 包装名=导出名首字母大写；152 匿名
   ns + Ghost*/Pip* 等 5 全局）。`c_ident()` 改官方命名派生；两个非派生例外：
   `pipStackCount→PipGetStackCount`（官方 `__Z16PipGetStackCountRKN4Napi12CallbackInfoE`，
   静态 `PipStackCountv` 另属 5f 栈管理）、`cancelInputHoldsForSession→
   CancelInputHoldsForSessionNapi`（官方 `__Z33CancelInputHoldsForSessionNapi…`）。
   `setCpsActivationDisabled` 沿用 6 批裁定（官方 T `SetCpsActivationDisabled`）。
2. **Ghost*/Pip* 导出面挪全局作用域**（官方 T 形态，helper exe 直调面；b1 §六.5）：
   5g 匿名 ns 内 `Mac_ghostState…Mac_pipVerifyInitialHitSurface` 连续块两侧切
   `} // namespace` / `namespace {`（切点取 GhostState——其定义在 Mac_ghostInit 之前）。
   PIP_SIMULATE_HOOK 宏去 `Mac_##cname` 前缀+六调用点改大写驼峰。
3. **ParentProcessPid/ResponsibleProcessPid 挪全局**（官方 T；5b 匿名 ns 内二连函数
   切出）。PeerCodeSigningSummary 已在全局（6 批先例）纯改名。
4. **InitAll→Init**（官方 `__Z4InitN4Napi3EnvENS_6ObjectE` 全局 T；NODE_API_MODULE
   引用同步）。
5. **匿名 ns 反向包裹**（我方原全局、官方匿名 t）：DroraRectToArray→`BoundsToJs`、
   `PipLog`、`ImageHasVisiblePixels`、`Mac_projectFrameContentForTest→
   ProjectFrameContentForTest`——各定义外裹独立 `namespace { }` 块（与主匿名 ns 合并）。

### B. ghost_motion/ghost_geometry 具名命名空间（12 符号收敛）

- 5h 引擎整段（kSessionPaletteRgb…GmCursorMotion）切出匿名 ns，入全局
  `namespace ghost_motion {`；`GhostGroup` 前重开匿名 ns + `using ghost_motion::…`
  十一条（旧调用点零改动）。类型改名 GmVec2→Vec2/GmCubicBezier→CubicBezier/
  GmMotionParams→MotionParams/GmCursorMotion→CursorMotion。
- 外部链接调整（官方 T）：SanitizeBadgeText/SpeedAtFraction/GlideSecondsPerPoint/
  SessionFillForId 去 `static`；SessionFillForId 形参 `(std::string const&)→(char const*)`
  （调用点补 .c_str()，空指针按空串与旧空串同义）。
- **类外定义**（官方 T 符号在位 vs 类内 inline 被 -Os 全内联丢弃）：CubicBezier::Make
  （同步官方按值 Vec2 四参）/PointAt/TangentAt/HeadingAt、CursorMotion::SnapTo——
  声明留类内、定义体原样移类外，零逻辑改动。
- 收敛：Make/PointAt/TangentAt/HeadingAt/SampleAtDistance/MoveTo/SnapTo/Tick/
  SpeedAtFraction/GlideSecondsPerPoint/SanitizeBadgeText/SessionFillForId。

### C. 双层匿名 ns 形态（3 符号收敛）

官方 `(anonymous namespace)::(anonymous namespace)::` 前缀族：`AxTriBoolAttr→
ReadBoolAttrTri`（含定义）、`FocusFrontmostPid→ReadFrontmostPid`（声明+定义）、
`FocusGuardRestoreFrontmostEq→FocusGuardRestoreFrontmost`——各以嵌套 `namespace { }`
包裹（同名嵌套匿名 ns 重开合并，外层调用点经隐式 using 直达，先例=本 .mm 顶部多次重开）。

### D. PiP 栈管理/回调官方名+形参形态（10 符号收敛）

PipStackContainsCtl→`PipStackContains`、PipStackRemoveCtl→`PipStackRemove`、
PipStackPromoteImmediatelyUnlocked→`PipStackPromoteImmediately`、
PipDisplayLinkCallback→`DisplayLinkCallback`、PipInteractionEventTapCallback→
`PipInteractionEventCallback`、PipStopAllPanelsOnUI→`PipStopAllPanels`（以上纯改名）；
`PipGroupIsActiveStr→PipGroupIsActive(NSString*)`、`PipClearTargetDismissalsForGroupStr→
PipClearTargetDismissalsForGroup(NSString*)`（nil→官方 "|" 同构）、
`PipFindPanelForVerifiedUnlocked→PipFindPanelForVerifiedPresentation`（第 3 参
NSString*）、`PipIsTargetDismissedUnlocked→PipIsTargetDismissed`（官方参数序
(int pid, unsigned int wid)，2 调用点对调）。
**防内联消除**：上述 5 个改名后调用点全内联致定义被 -Os 丢弃的静态
（PipGroupIsActive/PipFindPanelForVerifiedPresentation/PipStackContains/
PipStackRemove/PipStackPromoteImmediately）加 `__attribute__((used))`——仅强制保留
定义发射，不改任何调用路径（官方同名 t 符号在位形态）。

### E. AX/输入/诊断/投影辅助族官方名+形参形态（36 符号收敛）

纯改名：AxBoolAttr→`CopyBoolAttr`、AxStdString→`CFStringToStd`、
PostKeyEventGlobalByName→`PostKeyEventGlobal`、ModifiersForString→`ParseModifierFlags`、
MouseModifierFlags→`ModifierFlags`、EpochDiscard→`DiscardCaptureEpoch`、
EpochMarkDelivered→`MarkCaptureEpochDelivered`、CopyFocusedWindowIdPacked→
`CopyFocusedWindowId`、Ghost 族去前缀（GroupFxLayer/AttachGroupToScreen/
UpdateGroupLayout/RebuildScreenWindows/IdleScanTimer/PumpNSRunLoopTimer/
EnsureGhostInit）、Drora 族去前缀（BeginOutcomeToJs/EndOutcomeToJs/
EndCaptureDiagnostic/FrameInfoPositiveNumber/FrameInfoRect/TestProjectionRect/
ComputeFrameContentProjection/CopyBgraImageFromSampleBuffer/CompleteWindowCapture/
MakeSyntheticActivationClick/CaptureWindowImageViaSC）。
形参形态（机械、零语义差）：TP `const&→`值（全仓 9 处，官方全部按值）；
`CopyStringAttr/CoerceAxValueToString/ParseBounds` 出参 `*→&`（体/调用点同步）；
`ApplyGroupAlpha` const 引用→非 const；`LowerTrim` const&→值；
`PromiseBool→ResolvedBoolPromise(Napi::Env,bool)`（50 调用点 info→info.Env()）；
`MakeSyntheticActivationClick` int64→uint32（CGWindowID 值域）；
`ComputeFrameContentProjection` u64→unsigned long（darwin 64 位同宽）；
FrameInfo 族 `NSDictionary*→NSDictionary<NSString*,id>*` 泛型标注。

### F. 类型官方名（8 个 std 实例符号随之收敛）

DroraWindowTarget→WindowTarget、DroraBeginOutcome→BeginFocusOutcome、
DroraEndOutcome→EndFocusOutcome、DroraMissingSkyLight→MissingSkyLightSymbols、
DroraAxDiagState→AxCaptureDiagnosticState、DroraFrameContentProjection→
FrameContentProjection、DroraWindowCaptureWaitState→WindowCaptureWaitState。
（连带 BeginOutcomeToJs/EndOutcomeToJs/CompleteWindowCapture/EndCaptureDiagnostic
签名全对齐。）

## 三、构建与探针验证（沙箱，全部实跑）

| 步骤 | 结果 |
| --- | --- |
| 锚检（对 21:51 最新 repo 基线） | `--check` 132/132 ops 通过（c3 并行合入未破坏任何锚） |
| 二次应用 | verify3 fresh 副本二次演练：**逐字节一致**；重复应用退出 3、已应用 `--check` 退出 0 |
| 生成 | 136 exports / 136 implemented / 0 placeholders；src/ax_native_mac.mm 重建 |
| 编译 | node-gyp configure + make（删 build 全量）：**0 error；15 warning 全存量族**（cgOnscreen/AXUIElementRef receiver/unused-fn 八族，与本批改动无关，逐条核对）；产物 869,272B（pristine 同基线 866,856B，+2,416B=改名零成本+used 属性 5 定义+类外定义 5 体+命名空间切分） |
| 导出面 | node require 双产物键集 136=136 |
| nm 收敛 | §一表（658→434） |
| probe-matrix-v2（Finder 650 活靶，同刻交替 off×4+rb×3） | 628 叶 vs 628 叶；novel 叶 2（listApplications sample / clickElementAtPoint pid）经官方 off3-vs-off4 自跑差证=环境噪声（rb 值与某一侧官方逐字相等；Finder 侧栏文本漂移+pid 时变，历批登记族）→ **净新增差异 0** |

## 四、未收敛 434 项登记（逐项理由；真缺失=移交 C2）

### 4a. 普通函数 126 项

**分解差（我方承载=官方多个函数的合并/拆分形态，改名不能收敛）— 39 项**：
GhostBuildGroupLayers(STR,GhostGroup&)→BuildGroupLayers(GhostGroup&)（key 参与配色，
官方组内自取——语义源不同）；GhostGroupStrokeColor(+STR 参)→GroupStrokeColor(,double)；
GhostRebuildGroupBadge(+STR 参)→RebuildGroupBadge(GhostGroup&)；GhostGroupsGet 一对三
FindGroup/GroupForRequest/GroupForExplicitSession；GhostMotionBeginGlide 一对二
BeginDirectFeedback/BeginTrackedFeedback（a4 登记「管线等价」）；GhostScreenIndexForPoint
(double,double)→ghost_geometry::ScreenIndexForPoint(vector<DisplayFrame> const&,…)、
ghost_geometry::SeedPosition（我方读全局 g_ghostScreens，无 frames 参）；AxFrameAttr 一对二
CopyPoint/CopySize；GhostStartPumpTimer(Napi::Env)→StartAppKitPumpTimer()（env 用于
napi_get_uv_event_loop，去参需改 loop 获取源=行为面，不硬改）；GhostClickRippleInternal
(STR,GhostGroup&,…)→(GhostGroup*,…)（session 键来源不同）；HoldKeyToPidWorker+
HoldKeyGlobalAsyncWorker 二对一 InputWorker（a1 登记）；QueueHoldKeyToPid/QueuePressKeyToPid/
QueueTypeTextToPid/WaitForInputHold/HoldKeyChordGlobal/ParseKeyChord/KeycodeForKey/
ModifierFlag/ResolveMouseButton(IsValidButton+ButtonForString)/PostKeyEventToPid/
PostUnicodeTextToPid/PerformGlobalDrag/PostChordHalfGlobal（官方为解析后值参 helper，
我方包装内联解析——参数分解不同，a1「异名等价」登记）；ParseOptionalKeyboardWindowId
(±uint& 出参)、ParseWindowTarget(±size_t 基索引+引用出参)、BoundsArray(double*→CGRect
布局重释)、ClampPipBoundsToVisibleScreensCached(ptr+uint→array<CGRect,32>&+ulong)、
PipCopyInteractiveWindowsAtPoint(出参指针→值返)、PipCopyVisibleScreenSnapshot(结构出参
→lambda)、CgWindowNameForId→FindBestCGWindowForPid(CGWindowCandidate&)、
LivePidMatchesExpectedBundle(STR→NSString*)、LogEmptyCaptureDiagnostics(参数族不同)、
AxResultObj(Env,AXError)→AxOutcome(Env,bool,AXError)（bool 语义未溯不造假）、
DroraDiagSetOp/Phase→AxCaptureOperationName/AxCapturePhaseName(枚举参)、
PipTargetKey(参数序+NSString)、PipStartVerifiedWorker ctor（官方 +deadline+STR 两参）、
ProvidedPasteReadWorker::Resolve（官方 Execute 拆 Resolve，我方一体）。

**真缺失（我方无承载，移交 C2）— 47 项**：AX 快照数据类族 AxAppSnapshotData（+move/dtor）、
AxElementSnapshotData、AxCaptureSnapshotData 及 BuildElement/CollectAppSnapshot/
CollectCaptureAppSnapshot/CollectElementSnapshot/CollectMenuBarElements/CaptureSnapshotToNapi/
ElementSnapshotToNapi/SnapshotBoundsToNapi/FillAppInfo/CopyActions/CopyAppFocusedElement/
CopyBestWindow/CopyWindowById/CopyRequestedSurfaceById/CopyPipPresentationWindowId/
CopyRelatedSurfaceSnapshots/CollectWindowTextPreview 官方分解（我方 BuildTreeNode/
BuildCaptureApp/AxCollect* 承载，名称+签名双差，C2 按快照数据类重建时一并收）；
worker 族 CaptureAppWorker/BackgroundInputWorker/VerifiedWindowCaptureWorker/
CaptureEpochGuard（我方 TSF/deferred 承载，机制差）；ReadAxFocusedApplicationPid/
EnforceActiveState/SyntheticFocusSession/MouseDownOutcome/PostFocusRecordStatus/
SkyLightPostToWindow/EndFocusLocked/BeginFocusLockedDetailed（focus 域细化分解）；
FrontmostPid()/LiveFrontmostPid()/CurrentDisplayFrames()/CursorPoint()（无参重载）/
PrimaryScreenFrame()/PointToJs/EnsureAppKitPump()/GhostCursorOverlayEnabled()/
IsCuaHelperGhostOverlay/GlobalDipToWindowContent/HideGroup/ResolveKey/ResolveRef/
StoreToken(AxhRef/AxhResolve 承载)/CopyDictionaryInt64/CopyDictionaryString/
CopyOptionalBoolAttr/ProbeAxWindowAttribute/CopyPanelBoundsInQuartzCoordinates/
CopyLiveWindowSizeForIdentity/OwnerAtPointInSnapshot/ScheduleVisibilityProbe/
ResolveVerifiedFallbackSizeBeforeDeadline(b1 §六.3)/PublishGhostMove/PublishGhostMoveForTarget/
PublishGhostClickForTarget(b1 §六.1)/InputHoldCancelledForSession/LookupProvidedPaste/
RunAccessibilityProbe/SkyLight/WindowEventMask/CuaCopyWindowAcceptsLeftMouseDown
(bool* 出参语义未溯)/OptionalSessionArg/OptionalGhostTargetPid/OptionalGhostTargetWindowId/
ghost_motion::SessionFillAt(int)/BuildMotionBezier(MoveTo 内联数学)/FlattenCursorArtPt/
ghost_motion::StableSessionIndex(char const*,int)(+int 参)/SessionStrokeForFill(Rgba8)/
LegacyBackgroundInputRejected/QueueBackgroundInput/AxBatchRead::titleUIElement/children
（槽访问器）/ParseIntegerArgument/ParseOptionalDimension/PipPromotePanel/PipStackCount()/
PipStackPushFront(ctl)(我方带出参)。

**多 TU 形态（单 TU 不可承载）— 3 项**：静态 `__ZL ResolvedBoolPromise(Napi::Env,bool)`
（官方 pip_window.mm TU 内第二静态副本；与匿名 ns 同名函数在我方单 TU 并存=未限定调用
二义，编译不可达）；`__ZNSt3__110shared_ptrIZ54-[ZcPipController…`×2、
`__ZNSt3__120__shared_ptr_emplaceIZ54/59-[ZcPipController…`×2（ObjC 方法内 lambda 捕获
的 mangling，Z54/Z59=选择子长度编码——需同名方法内同构 lambda，结构工程，登记）。

### 4b. lambda/克隆族 41 项

官方包装内 lambda 的 `operator()` 独立符号（GhostState/GhostMotionSelftest/
GhostPaletteSelftest/PeerCodeSigningSummary/PipStart/CaptureAppAsync/
QueueBackgroundInput/RunAccessibilityProbe/ActivateAppFrameSurface $_2/$_3/
CopyRequestedSurfaceById $_2/ProjectFrameContentForTest/CopyPipVisibleScreenSnapshot/
PasteboardBeginProvidedPaste $_1/SkyLight/ThreadSafeFunction::CallJS）+ std::__func
__clone/destroy/dtor/operator() 克隆（QueueHoldKeyToPid/QueuePressKeyToPid/
QueueTypeTextToPid/HoldKeyGlobalAsync/DragAsync/OpenApplicationInBackgroundAsync/
TryRunSynchronousInputSequence<HoldKeyGlobal/Drag::$_0>）——我方同名 lambda 存在但被
全内联（或宿主函数分解不同），out-of-line 体不发射。不可用 used 属性强造（lambda 无处
挂）。随 4a 分解差/真缺失收口后自然回落，登记为内联形态差。

### 4c. std::__1 模板实例 194 项 / Napi:: 头模板实例 36 项

- 194 项 std：多数以 4a 真缺失类型（AxCaptureSnapshotData/AxElementSnapshotData/
  GhostVisibilityProbe/WorkerAdmissionLease/ProvidedPasteSession 变体/SyntheticFocusLedger/
  Entry/GhostProbeEntry/GhostWindowOwner/CGWindowCandidate/GhostScreenWindow vector 族/
  MouseDownOutcome/BackgroundInputRequest/WindowListSnapshot/VerifiedFallbackWindowQueryResult）
  与官方队列分解签名为模板参——类型/宿主落地后自动回落（C2 联动面）；其余为单 TU 内联
  去除 vs 官方多 TU 弱发射的实例化形态差（unordered_map/string/hash 族）。
- 36 项 Napi::（Value::IsUndefined/IsNull/…、Object::Set<char[N]> 字面量长度族、
  vf_number<bool/double/uchar/int/uint>::From、details::CallbackData/ThreadSafeFinalize、
  AsyncWorker(Env,char const*) 二参 ctor）：官方多 TU+无 LTO 下的头模板外联发射形态
  （t 私有外部符号），我方单 TU -Os 全内联零发射。**编译器实例化形态差，不可对齐**
  （改名域无抓手；改构建 flag 超本批权限）。

## 五、与他域边界（不扩权）

- RegisterPip/RegisterGhostCursor/RegisterBackgroundInput(Napi::Object)：官方 Init 内
  三段注册 helper（T 符号）。我方 InitAll 内联注册。拆分需先取证官方导出键**插入序**
  （JS Object.keys 序=可观测面），登记移交后续批（键序证据：官方 addon Object.keys dump）。
- 官方 `ghost_motion::_GLOBAL__N_1::kSessionFills`（静态数据 s 符号）不在 t/T 口径内，
  未动；我方调色板数据 kSessionPaletteRgb 随 5h 入 ghost_motion。
- c3-sckstream-batch12 并行域的 verified ivar 族不受本批影响（锚检零冲突、pristine 对照
  构建隔离验证）。

## 六、安全声明

全程未真实注入输入、未触碰剪贴板、未真实画窗（探针仅参数校验/死 pid/只读活链；
probe-matrix-v2 组1-4 安全分类沿用）。repo 侧仅写入交付物两件：
batches/c1-symbols-batch12.py、本 .md；repo 生成器未触碰（--check 132 ops 全 applicable，
主会话验收后自行应用）。

## 七、限制（如实）

1. `__attribute__((used))` 5 处与类外定义 5 体是我方单 TU -Os 下强制符号在位的工程形态
   （官方为自然引用发射）；符号面逐字一致，代码路径零变化，已逐处注释留档。
2. 4b/4c 共 271 项在本批口径内不可收敛（内联/实例化形态+宿主分解差），其中约 2/3 随
   4a 真缺失域（C2）落地后预计自然回落；回落幅度需 C2 后复测，本批不预估。
3. 批前对照构建（pristine）与主演练沙箱分置两目录（gyp 相对 include 深度约束），
   两侧均为 21:51 同版生成器，构建 flag 无差异。
