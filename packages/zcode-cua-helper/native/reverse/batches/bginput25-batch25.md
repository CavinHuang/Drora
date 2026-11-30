# bginput25 后台窗口输入域对齐批（批次 25，2026-11-24）——bginput25-batch25.md

> 状态：**静态取证 / 补丁 / 沙箱构建 / 链接门禁 / 代码轴复比已完成**；矩阵复测**待解锁**（见 §七）。
> 本文件随进度增量更新；标「待解锁复测」的条目没有实测数字，不留占位假数。

- 取证基准：官方 `ax_native.node`（sha256 `befbf878…cc93f`，1,088,928B，只读）。
- 行为基准：`/tmp/cua-parity/runs/ext1`（B 层 `B/bg/*` 40 例 + `B/legacy-reject/*` 5 例，解锁态）。
- 基线生成器：sha256 前缀 `a5f2ac60bb44dc59`（批次 25 开局 repo 生成器，已含 link25）。
- 工具：`xcrun llvm-objdump --macho -d` 全量反汇编 + `nm -n`；`parity/codeparity.mjs`；`parity/linkgate.mjs`。
- 取证草稿：`/tmp/bginput25/`（`off-*.ann` 逐函数带符号注释反汇编、`tools/`）。

---

> **勘正（2026-11-25）**：本文与补丁 docstring 里的「私有源 / CGEventSourceCreate(kCGEventSourceStatePrivate)」读错了——
> `BackgroundInputWorker::Execute` 六个投递段（0x58730 / 0x588e8 / 0x58dfc / 0x590a0 / 0x591a4 / 0x59470）官方都是
> `mov w0,#0x1` = `kCGEventSourceStateHIDSystemState`；Private 是 -1。状态 -1 的事件窗口服务器不采信其自带时间戳
> （官方多击序列各事件同戳，我方异戳）。`batches/srcstate25-batch25.py` 已改。点击段的建对范围与多击节拍另见
> `batches/bgclick25-batch25.py` 与 3 click 一行的勘正。

## 一、先纠正三条被沿用至今的误读（后续结论都建立在这上面）

| # | 旧注记（生成器内仍在） | 实际（[S]） | 影响 |
|---|---|---|---|
| 1 | `QueueBackgroundInput 0x55b94 ldsetab 0xbc1a1`＝「op3-5 序列化门」 | `0x55b9c .long 0x38bfc108` = **`ldaprb w8,[x8]`**（纯 acquire 读，不置位）。`xcrun llvm-objdump` 可解，旧缓存 `off.dis` 未解码 | 我方照误读造了 `g_bgMouseOpGate`（置位/释点共 7 处），官方不存在此门 |
| 2 | 同上，`0xbc1a1` 语义 | 是**会话 engaged 原子位**：Begin commit 置 1（`0x5a95c stlrb w20,[0xbc1a1]`）、End 命中清 0（`0x5ac20 stlrb wzr`）、Queue op3-5 入口读（`0x55b9c`）。全二进制对 `0xbc1a1` 只有这 1 读 2 写 | 会话内 `click/move/scrollToWindowAsync` 官方**入队前即 reject `"session_busy"`**（promise 直接 resolve false，不进 worker、零事件） |
| 3 | `0x5631c .long 0x08e8fe69`＝「exchange」 | **`casalb w8,w9,[x19]`**（compare-and-swap 0→1 取回旧值） | 与我方 `compare_exchange_strong` 同义，无需改 |

`0xbc1a0` = `setCpsActivationDisabled` 位（`0x52784` 内 `stlrb` 写、`0x5a894/0x5ac50/0x5b…` `ldaprb` 读）；`0xbc1a2` = worker 在途门。三个字节各一个事实，没有第四个门。

## 二、逐函数对齐状态（官方证据 → 我方根因 → 处理）

### 2.1 `BackgroundInputWorker::Execute`（官方 1495 指令 / 我方基线 564 → 补丁 1198）

官方全 1495 条逐条读完。op 分派：`≤3`→op0/1/2/3；`4,5`→move/scroll；`6`→drag；`7`→mouseDown；`8`→mouseUp。**每个鼠标 op 都自带 `BeginFocusLockedDetailed → 投递 → EndFocusLocked`**（Execute 内 7 个 Begin 调用点、8 个 End 调用点），全程持 `0xbbcc0` 互斥锁：

