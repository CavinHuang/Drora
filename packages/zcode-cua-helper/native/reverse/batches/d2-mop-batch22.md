# d2-mop-batch22.md——D2 零散收口域批（批次 22·D2，2026-11-23）

任务面：merged 桶余 4 零名载体收敛+shuru-maintu 4 枚/kuaizhao-yield 4 枚独立分档
施工=**12 枚实名清零**（账簿 `exemption-ledger.tsv` 56 行中 3 桶 12 行）。改动面=
生成器仅 `generate-mac-rebuilt.py`（binding.gyp/产物/官方基准零改动；repo 现场
`python3 batches/d2-mop-batch22.py generate-mac-rebuilt.py --check`=0 实测，33/33 锚
按序命中——整合员应用）。施工域=沙箱 `/tmp/batch22-d2/`（packages 全级同构拷贝：
zcode-cua-helper/native/reverse+node-addon-api；基线 nm t/T 1,351 枚与 repo 第九十一
轮产物 8a6db285 逐名同+136 导出+canon 清零断言双侧 ∅（56 行 TSV==missing 集）后开工）。

## 一、基线与度量口径

- canon v2.1 冻结件 `/tmp/batch21-f1/nmdiff19.mjs`（9,539B，本会话 sha256
  `e8817737…b929989` 实测=F1 会话拷贝；f3 md 所记 `ab735dcc…` 与现盘件不符——
  以现盘 F1 拷贝为准，度量逻辑零差异面，如实登记）。
- 基线（第九十一轮 repo 产物双侧实测）：official-only **56 syms/10,980B**（=TSV
  56 行，「清零」断言 TSV∖missing=0/missing∖TSV=0 双侧复现）；ours-extra
  **219 syms/57,600B**。
- 官方基准 `/Applications/ZCode.app/.../ax_native.node`（1,088,928B）全程只读；
  12 枚官方体逐枚本会话 llvm-objdump 反汇编定谳（地址/尺寸=canon 冻结件）。

## 二、12 枚逐档表（档位：A=源码已在 used 发射/B=名形签名差改形/C=宿主逻辑提取；
发射件=官方锚 used/noinline 零调用方承载，B5/C10 先例）

