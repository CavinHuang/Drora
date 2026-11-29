# 施工4·作业重建域（批次 14，2026-11-22）——gongren-batch14.py

执行：施工4·作业重建专员。任务五块：①worker 类级结构重建（C2 深水域延续）
②编译器生成块管道（按值捕获语义+三件套验证）③PipQueueBlockerState→QueueBlockerState
纯改名 ④OpenApplicationInBackgroundAsync 异步链 napi 形态 ⑤λ-clone 连带处置。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B；nm/objdump 只读取证，
  反汇编底稿=/tmp/gap-inv14/off-disasm.txt 151,131 行）。
- 补丁：`batches/gongren-batch14.py`（37 个唯一字面锚 op，base64 载荷内嵌；
  重复应用退出 3、已应用 `--check` 退出 0、锚破坏退出 2、TARGET=argv[1]）。
  **repo 生成器全程未触碰**（主会话以 `--check` 验收后自行应用——本批
  `--check` 实测「锚就绪（37 ops 锚计数全 1）」rc=0）。
- 沙箱：`/tmp/batch14-gongren`（主演练/构建/探针）+ `/tmp/batch14-pristine`
  （pristine 对照构建）+ `/tmp/batch14-verify2`（二次应用演练）+ `/tmp/batch14-gongren/st`
  （自测钩子变体）+ `/tmp/batch14-gongren/asan`（ASan 变体）+ `/tmp/batch14-gongren/standalone`
  （ASan 独立驱动）。
- 环境自检门（批前实跑）：`env -i /usr/bin/xcrun --sdk macosx --show-sdk-path` →
  Xcode 26.2 SDK；ODR tag：官方 `B8nn200100`=106、`nqn210106`=0；我方基线 109/0
  ——双侧健康无漂移。
- 度量工具：`/tmp/batch14-gongren/gongrendiff.mjs`（nmdiff 纪律+c++filt CLT 路径+
  长度前缀感知归一；消歧表扩展见 §四）。

## 一、收敛度量（nm t/T、滤 block_invoke/.cold、demangle+长度前缀感知归一）

| 口径 | 批前基线 | 批后 | 变化 |
| --- | ---: | ---: | ---: |
| official-only | 408 / 178,536B | **354 / 164,872B** | **−54 枚 / −13,664B** |
| ours-extra | 294 / 118,036B | **284 / 113,572B** | −10 枚 / −4,464B |
| 产物尺寸 | 883,960B | 912,264B | +28,304B（三 worker 类+两类型+VWWS 链+闭包机器）|

严格收敛 54 枚构成：任务① worker 22/22（11,460B）+任务③ QBS std 族 5/5（184B）
+任务④ openapp napi 3/3（132B）+任务⑤ CaptureAppAsync $_0 1/5（392B）+连带
VWWS std 族 5/5（200B）+WAL std 族 6/8（200B，余 C1 100B+unique_ptr D1 120B）
+CaptureWindowImageViaSCE 主符号（1,684B，含在 22 枚账）+随 InputWorker 闭包
自然回落 std::function 机器 ~12 枚（std 桶，非 658 清单面）。

分桶剩余：blk-helper 38（ARC 旗天花板，§三.2）/QBS helpers 2（同因）/openapp
λ-clone 14（$_17/$_18 序数族）。

## 二、任务① worker 类级结构重建——22 枚/11,460B 全收敛（逐类 [T] 布局）

类布局复原表（偏移=官方 ctor ldr/str 反推 [T]；AsyncWorker 基类面 +0x00 vtable/
+0x68 env/+0x70..0x77 deferred 为基类自带）：

