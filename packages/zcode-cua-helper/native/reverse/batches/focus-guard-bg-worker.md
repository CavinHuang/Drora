# 焦点守卫与后台 worker 域对照清单（focus-guard-bg-worker，2026-11-20）

官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原引 b169b8dc 为批次 5 复核证伪的旧基准）；
自建=批次前 `build/Release/ax_native_mac_rebuilt.node`（611KB/生成器 8007 行基线）→ 批次后演练 640KB。
取证工具：`otool -tV`（全量 149,983 指令落 `/tmp/focus_disasm_all.txt` 后按 nm 符号边界切片）、`nm -p`、python3 字节扫描（cfstring 结构体反解：isa/flags/ptr/len 四元组取串）。
标注纪律：[S]=反汇编/字节逐字；[E]=官方 addon 实测；[I]=按证据族推断。

## ① SyntheticFocusGuard 族（ctor@0x3edf4 / block_invoke_1@0x3f128 / block_invoke_2@0x3f224 / FocusGuardRestoreFrontmost@0x3f334）

| 证据 | 官方行为（逐指令） | 补丁 |
| --- | --- | --- |
| ctor 入口 | `pid < 1`（0x3ee0c `cmp w0,#1; b.lt`）→ 整体 no-op（diag 不写、无观测、无超时） | A1 同构 |
| 已前台早退 | `front != nil && front.pid == pid`（0x3ee58 `b.eq 0x3f084`）→ 释放后直接返回——**无 AX set/无观测/无 dispatch_after** | A1 `alreadyFront` 分支 |
| 合成焦点 | `AXUIElementCreateSystemWide + AXUIElementCreateApplication(pid)` 双活 → `AXUIElementSetAttributeValue(sys, AXFocusedApplication, app)`（cfstring@0xb5ab8 字节反解=20 字节 `AXFocusedApplication`）；任一为 null → err=-25204（0x3eec0）后仍走 diag/观测（仅 set 失败） | A1 |
| 诊断面 | diag+0x1=1（engaged）；diag+0x18=AXError→名（15 案跳转表 0x3eec8-0x3efa8，与既有 `AxErrName` 同表；err==0 → NULL 指针，0x3ef14） | A1/A6（performAction AXPress 由硬编码 `"invalid_element"` 改真派生值；原 [E] 观察=该环境 set 失败的真实输出，同环境重现同值） |
| 全局发布 | `g_originalFrontmostPid`（int32@0xbbb00，nil 前台→-1）、active 字节@0xbb0e70、`++generation`（uint64@0xbb0eb8） | A1 |
| 激活观测 | 观测者单次注册（token@0xbb0e78 旧 token 先释放）：`NSWorkspaceDidActivateApplicationNotification` → block_invoke_1：active≠1 直返；`note.userInfo[NSWorkspaceApplicationKey]` nil 直返；激活者 pid==还原目标放行；否则 `FocusGuardRestoreFrontmost()` | A1（MRC：addObserverForName 返回值 CFRetain 持有，超时 removeObserver+CFRelease，与官方 0x3f020 交换序列一致） |
| 350ms 超时 | `dispatch_time(0, 0x14dc9380)`（=350ms）主队列；block_invoke_2：捕获代际≠当前 generation 直返；否则 active=0 → removeObserver → origFront>0 时 AXFocusedApplication 还原原前台 → `FocusGuardRestoreFrontmost()` → origPid=-1 | A1 |
| 还原函数 | `FocusGuardRestoreFrontmost`：orig<1 直返；`runningApplications` 原序扫描命中 → `[app activateWithOptions:0]`（x2=#0，**非** IgnoringOtherApps）后 break | A1 |
| 构造点 | `PerformAction@0x134f8`（AXPress+PressFocusDiagnostics）与 `ClickElementAtPoint@0xeba0`（make_unique 两种实例化 0x3e4d8/0x42f34）——前者本批接入；后者属 elements 域（本仓 clickElementAtPoint 未到该层，登记待后续域） | A6 + 限制⑥ |

## ② 焦点会话状态机（BeginFocusLockedDetailed@0x5a290 / EndFocusLocked@0x5aa58）

