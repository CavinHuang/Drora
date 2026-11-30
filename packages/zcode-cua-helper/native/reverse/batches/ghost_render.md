# ghost 渲染层域 —— 官方形态对照清单（批次 6，2026-11-21）

取证对象：官方 `~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（sha256 `a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d`，3.18.2 发行物）
vs 自建 `build/Release/ax_native_mac_rebuilt.node`（744KB 基线，本批后 766KB）。
方法：otool -tV 反汇编渲染栈符号族全量 + `__const`/`__objc_*obj` 字节直读（mov/movk
位段解码+寄存器流模拟脚本提取 path 常量）；SessionStrokeForFill 用 dlsym 地址直调
取官方 11 色真值表；行为对照=node 直调双 addon（形态 parity 20 点 / 时域 74 点 /
CGWindowList 窗口参数 / `screencapture -l` 像素采样）。
补丁=本目录 `ghost_render.py`（20 生成器锚+1 binding.gyp 锚；/tmp/ghost-render-verify
独占副本演练全链：补丁→重生成（136/136/0）→编译（0 error，新增警告 0）→全套对照通过）。

## 0. 二进制符号/反汇编取证（[S] 层，地址=arm64 vaddr）

| 符号 | 地址 | 解码结论（全指令级） |
| --- | --- | --- |
| RebuildScreenWindows | 0x6e14c | 清组层/清旧窗→CurrentDisplayFrames（CGGetActiveDisplayList+CGDisplayBounds+CGDisplayPixelsWide→scale+CGDisplayMirrorsDisplay）→镜像屏跳过→NSScreen.screens 匹配（**x/w/h 三验 fabs<0.5**，y 不验——AppKit 翻转）→NSWindow `initWithContentRect:styleMask:0 backing:2 defer:NO` + setOpaque:NO + clearColor + setHasShadow:NO + setIgnoresMouseEvents:YES + **setLevel:0x3e8=1000** + setCollectionBehavior:0x111（CanJoinAllSpaces\|FullScreenAuxiliary\|IgnoresCycle）+ setReleasedWhenClosed:NO + setSharingType:（`ZCODE_CUA_GHOST_CAPTURE` ∈{'1','T','t'}→ReadOnly(1) else None(0)）→windowNumber→NSView（initWithFrame:contentView.bounds/wantsLayer:YES/layer.contentsScale=pixelsWide÷width/setContentView:）→GhostScreenWindow{+0x00 win,+0x08 view,+0x10 DisplayFrame,+0x48 displayIdx,+0x4c windowNumber} 压 0xbc2a0 vector→**displayGeneration（0xbbd08）+1**→每组 screenIdx=-1+Attach/Update→任一组 idle×occl>0.0039062501 → 全窗 orderFrontRegardless |
| EnsureGhostInit | 0x5ebd0 | screens 非空即返；sharedApplication→setActivationPolicy:1(Accessory)→finishLaunching→RebuildScreenWindows→建 default 组（0x1a8 字节，screenIdx=-1/timeScale=1 等）→**BuildGroupLayers（建组即建层）**→NSApplicationDidChangeScreenParametersNotification observer（主队列 block→RebuildScreenWindows）→EnsureAppKitPump |
| BuildGroupLayers | 0x5df24 | 幂等；箭头 CAShapeLayer：`CGPathCreateMutable`+moveTo(55,98)+8×AddCurveToPoint（逐常量见 §1）+close；bounds(0,0,128,128)、anchor(**0.421875**,0.75)=层内(54,96)、position=Zero、stroke=whiteColor、fill=multi?SessionFillForId:字面(31,140,255)、lineWidth=5、round cap/join；**8 层光晕**：path/bounds/anchor 继承、position(55,96)、stroke=fill 色、fill=clear、lineWidth/opacity=**__const 0xa50e8 表** (44,0.02)(36,0.024)(29,0.03)(23,0.038)(18,0.048)(14,0.06)(10,0.075)(7,0.095)——**批次4「涟漪时长表」勘误：实为光晕描边 (lineWidth,opacity) 表**（消费点即此处 0x5e388-0x5e4a0 循环 w25=8）；badge：容器层(+0x30，anchor/pos=Zero)+中间容器+CATextLayer(+0x40，contentsScale=首屏 layer 值或 2/kCAAlignmentCenter)双 setHidden:YES；**cursorLayer 初始 setHidden:YES**（0x5e5f4） |
| AttachGroupToScreen | 0x6ded4 | screens 空或 groupLayer(+0x20) 空即返；idx=ScreenIndexForPoint(pos.x/y) 负钳 0（bic）；idx==screenIdx 且 superlayer 非空即返；否则 removeFromSuperlayer→screens[idx].view.layer addSublayer→screenIdx=idx |
| UpdateGroupLayout | 0x5f608 | screenIdx 无效即返；CATransaction begin+setDisableActions:YES；groupLayer.position=(pos.x−win.frame.x, **primaryH−pos.y**−win.frame.y)（PrimaryScreenFrame=首 NSScreen frame.size，0x6eb00）；cursorLayer.transform=Concat(Rotation(−(heading+3π/4)), Scale(0.328125,0.328125,1))（21/64）；badge 层位移补偿钳屏 frame[4,w−4]/[4,h−4]（4pt 边距）；commit |
| ApplyGroupAlpha | 0x6ede4 | alpha=idleAlpha(+0x140)×occlusionAlpha(+0x148)（float 截断）；groupLayer+fxLayers setOpacity、cursorLayer setHidden:NO；**shown(+0x150)=alpha>0.0039062501**（批次3 状态机等价源）；alpha>阈值且屏有效→screens[idx].win orderFrontRegardless（windowOrderedIn 真实驱动） |
| GroupFxLayer | 0x626b4 | 屏索引越界 nil；fxLayers（组+0x128 vector）槽池不足补空；槽空建 CALayer（Transaction 内 frame=窗层 bounds、opacity=idle×occl、addSublayer 到窗层、storeStrong 入槽） |
| GhostClickRippleInternal | 0x5f83c | 全局 0xbc284==1 且未起→uv_timer_start(0xbc380,PumpNSRunLoopTimer,0,16ms)；涟漪层 bounds(−6,−6,12,12)、cornerRadius 6、borderWidth 2、borderColor=GroupStrokeColor(g,**0.8**)、position=dip−winFrame（同 y 翻转）；fxLayer addSublayer→**ripples（0xbc294）+1**→CABasicAnimation×2（`transform.scale`→3.5（0xb6388 doubleobj）、`opacity`→0.0（0xb6378），from 共用 0xb62d8，duration 0.4s）→CAAnimationGroup（0.4s/removedOnCompletion）addAnimation:forKey:@"ripple"→dispatch_after(main,500ms) 移除层+ripples−1（block 0x628ac 下溢保护） |
| PumpNSRunLoop | 0x6dd04 | autoreleasepool+循环 ≤64：`[NSApp nextEventMatchingMask:-1 untilDate:distantPast inMode:NSDefaultRunLoopMode dequeue:YES]`（nil 断）→sendEvent:→`CFRunLoopRunInMode(kCFRunLoopDefaultMode,0.0,false)`。**窗口提交 WindowServer 的驱动**（[E] 实测：无此排空则 NSWindow 内存 frame/level 正确但 CGWindowList 报 0×0/layer0） |
| PumpNSRunLoopTimer | 0x6de38 | 首拍 PumpNSRunLoop→每组（moving‖settling）Tick(0.016)+Attach+Update（非 animating 组整体跳过 0x6dec0） |
| EnsureAppKitPump | 0x5cefc | uv_prepare 挂 default loop（每次迭代排 NSApp 事件）；HideGroup 只停 uv_timer×2、prepare 常驻 |
| HideGroup | 0x62cac | hideCount(+0x168)+1、shown=false、+0x154 15B 清零（GhostTarget）、removeAnimationForKey:@"idleFade"(0xb5bf8)、ApplyGroupAlpha、cursorLayer setHidden:YES、arg=true 且全组 alpha≤阈值→停涟漪/泵 timer+全窗 orderOut:nil |
| GroupStrokeColor | 0x6259c | multi→SessionFillForId→SessionStrokeForFill→(r,g,b)/255,alpha；非 multi→字面 (0.12,0.55,1.0)×alpha |
| SessionStrokeForFill | 0x71b30 | RGB→HSL（max/min、L=(max+min)/2、S=Δ/(2−max−min) 或 Δ/(max+min) 按 L>0.5、H=max 分支×60）→**(H,S,0.55×L)**→HSL→RGB（q/p 色彩剪裁+fcvtas 半远离零）。**[E] dlsym 地址直调官方 11 色真值表 11/11 零差**：#FFE485→(213,166,0)、#F698DB→(201,18,149)、#CDDE82→(132,153,40)、#FFD3E4→(255,1,99)、#92D1FF→(0,127,221)、#FFD058→(189,136,0)、#AFDFEE→(40,152,187)、#FFBDB4→(239,29,0)、#F72967→(153,6,50)、#46C6D7→(28,117,129)、#BCACDD→(92,63,153) |
| ghost_cursor_window_id | 0x605c4 | 0xbc2a0 vector 空表→0（cbz 同形）；非空→**首元素+0x4c** 的 windowNumber（=首屏 ghost 窗） |

## 1. 箭头贝塞尔路径（0x5e018-0x5e228 逐常量，mov/movk 位段解码+寄存器流模拟）

```
moveTo (55,98)
curve (48,100)(42,95)→(43,87)     curve (43,87)(64,30)→(64,30)
curve (67,22)(73,22)→(77,29)     curve (77,29)(86,49)→(86,49)
curve (88,53)(91,56)→(95,58)     curve (95,58)(108,65)→(108,65)
curve (115,69)(114,75)→(107,78)  curve (107,78)(55,98)→(55,98)
close
```

## 2. 行为对照（[E] 2026-11-21，探针 /tmp/ghost-render-probe/）

| 检查 | 命令（摘要） | 官方 | 自建 | 结果 |
| --- | --- | --- | --- | --- |
| 形态 parity 20 点 | `node parity.mjs <官方> <自建>`（init/move×2/ripple/hide/mt/show/ctl×2/setEnabled/begin/bat/end/turnEnd/rm/focusRect/垃圾参×15/自检/120ms/720ms；x/y 时序相位豁免） | 基线 | — | **eq=20 FAIL=0**（三轮稳定） |
| 窗口参数（move） | CGWindowList 扫 pid（`scan.py`，4s 轮询） | layer=1000、bounds(0,0,1512,982)、sharing=0、alpha=1、**onscreen=true** | **逐项相同**（另轮 wid 311/307/326 等） | ✅ |
| 窗口参数（mt） | 同上 mt 模式 | (1000,1512,982,sharing,onscreen=None)——**不上屏** | 逐项相同（shown=false 不 orderFront） | ✅ |
| 窗口参数（ripple） | 同上 | onscreen=true | 逐项相同 | ✅ |
| 像素采样（move） | `ZCODE_CUA_GHOST_CAPTURE=1`+`screencapture -l<wid>`+像素分析（shot-off/mine.png） | 86×90，主体 (68,138,247)=fill 蓝 | 同尺寸同色**逐值一致**；alpha>128 形状 IoU=0.8921（无平移）/0.9695@(+1,−1)px | ✅（1px 级偏移见限制 4） |
| 时域滑翔 | `timeline.cjs` 16ms×74 点（move(1000,800)） | 基线 | maxPosDiff=**0.10px**、over30px=0、终态逐位 (1000,800,anim:false) | ✅ |
| ripples 计数链 | `ripple-src2.cjs` 逐调用打印 | clickRipple+1；**focusRect(4 数字)+1（批次3 勘误）**；mt/show/ctl/setEnabled/begin/bat/end/turnEnd/rm 全不加（mt 单独 1200ms 探针恒 0）；500ms 过期 −1（node 实测 dispatch main 会执行） | 同构（ClickRippleInternal 内 +1/dispatch_after 500ms −1） | ✅ |
| SessionStrokeForFill | dlsym 直调 11 色 | 11 值表 | python 公式 11/11；C++ 实现同公式 | ✅ |

## 3. 实现映射（补丁 `ghost_render.py`：A1-A20 生成器锚 + G1 binding.gyp）

1. `#import <QuartzCore/QuartzCore.h>`（A17）+ binding.gyp 链 QuartzCore（G1）。
2. 渲染栈大块（A14，插 5g 段 5h 泵注释前）：GhostScreenWindow/g_ghostScreens/
   GhostGroupsGet（createSeq）/GhostPrepareNSApp/GhostPrimaryScreenHeight/
   GhostSessionStrokeForFill/GhostFillRgbForKey（**multi 分支**：非 multi 字面
   31,140,255——像素对照中自建曾误用 palette[0] #FFE485，修后逐值一致）/
   GhostGroupStrokeColor/GhostRebuildScreenWindows（全窗参数+gen+1 迁移）/
   GhostPumpNSRunLoop/GhostEnsureAppKitPump（uv_prepare）/GhostBuildGroupLayers
   （箭头 path+8 光晕+badge）/GhostAttachGroupToScreen/GhostUpdateGroupLayout/
   GhostApplyGroupAlpha/GhostGroupFxLayer/GhostClickRippleInternal/GhostRenderHideGroup。
