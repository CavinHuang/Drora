#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""整合适配层（批次 19 duotu-split × gu-cabi 组合，整合员轮 2026-11-22）——integ19-adapter.py

背景：gu-cabi GU2 将 CABI_ZONES 挂 parts 链尾=单 TU 形态主 .mm 尾；duotu-split
拆分后主 TU（ax_macos.mm）无 ghost/pip 域内实体，逐字应用实测 20 error
（PipRunOnMainSync/EnsureAppKitPump/g_ghost*/GhostScreenWindow 未声明+
ghost_cursor_request_session 返回型冲突——/tmp/integ19 实录）。本适配=gu-cabi.md
§七.3 既定 face1 责任面（「C-ABI 区按域迁 ghost_cursor.mm/pip_window.mm」）的
整合承载：

  AD1  GU2 挂载行摘除（CABI_ZONES 常量保留，改由 _duotu_split 按域挂载）；
  AD2  拆域 helper 注入（ghost 31−9 枚去重——duotu 已 materialize 的 9 枚
       _ghost_cursor_*{enabled,request_session,window_id,move_to,move_to_target,
       move_to_target_session,click_ripple,click_ripple_target,
       click_ripple_target_session} 重名定义保留 duotu 版（跨 TU 内部缝，
       C++ 实参序）；zone 文本过 _duotu_cabi_rename 与主域调用点同链改名）；
  AD3  ghost_text/pip_text TU 尾挂载（全局作用域=T 导出；ghost TU 附
       PipRunOnMainSync TU 私有副本——实体在 pip TU static=内部链接不可外联，
       同文副本零行为差，duotu _micro_helpers TU 私有助手先例，canon Set
       语义同名 static 多 TU 不膨胀）。

46 枚 T 导出面不变（nm 终态 46/46）；9 枚以 duotu 形态在位（符号名口径对平
官方；实参序形态差=C++ 内部缝承载 vs 官方 helper ABI 序，登记 [I]：node 宿主
零调用面，helper 宿主签名序分歧移交）。

用法（前置=duotu-split-batch19 与 gu-cabi-batch19 均已应用）：
  python3 integ19-adapter.py <generate-mac-rebuilt.py>           # 应用
  python3 integ19-adapter.py <generate-mac-rebuilt.py> --check   # 验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