```
op3-8 公共门序（[S] 地址为各 op 段首）
  CGRectContainsPoint(expectedBounds, 请求点)  失败→ok=0（op7→"invalid_target"）
  → ResolveMouseButton(button, &down,&up,&drag,&btn)（0x5c304）失败→ok=0
  → lock(0xbbcc0)
  → BeginFocusLockedDetailed(target, deadline)   ← 会话已 engaged ⇒ 其 session_busy 门即败
  → CGEventSourceCreate(kCGEventSourceStatePrivate)
  → 事件编舞（CGEventCreateMouseEvent + CGEventSetLocation(全局位)
              + SkyLightPostToWindow(e, target, 窗内相对点, clickState, eventNumber, button, ts)）
  → EndFocusLocked(target, detailed=事件是否建成)
  → unlock
  → 结果 = End.ok || End.reason ∈ {"frontmost_changed","cursor_moved"}（0x5996c/0x597e4/0x595bc 三处同体）
```

窗内相对点（7 处内联）：点恰为 `(-1,-1)` 原样透传，否则减 `expectedBounds.origin`。

| op | 官方编舞（[S]） | 我方基线 | 处理 |
|---|---|---|---|
| 8 mouseUp（0x586cc） | up 事件（无 SetFlags）→ `(1,3,btn,0)` → PublishGhostMove | `MouseTargetGate`（会话命中才放行）+ `PostToPidMouseEventMod` | 重写 |
| 4 move（0x59058） | moved(5) + SetFlags(0) → `(0,2,0,0)` → publish | 同上 | 重写 |
| 5 scroll（0x58c30） | `n>100`（无符号）或点出界→0；方向域 `up:+n/0`、`down:-n/0`、`left:0/-n`、`right:0/+n`，未知→0；`n==0`→**ok=1 不投递**；`CGEventCreateScrollWheelEvent2(src, pixel, 2, wheel1, wheel2, 0)` → `(0,3,0,0)` | 无 n 域门；未知方向按 right；`CGEventPostToPid` 公共路径 | 重写 |
| 6 drag（0x58d7c） | 双点 bounds 门；moved→down→**10 步 fma 线性插值 drag**（每步 18ms）→up 落末步点；`(1,3,btn,0)` | 仅 moved→down→moved→up 四事件 | 重写 |
| 3 click（0x58870） | `clicks∈{1,2,3}`；`std::array<PreparedMousePair,4>`：[0] 建在 **`(-1,-1)`**、[1..clicks] 建在 (x,y)（共 clicks+1 对，循环 i=1..clicks 用 [i]；**bgclick25 勘正**，原记 [1..clicks-1]，导致我方少建一对、少一击）；moved`(0,2)` → 15ms → [0].down`(-1,-1)(1,1)` → 1ms → [0].up`(-1,-1)(1,2)` → 100ms → 逐击 i=1..clicks：down`(i,3)` → **1ms**（0x58b8c，立即数 0xf4240）→ up`(i,3)` → 末击前 80ms（0x58bfc）。**勘正（2026-11-25，`batches/bgclick25-batch25.py`）**：本行原记「down → 80ms → up → 末击前再 80ms」，把 0x58b8c 的 1ms 读成了 80ms、且 80ms 放错了位置；修前 clicks≥2 时第 2 击起按下到抬起我方 80ms、官方 1ms；ghost 启用时 PublishGhostClick；`ts = now_ns % 1e9` | 单对 click；**未解析第 9 参 modifiers** | 重写 |
| 7 mouseDownDetailed（0x59164） | 出界/未知名 `"invalid_target"`；源空 `"event_source_unavailable"`；事件空 `"event_allocation_failed"`；Begin 败 → `begin.reason ?: "begin_rejected"`；投递 → End → `ok=折算, posted=1, reason = ok ? null : (End.reason ?: "post_dispatch_invariant_changed")` | bundle/window/会话命中三门伪 begin；PublishGhostClick（官方此 op 是 PublishGhostMove） | 重写 |

