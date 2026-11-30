# 批次 25 · 权限门余项：displays / clickElementAtPoint 的屏录预检门、click/drag 修饰键解析——perm25-batch25.md

日期：2026-11-24。执行者：主会话。补丁：`batches/displays25-batch25.py`（1 op）、
`batches/scgate25-batch25.py`（2 op）、`batches/mods25-batch25.py`（4 op）。

三个小补丁都来自同一轮复查：未授权态 A 层全量矩阵（抓到 `displays`）+ 代码轴重跑后逐个判读
input 域的「missing」项（其余两个）。

---

## 一、`displays` 多了一道屏录预检门【displays25】

| | 官方 | 我方（修前） | 我方（修后） |
|---|---|---|---|
| 授权宿主 | 两块屏的完整列表 | 同 | 同 |
| 无信任宿主（lldb 启动，`screenCaptureStatus()` = "denied"） | 照常返回两块屏 | `[]` | 同官方 |

- [E] 矩阵 `--tiers A --untrusted`：`A/displays (generic) forms=456 same=0 stable=60`；单发 lldb 探针
  （`/tmp/cua-parity/probe-displays.cjs`）修后两侧输出逐字相同。
- [S] 官方 `Displays@0x19908`：`napi_create_array` → `CGGetActiveDisplayList(16, …)`（失败才回空数组，
  0x199bc）→ `CGMainDisplayID` → 逐屏条目。函数体内没有任何权限门。
- 整个官方 3.19.1 二进制里，屏录预检（`CGPreflightScreenCaptureAccess`，经 dlsym 软链，0x18b94 内）
  **只有 `ScreenCaptureStatus` 一个调用方**——这是下面 §二 的依据。

## 二、`clickElementAtPoint` 多了一道屏录预检门 + 命中测试缺 0.3s 超时【scgate25】

- [S] 官方 `ClickElementAtPoint@0xe288` 主路径（0xea44–0xea90）：`AXUIElementCreateSystemWide`
  （null → `no_system_wide`）→ `AXUIElementSetMessagingTimeout(sys, 0.3f)`（0xea50–0xea60）→
  `AXUIElementCopyElementAtPosition` → err≠0 或 el==null → `no_element`。没有屏录预检。
- 我方修前：建系统级元素之前先查屏录预检，未授权直接 `{ok:false,method:"no_element",pid:0}`；
  命中测试没有 0.3s 超时（走 AX 全局默认超时）。
- 后果：辅助功能已授权但屏录未授权的环境里，官方照常 `AXPress` 命中元素（只是后面的截图段拿不到
  图、不设 `screenshot` 键），我方直接报 `no_element`。**该组合本机造不出来**（lldb 启动是两种
  权限都不给，先撞 AX 门）——这条只有 [S]，没有 [E]。

## 三、`clickAtPoint` / `drag` / `dragAsync` 的修饰键解析【mods25】

三处官方用的是同一个 `ParseModifierFlags@0x4e334`（'+' 分段、trim、大小写不敏感、
cmd/⌘→command、option→alt、control→ctrl 别名归一，未知 token 忽略），并带同一条实况回落：

```
flags = ParseModifierFlags(modifiers);
if (flags == 0 && modifiers.empty())
  flags = CGEventSourceFlagsState(kCGEventSourceStateCombinedSessionState) & 0x9e0000;  // fn|cmd|alt|ctrl|shift
```

| 位置 | [S] |
|---|---|
| ClickAtPoint | 0x1a7a0 解析；0x1a7a8 非零短路；0x1a7c0 串空判定；0x1a800–0x1a80c 实况回落；0x1a7c4 非空串解析为 0 → 恒 0 |
| Drag | 0x1c350 / 0x1c358 / 0x1c370 / 0x1c374–0x1c384 同形 |
| DragAsync | 0x1cb54 / 0x1cb5c / 0x1cb74 / 0x1cbbc–0x1cbc8 同形 |

我方修前：`ClickAtPoint` 用子串搜索的 `ModifierFlags@0x5c464`（大小写敏感、无 '+' 分段）但实况
回落已有；`Drag` 同样用 `ModifierFlags` 且没有实况回落；`DragAsync` 解析对、没有实况回落
（旧注「行为分歧登记，不跨域补写」）。

[E] 干跑构建（链接期拦截 `CGEventPost`，只记日志）里 clickAtPoint / drag 实际带的事件 flags：

| modifiers | 我方修后（两函数相同） | 我方修前 ClickAtPoint / Drag |
|---|---|---|
| `"Shift"` / `"SHIFT"` | shift | 0 |
| `"CMD"` / `"Command"` / `"⌘"` | cmd | 0 |
| `"Control"` | ctrl | 0 |
| `"xx cmd xx"` | 0（未知 token） | cmd（子串命中） |
| `"cmd+foo"` | cmd | cmd |
| `" shift "` / `"cmd++shift"` | shift / cmd\|shift | 0 / cmd\|shift |
| `"shift"` / `"cmd"` / `"ctrl"` / `"option"` / `"alt"` / `"opt"` | shift / cmd / ctrl / alt / alt / alt | 同（小写时子串与分段等价） |
| 缺席 / `""`（无修饰键按住时） | 0 | 0 |

每个形态的事件序列是 `[moved flags=0] [down flags] [up flags]`（moved 事件不带修饰位，与官方
「非零才 SetFlags」同形）。**官方侧的 flags 值没有实测**（官方无法干跑，全局点击不能真发），
上表「修后」列与官方的一致性靠 [S]（同一解析函数 + 我方 `ParseModifierFlags` 是批次 10 按官方
0x4e334 逐指令还原的那份）。

**实况回落没有 [E]**：要验证得让一个修饰键真的处于按下状态（会改用户会话的全局修饰键状态），
机器有人用时不能做。留待空闲时补：官方 `keyDownGlobal("shift")` → 干跑构建的 `drag()` 看日志里
是否带 shift 位 → 官方 `keyUpGlobal("shift")`。

## 四、构建与门禁

三个补丁串行合入后：`generate-mac-rebuilt.py --verify` 7 文件门全绿、136 导出；make rc=0、
0 error；产物 1,055,928B；`parity/linkgate.mjs` 动态查找符号 98（系统 98 / 内部 0）。

## 五、诚实登记

- §二、§三 的实况回落只有 [S]。
- `ModifierFlags@0x5c464`（子串形）在主 TU 已无调用点，保留定义只为符号面（官方 background_input
  TU 里它在位）；它是否还有别的官方调用方没有查。
- 屏录预检在官方只有 `ScreenCaptureStatus` 用——我方其它导出里已经没有第二处预检门
  （`grep DroraPreflightScreenCaptureAccess` 只剩定义与 `ScreenCaptureStatus`）。
