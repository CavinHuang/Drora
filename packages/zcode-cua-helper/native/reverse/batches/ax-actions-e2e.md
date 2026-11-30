# AX 动作与定向注入 E2E 对照记录（批次 ax-actions-e2e，2026-11-21）

能力域：typeTextToPidVerified / pressKeyToPidVerified / holdKeyToPidVerified（Verified 三族返回形态+门序+修饰键投递序列）/ setValue / selectText（严格 ok，联动）/ performAction（pressFocusDiagnostics 三态）/ setFocused·clickElementAtPoint（退化 ref 错误路径 + 解锁后真元素面待跑）/ mouseDownToWindow·mouseUpToWindow（门面 + 锁屏态裁决待跑）。补丁=同目录 `ax-actions-e2e.py`（15 锚，锚缺失/不唯一 exit 2；幂等保护实测二次执行 ANCHOR-FAIL）。

## 0. 取证环境与通道

- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b12c9ef60c…，3.18.2 发行物，未触碰）。
- 自建（修复后）：`/tmp/axact-rehearsal/build/Release/ax_native_mac_rebuilt.node`（生成器副本打 15 锚补丁后 node-gyp 全新构建，136 exports；`generate-mac-rebuilt.py --verify` 自一致 837936B）。**repo 生成器未改**（`grep ax-actions 批|PromiseVerified|AxTriBoolAttr` = 0 处；repo 侧 M 状态为本次会话前的批次遗留）。
- 受控目标（/tmp/axact-e2e/，独占目录——共享 `/tmp/cua-e2e-target` 会话中被并行域重启（pid 91446→91497 实证），沿用批次 3 独占目录纪律）：
  - `T2.app`（CFBundleIdentifier **com.drora.axact-e2e2**，swift 编译测试窗：NSTextField "e2e-text"+NSButton toggle "e2e-btn"+NSCheckBox "e2e-check"+NSScrollView/NSTextView "e2e-scroll"，floating+accessory 静默接收注入，LaunchServices `open -n` 启动）；
  - `axact-bare`（同一源码裸二进制，NSRunningApplication.bundleIdentifier=**nil**，专供 bundle 门探针）。
- **锁屏环境（关键）**：会话中段起 `CGSSessionScreenIsLocked=1`（CGSessionCopyCurrentDictionary 实测）→ AX 通道整体不可达：`AXUIElementCopyElementAtPosition` = **-25200**（受控点与 Finder 点同灭）、AX 窗口 children = **-25212**、captureApp 退化为 AXApplication 自引用树（官方/自建/裸 AX API 三方一致，Finder 亦然）。升级提问后确认维持锁屏，按主理人指示锁屏兼容证据收口、解锁项标注「待解锁」。安全铁律：解锁=loginwindow 系统 UI，未自行触碰。
- **读回替代通道（偏差已登记）**：ask 规定的 AX 读回（readElement/captureApp）锁屏下双侧同灭不可用；受控目标内置自报告 `state.log`（50ms 状态 dump：tf 值/btn/chk state/firstResponder/sel/key + TEXT/MOUSE/ACTION/RESET 事件行，系统自启动毫秒时间戳）+ `cmd.reset` 文件复位（AX setValue 不可用时的确定性复位）。对照方法论不变：同窗同初态→官方注入→读回→复位→自建注入→读回→逐字段比对。
- 到达分块=队列时序噪声的判定：同侧两跑 K1 的 tf 行数 7↔6、K2 2↔1 漂移而终态恒定 → 比对契约=**返回值+终态+语义事件（MOUSE/ACTION/RESET）**，分块边界不入契约。
- 验证命令（全部本会话实跑）：`node probe{1..5}.mjs official|self`（fresh 进程门序）、`node k5probe.mjs`、`node e2e.mjs`（K1-K12 矩阵）、`node axdegen{,2}.mjs`（退化 ref AX 动作面）、`python3 batches/ax-actions-e2e.py`（补丁）、`node-gyp configure/build`、`generate-mac-rebuilt.py --verify`。

## 1. E2E 对照记录表（锁屏兼容通道；官方读回 vs 自建读回=自报告 state.log 终态+事件+返回值）

