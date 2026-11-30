# ax_native 行为对齐矩阵 · 差距台账（v2 定稿）

对照对象：官方 `ax_native.node`（3.19.1，1,088,928B，sha befbf878…）vs 我方 `native/ax_native_mac.node`（1,040,952B，sha 4214f8a0…）。
方法：`parity/` 双宿主锁步矩阵（一进程一 addon；差异自动换序复跑 + 双侧自噪音三重证伪；观测面=类型保真返回值 + 受控测试靶 v3.1 自报键盘/鼠标事件日志与 50ms 状态面 + 诱饵实例抓全局注入泄漏）。
运行记录：`/tmp/cua-parity/runs/a-generic`（A 通用）、`/tmp/cua-parity/runs/full-unlocked`（A 保守+R+B v1）、`/tmp/cua-parity/runs/b-v2`（B v2，keylog 修复后）。

## 一、矩阵总量与结论

| 层 | 规模 | 一致 | 稳定差异 | 顺序效应 | 官方侧自噪音 |
|---|---|---|---|---|---|
| A 通用（46 只读导出×456 形态） | 20,976 form | 20,520 | 1 族 | — | — |
| A 保守（89 副作用导出，解锁态） | 3,268 form | 3,268 | 0 | — | — |
| R 真实读链 | 100 例 | 91 | 7 | 2 | 0 |
| B 受控注入 v2 | 220 例 | 144 | 32 | 37 | 23 |

## 二、实锤差距清单（对齐工作项）

### G1 pressKeyToPid 对 return/escape 是残缺序列 【最高优先级】
- `pressKeyToPid(pid,"return"/"escape")`、`pressKeyToPidVerified` 同、后台输入会话内同。
- 官方：keyDown + keyUp 成对（keylog 两条，kc=36/53），ret=`true`，目标被激活。
- 我方：**只发 keyDown、无 keyUp**，ret=`false`。旧悬案「press-return/escape true/false」真相。

### G2 cancelInputHoldsForSession 语义（A 层）
- 空串：官方 `false`，我方 `true`（我方只查 IsString）。
- 同 key 二次调用：官方 `false`（per-key 一次性锁存），我方恒 `true`。

### G3 cancelPendingInputHolds 取消不掉在途 hold
- `holdKeyGlobalAsync("a",1500)` 120ms 后 cancel：官方 ~156ms 内 hold 以 `false` 落定；我方等满 1500ms 以 `true` 落定（取消无效）。

### G4 getWindowId 是恒 null 的桩（R 层 4 例）
- 官方对有效 ref 返回真实 window id；我方恒 `null`（ax_macos.mm:7723-7725 不读参数）。

### G5 activateWindow 带错误 windowId 放行
- `activateWindow(pid, bundle, 999999999)`：官方 `false`（校验拒绝、不动前台）；我方 `true` 且真的把目标激活成前台/键窗。校验方向相反（我方过松）。

### G6 to-pid 注入的「目标激活」语义缺失
- 官方 `pressKeyToPid` 修饰键组合（shift+a/cmd+a/ctrl+a/alt+a/cmd+shift+a/cmd+left/alt+left/cmd+right，三系 ToPid/Verified/Global）注入后目标应用成为 active/key 窗；我方注入后不激活（decoy 保持前台）。
- 事件本身逐字节一致（kc/ch/mods 全同）——纯激活语义差。单键族（a/A/tab/delete/home/end/方向键）呈顺序效应（激活竞争环境噪音），归并此根因待复验。

### G7 dragAsync 宿主形态语义 【方向勘误：wenben24 专员矛盾上报成立】
- ~~初版台账（我方 292ms 零事件 vs 官方 4s 真拖）方向写反~~。b-v2 实录：**官方** 4010ms `pending` + 零事件；**我方** 292ms resolved `true` + 12 事件真拖。
- 官方机制（反汇编+探针定谳）：`PerformGlobalDrag@0x4e59c` 在 down 前 buttonStr=="left" 即 `pip_prepare_synthetic_pointer_down@0x838b4`，非主线程走 `dispatch_sync`(main)（0x94674 符号实证）——node 宿主主线程跑 libuv 不排空主队列 → 官方悬置于 down 之前；有泵宿主（真实 Helper）可正常返回真拖。
- 对齐（wenben24）：消费 buttonStr 走 pip C-ABI 同门 → 矩阵 `B/dragAsync/content` stable→same（双侧 pending 同形）；我方 12 事件真实编舞保留（有泵宿主路径完好，探针实证）。

### G8 captureApp 对「无标准窗口应用」的 window 模型
- Finder 只剩桌面时：官方 `window.bounds`=虚拟桌面 `[0,0,5120,1440]`、顶层元素仅桌面 1 个；我方 bounds=副屏菜单栏 `[2560,0,2560,30]`、菜单栏子项拍平进顶层（10 元素）。旧悬案「1 vs 10」的精确形态。

### G9 typeTextToPid 字符丢失（emoji/引号）
- `typeTextToPid(pid,"emoji 😀")`：官方 text 上屏；我方空。`'quote"d`（含引号）同族。待按 keylog 定位通道差。

### G10 holdKey dur=0 族
- `holdKeyToPidVerified(pid,bundle,"a",0,session)`、`holdKeyGlobal("a",0,session)` stable 差异，待细看（keylog 现已可用）。

## 三、非必改登记

- **顺序效应 37 例**：差异路径几乎全是 `.view.front` + 双 floating 靶键窗归属抖动（环境竞争），换序后 exact。
- **官方侧自噪音 23 例**：`pressFocusDiagnostics`（guardEngaged/frontmostPid/focusSetStatus/pressMs，官方动作后采样毛糙——契约表 notes 互证）、holdKey cancel 族、`clickElementAtPoint` synthetic 截图像素（截图时机差）。我方全 exact——「我方过于稳定」本身是否要对齐待定。
- **listWindows 首拍 warm 时序**（2026-11-26 已定根因并修复，见 §九 G40）：官方首拍 ~1.6s（等 AXChildren 稳定）vs 我方 ~1ms；R/captureApp/decoy、R/sweep/apps 的 order-sensitive（先执行方写 AXManualAccessibility 使后执行方读到更完整的树）。
- `moveToPid` 落点：v1 stable、v2 same——疑似环境（用户操作），撤销登记。

## 四、排除与安全

- `pasteboardBeginProvidedPaste`（写系统剪贴板）不进矩阵。
- 键盘词表无 cmd+c/v/x、f5、系统快捷键；全局注入类导出 A 层电池只测校验面（hostileOnly）。

## 五、批次 24 终验（定版产物 sha 68391788…，2026-11-23）

- A 层保守：3268/3268 form **全 same，0 diff**。
- R 层：100 例 = 99 same + 1 order-sensitive（captureApp/decoy 首拍 warm 时序，环境项）；**0 stable**。
- B 层：220 例 = 144 same + 6 stable + 1 timing + 25 order-sensitive + 44 noisy。
  - 6 个 stable 的差异路径全部仅为 `.view.front`/`subject.state.active`（G6 harness 结构性残差：矩阵的守卫宿主=官方中立观测者侧，官方注入时守卫还原块把 subject 拉前台、我方注入时该块在观测宿主排队不执行；jihuo24 单宿主 probe5 序列已定量复现两侧逐值同）。事件形态/返回值/文本上屏零差。
  - 44 noisy/1 timing：dt 毫秒抖动与官方侧自噪音族（分类器 JSON 转义盲区已修：keylog 内 `\n` 序列化成字面反斜杠致时间归一化失效）。
- **G1–G10 十项实锤差距全部消解**；对照矩阵起点（B v2：13+32 stable）收敛至 6 个 harness 残差。

## 六、批次 25（扩展矩阵 + 代码轴）新差距

