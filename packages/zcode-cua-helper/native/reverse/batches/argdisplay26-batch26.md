# 批次 26 · 第二轮：参数失败形态一处、PiP 面板三处、幽灵光标两处（G40–G44）

日期：2026-11-26。执行者：主会话。补丁（anchor replace，`--check` 三态）：

| 补丁 | op | 内容 |
|---|---:|---|
| `batches/lwimplicit26-batch26.py` | 2 | `ListWindows` 与 `PipEvaluateDoubleClickActivation` 两个入口改回官方的「napi 隐式报错后继续执行函数体」 |
| `batches/pipframe26-batch26.py` | 6 | legacy 截帧 `imageOption` 改 `BoundsIgnoreFraming`；verified 请求宽高 `(w > 0) ? w : 360`；六处 `rint` → `round`；注释三处 |
| `batches/ghostglow26-batch26.py` | 2 | 光晕层 `setPosition` (55,96) → (55,98) |
| `batches/ghostpump26-batch26.py` | 2 | 停泵判定第二段补「且 alpha > 0」——`ghostHide` 后位置冻结 |

逐地址的官方证据在各补丁 docstring 与 op 行内注释，本文只列发现过程、修前修后与验证。
产物 `361cb9d8…`（1,072,344B，136 导出；生成器 35 个补丁哨兵）。

## 一、怎么发现的

- **G40**：定版 18e940d0 的解锁屏 R 层日志里 `R/listWindows/all` 值相同、官方 1595ms / 我方 1ms。
  只读探针量出官方缺参时 TypeError 在函数体跑完之后才抛。随后写 `argstyle.py` 对官方 231 个入口
  做静态清点（统计 napi_typeof、带消息的 Error::New、napi_get_value_*），这种形态只有两个入口。
- **G41–G44**：定版 5db2f04d 的解锁屏 C 层 70 例判出 16 例 stable——显示层第一次在解锁屏上拿到数据。
  把差异路径分组：只差精灵图（3 例）、隐藏后状态位置（3 例）、verified 面板尺寸 + 像素（3 例）、
  只差面板像素（7 例）。再逐组用中立工具取证：像素拆分（不透明 / 半透明）、`screencapture -l` 实截、
  逐拍位置密集采样、经矩阵宿主重放 hide 序列。

## 二、差距与官方证据（摘要）

| 编号 | 现象 | 官方 | 我方修前 |
|---|---|---|---|
| G40 | `listWindows()` 缺参 | 1607ms 后抛 TypeError，函数体照跑（pid=0） | 0ms 抛 TypeError，函数体不跑 |
| G40 | `pipEvaluateDoubleClickActivation` 参数形态 | 四参惰性 napi 隐式转换 | `IsArgNumber` / `IsArgBool` 预检（结果相同、形态不同） |
| G41 | PiP legacy 面板内容 | 满铺 320×230 | 只占 280×202、四周黑边（截帧带进窗口阴影） |
| G42 | verified / composite 异步启动，请求 320×230 | 面板 319×230 | 面板 333×240 |
| G42 | 面板尺寸取整 | `frinta`（四舍五入） | `rint`（.5 取偶） |
| G43 | 精灵图 | 不透明像素与我方逐像素相同；光晕尖点与箭头尖点重合 | 光晕低 2 个图层单位（半透明像素质心低 0.84px） |
| G44 | `ghostMove` → 600ms → `ghostHide` | 位置冻结在隐藏那一拍（第 34/35 拍） | 继续走到目标点（第 51–53 拍） |

## 三、关键取证

### 精灵图（G43）

`ghostRenderPng` 96×96 渲染图拆成不透明与半透明两部分：

| | alpha 加权质心 | 不透明像素 | 半透明像素质心 |
|---|---|---|---|
| 官方 | (53.556, 57.945) | 274 px，逐行计数与我方相同 | (53.787, 58.211) |
| 我方修前 | (53.559, 58.217) | 274 px | (53.725, 59.051) |