| 类 | 官方锚 | 布局（值域偏移） | 我方改动 | 证据 |
| --- | --- | --- | --- | --- |
| InputWorker | ctor@0x45bc8 | perform fn@+0x80(SBO)/verified@+0xa0/ok@+0xa1/error str@+0xa8/deadline@+0xc0/failureProbe fn@+0xc8(SBO)/int@+0xe8/session str@+0xf0 | **双类合并**（HoldKeyToPidWorker+HoldKeyGlobalAsyncWorker→InputWorker）：ctor 七参签名对齐；Execute 全序=deadline 首查(0x47b10 "input_expired")→单槽 try_lock(0x47b30 "input_busy"，新全局 g_inputWorkerGate=官方 0xbbc00)→cancel 预查(0x47ac0-0x47ae0，并入 failureProbe 判别=输出面同形，登记)→perform()→!ok 时 failureProbe() 区分 rejected/cancelled(0x47b74 csel)→解锁。两站点闭包化：QueueHoldKeyToPid(0x4c140 形)=perform{down→wait→up}+probe{条目亡/取消→cancelled}；HoldKeyGlobalAsync(0x25bf8 形)=perform{down→cv 等待→清理→up}+空 probe(cbz 跳过形) | [S] ctor/Execute 反汇编；[E] asyncface 21 值面 pristine==patched |
| CaptureAppWorker | ctor@0x3c4dc | pid@+0x80/bundle str@+0x88/deadline@+0xa0/flags(uint)@+0xa8（windowId 载荷 [I]）/diag shared_ptr@+0xb0/snapshot@+0xc0 | CaptureAppAsync 中段入类（Execute=phase1+BuildCaptureApp；OnOK=超期 Discard+丢弃）；**同步直驱形态维持**（本仓既有登记等价面——同步 resolve，官方异步 worker 存活窗口差维持 stray-closeup.md 登记）；ctor 加 used（单站点 -O3 内联，C1SYM12 工程形态） | [S] ctor/Execute@0x3cb24/OnOK@0x3cbc8；[E] probe captureApp 族净差 0 |
| VerifiedWindowCaptureWorker | ctor@0x43170 | windowId@+0x80/pid@+0x84/expectedBundle str@+0x88/presentation str@+0xa0/scale@+0xb8/deadline@+0xc0/lease shared_ptr@+0xc8/encoded{ok@+0xe0,fmt@+0xe8,data@+0x100}/rect@+0x118 | **全新建**（旧承载=null-promise 桩）：入口 0x1519c 参数门（argc≥3+3number+string）→admission 令牌（shared_ptr\<WAL\>(new) 0x15818 C1 形）→真异步 Queue；Execute=autoreleasepool+remaining 门+ViaSCE(timeout=remaining/1e9)+条件 EncodeImageData+CGImageRelease；OnOK=三门→EncodedImageToNapi→bounds=[x,y,w,h]+"bounds" 键(0x43c70)；ctor used 同因 | [S] 全量；[E] captureWindowImageVerifiedAsync 垃圾/全参 resolve(null) 双侧同 |
| ProvidedPasteReadWorker::Resolve | 0x50614 | （方法级）OnOK@0x50574/OnError@0x505a4 均 `b Resolve` 尾跳 | OnOK/OnError→`Resolve()`（BuildResult+settle 单点）；OnError 由 reject 改 resolve=官方形（本仓 Execute 恒不 SetError=不可达，值面无差） | [S] 三点反汇编；[E] pasteboardAwaitProvidedRead 同值 |
| VerifiedPipStartWorker | C2@0x90bac/Resolve@0x92570 | （既有类）ctor 增 y stopLatch+time_point deadline 两参（入队刻捕获=官方窗） | `Resolve(bool)` 新增：一次性闩(+0x80 bit0)→resolve bool；OnOK 四 settle 点收敛；`stlrb 0,[0xbc677]` 在途字节清=置位方在 PipStart verified 门（pip 域依赖面），登记不伪造 | [S]；[E] pipStartVerifiedAsync 全参同值 |
| CaptureWindowImageViaSCE | 0x3e5a4 | —— | 签名补 `shared_ptr<WorkerAdmissionLease>` 参+bundle 改**值参**（官方 mangling 无 RK 前缀）+lease 移入 wait->lease@+0xb0（0x3e714 形）；两既有调用点 null 传递 [I] 不变 | [S] 符号形态+0x3e714 |

连带面：`WorkerAdmissionLease`（匿名 ns 新建，字段 flags [I] 未溯——两探针调用点
null [I]）与 `VerifiedWindowWaitState`（全局 ns 类型，布局 [S] __on_zero_shared@
0x92364：mutex/cv/objc_release 单点@值+0x78）两类型落位后，WAL std 族回落 6/8、
VWWS std 族 5/5、`___copy_helper_block_e8_32o40c51` 完成块发射（官方 s40c51 仅差
ARC 旗）。VWWS 建成于 PipSCKResolveSCWindow 重构（信号量→mutex/cv/done/id 形，
块内匹配+[w retain] 命中持锁写入——值面/2s 上界不变；bundle 比对改经捕获
bundleNs isEqualToString（ASCII bundle id 域等价，[S] 块无 string 捕获的 helper
布局反推））。

## 三、任务② 块管道 38 枚/1,992B——结构重建+ARC 旗天花板定谳