| # | 桶 | 官方符号@址(B) | 档 | 机制（施工/豁免+依据） | 终态 |
|---|---|---|---|---|---|
| 1 | merged | `ghost_motion::SessionFillAt(int)`@0x718d4（64） | A-发射 | used 发射：idx<0→0（bic）→%11（0x2e8ba2e9 魔数）→调色板三字节条目装 Rgba8（orr 0xff000000）。官方 kSessionFills@0xa5190 11 条 dd 实测与本仓 kSessionPaletteRgb **11/11 逐字节同**（ffe485…bcacdd）；官方消费面 SessionFillForId 族=本仓 SessionFillRgbForId 同表承载（dlsym 11 色零差既证），零调用方零行为面 | ✓ T 同名 |
| 2 | merged | `(anon)::CopyPanelBoundsInQuartzCoordinates(NSPanel*,CGRect*)`@0x78e14（532） | A-发射 | pip TU 匿名 ns used 发射，官方逐位转录（screen?:mainScreen→deviceDescription[NSScreenNumber]（CFSTR@0xb6138 len14 实测）→CGDisplayBounds→x'=pf.x+db.x-sf.x；y'=(sf.y+sf.h+db.y)-(pf.y+pf.h)→IsNull/IsEmpty 双门→写出）。官方调用面 finishInteraction…@0x78ad0 尾段=本仓 ClampPipBoundsToVisibleScreensGlobal [I] 同语义承载（登记分歧），不捎带改线 | ✓ t 同名 |
| 3 | merged | `ParseIntegerArgument(Value const&,double,double,double*)`@0x8646c（408，__ZL） | A-发射 | pip TU 文件级 static used,noinline 发射：_value 空门→napi_typeof（非 number→false；失败→Error::New 抛）→get_value_double→min≤d≤max+NaN/Inf 门（fccmp 链）→整值门（frintm）→*out。宿主 PipStart 族维持本仓宽松值域（bibao17 §五 [E] 登记分歧不捎带） | ✓ t 同名 |
| 4 | merged | `ParseOptionalDimension(CallbackInfo const&,m,i,Pi)`@0x86604（824，__ZL） | A-发射 | 同上（*out=0→越界/槽空→true→自持 typeof（失败抛后 true/undefined→true）→#3 代理（0.0,(double)limit）→(int)d）；官方调用面 PipStart λ/PipStartVerifiedCompositeAsync=本仓 readDim/内联承载，值域分歧同 #3 | ✓ t 同名 |
| 5 | shuru | `(anon)::ResolvedBoolPromise(Env,bool)`@0x41328（384） | B | **官方双副本形态收口**：ax 定义移入匿名 ns（emit N_1 形）+pip TU 新增 __ZL19 文件级 static 副本（官方第二副本@0x862e8 同形）+header 外联声明/de-static 表声明对/drop 调用三面摘除（F1 H1 先例——extern `__Z19` 形退役）。体内零改动；消费面 ax×30/pip×2 就地绑定各 TU 副本 | ✓ t 同名+`__ZL19` 副本 join |
| 6 | shuru | `(anon)::WaitForCursorNear(dd,i,i,d)`@0x4edec（216） | A-发射 | used 发射：sleep 30ms→预算 now+100ms→CGEventCreate 轮询（10ms 重睡）→GetLocation→\|Δx\|,\|Δy\|≤1.0 即返；int/int/double 三形参官方体零读点（哑参=mangling 载体）。官方两调用点（DragToPid 0x20a30/PerformGlobalDrag 0x4ebe4）返回值均弃——批次10 A1 不追裁定维持（本仓批次7 编舞复刻无拖尾等待=登记承载差），零调用方零行为面 | ✓ t 同名 |
| 7 | shuru | `(anon)::LegacyBackgroundInputRejected(CallbackInfo&)`@0x53694（168） | C | bg 域提取：napi_get_boolean(env,false) 直返具名（失败面 Error::New 抛=不可达 [I]）+8 处 sync 包装（begin/end+mouse 六族，官方 0x533f4/0x53510/0x53514-0x53544 无条件尾跳同构）由内联 ResolveBool/Boolean::New(false) 改委托——值面同 Boolean(false)，零行为差 | ✓ t 同名 |
| 8 | shuru | `(anon)::ParseWindowTarget(CallbackInfo const&,m,WindowTarget&)`@0x5373c（1556） | B | DroraParseWindowTarget 前缀退役+签名改形（\*→&+中位 size_t 哑参）。**官方 ABI 勘误**：mangled 名带中位 m 参而官方体 x2 无读点（0x5373c-0x53d58 全扫）、双调用点 0x53440/0x55b68 均 x1=&target 直传 x2 未置=哑参 mangling 载体（旧注「x1=target 无基索引」勘正）。门序/值域/写位逐行零改动；调用面 2 处传 (info,0,target) | ✓ t 同名 |
| 9 | kuaizhao | `ghost_geometry::ScreenIndexForPoint(vector<DisplayFrame> const&,dd)`@0x723d8（272） | B（前缀差） | GhostScreenIndexForPoint(double,double) 退役+ghost_geometry 顶层面签名形（帧参显传）；7 调用面（含 CABI show_focus_rect）均传 g_ghostFrames=旧全局读形值面等价。值域维持：点入帧命中即返/无命中回退主屏 0（官方 nearest 距离 pass2+空表 -1+skip 位门=已登记分歧，xuming §六.6/F4 §一#7，不捎带） | ✓ T 同名 |
| 10 | kuaizhao | `(anon)::ClampPipBoundsToVisibleScreens(CGRect,array<CGRect,32> const&,m)`@0x7aee8（584） | B（Cached 换形） | Cached 异名退役+签名换形（const CGRect\*+uint32→array 引用+size_t）+匿名 ns 迁移（__ZL36 形退役）；公式/门序逐行零改动（空指针门随引用形退役，调用面 2 处恒传成员数组 `_interactionVisibleScreenBounds`=std::array<CGRect,32> 官方同型） | ✓ t 同名 |
| 11 | kuaizhao | `(anon)::ResolveVerifiedFallbackSizeBeforeDeadline(j,i,tp,CGSize*)`@0x91b2c（816） | B（内联消除） | static→匿名 ns+used,noinline（防 VerifiedPipStartWorker::Execute 单点内联——旧态仅 block_invoke 发射）；体内门序（空参/超时/在途 CAS/UTILITY 块/condvar 限时等待）零改动 | ✓ t 同名 |
| 12 | kuaizhao | `ghost_motion::FlattenCursorArtPt(vector<Vec2>*)`@0x721a8（548） | A-发射 | used 发射（官方二进制零调用点同形）：8 段×12 采样三次贝塞尔平展。官方表@0xa51b8（48B/段={P0,P2Δ,P1Δ}）本会话 dd 解码**与本仓 BuildGroupLayers 八段 CGPath 常量逐值同源**（y 翻转 128-y 编码：首段 P0=(55,30)=MoveTo(55,98) 翻转、段末=(43,41)=(43,87) 翻转、把手 (48,28)/(42,33)=c1(48,100)/c2(42,95) 翻转逐点验）；+(−55,−30)（v6@0xa5180）×0.328125（21/64=UpdateGroupLayout 同源）；插入位=Vec2 定义后（ghost_motion ns 内，官方邻接 SanitizeBadgeText 后区同构）。渲染消费面=CGPath 直读常量既定承载 | ✓ T 同名 |

