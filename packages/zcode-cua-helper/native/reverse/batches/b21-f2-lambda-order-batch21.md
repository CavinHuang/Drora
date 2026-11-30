# 多TU施工2·F2·lambda 编号域·14 枚预降级维持+升裁材料（批次 21，2026-11-23）——b21-f2-lambda-order-batch21.md

任务面=multitu④ lambda 编号域：OpenApplicationInBackgroundAsync block-literal
双子族编号差（官方 `$_17/$_18` vs 我方 `$_11/$_12`，差=−6）——台账行 77-90
（multitu-form 桶，14 枚 official-only；extra 侧对应 14 枚 `$_11/$_12` 族+2 枚
inline-cost-model 门登记项）。处置=**预降级维持（本批无源差分）+升裁证据包**
（沙箱 /tmp/batch21-f2/evidence/）。repo 仅交付本批两文件；生成器/binding.gyp/
产物（6c09058e…，1,037,704B，第九十轮）本会话零写——交付物外零触碰。

度量=canon v2.1 冻结件 nmdiff19.mjs（9,539B，/tmp/batch21-f1 面内拷贝）；
「清零」断言=双侧 raw mangled 名 join 实测；尺寸=addr-gap 口径（macOS nm
无 -S，冻结口径沿用）。

## 一、域界定与逐枚表（14 枚，台账行 77-90）

宿主=`(anonymous namespace)::OpenApplicationInBackgroundAsync(Napi::CallbackInfo
const&)` 内 block-literal 双 λ（alloc 失败面单参重载→CallbackWrapper 直构
`$_17` 族；成功面双参重载→`NonBlockingCall<BackgroundApplicationOpenResult,
$_18>` wrapper 族）。**七件套**=D1/D0/__clone/__clone(void*)/destroy/
destroy_deallocate/cl（cl×2=两族各一枚）。

| # | 件 | 官方（地址/B） | 我方（地址/B） | 断言 |
|---|---|---|---|---|
| 1 | D1 | 0x41b58/4 | 0x381b8/4 | mangled 同构（4$_17↔4$_11）✅ |
| 2 | D0 | 0x41b5c/4 | 0x381bc/4 | ✅ |
| 3 | __clone | 0x41b60/52 | 0x381c0/52 | ✅ |
| 4 | __clone(void*) | 0x41b94/24 | 0x381f4/24 | ✅ |
| 5 | destroy | 0x41bac/4 | 0x3820c/4 | ✅ |
| 6 | destroy_deallocate | 0x41bb0/4 | 0x38210/4 | ✅ |
| 7 | cl（族A） | 0x41bb4/268 | 0x38214/160 | 名同构✅；体尺寸差=形态面（见注②） |
| 8 | D1 | 0x41cc0/4 | 0x382b4/4 | mangled 同构（4$_18↔4$_12）✅ |
| 9 | D0 | 0x41cc4/4 | 0x382b8/4 | ✅ |
| 10 | __clone | 0x41cc8/56 | 0x382bc/56 | ✅ |
| 11 | __clone(void*) | 0x41d00/24 | 0x382f4/24 | ✅ |
| 12 | destroy | 0x41d18/4 | 0x3830c/4 | ✅ |
| 13 | destroy_deallocate | 0x41d1c/4 | 0x38310/4 | ✅ |
| 14 | cl（族B） | 0x41d20/548 | 0x38314/484 | 名同构✅；体尺寸差=形态面（见注②） |

- 注①：**七件套 mangled 同构断言 16/16 PASS**（14 枚 t/T+vtable 2 枚附验
  `__ZTVNSt3__1…4$_17…`@官方/`…4$_11…`@我方：闭包号 token 逐字节替换后双侧
  raw 名完全相等；七件套.py 实测，官方 8+8/我方 8+8，件套键集合一致）。
- 注②：cl 两枚体尺寸差（−108B/−64B，addr-gap 口径，两侧邻接符号实读无插隔）
  =multitu-form 既登形态面（TU 级内联着色差），非本编号域断言面（本域=名
  join）；值面等价由 batch18-f1 E2E 定谳（41 用例 SAME=26 同判）。