### 3.1 机制定谳（本批最大取证产出）

**`ea8` vs `e8` = `-fobjc-arc` 编译旗** [E]：同源同 flag 仅加 `-fobjc-arc` 重编，
`___copy_helper_block_e8_32c43_ZTS…` → `___copy_helper_block_ea8_32c43_ZTS…`（纯
C++ 捕获亦然）。官方 38 枚 helper 全带 `a` 旗=官方 ARC 编译（与 muban-batch13
§四.3 `U8__strong` ARC 形态实证互证）；我方 MRC=历批有意分歧（注册表/会话
CFRetain 语义），翻 ARC=行为面非本批权限。**推论：38 枚的 nm 面在 MRC 下不可
严格收敛**——本批按 [S] 布局完成结构重建（下表），符号面登记天花板延伸
（muban §四.3 6 项 → +38 helper 面）。

### 3.2 块管道推演表（结构对齐后的 16 组 copy/destroy 对）

| 官方 helper | 本批动作 | 批后我方形态 | 差 |
| --- | --- | --- | --- |
| ea8_48c67_ZTSK string（0x5cab0） | PublishGhostMove/Click 块捕获序改 pt 先行（官方 0x5ca64：CGPoint@0x20/串@0x30/kind,j@0x48） | e8_48c67_ZTSK | **仅 a 旗** |
| ea8_32s40c66+c66（0x406a8） | bundleCopy 剥 const（ZTSK c67→ZTSN c66） | e8_32o40c66+56c66_ZTSN | a+s/o |
| ea8_32w40w48c63 / 32w40c63（0x403e4/0x4054c） | weakWait 剥 const（c64 ZTSK→c63 ZTSN） | e8_32c63_ZTSN…+c35 DroraWeakRef×2 | a+w/DroraWeakRef（MRC 禁 __weak 局部，clang 诊断实证，9657 注释在位） |
| ea8_32c40 atomic\<bool\>（0x416a0） | 既有（按值捕获已在位） | e8_32c40 同名 | **仅 a 旗** |
| ea8_32r（0x4fb38） | 既有 | e8_32r 同名 | **仅 a 旗** |
| ea8_32c64 GhostVisibilityProbe（0x6fd6c） | 既有 | e8_32c64 同名 | **仅 a 旗** |
| ea8_32c77 VFQR（0x92444） | VFQR 入匿名 ns（c61→c77） | e8_32c77 同名 | **仅 a 旗** |
| ea8_32c108 QBS（0x7e410） | 改名+消歧表（§四） | e8_32c111≡c108（canon 后） | a+消差 |
| ea8_32s40c51 VWWS（0x92228） | VWWS 类型+完成块新建 | e8_32o40c51 | a+s/o |
| ea8_32s / 32w / 32s40s48s / 32s40w / 32s72c101 / 32b40r | s/w 捕获=ARC 专属编码 | （无对应发射或 o 形） | a+s/w（天花板） |
| ___Block_byref ×6（.723/.724/.731/.732/.689/.690） | —— | 我方 2 对（unnumbered+.1135/.1136） | **TU 序号差**（.NNN=块克隆序差同族，lambda-batch13 §1.3 先例登记） |

### 3.3 三件套验证记录

1. **①捕获生命周期推演表**=§3.2（每处按值捕获的构造/copy/destroy 对照官方
   helper 反汇编：copy helper 逐字段做拷贝构造——如 0x5cab0 SSO 短串 16B 直拷/
   长串走 `__init_copy_ctor_external`；destroy helper 0x5cadc SSO 直返/长串
   `operator delete(data)`）。
2. **②TEST 宏自测钩子**：`GONGREN_BLOCK_SELFTEST` 宏门控的 6 族
   Block_copy/Block_release 往返（weak_ptr/shared_ptr+string/GhostVisibilityProbe/
   VFQR/VWWS/ghost-move 捕获序）注入 Init 头（宏未定义=产面零代码零符号，
   实测产面构建 `nm|grep GongrenBlockSelftest`=0）。**实跑**（变体构建：
   binding.gyp OTHER_CFLAGS 追加 define 后独立 configure/make，0 error）：
   `node -e require(…)` → `gongren-block-selftest: OK (6 families)`，136 导出保持。
