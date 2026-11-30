# 快照切分域（批次 14，kuaizhao）——交付文档

任务书：ax_native 对齐战役施工 3·快照切分（2026-11-22）。官方只读基准
`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/Contents/Resources/ax_native.node`
（1,088,928B）；补丁载体=repo `generate-mac-rebuilt.py`（pristine md5
`4142a42e1174859e38dd08bbd9242d9a`，本批锚定应用 66 hunk，禁直接改）。
证据四级 [S]/[I]/[T]/[E]；度量口径=nm t/T 双侧 c++filt demangle 归一（Zc/ZCode→
Drora）+滤 block_invoke/.cold，尺寸=官方侧排序地址差；节区差仅 official>ours 正向。

## 一、总收敛（全部本会话实跑）

| 口径 | 批前（沙箱 pristine 复现） | 批后 | Δ |
| --- | --- | --- | --- |
| official-only（canon，滤后） | 408 枚 / 178,536B | **374 枚 / 134,568B** | −34 枚 / −43,968B |
| 翻转/反转 | — | **34 翻转 / 0 反转** | 清单 diff 逐枚核对 |
| host-snapshot 桶 | 20 枚 / 40,900B | **1 枚 / 216B**（ResolveKey 让渡） | −19 枚 |
| host-other-func 桶（本域 15 枚面） | 15 枚未收 | **11 收敛 / 3 让渡 / 1 豁免维持** | 见 §五 |
| ours-extra | 294 枚 / 118,036B | 286 枚 / 94,932B | −8 枚 |
| 我方 ODR tag B8nn200100 | 109 | 113（新增 std 实例；nqn210106=0 不变） | 健康世系内 |
| --verify | 136/136/0 | **136 exports / 136 implemented / 0 placeholders**，重生成逐字节一致 | 门通过 |
| require 键集 | 136=136 | **official 136 = ours 136（逐键相等）** | 门通过 |
| 探针 probe-matrix-v2（Finder 650） | pristine 双跑 618 叶全同 | **净新增 0 / 改变 0**（a1/b1/c1/final/final2 五轮） | 行为零差 |
| 装载路径自测（任务 6） | 无 | **18/18 PASS**（ZCODE_CUA_SNAPSHOT_SELFTEST 宏构建，137 导出） | 见 §八 |

沙箱=/tmp/batch14-kuaizhao（cp -R reverse + node-addon-api）；构建=node-gyp
configure + `make Release/ax_native_mac_rebuilt.node` 0 error。

## 二、值类型字段复原表（[T] 级：官方反汇编逐字段+编译期 static_assert 钉扎）

### AxElementSnapshotData（sizeof=0x110=272B）

证据：D2 dtor@0x3a56c（children 逆序析构循环步长 0x110=sizeof；actions 循环
步长 0x18=string；四段 optional<string> engage 位 0x48/0x68/0x88/0xa8）+
ElementSnapshotToNapi@0x3ae20 逐字段读点+键字面（0x3aeac"ref"…0x3b6c0
"children"、0x3b780"children_total"、0x3b85c"children_offset"）。

