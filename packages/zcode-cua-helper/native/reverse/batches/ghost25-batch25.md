# 批次 25 · Ghost 虚拟光标域——ghost25-batch25.md

日期：2026-11-24。执行者：补丁由 ghost 域专员编写（专员在收尾阶段因使用限额中断），主会话核对、
合入、补证据文档并做状态机场景复测。补丁：`batches/ghost25-batch25.py`（生成器源码面 50 op +
ghost 域 C-ABI 面 7 op）。取证链以补丁 docstring 与各 op 的行内注释为准（`[S]` 地址 = 官方
`ax_native.node`（sha `cfb4cd98…`，即 ZCode 4.0.0 随包 Helper 的 addon；此前
标「3.19.1」是沿标，勘误见 axread25-batch25.md 基准段）的 arm64 vaddr），本文只做索引与复测记录。

---

## 一、行为轴根因（扩展矩阵 C 层曾报 11 例 stable）

| C 层用例 | 官方证据 | 修前 |
|---|---|---|
| `move` / `move-frac` / `move-twice`（像素差 6.1%） | `GhostState` 的 x/y 由层位置反推（`$_0` 0x6a198：`[groupLayer position]` + 窗帧） | 直读 `motion.pos`，落点亚像素差 |
| `move-second-display` | `windowFrame = screens[max(def.screenIdx,0)]`（0x6909c）；`windowOrderedIn = [screens[0].win isVisible]`（0x68c30） | 标志位 |
| `enabled-gate` | `begin_action_session_impl` 先建组后 `EnsureGhostInit`（0x5da84→0x5db5c），`EnsureInit` 尾 `RebuildScreenWindows` 对既有组 `AttachGroupToScreen` → `screenIdx=0` | 顺序相反，恒 -1 |
| `beginActionWithTitle` / `multi-cursor` / `turn-end-remove-fresh` | NAPI `GhostBeginActionWithTitle` = 尾调 `_ghost_cursor_update_badge`（0x650b4，建组不 init、不显示、multi 门） | 自建「隐藏组」路径 |
| `beginAction-with-move` | settle 终止阈值 0xa5170 = (2.0, 0.3)（`Tick` 0x71828–0x71844） | 历史拟合值 3.0，提前终止 |
| `action-kinds` | `update_badge` / `end_action_session` / `GhostInit(!screens.empty())` 组合 | — |
| `request-session` / `showFocusRect` | `_ghost_cursor_show_focus_rect` 首行 `GhostCursorOverlayEnabled` 门（0x61cac） | 无门，禁用态仍画框计 ripples |

专员交付前的形态电池：190 形态对官方只有 1 处不同（`ghostBeginAction([0])` 官方 true、我方 false——
官方门是 `argc ≥ 1` 且首参为 number，不是 `≥ 2`），该修正已在合入的补丁里（`GhostBeginAction@0x65e84`）。

## 二、代码轴（`/tmp/cua-parity/codeparity-ghost.md`，32 函数）补齐项

泵四 handle 一次 init（`EnsureAppKitPump` 0x5cefc）、停泵公共谓词（9 处内联同式）、`HideGroup` 全量
（0x62cac）、`IdleScanTimer` 续约重挂 + 尾停探测（0x70204）、`GhostClickRippleInternal` 启泵 +
pendingFx（0x5f83c）、`GhostState` 23 键逐源（0x68060）、`OverlayEnabled` 惰性 env 缓存
（0x5d2ac）、各 NAPI 包装的参数门与尾调面；`_ghost_*` C-ABI 面 22 枚里的 7 枚
（`ensure_nsapp` 离主封送后重入、`pump_acquire` / `pump_release` / `is_ready` / `get_position`、
action / session / hide / focus-rect）。

跨域动到的两行：`presentFrame:` 的 NSImage 参数、`buildPanelOnUI:height:` 退役、
`PipRasterizeTestImage` 移除（PiP 域复核过）。

## 三、复测（主会话，解锁态，2026-11-24）

### 3.1 状态机场景探针（`/tmp/cua-parity/probe-ghostscen.cjs`，每场景全新进程，逐调用 / 逐采样打印
`ghostState` 选定键，两侧 diff，调用耗时归一）

| 场景 | 行数 | 差异 |
|---|---|---|
| `forms`（23 个 ghost 导出 73 种实参形态的返回值 + 末态） | 74 | 1（见下） |
| `enabled-gate`（未启用 beginAction → 启用后 begin/end） | 11 | 0 |
| `title`（`beginActionWithTitle` + `moveTarget` 时间轴） | 15 | 0 |
| `multi`（双会话、turnEnd、removeSession 后新起） | 16 | 0 |
| `focus`（禁用态 showFocusRect → 启用后 focusRect / clickRipple 涟漪时间轴） | 18 | 0 |
| `kinds`（kind 0/1/2/3、hide、init 幂等） | 22 | 0 |
| `move`（带小数的移动、二次移动、负坐标） | 29 | 5 行：动画中途采样点 |

- `move` 的 5 行全部是动画进行中的采样（`+40ms` / `+120ms` / `+300ms` 的中间位置），各次移动的
  终点（`+1500ms` / `+2000ms`）两侧逐值相同。探针按墙钟采样，采样点相对 16ms 泵的相位每次不同，
  中间位置本来就会差几个像素。
- `forms` 的 1 行是 `ghostMove(NaN, 2)` 之后的末态（见 §四）。

### 3.2 未授权态

未授权态清点里 `ghostInit` 官方 false、我方 false（修前我方 true，专员交付时登记为跨域观察），
`ghostSetEnabled` / PiP 各形态两侧一致（见 `batches/axgate25-batch25.md` 的 `misc` 场景 58 行）。

### 3.3 构建与门禁

合入后沙箱构建 `/tmp/batch25-pip/pip25.node` 时代即过 linkgate；最终仓库构建（全部批次 25 补丁）
1,056,056B，`parity/linkgate.mjs` 动态查找符号 98（系统 98 / 内部 0），导出面 136。

## 四、诚实登记

- **C 层（真实开窗 + 截图像素）没有复测**：C 层用例要求诱饵靶在前台，机器有人用时不能跑。
  §3.1 只覆盖数值状态面，像素面（精灵渲染、落点像素、副屏）要等空闲后跑 `--tiers C --only C/ghost/`。
- **`move-second-display` 本机没有副屏样本**：`screenIdx` 的副屏分支只有 [S]。
- **`ghostMove(NaN, …)` 两侧都会崩**：原始事件探针里官方和我方都在 `UpdateGroupLayout` 抛
  `CALayerInvalidGeometry`（层位置含 NaN）终止宿主——官方同一条路径，我方未加防护以保持一致。
  这是官方的健壮性缺陷（非法坐标直接带走 Helper 进程）。要不要在我方加有限性门属于有意偏离，
  留给用户裁定。§3.1 `forms` 的那 1 行差异是崩溃前的 NaN 污染末态，无意义。
- 专员中断前没写证据文档，本文件是主会话按补丁 docstring 与行内注释整理的；各 op 的逐条证据
  没有逐条二次核对。
- `ghost25` 动过 PiP 域的两处交互面（`presentFrame:` 参数、`buildPanelOnUI:height:` 退役），
  PiP 交互 / 监控域本身本批没有做。
