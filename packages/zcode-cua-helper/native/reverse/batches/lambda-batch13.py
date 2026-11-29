#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""lambda 真块与全局尾巴域（批次 13，2026-11-21）——lambda-batch13.py

任务：①lambda 家族逐体甄别（结论=零新真块转换，全部归档既有裁定，见同名 .md）；
②剩余串收口——本补丁只落 4 项可安全落地串：
  L1 os_log 类别 "PointsOfInterest"→"pip"：官方 13 处 os_log_create 全部为
     ("dev.zcode.cua-helper","pip")（cold 节 0x936d4-0x93a04 逐字 [S]），
     我方唯一发射器 PipSignpostLog 类别错配；类别串纯日志面，非身份串
     （drora-rename.md 豁免区 2 只 Drora 化 bundle id，subsystem 保持官方）。
  L2 ivar 改名 _presentationSerial→_visibilityEpoch：官方 +0x70 槽名
     [S]（ivar 面官方名清单 0xa54xx methname 节；我方注释本就标注
     「+0x70 _visibilityEpoch：呈现/遮蔽序」——c4 §一 A2/A4 移交表登记
     「无承载可挂」系误判，承载在位仅名异）。纯改名零行为。
  L3 ivar 改名 _interactionGestureVisibilityEpochSlot→_interactionGestureVisibilityEpoch
     （官方名逐字；Slot 后缀为我方派生名）。
  L4 ivar 改名 _syntheticReservationToken→_interactionSyntheticReservationToken
     （官方名逐字；我方漏 interaction 前缀，与既有
     _interactionGestureReservationToken 同族形态）。
其余 93 串（rename 豁免 45/死串 3/块描述符死码 1/裁禁 2/他域移交登记 42）
逐串证据见 lambda-batch13.md §二/§三。零行为改变纪律：4 ops 均为
串字面量与标识符改名，不动逻辑体。

用法：
  python3 lambda-batch13.py <generate-mac-rebuilt.py>          # 应用（写入）
  python3 lambda-batch13.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚破坏/计数不符退出 2。
"""

import sys

SENTINEL = "LBT13"  # 批次哨兵：注释标记存在即视为已应用


def die(msg):
    sys.stderr.write("lambda-batch13: FAIL: %s\n" % msg)
    sys.exit(2)


class Ops:
    """有序编辑：literal 锚替换（带出现计数断言）。"""

    def __init__(self, text):
        self.text = text
        self.log = []

    def lit(self, name, old, new, count=1):
        n = self.text.count(old)
        if n != count:
            die("%s: anchor count %d != %d" % (name, n, count))
        if old == new:
            die("%s: no-op replacement" % name)
        self.text = self.text.replace(old, new)
        self.log.append((name, n))

    def rename(self, name, old_ident, new_ident, count, pre=0):
        """整词改名：旧标识符出现计数精确；新名预存出现数==pre（默认 0，仅允许
        注释引用等无碰撞预存；若新名为旧名子串则其预存数==旧名数也合法）。"""
        n = self.text.count(old_ident)
        if n != count:
            die("%s: identifier count %d != %d" % (name, n, count))
        m = self.text.count(new_ident)
        if m != pre and not (new_ident in old_ident and m == n):
            die("%s: target identifier %s pre-existing %d != %d" % (name, new_ident, m, pre))
        self.text = self.text.replace(old_ident, new_ident)
        expected = n if new_ident in old_ident else n + m
        if self.text.count(new_ident) != expected:
            die("%s: post-replace count mismatch" % name)
        self.log.append((name, n))


def build_ops(o):
    # L1 os_log 类别 "PointsOfInterest"→"pip"（[S] 官方 13×os_log_create
    #    ("dev.zcode.cua-helper","pip")，cold 节 0x936d4/0x9371c/0x93764/0x937a4/
    #    0x937ec/0x93834/0x93874/0x938b4/0x938f4/0x93934/0x9397c/0x939c4/0x93a04；
    #    全二进制无 "PointsOfInterest" 串）
    o.lit(
        "L1-oslog-category-pip",
        'g_pipSignpostLog = os_log_create("dev.zcode.cua-helper", "PointsOfInterest");',
        'g_pipSignpostLog = os_log_create("dev.zcode.cua-helper", "pip");\n'
        "  // —— LBT13 批：类别 pip 逐字（官方 13 处 os_log_create 全部为\n"
        '  // ("dev.zcode.cua-helper","pip")，cold 节 0x936d4-0x93a04；官方二进制\n'
        "  // 无 PointsOfInterest 串。单全局惰性 vs 官方 13 处函数局部 static=形态差登记 ——",
    )

    # L2 _presentationSerial→_visibilityEpoch（官方 +0x70 ivar 名，8 处代码；
    #    预存 3 处为注释中对官方名的引用——10693 声明行注释/12087/14164，保留不动）
    o.rename(
        "L2-ivar-visibilityEpoch",
        "_presentationSerial",
        "_visibilityEpoch",
        8,
        pre=3,
    )

    # L3 _interactionGestureVisibilityEpochSlot→_interactionGestureVisibilityEpoch（4 处）
    o.rename(
        "L3-ivar-gestureVisibilityEpoch",
        "_interactionGestureVisibilityEpochSlot",
        "_interactionGestureVisibilityEpoch",
        4,
    )

    # L4 _syntheticReservationToken→_interactionSyntheticReservationToken（4 处）
    o.rename(
        "L4-ivar-syntheticReservationToken",
        "_syntheticReservationToken",
        "_interactionSyntheticReservationToken",
        4,
    )


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if not argv:
        die("usage: lambda-batch13.py <generate-mac-rebuilt.py> [--check]")
    path = argv[0]
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    if SENTINEL in text:
        if check:
            print("lambda-batch13: already applied (check OK)")
            sys.exit(0)
        print("lambda-batch13: already applied; refusing to re-apply")
        sys.exit(3)

    o = Ops(text)
    build_ops(o)

    if check:
        print("lambda-batch13: check OK (%d ops)" % len(o.log))
        sys.exit(0)

    with open(path, "w", encoding="utf-8") as f:
        f.write(o.text)
    print("lambda-batch13: applied %d ops" % len(o.log))
    for name, n in o.log:
        print("  %-36s x%d" % (name, n))


if __name__ == "__main__":
    main()