### 口径修正（先于差距）
- **真实签名**：接口声明 d.ts 与生成物源码不符——`clickAtPoint(x,y,button,clicks,mods?)`、`scrollAt(x,y,delta,dir)`、`scrollToPid(pid,x,y,delta,dir)`、`drag/dragAsync/dragToPid(…,button,mods?)`、`clickElementAtPoint(x,y,clicks?,wantShot?,format?,expectedOwnerPid?)`；后台窗口输入 Async 族全部先过 `ParseWindowTarget(pid,bundleId,windowId,[x,y,w,h])` 再接各 op 实参；同步 `*ToWindow` 族是恒 false 的 legacy 拒绝；PiP 是位置参数（`pipStart(wid,w,h,group?)` 等）。此前带选项的 B 用例双侧都在同一个校验拒绝上「一致」。
- **矩阵公平性**：重置动作此前由官方观测者侧执行，使官方宿主里挂起一块 SyntheticFocusGuard 还原块而我方宿主没有 → G6 的 6 个 stable 是假差异（改由被测侧自己重置后全降为 timing 类）。
- **分类器**：keylog 内 `\n` 序列化成字面反斜杠使时间归一化失效（已修）。

### G11 两条空指针崩溃路径（链接缺陷）【已修：link25】
`dragToPid` 合法调用、后台会话 mouseUp → SIGSEGV。根因=声明/定义不一致被 `-undefined dynamic_lookup` 静默放行（`PostToPidMouseEventMod` 的 uint64/uint32；`ZCodePostKeyboardEventToWindowImpl` 悬空前向声明）。新增链接门禁 `parity/linkgate.mjs`（内部未定义符号 2 → 0，官方 0）。

### G12 PiP 生命周期【pip25 已合入生成器；显示层复测待解锁】
未开门时官方 `pipStart` false、我方无视 enabled 门；开门后官方真实建面板（层级 3、320×231 @ (2220,481)），我方报 running=true 但名下无任何窗口；显示链回调 `dispatch_async(NULL)` 崩溃；带泵宿主 `pipStart` 死锁。

### G13 Ghost 会话/门/动画族【已修：ghost25；状态机场景复测一致，C 层像素复测待机器空闲】
C 层 stable 11 例：move 落点亚像素偏移（精灵本身逐像素一致）、副屏落点、showFocusRect、enabled 门范围、beginAction(WithTitle)、action-kinds、multi-cursor、request-session、turn-end-remove。`ghostShow` 我方为无条件 false 桩、`ghostSetCapture` 标志无读取点、`GhostCursorOverlayEnabled` 官方读环境变量。

### G14 后台窗口输入管线【已修：bginput25 + bgfix25；锁屏态 40 例 stable 12 → 0】
真实路径首次覆盖即 12 例 stable：后台点击后官方使目标成为 active/key（我方不激活）、scroll 官方 false/我方 true、mouseDown 的 session_busy 门与 delivery_state、beginTwice/endTwice。

### G15 代码轴：138 个同名函数存在缺失调用面【各域处理中；axread 域 37 函数 score 137 → 101（专员报数）】
`parity/codeparity.mjs`（符号表定界 + 噪音过滤的逐函数调用面比对）：官方多出约 2.3 万条指令（≈94KB，与 `__text` 缺口吻合）第一次被逐函数定位——PiP 76 函数、其他 51、AX 读模型 31、Ghost 28、后台输入 3、输入事件 3。按域报告：/tmp/cua-parity/codeparity-*.md。

### G16 未授权态（辅助功能不受信）门【已修：axgate25】
lldb 启动的宿主拿不到信任，用它取证：定向键盘/鼠标族我方未授权时照样返回 true 并真发事件、
截图家族不回 null、`activateWindow` 继续执行、`moveTo` 无门、`probeAccessibilityStatus` 的
`axError` 恒 null。我方用干跑沙箱构建（链接期拦截 `CGEventPost`）+ lldb 无信任宿主复测：
193 形态两侧逐值相同，我方全局投递 0 次。见 `batches/axgate25-batch25.md`。

### G17 键盘包装层结构【已修：kbdwrap25】
我方把 Verified 的门复制在 NAPI 函数里，官方全在 `Queue*ToPid` 包装里按固定顺序。后果：
打字在途时调一次 hold 之后**所有 hold 恒 false**（被拒的 hold 条目留在注册表里）；`pid<1` 与
cancelled / input_busy 先后反了（5 行）；可选窗口号在场且非法不报 invalid_target（10 种形态）；
缺在途 worker 槽门（连发 12 个：官方第 9 个起同步拒绝）；bundle 比对位置与大小写不同。
见 `batches/kbd25-batch25.md`。

### G18 press 带修饰键多发一对修饰键事件【已修：pressmod25】
`pressKeyToPid("cmd+a")` 官方只发 [a↓ cmd][a↑ cmd]，我方多发 [cmd↓]…[cmd↑]。键日志看不见
修饰键事件，B 层把它归成 18 个 `timing`。见 `batches/kbd25-batch25.md` §3.5。

### G19 键码字符逐字节拍缺失【已修：typepace25】
`typeTextToPid("=-+")` 这类逐字符走键码对的文本，官方每个字符之后固定 7.9ms，我方 0ms。

### 口径修正二（随 G17–G19）
- **键日志盲区**：测试靶键日志只记 keyDown/keyUp，修饰键事件（flagsChanged）不入日志，但会
  刷新「上一事件时间戳」。此后矩阵 B 层证据带测试靶 v3.3 的原始事件日志（`e2e-rawlog`）。
- **`timing` 判定不是抖动**：矩阵里 `timing` = 两侧各自确定性（自噪音 exact）、彼此只差 dt。
  锁屏态 B 层的 18 个 timing 全是 G18。之前把它们当噪音汇报是不对的。
- **两步用例照不到重叠语义**：G17 的 hold 残留需要「在途 → 被拒 → 再调」三步才露馅。键盘层
  现有 13 组序列探针（死 pid，不碰窗口），见 `batches/kbd25-batch25.md` §五。

### G21 `displays` 多了一道屏录预检门【已修：displays25】
授权态下两侧一致；无信任宿主（屏录预检 denied）里官方照常返回显示器列表，我方返回空数组。
[S] 官方 `Displays@0x19908` 函数体内没有任何权限门。手工清单（G16 的 193 形态）没有覆盖到它，
是矩阵新增的 `--untrusted` 全量 A 层抓到的。

### 未授权态 A 层全量（`--untrusted`，2026-11-24）
136 导出 25,489 形态：25,032 same + 456（`displays`，G21）+ 1（`screenCaptureProbeWindows`
一次窗口快照的瞬时差，隔离复跑 same）。`promptTrust` / `requestScreenCaptureAccess`（会弹系统
授权框）与 `pasteboardBeginProvidedPaste` 不跑。

### G22 `clickElementAtPoint` 多了一道屏录预检门【已修：scgate25，仅 [S]】
官方 3.19.1 整个二进制里屏录预检只有 `ScreenCaptureStatus` 一个调用方。我方在 `clickElementAtPoint`
里多一道「屏录未授权 → no_element」；官方在辅助功能已授权、屏录未授权时照常 AXPress（只是截图段
拿不到图）。同时补上命中测试的 0.3s 消息超时。该权限组合本机造不出来，没有 [E]。

### G23 `clickAtPoint` / `drag` / `dragAsync` 修饰键解析与实况回落【已修：mods25】
三处官方都用 `ParseModifierFlags@0x4e334`（大小写不敏感、'+' 分段）并在 modifiers 缺席 / 空串时
继承用户实况按住的修饰键。我方 `clickAtPoint` / `drag` 用的是子串搜索的 `ModifierFlags`
（`"Shift"` → 0），`drag` / `dragAsync` 没有实况回落。干跑构建的 flags 对照见
`batches/perm25-batch25.md`；实况回落只有 [S]。

### G20 AX 读模型（代码轴）【已修：axread25；R 层 104 例 = 103 same + 1 order-sensitive】
`/tmp/cua-parity/codeparity-axread.md` 列的 37 个函数逐个对读官方反汇编后的真缺口（专员执行，
全程锁屏，只有静态依据）：

- `listApplications`：`name` / `bundle_id` 为 nil 时官方发 null（我方发空串）；首段只登记不去重。
- `readElement` / `elementAtPoint`：bounds 官方是 int32（我方发 double 原值）；pid 取句柄表；
  `elementAtPoint` 补 `WarmAccessibilityTree`（影响之后 `captureApp` 的首拍等待）。
- `captureApp` 树节点：补 `AXIdentifier` 与 7 个属性名的诊断写点；`CopyStringAttr` 非 CFString 时
  官方返回 false；`default_action` 三源置位；title 回退序改官方序；窗口 title 取 AX 窗口的
  `AXTitle`（我方取 CG 窗口名）。
