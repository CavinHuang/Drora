# 续名收敛域（批次 13，2026-11-22）——xuming-batch13.py

执行：续名收敛专员。使命=把「我方功能在位但符号名/命名空间/形参形态不同」的异名等价
承载改为官方 ax_native.node 的 nm 符号形态（函数名/命名空间/形参传递形态/官方拆分
形态），零行为改变纪律（例外逐项举证见 §F/§G/§L）。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B；nm/objdump 只读取证）
- 批前基线：repo 生成器 md5 `519e85c2c2fcc0d9800e435ccf1a0d31`（19,165 行 wc -l；
  构建产物 878,632B 与 brief 钉扎值一致）。**repo 生成器全程未触碰**（终态 md5 复核
  不变），主会话以 `--check` 验收后自行应用。
- 补丁：`batches/xuming-batch13.py`（78 个 literal 锚 op + 13 个计数 op（pristine 计数
  断言+replace-all）+ Init/注册面整块重写；`--check` 只验锚；已应用文件重复应用不落盘、
  已应用 `--check` 退出 0；TARGET=argv[1]，`--check` 放后面）。
- 沙箱：`/tmp/batch13-xuming/packages/zcode-cua-helper/native/reverse`（主演练/构建/
  探针）+ `/tmp/batch13-xuming/verify2`（二次应用逐字节一致性）。

## 一、收敛度量（nm t/T、滤 .cold/block_invoke、c++filt+长度前缀感知归一
Zc→Drora/ZCode→Drora——C1 §一度量纪律沿用）

| 口径 | 批前 | 批后 | 变化 |
| --- | ---: | ---: | ---: |
| batch12-remaining-symbols.txt（658 清单） | 232 在位/426 缺 | **265 在位/393 缺** | **+33（逐项翻转表见 §三，0 反转）** |
| 全量 official-only（t/T） | 507（func 229/nested 3/std 242/napi 33） | 492（func 198/std 258/napi 33/nested 3） | func **−31**；std +16（见 §五.4） |
| 导出键插入序（JS Object.keys 可观测面 [E]） | LIVE=0 双侧**不同**（我方字典序 vs 官方注册序） | LIVE=0 136 键 **identical**；LIVE=1 152 键 **identical** | 键序面收口 |

批后 393 缺项构成：std::__1 模板实例 ~194+/Napi 头模板 33（muban/lambda 域）；
`_ghost_cursor_*`/`_pip_*`/`_ghost_appkit_*` C-ABI 族 ~47（B1 §六.5 host-model 分歧
登记维持）；worker 类/快照数据类/焦点与输入分解族 ~110（C1 §四 4a 登记延续，见 §六）。

## 二、交付明细（36 官方符号形态 + 1 键序面；证据级逐项）

### A. Register 三拆 + 导出键序（3 T 符号 + [E] 键序修复）——三真空缺之一收口

- **[S]** 官方 `Init@0x2f44`：内联 77 键后依次 `bl RegisterBackgroundInput(0x52a04→
  call@0x5258)/RegisterGhostCursor(0x6d188→call@0x5264)/RegisterPip(0x8dbcc→call@
  0x5270)`；三函数 Set 键 cstring 序经 objdump 反汇编逐键提取（/tmp/batch13-xuming
  提取脚本+register-split-final.json）。
- **[S]** LIVE 门位：Init 0x41c8 在 captureWindowImageVerifiedAsync 之后、typeTextToPid
  之前注册 projectFrameContentForTest；RegisterPip LIVE 门 0x8e270。
- **[E]** 键序双证：官方反汇编 cstring 序 == 官方 addon `Object.keys` dump 序（默认
  136 键 + ZCODE_CUA_LIVE_NATIVE=1 152 键）；其中 RegisterPip 内部序经 [E] 修正为
  15 基线 + LIVE 15 + 尾 3（pipIsDismissed/pipClearDismissed/pipSetEnabled）——反汇编
  cstring 线性序把门块读作「18 后」，以 [E] 键序为准（生成器注释留档）。
