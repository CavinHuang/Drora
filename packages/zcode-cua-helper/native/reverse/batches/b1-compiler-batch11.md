# 批次 11 · B1 编译形态域 —— lambda 差重审 / personality 定夺 / QOS 补登 / EH 收敛

- 域：编译形态（batch10-gap-inventory A8 节重开；用户令「把剩下的对齐」）
- 补丁：`batches/b1-compiler-batch11.py`（10 锚 P0a/P0b/P1-P8，anchor replace+`--check`，
  TARGET=argv[1]，失败整体退出非零不落盘）
- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B，只读取证）
- 我方基线：repo 生成器 17,336 行（批次 10 七域合入后），产物 831,928B（sha80 33d1bfc2）
- 沙箱：`/tmp/batch11-b1/packages/zcode-cua-helper/native/reverse`（全量副本；
  node-addon-api 拷至 /tmp/batch11-b1/node_modules/；node 24.14.0 + 仓 node-gyp）
- 证据四级：[S] 反汇编逐字（/tmp/b11-official-disasm.txt 151,131 行全量）/
  [I] 按证据族推断 / [T] 消费契约 / [E] 本批实跑（含 /tmp/b11-eh-tu 微型 TU 实验）

## 一、lambda 差总量重测（任务书 44 的现状）

任务书口径（批次 10 盘点）：官方 block_invoke 函数体 **198** vs 我方 **154**（`nm -a`
行数=每符号 2 行）。批次 10 七域合入后我方已 +6 体，本批实测：

| 维度 | 官方 | 我方（批次 11 前） | 差 |
| --- | ---: | ---: | ---: |
| nm -a 行数（任务书口径） | 198 | 160 | **38**（原 44） |
| t 类函数体（真 bodies） | 99 | 80 | **19** |
| 克隆剥离后 logical 体（.NNN/.cold.N 剔除） | 85 | 73 | 12 |

官方独有 raw 体 35（rename 归一 Zc↔Drora/Mac_ 后、扣除克隆），我方独有 raw 体 16
（拆分载体/等价承载/rename 产物），净 19。**本批不改 block 计数**（P1-P8 无新增块）；
lambda 差的收敛来自批次 10（154→160），本批价值在块**体语义**对齐（§三 P3）与逐项
终判（§二）。

## 二、官方独有 35 体逐项甄别表（rename 归一后；批次 8 12 项不追重审）