- `performAction`：参数错是 `illegal_argument`（我方 `invalid_element`）；AXPress 的诊断 + 守卫块
  整体在 press 之前（我方 press 先行、守卫后建）；`msSinceKeyboardEnd` 等三个诊断键改真实读值。
- `setValue` / `selectText`：参数错同上；`selectText` 补范围校验。
- PiP 域的 `CopyInteractiveWindowsAtPoint` 补 Dock / Window Server 剔除门。

合入后 R 层（真实读链）104 例：103 same + 1 order-sensitive（已知的 `captureApp/decoy` 首拍
时序），0 stable。**没有跑的部分**：B 层里 `performAction` / `setValue` / `selectText` /
`setFocused` 这类会短暂激活测试靶的用例（机器有人用时不能跑），而 axread25 恰好改了
`performAction` AXPress 的守卫顺序——解锁态下的这组复测是定版前的必做项。
证据：`batches/axread25-batch25.md`。

### G24 全局合成鼠标状态机（状态字 0xbbe74 / 令牌 0xbbf98）【已修：mousestate25】
B 层 `mouseDownUp/up-without-down` stable 牵出：官方 `mouseDown("left")` CAS 0→1→2 占位，`mouseUp("left")`
仅状态 2 可发（且**不查** AX 信任，非 left 才查信任），`clickAtPoint` / `drag` / `scrollAt` / 空闲 `moveTo`
先 CAS 0→3。我方无状态机，`mouseUp("left")` 恒投递。锁屏态配对探针 27 行返回值 0 差异。

### G25 同一把输入闸【已修：mousestate25】
官方 `InputWorker::Execute`、`TryRunSynchronousInputSequence` 与全局键盘四面的 `try_lock` 是同一地址
0xbbc00；我方拆成两把 mutex。ToPid hold 在途时官方 `drag` / `holdKeyGlobal` / `pressKeyGlobal` → false，
我方照常执行。已并回一把，同一探针覆盖。

### G26 `moveTo` 的事件类型与事件源【已修：mousestate25；事件源状态由 srcstate25 勘正，见 G37】
官方空闲态发 `MouseMoved(5)`（幽灵光标开启时只发幽灵、不发真实事件），左键按住时才发 `LeftMouseDragged(6)`；
六个全局鼠标函数每次自建事件源。我方恒发 type 6 且共享一个源——批次 7 为修 hover 把 type5 改 type6，
真因是事件源的生命周期（共享 vs 每次自建）。~~源状态 HIDSystemState~~ 勘正：官方是
`kCGEventSourceStateCombinedSessionState`（`mov w0,#0x0`），mousestate25 读错成 1，srcstate25 已改回 0。

### G27 `drag` 编舞【已修：mousestate25】
官方每步 18.000000ms（我方 18.044032ms）、首睡 50.000000ms（我方 50.000832ms），10 步走完先
`WaitForCursorNear(to)` 再发 up，尾随 moved 仅在带修饰键时发，带幽灵轨迹与第 6/7 参幽灵目标；
我方常量不等、无等待、尾随 moved 无条件、两个 bool 与目标参全部丢弃。

### G28 PiP 合成指针握手【已修：piphs25；面板活跃路径只有 [S]】
`pip_prepare_synthetic_pointer_down` 官方返回 int64（-1 / 0 / 令牌），我方是 bool。官方
`prepareSyntheticPointerDownAtPoint:` 是「异步采样 + 条件变量等待 ≤150ms」：`state≠2`、准入失败等
返回 -1（我方返回 0），超时停面板（我方无此路径却返回令牌）。主 TU 收到 -1 回滚不发事件，令牌写进事件
userData。无面板时两稿同为 0；面板活跃路径未做运行时对照。

### G29 ToPid 鼠标与滚动族【已修：topidmouse25 + cursor25；事件源状态由 srcstate25 勘正，见 G37】
`mouseDownToPid` / `mouseUpToPid` / `moveToPid`：官方每次自建 CombinedSessionState(0) 源（旧记 HIDSystemState，
勘正见 G37）、OtherMouse 系置
buttonNumber、幽灵光标开启时 `moveToPid` 只移幽灵不投递；我方共享源、不置字段、不吃幽灵。
`scrollToPid` 同样自建源并在投递后同步幽灵（我方多一条不可达的全局 `CGEventPost` 分支）；
`cursorPoint` 官方 `CGEventGetLocation` 直返（我方 AppKit 取位再翻 y）。

### G30 JPEG 截图默认质量【已修：jpegq25】
`clickElementAtPoint` 的 JPEG 截图两份逐段相同、只有量化表不同。官方两处立即数
`0x3FE3333333333333` = 0.6，我方誊成 0.55。ImageIO 扫质量：0.55 的量化表与我方截图逐值相同，
0.6 的与官方逐值相同（[E] 覆盖 clickElementAtPoint；`captureWindowImage` 缺省质量只有 [S]）。

### 登记（本批未改）
- 键盘冷启动并发竞态：`probe-slots typeV` 冷启动首轮官方 6–8 个 `rejected`、我方恒 1 个，预热后等价。
  官方在包装函数里对每个字符预解析键码（300 字符 ≈0.57ms/次），worker 排队时刻天然错开；我方在 worker
  闭包里解析（包装 ≈17µs）。亚毫秒级内部结构差异，不动打字路径。
- C 层 `ghost/move` 族 0.27px 垂直质心差、`hide-after-move` 动画相位：锁屏态幽灵初始化在两侧都失败
  （`ghostInit` → false，`windowFrames: []`），只能等解锁屏取证。
- `ghostMove(NaN,…)` 两侧同样崩溃在 `UpdateGroupLayout`（CALayerInvalidGeometry）。用户裁定（2026-11-25）
  「按官方的来」：保持同崩，不加 NaN 守卫。
- 手势处理器 `handleInteractionEventType:event:` 的 matched 位与手势源记录（官方 +0xfc0）：已由 pipgesture25 整函数还原，见 G31。

### 口径修正三（锁屏态 B 层的两种假差异，2026-11-25）
- **AX 动作类的 stable 是伪差**：锁屏态建不出锚点，两侧都落 harness 自己的 `ref(…,e2e-btn) 不可得`，唯一差别是
  串里的侧别名（`ref(off,…)` / `ref(our,…)`）。锁屏态 B 键盘/AX 子集 111 例的 14 个 stable 全是这一类
  （performAction 5 / setValue 4 / selectText 2 / setFocused 3），真值要等解锁态。
- **`timing` 里有一类是 1ms 量化噪声**：press 的 down→up 之间官方没有 sleep，测试靶原始日志的 dt 落在 0/1ms；
  两侧各自稳定却可能一个 0 一个 1（同一轮里 forwarddelete/tab 官方 1 我方 0，right/space 反过来），且哪几个键
  被标 timing 逐轮不同（上一轮是 shift/return）。判读法：dt 本身 ≤1ms 且两轮集合不同 → 量化噪声；
  dt 是某个常量附近（20ms / 8ms）才是节拍差。

## 七、批次 25 解锁屏终验后的第二批差距（2026-11-25，台账 63 续）

发现方式换了三种：解锁屏按测试靶原始事件日志逐例看 dt（不再只看判级）、把官方二进制全部 sleep /
`CGEventSourceCreate` 调用点的立即数扫成表与我方逐函数对账、lldb 附加到受信任宿主逐字段对账投递事件。

### G31 PiP 手势处理器 `handleInteractionEventType:event:`【已修：pipgesture25】
旧稿 tap 是 ListenOnly、回调恒透传、没有 matched 位与手势源记录。按官方整函数还原（主动 tap、掩码 0x66、
-1/-2 失活排空、双击、交接发布、stop latch 64 位单调计数）。**修前产物在这三条 tap 用例上本就与官方同值**——
还原的价值是结构保真，不是修一个可见缺陷；推荐时写的「ListenOnly 会点穿到底层窗口」与实测不符，已勘正。
中途一版把 up 支收尾两支读反（每做完一次手势就退役监控），被新用例抓到后勘正。见 `batches/pipgesture25-batch25.md`。

### G32 `keyDownGlobal` → `keyUpGlobal` 多 23ms【已修：holdasync25】
`PostChordHalfGlobal` 尾部多一句无证据地址的 20ms；官方 0x51d50 及两个包装无任何 sleep。四轮实测十例同向：
官方 9–15ms、我方 25–36ms → 修后两侧 6–9ms。

