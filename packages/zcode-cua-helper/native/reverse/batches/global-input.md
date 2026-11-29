# 全局输入注入域 对照清单（批次3：global-input）

- 范围：`Mac_clickAtPoint / Mac_moveTo / Mac_mouseDown / Mac_mouseUp / Mac_drag / Mac_scrollAt / Mac_pressKeyGlobal / Mac_keyDownGlobal / Mac_keyUpGlobal / Mac_typeTextGlobal / Mac_holdKeyGlobal`（11 面；`dragAsync/holdKeyGlobalAsync` 等 Async 变体不属本域，未动）
- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1,088,928 字节，2026-11-12）
- 自建（补丁前）：`packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`（343,176 字节，2026-11-20 11:20，批次1+2 后构建）
- 证据等级：`[S]`=官方 .node strings 逐字；`[E]`=2026-11-20 双 addon 垃圾参探针实测；`[I]`=按证据族推断
- **安全边界**：全部探针只到参数校验层与返回结构层（官方/补丁后自建均在注入前抛错或提前 return false）；任何"合法参数会真注入"的输入一律不探测。唯一例外见 §事故记录。

## 一、取证方法（本批实际执行的命令）

1. 字符串/符号取证（python3 对官方 .node 字节做正则提取）：
   - 校验文案簇（逐字）见 §二各函数行；
   - 键名簇：官方二进制 `0xab3a4` 起连续字符串 `return enter escape esc cmd command option alt control ctrl shift tab space backspace delete capslock f5 f6 f7 f3 f8 f9 f11 f13 f16 f14 f10 f12 f15 help home pageup forwarddelete f4 end f2 pagedown f1 left right down up`（[S]）
   - CGEvent 符号（[S]）：`CGEventCreate / CGEventCreateKeyboardEvent / CGEventCreateMouseEvent / CGEventCreateScrollWheelEvent2 / CGEventKeyboardSetUnicodeString / CGEventPost / CGEventPostToPid / CGEventSetFlags / CGEventSetLocation / CGEventSetTimestamp / CGEventSourceCreate / CGEventSourceFlagsState`；另 `this_thread::sleep_for` 导入（holdKey 佐证）、`InputWorker`（AsyncWorker，Async 族）。
2. 行为对照探针：`node /tmp/gii-probe.cjs <addon> dual|official-only`（50 项）+ `node /tmp/gii-edge.cjs <addon> both|patched`。dual 组两侧都保证注入前抛错；official-only 组为自建补丁前会真注入的输入（只打官方；补丁后复打双侧）。
3. 历史样本：`/tmp/m-official.json`（v1 矩阵，参考）；其中 `typeTextGlobal [""]→false` 已过时，见勘误。

## 二、逐函数对照（官方实测 → 补丁前自建 → 补丁后自建〔/tmp 演练构建实测〕）

标注：THROWN=TypeError 抛出；RET=返回值。所有 THROWN 均为 `TypeError`。

### 1. moveTo(x, y) → Boolean
| 输入 | 官方 [E] | 补丁前自建 [E] | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [1] / ["x",1] / [1,"y"] | THROWN `moveTo(x, y) expects two numbers` | 同 | 同 |
| [NaN,NaN] / [Infinity,1] / [1,NaN] | THROWN `moveTo coordinates must be finite` | **RET true（NaN 直接 post，差异）** | 同官方 |
- 二段文案 [S] `moveTo coordinates must be finite`；真移动（有限坐标）路径实现未执行验证（limitation）。

### 2. clickAtPoint(x, y, button, clicks, modifiers?) → Boolean
| 输入 | 官方 [E] | 补丁前自建 [E] | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [1] / [1,2] / [1,2,3] / [1,2,3,4] | THROWN 层1 `clickAtPoint(x, y, button, clicks, modifiers?) expects two numbers, a button string, a click count, and an optional modifiers string` | 同 | 同 |
| [1,2,"left",0] / [1,2,"left",4] / [1,2,"left",0.5] / [NaN,2,"left",1] | THROWN 层2a `clickAtPoint requires finite coordinates and 1..3 clicks` | **[1,2,"left",0] RET true（0 次循环差异）；NaN 会 post** | 同官方 |
| [NaN,2,"zzz",0] | 层2a（**先于**层2b，顺序证据） | — | 同官方 |
| [1,2,"zzz",1] | THROWN 层2b `clickAtPoint: button must be 'left', 'right', or 'middle'` | **RET true（中键点击差异）** | 同官方 |
| [1,2,"left",1,42] | RET true（v1 矩阵 [E]：modifiers 数字参不校验不抛，真实点击未复测） | **THROWN（自建曾对第5参做 IsString 检查，差异）** | 预期 RET true〔未执行验证——真注入，limitation〕 |
- 层2a 文案无 integer 字样 → 区间校验（1≤clicks≤3），非整数截断 [I]；modifiers 字符串按 '+' 分段解析修饰 flags（cmd/command/option/alt/control/ctrl/shift → CGEventSetFlags，[I]；解析失败按无修饰不拦截 [I]）。

