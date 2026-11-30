# 批次 25 · axread 域（AX 读模型）代码轴对齐——axread25-batch25.md

日期：2026-11-24。执行者：axread 域专员。补丁：`batches/axread25-batch25.py`（61 组 op：60 组精确锚 + 1 组区间锚）。

基准：官方 `ax_native.node`（sha256 前缀 `cfb4cd98194cdea6`，1,088,928B）。勘误（2026-11-25）：此前标
「3.19.1」是沿标——该 sha 的现物是 `/Applications/ZCode.app` 4.0.0 随包 Helper（buildId
`pipeline-347905-3bc8a247`，文件时间 11-22 19:38）的 addon；批次 25 全程对照的都是它。它与 3.17.2 staging
（`b169b8dc…`）的 `__TEXT`/`__DATA` 逐字节相同，差异仅 LC_UUID、`__LINKEDIT` 7 处 4 字节与内嵌签名，
所以各版本的反汇编地址通用。本文地址全部是该二进制的
地址（`/tmp/cua-parity/off.dis`）。生成器旧注里引用的 `readElement@0xd1a0`、`elementAtPoint@0xd934`、
`ListWindows 0x9d9c` 等是更早版本的地址，本域两函数在当前二进制里是 `ReadElement@0xcf20`、
`ElementAtPoint@0xd414`、`ListWindows@0x9c54`。

证据级：`[S]` 官方反汇编逐指令（写地址）；`[E]` 实测；`[I]` 推断。

**本批没有做运行时行为验证**——取证全程锁屏（AX 树不可用），主会话回归在跑。唯一一次运行是文末的
x1 寄存器残留探针（只读窗口表查询，不触 AX、不发事件）。所有修改都只有静态依据 + 编译/链接门通过，
解锁后需要行为矩阵复测（清单见 §三）。

---

## 一、逐项：官方证据 → 我方修前 → 修改 → 未验证项

### 1. ListApplications@0x6f5c

- **[S]** 条目发射（0x71a8–0x7578）：`localizedName`（0x7234）为 nil → 0x727c `napi_get_null` → 键 `name`；
  `bundleIdentifier`（0x7378）为 nil → 0x73c8 `napi_get_null` → 键 `bundle_id`。
  `active`：0x74b4 `cmp w8,#0` / 0x74b8 `cset w19, gt`（frontPid>0）∧ 0x74d8 `cmp` / 0x74dc `cset eq`。
- **[S]** 0x7128 `bl __emplace_unique_key_args` 之后紧跟 0x712c `add x1, sp, #0xc0`——返回的 inserted 位（w1）
  未被测试即被覆写。首段只登记不去重。
- **我方修前**：nil → 空串 `""`；`if (!seenPids.insert(pid).second) continue;`。
- **修改**：nil → `env.Null()`；`seenPids.insert(pid)` 不跳；`active` 加 `frontPid > 0` 前置。
- **官方第二段（未补，判为死段）**：0x7608 `mov w0,#0x11` → 0x7610 `CGWindowListCopyWindowInfo` → 逐窗
  取 `kCGWindowOwnerPID` → seen 查找 → 0x77bc `runningApplicationWithProcessIdentifier:` → 各门 → 同形
  条目。但 **0x77bc 发送前 x1 没有任何置位指令**：最近写点是 0x76c8 `mov w1,#0x4`（`CFNumberGetValue`
  的类型实参），到发送点之间只有哈希查找的 x8–x13 运算。实参是 `CFNumberGetValue` 留在 x1 的残留值。
  - **[E]** 本机探针（`/tmp/batch25-axread/work/probe/axr_x1probe.mm`，同型调用
    `CFNumberGetValue(v, kCFNumberSInt64Type, &out)` 后读 x1）：16 个在屏窗口属主数值的残留**恒为 4**；
    pid 4 不是存活应用（`residueIsLiveApp=0`）→ 查找恒 nil → 第二段恒不产出条目。
  - **[I]** 「恒空转」只在本机（darwin 25.5.0）测得；其它系统版本若 `CFNumberGetValue` 返回时 x1 不同，
    官方该段可能产出条目。按有效行为不补：补一个「按意图传属主 pid」的实现，会在官方空转的地方多列条目。
- **未验证**：nil `localizedName` / `bundleIdentifier` 的应用本机无样本，null 键未实测。