### G33 `holdKeyGlobalAsync` 另写了一段序列【已修：holdasync25】
官方闭包 0x516ec-0x51728 只做一件事：尾调 `HoldKeyChordGlobal`（同步异步共用，时长在 worker 按下之后起算）。
我方截止点在入队前取（按住时长被排队延迟吃掉：a/40 官方 44–45ms 我方 34–36ms）、逐修饰键 20ms、缺收尾 20ms。
修后同档，`overlap` / 和弦 hold / 取消两例逐值同。

### G34 `typeTextGlobal` 节拍常量誊错【已修：typepace25b】
官方两处都是 `0x1200 | 0x7a<<16` = 8ms（unicode 块后、tab/enter tap 后）；我方 20ms 且缺 tap 后一处。
实测：块→键码 官方 9–11ms 我方 18–25ms；键码→块 官方 9–10ms 我方 0ms。修后同档。

### G35 `typeTextToPid` 闭包 shift 字符【已修：typepace25b】
官方对 shift 字符发真实 Shift(56) down/up 包住字符，再 6ms + 8ms；我方把 shift 并进字符事件 flags、只睡 8ms。
US 布局下键码字符位图里带 shift 的只有 % 和 *——旧用例都不经过这条分支，补 `%*` / `a%b*c` 两例后逐条相同。

### G36 后台窗口输入点击段【已修：bgclick25】
建事件对循环少建一对（clicks=1 零事件、返回 false；双击/三击各少一击）、多击节拍位置放反（官方
down→1ms→up→末击前 80ms）。矩阵原有 `bg/session-click-*` 用例实参只有 8 个（缺 modifiers），两侧都在
invalid_target 上 false、零事件——点击段此前从没被矩阵跑到。修成 9 参 + 无会话后三例由 stable 变 same。

### G37 事件源状态 15 处【已修：srcstate25】
mousestate25 / topidmouse25 / cursor25 把官方的 CombinedSessionState(0) 读成 HIDSystemState(1)（九处）；
bginput25 把官方的 HIDSystemState(1) 读成 Private(-1)（六处）。状态 -1 的事件窗口服务器不采信其自带时间戳。
测试靶 v3.7 起事件行带 `ss=`，全局鼠标 / 全局键盘 / ToPid 两侧 ss=0、后台窗口输入两侧 ss=1。

### G38 ToPid hold 闭包两处时序【已修：holdpidtail25】
`QueueHoldKeyToPid` 的 perform 闭包没有官方的收尾 20ms（0x4cfdc-0x4cfec，成功/取消两路汇合后无条件睡），
且截止时刻在 down 投递之前算（官方在 down 之后、WaitForInputHold 内取 now，0x4d3a4）。连发探针：
调用总时长稳态 官方 66–70ms、我方修前 41–46ms；每进程首调的目标实测按住时长 官方 40–47ms、我方修前
31–38ms（短于请求值）。修后两者同分布。见 `batches/holdasync25-batch25.md` §六。

### 登记（本批未改）
- PiP 六个自检钩子里三个场景的合成事件，官方设字段 41（源 pid）与 91（指针下窗口），我方未设。只在开启测试钩子
  的自检路径可达。
- 键盘全局族我方共享 `CuaEventSource()`（状态 0），官方 `PostKeyEventGlobal` / `TypeTextGlobal` 每次调用自建同
  状态源。状态一致、生命周期形态不同。
- `publishInteractionMonitorForGeneration:attempt:` 无泵宿主分支用 `usleep(16ms)` 等价承载官方 `dispatch_after`
  16ms（旧注明示的承载方式，非誊错）。

### 口径修正四（2026-11-25）
- **官方锚点版本标签**：批次 25 全程对照的 `/Applications/ZCode.app` 随包 Helper 是 **4.0.0**（buildId
  `pipeline-347905-3bc8a247`，addon sha `cfb4cd98…`，文件时间 11-22 19:38），此前文档标「3.19.1」是沿标。它与
  3.17.2 staging（`b169b8dc…`）的 `__TEXT` / `__DATA` 逐字节相同，差异只有 LC_UUID、`__LINKEDIT` 7 处 4 字节与
  内嵌签名——官方 addon 代码自 3.17.2 起没变，各批反汇编地址通用。
- **判级会把确定性节拍差归进 noisy**：两侧各自有几毫秒抖动时判 noisy，但四轮同向的差不是噪声。判读法：按 dt
  逐例看四轮（first / swapped / selfOff / selfOur），同向且差值是常量级（≥8ms）才算节拍差；G32–G35 都是这样
  找到的，判级里只有 4 个 timing。
- **ToPid / ToWindow 投递也是合成 HID 输入**：会刷新系统 HIDIdleTime。矩阵只给全局注入登记「己方合成输入」时，
  解锁屏 B 层 ToPid 用例跑完第一例就把自己判成「用户在用机器」，连续跳过自动停（b2-rest 首跑）。已改为 37 个
  投输入导出一律登记（`INPUT_METHODS`）。
- **tap 用例仪器五条**：`--pos` 只是请求值（NSWindow 初始化会改写 frame）；PiP 默认位贴屏幕右缘，「面板右缘 +50」
  在屏外；`open -g` 起的底层靶不接首击；底层靶须比面板低一层；落点要做 z 序核验（面板正下方实测是用户自己的
  窗口）。见 `batches/pipgesture25-batch25.md` §四。
- **PiP 面板默认位跟键盘焦点窗所在屏**（`[NSScreen mainScreen]` 的右上角），主屏上有通知中心的全屏隐形覆盖窗，
  z 序核验须认得它（仅当它是通知中心进程唯一在屏窗口且整屏覆盖时剔除）。

### 口径修正五（2026-11-25 晚）
- **矩阵每例新宿主 = 每次都是首次调用**：冷启动成本（代码页换入、首次 XPC、线程池首次使用）会进到每一例的
  测量里，两侧的冷启动成本不同就会表现为「确定性」差。判读法：用同一宿主连发的探针把稳态量出来
  （`/tmp/cua-parity/probe-tp.mjs`，`COUNT=15` 连发、`COUNT=1` 每进程一次），稳态同分布而首调不同 →
  首调效应；稳态也不同 → 真节拍差（G32–G35 是稳态也差，G38 的第二半是首调差）。
- **配对探针的对比要剔除干跑日志行**：我方干跑构建把 `DRYRUN CGEventPost …` 打到输出里，
  `runpair.sh` 逐行对比会错位（probe-mousestate 报「27/71 行、差异 70」，剔除后 27/27 行 0 差异）。
- **手动跑任何会弹窗/注入的用例前，当场再查一次空闲状态**：锁屏态不代表一直锁着。2026-11-25 晚我在用户
  已回来操作（HID 空闲 0 秒）时直接跑了一条 B 层单例，测试靶窗口弹了约 30 秒。解锁屏验证只走带空闲守卫的
  管线（`when-idle4.sh`：解锁且空闲 ≥10 分钟才开跑，逐例再判）。
- **verify:mac 的构建 profile**：runner 的构建步骤须带 `CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`（与
  prepare-cua-helper 的缺省一致）。裸 `build:darwin-app` 产出的是不发布的严格 profile，发射契约 E2E 对它必败
  （helper 日志 `verifyPeer: peer is not signed by an allowed Team`，测试侧 exchange timeout）。已勘正。

### 解锁屏复验记录（定版 18e940d0，2026-11-25 晚 → 11-26，管线 when-idle4 / when-idle6）
- b3-front 146 例：same 80 / timing 10 / noisy 43 / order-sensitive 13，stable 0。10 个 timing 全部 0–6ms 噪声。
- b3-rest 首轮（when-idle4，22:53–23:22）共 203 例：跑完前 150 例（same 107 / timing 5 / noisy 24 /
  order-sensitive 14，stable 0）后用户回到机器，余下 53 例（`bg/` 会话内输入与 end 族、`activate*`、
  `openApplicationInBackground`、`terminate`）按规则跳过并自动停。（2026-11-26 勘正：此前写「跑到 203/256 例」
  是把 203 例的总数当成了已跑数。）