投递体全部走 `SkyLightPostToWindow`（dlsym 版 `SLEventSetIntegerValueField` 九连 + `CGEventSetWindowLocation` + `SLEventPostToPid`），不再引用前台族 `PostToPidMouseEventMod` / `PostPreparedToPid` / `CuaEventSource` / `ButtonForString`。

### 2.2 `QueueBackgroundInput`（官方 1239 / 基线 946 → 补丁 1144）

- 门序：`ParseWindowTarget`（败→`invalid_target`）→ **op3-5 会话 engaged 门**（→`session_busy`）→ op 参量解析（败→`invalid_target`）→ ghost 采样 → 在途门 CAS（→`input_busy`）→ `new(nothrow)`（败→清门+`worker_queue_failed`）。
- 参量契约（[S] 逐 op）：

| op | 必填 | 可选尾参 |
|---|---|---|
| 0/1/2 | argv4 boolean → detailed（非布尔不拒，缺省 false） | — |
| 3 click | argc≥9：x,y number、button string、**clicks number(Int32)** | argv8 string=modifiers；argv9 boolean |
| 4 move | argc≥6：x,y number | argv6 boolean |
| 5 scroll | argc≥8：x,y,**n(Int32)** number、direction string | argv8 boolean |
| 6 drag | argc≥10：x,y,x2,y2 number、button string | argv9 string=modifiers；argv10 boolean |
| 7/8 | argc≥7：x,y number、button string | argv7 boolean |

- reject lambda（0x56e30）：op0 → 12 键、op2 → 9 键、op7 → `MouseDownOutcomeToJs({0,0,reason})`、其余 `false`；四支各自 `napi_create_promise`；detailed 取**请求位**（lambda 捕获字节地址，`0x56e64`）。

我方缺口：click 缺第 9 参解析；各 op 末位 detailed 未解析；op0/op2 reject 硬编码 `detailed=false`（detailed=true 后遭 `input_busy` 时三键恒 0）；`session_busy` 判据错（见 §一）。

### 2.3 `MouseDownOutcomeToJs`（官方 195 / 基线 96 → 补丁 110）与结果键面

官方 `MouseDownOutcome` = `{ok u8@+0x210, posted i32@+0x214, reason cstr@+0x218}`，序列化**恒三键**（0x583bc–0x584b0）：

```
ok             = bool [+0x00]
delivery_state = [+0x04] != 0 ? "down_posted_or_ambiguous" : "definitely_unsent"
reason         = [+0x08] ? String : null
```

**没有 `native_status` 键。** 我方基线成功面 `{ok, delivery_state, native_status:0}` 为自造；失败面恰与官方同形，所以此前矩阵没暴露。`OnError`（0x5a134）= `posted==0 → reason="worker_error"` 后走同一序列化；我方基线在此手拼三键。worker 析构（D1@0x5858c）同样带 finalized 守卫释放在途门，我方基线无析构。

### 2.4 `EnforceActiveState`（官方 852 / 基线 741 → 补丁 755）

逐指令对照后**逻辑面无缺口**（账本 find/erase/operator[]、`front==pid` 清账本、`posted` 幂等门、type 13/21 基事件、AX 窗口扫描四字段容差 1.0、`AXActivationPoint` + `CGRectInset(-1,-1)` 命中、三投递点时间戳）。基线报告的 missing 全是**等价承载**：`ClockUptimeNanos()`（主 TU 助手）↔ 官方内联 `clock_gettime_nsec_np(8)`；`FrontmostPid()` ↔ 官方内联 NSWorkspace；`.origin.x` 成员直取 ↔ 官方 `CGRectGetMinX` 等函数调用形。

唯一值面差：合成点击对的窗矩形实参。官方传**会话 `expectedBounds`**（0x5bb24 以 `[x20+0x30..0x48]` 装载 d11/d10/d9/d8），我方传 AX 命中窗的 pos/size——窗内相对点击点最多偏差 1.0px。

另两处形态差：账本在官方是命名空间级全局且体内零 mutex（我方函数局部 static + `ledgerMutex`）；state==1 路官方自带独立投递站（0x5b738）。

### 2.5 `BeginFocusLockedDetailed`（498 / 404 → 459）与 `EndFocusLocked`（291 / 269 → 279）

