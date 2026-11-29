# 批次 24 · 输入时序语义对齐（shuru24-batch24）

日期：2026-11-23　域专员：输入时序语义（shuru24）
任务：矩阵实锤 4 项行为差距（parity-findings.md G1/G2/G3/G10；运行记录
/tmp/cua-parity/runs/ a-generic、full-unlocked、b-v2）在我方实现对齐官方。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.19.1，1,088,928B，sha256 befbf878…，只读取证）
- 补丁：`batches/shuru24-batch24.py`（13 ops，anchor replace + --check 三态）
- 沙箱：`/tmp/batch24-shuru/work/p1/p2/p3/reverse`（同深度布局满足 binding.gyp 相对 include `../../../../node_modules/node-addon-api`）

---

## 一、G1 pressKeyToPid/Verified("return"/"escape") 残缺序列 —— 已对齐

### 官方反汇编证据（[S] 逐字/逐块）

- **LowerTrim@0x48c58 尾段别名归一化**（本批实测反汇编，逐块）：
  - 小写+trim 后对结果逐名比较：`return`（长度 6 门 0x48e04；比较 0x48e18
    w11=0x75746572 "retu" + 0x48e28 w10=0x6e72 "rn"）→ 命中 0x490ac **写 5B
    "enter"**（len byte 0x17=5 + 0x6e65/0x6574/"r"）；
  - `escape`（长度 6；0x48e50 "esca"+0x48e58 "pe"）→ 0x490e0 **写 3B "esc"**；
  - `cmd`（长度 3，0x48e60-0x48e88）与 `⌘`（3B e2 8c 98，0x48e98-0x48eb4）→
    0x49070 **写 7B "command"**；
  - `option`（长度 6，0x48eb8-0x48ee4）→ 0x48ff4 **写 3B "alt"**；
  - `control`（长度 7，0x48f24-0x48f44）→ 0x48f48 **尾调串构造，字面
    0xab2e2="ctrl"**（cstring dump 核实）。
- **终键 up 走键名 thin 形无再归一化**：QueuePressKeyToPid $_0 lambda
  0x498b4-0x498c8 `bl PostKeyEventToPid(pid, key, down=0, acc, wid)`；
  PostKeyEventToPid@0x49d5c → 0x49d90 `bl KeycodeForKey` 直查 84 项静态表，
  miss → 0x49d94 cbz 返回（不建事件）。84 表含 enter=36/esc=53，**不含
  return/escape**（批次6 P3 表体）。
- 矩阵实证（b-v2）：官方 `B/pressKeyToPid/return` keylog=`keyDown kc=36 …
  keyUp kc=36 … dt=0`、ret=true；`/escape` kc=53 同构。

### 我方根因

`LowerTrim`（ax_macos.mm，批次14 形）仅小写+trim；return/escape 归一化只存在于
消费端 `ParseKeyToken`（幂等）。组合形 `ParseKeyChord` 的 `finalKeyOut` 拿到裸
token："return" → down 半段 `PostKeyChordOneToPid`（内部 ParseKeyToken，归一化
后 kc=36）正常发 keyDown；up 半段 `PostKeyEventToPid` thin 形（批次14 对齐官方
0x49d5c 形）`KeycodeForKey("return")` miss → **不发 keyUp、序列 false**。与矩阵
观测逐点吻合（我方 keylog 仅 #1、ret=false）。

### 修改点（OP1）

`LowerTrim` 补官方五别名归一化（cmd/⌘→command、return→enter、escape→esc、
option→alt、control→ctrl），归一化后 token 入 ParseKeyChord 列——与官方同层
（官方在 LowerTrim 内完成）。调用面审计：ScrollAt/ScrollToPid 四向名无别名交
叠（值面不变）；ParseKeyToken 幂等（解析面历批值不变）；ParseModifierFlags
自带手动归一化不受影响。副产品：hold 族 "return" chord（HOLDS 表）的终键 up
同链修复。

