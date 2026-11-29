# 快照深水域域台账（批次 15，2026-11-22）——kuaizhao15

任务=施工3·快照深水：TSV kuaizhao15 桶 13 枚/8,804B 收口（深水域 5 枚/7,072B +
snapshot 域类型实例 8 行/1,732B，逐枚见 adjudicated228.tsv + AMEND §4 归域注）。
施工=kuaizhao15-batch15.py（28 ops，纯字符串替换；TARGET=argv[1]、--check、
重复应用退 3、锚缺失/不唯一退 2——shuru-batch14.py 惯例）。repo 生成器禁触，
全部施工在沙箱副本（/tmp/batch15-kuaizhao15）验证后以 ops 编码交付。

## 一、甄别表（13 枚逐枚处置，nm 地址=官方侧）

| # | 官方地址 | 字节 | 符号（官方） | 处置 | 证据级 |
|---|---------|------|------------|------|-------|
| 1 | 0x337b0 | 4,228 | CollectRelatedSurfaceSnapshots(__AXUIElement const\*, int, unsigned int, time_point, __AXUIElement const\*\*) | 签名对齐（我方在位但异形：`AXUIElementRef/uint32_t/int32_t/AXUIElementRef*`）；体 const 桥+调用点同步 | [S] 0x337b0 逐指令+canon 双侧 nm |
| 2 | 0x32458 | 1,208 | CollectMenuBarElements(__AXUIElement const\*, int, int\*, time_point, ull, size_t\*, AxCaptureSnapshotData\*, __AXUIElement const\*) | 内联段提取为独立 noinline 函数（官方 8 参形）；三处体差按 [S] 对齐（有效位假不 push 继续/内层 budget+deadline 闸/CopyPoint+CopySize 承载可见门 w>0&&h>0——旧 AxFrameAttr x>0&&w>0 形态差） | [S] 0x32458-0x3284c 全函数 |
| 3 | 0x6f5f0 | 892 | OwnerAtPointInSnapshot(WindowListSnapshot const&, CGPoint, vector<uint> const&) | 改名（我方异名 GhostOwnerAtPointInSnapshot 580B）+体对齐：CFNumber 型门×2（0x6f768/0x6f7ac）+CGRectZero 初值（0x6f838）+bounds 型门（0x6f84c）+CuaCopyWindowAcceptsLeftMouseDown 直调失败放行（0x6f8b8 cbz→命中出口）；SlWindowAcceptsLeftMouseDown 融合层退役；调用点×2（TrySyncFirstCheck/GhostVisibilityProbeRunBlocks）同步 | [S] 0x6f5f0-0x6f96c 逐指令 |
| 4 | 0x42a00 | 528 | ResolveRef(Napi::CallbackInfo const&, RetainedAxElement&) | 新建（官方形）；旧 AxhResolve（我方 scaffolding，ours-extra 596B@0x659c0）退役——5 调用点（ReadElement/SetFocused/PerformAction/SelectText/SetValue）改接线；行为等价（表内恒 axh-N 键，miss 同 false） | [S] 0x42a00-0x42c10 逐指令 |
| 5 | 0x624c4 | 216 | ResolveKey() | 新建（旧 GhostRequestSessionKey 退役）；体=multiCursor 位（0xbbd00 bit0）假→"default"+请求会话空/=="default"→"default"+拷贝返回；消费面 GroupForRequest/_ghost_cursor_show_focus_rect 接线；行为差=multiCursor 关时官方恒 default（按 [S] 对齐） | [S] 0x624c4-0x62598 逐指令 |
| 6 | 0x153c | 104 | unordered_map<string,Entry,…>::~unordered_map[nn200100]() | 随宿主自然发射（全局 g_axRefMap 非平凡析构 atexit 注册） | [S] TSV 行+双侧 nm |
| 7 | 0x39634 | 436 | unordered_map<string,Entry,…>::find(string const&) | 宿主真实使用（ResolveRef 0x42b40 同位）+取地址 odr-use 锚（kz15_um_find）——单 TU -O3 内联后弱副本遭弃的发射兜底 | [S] 调用位+发射机制 muban2 ① |
| 8 | 0x37e6c | 396 | unordered_map<string,Entry,…>::erase(__hash_map_iterator) | 宿主真实使用（StoreToken 锁内过期清理循环——deadline 恒 max 恒空转，行为零变化）+取地址锚（kz15_um_erase） | [S] 0x38e28/0x3a754 遍历清理面 |
| 9 | 0x38538 | 96 | unique_ptr<__hash_node<__hash_value_type<string,Entry>,void\*>, __hash_node_destructor<…>>::~unique_ptr() | 随 erase 链（__node_holder）+显式实例化发射 | [S] mangling 对拍 |
| 10 | 0x3badc | 412 | unique_ptr<AxCaptureSnapshotData, default_delete<…>>::reset[nn200100](AxCaptureSnapshotData\*) | CaptureAppWorker::snapshot_ 值改 unique_ptr（官方 ptr@+0xc0 形态；Execute=reset(new …) 真实调用站，官方六 reset 站族 0xb584/0xb6f4/0xb720/0xb768/0x2f6d4/0x2f8e4 之 Execute 同位）+取地址 odr-use 锚（kz15_up_reset——reset 非模板成员不可显式实例化） | [S] 调用位+类布局注 |
| 11 | 0x6ff88 | 12 | vector<GhostWindowOwner>::__throw_length_error[nn200100]() | GhostVisibilityProbe::Result 改名 GhostWindowOwner（官方类型名，[S] 0x6ff88 同族发射证据）+真实 push_back 使用+显式实例化 | [S] 块_1 0x6f9d0 双存 |
| 12 | 0x31ba8 | 176 | optional<CGWindowCandidate>::operator=[nn200100]<const T&, void>(const T&) | **豁免登记（工具链天花板）**：CommandLineTools SDK libc++ optional:733-738 声明形 `template<class _Up=value_type, enable_if_t<…,int>=0>`（第二参非类型 int）——任何实例化路径 mangling 恒 `<U,(int)0>`=Li0EE≠官方 vEE；显式实例化单测（未 odr-use 被编译器弃置）与自然使用单测（noinline 包装内全内联零独立符号）双证（本批 /tmp/batch15-kuaizhao15/optest\*.mm）。唯一收敛路径=换 Xcode 26.2 SDK libc++ 头——全批基线钉扎 CommandLineTools，禁扰动 | [S] SDK 头直读+双单测 |
| 13 | 0x6ff18 | 100 | __split_buffer<GhostProbeEntry, allocator<GhostProbeEntry>&>::~__split_buffer() | **豁免登记（工具链天花板）**：dtor 本体 _LIBCPP_HIDE_FROM_ABI（libc++ __split_buffer:112 实证）——显式实例化/noinline 直调锚/push_back(GhostProbeEntry&&) 地址 odr-use+显式实例化四路实测皆内联弃置（push_back 虽可外联但 slow path 内 dtor 仍内联；且官方无独立 push_back t——发射它=净增 ours-extra，试后同撤）。单 TU vs 官方多 TU 弱符号外联+ld 去重模型的结构性残差（muban-batch13 块头注同源） | [S] 头直读+四路实测 |

