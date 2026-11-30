# 不追清单再审（notpursued-review）对照清单（2026-11-21 批次 8）

- 官方：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
  （sha256 `a468e3b12c9ef60c` 前缀复核，3.18.2）
- 自建基线：`build/Release/ax_native_mac_rebuilt.node`（866,920B/12:23 批次 7 后产物——13:02 nm 快照
  `/tmp/nopr_rebuilt_nm.txt`；会话内 13:18 起 repo build/ 被 abi-eh 域旗标重建为 786,856B，非本批动作）
- 取证：`otool -tV` 反汇编（/tmp/axnv-disasm.txt，官方全量）+ `nm -p` 双侧符号表 + U 差集 comm +
  python3 复算；旗标对照实验（/tmp/notpursued-review-eh）
- 演练：`/tmp/notpursued-review`（生成器+gyp+data 副本 → `batches/notpursued-review.py` 5 组补丁 →
  重生成 .mm → node-gyp configure 全新构建 → nm 验证 → probe-matrix-v2 双 addon 回归）
- 交付：`batches/notpursued-review.py`（独立 python：assert 锚→替换→写回，失败非零退出）。
  **真生成器/真 gyp 本批未动**（generator 14958 行、0 处本批标记；gyp 会话内变更归 abi-eh 域）。

## 一、批次 7 lambda-blocks §三 12 项逐项终版裁定（用户指令=「所有」）

| # | 项 | 镜头 | 终版裁定 | 依据（本会话取证） |
| --- | --- | --- | --- | --- |
| 1 | 编译器克隆 `.NNN`/`.cold.N` | ② | **终判不追** | `.NNN`=TU 局部符号顺序计数，两侧单调递增（官方 37<89<135<173<478<689<723<731；自建 258<273<316<1138<1141<1142<1586<1587）——差值=全 TU 前序局部实体数，非旗标可达。**旗标对照实验**：同源 +/-fexceptions（/tmp/notpursued-review-eh，GCC_ENABLE_CPP_EXCEPTIONS=YES）克隆名零重排，仅 `__MergedGlobals.2330→.2337` 与 `AsyncWorkerD2Ev.cold.1` 消失（65→64）；abi-eh 域旗标落真 gyp 后（repo 13:18 重建产物）同样不涌现收敛。`.cold` 31(官方) vs 44(自建) 分布=代码形状差，旗标双向扰动。对齐需全生成器局部符号序工程，无行为收益 |
| 2 | startWithVerifiedWindow 块族 8 vs 2 | ④ | 维持他域裁定（sck-frame-stream [S]） | 官方 U 直链 SCStream/SCContentFilter/CMSampleBuffer/CVPixelBuffer 族=常驻流形态；自建 CVDisplayLink 六符号走 dlopen+dlsym 桥（生成器 7615-7618 注记；binding.gyp 未链 CoreVideo→U 不现=链接形态差）。**联动注记**：abi-eh 域若在 gyp 补框架链接，SC/CV U 族自然涌现（非本批动作） |
| 3 | prepareSyntheticPointerDown 双块+handleInteractionEventType _2.._5 | ④ | **终判不追** | 合成注入握手路径=安全铁律 banned 面（pip-frame-stream 裁禁维持） |
| 4 | pip C 面 main-affinity 族 | ③ | **双形态落地（P4 承载）** | 官方 C 面（pip_stop 0x83364/pip_stop_target 0x84118/pip_clear_dismissed 0x83b84/pip_set_enabled 0x8524）各自**内联** isMainThread?直调:dispatch_sync（`___pip_*_block_invoke` 12 符号族）；官方 `__ZL16PipRunOnMainSyncU13block_pointerFbvE`@0x83650 **零调用点（死码）**。自建以同名 wrapper 承载同语义（wrapper 形=官方死码形）；本批 #ifdef 双形态（helper=官方 dispatch_sync 形/node=group-wait 形），C 面不逐点内联（churn 最小、语义等价已证）。`___pip_*_block_invoke` 符号级内联对齐如需留后续 |
| 5 | PipRunOnMainSync 模板族 FvvE/FbvE/FxvE | ③ | **双形态落地+勘误** | FbvE=官方同名同参 0x83650（死码，见 #4）；FxvE=`PipRunOnMainSyncInt64` 仅剩 block_invoke@0x90b78 死码（wrapper 未用）——**不补**（无观测面）；FvvE/UlvE=`RunOnMainThreadSync<T>` pasteboard 三实例，自建模板同构已有 Begin/Finish 两实例（6592-6597）。**勘误**：旧注「官方 uint64 deadline 参数即此超时」不实——官方超时在调用方 VerifiedPipStartWorker 构造参数 steady_clock deadline（0x90bac C2 签名 `…iiyNS2_6chrono10time_point…`），PipRunOnMainSync 本体无超时 |
| 6 | ProvidedPasteReadWorker::Execute RunOnMainThreadSync lambda（0x505b8） | ④ | 维持他域裁定（pasteboard_provided） | changeCount 轮询+ProbeMainPumped 等价承载（[E] 406ms）；Execute 实例为该域登记差 |
| 7 | ResolveVerifiedFallbackSizeBeforeDeadline 块（0x92398） | ④ | **终判不追（本批），域归 verified 回取** | 生成器 grep `ResolveVerifiedFallback`=0 命中——缺位特性未实现；登记维持，全反汇编证据留档 lambda §三.7 |
| 8 | ghost 族块（PublishGhostMove 等 7 块） | ④ | 维持他域裁定（ghost 三批 [E]） | 补 U 侧证据：官方 `_uv_now` 三用点=`RenewActivityLease(GhostGroup&)`/`ghost_cursor_end_action_session`（时间戳源形态差，自建 steady_clock），域归 ghost |
| 9 | 0xbc6c0 栈世代字节 | ④ | 维持登记 | 域归 verified-start admission（WorkerAdmissionLease 同族已在） |
| 10 | R4 刷新触发 +0x28==10 | ④ | **终判不追** | ivar 身份未定（非 30 连败 `_consecutiveCaptureFailures`——该门独立存在于 noteDisplayLinkFrameFailureForGeneration）；诚实纪律不接假计数 |
| 11 | R2 翻转模式消费接线 | ④ | 维持登记 | 域归 verified 截帧配置（buildVerifiedConfiguration 恒 CGRectNull） |
| 12 | PipSchedulePromotePanel 参形 | ④ | **终判不追** | 符号级实证：官方 `__ZL23PipSchedulePromotePanelP15ZcPipControllery`（y=uint64）+block_invoke@0x90534；自建 `____ZL23PipSchedulePromotePanelP18DroraPipControllerb_block_invoke`（b=bool）。y 值语义源未溯（不造假参）；块体行为面（锁内栈前插+日志）lambda 已证一致 |

