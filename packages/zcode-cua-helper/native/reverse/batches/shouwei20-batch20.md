# shouwei20（尾项合并+全量收口）ARC 迁移台账（批次 20，2026-11-22）——shouwei20-batch20.md

任务=批次 19 根因路线图主体：**MRC→ARC 全量迁移**。尾项合并=background_input/
ghost/pip/axmacos 四主 TU 余域一批并入 ARC 旗面（arc-weme-batch21 §八.4 的
域序分批计划由本批收拢为一步；weme/waitstate 两 ARC TU 先行在位不动）。主共因
闭合方向=官方 ARC 编译器自动管理 vs 我方手动 retain/release 代码（账簿 arc 桶
29 枚口径=a 旗 helper 对+except_tab+.cxx_destruct+共有函数体净差）。施工域=沙箱
/tmp/batch20-shouwei20（repo 生产文件本会话零写——mtime 19:2x/19:3x 全前于会话，
交付物仅本批两文件；生成器 119 op+binding.gyp 1 op=补丁脚本承载，整合员应用）。

## 一、开工盘点（首步全实测）

| 项 | 实测 | 判定 |
|---|---|---|
| 账桶重计（165 行无表头） | multitu-form 67/merged 29/arc 28/std-ceiling 16/multiTU 6/shuru-maintu 4/kuaizhao-yield 4/canon-echo 4/napi-deadcode 2/inline-cost-model 2/global-exempt 2/abi-tag 1=**165** | 与任务书基线逐字同 ✓ |
| canon 冻结件 | /tmp/batch20-sdkpin/nmdiff19.mjs 9,539B sha256 `e8817737f024…929989`（前缀复合） | 复核后才跑 ✓ |
| 批前双值（nmdiff19，官方 vs repo 产物 15ec080d） | official-only **165 syms/66,360B**、ours-extra **305/89,660B**（distinct 161/300） | 基线 ✓ |
| 「清零」断言基线 | TSV∖missing=∅ 且 missing∖TSV=∅（165=165 逐名 mangled join） | ✓ |
| 漂移调查 | /tmp/batch20-sdkpin/missing19.txt（19:36 存档）对现账簿 join 失配（TSV∖missing=67 全 multitu-form+missing∖TSV=49）=第八十九轮应用中态存档非当前态；fresh 重测双侧 ∅ 定谳 | 登记非门禁 ✓ |
| MRC 面盘点 | 生成器 retain]51/release]121/autorelease]5=168 行（ax_macos 4/ghost_cursor 14/pip_window 148/weme 注释 2；CF 族 318 处 ARC 合法不动） | 施工清单 ✓ |

## 二、改动面（补丁=batches/shouwei20-batch20.py，120 op=生成器 119+binding 1）

