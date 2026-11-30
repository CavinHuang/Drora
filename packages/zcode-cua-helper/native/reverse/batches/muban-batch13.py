#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MUBAN 模板外联域（批次 13，2026-11-22）——muban-batch13.py

任务：把官方 ax_native.node 多 TU 编译下 libc++/Napi 头模板的 linkonce_odr 弱符号
外联发射形态，从我方单 TU -O3 全内联形态复刻出来（nm t/T official-only 差集收敛）。
四机制（全部实验实证，见 muban-batch13.md）：
  ① binding.gyp OTHER_CFLAGS：-isysroot <!(xcrun --sdk macosx --show-sdk-path)（钉
     libc++ 200100 世系 SDK=官方 ODR tag nn200100 的版本前提；本机 2026-11-22 01:35
     CommandLineTools 自动更新至 26.5/libc++ 210106 后 tag 漂移 nqn210106 的环境事件
     实证）+ -U__cpp_exceptions（_LIBCPP_EXCEPTIONS_SIG 'n'——官方全量 106 个
     B8nn200100、0 个 B8ne200100 + gxx EH 面并存=多 TU 混编实证；-U 保留编译器 EH
     供 @try 用，仅 libc++ 内部走 abort 桩，stdexcept:242）+ -Wno-builtin-macro-redefined；
  ② 生成器尾部成员级显式实例化（全局作用域=包围 std 的命名空间；显式实例化不做
     访问检查，private 冷路径成员亦可；可靠发射面=我方已使用成员）；
  ③ Napi 头模板成员显式实例化 + 非模板 inline 成员取地址 odr-use 表；
收敛（nm t/T，滤 block_invoke/.cold，c++filt 长度前缀感知归一）：
  批前基线（当前环境 pristine）：official-only 504 / ours-extra 344 / 879,096B
  补丁后：                        official-only 428 / ours-extra 267 / 882,472B
  （std 模板实例 130→66、Napi 19→4、host 295→283；中间角 pinned+flag 无块=454/267/875,496B）
行为探针 probe-matrix-v2（Finder 活靶同刻交替 off×4+rb×4+base×2）：净新增差异 0
（rb-off 差集与 base-off 差集逐叶全同，基线既有 1034 叶 Finder 状态面差非本批引入）。
用法：
  python3 muban-batch13.py <generate-mac-rebuilt.py>          # 应用（同目录 binding.gyp 一并打）
  python3 muban-batch13.py <generate-mac-rebuilt.py> --check  # 只验锚与前置条件
