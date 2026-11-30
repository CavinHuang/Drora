# byref-batch16.md——施工3·块码补齐域台账（批次 16，2026-11-22）

任务面：A=短码块 5 对 10 枚（copy/destroy helper，官方名/地址/字节见甄别表）+
B=byref .NNN 3 对 6 枚豁免确认。**本批终裁=全 16 枚豁免申请，零施工**
（生成器零语义改动，仅尾部登记标记 1 op）。施工域=沙箱 /tmp/batch16-byref
（repo 生成器禁触；repo 仅写本 .py/.md 两文件）。

## 一、总裁定与依据链

10 枚短码块目标名前缀均含 `a`（`ea8_`）；s/w 捕获码同为 ARC 专属。三重独立证据：

1. **同仓终裁先例（从先）**：`batches/buhuo-batch15.md` 台账二行 33/38/39/40/44/
   45/58/59/60/61（=本批 A 部全部 10 枚，逐枚 ✗旗门）+ 取证③：clang CGBlocks.cpp
   `getCopyDestroyHelperFuncName` 的 `a`=ObjCAutoRefCountExceptions（需 -fobjc-arc
   TU）；全文件 ARC 迁移面实测 631 error/约 330 行——跨批行为面决策非本域权限
   （gongren-batch14 §3.1 定谳同源），移交方案师=§五.1 专项「ARC 迁移批」。
2. **本会话独立复核 [T]**（/tmp/blktest/t1-t4.mm，`xcrun --find clang`＝Apple
   clang 17.0.0，`-isysroot $(xcrun --show-sdk-path) -fblocks -mmacosx-version-min=11.0`）：
   - t1：MRC 单 id 捕获 → `___copy_helper_block_e8_32o`；+`-fobjc-arc` →
     `___copy_helper_block_ea8_32s`（**①官方对名逐字节复现**）；
   - t2：ARC 下 `__weak` 捕获 → `ea8_32w`（**②**）、三 strong → `ea8_32s40s48s`
     （**③**）、strong+weak → `ea8_32s40w`（**④**）；
   - t3：ARC 下 `bool(^block)(void)` 捕获+`__block bool` → copy `ea8_32b40r` +
     destroy `ea8_32s40r`（**⑤官方不对称双名逐字节复现**）；同源 MRC 档 →
     `e8_32b40r`/`e8_32b40r`（对称、无 a）——**⑤即使翻 DRORA_PIP_HOST_HELPER
     开关也不收敛**；
   - t4：MRC 显式 `__attribute__((objc_ownership(strong)))` → 仍 `e8_32o`
     （声明级不可达，与 muban-batch13 probe8 先证一致）；
   - 单 `-fobjc-arc-exceptions` → clang 报 unused argument，仍 `e8_32o`
     （与 buhuo 取证③一致）。
3. **官方确系 ARC 编译 [E]**：off-disasm 0x3fcc4/0x3fccc 等为 `bl _objc_release`
   C 函数桩（编译器 ARC 生成面），非 MRC `objc_msgSend$release` 消息；官方 byref/
   helper 族全套 ea8/s/w 码。

任务书 A 部机制预设「改捕获声明即可成短码」与上述终裁矛盾（MRC 下 s/w/a 三码
均不可发射）——按同仓终裁从先，逐枚豁免申请，不强造假块（安全铁律）。

## 二、A 部 5 对 10 枚逐枚甄别表

（join=双侧 `nm -p | grep -c " <真名>$"` 精确名实测；地址/字节=missing.txt 台账）