- extra 侧同域行：`$_11` 族 14 枚（0x381b8-0x38314）+域内伴生 2 枚门登记项
  （`Function::New<$_0>`@0x379c0/252B、`TSF::New<String,$_1>`@0x37abc/368B，
  inline-cost-model 桶台账行 72-73 同判族——非编号域，不动）。
- 基线 canon（本会话实测，repo 产物 6c09058e）：official-only **140 枚/63,200B**、
  ours-extra **288 枚/90,672B**（台账附记 18 的 165/66,360B 系 15ec080d 终态
  产物口径，产物代次不同；本批按现行产物实测誊写）。

## 二、编号机理定谳（[T] 沙箱钉位实验，/tmp/batch21-f2）

1. **E1（+1 事件→号+1）**：ax_macos.mm OpenApp 定义前插 1 枚 λ 模板实参
   mangling 事件（`std::function<int(int)> f = [x](int y){…}`，used+noinline
   函数承载）→ 双号 `$_11/$_12`→`$_12/$_13`（make 重建 nm 实测）。
2. **E2（+6 事件→官方号）**：同形 6 枚（B21F2Pad0..5）→ **`$_17/$_18` 与官方
   raw mangled 名逐字节同**（join 16/16，双侧集合相等=true）——差额定谳=6 枚
   计数事件，无余数。
3. **E3r（普通 λ 不占号）**：CaptureAppAsync（含发射 λ `$_0`@0x35454）整函数
   自 OpenApp 前搬至其后→OpenApp 号不动（`$_11/$_12` 不变）、宿主自身 `$_0`
   不变——**无「重排免垫」钉位通道**；函数域 λ 编号与 TU 级 block-λ 计数器
   分立（E3r+五宿主守卫双证）。
4. **计数事件界定**：λ 闭包类型名以**模板实参**进入 mangling 的事件（E1 载体
   即 Function::New<$_0>/TSF::New<$_1> 同族机制；发射与否无关——E1 垫块
   std::function ctor/__func 族全被内联消隐仍占号）。
5. **−6 源头**：批次 19/21 多 TU 迁移波——官方 ax_macos TU 内 OpenApp 前 6 枚
   计数事件随域迁出我方他 TU（bg/weme/pip 域+组成分歧面，duotu md §一登记；
   宿主面实测：ax_macos 区官方独有 λ 宿主=RunAccessibilityProbe（我方落 weme
   尾区 0x7a4bc），bg 区 QueueBackgroundInput/SkyLight、pip 区
   CopyPipVisibleScreenSnapshot 双侧各归位，ghost 区我方多 6 枚 sort-族 λ 事件
   ——逐事件精确归因受官方源不可得限制，以 E2 定谳的「6 枚」总量为准）。

## 三、钉位成本与维持裁定

| 面 | 实测（E2 沙箱） |
|---|---|
| 假符号 | 每事件 ≥1 枚假 t（`__ZN12_GLOBAL__N_19B21F2PadNEi`）；6 事件=6 枚假面（ctor/__func 族内联消隐，t/T 净增=6） |
| canon 计数 | official-only 140→**126**（−14 全 join）；ours-extra 288→**280**（−14 join+6 假垫=净−8） |
| 纪律 | **禁垫假块**（byref-batch16 终裁维持）：6 枚 B21F2PadN 无官方对应物=保真面否决——计数改善不豁免垫块禁令 |
| 裁定 | **预降级维持**（编号差 −6 登记，随多 TU 链接形收敛批 batch22+ 组成面对齐自然收敛；单域垫块钉位不合规） |

## 四、五宿主守卫（实验前后 $_ 集 before=after）

