# recheck7 —— 批次 7 复核七项修正（批次 8，2026-11-21）

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（sha256 `a468e3b1…c27cb5d`，3.18.2 发行物，本 ask 复算一致）。自建基线：真生成器
14,958 行（本 ask 全程未触碰，md5 `1955e16ef65474cdfd44e5d2ce2c7fe3` 首尾一致复核）/
仓内产物 866,920B。本批产出：`batches/recheck7.py`（8 锚补丁：生成器 G1-G3 仅演练，
真生成器由整合环节落地；B1-B5 已对真 batches md/py 落地）+
`batches/recheck7-projection.test.mjs`（⑦13 用例单测补档）。演练：`/tmp/cua-recheck7/`
独占目录（fresh 副本→8/8 全中→生成 136 exports→node-gyp configure+make 0 error→
产物 866,808B→双 addon 对照）。取证底稿：`/tmp/sck-batch7/full_disasm.txt`（官方
otool -tV 全量，批次 7 存档）。

标注：[S]=反汇编逐字（含地址）；[E]=本 ask 实跑；[I]=按证据族推断。

## 1. ①⑤ QOS 两项——证伪登记（主代理终裁选 A，不改代码）

ask ①「R3 追赶块 QOS 值 0x11=QOS_CLASS_USER_INITIATED（现误用 0x19）」与
ask ⑤「两处 QOS 注释标签互换勘正」**均不成立**，系批次 7 复核员的 SDK 标签映射
读反（该复核 findings 第 2、5 两项作废；其「0x11=QOS_CLASS_USER_INITIATED」的
标签断言与 SDK 相反，连同记录）。证据链（本 ask 全部实跑）：

1. **官方数值** [S]：R3 追赶块 `0x7764 mov w1,#0x5f5(lsl16)/0x77664 mov w0,#0x11 →
   0x7766c bl _dispatch_get_global_queue`=**0x11**；ViaSC SCShareableContent 枚举
   `0x3e718 mov w0,#0x19 → 0x3e720 bl`=**0x19**。全二进制 7 个调用点立即数：
   0x3e720=0x19、0x6f3b8/0x76514/0x76f68/0x7766c/0x823e8/0x91c18 均 0x11。
2. **SDK 定谳** [E]：`MacOSX.sdk/usr/include/sys/qos.h:133-138`——
   `QOS_CLASS_USER_INITIATED = 0x19`、`QOS_CLASS_UTILITY = 0x11`（USER_INTERACTIVE
   0x21/DEFAULT 0x15/BACKGROUND 0x09）。ask 的「0x11=USER_INITIATED」与头文件相反。
3. **自建五层全部一致** [E]（grep+产物反汇编实跑）：
   - 生成器：追赶块 `generate-mac-rebuilt.py:11506`=QOS_CLASS_UTILITY(0x11)（注释
     `[E] 0x77664 w0=0x11`）；ViaSC `:8218`=0x19（注释 `/*USER_INITIATED [E] 0x3e718*/`）。
   - 生成 .mm：`src/ax_native_mac.mm:11475/:8187` 同上。
   - 批次补丁脚本：`batches/lambda-blocks.py:308`（QOS_CLASS_UTILITY）/`batches/pip-methods-final.py:924`（0x19）。
   - md 四份：`lambda-blocks.md:84`（QOS_UTILITY 全局队列）/`pip-methods-final.md:116`
     （QOS USER_INITIATED 0x19）/`pip-controller-runtime.md:35`（QOS_UTILITY=0x11）/
     `stray-closeup.md:63`（global queue 0x19）——数值标签双正确。
   - 自建产物反汇编（otool -tV 866,920B，本 ask）：追赶块 `0xa538 mov w0,#0x11`、
     ViaSC `0x21174 mov w0,#0x19`；全产物 7 处 = 6×0x11+1×0x19，与官方逐点对应。