逐指令对照：**门序、值域、判定链全部一致**，无行为缺口。基线的 extra/missing 均为内联形态差：bundle 门官方内联于 Begin（我方外联 `FocusBundleGateOk`）；`CursorPoint()` 官方只在 Begin 外联（0x5a7d0），End 是内联体（0x5ad28）。

### 2.6 `SkyLight()` 符号表

官方 = `0xbc1e0` 起 5 个函数指针槽，装载 lambda（0x53590）只有 2 次 `dlopen(…,9)` + 5 次 `dlsym`。我方多出 `resolved` 位、两个 dlopen 句柄、只写不读的 `missing` vector（连带发射官方没有的 `BackgroundInputSymsD1Ev` 与 atexit 登记）。dlopen 路径、dlsym 名单、空句柄处理值面不变。

### 2.7 其余（已一致，本批不动）

- `ParseWindowTarget`（389 / 182）：argc≥4、pid≥1、bundle 非空、wid ∈ (0, 2³²−1.9375] 且整值、`ParseBounds`——逐门一致（`0x41EFFFFFFFFE0000` = 4294967295.9375，Python 复核）。差异仅 napi 包装层数。
- `LegacyBackgroundInputRejected` 同步族：8 个同步包装均为 8 字节尾跳（`0x533f4–0x53540`），我方同形（`0x47284–0x47298`），矩阵 `B/legacy-reject/*` 5 例 same。
- `PostFocusRecordStatus` / `PostFocusRecord` / `MakeSyntheticActivationClick` / `PreparedMousePair::Prepare` / `SkyLightPostToWindow` / `PublishGhostMove` / `ResolveMouseButton`：rec 布局、字段序、时序常量一致。
- `BeginOutcomeToJs` / `EndOutcomeToJs`：键序与 optional 门控一致（napi 调用计数因 Napi 包装层不同）。

## 三、补丁（`batches/bginput25-batch25.py`，10 区段 + 10 锚替换）

区段替换以「起止锚唯一 + 旧区段行数 + sha256」三重核对，并行域前移基线即拒绝（退出 2）。

| op | 内容 |
|---|---|
| BG25-1 | `BgInputSessionMatches` → `BgInputSessionEngaged`（同锁读 `active`，不另设镜像原子位）；`BackgroundInputSyms` 归五槽；`SkyLight()` 装载体按官方 |
| BG25-2 | 删 `PostBackgroundMouseEvent`（官方无），原位落 `ResolveMouseButton` bg 副本（`noinline`，官方 4 调用点外联） |
| BG25-3/4a/6a/6b/7a | 删我方独有且已无调用方的 `CgWindowLiveInfo`、`WindowTargetOk`、`Begin/EndBackgroundWindowInputWorkerCore`、`FocusBundleGateOk` |
| BG25-5a–5h | `EnforceActiveState`：账本提文件级去锁、NSWorkspace 内联、`CGRectGet*`、`clock_gettime_nsec_np` 内联、state==1 独立投递站、点击对矩形 = `expectedBounds` |
| BG25-7b | Begin 的 bundle 门内联 |
| BG25-8 | End 的光标探测内联（Begin 保持 `bl CursorPoint`） |
| BG25-9 | `BackgroundInputRequest` 归官方位面 + `MouseDownOutcome` 三键 + worker 全部 op 体 + `QueueBackgroundInput` |
| BG25-10 | bg TU `CursorPoint()` 副本加 `noinline` |
| BG25-11 | 生成器 `_duotu_split` 的 `M_WTO` 切点改落 `LegacyBackgroundInputRejected` 文档注释行（原切点是被删的 `WindowTargetOk` 定义行） |

三态：`--check` 已应用退出 0；重复应用退出 3；锚/摘要不符退出 2。对当前 repo 生成器 `--check` 通过（未写入 repo）。

副作用登记：`src/ax_macos.mm` 少 96 字节——`WindowTargetOk` 上方那行陈旧注释（「窗口系：[E] 全系无同步类型校验…」）原先留在主 TU，随函数删除。无代码变化。

## 四、沙箱构建与门禁

沙箱 `/tmp/batch25-bginput/`（与仓库同深度，`node_modules/node-addon-api` 已拷）。

