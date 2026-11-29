# 批次 25 · hold 族四处时序：keyDown/keyUp 多余的尾部 20ms、holdKeyGlobalAsync 改回共用 HoldKeyChordGlobal、ToPid hold 闭包补收尾 20ms 与计时起点

日期：2026-11-25。执行者：主会话。补丁（按应用序）：

| 补丁 | op | 内容 |
|---|---:|---|
| `batches/holdasync25-batch25.py` | 5 | 全局键盘两处（§一–§五） |
| `batches/holdpidtail25-batch25.py` | 2 | ToPid hold 闭包两处（§六） |
逐地址的官方证据在补丁 docstring 与各 op 行内注释，本文只列差距、修前修后与验证。

## 一、怎么发现的

批次 25 解锁屏终验 b2-front（141 例）判级只有 4 个 `timing`，stable 0。但按测试靶原始事件日志的 dt 逐例看，
有两族是四轮都同向的节拍差，被归到了 `noisy`（两侧各自有几毫秒抖动）：

| 用例 | 官方（四轮） | 我方修前（四轮，构建 cd786a3e） |
|---|---|---|
| `keyDownUpGlobal/a` 按下→抬起 | 10 / 12 / 11 / 11 ms | 30 / 36 / 33 / 34 ms |
| `keyDownUpGlobal/ctrl` | 9 / 14 / 10 / 10 ms | 33 / 32 / 32 / 32 ms |
| `holdKeyGlobalAsync/a/40`（请求 40） | 44 / 45 / 44 / 40 ms | 36 / 36 / 35 / 35 ms |
| `holdKeyGlobalAsync/cmd/150`（请求 150） | 153 / 150 / 155 / 147 ms | 145 / 148 / 152 / 148 ms |
| `holdKeyGlobal/shift/120`（同步，对照） | 124 ms | 122 ms |

`keyDownUpGlobal` 十例全部同向；`holdKeyGlobalAsync` 实际按住时长一律比请求值短 1–10ms，官方一律长 3–9ms；
同步 `holdKeyGlobal` 没有系统差——差别只在异步路径。

## 二、差距与官方证据

1. `PostChordHalfGlobal`（`keyDownGlobal` / `keyUpGlobal` 消费）尾部多一句 `sleep_for(20ms)`。官方
   `PostChordHalfGlobal@0x51d50` 全函数与两个包装 `KeyDownGlobal@0x264d8` / `KeyUpGlobal@0x2679c` 没有任何
   sleep / 时钟调用（lldb 逐条）。这是我方全部睡眠里唯一一处没有 `[S]` 地址的（相邻的 0x2294c / 0x22a08 /
   0x221b4 都有）。
2. `HoldKeyGlobalAsync` 我方另写了一段异步序列（gongren-batch14 形）。官方闭包 `operator()@0x516ec-0x51728`
   全文六条指令：取捕获的毫秒时长 ÷1000 → 尾调 `HoldKeyChordGlobal(key, d, session)`——同步与异步共用同一个
   函数，时长在 worker 按下之后才起算。我方三处偏离：
   - 截止点在包装函数入队前取 `now+d`，worker 排队延迟把按住时长吃掉几毫秒；
   - 每个修饰键 down/up 后各睡 20ms（官方无逐键 pacing）；
   - 缺收尾 20ms（0x511f0）。
   另：我方包装点的「单槽」拒绝（`g_globalHoldActive` → 立即 false）官方没有——并发序列由 `InputWorker::Execute`
   的共用闸 `try_lock` 拒（非 Verified 落定 false），可观测面相同；取消不再经自建全局槽标志，走
   `HoldKeyChordGlobal` 内 `WaitForInputHold` 谓词（关队列字节 / 会话取消集，取消函数既有的写入与 notify）。

## 三、修改（5 op）