| 偏移 | 宽度 | 类型 | 键/语义 | 读点锚 |
| --- | --- | --- | --- | --- |
| 0x00 | 24 | std::string | ref（StoreToken 产物） | 0x3aeac |
| 0x18 | 24 | std::string | role（恒发，无 null 分支） | 0x3af08 |
| 0x30 | 32 | optional\<string\> | subrole（engage 0x48） | 0x3af78 |
| 0x50 | 32 | optional\<string\> | title（engage 0x68） | 0x3afe8 |
| 0x70 | 32 | optional\<string\> | description（engage 0x88） | 0x3b058 |
| 0x90 | 32 | optional\<string\> | value（engage 0xa8） | 0x3b0c8 |
| 0xb0 | 16 | array\<int,4\> | bounds → SnapshotBoundsToNapi | 0x3b12c |
| 0xc0 | 1 | bool | enabled（vf_numberIb） | 0x3b190 |
| 0xc1 | 1 | bool | focused | 0x3b1f4 |
| 0xc2/0xc3 | 2 | optional\<bool\> | selected（engage 0xc3） | 0x3b258/0x3b264 |
| 0xc4 | 1 | bool | default_action | 0x3b2c8 |
| 0xc5 | 1 | bool | editable | 0x3b328 |
| 0xc6-0xc7 | 2 | 填充 | 无读写点 | — |
| 0xc8 | 24 | vector\<string\> | actions（步长 0x18 逐项 set_element） | 0x3b3f4 |
| 0xe0 | 4 | int | ownerPid（vf_numberIi） | 0x3b390 |
| 0xe4-0xe7 | 4 | 填充 | 无读写点 | — |
| 0xe8 | 24 | vector\<AxElementSnapshotData\> | children（步长 0x110，递归 ToNapi；空向量省键 0x3b584 b.eq 0x3b714） | 0x3b580 |
| 0x100/0x104 | 8 | optional\<int\> | children_total | 0x3b714/0x3b720 |
| 0x108/0x10c | 8 | optional\<int\> | children_offset | 0x3b85c |

offsetof×16 + sizeof 断言编译期钉扎（构建 0 error 即布局成立）。

### AxAppSnapshotData（sizeof=0x50=80B）

证据：move-assign@0x33018（0x00 32bit 整拷 0x33028-0x3302c；两段 optional
24B 搬移，SSO 位 0x1f/0x3f、engage 0x20/0x40；0x48 单字节拷）+ D1@0x331c0
（两 optional 逆序释放）；active=CaptureSnapshotToNapi 0x2fd14 直读 +0x48。

| 偏移 | 类型 | 语义 |
| --- | --- | --- |
| 0x00 | int | pid |
| 0x08 | optional\<string\> | bundleIdentifier（engage 0x20；填充点 0x2cbc） |
| 0x28 | optional\<string\> | localizedName（engage 0x40；填充点 0x2e0c） |
| 0x48 | bool | active（=LiveFrontmostPid()==pid，采集时刻求值） |

AxCaptureSnapshotData（容器）布局无反汇编细证 [I]——字段集=我方 capture 链
产出面；窗口 bounds 保 double（cg-only 回落路径无 fcvtzs 截断；元素 bounds 才
是官方 array\<int,4\>）。

## 三、三段切分对照表（主链）

| 我方批前（真合并形态） | 官方三段 | 批后承载 | 行为零差证明 |
| --- | --- | --- | --- |
| BuildTreeNode（采集/预算/序列化交织，1510-1840） | CollectElementSnapshot@0x34978（7,452B） | 官方签名 9 参（el,int,int*,int,time_point,uint64,size_t*,AXUIElementRef,AXUIElementRef）noinline；入口闸 *budget≥1（0x349c4 ldr w8,[x3];cmp #1 ≡我方 *budget<1）+deadline 闸（0x349dc）+diag 0x1c（0x34b2c）+批读（0x34b80）+递归（0x361f0 w4=depth+1/x3·x7 共享/x6 直通） | AX 读序/闸位/budget/账本逐站原位；探针五轮 618 叶净 0 |
| 同上（o.Set 交织） | ElementSnapshotToNapi@0x3ae20（3,248B） | 键序逐站=官方（§二表）；children 空省键；noinline | 键集/键序/条件与批前逐叶相同（探针净 0） |
| BuildCaptureApp（合并 470 行） | CollectCaptureAppSnapshot@0x2e660（5,000B） | 官方签名 (int, string const&, time_point, unsigned)（参2/4 实义 [I] 未定谳，映射 expectedBundle/requestedWindowId）；deadline 由调用方计算=官方形态；null 出口=nullSnapshot 数据位 | null 六出口/释放点/诊断打点原位 |
| 同上（r.Set 交织） | CaptureSnapshotToNapi@0x2f9e8（5,408B） | 键序 app→window{title,bounds,window_id,presentation_window_id,main,focused,window_id_fallback?,empty_capture_reason?}→elements→surfaces→capture_epoch→empty_capture_diagnostics? | 探针净 0 |
| appObj 内联（pid/bundle_id/name/active Set） | CollectAppSnapshot@0x32c50 + FillAppInfo@0x295d0 | Collect 采集（objc 三取）+Fill 序列化（pid vf_numberIi/nil→null）；active 求值时点保持原序列化位 | bundle 恒非 nil，null/""分歧探针不可观测（登记） |
| BuildReadElementObject | BuildElement@0x3cf64（4,792B） | 官方签名（Env,el,int,int*,int,string const&,time_point,el）；**官方本体=独立内联链（反汇编调用面 CopyStringAttr×4/CopyBoolAttr×2/CopyPoint/CopySize/CoerceAxValueToString/CopyOptionalBoolAttr/CopyActions/StoreToken，不调 Collect/ToNapi）**——readElement@0xd1a0/elementAtPoint@0xd934 均 w4=0 调用；int/int*/time_point/el=形态位（载荷 [E] 逐键验证面不动） | 探针净 0 |
| menubar 段（collect 内联） | CollectMenuBarElements@0x32458（1,208B） | **未拆**（menubar 段与 collect 局部（mbBudget/els 同步）强耦合；登记下批） | — |

