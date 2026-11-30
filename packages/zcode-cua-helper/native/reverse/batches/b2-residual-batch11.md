# B2 残留移交域收口清单（批次 11，2026-11-21）——b2-residual-batch11.py

执行：B2 残留移交域专员。收口批次 10 各域专员移交登记的 5 项散项。
官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（3.19.1 种子，1,088,928B，与 3.18.2 符号/strings 零差分）。取证底稿=/tmp/batch10-a3
回收的官方全量反汇编（disasm/official-full.txt，151,131 行）+ 本批 otool/dyld_info/
python 字节直读复核。补丁=`batches/b2-residual-batch11.py`（6 锚，anchor replace +
`--check`；重复应用退出 3、已应用 `--check` 退出 0、锚破坏退出 2，均已演练）。
沙箱：/tmp/batch11-b2（首次基线）+ /tmp/batch11-b2/verify2（21:01 最新 repo 基线——
会话中 b1-compiler-batch11 并行合入 @try 补丁致基线前移，全套演练/构建/探针对
最新基线重跑）。

标注：[S]=官方二进制反汇编/fixups 逐字（地址=arm64 vaddr）；[E]=双 addon 探针实测；
[I]=证据族推断。

## 一、五项移交逐项结论

### 1. 0x72e50 淡入动画 + intobj @0/@1 对（A3→A4 移交）——修复

- **归属定谳**：0x72e50-0x72eb8 落在 `-[ZcPipCompletionBadgeView initWithFrame:]`
  （0x72a48-0x72f78）内，**PiP 完成徽章淡入**（completion-badge-fade），非 ghost 淡入族。
  A3 任务书"疑 ghost/badge 淡入族"的 badge 半正确；A4 移交登记的"completion-badge-*
  →A2 PiP"经 A2 批未落（showTaskCompletionBadge 方法本体落了、徽章视图类仍是
  setHidden:YES 简化桩）。
- **官方形态 [S]**（0x72a48 全函数逐指令）：super init→setWantsLayer:YES→层背景
  colorWithCalibratedRed:**0.16**(0x3fc47ae147ae147b) **0.62** **0.30** **0.96**→
  cornerRadius **26**/masksToBounds/shadow(blackColor、opacity **0.35f**(0x3eb33333)、
  radius **8**、offset CGSizeZero)→transform=Scale(**0.55**)→opacity 0→动画①
  keyPath "transform"(cfstring 0xb5c58) duration **0.35** from=NSValue(scale0.55) to=
  NSValue(identity) timingFunction easeOut forKey **"completion-badge-scale"**(0xb5c78)→
  动画② keyPath "opacity"(0xb5bb8) duration **0.2**(0x3fc999999999999a) **from=intobj @0
  (0xb6308)→to=intobj @1(0xb6320)** forKey **"completion-badge-fade"**(0xb5c98)→尾部
  transform=identity+opacity=1。cfstring 0xb5bb8/0xb6308/0xb6320 本批字节级解码定谳
  （"opacity"/intobj 值 0/1）。
- **实现**：initWithFrame 全量复刻（B01 锚）；drawRect 同步对齐官方对勾折线
  （bezierPath/lineWidth 5/圆帽圆角连接/(cx-14,cy)→(cx-4,cy-11)→(cx+15,cy+11)/
  whiteColor 描边，0x7306c 逐指令）；success=NO 分支保留旧自建 ✗ 橙视觉（带参
  showTaskCompletionBadge: 着色行为，pip-methods-final 保留项；官方类无失败形态）。
  init 去掉 setHidden:YES（官方无；无参 showTaskCompletionBadge 建后即现，修复了
  旧桩建徽章恒隐的形态差）。