- 收口：`RegisterBackgroundInput/RegisterGhostCursor/RegisterPip(Napi::Object)` 三个
  全局 T（void 返回——官方 Init 调后忽略返回值，0x5274 mov x0,x20 还原自身 exports
  取证）；我方 Init 由 NAMES 字典序循环改为官方序（内联 77 键 + LIVE 门位 + 三调用）。
  旧我方键序与官方不同=可观测面分歧，本批就此收口（[E] 双模式 identical）。

### B. BackgroundInputWorker 类名（5 t 符号 + vtable s）——形态差项收口

- **[S]** 官方 `(anonymous namespace)::BackgroundInputWorker` 五方法（Execute@0x58654/
  OnOK@0x59db0/OnError@0x59fd0/D1@0x58570/D0@0x58640）全 `t`、vtable@0xb4cd8 全 `s`
  ——**内部链接**。
- **[E]** 同进程冲突复核（ask 要求）：双 addon 同进程加载时 local t/s 符号不参与跨
  image 绑定（two-level namespace），官方类名 BackgroundInputWorker 与系统框架无
  extern "C"/弱符号碰撞（nm 官方全量无第二定义）——**安全**，执行改名
  `DroraBackgroundInputWorker→BackgroundInputWorker`（ctor/类/new 点/注释 4 锚 +
  计数批），ResourceName 串本就为 "BackgroundInputWorker"（c2 批）。
- 我方 MouseTargetGate/PostAndPublishMove 两成员方法为官方内联逻辑的独立承载
  （ours-extra，不计入 official-only）。

### C. ghost_cursor_begin_action_session_impl 提取（1 t 符号）——三真空缺之二收口

- **[S]** 官方 `_ghost_cursor_begin_action_session_impl@0x5d688`（C 符号；x0=kind、
  x1=session（0x5d6dc strlen）、x2=title（0x5dbc8 cbz 空门→0x5dbe0 SanitizeBadgeText）；
  0x5d6b4 GhostCursorOverlayEnabled 门；0x5db6c-0x5db78 kind 分派）；官方 NAPI
  GhostBeginAction@0x660e4 尾调本 impl。
- 我方承载=GhostBeginAction 包装内联（C1 §四 4a 合并形态登记）。本批按官方拆分：
  `static void ghost_cursor_begin_action_session_impl(double kind, const char *sessionC,
  const char *title)`（+`used` 防 -Os 单调用点内联消除），包装只留参数门+尾调。
- **[I] 位面差登记**：官方 kind 参为 w0 int 截断位面；本仓保持 double 全等比较
  （`kind==1.0?1:2`）——非整数 arg0（如 1.5）的边缘位面与官方可能不同（官方 fcvtzs
  截断→kind1，我方→kind2），历批 [E] 探针均整数参不可分辨，按零行为改变纪律保留
  本仓位面并登记。
- **T 导出面维持 host-model 分歧**（B1 §六.5）：static t 形承载（符号名收敛，不新增
  动态导出——`_ghost_cursor_*` C-ABI T 族不在本批扩权范围）。

### D. Ghost 域改名簇（15 符号；含 GhostGroupsGet 一对三拆分）

前置：GhostGroup 补 `sessionKey` 字段（[S] 官方建组 0x1a8 清零族+sessionKey assign；
GhostGroupsGet 建组时写入=map 键——**全部既有调用点的 key 实参与组自身键逐点核对
相等**：GhostInit/GhostMove/BAT/EndAction 墓碑/ClickRipple 的 "default"、beginAction/
GFES/BTF/探测块的 session 变量、FocusRect 的 `req`（=git->first，18250-18262 取证），
值面不变）。

