# 批次 26 · 第三、四轮：PiP 视图三处、光标运动数学与两处仪器勘正（G45–G48）

日期：2026-11-26。执行者：主会话。补丁（anchor replace，`--check` 三态）：

| 补丁 | op | 内容 |
|---|---:|---|
| `batches/pipclose26-batch26.py` | 5 | 关闭按钮视图按官方 `ZcPipCloseButtonView` 四方法重写；退役 tracking area、target/action、`mouseDown:` |
| `batches/pipimage26-batch26.py` | 2 | `setImageScaling:` 的枚举值 `NSImageScaleProportionallyDown`（0）→ `NSImageScaleAxesIndependently`（1，官方立即数） |
| `batches/pippump26-batch26.py` | 8 | PiP 交互发布链退役「无泵宿主」分支（挂起登记、`isRunning` 门、同步查询加 `usleep` 递归重试），回到官方无条件异步链 |
| `batches/ghostmotion26-batch26.py` | 3 | 光标运动数学：`PointAt` 基函数结合序、`SampleAtDistance` 退化分支朝向、`MoveTo` 的 `fmaxnm`（第四轮） |

逐地址的官方证据在各补丁 docstring 与 op 行内注释，本文只列发现过程、取证、修前修后与验证。

产物：第三轮 `d4ce55c8…`，第四轮（终版）`485325d4…`（均 1,053,752B，136 导出；生成器在第二批 35 个补丁哨兵之上再加 4 个）。

## 一、怎么发现的

第二轮构建 361cb9d8 的解锁屏 C 层 70 例判出 15 例 stable。把 `runs/c26-all/report.json` 里的 `pix` 条目
（引擎解码后的像素差统计）按「首个差异像素坐标 + 差异像素数」分组，发现只有三种签名：

| 签名 | 命中用例 | 首个差异像素 |
|---|---|---|
| 416 px，右上角 22×22 | verified-async、composite ×2、legacy-deadWid | (291,6) / (297,6) |
| 整面内容不同 | legacy 320×230（15%）、default-size / zero（29%）、tiny（65%）、huge（61%） | (319,5) / (5,0) / (42,0) |
| 只差面板 x/w（4781/319 vs 4780/321），像素同上 | composite ×2 | — |

面板截图原文都留在 `runs/c26-all/shots/sys-<wid>-<pid>-<ts>.png`（`shotWindow` 落盘后没有删），用 sha 能对回
报告里的 `["buf", 字节数, sha8, …]`——所以三组都能离线做像素分析，不需要屏幕。

## 二、差距与官方证据（摘要）

| 编号 | 现象 | 官方 | 我方修前 |
|---|---|---|---|
| G45 | 关闭按钮 | layer 圆底 α0.55 + 白色线 ×；四方法；`hitTest:` 恒 nil；无 `setHover:` 调用点 | 实心圆 α0.4 + 文本 ×；tracking area、`mouseDown:`、圆内命中 |
| G46 | 图像缩放 | `setImageScaling:1` = 两轴独立拉伸填满 | `NSImageScaleProportionallyDown`（=0） |
| G47 | 面板上屏 / 交互发布 | 首帧后 ~70–140ms 上屏并 commit | 晚 ~650ms 上屏；31 次重试全败，等下一次 JS 调用补发布 |

### 关闭按钮（G45）

符号表（nm）：`ZcPipCloseButtonView` 实例方法恰四个（`initWithFrame:`@0x72674、`setHover:`@0x727fc、
`drawRect:`@0x728fc、`hitTest:`@0x72a40），ivar 仅 `_hover`。固定串检索全二进制：
`_objc_msgSend$setHover:` 0 处（连选择子桩都没有），`mouseEntered:` / `mouseExited:` / `TrackingArea` /
`mouseDown:` / `acceptsFirstResponder` 0 处。

- `initWithFrame:`：`strb wzr`（`_hover=NO`）→ `setWantsLayer:YES` → `colorWithWhite:0 alpha:0.55`
  （x8=0x3fe199999999999a）→ `layer.setBackgroundColor` → `setCornerRadius:11` → `setMasksToBounds:YES`。
- `setHover:`：同值即返（`ldrb/cmp/b.ne`）→ alpha = hover ? 0.8（0x3fe999999999999a）: 0.55（`fcsel ne`）→
  layer 背景 → 尾调 `setNeedsDisplay:YES`。无调用点，恒 0.55。