| # | 官方名 | 地址/字节 | join off/ours | 官方宿主块（邻域实证） | 我方宿主在位性 | 裁定与门 |
|---|---|---|---|---|---|---|
| ①a | `___copy_helper_block_ea8_32s` | 0x62a4c/8B | 1/0 | `___ghost_cursor_show_focus_rect_block_invoke`@0x628ac（helpers 紧随） | **无**：我方 nm 全库无 ghost_cursor_show_focus_rect 面（仅 begin_action_session_impl） | **豁免**：双重门=宿主模型差（父函数 `ghost_cursor_show_focus_rect`@0x61c28/1856B=adjudicated228.tsv C-cabi host-model exempt 批15 终裁）+a 旗门 |
| ①d | `___destroy_helper_block_ea8_32s` | 0x62a54/8B | 1/0 | 同上 | 同上 | 同上 |
| ②a | `___copy_helper_block_ea8_32w` | 0x747d8/12B | 1/0 | 前邻 `ImageHasVisiblePixels`@0x74664（off-disasm 118710 行区：纯 CGContext 无块机制）→宿主 invoke -O3 内联消名；32w descriptor ×3（_48@0xb4ec0/_56@0xb50f0/_80@0xb50c0）共享本 helper 对；官方 weak 块宿主域实证=`scheduleWindowIdCaptureForGeneration:`@0x73600 含 __NSConcreteStackBlock+objc_initWeak+objc_copyWeak（0x73680-0x737c8） | 同域方法在位（0x9c78）；块捕获=MRC o 形（生成器行 10846 先例：MRC 禁 __weak，DroraWeakRef runtime C API 复刻） | **豁免**：w 码=ARC 专属 [T] t2 |
| ②d | `___destroy_helper_block_ea8_32w` | 0x747e4/8B | 1/0 | 同上 | 同上 | 同上 |
| ③a | `___copy_helper_block_ea8_32s40s48s` | 0x7ff38/48B | 1/0 | `___57-[ZcPipController releaseVerifiedCaptureResourcesOffMain]_block_invoke`@0x7ff24 | **在位**：`___60-[DroraPipController …]_block_invoke`@0x13844（57/60=Zc→Drora 长度前缀，canon 基线已知残差） | **豁免**：**捕获集合已在位同构**——我方 helper=`e8_32o40o48o`@0x13874/0x138c0，三 ObjC 指针@0x20/0x28/0x30 与官方 s/s/s 同偏移同数量（生成器载体 :16122-16136 cfg/filter/win 三元块），差距纯为编译旗 |
| ③d | `___destroy_helper_block_ea8_32s40s48s` | 0x7ff68/48B | 1/0 | 同上 | 同上 | 同上 |
| ④a | `___copy_helper_block_ea8_32s40w` | 0x82968/48B | 1/0 | `___94-[ZcPipController startWithVerifiedWindow:…]_block_invoke.173`@0x82894 | 方法 `-[DroraPipController startWithVerifiedWindow:…]`@0x13ec8 在位；**无任何** `___94-[…]_block_invoke` 族符号（块字面量 invoke -O3 内联消名；我方编号族 .238/.331/.335/.342/.1620/.1623/.1625 无一落此宿主名） | **豁免**：三重门=.173 TU 匿名实体序（同 B 部天花板）+s/w 码 ARC 专属 [T] t2+invoke 消名 |
| ④d | `___destroy_helper_block_ea8_32s40w` | 0x82998/40B | 1/0 | 同上 | 同上 | 同上 |
| ⑤c | `___copy_helper_block_ea8_32b40r` | 0x90b10/60B | 1/0 | `____ZL16PipRunOnMainSyncU13block_pointerFbvE_block_invoke`@0x90adc；同块 descriptor=`___block_descriptor_48_ea8_32bs40r_e5_v8?0l`@0xb53f0（copy 编 32b+40r/destroy 编 32s+40r；off-disasm：copy `_Block_object_assign` w2=7(b)@0x20+w2=8(r)@0x28，destroy `_Block_object_dispose` w1=8(r)@0x28+`objc_release`(s)@0x20——官方全库无 `___destroy_helper_block_ea8_32b40r`，禁按对称名 join，遵任务书） | **在位且唯一精确名匹配**：`____ZL16PipRunOnMainSync…_block_invoke`@0x4b108；我方 helper=`e8_32o40b48r`@0x4b164/0x4b1b0（node 形态 3 捕获 grp=o@32/block=b@40/ok=r@48）；生成器载体 :11584-11602（#if DRORA_PIP_HOST_HELPER 双形态开关） | **豁免**：三门=(a) a 旗——MRC 同源编译实测发对称 `e8_32b40r` 对 [T] t3 MRC 档；(b) 官方 helper 形态=dispatch_sync，无泵 node 宿主 off-main 必死锁（生成器 [S] 分析 :11566-11578，VerifiedPipStartWorker AsyncWorker 线程为真实 off-main 调用方）；(c) 布局预对齐（buho §五.4 去 o 捕获→b@32/r@40）须重构无死锁承载块且**零名收敛**（仍 e8 非 ea8）——随 ARC 批 |
| ⑤d | `___destroy_helper_block_ea8_32s40r` | 0x90b4c/44B | 1/0 | 同上 | 同上 | 同上（s 码=ARC 专属，buhu §五.5 同款登记） |

