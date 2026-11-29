# jihuo24（激活语义域）——G5/G6 对齐批次证据（批次 24，2026-11-23）

差距来源：`parity/parity-findings.md` G5/G6；运行记录 `/tmp/cua-parity/runs/b-v2`。
取证基准：官方 `ax_native.node`（sha256 `befbf8789632010c6e8786bf15029d32f18997684c665b537d9b682e437cc93f`，1,088,928B，只读）。
取证工具：`otool -tV` 全量反汇编（`/tmp/batch24-jihuo/official/official-full.asm`，151,131 行）+ nm 符号表 + CFString 字节反解 + 受控测试靶隔离探针（P1-P8/probe3/probe4/probe5）+ `sample` 线程栈实录。
安全约束执行：所有注入/激活验证只针对受控测试靶（CUA-Parity-Target 双实例 + 诱饵占前台）；未触剪贴板；`preventActivation`（g_focusStealPrevented）门控保留原位；未动 sha 常量、未 commit、未改 parity/ 代码。

---

## 一、G5：activateWindow 带错误 windowId 放行 —— 官方全函数取证

官方 `ActivateWindow(Napi::CallbackInfo)` @ `0x1148c-0x11d0c`（nm `t __ZN12_GLOBAL__N_114ActivateWindowERKN4Napi12CallbackInfoE`）。逐块语义（[S]=反汇编实录，[I]=推断/省略）：

| 步 | 码位 | 语义 |
|---|---|---|
| 1 | 0x114b8-0x11690 | typeof 三连校验（number/string/number），失败抛 TypeError「activateWindow(pid, expectedBundleId, windowId) expects number,string,number」（0x116d4 字面量） |
| 2 | 0x11694-0x116a0 | 门控字节 0xbb0e71==1（g_focusStealPrevented）→ napi_get_boolean(false) |
| 3 | 0x11818-0x11974 | pid=Int32Value(info[0])；bundle=Utf8Value(info[1])；**windowId=DoubleValue(info[2])**（0x11974 napi_get_value_double——非 Int32） |
| 4 | 0x119c4-0x11a20 | 校验链（任一失败 → 0x11afc → false）：pid>=1（b.lt）；isfinite(windowId)（0x119e4 位域 |x|<Inf）；windowId<=4294967295.0（0x119fc 常量 0x41EFFFFF_FFE00000=2^32-1，mov/movk/fmov 实录）；windowId>0.0（0x11a10 b.ls）；floor(windowId)==windowId（0x11a18 frintm+fcmp——非整数拒绝）。bundle cstr 非空检查（0x119f4 cbz x9）为 std::string 不变量恒过 [I] |
| 5 | 0x11a2c | `LivePidMatchesExpectedBundle(pid, bundle)`（0x31528：pid<1/空串/RA nil/isTerminated/bundleId nil → false；caseInsensitiveCompare==Same）→ 失败 false |
| 6 | 0x11a38 | `AXUIElementCreateApplication(pid)`；null → false（0x11b78） |
| 7 | 0x11a44-0x11a68 | fcvtzu 取 uint32 wid；deadline=steady_clock::now()+500ms（0x1dcd6500ns）；`CopyWindowById(app, wid, deadline)`——**null → CFRelease(app) 后 false（0x11b88）= G5 拒绝面本体** |
| 8 | 0x11a6c-0x11ab4 | AXRaise（PerformAction，cfstring 0xb5af8）+ AXMain（0xb5758）=true + AXFocused（0xb5778）=true；CFRelease(win) |
| 9 | 0x11abc-0x11ae0 | RA=runningApplicationWithProcessIdentifier:pid；nil/isTerminated → CFRelease(app) 后 false |
| 10 | 0x11ba4 | `[ra activateWithOptions:2]`（NSApplicationActivateIgnoringOtherApps） |
| 11 | 0x11bb0-0x11c94 | 确认环 ≤20×10ms（w28=0x14；usleep 0x2710）：每轮 LivePid 复查（失配→0x11c68 false）→ 新取 RA2（nil/isTerminated→active=0 否则 isActive）→ AXFocusedWindow（0xb56f8）读值 `__AXUIElementGetWindow` 取 got（err/null → got=0）；**got==wid 且 active → true**；20 轮未确认 → false |

