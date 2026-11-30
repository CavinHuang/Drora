# b21-f4-behavior-capture-batch21.md——迁移施工4·F4 行为可能面域台账（批次 21 键 b21-f4，2026-11-23）

任务面：arc 两对 4 枚+merged 数据流/签名重排 3 枚=**7 枚实名清零**（账簿 arc 桶
4 行+merged 桶 3 行），改动面=生成器内嵌 pip_window.mm（块捕获/池壳/同步机制）
与 ghost_cursor.mm（三枚）——**主目标已全域 -fobjc-arc**（binding.gyp 现文主目标
OTHER_CFLAGS 在案），本批 binding.gyp **零改动**。repo 本会话零写（仅交付两文件；
现场 `--check`=0 未应用态，整合员应用；`cmp` 实证会话前后 repo 生成器逐字节同）。
施工域=沙箱 `/tmp/batch21-f4`（构建口径同 F1：packages 全级目录+node-addon-api；
基线 base.node 1,037,672B/136 导出存档，NEW=沙箱产物 921425fa…，repo 现役产物
1,037,704B 未动——第九十轮，整合员升第九十一轮）。

## 一、七枚定界与官方形态考证（本会话实测 [S]）

官方基准 `/Applications/ZCode.app/.../ax_native.node`（1,088,928B 只读），
canon v2.1 冻结件 `/tmp/batch21-f1/nmdiff19.mjs`（9,539B）双侧实测，
缺面清单 `/tmp/batch21-f4/miss-pre.txt`（140 枚）：

| # | 枚 | 官方址/尺寸 | 我方旧形态 | 官方形态（反汇编定谳） |
|---|---|---|---|---|
| 1-2 | `___copy/destroy_helper_block_ea8_32s40s48s` | 0x7ff38/0x7ff68，48/48B | `-[DroraPipController releaseVerifiedCaptureResourcesOffMain]` 空 async 块（三元主线程作用域尾释放） | 块捕获三强 cfg@32/filter@40/win@48（objc_retain×3/objc_release×3）；**invoke 0x7ff24=PoolPush→PoolPop 空池壳**；释放=utility 队列块析构（离主） |
| 3-4 | `___copy_helper_block_ea8_32b40r` / `___destroy_helper_block_ea8_32s40r` | 0x90b10/0x90b4c，60/44B | PipRunOnMainSync node 形（dispatch_async+group_wait 2s 超时）块=strong@32+block@40+byref@48（extra 对 32s40b48r/32s40s48r） | PipRunOnMainSync@0x83650（**直调|dispatch_sync 双路**，零调用点死码）：objc_retain→isMainThread 直调 blr / dispatch_sync(main) 0x836ec→byref forwarding 读果→_Block_object_dispose(8)；块捕获=block@32+byref@40 |
| 5 | `(anonymous namespace)::BeginDirectFeedback(GhostGroup&,double,double,bool)` | 0x63674，528B | GhostMotionBeginGlide(Napi::Env,…)+GhostPlaceDefaultShown 一对二承载（env 参参与泵源） | EnsureGhostInit→!hasPos：CurrentDisplayFrames()→ScreenIndexForPoint→SeedPosition×2→SnapTo(-3π/4)→MoveTo→Attach+Update→uv_timer_start(0x63810)→ApplyGroupAlpha→RenewActivityLease(g)→ripple 尾 GhostClickRippleInternal |
| 6 | `(anonymous namespace)::CurrentDisplayFrames()` | 0x6e9a0，328B | GhostCollectFrames 全局写形（g_ghostFrames） | 值返 vector（CGGetActiveDisplayList+CGDisplayBounds 现收；push_back 外联 0x62368） |
| 7 | `ghost_geometry::SeedPosition(double,double,const DisplayFrame*,double*,double*)` | 0x724e8，T，232B | 内联于 GhostMotionBeginGlide/BeginTrackedFeedback（读全局帧） | 帧参传入+双出参（官方 BeginDirectFeedback 0x63748/0x63764 两分支形=负索引→nullptr 容忍） |

台账归属：1-4=exemption-ledger.tsv arc 桶（byref-batch16 §二 ③a/③d 已解决 19 枚外
遗余——批 20 落地 -fobjc-arc 后块布局面）；5-7=merged 桶（xuming-batch13 §六.6
「BeginDirectFeedback 一对二/SeedPosition 带帧参/CurrentDisplayFrames 全局写形 vs
值返」登记）。**SessionStrokeForFill 8bit 舍入面=§六.6 终裁有意不改，本批不触**。