3. **③ASan 变体**：独立沙箱目录（/tmp/batch14-gongren/asan）OTHER_CFLAGS+链接
   旗追加 `-fsanitize=address` 单独 configure/make **0 error**（产物 1,998,328B，
   `___asan_*` 插桩在位）。**执行被环境阻断**：node 宿主载入报 interceptors
   late-load；DYLD_INSERT 及独立 stub-main 可执行（67 个 napi/uv 桩+八框架链接
   成功）均启动即死锁——`sample` 栈定位 `libSystem_initializer→__malloc_init→
   wrap_malloc_default_zone`（ASan malloc 区包装自递归）；**两行 hello-malloc
   平凡 ASan 可执行同机同样 rc=124**（CLT 14/21 与 Xcode 17 三运行时同败）=
   macOS 26.5+本工具链的环境级 ASan 死锁，非本批代码。**三件套缺一不宣称
   等价**：本批宣称②③构建面+①推演面完成、③运行面环境阻断（平凡复现在案，
   沙箱驱动件留档待环境修复后重跑）。

## 四、任务③ QueueBlockerState 改名+消歧表更新

- 复核 brief 指认的 src/ax_native_mac.mm:12768 邻域：生成器 12799 行
  `struct PipQueueBlockerState {  // [S] 官方 QueueBlockerState 同构` 自证注释
  在位（复核通过）→改名 3 站点（struct/两处 shared_ptr）。
- **严格收敛 5 枚/184B**：shared_ptr dtor 92+__shared_ptr_emplace D1 16/D0 32+
  on_zero_shared 40+on_zero_shared_weak 4（逐桶对上 brief 账）。
- **消歧表新增规则**（gongrendiff.mjs canonD，随补丁交付沙箱件留档）：
  `Z(\d+)-\[ZcPipController ` → 数字 +3 改 Drora 形（块描述符与 C++ 局部实体
  mangled 内的 ObjC 方法名长度前缀——lambda-batch13「长度前缀感知」纪律在
  ZTS 串面的延伸）；ZTS 载荷 `c(\d+)_ZTS` 长度随 +3 联动。两 helper
  （copy 36+destroy 80）因 ARC 旗仍差（§3.2）。

## 五、任务④⑤ napi 异步链+λ-clone

- **④ 3/3 收敛（132B）**：New 回调 void 化（`CallbackData<$_0,void>::Wrapper`
  =node-addon-api Callable 重载 void 特化，wrapper 返 nullptr=undefined 同值）
  +TSFN New 带空 finalizer λ（函数域第二 λ=$1 序→`ThreadSafeFinalize<void,$_1>`
  0x41770 形）+default_finalizer 随宿主回落。
- **⑤ 1/5 收敛**：CaptureAppAsync `$_0::operator()() const`（392B）=各早退门
  resolve-null λ 化（4 站点收敛到 λ 调用，值面同 resolve null）。**登记 4**：
  QueueBackgroundInput $_0（1,092B，reject 闭包=函数级重排+used 反内联，shuru
  域输入面交叠）/PasteboardBeginProvidedPaste $_1（848B）/CallJS λ（396B，
  Napi 内部实例化=muban 域）/PipStart $_0（1,112B，[S] 两 bl 直调 0x85554/
  0x8556c 同步解析闭包——重排触碰 [E] 已验 parse 面，登记不硬改）。

## 六、验收记录（全部本会话实跑）

| # | 步骤 | 命令 | 结果 |
| --- | --- | --- | --- |
| V1 | 环境自检门 | xcrun/ODR tag（§首） | Xcode 26.2；106/109、双侧 210106=0 ✓ |
| V2 | 锚检（repo 现基线） | `python3 batches/gongren-batch14.py generate-mac-rebuilt.py --check` | 「锚就绪（37 ops 锚计数全 1）」rc=0 |
| V3 | 生成+验证门 | `python3 generate-mac-rebuilt.py [--verify]` | 136/136/0；verify OK 1,120,665B |
| V4 | 构建（全删 build 重配） | node-gyp configure+make | **0 error**；产物 912,264B；require 键集 136=136 |
| V5 | nm 收敛 | gongrendiff.mjs | 408/178,536B→**354/164,872B**（ours-extra 294→284） |
| V6 | probe-matrix-v2（Finder 650） | off×2+reb×2+fin×1 同刻交替 | **净新增 0/净消失 0**（8 叶差=pristine 同集既有面：capture_meta.elements 10v1+listWindows keys 族；off 自漂移 0、reb 自漂移 0） |
| V7 | asyncface 值面（本批新增，21 面 await） | pristine vs patched vs official | patched==pristine **逐字一致**（含 holdKeyToPid 全形态/取消链/global 取消/pipStartVerified 全参/captureWindowImageVerifiedAsync 全参/openApplication/captureAppAsync 死 pid/pasteboard await）；official 差 1=hold_global_then_cancel（pristine 同差在案=先在分歧，全局 hold 取消语义归 shuru 域） |
| V8 | 块管道自测 | §3.3 ②③ | ② 6 族 OK；③ 构建 0 error、运行环境阻断（平凡复现在案） |
| V9 | 二次应用 | /tmp/batch14-verify2 全新副本 | 应用→生成→构建 136/0 error→**生成器与主演练逐字节一致**→生成物 cmp 一致→双构建 nm 符号面逐项一致→重复应用 rc=3→已应用 `--check` rc=0 |
| V10 | 安全面 | —— | 未真实注入（死 pid/垃圾参/只读链）、未触剪贴板（pasteboard 探针=await 垃圾 token 面）、未真实画窗/截屏（VWCWorker 走 TCC 门内 SCK 失败路径）；repo 侧仅写交付物两件 |