树采集文本账本（LimitSnapshotText 0x400000）改 thread_local 指针承载（官方
签名无账本参；x7/sp+0xb0 槽位语义未定谳 [I]——采集全程在单线程调用内同步完成，
线程内后继采集入口重置，无跨线程悬挂读）。

## 四、形态差 riders（任务 2，4 枚）

| 官方 | 形态差 | 处置 | 证据 |
| --- | --- | --- | --- |
| CopyPoint(el,CGPoint&)@0x2d748（204B） | 我方值返（AxFrameAttr 融合） | **收敛**：出参形（单读 AXPosition→AXValueGetTypeID 类型门→枚举门 1→GetValue 写出参，失败出参不动）；AxFrameAttr 一对二（读序 pos→成功才 size 保持，输出契约不变） | [T] 0x2d798-0x2d7e8 逐站 |
| CopySize(el,CGSize&)@0x2d814（204B） | 同上 | **收敛**（枚举门 2=kAXValueTypeCGSize） | [T] 同段 |
| CurrentDisplayFrames@0x6e9a0（328B） | 全局写形 vs 我方值返 | **让渡**（ghost 域函数体，禁触边界；异名承载 GhostDisplayFrames 族在位） | — |
| ghost_geometry::SeedPosition@0x724e8（232B） | 带 frames 参 | **让渡**（ghost_geometry 域；xuming §六.6 定谳维持） | — |

## 五、host-other-func 15 枚逐枚甄别表（任务 3）

本桶 18 枚=CuaCopyWindowAcceptsLeftMouseDown 344B（muban2 定谳维持）+.
cxx_destruct 48B 与 PublishGhostMove 324B（全局豁免）+下 15 枚：