| op | 内容 |
|---|---|
| HA25-1 | `PostChordHalfGlobal` 去掉尾部 20ms，声明处注释勘正 |
| HA25-2 | `HoldKeyGlobalAsync`：状态槽声明、`ReleaseGlobalModifiers`、手写序列整体退役；闭包尾调 `HoldKeyChordGlobal` |
| HA25-3 / 4 | `CancelPendingInputHolds` / `CancelInputHoldsForSessionNapi` 去掉全局槽取消块 |
| HA25-5 | 取消函数注释里「全局槽等价承载」表述勘正 |

## 四、验证（构建 215bfc11，2026-11-25 解锁空闲屏，`/tmp/cua-parity/runs/hold1`）

37 例：same 9 / noisy 25（全是 timing-only）/ timing 3 / order-sensitive 1，stable 0、diff 0。

| 观测 | 官方（四轮） | 我方修后（四轮） |
|---|---|---|
| `keyDownUpGlobal/a` 按下→抬起 | 8 / 8 / 10 / 6 ms | 8 / 8 / 5 / 7 ms |
| `keyDownUpGlobal/ctrl` | 6 ms | 6 ms |
| `keyDownUpGlobal/shift` / `return`（两轮） | 7、8 / 8 ms | 7、8 / 7 ms |
| `holdKeyGlobalAsync/a/40` | 39 / 45 / 44 / 40 | 45 / 45 / 40 / 41 |
| `holdKeyGlobalAsync/cmd/150` | 151 / 155 / 152 / 147 | 149 / 152 / 138 / 156 |
| `holdKeyGlobalAsync/shift/120` | 118 / 117 / 125 / 125 | 121 / 121 / 125 / 120 |
| `holdKeyGlobalAsync/return/200` | 203 / 203 / 198 / 201 | 202 / 199 / 203 / 202 |
| `holdKeyGlobalAsync/a/400` | 401 / 405 / 400 / 399 | 402 / 406 / 402 / 403 |
| `holdKeyGlobalAsync/cmd+shift/150`（新增） | cmd↓ shift↓(0–1ms) → 150–152ms → shift↑ cmd↑(0–1ms) | cmd↓ shift↓(0–1ms) → 150–153ms → shift↑ cmd↑(0–1ms) |
| `holdKeyGlobalAsync/cmd+a/150`（新增） | cmd↓ → a↓ → 145–152ms → a↑ → cmd↑ | cmd↓ → a↓ → 154–155ms → a↑ → cmd↑ |
| `holdKeyGlobalAsync/overlap`（新增） | 300ms hold 在途时再起异步 hold 与同步 hold：后者 false，日志只有第一对 down/up | 同 |
| `holdKeyGlobalAsync/cancel-midway` | 109 / 115 / 111 / 113 | 115 / 107 / 114 / 113 |
| `holdKeyGlobalAsync/cancelPendingHolds` | 110 / 113 / 112 / 114 | 114 / 114 / 113 / 114 |

三个 `timing` 判级复核：`holdKeyGlobal/a/0` 我方 up dt 5 / 1 / 0 / 1、官方 0（0/1ms 量化噪声，见口径修正三）；
`holdKeyGlobalAsync/shift/120` 两侧自噪音区间重叠（官方 117–125、我方 120–125）；`keyDownUpGlobal/cmd+shift`
两侧 4–9ms 同档。

## 五、诚实登记

- `holdKeyGlobalAsync` 的「单槽」拒绝是我方旧有自建机制，官方没有；去掉后并发由 worker 闸拒，新增的
  `overlap` 用例覆盖了「异步在途 + 异步 / 同步」两种并发，但「同步 hold 在途 + 异步」未单独建例。
- 修饰键 pacing 差异只有带修饰键的和弦 hold 覆盖（cmd+shift、cmd+a）；三修饰键以上未建例。

## 六、ToPid hold 闭包两处时序（`batches/holdpidtail25-batch25.py`）

### 怎么发现的

