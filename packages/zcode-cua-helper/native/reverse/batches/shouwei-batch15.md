# 形态收尾域·批次 15 台账——shouwei-batch15（2026-11-22）

施工域：`packages/zcode-cua-helper/native/reverse`（repo 原件零触碰，全部改动以
batch ops 编码；沙箱副本施工+双侧实测后回写交付物两文件）。
度量口径：全批冻结 v2（/tmp/batch15-inventory/nmdiff15.mjs，方案师 2026-11-22
预置修复并冻结，canonM/canonD 本域未改一字——只复跑核对）。

## 〇、冻结基线复跑核对（任务书移交项）

| 项 | 任务书预置 | 本会话复跑（repo 产物 ax_native_mac.node，965,928B） | 一致 |
|---|---|---|---|
| official-only | 220 枚 / 69,756B | 220 枚 / 69,756B | ✓ |
| ours-extra | 254 枚 / 74,512B | 254 枚 / 74,512B | ✓ |
| form-diff（ttjoin） | 13 | 13 | ✓ |
| os_log 站 | 官方 13 / 我方 9 | 13 / 9 | ✓ |

v2 修复 8 枚归位证据（复跑核对，非照抄）：
- 3 枚=DroraBgInputOp/DroraBackgroundInputRequest 映射（canonD 我方改名类型归
  一）：我方 `QueueBackgroundInput(Napi::CallbackInfo const&, DroraBgInputOp)`
  t@0x510c4、其 `$_0::operator()(char const*)` t@0x51fe0、
  `DroraBackgroundInputRequest::~D1` t@0x526ac——nm 实测在位同形参面，映射后
  与官方同 canon；
- 5 枚=IZ<nn> bump（ObjC 字面模板参 `IZ59-[ZcPipController
  simulateSyntheticAdmissionTimeoutFencing]E17QueueBlockerState` c++filt 不解
  致 v1 canonM 长度前缀 bump 不可达的假缺）：官方 t 族 0x7e410/0x7e434/
  0x7e484/0x928d4/0x928e4/0x92904/0x9292c，我方 `IZ62-[DroraPipController…]E17
  QueueBlockerState` 同族在位（0xc5b0-0x943c8），bump（Zc→Drora +3，59→62）
  后 canon 对上。

## 一、①a muban2 尾巴 5 枚 unexported（mechanical 定谳）

binding.gyp `OTHER_LDFLAGS` 补 5 名（`-Wl,-unexported_symbol,<mangled>`）：
`Napi::details::vf_number<double>::From`（官方 t@0x28628）、`<int>`（t@0x29090）、
`<uint>`（t@0x2bee0）、`<uchar>`（t@0x70adc）、`Napi::Object::Set<std::string>
(char const*, …)`（官方 t@0x2d694）。5 枚均我方显式实例化发射 T、官方 t——
链接级局部化（muban2 探针先例机制），实测 5 枚全部翻 t。[T]

## 二、①b 8 枚恢复官方 T——机制双侧实测定谳

### 机制实验记录（本会话沙箱实测，全部 [T]）

| 机制 | 实验 | 结果 |
|---|---|---|
| 类外纯声明加 visibility 属性 | t.cc 重声明 `OnAsyncWorkExecute` | **不可达**：`-Wout-of-line-declaration`（类外成员声明必须为定义）+`-Wignored-attributes` |
| 重定义带属性（inline ODR 双定义） | t2.cc | **不可达**：redefinition error |
| 模板显式实例化带属性 | t3.cc：`template __attribute__((visibility("default"))) …CallbackData<…>::Wrapper` | **可达**：发射 T（后因撤 flag 不再需要） |
| 成员 visibility("default") 属性 | 真实构建 .mm 内 Tick 加属性重建 | **不可达**：仍 "weak external automatically hidden"→链接后 private external（t）——真实构建存在压过显式属性的 inline-hidden 机制（与 noinline 复现实验 t7 同象） |
| 撤 -fvisibility-inlines-hidden | 沙箱 binding.gyp 删行重建 | **可达**：Napi 5 枚（OnAsyncWorkExecute T@0x2a744/OnAsyncWorkComplete T@0x2a75c/CallJS T@0x417a4/Wrapper T@0x52228/default_finalizer T@0x5229c 对齐位）全部恢复 T；副作用=过翻 12 枚（见 ①a 名单后半） |
| 类内定义→类外定义 | t8/t10 系+官方 nm -m 对照 | **可达**：官方 Tick/MoveTo/SampleAtDistance 为 external **非 weak**（=官方源码类外非 inline）；我方类内 inline 副本 weak+automatically hidden。类外定义手术（C1SYM12 SnapTo 同款）后我方三枚 external 非 weak T |

