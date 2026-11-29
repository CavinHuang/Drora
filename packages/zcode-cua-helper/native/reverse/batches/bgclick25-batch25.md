# 批次 25 · 后台窗口输入点击段两处勘正（事件对少建一对、多击节拍位置）与事件源状态 15 处勘正

日期：2026-11-25。执行者：主会话。补丁（按应用序）：

| 补丁 | op | 内容 |
|---|---:|---|
| `batches/bgclick25-batch25.py` | 5 | `BackgroundInputWorker` 点击段：事件对循环 `i < clicks` → `i <= clicks`；多击循环 down 之后 80ms → 1ms、末击之前 up 之后 80ms；头注两行勘正 |
| `batches/srcstate25-batch25.py` | 6 | 事件源状态：全局鼠标族 / ToPid 鼠标族九处 HIDSystemState → CombinedSessionState；`BackgroundInputWorker` 六处 Private → HIDSystemState；注释勘正 |

逐地址的官方证据在两个补丁的 docstring，本文只列发现过程、修前修后与验证。

## 一、怎么发现的

1. 把官方二进制全部 85 处 sleep 调用点的立即数扫成表（见 `typepace25b-batch25.md`），
   `BackgroundInputWorker::Execute` 官方六处 15 / 1 / 100 / 1 / 80 / 18ms，我方五处 15 / 1 / 100 / 80 / 80——
   多击循环两处位置放反了（官方 0x58b8c 立即数 0xf4240 = 1ms，0x58bfc 立即数 0x4c4b400 = 80ms）。
2. bginput25 的证据表同时记着：矩阵里的点击用例实参只有 8 个（缺第 9 参 modifiers），**两侧都在 invalid_target 上
   resolve false、零事件**——点击段从没被矩阵跑到过。把用例修成合法 9 参（op3-5 在 begin 会话内会被会话门拒，
   真正走到点击段的是「无会话 + 9 参」），一跑就是三例 stable：

| 用例（构建 61bc6f9f 之前，39b20aaf） | 官方 | 我方 |
|---|---|---|
| `bg/noSession-click-btn` | op=true，按钮收到 1 击 | op=false，0 击 |
| `bg/noSession-click-double` | op=true，2 击 | op=false，1 击 |
| `bg/noSession-click-triple` | op=true，3 击 | op=false，2 击 |

3. 建对数与节拍修好后击数、返回值一致了，但多击的时间戳还不同：官方连续几次 down 的 dt=0，我方 85ms。
4. 用 lldb **附加**（不改责任进程，保住辅助功能信任）到宿主，在每次 `SLEventPostToPid` 打印该事件的全部字段，
   两侧逐字段对账——十个投递事件只有 f45（`kCGEventSourceStateID`）不同：官方 1，我方 1131761079（垃圾值）。
   再在 `CGEventSourceCreate` 断点读 x0：官方 1，我方 0xFFFFFFFF（-1）。
5. 于是把官方全部 `CGEventSourceCreate` 站点的 w0 立即数扫成表（`/tmp/cua-parity/srcsites.py`），与我方逐函数对账。

## 二、官方证据

### 点击段（`BackgroundInputWorker::Execute`，op3）

```
建事件对（0x58900-0x58978、0x596e0-0x5973c）：
  pairs[0].Prepare(src, down, up, (-1,-1), button, flags)   0x5893c
  pairs[1].Prepare(src, down, up, (x,y), button, flags)     0x58968
  clicks≠1 → pairs[2].Prepare 0x59704；clicks==3 → pairs[3].Prepare 0x59738
  即 [1..clicks] 全建在 (x,y)，共 clicks+1 对；循环 i=1..clicks 逐击用 pairs[i]。
编舞：moved(0,2) → PublishGhostMove → 15ms → [0].down(-1,-1)(1,1) → 1ms → [0].up(-1,-1)(1,2) → 100ms。
循环：[i].down(i,3) → 1ms（0x58b8c）→ [i].up(i,3) → i≥clicks 或 down 为空 → 出口；否则 80ms（0x58bfc）→ i++。
收尾：投递标志为真才发 PublishGhostClick；EndFocusLocked(target, 投递标志)；ok 或
  reason∈{frontmost_changed, cursor_moved} 为真。
```

我方旧稿建对循环 `for (i = 1; i < clicks; i++)` 少建一对：clicks=1 时循环首击 `pairs[1]` 为空 → 零事件、
投递标志 false；clicks=2/3 各少一击。bginput25 证据表把 [1..clicks] 记成了 [1..clicks-1]。

### 事件源状态（紧邻 `bl CGEventSourceCreate` 的 `mov w0`）

| stateID | 官方站点 |
|---|---|
| 0 = `kCGEventSourceStateCombinedSessionState`（每次调用自建） | ClickAtPoint 0x1a82c｜MoveTo 0x1b26c 与 0x1b414（后者 w0 复用 `ghost_cursor_enabled` 的返回 0）｜ScrollAt 0x1bb4c｜MouseDown 0x1d3a4｜MouseUp 0x1dae4｜MouseDownToPid 0x2126c｜MouseUpToPid 0x219c0｜MoveToPid 0x1e3d4｜ScrollToPid 0x1eb74｜DragToPid 0x1f418｜PerformGlobalDrag 0x4e620｜TypeTextGlobal 0x21f34｜PostKeyEventGlobal 0x4f228 |
| 1 = `kCGEventSourceStateHIDSystemState` | `BackgroundInputWorker::Execute` 六个投递段 0x58730 / 0x588e8 / 0x58dfc / 0x590a0 / 0x591a4 / 0x59470 |

