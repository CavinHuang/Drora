# dengdai-batch16.md——施工2·等待态重塑域台账（批次 16，2026-11-22）

任务面：WindowCaptureWaitState 族 3 对 + VerifiedWindowWaitState 1 对 block
helper（批次15 台账行 14/19/21/22/27/29/36/41，原判 ✗旗门=ARC 8 豁免面）按官方
捕获形态重塑。施工域=沙箱 /tmp/batch16-dengdai（repo 生成器/binding.gyp/产物
均未触碰——repo 文件 mtime 10:07 批次15 遗留态原样，本会话 11:08 后零写）。

## 一、机制定谳（破门路径）

批次15 判 36 枚 ea8 面=MRC 声明级不可达（`a` 旗需 -fobjc-arc，全文件 ARC=631
error 跨批行为面）。本域破门口径=**独立 ARC 编译单元**：

- 生成器新增第二输出 `src/ax_native_mac_waitstate_arc.mm`（Python 侧
  `DENGDAI16_ARC_BLOCK`，--verify 双文件逐字节门）；
- binding.gyp 新增 `static_library` 目标 `ax_native_mac_waitstate_arc`
  （OTHER_CFLAGS 尾加 `-fobjc-arc`，其余旗面/部署目标与主目标逐字同），
  主目标 `ax_native_mac_rebuilt` 增 `dependencies`——make 后端实测 .a 链入
  .node（target.mk:425 链接行+ARC TU -fobjc-arc×4 位点实拍）；
- 主 .mm 四块宿主（CaptureWindowImageViaSC/PipSCKResolveSCWindow）+专属支持面
  （WaitState/VWWS 结构、CompleteWindowCapture、SCStreamFrameInfo externs、
  FrameInfoPositiveNumber/FrameInfoRect/CopyBgraImageFromSampleBuffer）迁入
  ARC TU，主 .mm 副本退役；Compute/FrameContentProjection/TestProjectionRect
  留主 .mm（projectFrameContentForTest 消费）+ARC TU 副本（帧块消费，双份
  同名 Set 去重、度量不可见）；
- 回调桥=`extern "C" void *_dengdai_waitstate_bridge[2]`（slot0/slot1，ARC TU
  定义取址、主 .mm 声明），调用面**同名宏**转型（`#define
  CaptureWindowImageViaSC(...)`/`#define PipSCKResolveSCWindow(...)`）——零新
  函数符号、四调用点文本零改动；桥=D 数据符号（nm `D __dengdai_waitstate_bridge`
  实测），非 t/T 不入 canon 口径；
- 主 TU 重编号风险盘点 [T]：nm 实测我方 t/T 全集 0 枚 ns 级 λ（`GLOBAL__N_1$`
  计 0）、0 枚 `.isru`、`$_N` 全为函数域（ZZ 封装、TU 位置无关）、`.cold`/
  `block_invoke`（含 .478 式 TU 序号）均为 canon 滤出面——迁移零重编号暴露。

**块布局律（[T] ARC 探针定谳，/tmp/batch16-dengdai/probe/{p1,p3,p4}.mm，
同旗面+`-fobjc-arc`）**：ObjC 捕获（w/s）先于 C++ 捕获（c）、组内声明序。
据此四块声明序：①② `[weakStream, weakOutput, weakWait]`→[w@32,w@40,c63@48]/
[w@32,c63@40]；③ `[bundleNs, wait, bundleCopy]`→[s@32,c66@40,c66@56]；
④ `[wait, bundleNs]`→[s@32,c51@40]（wait 先声明仍居 c 组——探针 p4 实测）。
探针产物：`ea8_32w40w48c33`/`ea8_32w40c33`（p1）、`ea8_32s40c38…56c66`（p3）、
`ea8_32s40c45`（p4）——四形态与官方四名结构逐位同构。

