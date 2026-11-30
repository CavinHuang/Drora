# 读取节点形态域对照清单（readElement / elementAtPoint）

批次 2026-11-20。补丁脚本 `batches/read_element_node_shape.py`（5 hunks）。
取证对象：官方 `ax_native.node`（arm64 符号完整）+ 双 addon 行为对照
（官方 addon vs 本仓 `build/Release/ax_native_mac_rebuilt.node` 演练编译版）。

## 0. 上轮登记问题闭环（elements 域移交本域的缺口）

| 登记缺口 | 裁定 | 证据 |
| --- | --- | --- |
| title 恒 `""`（vs 树层 title 有值） | 旧 readElement 用 `AxTitleOrDescription` 旧链（AXTitle→AXMenu 父→desc→ident→help fallback）恒发 title；官方 readElement=**纯 AXTitle 单属性，读成功即发（含空串），失败不发**，且失败才读 AXDescription 发 description（互斥） | [S] BuildElement 0x3d1dc `cbz w0→0x3d220`（title 成功 set 后 `cbz w0,0x3d29c` 跳过 desc）；[E] Finder 721 AXButton title=""（空串带键）、AXStaticText/AXGroup/AXMenu 无 title 键、AXMenuItem#2(705) title="" vs 我们旧版发 "_NS:329"（ident fallback） |
| selected_text_range 默认 [0,0] | 官方**条件发**：`AXUIElementCopyAttributeValue(AXSelectedTextRange)` 成功 且值 CFTypeID==AXValueGetTypeID 且 `AXValueGetType==kAXValueTypeCFRange(4)` 且 `AXValueGetValue` 成功才发 [loc,len]，任一失败**完全省键** | [S] 0x3d848-0x3dc24（cbnz/cbz→0x3d8b4 直达 CopyActions 无 set）；[E] AXMenu/AXMenuItem/AXMenuBarItem/AXStaticText/AXTextField/AXSplitter 发 [0,0]，AXButton/AXCell/AXRow/AXScrollArea/AXImage/AXGroup/AXRadioButton/AXList/AXOutline 等省键 |
| enabled 默认 | 官方 `CopyBoolAttr(el, AXEnabled, **true**)`——读失败默认 **true**（旧实现默认 false，721 六角色批量分歧） | [S] 0x3d6f0 `mov w2,#0x1`；[E] 721 AXRow/AXScrollArea/AXGroup/AXTabGroup/AXColumn/AXButton#2 官方 true/旧版 false 共 8 处样本 |
| actions 差异（官方 3 项 vs 我们 1 项 AXRaise） | 未复现：本批次双靶 actions 全量对照零差异（705 AXMenuItem 双方均 `["AXCancel","AXPress","AXPick"]`）。疑为上轮旧实现/elementAtPoint 早期样本；另按 [S] 补 `CopyActions` 的 **64 项截断**（0x39440 `cmp #0x40; csel min(count,64)`） | [E] compare 全量无 actions 差异；[S] 0x393d0-0x39444 |

## 1. 官方构造器反汇编取证（字节级）

官方单元素载荷唯一构造器 **`BuildElement@0x3cf64`**（签名
`BuildElement(Env, AXUIElement const*, int, int, bool, string const&, steady_clock::time_point, string)`）：

- `ReadElement@0xcf20`（0xd1a0 调用）与 `ElementAtPoint@0xd414`（0xd934 调用）均以
  **w4=0（无 children）**调用；树收集递归在 0x3de64（children 段 0x3db48 有
  `w8∈[2,30]` depth 门控 + `AXChildren`(CFSTR 0xb56d8) 批读——树域已另行对齐）。
- readElement 侧 deadline=now+5s（0x12a05f200ns=5.0s，0xd178-0xd184），仅树模式消费。

