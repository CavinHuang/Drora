# arc-mrc-axmacos-batch20.md——ARC 迁移·ax_macos 域（批次 20，批次 19 根因路线图主体，2026-11-22）

任务面：ax_macos.mm 整 TU 从 MRC 迁移 ARC（官方对应 TU 即 ARC 编译——官方全数
ea8_ 块 helper vs 我方 e8_、官方 strong 成员 objc_release dtor vs 我方手工
CFRetain/CFRelease 即根因路线图主共因的 ax_macos 份额）。施工域=沙箱
/tmp/batch20-axmacos（repo 生成器/binding.gyp/产物本会话零写——交付物仅本批两文件，
repo 生产文件由整合员应用）。补丁脚本=同目录 `arc-mrc-axmacos-batch20.py`
（anchor+--check；生成器 11 ops+binding.gyp 1 op；重复应用 exit 3；--check 已应用
exit 0；锚缺失/计数不符 exit 2）。

## 一、改动面清单（11 ops + 1 gyp op）

| Op | 位点（生成器行） | 改动 | 预决 |
| --- | --- | --- | --- |
| AM01 | :4536 CFRetain((CFTypeRef)g_guardObserver) | 删手工 retain（strong 全局赋值自带） | strong 化 |
| AM02 | :4545 CFRelease((CFTypeRef)g_guardObserver)+nil | 删手工 release（ARC nil 赋值承载） | strong 化 |
| AM03 | :9478/:9495 [app2 activateWithOptions:2]×2 | → [(__bridge id)app2 …]（接收者桥 cast，零 retain 流量） | __bridge |
| AM04 | :9621 ~ProvidedPasteSession dtor CFRelease×4 | 删 dtor 体（ARC 隐式逆序 objc_release×4） | strong 化 |
| AM05 | :9676 RestorePasteboardItems autorelease | 删 autorelease | ARC 作用域 |
| AM06 | :9809f CFRetain((CFTypeRef)saved) | 删（storeStrong 成员赋值） | strong 化 |
| AM07 | :9816 写块 item autorelease | 删 autorelease | ARC 作用域 |
| AM08 | :9825 [prov release]（失败路径） | 删（作用域尾承载） | ARC 作用域 |
| AM09 | :9875f CFRetain dataMap/types ×2 | 删 ×2（storeStrong） | strong 化 |
| AM10 | :1632 [expected release]（LivePid） | 删（作用域尾承载） | ARC 作用域 |
| AM11 | 生成器尾 | [AXMACOS20-APPLIED] 标记 | — |
| GY01 | binding.gyp | 新 static_library `ax_native_mac_axmacos_arc`（-fobjc-arc+SDK 26.2 钉扎，旗面与 waitstate/weme 逐字同）+主目标 sources 摘除 src/ax_macos.mm+dependencies 增项 | — |

编译位证据 [T]：`ax_native_mac_axmacos_arc.target.mk` `-fobjc-arc` ×4 位点；
跨 TU 拉入保证=background_input_macos.mm:516 `BundleMatches`（定义在 ax_macos.mm，
ax_native_shared.h:71 声明）未定义引用归档成员拉入（weme/waitstate 同机制）；
napi 注册面随成员整体入链（136 导出验收实测把关）。

## 二、逐位预决表（⑩ 施工前落档；全部「strong 化」，无 CFBridgingRetain-存-void* 位）

官方反汇编引文（otool -tV 官方基准 1,088,928B 实录，[S]）：

