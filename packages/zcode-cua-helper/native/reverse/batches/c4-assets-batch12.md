# C4 残余资产域收口（批次 12，2026-11-21）——c4-assets-batch12.py

执行：C4 残余资产域专员（字符串/常量/元数据节区差；不含符号名——C1 域）。
补丁：`batches/c4-assets-batch12.py`（36 词边界改名 + 38 锚编辑组，rename 先行→锚文本为改名后形态；
重复应用退出 3、已应用 `--check` 退出 0、锚失败整体退出 2 不落盘、fresh 重放逐字节一致——均演练）。
官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928B 只读）。沙箱 `/tmp/batch12-c4`（node 24.14.0 + 仓 node-gyp）。
**并行批基线漂移**：会话中 C1SYM12（内部符号官方名化）与 c3-sckstream 批合入 repo 生成器——本补丁
已 rebase 至最新 repo 基线（md5 a0f9b5f5…，`--check` 全锚命中）；c3 批占用的 ivar 名
`_pendingPresentationIsHide`（官方 +0xd0 槽）已让位（见 §三.P9 勘误）。
标注：[S]=官方二进制反汇编/节区字节直读（地址=arm64 vaddr）；[E]=双 addon 探针实测；[I]=证据族推断。

## 一、114 串逐串定位与分类（核心资产 batch12-remaining-strings.txt）

定位方法：atoms 多节区（__cstring/__objc_methname/__objc_methtype/__objc_classname）NUL 切分定位地址 →
adrp+add/adrp+ldr 全量 xref 重建（149,983 指令）→ 8 字节指针/4 字节 rel32 数据引用扫描（含 selref 间接）。
零引用判定 = adrp 页内全部 add/ldr 立即数 + 全节区指针/rel32 + ldr/ldur 变体穷举。

**分类结果：本批落位 58 / 并行批已收敛 9 / 移交+登记 47**（67/114 收敛后）。47 项明细：