## 三、B 部 byref .NNN 3 对 6 枚豁免确认（复核维持）

**裁定原文（buhuo-batch15.md 取证⑤）**：「byref .689/.690/.723/.724/.731/.732
（行 15/43/56/57/70/71）：clang 匿名实体 TU 序号（我方 unnumbered+.1135/.1136 族），
TU 全序重排不可局造——gongren §3.2『TU 序号差』先例天花板（另有 a 旗门）。」

本会话复核实测留档（2026-11-22，双侧 `nm -p`）：

| 项 | 官方 | 我方 |
|---|---|---|
| byref 全库符号 | 10 枚=2 无编号对（`___Block_byref_object_copy_`@0x4fb10/@0x89dd8、`_dispose_`@0x4fb24/@0x89de4，双 TU 同名共存）+3 编号对（.689/.690、.723/.724、.731/.732） | 2 枚=1 无编号对（0x262b4/0x262e0） |
| 无编号对 canon 吸收态 | 4 枚不在 official-only（Set 语义被吸收）；ouronly byref=0 | ✓ |
| 编号匿名实体族 | `.173/.175/.176/.177`（TU-A）+`.478/.480/.482`（TU-B，宿主=`CaptureWindowImageViaSCEjdi…_block_invoke`）+byref `.689-.732`（TU-B 同计数空间） | `.238/.331/.335/.342/….1620/.1623/.1625`（单 TU 一族，同宿主=CaptureWindowImageViaSCEjdi） |
| 同宿主编号差 | .478/.480/.482 | **.1620/.1623/.1625**（TU 计数差≈1142 匿名实体） |

**可局造性排查（任务②，负结论）**：`.NNN`=同 TU 同基名（`___Block_byref_object_
copy_`）实体计数序；局造 `.689` 须先垫 688 枚 byref 实体=强造假块（铁律禁止），
且掀翻全 TU 匿名实体计数（现匹配 `.1620` 族与全部无编号对有回归风险）——
**无可局造路径，不自行施工**，豁免维持。multiTU 4TU 结构佐证（豁免⑥同源）：
官方编号族两分序（.173-.177 与 .478-.732）vs 我方单 TU 单序。

**移交（任务③）**：请整合员回写 adjudicated228.tsv C 桶（本 6 枚）并对平账簿——
差距面可施工 D 原含此 6 枚与批次15 终裁矛盾，按同仓终裁从先。

## 四、回归断言实测（必验项）

| 断言 | 命令/口径 | 结果 |
|---|---|---|
| canon 无回归 | nmdiff15.mjs（v2 冻结口径）官方 vs 沙箱终态产物 | official-only **188 枚/49,704B**、ours-extra **237 枚/62,812B**＝基线（基线=本会话修前对 repo 产物同法实测） |
| 逐枚清单差分 | `diff` missing.txt/extra.txt 终态 vs 基线快照 | **双 diff 空（byte-identical）——净差 0，无基线外新增名** |
| 无编号 byref 4 枚 | 终态 nm `grep Block_byref` | 仅 `0x262b4 ___Block_byref_object_copy_`/`0x262e0 ___Block_byref_object_dispose_`——**编号未激活**，Set 吸收态维持（不在 official-only） |
| 16 枚逐枚 join | `nm -p | grep -c " <真名>$"` 双侧 | 全 16 枚 off=1/ours=0（豁免登记态，与修前一致，零回归零收敛） |