### 2. CopyStringAttr@0x2d47c

- **[S]** 返回值 = 0x2d640 `cset w20, eq`（`CFGetTypeID(v) == CFStringGetTypeID()`）；非 CFString 时
  0x2d644 `b.ne 0x2d674` 跳过写出参；只有 CFString 才 0x2d650 `CFStringToStd` + 0x2d664–0x2d670 赋值 `out`。
- **[S]** 入口诊断 op（`CFEqual` 链）：AXRole→8（0x2d4a8）/ AXSubrole→9（0x2d4dc）/ AXTitle→0xa（0x2d510）/
  AXDescription→0xb（0x2d544）/ AXHelp→0xd（0x2d578）/ AXIdentifier→0xe（0x2d5ac）/ AXValue→0xf（0x2d5e0），
  写点 0x2d608 `strb w9,[x8,#0x19]`（= `captureAppDiagnostic.lastOperation`）。
- **我方修前**：属性读成功即 `return true`，非 CFString 时把出参写成空串；无诊断 op。
- **修改**：非 CFString → `return false` 且出参不动；新增 `AxDiagOpForStringAttr`。
- 调用点复核：全仓 28 处调用传的都是字符串属性（role/subrole/title/description/identifier/help），
  全部判返回值；ListWindows 的 `title` 因此在「属性值非 CFString」时由 `""` 变为 `null`（官方
  ListWindows@0x9c54 对读失败同样发 null）。

### 3. CopyBoolAttr@0x2dd54 / CopyOptionalBoolAttr@0x3932c / ReadBoolAttrTri@0x42eac

- **[S] CopyBoolAttr**：只有 0x2de44 `b.ne 0x2de58`（非 CFBoolean → 回落缺省），没有 CFNumber 分支。
  诊断 op：AXEnabled→0x12（0x2dd80）/ AXFocused→0x13（0x2ddb4）/ AXMain→0x14（0x2dde8）。
- **[S] CopyOptionalBoolAttr**：0x3937c `b.ne 0x393ac` → 非 CFBoolean 成功值返回 `{has:false}`；函数体不读
  形参 `attr`，恒读 `"AXSelected"`（0x39344，cfstring 0xb5a18）。
- **[S] ReadBoolAttrTri**：el 空（0x42f0c）/ err（0x42ed0）/ 值空（0x42edc）/ 非 CFBoolean（0x42f14）→ -1；
  没有 CFNumber 分支。
- **我方修前**：三个函数都多一条 CFNumber 分支（CopyBoolAttr 把数字转布尔；ReadBoolAttrTri 非 CFNumber
  返回 0 而非 -1）；CopyOptionalBoolAttr 读到任何非空值都 `has=true`。
- **修改**：删除 CFNumber 分支；CopyOptionalBoolAttr `has` 仅 CFBoolean 为真并恒读 AXSelected；
  CopyBoolAttr 加诊断 op；ReadBoolAttrTri 加 `noinline`（瘦身后在 -O3 下被全内联，官方 0x42eac 是独立符号）。
- **未验证**：属性返回 CFNumber 的元素本机无样本。

### 4. CopyPoint@0x2d748 / CopySize@0x2d814 / CopyActions@0x393d0

- **[S]** CopyPoint 入口 0x2d764–0x2d780 写 op 0x10；CopySize 0x2d830–0x2d84c 写 op 0x11。
- **[S] CopyActions**：入口 op 0x1b（0x393f4–0x39410）；上限 `min(count,64)`（0x39444 `csel`）；逐项
  CFString 类型门（0x39490 `b.ne` 跳过）；`LimitSnapshotText(s, 0x400, visited)`（0x394ac / 0x39528）；
  `visited` 非空时是文本账本指针——`*visited==0` 即止（0x394dc–0x394e0）。
- **我方修前**：CopyActions 无类型门、无 Limit、`visited` 是弃置的形态位；CopyPoint/CopySize 无诊断 op。
- **修改**：三处按官方补齐（CopyActions 需要前向声明 `LimitSnapshotText`）。

### 5. BuildElement@0x3cf64（readElement / elementAtPoint 载荷）

