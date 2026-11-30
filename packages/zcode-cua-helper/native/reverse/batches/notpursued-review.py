#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""不追清单再审补丁（2026-11-21 批次 8，域=不追清单再审）。

批次 7 lambda-blocks.md §三登记的 12 项不追清单逐项再审（用户指令=「所有」）的
落地补丁：①U 符号源码引入类收敛 + ③宿主模型双形态。全部为生成器源码段改动，
不动 binding.gyp（gyp 归 abi-eh 域）。

  P1  CFNumber 值串化 ×2 用点（ax-batch 槽 4 内联分支）对齐官方
      CoerceAxValueToString（0x2e2e4-0x2e3ac）snprintf %lld/%g 双形态：
      旧稿 to_string(long)/to_string(double) 整值同文、非整值 "5.500000" 与
      官方 "%g"→"5.5" 分歧（文本级真分歧，本批修正）；U 集去
      __ZNSt3__19to_stringEl。官方全二进制仅 4 个 to_string 用点：
      Ei@0x2c0b8（WarmAccessibilityTree missing-pid）/Ed@0x2c264（launch-key
      double）/Ej@0x32a60（LogEmptyCaptureDiagnostics wid 串）/Ey@0x38664
      （StoreToken axh-）。
  P2  LogEmptyCaptureDiagnostics 计数字段（windows_count/children_count，
      int64_t→to_stringEx）换 snprintf "%lld" 文本全同承载：官方该函数经
      [NSString stringWithFormat:]（0x32b4c）组串；U 集去 __to_stringEx。
  P3  strtol→strtoull ×3（AxhResolve + StableSessionIndex 纯数/尾段纯数）：
      官方 U 集有 _strtoull 无 _strtol，唯一用点 StableSessionIndex@0x719cc
      （0x719bc-0x719e4：digit 门→strtoull(.,10)→end 解析门）。行为等价面：
      三用点均 digit/生成串门控恒非负，值 ≤LLONG_MAX 时逐位同文；>LLONG_MAX
      数串（StableSessionIndex 可达面）换官方 ULLONG_MAX 饱和语义=忠实度修正。
  P4  PipRunOnMainSync 双宿主形态 #ifdef：官方 0x83650 = [NSThread
      isMainThread]?直调:dispatch_sync(main,__block bool 包装块)（零调用点；
      pip C 面 pip_stop 0x83364/pip_stop_target 0x84118/pip_clear_dismissed
      0x83b84/pip_set_enabled 0x8524 各自内联同型；Int64 变体仅剩死码
      block_invoke@0x90b78）。-DDRORA_PIP_HOST_HELPER 编译官方 helper 形态
      （本批不注 -D，默认 node 形态零行为差）；并勘误旧注「官方 uint64 deadline
      参数即此超时」——官方超时在调用方 VerifiedPipStartWorker 构造参数
      steady_clock deadline（0x90bac C2 签名），不在本函数。
  P5  pthread_main_np→[NSThread isMainThread] 全量（47 用点）：官方主线程探针
      全走 [NSThread isMainThread]（0x8366c 类引用+0x83670
      objc_msgSend$isMainThread），官方 U 集无 _pthread_main_np。语义等价
      （均判宿主主 pthread）；U 集去 _pthread_main_np、补 _NSThread。

取证：官方 addon（sha a468e3b1…/3.18.2）otool -tV 反汇编（/tmp/axnv-disasm.txt）
+ nm -p 双侧符号表 U 差集。锚文本以批次 7 lambda-blocks 合入后的生成器现状
（14958 行）为准；assert 失败即非零退出（锚漂移=先复盘再改，不盲写）。
演练：/tmp/notpursued-review（生成器+gyp+data 副本 → 本补丁 → 重生成 .mm →
node-gyp configure 全新构建 → nm U 差集收敛验证 → probe-matrix-v2 双 addon
对照回归，净差 0）。
"""

import sys


def main() -> int:
    if len(sys.argv) != 2:
        print("用法: python3 batches/notpursued-review.py <generate-mac-rebuilt.py 路径>", file=sys.stderr)
        return 2
    path = sys.argv[1]
    with open(path, encoding="utf-8") as f:
        s = f.read()
    orig = s

    # —— P1：CFNumber 值串化 ×2（bv 槽/v 槽同文内联分支）——
    p1_old = """        long li = (long)d;
        std::string vs = (d == (double)li) ? std::to_string(li) : std::to_string(d);
