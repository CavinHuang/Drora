# residual-sweep 对照残差清扫（2026-11-20）

官方 addon=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.18.2 发行物——勘误于批次 6：版本与 sha 原记 0.6.5/b169b8dc 为旧基准，批次 5 复核证伪，
sha256 a468e3b1…27cb5d 线）；自建=生成器产物 `build/Release/ax_native_mac_rebuilt.node`。
本批范围=上轮 v2 残差 4 格 + v1 matrix 遗留差异中仍存在的实现差，逐格「归因（实现差 vs 动态噪音）→ 修复 → 对照」。
产出=`batches/residual-sweep.py`（27 锚补丁，本批未对真生成器执行——/tmp 独占副本
`/tmp/cua-resid-sweep` 全链演练：补丁→生成→node-gyp 编译→探针对照）。

## 0. 残差格总账与归因

### v2 残差 4 格
| 格 | 官方 | 旧自建 | 归因 | 处置 |
|---|---|---|---|---|
| `G2/capture_epoch_chain/ack_first_after_second` | true | false | **实现差**（双跑均 true/false 稳定） | P1-P4 epoch 模型重写 |
| `screenCaptureProbeWindows["x"]` 形态（2 格） | 窗口集/字段 | 多 5 窗+title ""/accepts 误判 | **实现差**（同窗 id 字段级对照；窗口 id 漂移为环境动态） | P7 重写 |
| `screenCaptureProbeWindows` 样本窗 id 漂移 | 9123→9147 | — | **动态噪音**（官方自 diff run1/run2 同字段亦变：count 11→2、id 80→8648，2026-11-20 双跑证据） | 归档不修 |

### v1 遗留差异（重跑现存 6 格 → 修复 5 + 噪音 1）
| 格 | 官方 | 旧自建 | 归因 | 处置 |
|---|---|---|---|---|
| `displays["x"]` scale_factor | 1 | 2 | **实现差**（单跑即差：显示配置静态） | P5 公式 |
| `elementAtPoint[1,2]` title 键 | 无键 | `""` | **实现差** | P6 条件键 |
| `listApplications["x"]` | NSWorkspace 自然序 | pid 升序 sort | **实现差**（同进程 6 连交替对照恒异） | P9 去排序+官方过滤族 |
| `screenCaptureProbeWindows["x"]` | title null / 15 窗 | title "" / 20 窗 | **实现差**（同窗 id 对照） | P7 |
| `typeTextGlobal[""]` | false | true | **实现差**（真根因二连：preventActivation 门控 + cancelPendingInputHolds 锁存） | P8+P8b |
| `cursorPoint["x"]` | (995.4,670.5)/(1,2) | (1,2) | **动态噪音**（官方自 diff 第二跑同为 (1,2)——光标实位） | 归档不修 |

## 1. epoch 模型重写（P1-P4）——v2 核心残差格

### 官方证据
- **[S] 符号表**：`(anonymous namespace)::MarkCaptureEpochDelivered(int, unsigned long long)`、
  `DiscardCaptureEpoch(int, unsigned long long)`、`CaptureEpochGuard::Commit()`（epoch 内部为 u64，非 i32）。
- **[S] 反汇编** `MarkCaptureEpochDelivered` 0x30f08：mutex（0xbb000+0xb80）→
  `unordered_map<int32, vector<uint64>>`（0xbc000+0x48，值向量在 +0x18）按 pid 查 → 线性找 epoch
  → 未找到 **false**；找到则查全局 `vector<pair<int32,uint64>>` delivered（0xbb000+0xfb0，16B/项）
  无则 push；`while (delivered 字节数 >= 0x201)`（0x311f8 cmp #0x201=513B → >32 项）弹出最旧一对并
  从 issued 窗口移除该 epoch（空则 erase 节点 0x31464）→ **true**。
- **[S] 反汇编** `CaptureEpochGuard::Commit` 0x33244：`issued[pid].push_back(epoch)`；
  `字节数 >= 0x21`（0x3350 cmp #0x21=33B → ≥5 项）→ memmove 保 **末 4 项**。
- **[S] 反汇编** `AckCaptureEpoch`(NAPI) 0xc548 参数域：Length≥2、双 napi_number（否则 false 不抛）；
  pid 有限且 ∈(0, **0x41DFFFFFFFC00000=2147483647.0**] 且整值（frintz==x）；epoch 有限且
  ∈(0, **0x433FFFFFFFFFFFFF=2^53-1**] 且整值；fcvtzs/fcvtzu 截断后调 MarkDelivered，
  **透传其布尔**（0xc96c mov x1,x0）。