- **[S] bounds 是 int**：四分量都经 `vf_number<int>`（napi int32）发出——x/y（0x3d3dc–0x3d43c）：
  非有限 → 0，否则上钳 INT32_MAX（`fcmp gt`+`fcsel`）、下钳 INT32_MIN（`fmaxnm`）、`fcvtzs w`；
  w/h（0x3d53c–0x3d58c）：≤0 或 NaN/Inf → 0，否则 `min(v,INT32_MAX)`、`fcvtzs w`。`BoundsArray@0x2d97c`
  是同款两形态。
- **[S] ownerPid = 第 3 参**：0x3dae0 `ldr w1,[sp,#0x14]`（不是 `AXUIElementGetPid` 现查）。
- **[S] ref 为空即注册**：0x3d014–0x3d060，ref 空串 → 0x3d060 `StoreToken(el, w2=[sp+0x14], …)`。
- **[S]** AXValue 读前写 op 0xf（0x3d2a4–0x3d2c0）；selected 经 `CopyOptionalBoolAttr`（0x3d7d8）。
- **[S]** 第 8 参（x7，焦点元素）在函数体内没有任何读取；`AXChildren` 段（0x3db44–0x3df24）受
  `*registered` 门控——两个调用方都传 1（0xd10c / 0xd8cc），0x3db5c `w8<2` 即跳过，**运行时不可达**。
- **我方修前**：bounds 发 double 原值（小数帧 12.5，官方是 12）；ownerPid 用 `AxPidOf(el)`；ref 恒原样
  回传（注册由 elementAtPoint 自己做，且 pid 实参传 0）。
- **修改**：新增 `AxBoundCoordToInt` / `AxBoundExtentToInt` / `AxBoundsToIntInPlace`，五处 bounds 取整统一
  改官方两形态——BuildElement（修前发 double 原值）、`ListWindows` 的 AX 条目与 CG 条目、树节点
  （CollectElementSnapshot 0x358bc–0x3599c）、capture 窗口块的 AX 路径与 cg-only 路径
  （CollectCaptureAppSnapshot 0x2f0ac–0x2f1b4；后四处修前是 `(double)(long)` 截断，只在 NaN/Inf/负宽高上
  与官方有差）。ownerPid 取 pid 参；ref 空 → `StoreToken(el, pid)`；加 op 0xf；selected 改经
  `CopyOptionalBoolAttr`。`AXChildren` 死段不补。
- **未验证**：小数帧元素（Retina 下 half-point 位置/尺寸）未实测。

### 6. ReadElement@0xcf20

- **[S]** 0xd0d0 `ldr x20,[x0,#0x28]`（元素）、0xd0d4 `ldr w21,[x0,#0x30]`（pid）——pid 取**句柄表条目**，
  不是 `AXUIElementGetPid(el)`。预热块 0xd11c–0xd178：`CreateApplication(pid)`（null 跳过读）→ 读
  `"AXFocusedUIElement"` → 类型门（0xd168 `b.eq` 保留、0xd170 释放置空）→ 焦点元素作第 8 参进
  `BuildElement`（0xd1a0）→ 返回后释放（0xd1a8–0xd1b4）→ app 元素释放（0xd1bc）。
  deadline = `now + 0x100002A05F200`ns（0xd178–0xd190 逐位）。
- **我方修前**：`AxPidOf(el)` 现查 + `pid > 0` 门 + 焦点元素预热后立即释放 + `now+5s`。
- **修改**：新增 `AxEntryPidOf`（锁内查 `g_axRefMap` 的 `Entry.pid`）；焦点元素传参后释放；deadline 逐位。
- 说明：「`AXFocusedUIElement` 特殊引用」不是入参语义——`readElement("AXFocusedUIElement")` 两侧都是
  句柄表 miss → null；它是读句柄成功后的副作用预热读。codeparity 仍列该串为缺，是因为我方经独立符号
  `CopyAppFocusedElement` 承载、官方内联，属形态差，未改。

### 7. ElementAtPoint@0xd414

- **[S]** 命中后两段预热：① 0xd8a8 `CreateApplication(pid)` 非空 → 0xd8bc `mov x2,#0x7fffffffffffffff` →
  0xd8c0 `WarmAccessibilityTree(app, pid, INT64_MAX)` → 释放；② 0xd8d4 `now` → 0xd8e0 再建 app →
  0xd8e8 `CopyAppFocusedElement` → 0xd908 ref=`""` → 0xd934 `BuildElement(env, hit, pid, &flag=1, 0, "",
  deadline, focused)`；尾序 0xd950 hit → 0xd95c focused → 0xd96c app。
