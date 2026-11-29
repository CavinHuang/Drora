# buhuo-batch15.md——施工1·捕获重排域台账（批次 15，2026-11-22）

任务面：捕获重排桶 76 枚/9,236B（TSV=adjudicated228.tsv 逐枚裁定+AMEND 回写后）。
施工域=沙箱 /tmp/batch15-buhuo（repo 生成器禁触；本批无 binding.gyp 改动=单目标惯例）。

## 一、演练记录（全链路实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线构建 | repo reverse 沙箱 cp → python3 generate-mac-rebuilt.py → node-gyp configure → make | 136 导出/136 实现，产物 965,896B |
| 基线度量 | node nmdiff15.mjs（v2 冻结口径，滤 block_invoke/.cold） | official-only **220 枚/69,756B**、ours-extra **254 枚/74,512B**（与任务书批前基线一致） |
| 基线探针 | node probe-matrix-v2.mjs ×2（官方/我方，绝对路径） | 双侧 diff=1 格（G4/ghostInitOFF，冻结基线差） |
| 沙箱施工后构建 | 同上链 | 136 导出/136 实现，0 error |
| 终态度量 | nmdiff15 同口径 | official-only **213 枚/68,764B**（-7/-1,992B，无新增）、ours-extra **255 枚/74,436B**（+2 已登记/-1 旧异编码） |
| 终态探针 | probe-matrix-v2 终态 vs 官方 | diff=1 格（同基线格），**净新增差异 0** |
| 批次脚本验证 | fresh copy → --check(0)→apply(0)→cmp 与沙箱生成器**逐字节一致**→applied --check(0)→reapply(3) | 全过；锚缺失路径 exit 2 实测（修复前 ANCHOR-FAIL run） |
| 二次应用逐字节一致 | cmp gen.py 沙箱生成器 | BYTE-IDENTICAL |

## 二、76 枚逐枚定谳

（TSV 行序；✅收敛=nm 双侧按完整 mangled 名连接实测归零；◐=源已对齐官方形态但存在工具链门；✗=不可达（如实登记）；◻=本批未施工（移交））

