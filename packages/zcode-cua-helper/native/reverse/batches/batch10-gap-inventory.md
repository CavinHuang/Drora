# 批次 10 差距清单：自建 ax_native vs 官方 3.19.1（2026-11-21 主会话盘点）

对齐基准换轨说明：官方 App 已升 3.19.1（内携 Helper 种子
`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app`）。
**官方 3.18.2→3.19.1 的 ax_native.node 符号表与 strings 零差分**（同 1,088,928B、
面 136 导出不变）——本仓 3.18.2 世代对齐成果直接继承，无需返工。

## 一、当前对齐终态（批次 1-9 战果，起点复核全绿）

| 维度 | 状态 |
| --- | --- |
| 导出面 | 136/136（官方=我方=预期清单，三方零漂移） |
| ObjC 方法级 | 官方 135 方法全数在位（归一 Zc→Drora 后官方独有仅 1 项=.cxx_destruct 编译形态；我方多 48 个分解方法=形态差） |
| 选择器/导入面(U) | 双侧零差分 |
| 行为对照 | probe-matrix 同刻同靶 diff=0（批次 7 终态） |
| E2E 交互 | 26/26 SAME（键盘 22+鼠标/AX 4，批次 9 附记 8） |
| 生成器 | 15,215 行，--verify 绿，产物 786,296B（sha79 296559） |

## 二、剩余差距总量（节区级核算，官方−我方）

文件级：1,088,928 − 786,296 = **302,632B**；节区官方侧净大 230,541B
（余 ~72KB 在段头/linkedit/签名区）。

| 节区 | 差距(B) | 性质 |
| --- | --- | --- |
| \_\_TEXT,\_\_text | **194,560** | 真未复刻代码路径 + 编译形态（lambda 克隆/.cold/EH） |
| \_\_TEXT,\_\_gcc_except_tab | 19,048 | EH 表，随未复刻域走 |
| \_\_TEXT,\_\_unwind_info | 2,424 | 同上 |
| \_\_TEXT,\_\_objc_methname | 2,693 | 协议描述符引用的选择器名（NSWindowDelegate 全家桶等） |
| \_\_TEXT,\_\_objc_methtype | 1,312 | 协议方法类型编码 |
| \_\_TEXT,\_\_cstring | 3,275 | 诊断串/错误码/ivar 名（真缺口指纹） |
| \_\_DATA\_CONST,\_\_cfstring | 1,472 | CFString 常量（诊断串的落点） |
| \_\_DATA\_CONST,\_\_const | 1,296 | C++ 静态数据 |
| \_\_DATA,\_\_objc_const | 2,128 | 协议描述符+方法元数据 |
| \_\_DATA,\_\_objc_selrefs | 272 | 选择器引用 |
| \_\_DATA,\_\_objc_ivar/\_\_bss 等 | ~1,000 | ivar 元数据/全局状态 |
| \_\_DATA\_CONST,\_\_objc_intobj/doubleobj/array* | 256 | ObjC 字面量常量表 |
| \_\_DATA\_CONST,\_\_objc_protolist | 24 | 官方 5 协议 vs 我方 2（NSWindowDelegate/SCStreamDelegate/SCStreamOutput 未声明） |

代码单元计数：官方比我方多 **~195 个命名 C++ 函数 + 44 个 block_invoke lambda**
（官方 t/T 全局 1002/我方 723；注意我方命名体系不同，comm 高估单测缺失——
677 个「官方独有符号」清单存 `batch10-official-only-symbols.txt`，其中大量为
等价函数异名，需逐域甄别）。

## 三、能力缺口域清单（按域派工）

关键词聚类（677 符号）：输入注入 141 / PiP 68 / 图像编码 66 / Ghost 63 /
AX 57 / Worker 系 42（多为 .cold 克隆）/ 合成焦点 23 / 身份签名 8。

### A1 输入注入引擎剩余路径（~141 符号，最大域）
- AsyncWorker 类：`(anonymous namespace)::InputWorker`（Execute/OnOK/OnError/析构）
- 队列族：QueueHoldKeyToPid / QueuePressKeyToPid / QueueTypeTextToPid（含 .cold×3）
- 等待原语：WaitForInputHold / WaitForCursorNear
- 注入原语：PostKeyEventToPid / PostKeyEventGlobal / PerformGlobalDrag
- 解析族：ResolveMouseButton / ParseModifierFlags / ModifierFlag(s) / KeycodeForKey / ParseKeyChord
- 诊断指纹：`down UNCLAIMED-PRESS REJECTED despite criteria point=%.0f,%.0f`、
  `dragToPid: button must be 'left', 'right', or 'middle'`、错误码
  input_expired/event_source_unavailable/post_dispatch_invariant_changed/async_required
- 行为残留：批次 9 复核 P19（hold dur0）坐实未修

### A2 PiP 面板栈管理+交互监视（~68 符号+51 ivar+12 守卫）
- 面板栈：PipTargetKey / PipStackRemove / PipStackPushFront / PipStackContains /
  PipPromotePanel / PipSchedulePromotePanel / PipStackPromoteImmediately /
  PipStackSetPublishedBounds（我方已有 1 处）/ PipGroupIsActive / PipStopAllPanels /
  PipClearTargetDismissalsForGroup / PipFindPanelForVerifiedPresentation
- 事件回调：PipInteractionEventCallback（CGEventTap）
- ivar 状态机：官方 `_interaction*` 60 个 vs 我方 9 个（ownership probe/drain/
  release handoff/synthetic reservation/gesture/tap 全族）
