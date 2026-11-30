#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""形态收尾域（批次 15，2026-11-22）——shouwei-batch15.py

任务四件（T/t form-diff 13→0 + Set×2 ours-extra 消除 + 形参 l 收敛 + os_log 9→13）：
  ① T/t form-diff 13→0（ttjoin 双侧完整 mangled 名连接、Zc/ZCode 归一）：
     a. binding.gyp -Wl,-unexported_symbol 补 17 枚——muban2 尾巴 5 枚
        （vf_number<double/int/uint/uchar>::From 官方 t@0x28628/0x29090/0x2bee0/
        0x70adc + Object::Set<std::string>(char const*) 官方 t@0x2d694，mechanical
        定谳）+ 撤 -fvisibility-inlines-hidden 过翻面 12 枚（IsNumber/IsString/
        IsUndefined/IsNull/IsBoolean/IsObject/Utf16Value/vf_utf8_string::From/
        vf_number<bool>::From/String::New(string)/Error::New(string)/
        vector<tuple…>::emplace_back，官方全 t）；
     b. 8 枚恢复官方 T——机制定谳（本会话双侧实测）：
        - 撤 -fvisibility-inlines-hidden（muban2-batch14.py:20 所加）→Napi 5 枚
          （AsyncWorker::OnAsyncWorkExecute T@0x2a744/OnAsyncWorkComplete T@0x2a75c/
          ThreadSafeFunction::CallJS T@0x417a4/CallbackData<…>::Wrapper T@0x52228/
          default_finalizer<…> T@0x5229c）自然恢复 T；被过翻的 12 枚由 a 的
          unexported 名单保持 t（muban2 附带翻转 17 枚=12 过翻+①a 5 枚）。
          实验否证：类外纯声明重声明（-Wout-of-line-declaration 错误）、
          重定义带属性（redefinition 错误）、成员 visibility("default") 属性
          （真实构建实测仍 private external——automatically hidden 机制压过
          显式属性）均不可达；显式实例化带属性仅对模板 2 枚可达但撤 flag 后
          不再需要。
        - ghost_motion 3 枚（CursorMotion::Tick 官方 T@0x71688/MoveTo T@0x7135c/
          CubicBezier::SampleAtDistance T@0x70f1c）=类内定义改类外定义
          （C1SYM12 SnapTo 同款手术；官方 external 非 weak=源码类外非 inline，
          类内 inline 副本 weak+automatically hidden→t，实验实测属性法不可达）。
  ② Set×2 ours-extra 消除（Set<Number>(char const*) t@0x19228/Set<String>(uint)
     t@0x50fa4，官方 Set 族 21 形无一对应）：源调用点改 Set(name,(double)(expr))
     ×123 单行+2 info.Env 变体+8 c_str() 拼接名+3 跨行/变量名精确锚+python 生成
     模板 1 处；数组下标 String 放置 3 处改官方直调形 napi_set_element（官方
     Set 族 uint 形仅 Set<Object>(uint)，官方 MissingSymsArray 0x5495c 即
     get_array_length+set_element 直调形态；绕开 Object::Set 模板 uint 形外联）。
     改后 Set 族 21 形与官方逐形一致（SET-FAMILY-IDENTICAL）。
  ③ LogEmptyCaptureDiagnostics 形参 int64_t→long（生成器 :2245；官方 l@0x32910
     vs 我方 x@0x61850，832B 形差收敛，TSV A3）。
  ④ os_log 站 9→13：applyQueued 2→6 站——id_generate 站（官方 0x7b5ac→cold.1）
     +emit#1 锁前（0x7b5b4-0x7b61c）+emit#2 epoch 失配（0x7b720-0x7b780）+emit#3
     零位移汇合（0x7b9c4-0x7ba20）+emit#4 panel 未挂（0x7ba58-0x7bab4）+emit#5
     frame 应用完成（0x7bae8-0x7bb48）；rizhi-batch14 单站面退役。改后
     otool -tV grep '_os_log_create' 站数 13v13，applyQueued cold.1-6 逐站对齐
     （官方 0x9377c-0x938cc vs 我方 0x73738-0x73888，站间距同 0x48/0x40）。
     宿主名差 1 站（官方 startWithVerifiedWindow: vs 我方 startVerifiedPersistent
     Stream）维持 objc-pip 豁免不改。
