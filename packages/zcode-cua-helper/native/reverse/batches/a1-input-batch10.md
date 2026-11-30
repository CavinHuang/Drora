# 批次 10 A1 输入注入引擎域 对照与修复记录（a1-input，2026-11-21）

域名：A1 输入注入引擎剩余路径（batch10-gap-inventory §三 A1，~141 官方独有符号）。
官方=3.19.1 种子 `/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer
Use.app/Contents/Resources/ax_native.node`（1,088,928B，sha256 befbf878…cc93f；符号/
strings 与 3.18.2 零差分，字节级拷贝至 `/tmp/batch10-a1/official/` 只读取证）。
自建=生成器基线 136 exports（786,296B）→ 本批补丁后 786,264B、136 exports 不变。
补丁=同目录 `a1-input-batch10.py`（13 锚，--check 支持；锚缺失/不唯一 exit 2；
二次应用 ANCHOR-FAIL 防误用；双副本应用逐字节一致自证 sha256 ea6521c7…54f5a6d8）。
取证工具：otool -tV 全量反汇编（`/tmp/batch10-a1/official/official-full.asm`，151,131
指令）+ nm + cstring 逐串 xref（adrp+add 页偏移配对）+ python ARM64 NZCV 位级仿真
（duration 门裁决）+ node 双 addon 安全探针（NP=999999999 死 pid、形参校验、假
window、真 bundle 读链——begin 失败路径全程零投递）。
标注纪律：[S] 反汇编/字节逐字；[E] 官方 addon 实测；[I] 按证据族推断。

## 一、甄别总表（141 符号逐族裁决）

| 族（官方符号） | 裁决 | 依据 |
| --- | --- | --- |
| InputWorker 六符号（Execute/OnOK/OnError/ctor/两析构） | **异名等价**（HoldKeyToPidWorker+HoldKeyGlobalAsyncWorker 承载）＋本批补 worker 启动期限（F5） | [S] Execute@0x47a90=期限门+try_lock+cancel 位+调 lambda+错误分类（input_expired/input_busy/cancelled/rejected）；OnOK@0x47bd4=bool 或 {ok,error} 双形态（+0xa0 开关）。我方两 worker 的 JS 可观测面（resolve 值/形状/取消/单槽）历批 [E] 对齐；Execute 级 try_lock busy=队列级单槽门的等价面（见 §四.5） |
| QueueHoldKeyToPid（含 $_0/$_1 lambda+function 克隆+dtor） | **异名等价**＋本批结构对齐（F1/F5） | [S] 0x4bc28：ParseKeyChord→时长位门→30 上限→pid/bundle→AX 门→cancel→8 槽计数→ghost 会话→InputWorker（deadline=now+2s）。我方 QueueHoldKeyToPid+worker 等价承载 |
| QueuePressKeyToPid / QueueTypeTextToPid（含 .cold×3/lambda/克隆） | **异名等价**（不追 .cold） | 批次 3-7 已实现化（PostKeyChordOfficial/TypeTextToPidMixed/KeyboardVerifiedGateState），[E] 门序/和弦/长度全对齐；.cold×3=编译形态（批次 8 裁定不追） |
| WaitForInputHold(double,string) | **异名等价**（worker cv wait_until） | [S] 0x4d318：30 上限 fcsel→cancel 位/会话哈希复查→fmaxnm(0)→deadline=now+d·1e9→1ms 粒度 cv 轮询→出口再看 cancel→返回 1/0。P19 裁决关键：**dur==0 → deadline 已过 → 立即出循环 → 未取消返回 1**（0x4d658-0x4d6d4 cset w19,eq） |
| WaitForCursorNear(dd,i,i,d) | **不追**（登记） | [S] 0x4edec：sleep 30ms→轮询 CGEventCreate+CGEventGetLocation 至容差内/超时；两调用点（DragToPid 0x20a30/PerformGlobalDrag 0x4ebe4）**返回值均被丢弃**（mov w26/w23,#0x1 紧随）——纯拖尾等待（≤~100ms 墙钟），不改返回值/事件序/形状；批次 7 已登记，本批复核维持 |
| PostKeyEventToPid / PostKeyEventGlobal / PerformGlobalDrag | **异名等价** | 批次 4-7 逐指令还原（P5b 窗口路径/D1 全局族/drag 编舞 0x4e5d0-0x4ede8）；本批仅 dragToPid 补按钮门（F2） |
| ResolveMouseButton / ParseModifierFlags / ModifierFlag / ModifierFlags / KeycodeForKey / ParseKeyChord | **异名等价**＋F6 令牌化对齐 | ResolveMouseButton=IsValidButton+三路映射内联（0x4e1d4/0x5c304 双拷贝）；ParseKeyChord/KeycodeForKey/ModifierFlag=批次 6-7 84 表+归一化复刻；ParseModifierFlags（0x4e334=ParseKeyChord 逐 token ModifierFlag）→ F6 对齐 ModifiersForString（'+,'+' 空格多分隔+无 trim→'+' 单分隔+trim+LowerTrim 别名） |
| `down UNCLAIMED-PRESS REJECTED despite criteria point=(%.0f,%.0f)`（0xad7e4） | **移交 A2**（PiP 交互监视） | [S] 唯一 xref=0x7a4ec `-[ZcPipController handleInteractionEventType:event:]`（PiP CGEventTap 交互监视域，非输入注入引擎） |
| `no_system_wide`（0xaabfb） | **移交 A5/AX 域** | [S] 唯一 xref=0xeb78 ClickElementAtPoint（AX 点击域） |
| `action_failed`（0xac64d）+`input_expired`×2（0x5a820/0x5a994） | **移交 A6/焦点域** | [S] xref=EndFocusLocked/BeginFocusLockedDetailed 的焦点记录深路径（0x5a7c8+，合成焦点会话域） |
| `event_source_unavailable`/`post_dispatch_invariant_changed`/`begin_rejected` + `input_expired`×2（0x58800/0x58854） | **不追（登记，[I] 深路径）** | [S] 全部 xref=BackgroundInputWorker::Execute（0x58654+）op3-8 投递验证深路径：需活动 begin 会话+真投递后状态核对，无安全观测面（见 §四.6） |
| `dragToPid: button must be 'left', 'right', or 'middle'`（0xabcda） | **真缺失→已修**（F2） | [S] DragToPid@0x1f404 ResolveMouseButton 失败→0x1faec TypeError（逐字）；[E] (NP,1,2,3,4,"zzz")→THROW、(0,…,"zzz")→pid 错先抛。旧自建无按钮门（未知名→middle 继续投递） |
| `async_required`（0xac441） | **真缺失→已修**（F3） | [S] BeginBackgroundWindowInputDetailed@0x533fc：ParseWindowTarget 形参门→csel(async_required|invalid_target)（0x53478-0x53488）——同步面纯桩。[E] det(NP,"x",1,[0,0,100,100])→async_required+目标字段 |
| `input_expired`（InputWorker 面，0xab249） | **真缺失→已修**（F5） | [S] Execute@0x47b10 首查 now≥deadline(now+2s)→error="input_expired" 零事件返回；两处 worker 构造点均 +0x77359400ns |
| P19（hold dur==0） | **真差→已修**（F1） | 见 §二 |

