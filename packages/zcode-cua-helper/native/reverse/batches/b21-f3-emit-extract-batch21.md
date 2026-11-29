# b21-f3-emit-extract-batch21.md——merged 形态发射域批次 21（A3+A'1+B8+C13=25 枚，2026-11-23）

任务面：施工3·F3 merged 形态发射域。账簿（`batches/exemption-ledger.tsv`，140 枚在册）
merged 桶 29 行中 **25 枚逐枚改源发射**——used/匿名 ns 复合/签名改形/宿主逻辑提取四机制；
**4 枚零名载体项留桶**（源内零现名，行为面重建域，本批不预支，§五）。施工域=沙箱
`/tmp/batch21-f3/`（repo 生成器/产物本会话零写——交付物仅本批两文件；repo 现场
`batches/b21-f3-emit-extract-batch21.py generate-mac-rebuilt.py --check`=0 实测）。

## 一、任务书口径与本批落位

- 基座=第九十轮终态（shouwei20 单路由合入后）：canon v2.1 official-only **140**/
  ours-extra **288**、TSV=140 行、产物 sha `6c09058e…`（施工域勿动，整合员升九十一轮）。
- canon 冻结件按 F1 口径取用：`nmdiff19.mjs`（**9,539B，sha `ab735dcc…7701`**——与
  batch20-sdkpin 钉扎件逐字节同，本会话 shasum 实测）；冻结基线 `missing-base.txt`
  （43,340B）/`extra-base.txt`（79,054B）取自 `/tmp/batch21-f1/`（F1 会话件），本会话
  沙箱基线构建 canon 复测 **双侧名集 diff=0**（140/288 逐名一致）后启用。
- F1=multitu-form 67 域（classify67 族）、F2=λ 域、F4=seam25（arc 捕获集 25 枚）、
  F3=本批 merged 25——四域名集 disjoint（merged29∩mt67=∅、∩seam25=∅，comm 实测）。

## 二、前置门：StableSessionIndex int 参语义反汇编定谳 [S]

官方 `__ZN12ghost_motion18StableSessionIndexEPKci`@**0x71914**（388B，objdump 本会话）：

| 证据位点 | 反汇编 | 定谳 |
|---|---|---|
| 0x71928-0x71938 | `cbz x19→返 0`；`cmp w1,#1; b.lt→返 0` | x0=char* id（null→0）；**w1=int 模数 m（m<1→0 卫门）** |
| 0x7194c-0x71984 | strlen+尾扫 `-_.` 分隔族（bitmask 0x0004…0003） | 尾段规则与 [E] 表一致 |
| 0x71a1c/0x71a3c-0x71a44 | `udiv w9,w8,w21; msub w0,w9,w21,w8` ×3 | **三处取模均 %w21=模数**（fnv 兜底/纯数/尾数三路） |
| 0x71acc-0x71ad0 | `mov w20,#0xb; mov w1,#0xb; bl 0x71914` | 官方调用面 SessionFillForId 传 **m=11**（11 色表） |

**定谳：int 参=模数（divisor）**，返回 [0,m)。B3 改形按此承载（本仓体 %11 字面=11 色
调用面常量，[S] 0x718e8 官方 SessionFillAt 同表 `mov w10,#0xb`）。

## 三、25 枚逐枚表（anchor=交付 .py ops；官方地址/尺寸=missing19 canon 冻结件）

### A 档×3（used 发射；零调用面改动）

| # | 官方符号@址 | 机制 | 我方改源 | 证据 |
|---|---|---|---|---|
| A1 | `__ZN12_GLOBAL__N_119LookupProvidedPasteEy`@0x1b80（320B） | used | ax：定义本在匿名 ns 且形参逐字同构（uint64_t→y），-Os 四消费点全内联消除→挂 `__attribute__((used))` | nm 新增 t 同名；[S] 源注释 0x1b80 同名义 |
| A2 | `__ZN12_GLOBAL__N_125GhostCursorOverlayEnabledEv`@0x5d2ac（788B） | used 薄壳 | ghost：`return g_ghostEnabled;` 缓存字节读取薄壳（[S] 0x5d2c0-0x5d2d0 ldrb 0xbc280+tbz#0 快路径同构；miss 面 getenv 重解析=duotu19 已裁定预置等价）；各门直读全局不改动 | nm 新增 t 同名；探针 0 格 |
| A3 | `__ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib`@0x8fd78（1680B） | used | ax：定义本在匿名 ns（首构建实测双包裹致 `…N_112_GLOBAL__N_1…` 双层名→去包裹直挂 used）；消费面 0x3163 调用文本零改动 | nm 新增 t 同名（单层 N_1） |

