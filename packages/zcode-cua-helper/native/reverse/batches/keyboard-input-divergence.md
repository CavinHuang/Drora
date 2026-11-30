# 键盘布局与输入微分歧对照清单（keyboard-input-divergence，2026-11-21 批次 6）

官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（3.18.2 发行物，
sha256 a468e3b1…c27cb5，本批唯一官方基线）；自建=生成器 11949 行基线产物
`build/Release/ax_native_mac_rebuilt.node`（744KB）→ 批次后演练 762KB。
取证工具：`nm -p`、`otool -tV` 全量反汇编（`/tmp/cua-kb/official-full.asm`，151131 指令）、
python3 跳转表/位图/键表解码、node 双 addon 行为探针（NP=999999999 死 pid，事件无接收者；
clickElementAtPoint 对照仅用无 Press 动作坐标）。
标注纪律：[S]=反汇编/字节逐字；[E]=官方 addon 实测；[I]=按证据族推断。
产出=`batches/keyboard-input-divergence.py`（18 锚补丁，本批未对真生成器执行——
`/tmp/cua-kb-drill/reverse` 全链演练：补丁→生成→node-gyp 编译→探针对照→--verify 全绿）。

## ① KeyboardLayoutKeymap() 布局感知键位缓存（新发现 A）

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| 函数形态 | 无独立符号（内联于 QueueTypeTextToPid@0x44840）；函数名由 nm `__ZZN12_GLOBAL__N_120KeyboardLayoutKeymapEvE10cacheMutex`@0xbbb08 证实；返回 `shared_ptr<const unordered_map<u16,pair<u16,bool>>>`（缓存 0xbbfa0/控制块 0xbbfa8，0x44f04-0x44f34 旧块 `__release_weak` 交接） | P1 以 mutex+值缓存等价承载（shared_ptr 交换语义 JS 不可观测，注释登记） |
| SourceID 缓存键 | currentId=TISCopyCurrentKeyboardLayoutInputSource→kTISPropertyInputSourceID→CFStringGetCString→std::string（0x44900-0x44b4c）；lock 后 memcmp 比对 0xbbfe0 缓存串（0x44b70-0x44bd0），命中快路径返回 | P1 同构 |
| 构建 | autoreleasepool：TISCopyCurrentKeyboardLayoutInputSource→TISGetInputSourceProperty(**kTISPropertyUnicodeKeyLayoutData**)→CFDataGetBytePtr（0x44bec-0x44c18）；keycode 0..0x7f（0x44c40 cmp #0x7f）双轮 {modifier=0, shiftKeyMask=0x200}：`UCKeyTranslate(layout, keycode, kUCKeyActionDisplay=3, modifier, LMGetKbdType(), 0, &deadState, max=4, &produced, buf)`（0x44c98-0x44cc4 逐寄存器） | P1 同构（UCKeyboardLayout cast） |
| 填表规则 | err!=0/produced==0 跳过（0x44cc8/0x44cd0）；ch=buf[0] 已在表不覆盖（内联 find 0x44cdc-0x44e60；keycode 升序=小键码优先、base 轮优先）；emplace(ch,(keycode,shift))；source/layout 缺→空表仍缓存并更新 SourceID（0x44e64-0x44f6c） | P1 |
| 符号面 | U `_TISCopyCurrentKeyboardLayoutInputSource`/`_TISGetInputSourceProperty`/`_UCKeyTranslate`/`_kTISPropertyInputSourceID`/`_kTISPropertyUnicodeKeyLayoutData`/`_LMGetKbdType` | [E] 演练 nm 全部就位（旧自建零引用） |

