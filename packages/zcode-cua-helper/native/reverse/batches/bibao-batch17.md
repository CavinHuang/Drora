# λ 闭包形参+握手域台账（批次 17，2026-11-22）——bibao-batch17

任务面=批次16 盘点 B 面逐枚清单 9 枚：λ 闭包形参 7 枚/4,216B（宿主函数形参表级
重排）+prepareSynthetic 握手 2 枚/168B。**终局：6 枚 λ 施工收敛（→0 双侧
mangled 名 join 实测）+3 枚豁免登记（TSF CallJS λ=依赖版本面；握手 2 枚=c101/c104
canon 回声复合门）。official-only 179→173（−6），ours-extra 230→229（净 −1）。**

施工域=沙箱 /tmp/batch17-bibao（repo 生成器/binding.gyp/产物零触碰；本会话对 repo
仅只读+最终两交付物写入）。

## 一、机制定谳（破门路径）

### 1.1 官方 λ 形态=「宿主内直接调用、编译器不内联」

9 枚官方锚（nm 双侧+otool -tV 本会话实录）全部有**宿主内直接 bl 调用点**且 λ
operator() 独立发射为 t 符号（调用点清单见 §二逐枚表）。官方源码=λ 定义后多
调用点直调、体积超内联阈（384-1112B）不内联。本仓单 TU -O3 全内联=零发射——
**noinline-λ 机制**（`auto L = [](args) __attribute__((noinline)) {...}`；
buhuo-batch15 已验证探针 /tmp/batch15-buhuo/flagtest/lam.mm，本会话 nm 复核
`__ZZL4HostiENK3$_0clEi` 在位）=官方不内联形态的等价面。**内联性不影响语义
（行为零改变）**；值域/值面分歧（官方 λ 体内含而本仓保持既有行为）逐枚 [E]
登记（§二），不引入不可验证的行为变化（安全铁律下 PipStart 上限门/CopyPip
坐标翻转/CopyRequested 去重门均不可无画窗验证）。

### 1.2 λ 编号机制（本会话探针定谳，/tmp/batch17-bibao/probe/n6/n7.mm）

- **函数体直系 λ**：编号=函数内序（n1 探针：两函数各 `$_0`）；
- **block 字面量内的 λ**：编号=**TU 级跨函数计数**（n6：F1 两 λ 后 F2 block 内
  λ=`$_2`；n7 前置再加 1 λ → `$_3`）——此机制解释 buhuo15 台账「$_17/$_18 需
  宿主前置 λ 计数重排」的位移面；
- 完全内联消隐的 λ 是否占函数级号取决于其使用点位置（实验矩阵：占位 λ 用于
  种子 guard 前=占号推 seedAttr 至 #1；用于 BFS 循环=不占号）——CopyRequested
  施工取「always_inline seedAttr（消隐）+withinDeadline 种子 guard（占 #0）+
  enqueue（落 #2=官方）」终态组合，实测唯一同时满足 join+消隐双目标。

### 1.3 形参表级对齐（mangled 逐位）

λ mangled 名不含捕获布局（仅形参表）——施工自由度=形参类型/序/宿主名/λ 序号。
**形参类型实测坑**：`unsigned long`(m) ≠ 官方 `unsigned long long`(y)（首版
构建 nm 显示 `clEbPKcm` 偏差 1 枚，修形参后 `clEbPKcy` join）。

## 二、逐枚甄别表（9 枚）

### 2.1 施工 6 枚（→0=双侧完整 mangled 名 join 实测，join 断言输出 6/6）

