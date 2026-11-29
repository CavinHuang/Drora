# 注入保真收口（injection-fidelity）对照清单

批次日期：2026-11-20。域范围：上轮全部 [I] 项收口——①modifiers 和弦 flags 位运算
②clicks/delta 非整数与 direction 大小写 ③SL 三符号签名核实 ④CGEventSetTimestamp/
PreparedMousePair 复刻 ⑤text 1024 上限单位 ⑥keyDown/keyUp 空串与未知名；
⑦ToPid 族第二层值校验（2026-11-20 盘点缺口裁决追加，P7a-P7e，见下）。

取证对象：官方 addon `~/.zcode/computer-use/ZCode Computer Use.app/
Contents/Resources/ax_native.node`（1088928B，字节级拷贝至 /tmp 后只读取证）。
行为对照：node 直调双 addon 同输入比形态（全部安全样本：ToPid 族 NP=999999999 死 pid
无接收者；Global 族仅解析必失败/校验必抛样本；clickAtPoint/scrollAt 用非法 button/
direction 使层2b 抛错挡在注入前）。演练：/tmp/inj-fidelity-rehearsal（生成器副本打
补丁→生成→clang++ 编译→探针对照）。

## ① modifiers 和弦 flags 位运算

| 证据 | 内容 |
| --- | --- |
| [S] 反汇编 | `ModifierFlags(const string&)` @0x5c464（`__ZN12_GLOBAL__N_113ModifierFlags…`，background_input_macos.mm）：memchr 首字符+逐字节比对做**子串搜索**，命中即 OR——cmd\|command→`mov w19,#0x100000`、shift→`orr #0x20000`、opt\|alt→`orr #0x80000`、ctrl\|control→`orr #0x40000`。大小写敏感（无 tolower）、无 '+' 分段语义、**永不失败**（0=无修饰） |
| [S] 位值核对 | SDK `CGEventTypes.h:85-88`：kCGEventFlagMaskShift/Control/Alternate/Command = NX_* 值；`IOLLEvent.h:243,245`：NX_CONTROLMASK=0x00040000、NX_COMMANDMASK=0x00100000——与反汇编立即数一致（官方用的就是标准宏） |
| [S] 键盘路径 | `ParseModifierFlags(string)` @0x4e334 = `ParseKeyChord(string)`（@0x48884，返回 `vector<string>` token 化器）逐 token 调 `ModifierFlag(string, u64&)` @0x49be0（长度分派精确匹配：3=alt/opt、4=ctrl、5=shift、7=command；同位值） |
| [E] 探针 | `clickAtPoint(1,2,"zzz",1,"cmd+x+y+垃圾")` / `…,42` → 按钮错（modifiers 解析永不抛）；`drag(1,2,3,4,"zzz",任意串)` 同 |
| 结论 | flags **位值**与旧实现（系统宏）一致；**匹配算法**官方为子串搜索（"cmdx" 也命中 cmd 位）。补丁 P4a-P4c：新增 `MouseModifierFlags`（子串搜索版）替换 clickAtPoint/drag 的 `ParseModifierChord` 消费。CGEventFlagBandit 事件 flags 值本身仍不可观测（NP 无接收者），按 [S] 反汇编复刻 |

## ② clicks/delta 非整数与 direction 大小写

| 样本（官方 = 演练自建） | 官方 | 旧自建 | 修复 |
| --- | --- | --- | --- |
| `clickAtPoint(1,2,"zzz",1.5/2.5)` | TypeError "clickAtPoint requires finite coordinates and 1..3 clicks"（层2a） | 过层2a → 按钮错 | P2a：层2a 加 `clicksD != floor(clicksD)`——文案无 integer 字样但含整数校验 |
| `scrollAt(1,2,1.5/2.5,"zzz")` | "scrollAt requires finite coordinates and an integer delta from 1 to 100" | 同 ✓ | 无需改（[S] ScrollAt@0x1b944 `frintz d1,d0; fcmp; b.ne` 整数校验同款） |
| `scrollToPid(NP,1,2,1.5,"up"/"zzz")`、`(NP,1,2,0,"up")` | TypeError "scrollToPid requires a positive pid, finite coordinates, and an integer delta from 1 to 100"（层2a 先于 direction） | 无层2a（direction 错/promise true） | P2b：补层2a（pid≥1+finite+整数 1..100，[S] 文案字面量 0xabb47 起逐字） |
| `scrollToPid(NP,1,2,3,"UP"/"Up")` | promise **true**（大小写宽容） | TypeError | P2b/P2c/P2d：direction 经 `LowerTrim`（转小写+trim）后比较。[S] ScrollAt@0x1b980 `bl LowerTrim` 后 `eq "up"`（0x1b9c0 literal）；[E] scrollToPid 宽容实测 |

