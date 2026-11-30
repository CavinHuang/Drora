# elements 全集域 对照清单（batches/elements.md）——批次 2026-11-20

官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
自建基线：批次1+2 合入后的 `generate-mac-rebuilt.py`（补丁前单根版）
本域补丁：`batches/elements.py`（12 锚点；`/tmp/els-rehearsal` 全新副本演练通过：打补丁→生成→构建→复验）

取证环境：macOS 25.5 arm64，node v24.14.0；真实读样本 pid——705 QQLive（本域指定参照 app）、
721 Finder、91805 ZCode、45219 Safari、69857 iTerm2、77377 Chrome。

---

## 0. 崩点根因（本域核心交付）

**现象**：批次1 已知「els 全集版本会在兄弟子树某节点触发进程静默 exit，单根版稳定」。
**复现**：/tmp 朴素 els 全集版在 pid 721/91805 首调即 exit=1 零输出（100% 复现）。
**取证**：`~/Library/Logs/DiagnosticReports/node-2026-11-20-114403.ips`——

```
CoreFoundation  __CF_IS_OBJC
CoreFoundation  CFGetTypeID
HIServices      _AXUIElementValidate
HIServices      _AXUIElementGetWindow
ax_native_mac_rebuilt.node  BuildCaptureApp        ← mainFlag 段
```

termination=`EXC_BREAKPOINT (SIGTRAP, Trace/BPT trap: 5)`。

**根因**：不是"兄弟子树某节点"，而是**旧代码自身的 use-after-free**——
`root=children[0]` 命中时提前 `CFRelease(focused)`（生成器旧行 730），而 mainFlag 段
`_AXUIElementGetWindow(focused,&fw)`（旧行 762）仍复用该指针。单根版树构建的堆分配形态
恰未复用该 chunk 而侥幸不崩；els 全集多收兄弟子树的分配使 chunk 被复用 →
`CFGetTypeID(垃圾)` 在 `__CF_IS_OBJC` trap。**当前 repo 单根版同样带此雷**：pid 91805
同进程二连调必崩（`node-2026-11-20-120951.ips` 同栈，已实测复现 2/2）。

**修复**：focused/axapp 生命周期延至函数尾；elsWin（级联2 源窗）独立持有释放；
mainFlag 的 `_AXUIElementGetWindow(focused,…)` 加 `focused != nullptr` 守卫。
域指令「mainFlag 已换 _AXUIElementGetWindow 窗口 id 对比（勿回退）」——保留 id 对比，
未回退 CFEqual。

---

## 1. els 全集形态（官方 vs 本补丁）——全 JSON 逐键对照

对照工具：`/tmp/els-json-diff2.cjs`（键序+值全量；axh-N 归一；>40 字符串按长度归类以滤实时内容漂移）。

| pid | app | 级联 | 官方 els 顶层 | 本补丁结果 |
|---|---|---|---|---|
| 705 | QQLive | 3（focused -25212 且 AXWindows 空） | 7：Apple/腾讯视频/文件(item)/文件(AXMenu,4 子)/编辑/窗口/帮助 | **0 差异** |
| 45219 | Safari | 3 | 11：menubar 11 项（含 i==2 菜单） | **0 差异** |
| 91805 | ZCode | 1（focused 可读） | 9：窗口 children 1 + menubar 8 | **0 差异** |
| 721 | Finder | 1 | 12：窗口 children 3 + menubar 9（AXMenu 文件 43 子在 item[2] 后） | **0 形态差异**（残余 10-20 处 = 文件列表列宽实时布局漂移，逐次运行值变，非形态；键级差异 0） |
| 69857 | iTerm2 | 2（focused 无值、AXWindows 非空） | 17：窗口 children 6 + menubar 11（AXMenu Shell 30 子） | **0 形态差异**（残余 1 = 终端滚动全文长度，实时内容） |
| 77377 | Chrome | 1 | 14：窗口 children 2 + menubar 12 | 结构一致（els 行级探针） |

批次1 结论勘误：官方 els ≠「聚焦窗 children 全集 12 顶层」——Finder 窗口 children 仅 3，
其余 9 顶层是 **menubar 段**（`CollectMenuBarElements`，官方符号 0x32458 反汇编）。

### 1a. els 源窗三级联（官方 CollectCaptureAppSnapshot 流程反汇编+实测）

