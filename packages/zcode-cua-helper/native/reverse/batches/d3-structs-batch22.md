# d3-structs-batch22.md——D3 数据结构容器域台账（批次 22，2026-11-23）

任务面：std-ceiling 15 枚残差（账簿 exemption-ledger.tsv 56 行中的 15 行
std-ceiling 桶）=官方容器选型在我方零实例化（批 21 盘点⑤定谳：非头版本差，
SDK 双侧 26.2 实测）。本批逐枚判定「真选型迁移 vs 维持豁免」，13 枚真迁移
join、2 枚维持（细化重开条件）。施工域=沙箱 /tmp/batch22-d3（repo 生成器/
binding.gyp/产物零触碰——交付物仅本批两文件）。

## 一、逐枚判定表（15 枚；官方语义全部本会话反汇编/xref 定谳）

| # | 账簿行 | 官方符号@地址 | 官方承载（证据） | 我方旧承载 | 判定 |
|---|---|---|---|---|---|
| 1 | L1 | `unordered_map<int,vector<string>>` dtor@0x1720 | **StoreToken per-pid token 记账表**（bss 0xbc098）：0x38c6c emplace pid→vector+0x38ca4 push_back token+0x39178 remove（size 面 0x400@0x38f00）。xref 唯一=StoreToken，无读者=纯记账 | 无（注册表仅 g_axRefMap） | **真迁移**：StoreToken 锁内记账写+超限裁剪（值面零变化） |
| 2 | L2 | `unordered_set<string>` dtor@0x189c | **取消会话集**（bss 0xbc0e8）：cancelInputHoldsForSessionNapi 0x26060 emplace；QueueHoldKeyToPid/InputHoldCancelledForSession（0x4c448）/WaitForInputHold×5/HoldKeyChordGlobal×3 全 find（0x4c640） | pending hold 线性扫描+双标志 | **真迁移**：取消集为第一承载（insert 具名左值=官方 JRKS6_ 形；谓词 set find） |
| 3 | L4 | `vector<uint8>` fill ctor@0x2b8c4 | InspectPngContent RGBA 缓冲 `vector(n,0)`（0x96bc 零槽+0x96c8 两参 ctor；[T] EI 双单测 C1+C2 对发违单形纪律、自然形单测 scratch 对拍） | `vector(n)` 单参形 | **真迁移（换形）**：`(n, 0u)` fill 形；真实构建中 clang 未内联→自然发射（超 scratch 预期，实测为准） |
| 4 | L5 | `optional<CGWindowCandidate>::operator=<const&>`@0x31ba8 | CollectCaptureAppSnapshot 候选赋值（0x2ea50 bl；_U=**const** CGWindowCandidate&→IRKS2_vEE） | 自然位在（b21-f3-C5）但非 const 左值（RS2_ 异名）+HIDE_FROM_ABI 内联消隐 | **选型修正+指针表**：const 别名赋值形+muban2 机制①取地址保活（同一特化非死实例） |
| 5 | L7 | `shared_ptr<const umap<u16,pair<u16,bool>>>` dtor@0x45e20 | KeyboardLayoutKeymap 快照（0xbbfa0 指针+0xbbfa8 控制块；QueueTypeTextToPid 0x454b4/0x454f0 dtor 调用） | 静态值缓存 const& 返回 | **真迁移**：shared_ptr 快照+make_shared 重建（快照交换 JS 不可观测=旧注登记） |
| 6 | L8 | `__shared_ptr_emplace<…>D1`@0x45ec4 | 同上控制块虚析构（vtable@0xb4838） | 无 | **真迁移**（随 #5 vtable 发射自然 join） |
| 7 | L9 | `__shared_ptr_emplace<…>D0`@0x45ed8 | 同上 | 无 | 同上 |
| 8 | L10 | `unordered_map<string,uint16>` init-list ctor@0x4b300 | KeycodeForKey 84 项静态表（函数局部静态 0xbc160；84=0x54@0x4a9e0；pair-ctor 族 N∈{2..10,14} 本会话全量恢复） | `std::map`（红黑树）同内容 84 项 | **真迁移**：容器对换 unordered_map（表体逐项同：a=0/delete=51/forwarddelete=14 字长族双侧集合同） |
| 9 | L11 | `unordered_map<string,uint16>` dtor@0x4b374 | 函数局部静态 atexit thunk | 无 | **真迁移**（随 #8 自然 join） |
| 10 | L12 | `__hash_table<string,uint16>` dtor@0x4b3dc | 同上 | 无 | 同上 |
| 11 | L21 | `array<PreparedMousePair,4>` dtor@0x5c9c8 | Execute 局部 array（EH 清理 0x597cc/0x59c70 外联；四 Prepare 位 0x5893c/0x58968/0x58e3c/0x59704） | RunClick/RunDrag 各一单对局部 | **真迁移（换形）**：RunClick 换 array<4>（[0] 槽）；RunDrag 留单对=官方独立对析构 0x5ccc0 t 面保形（noinline 方案 D1+D2 对发实测弃用） |
| 12 | L22 | `vector<unique_ptr<GhostGroup>>` dtor@0x5ce2c | 全局组注册表（ghost 域；make_unique 0x5de6c/push_back 0x5e6d0/reset 0x70134 族） | `map<string,GhostGroup>`（37 位点） | **真迁移**：注册表换官方选型（线性名找=官方 0x60fcc 同构；迭代序=插入序=createSeq 序，GhostState 显排退役） |
| 13 | L23 | `vector<DisplayFrame>::push_back(const&)`@0x62368 | CurrentDisplayFrames lvalue push（官方 0x6e9a0 体内 bl） | 自然位在（GhostFrame f 左值推）但单 TU -O3 内联消隐 | **指针表 odr-use**：取地址保活同一特化（机制①） |
| 14 | L24 | `__split_buffer<GhostProbeEntry>` dtor@0x6ff18 | vector 扩容缓冲 dtor | 真实扩容路径在位 | **维持豁免**：kz15 四路定谳不变（_LIBCPP_HIDE_FROM_ABI always_inline，__split_buffer:112 实证）。重开=libc++ 去标记/多 TU 弱外联模型 |
| 15 | L34 | `vector<tuple 十参>` dtor@0x8d46c | PipGetStackTargets `__block vector<tuple>`（官方 byref 对 .689/.690@0x8d39c 的 dispose 外联） | `__block vector<DroraPipController*>` | **维持豁免**：迁移评估 [T] scratch（/tmp/batch22-d3/scratch/emit-test.mm）——byref 对在位而 tuple 向量 dtor 内联进 dispose helper，零符号收益+pip 块布局（.NNN 计数族）扰动面。重开=内联代价模型变化/dispose 外联化 |

