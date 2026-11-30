#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""盘点收口批次补丁（inventory-cleanup，2026-11-20 缺口裁决员）。

来源：未知缺口盘点（双 addon 探针 /tmp/axdiff/*.mjs + 全量 dump/符号差分）三类裁决中
被判为「独立小块（<50 行估算）」的 ②类项——不属六域批次范围、可独立成补丁：

  C1 responsibleProcessPid 实义化（缺口：官方独有 cstring
     responsibility_get_pid_responsible_for_pid 即 libresponsibility 私有符号
     dlsym 名；自建恒 -1 探针形态桩，cstring/源码 0 命中）。
     dlopen+RTLD_DEFAULT 双探弱解析（同 TCC.db 域 libsqlite3 模式），
     失败/坏参回退 -1 保持 v2 矩阵探针格双侧一致。

③类大块登记（不实现，下批处置）见 batches/inventory-cleanup.md 登记表。
本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换 → 写回。
assert 失败非零退出并打印锚名。
"""
import sys
from pathlib import Path

GENERATOR = Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"

# (锚名, 旧文本, 新文本)。旧文本必须在生成器中恰好出现一次。
PATCHES = [
    # ============================================================
    # C1 responsibleProcessPid：dlsym libresponsibility 实义化
    # ============================================================
    (
        "C1-responsible-pid-dlsym",
        """Napi::Value Mac_responsibleProcessPid(const Napi::CallbackInfo &info) {
  return Napi::Number::New(info.Env(), -1);
}""",
        """Napi::Value Mac_responsibleProcessPid(const Napi::CallbackInfo &info) {
  // [S] 官方独有 cstring responsibility_get_pid_responsible_for_pid = libresponsibility
  // 私有符号 dlsym 名（2026-11-20 盘点：自建 cstring/源码子串 0 命中，恒 -1 探针桩；
  // 官方配套 dlsym 导入路径）。弱解析模式同 TCC.db 域 libsqlite3（dlopen 显式路径
  // + RTLD_DEFAULT 双探）。[E] 无参/非数字 → -1（v2 矩阵探针格双侧一致保持）；
  // [I] 生产语义 (pid)：责任进程 pid；符号不可用/查询失败/pid<1 → -1（签名按
  // WebKit 同名声明 int(int) 族）。libresponsibility 无公开头文件，不引入链式依赖。
  if (!IsArgNumber(info, 0)) return Napi::Number::New(info.Env(), -1);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  if (pid < 1) return Napi::Number::New(info.Env(), -1);
  static int (*g_respPid)(pid_t) = nullptr;
  static bool g_respResolved = false;
  if (!g_respResolved) {
    void *h = dlopen("/usr/lib/system/libresponsibility.dylib", RTLD_LAZY | RTLD_LOCAL);
    if (h != nullptr)
      g_respPid = (int (*)(pid_t))dlsym(h, "responsibility_get_pid_responsible_for_pid");
    if (g_respPid == nullptr)
      g_respPid = (int (*)(pid_t))dlsym(
          RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
    g_respResolved = true;
  }
  if (g_respPid == nullptr) return Napi::Number::New(info.Env(), -1);
  return Napi::Number::New(info.Env(), g_respPid((pid_t)pid));
}""",
    ),
]


def main() -> int:
    src = GENERATOR.read_text(encoding="utf-8")
    applied = 0
    for name, old, new in PATCHES:
        count = src.count(old)
        if count != 1:
            print(f"ANCHOR-FAIL {name}: 旧文本出现 {count} 次（要求 1 次）", file=sys.stderr)
            return 2
        src = src.replace(old, new, 1)
        applied += 1
        print(f"ok {name}")
    GENERATOR.write_text(src, encoding="utf-8")
    print(f"applied {applied}/{len(PATCHES)} patches -> {GENERATOR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