换 5 个目标点、3 个采样时刻（1000/1300/2000ms）偏移恒定。箭头本体一致、光晕偏低——对回官方
`BuildGroupLayers` 光晕循环，`setPosition:` 的第二个常数是 `0x4058800000000000` = 98.0，
旧注誊成 `0x4058000000000000` = 96.0。

### 逐拍运动（G44 的排除过程）

同一宿主内 `ghostInit` → `ghostMove(900,600)` → 让出事件循环轮询 `ghostState`，逐次位置变化记时刻：

- 两侧都是 56 拍，每一拍的 x/y 两侧到小数点后 9 位相同（56/56；勘正：当时写的是「逐位相同」，那是拿探针的
  9 位小数输出比的——按位模式比，每个目标有 4–6 拍差 1–8 ulp，根因与修复见 `panelview26-batch26.md` 第四轮），
  间隔 16ms，最后一拍回到目标点。
- 拍的绝对时刻两侧各有 ±1 拍抖动（同侧连跑 4 轮，最后一拍时刻差 −9.4～+9.3ms）。
- 官方 `ghostMove()` 首调 3.1–6.1ms、我方 0.8ms（首次移动的冷成本），后续两侧 0.3–1.2ms。

所以运动方程与节拍没有差异；矩阵里按固定时刻采样落在动画中段时会差一拍（`beginAction-with-move`
官方第 51 拍、我方第 52 拍）。仪器勘正：该用例采样从 900ms 改到 1000ms（动画走完之后）。

经矩阵宿主重放 hide-after-move：官方 hide 前 36 拍、hide 后 0 次变化；我方 hide 前 37 拍、
hide 后又变 18 次。对回官方停泵判定（9 处内联逐处核过结构）：moving ‖ settling 的组**且**
idle×occl > 0 才保持泵。

### PiP 面板（G41 / G42）

中立截图（`screencapture -l` 面板窗口号）：我方全黑行 (0–9)、(212–229)，全黑列 (0–19)、(300–319)，
内容只占 280×202；官方没有全黑行 / 列。蓝色高亮条我方 87px、官方 101px（源宽 188pt），比例
1.161 = (320/600) / (280/600)。对回官方 legacy 截帧调用：CGRect 走 d0–d3，整型参依次
x0=0x8（IncludingWindow）、x1=windowId、x2=0x1（BoundsIgnoreFraming）。

verified 面板：官方 320×230 → 319×230（源窗口 600×432 等比收敛）；我方 360×240 → 333×240。
对回 0x81e84：`csel w2, w26, w8, gt`。

## 四、验证（构建 361cb9d8）

不依赖屏幕的部分（2026-11-26 上午，锁屏下完成）：

| 项 | 结果 |
|---|---|
| `listWindows()` 缺参首调 / 第二次 | 1606.5ms → TypeError；9.9ms → TypeError（官方 1607ms / 9.7ms） |
| `listWindows(999999999)` 首调 / 第二次 | 1572.9ms → []；8.1ms → []（官方 1561ms / 5.3ms） |
| `pipEvaluateDoubleClickActivation` 24 种参数形态（测试钩子环境） | 与官方逐条相同 |
| 未授权态 A 层（干跑沙箱构建 1b8e19a7） | 25,489 形态全 same，diff 0、timing 0 |

依赖屏幕的部分（C 层 70 例、R 层、B 层）由管线 when-idle9 排队，等屏幕解锁且空闲后在新构建上
重跑，结果另记。在它跑完之前，G41–G44 的修复只有静态证据与上面的定向探针，**没有解锁屏的修后对照**。

## 五、诚实登记

- G40 在生产路径上只影响 `listWindows` 的非法调用（`pipEvaluateDoubleClickActivation` 是测试钩子，
  仅 `ZCODE_CUA_LIVE_NATIVE=1` 时导出）。可观测差别是非法调用的耗时与副作用（pid=0 的 warm），返回
  值相同。
- 官方 `ghostMove()` 首次调用多出的 2–5ms 没有定位到具体指令；两侧后续调用耗时同档。
- C 层里 `move-glide-sequence`、`clickRipple` 等按时间线采样的用例天然 noisy（动画中段差一拍），
  不计为差距。
