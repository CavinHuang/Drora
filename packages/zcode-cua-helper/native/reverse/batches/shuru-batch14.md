# 批次 14 · 输入拆分域（施工5·shuru）——shuru-batch14.md（2026-11-22）

执行：输入拆分专员。任务=①focus-input 33 枚官方拆分形还原（包装内联→「解析后
值参 helper」）②λ-clone 点名 10 枚（输入族随重排+ghost 3 枚 odr-use 站）③λ-type-param
59 枚三态定谳④SyntheticFocus 族 4 枚裁定⑤5 条输入错误码串登记。
补丁：`batches/shuru-batch14.py`（66 ops literal 锚，`--check` 按序验锚+环境自检；
重复应用退出 3、已应用 `--check` 退出 0、锚破坏/环境不符退出 2——四态实演）。
- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer
  Use.app/Contents/Resources/ax_native.node`（3.19.1，1,088,928B，只读；反汇编存货
  /tmp/batch14-shuru/off-*.asm）
- 批前基线：repo 生成器 md5 `4142a42e…`（19,512 行）；沙箱全新构建 883,992B/
  136 导出（与 build-cua-helper-app.mjs 第八十三轮钉扎产物同尺寸）。
- 沙箱：/tmp/batch14-shuru/packages/…/reverse（主演练）+ /pristine（基线对照
  addon）+ /verify2（补丁脚本演练）+ /verify3（二次应用全管线）。
- 环境自检门实跑：`env -i /usr/bin/xcrun --sdk macosx --show-sdk-path`→
  Xcode 26.2 SDK ✓；ODR tag 健康=官方 106/我方 109（nqn210106 双侧 0）✓。
- 标注：[S]=官方二进制反汇编/字节直读；[E]=双 addon 探针实测；[I]=证据族推断。

## 一、收敛度量（nm t/T、滤 .cold/block_invoke、c++filt+长度前缀感知归一，
/tmp/gap-inv14/nmdiff.mjs+faces.mjs 口径，批前基线 408/178,536B 复现）

| 口径 | 批前 | 批后 | 变化 |
| --- | ---: | ---: | ---: |
| official-only 总量 | 408 / 178,536B | **344 / 144,440B** | **−64 枚 / −34,096B** |
| host-focus-input | 33 / 36,736B | 15 / 16,468B | −18 枚 / −20,268B |
| std-lambda-type-param | 61 / 11,428B | 26 / 2,476B | −35 枚 / −8,952B |
| lambda-clone | 24 / 12,244B | 14 / 7,456B | −10 枚（点名 10 枚全落） |
| std-type-missing | 41 / 5,152B | 40 / 5,060B | −1 枚（make_unique\<int&\>） |
| ours-extra | 294 / 118,036B | 293 / 107,648B | 计数 −1 / −10,388B |

会计闭合：64 = focus-input 18 + λ-type-param 35 + λ-clone 10 + std-type-missing 1。
ODR tag 面：我方 109→110（+1=落地 make_unique\<SyntheticFocusGuard,int&\> 的
nn200100 tag 随符号新增；官方 106 不变，nqn210106=0 维持——非环境漂移）。

## 二、focus-input 33 枚拆分对照表（任务①；官方逐站 [S]→本仓承载/登记）

### 2.1 落地 18 枚（零行为拆分/重排，逐枚官方反汇编站点）

| # | 官方符号@地址(B) | 官方逐站 [S] | 本仓承载（拆分方式） |
| --- | --- | --- | --- |
| 1 | KeycodeForKey(string const&,u16&)@0x49e04 (3,612B) | 84 项静态表查名出参键码（0x4a9e0 w2=#0x54=84；批次6 P3 全 dump 表体）；未命中返 false 不写出参 | ParseKeyToken 尾段表体迁出为独立函数；四修饰名同表（0x497c4 纯修饰 chord 终键路径同源） |
| 2 | ModifierFlag(string const&,u64&)@0x49be0 (380B) | command→0x100000(0x49d10)/shift→0x20000(0x49d48)/ctrl→0x40000(0x49d40)/alt→0x80000(0x49cd4)；未命中无 store 返 false（0x49d38） | ParseKeyToken 修饰四连 if 迁出；出参形对位 |
| 3 | ParseKeyChord(string const&)@0x48884 (892B) | '+' 分割（0x48920）→LowerTrim（0x489e0）→空跳过（0x48a00）→"none" 跳过（0x48a2c len4 逐字）→计数>8 整体空表（0x48a88 cmp #0x8→0x48a90）；空串空表（0x48b14） | 官方 1 参值返形新增（token vector）；旧 6 参组合形改为消费其结果（解析面逐值同——LowerTrim 小写化提前，别名词由消费端 ParseKeyToken 幂等归一） |
| 4 | PostKeyEventToPid(int,string const&,bool,u64,u32)@0x49d5c (168B) | KeycodeForKey（0x49d90，失败 0x49d94 返 false）→CGEventCreateKeyboardEvent(NULL,kc,down)（0x49d9c mov x0,#0）→无条件 SetFlags（0x49db0）→wid≠0 走 ZCodePostKeyboardEventToWindow 直返其果（0x49dc8，无回退）否则 PostToPid 返 1（0x49de0） | 新增官方键名 thin 形；接入点=PostKeyChordToPidUp 终键 up（官方消费点 0x498b4 对位；与 PostKeyChordOneToPid 逐值等价——归一化 token 表命中同键位） |
| 5 | ParseOptionalKeyboardWindowId(info,size_t,u32&)@0x4d930 (1,092B) | 出参形；v∈(0,4294969344.0] 门 | 值返形改薄壳，出参形为承载本体（调用面零改动） |
| 6 | QueueHoldKeyToPid(Env,int,string,double,string,bool,string,u32)@0x4bc28 (1,996B) | ParseKeyChord→时长门（0x4bc94-0x4bcc4 位级+30.0 上限 P19）→pid 门（0x4bd94）→AX 门（0x4be28）→cancelled（0x4bf10）→8 槽（0x4bf4c cmp #7）→ghost 会话（0x4bfd0）→$_0 ctor（0x4c074）→$_1 ctor（0x4c0ec）→InputWorker ctor deadline=now+2s（0x4c140，0x77359400ns）→napi_queue 失败 worker_error | 官方 8 参值参形：NAPI 包装留形参解析+外层门，队列门序+双闭包 worker 构造迁入（行为面=批次10 F5 [E] 锁定逐值不变；Execute=期限门→$_1 复查→$_0 调用同官方站序） |
| 7 | QueuePressKeyToPid(Env,int,string,string,bool,u32)@0x48264 (1,568B) | $_0=逐修饰键序列（0x49410，2,000B：前向 down acc 累进→终键 down→20ms pacing→终键 up 0x498b4→倒序 up 递减） | 官方 6 参值参形+$_0 std::function 闭包同步直调承载（[E] 批次3-7 NP/受控窗矩阵锁定；bundle/verified 形参位收下不启用） |
| 8 | QueueTypeTextToPid(Env,int,u16string,string,bool,u32)@0x44840 (3,316B) | u16 长度门 cmp #0x401（0x44884）；$_0 逐 code unit 序（0x46930，1,200B：位图 0x2000ac2000002400 命中走 KeycodeForChar 键码对，其余 u16 批 PostUnicodeTextToPid 0x46904） | 官方值参形（Utf16Value 取 u16 串）+闭包承载；长度门=text.size()（=官方 u16string size 口径）；u16→utf8 往返（JS 合法 Unicode 无损，[E] é/中/😀 历批同值） |
| 9 | InputHoldCancelledForSession(string const&)@0x4c3f4 (156B) | 锁→取消字节 0xe72（0x4c418）→空串 false（0x4c438）→注册表 session 命中（0x4c448） | 新增官方形；0xe72=官方关队列/全量取消共用字节→本仓 g_inputQueueClosed‖g_anySessionCancelDone 并集承载（两取消路径成对置标志+标条目，8022/8040 实证） |
| 10 | WaitForInputHold(double,string const&)@0x4d318 (1,012B) | deadline=now+d·1e9；谓词=InputHoldCancelledForSession 语义；出口再看取消→未取消 true；P19 d==0→立即出→true（0x4d658-0x4d6d4） | 新增官方形；worker wait 段迁出（cv wait_until 谓词形承载官方 1ms 轮询=时序等价面；触发集与旧 id 位逐路等价——cancelPending/cancelSession 两路径覆盖） |
| 11 | ReadAxFocusedApplicationPid()@0x42df4 (184B，双层匿名 ns) | CreateSystemWide→null→-1（0x42e90）→CopyAttributeValue→type 门（0x42e38-0x48）→GetPid 失败→-1（csinv 0x42e64）；双 CFRelease | 双层匿名 ns 官方形新增；PerformAction press 诊断双读站接入（值面同：pid 或 -1） |
| 12+13 | ResolveMouseButton(string const&,CGEventType&×3,CGMouseButton&)@0x4e1d4+0x5c304 (352B×2) | left→(1,2,6,0)（0x4e2b8）/right→(3,4,7,1)（0x4e27c）/middle→(25,26,27,2)（len6 0x4e2e4）；未知名无 store 返 false（0x4e304） | Drag 内联三路映射迁出为官方出参形；第二副本=官方多 TU 同形发射（本仓单 TU 单副本，canon 归一双落） |
| 14 | CopyAppFocusedElement(__AXUIElement const*)@0x316d8 (116B) | null 门→CopyAttributeValue("AXFocusedElement"@0xb5898)→type 门（0x31718-0x30 异型 release+null）→返元素 | ElementAtPoint 预热块拆形承载（kAXFocusedUIElementAttribute 常量即同串；读+释放副作用面不变） |
| 15 | HoldKeyChordGlobal(string const&,double,string const&)@0x50d60 (1,596B) | ParseKeyChord→前向 down acc→终键 down→保持 durationMs→终键 up 全量→倒序 up 递减；down 失败尽力释放（0x4995c 段） | 同步全局 hold 序列体自 HoldKeyGlobal 内联迁出（严格官方 3 参签名；wrapper 解析先行+本体内二次解析均纯函数同果） |
| 16 | PerformGlobalDrag(4×double,string const&,CGEventType×3,CGMouseButton,u64,bool,bool,int,u32)@0x4e59c (2,128B) | moved(5)@from（0x4e648）→sleep 50.000832ms→down@from→i=1..10 dragged 插值（每步 18.044032ms）→up@to→尾随 moved@to；ghost/pip 双 bool=域所有物开关（0x4e688/0x4ead4） | Drag 编舞体（批次7 逐指令复刻）迁出为官方 14 参形；ghost/pip/pid/wid 形参收下不消费（跨域所有物不补写——批次7 限制③维持，[S] 注释留档） |
| 17 | PostChordHalfGlobal(string const&,bool)@0x51d50 (1,240B) | 键串半序列形（内部 ParseKeyChord→逐 token half 注入；KeyDown/KeyUpGlobal 消费） | 新增 2 参官方形薄壳→既有 3 参 token 流核心；KeyDown/KeyUpGlobal 调用站切换（双解析纯函数同果） |
| 18 | SkyLight()@0x5271c (104B) | cxa_guard 静态初始化访问器（guard+$_0cl 装载 lambda 0x53590 调用） | BgInputSyms() 访问器改名 SkyLight()（返回类型不入 mangling；装载 lambda 保持内联=λ 域登记维持） |
| 19 | ResolvedBoolPromise(Env,bool)@0x862e8 (384B) | __ZL 文件级 static（`__ZL19…` 前缀，非匿名 ns） | 定义+声明移出匿名 ns 至文件级（close/reopen 包裹）+used（单站内联防御） |

（注：#12/#13 同名双副本计 2 枚条目、1 个符号——18 枚净收敛=19 条目−1 重复。）

### 2.2 登记 15 枚（不可对齐如实登记，逐枚 [S] 依据）

| 官方符号@地址(B) | 裁定 | 依据 |
| --- | --- | --- |
| SyntheticFocusGuard ctor(int,PressFocusDiagnostics*)@0x3edf4 (820) | **类型形态差登记** | 官方 ctor 含 observer 注册+dispatch_after 350ms 还原+block_invoke_1/2（本仓 5i-1 逐指令同体已复刻、类名已随任务④去前缀）；签名对齐需 ctor 体直接写 diag 聚合（本仓成员改经 PressFocusDiagnostics 已落地——ctor 符号位=构造序列内联消除，make_unique\<int&\> 已外联承载；ctor 本体符号单 TU 内联天花板，muban §四机制族） |
| ResolvedBoolPromise 第二副本@0x41328 (384) | **多 TU 形态登记维持** | 官方双副本（0x862e8+0x41328）=两 TU 各一份 linkonce 归一失败面；xuming §六.6 C1 登记；本仓 __ZL 单副本已落地（#19） |
| PostUnicodeTextToPid(int,u16string const&,u32)@0x474e4 (628) | **形态差登记** | 官方=wid≠0 门槛（0x47514 cbz w2→返 false）+≤20 单位分块+双事件(键码 0)+ZCodePost 单路径；本仓载体=(pid,utf8,down,wid) 半段形（[E] 批次6 typeText 矩阵锁定）；转换=typeText 投递行为面重排，不硬改 |
| WaitForCursorNear@0x4edec (216) | **不追维持** | 批次10 A1 裁定：两调用点返回值均被丢弃（0x20a30/0x4ebe4 后随 mov #1）——纯拖尾等待不改返回值/事件序 |
| SyntheticFocusSession dtor@0x52500 (56) | **类型依赖登记** | +0x27 string 长/短位→+0x10 delete[]（官方 SyntheticFocusSession 类型首字段族）；本仓 BackgroundInputSessionState 承载会话面（5i-2 栈布局对齐），类型不重建不造假空类 |
| LegacyBackgroundInputRejected(info)@0x53694 (168) | **c2-deep 登记维持** | napi_get_boolean(false)+Error::New+Throw 的同步拒绝面；本仓 legacy 面承载于 QueueBackgroundInput 族（c2 深路径 [I] 全门序未复算维持） |
| ParseWindowTarget(info,size_t,WindowTarget&)@0x5373c (1,556) | **c2-deep 登记维持** | begin 族目标解析（invalid_target/async_required 面=批次10 F3 [E] 已对齐）；拆形需 begin 族函数整体重排=c2 深水域 |
| QueueBackgroundInput(info,op)@0x55ad4 (4,956) | **c2-deep 登记维持** | op3-8 投递验证深路径（event_source_unavailable 等五串宿主）；[I] 无安全观测面（批次10 §四.6） |
| BackgroundInputRequest dtor@0x57274 (160) | **c2-deep 登记维持** | 请求聚合类型（本仓 DroraBgInputOp 枚举面承载）；随 QueueBackgroundInput 族 |
| BeginFocusLockedDetailed@0x5a290 (1,992) | **焦点深路径登记** | 5i-3 批已逐门复刻门序（session_busy→…→focus_record_failed [E] 对齐），承载于 begin 核心内联；SyntheticFocusSession 类型依赖 |
| EndFocusLocked@0x5aa58 (1,164) | 同上 | 5i 批承载；SLPSPostEventRecordTo 握手面（本仓 DroraPostFocusRecord 族） |
| EnforceActiveState@0x5b004 (3,408) | 同上 | 本仓 DroraEnforceActiveState(BackgroundInputSessionState&)（签名差=SyntheticFocusSession const& 依赖） |
| PostFocusRecordStatus@0x5bd54 (296)/PostFocusRecord@0x5be7c (276) | 同上 | 本仓 DroraPostFocusRecord 族承载（5i-5） |
| SkyLightPostToWindow@0x5caf0 (388) | 同上 | SL 窗口投递面（本仓 ZCodePostKeyboardEventToWindowImpl/BgInputSyms 消费）——5i 域 |

## 三、λ-clone 点名 10 枚归属表（任务②；4,788B 全落地）

| # | 官方条目(B) | 落地机制 |
| --- | --- | --- |
| 1 | QueueTypeTextToPid $_0::~$_0 144 | QueueTypeTextToPid 闭包值捕 u16string/vector（非平凡析构随 std::function 装配发射） |
| 2 | QueuePressKeyToPid $_0::~$_0 88 | 同上（string 捕获） |
| 3+4 | QueueHoldKeyToPid $_0::~$_0 112+拷贝构造 288 | 双闭包（$_0 值捕 modTokens/finalKey、$_1 值捕 session）经 worker std::function 成员装配 |
| 5+6 | TryRunSynchronousInputSequence\<Drag $_0\> 316 + \<HoldKeyGlobal $_0\> 260 | 官方模板复刻：try_lock 0xe72 取消字节门（0x4e494/0x4e4a4 站序）+右值闭包直传（模板参推导 λ 本体——IRK 引用包装形态差实验规避）；Drag/HoldKeyGlobal 双实例化 |
| 7 | HoldKeyGlobalAsync $_0::~$_0 88 | HoldKeyGlobalAsyncWorker 闭包化（down/wait/up 体迁入 $_0，值捕 token 流） |
| 8 | GhostState $_0::operator()(GhostGroup&,Object) 872 | **used 成员指针表取 operator() 地址 odr-use**（`&decltype(emit)::operator()`+循环调用站；序列化 15 键体自 GhostGroupObj 迁入，[E] 键序/值面不变） |
| 9 | GhostPaletteSelftest $_0::operator()(Rgba8) 528 | 同法；ghost_motion::Rgba8 类型重建（[I] 布局——mangling 不含尺寸；逐色序列化闭包真消费） |
| 10 | GhostMotionSelftest $_0::operator()(double,char const*) 2,092 | 同法；逐度量发射闭包（emitMetric；官方体=运动采样计算，本仓 c4-assets 固定采样面承载——值面 [E] 锁定） |

**机制实证（本批实验记录）**：①const 函数指针表+调用→-O3 常量折叠去虚化、λ 体
内联不发射；②volatile 指针表（阻断折叠）→发射 `$_0::__invoke` thunk、operator()
被 thunk 吸收（nm `…EN3$_08__invokeE…` 实证）；③**used 成员指针表
`&decltype(λ)::operator()`**→`…ENK3$_0clE…` 精确官方 mangled 名发射（三站实测，
GhostState/Palette/Motion 三枚全中）。muban §一.5「取地址表」机制的 λ 特化变体。

## 四、λ-type-param 61 枚逐枚三态定谳（任务③；余额=61−2 kuaizhao=59）

| 宿主族 | 枚数(B) | 定谳 | 依据 |
| --- | --- | --- | --- |
| QueueHoldKeyToPid $_0 族（__func×5+operator() 1,960B 等 8 枚）+$_1 族（×8） | 16/3,436 | **收敛目标·已落地 14** | 双闭包经 worker std::function 装配（§三#3/4）；余 2=ctor\<$_0\>/ctor\<$_1\> 模板实例——构造站单点内联吸收（__func 机制已外联、直接 ctor 模板未发射；muban §四.1 λ 实例化天花板族，登记） |
| QueuePressKeyToPid $_0 族 | 7/2,772 | **收敛目标·已落地 7** | 官方值参形+闭包（§三#2） |
| QueueTypeTextToPid $_0 族 | 7/2,240 | **收敛目标·已落地 7** | 同上（§三#1） |
| HoldKeyGlobalAsync $_0 族 | 7/824 | **收敛目标·已落地 7** | worker 闭包化（§三#7） |
| DragAsync $_0 族 | 8/712 | **未开域宿主·登记豁免移交** | 官方 DragAsync=$_0 闭包经 InputWorker 真投递；本仓 dragAsync=校验桩（[E] 批次4-7 锁定：valid→promise true 零投递）——闭包构造需真投递 worker 面开工（行为面），不造假闭包 |
| OpenApplicationInBackgroundAsync $_17 族+NonBlockingCall\<BackgroundApplicationOpenResult\> 族 | 14/1,004 | **未开域宿主·登记豁免移交** | 应用后台激活域未开（ThreadSafeFunction::NonBlockingCall 闭包管道）；xuming/lambda 批登记延续 |
| ActivateAppFrameSurface any_of\<$_0/$_1\> | 2/440 | **kuaizhao 域（任务书明让渡）** | AxSurfaceSnapshotData 消费沿 |

小计：已落地 35；登记 24（ctor×2 内联天花板+DragAsync 8+OpenApp 14）；kuaizhao 2。
余额 61−35=26 枚与 faces.mjs 重测一致。

## 五、SyntheticFocus 族 4 枚裁定表（任务④）

| 条目@地址(B) | 裁定 | 依据/动作 |
| --- | --- | --- |
| make_unique\<SyntheticFocusGuard,int&\>(int&)@0x3e4d8 (88) | **已落地** | 类名去 Drora 前缀（nmdiff 消歧条目双名归一）+ctor 官方签名 (int,PressFocusDiagnostics*=nullptr)；ClickElementAtPoint 守卫站（官方 0x3e4d8 消费面对位）改 `make_unique<SyntheticFocusGuard,int&>(pid)` |
| make_unique\<SyntheticFocusGuard,int,PFD*\>(int&&,PFD*&&)@0x42f34 (92) | **登记（内联天花板）** | PerformAction 站以同形 prvalue 调用承载（推导形一致 (int&&,PFD*&&)）；单 TU -O3 内联消除；std 名字空间显式实例化在本工具链诊断 "does not refer to a function template" 不可达（本批实验记录） |
| unordered_map\<int,SyntheticFocusLedger\>::~unordered_map@0x52538 (72) | **登记豁免移交全局豁免账** | Ledger 账本写入站=EndFocusLocked 族深路径（5i 登记域）——建空 map 无真实使用=注水，不硬建 |
| __hash_table\<…SyntheticFocusLedger…\>::erase@0x5bf90 (308) | 同上 | 同族（账本 erase 站随 end 路径） |

PressFocusDiagnostics 聚合类型已按官方双层匿名 ns 形态重建（diag+0x1 engaged/
+0x18 status 面注释留档）；不涉 prepareSynthetic 裁禁族（合成注入握手路径不动）。

## 六、5 条输入错误码串登记（任务⑤；official=1/ours=0，strings 实测）

| 串 | 官方宿主 | 登记 |
| --- | --- | --- |
| begin_rejected / event_source_unavailable / event_allocation_failed / post_dispatch_invariant_changed | BackgroundInputWorker::Execute op3-8 投递验证深路径（0x58654+） | c2-deep 登记（批次10 §一"不追登记 [I] 深路径"维持：需活动 begin 会话+真投递后核对，无安全观测面；本批 §二.2 QueueBackgroundInput 随族） |
| action_failed | EndFocusLocked(detailed=0) 尾链（0x59388/0x59620 op3-6 worker 尾+点击白名单 0x59968） | lambda-batch13 §2.3 移交输入域登记：落位需改输入域已 [E] 验证的 RunClick/RunMove/RunScroll/RunDrag 行为面（EndFocus 尾门序复算）——后续实现批水域，不硬塞死串 |

## 七、与他域边界

- 生成器尾部模板块/显式实例化：muban 域（本批 std::__1 新增实例随闭包机制自然
  发射，未动 muban 块）；`__ZL` ResolvedBoolPromise 第二副本多 TU 形态=muban 域口径。
- worker 类族（InputWorker 六符号等 host-worker 22 枚）：a1 二对一登记维持
  （本批 HoldKeyToPidWorker/HoldKeyGlobalAsyncWorker 闭包化不改类名面）。
- AxSurfaceSnapshotData 消费沿（ActivateAppFrameSurface/any_of）：kuaizhao。
- 快照数据类族（host-snapshot 20 枚）：C2 风格深水域维持（xuming §六.2）。
- C-ABI 46 枚：B1 host-model 分歧维持。
- 串尾 ~46 条口径中本批零新增（新增注释/字面量均非 cstring 面差来源——重测
  strdiff 未变化，λ 域 cstring 差集不变）。
- build-cua-helper-app.mjs 第八十三轮 sha 钉扎未动（产物 916,600B 为沙箱构建，
  整合员统一升轮时重钉）。

## 八、演练与验证（全部本会话实跑）

| # | 检查 | 命令/位置 | 结果 |
| --- | --- | --- | --- |
| V1 | 环境自检门 | `env -i /usr/bin/xcrun --sdk macosx --show-sdk-path`；nm tag 计数 | Xcode 26.2 SDK ✓；官方 106/我方 109（nqn210106=0）✓ |
| V2 | 沙箱基线 | cp repo 生成器→generate→configure→make | 136 exports/0 error/883,992B（=钉扎产物尺寸）；nmdiff 408/178,536B 复现台账基线 ✓ |
| V3 | 全量重排构建 | 66 处编辑→generate→make | 136 exports/136 implemented/0 placeholders；0 error；警告 18=基线同数（pristine 对照 18，全量同集零新增） |
| V4 | nm 收敛 | nmdiff.mjs+faces.mjs（/tmp/gap-inv14） | 408→344 枚/178,536→144,440B（§一表；逐桶会计闭合 64=18+35+10+1） |
| V5 | 导出面 | node require 双 addon | 键集 136=136 |
| V6 | 探针矩阵 | probe-input14.mjs（off×2+reb×2+pristine×1，独立进程，42 键：hold 族 plain/verified 门序/press/type 全局族/drag 校验面/ghost 自测/AX 读失败面） | 双侧自稳定 0 自差；**净新增差异 0**；且修复基线既有分歧 1 项——holdKeyToPid(NP,"CMD+NONE") 官方 true/基线 false/补丁 true（§2.1#3 LowerTrim 小写化 none 跳过收敛）；ghostState 差=官方侧环境态（displayGeneration 17/默认组在位——pristine 同差同值，非本批引入；官方组节点 15 键与本仓发射器逐键同构） |
| V7 | 补丁脚本 | shuru-batch14.py | repo `--check` 66/66 exit 0；fresh 应用→与主演练生成器 cmp 逐字节一致；重复应用 exit 3；已应用 `--check` exit 0；锚破坏演练（mutate PostChordHalfGlobal 调用站）exit 2 ✓ |
| V8 | 二次应用全管线 | /verify3（fresh copy） | 应用→generate --verify「LF 规范化后逐字节一致（1,125,704B）」→.mm 与主演练 cmp 逐字节一致→构建 0 error→nm 排序 diff 0 行（符号面与主演练产物全同） |
| V9 | verify3 行为复验 | probe-input14.mjs | 与主演练 42 键 0 差 |
| V10 | 安全面 | — | 全程未真实注入（NP=999999999 死 pid/垃圾参/校验路径/begin 失败路径；探针仅值面/形状面读取）；未触碰剪贴板；未真实画窗/截屏（ghost 自测=纯计算面）；repo 生成器未直接改写（仅 --check 验锚；主会话验收后自行应用） |

## 九、限制（如实）

1. λ-type-param ctor\<$_0\>/ctor\<$_1\>（QueueHoldKeyToPid 2 枚）：std::function
   构造模板在单 TU -O3 下被构造站吸收（__func 族已外联）；多 TU 形态天花板
   （muban §四.1 族），登记。
2. DragAsync $_0 族 8 枚：本仓 dragAsync 校验桩（真投递面未开）；落地需开
   InputWorker 真投递 worker——行为面水域，移交后续实现批。
3. make_unique 双参实例（92B）：显式实例化工具链不可达（诊断留档 §五）。
4. WaitForInputHold 以 cv 谓词形承载官方 1ms 轮询（时序等价面，亚毫秒差不入
   契约）；Execute $_1 复查站为官方结构新增的前置取消检查（JS 可观测面不变，
   注入流方向更贴官方——取消竞态窗口内官方零投递）。
5. holdKeyToPid(NP,"CMD+NONE") 基线分歧修复=本批唯一行为面变更（向官方收敛，
   [S]+[E] 双证）；其余 42 键探针面零行为变化。
6. 演练目录 /tmp/batch14-shuru/（独占；含 off-*.asm 反汇编存货、GEN-PRISTINE/
   GEN-PATCHED 对照、ops 推导中间物、probe 输出×6）；repo 内本批仅写交付物两件。