收敛（nm t/T，滤 block_invoke/.cold，c++filt demangle 归一 Zc→Drora）：
  form-diff 13→0（零新增、muban2 已收敛面不回翻）；ours-extra 254→252
  （Set×2 消）；official-only 220→219（LogEmptyCaptureDiagnostics l 归位）。
行为探针 probe-matrix-v2（Finder pid=650，off×3+new×3）：净差 0（基线既有差
29 only/1005 value 与 repo 第八十四轮产物完全同集，fresh-in-batch=0）。
用法：
  python3 shouwei-batch15.py <generate-mac-rebuilt.py>          # 应用（同目录 binding.gyp 一并打）
  python3 shouwei-batch15.py <generate-mac-rebuilt.py> --check  # 只验锚与环境前提
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一/计数漂移/环境前提不符
退出 2（batch13/14 同款）。
"""

import os
import re
import subprocess
import sys
import tempfile

SENTINEL = "SHOUWEI15"

# ---------------------------------------------------------------------------
# 环境自检（muban2 同款）：SDK 世系 libc++ nn200100 + ODR tag 编译实测
# ---------------------------------------------------------------------------


def die(msg):
    sys.stderr.write("shouwei-batch15: FAIL: %s\n" % msg)
    sys.exit(2)


def env_preflight():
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
            die("环境前提不符：SDK %s 的 libc++ 非 200100 世系（ODR tag 非 "
                "nn200100），tag 对齐收敛全部失效。请 xcode-select --switch "
                "/Applications/Xcode.app 后重试（muban2-batch14 同款门）。" % sdk_path)


# ---------------------------------------------------------------------------
# binding.gyp 手术：撤 -fvisibility-inlines-hidden + unexported 名单 +17 枚
# ---------------------------------------------------------------------------

GYP_CFLAG_OLD = '                "-fvisibility-inlines-hidden",\n'

UNEXPORTED17 = [
    # —— ①a muban2 尾巴 5 枚（官方 t；mechanical 定谳）——
    "__ZN4Napi7details9vf_numberIdE4FromEP10napi_env__d",
    "__ZN4Napi7details9vf_numberIiE4FromEP10napi_env__i",
    "__ZN4Napi7details9vf_numberIjE4FromEP10napi_env__j",
    "__ZN4Napi7details9vf_numberIhE4FromEP10napi_env__h",
    "__ZNK4Napi6Object3SetINSt3__112basic_stringIcNS2_11char_traitsIcEENS2_9allocatorIcEEEEEEbPKcRKT_",
    # —— 撤 -fvisibility-inlines-hidden 过翻面 12 枚（官方全 t）——
    "__ZNK4Napi5Value8IsNumberEv",
    "__ZN4Napi7details14vf_utf8_string4FromEP10napi_env__RKNSt3__112basic_stringIcNS4_11char_traitsIcEENS4_9allocatorIcEEEE",
    "__ZN4Napi6String3NewEP10napi_env__RKNSt3__112basic_stringIcNS3_11char_traitsIcEENS3_9allocatorIcEEEE",
    "__ZN4Napi7details9vf_numberIbE4FromEP10napi_env__b",
    "__ZNK4Napi5Value8IsStringEv",
    "__ZN4Napi5Error3NewEP10napi_env__RKNSt3__112basic_stringIcNS3_11char_traitsIcEENS3_9allocatorIcEEEE",
    "__ZNK4Napi5Value11IsUndefinedEv",
    "__ZNK4Napi5Value6IsNullEv",
    "__ZNK4Napi5Value9IsBooleanEv",
    "__ZNK4Napi5Value8IsObjectEv",
    "__ZNK4Napi6String10Utf16ValueEv",
    "__ZNSt3__16vectorINS_5tupleIJjjjiNS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEEEbS7_bbbEEENS5_IS8_EEE12emplace_backIJjjjiS7_bS7_bbbEEERS8_DpOT_",
]

GYP_LD_LAST = ('"-Wl,-unexported_symbol,'
               "__ZNSt3__112__hash_tableINS_12basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEE"
               "ENS_4hashIS6_EENS_8equal_toIS6_EENS4_IS6_EEE11__do_rehashILb1EEEvm")


def gyp_apply(gyp):
    assert gyp.count(GYP_CFLAG_OLD) == 1, "CFLAG 锚计数 %d != 1" % gyp.count(GYP_CFLAG_OLD)
    gyp = gyp.replace(GYP_CFLAG_OLD, "", 1)
    cnt = gyp.count(GYP_LD_LAST)
    assert cnt == 1, "LD 末元素锚计数 %d != 1" % cnt
    add = "".join('                "-Wl,-unexported_symbol,%s",\n' % s for s in UNEXPORTED17)
    add = add.rstrip("\n")
    if add.endswith(","):
        add = add[:-1]
    idx = gyp.index(GYP_LD_LAST)
    line_end = gyp.index("\n", idx) + 1
    # 原末元素行无尾逗号（JSON 数组末项）——补逗号后再插入 17 行
    if not gyp[idx:line_end].rstrip().endswith(","):
        gyp = gyp[:line_end - 1] + ",\n" + gyp[line_end:]
        line_end += 1
    gyp = gyp[:line_end] + add + "\n" + gyp[line_end:]
    return gyp


def gyp_applied_ok(gyp):
    return (GYP_CFLAG_OLD not in gyp
            and gyp.count(GYP_LD_LAST) == 1
            and all(("-Wl,-unexported_symbol,%s" % s) in gyp for s in UNEXPORTED17))


# ---------------------------------------------------------------------------
# 生成器手术
# ---------------------------------------------------------------------------

# 正则改写计数基线（基线前移即 fail 退 2 重对锚）。注意：未应用态的
# Set(Number) 单行计数含 python 生成模板行 1 处（apply 流程先改模板再 subn，
# 故 subn 实改=N-1）；check 用未应用态计数 N_SET_NUMBER_TOTAL。
N_SET_NUMBER = 123   # apply 实改（模板行已先行改写）
N_SET_NUMBER_TOTAL = 124  # 未应用态（含 _geometry_lines 模板行 1 处）
N_SET_INFOENV = 2     # .Set("name", Napi::Number::New(info.Env(), expr));
N_SET_CSTR = 8        # .Set((w + "lit").c_str(), Napi::Number::New(env, expr));

SAD_SIG = "  void SampleAtDistance(double d, Vec2 *pos, double *heading) const {"
MT_SIG = "  void MoveTo(double x, double y, double h, const MotionParams &p) {"
TK_SIG = "  void Tick(double dt, const MotionParams &p) {"
PA_ANCHOR = "Vec2 CubicBezier::PointAt(double t) const {"
SNAP_ANCHOR = "void CursorMotion::SnapTo(double x, double y, double h) {"

OLD3 = "int64_t childrenCount, std::string *out) {"
NEW3 = "long childrenCount, std::string *out) {"

TPL_OLD = '    return [f\'  r.Set("{k}", Napi::Number::New(env, {v}));\' for k, v in g["geometry"]["keys"]]'
TPL_NEW = '    return [f\'  r.Set("{k}", (double)({v}));\' for k, v in g["geometry"]["keys"]]'

ARR_EDITS = [
    ("  for (size_t i = 0; i < names.size(); i++) arr[(uint32_t)i] = Napi::String::New(env, names[i]);",
     "  for (size_t i = 0; i < names.size(); i++)\n"
     "    napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, names[i]));"),
    ("    for (size_t i = 0; i < d.actions.size(); i++) arr[(uint32_t)i] = Napi::String::New(env, d.actions[i]);",
     "    for (size_t i = 0; i < d.actions.size(); i++)\n"
     "      napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, d.actions[i]));"),
    ("    a[a.Length()] = Napi::String::New(env, name);",
     "    napi_set_element(env, a, a.Length(), Napi::String::New(env, name));"),
]

ML_EDITS = [
    ('''    o.Set("original_frontmost_pid",
          Napi::Number::New(env, (double)oc.originalFrontmostPid));''',
     '''    o.Set("original_frontmost_pid", (double)(oc.originalFrontmostPid));'''),
    ('''  r.Set("minVisibleChannel", Napi::Number::New(env,
      visible == 0 ? 0.0 : (double)std::min({(int)minR, (int)minG, (int)minB})));''',
     '''  r.Set("minVisibleChannel",
      (double)(visible == 0 ? 0.0 : (double)std::min({(int)minR, (int)minG, (int)minB})));'''),
    ('''  r.Set("maxVisibleChannel", Napi::Number::New(env,
      visible == 0 ? 0.0 : (double)std::max({(int)maxR, (int)maxG, (int)maxB})));''',
     '''  r.Set("maxVisibleChannel",
      (double)(visible == 0 ? 0.0 : (double)std::max({(int)maxR, (int)maxG, (int)maxB})));'''),
    ("    r.Set(key, Napi::Number::New(env, v));",
     "    r.Set(key, v);"),
]

Q1_OLD = """  int64_t t0 = PipSteadyNs();
  double dx = 0.0, dy = 0.0;
  int64_t waitNs = 0;
  _interactionMutex.lock();
  if (_interactionVisibilityEpoch.load() != epoch) {
    _pendingDragApply.store(0);
    _interactionMutex.unlock();
    return;
  }
