# arc-mrc-ghostbg-batch20.md——ARC 低危双域试点台账（批次 20，2026-11-22）

任务面：ghost_cursor+background_input 两在位 TU 翻 -fobjc-arc（批次 19 duotu
已拆独立 TU——本批「在位翻旗」：TU 文件不动，编译旗经按域静态库组承载，
waitstate_arc/weme_arc 先例扩展）。施工域=沙箱 /tmp/batch20-arc-ghostbg
（repo 生成器/binding.gyp/产物本会话零写——交付物仅本批两文件）。

## 〇、第 0 步基线现场重钉（五件实测）+漂移项登记

| 件 | sha256（全长实测） | size | mtime |
|---|---|---|---|
| native/ax_native_mac.node | 15ec080da961f4c0c281d42d0ad258c1af1c583f2b810a9f387738f4f67caa82 | 1,000,824B | 2026-11-22 19:28:34 |
| native/reverse/build/Release/ax_native_mac_rebuilt.node | 15ec080d…caa82（同上） | 1,000,824B | 19:25:03 |
| dist-cua-helper/Drora Computer Use.app/…/ax_native.node | 15ec080d…caa82（同上） | 1,000,824B | 19:48:05 |
| /tmp/batch20-sdkpin/base/ax_native_mac.node | 8faae0a624e010f619585090e6a26b1ddf6daacd56c8e69d0acbc0b556e77291 | 960,776B | 16:48:28 |
| /tmp/batch20-sdkpin/new/ax_native_mac.node | 8987ccb997bb6906d268e3ac21a3bc1518b61ce2525ba54c9c11e3c7861ce947 | 960,776B | 16:49:56 |

现测=任务书「本会话三轮实测」组（15ec080d 家族+8faae0a6/8987ccb9）逐字复现；
评审轮主张（028673073c/c3db3d49/001d41fe）仍未复现——「89 轮钉扎 15ec080d
vs 现测」两组主张互斥**漂移调查项单列在案**（本批不裁决、不碰三副本），按任务书
指示登记后施工。本批沙箱基线构建（base.node，1,000,696B）为同环境对照件，
与三副本 1,000,824B 差 128B=adhoc 签名/链接时间戳已知族。

## 一、域内内存管理语义审（施工前置审计）

- **bg_input TU**：`retain]`/`release]`/`autorelease]` 逐面 grep=**0/0/0**——
  域内零 ObjC 手动引用计数；CFRetain×4/CFRelease×15 全为 CF 面
  （CGEventRef/AXUIElementRef/CFArrayRef——ARC 不管 CF，合法保留）；
  无 @implementation/@interface；块字面量 2 枚（dispatch_async，__block bool
  纯值捕获）。**纯翻旗零代码改**（GB11 前言注除外）。
- **ghost TU**：手动 RC **8 release+6 retain 位点**（下表 GB01-GB07 全列）+
  gongren14 变体块面 Block_copy/Block_release（仅 GONGREN_BLOCK_SELFTEST
  变体构建编译）；CFRelease×4（CFArrayRef 快照×2+PNG 写路径 CFData/CGImageDest
  ×2）合法。ARC 下 `[x retain]`/`[x release]` 为硬错——全部退役重写。
- **跨 TU 所有权接口**：ghost/bg C-ABI 22+15 枚与外联助手面全为纯值/指针参数，
  无 ObjC 对象跨 TU 移交（GhostGroup/GhostScreenWindow 均 TU 私有，header 仅
  函数声明）——翻旗零桥接需求。

## 二、改动面清单（GB01-GB13 生成器+GY01 binding.gyp）

| # | 锚 | 文件 | 改动 |
|---|---|---|---|
| 1 | GB01 | 生成器 | RebuildScreenWindows fxLayers 拆层 `[l release]` 退役（clear() 析构承载） |
| 2 | GB02 | 生成器 | RebuildScreenWindows 窗对 `[sw.view/win release]` 退役（__strong 成员析构承载；析构序=逆声明序 view→win 与原手动序一致） |
| 3-6 | GB03-06 | 生成器 | BuildGroupLayers 五对 `[g.X release]; g.X=[y retain];`→`g.X=y;`（释旧保新等价） |
| 7 | GB07 | 生成器 | GroupFxLayer 强槽 `=[l retain]`→`=l;` |
| 8 | GB08/09 | 生成器 | GhostGroup 渲染指针/GhostScreenWindow 成员注释 ARC 化（结构体门：__strong 成员+vector<__strong CALayer*> 承载登记） |
| 9 | GB10/11 | 生成器 | ghost/bg TU 前言 ARC 编译注（生成面） |
| 10 | GB12 | 生成器 | gongren14 变体块面 Block_copy/release→`[b copy]`/作用域释放（变体构建面，产面零差） |
| 11 | GB13 | 生成器 | 尾部 [GHOSTBG20-APPLIED] 标记 |
| 12 | GY01 | binding.gyp | 三静态库目标（bg_arc/ghost_arc 带 -fobjc-arc，旗面/SDK 26.2 钉扎与主目标逐字同；pip 无旗纯拓扑承载）+主目标 deps 五库序 bg→ghost→pip→waitstate→weme+sources 收敛单 ax_macos.mm |

