# 批次 25 · 键盘门序 / 键盘 worker / 后台会话 End 极性（主会话直做）——kb25-batch25.md

日期：2026-11-24。执行者：主会话（域专员 input25 / bginput25 因使用限额中断后由主会话接手）。
三个补丁：`kbgate25-batch25.py`、`kbworker25-batch25.py`、`bgfix25-batch25.py`。

取证环境说明：屏幕全程锁定态（`CGSSessionScreenIsLocked=True`）。测试靶 v3.2 新增文件观测面
（`--klog/--mlog/--slog/--cmd`，日志与状态直接落盘、重置走 `reset.cmd`），**不经 AX、不经任何
addon**，所以锁屏下事件日志、上屏文本、返回值都可信；不可信的只有前台归属（loginwindow 占据）
与窗口几何（会话窗口被缩放）。凡引用锁屏态实测的地方都标了「锁屏态」。

---

## 一、kbgate25：键盘定向族 `pid<1` 门与 Verified 门序

### 实测（[E] 单发对照，每形态一对全新宿主）
`/tmp/cua-parity/probe-pidgate.mjs`、`/tmp/cua-parity/probe-verified-gate.mjs`：

| 调用 | 官方 | 我方（修前） |
|---|---|---|
| `typeTextToPid(0\|-1, "a")` | promise `false` | promise `true` |
| `pressKeyToPid(0\|-1, "a")` | promise `false` | promise `true` |
| `holdKeyToPid(0\|-1, "a", 30)` | promise `false`（0.2ms） | pending |
| `{typeText,pressKey}ToPidVerified`：`bundle==""` | `invalid_target` | `invalid_target` |
| 同上：`pid<1` 且 bundle 非空 | **`invalid_target`** | **`rejected`** |
| 同上：`pid>=1` 且 bundle 不符 | `rejected` | `rejected` |
| 同上：相符 | `{ok:true,error:null}` | `{ok:true,error:null}` |

组合矩阵 36 形态里 8 处不符，全部是「`pid<1` 且 bundle 非空」。

### 修改
- KG25-1（×3）Verified 三变体：`pid <= 0 || !BundleMatches → rejected` 拆成 `pid < 1 → invalid_target`、`!BundleMatches → rejected`（`bundle==""` 分支在前面不动）。
- KG25-2（×2）`QueueTypeTextToPid` / `QueuePressKeyToPid` 闭包首门：`pid < 1 → false`。
- KG25-3 `QueueHoldKeyToPid` 入口：`pid < 1 → promise false`。

长度门顺带核实一致：上限 1024 个 UTF-16 code units（1024→true、1025→false；中文 ×1024→true、×1025→false；emoji ×512（1024 单元）→true、×513→false）。

### 复测
两个探针差异行数均为 **0**。

---

## 二、kbworker25：键盘打字/按键路径接回 InputWorker

### 实测（[E] `/tmp/cua-parity/probe-busy.mjs`、`probe-busy2.mjs`，锁屏态）
长文本打字进行中连发后续键盘操作：

| 场景 | 调用 | 官方 | 我方（修前） |
|---|---|---|---|
| typeText 在途 | `pressKeyToPid` | `false`（13ms） | `true` |
| typeText 在途 | `typeTextToPidVerified` | `{ok:false,error:"input_busy"}` | `{ok:true,error:null}` |
| typeText 在途 | `pressKeyToPidVerified` | `{ok:false,error:"input_busy"}` | `{ok:true,error:null}` |
| typeText 在途 | `holdKeyToPid` | `false` | `false` |
| typeText 在途 | `scrollToPid` | `true` | `true` |
| Verified typeText 在途 | 同上四项 | 同上 | 同上（修前全放行） |

### 根因
我方 `QueueTypeTextToPid` / `QueuePressKeyToPid` 的闭包在 JS 线程**同步直调**（生成器旧注
「本仓闭包同步直调承载」），Verified 变体直接调 `TypeTextToPidMixed` / `PostKeyChordOfficial`；
只有 hold 站点经 `InputWorker`。官方三条键盘路径的 `$_0` 闭包一律经 InputWorker
（[S] `QueueTypeTextToPid@0x4522c` ctor 调用、`0x452f4 napi_queue_async_work`；`OnOK@0x47bd4`
按 kind≠0 收口 ghost 动作），其 `Execute` 的单槽门（`try_lock` 失败 → `"input_busy"`）就是重叠
拒绝的来源。我方 `InputWorker` 已是该 worker 的忠实移植（gongren-batch14：启动期限
`input_expired`、单槽门 `input_busy`、`OnOK` 双形态），只是没接到这两条路径上。

修前的实际后果有两个：JS 线程（Helper 主线程）被整段打字阻塞；重叠的键盘操作排队到前一个
结束后放行，返回 `true`。

