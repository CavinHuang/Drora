# 批次 13 · MUBAN 模板外联域 —— muban-batch13.md（2026-11-22）

执行：MUBAN 模板外联实验专员。假说=官方 5 个 .mm 多 TU 编译下 std/Napi 头模板实例
以 linkonce_odr 弱符号外联发射、ld 去重后留 t；我方单 TU -O3（node-gyp Release 实测
flag，非 -Os）全内联后未引用弱副本被丢弃。实验从单 TU 复刻外联形态，**四机制全部
实验实证**，失败面逐类登记结构性天花板（含两轮失败实验的完整记录）。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B，只读）
- 补丁：`batches/muban-batch13.py`（generator 尾部块 + binding.gyp 旗 + **环境自检**；
  `--check` 三态；TARGET=argv[1]，binding.gyp=同目录推导；重复应用退出 3、已应用
  `--check` 退出 0、锚坏/环境前提不符退出 2）
- 沙箱：/tmp/batch13-muban/packages/.../reverse（主实验）+ /base（pristine 对照）+
  /verify（二次应用演练）；node=Volta 24.14.0，node-gyp=repo node_modules

## 一、机制发现（本轮最大产出：官方编译形态实证）

1. **官方 ODR tag=nn200100 ⇒ 官方多数 TU 以无 C++ 异常形态编译** [S]
   libc++ `_LIBCPP_ODR_SIGNATURE = HARDENING_SIG+EXCEPTIONS_SIG+_LIBCPP_VERSION`
   （SDK `__config:483`）。官方全量 **106 个 `B8nn200100`、0 个 `B8ne200100`**
   （nm grep 实证）：n=none hardening、**n=no exceptions**、200100=libc++ 20.1.0
   ——与我方同 libc++ 世代；唯 C++ 异常开关不同（我方 ne=exceptions on）。
   官方同时有 `___gxx_personality_v0`(U)+`___clang_call_terminate`(t)+
   `___cxa_begin_catch`(U)（b1-compiler-batch11 已对齐面）⇒ ≥1 TU 异常开——
   **官方=多 TU 混编（libc++ 承载 TU 无异常、@try 承载 TU 有异常）**。
2. **-U__cpp_exceptions 保留编译器 EH、仅 libc++ 走无异常路径** [E]
   单 TU 不能混编；`_LIBCPP_HAS_EXCEPTIONS` 由 `__cpp_exceptions` 特性宏驱动
   （`__configuration/language.h:45`，不可预定义重载）。`-U__cpp_exceptions`
   实测：tag 变 `B8nn200100`（逐字节=官方）；`std::__throw_length_error` 自由
   函数走 `::abort()` 桩（`stdexcept:242`）内联进成员体→成员独立发射、自由
   函数不外泄=官方同形（官方 0 个自由 __throw_* t/U）。我方 2 处 C++ try/catch
   与 6 处 @try/@catch 编译不受影响（编译器 EH 仍开，b1 EH 符号面保持）。
3. **成员级显式实例化可强制外联发射，且不做访问检查** [E]
   `template void std::__1::vector<unsigned int>::push_back(unsigned int const&);`
   实测发射 `t __ZNSt3__16vectorIjNS_9allocatorIjEEE9push_backB8nn200100ERKj`
   （=官方逐字节）。**private 成员亦可**（`vector<unsigned int>::__throw_length_error()`
   private static，probe4 实测发射）。类级 `template class vector<unsigned int>;`
   在 libc++ 20.1 `_LIBCPP_EXCLUDE_FROM_EXPLICIT_INSTANTIATION` 下**零发射**
   （probe5）——成员级是唯一精准工具。
   **可靠发射边界**：显式实例化可靠发射=我方源码已使用（已隐式实例化）的成员；
   未使用成员弱副本仍被丢弃（probe10：`operator=` 孤立可编译零发射；真实 TU 中
   `vector<AxSurface>::operator=(&&)`、`shared_ptr<diag>::operator=`、
   `__hash_table<PP>::erase` 均编译过但不发射）。