- 首轮 5 个 timing：4 个是 `pressKeyToPid*` 抬键 dt 0/1ms（自跑轮两侧都出现过 1）；1 个是
  `typeTextToPidVerified/_quote_d` 官方 3/1/0/0、我方全 0。24 个 noisy 按 dt 四轮逐例看无同向节拍差。
- b3-rest 第二轮（when-idle5，23:46–00:11）跑到第 92 例时被我手动停（见口径修正六）：same 50 / noisy 20 /
  order-sensitive 15 / timing 7，stable 0。7 个 timing 按测试靶 rlog 的绝对时间戳重建四轮复核：4 个 `pressKeyToPid*`
  抬键 0–1ms、`_quote_d` 0–1ms（重建精度 ±1ms，分辨不了，按首轮同类处理）；`shift_pct_star` 两侧都是 14–15ms
  （白天同值——首轮读到的 4–10ms 压缩值这一轮没有再出现，坐实是那一轮的仪器/系统态现象）；
  `holdKeyToPidVerified/shift/0p12` 两侧都是 120–124ms。hold 族这一轮两侧差值全在 ±2ms 内（首轮
  `cmd/0p15`、`shift/0p12` Verified 上 −4～−5.5ms 的偏移没有复现，判为首调唤醒抖动）。
- b3-tail 首轮（when-idle6，01:06–03:24，余下 53 例加 2 例重叠共 55 例）：same 38 / order-sensitive 2 / blocked 15，
  stable 0。15 例 blocked 是监视器误判（见口径修正六）。
- b3-tail2（when-idle7，04:13–04:16，那 15 例）：same 11 / order-sensitive 3 / noisy 1 / **stable 1**（`bg/session-mouseDownUp`，
  见 §八 G39），监视器误判 0。至此 18e940d0 上 b3-front 146 例、b3-rest 203 例、b3-tail 55 例全部跑过，唯一的稳定
  差异是 G39。
- 5db2f04d（修 G39）解锁屏复验（when-idle8）：b3-rest 全量 203 例 same 144 / noisy 39 / order-sensitive 14 /
  timing 6（全是抬键 dt 0/1ms 量化），stable 0；r3-all 104 例 same 102 / order-sensitive 2，stable 0；
  **c3-all 70 例 same 47 / stable 16 / noisy 7**——显示层第一次在解锁屏上拿到数据，归成 §九 的 G41–G44。
  a3-all、b3-front 未跑（为修 G41–G44 停了管线）。
- 第二轮构建 361cb9d8（修 G40–G44）：未授权态 A 层 25,489 形态全 same、timing 0；`listWindows()` 缺参
  首调 1606ms 与官方同档。C / R / B 层由 when-idle9 排队，结果另记。

### 口径修正六（2026-11-26 凌晨）：「用户在场」守卫被己方投输入屏蔽
- **事故**：用户 00:09 回到机器在前台打字，矩阵还在连跑 ToPid 用例（每例把诱饵窗激活到前台），直到 00:11 我手动停。
  老判据是「HIDIdleTime < 20s 且这 20s 内矩阵自己没投过合成输入」；ToPid 用例每 3–7s 投一次，空闲时钟永远只有
  几秒，「距己方投输入」永远小于 20s，用户回来后判据一直不成立。我之前只知道「定向投递也刷新空闲时钟」并据此放宽
  判据（口径修正四），没有意识到放宽之后 ToPid 连跑时判据就失效了。
- **修复**（`parity-engine.mjs` 的 `foreignIdleReset` / `attributeResetByTap` / `userPresent` / `withInputNote`，
  `parity-matrix.mjs` 的 `startIdleWatch`）：
  - 开测试靶后每秒读一次 HIDIdleTime；两次读数之间时钟被清零、而时间窗归因说不清（调用不在途、不紧邻登记过的
    投输入、也没有未落定的异步调用）→ 问会话事件 tap（`parity-idle-tap.py`，只监听）：这段时间里的事件全部来自
    本矩阵进程 → 己方；有别的进程或硬件（源 pid 0）的事件、或 tap 什么都没看到 → 非本矩阵输入。tap 不可用时退回
    「宿主刚重启的 4 秒内算己方」。
  - 之后每例门口都判：用户在场就先收起测试靶、原地等（每 5s 复判），连续安静满 `--min-idle` 秒后重开测试靶、从
    当前用例继续——不再跳过并从头重排；每一轮复跑之前也判一次（每一轮都会把诱饵窗激活到前台）。
  - 所有经宿主的投输入走 `withInputNote` 登记（在途计数、调用前后记时刻、返回时未落定另记 8s 宽限）：用例调用、
    A 层电池、收尾 `cleanupGlobal`、开跑前的光标准备（后两者原先绕过登记）。后台窗口输入族
    （`…BackgroundWindowInput…`、`clickToWindowAsync` 等）列入投输入方法——它们经 CGEventPostToPid 投递，
    **会话事件 tap 看不到定向投递**，只能靠登记归因。外部进程的投递（python `CGEventPost`、光标回位）用
    `noteSyntheticInput()` 登记。
  - 老判据「空闲 < 20s 且己方 20s 内没投过」里的「己方投输入」把「证实是己方清的时钟」也算上，否则被证实为己方的
    重置仍会触发老判据。
  - 判定都是纯函数，用例 20 个（`parity-idle-watch.test.mjs`）；容差算上了两次 `ioreg` 读的耗时。
- **第二版误判（2026-11-26 夜，b3-tail 首轮）**：只做时间窗归因的第一版又把 15 例判成用户在场（每例后原地等 10
  分钟，55 例跑了 2 小时 18 分）。用只监听的事件 tap 取证：带 `fresh` 的用例（R 层与 B 层全部）每跑一侧就重启一对
  宿主，新宿主第一次处理调用时往事件流发一个空事件（类型 0、事件源状态 1），把空闲时钟清零——官方与我方宿主都发；
  后台输入族的定向投递既不在登记名单里，tap 也看不到。整个取证期间事件流里没有任何硬件或其他进程的事件，8 个空事件
  的时间与进程号同监视器的误判逐条对上。
- **验证**：端到端自检三种——`PARITY_FOREIGN_INPUT_AT=N` 模拟一次非本矩阵输入：收靶 → 等待 → 重开续跑；5 个
  `pressKeyToPid` 用例零误判；5 个后台输入用例（fresh 宿主 + 定向投递）零误判、零 blocked。真实的用户输入没有
  实测过。
- **已知局限**：己方投输入后 2.5s 内（未落定的异步调用 8s 内）的用户输入、以及与本矩阵空事件落在同一秒的用户输入，
  会被算到己方头上（只要用户持续在用，几秒内仍会被抓到）；`spawnSync` 期间监视器不跑。说不清的重置一律按用户处理。
- **顺手修的两处**：被 SIGTERM / SIGINT 结束时走同步收尾（默认动作不触发 exit 事件，此前会留下测试靶窗口、事件 tap
  和 `caffeinate -di`——手动停管线后两个 caffeinate 让屏幕亮了一夜）；上一例是 `launch/*`、`terminate/*` 时测试靶不在
  是预期内的，不占「靶反复死亡」的 3 次额度（b3-tail 首轮最后两例因此被误记 BLOCKED）。

## 八、批次 26：解锁屏复验收尾时发现的差距（2026-11-26，台账 63 续）

### G39 后台窗口输入的会话占用门只覆盖了三个 op（已修，`batches/bgsess26-batch26.py`）

- **现象**：`bg/session-mouseDownUp`（异步 begin 会话内调 `mouseDownToWindowDetailedAsync`）四轮 stable——官方
  `{ok:false, delivery_state:"definitely_unsent", reason:"session_busy"}`，我方修前 `reason:"invalid_target"`。
- **根因**：`QueueBackgroundInput@0x55b88` 的 `sub w8,op,#3; cmn w8,#3; b.hi 跳过` 是无符号范围判断，只让 op1 / op2
  （end 族）跳过；旧稿读成「op ≥ 3」且只给 click / move / scroll 设门，mouseDown（op7）在会话内进了 worker、在目标
  检查上以 `invalid_target` 失败。
- **修复**：门改为 `op ∉ {end, endDetailed}`。op6 / op8 值面不变（两侧本来就是 false），op0 的第二次 begin 从 worker
  内拒绝改为入口拒绝（值面相同）。