| # | 官方符号（族） | 体数 | 终判 | 依据 |
| --- | --- | ---: | --- | --- |
| 1 | `handleInteractionEventType:event:` `_2.._5` | 4 | **裁禁面不追** | 合成注入握手路径（pip-frame-stream 裁禁维持；安全铁律不真实注入）[S] 调用链 0x796c4 |
| 2 | `prepareSyntheticPointerDownAtPoint:` `_invoke` + `.89` | 2 | **裁禁面不追**（.89 兼克隆形态） | 同上 |
| 3 | `startWithVerifiedWindow:...` 族 `_invoke/_2/_3/_4` | 4 | **域架构裁定维持** | 官方 SCStream 常驻流块族（帧处理器 0x82248 等）；我方 SCScreenshotManager 单发 + `captureVerifiedOnceWithFilter:configuration:`×3 等价承载（sck-frame-stream [S]；批次 8 #2 维持） |
| 4 | `startWithVerifiedWindow:...` 族 `.173/.175/.176/.cold.1/_2.177` | 5 | **编译器克隆形态** | .NNN=TU 局部符号序差（批次 8 #1 终判维持；我方同族 .299 在位） |
| 5 | `scheduleWindowIdCaptureForGeneration:` `_block_invoke_2` | 1 | **等价承载 + 本批块体对齐** | ↔ 我方 `runWindowIdCaptureForGeneration:` 拆分承载；本批 P3 补块体五差（§三） |
| 6 | `schedulePendingPresentationForGeneration:` `.cold.1/.2/.3` | 3 | **编译器克隆形态** | cold 分裂路径（批次 8 #1 维持）；本批 P8 为其宿主块补 @finally 后 cold 形态仍随编译器 |
| 7 | pip C 面 `pip_stop/pip_dismiss/pip_clear_dismissed/pip_is_dismissed/pip_is_running/pip_set_enabled` block | 6 | **等价承载（host 模形态差）** | [S] 本批实锤：官方 `pip_*` 为 **T 导出 C-ABI 面**（helper exe 宿主直调，139 T vs 我方 39 T——host-model 域既有分歧），函数体=`PipRunOnMainSync(全局块)` 尾跳（pip_is_running 0x83644→0x83650 实证）；node 宿主以 napi wrapper+PipRunOnMainSync 双形态承载（notpursued #4 维持）。有 Mac_ 块对应物的 6 族（begin_turn/freeze_group/is_interaction_ready/set_active_group/stop_target/task_completed）rename 对消 |
| 8 | `pip_prepare_synthetic_pointer_down` block | 1 | **裁禁面不追** | 同 #1 |
| 9 | `PublishGhostMove` / `PublishGhostClick` block | 2 | **真缺失·移交（A1×ghost）** | [S] 官方 BackgroundInputWorker SkyLight 投递路径 7 调用点（0x587d8/0x58a50/0x58ee8/0x5901c/0x59158/0x59268/0x59520）→ `PublishGhostMove(enabled,pt,kind,j,session)`（0x5c884：enabled 门+串拷贝栈块）→ dispatch_async(main) → `ghost_cursor_move_to_target_session/click_ripple_target_session`（0x60c2c/0x61310：GhostCursorOverlayEnabled 门 → GroupForExplicitSession（"default" 折回 GroupForRequest）→ GhostTarget flags 由 kind/j 位打包（0x60c70-0x60c98）→ BeginTrackedFeedback）。**不实现理由**：(a) GhostTarget flags 打包语义（kind/j 源自 worker 上下文 +0x88/+0xa8）未全溯——按批次 8 #12「y 值语义源未溯不造假参」先例不半实现；(b) 调用点全部在真注入路径（安全铁律探针不可达 [I]）；(c) A4 批次 10 已移交 A1（a4-ghost-batch10 §4），A1 未接——链路横跨输入引擎×ghost 引擎两域。登记移交（§六） |
| 10 | `BeginGroupIdleFade` block | 1 | **等价承载（host 模形态差）** | 官方 dispatch_after(0.23s=0x0db5857f ns, **main**) 延迟淡出（0x70754）；node 宿主 main 队列无泵=块死信永不执行，A4 直调等价淡出已 [E]（21.5s 双 addon 探针两组均淡出同形）——与 PipRunOnMainSync 双宿主（notpursued #4/P4）同族有意分歧 |
| 11 | `UpdateGhostDuringDrag` block | 1 | **等价承载** | ghost 拖拽状态发布（0x4eec4）；我方 ghost_motion 状态机直更（r2-r10 探针族 [E]） |
| 12 | `ScheduleVisibilityProbe` block ×2 | 2 | **真缺失·移交（A4 遮蔽探测遗留）** | 0x6f970/0x6fac4 异步窗快照遮蔽探测子系统（WindowListSnapshot/OwnerAtPointInSnapshot 未复刻，TrySyncFirstCheck 以 [E] 恒 false 形态承载）；[E] 探针环境官方 occl 恒 0 与我方同形；真环境遮蔽检测=A4 登记遗留（a4 §4），非 B1 单 lambda 可独立补齐（整子系统） |
| 13 | `ProvidedPasteReadWorker::Execute` RunOnMainThreadSync lambda | 1 | **等价承载** | pasteboard changeCount 轮询+ProbeMainPumped 等价（[E] 406ms；notpursued #6 维持） |
| 14 | `ResolveVerifiedFallbackSizeBeforeDeadline` block | 1 | **真缺失·移交（verified 回取）** | 0x92398（autoreleasepool→CopyLiveWindowSizeForIdentity→锁内写共享结果+condvar notify→全局清；魔数 0x32AAABA7/0x3CB0B1BB QueueBlockerState 族）；**本批复核**：调用方 0x91208 所在 verified 回取路径整体缺位（我方 fallback 恒静态 320×240），单补函数=悬空死码——notpursued #7 裁定维持，移交登记 |
| 15 | `PipRunOnMainSyncInt64` block | 1 | **官方死码不追** | 官方仅剩 block_invoke@0x90b78 零调用点（notpursued #5 终判维持） |
| — | **合计** | **35** | 裁禁 7 / 克隆 9 / 域架构 4 / 等价承载 10 / 死码 1 / 真缺失移交 5（#9+#12+#14） | |