SyntheticFocusSession 栈布局（逐字段核实）：+0x00 engaged 字节 / +0x01 frontmostMismatch / +0x08 pid / +0x10 bundleId（std::string）/ +0x28 windowId / +0x30 expectedBounds（CGRect）/ +0x50 boundsValid / +0x58 originalFrontmostPid / +0x60 originalCursor / +0x70 **PSN**（GetProcessForPID 写入）。

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| FrontmostPid@0x5aee4 | frontmostApplication pid；**nil → 0**（非 -1） | A1 `FocusFrontmostPid`；A8b end 的 live 值同步改 0 语义 |
| Begin 门序 | now≥deadline→`input_expired`（字面量 0xab249）→busy→AX 信任→SL 符号→bundle（`caseInsensitiveCompare:`，app nil/isTerminated/串 nil 均 `bundle_mismatch`）→CGWindowList(8,windowId) count==1→owner/onScreen/bounds（容差 1.0；onScreen 非 bool 型跳过检查）→第二遍 CGWindowList(0x11) 在屏列表命中→deadline→会话构建→psn→engaged/mismatch→Enforce→记录→commit（stlrb）→mismatch 时 sleep 40ms | A7a/A7b/A7c；bundle/window 门沿既有 [E] 面（QueueBackgroundInput 前置 ParseWindowTarget 已拦非法 bundle→invalid_target，与 BeginFocus 内层 bundle_mismatch 为纵深防御，JS 面不可达一致）；deadline 预算来源未见 JS 参（限制②） |
| EndFocusLocked | pid/windowId 双维比对（0x5aacc `cmp+ccmp`）不配→`session_mismatch`；快照→**立即清全局**（含 stlrb active=0）→sleep 100ms（0x5f5e100）→mismatch 且未禁用 CPS→SLPS unfocus 记录（相位 2，失败 `str w0,[x19,#0x10]` native_status）→sleep 40ms→live front/cursor（CGEventCreate(NULL)+CGEventGetLocation）→判定（光标容差 **0.5**：`fabs>0.5`→`cursor_moved`；front 变→`frontmost_changed`；记录失败→`unfocus_record_failed`）→账本 stlr 提交 | A8a（windowId 维）/A8b（100ms+40ms+0.5 容差+账本） |
| 账本原子对 | 0xbc1a4 pid（stlr w）/0xbc1a8 focusEndAtMs（stlr x，`steady_clock::now()` **毫秒**——魔数 0x431bde82d7b634db smulh+asr#18=÷1,000,000，python 复算核实）；消费面=C 导出（⑤） | A2 |

## ③ EnforceActiveState@0x5b004（返回码 0/1/3）+ MakeSyntheticActivationClick@0x5c0c4

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| 账本 map | `unordered_map<int, SyntheticFocusLedger>`（0xbc1b8 bucket/0xbc1c0 count/0xbc1c8 首节点/0xbc1d0 size）；节点 {key int@0x10, state 字节@0x14, posted 字节@0x15, frontPid int@0x18} 新建三字段全零（0x5b358 `stp xzr,x23`/`stur xzr,[x0,#0x14]`） | A5（`std::unordered_map`+mutex 同构；复用条目保持原 state/posted——幂等门 0x5b6b4） |
| 分支 | front==pid → 删条目返 0（0x5b25c）；条目 frontPid≠当前 front → 删重建（0x5b270）、相同 → 复用（0x5b264）；posted 已置 → 返 0 | A5 |
| state==1 路径 | NSEvent type 21（`otherEventWithType:…subtype:-32768 data1:0 data2:0`）→CGEvent→`CGEventSetTimestamp(e, clock_gettime_nsec_np(8))`→`CGEventPostToPid(pid,e)`；posted=1 返 1 | A5 |
| state==0 路径 | NSEvent type 13（subtype 1/windowNumber=windowId/data1=0/data2=0/flags=windowId≠0?0xc0000:0）；windowId≠0 且 bounds 非空 → **AX 窗口扫描**：AXWindows 数组逐窗 AXPosition/AXSize（AXValue 类型 1/2）与 expectedBounds 四字段差 ≤1.0 → AXActivationPoint（cfstring@0xb5b58 反解）∈ CGRectInset(bounds,-1,-1) → MakeSyntheticActivationClick down/up 对（`mouseEventWithType:(down?1:2) location:pt flags:0 timestamp:0 windowNumber:wid context:nil eventNumber:(down?1:2) clickCount:1 pressure:1`→CGEvent→SetFlags(0)/SetLocation/字段 3←0、7←3、0x5b←wid、0x5c←wid→dlsym 版 `CGEventSetWindowLocation(e, loc.x−minX, loc.y−minY)`）；三事件逐个 CLOCK_UPTIME_RAW 时间戳投递→返 3；未命中仅基事件返 1；state=0x0101+frontPid 记账 | A5（含 ClockUptimeNanos 三投递点消费——批次 4 预留收口） |
| CPS 禁用门 | `ldarb 0xbc1a0`（=SetCpsActivationDisabled@0x52784 的 stlrb 落点，0x52954）：置位→Begin 跳过 Enforce（0x5a88c）/End 跳过 unfocus 记录（0x5ac50） | A7b/A8b 复用既有 `g_cpsActivationDisabled` |

## ④ SLPSPostEventRecordTo 消费收口（批次 4 预留）

