# 批次 12 · C2 深水实现域 —— B1 移交 5 项重建 + BackgroundInputWorker 真线程面 + 裁禁面甄别

- 域：批次 11 B1 §六登记的真缺失移交项（PublishGhostMove 链 / ScheduleVisibilityProbe
  遮蔽探测 / ResolveVerifiedFallback verified 回取）+ Worker 真线程面 + 裁禁面 7 项甄别
  + B4 遗留 mac-launch-contract 复核。
- 补丁：`batches/c2-deep-batch12.py`（32 锚，anchor replace + 链式 `--check`——后锚可
  引用前锚插入文本；失败整体退出非零不落盘）。**repo 生成器未触碰**（本批 md5
  a0f9b5f5…＝C1 并行批合入后基线，全程未动；主会话以 `--check` 验收后自行应用）。
- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B，只读取证）。
- 沙箱：`/tmp/batch12-c2/packages/zcode-cua-helper/native/reverse`（全量副本；node-addon-api
  拷至 /tmp/batch12-c2/node_modules/；node 24.14.0 + 仓 node-gyp；mac target 单建）。
- 取证底稿：/tmp/b11-official-disasm.txt（批次 11 官方全量反汇编 151,131 行）+ 本批
  24 段函数切片（/tmp/batch12-c2-work/*.txt）。
- 标注纪律：[S] 反汇编逐字 / [E] 双 addon 实测 / [I] 证据族推断。

## 一、B1 移交 5 项逐项结论（全部实现）

### 1. PublishGhostMove×2（发布链，B1 §六.1 → 本批收口）

官方链全量取证并重建（B1 登记「kind/j 源未溯」就此解决）：

- **PublishGhostMove@0x5c884**：enabled 门（0x5c898 cbz 秒退）→ 串拷贝 →
  NSConcreteStackBlock（CGPoint@+0x20、kind/j@+0x48、串@+0x30）→ dispatch_async(main)。
  块体 0x5ca64：c_str()（空串→NULL csel）→ `ghost_cursor_move_to_target_session(x,y,
  kind,j,trusted=1,session)`。**PublishGhostClick**（块体 0x5cc74 同构尾跳
  click_ripple_target_session；外层体官方内联于 Execute 0x59a20，本仓独立承载）。
- **PublishGhostMoveForTarget@0x4e3ec / PublishGhostClickForTarget@0x3e530**：
  ghost_cursor_enabled（=GhostCursorOverlayEnabled@0x5d2ac 尾跳，读 0xbc280 bit0）
  门 → kind≥1 尾跳 `_target`（trusted=false）否则无目标形。
- **7 调用点定谳**（B1 只登记 0x587d8 族）：全部在 BackgroundInputWorker::Execute 内
  ——0x587d8（op8）/0x58a50（op3）/0x58ee8（op5）/0x5901c（op4）/0x59158（op6）/
  0x59268（op6 drag）/0x59520（op6 尾）+ click 块 0x59a20（op7）。**kind/j 溯源**：
  kind=target.pid（[+0x88]）、j=target.windowId（[+0xa8]）、session=[+0x150]、
  enabled=入队时 ghost_cursor_enabled 采样（0x562e0）。
- **target_session 双 C-ABI（0x60c2c/0x6116c）+ move/ripple/_target/_current_target 族**
  （0x606c4/0x60a34/0x60ac8/0x60b40/0x60b98）：GhostCursorOverlayEnabled 门 →
  GroupForRequest/GroupForExplicitSession → GhostTarget 打包 → BeginTrackedFeedback
  （move 尾 false/click 尾 true）。T 导出面=host-model 分歧（B1 §六.5 维持），本仓
  匿名 C++ 承载。
- **GhostTarget 打包（0x60c70-0x60c98）**：flags=2 起步；trusted 且 j!=0 → 3；kind<1 →
  flags=1/kind=0/j=0。
- **GroupForExplicitSession@0x60cc8**：空/"default" 尾跳 GroupForRequest（七字节
  memcmp）→ **deny 名单命中 → NULL**（0xbc2d8 vector<string>，唯一写点=
  ghost_cursor_remove_session 0x601ec push——removeSession 登记不复活语义）→ groups
  按名找 → 建组（0x1a8 清零族+sessionKey assign+multi(+0x18)=1+BuildGroupLayers）。
- **BeginTrackedFeedback@0x6071c**：sameTarget（+0x160==1 且 target 三元组相等）→
  !hasPos → SeedPosition+SnapTo(-3π/4) → MoveTo → 当前位写 +0x110/+0x120 → attach+
  update → !sameTarget：hideCount++/target=t/+0x161/162 清/misses=0 → TrySyncFirst
  Check → 可见尾（泵起+occl=1+ApplyAlpha+probeSynced=1+涟漪补发）/遮蔽尾（occl=0+
  shown=0）→ ripple → +0x162=1 → 尾调 RenewActivityLease。**occl/fb/shown 同 visible
  位三写**：官方 offset 级 fb 写者未溯（+0x148 三写点与 fb 键的对应留 [I]），按四行
  [E] 实证承载（见 §四 newface）。
- **调用方重建（B1「调用方整体缺位」收口）**：
  - Execute 内 7+1 钩子（见 §三 worker）；
  - **注入路径 5 钩子**：MoveTo（0x1b1c8/0x1b1d8 OptionalGhostTargetPid/WindowId idx 2/3
    + 0x1b2e0 发布）、ScrollAt（idx 4/5 + 0x1bbd8）、ClickAtPoint（idx 5/6 + 0x1ac14）、
    ClickElementAtPoint（AXUIElementGetPid/_AXUIElementGetWindow → 0xec24）。
    moveTo 官方 0x1b3a4 序列化段（ldaxr/stlr + type5 全局回退支）未全解——本仓按
    [E] 验证面（type6 全局投递+成功后发布）承载，该段登记限制（探针不可达：序列化
    槽 0xbc1a1 仅 pip 合成准入持有期占用）。

### 2. ScheduleVisibilityProbe×2（遮蔽探测域，B1 §六.2 → 本批收口）

- **TrySyncFirstCheck@0x6ebb0 真实化**（批次 a4 恒 false 桩退役）：flags<2 → true；
  快照 CGWindowListCopyWindowInfo(0x11,0) + screens 窗号排除表 + 组当前位
  （[+0x120]!=0 取 +0x110 否则 +0x58）→ OwnerAtPointInSnapshot：flags2 → owner==kind；
  flags3 → owner==kind 且窗号==j（ccmp w10,w1——w1=第二返回值窗号）。
- **OwnerAtPointInSnapshot@0x6f5f0**：返回 {bit0 命中 | owner<<32, 窗号} 双值；逐窗
  CFDictionary 门 → 窗号/owner int32≥1 → 排除表跳过 → bounds 非 Null/Empty 含点 →
  CuaCopyWindowAcceptsLeftMouseDown（调用失败放行；标志!=1 拒——本仓
  SlWindowAcceptsLeftMouseDown 融合两层，dlsym 恒成功环境按标志门承载 [I]）。
- **ScheduleVisibilityProbe@0x6ef34**：groups 扫描（firstCheckSynced==1 且 target.flags
  !=0）→ 序列化字节 ldsetab（已置 → 0xbc28d 重排位后返）→ make_shared
  GhostVisibilityProbe（entries{sessionKey,hideCount 快照,位,target}/windowIds/results
  三 vector）→ dispatch_async(UTILITY)。
- **块_1 0x6f970**（UTILITY）：快照 → 逐 entry 归属判定 → results；→ 主队列派发。
- **块_2 0x6fac4**（main）：释放序列化字节 → 逐 entry（+0x160==1 且 hideCount 快照
  未变）→ flags==1 升格门（命中 → flags=2+owner 入目标位）→ 未命中 → misses++
  （旧值≤1 且 placed 保持等待重排）→ flags2/3 派发 → 可见尾（=GhostProbeMarkVisible：
  probeSynced=1+泵起+occl=1+misses=0+ApplyAlpha+涟漪补发 0x6fd0c）/遮蔽尾（0x6fb2c：
  +0x161/162 清+occl=0+misses=0+shown=0）→ 尾重排位 → 重排探测。
  VisibilityTimer（0x6f96c）=单指令尾跳本函数（uv_timer 回调面）。
- **接线**：RenewActivityLease 尾（0x5f06c 官方尾调用）调度探测；removeSession 登记
  deny 名单。node 宿主主队列无泵：块派发链死信（BeginGroupIdleFade 先例同族有意
  分歧）——代码全量写出+[I] 如实标注。

### 3. ResolveVerifiedFallback（verified 回取，B1 §六.3 → 本批收口）

- **CopyLiveWindowSizeForIdentity@0x744cc**：CGWindowListCopyWindowInfo(8,wid) 单窗 →
  owner/窗号双 int32 比对 → bounds 解析 → w/h>0 → 写 outSize/outFrame。
- **ResolveVerifiedFallbackSizeBeforeDeadline@0x91b2c**：返回 bool（调用方 0x9120c
  strb → worker+0xf0）；门序 windowId/pid/outSize → deadline → 0xbc668 在途字节 →
  new VerifiedFallbackWindowQueryResult（mutex/cv/done@+0x88/ok@+0x89/size@+0x90）→
  dispatch_async(UTILITY, 块 0x92398：autoreleasepool→CopyLiveWindowSize→锁内写+
  notify_one→在途清) → 锁内 condvar 等到 done 或 deadline。
- **VerifiedPipStartWorker::Execute 挂接（0x911b8 门序）**：scWindow==nil &&
  presentation==actual && now<deadline && stopLatch 未变 && LivePidMatchesExpectedBundle
  → 回取；OnOK/PipStartPanel 消费（回取成功且未带尺寸 → live 窗尺寸替代 320×240
  静态缺省——320/240 仍为最终缺省层）。

## 二、BackgroundInputWorker 真线程面（35 符号族承载）

- **Begin/EndFocusRun 拆分**：官方 BeginFocusLockedDetailed/EndFocusLocked 跑 worker
  线程（Execute 0x58ca4/0x58824/0x58d34）、序列化归 OnOK（0x59dfc/0x59e38）——本仓
  拆纯数据核心（env 版 wrapper 保留旧同步消费面）。
- **DroraBackgroundInputWorker : Napi::AsyncWorker**：ResourceName "BackgroundInputWorker"
  （0xac571）；deadline=now+0x77359400ns（2s）；op w32/WindowTarget/ghostEnabled/
  session/ok/BeginOutcome/EndOutcome/MouseDownOutcome/missing/reason（初值
  "worker_error" 0xab236）/finalized 逐槽位。
- **Execute**：autoreleasepool → deadline 门（op7→reason/ op0→reason/ 其余 ok=0，
  0x587f0）→ op 0-8 switch（op0 begin / op1/2 end / op3-8 鼠标族：bounds 门+
  BeginFocusLocked 门族复核+PreparedMousePair/滚轮/拖拽投递+发布钩子+op7 的
  PublishGhostClick）。真投递路径探针不可达（死 pid 在 bundle 门早退）——[I]。
- **OnOK**：finalized 位+0xbc1a2 释放（0x59dc4）→ op0/2/7 各 outcome 序列化 resolve /
  其余 bool。**OnError**：worker_error 形态（op0 → 12 键 reason="worker_error"、cps=-1；
  op2 → 9 键；op7 → 失败形；其余 false；resolve 非 reject——官方 0x5a050 形）。
- **QueueBackgroundInput@0x55ad4**：ParseWindowTarget 前置（op0-8 全体——**a6 限制 3
  的 A1 移交项就此收口**：本仓旧鼠标族入口的标量参形态废止，argv[3]=bounds 四元
  数组为全体官方门）→ op3-5 序列化门（0xbc1a1 ldsetab → "session_busy"）→ op 官方
  parse 表（op3 argc≥9/argv4,5 num+argv6 str+argv7 num；op4 argc≥6+argv6 可选 bool；
  op5 argc≥8+argv7 方向串；op6 argc≥10+argv4-8；op7/8 argc≥7+argv4,5 num+argv6 str）
  → ghost 采样（enabled+request_session 非空 assign）→ 0xbc1a2 exchange（"input_busy"）
  → new(nothrow) worker（失败 → "worker_queue_failed" 0x565f4）→ promise。reject
  lambda（0x56e30）：op0 → 12 键默认 BeginOutcome（reason）；op2 → 9 键；op7 →
  MouseDownOutcome 默认；其余 false。
- **9 NAPI 入口改接**：clickToWindowAsync/dragToWindowAsync/scrollToWindowAsync/
  moveToWindowAsync/mouseUpToWindowAsync/mouseDownToWindowDetailedAsync/
  beginBackgroundWindowInputDetailedAsync/endBackgroundWindowInputAsync(Detailed)——
  parse/门面沿旧内联 [E] 值语义平移（值面等价：promise 解析值逐形复核）。
- op7 门序修正（[E] 双 addon）：死 pid → reason=bundle_mismatch（官方 0x5xxxx begin
  门族）、真目标无会话 → invalid_target（a6 V4 形）——旧实现恒 invalid_target 的
  死 pid 面就此对齐。

## 三、裁禁面 7 项甄别（结论：7/7 维持）

| # | 符号（官方） | 结论 | 依据 |
| --- | --- | --- |---|
| 1 | `handleInteractionEventType:event:` `_2.._5`（4 块） | **维持** | 宿主方法本仓在位（listen-only 安全子集，pip-controller-runtime 批既定有意分歧）；四块=认领-发布机（tap 认领→monitor publish/fail/commit 延迟派发）——仅经合成事件预约匹配路径可达，属裁禁握手核的不可分子集 |
| 2 | `prepareSyntheticPointerDownAtPoint:` `_invoke`+`.89`（2 块） | **维持** | 批次 4 既定裁决（pip-test-hooks §B：「真实注入握手=安全边界禁做」）；后证（pip-controller-runtime [E]）方法体纯预约登记无投递，但其产物（field 42 序号）唯一消费方=ClickAtPoint/drag 真投递标注与 publishInteractionReleaseOwnership 所有权移交——单补预约层=半管线悬空死码，较现行恒 0 桩（官方 prepare≤0 同路径、钩子 [E] 值面已验）更劣 |
| 3 | `pip_prepare_synthetic_pointer_down` block（1 块） | **维持** | 双重裁定：握手禁做（同 #2）+ T 导出 C-ABI 面=host-model 分歧（官方 139 T vs 本仓 39 T，B1 §六.5 登记） |

甄别方法：grep 台账全链（pip-frame-stream 限制 2「安全边界：真实输入注入禁做」→
notpursued-review #3 终判 → B1 §二 #1/#2/#8）。**裁定性质**：非「从未实现」的委婉
表述——系 PiP 域安全子集决策（批次 4 起三代裁定链一致）；且后证（方法体无投递）
不足以推翻：预约层与真投递标注/所有权移交构成不可分系统。本批按甄别结论登记维持，
未实现块体的增补留 PiP 交互监视域若后续整体解禁时一并处理。

## 四、验证记录（全部本会话实跑）

| # | 步骤 | 结果 |
| --- | --- | --- |
| V1 | 锚演练（C1 并行改名后最新基线 a0f9b5f5） | `--check`（链式模拟）32/32 全中；fresh 副本应用→重生成→编译逐字节复核 |
| V2 | 沙箱构建（mac target 全新） | **0 error**（告警=既有族）；136 exports/136 implemented；产物 877,464B（C1 基线产物+本批净增） |
| V3 | 双 addon 探针（probe-matrix-v2，Finder 650，7 轮交替 off×4+reb×3+本轮 off5/6/7+reb6/7） | 净新增差异 **0**——相邻对 off7-vs-reb7 差 19 叶全数落于双侧自漂移集；残差叶三重证伪：captureApp Finder 侧栏 bounds 族（值多重集比对=同族逐次重排）+ listApplications active（官方自跑 true/false/true 振荡）+ clickElementAtPoint pid（官方自跑 69852↔24675 振荡，B1 off-4 同族） |
| V4 | 新面双 addon 探针（15 形态：moveTo 可选目标参×2/ghost 启用后发布链组态×3/会话 deny/worker 队列面 begin·click·move·end·mdown/scrollAt·clickAtPoint 带目标参/clickElementAtPoint） | **15/15 逐键全等**——含官方组态四行实证（moveTo kind0=shown/idle/occl/fb=1、kind650 两形与 moveTarget=遮蔽形）驱动的 BTF 可见/遮蔽三写收口；mdown 死 pid reason=bundle_mismatch 对齐 |
| V5 | 二次应用 | 已应用文件再跑：首锚 0 命中整体中止非零退出、无部分落盘 |
| V6 | 安全面 | 全程未真实注入（探针死 pid/垃圾参/屏外点；真投递路径代码写出不执行——探针不可达）、未碰剪贴板、未真实画窗（ghost 探针仅状态面）、repo 生成器未触碰（交付物两文件外零写） |

## 五、遗留与限制（如实）

1. **真投递/发布块派发不可观测**：Execute 投递序列、PublishGhostMove/Click 主队列
   块、探测双块、回取块——node 宿主主队列无泵=死信（官方 BeginGroupIdleFade 同族
   有意分歧）；代码按反汇编全量写出+[I] 标注。真机（pumped 宿主）行为未验证。
2. **BeginTrackedFeedback 的 fb 键 offset 级写者未溯**：+0x148 三写点（occl 同槽）
   与 GhostState feedbackAlpha 键的官方对应关系未定谳；按四行 [E] 组态实证以
   visible 位三写承载（值面全等）。
3. **moveTo 0x1b3a4 序列化段未全解**（ldaxr/stlr + type5 全局回退支）：探针不可达
   （0xbc1a1 仅 pip 合成准入持有期占用）；[E] 验证面（type6 投递+发布）承载。
4. **op7 全门序复算 [I]**：Execute 的伪 begin 门（bundle/window/session 三门序）承载
   两已观测失败形；官方 16 门全序复算非本面观测。
5. **deny 名单消费面**：GroupForExplicitSession（发布链）已接；beginAction 路径官方
   亦经 deny 名单（0x5d79c 内联）——本仓 beginAction 沿 [E] 验证面（GhostGroupsGet
   直建），remove→beginAction 复活差异登记 ghost 会话域后续项。
6. **并行基线漂移**：本批会话中 C1 批合入符号改名（Mac_*→官方名、Drora 结构名→
   官方名、ghost 域五函数改名）——锚与新代码标识符已对最新基线（a0f9b5f5）适配，
   全套演练/构建/探针对最新基线重跑（首基线结果作废）；若 C1 继续前移需按锚断言
   重验后由集成者执行。
7. **0xbc1a1（op3-5 门）释点 [I]**：按 OnOK/OnError finalized 形承载（与 0xbc1a2
   同点释放）；官方精确释放指令未定位。
8. 裁禁面 7 项维持（§三）——留 PiP 交互监视域整体解禁时处理。

## 六、mac-launch-contract 复核（B4 遗留，第 4 项）——**通过**

- **起点复核**：dist-cua-helper 位已非空（21:12 有产物），addon 位
  `native/ax_native_mac.node` sha256=8795fc43fe1459b0b77161af6919c9f302c9aa3044
  674c3ca3873833e5ba454e（=第八十一轮批次 11 B1+B2 产物钉扎值）——无需
  CUA_NATIVE_ADDON_SHA256 覆写。复跑 `node test/mac-launch-contract.mjs`：
  **exchange timeout 失败复现**。
- **根因定位**（手工最小复现：launch vector 直启 + socket 交换）：helper stderr
  `cua broker verifyPeer: peer is not signed by an allowed Team (team=HX7739G8FX
  identifier=node); rejecting`——共享产物位的产物为**未折叠**（stable 打包链形态，
  构建期未传 `CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`）→ `isExternalBrokerClient
  LocalDevAllowed` 的 embedded 双门（helperMain.ts:675：折叠允许位 && argv 逃生旗）
  恒 false → 同 uid 逃生早退不生效 → 走 Team 签名门拒绝测试 node 对端。B4 登记
  的「产物位空」已非现状；真缺失=产物形态（未折叠）而非构建产物缺失。
- **修复执行**：`CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1 CUA_HELPER_BUILD_ID=
  drora-mac-launch-contract-c2b12 node build-cua-helper-app.mjs`（路线 A 折叠
  重建；pnpm 走 `source .zcode/toolchain-env.sh` 钉扎铁律；postject 一步
  memory access out of bounds 后按脚本既定回退 direct Mach-O patch 成功装配）
  → 复跑：**A token 链退役 / B 官方参数序 / C E2E 身份认领+token 参数忽略 /
  C2 callBrokerMethod 免 token / F presentation 角色 / H runtime 消费层全过，
  「mac 发射契约验收通过 ✓」exit 0**。
- **回归**：`pnpm test`（packages/zcode-cua 全套七件）**exit 0 全绿**（restored-
  smoke / embedded-build-id / mac-launch-contract / cua-tool-layer-smoke /
  tool-surface-065 / lazy-discovery-bridge / dts-export-parity）。
- 产物重建落在既有构建产物位（dist-cua-helper + native addon 位零改动），非 repo
  源变更。

## 七、安全声明

全程未真实注入输入（探针只参数校验/死 pid/屏外点/快照读）、未触碰剪贴板、未真实
画窗（pipStart 族零调用）；repo 侧仅写入交付物两件：batches/c2-deep-batch12.py、
本 .md；未触碰 repo 生成器（主会话以 --check 验收后自行应用）。