- 诊断指纹：12 条 "must run on main" 守卫串、
  `verified worker complete presentation=%u...`、
  `verified identity invalid; stopping wid=%u pid=%d failures=%d`、
  `verified pip stacked presentation=...`、`legacy capture stalled; stopping wid=%u`、
  `pip_stop_target wid=%u pid=%d stopped=%d`、`pip_set_enabled(off)`、
  `PiP interaction monitor refused while ownership query is unhealthy`
- VerifiedPipStartWorker 类（2 符号）

### A3 图像编码/截图管线（~66 符号）
- EncodeImage / EncodeImageData / EncodedImageData / EncodedImageToNapi /
  InspectPngContent
- ImageIO 直链族（CGImageSourceCreateWithData 等 7 U 符号——注意 U 面已对齐，
  差在真调用路径）、格式串 jpeg/jpg/public.jpeg/public.png/
  net.daringfireball.markdown、统计键族（dominantColorPixelCount 等）
- NSBitmapImageRep→官方路径切换证据：graphicsContextWithBitmapImageRep /
  initWithBitmapDataPlanes 选择器族
- objc_intobj/doubleobj/arrayobj 字面量表（11 色真值表落点，256B）
- `#%02X%02X%02X` 颜色格式化、ApplicationIconWorker 类名

### A4 Ghost 渲染引擎剩余（~63 符号）
- GroupFxLayer / ApplyGroupAlpha / GroupStrokeColor / BuildGroupLayers /
  RebuildGroupBadge / TrySyncFirstCheck / UpdateGroupLayout / RenewActivityLease /
  AttachGroupToScreen / BeginDirectFeedback / PublishGhostMove / GroupForRequest /
  EnsureGhostInit
- ghost_motion 命名空间 13 符号、ghost_geometry 2
- 动画键指纹：glideLong/glideShort/focusFade/keyPulse/completion-badge-fade/
  completion-badge-scale
- 选择器族：bezierPath/moveToPoint:/lineToPoint:/stroke/setLineCapStyle/
  setLineJoinStyle/setShadow*/setKeyTimes/setValues/setTimingFunction/valueWithCATransform3D
- `12345678901234567890123456789012345`（ghost 自检串？）、`333333`（0.3f 编码）

### A5 AX 快照 worker+读域（~57 符号）
- CaptureAppWorker（Execute/OnOK/OnError/析构）、AxAppSnapshotData（+move 语义）、
  CollectAppSnapshot、AxCaptureDiagnosticState、AxCapturePhaseName、
  CaptureEpochGuard::Commit
- 角色串指纹：AXApplication/AXButton/AXFrontmost
- **窗口验证大格式串**（`%s pid=%d requested_window_id=%u cg_window_id=%u ...
  children_error=%d children_count=%ld`）——mainFlag 窗口轮换验证的完整诊断轨迹
- 行为残留：elementAtPoint(400,300) 对 ZCode 自身窗口官方 AXGroup/我方 null
  （批次 8 登记，elements 域甄别）

### A6 合成焦点/SkyLight 私有符号（~23 符号）
- MissingSkyLightSymbols 结构、BeginOutcomeToJs/EndOutcomeToJs、
  EnforceActiveState、FocusGuardRestoreFrontmost（部分在位）、
  ReadAxFocusedApplicationPid、CopyBestWindow/CopyWindowById（带 deadline）
- BeginFocusOutcome/EndFocusOutcome/SyntheticFocusSession 值语义

### A7 元数据/协议面（机械域）
- NSWindowDelegate / SCStreamDelegate / SCStreamOutput 三协议声明
  （protolist 5→2；B24@0:8@"NSWindow"16 等 ~60 条类型编码+windowDid*/Will* 选择器）
- SCStream 委托方法：streamDidBecomeActive/Inactive、
  outputVideoEffectDidStart/StopForStream:、didOutputSampleBuffer:（v40 编码在案）
- 全屏委托族：customWindowsToEnter/ExitFullScreenForWindow:、
  window:startCustomAnimationToEnterFullScreenWithDuration: 等
- windowForSharingRequestFromWindow:（SCK 分享请求）
- 51 个 `_interaction*` ivar 元数据归位（ObjC ivar vs C++ 成员形态）
- `void PipStopAllPanels(const char *)` 断言签名串

### A8 编译形态（批次 8 曾裁定 12 项不追；本批用户令「完整对齐」需重审）
- lambda 克隆差 44（198 vs 154）
- .cold：官方 55 vs 我方 79（我方反多，-Os 分裂策略差，无需补）
- gcc_except_tab +19,048B（-fexceptions 面随 A1-A6 域补齐自然收敛）
- EH personality 4 处 @catch→@finally 配方（批次 7 登记归 pip/pasteboard 域定夺）
- 2 处 QOS=0 新用点补登（批次 8 复核遗留）

### A9 工具修复（非 addon）
- check-ax-native-interface.mjs mac 模式缺 win-only 调用点对称豁免
  （win 模式有 mac 豁免逻辑，反向漏了）→ 当前 verify-mac-alignment 恒 FAIL 假红

## 四、方法论（沿批次 1-9 铁律）

1. **修改只落生成器** `generate-mac-rebuilt.py`（补丁脚本 `batches/<域>.py` 走
   anchor replace + `--check` 防再犯），禁止直编 .mm。
2. **证据四级**：[S] strings 逐字 / [I] 导入表·反汇编推断 / [T] 消费契约 /
   [E] 双 addon 探针实测。还原单位=逐常量、逐拒绝文案、逐阈值、逐 QOS 值。
3. **安全铁律**：不向真实窗口注入（探针只用参数校验/死 pid/垃圾参形态）、
   不碰用户剪贴板、演练前留档、误打补丁逐字节还原自证。
4. **行为对照**：同刻同靶 probe-matrix-v2 双 addon 交替跑；环境噪音三重证伪。
5. sha 基线随批次定版（当前 79 轮 296559…，合入后重定）。
