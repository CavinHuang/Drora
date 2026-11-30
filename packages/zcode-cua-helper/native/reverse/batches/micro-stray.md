# 微分歧与杂散终结（micro-stray）——取证与对照清单（批次 7，2026-11-21）

官方样本：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（sha256 `a468e3b1…c27cb5d`，3.18.2 发行物，本批复核 shasum 一致）。自建基线：真生成器
14159 行（未触碰，md5 与演练基线副本一致复核）→ 本批补丁后演练生成器 14386 行
（.mm 14315 行）；基线二进制 838,936B（仓内 2026-11-21 10:17 产物）/同环境未打补丁
重建 838,824B → 本批演练产物 **846,136B，编译 0 error**。
补丁：`batches/micro-stray.py`（22 锚块，assert 唯一→替换→写回，重复执行 exit 2）。
全链演练 `/tmp/micro-stray-verify/`（fresh 基线→22/22 全中→生成 136 exports→node-gyp
编译→双 addon 对照）。标注：[S]=strings/反汇编逐字（含地址，反汇编底稿
`/tmp/stray-closeup/official-full.asm`，otool -tV 全量）；[E]=本 ask 双 addon 实测；
[I]=按证据族推断。

活靶说明：本轮 ps 实况 Finder=650 / ZCode=1184（renderer 1204）；705/721/91805 均已死，
凡历史文档引用处按 650 等价替换靶执行。

---

## 1. 域 ①：活靶残留 2 格 ["x"] diff 定性——**环境态，证伪，无需修复**

### 1.1 复现与差格定位 [E]

`node probe-matrix-v2.mjs <addon> out.json 650`（本轮活靶 Finder 650）：
官方×3（off1/off2/off3）+ 自建×3（reb/reb2/reb3）独立进程。候选差格恰好落在两个
`["x"]` 参格（与 ask 指认一致）：

| 格 | off1 | reb | 官方自跑稳定性 |
| --- | --- | --- | --- |
| `G2/listApplications/["x"]` | sample[2](dev.zcode.app) active=**true** | active=**false** | off1↔off2 同值；offA↔offB（终轮双跑）**自差** |
| `G2/screenCaptureProbeWindows/["x"]` | count=**2**（首窗 Window Server 菜单栏） | count=**13**（首窗 控制中心） | off1↔off2 同值；offA↔offB（终轮双跑）**自差** |
| `G2/captureApp/[650,null,null]` | 全 JSON 差 | 全 JSON 差 | 官方自差（AX 树活值波动） |
| `G2/elementAtPoint/[400,300]` | 元素(bounds 逐跑变) | 某几轮 null | 官方自差（bounds 活值） |
| `G4/clickElementAtPoint/[1,2]` | pid=1184 | 某轮 pid=8786 | offA↔offB 自差 |

### 1.2 同刻对照证伪（决定性证据）[E]

跨进程差格全部在**同进程同刻双 addon 交替调用**下归零：

```
screenCaptureProbeWindows("x") ×4 轮（700ms 间隔）：off=2/2/2/2 reb=2/2/2/2 identicalJSON=true ×4
（另一时段交替独立进程 ×3：off=13/13/13 reb=13/13/13——控制中心窗簇时段性开合，双侧同刻同集）
listApplications("x") ×3：identical=true ×3（active 位=调用时刻前台应用，跨进程时段差）
elementAtPoint(400,300) ×3 + 交错（reb/off captureAppAsync 前后）×5：全同（AXOutline@650 或 AXGroup@1184 同刻同值）
clickElementAtPoint(1,2) ×3：{"ok":false,"method":"ax_error","pid":1184} 双侧逐字同 ×3
```

中途反例排查（记录防复发）：单进程 bisect 曾现「reb 侧 captureAppAsync(650) 后
elementAtPoint 恒 null」疑似状态毒化——交错对照证伪（同刻官方同值，null 为桌面元素
时段性消失的环境态，非实现差）。

