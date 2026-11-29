#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""scgate25 clickElementAtPoint 去屏录预检门 + 命中测试加 0.3s 消息超时（批次 25，2026-11-24）
——scgate25-batch25.py

起因同 displays25：官方 3.19.1 整个二进制里屏录预检（CGPreflightScreenCaptureAccess，经 dlsym 软链
0x18b94 内）只有 `ScreenCaptureStatus` 一个调用方；其余导出都不以它为门。我方
`ClickElementAtPoint` 在建系统级元素之前多了一道「屏录未授权 → {ok:false,method:"no_element",pid:0}」。

[S] 官方 ClickElementAtPoint@0xe288 主路径（0xea44-0xea90）：
  AXUIElementCreateSystemWide（null → no_system_wide，0xeb6c）
  → AXUIElementSetMessagingTimeout(sys, 0.3f)（0xea50-0xea60，0x3e99999a）
  → AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el)（0xea78）
  → CFRelease(sys) → err≠0 或 el==null → no_element（0xedac）
  → AXUIElementGetPid（0xea9c）→ …

我方 `AxHitTest` 已是 CreateSystemWide → CopyElementAtPosition，缺的只是 0.3s 超时（无响应的应用上
官方 0.3s 返回 no_element，我方走全局默认超时）。

后果：辅助功能已授权但屏录未授权的环境里，官方照常 AXPress 命中元素（只是随后的截图段拿不到图），
我方直接返回 no_element。该组合本机造不出来（lldb 启动是两者都不授权，先撞 AX 门），所以只有 [S]。

修改（2 op）：
  SG25-1 ClickElementAtPoint 删除屏录预检门
  SG25-2 AxHitTest 系统级元素 AXUIElementSetMessagingTimeout(sys, 0.3f)

用法：
  python3 scgate25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [SCGATE25-BATCH25-APPLIED]"

OPS = [
    ("SG25-1 clickElementAtPoint 去屏录预检门",
     '''  Napi::Object o = Napi::Object::New(env);
  if (!DroraPreflightScreenCaptureAccess()()) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", (double)(0));
    return o;
  }
''',
     '''  // [批次25 scgate25] 旧稿在此有「屏录预检未授权 → no_element」门。[S] 官方 ClickElementAtPoint@0xe288
  // 没有屏录预检（整个官方二进制里预检只有 ScreenCaptureStatus 一个调用方）；未授权屏录只影响
  // 后面的截图段（拿不到图 → 不设 screenshot 键）。
  Napi::Object o = Napi::Object::New(env);
'''),
    ("SG25-2 AxHitTest 0.3s 消息超时",
     '''  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return false;
  AXUIElementRef el = nullptr;
  bool ok = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el) == kAXErrorSuccess &&
            el != nullptr;
''',
     '''  AXUIElementRef sys = AXUIElementCreateSystemWide();
  if (sys == nullptr) return false;
  // [批次25 scgate25] [S] 0xea50-0xea60：命中测试前把系统级元素的消息超时设为 0.3s
  //（无响应的应用上官方 0.3s 即回 no_element，旧稿走 AX 全局默认超时）
  AXUIElementSetMessagingTimeout(sys, 0.3f);
  AXUIElementRef el = nullptr;
  bool ok = AXUIElementCopyElementAtPosition(sys, (float)x, (float)y, &el) == kAXErrorSuccess &&
            el != nullptr;
'''),
]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: scgate25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[scgate25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[scgate25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[scgate25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[scgate25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[scgate25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