`CopyWindowById` @0x37938（读链域已在位逐指令还原，本批复用）：wid==0→null；入口/逐项 deadline 闸（0x3796c/0x379fc）；AXWindows（0xb5678）读+CFArray 类型门+逐项 AXUIElement 类型门+`_AXUIElementGetWindow`==wid → CFRetain 命中；含 0x3797c DroraDiagSetOp(0x18) 探针点。

**旧实现过松根因（双重）**：① 只查 `windowId > 0`（Int32 截断），无窗口解析/整数/上界校验——wrongWid 999999999 直通并激活；② `BundleMatches` 为大小写敏感精确比较+无 isTerminated 活性面（官方=LivePidMatchesExpectedBundle case-insensitive+活性）。另 windowId 读取面 Int32 vs 官方 Double（158.7 官方 false、旧实现取整 158 直通）。

**补丁**：`g5-1` op 重写 ActivateWindow 全函数（复用既有 CopyWindowById；确认环/双 Set/AXRaise/门控序全部逐位对齐）。

**验证**（probe5，解锁态，BUNDLE=com.cua.paritytarget 真靶）：

| 形态 | 官方 | 沙箱（本批） | repo 现役 |
|---|---|---|---|
| activateWindow(pid,bundle,999999999) | false，不动前台 | **false，不动前台** | true 且激活（G5 缺陷） |
| activateWindow(pid,bundle,真wid) | true，subject 前台 | **true，subject 前台** | true |
| activateWindow(pid,bundle,158.7) | false（floor 门） | **false** | true（Int32 截断） |
| activateWindow(pid,大写BUNDLE,真wid) | true（case-insensitive） | **true** | false（大小写敏感） |

矩阵复测：`B/activateWindow/wrongWid` stable diff → **same**；`B/activateWindow/subject` 保持 same。

---

## 二、G6：to-pid 注入的「目标激活」语义 —— 机制定性（本域最重调研项）

### 2.1 排除面：addon 注入链本体无激活调用

对官方注入链全量扫描（wrapper/闭包/worker，`activateWithOptions`/`AXFocusedApplication` 写/`runningApplicationWithProcessIdentifier`/`AXRaise`/`GetFrontProcess` 等关键字全零命中）：

- `QueuePressKeyToPid`@0x48264 wrapper：ParseKeyChord（0x482b4）→ AXIsProcessTrustedWithOptions（0x48420-0x48438）→ 早退 ResolvedBoolPromise 族（0x48488-0x484b8）→ **ghost 三连（见 2.2）** → request_session（0x484d8）→ InputWorker ctor（0x48690）→ napi_queue_async_work。
- 闭包 @0x49410：信任复查+LivePid（verified 时）→ParseKeyChord→CGEventCreateKeyboardEvent(**NULL 源**,kc,down)（0x496ac，x0=0 实录）→SetFlags→windowId!=0 ? ZCodePostKeyboardEventToWindow : **CGEventPostToPid**（0x496cb/0x496ec cbz w20 分支）→sleep_for 20ms 节拍。事件面与我方逐字节一致（矩阵 kc/ch/mods 全同——findings 已证）。
- activateWithOptions: 全二进制仅 6 处调用站（ActivateApplication/ActivateWindow/ActivateAppFrameSurface×2/FocusGuardRestoreFrontmost/ZcPipController activateTargetForDoubleClick）——注入链零命中。
- AXFocusedApplication 写：仅 SyntheticFocusGuard ctor（PerformAction AXPress 消费面）。

### 2.2 定性：ghost 动作收口 = 宿主 AppKit 泵启动点 → 排空残留 SyntheticFocusGuard 还原

官方注入包装的 ghost 面三连（[S]）：

| wrapper | begin 位点 | kind（w0） | InputWorker ctor w6 | OnOK 收口 |
|---|---|---|---|---|
| QueueTypeTextToPid | 0x4501c-0x45030 | 1 | 1（0x45228） | ✓ |
| QueuePressKeyToPid | 0x484c0-0x484d4 | 2 | 2（0x4868c） | ✓ |
| QueueHoldKeyToPid | 0x4bfd0-0x4bfe4 | 1 | 1（0x4c13c） | ✓ |
| global 族（0x25bf8/0x1ccf4） | — | — | **0** | **不收口** |