## KeycodeForChar 新签名与 ASCII fallback（①续）

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| 签名 | `KeycodeForChar(u16, u16&, bool&, const unordered_map<u16,pair<u16,bool>>&)`@0x46d54（旧自建为 char 版硬编码 map） | P2 新签名+map 优先 |
| 查询序 | map find 命中→keycode=[node+0x12]、needShift=[node+0x14]（0x46e90）；miss→ASCII 跳转表 fallback（0x46e44 `sub #0x9/cmp #0x75`→ch∈[0x9,0x7e]，表 0xa4eae 0x76 项 python 全解码） | P2 |
| fallback 表 | `\t`→48、`\n`/`\r`→36、`' '`→49、`` ` ``→50、a-z/0-9/基础标点=旧 kChars 值（批次 5 修正表吻合）、A-Z→+0x20 递归（0x46e68，**递归返回值写回 needShift** 0x46e7c strb w0）、shift 标点族（!→18 "→39 #→20 $→21 %→23 &→26 (→25 )→29 *→28 +→24 :→41 <→43 >→47 ?→44 @→19 ^→22 _→27 {→33 \|→42 }→30 ~→50）needShift=1（共享尾 0x474c8 strb #1）；控制字符 0x0b/0x0c/0x0e-0x1f false | P2 switch 全表（旧自建缺 shift 标点族 22 键与 `\t`/`\n`/`\r`/`' '`/`` ` ``） |
| 消费面 | typeText lambda@0x46930（见⑥） | P8 |

## ② CGEventCreateScrollWheelEvent2 与 raw-napi 面（新发现 C）

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| API 选择 | 3 调用点 0x1bba8（scrollAt 面：CGEventPost）/0x1ebd0（scrollToPid 面：PostToPid+ghost）/0x59494（focus-locked 面：SourceCreate(1)+SetLocation）统一 `CGEventCreateScrollWheelEvent2(src, kCGScrollEventUnitPixel, 2, v, h, 0)` 六参（w1=0=Pixel、w2=2 轴、w5=0=wheel3）；SDK 声明 `CGEventCreateScrollWheelEvent2(source, units, wheelCount, wheel1, wheel2, wheel3)`（非 variadic，10.13+） | P5 四处调用点（scrollAt/scrollToPid/scrollToWindow/scrollToWindowAsync）旧 variadic `CGEventCreateScrollWheelEvent` 全部替换 |
| 符号面 | U `_CGEventCreateScrollWheelEvent2`（无旧版引用） | [E] 演练 nm 仅 Event2（旧符号消失） |
| raw-napi 数组面 | 官方 `napi_create_array`（空数组）8 调用点：ListApplications@0x6f98/ScreenCaptureProbeWindows@0x87d0/ListWindows@0x9e0c/Displays 段 0x19950/0x19b3c/BuildElement@0x3dbc8/0x54958/GhostMotionSelftest@0x6b4f8；自建仅 `napi_create_array_with_length` | **登记不实现**（JS 数组长度语义等价，N-API 调用面差异不可观测；属 elements/displays/ghost 域文件） |
| TSFN 面 | 官方 TSFN 唯一族=OpenApplicationInBackgroundAsync（`ThreadSafeFunction::NonBlockingCall<BackgroundApplicationOpenResult>`，符号 0x41770-0x41d20）；自建已有 `_napi_create_threadsafe_function` 引用（批次 5 A9 覆载） | 无需改（已对齐，登记） |