3. GhostGroup 渲染指针字段（A3：groupLayer/cursorLayer/badgeLayer/badgeTextBox/
   badgeTextLayer/fxLayers+createSeq）。
4. AxGhostCursorWindowId 声明化（A1）+真值定义在渲染栈（screens 首窗 windowNumber）；
   PipGhostCursorWindowIdStub 接真值（A2）——**批次 5 恒 0 勘误**。
5. 泵（A4：tick 首拍 PumpNSRunLoop+animating 组 Attach/Update）；EnsureInit（A5：
   Rebuild+observer+EnsureAppKitPump）；PlaceDefaultShown（A6：BuildLayers+
   ApplyGroupAlpha→orderFront）；ghostHide（A7：RenderHideGroup(true)→无可见组
   orderOut）；moveTarget（A8/A18：建层，alpha=1×0 不上屏）；beginAction/bat/
   endAction 建组点建层（A9/A10/A11）；ripple 接 ClickRippleInternal（A12，原
   ripples+=1 移入）；focusRect 接涟漪（A20）；turnEnd（A13：HideGroup(false)）；
   ghostState groups 按 createSeq 排序（A19——官方 vector 插入序，map 字典序在
   sessA/sH2 组合暴露批次3 未触发偏差）；注释勘误（A15/A16）。