| # | 域标签 | 尺寸 | 地址 | 状态 | 定谳 |
|---|---|---|---|---|---|
| 1 | B-λ闭包形参重排 | 1112B | 0x856bc | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 2 | B-λ闭包形参重排 | 848B | 0x4f2a0 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 3 | B-λ闭包形参重排 | 652B | 0x44388 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 4 | B-λ类型参数捕获重排 | 548B | 0x41d20 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 5 | B-λ闭包形参重排 | 548B | 0x4207c | ✅收敛 | ①形参列 double→long long（BH09/10/11/12）——clEPKcdPx→clEPKcxPx，值面 (double)(uint64_t)maxV 同域 |
| 6 | B-λ闭包形参重排 | 420B | 0x2da0 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 7 | B-λ闭包形参重排 | 404B | 0x8fbe4 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 8 | B-λ闭包形参重排 | 396B | 0x417e8 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 9 | B-λ闭包形参重排 | 384B | 0x37ad8 | ◻未施工 | ①宿主在位但 λ 未发射/形参列未动——noinline-λ 机制已验证（/tmp/batch15-buhuo/flagtest/lam.mm），移交续批 |
| 10 | B-λ类型参数捕获重排 | 268B | 0x41bb4 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 11 | B-λ闭包形参重排 | 260B | 0x53590 | ✅收敛 | ①SkyLight 装载 λ $_0clEv 独立发射（BH05-08，magic static+noinline λ；首版访问器被内联净 0，noinline 前置声明修复后 net -1 |
| 12 | B-λ类型参数捕获重排 | 168B | 0x4c490 | ◐对齐-门 | ②QHK $_0 捕获集对齐官方 0x4c010-0x4c068 七族值捕（BH01）；C1@0x4c490 独立发射实测三档捕获集均未触发（内联阈门）[T] |
| 13 | B-λ类型参数捕获重排 | 168B | 0x4ef30 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 14 | B-其他 | 164B | 0x406a8 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 15 | B-其他 | 164B | 0x8d3c8 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 16 | B-λ类型参数捕获重排 | 152B | 0x4c538 | ◐对齐-门 | ②QHK $_1 值捕 session 对齐 0x4c0d8（BH02/03）；C1@0x4c538 同上门 |
| 17 | B-λ类型参数捕获重排 | 148B | 0x4f060 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 18 | B-λ类型参数捕获重排 | 116B | 0x4f0f4 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 19 | B-其他 | 112B | 0x4074c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 20 | B-prepareSynthetic 捕获族 | 96B | 0x7854c | ◐对齐-门 | ④copy ea8_32s72c101：我方 e8_32o72c104 布局 parity（32/72 同位）——a 旗+o/s+c101/c104 三重门，台账登记 |
| 21 | B-其他 | 96B | 0x92270 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 22 | B-其他 | 88B | 0x403e4 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 23 | A1-blockhelper同名异编码对(施工收敛) | 80B | 0x416c4 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 24 | A1-blockhelper同名异编码对(施工收敛) | 80B | 0x6fd90 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 25 | B-其他 | 80B | 0x7e434 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 26 | A1-blockhelper同名异编码对(施工收敛) | 80B | 0x92468 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 27 | B-其他 | 76B | 0x4054c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 28 | B-prepareSynthetic 捕获族 | 72B | 0x78504 | ◐对齐-门 | ④destroy 同上 |
| 29 | B-其他 | 72B | 0x92228 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 30 | B-λ类型参数捕获重排 | 68B | 0x4efd8 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 31 | B-λ类型参数捕获重排 | 68B | 0x4f01c | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 32 | B-λ类型参数捕获重排 | 68B | 0x4f1b4 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 33 | B-其他 | 60B | 0x90b10 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 34 | B-λ类型参数捕获重排 | 56B | 0x41cc8 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 35 | B-λ类型参数捕获重排 | 56B | 0x4f17c | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 36 | B-其他 | 52B | 0x4043c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 37 | B-λ类型参数捕获重排 | 52B | 0x41b60 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 38 | B-其他 | 48B | 0x7ff38 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 39 | B-其他 | 48B | 0x7ff68 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 40 | B-其他 | 48B | 0x82968 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 41 | B-其他 | 44B | 0x40598 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 42 | A1-blockhelper同名异编码对(施工收敛) | 44B | 0x5cab0 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 43 | B-其他 | 44B | 0x8d39c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 44 | B-其他 | 44B | 0x90b4c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 45 | B-其他 | 40B | 0x82998 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 46 | A1-blockhelper同名异编码对(施工收敛) | 36B | 0x416a0 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 47 | A1-blockhelper同名异编码对(施工收敛) | 36B | 0x6fd6c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 48 | B-其他 | 36B | 0x7e410 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 49 | A1-blockhelper同名异编码对(施工收敛) | 36B | 0x92444 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 50 | B-λ类型参数捕获重排 | 24B | 0x41b94 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 51 | B-λ类型参数捕获重排 | 24B | 0x41d00 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 52 | B-λ类型参数捕获重排 | 20B | 0x4f168 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 53 | A1-blockhelper同名异编码对(施工收敛) | 20B | 0x5cadc | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 54 | A1-blockhelper同名异编码对(施工收敛) | 16B | 0x4fb38 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 55 | A1-blockhelper同名异编码对(施工收敛) | 12B | 0x4fb48 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 56 | B-其他 | 12B | 0x505a8 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 57 | B-其他 | 12B | 0x50bd8 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 58 | B-其他 | 12B | 0x747d8 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 59 | B-其他 | 8B | 0x62a4c | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 60 | B-其他 | 8B | 0x62a54 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 61 | B-其他 | 8B | 0x747e4 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 62 | B-λ类型参数捕获重排 | 4B | 0x41b58 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 63 | B-λ类型参数捕获重排 | 4B | 0x41b5c | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 64 | B-λ类型参数捕获重排 | 4B | 0x41bac | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 65 | B-λ类型参数捕获重排 | 4B | 0x41bb0 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 66 | B-λ类型参数捕获重排 | 4B | 0x41cc0 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 67 | B-λ类型参数捕获重排 | 4B | 0x41cc4 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 68 | B-λ类型参数捕获重排 | 4B | 0x41d18 | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 69 | B-λ类型参数捕获重排 | 4B | 0x41d1c | ◻未施工 | ②DragAsync/OpenApp+NonBlockingCall 族（λ 序号 $_17/$_18 需宿主前置 λ 计数重排+模板实参形改造）移交续批 |
| 70 | B-其他 | 4B | 0x505b4 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 71 | B-其他 | 4B | 0x50be4 | ✗旗门 | ③/⑤ block helper：名前缀 ea8=ObjCAutoRefCountExceptions 需 -fobjc-arc（[T] t.mm 旗探针：单加 -fobjc-arc-exceptions 不产生 a；全文件 ARC=631 error/约330行）；MRC 声明级不可达（muban-batch13 probe8 先证） |
| 72 | B-宿主类型/捕获族重建 | 92B | 0x785ac | ✅收敛 | ④HandshakeResult shared_ptr D1 dtor——方法内局部 struct+make_shared+登记块（BH13/14）[T] nm 实测 |
| 73 | B-宿主类型/捕获族重建 | 40B | 0x928a8 | ✅收敛 | ④emplace __on_zero_shared_weak 40B 同族 [T] |
| 74 | B-宿主类型/捕获族重建 | 32B | 0x92888 | ✅收敛 | ④emplace 32B 同族 [T] |
| 75 | B-宿主类型/捕获族重建 | 16B | 0x92878 | ✅收敛 | ④emplace 16B 同族 [T] |
| 76 | B-宿主类型/捕获族重建 | 4B | 0x928d0 | ✅收敛 | ④emplace 4B 同族 [T] |