## ③ SL 三符号签名核实（otool 反汇编调用点）

符号表结构（SkyLight() 初始化 lambda @0x53590-0x5365c，`cxa_guard` 懒加载）：
`[0xbc1e0]=SLEventPostToPid、[+8]=SLEventSetIntegerValueField、[+0x10]=CGEventSetWindowLocation（均取自 slHandle）、[+0x18]=SLPSPostEventRecordTo、[+0x20]=GetProcessForPID（取自 asHandle）`。

| 符号 | 签名（调用点证据） | 决定 |
| --- | --- | --- |
| SLEventPostToPid | `(int32 pid /*w0，ldr w 32位*/, CGEventRef /*x1*/) → void`——`SkyLightPostToWindow`@0x5cc10-0x5cc34 尾调用 `br x2`，参数同 CGEventPostToPid 形态 | **接入**（P5e/P5f） |
| SLEventSetIntegerValueField | `(CGEventRef, uint32 field /*w1*/, int64 value /*x2*/) → void`——0x5cb58-0x5cbf8 九处同型（fields 0/1/3/7/0x28/0x33/0x3a/0x5b/0x5c） | **接入**（P5e/P5f） |
| SLPSPostEventRecordTo | 3 调用点（EndFocusLocked@0x5ace0 / PostFocusRecordStatus@0x5bdfc / PostFocusRecord@0x5bf14）均为 `(ptr, ptr)` 且 0x5acec 处**返回值被比较**；x1=栈上 focus record 结构（**非 CGEventRef**），结构布局未完整核实 | **维持 missing_symbols 上报**，签名修正为 `(const void*, const void*)→int`（P5d/P5e，仅类型面纠正） |
| CGEventSetWindowLocation | dlsym 自 **SkyLight** 句柄（0x5360c）；调用形态 `(e, double x, double y)`（0x5cc04 `fmov d0,d9 / fmov d1,d8` 传 CGPoint 坐标） | 旧实现 `(e, int64 windowId)` 签名与来源（RTLD_DEFAULT/AS）双错——P5a 弃用，P5d/P5e 修正进 BgInputSyms |

配套接入（P5b/P1e/P5f/P5g）：
- `ZCodePostKeyboardEventToWindow(e,pid,windowId)` @0x525f8（全局符号）逐指令还原：空
  e/pid<1/windowId=0→false；SL 两符号缺一→false；四字段（0x28←pid、0x33/0x5b/0x5c←
  windowId 三份）+SLEventPostToPid→true。`PostKeyEventToPid`/`PostUnicodeTextToPid` 的
  windowId≠0 分支改走此路径（成功短路，失败回退 CGEventPostToPid）。
- `SkyLightPostToWindow` @0x5caf0 还原（9 字段序 0←a5、1←a4、3←a6、7=3、
  0x28←(int64)(int32)target.pid、0x33←target+0x20、0x3a←ts、0x5b/0x5c←target+0x20 →
  CGEventSetWindowLocation(e,pt.x,pt.y) → SLEventPostToPid 尾调）；
  `PostBackgroundMouseEvent` SL 符号齐备走快路径、缺失降级 CG 公共路径。
- [E] `pressKeyToPid(NP,"cmd",1)`（windowId=1 触发真实 SL 投递到死 pid）官方=true、
  演练自建=true 无崩溃——SL 路径实测可用。

## ④ CGEventSetTimestamp / PreparedMousePair 复刻

