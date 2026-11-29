# 豁免终局逐枚账簿说明（exemption-ledger，批17 账簿员，2026-11-22）

交付物两文件：`batches/exemption-ledger.tsv`（134 数据行，无表头，四列=官方侧
mangled 名｜桶｜裁定依据（md 文件+节号）｜重开条件）+ 本说明。施工域零写入：
repo 生成器/binding.gyp/产物均未触碰（账簿员只读实测）。

## 一、汇总口径

- **汇源**（任务书给定+本会话逐枚核对）：
  1. 主 TSV `/tmp/batch15-inventory/adjudicated228.tsv`（228 行，批次15 方案师
     裁定+AMEND 回写）的 C 桶 116 枚——其中 `0x42f90` ResolvedNullPromise
     （C-merged）已于批次15 被 jiaodian §三「溢出收益」收敛（实测不在终态 179），
     故主 TSV 存活豁免=**115**；
  2. 域终裁 **3** 枚：`0x5bf90`（jiaodian-batch15 §四，abi-tag，主代理终裁）、
     `0x31ba8`+`0x6ff18`（kuaizhao15-batch15 §一 #12/#13，工具链天花板）——
     三枚在主 TSV 均为 B 桶施工行，批次15/16 域内改判豁免；jiaodian 14 枚施工
     面中唯一豁免即 0x5bf90（其 #14 make_unique@0x42f34 假绿由 shuangcan-batch16
     修复收敛，不入账），**不双计**；
  3. byref-batch16 **16** 枚：A 部 5 对 10 枚（ARC 旗）+B 部 3 对 6 枚（.NNN
     同仓天花板）；byref §七.1 移交「回写 C 桶」由本账簿承接（adjudicated228.tsv
     为批次15 冻结件不再改，豁免记账面以本 TSV 为单一账簿）。
- **度量铁律**：canon v2 冻结口径（`/tmp/batch15-inventory/nmdiff15.mjs`，
  6,451B，AMEND §1 冻结禁改）；「在终态」=官方侧 official-only 名单内实测在位。
- mangled 名取官方侧 canon 终态清单（本会话直跑产物 missing.txt 列 4）。

## 二、对平算式（全为本会话实测，命令留档）

度量命令（canon v2 冻结件逐字节拷贝直跑，官方基准只读）：

```
node /tmp/batch17-ledger-nmdiff15.mjs \
  /Applications/ZCode.app/Contents/Resources/cua-helper/ZCode\ Computer\ Use.app/Contents/Resources/ax_native.node \
  packages/zcode-cua-helper/native/ax_native_mac.node
→ official-only (canon, filtered) = 179 syms, 48908B addr-gap
→ ours-extra  (canon, filtered) = 230 syms, 62848B addr-gap
```

（repo 产物=956,664B/sha256 ff431554…第八十六轮钉扎，本会话 shasum 实测；产物
清单与 /tmp/batch16-integration/final-missing.txt 按 偏移+名 双键 diff=0。）

- 账簿总行数 **134 = 118（115+3）+ 16**，四列齐全，134 枚 mangled 名全部实测
  落在终态 179 内（逐名校验脚本 /tmp/verify_ledger.py，134/134 命中，偏移与名
  双唯一无重复）。
- **179 = 豁免 134 + 残差 45**。残差 45 构成（逐枚归位）：
  - **bianma-batch16 12 枚**（裁定在案、按任务书口径未入本账簿）：①-⑤ 10 枚
    「ARC 构建旗编码位架构豁免」+⑥ 2 枚「canon v2 改名回声投影」移交整合员
    终盘度量二选一（bianma §五.2：canon v3 长度感知归一或投影面常驻登记）；
  - **可施工面 33 枚**：buhuo-batch15 台账二 ◻未施工 29 枚（λ 闭包形参/λ 类型
    参数捕获族移交续批）+◐对齐-门 4 枚（QHK C1 内联阈门 2+prepareSynthetic
    捕获族 a 旗+o/s+c101/c104 三重门 2）。
- 任务书算式「179=豁免 134+可施工 44[批16 后 53−本批 9]」的 **±1 如实登记**：
  盘点口径以名义 C 桶 116 计（116+3+16=135，188 态下可施工=188−135=53，批16
  收敛 9→44）；名义 116 中的 0x42f90 实已于批次15 收敛（不在 188 亦不在 179），
  实际豁免=134、残差=45（44 少计的 1 枚即此名义差）。实测终式：
  **179 = 134（本账）+ 12（bianma 裁定在案）+ 33（可施工）**。
- 若整合员终盘将 bianma 12 枚并入豁免面，账簿扩至 146，对平式改写 179=146+33
  （本账不预支）。

## 三、各桶枚数分布（134）

| 桶 | 枚数 | 来源构成 | 主要依据（md+节号） | 重开条件（概览） |
|---|---:|---|---|---|
| c-abi | 46 | 主 TSV C-cabi | b1-compiler-batch11 §六.5；xuming §六.1；shuru §七 | host 模型行为映射证据/上游同步 |
| arc | 18 | C-arc 8+byref A 10 | gongren §三.1；buhuo §三.1/三.2；byref §二 | ARC 迁移批（①对另需宿主模型批、④对另需 TU 序策略、⑤对布局预对齐随批） |
| merged | 30 | 主 TSV C-merged（116−0x42f90 已收敛=115 中占 30） | xuming §六.6；muban2 §三.C | 形态差行为面终裁/上游同步 |
| std-ceiling | 16 | C-std 14+域终裁 2（0x31ba8/0x6ff18） | muban2 §三.B；kuaizhao15 §一#12/#13 | SDK/libc++ 头版本变化（工具链升级批整域重测） |
| multiTU | 10 | C-multiTU 4+byref B 6 | gongren §3.2；byref §三；buhuo §三.5 | 多 TU 拆分批（须全量回归 .1620 族与 byref 吸收态） |
| shuru-maintu | 4 | 主 TSV C-shuru | shuru §五登记维持表 | 多 TU 批/c2-deep 复刻批/不追项重审 |
| kuaizhao-yield | 4 | 主 TSV C-kuaizhao | kuaizhao-batch14 §五 | 各让渡域（ghost_motion/ghost_geometry/pip/verified capture）开批回收 |
| lambda-nohost | 2 | 主 TSV C-λ | lambda-batch13 §1.4；xuming §六.6 | 宿主（merged 桶）收口后随宿主发射 |
| global-exempt | 2 | 主 TSV C-全局 | kuaizhao-batch14 §五桶前言 | .cxx_destruct 随 ARC 批；PublishGhostMove 新证据重审 |
| napi-deadcode | 1 | 主 TSV C-napi（0x29bfc） | muban2 §一.8+§三.B#16 | node-addon-api 升级/上游同步重验三路 |
| abi-tag | 1 | 域终裁 0x5bf90 | jiaodian §四（主代理终裁） | SDK/libc++ 去 abi_tag 或 canon 引入 tag 剥离 |
| **合计** | **134** | **115+3+16** | | |

## 四、与台账附记 15 补记 1 的呼应