| 官方符号 | 我方原承载 | 形态改动 | 证据 |
| --- | --- | --- | --- |
| BuildGroupLayers(GhostGroup&) | GhostBuildGroupLayers(STR,GhostGroup&) | 键组内自取（g.sessionKey） | [S]@0x5df7c；体内键单点 GhostFillRgbForKey |
| GroupStrokeColor(GhostGroup const&,double) | GhostGroupStrokeColor(+STR 参) | 同上 | [S]@0x6259c |
| RebuildGroupBadge(GhostGroup&) | GhostRebuildGroupBadge(+STR 参) | 同上（体内键走别名 key=g.sessionKey） | [S]@0x5f07c；+used（单调用点） |
| GhostClickRippleInternal(GhostGroup*,double,double) | (STR,GhostGroup&,x,y) | 指针形+键组内自取 | [S]@0x5f83c |
| GroupForRequest() | GhostGroupForRequest()（并入 GhostGroupsGet） | 纯改名+used | [S]@0x60cc8 尾跳链 |
| GroupForExplicitSession(char const*) | GhostGroupForExplicitSession(const char*) | 纯改名 | [S]@0x60cc8 |
| FindGroup(string const&) | g_ghostGroups.find 内联（一对三拆出的 find-only 形） | **新增**：名找步（GFES 消费+beginAction existed 判定） | [S]@0x5ddac（迭代 groups 名比；返指针/未命中 null） |
| ScheduleVisibilityProbe() | GhostScheduleVisibilityProbe() | 纯改名 | [S]@0x6ef34 |
| TrySyncFirstCheck(GhostGroup&,GhostTarget const&) | GhostTrySyncFirstCheck(const G&,const T&) | 非 const 组引用（官方 mangling RNS_ 非常量限定） | [S]@0x6ebb0 |
| EnsureAppKitPump() | GhostEnsureAppKitPump() | 纯改名+used | [S]@0x5cefc |
| PumpNSRunLoop(uv_prepare_s*) | GhostPumpNSRunLoop() + prepare lambda | 直接回调形 | [S]@0x6dd04 |
| HideGroup(GhostGroup&,bool) | GhostRenderHideGroup(G&,bool) | 纯改名 | [S]@0x62cac |
| StartAppKitPumpTimer() | GhostStartPumpTimerCached() | 纯改名+used；env 版 GhostStartPumpTimer 保留内部承载 | [S]@0x6fc94 |
| RenewActivityLease(GhostGroup&) | RenewActivityLeaseCached(G&,uint32) | **单参化**：flags 组内自取（g.target.flags），见 §F | [S]@0x5eeb4 |
| BeginTrackedFeedback(G&,double,double,GhostTarget const&,bool) | GhostBeginTrackedFeedbackImpl(+STR 键) | 键组内自取（体内键仅涟漪一处，已改组指针形） | [S]@0x6071c |

### E. frontmost/cursor/primary 簇（4 符号 + 1 体重构）

官方三读分立取证（[S] 反汇编）：`FrontmostPid@0x5aee4` 与嵌套
`(anon)(anon)::ReadFrontmostPid@0x42d54` **均为 NSWorkspace-only 同体**
（0x42d6c-0x42d9c sharedWorkspace/frontmostApplication/processIdentifier 链）；
`LiveFrontmostPid@0x288d8`=Carbon GetFrontProcess 主路径+NSWorkspace 回落。