定版 e56aec61 之后的锁屏态 B 子集（`/tmp/cua-parity/runs/lk-b3`，121 例）里 `holdKeyToPid` 一族判了 7 个
`timing`。按 dt 四轮看：目标实测的按住时长官方 = 请求值 + 7~8ms、我方 + 3~4ms，两侧各自确定。写了个连发探针
（`/tmp/cua-parity/probe-tp.mjs`：同一宿主连发 15 次 `holdKeyToPid(a, 0.04s)`，读测试靶原始事件日志的绝对
时间戳）把首调与稳态分开，问题其实是两件事：

同一宿主连发 15 次：

| | 目标实测 down→up（稳态） | 调用总时长（首两调） | 调用总时长（稳态） |
|---|---|---|---|
| 官方 | 38–47 ms | 123 / 82 ms | 66–70 ms |
| 我方修前 | 36–46 ms | 85 / 66 ms | 41–46 ms |

每进程只调一次（各 6–8 个新进程）：

| | 目标实测 down→up（首调） |
|---|---|
| 官方 | 40–47 ms（≥ 请求值） |
| 我方修前 | 31–38 ms（短于请求值 40ms） |

### 差距与官方证据

1. **没有收尾 sleep**：调用总时长稳态差 25ms——官方 ≈ 按住 43 + 收尾 20 + 4，我方 ≈ 按住 43 + 1。官方闭包
   0x4cfdc–0x4cfec 在释放按键之后**无条件** `sleep_for(0x1312d00 = 20ms)` 再返回（等待成功与被取消两条路径
   在 0x4cfdc 汇合）。可观测后果：`holdKeyToPid` 的 promise 我方比官方早约 20ms 落定，连发时下一次输入紧贴
   抬键，官方有 20ms 间隔。这一行在首轮 sleep 站点对账里就显示「官方 1 我方 0」，当时被我误归因为辅助函数差异。
2. **计时起点早了**：我方闭包在 down 投递**之前**算截止时刻；官方在 down 之后、`WaitForInputHold` 内取
   now（0x4d3a4）。稳态下 down 路径只要 0.1ms 看不出来；首次调用时 down 路径是冷的（几毫秒），按住时长被
   吃短。矩阵每例新宿主，看到的就是这个首调形态。

### 修改（2 op）

| op | 内容 |
|---|---|
| HT25-1 | `QueueHoldKeyToPid` 的 perform 闭包：`PostKeyChordToPidUp` 之后 sleep 20ms 再返回 |
| HT25-2 | 截止时刻挪到 down 投递之后、取得注册表锁时计算（`e->deadline`；注册表里这个字段只有这一处读者） |

### 验证（构建 18e940d0）

| | 连发 15 次调用总时长（稳态） | 连发 down→up | 每进程 1 次 down→up（8 个新进程） |
|---|---|---|---|
| 官方 | 66–70 ms | 38–47 ms | 40–44 ms |
| 我方修后 | 65–73 ms | 43–49 ms | 38–46 ms |

锁屏态 B 子集没有在 18e940d0 上整套重跑（之后屏幕解锁、用户在场）；只单跑了 `holdKeyToPid/a/0p04`：
`timing` → `noisy`（官方 timing-only、我方 exact）。定版 e56aec61 上那一轮的 121 例：same 79 / stable 3
（全是锁屏态 AX 伪差）/ timing 10 / noisy 21 / order-sensitive 8。10 个 timing 里 4 个是 0/1ms 量化噪声（三个
`pressKeyToPid*` 与 `holdKeyToPid/a/0`），6 个是本节的 hold 族真实时长（`a/0p04`、`shift/0p12`、
`return/0p2`、`cmd/0p15`、`a/0p4`、`shift+a/0p1`）。

### 诚实登记

- 官方首调分布里 matrix 测到的 +7~8ms（48ms）在连发探针里没有复现（首调 40–47ms），差异来源未定位
  （矩阵每例新宿主之外还有诱饵激活等前置步骤）；修后两侧在同一探针条件下同分布。
- 取消路径（`cancel-midway` 等）的收尾 sleep 靠静态依据（两条路径汇合于 0x4cfdc），没有单独计时验证。
