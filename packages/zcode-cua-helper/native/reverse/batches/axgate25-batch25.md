# 批次 25 · 未授权态（辅助功能不受信）门对齐 + Probe 官方形——axgate25-batch25.md

日期：2026-11-24。执行者：主会话。补丁：`batches/axgate25-batch25.py`（24 组 op）。

「未授权态」= 进程没有辅助功能信任（`AXIsProcessTrustedWithOptions` 为 false）。这是真实产品场景：
Helper 首次启动、用户尚未在系统设置里勾选授权时，全部导出都跑在这个状态。此前我方多数输入
导出没有信任门——未授权时照样返回 true 并真的发事件。

---

## 一、取证环境

- 全程锁屏态（`CGSSessionScreenIsLocked=True`，前台 loginwindow）。
- **无信任宿主**：`xcrun lldb --batch -o run -- node <脚本> <addon>` 启动的进程拿不到辅助功能
  信任（responsibility 归 lldb）。两侧各跑一遍，逐行对照落定值。
- **我方干跑沙箱构建**（`/tmp/batch25-dry`）：生成源码原样拷到沙箱，追加一个只在沙箱存在的
  `interpose.mm`——链接期定义同名 `CGEventPost`，吃掉我方全部全局投递调用点
  （`dyld_info -fixups` 里 `_CGEventPost` 已无 CoreGraphics 绑定，仅剩 `_CGEventPostToPid`），
  只向 stderr 写 `DRYRUN` 行、不投递。`CGEventPostToPid` / SkyLight 定向投递不拦（只到测试靶）。
  用途：全局注入族在我方侧跑时，万一某导出缺门走到投递，也只留日志，不会落到 loginwindow。
  阳性对照（可信宿主 + 干跑构建）：moveTo/clickAtPoint/mouseDown/Up/pressKey/typeText/
  drag/scrollAt/holdKey/keyDownUp 共 14 条 `DRYRUN CGEventPost`，类型 1/2/5/6/10/11/12/22 全现。
- 脚本：`/tmp/cua-parity/repro-untrusted3.cjs`（场景 pid / order / global / misc / last）、
  `run-untrusted3.sh`（每侧每场景新开一个测试靶）、`cmp3.sh`（测试靶 pid 归一后 diff）。

---

## 二、实测（修前，[E] 无信任宿主）

| 导出 | 官方 | 我方（修前） |
|---|---|---|
| `typeTextToPid` / `pressKeyToPid` / `holdKeyToPid` | promise `false` | promise `true`（并真的发了事件） |
| 三个 `*ToPidVerified` | `{ok:false,error:"rejected"}` | `{ok:true,error:null}` |
| `moveToPid` / `dragToPid` / `scrollToPid` | `false` | `true` |
| `mouseDownToPid` / `mouseUpToPid` | `false` | `true` |
| `mouseDown`/`mouseUp`(button)、`clickAtPoint`、`scrollAt`、`drag`、`dragAsync` | `false`（dragAsync = promise false） | 无门 |
| `moveTo` | `false` | 无门（干跑沙箱复测时才暴露，见 §五） |
| `captureApp` / `captureAppAsync` / `captureAppDiagnostic` | `null` | 返回对象 / 继续执行 |
| `policyIdentityAtPoint` | `null` | 继续执行 |
| `activateWindow` | `false` | 继续执行 |
| `probeAccessibilityStatus` | `{"ok":false,"axError":"api_disabled"}` | `{"ok":false,"axError":null}` |

后台会话族（`beginBackgroundWindowInputDetailedAsync` → `reason:"accessibility_untrusted"`、
`mouseDownToWindowDetailedAsync` → `delivery_state:"definitely_unsent"`）与 `clickElementAtPoint`
（`{ok:false,method:"not_trusted",pid:0}`）修前已一致，本批未动。

---

## 三、官方门序（[S] 反汇编 + [E] `order` 场景）

类型/元数校验（TypeError）→ 数值校验（pid<1 / 坐标有限 / 点击次数 1..3 → TypeError）→
**AX 信任门** → 枚举校验（按钮名 / 方向名）。