### 复测

`B/pressKeyToPid/return`：keylog 双侧逐字节同（`keyDown kc=36 … keyUp kc=36 …
dt=0`）、ret 同 → **noisy**（残留 `.view.front`+decoy.state 签名与 b-v2 普通
键 `B/pressKeyToPid/a`（order-sensitive）完全同构=G6 激活语义域，非本批）。
`B/pressKeyToPid/escape`：keylog/ret 同 → stable 判定仅剩同款 G6 残留签名
（front/decoy），G1 本征差异（ret.value/keylog/subject.state）全消。

---

## 二、G2 cancelInputHoldsForSession 语义 —— 已对齐

### 官方反汇编证据（[S]）

CancelInputHoldsForSessionNapi@0x25e4c（本批全函数反汇编）：

- 参数校验：缺参/首参 null（0x25e68/0x25e74 cbz）与 typeof≠napi_string(4)
  （0x25ecc-0x25ed4 cmp #4 b.ne）→ TypeError（字面 0xac105，与我方文案逐字
  相同——dbg-call 双侧 throw 文案核实）；
- Utf8Value（0x26028）后**空串门**：SSO 长度 0（0x2602c-0x26040 csel/cbz）→
  0x26084 `w20=0` 直返 **false**（不 emplace、不取消）；
- 非空：lock(0xbbbc0)（0x2604c）→ `__emplace_unique_key_args`（0x26060，
  取消会话集 **0xbc0e8** unordered_set）→ unlock（0x26074）→ **cv notify_all**
  （0x2607c，0x943e0(0xbbb50)）→ 返回 **pair.second**（0x26088 `and w1,w20,#1`
  → Boolean）——**per-key 一次性锁存**；
- **无任何「首调全局取消」路径**：不写 0xbbe72 字节、不扫 hold 注册表。

配套证据：

- InputHoldCancelledForSession@0x4c3f4（本批复核）：lock→0xe72 字节（0x4c418）
  →空串 false（0x4c438）→会话集 find（0x4c448）→unlock。0xe72 字节仅
  CancelPendingInputHolds 置位（0x261ec strb #1）——cs 不触碰。
- HoldKeyToPidVerified wrapper@0x181e0：四参校验后读**可选第 5 参会话键**
  （0x18808 operator[](4)+IsString→0x18834 Utf8Value）→ 0x188c0 直调
  QueueHoldKeyToPid（**无 dur==0 捷径**）。
- HoldKeyGlobal wrapper@0x24f50：argc≥2 门（0x2502c）+ string 校验读**第 3 参
  会话键**；HoldKeyChordGlobal@0x50d60 第 3 参消费于入口门/每修饰 down 前/
  终键 down 前的 find（0x50e00/0x51004/0x5111c）与时长等待。
- R 层矩阵（full-unlocked）：官方 `cancelInputHoldsForSession/twice`
  a=true、b=**false**、other=true；`/empty` **false**；`/idle` true。
- dbg-call 单发（本批，全新宿主双侧）：cs("x")=true、cs("")=false、cs(0) 双侧
  同文案 TypeError、cs("x","x")=true。
  （a-generic 电池官方全 false 系电池进程内序效应：同 key 已被先导形态锁存，
  非首调语义。）

### 我方根因

- cs 只查 IsString：空串→true（官方 false）；
- `g_anySessionCancelDone` 首调一次性 **CancelAllInputHoldsLocked（跨会话全量
  取消）**+并集入三谓词（InputHoldCancelledForSession/WaitForInputHold/
  TryRunSynchronousInputSequence），与官方 per-key 集合语义相反；
- holdKeyGlobal/holdKeyToPidVerified 丢弃 JS 会话实参（官方消费）。

### 修改点

