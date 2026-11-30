# A4 Ghost 渲染引擎域 —— 批次 10 对照清单（2026-11-21）

取证对象：官方 `/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode
Computer Use.app/Contents/Resources/ax_native.node`（1,088,928B；3.19.1 与
3.18.2 符号/strings 零差分）vs 自建基线 804,024B（A1+A7 合入后世代）。
方法：otool -tV 全量反汇编 + `__objc_intobj/doubleobj/arrayobj` 字节直读 +
`xcrun dyldinfo -bind/rebase` GOT 槽位解析 + cfstring 表解码 + 双 addon
探针（隔离进程 + 同进程双实例，/tmp/batch10-a4/probe/）。补丁=本目录
`a4-ghost-batch10.py`（15 生成器锚；/tmp/batch10-a4 独占副本演练全链）。

## 0. 二进制取证总表（[S] 层，地址=arm64 vaddr）

| 符号/常量 | 地址 | 解码结论 |
| --- | --- | --- |
| RenewActivityLease | 0x5eeb4 | flag160(+0x160) 已置→跳 occl；target.flags(+0x154 w32)==0→occl=1.0，否则 TrySyncFirstCheck?1:0（fcsel）；flag160=1、idleAlpha(+0x140)=1.0、groupLayer(+0x20) removeAnimationForKey:@"idleFade"→ApplyGroupAlpha→lease(+0x178)=uv_now+20000（0x4e20）→screensReady(0xbc285) 时按已同步组最小 lease 起一次拍 idle 扫描（remain≤0 取 1ms，csinc hi）→flags≠0 时 StartPumpTimer（0x5efd4 cbz）→尾部 ScheduleVisibilityProbe |
| TrySyncFirstCheck | 0x6ebb0 | target.flags<2→true；否则收集 screens 各 +0x4c windowNumber→OwnerAtPointInSnapshot(0x6f5f0) 判定点位归属（kind2→pid 匹配、kind3→pid+wid）。WindowListSnapshot/OwnerAtPointInSnapshot=遮蔽探测域未复刻；[E] 探针环境官方恒 false（mt occl=0 三证）→实现按 [E] 等价 |
| IdleScanTimer | 0x70204 | uv_timer 一次拍（全局 0xbc418）。flag160==1 组：lease>now→记最小；过期且 actionKind(+0x180)==1→续约+20s（keep-alive）；过期 kind≠1→淡出。尾拍重挂/停拍；淡出后无组可见（alpha≤0.0039062501）且无组 animating→停泵（0x70538-0x705c4；官方另有 dispatch_after 0.23s block 0x70754 同判——简化为即时，探针不可区分） |
| BeginGroupIdleFade | 0x70330-0x704d8 | hideCount(+0x168)+1、flag160 清零、shown(+0x150)=0、idleAlpha=0；alpha>0.0039062501 时 CATransaction 提交 groupLayer/fx 透明度 + CABasicAnimation "opacity" from=当前 alpha（numberWithDouble）to=@0 dur=0.18（0x3fc70a3d70a3d70a）removedOnCompletion forKey:@"idleFade"（加于 groupLayer +0x20） |
| RebuildGroupBadge | 0x5f07c | textLayer(+0x40)/容器(+0x38) 缺席即返；空 badge→setHidden:YES；font=[NSFont systemFontOfSize:12 weight:**0.23**]（GOT 0xb41a8 bind **_NSFontWeightMedium**）+whiteColor；attrs={NSFontAttributeName(0xb41a0), NSForegroundColorAttributeName(0xb41b0)}；宽>**188.0**（0x4067800000000000）→删尾字符+尾位替换 **"&"**（cfstring 0xb5c18——"&" 的真实消费点，此前未定位）循环；setString+bounds=ceil(size)、容器 **+20/+10**、position=中心、cornerRadius=bh/2、masksToBounds、bg=SessionFillForId×**α0.92**（0x3fed70a3d70a3d71）、border=SessionStrokeForFill×**α0.9**（0x3feccccccccccccd）宽 1.0、setHidden:NO |
| SanitizeBadgeText | 0x71e8c | ①逐字节：<0x20/0x7f 丢弃；0x20 连续折叠（控制符不重置折叠位）②尾空格剪除③头空格剪除④UTF-8 码点截断（w10=0x1d；宽度 ≥F0→4/≥E0→3/其余≥80→2）+append "…"（0xaa205）。**截断边界指令层 ±1 歧义（subs/b.ne/resize 时序），以 [E] 锚定：35 位数字→27 码点+…=28 字符** |
| keyPulse | 0x5dc64-0x5dd0c | kind=2 路径（begin_action_session_impl）：cursorLayer(+0x30) 在位且 idle×occl>0→CAKeyframeAnimation "transform.scale"：values=@[@1,**@0.92**,**@1.03**,@1]（arrayobj 0xb63d8）、keyTimes=@[@0,**@0.4**,**@0.75**,@1]（0xb63f0）、duration **0.35**、removedOnCompletion、key @"keyPulse"（0xb5b98）。**0xb62d8=@1 就此 [S] 收口（批次6 涟漪 from=1.0 [I] 推断升级）** |
| GhostState keyPulseActive | 0x6877c | [default.cursorLayer animationForKey:@"keyPulse"]!=nil（真读；0.35s+removedOnCompletion 自然翻回） |
| show_focus_rect | 0x61c28 | isfinite 四验→EnsureInit→ScreenIndexForPoint(中心)→StartPumpTimer→描边 (0.12,0.55,1.0)×**0.95**（multi 组→GroupStrokeColor(g,0.95)）→CGPath 圆角矩形（半径 2）→CAShapeLayer lineWidth **1.5**/position=窗口本地中心/opacity 0→宿主=请求会话组 GroupFxLayer（回退窗 view.layer）→**ripples+1 为 0x62164 直增点（批次6「ClickRippleInternal 内部调用」[I] 勘误）**→focusFade：from=@1 to=@0 dur **0.6**（0x3fe3333333333333）forKey:@"focusFade"（0xb5bd8）→dispatch_after(main,**0.7s**=0x29b92700ns) 共享移除块 0x628ac（removeFromSuperlayer+ripples−1） |
| begin_action_session_impl | 0x5d688 | NAPI GhostBeginAction（0x660e4 尾调）：RenewActivityLease→badge（**第三参字符串=title**：Sanitize→memcmp→assign→RebuildGroupBadge→UpdateGroupLayout）→kind=arg0==1?1:2（0x5db6c cinc）→kind1=GhostClickRippleInternal(当前位)/kind2=keyPulse |
| BeginDirect/TrackedFeedback 尾 | 0x637cc/0x608a0 | MoveTo 后**同步** AttachGroupToScreen+UpdateGroupLayout（先于泵起）——批次10 前自建延迟首泵拍挂树，keyPulse 竞态根因（见 §3） |
| SessionFillAt | 0x718d4 | kSessionFills[max(0,i)%11] α0xFF（SessionFillForId 内联等价） |
| FlattenCursorArtPt | 0x721a8 | kCursorArtPath(0xa51b8，8×0x30={A,C1,C2} 锚点=批次6 箭头 CGPath 的 y 镜像+把手偏移) + 平移(−55,−30)@0xa5180；每段 12 采样 Catmull 式 A·u³+(A+C)·3u²t+(nextA+C)·3ut²+nextA·t³ ×0.328125=96 点。**零调用点**（C++ 导出面，helper exe 集成域） |
| EnsureGhostInit | 0x5ebd0 | 尾部=make_unique 组（+0x148=1.0/+0x178=0/+0x180=0）+"default"+BuildGroupLayers+屏参 observer(0xbc298)+EnsureAppKitPump |