CoreGraphics 头：`kCGEventSourceStatePrivate = -1`，`CombinedSessionState = 0`，`HIDSystemState = 1`。

## 三、批次 25 四个补丁的读错（方向相反的两类）

- **mousestate25 / topidmouse25 / cursor25**：「官方每次调用都自建 HIDSystemState 源」——官方是 0。我方改前共享的
  CombinedSessionState 源状态本来是对的，被改成 1，共 9 处：`PostSyntheticMouseButtonEventToPid`、`MoveTo`×2、
  `ClickAtPoint`、`MouseDown`、`MouseUp`、`ScrollAt`、`ScrollToPid`、`PerformGlobalDrag`。
- **bginput25**：「私有源」——官方是 1。六个投递段用了 `kCGEventSourceStatePrivate`（-1）。

这两类读错的共同原因：把 `mov w0,#0x1` 当成 Private、把 `mov w0,#0x0` 当成 HIDSystemState，没有对照
CoreGraphics 头里三个常量的实际数值。

## 四、可观测后果与仪器

- 事件源状态是事件记录的一部分（字段 45），目标应用可读。状态 -1 的事件窗口服务器不采信其自带时间戳
  （字段 0x3a），改用投递时刻：官方多击序列各事件同戳（dt=0），我方修前异戳。
- 状态 0 与 1 的全局事件在测试靶日志上没有别的差异，但不是官方形态。
- 测试靶 v3.7 起鼠标 / 键盘 / 滚轮事件行恒带 `ss=<事件源状态>`，矩阵从此对每一条注入事件直接对账。
- 取证工具（都在 `/tmp/cua-parity/`，不入库）：`probe-ev.mjs`（lldb 附加 + 每次投递的字段表）、`pev.py`、
  `srcsites.py`（建源站点立即数表）、`cgsites.py`（任意被调函数的寄存器立即数站点表）、`sleeps.py`。

## 五、验证（2026-11-25 解锁空闲屏）

| 构建 | 用例 | 官方 | 我方 |
|---|---|---|---|
| 39b20aaf（bgclick25 前） | noSession-click-btn / double / triple | true，1 / 2 / 3 击 | false，0 / 1 / 2 击 |
| 61bc6f9f（bgclick25 后） | 同上 | true，1 / 2 / 3 击；down→下一击 down dt=0 | true，1 / 2 / 3 击；dt=85 / 84 |
| e56aec61（srcstate25 后） | noSession-click-double / triple | `btn down c1 dt=-1 ss=1`、`btn down c2 dt=0 ss=1`（三击多一条 c3 dt=0） | 逐条相同 |
| e56aec61 | keyDownUpGlobal/a | ss=0 | ss=0 |
| e56aec61 | mouseDownUp 族 10 例（global-left / middle / double-down / click-while-held / drag-while-held / scroll-while-held / move-while-held / up-after-click / right-while-left-held / up-without-down） | ss=0 | ss=0 |

`/tmp/cua-parity/runs/src1`：17 例 same 11 / noisy 3 / order-sensitive 3，stable 0、timing 0。三个 order-sensitive
都是首跑效应（换序后 exact）。

### 修前对照（锁屏态，测试靶 v3.7 事件行带 `ss=`，`/tmp/cua-parity/runs/locked-before` vs `locked-after`）

锁屏态 AX 锚点不可用，点击落在 content 区；两侧同一测试靶、同一批用例。

| 用例 | 官方 | 我方修前（c3e96a8e） | 我方修后（e56aec61） |
|---|---|---|---|
| noSession-click-double | op=true；`down c1 ss=1`、`up c1 dt=0`、`down c2 dt=0`、`up c2 dt=0` | op=false；只有 1 个事件 `down c1 ss=99568484` | 与官方逐条相同 |
| noSession-click-triple | op=true；6 个事件全 `ss=1`、dt=0 | op=false；2 个事件 `ss=1029621931`、dt=167 | 与官方逐条相同 |

修前的两个症状在这里同时可见：少一击（建对差一）与事件源状态非法（`ss=` 是垃圾值，窗口服务器因此改写
时间戳，dt 不再为 0）。

## 六、诚实登记

- 状态 0 与 1 的全局事件除字段本身外没有找到可观测差异；改成官方形态的依据是指令与字段对账，不是行为差距。
- `moveTo` 空闲支改回状态 0 + type 5 之后的 hover 需要 `moveTo/hover-pad` 在解锁屏复测（批次 7 的历史是靠改
  事件类型才让 hover 生效）；已排进解锁空闲管线。
- 键盘全局族我方用共享 `CuaEventSource()`（状态 0），官方 `PostKeyEventGlobal` / `TypeTextGlobal` 每次调用自建
  同状态源——状态一致、生命周期形态不同，未改。
- PiP 六个自检钩子里，官方在 `simulateSyntheticReservationInterleaving` / `simulateForeignContinuationPassThrough` /
  `simulateTimeoutDrainRecovery` / `simulateUserInputDisableReleaseRace` 的合成事件上设了字段 41（源 pid）与 91
  （指针下窗口），我方只在 `simulateForeignContinuationPassThrough` 设了 91。只在开启测试钩子的自检路径可达，
  本批未改，登记。
