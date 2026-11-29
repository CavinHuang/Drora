# 批次 14 · MUBAN 模板发射域第二批 —— muban2-batch14.md（2026-11-22）

执行：MUBAN 模板发射专员（施工1·模板发射）。任务四件+勘误一件，**全部零行为改动**
（仅符号发射形态；探针三轮交替净差 0 实证）。四轮编译错误+一次类型拼写修正后收敛，
失败面逐类登记天花板。

- 官方基准：`/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer Use.app/
  Contents/Resources/ax_native.node`（3.19.1，1,088,928B，只读；nm/objdump 只读取证）
- 补丁：`batches/muban2-batch14.py`（generator MUBAN2_BLOCK+CuaCopy 手术×2+binding.gyp
  CFLAG/LDFLAGS；`--check` 三态：就绪=0/锚坏或环境不符=2/已应用=0、重复应用=3；
  环境自检=batch13 同款 tag 自检，不符退出 2）
- repo 现基线：generator md5 `4142a42e1174859e38dd08bbd9242d9a`（19,512 行，批次13 已应用态；
  `M` 状态为整合员应用 batch13 的既有改动，本域全程未触碰 repo 生成器/binding.gyp——
  写 repo 前对 repo 生成器重跑 `--check` =「锚就绪」rc=0 验锚通过）
- 沙箱：/tmp/batch14-muban2/packages/.../reverse（主实验，五轮构建）+
  /tmp/batch14-muban2/verify（交付物全流程演练：fresh pristine→apply→generate→build）

## 一、机制发现（本轮新增实证，均本会话实验）

1. **取地址 odr-use 跨越 probe10 边界** [E]：匿名 ns 内 `__attribute__((used))`
   常指针表（batch13 §三.D 形态）对**源码未使用的类型家族成员**亦可靠保活——
   数据重定位使优化器不可丢弃。9 枚哈希表成员（820B 的 `__emplace_unique_key_args`
   等）+ erase/assign/make_unique 等全部落地。probe10「未使用弱副本被丢弃」的结论
   仅适用于**显式实例化路径**；取地址路径无此限制（`__hash_table<PP>::erase`
   probe10 弃→本批取地址落地 t，双重实证）。
2. **显式实例化对 std 作用域未使用类型亦可发射** [E]：`vector<unique_ptr<GhostGroup>>`
   /`vector<ghost_motion::Vec2>`/`vector<tuple<十参>>` 的 `__throw_length_error` 与
   `__hash_table::__do_rehash<true>`（三族）源码零使用，显式实例化全部发射（t 形带
   tag）。probe10 三个不发射案例（vector\<AxSurface\>::operator= 等）均为**匿名 ns
   类型依赖**——单 TU 内化后可丢；std 外部类型无此限制。**对 batch13 §一.3
   「可靠发射面=我方源码已使用成员」的修正**：可靠面=外部 linkage 类型（std/Napi），
   或任意类型+取地址路径。
3. **private 成员双路径分野** [E]：取地址**做访问检查**（`__do_rehash`/
   `__on_zero_shared(_weak)`/`__throw_length_error` 全部 private，取地址编译错实证）；
   显式实例化**不做访问检查**（batch13 probe4 先例+本批 8 枚 private 成员落地）。
4. **__hash_table 直拼类型三坑** [S+T]：①节点参= `__hash_node<HV, void*>`
   （allocator 的 void_pointer；mangling 中 `void` 与 `void*` 同编码 `Pv`，拼写错
   `void` 时报「could not match pair<__hash_iterator<__node_pointer>,…>」）；
   ②`__unordered_map_hasher<K,Cp,_Hash,_Pred,b>` 与
   `__unordered_map_equal<K,Cp,_Pred,_Hash,b>` **参数序故意互换**（SDK unordered_map
   :706-709 源实证），equal 第 3 参=_Pred、第 4 参=**裸 `hash<K>`**（非 hasher 包装器
   ——真实 `unordered_map<int,vector<string>>` 探针对拍定谳，首轮错嵌 hasher 致 4 枚
   编译错+9 枚异型 EXTRA）；③`remove(const_iterator)` 返回 `__node_holder`
   （unique_ptr<node,__hash_node_destructor>）且 noexcept——decltype 推导免手拼。
