#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""SDK 26.2 钉扎域补丁（批次 20，2026-11-22）——sdk262-pin-batch20.py-batch19.py

任务=迁移施工 3·SDK 26.2 钉扎：binding.gyp 两处编译 -isysroot（waitstate_arc 与
rebuilt 两目标 OTHER_CFLAGS）+ 新增主目标链接 -isysroot（OTHER_LDFLAGS 头位）由
<!(xcrun --sdk macosx --show-sdk-path) 动态解析改钉
/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk
（带存在性探测：SDK 目录缺席时 gyp configure 打印 FATAL 并 exit 2 失败——
fail-fast 显式登记，禁静默回退；gyp 对 <!() 非零退出的致命性本会话实测在案）。
另同步 build-cua-helper-app.mjs 产物 SHA-256 钉扎基线（第八十八轮 8faae0a6…→
本批钉扎重建产物）。生成器零触碰（src 双文件与生成器 diff=0，--verify 绿）。

【机制（本会话逐环实测）】xcrun --sdk macosx --show-sdk-path 现解析至
/Applications/Xcode.app/.../MacOSX26.2.sdk（xcode-select=Xcode.app），但链接步
LDFLAGS 无 -isysroot——clang 驱动默认 -syslibroot=/Library/Developer/CommandLineTools/
SDKs/MacOSX.sdk（=26.5，clang -v 实拍 ld 行），故产物 LC_BUILD_VERSION sdk=26.5
（混合轨：编译 26.2/链接 26.5）。官方基准=26.2。钉扎后编译+链接双轨 26.2。
SDK 在位证据：SDKSettings CanonicalName=macosx26.2（PlistBuddy 实测）；Xcode SDKs
目录 MacOSX26.2.sdk→MacOSX.sdk 符号链接。

用法：
  python3 sdk262-pin-batch20.py-batch19.py [binding.gyp] [build-cua-helper-app.mjs] [--check]
  缺省目标=本脚本相对路径 ../../binding.gyp 与 ../../../../../build-cua-helper-app.mjs
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
回滚=本脚本三锚逆向替换（或 git checkout 两文件）+ isysroot 回动态解析即回 26.5
形态（链接轨还原 clang 驱动默认）。
"""

import sys

PROBE = (
    "<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/"
    "Developer/SDKs/MacOSX26.2.sdk; if [ -d \\\"$S\\\" ]; then echo \\\"$S\\\"; "
    "else echo \\\"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S "
    "(no silent fallback; install Xcode 26.2 SDK or revert the pin per "
    "batches/batches/sdk262-pin-batch20.py-batch19.md)\\\" >&2; exit 2; fi)"
)

OLD_SHA = "8faae0a624e010f619585090e6a26b1ddf6daacd56c8e69d0acbc0b556e77291"
NEW_SHA = "8987ccb997bb6906d268e3ac21a3bc1518b61ce2525ba54c9c11e3c7861ce947"

SHA_COMMENT = """  // 批次 20（2026-11-22，SDK 26.2 钉扎——迁移施工 3）：binding.gyp 两处编译
  // -isysroot 与主目标链接 -isysroot（OTHER_LDFLAGS 头位）钉扎 MacOSX26.2（存在性
  // 探测 fail-fast：SDK 缺席即 gyp configure FATAL 退出，禁静默回退）。机制实测：
  // xcrun 动态解析下编译轨=Xcode 26.2 而链接轨取 clang 驱动默认 -syslibroot=CLT
  // MacOSX.sdk(26.5)——产物 LC_BUILD_VERSION sdk=26.5（官方基准=26.2）；钉扎后双侧
  // sdk=26.2（沙箱 otool 复测），nm 符号面逐行 diff=0（编译轨恒 26.2，仅链接轨
  // 换轨；字节差=load commands 37B+__LINKEDIT 788B，__text 代码零差）。行为面
  // probe-matrix-v2 三重 D(new,base)=0 格/三自噪集全 0、受控 E2E ret 12/12
  // new≡base（事件流三方 12/12 一致）、136 导出+生成器 --verify 双文件绿。canon
  // 口径随批升 v2.1（nmdiff19：__GLOBAL__sub_I 族归一常开+--seqnorm 序号归一开关），
  // 账簿重开：v2 151/43,372B+222/61,940B → v2.1 147/42,200B+221/60,908B（差=族
  // 4+1 枚出口径面，ledger multiTU 桶 4 行随 v2.1 溶解，TSV 存档不改）。产物
  // 960,776B 同尺寸；若整合员终次重建 sha 异（链接时间戳/adhoc 签名已知非确定族，
  // 第八十八轮诚实分界②先例）以重建值再钉本常量并复跑 136 导出门。