| # | 位点 | 官方偏移 | 引文（逐位） | 预决 |
| --- | --- | --- | --- | --- |
| 1 | 会话 dtor（AM04） | 0x4f620 `__on_zero_shared` | `ldr x0,[x19,#0x38]→bl _objc_release`×4（+0x38/+0x28/+0x20/+0x18 逆序）=ARC 编译器生成面，**非 CFRelease** | strong 化 |
| 2 | 守卫观测者注册（AM01） | 0x3f00c-0x3f030 | `bl _objc_msgSend$addObserverForName…` → `0x3f014 bl _objc_retainAutoreleasedReturnValue` → `0x3f020 str x0,[x9,#0xe78]`（全局槽）→ `0x3f028 bl _objc_release`（旧值）；**无 CFRetain** | strong 化（保留 CFRetain=双 retain 泄漏） |
| 3 | 守卫观测者移除（AM02） | 0x3f27c-0x3f290 | `bl $removeObserver:` → `0x3f288 ldr x0,[x20,#0xe78]` → `0x3f28c str xzr`（nil 存）→ `0x3f290 bl _objc_release`=ARC nil 赋值三步 | strong 化（保留 CFRelease=过度释放） |
| 4 | LivePid expected（AM10） | 0x31664-0x31668 | `mov x0,x21`（initWithBytes 结果）→ `bl _objc_release`=作用域尾；另 0x31558 autoreleasePoolPush/0x3161c Pop（@autoreleasepool 同形在位） | strong 化（删显式 release） |
| 5 | Restore item（AM05） | 0x4fc2c-0x4fc34 | `ldr x0,[_OBJC_CLASS_$_NSPasteboardItem]` → `bl _objc_alloc_init` → `mov x24,x0`；**无 autorelease** | 删 autorelease |
| 6 | 写块 item（AM07） | 0x4f92c-0x4f938 | 同上形（`_objc_alloc_init`+`mov x21,x0`，无 autorelease） | 删 autorelease |
| 7 | 写块 savedItems 存（AM06） | 0x4f908-0x4f920 | `ldr x0,[x8,#0x10]`（旧）→ `str x9,[x8,#0x10]`（新）→ `bl _objc_release`（旧）=strong 成员赋值三步；**无 CFRetain** | strong 化 |
| 8 | 写块成员 storeStrong（AM09 同族） | 0x4f998-0x4f9ac | `add x0,x8,#0x20; mov x1,…; bl _objc_storeStrong`（成员赋值 verbatim） | strong 化 |
| 9 | 写块失败路径 prov（AM08） | 0x4f9d4-0x4f9fc | 失败尾=RestorePasteboardItems 调用+`0x4f9f8 mov x0,x21; bl _objc_release`（item 作用域尾）；**无显式 prov release**（prov=λ strong 捕获，块 destroy 承载） | 删 [prov release] |
| 10/11 | activateWithOptions×2（AM03） | 0x1268c-0x126a4/0x127c8-0x127d0 | `bl _AXUIElementCreateApplication`→`str x0,[sp]`→`mov x0,x21;mov w2,#0x2;bl _objc_msgSend$activateWithOptions:`——msgSend 直发 AX 元素、**零 retain 流量**=__bridge cast 形 | (__bridge id) |

无引文位零改动纪律：本域内我方 `e8_32c27_ZTSNSt3__110shared_ptrIbEE`（ProbeMainPumped
keeper 块，官方无对应名）、ARC 翻旗编译器伴生（_OUTLINED_FUNCTION_4/5、
BgAppOpenMakeConfig 外联、BgAppOpenResolveUrl 形参 `PU15__autoreleasing` 签名
变化——ARC 下出参默认限定）均**无官方对应枚可引，一概不动**，如实登记（§四）。

## 三、演练记录（沙箱 /tmp/batch20-axmacos，全链路实测）

| 步骤 | 命令（实测） | 结果 |
| --- | --- | --- |
| 基线干净构建 | repo 拷贝 rm build→node-gyp configure→make | 0 error/136 导出/1,000,648B（repo 产物 1,000,824B=签名已知族差） |
| 应用 | `python3 batches/arc-mrc-axmacos-batch20.py <gen> <gyp>` | 11+1 ops 全中 RC=0；`generate-mac-rebuilt.py` 7 TU/136/136/0 |
| 应用后构建 | configure+make | **0 error；1,017,992B**（+17,344B 向官方 1,088,928B 收敛）；sha256=`e9fb21cf…8fc1dc8` |
| 导出验收 | `node -e require` | **exports=136** |
| --verify | `generate-mac-rebuilt.py --verify` | 7 文件门全绿（N 文件门不变） |
| 幂等 | 重跑补丁/补丁 --check | 重跑 **exit 3**、--check **exit 0** |
| fresh --check | repo 原生成器+gyp | exit 0（锚计数全命中，AM03 双位点 n=2） |
| 二次应用一致 | drill 目录全新拷贝→apply→cmp | gen+gyp+重生成 **ax_macos.mm 三文件 BYTE-IDENTICAL** |
| 警告对照 | 逐 .o 重编译 grep warning | 基线 **20**→新 **18**：−2=AM03 桥 cast 消除基线 `-Wreceiver-expr`（7672/7689 原位警告）；**零新增**，其余 18 逐类同集 |
| canon v2 | `node /tmp/batch17-ledger-nmdiff15.mjs <官方> <产物>`（现行冻结件 sha 750edc84；nmdiff19 正式版 9,539B/e8817737 在库内尚不存在，按 batch21 §五.f 先例以 v2 口径执行并登记） | 基线 official-only **165/66,360B**+ours-extra **305/89,660B** → 新 **163/66,244B**+**306/90,432B**。join 实测回收=恰 2 枚（`___copy/destroy_helper_block_ea8_32c40_ZTSNSt3__110shared_ptrINS_6atomicIbEEEE`=账簿 arc 桶行 85/86，「清零」）；ours-extra 增量=+OUTLINED_FUNCTION_4/5、+BgAppOpenMakeConfig（外联）、BgAppOpenResolveUrl 签名换名（−1+1）、e8_32c27→ea8_32c27 换名（−2+2）——净 +1 |
| 节区 | `size -m` | __text 492,648→**497,708**（+5,060 向官方 599,932）；__gcc_except_tab 33,644→**35,656**（+2,012 向官方 48,104，ARC 清理 landing pad 族）；__objc_* 全不变；**无新增 .cxx_destruct**（DroraCuaPasteDataProvider 仅 assign uint64 ivar，官方同类） |