## 二、落地补丁（P1-P5，全生成器源码段，gyp 未动）

- **P1** CFNumber 值串化 ×2 用点（ax-batch 槽 4 内联分支）→ 官方 `CoerceAxValueToString`
  （0x2e2e4-0x2e3ac）snprintf `%lld`/`%g` 双形态（字面 0xaa1f2/0xaa1f7；NaN/Inf 位域门
  0x2e30c、[-2^63,2^63) fcmp/fccmp 链 0x2e31c-0x2e338）。旧稿 to_string(long)/to_string(double)
  **非整值真分歧**（"5.500000" vs 官方 "5.5"；整值两形同文）；与自建 [E] 验证过的
  `AxCoerceValueToString`（生成器 282-313）同源。U 去 `to_stringEl`。
- **P2** LogEmptyCaptureDiagnostics 计数字段（windows_count/childrenCount，int64→to_stringEx）
  → snprintf `%lld` 文本全同承载（含负值 -1/-25212 族）；官方该函数经
  [NSString stringWithFormat:]（0x32b4c）组串、wid 串走 to_stringEj@0x32a60。U 去 `to_stringEx`。
- **P3** strtol→strtoull ×3：AxhResolve（scaffolding；官方 "axh-" 字面仅 StoreToken 0x3866c
  一处、无回解析）+ StableSessionIndex 纯数/尾段纯数（**官方同位点 0x719cc strtoull**；
  >LLONG_MAX 数串换 ULLONG_MAX 饱和语义=忠实度修正）。U 换 `_strtol`→`_strtoull`。