4. **无互换对象**：全仓（生成器/.mm/batches/*.py/batches/*.md/双产物）不存在任何
   QOS 数值与标签错配的两处——「互换勘正」无可执行对象。

处置：按主代理终裁（2026-11-21，选 A）——证伪登记于本清单，**不改任何代码/标签/
注释**；不为照顾复核报告字面修改已与官方二进制及 SDK 一致的正确记载。

## 2. ② FrameInfoPositiveNumber（0x4089c）位级决策表勘正——修实现+md+断言

### 机器解码定谳（ccmp nzcv=#2 路径直解，[S]）

```
0x40914 fmov  x8, d0                       ; bits
0x40918 and   x9, x8, #0x7fffffffffffffff  ; |bits|
0x4091c mov   x10, #-0x10000000000000      ; 0xFFF0000000000000（=-2^52）
0x40920 add   x9, x9, x10                  ; |bits|+0xFFF0000000000000（mod 2^64）
0x40924 lsr   x9, x9, #53                  ; x9=(|bits|<2^52 时=0x7FF；wrap 后=(|bits|-2^52)>>53)
0x40928 sub   x10, x8, #0x1                ; bits-1
0x4092c cmn   x8, #0x1                     ; GateA=gt ⟺ bits+1>0 signed ⟺ 正域
0x40930 mov   w8, #0x3ff
0x40934 ccmp  x9, x8, #0x2, gt             ; gt→flags=cmp(x9,0x3FF)；否则 nzcv=0x2（C=1）
0x40938 mov   x8, #0xfffffffffffff         ; 2^52-1
0x4093c ccmp  x10, x8, #0x0, hs            ; C=1→flags=cmp(bits-1,2^52-1)；否则 C=0
0x40940 b.hs  0x40950                      ; HS→拒；LO→通过（str d0/mov w23,#1）
```

| 输入位型 | GateA | x9 | GateB 前判 | bits-1 vs 2^52-1 | 终判 |
| --- | --- | --- | --- | --- | --- |
| +0.0（bits=0） | gt 真 | 0x7FF | HS | 0xFFFF…F（借位）≥ | **拒** |
| 正 denormal（bits∈[1,2^52-1]） | gt 真 | 0x7FF | HS | <2^52-1 LO | **过** |
| 正 normal 有限（[2^52, 0x7FEFFFFFFFFFFFFF]） | gt 真 | ≤0x3FE | LO | （门关 C=0） | **过** |
| +inf 与正 NaN（[0x7FF0000000000000, 2^63-1]） | gt 真 | 0x3FF | HS | ≥2^52-1 HS | **拒** |
| 负域全族（符号位 1，含 -0.0/-denormal/-normal/-inf/-NaN） | gt 假 | — | nzcv=0x2 C=1 | bits-1 巨值 ≥ | **拒** |

**通过集 = bits ∈ [1, 0x7FEFFFFFFFFFFFFF]**（>0 且有限）——与投影 scale 门
0x40dd4-0x40e34（`0x3fe`/`0xffffffffffffe`/`b.hi` 常量族，同 ask 复核口径）数学等价。
旧记「正 denormal/normal/+inf/正 NaN 过（bits∈[1,2^63-1]，IEEE NaN 差异如实复刻）」
（sck-frame-stream.md §三.3 原文）与解码矛盾——**+inf/正 NaN 应拒**。

### 修正与验证

- 生成器 G1（演练落地）：`DroraFrameInfoPositiveNumber` 判定行 `bits >= 0x8000000000000000ull`
  → `bits >= 0x7FF0000000000000ull`（+注释链勘正）；B1 同勘 `batches/sck-frame-stream.py`
  同源段（防 fresh 基线重放回退旧实现）；B3 勘 `sck-frame-stream.md` §三.3。
- [E] harness 双向验证（`/tmp/cua-recheck7/copybgra/`，批次 7 copybgra_test 骨架+
  本批勘正）：实现勘正后 **22/22 pass**——含「+inf 拒（勘正）」「正 NaN 拒（新例）」
  「最大有限过（DBL_MAX 新例）」；旧断言「+inf 过（官方 0x3ff 阈值上界）」随实现
  勘正作废（在实现未勘正的旧版上该断言通过=行为差实证）。
- 行为差影响面：消费点仅 ViaSC 帧块 ContentScale/ScaleFactor 键（真帧回调 TCC 门后
  不可达 [I]）；投影 scale 门（批次 7 已对齐同集）13 用例回归 13/13（§5）。

## 3. ③ R3 追赶块 w20 门定谳 + 0xa10 重挂写（0x775e8-0x776d4）

官方追赶块逐指令（[S]，本 ask 精确重提取，含前次被 Latency 尾注过滤的行）：

```
0x775e8 ldr  x8, [x19, #0xa28]     ; 槽位 epoch
0x775f0 ldar x9, [x19+0xf8]        ; 当前 gen（acquire）→ cmp b.ne 0x776ec
0x77600 ldarb w8, [x19+0x104]      ; active → tbz 0x776ec
0x77608 ldrb w8, [x19, #0x600]     ; boundsValid==1 → b.ne 0x776ec
0x77624/0x77628 ldr d4/d5, [x19, #0xa30/0xa38]   ; ★槽位点（最新调度点，非入参 pt）
0x7762c bl _CGRectContainsPoint(已发布面[0x5e0..0x5f8], 槽位点)
0x77630 mov x20, x0                ; ★w20 载荷=含点结果
0x77634 strb w0, [x19, #0xa10]     ; ★0xa10 重挂写=含点结果（1 占在飞位/0 清）
0x77638-0x7763c unlock
0x77640-0x77644 objc_retain(self)
0x77648 cbz w20, 0x77700           ; ★w20 门=含点结果（不含点不派发，直接返回）
0x77650-0x7765c dispatch_time(0, 0x5f5e100=100ms)
0x77664 mov w0, #0x11              ; QOS UTILITY（§1）
0x7766c bl _dispatch_get_global_queue
0x776c0 bl _dispatch_after         ; 简单 perform 块@0x77c44
0x776ec strb wzr, [x19, #0xa10]    ; 三门失败清在飞位 → unlock → 返回
```

三处修正（G2，演练落地）：
1. **w20 门**：旧承载 `[I] _probeScheduled != 0` 作废——w20=CGRectContainsPoint
   (已发布面, **槽位点**) 结果（寄存器源已全溯：0x773dc `mov x20,x1` 为查询返回
   bestWid 的主路径赋值被 0x77630 覆盖，追赶段内 w20 即含点结果）。
2. **含点判定改槽位点**（+0xa30/+0xa38 重读——查询期间新调度可改点，旧实现用本环
   入参 pt 为行为差）。
3. **补 0xa10 重挂写**（含点置 1 为追赶 perform 块占在飞位）+ 三门失败清 0xa10
   （0x776ec）；派发移锁外（官方序：unlock→retain→cbz→dispatch_after）。

同步勘正：B2 `batches/lambda-blocks.py` P5_OLD/P5_NEW 对整体升级（P5_OLD 扩为
fresh 基线整段、P5_NEW=R3_NEW 终态——fresh 链重放直达终态，[E]：对 14159 行
fresh 基线重放 8/8 全中且 R3_NEW 唯一命中=与 recheck7 G2 落地版逐字收敛）；
B4 勘 `lambda-blocks.md` §二 R3 段。

主路径门族（0x774ac-0x774f0）保留四门序不变（改 else-if 复合承载）；官方门失败
走 0x776d8 **清样本四槽+清 0xa10**，本实现保持批次 7 形态无操作直出——清样本差异
登记限制 3（ask ③未点名，不扩权）。

[E] 回归：lambda-blocks 回归 48/48 MATCH（R3 探针环可达面
pipStartInteractionTestPanel→move→sample→stop 全序列）；probe-matrix-v2 253 叶
稳定差 0（§5）。

## 4. ④ CompleteWindowCapture（0x3fefc）败者路径 lease 摘取 + notify 后释序

官方序（[S]）：`0x3ff5c tbnz w9 → 0x3ff84` 为**首写者/败者共同汇入点**——败者
（stage 已置位）跳过写入但同样执行 `0x3ff84 ldp x9,x22,[x8,#0xb0]`（摘 lease）+
`0x3ff88 stp xzr,xzr`（清槽）；解锁（0x3ff90-0x3ff94）→ 败者 `CGImageRelease`
自持 image（0x3ff98-0x3ffa0）→ **notify_one（0x3ffb0）→ lease 释（0x3ffb4 起
共享计数递减，减 0 → 0x3ffe4 析构+__release_weak 0x40010）**——lease 释于 notify
之后。

两处修正（G3，演练落地）：摘取移出首写者分支（败者共摘）；`leaseOut = nullptr`
移至 notify_one 之后。空槽（[I] 恒 null lease）下无行为差；lease 非空时官方序
保证唤醒先于租约析构（admission 语义）。

[E] 双版 mini-harness 对照（`/tmp/cua-recheck7/cwcseq_test.mm`，新版/旧版函数
原文取自演练 .mm 与仓内基线 .mm）：

```
[新版-recheck7] firstOk=1 firstWins=1 leaseTaken=1   ← 败者摘取 ✓（修正生效）
[旧版-批次7]    firstOk=1 firstWins=1 leaseTaken=0   ← 旧版 lease 滞留槽位（行为差实证）
```

notify 后释序无运行时观察点（notify_one 无 hook），以 [S] 指令序（0x3ffb0 bl →
0x3ffb4 cbz 链）为依据对齐，登记限制 4。

## 5. 终局对照与演练记录（全部本 ask 实跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 补丁演练（fresh 副本） | `python3 batches/recheck7.py <gen> --batches batches`（/tmp/cua-recheck7） | **8/8 全中**（G1-G3+B1-B5）；幂等复验重跑 exit 2（G1 锚 0 命中） |
| 生成 | `python3 generate-mac-rebuilt.py`（演练目录） | 136 exports / 136 implemented |
| 编译 | `node-gyp configure && make ax_native_mac_rebuilt`（删 build 后全量，gyp include 本地化） | **0 error**；警告=既有族（unused-function 等）无新增类别；产物 **866,808B**（基线 866,920B） |
| ⑦13 用例 | `ZCODE_CUA_LIVE_NATIVE=1 node batches/recheck7-projection.test.mjs <addon>` | 官方 **13/13** / 演练产物 **13/13** / 仓内基线 13/13 |
| ②harness | `/tmp/cua-recheck7/copybgra/copybgra_test`（勘正版） | **22/22 pass**（+inf 拒/正 NaN 拒/DBL_MAX 过新例） |
| ④harness | `/tmp/cua-recheck7/cwcseq_test` | 新版 2/2 pass；旧版败者摘取 FAIL=行为差实证 |
| v2 矩阵 253 面 | `node probe-matrix-v2.mjs <addon> <out> 650`（offA/offB/reb 三份独立进程）+深 diff | 官方自差集 1 格（captureApp elements/sample）；候选差 1 格 ⊆ 自差集；**稳定差 0** |
| elementAtPoint[400,300] 定谳 | 同进程交替 6 轮（off↔reb，700ms 间隔） | **identical ×6**（矩阵单轮 null=桌面 AXGroup 时段性环境态，批次 7 micro-stray §1 判定维持） |
| lambda 回归 | `node /tmp/cua-recheck7/regress-lambda.mjs`（regress.mjs 换产物路径） | **48/48 MATCH, 0 DIFF** |
| 杂散回归 | `node /tmp/micro-stray-verify/compare-stray.mjs <演练产物> 650 1204` | **SAME=44 DIFF=0 VOLATILE=0** |
| fresh 链收敛 | `batches/lambda-blocks.py`（修复版）对 14159 行 fresh 基线重放 | 8/8 全中（14365 行）；R3_NEW 在 fresh 重放版与 recheck7 演练版各唯一命中=逐字收敛 |
| 真生成器未触碰 | `md5 generate-mac-rebuilt.py` 首尾 | `1955e16ef65474cdfd44e5d2ce2c7fe3` 不变 |
| 语法完好 | `python3 -c "ast.parse(...)"` | recheck7.py / lambda-blocks.py / sck-frame-stream.py OK（B2 首版三引号闭合笔误已修，见 §6） |

## 6. ⑥⑦ 补档与 B5 落地

- **⑥ U 落位整合后实测口径**（B5 已落地 micro-stray.md §2.1 表后+§2.1 S3 行）：
  [E] `nm -p <产物> | grep -c " U "`——整合产物 866,920B=**458**（官方 490 /
  本批前同环境基线 438 / micro-stray 演练产物 451）；15 目标符号 14 在场，
  `__ZNSt3__111timed_mutex4lockEv` 整合产物与官方 **双侧均无**（S3 行「+lockEv
  伴生」注记勘删——defer_lock 路径不引 lock()，落位三件）；
  `__ZNSt3__119__shared_weak_count4lockEv` 在场（sck-frame-stream E3 承担，批次 7
  整合裁定「域效果不损失」落位验证闭合）。
- **⑦ 13 用例单测补档**：`batches/recheck7-projection.test.mjs`（`ZCODE_CUA_LIVE_NATIVE=1`
  运行；参数面 5+scale 位级门 5+几何门 2+数值通过 1——按投影函数 0x40cf0/scale 门
  0x40dd4 重写，含批次 sck-frame-stream §五的非零 origin 数值断言
  crop=[5,10,350,250]/pointer=[5,8,350,250]）。

## 7. 补丁锚清单（batches/recheck7.py）

| 锚 | 目标 | 内容 |
| --- | --- | --- |
| G1 | 生成器（演练） | ②FrameInfoPositiveNumber 注释+判定行（0x7FF0000000000000 上限） |
| G2 | 生成器（演练） | ③追赶块重写（槽位点/w20 门/0xa10 重挂写/锁外派发）+主路径 else-if 承载 |
| G3 | 生成器（演练） | ④败者共摘 lease+notify 后释序 |
| B1 | batches/sck-frame-stream.py | ②同源段勘正（防重放回退） |
| B2 | batches/lambda-blocks.py | ③P5_OLD/P5_NEW 对升级（fresh 链直达终态） |
| B3 | batches/sck-frame-stream.md | ②§三.3 位级表勘误（勘误于批次 8·recheck7） |
| B4 | batches/lambda-blocks.md | ③§二 R3 段勘误 |
| B5 | batches/micro-stray.md | ⑥U 落位补段+S3 行三件勘正（2 锚） |

B2 首版有 P5_OLD 三引号闭合笔误（`}"` 漏两引号致 lambda-blocks.py 落地后
SyntaxError）——已修（真文件与 recheck7.py 同步），修复版重演 8/8+语法 OK+fresh
链 8/8；事故与修复如实登记。

## 8. 限制与未验证项（limitations，如实）

1. **①⑤按证伪登记**（§1，主代理终裁选 A）：批次 7 复核 findings 第 2、5 项作废；
   本域未获得该复核报告原文，作废对象以 ask 转述的断言原文为准登记。
2. **主路径门失败清样本未修**（§3）：官方 0x776d8 清样本四槽+清 0xa10 vs 本实现
   无操作直出——ask ③未点名该差异，登记待后续裁决（影响面=样本槽保留旧值直到
   下一环覆盖）。
3. **②②行为级官方侧对照不可达**：FrameInfoPositiveNumber 为内部函数无 NAPI 导出，
   官方行为以反汇编机器解码为据（[S]）；harness 断言翻转以解码为准绳。
4. **④notify 后释序无运行时观察点**：condition_variable notify 无 hook，序对齐以
   [S] 指令序为据；harness 覆盖摘取/首写者胜/败者 image 释放面。
5. **③追赶块/④ViaSC 真流不可端到端**（TCC 门，批次 7 同裁决）：R3 可达面
   （pip 测试面板链）48/48 回归；追赶块 w20 门分支与 0xa10 重挂写在真流触发面
   [I]（反汇编逐指令+[E] 编译承载）。
6. **演练环境 node headers 与仓内构建不同**：演练产物 866,808B 与仓内基线
   866,920B 差 112B（G2/G3 指令布局变化），U/尺寸对照一律同环境，未跨环境断言。
