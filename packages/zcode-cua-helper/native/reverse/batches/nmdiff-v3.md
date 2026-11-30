# nmdiff-v3（canon v3）——长度感知归一与 canon-echo 出账证据（批次 23 E1）

- 日期：2026-11-23（批次 23，E1 canon v3 度量域批）
- 交付物：`batches/nmdiff-v3.mjs`（12,589B，sha256 `769927b16214b648d0729d72b5b5e57c5f5f197473323d876b5be029b69583a8`）
- 基座：canon v2.1 冻结件 `nmdiff19.mjs`（9,539B，sha256 `e8817737f024532748e56c821fd55fd6a86c6b8a39f9186e2f638e9a6b929989`，
  /tmp/batch20-sdkpin 与 /tmp/batch21-f1 沙箱冻结副本复核逐字节同）——canonM/canonD/
  demangle/尺寸口径/measFilter/face 分类/输出格式逐字节未改，v3 仅在 canon 链末端
  追加 `canonV3 = canonV32∘canonV31`（v2.1 冻结件零触碰）。
- 度量输入（双侧只读）：
  - 官方基准 `/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1,088,928B，sha256 `befbf8789632010c6e8786bf15029d32f18997684c665b537d9b682e437cc93f`，全程只读）
  - 我方产物 `packages/zcode-cua-helper/native/ax_native_mac.node`（1,040,952B，sha256 `4214f8a0d13e6bc4e1e4089f05ed46644cc09ed0eca8f0476dc6d371a7b33298`=第九十二轮登记值，本批零触碰）

## 一、v3 归一规则（两处，均为「长度域=内容函数」的重导出）

### 规则 ①（canonV31）：Z\<nn\>-[ 选择器编码域长度重算

ObjC 选择器字面的 Itanium 编码 `Z<strlen>-[Class selector:]`。双侧实测 36/36 处
（每侧 18 处）`Z<nn>`=选择器实体长度（**strlen，非 strlen+1**；官方 Z54/Z59、
我方 Z57/Z62 全自洽）。v2.1 已有 IZ bump（`IZ(\d+)-\[Zc` 固定 +3）覆盖 IZ 前缀
形与 Zc→Drora 单一方向；v3 改为**内容派生**：对链后名每个 `Z<digits>-[`，取其后
digits 字符为实体，重写数字域=实体长度。裸 `Z<nn>-[` 形（无 I 前缀）与缩短向
改名（Drora→Zc 回迁等）亦覆盖。现测数据全为 IZ 前缀形且 v2.1 bump 已归一
（missing/extra 清单 0 枚 Z 域残差），故 ①在现数据=恒等算子，价值在口径一般性。

### 规则 ②（canonV32）：block 布局编码串域（c\<N\>）strlen+1 重算

clang `___copy/destroy_helper_block_<布局>_<ZTS 串>` 族在布局尾部用 `c<N>` 登记
后随类型串 strlen+1。双侧实测 66/66 域 diff=1（含 `s40c66_<串1>56c66_<串2>`
双串形：串以 N-1 自定界，域间夹字节偏移数字）。**根因机理**：ZTS 串内嵌
`IZ54/IZ59-[Zc…]` 选择器，v2.1 链将 Zc→Drora（+3）后串长 100→103/107→110，
官方侧 `c101/c108` 不随链重算=canon-echo 4 枚恒差（bibao-batch17 §2.2#8/#9、
bianma-batch16 §三在册根因，本批实测复核成立）。v3 重算 `N=strlen(串)+1`，
末域串一律延至名尾（陈旧 N 不截尾）。

**不动的域（实测证据）**：`e`=逃逸旗、`a8`=对齐（`a8_` 亦为字母数字_形，显式
排除防误吞）、`_NN`=块尺寸、`s/w/b/r`=强引用/弱引用/__block/块指针捕获偏移旗
——`ea8_32s40s48s`/`ea8_32b40r`/`ea8_32r` 裸形实测无后随串，无 strlen 可算；
`ea8_32c27`（我方）与官方 `e8_`/`ea8_` 旗域差（arc 桶）不在串域重算面，v3 不触碰。

### 可比性（批次 17 裁定承接）

v3=v2.1 的严格精化：①②均只重导出「长度域」，长度域是内容的函数——内容不同的
名字经 v3 后仍不同（无新归并可构造）；内容未被改名链改长的名字 canon 键逐字节
不变。逐符号全量实测（§三）证实：键变化集=恰官方 4 枚回声、我方 0 枚。

## 二、canon-echo 4 枚 join 实证（双侧实测，字面可复现）

官方侧 v3 键与我方原生键逐字节相等（audit-keydelta 逐符号比对，v2.1 链后全量
1020+1195 枚）：

| # | 官方（addr/尺寸） | 我方（addr/尺寸） | join 键（两侧逐字节同） |
|---|---|---|---|
| 1 | 0x78504/72B `___copy_helper_block_ea8_32s72c101_ZTS…IZ54-[Zc…prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE` | 0x6996c/72B `___copy_helper_block_ea8_32s72c104_ZTS…IZ57-[Drora…` | `___copy_helper_block_ea8_32s72c104_ZTSNSt3__110shared_ptrIZ57-[DroraPipController prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE` |
| 2 | 0x7854c/96B `___destroy_helper_block_ea8_32s72c101_…` | 0x699b4/96B `___destroy_helper_block_ea8_32s72c104_…` | `___destroy_helper_block_ea8_32s72c104_ZTSNSt3__110shared_ptrIZ57-[DroraPipController prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE` |
| 3 | 0x7e410/36B `___copy_helper_block_ea8_32c108_ZTS…IZ59-[Zc…simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerStateEE` | 0x65504/36B `___copy_helper_block_ea8_32c111_ZTS…IZ62-[Drora…` | `___copy_helper_block_ea8_32c111_ZTSNSt3__110shared_ptrIZ62-[DroraPipController simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerStateEE` |
| 4 | 0x7e434/80B `___destroy_helper_block_ea8_32c108_…` | 0x65528/80B `___destroy_helper_block_ea8_32c111_…` | `___destroy_helper_block_ea8_32c111_ZTSNSt3__110shared_ptrIZ62-[DroraPipController simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerStateEE` |

键变化路径：官方 c101→c104（串 100→103+1）、c108→c111（串 107→110+1）；我方
c104/c111 原生自洽重算=恒等。join 计量：official measured 1020 枚中 in-ours 键
v2.1=989 → v3=993（delta=恰 +4）。

## 三、无意外归并证明（逐符号全量审计，独立于 v3 代码路径复算）

沙箱 `/tmp/batch23-e1/audit-keydelta.mjs`（提取两份脚本的纯函数装配，链后逐符号
比对 v2.1 vs v3 键）：

- OFFICIAL 1020 枚 measured：canon 键变化=**恰 4 枚**（§二表，全部 canon-echo 类）
- OURS 1195 枚 measured：canon 键变化=**0 枚**
- missing/extra 清单 diff（cut -f1-4 / -f1-3 后 diff）：v2.1→v3 纯删除 4+4 行，
  **0 新增、0 改行**——其余 27 枚 official-only 与 194 枚 ours-extra 逐名逐字节一致
- 原始名独立审计（`audit-canondelta.mjs`）：双侧 t/T 全量 Z 域 0 陈旧；c 域
  46/46 自洽（c\<N\>=strlen+1 公式在原始编码面成立）

**意外归并清单：无**（键不变化⟹join 集不变化；唯一 join 增量=§二 4 枚回声）。

## 四、v2.1↔v3 基线可比桥（批次 17「v2.1 冻结口径批间可比」裁定的 v3 承接）

| 时点（台账附记） | 我方产物（sha/尺寸） | official-only v2.1（登记值） | official-only v3 | 依据 |
|---|---|---|---|---|
| 附记 18（批次 19，2026-11-22） | 15ec080d…/1,000,824B | 165 syms/66,360B | 161/66,076B | **算术桥**（产物 sha 未存续；官方基准字节恒定 befbf878→键变化集恒=4 枚/284B=72+96+36+80） |
| 附记 19（批次 20） | 6c09058e…/1,037,704B | 140/63,200B | 136/62,916B | 算术桥（/tmp/batch21-integ/base.node 现 sha 44baa8c7≠登记 6c09058e，不作字面锚） |
| 附记 20（批次 21） | 8a6db285…/1,056,584B | 56/10,980B | **52/10,696B** | **字面重跑**（/tmp/batch21-integ/f3final.node sha 前缀逐字匹配；v2.1 复测 56/10,980B=登记值逐字节复现后升 v3） |
| 批次 22 d3 后 | 沙箱构建 1,039,608B | 43 行 | 39 | 算术桥（沙箱产物无登记 sha 存续） |
| 当前（批次 23 批前） | 4214f8a0…/1,040,952B | 31/2,984B（本会话复测=账簿 31 行） | **27/2,700B** | **字面实测**（本会话双侧） |

ours-extra 同步桥：附记 20 219/57,600B → **215/57,316B（字面）**；当前
198/48,372B → **194/48,088B（字面）**；附记 18/19（305/89,660B、288/90,672B）
→ 枚数 −4 确定性桥（我方回声四枚在 extra 侧自改名后恒在），字节差按双侧实测
形态 284B 推定（产物未存续不作字面断言）。算术桥成立的根据：官方基准二进制
全程同一文件（sha befbf878），其「v2.1 链后长度域陈旧」符号集与产物无关、
恒=4 枚（§三审计在该文件上全量实测）；我方产物含回声四枚对应符号期间
ours-extra 同减 4。

## 五、账簿出账（4 行，本批随件执行）

- 出账行=exemption-ledger.tsv 中 bucket=canon-echo 的 4 行（§二官方侧 mangled 名，
  bibao-batch17 §2.2#8/#9 与 bianma-batch16 §三在册件）
- 出账原因=**canon v3 度量归一消伪差（度量口径变化），非产物变化——我方产物
  sha 4214f8a0 批前后不变，官方基准只读**
- 出账后 TSV=27 行（31−4）；canon-echo 桶清零
- 清零断言（双侧 ∅ 实测，字面可复现）：
  `missing∖TSV=0 ∧ TSV∖missing=0`（missing-v3.txt 名列 vs TSV′ 首列逐名 join，
  见 §六门 7）；桶分布=multitu-form 14/multiTU 6/inline-cost-model 2/
  napi-deadcode 2/std-ceiling 2/abi-tag 1=27

## 六、复现命令（双侧实测字面可复现；官方基准与我方产物均只读）

```bash
# 门 1：v2.1 冻结件基线复现（=账簿 31 行口径）
node /tmp/batch23-e1/nmdiff19-frozen.mjs \
  "/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node" \
  <repo>/packages/zcode-cua-helper/native/ax_native_mac.node m21.txt e21.txt
# → official-only (canon, filtered) = 31 syms, 2984B addr-gap
# → ours-extra  (canon, filtered) = 198 syms, 48372B addr-gap

# 门 2：v3 双侧（repo 交付物）
node <repo>/packages/zcode-cua-helper/native/reverse/batches/nmdiff-v3.mjs \
  "/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node" \
  <repo>/packages/zcode-cua-helper/native/ax_native_mac.node m3.txt e3.txt
# → official-only (canon, filtered) = 27 syms, 2700B addr-gap
# → ours-extra  (canon, filtered) = 194 syms, 48088B addr-gap

# 门 3：canon-echo 4 枚 join（差集归零）
diff <(cut -f1-4 m21.txt) <(cut -f1-4 m3.txt)   # 仅 4 行删除（§二官方名），0 新增 0 改行
diff <(cut -f1-3 e21.txt) <(cut -f1-3 e3.txt)   # 仅 4 行删除（我方 c104/c111 对应件）
grep -cE "helper_block_ea8_32s72c10[14]|helper_block_ea8_32c1(08|11)" m3.txt  # → 0

# 门 4：历史锚点桥（附记 20）
node nmdiff19-frozen.mjs <official> /tmp/batch21-integ/f3final.node …  # 56/10,980B+219/57,600B
node nmdiff-v3.mjs      <official> /tmp/batch21-integ/f3final.node …  # 52/10,696B+215/57,316B

# 门 5：逐符号键差审计（无意外归并）
node /tmp/batch23-e1/audit-keydelta.mjs  # OFFICIAL changed=4 / OURS changed=0 / join +4

# 门 6：sha 链
shasum -a 256 nmdiff-v3.mjs            # 769927b16214…69583a8（交付物）
shasum -a 256 /tmp/batch23-e1/nmdiff19-frozen.mjs  # e8817737f024…929989（冻结件未动）
shasum -a 256 <repo>/…/ax_native_mac.node           # 4214f8a0d13e…1a7b33298（产物未动）

# 门 7：账簿清零断言（出账后）
comm -3 <(cut -f4 m3.txt | sort) <(cut -f1 exemption-ledger.tsv | sort) | wc -l  # → 0
```

## 七、诚实分界（如实）

1. 附记 18/19 两时点的 v3 值为算术桥非字面重跑（产物 sha 未存续；桥的根据=官方
   基准文件恒定下的键变化集不变性，§三）。批次 22 d3 沙箱产物同理。
2. `s/w/b/r` 域无串可算（裸偏移旗实测），v3 未对其定义重算——任务书「c/s/b/r 等
   strlen+1 重算」在实测文法下收窄为 c 域（唯一带后随串的域）；`a8_` 对齐域显式
   排除。后续 clang 若发新串域字母，需按同法扩 `canonV32` 域集并重开可比桥。
3. 规则 ①在现数据为恒等算子（v2.1 IZ bump 已覆盖全部现存形态）；其价值是口径
   一般性（裸 Z 形/缩短向/非 Zc 改名），非本批 4 枚 join 的必要条件——本批 join
   由规则 ②单独达成，逐符号审计证实。
4. /tmp/batch23-e1/ 沙箱证据（探针/审计脚本与清单）易失；本 md 已内联全部判定
   性数值与复现命令。
5. 本会话产物/生成器/binding.gyp 零触碰；官方基准只读；repo 写入=本两文件+账簿
   TSV 出账编辑（批次 23 任务书铁律）。