## 二、演练记录（全链路实测，沙箱 /tmp/batch16-dengdai）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线构建 | repo reverse 沙箱 cp → python3 generate-mac-rebuilt.py --verify → node-gyp configure → make | verify OK（1,211,410B 逐字节）/136 导出（require 实测）/955,320B |
| 基线度量 | node nmdiff15.mjs（v2 冻结口径）对 repo 产物 ax_native_mac.node | official-only **188 枚/49,704B**、ours-extra **237 枚/62,812B**（与任务书基线一致） |
| 批次脚本语义 | fresh copy --check(0)→apply(0)→applied --check(0)→reapply(3)；篡改锚 --check(2)；缺目标 (2) | 全过（exit 0/0/0/3/2/2 实测） |
| 应用后生成 | python3 generate-mac-rebuilt.py | **136 exports/136 implemented/0 placeholders** 自报；--verify 双文件 OK（主 1,180,598B+ARC 46,093B） |
| 应用后构建 | rm build → node-gyp configure → make Release/ax_native_mac_rebuilt.node | 0 error，956,264B |
| 导出验收 | node -e require（136 导出口径内联实测） | **136** |
| 终态度量 | nmdiff15 同口径 | official-only **180 枚/49,000B（−8 精确，无新增）**、ours-extra **230 枚（净 −7）** |
| 逐枚连接 | 8 官方 ea8 名双侧 nm join | **8/8 off=1 our=1**（join→0） |
| 旧形清零 | 我方 8 枚旧 e8 形（0x665c4/0x66648/0x66764/0x667c4/0x668dc/0x6698c/0x4aa64/0x4aab4 对应名）nm grep | **0**；`DroraWeakRef` 全二进制残留 **0** |
| 无回归断言 | 台账差分（基线 ledger 由 repo 产物重生成后对比） | official-only ADDED=**空**、removed=**恰 8**（本批目标）；ours-extra ADDED=**1**（§四登记）、removed=**8**（双胞胎） |
| 二次应用 | fresh copy → apply → cmp 沙箱生成器/binding.gyp | **双文件 BYTE-IDENTICAL** |

## 三、8 枚逐枚定谳（✅=nm 双侧完整 mangled 名连接归零+helper 体指令级对照）

| # | 官方名（截尾）/地址/尺寸 | 我方新地址 | 状态 | 定谳 |
|---|---|---|---|---|
| 1 | ①copy ea8_32w40w48c63@0x403e4/88B | 0x74008 | ✅收敛 | 裸 __weak×2（stream@0x20/output@0x28 objc_copyWeak）+weak_ptr 原拷（0x30/0x38+ldadd `.long 0xf8290108` 弱计数）——**与官方 0x403e4 逐指令同构**（含同一 ldadd 立即字）[T] |
| 2 | ①destroy ea8_32w40w48c63@0x4043c/52B | 0x74060 | ✅收敛 | release_weak 分支→destroyWeak@0x28→尾跳 destroyWeak@0x20——官方 0x4043c 同序 [T] |
| 3 | ②copy ea8_32w40c63@0x4054c/76B | 0x74170 | ✅收敛 | w@0x20 copyWeak+c63@0x28 原拷+ldadd；官方同构 [T] |
| 4 | ②destroy ea8_32w40c63@0x40598/44B | 0x741bc | ✅收敛 | release_weak→尾跳 destroyWeak@0x20 [T] |
| 5 | ③copy ea8_32s40c66…56c66@0x406a8/164B | 0x742cc | ✅收敛 | s@0x20 **objc_retain**（官方 0x406c4 同——o→s 持有语义以官方 helper 体反汇编为准，非 storeStrong 字面）+shared_ptr ldadd+string SSO 判（ldrsb 0x4f）/长串 __init_copy_ctor_external——官方 0x406a8 同构 [T] |
| 6 | ③destroy ea8_32s40c66…56c66@0x4074c/112B | 0x74370 | ✅收敛 | shared release→objc_release@0x20→string 析构序（Unwind 清理面同构）[T] |
| 7 | ④copy ea8_32s40c51@0x92228/72B | 0x748f8 | ✅收敛 | **与官方 0x92228 逐指令同构**：ldr[0x20]→objc_retain、[0x28]/[0x30] 原拷+`add #0x8` ldadd、destroy `mov x9,#-0x1`+`.long 0xf8e90108`→blr vtable→__release_weak→尾 objc_release [T] |
| 8 | ④destroy ea8_32s40c51@0x92270/96B | 0x74940 | ✅收敛 | 同上（成对） |

（①invoke 后继 `____Z…CaptureWindowImageViaSC…_block_invoke.8` 首读 [x0+0x30]
weak_ptr lock——与官方 .478 形态同。）

## 四、ours-extra 变动登记（终态 230 vs 基线 237）

| 变动 | 符号 | 处置 |
|---|---|---|
| −8 | `___copy/destroy_helper_block_e8_32c63…48c35…56c35…`×2 对、`e8_32o40c66…56c66…`×1 对、`e8_32o40c51…`×1 对 | 双胞胎退役（grep=0 实测） |
| +1 | `__ZL21PipSCKResolveSCWindow…PU8__strongP11objc_object`@0x722d8 | 官方本函数**内联消隐**（官方 nm 无独立符号，nm 双侧实证）——本仓桥取址必发射。出参 `__strong id*` 定形：ARC 未限定 `id*` 形参默认调 `__autoreleasing`（写回 retainAutorelease——调用方 MRC OnOK 消费后 release（16915/16943 [S]）期待 +1 移交，autorelease 面即过度释放）；`__strong`=storeStrong +1 移交，与旧 MRC 原样拷贝移交语义逐位同（调用槽初值 nil=16964 成员默认初始化，storeStrong 读旧值安全）。mangled 因 `U8__strong` 限定符必异于任何官方形（官方无此符号可比）——登记交整合员 |