| # | 面 | 改动（生成器行号=批前快照） |
|---|---|---|
| GY01 | binding.gyp | 主目标 ax_native_mac_rebuilt OTHER_CFLAGS 增 `"-fobjc-arc"`（CLANG_ENABLE_OBJC_ARC 的 make 管线物理实现；xcode_settings 非映射项不达编译器，-fobjc-arc=waitstate/weme 既有同款） |
| ① | 异步生命周期对 | `[self/ctl retain];`+dispatch_async/after 块+`[.. release];`（含早退位）全撤——块强捕获承载（12902-15250 等 ~74 行） |
| ② | dealloc 退役×2 | OneShot（10948-10953）/PipController（12651-12674）整方法删除——官方 nm 零 `-dealloc` 发射、仅 .cxx_destruct 实证；stopDisplayLink/monitor/timer 停面归 stopOnUI 既有路径，四 dispatch 队列=strong ivar 随 .cxx_destruct，CGImageRelease(_pendingFrameImage) 停后 Corner 与官方同漏 |
| ③ | MRR setter 面 | `{[badge retain];[_completionBadge release];_completionBadge=badge;}`×2→强存；`{[_completionBadge release];…=nil;}`×2→`=nil;`；groupKey old-dance；ghost 组层 6 处（g.groupLayer/cursorLayer/badgeLayer/badgeTextBox/badgeTextLayer/fxLayers[idx]）`[old release];m=[new retain];`→强成员直存 |
| ④ | 弱单元×10→ARC 原生 | malloc+objc_initWeak/loadWeakRetained/destroyWeak 手工面（15346/15413/15471/15515/15554/15592/15636/15663+尾部）→`__weak DroraPipController *w…` 局部+块捕获（编译器生成 ea8 helper=官方家族宿主回迁主 TU）；timer cancel handler 退役 |
| ⑤ | CF/桥接 | `[app2 activateWithOptions:2]`×2（AXUIElementRef 接收者）→`[(__bridge id)app2 …]`；CVDisplayLink/event tap 回调 userInfo×2→`(__bridge DroraPipController *)`；PipSCKResolveSCWindow 宏桥转型→`__strong id *`；badge int 字面量 `(id)&`×2→`(__bridge id)&` |
| ⑥ | 局部持有对 | autorelease×4（pasteboard×2/return cfg/scFilter）、Block_copy×1（ARC 赋值自动拷贝）、`[[getter retain]]`×2、cfg/filter/win 保持对、PipStopAllPanels/stopTarget/victim 环 release、宏 5 展开 front-retain、prov/scWindow/testImage/area/mark/evicted 等局部 release 全撤 |
| ⑦ | ivar 注记 | DroraPipPanelContentView._controller→`__unsafe_unretained`（官方无 .cxx_destruct 实证=非 strong；防环） |
| ⑧ | 死代码编译位 | DroraWeakRef（dengdai16 零消费登记）slot+objc_* extern 双声明 unsafe_unretained 限定 |
| ⑨ | 巨串面 | CABI_ZONES 内 pip_stop_target victim release（\n 转义形）撤 |

## 三、战果（canon v2.1 冻结件实测，官方只读基准）

| 度量 | 批前（repo 产物） | 批后（沙箱 ARC 产物） | 变化 |
|---|---|---|---|
| official-only | 165 syms/66,360B | **140 syms/63,200B** | **−25 枚/−3,160B，零新增 missing**（arc∖base=∅ 实测） |
| ours-extra | 305 syms/89,660B | **288 syms/90,672B** | −17 枚/+1,012B |
| 「清零」断言 | TSV=165=missing 双侧 ∅ | **TSV′=165−25=140=missing 双侧 ∅**（mangled join 实测） | 账簿 25 行出账面 |
| ea8 helper 计数 | 我方 8/官方 32 | **我方 32=官方 32** | ARC 家族逐数对平 |
| .cxx_destruct | 我方 1（PipController） | 我方 2（+OneShot）=官方 2 | 对平 |
| -[... dealloc] 发射 | 我方 2 | **0=官方 0** | 对平 |
| except_tab（nm 计数） | 官方 606/我方 546 | 官方 606/我方 **626** | 差 60→−20（越过对平+20，登记） |
| 共有函数体净差（canon join，/tmp/sw20-sharednet.mjs） | −134,344B（823 common） | **−122,100B（848 common）** | 差收敛 12,244B；common +25 |
| 产物 | 1,000,824B（15ec080d） | 沙箱 1,037,752B（sha `63f00324…`）/drill2 1,037,832B（`10140970…`，80B 差=adhoc 签名已知族） | 向官方 1,088,928B 收敛 |

**25 行出账明细**（整合员执行，证据=本表+missing join）：
- arc 桶 **24 行**：libc++ strong-vector 8 枚全清（vector<__strong ZcPipController>×5+split_buffer×2+vector<__strong CALayer> __append/__throw_length_error——我方 plain vector 升 __strong 自动对平）+ea8 helper 16 枚（32s/32w/32s40w/32r 四对+ZTS 五对 c40/c64/c77/48c67——弱单元→__weak 与 C++ 捕获块对齐）；
- global-exempt **1 行**：`-[ZCodeOneShotStreamOutput .cxx_destruct]`（ARC strong ivar 自动发射；该行备注「随 ARC 迁移批」兑现）。
**arc 桶余 4 行**：`ea8_32s40s48s` 对+`ea8_32b40r/destroy_ea8_32s40r` 对=块捕获布局差（我方对应块多一 strong 槽位致 32s40b48r/32s40s48s 形异；官方 e8→我方 ea8 的 ours-extra 改名面同族）——留桶待捕获集收敛批。
**ours-extra 侧**：两 dealloc 出账+MRC `e8_` helper 族 **22 枚→0**（全数转 ARC `ea8_` 形：对平官方者随之出账，官方无者以新名留账）+plain vector 系 8 枚出账；新入账面登记（§六.4）。