begin 受 `ghost_cursor_enabled()` 门（0x484c4 cbz；`GhostCursorOverlayEnabled`@0x5d2ac：override 字节 0xbf280 → 缓存 getenv `ZCODE_CUA_CURSOR_OVERLAY`（0x5d328 字面量，on/true/1 → true，未设=off））；**OnOK 收口不受 enabled 门**：0x47bec `ldr w8,[+0xe8]`（=ctor w6 kind）`cbz w8` 跳过 → kind!=0 即 `ghost_cursor_end_action_session(+0xf0 session c_str)`（0x47c04；SSO/长串双形态 0x47bf8-0x47c00）。

`ghost_cursor_end_action_session`@0x61660：multiSession 字节（0xbd0d00，缺省 on）门 → 组缺 → `GroupForRequest`→`EnsureGhostInit`（0x5ec14：sharedApplication+setActivationPolicy:1+finishLaunching）→ **`EnsureAppKitPump`@0x5cefc：uv_prepare 挂 uv_default_loop（`PumpNSRunLoop`@0x6dd04 每轮排空 NSRunLoop≤64 次）**。

**机制链**（probe4 `sample` 官方宿主实录，1.2s 激活窗口内）：

```
uv__work_done → Napi::AsyncWorker::OnWorkComplete → InputWorker::OnOK
  → ghost_cursor_end_action_session → GroupForRequest → EnsureGhostInit
  → RebuildScreenWindows（NSWindow 创建实录）→ [泵启动]
PumpNSRunLoop(uv_prepare_s*) → _CFRunLoopRunSpecific →
  __CFRUNLOOP_IS_SERVICING_THE_MAIN_DISPATCH_QUEUE__ → _dispatch_main_queue_drain
  → SyntheticFocusGuard ctor block_invoke（0x3f224=350ms dispatch_after 还原块，
    无泵期间挂起）→ FocusGuardRestoreFrontmost →
  -[NSRunningApplication activateWithOptions:] → SLSSetFrontProcessWithInfo
```

即：**官方 to-pid 注入的「目标激活」不是 pressKeyToPid 的本体行为**，而是 end_action 无条件收口启动 AppKit 泵、泵排空主派发队列时执行了**同宿主此前 performAction(AXPress) 残留的 SyntheticFocusGuard 350ms 还原块**（无泵宿主中该块挂起不过期），FocusGuardRestoreFrontmost 以 activateWithOptions:0 激活守卫构造时的原前台 pid。矩阵 B 层里官方=中立 AXPress 观测者+注入者同宿主（ctxReset 经 sides.off 装甲守卫、注入也在 sides.off），故官方 ToPid 注入后 subject active/key=1 reproducible；守卫还原目标=ctxReset 时刻前台（b-v2 为 pressKeyGlobal(need:front) 残留的 subject；本次复测为 ZCode 宿主——见 2.4 残差登记）。

### 2.3 隔离探针证据（/tmp/batch24-jihuo/probe2 · probe3 · probe5）

单宿主序列（官方 addon，双靶，每场景全新宿主=矩阵 fresh:true 语义）：

| 场景 | 序列 | 结果 |
|---|---|---|
| **P1** | subject 前台残留 → AXPress(subject 复位)+AXPress(decoy 复位)（守卫装甲：guard(decoy) orig=subject）→ decoy 前台 → pressKeyToPid(subject,"cmd+a") | **subject active=1 key=1 front=subject**（矩阵现象复现） |
| P2 | 同 P1 但前置前台=decoy（无 subject 残留，orig=decoy） | 不激活 |
| P3 | 同 P1 但无 AXPress（无守卫） | 不激活 |
| P4 | 同 P1 但仅 AXPress(subject)（subject 前台→guard alreadyFront no-op，无 decoy 守卫） | 不激活 |
| P5 | 我方现役 addon + P1 全序列 | 不激活（旧缺口本体） |
| P6 | 官方 + P1 + 单键 "a" | 激活（单键族同机制，矩阵 order-sensitive=环境竞争） |
| P7 | 官方 + P1 + typeTextToPid | 激活（type 族同） |
| P8 | 官方 + P1 + ghostCursorSetEnabled 预热 | 激活（该导出=直存位不启泵，非泵启动点） |

probe3 时间线（40ms 前台监控）：守卫装甲后静置 1600ms **无**还原触发（无泵不过期）；注入调用返回后 +40ms 前台翻转——激活由注入调用触发（=OnOK 泵启动时刻），非 350ms 到点。

