# 采集细节收口域对照清单（batches/capture_details.py）

批次：2026-11-20 · 域：采集细节收口（deadline 停机闸 / mainFlag 实义 / empty_capture_diagnostics 语义 / 级联2 细则）
官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.18.2 发行物，arm64——勘误于批次 6：版本原记 0.6.5 为旧基准）
补丁：`batches/capture_details.py`（20 hunks，独立可执行；锚失败非零退出）
演练：/tmp/capture_details_502/l1/l2/rehearsal（生成器副本 → 打补丁 → `generate-mac-rebuilt.py` → node-gyp `Release/ax_native_mac_rebuilt.node` → 双 addon 探针对照）

---

## ① 官方 deadline 停机闸（steady_clock 12s）

| 项 | 官方证据（反汇编） | 重建实现 |
|---|---|---|
| 常量 | CaptureApp `0xb4b8` / CaptureAppAsync `0xba18`：`mov #0x7800; movk #0xcb41,lsl#16; movk #0x2,lsl#32` = 0x2CB417800ns = **12.0s**（两条路径同款） | `deadline = now() + std::chrono::seconds(12)`（重建 sync/async 共用 BuildCaptureApp，常量单点） |
| 入口闸 | CollectCaptureAppSnapshot `0x2e6bc`：`now()>=deadline → *out=null`（null snapshot） | BuildCaptureApp 入口同判 → `env.Null()` |
| 逐属性闸 | 快照级 7 处（title 0x2ec3c/point 0x2eccc/size 0x2ed00/mainFlag 0x2f050/focused 0x2f07c/AXChildren 0x2f2e0/AXWindows 0x2f338）；CollectElementSnapshot **20 处**；CollectMenuBarElements 3 处；CopyBestWindow 3 处 | 结构性三处：BuildTreeNode 入口（0x349dc 同款）+ children 读 + 递归循环；快照级 children 读/循环/menubar 段/级联步/mainFlag/focused/bounds/GetWindow 全闸 |
| 中断树遍历 | children 循环 `0x2f434 b.ge` 跳出；menubar 段整段跳过 | 同款循环 break + menubar 入口闸 |
| 活体实证 | BetterDisplay pid 1236：官方 captureApp 计时 **12032ms**（闸真触发）→ els=0 | 重建同 pid **12035ms** → els=0，输出逐字节一致 |

## ② mainFlag 官方实义（0x2f060 切换）

| 字段 | 官方（反汇编 0x2f050-0x2f0a4） | 旧实现（勘误） |
|---|---|---|
| `main` | `CopyBoolAttr(选中窗, CFSTR@0xb5758, false)` **直读**——cfstring 0xb5758 逐字 `"AXMain"`（本清单实测解析）；存 snapshot+0x90；deadline 闸（0x2f058 超时跳过保持 false） | AXMainWindow id 对比 focused id（上域形态近似；常态同值，多窗 app 聚焦非主窗时分歧） |
| `focused` | `(原始 window_id == CopyFocusedWindowId(app))`（0x2f088-0x2f0a0；CopyFocusedWindowId 0x2cca0 = AXFocusedWindow→_AXUIElementGetWindow；id==0 或读错 → false）；存 snapshot+0x91 | `focusedOk`（AXFocusedWindow 读取是否成功）——级联 1/3 同值，级联 2 中 focused 恢复可读时分歧 |
| CaptureSnapshotToNapi | 两键**无条件**发射（0x30108/0x30170） | 同 |

**切换后同值验证（域指令要求）**：Finder 721 `main=true/focused=true` 双 addon 同值；iTerm 69857 `main=false/focused=false` 双 addon 同值（其 AXWindows[0] 非主窗）✅。

## ③ empty_capture_diagnostics 语义（双触发）

