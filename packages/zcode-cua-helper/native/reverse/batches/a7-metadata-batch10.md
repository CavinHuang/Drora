# A7 元数据/协议面（批次 batch10 · 2026-11-21）——对照清单

官方=`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928B，3.19.1 发行物，与 3.18.2 零差分）；
自建=演练产物 `/tmp/batch10-a7/packages/zcode-cua-helper/native/reverse/build/Release/ax_native_mac_rebuilt.node`
（787,464B；沙箱基线未打补丁重建 786,264B + 本批 4 锚补丁）；
补丁脚本=`batches/a7-metadata-batch10.py`（4 锚，对 15,215 行基线全命中，`--check` 防再犯门三态：
已应用 OK / 未应用提示 / 区段漂移 FAIL；二次应用逐字节一致已验）。
取证手段=otool -oV/l、nm -n/-p、自研 Mach-O 解析器（protolist→protocol_t→小方法列表
（name 经 selref 槽间接）→`__OBJC_$_PROTOCOL_METHOD_TYPES_*` 指针数组三层手工解析）、
SDK 头逐条核对、双 addon 垃圾参探针。证据等级 [S]=二进制逐字；[E]=实测；
[I]=证据族推断。**纯元数据域：无注入、无截屏、官方目录只读、剪贴板零触碰、
演练仅 /tmp/batch10-a7 独占副本、真生成器未动（仅交付补丁脚本）。**

## 一、官方协议面全量取证（本域输入）

官方 `__objc_protolist`（`__DATA_CONST`，0xb62a8，5×8B）[S]：

| # | 协议 | protocol_t | refs | inst | opt_inst | 消费类（baseProtocols） |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | NSObject | 0xbb980 | — | 18（isEqual:/class/…/description） | 1（debugDescription） | 全部协议的 ref 根 |
| 1 | SCStreamOutput | 0xbb9e0 | NSObject | 0 | **1** | ZCodeOneShotStreamOutput（0xb8c68，序[0]） |
| 2 | SCStreamDelegate | 0xbba40 | NSObject | 0 | **5** | ZCodeOneShotStreamOutput（0xb8c68，序[1]） |
| 3 | NSPasteboardItemDataProvider | 0xbbaa0 | NSObject | 1（pasteboard:item:provideDataForType:） | 1 | ZCodeCuaPasteDataProvider（0xb8df0） |
| 4 | NSWindowDelegate | 0xbbd10 | NSObject | 0 | **53** | ZcPipController（0xb9588） |

我方基线：protolist 2（NSObject+NSPasteboardItemDataProvider）——缺口三件即本批。

### 1. SCStreamOutput（optional 1 项，方法列表 @0x99258）[S]

| 选择器 | 列表编码（匿名 @ 形态） | METHOD_TYPES 编码（typed 形态，@0xb8c20） |
| --- | --- | --- |
| stream:didOutputSampleBuffer:ofType: | v40@0:8@16^{opaqueCMSampleBuffer=}24q32 | v40@0:8@"SCStream"16^{opaqueCMSampleBuffer=}24q32 |

注意：官方选择子是 **ofType:** 变体（macOS12 世代 SCStreamOutputType 通道），
非 SDK 新式 `withSampleBufferType:`——任务书初稿的 withSampleBufferType: 按官方证据勘正。

### 2. SCStreamDelegate（optional 5 项，方法列表 @0x99210，官方声明序）[S]

| 选择器 | 列表编码 | METHOD_TYPES（@0xb8c40） |
| --- | --- | --- |
| stream:didStopWithError: | v32@0:8@16@24 | v32@0:8@"SCStream"16@"NSError"24 |
| outputVideoEffectDidStartForStream: | v24@0:8@16 | v24@0:8@"SCStream"16 |
| outputVideoEffectDidStopForStream: | v24@0:8@16 | v24@0:8@"SCStream"16 |
| streamDidBecomeActive: | v24@0:8@16 | v24@0:8@"SCStream"16 |
| streamDidBecomeInactive: | v24@0:8@16 | v24@0:8@"SCStream"16 |

### 3. NSWindowDelegate（optional 53 项，方法列表 @0x98f88）[S]

官方 53 选择子与**本机 Xcode SDK** `AppKit.framework/Headers/NSWindow.h` 的
`@protocol NSWindowDelegate` @optional 全集**逐条程序化核对：53=53，序零错位**。
含全屏委托族 customWindowsToEnter/ExitFullScreenForWindow:（含 onScreen: 变体）、
window:startCustomAnimationToEnter/ExitFullScreenWithDuration:（含 OnScreen:withDuration:
变体）、windowWillUseFullScreenPresentationOptions:、window:willPositionSheet:usingRect:、
windowForSharingRequestFromWindow:（macOS15 API）、windowDidChangeOcclusionState: 等。
METHOD_TYPES（@0xb93e0，53 指针）typed 编码按返回类型分组：
- B（BOOL）：windowShouldClose:/windowShouldZoom:toFrame:/window:shouldPopUpDocumentPathMenu:/window:shouldDragDocumentWithEvent:from:withPasteboard:
- @（对象）：windowWillReturnFieldEditor:toObject:（@32..@24）/
  windowWillReturnUndoManager:（@"NSUndoManager"24）/
  customWindowsToEnter|ExitFullScreenForWindow:（@"NSArray"24）/
  customWindowsToEnterFullScreenForWindow:onScreen:（@"NSArray"32..@"NSScreen"24）/
  previewRepresentableActivityItemsForWindow:（@"NSArray"24）/
  windowForSharingRequestFromWindow:（@"NSWindow"24@0:8@"NSWindow"16）
- {CGSize=dd}：windowWillResize:toSize:/window:willUseFullScreenContentSize:/window:willResizeForVersionBrowserWithMaxPreferredSize:maxAllowedSize:
- {CGRect=…}：windowWillUseStandardFrame:defaultFrame:/windowShouldZoom:toFrame:/
  window:willPositionSheet:usingRect:（四参 @"NSWindow"16@"NSWindow"24{CGRect}32）
- Q：window:willUseFullScreenPresentationOptions:
- v+d（NSTimeInterval）：window:startCustomAnimationToEnter|ExitFullScreenWithDuration:（v32..d24）
- v+@"NSCoder"：window:willEncodeRestorableState:/window:didDecodeRestorableState:
- v+@"NSNotification"：windowDid{Resize,Expose,Move,BecomeKey,ResignKey,BecomeMain,ResignMain,
  Miniaturize,Deminiaturize,Update,ChangeScreen,ChangeScreenProfile,ChangeBackingProperties,
  EndSheet,EndLiveResize,EnterFullScreen,ExitFullScreen,EnterVersionBrowser,
  EnterVersionBrowser,ExitVersionBrowser,ExitVersionBrowser,ChangeOcclusionState} 与
  windowWill{Close,Miniaturize,Move,BeginSheet,StartLiveResize,EnterFullScreen,
  ExitFullScreen,EnterVersionBrowser,ExitVersionBrowser}（均 v24@0:8@"NSNotification"16）
- v+@"NSWindow"：windowDidFailToEnter|ExitFullScreen:
- B56 复合：window:shouldDragDocumentWithEvent:from:withPasteboard:
  （@"NSEvent"24{CGPoint=dd}32@"NSPasteboard"48）

### 4. 实现侧核对（任务项 2/3）[S][nm 全查]

官方 nm 全符号：NSWindowDelegate 53 项中**仅 3 项有实现体**——
`-[ZcPipController windowDidChangeScreen:]`（0x80ddc）/`windowDidMove:`（0x80f8c）/
`windowDidResize:`（0x810dc）；我方 DroraPipController 三法全数在位（编码 v24@0:8@16 同形）。
**customWindowsToEnter|ExitFullScreenForWindow:、startCustomAnimation* 族、
windowForSharingRequestFromWindow: 官方均无实现符号、无 selref 消费点**（唯一出现=
协议描述符方法列表项，如 windowForSharingRequestFromWindow: selref@0xbb330）——
纯元数据，无需空实现（任务书「挂空实现+登记」的触发条件不成立，登记为证）。

## 二、本批改动（4 锚，纯元数据+一处编码勘正）

| 锚 | 改动 | 依据 |
| --- | --- | --- |
| E1-sc-protocols | SCStream @interface 之后新增独立区段：`@protocol SCStreamOutput <NSObject>`（1 法）+ `@protocol SCStreamDelegate <NSObject>`（5 法，官方序） | [S] §一.1/2；参数类型 SCStream*/CMSampleBufferRef/NSInteger(q) 生成官方双轨编码 |
| E2-oneshot-conformance | `DroraOneShotStreamOutput : NSObject` → `<SCStreamOutput, SCStreamDelegate>`（序=官方 0xb8c68） | [S] §一 |
| E3-oftype-encoding-q32 | 类实现 `ofType:(int)type` → `(NSInteger)type` | [S] 官方类方法列表（@0x987f8 项 0）编码 `v40@0:8@16^{opaqueCMSampleBuffer=}24q32`；我方 (int) 生成 i32/v36 形态差；`type != 0` 判定对枚举 0/1 行为不变 |
| E4-pipcontroller-conformance | `DroraPipController : NSObject` → `<NSWindowDelegate>`（协议本体不本地声明，直接用 SDK 头——53=53 序零错位） | [S] §一.3 |

类型编码形态学（本批复核）[E]：小方法列表对象参数一律**匿名 @ 形态**（我方
NSPasteboardItemDataProvider 类列表 `(NSPasteboard*)` 声明仍编码 `@16` 同证），
typed 形态只落 `__OBJC_$_PROTOCOL_METHOD_TYPES_*`——两轨由同一源声明自动生成；
类实现侧 `(id)stream` 与协议侧 `(SCStream*)stream` 并存不告警（@optional 无签名检查，
编译实测零新告警佐证）。

## 三、演练验证（全部执行于 /tmp/batch10-a7；真生成器未动）

| 步骤 | 命令/手段 | 结果 |
| --- | --- | --- |
| 1 打补丁 | `python3 batches/a7-metadata-batch10.py ./generate-mac-rebuilt.py` | **4/4 锚全中**（exit 0）；二次应用（pristine 副本）与首次**逐字节一致**（cmp） |
| 2 生成 | `python3 generate-mac-rebuilt.py`（+`--verify` 门） | `136 exports, 136 implemented, 0 placeholders`；verify OK |
| 3 编译 | node-gyp configure → `make Release/ax_native_mac_rebuilt.node`（node 24.14.0/node-gyp 12.4.0） | SOLINK 成功 787,464B，**0 error**；告警集 vs 基线 15→14：唯一差异=**消除**基线既有 `incompatible pointer types sending 'DroraPipController *' to parameter of type 'id<NSWindowDelegate>'`（setDelegate:self 告警随 conformance 补齐自然消失），**零新增** |
| 4 protolist | 自研三层解析器 + otool -oV | **5=5**（NSObject/NSPasteboardItemDataProvider/SCStreamOutput/SCStreamDelegate/NSWindowDelegate） |
| 5 逐条核对 | compare_proto.py（refs/方法名/列表编码/METHOD_TYPES 四层 diff 官方 vs 自建） | **ALL EQUAL**：SCStreamOutput 1/1、SCStreamDelegate 5/5、NSWindowDelegate 53/53（名+编码逐条零差）；ext METHOD_TYPES typed 编码同步零差 |
| 6 类 conformance | otool -oV baseProtocols | DroraOneShotStreamOutput=[SCStreamOutput,SCStreamDelegate]（count 2）、DroraPipController=[NSWindowDelegate]（count 1）、DroraCuaPasteDataProvider 不变 |
| 7 类方法编码 | INSTANCE_METHODS 解析 | `stream:didOutputSampleBuffer:ofType:` 我方编码 v36..i32 → **v40..q32 与官方逐字一致** |
| 8 导出面 | 双 addon `Object.keys` | 136=136 逐字同 |
| 9 行为探针 | probeAccessibility/captureApp("x")/captureApp(999999999)/screenCaptureStatus 垃圾参 | 4/4 同形，进程存活（纯元数据域无行为面） |
| 10 防再犯门 | `--check`（已应用/pristine/模拟漂移三态） | 已应用=OK(0)；pristine=未应用提示(1)；漂移=FAIL(1)；对已打补丁再 apply=拒绝 |

## 四、节区收敛数据（官方 − 自建；基线=沙箱未打补丁重建）

| 节区 | 官方 | 基线 | 本批后 | Δ收敛 |
| --- | --- | --- | --- | --- |
| \_\_DATA\_CONST,\_\_objc_protolist | 0x28(40) | 0x10(16) | **0x28(40)** | **24→0 全收敛（5=5）** |
| \_\_TEXT,\_\_objc_methtype | 0xddb | 0x8bb | 0xdc3 | 1312→**24**（余量=A2 ivar 型编码串，见 §五.5） |
| \_\_TEXT,\_\_objc_methname | 0x350c | 0x2a87 | 0x3148 | 2693→**964**（余量=A2 property attribute 串+ivar 名 162 串，见 §五.5） |
| \_\_DATA,\_\_objc_const | 0x1b80 | 0x1330 | 0x1608 | 2128→**1400**（余量=A2 ivar 元数据+官方双 TU 重复 NSObject 协议拷贝） |
| \_\_DATA,\_\_objc_selrefs | 0xd68 | 0xc58 | 0xe08 | +276(官方大)→**-160(自建反大 20 槽)**：本批净增 54 槽（59 协议法−3 已在位−2 既有引用）；反超源于我方 48 个分解方法既有 selref 面（批次已登记形态差，非本批引入） |
| \_\_TEXT,\_\_objc_methlist | 0xaac | 0xa14 | 0xcfc | +152(官方大)→**-592(自建反大)**：本批净增 744B=三协议方法列表 20+68+644+对齐 恰量；反超同为既有分解方法面 |

形态注记（非差距）：官方 NSObject 协议元数据双份（0x98e50 \_\_TEXT 与 0xb90f0
\_\_DATA 各一套）=官方 ≥2 TU 编译产物；我方单 TU 单份，运行时语义等价，protolist
计数不受影响。我方 protolist 序（NSPasteboard 在 SCStream* 前）随 TU 内首次
conformance 出现序，与官方（SCStream* 在前）不同——集合语义，运行时无别，如需
字节序对齐须重排 TU 区段（A2/A3 域资产），本批不动。

## 五、移交登记（A2/A4 域，全部本批取证定位）

1. **`void PipStopAllPanels(const char *)` 断言签名串 → A2**：cstring @0xaed22
   （`legacy start`/`PiP stop-all must run on main`/`PiP stack cleared (%zu panels, %s)`
   邻接）= PipStopAllPanels 内主线程 NSAssert 的函数名串；本体符号
   `_ZL16PipStopAllPanelsPKc`（内部链接 static），调用点=PipStartLegacy block
   （reason "legacy start" @0xaecfd，pip-methods-final §三已载）。函数未在我方——
   实现域归 A2 面板栈管理。
2. **`{array<CGRect, 32UL>}` → A2（非静态常量）**：methtype 型编码串（ivar 元数据）
   对应 ZcPipController ivar `_interactionVisibleScreenBounds`（ivar 名见于 methname
   0xa58xx 段）；运行期由 CGGetActiveDisplayList/CGDisplayBounds 族填充（≤32 屏），
   消费点=ClampPipBoundsToVisibleScreens(CGRect, const array<CGRect,32>&, size_t)
   （0x7aee8；调用侧 x19+0xa08 ivar 直读与栈缓冲两形态）。官方 \_\_DATA\_CONST
   \_\_const（0x1310）全区符号核对=纯 vtable/block descriptor，**无静态 rect 数组**
   ——清单初稿「静态常量」假设定谳为 ivar；1,296B 差量分解为 A1/A2/A3 域缺失的
   worker vtable/block 元数据。
3. **`333333`/`@333333` 浮点常量 → A4 Ghost 渲染**：0xa50f0 起 8 对
   (距离,宽度) 表（44,0.02/36,0.024/29,0.03/23,0.038/18,0.048/14,0.06/10,0.075/7,0.095，
   积≈0.87 恒——倒数型宽度律）消费方=BuildGroupLayers（0x5e380 x27 载入）；
   0.3（0x3fd3333333333333）立即数在 BeginTrackedFeedback（0x60794）/BeginDirectFeedback
   （0x636c4）；0.075=0x3fb3333333333333 同表。邻区 0xa5098-0xa50d8 对
   (0.0,0.3)/(0.3,0.25)/(0.0,0.72)/(900,300)/(200,0.8) 为同域几何常量。
4. **`:7.=1(%"` 位模式 → A1/A6 键码表**：0xa4e60-0xa4eb8 字节表（\_\_TEXT,\_\_const
   首段）内容=char→keycode 映射种子，消费方=KeycodeForChar（0x46e50 引 0xa4eae，
   配套 `_ZTV…shared_ptr_emplace<const unordered_map<uint16,pair<uint16,bool>>>`
   @0xb4838）与 SyntheticFocusGuard 构造（0x3eeec 引 0xa4e9f）——A1 输入注入
   KeycodeForKey/ParseKeyChord 域 + A6 合成焦点共享。
5. **类类型编码串与 property attribute 串 → A2 ivar 域**：methtype 官方独有 13 串中
   本批已消 8 族（SCStream/NSError/NSWindow/NSScreen/NSUndoManager/NSArray/
   NSEvent/NSMenu/NSPasteboard/NSNotification/NSCoder/Protocol typed 形态随协议
   METHOD_TYPES 自动落地）；余量：`@"NSImageView"`（property `T@"NSImageView",&,
   V_imageView` 子串，methname 区）、`@"SCContentFilter"`/`@"SCStreamConfiguration"`/
   `@"SCWindow"`（V_verifiedFilter/_verifiedConfiguration/_verifiedWindow 属性族）、
   `@"ZcPipCloseButtonView"`/`@"ZcPipCompletionBadgeView"`、`^{__CFRunLoop=}`、
   `^{__CGEvent=}28@0:8I16^{__CGEvent=}20`（CGEventTap 回调形态）、
   `q32@0:8{CGPoint=dd}16`、`{CGSize="width"d"height"d}`、`{PipInitialHitSurface=BB}16@0:8`、
   `{atomic<bool>=…}`、`{array<CGRect,32UL>=…}`（见五.2）——全部随 A2 的 51 个
   `_interaction*` ivar/property 补齐自然收敛；methname 余量 162 串=T 属性串
   （T@"NSPanel",&,V_panel / T@"NSString",C,V_expectedBundleId / TB,V_running 族）
   + ivar 名（_interaction*/_dragScreenSnapshot*/_captureSequence 族）同归 A2。

## 六、已知限制与未验证项（如实）

1. **协议运行时消费面不可端到端**：SCK 真委托链（streamDidBecomeActive: 等回调触发）
   本机无屏录 TCC 不可观测（批次 5 同裁决）；本批对齐物为编译器元数据，静态逐条
   核对已全覆盖（§三.5），无运行时行为主张。
2. **protolist 序不逐字节对齐**（§四形态注记）：官方双 TU 与我方单 TU 的区段级
   差异，集合语义等价；如 A2/A3 域后续重排 TU 可顺带收敛，本批不越域。
3. **selrefs/methlist 反超**：我方既有 48 个分解方法（已登记形态差）所致，本批
   净增量已按官方恰量（selrefs +54、methlist +744=协议列表本体 732+对齐）；
   收敛该面需 A8 编译形态域裁决，非本域权限。
4. **NSWindowDelegate 依赖 SDK 头**：官方 53 法=其构建 SDK 头快照；我方按本机
   Xcode SDK 同为 53/同序（程序化核对）。未来 SDK 增删协议方法会随头漂移——
   上游换 SDK 时应以本批 compare_proto.py 四层 diff 复核（脚本随沙箱保留于
   /tmp/batch10-a7/compare_proto.py，方法学已录于本 md）。
5. **真生成器未打补丁**：按流程仅交付 batches/a7-metadata-batch10.py；集成者对真
   generate-mac-rebuilt.py 执行本脚本即得同产物（4 锚断言保护+--check 防再犯）。