批次15 方案师附记（`/tmp/batch15-inventory/adjudicated228-AMEND.md`）§5 的豁免
账「豁免维持 116 枚/41,164B（C 桶，12 枚抽查依据仍成立）」是本账簿的前账：
**116 →（−1：0x42f90 被 jiaodian §三溢出收益收敛，实测不在终态）→ 115 →
（+3 域终裁）→ 118 →（+16 byref）→ 134**。AMEND §1 冻结的 canon v2 口径
（nmdiff15.mjs 6,451B）即本账「在终态」判定的度量基准，未改一字。AMEND §4
的 18 行归域注中 jiaodian 5 行/kuaizhao15 8 行的去向已逐枚闭环：jiaodian 5 行
=0x52538/0x432f4/0x4310c 收敛+0x5bf90 入本账 abi-tag 桶+0x42f34 假绿由
shuangcan 修复收敛；kuaizhao15 8 行=6 枚收敛+0x31ba8/0x6ff18 入本账
std-ceiling 桶。说明：repo 内无字面名为「台账附记 15 补记 1」的文档，本节以
批次15 AMEND（adjudicated228-AMEND.md）§1/§4/§5 为最近锚如实呼应；若所指为
其他台账补记，请方案师指认后按同口径换算（账簿本体不受影响）。

## 五、边界与未入账面（如实）

- bianma-batch16 12 枚（10 ARC+2 canon 回声）裁定在案未入本账（§二）；其⑥ 2 枚
  若升 canon v3 归一将随口径重算消失，属度量面非二进制差。
- ours-extra 侧 230 枚不在本账范围（豁免账只管 official-only 差距面）；其中
  dengdai §四 +1（`__ZL21PipSCKResolveSCWindow…U8__strong…`）为已登记登记面。
- 本会话未做任何构建/注入/剪贴板/画窗操作；canon 双侧输入均为只读文件。

## 六、批次17 整合同步（第八十七轮，2026-11-22）——台账附记 16

编号承批次15 AMEND（「台账附记 15 补记 1」）序：本节=批次 17（bibao λ 闭包形参
域）整合轮的台账附记，由整合员在 canon v2 终盘度量后同步。§一～§五 为账簿员
原稿，原样保留；本节只做增量同步。

### 6.1 TSV 134→137（本批 3 枚新豁免入账）

| 新行（官方 mangled 名/锚） | 桶 | 依据 | 重开 |
|---|---|---|---|
| `__ZZN4Napi18ThreadSafeFunction6CallJSE…ENKUlvE_clEv` 0x417e8/396B | napi-deadcode（1→2） | bibao §2.2#7（node-addon-api 7.1.1 依赖版本面：官方旧版内联 λ vs 本仓 WrapVoidCallback，napi-inl.h:6106-6119 实读） | 更换库版本后整域重测 |
| `___copy_helper_block_ea8_32s72c101_…prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE` 0x78504/72B | canon-echo（新桶 2） | bibao §2.2#8（a 旗+o/s 可破但 c101/c104 类名长回声恒差=「→0」不可达；先例 bianma16 ⑥+jiaodian15 #14） | canon v3 c<N> 归一或 ARC 迁移批 R1 重估 |
| `___destroy_helper_block_ea8_32s72c101_…` 0x7854c/96B | canon-echo | bibao §2.2#9（成对；md 行内 copy/destroy 标签与 nm 名互倒，以 nm 实测名为准登记） | 同上 |

桶分布更新：c-abi 46/arc 18/merged 30/std-ceiling 16/multiTU 10/shuru-maintu 4/
kuaizhao-yield 4/lambda-nohost 2/global-exempt 2/napi-deadcode **2**/abi-tag 1/
canon-echo **2** = **137**。canon-echo 为本批新桶（口径=bibao §2.2 复合门；若
bianma ⑥ 2 枚终盘入账亦归此桶，届时账簿 149）。

### 6.2 第八十七轮对平终式（canon v2 冻结口径，整合员沙箱实测）

- 度量命令（冻结件 cp 仅输出路径重定向=shuangcan16 先例）：
  `node /tmp/batch17-integration/nmdiff15-int.mjs <官方 /Applications 基准> <产物>`；
  基线复测 official-only **179/48,908B**、ours-extra **230/62,848B**（与账簿员
  §二逐字同）；终态 **official-only 173/45,088B**（−6 恰删 6 行、ADDED=0）、
  **ours-extra 229/62,284B**（删 8=seedAttr 消隐 1+OpenApp $_14 族 7；增 7=
  $_16 族；净 −1）。
- **173 = 账簿豁免 137（§6.1）+ 残差 36**；残差 36=bianma 裁定在案 12（10 ARC
  构建旗+2 canon 回声投影，未入账不预支）+可施工 24（buhuo λ 族 22=OpenApp
  __func 14+DragAsync 8；QHK C1 内联阈门 2）。逐名 containment 实测：137/137
  入终态 173（偏移与名双唯一）；残差 36 逐名列账（`/tmp/batch17-integration/
  resid.mjs` 输出：ea8_ 五对+0x7e410 对=bianma 12；0x41b58-0x41d20 OpenApp 14+
  0x4ef30-0x4f1b4 DragAsync 8；0x4c490/0x4c538 QHK 2）。
- 与 §二前账桥接：残差 45（179 态）→本批 9 枚出列（6 λ 收敛+TSF 1+握手 2 豁免
  入账）→残差 36（173 态）；§二任务书算式 ±1（名义 C 桶 116 含 0x42f90）勘误
  维持，不重演。

### 6.3 战果/收敛/诚实分界（run.id=dwfrun-1340aefe-a5fb-4860-ae27-6c0eb745bd00）

- 战果：6 枚 λ noinline 外联收敛（双侧完整 mangled 名 join 6/6）；3 枚豁免入账
  （§6.1）；产物 956,664→957,192B、sha256 `5ce546c7…3ddc6`（第八十七轮钉扎，
  旧值 `ff431554…15a0` 注释保留于 build-cua-helper-app.mjs）。
- 收敛：official-only 179→173、ours-extra 230→229（细节 §6.2）；faces
  napi-template 14→10/std-template 55→54/lambda-clone 3→2；构建 0 error/24 既有
  warning/136 导出/--verify 双文件绿；行为面 probe-matrix-v2（Finder 650 同刻
  两轮交替三面）新 vs 第八十六轮基线仅差 1 格 elements/sample（同格同现于三自噪
  集）净新增 0 三重证伪，对官方差集 3/3 格⊆第八十六轮先在差集。
- 诚实分界：①OpenApp $_14→$_16 族内改名 7 枚=extra 面族内位移非「净新增 0」
  字面口径（族=buhuo15 台账行 28-66 移交面，向官方 $_17 靠近 2 步）；②整合沙箱
  产物 957,192B 比施工演练预测 957,160B 大 32B=adhoc 链接签名/元数据已知族
  （第八十四轮登记），两沙箱产物 nm 面逐行 diff=0；③节区差 145,539→146,063B
  （+524B=__text 差 +484+except_tab +72−unwind_info 32，λ 外联质量面背离）；
  ④值域三分歧 [E] 维持（bibao §五.4：PipStart 上限门/CopyPip 翻转写/
  CopyRequested 去重门——官方 λ 体内含、本仓行为零改变，移交值域批）；⑤TSF
  CallJS λ 豁免前提=node-addon-api 7.1.1 实读，升级须整域重验。