CFSTR 引用序列（0xb5000 页偏移→属性）：AXRole(0x5f8)→AXSubrole(0x738)→
AXTitle(0x718)→AXDescription(0x798)→AXValue(0x7f8)→AXEnabled(0x858)→
AXFocused(0x778)→AXSelectedTextRange(0xa78)→AXValue(0x7f8，editable 的
IsAttributeSettable)。AXSelected 在 `CopyOptionalBoolAttr@0x3932c` 内硬编码。

### 逐键规则（新 `BuildReadElementObject` 实现依据）

| 键 | 官方规则 | 证据 |
| --- | --- | --- |
| ref | 恒发；`StoreToken` 幂等回传原 token（readElement(axh-N)→ref=axh-N 双连调实测稳定；elementAtPoint 命中新注册回新号） | [E]+[S] 0x3d060 |
| role | 恒发；读失败发 `""`（BuildElement 无省键分支；readElement 入口对 role 读失败直接返回 null） | [S] 0x3d004 无失败检查；[E] readElement 全样本 role 恒在 |
| subrole | `AXSubrole` 读成功即发（**含空串，无非空门**；旧实现 `!s.empty()` 门） | [S] 0x3d158 `cbz w0`→省键，无 empty 检查 |
| title/description | **互斥**：AXTitle 读成功即发 title（含空串）；失败才读 AXDescription 发 description（含空串）；都失败都省键 | [S] 0x3d1dc cbz 链；[E] AXButton title=""带键、AXImage desc="时钟"/""、AXTabGroup 发 title("标签页栏")不发 desc（旧版相反发 desc("标签页栏，1个标签页。")） |
| value | AXValue 读成功（err==0 且非 null）→ `CoerceAxValueToString@0x2e270`：CFString→UTF8；CFNumber→double，NaN/Inf（位域>DBL_MAX）或超 [-2^63,2^63] 或 trunc(d)!=d（frintz+fccmp 链）→`"%g"`，否则 `"%lld"`；CFBoolean→"true"/"false"；其它类型省键 | [S] 0x2e2a0-0x2e388；[E] 整数路径 "0"/"1"/"224" 与 721 AXValueIndicator/AXScrollBar/AXSplitter/AXRadioButton 官方一致 |
| bounds | 恒发 [x,y,w,h]；`CopyPoint(AXPosition)`+`CopySize(AXSize)` 各自 AXValueGetValue，失败分量 0 | [S] 0x3d36c-0x3d390 |
| enabled | 恒发；`CopyBoolAttr(AXEnabled, true)`——读失败默认 true | [S] 0x3d6f0 mov w2,#1 |
| focused | 恒发；默认 false（0x3d768 mov w2,#0） | [S] |
| selected | 三态 `CopyOptionalBoolAttr(AXSelected)`：读失败/null/非 CFBoolean 均省键；CFBoolean 才发（返回编码 `orr w0,w19,w8,lsl#8`） | [S] 0x3932c-0x393cc |
| selected_text_range | 见 §0 表（条件发） | [S] 0x3d848-0x3dc24 |
| actions | 恒发（含空数组）；`CopyActions@0x393d0`=`AXUIElementCopyActionNames` 全名数组，**截断 64 项** | [S] 0x39440 csel |
| editable | 恒发；`Boolean settable=false; AXUIElementIsAttributeSettable(el, AXValue, &settable)` **忽略错误码只读 out**（0x3da70 ldrb 直接取） | [S] |
| ownerPid | 恒发 int；`AXUIElementGetPid`（失败 -1） | [S] 0x3dae4 |

## 2. 官方 readElement 入口（ReadElement@0xcf20）

1. 参数非 string → **null**（非抛错；[E] `readElement(123)/()/("")` 实测均返回 null）
2. 句柄表 miss（`axh-` 前缀解析/越界）→ null（[E] `axh-99999`→null）
3. AXRole 读失败 → **null**（0xd108 `tbz w0`→0xd238 get_null）
4. 副作用块（0xd120-0xd170）：`AXUIElementGetPid(el)`→`AXUIElementCreateApplication(pid)`
   →读 `AXFocusedUIElement`(CFSTR 0xb5898)→`CFGetTypeID==AXUIElementGetTypeID` 检查
   →释放。结果不进载荷（x24 恒 0 无分支影响），为远端属性同步预热——照做。