## 三、关键取证（[S]/[I]/[T]/[E] 四级）

1. **block helper 名前缀 ea8/e8 与 s/w/o 捕获码 = -fobjc-arc 编译旗** [T]：
   /tmp/batch15-buhuo/flagtest/t.mm 三档探针——`-fobjc-arc-exceptions` 单加→仍 `e8_32c6`；
   `-fobjc-arc`→`ea8_32c6`；cc1 级 `-Xclang -fobjc-arc-exceptions` 编译拒绝。clang 源
   CGBlocks.cpp getCopyDestroyHelperFuncName：`a`=ObjCAutoRefCountExceptions（ARC 下随
   例外默认开）。**推论：③⑤ 36 枚在 MRC 下声明级不可达**（muban-batch13 probe8
   "MRC 下显式 __strong 修饰符不入 mangling" 先证；gongren-batch14 §3.1 ARC 天花板
   登记）。全文件 ARC 迁移面实测（基线 .mm + -fobjc-arc -ferror-limit=500）：
   **631 error/约 330 行**（[obj release]/autorelease/dealloc/NSError** 回写/
   AXUIElementRef receiver/DroraWeakRef objc_initWeak 参数面）——跨批行为面决策，
   非本域权限（gongren-batch14 定谳同源），移交方案师裁定。
2. **官方确系 ARC 编译** [S]：官方 nm -u 含 _objc_storeStrong/_objc_retainAutoreleased
   _ReturnValue/_objc_autoreleaseReturnValue（我方无）；我方源内注释 [E] 0x150c
   .cxx_destruct "ARC 编译器生成面" 在位。
3. **c101/c108 改名长度伪影** [T]：c<len>=TyStr.size()；官方
   `IZ54-[ZcPipController …]` (54) vs 我方 `IZ57-[DroraPipController …]` (57) 同构
   +3→c104/c111 恒差 3；canonM 仅 bump IZ 前缀数字不重算 c 长度（nmdiff15 v2 冻结
   禁改）→行 20/25/28/48 的 helper 名永不相等。25/48 我方在位 c111 对（布局同构），
   仅 a 旗+c 差登记。
4. **CallJS λ（行 8）** [I]：Napi 头 ThreadSafeFunction::CallJS 内部 λ 形态，属
   node-addon-api 实例化路径，未施工移交。
5. **byref .689/.690/.723/.724/.731/.732（行 15/43/56/57/70/71）** [I]：clang 匿名
   实体 TU 序号（我方 unnumbered+.1135/.1136 族），TU 全序重排不可局造——gongren
   §3.2 "TU 序号差" 先例天花板（另有 a 旗门）。
6. **noinline-λ 独立发射杠杆** [T]：`[]() __attribute__((noinline)) -> T` 使单调用
   点 λ operator() 独立发射（flagtest/lam.mm -O3 nm 实测）；SkyLight 用此收敛。
   ⚠ 伴随陷阱：访问器本体可被整体内联（SkyLight 首版即净 0——`__ZN12_GLOBAL__N_18
   SkyLightEv` 反入 official-only），须 noinline 前置声明双保险（BH05）[T]。
