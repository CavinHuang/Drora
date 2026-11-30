# 定向输入注入域 对照清单（批次3，2026-11-20）

能力域：clickToWindow(Async)/moveToPid/moveToWindow(Async)/mouseDownToPid/mouseDownToWindow(DetailedAsync)/mouseUpToPid/mouseUpToWindow(Async)/dragToPid/dragToWindow(Async)/dragAsync(联动·前批已实现)/scrollToPid/scrollToWindow(Async)/pressKeyToPid(Verified)/typeTextToPid(Verified)/holdKeyToPid(Verified)/beginBackgroundWindowInput(Detailed/Async)/endBackgroundWindowInput(Async/DetailedAsync)。补丁=同目录 `directed-input-injection.py`（12 锚，assert 失败非零退出）。

## 0. 取证环境与命令

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1.1MB，3.18.2 发行物真实现，未触碰——勘误于批次 6：版本原记 0.6.5 为旧基准）。
- 自建：经本域补丁后 `/tmp/dii-rehearsal/build/Release/ax_native_mac_rebuilt.node`（node-gyp 全新构建）。
- 行为对照：`node /tmp/domain-probe.mjs <addon> <out>`（132 形态：垃圾参/NP/错目标）+ `node /tmp/domain-battery2.mjs <addon> <case>`（孤立进程状态机 8 case）+ `node /tmp/domain-probe2.mjs <addon> <case>`（hold 时序 4 case）。
- 二进制取证：`python3` 对官方 .node 做 NUL 分割字符串池与 `__Z` 符号扫描（0xaa7xx–0xac7xx 区）。
- 真读目标：pid 705 = 腾讯视频（`com.tencent.tenvideo`，window 563/8575/8579/8580/8582），仅用于读（listWindows/applicationInfo）与"错 bundle/假 window"拒绝路径；**全程未对真实进程做任何输入注入**。
- 安全分级：所有探针只到参数校验/目标拒绝/死 pid（NP=999999999，CGEventPostToPid 无接收者）层。

## 1. 二进制取证（[S]，官方 .node）

符号（demangled）：`PostKeyEventToPid(int,string,bool,u8,u32)`、`PostKeyEventGlobal(string,bool,u8)`、`KeycodeForKey(string,u16&)`、`KeycodeForChar(u16,u16&,bool&,unordered_map<u16,pair<u16,bool>>)`、`ParseKeyChord(string)`、`QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32)`、`QueuePressKeyToPid(Env,int,string,string,bool,u32)`、`WaitForInputHold(double,string)`、`InputHoldCancelledForSession(string)`、`CancelPendingInputHolds`/`CancelInputHoldsForSessionNapi`、`ParseOptionalKeyboardWindowId(info,size_t,u32&)`、`TryRunSynchronousInputSequence<lambda>`、`BeginBackgroundWindowInput(Detailed/Async)`、`EndBackgroundWindowInput(Async/DetailedAsync)`。