批次 8 notpursued 12 项重审结论：**零项被本批推翻**——12 项维持原判（#1 克隆、#2 SCStream、
#3 裁禁、#4/#5 host 双形态、#6 pasteboard、#7 fallback、#8 ghost 族、#9 世代字节、#10 +0x28、
#11 sourceRect 消费、#12 参形）；但其中 3 项（#7/#8 局部）本批升级为**带全量反汇编指针的
正式移交登记**（§六），供后续域直接取用。

## 三、本批落地改动（P0a-P8，全部生成器源码段）

### P1 QOS=0 用点①+截帧队列语义（scheduleWindowIdCaptureForGeneration:）
- 旧稿 worker 派发 `dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT=0,0)`。
- [S] 官方 0x73734 `ldr x20,[x20,#0xd8]` → **ivar 串行帧队列**（init 0x7326c
  `dispatch_queue_create("dev.zcode.cua-helper.pip-frames",NULL)`）。双勘正：QOS=0 新用点
  消除 + 并发全局队列→串行队列恢复逐控制器截帧串行化（我方 `_pipFramesQueue` 已在位未接）。
- 附带：准入诊断生产方（attempts LDADDAL 0xbc6a0 @0x7370c / active LDSETB 0xbc678
  @0x736d4）——旧稿三槽零生产方为登记误差（completions 0xbc6a8 确无官方生产方除外，
  生产在 worker 尾 0x74254，见 P3）。

### P2 QOS=0 用点②（startResolvedVerifiedWindow: timer 队列）
- timer 队列 0(DEFAULT)→`QOS_CLASS_UTILITY(0x11)`。[S] 官方全二进制 7 处
  dispatch_get_global_queue 立即数=6×0x11+1×0x19、**无 0**；verified 截帧管线同族
  0x823e0 `mov w0,#0x11`。本 timer=官方 SCStream 常驻流的替代承载（sck-frame-stream
  裁定形态），QOS 族值对齐。
- 修后我方 8 用点=7×0x11+1×0x19，全非零；比官方多 1 个 0x11=替代承载自身块
  （SCStream→timer 形态差，登记非追平项）。

### P3 legacy capture worker 块体五差对齐（runWindowIdCaptureForGeneration:）
对齐官方 `block_invoke_2`（0x73e6c-0x74274 [S] 逐段）：

| 差项 | 官方证据 | 修法 |
| --- | --- | --- |
| ① live-legacy 延迟节流 | 0x73f5c-0x73f80：ldar 0xbc67c ≥1 → sleep(计数×1ms) | 头部 sleep；**PipSetLiveLegacyCaptureDelay 写点首次接上消费方**（旧稿死存） |
| ② 捕获后二次身份复核 | 0x7402c-0x74074（截帧期间进程可退出/换窗） | 复核失配→身份失败尾；通过→`noteDisplayLinkIdentitySuccess`（0x74070） |
| ③ 像素门 | 0x74078 `ImageHasVisiblePixels` 假→帧失败（同 verified 完成回调路径 13649 行既有承载） | 全透明帧→CGImageRelease+帧失败计数 |
| ④ 成功计数 | 0x74084 `noteDisplayLinkFrameSuccess` | 旧稿 legacy 成功路径缺连败清零——补 |
| ⑤ worker 尾三件 | 0x74244 stlrb 0xbc678（active 清）/0x74254 LDADDAL 0xbc6a8（completions++）/0x74268 "legacy capture released wid=%u"（0xaeabb，全出口尾） | 统一尾：active 清+completions+++released 日志 |

诊断三槽（pipGetLiveLegacyCaptureDiagnostics 面）由「双侧恒 0/假」变为与官方同构的
生产-消费闭环（探针面读数不变——真实 legacy 准入探针不可达 [I]，对齐以 [S]+编译承载）。