- **验证**：新构建 5db2f04d 上 `bg/session-mouseDownUp` same；后台输入族 24 例 same 22 / order-sensitive 1 / noisy 1 /
  stable 0；包测试、verify:mac、lint、typecheck 全过。详见 `batches/bgsess26-batch26.md`。
- **教训**：这条用例此前一直没跑到——先被用户回来跳过，后被监视器误停。余下用例没跑完之前，「stable 0」只对已跑
  的用例成立。

## 九、批次 26 第二轮：参数失败形态与显示层（2026-11-26，台账 63 续）

逐地址证据与修前修后见 `batches/argdisplay26-batch26.md`。

### G40 两个入口多了显式参数守卫（已修，`lwimplicit26`）

- **现象**：`listWindows()` 缺参，官方 1607ms 后才抛 TypeError，我方 0ms。
- **根因**：官方入口没有类型守卫，`napi_get_value_int32` 失败后包住 napi 的隐式异常、带着 pid=0
  **继续执行函数体**（信任检查、warm、1.5s 稳定等待）。node-addon-api 在 `NAPI_DISABLE_CPP_EXCEPTIONS`
  下的 `Int32Value()` 就是这个形态。静态清点（`/tmp/cua-parity/argstyle.py`）：官方 231 个入口里只有
  `ListWindows` 与 `PipEvaluateDoubleClickActivation` 是这种形态，我方两个都加了显式守卫；其余带参入口
  两侧同形。
- **可观测面**：非法调用的耗时与副作用（pid=0 的 warm 键），返回值相同。此前登记在「三、非必改登记」的
  「listWindows 首拍 warm 时序」就是这一条，当时只记了数字没定根因。

### G41 PiP legacy 截帧带进了窗口阴影（已修，`pipframe26`）

官方第四参 0x1 = `kCGWindowImageBoundsIgnoreFraming`，我方写成 `kCGWindowImageNominalResolution`。
面板内容只占 280×202、四周黑边，官方满铺 320×230。C 层 7 例只差面板像素的 stable 全是这一条。

### G42 verified 面板请求宽高被抬到下限（已修，`pipframe26`）

官方 `csel …, gt`（入参 > 0 才取），我方读成 `MAX(w, 360)` / `MAX(h, 240)`：320×230 被抬到 360×240，
面板按源窗口宽高比收敛成 333×240（官方 319×230）。同批把六处 `rint` 改成官方的 `frinta`（`round`）。

### G43 幽灵光标光晕低 2 个图层单位（已修，`ghostglow26`）

光晕层 `setPosition` 官方 (55, 98)（与箭头尖点重合），旧注把常数 0x4058800000000000 誊成 96。此前登记的
「C 层 ghost 0.27px 垂直质心差」就是这一条。取证要点：把渲染图拆成不透明 / 半透明两部分，箭头本体两侧
逐像素相同，差的全在光晕。

### G44 ghostHide 之后位置没有冻结（已修，`ghostpump26`）

停泵判定第二段官方是「moving ‖ settling **且** idle×occl > 0」，我方漏了 alpha 条件：隐藏把 alpha 清零后
我方泵照转，光标继续走到目标点。此前登记的「hide-after-move 相位」就是这一条。

### 口径修正七（2026-11-26）：逐拍运动与固定时刻采样

- 光标滑行是 **56 拍 × 16ms 的定长序列**，两侧每一拍的位置到小数点后 9 位相同（勘正：当时「逐位相同」是拿探针的
  9 位小数输出比的；按双精度位模式逐拍比较，修 G48 之前每个目标有 4–6 拍差 1–8 ulp，见 G48）；拍的时刻两侧各有
  ±1 拍抖动。按固定时刻采样落在动画中段就会差一拍——这是抖动，不是差距。判读法：逐拍密集采样（让出事件循环轮询
  `ghostState`，`/tmp/cua-parity/probe-ghostseq.cjs`），把矩阵读到的位置对到拍序号上。
- 固定时刻采样的用例要等动画走完（≥1.0s）；`beginAction-with-move` 的 900ms 已改成 1000ms。
- 像素差先按「不透明 / 半透明」拆开再下结论：整体质心差 0.27px 背后是箭头本体完全一致。
- 官方 `ghostMove()` 首次调用多 2–5ms（冷成本），没有定位到指令；未登记为差距。


## 十、批次 26 第三、四轮：PiP 视图三处与光标运动数学（2026-11-26，台账 63 续）

逐地址证据、探针数据与修前修后见 `batches/panelview26-batch26.md`。G45–G47 在 `pip_window.mm`，G48 在 `ghost_cursor.mm`。

### G45 关闭按钮视图不是官方的四个方法（已修，`pipclose26`）

官方 `ZcPipCloseButtonView` 只有 `initWithFrame:` / `setHover:` / `drawRect:` / `hitTest:`，ivar 只有 `_hover`：
layer 圆底（`colorWithWhite:0 alpha:0.55`、cornerRadius 11、masksToBounds）加两条白色线 ×（lineWidth 1.8、
圆帽、内缩 8），`hitTest:` 恒 nil。全二进制没有 `setHover:` 调用点，也没有 tracking area / mouseDown /
acceptsFirstResponder 任何选择子。我方多出一整套自建：tracking area 悬停（α 0.75）、target/action、
`mouseDown:`（从未接线）、圆内返回 self 的 `hitTest:`、实心圆加文本 × 的画法。所有带面板截图的 PiP 用例
右上角 22×22 都不同（416 px），就是这一条。

### G46 `setImageScaling:` 的枚举值抄错一位（已修，`pipimage26`）

官方 0x74ec8 `mov w2,#0x1`，SDK 里 1 = `NSImageScaleAxesIndependently`（两轴独立拉伸填满），我方写成
`NSImageScaleProportionallyDown`（= 0）。截帧 NSImage 的尺寸就是 CGImage 像素宽高（0x807b4-0x80824），
所以官方是把截帧铺满内容视图：360×240 面板蓝条宽 114（我方 106、左右各 13pt 透明带）、1920×1080 面板
满铺（我方只画 1200×864）。legacy 的 start-legacy / default-size / zero / tiny / huge 内容差都是这一条。

### G47 PiP 交互发布链留着「无泵宿主」分支（已修，`pippump26`）

旧稿基于 2026-11-20「node 宿主主线程纯 kevent、主队列死信」的采样结论，加了三处等价承载：
`startInteractionMonitor` 挂起登记（等下一次 JS 调用在 `isInteractionReady` 里懒触发）、`publish…` 里的
`[NSApp isRunning]` 门与同步查询加 `usleep(16000)` 递归重试（至多 31 次）、两个 `_pumplessPublish*` ivar。
但泵自批次 13 起已还原（uv_prepare `PumpNSRunLoop` + 16ms `PumpNSRunLoopTimer`），node 宿主的主队列每拍
都会排空。无泵分支反而在帮倒忙：`orderFrontRegardless` 之后窗口还没提交到 WindowServer，同步查询恒失败，
主线程被递归 `usleep` 堵住约 500–650ms（期间没有泵拍，弹入动画卡在首帧），31 次用尽走 fail——面板上屏
了但没发布，要等下一次 JS 调用才补上。官方二进制没有 `isRunning` 选择子，`usleep` 只有 4 处且都不在发布
路径上。

- **实测**（`/tmp/cua-parity/probe-pipgeom.mjs`，宿主设 `ZCODE_CUA_PIP_DEBUG=1`）：

  | | 建板 | 弹入首帧 | 上屏 | 稳定 | `interaction ready` 日志 |
  |---|---:|---:|---:|---:|---|
  | 官方 legacy | 125ms | 208ms | 275ms | 308ms | 280ms |
  | 我方修前 legacy | 119ms | 186ms | **851ms** | 890ms | **没有** |
  | 官方 verified | 210ms | 318ms | 347ms | 411ms | 353ms |
  | 我方修前 verified | 190ms | 318ms | **934ms** | 967ms | **没有** |
  | 我方修后 legacy | 112ms | 177ms | 218ms | 286ms | 223ms |
  | 我方修后 verified | 187ms | 324ms | 351ms | 416ms | 356ms |

- **主线程采样**（`sample`）：官方泵帧只占 4% 样本、从不进 publish；我方修前 23% 样本在
  `PumpNSRunLoopTimer → PumpNSRunLoop → publishInteractionMonitorForGeneration:attempt:` 的十余层递归里。