## 4. 验收记录（/tmp/ghost-render-verify 演练，2026-11-21）

| 检查 | 命令（摘要） | 结果 |
| --- | --- | --- |
| 补丁锚命中 | `python3 batches/ghost_render.py /tmp/ghost-render-verify/generate-mac-rebuilt.py /tmp/ghost-render-verify/binding.gyp` | 20+1 锚全中退出 0；重复应用=锚缺失退出 2（A18 实测） |
| 重生成 | `python3 generate-mac-rebuilt.py` | 136 exports/136 implemented/0 placeholders |
| 编译 | node-gyp configure+`make ax_native_mac_rebuilt.node` | 0 error；新增警告 0（既有 13 条：批次3 前 3+他域 10，`-orderOut` 缺冒号告警已修为 orderOut:nil） |
| 形态 parity | parity.mjs | **eq=20 FAIL=0**（三轮） |
| 渲染窗口 | scan.py 三模式 | move/ripple onscreen、mt 不上屏，layer/bounds/sharing/alpha 逐项一致 |
| 像素 | shot 对比 | 主体色逐值 (68,138,247)；形状 IoU 0.8921 无平移 |
| 时域 | timeline.cjs | 74 点 max 0.10px、终态逐位 |
| 初版崩溃修复 | lldb+分段 GRLOG 二分 | `[win contentView]` 非 owning 引用误 release → 过度释放静默 exit(1)；修为所有权转移（alloc→vector，清时 release） |