### P4-P7 四处 @catch→C++ catch(...)（personality 定夺，批次 7/8 移交本域）
- 定夺：四站（PipPumpMainTick 短泵 / PipRunOnMainSync node 形态 / 交互 tap 回调 /
  PipStartPanel 构建段）**吞异常语义全部保留**（node 宿主防御——官方 helper 宿主异常穿
  dispatch/runloop 由边界终止，node 宿主穿 napi 边界=未定义；两宿主风险面差异属
  host-model 有意分歧），但承载形态从 `@catch(id)` 换 C++ `catch(...)`。
- [E] 配方验证（/tmp/b11-eh-tu，Apple clang 17.0.0）：`try{ @throw ... }catch(...)`
  **实吞 ObjC 异常**（返回 false 无崩溃）；C++ catch + @finally 共存产物 personality=
  `___gxx_personality_v0` + objc_begin/end_catch + objc_exception_rethrow——与官方
  EH 符号签名逐项一致（compiler-eh §1.4 t6 配方本批落地铁证）。

### P8 schedulePendingPresentation 块补官方唯一 ObjC EH 站点（@finally）
- [S] 官方块 0x80654-0x8095c：@try{取槽→signpost begin→presentFrame:} @finally
  {signpost end→CGImageRelease}；异常 landing pad 族 0x808f0-0x80944（objc_begin_catch
  →清理→objc_end_catch→Unwind_Resume 重抛；terminate 路径 clang_call_terminate）。
- 我方块补 @try/@finally 同构：块对 CGImage `CGImageRetain` 自持独立引用、finally 释放
  （引用算术 +1+1-1-1=0 平衡；presentFrame: 既有释放契约不动=所有权对官方 0x808ac 形）。
- 修后产物 EH 符号面与官方**全网一致**：`___gxx_personality_v0`（旧 `___objc_`）+
  `___clang_call_terminate` + U `___cxa_begin_catch`/`__ZSt9terminatev` +
  `objc_begin/end_catch` + `objc_exception_rethrow`（新增）。compiler-eh §五.1
  personality 残留**闭合**。
- 差异登记：presentFrame: 异常早退路径下我方槽引用泄漏一条（旧稿同形；官方单引用
  finally 形无泄漏）——改 presentFrame 释放契约归 A2，不动。

## 四、验证记录（全部本会话实跑）

| 步骤 | 命令/方法 | 结果 |
| --- | --- | --- |
| 补丁演练 | `python3 batches/b1-compiler-batch11.py <sandbox>/generate-mac-rebuilt.py` | **10/10 锚命中**；二次应用 exit 2（P0b 锚 0 命中整体中止，无部分落盘——字节比对证实文件未变） |
| fresh 重放 | pristine 副本→apply→`cmp` 沙箱版 | **逐字节一致** |
| 锚校验 | `--check` 对 repo 生成器 | 10 锚全 applicable；repo 生成器 md5 `8361cea9…` 全程未动 |
| 重生成 | `python3 generate-mac-rebuilt.py`（沙箱） | 136 exports / 136 implemented |
| 编译 | node-gyp configure + `make Release/ax_native_mac_rebuilt.node`（删 build 全量） | **0 error**；告警=既有族（cgOnscreen/deprecated 等）无新增；产物 **832,136B**（基线 831,928B，+208B） |
| 导出面 | node require 双产物键集比对 | 136/136，与 repo 基线逐键一致 |
| EH 符号面 | `nm -p` 双侧 | 修后我方=官方逐项（§三 P8）；personality objc→**gxx** |
| QOS 面 | otool -tV 逐用点立即数 | 我方 8 处=7×0x11+1×0x19 全非零（旧 9 处含 2×0）；官方 7 处=6×0x11+1×0x19 |
| 节区收敛 | otool -l | 见 §五 |
| 行为门 | `node probe-matrix-v2.mjs <addon> <out> 650`（Finder 650 活靶；off×3+reb×3 交替+off-4 终证） | 3394 叶；官方自差 17 叶（Finder 侧栏 bounds 1-3px+captureApp 时变）；9 对 reb-vs-off novel 叶中 3 个稳定叶（listApplications active/screenCaptureProbeWindows 数/clickElementAtPoint pid）经 **off-4 复跑定谳=纯环境漂移**（会话中 ZCode app 重启 pid 69852→8786、窗口数 15→14；off-4 与 reb 逐值一致）→ **净新增差异 0** |
| 安全铁律 | 全程 | 未真实注入（探针只参数校验/死 pid/快照读）、未碰剪贴板、repo 生成器未触碰（两交付文件外零写） |