| 证据 | 内容 | 补丁 |
| --- | --- | --- |
| [S] PreparedMousePair | nm `_ZN12_GLOBAL__N_117PreparedMousePair7PrepareEP15__CGEventSource11CGEventTypeS3_7CGPoint13CGMouseButtony`（即 `Prepare(CGEventSourceRef, CGEventType down, CGEventType up, CGPoint, CGMouseButton, uint64_t flags)`）@0x5c790 逐指令：释放旧对→清零→create down→create up→两事件均活则**无条件** CGEventSetFlags（含 flags=0，0x5c838/0x5c844 无条件 bl）→true；任一失败释放非空者清零→false。析构 @0x5ccc0 判空逐成员 CFRelease。`std::array<PreparedMousePair,4>` 于 `BackgroundInputWorker::Execute`（0x596e4-0x5973c：pairs[0] 必备、pairs[1] 条件性，失败全释放+~array） | P6a：struct+Prepare+析构落地；P6b-P6e：clickToWindow/dragToWindow(Async) 的 down/up 改 Prepare 构造+`PostPreparedToPid` 直接投递（准备与投递分离，官方同构；drag 的 up 投递前 CGEventSetLocation(to)） |
| [S] CGEventSetTimestamp | `_CGEventSetTimestamp` 为真实 undefined external（from CoreGraphics）；5 处调用同型（EnforceActiveState@0x5b748/0x5bbc0/0x5bbe4/0x5bc04 等）：每事件投递前 `CGEventSetTimestamp(e, clock_gettime_nsec_np(8))`（`mov w0,#0x8`=CLOCK_UPTIME_RAW，纳秒）再 `CGEventPostToPid`；三事件序列逐个打戳 | P0+P6a：`ClockUptimeNanos()` 助手落地。消费方 SyntheticFocusSession/EnforceActiveState（focus 域）未在本仓实现——助手待 focus 域批次接入（limitation）。SkyLightPostToWindow 的 0x3a 字段即消费此时间戳（本仓调用点取 0，官方多数调用点 x5=0：0x587b8/0x58ec0/0x59128 等） |

## ⑤ text 1024 上限：字节 vs 码点 → **UTF-16 code units**

| 证据 | 内容 |
| --- | --- |
| [S] | `TypeTextGlobal`@0x21eb8 `bl Utf16Value` → 0x21ec4 `ldr x8,[sp,#0x18]`（u16string size）→ 0x21ec8 `cmp x8,#0x401`；`QueueTypeTextToPid`@0x44880 `ldr x8,[x2,#8]` → 0x44884 `cmp x8,#0x401`——比较对象是 **Utf16Value().size()（UTF-16 code units）** |
| [E] | `typeTextToPid(NP, é×600)`（1200B/600u16）→**true**、`中×700`→true、`😀×500`（2000B/1000u16）→true、`😀×513`（1026u16）→false、`a×1024`→true/`a×1025`→false（旧自建字节判定下 é/中/😀 全 false——分歧已修，P1a/P1c） |
| [E] | `typeTextGlobal(a×1025)` → **false 不抛**（官方；旧自建 true——P1b 修复）；`typeTextGlobal(é×600)` 不抛即真实注入，**禁区未测**（limitation） |
| [E]+[S] | `typeTextToPidVerified(NP,"x",a×1025)` → `{"ok":false,"error":"text_too_long"}`（**新错误码**，[S] 字面量 0xab214 与 rejected/input_busy/worker_error/input_expired/cancelled 同池；QueueTypeTextToPid@0x4488c verified 分支→"text_too_long"、非 verified→ResolvedBoolPromise(false)）；门序 cancelled→input_busy→**text_too_long**→rejected（é600 长度过→"rejected" 佐证）——P1d 重排 |
| [S] 分块机制 | `PostUnicodeTextToPid(int, const u16string&, u32)` @0x474e4：入参 UTF-16，按 **20 code units** 分块（0x47544 `cmp x8,#0x14`）逐块 CGEventKeyboardSetUnicodeString+投递；空串仍构造 1 个 0 长事件→true——P1e 复刻 |

## ⑥ keyDown/keyUp 空串与未知名