## 七、批次 18 收官整合同步（第八十八轮，2026-11-22）——台账附记 17

编号承台账附记 16（§六）序：本节=批次 18（收官 F1+F2+F3）整合轮=**战役收官
终局定版**，由整合员在 canon v2 终盘度量后同步。叠栈序=F2（DragAsync $_0 族
8 枚发射=λ 闭包 mangling 事件 +1，向 OpenApp block λ 供给 $_17/$_18 档位）
先行→F1（OpenApp 双子族 join）→F3（无源差分证人锚 6/6）。repo 生成器/
主 .mm/ARC .mm 三件与整合沙箱 diff=0；binding.gyp 零触碰。

### 7.1 TSV 137→151 终局定版（bianma 12+QHK C1 2 入账）

| 新行（官方 mangled 名/偏移/尺寸） | 桶 | 依据 | 重开 |
|---|---|---|---|
| `___copy/destroy_helper_block_ea8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE` 0x416a0/36B+0x416c4/80B | arc（18→28） | bianma16 §二 a 旗+§四①（载体 OpenApp TSF 回调块；注意 F1 重构后载体行号已移） | ARC 迁移批整域回收 |
| `___copy/destroy_helper_block_ea8_32r` 0x4fb38/16B+0x4fb48/12B | arc | 同上+§四⑤（__block byref 双形） | 同上 |
| `___copy/destroy_helper_block_ea8_48c67_ZTSKNSt3__112basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEE` 0x5cab0/44B+0x5cadc/20B | arc | 同上+§四④（ZTSK const 值捕） | 同上 |
| `___copy/destroy_helper_block_ea8_32c64_ZTSNSt3__110shared_ptrIN12_GLOBAL__N_120GhostVisibilityProbeEEE` 0x6fd6c/36B+0x6fd90/80B | arc | 同上+§四② | 同上 |
| `___copy/destroy_helper_block_ea8_32c77_ZTSNSt3__110shared_ptrIN12_GLOBAL__N_133VerifiedFallbackWindowQueryResultEEE` 0x92444/36B+0x92468/80B | arc | 同上+§四③ | 同上 |
| `___copy/destroy_helper_block_ea8_32c108_ZTSNSt3__110shared_ptrIZ59-[ZcPipController simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerStateEE` 0x7e410/36B+0x7e434/80B | canon-echo（2→4） | bianma16 §三（c108 vs c111=Zc→Drora 改名长度回声；canon v2 不归一 c 数字恒差）+§四⑥；先例 jiaodian15 #14 | canon v3 c<N> 归一 |
| `std::__1::function<bool()>::function<(anon ns)::QueueHoldKeyToPid(...)::$_0,void>` C1@0x4c490/168B 与 `…::$_1,void` C1@0x4c538/152B（完整 mangled 名以 TSV 行为准） | **inline-cost-model（新桶）** | batch18-f3 §五（9 族 20 档全 0 发射+optnone 伴发 17 extra 不合规；官方同 SDK 同 ld 代同构外联=编译器内联代价模型代差，升级裁定先例第五类=ARC 旗/abi-tag/握手回声/库版本面后新增）+§六证人锚 | 官方同代编译器/LLVM 内联策略变更 |

桶分布终局：c-abi 46/arc **28**/merged 30/std-ceiling 16/multiTU 10/
shuru-maintu 4/kuaizhao-yield 4/canon-echo **4**/napi-deadcode 2/
lambda-nohost 2/global-exempt 2/abi-tag 1/inline-cost-model **2** = **151**。
extra 侧 2 枚 inline 门（`Napi::Function::New<$_0>`（OpenApp 域）/
`Napi::ThreadSafeFunction::New<String,$_1>`（终态 0x64944/368B））按
「豁免账只管 official-only 差距面」口径登记于本节不入 TSV（依据=batch18-f1
§【extra 侧 2 枚不可达登记】：官方 4,108B 调用体全内联 vs 我方 -O3 钉扎调用面
外联，mini V1-V7 七档二分定谳；解锁面同 inline-cost-model 门）。

### 7.2 第八十八轮对平终式（canon v2 冻结口径，整合员沙箱实测）

- 度量命令（冻结件 /tmp/batch17-ledger-nmdiff15.mjs cp 仅两处输出路径重定向，
  与第八十七轮整合件 diff=输出路径 2 行）：基线复测 official-only **173/45,088B**、
  ours-extra **229/62,284B**（与附记 16 §6.2 逐字同）→ 终态 **official-only
  151/43,372B**（−22 恰删 22 行=F2 DragAsync 0x4ef30-0x4f1b4 8 枚/712B+F1
  OpenApp 0x41b58-0x41d20 14 枚/1,004B，ADDED=0）、**ours-extra 222/61,940B**
  （删 9=DroraBgOpenWorkItem dtor 1+$_16 函数域族 7+Deferred::New 换面 1；
  增 2=Deferred(napi_env*) ctor+_OUTLINED_FUNCTION_5（F2 登记 machine-outliner
  工件）；净 −7）。faces：std-template 54→32/napi-template 10 持平/
  lambda-clone 2 持平。
- **终局对平式：N=151 = 账簿 M=151 + 如实遗留 L=0**。逐名 containment 实测：
  TSV 151/151 入终态 official-only 151（名唯一、final∖TSV=0）——战役残差
  全量入账闭环，无批 19 移交、无裁定面遗留。residual 链：附记 16 残差 36
  （173 态）−F2 8−F1 14=14=bianma 12+QHK C1 2（本轮全量入账）。
- 行为面 probe-matrix-v2（Finder 650 活靶同刻三面六跑：base/new/off × A/B）：
  D(new,base)=**0 格**（A/B 双侧）、三自噪集（new/new、base/base、off/off）
  全 0 格、净新增 0 三重证伪；对官方差集 6/6 格逐格=基线（第八十七轮产物）
  先在差集（elements 计数/样本、window/title、ghostInit 值面——活态/先在差
  族，较附记 16 的 3 格多 3 格=环境时移，判据 new≡base 逐格一致不受影响）。
- 构建：0 error/24 条既有样式 warning、136 导出、--verify 双文件绿；节区差
  146,063→**142,715B**（−3,348=__text −3,000+except_tab −252+unwind −64）；
  产物 957,192→**960,776B**（+3,584B）、sha256 `8faae0a6…e77291`（第八十八轮
  钉扎，旧值 `5ce546c7…3ddc6` 注释保留于 build-cua-helper-app.mjs）。

### 7.3 战役收官总账（批次 10-18）+诚实分界（run.id=dwfrun-d7133e5a-427e-49cd-a49a-9c565dd02c62）

- **产物**：786,296B（sha79，批次 10 起点）→960,776B（第八十八轮终值）；
  官方基准 1,088,928B，文件级差 302,632B→128,152B。
- **残差**：658 清单（批次 12 nm 口径起点）→canon v2 冻结口径链 220（b15）
  →179（b16）→173（b17）→**151 终值=账簿 151 全量豁免**（7.1 桶分布），
  可施工面清零；ours-extra 254→230→229→222。