## 五、演练记录（沙箱 /tmp/batch16-byref 全链路）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 沙箱搭建 | cp -R reverse → /tmp/batch16-byref/…；cp -R node-addon-api → node_modules/ | ✓ |
| 基线构建 | `python3 generate-mac-rebuilt.py` → `node-gyp configure` → `cd build && make Release/ax_native_mac_rebuilt.node` | 生成器自报 **136 exports/136 implemented/0 placeholders**；`node -e require` 实测 `Object.keys=136` |
| 基线度量 | nmdiff15.mjs（沙箱产物） | 188/49,704B+237/62,812B（与 repo 产物完全一致=确定性符号面复现）；快照 missing/extra 基线 |
| 应用 | `python3 batches/byref-batch16.py <沙箱生成器>` | applied 1/1 ops + witnesses 2，exit 0 |
| 再生再建 | generate → make → require | 136/136/0 自报；`Object.keys=136`；生成 .mm 与 repo 基线 .mm **diff 0 行**（标记仅 python 尾注释死区，零语义面） |
| canon 探针净差 | nmdiff15.mjs 终态 vs 基线 | 188/237 不变；missing.txt/extra.txt **双 diff 空=净差 0** |
| 二次应用 | 再跑 applier | exit 3；生成器 sha256 前后一致=**逐字节一致** |
| --check（已应用） | applier --check | exit 0（标记+2 证人锚全在位） |
| --check（fresh 未应用） | 对 repo 现行生成器拷贝 --check | `check OK: 1/1 ops + 2/2 witnesses` exit 0（锚对现行基线有效） |
| 锚失配路径 | 对占位文件 --check | `WITNESS-FAIL … exit 2`（证人门先拦） |

构建确定性附注 [T]：同一 .mm 字节三次全量构建得三个 .node sha256（8339fde5/
6da2d8f5/6953e360；仅重链则稳定）——编译阶段非确定性（非符号字节面）；**三次
产物 `nm -p` 名+型全列表 diff=0 行**，canon 符号面不受影响。repo 钉扎产物
（ax_native_mac.node 955,304B/sha 3f5ee520…@build-cua-helper-app.mjs:403）未触碰。

## 六、锚清单（1 登记op+2 证人锚，均唯一命中）

- OPS `BYREF16-REG-tail-marker`：锚=`# [SHOUWEI15-APPLIED] 形态收尾域批次15：…
  os_log 9→13`（生成器尾标记区，与 RIZHI14/SHOUWEI15 同位惯例）→ 追加
  `[BYREF16-APPLIED]` 登记注释（python 死区，零语义面）。
- WITNESS `W1-piprunt-onmainsync-dualform`：`#if defined(DRORA_PIP_HOST_HELPER)`
  （⑤宿主双形态开关在位性——豁免前提）。
- WITNESS `W2-releaseverified-3cap-block`：`dispatch_async(…QOS_CLASS_UTILITY…, ^{ [cfg
  release]; [filter release]; [win release]; });`（③宿主三元捕获块在位性——
  「捕获集合已在位同构=纯旗差」实证前提）。
- 证人失配=exit 2（豁免前提变动须重验；未来 ARC 批落地改写这些位点时本批豁免
  登记须随批复审）。

## 七、移交登记

1. **[整合员]** A 部 10 枚+B 部 6 枚=16 枚豁免回写 adjudicated228.tsv C 桶；
   差距面可施工 D 桶与本裁定冲突项（A 部 10 枚+B 部 6 枚）按同仓终裁从先移出。
2. **[方案师]** 解锁=A 项「ARC 迁移批」（buhuo §五.1）：-fobjc-arc + 631 error
   位点迁移（行为面重验+探针矩阵全绿门）；A①对另需宿主模型批（ghost_cursor_show_
   focus_rect C-cabi 面先行）；A④另需 TU 匿名实体序策略（同 B 部天花板）。
   A⑤布局预对齐（去 o 捕获→b@32/r@40）随 ARC 批一体做（本批证零名收敛+死锁
   风险故不动）。
3. **[多 TU 域]** B 部天花板=单 TU vs 官方 4 TU 匿名实体计数序（gongren §3.2）；
   若未来立第二 TU（ARC 或其他），须全量回归本批回归断言四项+`.1620` 族与
   无编号 byref 吸收态。
