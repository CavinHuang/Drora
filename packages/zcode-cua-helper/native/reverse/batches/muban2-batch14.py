#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MUBAN 模板发射域 第二批（批次 14，2026-11-22）——muban2-batch14.py

任务四件 + 勘误一件（零行为改动，仅符号发射形态）：
  ① maybe-landable 40 枚逐枚试发射（std-template/std-maybe-landable 子类，
     /tmp/gap-inv14/missing-faces.txt 口径）：双路试（成员级显式实例化=private 可达 /
     取地址 odr-use=used 常指针表）。实测落地 25 枚（含 3 枚 ctor/dtor 形态经
     显式实例化级联白得：ivs/su/ss 节点 unique_ptr dtor）；余 15 枚 ctor/dtor/
     头版本形态差登记天花板（见 muban2-batch14.md 三态闭合表）。
  ② T≠t linkage 形态修 4 枚（u16string×3+__hash_table<int>::__emplace）：根因=无
     ABI tag 内联头函数默认 visibility 外联成全局 T（官方 t=多 TU 隐藏可见性）。
     -Wl,-unexported_symbol 链接级局部化（探针实证 T→t；pragma visibility 无效）。
  ③ Napi 机械 16 枚（Set<bool/int/uint/double/char const*>+Set<char[N]>×9+Set<Object>×2
     显式实例化发射；AsyncWorker::AsyncWorker(Env,char const*) 1 枚=构造函数不可取
     地址+抽象类（Execute()=0，napi.h:2565）不可造全局对象+非模板不可显式实例化——
     登记天花板）。16 枚同走 unexported 局部化成官方 t 形。
  ④ 遗留①：CuaCopyWindowAcceptsLeftMouseDown 移出匿名 ns 到全局作用域+used
     （官方 __Z33CuaCopy… T 形@0x92a38；我方此前仅剩内嵌 SlState ctor+Sl 壳）。
绑定面：binding.gyp OTHER_CFLAGS += -fvisibility-inlines-hidden（真实使用内联
发射 T→t 附带翻转 17 枚=batch13 §三.C/D 落地面）+ OTHER_LDFLAGS += 29 枚
-Wl,-unexported_symbol（②③④配套哈希表 9 枚一并局部化）。
收敛（nm t/T，滤 block_invoke/.cold，c++filt demangle 归一 Zc→Drora）：
  清单口径（missing-faces.txt 345 行）：本域真收敛 42 枚/11,872B
  （ml40 25 + napi 16 + CuaCopy 1）；余 302 枚属他域。
  账外形态修：29 枚 T→t + 17 枚内联附带翻转（不计残差消减）。
行为探针 probe-matrix-v2（Finder pid=650，三轮交替 off×3+new×3）：净差 0
（618=618 叶，仅new=0 仅base=0 值差=0）。
用法：
  python3 muban2-batch14.py <generate-mac-rebuilt.py>          # 应用（同目录 binding.gyp 一并打）
  python3 muban2-batch14.py <generate-mac-rebuilt.py> --check  # 只验锚与环境前提