- OP12：cs 重写——空串返 false；非空 `g_cancelledHoldSessions.insert().second`
  为返回值；insert 时同会话注册表条目标记取消+notify_all（官方轮询谓词等价
  承载）+全局槽会话匹配取消；旧全局取消块退役。
- OP2/OP3/OP4/OP5：g_anySessionCancelDone 退役，三谓词字节面=
  g_inputQueueClosed 单承载（官方 1:1）。
- OP7/OP8：holdKeyGlobal 读第 3 参会话键透传 HoldKeyChordGlobal。
- OP10：holdKeyToPidVerified 读第 5 参会话键透传 QueueHoldKeyToPid。
- OP9：holdKeyGlobalAsync 补官方入口取消早退（0x25a04→0x25a8c promise false）。
- OP13：ToPid hold λ perform 补 down 前取消门（官方 hold λ 0x4cad0 同构族
  门序；cs 后同会话新 hold 拒发事件、failureProbe 归 "cancelled"）。

### 复测

- dbg-call（沙箱产物）：cs("")=false / cs("x")=true / cs(0) 同文案 TypeError /
  cs("x","x")=true —— 4/4 同。
- 进程内序列（dbg-twice，沙箱产物）：a=true、b=false、other=true、empty=false
  —— 与官方逐值同。
- `B/holdKeyGlobalAsync/cancel-midway`（回归批）：same/noisy 档（见下）。

---

## 三、G3 cancelPendingInputHolds 取消不掉在途 hold —— 已对齐

### 官方反汇编证据（[S]）

CancelPendingInputHolds@0x261b8（本批全函数）：lock(0xbbbc0)→读旧字节
（0x261e4）→**strb #1, 0xbbe72**（0x261ec）→unlock→**cv notify_all**（0x261fc，
0x943e0(0xbbb50)）→返回 `bic w1,w22,w21`=旧字节取反（首调 true、后续 false，
与我方现有返回面一致）。**在途 hold（含全局异步）的等待谓词读 0xbbe72 字节**
（WaitForInputHold 内联族 0x4bed4/0x50fd8 等）→ 醒来提前 up、promise false。
b-v2 官方实证：hold=**false**、keyUp dt=114（cancel@120ms）。

### 我方根因

我方 cph 只关注册表（g_inputHolds 条目+notify）——全局异步 hold 用**独立槽**
（g_globalHoldMutex/g_globalHoldCv/g_globalHoldCancelled），cph 不触碰 →
holdKeyGlobalAsync("a",1500) 等 1500ms 以 true 落定（矩阵 dt=1496/true）。

### 修改点（OP11）

cph 在关队列+注册表取消后，补全局槽取消（g_globalHoldActive 时置
g_globalHoldCancelled+notify_all）——官方「字节置位+notify → 谓词醒」的等价
承载（我方 cancel-midway 会话路径同机制，b-v2 双侧 dt≈112/114 同档互证）。

### 复测

`B/holdKeyGlobalAsync/cancelPendingHolds`：ret.cancel/cancel2/hold.value 双侧
同；keylog keyUp **官方 dt=121 / 我方 dt=114**（cancel@120ms，双侧均在取消点
醒来）→ 判定 noisy（官方 hold cancel 族自噪音，findings §三已登记）。
b-v2 基线：我方 dt=1496+hold=true（稳定差异）→ 本批收敛至取消点醒来+false。

---

## 四、G10 holdKey dur=0 族 —— 已对齐

### G10a holdKeyToPidVerified(pid,bundle,"a",0,session)

官方证据：wrapper 0x181e0 无 dur==0 捷径，0x188c0 直调 QueueHoldKeyToPid →
worker $_0（down→WaitForInputHold(0)→up）；keylog 官方 down/up **mods=0、dt=0**
（b-v2）。

我方根因：dur==0 捷径（ax-actions 批④）走 **keycode 形 PostKeyEventToPid**
（CuaEventSource=CombinedSessionState 源 + 条件 SetFlags——flags=0 不 Set →
事件携带源继承 **0x20000000** NonCoalesced 位）→ keylog mods=536870912 稳定
差异。worker 面 PostKeyChordOneToPid=null 源+无条件 SetFlags（mods=0 亦 Set）。

