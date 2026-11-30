#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""displays25 `displays` 去掉屏录预检门（批次 25，2026-11-24）——displays25-batch25.py

发现方式：未授权态 A 层全矩阵（`parity-matrix.mjs --tiers A --untrusted`，lldb 无信任宿主）：
`A/displays (generic) forms=456 same=0 stable=60`——授权态下两侧一致，无信任宿主里全不一致。

[E] 无信任宿主（lldb 启动，屏录预检为 denied）：
  官方  displays() → [{id:3,bounds:[0,0,2560,1440],main:true,scale_factor:1},{id:2,…}]
        screenCaptureStatus() → "denied"
  我方  displays() → []          screenCaptureStatus() → "denied"

[S] 官方 Displays@0x19908 全函数：napi_create_array（0x19950）→ CGGetActiveDisplayList(16, …)
（0x199b8，失败才返回空数组 0x199bc）→ CGMainDisplayID（0x19a0c）→ 逐屏条目。函数体内没有
任何屏录预检 / AX 信任门。我方的 `DroraPreflightScreenCaptureAccess()` 门（旧注「5e displays
门控枚举（[E] denied→[]）」）是早期版本的观测残留，对当前官方不成立。

修改（1 op）：
  DS25-1 `Displays` 删除屏录预检门；注释勘误。CGGetActiveDisplayList 失败 → 空数组 保持。

用法：
  python3 displays25-batch25.py <generate-mac-rebuilt.py> [--check]
重复应用退出 3；--check 且已应用退出 0；锚缺失/次数不符退出 2。
"""
import sys

SENTINEL_MARKER = "# [DISPLAYS25-BATCH25-APPLIED]"

OLD = r'''// —— 5e displays 门控枚举（[E] denied→[]；granted=DisplayInfo 契约形状）——
Napi::Value Displays(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!DroraPreflightScreenCaptureAccess()()) return Napi::Array::New(env, 0);
  uint32_t ids[16] = {0};'''
NEW = r'''// —— 5e displays 枚举（DisplayInfo 契约形状）——
// [批次25 displays25 勘误] 旧稿在函数首有屏录预检门（旧注「[E] denied→[]」）。[S] 官方
// Displays@0x19908 函数体内没有任何权限门：只有 CGGetActiveDisplayList 失败才回空数组。
// [E] lldb 无信任宿主里屏录预检为 denied，官方照常返回两块屏、我方修前返回 []。
Napi::Value Displays(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  uint32_t ids[16] = {0};'''

OPS = [("DS25-1 displays 去屏录预检门", OLD, NEW)]


def main():
    args = sys.argv[1:]
    check = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        print("usage: displays25-batch25.py <generate-mac-rebuilt.py> [--check]")
        return 2
    path = paths[0]
    src = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in src:
        print(f"[displays25-batch25] 已应用（{SENTINEL_MARKER} 在位）")
        return 0 if check else 3
    bad = [f"{name}: 锚命中 {src.count(old)} 次（需 1）" for name, old, _ in OPS if src.count(old) != 1]
    if bad:
        print("[displays25-batch25] 锚校验失败：\n  " + "\n  ".join(bad))
        return 2
    if check:
        print(f"[displays25-batch25] --check 通过（{len(OPS)} 组锚全部唯一命中，未写入）")
        return 0
    out = src
    for name, old, new in OPS:
        out = out.replace(old, new)
        print(f"[displays25-batch25] 应用 {name}")
    if not out.endswith("\n"):
        out += "\n"
    out += SENTINEL_MARKER + "\n"
    open(path, "w", encoding="utf-8").write(out)
    print(f"[displays25-batch25] 应用完成：{len(OPS)} 组 op → {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
