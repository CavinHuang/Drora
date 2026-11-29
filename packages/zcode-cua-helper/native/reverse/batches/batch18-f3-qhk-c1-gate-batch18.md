# batch18-f3-qhk-c1-gate-batch18.md——收官施工3·F3·◐对齐-门族：QHK C1 内联阈门台账（批次 18，2026-11-22）

任务面=std-template 桶 **QHK C1 内联阈门 2 枚/320B**（豁免账簿 ◐对齐-门族，
buhuo15 台账行 12/16 续审）：

| # | 官方锚 | 尺寸 | mangled（完整） |
|---|---|---|---|
| 1 | 0x4c490 | 168B | `__ZNSt3__18functionIFbvEEC1IZN12_GLOBAL__N_117QueueHoldKeyToPidEN4Napi3EnvEiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEdSC_bSC_jE3$_0vEET_` |
| 2 | 0x4c538 | 152B | `__ZNSt3__18functionIFbvEEC1IZN12_GLOBAL__N_117QueueHoldKeyToPidEN4Napi3EnvEiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEdSC_bSC_jE3$_1vEET_` |

= `std::__1::function<bool ()>::function<(anonymous namespace)::QueueHoldKeyToPid(
Napi::Env,int,string,double,string,bool,string,uint32_t)::$_0/$_1, void>`——λ→
std::function 转换构造（C1=complete-object ctor#1；模板参 `<$_N, void>` 第二参=
libc++ `__enable_if_callable_t` 缺省 void）。**终局：无源差分——候选矩阵 9 族
20 档逐枚实测，唯一可触发档（optnone）伴发 17 枚 ours-extra 违 canon 净差 0
新增门不合规；定谳=编译器内联代价模型门（工具链代差），物理差走升级裁定
先例第五类提案（§五）。**

施工域=沙箱 /tmp/batch18-f3-qhk（repo 生成器/binding.gyp/产物零触碰；repo 仅写
两交付物）。计数域=直系（QHK λ $_0/$_1 单层）；伴生面计入 canon 净新增门。
安全铁律同 F1/F2（不真实注入/不碰剪贴板/不真实画窗截屏）；禁 block 化护栏在案
（F2）——本批零施工自然合规。

## 一、演练记录（全链路实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 沙箱快照 | cp -R repo reverse + node-addon-api 拷沙箱顶层 | `cmp` 生成器与 repo **逐字节一致** |
| 基线构建 | python3 generate-mac-rebuilt.py → node-gyp configure → make Release/ax_native_mac_rebuilt.node | **136 导出/136 实现**，0 error |
| 基线度量 | node nmdiff15-f3.mjs（canon v2 冻结口径，仅改两处 writeFileSync 输出路径，度量逻辑 diff=0 实证） | official-only **173/45,088B**、ours-extra **229/62,284B**（与账簿/repo 产物 canon 双源一致：repo ax_native_mac.node 实测同为 173/229） |
| 目标在位核验 | missing.txt + nm -cF 双侧 join | 两枚在 std-template 面；我方 0/2 发射（基线复现门） |
| 候选逐枚 | §三矩阵（探针 .o 级+全构建级双层） | 唯一触发=optnone（不合规）；其余 0 发射 |
| 终态度量 | 同基线链（终态=无源差分→与基线全等） | **173/45,088B、229/62,284B；extra canon 名集合与基线全等（new=0/lost=0）——净差 0 新增 ✓** |
| 批次脚本验证 | .py --check（沙箱+repo 双侧） | 6/6 锚在位退出 0；锚破坏注入（沙箱副本改 1 锚）exit 2 实测 |
| 二次应用 | apply 重复执行 | witness 无写路径——生成器 sha 前后一致（逐字节恒等；与既批 exit-3 偏差=无应用面，§六） |

注：同源重构建非决定论仅 LC_UUID+code-signature 回声 82B（clean rebuild cmp 实测，
代码段逐字节一致）——不影响 canon 符号面。沙箱 configure 解析 isysroot=
MacOSX26.2.sdk（与 repo build 快照/官方 LC_BUILD_VERSION sdk 26.2 一致；LC 的
sdk 字段记录链接器面，两侧 ld 均 tool3/1230.1）。

## 二、逐枚定谳表（2 枚）

| # | 域标签 | 尺寸 | 地址 | 状态 | 定谳 |
|---|---|---|---|---|---|
| 1 | std-template/C1 转换构造 | 168B | 0x4c490 | ◐对齐-门（升级提案） | 源已对齐官方形（F3W1-F3W6 证人锚）；发射侧触发器矩阵 9 族 20 档全部不成立或不合规（§三）；门=编译器内联代价模型（§五）[T] |
| 2 | std-template/C1 转换构造 | 152B | 0x4c538 | ◐对齐-门（升级提案） | 同上门（$_1 单族值捕，同构同判）[T] |