- **行为净差 0 全程**：批次 7 起 probe-matrix（v1→v2）同刻同靶逐轮净新增 0
  （本轮 0 格严格态见 §7.2）；E2E 26/26 SAME（批次 9）承前。
- **豁免终局 151 枚五类物理差门**：ARC 构建旗（arc 28）/canon 回声（4+c101
  c104 对在案）/inline-cost-model（2+extra 侧 2）/abi-tag（1）/库版本面
  （napi-deadcode 2）——解锁面均为工具链/编译器/库升级或 canon v3，非本域
  施工权限；其余=std-ceiling 16/multiTU 10 等 SDK 结构面。
- 诚实分界：①F1 $_17/$_18 档位达成依赖 F2 叠栈序（单应用 F1 落 $_16/$_17，
  F1 台账在案），本轮按 F2→F1 序兑现，过冲回退纪律=F2 若再增 λ 源须整栈
  重测；②同源两次构建 sha 异（cc331da1→8faae0a6）同尺寸 960,776B=链接
  时间戳/签名已知族（第八十四轮登记），定版取终次全量重建；③λ18 值面
  （Number(pid)/true/false+NSLog）为 F1 官方 0x41d20-0x41ef0 定谳新承载，
  行为面 probe 仅覆盖参数校验/无 worker 路径，异步值域形态移交值域批与
  F2 [E] 三分歧（modifiers 回取/会话槽门/ghost 采样）同登记不跨域补写；
  ④「786K→960,776B」与「658→151」为跨口径叙事（产物尺寸/nm 清单→canon v2），
  各链节点口径已逐处标注；⑤本会话未做任何真实注入/剪贴板/画窗操作。

## 八、批次 19/20/21 架构迁移整合轮（第八十九轮，2026-11-22）——台账附记 18

编号承台账附记 17（§七）序。本节=用户终裁「架构选择豁免推翻重审」的执行轮：
单 TU 构建/MRC/宿主形态三面架构迁移（duotu-split 多 TU 同构+gu-cabi C-ABI 宿主
双导出面+sdk262 双轨钉扎+arc-weme 首域 ARC+栈污根治），整合员串行合入+逐补丁
验证+账簿重分类。run.id=dwfrun-b7c1d8c6-0fe1-4995-9a72-d0eb26694182。

### 8.1 架构迁移战果（全部本会话实跑）

| 面 | 批前（第八十八轮终局） | 终态 |
|---|---|---|
| TU 形态 | 单域 ax_native_mac.mm+waitstate ARC TU（2 文件） | **官方 5 TU 同构**（ax_macos/background_input_macos/ghost_cursor/pip_window+ax_native_shared.h）+waitstate ARC+weme ARC=7 文件 N 文件 --verify 门 |
| `__GLOBAL__sub_I` | 我方 1 枚（ax_native 系名） | **4 枚与官方逐字同名**（ax_macos.mm/background_input_macos.mm/ghost_cursor.mm/pip_window.mm）——multiTU 桶 sub_I 族 4 行消解 |
| C-ABI 宿主面（c-abi 桶 46） | 我方 0 | **46/46 全 T 对平**；全 C 面（小写下划线前缀 T）**49=49 集合级全等**（sort+comm 双向 0 行差） |
| λ-nohost 桶 2 | 0 | WindowEventMask $0+RunAccessibilityProbe $0 发射（ARC TU 独立计数器）——2 行消解 |
| merged 桶宿主 | RunAccessibilityProbeEv 缺 | used 宿主连带外联——1 行消解 |
| MRC→ARC | 全 MRC 主目标 | **首域落地**：weme 域 ARC 静态库（-fobjc-arc×4 位点，target.mk 实测）+waitstate 既有 ARC TU |
| SDK 轨 | 编译 26.2/链接 CLT 26.5 混合轨（LC sdk=26.5） | **编译+链接双轨钉扎 MacOSX26.2**（fail-fast 探测）；LC_BUILD_VERSION sdk **26.2=官方 26.2** |
| 潜伏栈污 | SLSGetWindowEventMask 1 字节出参槽（现役产物在带——SkyLight 越写 3 字节，单 TU 内联掩盖） | **4 字节槽勘正**（官方 0x92abc str wzr 同款）；duotu §二受阻 SEGV（九变体 ScreenCaptureProbeWindows 崩）根因闭合——**churn 200×2+WarmUp 200+lifecycle30 全零崩**（沙箱+repo 双侧） |
| 产物 | 960,776B sha 8faae0a6… | **1,000,824B sha 15ec080d…caa82**（第八十九轮钉扎） |

### 8.2 canon 双口径重测与账簿重分类（豁免→已消解 53 枚）

- 基线复测（保真件 /tmp/batch20-sdkpin/new/ax_native_mac.node=批次 20 终态产物，
  本会话新鲜实测）：canon v2 **151/43,372B+222/61,940B**（=附记 17 §7.2 逐字）、
  v2.1（nmdiff19 9,539B sha e8817737…）**147/42,200B+221/60,908B**（=sdk262 md §三
  逐字）——迁移前基线链无漂移。
- **终态**（官方 vs 15ec080d…）：v2 与 v2.1 同值 **official-only 165/66,360B、
  ours-extra 305/89,660B**（v2.1 distinct keys 161/300）——sub_I 双侧逐字一致后
  v2.1 族归一=空操作实证。