5. **T≠t linkage 根因与修法** [E]：无 ABI tag 的内联头函数（Napi::Object::Set 族、
   u16string 三成员、`__hash_table` 无 tag 成员）默认 visibility 外联发射=全局 T；
   官方多 TU 隐藏可见性构建→ld 局部化=t（官方 std 作用域 T=0 复测）。修法分两路：
   - `-fvisibility-inlines-hidden`（binding.gyp CFLAG）：只翻**真实使用**的隐式实例化
     内联（附带翻转 17 枚=batch13 §三.C/D 落地面：IsX×6/New×2/Utf16Value/
     vf_number\<bool\>/vf_utf8_string/AsyncWorker::OnAsyncWorkExecute/OnAsyncWorkComplete/
     ThreadSafeFinalize::FWWC/CallJS/CallbackData::Wrapper/default_finalizer）；
     对显式实例化与未使用发射**无效**（探针 p_pragma.cc 实证）；
   - `-Wl,-unexported_symbol,<mangled>`×29（binding.gyp LDFLAGS，可重复）：链接级
     逐符号局部化，探针实证 T→t，覆盖任务②③全部 T 形发射。
   - `#pragma clang visibility push(hidden)` **无效**（可见性锁定于头文件声明处，
     探针实证三枚仍 T）。
6. **allocator\<const T\> 不可实例化** [E]：`__shared_ptr_emplace<const umap,…>` 的
   allocator 参必须非 const（libc++ static_assert "std::allocator does not support
   const types"）；官方 `make_shared<const T>` 形=首参 const+allocator\<T\>（非 const）。
7. **optional\<string\>::operator= 头版本形态差** [E]：我方 libc++ 20.1 为非模板
   defaulted 形（发射 `aSB8nn200100ERKS7_`），官方为模板形
   `operator=<const optional&, void>(const optional&)`（`IRKS2_vEERS3_OT_`）——
   探针 p_opt.cc 定谳，同 batch13 §四.7 `__shrink_or_extend` 类工具链头版本天花板。
8. **AsyncWorker::AsyncWorker(Env,char const*) 三路皆死** [E]：构造函数不可取地址
   （C++ [expr.unary.op]）；`Execute()=0` 抽象类（napi.h:2565）不可造全局对象；非模板
   不可显式实例化。used 全局派生类=加载期真实 Napi 注册+伴发匿名 ns 派生 ctor 符号
   （净污染）——登记天花板。

## 二、收敛度量（nm t/T、滤 block_invoke/.cold、c++filt demangle 归一 Zc→Drora）

| 口径 | 批前 | 批后 | 变化 |
| --- | ---: | ---: | ---: |
| 清单 /tmp/gap-inv14/missing-faces.txt（345 行） | 344 缺 | **302 缺** | **−42**（本域真收敛 42 枚/11,872B） |
| 节区差（official>ours 正向求和，otool -l） | 178,813B | **165,685B** | **−13,128B**（__text 154,204→142,288/except_tab 18,432→17,740/unwind_info 1,824→1,496/const 1,040→832） |
| 产物体积（沙箱同环境） | 883,960B | 908,504B | +24,544B（=42 枚发射体+指针表数据；verify 沙箱 908,520B，16B 差=gdwarf-2 源路径长度已知族） |
| 账外形态修（不计残差） | 20 枚我方 T vs 官方 t | **0** | −29（unexported 29）−17（inlines-hidden 附带） |

- 42 枚构成：ml40 子桶 25（含 3 枚 ctor/dtor 形态经显式实例化**级联白得**：
  `0x3a0b8/0x4b878/0x51b50` 节点 unique_ptr dtor——原判 dtor 天花板被 __do_rehash/
  __emplace 实例化链顺带收敛）+ napi 16 + CuaCopy 1。