## 二、改动面清单（交付件=batches/b21-f4-behavior-capture-batch21.py，anchor+--check，8 ops 全单锚）

| # | 锚 | 生成器位点 | 改动 |
|---|---|---|---|
| 1 | PB01 | IMPL PipRunOnMainSync 体（原 :11246-11263） | `#if DRORA_PIP_HOST_HELPER/#else/#endif` 双形态→官方 0x83650 同文单形态（`isMainThread?直调:dispatch_sync`）；ghost TU 副本经 `_integ_cabi_ghost_gate` 单一真源自动同文 |
| 2 | PB01b | 同上注释尾段 | 双形态编译开关说明段→形态收口注（可达面恒主线程实证引据） |
| 3 | PA02 | releaseVerifiedCaptureResourcesOffMain 尾块 | 空 async 块→三强捕获 `(void)cfg;(void)filter;(void)win;` 持有至块析构+空 `@autoreleasepool` 池壳 |
| 4 | GS03 | GhostCollectFrames 前 | 匿名 ns 暂闭/复开+顶层面 `namespace ghost_geometry{struct DisplayFrame;SeedPosition(帧参+双出参)}`（体内数学=旧内联逐字） |
| 5 | GC04 | GhostScreenIndexForPoint 前 | `__attribute__((used)) CurrentDisplayFrames()` 值返现收（used 防内联消除，RenewActivityLease@0x5eeb4 先例）+BeginDirectFeedback 前置声明 |
| 6 | GG05 | GhostMotionBeginGlide 体 | 管线本体→`BeginDirectFeedback(g,tx,ty,false)` 调用；env 形 `GhostStartPumpTimer(env)` 留包装层（官方 0x63810 uv_timer_start 位的宿主面差异）；调用面/调用序零改动 |
| 7 | GB06 | EnsureGhostInit 定义前 | `__attribute__((used)) BeginDirectFeedback(GhostGroup&,double,double,bool)` 定义（官方管线逐位；EnsureGhostInit→现收帧点入选帧（无命中回退首帧=本仓既定主屏 0 回退，官方 -1→nullptr 形为 §六.6 已登记分歧不捎带）→SeedPosition→SnapTo→MoveTo→Attach+Update→ripple 尾） |
| 8 | MK07 | 生成器尾 | `[F4B21-APPLIED]` 标记（weme WM04 先例） |

**[T] 块名形探针**（/tmp/batch21-f4/probe/，同旗编译 -fobjc-arc/arm64/SDK26.2/-O2）：
probe_a.mm（三强+(void)+池壳）→ `ea8_32s40s48s` copy+destroy **双名全中**；
probe_b.mm（官方同文）→ `ea8_32b40r`+`ea8_32s40r` **双名全中**。

**行为面安全审（离主死锁面）**：PipRunOnMainSync 全调用面实测恒主线程——pip TU
7 调用点全 NAPI 面（JS 线程=宿主主线程）；ghost TU 副本消费面=gu-cabi C-ABI（
bg_input worker 发布链 PublishGhostMove/Click@background_input_macos.mm:1640/1652
经 `dispatch_async(main)` 死信/泵缝，不落本函数）；VerifiedPipStartWorker Execute
纯 CG 面不调用（pip_window.mm:5506-5508 注在案）。离主分支=node 宿主不可达死码
（官方二进制本函数零调用点同形）；arcP2 off-main 注入例实证死锁面仍在（见 §四）。