"""
    p1_new = """        // [S/勘误 2026-11-21 不追清单再审①] 对齐官方 CoerceAxValueToString
        // （0x2e2e4-0x2e3ac）与自建同名承载 AxCoerceValueToString 的 %lld/%g 双
        // 形态：旧稿 to_string(long)/to_string(double) 整值同文、非整值
        // "5.500000" 与官方 "%g"→"5.5" 分歧（文本级真分歧，本批修正）；U 集去
        // __ZNSt3__19to_stringEl（官方全二进制仅 Ei@0x2c0b8/Ed@0x2c264/
        // Ej@0x32a60/Ey@0x38664 四用点，无 El/Ex）。
        double t = (double)(long long)d;
        char numBuf[64];
        if (d == d && d >= -9223372036854775808.0 && d < 9223372036854775808.0 && d == t) {
          snprintf(numBuf, sizeof(numBuf), "%lld", (long long)d);
        } else {
          snprintf(numBuf, sizeof(numBuf), "%g", d);
        }
        std::string vs(numBuf);
"""
    n = s.count(p1_old)
    assert n == 2, f"P1 锚计数 {n} != 2（ax-batch 槽 4 双内联分支）"
    s = s.replace(p1_old, p1_new)

    # —— P2：LogEmptyCaptureDiagnostics 计数字段 snprintf 化 ——
    p2a_old = """  std::string s = std::string(reason) +
      " pid=" + std::to_string(pid) +
"""
    p2a_new = """  // [S/① 2026-11-21 不追清单再审] 官方本函数经 [NSString stringWithFormat:]
  // （0x32b4c）组串（wid 串另走 to_stringEj@0x32a60 push_back 逗号拼接）；计数
  // 字段换 snprintf "%lld" 文本全同承载（含负值 wcount=-1/childrenCount=-25212
  // 族），U 集去 __ZNSt3__19to_stringEx。
  char wcBuf[24], ccBuf[24];
  snprintf(wcBuf, sizeof(wcBuf), "%lld", (long long)wcount);
  snprintf(ccBuf, sizeof(ccBuf), "%lld", (long long)childrenCount);
  std::string s = std::string(reason) +
      " pid=" + std::to_string(pid) +
"""
    assert s.count(p2a_old) == 1, "P2 前置锚未命中"
    s = s.replace(p2a_old, p2a_new)

    p2b_old = """      " windows_count=" + std::to_string(wcount) +
"""
    p2b_new = """      " windows_count=" + std::string(wcBuf) +
"""
    assert s.count(p2b_old) == 1, "P2 wcount 锚未命中"
    s = s.replace(p2b_old, p2b_new)

    p2c_old = """      " children_count=" + std::to_string(childrenCount);
"""
    p2c_new = """      " children_count=" + std::string(ccBuf);
"""
    assert s.count(p2c_old) == 1, "P2 childrenCount 锚未命中"
    s = s.replace(p2c_old, p2c_new)

    # —— P3：strtol→strtoull ×3 ——
    p3a_old = """  long n = strtol(ref.c_str() + 4, &end, 10);
  if (end == nullptr || *end != '\\0' || n < 1 || n > (long)g_axh.size()) return false;
"""
    p3a_new = """  // [① 2026-11-21 不追清单再审] 官方 U 集有 _strtoull 无 _strtol（唯一用点
  // StableSessionIndex 0x719cc）；axh 解析为本仓 scaffolding（官方 "axh-" 字面
  // 仅 StoreToken 0x3866c 一处引用、无回解析调用点）——换 strtoull 对齐 U 集：
  // 输入由 AxhRef 生成恒非负，越界/残留字符/负号回绕均落拒绝路径，行为不变。
  unsigned long long n = strtoull(ref.c_str() + 4, &end, 10);
  if (end == nullptr || *end != '\\0' || n < 1 || n > (unsigned long long)g_axh.size()) return false;