"""
Q1_NEW = """  int64_t t0 = PipSteadyNs();
  // [S] 批次15 站①（官方 applyQueued.cold.1@0x937a4 载入站：id_generate 无
  // enabled 门；spid 为后续 5 emit 站共用——官方 0x7b5b4-0x7bb48 逐站 x21 复用）
  os_signpost_id_t dragSpid = os_signpost_id_generate(PipSignpostLog());
  // [S] 批次15 站② emit#1（官方 0x7b5b4-0x7b61c：mutex 锁前无条件，进函数即发）
  os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");
  double dx = 0.0, dy = 0.0;
  int64_t waitNs = 0;
  _interactionMutex.lock();
  if (_interactionVisibilityEpoch.load() != epoch) {
    _pendingDragApply.store(0);
    _interactionMutex.unlock();
    // [S] 批次15 站③ emit#2（官方 0x7b720-0x7b780：epoch 失配早退路径，unlock 后）
    os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");
    return;
  }
"""
Q2_OLD = """  _interactionMutex.unlock();
  if (dx == 0.0 && dy == 0.0) return;
  if (_panel != nil) {
"""
Q2_NEW = """  _interactionMutex.unlock();
  if (dx == 0.0 && dy == 0.0) {
    // [S] 批次15 站④ emit#3（官方 0x7b9c4-0x7ba20：主守卫失败/零位移汇合——
    // dx/dy 全零=官方 0x7b810-0x7b81c b.eq 0x7b9c4 路径）
    os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");
    return;
  }
  if (_panel != nil) {
"""
Q3_OLD = """    [_panel setFrameOrigin:f.origin];
    PipPumpMainTick();
    PipStackSetPublishedBounds(self, f, false);
  }
"""
Q3_NEW = """    [_panel setFrameOrigin:f.origin];
    PipPumpMainTick();
    PipStackSetPublishedBounds(self, f, false);
    // [S] 批次15 站⑥ emit#5（官方 0x7bae8-0x7bb48：frame 应用完成汇合点
    // 0x7bac4——SetPublishedBounds 后、wait 日志门前）
    os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");
  } else {
    // [S] 批次15 站⑤ emit#4（官方 0x7ba58-0x7bab4：panel 未挂路径——官方
    // 0x7b820 cbz w24→0x7ba58，emit 后 failInteractionMonitor 0x7bbac）
    os_signpost_event_emit(PipSignpostLog(), dragSpid, "pip.drag.apply");
  }