| 项 | 基线（repo 生成器，含 link25） | 补丁后 |
|---|---|---|
| `generate --verify` | 7 文件一致 / 136 导出 | 7 文件一致 / 136 导出 |
| `make` | rc=0，0 error | rc=0，0 error |
| 产物字节 | 1,057,656 | 1,057,048 |
| sha256 | `54e6d660…390e8c` | `c12fdff6…2ad326` |
| 链接门禁（动态查找 / 内部未定义） | 98 / **0** | 98 / **0** |
| 加载自检 | 136 导出、trusted | 136 导出、trusted |
| bg TU 告警 | 仅存量未用微助手 | 同左（另少了 2 条未用 `*WorkerCore`） |

bg 域文本符号对照（`nm` 反修饰名集合）：官方 70 / 我方 71 / 共有 69。补丁删掉我方独有 4 枚（`MouseTargetGate`、`FocusBundleGateOk`、`BackgroundInputSymsD1Ev`、`PostBackgroundMouseEvent`）。余 2+1 枚为既有台账项，非行为差：我方独有 `BoundsArray(env, const double*)`（主 TU 助手，[b21-f1] 让 bg 副本顶了官方主 TU 的 `BoundsArray(env, CGRect)` 名，官方 bg TU 对应物是同值的 `BoundsToJs`）、`unordered_map::erase(__hash_map_const_iterator)`（官方为 `__hash_table::erase(__hash_const_iterator)`，libc++ 外联层级差）；官方独有即后者。

## 五、代码轴复比（`codeparity.mjs`，基线 → 补丁）

| 函数 | 指令 官/我 | missing 调用 | extra 调用 |
|---|---|---|---|
| `BackgroundInputWorker::Execute` | 1495/564 → **1495/1198** | CFRelease×49、CGEventCreateMouseEvent×6、CGEventSetFlags×4、CGEventSetLocation×12、CGEventSourceCreate×6、CGRectContainsPoint×7、strcmp×6 → **仅 CFRelease×32（计数差）** | CGEventPostToPid → 仅 strcmp×4（计数差） |
| `EnforceActiveState` | 852/741 → **852/755** | 13 项 → 仅 CFRelease×4（计数差）；类引用 NSWorkspace/NSEvent → 仅 NSEvent（计数差） | 无 |
| `BeginFocusLockedDetailed` | 498/404 → **498/459** | — | CFRelease×2、CGEventCreate、CGEventGetLocation → 仅 CFRelease×1（计数差） |
| `SkyLight` 装载体 | 65/199 → **65/51** | 无 | 无 |
| worker `D1` / `D0` | 52/31 → 52/52；5/33 → 5/5 | 无 | 无 |
| `ResolveMouseButton`（bg 副本） | 176/88 → **176/176** | 无 | 无 |

全局：missingCallTotal 435 → 422，extraCallTotal 244 → 242，onlyOur 327 → 323，apiGapCount 124 → 123。

剩余都是**同 API 的调用点计数差**（官方把 pair 成员的 CFRelease 在各出口逐条内联，我方经 `std::array` 析构；`strcmp` 我方 3 个折算站未合并），没有缺失的 API/选择器/字符串。

## 六、矩阵 stable 用例根因（基于 ext1 报告，[E] + 上文 [S]）

先纠正任务书的一处描述：`B/bg/session-click-*` 的「点击本身两侧都送达」不成立——用例实参是 8 个（缺第 9 参 modifiers），**两侧都在 `invalid_target` 上 resolve false**，两侧测试靶 `mouselog` 均为 `READY`（零事件）。官方如果真走到 op，会在 Queue 的会话门上先给 `session_busy`。

| 用例 | 官方 | 我方基线 | 根因 | 本批处理 |
|---|---|---|---|---|
| `session-scroll-down/up` | op=false | op=**true** 且真发滚轮事件 | 会话内 scroll 应在 Queue 即 reject；我方进 worker 投递 | BG25-1 + BG25-9（会话门） |
| `session-mouseDownUp` | down=`{ok:false, definitely_unsent, "session_busy"}`；up=false | down=`{ok:true, down_posted_or_ambiguous, native_status:0}` 且真发 down；up 崩溃（link25 已修） | mouseDown 伪 begin 无副作用；up 进 worker 投递 | BG25-9（op 体）+ 结果键面 |
| `session-move` / `move-detailed` | op=false（点在 `expected_bounds` 之外） | 崩溃（link25 已修，修后应为 true） | 同上：我方无 bounds 门、会话门放行 | BG25-9 |
| `session-click-btn/check/double/middle`、`session-drag` | op=false | op=false | 返回值本就一致；差在下面的状态面 | — |
| `beginTwiceAsync`、`endTwice` 及以上全部带 `end` 的用例 | `end` 后测试靶 `active=1,key=1` | `active=0,key=0` | **未定位，见下** | 待查 |

