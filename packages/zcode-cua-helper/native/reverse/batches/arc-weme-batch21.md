# arc-weme-batch21.md——迁移施工4·全域 ARC 迁移首域台账（批次 21，2026-11-22）

任务面：weme 域（官方 window_event_mask_macos.mm）从 MRC 主目标迁出为按域
ARC 静态库组（waitstate_arc 双目标先例 binding.gyp:57-92 扩展），并随域交付
一项出参宽度勘正（潜伏栈污根治）。施工域=沙箱 /tmp/batch21-weme 与
/tmp/batch21-weme/drill-build（repo 生成器/binding.gyp/产物本会话零写——
交付物仅本批两文件）。

## 一、官方域界定址（本会话 nm 地址序定谳 [S]）

官方基准 `/Applications/ZCode.app/.../ax_native.node`（1,088,928B，只读）：

| 界标 | 地址 | 证据 |
|---|---|---|
| `__GLOBAL__sub_I_ax_macos.mm` | 0x522c8 | nm -p 直读 |
| `__GLOBAL__sub_I_background_input_macos.mm` | 0x5ccfc | 同上 |
| `__GLOBAL__sub_I_ghost_cursor.mm` | 0x70b9c | 同上 |
| `__GLOBAL__sub_I_pip_window.mm` | 0x92954 | 同上 |
| （weme 无 ctor 标） | — | 官方 weme TU 零全局构造器 |

weme 域=界标后首符号群：`__Z33CuaCopyWindowAcceptsLeftMouseDownjPb`
（T@0x92a38）+ `__ZZN12_GLOBAL__N_115WindowEventMaskEvENK3$_0clEv`（t@0x92b90）。
辅助定界锚：RegisterBackgroundInput 0x52a04、SkyLight()/SkyLightPostToWindow
0x5271c/0x5caf0（bg_input 域）、EnsureGhostInit 0x5ebd0/GhostInit 0x62f04
（ghost 域）、ZcPip* 0x72674+/VerifiedPipStartWorker 0x90bac+（pip 域）——
**注意：ZCodeOneShotStreamOutput ObjC 方法群在 0x13e8-0x150c=官方 ax_macos
TU 首**（捕获等待族①②③官方属 ax_macos，④属 pip_window——末域批解散
waitstate TU 的并回目标据此定谳）。

## 二、改动面清单（批 21=首域，域序 weme→…→axmacos）

| # | 锚 | 文件 | 改动 |
|---|---|---|---|
| 1 | WM01 | 生成器 | 主 .mm CuaCopyWindowAcceptsLeftMouseDown 定义退役→extern 声明（Sl 薄壳+ghost 域直调两消费面调用文本零改动） |
| 2 | WM02 | 生成器 | WEME21_ARC_BLOCK+第三输出 src/ax_native_mac_weme_arc.mm（含 §三勘正） |
| 3 | WM03 | 生成器 | --verify 扩三文件逐字节门+写盘扩展 |
| 4 | WM04 | 生成器 | 尾部 [WEME21-APPLIED] 标记 |
| 5 | GY01 | binding.gyp | static_library ax_native_mac_weme_arc（-fobjc-arc，旗面与主目标逐字同）+主目标 dependencies 增项 |

域内内存管理语义审（任务②）：weme 域零 ObjC 对象/零手动引用计数
（`grep -c "retain]"`/`release]`/`autorelease]` 逐面=0/0/0 实测）——ARC 旗对
纯 C++ 面为语义空操作；本批域语义重写面=**出参宽度勘正**（§三）。跨 TU 所有权
接口审（任务③）：出参 `bool *accepts` 纯值语义，无 ObjC 对象移交/无所有权
迁移——外部链接直调（非 dengdai 桥式数据槽），混链期零桥接约定。

## 三、出参宽度勘正（潜伏栈污根治，随域迁移交付）[T][S]

- **[T] 探针** `/tmp/batch21-weme/minirepro/probe_slwrite.mm`（32B 缓冲+canary）：
  `SLSGetWindowEventMask(cid, wid, &buf[16])` 实写 **4 字节**（changed=[16..19]，
  wid=1/0/1604 三测一致）。
- **[S] 官方形态**：0x92abc `str wzr, [sp,#0xc]`（4 字节槽清零）→ 0x92ac8
  `add x2, sp,#0xc` 传槽 → 0x92ae4 `ldrb`+0x92ae8 `ubfx #1`（低字节取 bit1）。
  我方旧稿 `uint8_t mask`=1 字节槽=SkyLight 越写 3 字节的**潜伏栈污**——单 TU
  内联着色侥幸掩盖（现役 repo 产物同带此污），本批 TU 拆分外联调用后暴露。