"""
Q4_OLD = """  // [batch14 站形重排] applyQueued 保 2 站：enabled 门与 event_emit 各占一次
  // guard 惰性载入（原宏同构，槽改 static+guard）；官方 6 站（id_generate+"pip.
  // drag.apply" emit×5，0x7b5ac-0x7bb40）=P1 冲刺未放行，登记残差。
  if (os_signpost_enabled(PipSignpostLog()))
    os_signpost_event_emit(PipSignpostLog(), OS_SIGNPOST_ID_EXCLUSIVE,
                           "pip.drag.apply");  // [E] 0xaf297（真 os_signpost）
  PipLog("pip.drag.apply");  // 调试日志保留
"""
Q4_NEW = """  // [S] 批次15：applyQueued 6 站已按官方分支语义落位（站①-⑥ 见上方各 [S]
  // 批次15 注释；rizhi-batch14 单站面退役）。事件发射面=官方
  // applyQueuedInteractionForGeneration 0x7b5ac-0x7bb40 同构。
  PipLog("pip.drag.apply");  // 调试日志保留
"""
Q_EDITS = [("Q1", Q1_OLD, Q1_NEW), ("Q2", Q2_OLD, Q2_NEW),
           ("Q3", Q3_OLD, Q3_NEW), ("Q4", Q4_OLD, Q4_NEW)]

APPLIED_MARK = "\n# [%s-APPLIED] 形态收尾域批次15：formdiff 13→0+Set×2 消+l 收敛+os_log 9→13\n" % SENTINEL


def cut_fn(text, sig):
    """按大括号配平提取 sig 起的完整函数文本（含尾 }）。"""
    i = text.index(sig)
    depth = 0
    started = False
    j = i
    while True:
        c = text[j]
        if c == "{":
            depth += 1
            started = True
        elif c == "}":
            depth -= 1
            if started and depth == 0:
                return text[i:j + 1]
        j += 1


def _conv(m):
    return "%s%s, (double)(%s));" % (m.group(1), m.group(2), m.group(3))


def gen_check_anchors(g):
    """未应用态锚验证（--check 与 apply 共用）。"""
    errs = []
    if g.count(OLD3) != 1:
        errs.append("childrenCount 形参锚 %d" % g.count(OLD3))
    for sig in (SAD_SIG, MT_SIG, TK_SIG):
        try:
            body = cut_fn(g, sig)
            if g.count(body) != 1:
                errs.append("%s 函数体不唯一" % sig.strip()[:40])
        except ValueError:
            errs.append("%s 签名缺失" % sig.strip()[:40])
    for name, anchor in (("PointAt 插入锚", PA_ANCHOR), ("SnapTo 插入锚", SNAP_ANCHOR)):
        if g.count(anchor) != 1:
            errs.append("%s 计数 %d" % (name, g.count(anchor)))
    if g.count(TPL_OLD) != 1:
        errs.append("python 模板锚 %d" % g.count(TPL_OLD))
    for old, _ in ARR_EDITS:
        if g.count(old) != 1:
            errs.append("数组 String 锚 %d: %s" % (g.count(old), old[:50]))
    for old, _ in ML_EDITS:
        if g.count(old) != 1:
            errs.append("跨行/变量名锚 %d: %r" % (g.count(old), old[:40]))
    for name, old, _ in Q_EDITS:
        if g.count(old) != 1:
            errs.append("%s 锚计数 %d" % (name, g.count(old)))
    n1 = len(re.findall(r'(\.Set\()("[^"]*"), Napi::Number::New\(env, (.*?)\)\);', g))
    if n1 != N_SET_NUMBER_TOTAL:
        errs.append("Set(Number) 单行计数 %d != %d（基线前移，重对锚）" % (n1, N_SET_NUMBER_TOTAL))
    n2 = len(re.findall(r'(\.Set\()("[^"]*"), Napi::Number::New\(info\.Env\(\), (.*?)\)\);', g))
    if n2 != N_SET_INFOENV:
        errs.append("info.Env 变体计数 %d != %d" % (n2, N_SET_INFOENV))
    n3 = len(re.findall(r'(\.Set\(\()(\w+ \+ "[^"]*")(\)\.c_str\(\), Napi::Number::New\(env, )(.*?)(\)\);)', g))
    if n3 != N_SET_CSTR:
        errs.append("c_str 名计数 %d != %d" % (n3, N_SET_CSTR))
    return errs


def gen_applied_ok(g):
    if APPLIED_MARK not in g:
        return False
    ok = (NEW3 in g
          and "void CursorMotion::Tick(double dt, const MotionParams &p) {" in g
          and "void CursorMotion::MoveTo(double x, double y, double h, const MotionParams &p) {" in g
          and "void CubicBezier::SampleAtDistance(double d, Vec2 *pos, double *heading) const {" in g
          and "os_signpost_id_t dragSpid = os_signpost_id_generate(PipSignpostLog());" in g
          and TPL_NEW in g
          and "napi_set_element(env, arr, (uint32_t)i, Napi::String::New(env, names[i]));" in g
          and "napi_set_element(env, a, a.Length(), Napi::String::New(env, name));" in g
          and Q4_NEW in g)
    return ok


def gen_apply(g):
    errs = gen_check_anchors(g)
    if errs:
        die("锚验证失败: %s" % "; ".join(errs[:6]))

    # ③ 形参 l 收敛
    g = g.replace(OLD3, NEW3, 1)

    # ①b ghost_motion 3 枚：先剪切（类内→声明），后插入（类外定义）
    sad = cut_fn(g, SAD_SIG)
    mt = cut_fn(g, MT_SIG)
    tk = cut_fn(g, TK_SIG)
    g = g.replace(sad,
                  "  void SampleAtDistance(double d, Vec2 *pos, double *heading) const;"
                  "  // [S] 批次15 类外定义（官方 external 非 weak T@0x70f1c；C1SYM12 家族同款）", 1)
    g = g.replace(mt,
                  "  void MoveTo(double x, double y, double h, const MotionParams &p);"
                  "  // [S] 批次15 类外定义（官方 external 非 weak T@0x7135c）", 1)
    g = g.replace(tk,
                  "  void Tick(double dt, const MotionParams &p);"
                  "  // [S] 批次15 类外定义（官方 external 非 weak T@0x71688）", 1)
    sad_out = ("// —— [S] 批次15：SampleAtDistance 类外定义（官方 __ZNK12ghost_motion…"
               "T@0x70f1c external 非 weak；零逻辑改动，体=类内原文）——\n"
               "void CubicBezier::SampleAtDistance(double d, Vec2 *pos, double *heading) const {"
               + sad[len(SAD_SIG):] + "\n")
    g = g.replace(PA_ANCHOR, sad_out + PA_ANCHOR, 1)
    mt_out = ("// —— [S] 批次15：MoveTo/Tick 类外定义（官方 T@0x7135c/0x71688 external 非"
              "weak；零逻辑改动，体=类内原文）——\n"
              "void CursorMotion::MoveTo(double x, double y, double h, const MotionParams &p) {"
              + mt[len(MT_SIG):] + "\n"
              "void CursorMotion::Tick(double dt, const MotionParams &p) {"
              + tk[len(TK_SIG):] + "\n")
    g = g.replace(SNAP_ANCHOR, mt_out + SNAP_ANCHOR, 1)

    # ② Set 调用点（python 生成模板先行——防正则误改模板行）
    g = g.replace(TPL_OLD, TPL_NEW, 1)
    pat = re.compile(r'(\.Set\()("[^"]*"), Napi::Number::New\(env, (.*?)\)\);')
    g, n1 = pat.subn(_conv, g)
    pat2 = re.compile(r'(\.Set\()("[^"]*"), Napi::Number::New\(info\.Env\(\), (.*?)\)\);')
    g, n2 = pat2.subn(_conv, g)
    pat3 = re.compile(r'(\.Set\(\()(\w+ \+ "[^"]*")(\)\.c_str\(\), Napi::Number::New\(env, )(.*?)(\)\);)')

    def conv3(m):
        return ".Set((%s).c_str(), (double)(%s));" % (m.group(2), m.group(4))

    g, n3 = pat3.subn(conv3, g)
    assert (n1, n2, n3) == (N_SET_NUMBER, N_SET_INFOENV, N_SET_CSTR), \
        "正则计数漂移 %r" % ((n1, n2, n3),)
    for old, new in ML_EDITS:
        assert g.count(old) == 1, "跨行/变量名锚 %d: %r" % (g.count(old), old[:40])
        g = g.replace(old, new, 1)
    for old, new in ARR_EDITS:
        assert g.count(old) == 1, "数组 String 锚 %d: %s" % (g.count(old), old[:50])
        g = g.replace(old, new, 1)

    # ④ applyQueued 6 站
    for name, old, new in Q_EDITS:
        assert g.count(old) == 1, "%s 锚计数 %d" % (name, g.count(old))
        g = g.replace(old, new, 1)

    g += APPLIED_MARK
    return g


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv[1:]
    if not args:
        die("用法: shouwei-batch15.py <generate-mac-rebuilt.py> [--check]")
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

    applied_gen = APPLIED_MARK in gen
    applied_gyp = gyp_applied_ok(gyp)
    if applied_gen != applied_gyp:
        die("半应用状态（generator=%s / binding.gyp=%s），请人工核对"
            % (applied_gen, applied_gyp))
    if applied_gen:
        if check:
            ok = gen_applied_ok(gen) and gyp_applied_ok(gyp)
            print("shouwei-batch15 --check: 已应用，锚%s" % ("完整" if ok else "破坏"))
            sys.exit(0 if ok else 2)
        print("shouwei-batch15: 已应用过（哨兵在位），跳过")
        sys.exit(3)

    if check:
        errs = gen_check_anchors(gen)
        errs += ([] if gyp.count(GYP_CFLAG_OLD) == 1
                 else ["gyp CFLAG 锚计数 %d" % gyp.count(GYP_CFLAG_OLD)])
        errs += ([] if gyp.count(GYP_LD_LAST) == 1
                 else ["gyp LD 末元素锚计数 %d" % gyp.count(GYP_LD_LAST)])
        print("shouwei-batch15 --check: %s" % ("锚就绪" if not errs
                                               else "锚破坏/计数≠1: %s" % errs[:6]))
        sys.exit(0 if not errs else 2)

    gen = gen_apply(gen)
    gyp = gyp_apply(gyp)

    with open(gen_path, "w", encoding="utf-8") as f:
        f.write(gen)
    with open(gyp_path, "w", encoding="utf-8") as f:
        f.write(gyp)
    print("shouwei-batch15: 应用完成（generator：③+①b 类外×3+② Set×%d+%d+%d+数组×3"
          "+跨行×4+Q×4 / binding.gyp：撤 inline-hidden+unexported %d 枚）"
          % (N_SET_NUMBER, N_SET_INFOENV, N_SET_CSTR, len(UNEXPORTED17)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