| 类别 | 计数 | 串 | 依据 |
| --- | ---: | --- | --- |
| 编译形态（常量池布局/多 TU 副本） | 2 | `:7.=1(%"`、`@333333` | __TEXT __const double 池 ASCII 伪影：`:7.=1(%"`@0xa4e96 属 0xa4e90 附近字节表（AxOutcome/SyntheticFocusGuard ctor 消费域）；`@333333`@0xa514f=10.0 尾+0.075 首跨界、@0xa5177=2.0 尾+0.3 首跨界——相邻槽布局产物，多 TU 常量池分裂（`?333333`=0.3 副本已随并行批收敛）。单 TU 不可复现同布局，登记不追 |
| 官方死串（零引用） | 1 | `AXButton` | 全引用扫描零命中（a5-ax-batch10 §5.1 终判复核维持；无 CFSTR 对象） |
| C1 改名将自然收敛 | 2 | `ZCodeCuaPasteDataProvider`、`ZCodeOneShotStreamOutput` | 我方类名 Drora 前缀（C1SYM 域进行中）；除类名外两类属性/ivar/方法面零差（objcdump 全比对） |
| probeAccessibility 深探测（A5 移交维持） | 2 | `AXApplication`、`com.apple.finder` | RunAccessibilityProbe@0x27a28（NSWorkspace runningApplications 枚举+bundle/AX 角色判定）← ProbeAccessibility@0x5b04/ProbeAccessibilityStatus@0x5c78；我方为 AXIsProcessTrusted 桩（[E] 探针面双侧输出一致，a5 已登记不扩权） |
| A2/A6 面板显示链（等价承载维持） | 17 | `NSScreenNumber`、`backingScaleFactor`、`deviceDescription`、`unsignedIntValue`、`invalidateShadow`、`frameRectForContentRect:`、`setAutoresizingMask:`、`setContentAspectRatio:`、`setCornerCurve:`、`setFrame:display:animate:`、`setImageAlignment:`、`setIncludeChildWindows:`、`setMovableByWindowBackground:`、`setPreservesAspectRatio:`、`setScalesToFit:`、`setShouldBeOpaque:`、`colorWithWhite:alpha:` | 官方 PiP 面板 NSPanel/NSImageView 构建链+显示链（deviceDescription[NSScreenNumber]→unsignedIntValue 取屏号/像素密度族=A2/A6 已裁等价承载；ZcPipImageView NSImageView 布局族+CloseButtonView 层背景=B2 边界登记保留域）。B2 §四边界表维持 |
| 5i 窗口分类（简承载裁定维持） | 3 | `Window Server`、`certificate leaf[subject.CN] = "zcode-cua-helper-dev"`、`dev.zcode.cua-helper.dev` | 官方 CopyInteractiveWindowsAtPoint 层≥20 Dock/WindowServer 弃窗门 + IsCuaHelperGhostOverlay 全链（bundle 双名 caseInsensitiveCompare+8 槽缓存+SecCode 双路径校验）——我方活动路径为简化 PipIsOwnOverlayWindow（全量官方形以 maybe_unused 权威静态件在位、链接期剥离）；[E] 探针 0 差异下不动，5i 域裁定维持 |
| elements 域指纹 | 1 | `OKButton` | CollectElementSnapshot@0x35068 AXIdentifier=="OKButton" 判定（sp+0x174 快照字段）；快照面无此字段——ax-batch-read 域登记 |
| a1 输入域等价/裁禁 | 7 | `worker_error`、`worker_queue_failed`、`BackgroundInputWorker`、`begin_rejected`、`post_dispatch_invariant_changed`、`event_source_unavailable`、`event_allocation_failed` | worker_error=官方 OnError@0x48100 resolve {error:"worker_error"}+Queue* 族 napi_queue_async_work 失败路径（0x451e8/0x24144）——a1 已裁 InputWorker 异名等价（OnError reject 形，[E] 面对齐）；BackgroundInputWorker=AsyncWorker 资源名+四 reason 串=Execute 注入写路径=B1 §六.1 裁禁移交（A1×ghost）维持 |
| A2/A4 移交（真缺失 ivar 族） | 10 | `_appKitPumpLease`、`_dragScreenSnapshotBounds`、`_dragScreenSnapshotCount`、`_dragScreenSnapshotValid`、`_lastValidFrameTimeNs`、`_legacyCaptureInFlight`、`_legacyCaptureStartedNs`、`_observingScreenParameters`、`_sampleQueue`、`_visibilityEpoch` | 官方 ZcPipController ivar（dragScreenSnapshot 族=遮蔽探测子系统 B1 #12 已移交 A4；legacyCapture 族=A2 legacy 截帧诊断；其余=A2 帧流健康度簿记）——无本仓承载逻辑可挂，按域移交登记（其余 7 枚同名族 ivar 已由并行批收敛） |
| 本仓行为保留分歧 | 1 | `T@"NSString",C,V_groupKey` | 属性已按官方形声明但保留 @dynamic+手写访问子（getter nil→@"" 为本仓 [E] 观察行为；@synthesize 化将改 nil 语义）——登记有意分歧 |
| 诊断观察者链（等价承载） | 1 | `removeObserver:name:object:` | 官方 CaptureAppDiagnostic/Begin/EndCaptureDiagnostic@0xc044/0x3bfc4/0x3c684 NSNotification 观察者族；本仓诊断面无通知观察者（等价承载），登记 |

**本批落位 58 串的机制**（全部 [S] 依据，实现在补丁 E1-E13 组）：
- 属性编码 20 串（T@...V_ 族）+ methtype 4 串（@"NSImageView"/@"SCWindow"/@"SCContentFilter"/@"SCStreamConfiguration"）
  ← E4：官方 24 属性原子/具体类型形声明；平凡访问子 12 组改 @synthesize（V_ivar 编码；标量 assign 合成
  访问子纯存取，行为与旧手写全同）；completionBadge 属性退役（官方无；直存 ivar retain 同形）；
  token 补 nonatomic（TQ,N,V_token）；ivar 类型对齐（imageView→NSImageView*、verified 三元组→SC**）。
- ivar 名 12 串 + 类型串 3 串（^{__CFRunLoop=}、{array<CGRect, 32UL>…}、{atomic<bool>…}）
  ← E2/E3+RENAMES：官方名改名（_pendingFrameMutex/_pendingFrameImage/_pendingFrameEpoch/
  _framePresentationScheduled/_pendingInteractionDelta{X,Y}/_pendingInteractionEnqueuedAtNs/
  _sourceRect{UseGlobal,BlindFlips,FlipAllowedAtNs}/_verifiedTimer）+ 类型对齐（atomic<bool>×2、
  std::array<CGRect,32>、CFRunLoopRef runloop 存取形态对齐 0x7c4a4 域）+ _interaction* 家族同族收尾 24 名。