- **[S] 反汇编** `ReleaseCaptureEpoch`(NAPI) 0xca34：与 ack 同参数域同常量；调 Discard 后
  **`mov w1,#1`（0xce5c）恒 true**——参数合法即 true，无论是否真有可弃置项。
- **[E] 双 addon 探针**（epoch-semantics S1-S6 / epoch-semantics2 T1-T3，官方侧）：
  - S1 重复 ack 同 epoch 三连 true（幂等）；S2 双 capture 后 ack 旧代 true（残差格本体）；
  - S3 三代最旧/中间/最新全 true；S4 release 命中 true、release 后同 epoch ack false、旧代可 release；
  - S5 **per-pid 独立计数**（A 序列 10,11,12 与 B 序列 1,2 并行不串号；首调=1）；
  - S6 未来值/0/-1 false；T1 连发 6 代后前两代 ack false（**issued 末 4 窗口**）；
  - T2 release 清空窗口后下一 epoch **续号 7**（计数器独立于窗口表，非 back()+1）；
  - T3 34 连发仅末 4 可 ack（窗口 gating 先于 delivered 退休，后者 NAPI 面不可单独观测）；
  - 死 pid capture 不耗号（dead-pid null 后首个 live epoch=1）。

### 旧自建差与修复
旧模型=全局 `g_captureEpoch` + `unordered_map<pid,int32>` 单租约「新覆盖旧」：旧代 ack/重复 ack/
release-旧代 全误报 false，计数全局串号。新模型按官方结构照抄（生成器 `EpochIssueForPid`/
`EpochMarkDelivered`/`EpochDiscard` 三函数 + 4 个静态容器），常量 0x21/0x201 原值保留。

### 对照
`epoch-semantics.mjs`+`epoch-semantics2.mjs` 双侧输出 **diff 为空（逐行一致）**；v2 矩阵
`capture_epoch_chain` 0 差异；ack/release 15 组参数形态（含 pid=INT32_MAX/2147483648、
epoch=1.5/0/-1/Infinity）全 PASS。

## 2. displays scale_factor（P5）

- **[S]** 0x19e2c-0x19e4c：`scale = CGDisplayPixelsWide(id)/bounds.width`；width≤0 不除（1.0）；
  结果非 >0（含 NaN）fcsel 回 1.0。
- **[E]** 本机 Retina 3024×1964（`system_profiler`：3024 x 1964 Retina，逻辑 1512×982）官方实测
  **1**（CGDisplayPixelsWide 给逻辑宽）；旧硬编码 2.0 即 v1 残差格。
- 对照：full-parity `displays()` PASS（双侧 scale_factor=1）。

## 3. elementAtPoint 条件键（P6）

- **[S]** `BuildElement` 0x3cf64 键序 role→**subrole?→title?→description?**→value?…：三键均
  `CopyStringAttr` 成功才落键（0x3d144/0x3d1c8/0x3d220，属性读取失败整键省略）。
- **[E]** `elementAtPoint(1,2)`（AXMenuBar 无 AXTitle）：官方无 title 键 vs 旧 `AxTitleOrDescription`
  恒出 `""`；`elementAtPoint(760,16)`（菜单栏 item 有 title="Apple"）：双侧一致；
  `elementAtPoint(400,300)`（AXGroup，AXTitle 存在且空）：双侧 title="" 一致，且 **AXDescription
  存在且空时官方无 description 键** → description 加非空门（[I] 机制=CopyStringAttr 对 AXDescription
  走 0x2d538 模拟属性解析器早退，空值按未支持；title 无此门）。
- 对照：full-parity 三点全 PASS。

## 4. screenCaptureProbeWindows 重写（P7）

官方 0x87a0-0x8f00 反汇编 + `cgdump`（自写 C 直调 CGWindowListCopyWindowInfo 的原始表对照）：
- **[S]** 枚举 mask=**0x11**（OnScreenOnly|ExcludeDesktopElements；0x8820 mov w0,#0x11）——旧 0x1
  多列 4 个负层桌面元素窗（backstop/wallpaper/访达桌面层）。
- **[S]** 逐窗过滤：ownerPID≥1（0x8974）、windowId≥1（0x89f8）、kCGWindowIsOnscreen 键在且
  CFBoolean、kCGWindowAlpha>0（0x8a7c fcmp #0.0 b.ls）、bounds 键在且
  CGRectMakeWithDictionaryRepresentation 成功、宽高有限且 ∈(0, **32768.0**]（0x8b18
  0x40e0000000000000；分支向 [I]）。
- **[E]** cgdump 实测 BetterDisplay 1×1 窗 alpha=**0.000** → 官方 15 窗集合的第 5 个差即此。
- **[E]** title：win 9127（系统设置）kCGWindowName **存在且长 0**（cgdump name_len=0）→ 官方
  **null**、旧出 ""；非空名（WiFi len 4）双侧出串。规则=存在且非空才落串。