- **复现链（最小重现，无 node/napi/V8）**：`/tmp/batch21-weme/minirepro/`
  同源两形——split（函数入静态库经 extern 调用）churn 下 **SIGSEGV rc=139**
  （lldb：EXC_BAD_ACCESS at objc_msgSend），mono（单 TU 内联）rc=0 "done"；
  修 4 字节槽后 split **rc=0×2**。node 侧同形：拆分未修版 churn 崩
  （NSInvalidArgumentException `index(9) beyond bounds(9)`，帧 4=
  ScreenCaptureProbeWindows+252=CFArrayGetValueAtIndex——被污栈槽致调用方
  list 指针漂移；SIGSEGV 于 V8 UpdateDescriptorForValue 为另一形态）；
  修复版 churn 200×2 轮+WarmUp 200 轮**零崩**。
- 修复=官方同款：`uint32_t mask = 0;`+fn 指针型 `int (*)(int, uint32_t,
  uint32_t *)`（bit1 判定式不变）。

## 四、演练记录（沙箱 /tmp/batch21-weme + drill-build，全链路实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线 verify | repo 拷贝 `python3 generate-mac-rebuilt.py --verify` | 双文件 OK（1,192,998B+46,093B）/136 导出 |
| 基线构建 | node-gyp configure+build（mac 目标） | 0 error，960,776B（=repo 产物尺寸；sha 异=链接时间戳已知族） |
| 基线度量 | canon v2（/tmp/batch17-ledger-nmdiff15.mjs） | official-only 151/43,372B、ours-extra 222/61,940B（与台账附记 17 §7.2 逐字同） |
| 应用后生成 | `python3 generate-mac-rebuilt.py`（批脚本应用后） | 136/136/0 自报；--verify **三文件 OK**（主 1,192,830B+waitstate 46,093B+weme 3,659B） |
| 应用后构建 | rm build→configure→build | 0 error；961,112B；weme target.mk `-fobjc-arc`×4 位点 |
| 导出验收 | node require | **136** |
| 批次脚本语义 | drill：fresh --check(0)→apply(0)→applied --check(0)→reapply(**3**)；篡改锚 --check(**2**) | 全过（exit 0/0/0/3/2 实测） |
| 二次应用一致 | drill 两文件 cmp 沙箱 | **gen+gyp 双文件 BYTE-IDENTICAL** |
| drill 独立构建 | drill 目录全链 generate+build | 0 error/136 导出/961,192B（与沙箱产物差 80B=adhoc 签名已知族；**nm t/T 1,215 枚逐名同**+nmdiff 同值 151/222/61,952B） |

## 五、六门验证（对 UAF/释放链检出力口径）

| 门 | 命令/口径 | 结果 |
|---|---|---|
| a) probe 三重证伪 | `node probe-matrix-v2.mjs <addon> <out> 650` 六跑（base/new/off×A/B，Finder 650 活靶同刻） | **D(new-A,base-A)=0 格、D(new-B,base-B)=0 格**；自噪集 new/new、base/base、off/off 全 0 格；对官方差集 3 格（G2 元素计数/样本、window/title、ghostInit 值面）逐格=基线先在差集（⊆ 判 True）。注：探针组 3 不画 UI/组 4 仅非法参（probe-matrix-v2.mjs:8-9 实读）——写路径覆盖归门 b |
| b) 受控注入 E2E | 键盘 `/tmp/batch21-weme/kb-e2e-noclip.mjs --official <a468e3b1 基准> --self <drill 产物>`（官方=3.18.2 sha a468e3b1…c27cb5，批次9 口径；P5-cmd-cv 剪贴板用例按本会话纪律跳过并登记） | 41 用例：**SAME=26/DIFF=1/SKIPPED=14**；T3-type-cjk-emoji DIFF=**基线同判**（repo 产物逐用例 verdict 全同，new≡base 26+1+14 逐格一致）；G 系 14 例 SKIPPED=前置 frontmost 门（ZCode 前台，环境态非产物差）。鼠标/AX 4 例=**[I] 环境阻塞**：解锁后 AX 降级三面（AX onscreen 属性恒 false 且 CG 层 onScreen=true 实测同窗、listWindows text_preview 缺席、目标树缺 e2e-btn/check/reset/doc 元素——官方 addon 同缺，非我方差）；复核命令：`cd /tmp/cua-e2e-target && open -n CUA-E2E-Target.app && SELF_ADDON=<产物> node /tmp/batch21-weme/mouse-e2e-relaxed.mjs`（放宽副本保留 onscreen→onscreen‖main 首筛+title 硬校验） |
| c) 生命周期释放链 | 前段域从简轮 `/tmp/batch21-weme/lifecycle30.mjs` N=30（weme 无 NSWindow/overlay，域生命周期面=probe 全量轮转：SlState 静态复用+快照枚举+逐窗 Sl 调用）；超限加压=churn 200×2+WarmUp 200 | 30 轮 counts=[5]×30 持平、bad=0、无单调增长 **PASS**；churn 加压 600 轮零崩零异常 |
| d) NSZombie | `NSZombieEnabled=YES` probe 全量+churn-loop 200 轮（受控） | 两轮 **0 命中**（"message sent to deallocated" grep=0）；ASan 等价不宣称（环境级死锁三运行时实证 gongren-batch14.md:104-113 先例，覆盖差如实登记：NSZombie 只检消息级 UAF，不检无消息越写——本批栈污类即后者，以 §三探针+最小重现补检出） |
| e) --verify+幂等 | 三文件逐字节 --verify；reapply exit 3；drill cmp | 全过（§四）；repo 现场 `batches/arc-weme-batch21.py generate-mac-rebuilt.py binding.gyp --check`=0 |
| f) canon 域批重算 | canon v2 冻结件（nmdiff19 版本号在库内尚不存在，按现行 v2 口径执行并登记） | official-only **151/43,372B 不变**（=账簿终局，零新增）；ours-extra **222 枚不增**（+12B addr-gap=CuaCopy TU 位移，t/T 1,215 枚与基线 diff=0 逐名实测）；ea8_ 份额 13/60 不变——weme 域官方侧零 ea8 helper（界址内无块），我方同零，**域份额逐枚对齐**；`__GLOBAL__sub_I` 我方 1 枚（主 TU）——weme 侧零 ctor=官方同形 |