修改（OP10）：捷径退役，统一走 QueueHoldKeyToPid worker（plain 面 holdKeyToPid
dur=0 本就走 worker，b-v2 exact 佐证）。

复测：`B/holdKeyToPidVerified/a/0` → **same**（keylog mods=0/dt=0 逐字节同）。

### G10b holdKeyGlobal("a",0,session)

官方证据（HoldKeyChordGlobal@0x50d60 全函数逐块，本批）：

- 前向修饰 down：每 down 前取消门（0x50fd0-0x5101c），PostKeyEventGlobal acc
  累进（0x51048），down 成功才入 pressed 向量（0x51050 push 族）——**无逐键
  pacing**；
- 终键 down（0x51164，前门 0x510dc）→入 pressed（0x5117c）——**down 后无
  20ms**；
- 时长等待=**WaitForInputHold(d, session)**（0x51190 bl——字节+会话集可取消
  谓词；dur=0 立即过）；
- 释放=pressed 反向 up（0x511a8-0x511ec，csinv 0x511c8 修饰摘位/终键保 acc）
  ——**无逐键 pacing**；
- **全序列尾单点 20ms**（0x511f0-0x51200，0x1312d00ns）；
- 返回=down AND wait AND up（0x511e0 and 链）。
- 矩阵互证：官方 dt——/a/0=**0**、/a/40=**40**、/return/200=**202**（b-v2）。

我方根因：终键 down 后固定 20ms + 修饰 down/up 逐键 20ms → dt=21/64/228。

修改（OP6）：HoldKeyChordGlobal 按官方七步重排（入口/逐 down 取消门、pressed
向量、WaitForInputHold 可取消等待、反向无 pacing 释放、尾部单点 20ms、AND 链；
失败释放仅 pressed 面——旧全量 modTokens 亦勘误）。

复测：`B/holdKeyGlobal/a/0` → **same**（dt=0 双侧同）。

---

## 五、沙箱构建与验收

- 布局：/tmp/batch24-shuru/work/p1/p2/p3/reverse（仓库深度镜像，node_modules
  symlink 指仓库根；binding.gyp 相对 include 解析前提）。
- `--check`：13/13 ops 按序全命中；应用后 `generate-mac-rebuilt.py` →
  **136 exports / 136 implemented**，`--verify` 7 TU 逐字节一致（ax_macos.mm
  597,955B 等）。
- node-gyp（仓库 12.4.0，SDK 钉扎 MacOSX26.2）`build --target
  ax_native_mac_rebuilt` → **build/Release/ax_native_mac_rebuilt.node
  1,057,672B**，`require()` 导出计数 **136**。编译警告 17 条全为存量
  （unused-function/sign-compare 等旧行号），无本批新增。

## 六、矩阵定点复跑（--ours 沙箱产物）

验收跑（/tmp/batch24-shuru/verify）：

| 用例 | b-v2 基线 | 本批 | 说明 |
|---|---|---|---|
| B/pressKeyToPid/return | stable（ret=false+keylog 半序列+subject） | **noisy** | G1 本征差异全消；残留 front/decoy 签名=b-v2 B/pressKeyToPid/a（order-sensitive）同构=G6 激活域 |
| B/pressKeyToPid/escape | stable（同上） | stable | 同上——keylog kc=53 成对+ret 同，仅剩 G6 残留 |
| B/holdKeyToPidVerified/a/0 | stable（mods=536870912） | **same** | G10a |
| B/holdKeyGlobal/a/0 | stable（dt=21） | **same** | G10b |
| B/holdKeyGlobalAsync/cancelPendingHolds | noisy（hold=true/dt=1496） | **noisy** | G3——hold=false+dt=114（官方 121），仅剩取消点毫秒抖动（官方自噪音族） |