1. **级联1**：`AXFocusedWindow` 可读 → els=其 children 全集（每顶层 `BuildTreeNode`，depth=1 深展开）；
2. **级联2**：focused 无值但 `AXWindows` 非空 → 取「CG layer==0 面积最大候选 id 匹配的 AX 窗」
   （无匹配取首个）作 els 源；`window.focused=false`、无 empty reason、surfaces 照发（iTerm 3918 样本）；
3. **级联3**：AXWindows 亦空 → els=仅 menubar 段 + `empty_capture_reason="cg-only-no-ax-window"`
   （[S] 0xaa225 逐字）+ surfaces=[] + root 尾键 `empty_capture_diagnostics`（四连测恒出）。

### 1b. menubar 段（CollectMenuBarElements 0x32458 反汇编，四 app 实测）

- `app.AXMenuBar` → `AXChildren` 逐 item：`BuildTreeNode(item, depth=30)` → **恒叶子**
  （官方 `cmp w8,#0x1d; b.gt`——depth>29 不收 children）；
- 每 item 的 `AXChildren` 中 role==`AXMenu` 的子项：可见（`AXPosition.x>0 && AXSize.width>0`，
  官方 CopyPoint/CopySize 0x32720-0x32758）→ 追加且 depth=1 深展开；否则**仅 i==2**
  （官方 0x32760 `cmp x28,#0x2` 字面比较——第 3 项=File/Shell）→ 追加且 depth=29 只展开一层。
  四 app 实测：Finder"文件"(43 子)/iTerm"Shell"(30)/ZCode"文件"(4)/QQLive"文件"(4) 恒在 item[2] 后一位。

### 1c. 窗口 children 预算与 menubar 预算各自独立 1000

官方 `0x2f2d0 str #0x3e8→[sp+0x54]`（窗口段）、`0x2f1d4→[sp+0x98]`（menubar 段）；
ref 注册表共享且跨轮增长（官方二连调实测 run2 首 ref=axh-228 且 readElement(axh-228) 有效；
本补丁五连调后 run6 首 ref=axh-4346=869×5+1 精确续号）。旧 `g_axh.size()>=g_axhCap` 全局门
在第二次 capture 即恒 false，与官方相悖——已换为逐段预算（`readElement` 侧句柄门未动，非本域）。

---

## 2. BuildTreeNode 节点形态（官方样本逐条 → 实现规则）

| 字段 | 官方样本证据 | 本补丁实现 |
|---|---|---|
| title | ZCode AXGroup title="" **带键**（①AXTitle 读成功空串）；Finder AXImage **无键**（①失败、③desc="" 成功）；Finder AXCell title="最近使用"（titleUI→子元素 AXValue）；AXGroup "_NS:51" title="返回/前进"（titleUI 先于 identifier）；QQLive AXMenuItem title="_NS:329"（空 title 不停链、ident 胜出）；iTerm 全屏按钮 title="this button also has an action…"（AXHelp） | 链=①AXTitle→②AXMenu 父标题→③AXDescription→④AXTitleUIElement(title→value)→⑤AXIdentifier→⑥AXHelp 取**首个非空**；全空时仅①/②读成功才发 title=""；否则省键。链在 BuildTreeNode 内联实现，不动共享 `AxTitleOrDescription`（readElement/preview 仍走旧链） |
| description | ZCode description="" **带键**；Finder AXOutline description="列表视图"；Finder els[0] 无键（读失败） | 键=读成功即发（含空串）；读失败省键 |
| value | iTerm AXTextArea 50K 全文；Finder AXTabButton value="true"（CFBoolean）；数字串化（批次1/2 既证） | AxStdString 动态缓冲（旧 1024 固定缓冲把超长串读成空串——本域发现的实现 bug）；CFBoolean→"true"/"false" |
| bounds | Finder 623.5→623、iTerm 794.5→794（官方全整数） | fcvtzs 向零取整（官方窗口段 0x2ee70/0x2f0cc 同款） |
| enabled | Finder AXRow/AXCell 大面积、iTerm 全树：读失败官方恒 true；读成功且 false 仍 false | `AxBoolAttr(AXEnabled, true)` 默认改 true（批次1/2 注释"其余角色错误默认 false"按新全量样本修正；AXColumn 特例保留） |
| children | Finder AXOutline：435 子收 64，附 `children_total:435, children_offset:0`（键序在 children 后，全树 869 节点仅 1 个截断节点带此二键） | 官方 0x35ff4-0x36230 反汇编：depth>29 无 children；n≥65 读 `AXVisibleChildren`（[S] 0xb5a38=AXVisibleChildren；数组且 ≥1 且 count<n）→ 换窗收全量、offset=visible[0] 在原 children 下标（CFEqual 线性查找）；未换窗 n>500→收 0 个、否则 min(n,64)；截断（收数<n）时附 children_total/children_offset |
| depth 门 | menubar item 传 30→恒叶；i==2 关闭菜单传 29→恰一层；窗口 children 传 1→深展开 | BuildTreeNode 增 `depth`/`budget` 参数，递归 depth+1，`depth<=29` 才收 children |