## 六、关键取证（[S]/[I]/[T]/[E]）

1. weme 目标编译位 `[T]`：build/ax_native_mac_weme_arc.target.mk `-fobjc-arc`×4。
2. 链接归一 `[T]`：nm 产物 `__Z33CuaCopyWindowAcceptsLeftMouseDownjPb`=T+
   `__ZZ33…EN7SlStateC1Ev`=t（SlState 守卫初始化体随域迁移）——与基线同名同型。
3. ours-extra 不增断言 `[T]`：nmdiff 222=222 枚；1,215 t/T 逐名 diff=0。
4. 官方 helper 布局 `[S]`：0x92b04-0x92b28=guard_acquire→WindowEventMask λ→
   双指针 stp→guard_release（我方 SlState 同构内联承载，批 13/16 先例在案）。
5. 键盘 E2E 官方基准 `[S]`：~/.zcode 发行物 sha a468e3b1…c27cb5（keyboard-e2e.py
   台账口径），与 /Applications 基准（1,088,928B，canon 口径）为同产品两构建。
6. 剪贴板纪律 `[I]`：P5-cmd-cv 未跑（批次 9 先例含快照/恢复面，本会话纪律
   「不碰剪贴板」从严跳过，覆盖缺口登记——键盘系其余 40 用例含同族 cmd+a/shift
   修饰面已覆盖）。

## 七、回滚说明（每域独立锚独立回滚）

单域回滚=反转本批五锚（WM01-04+GY01）：binding.gyp 删 weme 目标与依赖项
（翻旗域迁回 MRC 主目标形态=WM01 old 文本复位），生成器五锚按 ops new→old
逆替换（`python3 -c` 按 arc-weme-batch21.py 内 OPS_META/GYP_META 逆放即可），
随后 `python3 generate-mac-rebuilt.py` 重生成（--verify 双文件门自动复位）+
node-gyp 重建。域间零耦合：weme 批不触碰 waitstate TU/桥/其余域文本，后续
域批（batch22+）锚面独立。

## 八、移交登记

1. **[整合员]** 本批产物 961,112B（sha 随构建异，链接时间戳已知族——第八十八
   轮先例），重钉随整合轮；136 导出面与 canon 口径零变化。
2. **[整合员]** §三栈污勘正同时收敛**现役单 TU 产物**的同源潜伏面（现役
   8faae0a6 产物同带 1 字节槽）——本批应用即全局根治，无需单独热修批。
3. **[整合员]** 鼠标/AX 4 例 [I] 复核（§五门 b 命令）；nmdiff19 正式版本就位后
   以同口径复跑登记（本批已按 v2 口径完成域份额对帐）。
4. **域序推进**：下一域批=batch22（域序建议 background_input→ghost_cursor→
   pip_window→axmacos；ghost/pip 批生命周期门升级为全量轮 N≥30 show→
   interaction→dismiss→re-show）；末域批承第 6 TU 解散（①②③并回 ax_macos/
   ④并回 pip_window，`_dengdai_waitstate_bridge` 退役，TU=5 对齐官方）。
5. 本批交付物两文件：`batches/arc-weme-batch21.py`+本 md（任务书路径模板
   「batches/batches/」按库内存量先例（dengdai-batch16.py 等 149 文件）落
   batches/ 单层，如需双层目录由整合员平移）。