**pip 同库化的实测依据（初始化序门，本批最关键工程决策）**：全 MRC 拓扑探针
A（bg/ghost 库化、pip 留主目标）实测 __mod_init_func 序漂移为
ax→TuInit1-3→pip→bg→ghost（/tmp/batch20-arc-ghostbg/probeA-build.log+符号化）；
探针 J（pip 同库化）恢复 **ax→bg→ghost→TuInit1-3→pip=基线序=官方域序**
（ax 0x522c8/bg 0x5ccfc/ghost 0x70b9c/pip 0x92954，官方 section size 0x20=4×8B
本会话实测）。ARC 终态构建 7 枚逐一符号化复核同序（§五门 f）。

## 三、账簿 arc 桶回收（nm 双侧实测，[T]）

翻旗后我方 t/T 面：**+11 新/−6 消隐**，其中 **8 枚=官方在册 arc 桶符号自然
现形**（arc-weme-batch21.md §八.4 预告的「ARC 迁移批落地」兑现）：

| 类 | 符号 | 官方在册 |
|---|---|---|
| 块 helper 对（a 旗） | `___copy/destroy_helper_block_ea8_32s`（ghost_cursor_show_focus_rect 块） | ✓ |
| 块 helper 对（a 旗） | `___copy/destroy_helper_block_ea8_32c64_ZTS…GhostVisibilityProbe` | ✓ |
| 块 helper 对（a 旗） | `___copy/destroy_helper_block_ea8_48c67_ZTSK…basic_string` | ✓ |
| strong vector | `vector<__strong CALayer*>::__append/__throw_length_error`（fxLayers 面） | ✓ |
| MRC 形消隐 | `vector<CALayer*>`（无 strong）×2+`e8_32c64`/`e8_48c67`（无 a 旗）×4 | —（官方本无） |
| ours-only 新增 | `__ZL17FocusBundleGateOk…`（bg 域 ARC 后外联化）+`ea8_32s40b48r`/`ea8_32s40s48r`（C-ABI 转发块捕获布局形，byref-batch16 B 部天花板族） | ✗（登记 ours-extra） |

canon v2.1 冻结件（/tmp/batch20-sdkpin/nmdiff19.mjs，9,539B/sha e8817737…，
本会话 sha 复核一致）同环境双侧实测：**official-only 165→157 枚/66,360→65,620B
（−8=arc 桶现形）、ours-extra 305→302 枚/89,660→89,280B**。绝对值与台账
在档 151/43,372B 不同=构建环境（本批沙箱 vs weme drill）已知族，同环境
base→ARC 增量为有效口径。

