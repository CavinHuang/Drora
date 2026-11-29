# 盘点收口（inventory-cleanup）对照清单 + 未知缺口裁决登记（2026-11-20 裁决员）

来源：未知缺口盘点（双 addon 探针 /tmp/axdiff/valcheck.mjs、epochcheck.mjs、
dumpwins.mjs、listexports.mjs + 官方/自建 cstring 与 U 符号差分）。裁决三类：
①属六域范围→追进对应域补丁；②独立小块（<50 行）→本批次 cleanup；③大块→本表登记
下批不扩范围。

## 一、裁决总表

| 盘点缺口 | 裁决 | 落点 |
|---|---|---|
| 输入域第二层值校验（ToPid 族 5 函数，行为级） | **①** | injection-fidelity.py 追加 P7a-P7e（scrollToPid 侧 P2b 已有） |
| capture epoch 租约 ack 语义反转 | **已覆盖** | residual-sweep.py P1-P4（epoch 模型重写；真生成器待执行） |
| screenCaptureProbeWindows 枚举过滤规则缺失 | **已覆盖** | residual-sweep.py P7（mask 0x11/过滤族/微窗排除） |
| AXEnhancedUserInterface 写入开关 | **已覆盖** | capture_details.py（warm 路径写 AXEnhancedUserInterface=true） |
| os_signpost 性能遥测（pip.* 4 名） | **已覆盖（有意分歧）** | pip-frame-stream.py PipLog 承载（limitation 7 已记录） |
| ZCODE_CUA_PIP_DEBUG + /tmp/pip-debug.log | **已覆盖** | pip-frame-stream.py PipLog 门 |
| text_too_long 错误码 | **已覆盖** | injection-fidelity.py P1d |
| responsibleProcessPid 实义缺失 | **②** | 本批次 C1（libresponsibility dlsym） |
| 其余 12 项（见登记表） | **③** | 下批登记，本批不扩范围 |

## 二、②类补丁清单（batches/inventory-cleanup.py，1 锚）

- **C1 responsibleProcessPid 实义化**：官方独有 cstring
  `responsibility_get_pid_responsible_for_pid`（libresponsibility 私有符号 dlsym 名）；
  自建恒 `-1` 探针形态桩（cstring/源码 0 命中）。实现：dlopen
  `/usr/lib/system/libresponsibility.dylib` + RTLD_DEFAULT 双探 dlsym（同 TCC.db 域
  libsqlite3 弱解析模式），签名按 WebKit 同名声明 `int(int)` 族 [I]；坏参/解析失败/
  pid<1 → -1（v2 矩阵探针格双侧 -1 一致保持）。
  **演练对照（[E]，/tmp/cua-gap-adjudication/probe-gap.mjs 双 addon）**：
  无参/`'x'`/0/-5 → -1 双侧一致；`responsibleProcessPid(process.pid)` → **91805 双侧
  一致**（官方真路线返回责任进程 pid；旧自建恒 -1 = 差格，本补丁闭合）。

## 三、③类登记表（大块/证据不足，下批处置，本批不扩范围）

1. **Helper 身份/签名校验常量族**（suggestedDomain：helperMain/peerVerifier 身份门，
   无对应六域批次）：官方独有 cstring `dev.zcode.cua-helper` + `.dev`/`.pip-frames`/
   `.pip-input`/`.pip-input-ownership`/`.window-capture-sample` 六变体 + SecRequirement
   默认串 `certificate leaf[subject.CN] = "zcode-cua-helper-dev"` + worker 标签
   `zcode-cua-background-application-open`；配套 U 符号
   SecCodeCopySelf/SecCodeCopyDesignatedRequirement/SecCodeCopySigningInformation
   （自签名自省）+ JSON 键 teamIdentifier/auditToken/logicalBundleId/logicalPid/
   actualOwnerBundleId/actualOwnerPid。自建 verifyProcessCodeSignature 仅接受调用方
   requirement、无内置默认。估算 >50 行（自省函数族+JSON 输出面）。Drora 改名后应
   映射 drora 对应串（契约键单一出处原则）。
2. **ZCODE_CUA_CURSOR_OVERLAY / ZCODE_CUA_GHOST_CAPTURE / ZCODE_CUA_LIVE_NATIVE 三键**
   （helper 运行时 env 开关面）：仅键名 cstring 证据，各键控制的行为分支未反汇编——
   写 getenv 无行为即死代码，待分支语义取证后实现（PIP_DEBUG 已由 pip-frame-stream
   复刻；Drora 改名映射 ZCODE_CUA_*→DRORA_CUA_* 待契约登记）。