**GhostGroup 字段勘定**：+0x20 groupLayer / +0x28 cursorLayer 隐藏位 /
+0x30 keyPulse 宿主层（cursorLayer）——GhostState keyPulseActive 与
UpdateGroupLayout transform 消费；+0x38 badge 容器 / +0x40 badge 文本层 /
+0x128 fxLayers / +0x140 idleAlpha / +0x148 occlusionAlpha / +0x150 shown /
+0x154 target.flags / +0x160 firstCheckSynced / +0x168 hideCount /
+0x170 feedback 位 / +0x178 leaseAtMs / +0x180 actionKind。

## 1. 符号甄别计数（~63 官方独有 → 三分类）

| 类别 | 计数 | 明细 |
| --- | --- | --- |
| 异名等价（已在位） | 39 | GroupFxLayer/ApplyGroupAlpha/GroupStrokeColor/BuildGroupLayers/UpdateGroupLayout/AttachGroupToScreen/EnsureGhostInit/EnsureAppKitPump/BeginDirectFeedback+BeginTrackedFeedback→GhostMotionBeginGlide（管线等价）＝9；ghost_motion 13 中 CubicBezier×5/BuildMotionBezier/SpeedAtFraction/GlideSecondsPerPoint/CursorMotion::MoveTo/SnapTo/Tick（批次6）+StableSessionIndex（批次3）+SessionFillForId（同名）+SessionStrokeForFill（批次6）＝12；ghost_geometry 2（ScreenIndexForPoint/SeedPosition 内联）；std 模板实例 16（GhostGroup/GhostVisibilityProbe/GhostProbeEntry/vector 族=编译形态） |
| 真缺失本批复刻 | 8 | RenewActivityLease/TrySyncFirstCheck（[E] 等价）/IdleScanTimer/BeginGroupIdleFade/RebuildGroupBadge/SanitizeBadgeText/keyPulse 动画+keyPulseActive 真读/focusRect 官方路径（focusFade） |
| 内联等价/移交 | 16 | PublishGhostMove(+ForTarget)/PublishGhostClickForTarget→A1 输入域（clickToWindow 族 7 调用点+SkyLight 依赖）；GroupForRequest/GroupForExplicitSession/FindGroup/HideGroup→GhostGroupsGet 系内联；GhostVisibilityProbe/ScheduleVisibilityProbe/OwnerAtPointInSnapshot/WindowListSnapshot/probe timer cb 0x6f96c→遮蔽探测域（遗留）；FlattenCursorArtPt→C++ 导出面（helper exe 集成域）；completion-badge-fade/scale→A2 PiP（见 §4） |