## 5. 限制清单（如实）

1. **ghost_cursor_window_id C 导出面缺口**：官方 28 个 `_ghost_cursor*` C shim
   符号（含 `_ghost_cursor_window_id` T 导出），自建 addon 0 个——批次3 起既有
   缺口（NAPI 面为消费主面），本批仅接线内部真值（screens 首窗 windowNumber，
   与 CGWindowList wid 同源已证）。shim 导出面属 helper exe 集成域，未在本批
   范围。
2. **涟漪视觉环不可见（双侧一致）**：涟漪层+CAAnimationGroup（0.4s/scale→3.5/
   opacity→0）按反汇编接线，但 headless node 探针环境官方与自建的 `screencapture`
   均无可见环（CA 动画由 render server 驱动受限）；涟漪**计数链**（+1/500ms −1）
   双侧行为对照通过。涟漪 from 常量 0xb62d8（__objc_intobj 区，chained fixup
   目标）静态未解码，按动画语义取 from=1.0 [I]。
3. **光晕表勘误的下游影响**：批次4 登记的「涟漪时长表 (0.02,36)…」实为
   BuildGroupLayers 光晕 (lineWidth,opacity) 表；涟漪动画时长是 0.4s 字面常量。
   ghost_animation.md 限制清单第 4 条的表语义已在本批修正（该文件为批次4 存档
   未回改，以本清单为准）。
4. **1px 级渲染偏移**：箭头形状 alpha>128 掩码最佳对齐 IoU=0.9695 需 (+1,−1)px
   平移（无平移 0.8921）。色值/尺寸/y bbox 逐值一致，x bbox 差 1-3px 来自锚点
   取整或抗锯齿时基，未进一步消除（视觉等价性已足）。
5. **badge 文本更新未接线**：badge 层+CATextLayer 按官方建（hidden、center 对齐），
   RebuildGroupBadge（文本 sanitize+setString+bounds(0,0,w+20,h+10)）未实现——
   badge 内容无 NAPI 可观测面（生产走 `_update_badge` C shim，见限制 1），badge
   clamp 按官方位移式实现（bounds=0 时补偿恒 0）。
6. **GhostVisibilityProbe/BeginGroupIdleFade/异步遮蔽探测**未实现（批次3/4 既有
   限制延续：探针环境 occl 波动不可复现）；多显示器坐标翻转未取证（单屏环境）。
7. **groups 创建序输出**（A19）是对批次3 模型的修正（官方 vector 插入序）——
   批次3 对照序列的名字集合恰好字典序=创建序故未暴露；本批 sessA/sH2/sW 组合
   实测暴露后按官方序修正，批次3 场景回归不受影响（default 恒首）。