- **intobj 96B=96B 收口的关键发现**：官方 intobj 4 条目（@1,@0,@0,@1=2 对）源自
  **多 TU 编译每 TU 各发射一对**；我方生成器单 .mm 单 TU，clang 按（值,编码）去重
  只发射一对（48B）——**仅写 @0/@1 源码字面量不会到 96B**（本批 3 组编译实验证：
  .m/.mm/数组字面量场景均 48B）。承载：按官方 24B 字段布局（isa=bind
  Foundation/_OBJC_CLASS_$_NSConstantIntegerNumber、encoding→"i" cstring、value@+16）
  以 `__attribute__((section("__DATA_CONST,__objc_intobj")))` 手工补发射第二对
  （kPipBadgeFadeIntFrom/To），fade 的 setFromValue:/setToValue: 直引该对。
- **验收 [E]**：intobj 节区 0x60=96B（官方 0x60=96B，**节区级零差分**）；4 条目值
  多重集双侧 {0,0,1,1}；4 isa bind 全 NSConstantIntegerNumber；4 encoding rebase
  **收敛到同一 "i" cstring**（ld 常量合并——与官方 4 条目共用 0xac718 同形）；
  dyld_info 8 fixup 行=官方同构。运行时 NSNumber 语义经独立编译实验证
  （stringValue/dictionary 插值可用）。

### 2. badge 选择器族（A3→A2 移交，ghost RebuildGroupBadge）——形态差登记，不追

- **[S] 官方截断循环**（0x5f1a0-0x5f2a8）：NSAttributedString(initWithString:
  attributes:{NSFont=systemFontOfSize:12 weight 0.23, NSColor=whiteColor})→
  mutableCopy→循环：`[ms size].width > 188.0`（0x4067800000000000）→ `[ms length]<2`
  退出→`[ms mutableString] deleteCharactersInRange:(len-1,1)`→**length==0 → 跳回
  循环头重测**（0x5f264 cbz→0x5f204）→否则 replaceCharactersInRange:(len-1,1)
  withString:@"&"（cfstring 0xb5c18）→重测；退出后 setString+bounds=ceil(size)+20/+10。
- **甄别**：现实现（a4 批落地）四选择器 **mutableString / deleteCharactersInRange: /
  replaceCharactersInRange:withString: / size 双侧 nm 在位**；188pt 阈值、len<2 退出、
  删尾+尾位替换 "&"、ceil/+20/+10 全同。唯一文本差=删后空串防御分支：官方
  `goto 循环头重测` vs 我方 `break`——该分支**不可达**（前置 len≥2 门保证删后 ≥1），
  且即便可达，两形态同归宿（空串 size.width=0≤188 出循环，出口再测 size 同值）。
  **行为等价 → 形态差登记**（不可达分支的等价改写，编译形态）。
- [E] 辅证：6 组 title（短/中/60×"W" 触发截断/宽字符串/空格折叠/单字符）双 addon
  建组 badge 状态逐字节同（/tmp/batch11-b2/bt-{off,rb}.json diff=空）；截断的像素级
  观测面（ghostRenderPng）本批未复现 a3 落盘配方（双侧恒 false 同形），登记限制（见五）。

### 3. legacy start 选择器族（A3→A2 移交）——归属勘正 + 形态修复

- **归属勘正**：A3 移交登记的 0x817dc-0x818a8 **不在 startLegacyWithWindowId:
  width:height:**（0x813d8-0x81654，CVDisplayLink 建链路径，无任何 NSImage 绘制），
  而在 `-[ZcPipController startInteractionTestPanelWidth:height:]`（0x816e8-0x81944）
  尾段 0x817cc-0x818bc：测试面板首帧绘制。移交登记的"legacy 面板绘制路径"系
  函数归属误记，本批勘正。
- **官方形态 [S]**：running 置位后 `NSImage alloc→initWithSize:((double)[self width],
  (double)[self height])`→`lockFocus`→`[NSColor colorWithCalibratedRed:0.08(0x3fb47ae147ae147b)
  green:0.12(0x3feb851eb851eb8) blue:0.18(0x3fc70a3d70a3d70a) alpha:0.92] setFill`→
  `NSRectFill(0,0,width,height)`（width/height getter 双次调用 0x817dc/0x817e8/0x8187c/
  0x81888）→`unlockFocus`→`presentFrame:`。