- 清单陈旧行 1 枚：`ResolvedBoolPromise@0x41328`（repo 基线已在位 nm 实证 1 命中，
  非本域功，清单滞后于并行域合入）——已从收敛数中剔除。
- 台账 408 口径关系：408=盘点员批前快照（brief 分桶逐列），missing-faces.txt 为其
  后续状态（345 行，focus-input 33→14/lambda-clone 24→14 等并行域已消化差）——
  两者非同刻快照，如实登记口径差；本批以文件口径（brief 指定「清单以
  missing-faces.txt 为准」）计账。
- 行为面 [E]：probe-matrix-v2（Finder pid=650，三轮交替 off×3+new×3）**净差 0**
  （618=618 叶、仅new=0、仅base=0、值差=0）；node require 双产物 136=136 键序
  **identical**；加载正常。

## 三、本域三态闭合表（ml40 逐枚 + napi 17 + CuaCopy；mangled 名全列）

### A. 本域收敛 42 枚（25+16+1）

ml40 25 枚（发射路径：addr=取地址 / EI=显式实例化 / 级联；终态全 t）：

| # | 官方锚 | 尺寸 | 路径 | mangled |
| --- | --- | ---: | --- | --- |
| 1 | 0x397e8 | 336 | addr | `__ZNSt3__16removeB8nn200100INS_11__wrap_iterIPNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEENS9_EEET_SA_SA_RKT0_` |
| 2 | 0x39d84 | 820 | addr | `__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE25__emplace_unique_key_argsIiJRKNS_21piecewise_construct_tENS_5tupleIJRKiEEENSQ_IJEEEEEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeISB_PvEEEEbEERKT_DpOT0_` |
| 3 | 0x3a0b8 | 144 | 级联 | `__ZNSt3__110unique_ptrINS_11__hash_nodeINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS7_IS9_EEEEEEPvEENS_22__hash_node_destructorINS7_ISE_EEEEED1B8nn200100Ev` |
| 4 | 0x3a148 | 416 | EI+unexp | `__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE11__do_rehashILb1EEEvm` |
| 5 | 0x3a2e8 | 316 | addr | `__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE6removeENS_21__hash_const_iteratorIPNS_11__hash_nodeISB_PvEEEE` |
| 6 | 0x3c8d4 | 112 | addr | `__ZNSt3__110shared_ptrIN12_GLOBAL__N_124AxCaptureDiagnosticStateEEaSB8nn200100ERKS3_` |
| 7 | 0x45efc | 76 | EI | `__ZNSt3__120__shared_ptr_emplaceIKNS_13unordered_mapItNS_4pairItbEEENS_4hashItEENS_8equal_toItEENS_9allocatorINS2_IKtS3_EEEEEENS8_ISC_EEE16__on_zero_sharedEv` |
| 8 | 0x45f48 | 4 | EI | `__ZNSt3__120__shared_ptr_emplaceIKNS_13unordered_mapItNS_4pairItbEEENS_4hashItEENS_8equal_toItEENS_9allocatorINS2_IKtS3_EEEEEENS8_ISC_EEE21__on_zero_shared_weakEv` |
| 9 | 0x45f4c | 784 | addr+unexp | `__ZNSt3__112__hash_tableINS_17__hash_value_typeItNS_4pairItbEEEENS_22__unordered_map_hasherItS4_NS_4hashItEENS_8equal_toItEELb1EEENS_21__unordered_map_equalItS4_S9_S7_Lb1EEENS_9allocatorIS4_EEE25__emplace_unique_key_argsItJRKNS_21piecewise_construct_tENS_5tupleIJRKtEEENSK_IJEEEEEENS2_INS_15__hash_iteratorIPNS_11__hash_nodeIS4_PvEEEEbEERKT_DpOT0_` |
| 10 | 0x4b444 | 1076 | addr+unexp | `__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE25__emplace_unique_key_argsIS7_JRKNS_4pairIKS7_tEEEEENSK_INS_15__hash_iteratorIPNS_11__hash_nodeIS8_PvEEEEbEERKT_DpOT0_` |
| 11 | 0x4b878 | 96 | 级联 | `__ZNSt3__110unique_ptrINS_11__hash_nodeINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEEPvEENS_22__hash_node_destructorINS6_ISB_EEEEED1B8nn200100Ev` |
| 12 | 0x4b8d8 | 416 | EI+unexp | `__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE11__do_rehashILb1EEEvm` |
| 13 | 0x4ba78 | 432 | addr+unexp | `__ZNKSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE4findIS7_EENS_21__hash_const_iteratorIPNS_11__hash_nodeIS8_PvEEEERKT_` |
| 14 | 0x4c640 | 432 | addr+unexp | `__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE4findIS6_EENS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEERKT_` |
| 15 | 0x4fe38 | 396 | addr | `__ZNSt3__112__hash_tableINS_17__hash_value_typeIyNS_10shared_ptrIN12_GLOBAL__N_120ProvidedPasteSessionEEEEENS_22__unordered_map_hasherIyS6_NS_4hashIyEENS_8equal_toIyEELb1EEENS_21__unordered_map_equalIyS6_SB_S9_Lb1EEENS_9allocatorIS6_EEE5eraseENS_21__hash_const_iteratorIPNS_11__hash_nodeIS6_PvEEEE` |
| 16 | 0x5172c | 1060 | addr+unexp | `__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE25__emplace_unique_key_argsIS6_JRKS6_EEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEEbEERKT_DpOT0_` |
| 17 | 0x51b50 | 96 | 级联 | `__ZNSt3__110unique_ptrINS_11__hash_nodeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEPvEENS_22__hash_node_destructorINS5_IS9_EEEEED1B8nn200100Ev` |
| 18 | 0x51bb0 | 416 | EI+unexp | `__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE11__do_rehashILb1EEEvm` |
| 19 | 0x5de6c | 184 | addr | `__ZNSt3__111make_uniqueB8nn200100IN12_GLOBAL__N_110GhostGroupEJELi0EEENS_10unique_ptrIT_NS_14default_deleteIS4_EEEEDpOT0_` |
| 20 | 0x5e6d0 | 264 | addr | `__ZNSt3__16vectorINS_10unique_ptrIN12_GLOBAL__N_110GhostGroupENS_14default_deleteIS3_EEEENS_9allocatorIS6_EEE9push_backB8nn200100EOS6_` |
| 21 | 0x70134 | 208 | addr | `__ZNSt3__110unique_ptrIN12_GLOBAL__N_110GhostGroupENS_14default_deleteIS2_EEE5resetB8nn200100EPS2_` |
| 22 | 0x70b90 | 12 | EI | `__ZNSt3__16vectorINS_10unique_ptrIN12_GLOBAL__N_110GhostGroupENS_14default_deleteIS3_EEEENS_9allocatorIS6_EEE20__throw_length_errorB8nn200100Ev` |
| 23 | 0x723cc | 12 | EI | `__ZNSt3__16vectorIN14ghost_motion4Vec2ENS_9allocatorIS2_EEE20__throw_length_errorB8nn200100Ev` |
| 24 | 0x8d98c | 576 | addr | `__ZNSt3__16vectorINS_5tupleIJjjjiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEbS7_bbbEEENS5_IS8_EEE12emplace_backIJjjjiS7_bS7_bbbEEERS8_DpOT0_` |
| 25 | 0x92930 | 12 | EI | `__ZNSt3__16vectorINS_5tupleIJjjjiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEbS7_bbbEEENS5_IS8_EEE20__throw_length_errorB8nn200100Ev` |