## 四、行为等价验证（三重门全过，本会话实录）

| 门 | 命令/口径 | 结果 |
|---|---|---|
| a) probe-matrix-v2 同刻严格态 | `node reverse/probe-matrix-v2.mjs <bin> <out.json> 650` 六跑（off/base(repo 产物)/new(ARC)×A/B 同刻交替，Finder pid=650 活靶） | **D(new-A,base-A)=0 格、D(new-B,base-B)=0 格**；三自噪集 D(new,new)=D(base,base)=D(off,off)=**全 0 格**；A(new,off)=2 格（G2 selected_text_range 样本）⊆B(base,off)=同 2 格=先在差集；键集 632=632 对称、asym ∅——**净新增 0 严格态** |
| b) 受控真实注入 E2E 26 例 | `node /tmp/batch19-duotu/run-e2e-26.mjs <addon>`（批次 9 形态：自开 cua-e2e-target 测试窗+AXLabel 定位+注入读回；键盘 22+鼠标/AX 4；无剪贴板用例；锁屏态 nil=本会话解锁）双盲两腿 | base=**24/26 SAME**+2 DIFF（P2-press-return/P12-press-escape 官方 true/我方 false 读回同空=第八十九轮登记先在缺口）；ARC=**24/26+同 2 DIFF 清单逐字同**；两腿日志剥 pid 后 **17 行逐行 diff=0**——本批 E2E 零回归 |
| c) churn/lifecycle 零崩 | `/tmp/batch21-weme/lifecycle30.mjs`（30 轮）+`churn-warm.js`（WarmUp 200）+`churn-loop.js`（200×2） | lifecycle **bad=0、counts=[7]×30 持平、无单调增长 PASS**；WarmUp ok=200；churn 两轮 ok=200 err=0——零崩零异常 |
| c′) pip 真面板生命周期（追加） | `/tmp/sw20-pipcycle.mjs`（自开测试窗 pipStart→IsRunning→StackCount=1→SetActiveGroup→TaskCompleted→Stop ×30，双产物） | outcome 向量 `true,true,1,true,true,true` 30 轮恒定、base 与 ARC **逐字同**、零崩——dealloc 退役/弱引用重写的驻留-释放链实证 |