| 样本（官方=演练自建） | 官方 | 旧自建 | 说明 |
| --- | --- | --- | --- |
| `keyDownGlobal("")` / `keyUpGlobal("")` | false | false ✓ | [S] KeyDownGlobal@0x262a0：`ParseKeyChord` 空 vector → napi_get_boolean(false)（0x265c4），不注入不抛 |
| `keyDownGlobal("notakeyz"/"f20"/"AA"/"cmd+c+v")` | false | false ✓ | [S] PostChordHalfGlobal@0x51d50：>1 个 keyToken 直接 false（0x51e7c）；单 token KeycodeForKey 失败无事件（PostKeyEventGlobal@0x4f220 `cbz w0` false） |
| `cancelPendingInputHolds` 后 `keyDownGlobal("")` | false（不 throw） | false ✓ | 反汇编 0x262c8 的 `[0xbb0e71]==1→Error::New+Throw` 分支实测未触发（该标志非 cancel 位；cancel 位 0xbb0e72 命中返回 false 不抛，0x265a8-0x265bc） |
| `pressKeyToPid(NP,"return"/"escape")` | **true**（有效键） | true ✓ | 官方 KeycodeForKey map（@0x49e04 静态构造逐对反汇编，47 键）无 "return"/"escape" 全拼，但行为实测有效——实现保留 |
| `pressKeyToPidVerified(NP,"x","")` | `{"ok":false,"error":"invalid_key_chord"}` | — | [E] 新错误码形态（[S] QueuePressKeyToPid@0x4831c 空 chord+verified→invalid_key_chord，先于 bundle 校验）；本批次未改实现（上轮已按 [S] 族实现，此项为补充证据记录 |
| `pressKeyToPid(NP,"i")` | true | **false**→修后 true | [S] 官方 map 有 "i"→34；旧 kChars 表缺 i 且 l/j/'/k/;/\\ 六键偏小 2、p=34 应为 35（P3a 修正；值错 NP 探针不可观测，缺键可观测） |
| `{"enter",76}` | 官方 map enter→36（kVK_Return） | 76 | P3b 修正为 36（[S] 0x4a358 `mov w8,#0x24` 先于 0x4a364 literal "enter"） |

## 补丁清单（batches/injection-fidelity.py，28+5=33 锚）

> 2026-11-20 盘点缺口裁决（裁决员 ask）追加 P7a-P7e 五锚：输入域第二层值校验整层缺失
> （行为级）。盘点双 addon 实测（/tmp/axdiff/valcheck.mjs）：官方 mouseDownToPid(0,"left")
> → throw `'mouseDownToPid requires a positive pid'`、mouseDownToPid(42,"side") → throw
> button must be 族、dragToPid(0,1,2,3,4,"left") → throw `'requires a positive pid and
> finite coordinates'`、clickElementAtPoint(1,2,5) → throw `'requires finite coordinates
> and 1..3 clicks'`、scrollToPid(42,1,2,0,"down") → throw（已由 P2b 覆盖）、
> moveToPid(0,1,2) → throw；旧自建同参全部不抛直接返回 true（clickElementAtPoint 返回
> ax_error 对象外）——自建侧 true 返回可能已执行真实注入（pid 0/42、坐标 (1,2)→(3,4)、
> scroll delta=0），与台账60 global-input 'zzz' 注入同族事故。probe-matrix-v2 G4 只覆盖
> 第一层类型文案，第二层零覆盖。对应官方独有 cstring 7 条（dragToPid/moveToPid/
> scrollToPid/mouseDownToPid/mouseUpToPid requires 族 + button must be 族 +
> clickElementAtPoint finite/1..3 clicks）。

- P7a mouseDownToPid 层2：pid<1 → `'mouseDownToPid requires a positive pid'`（[E] 逐字）；
  button 非法 → `'mouseDownToPid: button must be 'left', 'right', or 'middle'`（[E] 演练
  双 addon 逐字一致）；pid 门先于 button 门。
- P7b mouseUpToPid 层2：同 P7a 对称——**[E] 演练双 addon 探针逐字证实**
  （mouseUpToPid(0,"left") 双侧 TypeError `'mouseUpToPid requires a positive pid'`；
  原对称推断获官方实测背书）。
- P7c moveToPid 层2：pid<1 或坐标非有限 → `'moveToPid requires a positive pid and finite
  coordinates'`（**[E] 演练双 addon 逐字一致**，前缀推断获证实）。
- P7d dragToPid 层2：pid<1 或四坐标非有限 → `'dragToPid requires a positive pid and finite
  coordinates'`（[E] 尾段逐字；pid+坐标合并单消息，与 scrollToPid 分列式不同）。
- P7e clickElementAtPoint 层2：坐标非有限或 clickCount 出 1..3 → `'clickElementAtPoint
  requires finite coordinates and 1..3 clicks'`（[E] 演练双 addon 逐字一致）；先于
  CGPreflightScreenCaptureAccess 门（旧自建同参走 preflight 返回 ax_error 不抛 = 盘点
  差格）；clickCount 缺省=1 合法（[E] (1,2) 返回对象双侧一致）。

### P7 演练验证（/tmp/cua-gap-adjudication，2026-11-20）