probe5（对齐验证，沙箱 vs 官方 vs repo 现役，P1 同序列）：

| 侧 | ret | front | subject active/key |
|---|---|---|---|
| 官方 | true | subject | 1/1 |
| **沙箱（本批）** | true | **subject** | **1/1**（与官方逐值同） |
| repo 现役 | true | decoy | 0/0（缺口） |

### 2.4 补丁与矩阵残差登记

补丁（g6-1..g6-6）：三 Queue wrapper 补官方三连（enabled 门 begin；本仓同步承载面=闭包直调后即 end，官方异步 OnOK 同序；官方包装层早退面以纯函数双跑同判门控——press:ParseKeyChord/type:u16<=1024）；InputWorker::OnOK 补 kind!=0 → end_action（本仓 slot=1 仅 hold ToPid 站点；global/drag 既有 slot=0 与官方 w6=0 一致不动）；+0xe8 布局注记收溯（gongren-batch14 旧 [I]「消费面未溯」销案）。

矩阵复测（/tmp/batch24-jihuo/verify）：

- `B/pressKeyToPid/cmd+a`：**激活类路径（front/active/key/decoy.*）全部收敛**，仅余 keylog 首事件 `dt=-1 vs dt=4-7`（见残差①）。
- `B/pressKeyToPid/shift+a`/`alt+a`：仍 diff——本次官方侧还原目标=ctxReset 时刻前台（本次=ZCode 宿主进程 69852，非 subject），我方侧结构性无守卫（守卫宿主=官方侧）。**残差②登记**：矩阵官方=中立观测者+注入者同宿主的结构性不对称——同宿主序列（probe5 P1）我方与官方逐值同；机制本体已对齐，矩阵侧无法在我方注入宿主复现官方宿主的守卫残留。此为 harness 序列产物而非代码语义差，建议 findings G6 改按「机制对齐+矩阵结构性残差」结案（由整合员裁量）。
- `B/pressKeyGlobal/cmd+a`：无激活路径差异（全局系不经 Queue/OnOK），余残差①。

残差①（keylog 首事件 dt=-1 vs dt=4-7）：跨 ToPid/Verified/Global 全键盘行存在（b-v2 即有，Global 行原 [noisy] 本次 [stable] 为分类翻转），非激活域——首事件时间戳/事件序时序面归属输入时序域（G1/G3/G10 专员域），本批不动。

---

## 三、构建与门

- 沙箱 `/tmp/batch24-jihuo/sb`（repo 路径结构镜像）：基线 `generate --verify` 7 TU 逐字节一致（136 exports）→ 补丁 7 ops 应用 → 重生成 `--verify` 再次 7 TU 一致 → node-gyp configure（--abi=node）+ `make Release/ax_native_mac_rebuilt.node` 0 error（仅存量告警族）。产物 1,057,800B，sha256 `883efb2738007975fe4705b9907fadc3d3989294adfe4eefa55c24e34acdee06`；加载自检 136 导出、isTrusted=true。
- 补丁脚本 `batches/jihuo24-batch24.py`：7 ops anchor replace + --check；对当前 repo 生成器（shuru24/duqu24 合入后基线）`--check` 全锚唯一。
- 矩阵：B 子集（7 例：wrongWid/subject/pressKeyToPid×4/pressKeyGlobal）→ activateWindow 两例全 same（G5 收口）；A 层 curated 3268 form **3268 same / 0 diff / 0 stable**（无回退）。

## 四、改动清单

`generate-mac-rebuilt.py`（经 `batches/jihuo24-batch24.py`）：
1. g5-1 ActivateWindow 官方全函数重写（DoubleValue+校验链+CopyWindowById 复用+AXRaise/AXMain/AXFocused+确认环）；
2. g6-1 ghost C-ABI 外联声明+GhostInputActionBegin（机制注记块）；
3. g6-2 InputWorker +0xe8 注记收溯；
4. g6-3 InputWorker::OnOK end_action 收口；
5. g6-4/5/6 三 Queue wrapper ghost 三连（kind：type=1/press=2/hold=1）。

不触：src/ 产物直改（经生成器）、sha 常量、parity/ 代码、剪贴板、preventActivation 门控位序（官方 0x11694 校验后门控原位保留）。