"""
    assert s.count(p3a_old) == 1, "P3 AxhResolve 锚未命中"
    s = s.replace(p3a_old, p3a_new)

    p3b_old = """    if (allDigit) { long n = strtol(id.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
"""
    p3b_new = """    // [S/① 2026-11-21] 官方 0x719cc strtoull 形态：>LLONG_MAX 数串饱和
    // ULLONG_MAX 后 (n-1)%11（旧 strtol 饱和 LLONG_MAX，边界文异——忠实度修正）。
    if (allDigit) { unsigned long long n = strtoull(id.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
"""
    assert s.count(p3b_old) == 1, "P3 纯数规则锚未命中"
    s = s.replace(p3b_old, p3b_new)

    p3c_old = """      if (allDigit) { long n = strtol(tail.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
"""
    p3c_new = """      if (allDigit) { unsigned long long n = strtoull(tail.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
"""
    assert s.count(p3c_old) == 1, "P3 尾段纯数锚未命中"
    s = s.replace(p3c_old, p3c_new)

    # —— P4：PipRunOnMainSync 双宿主形态 ——
    p4_old = """// [S] PipRunOnMainSync 同名语义：同步跑到宿主主队列取 bool。NSWindow 只能主线程实例化
// （"NSWindow should only be instantiated on the main thread!" 断言，2026-11-20 实证），而
// node 宿主主线程不 drain 主队列 → 2s 超时返回 false——与官方 [E] node 直调 verified 同步版
// 恒 false 同构（官方 uint64_t deadline 参数即此超时）；Electron 等有泵宿主则真执行。
static bool PipRunOnMainSync(bool (^block)(void)) {
  if (pthread_main_np() == 1) return block();  // 已在宿主主线程（JS 调用线程）直接执行
  dispatch_group_t grp = dispatch_group_create();
"""
    p4_new = """// [S/双宿主形态 2026-11-21 不追清单再审③] 官方 PipRunOnMainSync@0x83650（符号
// __ZL16PipRunOnMainSyncU13block_pointerFbvE 与自建同名同参）：objc_retain →
// [NSThread isMainThread]（0x8366c 类引用 + 0x83670 objc_msgSend$isMainThread）真→
// 直调块 invoke（0x83678 ldr+blr）；假→栈块{__block bool 结果（byref sp+0x30 族）、
// retain 块（copy_helper _Block_object_assign）}→ dispatch_sync(__dispatch_main_q)
// （0x836ec）→ byref forwarding 读结果（0x836f4/0x836f8）→ _Block_object_dispose。
// 官方二进制内该函数零调用点：pip C 面（pip_stop 0x83364/pip_stop_target 0x84118/
// pip_clear_dismissed 0x83b84/pip_set_enabled 0x8524）各自内联同型
// isMainThread?直调:dispatch_sync 模式（___pip_*_block_invoke 族）；Int64 变体
// ____ZL21PipRunOnMainSyncInt64U13block_pointerFxvE 仅剩死码 block_invoke@0x90b78。
// ——两种宿主形态的依据——
// 官方宿主=ZCode Computer Use.app helper：主 runloop 有泵，off-main 的
// dispatch_sync(main) 可返回；本仓宿主=node：主线程跑 libuv、不 drain 主
// dispatch 队列，off-main 调用方（VerifiedPipStartWorker 等 AsyncWorker 线程）
// dispatch_sync 必死锁——node 形态以 dispatch_async+group_wait 2s 超时承载
// （超时返回 false）。勘误：官方的超时语义不在本函数，而在调用方
// VerifiedPipStartWorker 构造参数 steady_clock deadline（0x90bac C2 签名
// …y+NS2_6chrono10time_point…）；旧注「官方 uint64 deadline 参数即此超时」系混淆。
// 双形态以编译开关承载：-DDRORA_PIP_HOST_HELPER（需 gyp 注 -D，本批不动 gyp）
// 编译官方 helper 形态（未来 helper 宿主迁移/形态取证）；默认编译 node 形态
// （本仓构建零行为差）。两形态在 node 直调矩阵下行为一致：JS 调用线程=宿主
// 主线程 → 均走直调分支（[E] probe-matrix 双 addon 对照）。
static bool PipRunOnMainSync(bool (^block)(void)) {
#if defined(DRORA_PIP_HOST_HELPER)
  if ([NSThread isMainThread]) return block() ? true : false;
  __block bool ok = false;
  dispatch_sync(dispatch_get_main_queue(), ^{ ok = block(); });
  return ok;
#else
  if ([NSThread isMainThread]) return block();  // 已在宿主主线程（JS 调用线程）直接执行
  dispatch_group_t grp = dispatch_group_create();
"""
    assert s.count(p4_old) == 1, "P4 前置锚未命中"
    s = s.replace(p4_old, p4_new)

    p4b_old = """  if (dispatch_group_wait(grp, dispatch_time(DISPATCH_TIME_NOW, (int64_t)2 * NSEC_PER_SEC)) != 0)
    return false;  // 无泵宿主：主队列死信（block 迟到执行的读写竞争可容忍，结果已丢弃）
  return ok;
}
"""
    p4b_new = """  if (dispatch_group_wait(grp, dispatch_time(DISPATCH_TIME_NOW, (int64_t)2 * NSEC_PER_SEC)) != 0)
    return false;  // 无泵宿主：主队列死信（block 迟到执行的读写竞争可容忍，结果已丢弃）
  return ok;
#endif
}
"""
    assert s.count(p4b_old) == 1, "P4 尾锚未命中"
    s = s.replace(p4b_old, p4b_new)

    # —— P5：pthread_main_np→[NSThread isMainThread] 全量 ——
    c_ne = s.count("pthread_main_np() != 1")
    c_eq = s.count("pthread_main_np() == 1")
    c_bare = s.count("if (pthread_main_np()) ")
    assert c_ne == 42, f"P5 !=1 计数 {c_ne} != 42"
    assert c_eq == 3, f"P5 ==1 计数 {c_eq} != 3（P4 已消其一）"
    assert c_bare == 2, f"P5 裸调用计数 {c_bare} != 2"
    s = s.replace("pthread_main_np() != 1", "![NSThread isMainThread]")
    s = s.replace("pthread_main_np() == 1", "[NSThread isMainThread]")
    s = s.replace("if (pthread_main_np()) ", "if ([NSThread isMainThread]) ")
    p5_old = "#include <pthread.h>  // pthread_main_np（PiP 主线程判定）"
    p5_new = ("#include <pthread.h>  // （历史保留）主线程判定原用 pthread_main_np；"
              "2026-11-21 不追清单再审①/③ 全量换官方\n"
              "// [NSThread isMainThread] 形态（官方 0x8366c 类引用 + 0x83670 "
              "objc_msgSend$isMainThread，U 集无 _pthread_main_np）——语义等价\n"
              "// （均判宿主主 pthread），U 集去 _pthread_main_np、补 _NSThread。")
    assert s.count(p5_old) == 1, "P5 include 注释锚未命中"
    s = s.replace(p5_old, p5_new)

    for pat in ("pthread_main_np() != 1", "pthread_main_np() == 1", "if (pthread_main_np())"):
        assert pat not in s, f"P5 残留可执行形态 {pat}（注释 prose 提及不算）"
    assert "std::to_string(li)" not in s and "to_string(wcount)" not in s \
        and "to_string(childrenCount)" not in s, "P1/P2 残留旧串化"
    assert s.count("strtol(") == 0, "P3 残留 strtol"

    if s == orig:
        print("无改动（不应发生）", file=sys.stderr)
        return 1
    with open(path, "w", encoding="utf-8") as f:
        f.write(s)
    print(f"notpursued-review: 5 组补丁全命中并写回（{orig.count(chr(10)) + 1} → {s.count(chr(10)) + 1} 行）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