"""

# (文件, 锚 id, 旧文本, 新文本)
OPS = [
    (
        "binding",
        "sdkpin-waitstate-cflags",
        '''                "-isysroot",
                "<!(xcrun --sdk macosx --show-sdk-path)",
                "-fobjc-arc"''',
        '''                "-isysroot",
                "''' + PROBE + '''",
                "-fobjc-arc"''',
    ),
    (
        "binding",
        "sdkpin-rebuilt-cflags",
        '''                "-isysroot",
                "<!(xcrun --sdk macosx --show-sdk-path)"
              ],''',
        '''                "-isysroot",
                "''' + PROBE + '''"
              ],''',
    ),
    (
        "binding",
        "sdkpin-rebuilt-ldflags",
        '''              "OTHER_LDFLAGS": [
                "-framework",''',
        '''              "OTHER_LDFLAGS": [
                "-isysroot",
                "''' + PROBE + '''",
                "-framework",''',
    ),
    (
        "buildmjs",
        "sdkpin-sha-baseline",
        '''  "''' + OLD_SHA + '''";''',
        SHA_COMMENT + '''  "''' + NEW_SHA + '''";''',
    ),
]


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    args = [a for a in argv if a != "--check"]
    if len(args) > 2:
        print(__doc__)
        return 2
    script_dir = __file__.rsplit("/", 1)[0]
    binding = args[0] if len(args) >= 1 else script_dir + "/../../binding.gyp"
    buildmjs = args[1] if len(args) >= 2 else script_dir + "/../../../../build-cua-helper-app.mjs"
    paths = {"binding": binding, "buildmjs": buildmjs}
    texts = {}
    for key, p in paths.items():
        try:
            texts[key] = open(p, encoding="utf-8").read()
        except OSError as e:
            print(f"ANCHOR-FAIL: 目标不可读 {p}: {e}")
            return 2

    applied_probe = texts["binding"].count("batch20 SDK pin: MacOSX26.2.sdk missing")
    applied_sha = texts["buildmjs"].count(NEW_SHA)
    if applied_probe >= 3 and applied_sha >= 1:
        print("已应用（检测到 sdk262-pin-batch20 钉扎标记：binding×%d+sha×%d）" % (applied_probe, applied_sha))
        return 0 if check_only else 3

    fail = False
    for key, anchor, old, _new in OPS:
        cnt = texts[key].count(old)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {anchor} (count={cnt}, 期望 1) @ {paths[key]}")
            fail = True
    if fail:
        return 2
    if check_only:
        print("CHECK OK: 4 锚全部在位唯一（binding.gyp×3 + build-cua-helper-app.mjs×1）")
        return 0

    for key, anchor, old, new in OPS:
        texts[key] = texts[key].replace(old, new, 1)
        print(f"  - {anchor} applied @ {paths[key]}")

    import json
    json.loads(texts["binding"])  # binding.gyp 仍为合法 JSON
    for key, p in paths.items():
        with open(p, "w", encoding="utf-8", newline="") as f:
            f.write(texts[key])
    print(f"OK: 4 ops applied -> {binding} + {buildmjs}（binding.gyp JSON 合法性已验）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