未授权时 `mouseDown("thumb")` 返回 `false` 而非 TypeError（信任门先于枚举）；`mouseUp("x")` 仍
TypeError（枚举先于信任门）。`moveTo@0x1ade8`：类型校验 → `isfinite`（0x1b2e8 TypeError）→
`OptionalGhostTarget*` 解析（0x1b1c8 / 0x1b1d8，非 number → 0 不抛）→ 0x1b1e0–0x1b244 信任门
（`cbnz → 0x1b394` Boolean false）→ 投递。

Verified 门序：`text_too_long` → `invalid_target`（bundle 空 / pid<1）→ AX 信任门 `rejected` →
`cancelled` → `input_busy` → bundle 比对 / 和弦校验（关队列后未授权：官方 `rejected`、我方修前
`cancelled`）。

---

## 四、`probeAccessibilityStatus` 改官方形

旧稿只回 `AXIsProcessTrustedWithOptions(nullptr)`（`axError` 恒 null）。官方
`ProbeAccessibilityStatus@0x5c78`（12 条）= 尾调 `AxOutcome(env, r & 1, (AXError)(r >> 32))`，
`r = RunAccessibilityProbe()@0x27a28`（274 条）；候选 λ `$_0::operator()@0x27e70`（117 条）：

- 候选 pid（int32 向量）= 前台应用 → 首个 Finder（`com.apple.finder`，命中即止）→
  `activationPolicy == Regular` 的应用（循环头 `size() > 4` 即止）；λ：nil / `isTerminated` /
  pid<1 / pid==getpid / `size() > 4` 任一 → 不入；`std::find` 已有 → 不入。
- 探针：`AXUIElementCreateApplication`（null → 跳过）→ `SetMessagingTimeout(0.75f)` →
  `CopyAttributeValue("AXRole")`：err≠0 或值 null → 不成功；`CFGetTypeID == CFStringGetTypeID`
  且 `CFEqual "AXApplication"` → 成功；释放值 → `SetMessagingTimeout(0.3f)` → 释放元素。
- 成功 → `(0<<32)|1`；err == `cannot_complete`(-25203) → 即止；否则记 err（err == 0 →
  `attribute_unsupported`(-25204)）继续下一个（末次胜出）。返回 `(err<<32)|ok`；
  无候选 → `(failure<<32)|0`。

旧稿 `RunAccessibilityProbe` 是「应用项谓词零调用」桩（b22d1，只为占符号面），本批换官方形实现
并由 Status 消费。符号面随之与官方逐枚一致：`RunAccessibilityProbe` + λ `$_0clEP20NSRunningApplication`
+ `ProbeAccessibilityStatus` + `AxOutcome`；旧桩多出的 `$_0::__invoke` 与 `kRunAccessibilityProbeKeep`
两枚消失。

| 状态 | 官方 | 我方（修后） | 我方（修前） |
|---|---|---|---|
| 授权（锁屏） | `{"ok":true,"axError":null}` | 同 | 同 |
| 未授权 | `{"ok":false,"axError":"api_disabled"}` | 同 | `{"ok":false,"axError":null}` |

---

## 五、修改（24 组 op）

- **AG25-A（×13）** 按 TypeError 文案定位，在数值/类型校验块之后插入信任门（缩进对齐外层 `if`）：
  `mouseDownToPid` / `mouseUpToPid` / `moveToPid` / `dragToPid` / `scrollToPid` / `mouseDown`（类型后、
  枚举前）/ `mouseUp`（枚举后）/ `clickAtPoint` / `scrollAt` / `drag` / `dragAsync`（promise false）/
  `policyIdentityAtPoint`（null）/ `moveTo`。
- **AG25-B** `AxTrustedNoPrompt` 前向声明（定义点之前的 `PolicyIdentityAtPoint` 使用）。
- **AG25-C** 键盘：`QueueHoldKeyToPid` / `QueueTypeTextToPid` / `QueuePressKeyToPid` 包装层
  promise false；三个 Verified 变体在 `pid<1 → invalid_target` 之后、bundle 比对之前 → `rejected`。