- 断言机制 5 串（pip_window.mm/handleFailureInFunction:file:lineNumber:description:/currentHandler/
  stringWithUTF8String:/bool PipStartResolvedVerifiedWindow(…) 0xaee62）
  ← E12a/E13：copyInitialHitSurface 与 VerifiedPipStartWorker::OnOK 两站 NSAssertionHandler 逐指令还原
  （file=CFSTR("pip_window.mm") 0xb5cb8、line 4309/5725、desc 0xb5eb8/0xb6238 逐字）；官方全 41 断言站
  的其余 39 站维持 PipLog 软断言承载（node 宿主 raise 面防御，域裁定——仅两站零风险站点先行）。
- performAction 1 串（AXFrontmost）← E8：appFrontmostBefore/AfterSet/AfterPress 三读改
  ReadBoolAttrTri(AXUIElementCreateApplication(pid), CFSTR("AXFrontmost")) 三态（0x134b0/0x1350c/0x135d8；
  旧 NSWorkspace pid 比较近似勘正）。
- clickElementAtPoint 2 串（no_system_wide/wrong_owner）← E9：SystemWide null 门（0xea44-0xea4c）+
  arg5 pid 守卫（0xead4-0xeb2c，探针面无 arg5 不可达 [I]）。
- LogEmptyCaptureDiagnostics 3 串（格式串 0xaa2e7+NSLog 格式 0xaa40e+stringWithFormat:）← E10：
  [NSString stringWithFormat:]（0x32b4c）官方格式串组串+NSLog 面（文本与旧拼接全同）。
- SCK 块签名 1 串（v24@?0@"SCShareableContent"8@"NSError"16）← E6：stub 与块字面量具体类型化
  （clang 块描述符签名发射；0xb45d8/0xb5498 描述符族）。
- CG dlsym 软链 2 串（CGPreflightScreenCaptureAccess/CGRequestScreenCaptureAccess）← E7：
  dlsym(RTLD_DEFAULT) 静态 fnptr+once_flag（官方 0x18c04-0x18c38/0x18d38-0x18d6c 形；同时消掉我方
  双 U 符号差——官方无此二 U）。
- 三方法签名 3 串（^{__CGEvent=}28@0:8I16^{__CGEvent=}20、q32@0:8{CGPoint=dd}16、{PipInitialHitSurface=BB}16@0:8）
  ← E5/E12：handleInteractionEventType: 形参 int→uint32_t（I16）；prepareSyntheticPointerDownAtPoint:
  void→int64_t 返回（q；门族→0/尾返回令牌）；copyInitialHitSurface id→PipInitialHitSurface{BOOL,BOOL}
  结构体返回（tag 命名 struct 保证编码含名；失败 {0,0}/成功 {1,front==panel}，消费面 pipVerifyInitialHitSurface
  16 位非零判等价改造）。methlist type 槽 0x98a04/0x98a64/0x98ad0 三串逐字对齐。
- GhostMotionSelftest 5 串（glideShort/glideLong/Natural/Scale/Elapsed/Settle）← E11：官方 $_0 前缀
  lambda 组键形（0x6bdcc/0x6bde4 前缀字面量+运行期拼接）；输出键 [E] 不变（后缀原子与官方死存原子互补）。
- mod_init_func 节区（非串）← E1（见 §二）。

## 二、mod_init_func 24B 定谳

官方 4 初始化器 = `__GLOBAL__sub_I_ax_macos.mm`(0x522c8)/`_background_input_macos.mm`(0x5ccfc)/
`_ghost_cursor.mm`(0x70b9c)/`_pip_window.mm`(0x92954)——**各 TU 一枚**（任务书「5 源文件」实核为 4 个
有文件级静态初始化的 TU）。我方单生成器单 .mm 单 TU 一枚（8B）。
**拆分评估**：真拆=生成器分段 emit 4 .mm+binding.gyp 多源（跨 TU 可见性/静态共享全重构）且超出
「repo 仅写交付物两文件」边界——**登记构建结构差**。承载：`__attribute__((used, constructor))` 3 枚
volatile 标记空初始化器（B2 intobj 手工补发射同款工程形态）。**工程勘误**（实测教训）：
section 属性手放指针变量方案（`__attribute__((section("__DATA_CONST,__mod_init_func"))) static void(*const…)`）
会引发 dyld 初始化序破坏（ghostState 首调用 g_ghostGroups map 未构造段错误 [E] 复现于 lldb）——
constructor 属性 clang 原生入节形态无此问题，产物 32B=官方逐字节节区收敛。