- `drawRect:`：`[NSBezierPath bezierPath]` → lineWidth 1.8（0x3ffccccccccccccd）→ lineCapStyle 1 → 两条对角线
  （内缩 8）→ `[whiteColor setStroke]` → `[path stroke]`。
- `hitTest:`：`mov x0,#0 ; ret`。

读常量时踩了一次：`/tmp/cua-parity/dblconsts.py` 对 `mov+movk` 拼 `x8` 再 `fmov d0, x8` 的形态只取了最后一段，
把 0.55 / 0.8 / 1.8 解成 0.53125 / 0.78125 / 1.75。要看完整寄存器（三个 mov/movk 片段拼起来）。

### 图像缩放（G46）

官方 `createPanelForVerifiedMode:` 里 `0x74ec8 mov w2,#0x1 ; setImageScaling:`，全二进制只有这一个调用点。
SDK `NSCell.h`：

```
NSImageScaleProportionallyDown = 0
NSImageScaleAxesIndependently    = 1
NSImageScaleNone                 = 2
NSImageScaleProportionallyUpOrDown = 3
```

旧稿注释写的是「imageScaling 1(ProportionallyDown)」——把立即数 1 和枚举名 `ProportionallyDown` 抄在了一起，
枚举值恰好记错一位。按特征量位置量两侧截图（源窗口 600×432）：

| 面板 | 官方 | 我方修前 |
|---|---|---|
| 360×240（请求） | 蓝条 x[234,347] 宽 114；不透明 99.7% | 蓝条 x[229,334] 宽 106；左右各 13pt 透明带（alpha=0 占 7.4%） |
| 320×230（请求） | x 方向 0.6、y 方向 0.5556（两轴独立） | 等比 0.5556 |
| 1920×1080（请求） | 满铺 | 截帧按 1200×864 原样画在中间（只缩不放） |
| 800×576（请求，与源同比例） | 内容一致 | 内容一致 |

### 交互发布链（G47）

二进制事实：全二进制没有 `_objc_msgSend$isRunning` 选择子；`_usleep` 只有 4 个调用点（0x11c54 / 0x126d0 /
0x12888 / 0x7e40c 尾调 250000µs），发布路径 0x763cc-0x768a8 内没有。官方 `publish…` 是：CAS 抢面窗查询 →
UTILITY 队列块查询 → 主队列 `^commit` → **无条件** `dispatch_after(16ms, main, ^publish(gen, attempt+1))`；
`startInteractionMonitor` 的 tap 块可用后 `dispatch_async(main, ^publish)`。

## 三、关键取证

### 面板几何时间线（`/tmp/cua-parity/probe-pipgeom.mjs`）

宿主设 `ZCODE_CUA_PIP_DEBUG=1`（`PipLog` 落 `/tmp/pip-debug.log`），每 ~12ms 读窗口服务器里宿主名下面板的
几何，同时给新增的日志行打毫秒时间戳（时间相对于启动调用发出）。数字见 `parity-findings.md` §十 的表。

两侧的回弹序列相同（319→321→319→321→319，~840ms 结束），我方修前整条序列晚约 650ms。修后 legacy 上屏
218–272ms（官方 275ms）、ready 日志 223–242ms（官方 240–280ms）；verified 的回弹逐段同相。

### 主线程采样（`sample`）

- 官方：`uv__run_timers → PumpNSRunLoopTimer → PumpNSRunLoop → nextEventMatchingMask` 占 62/1550 样本
  （每拍 ~0.5ms），从不进 publish。
- 我方修前：23% 样本在 `PumpNSRunLoopTimer → PumpNSRunLoop → … → publishInteractionMonitorForGeneration:
  attempt:` 的十余层递归里（每层一个 `usleep`）。

机制：`orderFrontRegardless` 之后窗口要等下一次泵拍（CA 事务提交）才会出现在窗口服务器；我方紧接着同步查询
恒失败，然后就在 `usleep` 递归里不回事件循环——没有泵拍，窗口提交不了，查询永远失败。

### 滑行采样点的假差异（口径修正八）

见 `parity-findings.md` §十。前后对照在同一构建上跑：监视器强制同步读 8 轮，两例合计 stable 4 次、
order-sensitive 4 次、noisy 1 次；异步读 6 轮 12 次全 same。

## 四、第四轮：光标运动数学的浮点结合序（G48）

### 怎么发现的