4. **析构 D1-only / 构造 C1-only 强制两难**（多机制实测，见 §四 ceiling）
   官方析构全 D1（0 D2）、构造全 C1；我方基线 43 D1/0 D2 同纪律。
   显式析构实例化发 D1+D2 对（probe3/probe11）；used 全局对象 atexit 可发 D1-only
   （probe7）但默认构造空容器被 -O3 GlobalOpt 零折叠（'b' 段无动态注册→不发射，
   round1 实测），带元素的注入又引 emplace 机器污染（round2 实测回退）。
5. **非模板 inline 头成员用取地址 odr-use** [E]
   `__attribute__((used)) bool (Napi::Value::*const k)() const = &Napi::Value::IsUndefined;`
   实测发射官方同形 t。`__murmur2_or_cityhash` 为部分特化类成员，成员级显式实例化
   不可用（编译实证），取地址表收敛。

## 二、收敛度量（nm t/T、滤 block_invoke/.cold、c++filt 长度前缀感知归一 Zc→Drora）

| 口径 | official-only | ours-extra | 尺寸 |
| --- | ---: | ---: | ---: |
| 批前基线（pristine，当前环境） | 504（std 130/napi 4/funcc 51/lambda 24/host 295） | 344 | 879,096B |
| 中间角①：+SDK 钉扎+-U（无块） | 454（std 76/napi 19） | 267 | 875,496B |
| **补丁后（+显式实例化块）** | **428（std 66/napi 4/host 283）** | **267** | **882,472B** |

- 总收敛：official-only **−76**（std 模板实例 −64、Napi −15、host −12[随 tag 链回落]），
  ours-extra **−77**（tag 对齐使我方 ne-tag 旧 extras 转为官方同形收敛/ne→nn 归位）。
- 体积：+3,376B=旗 −3,600B（abort 桩比 throw 路径小）+块 +6,976B（外联函数本体
  60 std+15 napi 成员+取地址表数据 144B/13 指针）——**增量全部来自外联函数本体与
  指针表数据，零重复代码**。
- 行为探针 probe-matrix-v2（Finder pid 650 活靶，同刻交替 off×4+rb×4+base×2）：
  **净新增差异 0**（rb-off 差集与 base-off 差集逐叶全同 1034=1034，net_new=0
  net_gone=0）。基线对官方的 1034 叶稳定差（capture_meta.elements=10 vs 1、
  text_preview、keys 序）为**基线既有面**（pristine 对照实测同值；Finder 窗口状态
  族，批次 12 为 628 叶口径/2 novel——环境状态差，非本批引入，移交登记 §六）。
- 二次应用演练（/verify fresh pristine）：apply→generate→**src/ax_native_mac.mm
  与主沙箱逐字节一致**→构建 136 exports/0 placeholder→nm 面逐项一致（排序 diff rc=0）
  →重复应用 exit 3→已应用 --check exit 0→生成器 `--verify` 门通过（补丁后生成器
  与 src 逐字节一致）。产物 .node 间 16B 差=调试段源目录路径长度（gdwarf-2 嵌入
  路径），非代码面；同目录两次构建间 81B 差=LC_UUID/签名非确定段（macOS 链接器），
  符号面/尺寸一致。

## 三、落地清单（补丁内容）

### A. binding.gyp（mac target xcode_settings.OTHER_CFLAGS）
`-U__cpp_exceptions`、`-Wno-builtin-macro-redefined`、`-isysroot <!(xcrun --sdk
macosx --show-sdk-path)`（gyp 命令替换探测=可移植钉扎，实测 resolve Xcode 26.2 SDK）。

### B. 生成器尾部显式实例化块（MUBAN13_BLOCK，Init 部件前）——std 22 项
vector\<uint\>::push_back(const&)+__throw_length_error；vector\<int/ull/uchar\>::
__throw_length_error；vector\<string\>::push_back(const&/&&)+__throw_length_error；
vector\<pair\<int,ull\>\>::__throw_length_error；vector\<AxSurfaceSnapshotData/
GhostProbeEntry/GhostScreenWindow\>::__throw_length_error；basic_string\<char\>::
__throw_length_error+__throw_out_of_range；u16string（basic_string\<char16_t\>）::
__init_copy_ctor_external/__throw_length_error/append(ulong,char16_t)/push_back；
`__hash_table<int,...>::__emplace_unique_key_args<int,int>`。