napi 16 枚（显式实例化+unexported，终态全 t）：`__ZNK4Napi6Object3SetI{b,i,j,d,PKc,A9_c,A10_c,A12_c,A15_c,A16_c,A18_c,A19_c,A20_c,A25_c,S0_@char,S0_@uint}EE…`（逐枚 mangled 见补丁 UNEXPORTED 数组第 5-20 项）。

host 1 枚（任务④）：`__Z33CuaCopyWindowAcceptsLeftMouseDownjPb`（T 形=官方同形；
移出匿名 ns+used，官方锚 0x92a38/344B）。

### B. 本域登记豁免 16 枚（天花板，逐枚理由）

| # | 官方锚 | 尺寸 | mangled（截首） | 理由 |
| --- | --- | ---: | --- | --- |
| 1 | 0x1720 | 164 | `…unordered_mapIiNS_6vectorI…string…EE…D1B8nn200100Ev` | dtor 不可取地址；显式实例化=D1+D2 对发违 D1-only 纪律；值类型 `vector<string>` vs 我方 `vector<uint64_t>` 改动波及行为面（任务书点名族） |
| 2 | 0x189c | 104 | `…unordered_setI…string…D1B8nn200100Ev` | dtor 同上；我方 unordered_set\<int32_t\>（seenPids） |
| 3 | 0x2b8c4 | 104 | `…vectorIh…C1B8nn200100EmRKh` | ctor：used 全局=(+1 D1 atexit 净换净)/(0,0) 重载误选/单元素注入+20.8KB 三路皆弃（batch13 round1-3 [E] 先例） |
| 4 | 0x323d4 | 132 | `…optionalI…string…aSB8nn200100IRKS2_vEERS3_OT_` | libc++ 头版本形态差：我方非模板 defaulted 形（§一.7 探针定谳） |
| 5 | 0x45e20 | 92 | `…shared_ptrIK…unordered_mapIt…pairItb…D1B8nn200100Ev` | dtor：used 全局 make_shared=加载期真实分配+`__shared_ptr_pointer<λ>` 伴发（batch13 §四.5c） |
| 6 | 0x45ec4 | 20 | `…__shared_ptr_emplaceIK…D1Ev` | 同上（D1） |
| 7 | 0x45ed8 | 36 | `…__shared_ptr_emplaceIK…D0Ev` | 同上（D0） |
| 8 | 0x4b300 | 116 | `…unordered_mapI…string…tEEC1ESt16initializer_list…` | ctor：真实构造=加载期行为；键名→码表数据结构差（我方解析器承载，batch13 §四.4） |
| 9 | 0x4b374 | 104 | `…unordered_mapI…string…tEED1B8nn200100Ev` | dtor（同 8 族） |
| 10 | 0x4b3dc | 104 | `…__hash_tableI…__hash_value_typeI…string…tEED1Ev` | dtor（同 8 族） |
| 11 | 0x5c9c8 | 156 | `…arrayIN12_GLOBAL__N_117PreparedMousePairELm4EED1Ev` | dtor 无 atexit 路（batch13 §四.5）；`array<PreparedMousePair,4>` 仅注释存在（生成器 :4129） |
| 12 | 0x5ce2c | 100 | `…vectorI…unique_ptrI…GhostGroup…EED1B8nn200100Ev` | dtor；我方 GhostGroup 按值存 `map<string,GhostGroup>`（数据结构差） |
| 13 | 0x62368 | 348 | `…vectorIN14ghost_geometry12DisplayFrameE…push_back…ERKS2_` | DisplayFrame 类型未定义（仅注释，grep 实证）；定义类型=数据结构新增+越域（ghost_geometry 归 host 域） |
| 14 | 0x70b84 | 12 | `…vectorIN14ghost_geometry12DisplayFrameE…__throw_length_error…` | 同 13 |
| 15 | 0x8d46c | 140 | `…vectorI…tupleIjjji…bS7_bbbEED1B8nn200100Ev` | dtor 不可取地址；tuple 向量源码零使用 |
| 16 | 0x29bfc | 192 | `__ZN4Napi11AsyncWorkerC2ENS_3EnvEPKc` | 构造函数三路皆死（§一.8：不可取地址+抽象类+非模板） |