5. `BuildElement(env, el, 0, …, w4=0, ref, now+5s, …)`

## 3. 官方 elementAtPoint 入口（ElementAtPoint@0xd414）

1. 参数非 number → TypeError `elementAtPoint(x, y) expects global point coordinates`
   （[E] 双 addon 一致）
2. **finite 门（新增）**：NaN/Inf → TypeError `elementAtPoint coordinates must be finite`
   （[S] 0xd7ac-0xd7d0 位域检查；[E] 官方 (NaN,400)/(Infinity,400) 抛 TypeError，
   旧实现 (NaN,400) 误返回载荷 `{"ref":"axh-2","role":"AXWindow",…}`）
3. **门控=AXIsProcessTrustedWithOptions**（0xd81c-0xd838，options=
   `{kAXTrustedCheckOptionPrompt:false}`），非屏录授权：本机屏录未授权
   （CGPreflightScreenCaptureAccess=false）环境官方 (700,400)/(0,0)/(100,30) 实测
   **返回完整载荷**——旧「未授权屏录恒 null（AX 已 trusted 仍空）」结论作废
   （旧注释的观察环境无法复现，按反汇编+现测裁定为 AX trusted 门）
4. systemWide + **`AXUIElementSetMessagingTimeout(sys, 0.3f)`**（0xd848：
   0x3e99999a=0.3f）
5. `AXUIElementCopyElementAtPosition` 失败/null → null
6. **`AXUIElementGetPid(hit)` 失败或 pid≤0 → null**（0xd894-0xd8a4，新增）
7. 命中后预热块（0xd8a8-0xd8e8）：CreateApplication(pid)+WarmAccessibilityTree+
   CopyAppFocusedElement。焦点元素副作用读照做；WarmAccessibilityTree@0x2bf88
   （~0x14f4 字节递归树预热）未复刻（见 limitation）
8. 载荷=`BuildElement` w4=0，ref=StoreToken 新注册回传

## 4. 演练对照结果（/tmp/read-element-node-shape-rehearsal）

演练流程：复制 reverse/（生成器+binding.gyp+src+build+data）→
`python3 batches/read_element_node_shape.py`（5 hunks OK，锚指纹校验过）→
`python3 generate-mac-rebuilt.py`（136 exports/136 implemented/0 placeholders）→
node-gyp configure+build（mac 目标 `SOLINK_MODULE Release/ax_native_mac_rebuilt.node`
成功；win 目标在 mac 上本就不可编，与 repo 平时绕行一致）→ 探针对照：

| 对照项 | 命令/方式 | 旧实现 | 补丁后 |
| --- | --- | --- | --- |
| Finder 721 readElement 全树采样（25 角色×3 样本，键集+值形态+8 键专项值） | `node sample.mjs <addon> 721` 双跑 + `node compare.mjs` | 149 处差异 | **0 差异** |
| QQLive 705 menubar 段（AXMenu/AXMenuItem/AXMenuBarItem×3） | 同上 pid 705 | 2 处（AXMenu#0.title、AXMenuItem#2.title） | **0 差异** |
| elementAtPoint 参数形态（()/("a","b")/(700,400)/(NaN,400)/(Infinity,400)/(0,0)/(100,30)） | `node eap-probe.mjs` | (NaN,400) 返回载荷、(Infinity,400) null、title 恒带 "" | **全一致**（NaN/Inf TypeError、载荷键集一致） |
| elementAtPoint 完整载荷 4 坐标（700,400/0,0/100,30/1400,800，ref 归一后逐键 JSON） | `eap-full.mjs` + 归一 diff | — | **0 差异** |
| 树层回归（captureApp 树形态签名：节点数+角色分布） | `tree-shape.mjs` 721 | — | 788 节点/16 角色分布**完全一致**（未破坏 elements 域成果） |

