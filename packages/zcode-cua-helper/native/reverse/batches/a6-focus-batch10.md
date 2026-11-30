# A6 合成焦点/SkyLight 域对齐报告（a6-focus-batch10，2026-11-21）

官方基准=`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（3.19.1，1,088,928B，136 导出，符号表与 3.18.2 零差分）。
补丁=`batches/a6-focus-batch10.py`（4 锚：A1-forceTerminate / A2-readers / A3a-enforce-front /
A4A5-bg-input-block 段替换）。锚基线=批次 10 主会话 A1+A7 合入后的生成器（15,443 行）。
取证工具：`otool -tV`（切片按 nm 符号边界）+ `nm -p` + strings 偏移 + 双 addon 探针。
标注纪律：[S]=反汇编/字节逐字；[E]=双 addon 实测；[I]=按证据族推断。

## 一、域符号甄别结论（任务书 ~23 符号）

| 类别 | 符号 | 结论 |
| --- | --- | --- |
| 真缺失（本批还原） | MissingSkyLightSymbols 结构+序列化 | [S] 5 字节 {SLEventPostToPid, SLEventSetIntegerValueField, CGEventSetWindowLocation, SLPSPostEventRecordTo, GetProcessForPID}；worker op=0 实时填充（0x58cd4-0x58d2c），sync stub/reject 路径恒零 |
| 真缺失 | BeginOutcomeToJs@0x53d50 / EndOutcomeToJs@0x57314 | 12 键/9 键逐键还原（键序、optional→null、detailed 门、尾四键级联门，见下） |
| 真缺失 | ParseWindowTarget@0x5373c + WindowTarget | argc≥4 全门还原（pid≥1/bundle 非空/windowId (0,4294967295.9375] 整值/argv[3] 必须 [x,y,w,h] 四元 number 数组=ParseBounds@0x55200） |
| 真缺失 | BeginFocusLockedDetailed 全门序值语义 | 16 门逐位还原（含 owner_mismatch/window_offscreen/bounds_mismatch/get_process_failed/2s deadline 预算 input_expired） |
| 真缺失 | EndFocusLocked 值语义 | session_mismatch 不清会话；判定链 action_failed/unfocus_record_failed/frontmost_changed/cursor_moved；成功 reason=null |
| 失真修正 | ReadFrontmostPid@0x42d54 / ReadAxFocusedApplicationPid@0x42df4 | 已在位（performAction 诊断消费）；本批补正其与 FrontmostPid@0x5aee4 的分立——Begin/End/Enforce 三消费点改用 NSWorkspace 版（FocusReadFrontmostNS），LiveFrontmostPid(0x288d8 Carbon 腿) 保留 activate 域三消费点 |
| 失真修正 | FrontmostPid@0x5aee4 / CursorPoint@0x5af94 | 新增 FocusReadFrontmostNS（nil→0）/FocusCursorPointCg（CGEventCreate+GetLocation，替代 NSEvent 翻转近似） |
| 失真修正（安全） | beginBackgroundWindowInput/endBackgroundWindowInput(sync) | 官方=LegacyBackgroundInputRejected@0x53694 恒 false；旧实现真 begin/end（合法目标真实建会话+投递=安全违规） |
| 失真修正 | beginBackgroundWindowInputDetailed(sync)@0x533fc | 官方=ParseWindowTarget 门控 stub（成功→async_required 12 键带目标 pid/window_id/expected_bounds；恒不建会话）；旧实现真 begin |
| 失真修正 | forceTerminate 串落点 | TerminateApplicationVerified@0x12ff4 发送 forceTerminate 并以 BOOL 返回；旧 [app terminate]+恒 true |
| 已实现核对无误 | SyntheticFocusGuard 族/FocusGuardRestoreFrontmost@0x3f334/EnforceActiveState@0x5b004/PostFocusRecordStatus@0x5bd54/PostFocusRecord@0x5be7c/MakeSyntheticActivationClick@0x5c0c4/SkyLightPostToWindow@0x5caf0 | 批次 5i-1..5i-7 在位，逐指令注释已核对（EnforceActiveState 仅前台读取源本批改 NSWorkspace 版） |
| 已实现核对无误 | CopyWindowById@0x37938（deadline 逐元素闸+_AXUIElementGetWindow 匹配）/CopyBestWindow@0x32094（els 级联勘误） | 批次前已在位（AxCopyWindowById/AxCopyRequestedSurfaceById），形态等价 |
| 已实现核对无误 | SyntheticFocusSession::~@0x52500 | 全局会话清理由 EndFocusLocked 快照路径承载，无独立析构面差异 |
| 任务书勘误 | "SLPScopyFrontmostWindows/SLPSSetFrontWindow 等私有符号" | **官方二进制不存在该二字面量**（strings 全扫）；SkyLight 私有符号面=上述 5 个+CGEventSetWindowLocation，别无其他 |
| 他域（勿动） | focusFade@0xac72b | A4 ghost 动画键（任务书已注） |

## 二、Begin/End 序列化逐键规格（[S] 反汇编逐键核对）

**BeginOutcomeToJs@0x53d50（12 键，序固定）**：
`ok`(bool=+0x04) / `reason`(+0x8 char*，null→JS null——**成功面 reason=null 非 "ok"**) /
`native_status`(optional int32{+0x10,+0x14}，仅 get_process_failed/focus_record_failed 填) /
`cps_activation_pair`(int32@+0x00，初值 **-1**；=EnforceActiveState 返回值 0/1/3，非 PSN 位串) /
`pid`/`window_id`(detailed ? target 值 : 0——fcsel 门 0x5417c/0x54244) /
`expected_bounds`(detailed ? BoundsToJs(**argv[3] 解析的目标期望界**，非 live 界) : null) /
`live_owner_pid`(optional double) / `live_on_screen`(**optional boolean**) /
`live_on_screen_list`(**optional boolean**=0x11 在屏列表窗号命中——非 id 数组) /
`live_bounds`(optional [x,y,w,h]) / `missing_symbols`(空数组起步按槽序 append)。

**EndOutcomeToJs@0x57314（9 键）**：`ok`/`reason`/`native_status`/`pid`/`window_id`(同上门) /
`original_frontmost_pid`/`live_frontmost_pid`/`original_cursor`/`live_cursor`——**尾四键由
original_frontmost_pid 的 has 位整链门控**（0x5780c cmp #1 b.ne→0x57888 null 级联）：
session-mismatch/invalid_target 面（EndFocusLocked 仅会话命中路径 0x5ad54 置 has）四键全 null。

**BeginFocusLockedDetailed@0x5a290 门序（16 门）**：input_expired(now≥deadline，预算
=QueueBackgroundInput@0x5647c `0x77359400`ns=**2s**)→session_busy(0x5a314 读全局 engaged)→
accessibility_untrusted(裸 AXIsProcessTrusted)→skylight_unavailable(SkyLight() 0xbc1e0 五槽
任一 null，cmeq.2d/umaxv)→bundle_mismatch(runningApplicationWithProcessIdentifier+
isTerminated+caseInsensitiveCompare)→window_missing(CGWindowListCopyWindowInfo(8,wid)
null/count!=1)→live 三元组(owner CFNumber int32 读成败定 has/onScreen CFBoolean 型定 has/
bounds CGRectMakeWithDictionaryRepresentation 定 has)→owner_mismatch→window_offscreen
(onScreen=false；或 onScreen 键缺失且 0x11 在屏列表无窗号——target+0x48 逃生旗恒 0)→
bounds_mismatch(四字段容差 **1.0**)→deadline→快照(FrontmostPid/CursorPoint)→deadline→
GetProcessForPID(dlsym，非 0→get_process_failed+native_status)→deadline→engaged/mismatch→
EnforceActiveState(仅 mismatch 且未禁 CPS；返回值入 cps_activation_pair)→
PostFocusRecordStatus(相位 1；非 0→focus_record_failed+native_status)→deadline(过期→
PostFocusRecord 相位 2 补偿+input_expired)→commit(stlrb)→mismatch sleep 40ms→ok=1。
**begin 不投递任何输入事件**（旧实现 mouseMoved 投递为发明，已删；投递在 mouse op 内）。

**EndFocusLocked@0x5aa58**：pid/windowId 双维比对（ccmp）不配→session_mismatch 且**不清会话**；
配→快照+立即清全局→sleep 100ms→mismatch 且未禁 CPS→SLPS 相位 2 unfocus 记录（非 0→
native_status）→40ms→liveFront=FrontmostPid/liveCursor=CGEventGetLocation→判定链
(!detailed→action_failed→记录失败→unfocus_record_failed→前台变→frontmost_changed→
光标容差 **0.5**→cursor_moved→否则 ok=1，reason=null)→mismatch 账本 stlr 提交。

**入口形态（RegisterBackgroundInput@0x52a04 注册面）**：
begin/end(sync)=LegacyBackgroundInputRejected 恒 false；beginDetailed(sync)=async_required
stub；beginDetailedAsync=QueueBackgroundInput(op=0)；endAsync=op=1（detailed=false→
action_failed 面，resolve outcome.ok）；endDetailedAsync=op=2（detailed=true）。
op0-2 第 5 参可选 boolean（默认 false，typeof 非布尔不拒）。

## 三、验证记录（全部本会话实跑）

| # | 命令/操作 | 结果 |
| --- | --- | --- |
| V1 | 锚对位（A1/A7 合入后 repo 生成器 15,443 行） | 4 锚全命中各 1 处 |
| V2 | 沙箱 `python3 batches/a6-focus-batch10.py` → `generate-mac-rebuilt.py` → node-gyp make | 编译通过（新增警告仅 CgWindowLiveInfo unused——旧 begin core 退役后无消费，同类既有警告族）；136 导出；874,374B 产物 |
| V3 | `generate-mac-rebuilt.py --verify` | 逐字节一致（LF 规范化） |
| V4 | A6 双 addon 探针（50 形态：sync bool×10 / detailed sync stub×21 含 16 个 parse 边界 / async begin+end×15 / 鼠标定向回归×2 / terminate×2） | **官方 vs 演练自建逐键全等（0 diff）**——含 async_required(pid=705,window_id=563,expected_bounds=[0,0,10,10])、bundle_mismatch(死 pid 999999)、session_mismatch(尾四键 null) 三个此前不可见形态 |
| V5 | probe-matrix-v2 全量 118 键 | 0 净差（G2/elementAtPoint 1 格=环境漂移：官方自跑两轮 366/91/1127 vs 380/196/1113 互不一致，三重证伪成立；该格属 A5 域批次 8 已登记项） |
| V6 | 二次应用（备份→应用→cmp） | 逐字节一致（sha256 2d7ada1a…两侧同值）；重复应用 exit=1 干净拒绝；`--check` exit=0 |
| V7 | 安全面 | 全部探针仅垃圾参/死 pid/错 bundle 形态（bundle 门在一切焦点动作之前早退）；未切换前台窗口；未新增剪贴板操作（V5 沿用仓标准验收矩阵，两侧同写同值） |

## 四、限制与遗留（如实）

1. **真投递路径实现不执行**（安全铁律）：合法目标的 begin 会话命中后的 EnforceActiveState
   合成事件对/PostFocusRecord/守卫 AX set/forceTerminate 强收——均按反汇编实现，演练仅
   垃圾参形态；真实目标行为未验证（含 forceTerminate 真终止面）。
2. **线程面差异**（沿批次 5i 限制③）：官方 begin/end 状态机跑 BackgroundInputWorker 线程
   （AsyncWorker 资源名 BackgroundInputWorker@0x56400、worker_error@0xab236 默认串、
   0xbc1a1 序列化字节门），本仓同步近似——100ms/40ms 时延语义等价但 promise 解析时序
   可能差一个事件环；worker OnError 的 12/9 键 worker_error 形态未接入（同步实现无该路径）。
3. **mouse op 族 argv[3] bounds 数组门未接线（移交 A1）**：官方 QueueBackgroundInput 对
   **全部 op 0-8** 先过 ParseWindowTarget（argv[3] 必须四元 number 数组）；本仓 mouse op
   （clickToWindowAsync/moveToWindowAsync/scrollToWindowAsync/dragToWindowAsync/
   mouseDownToWindowDetailedAsync/mouseUpToWindowAsync）仍用 WindowTargetOk+标量参校验
   ——垃圾参面双侧一致（V4/V5 已证），合法目标面（带标量 x 于 argv[3]）官方恒
   invalid_target、我方可能放行到投递层，属 A1 输入注入域收口项。
4. SkyLight 结构还原度：五符号解析链/dlopen 路径与 mode 9/降级零填/missing 结构与序列化
   100% 还原；SLPSPostEventRecordTo rec248 布局沿批次 5i 核对（+4=0xf8/+8=0x0d/
   +0x3c LE/+0x8a 相位）。
5. `background_input_ms_since_focus_end_for_pid` 账本消费面维持批次 5i（本批 end 路径
   提交条件不变：快照 mismatch）。

## 五、他域移交登记

- **A1（输入注入）**：mouse op 族 ParseWindowTarget 前置门（argv[3] bounds 数组）+op0-2
  第 5 参 boolean 形态+QueueBackgroundInput 0xbc1a1 序列化门（见限制 3）。
- **A5（AX 快照）**：G2/elementAtPoint 环境漂移格（批次 8 已登记，非本批引入）。
- **A4（ghost）**：focusFade 键未动（任务书归属确认）。