- **我方修前**：没有调 `WarmAccessibilityTree`（旧注称其为「~5.3KB 递归树预热」——实际是两属性置位 +
  launch-key 缓存）；`StoreToken(hit, 0, …)` 注册 pid 传 0；`BuildElement` 第 3 参传 0。
- **修改**：补 Warm 调用；注册与 ownerPid 都用命中元素的 pid；尾序按官方。
- **行为影响**：`WarmAccessibilityTree` 返回的「首拍」位决定后续 `captureApp` 是否执行
  `WaitForChildrenStableUntil`。修前 `elementAtPoint` 之后的 `captureApp` 仍按首拍等待；修后与官方一致。
- **未验证**：需解锁后对照 `elementAtPoint → captureApp` 序列的耗时与 `els`。

### 8. CollectElementSnapshot@0x34978（captureApp 树节点）

- **[S] pid 透传**：`StoreToken(el, w2=[sp+0x4c])`（0x34a58）；递归 0x361dc `ldr w2,[sp,#0x4c]`。
  调用点：窗口段 0x2f488 `mov x2,x23`（pid），菜单栏段经 `CollectMenuBarElements` 的 x1（0x2f1ec/0x2f524）。
- **[S] owner_pid**：0x34a8c–0x34ab0 `GetPid(el)` 成功且 >0 取该值，否则 `csel` 回落第 2 参 pid。
- **[S] default_action 三源**：① 0x34ab8–0x34ac8 `CFEqual(el, 栈参默认按钮)`；② role==`"AXDefaultButton"`
  （0x34de8–0x34e18）；③ role==`"AXButton"` 且 `AXIdentifier=="OKButton"`（0x34f58–0x3507c）。写位
  `[sp+0x174]`（= 结构 +0xc4）。
- **[S] title 解析序**：① AXTitle 读成功即 engage（含空串，0x34e74/0x34ef4）→ ② AXDescription 独立采集
  （0x350ac–0x351b4）→ ③ title 空且 description 非空 → title=description（0x351fc–0x35288）→ ④ titleUI：
  **先 AXValue（0x35360）后 AXTitle（0x353ac）**，非空才写 → ⑤ **AXHelp（0x354dc）→ ⑥ AXIdentifier
  （0x35600）**，各带 now 闸 + 账本闸。函数内**没有 AXParent 读**（`"AXParent"` cfstring 只出现在
  0x33574–0x33c28 的父链函数里）。
- **[S] 文本账本门**：x7 是快照级文本账本指针（调用点 0x2f480 `add x7,sp,#0xb0`，初值 0x2ebb0
  `mov w8,#0x400000`）。每段文本读前置 `x21==null || *x21==0` 即跳过（0x34cbc/0x34e5c/0x350b8/0x352ac/
  0x35424/0x35548/0x35674）。
- **[S] actions**（0x35b50–0x35d68）：批读路径取槽 10，逐项 CFString 门 + `LimitSnapshotText(0x400,nullptr)`；
  回退路径 `CopyActions(el, x21)`（0x35c60）。
- **我方修前**：调用方恒传 pid 0（句柄表 `Entry.pid` 全为 0，递归也传 0）；`default_action` 恒 false；
  title 链是 AXTitle → **AXMenu 取父标题** → AXDescription → titleUI（**先 Title 后 Value**）→
  **AXIdentifier → AXHelp**；无账本门；actions 恒空；owner_pid = `AxPidOf(el)`（失败得 -1）；回退路径的
  enabled/focused 走 `AxEnabledFlag`/`AxFocusedFlag`（后者绕过诊断 op）。
- **修改**：pid 透传（含调用点与递归）；owner_pid 官方形；default_action 三源；title 链改官方序并合并
  description 段；新增 `textBudgetOk()` 门（title/description/titleUI/help/identifier/value 段）；actions
  两路径；回退路径改走 `CopyBoolAttr`，删除无消费者的 `AxEnabledFlag` / `AxFocusedFlag`。
- **[I]** 批读槽 10 的属性名 `"AXActionNames"` 不是 AX 属性，槽值应为 CFError → 批读路径 actions 实际恒空
  （与既有 [E]「树层 actions 恒空」一致）。未直接观测槽值。