| # | 动作（受控 pid=真 bundle com.drora.axact-e2e2） | 官方读回 | 自建读回（修复前） | 自建读回（修复后） | 结论 |
|---|---|---|---|---|---|
| K1 | typeTextToPidVerified("abc 123!") | `{ok:true,error:null}`；tf=`"abc 123!"` sel=[8,0] | `true`；tf 同 | 同官方 | **差异①形态已修**；内容/光标零差 |
| K2 | 同上 "αβγ中"（unicode） | `{ok:true,error:null}`；tf=`"αβγ中"` sel=[4,0] | `true`；tf 同 | 同官方 | 同上（unicode 投递内容零差） |
| K3 | pressKeyToPidVerified("a") | `{ok:true,error:null}`；tf=`"a"` | `true`；tf 同 | 同官方 | 差异①已修；内容零差 |
| K4 | pressKeyToPidVerified("return") | `{ok:true,error:null}`；无状态变化（非 key 窗 cmd 等效不路由，双侧同） | `true`；同无变化 | 同官方 | 一致 |
| K5 | pressKeyToPidVerified("shift+a") | `{ok:true,error:null}`；tf=**"A"**（单字符） | `true`；tf=**"AA"**（幽灵插入） | 同官方（"A"） | **★差异⑨幽灵插入已修**（见 §2） |
| K5' | "shift+b" / "option+a" | "B" / "å" | **"AB" / "åå"** | 同官方 | ★同上（三变体全对齐） |
| K6 | type "hello"→pressKey "cmd+a" | 全 `{ok:true,error:null}`；sel=[5,0]（非 key 窗 select-all 双侧同不生效） | 全 `true`；sel 同 | 同官方 | 一致（形态差异①已修） |
| K7 | type "xyz"→pressKey "delete" | `{ok…null}`；tf=`"xy"` | 同内容 | 同官方 | 一致 |
| K8 | typeTextToPidVerified("L"×300) | `{ok…null}`；tf=300×L sel=[300,0] | 同终态 | 同官方 | 一致（分块=噪声，见 §0） |
| K9 | holdKeyToPidVerified("n",0.4) | `{ok:true,error:null}`；tf=`"n"`（无 autorepeat，<0.5s 阈） | `true`；tf 同 | 同官方 | 差异①已修；hold 时长/字符零差 |
| K10 | holdKeyToPidVerified("m",**0**) | `{ok:true,error:null}`；tf=**"m"**（dur0 仍真实投递 down+up） | **`false`；无字符**（不投递） | 同官方（"m"） | **差异④dur0 语义已修** |
| K11 | plain typeText/pressKey/holdToPid | `true/true/true`；tf=`"P1bj"` | 同 | 同 | 一致（非 Verified 面零差） |
| K12 | mouseDownToWindow+mouseUpToWindow(warp 至 chk 中心,左键) | **`false/false`，零投递**（锁屏态官方窗口门拒绝——其窗口验证经 AX 窗口枚举，锁屏下 `ax_window_ids=<none>` 官方诊断实证） | `true/true`；**事件真实到达**受控窗（state.log MOUSE down clickCount=1 @chk 中心/up），但后台窗非激活 chk 不翻转 | 同修复前（true+到达） | **待解锁裁决**（差异方向未知：官方锁屏拒绝是否=常态语义） |
| A1 | setFocused(退化 ref) | `{ok:false,axError:"attribute_unsupported"}` | 同 | 同 | 一致 |
| A2 | setValue(退化 ref,"x") | `{ok:false,axError:"attribute_unsupported"}` | `{ok:true,…}`（Lenient） | 同官方 | **差异⑦严格 ok 已修** |
| A3 | selectText(退化 ref,0,0) | `{ok:false,axError:"attribute_unsupported"}` | `{ok:true,…}` | 同官方 | 差异⑦已修（联动） |
| A4 | performAction(退化 ref,"AXPress") | `{ok:false,axError:"action_unsupported"}` + pressFocusDiagnostics 15 键（guardEngaged:true, frontmostPid:416(loginwindow), focusSetStatus:"invalid_element", **elementFocused/Selected 系=-1**, …） | 同 15 键但 **element 系=0** | 同官方（-1） | **差异⑧三态 -1 已修**（其余 12 键逐字段一致；pressMs 时序抖动不入契约） |
| A5 | performAction 其余 8 动作（Cancel/Decrement/Increment/Pick/Raise/Delete/ShowDefaultOperation/Bogus） | 已知动作→action_unsupported；未知动作→attribute_unsupported | 同 | 同 | 一致（动作名分类双侧同） |
| A6 | clickElementAtPoint(受控 tf 中心) | `{ok:false,method:"no_element",pid:0}`（hit-test -25200 锁屏灭） | 同 | 同 | 一致（真元素 AXPress 面待解锁） |
| A7 | captureApp(退化树)/readElement(退化 ref) | 30 节点 AXApplication 自引用/ref 可读 | 同 | 同 | 一致 |

