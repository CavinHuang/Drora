# duqu24 读链行为对齐域批（批次 24，2026-11-23）——证据文档

任务：矩阵实测 2 项读链行为差距（`parity/parity-findings.md` G4/G8；运行记录
`/tmp/cua-parity/runs/full-unlocked` R 层）在我方实现对齐官方。
对照官方：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
Contents/Resources/ax_native.node`（3.19.1，1,088,928B，sha `befbf878…`，只读取证未修改）。
补丁：`batches/duqu24-batch24.py`（anchor replace + `--check` 三态，仿 c1/d3 形）。
交付物仅补丁脚本+本文档；仓库 `generate-mac-rebuilt.py`/`src/` 本批不直接改动（整合员
按战役惯例应用），`build-cua-helper-app.mjs` sha 常量、`parity/` 矩阵代码未动，零 commit。

证据等级：[S]=官方二进制反汇编/strings 逐字（objdump/otool/nm）；[E]=双宿主单发/矩阵
实测；[I]=推断（未定谳）。

---

## 一、G4 getWindowId 恒 null 桩 → 官方真值链

### 1.1 差距基线（[E]）

- 矩阵 `full-unlocked` R 层 4 例 stable：`R/getWindowId/e2e-text|e2e-btn|e2e-scroll|
  e2e-log`，差异路径 `.ret.value`：官方 `["num",5468]` vs 我方 `null`（矩阵目标窗
  window_id=5468）。`R/getWindowId/noargs` 双侧 null（same）。
- 单发复现（2026-11-23，`/tmp/cua-parity/dbg-*`，Chrome pid 66463 窗）：官方
  `getWindowId(axh-1)`→`2799`；我方旧产物→`null`。
- 我方旧实现（`src/ax_macos.mm` 生成器 IMPL 同文）：`GetWindowId` 为不读参数的桩
  （`return info.Env().Null(); // [E] 未授权环境恒 null`——该 [E] 结论只覆盖未授权
  环境，解锁态官方给真值，注释以偏概全）。

### 1.2 官方反汇编取证（[S]，objdump -d + otool -Iv + nm）

官方 handler `__ZN12_GLOBAL__N_111GetWindowIdERKN4Napi12CallbackInfoE`
@**0x147fc**（424B；下一符号 `CaptureWindowImage`@0x149a4 定界）：

| 地址 | 指令/调用（stub 解析 otool -Iv） | 语义 |
| --- | --- | --- |
| 0x14814 | `str xzr,[sp,#0x10]` | `RetainedAxElement ref{}` 零置 |
| 0x1481c | `bl 0x42a00 ResolveRef(info,&ref)` | argc==0/非 string/未注册 → false |
| 0x14820 | `tbz w0,#0 → 0x14870` | miss → napi_get_null 返 null（0x14878） |
| 0x14828-0x14834 | `ldr x19,[sp,#0x10]; mov x0,x19; add x1,sp,#0xc; bl 0x942fc` | **`_AXUIElementGetWindow(ref.element,&fwid)`**（0x942fc=`__AXUIElementGetWindow`） |
| 0x14838-0x14844 | `ldr w8,[sp,#0xc]; cmp w0,#0; ccmp w8,#0,#4,eq; b.ne 0x148d0` | **双门：err==0 且 fwid!=0** 才走数值支（err!=0 或 fwid==0 → eq 落 0x14848 null 支） |
| 0x148d0-0x148dc | `ucvtf d0,w8; bl 0x947f4` | `napi_create_double(env,(double)fwid)`（0x947f4 stub 实名） |
| 0x14848-0x14850 | `bl 0x94908` | `napi_get_null`（err/fw==0 路径） |
| 0x148c4-0x14940 | `ldr x19,[sp,#0x10]; cbnz; bl 0x93d68` | 尾部 `CFRelease(ref.element)`（ResolveRef 的 CFRetain 保留引用，全出口；miss 路径槽零置不释放） |