- **未验证**：同时有 AXHelp 与 AXIdentifier 的无标题元素（修前取 identifier，修后取 help）；带默认按钮的
  对话框 `default_action:true`；`CFEqual` 对两个 `AXUIElementRef` 的语义（官方同调用，我方未运行）。
- **未复读**：children 段（AXVisibleChildren 换窗、`CFArrayCreate`）沿既有移植，未逐指令重读。

### 9. CollectCaptureAppSnapshot@0x2e660

- **[S] 函数体内信任门**：0x2e800–0x2e860 `CFDictionaryCreate` + `AXIsProcessTrustedWithOptions`，假 →
  0x2ea34 空快照。导出层已有 `AxTrustedNoPrompt` 门（axgate25），本门是同位补齐。
- **[S] 早期身份门**：0x2e87c–0x2e8a0，`expectedBundle` 非空且 `LivePidMatchesExpectedBundle` 假 → 0x2ea34。
- **[S] 窗口 title 来源**：有 AX 窗时 = `CopyStringAttr(elsWin, "AXTitle")`（0x2ec5c，前置 now 闸 0x2ec48）
  → `LimitSnapshotText(0x4000, 账本)`（0x2ec78）→ engage；序列化 0x2fdbc–0x2fdf4（engage 即发字符串，
  含空串；否则 0x2fe24 发 null）。无 AX 窗 = 先行 CG 候选名非空才发（0x2ebc4–0x2ebec）。官方 AX 窗路径
  不读 CG 窗口名。
- **[S] focused 回落**：0x2f08c `CopyFocusedWindowId(app)` 成功（bit32）且 `rawSelWinId!=0` →
  `(wid==rawSelWinId)`；否则 0x2f2b0–0x2f2c8 `CopyBoolAttr(elsWin, "AXFocused", false)`。
- **[S] 默认按钮**：先 `elsWin.AXDefaultButton`（0x2f2ec–0x2f324），为空再取应用元素
  （0x2f344–0x2f388），经栈参传给窗口段每个节点（0x2f470 → 0x2f494）。
- **[S] 选窗级联**：0x2eb34 `CopyBestWindow(app, deadline)` 一处承载。
- **[S] 诊断相位**：phase 6（0x2e97c）/ 8（0x2ea94）/ 9（0x2eb64）/ 0xa（0x2ec2c）/ 0xb（0x2f39c）与
  op 0x1e（0x2efac）、0x15（0x2f3a8）。
- **我方修前**：无体内信任门与早期身份门；title 两路径都取 CG 窗口名（旧注把 0x2ec5c 误读为 CG 名；
  未授权屏录时恒 null）；focused 无回落；默认按钮恒传 nullptr；调用方内联读 AXFocusedWindow（无类型门）
  后再调无 focused 级的 `CopyBestWindow`；窗口段/菜单栏段 pid 传 0；缺 5 个相位与 2 个 op。
- **修改**：以上逐项补齐；移除调用方内联的 focused 读（`focused`/`focusedOk` 相关 5 处同步清理）。
- **未调整（登记）**：① 段序——我方 els children 段先于 window/surfaces 段，官方相反；② 官方默认按钮
  优先用表面积函数的产出（0x2f2d4 `[sp+0x58]` 非空即跳过两读），我方受段序限制只能取 elsWin/app 两源。
  两者只在超时（12s deadline 燃尽）或表面积默认按钮与窗默认按钮不同时才有差异。
- **未验证**：`window.title` 从 CG 名换成 AXTitle 是可见变化，需矩阵复测 `captureApp`。

### 10. CopyBestWindow@0x32094

- **[S]** 三级联 AXFocusedWindow（0x320e8）→ AXMainWindow（0x3214c）→ AXWindows[0]（0x321bc）；各步前置
  now 闸（0x320b0 / 0x3212c / 0x3219c）；诊断 op 0x16 / 0x17 / 0x18（0x320dc / 0x32140 / 0x321b4）；
  前两步类型门失败释放置空（0x3211c / 0x3218c）；第三步 `CFRetain`（0x32238）后释放数组。
- **我方修前**：只有 MainWindow → Windows[0]；无诊断 op。
- **修改**：补 focused 级、类型门、三个 op。

