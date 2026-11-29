# arc-mrc-pip-batch20.md——迁移施工3·pip 域 ARC 迁移台账（批次 20 键 arc-mrc-pip，2026-11-22）

任务面：pip_window TU（ARC 最大机械面+ivar 语义翻转+UI 生命周期域）从 MRC 主
目标迁出为按域 ARC 静态库 `ax_native_mac_pip_arc`（waitstate/weme 先例第三域），
并随域交付一项队列急建勘正（批前产物 legacy 面板启动必崩根治）。施工域=沙箱
`/tmp/batch20-arc-mrc-pip`（packages 副本+work 工作区+drill/drill2 演练）与
`/tmp/batch20-arc-mrc-pip/packagesF`（MRC+勘正对照变体）——repo 生成器/
binding.gyp/产物本会话零写（交付物仅本批两文件；repo 现场 `--check`=0 未应用态，
整合员应用）。

## 一、域界定址与机械面盘点（本会话实测）

官方基准 `/Applications/ZCode.app/.../ax_native.node`（1,088,928B 只读）：pip 域
=界标 `__GLOBAL__sub_I_pip_window.mm` 0x92954 后至 CuaCopy 0x92a38 前（weme md
§一界址同源）。批前我方 `src/pip_window.mm`（388,610B，--verify 逐字节在位）：

| 机械面 | 计数（grep 实测） |
|---|---|
| 手动 `retain]` / `release]` / `autorelease]` | 44 / 107 / 2（计 153） |
| `dealloc` 方法体（含 `[super dealloc]`） | 2（DroraOneShotStreamOutput+DroraPipController） |
| malloc 弱单元站（objc_initWeak/loadWeakRetained/destroyWeak 手工族） | 8（weakCell/2/3/4/5/6/7+timer） |
| `dispatch_release` 语句 | 5（dealloc×4+timer×1） |
| `Block_copy` | 1（g_pipPendingSyntheticHandshake） |
| 跨 TU ObjC 桥缝 | 1（PipSCKResolveSCWindow 桥宏 id* 出参） |

官方侧 arc 面（nm+canon 实测）：`vector<__strong ZcPipController>` 六件套
（D1/insert/__split_buffer emplace_back+D1/__throw_length_error/__assign_with_size）
+ea8_32w/32s/32r/32s40s48s/32s40w/c77 块 helper 对+`-[ZcPipController .cxx_destruct]`
——ledger arc 桶 28 行主成分（账簿 §根因：共有函数体净增 132,064B 主共因）。

## 二、改动面清单（交付件=batches/arc-mrc-pip-batch20.py，anchor+--check）

| # | 锚 | 文件 | 改动 |
|---|---|---|---|
| 1 | GY-P1 | binding.gyp | 主目标 dependencies 增 `ax_native_mac_pip_arc`+sources 移除 `src/pip_window.mm` |
| 2 | GY-P2 | binding.gyp | 新 static_library `ax_native_mac_pip_arc`（-fobjc-arc；旗面/SDK 26.2 钉扎/部署目标与主目标逐字同） |
| 3 | GP01 | 生成器 | `_arc_pip_rewrite(text)` 定义插入（`def _duotu_split` 前）——51 枚精确串 op+3 道计数钉扎族正则+2 对补位+9 终局门，任一计数/门不过即产线失败退出 |
| 4 | GP02 | 生成器 | 挂点：`pip_text += _INTEG_CABI_PIP_ZONE` 后 `pip_text = _arc_pip_rewrite(pip_text)`（--verify N 文件门对翻转后产物逐字节校验） |
| 5 | GP03 | 生成器 | 尾部 `[ARCPIP20-APPLIED]` 标记（weme 标记块末行锚） |

语义翻转明细（51 精确 op 全表内嵌批脚本，此处分类）：
- **结构面**：DroraOneShotStreamOutput dealloc 整体退役（.cxx_destruct 承载，官方
  0x150c 同形）；DroraPipController dealloc 收敛为 stop* 三调用+CF 槽释放（队列/
  ObjC ivar 释放面全退役）；`PipStackPushFrontUnlocked` 出参 `DroraPipController *
  __strong *`（声明+定义两锚，`[victim retain]` 退役=storeStrong 承载，截尾 erase
  槽位释放由局部 victim 强持有对冲——无悬空窗口）；`__bridge` 三对（DisplayLink/
  EventTap userInfo、intobj 字面量）。