## 三、演练记录（沙箱 /tmp/batch21-f4 + drill，全链路实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| repo 现场 | `python3 batches/b21-f4-behavior-capture-batch21.py generate-mac-rebuilt.py --check` | **=0**（8/8 锚按序全命中；未应用态，整合员应用） |
| 基线构建 | sandbox node-gyp configure+`make -C build ax_native_mac_rebuilt.node` | 0 error；base.node 1,037,672B（与 repo 现役差 32B=链接时间戳已知族）；**136 导出** |
| 沙箱应用+生成 | 批脚本应用→`generate-mac-rebuilt.py`→`--verify` | 8/8 ops；7 TUs 重生成；--verify **7 文件逐字节 OK**（136/136/0 自报） |
| NEW 构建 | 同 make 命令 | 0 error（warning 均先在族）；1,038,040B；**136 导出**（node require 实测） |
| 七枚清零 | `nm -p NEW \| grep` 七名 | **7/7 实名在位**（含 SeedPosition=T 外部链接形）；旧 extra 对 32s40b48r/32s40s48r 计数=0（退役） |
| canon 差值 | nmdiff19.mjs 同会话双侧（official vs base→new） | official-only **140→133（−7，逐枚=§一清单，0 新增 missing）**；ours-extra **288→286（−2=旧块布局位移对退役，0 新增 extra——vector<GhostFrame> push_back 全内联实证）**；清单落盘 miss-{pre,new}/extra-{pre,new}.txt |
| 缝除面 25 | seam25-before.txt（F1 同源清单）精确名双侧 | **presence-diff=0（25/25 双侧在位）**；位移记档（+0x34c~+0x4b0 布局带，如 `vector<__strong DroraPipController>…D1` 0x5e308→0x5e654；`ea8_32c40` 对 0x37de8→0x37de8 不动） |
| 批次脚本语义 | drill：fresh --check(0)→apply(0)→applied --check(0)→reapply(**3**)→篡改锚 --check(**2**) | 全过（exit 0/0/0/3/2 实测） |
| 二次应用一致 | drill 双独立应用 cmp+生成器与沙箱 cmp+重生成 --verify | 双应用生成器 **BYTE-IDENTICAL**；drill≡sandbox **BYTE-IDENTICAL**；重生成 7 TUs 逐字节稳定 |
| repo 零写 | `cmp drill/gen-pristine.py <repo 生成器>` | **逐字节同**（会话前后 repo 未动，仅新增交付两文件） |

## 四、受控 E2E（全可循迹，四级证据；不真实注入（受控 E2E 除外）、不碰剪贴板）

| 门 | 命令/口径（本会话实测） | 结果 |
|---|---|---|
| a) probe 严格态 | `node probe-matrix-v2.mjs <addon> probe-out/<side>-<r>.json 650` 六跑（off/base/new×A/B，Finder 650 活靶） | **D(new-A,base-A)=0 格、D(new-B,base-B)=0 格**；自噪 new/new、base/base、off/off 全 0；对官方差集 base 6 格=new 6 格**逐格同**（净新增=0） |
| b) 26 例 E2E | `node /tmp/batch20-arc-mrc-pip/work/run-e2e-26.mjs <addon>` | **[I] 环境阻塞**：屏幕锁定（CGSSessionScreenIsLocked=1，两次相隔 20s 实测）自门拒跑——双侧同拒（不产出单侧判定）；解锁后可复核。锁态同源解释 lifecycle 门 pngTrue=0/窗数 24（批 20 时点 13/30）：**base 同判**（§b'），非产物差 |
| b') ghost lifecycle | `node /tmp/batch20-arc-ghostbg/lifecycle-ghost-30.mjs <addon> <pngDir> 30`（NEW+base 双侧） | 双侧同判：30 轮 **bad=0**、winCounts=[24] 恒定（winStrictGrow=false）、sessPostUniq=[1]（会话组逐轮回收）、selftest 三枚逐字节稳定、rssΔ2.4/2.3MB；pngTrue=0 双侧同（锁态环境面，批 20 [13]/30/30 为解锁时点值） |
| c) 泄漏取证 | `leakprobe.mjs 8 churn`（NEW+base，SNAP 握手→leaks/heap） | NEW：snap0 187 枚/9,376B→snap8 192 枚/9,600B；**base：189/9,472→192/9,600 同带回落**；**pipNodes=0 全快照**（控制器/OneShot 不在泄漏清单=可达非孤儿，块 A 三强捕获无环无泄漏证）；heap（single3 HOLD）：DroraPipController=3/3 轮（≈+1/轮=批 20 已登记无泵宿主主队列死信面，斜率同）、quiescent leaks 192/9,600B 持平 |
| d) 回环专项 | `node single3.mjs <NEW>`（+HOLD 复跑） | 3 轮 stack=1↔0 全零复、复活正常、exit 0 |
| e) churn 零崩 | `nohup node churn200b.mjs <NEW> &`（200×2） | **CHURN-DONE：400 轮零崩零 WARN（grep WARN=0）零残留进程**（pgrep churn200b/leakprobe 空） |
| f) NSZombie | `NSZombieEnabled=YES` churn-ghost 200+lifecycle 30 | 两轮 **bad=0/exit 0**（零 "message sent to deallocated" 命中——命中即 abort 非零退出） |
| g) ghost churn | `node churn-ghost.js <NEW> <dir> 200`（+NSZombie 复跑） | **CHURN-GHOST PASS ×2**（bad=0、sessionCount=1、rss 72MB） |
| h) arcP2 注入例 | minirepro /tmp/batch21-f4/minirepro/（受控 E2E 豁免：同文双形态+dealloc 线程探针+off-main 观测窗） | ①直调支回调抛出：old=caught-in-caller ArcP2 / new=caught-in-caller ArcP2 **逐字同判**（前置考证对照：两形态直调支文本逐字同）；②**池边界差异面**：old-release dealloc×3 全 main=1（作用域尾）vs new-release dealloc×3 全 main=**0**（utility 队列块析构=官方离主释放语义落地），各恰 3 次无泄漏无重复释放；③off-main 前置考证再现：官方形 dispatch_sync(main) 自 worker **3s 无返回**（无泵宿主死锁面在案=离主分支不可达性的反面实证，全 E2E 零挂起=可达面恒主线程背书） |
| i) merged3 数据流 | merged3.mjs：init→move（首放 seed）→120/420ms×2 拍→moveTarget→ripple，ghostState 全键+windowFrames 逐字节双侧 | **s1/s2/s3/s4/fr 五快照 base≡new 逐字节同**（DisplayFrame 数据流+反馈渲染管线等价——现收帧+SeedPosition 帧参路径产出同位形） |