## 三、候选矩阵与逐枚实测（改源前预登记于沙箱 CANDIDATES-PRE-REGISTERED.md，
登记时点 2026-11-22 14:01，先于任何生成器修改）

判据：触发成功=完整 mangled 名 nm join 2/2 + canon official-only −2/−320B +
ours-extra 净新增 0。探针载体=/tmp/batch18-f3-qhk/probe/qhk_probe.mm（QHK
官方形同构：匿名 ns 宿主+$_0 七族值捕+$_1 单族值捕+值参 std::function Worker
构造；ATTR/ATTR_L0/ATTR_L1/VARIANT 四轴注入）。全构建级=沙箱生成器改锚点后
generate→make→canon 全链。

| ID | 候选（发射侧机制） | 探针 .o 级 [T] | 全构建 canon [T] | 定谳 |
|---|---|---|---|---|
| F3-K1 | QHK `__attribute__((optimize("Os")))` | 0 发射 | 173/229 不变，0 目标 | clang optimize 属性不影响本调用点内联判定——否决 |
| F3-K2/K3 | optimize("O1")/("O2") | 0/0 | （K1 同族，抽测 K1 全构建） | 同上——否决 |
| F3-K4 | QHK `__attribute__((minsize))` | 0 发射 | 173/229 不变，0 目标 | 同上——否决 |
| F3-K5 | QHK `__attribute__((optnone))` | **2 发射 ✓** | **171/44,768B（−2/−320B 目标收敛 ✓）但 ours-extra 246（+17/+1,388B）** | 唯一触发器：QHK 整函数跳过优化管线→C1 成真调用→内联链模板 ctor 照常以 t 发射。伴生 17 枚=QHK 调用面整体去内联（lock_guard ctor/dtor、chrono 族×5、string/vector 默认构造、InputHoldEntry vector emplace/push_back/__throw_length_error、`function<bool()>::~function()`、`$_1::$_1($_1 const&)` 72B、`$_1::~$_1()` 56B、`InputWorker::Promise()` 4B——逐枚名单 extra.k5 vs extra-baseline 差集实测）。官方 QHK 无此伴生面（其 QHK 内 lock_guard/chrono 均内联、仅 C1 外联）→**canon 净差 0 新增门违反，不合规不施工** |
| F3-K6 | λ operator() `__attribute__((noinline))`（noinline-λ 先例形，buhuo15/flagtest/lam.mm+bibao17 六枚同机制） | 0 发射 | 173/229→**231（+2/+2,076B）**，0 目标 | 先例机制作用于 λ 体发射，不触及转换构造调用点内联判定；反致 λ operator() 独立成符号（官方 λ 体在 __func::cl 内联）——**净害否决** |
| F3-K7 | 双构造点（具名 local+lvalue 传递 / 真双转换点死对象 / 活对象三形） | 0/0/0（qhk_twosite.mm -O3/-O2/-Os） | —（探针级已定谳） | 多调用点外联效应不存在：内部链+单 TU 下多站点仍全内联（活对象形防 DCE 后仍 0）；且双转换=额外堆分配/构造，语义面不可采——否决 |
| F3-K8 | 构建旗对照：全局 -O2（替 -O3，沙箱 target.mk 单行） | 0 发射 | 173/**240（+11）**，0 目标 | 全局阈降不触发且扰动全文件——旗路线否决（对照档，非施工路线） |
| F3-K9 | noinline 垫片 shim 承载转换（`MakeFn<$_N>` 模板） | 0 目标发射+垫片族 2 枚伴生 | —（探针级已定谳） | C1 被内联入垫片体；垫片自身成 ours-extra——结构上不可达——否决 |
| F3-g 系 | 全局 -Os/-Oz/-O1/-O2/-mllvm -inline-threshold=50/8（含 -O2 组合） | 0/0/0/0/0/0/0 | — | **任何全局优化档均不发射**——同时封死 dengdai16 式独立 TU 拆分路线（拆 TU 后任何旗档同判） |
| F3-k10-16 | optimize 属性旗串（-fno-inline/-fno-inline-functions/inline-threshold=±8/cold/O0/Os） | 0×7 | — | clang 对属性级旗串不生效（仅 optnone 有效）——否决 |
| F3-sdk | SDK 对照（26.2 vs 默认） | 26.2：0 发射 | — | libc++ 头版本面非门因——否决 |

（探针级证据文件：probe/p_*.o+err_*.txt+run*.sh；全构建级：K1/K4/K5/K6/K8.node
+extra.K*.txt/missing.K*.txt+extra-baseline.txt——沙箱留痕。）

## 四、[S] 官方侧证据（本会话 otool/nm 实录）

1. **族谱双侧 nm**：官方 QHK λ 族 t 符号 16 枚 vs 我方 14 枚——差集恰为
   C1<$_0>/C1<$_1> 两枚；__func<$_N> 族（dtor×2/clone×2/destroy/
   destroy_deallocate/operator() ×7×2）+vtable×2+λ 自身
   `$_0C1ERKS9_`/`$_0D1Ev` 双侧全配对（**$_1 拷贝构造/析构双侧均无**——
   K5 伴生面正落此处）。
2. **官方 C1<$_0> 体（0x4c490-0x4c534 反汇编）**：`__Znwm(0x70)`+vtable 0xb4968
   写入+λ 成员逐一内联 move 拷（源段清零=move 形；三 string 走 16B 陷阱
   move/字节搬运，无任何 bl 调用）——嵌套 __func ctor/λ move ctor 均已内联
   入 C1 体，**唯独 C1 本身未内联入 QHK**：官方阈门画在 C1↔QHK 边界。
3. **官方 QHK 调用点（0x4bc28-0x4c3f4 反汇编）**：`bl C1<$_0>`@0x4c074、
   `bl C1<$_1>`@0x4c0ec、`bl InputWorkerC1`@0x4c140——**每枚 C1 恰一调用点**，
   与我方源形（lvalue λ 直传值参 std::function）同构——排除「官方多站点
   外联」假说。同段可见官方 QHK 保留大量真调用（ParseKeyChord/
   ResolvedBoolPromise/string `__init_copy_ctor_external`/hash_table find/
   ghost_cursor 族）——官方编译器内联面整体远窄于我方 clang 17。
4. **工具链面**：双侧 LC_BUILD_VERSION 均 minos 11.0、tool3(ld) 1230.1；
   sdk 26.2（官方）vs 26.5（我方链接面记录；编译 isysroot 双侧同 26.2）。
   链接器同代而内联面迥异——门在**编译器（clang 内联代价模型）**非链接面。

## 五、定谳：编译器内联代价模型门（升级裁定先例第五类提案）

我方工具链（Apple clang 17.0.0/clang-1700.6.3.2）对**内部链+单调用点**模板
函数（$_N 在匿名 ns→C1 实例化体内部链路，nm t 形）采取准无条件内联：9 族
20 档候选（含全部 -O 档、阈值 8、SDK 对照）均无法在不整体去内联 QHK 的
前提下使 C1 外联；官方（同 SDK、同 ld 代）在完全同构的单一调用点形态下将
168B/152B C1 外联为 t 符号且 QHK 调用面无任何伴生外联。**门=两侧编译器内联
代价模型代差（物理差），非源形/旗面可达**——循「物理差走升级裁定先例」
（ARC 旗/abi-tag/握手回声/库版本面四先例在案），提案登记为第五类
**compiler-inline-cost-model 门**：解锁面=官方同代编译器（或上游 LLVM 单调用
点内联策略变更），非本域施工权限。2 枚维持 ◐对齐-门语义、账簿行建议改注
本台账（整合员终局更新权）。

## 六、锚清单与脚本（witness 证人锚，6 锚均 repo 生成器唯一命中 1 次）

F3W1 QHK 官方值参形签名/F3W2 $_0 捕获头/F3W3 $_1 捕获头/F3W4 InputWorker
调用点 lvalue 形/F3W5 buhuo15 门注释/F3W6 InputWorker 值参 std::function ctor。
`--check`（与无参 apply 同义）：6/6 在位且唯一→0；任一缺失/不唯一→2。
**本批无源差分→apply 无写路径**（重复执行恒 0；与既批「重复应用退出 3」
差异=无应用面所致）。锚在位=门定谳前提形态（源已对齐官方形）未被后续
批次悄然回退，供豁免账簿行引用复核。

## 七、移交登记

1. K5 伴生 17 枚名单（extra.k5−extra-baseline 差集）留沙箱——若未来裁定接受
   「−2 目标/+17 伴生」净值或工具链升档重测，可直接复用该差集做回归基线。
2. 官方 QHK 段内 `ResolvedInputOutcomePromise(Env,bool,char const*)` 调用面
   （0x4becc/0x4bf20/0x4bf94/0x4c0d0）为 host-focus-input 面既有缺，非本批
   计数域，不越域处置。