### 1.3 终局矩阵定性 [E]

补丁后（§4 演练产物）重跑：offA/offB/new-reb 三份 253 叶——**官方自差集 =
{captureApp, elementAtPoint, listApplications["x"], screenCaptureProbeWindows["x"],
clickElementAtPoint[1,2]}；候选差格 5/5 全部 ⊆ 官方自差集，稳定差=0**。
结论：两 ["x"] 格=环境态（前台应用标志位翻转 / 屏上窗集开合），历史同类
（focus-guard-bg-worker.md V5「官方二次自跑复现=环境漂移」）判定维持，无可修真差。
本域唯一行为级修复=§2/§3 按「行为和实现一致」指令落地的结构/保真面补齐。

## 2. 域 ②：U 符号杂散——按官方符号表补（S1-S4、S6-S10）

nm -p 双侧 U 集：官方 490 / 旧自建 438。调用点映射（otool 全量反汇编逐符号 grep
`symbol stub for:`）后分域处置：本域实现 9 项（下表），域外登记（§2.2）。

### 2.1 已实现（补丁 S1-S4/S6-S10，全部 [S] 定位+[E] 回归）

| 补丁 | 官方证据（地址） | 落位 U 符号 |
| --- | --- | --- |
| S1 LiveFrontmostPid | 0x288d8 全函数：GetFrontProcess(&psn)（0x288f8）≠noErr→NSWorkspace 回落；==noErr→GetProcessPID（0x2894c）≠noErr 或 pid≤0（0x28958）→回落；否则直返（0x28960）。旧实现仅 NSWorkspace 单腿 | `_GetFrontProcess` `_GetProcessPID` |
| S2 CFStringToStd | 0x2b774 全函数：len/maxBytes 双钳 0x40000（0x2b7a4/0x2b7bc csel）；≤1 字节空串（0x2b7c4）；缓冲 (maxBytes\|7)+1（0x2b800）；CFStringGetBytes 六参（0x2b874）；resize(used>0?used:0)（0x2b87c bic）。旧实现 GetCStringPtr/GetCString 双段 | `_CFStringGetBytes` |
| S3 per-pid 捕获互斥 | 0x2e6f8-0x2e7e4：表 mutex(0xb80)+unordered_map<int,shared_ptr<timed_mutex>>(0xbc070) emplace/缺省建（0x2e728/0x2e738-0x2e760）；表锁即释（0x2e7bc）；unique_lock **defer_lock** 引用后 try_lock_until(deadline)（0x2e7cc→t 0x37314 steady 实例化）失败→0x2ea20 超时空快照；now 复验（0x2e7dc）；空互斥→__throw_system_error(EPERM,"unique_lock::try_lock_until: references null mutex")（0x2f7c8，字面 0xaa25f）；unlock 4 出口（0x2f72c/0x2f89c/0x2f950/0x2f9a8）。配套官方 t 符号 0x1688（表 dtor）/0x372d0-0x37310 | `_ZNSt3__111timed_mutexC1/D1/6unlockEv`【勘误于批次 8·recheck7：「+lockEv 伴生」勘误删——官方 U 集实测无 4lockEv（defer_lock 路径不引 lock()），整合产物同无，落位三件】 |
| S4 clickAtPoint 实况修饰键 | 0x1a7a0-0x1a80c：ParseModifierFlags(第5参) 非零短路（0x1a7a8 cbnz）；结果 0 且串非空→恒 0（0x1a7c4）；第5参缺/空→`CGEventSourceFlagsState(0)&0x9e0000`（0x1a800-0x1a80c——fn\|cmd\|alt\|ctrl\|shift 五位掩码）实况修饰键并入每个 down/up 事件 SetFlags（0x1a92c cbz 非零门）。旧实现缺参恒 0 | `_CGEventSourceFlagsState` |
| S6 nothrow worker 契约 | U `__ZnwmRKSt9nothrow_t` 16 站点（ApplicationIconPngAsync/CaptureAppAsync/OpenApplicationInBackgroundAsync(+block)/CaptureWindowImageVerifiedAsync/DragAsync/PasteboardAwaitProvidedRead/HoldKeyGlobalAsync/Queue×4/PipStartVerifiedAsync×2）；分配失败面 CaptureAppAsync=0xbc18 End+resolve null。本批落地 3 个 *Async 入口（captureAppAsync/openApplicationInBackgroundAsync/applicationIconPngAsync），Queue* 族同步链无 worker 分配点——登记（§5 限制 3） | `__ZnwmRKSt9nothrow_t` `__ZSt7nothrow` `__ZdlPvRKSt9nothrow_t`（伴生） |
| S7 StoreToken 计数 | 0x38620：表 mutex(0xb80) 内全局 u64 计数器(0xbbe90) 自增+CFRetain；token="axh-"+to_string(u64)（0x3864）+insert(0,"axh-")（0x38678）。本仓 append-only 注册表 size 与官方计数器序列恒同，u64 重载承载 | `__ZNSt3__19to_stringEy` |
| S8 parentProcessPid sysctl | 0x1fa8-0x200c：argv[0] int32 ≤0/缺→-1（0x1fac b.le）；mib={1,14,1,pid}（字面 0xa4e60 原始字节 `01000000 0e000000` 本 ask python 直读+0x1fc0 stp）；648B kinfo_proc（0x288）；失败/0 字节→-1（0x208c fmov #-1）；成功→0x270 槽 4 字节 sign-extend（=本 SDK kp_eproc.e_ppid）。旧实现恒 -1 桩。[E] 无参双侧 -1；**off(650)=1、reb(650)=1；off(1184)=1、reb(1184)=1**（launchd 父 pid 实值对齐） | `_sysctl` |
| S9 ViaSC 块 weak 捕获 | block_invoke 族 0x40050-0x40080：块 +0x38 槽 weak_ptr → `__shared_weak_count::lock`（0x40078）→ cbz 空=块过期静默跳过（0x40080）。本批 waitWeak 化 4 块（外层 dispatch_async/completionHandler/frameHandler/errorHandler/startCapture 完成块），入口 lock+空返 | `__ZNSt3__119__shared_weak_count4lockEv` |
| S10 焦点锁信任门 | BeginFocusLockedDetailed 0x5a330：**裸 AXIsProcessTrusted()**（非 WithOptions 变体）；前置 0xbc208 字节==1→"session_busy"（既有）。旧实现 WithOptions(nullptr)。[E] v2 矩阵 beginBackgroundWindowInputDetailed 全形态双侧一致保持 | `_AXIsProcessTrusted` |

