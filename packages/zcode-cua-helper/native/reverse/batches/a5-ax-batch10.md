# A5 AX 快照 worker+读域（a5-ax-batch10）——取证+甄别+对照清单（批次 10，2026-11-21）

补丁：`batches/a5-ax-batch10.py`（16 锚，anchor replace + `--check`；重复应用/锚失配非零退出）。
对象：`generate-mac-rebuilt.py`（应用前 md5 演进 e134addb→f95042ca→12c91a03→53c7ce4e——A1/A7 等他域
批次并行合入所致，本补丁 16 锚在最新态 16/16 全中，锚位均未被并发修改触及）。
官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（3.19.1 内携，1,088,928B，与 3.18.2 符号/strings 零差分——批次 10 盘点基准）。
沙箱：`/tmp/batch10-a5`（独占目录，fresh 副本→打补丁→生成→构建）；二次演练
`/tmp/batch10-a5-verify` 逐字节一致。产物 828,888B，136 exports/136 implemented，
0 error，无新增告警类别（g_axhCap unused 已以 hunk7d 收口）。

标注：[S]=otool -tV 反汇编逐字（地址）；[E]=本 ask 双 addon 探针实测；[I]=按证据族推断。

## 0. 概览计数

| 分类 | 计数 | 明细 |
| --- | --- | --- |
| 真缺失（本批修复） | **14 项** | 见 §2-§4（含 1 个批次 8 登记行为缺口根因修复） |
| 已实现-异名等价（核实） | 20 项 | 见 §1 表 |
| 官方死码（不追） | 1 项 | AXButton 串（§5.1） |
| 他域移交登记 | 5 项 | 见 §5.2 |
| 行为对照 | **0 稳定差** | listWindows 活读链 2 靶×4 交替轮、全参数面套件、垃圾参、易变面交替、eap cap 回归、触发B 双日志（§6） |

## 1. 符号甄别总表（A5 域 ~57 符号→代表性 41 项逐一裁定）

### 1a. 已实现-异名等价（既有复刻核实，无行为差）

| 官方符号 | 我方承载 | 证据 |
| --- | --- | --- |
| BuildElement@0x3cf64（8 参含 deadline+parent） | BuildReadElementObject（w4=0 无 children 面）+ BuildTreeNode（树面） | read_element_node_shape 域全量复刻 |
| CopyStringAttr@0x2d47c | AxStringAttr | 同构（读+CFString 门） |
| CopyBoolAttr@0x2dd54 | AxBoolAttr | 同构（读+CFBoolean+默认） |
| CopyBestWindow@0x32094 | BuildCaptureApp 级联选窗（focused→main→AXWindows[0]） | capture_details ④ |
| CopyWindowById@0x37938 | AxCopyRequestedSurfaceById 内窗直查（0x31c8c 调用点）+ActivateWindow 域（0x11a60） | 5i/dialog-surfaces 域 |
| FrameInfoRect@0x409c8 | DroraFrameInfoRect | sck-frame-stream 域 |
| AxCapturePhaseName@0x3cf1c | DroraAxCapturePhaseName（16 项表逐字） | stray-closeup S1 |
| AxCaptureDiagnosticState | DroraAxDiagState（32B 布局同构） | stray-closeup S1 |
| CaptureEpochGuard::Commit@0x33244 | EpochIssueForPid（发放+末 4 裁剪） | residual-sweep 域 |
| MarkCaptureEpochDelivered/DiscardCaptureEpoch | EpochMarkDelivered/EpochDiscard | residual-sweep 域 |
| LiveFrontmostPid@0x288d8 | FocusFrontmostPid（Carbon 双腿全函数） | micro-stray S1（本批接 4 消费点，§3.4） |
| WarmAccessibilityTree@0x2bf88 / WaitForChildrenStableUntil@0x2d320 | 同名复刻件 | capture_details 域（本批接 listWindows §4.4） |
| CollectAppSnapshot@0x32c50 | BuildCaptureApp app 块内联（bundle/name/active） | 本批补 active 实义（§3.4） |
| LogEmptyCaptureDiagnostics@0x32910 | 同名逐字复刻 | capture_details ③（本批补触发B 第二打点 §2.3） |
| CollectElementSnapshot/CollectMenuBarElements | BuildTreeNode 体系 | elements/ax-batch-read 域 |
| CopyFocusedWindowId@0x2cca0 | CopyFocusedWindowIdPacked | capture_details ②（本批接 listWindows focused §4.2） |
| CollectWindowTextPreview@0x2de78 | CollectWindowTextPreviewEq+BuildWindowPreviewText | **本批新增**（§4.3，旧 BuildTextPreview 为 0.6.5 世代模型勘误替换） |
| AxAppSnapshotData dtor/move-assign@0x33018/0x331c0 | 编译器生成 C++ 形态（我方 inline 序列化无该结构体） | 形态等价，不追（编译形态） |
| CaptureAppWorker Execute/OnOK/OnError/dtor@0x3cb24-0x3cd60 | 同步 work-item 承载 | 本批补齐全部行为差（§2.4-2.7） |
| CopyCGWindowsForPid@0x2c5cc | AxCopyCGWindowsForPid（候选向量） | **本批新增**（§4.1） |