### 修改（5 op）
- KW25-0 新增 `QueueKeyboardInputWorker(env, perform, verified, slot, failureProbe)` 薄壳。
- KW25-1 `QueueTypeTextToPid`（普通）：闭包经 worker，kind=1。
- KW25-2 `QueuePressKeyToPid`（普通）：闭包经 worker，kind=2。
- KW25-3 `typeTextToPidVerified`：经 worker（`verified=true` → `{ok,error}` 对象面），补 ghost begin(kind=1)。
- KW25-4 `pressKeyToPidVerified`：经 worker（`verified=true`），补 ghost begin(kind=2)。

`u16>1024` 早退路径不变。worker 闭包按值捕获，`KeyboardVerifiedGateState()` 持锁，可在 libuv
线程执行。

### 复测（锁屏态）
`probe-busy2.mjs` 三个场景官方/我方落定值逐项相同（见上表「官方」列；我方延迟 8–11ms，
官方 13–16ms）。

---

## 三、bgfix25：后台会话 End 相位 2 记录条件极性

### 实测（[E] `/tmp/cua-parity/probe-bg-active.mjs`，锁屏态，测试靶状态文件时间线）
| 时点 | 官方 active | 我方（修前） active |
|---|---|---|
| Begin 前 | 0 | （继承上一轮官方留下的 1） |
| Begin 后 ~118ms 起 | 1 | 1 |
| End 后 ~0–3000ms | **1（保持）** | **0（被恢复）** |

矩阵 `B/bg/*` 的唯一残留差异即 `.view.subject.state.active 官=1 我=0`（自噪音双侧 exact）。

### 根因（[S] 官方 `EndFocusLocked@0x5aa58`）
```
5ac54 ldrb w9,[sp,#0x19]        ; 快照 frontmostMismatch
5ac5c cmp  w9,#1 ; b.ne 0x5ad1c ; 不匹配 → 跳过投递
5ac4c add  x8,x8,#0x1a0
5ac50 ldaprb w8,[x8]            ; 0xbc1a0 = setCpsActivationDisabled 位（SetCpsActivationDisabled@0x52784 内 stlrb 写）
5ac64 tbz  w8,#0,0x5ad1c        ; 位为 0 → 跳过投递
```
即仅 `frontmostMismatch && cpsActivationDisabled==1` 才加锁（`0xbc1b0` 是互斥量，不是业务
标志）投递相位 2 记录，随后固定 40ms。默认模式（未禁用 CPS 激活）官方 End **不投递任何恢复
记录**。Begin 侧对照（`0x5a888-0x5a8a4`）：`EnforceActiveState` 仅在 `frontmostMismatch &&
cpsActivationDisabled==0`（`tbnz w8,#0` 跳过）时调用——我方 Begin 极性正确，仅 End 写反
（旧稿 `!g_cpsActivationDisabled`）。

bginput25 专员把这条差异登记为「未定位」（静态面判定等价，候选是 SLPS 调用的实际副作用或
时序）。时间线采样排除了「合成激活态自行回落」；逐指令复读定位到 `tbz` 极性。

### 修改（1 op）
`EndFocusLocked`：`snap.frontmostMismatch && !g_cpsActivationDisabled` → `snap.frontmostMismatch && g_cpsActivationDisabled`。

### 复测（锁屏态，后台输入整组 40 例）
bginput25 补丁整合后、本修正前：2 例 stable（`session-click-btn`、`session-type`，差异仅 `state.active`）。
本修正后：**38 same + 1 timing + 1 order-sensitive，stable = 0**。

---

## 四、构建与门禁
三个补丁串行应用后：`generate-mac-rebuilt.py --verify` 7 文件门全绿、136 导出；make rc=0、
0 error；产物 1,064,584B；链接门禁 `parity/linkgate.mjs` 内部未定义符号 0。

## 五、诚实登记
- Verified 变体补了 ghost begin：官方 Verified 走同一 `Queue*ToPid` 包装，ghost 三连在内。锁屏态
  下 ghost 显示不可观测，这条是 [S] 对齐，解锁后由 C 层/键盘用例复测。
- 重叠拒绝的落定延迟我方 8–11ms、官方 13–16ms（libuv 线程池调度差），落定值相同。
- 官方 `Queue*ToPid` 包装层另有 AX 信任门（`AXIsProcessTrustedWithOptions`，未授权 → `false`/
  `rejected`）与 8 槽计数（≥8 → `input_busy`）：本机已授权不可达，未做；登记待未授权态对齐。
- `holdKeyToPidVerified` 的探针实参形态（`pid,bundle,"a",40,"s1"`）两侧都返回 `invalid_key_chord`，
  说明真实签名不是这个顺序，本批没有去纠正它（两侧一致，非差距）。