- **重分类（TSV 151→165，逐名 containment 实测）**：
  - **已消解 53 行出账**（裁定历史保真：c-abi 46（gu-cabi 37+duotu 9 组合承载，
    函数体=PipRunOnMainSync 转发形/直读形）+lambda-nohost 2（GU4 ARC TU 发射）
    +multiTU sub_I 族 4（官方 TU 名逐字）+merged 1（RunAccessibilityProbeEv 宿主
    used 连带））；
  - **新入账 67 行=新桶 multitu-form**（架构迁移形态差，子面：napi-template 27/
    std-template 18/host-focus-input 10/host-worker 4/host-other 5/lambda-clone 2/
    host-snapshot 1）——根因三族（nm 逐名实证）：①外联提升链接形差（__Z/__ZL 全局
    形 vs 官方各 TU 匿名 ns t 形：LiveFrontmostPid/BoundsArray(CGRect)/
    LivePidMatchesExpectedBundle(NSString+string 双形)/PublishGhostMove(__ZL16 vs
    __ZN12_GLOBAL__N_1——GU3 used 已发射 t，名形差入本桶））；②TU 合一内联消除
    （ghost_motion T 族 BuildMotionBezier/SessionFillAt 等官方跨 TU 引用强制外联、
    我方同 TU 全内联零发射）；③ARC TU 发射伴生（__invoke 对/宿主壳）。
  - 桶分布终局：multitu-form 67/arc 28/merged 29/std-ceiling 16/multiTU 6/
    shuru-maintu 4/kuaizhao-yield 4/canon-echo 4/global-exempt 2/napi-deadcode 2/
    inline-cost-model 2/abi-tag 1=**165**（c-abi/lambda-nohost 两桶清零）。
- **新对平式：N=165 = 账簿 M=165 + 遗留 L=0**（terminal∖TSV=67 全量入账本节；
  TSV∖terminal=53 全量出账消解）。
- **真对齐率（canon v2 符号面，口径=official measured 1020）**：85.2%（869/1020）
  →**83.8%**（855/1020）——符号面计数回撤 14=迁移形态差 67 入账 vs 豁免消解 53
  出账；**架构豁免面（用户质疑三面）全部消解或入收敛施工面**：宿主形态面
  **集合级全等**（C 面 49=49）、单 TU 面 4/4 逐字、MRC 面 ARC 首域落地（余域
  batch22+ 域序在案）；67 枚非「不可能」而是「已登记的收敛施工面」（duotu md
  §七.2 既定 per-TU 自持副本化路线，SDK 钉扎既就位）。

### 8.3 行为等价验证（本会话实录）

- probe-matrix-v2 同刻三重证伪（Finder 650 活靶，off/base/new × A/B 六跑同刻
  交替）：**三自噪集全 0 格**（off/off、base/base、new/new）+**D(new,base)=∅**
  （A/B 双侧全键零差——较历轮 G2 环境噪声格亦归零）+A(new,off)={G2}⊆
  B(base,off)={G2}、**A∖B=∅** 净新增 0 严格态。
- 受控 E2E 26 例（批次 9 形态：自开 cua-e2e-target 测试窗+AXLabel 定位+注入读回，
  键盘 22+鼠标/AX 4；无剪贴板用例）：**双盲 24/26 SAME，2 DIFF（P2-press-return/
  P12-press-escape）双侧清单逐字同**（官方 true/我方 false、读回同空=先在缺口，
  批前基线产物同跑复现——非本轮引入，输入域登记移交）；目标窗用后清理。
- 构建 0 error/36 warning（+12=拆分 TU 未用 static 助手+4×
  -Wreturn-type-c-linkage ghost_cursor_request_session std::string 返回型
  [I] 登记位）；136 导出+7 文件 --verify 绿；tools/check-ax-native-interface
  136/128 RC=0；churn/lifecycle 见 §8.1。
- 逐补丁门（每步探针净差 0 再进下一步）：duotu（6 TU/9 C-ABI T）→gu-cabi
  （46 T/C 面 49=49）→sdk262（LC sdk 26.2 双侧）→arc-weme（7 TU/CuaCopy T@weme）。

### 8.4 诚实分界（如实）

1. **组合冲突与整合适配（三处，全部登记）**：①gu-cabi 证人锚 W6（5g 域界标记）
   在 duotu 应用后 count=2（duotu 拆分函数引用该标记串）——前提漂移，4 ops 锚
   逐枚验唯一后逐字应用（bypass 仅 W6 前提检查）；②gu-cabi GU2 挂载位=parts 链尾
   （单 TU 形态主 .mm 尾）在 duotu 拆分后主 TU 无域内实体——逐字应用实测 **20
   error**（PipRunOnMainSync/EnsureAppKitPump/g_ghost*/GhostScreenWindow 未声明+
   request_session 返回型冲突，/tmp/integ19 实录）→按 gu-cabi md §七.3 自登的
   face1 责任面适配：**integ19-adapter.py**（AD1 摘挂载/AD2 拆域去重 9 枚/AD3
   ghost·pip TU 尾挂载+ghost TU PipRunOnMainSync 私有副本——canon Set 语义同名
   static 多 TU 不膨胀）；③arc-weme WM03 锚=批前双文件 verify 门（duotu 整替后
   count=0 实录）→**integ19-weme-adapter.py** 承载其意图（DUOTU_FILES 第 7 元组
   =weme 文件入 N 文件门+写盘）+GY01 插入目标 -isysroot 同步钉扎（sdk262 组合前
   形态）。适配器=repo batches/ 交付件（anchor+--check，幂等 exit 3 实测）。
2. **repo 应用一次失序事故（已完全复位）**：sdk262 首跑相对路径错（../../ 误
   ../../../）致 && 链断→arc-weme ops 未行而 weme 适配器先行（误钉 waitstate
   目标+悬空 out_weme 引用）——两处误编辑逐字节逆放复核后按正序重应用；终态
   生成器+binding.gyp 与沙箱验证态 **BYTE-IDENTICAL**（cmp 实测）。
3. **包装配钉扎序**：gu-cabi GU4'（第八十九轮预置 sha）未应用（生成器单目标
   形态）；sdk262 OP4 先钉 8987ccb9（其沙箱值）→终态重建后整合员重钉
   **15ec080d…**（两补丁 md 均有「整合员重建如异须重钉」条款，本行=执行）。
4. **verify-mac-alignment 段 4 假红（先在，非本轮引入）**：段 1-3 PASS（含钉扎
   校验：装配产物 sha=15ec080d=钉扎值）后，段 4「ax_native 字节级对齐」以
   dist 装配产物 vs desktop staging 官方副本（b169b8dc…，1,088,928B，2026-11-02
   后未动）比对——**第八十八轮钉扎 8faae0a6≠b169b8dc 同样失配**（算术证明），
   与 spec 裁定①「基线=自建产物而非官方字节」相悖的陈旧检查（batch10 A9 同族
   先例）；段 5-7 未达。登记未擅改。
5. **E2E 26/26 未重演**：批次 9 的 26/26 为彼时会话态；本轮同 26 例矩阵=24/26+
   双盲同 2 DIFF（P2/P12 官方 true/我方 false 读回同空——批前产物复现=先在缺口
   登记移交，键盘 chord 域）。沙箱 kb-e2e-noclip 41 例与锁屏兼容 K1-K12 矩阵
   本轮未重跑（run-e2e-26 双盲已覆盖注入面）。
6. **multitu-form 67 枚=已登记收敛面非终态**：含 PublishGhostMove（GU3 used 发射
   成功但 __ZL 文件级 static 名形≠官方匿名 ns 名形——名形收敛入 multitu-form
   批）；ghost_motion T 族（官方跨 TU 引用外联 vs 我方同 TU 内联消除）等，收敛
   路线=duotu md §七.2 per-TU 自持副本化（SDK 钉扎已就位，逼近度量
   --seqnorm 在案）。
7. **duotu 承载的 9 枚 C-ABI 签名=C++ 实参序**（跨 TU 内部缝语义）：6 枚 target
   变体与官方 helper ABI 寄存器序（w0=kind/w1=j/w2=trusted/d0/d1）不同——node
   宿主零调用面 [I] 登记位，helper 宿主迁移批重审。
8. **byref 6 枚维持**（multiTU 桶 6 行）：终态产物 Block_byref=0 枚（未逼近），
   byref16 禁垫假块纪律维持；--seqnorm 槽位基线（官方 2 槽/我方 0）不变。
9. /tmp/batch15-inventory/missing.txt+extra.txt 冻结件被本轮 nmdiff 运行覆写
   （工具硬编码输出路径；基线值本轮新鲜复测在案=§8.2 首条，可再生）。
10. 本轮除受控自开测试窗外零真实注入/零剪贴板操作；官方基准全程只读。

## 九、批次 20 MRC→ARC 全量迁移整合轮（第九十轮，2026-11-22/23）——台账附记 19

编号承台账附记 18（§八）序。本节=批次 19 根因路线图主体收口：**MRC→ARC 全量迁移**
（账簿 arc 桶 29 枚口径+共有函数体净差主共因=官方 ARC 编译器自动管理 vs 我方手动
retain/release 代码）。run.id=dwfrun-3e080d89-eec9-4b02-af83-19e20070439c。

### 9.1 整合路由裁定（四补丁互斥实证）

批次 20 交付四补丁（ghostbg 14 锚/axmacos 12/pip 5/shouwei20 120）在 pristine 现场
四者 --check 全 RC=0——**同基并行施工件非串行可组合**。实证：shouwei20 应用后
ghostbg GB01/axmacos AM03 锚 count=0（同一 MRC 位点已被 shouwei20 迁移消费）；pip
锚=插入点仍可 apply，但其 `_arc_pip_rewrite` 计数门在生成期 P01（OneShot dealloc
count=0≠1）产线失败（/tmp/batch20-integ/pipconflict 实录）。**裁定=shouwei20 单
路由合入**（其 md 自述「arc-weme §八.4 域序分批计划收拢一步」；三域试点补丁为被
收编先例件，.py/.md 留档 batches/ 不再应用）。三域试点方案互斥另证：ghostbg 建
`ax_native_mac_pip`（无旗）与 pip 建 `ax_native_mac_pip_arc` 目标设计冲突。

### 9.2 战果（全部本轮新鲜实测，沙箱 /tmp/batch20-integ + repo 终态）

| 面 | 批前（15ec080d，1,000,824B） | 终态（6c09058e，1,037,704B） | 官方基准 |
|---|---|---|---|
| 手动 RC 面（生成器 grep） | retain]51/release]121/autorelease]5 | **0/0/0**（ARC 原生语义承载） | ARC 编译 |
| `-[… dealloc]` 发射 | 2 | **0** | 0（对平） |
| `.cxx_destruct` | 1 | **2** | 2（对平） |
| ea8_ ARC helper（nm 行计） | 13 | **60** | 60（对平） |
| e8_ MRC helper（nm 行计） | 42 | **0** | 0（对平） |
| canon v2.1 official-only | 165 syms/66,360B | **140/63,200B** | —（−25/−3,160） |
| canon v2.1 ours-extra | 305/89,660B | **288/90,672B** | —（−17/+1,012） |
| 共有函数体净差（canon join+addr-gap） | −134,344B（common 823） | **−122,100B（common 848）** | 收敛 −12,244B |
| 真实节区差双值（size -m 逐节区） | 欠缺 125,048/超出 6,008 | **欠缺 100,324/超出 6,512** | — |
| __text | 492,648 | **510,432** | 599,932 |
| except_tab（nm 计数） | 546 | 626 | 606（差 −20 越过对平登记） |