## 2. elementAtPoint(400,300) ZCode 窗缺口——根因定谳与修复（任务书高优先项）

批次 8 登记（compiler-eh §五.5）/批次 10 盘点 A5 节：「官方 AXGroup、我方 null」。recheck7 曾以
「时段性环境态」维持——本批证伪该判定，坐实为**双确定性根因**：

### 2.1 根因一：句柄注册表 1000 上限门（主根因，[E] 决定性复现）

- 我方旧代码：`if ((int32_t)g_axh.size() >= g_axhCap) return null`（g_axhCap=1000，
  elements 域换逐段预算时该门为 elementAtPoint 最后残留）。
- 官方 StoreToken@0x38608 [S]：mutex(0xb80)→CFRetain→u64 计数器(0xbb000+0xe90)无限自增，
  **无任何界检查**；"axh-10000 无效"早期 [E] 系 10000 号未发放（发放约 1xxx），非上限。
- [E] 复现（Finder 650，每拍 els=278）：
  - 官方/旧我方 round1-3（cum 278/556/834）：双侧 eap(400,300)=AXGroup@69852 同值；
  - **round4（cum=1112）起：官方 AXGroup@69852，旧我方 null**；round5（cum=1390）官方照常
    AXGroup——缺口随注册数过 1000 确定性出现，与时段无关。
- 修复：删除该门（hunk6；g_axhCap 定义转 maybe_unused 勘误锚，hunk7d）。
- [E] 修复后：交替 8 次 captureApp 双侧累计注册 ~2224，eap(400,300) 双侧 AXGroup@69852、
  eap(700,400) 双侧 AXCell@8786 同值（§6）。

### 2.2 根因二：0.3f 实数超时（次根因，[S] 逐位）

官方 elementAtPoint 0xd848-0xd850：`mov w8,#0x999a;movk #0x3e99,lsl#16;fmov s0,w8`——
float 0.3f 位模式经 S 寄存器（d0 高 32 位清零）→ CFTimeInterval(double) 实收非规格化
0x000000003E99999A≈6.9e-39。我方旧代码传实数 0.3f（→double 0.3）。慢速 hit-test
（Electron 巨树冷启动）在实数 0.3s 下超时 null、官方 denormal 不超时——第二分叉源。
修复：逐位复刻（hunk5，与树路径 0x2e928 同款先例）。
官方 fmov s0,w8 **五站点**全景（本批定谳）：0x2e928（已复刻）/0x9dc4 ListWindows（本批）/
0xd848 ElementAtPoint（本批）/0xdfd8 PolicyIdentityAtPoint（本批）/
0xea50 ClickElementAtPoint（写路径，移交 §5.2）。

### 2.3 触发B 双打点（大格式串打点还原度收口）

任务书「窗口验证大格式串」本体已于 capture_details 域逐字复刻（格式串 0xb5978、
LogEmptyCaptureDiagnostics@0x32910、触发A/触发B）。本批补齐其**打点次数**：
官方触发B 两连调——0x2f5ac（out=&snapshot+0xf0 诊断串）+0x2f604（out=nullptr 仅日志；
两调间 els 向量 begin==end 复检 0x2f5b0 无变更恒真）。旧实现单调。
[E]（BetterDisplay 818，触发B 活靶）：双侧 stderr 各出**两行**逐字节相同诊断
（`ax-window-empty-tree pid=818 … windows_count=1 ax_window_ids=1005 children_error=-25212
children_count=-1`；官方 NSLog 带时间戳前缀=批次3 先例传输层差）；sync 双侧 els=0/
epoch=1/diag=yes/12s 燃尽同形态（12020ms vs 12012ms），async 二拍 warm 双侧 els=14 同值。

### 2.4 captureAppAsync 参数面（官方 0xb79c-0xbca8 全量）