### 11. PerformAction@0x13168

- **[S] 参数门**：`ResolveRef` 失败 → `"invalid_element"`（0x13214）；之后 argc<2（0x131a8）/ argv[1] 非串
  → `"illegal_argument"`（0x13254）。
- **[S] AXPress 块整体在 press 之前**：0x1345c `GetPid` → 0x13464 `pid<1` 即跳过整块 → 0x13478
  `background_input_ms_since_focus_end_for_pid(pid)` → 0x13484 `ReadFrontmostPid` → 0x13490 → 0x134a0
  `CreateApplication` → 三态读（0x134b4/0x134cc/0x134e4）→ **0x134f8 `make_unique<SyntheticFocusGuard>`**
  → 0x13500 / 0x13514 → 0x1351c `now` → **0x1352c `AXUIElementPerformAction`** → 0x135a4 pressMs →
  0x135c4 `axFocusedPidAfterPress` 复读 → 0x135d4–0x13634 `appFrontmostAfterPress` → 0x13644–0x136a0
  `elementSelectedAfterPress` → 0x136ac 释放 app。pid<1 或非 AXPress：无 `pressFocusDiagnostics` 键
  （0x13d74 `cbz x19`）。
- **我方修前**：参数错并入 `invalid_element`；**press 先行、守卫后建**（合成焦点对本次 press 不生效）；
  `msSinceKeyboardEnd` 恒 -1；`axFocusedPidAfterPress` 复用 AfterSet 值；`appFrontmostAfterPress` 在
  press 之前读。
- **修改**：参数门拆分；AXPress 诊断/守卫块前移到 press 之前；三处读值改为 press 之后真实读；
  `msSinceKeyboardEnd` 直调 C-ABI `background_input_ms_since_focus_end_for_pid`（定义在 background_input TU，
  官方 0x52580）。
- **行为影响（最大的一项）**：修后 `performAction(ref,"AXPress")` 会先 `AXFocusedApplication` 置目标
  （守卫 ctor，目标已前台则 no-op），350ms 后还原。**这是可见副作用变化，解锁后必须复测。**
- **未补**：ghost 钩子（press 前 `ghost_cursor_move_to_target`、press 后 `show_focus_rect`/
  `click_ripple_target`）属 ghost 域，本批未动。

### 12. SetValue@0x13ef4 / SelectText@0x14340 / SetFocused@0x14274

- **[S]** SetValue：ResolveRef 后 argc<2（0x13f24）/ 非串（0x13f48）→ `"illegal_argument"`（0x13fcc）。
- **[S]** SelectText：argc<3 / argv[1]、argv[2] 非数值 → `"illegal_argument"`（0x144cc）；取值用
  `napi_get_value_double`（0x14574/0x14644）；范围校验 0x14694–0x14720：loc/len 有限、整值（`frintz==d`）、
  len 不为负（0x146d8 `fcmp #0.0 / b.mi`）、各自 ≤INT32_MAX 且 loc+len ≤INT32_MAX
  （0x41dffffffc00000 = 2147483647.0）；违者 `"illegal_argument"`；`AXValueCreate` 失败 → `"failure"`
  （0x14780）。SetFocused 只有 ResolveRef 门，两侧一致，未改。
- **我方修前**：三个函数参数错都是 `invalid_element`；SelectText 无范围校验、用 `Int64Value` 取值。
- **修改**：参数门拆分；SelectText 改 double 取值并补范围校验。
- **未补**：SetValue 的 ghost 钩子（官方 0x140d4–0x14194：move_to_target / show_focus_rect）。

### 13. CopyInteractiveWindowsAtPoint@0x77780（pip_window.mm 内的同名函数）

- **[S]** 0x77b38–0x77b9c：`layer>=20`（0x77b3c `cmp #0x14 / b.lt` 放行）且 ownerName 是 CFString 且为
  `"Dock"`（0x77b70）或 `"Window Server"`（0x77b88）且窗完整落在含 pt 的显示器内 → 跳过。
- **我方修前**：`(void)fullyOnPtDisplay;`——没有这个门，点位落在 Dock 上时会把 Dock 窗当作首个真窗。
  （主 TU 里另有一份 `AxCopyInteractiveWindowsAtPoint` 静态件是带这个门的。）