### C. 全局豁免移交

本域无新增全局豁免（余 302 枚清单行全部归属既有他域登记：host-cabi 46→rizhi、
host-focus-input 14/host-snapshot 20/host-other 17→kuaizhao/xuming、host-worker 22→
gongren、lambda 52→lambda 域、merged 33→xuming 续名、std-type-missing 41/
std-lambda-type-param 26/std-arc-form 8→muban 既有天花板+lambda 域、structural 4）。

## 四、勘误登记（任务⑤，证据先行独立重数）

**xuming-batch13.md「36 官方符号形态/36 符号收敛」计数虚计 2 枚，实际 nm 可核销收敛
=34**。锚指 §二标题（:31「36 官方符号形态 + 1 键序面」）与 §八（:288「本批 36 符号
收敛中 8 个经 used 强制发射」）；不回改历史交付物，登记于本文件。

独立重数（本会话 nm 双侧逐枚核销，verify33.mjs 输出）：
- §二各节名义计数：A=3+B=5+C=1+D=15+E=5（「4 符号+1 体重构」——嵌套
  ReadFrontmostPid 行「符号面保留」自证既有）+G=5+M=2=**36 名义**；
- §三翻转表自证 **+33（658 清单）+1（begin_action_session_impl 非 658）=34**，V5
  「232→265」与 +33 自洽；**33+1=34 之说成立**（本会话 nm 双侧 34 枚全部在位核销）；