净账：**11 枚清零 + 2 枚豁免登记（176B+100B）**。桶账 13 枚/8,804B → 施工满配
11 枚/8,528B + 豁免 2 枚/276B。

## 二、注册表换形（深水域数据类重建）

g_axh（vector<AXUIElementRef> append-only）→ 官方形三件套：
- `unordered_map<string, Entry> g_axRefMap`（[S] 桶@0xbc008）+`mutex g_axRefLock`
  （[S] 0xbbb80）+`uint64_t g_axRefCounter`（[S] 0xbbe90）。
- Entry 布局（[S] hash 节点 value@node+0x28）：element(+0x00，0x3a748 CFRelease 位)
  /pid(+0x08，0x3a730 匹配位)/deadline(+0x10，0x3a73c 匹配位)。
- StoreToken：锁内过期清理（pid 匹配且 deadline<now → CFRelease+erase——find/erase
  真实可达）+计数器自增+CFRetain+emplace。Entry.deadline 填 time_point::max →
  清理恒空转，**append-only 跨轮保活行为面零变化**（[E] 二连调实测维持，axh-N 序列
  与官方计数器一比一不变）。
- AxhRef/AxhResolve scaffolding 退役（ours-extra -2）；BuildElement 注册点改经
  StoreToken（hit 本地 Copy +1 释放、表内持有，引用总数不变）。

## 三、度量（nmdiff15.mjs v2 冻结口径，双侧 nm 实测，滤 block_invoke/.cold）

| 面 | 批前（2026-11-22 实测） | 批后（实测） | Δ |
|----|----------------------|------------|---|
| official-only | 220 枚/69,756B | 209 枚/61,228B | **-11 枚/-8,528B** |
| ours-extra | 254 枚/74,512B | 246 枚/67,896B | **-8 枚/-6,616B** |

