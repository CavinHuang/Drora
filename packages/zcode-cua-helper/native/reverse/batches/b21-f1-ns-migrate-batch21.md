# 匿名 ns 名形迁移域（批次 21 施工1·F1，2026-11-23）——b21-f1-ns-migrate-batch21.md

任务面=multitu①53+global-exempt annex 1=54 枚：账册 `batches/exemption-ledger.tsv`
multitu-form 67 枚剔 14 枚 `__function6__func` 克隆族（另域）=53，加 global-exempt
1 枚（PublishGhostMove）=54。全部官方名 `__ZN12_GLOBAL__N_1` 系（awk 前缀分桶
67/67 实测）；官方侧 304 枚匿名 ns 符号仅 ResolveMouseButton 双发=每函数单 TU
落位。主口径=实名逐位对齐（c1 官方名逐位出现于我方 nm）；辅口径=canon v2.1
冻结件（nmdiff19.mjs 9,539B/sha256 前缀 e8817737，开工 sha 复验+复制入沙箱
/tmp/batch21-f1/nmdiff19.mjs 固化；异版 6,694B/681afa66 未用）。

## 一、施工机制（补丁 b21-f1-ns-migrate-batch21.py，24 op）

生成器侧 6 面（源改仅 generate-mac-rebuilt.py，src/*.mm 由再生同步）：

1. **① bg 域匿名 ns 包裹**（S1/S2）：`background_input_macos.mm` 自 bgop_block
   起至 bg_pub 尾整域 `namespace {}`——18 枚 NAPI 包装+QueueBackgroundInput
   （函数+λ+guard）+BackgroundInputWorker 五法+BackgroundInputRequest/
   SyntheticFocusSession/SyntheticFocusLedger/WindowTarget/Begin-EndFocusOutcome/
   MissingSkyLightSymbols/BackgroundInputSyms 型族+SkyLight()+λ+焦点会话族+
   BoundsArray(Env,CGRect)+MakeSyntheticActivationClick+ParseBounds+
   SkyLightPostToWindow+PublishGhostMove/Click（global-exempt annex）。bg_tail 区
   （ZCodePost/SetCps/ms_since/RegisterBackgroundInput=官方 T 形）留全局。
2. **② 主 TU 回迁 7 枚**（D1/D1b/D3/D3b/M1/M2/M4/M5）：de-static 表+lift 表+
   A 段声明摘除环对应条目摘除——LivePidMatchesExpectedBundle/LiveFrontmostPid/
   ReadFrontmostPid/PointToJs/FrontmostPid/CursorPoint/ModifierFlags 定义回 A 段
   原位（提升前即在匿名 ns 内，输出位 1550/4275 邻文定谳）；ReadFrontmostPid
   原 ns 块随外层包裹成双层=官方 0x42d54 形；M3=bg BoundsArray 调用全局限定
   （包裹后 (anon)::BoundsArray(CGRect) 遮蔽全局 double* 版）。
3. **③ per-TU 自持副本**（S1 内 BG21_F1_BG_COPIES+P0）：PointToJs/FrontmostPid/
   CursorPoint/ModifierFlags bg 四副本+LivePidMatchesExpectedBundle pip 副本
   （VerifiedPipStartWorker::Execute SCK 回退门 bg:5530 消费——编译错实证后补）。
4. **④ waitstate ARC TU 同体副本包裹**（W1/W2）。
5. **⑤ pip pss 块包裹**（P1/P2）：CopyPipVisibleScreenSnapshot+PipScreenSnapshot
   →0x76cc8 形（λ $_0clES1_ 随迁）。
6. **⑥ TestProjectionRect 包裹**（T1/T2）→0x43f1c 形；**⑦ header 面退役**
   （H1/H2）：7 枚外联声明摘除+PreparedMousePair 迁出（pmp_block→bg 包裹区）；
   **⑧ 类型名回官方**（R1/R2 全替换 ×54/×4）：DroraBgInputOp→BackgroundInput
   Operation、DroraBackgroundInputRequest→BackgroundInputRequest——实名口径必需
   （canonD 冻结映射随之名下无操作化，不动冻结件）。

## 二、逐枚表（54/54 实名清零，nm -p t/T 面逐位）

| # | 官方名（账册 c1） | 机制 | 基线在位 | 终态在位 |
|---|---|---|---|---|
| 1 | `__ZN12_GLOBAL__N_116PublishGhostMoveEb7CGPointijRKNSt3__112basic_stringIcNS1_11char_traitsIcEENS1_9allocatorIcEEEE` | ① bg 包裹（bg_pub 段）【global-exempt annex】 | — | ✓ |
| 2 | `__ZN12_GLOBAL__N_116LiveFrontmostPidEv` | ② 主 TU 回迁原位+used（消费面仅主 TU，无副本） | — | ✓ |
| 3 | `__ZN12_GLOBAL__N_111BoundsArrayEN4Napi3EnvE6CGRect` | ① bg 包裹 | — | ✓ |
| 4 | `__ZN12_GLOBAL__N_128LivePidMatchesExpectedBundleEiRKNSt3__112basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEE` | ② 主 TU 回迁原位+used（waitstate/pip 副本④③随附） | — | ✓ |
| 5 | `__ZN12_GLOBAL__N_112_GLOBAL__N_116ReadFrontmostPidEv` | ② 主 TU 回迁（双层：A 段内原 ns 块+外层） | — | ✓ |
| 6 | `__ZN12_GLOBAL__N_118TestProjectionRectERKN4Napi5ValueEP6CGRect` | ⑥ TestProjectionRect 包裹 | — | ✓ |
| 7 | `__ZN12_GLOBAL__N_121SyntheticFocusSessionD1Ev` | ① bg 包裹 | — | ✓ |
| 8 | `__ZNSt3__113unordered_mapIiN12_GLOBAL__N_120SyntheticFocusLedgerENS_4hashIiEENS_8equal_toIiEENS_9allocatorINS_4pairIKiS2_EEEEED1B8nn200100Ev` | ① bg 包裹（SyntheticFocusLedger 型随迁→实例化形） | — | ✓ |
| 9 | `__ZN12_GLOBAL__N_18SkyLightEv` | ① bg 包裹（SkyLight()+λ） | — | ✓ |
| 10 | `__ZN12_GLOBAL__N_126BeginBackgroundWindowInputERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 11 | `__ZN12_GLOBAL__N_134BeginBackgroundWindowInputDetailedERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 12 | `__ZN12_GLOBAL__N_124EndBackgroundWindowInputERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 13 | `__ZN12_GLOBAL__N_113ClickToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 14 | `__ZN12_GLOBAL__N_112MoveToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 15 | `__ZN12_GLOBAL__N_114ScrollToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 16 | `__ZN12_GLOBAL__N_112DragToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 17 | `__ZN12_GLOBAL__N_117MouseDownToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 18 | `__ZN12_GLOBAL__N_115MouseUpToWindowERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 19 | `__ZN12_GLOBAL__N_139BeginBackgroundWindowInputDetailedAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 20 | `__ZN12_GLOBAL__N_129EndBackgroundWindowInputAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 21 | `__ZN12_GLOBAL__N_137EndBackgroundWindowInputDetailedAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹（18 NAPI 包装） | — | ✓ |
| 22 | `__ZN12_GLOBAL__N_118ClickToWindowAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 23 | `__ZN12_GLOBAL__N_117MoveToWindowAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 24 | `__ZN12_GLOBAL__N_119ScrollToWindowAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 25 | `__ZN12_GLOBAL__N_117DragToWindowAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 26 | `__ZN12_GLOBAL__N_130MouseDownToWindowDetailedAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 27 | `__ZN12_GLOBAL__N_120MouseUpToWindowAsyncERKN4Napi12CallbackInfoE` | ① bg 包裹 | — | ✓ |
| 28 | `__ZZN12_GLOBAL__N_18SkyLightEvENK3$_0clEv` | ① bg 包裹（SkyLight()+λ） | — | ✓ |
| 29 | `__ZN12_GLOBAL__N_116BeginOutcomeToJsEN4Napi3EnvERKNS_17BeginFocusOutcomeERKNS_12WindowTargetEbRKNS_22MissingSkyLightSymbolsE` | ① bg 包裹 | — | ✓ |
| 30 | `__ZN12_GLOBAL__N_111ParseBoundsERKN4Napi5ValueER6CGRect` | ① bg 包裹 | — | ✓ |
| 31 | `__ZN12_GLOBAL__N_120QueueBackgroundInputERKN4Napi12CallbackInfoENS_24BackgroundInputOperationE` | ① bg 包裹+⑧ R1 改名（函数/λ/guard 随迁） | — | ✓ |
| 32 | `__ZZN12_GLOBAL__N_120QueueBackgroundInputERKN4Napi12CallbackInfoENS_24BackgroundInputOperationEENK3$_0clEPKc` | ① bg 包裹+⑧ R1 改名（函数/λ/guard 随迁） | — | ✓ |
| 33 | `__ZN12_GLOBAL__N_122BackgroundInputRequestD1Ev` | ① bg 包裹+⑧ R2 改名 | — | ✓ |
| 34 | `__ZN12_GLOBAL__N_114EndOutcomeToJsEN4Napi3EnvERKNS_15EndFocusOutcomeERKNS_12WindowTargetEb` | ① bg 包裹 | — | ✓ |
| 35 | `__ZN12_GLOBAL__N_19PointToJsEN4Napi3EnvE7CGPoint` | ②③ 主 TU 回迁+used+bg 副本 | — | ✓ |
| 36 | `__ZN12_GLOBAL__N_121BackgroundInputWorkerD1Ev` | ① bg 包裹（worker 类入匿名 ns） | — | ✓ |
| 37 | `__ZN12_GLOBAL__N_121BackgroundInputWorkerD0Ev` | ① bg 包裹（worker 类入匿名 ns） | — | ✓ |
| 38 | `__ZN12_GLOBAL__N_121BackgroundInputWorker7ExecuteEv` | ① bg 包裹（worker 类入匿名 ns） | — | ✓ |
| 39 | `__ZN12_GLOBAL__N_121BackgroundInputWorker4OnOKEv` | ① bg 包裹（worker 类入匿名 ns） | — | ✓ |
| 40 | `__ZN12_GLOBAL__N_121BackgroundInputWorker7OnErrorERKN4Napi5ErrorE` | ① bg 包裹（worker 类入匿名 ns） | — | ✓ |
| 41 | `__ZN12_GLOBAL__N_124BeginFocusLockedDetailedERKNS_12WindowTargetENSt3__16chrono10time_pointINS4_12steady_clockENS4_8durationIxNS3_5ratioILl1ELl1000000` | ① bg 包裹 | — | ✓ |
| 42 | `__ZN12_GLOBAL__N_114EndFocusLockedERKNS_12WindowTargetEb` | ① bg 包裹 | — | ✓ |
| 43 | `__ZN12_GLOBAL__N_112FrontmostPidEv` | ②③ 主 TU 回迁+used+bg 副本 | — | ✓ |
| 44 | `__ZN12_GLOBAL__N_111CursorPointEv` | ②③ 主 TU 回迁+used+bg 副本 | — | ✓ |
| 45 | `__ZN12_GLOBAL__N_118EnforceActiveStateERKNS_21SyntheticFocusSessionE` | ① bg 包裹 | — | ✓ |
| 46 | `__ZN12_GLOBAL__N_121PostFocusRecordStatusERKNS_21SyntheticFocusSessionEb` | ① bg 包裹 | — | ✓ |
| 47 | `__ZN12_GLOBAL__N_115PostFocusRecordERKNS_21SyntheticFocusSessionEb` | ① bg 包裹 | — | ✓ |
| 48 | `__ZN12_GLOBAL__N_128MakeSyntheticActivationClickEbj6CGRect7CGPoint` | ① bg 包裹 | — | ✓ |
| 49 | `__ZN12_GLOBAL__N_113ModifierFlagsERKNSt3__112basic_stringIcNS0_11char_traitsIcEENS0_9allocatorIcEEEE` | ②③ 主 TU 回迁+used+bg 副本 | — | ✓ |
| 50 | `__ZN12_GLOBAL__N_117PreparedMousePair7PrepareEP15__CGEventSource11CGEventTypeS3_7CGPoint13CGMouseButtony` | ⑦ header 迁 bg 匿名 ns | — | ✓ |
| 51 | `__ZN12_GLOBAL__N_120SkyLightPostToWindowEP9__CGEventRKNS_12WindowTargetE7CGPointxxxx` | ① bg 包裹 | — | ✓ |
| 52 | `__ZN12_GLOBAL__N_117PreparedMousePairD1Ev` | ⑦ header 迁 bg 匿名 ns | — | ✓ |
| 53 | `__ZN12_GLOBAL__N_128CopyPipVisibleScreenSnapshotEP8NSScreen` | ⑤ pip pss 包裹 | — | ✓ |
| 54 | `__ZZN12_GLOBAL__N_128CopyPipVisibleScreenSnapshotEP8NSScreenENK3$_0clES1_` | ⑤ pip pss 包裹 | — | ✓ |


## 三、1a 跨 TU 引用审计留档（header 外联面退役前后）

| 符号 | 原 header 声明 | 消费 TU（词边界 grep 实测） | 终态承载 |
|---|---|---|---|
| LiveFrontmostPid | 有（已摘） | 仅主 TU（bg 330=注释） | 主 TU A 段原位（used） |
| ReadFrontmostPid | 有（已摘，本死声明） | 无真调用（701 声明=遗迹） | 主 TU 双层 ns（used） |
| LivePidMatchesExpectedBundle | 有（已摘） | 主 TU×7+waitstate×1+pip×1（5530） | 主 TU 原位+waitstate 包裹+pip 副本 |
| PointToJs/FrontmostPid/CursorPoint/ModifierFlags | 有（已摘） | 主 TU：PointToJs/CursorPoint 零真调用；FrontmostPid 零；ModifierFlags×2（5021/7306 在家位后） | 主 TU 原位（used）+bg 副本（used） |
| PreparedMousePair | 有（已迁出） | 仅 bg（1285/1294/1349；主 TU 零引用词边界实测） | bg 匿名 ns |
| 保留外联面（未动） | 保留 | CgWindowNameForId/CuaEventSource/ClockUptimeNanos/BundleMatches/ResolveBool/ResolvedBoolPromise/ButtonForString/PostPreparedToPid/PostToPidMouseEventMod/BoundsArray(double)/g_cps/Mac_setCps/CuaCopy/Register* | 原样（非本域） |

歧义护栏：bg 包裹区内对 4 副本调用=匿名 ns 内命中本域副本（同名 header 全局
声明已随 H1 摘除——曾致 `call to 'PointToJs' is ambiguous` 编译错，全摘后消）。

## 四、验证记录（沙箱 /tmp/batch21-f1，正式脚本重放链）

1. **136 导出维持**：`node tools/check-ax-native-interface.mjs` →「导出面: 136
   项（预期 136） 一致；源码 native.* 调用点: 128 个名字，全部可解析」。
2. **54 枚实名清零**：`nm -p` t/T 面对 f1-54.tsv 逐位 grep -xF → 缺名 0/54。
3. **canon v2.1 同会话双侧**（同脚本同会话，基线=官方 vs ax_native_mac.node
   1,037,704B/sha 6c09058e…第九十轮）：official-only 140 syms/63,200B →
   86 syms/24,712B（**−54 整**）；ours-extra 288/90,672B → 226/63,340B（−62）。
   消解集与 54 清单 `diff` 恒等；新增缺失=∅。
4. **探针严格态 D(new,base)=∅**：probe-matrix-v2 118 项背靠背 → 差 0，且
   pbF.json/pnF.json sha256 同值（08a263ce…）。诚实分界：首轮曾现
   screenCaptureProbeWindows 23→24 一项差，三连重跑 new=23/23/23+背靠背复测
   双零=瞬时窗（环境面），非代码行为差。
5. **二次应用一致**：--check（原态）24/24 锚 exit 0 → apply 24/24 exit 0 →
   --check（已应用）exit 0 → 再 apply exit 3；二次生成 sha 逐字节一致
   （4bb9513387c2==4bb9513387c2）；--verify N 文件门（7 文件）全绿。
6. **缝除面 25 枚监控**：inv-only=25/ledger-only=0（comm 复算）；逐枚双侧前后
   状态表（raw 在位/canon-missing 双维）位移 0/25；其中 6 枚（vector<__strong
   ZcPipController> 六件套+.cxx_destruct）双侧仍缺、19 枚双侧在位——状态零变。
7. **SyntheticFocusLedger 同形断言**：四类符号面——unordered_map D1 双侧
   `N12_GLOBAL__N_120SyntheticFocusLedger` 同名 join ✓；erase 族=SDK 26.2
   libc++ API 形差（我方 unordered_map::erase vs 官方 __hash_table::erase，
   std-ceiling 既登记域，非本批面）；__emplace/__do_rehash 全局形 2 枚随包裹
   消退（原 extra，官方无此发射）；实例符号=函数局部静态（guard 面），双侧均
   无独立数据符号。
8. **数据符号连带**：QueueBackgroundInput 函数/λ/guard 三名 raw join
   （off=1/new=1/base=0）。

## 五、extra 侧 −62 明细与诚实分界

−68 旧形消退（7 枚外联 `__Z…` T+18 NAPI 包装 `__Z…`+bg 域 ZL statics+全局类名
worker/请求结构/SyntheticFocusLedger 全局形实例化 ×4+ReadFrontmostPid 单层）；
+6 新形（FocusBundleGateOk/BackgroundInputSymsD1/MouseTargetGate/DroraParse
WindowTarget/PostBackgroundMouseEvent 匿名 ns 形——官方无此发射故仍 extra；
+unordered_map<SyntheticFocusLedger>::erase SDK 形）。worker Run* 族（RunDrag/
RunClick/RunScroll/RunMouseDownDetailed）随包裹改内联消隐（双侧均零发射，
extra −4，探针零差背书）。副本计数分界：PointToJs/FrontmostPid/CursorPoint/
ModifierFlags/LivePidMatches 主 TU+副本双发（官方单发）——canon Set 语义 join、
实名满足；逐发射计数差登记（官方 TU 归属单点收敛=后续批可选项，非本批门槛）。
沙箱构建注记：沙箱 binding.gyp include 路径相对改写（3 mac 目标）仅为沙箱
node_modules 解析；win 目标沙箱内 shell 语法报错（`C:/Program Files (x86)` 裸
括号）=沙箱改写误伤，repo binding.gyp 未动（本批补丁零 gyp 改动）。

## 六、整合员交接

- 补丁应用序：本脚本 → `python3 generate-mac-rebuilt.py`（src 7 文件再生）→
  构建 136 → 探针严格态 → canon 双侧 → 钉扎升第九十一轮。
- 产物沙箱参考：build/Release/ax_native_mac_rebuilt.node 1,036,152B/
  sha256 c1b7a8dc…（链接时间戳面非确定性，sha 供对拍参考非门禁）。
- 台账建议：54 枚出账（multitu-form 53+global-exempt 1）；lambda-clone 2 行
  （SkyLight $_0/CopyPip $_0）随宿主函数同批消解；账册 v2.1 基线注记随整合轮更新。

证据文件（会话内 /tmp/batch21-f1/evidence/）：nmdiff19.mjs（冻结件副本）、
missing/extra 基线+终态、seam25 前后、f1-54.tsv、逐枚表、探针双 JSON。