- **触发A `cg-only-no-ax-window`**（[S] 0xaa225 逐字；0x2f204 assign + 0x2f23c log）：无 AX 窗（级联3）且有 CG 候选——window 块整体取候选、menubar 照收（els 可非空）；children 侧**硬编码** `-25212/-1`（`mov w6,#-0x627c / mov x7,#-1`），selected_window_id=0。
- **触发B `ax-window-empty-tree`**（[S] 0xaa24a 逐字；0x2f544 assign + 0x2f5ac log）：AX 窗在手但 els 向量空（0x2f534 begin==end）——children 侧传实测值（读失败 -25212、count 或 -1）；0x2f604 二次 NSLog 携 out=nullptr 仅日志。**上午健康样本未见此键的根因：两触发点之外官方恒不写 snapshot+0xf0**。
- 键发射条件：root 尾键 `empty_capture_diagnostics`（capture_epoch 之后）与 window 块 `empty_capture_reason`（focused 之后）均**非空才发**（0x30afc / 0x302dc）。
- 格式串 [S] 0xb5978 逐字：`%s pid=%d requested_window_id=%u cg_window_id=%u cg_onscreen=%d selected_window_id=%u focused_error=%d focused_has_element=%d focused_window_id=%u main_error=%d main_has_element=%d main_window_id=%u windows_error=%d windows_count=%ld ax_window_ids=%s children_error=%d children_count=%ld`
  - **ax_window_ids 非空无尖括号**（旧实现 `<..>` 包裹为勘误——pid 1260 样本 `ax_window_ids=9043` 实证）；空为字面 `"<none>"`（0xaa407）；分隔符 `,`（0x32a4c push_back 0x2c）。
  - windows_count 读取失败/非数组记 **-1**（0x329a0 默认）。
- 无 AX 窗且**无 CG 候选 → 整体 null**（0x2ebbc cbz→0x2ecec）——旧版产出 window_id=0 快照的勘误（pid 531/771/925/926/25220/3681 双 addon null 对照通过）。

## ④ 级联2 多窗选择细则（CopyBestWindow 0x32094）

官方三步级联，**每步前 deadline 闸，全程无 CG 匹配**：

1. `AXFocusedWindow`（0x320f4，类型校验后即返）
2. `AXMainWindow`（0x32158）
3. `AXWindows[0]`（0x32214：count>=1 且首元素类型校验通过；count==0 不取）

旧「CG layer-0 面积最大候选 id 匹配」系 iTerm 69857 单样本巧合（该窗恰为 AXWindows[0] 且 CG 面积最大）——勘误删除。CGWindowCandidate（FindBestCGWindowForPid 0x3174c，CG 候选先行 0x2e990 无条件）仅服务 window_id 兜底（GetWindow 失败→候选 id，0x2efcc→0x2efd4）与 cg-only 回落段。

### FindBestCGWindowForPid 候选细则（0x3174c 逐条，勘误合并）

- 硬门：owner==pid → **layer==0**（0x3192c cbnz 弃）→ windowId>=1（0x31970）→ bounds 可解析 → **width>=2.0 && height>=2.0**（0x319dc/0x319e4）→ **面积>=4.0**（0x319f0）。BetterDisplay 1×1 帮助窗 [0,981,1,1] 由此被拒（旧版误收 9043 → window_id/surfaces/诊断 cg 字段 5 处差异的根因）。
- 计分：`score = 面积 + (onscreen ? 1e12 : 0)`（0x31a34 `0x426D1A94A2000000` = 1000000000000.0；onscreen 非 CFBoolean 视 false 不弃）——**onscreen 恒压 offscreen**；严格大于才替换（0x31a54 cset le + tbnz 跳过存储），并列保首个。
- 旧 [E] 三样本（QQLive→158/Safari→8673/Finder 佐证→6356）在新规则下不变（均为唯一过门候选）。

## 域内顺带勘误（同批合入）

1. **AXUIElementSetMessagingTimeout 逐位复刻**：官方 4 处调用点（0x2e928/0x9dc4/0xd848/0xdfd8 + 0.75 位点 0x27c90）均 `fmov s0, w8`（float 0.3f 位模式写入 S 寄存器→d0 高 32 位清零）→ CFTimeInterval(double) 实收**非规格化 0x000000003E99999A ≈ 6.9e-39**（官方 float 原型声明产物）。旧 6.0 为无二进制依据推断；实数 0.3 亦非逐位同值（1236 实测 49ms vs 官方 12032ms——逐位复刻后同燃尽）。
2. **WarmAccessibilityTree 复刻**（0x2bf88）：入口闸→`AXManualAccessibility=true`（0x2c004）→闸→`AXEnhancedUserInterface=true`（0x2c02c，cfstring 0xb56b8）→launch-key=`bundleId+":"+to_string(launchDate)`（无 app `"missing:"+pid`）→全局 mutex 下 `unordered_map<int,string>`（0xbc0c0）查异——**「本次启动首拍」返回 true**。
3. **WaitForChildrenStableUntil 复刻**（0x2d320）：首拍且得窗时执行——60ms（0x3938700ns = 60,000,000）轮询选中窗 AXChildren 计数，连续第二次同非零值即稳定返回，否则轮询至 12s 燃尽（病理 app 的 12s 去向；els=0→触发B 的前置）。
4. **window_id 兜底勘误**：GetWindow 失败→CG 候选 id（0x2efd4），删除无依据的 `CgFirstWindowIdForPid`（CG 全列表首个属主窗）。
5. **bounds/GetWindow 读闸**：窗口路径 bounds（0x2eccc/0x2ed00）与 GetWindow（0x2ef8c）超时保持零界/无 id（1236 官方 bounds=[0,0,0,0]、window_id=null 的来源）。