### A' 档×1（匿名 ns 枚举复合）

| # | 官方符号@址 | 机制 | 我方改源 | 证据 |
|---|---|---|---|---|
| A'1 | `__ZN12_GLOBAL__N_118AxCapturePhaseNameENS_14AxCapturePhaseE`@0x3cf1c（36B） | 匿名 ns 枚举复合 | ax：`enum AxCapturePhase {kAxCapturePhaseBound=16}`（值域哨兵）+`DroraAxCapturePhaseName`→`AxCapturePhaseName(AxCapturePhase)`（体内 `(int)ph` 比较，值域/返回零改动）；调用点 `(AxCapturePhase)st->phase` cast | nm t 同名+`__ZZ…kNames` s 形随迁；[S] 表@0xb4b58 16 项 |

### B 档×8（签名改形含调用点重排）

| # | 官方符号@址 | 签名改形 | 调用点重排（diff 留档 callsite-diff-*.txt） | 证据 |
|---|---|---|---|---|
| B1 | `__ZN12_GLOBAL__N_122AxCaptureOperationNameENS_18AxCaptureOperationE`@0x3cf40（36B） | int→匿名 ns 枚举 `AxCaptureOperation`（哨兵=32）+Drora 前缀退役 | ghostState 一点：`(AxCaptureOperation)st->lastOperation` | nm t 同名 |
| B2 | `__ZN12_GLOBAL__N_127ResolvedInputOutcomePromiseEN4Napi3EnvEbPKc`@0x458c0（776B） | `PromiseRejected(Env,char*)`→`(Env,bool,char*)`（bool=官方 w2 位哑参；AxOutcomeFromError 值面零改动） | ax 3 点：queue 闭/忙 2 点+verified 1 点传 `false`；info 形薄壳经官方名中转 | nm t 同名；`__ZN…15PromiseRejected…` extra 侧退役 |
| B3 | `__ZN12ghost_motion18StableSessionIndexEPKci`@0x71914（388B） | `(const std::string&)`→`(const char*, int)`（§二定谳：模数；去 static=官方 T） | SessionFillRgbForId 一点：`(id.c_str(), 11)`；体内局部串承载旧表达式逐行零改动 | nm T 同名 |
| B4 | `__ZN12ghost_motion20SessionStrokeForFillENS_5Rgba8E`@0x71b30（860B） | `(int,int,int,double*)`→`(Rgba8)` 值参+迁驻 ghost_motion（匿名 ns→具名 ns）；出参数组→`StrokeRgb{double c[3]}` 返回（返回型不参与 mangling；官方尾 fcvtas 整化返值面=行为面终裁留桶，[E] dlsym 11 色 11/11 零差为体等价证据） | GroupStrokeColor+badge 两点：Rgba8 装配+`.c[i]` 消费 | nm T 同名；`__ZN…25GhostSessionStrokeForFillEiiiPd` extra 侧退役 |
| B5 | `__ZN12_GLOBAL__N_119BeginDirectFeedbackERNS_10GhostGroupEddb`@0x63674（528B） | GBG 管线四步（seed/MoveTo/Attach/Update [S] 0x636d8-0x637d4）官方四参形发射件（bool=官方 x1/w1 调用面 0x6368c 哑参；泵起=StartAppKitPumpTimer 无 env 先例形） | **零调用点**：生成器 seam1 切界以 GBG 签名行为锚（`_duotu_split` M_GMBG）——先行版委托形致 seam 位移实测，终版=used 发射件（无调用方，官方调用面由 GBG 等价承载） | nm t 同名 |
| B6 | `__ZN12_GLOBAL__N_128LivePidMatchesExpectedBundleEiP8NSString`@0x74368（356B） | pip：`PipLivePidMatchesExpectedBundle` 正名+匿名 ns 迁移（`__ZL31Pip…` 形退役；签名 (i,P8NSString) 逐参同构零改） | pip 5 点正名（4593/4653/4839/4870/5038/5100 域） | nm t 同名；`__ZL31Pip…` extra 侧退役 |
| B7 | `__ZN12_GLOBAL__N_129CopyLiveWindowSizeForIdentityEjiP6CGSizeP6CGRect`@0x744cc（532B） | pip：`PipCopyLiveWindowSizeForIdentity` 正名+匿名 ns 迁移（j,i,CGSize*,CGRect* 逐参同构） | pip 1 点正名（4613 域）；**B7d 预存双拷贝去重**：0x744cc 在 c2-deep 域另有一份同逻辑定义（pid_t 形，同 mangle 'i'）——退役第二定义，唯一回取消费点改走匿名 ns 单一定义（歧义 compile 实测根治） | nm t 同名 |
| B8 | `__ZN12_GLOBAL__N_129CopyInteractiveWindowsAtPointE7CGPointj`@0x77780（1220B） | pip：四参（pt,wid,packed*,best*）→二参+返回 `InteractiveWindowsAtPoint{packed,bestWid}`（[S] 0x77bf4-0x77c24 返回尾 orr x0/mov w1 同值面）+匿名 ns 迁移 | pip 5 点：返回值拆装（loc/pt×3/mid；packed/best 局部变量保持下游零改动） | nm t 同名；`__ZL32Pip…` extra 侧退役 |