3. **AX 批量读取面**（读树性能）：官方独有 U 符号
   AXUIElementCopyMultipleAttributeValues + AXValueGetType( + AXValueGetTypeID、
   函数 AxBatchRead、诊断 tag `copy_multiple_attribute_values`；自建逐属性
   CopyAttributeValue。>50 行。
4. **surfaceKind/对话框窗口分类面**（窗口/表面拓扑）：openAndSavePanelService owner
   判定 + open-panel/save-panel/attached_dialog/popover/surfaceKind/panel_hit_testable
   + AXSheet/AXDialog/AXPopover + CopyInteractiveWindowsAtPoint/IsPipSurfaceContainer。
5. **ImageIO 编码/图像统计检查面**：CGImageSourceCreateWithData 族 7 U 符号 +
   格式族 jpeg/jpg/public.jpeg/public.png/net.daringfireball.markdown/md + 统计键
   dominantColorPixelCount/distinctColorBucketCount/maxChannelRange/… （自建
   NSBitmapImageRep 路线替代，编码器替换+统计面 >50 行）。
6. **outcome/诊断码词表全族 ~50 码**（跨域 EndOutcomeToJs/BeginOutcomeToJs/
   MouseDownOutcome 结果码）：deadline_exceeded/focus_mismatch/capture_lock/
   windowserver_frontmost/… 子串级自建 0 命中。词表需挂在对应行为载体上（focus
   guard/worker/capture 诊断等），与 7/8/9 条联动，单独登记常量无意义。
7. **synthetic focus guard/焦点防护实现族**：SyntheticFocusLedger/SyntheticFocusSession/
   BeginFocusLocked(Detailed)/FocusGuardRestoreFrontmost/PostFocusRecord/
   g_focus_guard_prev_frontmost_pid/MakeSyntheticActivationClick/EnforceActiveState/
   PreventActivation/ReenableActivation/IsFocusStealPrevented 符号族 +
   NSWorkspaceDidActivateApplicationNotification 观测。injection-fidelity.md
   limitation 5/6 已预留 ClockUptimeNanos/SLPSPostEventRecordTo 待接（focus 域批次）。
8. **后台开应用 worker 深层**：OpenApplicationInBackground(Async)/
   BackgroundApplicationOpenResult/BackgroundInputWorker/BackgroundInputOperation +
   `[Computer Use][background-app-open] completion_error=%ld` + 相位词
   Settle/Elapsed/Always/Global + WaitForChildrenStableUntil settle 等待。
9. **OS 版本探测门**：/System/Library/CoreServices/SystemVersion.plist +
   ProductVersion + 断言串（os_version_check.c）+ availability_version_check/
   __isPlatformVersionAtLeast(.cold.*)。探测本体小，但门控的 API 路线分支
   （SCStream 等新 API 可用性）未反汇编——无消费方的探测=死代码，整面登记。
10. **PiP 内部测试钩子字面量族 12 个**（fixture 层）：pipSimulateForeignContinuation
    PassThrough/pipSimulatePersistentCaptureFailures/… /pipStartInteractionTestPanel/
    projectFrameContentForTest 等。属 PiP 域（ZcPipController 内部方法，非 NAPI 导出，
    双 addon 导出面 136=136 一致），方法体未取证，无法忠实复刻；待 PiP 域 fixture
    批次反汇编后实现。
11. **ZCodeOneShotStreamOutput 委托类（70 行）**：SCStreamOutput/SCStreamDelegate 七
    方法（stream:didOutputSampleBuffer:ofType:/stream:didStopWithError:/frameHandler
    set/get/errorHandler set/get/.cxx_destruct），官方 __objc_classname 独有。注意
    pip-frame-stream.md 已核实官方 verified 连续帧主路径 = SCScreenshotManager 定时
    截帧（非持久 SCStream）——本类的创建/触发路径未取证，孤立复刻即死代码；登记待
    取证（属 PiP 帧流域）。
12. **ZcPipController 官方独有方法 103 个（nm 实测 116 vs 31，估 ~1550 行）**：
    interaction monitor/ownership probe/displayLink/verified 模式/NSWindowDelegate
    三事件/simulate* 8 测试钩子。属已知 PiP 域内深缺口，规模上为最大单块，下批 PiP
    域专项。

## 四、演练验证（本 ask 执行，/tmp/cua-gap-adjudication 独占副本）

1. `python3 batches/inventory-cleanup.py` → `applied 1/1 patches`（C1 锚中）。
2. `python3 batches/injection-fidelity.py` → `applied 33/33 patches`（P7a-P7e 与既有
   28 锚零冲突，含同副本先后应用）。
3. `python3 generate-mac-rebuilt.py` → `generated src/ax_native_mac.mm: 136 exports,
   136 implemented, 0 validators, 0 placeholders`。
4. `node-gyp configure && make ax_native_mac_rebuilt`（node 24.14.0 / node-gyp 12.4.0；
   演练副本 binding.gyp 的 include_dirs 相对路径按副本布局调整，真文件未动）→
   SOLINK 成功，6 条既有告警、无新增（与 pip-frame-stream 批次记录的既有告警量级
   一致）。
5. 双 addon 探针（probe-gap.mjs：官方 ax_native.node vs 演练产物；全部安全样本 =
   校验必抛路径 / pid=0 / 只读查询，不触达真实进程）→ **12/12 逐行一致（diff 为空）**，
   见上文 C1 与 injection-fidelity.md P7 演练记录。