- 本域 13 枚 after 状态：仅 #12/#13 两枚仍在 official-only（豁免登记）。
- ours-extra 逐符号 diff（baseline vs after）：消失 8（GhostOwnerAtPointInSnapshot
  异名/SlWindowAcceptsLeftMouseDown 融合层/旧签名 CollectRelatedSurfaceSnapshots/
  AxhRef/AxhResolve/vector<GhostVisibilityProbe::Result> dtor/vector<const
  __AXUIElement\*> dtor+push_back），**新增 0**——异名配对（#3）双向消失 ✓。
- 节区差口径=仅 official>ours 正向差求和（nmdiff15 v2 内建），未另计。

## 四、演练记录（沙箱 /tmp/batch15-kuaizhao15，全项实测）

1. cp -R 仓库 reverse → 沙箱；cp node-addon-api；cp nmdiff15.mjs（v2 冻结，禁改）。
2. apply（28 ops，行号切片+首末行锚）→ python3 generate-mac-rebuilt.py →
   **136 exports**（136 implemented/0 placeholders）。
3. node-gyp configure + make Release/ax_native_mac_rebuilt.node（0 error；
   产物 967,416B）。
4. nm 双侧（nmdiff15 v2）：见 §三。
5. **探针净新增差异 0**：probe-matrix-v2.mjs 双跑（Finder pid 650，119 键）——
   本批产物 vs 官方 3 键差（G2 elements 1v10/G2-captureApp/G4-ghostInit），
   本批产物 vs **第八十四轮基线产物 diff=0**——三差异均为基线既有（环境态/登记
   面），非本批引入。未真实注入/未触剪贴板/未真实画窗截屏。
6. 幂等：二次应用退 3、文件逐字节不变（sha 2a58a768…）；--check 已应用退 0。
7. 交付物脚本在 pristine 副本全生命周期：--check 28/28（退 0）→ apply（退 0，
   与沙箱已应用生成器 **cmp 逐字节一致**）→ 临时目录 generate → 产物 .mm 与沙箱
   **cmp 逐字节一致**（GENERATED-MM-IDENTICAL）。
8. 写 repo 前锚重验：交付物 --check 对 repo 工作区生成器 28/28 全命中（退 0）。

## 五、28 ops 清单（kuaizhao15-batch15.py OPS_META）

A-registry（注册表三件套+Entry+StoreToken 换形）/A2-ResolveRef（+RetainedAxElement）/
B-optional-note（#12 终裁登记）/C1-sig+C2-bridge+C3-call（#1 签名三处）/
D-menubar-body+D2-fn（#2 提取+新函数）/E-execute+E2-onok+E3-member（#10 unique_ptr）/
F-readelement+F2..F5（#4 调用点×5）/G-note+G2-body+G3-callsite1（#3 改名+体+调用点）/
H-struct+H2-block1+H3-block2（#11 GhostWindowOwner）/I-resolvekey+I2-gfr+I3-focusrect
（#5 新建+消费面×2）/J-buildelement+J2-note（注册点+注释）/K-block（KZ15 显式
实例化+取地址锚发射块）。

## 六、移交登记

- #12/#13 两枚豁免待工具链条件变化（Xcode SDK libc++ 头版本对齐）后回收；
  若全批换 SDK 需整域重测基线（禁单域自行切换）。
- optional<CGWindowCandidate>::operator= 真实使用（cgCandidate lvalue 赋值）已在位
  （kuaizhao-batch14 落地），豁免仅针对 mangling 形不可达。
- G4/ghostInit、G2 elements 计数 vs 官方的基线既有探针差非本域引入，未处置
  （归全局 parity 台账既有登记面）。
- ours-extra 侧 vector<const __AXUIElement\*> dtor/push_back 随 #1 签名换形自然
  回落；AxCaptureSnapshotData D1（360B）等 std-template 残余 ours-extra 未新增
  未处置（豁免清单维持面）。

## 七、坐标与安全

- 沙箱=/tmp/batch15-kuaizhao15（repo reverse 副本）；node=volta 24.14.0 绝对路径
  直跑；node-gyp=repo node_modules；构建 0 error；官方基准只读未动；我方产物
  ax_native_mac.node（965,928B/sha 89a91557 第八十四轮钉扎）未动——本批产物为
  沙箱 ax_native_mac_rebuilt.node，repo 升轮归整合员。
- 安全铁律遵守：未真实注入、未触用户剪贴板、未真实画窗/截屏（探针=只读 AX/CG
  查询面，既有验收基建）。