- **矩阵里的表现**：`start-composite-async` / `start-composite-group` 官方 (x=4781,w=319)、我方 (x=4780,w=321)，
  而随后的截图两侧同为 319 宽。面板宽度本来就会按 319→321→319→321→319 回弹（两侧同序列），矩阵 1200ms
  采样时官方已稳定、我方因为晚 650ms 正在 321 相位。不是取整问题。
- **教训**：标注「等价承载」的宿主适配分支，前提（宿主无泵）被后来的批次推翻后没有回头清理。对齐批次
  收尾时应按「`[E]` 且含宿主判定」把这类分支清一遍。

### G48 光标运动数学的浮点结合序（已修，`ghostmotion26`）

矩阵里偶发「x 末位差 1 ulp」：c26-all 的 `clickRipple`（120ms 采样落第 8 拍：官方 430.4063593052903、我方
…04，y 相同）、glide-sequence 第 7 拍（官方 407.49957568219526、我方 …53）。逐函数对照浮点指令序列
（官方 objdump 地址段 vs 我方符号行段）：

| 函数 | 官方 / 我方浮点指令 | 结论 |
|---|---|---|
| Make、GlideSecondsPerPoint、SnapTo | 4/4、23/23、— | 一致 |
| TangentAt、HeadingAt、SpeedAtFraction | 14/14、26/26、17/17 | 一致（只有 fcsel 寄存器分配不同） |
| BuildMotionBezier | 33/33 | 一致（乘法操作数交换、调度不同） |
| **PointAt** | 15 / 16 | **基函数结合序不同** |
| **SampleAtDistance** | 50 / 48 | 退化分支朝向不同 + 内联 PointAt 同上 |
| **MoveTo** | 62 / 63 | **`fmaxnm` vs `fcmp+fcsel`** |
| Tick | 38 / 35 | 官方多一次冗余下界钳位，数值无影响 |

- 官方 `PointAt@0x70dd8`：b1 = ((o·o)·3)·t（0x70df4 `o*o` → 0x70e08 `*3` → 0x70e0c `*t`），b2 = (t·t)·(o·3)
  （0x70dfc `t*t` → 0x70e10 `o*3` → 0x70e14 相乘）。我方源码 `3 * o * o * t` / `3 * o * t * t` 左结合成
  t·(o·(o·3)) / t·(t·(o·3))。
- 官方 `SampleAtDistance` 退化分支（0x7100c-0x7105c）切向 = (P2−P1)·0 + (P1−P0)·0 + (P3−P2)·3，即
  `HeadingAt(1.0)`；我方写成 `HeadingAt(0)`。
- 官方 `MoveTo@0x71628` 是 `fmaxnm`（`std::fmax`）；我方 `std::max` 编译成 `fcmp+fcsel`，NaN 入参时结果不同。
- **前后对照**（`/tmp/cua-parity/probe-ghostseq17.cjs` 全精度逐拍采样，`cmpseq.py` 按双精度位模式比）：

  | | 与官方不一致的拍数（共 56 拍） |
  |---|---|
  | 修前 d4ce55c8，move 路径，目标 (553,261) / (534,221) / (900,600) | 4 / 5 / 6（差 ±1 ulp，一拍 y 差 8 ulp） |
  | 修前，`ghostClickRipple` 路径 | 4 |
  | 修后 485325d4，move 路径 ×5 个目标 | 0 / 0 / 0 / 0 / 0 |
  | 修后，`ghostClickRipple` 路径 | 0 |

- **教训**：「逐位相同」要用位模式比（JSON 往返的双精度或 `%a`），9 位小数的探针输出分辨不出 ulp 级差异；
  浮点敏感的函数要拿浮点指令序列对照（`fncompare.py`），乘法的**结合序**和 `fma`/`fmaxnm` 的有无才是差异来源，
  操作数交换与寄存器分配不是。

### 口径修正八（2026-11-26）：空闲时钟监视器的同步 `ioreg` 会把回包推迟 ≤30ms

- **现象**：`move-glide-sequence` 的 40 / 120 / 300ms 采样点，官方六次观测恒为第 3 / 7–8 / 18 拍，我方在
  一轮矩阵里四次有三次是第 5 / 10 / 20 拍（差两拍），被判 stable。回看 c26-all（第二轮构建）里
  `hide-after-move` 那条 stable（官方第 35 拍、我方第 36 拍）也是同一个来源。带 tick 时间戳的诊断构建放进同一矩阵、
  以及各种独立驱动（48 轮以上），两侧都是第 3 拍，复现不出来。
- **根因**：监视器（提交 7f2ed164e 加的「用户在场」守卫）每秒在**矩阵进程**里同步跑一次
  `ioreg -c IOHIDSystem`，实测每次 29–32ms。宿主回包落在这段窗口里时 `await ev()` 晚 ≤30ms 才返回，之后
  以回包为起点的采样点整体后移，位置自然「提前」1.5–2 拍。撞不撞只看 `setInterval` 相位，与侧别无关。
- **前后对照**（同一构建 d4ce55c8，`--only 'C/ghost/(move-glide-sequence|hide-after-move)'`）：

  | 监视器读法 | 轮数 | move-glide-sequence | hide-after-move |
  |---|---:|---|---|
  | 同步（`PARITY_IDLE_WATCH_SYNC=1` 复现开关） | 8 | same 6 / order-sensitive 1 / **stable 1** | same 1 / order-sensitive 3 / noisy 1 / **stable 3** |
  | 异步（修后默认） | 6 | same 6 | same 6 |

- **修复**：监视器改 `hidIdleSecAsync()`（`execFile` 回调式，不堵事件循环），解析抽成 `parseHidIdleSec`；
  用例门口的同步读保留（两例之间，不影响计时）。`parity-idle-watch.test.mjs` 加三条（23 条全过）。
- **连带的仪器修正（同日续，终版 C 层第一遍又判出两条 stable 之后）**：
  - **我方自噪音从来没算过**：`c4 = classifyObs(uu.our, uu.our)`——自己跟自己比，恒 exact（日志里「自噪音
    our=exact」从来没变过）。改为 `classifyObs(uu.off, uu.our)`（两个槽都是我方，槽 0 归一化成 off）。
  - **两侧互换取值不算差异**（`crossSideSwap`，`parity-verdict.test.mjs` 5 条）：首跑 off=A/our=B、换序
    off=B/our=A，每个侧自己都产出过两个值 → noisy。背景是 `screencapture` 对解码像素相同（容差内）的面板
    给出两种 PNG 编码（`stack-two-groups` 的 26583B / 26579B），两侧都两种各出现过。
  - **ghost 用例改按拍 / 等停采样**：滑行的拍距随宿主事件循环节奏浮动（空闲宿主里实测开头 ~16.4ms、中段
    ~18ms），按墙钟在动画中段采样必然落在某一拍的边上——`show-after-move-then-hide` 的 600ms（第 34/35 拍：
    官方 34/35/35、我方 35/34/35/34）、`move-glide-sequence` 的 40/120ms、`clickRipple` 的 120ms 都撞过。
    现在统一用 `untilBeat`（轮询到第 n 个不同位置再读）与 `settle / untilSettled`（所有组 animating 为假
    再读）；`hide-after-move` 的对照面只放与触发落在哪一拍无关的事实（冻结位置 == 触发位置、隐藏后 0 次变化、
    可见性标志），因为轮询偶尔会漏掉一拍（12 次观测里出现过一次数到第 13 拍）。`clickRipple` 的第二张渲染
    等涟漪移除块之后再取（原 370ms 处环可能已被移走，官方自己两轮都不一样）。ghost 组 29 例 29 same。
  - 循环都带 3s 上限：第一版 `hide-after-move` 在 typed 证据信封上直接取字段（恒 undefined）写成死循环，
    矩阵被 `timeout` 发了 SIGTERM 也没退（挂了 50 多分钟）。
  - 同步子进程调用超时后一律 `SIGKILL`（`execFileSync` 默认只发 SIGTERM，子进程不理就永远不返回，
    期间 SIGTERM 也排不上——有一次矩阵被停后挂了 50 多分钟）；管线脚本给每套加 `timeout -k 10 5400`。

### 登记（本批未改）

