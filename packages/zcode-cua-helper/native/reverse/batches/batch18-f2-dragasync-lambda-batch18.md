# λ 类型参数 __func 族·DragAsync $_0 bool()（批次 18-F2，2026-11-22）——batch18-f2-dragasync-lambda

任务面=收官施工2 F2：DragAsync `$_0` std::function 族 8 枚/712B（std-template
桶，0x4ef30-0x4f1b4；基线 missing.txt:46-53）。**终局=8/8 双侧完整 mangled 名
join 收敛（→0 断言实测）；official-only 173→165（−8/−712B 恰删 8 行、
ADDED=0）；ours-extra 229→230（+1 machine outliner 工件 _OUTLINED_FUNCTION_5
12B——三档抑制候选全败，见 §三；OpenApp block-literal 族 7 枚 $_16→$_17 族内
改名，extra 归属 7→7 不变）。**

施工域=沙箱 /tmp/batch18-f2-dragasync（repo 生成器/绑定/产物零触碰；本会话对
repo 仅只读+两交付物写入；施工前 repo 产物实测=第八十七轮 sha256 5ce546c7…
/957,192B 在位）。

## 一、机制定谳（[S] 官方取证 + [T] 触发实验）

### 1.1 官方族形态（otool -tV 本会话实录，off-tv.txt 151,131 行）

官方 DragAsync 宿主@0x1c598（1,596B+.cold.1）成功路径 0x1cb04-0x1cd2c：

1. `OptionalGhostTargetPid(info,6)`→pid（0x1cb14）/`OptionalGhostTargetWindowId
   (info,7)`→windowId（0x1cb24）；
2. `ResolveMouseButton(str,down,up,drag,button)`（0x1cb40）假→`ResolvedBool
   Promise(env,false)`（0x1cb80）；`FreshAXIsTrusted()`（0x1cb48）假→同；
3. `ParseModifierFlags(第5参)`（0x1cb54）；缺/空串→`CGEventSourceFlagsState(0)
   &0x9e0000`（0x1cbbc-0x1cbc8，[E] 登记不承载，micro-stray 限制 4 域外族）；
4. `_ghost_cursor_enabled()`（0x1cbcc）**采样值捕获**（strb w24→λ+0x50）；
5. 会话槽计数门（[0xbb+0xee8] casal 8 槽上限，>7→promise false，0x1cbd8-
   0x1cc08，[E] 登记不承载——ghost 会话域所有物）；
6. nothrow new 0x108=264B（0x1cc20，__ZnwmRKSt9nothrow_t=micro-stray S6 契约
   站点）失败→promise false（0x1cc58）；
7. λ 栈构（0x1cc30-0x1ccb0）→ **C1 bl**（0x1ccb8，x0=function 目的/x1=λ 源）；
8. `steady_clock::now()+0x77359400ns`（=2s，0x1ccbc-0x1ccd8）→ **InputWorkerC1
   bl**（0x1ccf4，参形 w3=verified=false/w6=slot=0/x5=空 failureProbe/x7=全零
   空 session）。

**λ $_0=函数体直系**（`ZN…DragAsyncERKN4Napi12CallbackInfoEE3$_0` 单层作用域；
DragAsync 函数内唯一 λ→编号 `$_0` 天然成立=bibao17 §一.2:27 函数内序机制）。

### 1.2 C1 捕获集 13 字段/92B 逐位（[S] C1@0x4ef30 反汇编）

