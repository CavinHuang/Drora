# 焦点宿主域台账（批次 15，2026-11-22）——jiaodian-batch15

任务=施工2·焦点宿主：xuming §六.4 移交 focus 域 14 枚/9,720B 清零（宿主 9 枚/
9,028B + focus 域类型实例 5 行/692B，adjudicated228.tsv 逐枚裁定 + AMEND §4 归域）。
纪律=只对齐结构与符号；不真实改焦点、不真实 post 事件（SkyLight/CGS/AXPost 路径
零行为验证）；PostUnicodeTextToPid/SkyLightPostToWindow 动工前防双发查 extra.txt。

## 一、基线（全批冻结 v2 口径实测复现）

nmdiff15.mjs v2（cp 入本域沙箱未改），双侧=官方基准 ax_native.node（1,088,928B
只读）vs repo 产物 ax_native_mac.node（965,928B，sha 89a91557 第八十四轮钉扎）：
official-only **220 枚/69,756B**；ours-extra **254 枚/74,512B**——与方案师 AMEND §1
基线一致（本域沙箱 2026-11-22 复测，missing-base.txt/extra-base.txt）。
注：/tmp/batch15-inventory/extra.txt（09:06 存盘）与本域直接复测的 extra-base.txt
存在 3 枚出入（Set<Number>/<String>/LogEmptyCaptureDiagnostics-x——复测实含、
存盘版不含）；本域一切对账以**当轮直接复测**为准。

## 二、14 枚逐枚甄别表（处置+证据级+终态）

