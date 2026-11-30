# λ 双子族编号域+multiTU byref 重测（批次 22 D1，2026-11-23）——d1-lambdaordinal-batch22.md

任务面=批次 22 D1「外联编号域专员」两域：
①multitu④ λ 双子族 14 枚（台账 multitu-form 桶，官方 `$_17/$_18` 七件套×2 vs
我方 `$_11/$_12`，批 18 曾判「TU 级计数重排不可局造」、批 19 已落地 5-TU 拆分
——本批按任务书重测编号重排可达性）；②multiTU byref 6 枚（.689/.690/.723/
.724/.731/.732，批 20 裁「SDK 钉扎先行」后重测）。

沙箱=/tmp/batch22-d1（sbx 构建沙箱，构建口径同 F1/f2：cp -R reverse+
node-addon-api）。基线=repo 产物 native/ax_native_mac.node（第九十一轮
8a6db285…，1,056,584B，本会话零触碰）。官方基准只读。度量=canon v2.1 冻结件
nmdiff19.mjs（9,539B，sha e8817737…，/tmp/batch21-f1 面内拷贝）。

## 一、编号机理定谳（本批核心产出：11 项受控实验+3 项最小复现）

基线复核：沙箱净构建=t/T 1,330 枚逐名同 repo 产物（diff=0）、`$_11/$_12`、
136 导出——构建管线忠实。

| # | 实验 | 手段 | 结果 |
|---|---|---|---|
| X1 | E1 复现 | OpenApp 定义前插 1 枚 std::function 垫 λ（b21-f2 同形） | `$_12/$_13`（+1）✓ 复现 |
| X2 | R1 | 去 Preflight call_once λ（改直赋值，行为等价） | `$_10/$_11`（−1）——call_once λ=池事件 |
| X3 | T-C | OpenApp 前插 escaping 块（dispatch_after+__block） | 不动——**块不占池** |
| X4 | E3r 复核 | CaptureAppAsync 整函数跨 OpenApp 搬移（b21-f2 原案） | 不动——**直调 λ 不占池**（b21-f2 结论成立） |
| X5 | R6 | 去 RSCA call_once λ（源序在 OpenApp 后） | 不动——**后位事件不前溯** |
| X6 | R7 | OpenApp 体内 finalizer 后插直 λ→全局槽赋值 | +1——**全局槽逃逸 λ 占池** |
| X7 | Q 系 | 6 枚可读探针（块内 λ→全局 std::function 赋值）梯度布点 | 全部消费（+6）→**`$_17/$_18` 官方号逐字节复现**（族 join 16/16 PASS）；探针自身显示号 0-5=「早通道」序 |
| X8 | R8 | 去 ElementSnapshotToNapi IIFE λ | +1（反直觉）——实例化级联敏感 |
| X9 | MOVE-A | RAP 宿主自 waitstate TU 入 ax（OpenApp 前） | +1 |
| X10 | MOVE-A' | 同上但官方位（OpenApp 后/Drag 前） | **仍 +1**——非源序单调 |
| X11 | MOVE-B/C | PCS 移文件头/CRSI 移 OpenApp 后 | PCS=−1；CRSI=±0 |

最小复现（/tmp/batch22-d1/lamtest，SDK26.2 同链）：lam.mm（7 形态对照——函数域
λ 均 `$_0`）；lam2/lam2b（块内嵌 λ 显示 TU 池号；直 λ 函数跨位→块内嵌 λ 号 −1
——与 X4 真源行为相反=真源含级联项）；lam3（IIFE 占池、前置函数 escaping 块
不占池）。

**定谳**：OpenApp block-literal 双子族闭包号=ax TU「λ 模板实参 mangling 事件」
的**实例化级联序**计数（std::function ctor/__func/New<>/NonBlockingCall/
call_once_proxy/+λ used 槽——发射与否无关；块字面量/直调 λ/IIFE 不占池）。
计数**非源序单调**（X8/X10/X11 反例）——实例化触发队列经 Sema 级联展开，宿主
物理位移与事件入池序不一一对应。Q 系 6 探针=官方号精确复现（与 b21-f2 E2 互
证），但合成探针违禁垫假块终裁（byref-batch16）不入场。

## 二、域 1 逐枚表（14 枚，multitu-form 桶维持豁免+缺口归因定谳）