7. **QHK C1 内联阈门** [T]：官方 function<bool()> 转换构造 C1@0x4c490(168B)/
   0x4c538(152B) 独立发射；我方三档捕获集（旧 5 族/官方 7 族值捕/7 族+vector+string
   lvalue 拷贝路径）实测均内联不发射；__func 族（$_0/$_1 D1/D0/clone×2/destroy/
   cl）双侧在位匹配不受影响。
8. **HandshakeResult 登记块安全合规** [S]：官方 0x77d5c 方法体无 CGEventPost/
   CGEventCreateMouseEvent（源内既有 [E] 注释）；我方登记块仅 Block_copy 入静态槽、
   无注入方不调用——不真实注入铁律合规；探针不可达路径（无面板态恒 0 早退）。
9. **parseIntKey 值面等价** [T]：窗号上限 2^64-2^32 经 (double)(uint64_t)maxV 与旧
   double 字面 18446744069414584320.0 逐位同（2 的幂精确表示）；pid 上限 0x7fffffff
   同域；floor/NaN/正数门不变。

## 四、ours-extra 逐枚变动登记（终态 255 vs 基线 254）

| 变动 | 符号 | 处置 |
|---|---|---|
| +1 | `___copy_helper_block_e8_32o72c104_…HandshakeResult…` | ④ 登记块布局 parity 形（官方 ea8_32s72c101：32/72 同位；a 旗+o/s+c101/c104 三重门） |
| +1 | `___destroy_helper_block_e8_32o72c104_…` | 同上 |
| -1 | `ActivateAppFrameSurface $_2clEPKcdPx` | ① 收敛副产物（旧异编码形退役） |

（净 +1；探针净新增差异 0。）

## 五、移交登记（续批路线）

1. **[方案师裁定项]** ③⑤ 36 枚+②C1 2 枚+muban §四.3 ARC 6 项的解锁=专项「ARC 迁移
   批」：-fobjc-arc + 631 error 位点迁移（行为面重验+探针矩阵全绿门）+ c101/c108
   长度伪影随 canon v3（或接受 -4 残差登记）。
2. **① 余 7 枚**：noinline-λ 杠杆+官方反汇编逐枚（PipStart $_0(mi,Pi,Pi) 1112B/
   Pasteboard $_1(b,PKc,y) 848B/ProjectFrameContentForTest $_0(CGRect) 652B/
   PeerCodeSigningSummary $_0(CFString*,PKc) 420B/CopyPipVisibleScreenSnapshot
   $_0(NSScreen*) 404B/CopyRequestedSurfaceById $_2(PKc,m)（$_0/$_1 前置 λ 计数）/
   CallJS λ [I]）。
3. **② 余 22 枚**：DragAsync 8（宿主 $_0 std::function 族全缺——捕获集+发射）；
   OpenAppInBackgroundAsync 7+NonBlockingCall 7（T 参出函数域入 TU 匿名 ns、
   NonBlockingCall<T=BackgroundApplicationOpenResult> 显式模板实参形、λ 序号
   $_14→$_17/$_18 需宿主前置 λ 计数重排——extra.txt 0x69d0c 族须同修归 1；
   DroraBgOpenWorkItem→BackgroundApplicationOpenResult 改名联动）。
4. **行 33 b40r copy**：MRC 合法码（b/r）但前缀 e8 恒差 a——随 ARC 批；我方对应
   `e8_32o40b48r` 多一 ObjC 捕获@32，布局可在续批先对齐（去 o 捕获→b@32/r@40）。
5. 行 44 destroy `ea8_32s40r`：s 码=ARC 专属，随 ARC 批。

## 六、锚清单（14 ops，均唯一命中=--check 实测 14/14）

BH01 QueueHoldKeyToPid $_0 捕获集/BH02 $_1 捕获集/BH03 判别体/BH04 lvalue 拷贝
转换/BH05 SkyLight noinline 前置声明/BH06 magic-static λ/BH07 missing 尾/BH08 返回
收口/BH09 parseIntKey 形参列/BH10 上限域/BH11/12 窗号调用点×2/BH13 握手登记槽
全局/BH14 HandshakeResult 族+登记块。