| λ 偏移 | 字段 | 证据（C1 体） |
|---|---|---|
| +0x00..0x1f | fx,fy,tx,ty（4×double 值捕） | ldp q0,q1 [x20]→stur [x0+8/0x18] |
| +0x20..0x37 | buttonStr（std::string 值捕，24B） | ldrsb [x20,#0x37] SSO 判+tbnz→短拷 q0+x8/长拷 __init_copy_ctor_external |
| +0x38..0x43 | down,up,dragType（3×CGEventType） | q0,q1 [x20,#0x38]→stp [x21,#0x40] |
| +0x44 | button（CGMouseButton） | 同上段 |
| +0x48 | flags（u64=y 参） | 同上段尾 |
| +0x50 | ghostEnabled（bool，宿主采样） | ldrb w8 [x20,#0x58]→stp w8,wzr [x21,#0x60] |
| +0x54 / +0x58 | ghostPid（i32）/ghostWindowId（u32） | 同上（最后 4B 拷贝=x20+0x58） |

λ 体=clEv@0x4f1b4（68B）薄转发：d0-d3+w1,w2+w3,w4+x5+w6（13 捕获值载出）+
**w7=1 恒定**（pipPrepare=true——与 sync Drag 0x4e4cc 闭包 w7=0 异位为官方
实录）+w8,w9 栈传（i,j）→ `bl PerformGlobalDrag`（形参 dddd+RKstring+
CGEventType×3+CGMouseButton+ybbij，与我方 7870 行既有实现同名同形）。

### 1.3 触发机制（[T]，候选矩阵见 §三）

本仓 -O3 对 `function<bool()>` 转换构造 C1 全内联（基线实测：我方
`functionIFbvEEC1I` 发射 0 枚 vs 官方 3 枚=QHK $_0/$_1+DragAsync $_0——QHK
即 buhuo15 §三.7「C1 内联阈门」，三档捕获集均内联不发射）。**本批 13 捕获/
92B 捕获集（含 string 深拷贝 EH 面）使 C1 体积自然越过内联阈**（168B 级），
单调用点不再内联→C1 外联为族锚；C1 体内 new+vtable 存→`__ZTV…__func…Drag
Async…`（数据面）→`__func` 7 虚族（D1/D0/__clone×2/destroy/destroy_
deallocate/cl）随 vtable 全发射；InputWorker 外联 ctor/Execute 消费 function
（QHK 先例同源）保族不消隐。**无需任何属性钩子**（第八十七轮 noinline-λ 先例
的触发目标在本域为库模板 C1，源级无挂钩点——本批以捕获集体积越阈替代，属
同型「编译形态、行为零改变」杠杆）。

## 二、逐枚甄别表（8 枚全 ✅收敛，双侧完整 mangled 名 join 8/8）

join=双侧 nm -p 原始 mangled 名逐串相等实测（非 demangle 归一）；官方地址/
字节=基线 missing.txt:46-53。

| # | 官方锚（名尾/地址/字节） | 我方发射地址 | 施工承载 | 状态 |
|---|---|---|---|---|
| 1 | `…functionIFbvEEC1IZ…DragAsync…3$_0vEET_` 0x4ef30/168B | 0x6c28c | C1 转换构造（λ lvalue→by-value ctor 参，QHK 0x4c490 形态对位同源） | ✅join |
| 2 | `…__funcI…3$_0…FbvEED1Ev` 0x4efd8/68B | 0x6c334 | vtable 族（D1） | ✅join |
| 3 | `…__funcI…D0Ev` 0x4f01c/68B | 0x6c378 | vtable 族（D0） | ✅join |
| 4 | `…__funcI…7__cloneEv` 0x4f060/148B | 0x6c3bc | vtable 族（无参 clone，新分配+13 字段逐位拷=§1.2 布局） | ✅join |
| 5 | `…__funcI…7__cloneEPNS0_6__baseISA_EE` 0x4f0f4/116B | 0x6c450 | vtable 族（placement clone） | ✅join |
| 6 | `…__funcI…7destroyEv` 0x4f168/20B | 0x6c4c4 | vtable 族（destroy） | ✅join |
| 7 | `…__funcI…18destroy_deallocateEv` 0x4f17c/56B | 0x6c4d8 | vtable 族（destroy_deallocate） | ✅join |
| 8 | `…__funcI…clEv` 0x4f1b4/68B | 0x6c510 | vtable 族（operator()=PerformGlobalDrag 薄转发） | ✅join |

计数域护栏复核：λ 声明于 DragAsync 函数体直系（**未入任何 block 载体**——
bibao17 Pasteboard writeBlock 先例禁令遵守）；与 F1（OpenApp block-literal
域）无 textual 交叠（施工段=生成器 DragAsync 宿主 7961-7964 行单区域）。

## 三、候选触发矩阵（沙箱逐个独立发射，失败先落账）

| 候选 | 构形 | missing | extra | 裁定 |
|---|---|---|---|---|
| **Cand-A（采）** | QHK 形：λ 13 捕获 lvalue 传 InputWorker by-value 参（无属性） | **165（−8 恰）** | 230（+1 outlined+7 改名） | ✅终态 |
| Cand-A2 | A+宿主 `__attribute__((no_outline))` | 165 | 230（_OUTLINED_FUNCTION_5 仍在） | ✗ 冷分裂段不受 no_outline 覆盖 |
| Cand-B | A+宿主 `__attribute__((optnone))`（含访问器双保险形，optnone 隐含 noinline） | 165 | **243（+14）**：λ `$_0C1ERKS4_`/`$_0D1Ev` 拷贝构造/析构+Napi 访问器（CallbackInfo::Env/Length/As×2/Env 转换）+chrono 族+`InputWorker::Promise` -O0 外联泄漏 | ✗ 副作用面不可收 |
| Cand-C | A+InputWorker ctor `__attribute__((noinline))` | 165 | 230（outlined 仍在） | ✗ by-value function 参数构造/析构恒在调用方帧，内联 ctor 非成因 |

（Cand-B 佐证 λ 体发射链：-O0 下 `$_0clEv` 未泄漏（clEv 消费点在 -O3 实例化
域），泄漏面=拷贝构造/析构+Napi/chrono 外联——失败形态如实登记。）

_OUTLINED_FUNCTION_5（12B，虚派发尾 `ldr x9,[x0];ldr x8,[x9,x8];br x8`）：
调用方=DragAsync.cold.1 两枚 std::function 参数临时析构同形段（0x75f7c/
0x75f9c）；基线 _3（12 调用点共享 trampoline）/_4 为同族既有登记面，本批新
增段寄存器分配与 _3 不匹配故开新号。**三档抑制全败→以编译形态工件登记
（extra +1），交整合员裁定**（诚实分界：本批 missing 侧 ADDED=0 达成；extra
侧非零新增 1 枚，非「双 diff 空」口径）。

## 四、演练记录（全链路实测，沙箱 /tmp/batch18-f2-dragasync）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线复测 | 冻结件 cp 仅双输出路径重定向（shuangcan16 先例，diff 仅 2 行路径）；官方 vs repo 产物（sha256 5ce546c7=第八十七轮实测钉扎） | official-only **173/45,088B**、ours-extra **229/62,284B**（与 §6.2 台账逐字同） |
| 应用后生成 | python3 generate-mac-rebuilt.py | **136 exports/136 implemented/0 placeholders** 自报（.mm 1,190,256B+ARC TU） |
| 应用后构建 | node-gyp configure → make（同 node 24.14.0/node-gyp 链） | **0 error/24 既有 warning**；959,288B |
| 导出验收 | node -e require | **136** |
| 终态度量 | nmdiff15 同口径 | official-only **165/44,376B（−8/−712B 精确）**、ours-extra **230/62,296B**；faces std-template 54→46 |
| 「→0」双侧断言 | 双侧 nm -p 完整 mangled 名逐串 join（node 脚本） | **8/8 JOIN**（§二表；`DragAsync $_0` 官方 t 族=8 joined=8） |
| missing 集合差分 | canon 名级 diff（基线 vs 终态） | **恰删 8 行=本批目标，ADDED=空** |
| extra 集合差分 | 同上 | 删 7（OpenApp `$_16` 族）+增 8（`$_17` 族 7+outlined 1）；净 +1 |
| 行为探针（只读面） | node require：dragAsync(1,2,3,4,"x")→**false**；dragAsync("a",2,3,4,"left")→**false**；dragAsync(1,2,3)→同步 TypeError（锁定文案逐字） | 三面全符桩期 [E] 信封（未真实注入/未碰剪贴板/未画窗——有效参路径未探针=真 worker 队列面禁触） |
| 批次脚本语义 | fresh copy --check(0)→apply(0)→**cmp 沙箱施工态生成器 BYTE-IDENTICAL**→applied --check(0)→reapply(3)；截断件 --check=WITNESS-FAIL(2) | 全过 |
| 全链二次复演 | 新鲜 reverse cp→apply→generate→cmp .mm | **MM-OUTPUT-IDENTICAL**（drill2 与沙箱施工态） |
| 构建复现性 | touch .mm 重建 | 959,288B/0 error/24 warning 同值 |

## 五、关键取证（[S]/[I]/[T]/[E] 四级）

1. [S] 官方 8 枚锚 nm+宿主 0x1c598/C1 0x4ef30/clEv 0x4f1b4/__clone 0x4f060
   otool -tV 逐段解构（off-tv.txt 151,131 行本会话产物；§1.1/§1.2 表即录）；
   InputWorkerC1 参形 w3=0/w6=0/空 fn/空串实录（0x1ccec-0x1ccf4）。
2. [S] 我方终态 8 枚发射地址 §二表（nm -p 0x6c28c-0x6c510+宿主 0x3f0dc 不变
   +.cold.1 0x75f3c+vtable s 0x911d0）；raw mangled 名与官方逐字节相等。
3. [T] 候选矩阵四轮构建实验（§三）——C1 内联阈=捕获集体积敏感（QHK 7 捕获
   三档内联 vs 本批 13 捕获/92B 越阈外联，双侧对照定谳）。
4. [T] _OUTLINED_FUNCTION_5 成因链：Cand-C 下调用方帧双 function 参数析构
   仍在（by-value ABI 定谳）+基线 _3=12 调用点共享 trampoline（新段寄存器
   分配不匹配故开新号）。
5. [E] 行为分歧三处登记（§1.1）：modifiers 实况回写面（micro-stray 限制 4
   同族，沿 sync Drag 既有承载）、会话槽计数门（ghost 域所有物）、ghost 采样
   =GhostCursorOverlayEnabledForQueue 同面读 g_ghostEnabled（恒 false 承载=
   sync Drag 注释同律）；另 w7=pipPrepare 恒 1 为官方实录对位（sync=0 异位
   非笔误，注释在源内双登记）。
6. [I] 探针环境 AXIsProcessTrusted/FreshAXIsTrusted 门不可观测面（dragToPid
   0x1f250 同族先例登记）。

## 六、锚清单（batch18-f2-dragasync-lambda-batch18.py，1 op+7 witnesses，
--check 全命中实测）

F2-1 DragAsync λ 宿主重建（296B→3,546B 单区域）。证人锚：W1 DragAsync 宿主
签名/W2 InputWorker ctor 签名（族载体前提）/W3 PerformGlobalDrag 定义（λ 体
消费面）/W4 ResolveMouseButton 定义（门序前提）/W5 OptionalGhostTargetPid
前置声明（捕获面前提）/W6 GhostCursorOverlayEnabledForQueue 声明（采样面）/
W7 HoldKeyGlobalAsync InputWorker 调用点（ctor 多调用方=族发射前提）。

## 七、移交登记（回应 bibao17 §七.2 合并序指示）

1. **[整合员]** 应用 `batches/batch18-f2-dragasync-lambda-batch18.py`（1 op）
   → generate → node-gyp → make 全链；重钉 sha（沙箱演练产物 959,288B/0
   error/24 warning）；预期 official-only **165/44,376B**、ours-extra
   **230/62,296B**（faces std-template 54→46）。
2. **[整合员裁定]** ①OpenApp `$_16→$_17` 族内改名 7 枚（§三）：本批 λ TU 序
   先于 OpenApp 消耗 1 个 TU 级编号——按 bibao17 §七.2「DragAsync/OpenApp 族
   一并重排、届时计数基线=本批后态」执行：合并序 **F1 先并→canon 复测→F2 后
   并→终测**；本批 diff 与 F1 无 textual 交叠（DragAsync 宿主段 vs OpenApp
   段），无需互相 rebase；合并后全链重建计数基线=合并后态。②`_OUTLINED
   _FUNCTION_5`（12B extra +1）：三档抑制全败的编译形态工件，裁定承载或登记。
3. **[后续批]** [E] 三分歧（§五.5）解锁条件登记：modifiers 实况回写=micro-
   stray 限制 4 域族统一裁定；会话槽门=ghost 会话域批；QHK C1 2 枚（0x4c490/
   0x4c538）残差不受本批影响（QHK 宿主未触碰，其族 7+7 双侧在位实测未动）。
4. repo 生成器/binding.gyp/产物本会话零写入（只读；两交付物=唯一写入：
   batches/batch18-f2-dragasync-lambda-batch18.py + 同名 .md；交付前实测
   repo 生成器 --check 1/1+7/7 未应用态、产物 sha256 5ce546c7 在位）。