- **修改**：补门。
- **发现但未改**：同函数 alpha 门——官方是「v≥0 且有限」之外弃窗（0x779f4–0x77a20 位型判定），我方是
  `alpha∈(0,1]` 之外弃窗。属 PiP 域的 [E] 注记逻辑，交给 PiP 域复核。

---

## 二、判定为噪音而未改的项

- **N-API 调用计数**（`napi_delete_reference`×N、`napi_get_null`×N、`napi_create_object` 等）：我方走
  `Napi::` C++ 包装、官方直调 `napi_*`，内联后计数不同。全域名单里的 missNapi 一栏基本是这个。
- **`CFRelease`/`CFRetain`/`__tlv_atexit`/`_memmove`/`_bzero` 次数**。
- **BuildElement 的 `AXChildren`**：官方有、运行时不可达（见 §一.5）。
- **ReadElement 的 `AXFocusedUIElement`**：承载位置不同（见 §一.6）。
- **CollectElementSnapshot / CollectCaptureAppSnapshot 的槽访问器与 `CGRectGet*`**：我方 `AxBatchString` 等
  外联、`b[0..3]` 直取分量，官方内联 + `CGRectGetMinX/Width/Height/MinY`。
- **PerformAction 的 7 个三态读**：官方 5 处外联 + 2 处内联，我方加 `noinline` 后 7 处外联。
- **InspectPngContent**：官方 `CFEqual(type,"public.png")`，我方 `CFStringCompare(...)==kCFCompareEqualTo`，
  等价。
- **OwnerAtPointInSnapshot@0x6f5f0**：逐门对读等价（官方 `CFNumberGetValue` 类型 9 = `kCFNumberIntType`，
  我方 `kCFNumberSInt32Type`，都是 4 字节整数）。
- **EncodeImageData@0x2b00c**：12MB 上界、jpeg quality、插值档位一致；差异是内联计数。
- **FindBestCGWindowForPid@0x3174c**：我方手解 X/Y/Width/Height 且无类型门，官方
  `CGRectMakeWithDictionaryRepresentation` + `CGRectGetWidth/Height` + CFNumber/CFDictionary/CFString 门。
  CG 产出的字典类型恒定，值面等价；边角差（畸形 bounds 字典）未处理。

---

## 三、解锁后需要行为矩阵复测的可见变化

按影响排序：

1. `performAction(ref,"AXPress")`：守卫前移到 press 之前（合成焦点生效）；`pressFocusDiagnostics` 的
   `msSinceKeyboardEnd` / `axFocusedPidAfterPress` / `appFrontmostAfterPress` 变为真实读值；pid<1 无该键。
2. `captureApp`：`window.title` 改取 AX 窗口 `AXTitle`；`default_action` 可为 true；无标题元素的 title
   回退序变化（Help 先于 Identifier、无 AXMenu 父标题）；`focused` 在取不到 AX 窗口号时回落 `AXFocused`。
3. `elementAtPoint`：调 `WarmAccessibilityTree`（影响其后 `captureApp` 的首拍等待）；bounds 取整。
4. `readElement` / `elementAtPoint`：bounds 四分量 int 化；`ownerPid` 改取句柄表 pid。
5. `listApplications`：nil `localizedName`/`bundleIdentifier` → null。
6. `listWindows`：`main`/`focused`/`enabled` 在属性值为 CFNumber 时回落缺省；`title` 在属性值非 CFString
   时为 null。
7. `performAction`/`setValue`/`selectText` 参数错 → `illegal_argument`；`selectText` 范围校验。
8. PiP `CopyInteractiveWindowsAtPoint`：Dock / Window Server 剔除。

---

## 四、构建与门禁（沙箱，真实输出）

沙箱：`/tmp/batch25-axread/packages/zcode-cua-helper/native/reverse`（生成器 = 仓库生成器拷贝
sha256 前缀 `609aa8018bb771f8` + 本补丁 → `056a99bc3e66446b`；`data/`、`binding.gyp` 与仓库逐字节一致）。

```
generated 7 TUs: 136 exports, 136 implemented, 0 validators, 0 placeholders
verify OK: …7 个文件 LF 规范化后逐字节一致…
verify OK: 136 exports, 136 implemented, 0 validators, 0 placeholders （N 文件门=7 文件）
configure rc=0
build rc=0        （node-gyp build -j 2；error: 0）
[linkgate] …/build/Release/ax_native_mac_rebuilt.node
  动态查找符号 98 个（系统 98 / 内部 0）
linkgate rc=0
```