- **ivar 语义翻转**：`DroraPipController *_controller`（DroraPipPanelContentView）
  →`__unsafe_unretained`（**裁定**：assign 防环语义显式承载——若翻强持有则控制器
  ↔内容视图成环、面板树永不回收）；closeButton `target` 属性 assign→
  unsafe_unretained（NSControl target/action 防环惯例）；其余 ObjC ivar 隐式强持有
  （.cxx_destruct 释放=官方同形）。
- **weakCell→__weak 八站**：malloc 弱单元+objc runtime C API 手工族全数退役，
  `__weak DroraPipController *weakCellN = ctl;` 直承载（块 copy/destroy helper=
  objc_copyWeak/objc_destroyWeak——官方 ea8_32w 同一运行时调用族）；timer cancel
  handler 退役（destroy 位由块自身析构承担）；DroraWeakRef 结构+两处 extern 原型
  块删除（零消费面，dengdai-batch16 md §五既登）。
- **跨 TU 桥缝**：`PipSCKResolveSCWindow` 桥宏函数指针型 `id *`→`__strong id *`
  （与 waitstate ARC TU 实参签名 `__strong id *outWindow` 对齐——强 store 无
  autoreleasing 写回缓冲；worker 成员 `__strong id scWindow_`）。
- **族级机械面**：语句级 retain/release/autorelease 行删除 95 行（计数钉扎）+
  weakCell load cast 收口 6 处+destroy/free 对删除 6 对+`_completionBadge` 内联
  双位+timer 终释 `dispatch_release` 退役。
- **终局门九项**：语句级 refcount/`[super dealloc]`/`dispatch_release` 语句/
  `Block_copy` 赋值/objc_initWeak|loadWeakRetained|destroyWeak 调用/DroraWeakRef
  结构/malloc(sizeof(id)) ——全数清零断言（生成期硬门）。

## 三、域内勘正：initWithWindowId 三队列急建下沉（批前产物必崩根治）[T][S]

- **批前复现**：repo 现役产物 15ec080d（MRC）`pipStart` 于窗口龄>≈3s 的受控测试窗
  上 **6/6 SIGSEGV**（trace3 定时复现器，/tmp/batch20-arc-mrc-pip/work/t3run*.log；
  新开窗 <2.4s 的 10/10 不崩=竞态窗口masking——历轮验证矩阵从未调用 pipStart，
  故未暴露）。
- **lldb 定谳**（attach-first 自然时序捕获，work/baseattach3.lldb.log）：thread
  #16 'CVDisplayLink' stop reason=EXC_BAD_ACCESS(addr=0x0)，frame0=
  `libdispatch.dylib'dispatch_async+244 ldr x16,[x19]`——**nil 队列解引用**。
- **源码证据**：`init`（官方 0x731a8 形）急建三串行队列（0x7326c/0x73298/0x732b8
  标签逐字）；`initWithWindowId:`（PipStartPanel/PipStartResolvedVerifiedWindow
  构造路径）不建队列→`_pipFramesQueue` 恒 nil→legacy 首帧后
  `scheduleWindowIdCaptureForGeneration` 的 `dispatch_async(_pipFramesQueue,…)`
  必崩（PipLog 尾行="legacy capture admitted"即崩点，ZCODE_CUA_PIP_DEBUG 实录）。
- **修复**：三队列急建自 `init` 下沉入 `initWithWindowId:` 尾（`init` 变体退役
  重复创建防双建）。修复后 NEW 构建同复现器 **0/6 崩**，legacy 截帧环完整走通
  （admitted→returned→released→pip_stop→"PiP stack cleared"日志链）。
- 注：18:3x-18:40 会话尾的 .ips（ScreenCaptureProbeWindows napi_set_named_property
  0x2b8 族）为另一先在面（duotu 受阻登记的工具链面），与本勘正不同源，未混计。