### 落地

- **撤 flag**：binding.gyp 删 `"-fvisibility-inlines-hidden",`（muban2-batch14.py:20
  所加）；被过翻的 12 枚（IsNumber/IsString/IsUndefined/IsNull/IsBoolean/IsObject/
  Utf16Value/vf_utf8_string::From/vf_number<bool>::From/String::New(string)/
  Error::New(string)/vector<tuple…>::emplace_back——官方全 t）入 unexported 名单
  保持 t。muban2 台账「附带翻转 17 枚」=本 12 枚+①a 5 枚，账面闭环。
- **ghost_motion 3 枚类外定义**：`CubicBezier::SampleAtDistance`（官方 T@0x70f1c）、
  `CursorMotion::MoveTo`（T@0x7135c）、`CursorMotion::Tick`（T@0x71688）——类内
  声明化+类外定义（体=类内原文零逻辑改动；SampleAtDistance 挂 CubicBezier 家族
  C1SYM12 定义区，MoveTo/Tick 挂 SnapTo 前）。大括号配平提取（cut_fn），锚=
  三签名行+两插入锚（`Vec2 CubicBezier::PointAt(…) const {`、`void
  CursorMotion::SnapTo(…) {`，各计数=1）。

改后全量复测：form-diff 13→**0**（零新增、muban2 已收敛面不回翻——29 枚旧名单
全数保持 t）。[T]

## 三、② Set×2 ours-extra 消除

现状：`Set<Napi::Number>(char const*, …)` t@0x19228（172B）与
`Set<Napi::String>(uint32_t, …)` t@0x50fa4（288B），官方 Set 族 21 形（双侧
`nm -p | grep Object3Set` 全量对照）无一对应。

### 调用点改造（生成器 ops）

| 类别 | 计数 | 改写形 |
|---|---|---|
| 单行 `.Set("name", Napi::Number::New(env, expr));` | 123 | `.Set("name", (double)(expr));`（Set<double> 官方 0x284b4 在位；统一 (double) cast 防 Rgba8 分量等窄类型推导出官方没有的 Set<uchar>/Set<float> 新形） |
| info.Env() 变体（:19802-19803 域） | 2 | 同上 |
| c_str() 拼接名（glideShort/glideLong 自检 8 键） | 8 | `.Set((w + "lit").c_str(), (double)(…));` |
| 跨行（original_frontmost_pid/minVisibleChannel/maxVisibleChannel）+变量名（emitMetric `r.Set(key, v)`，v 已 double） | 4 | 精确锚合并改写 |
| python 生成模板 `_geometry_lines` | 1 | f-string 内 `Napi::Number::New(env, {v})`→`(double)({v})` |
| 数组下标 String 放置（AxActionNamesArray/actions lambda/MissingSymsArray append） | 3 | `napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, …))` 官方直调形 |

数组三处走直调形的依据 [S]：官方 Set 族 uint 形仅 `Set<Object>(uint)`
（`__ZNK4Napi6Object3SetIS0_EEbjRKT_`），官方 BuildElement（0x3cf64-0x3e21c）
字段/数组放置均为 `vf_*_From`+`napi_set_named_property`/`_napi_set_element`
直调（Set 模板全内联不外联，0x3d390/0x3d458 实测）；我方 MissingSymsArray 的
官方同源面（生成器 :7951 注释引 0x5495c-0x54db4）同为 get_array_length+
set_element 直调 append；改 std::string 直赋曾实测新冒 `Set<std::string>(uint)`
t（官方亦无此形，中间态实测登记），直调形绕开 Object::Set 模板 uint 形实例化
后收敛。行为等价 [I]：`Object::Set(uint32_t, Value)` 的实现即 `napi_set_element`
（napi-inl.h 模板定义），返回 bool 均被丢弃。