- 虚计 2 枚定位：
  1. **嵌套 ReadFrontmostPid**（:116）：「符号面保留；消费面已走 LiveFrontmostPid」
     ——既有符号的体重构，非本批新增收敛（翻转表不含它即其自证）；
  2. **CuaCopyWindowAcceptsLeftMouseDown 全局 T**（:145）：M1-M2 拆分落地后主符号
     -O3 内联消除**未发射**（本会话 nm 复测 repo 产物仅 `__ZZ…SlStateC1Ev`+
     `SlWindowAcceptsLeftMouseDown`；官方 `T __Z33CuaCopy…jPb@0x92a38` 在位）——
     即台账遗留①，本批任务④已补发射（§三.A 第 26 项）。
- 「8 个经 used」分母同承 2 枚虚计（§二表中 +used 标记实数 11，其中 3 枚多调用点
  自然发射、2 枚（嵌套 ReadFrontmostPid 体重构/CuaCopy 未发射）非 used 收敛事件——
  8 为发射面经验数，无法事后逐枚定谳 used 必要性，登记「未定谳」不勘）。

## 五、锚清单（muban2-batch14.py）

- 生成器插入锚：`parts.append(MUBAN13_BLOCK)`（计数=1）→ 后插 `MUBAN2_BLOCK = r'''…'''`
  +`parts.append(MUBAN2_BLOCK)`；
- CuaCopy 手术锚×2：`bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {`
  （前插 `} // namespace` + 定义行加 `__attribute__((used)) `）；`}\nstatic bool
  SlWindowAcceptsLeftMouseDown(uint32_t windowId) {`（前插重开 `namespace {`）；
- binding.gyp 锚×2：`"-Wno-builtin-macro-redefined",`（后插 `-fvisibility-inlines-hidden`）；
  `"CoreVideo"\n`（后插 29 枚 `-Wl,-unexported_symbol,…`）；
- 环境自检：batch13 同款（isysroot+-U 下 `push_backB8nn200100` 在位，不符退出 2）。

## 六、演练与验证（全部本会话实跑）