三调用点（EndFocusLocked@0x5ace0/PostFocusRecordStatus@0x5bdfc/PostFocusRecord@0x5bf14）同型：`slpsPostEventRecordTo(&session.psn /*session+0x70*/, &rec248)`。rec 全零起步：**+0x4=0xf8（=248 尺寸自述）、+0x8=0x0d、+0x3c..0x3f=windowId 小端、+0x8a=相位码（PostFocusRecordStatus：bool→1/2（cinc）；PostFocusRecord：恒 2）**，返回 OSStatus（0=成功；Begin 以非 0 → `focus_record_failed`+native_status）。
补丁：A4（注释收口）+A5 `DroraPostFocusRecord` 族 + A7b/A8b 消费。旧状态"focus record 结构布局未核实，维持仅上报不调用"解除。

## ⑤ C 导出符号 background_input_ms_since_focus_end_for_pid@0x52580（T 符号）

`extern "C" int64_t f(int32_t pid)`：`ldar(0xbc1a4)≠pid → -1`；`ldar(0xbc1a8)==0 → -1`；否则 `now_ms − endMs`。
补丁 A10：匿名 namespace 闭合后导出。验证：`nm -p` 双侧 T 符号均在（官方 0x52580/演练自建 0xdce0）。

## ⑥ OpenApplicationInBackground@0xf208 / Async@0x10010 / 完成块 0x412c8+0x414a8 / CallJS 0x41bb4

| 证据 | 官方行为（旧自建差距） | 补丁 |
| --- | --- | --- |
| 前置门 0xfa0c-0xfa74 | 双空 → false；任一串 >4096 字节（`cmp #0x1000`）→ false——先于一切 NSWorkspace 调用（旧：无此门） | A9 |
| URL 解析 | bundleId 非空 → `URLForApplicationWithBundleIdentifier:`；否则 name 非空 → `fullPathForApplication:`（nil→false）→ `fileURLWithPath:`（旧：仅 bundle 路径，name 完全缺失） | A9 |
| 配置 | `[NSWorkspaceOpenConfiguration configuration]` 工厂 + `setActivates:NO` + **`setAllowsRunningApplicationSubstitution:YES`**（0xfc54；旧：alloc init 且缺 Substitution） | A9 |
| 同步完成块 0x412c8 | error≠nil → `NSLog(@"[Computer Use][background-app-open] completion_error=%ld", (long)[error code])`（cfstring@0xb5ad8 字节反解逐字；旧：completionHandler=nil） | A9 |
| 异步面 | 早退=ResolvedBoolPromise(env,false)×3；TSFN 资源名逐字 `zcode-cua-background-application-open`（0x10b14）；完成块：`shared_ptr<atomic<bool>>` 单次门（0x414e4 ldaddb 语义）→ `BackgroundApplicationOpenResult{ok=app≠nil&&error==nil, code=[error code]?:0, pid=[app processIdentifier]?:0}` 堆分配（new(nothrow) 0x18）→ NonBlockingCall → CallJS@0x41bb4：**deferred.Resolve(bool(ok))——仅布尔面，pid/code 不上 JS** → delete + 恰一次 release | A9 |

## ⑦ 相位词族归属勘误（任务书"Settle/Elapsed/Always/Global 相位词"全量 strings 取证结论）

| 词 | 字节偏移 | 所在串族 | 归属域 |
| --- | --- | --- | --- |
| `Natural/Scale/Elapsed/Settle` | 0xacd5a-0xacd74 | `…\0Natural\0Scale\0Elapsed\0Settle\0transform\0completion-badge-scale\0completion-badge-fade` | **ghost 动画引擎**（批次 4 已实现：glideShortNatural/glideShortScale/glideShortElapsed/glideShortSettle 键族，生成器 7735-7744 行） |
| `on/auto/always` | 0xacc1f-0xacc3b | `ZCODE_CUA_CURSOR_OVERLAY` 邻接 | 光标覆盖层 env 模式词 |
| `global` | 0xadf91 | `pip sourceRect mode flip -> %s`/`persistent PiP capture failures` 邻接；引用点 0x7fc54 在 `-[ZcPipController]` | PiP sourceRect 域（批次 4 已实现） |
| `phase/last_ax_operation/nodes_visited/elapsed_ms/deadline_exceeded` | 0xaa649 族 | 引用点 0xc32c-0xc3b4 全在 `CaptureAppDiagnostic` | capture 诊断域（capture_details 批次） |

**结论：四组相位词均不属后台 worker 状态机**——任务书将其与 OpenApplicationInBackground 关联系误记；按取证接线到各已实现域，无新接线需求。后台 worker 状态机的真实字面量=`BackgroundInputWorker`（worker 名，0x56400 于 QueueBackgroundInput）+`worker_queue_failed`（0x565d0/0x565fc）+`input_busy`（0x565e4）+`worker_error`（13 处）。

