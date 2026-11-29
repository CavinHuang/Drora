# 码对收敛域台账（批次 16，2026-11-22）——bianma-batch16

任务=施工1·码对收敛：六对同名异编码 block copy/destroy helper 双胞胎收敛为官方
`ea8_32*` 形（C 面 5 对+QueueBlockerState 1 对），目标 official-only −12、
ours-extra 双胞胎净消 12。

**终局（分级裁定 2026-11-22，先例=批次15 焦点宿主第 14 枚 abi-tag 豁免）：
0/12 施工——①-⑤ 共 10 枚登记「ARC 构建旗编码位架构豁免」，⑥ 共 2 枚登记
「canon v2 改名回声投影」移交整合员终盘度量。零补丁交付（patchPath 空串），
本域对 repo 生成器/binding.gyp/产物零写入。不得记「→0」。**

## 一、基线复测（本会话实测，[T]）

- canon 冻结件 `/tmp/batch15-inventory/nmdiff15.mjs`（v2，6,451B）在位，未自造口径。
- 基线：官方（1,088,928B 只读）vs repo 产物 `ax_native_mac.node`（955,304B）→
  **official-only 188 syms/49,704B；ours-extra 237 syms/62,812B**（与任务书/评审
  逐位一致；faces：host-other 64/std-template 56/host-cabi 46/napi 14/focus 5/λ3）。
- 136 导出口径双测：repo 产物 `require` 实测 **136**；沙箱重建产物同法 **136**。
- 沙箱全链（/tmp/batch16-bianma，cp -R 仓库 reverse + node-addon-api）：
  `python3 generate-mac-rebuilt.py` 自报 **136 exports, 136 implemented, 0
  placeholders** → node-gyp configure → make 成功（23 警告 0 错）→ canon 与
  repo 产物逐位一致（188/49,704B+237/62,812B）——工具链可复现性成立。
- 并行域无耦合：shuangcan-batch16（施工4·双参站，11:15 落笔，未合入）目标
  make_unique 站，与本域六载体无重叠；本域锚以文本计，行号无耦合。
- helper 面普查：**官方 16 对 helper 全带 `ea8_` 前缀，我方 15 对全带 `e8_`**
  （0 个 a）。台账 helper 残差：official-only 32 枚（16 对）中本任务书占 12 枚，
  其余 10 对为 s/w/o 捕获种类与 weak_ptr/DroraWeakRef 深水（非本域）；
  ours-extra 30 枚（15 对）中本任务书占 12 枚。

## 二、a 旗语义实证（任务书强制项，[T] 全为本机 clang 17.0.0 试验）

| 探针 | 编译形 | helper 名（实测） |
|---|---|---|
| v1 块捕获 `shared_ptr<atomic<bool>>` | 基线 | `___copy_helper_block_e8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE`（=我方产物名逐字） |
| v1 + `-fobjc-arc` | 翻旗 | `___copy_helper_block_ea8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE`（=官方名逐字） |
| v1 + `-fclang-abi-compat=15/16/17` | 各旗 | 均 `e8_32c40`（不变） |
| v1 + `-x objective-c++`（无 ARC） | 翻模式 | `e8_32c40`（不变） |
| v1 + `-fobjc-weak` | 窄触发试探 | `e8_32c40`（不变） |
| v4 显式 `__strong`（C++ 型，告警忽略） | 源级试探 | `e8_32c41_ZTSK…`（不变 a；带 K=const 捕获） |
| v2 `__block` byref 无/有 ARC | 翻旗 | `e8_32r` ↔ `ea8_32r`（⑤ 双形精确复现） |
| v3 捕获 objc 指针无/有 ARC | 翻旗 | `e8_32o` ↔ `ea8_32s`（o/s 之差同源） |

**双侧反汇编对比（任务书「抽 5 对」扩至 6 对全量，地址归一后逐指令比对）**：

| 对 | 官方 copy/destroy | 我方 copy/destroy | 归一指令数 copy/destroy | 结论 |
|---|---|---|---|---|
| ① | 0x416a0/0x416c4 | 0x670e8/0x6710c | 9/20 | 逐指令一致（destroy 同尾调 `__shared_weak_count::__release_weak`） |
| ② | 0x6fd6c/0x6fd90 | 0x4c54c/0x4c570 | 10/21 | 一致 |
| ③ | 0x92444/0x92468 | 0x4adc4/0x4ade8 | 10/21 | 一致 |
| ④ | 0x5cab0/0x5cadc | 0x54188/0x541b4 | 12/6 | 一致 |
| ⑤ | 0x4fb38/0x4fb48 | 0x26374/0x26384 | 4/3 | 一致（同 `__Block_object_assign/dispose` flags=8） |
| ⑥ | 0x7e410/0x7e434 | 0xccac/0xccd0 | 10/21 | 一致 |

