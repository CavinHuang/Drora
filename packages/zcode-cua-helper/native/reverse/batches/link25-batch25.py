#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""link25 链接完整性修复批（批次 25，2026-11-23）——link25-batch25.py

背景：扩展矩阵（parity/，按真实签名重写的 B 层）抓到我方两条稳定崩溃路径：
  - B/dragToPid/content-left|shift|middle：dragToPid(pid, x1,y1,x2,y2, button) 合法调用
    → SIGSEGV（pc=0）；lldb 附加取返回地址落在 DragToPid 调 PostToPidMouseEventMod 的 bl 上。
  - B/bg/session-mouseDownUp：后台会话里 mouseDownToWindowDetailedAsync 之后的
    mouseUpToWindowAsync → libuv-worker 线程 SIGSEGV（pc=0）；返回地址落在
    BackgroundInputWorker::RunMouseUp() 调 PostToPidMouseEventMod 的 bl 上。

根因（nm -m 实证）：两处都是「调用了运行时为 NULL 的符号」——
  1) 共享头 ax_native_shared.h 声明 PostToPidMouseEventMod(…, uint64_t flags)（修饰 …CGPointiy），
     定义却是 (…, uint32_t modFlags)（修饰 …CGPointij）：两个不同的 C++ 符号，调用方引用的
     …iy 从未定义，被 -undefined dynamic_lookup 静默放行，运行时 dlsym 查不到 → NULL。
  2) ZCodePostKeyboardEventToWindowImpl：ax_macos.mm 里只有带 static 的前向声明没有定义；
     真定义是 background_input_macos.mm 匿名 ns 内的局部符号（t，跨 TU 不可见）→ 调用点引用
     __ZN12_GLOBAL__N_134ZCodePostKeyboardEventToWindowImpl… 未定义 → 窗口定向键盘路径
     一旦走到即调 NULL。bg TU 在匿名 ns 闭合后已有全局 T 包装 ZCodePostKeyboardEventToWindow
     （官方同名符号 @0x525f8，6 批 T 级导出对齐落的），调用点改走它即可。
  官方产物内部未定义符号数=0；我方=2。门禁：parity/linkgate.mjs（nm -m 里不得有
  「dynamically looked up」的 __Z 符号）。

修改（6 op）：
  L25-1 共享头声明 uint64_t flags → uint32_t flags（与定义一致）
  L25-2 ax_macos.mm 的悬空前向声明 → 说明注释
  L25-3..6 ax_macos.mm 的 5 个调用点 ZCodePostKeyboardEventToWindowImpl → ZCodePostKeyboardEventToWindow
          （共享头声明、bg TU 全局定义）

用法：
  python3 link25-batch25.py <generate-mac-rebuilt.py>          # 应用
  python3 link25-batch25.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [LINK25-BATCH25-APPLIED]"
_FWD = "static bool ZCodePostKeyboardEventToWindowImpl(CGEventRef e, int32_t pid, uint32_t windowId);"
# (名称, 旧串, 新串, 期望命中次数)
OPS = [
    ("L25-1-header-flags-u32",
     r'"                            uint64_t flags);\n"',
     r'"                            uint32_t flags);\n"', 1),
    # 共享头补全局包装的声明（定义在 bg TU 匿名 ns 闭合之后，全局 T）；锚在下一行声明之前
    ("L25-1b-header-decl-postkey",
     '        "Napi::Array BoundsArray(Napi::Env env, const double b[4]);\\n"\n',
     '        "bool ZCodePostKeyboardEventToWindow(CGEventRef e, int32_t pid, uint32_t windowId);'
     '  // [批次25 link25] bg TU 全局 T（官方同名 @0x525f8）\\n"\n'
     '        "Napi::Array BoundsArray(Napi::Env env, const double b[4]);\\n"\n', 1),
    ("L25-2-fwd-decl-to-comment",
     _FWD,
     "// [批次25 link25] 键盘窗口路径跨 TU 走共享头的 ZCodePostKeyboardEventToWindow（bg TU 全局 T 符号，\n"
     "// 官方同名）——此前这里是仅有前向声明、无定义的 static（真定义是 bg TU 匿名 ns 内的局部符号，\n"
     "// 跨 TU 不可见）→ 未定义符号被 -undefined dynamic_lookup 放行 → 运行时调 NULL。", 1),
    ("L25-3-call-postkey",
     "windowId != 0 && ZCodePostKeyboardEventToWindowImpl(e, pid, windowId))",
     "windowId != 0 && ZCodePostKeyboardEventToWindow(e, pid, windowId))", 1),
    ("L25-4-call-sent-x2",
     "sent = ZCodePostKeyboardEventToWindowImpl(e, pid, windowId);",
     "sent = ZCodePostKeyboardEventToWindow(e, pid, windowId);", 2),
    ("L25-5-call-down",
     "ok = ZCodePostKeyboardEventToWindowImpl(down, pid, windowId) &&",
     "ok = ZCodePostKeyboardEventToWindow(down, pid, windowId) &&", 1),
    ("L25-6-call-up",
     "ZCodePostKeyboardEventToWindowImpl(up, pid, windowId)",
     "ZCodePostKeyboardEventToWindow(up, pid, windowId)", 1),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: link25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[link25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = []
    for name, old, _new, want in OPS:
        n = src.count(old)
        if n != want:
            bad.append(f"{name}: 锚命中 {n} 次（需 {want}）")
    if bad:
        print("[link25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[link25-batch25] --check 通过（{len(OPS)} 锚全部按期望次数命中，未写入）")
        return 0
    for name, old, new, _want in OPS:
        src = src.replace(old, new)
        print(f"[link25-batch25] 应用 {name}")
    if not src.endswith("\n"):
        src += "\n"
    src += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(src)
    print(f"[link25-batch25] 应用完成：{len(OPS)} op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