宿主=`(anonymous namespace)::OpenApplicationInBackgroundAsync`（ax_macos.mm
生成件 5698 行）block-literal 双 λ。官方锚/我方载体行号（生成件 src/ax_macos.mm，
沙箱终态）：

| # | 件 | 官方锚（地址/尺寸） | 我方载体（终态行号） | 终态号 | 断言 |
|---|---|---|---|---|---|
| 1-7 | 族A 七件套 D1/D0/__clone/__clone(void*)/destroy/destroy_deallocate/cl | 0x41b58/4…0x41bb4/268（官方 ax TU） | 生成件 5756 行 `tsfn.NonBlockingCall([d]...)` 派生 | `$_12`×7 | mangled 同构（token 12↔17）✓ |
| 8-14 | 族B 七件套 | 0x41cc0/4…0x41d20/548 | 生成件 5769 行 `NonBlockingCall(r,[d]...)` 派生 | `$_13`×7 | mangled 同构（token 13↔18）✓ |

族 join 断言（nm 实测）：官方 `$_17` 8 枚/`$_18` 8 枚（含 vtable 附验）vs 我方
`$_12`/`$_13` 各 8——闭包号 token 替换后双侧逐字节同（族A/B join PASS）。
**缺口语义**：编号差 17−12=5（批 21 时 6；本批 A' 施工 +1 收敛）。缺口 5 枚
归因：官方 ax TU 有 5 枚**不可见实例化抽取**（闭包经实例化级联入池但零符号
发射、官方源不可得、无组成锚可迁）——b21-f2「6 枚总量」的逐枚化：1 枚=RAP
池事件（本批 A' 落地），余 5 枚无锚。**处置=豁免维持**（名面 join 已恒成立，
编号面不可达），重开条件见 §六。

## 三、域 1 施工面（A1/A2/D 三 op，本批入库）

| op | 内容 | 官方锚 | 验证 |
|---|---|---|---|
| A1+A2 | RunAccessibilityProbe 宿主+λ 自 waitstate ARC TU 回迁 ax TU 官方位（Drag 前） | 宿主 0x27a28（HKGA 0x25524 域后）、λ 0x27e70 | .o 级验证：ax_macos.o 含 4 符号、waitstate_arc.o 零残留（终链地址 0x7d18=LLD 分节序，非 TU 归属判据）；OpenApp +1（`$_12/$_13`，池事件入 ax）；gu-cabi「face1 拆分时按官方 TU 归属移位…并重算编号」注记落地闭环 |
| D | PBPP writeBlock 以 std::move 传参 | 官方 `RunOnMainThreadSync<PBPP()::$0>` 按值形 `____ZN…RunOnMainThreadSyncIZ…`@0x4fb28 | 双 spec 全 IZ 形（旧 IRZ 引用形名面差消除）；写后无第二引用点（grep 唯一）；行为零差（探针 §四） |

弃用项（如实登记）：MOVE-B（PCS 移文件头=官方 0x27f8 首区位）实测编号 −1
（级联反效）且 canon 零收益——不入场；MOVE-C（CRSI 移 OpenApp 后=官方
0x31c58 位）±0 且需前置声明扰动——不入场。

## 四、验收（沙箱 /tmp/batch22-d1，生成器补丁态全链）

| 门 | 结果 |
|---|---|
| 生成门 | 打补丁生成器 `--verify`=7 文件 LF 逐字节 OK/136 exports |
| 构建 | `make ax_native_mac_rebuilt` rc=0；终态 sha a16b7a17…（二次重建逐字节同） |
| 导出 | require=136 |
| 探针严格态 | `probe-matrix-v2.mjs <base|new> <out> 650`（Finder 650 活靶）×2 跑+格差：**D(new-A,base-A)=0 格、D(new-B,base-B)=0 格（119 总格）**；自噪 base/base、new/new 均 0 格；无注入/无剪贴板 |
| 补丁生命周期 | 批前 --check rc=0（4/4 锚）；apply rc=0；二次应用 rc=3；批后 --check rc=0；**批前篡改锚 rc=2 检出**（repo 现场生成器同测） |
| canon 前后差集 | official-only **56 枚/10,980B 内容零变化**（56→56，逐行 diff=0）；ours-extra 219 枚计数同，内容差=λ 双子族 16 枚改号（`$_11/$_12`→`$_12/$_13`），余 203 枚逐名同 |
| 守卫 | QTT/QPK/QHK/PCS/AAFS/DragAsync/HKGA 编号 before=after（`$_0`/`$_2`/`$_3` 稳定）；RunOnMainThreadSync 双 spec IZ/IZ |