### C. Napi 模板成员显式实例化 5 项
`Napi::Object::Set<std::string>(char const*, string const&) const`；
`Napi::details::vf_number<double/int/unsigned char/unsigned int>::From`。

### D. 取地址 odr-use 表 13 项（`__attribute__((used))` 常指针）
`__murmur2_or_cityhash<ul,64>::operator()`（部分特化成员）；`std::__throw_bad_
function_call`；`Napi::Error::New(env,string const&)`；`Napi::String::New(env,
string const&)`；`Napi::String::Utf16Value`；`Napi::Value::IsUndefined/IsNull/
IsNumber/IsObject/IsString/IsBoolean`；`vf_number<bool>::From`；`vf_utf8_string::From`。

## 四、结构性天花板登记（不可外联模板类别，逐类实证）

1. **λ 类型模板参（不可命名）12 项**：`std::function<bool()>::function<$_0>`×3、
   `any_of<..., $_0>`、`Napi::details::CallbackData<$_0>::Wrapper`、
   `ThreadSafeFinalize<void,$_1>::Wrapper`、`ThreadSafeFunction::CallJS 内 λ
   operator()`、`__call_once_proxy<tuple<$_0>>` 等——lambda 闭包类型在函数外不可
   命名，成员级实例化语法不可达；随宿主分解差（xuming/lambda 域）部分回落。
2. **类型缺失（宿主域依赖）约 19 项**：AxElementSnapshotData/AxCaptureSnapshotData/
   GhostWindowOwner/VerifiedWindowWaitState/Entry/SyntheticFocusLedger/
   WorkerAdmissionLease（×5：shared_ptr ctor/dtor+__shared_ptr_pointer 三件套）/
   SyntheticFocusGuard（make_unique×2，我方为栈态 DroraSyntheticFocusGuard）/
   CGWindowCandidate（我方名 DroraCGWindowCandidate，xuming 续名依赖）。
3. **ARC 形态（MRC 不可达）6 项**：`vector<__strong ZcPipController*>` insert/
   ~vector/__throw_length_error、`__split_buffer<__strong …>` dtor、
   `vector<CALayer* __strong>` __append/__throw_length_error——`U8__strong`
   mangling 仅 -fobjc-arc 产生（probe8：MRC 下显式 __strong 修饰符不入 mangling）；
   我方 MRC 为历批有意分歧（注册表/会话 CFRetain 语义），翻 ARC=行为面。
4. **未使用容器形态（宿主结构依赖）约 14 项**：vector\<tuple\<十参键序记录\>\>、
   vector\<unique_ptr\<GhostGroup\>\>×3、make_unique\<GhostGroup\>+unique_ptr::
   reset（我方 GhostGroup 按值存 map）、unordered_map\<string,ushort\> 全家族
   （pair\<string const,ushort\>::pair\<char[N],int\>×10+find/emplace/ctor/dtor+
   __hash_table dtor/__do_rehash——官方键名→码表 vs 我方解析器）、unordered_set
   \<string\>、map\<int,vector\<string\>\> 家族（我方=\<int,vector\<ull\>\>）、
   `remove<wrap_iter<string*>>`（我方用 remove_if）、`optional<string>::operator=`
   （optional\<string\> 未用）、shared_ptr\<VerifiedFallbackWindowQueryResult\>/
   \<const unordered_map\<ushort,pair\<ushort,bool\>\>\> dtor、`vector<__AXUIElement
   const*>`（我方非 const）、vector\<ghost_geometry::DisplayFrame\>×2（类型仅注释
   存在）、vector\<ghost_motion::Vec2\>（类型在、vector 形态未用）。