- **P4** PipRunOnMainSync 双宿主 `#if defined(DRORA_PIP_HOST_HELPER)`（详据见 §一.4/§一.5；
  两种宿主形态依据注释随码：官方 helper 宿主主 runloop 有泵→dispatch_sync 可返；node 宿主
  主线程跑 libuv 不 drain 主队列→off-main dispatch_sync 必死锁，group-wait 2s 超时承载，
  超时语义官方在调用方 deadline）。
- **P5** `pthread_main_np`→`[NSThread isMainThread]` 全量 47 用点（42 `!=1`+3 `==1`+2 裸）：
  官方探针全走类方法（0x8366c 类引用+0x83670 objc_msgSend$isMainThread），官方 U 无
  `_pthread_main_np`。语义等价（均判宿主主 pthread）。U 换 `_pthread_main_np`→`_NSThread`。

## 三、①U 符号源码引入类残差总表（补丁后）

- **已收敛（本批）**：`to_stringEl`/`to_stringEx`（→官方集合 {Ei,Ed,Ej,Ey} 全同）；
  `_strtol`→`_strtoull`；`_pthread_main_np`→`_NSThread`。
- **销项**：`timed_mutex::try_lock_for`——双侧均无此 U（官方/自建 timed_mutex 符号集全同：
  C1/D1/unlock U+try_lock_until steady 实例化 t；micro-stray S3 已收敛），无引入面。
- **official-only 归档**（他域/登记，非本批动作）：EH 族（`__ZSt9terminatev`/`___cxa_begin_catch`/
  `__gxx_personality_v0`/`___chkstk_darwin`/`_objc_exception_rethrow`）=abi-eh 域——旗标实验证明
  `GCC_ENABLE_CPP_EXCEPTIONS=YES` 无源 catch 亦涌现 `___cxa_*`+`__ZSt9terminatev`（`__gxx_personality_v0`/
  `___chkstk_darwin` 未涌现，需 EH 构造/大栈帧，域内跟进）；SC/CV/CMSample/`SCScreenshotManager`
  =链接形态（§一.2）；ghost 绘制族（`CATransform3DIdentity`/`CGPathAdd*`/`NSRectFill`/
  `NSCalibratedRGBColorSpace`/`NSFontWeightMedium`/`CAKeyframeAnimation`/`CAMediaTimingFunction`/
  `kCA*`/`NSGraphicsContext`/`NSBitmapImageRep`/`NSValue`/`NSConstant*`）=ghost 域；`_SecCode*`
  =helper-identity-signing；`_strcmp`=BackgroundInputWorker::Execute（global-input 域）；
  `_memset`=libc++ `vector<uchar>` ctor 模板实例化（codegen 涌现，非源码引入面）；
  `_uv_now`=ghost lease（§一.8）；`_NSAssertionHandler`=[I] 断言→日志代中止分歧族；
  `_objc_setProperty_atomic`=属性声明形态（需逐属性官方声明证据，登记不盲翻）；
  `_napi_create_array`/`_napi_get_arraybuffer_info`/`_napi_get_value_string_utf16`=NAPI 包装
  风格用点（登记）；`_CFRunLoopStop`/`_CFRunLoopWakeUp`/`_CFMachPortInvalidate`=官方 runloop
  集成形态；`_objc_autoreleaseReturnValue`/`_objc_retainAutoreleasedReturnValue`/
  `_objc_retainAutorelease`/`_objc_storeStrong`=MRR 返回值 codegen 形态（登记）。