### C 档×13（宿主逻辑提取；提取点=本会话源内定位行号——盘点行号文件未在盘（batch22-pandian
仅 multitu-form 分类件），自行定位并于此留档）

| # | 官方符号@址 | 提取源（host→提取件） | 证据 |
|---|---|---|---|
| C1 | `__ZN12_GLOBAL__N_119CopyDictionaryInt64EPK14__CFDictionaryPK10__CFStringRx`@0x28b18（112B） | InspectPngContent w/h 读点（ax 原 8364-8369 内联）→具名（Get→CFNumber 门→GetValue SInt64 三步 [S] 0x28b28-0x28b3c）；短路序 w 先 h 后零改动 | nm t 同名 |
| C2 | `__ZN12_GLOBAL__N_117CaptureEpochGuard6CommitEv`@0x33244（528B） | `EpochIssueForPid` 免除名中间层退役→`struct CaptureEpochGuard{pid,epoch}`+`Commit()`（[S] 0x33260-0x33268 读 +0x0/+0x8 两字段）；host `CaptureEpochGuard{pid,0}.Commit()` | nm t 同名；`__ZN…16EpochIssueForPidEi` extra 侧退役 |
| C3 | `__ZN12_GLOBAL__N_122ProbeAxWindowAttributeEPK13__AXUIElementPK10__CFString`@0x37de4（136B） | LogEmptyCaptureDiagnostics probeWindow λ 体→具名（CopyAttributeValue→AXUIElementGetTypeID 门→_AXUIElementGetWindow→CFRelease [S] 0x37df4-0x37e50；返回 {err,has,wid} 三元=官方 x0+w1 值面）；λ 改薄壳委托（旧三出参调用面不变） | nm t 同名 |
| C4 | `__ZN12_GLOBAL__N_120CopyOptionalBoolAttrEPK13__AXUIElementPK10__CFString`@0x3932c（164B） | collect 段 selected 槽内联（ax 原 1961-1967）→具名 `OptionalBool{has,value}`（[S] 0x3932c-0x3934c 同构；成功读取即发键/CFBoolean 取值/失败省键=旧语义） | nm t 同名 |
| C5 | `__ZN12_GLOBAL__N_122FindBestCGWindowForPidEiRNS_17CGWindowCandidateE`@0x3174c（1116B） | `CgBestLayer0WindowForPid` 四出参形退役→`FindBestCGWindowForPid(int, CGWindowCandidate&)`（定义迁 CGWindowCandidate 结构体后——类型完整位；id/+0x08 bounds/+0x40 onscreen 并入候选槽；name 槽官方另有读取面，值面零改动纪律维持不读） | host 调用点重排：cgB/cgOn/cgWindowId 自候选回填（下游零改动）；nm t 同名 |
| C6 | `__ZN12_GLOBAL__N_119CopyCGWindowsForPidEi`@0x2c5cc（1748B） | `AxCopyCGWindowsForPid` 出参形→sret `vector<CGWindowCandidate>` 返回形（[S] 0x2c5fc-0x2c600 向量头三槽预零+0x2cb70 __throw_length_error 族=push_back 链实证）；过滤+解析全量上移，旧名薄壳（used）保 listWindows 兼容面——官方形直调一点 | nm t 同名；vector<CGWindowCandidate>::push_back extra 侧随位迁移 |
| C7 | `__ZN12ghost_motion17BuildMotionBezierENS_4Vec2ES0_dddd`@0x71070（508B） | MoveTo 内联控制点数学（ghost 原 313-328）→具名 T（d4=handleA/d5=handleB/d6=curveAmount/d7=curveBias [S] 0x71078-0x710ec 逐指令同构）；fp 表达式序逐行零改动 | nm T 同名 |
| C8 | `__ZN14ghost_geometry12SeedPositionEddPKNS_12DisplayFrameEPdS3_`@0x724e8（232B） | BeginTrackedFeedback/GhostMotionBeginGlide 两内联种子块→`namespace ghost_geometry`+`DisplayFrame{x,y,w,h}`（GhostFrame 别名直承旧名/旧消费面）+SeedPosition（±140.0 [S] 0xc061/0x4061800000000000 同值；官方另有 |Δ|<8 复检+w/h>4 门+无帧下限三分支=已登记简化形行为面差，值面维持；返回 void [S] 0x72568 出参双写直返） | nm T 同名；**连带清 std-ceiling 1 枚**（见 §六） |
| C9 | `__ZN12_GLOBAL__N_120CurrentDisplayFramesEv`@0x6e9a0（328B） | GhostCollectFrames 帧收集体→具名（CGGetActiveDisplayList+CGDisplayBounds；错误路径空向量=旧 early-return 同值面）；`g_ghostFrames = CurrentDisplayFrames()` | nm t 同名 |
| C10 | `__ZN12_GLOBAL__N_115VisibilityTimerEP10uv_timer_s`@0x6f96c（4B） | 官方=单指令尾跳 ScheduleVisibilityProbe（0x6f96c `b 0x6ef34` [S]）；本仓调度面=dispatch_async 直连无 uv 回调位——used 发射件（哑参同官方忽略；零调用方=零行为面） | nm t 同名 |
| C11 | `__ZN12_GLOBAL__N_124GlobalDipToWindowContentERKNS_17GhostScreenWindowEdd`@0x6265c（88B） | focusRect 宿主内联（ghost 原 2357-2360）→具名（首行 PrimaryScreenFrame 取高 [S] 0x6267c-0x62680；±(w/2,-h/2) 中心偏移留宿主）；前向声明补定义位差 | nm t 同名 |
| C12 | `__Z18OptionalSessionArgRKN4Napi12CallbackInfoEm`@0x62fd8（380B） | GhostRenderPng 内联会话解析→**extern `__Z18` 形**（非 static/非匿名 ns——官方外部链接；Length>idx 门 [S] 0x62fec-0x62ff8；multi 位关→恒 default）；host `OptionalSessionArg(info,3)` | nm T 同名 |
| C13 | `__ZN12_GLOBAL__N_120MouseDownOutcomeToJsEN4Napi3EnvERKNS_16MouseDownOutcomeE`@0x58264（780B） | bg OnOK case7 序列化块→类外匿名 ns 具名（**MouseDownOutcome 结构体复合**：{ok,status,state,reason}=worker +0x210 扁平四成员值参装配；comma 序=键序保留）；先期类内定义实测发射成员形 `__ZN21BackgroundInputWorker20…`→移类外修正 | nm t 同名；**序列化字节序探针见 §四加验** |

