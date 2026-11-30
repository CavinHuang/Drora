# misc-review 批次对照清单（杂项与复核修正，2026-11-20）

域负责：①复核遗留 2 项行为修正 ②ImageIO 编码/统计面 ③诊断码词表 ④OS 版本探测门 ⑤三 env 键。
官方= `~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原引 b169b8dc/3.17.2 为旧基准）。补丁=`batches/misc-review.py`（16 锚，assert→替换→写回）。
本批只改生成器本域段；真生成器/真 .mm/真 build 未动（演练在 /tmp/misc-review-cua 独占副本）。

---

## ① 复核遗留 2 项行为修正

### ①a ghostMoveTarget 从 shown=true 组发起 → 立即置 false 并全程保持【复现+已修】

- 复核脚本：`/tmp/misc-review-probe/probe.mjs`（双 addon 隔离进程同序列）：
  `ghostInit → ghostMove(300,300) → [确认 shown=true] → ghostMoveTarget(1000,800,1,0) →
  即时读 ghostState → 120ms×6 采样 → +900ms 终态`。
- 官方结果（official.json）：`afterMoveShown:true / mtRet:true / immediateShown:false /
  immediateDefault:false / immediateIdle:1 / immediateOccl:0 / immediateFb:0`；
  6 个中途采样 `dShown:false` 且 `animating:true`；终态 `shown:false, endX:1000, endY:800,
  animating:false`。与 ask 所引 ghost4.cjs 两次复现一致。
- 修复：`Mac_ghostMoveTarget` 在组赋值处新增 `g.shown = false;`（[E] 注释含探针数据）。
- 修后对照（同脚本 rebuilt.json）：即时/全程/终态逐字段一致；仅 midSamples[4]/[5] 的
  x/y 差 ≤20px——16ms 泵相位差的既有容差（ghost_animation.md 同款，非本批回归）。

### ①b typeTextGlobal 在途 busy 门【复核=官方无可观测门；按 [S] 结构落地】

- **行为复核（本 ask 官方侧，全部安全样本）**：
  1. `probe.mjs`：`typeTextToPid(999999,'x')`（死 pid，无投递）在途 → `typeTextGlobal(42)`
     = throw TypeError；promise settle 后 = throw。两轮同形。
  2. `probe-busy2.mjs`：`'x'×1024` worker **实测在途 ~519-591ms**（官方真跑投递循环），
     调用后同步连发 200 次采样 + 微任务 + setImmediate 采样，8 轮共 216+ 样本
     **全部 throw，0 次 gate-false**。
  3. `probe-hold.mjs`：`holdKeyToPid(999999,'a',3s)` 挂起期间 10 采样 typeTextGlobal 恒
     throw（typeTextToPid 恒 promise-false=既有 hold 门）。
  → **ask 所述「worker 在途时 false，完成后恢复」在官方 JS 可观测面不成立**（见限制 1）。
- **二进制事实（[S]，otool -tV）**：门存在于机器码——
  `TypeTextGlobal@0x21f04 / PressKeyGlobal@0x22664 / KeyDownGlobal@0x26590 /
  KeyUpGlobal@0x26a78` 均 `try_lock(0xbb000+0xc00)`，失败→`0x221bc` 置 w25=0→返回
  false；成功后 `lock(0xbc0)` 内读 `0xe72`（0x21f0c-0x21f2c）→投递→`unlock(0xc00)`
  （0x22200）。`InputWorker::Execute@0x47ab4` 同把 try_lock（失败→"input_busy"）并持锁
  跑完整投递循环（chunk 间 sleep_for 0x7a1200=8ms）。竞态窗口只在另一线程持锁时打开；
  安全探针面（死 pid worker + 单 JS 线程）观测不到。
- **实现**（结构对齐，观测零差）：`g_inputPostMutex`（0xc00 同构）+ `g_inputStateMutex`
  （0xbc0）+ 四面 try_lock→false 门与锁内 0xe72 读；0xe72 读取位置从「校验后」前移至
  「长度检查后」（官方序；两 false 路径不可区分，观测等价）。
- **附带新发现【已补】**：四面在 string 校验后还有
  `AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt:false})` 信任门
  （TypeText@0x21cc4-0x21d28 / PressKey@0x22648 / KeyDown@0x26574 / KeyUp@0x26a5c），
  不信任→false。探针环境受信任不可观测；未信任环境为真实行为差，本批补齐 `AxTrustedNoPrompt()`。
- 修后对照：rebuilt 侧 busy2（gateHits 0/全 throw）、hold（逐行同 official）✓。

## ② ImageIO 编码/统计面

### 符号面（nm -p 官方）

- 8 函数：CGImageSourceCreateWithData / CreateThumbnailAtIndex / CopyPropertiesAtIndex /
  GetCount / GetType + CGImageDestinationCreateWithData / AddImage / Finalize
  （ask 记 7，实测 8）；5 常量：kCGImageDestinationLossyCompressionQuality /
  kCGImageSourceCreateThumbnailFromImageAlways / ThumbnailMaxPixelSize /
  CreateThumbnailWithTransform / ShouldCacheImmediately。
- 消费函数（adrp+add 扫描）：`InspectPngContent@0x8fe4`（Source 族）、
  `EncodeImageData@0x2b00c`（Destination 族；调用方 CaptureWindowImage@0x14e60 /
  ApplicationIconWorker::Execute@0x2a118 / EncodeImage@0x3ecac /
  VerifiedWindowCaptureWorker@0x435e4）、`GhostRenderPng@0x67518`（直调）。
- 格式族（strings 0xa9f8d-0xa9fa6）：`png`/`jpeg`/`jpg` + UTI `public.png`/`public.jpeg`；
  EncodeImageData 语义：`"jpeg"`/`"jpg"`→public.jpeg（lossy，quality 双参），
  其余（含 "png"）→public.png。**二进制无 "md" 格式字面量**（ask 所述 md 未检出）。

### InspectPngContent 全量实现（替换 null 桩；旧注释「普通合法 PNG 亦 null」勘误——
v1 探针只喂过垃圾参，合法 PNG 官方返回 11 键统计对象）

- 管线（[S] 逐地址见生成器注释）：TA 门（仅 uint8/uint16）→ 元素数∈[33,0x4000000] →
  CGImageSourceCreateWithData → type==public.png → count==1 → props 宽高∈[1,0x20001)
  且 w≤0x4000000/h → 缩略图（maxPixelSize=64 四键 options）→ 缩略 W/H∈[1,64] →
  RGBA8888（0x4001）+BlendMode Copy+插值 Low 渲染进 vector 缓冲 → 逐像素：
  A<16 跳过；反预乘 (c*255+A/2)/A min 255；r5g5b5 桶；unordered_map<uint16,uint32>；
  逐通道 min/max → 11 键对象（官方 Set 顺序）。
- [E] 对照（`/tmp/misc-review-probe/pngs/` 自建图，双 addon 逐字段 diff=0）：
  red1x1 `{1,1,1,1,1,1,1,1,0,0,255}`、transparent1x1 `{visible:0,dominant:0,min:0,max:0}`、
  alpha100 `{min:10,max:31}`（(10*255+50)/100=26→min 链 10 ✓）、alpha15（A=15<16→
  visible:0）、w33、grad64 `{sample 64x64, distinct:1536, dominant:4, range:252}`、
  two100x50（缩略 64x32, distinct:496, dominant:68）、grad200x100（64x32）；
  jpeg→null、w131073（>0x20000）→null、overpx(8192×8193)→null、garbage32/33→null、
  noarg/string/null/plainObj→null、Uint16Array(64)→null。

### applicationIconPngAsync 官方路线（返回面勘误：官方返回 base64 字符串，非 Buffer）

- [S] `ApplicationIconWorker::Execute@0x29f80`：pid→NSRunningApplication→`bundleURL.path`
  （nil→null）→`[NSWorkspace sharedWorkspace] iconForFile:`→
  `CGImageForProposedRect(32x32)`→RGBA8888 32x32（bpr=128，0x4001）+插值 High(3)→
  `CGBitmapContextCreateImage`→`EncodeImageData(img,"png",1.0)`。
- [S] `EncodeImageData@0x2b00c`：scale=min(1920/max(w,h),1)→整 floor max(1,·)；同尺寸
  Retain 直用否则重采样；jpeg/jpg→public.jpeg+quality（CFNumber double）否则 public.png；
  Finalize 后长度>12MiB（0xc00<<12）→失败；**尾段 base64**（字母表 0xa9fb1，'=' 补位）。
- [E] 官方探针：Finder(721)→string len 2508（"iVBOR…"=32x32 PNG base64）；Dock(716)→
  2384；pid 705（无 bundle）→null；0/999999→null。
- 修后对照：Finder/Dock 双侧 **sha256 前 20 位逐字节一致**（e0019797…/713308fd…），
  705/0/999999→null 同。编码器（CGImageDestination 路线）字节级复刻达成。

## ③ 诊断码词表（全量提取+挂载裁决）

- 提取（`strings -a | grep '^[a-z][a-z0-9]+(_[a-z0-9]+)+$'`）：去 napi_/sqlite3_/系统
  前缀后 **129 个域词元**（全表见官方 strings，本 md 列差集与挂载裁决）。
- 生成器字面量↔官方词表 diff（python 全字面量扫描）：生成器独有 6 个，其中 4 个为
  **AxErrName 表拼写偏差**（真修正点）：
  - `parameterized_attribute_unsupported`→官方逐字 `parameterized_unsupported`
  - `not_enough_precision`→官方逐字 `precision`
  - `notification_registered`/`notification_not_registered`→**官方表无此两用例**
    （官方表 13 名+failure：api_disabled/invalid_element/cannot_complete/not_implemented/
    no_value/action_unsupported/attribute_unsupported/illegal_argument/invalid_observer/
    parameterized_unsupported/precision/notification_unsupported/failure），
    两错误码走 default `"failure"`。
  其余 2 个（`pip_stop_all`、`s_1`）为注释内引用非码面（pip_stop_all 是 PipLog 的
  reason [I] 标注、s_1 是分隔符测试样例）——无改动。
- 未接码挂载裁决（adrp+add 扫描→消费函数）：
  | 码 | 官方消费函数 | 生成器对应面 | 裁决 |
  |---|---|---|---|
  | deadline_exceeded | CaptureAppDiagnostic@0xaa67a | 恒 null 桩（授权前） | 路径未实现，登记 |
  | focus_mismatch / presentation_unavailable | ActivateAppFrameSurface | 全 invalid_target 桩 | 深层激活路径未实现，登记 |
  | windowserver_frontmost | PipVerifyInitialHitSurface | **本批随 LIVE_NATIVE 钩子实现**（恒 false 形态） | 已挂 |
  | async_required | BeginBackgroundWindowInputDetailed | 12 键 invalid_target 形状 | 探针形状已一致，无新挂点 |
  | worker_queue_failed | QueueBackgroundInput | 同上 | 登记 |
  | event_allocation_failed / event_source_unavailable | BackgroundInputWorker::Execute | 后台 worker 深层未复刻 | 登记（inventory 第 8 条同源） |
  | input_expired / worker_error | InputWorker::OnError/Execute | Verified 族错误面 | 无安全可触发路径，登记 |
  | capture_lock / capture_mutex_wait / accessibility_check | （无直接 adrp+add 代码引用） | — | 未定位消费点，登记待后续批次 |
- 既有码拼写核对：input_busy/cancelled/rejected/text_too_long/invalid_target/
  session_busy/invalid_key_chord/skylight_unavailable/definitely_unsent/missing_symbols
  等与官方逐字一致（diff 空侧）。

## ④ OS 版本探测门【登记死代码面，不实现】

- strings：`os_version_check.c`、`/System/Library/CoreServices/SystemVersion.plist`、
  `ProductVersion`；符号 `__isPlatformVersionAtLeast(0x92cb8)`、
  `__isPlatformOrVariantPlatformVersionAtLeast(0x92e50)`、`__initializeAvailabilityCheck`
  （0x92e48/0x930c0）。
- **消费方扫描（本 ask）**：全 __TEXT 无任何 `bl` 到 0x92cb8-0x93100 区间（0 命中）；
  指针引用仅存于符号表/chained-fixup 区（0xc5ca8-0xc5cd8）。`__DATA_CONST,__mod_init_func`
  4 项均为常规 `__GLOBAL__sub_I_*.mm`（ax_macos/background_input_macos/ghost_cursor/
  pip_window 的 ObjC 类注册），不含 availability 探测。
- 结论：探测机械为编译器/链接器随件（availability 检查 runtime），**无消费分支**——
  与 inventory-cleanup.md 第 9 条登记一致，本批以 0 调用点证据加固，不写死代码。

## ⑤ 三 env 键（+第 4 键附带核对）

- 读点（adrp+add 扫描）：`ZCODE_CUA_CURSOR_OVERLAY`→GhostCursorOverlayEnabled@0x5d324；
  `ZCODE_CUA_GHOST_CAPTURE`→RebuildScreenWindows@0x6e438；`ZCODE_CUA_LIVE_NATIVE`→
  Init@0x41cc + RegisterPip@0x8e274；`ZCODE_CUA_PIP_DEBUG`→PipLog（已接）。
- **CURSOR_OVERLAY【实现】**：[E] 官方探针（每值独立进程）：
  `1/true/on/TRUE/On→ghostState().enabled=true`（ghostInit 前）；`0/yes/""/2/X1/x/" 1"→false`。
  → InitAll 入口 `g_ghostEnabled = AxEnvFlag(...)`（{"1","true","on"} 忽略大小写）。
  修后对照：9 值全同 official。
- **LIVE_NATIVE【实现】**：[E] 官方探针：值=="1"（精确；true/on/0/""/2 均 136 基面）→
  导出面 136→152，**+16 PiP 测试钩子**：pipEvaluateDoubleClickActivation /
  pipGetLiveLegacyCaptureDiagnostics / pipGetStackTargets / pipGetWindowBounds /
  pipMoveInteractionTestPanelToPoint / pipSampleInteractionOwnershipAtPoint /
  pipSetLiveLegacyCaptureDelay / pipSimulateForeignContinuationPassThrough /
  pipSimulatePersistentCaptureFailures / pipSimulateSyntheticAdmissionTimeoutFencing /
  pipSimulateSyntheticReservationInterleaving / pipSimulateTimeoutDrainRecovery /
  pipSimulateUserInputDisableReleaseRace / pipStartInteractionTestPanel /
  pipVerifyInitialHitSurface / projectFrameContentForTest。
  16 面垃圾参形态全探（probe-live/live2/etype）并按形实现（恒值/TypeError 文案逐字）。
  修后对照：导出名集双侧相等（136/136、152/152），16 面×3 形态 0 diff，
  TypeError 类别+文案逐字同。
- **GHOST_CAPTURE【登记不实现】**：[E] `GHOST_CAPTURE=1` 前后 ghostState 全键同形
  （move 后 occl/idle/misses 不变，600ms 采样）；ghostState 无 capture 键，setCapture
  写入面无 JS 读出——消费点（RebuildScreenWindows 遮蔽采样）在本探针面不可观测。
  按「无消费方行为分支不写死代码」登记。

---

## 演练验证（本 ask 全部执行于 /tmp/misc-review-cua 独占副本；真文件未动）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 1 打补丁 | `cp 真生成器 → python3 batches/misc-review.py` | 16/16 锚全中（exit 0） |
| 2 生成 | `python3 generate-mac-rebuilt.py` | `136 exports, 136 implemented, 0 placeholders` |
| 3 编译 | `node_modules/.bin/node-gyp configure && node-gyp build ax_native_mac_rebuilt`（node 24.14.0/node-gyp 12.4.0；副本 binding.gyp include_dirs 指真仓 node-addon-api + 增 `-framework ImageIO`——官方 otool -L 显式链 ImageIO，真 binding.gyp 未动，见限制 6） | SOLINK 成功 634KB；10 条告警全部为既有面（unused-function 族/NSWindowDelegate/reorder-ctor/cgOnscreen），本批新增代码 0 告警 0 错误 |
| 4 ①a 对照 | probe.mjs 双侧 + python diff | 即时/全程/终态 shown 逐字段一致；仅 mid[4]/[5] 坐标 ≤20px（16ms 相位，既有容差） |
| 5 ①b 对照 | probe-busy2/probe-hold 双侧 | gateHits 0/全 throw、hold 期 ttp promise-false——与官方逐行同 |
| 6 ②对照 | probe.mjs inspect 20 形态 | 逐字段 0 diff |
| 6b ②对照 | probe-icon2 Finder(721)/Dock(716) | base64 sha256 双侧一致；705/0/死 pid null 同 |
| 7 ⑤对照 | probe-env/env2 ×9 值 + exports 集 + probe-live/live2/etype 16 面 | 全部 0 diff |
| 8 回归 | probe-matrix.mjs（v1，49 面） | 248 叶 1 diff=cursorPoint 真鼠标位置（两次运行间移动，环境噪声非代码差） |
| 9 回归 | probe-matrix-v2.mjs（组1-4，pid 705） | **641 叶 0 diff** |
| 10 ghost 回归 | probe-ghost-final（motion/geometry/palette selftest + mtFresh） | 全部 IDENTICAL |

## 限制与未验证项（limitations）

1. **①b ask 前提与实测矛盾的处理**：ask 称「typeTextToPid worker 在途时 typeTextGlobal
   false，完成后恢复（瞬态门非恒差）」为 verified 级；本 ask 三套官方探针（216+ 采样，
   含确认 ~520ms 在途 worker）均未观测到该门。落地方案=反汇编 [S] 结构（try_lock 门+
   AX 门）而非可观测门——若按 ask 字面实现可观测门，将与官方行为（throw）相反造成回归。
   已按「取证优先」处理并在本 md 留痕。
2. **typeTextToPid 异步时序差（既有，非本批引入）**：官方 worker 在途 ~520ms（chunk 间
   8ms sleep + 异步 worker），自建为同步投递（~0.5ms resolve）。observable 面（promise
   值/门形态）双侧一致，纯时序差属 ToPid worker 域待后续批次（InputWorker 深层）。
3. **InspectPngContent 边界**：多帧 PNG（GetCount>1）、Uint16Array 字节重解释成 PNG、
   >64MiB 输入等极端面未逐一行为探针（按 [S] 反汇编照抄）；probe 覆盖 20 形态。
4. **16 LIVE_NATIVE 钩子仅形态级**：恒值/TypeError 文案与官方逐字同，深层方法体（测试
   面板/模拟器真实行为）未取证——属 PiP 域 fixture 债（inventory 第 10 条），本批把
   「导出面缺席」差消为零，深层留待 PiP 批。
5. **AX 信任门/未信任环境**：探针机受 TCC 信任，false 路径不可观测（[S]-only）；
   「len 窗口 [33,0x4000000] 对 uint16 按元素计」的解读按反汇编 (len-0x4000001) 窗推定。
6. **真 binding.gyp 未补 `-framework ImageIO`**：演练副本已验证需要（本机 ApplicationServices
   伞未透传 ImageIO 链接）；真文件改动留集成者随补丁一并落（或经 ports 批），本批 python
   补丁仅含生成器侧。
7. **GHOST_CAPTURE/capture_lock/capture_mutex_wait/accessibility_check** 消费点深层
   未定位/不可观测，登记未实现（③④⑤ 各节）。
8. cursorPoint v1 矩阵 1 叶差为真鼠标位置采样噪声（双侧先后运行），非代码差。