- **面板截图的字节级噪声**：`screencapture -l` 的 PNG 在透明圆角像素上偶有 ≤2 级的 RGB 抖动（解码后
  218 px、最大差 2，像素比较容差 8 内算相同），同一个侧自己前后也会出现（那一轮里官方一次、我方一次）。引擎按归一化后的缓冲 sha 判值差，所以这类用例会落成 order-sensitive（`start-legacy-large`）。
  判级不因此放宽：order-sensitive 不算稳定差异。
- 官方 `ghostMove()` 首次调用比我方多 2–5ms（冷成本），未定位到指令，未登记为差距（同口径修正七）。

### 口径修正九（2026-11-26 下午）：前台层里空闲时钟守卫被己方全局投输入掩护（第三版守卫）

- **事故**：终版管线跑到 B-front 时用户回来打字，矩阵又连跑了几例才被我手停（那一轮 B-front 跑了 45/146 例，
  stable 0）。B-front 每例都由矩阵自己发全局按键（`holdKeyGlobal` 等），空闲时钟每隔几秒就被己方清一次，
  监视器的时间窗归因把这些重置都算给了本矩阵——用户真正的输入被掩护掉。与口径修正六的第一版事故是同一个
  盲区（「己方投输入掩护空闲时钟」），只是当时只补了 ToPid 族。
- **修复**：会话事件 tap 本来就在（只监听），改成直接的证据：事件源 pid 不是本矩阵进程（硬件是 0、远程控制类
  是其自身 pid）就是别人在发事件。`latestForeignTap(events, tapAlive)` 取最近一条非本矩阵事件的时刻，
  `userPresent` 里只要它在门槛秒数之内就算用户在场，不再经过空闲时钟归因。老判据与时间窗归因保留（tap 不可用时
  退回）。`parity-idle-watch.test.mjs` 加三条（26 条全过）。
- **端到端自检**：`PARITY_FOREIGN_TAP_AT=N`（开跑 N 秒后往 tap 事件表里塞一条非本矩阵事件）配 `--min-idle 20`，
  预期日志依次出现「用户在场：已收起测试靶」「用户已离开：重开测试靶」。收尾管线 `/tmp/cua-parity/when-idle12.sh`
  先跑这个自检，过了才开跑 B-front。
- **仍然照不到的**：tap 不可用（没有辅助功能 / 输入监控权限）时，前台层的掩护问题依旧；`call()` 的
  「测试靶不在前台就不发全局事件」即时门是最后一道。真实的「用户在场 + 前台层运行」场景没有拿人实测过，
  只有自检钩子。
- **B 层 `timing` 的读法**：终版 B-rest 7 例全是按键抬起 / 字符事件的 dt 差（官方 0–2ms、我方 0–6ms，
  两轮方向不一，如同例首跑官方 0 / 我方 1、换序官方 2 / 我方 0）——投递延迟的抖动，不是常量级同向的节拍差。

### 口径修正十（2026-11-26 下午）：全局移动后立刻读 `cursorPoint` 是竞态

- **现象**：终版 B-front 146 例判出 1 例 stable——`B/moveTo/frac`（`moveTo(553.5, 261.5)` 后读回）：官方首轮读到
  (605, 1250)、换序轮读到 (553.5, 261.5)，我方四次都是 (553, 261)。
- **根因**：`CGEventPost` 是异步的，宿主进程对光标位置的认识（`CGEventGetLocation(CGEventCreate(NULL))`）要等窗口
  服务器把这次移动、以及此前别的进程做的移动（用例准备阶段的官方 `moveTo`）处理完才刷新。(605, 1250) 是上一例
  `moveTo/hover-pad` 留下的位置，(553, 261) 是准备位，(553.5, 261.5) 才是本例目标。同一侧逐轮在这三个值之间跳：
  同一轮里 `moveTo/content` 官方 1/4 次读到新位置、我方 1/4 次；`hover-pad` 两侧都读到了新位置。`frac` 判成 stable
  只是官方两轮恰好落在不同旧值上、而我方四次都落在准备位——两侧自噪音轮恰好各自一致，判级没看出来。
- **修复**：moveTo 族三例改成轮询到位置落在目标点再记（600ms 内到不了记最后一次读数，真落不到目标点的差异照样
  能看见）。定向复跑（when-idle13）：moveTo 族 3 例 3 same，两侧都落在 (553.5, 261.5)——分数坐标两侧都保留。
  全量重跑仍由 when-idle13 排队。
- **读法**：凡是「投输入后立刻读系统状态」的观测都有这一类竞态；`noisy / order-sensitive` 里混着它。要判稳定差异，
  先让观测面等到稳定（按目标值轮询，而不是定长 sleep）。

### 口径修正十一（2026-11-26 傍晚）：`scrollAt` 首跑偶发的滚轮落点异常与「单侧逐轮自变」判级

- **现象**：moveTo 族改成等落定再读之后，B-front 全量重跑（b29-front）146 例仍判出 1 例 stable——
  `B/scrollAt/down`。四轮观测：

  | | 官方 | 我方 |
  |---|---|---|
  | 首跑 | scroll=0，日志只有一条 `content wheel`，落在旧光标位置 loc=(461,152) | scroll=3，`moved` → `scroll-doc wheel` |
  | 换序 / 自噪音 ×3 | scroll=3，`moved` → `scroll-doc wheel` | 同左 |

  上一轮全量（b28-front）官方首跑也异常：只有 `moved`、滚轮没到。8 次官方观测异常 2 次（都是首跑），我方 0 次。
- **两侧指令序列相同**（官方 0x1bb30-0x1bbf8 与我方逐条对过）：CAS → `CGEventSourceCreate(0)` → 发
  `mouseMoved(x,y)` → 紧接着 `CGEventCreateScrollWheelEvent2(src, Pixel, 2, v, h, 0)` 投递。滚轮事件不显式设位置、
  中间没有等待——落点取决于窗口服务器有没有来得及处理前一个移动事件，这个竞态两侧代码里都有。
  `CGEventCreateScrollWheelEvent2` 在两个二进制里都是加载期绑定（没有惰性绑定的延迟差）。
- **统计探针**（`/tmp/cua-parity/probe-scrollat-race.mjs`：每侧 40 次、每次新宿主、两侧交替；先把光标停到内容区
  中心、等 120ms、再 `scrollAt(滚动视图中心, 3, "down")`）：**官方 40/40、我方 40/40，滚轮全部落在调用前的光标
  位置**（测试靶日志 80 条都是 `content wheel … loc=(433,211)` = 停放点，scroll 增量 0）。两侧完全一致，没有侧别差。
  贴着滚的变体（`moveTo` 停放后不等、立刻 `scrollAt`）：官方 OK 38 / W 2，我方 OK 37 / W 2 / 读状态文件失败 1——
  异常率都降到 ~5%，两侧仍一致。落点取决于投放时序，不取决于侧别。
  机理：`CGEventCreateScrollWheelEvent2` 在创建时就带上当时的光标位置，而前一个移动事件还没被窗口服务器处理。
  所以 `scrollAt(x,y,…)` 的实际语义是「在光标当前位置滚动」，只有光标已经在 (x,y) 时才滚在指定点。
- **矩阵里那条 stable 的来源**是两侧观测的前置条件不同：首跑官方先执行，此时光标停在上一例留下的位置（→ 异常）；
  轮到我方时光标已被官方那次移到了滚动点（→ 正常）；自噪音两轮同理。`moveTo/frac` 之后又一例「竞态 + 判级看不出
  单侧逐轮自变」。
- **判级补一条规则**（`sideFlipExplains`，`parity-verdict.test.mjs` 3 条）：首跑的每条差异路径都落在「某一侧自己
  首跑↔换序轮的变化」里 → 这一侧自己逐轮在变，判 noisy。此前自噪音只比后面两轮，撞不上首轮的异常；而 stable 的
  定义要求两侧各自确定。只放行「全部路径都被解释」的，免得一条噪声路径盖住真差异。对终版四份报告离线重算，
  只有 `B/scrollAt/down` 命中。
- **读法补充**（接口径修正十）：`stable` 也要看两侧各自四轮是否同形——某一侧首跑与其余三轮不同，就是它自己
  在变。用 `recheck-flip.mjs <report.json>` 可以直接对报告重算。