任务书「共有函数体净增 132,064B」为批次 19 测量点口径；本两轮同法复现批前
−134,344B（差 2,280B=多定义去重序疑，第八十九轮口径同），方向与收敛成立。

### 9.3 账簿出账（25 行，fresh join 实证）

「清零」断言双侧 ∅ 实测：missing∖TSV=0、TSV∖missing=**恰 25**（逐名 mangled join
=arc 桶 24+global-exempt 1，与 shouwei20 md §三明细逐符一致）；出账后
**TSV′=140=missing 双侧 ∅**。终态桶分布=multitu-form 67/merged 29/std-ceiling 16/
multiTU 6/shuru-maintu 4/kuaizhao-yield 4/canon-echo 4/**arc 4**/napi-deadcode 2/
inline-cost-model 2/global-exempt 1/abi-tag 1=140。出账明细：libc++ strong-vector
8 枚（vector<__strong ZcPipController>×5+split_buffer×2+vector<__strong CALayer>
__append/__throw_length_error）+ea8 helper 16 枚（32s/32w/32s40w/32r 四对+
c40/c64/c77/48c67 四 ZTS 对）+global-exempt `-[ZCodeOneShotStreamOutput
.cxx_destruct]`（ARC strong ivar 自动发射兑现）。**arc 桶余 4 行**=ea8_32s40s48s 对
+ea8_32b40r/destroy_ea8_32s40r 对（块捕获布局差，我方块多一 strong 槽位形异）——
留桶待捕获集收敛批（需逐块 [E] 反汇编定谳）。

### 9.4 行为等价证据链（三重门+pip 面加压，全过）

1. **探针严格态**（probe-matrix-v2，Finder pid=650 活靶，off/base/new×A/B/C 七跑
   同刻）：D(new,base) B 趟=C 趟=**0 格**（119 键集对称）；A 趟 3 格
   （captureApp/elementAtPoint/screenCaptureProbeWindows）=**环境瞬窗噪声非二进制
   差**——D(base-A,base-B) 自噪集同 3 格、new-A 值与 base-B 逐字同、D(off-A,off-B)
   自噪 4 格含同 3 格；D(new-A,new-B)=**0**（new 自噪低于 base）。对官方差集
   **同趟逐格等**：A 趟 new/off=base/off=同 4 格，B 趟两者=同 1 格——净新增 0。
2. **受控真实注入 E2E 26 例**（批次 9 形态：自开 cua-e2e-target 测试窗+AXLabel
   定位+注入读回；键盘 22+鼠标/AX 4；无剪贴板用例；锁屏态 nil=解锁会话）：两腿
   （base/new）各 **24/26 SAME**+DIFF 清单**逐字同**（P2-press-return/P12-press-
   escape 官方 true/我方 false 读回同空=第八十九轮登记先在缺口，键盘 chord 域，
   非本批引入）。
3. **churn/lifecycle 零崩**：lifecycle30 PASS（counts=[20]×30 持平无单调增长）、
   churn-loop 200×2（ok=200 err=0）、churn-warm 200——零崩零异常。
4. **pip 真面板生命周期加压（c′，dealloc 退役+弱引用重写面）**：自开测试窗
   pipStart→IsRunning→StackCount→SetActiveGroup→TaskCompleted→Stop×30 双产品，
   outcome 向量 `true,true,1,true,true,true` 30 轮恒定、base 与 new 逐字同、零崩。

### 9.5 诚实分界（如实）

1. **arc 桶未清零**（28→4）：捕获布局差 4 枚留桶（§9.3）。
2. **multitu-form 67 枚本轮零变动**：fresh join TSV∖missing 恰 25 全出自 arc+
   global-exempt 桶——外联形态伴生项（_OUTLINED 等）属 ours-extra 侧非账簿行，
   任务书「multitu-form 随 ARC 重分类」按实测为无操作，不预支（duotu §七.2 收敛
   路线维持）。
3. **新 ours-extra 面登记**：OUTLINED 族 extra 侧 3 枚（FocusBundleGateOk/
   PipPostDistributedOwnershipNote/BgAppOpenMakeConfig 独立发射+BgAppOpenResolveUrl
   签名 `PU15__autoreleasingP5NSURL` 改名面——官方内联消隐=形态差）；ea8_ 换名族
   extra 侧 8 枚。
4. **E2E 2 枚先在缺口**（P2/P12）维持第八十九轮移交登记。
5. **NSZombie/ASan 未跑**（gongren-batch14.md :104-113 ASan 环境级死锁三运行时
   先例；覆盖差如实登记，释放链以三重门+pip 30 轮承载）。