## 四、演练记录（沙箱 /tmp/batch21-f3/，全链路本会话实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线冻结件复核 | `shasum nmdiff19.mjs`=ab735dcc…7701（9,539B）；基线构建 canon 140/288 与 F1 冻结件名集 diff=0 | ✓ |
| 基线构建 | node-gyp configure+build（node 24.14.0/node-gyp 12.4.0，mac 目标） | 0 error，136 导出；nm 名集与首次基线构建一致 |
| 应用后生成 | `python3 b21-f3-emit-extract-batch21.py gen`→`generate-mac-rebuilt.py` | 69/69 ops；**136/136/0**；--verify 七文件门 OK |
| 应用后构建 | rm build→configure→build | **0 error** |
| 导出验收 | node require | **136** |
| **25 枚清零断言（主口径）** | nm -p 新产物 join targets25.txt | **25/25 实名发射**；canon missing 侧残留 **0/25** |
| canon 双侧差值 | nmdiff19（同会话双跑） | official-only **140→114**（−26=本批 25+std-ceiling 连带 1）；ours-extra **288→283**（−5 净：退役 21/新增 16，明细 §六） |
| 探针严格态 | `node probe-matrix-v2.mjs <addon> <out> 650`（Finder 650 活靶同刻双跑） | **D(new,base)=0 格 / 119 键** |
| 二次应用一致 | drill：fresh --check(0)→apply(0)→applied --check(0)→reapply(**3**)→cmp | **BYTE-IDENTICAL**；篡改锚 --check=**2** |
| 加验·字节序探针 | mdo-keyorder-probe.mjs（双 addon） | 键序 `ok→delivery_state→reason` + invalid_target 值面 **双测 PASS** |
| 加验·churn | require×60 | ok=60 err=0 |
| repo 现场 | `batches/b21-f3-emit-extract-batch21.py generate-mac-rebuilt.py --check` | **0**（69/69 锚全命中） |