## 五、演练记录（补丁脚本全生命周期）

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `python3 shouwei20-batch20.py <gen> <gyp> --check`（fresh pristine 拷贝） | CHECK OK 120 锚全部在位唯一，RC=0 |
| 2 | 同（无 --check） | 120 ops applied+binding.gyp JSON 合法性验，RC=0 |
| 3 | `cmp` 补丁产物 vs 沙箱验证态 | **gen+gyp 双文件 BYTE-IDENTICAL**（补丁精确复现已验证产物） |
| 4 | 二次应用 | 已应用（gen [shouwei20×16+gyp -fobjc-arc×3），RC=3 |
| 5 | 已应用态 --check | RC=0 |
| 6 | 二次应用一致（再生成） | drill 重生成 7 TU **全部 IDENTICAL**（cmp）+`--verify` 七文件门绿（136/136/0） |
| 7 | drill2 独立全链（全新目录 configure+make） | 生成 136/136/0→**0 error/37 warning**（基线 36+1：+performSelector-leaks ARC 族−AXUIElementRef 接收者 2）→产物 1,037,832B→**136 导出**→canon **140/63,200B+288/90,672B 同值** |
| 8 | repo 现场缺省 --check | `python3 batches/shouwei20-batch20.py --check` RC=0 |

## 六、移交与诚实分界（如实）

1. **[整合员] 账簿 25 行出账**（§三明细：arc 24+global-exempt 1）+arc 桶余 4 行留桶；
   桶分布变 **140=multitu-form 67/merged 29/arc 4/std-ceiling 16/multiTU 6/
   shuru-maintu 4/kuaizhao-yield 4/canon-echo 4/napi-deadcode 2/inline-cost-model 2/
   global-exempt 1/abi-tag 1**——出账后「清零」双侧 ∅ 已实测（§三）。
2. **[整合员] sha 重钉第九十轮**：15ec080d→整合员重建值（沙箱 63f00324…/drill2
   10140970… 仅参考——链接时间戳/adhoc 签名已知非确定族，第八十八轮先例）；
   build-cua-helper-app.mjs 本批未触（交付两文件纪律）。
3. **新 ours-extra 面登记**：_OUTLINED_FUNCTION 7→9（+2，ARC 码量跨内联阈值）；
   FocusBundleGateOk/PipPostDistributedOwnershipNote/BgAppOpenMakeConfig 3 枚
   新独立发射（官方内联消隐=形态差，官方侧 0 命中实测）；BgAppOpenResolveUrl
   签名 mangling 现 `PU15__autoreleasingP5NSURL`（官方无此符号，extra 侧改名
   非对官方回归）。
4. **132,064B 口径差**：任务书「共有函数体净增 132,064B」为批次 19 测量点数字；
   本会话同法（canon join+addr-gap，/tmp/sw20-sharednet.mjs）复测批前=−134,344B
   （official−ours 口径同向，差 2,280B 疑多定义去重序），批后 −122,100B——
   方向与收敛（−12,244B）成立，绝对值按本会话口径誊写。
5. **E2E 2 枚先在缺口**（P2/P12）维持第八十九轮移交登记（键盘 chord 域）。
6. **NSZombie/ASan 未跑**：ASan 环境级死锁三运行时实证先例（gongren-batch14.md
   :104-113）+NSZombie 仅消息级 UAF 检出——覆盖差如实登记，本批以三重门+pip
   生命周期 30 轮承载释放链检出。
7. **verify-mac-alignment 全量未跑**（sdk262 先例同：输入含 repo 生产位产物与
   sha 门=整合员终验位，沙箱不可完整复现）。
8. **环境形态**：本会话解锁态（e2e lock state=nil 实录；第八十九轮为锁屏态）——
   探针 G2 先在差集面目因环境而异（captureApp→selected_text_range），⊆ 判据
   两侧同集成立。
9. 本会话除受控自开测试窗外零真实注入、零剪贴板操作；官方基准全程只读；测试窗
   用后 pkill 清理实录。

## 七、回滚说明

- 一键回滚=`git checkout -- packages/zcode-cua-helper/native/reverse/
  generate-mac-rebuilt.py packages/zcode-cua-helper/native/reverse/binding.gyp`
  +`python3 generate-mac-rebuilt.py` 重生成（--verify 七文件门自动复位双 writer
  前形态）+node-gyp 重建——产物回 MRC 族（repo 现场 1,000,824B/15ec080d 在案，
  本批未动 repo 生产位）。
- 精细回滚=补丁 120 ops 逆放（old↔new 对调）——锚面双向唯一（演练步骤 1/3 的
  count==1 断言即逆放前提）。
- 回滚后账簿回 165 行口径（25 行出账为账簿面操作，随整合员 git 历史可逆）。
- MRC→ARC 行为面回滚验证=重跑 §四 三重门（命令全录存档可复现）。

## 八、域序后续（移交登记）

- arc 桶余 4 行（捕获布局差）→捕获集收敛批（候选：对应块 strong 槽位与官方
  对齐——需逐块 [E] 反汇编定谳，非本批面）。
- multitu-form 67/merged 29/std-ceiling 16 等桶维持既有收敛路线（duotu §七.2
  per-TU 自持副本化+工具链升级批），本批不预支。
- byref 6 枚（multiTU 桶）维持 byref16 禁垫假块纪律；--seqnorm 槽位口径不变
  （本批未动 byref 面，官方 2 槽/我方 0 现值待复核批）。