## 四、域归属与账簿对帐

- 本批回收账簿 arc 桶 **2 枚**（行 85/86，载体=OpenApplicationInBackgroundAsync TSF
  回调块，ax_macos TU 实测归属：`nm ax_macos.o` 仅含 e8_32c40 对+e8_32c27 对）。
  余 26 枚 arc 桶+global-exempt 2 枚属 ghost（e8_32s/c64）、pip（e8_32r/c77/c111/
  o40o48o/b40r/s40r+vector<__strong CALayer/ZcPipController>+.cxx_destruct）、
  bg（e8_48c67）域批与 SDK 面——本批零触碰（域隔离：其余 TU 目标/文本零改动）。
- e8_→ea8_ 编码规则实测定谥：TU 级 -fobjc-arc 决定 'a' 旗（waitstate ARC TU 既有
  ea8_ 4 对；MRC TU 全 e8_；本批翻旗后 ax_macos 两对齐翻）。

## 五、六门验证（三段验证全过；全部本会话实跑）

| 门 | 命令/口径 | 结果 |
| --- | --- | --- |
| a) probe-matrix-v2 同刻严格态 | `node probe-matrix-v2.mjs <addon> <out> 650` 九跑（new/base/off×A/B/C，Finder 650 活靶同刻） | **D(new-B,base-B)=0 格、D(new-C,base-C)=0 格**；D(new-A,base-A)=2 格（G2/elementAtPoint+screenCaptureProbeWindows）**逐格=同刻自噪** D(new-A,new-B)（同 2 格同值形态；A 轮 Finder 窗态瞬变）；base/base、off/off 自噪=0；A(new,off)=2 格 ⊆ B(base,off)=1 格 ∪ 自噪——**净新增差 0** |
| b) 受控目标真实注入 E2E | `/tmp/axact-e2e`（T2.app com.drora.axact-e2e2 自开测试窗 600×432+state.log 读回）：`e2e.mjs` K1-K12 三侧（new×2/base/official） | **new≡base 11/12 逐例**；K8-type-300 唯差=TEXT 行分块（批次 9 已登记队列时序噪声契约外），终态 DUMP **300×L+sel=[300,0] 双侧逐字节同**；K4 官方 {ok:true} vs self {ok:false}=**环境态**（new≡base 同值，官方侧为各自时刻前台态；本会话双侧三跑实证稳定）；官方对照 run=9 SAME+3（K4+K8/K11 分块） |
| b') 真元素 AXLabel 定位+读回（解锁态新增面） | `axlabel-read.mjs`（captureApp elements→AXLabel/Role/Value 采集+readElement 回读） | **new≡base IDENTICAL**：8 元素（AXTextField e2e-text/AXCheckBox Toggle+Check/AXButton×3/AXScrollArea/AXStaticText）+tf/btn readElement 回读逐字段同 |
| b'') 退化/门序面 | `axdegen/axdegen2/k5probe/probe5` 双侧 | axdegen2/k5probe/probe5 **IDENTICAL**；axdegen 14 键=10 同+4 差（axFocusedPid×3=**自噪实证**：同侧连跑 53592↔59920 波动；pressMs=时序不入契约）；tree_count 16↔17=目标窗瞬态（batch19 已登记族）；probe1-4 **未跑**=依赖已退役 axact-target 进程名（批次 9 世代目标），其门序面由 a) G1/G4+K 系返回面承载，如实登记 |
| c) ⑦ 专项 lifecycle | `lifecycle-guard.mjs <addon> 40`（performAction 退化 ref AXPress→守卫注册→350ms 自动移除，每轮 600ms）；`lifecycle-session.mjs <addon> 30`（begin→finish 即毁+剪贴板内容净零外证） | 守卫：new **40/40 engaged 0 崩** 14 键形稳定=base 40/40 同形；会话：new **30/30 begin+finish 0 崩** token 单调剪贴板内容 before==after（swift 只读全量 dump）=base 30/30 同（changeCount 按设计推进非净零面=pasteboard_provided 批先例） |
| d) churn+NSZombie+leaks | `churn-ax.mjs <addon> 300`（listWindows/captureApp/readElement/screenCaptureProbeWindows/elementAtPoint 全链）；NSZombieEnabled=YES 200 轮；`leaks` 持活进程（同载荷双侧） | churn new **300/300 0 崩 0 抛** els 稳定=8=base 300/300 同；NSZombie 200 轮 0 命中；**leaks new 212 处/10,880B vs base 318 处/16,320B（同载荷）——零新增泄漏类**（AXUIElement 48B 根=token 图既有族双侧同在，新侧更少）；exit 载荷循环 20×2 全 rc=0 |
| e) --verify+幂等+二次应用 | §三 | 全过 |
| f) Console 崩溃取证 | `find ~/Library/Logs/DiagnosticReports -mmin -120`+`log show` | 本会话窗内 1 份 node-21:24:49.ips：模块名 **ax_native_mac.node（repo 基线产物）**，帧 +389184/`-[DroraPipController]`@0x5ef1c+292、+384620/`DisplayLinkCallback`@0x5de08+100——**pip 域 display-link 退出拆解族，双侧符号化排除本批产物**（新产物同偏移=WarmAccessibilityTree/ApplicationIconWorker 不匹配）；probe 序列 9 JSON 全产出完整（崩溃=写毕退出瞬态）；移交 pip 域批登记。近 10 分钟（新产物全部验证段）0 新增 .ips |