> **【批次 7 整合裁定（2026-11-21）】** 上表 S9 行的五个 viaSC 锚块（S9-viasc-weak-decl/
> outer-block/completion-block/handler-blocks/startcapture-block）在整合序（sck-frame-stream
> 先合）下**弃用不并入**：批次 sck-frame-stream E3 已整域重写 CaptureWindowImageViaSC
> （0x3e5a4 官方反汇编逐块全量），其 weak 捕获证据比本批 S9 更精确——官方仅**帧/错/启
> 三块**弱捕获 shared_ptr（0x3fa24/0x3fa8c/0x3fc1c 弱计数 +1，lock 升强 0x40078/0x4048c/
> 0x405e4），外层 dispatch_async 块（0x3f4bc）与内容完成块（0x3f634）官方持强引用；
> S9「五块一律 waitWeak 化」系由 0x40050-0x40080 单族证据的外推 [I]，两块强持形态以 E3
> 定谳为准。S9 的 U 符号目标 `__ZNSt3__119__shared_weak_count4lockEv` 已由 E3 的
> weakWait.lock() 落位（整合产物 nm 实测在场），域效果不损失（同批次 6 stray-closeup
> S6 弃用先例）。其余 17 锚（S1-S8/S10 及配套）全数并入。

U 落位实测（演练产物 vs 同环境基线，本 ask）：

