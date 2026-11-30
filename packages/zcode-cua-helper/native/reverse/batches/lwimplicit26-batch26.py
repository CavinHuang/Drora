#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""lwimplicit26 两个导出入口的参数失败形态改回官方的「napi 隐式报错后继续执行」（批次 26，2026-11-26）
——lwimplicit26-batch26.py

发现方式：定版 18e940d0 的解锁屏 R 层日志里有一条耗时提示——R/listWindows/all 值相同，官方 1595ms、
我方 1ms。只读探针（同一宿主连调，不开窗）：

  listWindows()            官方 1607ms → THROW "A number was expected"；第二次 9.7ms
                           我方  0.0ms → 同样的 THROW
  listWindows(999999999)   官方首调 1561ms → array(0)；我方首调 1599ms → array(0)（两侧同）

官方缺参时 TypeError 是在**函数体跑完之后**才抛出的：信任检查、建 AX 元素、warm、1.5s 稳定等待都执行了
（pid 取 0，warm 键 "missing:0"，所以首次 1.6s、之后 10ms）。我方有显式参数守卫，函数体不跑。

## [S] 官方证据（ListWindows@0x9cec）

  9cfc: bl napi_get_value_int32          ; info[0].Int32Value()
  9d00: cbz w0, 0x9d48                   ; 成功 → 0x9d48 取 pid
  9d0c: bl Napi::Error::New(napi_env*)   ; 失败：把挂起的 napi 隐式异常包成 Error 对象
  9d14: bl Napi::Error::ThrowAsJavaScriptException
  9d40: mov w19, #0                      ; pid = 0
  9d44: b 0x9d4c                         ; **跳回函数体继续**（不是返回）
  9d48: ldur w19, [x29, #-0xa8]
  9d4c: …AXIsProcessTrustedWithOptions → AXUIElementCreateApplication → WarmAccessibilityTree →
        WaitForChildrenStableUntil(+1.5s) → 建数组…

node-addon-api 在 NAPI_DISABLE_CPP_EXCEPTIONS 下 Int32Value() 的 NAPI_THROW_IF_FAILED 就是这个形态：
表达式返回缺省值，函数不返回。我方的 binding.gyp 同样定义了 NAPI_DISABLE_CPP_EXCEPTIONS，所以把显式
守卫删掉即得官方形态（info[0] 越界时 node-addon-api 返回 undefined，napi_get_value_int32 报同一个错）。

静态清点（/tmp/cua-parity/argstyle.py：逐个 Napi::CallbackInfo 入口统计 napi_typeof / 带消息的
Error::New / napi_get_value_*）：官方 231 个入口里「取了参数却没有任何类型判断」的只有两个——
ListWindows（1 参）与 PipEvaluateDoubleClickActivation（4 参）；我方两个都加了显式守卫。其余带参入口
官方都有显式 napi_typeof 检查（检查数 ≥ 取参数数），与我方同形，A 层全形态已证 same。

## PipEvaluateDoubleClickActivation@0x89eb0

四个参数全是 napi 隐式转换（失败 → 挂起 napi 的 TypeError、带缺省值继续），中间夹 argc 门：
argc==0→false；arg0 Int64Value → reasonOk=(值==2)；argc<2→false；arg1 DoubleValue→dx；
argc<3→false；arg2 DoubleValue→dy；argc<4→false；arg3 Boolean::Value→flag。
我方旧稿用 IsArgNumber/IsArgBool 预检后再转换：JS 可见结果相同（纯函数、异常都会抛出），
形态与官方不同，按官方改回惰性隐式形。

修改（2 op）：
  LW26-1  ListWindows：删显式守卫，pid 取 napi 隐式转换
  LW26-2  PipEvaluateDoubleClickActivation：预检改惰性隐式转换

用法：
  python3 lwimplicit26-batch26.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [LWIMPLICIT26-BATCH26-APPLIED]"

A1_OLD = '''Napi::Value ListWindows(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "A number was expected").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
'''
A1_NEW = '''Napi::Value ListWindows(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [批次26 lwimplicit26] [S] 0x9cec-0x9d48：官方入口没有显式类型守卫。napi_get_value_int32 失败时
  // Napi::Error::New(env).ThrowAsJavaScriptException()（包住 napi 的隐式 TypeError「A number was
  // expected」）之后 mov w19,#0; b 0x9d4c **跳回函数体继续执行**（pid 取 0）：下面的信任检查、建 AX
  // 元素、warm、1.5s 稳定等待照跑，异常挂起到函数返回时才抛出。node-addon-api 在
  // NAPI_DISABLE_CPP_EXCEPTIONS 下的 Int32Value() 就是这个形态（表达式返回缺省值 0，函数不返回）。
  // 旧稿加了显式守卫直接返回：缺参首调 0ms，官方约 1.6s（warm 键 "missing:0" 的首拍等待）。
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
'''

A2_OLD = '''  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  for (size_t i = 0; i < 3 && i < info.Length(); i++) {  // arg0-2 惰性数字门（逐参）
    if (!IsArgNumber(info, i)) {
      Napi::TypeError::New(info.Env(), "A number was expected").ThrowAsJavaScriptException();
      return info.Env().Undefined();
    }
  }
  if (info.Length() < 4) return Napi::Boolean::New(info.Env(), false);
  if (!IsArgBool(info, 3)) {
    Napi::TypeError::New(info.Env(), "A boolean was expected").ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const bool reasonOk = info[0].As<Napi::Number>().Int64Value() == 2;  // [E] int64 截断比对
  const double dx = info[1].As<Napi::Number>().DoubleValue();
  const double dy = info[2].As<Napi::Number>().DoubleValue();
  const bool flag = info[3].As<Napi::Boolean>().Value();
'''
A2_NEW = '''  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  // [批次26 lwimplicit26] [S] 0x89eb0：四个参数全是 napi 隐式转换（失败 → 挂起 napi 的 TypeError、
  // 带缺省值 0/false 继续），中间夹 argc 门——即上面逐条注释记的官方顺序。旧稿用 IsArgNumber /
  // IsArgBool 预检后再转换：JS 可见结果相同（纯函数），形态与官方不同，改回惰性隐式形。
  const bool reasonOk = info[0].As<Napi::Number>().Int64Value() == 2;  // [E] int64 截断比对
  if (info.Length() < 2) return Napi::Boolean::New(info.Env(), false);
  const double dx = info[1].As<Napi::Number>().DoubleValue();
  if (info.Length() < 3) return Napi::Boolean::New(info.Env(), false);
  const double dy = info[2].As<Napi::Number>().DoubleValue();
  if (info.Length() < 4) return Napi::Boolean::New(info.Env(), false);
  const bool flag = info[3].As<Napi::Boolean>().Value();
'''


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: lwimplicit26-batch26.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    tag = "[lwimplicit26-batch26]"
    if SENTINEL_MARKER in src:
        print(f"{tag} 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    ops = (("LW26-1 ListWindows 守卫", A1_OLD, A1_NEW),
           ("LW26-2 pipEvaluateDoubleClickActivation 惰性隐式形", A2_OLD, A2_NEW))
    bad = [f"{n}: 锚命中 {src.count(a)} 次（需 1）" for n, a, _ in ops if src.count(a) != 1]
    if bad:
        print(f"{tag} 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"{tag} --check 通过（锚命中数符合预期，未写入）")
        return 0
    out = src
    for _, a, b in ops:
        out = out.replace(a, b)
    open(path, "w", encoding="utf-8").write(out + SENTINEL_MARKER + "\n")
    for n, _, _ in ops:
        print(f"{tag} 应用 {n}")
    print(f"{tag} 应用完成：{len(ops)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