字符串池：
- dlopen 路径：`/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight`、`/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices`；dlsym 名单（=missing_symbols 候选，池序）：`SLEventPostToPid`、`SLEventSetIntegerValueField`、`CGEventSetWindowLocation`、`SLPSPostEventRecordTo`、`GetProcessForPID`。
- reason 池：`async_required`/`session_busy`/`worker_queue_failed`/`accessibility_untrusted`/`skylight_unavailable`/`get_process_failed`/`focus_record_failed`/`bundle_mismatch`/`window_missing`/`owner_mismatch`/`window_offscreen`/`bounds_mismatch`/`session_mismatch`/`action_failed`/`unfocus_record_failed`/`frontmost_changed`/`cursor_moved`/`event_source_unavailable`/`event_allocation_failed`/`begin_rejected`/`post_dispatch_invariant_changed`/`invalid_target`/`invalid_key_chord`/`text_too_long`/`input_busy`/`worker_error`/`input_expired`/`cancelled`/`rejected`/`error`/`ok`/`native_complete`。
- delivery_state：`definitely_unsent`、`down_posted_or_ambiguous`；线程名 `BackgroundInputWorker`；AX 属性 `AXActivationPoint`。
- 键名 token（键码序字面量池）：return enter escape esc cmd ⌘ command option alt control ctrl shift + 单字符 a s d f h g z c v b q w e r 2 3 4 6 5 = 9 7 - 8 0 ] o u [ p l j ' k ; \ , / n m . + tab space ` backspace delete capslock f1-f16 help home pageup forwarddelete end pagedown left right down up。

## 2. 逐函数对照（[E]=双 addon 探针实测；官方列均为本机官方 addon 实测值）

### 2.1 moveToPid / mouseDownToPid / mouseUpToPid（同步 bool，前批已真投递，本批保留）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`[1,2]`/`["x"]`（moveToPid） | TypeError `moveToPid(pid, x, y) expects a pid and two numbers` | 同（锚保留） |
| `[42]`/`["x"]`（mouseDown/UpToPid） | TypeError `…(pid, button) expects a pid and a button string` | 同 |
| NP+合法参 | `true`（死 pid 不投递仍 true） | 同（PostToPidMouseEvent pid≤0→true 分支保留） |
| 挂起 hold 期间 | `true`（鼠标系不设门） | 同（mouse-gate case 实证） |

### 2.2 scrollToPid
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`[1,2,3]`/`["x"]` | TypeError `scrollToPid(pid, x, y, delta, direction) expects…` | 同 |
| direction 非四向（`"sideways"`） | **TypeError `scrollToPid: direction must be 'up', 'down', 'left', or 'right'`**（本批新增，消息逐字） | 同 |
| NP+合法 | `true` | 同 |

### 2.3 dragToPid（同步 bool）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`[1,2,3,4,5]`/`["x"]` | TypeError（元数/类型） | 同 |
| NP+`"left"`/`"middle"`+modifiers | `true` | 同；真投递四事件序 move→down→move→up（[I] 与 drag 同构改 PostToPid；只实现不执行） |

### 2.4 typeTextToPid / pressKeyToPid（promise bool，本批从恒 true 桩实现化）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`["hi"]`/`["hi",0]` | TypeError `…expects a pid and text` | 同 |
| NP+`"hi"` | promise `true` | 同（PostUnicodeTextToPid down+up，构造成功即 true） |
| NP+`""` | `true` | 同（0 长事件仍构造成功） |
| NP+1024 字节 | `true` | 同 |
| NP+1025/4000/10000 字节 | promise **`false`**（text_too_long，阈值二分：1024✓/1025✗） | 同（`text.size()>1024`；字节计 [I]） |
| NP+第 3 参非数（`"hi","x"`） | `true`（宽容） | 同（ParseOptionalKeyboardWindowId [S]） |
| NP+`"return"`/`"esc"`/`"cmd+c"`/`"cmd+"`/`"+a"`/`"a+"`/`"cmd + c"`/`"CMD+c"`/`"⌘"`/`"⌘+c"`/`"cmd+⌘"`/`"cmd+cmd"`/`"ctrl+alt+delete"`/`"cmd+shift+a"`/`"cmd+a+shift"`/`"a+shift"`/单字符 a-z0-9 与 `=`-`]``[``'``;``\``,``/``.``` `/大写 A-Z/f1-f16 | `true` | 同（82 形态 chords case 全对齐） |
| NP+`"AA"`/`"a+b"`/`"cmd+c+v"`/`"++"`/`"!"`/`"é"`/`"中"`/`"f20"`/`"notakeyz"`/`""`/`"⌘c"`(无分隔) | promise **`false`** | 同 |
| 挂起 hold 期间调用 | promise `false`（键盘 ToPid 族忙门） | 同（busy-gate/mouse-gate case） |
| cancelPendingInputHolds 首调后 | promise `false` | 同（cancel-b1/b2） |

chord 规则归纳（[E]）：`+` 分割、token trim、空 token 跳过、大小写不敏感、修饰键任意多/可重复/位置任意、非修饰键 ≤1、全空 false。

### 2.5 typeTextToPidVerified / pressKeyToPidVerified（promise {ok,error}）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`["hi"]` | TypeError | 同 |
| NP 或真 pid+错 bundle（孤立进程） | `{ok:false,error:"rejected"}` | 同 |
| 挂起 hold 期间（任何 bundle） | `{ok:false,error:"input_busy"}`（先于 bundle） | 同 |
| cancelPendingInputHolds 关队列后 | `{ok:false,error:"cancelled"}` | 同 |
| bundle 通过后非法 chord/超长 | 未探（会触真注入） | [I] 与非 Verified 一致 false |

门序（[E]）：cancelled → input_busy → rejected → payload。

### 2.6 holdKeyToPid / holdKeyToPidVerified（promise bool / {ok,error}）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`["a"]`/`["a",0]`/`["a",0,42]` | TypeError（元数/类型） | 同 |
| `(NP,"a",2)` | promise 在 **2.12s** resolve `true`（duration 单位=秒；0.2→0.32s） | 同（AsyncWorker+cv wait_until；hold-dur2/dur02 case） |
| `(NP,"a",0)` / `(NP,"a",-5)` | 立即 `false` | 同 |
| `(NP,"notakeyz",30)` / `(NP,"",1)` | 立即 `false`（chord 先校验） | 同 |
| 挂起中第二个 hold | 立即 `false`（**单槽**） | 同（mouse-gate h2） |
| duration 30 / 29.5 | pending（入队） | 同 |
| duration 30.0001 / 31 / 60 / 30000 | **立即 `false`（上限 30 秒，30 含小数界精确到 30.0001 拒绝）** | 同（`<=30.0`） |
| cancelPendingInputHolds()（首调，带参与否无关） | 返回 `true`；挂起 hold **~3ms** resolve `false`；队列永久关闭 | 同（cancel-b4） |
| cancelInputHoldsForSession(key) 首调 | 返回 `true`；当前挂起 hold resolve `false` | 同（hold-cancel-session） |
| cancelInputHoldsForSession 重复调用 | 恒 `true` 但不再取消（cs(a)/cs(b) 后新 hold 不被 cs(c) 取消） | 同（首调一次性取消，cancel-b3） |
| hold 自然完成后 cancelPendingInputHolds()（进程首调） | `true`（官方 3049ms 实测） | 同（hold-seq case 对齐） |

注：cancel 的 true 条件是"进程内首次调用"，与"是否有挂起 hold"无关（fresh 无 hold 首调亦 true，cancel-b1 c1/c2/c3）。

holdKeyToPidVerified 门序（[E]，替换原 invalid_key_chord 桩——孤立进程证伪）：cancelled → input_busy → **rejected**（NP/错 bundle 实测均 rejected，非 invalid_key_chord）→ 队列逻辑。

### 2.7 窗口系 10 函数（clickToWindow(Async)/dragToWindow(Async)/scrollToWindow(Async)/moveToWindow(Async)/mouseDownToWindow/mouseUpToWindow(Async)）
| 输入 | 官方 | 实现 |
|---|---|---|
| 元数不足（click<7/drag<8/scroll<7/move<5/mdn|up<4） | `false`（无同步 TypeError） | 同 |
| `[0]`/`["x"]`/`[1,2,0]` | `false` | 同 |
| 真 pid+**错 bundle**+真 window | `false` | 同（WindowTargetOk 门保留） |
| 真 bundle+**假 window**(999999999) | `false` | 同 |
| NP+真 bundle+真 window | `false` | 同 |
| 目标合法 | （未执行——会触真注入） | [I] CGEventPostToPid 真投递分支（move/down/up/scroll 按各自签名，坐标/按键类型在门后校验 [I]；scrollToWindow 非法方向按 false [I]，窗口系无 throw 面） |

### 2.8 mouseDownToWindowDetailedAsync（promise 3 键对象）
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`["x"]`/`[0]` | `{ok:false, delivery_state:"definitely_unsent", reason:"invalid_target"}` | 同 |
| 真 pid+错 bundle / 真 bundle+假 window / NP | 同上恒定 | 同 |
| **真 pid+真 bundle+真 window+坐标+button（无活动后台会话）** | 同上恒定（`[705,tenvideo,563,10,10,"left","extra"]` 实证）→ 成功分支需活动 begin 会话 | 同（BgInputSessionMatches 门） |
| 会话命中 | （未执行） | [I] `{ok:true, delivery_state:"down_posted_or_ambiguous"[S 字面量], native_status:0(路径回值)}` |

### 2.9 beginBackgroundWindowInput / Detailed / DetailedAsync
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`[42]`/`["x"]`（plain） | `false` | 同 |
| 同上（Detailed/Async） | **12 键失败形状**：`{ok:false, reason:"invalid_target", native_status:null, cps_activation_pair:-1, pid:0, window_id:0, expected_bounds:null, live_owner_pid:null, live_on_screen:null, live_on_screen_list:null, live_bounds:null, missing_symbols:[]}` | 同（BeginDetailedShape；原注释"14 键"计数勘误为 12） |
| 真 pid+错 bundle / 真 bundle+假 window / NP | 同上恒定（missing_symbols=[] → 本机 SkyLight 符号齐全） | 同 |
| 目标合法全链 | （未执行） | [I] 门序 invalid_target→accessibility_untrusted→skylight_unavailable(+missing 上报)→get_process_failed→focus_record_failed→session_busy→window_missing→event_allocation_failed→成功 `reason:"ok"`+live_* 实值+cps_activation_pair=目标 PSN（GetProcessForPID [S]；setCpsActivationDisabled→-1 [I]） |

### 2.10 endBackgroundWindowInput / Async / DetailedAsync
| 输入 | 官方 | 实现 |
|---|---|---|
| `[]`/`[42]`/`["x"]`（plain/Async） | `false` / promise `false` | 同 |
| DetailedAsync 垃圾 | **9 键失败形状**：`{ok:false, reason:"invalid_target", native_status:null, pid:0, window_id:0, original_frontmost_pid:null, live_frontmost_pid:null, original_cursor:null, live_cursor:null}` | 同 |
| 有会话 | （未执行） | [I] 关会话+frontmost/cursor 核对（frontmost_changed/cursor_moved [S]→ok:false），成功回 original/live 实值+native_status 0；显式 pid 与会话不符→session_mismatch [S] |

### 2.11 cancelPendingInputHolds / cancelInputHoldsForSession（域内联动修正）
前批桩"带参恒 false"系同进程先无参调用过的污染误判（本批孤立进程证伪）：
| 输入 | 官方 | 实现 |
|---|---|---|
| cancelPendingInputHolds 进程首调（任何参数形态） | `true` + 取消挂起 hold + 永久关队列 | 同 |
| 二次及以后 | `false` | 同 |
| 队列关闭后 holdKeyToPid/typeText/pressKey | `false`；Verified 三氏 `cancelled`；moveToPid 等鼠标系不受影响 | 同（cancel-b1/b2 13/3 形态全对齐） |
| cancelInputHoldsForSession 非串 | TypeError `…expects a non-empty string` | 同 |
| 合法 key | 恒 `true`（可重复）；首调顺带取消挂起 hold | 同（cancel-b3） |

## 3. 验证记录（全部本会话实跑）

| 检查 | 命令 | 结果 |
|---|---|---|
| 补丁可应用 | `python3 batches/directed-input-injection.py`（/tmp/dii-rehearsal 生成器副本） | 12 锚全中，exit 0 |
| 补丁幂等保护 | 二次执行 | `ANCHOR-FAIL: includes (count=0)`，exit 2 |
| 生成器一致性 | `python3 generate-mac-rebuilt.py --verify` | `verify OK … 136 exports`，exit 0 |
| 编译 | node-gyp configure build（mac target） | 成功；仅 3 条前批遗留 unused-function 警告，本批代码 0 警告 |
| 132 形态对照 | `node /tmp/domain-probe.mjs <两 addon>` + JSON diff | **diffs=0**（含 TypeError 消息、promise/sync、失败对象逐键） |
| 状态机 8 case | `node /tmp/domain-battery2.mjs <两 addon> {chords,cancel-b1..b4,hold-seq,busy-gate,mouse-gate}` | **全 PASS**（时间戳归一后逐行相等；chords 82 形态） |
| hold 时序 4 case | `node /tmp/domain-probe2.mjs <两 addon> {hold-dur2,hold-dur02,hold-cancel,hold-cancel-session}` | 全 PASS（值形态相等，绝对毫秒自然抖动） |
| 生成器本体 | 本会话未写 repo 生成器（md5 与锚校验一致） | ✓ |

事故记录（复现性）：中途并行域（pip-overlay）复用了 `/tmp/rehearsal` 目录并在 12:19 重生成覆盖，导致一次假性 DIFF（verified-clean/longtext）；改用独占目录 `/tmp/dii-rehearsal` 后全部复测通过。整合期请注意各批次演练目录命名独占。

## 4. 限制与未验证项

1. **真注入分支只实现不执行**（按域纪律）：窗口系成功投递、DetailedAsync 会话命中、begin/end 成功形状、Verified bundle 通过后的投递，均未以真实 pid+合法目标调用过（会干扰用户机器）。上述分支全部标 [I]。
2. SL 快路径（SLEventPostToPid/SLEventSetIntegerValueField/SLPSPostEventRecordTo）只 dlsym+missing_symbols 上报，不盲调（签名未经二进制核实，错签名有崩溃风险）；投递走 CGEventSetWindowLocation(dlsym)+CGEventPostToPid 公共路径。
3. cps_activation_pair 成功值=目标 PSN 数值（GetProcessForPID 符号族推断）；end 的 native_status 恒 0；begin 投递点取窗中心（官方字面量含 AXActivationPoint，真值应取 AX 激活点）——均 [I] 待 P6 真机。
4. text 1024 上限按 UTF-8 字节计（官方探针全 ASCII，字节 vs 码点不可区分）。
5. pressKeyToPid/typeTextToPid 第 3 参 windowId 仅 NP 形态验证（真 pid+假 window 是否拒绝未探——探它会注入真 pid）。
6. holdKeyToPidVerified 的 bundle-通过后行为（duration 上限/chord 拒绝形态）未探（同因），按与非 Verified 一致实现 [I]。
7. cancelInputHoldsForSession 的会话归属细分（为何首调才取消）无更深证据，按"首调一次性取消"实现（拟合全部观测）。
8. {ok:false,error:"text_too_long"}/"input_expired"/"worker_error"/"begin_rejected" 等字面量在 mac 可观测面未出现（可能属 JS 层或深层异步），仅入池未使用。