**要点**：官方对 ref 元素**直接** `_AXUIElementGetWindow`——不读 AXWindow 属性链、
不经 kAXWindowNumberAttribute（任务书预设的「AXWindow→_AXWindowNumber 链」按
二进制证伪，官方无此中转）。

### 1.3 修改点（补丁 op G1）

`GetWindowId` 桩整体替换为官方形：`ResolveRef` miss → null；命中 →
`_AXUIElementGetWindow`，`err==kAXErrorSuccess && fwid!=0` → `Napi::Number`，否则
null；尾部 CFRelease 保留引用。纯只读，无副作用面。

### 1.4 复测（[E]）

| 项 | 官方 | 我方（批次后） | 判定 |
| --- | --- | --- | --- |
| `getWindowId(axh-1)`（Chrome 窗文本元素） | 2799 | 2799 | 一致 |
| `getWindowId()` 无参 | null | null | 一致 |
| `getWindowId("bogus")` | null | null | 一致 |
| 矩阵 R/getWindowId 4 例 | — | 4 例 stable→**same** | 对齐 |

---

## 二、G8 captureApp「无标准窗口应用」window 模型（bounds 面）

### 2.1 差距基线（[E]，含一轮现场复现）

- 矩阵 `full-unlocked` `R/finder/captureApp` stable：仅 `window.bounds` 三值差
  （`[0]` 0↔2560、`[2]` 5120↔2560、`[3]` 1440↔30）。**elements 双侧已一致**
  （各 10 元素：桌面 AXGroup[0,0,5120,1440]+9 子 + AXMenuBarItem×8 + AXMenu「文件」
  ×1——findings 文本「1 vs 10」为早期构建观测，现行基线元素面已收敛，残差=bounds）。
  `window_id` 双侧同为 5199、title 双侧 null、main/focused false、surfaces []。
- 单发现场复现（Finder pid 650，无 Finder 窗口只剩桌面）：官方 bounds
  `[0,0,5120,1440]`（双屏虚拟桌面并集）vs 我方旧 `[2560,0,2560,30]`（副屏菜单栏
  背板窗 CG bounds）。

### 2.2 官方反汇编取证（[S]，CollectCaptureAppSnapshot@0x2e660 有窗路径）

**bounds 读源**（核心勘误点）：

| 地址 | 内容 | 语义 |
| --- | --- | --- |
| 0x2eccc/0x2ece0 | `bl 0x94470`(now) 闸 → `bl 0x2d748 CopyPoint(x28,&pt)` | **CopyPoint 作用于 elsWin（x28=[sp+0x38] 级联选中窗），非 children[0]** |
| 0x2ed00/0x2ed14 | now 闸 → `bl 0x2d814 CopySize(elsWin,&sz)` | 同上 |
| 0x2ed28-0x2ed44 | `fcmp width,#0; csel; tbz` | AX 有效位 = pointOK && sizeOK && **width>0**（w28） |
| 0x2edd0-0x2ee2c | 逐分量 `csel`（cgHas=[sp+0x34]，0x2e994 FindBestCGWindowForPid 返回值） | AX 无效 → CG 候选 bounds（候选+0x08=sp+0xc8）；无候选 → **[0xb4018] 所指 32B 零矩**（CGRectZero；FindBestCGWindowForPid 0x319a4 同源——[E] BetterDisplay 1236 官方 [0,0,0,0]） |
| 0x2ee40-0x2eec0 | CGRectGetMinX/MinY/fcvtzs×4（0x9411c/0x94128） | 四分量整数化（NaN 钳 0） |

**窄窗特殊支**（门 0x2ed68-0x2edc8、体 0x2f774）：

- 门：`requestedWindowId==0`（w25，0x2ed68 `cset eq`）&& cgHas && 候选.onscreen
  （`[sp+0x100]`==1=候选+0x40；FindBestCGWindowForPid 0x31b1c `strb w28`/0x31b64
  `stur q0,[x26,#0x40]` 写位）&& 候选 `CGRectGetWidth>=96`（0x2edac）&&
  `CGRectGetHeight>=64`（0x2edc8）→ 0x2f774。