（净 −7 ≤ 0：ours-extra 不增断言过。）

## 五、关键取证（[S]/[I]/[T]/[E]）

1. **官方 helper 体=持有语义证据** [S]：off-disasm 0x403e4（copyWeak×2+原拷）、
   0x406a8/0x92228（objc_retain——ARC s 捕获在块拷入新内存时的编译器常态形，
   非 objc_storeStrong 字面；任务书"以官方 helper 体为准"据此校准）。我方新
   helper 四对指令级同构（§三，含 `.long 0xf8290108`/`0xf8e90108` ldadd 立即字
   逐字同）。
2. **ea8/w/s 可达性** [T]：探针三文件（同旗面+-fobjc-arc）产
   ea8_32w40w48c33/ea8_32s40c45 等——a 旗+w/s 码随 ARC TU 直达；批次15
   `-fobjc-arc-exceptions` 单加无 a、全文件 ARC 631 error 两先例不被触碰
   （主 .mm 保持 MRC）。
3. **布局律** [T]：ObjC 捕获组先于 C++ 捕获组、组内声明序（p1/p3/p4 三探针；
   p4 的 wait 先声明仍居 c 组为关键鉴别）。
4. **桥与宏零符号面** [T]：`nm -p` 桥=D 类 `__dengdai_waitstate_bridge`@0x98160；
   宏展开四调用点文本零改动（4066/4128/4878/16838）。
5. **主 TU 无重编号暴露** [T]：`GLOBAL__N_1$` 0 枚、`.isru` 0 枚、`$_N` 全 ZZ
   函数域、block_invoke/.cold=canon 滤出面（基线 nm 全集实测）。
6. **出参所有权审计** [S]：OnOK 16915/16943 `[scWindow release]` 消费 +1 移交；
   ARC TU `__strong id*` 移交面等价（§四）。超时早退路径 `*outWindow=nil`
   storeStrong 读旧值（调用槽成员默认 nil 初始化 [S] 16964）安全。
7. **WaitState 强成员析构序** [E]：ARC 隐式成员析构（output→stream 逆声明序）
   =官方 0x4083c/0x40844 objc_release 对位；CGImageRelease（CF 面）保留用户
   dtor 内先行——与官方 0x407f0 序一致。
8. **Compute 防内联消隐** [T]：主 .mm 副本拆 TU 后仅剩 projectFrameContentForTest
   单调用点——双副本加 `__attribute__((noinline))`（mangled 不变；官方 0x40cf0
   独立发射在位）。终态 nm：`__ZN12_GLOBAL__N_129ComputeFrameContentProjection…`
   双侧连接保持（无回归断言实测）。
9. **PipLog/LivePid/WorkerAdmissionLease/SCK 声明面 ARC TU 副本** [I]：匿名
   ns/static 同名双份（内链接各 TU 私有，canon Set 语义去重——度量实测零变化）；
   LivePid 副本剥 `[expected release]`（ARC 自动面）。

## 六、移交登记

1. **[整合员]** 本批施工面=批次脚本 `batches/dengdai-batch16.py`（gen 8 锚+gyp
   1 锚，双目标 argv[1]/argv[2]，sck-framework-directlink 先例）——整合时对
   repo 生成器+binding.gyp 应用后重跑 generate+node-gyp+make 全链；产物 sha
   变更（956,264B）随第八十六轮重钉。
2. **[整合员裁定]** `DroraWeakRef` 类型定义留主 .mm（零消费零发射，nm 残留 0
   实测）——类型符号已无任何面；类型清理（删定义+objc_initWeak 四 extern 声明）
   交整合员。
3. **[整合员裁定]** +1 ours-extra `__ZL21PipSCKResolveSCWindow…U8__strong…`
   （§四）——若后续批将 VerifiedPipStartWorker::Execute 迁 ARC TU 可恢复官方
   内联消隐形（依赖面大，本批不做）。
4. multiTU 拓展面：ARC TU 模式（static_library+-fobjc-arc+extern "C" 桥+同名
   宏）可复用于批次15 余 28 枚 ea8 旗门面（行 15/23-27/29/33/36/38-49 等）——
   逐批以官方 helper 体反汇编为先决。
5. build-rebuilt.mjs 无源清单耦合（grep 实测仅 gyp 注入面）——无需联动。

## 七、锚清单（gen 8+gyp 1，均唯一命中=--check 实测 9/9）

DD01 前向声明→桥宏 / DD02 WaitState..CopyBgra 退役 / DD03
CaptureWindowImageViaSC 退役 / DD04 VWWS/PipSCK 退役→桥宏 / DD05 Compute
noinline / DD06 ARC 块+第二输出 / DD07 verify 双文件门 / DD08 写 ARC 文件 /
GY01 arc 静态库目标+主目标依赖。