- info[0] 必须 number，否则 lambda（0x3bc78：create_promise+resolve null）早退；
- **info[1]=bundle 串位**（0xb968-0xbba8）：present 且非 undefined/null→必须 IsString（非串
  →resolve null **非 TypeError**）；Utf8Value→worker。旧实现误把 info[1] 当 windowId
  （sync 面才是）——`captureAppAsync(pid,123)` 旧我方误带 wid=123 采集、官方 resolve null；
- info[2]=windowId（0xb9b8-0xbca8）：必须 number+有限+>0（b.ls 拒 0/负）+整数（frintm==d）
  +≤4294967295.9375（0x41EFFFFFFFFE00000 位型）→fcvtzu；任一不过 resolve null；
- sync captureApp wid 参数域同步收紧（整数+同上限；旧 d<2^32 截断接受 (4294967040,2^32)
  非整数与官方 wid=0 分叉）。

[E] 参数面 9 例+垃圾面 8 例双 addon 全同（pid_only/bundle_ok→snap:278；bundle_bad/
num_arg1/wid0/widNaN/widStr/neg_wid/frac_wid→null；null/undefined bundle→snap）。

### 2.5 bundle 身份门（LivePidMatchesExpectedBundle 接线）

官方两路径同门（[S] 正常 0x2f628-0x2f64c cbz→0x2f6b0 *out=null；cg-only 0x2f248-0x2f26c
tbz→0x2f2a8）：expectedBundle 非空且活进程 bundle 不符→整体 null（epoch 不提交）。
sync CaptureApp 恒传空串（0xb4c4 SSO 零初始化无解析）→sync 面无门。[E]：
`captureAppAsync(650,"com.apple.finder")` 双侧 snap:278；`"wrong.bundle"` 双侧 null。

### 2.6 phase/op 写点序与准入/超期（worker 族行为差补齐）

- phase=0xd final_identity_check+op=3（0x2f618-0x2f624，**仅正常路径**——cg-only 无写点；
  旧实现无条件写在函数尾）→phase=0xe app_snapshot+op=0x1f（0x2f654-0x2f664，CollectAppSnapshot
  前）→Commit（0x2f298 触发A/0x2f694 正常）→phase=0xf native_complete（0x2f6a0 仅正常路径）；
- 在途准入门（0xba04-0xba48）：全局 u64 原子计数（0xbb000+0xe60）>15 即早退（lambda
  resolve null）；CAS 自增；worker D1（0xca44）原子减一。本重建同步链在途恒 ≤1（无行为面），
  按官方形态承载；
- OnOK 超期丢弃（0x3cbec-0x3cc4c）：快照非空且 now()>=deadline→DiscardCaptureEpoch(pid,
  epoch)+resolve null（sync 面无此门直发）；
- sync 自动确认（0xb510-0xb518）：序列化成功即 MarkCaptureEpochDelivered(pid, epoch)——
  [E] 双侧 captureApp 后 ackCaptureEpoch=true 同值。

## 3. 读域辅助族与角色串

### 3.1 FillAppInfo@0x295d0（消费点 ApplicationInfo 0x827c / PolicyIdentityAtPoint 0xe080）

- active=**LiveFrontmostPid()==pid**（0x29a28-0x29a38 cset eq）——非 NSRunningApplication.active；
- bundle/name **nil→napi null**（0x2967c/0x29714 cbz→get_null）——旧空串近似勘误。
- applicationInfo/policyIdentityAtPoint 两消费面切换（hunk3/4）。[E] 双侧
  `{"pid":650,"bundle_id":"com.apple.finder","name":"访达","active":false}` 同值
  （frontmost=ZCode 时同刻交替 3 轮 active 面双侧 0 差）。

### 3.2 listApplications active

官方 0x7004 循环前 LiveFrontmostPid() 单次求值，逐项 active=(item.pid==frontPid)
（0x74d8/0x7b74 两路径 cset eq）——旧 app.active。[E] anyActive 计数+pid 双侧同值。

### 3.3 policyIdentityAtPoint@0xdba4 全量重写

