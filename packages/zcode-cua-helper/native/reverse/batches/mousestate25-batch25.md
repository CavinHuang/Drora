# 批次 25 · 全局合成鼠标状态机、同一把输入闸、drag 编舞、PiP 合成指针握手、ToPid 鼠标三件套

日期：2026-11-25。执行者：主会话。补丁（按应用序）：

| 补丁 | op | 内容 |
|---|---:|---|
| `batches/mousestate25-batch25.py` | 12 | 状态字 0xbbe74 / 令牌 0xbbf98、MouseDown/MouseUp/ClickAtPoint/MoveTo/ScrollAt/PerformGlobalDrag 官方形、每次自建 HIDSystemState 事件源、`g_inputWorkerGate` 并回 `g_inputPostMutex`、Drag 闭包带幽灵轨迹/目标参 |
| `batches/piphs25-batch25.py` | 5 | `_pip_prepare_synthetic_pointer_down` 返回 int64（-1 / 0 / 令牌）、`prepareSyntheticPointerDownAtPoint:` 官方形（异步采样 + 150ms 条件变量等待 + 超时停面板） |
| `batches/topidmouse25-batch25.py` | 3 | `mouseDownToPid` / `mouseUpToPid` / `moveToPid`：自建事件源、OtherMouse 置 buttonNumber、幽灵光标分支 |
| `batches/jpegq25-batch25.py` | 5 | `clickElementAtPoint` / `captureWindowImage` 缺省 JPEG 质量 0.55 → 0.6 |
| `batches/cursor25-batch25.py` | 2 | `scrollToPid` 投递段、`cursorPoint` 取位改官方形 |

起点是 B 层全局注入段里唯一的鼠标类稳定差异 `B/mouseDownUp/up-without-down`（官方 `mouseUp("left")` 无对应
`mouseDown` → false，我方照发）。把状态字的 19 处访问点读完后，同一批函数里另外五处此前只有片段覆盖的差异
一起浮现。三个补丁的 docstring 里是逐地址的证据，这里只列结论与验证。

---

## 一、状态机（官方 `_MergedGlobals.1555`：+4 状态字，+0x124 点击/令牌）

状态字：`0` 空闲；`1` mouseDown("left") 已占位尚未投递；`2` 左键由我方按住；`3` 复合操作进行中。

| 调用 | 官方行为 | 我方修前 |
|---|---|---|
| `mouseDown("left")` | CAS 0→1（失败 false）→ PiP 握手 → 投递 → 状态 2 | 直接投递，可重复投递 |
| `mouseUp("left")` | 状态≠2 → false（**不查 AX 信任**） | 恒投递 |
| `mouseUp("right"/"middle")` | 查 AX 信任，不查状态 | 同（AX 门在前） |
| `clickAtPoint` / `drag` / `scrollAt` / 空闲 `moveTo` | 先 CAS 0→3，失败 false，收尾写回 0 | 无 |
| `moveTo`，状态 2 | 发 `LeftMouseDragged(6)`，令牌写 userData | 同左（恒发 type 6） |
| `moveTo`，状态 0 | 幽灵开：只发幽灵、true；幽灵关：`MouseMoved(5)` | 恒发 type 6 |

## 二、事件源与事件类型

> **勘正（2026-11-25，`batches/srcstate25-batch25.py`）**：本节「官方每次调用都自建 HIDSystemState 源」读错了。
> 官方这些站点紧邻 `bl CGEventSourceCreate` 的都是 `mov w0,#0x0`，即 `kCGEventSourceStateCombinedSessionState`（0）；
> `kCGEventSourceStateHIDSystemState` 是 1。本批把九处改成了 1，srcstate25 已改回 0。「每次调用自建」这一半是对的。
> 详见 `batches/bgclick25-batch25.md` §二·事件源状态。

官方这六个全局函数每次调用都自建事件源（~~HIDSystemState~~ **勘正：CombinedSessionState**）；我方共享一个
`kCGEventSourceStateCombinedSessionState` 源。批次 7 为了修「hover 不动」把 `moveTo` 从 type 5 改成 type 6，
真因是事件源状态——官方空闲支是 type 5。旧注释在 `MoveTo` 里原样保留为历史，新注释写明勘正。

## 三、同一把输入闸