五宿主（ax_macos TU 内已配对 λ 宿主，前 3 后 2 布点+双λ族哨兵）：
QueueTypeTextToPid(9)/QueuePressKeyToPid(9)/PeerCodeSigningSummary(1)/
ActivateAppFrameSurface(4)/QueueHoldKeyToPid(18，`$_0`+`$_1` 双族；其 2 枚
C1 门登记项为台账行 72-73 既判基线差，非实验引入)。**before=after PASS×2**
（E2 首次+二次施加，41 syms 逐名同；配对性：4 宿主双侧 0/0 全同，QHK 族
0/0+既判门 2 枚）。

## 五、演练记录（沙箱 /tmp/batch21-f2/sbx，构建口径同 F1）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线生成门 | `python3 generate-mac-rebuilt.py --verify` | 7 文件逐字节 OK/136 exports |
| 基线构建 | node-gyp configure+build（node 24.14.0）；win 目标 mac 宿主 SDK 路径断=已知族，`make -C build ax_native_mac_rebuilt` rc=0 | 0 error；1,037,720B |
| 基线等价 | nm t/T 名集 vs repo 产物 | **1,330 枚逐名同**（diff=0）；`$_11/$_12` |
| E2 构建 | 6 垫块补丁（evidence/e2-experiment-patch.txt，锚唯一命中） | 0 error；`$_17/$_18`；**exports=136** |
| 探针严格态 | `node probe-matrix-v2.mjs <base|e2>.node <out>.json 650`（Finder 650 活靶）×4 跑+`dcells.mjs` 格差 | **D(new-A,base-A)=0 格（119 总格）、D(new-B,base-B)=0 格**；自噪 base/base、new/new 均 0 格 |
| 二次应用一致 | 净基线重施加 E2→重建→复测 | 号=`$_17/$_18`；canon **126/62,196B+280/89,912B 两次逐值同**；五宿主集 after2==after==before；**证人脚本 repo 现场 7/7 锚、--check rc=0、二次执行 rc=0 同文、篡改锚 rc=2 检出** |
| 回基复核 | 恢复基线源→重建 | 0 error；`$_11/$_12`；t/T==repo 1,330；--verify 7 文件门 OK |

（探针六跑取四=base/new×A/B；off 对照两跑未取——本批域=零行为改变预期的
纯编号/形态面，D(new,base) 双向对即足；官方 off 面差异集沿 arc-weme 批
G2 元素计数等 3 格基线先在差集，非本批引入。）

## 六、交付与升裁移交

1. **本批两文件**：`batches/b21-f2-lambda-order-batch21.py`（证人锚 7 枚
   [F2W1-W7]+--check；无源差分，apply 不写入——batch18-f3 先例）+本 md。
   repo 现场 `python3 batches/b21-f2-lambda-order-batch21.py
   generate-mac-rebuilt.py --check`=rc 0（7/7，本会话实测）。
2. **[升裁]** 钉位（+6 垫块）技术可达（E2 join 16/16+D=0 双向+136+二次应用
   一致全过）但违禁垫假块终裁——若终裁翻案（接受 6 假面换取 14 join+计数净
   −22），施用材料=evidence/e2-experiment-patch.txt（沙箱演练件，需转生成器
   OPS 形态另批施工）；维持则编号差随 batch22+ 多 TU 链接形收敛批组成面
   （RunAccessibilityProbe 等回归官方 TU 归属）自然收敛，届时本域重测。
3. **[整合员]** 产物/canon 零变化（无源差分批）；台账行 77-90 维持 multitu-form
   桶原样，处置注记=预降级维持（b21-f2 证据包引用）。

## 七、证据包清单（/tmp/batch21-f2/evidence/，README.md 同目录）

nm 双侧闭包号全集（official/ours-lambda-all.txt 98/107 行+demangle 面）；
hostmap/tubucket/events.py 宿主作用域+TU 分桶+模板实参 λ 事件清单；
seven-piece.py 同构断言；baseline/e2/e2r canon 清单；five-hosts×4 快照；
probe×4 json+err；e2-experiment-patch.txt；ax_macos-baseline.mm（回基快照）；
experiment-log.md（命令+输出誊真）。