## 2. 动画键/自检串/选择器/cfstring 结论

- **动画键 6**：glideLong/glideShort=GhostMotionSelftest 键（输出逐字节等价，
  官方为前缀+后缀拼接编译形态）；focusFade/keyPulse/idleFade 本批复刻；
  ripple 批次6 已落。completion-badge-fade/scale→**A2 PiP 移交**（消费点
  PipPublishedBounds 析构邻域大函数+守卫串 "PiP completion badge must be
  added on main"）。
- **自检串**：`12345678901234567890123456789012345`＝SanitizeBadgeText 自检
  long-cut **输入**（palette 自检；本批接线真函数，输出逐字节不变）；
  `333333`/`@333333`＝双精度 0.3 尾字节（MotionParams handleA/handleB
  @0xa50a0 与 settle 对 (2.0,0.3)@0xa5170）——**非字符串**；Elapsed/Scale/
  Settle/Natural＝自检键后缀片段（mov/movk 内联，如 glideShort+Natural），
  我方整键字面量已逐字节一致（编译形态差，不追）。
- **选择器 23**：ghost 域份额＝animationWithKeyPath×4（IdleScanTimer/
  ClickRipple/begin_impl/focus_rect）+animationForKey（GhostState）+
  setKeyTimes/setValues（keyPulse）+numberWithDouble（idleFade from）+size
  （RebuildGroupBadge）+renderInContext:（GhostRenderPng 位图合成路径，
  headless 不可达——恒 false 维持）——本批+批次6 全覆盖；其余 14
  （bezierPath/moveToPoint:/lineToPoint:/stroke/setLineCap/JoinStyle/
  setShadow×4/valueWithCATransform3D:/setTimingFunction/colorWithWhite:alpha:/
  blackColor/presentationLayer/unsignedIntValue/colorWithCalibratedRed/
  initWithSize:）定位为 **PiP/DisplayLink 域**（selcaller.py 逐调用点证据）
  →A2/A6 移交。
