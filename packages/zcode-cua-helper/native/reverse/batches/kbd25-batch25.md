# 批次 25 · 键盘包装层结构重排 + press 修饰键事件 + 键码字符节拍——kbd25-batch25.md

日期：2026-11-24。执行者：主会话。补丁：`batches/kbdwrap25-batch25.py`（17 op）、
`batches/pressmod25-batch25.py`（2 op）、`batches/typepace25-batch25.py`（1 op）。

三个补丁都起于同一件事：行为矩阵的 B 层只看键日志（keyDown/keyUp）和返回值，键盘层有一类
差异它照不到——两步以内的用例两侧都对，三步重叠序列才露馅。本批全部用「序列探针」取证：每个
探针两侧各跑一遍（死 pid 或测试靶），逐行 diff，只归一毫秒数。

---

## 一、起因：hold 条目残留 → 之后所有 hold 恒 false

`/tmp/cua-parity/probe-holdstale.cjs`（死 pid）：`typeTextToPid` 在途时调一次 `holdKeyToPid`
（被拒）→ 等打字结束 → 再调 `holdKeyToPid`。

| 步骤 | 官方 | 我方（修前） |
|---|---|---|
| 打字在途时 hold | false | false |
| 打字落定 | true | true |
| **打字结束后 hold** | **true** | **false** |
| 再 hold | true | false |

根因：我方在包装点登记 hold 条目并自带两道「注册表非空 → 拒绝」门。被 worker `try_lock` 拒掉的
hold 已经登记了条目却没人摘，注册表从此非空。矩阵里没有这种三步用例。

## 二、复读官方结构（lldb 反汇编）

llvm-objdump 把 `casal` / `ldaprb` 印成 `.long`，换 lldb 才读得出。完整结构：

```
QueueTypeTextToPid@0x44840   u16>1024 → text_too_long；pid<1/bundle 空 → invalid_target；
                             AX 信任门 → rejected；关队列字节（ldaprb×3）→ cancelled；
                             在途 worker 槽 >7 → input_busy；ghost begin(kind=1) → nothrow new
QueuePressKeyToPid@0x48264   ParseKeyChord 失败 → invalid_key_chord；pid<1/bundle 空 →
                             invalid_target；AX → rejected；槽 >7 → input_busy
                             （包装层无关队列检查）
QueueHoldKeyToPid@0x4bc28    和弦失败或 duration∉[0,30] → invalid_key_chord；pid<1/bundle 空 →
                             invalid_target；AX → rejected；锁内关队列字节/会话在取消集 →
                             cancelled；槽 >7 → input_busy；包装层不登记条目
InputWorker::Execute@0x47a90 期限 → input_expired；try_lock 失败 → input_busy；
                             取闸后复查关队列字节 → cancelled；perform 失败 →
                             failureProbe ? cancelled : rejected
三个闭包 0x4680c/0x49410/0x4ca50  AX 复查 → verified 时 LivePidMatchesExpectedBundle
                             （大小写不敏感 + isTerminated）→ 投递；都在取闸之后执行
在途 worker 槽计数 0xbbee8    >7 拒；casal 自增；nothrow new 失败回滚（verified →
                             worker_error）；~InputWorker@0x478a4 自减
Verified NAPI 包装            只做类型校验 + 可选窗口号（在场且非法 → invalid_target）后直调
                             Queue*(verified=true)，自身不带门
```

包装点的和弦检查只看 `ParseKeyChord(string)` 的 token 列表是否为空；逐 token 解析在闭包里。

我方旧稿把 Verified 的门复制在 NAPI 函数里，顺序和位置都与上表不同。

## 三、实测差异（修前）

### 3.1 Verified 门序（`probe-holdv.cjs`，死 pid，38 行）

5 行不一致，全部是 `pid<1` 与 cancelled / input_busy 的先后：

| 形态 | 官方 | 我方（修前） |
|---|---|---|
| hold 在途 + `holdKeyToPidVerified(0, …)` | invalid_target | input_busy |
| hold 在途 + `typeTextToPidVerified(0, …)` | invalid_target | input_busy |
| 关队列后 `holdKeyToPidVerified(0, …)` | invalid_target | cancelled |
| 关队列后 `typeTextToPidVerified(0, …)` | invalid_target | cancelled |
| 关队列后 `pressKeyToPidVerified(0, …)` | invalid_target | cancelled |

同一探针重排后另见 5 行：键名 `"notakeyz"` 官方按「token 列表非空」过包装点、到闭包里才解析失败
报 `rejected`，我方在包装点就报 `invalid_key_chord`。

### 3.2 可选窗口号（`probe-wid.cjs` / `probe-wid2.cjs`，死 pid）

Verified 面：实参在场且非法 → `invalid_target`。type / press 第 4 参、hold 第 6 参同规则：

| 实参 | 官方 | 我方（修前） |
|---|---|---|
| 缺省 / undefined / null / 1 / 2^32-1 | 放行 | 放行 |
| 0 / 1.5 / -1 / NaN / Inf / 2^32 / `"x"` / true / {} / [] | invalid_target | 放行（静默忽略） |