官方序（[S]）：number 门→**finite 门**（0xe088-0xe0a4，串 "policyIdentityAtPoint
coordinates must be finite" 0xe090 逐字；[E] 官方 (NaN,400) TypeError——旧实现误返
{pid} 载荷）→门控换 **AXIsProcessTrustedWithOptions({prompt:false})**（0xdf64-0xdfb8；
旧 CGPreflightScreenCaptureAccess 屏录门为无二进制依据近似）→systemWide+denormal 超时
（0xdfcc-0xdfe8）→hit→GetPid 失败/pid<=0→null（0xe024-0xe040）→NSRunningApplication
miss→null（0xe044-0xe05c→0xe16c）→**FillAppInfo 载荷**（{pid,bundle_id,name,active}——
旧实现仅 {pid}）。[E] 全坐标+垃圾面双 addon 逐字节同（§6）。

### 3.4 角色串指纹定谳

| 串 | 官方用点 | 裁定 |
| --- | --- | --- |
| AXApplication | CFSTR@0xb5618 唯一引用=RunAccessibilityProbe@0x27a28 内 0x27cec（AXRole==AXApplication 应用元素角色判定，0.75 超时位点 0x27c90 同函数） | 用点定位交付；probeAccessibility 深度机（候选迭代+缓存）双侧 [E] 输出一致（true/{ok,axError:null}），残余差异不可观测→登记不扩权（§5.2） |
| AXFrontmost | CFSTR@0xb5b18 三引用全在 TerminateApplicationVerified@0x12ae4（0x134b0/0x1350c/0x135d8，ReadBoolAttrTri 属性实参） | 他域移交（§5.2） |
| AXButton | 原始 cstring@0xaa4d4 **零代码引用**（adrp+add 全扫描+otool literal pool 注释双证；无 CFSTR 对象） | 官方死常量，不追 |
| Dock/Window Server | CFSTR@0xb6158/0xb6178 唯一引用=CopyInteractiveWindowsAtPoint@0x77780（0x77b68/0x77b80，layer≥20 系统 chrome 剔除） | 已实现（AxCopyInteractiveWindowsAtPoint 同构复刻，PiP 域）——本域核实结案 |

## 4. listWindows 活读链全量重写（本批最大发现+修复）

**发现**：probe-matrix-v2 恒测 `listWindows("x")`（pid 0 形态）——**活读链从未对照**。
本批首次活靶交替对照（ZCode 69852/Finder 650）坐实旧模型（0.6.5 世代「AX 聚焦窗伪条目
window_id:null+text_preview+OptionAll|ExcludeDesktop CG 全列」）与 3.18.2 官方模型整体分叉
（旧态 8 条 vs 官方 5 条、伪条目键集/焦点/预览全异）。官方 ListWindows@0x9c54-0xafc8
（~5.1KB）全模型反汇编还原：

### 4.1 前置段+CG 候选向量

- trust 门（0x9d9c，AXIsProcessTrustedWithOptions({prompt:false})，不信任→整体 null——
  旧无门恒返数组）；CreateApplication+denormal 超时（0x9dc4）；
  WarmAccessibilityTree(app,pid,INT64_MAX)（0x9de0）首拍→WaitForChildrenStableUntil
  (app 元素, now+1.5s)（0x9dec-0x9e00，0x59682F00ns）；
- **CopyCGWindowsForPid@0x2c5cc 候选向量**（新 helper AxCopyCGWindowsForPid）：
  CGWindowListCopyWindowInfo(**0**, kCGNullWindowID)（0x2c604——无 OptionAll/
  ExcludeDesktop 位）；逐 dict 硬门（[S] 逐条）：dict 类型→OwnerPID CFNumber==pid
  （0x2c71c）→**kCGWindowLayer==0**（0x2c728-0x2c768：layer 键@0x2c644，值非 0 即弃——
  [E] cgdump 定谳：Finder 桌面窗 layer=-2147483603、ZCode 悬浮提示 584 layer=3/599
  layer=103 由此排除，官方收录窗全 layer=0）→kCGWindowNumber CFNumber id>=1（0x2c7b0）→
  bounds CGRectMake 成功→宽>=0、高>=0、**宽×高>=4.0**（0x2c820-0x2c838，d10=4.0@0x2c690）→
  **kCGWindowName**（0x2c670 键）CFString→CFStringToStd（0x2c878；缺省空串——屏录未授权
  恒缺，非 OwnerName）→IsOnscreen CFBoolean 字节（0x2c91c）。候选结构 0x50B
  （+0x00 id/+0x08 bounds/+0x28 name/+0x40 onscreen）。

### 4.2 AXWindows 逐项展开（0x9f18-0xaa34）