5. **D1/C1-only 强制两难 4 类** [E]：(a) 显式析构实例化=D1+D2 对发（官方 D1-only，
   我方 43 D1/0 D2 纪律）；(b) used 全局空对象被 GlobalOpt 零折叠不发；(c) 空元素
   +空 deleter shared_ptr 控制块伴发 `__shared_ptr_pointer<λ>` 三件套（+3/型）；
   (d) vector\<uchar\>(n,v) C1 强制=全局对象伴发官方没有的 ~vector D1（+1 换 +1，
   round3 弃，该 C1 实由 -U 后真实使用自然收敛）。受影响：shared_ptr dtor 已由真实
   全局 atexit 自然收敛（无需强制）；剩余 shared_ptr\<VFQR\>/\<const umap\> dtor、
   array\<PreparedMousePair,4\>::~array（trivial dtor 无 atexit 路）、
   __split_buffer\<GhostProbeEntry\>::~__split_buffer。
6. **弱副本丢弃启发式 3 项**：`vector<AxSurface>::operator=(&&)`、`shared_ptr<diag>
   ::operator=`、`__hash_table<PP>::erase(const_iterator)`——显式实例化编译通过但
   未使用成员弱副本被优化器丢弃（probe9b 孤立可发、probe10/真实 TU 对照实证）；
   硬凑使用=行为面，不造假。
7. **工具链 libc++ 头版本差 1 项**：`u16string::__shrink_or_extend`——真实构建链
   （node-gyp make→`c++`）当前解析 CommandLineTools SDK（string 头无此成员，
   grep 实证）；Xcode 26.2 SDK 有（探针可发）。跨环境不可移植，不落地。

## 五、环境事件登记（超出本域、移交关键）

**2026-11-22 01:35 CommandLineTools 自动更新装 MacOSX26.5 SDK（libc++ 210106）**：
`/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk` 符号链接 mtime 实证；node-gyp
make 的 `c++` 此后解析 CLT 26.5（`printf|c++ -E` 实证输出 CLT 路径），ODR tag 变
`nqn210106`——本批所有 tag 对齐收敛失效且净负（实测 504/344 vs 钉 SDK 428/267）；
**pristine 构建尺寸也从 878,632B（批次 12 旧环境）漂到 879,096B**——批次 12 基线
产物 sha（第八十二轮钉扎于 build-cua-helper-app.mjs）在当前环境重建将漂移。
补丁对策=§三A 的 `-isysroot <!(xcrun --sdk macosx --show-sdk-path)`（xcode-select
指 Xcode 时 resolve 26.2/libc++ 200100）+ 补丁脚本内置环境自检（探测 TU 编译后
验 `push_backB8nn200100` 在位，不符退出 2 并提示钉 SDK）。
**移交整合员**：repo 官方构建链（build-cua-helper-app.mjs）需统一 SDK 钉扎决策
（第八十三轮 sha 升级时处理），本补丁的 gyp 级钉扎与链路级钉扎需一致。

## 六、与他域边界

- 基线对官方 1034 叶探针差（capture_meta.elements/text_preview/keys 序）为既有面
  （pristine 对照同值），非本批引入——Finder 窗口状态族，移交 parity 复测批次。
- host 295 项（普通函数真缺失/分解差）归 xuming 续名域与后续实现批；funcc 51
  （__func/__shared_ptr_emplace 克隆）与 lambda 24 归 lambda 域。
- `binding.gyp` 首次由本域改动（OTHER_CFLAGS+SDK 探测）；win target 未动。

## 七、安全声明

全程未真实注入输入、未触碰剪贴板、未真实画窗/截屏写盘（探针仅 probe-matrix-v2
组 1-4 安全分类：参数校验/只读活链/只读状态机/非法参形态）；repo 侧仅写交付物两件：
`batches/muban-batch13.py`、本 .md；repo 生成器与 binding.gyp 未直接触碰（补丁
--check 132…本批 2 锚+环境自检全 applicable，主会话验收后自行应用）。

## 八、限制（如实）

1. tag 对齐依赖 libc++ 200100 世系 SDK（官方构建世代）；未来官方新版本换 libc++
   世代时 tag 段随之变，本批 flag 前提需复核（补丁自检会拦）。
2. 884→882,472B 间尺寸多次变动=实验轮次回退（round2 污染弃用）；最终口径以本表为准。
3. `__cpp_exceptions` -U 属编译形态实验（官方多 TU 混编的单身分逼近）；若后续批次
   取证到官方确切 TU 级 flag 配置，应替换为同构形态。