plain 面各形态两侧都放行（返回值不受影响）。

### 3.3 bundle 比对位置与大小写

官方在闭包里（取闸之后）用 `LivePidMatchesExpectedBundle`。实测（测试靶）：打字在途时三个
Verified 带 bundle 不符 → 官方 `input_busy`；我方旧稿在包装点同步比对 bundle，会报 `rejected`。
`COM.CUA.PARITYTARGET`（大写）两侧都 `{ok:true,error:null}`。

### 3.4 在途 worker 槽门（`probe-slots.cjs`，死 pid，同一 tick 连发 12 个）

| | 官方 | 我方（修前） | 我方（修后） |
|---|---|---|---|
| typeTextToPid ×12 | ok=[1]；#9–12 在同步循环后的第一轮微任务落定；#2–8 经 worker | ok=[1]；#2–12 全经 worker | 同官方 |
| holdKeyToPid ×12 | 同上 | #2–12 全在包装点同步拒 | 同官方 |

### 3.5 press 带修饰键的事件序列（测试靶 v3.3 原始事件日志）

键日志只记 keyDown/keyUp，修饰键事件（flagsChanged）看不见。给测试靶加 `--rlog`（sendEvent
收到的每个键盘类事件）后才看见实际序列：

| 调用 | 官方 | 我方（修前） |
|---|---|---|
| pressKeyToPid("cmd+a") | [a↓ cmd] [a↑ cmd] | [cmd↓] [a↓ cmd] [a↑ cmd] [cmd↑] |
| pressKeyToPid("cmd+") | [cmd↓] [cmd↑] | 同 |
| pressKeyToPid("cmd+shift") | [cmd↓] [shift↓] [shift↑] [cmd↑] | 同 |
| holdKeyToPid("cmd+a") | [cmd↓] [a↓ cmd] (保持) [a↑ cmd] [cmd↑] | 同 |

此前它只表现成键日志里的怪象：我方正式键 down 的 dt=0（修饰键事件刷新了测试靶的上一事件时间
戳）。B 层里 `cmd+a` / `shift+a` / `cmd+left` 等 18 个 `timing` 判定说的就是这个。

### 3.6 键码字符节拍（原始事件日志）

`typeTextToPid("=-+")`（三个字符都在键码位图里，逐字符走键码 down/up 对）：相邻字符 down 的
间隔官方 15 / 5ms，我方 0 / 0ms。[S] 0x46bec 每个键码字符之后固定 `sleep 0x7a1200ns`（7.905ms，
含最后一个）。

## 四、修改

### kbdwrap25（17 op）

- **KW25-01** `ParseOptionalKeyboardWindowId` 改官方 bool 返回形（plain 调用点忽略返回值）。
- **KW25-02** `InputWorker::Execute` 改 RAII 持闸，并在取闸后复查关队列 → cancelled。
- **KW25-03/04** 在途 worker 槽计数 + `InputWorkerSlotAcquire/Release`；`~InputWorker` 自减。
- **KW25-05** `QueueKeyboardInputWorker`：槽门 + nothrow new + 失败回滚（verified → worker_error）。
- **KW25-06/07/08** 三个 `Queue*` 包装按官方门序重写，plain 与 Verified 走同一包装、只差落定面；
  bundle 比对移进闭包；hold 条目移进闭包登记（取闸之后），投递失败即摘除；包装点不再有
  「注册表非空 → 拒绝」门；和弦检查只看 token 列表。
- **KW25-09/10/11** 三个 Verified NAPI 函数降为「类型校验 + 可选窗口号 + 直调」。
- **KW25-12/13** `HoldKeyGlobalAsync` / `DragAsync` 槽门 + 回滚（[S]；本批未能实测，见 §七）。
- **KW25-14** 摘除无调用点的 `PromiseRejected` 与 `TypeTextToPidMixed`。

### pressmod25（2 op）

`PostKeyChordOfficial`：有终键 → 只发终键 down/up（flags = 全部修饰键累进）；无终键 → 维持
「前向修饰键 down → 倒序 up」。hold 路径不动。另更新其上方过时的序列注释。

### typepace25（1 op）

`TypeTextToPidMixedUnits`：每个键码字符的 down/up 对之后 sleep 7.905ms。

## 五、复测

### 死 pid 探针（不碰任何窗口；`/tmp/cua-parity/runpair.sh` 两侧逐行 diff，毫秒归一）

