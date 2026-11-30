# 窗口分类与对话框面（dialog-surfaces）——取证与对照清单（批次 5，2026-11-20）

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928 B）。自建：`build/Release/ax_native_mac_rebuilt.node`（批次 4 后 611,400 B →
本批后 630,312 B）。补丁：`batches/dialog-surfaces.py`（8 处锚替换，869 行）；生成器 8007 → 8687 行（净增 680 行）。

证据标注：[S]=strings/反汇编逐字（含地址）；[E]=双 addon 探针实测（本批，2026-11-20）；
[I]=按证据族推断（样本不可得或死码）。

---

## 1. 域函数取证总表（官方符号 → 语义）

| 官方符号 | 地址 | 语义（[S] 反汇编） |
| --- | --- | --- |
| `IsPipSurfaceContainer(__AXUIElement const*)` | 0x37c58 | AXRole（cfstring 0xb55f8 逐字）为 CFString 时 CFEqual 链：AXWindow(0xb58d8)/AXSheet(0xb58f8)/AXDialog(0xb5918)/AXPopover(0xb5938) 任一命中 |
| `CopyPoint(el, CGPoint&)` | 0x2d748 | AXPosition → AXValueGetTypeID 类型校验 + AXValueGetType==kAXValueTypeCGPoint(1) → AXValueGetValue 布尔化 |
| `CopySize(el, CGSize&)` | 0x2d814 | 同构，AXSize + kAXValueTypeCGSize(2) |
| `CopyWindowById(el, uint, deadline)` | 0x37938 | wid==0/超时→null；AXWindows 逐元素（deadline 闸 0x379fc）类型校验 + `_AXUIElementGetWindow==id`（0x37a5c）→ CFRetain 返回 |
| `CopyRequestedSurfaceById(el, uint i, int j, deadline)` | 0x31c58 | 见 §2 |
| ↳ 入队 λ `$_2cl(const void*, void*)` | 0x37ad8 | AXUIElement 类型 + GetPid>=1 + 队列 CFEqual 去重 + 队列<64（cmp #0x40）→ push {el,depth}；否则 CFRelease（消费 CopyAttributeValue +1） |
| `CopyPipPresentationWindowId(el, int, deadline)` | 0x33454 | 见 §3 |
| `CollectRelatedSurfaceSnapshots(el, uint i, int j, deadline, el**)` | 0x337b0 | 见 §4（surface_kind 分类学权威实现） |
| `AxSurfaceSnapshotData` | 拷贝/析构 0x34834/0x348ec/0x385a4 | 0x50 字节：+0x00 actual_window_id / +0x04 presentation_window_id / +0x08 std::string surface_kind / +0x20 std::string relation / +0x38 owner_pid / +0x3c bounds int32×4（推入序列 0x34348-0x34394 逐偏移） |
| `CopyInteractiveWindowsAtPoint(CGPoint, uint)` | 0x77780 | 见 §6 |
| `IsCuaHelperGhostOverlay(int,int,int,bool)` | 0x8fd78 | 见 §7 |
| `ghost_cursor_window_id()` | 0x605c4 | 全局会话表首元素 +0x4c 的 windowNumber；空表 0 |

## 2. CopyRequestedSurfaceById（0x31c58）——请求窗解析（对话框内窗号可达）

- 四前门（0x31c94-0x31ca4）：`(int)i < 1`（i=请求窗 id）、`j == 0`（j=app pid）、
  `el == null`、直查（CopyWindowById(i)）命中——任一翻转即返直查结果。
- 种子序（各带 now()<deadline 闸与诊断码 0x16/0x17/0x18）：AXFocusedWindow(0xb56f8) →
  AXMainWindow(0xb58b8) → AXWindows(0xb5678) 逐项（上限 0x400，0x31df4 cmp）→ CFRetain
  → 入队 λ（depth=0）。
- BFS（读位迭代 ≤63=0x3e，0x31fc0；队列容量 ≤64）：
  - 命中：`_AXUIElementGetWindow(el) == i`（0x31eb4）→ CFRetain 返回（0x31fec）。
  - 下行：depth ≤ 7（0x31ebc）读 AXChildren（诊断码 0x15）；逐子 ≤0x3ff（0x31f3c）
    + 逐子 deadline 闸（0x31f44）+ 类型校验 + **IsPipSurfaceContainer 通道**（0x31f80）
    → CFRetain → 入队 λ（depth+1）。