- **[S]** `acceptsLeftMouseDown`：官方 `CuaCopyWindowAcceptsLeftMouseDown`(0x92a38) =
  dlopen SkyLight → dlsym **SLSMainConnectionID**/**SLSGetWindowEventMask**（0x92b90 lambda
  字面量逐字）→ connID=0/符号缺/err≠0 → false；成功取 mask **bit1**（kCGEventLeftMouseDown）。
  **[E]** 程序坞窗（layer 20）官方 false，旧层号启发式误 true。旧注释「false ∈ {≥2147483600,
  24, 2001}」的观测表作废（那是对结果的拟合，非机制）。
- 对照：同进程 `probe-compare`：**16/16 窗 id 集合一致、0 字段差**（含 title null、accepts、bounds）；
  v1/v2 矩阵该格 0 差异（窗 id 逐跑漂移属环境动态，见 §0）。

## 5. preventActivation 门控族（P8）+ 输入 hold 取消锁存（P8b）

### 门控（0xbb000+0xe71 字节）
- **[S]** 全二进制读写点扫描：PreventActivation(0xefec 置 1)/ReenableActivation(0xf0a4 清 0)/
  IsFocusStealPrevented(0xf170 直读返回该字节) + 12 个读取点。
- **[E]** 门控态实测（gated-shapes/gated-order，零副作用——门控提前返回不执行动作）：
  - **校验前**：typeTextGlobal/pressKeyGlobal/keyDownGlobal/keyUpGlobal/holdKeyGlobal/
    holdKeyGlobalAsync/clickAtPoint/scrollAt/drag/dragAsync（gated `typeTextGlobal(42)` → false
    **不抛 TypeError**；gated `dragAsync([])` → **promise false**，[S] 0x1c624 尾调
    ResolvedBoolPromise(env,false)）。
  - **校验后**：activateApplication（gated `("x")` 仍抛 TypeError、`(42)` → false 不激活）、
    activateWindow（gated `(705,"x",158)` → false）。
- v1 残差格 `typeTextGlobal[""]`（A=false B=true）归因链：v1 矩阵对象序 preventActivation(48 行)
  先行 → 官方门控 false；旧自建无门控 true。**注意**矩阵 54 行 reenableActivation 已清门控，
  故该格另有第二根因（下条）。
- 生成器旧注释「官方 ("") → true（v1 该样本记 false 已过时）」**勘误**：未门控未锁存态 ""
  → true 成立（[S] 0x221cc 空 length 路径 w25=1；fresh 探针实测），但 v1 矩阵的 false 不是过时
  样本而是下述锁存。

### 取消锁存（0xbb000+0xe72 字节 bit0）
- **[E]** 前缀二分（bisect2 复刻 v1 矩阵序逐前缀探测）：**`cancelPendingInputHolds`**（矩阵 21 行）
  后 `typeTextGlobal("")` 翻 false；`cancelInputHoldsForSession`（垃圾参）不翻。
- **[E]** cph-probe：cancel 后 ttg=false，**reenableActivation 不清**（仍 false）；
  isFocusStealPrevented 保持 false（≠0xe71，独立锁存）。
- **[S]** 0xe72 读取点：typeTextGlobal +0x33c、pressKeyGlobal +0x310、keyDownGlobal/keyUpGlobal
  +0x308（均校验后）+ InputWorker/QueueHoldKeyToPid/WaitForInputHold/HoldKeyChordGlobal/
  TryRunSynchronousInputSequence（hold 族内部，本批不触及）。
- 修复：`g_inputQueueClosed`（既有 cancelPendingInputHolds 锁存）声明前移，typeTextGlobal/
  pressKeyGlobal/keyDownGlobal/keyUpGlobal 校验后读取 → false。
- 对照：cph-probe 双侧逐行一致（含 cancelInputHoldsForSession() 无参在同点抛错的形态）；
  gated-shapes/gated-order/prevent-gate 双侧 diff 空。

## 6. listApplications（P9）

- **[S]** 0x6f5c：`NSWorkspace.runningApplications` **原序**快枚举（无 sort 调用），逐 app：
  activationPolicy==Regular（0x70d4 cbnz 跳）、!isTerminated（0x70dc）、pid≥1（0x70ec）、
  **kill(pid,0)**：kill==0 或 errno==**EPERM** 才留（0x70f8-0x710c，ESRCH 死进程剔除）、
  `hash_set<int>` pid 去重（0x7128 __emplace_unique_key_args）。
- **[E]** 同进程 6 连交替（listapps-stab）：官方恒 `…,45219,69857,71349,77377,91805,44099,10801*`
  （自然序），旧自建恒 pid 升序（std::sort 所致）——稳定实现差。
- 修复：去 sort、补 isTerminated/pid≥1/kill 探测/去重，含 `<unordered_set>/<errno.h>/<signal.h>` include。
- 对照：listapps-stab 双侧逐行一致；v1 矩阵该格 0 差。

## 7. 终局对照（全部在本 ask 执行）

| 检查 | 命令 | 结果 |
|---|---|---|
| 全域形态套件 | `node full-parity.mjs ./rebuilt-new.node` | **ALL PASS**（63 项：displays/elementAtPoint 三点/probeWindows 同窗全字段/门控 11 面/非门控回归/ack·release 参数 15 形态） |
| epoch 语义 S1-S6 | `node epoch-semantics.mjs <addon> 705 721` 双侧 diff | 空（逐行一致） |
| epoch 语义 T1-T3 | `node epoch-semantics2.mjs <addon> 705` 双侧 diff | 空 |
| 门控三探针 | gated-shapes / gated-order / prevent-gate 双侧 diff | 空 |
| 取消锁存 | cph-probe 双侧 | 逐行一致 |
| v1 矩阵（49 面） | `node probe-matrix.mjs` 双侧 + v1diff | **0 形态差**（official-5 vs new，同窗口时段） |
| v2 矩阵（组1-4） | `node probe-matrix-v2.mjs <addon> out 705` 双侧 + 深对比 | **0 叶差** |
| 同进程窗口对照 | probe-compare / probe-winsets | 16/16 窗一致、0 字段差 |

演练链（/tmp/cua-resid-sweep）：`cp 真生成器 → python3 batches/residual-sweep.py（27 锚全中）→
python3 generate-mac-rebuilt.py（136 exports/136 implemented）→ node-gyp build
ax_native_mac_rebuilt（仅 5 条既有告警，无新告警）`。【勘误于批次 6·陈旧句】原句「真生成器
未被本批改动（仍含旧 `g_captureLeaseByPid` 8 处，补丁由 residual-sweep.py 落地）」为批时
状态；补丁现已落地真生成器——`EpochIssueForPid`/`EpochMarkDelivered`/`EpochDiscard` 已在
（生成器 1235/1244/1269 行），`g_captureLeaseByPid` 0 命中（batches/review-errata.md §7）。

## 8. 限制与未验证项（limitations）

1. **bounds (0,32768] 分支向**为 [I]（0x8b18-0x8b3c 四分支的 b.ls/b.gt 方向按字节序推定；
   常规窗口不可观测边界）。
2. **delivered FIFO 32 条退休路径** NAPI 不可单独观测（issued 末 4 窗口先行 gating，T3 实测
   佐证），按反汇编照抄未获行为级直证。
3. **subrole 空值行为**未获观测样本（无 AXSubrole 存在且空的元素可探）；按 title 同款
   「attr 成功即落键」实现。description 非空门为 [E] 观测 + [I] 机制注。
4. **activateAppFrameSurface 门控 focus_prevented 对象形态**（[S] 0x12330 reason=
   "focus_prevented"）【复核终判于批次 deadcode-review（2026-11-21）：可达，原判
   作废】——原判前提「字段名未反汇编恢复、无法构造合法 target」已被批次 6
   stray-closeup S5 推翻：七键（logicalPid/logicalBundleId/presentationWindowId/
   actualOwnerPid/actualOwnerBundleId/actualWindowId/surfaceKind，官方
   0x12174-0x12230 逐键取证）已恢复并实现解析门；0x12318-0x12348 控制流
  （FreshAXIsTrusted 真→g_preventActivation 字节 0xbbe71==1→focus_prevented）已按
   官方落地（生成器 S5 段）。可达构造=preventActivation() 置位后以合法七键 target
   调用（未授权探针环境先止步 not_trusted，真机授权面方可观测——[I] 未演练，
   安全铁律不真实抢焦点）。「本批未改其桩」为批时状态（现桩已由 stray-closeup
   全量替换）。终版依据见 batches/deadcode-review.md §4.1。
5. **0xe72 锁存的 hold 族内部消费点**（InputWorker/WaitForInputHold/HoldKeyChordGlobal/
   TryRunSynchronousInputSequence）未逐个复刻——v1/v2 矩阵与 full-parity 覆盖面内双侧一致，
   深层 hold 时序留待 hold 域批次。
6. **真注入路径**（clickAtPoint 合法参、drag 实拖、activateApplication 真激活）按安全边界
   未执行——门控态对照已覆盖「不执行」侧，未门控合法参侧沿用既有批次证据。
7. cancelPendingInputHolds 对 0xe72 的写为「置位」解读（[I]：0x261e4 读-改-写，toggle 不可
   排除但语义与 [E] 首调后恒关一致）。