- **AG25-D** 截图家族 null（`CaptureApp` / `CaptureAppDiagnostic` 同步 null，`CaptureAppAsync`
  resolve null）；`ActivateWindow` false。
- **AG25-E** `RunAccessibilityProbe` 官方形实现 + `ProbeAccessibilityStatus` 改尾调形（前向声明
  `RunAccessibilityProbe` 与 `AxOutcome`）。

全局键盘四面（`typeTextGlobal` / `pressKeyGlobal` / `keyDownGlobal` / `keyUpGlobal`）的信任门
与 `holdKeyGlobal(Async)` 在更早的批次已有，本批复测确认一致。

---

## 六、复测（锁屏态，无信任宿主，[E]）

`/tmp/cua-parity/runs/untrusted25/`。每侧每场景新开一个测试靶，测试靶 pid 归一后逐行 diff：

| 场景 | 形态数 | 差异行 | 我方 DRYRUN 投递 |
|---|---|---|---|
| pid（定向 / 后台会话 / 截图 / 激活 + 读面） | 54 | **0** | 0 |
| order（类型 → 数值 → 信任门 → 枚举） | 52 | **0** | 0 |
| global（全局注入族） | 27 | **0** | **0** |
| misc（ghost / PiP / 激活门控 / 会话槽 / 身份签名读面） | 58 | **0** | 0 |
| last（`terminateApplicationVerified`） | 2 | **0** | 0 |

合计 **193 形态两侧逐值一致**（键盘层重排、axread25 合入后用最终构建复测，仍是 0）。`global` 的第一轮复测是 26/27：`moveTo` 官方 false、我方走到投递
（被干跑拦下并留日志）——即 §五的第 13 门，补门后 27/27。

`last`：`terminateApplicationVerified(测试靶, 正确 bundle)` 两侧都返回 `true` 并真的终止了测试靶
（走 `NSRunningApplication` 不需要辅助功能信任），死 pid 两侧 `false`。`activateApplication(pid)`
两侧都 `true`——官方这两处没有信任门。

---

## 七、构建与门禁

`generate-mac-rebuilt.py --verify` 7 文件门全绿、136 导出；node-gyp make rc=0、0 error；产物
1,059,656B；链接门禁 `parity/linkgate.mjs` 动态查找符号 98（系统 98 / 内部 0）。

---

## 八、诚实登记

- **官方侧「未授权不投递」没有直接观测**：干跑只装在我方构建上；官方侧的依据是 [S]（各函数
  信任门调用在 `CGEventPost` 之前）与官方侧返回 false。曾尝试做一个可信侧会话事件拦截器
  （active tap 只吞名单 pid 的合成事件）作为双侧通用的观测/安全网，但锁屏态下会话级合成事件
  整体不流动（可信进程投 mouseMoved + Shift：tap 零回调、光标不动），该仪器在锁屏态无效，
  留待解锁后再验（`/tmp/cua-parity/catcher.swift`）。
- 官方 `Queue*ToPid` 包装层还有 8 槽会话计数门（≥8 → `input_busy`），属 ghost 会话域，本批未做。
- `holdKeyGlobal` / `holdKeyGlobalAsync` 缺/空串时官方回取实况修饰键（0x1cbbc–0x1cbc8），
  本仓沿 `flags=0`（既有登记的行为分歧，非本批）。
- 手工清单漏了 `displays`：矩阵加 `--untrusted`（两侧宿主经 lldb 启动、请求走 FIFO、我方用干跑构建）
  之后跑全量 A 层才抓到——无信任宿主里官方照常返回显示器列表，我方因多一道屏录预检门返回空数组
  （`batches/displays25-batch25.py`，见 parity-findings G21）。全量结果：136 导出 25,489 形态，
  除 `displays`（已修）与 1 个窗口快照瞬时差外全部相同。
- 锁屏态下 AX 树不可用，未授权态里依赖 AX 读的导出（`elementAtPoint` / `listWindows` /
  `policyIdentityAtPoint`）两侧都是 null，这只验证了「门在最前面」，不覆盖门后的分支。