第三轮构建在矩阵里基本收干净之后，`clickRipple` 还留一条：120ms 采样落第 8 拍，x 官方 430.4063593052903、
我方 430.4063593052904（y 相同），两轮都是。此前「56 拍位置逐位相同」是拿 `probe-ghostseq.cjs` 的 9 位小数
输出比的，分辨不出 ulp。改成逐函数对照浮点指令序列（`/tmp/cua-parity/fncompare.py`：官方 objdump 按地址段、
我方 objdump 按符号行段，去地址、保留助记符+操作数）。

### 差距与官方证据

| 函数 | 官方 / 我方浮点指令 | 结论 |
|---|---|---|
| Make、GlideSecondsPerPoint、SnapTo | 4/4、23/23、— | 一致 |
| TangentAt、HeadingAt、SpeedAtFraction | 14/14、26/26、17/17 | 一致（只有 fcsel 寄存器分配不同） |
| BuildMotionBezier | 33/33 | 一致（乘法操作数交换、调度不同） |
| PointAt | 15 / 16 | 基函数结合序不同 |
| SampleAtDistance | 50 / 48 | 退化分支朝向不同 + 内联 PointAt 同上 |
| MoveTo | 62 / 63 | `fmaxnm` vs `fcmp+fcsel` |
| Tick | 38 / 35 | 官方多一次冗余下界钳位（`fcmp #0.0; fcsel mi`），数值无影响 |

官方 `PointAt`（0x70dd8-0x70e38）：

```
70df4: fmul d2, d1, d1      ; o·o
70df8: fmul d3, d1, d2      ; o³
70dfc: fmul d4, d0, d4      ; t²
70e00: fmul d5, d0, d4      ; t³
70e08: fmul d2, d2, d6      ; (o·o)·3
70e0c: fmul d0, d0, d2      ; b1 = ((o·o)·3)·t
70e10: fmul d1, d1, d6      ; o·3
70e14: fmul d1, d4, d1      ; b2 = (t·t)·(o·3)
```

我方源码 `3 * o * o * t` / `3 * o * t * t` 左结合成 t·(o·(o·3)) / t·(t·(o·3))。改成
`o * o * 3.0 * t` 与 `3.0 * o * (t * t)` 后，`PointAt` 24/24 条、浮点指令同构（只剩寄存器分配与调度）。

`SampleAtDistance` 退化分支（0x7100c-0x7105c）：`*pos = p3`，切向 = (P2−P1)·0 + (P1−P0)·0 + (P3−P2)·3，
即 `HeadingAt(1.0)`；旧稿写成 `HeadingAt(0)`（实际不可达：弧长为 0 时不会进入滑行）。
`MoveTo`（0x71628）`fmaxnm d1, d0, d1`：`std::fmax(natural / maxGlide, 1.0)`；旧稿 `std::max`。

### 前后对照（全精度逐拍）

`probe-ghostseq17.cjs` 把每拍 x/y 按 JSON 往返精度打印，`cmpseq.py` 把两侧转成双精度位模式相减：

| | 与官方不一致的拍数（共 56 拍） |
|---|---|
| 修前 d4ce55c8，`ghostMove`，目标 (553,261) / (534,221) / (900,600) | 4 / 5 / 6（±1 ulp；(553,261) 第 16 拍 y 差 8 ulp） |
| 修前，`ghostClickRipple` (553,261) | 4 |
| 修后 485325d4，`ghostMove` ×5 个目标 | 0 / 0 / 0 / 0 / 0 |
| 修后，`ghostClickRipple` (553,261) | 0 |

## 五、验证（解锁屏）

定向（d4ce55c8）：

| 项 | 结果 |
|---|---|
| C 层 PiP 组 41 例（`--only 'C/pip/'`） | same 40 / order-sensitive 1（`start-legacy-large`，面板截图字节噪声，像素差 0）/ stable 0 / noisy 0 |
| `hide-after-move` + `move-glide-sequence`，监视器异步读，6 轮 | 12/12 same |
| C 层 70 例（管线 when-idle10） | same 65 / order-sensitive 3 / noisy 2 / stable 0 |
| R 层 104 例（管线 when-idle10） | same 102 / order-sensitive 2 / stable 0 |
| `parity-idle-watch.test.mjs` | 23/23 |

全量（终版 485325d4 + 终版矩阵，解锁屏、空闲 ≥300s，管线 when-idle11 / when-idle12）：