## ③ T 级导出 2 个（SetCpsActivationDisabled / ZCodePostKeyboardEventToWindow）

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| SetCpsActivationDisabled@0x52784 | nm **T** 符号 `__Z24SetCpsActivationDisabledRKN4Napi12CallbackInfoE`；napi_typeof 门：非 boolean 参数→throw `Napi::Error`（0x527c0-0x527d0）后返回 false 值；boolean→napi_get_value_bool→stlrb 0xbc1a0（批次 5i-3 Enforce 门已消费）→true。[E] true/1/()/”x” 四组行为探针双侧一致 | P6b：ns 外 T 级同名薄包装+`c_ident` 例外映射（JS 导出名 setCpsActivationDisabled 不变） |
| ZCodePostKeyboardEventToWindow@0x525f8 | nm **T** 符号 `__Z30ZCodePostKeyboardEventToWindowP9__CGEventij`；e 空/pid<1/windowId=0→false（0x52610-0x52624）；SkyLight 表（guard 0xbc1b0：dlopen SkyLight+ApplicationServices，dlsym `SLEventPostToPid`/`SLEventSetIntegerValueField`/`CGEventSetWindowLocation`/`SLPSPostEventRecordTo`/`GetProcessForPID`，0x53590 lambda）；SetIntegerValueField 四连（field **0x28**←pid、**0x33/0x5b/0x5c**←windowId）→SLEventPostToPid(pid,e)→true；被 QueuePressKeyToPid lambda 5 个 bl 点消费 | P6a：ns 内实现改名 `…Impl`（语义不变，批次 4 已逐指令还原）+ns 外同名真符号；前置声明/2 调用点同步 |
| 符号面验证 | — | [E] 演练 nm：`T __Z24SetCpsActivationDisabled…`/`T __Z30ZCodePostKeyboardEventToWindow…` 与官方逐字一致（旧自建为匿名 ns t 符号 `Mac_setCpsActivationDisabled`/`ZCodePostKeyboardEventToWindowEq`） |

## ④ ClickElementAtPoint 第二守卫构造点 0xeba0

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| 构造点 | 0xeb9c-0xeba0：clicks≥1 → `make_unique<SyntheticFocusGuard>(int&)`（0x3e4d8 实例化；0x42f34 为 (int,PressFocusDiagnostics*) 双参实例化）；守卫类/ctor/还原函数批次 5i-1 已逐指令复刻（第一消费点 PerformAction@0x134f8 已接入，本点为登记遗留） | P7：`DroraSyntheticFocusGuard guard(pid,…)` 接入 clickElementAtPoint（AxHitTest 加可选元素出参） |
| Press 循环 | 0xebd8-0xebf4：`AXUIElementPerformAction(el, @"Press")` × clicks 次（fcvtzs d10→计数、subs 递减循环），任一非 kAXErrorSuccess 即整体失败（0xec00 w22=0）；0xec08 释放守卫→PublishGhostClickForTarget | P7 循环同构 |
| 对象形态 | [E] 2026-11-21 双 addon：`(400,300)`（命中可 Press 元素）官方 `{ok:true,method:"ax_press",pid:1184}`——**该对照点立即停用**（真实 AXPress 属注入，后续对照只用无 Press 动作坐标）；`(1,2)`/`(760,16)`/越界点双侧 `no_element` 一致 | P7 method 成功值 "ax_press"（[E]），失败 "ax_error"（2026-11-20 [E] 形态维持） |

## ⑤ 'return'/'escape' 解析来源补证（批次 4 遗留闭合）

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| LowerTrim 真身 | **LowerTrim@0x48c58 = lower+trim+别名归一化**（逐指令 0x48e04-0x48f44）：`cmd`/`⌘`(E2 8C 98)→`command`（0x49070）、`return`→`enter`（0x490ac）、`escape`→`esc`（0x490e0）、`option`→`alt`（0x48ff4）、`control`→`"ctrl"`（0x48f48 literal）。批次 4 遗留疑问（'return'/'escape' 不在 KeycodeForKey map 但 [E] 有效）闭合：归一化后以 enter(36)/esc(53) 命中 | P3 归一化段 |
| KeycodeForKey 84 项表 | 静态 initializer_list（0x4a9e0 `mov w2,#0x54`=84；0x49eb0-0x4a9cc 逐对反汇编全 dump，'a'=0 经 str wzr、backspace/delete 同 w22=0x33=51）；**无 return/escape**；含单字符 47 项+enter/tab/space/`/backspace/delete/esc/**command=55/shift=56/alt=58/ctrl=59**（纯修饰 chord 路径 0x497c4 也查本表）+f1-f16 全 16 键+help/home/pageup/forwarddelete/end/pagedown/left/right/down/up | P3 kNames 重写为 84 项官方表（删 return/escape 双形式；批次 5 修正值全部吻合） |
| 大写无 shift 位 | KeycodeForKey 无 shift 出参："A"→lower→"a"→0 注入裸键位（[E] "A"→true；旧自建单字符分支带 shift 位=注入保真度分歧，NP 不可观测） | P3 删单字符 fallback 分支 |
| "none" 特判 | ParseKeyChord@0x48884（返回 token vector，组合在调用方 lambda 0x49410）："none" token 跳过不入列（0x48a3c w10=0x656e6f6e）；token 总数>8 整体 false（0x48a88 `cmp x9,#0x8`）。[E] `cmd+none`/`a+none`→true、`cmd×8+a`/`cmd×9`→false、`none` 单独→false | P4/P4b（旧自建三处分歧，2026-11-21 探针 DIFF 收敛） |