```
added by patch（15）：_AXIsProcessTrusted / _CFStringGetBytes / _CGEventSourceFlagsState /
_GetFrontProcess / _GetProcessPID / __ZNSt3__111timed_mutex{4lockEv,6unlockEv,C1Ev,D1Ev} /
__ZNSt3__119__shared_weak_count4lockEv / __ZNSt3__19to_stringEy / __ZSt7nothrow /
__ZdlPvRKSt9nothrow_t / __ZnwmRKSt9nothrow_t / _sysctl
removed by patch（2）：_CFStringGetCStringPtr（S2 改 GetBytes——官方同无）/
__ZNSt3__19to_stringEl（S7 u64 化——其余 to_string 重载仍在）
```

> 【批次 8 整合后实测口径（recheck7，2026-11-21）】整合产物 866,920B（生成器
> 14958 行）：U 集 **458**（官方 490 / 本批前同环境基线 438 / 本批演练产物 451
> ——批次 7 各域整合新增 lambda-blocks 块 helper 族、CM·CV 桥等）。上表 15 目标
> 符号 **14 在场**；`__ZNSt3__111timed_mutex4lockEv` 整合产物与官方 U 集**双侧
> 均无**（S3 defer_lock+try_lock_until 路径不引 lock()——§2.1 S3 行四件套已勘正
> 三件）。`__ZNSt3__119__shared_weak_count4lockEv` 在场（sck-frame-stream E3 弱
> 捕获承担，§2.1 批次 7 整合裁定段「域效果不损失」的落位验证闭合）。实测命令：
> `nm -p <产物> | grep -c " U "`。

### 2.2 登记不实现（域外/等价，按官方符号表归档）

| U 符号族 | 官方调用点 | 处置 |
| --- | --- | --- |
| `_napi_create_array`（空数组，8 站点 0x6f98/0x87d0/0x9e0c/0x19950/0x19b3c/0x3dbc8/0x54958/0x6b4f8） | ListApplications/ScreenCaptureProbeWindows/ListWindows/Displays×2/BuildElement/BeginOutcomeToJs/GhostMotionSelftest | **JS 语义等价登记不写**（napi_create_array_with_length(0) 同产 `[]`；[E] 本轮 253 叶矩阵 0 稳定差+compare-stray 44 SAME 含四函数全量输出；批次 6 keyboard-input-divergence 限制 3 维持） |
| SC*/CMSample*/CVPixel*/CVDisplayLink*/SCScreenshotManager | pip-frame-stream/ViaSC 管线 | 域外（pip 帧/截窗域；本仓动态 stub 设计不直链 SCK，既有登记） |
| `__ZNSt3__119__shared_weak_count4lockEv` 之外的 CA*/CGPath*/NSRectFill/NSConstantArray/NSConstantIntegerNumber/NSBitmapImageRep/CGDataProviderCreateWithCFData/CGImageCreateWithImageInRect/CGContextClearRect/CGContextTranslateCTM/NSCalibratedRGBColorSpace/NSFontWeightMedium/NSGraphicsContext/NSValue/NSThread/NSAssertionHandler | ghost 渲染/动画/pip test panel 族 | 域外（ghost_render/ghost_animation/pip 域文件） |
| `__Znwm…` 之外的 EH 族 ___cxa_begin_catch/___gxx_personality_v0/__ZSt9terminatev/_objc_exception_rethrow | 官方以 -fexceptions 编译（1 处 catch 块 0x80960/0x808e8 pip block） | 环境差登记：本仓 binding.gyp -fno-exceptions（NAPI_DISABLE_CPP_EXCEPTIONS），官方 EH 运行时族不可对齐（见限制 5） |
| objc weak ARC 族（_objc_initWeak/copyWeak/destroyWeak/loadWeakRetained/setProperty_atomic/retainAutorelease/opt_class/opt_isKindOfClass/autoreleaseReturnValue） | ZcPipController 委托/SCK 输出 weak ivar、MRC/ARC 混合 | 域外（ObjC 类面，pip/ghost 域；S9 已覆盖 C++ weak_ptr 侧） |
| `_uv_now`×7/_strtoull/_strcmp×7/_memset | ghost_motion/IdleScanTimer/BackgroundInputWorker | 域外（ghost/输入 worker 域文件）；memset=vector<uint8_t> sized-ctor 编译器发射 |
| `_GetProcessPID` 之外的 `_CFRunLoopStop/_CFRunLoopWakeUp/_CFMachPortInvalidate/_CGEventSourceButtonState/_CGRectGetMaxX/SecCodeCopySelf/SecCodeCopyDesignatedRequirement/_AXIsProcessTrusted(既有)/_CATransform3DIdentity` | pip 交互监视器/ClampPipBounds/IsCuaHelperGhostOverlay 路径 A | 域外（pip monitor/pip bounds/helper-identity 域；SecCode 族待 helper-identity 域复核改判——review-errata §9.1 既有登记） |
| `_napi_get_arraybuffer_info`（InspectPngContent 0x9308） | 官方以 ArrayBuffer 直取数据面 | JS 语义等价登记（[E] inspectPngContent 4 形态 v2 矩阵双侧一致；Buffer 视图语义同） |
| `_napi_get_value_string_utf16`（Napi::String::Utf16Value ×2，QueueTypeTextToPid u16 串签名） | 官方 typeText 链 u16string | 登记待输入域 u16 化批次（批次 6 P8 已对齐行为面） |