## 双 addon 对照结果（node 直调，同输入比形态；2026-11-20 本机）

| pid | app | 级联/路径 | 结果 |
|---|---|---|---|
| 垃圾参 null/-1/999999999/0.5 | — | 入口 | 4/4 null 同值 |
| 705 | QQLive | 级联3 cg-only + 触发A | ALL MATCH（含 diagnostics 逐字节；els=7） |
| 721 | Finder | 级联1 | ALL MATCH（main=true focused=true 同值；els=12；winId=6356） |
| 69857 | iTerm2 | 级联2 AXWindows[0] | ALL MATCH（main=false focused=false；winId=3918） |
| 1236 | BetterDisplay | 触发B ax-window-empty-tree | ALL MATCH（双端 ~12s 燃尽；els=0；winId=null；diagnostics 逐字节含无尖括号 ids） |
| 1260 | SafariPlatformSupport | 级联3 els=0 + 触发A | ALL MATCH |
| 666/697/706/710/1219 | 各 GUI app | 级联1/3 | 5/5 ALL MATCH |
| 531/771/925/926/25220/3681 | 无窗 | 无 AX 窗无 CG 候选 → null | 6/6 null 同值（新 null 路径） |
| 721 二连拍 | Finder | warm 缓存 | 首拍含 stabilize 等待、二拍跳过（−160ms）；els/main/winId 双端同值 |

合计 16 pid + 4 垃圾参全对齐；els 计数 10/10 同值；1236 双端 12s deadline 燃尽同形态。

## 未验证/已知限制（limitations）

1. **deadline 闸的「正常运行中触发」仅 1236 一例活体样本**（病理 app 燃尽型）；人为构造的树上超时中断（健康树中途到点）未单测——需受控慢 AX 目标，本机不可造。
2. **树采集速度差**：官方 CollectElementSnapshot 走 AxBatchRead（0x35dac 批量属性读），重建逐属性读——Finder 首拍 3628ms vs 官方 838ms。巨树（重建 >12s 而官方 <12s）时 els 截断位会分歧；属 elements 域（批量读未实现），非本域修改面。
3. **CollectElementSnapshot 20 处逐属性闸简化为 3 处结构性闸**（入口/children 读/递归循环）：超时瞬间的字段级省略形态（部分字段的节点）未逐属性复刻；标量单读由 0.3（位模式）MessagingTimeout 兜底。
4. **官方 CopyAppFocusedElement/CopyPipPresentationWindowId/CollectRelatedSurfaceSnapshots/AXDefaultButton 读（0x2e948/0x2eff4/0x2f028/0x2f2f0）**未复刻（本域四项外；surfaces 现形态按旧 [E] 单 surface 实证）。
5. **AXIsProcessTrustedWithOptions 入口闸**（0x2e800，prompt=false；不信任→null）与 **LivePidMatchesExpectedBundle**（0x2e894）未复刻——本机探针环境恒信任，加了无法对照验证；行为等价性留待 P6。
6. **官方 NSLog vs 重建 fprintf(stderr)**：内容逐字节一致，传输层不同（NSLog 自带时间戳前缀；批次3 先例）。
7. iTerm 69857 为级联2 活体样本；AXMainWindow 命中级联 2 中步无活体样本（反汇编 0x32158 依据），多窗 app 聚焦非主窗时 `main=false + focused=true` 组合待真机补证。