- **实现**（B02 锚）：NSImage/lockFocus/NSRectFill/unlockFocus 官方路径承载；因本仓
  presentFrame:(CGImageRef) 子集（官方 presentFrame:(id) 直塞 NSImage setImage:，差异
  系 pip 域既有登记），NSImage 经设备 RGB 位图光栅（NSGraphicsContext 桥）转 CGImage
  后走既有 presentFrame——calibrated→device 色彩转换发生在光栅时，与官方窗口渲染时
  同一色彩管理链 [I] 等价。旧 CGBitmap 纯色图近似（PipSolidColorTestImage）删除
  （色值四 double 位型旧稿已正确承载）。
- 行为面：首帧视觉 headless 不可观测（无泵宿主 ready=false，批次 pip-methods-final
  限制 2 先例）；**按 [I] 形态对齐 + 登记**。initWithSize:/lockFocus/unlockFocus/
  width/height 选择器双侧 nm 在位（见四表）。

### 4. pasteboard 选择器族（A3→剪贴板域移交）——真行为缺失修复

- **官方形态 [S]**（PasteboardBeginProvidedPaste 0x22e00-0x23378 + 写块 0x4f714-0x4fa18
  本批全量解码）：
  - 合法格式集（0x23060-0x230c8 逐字符立即数比对）＝**text / html / md 三枚**
    （"md"=2 字符 0x646d——批次10 探针只测过 "markdown"/"xxx"，"md" 系盲区）；
  - 会话构建在**调用线程内联**（0x231a8-0x2330c）：stringWithUTF8String→
    **dataUsingEncoding:4(NSUTF8)**（0x231e8，A3 移交登记的编码消费点）一次性编码→
    NSMutableDictionary 入库 NSPasteboardTypeString；html 追加 NSPasteboardTypeHTML、
    **md 追加 net.daringfireball.markdown（cfstring 0xb5b38）**→types=**[dict allKeys]**
    （0x232ec-0x23304，A3 移交登记的枚举消费点）；
  - 注册表**先登记**（0x23318-0x237c4）再写剪贴板（0x237d0+ 写块）；
  - 写块：物化保存现 items→clearContents→NSPasteboardItem→setDataProvider:forTypes:
    **返回 BOOL 官方检查**（0x4f954）→writeObjects: 同检（0x4f994）→成功存
    changeCount（0x4f9b4）→**任一失败位→RestorePasteboardItems 恢复 begin 前内容**
    （0x4f9d4-0x4f9f4）+ 外层注册表注销（0x238f0+）。
- **缺口**：旧实现 (a) "md" 误拒 unsupported_format——**真行为缺失**；(b) types 为
  硬编码数组非 allKeys；(c) 供数按次重编码非字典查表；(d) 注册表后登记、写失败不
  恢复。均系本批 [S] 定谳后收口（B03 锚：session 结构/serve/begin 三段）。
- **[E]**：参数面（含 "markdown"/"xxx"/空串→unsupported_format 与全家 TypeError）
  双 addon IDENTICAL（/tmp/batch11-b2/pb-{off,rb}.json diff=空）。**"md" 成功路径
  不可探**（begin 会写剪贴板，安全铁律禁触）——[S] 指令级承载+编译验收；text/html
  item.types 序不变（allKeys 与旧硬编码序一致，官方转储序先例）。

### 5. probe-matrix-v2 工具补强（A5 建议）——已落（直接编辑 repo 工具文件）

- 新增 `G2/listWindows_live` 用例（组2 真实读链分类）：`listWindows(TARGET_PID)`
  真实 pid 活读链，**只读无副作用**（AX 读+CGWindowListCopyWindowInfo 读）；动态
  字段归一化为形态摘要——窗口号→`number|null`（AX 桌面窗 window_id=null 官方分叉
  样本）、bounds→四元有限数形态、title/preview 文本→`null/absent/truncated("…"
  50 码点截断标记)/plain`、键序+main/focused/onscreen 布尔逐字保留。