## 五、节区收敛观测（任务 4，不凑数）

| 节区 | 官方 | 我方（批 11 前→后） | gap 前→后 |
| --- | ---: | ---: | ---: |
| `__TEXT __text` | 599,932 | 430,028 → **430,700** | 169,904 → **169,232**（−672） |
| `__TEXT __gcc_except_tab` | 48,104 | 30,192 → **30,260** | 17,912 → **17,844**（−68） |
| `__TEXT __unwind_info` | 8,256 | 6,072 → **6,080** | 2,184 → **2,176**（−8） |

说明：任务书引用的 19,048 差（29,056）为批次 10 盘点时点值；批次 10 七域合入已自然收敛至
30,192（gap 17,912），本批 P1-P8 再 +68（EH landing pad+新代码路径）。剩余 except_tab 差
随未还原域（SCStream 常驻流/遮蔽探测/verified 回取等）的 EH 数据走，非本批可独立收敛面。

## 六、移交登记（后续域直接取用，全部本批 [S] 取证）

1. **PublishGhostMove/PublishGhostClick 链（→A1 输入域×ghost）**：7 调用点
   （0x587d8 族）+两块体+`ghost_cursor_move_to_target_session/click_ripple_target_session`
   （0x60c2c/0x61310，GhostTarget flags 打包 0x60c70-0x60c98 待溯）。实现前提=kind/j
   语义全溯+ghost 会话与 bg 输入会话接线。
2. **ScheduleVisibilityProbe 遮蔽探测子系统（→A4 遗留）**：0x6f970/0x6fac4 两块+
   WindowListSnapshot/OwnerAtPointInSnapshot 族；TrySyncFirstCheck（生成器 15786 行）
   现以 [E] 恒 false 承载。
3. **ResolveVerifiedFallbackSizeBeforeDeadline（→verified 回取域）**：0x92398 全量
   反汇编留档 lambda-blocks §三.7；调用方 0x91208 路径整体缺位。
4. **presentFrame: 异常早退槽引用泄漏+官方 already-presented→hideCaptureUntilNextFrame
   分支（0x8076c-0x80774，+0xd0 官方由 presentFrame: 外部写 1）→A2**：本批 P8 只动
   EH 形态，未动所有权契约与 +0xd0 单写者模型。
5. **T 导出面 C-ABI（→host-model/helper 集成域）**：官方 139 T（15 个 `_pip_*`+
   `ZCodePostKeyboardEventToWindow`/`CuaCopyWindowAcceptsLeftMouseDown`/ghost_motion
   命名空间族等 helper exe 直调面）vs 我方 39 T（napi 面等价已验；C-ABI 面为 helper
   宿主集成形态差，非 node 宿主可达面）。

## 七、遗留与限制（如实）

1. P3 新增路径（延迟节流/二次复核/像素门/尾三件）在探针环境不可达（真实 legacy 准入
   需真窗口目标）——以 [S] 反汇编逐段+编译承载验证，[I] 如实标注。
2. P1 队列语义变化（并发全局→串行帧队列）：探针不可达面（同上）；串行化恢复为官方
   [S] 形态，理论收敛窗口=同控制器并发截帧互斥（旧稿靠 in-flight 门近似）。
3. 我方 dispatch_get_global_queue 用点 8 vs 官方 7（多的 1 个 0x11=SCStream→timer
   替代承载）；QOS 值面已全对齐，计数差随形态差走。
4. 0xbc678 全局 active 字节：官方兼作全局 in-flight 门（ldsetb get-old →stall 路径
   0x736d8-0x737a0）；我方以 per-ctl `_captureInFlight` CAS 门承载（A2 [E] 验证），
   P1/P3 只补其诊断生产/清零语义，未改门模型——双门模型差异登记 A2 复核。
5. 批次 8 12 项不追清单：零推翻（§二）；本批 3 项升级为正式移交（§六 1-3）。