- 产物：`/tmp/batch25-axread/packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`
  — **1,055,880 字节**，sha256 前缀 `5ab9d961dca6c86b`。
- 编译告警 16 条，全部包含在两份基线构建日志的告警集合内，本补丁没有新增告警。
- `--check` 三态实测：未应用可应用 → 0；已应用再 `--check` → 0；重复应用 → 3；锚不符 → 2。

**codeparity 修前/修后**（`parity/codeparity.mjs`；修前 = `/tmp/cua-parity/codeparity.json`，修后 =
`/tmp/batch25-axread/work/cp-final5.json`）。注意修前那份是 06:16 的产物，仓库此后还合入了别的域的补丁
（axgate25 / kbdwrap25 / pressmod25），所以全库数字的改善不全是本补丁的：

| 口径 | 修前 | 修后 |
|---|---|---|
| 本域 37 函数 score 合计 | 137 | 101 |
| 全库 fnWithMissingCalls | 138 | 103 |
| 全库 missingCallTotal | 435 | 302 |
| 全库 missingStrTotal | 102 | 44 |

本域 score 归零的函数：`CopyStringAttr`、`CopyBoolAttr`、`CopyActions`、`CopyBestWindow`、
`CopyInteractiveWindowsAtPoint`。下降的：`CollectCaptureAppSnapshot` 11→4、`CollectElementSnapshot` 9→7、
`ElementAtPoint` 2→1、`CopyOptionalBoolAttr` 2→1。`ListApplications` 保持 12（死段未补）、
`PerformAction` 保持 8（ghost 钩子 + 内联计数）。

---

## 五、诚实登记

**[I] 项**

- ListApplications 第二段「恒空转」：[E] 只覆盖本机 darwin 25.5.0；其它系统版本未测。
- CollectElementSnapshot 批读槽 10 恒为 CFError：按 AX API 语义推断，未直接观测。
- `CFEqual(el, defaultButton)` 对 `AXUIElementRef` 的相等语义：官方同调用，我方未运行。
- CollectCaptureAppSnapshot 体内信任门与早期身份门的「结果与既有导出层门/尾部门相同」：按 [S] 推断，未构造
  未授权态验证。

**基线漂移**：取证期间仓库生成器被更新三次（kbdwrap25 20:36 → sha `975c283c…`；pressmod25 21:01 → sha
`5ba68595…`；typepace25 21:12 → sha `609aa801…`）。补丁每次都对最新仓库生成器重跑 `--check` 并通过；沙箱最终
构建基于 `609aa801…`。主会话合入前需再跑一次。

**未覆盖 / 未处理的函数**

- `IsTrusted` / `ProbeAccessibility` / `PromptTrust`：前一会话笔记（`/tmp/batch25-axread/notes.md`）记录官方为
  `{prompt:false/true}` 字典形、`PromptTrust = AXIsProcessTrustedWithOptions(prompt:true)`（我方 openURL
  系统设置）。属信任门域，且会弹系统对话框、锁屏不可验证，本批未动、未复核。
- `ClickElementAtPoint`（857/878）：只看了 codeparity 缺口（内联计数），未逐指令重读。
- `ListWindows`（1398/1114）、`ScreenCaptureProbeWindows`（529/694）、`CaptureWindowImage` 族、
  `ImageHasVisiblePixels`、`ActivateAppFrameSurface`：只判读了 codeparity 缺口为噪音，未逐指令重读。
  （`ListWindows` 本批只动了 bounds 取整；其余键的发射条件沿既有移植。）
- `CollectElementSnapshot` 的 children 段未复读。
- `CollectCaptureAppSnapshot` 段序与默认按钮优先级（见 §一.9）。
- PerformAction / SetValue 的 ghost 钩子（ghost 域）。
- PiP `CopyInteractiveWindowsAtPoint` 的 alpha 门（见 §一.13）。

**没做的事**：没有运行任何 addon 行为验证；没有 commit / push；没有改 `specs/`、仓库生成器、`src/`、
`native/ax_native_mac.node`。仓库生成器当前不含本补丁的哨兵。