分档汇总：A 档 used 发射 6 枚（#1/2/3/4/6/12——其中 #3/#4 官方 __ZL 文件级 static
形+值域门逐位转录）、B 档名形签名差改形 5 枚（#5/8/9/10/11）、C 档宿主提取 1 枚
（#7）；无「不可达项升裁」（12 枚全部施工，零豁免）。

## 三、交付件与锚面（batches/d2-mop-batch22.py，33 ops 全单锚除 3 枚 count 声明）

M1 SessionFillAt 插入（B4 注释锚）/M2 CopyPanelBounds 匿名 ns 块（ClampPip 注释锚）/
M3M4+S1p pip 三件套（PipStartVerified 前锚）/S1a 前置声明入重开块/S1b 定义入匿名
ns+WaitForCursorNear/S1c de-static 表声明对摘除/S1d drop 调用摘除/S1e header 声明
摘除/S3a 提取定义+S3b 六包装改委托（count=6）+S3c/S3d begin/end 改委托/S4a-c
ParseWindowTarget 定义+双调用点/K1a-g ScreenIndexForPoint 插入+异名退役+7 调用面
（count 1/1/1/2/2）/K2a-f ClampPip 定义+门形+ns 开闭+双调用面/K3a-c ResolveVerified
ns 开+used,noinline+ns 闭/K4 FlattenCursorArtPt 插入/MK 尾标 `[D2B22-APPLIED]`。

## 四、演练记录（沙箱 /tmp/batch22-d2/，全链路本会话实测）

| 步骤 | 命令/口径 | 结果 |
|---|---|---|
| 基线门 | `generate-mac-rebuilt.py --verify`（repo 拷贝） | 7 文件逐字节 OK/136 导出 |
| 基线构建 | node-gyp configure+make（node 24.14.0/SDK 26.2/ARC） | 0 error；1,056,552B；**136 导出**；nm t/T 1,351 枚与 repo 产物逐名同（diff=0） |
| 基线 canon | nmdiff19 同会话双侧 | official-only 56/10,980B（TSV==missing 双侧 ∅）；ours-extra 219/57,600B |
| 应用后生成 | `d2-mop-batch22.py gen`→`generate-mac-rebuilt.py` | 33/33 ops；136/136/0；--verify **7 文件门 OK** |
| 应用后构建 | rm obj→make | **0 error**（warning 均先在族；新符号零新告警）；1,058,744B；**136 导出**（require 实测） |
| **12 枚清零断言** | nm -p 新产物逐名 grep -xF | **13/13 实名在位**（12 目标+ResolvedBoolPromise __ZL19 pip 副本——官方双副本形逐 raw 名同）；旧 extra `__Z19`/`DroraParseWindowTarget`/`ClampPipBounds…Cached`/`GhostScreenIndexForPoint`/`__ZL41…block_invoke` 全退役 |
| canon 差值 | nmdiff19 同会话双侧 | official-only **56→44（−12 整=§二清单，0 新增 missing）**；ours-extra **219→216（−3：Cached/Drora/GhostScreenIndex 异名退役；0 新增 extra——ResolvedBoolPromise 族经 demangle Set 语义恒 join）**；missing∖TSV=0、TSV∖missing=12（=本批清零集） |
| 探针严格态 | `probe-matrix-v2.mjs <addon> <out> 650` 四跑（Finder 650 活靶 base/new×A/B） | **D(new-A,base-A)=0 格/D(new-B,base-B)=0 格（119 键）**；自噪 base/base、new/new 均 0 |
| 批次脚本语义 | drill：fresh --check(0)→apply(0)→applied --check(0)→reapply(**3**)→篡改锚 --check(**2**) | 全过 |
| 二次应用一致 | 双独立应用 cmp+drill≡sandbox | 生成器 **BYTE-IDENTICAL**；重生成 7 TU 双跑 hash 恒等 |
| churn | require×60 | ok=60 err=0 |
| repo 现场 | `d2-mop-batch22.py generate-mac-rebuilt.py --check` | **0**（33/33 锚，未应用态，整合员应用） |
| repo 零写 | 产物 sha/尺寸复验 | `8a6db285…` 1,056,584B 未动；repo 生成器未动（verify OK）；仅新增交付两文件 |