| # | 官方符号（地址/字节） | 处置 | 证据 | 沙箱实测终态 |
|---|---|---|---|---|
| 1 | EnforceActiveState(SyntheticFocusSession const&) 0x5b004/3408B | DroraEnforceActiveState 改名归一+参型随 SyntheticFocusSession；四枚单调用点函数 noinline（-O3 单站内联消隐） | [S] 反汇编 0x5b004-0x5bc4c（AM 事件对/AX 窗口扫描/账本门序批次10-11 已复刻） | missing=0 |
| 2 | BeginFocusLockedDetailed(WindowTarget const&, steady_clock::time_point) 0x5a290/1992B | BeginFocusRun(target,missOut) 异形退役→官方签名（第二参=调用方预算 deadline，0x5a308 now 与参值比较；sret 返回不入 mangling；missOut→序列化时 DroraMissingSkyLightLive() 实时取，官方 BeginOutcomeToJs@0x53d50 missing=实时面同型）+noinline | [S] 0x5a290-0x5aa58 序言（x2=deadline→x20，0x5a30c cmp） | missing=0 |
| 3 | EndFocusLocked(WindowTarget const&, bool) 0x5aa58/1164B | EndFocusRun 直接改名（签名本就一致）；4 调用点同步 | [S] 签名=官方同参（RKNS_12WindowTargetEb） | missing=0 |
| 4 | SyntheticFocusGuard::SyntheticFocusGuard(int, PressFocusDiagnostics*) 0x3edf4/820B | 批次14 把 PressFocusDiagnostics 重建为**双层**匿名 ns（生成器 4279-4286），本批勘误为**单层**（官方形参 PNS_12_GLOBAL__N_121…=一层）；ctor/两 block/单参 make_unique<int&> 全族 mangled 随之归一 | [S] 官方 nm 形参 PNS_12_GLOBAL__N_121PressFocusDiagnosticsE；我方旧 extra ctor 双层形 704B@0x67278 复测对照 | missing=0 |
| 5 | PostUnicodeTextToPid(int, const u16string&, uint) 0x474e4/628B | char 版（string,bool keyDown,windowId）+双调用 down/up 对=本仓异形承载（防双发查证：extra 0x6e960 一面，官方仅 u16 版一枚）；整函数按官方逐指令重写：入参 u16string、每块 ≤20 units（0x47544 cmp #0x14）、**down+up 两事件对**（CGEventCreateKeyboardEvent(NULL,0,true/false)——source=NULL 非 CuaEventSource）、windowId≠0→ZCodePostKeyboardEventToWindow 双投（任一 false 释放后返 false，down 失败 up 不投）、=0→CGEventPostToPid×2、块间 sleep 0x7a1200ns=7,905,280（0x4750c w26 常量两分支同）、**空串直返 true（0x47708，不构造 0 长事件——旧注释"[E] 空串仍构造"勘误）**；TypeTextToPidMixed 两调用点改 u16string 单调用 | [S] 0x474e4-0x47760 全函数双侧 | missing=0 |
| 6 | SkyLightPostToWindow(__CGEvent*, WindowTarget const&, CGPoint, x4 long long) 0x5caf0/388B | SkyLightPostToWindowEq(e,pid,windowNumber,…) 异形退役→官方签名；体逐指令同（pid=(int32)target+0x0 ldrsw/windowId=target+0x20/九连 field/CGEventSetWindowLocation(d0,d1)/SLEventPostToPid 尾调）+noinline；WindowTarget 完整定义前移（引用形参+PostBackgroundMouseEvent 构造位面对象需完整型；A6 文档注释随型搬移）；消费点 PostBackgroundMouseEvent 构造 slTarget{pid,windowId}（官方只读两槽，SSO 空串零界等价） | [S] 0x5caf0-0x5cc34；我方 Eq 版注释（行 6694-6700）逐字段已核实同构 | missing=0 |
| 7 | PostFocusRecordStatus(SyntheticFocusSession const&, bool) 0x5bd54/296B | DroraPostFocusRecordStatus 改名（相位=bool?1:2，0x5bde8 cinc 语义）+noinline | [S] 0x5bd54-0x5be7c | missing=0 |
| 8 | PostFocusRecord(SyntheticFocusSession const&, bool) 0x5be7c/276B | DroraPostFocusRecordEnd 改名+补 bool 形参（官方未消费——0x5bf08 mov w8,#0x2 直写 +0x8a）；内部 helper DroraPostFocusRecord(s,phase) 拆解——官方两函数各自独立构造 rec（逐指令同型非注水） | [S] 0x5be7c-0x5bf40 | missing=0 |
| 9 | SyntheticFocusSession::~SyntheticFocusSession() 0x52500/56B | 类型改名 BackgroundInputSessionState→SyntheticFocusSession（全 9 处引用）——dtor mangled 随之归一（官方 dtor 仅析构 string@+0x10 成员；我方同单 string(bundle) 兼容） | [S] 0x52500-0x52538（ldrsb [x0,#0x27] SSO 位/ldr [x0,#0x10] ptr/__ZdlPv） | missing=0 |
| 10 | __hash_table<__hash_value_type<int, SyntheticFocusLedger>, …>::erase(__hash_const_iterator<…>) 0x5bf90/308B | FocusLedger（DroraEnforceActiveState 函数局部）提升为匿名 ns 顶层 SyntheticFocusLedger（节点布局 {next,hash,key@0x10,state@0x14,posted@0x15,frontPid@0x18} 不变）；erase 调用改 const_iterator 声明（官方 __hash_const_iterator 参数形；本 SDK unordered_map 双重载均转发 __table_.erase(const) 同实例）——**但仍不可对齐，见 §四** | [S]+[E] 三路实验（§四） | **missing=1（不可对齐）** |
| 11 | unordered_map<int, SyntheticFocusLedger>::~unordered_map() 0x52538/72B | 同 #10 类型提升——static map dtor 实例名归一（我方 FocusLedger 版 72B@0x55d68 extra 消失，同字节同位换名归位） | [S] 0x52538-0x52580（__hash_table 链释放循环） | missing=0 |
| 12 | unique_ptr<WorkerAdmissionLease, default_delete>::~unique_ptr() 0x432f4/120B | 官方=shared_ptr raw ctor@0x4310c 的 landing pad 清理件（0x4315c-0x4316c bl，栈槽 unique_ptr 形——官方 libc++ raw ctor 内 RAII）；本 SDK raw ctor 已去 RAII 形不可达；**显式特化**（体=主实现 reset() 值面等价，mangled 同实例名）+noinline+used，置于 WAL 类型定义后/唯一 use 站 VerifyAsync hold 之前（**[temp.expl.spec]/6：晚置 clang 静默走主模板内联，沙箱实测 0 发射**）；匿名 ns 临时闭合再重开（std 成员特化 enclosing-ns 规则，ns 内定义诊断 "namespace '' does not enclose"）；发射 D1@+D2——D2 与 D1 同 demangle canon（Set 语义）双双归位不生 extra | [S]+[E] 沙箱两轮定位实验 | missing=0 |
| 13 | shared_ptr<WorkerAdmissionLease>::shared_ptr<WAL,0>(WAL*) 0x4310c/100B | admission 站官方逐指令还原：CAS 限流门（0x15798-0x157dc：门值>1 b.hi / fetch_add 后≥2 → ResolvedNullPromise 0x157e0-0x157f0——**verified capture 并发上限 2，官方行为还原非注水**）+new(std::nothrow) 16B{gate=&门,flag=0}（0x157f4-0x15810）+raw-ctor 调用（0x15818 bl）+hold RAII 形（异常时 delete fresh=官方 landing pad 同语义，正常 release 移交）；函数变厚后 -O3 复刻官方外联决策 raw ctor 自然独立发射（控制块 deleter 型=__shared_ptr_default_delete——nm 0x4336c 族四枚在位实证；**unique_ptr&& 转换形态 deleter=default_delete 经实验证伪已回退**：引入 4 枚 __shared_ptr_pointer<…default_delete…> extra+官方 4 枚变 missing） | [S] 0x15794-0x15818+0x4310c-0x43170；[E] 转换形态对比实验（missing 214→218 倒退后回退） | missing=0 |
| 14 | make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics*>(int&&, PFD*&&) 0x42f34/92B | 批次14 登记"推导形单 TU -O3 内联消除不独立发射，显式实例化诊断 does not refer to a function template 不可达，移交本域"——本批解法=**显式模板实参形** `std::make_unique<SyntheticFocusGuard, int, PressFocusDiagnostics *>((int)targetPid, &diag)`（与已发射的单参站 0x3e4d8 `<int&>` 同机制；PFD 单层化后推导 mangled 即官方形） | [S] 我方单参站 0x66994 在位实证同机制；[E] 本批构建 nm 0x…发射实测 | missing=0 |

**桶账：13/14 清零（双侧 nm 按完整 mangled 名连接实测 missing=0）；1 枚（#10）
不可对齐——见 §四。**

## 三、溢出收益（非本域桶、随施工自然归位，非扩桶）

- ResolvedNullPromise(Napi::Env)@0x42f90/380B（napi-template 面，adjudicated228
  另桶）：CAS 门消费需要（官方 0x157e0 bl），独立函数化（Deferred::New→
  resolve(null)，0x42fb4/0x94908/0x94a04 三 napi 调用+Error 面 0x42fc4/0x4300c）
  →missing 消 1。VerifyAsync 参数校验失败路径同走（旧内联两站合一）。
- official-only 总账 220→207（-13 本域-1 溢出）。

## 四、不可对齐登记（#10，__hash_table::erase@0x5bf90 308B）——工具链/SDK 依赖的物理差（非永久豁免）

【裁定】主代理 2026-11-22 终裁：接受「13/14 清零+本枚登记豁免」收口；归类=
工具链/SDK 依赖的物理差（同 CLT 26.5 u16string/multiTU 先例）。**重开条件**：
若未来 SDK/libc++ 版本变化（该声明去 abi_tag 或官方世系迁移）或 canon 归一引入
abi_tag 剥离，本枚自动回到可施工面。

三路全堵（均沙箱实测/SDK 头文件证据）：
1. **声明级 abi-tag 差**：本 SDK `__hash_table.h:940` 该声明带 `_LIBCPP_HIDE_
   FROM_ABI`（展开含 `__abi_tag__("nn200100")`，__config:386-388），任何实例化
   mangled 恒带 `B8nn200100`；官方构建（老 libc++）该符号**无 tag**（off_full
   0x5bf90 名证）。canon 冻结（AMEND §1"不得再改 canonM/canonD"）不含 tag 剥离
   →canon 后恒不等。
2. **显式实例化被吞**：`__exclude_from_explicit_instantiation__` 生效——同机制
   沙箱实验（shared_ptr raw ctor 显式实例化，exp1）编译通过但 0 发射。
3. **显式特化不可实现**：__hash_table::erase 类外特化体无成员访问特权（私有
   节点链 __node_->__next_ 不可达），且特化须先于首用+置于 ns 外层（同批
   unique_ptr 特化的双约束），逻辑无法自洽。

替代面登记：我方 `unordered_map<int,SyntheticFocusLedger>::erase(const_iterator)`
312B 成 extra（基线 FocusLedger 局部版 312B 换名接棒——优化器 outline 决策
不可控；官方无此名属工具链代际差）。

## 五、ours-extra 变动登记（254→247，净 −7；extra-base vs extra15 逐名 comm）

消失 8 枚：EndFocusRun、SyntheticFocusGuardC1 双层形、PostUnicodeTextToPid char
版、DroraPostFocusRecordEnd、BackgroundInputSessionStateD1Ev、FocusLedger
unordered_map dtor+erase 2 枚、_OUTLINED_FUNCTION_5（编译器布局重排）。
新增 1 枚：unordered_map<int,SyntheticFocusLedger>::erase 312B（§四替代面）。
维持不动：Set<Number>/<String>×2+LogEmptyCaptureDiagnostics-x（基线已有残差，
muban2 域尾巴面；本批 Set×2 调用站=InspectPngContent 内联决策翻转一度回归，
终态与基线同集合——非本域代码，不越域处置）、G4/ghostInit 探针差（基线固有）。

## 六、安全与行为验证

- 探针 probe-matrix-v2（118 键，绝对路径直跑）：**新产物 vs 基线产物逐键 0 差异
  （净新增 0）**；基线 vs 官方固有 G4/ghostInit 1 处残差维持（非本批引入）。
- 不真实注入/不碰剪贴板/不画窗截屏：CAS 门为限流位面（真实并发才生效，探针
  环境不触发）；hold RAII 为异常清理语义；SkyLight/CGS/AXPost 路径零行为调用。

## 七、锚清单（jiaodian-batch15.py，24 ops 按序唯一）

JD00-WAL 结构+gate（atomic）→JD01-VerifyAsync 校验失败→ResolvedNullPromise→
JD02-CAS 门+nothrow+hold→JD03-PressFocusDiagnostics 单层→JD04-make_unique 双参
显式模板参→JD05-PostUnicodeTextToPid u16 重写→JD06-worker 面调用→JD07-Synthetic
FocusSession 改名→JD08-WindowTarget 前移+声明→JD09-SkyLightPostToWindow 定义体→
JD10-PostBackgroundMouseEvent 适配→JD11-PostFocusRecord 双函数→JD12-MakeSynthetic
ActivationClick 邻域→JD13/14-TypeTextToPidMixed 调用点→JD15-EnforceActiveState
noinline+Ledger 顶层→JD16-BeginFocusLockedDetailed noinline→JD17-尾序→JD18-调用
点→JD19-worker op0→JD20-EndFocusLocked→JD21-unfocus 记录→JD22-同步面→JD23-
unique_ptr dtor 特化（ns 开合）。

## 八、演练记录（沙箱 /tmp/batch15-jiaodian，2026-11-22）

1. 构建：cp -R reverse+node-addon-api → python3 generate-mac-rebuilt.py（136
   exports/136 implemented）→ node-gyp configure → make Release/ax_native_mac_
   rebuilt.node（0 error）→ 136 导出 require 实测 ✓。
2. nmdiff15 v2（未改）：official-only **207 枚/60,056B**；ours-extra **247 枚/
   71,152B**（基线 220/69,756+254/74,512）。
3. 探针：118 键 vs 基线 0 差异（净新增 0）。
4. 二次应用：repo 原件副本→`python3 jiaodian-batch15.py g.py` 24/24 applied→
   **与施工态生成器逐字节一致（diff -q 空）**→generate 输出 sha 同
   （e1cde577c54b5227…）→重复应用退 3→--check 已应用退 0→--check 未应用
   （锚 24/24 全命中）退 0；env 自检 ENV-OK（Xcode 26.2 SDK）。

## 九、移交登记

- 整合员：合入本域后升第八十五轮 sha 钉扎；官方-only 预期 207（本域 13+
  ResolvedNullPromise 1）；#10 erase 308B=工具链/SDK 物理差豁免（§四，主代理
  2026-11-22 终裁，整合汇总归入豁免桶，注明重开条件）。
- 并行域：buho/kuaizhao15/shouwei 先合入致基线前移时，本域锚为纯文本替换
  （24 ops 均带 3 行上下文），重验 `--check` + 复测本域桶 13 枚仍 0 即可放行。
- 生成器改动均在沙箱副本施工，repo 生成器未触碰（本批两交付物=唯一写入）。