重复应用退出 3；--check 且已应用退出 0；锚破坏/环境前提不符退出 2（batch13 同款）。
"""

import os
import subprocess
import sys
import tempfile

SENTINEL = "MUBAN2"

BLOCK = r'''// ============================================================================
// [muban2-batch14] 模板发射第二批（maybe-landable 取地址 odr-use + private 显式实例化）
// 机制（muban2-batch14.md §一，全部本会话实验实证）：
//   ① 取地址 odr-use（匿名 ns 内 __attribute__((used)) 常指针表）——数据重定位防
//      优化器丢弃（probe10 边界的绕过路径），对未使用类型家族亦保活；
//   ② private 成员（__do_rehash/__on_zero_shared(__weak)/__throw_length_error）
//      只能显式实例化（显式实例化不做访问检查；取地址做访问检查不可达）；
//   ③ __hash_table 直拼类型注意两点：节点参为 __hash_node<HV, void*>（allocator
//      void_pointer；与 void 同编码 Pv）；__unordered_map_hasher<K,Cp,_Hash,_Pred,b>
//      与 __unordered_map_equal<K,Cp,_Pred,_Hash,b> 参数序故意互换（libc++ 源实证），
//      equal 第 4 参=裸 hash<K>（非 hasher 包装器——真实 unordered_map 探针对拍定谳）；
//   ④ remove 返回 __node_holder（unique_ptr<node,__hash_node_destructor>）且
//      noexcept——用 decltype 推导免手拼。
// 零行为改变：仅符号发射形态，无任何调用点/数据结构改动。
namespace {
namespace muban2 {
using std::__1::basic_string;
using std::__1::allocator;
using std::__1::pair;
using std::__1::tuple;
using std::__1::vector;
using std::__1::hash;
using std::__1::equal_to;
using std::__1::shared_ptr;
using std::__1::unique_ptr;
using std::__1::default_delete;
using std::__1::optional;
typedef basic_string<char, std::__1::char_traits<char>, allocator<char>> stds;

// —— 家族 1：unordered_map<int, vector<string>> 表（官方 0x39d84/0x3a148/0x3a2e8）——
typedef std::__1::__hash_value_type<int, vector<stds, allocator<stds>>> HV_ivs;
typedef std::__1::__unordered_map_hasher<int, HV_ivs, hash<int>, equal_to<int>, true> H_ivs;
typedef std::__1::__unordered_map_equal<int, HV_ivs, equal_to<int>, hash<int>, true> E_ivs;
typedef std::__1::__hash_table<HV_ivs, H_ivs, E_ivs, allocator<HV_ivs>> HT_ivs;
typedef std::__1::__hash_node<HV_ivs, void*> *NI_ivs;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_ivs>, bool>
(HT_ivs::*const m2_ivs_emplace)(int const&, std::__1::piecewise_construct_t const&, tuple<int const&>&&, tuple<>&&)
    = &HT_ivs::__emplace_unique_key_args<int, std::__1::piecewise_construct_t const&, tuple<int const&>, tuple<>>;
typedef decltype(std::declval<HT_ivs&>().remove(std::declval<std::__1::__hash_const_iterator<NI_ivs>>())) NH_ivs;
__attribute__((used)) NH_ivs
(HT_ivs::*const m2_ivs_remove)(std::__1::__hash_const_iterator<NI_ivs>) noexcept
    = &HT_ivs::remove;

// —— @0x3c8d4 shared_ptr<AxCaptureDiagnosticState>::operator=（类型在位，我方已使用）——
__attribute__((used)) shared_ptr<AxCaptureDiagnosticState>&
(shared_ptr<AxCaptureDiagnosticState>::*const m2_acd_assign)(shared_ptr<AxCaptureDiagnosticState> const&)
    = &shared_ptr<AxCaptureDiagnosticState>::operator=;

// —— 家族 2：__shared_ptr_emplace<const unordered_map<ushort,pair<ushort,bool>>>——
// （allocator 参须非 const——allocator<const T> 触发 libc++ static_assert，探针实证）
typedef std::__1::unordered_map<unsigned short, pair<unsigned short, bool>,
    hash<unsigned short>, equal_to<unsigned short>,
    allocator<pair<unsigned short const, pair<unsigned short, bool>>>> UM_tpb_nc;
typedef const UM_tpb_nc UM_tpb;
typedef std::__1::__shared_ptr_emplace<UM_tpb, allocator<UM_tpb_nc>> SPE_tpb;
typedef std::__1::__hash_value_type<unsigned short, pair<unsigned short, bool>> HV_tpb;
typedef std::__1::__unordered_map_hasher<unsigned short, HV_tpb, hash<unsigned short>, equal_to<unsigned short>, true> H_tpb;
typedef std::__1::__unordered_map_equal<unsigned short, HV_tpb, equal_to<unsigned short>, hash<unsigned short>, true> E_tpb;
typedef std::__1::__hash_table<HV_tpb, H_tpb, E_tpb, allocator<HV_tpb>> HT_tpb;
typedef std::__1::__hash_node<HV_tpb, void*> *NI_tpb;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_tpb>, bool>
(HT_tpb::*const m2_tpb_emplace)(unsigned short const&, std::__1::piecewise_construct_t const&, tuple<unsigned short const&>&&, tuple<>&&)
    = &HT_tpb::__emplace_unique_key_args<unsigned short, std::__1::piecewise_construct_t const&, tuple<unsigned short const&>, tuple<>>;

// —— 家族 3：unordered_map<string,ushort> 表（官方 0x4b444/0x4ba78）——
typedef std::__1::__hash_value_type<stds, unsigned short> HV_su;
typedef std::__1::__unordered_map_hasher<stds, HV_su, hash<stds>, equal_to<stds>, true> H_su;
typedef std::__1::__unordered_map_equal<stds, HV_su, equal_to<stds>, hash<stds>, true> E_su;
typedef std::__1::__hash_table<HV_su, H_su, E_su, allocator<HV_su>> HT_su;
typedef std::__1::__hash_node<HV_su, void*> *NI_su;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_su>, bool>
(HT_su::*const m2_su_emplace)(stds const&, pair<stds const, unsigned short> const&)
    = &HT_su::__emplace_unique_key_args<stds, pair<stds const, unsigned short> const&>;
__attribute__((used)) std::__1::__hash_const_iterator<NI_su>
(HT_su::*const m2_su_find)(stds const&) const
    = &HT_su::find<stds>;

// —— @0x4c640/@0x5172c：unordered_set<string> 表（__hash_table 直形，无包装器）——
typedef std::__1::__hash_table<stds, hash<stds>, equal_to<stds>, allocator<stds>> HT_ss;
typedef std::__1::__hash_node<stds, void*> *NI_ss;
__attribute__((used)) std::__1::__hash_iterator<NI_ss>
(HT_ss::*const m2_ss_find)(stds const&)
    = &HT_ss::find<stds>;
__attribute__((used)) pair<std::__1::__hash_iterator<NI_ss>, bool>
(HT_ss::*const m2_ss_emplace)(stds const&, stds const&)
    = &HT_ss::__emplace_unique_key_args<stds, stds const&>;

// —— @0x4fe38：__hash_table<ull, shared_ptr<ProvidedPasteSession>>::erase（表在位）——
typedef std::__1::__hash_value_type<unsigned long long, shared_ptr<ProvidedPasteSession>> HV_pp;
typedef std::__1::__unordered_map_hasher<unsigned long long, HV_pp, hash<unsigned long long>, equal_to<unsigned long long>, true> H_pp;
typedef std::__1::__unordered_map_equal<unsigned long long, HV_pp, equal_to<unsigned long long>, hash<unsigned long long>, true> E_pp;
typedef std::__1::__hash_table<HV_pp, H_pp, E_pp, allocator<HV_pp>> HT_pp;
typedef std::__1::__hash_node<HV_pp, void*> *NI_pp;
__attribute__((used)) std::__1::__hash_iterator<NI_pp>
(HT_pp::*const m2_pp_erase)(std::__1::__hash_const_iterator<NI_pp>)
    = &HT_pp::erase;

// —— GhostGroup 家族（官方 0x5de6c/0x5e6d0/0x70134；GhostGroup 在匿名 ns 在位）——
typedef unique_ptr<GhostGroup, default_delete<GhostGroup>> UPG;
__attribute__((used)) UPG (*const m2_mkgroup)() = &std::__1::make_unique<GhostGroup>;
__attribute__((used)) void (vector<UPG, allocator<UPG>>::*const m2_vup_push)(UPG&&)
    = &vector<UPG, allocator<UPG>>::push_back;
__attribute__((used)) void (UPG::*const m2_up_reset)(GhostGroup*) = &UPG::reset;

// —— @0x397e8 remove<wrap_iter<string*>,string>（自由函数模板，取地址）——
typedef std::__1::__wrap_iter<stds*> WI_str;
__attribute__((used)) WI_str (*const m2_remove)(WI_str, WI_str, stds const&)
    = &std::__1::remove<WI_str, stds>;

// —— tuple 十参键序记录向量（官方 0x8d98c）——
typedef tuple<unsigned int, unsigned int, unsigned int, int, stds, bool, stds, bool, bool, bool> Tu10;
typedef vector<Tu10, allocator<Tu10>> VTu10;
__attribute__((used)) Tu10& (VTu10::*const m2_tu_emplace)(
    unsigned int&&, unsigned int&&, unsigned int&&, int&&, stds&&, bool&&, stds&&, bool&&, bool&&, bool&&)
    = &VTu10::emplace_back<unsigned int, unsigned int, unsigned int, int, stds, bool, stds, bool, bool, bool>;
}
}

// —— [muban2-batch14] Napi 头模板外联补发（官方 t 逐项；显式实例化，batch13 §三.C 同款）——
// （MaybeOrValue<bool> 无异常下即 bool 别名——batch13 Set<std::string> 先例）
template bool Napi::Object::Set<bool>(char const*, bool const&) const;
template bool Napi::Object::Set<int>(char const*, int const&) const;
template bool Napi::Object::Set<unsigned int>(char const*, unsigned int const&) const;
template bool Napi::Object::Set<double>(char const*, double const&) const;
template bool Napi::Object::Set<char const*>(char const*, char const* const&) const;
template bool Napi::Object::Set<char[9]>(char const*, char const (&)[9]) const;
template bool Napi::Object::Set<char[10]>(char const*, char const (&)[10]) const;
template bool Napi::Object::Set<char[12]>(char const*, char const (&)[12]) const;
template bool Napi::Object::Set<char[15]>(char const*, char const (&)[15]) const;
template bool Napi::Object::Set<char[16]>(char const*, char const (&)[16]) const;
template bool Napi::Object::Set<char[18]>(char const*, char const (&)[18]) const;
template bool Napi::Object::Set<char[19]>(char const*, char const (&)[19]) const;
template bool Napi::Object::Set<char[20]>(char const*, char const (&)[20]) const;
template bool Napi::Object::Set<char[25]>(char const*, char const (&)[25]) const;
template bool Napi::Object::Set<Napi::Object>(char const*, Napi::Object const&) const;
template bool Napi::Object::Set<Napi::Object>(unsigned int, Napi::Object const&) const;

// —— [muban2-batch14] private 成员：显式实例化（不做访问检查；取地址做访问检查不可达）——
// （HT_*/SPE_tpb/VTu10/UPG 为上方匿名 ns 内 muban2 的 typedef，经 using 声明于全局
//  可达——嵌套具名 ns 不随匿名 ns 隐式提升，须显式 using——batch13 §三.B 纪律同款）
using muban2::HT_ivs; using muban2::HT_su; using muban2::HT_ss; using muban2::SPE_tpb;
using muban2::VTu10; using muban2::UPG; using muban2::allocator;
template void HT_ivs::__do_rehash<true>(unsigned long);
template void HT_su::__do_rehash<true>(unsigned long);
template void HT_ss::__do_rehash<true>(unsigned long);
template void SPE_tpb::__on_zero_shared();
template void SPE_tpb::__on_zero_shared_weak();
template void std::__1::vector<UPG, allocator<UPG>>::__throw_length_error();
template void std::__1::vector<ghost_motion::Vec2, allocator<ghost_motion::Vec2>>::__throw_length_error();
template void VTu10::__throw_length_error();'''

# —— CuaCopy 手术（任务④）：移出匿名 ns + used（官方 T 形全局符号；零行为改动）——
CUACOPY_OLD_DEF = "bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {"
CUACOPY_NEW_DEF = (
    "} // namespace  // [muban2-batch14] CuaCopy 移出匿名 ns（官方 __Z33… T 形全局符号@0x92a38；零行为改动）\n"
    "__attribute__((used)) bool CuaCopyWindowAcceptsLeftMouseDown(uint32_t windowId, bool *accepts) {")
CUACOPY_OLD_SHELL = "}\nstatic bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {"
CUACOPY_NEW_SHELL = (
    "}\nnamespace {  // [muban2-batch14] 重开匿名 ns（Sl 壳与后续符号保持旧域归属）\n"
    "static bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {")

GEN_ANCHOR = "parts.append(MUBAN13_BLOCK)"

GYP_CFLAG_OLD = '"-Wno-builtin-macro-redefined",'
GYP_CFLAG_NEW = ('"-Wno-builtin-macro-redefined",\n'
                 '                "-fvisibility-inlines-hidden",')

# 29 枚 -Wl,-unexported_symbol（T 形发射但官方 t；探针实证链接级局部化 T→t）
UNEXPORTED = [
    # —— ② T≠t 4 枚（batch13 显式实例化遗留全局形）——
    "__ZNSt3__112__hash_tableIiNS_4hashIiEENS_8equal_toIiEENS_9allocatorIiEEE25__emplace_unique_key_argsIiJiEEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeIiPvEEEEbEERKT_DpOT0_",
    "__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE25__init_copy_ctor_externalEPKDsm",
    "__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE6appendEmDs",
    "__ZNSt3__112basic_stringIDsNS_11char_traitsIDsEENS_9allocatorIDsEEE9push_backEDs",
    # —— ③ Napi 16 枚（显式实例化发射，官方 t）——
    "__ZNK4Napi6Object3SetIbEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIiEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIjEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIdEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIPKcEEbS3_RKT_",
    "__ZNK4Napi6Object3SetIA9_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA10_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA12_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA15_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA16_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA18_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA19_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA20_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIA25_cEEbPKcRKT_",
    "__ZNK4Napi6Object3SetIS0_EEbPKcRKT_",
    "__ZNK4Napi6Object3SetIS0_EEbjRKT_",
    # —— ①配套：无 tag __hash_table 成员（取地址/显式实例化发射为 T，官方 t）9 枚 ——
    "__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE25__emplace_unique_key_argsIiJRKNS_21piecewise_construct_tENS_5tupleIJRKiEEENSQ_IJEEEEEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeISB_PvEEEEbEERKT_DpOT0_",
    "__ZNSt3__112__hash_tableINS_17__hash_value_typeIiNS_6vectorINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS6_IS8_EEEEEENS_22__unordered_map_hasherIiSB_NS_4hashIiEENS_8equal_toIiEELb1EEENS_21__unordered_map_equalIiSB_SG_SE_Lb1EEENS6_ISB_EEE11__do_rehashILb1EEEvm",
    "__ZNSt3__112__hash_tableINS_17__hash_value_typeItNS_4pairItbEEEENS_22__unordered_map_hasherItS4_NS_4hashItEENS_8equal_toItEELb1EEENS_21__unordered_map_equalItS4_S9_S7_Lb1EEENS_9allocatorIS4_EEE25__emplace_unique_key_argsItJRKNS_21piecewise_construct_tENS_5tupleIJRKtEEENSK_IJEEEEEENS2_INS_15__hash_iteratorIPNS_11__hash_nodeIS4_PvEEEEbEERKT_DpOT0_",
    "__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE25__emplace_unique_key_argsIS7_JRKNS_4pairIKS7_tEEEEENSK_INS_15__hash_iteratorIPNS_11__hash_nodeIS8_PvEEEEbEERKT_DpOT0_",
    "__ZNSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE11__do_rehashILb1EEEvm",
    "__ZNKSt3__112__hash_tableINS_17__hash_value_typeINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEtEENS_22__unordered_map_hasherIS7_S8_NS_4hashIS7_EENS_8equal_toIS7_EELb1EEENS_21__unordered_map_equalIS7_S8_SD_SB_Lb1EEENS5_IS8_EEE4findIS7_EENS_21__hash_const_iteratorIPNS_11__hash_nodeIS8_PvEEEERKT_",
    "__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE4findIS6_EENS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEERKT_",
    "__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE25__emplace_unique_key_argsIS6_JRKS6_EEENS_4pairINS_15__hash_iteratorIPNS_11__hash_nodeIS6_PvEEEEbEERKT_DpOT0_",
    "__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE11__do_rehashILb1EEEvm",
]

GYP_LD_OLD = '"CoreVideo"\n'
GYP_LD_NEW = '"CoreVideo",' + "".join(
    '\n                "-Wl,-unexported_symbol,%s",' % s for s in UNEXPORTED)[:-1] + "\n"


def die(msg):
    sys.stderr.write("muban2-batch14: FAIL: %s\n" % msg)
    sys.exit(2)


def env_preflight():
    """环境自检（batch13 同款）：编译器+isysroot+-U 下显式实例化须发射官方同形
    B8nn200100 tag。CLT 26.5（libc++ 210106）等漂移环境 tag≠nn200100 时拒绝应用。"""
    sdk = subprocess.run(["xcrun", "--sdk", "macosx", "--show-sdk-path"],
                         capture_output=True, text=True)
    if sdk.returncode != 0:
        die("xcrun 探测 SDK 失败: %s" % sdk.stderr.strip())
    sdk_path = sdk.stdout.strip()
    src = ("#include <vector>\n"
           "template void std::__1::vector<unsigned int,"
           " std::__1::allocator<unsigned int>>::push_back(unsigned int const&);\n")
    with tempfile.TemporaryDirectory() as td:
        cc = os.path.join(td, "p.cc")
        ob = os.path.join(td, "p.o")
        with open(cc, "w") as f:
            f.write(src)
        r = subprocess.run(["c++", "-std=c++17", "-O3", "-mmacosx-version-min=11.0",
                            "-arch", "arm64", "-U__cpp_exceptions",
                            "-Wno-builtin-macro-redefined", "-isysroot", sdk_path,
                            "-c", cc, "-o", ob],
                           capture_output=True, text=True)
        if r.returncode != 0:
            die("环境自检编译失败:\n%s" % r.stderr[:800])
        nm = subprocess.run(["nm", ob], capture_output=True, text=True).stdout
        if "push_backB8nn200100" not in nm:
            die("环境前提不符：SDK %s 的 libc++ 非 200100 世系（ODR tag 非 nn200100），"
                "tag 对齐收敛全部失效（2026-11-22 01:35 CLT 26.5/libc++ 210106 漂移"
                "实测净负）。请钉 SDK（xcode-select --switch /Applications/Xcode.app "
                "后重试，或构建链设 SDKROOT）。" % sdk_path)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv[1:]
    if not args:
        die("用法: muban2-batch14.py <generate-mac-rebuilt.py> [--check]")
    gen_path = os.path.abspath(args[0])
    gyp_path = os.path.join(os.path.dirname(gen_path), "binding.gyp")
    if not os.path.isfile(gen_path):
        die("生成器不存在: %s" % gen_path)
    if not os.path.isfile(gyp_path):
        die("binding.gyp 不存在: %s" % gyp_path)

    env_preflight()

    with open(gen_path, encoding="utf-8") as f:
        gen = f.read()
    with open(gyp_path, encoding="utf-8") as f:
        gyp = f.read()

    applied_gen = SENTINEL + "_BLOCK" in gen
    applied_gyp = "-fvisibility-inlines-hidden" in gyp
    if applied_gen != applied_gyp:
        die("半应用状态（generator=%s / binding.gyp=%s），请人工核对"
            % (applied_gen, applied_gyp))
    if applied_gen:
        if check:
            # 已应用：验锚完整（块常量+append+三手术+CFLAG+29 LDFLAGS 全在位）
            ok = ("parts.append(MUBAN2_BLOCK)" in gen
                  and gen.count(SENTINEL) >= 2
                  and "__attribute__((used)) bool CuaCopyWindowAcceptsLeftMouseDown" in gen
                  and GYP_CFLAG_NEW in gyp
                  and all(("-Wl,-unexported_symbol,%s" % s) in gyp for s in UNEXPORTED))
            print("muban2-batch14 --check: 已应用，锚%s" % ("完整" if ok else "破坏"))
            sys.exit(0 if ok else 2)
        print("muban2-batch14: 已应用过（哨兵 %s 在位），跳过" % SENTINEL)
        sys.exit(3)

    if check:
        ok = (gen.count(GEN_ANCHOR) == 1
              and gen.count(CUACOPY_OLD_DEF) == 1
              and gen.count(CUACOPY_OLD_SHELL) == 1
              and gyp.count(GYP_CFLAG_OLD) == 1
              and gyp.count(GYP_LD_OLD) == 1)
        print("muban2-batch14 --check: %s" % ("锚就绪" if ok else "锚破坏"))
        sys.exit(0 if ok else 2)

    if gen.count(GEN_ANCHOR) != 1:
        die("生成器锚计数 %d != 1（parts.append(MUBAN13_BLOCK)）" % gen.count(GEN_ANCHOR))
    if gen.count(CUACOPY_OLD_DEF) != 1:
        die("CuaCopy 定义锚计数 %d != 1" % gen.count(CUACOPY_OLD_DEF))
    if gen.count(CUACOPY_OLD_SHELL) != 1:
        die("Sl 壳锚计数 %d != 1" % gen.count(CUACOPY_OLD_SHELL))
    if gyp.count(GYP_CFLAG_OLD) != 1:
        die("binding.gyp CFLAG 锚计数 %d != 1" % gyp.count(GYP_CFLAG_OLD))
    if gyp.count(GYP_LD_OLD) != 1:
        die("binding.gyp LDFLAGS 锚计数 %d != 1（CoreVideo 末元素）" % gyp.count(GYP_LD_OLD))

    const = "MUBAN2_BLOCK = r'''%s'''\n\n" % BLOCK.strip()
    insertion = const + "parts.append(MUBAN2_BLOCK)\n" + GEN_ANCHOR
    gen = gen.replace(GEN_ANCHOR, insertion, 1)
    gen = gen.replace(CUACOPY_OLD_DEF, CUACOPY_NEW_DEF, 1)
    gen = gen.replace(CUACOPY_OLD_SHELL, CUACOPY_NEW_SHELL, 1)
    gyp = gyp.replace(GYP_CFLAG_OLD, GYP_CFLAG_NEW, 1)
    gyp = gyp.replace(GYP_LD_OLD, GYP_LD_NEW, 1)

    with open(gen_path, "w", encoding="utf-8") as f:
        f.write(gen)
    with open(gyp_path, "w", encoding="utf-8") as f:
        f.write(gyp)
    print("muban2-batch14: 应用完成（generator MUBAN2_BLOCK + CuaCopy 手术 ×2 / "
          "binding.gyp CFLAG+LDFLAGS %d 枚）" % len(UNEXPORTED))
    return 0


if __name__ == "__main__":
    sys.exit(main())