| 官方面 | 字节 | 处置 | 机制/锚 |
| --- | --- | --- | --- |
| AxOutcome(Env,bool,AXError)@0x2805c | 768 | **收敛** | AxResultObj 语义位拆出 ok 显参；axError 错误名表=AxErrName 同表（0x28154-0x28270 逐字） |
| AxOutcomeFromError(Env,char const*)@0x42c10 | 324 | **收敛** | PromiseRejected 拒绝面对象构造（ok=false 0x42c94+error 参串） |
| CopyDictionaryString@0x2b5c4 | 120 | **收敛** | CgWindowNameForId 窗名读位承载（值非 CFString 返 false 不写出参） |
| BoundsArray(Env,CGRect)@0x2d97c | 984 | **收敛** | RectToBoundsArray 改名官方重载（与 double[4] 版并存） |
| CopyRequestedSurfaceById@0x31c58 | 1084 | **收敛** | AxCopyRequestedSurfaceById 改名（体=批次5 复刻） |
| CopyBestWindow@0x32094 | 524 | **收敛** | collect 级联段（AXMain 读闸 0x320b0→类型门→AXWindows[0] 闸 0x3219c）净切出；AX 调用序列原位 |
| LogEmptyCaptureDiagnostics@0x32910 | 832 | **收敛** | 官方签名化（参4 CGWindowCandidate const*、参7 AXError）；候选经 optional\<CGWindowCandidate\> 承载（§七）；格式串值全同 |
| CopyPipPresentationWindowId@0x33454 | 860 | **收敛** | AxCopyPipPresentationWindowId 改名 |
| CopyWindowById@0x37938 | 416 | **收敛** | AxCopyWindowById 改名+noinline（单调用点内联消除） |
| CopyActions@0x393d0 | 496 | **收敛** | vector\<string\> 返回形+64 截断门（0x39440 cmp #0x40）；AxActionNamesArray 薄壳 |
| BeginCaptureDiagnostic@0x3bf58 | 1412 | **收敛** | DroraBeginCaptureDiagnostic 改名+noinline |
| ghost_motion::FlattenCursorArtPt@0x721a8 | 548 | **让渡** | ghost_motion 域（函数体属 rizhi/gongren 边界） |
| ghost_geometry::ScreenIndexForPoint@0x723d8 | 272 | **让渡** | ghost_geometry 域（我方异名 GhostScreenIndexForPoint 在位） |
| ClampPipBoundsToVisibleScreens@0x7aee8 | 584 | **让渡** | pip 域（我方 Cached 异名承载三调用点；rizhi 边界） |
| ResolveVerifiedFallbackSizeBeforeDeadline@0x91b2c | 816 | **让渡** | verified capture 域（gongren；我方 block_invoke 异名承载在位） |

## 六、λ 连带 5 枚（任务 4，逐桶实测 2,172B）

| λ | 字节 | 处置 | 机制 |
| --- | --- | --- | --- |
| ActivateAppFrameSurface $_2（parse-int） | 548 | **收敛** | λ 序位对齐（$_0/$_1 lineage 先声明）；独立 t 符号发射 `$_2clEPKcdPx`（与官方逐字同形） |
| ActivateAppFrameSurface $_3（parse-string） | 368 | **收敛** | `$_3clEPKcP…string*` 同上 |
| CopyRequestedSurfaceById $_2 | 384 | **未收敛（登记）** | 我方承载有 λ 但序位为 $_0（`$_0clEPK10__CFString`，声明序差）；官方回调 λ（void const*,unsigned long）vs 我方直循环+CFString 谓词——重排需改批次5 函数体，本批不硬凑 |
| CopyPipVisibleScreenSnapshot $_0 | 404 | **未收敛（登记）** | 我方值返形已收敛（§五），官方块回调 λ 无我方承载面 |
| RunAccessibilityProbe $_0 | 468 | **让渡** | 宿主 RunAccessibilityProbe 属 merged-form 定谳（xuming §六.6）；宿主不拆 λ 不立 |

## 七、type-missing 连带 7 枚（任务 5）

| 面 | 处置 | 机制 |
| --- | --- | --- |
| optional\<CGWindowCandidate\>::operator=（176B） | **结构性不可达（登记）** | 真实使用已落地（collect 侧候选 lvalue 赋值）；官方 mangling `aSB8nn200100IRKS2_vEE`=双模板参 \<const T&,void\> 旧 libc++ 形，当前 SDK 26.2 libc++ operator= 为单参 \<U=T\>——显式实例化只能产单参 mangling ≠官方。让渡模板域（muban）定谳 |
| any_of\<__wrap_iter\<AxSurfaceSnapshotData const*\>,$\_0\>（248B） | **收敛** | lineage 谓词 any_of 化（cbegin/cend const 迭代器形）；λ 序位 $_0 先声明；实例化自然外联发射，mangling 逐字同官方 |
| any_of\<…,$\_1\>（192B） | **收敛** | 同上 |
| Ax*+Entry 族余额 4 枚（41−37 实测余额=他域 37：WorkerAdmissionLease 8+VerifiedWindowWaitState 5+VerifiedFallbackWindowQueryResult 5+QueueBlockerState 5+GhostProbeEntry 1+CGWindowCandidate 1+prepareSynthetic 7+SyntheticFocus/Ledger 4+GhostWindowOwner 1） | **豁免维持** | 他域类型（gongren/shuru/焦点域）——CGWindowCandidate 项随本批结构重建+真实使用回落（operator= 面见上行）；其余按任务书他域清单维持 |