真缺失计数：**4**（dragToPid 按钮门、async_required 同步桩、input_expired worker
期限、P19 duration 门）；异名等价：11 族；不追+移交：6 项（理由如上）。

## 二、P19 裁决（holdKeyToPid duration==0）

官方反汇编三级证据：
1. QueueHoldKeyToPid 位级时长门（0x4bc94-0x4bcc4）经 ARM64 NZCV 位级仿真逐值验证：
   通过条件=「有限且非负」（+0/-0/正数/正 denormal 过；NaN/±Inf/负数拒）；随后
   `fcmp d8,#30.0; b.gt 拒`（0x4bcd0）→ **[0,30] 闭区间全部入队，0 不拒**。
2. worker deadline=now+2s（0x4c118-0x4c124，构造序独立于 duration——duration 在
   $_0 lambda 内经 WaitForInputHold 消费）；Execute 首查 2s 期限（非 hold 时长）。
3. WaitForInputHold(0, session)：deadline=now+0·1e9 → 循环首查 `b.le` 立即出 →
   出口 cancel 位 0 → **返回 1**（true）→ lambda 结果=down ok ∧ wait ∧ up ok。

[E] 双源会师：官方 `holdKeyToPid(NP,"a",0)`→**true**、`(NP,"a",-5)`→false、
`(NP,"a",0.05)`→true、`(NP,"a",1)`→~1.03s true（本批探针）；批次 9 K10 受控 E2E
Verified 面 dur0 真投递 down+up+`{ok:true,error:null}`（state.log 单字符落地）同构。
**裁决：我方旧 `durationSeconds > 0` 门（dur==0→false 不投递）为真差**；批次 3 旧表
「(NP,"a",0)→立即 false」系当批单源误记（keyboard-e2e 限制 2 已登记矛盾，本批
反汇编+探针双源终裁）。修复=F1（`>= 0`+注释勘误三处）。

## 三、修复清单（13 锚）