## 2. ★突出发现：修饰键幽灵插入（差异⑨，键鼠注入序列级 bug）

官方 shift+a→"A"、shift+b→"B"、option+a→"å"（单字符）；自建修复前 **shift+a→"AA"、shift+b→"AB"、option+a→"åå"**。
根因：`ParseKeyToken` 修饰分支（command/alt/ctrl/shift）早退不设 keycode（保持 0），而 **keycode 0 = kVK_ANSI_A**；`PostKeyChordOfficial` 的修饰键 down 事件于是实际携带 'a' 键码+累进修饰 flags → 受控窗先插入一个 (修饰+a) 字符再插真终键（"AB" 的幽灵首字符=A 即直接证据）。官方纯修饰 chord 路径 0x497c4 查 KeycodeForKey 表发键码（表已含 command=55/shift=56/alt=58/ctrl=59，生成器注释在案）。修复=修饰分支同源设键码；`ParseKeyChord` 对修饰 token 不消费 keycode，其余返回面不受影响（82 形态 chord 探针全绿复验）。

## 3. 门序/返回形态对照（fresh 进程逐点二分，probe1-5）

**typeTextToPidVerified(pid,bundle,text)**：`text_too_long`(>1024 UTF-16，先于一切) → `invalid_target`(bundle==""，空串精确匹配，" "空白→rejected) → `cancelled` → `input_busy` → `rejected`(pid≤0/bundle 不匹配/NP) → 成功 `{ok:true,error:null}`。
证据点：empty+1025→text_too_long；cancel 后+1025→text_too_long；busy+1025→text_too_long；cancel 后 empty→invalid_target；busy+empty→invalid_target；NP+empty→invalid_target；NP+非空→rejected；" "+…→rejected。
旧自建序：cancelled→input_busy→text_too_long→rejected（**门序错位**+无 invalid_target+成功=布尔）。

**pressKeyToPidVerified(pid,bundle,chord)**：`invalid_target` → `cancelled` → `input_busy` → `rejected`(bundle) → `rejected`(**非法 chord**，真 bundle+notakeyz/cmd+c+v 实测；批次 3 [I]"一致 false"就此勘误) → 成功 `{ok:true,error:null}`。

**holdKeyToPidVerified(pid,bundle,key,duration)**：`invalid_key_chord`(**duration<0 或 >30 最先**；30.0001/31/-5；empty-bundle+dur-5→invalid_key_chord 证先于 invalid_target；cancel/busy+dur-5 同证) → `invalid_target` → `cancelled` → `input_busy` → `rejected`(bundle) → `rejected`(chord) → **dur==0：过全门后立即投递 keydown+keyup 且 `{ok:true,error:null}`**（busy 态下 dur0 仍 input_busy=门后置）→ hold 完成 `{ok:true,error:null}` / 取消 `{ok:false,error:"cancelled"}`（cancelPendingInputHolds 与 cancelInputHoldsForSession 两路实测）。
旧自建：cancelled→input_busy→rejected→QueueHoldKeyToPid 布尔面（dur≤0→false 不投递、chord→false）。

**窗口系门面**（mouseDownToWindow/mouseUpToWindow/mouseUpToWindowAsync）：元数/类型/NP/错 bundle/假 window(999999999)/pid0/裸 pid+他窗 全部 `false` 双侧一致（含空 bundle 亦 false，布尔面无形态差）；真目标成功面锁屏下官方 false/自建 true（K12 待解锁裁决）。

## 4. 修复清单（15 锚，fixedDiffs=12 项行为差异）