## 3. 域 ③：chord 逐修饰键序列收口（S5）+ 空数组 8 点登记

### 3.1 官方序列（QueuePressKeyToPid lambda 0x49410-0x49a68 逐块 [S]）

| 段 | 地址 | 语义 |
| --- | --- | --- |
| ① 前向 down | 0x4963c-0x49738 | 逐修饰 token：ModifierFlag→f（0x49620/0x49684）+KeycodeForKey→kc（0x49698），CGEventCreateKeyboardEvent(NULL,kc,**down=1**)（0x496ac），flags **累进**（acc\|=f 后 SetFlags(acc)，0x496b8 orr）；windowId≠0→ZCodePostKeyboardEventToWindow（0x496d4）否则 CGEventPostToPid（0x496ec）；CFRelease；token 入 pressed（0x49700） |
| ② 终键 tap | 0x497b8-0x4985c+0x498b4 | 非修饰终键 keyDown+keyUp 均带**全量** acc（keyUp 经 PostKeyEventToPid(pid,key,false,acc,wid) 0x498c8）；纯修饰 chord（终键空）跳过直入③（0x497a8→0x498d0 w22=1） |
| ③ 倒序 up | 0x49968-0x499c4 | pressed 自尾向前（sub #0x18 反向游标）：acc **&= ~f**（0x4999c bic）后 keyUp 带剩余 flags |
| ④ 尾部 20ms | 0x49880/0x49a0c | sleep 0x1312d00ns=20ms 固定节拍（单键 tap 路径 0x49740-0x49954 同款） |

实现：`PostKeyChordOfficial(pid, modTokens, finalKey, windowId)`（生成器新增，
ParseKeyChord 加可选 modTokens/finalKey 出参承载官方 token vector 语义）；
pressKeyToPid/pressKeyToPidVerified 两消费点切换（旧「单事件 flags 位承载 down/up 对」
退役）。KeycodeForKey 无 shift 出参（批次 6 P3）——序列不带 needShift 位。
**[E] NP 死 pid 返回面 18 chord 形态+garbage+Verified 全 SAME（35/35，§4）**；
逐修饰键事件流属注入保真面，死 pid 不可观测 [I]（批次 6 限制 5 收口）。
hold 族（QueueHoldKeyToPid lambda）与 Drag/DragAsync 的 CGEventSourceFlagsState 同族
消费点域外登记（限制 4）。