| 探针 | 行数 | 差异 |
|---|---|---|
| probe-kbseq（基本形态 / 取消序列 / 重叠序列 / Verified 和弦形态） | 56 | 0 |
| probe-holdv（Verified 门序） | 38 | 0 |
| probe-wid / probe-wid2（窗口号 Verified / plain） | 17 / 15 | 0 / 0 |
| probe-holdstale（§一 的三步序列） | 6 | 0 |
| probe-slotleak（顺序 32 个 worker 不泄漏） | 3 | 0 |
| probe-slotleak2（busyHold / seqHold / busyPress / burst） | 3/1/3/2 | 全 0 |
| probe-cancel30 / probe-cancel30b ×7 变体（在途长 hold 被取消后闸释放） | 3 / 3–4 | 全 0 |
| probe-cancelwind2（cs 取消收尾） | 3 | 0 |
| probe-slots（type / hold 各连发 12） | — | 落定分组两侧相同 |

`probe-holdstale` 重复 7 次有 1 次官方「打字在途时 hold」返回 true。定量（`probe-race.cjs`）：
打字 120 字符只要几十毫秒，hold 在第 60ms 发出时打字可能已结束——延迟 5ms / 30ms 时两侧都
恒 false，60ms 时官方 19/25、我方 23/25 为 true。时序竞态，不是行为差。

### 测试靶（pid 定向，不抢前台；`probe-vtarget.cjs`）

46 行：Verified 成功路径（含大写 bundle、死 pid、会话键）、真 bundle 下 13 种和弦形态、打字在途
+ bundle 不符（三个 Verified 都 `input_busy`）、同 tick 连发 12 个 Verified（ok=[1]，其余
input_busy，上屏只有第一个 worker 的内容）、取消时序、§一 的三步序列、plain 窗口号——
**44 行逐值相同**；另 2 行是 §3.5 的 dt 档位差（pressmod25 的线索）。

### 原始事件序列（`probe-chorddt2.cjs`，毫秒归一后）

20 行全部相同：单键、带修饰键、纯修饰、hold（含纯修饰 hold）、打字、带修饰的数字键。

### 键码字符节拍（`probe-holddt.cjs`）

| 调用 | 官方 Δ（down→up 或字符间） | 我方 Δ |
|---|---|---|
| type "=-+" | 313, 0, 12, 0, 8, 0 | 316, 0, 12, 0, 11, 0 |
| hold a 0.04 / 0.12 / 0.2（down→up） | 42–44 / 124–125 / 205–210 | 41–46 / 121–123 / 200–205 |

hold 时长两侧同档（±5ms 抖动）。

### 键盘 B 层子集

见文末「附记」。

## 六、本批自己引入又修掉的问题（如实登记）

1. 重写后的 `QueueTypeTextToPid` / `QueuePressKeyToPid` 把 bundle 空检查写成了对 plain 也生效
   （plain 的 bundle 恒空串）——首版沙箱产物上 plain 打字直接被拒。`probe-holdstale` 两侧落定值
   相反才暴露，改成只对 Verified 生效。
2. `Execute` 新插的关队列复查分支早退时没解锁 `g_inputWorkerGate`：第一个走到该分支的 worker
   把闸永久锁死，之后所有 worker `input_busy`。`probe-kbseq` D 段 11 行 `input_busy` 暴露；先猜是
   槽计数泄漏，给沙箱构建加临时日志（acquire/release/Execute/析构逐条落 stderr）后确认槽计数配对
   正确、是闸没解锁，改 RAII 持闸。
3. 探针自身两个错：相位判据最初用 `setImmediate` 当界（首个 poll 相先于 check 相，标不出区别），
   改按「同步循环结束时刻」；`holdKeyToPidVerified` 的窗口号参数位是第 6 参，最初当成第 5 参。

## 七、诚实登记

- **`HoldKeyGlobalAsync` / `DragAsync` 的槽门只做了 [S]**：两者都发全局事件（或先动光标），机器有人
  在用时不能跑，等空闲后再实测。
- **`worker_error` 分支**（nothrow new 失败）不可达，未实测。
- **纯修饰 press 的闭包细节**：官方 0x4963c 起的循环体我没逐指令读完（里面有一段错误路径），
  序列按实测对齐（`[cmd↓][shift↓][shift↑][cmd↑]`），值面与事件面两侧相同。
- **键日志盲区是结构性的**：任何「只看 keyDown/keyUp」的观测都看不到修饰键事件。矩阵 B 层已
  改用原始事件日志（`e2e-rawlog`，绝对时间戳改写成相对上一事件的 `dt=`），以后这类差异会直接
  以 value 差出现，不再被归成 timing。
- **`timing` 判定的含义**：矩阵里 `timing` = 两侧各自确定性（自噪音 exact）、彼此只差 dt。
  它不是抖动，是确定性的节拍差。本批之前我把 B 层的 18 个 timing 当噪音汇报，是不对的。
- `BundleMatches`（大小写敏感、无活性判定）在键盘层已无调用点，只剩 `TerminateApplicationVerified`
  一处还在用。官方同位是否也是大小写敏感没有实测（要用测试靶真终止才能看），待补。
- B 层 17 个 `stable`（performAction / setValue / selectText / setFocused / mouseDownToPid 等）
  是锁屏态下跑的，AX 不可用，需要解锁且机器空闲时复测才能定性。