## 四、演练记录（沙箱 /tmp/batch20-arc-ghostbg+drill/drill2/drill3）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线 verify | repo 拷贝 `python3 generate-mac-rebuilt.py --verify` | 7 文件 OK/136 导出 RC=0（任务书基线口径复现） |
| 基线构建 | node 24.14.0+node-gyp 12.4.0（SDK 26.2 钉扎） | mac 目标 0 error，1,000,696B（win 目标 mac 上失败=既知族，weme 先例同） |
| 应用后生成 | `python3 generate-mac-rebuilt.py`（批脚本应用态） | 7 TUs/136 自报；--verify **7 文件门绿** RC=0 |
| 应用后构建 | rm build→configure→build | mac 目标 **0 error**；三 .a+1,018,504B（sha 3df7bc8d…d49d90）；target.mk `-fobjc-arc` bg/ghost 各 ×4、pip ×0 |
| 导出验收 | node require | **136**（ghost 22 键全列 node -e 实测） |
| 批次脚本语义 | drill①fresh --check(**0**)→②apply(**0**, 13/13+1/1)→③cmp 沙箱验证态（**gen+gyp BYTE-IDENTICAL**）→④applied --check(**0**)→⑤reapply(**3**)→⑥drill2 二次应用 cmp（**双文件一致**）→⑦篡改 GB01 锚 --check(**2**, ANCHOR-FAIL count=0） | 全过 |
| 脚本应用态再验 | drill2 gen 对沙箱 src --verify | 7 文件门绿 RC=0 |

## 五、行为验证门（探针严格态+lifecycle+E2E+churn+初始化序）

| 门 | 命令/口径 | 结果 |
|---|---|---|
| a) probe 同刻严格态 | `node probe-matrix-v2.mjs <addon> <out> 650` 六跑（base/new×A/B+base 自噪两跑，Finder 650 活靶同刻） | **D(new-B,base-B)=0 格**；D(new-A,base-A)=12 格**⊆ base 自漂格**（D(base-A,base-B)=同 12 格同向；D(new-A,base-B)=0、自噪 D=0——首跑 base-A 为活靶瞬态异类，new-A≡base-B≡self1≡self2 四件逐字节同）；组 3 ghost 只读面自述不画 UI（probe-matrix-v2.mjs:7 实读） |
| b) ghost lifecycle | `node lifecycle-ghost-30.mjs <addon> <pngDir> 30`（本批新写：22 枚现役导出全列——门/状态/move 族/show·hide/render/state 轮转+会话三枚增删+begin/end action+focus rect+selftest 三枚+PNG 写路径；/tmp/batch20-arc-ghostbg/lifecycle-ghost-30.mjs） | **双侧 PASS**：30 轮 bad=0、pngTrue=30/30、winCounts=[13] 恒定（回落带）、sessPostUniq=[1]（会话组逐轮回收无增长）、selftest 三枚 30 轮逐字节稳定、rssΔ2.8/4.8MB；**逐轮记录 ARC vs base 0/30 差**（rss/winCount 环境字段剔除后）；**PNG r0 双侧字节一致**（4,047B——:2553-:2557 CFData/CGImageDestination 写路径覆盖）；ghostShow=恒 false=headless 官方对齐形态（生成器 19143-19148 [E] 注）；ripples 90=3×30 累计不设门（官方同形批次3 在案） |
| c) churn 加压 | `node churn-ghost.js <addon> <pngDir> 200`（22 导出压缩轮转×200） | ARC **PASS** 230ms/bad=0/sessionCount=1；base PASS 同形；**NSZombieEnabled=YES 复跑 200 轮零崩+"message sent to deallocated" grep=0** |
| d) 受控注入 E2E | `node kb-e2e-retry.mjs --official <base.node> --self <ARC 产物>`（weme kb-e2e-noclip 副本+AX 瞬态 3×重试；受控目标 /tmp/cua-e2e-target CUA-E2E-Target.app 唯一 pid+title 硬校验+keyUpGlobal 清残留+P5-cmd-cv 剪贴板用例按纪律跳过） | **27 例 SAME/0 DIFF**（首跑 25 例 T1-P18 全 SAME+点名复跑 P19/T5 SAME）；G 系 14 例=**[I] 环境阻塞**（G1-G8 激活门 SKIPPED×8+G9-G14 captureApp 瞬态中止×6——official↔base 配对同断，非产物差；weme md §五门 b 同族）。注：双载我方两构建有 ObjC 类名冲突告警（DroraPip* 等），注入走 CGEvent 面不受影响，已登记 harness 形态限制 |
| e) 初始化序门 | `otool -s __DATA_CONST __mod_init_func` 前后+官方 | 基线 7 枚=ax→bg→ghost→TuInit1-3→pip（DroraTuInit=c4-assets-batch12 既有补发射，pip TU 内位次）；**ARC 终态同序逐位一致**（0x42b6c→0x4a158→0x5cd84→0x5da8c/9c/ac→0x76230 符号化）+官方域序 ax→bg→ghost→pip 同构（官方 0x20=4 枚；TuInit1-3=既有已知差非本批引入）；**探针 A 反证在案**（§二） |
| f) --verify+幂等 | §四 | 全过 |

## 六、回滚说明（级联规则遵守）

本批=ARC 域批链当前**链尾**（weme=batch21 首域在位，本批锚面建立在其应用态
之上；后续 pip/axmacos 域批尚未落地）——按任务书级联规则**链尾独立 revert
合法**。单批回滚=反转 GB01-GB13+GY01 十四锚（batch 脚本内 OPS_META/GYP_META
按 new→old 逆放即可），随后 `python3 generate-mac-rebuilt.py` 重生成（7 文件门
自动复位）+node-gyp 重建。若后续域批（pip/axmacos）已落地则**禁止单 revert
本批**（其锚面以本批应用态为基——须逆序整体 unwind）。

## 七、移交登记

1. **[整合员]** 本批产物 1,018,504B（sha 3df7bc8d9a748b2b55c94f211a860c6567d69e5ac
   0bea5008853ca424dd49d90，链接时间戳已知族）重钉随整合轮；136 导出面零变化。
2. **[整合员]** 账簿 arc 桶 8 枚（§三表）随本批应用自然回收——ledger tsv 的
   arc 行处置（勾销/移档）由整合员按账簿纪律执行；ours-only 新增 3 枚
   （FocusBundleGateOk+ea8_32s40b48r/s40s48r）建议随本批登记豁免或后批收敛。
3. **[整合员]** §〇漂移调查项维持单列（本批三副本零触碰）；nmdiff19 正式
   重钉后以 v2.1 口径复跑登记。
4. **域序推进**：下一域批=pip_window（MRC 主目标剩 pip+ax_macos——pip 已
   迁无旗静态库，翻旗=目标内加 -fobjc-arc 单旗改动+域内 44 retain/107 release
   位点重写+ObjC 类 .cxx_destruct 面，高危域非低危）；末域=ax_macos（余量
   30 CFRetain/204 CFRelease/2 autorelease+4 release 位点）。weme md §八.4
   的「ghost/pip 批生命周期门升级为全量轮」——ghost 侧已由本批 §五门 b 兑现。
5. 本批交付物两文件：`batches/arc-mrc-ghostbg-batch20.py`+本 md（库内存量
   先例 batches/ 单层落位，同 arc-weme-batch21）。