## 五、关键取证（[S]/[I]/[T]/[E]）

1. 官方块 A 形 `[S]`：invoke 0x7ff24=PoolPush→PoolPop（0x94a64/0x94a58 桩经间接
   符号表解析定谳）；copy/destroy=objc_retain×3/objc_release×3（0x94b18/0x94b0c），
   dispatch_async(0x94608) 于 +0xd8 队列槽。
2. 官方 PipRunOnMainSync 形 `[S]`：0x83650-0x83724 逐位（isMainThread 直调 blr/
   dispatch_sync 0x94674/byref forwarding 读果/_Block_object_dispose(8)）；
   Int64 变体死码 block_invoke@0x90b78（不在缺面=canon 在册豁免）。
3. 块名形探针 `[T]`：/tmp/batch21-f4/probe/{probe_a,probe_b}.o nm 四名全中。
4. 泄漏/生命周期 `[T]`：§四门 c/d/e/g/h 快照与日志在盘（leaks/new3|base3、
   churn200-f4.log、single3-hold.log）。
5. 环境态 `[I]`：屏幕锁定（两次实测）阻塞 26 例门与 renderPng/窗数面——base
   同判双侧同拒，解锁后以同命令复核即可；剪贴板零接触（无 P5 类用例执行）。
6. 离主不可达性 `[E]`：§二调用面枚举（源码逐点）+§四门 h③ 死锁面反面实证+
   门 e/g 600 轮零挂起。

## 六、回滚说明（8 锚独立，单批整体回滚）

反转=按 OPS_META new→old 逆放（PB01/PB01b 复原双形态、PA02 复原空块、GS03/GC04/
GG05/GB06 三枚拆分退役、MK07 标记删除），随后 `python3 generate-mac-rebuilt.py`
重生成+node-gyp 重建（--verify 7 文件门自动复位）。域间零耦合：不触碰 waitstate/
weme TU、桥、主 TU 其余文本；sibling 批（multitu-form 等）锚面独立。

## 七、移交登记

1. **[整合员]** 应用本批（repo `--check`=0 就绪）后重建：136 导出面不变；canon
   口径 official-only 预期 **140→133**（arc 桶 4+merged 桶 3 双清零入账）、
   ours-extra **288→286**（块布局位移对退役，零新增——本会话同会话双侧差值据）；
   产物 sha 随构建异重钉（第九十一轮）。
2. **[整合员]** 账簿出账 7 行：arc 桶 4 行（①③a/③d 布局面随全域 ARC 落地收口）
   +merged 桶 3 行（BeginDirectFeedback/CurrentDisplayFrames/SeedPosition）——
   以 miss-new.txt 双侧 mangled join 实测为准。
3. 先在面登记（不属本批）：无泵宿主主队列死信块 +1 控制器/轮（MRC/ARC 同斜率，
   批 20 §八.3 在案）；ScreenIndexForPoint 负值→nullptr 官分歧维持（kuaizhao
   让渡面，域边界禁触）；SessionStrokeForFill 8bit 舍入面终裁不改。
4. 环境待复核 `[I]`：解锁后复跑 run-e2e-26.mjs（双侧）+lifecycle renderPng 面。
5. 本批交付物两文件：`batches/b21-f4-behavior-capture-batch21.py`+本 md。