## 四、演练记录（沙箱 /tmp/batch20-arc-mrc-pip + drill2，全链路实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 批前基线 | repo 拷贝 `generate-mac-rebuilt.py --verify` | 7 文件 OK（pip 388,610B）/136 导出 |
| 沙箱应用 | 批脚本于 packages 副本 | gen 3/3+gyp 2/2 ops；重生成 7 TUs/136；--verify 全绿 |
| 沙箱构建 | node-gyp configure+`make -C build ax_native_mac_rebuilt.node` | 0 error；产物 1,020,648B+pip_arc.a 2,020,064B；target.mk `-fobjc-arc`×4 [T] |
| 导出验收 | node require | **136** |
| 变换保真 | `_arc_pip_rewrite(pristine)` 输出 vs 手工验证产物 | **BYTE-IDENTICAL（340,927B）** |
| 批次脚本语义 | drill2：fresh --check(0)→apply(0)→applied --check(0)→reapply(**3**)→篡改锚(未应用副本) --check(**2**) | 全过（exit 0/0/0/3/2 实测） |
| 二次应用一致 | drill2 双文件 cmp 主验证沙箱 | pip_window.mm+binding.gyp **BYTE-IDENTICAL** |
| drill 独立构建 | drill2 全链 generate+build | 0 error/136 导出 |
| repo 现场 | `batches/arc-mrc-pip-batch20.py generate-mac-rebuilt.py binding.gyp --check` | =0（未应用态，锚全命中；整合员应用） |

## 五、六门验证（对 UAF/释放链/生命周期检出力口径）

| 门 | 命令/口径 | 结果 |
|---|---|---|
| a) probe 严格态 | `node probe-matrix-v2.mjs <addon> <out> 650` 六跑+三轮复验（off/base/new ×A/B/C，Finder 650 活靶同刻） | **D(new,base)=0 格**（B/C 双轮；A 轮 8 格=base-A 环境漂移离群——逐格与 base 自噪同集）；自噪 new/new、base/base、off/off 全 0；净新增 ∖自噪=0；对官方差=2 格（selected_text_range 值面）=D(base,off) 先在差逐格同（A∖B 净新增对官方=0） |
| b) 受控 E2E 26 例 | `/tmp/batch19-duotu/run-e2e-26.mjs <产物>`（自开测试窗+AXLabel 定位+读回） | **SAME=24/DIFF=2**；DIFF=P2-press-return/P12-press-escape **双侧清单逐字同**（官方 true/我方 false、读回同空=批前先在缺口，exemption-ledger.md:293-294+§8.4#5@:330；base 产物同跑=同判 24/2 同两格——非本批引入）；无剪贴板用例、无真实注入 |
| c) 泄漏取证（⑧） | `leakprobe.mjs`+`leaks`/`heap` 快照（churn 8 轮+single3 三轮，NEW 与 **packagesF MRC+勘正对照变体**双侧） | NEW：+1 控制器/面板树/轮（8 轮=8）；**F 对照=逐轮同值**（2/3/3）——先在宿主面（无泵宿主主队列死信块持强捕获，MRC Block_copy 同retain）；quiescent leaks：控制器**不在泄漏清单**（reachable-非孤儿，无环证据）；泄漏字节 idle 基线 9,600B→3 轮 14,944B（≈+1.8KB/轮死信块，与 MRC 对照同斜率）——**ARC 翻转零新增斜率** |
| d) 回环专项（⑨） | single3 创建-销毁-复活×3（stack 回零+heap 类计数） | 每轮 stack=0 复零、复活 stack=1 正常；类计数 2→3→3（与 MRC 对照逐轮同值——死信面先在）；_controller 裁定（unsafe_unretained）无环证成：控制器可达性=主队列待决块（若为强 _controller 环则 leaks 亦不可达，实测可达） |
| e) churn 零崩 | `churn200b.mjs` 200×2 轮 start→stop（400 轮，nohup 脱离终端长跑） | **CHURN-DONE 全过：400 轮零崩零 WARN 零残留进程**（work/churn200c.log：pass1/2 r50-200 全 ok） |
| f) canon v2.1 | 冻结件 nmdiff19.mjs（9,539B）双侧 | **official-only 165→146（−19）/ours-extra 305→297（−8）**；arc 桶 canon join 解决 19 枚=ea8_32w/32s/32r/32s40s48s/32s40w/c77 copy+destroy 对+`vector<__strong DroraPipController>` 六件套+`-[DroraOneShotStreamOutput .cxx_destruct]`；新增 ours-extra=块布局位移面（ea8_32s40b48r/32s40s48r/32c111/32s72c104——ARC 强捕获改块布局偏移，byref/块编码族已知面）；ours t/T 1323→1333（+10=ARC helper/块面） |