- **cfstring 1,472B ghost 份额**：keyPulse/opacity/focusFade/idleFade/
  ripple/"&"＝数据 39B+结构 6×32B=**231B 本批落地**；completion-badge-*
  43B+64B=107B PiP 移交。
- **A7 移交承载（333333 双精度族）**：光晕 8 对表（kCursorGlowStrokes
  @0xa50e8）乘积=0.88/0.864/0.87/0.874/0.864/0.84/0.75/0.665——中部 5 对
  ≈0.87 倒数律（宽度↑→不透明度∝1/宽度），首尾夹紧偏离；0.3 把手立即数
  （BeginDirect/TrackedFeedback 内联 BuildMotionBezier P1=from+Δ×0.3、
  P2=to−Δ×0.3）与 settle 阈值 0.3 均已由 GmCursorMotion 消费（批次6）——
  本批以 [S] 注释归档于 kGlowStrokes 邻域（A04 锚）。共享常量值零变更
  （palette 44 键 data/ghost-shared-constants.json 单一出处维持）。

## 3. 行为对照（[E] 2026-11-21，/tmp/batch10-a4/probe/）

| 检查 | 结果 |
| --- | --- |
| 形态 parity（a4-probe.mjs：自检三件套字节级+垃圾参矩阵 12 形态+init/move/mt/ripple/hide/begin/bat/end/turnEnd/rm/focusRect/ctl/全状态深比较） | **eq=23 FAIL=0**（三轮） |
| keyPulse 生命周期（a4-kp/kp4.mjs：5 滑翔距离×13 采样） | 全等——t0~300ms true、~350ms 翻 false（0.35s+removedOnCompletion）；**修复竞态**：批次10 前自建动画加于离树子树，首泵拍 attach+commit 即清（move(450,450) 必现、move(1000,800) 偶存）；根因=官方 Begin*Feedback 在 MoveTo 后同步 Attach+Update（A15 锚），对齐后确定性全等 |
| kind-1 ripple（beginAction(1,"default")） | ripples 0→1 双侧同；kind2 无涟漪 |
| 21s 空闲淡出（a4-time.mjs） | **全等**：kind2/kind0 组 t=21.5s→shown:false/idle:0/fb:0/occl:1/ordered:true/x,y 保留/placed,screenIdx,ripples 不变；kind1 组续约不淡出（shown 恒 true）——批次10 前自建无淡出为真缺失，本批收口 |
| badge 净化（beginAction(0,s,"  Hello   World  ")） | badgeText="Hello World" 双侧同（**本批新发现 [E] 路径**；批次3「多余参忽略」限非字符串第三参勘误）；35 位→27+… 同 |
| beginAction(0,"default") 已存在组 | multi=false/fillHex=#1F8CFF/placed=true/screenIdx=0 全保留+shown/三 alpha 重置+ordered:true（ApplyGroupAlpha orderFront 驱动，A14 锚）——双侧同（批次3「恒 multi:true/placed:false」限新建组勘误） |
| focusRect 计数链 | +1 即时、0.85s 过期 −1 双侧同 |
| 回归（a4-regress.mjs） | 滑翔终点逐位+中途 maxdiff 0.000、hide 冻结/续滑全等、涟漪链（3 连发+900ms 递减）、多组+turnEnd+rm、12s idle（<20s 租约）稳定全等；唯一残差=滑翔中途 y 1-ULP（FMA 舍入，批次4 已知限制，终点逐位相等） |
| 构建 | 136 exports/136 implemented/0 placeholders；产物 804,024→**806,760B（+2,736B）**；警告 14=14 **零新增**（pre/post 全量清单 diff 逐行一致）；二次应用逐字节一致（/tmp/gen1≡/tmp/gen2）；重复应用退出 3、已应用 --check 退出 0、锚破坏退出 2 |