- **rebuilt-only 归档**：`_dispatch_group_*`/`_dispatch_semaphore_*`/`_dispatch_source_set_cancel_handler`
  =node 宿主形态（③裁定）+其他既有用点；`_napi_get_uv_event_loop`=ProbeMainPumped（pasteboard
  域裁定承载）；`_objc_autorelease`（vs 官方 ReturnValue 族）=MRR codegen；`_objc_setProperty_nonatomic(_copy)`
  =属性声明形态；`_OBJC_EHTYPE_id`+`___objc_personality_v0`=objc-exceptions @catch(id) 用点；
  `_CGPreflight/CGRequestScreenCaptureAccess`=TCC 前置面；其余（NSDistributedNotificationCenter/
  NSTrackingArea/NSClassFromString/NSEventTrackingRunLoopMode/CGWindowListCreateImage/
  CGDisplayIsMain/NSInsetRect/CGContextFillRect+SetRGBFillColor（vs 官方 NSRectFill 族）/
  CFDictionaryCreateMutable+AddValue/fmod/calloc/___stderrp/__tlv_atexit/kCFNull/
  napi_reject_deferred）=各批已登记等价承载，维持。

## 四、验证记录（2026-11-21 本机执行）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 补丁演练 | `python3 batches/notpursued-review.py /tmp/notpursued-review/generate-mac-rebuilt.py` | 5 组锚全命中（14959→15023 行计数） |
| 重生成 | `python3 generate-mac-rebuilt.py`（/tmp） | 136 exports / 136 implemented；`--verify` LF 规范化后逐字节一致（837903B） |
| 全新构建 | `node-gyp configure && make ax_native_mac_rebuilt`（/tmp，gyp include 本地化） | **0 error**；866,728B；warning 20 条/16 类全存量（P1-P5 hunk 零新增；`cgOnscreen`/sign-compare 等均在未触碰段） |
| U 收敛 | `nm -p` + `comm` | to_string={Ed,Ei,Ej,Ey} 与官方全同；`_strtol`→`_strtoull`、`_pthread_main_np`→`_NSThread`；无新增杂散 U（§三） |
| ② 旗标对照 | /tmp/notpursued-review-eh（同源+GCC_ENABLE_CPP_EXCEPTIONS=YES，全新 configure build） | 克隆名零重排（仅 MergedGlobals 计数+1、AsyncWorkerD2.cold.1 消失）；`___cxa_*`/`__ZSt9terminatev` U 涌现 |
| helper 形态编译 | /tmp/notpursued-review-helper（-DDRORA_PIP_HOST_HELPER） | **0 error**；`_dispatch_sync` 入/`_dispatch_group_*` 出（官方形生效） |
| 双 addon 回归 | `node probe-matrix-v2.mjs <addon> <out.json> 650`（Finder 650 活靶；官方×3、repo 13:18 产物、patched×3、helper×1） | **patched ≡ repo 产物（0 专属差，376/240 字段两级 flatten）**；patched 自差=1 字段（Finder 侧栏 bounds 1-3px 漂移，与官方自差集同类）；**helper ≡ node 形态（差 1 同噪声字段）**；official 差 2 字段=环境条件性既有差（ZCode app pid 69852 自身窗口位于 (400,300)：官方可见、两自建产物均 null——patch 前后一致，非本批引入，登记待 elementAtPoint 域甄别） |
| 真生成器未动 | `wc -l`=14958、`grep -c notpursued-review\|DRORA_PIP_HOST_HELPER`=0；repo gyp/build 会话内变更（EH 旗标+13:18 重建 786,856B）=abi-eh 域动作 | ✅（工作树 M 为前批未提交改动） |

## 五、已知限制（[I] 汇总）

- P1 边界：d∈(2^63-1024,2^63) 官方 fcvtzs 门走 `%lld` 饱和打印、自建 `(double)(long long)d`
  回比较走 `%g`——与既有 `AxCoerceValueToString` 承载一致（[E] 整数路径已验），AXValue
  现实值域不可达；探针面无可达差分样本（patch 前后输出全同实证）。
- elementAtPoint (400,300) ZCode 窗差：仅官方宿主可见（pid 69852=ZCode app 自身窗口），
  环境条件性既有差，patch 前后一致；域归 elementAtPoint/CG 窗过滤，登记后续甄别。
- probe 组2 活树样本（captureApp elements/sample）存在时序漂移——官方/自建自差集同类噪音。
- helper 形态 off-main dispatch_sync 在 node 宿主死锁（=官方语义，默认不编译；仅编译+直调
  行为等价验证）。
- `.NNN`/`.cold` 计数差=全 TU 局部符号序（终判依据见 §一.1），不随旗标。