AXWindows 读+类型门（失败/空/非数组→跳过直入 CG 段）；逐 AX 窗条目（键序）：
index/title=CopyStringAttr(AXTitle)（成功→String 含空串；失败→Null，0xa0b4/0xa0fc）/
subrole=CopyStringAttr(AXSubrole)（成功**且非空**才发键，0xa1bc-0xa1dc）/
text_preview（§4.3）/bounds=CopyPoint+CopySize→BoundsArray（官方 0x2d97c 逐分量
fcvtzs 取整）/window_id=_AXUIElementGetWindow（err==0 且 id!=0→Number 否则 Null，
0xa644-0xa6f8）/main=CopyBoolAttr(AXMain,false)（0xa744）/**focused=CopyFocusedWindowId
packed 门**（0xa7b4-0xa7e4：成功位 bit32 置位且条目 wid!=0→focused=(wid==packed 低 32 位)；
失败或 wid==0→回落 CopyBoolAttr(AXFocused,false)——[E] ZCode 窗 AXFocused 属性读失败
双侧同败，官方 id 比较路径出 true、旧我方属性路径出 false 的分叉根因）/onscreen
（0xa84c-0xa888：wid==0→true；否则候选向量线性扫（步长 0x50）命中→候选字节，无→false）。
seen 登记（0xa95c：GetWindow 失败不登记）。

### 4.3 text_preview=CollectWindowTextPreview@0x2de78（新复刻件）

- 入口四门 [S]：收集串数>7 停（0x2deb0 cmp #0x7 b.ls=count≤7 继续）/depth>30 停
  （0x2dedc）/budget<1 停（0x2dee8）/now>=deadline 停（0x2df00）；调用点 budget=400
  （0xa268）、deadline=now+5s（0x27c 0x4C40B400ns）、depth=0；
- 递归子树收集：AXChildren 读（错/空即返）→逐 child（类型门）→**budget 按 child 递减**
  （0x2dfe8-0x2dff0）→**首非空链**（0x2e008-0x2e170 控制流汇合实证）：AXTitle 读成功且
  非空→仅收 title（push 两路均汇递归 Setup，跳过 value/desc 块）；否则 AXValue
  （CopyAttributeValue+CoerceAxValueToString 0x2e084）成功且非空→仅收 value；否则
  AXDescription（0x2e0dc）成功且非空→收 desc→递归 child（0x2e184，depth+1）；
- 拼装（0xa2a0-0xa520）：词元 " " 连接（0xa2cc）；码点计数达 50（0x32，续字节不计
  0xa34c）截断并直附 "…"（0xa444，**无前导空格**——旧 " …" 形态勘误）；空串省键（0xa4f8）；
- **preview 门（0xa244-0xa258）**：subrole 串非空→跳过 preview 直入 bounds（cbnz x8→
  0xa570）——AXStandardWindow 窗口（Finder 主窗/ZCode 窗）官方恒无 preview、无 subrole
  的桌面窗恒有的根因（[E] 双靶 4 轮交替实证）。

### 4.4 CG-only 合并段（0xaa60-0xaf0c）

seen 内 id 跳过（0xaa78-0xaa88）；条目=index/title（候选 name 空串→Null，0xabe0）/
bounds（取整）/window_id（恒有 Number）/main=false（0xad80 mov w1,#0）/focused=false
（0xadf0）/onscreen=候选字节。

### 4.5 [E] 活靶交替对照（同进程 4 轮 O-R-O-R，键序+全值）

| 靶 | 旧实现 | 本批后 |
| --- | --- | --- |
| ZCode 69852 | 稳定差 4/4 轮（8 条 vs 5 条；伪条目/CG 名/键集/焦点 4 类差） | **stableDiff=0**（5/5 条逐字节同：AX 583{title=ZCode,sub=AXStandardWindow,main=true,focused=true,无 preview}+CG 582/580/579/581） |
| Finder 650 | 稳定差 4/4 轮（8 条 vs 7 条；同上+桌面窗预览内容差） | **stableDiff=0**（7/7 条逐字节同：AX 286+桌面窗{wid=null,preview="桌面 Macintosh HD Navicat Premium.app 文稿 PDF文稿 演示文稿 …"}+CG 21/20/19/18/25） |

桌面窗 preview 双侧逐字节同（含 50 码点截断+"…"形态）为首非空链+拼装逐字复刻的
决定性样本（旧模型出 "桌面 Macintosh HD Macintosh HD …" 重复串）。

## 5. 死码与他域移交

### 5.1 官方死码（不追）
- AXButton 原始 cstring@0xaa4d4：零代码引用（无 CFSTR 对象、adrp+add 全扫描无命中、
  otool literal pool 无注释）——相邻 "OKButton"（0xaa4dd，CollectElementSnapshot
  AXIdentifier==OKButton 判定 0x35068 在用）独立存活。

### 5.2 他域移交登记
| 符号/串 | 官方消费点 | 移交域 |
| --- | --- | --- |
| ReadBoolAttrTri@0x42eac / ReadFrontmostPid@0x42d54 / ReadAxFocusedApplicationPid@0x42df4 / AXFrontmost CFSTR | TerminateApplicationVerified@0x12ae4（0x13484-0x135d4） | 验证终止域（写路径） |
| FrontmostPid@0x5aee4（autoreleasePool+NSWorkspace，nil→0） | BeginFocusLockedDetailed@0x5a290 / EndFocusLocked@0x5aa58（0x5a7c8/0x5ad1c） | A6 合成焦点 |
| RunAccessibilityProbe@0x27a28 + AXApplication CFSTR + 0.75 超时位点 0x27c90 | ProbeAccessibility@0x5b04/ProbeAccessibilityStatus@0x5c78（候选迭代+0xbc000 缓存） | probeAccessibility 深度机（本域已核 [E] 双侧输出一致，登记不扩权） |
| 0xea50 denormal 站点 | ClickElementAtPoint@0xe288 hit-test 前置 | A1/写路径（本域禁写未复刻） |

## 6. 双 addon 行为对照总表（本 ask 全部实跑）

| 对照面 | 方法 | 结果 |
| --- | --- | --- |
| listWindows 活读链 | 同进程交替 4 轮×2 靶（ZCode 69852/Finder 650），键序+全值 | **stableDiff=0**（§4.5） |
| 全参数面套件 | 独立进程同输入（captureApp sync 形态/epoch ack/async 9 例/eap 5 坐标/pip/probe 族/listApplications/applicationInfo/readElement 回归/listWindows） | **逐字节 IDENTICAL** |
| 易变面（active/pip async/bundle 门） | 同进程交替 3×3 组 | **totalDiffs=0** |
| eap cap 回归 | 双侧累计注册 ~2224 后 eap(400,300)/(700,400) | 双侧 AXGroup@69852/AXCell@8786 同值（修复前 null，§2.1） |
| 垃圾参 | 16 形态（缺参/串/负/死 pid/NaN/Inf/非串 bundle/wid 0/负/分数/上限值） | **逐字节 IDENTICAL**（含 4294967295→snap、6356.5→null 边界） |
| 触发B 双打点 | BetterDisplay 818（els=0 病理）sync+async | 双 stderr 各两行逐字节同；sync 12s 燃尽同形态（12020/12012ms）；async warm 二拍 els=14 同值 |
| 构建 | 沙箱 fresh 副本→16 锚→生成→node-gyp make | 136 exports/136 implemented/0 placeholder；828,888B；0 error；无新增告警 |
| 二次应用 | /tmp/batch10-a5-verify fresh 副本 | 逐字节一致；最新 repo 态 16/16 锚全中 |

## 7. 限制与未验证项（如实）

1. **OnOK 超期丢弃的病理 async 触发未取得**：BetterDisplay 818 async 二拍走 warm 快路径
   （els=14、23ms/15ms）未燃尽 12s；丢弃分支以 [S]（0x3cbec-0x3cc4c）为据+[E] 编译承载。
   sync 燃尽型双侧同形态已证（§2.3）。
2. **准入计数 >15 早退不可达**：本重建同步链在途恒 ≤1；>15 分支以 [S]（0xba04-0xba48）
   形态承载，无运行时观察点。
3. **CollectWindowTextPreview budget 按 child 递减的 400 燃尽**：Finder/ZCode 树预算充裕
   未触及；边界以 [S]（0x2dfe8）为据。
4. **probeAccessibility 深度机未复刻**（RunAccessibilityProbe 候选迭代+缓存）：当前 [E]
   双侧输出一致（trusted 环境 true/{ok,axError:null}）；未信任/角色失败分支不可本机观测，
   登记 §5.2。
5. **官方 NSLog vs 我方 fprintf(stderr)**：内容逐字节同，传输层差（时间戳前缀）=批次3 先例。
6. **clickElementAtPoint 0xea50 denormal 站点未复刻**：写路径域，本域安全铁律禁写探针；
   站点地址已登记移交。
7. **工具缺口登记**：probe-matrix-v2 的 listWindows 探针恒用 `("x")`（pid 0）——活读链
   盲区是本批分叉长期未察的根因；建议 matrix 补真实 pid 用例（非本域交付物）。