"""

import sys

SENTINEL = "[integ19-adapter]"

AD1_OLD = 'parts.append(CABI_ZONES)  # [batch19 gu-cabi] TU 尾 C-ABI 发射区挂链尾（46 extern C+泵计数）'
AD1_NEW = ('# [integ19-adapter] CABI_ZONES 不入 parts（duotu 拆分后主 TU 无域内实体——挂链尾实测\n'
           '# 20 error：PipRunOnMainSync/EnsureAppKitPump/g_ghost*/GhostScreenWindow 未声明+\n'
           '# request_session 返回型冲突）→ _duotu_split 内按域挂载（AD2/AD3，gu-cabi.md §七.3\n'
           '# face1 责任面：ghost 域→ghost_cursor.mm/pip 域→pip_window.mm）。')

AD2_ANCHOR = '\n\ndef _duotu_split(out_text):'
AD2_INSERT = '''

# [integ19-adapter] gu-cabi×duotu 组合适配（AD2，整合员轮 2026-11-22）：GU1 的
# CABI_ZONES 常量按官方 TU 家族归属拆域——ghost 域 31−9 枚（duotu 已 materialize
# 的 9 枚重名定义去重，duotu 版保留=跨 TU 内部缝 C++ 实参序）挂 ghost_cursor.mm
# TU 尾、pip 域 15 枚挂 pip_window.mm TU 尾；zone 文本过 _duotu_cabi_rename（与
# 主域调用点同链改名）。GU2 原挂载位=parts 链尾（单 TU 形态=主 .mm 尾）——拆分后
# 主 TU 无域内实体（实测 20 error）故移位；46 枚 T 导出面不变（nm 终态 46/46）。
_INTEG_DUP_CABI = (
    "ghost_cursor_enabled",
    "ghost_cursor_request_session",
    "ghost_cursor_window_id",
    "ghost_cursor_move_to",
    "ghost_cursor_move_to_target",
    "ghost_cursor_move_to_target_session",
    "ghost_cursor_click_ripple",
    "ghost_cursor_click_ripple_target",
    "ghost_cursor_click_ripple_target_session",
)


def _integ_drop_cabi_defs(zone, names):
    for _name in names:
        _m = re.search(r'^extern "C" [^\\n]*\\b' + _name + r'\\(', zone, re.M)
        if _m is None:
            _duotu_die(f"integ19 去重目标缺失：{_name}")
        _lo = zone.rfind("\\n", 0, _m.start()) + 1
        while True:  # 连续 // 注释行随定义摘除（banner 线除外）
            _pl = zone.rfind("\\n", 0, _lo - 1) + 1
            _prev = zone[_pl:_lo]
            if _prev.startswith("//") and not _prev.startswith("// ======"):
                _lo = _pl
                continue
            break
        _close = zone.find("\\n}\\n", _m.start())
        if _close < 0:
            _duotu_die(f"integ19 去重目标体未闭合：{_name}")
        zone = zone[:_lo] + zone[_close + 3:]
    return zone


def _integ_cabi_zones():
    _g = CABI_ZONES.find("// [batch19 gu-cabi] ghost 域")
    _p = CABI_ZONES.find("// [batch19 gu-cabi] pip 域")
    if _g < 0 or _p < 0 or _g > _p:
        _duotu_die("integ19 CABI_ZONES 域界锚缺失")
    _g = CABI_ZONES.rfind("// =====", 0, _g)
    _p = CABI_ZONES.rfind("// =====", 0, _p)
    _ghost = _integ_drop_cabi_defs(CABI_ZONES[_g:_p], _INTEG_DUP_CABI)
    for _old, _new in [
        ('T 导出面（31 枚 extern "C"',
         'T 导出面（integ19 拆域后 31−9=22 枚 extern "C"（duotu 已 materialize 9 枚重名定义去重——duotu 版=跨 TU 内部缝 C++ 实参序保留）'),
        ('ghost 域 31 枚止', 'ghost 域 22 枚止（integ19 去重后）'),
    ]:
        if _ghost.count(_old) != 1:
            _duotu_die(f"integ19 zone 计数注锚不唯一：{_old[:40]!r}")
        _ghost = _ghost.replace(_old, _new, 1)
    return _duotu_cabi_rename(_ghost), _duotu_cabi_rename(CABI_ZONES[_p:])


_INTEG_CABI_GHOST_ZONE, _INTEG_CABI_PIP_ZONE = _integ_cabi_zones()


def _integ_cabi_ghost_gate():
    # ghost TU 私有 PipRunOnMainSync 副本（实体定义在 pip TU static=内部链接不可
    # 外联；源=IMPL 模板原位抽取单一真源——_render_ghost 仅替换 @@占位符@@ 不及此
    # 函数，字节面等价；duotu _micro_helpers TU 私有助手先例；canon Set 语义
    # 同名 static 多 TU 不膨胀）。
    _sig = "static bool PipRunOnMainSync(bool (^block)(void)) {"
    _a = IMPL.find(_sig)
    if _a < 0 or IMPL.find(_sig, _a + 1) >= 0:
        _duotu_die("integ19 PipRunOnMainSync 源锚不唯一")
    _b = IMPL.find("\\n}\\n", _a)
    if _b < 0:
        _duotu_die("integ19 PipRunOnMainSync 源体未闭合")
    return ("\\n// ============================================================================\\n"
            "// [integ19-adapter] PipRunOnMainSync TU 私有副本（gu-cabi C-ABI zone 主线程门\\n"
            "// 消费；实体定义在 pip TU static=内部链接不可外联——源=IMPL 原位抽取同文副本，\\n"
            "// 零行为差；duotu _micro_helpers TU 私有助手先例；canon Set 语义同名不膨胀）。\\n"
            "// ============================================================================\\n"
            + IMPL[_a:_b + 3] + "\\n")

'''

AD3_OLD = '    header_text = (\n        "// ax_native_shared.h'
AD3_NEW = '''    # [integ19-adapter] gu-cabi C-ABI 区按域挂载（AD3）：ghost 域 22 枚（31−9 去重，
    # gate 副本先行）挂本 TU 尾全局位；pip 域 15 枚挂 pip TU 尾——官方 TU 家族归属
    # 同构（ghost_cursor.mm/pip_window.mm），T 导出 46/46 不变。
    ghost_text += _integ_cabi_ghost_gate() + _INTEG_CABI_GHOST_ZONE
    pip_text += _INTEG_CABI_PIP_ZONE

    header_text = (
        "// ax_native_shared.h'''


def main() -> int:
    argv = sys.argv[1:]
    check_only = "--check" in argv
    targets = [a for a in argv if not a.startswith("--")]
    if len(targets) != 1:
        print(__doc__)
        return 2
    path = targets[0]
    try:
        text = open(path, "r", encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {path}: {e}")
        return 2
    if text.count(SENTINEL) >= 1:
        print(f"已应用（检测到 {SENTINEL} 标记×{text.count(SENTINEL)}）")
        return 0 if check_only else 3
    anchors = [("AD1-tail-append", AD1_OLD), ("AD2-split-def", AD2_ANCHOR),
               ("AD3-header-text", AD3_OLD)]
    for wid, pat in anchors:
        cnt = text.count(pat)
        if cnt != 1:
            print(f"ANCHOR-FAIL: {wid} count={cnt} != 1")
            return 2
    if check_only:
        print("check OK: 三锚唯一（AD1 摘 GU2 挂载/AD2 拆域 helper/AD3 TU 尾挂载）")
        return 0
    text = text.replace(AD1_OLD, AD1_NEW, 1)
    text = text.replace(AD2_ANCHOR, AD2_INSERT + "\ndef _duotu_split(out_text):", 1)
    text = text.replace(AD3_OLD, AD3_NEW, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print("applied: AD1（GU2 挂载摘除→按域承载）+AD2（拆域 helper+去重 9 枚）+"
          "AD3（ghost/pip TU 尾挂载+gate 副本）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
