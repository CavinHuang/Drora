# 批次 25 · 打字节拍三处对账：typeTextGlobal 两处 8ms、typeTextToPid 闭包 shift 字符的 Shift 键事件与 6ms

日期：2026-11-25。执行者：主会话。补丁：`batches/typepace25b-batch25.py`（4 op，anchor replace，`--check` 三态）。
逐地址的官方证据在补丁 docstring 与各 op 行内注释，本文只列差距、修前修后与验证。

## 一、怎么发现的

holdasync25 修完后复测，`keyDownUpGlobal/shift+type+up`（shift 按下 → `typeTextGlobal("ab")` → shift 抬起）
四轮都是：字母 up → shift up 官方 18–22ms、我方 33–35ms。同形的 `cmd+press+up` 两侧都是 33–38ms。回看 b2-front，
`typeTextGlobal` 两例早就同向，只是判成了 noisy。

于是不再逐处手抄，改为把官方二进制**全部** sleep 调用点的立即数扫成表（`/tmp/cua-parity/sleeps.py`，
输出 `/tmp/cua-parity/off.sleeps.txt`，85 处），与我方逐函数对账。键盘族三处不符：

| 官方站点 | 官方立即数 | 我方 |
|---|---|---|
| `TypeTextGlobal` unicode 块投递后 0x221a4–0x221b4 | `0x1200` \| `0x7a<<16` = 0x7a1200 = 8,000,000ns = **8ms** | 20ms |
| `TypeTextGlobal` tab/enter 键码 tap 后 0x22078–0x22088 | 同上 8ms（无条件） | 无 |
| `QueueTypeTextToPid` 闭包 shift 字符段 0x469d8–0x46c00 | Shift(56) down → 字符 down → 字符 up → Shift up → **6ms**（0x5b8d80）→ **8ms** | shift 并进字符事件 flags、不发 Shift 键事件、只 8ms |

20ms 的 `0x1312d00` 是 `PressKeyGlobal` 0x2294c / 0x22a08 的立即数，旧注把它誊到了 typeTextGlobal 上。
另：注释把 `0x7a1200ns` 写成「7.905ms」，实为 8,000,000ns = 8ms（代码值一直是对的）。

## 二、实测

### typeTextGlobal（构建 39b20aaf，`/tmp/cua-parity/runs/type1`）

| 用例 | 官方（四轮） | 我方修前（b2-front，cd786a3e） | 我方修后（四轮） |
|---|---|---|---|
| `line1_line2`：块 up → enter down | 9–11 ms | 18–25 ms | 2 / 7 / 7 / 7 ms |
| `line1_line2`：enter up → 块 down | 9–10 ms | 0 ms | 12 / 10 / 13 / 10 ms |
| `tab_here`：块 up → tab down | 9–10 ms | 18–23 ms | 6 / 0 / 8 / 8 ms |
| `tab_here`：tab up → 块 down | 7–12 ms | 0 ms | 9 / 6 / 9 / 4 ms |
| `shift+type+up`：字母 up → shift up | 18–22 ms | 33–35 ms | 21 / 20 / 17 / 21 ms |

21 例：same 12 / noisy 7 / timing 1 / order-sensitive 1，stable 0。`timing` 是 `typeTextGlobal/hello`
我方 up dt 1 / 1 / 0 / 0、官方 0（量化噪声）。

### typeTextToPid shift 字符（构建 39b20aaf，`/tmp/cua-parity/runs/type2`）

键码字符位图 `0x2000ac2000002400` = {\n, \r, %, *, +, -, /, =} 加数字 0–9；US 布局下其中带 shift 的只有 % 和 *
（+ 解析到小键盘加号 kc69、带 fn 标志）。首版用例（"A"、`'quote"d`、`=-+`）都不经过 shift 分支，
补了 `%*` 与 `a%b*c` 两例才测到。

| 用例 | 两侧事件序列（修后逐条相同） |
|---|---|
| `%*` | `flags kc56(shift↓)` → `down kc23 m=shift` → `up kc23` → `flags kc56 m=0` → 14–18ms → `down kc67 m=fn` → `up kc67` |
| `a%b*c` | `kc0↓↑`(a) → 6–11ms → `shift↓` → `5↓↑` → `shift↑` → 17–18ms → `kc0↓↑`(b) → 10ms → `kc67↓↑` → 10–11ms → `kc0↓↑`(c) |

四例（ToPid / Verified × 两个文本）全判 noisy，差异只在 timing-only。

## 三、修改（4 op）

| op | 内容 |
|---|---|
| TP25B-1 | `PostUnicodeChunkGlobal` 尾部 20ms → `0x7a1200`；头注勘正 |
| TP25B-2 | `TypeTextGlobal`：键码 tap 之后补 8ms（无条件）；注释勘正 |
| TP25B-3 | `typeTextToPid` 闭包键码字符段改官方逐事件形（shift 字符发真实 Shift 键 down/up，再 6ms + 8ms） |
| TP25B-4 | 退役自建 `PostKeyEventToPid` 键码重载（唯一调用点随 TP25B-3 消失） |

### 修前对照（锁屏态，测试靶 v3.7 的原始事件日志，`/tmp/cua-parity/runs/locked-before`，我方 = c3e96a8e）

| 用例 | 官方 | 我方修前 | 我方修后 |
|---|---|---|---|
| `%*` 原始事件日志 | `flags kc56(shift↓)` → `down kc23(shift)` → `up kc23` → `flags kc56(m=0)` → 13ms → `down kc67(fn)` → `up kc67` | `down kc23(shift)` → `up kc23` → 9ms → `down kc67(fn)` → `up kc67`（没有 Shift 键事件） | 与官方逐条相同（间隔 16–19ms 同档） |
| `a%b*c` 原始事件日志 | `a↓↑` → `shift↓` → `5↓↑` → `shift↑` → `b↓↑` → `*↓↑` → `c↓↑` | `a↓↑` → `5↓↑` → `b↓↑` → `*↓↑` → `c↓↑`（没有 Shift 键事件） | 与官方逐条相同 |

上屏文本两侧相同（都是 `%*` / `a%b*c`），差别只在事件流：应用若依赖真实的 Shift 按下/抬起事件（快捷键判定、
按键监视器）会看到不同的事件序列。

## 四、诚实登记

- 非 US 布局下位图内带 shift 的字符集合可能不同，未测。
- G34（typeTextGlobal）的修前实测来自解锁屏 b2-front（构建 cd786a3e），修后来自解锁屏 type1；锁屏态下全局注入
  被矩阵的「测试靶在前台」即时门拦住，做不了锁屏对照。