| # | 修复 | 锚 |
| --- | --- | --- |
| F1 | holdKeyToPid duration 门 `>0`→`>=0`（P19）；第二段 busy 复查去除 up 回滚（down 已移 worker） | F1-queue-hold-duration-gate、F1c/F1d 注释勘误 |
| F2 | dragToPid 按钮门（pid/坐标层2 后）：`dragToPid: button must be 'left', 'right', or 'middle'` 逐字 | F2-dragtopid-button-gate |
| F3 | begin 族：plain=纯桩恒 false；同步 Detailed=ParseWindowTarget 形参门→invalid_target/async_required（携目标字段）；DetailedAsync=核心（worker 等价） | F3a-begin-core、F3b（focus_record_failed native_status+目标/live 字段）、F3c-begin-entries、F3d（ok 面 expected_bounds=请求值） |
| F4 | begin 核心门序=官方 BeginFocusLockedDetailed 字面量序：session_busy→bundle_mismatch→accessibility_untrusted→skylight_unavailable→window_missing→owner_mismatch→window_offscreen→bounds_mismatch（四分量 ±1.0）→get_process_failed→focus_record_failed；失败形状携 pid/window_id/expected_bounds，window 命中后 live_owner_pid/live_on_screen/live_bounds 填充（live_on_screen_list 失败面恒 null） | 并入 F3a/F3b |
| F5 | hold worker 结构：down 半段移入 worker（官方 $_0 lambda 同构；队列时投递系旧捷径，late-start input_expired 路径会滞留键）；worker 启动期限 now+2s→input_expired 零事件；verified 错误分类 cancelled/rejected/input_expired；global 同构（down 移入+期限+失败清槽） | F5a/F5c/F5d/F5e |
| F6 | ModifiersForString 令牌化=官方 ParseModifierFlags（'+' 单分隔+trim+LowerTrim 别名：cmd/⌘→command、option→alt、control→ctrl；alt/opt/ctrl/shift/command 五名匹配，未知名忽略） | F6-modifiers-tokenize |

新落地指纹串（我方 binary 由 0→有）：`input_expired`、`async_required`、
`dragToPid: button must be 'left', 'right', or 'middle'`（bundle_mismatch/
owner_mismatch/window_offscreen/window_missing/session_busy 随 F4 路径首次真消费）。

## 四、门序/形状对照（[E] 官方实测=补丁后自建，全对齐）

1. **begin 族**（详表见 /tmp/batch10-a1/probe1/2/5 输出，逐字节一致）：
   - plain：0/3/4 参全 false（同步桩）；
   - 同步 Detailed：3 参/pid0/wid0/空 bundle/对象 bounds/w,h=0/类型错→invalid_target
     零字段；4 参形参合法（NP,"x",1,[0,0,100,100]）→`async_required`+pid/window_id/
     expected_bounds，live 全 null；
   - DetailedAsync：(NP,"x",1,bb)→bundle_mismatch+目标字段；(真pid,真bundle,假wid)→
     window_missing（live null）；(真pid,真bundle,真wid,错bounds)→bounds_mismatch
     （live_owner_pid/live_on_screen/live_bounds 填充）；(Dock pid+Finder wid)→
     owner_mismatch（live 填充）。bounds 容差 ±1.0 四分量（[S] 0x5a6ec-0x5a744 fabd
     +`fmov d0,#1.0`）。
2. **dragToPid**：(NP,1,2,3,4,"zzz")→THROW 按钮逐字文案；(0,…,"zzz")→pid 错先抛；
   (NP,…,"left")→true（NP 零投递）。
3. **hold 族**：dur0→true（~5ms）；dur0.05→true；dur1→~1.0s true；-5/31/NaN→false；
   Verified(NP,"x","a",0)→`{ok:false,error:"rejected"}`；挂起中 cancel→首调 true/
   hold resolve false/二调 false/关队列后新 hold false；非法 chord→false。
4. **键盘族回归**（28 chord+type1025+Verified 三形态）：逐字一致（probe8 diff 空）。
5. **单槽/busy 等价性说明**：官方 Execute 级 try_lock（0xbbc00 队列互斥，整个 hold
   期间持有）+8 槽计数（[0xbbee8]≤7）；我方=队列级 g_inputHolds 单槽门。JS 可观测
   面（第二 hold→false/verified→input_busy）双侧一致（批次 3 busy-gate/mouse-gate
   [E]+本批 probe6）；Execute 级竞态（worker 已排队未启动时第二入队）值面等价。
6. **全量矩阵**：probe-matrix-v2 119 键，4 项差异全部三重证伪为环境噪音
   （系统设置激活态切换×2、Finder 实机 AX bounds 26↔24、elementAtPoint(400,300)
   前置窗口瞬时态；同刻双跑×2+独立进程交替 8/8 逐字一致）。