（A'两面=宿主+clE 本就双侧在位（TU 归属差不入 canon 名面）；D 面=block_invoke
符号被 canon measFilter 排除——两 op canon 计数零差为**设计内**，其价值=组成
/TU 归属对齐+raw mangled 名面收敛+编号 +1。）

## 五、域 2：multiTU byref 6 枚重测（5-TU+SDK26.2+ARC 态）

双侧 nm 全量 `Block_byref`（本会话实测）：

| 面 | 官方 | 我方（终态同基线） |
|---|---|---|
| 符号 | 10 枚=5 对：ax TU 无编号对@0x4fb10/0x4fb24（PBPP writeBlock 域）+`.723/.724`@0x505a8（PPRW Execute 域）+`.731/.732`@0x50bd8（PFPP 域）+pip TU 无编号对@0x89dd8+`.689/.690`@0x8d39c | 1 对无编号（pip TU，0x74cbc） |
| `.NNN` 尾 | 6 枚带编号（.689/.690/.723/.724/.731/.732） | **0 枚**（全二进制 `_\.[0-9]+$` 零命中） |
| seqnorm 族槽 | canon --seqnorm：6 条→copy_.N/dispose_.N 2 槽 official-only | 0 |

判定：**仍不可达，豁免维持**。.689≈该 TU 前 688 枚匿名实体、.723/.731≈722/730
——SDK 26.2+5-TU+ARC 未改变 TU 匿名实体计数数量级（我方各 TU 十量级）；局造
须垫数百假块=byref-batch16 终裁禁令。回归面：无编号对 Set 吸收态成立（双侧
均有 `___Block_byref_object_copy_` 无编号键，join）；`.1620` 族双侧零命中
（2026-11-22 复核值不再在册，登记勘误）。重开条件更新：官方源级 λ/块结构
重建（PPRW Execute 官方块+`__block` 面、PBPP writeBlock 官方块面）或 canon v3
归一提案——非垫块路径。

## 六、移交与升裁

1. **[整合员]** 本批 3 op 经 `batches/d1-lambdaordinal-batch22.py` 应用（A1/A2/
   D+尾部证人锚）；产物/canon 由整合员统一升第九十三轮重钉（本批 canon 计数
   零差、raw 名面 16 枚改号+RunOnMainThreadSync IZ/IZ 收敛）。
2. **[升裁包]**（沙箱 /tmp/batch22-d1）：λ 编号机理 11 实验+3 复现（§一）；
   Q 系 6 探针官方号复现件——若终裁接受「合成探针换 16 枚编号 join」，施用
   材料=/tmp/batch22-d1（需转生成器 OPS 形态另批施工）；维持则编号差 5 登记。
3. **λ 14 枚豁免重开条件**（更新）：(a) 官方源或逐指令级 λ/块结构重建使 5 枚
   不可见实例化抽取可枚举；(b) 编译器代差面（官方同代 clang 实例化级联复刻）
   ——工具链升级批整域重测。单域垫块/合成探针恒否决。
4. **byref 6 枚**重开条件见 §五。
5. b21-f2 §六.2 升裁材料更新：其「6 枚」缺口的逐枚化=1（RAP，本批落地）+5
   （不可见抽取）；其 E3r「普通 λ 不占池」结论限定为「直调 λ」（IIFE/全局槽
   逃逸 λ 占池——lam3/R7/R8）。

## 七、证据包（/tmp/batch22-d1/，evidence/README.md 同目录）

events22/closures22/closureseq/hostzones/carriers22/zonefuncs/preopenapp*.py
+输出（λ 事件分区/闭包序/宿主分区/载体/函数组成/官方 OpenApp 前宿主清单）；
lamtest/lam{,2,2b,3}.mm+o（机理复现件）；exp-*.log（12 次构建日志）；
probe-{base,new,gen}-{A,B}.json+err+dcells（探针六跑）；base/gen missing-extra
canon 清单；sha-first/gen 终态哈希；patchtest/（补丁生命周期+篡改件）；
pristine/（生成件基线快照）；sbx/（构建沙箱全量）。
