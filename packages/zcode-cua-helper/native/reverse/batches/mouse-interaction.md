# 鼠标交互 E2E 双注入对照清单（mouse-interaction，2026-11-21 批次 7）

官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（3.18.2 发行物，sha256 a468e3b1…，键盘批次 6 同一基线）；自建=生成器 14876 行工作树基线
（`--verify` 通过，136 exports）产物 `build/Release/ax_native_mac_rebuilt.node`；
本批补丁演练于 `/tmp/mouse-e2e-drill/reverse`（生成器副本→补丁→node-gyp→对照跑，独占目录）。

## 受控目标（CUA-E2E-Target v2）

- 源码 `/tmp/cua-e2e-target/main.swift`（v2：右键 NSMenu M1/M2 固定位置弹出+开闭计数、
  HoverPad NSTrackingArea(activeAlways) enter/exit/moved 计数+末坐标、全控件鼠标事件日志
  （view|type|btn|clicks|mods|win-local|cg-global，wheel 带 dx/dy）、e2e-reset 按钮 AXPress
  全量重置+光标归位、等宽 12pt 文本框/滚动区使选区坐标可预算）。
- 打包 `CUA-E2E-Target.app`（CFBundleIdentifier=com.cua.e2etarget，LSUIElement），
  经 `open -n` 进用户窗口会话——**bash 沙箱直启无 CG 窗口**（本批实测：沙箱/锁屏两种形态下
  CGWindowListCopyWindowInfo 均看不到目标窗，AX children_error=-25212）。
- 读回恒用官方 addon（captureApp+readElement）；预置（setValue/selectText/reset AXPress）
  恒用官方侧，隔离被测注入面。每 case×每侧：reset→READY→官方 moveTo 中性点定住光标→pre 快照→
  被测侧注入→settle→post 快照，比对 {JS ret, 状态 delta, 新增日志行}（坐标取整/bar 3dp/去 #seq）。
- harness=`/tmp/cua-e2e-target/mouse-e2e.mjs`（锁屏门：CGSSessionScreenIsLocked=True 拒绝注入；
  全部注入坐标由 AX bounds 派生并断言在受控窗内）。

## E2E 对照记录表（动作×官方读回×自建读回×结论）

> 状态：**注入被锁屏阻断（如实交付）**——14:45 与 15:08 两轮检查 macOS 会话均锁屏
> （CGSessionCopyCurrentDictionary: CGSSessionScreenIsLocked=True；CG 窗口表 0 条，注入/读回不可达）。
> 按主 agent 指令完成全部框架+补丁+演练编译，并做 30s×40 有界轮询（14:45 首轮因后台任务被
> 回收于 poll10 中断；15:07 重启 nohup 轮询，15:27:35 poll40 超时 TIMEOUT；额外 6 分钟直查仍锁定）。
> 下表「官方读回/自建读回/结论」三列为静态预期（标 [S]/[I]），解锁后
> `bash /tmp/cua-e2e-target/run-e2e.sh` 一键可跑（重启目标→校准→基线对照→补丁版对照→汇总）。