### 未定位项：`end` 之后测试靶 active/key 的差异

ext1 全量 40 例的状态面（`/tmp/bginput25/tools/case2.mjs` 逐轮次展开）给出的硬事实：

- 只做同步桩的用例（`beginDetailed-*`、`beginTwice`、`click-short` 等不建会话），两侧 `active/key` **相同**；会话内 op 没跑到 `end` 的用例（`session-move`、`session-mouseDownUp`——我方当时在 `up` 崩溃），两侧也**相同**（都是 1/1）。
- 差异**只出现在我方 `EndFocusLocked` 真正命中会话并跑完的用例**，8 轮次无一例外。

也就是：我方的 End（命中）会让测试靶回到 inactive，官方不会。但 `BeginFocusLockedDetailed` / `EndFocusLocked` / `EnforceActiveState` / `PostFocusRecord*` / `SkyLight` 已逐指令对照，两侧代码等价（§2.4–2.6）。静态面已排除，剩下的候选只能实测区分：

1. End 的 `SLPSPostEventRecordTo`（相位 2）在两侧的实际返回值/副作用不同；
2. 时序：合成激活态在 N 毫秒后自行回落，两侧观测窗口不同；
3. 矩阵结构：`ctxReset` 由被测侧自己做 `performAction(AXPress)`，留下的 `SyntheticFocusGuard` 观察者与后续事件的交互（jihuo24 §2.4 登记过同类结构性不对称）。

本批**没有**为了让这组用例转绿而改动 Begin/End 的任何逻辑——在没定位前改就是凑。解锁后的区分实验见 §七。

## 七、待解锁复测（未执行，无结果）

屏幕自本批开始一直是锁定态（`CGSSessionScreenIsLocked=True`）。以下命令在解锁后执行，输出目录用 `bginput25-*`：

```bash
cd packages/zcode-cua-helper/native/reverse/parity
export PATH="$HOME/.volta/tools/image/node/24.14.0/bin:$PATH"

# ① B 层复测（补丁产物）——stable 须转 same/noisy
node parity-matrix.mjs --tiers B --skip-global --only 'B/bg/|B/legacy-reject/' \
  --ours /tmp/batch25-bginput/patched.node --wait-unlock --wait-min 240 \
  --out /tmp/cua-parity/runs/bginput25-patched

# ② A 层不回退
node parity-matrix.mjs --tiers A --a-kind curated --skip-global \
  --only 'A/(clickToWindowAsync|moveToWindowAsync|scrollToWindowAsync|dragToWindowAsync|mouseDownToWindowDetailedAsync|mouseUpToWindowAsync|beginBackgroundWindowInput|endBackgroundWindowInput)' \
  --ours /tmp/batch25-bginput/patched.node --wait-unlock --wait-min 240 \
  --out /tmp/cua-parity/runs/bginput25-A
```

复测前须知道的两点：

- ext1 的 B 层几何下，`content` 类坐标点（矩阵按窗口在 CG y=40 预算）落在用例传入的 `expected_bounds`（实测 y=872）之外，所以官方对 move/scroll/drag 的 bounds 门就会判 0。复测时 `session-scroll-*` 的官方值是 `false`（Queue 会话门），我方补丁后也应为 `false`；点在界内的 op（基于 AX 锚点的 click/scroll）需另行用合法 9/10/8 参形态核对成功面（官方 `mouseDownToWindowDetailedAsync` 成功 = `{ok:true, delivery_state:"down_posted_or_ambiguous", reason:null}`）。
- §六「未定位项」的区分实验：同宿主序列 begin → 采样 → end → 采样（每 50ms 采 3s），分别 (a) 带与不带 `ctxReset` 的 AXPress；(b) 对照我方基线产物。实验脚本尚未写，解锁后先跑它再决定是否需要第二批补丁。