## ⑥ typeTextToPid 混合注入路径

| 证据 | 官方行为 | 补丁 |
| --- | --- | --- |
| 逐单元分类 | QueueTypeTextToPid lambda@0x46930 逐 UTF-16 code unit：`'0'-'9'`（0x46948-0x46954 快径）与位图 `0x2000ac2000002400` 命中字符（0x46960/0x46978 `1<<ch & mask`；位集 python 复算=**{\n,\r,%,*,+,-,/=}** 8 字符）走 KeycodeForChar(ch,kc,shift,KeyboardLayoutKeymap()) 键码 down/up 对（0x46984-0x46b74）；其余（含大小写字母/空格/tab/所有非 ASCII/未命中字符）累积 u16 批（0x46904 push_back） | P8（旧自建全 unicode 批；NP 探针不可区分——[E] ascii32-7e/标点/控制字符/é中😀 各批双侧全 true） |
| flush 时机 | 键码字符出现时批非空先行 flush（0x469b0-0x469c0）→PostUnicodeTextToPid；尾部剩余 flush | P8 |

## 行为对照总账（2026-11-21，官方 a468e3b1 vs 演练补丁版）

- probe-kb.cjs 49 组（pressKey 41 chord+typeText 4+cps 4+scroll 3 形态）：**49 SAME / 0 DIFF**
  （补丁前 4 DIFF：cmd+none、a+none、9-token×2）
- 扩展探针 17 组（归一化键/ascii/é中😀/cps/scroll/clickEl 4 安全点）：**17 SAME / 0 DIFF**
- 符号面：T 导出 2 个、U 引用族（Event2/TIS/UCKeyTranslate/LMGetKbdType/kTISProperty×2）双侧一致；
  `KeycodeForChar(u16,…)` t 符号签名与官方逐字一致
- `--verify` 门：演练目录生成物 668159 字节逐字节一致

## 限制与登记（未实现/未验证项）

1. **typeText 键码对注入保真度**未真机验证（键码路径仅在布局/fallback 查询层对齐；真实 pid 注入属
   安全边界外，NP 探针全 true 不可区分）。
2. **KeyboardLayoutKeymap 非 US 布局行为**未验证（本机当前布局下构建结果双侧一致；Dvorak/输入法
   切换后的 map 内容差需真机布局切换，未执行）。
3. **官方空数组 napi_create_array 8 调用点**登记不实现（elements/displays/ghost 域文件，JS 语义等价）。
4. **clickElementAtPoint 成功路径其余字段**（官方 0xec28 后 AXUIElementGetWindow→窗口解析段）
   未完整取证——(400,300) 点已停用（真实 AXPress），无安全观测面；ok/method/pid 三键已 [E] 对齐。
5. **官方 ParseKeyChord 返回 vector+组合在 lambda** 的源码结构差保留（自建单函数组合，行为面
   65+49 组对照一致；纯修饰 chord 官方逐修饰键发 keyDown 事件（0x4963c 路径），自建以 flags 位
   承载——NP 不可观测，登记结构差）。
6. 补丁未对真生成器执行（批次纪律）；`/tmp/cua-kb-drill` 演练目录含全链产物。