## 三、节区收敛（任务 3 验收数字）

| 节区 | 官方 | 并行批基线 | +c4 补丁 | gap 收敛 |
| --- | ---: | ---: | ---: | --- |
| __TEXT __cstring | 23,390 | 21,596 | 21,879 | +1,794 → **+1,511** |
| __DATA_CONST __cfstring | 3,232 | 1,920 | 2,112 | +1,312 → **+1,120** |
| __DATA_CONST __const | 4,880 | 3,584 | 3,584 | +1,296 → +1,296（不动：残余=SCK 块描述符结构体族/静态表——c3-sckstream 域在途；本批签名串落 __cstring） |
| __DATA __objc_const | 7,040 | 6,632 | 6,840 | +408 → **+200** |
| __DATA_CONST __mod_init_func | 32 | 8 | 32 | +24 → **+0（逐字节收敛）** |
| __TEXT __objc_methname | 13,580 | 14,633 | 15,033 | 我方超（本仓 ours-only 选择子/属性编码面；C1 域） |

cfstring/__const/objc_const 残余定性：cfstring +1,120 = A2 面板构建链选择器族的 CFSTR 面+诊断观察者链
+probeAccessibility 深探测（移交域）；__const +1,296 = SCK 块描述符结构体/静态表（c3 域在途+多 TU 形态）；
objc_const +200 = 移交 ivar 族 10 枚的 ivar_t 元数据+groupKey 属性表+他域残项。

## 四、构建与探针（沙箱 /tmp/batch12-c4，repo 最新基线 md5 a0f9b5f5 + 本补丁）

| 步骤 | 结果 |
| --- | --- |
| 锚检（对 repo 生成器） | `--check` 38 组全锚 + 36 改名全计数命中（并行批 rebase 后） |
| 生成/编译 | 136 exports / 136 implemented / 0 placeholders；0 error；**15 warning=基线全量同集零新增**（曾出 2 sign-compare+3 未用变量，均随转型/接线修正消除） |
| 导出面 | node require 双 addon 键集 **136/136 逐键一致** |
| probe-matrix-v2（Finder 650 活靶） | **628 叶 0 novel / 0 missing**；reb 双跑自稳（叶集逐字同） |
| probe-matrix v1 | 248 叶 2 novel=cursorPoint+screenCaptureProbeWindows 两族——**official 自跑双次同叶漂移**（窗口 id 1446→1447 时变/光标位），纯环境噪声 → **净新增差异 0** |
| ghostState 段错误回归 | section 属性方案段错误 [E] 复现+constructor 方案修复验证（§二）；终版 ghostState/ghostMotionSelftest/三自检全通过 |
| 幂等 | 重复应用退出 3；已应用 `--check` 退出 0；fresh 副本重放 **逐字节一致**；锚破坏退出 2 不落盘 |
| 产物 | 870,344B（并行批基线 869,208B，+1,136B=属性表/断言/软链/初始化器） |

## 五、与他域边界（不扩权）

- `_pendingPresentationIsHide`：并行 c3 批已按官方 +0xd0 槽语义落位该 ivar 名——本批原改名计划
  （_hideRequested→该名）让位避撞；_hideRequested（+0xb50 域）与官方 _groupHidden {atomic<bool>} 的
  名/类型对齐留 A2 复核（双字节门同址 [E] 结构，涉 isGroupHiddenFlag/setGroupHidden: 两消费点）。
- VerifiedPipStartWorker::OnOK 断言仅落机制两站；其余 39 断言站 PipLog 软断言=node 宿主防御
  （raise 面 = 官方 NSInternalInconsistencyException 形态，宿主差异登记）。
- performAction AXFrontmost 三读在本仓结构内围绕守卫构造（本仓 press 先于守卫构造=既有登记序差），
  afterPress 与官方 post-press 位点同宿主时序 [I]。

## 六、安全声明

全程未真实注入（clickElementAtPoint 新门均为早退路径，探针面不可达；performAction/AXPress 探针
仅退化元素路径）、未触碰剪贴板、未真实画窗（pip 族仅状态/只读面）；repo 仅写交付物两文件
（batches/c4-assets-batch12.py + 本 .md），repo 生成器未触碰（主会话以 `--check` 验收后自行应用）。