| # | 官方锚（名/地址/字节） | 调用点（官方实录） | 我方施工 | 状态 |
|---|---|---|---|---|
| 1 | PipStart `$_0clEmiPi` 0x856bc/1112B | 0x85554 (1,1920,&w)/0x8556c (2,1080,&h) | readDim λ `[&info](unsigned long,int,int*)→bool` noinline；形参表对齐；**官方 λ 内 0≤v≤上限 整数门不引入**（本仓宽松 Int32Value 既有行为，[E] 登记）；恒 true=宿主无早退（行为零改变） | ✅收敛 |
| 2 | PasteboardBeginProvidedPaste `$_1clEbPKcy` 0x4f2a0/848B | 0x230e0 (false,"unsupported_format",0)/0x23364 (false,"pasteboard_write_failed",0)/0x238e0 (true,nullptr,token)/0x239ec (false,"pasteboard_write_failed",0) | makeResult λ `[&info](bool,const char*,unsigned long long)→Napi::Value` noinline（键序 ok,error,token；error 三元 String/Null=官方 0x4f334-0x4f488 实录）；λ 序=writeBlock(`$_0` RunOnMainThreadSync 载体，前置具名定义保号)→makeResult(`$_1`)；状态变量前置声明（λ 引用捕获名字可见=官方源码形）；token 计数器自增时点/失败路径不烧号/键序逐点保持 | ✅收敛 |
| 3 | ProjectFrameContentForTest `$_0clE6CGRect` 0x44388/652B | 0x16188 crop/0x161b0 pointer（HFA d0-d3 传 CGRect） | rectToJs λ `[&env](CGRect)→Napi::Array` noinline 透传 BoundsToJs（同语义 CGRect→Array[4]；官方=napi_create_array_with_length(4) 实录）；**BoundsToJs 补 noinline**（§四.2 反向枚修复） | ✅收敛 |
| 4 | PeerCodeSigningSummary `$_0clEPK10__CFStringPKc` 0x2da0/420B | 0x2b4c (kSecCodeInfoTeamIdentifier,"teamIdentifier")/0x2b68 (kSecCodeInfoIdentifier,"identifier") | readKey λ `[&sigInfo,&o,&env](CFStringRef,const char*)` noinline（体=原 kEntries 循环体逐字；两调用序=原循环序） | ✅收敛 |
| 5 | CopyPipVisibleScreenSnapshot `$_0clES1_` 0x8fbe4/404B | 0x76d24（入参 screen 本体）/0x76dac（枚举项，==入参跳过） | collect λ `[&out](NSScreen*)` noinline（nil 门+count>31 门=官方 0x8fc20；**官方 deviceDescription/CGDisplayBounds/frame 双读+CG 坐标翻转写不引入**——本仓裸 visibleFrame 直存既有值面，[E] 登记）；单调用点承载循环（枚举序=旧序不变） | ✅收敛 |
| 6 | CopyRequestedSurfaceById `$_2clEPKvm` 0x37ad8/384B | 0x31d30 种子/0x31d7c+0x31e3c AXWindows 逐项/0x31f9c 子项 depth+1 | enqueue λ `[&queue](const void*,unsigned long)` noinline 透传 AxEnqueueSurfaceCandidate（**官方 λ 内 GetPid≥1 门+CFEqual 去重不引入**，[E] 登记）；λ 序=seedAttr(#0 always_inline 消隐)+withinDeadline(#1 占号：种子 guard 谓词，trivial 内联不发射)+enqueue(#2)；调用点 3 处（AXWindows 逐项/子项 depth+1/BFS 内 deadline 谓词） | ✅收敛 |

### 2.2 豁免 3 枚（升级先例登记，零施工）

| # | 官方锚 | 豁免类型 | 证据链 |
|---|---|---|---|
| 7 | TSF CallJS `ENKUlvE_clEv` 0x417e8/396B | **依赖版本面豁免** | [S] 官方 CallJS@0x417a4（T）体内栈上 3 指针 λ 直调（0x417c0-0x417d8：stp cap0/cap1/cap2+bl operator()）；官方 λ 体=CFDictionary 族回调包装+napi_call_function。[S] 本仓 node-addon-api **7.1.1**（沙箱 node_modules 实读 napi-inl.h:6106-6119）：CallJS=`details::WrapVoidCallback([&](){...})()`——多一层异常包装模板且 λ 被内联。λ 在库头文件函数体内：源级无 noinline 钩子（lambda 属性只能写在其定义处）、同 TU 重定义=编译错、库文件不在本域施工面。解锁=更换 node-addon-api 版本（影响全 napi 符号面，方案师权限） | 
| 8 | destroy helper `ea8_32s72c101_…Z54-[ZcPipController prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE` 0x78504/72B | **canon 回声复合门豁免**（buhuo15 台账④行 20 续审） | [S] 官方 helper 体：objc_release([x0+0x20])+shared_ptr @0x48/0x50 释放序（0x78558-0x785a8）。三重门：①`ea8_` a 旗（dengdai16 ARC TU 模式可破）；②`s/o` 持有编码（随 ①）；③**c101/c104=ZTS 串长回声（Z54-[Zc…→Z57-[Drora…，+3）——canon v2 冻结口径不归一 c<N>（nmdiff15.mjs:48-55 实读；bianma16 §三 c<N>=strlen+1 定谳）**。类回改 Zc\*=bianma16 §五.2 禁令；canon v3=方案师权限。③恒差 → 即使 ①②施工 canon 名仍不等 →「→0」不可达、施工无净收益——整对豁免（先例=bianma16 ⑥ c108/c111 移交+jiaodian15 #14 abi-tag）。W7 证人锚=载体 `make_shared<HandshakeResult>` 在位恒验 |
| 9 | copy helper 同族 0x7854c/96B | 同上（成对） | [S] 官方 copy 体：objc_retain([x1+0x20])+shared_ptr 原拷+ldadd `.long 0xf8290108`（0x78518-0x78548，与 dengdai16 §三 #7 同构）。本仓载体 :14902-14934（e8_32o72c104，捕获布局 32/72 同位 parity=buhuo15 已登记） |

## 三、演练记录（全链路实测，沙箱 /tmp/batch17-bibao）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线复测 | node nmdiff15-local.mjs（冻结件 cp，仅输出路径重定向=shuangcan16 先例；canon 逻辑 diff 空）官方 vs repo 产物 ax_native_mac.node（sha ff431554…=第八十六轮） | official-only **179 枚/48,908B**、ours-extra **230 枚/62,848B**（与任务书基线一致） |
| 应用后生成 | python3 generate-mac-rebuilt.py | **136 exports/136 implemented/0 placeholders** 自报（双输出：主 .mm 1,186,478B+ARC TU） |
| 应用后构建 | node-gyp configure → make Release/ax_native_mac_rebuilt.node | 0 error（24 条既有样式 warning）；957,160B |
| 导出验收 | node -e require | **136** |
| 终态度量 | nmdiff15 同口径 | official-only **173 枚/45,088B（−6 精确，无新增）**、ours-extra **229 枚/62,284B（净 −1）** |
| 「→0」双侧断言 | 双侧 nm -p 完整 mangled 名 join（node 脚本，非 demangle 归一） | **6/6 off=1 our=1**（§2.1 表） |
| missing 集合差分 | canon 名级 diff（基线 vs 终态） | **恰删 6 行=本批目标**，ADDED=空（BoundsToJs 反向枚修复后） |
| extra 集合差分 | 同上 | 删 8 名（seedAttr $_0 消隐 1+OpenApp $_14 族 7）+增 7 名（OpenApp $_16 族=§四.3 连锁位移）；**净 −1** |
| 行为探针（只读面） | node require：peerCodeSigningSummary(31B 垃圾)=null（0x2a44 32B 门 [E]）；pipStart("junk")/pipStart(0)/pipStart(1,640,480)=false（legacy [E] 无 TypeError；node 宿主无泵不真实启动面板） | 全符既有行为（未真实注入/未碰剪贴板/未画窗） |
| 批次脚本语义 | fresh copy --check(0)→apply(0)→cmp 沙箱终态→applied --check(0)→reapply(3) | 全过；**apply 后与沙箱施工态生成器 BYTE-IDENTICAL**（14/14 ops） |

## 四、副作用面登记（实测）

1. **seedAttr λ 消隐（extra −1）**：CopyRequestedSurfaceById 宿主种子 λ
   （`$_0clEPK10__CFString`，564B，基线 ours-extra）加 `always_inline`——对齐
   官方（官方 λ#0 内联消隐，nm 双侧实证）。消隐后 enqueue 方能落 `$_2`（§一.2
   编号矩阵）。
2. **BoundsToJs 补 noinline（防反向枚）**：rectToJs λ 成为唯一显式调用点后
   -O3 将 BoundsToJs（官方 0x55660 在位、基线 join）内联进 λ 体致其消隐
   （首轮回测 official-only 仅 −5 的根因，missing ADDED 实测捕获）——补
   `__attribute__((noinline))` 后恢复发射，纯编译形态行为零改变。
3. **OpenApp block-literal 族连带位移（7 枚，族内改名）**：`OpenApplication
   BackgroundAsync…'block-literal'::$_14` 族 7 枚（基线 extra）→`$_16`。
   机制=block 内 λ 编号 TU 级计数（§一.2 探针定谳）：collect/enqueue 两枚新
   mangling λ 落 OpenApp 宿主（TU 位 5693）之前。该族=buhuo15 台账行 28-66
   整族移交面（官方 `$_17/$_18`，双差异=序号+NonBlockingCall 模板实参形），
   本批位移不改变其 extra 归属（7→7），向官方 $_17 靠近 2 步；**不越界施工**
   （模板实参形改造属该族续批任务书）。本批不满足「净差 0 新增」的字面口径
   ——以族内改名（同结构面、台账已移交）如实登记，交整合员裁定。
4. 产物尺寸 955,320B→957,160B（+1,840B=6 λ 外联+register save 面）——整合员
   重钉第八十七轮 sha。

## 五、关键取证（[S]/[I]/[T]/[E]）

1. [S] 9 枚官方锚 nm+调用点 otool -tV 全录（off-tv.txt 本会话 151,131 行）；
   λ 体逐段解构：PipStart readDim（`str wzr,[x3]` 清零+napi_typeof 双检+
   frintm 整数门+ucvtf 上限比较 0x85a58-0x85a84）、Pasteboard makeResult
   （napi_create_object+"ok"/"error"/"token" set_named_property 0x4f2d8-0x4f4f4，
   `ucvtf d0,x21`=token→double）、Peer readKey（CFDictionaryGetValue+CFGetTypeID
   门+CFStringGetCString(0x200,UTF8) 0x2dd8-0x2e0c）、CopyPip collect
   （[buf+0x400]>0x1f 门+NSScreenNumber→CGDisplayBounds+frame/visibleFrame 双读
   +翻转代数 0x8fc98-0x8fcac+count++ 写回）、CopyRequested enqueue
   （GetPid≥1 门+CFEqual 去重遍历 0x37b28-0x37b70）。
2. [T] noinline-λ 机制（lam.mm 探针复核）；λ 编号三机制（n1/n6/n7 探针）；
   编号组合矩阵四轮构建实验（within/past/canDequeue/always_inline）。
3. [T] 形参类型 m/y 差：首版 `clEbPKcm` 偏差（extra +1）→形参改 unsigned long
   long → `clEbPKcy` join。
4. [I] 值域/值面分歧三处（PipStart 上限门/CopyPip 翻转写/CopyRequested 去重
   门）：官方 λ 体内含、本仓保持既有行为（行为零改变纪律+不可验证面），载体
   注释+本表双登记，移交后续值域批。
5. [S] 握手 2 枚 c 门量化：`NSt3__110shared_ptrIZ54-[ZcPipController
   prepareSyntheticPointerDownAtPoint:]E15HandshakeResultEE`=100 字符（c101）
   vs Z57-[Drora…] =103（c104）——Zc→Drora +3 回声（bianma16 §三同律）。
6. [T] 演练五连（apply/byte-cmp/reapply/check×2）+行为探针（§三）。

## 六、锚清单（bibao-batch17.py，14 ops+7 witnesses，--check 全命中实测）

BB17-1 CopyPipVisible collect λ / BB17-2 seedAttr always_inline / BB17-3
withinDeadline+enqueue 双 λ / BB17-4 种子 guard 调用点 / BB17-5 BFS deadline
谓词点 / BB17-6 子项入队点 / BB17-7 Pasteboard λ 头（fmt 三元+变量前置+
writeBlock+makeResult）/ BB17-8 Pasteboard 构建段改写 / BB17-9 RunOnMainSync
(writeBlock)+三 makeResult 调用点 / BB17-10 Peer readKey / BB17-11 PipStart
readDim / BB17-12 BoundsToJs noinline / BB17-13 ProjectFrame rectToJs /
BB17-14 尾部标记。证人锚 W1-W6=六宿主签名恒位、W7=握手块载体
make_shared<HandshakeResult>（豁免前提在位性）。

## 七、移交登记

1. **[整合员]** 应用 `batches/bibao-batch17.py`（14 ops）→ generate →
   node-gyp → make 全链；重钉第八十七轮 sha（957,160B）；预期 official-only
   **173**/45,088B、ours-extra **229**/62,284B。
2. **[整合员裁定]** OpenApp `$_14→$_16` 族 7 枚连带位移（§四.3）：随 buhuo15
   行 28-66 DragAsync/OpenApp 族续批一并重排（该族本需「宿主前置 λ 计数重排+
   模板实参形改造」，届时计数基线=本批后态）。
3. **[后续批]** 值域三分歧（§五.4）+TSF 依赖版本面（§2.2 #7）登记解锁条件；
   握手 2 枚随 canon v3 或 ARC 迁移批 R1 重估（bianma16 §五.1/§五.2）。
4. repo 生成器/binding.gyp/产物本会话零写入（只读；两交付物=唯一写入：
   batches/bibao-batch17.py + 同名 .md）。