### 3.2 官方空数组 napi_create_array 8 调用点——登记不写（JS 语义等价）

双 addon 对照证据：本轮 253 叶 v2 矩阵中 ListApplications/ListWindows/
ScreenCaptureProbeWindows/Displays/BeginOutcomeToJs（beginBackgroundWindowInputDetailed
族）/GhostMotionSelftest 全形态双侧一致（0 稳定差）；compare-stray 44 SAME 覆盖
captureApp/els 键序数组。JS 面 `napi_create_array()`≡`napi_create_array_with_length(0)`
≡`[]`。维持批次 6 keyboard-input-divergence 限制 3 登记，不写代码。

## 4. 双 addon 行为对照（[E]，本 ask 演练链）

命令链（/tmp/micro-stray-verify）：`cp 真生成器 → python3 batches/micro-stray.py
generate-mac-rebuilt.py（22/22 全中）→ python3 generate-mac-rebuilt.py（136 exports/
136 implemented）→ node-gyp configure && make（**0 error**，既有 unused-function 告警族
无新增类别；产物 846,136B）`。对照结果：

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 全量杂散回归 | `node compare-stray.mjs <演练产物> 650 1204`（aafs 9 形态×2/captureAppDiagnostic 14 形态/captureAppAsync 垃圾参 3/Finder 真读窗段+elsLen/bigText 探测） | **SAME=44 / DIFF=0**（批次 6 为 43/1——bounds 格本轮同刻同值） |
| chord/parent/click 聚焦 | 本 ask 探针（18 chord+garbage+Verified+parentProcessPid 9 形态+clickAtPoint 8 形态） | **SAME=35 / DIFF=0** |
| v2 矩阵 253 叶 | offA/offB/new-reb 三份独立进程+深 diff | 候选差 5 格 **全部 ⊆ 官方自差集，稳定差 0** |
| parentProcessPid 实值 | off/reb (650)=1、(1184)=1、()=−1 | 双侧逐值同（S8 sysctl 实装） |
| U 符号 | nm -p 同环境基线 vs 演练产物 comm | §2.1 表 15 符号全落位；`_AXUIElementCopyMultipleAttributeValues` 等批读核心符号保持（首版 S3 锁构造自死锁致编译器死码消除——已修，见限制 1） |
| 幂等/锚纪律 | 重跑生成器 md5 不变；对已打补丁副本重跑 micro-stray.py | md5 同；exit 2（S1 锚 0 命中）——锚纪律成立 |

## 5. 限制与未验证项（limitations，如实）

1. **S3 首版缺陷已修但留档**：unique_lock 以锁构造（非 defer_lock）再 try_lock_until
   会自死锁（"already locked"）——运行时实测 `libc++abi: terminating…system_error:
   already locked` 且 -fno-exceptions 下 noreturn 使编译器将 BuildCaptureApp 体整体
   死码消除（.o 丢 BuildTreeNode/AxBatch 族符号、产物缩 35KB）。修正为 defer_lock
   后全链恢复（0 error/符号齐/对照全 SAME）。教训登记：timed_mutex 面 behavioral
   验证必须真跑 captureApp，符号集突变（核心 U 消失）即死码红旗。
2. **逐修饰键事件流/实况修饰键注入保真未真机验证**（安全铁律：不真实注入）——S4/S5
   按 [S] 反汇编逐块落地，NP 面 [E] 全同；真实 pid 事件序列差异 [I] 不可观测。
3. **S6 nothrow 16 站点仅落 3**（三 *Async 入口）：Queue*ToPid 族在本仓同步链无
   per-call worker 分配点，强造分配属形式主义——登记；其余站点（DragAsync/
   PasteboardAwaitProvidedRead/HoldKeyGlobalAsync/CaptureWindowImageVerifiedAsync/
   PipStartVerifiedAsync×2）待对应域异步化改造时随迁。
