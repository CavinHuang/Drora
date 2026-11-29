#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""compiler-eh（批次 8，2026-11-21）：编译器与 EH 形态对齐——binding.gyp mac target 两处编译形态改动。

域：编译器/EH 形态。本批不改任何源码与生成器，只改 binding.gyp 的
ax_native_mac_rebuilt xcode_settings（编译/链接形态优先于源码改动的特殊批）：

  P1-cpp-exceptions  增 "GCC_ENABLE_CPP_EXCEPTIONS": "YES"
      ——官方 ax_native.node 带 C++ EH 运行时（U 符号 ___gxx_personality_v0 /
      ___cxa_begin_catch / __ZSt9terminatev + 本地符号 ___clang_call_terminate
      @0x80960），自建现况是 node 头 common.gypi 注入的 -fno-exceptions（U 符号
      ___objc_personality_v0）。开 YES 后 -fno-exceptions 不再注入，clang++ 缺省
      EH 生效，官方 EH 符号族自动涌现（演练实测：clang_call_terminate/
      cxa_begin_catch/ZSt9terminatev 全部涌现）。
      NAPI_DISABLE_CPP_EXCEPTIONS 保留不动——官方二进制 1732 处直调
      ThrowAsJavaScriptException（no-exceptions 编码风格）+ 全二进制仅 1 处
      cxa_begin_catch（在 clang_call_terminate 内）+ 0 处用户 catch 块，证明官方
      也是 NAPI_DISABLE_CPP_EXCEPTIONS 与 EH 共存形态。
  P2-deployment-target  MACOSX_DEPLOYMENT_TARGET 12.0 → 11.0
      ——官方 LC_BUILD_VERSION minos 11.0（自建原 12.0）；11.0 还使 ld 恢复
      __DATA_CONST __mod_init_func 段（官方同款；12.0 产出 __TEXT __init_offsets，
      官方没有该段）。

优化级别 -O3 不动：官方/自建逐函数体积比中位数 1.000（125 共享符号 112 个在
±10% 内；对 EH 演练版 n=83 中位数仍 1.000）——官方与 node-gyp Release 缺省 -O3
同级。-fno-rtti 不动：双方 __ZTI 引用均 0。-gdwarf-2 不动：双方最终二进制均无
DWARF 段（链接产物不含调试段，旗标不可观测）。

前置门：官方 ax_native.node sha256 必须 = a468e3b1…（3.18.2 发行物）。
用法：
  python3 batches/compiler-eh.py [--root DIR]
    DIR=binding.gyp 所在目录（默认本脚本所在目录的上一级 native/reverse/）；
    演练传 /tmp 副本目录。
锚失败 → 非零退出并打印锚名（count≠1 即失败；已应用过的锚同样非零退出）。
落地后 gyp 改动需重新 configure：删 build/ 后 node-gyp configure + make。
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from pathlib import Path

OFFICIAL = Path(
    "~/.zcode/computer-use/ZCode Computer Use.app/Contents/"
    "Resources/ax_native.node"
).expanduser()
OFFICIAL_SHA256 = (
    "a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d"
)
OFFICIAL_VERSION = "3.18.2"  # Info.plist CFBundleShortVersionString（批次 6 实读）

# ---------------------------------------------------------------------------
# 补丁（name, file, old, new）——old 必须在目标文件中恰好出现 1 次。
# 单锚原子覆盖两处改动（GCC_ENABLE_CPP_EXCEPTIONS 插入 + 部署目标 12.0→11.0），
# 避免两锚先后应用时的中间态。
# ---------------------------------------------------------------------------

GYP = "binding.gyp"

ANCHOR_OLD = (
    '            "xcode_settings": {\n'
    '              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",\n'
    '              "MACOSX_DEPLOYMENT_TARGET": "12.0",'
)
ANCHOR_NEW = (
    '            "xcode_settings": {\n'
    '              "CLANG_CXX_LANGUAGE_STANDARD": "c++17",\n'
    '              "GCC_ENABLE_CPP_EXCEPTIONS": "YES",\n'
    '              "MACOSX_DEPLOYMENT_TARGET": "11.0",'
)

PATCHES: list[tuple[str, str, str, str]] = [
    (
        "P1-cpp-exceptions+P2-deployment-target-11",
        GYP,
        ANCHOR_OLD,
        ANCHOR_NEW,
    ),
]


def check_baseline() -> int:
    """前置门：官方二进制 sha 必须等于 3.18.2 发行物 a468e3b1…（证据基准）。"""
    if not OFFICIAL.is_file():
        print(f"BASELINE-FAIL 官方二进制不存在：{OFFICIAL}", file=sys.stderr)
        return 2
    digest = hashlib.sha256(OFFICIAL.read_bytes()).hexdigest()
    if digest != OFFICIAL_SHA256:
        print(
            f"BASELINE-FAIL 官方 sha256={digest} ≠ {OFFICIAL_SHA256}（3.18.2 发行物）",
            file=sys.stderr,
        )
        return 2
    print(f"baseline ok: {OFFICIAL.name} sha256={digest}（{OFFICIAL_VERSION} 发行物）")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="批次 8 编译器/EH 形态对齐（binding.gyp mac target）"
    )
    parser.add_argument(
        "--root",
        default=str(Path(__file__).resolve().parent.parent),
        help="binding.gyp 所在目录（默认 native/reverse/；演练传 /tmp 副本目录）",
    )
    args = parser.parse_args()
    root = Path(args.root).resolve()

    rc = check_baseline()
    if rc:
        return rc

    applied = 0
    for name, filename, old, new in PATCHES:
        path = root / filename
        if not path.is_file():
            print(f"ANCHOR-FAIL {name}: 目标文件不存在 {path}", file=sys.stderr)
            return 2
        src = path.read_text(encoding="utf-8")
        count = src.count(old)
        if count != 1:
            hint = (
                "（锚 0 次：可能已应用过本补丁）"
                if count == 0 and new in src
                else ""
            )
            print(
                f"ANCHOR-FAIL {name}: 旧文本出现 {count} 次（要求 1 次）@ {filename}{hint}",
                file=sys.stderr,
            )
            return 2
        path.write_text(src.replace(old, new, 1), encoding="utf-8")
        applied += 1
        print(f"ok {name} -> {filename}")
    print(f"applied {applied}/{len(PATCHES)} patches -> {root}")
    print("提醒：gyp 已改，重构建需删 build/ 后 node-gyp configure + make 全量。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