注水禁令合规：①-⑪全部落在数据结构真实使用路径（新容器即现役承载，非伴生
死实例）；⑧⑨为真实使用位的同一特化取地址保活（muban2/kz15 既定机制①）。

## 二、官方侧证据（本会话 nm/objdump 定谳）

- 全局 ctor 序列（__GLOBAL__sub_I_ax_macos.mm@0x522c8 逐 bl 解码）：g_axRefMap
  0xbbff8→g_epochNextByPid 0xbc020→g_epochIssuedByPid 0xbc048→g_epochDelivered
  0xbbfb0→timed_mutex 表 0xbc070→**#1 记账表 0xbc098**→vector<string> 0xbbfc8→
  warmLaunchKeyByPid 0xbc0c0→**#2 取消集 0xbc0e8**→g_axDiagTable 0xbc110。
- KeycodeForKey 84 项表：pair-ctor bl 位点 83+1（"a"→0 movz 形）逐项恢复，
  macOS 虚拟键码全吻合；字长族 N∈{2..10,14} 与我方现役表集合逐项同
  （nm 双侧对照）。
- optional operator= 官方 mangling `IRKS2_vEE`=const 左值特化（x0 参源
  0x2ea4c 段）；我方 SDK 26.2 声明形=类型参 enable_if_t（vEE）——kuaizhao15
  #12 CommandLineTools Li0EE 天花板已随 batch20 钉扎解除（[T] scratch 对拍
  逐字节同）。
- 取消集操作分野：0x26060 emplace（cancel）vs 0x4c640 find（全部判定面）。

## 三、改动面（生成器 52 ops，全部锚 count==1）

| 域 | ops | 内容 |
|---|---|---|
| ghost 注册表 | D01-D29b（27） | 声明换 vector<unique_ptr>、GhostGroupsGet/FindGroup 换线性承载、13 环位点（kv.second→*kv / kv.first→kv->sessionKey）、探测/移除/轮末/焦点框 napi+CABI（CABI_ZONES 转义串内 5 位点）、createSeq 显排退役（直接迭代） |
| 取消会话集 | D32-D35（4） | 全局 set+insert（具名左值）+两处谓词 find |
| token 记账 | D30-D31（2） | 全局 map+StoreToken 写+0x400 裁剪 |
| 键位快照 | D40-D45（6） | 签名/静态/快路径/重建体（fresh+make_shared）/调用点解引用 |
| 键名表 | D46-D47（2） | map→unordered_map+迭代器 |
| array 选型 | D48（1） | RunClick array<PreparedMousePair,4>（RunDrag 保单对面） |
| fill 形 | D36（1） | buf(n, 0u) |
| optional | D37-D38（2） | const 别名赋值+指针表条目 |
| DisplayFrame | D50（1） | push_back(const&) 指针表（ghost TU 内） |
| 哨兵 | D51（1） | 尾部 [D3-STRUCTS-BATCH22-APPLIED] |

## 四、演练与验收记录（沙箱 /tmp/batch22-d3，全链实测）