| 层 | 结果 |
|---|---|
| C 层 70 例 | same 69 / order-sensitive 1（`start-legacy-default-size`，面板截图 PNG 编码噪声，像素差 0）/ **stable 0** |
| R 层 104 例 | same 102 / order-sensitive 2 / **stable 0** |
| B-rest 203 例 | same 142 / noisy 39 / order-sensitive 15 / timing 7（按键抬起 dt 0–6ms 抖动）/ **stable 0** |
| B-front 146 例 | same 97 / noisy 45 / order-sensitive 3 / stable 1（`moveTo/frac`，读回竞态，见下）/ 其余 143 例 **stable 0** |

终版 C 层的第一遍（矩阵还没修自噪音比较之前）判过两条 stable：`show-after-move-then-hide`（600ms 采样落在第 34/35 拍
边上，两侧各自逐轮在翻）与 `stack-two-groups`（面板截图的两种 PNG 编码，两侧都各出现过）。查第二条时发现判级里
我方自噪音是「自己跟自己比」（恒 exact）。一并修掉：自噪音比较、两侧互换取值（`crossSideSwap`）、ghost 用例按拍 /
等停采样（`untilBeat` / `settle`）。ghost 组 29 例单独复跑 29 same。

B-front 那一条 stable（`B/moveTo/frac`）是观测竞态：`moveTo` 后立刻读 `cursorPoint`，读到的是宿主进程还没刷新的旧位置
（官方首轮读到上一例留下的 (605,1250)、换序轮读到 (553.5,261.5)，我方四次都读到准备位 (553,261)）。moveTo 族三例改成
轮询到光标落在目标点再读，定向复跑 3/3 same，两侧都落在 (553.5, 261.5)。

B-front 第二次全量（b29-front）：146 例 same 72 / noisy 61 / order-sensitive 8 / timing 4 / stable 1——`scrollAt/down`。
查清是 `scrollAt` 自身的竞态加判级盲区：滚轮事件在创建时就带上当时的光标位置，前一个移动事件还没被处理，
所以滚轮落在**调用前**的光标位置（探针每侧 40 次，两侧 40/40 都如此，无侧别差）；矩阵首跑官方先执行时光标在
别处、我方执行时已被移到滚动点，前置条件不同。判级补「单侧逐轮自变」规则（`sideFlipExplains`）。见
`parity-findings.md` 口径修正十、十一。

管线跑到 B-front 时用户回来，守卫没拦住（前台层己方全局投输入掩护了空闲时钟），手停；补第三版守卫（tap 直接
证据）后由 when-idle12 重跑 B-front 全量。见 `parity-findings.md` 口径修正九。

工程门禁（native/ax_native_mac.node 已换装 485325d4，build-cua-helper-app.mjs sha 基线升第九十六轮）：

| 项 | 结果 |
|---|---|
| 生成器 `--verify` | 7 文件门全绿 |
| check:native-interface | 136 一致 |
| check:native-link | 98 个动态查找符号（系统 98 / 内部 0） |
| 包测试（`pnpm test`） | rc=0 |
| verify:mac | rc=0（跳过 1 段：双 broker parity harness 漂移，沿旧登记） |
| pnpm lint | rc=0（817 条既有警告、0 错误） |
| pnpm typecheck | rc=2——packages/desktop 4 个错误（2×TS6305、2×TS7006，他人未提交改动的项目引用产物缺失），不在本批范围 |

干跑沙箱（`/tmp/batch25-dry`）已同步终版生成器并重建。

## 六、诚实登记

- G47 的无泵分支是旧稿里标注「等价承载」的宿主适配，前提（node 宿主无泵）在批次 13 还原泵之后就不成立了。
  同类分支本次只清了 PiP 发布链这一处（按 `_pumpless` / `pumped` / `isRunning` / `usleep` 检索，生成器里已无
  `NSApp isRunning` 式的条件分支）；provided-paste 路径里的「主队列可泵性探测」`ProbeMainPumped`（[I] 推断形态）
  没有对账——那条路径会写系统剪贴板，不进矩阵（Tier D，需用户在场授权）。
- 面板截图的 PNG 字节噪声（透明圆角像素 RGB ≤2 级抖动）会让 `start-legacy-large` 落成 order-sensitive；
  两侧自己前后都会出现，未改判级。
- `clickRipple` 120ms 采样处 x 末位的 1 ulp 差已由第四轮（G48）修掉；该例仍为 noisy，差在 370ms 的涟漪环
  渲染图（CA 动画相位），官方自己两轮也不一样。
- 官方 `ghostMove()` 首次调用多 2–5ms（冷成本），仍未定位到指令。