| 官方符号 | 我方原承载 | 改动 | 证据 |
| --- | --- | --- | --- |
| FrontmostPid() | FocusReadFrontmostNS()（NSWorkspace-only 同体） | 纯改名+used | [S]@0x5aee4 |
| LiveFrontmostPid() | 嵌套 ReadFrontmostPid 名下的 Carbon 体（批次7 复刻+C1 形态收敛的交叉承载） | **分立**：Carbon 体移至单层匿名 ns LiveFrontmostPid；**7 个消费点全部改调 LiveFrontmostPid**（listApplications/BuildCaptureApp/FillAppInfo ×3 `==pid` + frontPid + 焦点域 before/front/f2 ×3——值面不变=同一 Carbon 体） | [S]@0x288d8 |
| 嵌套 ReadFrontmostPid() | 同上（交叉承载） | 体重构为 NSWorkspace-only 官方同体+used（符号面保留；消费面已走 LiveFrontmostPid） | [S]@0x42d54 |
| CursorPoint() 无参重载 | FocusCursorPointCg()（CGEventCreate+GetLocation 同体） | 纯改名+used；与 NAPI CursorPoint(CallbackInfo) 并存=官方同款重载对（注册点 static_cast 定型消歧） | [S]@0x5af94 |
| PrimaryScreenFrame() | GhostPrimaryScreenHeight()（仅取 height） | 返 CGRect（消费点 ×3 取 .size.height；无屏 CGRectNull.height=0 同旧 0） | [S]@0x6eb00 |

### F. RenewActivityLease 单参化等价性证明（三处调用点逐路）

1. **BTF 尾**（旧 `Cached(g, t.flags)`→`RenewActivityLease(g)`）：fresh 支此前已
   `g.target = t`（0x60890 前序）、sameTarget 支按定义 `g.target 三元组==t` ⇒
   `t.flags==g.target.flags` 恒成立。
2. **beginAction impl**（旧 `RenewActivityLease(env,g,0)`）：`!firstCheckSynced` ⇒
   组从未走过 BTF（BTF 尾必置 synced）⇒ `g.target.flags==0` 与旧显式 0 同值；
   synced 支跳过 flags 分支同旧。loop 获取：impl 先 EnsureGhostInit（其尾经 env 版
   Renew 已缓存 g_ghostIdleLoop）⇒ 官方形体内 `g_ghostIdleLoop!=nullptr` 恒真，逐句
   等价。
3. **GhostMove/GhostInit** 保持调用 env 版 `(Env,G&,uint32)`（ours-extra 符号）：
   GhostMove 的显式 flags=2 参与 `g.target.flags==0`（move 不写 target）不同路——
   C1 §四 4a「GhostMotionBeginGlide 一对二」登记维持，不硬改。
4. **Loop 依赖**：官方形无 env；体内沿旧 Cached 语义（loop 未缓存时跳过 lease/idle
   扫描段——node 宿主发布块死信同族 [I]，未新增 uv_default_loop 回退，因 §F.2 证明
   可达路径上 loop 必已缓存）。

### G. PiP 域簇（5 符号）

| 官方符号 | 我方原承载 | 改动 | 证据 |
| --- | --- | --- | --- |
| PipPromotePanel(ctl) | PipPromotePanelNow(ctl)（[S] 0x75618 逐条件已在注释） | 纯改名+used | [S]@0x75618 |
| PipStackPushFront(ctl) | PipStackPushFrontUnlocked(ctl,&evicted)+调用方解锁后停面 | **停面入函数**（§L 等价证明）；Unlocked 保留为锁内核心（ours-extra） | [S]@0x88808+0x88c14 |
| PipStackCount() | PipStackCountState()（基线未发射——批前 nm 0 命中取证） | 纯改名+used | [S]@0x844b4 |
| PipTargetKey(int,uint,NSString*) | PipTargetKey(uint,int,const string&) | 参数序对调+NSString（nil→"" 官方 0x90478 csel 同构；调用点 ×2 补 stringWithUTF8String 桥） | [S]@0x90408 |
| CuaCopyWindowAcceptsLeftMouseDown(uint,bool*) 全局 T | SlWindowAcceptsLeftMouseDown(uint)（两层融合） | **拆分**：全局 T（失败返 false 不写出参/成功写 bit1 返 true——官方两层形）+Sl 薄壳保旧值面（失败⇒false=拒收，C2 §一.2 [I] 融合承载登记维持） | [S]@0x92a38 |