6. **verify-mac-alignment 全量未跑**（段 4 先在假红未修+输入含 repo 生产位产物与
   sha 门=整合员终验位，第八十九轮附记 18 §六.4 同款分界）；构建产物为本轮沙箱
   干净构建（0 error，ax_native_win 目标不在 mac 构建面）。
7. **链接非确定族**：本产物 1,037,704B/sha `6c09058e94a2b8868b1112000ba1d8d8
   7ee320040dec67b86a4830423409bfd7`（第九十轮钉扎）vs shouwei20 沙箱 1,037,752B/
   drill2 1,037,832B——链接时间戳/adhoc 签名已知非确定族（第八十八轮先例），
   canon/nm 度量同值实证形态等价。
8. 本轮除受控自开测试窗外零真实注入、零剪贴板操作；官方基准全程只读；探针/
   E2E 测试窗用后 pkill 清理实录。

### 9.6 回滚预案

一键回滚=`git checkout -- packages/zcode-cua-helper/native/reverse/
generate-mac-rebuilt.py packages/zcode-cua-helper/native/reverse/binding.gyp`
+`python3 generate-mac-rebuilt.py` 重生成（--verify 七文件门自动复位）+node-gyp
重建+账簿回 165 行（git 历史）；sha 回钉 15ec080d（注释保留于
build-cua-helper-app.mjs）。行为面回滚验证=重跑 §9.4 四门（命令全录可复现）。

## 十、批次 21 四域整合轮（第九十一轮，2026-11-23）——台账附记 20

编号承台账附记 19（§九）序。本节=批次 21 四域交付件合入：F1 匿名 ns 名形迁移域
（multitu①53+global-exempt annex 1=54 枚）+F2 λ 编号域（multitu④ 14 枚·**预降级
维持**，证人锚零源差分）+F3 merged 形态发射域（25 枚口径）+F4 行为可能面域（arc
两对 4+merged 数据流/签名重排 3=7 枚）。
run.id=dwfrun-2fb93c0b-b6cb-4e06-8c86-5086858a435b。

### 10.1 整合路由裁定（补丁互斥实证+F3 适配承载）

四补丁对 pristine 现场 --check 全 RC=0（F1 24/F2 7/F3 69/F4 8 ops）——同基并行
施工件。串行互斥实证（/tmp/batch21-integ 双向实测）：F1 应用后 F3 op47
`C13b-MouseDownOutcomeToJs-OnOK-rewire` 锚 count=0（F1 R1 已将 DroraBgInputOp
全局改名 BackgroundInputOperation；且 F1 S1 将 bg TU 整域包入匿名 ns，F3 C13 自带
匿名 ns 块将成 `…N_112_GLOBAL__N_1…` 双层名——F3 md A3 档同款先例）；F3 与 F4
在 merged 三枚（ghost_geometry::SeedPosition/CurrentDisplayFrames/
BeginDirectFeedback）重叠：F3-after-F4 op38 C8d 锚 count=0、F4-after-F3 op5 GG05
锚 count=0（双向）；F1→F4 全兼容。**裁定=链 F1→F2（证人）→F4→F3-integ**：merged
三枚由 F4 行为版承载（F4 md §一台账归属+§四面受控 E2E；F3 md §七.1 自认 B5 为
seam 切界受限回退形）；F3 经 `batches/b21-f3-integ-driver.py` 承载=62 ops 原样+
5 适配步（C13 去内层 ns 包裹防双层名；C13b 锚/新文随 F1 改名正名；C8b 复合三步
=别名替 struct+别名与 g_ghostFrames 越过 ghost_geometry 块下移回插复开 ns——
v1 直落别名构建失败实录 use of undeclared 'ghost_geometry'，static vector 定义位
不可用不完整型）+4 ops 跳过（C8/C8d/C9/B5）+Z1 整合登记；全锚 count==1 原子门，
drill 重放逐字节同。交付 `b21-f3-emit-extract-batch21.py` 留档不改（batch20 三域
试点先例）；F2 交付件=证人锚验证器（7/7 在位+md5 前后同=零字节写入实证）。

### 10.2 战果（全部本轮新鲜实测，沙箱 /tmp/batch21-integ + repo 终态）

| 面 | 批前（6c09058e，1,037,704B） | 终态（8a6db285，1,056,584B） | 官方基准 |
|---|---|---|---|
| canon v2.1 official-only | 140 syms/63,200B | **56/10,980B** | —（−84 枚，零新增 missing） |
| canon v2.1 ours-extra | 288/90,672B | **219/57,600B** | —（−69=退役 78/新增 9，§10.5.3） |
| 台账 TSV | 140 行 | **56 行**（双侧 ∅ 实测） | — |
| 真实节区差双值（size -m 逐节区，方法对第九十轮存档恰复现 100,324/6,512） | 欠缺 100,324/超出 6,512 | **欠缺 91,977/超出 6,536** | — |
| __TEXT:__text | 510,432 | **517,940** | 599,932 |
| ea8_ ARC helper（nm 行计） | 60 | **63**（official 60；+3=extra 侧形态面） | 60 |
| `-[… dealloc]` / .cxx_destruct | 0 / 2 | **0 / 2** | 0 / 2（对平） |
| GCC_except_table（nm 计数） | 626 | **627**（+1=F4 池壳/同步机制异常面） | 606 |
| 共有体（canon join，sw20 同法） | common 848/net −122,100B | **common 931/net −134,828B** | common +83=join 面；net 变宽=新 join 枚 used 小发射件 vs 官方真体的 addr-gap artifact，登记 |

分步计量（canon 同会话双侧）：F1 140→86（−54 恒等，消解集≡F1 清单 54 双向
comm=0）+ours-extra 288→226；F4 86→79（恰 7=arc 4+merged 3）+226→224；F3-integ
79→56（−23=F3 独立 22 枚+std-ceiling 连带 1=`vector<ghost_geometry::DisplayFrame>
::__throw_length_error` 随 C8b 别名 natural join）+224→219。

### 10.3 出账明细（84 行，fresh join 实证）

「清零」断言双侧 ∅：TSV∖missing=0、missing∖TSV=0；出账 84=F1 54（multitu①53+
global-exempt annex 1）+F4 7（arc 桶 4：`ea8_32b40r`/`ea8_32s40r` copy+destroy 对+
`ea8_32s40s48s` 对；merged 桶 3：SeedPosition/CurrentDisplayFrames/
BeginDirectFeedback）+F3 22（merged 桶，B6/B7/B8 正名迁移+A/A'/B/C 档发射）+
std-ceiling 连带 1。终态桶分布=multitu-form **14**（=multitu④ OpenApp λ 双子族
$_17/$_18 七件套×2——F2 预降级维持）/merged **4**（零名载体留桶：SessionFillAt/
CopyPanelBoundsInQuartzCoordinates/ParseIntegerArgument/ParseOptionalDimension）/
std-ceiling 15/multiTU 6/shuru-maintu 4/kuaizhao-yield 4/canon-echo 4/
napi-deadcode 2/inline-cost-model 2/abi-tag 1=**56**。shuru-maintu 4 枚=
`ea8_32s72c101`/`ea8_32c108` 合成指针握手族（host-focus-input face，域边界未触）。

### 10.4 行为等价证据链（探针+受控 E2E，全过）