**改后实测**：双侧 `nm -p | grep Object3Set | sort` **逐形 diff 为空**
（SET-FAMILY-IDENTICAL，21 形）。[T]

## 四、③ LogEmptyCaptureDiagnostics 形参 int64_t→long

生成器 :2245 `int64_t childrenCount` → `long childrenCount`（官方
`__ZN12_GLOBAL__N_126LogEmptyCaptureDiagnostics…7AXErrorlP…` t@0x32910 vs 我方
`…7AXErrorxP…` t@0x61850——mangle `x`（__int64_t 扩展整型）→`l`（long））。
832B 形差归一（nmdiff official-only 220→219 的 -1 即此枚 canon 归位）。[S/T]

## 五、④ os_log 站 9→13（applyQueued 2→6）

官方 applyQueuedInteractionForGeneration:visibilityEpoch:（0x7b53c-0x7bd64，
cold.1-6@0x9377c-0x938cc）反汇编逐站解构 [S]：

| 站 | 官方 | 语义位置 |
|---|---|---|
| ① id_generate | 0x7b5ac→cold.1 | t0=now 后、锁前，无 enabled 门；spid（x21）供 5 emit 共用 |
| ② emit#1 | 0x7b5b4-0x7b61c | 锁前无条件（进函数即发） |
| ③ emit#2 | 0x7b720-0x7b780 | 锁内 epoch 双查失配→unlock 后 emit→ret |
| ④ emit#3 | 0x7b9c4-0x7ba20 | 主守卫失败/零位移汇合（0x7b810-0x7b81c b.eq；dx/dy 全零入此） |
| ⑤ emit#4 | 0x7ba58-0x7bab4 | panel 未挂（0x7b820 cbz w24）→emit→failInteractionMonitor 0x7bbac |
| ⑥ emit#5 | 0x7bae8-0x7bb48 | frame 应用完成汇合 0x7bac4（SetPublishedBounds 后、wait 日志前） |

我方按官方分支语义落位 6 站（Q1-Q4 四编辑点；rizhi-batch14 单站面退役；每站
`PipSignpostLog()` 内联 guard 惰性载入=rizhi 落地形态）。行为面申报：emit 站
增加=signpost 观测面向官方对齐（任务书放行项）；wait 日志/早退路径等既有行为
零改动（探针净差 0 兜底）。

**改后实测** [T]：
- `otool -tV | grep -c 'symbol stub for: _os_log_create'`：官方 13 = 我方 **13**
  （批前 9）；
- applyQueued cold.1-6 逐站在位（我方 0x73738-0x73888 vs 官方 0x9377c-0x938cc，
  站间距同构 0x48/0x40）；
- 主体 emit impl bl 计数 3 vs 官方 5=编译器 tail-merge 相同参数调用块所致
  （guard 载入站 6 个独立在位不受影响）——登记形态差，不在站数口径内。

宿主名差 1 站（官方 `startWithVerifiedWindow:` vs 我方
`startVerifiedPersistentStream`）维持 objc-pip 豁免不改（任务书指令）。

## 六、锚清单（shouwei-batch15.py 全量，全部计数=1 断言）