canon 基线口径说明（如实）：本会话同脚本同官方基准对 15ec080d 产物实测基线=
165/66,360B/305（台账附记 19 终局口径=151/43,372B/222）——绝对值差异为测量环境
（本会话 nm）所致；本批结论取**同会话同脚本同双侧**的差值口径（165→146/305→297），
双侧 mangled canon join 逐枚实测（missing/extra 清单落盘 work/missing-{base,new}.txt）。

## 六、关键取证（[S]/[I]/[T]/[E]）

1. ARC 旗位 `[T]`：build/ax_native_mac_pip_arc.target.mk `-fobjc-arc`×4。
2. 强向量名形 `[T]`：nm 产物 `vector<__strong DroraPipController…>` 六件套=官方
   ZcPip 同族 canon join（canonM Zc→Drora 改名映射）。
3. 队列勘正崩溃对 `[T]`：批前产物 6/6 SIGSEGV vs 修复 NEW 0/6（同复现器同窗口）；
   lldb dispatch_async+244 addr=0x0 帧。
4. E2E 先在缺口 `[S]`：P2/P12 官方 true/我方 false 读回同空=ledger §8.4#5 在案
   （本批双盲复现+base 同判）。
5. ARC 语义探针 `[T]`：work/probe/arcprobe.mm（retain 属性/unsafe_unretained/
   __bridge/strong vector mangle/dispatch_release 禁用/dealloc 无 super——全定谳）。
6. MRC 对照变体 `[T]`：packagesF=pristine MRC+仅队列勘正（136 导出）——泄漏斜率
   逐轮同值的对照基础。

## 七、回滚说明（独立锚独立回滚）

单批回滚=反转五锚（GY-P1/GY-P2/GP01/GP02/GP03）：binding.gyp 复位（目标删除+
依赖去项+sources 回填 pip_window.mm）、生成器按 OPS_META/GYP_META new→old 逆放
（GP01 整函数块删除+GP02 挂点行删除+GP03 标记删除），随后
`python3 generate-mac-rebuilt.py` 重生成（--verify N 文件门自动复位为 MRC 形态）
+node-gyp 重建。域间零耦合：不触碰 waitstate/weme TU、桥、主 TU 文本；后续域批
（background_input→ghost_cursor→axmacos 域序）锚面独立。注意：回滚同时回退
§三队列勘正（批前 pipStart 必崩面回归）——如需保留勘正请单独重放 F6 对。

## 八、移交登记

1. **[整合员]** 应用本批（repo `--check`=0 就绪）后重建：136 导出面不变；canon
   口径 official-only 预期 165→146（arc 桶 19 枚解决入账）、ours-extra 305→297
   （块布局位移 6 枚新面登记 multitu-form 同族）；产物 sha 随构建异重钉（第九十轮）。
2. **[整合员]** §三勘正同时根治**现役产物**的 pipStart 必崩面（15ec080d 同带 nil
   队列）——本批应用即全局根治。
3. **先在面登记（不属本批）**：无泵宿主主队列死信块持强捕获→面板树 +1/轮保留
   （MRC/ARC 同斜率实测）——宿主模型面（node 无 NSApp 泵），移交流向=helper 宿主
   迁移或泵面批次；probe A 轮 base 环境漂移格（Finder 窗集时变）建议后续轮加
   C 轮复验惯例；ScreenCaptureProbeWindows 0x2b8 族（duotu 受阻登记）未动。
4. ledger arc 桶 28 行：19 枚已解决（本批）——整合员出账时以双侧 mangled join
   实测为准（work/missing-{base,new}.txt 落盘）；余 9 枚=CALayer 强向量×2
   （ghost 域批）+32b40r/32s40r+c40/48c67/32c64 载体对（域序后续批+布局面）。
5. churn 200×2 长跑已收口：400 轮零崩零 WARN（§五门 e 表）。
6. 本批交付物两文件：`batches/arc-mrc-pip-batch20.py`+本 md。
