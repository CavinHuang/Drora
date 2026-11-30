# AX 批量读取面（ax-batch-read）— 取证+对照清单

补丁：`batches/ax-batch-read.py`（独立 python：assert 锚→插入助手块+整函数替换→写回；重复应用/锚失配非零退出并打印锚名）
对象：`generate-mac-rebuilt.py` 的 `BuildTreeNode`（els 窗口段+menubar 段共用入口）逐属性读 → 官方批读形态。
生成器 8007 行基线 → 打补丁后 8204 行（+197：助手块 +101，函数 167→264 行）。

## 一、官方二进制取证（ax_native.node 3.18.2 发行物——勘误于批次 6：版本原记 0.6.5 为旧基准，2026-11-20 本会话）

| 证据 | 位置 | 内容 |
| --- | --- | --- |
| 批读 API 符号 | `nm -p` | `U _AXUIElementCopyMultipleAttributeValues` / `U _AXValueGetType` / `U _AXValueGetTypeID` |
| AxBatchRead 类 | `nm -p` | `t __ZNK12_GLOBAL__N_111AxBatchRead14titleUIElementEv`（0x392b8）/ `8childrenEv`（0x395c0） |
| 15 属性指针表 | `__DATA_CONST` 0xb43b0 | 15×CFString 指针，逐项解引用实证定序 |
| 数组懒建 | 0x3641c-0x36490 | `__cxa_guard` 门 → `CFArrayCreate(kCFAllocatorDefault, 表, #0xf, kCFTypeArrayCallBacks)` → 存全局 0xbbe98 |
| **属性定序** | 0xb43b0 | `0 AXRole / 1 AXSubrole / 2 AXTitle / 3 AXDescription / 4 AXValue / 5 AXPosition / 6 AXSize / 7 AXEnabled / 8 AXFocused / 9 AXSelected / 10 AXActionNames / 11 AXChildren / 12 AXTitleUIElement / 13 AXHelp / 14 AXIdentifier` |
| 批读调用点 | CollectElementSnapshot 0x34b80 | `AXUIElementCopyMultipleAttributeValues(el, g_attrs, 0, &out)`，options=0（`mov w2,#0x0`） |
| 验证门 | 0x34b8c-0x34bbc | `err!=0 || out==null || CFArrayGetCount!=15` → 0x34c58 `CFRelease` 弃批 → 整节点逐属性回退 |
| children 槽 | AxBatchRead::children 0x395c0 | `CFArrayGetValueAtIndex(vals, 0xb)`：null→null；CFError→null；非 CFArray→null |
| titleUI 槽 | AxBatchRead::titleUIElement 0x392b8 | 槽 0xc：null/CFError→null；非 AXUIElement→null |
| Position 槽 | 0x35798-0x357f8 | `CFGetTypeID==AXValueGetTypeID` 门（0x357c8）+ `AXValueGetType==kAXValueTypeCGPoint(1)` 门（0x357e0）→ `AXValueGetValue(v,1,&point)`；失败分量保持 {0,0}（0x35778 预清零），与 Size 成败互不牵连 |
| Size 槽 | 0x35820-0x35880 | 同上门 + `kAXValueTypeCGSize(2)`（0x35868）→ `AXValueGetValue(v,2,&size)` |
| value 槽 | 0x3568c-0x35728 | 槽 null/CFError → `CoerceAxValueToString(null)`=false（无 value 键）；其余槽值过 `CoerceAxValueToString`（0x2e270：CFString 原文 / CFNumber 整数 `%lld`·非整 `%g`（0x2e340/0x2e398）/ CFBoolean "true"/"false"（0x2e360-0x2e380）/ 其他类型 false） |
| enabled 槽 | 0x359c8-0x35a38 | CFBoolean 取值；其余（null/CFError/类型不符）默认 **true**（0x35a34 w0=1） |
| focused 槽 | 0x35a50-0x35ac4 | CFBoolean 取值；其余默认 **false** |
| selected 槽 | 0x35ae0-0x35b4c | 仅 CFBoolean 发键（{值,has} 对），其余不发键（CopyOptionalBoolAttr 0x3932c 同构） |
| 字符串槽 | 0x34be4-0x34c54 等 | null（不支持）/CFError（失败）/非 CFString（kCFNull 落此）→ 均不可用；`CFStringToStd`→`LimitSnapshotText(0x4000)`（官方文本预算账本，本重建未逐字段复刻，见限制） |
| children 逻辑 | 0x35ff4-0x36230 | n≥65→AXVisibleChildren 换窗/offset=CFEqual 线性查找；未换窗 n>500→0、否则 min(n,64)；截断附 children_total/offset（批次4 已复刻，本次仅换数据源） |
| **tag** | 0x34b54 + 表 0xb4bd8 | 批读调用前 `strb #28` 到捕获上下文 [x8,#0x19]；tag 表（0xb4bd8 起）第 28 项 = 0xaaa13 `copy_multiple_attribute_values`；消费方 `AxCaptureOperationName`（0xc344，Napi 序列化面，本重建无该面——见限制） |

官方全 tag 枚举（表 0xb4bd8 起，供后续批次）：0 none/1 capture_mutex_wait/2 trust_probe/3 process_identity/4 create_application/5 cg_window_scan/6 set_attribute:AXManualAccessibility/7 set_attribute:AXEnhancedUserInterface/8 copy_attribute:AXRole/9 :AXSubrole/10 :AXTitle/11 :AXDescription/12 :AXTitleUIElement/13 :AXHelp/14 :AXIdentifier/15 :AXValue/16 :AXPosition/17 :AXSize/18 :AXEnabled/19 :AXFocused/20 :AXMain/21 :AXChildren/22 :AXFocusedWindow/23 :AXMainWindow/24 :AXWindows/25 :AXParent/26 :AXMenuBar/27 copy_action_names/**28 copy_multiple_attribute_values**/29 is_attribute_settable:AXValue/30 get_window_id/31 app_snapshot。

## 二、改造内容（本域段）

1. **助手块**（插于 `// capture 树节点` 注释前）：`g_axBatchAttrs`/`AxBatchAttrs()`（15 属性定序懒建）+ `AxBatchSlot/AxBatchString/AxBatchBool/AxBatchOptionalBool/AxBatchPoint/AxBatchSize/AxBatchChildrenArray/AxBatchTitleUIElement`（槽语义逐一对应上表官方形态）。
2. **BuildTreeNode**：
   - ref 注册后单 IPC 批读 + 三重验证（err/空/计数 15）；失败整节点回退原逐属性读（原代码逐字节保留）。
   - role/subrole/title链①③⑤⑥/description/value/bounds/enabled/focused/selected/children/titleUI④ 改槽提取；menu 父标题②、titleUI 的 AXTitle/AXValue、AXVisibleChildren、editable（IsAttributeSettable）、pid、ref 注册不变（官方同位单读）。
   - 槽所有权归 axVals（函数尾单点 CFRelease）；回退路径原值释放语义不变。
   - 载荷键序/发键判定与改前逐字节一致（见 §四回归）。

## 三、演练（/tmp/ax-batch-read-rehearsal，独占目录）

- 打补丁（pristine 副本二次应用验证与演练产物逐字节一致）→ `python3 generate-mac-rebuilt.py`（136 exports，再生确定性 cmp 通过）→ `node-gyp configure` + `cd build && make Release/ax_native_mac_rebuilt.node`（611928 bytes，0 error）。
- 演练目录 binding.gyp 的 node-addon-api 相对路径为 /tmp 专用改写（`../../../../node_modules/...` → `node_modules/...`），仓库文件未动。

## 四、对照验证（node 直调双 addon 同输入，本会话实测）

| 靶 | els(官/建) | nodes(官/建) | 稳定路径语义差 | 备注 |
| --- | --- | --- | --- | --- |
| **721 访达** | 12/12 | 869/869 | **0**（15 处活值噪声=双方自差同位/官方三拍自振荡 235↔83 等） | 计时：官方均值 467ms（首拍 660）/重建 **512ms**（首拍 624）/旧重建 1883ms（首拍 1991）——批次4 基线 3628ms 量级消除，与官方同量级 |
| **91805 ZCode** | 9/9 | 228/228 | **0**（连噪声 0，全 JSON 0 差异） | pid 705 亡替代靶① |
| **45219 Safari** | 11/11 | 51/51 | **0**（连噪声 0，全 JSON 0 差异） | pid 705 亡替代靶② |
| 69857 iTerm2 | 17/17 | 57/57 | 1 处预存分歧（见限制②） | 非本补丁引入（旧重建逐字节同值） |
| 705 QQLive | — | — | 未运行 | **进程已死**（`ps -p 705` 无输出；批次4 靶不可复现，以 91805/45219 替代双靶） |

方法：交错 3+3 拍（O1,R1,O2,R2,O3,R3），ref 归一后逐路径展平；路径在双方各自三拍内均稳定才计语义差。
辅助面：垃圾参（undefined/null/0/-1/1e12/'x'/{}/[]/true/3.14 十型）双 addon 输出一致不崩；`readElement('axh-5')` 归一后 0 差异（本补丁未触及路径）；10 连拍 RSS 79→82MB（批读数组无泄漏）；els=12/nodes=869 全程一致（巨树截断位=无截断，12s deadline 远未燃尽）。

## 五、限制（如实）

1. **pid 705 已死**：形态回归双靶以 91805（ZCode）/45219（Safari）替代，721 原靶保留；705 无法在本会话复测。
2. **iTerm2 69857 巨文本 AXTextArea（"shell"，~50K 字符）**：官方批读全文（50165），新旧重建均在变长截断（343/2500/4973，逐拍不定）——**旧（未打补丁）重建同拍同值**，系预存分歧（疑官方对巨串批读/timeout 位形差异，另域问题），非本补丁引入；本补丁验收不受其阻（els/nodes/其余字段 0 差）。
3. **>12s 巨树截断位**：本会话最大活树=Finder 869 节点（重建 ~0.5s），无 >12s 病理靶可复现批次4 BetterDisplay 形态；已验证批读使每节点成本 ~1/4（1883→512ms），deadline 内裕度对齐官方量级，截断位一致性以 els=12/869 恒定佐证。
4. **回退路径未真机触发**：4 个活靶批读恒成功（axBatchOk 恒 true）；回退分支为原代码逐字节保留（diff 证实），编译通过但无自然失败样本。
5. **官方逐属性 deadline 闸（单函数 24 处 now()）与文本预算账本 LimitSnapshotText(0x4000/0x40000)**：维持批次4 的三闸结构近似与不截断现状（[I] 注释保留）；仅在超时/巨文本病理场景形态可能分歧。
6. **AxCaptureOperation tag 面**：官方 tag=28 语义已取证并注释；但官方捕获上下文的 operation/phase 序列化面（0xc318-0xc35c）本重建整体未实现（他域），故本补丁未落 tag 状态机——不影响载荷/性能验收。
