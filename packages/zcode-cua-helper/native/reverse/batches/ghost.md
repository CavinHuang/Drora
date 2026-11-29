# ghost 虚拟光标域 —— 官方形态对照清单（批次3，2026-11-20）

取证对象：官方 `~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928 字节）vs 自建 `build/Release/ax_native_mac_rebuilt.node`。
方法：node 直调双 addon 同输入比形态（探针脚本 /tmp/ghost-probe/ghost-probe{,2..10}.mjs 与
ghost-parity.mjs，共 10 轮独立进程探针 + 1 轮 70 点整合序列）；二进制侧 strings/nm/objdump
对 ghost_cursor.o 符号族取证。补丁=本目录 `ghost.py`（15 点锚替换，/tmp/ghost-verify 副本
演练：打补丁→重生成→重编译→全量对照通过后定稿）。

## 0. 二进制符号取证（[S]/符号层）

- 源文件路径串：`.../src/native/ghost_cursor.o`（官方 build 路径 `z-code/packages/zcode-cua`）。
- NAPI 面 21 个 ghost 导出 + 注册器 `RegisterGhostCursor(Napi::Object)`。
- 渲染基建符号：`EnsureGhostInit` / `HideGhostPointer` / `MoveGhostTo` / `GhostClickRippleInternal`
  / `BuildGroupLayers` / `GroupFxLayer` / `ApplyGroupAlpha` / `RebuildGroupBadge` /
  `UpdateGroupLayout` / `AttachGroupToScreen` / `HideGroup(GhostGroup&,bool)` /
  `GhostVisibilityProbe`（异步遮蔽探测）/ `BeginGroupIdleFade` / `RenewActivityLease`。
- 目标绑定：`OptionalGhostTargetPid(info,i)` / `OptionalGhostTargetWindowId(info,i)`、
  `PublishGhostMove(ForTarget)` / `PublishGhostClick(ForTarget)`（5d 输入域联动）。
- C shim 面（strings，`_ghost_*`）：`ghost_cursor_begin_action(_session)(_session3)(_session_impl)`、
  `_move_to(_target)(_current_target)(_target_session)`、`_click_ripple(_target)(_target_session)`、
  `_show_focus_rect`、`_hide`、`_is_ready`、`_get_position`、`_set_capture`、`_set_enabled`、
  `_set_multi_session_enabled`、`_set_request_session`、`_remove_session`、`_session_turn_ended`、
  `_update_badge`、`_window_id`、`_ghost_ensure_nsapp`、`_ghost_appkit_pump_acquire/release`。
- Electron 主程序 strings：生产调用面=`ghostSetEnabled/SetCapture/SetControllerStatus(null)/
  SetMultiCursorEnabled/ghostHide/ghostState/ghostSessionTurnEnd/ghostRemoveSession/
  beginActionWithTitle(0,session,title)/setRequestSession(session|null)`，argv 门
  `--ghost-cursor-overlay` / `--ghost-cursor-capture`；**无任何 JS 直调 ghostShow/
  ghostMove/ghostMoveTarget/ghostRenderPng**（视觉由输入域经 PublishGhostMoveForTarget 内部驱动）。
- `GhostMoveTarget` 反汇编（0x63888）：要求 Length≥4、args[0..3] 逐一 napi_number，
  类型不符返回 false（不抛 TypeError）。

## 1. 状态机总模型（全部 [E] 实测）

**EnsureInit（官方 EnsureGhostInit）**：幂等一次性。效果=ready:true、ignoresMouseEvents:true
（false→true 翻转）、gen +1（唯一加 gen 处）、默认组建立（multi:false、shown:false、idle:0、
**occl:1**、fb:0、placed/animating:false、scr:-1、badge:""、fill #1F8CFF、x/y null）、
windowFrames=真实屏幕帧（本机 `[[0,0,1512,982]]`）+windowFrame=首帧。

触发面实测：`ghostInit`（含垃圾参）、`ghostMove`、`ghostClickRipple`、`ghostMoveTarget`（成功时）、
`ghostShowFocusRect`（4 数字）、`ghostSetControllerStatus`（string|null）、`ghostBeginAction`
（enabled+string arg1）、`ghostEndAction`（string 且会话缺席）。
**不触发**：`ghostBeginActionWithTitle`（fresh 后 ready:false/gen:1/frames:0）、`ghostShow`、
`ghostSetRequestSession`、`ghostSessionTurnEnd`、`ghostRemoveSession`、`ghostSetCapture`、
`ghostSetEnabled`（fresh setEnabled(true) 全零状态，专项探针证）。

**顶层锚定**：ghostState 顶层 shown/idleAlpha/occlusionAlpha/feedbackAlpha/x/y = **default 组**
的值（非跨组聚合；beginEn 实测：会话组 shown:true 而顶层 shown:false、idle:0/occl:1/fb:0）。
无 default 组（pre-init）时全零/null。sessionCount=groups.size()（含 default）。

**windowOrderedIn**：move/ripple 成功→true；hide→false；beginAction(enabled) 仅在本次触发
EnsureInit 时→true（fresh beginEn true；已 init 的隐藏态 begin 保持 false；setEnabled 不置位）。

**首放 seed 几何**：ghostMove/ghostMoveTarget 首次放置（组无 x/y）时 x/y=target-(140,140)
（四证：move(300,300)→(160,160)、move(1000,800)→(860,660)、moveTarget(400,400,…)→(260,260)、
init 后首 move(500,500)→(360,360)）；越界钳制 frame±2（move(-50,-50)→(2,2)）。既有组再
move/moveTarget 保留旧 x/y（官方滑翔中即时读数=旧位）。screenIdx=点所在屏索引（单屏恒 0）。

## 2. 逐函数对照（垃圾参/真读形态 → 实现状态）

| 函数 | 官方形态（实测） | 批次3 实现状态 |
| --- | --- | --- |
| ghostInit | 恒 true（含 "x"）；EnsureInit 转移；幂等（二次 init 零变化） | ✅ E4：EnsureInit+true |
| ghostShow | 探针环境全形态 **false 零副作用**（fresh/inited/shown/moveTarget 预备/enabled 五态；headless node 无 NSApp 激活） | ✅ E5：保持 false（原实现即对，补注释） |
| ghostHide | 恒 true（含 "x"/fresh）；全部组 shown/三 alpha→0（含会话组）、ordered→false；placed/animating/x/y/scr/ripples/组保留 | ✅ E6：全组隐藏+ordered |
| ghostMove | 两数字→true（含负坐标）；("x")/单参→false；显形态（§1）+ordered；gen 仅首帧 EnsureInit +1 | ✅ E7 |
| ghostMoveTarget | ≥4 参全数字；**arg2 整数≥1**（0/-1/1.5→false；1/2/3/100→true——早前批次「screenIdx≥0」勘误：官方 0 反而 false）；**arg3 ≥0**（-1→false）；成功=EnsureInit+placed/animating:true、shown:false、idle:1/occl:0/fb:0、scr、首放 seed；既有组 gen 不变；(400,400,0,705) 真实 pid 亦 false | ✅ E8 |
| ghostClickRipple | 两数字→true；显形态同 move；**ripples 计数 +1**（仅成功调用；单参/垃圾→false 不计数） | ✅ E12 |
| ghostRenderPng | 探针环境恒 false：garbage/无参/(100,100)/(-1,-1)/坏 Buffer/**1x1 PNG**/2x2/16x16/100x100/1512x982/1511x982/1512x981/3000x2000 × (pre-init/初始化后/shown/capture on/off/enabled) 全 false，无 Buffer 返回 | ✅ 保持 false（形态对齐；见限制清单） |
| ghostSetCapture | bool→true（true/false 均）；"x"→false；无状态副作用（fresh 全零） | ✅ 原实现保留 |
| ghostSetControllerStatus | string\|null→true（null:""、非空均 true）；bool/缺参→false；非空串→controllerActive=true；null/""→清除 false（ctl("x")→true 再 ctl("")→false）；**不触碰任何组**（已显组原样——早前批次「重置 default 组」勘误）；fresh 时 EnsureInit | ✅ E14 |
| ghostSetEnabled | bool→true；fresh setEnabled(true) 零状态（不 init 不 ordered）；只作 beginAction 门控 | ✅ 原实现保留（门控在 E9 消费） |
| ghostSetMultiCursorEnabled | bool→true；无状态副作用 | ✅ 原实现保留 |
| ghostSetRequestSession | **string\|null→true**（生产 finally 链传 null——r2 实测 true）；其他→false；零状态副作用 | ✅ E15：补 null 接受 |
| ghostSessionTurnEnd | string→true；组在场→该组 shown/idle/occl/fb→0（badge/fill/placed 保留）；缺席→true 无创建（fresh 全零） | ✅ 原实现保留（对照复验通过） |
| ghostRemoveSession | string→true；非 default 组移除；default 不可移除；缺席→true | ✅ 原实现保留 |
| ghostShowFocusRect | 4 数字→true（3 参/含非数字→false）；组在场→纯 no-op（两批实测零变化）；组缺席→EnsureInit 建默认组（occl=1+gen+1，与早前批次「创建+gen+1」同形归一） | ✅ E13 |
| ghostState | 23 键；pre-init 全零基线（gen:1/sess:0/frames:[]/groups:{}）与批次3 前一致；ready/ignoresMouseEvents/ripples/x/y/windowFrames/windowFrame/windowOrderedIn/顶层锚定见 §1 | ✅ E3 |
| ghostBeginAction | ≥2 参且 arg0 数字、arg1 字符串**或数字**→true（("s")/("a","b")→false；(0,5)/(1,2,3)→true 多余忽略）；**组仅在 enabled 且 arg1 为字符串时创建**（数字 arg1 零副作用——parity 勘误）；未 enabled 零副作用（r7/r8/r10 三态门控）；组形态：multi:true、shown:true、idle/occl/fb:1、placed/animating:false、scr:-1、badge:""、会话色；ghost 隐藏时同样 shown:true（r8 b0 e3） | ✅ E9 |
| ghostBeginActionWithTitle | ≥3 参（arg0 数字/arg1,2 字符串；(0,"sH2","T",9)→true 多余忽略；(0,"sH")→false）；**不触发 EnsureInit**；建组无 enabled 门控；组形态：multi:true、shown:false、idle:0、**occl:1**（即时读三证 r3/r6/r10；官方异步遮蔽探测可翻 0——早前批次「取多数 0」勘误为 1）、fb:0、badge=title、会话色；gen 不变 | ✅ E10 |
| ghostEndAction | 无校验恒 true（()→true）；string 且会话缺席→EnsureInit+建墓碑组（shown:false、idle:0、occl:1、fb:0、badge:""、会话色；r6 nope/sessC、r7 s1、r10 sW）；会话在场→纯 no-op（r7 b3） | ✅ E11 |
| ghostMotionSelftest | 确定性纯数学输出；批次3 前已逐字复刻 | ✅ 未动（对照 JSON 长度 1347 双侧一致） |
| ghostGeometrySelftest | 同上（207） | ✅ 未动 |
| ghostPaletteSelftest | 同上（901）；palette 44 键=hex 11+rgb 33 单一出处 data/ghost-shared-constants.json | ✅ 未动 |

## 3. StableSessionIndex 规则层（[E] 2026-11-20 扩充，52 键官方实测全对）

| 规则 | 证据键→idx |
| --- | --- |
| 空/"default"→0 | — |
| 单字母 a-z **与 A-Z 同序**（(lower-'a')%11） | 'b'→1、'y'→2、'A'→0、'D'→3、'Q'→5、'Z'→3 |
| 纯数字 n≥1→(n-1)%11；n=0 落覆盖表 | "1"→0、"7"→6、"11"→10、"100"→0、"0"→7（表） |
| 实测覆盖表（22 键，data 单一出处） | 'aa'→10、'agent'→8、'sess_0d8f…'→4 等 |
| 尾段（分隔符族 **- _ .**）纯数 n≥1→(n-1)%11 | agent-2→1、agent-0→7（n<1 落兜底）、s_1→0、"-5"→4、会话-4→3、s--2→1 |
| 尾段单字母（大小写同序）→序号 | s-a→0、q-a→0、a-q→5、x-Q→5、S-a→0、2-b→1、9-x→1、sess-E→4、s.a→0 |
| fnv1a 兜底（offsetBasis 2166136261 / prime 16777619） | z2→9、sub-3→2、x-9→8、e1→0、e3→2、s1→4、sessA→8、sessB→7、sessC→6、sessD→2、nope→7、AA→8、会话一→2、s_ab→9、s-1a→1、s-b2→5、"s a"→4 等 30+ 键逐一相符 |

fnv 兜底由此前 [I] 升 [E]（30+ 新键实测零错）；空格不是分隔符（"s a"→fnv 4）。

## 4. 验收记录（/tmp/ghost-verify 演练，2026-11-20）

| 检查 | 命令（摘要） | 结果 |
| --- | --- | --- |
| 补丁锚命中 | `python3 batches/ghost.py /tmp/ghost-final/generate-mac-rebuilt.py`（显式目标参数，仓库本体零触碰复核 GhostEnsureInit count=0） | 15 点全命中，退出 0；重复执行=锚缺失非零退出 |
| 重生成 | `python3 generate-mac-rebuilt.py` | 136 exports/136 implemented/0 placeholders |
| 重编译 | node-gyp configure+build（ax_native_mac_rebuilt） | 成功；仅 3 条既有无关警告（NotImplemented/IsArgStringNonEmpty/CgFlipBounds unused，批次3 前已存在） |
| 整合序列 70 点 | `node ghost-parity.mjs <官方> <自建>` | **eq=70 FAIL=0**（含即时 x/y 全等） |
| noUI/show 两相 | ghost-probe.mjs 双侧 diff | **零差异** |
| fresh 路径 11 段 | ghost-probe10.mjs 双侧 | 逐段全等 |
| 门控+调色板 | ghost-probe8/9.mjs 双侧（38+22 键） | **零差异** |
| 压力循环 | 5× move/ripple/hide + move + 三自检 | 双侧摘要全等（gen:2/sess:1/ripples:5/x:2,y:60；自检 JSON 长度 1347/207/901） |
| 动画时域 | ghost-probe2.mjs 双侧 | 仅 x/y 收敛差异（见下） |

## 5. 限制清单（如实）

1. **无滑翔动画引擎**：官方 ghostMove/moveTarget 后 x/y 由 ghost_motion（CubicBezier+
   120Hz pump 线程）连续插值（move(1000,800)：即读 860,660 → 300ms 955.35 → 1200ms 1000,800
   精确到达，二次 move 从当前位再滑）。自建为静态放置：即时读数与官方逐点相等（含 snap
   target-140 与钳制），**wall-clock >单次滑翔时长后的读数**官方收敛至目标而自建保持 snap
   旧值（ghost-probe2 对照 5 处 x/y 差异全部属此类）。复刻需反汇编 BuildMotionBezier 控制
   点数学并起渲染线程，超出本批次「参数校验与返回结构层」边界。
2. **真开窗渲染不可观测**：官方 ghostShow 在 headless node 全形态 false；渲染路径仅能经
   ghostState 的 windowOrderedIn/frames 侧面观测。自建**不创建真实 NSWindow/不画像素**，
   windowFrames 用 CGDisplayBounds 取真实屏幕帧（主屏实测与官方逐值相等；多显示器坐标
   翻转语义未取证——单屏环境）。ghostRenderPng 官方恒 false（13 种尺寸×5 种状态），
   Buffer 合成路径在探针环境不可达，自建对齐 false 而未实现合成。
3. **会话组 screenIdx 方差**：beginAction 建组 scr 官方在 -1（r2）与 0（专项探针）间波动
   （GhostVisibilityProbe 异步 TrySyncFirstCheck）；自建固定 -1（取 r2 证据）。
4. **bat 组 occlusionAlpha 波动**：官方即时读 1（r3/r6/r10 三证），异步遮蔽探测可翻 0
   （早前批次见过 0）；自建固定 1。ghostMoveTarget 对**已显组**的 idle/occl/fb 赋值无官方
   洞察（该组合形态未探到），按 fresh 路径形态赋值。
5. gen 语义按「EnsureInit 一次性 +1」模型实现；官方 displayGeneration 在真实显示器热插拔
   时的再递增未取证（探针环境不可复现）。