- **[E] 验收**（Finder 650）：新用例 official vs rebuilt **IDENTICAL**（7 条目：
  AX 主窗 subrole=AXStandardWindow/preview absent/main+focused true、桌面窗 wid=null/
  preview truncated、5 条 CG-only main/focused=false——批次10 A5 官方模型标记全量
  命中）；双侧各自双跑自稳（off1==off3、rb1==rb2）；**对照前后探针差集不变**
  （旧探针 253 叶 1 环境噪声叶 → 新探针 256 叶同一噪声叶，**0 新增差异**——
  噪声叶=/G2/captureApp Finder 侧栏元素 bounds 逐像素漂移，official 自跑双次
  同叶漂移证环境性）。

## 二、节区收敛数字（验收=节区差收敛）

| 节区/面 | 官方 | 我方（本批后） | 结论 |
| --- | --- | --- | --- |
| __objc_intobj | 0x60=96B（@1,@0,@0,@1） | **0x60=96B**（值多重集 {0,0,1,1} 同；4 isa bind=NSConstantIntegerNumber；4 encoding→同一 "i"） | **节区级零差分** |
| __objc_doubleobj | 0x60=96B | 不变（A3 批已值集合零差分） | 维持 |
| __objc_arrayobj/arraydata | 48B/64B | 不变 | 维持 |
| 45 移交族选择器 | 在位 | **45/45 双侧在位**（nm _objc_msgSend$ 全集比对，见下） | 收敛 |

移交族选择器双侧在位清单（nm 比对全 OK）：badge-fade/layer 20（animationWithKeyPath:/
setDuration:/setFromValue:/setToValue:/addAnimation:forKey:/setTimingFunction:/
functionWithName:/valueWithCATransform3D:/setTransform:/setOpacity:/setWantsLayer:/
setCornerRadius:/setMasksToBounds:/setShadowColor:/setShadowOpacity:/setShadowRadius:/
setShadowOffset:/colorWithCalibratedRed:green:blue:alpha:/blackColor/setBackgroundColor:）、
badge-drawrect 7（bezierPath/moveToPoint:/lineToPoint:/stroke/setLineWidth:/
setLineCapStyle:/setLineJoinStyle:）、itp-nsimage 7（initWithSize:/lockFocus/unlockFocus/
width/height/setFill/bounds）、pasteboard 6（dataUsingEncoding:/allKeys/dictionary/
setObject:forKeyedSubscript:/setDataProvider:forTypes:/writeObjects:）、ghost-badge-trunc
4（mutableString/deleteCharactersInRange:/replaceCharactersInRange:withString:/size）。

## 三、构建与探针（沙箱 /tmp/batch11-b2/verify2，21:01 最新 repo 基线 + 本补丁）

| 步骤 | 结果 |
| --- | --- |
| 锚检（对最新 repo 基线） | `--check` 6/6 唯一命中（并行批 b1 @try 合入未触及锚区） |
| 生成 | 136 exports / 136 implemented / 0 placeholders |
| 构建 | node-gyp configure + make：0 error；**15 warning 全存量族**（逐条与本批代码无关；首版 3 条弃用告警 NSRoundLineCapStyle/NSRoundLineJoinStyle/NSCompositeCopy 已改等值现代枚举名消除）；产物 834,072B（基线 833,7xx 含 b1 并行变更 + 本批净增） |
| 导出面 | 136=136，与官方键集合一致 |
| intobj/fixups | 96B=96B；dyld_info intobj 8 fixup 行（4 bind+4 rebase）与官方同构 |
| probe-matrix-v2（Finder 650） | 256 叶 diff=1（环境噪声叶，与补强前探针 diff 集相同）；新 listWindows_live 叶 IDENTICAL |
| probe-matrix v1 | 248 叶 **diff=[]**（cursorPoint 本轮两跑恰同位；该叶为既有登记噪声） |
| pasteboard 参数面（13 形态） | 双 addon **逐字 IDENTICAL**（TypeError 文案/unsupported_format/零值对象/恒 true 族） |
| badge 建组状态（6 title 形态） | 双 addon **逐字节同**（badgeText/fillHex） |
| 二次应用 | /tmp/batch11-b2/verify3 fresh 副本二次演练：src/ax_native_mac.mm **逐字节一致**（sha 前 16 位 48425f685b924a81）；重复应用退出 3、已应用 --check 退出 0 |