---

## 3. window 块与诊断（级联3 形态，pid 705 官方样本逐字）

官方：`{"title":null,"bounds":[405,-296,1745,1090],"window_id":158,"presentation_window_id":158,"main":false,"focused":false,"empty_capture_reason":"cg-only-no-ax-window"}` + root 尾 `empty_capture_diagnostics`（同 stderr 行原文）+ surfaces=[]。
本补丁：**逐字节一致**（705/45219 全 JSON 0 差异）。

- windowId：级联1/2 = `_AXUIElementGetWindow(选中窗)`（官方 0x2efb8；Finder 6356 实证；旧
  「CG 首个 pid 窗」会误中 menubar 条窗 8739——已换，取不到回落旧规则）；
- 级联3 窗选 = CG layer==0 面积最大（QQLive→158、Safari→8673 实测；`CgBestLayer0WindowForPid`
  对应官方 `CopyCGWindowsForPid` 候选体系）；bounds=CG 原样（负 y 不翻转）；
- window/surfaces bounds = CG 边界优先（iTerm：官方 [167,169,810,662]=CG，AX frame 缺标题栏
  33px [167,202,810,629]——旧实现用 AX frame，已换 CG 优先+fcvtzs）；
- stderr 诊断行（[S] 0xaa40e `[Computer Use][capture-app-empty] %@`；字段序=pid 705 实测逐字；
  `ax_window_ids` 非空段连接符为 [I] 推断——仅有 `<none>` 样本）。

---

## 4. 稳定性验证（本补丁后实测）

- 崩点压测：pid 721/91805/705/69857/77377 各连续 8-10 次 `captureApp` 全部 exit=0
  （补丁前：全集版 721/91805 首调必崩；repo 单根版同 pid 二连调必崩）；
- 单进程五连调：els 恒 12、epoch 递增、第六次首 ref=axh-4346 精确续号；
- 垃圾参：`captureApp()` / `("x")` / `(0)` / `(-5)` / `(999999)` → 双 addon 均 null，形态一致；
- probe-matrix-v2（119 组）：与官方差 6 组，全部为既知跨域/环境项——
  `readTccDbGranted`（TCC 机器态）、`readElement`/`elementAtPoint`（read 域节点形态既有缺口：
  恒 title=""/selected_text_range、enabled 读失败默认 false——与本域 BuildTreeNode 同类规则，
  归 read 域消化）、`captureApp`/`screenCaptureProbeWindows`（实时内容/窗口数漂移）。
  本补丁未引入新回归。

---

## 5. 残余差异与限制（如实）

1. **实时内容漂移**（非形态）：Finder 文件列表列宽（布局动画，逐次运行值变）、iTerm 终端滚动
   全文长度。两 pid 键级/结构差异均为 0。
2. **跨域缺口未动**（readElement/elementAtPoint 的节点形态；`getApp` 旧行为未动）。
3. **deadline 未实现**：官方全程 steady_clock 截止时间（预算之外的第二停机闸）；本补丁仅预算
   停机。挂死 app 依赖 `AXUIElementSetMessagingTimeout(6.0)` 兜底，最坏耗时比官方长。
4. **mainFlag 官方实义**：反汇编显示官方读的是选中窗自身 `kAXMainAttribute`（0x2f060
   CopyBoolAttr("AXMain")）；本域按域指令保留批次2 的窗口 id 对比（四样本两规则等值）——
   归窗口域裁定是否切换。
5. **级联2 多窗样本不足**：iTerm 仅 1 窗，「CG 最大匹配 vs AXWindows[0]」两规则在现有全部样本
   等值；并列/多窗排序细则 [I]。
6. **`empty_capture_diagnostics` 早期未见**：本批下午官方样本恒带该键，上午对照时未见——不排除
   官方有 warmup/状态条件；按恒出实现（四连测实证）。
7. **value 键空串**：AXTitle/AXValue 读成功空串时官方带键发 ""（ZCode 样本）；树节点 value
   未读成功时省键——与官方一致，但「AXValue 读成功空串 vs 失败」的键级差异已按 read-success
   语义统一。