- 体：AX 高 `>=64`（0x2f788 `fcmp #64.0`）且 AX 有效 → AX frame（[sp+0x18]=0）；
  否则 → CG 候选 bounds（[sp+0x18]=1）。
- **旗耦合**：0x2ef78 读 [sp+0x18]——=1 时 **windowId=candidate.id 直取**
  （0x2ef80 `ldr w8,[sp,#0xc0]`，跳过 _AXUIElementGetWindow 与其 deadline 闸）；
  =0 时正常链 `_AXUIElementGetWindow(elsWin)`（0x2efb8）→ 失败回落 cgHas→候选 id
  （0x2efcc-0x2efd4）→ 无 id 不写字段（0x2f574）。

**Finder 桌面样本走查**：候选=Finder 唯一 CG 窗 [2560,0,2560,30]，高 30<64 →
门不中（需 CGh>=64）→ 常规支：AX 有效（桌面 AXWindow frame [0,0,5120,1440]）→
bounds=[0,0,5120,1440]；windowId 走 _AXUIElementGetWindow(桌面窗)=5199。与官方
实测逐值吻合。

### 2.3 我方根因与修改点（补丁 op G2）

旧实现（无二进制依据的形态近似，两处叠加）：
1. bounds 读 `AxFrameAttr(root)`（root=elsWin children[0]=内容区 frame，缺标题栏）；
2. `windowId` 反查 `CgWindowNameForId(windowId,nullptr,cb)` 用 **CG 全列表 bounds
   覆盖** b——[E] iTerm 69857 样本 AXWindow frame 恰等于 CG bounds，两规则当时
   不可分；Finder 桌面案分离：AX frame [0,0,5120,1440] 被反查 CG 5199=
   [2560,0,2560,30] 覆盖 → G8 stable。

修改（限 bounds/windowId 选择面，标题/元素/诊断链不动）：按 §2.2 逐门复刻——
elsWin 自身 CopyPoint/CopySize（各带 deadline 闸）→ 有效位 → CG 候选/零矩兜底 →
96×64×onscreen×requestedWindowId==0 特殊支（CG 接管时 windowId=candidate.id 直取，
rawSelWinId 保持 0）→ 四分量整数化。旧反查覆盖行删除。

### 2.4 复测（[E]）

| 场景 | 官方 | 我方旧 | 我方（批次后） |
| --- | --- | --- | --- |
| Finder 650 无窗（G8 靶） | [0,0,5120,1440] wid5199 | [2560,0,2560,30] wid5199 | **[0,0,5120,1440] wid5199** |
| Chrome 66463 常规窗（回归面） | [2560,122,2560,1318] wid2799 main/focused true | （反查覆盖后同值） | **[2560,122,2560,1318] wid2799 main/focused true** |
| 矩阵 R/finder/captureApp | — | stable | **same** |

---

## 三、沙箱构建记录（/tmp/batch24-duqu，全链路实测）

沙箱按仓库相对深度摆位（`node-addon-api` include 路径 `../../../../` 生效需
`packages/zcode-cua-helper/native/reverse` 同构层级）。**两轮基线**：轮 A=shuru24
合入前 repo 生成器（20:57 拷贝）；轮 B=shuru24 输入时序批合入后 repo 生成器
（21:10 `M` 态，本批锚对其 `--check` 全中——历批铁律执行）。

| 步骤 | 轮 A（合入前基线） | 轮 B（shuru24 合入后基线，终验） |
| --- | --- | --- |
| 基线构建 | configure+build ok；产物 1,040,744B；exports=136 | —（基线即 repo 已验产物） |
| 补丁三态 | `--check` rc0（3 ops 唯一）→ apply rc0 → `--check` rc0 → 重应用 rc3 | repo 生成器 `--check` rc0（3 ops 唯一）→ 沙箱 apply rc0 |
| 重生成+--verify | 7 TU 136/136/0；7 文件逐字节门全绿（ax_macos.mm 594,723B） | 7 TU 136/136/0；7 文件门全绿（ax_macos.mm 601,346B，含 shuru24 增量） |
| 重建 | `make -C build ax_native_mac_rebuilt` rc0，0 error；**1,040,616B**；exports=**136** | rc0，0 error；**1,057,752B**（shuru24 增量+17KB）；exports=**136**；sha256 前 16 位 `4c737a129519912a` |
| 警告对照 | 38→38（仅行号平移，零新增零消除） | 38（同集） |