4. **Drag/DragAsync 的 CGEventSourceFlagsState 消费点（0x1a804 同族）与 hold 族
   chord lambda（QueueHoldKeyToPid）未切**——鼠标拖拽域/hold 域文件，登记待域批次。
5. **EH 运行时族不可对齐**：官方 -fexceptions 编译（___cxa_begin_catch/
   __gxx_personality_v0 等 U），本仓 -fno-exceptions（NAPI_DISABLE_CPP_EXCEPTIONS
   既有约定）——编译策略差异，非源码可补，登记。
6. **FrontmostPid 双腿差异面不可构造**（[E]）：Carbon 与 NSWorkspace 常态同值；
   loginwindow/过渡态理论分歧 [I]。
7. **官方自差集仅 2 跮采样**（offA↔offB）——["x"] 两格的「自差」结论基于该采样+
   同刻对照；极端时段（登录过渡）未覆盖。
8. **演练环境 node headers 与仓内构建不同**（同环境基线 838,824 vs 仓内 838,936），
   U/尺寸对比一律用同环境基线（/tmp/micro-stray-baseline）为参照，未跨环境断言。

## 6. 域 ④ 落地清单（本 ask 直接编辑，非补丁域）

| 项 | 文件 | 处置 |
| --- | --- | --- |
| 旧 sha 注释清理 | `packages/zcode-cua-helper/build-cua-helper-app.mjs:229` | 「官方 3.17.2 addon（sha256 b169b8dc…ceaea）」→「官方 3.18.2 发行物 addon（sha256 a468e3b1…c27cb5d；批次 6 复核勘误——原记为已证伪旧基准）」 |
| md 重复插入① | `batches/helper-identity-signing.md`（§三.4 勘误块） | 「【勘误于批次 6·nm 符号缺失】…review-errata.md §3。」6 行块重复两份→去重为一份+留痕行 |
| md 重复插入② | `batches/pip-controller-runtime.md` §四 第 14 条 | 同条目整块重复两份→去重为一份+留痕行 |
| stray-closeup 陈旧限制 | `batches/stray-closeup.md` §2 尾注+§7 限制 3 | 「captureWindowImage 参数序未取证不接线」勘误：后续批已按 [E] 0x14e04 逐参取证并接线（CGWindowListCreateImage dlsym 主路径+ViaSC 回落），恒 null=无 TCC 回落形态 |
| pip 计数 114→116 | `batches/pip-methods-final.md`（§一/演练表 4） | 两处 114→116（本 ask 复跑 `nm -p | grep -oE "(-|+)\[ZcPipController …" | wc -l`=116 实证），差集 3 不变，146=116+30 自建结构件同步勘正 |

（helper-identity-signing.md 与 pip-controller-runtime.md 的重复块系批次 6 复核插入
事故；helper-identity 文件在本 ask 期间另有并行批次 deadcode-review 落地【复核终判】
段——本域仅去重，未触碰其内容。）

## 7. 演练可复现命令序列

```bash
mkdir /tmp/micro-stray-verify && cd <repo>/packages/zcode-cua-helper/native/reverse
cp -R generate-mac-rebuilt.py binding.gyp data src batches /tmp/micro-stray-verify/
cd /tmp/micro-stray-verify
python3 batches/micro-stray.py generate-mac-rebuilt.py   # 22/22 全中
python3 generate-mac-rebuilt.py                          # 136 exports
# binding.gyp include 本地化 + cp -R node_modules/node-addon-api 后：
node-gyp configure && cd build && make ax_native_mac_rebuilt   # 846,136B, 0 error
node ../compare-stray.mjs ../build/Release/ax_native_mac_rebuilt.node 650 1204
node <repo>/…/probe-matrix-v2.mjs <官方> offA.json 650   # ×2 官方 + ×1 演练产物
python3 -c '...深 diff（官方自差集 vs 候选差格）...'      # 稳定差 0
# 同环境未打补丁基线（U 对照参照）：/tmp/micro-stray-baseline（同链去 micro-stray.py 步）
```