- 出口统一排空队列（CFRelease 逐项，0x31ff4-0x32020）。

## 3. CopyPipPresentationWindowId（0x33454）——呈现窗锚定

- `__isPlatformVersionAtLeast(1, 14, 2, 0)`（0x3480 四寄存器实参）门：macOS≥14.2 走父链。
- 父链上行：种子 + 至多 8 个父节点（0x3354c cmp x21,#0x8）；逐节点 GetPid>=1 门
  （0x334f4-0x33504）；`pid == ownerPid` 且 `_AXUIElementGetWindow` 成功非零 → 记候选
  **不 break、逐级向上覆盖**（0x33540-0x33548——取最高宿主窗）；CFEqual 防环（0x335a4）
  + 逐级 deadline 闸。
- 旧系统（<14.2）回落：对 el 直读 `_AXUIElementGetWindow`（0x336d0）。
- 返回打包（0x33734-0x33740）：`ok<<32 | (wid&0xff) | ((wid>>8)<<8)`（低 32 位重构即 wid
  原值）；消费方 0x2eff8-0x2f008：bit32 错误位 → 回落 snapshot+0x80（已存 window_id）。
- 捕获路径接线（0x2f020-0x2f028）：`CollectRelatedSurfaceSnapshots(elsWin, i=pid,
  j=presentationWid, deadline, &outDefaultButton)`——j 锚定窗即本函数产物，i=app pid。

## 4. CollectRelatedSurfaceSnapshots（0x337b0）——surface_kind 分类学（本域核心）

- 前门（0x337dc-0x337e8）：`(int)i(pid) < 1` / `j(锚定窗 id) == 0` → 空向量。
- 锚定（10 层展开 0x33818-0x33c78）：父链上行找 `_AXUIElementGetWindow == j` 的节点作
  BFS 根；命中/超时/读失败/走尽的所有出口均为「根持 +1」所有权形态（超时与读失败回落
  **原元素**：0x33c78 释放游标 + 0x33c84 CFRetain 原元素——重建以 entryOwned 簿记等价）。
- BFS（迭代读位 ≤63=0x3e 0x34064；队列 ≤64=0x40 0x33f5c）逐项：
  1. `outDefaultButton` 未填时读 **AXDefaultButton**（cfstring 0xb5878；AXUIElement 类型
     才写 `*out`，+1 所有权移交调用方，0x33cc4-0x33d28）。
  2. 发射门：GetPid>=1 + GetWindow 非零 + seen 窗号去重（0x33dcc-0x33e04）+ CopyPoint
     成功 + CopySize 成功且 **w>0 且 h>0**（0x33e0c-0x33e4c）。
  3. 字段：actual=wid / presentation=j / kind="window" 缺省 / relation=(wid==j?
     "presentation_root"(0xaa43c) : "ax_descendant"(0xaa44e)，0x34128 csel) /
     owner=pid / bounds=fcvtzs 饱和 int32（NaN→0，±2^31 夹逼，0x33ef0-0x340a4）。
  4. **分类级联**（0x3415c-0x34338，级联序逐字锚）：
     | 优先级 | 条件 | surface_kind | 字面锚 |
     | --- | --- | --- | --- |
     | 1 | AXIdentifier == "open-panel" | `open_panel` | 0xaa45c/0xaa467 |
     | 2 | AXIdentifier == "save-panel" | `save_panel` | 0xaa472/0xaa47d |
     | 3 | AXRole == "AXPopover" | `popover` | 0xaa488 |
     | 4 | NSRunningApplication(pid).bundleIdentifier caseInsensitiveCompare == "com.apple.appkit.xpc.openAndSavePanelService"（cfstring 0xb59d8 逐字） | `open_panel` | 0xaa490 |
     | 5 | AXRole ∈ {AXSheet, AXDialog}（字面 0xaa2bb/0xaa2c3） | `attached_dialog` | 0xaa4bd |
     | — | 其余 | `window`（缺省） | 0xaa4cd |
     级联 4 即 **openAndSavePanelService owner 判定**：系统保存/打开面板宿主进程
     bundle 命中 → 归类 open_panel（面板服务双面板共用宿主，无法区分开/存——identifier
     优先级 1/2 才能区分）。
  5. 发射后 seen 追加 wid（0x34568）。
  6. 下行：depth ≤ 7（0x33d54）读 AXChildren 逐子：类型 + IsPipSurfaceContainer +
     队列 CFEqual 去重 → CFRetain 入队 depth+1。