## 八、装载路径自测（任务 6）+串尾（任务 7）

- 钩子=ZCODE_CUA_SNAPSHOT_SELFTEST 宏包裹（`snapshotSelfTest` 导出仅自测构建
  暴露，+1=137；产面 136 导出门实测不变）。断言 18 项全过：默认构造
  AxElementSnapshotData→ElementSnapshotToNapi——ref/role 空串恒发、9 个
  optional 键全省、bounds=[0,0,0,0]、enabled=true/focused=false/
  default_action=false/editable=false、ownerPid=-1、actions=[]；FillAppInfo
  空 app→{pid:-1,bundle_id:null,name:null}。不触 AX 真句柄。
- 串尾：本批落地函数自带字面（"axh-"、键名、错误名表）均为既有面回落；本域
  无新增 __cstring/__cfstring 差额项（节区差未新增）。

## 九、与他域边界

- gongren（worker 类）：CaptureAppWorker/VerifiedWindowCaptureWorker 调用沿
  未触——BuildCaptureApp 切分仅动其同步宿主面，async 链调用点仅适配签名。
- rizhi（pip 控制器）：CopyPipVisibleScreenSnapshot 值返形改造触三调用点行
  （12796/13637/14307 邻域）——仅形态适配（`PipScreenSnapshot snap = …;
  snap.valid`），控制器逻辑零改动；探针 pip 族净 0 佐证。
- shuru（输入自由函数）/ghost 域函数体/muban2 尾模板：未触。
- muban（模板域）：optional\<CGWindowCandidate\>::operator= 结构性不可达项
  移交（§七）；新增 std 实例（vector\<AxElementSnapshotData\>::push_back(&&)/
  __throw_length_error、optional\<string\>::operator=）已自然回落无需登记。

## 十、限制与不可对齐登记（诚实面）

1. CollectMenuBarElements@0x32458 未拆：menubar 段与 collect 局部（mbBudget/
   els 同步计数/逐项闸）强耦合，净切需整段重排——下批快照域续作。
2. ResolveRef@0x42a00（528B）/ResolveKey@0x624c4（216B）/OwnerAtPointInSnapshot
   @0x6f5f0（892B）未收：ResolveRef=回调信息解析重构（多调用点）；ResolveKey/
   OwnerAtPointInSnapshot=ghost 域承载（ResolveKey 消费面在 focusRect
   ghostState 写入位，GhostOwnerAtPointInSnapshot 异名在位）。
3. optional\<CGWindowCandidate\>::operator= 结构性不可达（§七）。
4. λ 未收敛 2 枚（§六 CopyRequestedSurfaceById $_2 序位差/CopyPipVisibleScreen
   Snapshot $_0 无承载）。
5. CollectCaptureAppSnapshot 参2/参4 官方实义未定谳 [I]（形态位承载既有
   expectedBundle/requestedWindowId）。
6. FillAppInfo nil bundle/name→null（官方形）vs 旧稿 ""——运行时恒非 nil，
   探针不可观测（向官方形对齐，登记）。
7. BuildElement 形态位参（int/int*/time_point/el）未接官方 StoreToken
   idempotent 重注册链（elementAtPoint 预注册+AxhRef 序列不变，行为面等价）。

## 十一、本域 408 三态闭合表（收/让/豁全枚不悬空）

- **收（34）**：§三全表（CollectElementSnapshot/ElementSnapshotToNapi/
  CaptureSnapshotToNapi/CollectCaptureAppSnapshot/CollectAppSnapshot/FillAppInfo/
  BuildElement/StoreToken/AxElementSnapshotDataD2/AxAppSnapshotDataD1/
  AxAppSnapshotDataaSEOS0_/AxBatchRead::titleUIElement/AxBatchRead::children/
  SnapshotBoundsToNapi）+§四 riders 2（CopyPoint/CopySize）+§五 11+§六 λ 4
  （$_2/$_3+any_of×2）+§七 vector/AxElementSnapshotData std 实例 2+
  optional\<string\>::operator= 1。