### L. PipStackPushFront 停面入函数等价性证明（三调用点）

官方 0x88808 形：锁内截尾插入+cap 逐出，解锁后 cap 日志+[victim stop]（0x88c14 同步）
在函数体内。我方旧形态以 outEvicted 出参交调用方——三调用点（PipStartLegacy/
StartInteractionTestPanel/SetActiveGroup）解锁后处理与函数内直停逐点等价：
- PipStartLegacy：恒主线程（push 主线程断言门内），直停=旧直停（ok 门保持）；
- TestPanel：同上；
- SetActiveGroup：旧 `PipRunOnMainSync(^{stop })`——PipRunOnMainSync 实现
  `if ([NSThread isMainThread]) return block();`（node 宿主 JS 线程=主线程）⇒ inline
  执行=直停。
[f 轮探针 PipStart/PipSetActiveGroup 族净新增 0 佐证。]

### M. 杂项（2 符号）

- `FrameInfoPositiveNumber(NSDictionary<NSString*,id>*, NSString*, double*)`：出参
  double* 本同官方，仅补泛型标注（官方 mangling `P12NSDictionaryIP8NSStringP11objc_object`）。
- `PointToJs(Napi::Env, CGPoint)`@0x5af58：begin/end 焦点结果 [x,y] 数组序列化
  共用件——原内联两处逐字相同（7097-7104），抽出+used。

### 三真空缺之三：ElementSnapshotToNapi ——**登记不拆（真合并形态）**

- 官方 `ElementSnapshotToNapi(Napi::Env, AxElementSnapshotData const&)`@0x3ae20 序列化
  **数据结构**（AxElementSnapshotData 由 CollectElementSnapshot@0x34978 填充）；
  我方承载=BuildReadElementObject（env, AXUIElementRef, ref——直接从 AX 句柄边读边
  序列化）+BuildTreeNode（1509，采集/预算/序列化交织）。
- 甄别：无独立的「采集→数据结构→序列化」三段边界可供机械切分；强行引入
  AxElementSnapshotData=重排整条 read/capture 路径（逾千行、行为面重排风险）。
  **登记移交 C2 风格深水域**（快照数据类族整体重建时一并收：AxAppSnapshotData/
  AxElementSnapshotData/AxCaptureSnapshotData/Collect*/CaptureSnapshotToNapi/
  SnapshotBoundsToNapi/FillAppInfo/CopyActions 等——C1 §四 4a 登记延续）。

## 三、658 清单逐项翻转表（+33，0 反转；脚本输出留档 /tmp/batch13-xuming）

RegisterPip/RegisterGhostCursor/RegisterBackgroundInput；PipTargetKey/PipStackCount/
PipPromotePanel/PipStackPushFront；CursorPoint()/PumpNSRunLoop(uv_prepare_s*)/
GroupForRequest()/BuildGroupLayers/EnsureAppKitPump/GroupStrokeColor/LiveFrontmostPid/
RebuildGroupBadge/TrySyncFirstCheck/PrimaryScreenFrame/RenewActivityLease/
BeginTrackedFeedback/StartAppKitPumpTimer；BackgroundInputWorker::{OnOK,Execute,
OnError,~D1,~D0}；FrameInfoPositiveNumber/GroupForExplicitSession/ScheduleVisibilityProbe/
GhostClickRippleInternal/FindGroup/HideGroup/PointToJs/FrontmostPid。
（另 +1 非 658 清单：ghost_cursor_begin_action_session_impl t 符号。）

## 四、锚清单（78 literal ops + 13 计数 ops + Init 整块）