- NAPI 序列化（CaptureSnapshotToNapi 0x30554-0x307b0）键序：
  `actual_window_id` → `presentation_window_id` → `surface_kind` → `relation` →
  `owner_pid` → `bounds`（array<int,4> → SnapshotBoundsToNapi）。

## 5. 捕获路径接线（CollectCaptureAppSnapshot 0x2e660 内）

- **请求窗前置**（0x2ea9c-0x2eb18）：`requestedWindowId != 0`（NAPI arg1）→
  CopyRequestedSurfaceById；命中跳过级联（0x2eab8）；未命中 `w28=1`（0x2eb14）→
  snapshot+0xd0 → NAPI 条件布尔键 **window_id_fallback**（0x301d8-0x3020c，键序在
  focused 后 empty_capture_reason 前）→ 照走级联。
  - [I] 0x2eacc 侧 `[x29-0xa0]==1` 分支的 w28 无前置写点（UB 死码判定）——fallback
    键仅由未命中路径置位。
- **NAPI 第二参数**（CaptureApp 0xb424-0xb69c）：argc≥2 且 `typeof arg1=="number"` →
  `napi_get_value_double` → fcvtzu 卫兵（NaN/负/≥2^32 → 0）；否则 0。
- **window 段键序**（0x2fe7c-0x302dc 实测序）：title → bounds → window_id(条件) →
  presentation_window_id(条件) → main → focused → window_id_fallback(条件) →
  empty_capture_reason(条件)。
- **AXDefaultButton 消费链**（0x2f2e8-0x2f38c）：elsWin 再读 → app 再读 → [sp+0x58] →
  CollectElementSnapshot 末参（元素域 OK 按钮标记）。本重建元素域未消费该参数（见
  限制 4），out 持有至函数尾释放防漏。

## 6. CopyInteractiveWindowsAtPoint（0x77780）——WindowServer 点位交互窗扫描

- `ownWindowId == 0` → 0（0x377ac）；`CGWindowListCopyWindowInfo(0x11, kCGNullWindowID)`
  （0x377bc：OnScreenOnly|ExcludeDesktop）；空表 → 0。
- 逐窗（前后序）门链：kCGWindowNumber int32 读成且 ≥1（0x3797c-0x37990）→
  CGRectMakeWithDictionaryRepresentation + 非 null/非空 + ContainsPoint（0x379a0-0x379dc）→
  kCGWindowAlpha float64 读成且**有限**（0x379e0-0x77a20 位型 isfinite 链）。
- `winId == own` → 记 own 继续（0x377a24-0x377a40）。
- fullyOnDisplay：CGGetActiveDisplayList(32) 任一屏含 point 且含窗矩形（0x77a90-0x77b34）。
- **Dock/Window Server 剔除**：layer ≥ 0x14(20) 且 ownerName（CFStringCompare，
  "Dock" 0xb6158 / "Window Server" 0xb6178 逐字）命中且 fullyOnDisplay → continue。
- ghost 光标窗特例（0x77ba0-0x77bd4 ccmp 链）：自 pid + winId==ghost_cursor_window_id()
  + sharing==0 + layer≤999 → 视作常规交互窗走 overlay 判定。
- `IsCuaHelperGhostOverlay(ownerPid, winId, sharing, fullyOnDisplay)` 真 → topInteractive
  跟踪（0x77894，返回不消费）；**假（首个非覆盖真窗）→ 终止**，打包
  `(ownFound ? winId<<32 : 0) | (ownFound ? own : winId)`（0x77c28-0x77c40）。
- 消费方（ZcPipController copyInitialHitSurface 0x7c4a4-0x7c544）：低 32 位 == 入参才
  panel_hit_testable；高 32 位（背后首个真窗）记 [x19+0xa64] → windowserver_frontmost。

## 7. IsCuaHelperGhostOverlay（0x8fd78）