回归跑（/tmp/batch24-shuru/verify2+verify3，同修改域家族）：

| 用例 | b-v2 基线 | 本批 |
|---|---|---|
| B/pressKeyGlobal/return、/escape | same | **same**（归一化无回归） |
| B/holdKeyGlobal/return/200 | noisy（官方 202/我方 228） | **noisy**——官方 204/我方 202，旧结构性 +20ms 偏移消除，余毫秒抖动（官方自身 202↔204 翻转） |
| B/holdKeyGlobal/cmd/150、/shift/120 | same/exact | **same**（修饰 pacing 重排无回归） |
| B/holdKeyToPid/return/200 | exact | **same**（G1 修复后 hold 族 "return" 终键 up 亦成对，双侧 keylog 同） |
| B/holdKeyToPidVerified/return/200 | exact | **same** |
| B/holdKeyGlobalAsync/a/0 | same | **same** |
| B/holdKeyToPid/a/0 | exact | **same**（首跑被并行复测前台门串扰 BLOCKED，单独重跑 same） |
| B/holdKeyGlobalAsync/cancel-midway | noisy（114/112） | **noisy**——官方 122/我方 110，均在 cancel@120ms 点醒来（官方自噪音族） |

复跑期间与并行专员共享的 cua-parity-target 出现两次前台门拦断/BLOCKED，按协调
指令等待后重试均恢复——构建与反汇编取证未受影响。

## 六·五、仓库落地

补丁已应用到仓库 `generate-mac-rebuilt.py`（--check 13/13 → applied →
regenerate → --verify 全过，136 导出），`src/ax_macos.mm`（本批后 597,955B）
等 7 TU 再生，哨兵「[S] 批次24 输入时序」src/生成器各 10 处，
g_anySessionCancelDone 仅存于退役注释。未动 build-cua-helper-app.mjs sha 常量
（整合轮统一）、未 commit。

## 七、诚实登记（未对齐/移交项）

1. **G1 残留= G6 激活语义域**：return/escape 复测残留 `.view.front`+
   decoy.state.key/active 与 b-v2 普通键（a/tab/delete，order-sensitive）签名
   同构——激活竞争环境差，归 G6（激活语义专员并行负责），本批不越界处理。
2. **官方 cph 失败路径返回 windowId 位**：PostKeyEventToPid thin 形
   KeycodeForKey miss/事件创建失败时返回 x19=windowId（0x49d70 mov x19,x4 →
   0x49df0 ldr x0,x19）——windowId≠0 时按位 0 返回非布尔面。我方 thin 形返
   false。G1 修复后该路径对合法 chord 不可达（归一化保证表命中），仅
   windowId≠0+非法键名组合可观测，矩阵无覆盖——登记不追（后续批次裁定）。
3. **HoldKeyChordGlobal 逐 down 取消门**：官方在每个修饰/终键 down 前复查
   （0x50fd0/0x510dc），本仓以入口门+每修饰 down 前门承载（终键 down 前亦有
   门），chord 中段竞态窗口与官方同构度=入口后逐 token 门，无矩阵用例可分
   隔——形态差登记。
4. **typeTextToPid 数字键码路径 0x20000000 同源泄漏**（TypeTextToPidMixed
   6896 keycode 形调用）：b-v2 该族为 noisy/order-sensitive（line1_line2），
   非 G10 台账项；与 G10a 同根（CuaEventSource+条件 SetFlags），因有存活调用
   方且官方面待逐块取证（官方 QueueTypeTextToPid λ 0x46930 的键码事件源），
   移交后续批次，不盲改。
5. **A 层 cs 电池形态**（a-generic 官方全 false）：电池进程内序效应（先导
   形态已锁存同 key），非首调语义矛盾——dbg-call 全新宿主单发已证官方首调
   true。登记防后续误读。