`InputWorker::Execute`（0x47ab0）、`TryRunSynchronousInputSequence`（0x4e48c）、`typeTextGlobal`/`pressKeyGlobal`/
`keyDownGlobal`/`keyUpGlobal` 的 `try_lock` 是同一地址 0xbbc00。我方拆成两把 mutex，ToPid worker 在途时
`drag()` / 全局键盘函数照常执行；官方均 false。

## 四、drag 编舞

| 项 | 官方 | 我方修前 |
|---|---|---|
| 首睡 / 每步睡 | 50.000000ms / 18.000000ms | 50.000832ms / 18.044032ms |
| 10 步走完 | `WaitForCursorNear(to)`：睡 30ms，再每 10ms 取光标位，距 to 两轴 ≤1 或满 100ms 止，然后才发 up | 无 |
| 尾随 moved | 仅 flags≠0 | 无条件 |
| 幽灵轨迹 | Drag 在闸内取 `ghost_cursor_enabled()`；DragAsync 走 `dispatch_async(main)` | 两 bool 与 pid/windowId 全部丢弃 |
| PiP 令牌 | ≥1 写进 down/up/drag 事件的 userData(field 42) | 无 |

## 五、PiP 合成指针握手（piphs25）

`pip_prepare_synthetic_pointer_down` 官方返回 **int64**，我方是 bool。主 TU 收到 -1 就回滚状态、不发事件；
收到令牌（≥1）写进事件 userData。官方 `prepareSyntheticPointerDownAtPoint:` 是「异步采样 + 条件变量等待 ≤150ms」：

- 0 族（不接管）：面板不可见 / 未呈帧 / 点不在面板内；
- -1 族：取消位 / 排空位 / 拖拽位置位、面板窗号为 0、状态≠2、健康位非零、准入 CAS 失败；
- 采样块在所有权队列上确认「面板仍是该点最前窗口」后才铸令牌、登记预约；超时则置健康位、作废预约、
  停掉并移除该面板。

我方旧稿同步采样、不等待，`state≠2` 与准入失败返回 0（应为 -1），且在此处预置了官方由手势处理器在事件到达时
才写的手势源字段（`+0x578..+0x588`）。去预置后合成手势与「无源真手势」同判——本仓手势处理器不读 matched，
只有 drain deadline 读 sourcePid/matched。

## 六、ToPid 鼠标三件套（topidmouse25）

`mouseDownToPid` / `mouseUpToPid`：自建 HIDSystemState 源，OtherMouse 系置 buttonNumber，投递后幽灵开启则
`ghost_cursor_move_to_target(p, pid, 0, NO)`。`moveToPid`：幽灵开启时只移幽灵、不向 pid 投递、true。
取光标位官方用 `CGEventCreate(NULL)`→`CGEventGetLocation`，我方用 `[NSEvent mouseLocation]` 翻 y。

## 六之二、`scrollToPid` 与 `cursorPoint`（`batches/cursor25-batch25.py`，2 op）

同一份 codeparity 清单里鼠标族最后两行。`scrollToPid`：自建 HIDSystemState 源，moved + 滚轮投到 pid，幽灵开启时
同步 `ghost_cursor_move_to_target`；我方用共享源、不吃幽灵，还带一条不可达的全局 `CGEventPost` 分支。
`cursorPoint`：官方 `CGEventCreate(NULL)`→`CGEventGetLocation` 直接返回（失败回 `CGPointZero`，GOT 0xb4008
bind `_CGPointZero`）；我方用 AppKit 取位再翻 y。

## 六之三、JPEG 截图缺省质量（`batches/jpegq25-batch25.py`，5 op）

`clickElementAtPoint` 的 JPEG 截图两份逐段相同（JFIF / Exif / ICC / SOF0 / 四张 Huffman 表），只有两张 DQT
不同——官方 126,750B，我方 118,754B。官方两处立即数 `0x3FE3333333333333` = 0.6（`ClickElementAtPoint` 0xed10、
`CaptureWindowImage` 缺省 0x14d90），我方两处都誊成 0.55（同处注释引的就是 0x3fe333…）。ImageIO 扫质量：0.55
的量化表与我方截图逐值相同，0.6 的与官方逐值相同。

---

## 七、验证

构建：make rc=0、0 error；产物 1,071,368B；`parity/linkgate.mjs` 动态查找符号 98（系统 98 / 内部 0）；
`tools/probe-ax-native.mjs` 136 PROBE OK；`tools/check-ax-native-interface.mjs` 136 一致；
`tools/check-native-link-integrity.mjs` 内部 0。