## 四、与他域的边界登记（不扩权）

- **ZcPipCloseButtonView initWithFrame（0x726xx）**：colorWithWhite:alpha:(0,0.55)
  层背景路径——a4 移交清单"A2 PiP"中**未随本批徽章项收口的同族残项**（本批任务书
  只含徽章视图），保留 A2/PiP 面板域。
- **unsignedIntValue(0x78f04/0x8fc64)/deviceDescription/backingScaleFactor/
  invalidateShadow**：PiP 面板域显示链（deviceDescription→unsignedIntValue 取
  backingPixelDensity 族），保留 A2/A6。
- **presentationLayer（0x67d08）**：ghostRenderPng 的 nil 回落 model 分支——官方在位
  我方缺，a3 域残项（ghostRenderPng 本批未触碰），登记移交 A3/ghost 域。
- showTaskCompletionBadge/verified/startLegacyWithWindowId:width:height: 等
  official-only 选择器＝官方属性 getter/setter + NSAssert 机与自建结构差异（已由
  pip-methods-final 批登记的自建结构件/代中止日志形态），非缺口。

## 五、限制清单（如实）

1. **"md" 格式成功路径不可探**：begin(text,"md") 会写剪贴板（安全铁律禁触剪贴板），
   [S] 指令级承载（0x23090-0x230c8 放行 + 0x32b8 markdown UTI 入库）；text/html 成功
   路径同受铁律保护（批次10 pasteboard_provided 曾以备份/恢复探过，本批不复触）。
2. **徽章动画/测试面板首帧视觉无 NAPI 观测面**：completion-badge-scale/fade 与
   NSImage 绿帧均 headless 不可见（无泵宿主 commit 链不落，pip-methods-final 限制 2
   先例）——验收=反汇编形态+节区/选择器级；真机视觉验收项。
3. **ghostRenderPng 落盘配方未复现**：a3 批探针 7 的组域落盘序列在本批环境恒 false
   （双侧同形），badge 截断的像素级对照未取得；以 [S] 指令级等价+建组状态逐字节同
   收口。a3 域残项（presentationLayer 回落分支）一并登记（见四）。
4. **intobj 手工补发射的工程形态**：官方 4 条目=多 TU 各一对；我方=clang 一对+
  section 属性手工一对。字段集/编码指针/isa bind 逐位同构（含 ld 常量合并后 4 条目
  共用同一 "i"），但**成因是构建结构差**（单 .mm vs 多 .m），已注释留档于生成器；
  若后续上游同步改构建结构可回退为自然发射。
5. **会话线程归属**：官方会话构建在调用线程内联、写块经主队列同步；本仓
   RunOnMainThreadSync 承载写块（bare node 主线程=JS 线程内联执行，批次10 [E]
   先例），构建段已按官方移至主队列块外（调用线程）。
6. **并行批次基线漂移**：本批会话中 b1-compiler-batch11 于 21:01 合入 @try 补丁，
   全套演练/构建/探针已对最新基线重跑（首基线结果作废）；集成者按补丁锚断言保护
   直接对当前 repo 生成器执行即可。

## 六、安全声明

全程未真实注入输入、未触碰剪贴板（pasteboard 探针仅失败前路径：TypeError 与
unsupported_format 均在写块前返回）、未真实画窗（未调 pipStart/pipStartInteraction
TestPanel 任何建面板路径；ghost 探针仅状态面+RenderPng /tmp 沙箱路径）；listWindows
新用例只读活链。repo 侧仅写入交付物三件：batches/b2-residual-batch11.py、本 .md、
probe-matrix-v2.mjs 工具补强；未触碰 repo 生成器（主会话以 --check 验收后自行应用）。