重复应用退出 3；--check 且已应用退出 0；锚破坏/计数不符/环境前提不符退出 2。
"""

import os
import re
import subprocess
import sys
import tempfile

SENTINEL = "MUBAN13"

BLOCK = r'''// ============================================================================
// [muban-batch13] 模板外联形态实验块（std/Napi 显式实例化 + 强制外联发射）
// 依据：官方 5 .mm 多 TU 编译，多数 TU 以无 C++ 异常形态编译——libc++ ODR tag
// nn200100 实证=_LIBCPP_EXCEPTIONS_SIG 'n'（[S] SDK libc++ __config:477-484；
// stdexcept:242 无异常路径为 abort 桩），多数头模板成员以 linkonce_odr 弱符号
// 外联发射、ld 去重后留 t；我方单 TU -O3 全内联后未引用弱副本被丢弃。本块按
// 官方 nm t/T 差集逐符号强制同形外联发射，机制与实测边界：
//   ① -U__cpp_exceptions（binding.gyp OTHER_CFLAGS）——ODR tag 对齐 nn200100，
//      abort 桩内联进成员体使成员独立发射=官方同形（自由 __throw_* 不外泄）；
//   ② 成员级显式实例化（须在包围 std 的命名空间=全局作用域；显式实例化不做
//      访问检查，private 冷路径成员亦可）。实测可靠发射面=我方源码已使用（已
//      隐式实例化）的成员；未使用成员的弱副本仍被优化器丢弃（probe10 实证：
//      operator= 孤立可编译零发射）——未使用项登记天花板不硬凑。
//   ③ C1 构造 odr-use：used 全局对象初始化调用（GlobalOpt 不能折叠带分配的
//      vector(size_type,value_type&) 构造）。析构 D1 由我方真实全局的 atexit
//      注册自然收敛（round1/2 对照实测），不额外注水。
//   ④ 非模板 inline 头函数（Napi::Value::IsX 等）取地址 odr-use。
// 零行为改变：仅符号发射形态，所有路径与调用点不动。逐项证据级见 muban-batch13.md。
// ============================================================================

// —— ② 成员级显式实例化（std；匿名 ns 类型经匿名 ns 隐式 using 于全局可达）——
template void std::__1::vector<unsigned int, std::__1::allocator<unsigned int>>::push_back(unsigned int const&);
template void std::__1::vector<unsigned int, std::__1::allocator<unsigned int>>::__throw_length_error();
template void std::__1::vector<int, std::__1::allocator<int>>::__throw_length_error();
template void std::__1::vector<unsigned long long, std::__1::allocator<unsigned long long>>::__throw_length_error();
template void std::__1::vector<unsigned char, std::__1::allocator<unsigned char>>::__throw_length_error();
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::push_back(std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&);
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::push_back(std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>&&);
template void std::__1::vector<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>, std::__1::allocator<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>>::__throw_length_error();
template void std::__1::vector<std::__1::pair<int, unsigned long long>, std::__1::allocator<std::__1::pair<int, unsigned long long>>>::__throw_length_error();
template void std::__1::vector<AxSurfaceSnapshotData, std::__1::allocator<AxSurfaceSnapshotData>>::__throw_length_error();
template void std::__1::vector<GhostProbeEntry, std::__1::allocator<GhostProbeEntry>>::__throw_length_error();
template void std::__1::vector<GhostScreenWindow, std::__1::allocator<GhostScreenWindow>>::__throw_length_error();
template void std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>::__throw_length_error();
template void std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>::__throw_out_of_range();
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::__init_copy_ctor_external(char16_t const*, unsigned long);
// [muban-batch13 ceiling] basic_string<char16_t>::__shrink_or_extend：真实构建经 node-gyp make 用 /usr/bin/c++ → CommandLineTools SDK libc++（string 头无此成员，grep 实证）；xcrun Xcode 26.2 SDK 有——工具链 libc++ 头版本差，单 TU 不可收敛。
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::__throw_length_error();
template std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>& std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::append(unsigned long, char16_t);
template void std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>>::push_back(char16_t);
template std::__1::pair<std::__1::__hash_iterator<std::__1::__hash_node<int, void*>*>, bool>
std::__1::__hash_table<int, std::__1::hash<int>, std::__1::equal_to<int>, std::__1::allocator<int>>::__emplace_unique_key_args<int, int>(int const&, int&&);

// [muban-batch13 ceiling·构造 C1-only 强制两难] vector<unsigned char>(size_type,
// const value_type&) C1（官方 C1B8nn200100EmRKh）实测三路皆弃（round1-3）：
//   (a) used 全局对象 (0,(unsigned char)0)——C1 收敛但伴发官方没有的
//       ~vector<unsigned char> D1 atexit 发射（+1 ours-extra 净换净，弃）；
//   (b) (0,0) 常量形——重载解析错选单参版（round1 实测 C1Em 误发射）；
//   (c) 单元素 volatile 键 map 注入——+16 extras +20.8KB 动态初始化机器（round2 弃）。
// 另：默认构造空容器全局被 -O3 GlobalOpt 零折叠（'b' 段无动态注册→D1 不发射），
// 但可达容器析构已由我方真实全局的 atexit 注册自然收敛（round1=428 与 round2
// 注入后同数实证）——不注水。

// —— [muban-batch13] Napi 头模板外联（官方 t 逐项；模板成员显式实例化）——
template bool Napi::Object::Set<std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>>>(
    char const*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) const;
template Napi::Number Napi::details::vf_number<double>::From(napi_env__*, double);
template Napi::Number Napi::details::vf_number<int>::From(napi_env__*, int);
template Napi::Number Napi::details::vf_number<unsigned char>::From(napi_env__*, unsigned char);
template Napi::Number Napi::details::vf_number<unsigned int>::From(napi_env__*, unsigned int);
namespace { namespace muban13b {
// —— ④ 非模板 inline 头成员取地址 odr-use（官方 t 逐项）——
// __murmur2_or_cityhash 为部分特化类成员，成员级显式实例化不可用（round1 编译
// 实证），取地址 odr-use 发射（官方 __ZNSt3__121__murmur2_or_cityhashImLm64EEclB8nn200100EPKvm）。
__attribute__((used)) unsigned long (std::__1::__murmur2_or_cityhash<unsigned long, 64ul>::*const c13_murmur)(void const*, unsigned long) const = &std::__1::__murmur2_or_cityhash<unsigned long, 64ul>::operator();
__attribute__((used)) void (*const c13_tbfc)() = &std::__1::__throw_bad_function_call;
__attribute__((used)) Napi::Error (*const c13_err_new)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::Error::New;
__attribute__((used)) Napi::String (*const c13_str_new)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::String::New;
__attribute__((used)) std::__1::basic_string<char16_t, std::__1::char_traits<char16_t>, std::__1::allocator<char16_t>> (Napi::String::*const c13_u16)() const = &Napi::String::Utf16Value;
__attribute__((used)) bool (Napi::Value::*const c13_is_undef)() const = &Napi::Value::IsUndefined;
__attribute__((used)) bool (Napi::Value::*const c13_is_null)() const = &Napi::Value::IsNull;
__attribute__((used)) bool (Napi::Value::*const c13_is_num)() const = &Napi::Value::IsNumber;
__attribute__((used)) bool (Napi::Value::*const c13_is_obj)() const = &Napi::Value::IsObject;
__attribute__((used)) bool (Napi::Value::*const c13_is_str)() const = &Napi::Value::IsString;
__attribute__((used)) bool (Napi::Value::*const c13_is_bool)() const = &Napi::Value::IsBoolean;
__attribute__((used)) Napi::Boolean (*const c13_vf_bool)(napi_env__*, bool) = &Napi::details::vf_number<bool>::From;
__attribute__((used)) Napi::String (*const c13_vf_u8s)(napi_env__*, std::__1::basic_string<char, std::__1::char_traits<char>, std::__1::allocator<char>> const&) = &Napi::details::vf_utf8_string::From;
}}
'''

GYP_OLD = '''            "xcode_settings": {
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",'''
GYP_NEW = '''            "xcode_settings": {
              "OTHER_CFLAGS": [
                "-U__cpp_exceptions",
                "-Wno-builtin-macro-redefined",
                "-isysroot",
                "<!(xcrun --sdk macosx --show-sdk-path)"
              ],
              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",'''

GEN_ANCHOR = 'parts.append("Napi::Object Init(Napi::Env env, Napi::Object exports) {")'


def die(msg):
    sys.stderr.write("muban-batch13: FAIL: %s\n" % msg)
    sys.exit(2)


def env_preflight():
    """环境自检：node-gyp 同款编译器（c++）+ 本补丁 isysroot + -U 下，
    显式实例化 vector<unsigned int>::push_back 必须发射官方同形 B8nn200100 tag。
    CLT 26.5（libc++ 210106）等漂移环境下 tag≠nn200100，补丁净负，拒绝应用。"""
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
                "tag 对齐收敛全部失效且产生 tag extras（2026-11-22 01:35 CLT 26.5/"
                "libc++ 210106 漂移实测 504/344 净负）。请钉 SDK（xcode-select "
                "--switch /Applications/Xcode.app 后重试，或构建链设 SDKROOT）。"
                % sdk_path)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv[1:]
    if not args:
        die("用法: muban-batch13.py <generate-mac-rebuilt.py> [--check]")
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

    applied_gen = "MUBAN13_BLOCK" in gen
    applied_gyp = "-U__cpp_exceptions" in gyp
    if applied_gen != applied_gyp:
        die("半应用状态（generator=%s / binding.gyp=%s），请人工核对"
            % (applied_gen, applied_gyp))
    if applied_gen:
        if check:
            # 已应用：验锚完整（块常量 + append 调用 + gyp 三旗都在位）
            ok = ("parts.append(MUBAN13_BLOCK)" in gen
                  and gen.count(SENTINEL) >= 2
                  and GYP_NEW in gyp)
            print("muban-batch13 --check: 已应用，锚%s" % ("完整" if ok else "破坏"))
            sys.exit(0 if ok else 2)
        print("muban-batch13: 已应用过（哨兵 %s 在位），跳过" % SENTINEL)
        sys.exit(3)

    if check:
        ok = gen.count(GEN_ANCHOR) == 1 and gyp.count(GYP_OLD) == 1
        print("muban-batch13 --check: %s" % ("锚就绪" if ok else "锚破坏"))
        sys.exit(0 if ok else 2)

    if gen.count(GEN_ANCHOR) != 1:
        die("生成器锚计数 %d != 1（parts.append Init）" % gen.count(GEN_ANCHOR))
    if gyp.count(GYP_OLD) != 1:
        die("binding.gyp 锚计数 %d != 1（xcode_settings CLANG_CXX_LANGUAGE_STANDARD）"
            % gyp.count(GYP_OLD))

    const = "MUBAN13_BLOCK = r'''%s'''\n\n" % BLOCK
    insertion = const + "parts.append(MUBAN13_BLOCK)\n" + GEN_ANCHOR
    gen = gen.replace(GEN_ANCHOR, insertion)
    gyp = gyp.replace(GYP_OLD, GYP_NEW)

    with open(gen_path, "w", encoding="utf-8") as f:
        f.write(gen)
    with open(gyp_path, "w", encoding="utf-8") as f:
        f.write(gyp)
    print("muban-batch13: 应用完成（generator 块 +%dB / binding.gyp 旗）"
          % len(const))
    return 0


if __name__ == "__main__":
    sys.exit(main())