- 四参门（0x8fdac-0x8fdc0）：pid≥1 / winId≥1000(0x3e8) / sharing==0 / fullyOnDisplay。
- bundle 双名单（caseInsensitiveCompare，0x8fe08/0x8fe1c）：`dev.zcode.cua-helper`
  （0xb6198）/ `dev.zcode.cua-helper.dev`（0xb61b8）逐字。
- 自身 pid → false（0x8fe2c-0x8fe30）。
- 外部 helper pid：8 槽判定缓存（互斥锁全局 0xbcd70；槽 {pid, verdict@+4, expiry@+8}；
  TTL = 0x12A05F200 ns = 5s，0x9022c movk 链；槽选择：pid 命中 > 过期槽 > 最旧）；
  miss → SecCode 校验：SecCodeCopySelf → SecCodeCopyDesignatedRequirement（自身 DR）→
  SecCodeCopyGuestWithAttributes(kSecGuestAttributePid 的 pid guest) →
  SecCodeCheckValidity(guest, 0x11 kSecCSCheckAllArchitectures, dr) == errSecSuccess
  （0x8ffcc-0x900bc）。
- 【复核终判于批次 deadcode-review（2026-11-21）——取代下条原判】路径 B
  （0x90114-0x9021c dev DR 串回退校验）**可达**：0x90114 全前驱枚举=2——
  ①0x8ffd8 `b.eq`（getpid==pid 二查）：死边（0x8fe30 `b.ne` 已排除 pid==self，
  getpid 进程内不可变，支配矛盾）；②0x90108 `tbz w25,#0`（原始字节 0x36000079）：
  活边（路径 A 任一步失败——CopySelf/CopyDR/CFNumberCreate/CFDictionaryCreate/
  CopyGuest 失败或 CheckValidity(guest,0x11,dr)!=0——即入）。死边终版集合仅
  {0x8ffd8, 0x90120}（二者同为 getpid==pid 二查 b.eq）；已按官方逐块回补复刻
  （SecRequirementCreateWithString(0xb61d8 串,0)→SecCodeCheckValidity(guest,0,
  req)，batches/deadcode-review.py D1 落本域生成器段）。原判（只覆盖 ① 死边、
  漏 ② 活边）作废，终版证据链见 batches/deadcode-review.md §2。
- 【原判存档·已作废】0x8ffd4-0x8ffd8 `b.eq 0x90114`（getpid==pid 时）与既有
  0x8fe30 `b.ne` 到达集矛盾——该路由（SecRequirementCreateWithString 0xb61d8
  dev-DR 串）判定不可达死码，不复刻。（判据缺陷：只枚举死边 b.eq 前驱，漏
  0x90108 tbz 活边前驱——见上条终判。）
- SecCode 五符号 dlopen Security 解析（binding.gyp 未链该框架——批次 4 CoreVideo/
  libsqlite3 同款零构建面改动先例）；`<Security/Security.h>` 头已在生成器包含（仅类型）。

## 8. 诊断通道（last_ax_operation 操作码全表，未实现——记录备查）

官方本域函数经 thread_local `g_active_capture_diagnostic`（TLV 描述符 0xbbe38，24B）写
`AxCaptureDiagnosticState+0x19` 字节码；该状态仅经 captureAppDiagnostic（0xc350 键
`last_ax_operation`，授权面）暴露。本重建该导出恒 null（capture 细节域 [E]），写码不可
观测，故未建状态机。实测码位：IsPipSurfaceContainer=8 / AXManualAccessibility 置位族
6,7 / CopyPoint=0x10(16) / 子读=0x15(21) / focused 种子=0x16(22) / main 种子=0x17(23) /
AXWindows 读=0x18(24) / CopyRequestedSurfaceById 子女=0x15 / BFS 访问=0x1e(30) /
CopyPipPresentationWindowId=0x19(25)/0x1e。

## 9. 双 addon 行为对照（[E]，2026-11-20 本批演练）

命令（/tmp/dialog-surfaces-rehearsal）：打补丁（8 锚全中）→ `python3
generate-mac-rebuilt.py`（136 exports/136 implemented）→ `cd build && make
ax_native_mac_rebuilt`（630,312 B，仅既有告警，无 5i 新告警）→ `node compare.js`。