| # | 动作 | 官方读回（待注入） | 自建读回（待注入） | 结论（待注入） |
| --- | --- | --- | --- | --- |
| 1 | clickAtPoint(btn 中心,left,1) | 待注入（[S] 预期 btn 0→1、log down+up clicks=1） | 待注入（预期同形，clickState 缺失见#3） | 待注入 |
| 2 | clickAtPoint(check 中心,left,1) | 待注入 | 待注入 | 待注入 |
| 3 | clickAtPoint(beta 词中,left,2)（doubleClick 选词） | 待注入（[S] 每对 down/up 置 clickState=i（field1，0x1a9b8/0x1ab24-40）→ AppKit clickCount 1,2 → 选词 beta） | 待注入（旧实现不置 clickState → 预期两对 clicks=0 → 不选词，DIFF） | 待注入 |
| 4 | clickAtPoint(gamma 词中,left,1,shift)（修饰键） | 待注入（[S] flags≠0 时点击对后尾随 SetFlags(0) 的 mouseMoved@pt（0x1abb4-0x1abf8）→ log 多一行 moved mods=0） | 待注入（无尾随 moved，预期 DIFF） | 待注入 |
| 5 | clickAtPoint(rc 点,right,1)→menu 开；外点左键→menu 闭 | 待注入 | 待注入 | 待注入 |
| 6 | drag 全局（doc 内横拖 18 字符） | 待注入（[S] move@from→down@from→10×dragged@i/10（18.044032ms 间隔）→up@to→尾随 moved@to（PerformGlobalDrag@0x4e5d0-0x4ed58）→ docSel≈[2,18]） | 待注入（旧实现 move→down→单 moved→up → 预期无选区 DIFF） | 待注入 |
| 7 | dragToPid 同坐标 | 待注入（[S] FreshAXIsTrusted→逐事件 PostToPid+SetIntegerValueField+事件间 sleep（0x1f41c-0x1f898 族）） | 待注入（无插值/无 sleep/无字段，预期 DIFF） | 待注入 |
| 8 | dragToWindow 同坐标 | 待注入（[S] 官方 sync 窗口族=LegacyBackgroundInputRejected 恒 false 不投递（0x53518-0x53544）→ 无事件无选区） | 待注入（旧实现真投递 → 预期 DIFF） | 待注入 |
| 9 | scrollAt(scrollPt,10,down)→(10,up) | 待注入（[S] 先 post mouseMoved(5)@pt（0x1bb5c-0x1bb8c）再 Event2 六参滚轮（0x1bba8）→ wheel dy=-10/+10 对称） | 待注入（无前置 moved；滚轮同形） | 待注入 |
| 10 | scrollToPid(pid,x,y,10,down) | 待注入（[S] 先 PostToPid mouseMoved(5)@pt（0x1eb98-0x1ebac）再 PostToPid Event2（0x1ebd0-0x1ebe4）→ 落点滚动） | 待注入（无前置 moved → 滚轮无定位，预期落点 DIFF） | 待注入 |
| 11 | scrollToWindow(pid,bundle,win,x,y,10,down) | 待注入（[S] sync 窗口族恒 false 不滚动） | 待注入（旧实现真投递 → 预期 DIFF） | 待注入 |
| 12 | clickToWindow(pid,bundle,win,btn 中心,left) | 待注入（[S] LegacyBackgroundInputRejected 恒 false（0x53518），无 toggle） | 待注入（旧实现 true+toggle → 预期 DIFF） | 待注入 |
| 13 | clickToWindowAsync 同上 | 待注入（QueueBackgroundInput(op3)→BackgroundInputWorker；无 begin 会话预期 resolve false 不投递） | 待注入（旧实现 true+toggle → 预期 DIFF） | 待注入 |
| 14 | moveTo(pad 中心)（hover 不点击） | 待注入（[S] 事件类型 **6=leftMouseDragged**（0x1b280 mov w1,#0x6）非 5——CGEventPost type5 不动系统光标、type6 动 → hover enter=1） | 待注入（旧实现 type5 → 光标不动 → hover=0，预期 DIFF） | 待注入 |
| 15 | moveToPid(pid,pad 中心) | 待注入（[S] PostToPid type5（0x1e3e0）→ app 侧 hover enter） | 待注入（同形 type5 PostToPid，预期 SAME） | 待注入 |
| 16 | moveToWindow / moveToWindowAsync | 待注入（[S] Legacy 恒 false / QueueBackgroundInput op4 无会话） | 待注入（旧实现真投递 → 预期 DIFF） | 待注入 |
| 17 | 校准（sanity） | dblclick beta → AXSelectedTextRange=[6,4]（word=beta） | 同 | — |

## 静态证据已固化的官方契约（[S]=官方 .node 反汇编，/tmp/cua-kb/official-full.asm）

1. **clickAtPoint**（0x1a1ec-0x1ac40）：
   - 每对 down/up `CGEventSetIntegerValueField(e, 1 /*kCGMouseEventClickState*/, i)`（i=1..clicks；
     0x1a9b8-0x1a9d4 首对 i=1、0x1ab24-0x1ab40 循环对 i=2..clicks）。
   - type∈{25,26,27}（OtherMouse）时 `CGEventSetIntegerValueField(e, 3 /*kCGMouseEventButtonNumber*/, button)`（0x1a94c-0x1a98c）。
   - button=="left" 时每对前调 `pip_prepare_synthetic_pointer_down(x,y)`，结果≥1 → field 0x2a=结果置双事件，
     结果==-1 → 整体 false（0x1a86c-0x1a880/0x1aa40-0x1aa4c/0x1ab04-0x1ab10）。
   - flags≠0 → 投递完成后尾随 `CGEventCreateMouseEvent(src,5,pt,0)`+`CGEventSetFlags(e,0)`+post；
     创建失败 → 整体 false（0x1abb4-0x1abfc）。
   - 成功后 `PublishGhostClickForTarget(x,y,ghostWin,ghostPid)`（0x1ac14）；ghost 参数取 info[5]/info[6]
     （OptionalGhostTargetPid(info,5)/WindowId(info,6)，0x1a768-0x1a77c）。
   - Source=每调用 CGEventSourceCreate(0)（缓存槽 0xbb000+0xe74 用后清，0x1ac20-0x1ac30）。