## 五、诚实分界（如实）

1. **值域分歧维持不捎带**（4 处）：ParseIntegerArgument/ParseOptionalDimension 宿主
   （本仓宽松 IsNumber+Int32Value vs 官方 0..limit 整数域——bibao17 §五 [E]）；
   ScreenIndexForPoint 无命中回退（本仓主屏 0 vs 官方 nearest/-1+skip 位门——
   xuming §六.6/F4 §一#7）；WaitForCursorNear 拖尾等待（批次10 A1 不追——本仓编舞
   无此等待）。四者均为既有登记，本批仅名形收口，#3/#4/#6/#12 发射件体=官方门逐位
   转录（零调用方，无行为面）。
2. **ParseWindowTarget 官方 ABI 勘误**：mangled 名中位 `m`（unsigned long）与官方
   体/调用面（x1=&target、x2 未置、无读点）矛盾=哑参 mangling 载体；本仓以三参声明
   形承载（C++ ABI x2 传参与官方 x1 实传 ABI 异位——符号面等价，值面等价，源不可
   得无法归因官方成因，如实登记）。
3. **FlattenCursorArtPt 插入位**：官方表/公式逐值同源已证（128-y 翻转+Δ 编码逐点
   验），但 `kArt` 表为本仓转录形态（官方 `__const` 0xa51b8 无名数据符号，不入
   canon t/T 口径）；首次构建曾因 static 形致 unused 告警+异名区插入编译错（Vec2
   先行声明序），改 `__attribute__((used))`+Vec2 后插入位定稿——沙箱两轮回基重放
   链全绿。
4. **canon 冻结件 sha 分歧登记**：f3 md 记 `ab735dcc…7701`、F1 md 记 `e8817737…`，
   现盘 /tmp/batch21-f1 件=`e8817737`（9,539B）；本批以现盘件度量（逻辑零差异面，
   双侧同脚本同会话）。
5. 本轮除探针只读面（Finder 650 读链/状态查询/非法参）外零真实注入、零剪贴板操作
   （probe 组 4 仅非法参）、零测试窗；官方基准全程只读。
6. ours-extra 余 216/official-only 余 44 的剩余面=非本域桶（multitu-form 14/std-ceiling
   15/multiTU 6/canon-echo 4/napi-deadcode 2/inline-cost-model 2/abi-tag 1），本批
   零触碰。

## 六、移交登记

1. **[整合员]** 应用本批（repo `--check`=0 就绪）后重生成+重建：136 导出面不变；
   canon 口径 official-only 预期 **56→44**、ours-extra **219→216**（沙箱双侧差值
   据）；产物 sha 随构建异重钉（第九十二轮）。
2. **[整合员]** 账簿出账 12 行：merged 桶 4 行清桶（29→4→**0**）+shuru-maintu 4 行
   清桶+kuaizhao-yield 4 行清桶——以 miss-post 双侧 mangled join 实测为准；桶分布
   更新=56−12=**44**（multitu-form 14/std-ceiling 15/multiTU 6/canon-echo 4/
   napi-deadcode 2/inline-cost-model 2/abi-tag 1）。
3. 环境注记：探针 Finder 650 活靶全程在位；锁屏态未遇（四跑全出 119 键）。
4. 本批交付物两文件：`batches/d2-mop-batch22.py`+本 md；沙箱证据
   /tmp/batch22-d2/（missing/extra 前后清单、探针四 JSON、drill 生成器、nm 对照、
   官方 12 枚反汇编摘录、调色板/光标艺术表 dd 解码件）。