| 门 | 命令/口径 | 结果 |
|---|---|---|
| 基线 verify | repo 拷贝 `generate-mac-rebuilt.py --verify` | 七文件 OK/136 导出 |
| 基线构建 | node-gyp（mac 目标 make ax_native_mac_rebuilt.node） | 0 error/1,056,552B（repo 产物 1,056,584B 差=签名/时戳已知族） |
| 应用后生成 | 52 ops 应用后 `generate-mac-rebuilt.py` | 136/136/0 自报；`--verify` 七文件 OK（文件集零增删） |
| 应用后构建 | make mac 目标 | **0 error**/1,039,608B（−16.9KB=红黑树+排序机械退役） |
| 导出验收 | node require | **136** |
| 15 枚符号 | nm 逐 mangled 比对 | **13 join**（#1/2/3/4/5/6/7/8/9/10/11/12/13）；#14/15 维持 |
| canon v2.1 | nmdiff19.mjs（sha ab735dcc…，batch20-sdkpin 冻结件）双侧 | missing 56→**43 行**（−13=恰 13 枚账面行）；extra 219→**201 行**（−18）；**新增 ours-extra=0**（added∧¬official 逐枚核） |
| 探针严格态 | probe-matrix-v2 Finder 650 四轮 b1/n1/b2/n2 | **D=∅ 四组对**（b/n、n/n、b/b 全零格差） |
| lifecycle-ghost-30 | /tmp/batch20-arc-ghostbg/lifecycle-ghost-30.mjs N=30 双侧 | 新/基线 summary 逐字段同（bad=0/winStrictGrow=false/sessPostUniq=[1]/selftestStable=true）；30 轮全记录 deep diff **仅 RSS 计数差**（环境噪声，新产物一致低 ~400KB）。pngTrue=0=双侧同 headless 环境门（renderPng 面非本批改动） |
| 批脚本语义 | drill：fresh --check(0)→apply(0)→applied --check(0)→reapply(3)→篡改锚 --check(2) | 全过（exit 0/0/0/3/2 实测） |
| 二次应用一致 | drill gen.py vs 沙箱已应用生成器 cmp | **BYTE-IDENTICAL** |

行为纪律：零真实注入（探针组 3 不画 UI/组 4 仅非法参——probe-matrix-v2.mjs:8-9
实读）；零剪贴板操作；官方基准全程只读（nm/objdump）。

## 五、诚实分界（如实）

1. **#11 拖拽路径未迁 array**：官方四 Prepare 位与四槽的精确映射未定谳
   （0x5893c/0x58968/0x58e3c/0x59704 未逐段反汇编）；RunClick array+RunDrag
   单对=双符号面（0x5c9c8+0x5ccc0）保形的最小侵入组合，非官方单局部形态。
2. **#2 语义修正面**：旧 pending 扫描（会话挂起即 true）与官方取消集
   （sticky 已取消才 true）在「挂起未取消同会话 wait」场景值面不同——本批
   按官方承载修正；plain/verified 调用面恒空串（0x4c438 早退）不受影响，
   probe-matrix D=∅ 覆盖取消面。会话细分语义真机对照未跑（本会话纪律零注入），
   登记为后续 kb-e2e 复核项。
3. **#5 快照化**：读者不再与重建竞态（官方并发模型），值面不变；typing 深路径
   值面由表内容逐项同保证（构建逻辑逐行未动）。
4. **rssDelta 2.5→2.4MB**：环境噪声带内（粗代理），新产物一致更低=体积差同源。
5. **nmdiff19 冻结件 sha**：batch20-sdkpin 副本=ab735dcc…（batch20 md 登记
   e8817737… 为另一轮拷贝——同源 v2.1 口径，sha 差登记不隐匿）。
6. **本批两交付物外零 repo 写**：账簿 TSV/整合面归整合员；生成器/binding.gyp/
   产物本会话零触碰（沙箱全链）。
7. verify-mac-alignment 全量/键盘鼠标 E2E 未跑（整合员终验位+本会话零注入
   纪律；probe 四轮+lifecycle 全量轮已覆盖本批改动面）。

## 六、回滚预案

单命令：`git checkout -- packages/zcode-cua-helper/native/reverse/
generate-mac-rebuilt.py` + 逆放本批 52 ops（d3-structs-batch22.py OPS_META
new→old 逆替换）+ `python3 generate-mac-rebuilt.py` 重生成 + node-gyp 重建
——回第九十一轮族（1,056,584B/8a6db285）。行为面回滚验证=重跑 §四探针四轮
+lifecycle-ghost-30（命令全录如上）。

## 七、移交登记

1. **[整合员]** 应用批脚本后产物 1,039,608B（sha 随构建异=签名/时戳已知族）；
   136 导出面与七文件门零变化；canon 43/201 行待重钉。
2. **[整合员]** 账簿 13 行出账（std-ceiling 15→2：#14/#14 重开条件已细化）；
   kuaizhao15 #12（L5 行）天花板解除依据=SDK 26.2 mangling 对拍+join 实证。
3. **[后续批]** §五.2 会话取消语义 kb-e2e 复核；#11 四槽映射定谳批；
   #15 PipGetStackTargets tuple 迁移+byref .689 计数族（multiTU 桶联动）。