## 七、GhostProbeEntry 对账（评审补账规则）

`__split_buffer<GhostProbeEntry>::~__split_buffer`（100B@0x6ff18）批后仍
official-only：本域 GhostVisibilityProbe 族按值捕获维持既有形态（c64 helper
批前已在位），该 dtor 未因真实使用自然发射——**两态取「维持 muban-batch13.md
§四.5 D1/C1-only 强制两难天花板豁免」**（显式实例化=D1+D2 对发违反 43 D1/0 D2
纪律，不硬发；不计入预期回落）。

## 八、face3 分桶 100B 口径差说明（brief 验收项）

以本域重跑为准（gongrendiff.mjs 全量口径）：批前 408/178,536B、批后 354/
164,872B。brief 所指 face3 分桶和 71,840≠面报 71,940 的 **100B=WorkerAdmissionLease
C1（`shared_ptr<WAL>::shared_ptr<WAL,0>(WAL*)` 100B@0x4310c）的分桶归属差**：
盘点员 face3 报告将其计入施工域连带面（71,940 侧），分桶明细归 std-template
桶（71,840 侧）。本域实测该符号批后仍 official-only（我方单站点 -O3 内联；
强制发射=显式实例化工具属 muban 域），已按 muban §四.2 天花板族登记移交。

## 九、与他域边界

- **shuru（输入）**：InputWorker 其余三官方构造站点（0x1ccf4/0x4522c/0x48690=
  Queue*ToPid λ 承载）、QueueBackgroundInput $_0 reject 闭包、hold_global_then_cancel
  先在值差（全局 hold 取消语义）。
- **kuaizhao（快照）**：CollectCaptureAppSnapshot(5,000B)/AxCaptureSnapshotData/
  CaptureSnapshotToNapi——本域 CaptureAppWorker::Execute 以 BuildCaptureApp 同步
  承载（C1 §四 4a 登记形态差），kuaizhao 落地后单行换承。
- **muban（模板）**：WAL C1 100B+unique_ptr D1 120B 显式实例化发射（类型已由
  本域建成，§四.2 天花板项可解）；CallJS λ 396B；38 helper 的 ARC 旗延伸登记。
- **rizhi（pip 站沿）**：VPSW Resolve 的 0xbc677 在途字节（置位方=PipStart
  verified 入队门）；prepareSynthetic HandshakeResult s72c101 块（裁禁邻域+s 编码）。
- 锚点交叠：本批 37 锚均为唯一字面块（repo 基线 count==1 验证），与并行域无
  交叠；锚前移时 `--check` 重验（rc≠0 即停）。

## 十、限制（如实）

1. ASan 运行面环境阻断（§3.3③，平凡复现在案）——三件套未全过，块管道等价性
   宣称以①推演+②自测为限。
2. 38 枚 helper 的 nm 面不可严格收敛（ARC 旗 [E] 定谳）；结构对齐以「仅差 a 旗」
   为最高达成（8 组）。
3. CaptureAppWorker 同步直驱=既有登记等价面维持（非官方异步窗）；真机 pumped
   宿主行为未验证（历批同限）。
4. InputWorker int/session 参（官方 +0xe8/+0xf0，OnOK 消费面未溯 [I]）本仓成员
   不读（闭包承载等值面）；Execute cancel 预查字节并入 failureProbe（输出面同形，
   官方 0xbbe72 字节本体未重建）。
5. hold_global_then_cancel 官方 false/我方 true=pristine 同差先在（V7 取证），
  归 shuru 域非本批引入。