`python3 batches/injection-fidelity.py` → `applied 33/33`；`python3 generate-mac-rebuilt.py`
→ `136 exports, 136 implemented`；`make ax_native_mac_rebuilt`（node-gyp configure 后）
→ SOLINK 成功，6 条既有告警、无新增。双 addon 探针（probe-gap.mjs，官方
ax_native.node vs 演练产物，全部安全样本=校验必抛路径/只读查询）：P7a-P7e 六样本
+ clickElementAtPoint(1,2) 形态 + C1 五样本（见 inventory-cleanup.md）**12/12 逐行
一致（diff 为空）**。

原 28 锚：

P0 include time.h；P6a PreparedMousePair+ClockUptimeNanos；P2d LowerTrim；P2c scrollAt
direction；P2a clicks 整数（×2）；P1a Utf16LengthOfUtf8；P1b typeTextGlobal 上限；
P1c typeTextToPid units；P1d Verified 门序+text_too_long；P3a kChars 修正；P3b kNames
enter；P4a MouseModifierFlags；P4b/P4c clickAtPoint/drag modifiers 消费；P5a 弃用
CgSetWindowLocationSym；P5b PostKeyEventToPid 窗口路径；P1e PostUnicodeTextToPid 分块
20+窗口路径；P5d/P5e BgInputSyms 签名/来源；P5f ZCode/SkyLight 等价函数；P5g
PostBackgroundMouseEvent 快路径；P2b scrollToPid 层2a+宽容；P6b-P6e 窗口系四函数
PreparedMousePair 化；P6f PostPreparedToPid。

## 演练验证（/tmp/inj-fidelity-rehearsal）

1. `python3 batches/injection-fidelity.py` → `applied 28/28 patches`。
2. `python3 generate-mac-rebuilt.py` → `generated src/ax_native_mac.mm: 136 exports,
   136 implemented, 0 validators, 0 placeholders`。
3. `clang++ -std=c++17 -shared -fPIC -O1 … -undefined dynamic_lookup … -framework
   AppKit/ApplicationServices/CoreGraphics/Security` → 编译通过，无警告，
   421880B .node。
4. 探针对照：本域 32 样本 + 跨域冒烟 10 样本（clickToWindow/dragToWindow/
   scrollToWindow(NP)、mouseDownToPid、moveToPid、elementAtPoint、cursorPoint、
   beginBgDetailed 含 missing_symbols=[]、typeTextToPid/pressKeyToPid 带 windowId）
   ——官方与演练自建形态全部一致（见上文各表）。

## Limitations（未验证项与原因）

1. **modifiers flags 值本体不可观测**：NP 无接收者、CGEventFlagBandit 官方无此串——
   位值按 [S] 反汇编立即数+SDK 头复刻，未做事件内容级观测。
2. **typeTextGlobal(é×600) 未测**：若官方 units 限制则不抛→真实键盘注入，禁区跳过；
   单位结论由 [S]（Utf16Value size 比较）+typeTextToPid NP 探针族（[E]）覆盖。
3. **scrollAt "UP" 未直接测**：会真实滚动注入；大小写宽容由 scrollToPid [E]+ScrollAt
   LowerTrim [S] 同族覆盖。
4. **SkyLightPostToWindowEq 的 a4/a5/a6 取零值**：官方值由 BackgroundInputWorker 内部
   状态机（clickState/事件序号）给出，本仓单事件投递取保守零值 [I]，待窗口域批次校准。
5. **ClockUptimeNanos 未接入消费点**：官方消费方 EnforceActiveState（SyntheticFocusSession，
   focus 域）未在本仓实现；助手已落地待 focus 域批次。
6. **SLPSPostEventRecordTo 维持仅上报**：focus record 结构布局未完整反汇编，接入需
   focus 域证据（签名面已修正）。
7. **missing 上报缺失分支未验证**：本机 SkyLight 全符号解析（双方 missing_symbols=[]
   一致），缺符号降级路径仅静态存在。
8. **elementAtPoint(0,0) 冒烟观察到 title 键差异**（官方无/自建有空串）：elements 域
   既有状态，非本批次改动引入，未处理。
9. **"return"/"escape" 的官方解析来源未定位**：KeycodeForKey map dump 无此二键但行为
   有效（[E]），实现保留双键；来源或为 ParseKeyChord 层归一，未深挖。