| 对照项 | 官方 vs 自建 | 说明 |
| --- | --- | --- |
| captureApp() / ("x") / (-1) / (999999999) / (999999999,123) | **SAME** | 垃圾参安全面（null 同形） |
| captureApp(999999999, NaN/-5/1e12/2^32) | **SAME** | 第二参 fcvtzu 卫兵（→0 同形） |
| captureApp(705) 全量 | **SAME** | 该 pid 当前整体 null（两addon同形） |
| captureApp(721 Finder) 顶层键序/window 段/surfaces 全量/surface[0] 键序 | **SAME** | 真实 CollectRelated 输出（单 window/presentation_root 表面） |
| captureApp(721, 6356=真窗号) window+surfaces | **SAME** | CopyRequestedSurfaceById 直查命中路径 |
| captureApp(721, 999999) window+surfaces | **SAME** | 未命中回落级联 + window_id_fallback:true（键位= focused 后，两addon键序数组逐字同） |
| captureApp(69857 iTerm) 同上四组 | **SAME** | 第二窗口面复核 |
| captureApp(721,0)/("x") 与无参 window+surfaces | **SAME** | 第二参 0/非 number 中立性（全 JSON 不等系 AX 树波动——两次无参调用亦不等，两addon同因） |

## 10. 限制与未验证项（limitations）

1. **对话框表面无真机样本**（[S+二进制] 构造器级实现，[I] 待样本）：attached_dialog/
   popover/open_panel/save_panel 分类、多表面 relation=ax_descendant、AXDefaultButton
   out 非空形态——按官方指令不得拉起保存面板（干扰用户），现有窗口面（Finder/iTerm）
   无对话框样本。[E] 仅覆盖单 window/presentation_root 表面（与旧假表面同形——回归零差）。
2. **CopyInteractiveWindowsAtPoint / IsCuaHelperGhostOverlay 无行为对照**：消费面
   （pip 交互测试面板域：pip_start_interaction_test_panel 等导出）未实现，静态件仅有
   编译验证；官方返回打包消费链（panel_hit_testable/windowserver_frontmost）随该域
   补齐后复核。
3. **IsCuaHelperGhostOverlay 缓存最旧槽选择序** [I]：pid 命中/过期槽有 [S]，全部未命中
   时最旧槽的并列平局序未逐槽取证（结果等价——仅性能差异）。
4. **AXDefaultButton 消费链未接线**：官方将 out 传 CollectElementSnapshot 末参（元素域
   OK 按钮标记，AXButton/OKButton/AXTitleUIElement/AXSelected/AXVisibleChildren 字面族）
   ——本重建元素快照（BuildTreeNode）无该参数，out 仅解析后尾释放（无输出差异；
   官方 elsWin/app 双再读链 0x2f2e8-0x2f38c 因同因未复刻）。
5. **诊断操作码未实现**（见 §8）：last_ax_operation 状态机为 capture 细节/诊断域资产，
   本域仅记录码位。
6. **ghost_cursor_window_id 恒 0** [I]：重建 5g ghost 引擎纯逻辑态无 NSWindow；等价
   「无 ghost 光标窗」官方分支形态。真实现待 ghost 窗口域补真实 NSWindow 后回归。
7. **官方 0x2eacc `[x29-0xa0]==1` 死码分支**（w28 未定义）未复刻（[I] UB 判定，见 §5）。
8. window 段 presentation_window_id 官方 cg-only 路径键缺失形态未改动——沿用 capture
   细节域已 [E] 定型的发射条件（windowId!=0 时发；值在有 AX 窗时=presentationWid）。

## 11. 演练可复现命令序列

```bash
mkdir /tmp/dialog-surfaces-rehearsal && cd <repo>/packages/zcode-cua-helper/native/reverse
cp -R generate-mac-rebuilt.py binding.gyp data src batches /tmp/dialog-surfaces-rehearsal/
cd /tmp/dialog-surfaces-rehearsal
python3 batches/dialog-surfaces.py generate-mac-rebuilt.py   # 8 锚全中
python3 generate-mac-rebuilt.py                               # 136 exports
# binding.gyp include 本地化后：node-gyp configure && cd build && make ax_native_mac_rebuilt
node compare.js /tmp/dialog-surfaces-rehearsal/build/Release/ax_native_mac_rebuilt.node 721
```