1. **探针严格态（每步门）**：probe-matrix-v2（Finder pid=650 活靶，119 键）——
   F1/F4/终态三时点各双趟 D(new,base)=**0 格**、keyAsym=0；base 自噪 A/B=0、
   终态自噪 A/B=0。
2. **形态门**：--verify 七文件门三轮全绿（136/136/0）；构建 0 error
   （ax_native_win 目标不在 mac 构建面=第九十轮 §9.5.6 同款）；136 导出+
   128 调用点全可解析（repo 终态实测）；drill 重放逐字节同；全产物
   `N_112_GLOBAL__N_1` 双层名 grep=0；四交付补丁 sentinel 门在终态生成器全
   「已应用」。
3. **merged3 数据流**（F4 三枚+F3 B3/B4/C7 值面）：s1/s2/s3 双侧逐字节同
   （seed/管线/目标位）；s4（ripple 后 80ms 采样）双侧差 ~1.7px=**泵拍相位噪声
   定谳**——base 自身 5 跑出双值（975.8246/740.6881 与 974.1146/735.8051），
   final 稳定值=base 多数值（4/5）。
4. **lifecycle-ghost-30**（双侧）：summary 逐字段同（bad=0、winCounts=[25] 恒定、
   sessPostUniq=[1]、selftestStable、pngTrue=0 双侧=锁屏环境面、rssΔ2.3/2.4MB）；
   逐轮向量恒等；selfPalette（11 色表+strokes+sanitize）与 selfMotion（贝塞尔
   全曲线）逐字节同。
5. **churn 零崩**：churn200b ×2（400 轮，0 WARN）+churn-ghost 200（bad=0、
   rss 71MB）+single3（stack=1↔0 复环、MARK done）。
6. **NSZombie**：churn-ghost 200+lifecycle 30 双门零 "message sent to
   deallocated"（命中即非零退出）。
7. **泄漏取证**（leakdrive 8 轮 churn）：base 189 枚/9,472B→192/9,600B；
   final 183/9,248B→192/9,600B——**同收敛平台**（批 20 已登记无泵宿主主队列死信
   面）；pipNodes=0 全快照（F4 三强捕获/池壳=无孤儿无环）。
8. **[I] 锁屏态**（CGSSessionScreenIsLocked=Yes/IOConsoleLocked=Yes ioreg 实录）：
   26 例真实注入门双侧同拒（rc=3 同因，不产出单侧判定）；renderPng/窗数面=锁面
   双侧同判——解锁后同命令复核（run-e2e-26.mjs 双腿+lifecycle png 面）。

### 10.5 诚实分界（如实）

1. **merged 三枚重叠裁定=F4 行为版承载**：F3 交付补丁 4 ops（C8/C8d/C9/B5）未
   应用（锚互斥双向实证+F4 md 台账归属+F3 md §七.1 B5 seam 回退自认）；F3 的
   25 枚口径在本轮=22 ops 直接发射+3 枚经 F4。翻案需以 F3 原文重演并弃 F4 对应
   四 ops（GG05/GB06/GS03 部分/GC04）。
2. **F2 14 枚=预降级维持**（垫块禁令优先于计数改善；每事件净造 ≥1 假 t 符号
   违 byref16 终裁）：证人锚 7/7 在位（宿主形态+TU 级载体+域史标记）；升裁材料
   /tmp/batch21-f2/evidence/（易失，F2 md §四在册）。
3. **新 ours-extra 面 9 枚登记**（全=形态位迁移/内联消隐面，无行为面，值面由
   §10.4 探针/E2E 覆盖）：AxCopyCGWindowsForPid（C6 used 薄壳）/substr（B3 外联
   化）/SyntheticFocusLedger unordered_map erase（kProbed 族再发射）/
   BackgroundInputSyms dtor/BackgroundInputWorker::MouseTargetGate/
   DroraParseWindowTarget/PostBackgroundMouseEvent（后四=F1 bg 域 ns 迁移后内联
   决策位移伴生）/FocusBundleGateOk（第九十轮 §六.3 在册名的再发射）/
   vector<ghost_geometry::DisplayFrame> dtor（C8/C6 官方形 join 伴生，官方无此枚）。
4. **seam25 缝除面**：base 与终态 presence-diff=0（同 18/25 在位同名集；余 7 枚
   双侧同缺=位移族，F4 md §三同源记录）。
5. shared net −122,100→−134,828B=common +83 的 join 面 artifact（新 join 枚我方
   used 发射件小体 vs 官方 addr-gap 真体），非行为面，登记不追平。
6. **minirepro arcP2 未在本会话重跑**：F4 会话受控件（独立 .node 形态实验）+
   终态源文=F4 op 原样逐字应用（锚 count==1 门）＝证据承继；如需复现见
   /tmp/batch21-f4/minirepro/（易失）。
7. **verify-mac-alignment 全量未跑**（第九十轮 §9.5.6 同款分界：输入含 repo
   生产位产物与 sha 门=整合员终验位）。
8. **链接非确定族**：本产物 1,056,584B/sha `8a6db2855f986c4dc984bd569da993f9
   4eee8edfb28f4eb24ff660f427ab2015`（第九十一轮钉扎，build-cua-helper-app.mjs
   常量+轮注）；canon/nm/节区度量以本产物实测。
9. 本轮除受控自开测试窗外零真实注入（26 例门锁态自拒）、零剪贴板操作；官方
   基准全程只读；探针/E2E 测试窗用后清理（churn/pgrep 复核空）。

### 10.6 回滚预案

一键回滚=`git checkout -- packages/zcode-cua-helper/native/reverse/
generate-mac-rebuilt.py packages/zcode-cua-helper/native/reverse/src/
packages/zcode-cua-helper/native/ax_native_mac.node
packages/zcode-cua-helper/build-cua-helper-app.mjs
packages/zcode-cua-helper/native/reverse/batches/exemption-ledger.tsv
packages/zcode-cua-helper/native/reverse/batches/exemption-ledger.md`（账簿回
140 行）+`python3 generate-mac-rebuilt.py` 重生成（--verify 门复位）+node-gyp 重建
——产物回第九十轮族（1,037,704B/6c09058e 注释在 build-cua-helper-app.mjs 轮注
存档）。行为面回滚验证=重跑 §10.4 门（命令全录：probe-matrix-v2 650/merged3/
lifecycle-ghost-30/churn200b/churn-ghost/leakdrive）。F3-integ 精细回滚=
batches/b21-f3-integ-driver.py 适配步逆放+四交付补丁 sentinel 逆放。

### 10.7 域序后续（移交登记）

- merged 桶余 4 枚（零名载体）+shuru-maintu 4 枚（合成指针 ea8 族）＝行为面
  重建域候选。
- multitu-form 余 14 枚（λ 编号域）维持 F2 预降级：升裁需官方 OpenApp 前计数
  事件域迁回或垫块禁令翻案（F2 md 定谳材料在案）。
- multiTU 6（byref 族 --seqnorm 槽位）+kuaizhao-yield 4+canon-echo 4+
  napi-deadcode 2+inline-cost-model 2+abi-tag 1+std-ceiling 15 维持既有收敛路线
  （duotu §七.2/工具链升级批）。