| 面 | 结果 | 构建版本 |
|---|---|---|
| 锁屏态配对探针 `/tmp/cua-parity/probe-mousestate.cjs`（官方真跑、我方干跑沙箱） | 27 行返回值 **0 差异**：无按下 `mouseUp("left")` false；重复 `mouseDown` false；按住期间 `clickAtPoint`/`drag`/`scrollAt` false、`moveTo` true；点击后 `mouseUp("left")` false；ToPid hold 在途时 `drag`/`holdKeyGlobal`/`pressKeyGlobal` false，结束后 true | mousestate25 |
| 我方干跑日志事件序列 | 空闲 `moveTo` type 5；按住时 type 6；drag = moved → 50ms → down → 10×dragged → up，无修饰键时无尾随 moved；`scrollAt` = moved + 滚轮（无 `CGEventSetLocation`） | mousestate25 |
| 未授权态清点（5 场景 193 形态） | 0 diff | mousestate25；topidmouse25 + jpegq25 |
| 未授权态 A 层全量 | 25,489 形态全 same | mousestate25 |
| 未授权态 A 层全量 | 25,489 形态 = 25,488 same + 1 例 `screenCaptureProbeWindows` 一过性差异（换序不复现；同套件上一轮 456 全 same） | topidmouse25 + jpegq25 |
| 锁屏态配对探针（键盘死 pid，10 组） | 0 差异 | mousestate25 |
| codeparity | 有缺失调用的函数 103 → 90，缺失调用点 302 → 241 | mousestate25 + topidmouse25 |
| 锁屏态 B 键盘/AX 子集（111 例） | 68 same / 14 stable / 6 timing / 17 noisy / 6 order-sensitive。14 个 stable 全是锁屏态 AX 伪差（两侧同为 `ref 不可得`）；6 个 timing 是 dt 0/1ms 量化噪声（见 findings 口径修正三） | topidmouse25 + jpegq25 |
| `cursorPoint` 配对（光标停在 321.25,123.5） | 官方与我方定版产物逐值相同 | cursor25 |
| 矩阵新增 B 层用例 | `mouseDownUp/{double-down, click-while-held, drag-while-held, scroll-while-held, move-while-held, up-after-click, right-while-left-held}`、`dragDuringHold/subject`（8 例，待解锁空闲时 b-front 验证） | — |

## 八、诚实登记

- **真实事件序列未验**：上面的对照是返回值与我方干跑日志；测试靶前台的真实事件（type 5 的 hover、按住时的
  拖拽事件、drag 时序、新事件源下的 ToPid 投递）要等解锁空闲屏跑 b-front / B 层 `mouseDownUpToPid/*`。
- **PiP 面板活跃路径只有 [S]**：握手重写的运行时对照需要面板在场（C 层），本批未跑；无面板路径两稿同为 0。
- **幽灵光标开启态只有 [S]**：`moveTo`/`moveToPid` 不发真实事件、drag 幽灵轨迹、down/up 同步幽灵，均未实测。
- **键盘冷启动并发竞态**：`probe-slots typeV` 冷启动首轮官方 6–8 个 `rejected`、我方恒 1 个（预热后两侧等价）。
  不是行为缺口：官方在包装函数（JS 线程）里对每个字符预解析键码，300 字符约 0.57ms/次，worker 被排队的时刻
  天然错开；我方把解析放在 worker 闭包里（包装 ~17µs），worker 几乎同时起跑，撞上前一个 0.65ms 的持锁窗口。
  属内部结构带来的亚毫秒级竞态差异，不改已充分验证的打字路径。
- `ghostMove(NaN,…)` 两侧同样崩溃在 `UpdateGroupLayout`（CALayerInvalidGeometry）。用户裁定（2026-11-25）
  「按官方的来」：保持同崩，不加 NaN 守卫。
- 手势处理器 `handleInteractionEventType:event:` 的 matched 位与手势源记录（官方 +0xfc0）：本文成文时未实现，
  后由 `batches/pipgesture25-batch25.py` 整函数还原（见 pipgesture25-batch25.md）。
- `PostToPidMouseEvent` / `PostToPidMouseEventMod` 保留给 `dragToPid` / click 窗口系等既有调用方。
