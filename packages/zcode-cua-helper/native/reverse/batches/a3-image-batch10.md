# A3 图像编码/截图管线域（批次 10，重启补跑）——a3-image-batch10.py

执行：A3 域专员（重启补跑，2026-11-21）。前任专员会话在用量限额事件中丢失，
本批回收其沙箱（/tmp/batch10-a3）遗留的补丁脚本与官方全量反汇编
（disasm/official-full.txt，8.2MB），对其中 17 锚逐条对官方反汇编复核：
**16 锚证据成立原样保留；1 锚（clickElementAtPoint 截图门控）与官方分歧已修正**；
另按重启任务书补 3 锚（not_trusted 早退门、@1/@0 字面量承载 ×3 组）。终稿
21 锚对当前 repo 基线（A1+A2+A4+A5+A6+A7 已合入态）全部命中。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer
  Use.app/Contents/Resources/ax_native.node`（3.19.1 种子；与 3.18.2 符号/strings
  零差分，直接继承）。
- 用法：`python3 batches/a3-image-batch10.py generate-mac-rebuilt.py [--check]`；
  锚缺失/非唯一退出 1；对已打基线重跑退出 1（无写入，逐字节幂等已演练）。

## 一、锚清单与证据（21 锚）

| 锚 | 内容 | 官方证据 |
| --- | --- | --- |
| A1-fwd | `EncodedImageData` 结构（bool ok@0x00 + string format@0x08 + string data@0x20）+ `EncodeImageData`/`EncodedImageToNapi`/`EncodeImage` 前向声明，替换 `AxEncodeImageDataBase64` 前向 | [S] 0x2b00c sret：0x2b030 strb wzr（ok=false）+0x2b03c/40/44 三条 q0 清零（双 string 成员）；析构 0x2b4d8 双 string |
| A2-fmt-default | captureWindowImage 缺省格式 SSO `"png"` | [S] 0x14c18-0x14c28：len=3 + `mov w8,#0x6e70; movk w8,#0x67,lsl#16`（字节 70 6e 67="png"）；argc<2（0x14b74 cmp#2）或 arg1 typeof≠4（0x14bf4）均走此 |
| A2-shape | captureWindowImage 出口 `{format:"png"\|"jpeg", data:base64}\|null`（旧稿折叠为裸 base64 字符串=形态差） | [S] 0x14e4c cbz→0x14ec0 napi_get_null；0x14e50-0x14e6c EncodeImageData→EncodedImageToNapi；0x14e9c CGImageRelease 在转换后 |
| A3-comment | pip-methods-final 段注释同步 | 同上 |
| A4-verified-comment | captureWindowImageVerified=入口无条件 null（null 桩即官方全量）；VerifiedAsync 参数域（argc≥3、arg0/1/2 number、arg3 string）失败=ResolvedNullPromise | [S] 0x150f4 全函数仅 napi_get_null；0x1519c-0x15398 逐 typeof 检查、0x153bc ResolvedNullPromise |
| A5-struct-head/tail | `EncodeImageData` 改结构返回：12MiB 仅上界（`cmp #0xc00,lsl#12` b.gt，去旧稿 `len>=0` 下界）、ok=true+format 标签（csel "png"/"jpeg" @0xa9f8d/0xa9f91）、base64 字母表 0xa9fb1；新增 `EncodedImageToNapi`（ok 位→null；create_object+set "format"@0xaad2d 后 "data"@0xaad34，vf_utf8_string::From）与 `EncodeImage`（0x3ecac/0x3ecb8 直通） | [S] 0x2b2e4/0x2b2ec-0x2b310/0x2b438-0x2b44c；0x410b4-0x41210；0x3ec94-0x3ecb8 |
| A6-icon-worker | `ApplicationIconWorker` 真 AsyncWorker 类（resource name="ApplicationIconWorker"@0xa8f29，vtable 0xb42d8，成员 pid@+0x80/result string@+0x88）；Execute 全链 autorelease pool 内 NSRunningApplication→iconForFile:→CGImageForProposedRect(32×32)→RGBA8888(bpr=128,0x4001)+插值 High(3)→EncodeImageData("png",1.0)；结果准入 ok 且 ≤32768B（0x2a1c4 cmp #8,lsl#12）；OnOK 空→null/非空→string；OnError→resolve null；入口 TypeError 后 napi_get_null（非 undefined）、nothrow new 失败→null（非 promise） | [S] 0x29d6c/0x29f80-0x2a1e4/0x2a29c-0x2a34c/0x2a480-0x2a4a0/0x835c-0x8450/0x856c/0x857c；[E] misc-review 探针 Finder 2508/Dock 2384/死 pid null 沿用 |
| A7-cep-head | clickElementAtPoint：`FreshAXIsTrusted()` 假 → 早退 `{ok:false,method:"not_trusted",pid:0}`（对象先无条件预填 no_element 形状 0xe548-0xe648，not_trusted 仅覆写 method 键）；真分支解析 arg3 boolean→wantScreenshot（缺省/非 boolean=false）、argc≥5 且 arg4 string→shotFormat（缺省 "png" 0xea34 SSO） | [S] 0xe920/0xe9b8-0xe9cc（Set method="not_trusted" 后 0xe9dc b 0xe524 返回）；0xe928-0xea44（0xe948 IsBoolean/0xe964 Boolean::Value/0xea0c IsString/0xea2c Utf8Value） |
| A8-cep-tail | press 循环后截图块：**门=仅 wantScreenshot**（前任稿 `pressed&&wantScreenshot` 系误读——0xec14 cbz w22=press 失败路径同样落入 0xec28，press 失败仍补截图）；AXWindow 属性→_AXUIElementGetWindow→__cxa_guard 惰性 dlsym CGWindowListCreateImage（CGRectNull/option 0x8/imageOption 1）→null 回落 CaptureWindowImageViaSC(wid,5.0,pid=0,"",lease 空,**rect=nullptr**[0xece8 mov x4,#0x0，修正前任 &shotRect])→EncodeImage(env,cg,shotFormat,**0.55**[0x3fe3333333333333])→非 null 才 Set("screenshot")→CGImageRelease；screenshot 键插入序在 ok/method/pid（预填键覆写不改序） | [S] 0xec28-0xed60 逐指令（0xec40 AXUIElementCopyAttributeValue/0xec54-64 类型校验/0xec74 GetWindow/0xedc1e "CGWindowListCreateImage"/0xed28 EncodeImage/0xed34 IsNull/0xed40 "screenshot"/0xed7c-0xeda8 终值覆写） |
| A9-fill-hex/rgb/stroke | 11 色会话调色板去 hex 字面量承载：`SessionFillRgbForId` 整数 RGB 直取 + `SessionFillForId` 运行期 `snprintf("#%02X%02X%02X")`（静态轮换缓冲）；GhostFillRgbForKey/GhostSessionStrokeForFill 消费点去 hex 往返 | [S] 官方全二进制 hex 颜色字面量 0 命中、`#%02X%02X%02X` 唯一@0xac878（GhostState fillHex 消费 0x6952c）；非 multi 字面 (31,140,255) 0x5dfb8-0x5e00c |
| A10-palette-py | 生成器 python 侧 `_palette_fnv_lines` 改发 `kSessionPaletteRgb[11][3]` 整数真值表（值仍单源 data/ghost-shared-constants.json） | 同上 |
| A11-env-set/comment | `AxEnvFlag` 真值集合 `{"1","true","on"}` → `{"1","true","auto","on","always"}`（tolower 后按长度分支比较） | [S] GhostCursorOverlayEnabled@0x5d2ac：0x5d3cc ___tolower 逐字符；0x5d490 '1'/0x5d510 0x6e6f "on"/0x5d4a0-4b4 "true" 0x65757274 与 "auto" 0x6f747561/0x5d534-538 "always"；[E] 双 addon 17 值探针（见三） |
| A12/A13-fromvalue-int | 涟漪动画 `fromValue @1.0→@1` ×2（scaleA/fadeA） | [S] 0x5fb6c/0x5fbc0 setFromValue: =intobj @1（0xb62d8）；toValue @3.5/@0.0=doubleobj 0xb6388/0xb6378 维持 |
| A14-keypulse-int | A4 批新合入的 keyPulse values/keyTimes 首尾元素 `@1.0/@0.0→@1/@0`（A4 逻辑不动，仅换承载） | [S] arrayobj 0xb63d8/0xb63f0 + arraydata 0xb6398/0xb63b8 引用：values=[intobj@1, 0.92, 1.03, intobj@1]、keyTimes=[intobj@0, 0.4, 0.75, intobj@1] |
| A15-fadevalue-int | focusFade 涟漪 `fromValue @1.0→@1` | [S] 0x62190 setFromValue: =intobj @1（0xb62d8） |
| A16-ghost-render-png | `ghostRenderPng` 桩（恒 false）→ 官方全量复刻：argc≥3/arg0 string/arg1,2 number→Int32；宽高各 ∈[4,4096]（0x679c8 `mov w8,#-0x1001`+cmn #0xffd/#0xffe 无符号窗检双侧核实）；OptionalSessionArg(3)；multi 位关→恒 "default"；组查未命中/groupLayer nil/screenIdx<0→false；渲染=NSBitmapImageRep(initWithBitmapDataPlanes:…NSCalibratedRGBColorSpace)→graphicsContextWithBitmapImageRep:→CGContext→ClearRect→TranslateCTM(w/2-pos)→presentationLayer（nil 回落 model）→renderInContext:；编码落盘=rep.CGImage→CFDataCreateMutable→CGImageDestinationCreateWithData(public.png)→AddImage→Finalize→writeToFile:atomically:YES，返回写盘布尔 | [S] 0x67518-0x67e74 全序列（0x67c5c/0x67c74/0x67cb8/0x67ccc/0x67ce8/0x67d08/0x67da0/0x67dc8/0x67dec-0x67e64）；[E] 双 addon 探针（见三） |

## 二、ObjC 字面量常量表定论（任务书第 5 项）

用参考编译+运行时反射实测布局（intobj 条目 24B={isa,chain,value@+16}、
doubleobj 16B={isa,value@+8}、`dyld_info -fixups` 解引用）后，官方四表全解码：

| 节区 | 官方 | 我方（本批后） | 定论 |
| --- | --- | --- | --- |
| __objc_intobj 96B | @1(0xb62d8)、@0(0xb62f0)、@0(0xb6308)、@1(0xb6320) | 48B：@0、@1（clang 去重） | 任务书"11 色真值表落点"推断**不成立**：四条目全为动画 from/to 整型字面量；我方差 @0/@1 一对=0x72e50 淡入动画（A4 移交，见五） |
| __objc_doubleobj 96B | 0.92、1.03、0.4、0.75、0.0、3.5 | 96B：同值集合（序不同） | **值集合零差分**（0.92/1.03/0.4/0.75 随 keyPulse 载体修正落位） |
| __objc_arraydata 64B | 2×4 指针表 | 64B | 字节级同构 |
| __objc_arrayobj 48B | values/keyTimes 两常量数组 | 48B | 字节级同构 |

11 色真值表的官方承载=整数 RGB 常量数据（无 hex 串），由 A9/A10 的
`#%02X%02X%02X` 运行期格式化对齐。

## 三、构建与探针（沙箱 /tmp/batch10-a3r）

- 生成器：21 锚应用→`--verify` 绿（产物 947,801B，136 exports/136 implemented）；
  对照 repo 干净基线+补丁=逐字节一致（sha256 前 16 位 40f9128ef120fe5b）；
  二次应用退出 1 无写入（幂等）。
- 构建：node-gyp configure + make Release/ax_native_mac_rebuilt.node 成功，
  829,624B；导出面 136/136，与官方键集合 diff=[]。15 条 warning 全为存量族
  （新增 `unused CgWindowLiveInfo` 来自 A6 批合入后基线，非本批引入——repo
  现存 src/ax_native_mac.mm 已无其调用点）。
- 探针（双 addon 交替，10 组 ALL SAME）：
  1. captureWindowImage 死 wid/坏参 10 形态；
  2. captureWindowImageVerified 7 形态（恒 null）；
  3. captureWindowImageVerifiedAsync 9 形态（恒 resolve null）；
  4. applicationIconPngAsync 死 pid+活 Finder 只读+坏参（str 长度/头尾
     片段+TypeError 文案）；
  5. clickElementAtPoint 仅 TypeError 面（安全铁律：本域前任曾误触真实
     AXPress，此后禁活坐标）；
  6. ghostRenderPng 参数域 18 形态（含 4/4096 界值双向）；
  7. ghostRenderPng 组域：pre-init→init→move settled→落盘（PNG IHDR 头一致）；
  8. ghostState fillHex 回归（RGB 表+运行期格式化后取值面不变）；
  9. ghostPaletteSelftest 全量；
  10. ZCODE_CUA_CURSOR_OVERLAY 真值 17 值（auto/always/TRUE/On/AUTO/ALWAYS
      双侧 true；yes/2/X1/x/" 1"/""/1x/false/0 双侧 false）。

## 四、符号计数（任务书报告项）

- 真缺失→本批补齐（官方独有符号 19 项中）：EncodeImage / EncodeImageData /
  EncodedImageData(结构+析构) / EncodedImageToNapi / ApplicationIconWorker×4
  （OnOK/Execute/OnError/析构）/ ApplicationIconPngAsync 入口形态 /
  GhostRenderPng / GhostCursorOverlayEnabled 真值集 / ghost_motion::
  SessionFillForId 承载（RGB 表+运行期 hex）= **12 项**；
- 形态修正（符号已有、形态差收口）：CaptureWindowImage 出口 {format,data}、
  缺省 "png"、12MiB 上界、Verified/VerifiedAsync 注释登记、clickElementAtPoint
  not_trusted 门+截图管线、字面量承载 @1/@0×4 组 = **6 处**；
- 已实现（本批前已在，无需动）：InspectPngContent（含 public.png 门/统计键
  dominantColorPixelCount/distinctColorBucketCount/maxChannelRange 等——
  misc-review 批已全量在位）、CaptureWindowImageViaSC、ImageIO 真调用路径
  （InspectPngContent 的 CGImageSourceCreateWithData→GetType→GetCount→
  CopyPropertiesAtIndex→CreateThumbnailAtIndex 与官方逐点同构）；jpeg/jpg/
  public.jpeg/public.png 格式族已全在位。任务书"我方 NSBitmapImageRep 替代=
  登记分歧"前提**不成立**：官方 ghostRenderPng 编码尾段（0x67c5c-0x67dd0）
  同样走 NSBitmapImageRep→graphicsContextWithBitmapImageRep:→CGImage→
  CGImageDestination；A16 落位后双侧唯一 NSBitmapImageRep 消费点同构，分歧消除；
- net.daringfireball.markdown/md：非本域缺口（ProvidedPasteServeData 剪贴板
  域防御分支已在位）。

## 五、遗留与他域移交登记

- **A4 Ghost**：①淡入动画 `-[… fade 0→1]`@0x72e50-0x72eb8（CABasicAnimation
  keyPath cfstring 0xb5bb8、duration 0x2(0x3fc99…)、setFromValue:=intobj @0
  (0xb6308)→setToValue:=intobj @1(0xb6320)）——补齐后 intobj 96B 节区级零差分；
  ②RebuildGroupBadge@0x5f1xx：mutableString/deleteCharactersInRange:/
  replaceCharactersInRange:withString:/size 选择器族（0x5f21c-0x5f2a8）。
- **A2 PiP**：-[ZcPipController startLegacyWithWindowId:width:height:]@
  0x817dc-0x818a8 的 initWithSize:/lockFocus/unlockFocus/width/height
  （NSImage lockFocus 绘制路径）。
- **剪贴板域**：PasteboardBeginProvidedPaste 的 dataUsingEncoding:@0x231e8 /
  allKeys@0x232f0。
- **TCC 内不可探面（[I] 登记，待真机授权环境）**：captureWindowImage 成功面
  {format,data} 实值、clickElementAtPoint screenshot 键实值（成功分支需屏录
  授权+真实窗口）、VerifiedWindowCaptureWorker 成功面、12MiB 超限拒绝面、
  ApplicationIconWorker >32768B 弃用面（合法图标均远小于阈值）。

## 六、安全声明

全程未真实截屏写盘（captureWindowImage 仅死 wid/坏参=恒 null 面）、未向真实
窗口注入输入（clickElementAtPoint 仅 TypeError 面）、未触碰剪贴板；
ghostRenderPng 写盘仅限 /tmp/batch10-a3r/probe 沙箱路径。repo 侧仅写入
batches/a3-image-batch10.py 与本 .md 两个文件，未触碰 repo 生成器（主会话
以 --check 验收后自行应用）。