注：轮 B 产物=「当前 repo 生成器（含 shuru24）+ 本批」的整合预演产物，行为复测
（§一/§二表、§四矩阵）均以轮 B 产物为准。

## 四、矩阵定点复跑（R 层，--ours 轮 B 产物）

命令：`parity-matrix.mjs --tiers R --only 'R/(getWindowId/|finder/captureApp|captureApp/pid\+wid|readElement/)' --ours <轮B产物> --out /tmp/batch24-duqu/verify-final`

- **cases=18 same=18 diff=0 stable=0 timing=0 noisy=0 blocked=0**。
- `R/getWindowId/e2e-text|btn|scroll|log`：stable→**same**（G4 收口）；`noargs` 维持 same。
- `R/finder/captureApp`：stable→**same**（G8 收口）。
- `R/captureApp/pid+wid`、`pid+wid+{}`：维持 same（不回退）。
- `R/readElement/*` 11 例：维持 same（不回退）。
- 追加全 captureApp 族（12 例）：11 same + `R/captureApp/decoy` order-sensitive
  （差异路径 `.ret.value.elements[10].children[0].children`=decoy 元素子树深度，
  换序 exact——**基线 full-unlocked 同判**，与 window.bounds 无关，非本批引入；
  运行中测试靶一次自动重启恢复，系并行专员共用测试靶串扰，已按协调约定处理）。

## 五、未对齐项诚实登记

1. **window.title 读源分歧（[S] 已证、行为面未观测差，本批不动）**：官方有窗路径
   title=elsWin.AXTitle（0x2ec4c，attr@0xb5718 逐字 "AXTitle"）→ 失败回落候选
   name（0x2ec80-0x2ecbc）；我方=windowId 反查 `CgWindowNameForId` 取 CG 名。全部
   观测样本两源同值（目标窗 AXTitle==CG 名；Finder 桌面双 null——桌面 AXWindow 无
   AXTitle 且候选窗无 CG 名）。对齐需 FindBestCGWindowForPid 补 name 填充（b21-f3-C5
   登记的未读面）+title 链改造，超出本批差距面，留桶；重开条件=发现 AXTitle≠CG 名
   的矩阵差例。
2. **R/captureApp/decoy order-sensitive**：基线既有（元素子树深度抖动，环境竞争），
   非本批引入，维持登记。
3. **finder「1 vs 10 元素」旧悬案**：现行基线 elements 已双侧一致（10=10），本批
   收口的残差=window.bounds；findings 文本待后续批次统一勘误（parity/ 代码与
   findings 文档本批不改动）。
4. **零矩兜底 [0xb4018]**：按 [S] 采信为 CGRectZero 模板（FindBestCGWindowForPid
   同源复用）；BetterDisplay 1236 [0,0,0,0] [E] 佐证，未逐字节 dump 该 data 段
   （[I] 成分：32B 全零为指针指向的唯一合理读法）。

## 六、纪律与影响面

- 补丁 3 ops：G1（GetWindowId 体替换）/G2（bounds 块替换，_AXUIElementGetWindow
  段原文保留于 else 分）/W1（生成器尾部 `[DUQU24-BATCH24-APPLIED]` 证人锚）。
- 导出面 136 不变；注册序不变；`--verify` 七文件门不变（文件集零增删）。
- 本批不触碰：AXWindows 级联选窗、menubar 段、elements 采集、surfaces/诊断链、
  cg-only 回落段（elsWin==nullptr 支原样）、title 链、`build-cua-helper-app.mjs`
  sha 常量、`parity/` 矩阵代码。零 commit。