- **让渡（9）**：CurrentDisplayFrames/SeedPosition/FlattenCursorArtPt/
  ScreenIndexForPoint/ClampPipBoundsToVisibleScreens/
  ResolveVerifiedFallbackSizeBeforeDeadline/RunAccessibilityProbe $_0/
  ResolveKey/OwnerAtPointInSnapshot（→ghost/pip/verified/muban 域，逐项锚在
  §四/§五/§十）。
- **未收敛登记（4）**：CollectMenuBarElements/ResolveRef/CopyRequestedSurfaceById
  $_2/CopyPipVisibleScreenSnapshot $_0/optional\<CGWindowCandidate\>::operator=
  （§十；5 项计）。
- 豁免维持：本桶 .cxx_destruct 48B/PublishGhostMove 324B/CuaCopy…344B 按任务书
  全局豁免/muban2 定谳不动。

## 十二、锚清单与演练（全部本会话实跑）

- 补丁：`batches/kuaizhao-batch14.py`（66 hunk 统一 diff base64 嵌入——diff 文本
  含三引号行；pristine md5=4142a42e…；哨兵 `[kuaizhao-batch14]`×14+hunk new 块
  全在场双判定防不完整应用）。
- V0 环境自检门：`env -i /usr/bin/xcrun --sdk macosx --show-sdk-path`→
  MacOSX26.2.sdk ✓；ODR tag 官方 106/我方 pristine 109→批后 113、双侧
  nqn210106=0 ✓（脚本 env_selfcheck 内置，不符退出 2）。
- V1 repo 锚验：`python3 kuaizhao-batch14.py <repo 生成器> --check` rc=0
  （state=pristine，repo md5 未变——并行域零漂移）。
- V2 生成：`python3 generate-mac-rebuilt.py` → 136/136/0；`--verify` 重生成
  LF 规范化逐字节一致（1,124,997B）。
- V3 构建：node-gyp configure + make → **0 error**（告警=存量族）；产物
  902,280B（pristine 883,960B，+18KB=值类型/三段函数体/自测宏块）。
- V4 导出面：require 双产物键集 136=136 逐键相等。
- V5 nm 收敛：nmdiff（c++filt 归一+滤 block_invoke/.cold）408/178,536B→
  **374/134,568B**；34 翻转/0 反转（清单 diff 逐枚核对留档
  /tmp/batch14-kuaizhao/missing-{pristine,final2}.txt）。
- V6 双 addon 探针：probe-matrix-v2 Finder 650，pristine×2 + 批后×5 轮，
  618 叶净新增 0/改变 0。
- V7 装载自测：宏构建 137 导出，snapshotSelfTest 18/18 PASS。
- V8 二次应用：fresh 副本应用→与沙箱施工稿**逐字节一致**（diff -q 空）；重复
  应用 rc=3；已应用 --check rc=0；篡改锚 --check rc=2。
- V9 安全面：全程未真实注入/未触剪贴板/未真实画窗截屏（探针只读+死 pid/垃圾参）；
  repo 侧仅写交付物两件。

## 十三、移交登记

1. muban 域：optional\<CGWindowCandidate\>::operator= 双参 mangling 可达性定谳
   （§七）；新增 std 实例的显式实例化登记面无需（自然回落）。
2. 快照域下批：CollectMenuBarElements 净切+ResolveRef 回调解析重构+
   BuildElement StoreToken 链形态位接线。
3. rizhi/gongren：CopyPipVisibleScreenSnapshot 三调用点形态适配回执（§九）；
   CaptureAppWorker 调用沿签名适配回执。
4. 台账：ODR tag 我方计数 109→113（健康世系内增长，源于本批新增 std 实例），
  建议台账补记。