## 4. 移交登记

| 符号/常量族 | 去向 | 证据 |
| --- | --- | --- |
| completion-badge-scale/fade + "PiP completion badge must be added on main" + bezierPath/moveToPoint:/lineToPoint:/stroke/setLineCap:/setLineJoin:/setShadow(C|Offset|Opacity|Radius):/setTimingFunction:/valueWithCATransform3D:/colorWithWhite:alpha:/blackColor/presentationLayer/unsignedIntValue | A2 PiP | selcaller.py：消费点=PipPublishedBounds 析构邻域大函数（0x72d18-0x72eac） |
| colorWithCalibratedRed:green:blue:alpha:/initWithSize: | A6/PiP 显示链 | 消费点=DisplayLinkCallback（0x… CVDisplayLink 回调） |
| PublishGhostMove(+ForTarget)/PublishGhostClickForTarget/OptionalGhostTargetPid/WindowId | A1 输入域 | clickToWindow 族 7 调用点（0x58xxx）+dispatch main 块 0x5ca64 含 SkyLight 依赖 |
| GhostVisibilityProbe/ScheduleVisibilityProbe/OwnerAtPointInSnapshot/WindowListSnapshot/GhostProbeEntry/probe timer cb 0x6f96c | A4 遗留（遮蔽探测域） | TrySyncFirstCheck 依赖；探针形态已 [E] 等价 |
| _ghost_cursor_update_badge 等 28 个 C shim + ghost_motion:: C++ 导出面（FlattenCursorArtPt 等 T 符号） | helper exe 集成域 | 批次6 限制1 延续；NAPI 面为消费主面 |

## 5. 限制清单（如实）

1. **遮蔽探测域未复刻**：TrySyncFirstCheck 的
   OwnerAtPointInSnapshot/WindowListSnapshot（CGWindowList 快照+归属判定）
   与 GhostVisibilityProbe 异步探测未实现——[E] 探针环境等价（恒 false）；
   真机多窗口遮蔽翻转（batch3 见过 occl 波动）待视觉验收。
2. **SanitizeBadgeText 截断边界 ±1 指令歧义**：w10=0x1d 计数与 resize
   时序无法从指令层唯一确定 27 vs 28 码点保留；以 [E]（35→27+…）锚定 27。
3. **idle fade 的 dispatch_after 0.23s block 简化为即时泵判定**：官方双路
   （即时 0x70538+延迟 block 0x70754），探针不可区分；kind1 续约拍官方
   不做泵判定、我方同样限定淡出拍才判定。
4. **badge/focusFade 视觉无 NAPI 观测面**：RebuildGroupBadge 的 188pt "&"
   截断与 focusFade 0.6s 淡出 headless 不可见——真机视觉验收项。
5. **无 move 场景 keyPulse 快速消失**（A 场景：离树/未上屏层动画被 commit
   清）＝**双侧一致的环境行为**（官方同形）；真机渲染验证项。
6. FMA 1-ULP 中途值差异（批次4 已知，终点逐位相等）。
7. 生产环境 `ZCODE_CUA_CURSOR_OVERLAY` 门（GhostCursorOverlayEnabled
   0x5d2ac：env 解析 "1"/"always"/…，getenv NULL 分支指令层读作 0 但
   [E] 探针（无 env）beginAction 建组生效——矛盾未解，形态按 [E] 保持
   不门控）；Electron 主程序 argv 门已在批次3 取证。