pid 705 状态注记：QQLive 705 采样时窗口离屏（captureApp stderr
`cg-only-no-ax-window pid=705 … cg_onscreen=0`），仅 menubar 段可采；窗口段角色
（按钮/文本/单元格/滚动区）由 Finder 721 全树覆盖（AXButton/AXStaticText/AXCell/
AXScrollArea 等 16 角色全在）。

## 5. 证据标注索引

- [S]（strings/反汇编逐字）：BuildElement@0x3cf64、ReadElement@0xcf20、
  ElementAtPoint@0xd414、CoerceAxValueToString@0x2e270、CopyOptionalBoolAttr@0x3932c、
  CopyActions@0x393d0、CopyBoolAttr@0x2dd54、StoreToken@0x38608；CFSTR 对象地址
  0xb55f8(AXRole)/0xb5738(AXSubrole)/0xb5718(AXTitle)/0xb5798(AXDescription)/
  0xb57f8(AXValue)/0xb5858(AXEnabled)/0xb5778(AXFocused)/0xb5a18(AXSelected)/
  0xb5a78(AXSelectedTextRange)/0xb56d8(AXChildren)/0xb5898(AXFocusedUIElement)。
- [E]（双 addon 行为对照 2026-11-20）：Finder 721（869 树节点/25 角色采样）、
  QQLive 705（menubar 11 节点）、elementAtPoint 7 参数形态+4 坐标载荷、
  readElement 参数形态（非 string/null ref/ref 稳定性双连调）。
- [I]（推断）：见 limitations。

## 6. Limitations（未验证/未复刻项）

1. **WarmAccessibilityTree@0x2bf88 未复刻**：官方 elementAtPoint 命中后对目标 app
   递归预热 AX 树（~0x14f4 字节，deadline 参数 INT64_MAX）。无可观测载荷差异
   （本机双 addon 全量对照 0 差异），且为性能优化副作用；若后续在远端/慢速 app
   上出现属性偶发缺失可回此补。readElement 侧官方的等价预热（读 AXFocusedUIElement）
   已照做。
2. **value 的 %g / "true"/"false" 分支无本机样本**：Finder/QQLive 双靶的数字 value
   全为整数（%lld 路径已实测一致）；CFBoolean 型 AXValue 与非整数/超范围 double
   按 0x2e2a0-0x2e388 反汇编逐分支复刻，未运行时验证。
3. **actions 64 项截断无本机样本**：双靶元素 actions 最多 5 项（AXMenuButton）；
   截断门按 0x39440 `cmp #0x40; csel` 复刻，未运行时验证 64+ 场景。
4. **subrole 空串带键无样本**：官方 0x3d158 无非空门（读成功即发），按反汇编去掉
   旧 `!s.empty()` 门；双靶无 AXSubrole 读成功且为空串的元素可佐证带键形态。
5. **pid 705 窗口段未采**：QQLive 窗口采样时离屏（cg_onscreen=0，AX 聚焦窗错误
   -25212），窗口段角色由 Finder 721 覆盖；两靶构造器同一 `BuildElement`，不构成
   形态盲区。
6. **官方旧「屏录门控」结论作废的证据边界**：本批次实测官方 elementAtPoint 在
   AX trusted+屏录未授权环境返回完整载荷；无法回溯上轮「恒 null」观察时的环境
   差异（可能当时命中点无 AX 窗口）。现行为以反汇编门控（AXIsProcessTrusted
   WithOptions）+本机双 addon一致 为准。
7. **elementAtPoint 的 CopyAppFocusedElement@0x316d8 仅复刻其 AXFocusedUIElement
   读取部分**：官方函数后半还有 CGWindowListCopyWindowInfo 逻辑（0x31788），返回值
   不影响载荷（0xd8e8 调用后无分支检查）；CG 部分未复刻。