2. **moveTo**（0x1aeec-0x1b478）：事件类型 **kCGEventLeftMouseDragged(6)**（0x1b280）；
   AXIsProcessTrustedWithOptions(prompt:false) 门（0x1b230）；ghost 参数 info[2]/info[3]；
   PublishGhostMoveForTarget 尾随（0x1b2e0）。
3. **scrollAt**（0x1b5cc-0x1bc20）：先 post `mouseMoved(5)@(x,y)`（0x1bb5c-0x1bb8c）再
   `CGEventCreateScrollWheelEvent2(src,0,2,v,h,0)`+post（0x1bb98-0x1bbc4）；**无 CGEventSetLocation**；
   PublishGhostMoveForTarget（0x1bbd8）；direction→v/h 映射与自建一致（0x1bad8-0x1bb28）。
4. **scrollToPid**（0x1e8b8-0x1ec2c）：FreshAXIsTrusted 门（0x1e9bc）→ 先 PostToPid
   `mouseMoved(5)@(x,y)`（0x1eb88-0x1ebac）→ PostToPid Event2（0x1ebd0-0x1ebe4）→
   ghost_cursor_enabled 时 ghost move（0x1ebf0+）。
5. **drag 全局**（PerformGlobalDrag@0x4e5d0）：source → moved(5)@from → sleep → pip_prepare(from)（左键）
   → down@from（flags/buttonNumber/field42/clickState 域）→ **10 步插值 dragged 事件**
   （x=from+(to-from)*i/10，i=1..10；每步 sleep 18.044032ms=0x112a880ns；事件类型=ResolveMouseButton
   第三输出 draggedType）→ up@to（CGEventSetLocation 重定位，0x4ebfc）→ 尾随 moved(5)@to（0x4ec30）
   → 光标落点核验（CGEventCreate+CGEventGetLocation，0x4ee70+）；ghost 轨迹
   （ghost_cursor_move_to[_target]，每步 0x4e948-0x4e968）。
6. **dragToPid**（0x1f250-0x1f898+）：FreshAXIsTrusted → 逐事件 CreateMouseEvent+SetFlags+
   SetIntegerValueField+PostToPid，**事件间 sleep_for**（0x1f490/0x1f5b4/0x1f64c/…）。
7. **窗口 sync 族 6 函数**（clickToWindow/moveToWindow/scrollToWindow/dragToWindow/
   mouseDownToWindow/mouseUpToWindow）：全部 `b LegacyBackgroundInputRejected`（0x53518-0x53544）
   ——**不解析参数、无条件返回 false、零投递**（LegacyBackgroundInputRejected@0x53694：
   napi_get_boolean(false) 直返）。批次 3（directed-input-injection）"[I] CGEventPostToPid 真投递分支"
   推断就此证伪。
8. **窗口 async 族**（clickToWindowAsync=op3/moveToWindowAsync=op4/scrollToWindowAsync=op5/
   dragToWindowAsync=op6/mouseUpToWindowAsync=op8）：QueueBackgroundInput（0x53560-0x53588）
   → BackgroundInputWorker；失败 reason 池 invalid_target/session_busy/worker_queue_failed/
   input_busy/worker_error（0x55ba8-0x565e4）。无 begin 会话的 resolve 值待 E2E。
9. NP（死 pid 999999999）双 addon 探针（本会话实跑）：窗口 async 族 4 函数+sync clickToWindow
   双侧全 false（无接收者不注入）——与既有批次 NP 面一致。

## 锁屏事故记录

- 14:26 首次启动目标：CG/AX 全不可见；排查链=沙箱直启→dangerouslyDisableSandbox→open -n
  →pyobjc 查 CGSessionCopyCurrentDictionary → **CGSSessionScreenIsLocked=True**（锁屏 owns 屏幕，
  CG 窗口表 0 条）。14:45 升级提问，主 agent 指令：完成框架+30s×40 有界轮询+解锁即跑+超时如实交付。