## 六、行为等价论证

11 位点全数逐位官方引文预决（§二）——每处形态=官方同形（strong 化/作用域尾/
__bridge 零流量），非「等价推断」而是官方指令形复刻；可达路径指令流不变的直接
证据=a) 同刻严格态净新增差 0+b) 真元素/注入/退化面 new≡base+c) 专项生命周期
双侧同形零崩+d) NSZombie/leaks 零新增。守卫观测者与会话成员的 MRC 手工对在
ARC 下若保留即双计（AM01 保留=+1 泄漏、AM02 保留=过度释放）——删除是行为面
**必需**且经 c) 40+30 轮×2 侧实测无泄漏无崩溃（leaks 同载荷对比反降 5,440B）。

## 七、回滚说明（单批独立锚独立回滚）

1. **binding.gyp**：删除 `ax_native_mac_axmacos_arc` 目标块+主目标 dependencies
   去项+sources 复位 `src/ax_macos.mm`（GY01 old 文本整体回贴）。
2. **生成器**：11 ops 按 new→old 逆替换（AM03 双位点；AM11 删尾部标记块）。
3. 重生成 `python3 generate-mac-rebuilt.py`（--verify 门自动复位）+node-gyp 重建
   →回 165/305 canon 基线+基线产物尺寸族；e8_32c40 对复现（arc 桶行 85/86 回表）。
4. 域间零耦合：本批不触碰 waitstate/weme TU、bg/ghost/pip 文本与其余域批锚面。

## 八、移交登记

1. **[整合员]** 本批产物 1,017,992B（sha256 e9fb21cf5aed…8fc1dc8，施工沙箱定版；
   adhoc 签名 ±已知族，重建如异须重钉）；136 导出面零变化；应用后重钉轮随整合。
2. **[整合员]** 账簿 arc 桶行 85/86 本批清偿（official-only −2 join 实证）；行
   85/86 的解锁备注随本 md 归档；余 26+2 枚属 ghost/pip/bg 域批。
3. **[整合员/pip 域]** §五.f 基线产物 pip display-link 退出拆解崩溃（21:24:49，
   DroraPipController/DisplayLinkCallback 帧）移交 pip 域批甄别——非本批域面。
4. probe1-4 门序探针依赖退役目标名 axact-target——如需复用先恢复该测试进程面。
5. 域序推进：ax_macos 域已翻旗（第 3 枚按域 ARC 静态库）；余 bg_input/ghost/
   pip 域批照 batch21 §八路径；末域批承第 6 TU 解散+TU=5 对齐官方。