→ **a 旗不绑定任何捕获语义：函数体零差，纯构建期 `-fobjc-arc` 编码位**。
官方 16/16 全 a = 其 TU 为 ARC（生成器注释多处自证：:10809「ARC 编译器生成面；
本仓 MRC 以 dealloc 等价承载」、:12993「官方 ARC 随件；MRR 手动」）。

**ARC 翻旗全链实验（沙箱，事实后回滚）**：binding.gyp OTHER_CFLAGS 增
`-fobjc-arc` → 单 TU `src/ax_native_mac.mm` 编译失败，error-limit 截断于 20 错：
显式 `release`（:1600/:9696/:10780/:10781）、`autorelease`（:9511/:9687）、
`dealloc`（:10782）、CF 引用当 receiver（:9313/:9330）、`__autoreleasing`
写回（:10830/:10831×2/:10833）。MRC 是烙进 1.2MB 单 TU 的架构决策
（:9487「本文件 MRC（binding.gyp 未开 ARC）」、:11979「MRR」、:11274
「MRC 无原生 w 捕获…ARC 天花板登记」、:11818「单生成器单 .mm 不可分段」）。
且安全铁律禁真实注入/画窗/剪贴板，ARC 迁移的行为等价性不可验证。实验后
binding.gyp 已还原（grep -c fobjc-arc=0）。

## 三、⑥ c108/c111 前提证伪与真因（[T]）

任务书判「c108/c111 偏移差=块内前序捕获尺寸差 3，需字段级布局对齐」。实测证伪：

**c<N>=该捕获 ZTS 类型串 strlen+1（8 名全拟合）**：① c40=39+1、② c64=63+1、
③ c77=76+1、④ c67=66+1（含 K）、⑥ 官方 c108=107+1/我方 c111=110+1、复合名
`32s40c66…56c66` 两捕获 65+1/65+1。微复现 v5（c45=44+1）同律。

**决定性复现 v6/v6b**（函数局部 `QueueBlockerState` + 方法域编码 + ARC）：
- 类名 `ZcPipController`（15 字符）→ `___copy_helper_block_ea8_32c108_ZTSNSt3__1
  10shared_ptrIZ59-[ZcPipController simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerStateEE`
  ——与官方 0x7e410 **逐字节一致**；
- 类名 `DroraPipController`（18 字符）→ `ea8_32c111_…Z62-[DroraPipController …]`
  ——与我方 0xccac 现名仅差 a 旗。

即 c 差 3 = Zc→Drora 改名长度回声（Z59→Z62 与 c108→c111 同源）。canon v2
（nmdiff15.mjs :48-55 实读）canonM 只归一 `IZ59-[Zc→IZ62-[Drora` 前缀，**不归一
c 数字**；c++filt 不解 `___copy_helper_block_` 面（台账 canon 列为原名旁证）。
故 ⑥ 即使 ARC 迁移后（`ea8_32c111_[Drora…]`）仍恒差官方 canon 形 1+1 枚——
除非类回改 Zc* 名（裁定明令禁止）或 canon 升 v3（方案师权限）。

## 四、逐枚甄别表（6 对 12 枚，全部零施工）

| # | 官方名/地址/字节 | 我方名/地址/字节（复测） | 体比对 | 处置 | 证据 |
|---|---|---|---|---|---|
| ① | `___copy/destroy_helper_block_ea8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE` 0x416a0(36B)/0x416c4(80B) | 同名 e8 形 0x670e8/0x6710c | 一致 9/20 | **ARC 构建旗编码位架构豁免**（载体 :5693 OpenApplicationInBackgroundAsync TSF 回调块；官方邻符号 0x41770 TSF/0x41b18 emplace 复核在位） | [S] nm/生成器；[T] §二 v1 A/B+反汇编 |
| ② | `ea8_32c64_…GhostVisibilityProbe` 0x6fd6c(36B)/0x6fd90(80B) | 0x4c54c/0x4c570 | 一致 10/21 | 同上豁免（载体 :18853） | [S][T] |
| ③ | `ea8_32c77_…VerifiedFallbackWindowQueryResult` 0x92444(36B)/0x92468(80B) | 0x4adc4/0x4ade8 | 一致 10/21 | 同上豁免（载体 :16733 匿名 ns） | [S][T] |
| ④ | `ea8_48c67_ZTSK…basic_string…` 0x5cab0(44B)/0x5cadc(20B) | 0x54188/0x541b4 | 一致 12/6 | 同上豁免（载体 :4683 声明/:19250 定义/:19243 地址注；官方邻 0x5ca64/0x5caf0 复核在位） | [S][T]（含 v4 const/K 形） |
| ⑤ | `ea8_32r` 0x4fb38(16B)/0x4fb48(12B) | 0x26374/0x26384 | 一致 4/3 | 同上豁免（载体 :9631 PasteboardBeginProvidedPaste RunOnMainThreadSync 块；官方邻 0x4fb28/0x4fb54 复核在位） | [S][T]（v2 byref A/B） |
| ⑥ | `ea8_32c108_…Z59-[ZcPipController simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerState` 0x7e410(36B)/0x7e434(80B) | `e8_32c111_…Z62-[DroraPipController …]` 0xccac/0xccd0 | 一致 10/21 | **canon v2 改名回声投影，移交整合员**（载体 :13994-14002/:14014） | [S][T]（§三 v6/v6b） |