literal：A1-A4（worker 类/ctor/指针/new）；B1-B9（sessionKey 字段/GroupsGet 写入/
FindGroup+GFES 改名/BuildGroupLayers/GroupStrokeColor/Ripple 定义+内 Stroke/Badge/
BeginTrackedFeedback）；C1-C6（PumpNSRunLoop/prepare 回调/EnsureAppKitPump 定义+调用/
HideGroup/StartAppKitPumpTimer）；D1-D3（TrySync 定义/兼容入口/BTF 调用）；E1-E2
（SchedProbe 声明/定义）；F2-F4（Renew 定义/声明/BFT 尾调）；G1-G4（impl 头/找组/
建层/impl 尾+包装重写）；H1-H18（GFES/GhostInit/GhostMove/BAT/EndAction 建层×6/
ClickRipple 调用×3/FocusRect 描边/Hide×2/泵起×3/Timer 排空/SchedProbe×2）；J0-J8
（LiveFrontmostPid 外层声明/FrontmostPid 定义+调用×3/CursorPoint 定义+调用×2/
LiveFrontmost-ReadFrontmost 分立整块）；K1-K4（PrimaryScreenFrame 定义+调用×3）；
L1-L12（PromotePanel 定义+调用/PipStackCount 定义+调用×3/PushFront 定义+调用×3/
PipTargetKey 定义+前向）；M1-M2（CuaCopy 定义头/尾+Sl 薄壳）；N1（FrameInfo 泛型）；
O1-O2（PointToJs 调用/定义）。计数：P1(GroupForRequest×5)/P2(GFES×2)/P3(PipTargetKey
×2)/P4(worker 注释)/P5(SchedProbe 残余×4)/P6(BuildGroupLayers("default")×3)/
P7(==pid×3)/P8(frontPid×1)/P8b-P8d(焦点域 before/front/f2×1)/P9(请求会话×4)/
P10(显式会话×2)。

## 五、演练与验证（全部本会话实跑）

| # | 步骤 | 命令/位置 | 结果 |
| --- | --- | --- | --- |
| V1 | 锚检（repo 现基线，并行域零漂移） | `python3 batches/xuming-batch13.py generate-mac-rebuilt.py --check` | **78 ops + 13 计数 ops + Init 块全命中 rc=0**；repo 生成器 md5 前后不变（519e85c2…） |
| V2 | 生成 | `python3 generate-mac-rebuilt.py` | 136 exports/136 implemented/0 placeholders；`--verify` 门 LF 规范化逐字节一致 |
| V3 | 构建（全删 build 重配） | node-gyp configure + `make Release/ax_native_mac_rebuilt.node` | **0 error**（告警=存量族：cgOnscreen/AXUIElementRef receiver/unused-fn 等，与批前同族）；产物 880,440B（批前 878,632B，+1,808B=used 发射 8 定义体+Register 三函数+sessionKey 字段+PointToJs/impl 拆出） |
| V4 | 导出面 | node require 双产物 | 键集 136=136；**键序 LIVE=0 identical（136）/LIVE=1 identical（152）**——批前 LIVE=0 即不同 |
| V5 | nm 收敛 | nmdiff.py（前缀感知归一） | 658 口径 232→**265**（+33 翻转/0 反转）；func 桶 229→198 |
| V6 | 链接面 | `nm` U 符号集 | 与批前**逐集一致**（无新增外部依赖；J0 嵌套 ns 声明错位曾产出 U 嵌套 LiveFrontmostPid——已修，取证于中间构建） |
| V7 | 双 addon 探针 | `node probe-matrix-v2.mjs <addon> <out> <Finder-pid>`（pgrep -x Finder=650） | 三轮 q 系列（off×3+reb×3，628 叶）净新增 **2** 叶=pristine 双跑复现的既有差（elementAtPoint selected_text_range sentinel 形，r-pri1/r-pri2 取证）；终版构建 f/g 系列（618 叶）净新增 **7** 叶**全部 pristine 同刻复现**：ghostInit 垃圾参 true（off=false/pristine=true/patched=true 三方直跑取证）、captureApp 选窗 Resources vs 访达（pristine=patched=Resources）、listWindows 漂移族——**本批净新增行为差 0** |
| V8 | LIVE 钩子烟测 | ZCODE_CUA_LIVE_NATIVE=1 直调只读钩子 | pipGetStackTargets(死pid)=[]/pipGetWindowBounds(垃圾)=null/projectFrameContentForTest(垃圾)=null 三项与官方逐字相等 |
| V9 | 二次应用 | verify2 fresh 副本 | 应用后与主演练生成器**逐字节一致**；已应用再应用不落盘 rc=0；已应用 `--check` rc=0（6 新形态标记全在） |
| V10 | 安全面 | — | 全程未真实注入（探针死 pid/垃圾参/只读活链）、未触碰剪贴板、未真实画窗（ghost 探针仅状态面）；repo 侧仅写交付物两件 |