| # | 步骤 | 命令/位置 | 结果 |
| --- | --- | --- | --- |
| V1 | 环境自检门 | SDK 解析+ODR tag 计数 | Xcode 26.2（MacOSX26.2.sdk）；官方 106/我方 109/nqn210106 双 0=健康基线一致 |
| V2 | 基线复现 | 沙箱 pristine 构建 | 883,960B；符号面与 repo 产物（883,992B）**完全一致**（A/B 基础） |
| V3 | 主实验五轮 | /tmp/batch14-muban2（inject.py 迭代） | 轮1-3 编译错（访问检查/参数序/void*）逐项修复；轮4 零错；轮5 E_xx 修正后 EXTRA 收敛至 3 枚重编号更名 |
| V4 | 生成门 | `python3 generate-mac-rebuilt.py` | 136 exports/136 implemented/0 placeholders（主+verify 双沙箱） |
| V5 | 构建 | node-gyp configure+make | 0 error（警告全既有族：cgOnscreen/AXUIElementRef receiver/unused-var/Wreorder） |
| V6 | 导出面 | node require 双产物 | 136=136 键序 **identical**；加载正常 |
| V7 | nm 收敛 | measure3/resid2（demangle 归一） | 本域真收敛 42 枚/11,872B；29 枚 T→t+17 枚附带翻转；EXTRA=3 枚重编号（`___Block_byref_*.1135/36→.1138/39`、SlState ctor 随宿主改名，净差 0） |
| V8 | 行为探针 | probe-matrix-v2 Finder 650，off×3+new×3 交替 | **净差 0**（618=618/仅new=0/仅base=0/值差=0，三轮全同） |
| V9 | 交付物四态 | muban2-batch14.py | pristine `--check`=0（repo 与 verify 双跑）；apply=0；重复应用=3；已应用 `--check`=0 |
| V10 | verify 全流程 | fresh pristine 沙箱 apply→generate→build | 符号面与主实验**逐一致**；908,520B（16B=源路径已知族）；二次应用+重生成 src **md5 一致**（c2796d98…） |
| V11 | 安全面 | — | 全程未真实注入（探针死 pid/垃圾参/只读活链）、未触碰剪贴板、未真实画窗/截屏；repo 侧仅写交付物两件（生成器/binding.gyp 的 M 状态为整合员 batch13 既有，本域未触） |

## 七、与他域边界

- 域界遵守：未触 pip 控制器函数体（rizhi）、快照/采集/host-other 甄别函数体
  （kuaizhao）、worker 类与 wait-state（gongren）、输入自由函数（shuru）——CuaCopy
  仅作用域/used 手术（任务④明示归属本域），函数体逐字未动。
- `ghost_geometry::DisplayFrame` 两枚天花板涉及类型定义=host 域所有，不越域代定义。
- batch13 §三.D 的 13 枚取地址表中 9 枚（IsX×6/New×2/Utf16Value）+vf 2 枚+Set\<string\>
  的 T→t 形态修由本批 `-fvisibility-inlines-hidden` 附带完成——属 muban 域直系面
  （batch13.md §三.D「官方同形 t」的表述与其产物 T 形不符，本批一并收口）。
- 并行域前移：repo 生成器写前重跑 `--check`=「锚就绪」rc=0；ResolvedBoolPromise
  清单陈旧行提示 focus-input 域已有合入，整合员对账时以 nm 现态为准。

## 八、限制（如实）

1. `-Wl,-unexported_symbol` 为链接级形态修——若未来符号集变化（他域增删同型发射），
   清单需同步维护（补丁 --check 已含 29 枚在位校验）。
2. `-fvisibility-inlines-hidden` 翻转的 17 枚中 CallJS/CallbackData::Wrapper/
   default_finalizer/ThreadSafeFinalize::FWWC 等的官方同位形态按「官方无 T」核验，
   未逐一断言官方 t 在位（部分为官方侧缺名=我方既有 extra 面，形态修无害）。
3. 尺寸 1:1：42 枚 mangled 与官方逐字节一致（demangle 归一后全等）；个别成员的
   机器码尺寸差（如 make_unique 184B 官方 vs 我方实际）未逐枚比对函数体——发射面
   验收口径为 mangled+linkage 形态，字节级等价归反汇编复核域。
4. 清单 345 行与台账 408 枚非同刻快照（§二已述）；本批收敛数以清单口径为准，408
   口径的等价收敛数=42（分桶归属不变）。
5. 本批未动 `ax_native_mac.node` 与 build-cua-helper-app.mjs:244 第八十三轮 sha 钉扎
   ——产物/钉扎升级归整合员第八十四轮统一处理。