## ⑧ QueueBackgroundInput@0x55ad4 / BackgroundInputWorker@0x58654（登记，未重写）

- ParseWindowTarget 失败→reject lambda（0x56e30）按 op 分型：op=0→`BeginOutcomeToJs`（12 键）、op=2→`EndOutcomeToJs`（9 键）、op=7→朴素 {ok:false,reason}；键集与既有 BeginDetailedShape/End core 逐字一致（本批 strings 引用点核对：0x53e2c-0x54dbc/0x573e8-0x57d68）。
- Worker Execute 每操作块=BeginFocusLockedDetailed→CGEventCreateMouseEvent 族→SkyLightPostToWindow×n（间 sleep_for）→EndFocusLocked——本仓自批次前即以同步 core 近似（[I]），本批补齐其 Begin/End 内部状态机（②③④），mouse 投递面维持既有实现。
- `LegacyBackgroundInputRejected@0x53694`：恒 false 桩（RegisterBackgroundInput 未注册其名）——无需实现。

## 验证记录（全部本会话实跑）

| # | 命令 | 结果 |
| --- | --- | --- |
| V1 | `python3 generate-mac-rebuilt.py --verify`（仓库真生成器，批次前后各一） | 均逐字节一致（430,495B/136 导出）——真生成器未被本域触碰（工作区 M 标志为批次 4 遗留未提交态） |
| V2 | `python3 batches/focus-guard-bg-worker.py /tmp/focus-guard-rehearsal/.../generate-mac-rebuilt.py` | 14 锚全命中（A1-A10） |
| V3 | 演练副本 `python3 generate-mac-rebuilt.py` + `node-gyp configure` + `make Release/ax_native_mac_rebuilt.node` | 640,792B 编译成功；新增警告仅 `fullPathForApplication:` deprecation（官方同款 API，[S] 0xfbe8） |
| V4 | `node probe.js official/rebuilt`（24 垃圾参形态：TypeError×4、双空/空串/未知 bundle/未知 name/4097 字节×2/4096、begin/end detailed 垃圾参回归、performAction/setFocused 坏句柄） | 两侧逐字节全等 |
| V5 | `node probe-matrix-v2.mjs <addon> out.json 705`（全量行为矩阵，含 pid 705 真读组） | 官方 vs 演练自建：2 格差异（listApplications 计数 10/11、clickElementAtPoint pid 44099/79172）；官方二次自跑复现 11/79172=与自建同值——**环境漂移，非补丁回归，净差 0** |
| V6 | `nm -p` 双侧 T 符号 | `_background_input_ms_since_focus_end_for_pid` 均导出（官方 0x52580/自建 0xdce0） |
| V7 | `compile(src, …, "exec")`（补丁后生成器 python 语法） | 通过 |

## 限制（如实）

1. **真投递路径实现不执行**（安全铁律）：begin 会话命中后的 EnforceActiveState 合成事件对/PostFocusRecord/守卫 AXFocusedApplication set/activateWithOptions/合法 bundle 的后台开应用——均按反汇编实现，演练仅垃圾参形态验证；真实目标行为未验证。
2. **deadline 预算未还原**：BeginFocusLockedDetailed 的 5 处 `now()>=deadline→input_expired` 门序已核，但 deadline 值来源（QueueBackgroundInput 内预算）未见 JS 可观测输入，未接入。
3. **线程面差异**：官方 begin/end 状态机跑在 BackgroundInputWorker 线程，本仓同步跑在 JS 线程——100ms/40ms/40ms sleep 的时延语义等价但线程归属不同（promise 解析时序可能差一个事件环）。
4. **`background_input_ms_since_focus_end_for_pid` 运行时值未实测**：ctypes 直载 .node 因 napi 平坦命名空间未解析而失败；-1/差值语义按反汇编实现（需活动会话才能产生非 -1 值=真注入面，不执行）。
5. **T 符号族改名跨域**：官方 139 个 T 符号（Ghost*/Pip*/RegisterPip 等）与本仓 `Mac_*` 匿名 namespace 命名差异属全局命名策略，非本域可单方决定——本域仅补 `background_input_ms_since_focus_end_for_pid` 一个 C 导出；`SetCpsActivationDisabled`/`ZCodePostKeyboardEventToWindow` 的 T 级导出未做（登记）。
6. **ClickElementAtPoint 守卫接线未做**：官方 0xeba0 的第二种 make_unique 构造点属 elements 域 clickElementAtPoint 深层（该函数本仓未到该层），登记待该域批次。
7. `e2_detailed_nosession` 探针无 await（Promise 序列化 `{}`）双侧同形——非差异，仅记录探针写法。