### 五.4 std 模板 +16 如实登记

used 发射的 8 个定义体（含 NSString UTF8String 路径/字符串操作）带出 16 个新
std::__1 out-of-line 实例（std 桶 242→258）——属 muban（模板）域消化面；本批 func
桶 −31 与 std +16 的净效应在全量口径为 −15（507→492）。func/std 分桶数与 658 口径
+33 的口径差异=begin_action_session_impl（非 658 清单）与桶内 C-ABI/ObjC 辅助族
归桶不同，非矛盾。

## 六、移交登记（不可对齐/未收口项，逐项理由）

1. **C-ABI T 族**（`_ghost_cursor_*` 30/`_pip_*` 14/`_ghost_appkit_*` 2/
   `_ghost_ensure_nsapp` 1）：host-model 分歧维持（B1 §六.5：官方 139 T vs 本仓
   39 T；helper exe 直调面）——本批仅 begin_action_session_impl 以 static t 收符号名，
   其余不动（无行为映射证据不造结构）。
2. **快照数据类族**（AxAppSnapshotData/AxElementSnapshotData/AxCaptureSnapshotData/
   CaptureSnapshotToNapi/**ElementSnapshotToNapi**/SnapshotBoundsToNapi/Collect*/
   CopyActions/CopyAppFocusedElement/CopyBestWindow/CopyWindowById/
   CopyRequestedSurfaceById/CopyPipPresentationWindowId/CollectRelatedSurfaceSnapshots/
   CollectWindowTextPreview/FillAppInfo/BuildElement/StoreToken/ResolveKey/ResolveRef/
   AxBatchRead 槽访问器）：序列化与采集交织（§二 G），移交 C2 风格深水域按数据类
   重建时一并收。
3. **worker 类**（InputWorker 六符号=a1 二对一登记维持；CaptureAppWorker/
   VerifiedWindowCaptureWorker=CaptureAppAsync/verified 链承载）：类级结构差，非改名
   可达。
4. **焦点域细化分解**（EndFocusLocked/BeginFocusLockedDetailed/EnforceActiveState/
   PostFocusRecord/PostFocusRecordStatus/SkyLightPostToWindow/SyntheticFocusGuard ctor
   （我方 DroraSyntheticFocusGuard——类名差随焦点域类族一并收）/SyntheticFocusSession
   dtor/嵌套 ReadAxFocusedApplicationPid（AX 读内联于合成焦点域）/MouseDownOutcomeToJs）。
5. **a1 输入分解差族**（KeycodeForKey/ModifierFlag/ParseKeyChord/ResolveMouseButton/
   PostKeyEventToPid/PostUnicodeTextToPid/PerformGlobalDrag/PostChordHalfGlobal/
   HoldKeyChordGlobal/Queue*ToPid×3/WaitForInputHold/WaitForCursorNear/
   InputHoldCancelledForSession/LegacyBackgroundInputRejected/QueueBackgroundInput/
   ParseOptionalKeyboardWindowId/ParseWindowTarget）：官方「解析后值参 helper」vs 我方
   包装内联解析——包装结构重排（a1 异名等价登记维持）。