## 五、分级裁定与移交登记（2026-11-22）

1. ①-⑤ 10 枚=「ARC 构建旗编码位架构豁免」（非工具链差——MRC 为生成器登记的
   架构决策）。**重开条件**：R1 整体迁移 ARC 裁定落地；R2 多 TU 拆分改变编译旗
   （二者落地时 .py 的 binding.gyp 探测分支会报 REOPEN）。
2. ⑥ 2 枚=「canon v2 改名回声投影」（度量口径缺口，非二进制事实差——双侧函数
   体一致、c 差纯名长回声）。**移交整合员终盘度量二选一**：(a) 经方案师确认升
   canon v3（长度感知归一 c<N>，同时重算基线保持可比）；(b) 维持 canon v2 作
   2 枚投影面常驻登记（methname 改名投影族先例）。**禁止类回改 Zc\* 名**。
3. 交付=零补丁+全证据 .md；summary 如实「0/12 施工+10 枚 ARC 架构豁免+2 枚
   canon 回声移交」，不写「→0」。
4. 附注（供后续裁定参考，非本域施工）：若 R1 落地，helper 面可再收敛约 8-10 枚
   beyond 本 6 对（o→s 族：`e8_32o`↔`ea8_32s`、`e8_32o40c51`↔`ea8_32s40c51`、
   `e8_32o40o48o`↔`ea8_32s40s48s`、`e8_32o40c66`↔`ea8_32s40c66`）——但行为
   等价性不可验证，风险自负面大，本域不动。

## 六、锚清单（bianma-batch16.py 校验面，2026-11-22 repo 现行态实测）

repo 生成器 sha256 `f669598b36956dc1dbc18a4ceecf8538954578d158a67fac59b46e20a3080e8b`，
binding.gyp sha256 `964e2d447e6b4c7aa885070bc8fba9ca43605b21256fba5307bac9394a8a5307`。

| 锚 id | 计数 | 现行内容 | 载体 |
|---|---|---|---|
| BM16-A1 | 1 | `Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {` | ① :5693 |
| BM16-A2 | 1 | `struct GhostVisibilityProbe {` | ② :18853 |
| BM16-A3 | 1 | `struct VerifiedFallbackWindowQueryResult {` | ③ :16733 |
| BM16-A4 | 2 | `static void PublishGhostMove(bool enabled, CGPoint pt, int32_t kind, uint32_t j,` | ④ 声明 :4683+定义 :19250 |
| BM16-A5 | 1 | `Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {` | ⑤ :9631 |
| BM16-A6 | 1 | `struct QueueBlockerState {  // [S] 官方 Z59` | ⑥ :14014 |
| BM16-S1 | 1 | `~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）` | MRC 哨兵 :9487 |
| BM16-S2 | 1 | `retain/copy 属性 + @synthesize 显式绑 ivar（setter 旧值 release）` | MRC 哨兵 :11979 |

## 七、演练记录（零补丁口径）

1. 沙箱应用：`python3 batches/bianma-batch16.py <gen 副本>` → 8 锚全 OK，
   **零写入**（副本 sha256 应用前后均 `f669598b…3080e8b` = repo 原件）。
2. 生成→构建：沙箱 generate 自报 136/136/0；make 成功；`require` 实测 **136**。
3. canon v2 探针：沙箱重建产物 188/49,704B+237/62,812B=基线逐位一致——零施工
   零回归（「净差 0」以零介入达成，非收敛达成）。
4. 二次应用逐字节一致：二次运行后 sha256 仍 `f669598b…3080e8b`，rc=0。
5. 「→0」双侧断言：**不适用**（0 施工）；旧 e8 名 grep=0 断言：**不适用**——
   如实登记，我方产物未重建（ax_native_mac.node mtime 保持 11-22 10:07，
   sha 钉扎面未动）。

## 八、安全与边界

未真实注入、未画窗/截屏、未碰用户剪贴板；repo 生成器零触碰（本会话仅读，
sha256 前后一致）；沙箱 binding.gyp ARC 实验已回滚；冻结 canon 未改一字。
工具链：本机 Apple clang 17.0.0（clang-1700.6.3.2）、node 24.14.0（volta 直路径）。