| # | 差异 | 锚 |
|---|---|---|
| ① | Verified 三族成功面=对象 `{ok:true,error:null}`（type/press/hold；旧布尔） | promise-verified-helper + 三族 gates |
| ② | Verified hold 取消面=`{ok:false,error:"cancelled"}`（两取消路；旧 false） | hold-worker-verified/onok |
| ③ | pressKey/hold 非法 chord=`rejected`（旧 false） | press-verified/hold-verified/queue-hold-verified |
| ④ | hold duration==0=立即真投递 down+up+ok（旧 false 不投递） | hold-verified-gates |
| ⑤ | typeText 门序重排（text_too_long 最先） | type-verified-gates |
| ⑥ | pressKey 门序（invalid_target 前置） | press-verified-gates |
| ⑦ | hold 门序（invalid_key_chord duration 边界最先+invalid_target） | hold-verified-gates |
| ⑧ | performAction 诊断 element 系三态 -1（旧塌缩 0） | ax-tri-bool-attr/perform-diag-tristate |
| ⑨ | ★修饰键幽灵插入（kc=0=kVK_ANSI_A） | parse-key-token-mod-keycode |
| ⑩ | setValue 严格 ok（attribute_unsupported→false；旧 Lenient true） | set-value-strict/lenient-retire |
| ⑪ | selectText 严格 ok（联动） | select-text-strict |
| ⑫ | Verified 面内部竞态/早退对象化（queue 关闭→cancelled、单槽→input_busy） | queue-hold-verified |
| — | 辅助：PromiseRejected 前置声明 | promise-rejected-forward-decl |

## 5. 待解锁清单（P0，workflow 恢复且解锁后立即执行）

1. **AX 真元素 E2E M1-M14**（`/tmp/axact-e2e/axmatrix.mjs` 双侧就绪）：setFocused（AXFocused 读回）/setValue（text+btn/chk AXValue 写入读回，含"1"是否可写）/performAction（AXPress 真执行→btn/chk 翻转×1×2、AXShowMenu）/clickElementAtPoint（受控按钮位置——官方真 AXPress（批次 6 [E] 已证 ax_press 形态）vs 桩的最终裁决+clickCount 2/3+无 Press 元素 ax_error 面）/键盘注入 AX 读回复验/K12 mouse 重裁。
2. AX 读回方法论正式跑（本批自报告通道为登记偏差的替代）。
3. **K12 裁决**：解锁后官方 mouseDownToWindow(真窗) 成功面语义（true+投递 or 维持 false→自建 CgWindowNameForId 门需对齐收紧）。
4. 2026-11-10 "AXGroup 设值/选择→ok:true"（bf872a6c0）与本批严格 ok 证据的冲突复验（真元素 settable 面是否残留宽容语义；该旧证据无留档探针）。
5. 跨域观察移交：锁屏态官方 listWindows 不含真实 floating 窗（AX 窗口枚举路径），自建按 CGWindowList 列出——read 域（ax-batch-read）复核项。

## 6. 限制与未验证项（如实）

1. 锁屏阻塞（本批最大限制）：AX hit-test/窗口树/AX 写全灭（§0），4/7 域函数（setFocused/setValue/performAction/clickElementAtPoint）的真元素行为面未跑，仅覆盖退化 ref 错误路径（§1 A1-A7）；读回通道以受控目标自报告替代（偏差已登记）。
2. K12 未裁决（锁屏官方门拒绝 vs 自建投递，方向未知）；窗口系成功面（clickToWindow/moveToWindow/dragToWindow/scrollToWindow 投递序列）未执行——非本批域函数清单成员，未扩权。
3. Verified 成功面在**投递构造失败**路径的 error 字面量（不可观测）按池字面量 "error" [I]；setValue/selectText 的 cannot_complete 面（无法构造该错误于受控目标）未观测。
4. text 1024 上限字节 vs 码点（批次 3 既有限制，本批未新增证据）。
5. cmd+c/v/x 类剪贴板交互 chords 未跑（铁律⑤禁动真剪贴板）。
6. 受控进程留存（主理人指示，供解锁后 M1-M14 即跑）：`axact-target2`（T2.app）/`axact-bare`/`axact-target`（bundled v1）；跑完即杀净。`/tmp/axact-rehearsal`（演练生成器副本+构建）与 `/tmp/axact-e2e`（目标+探针+harness+state.log）为独占目录，无共享冲突。