## 五、留桶 4 枚（零名载体，行为面重建域）

`SessionFillAt(int)`@0x718d4（Rgba8 返 palette[clamp(idx,0)…%11]|0xff000000，64B）、
`CopyPanelBoundsInQuartzCoordinates(NSPanel*,CGRect*)`@0x78e14、`ParseIntegerArgument`@0x8646c、
`ParseOptionalDimension`@0x86604——四枚在 reverse/src 全 TU `grep`=0 现名载体（逻辑需自
反汇编重建，属行为可能面）——留桶不预支；merged 桶 **29→4**。

## 六、extra 侧明细与连带（诚实分界）

- 退役（−21）：`PipCopyInteractiveWindowsAtPoint`/`PipLivePidMatchesExpectedBundle`（B8/B6
  正名）、`EpochIssueForPid`（C2）、`PromiseRejected(Env,char*)`（B2）、`GhostSessionStrokeForFill`
  （B4 迁驻）、`vector<GhostFrame>` dtor/__throw_length_error（C8 类型正名→官方形 join）、
  `kProbed` map/pair 族 13 枚（B3 外联化后形态迁移）、`SessionFillRgbForId`（B3 连带内联
  消隐——单消费点，值面不变）。
- 新增（+16）：`AxCopyCGWindowsForPid`（C6 used 薄壳，官方形直调面保留）、
  `vector<CGWindowCandidate>::push_back`（C6 sret 化外联位迁移）、`vector<DisplayFrame>`
  dtor（官方无此枚=新 extra 1）、`substr`（B3 外联化）、`kProbed` map/pair 族再发射 11 枚
  （StableSessionIndex T 化后模板实例形态位移）——全部为形态位迁移，无行为面。
- **连带清账 1 枚（跨桶）**：`vector<ghost_geometry::DisplayFrame>::__throw_length_error`
  （std-ceiling 桶）随 C8 类型正名 natural join——账本出账时 std-ceiling 16→15 登记。
- merged 桶外零触碰：mt67/seam25 域名集 disjoint 维持；`LivePidMatchesExpectedBundle(int,
  string const&)`（waitstate extern 形）属 F1 域，本批未动。

## 七、诚实分界（如实）

1. B5 BeginDirectFeedback=**used 发射件（无调用点重排）**：生成器 `_duotu_split` seam1
   切界以 GBG 签名行为锚，委托形实测致 seam 位移/编译序破坏——终版官方调用面由
   GhostMotionBeginGlide 等价承载，官方形以发射件落地（机制同 A 档 used 先例）。
2. C8 SeedPosition 体=本仓简化形（官方尚有 |Δ|<8 双轴复检→+140 反向再钳、w/h>4 门、
   无帧 max(·,2) 下限三分支 [S] 0x7250c-0x725cc）——xuming-batch13 既有登记行为面差，
   本批维持值面零改动（±140/±2 常量与官方逐字节同）。
3. B4 SessionStrokeForFill 返值载体=连续 double（官方尾 fcvtas 整化 Rgba8）——批 13 登记
   ε 差维持（[E] dlsym 11 色真值表 11/11 零差）。
4. B3 "default" 早退门维持（官方 fnv%m 路径值差=行为面终裁留桶）。
5. C5 FindBestCGWindowForPid name 槽不读（官方有 kCGWindowName 读取面）——值面零改动纪律。
6. C 盘点行号文件未在盘上（batch22-pandian 目录仅 multitu-form 分类产物），C 档提取点
   为本会话自行定位（§三表内留档 host 原行号）。
7. 本轮除探针只读面外零真实注入/零剪贴板操作；官方基准全程只读；测试窗零开（探针组 3
   不画 UI/组 4 仅非法参）。