### 3. mouseDown(button) / 4. mouseUp(button) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [42] | THROWN `mouseDown(button) expects a button string`（mouseUp 同构） | 同 | 同 |
| ["zzz"] | THROWN `mouseDown: button must be 'left', 'right', or 'middle'`（mouseUp 同构） | **RET true（未知按钮→中键真按下差异）** | 同官方 |
- 注入点=当前光标位置（CurrentCGPoint）；真按下未执行验证（limitation）。

### 5. drag(fromX, fromY, toX, toY, button, modifiers?) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [1,2,3] / [1,2,3,4] / [1,2,3,4,42] | THROWN 层1 `drag(fromX, fromY, toX, toY, button, modifiers?) expects four numbers, a button string, and optional modifiers` | 同 | 同 |
| [NaN,2,3,4,"zzz"] | THROWN 层2a `drag coordinates must be finite`（**先于**层2b） | — | 同官方 |
| [1,2,3,4,"zzz"] | THROWN 层2b `drag: button must be 'left', 'right', or 'middle'` | **RET true（中键拖拽差异）** | 同官方 |
- 修复：旧实现 right 拖拽误映射 `kCGEventOtherMouseDown`，改三路映射（[I]）；真拖拽序列 move→down→move→up 实现未执行验证（limitation）。

### 6. scrollAt(x, y, delta, direction) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [1,2] / [1,2,3] / [1,2,3,42] | THROWN 层1 `scrollAt(x, y, delta, direction) expects x, y, delta, and a direction string` | 同 | 同 |
| [1,2,0,"up"] / [1,2,101,"up"] / [NaN,2,0,"zzz"] | THROWN 层2a `scrollAt requires finite coordinates and an integer delta from 1 to 100` | **RET true（0/101 直接 post 差异）** | 同官方 |
| [1,2,3,"zzz"] | THROWN 层2b `scrollAt: direction must be 'up', 'down', 'left', or 'right'`（层2a 之后） | **RET true（未知方向→v=h=0 post 差异）** | 同官方 |
- delta 非整数（1.5）按文案 integer 字样实现为抛层2a [I]（未对官方探针——若官方接受会真滚动，风险不可接受，limitation）；滚动事件带 `CGEventSetLocation(x,y)`（[I]，官方导入该符号且校验坐标有限）。

### 7. typeTextGlobal(text) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [42] | THROWN `typeTextGlobal(text) expects a string` | 同 | 同 |
| [""] | **RET true**（2026-11-20 实测；v1 矩阵记 false 已过时，勘误） | RET true | 同（仅补注释，无行为改动） |
- 真文本注入路径（unicode down/up 对）实现未执行验证（limitation）；>255 字符截断保留现状（官方行为未知）。

### 8. pressKeyGlobal(text) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [42] | THROWN `pressKeyGlobal(text) expects a key text` | 同 | 同 |
| [""] | RET false（v1 矩阵 + 实测复核） | **RET true（空文本 post 差异）** | 同官方（false） |
| ["zzz"]（未知名） | 未探（官方行为未知；若接受会真按键） | — | RET false [I]（解析失败不注入） |
- 实现：[S] 键名表→CGKeyCode（33 名）；单字符 a-z/A-Z/0-9/空格→US ANSI 键码 [I]；单个 UTF-8 码点→unicode 路径 [I]；'+' 和弦（前段修饰→CGEventSetFlags，末键同上）[I]。合法键真注入未执行验证（limitation）。

### 9. keyDownGlobal(key) / 10. keyUpGlobal(key) → Boolean
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / [42] | THROWN `keyDownGlobal(key) expects a key string`（keyUp 同构） | 同 | 同 |
| [""] | 未探（官方未知；旧自建会 post keycode0 事件，有注入风险故双侧均禁探） | — | RET false [I]（与 pressKeyGlobal 同解析器） |
- 真按下/松开未执行验证（limitation）。