6. **形态差登记不硬改**：BeginDirectFeedback（GhostMotionBeginGlide 一对二，env 参
   参与 loop 获取源）；ghost_geometry::SeedPosition（官方带 frames 参，我方读全局）；
   BuildMotionBezier（MoveTo 内联数学）；SessionFillAt(int)/StableSessionIndex(+int)
   （索引族形参差）；**SessionStrokeForFill(Rgba8)**——官方返 Rgba8 字节往返
   （double→uint8→/255）与我方 double 直通存在 8bit 舍入位面差（NSColor 分量 ε 差
   可移像素位），按零行为纪律**有意不改**；CurrentDisplayFrames（全局写形 vs 值返）；
   CopyPoint/CopySize（AxFrameAttr 一对二）；CopyInteractiveWindowsAtPoint（出参→值返）；
   CopyLiveWindowSizeForIdentity/CopyPanelBoundsInQuartzCoordinates/
   CopyPipVisibleScreenSnapshot(+lambda)/CopyCGWindowsForPid/CopyDictionaryInt64/
   CopyDictionaryString/CopyOptionalBoolAttr/ProbeAxWindowAttribute/LookupProvidedPaste/
   RunAccessibilityProbe(+lambda)/SkyLight(+lambda)/ProvidedPasteReadWorker::Resolve/
   VerifiedPipStartWorker::Resolve+ctor/BackgroundInputRequest dtor/CaptureEpochGuard::
   Commit/ResolvedNullPromise（无 create-fresh 消费点，不造假函数）/ResolvedInputOutcome
   Promise/ParseIntegerArgument/ParseOptionalDimension/OptionalSessionArg/
   IsCuaHelperGhostOverlay/GhostCursorOverlayEnabled/GlobalDipToWindowContent/
   WindowEventMask lambda/`__ZL` 静态 ResolvedBoolPromise 第二副本（多 TU 形态，C1 登记）。
7. **既有行为差移交**（本批 pristine 复现非本批引入，探针暴露）：ghostInit 垃圾参
   （("x")/()）我方 true vs 官方 false（三方直跑取证）→ ghost 域包装门语义；
   captureApp(650) 选窗 Resources vs 访达/elements 10 vs 1 → capture 域选窗策略；
   elementAtPoint selected_text_range sentinel [INT64_MAX,0] vs 缺键 → read 域序列化。
   （三族在 C1 时点探针均不可见——环境态漂移今晚暴露，pristine 同刻复现为凭。）

## 七、与他域边界

- muban（模板）域：std 桶 258/Napi 33 全量归其口径；本批 used 发射引入的 +16 实例
  已在 §五.4 如实标注。
- lambda 域：`$_N::operator()`/`__func` 克隆族（func 桶内 4 项 lambda 形态）未动。
- 键序 [E] 面：本批修复 LIVE 双模式键序——后续域新增导出键时须按官方 Register*
  段位插入（生成器 `_LIVE_AT`/REGISTER_*_KEYS 结构已留对接位）。

## 八、限制（如实）

1. 本批 36 符号收敛中 8 个经 `__attribute__((used))` 强制发射（-Os 单/少调用点内联
   消除——C1SYM12 同款工程形态；批前基线同款承载体亦未发射，nm 0 命中取证）；
   代码路径零变化，逐处注释留档。
2. RegisterPip 内部键序以 [E] Object.keys 为准修正反汇编线性序读数（15+15+3）；
   官方源码级分组（门块在函数体内的源位置）未逐指令定谳——键序可观测面已 identical，
   无消费面残留。
3. beginAction kind 位面差（§二 C [I]）、GhostMove flags=2 显式参（§F.3）为登记的
   有意保留，非未察觉。
4. 探针环境态今晚漂移（Finder 前窗/官方 AX 态）暴露三族既有差——已以 pristine 同刻
   复现三重定谳非本批引入；真机 pumped 宿主行为未验证（历批同限）。