生成器（TARGET=argv[1]）：
1. `int64_t childrenCount, std::string *out) {`（③）
2. `  void SampleAtDistance(double d, Vec2 *pos, double *heading) const {`（①b 剪切，cut_fn 配平提取）
3. `  void MoveTo(double x, double y, double h, const MotionParams &p) {`（①b）
4. `  void Tick(double dt, const MotionParams &p) {`（①b）
5. `Vec2 CubicBezier::PointAt(double t) const {`（①b 插入锚）
6. `void CursorMotion::SnapTo(double x, double y, double h) {`（①b 插入锚）
7. python 模板行 `_geometry_lines`（②）
8. 数组 String 三处原文（②：names[i]/d.actions[i]/a.Length()）
9. 跨行/变量名四组精确文本（②）
10. Q1-Q4 四段 applyQueued 原文（④）
11. 正则计数基线：Set(Number) 单行未应用态 **124**（含模板行 1）/apply 实改 123、
    info.Env 变体 2、c_str 名 8——计数漂移即退 2 重对锚

binding.gyp（os.path.dirname(TARGET)/binding.gyp，muban2 惯例）：
12. `"-fvisibility-inlines-hidden",` 整行（撤 flag）
13. 末元素行 do_rehash（17 枚 unexported 插入点；原末行无尾逗号→补逗号再插，
    插入尾行去逗号——JSON 有效性 `json.load` 验证）

哨兵：`# [SHOUWEI15-APPLIED] …`（生成器尾部 append）；半应用（gen/gyp 单侧
已应用）退 2。

环境自检：SDK 世系 libc++ nn200100（显式实例化发射 B8nn200100 tag 编译实测，
muban2 同款门）。

## 七、演练记录（验收沙箱 /tmp/batch15-accept*，全部 [T]）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 未应用 --check | `python3 shouwei-batch15.py generate-mac-rebuilt.py --check` | 锚就绪，rc=0 |
| 应用 | 同上（无 --check） | 应用完成（123+2+8+数组×3+跨行×4+Q×4+类外×3+③+撤 flag+17 unexported），rc=0 |
| 已应用 --check | 同上 | 已应用，锚完整，rc=0 |
| 重复应用 | 同上 | 哨兵在位跳过，rc=3 |
| 半应用检测 | 删生成器哨兵保留 gyp | FAIL 半应用状态，rc=2 |
| 生成 | `python3 generate-mac-rebuilt.py` | **136 exports, 136 implemented, 0 validators, 0 placeholders** |
| 构建 | node-gyp configure + make Release | 0 error，950,616B |
| form-diff | ttjoin.mjs 双侧 | **0**（批前 13；零新增） |
| os_log 站 | otool -tV grep _os_log_create | **13 = 13**（批前 9v13） |
| Set 族 | nm -p Object3Set 双侧 sort diff | **逐形一致**（21 形） |
| nmdiff15（冻结 v2） | nmdiff15.mjs | official-only 220→**219**（-1=③归位）；ours-extra 254→**252**（-2=②消）；69,756→68,924B / 74,512→72,896B |
| 探针 | probe-matrix-v2.mjs（Finder pid=650，off×3+new×3） | 净差 0：基线既有差（29 only/1005 value-diff，repo 第八十四轮产物同集）零新增，fresh-in-batch=0；new 自身三轮 IDENTICAL |
| 确定性 | 第二份基线副本应用后 cmp | 生成器+binding.gyp **逐字节一致** |

## 八、移交登记

- 本域不改 canonM/canonD（冻结纪律）；8 枚归位证据见 §〇。
- 剩余 ours-extra 252/official-only 219 面：napi-template 17（AsyncWorker ctor
  豁免等）、host-cabi 46（C-ABI 豁免面）等维持 adjudicated228.tsv 裁定。
- 主体 emit impl bl 3v5 tail-merge 形态差（§五）登记不处置。
- 我方产物 ax_native_mac.node（sha 第八十四轮 89a91557）未动——本批改动待整合员
  运行 batch 后升第八十五轮钉扎。
- build-cua-helper-app.mjs 未触碰（施工域禁动）。

## 九、安全纪律

不真实注入；不碰用户剪贴板；不真实画窗/截屏（探针组1-4=只读+非法参数 thrown
形态）；repo 生成器/binding.gyp 原件零触碰（沙箱施工，改动以 batch ops 编码）；
严禁注水（全部 ops 有官方对照证据或行为等价论证）。