### 11. holdKeyGlobal(text, durationMs) → Boolean（同步布尔，非 promise）
| 输入 | 官方 [E] | 补丁前自建 | 补丁后 [E·演练] |
|---|---|---|---|
| [] / ["a"] / ["a","x"] | THROWN `holdKeyGlobal(text, durationMs) expects a key text and a duration in milliseconds` | 同 | 同 |
| ["a",-1] | RET false（v1 矩阵 + 实测复核） | **RET true 且会真按下 'a'（差异）** | 同官方（false，不注入） |
| ["zzz",100] / ["",10] | 未探 | — | RET false（不注入、不 sleep） |
- 语义 [I]：负/NaN 时长→false；合法则按下→sleep durationMs（[S] `sleep_for` 导入佐证，阻塞 JS 线程）→松开→true。正时长路径未执行验证（limitation）；时长上限未知未设。

## 三、演练验证记录（2026-11-20，全部实际执行）

```
# 1) 副本打补丁
cd /tmp/gii-rs/packages/zcode-cua-helper/native/reverse
python3 batches/global-input.py generate-mac-rebuilt.py   # → OK: 14 patches
# 2) 重新生成 .mm
python3 generate-mac-rebuilt.py   # → 136 exports, 136 implemented, 0 placeholders
# 3) 编译（repo node-gyp，node ABI）
node .../node-gyp/bin/node-gyp.js configure && make -C build ax_native_mac_rebuilt  # → SOLINK OK（仅存量 unused-function 告警，本域新增代码 0 error 0 warning）
# 4) 探针对齐（52 项垃圾参）
node /tmp/gii-probe.cjs <official> dual|official-only
node /tmp/gii-probe.cjs <patched-rehearsal> dual|official-only
diff 两个 dual 输出   → IDENTICAL
diff 两个 only 输出   → IDENTICAL
node /tmp/gii-edge.cjs 两侧 both（moveTo[1,NaN] / clickAtPoint[...,0.5]）→ 逐行一致
node /tmp/gii-edge.cjs <patched> patched（5 项解析失败路径）→ 全部 RET false
```

## 四、事故记录（如实）

首版 resolver 的 unicode 兜底仅按字节长度（2-4 字节）判"单个 UTF-8 码点"，未校验首字节长度标志，导致演练探针 `pressKeyGlobal("zzz")`/`holdKeyGlobal("zzz",100)` 把 "zzz" 当单码点走了 unicode 注入路径——**在焦点窗口实际注入了 "zzz" 文本（两次，hold 侧伴随 100ms 睡眠）**，违反"禁止真实注入"纪律。已修复（首字节 0xC2-0xF4 长度标志与总长一致才算单码点，多字符未知名一律 false 不注入）并在修复版重跑全部演练确认无注入路径。根因：兜底分支默认接受而非默认拒绝。教训已写入补丁注释。

## 五、Limitations（未验证/不可验证项）

1. **真注入路径全部未执行验证**（点击/移动/拖拽/滚动/按键/长按的合法参数路径）——安全纪律禁止；实现按 [S] 符号族 + [I] 推断（CGEventCreateMouseEvent/CGEventPost/CGEventSetFlags/CGEventSetLocation/sleep_for）。P6 真机验收前不得视为已验证。
2. clickAtPoint 合法调用返回值（v1 矩阵 [1,2,"left",1,42]→true 为历史样本，未复测）；modifiers 字符串（如 "cmd+shift"）是否影响事件 flags 官方不可观测，按 [I] 实现。
3. clickAtPoint clicks 非整数（1.5）官方行为未探（若官方接受即真点击）；按文案（无 integer 字样）实现为区间校验+截断 [I]。
4. scrollAt delta=1.5、direction 大小写变体（"UP"）官方行为未探；按 integer 文案与全小写 [S] 键名实现为抛错 [I]。
5. keyDownGlobal/keyUpGlobal 空串与未知名官方行为未探（若官方注入则禁探）；实现为 false 不注入 [I]。
6. holdKeyGlobal 正时长阻塞 JS 线程的官方行为未验证；时长上限未知未实现。
7. drag 的 modifiers 第6参类型校验官方不可观测（同 clickAtPoint 消息族推断为不校验 [I]）。
8. typeTextGlobal >255 字符截断（官方未知）；单个 CGEvent unicode 长文本的系统级 ~20 字符上限未处理。
9. 官方 `CGEventSetTimestamp`/`PreparedMousePair`（down/up 对预构+时间戳）未复刻（行为不可观测）。
10. v1 矩阵 `typeTextGlobal [""]→false` 与实测 true 矛盾，已按实测修正为本域依据；若 v1 矩阵另有权威来源需复核。