## 五、演练与验证记录（全部本会话实跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 沙箱基线 | cp 生成器→`python3 generate-mac-rebuilt.py --verify` | 136 exports 逐字节一致（851,061B） |
| 补丁锚 | `python3 batches/a1-input-batch10.py <repo生成器> --check` | 13 anchors all unique（repo 未写入） |
| 应用+生成 | 沙箱副本 apply 13/13→生成 136 exports→node-gyp make | 0 error；警告全为既有家族（unused/deprecated/receiver/既有 sign-compare），本批代码 0 新增 |
| 自一致 | 补丁后 `--verify` | verify OK（862,366B） |
| 幂等保护 | 对已打补丁副本再跑 | ANCHOR-FAIL ×13，exit 2 |
| 双应用一致 | 双副本分别应用→cmp | 逐字节一致（sha256 ea6521c7…） |
| 域内探针 | probe1/2/5/6/8（官方 vs 补丁自建，独立进程） | 值/形状 0 差异（时序自然抖动不入契约）；probe6 交替 ×2 复验一致 |
| 形状深路径 | probe3/4（真 bundle/真 wid/他 pid 读链，失败路径零投递） | window_missing/bounds_mismatch/owner_mismatch/async_required 逐字节一致 |
| 全量矩阵 | probe-matrix-v2 ×2 + probe7 三重证伪 ×8 | 4 项噪音差异全证伪，0 真差 |

安全纪律：全程未向真实窗口注入（NP 死 pid/形参校验/假 window/begin 失败路径——
官方同步 begin=纯桩、异步失败路径全程零投递均经反汇编确认后才探）；未触碰用户
剪贴板；未对真目标执行 hold/global 键（成功面维持批次 9 E2E 结论）；repo 生成器
未写入（仅沙箱演练）。

## 六、限制与遗留登记

1. **Verified hold worker 真机面**：dur>0+真 bundle 的 worker 完成面（{ok:true,
   error:null}）与取消面（{ok:false,error:"cancelled"}）本批未重跑（需真目标注入，
   批次 9 K9 受控 E2E 已证；本批 Execute 与 plain 共享同一 wait/cancel 机制——plain
   面 probe6 实测对齐，OnOK 仅 error_ 来源扩展）。
2. **holdKeyGlobalAsync 成功面**（真全局键 down/wait/up 时序）未重跑（全局真注入
   禁区）；批次 7 NP+时序（332ms）先例+本批结构等价（down 移 worker 与官方同构）
   维持。解析门/负时长门 probe6 对齐。
3. **BackgroundInputWorker 深路径五串**（event_source_unavailable/
   post_dispatch_invariant_changed/begin_rejected+worker 面 input_expired×2）：
   需活动会话+真投递后核对，无安全观测面，未实现（[I] 登记；official-only 符号
   BackgroundInputWorker 六符号随此不追）。
4. **begin 成功面**（真目标 ok 形状的 live_on_screen_list/psn 投递点）维持 [I]
   （批次 3 以来状态）；F3d 已将 expected_bounds 修正为请求值（官方
   BeginOutcomeToJs 携带 target.bounds [S]）。
5. **window_offscreen 判序**：官方 0x5a5c4-0x5a5f4 标志位交织（x19/x21 双结构）未
   完全消歧；本批按「owner 后、bounds 前、!onscreen→window_offscreen」建模（名对
   齐+0x5a6d8 第二路径佐证），offscreen 窗口无法安全构造，[I] 待真机。
6. **get_process_failed/focus_record_failed 的 native_status 值**：get_process 面
   无法安全构造（需 bundle+window 双真后 GetProcessForPID 失败）；focus_record
   失败面 native_status=OSStatus 已按 [S] 0x5a808 str w0 对齐（旧 null 勘误）。
7. **跨域移交**：UNCLAIMED-PRESS→A2（ZcPipController 交互监视）；no_system_wide→
   A5（ClickElementAtPoint）；action_failed+focus 面 input_expired→A6
   （EndFocusLocked/BeginFocusLockedDetailed）。
8. **elementAtPoint(400,300) AXGroup/null**：矩阵中再现瞬时分歧后同刻复验双侧
   一致（AXGroup:69852 双侧）——批次 8 登记项维持 A5 域甄别，非本批引入。
9. 演练目录 `/tmp/batch10-a1/`（独占）：官方字节拷贝+反汇编存货+补丁副本+构建产物
   +probe1-8+矩阵输出。repo 内本批仅新增 `batches/a1-input-batch10.py` 与本 md。