- moveTo 锁屏实测（受控窗 bounds 内坐标）：双侧 ret=true 但 cursorPoint 不动——锁屏下注入惰性化
  （安全性质：锁屏不产生真实注入）。

## 验证记录（本会话实跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 受控目标 v2 编译 | `swiftc -framework Cocoa -framework AppKit -swift-version 5 main.swift -o cua-e2e-target`（14:40/14:47/15:15/15:23 四轮迭代） | 均无 error（最终版 15:23） |
| .app 打包+bundle id | `open -n /tmp/cua-e2e-target/CUA-E2E-Target.app` | 启动成功（launch.log READY，win=703） |
| 锁屏门 | `node mouse-e2e.mjs` | 门生效（CGSSessionScreenIsLocked=True → 拒绝注入 exit 2） |
| 演练管线基线 | `/tmp/mouse-e2e-drill/reverse`：生成器副本→`npx node-gyp configure build` | exit 0，782936B，136 exports，probe=true |
| 演练产物=仓库基线 | `shasum` 演练 src/ax_native_mac.mm vs 仓库 src | 同 sha（e7aaa67f…） |
| 生成器一致性 | `python3 generate-mac-rebuilt.py --verify`（仓库） | verify OK（831971 bytes, 136 exports） |
| **补丁应用** | `python3 batches/mouse-interaction.py generate-mac-rebuilt.py`（演练副本） | `applied 18 anchors`，exit 0 |
| **补丁幂等保护** | 二次执行 | `ANCHOR-FAIL: P1-postmouseevent-fields (count=0)`，exit 2 |
| **补丁版编译** | 演练副本 `python3 generate-mac-rebuilt.py && npx node-gyp build` | 生成 136 exports；编译 0 error（仅 7 条前批遗留 warning）；产物 766200B，加载 136 exports，probe=true |
| NP 窗口族探针 | `node -e`（双侧 4 async+1 sync，NP=999999999） | 双侧全 false（无接收者不注入） |
| moveTo 锁屏惰性 | `node -e`（双侧 moveTo(300,600)+cursorPoint 读数） | ret true/光标不动（双侧一致——锁屏注入惰性） |
| 有界轮询 | `python3 /tmp/cua-e2e-target/lockpoll.py`（30s×40） | 全程 locked=True，15:27:35 TIMEOUT |
| 收尾杀净 | `pkill -x cua-e2e-target; pgrep` | target-clean（铁律④） |

## 限制与登记

1. **全部 E2E 注入被锁屏阻断**（30s×40 有界轮询超时，主 agent 指令 ③的超时分支）——
   上表读回列为静态预期；解锁后 `bash /tmp/cua-e2e-target/run-e2e.sh` 一键可跑
   （重启受控目标→校准→基线对照（官方 vs 仓库自建）→补丁版对照（官方 vs 演练补丁自建）→
   verdict 汇总）。补丁 18 锚已过"生成器副本→应用→生成→node-gyp 编译 0 error→加载 136 exports"
   全链，但**行为级归零未执行**，fixedDiffs 如实计 0。
2. 窗口 sync 族"恒 false"与 moveTo type6 为 [S] 级决定性证据（无条件尾跳/type 寄存器直读），
   其余（scrollToPid 前置 move 落点效果、drag 插值选区效果、async 无会话 resolve 值）为
   [S]+[I]，均待 E2E 确认。
3. pip_prepare_synthetic_pointer_down 调用点（clickAtPoint/drag 左键路径，field 0x2a）与
   ghost publish 族（PublishGhostClickForTarget/MoveForTarget/ghost_cursor_move_to）属 PiP/ghost 域
   文件的所有物，本批仅登记调用点差异，不跨域补写。
4. clickAtPoint field 0x2a 的语义名（PiP synthetic pointer 序号）按调用形态推断 [I]。
5. 官方每调用 CGEventSourceCreate+用后清 vs 自建静态缓存 source：JS 不可观测，登记结构差。
6. drag 尾部光标落点等待（容差 1pt/上限 100ms，0x4edec-0x4eea0）不改返回值，不复刻。
7. moveTo/dragToPid 官方的 AXIsProcessTrusted/FreshAXIsTrusted 前置门在受信任环境不可观测，
   未复刻（登记：未信任环境为真实行为差）。
8. mouseDown/mouseUp（全局）也有 field3+第二字段设置（0x1d3d0/0x1db10 双 SetIntegerValueField），
   不在本批域清单内，未取证字段值，登记待后续。
