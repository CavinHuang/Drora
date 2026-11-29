#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""review-errata（批次 6，2026-11-21）：批次 5 复核文档级勘误——只改 batches/*.md。

域：复核文档勘误。8 项问题（helper-identity-signing 三处 + 基准 sha/版本全批 +
pip 队列标签分歧登记 + pip 方法计数 114→116 + residual-sweep 陈旧句），逐一在目标
md 内落「勘误于批次 6」标记；取证与对照（otool 片段/shasum/nm 输出）汇总于
batches/review-errata.md。不改生成器与任何 .py/.mm/.node。

前置门：官方 ax_native.node sha256 必须 = a468e3b1…（3.18.2 发行物）——旧引
b169b8dc 已被批次 5 复核证伪，本补丁拒绝在基准不符时落任何勘误。

用法：
  python3 batches/review-errata.py [--root DIR]
    DIR=目标 md 所在目录（默认本脚本所在 batches/）；演练传 /tmp 副本目录。
锚失败 → 非零退出并打印锚名（count≠1 即失败）。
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
OFFICIAL_VERSION = "3.18.2"  # Info.plist CFBundleShortVersionString（本 ask 实读）

# ---------------------------------------------------------------------------
# 勘误补丁（name, file, old, new）——old 必须在目标文件中恰好出现 1 次。
# ---------------------------------------------------------------------------

HIS = "helper-identity-signing.md"
PCR = "pip-controller-runtime.md"
RSD = "residual-sweep.md"

PATCHES: list[tuple[str, str, str, str]] = [
    # ================= 勘误 1：IsCuaHelperGhostOverlay bl 调用点 =================
    (
        "E1-helper-table-no-caller",
        HIS,
        "| `IsCuaHelperGhostOverlay(int,int,int,bool)`（_GLOBAL__N_1） | 0x8fd78 | t | **官方无调用方** |",
        "| `IsCuaHelperGhostOverlay(int,int,int,bool)`（_GLOBAL__N_1） | 0x8fd78 | t | **有调用方**："
        "CopyInteractiveWindowsAtPoint（0x77780）于 0x77888 `bl` 直调（勘误于批次 6；证据 "
        "batches/review-errata.md §1） |",
    ),
    (
        "E1-helper-logic-no-caller",
        HIS,
        "- **IsCuaHelperGhostOverlay(pid, w1, w2, b)**（0x8fd78；**官方二进制内无任何调用方**\n"
        "  ——text 段 bl/b/adrp 引用与数据段 8 字节指针扫描全零，命中仅符号表记录）：",
        "- **IsCuaHelperGhostOverlay(pid, w1, w2, b)**（0x8fd78；**调用方="
        "CopyInteractiveWindowsAtPoint**\n"
        "  （0x77780）于 0x77888 `bl` 直调——勘误于批次 6：原记「无任何调用方（bl/b/adrp\n"
        "  引用与数据段指针扫描全零）」为旧取证法漏直址 bl，otool 全量反汇编 grep 该符号名\n"
        "  命中 0x77888 一处；证据 batches/review-errata.md §1）：",
    ),
    (
        "E1-helper-limit1-no-caller",
        HIS,
        "1. **IsCuaHelperGhostOverlay 无调用方**：官方 0.6.5 二进制内即无任何调用（取证见\n"
        "   1.2），自建同构保留为 t 符号（used 属性保符号）未接线——接线面属 ghost/窗口\n"
        "   枚举域后续批次；P7 参数语义中第二参≥1000/第三参==0 的实参含义为 [I] 推定\n"
        "   （wid/layer），官方无名源。",
        "1. **IsCuaHelperGhostOverlay 有调用方（勘误于批次 6）**：官方 3.18.2 发行物内\n"
        "   CopyInteractiveWindowsAtPoint（0x77780）于 0x77888 `bl` 直调（原记「无任何调用」\n"
        "   为旧取证漏直址 bl，见 §一.2 勘误段）；批次 5 整合修订起定义与消费方接线由\n"
        "   dialog-surfaces 批落地（生成器 1840-2040 行），本域 P7 已移除。参数语义第二参\n"
        "   ≥0x3e8/第三参==0 的实参含义仍为 [I] 推定（dialog-surfaces 批按 CGWindow 字段\n"
        "   命名 winId/sharingState，官方无名源）。",
    ),
    # ================= 勘误 2：路径 B 摘除与可达性 =================
    (
        "E2-helper-9anchors",
        HIS,
        "`batches/helper-identity-signing.py`（P0-P7，9 锚）；演练全程在",
        "`batches/helper-identity-signing.py`（P0-P6，8 锚——勘误于批次 6：P7 已于批次 5\n"
        "整合修订（2026-11-20）从补丁脚本移除，见 §二/§五.1）；演练全程在",
    ),
    (
        "E2-helper-p7-row",
        HIS,
        "| P7-ghost-overlay-identity | IsCuaHelperGhostOverlay 全量同构（含 `__attribute__((used))` 保符号；SecCode 自省链 0x11 直传+dev requirement 回退+8 槽 5s TTL 缓存+getpid 短路） |",
        "| P7-ghost-overlay-identity | 【勘误于批次 6】P7 已于批次 5 整合修订从本补丁脚本移除——"
        "IsCuaHelperGhostOverlay 定义改由 dialog-surfaces 批按官方 0x8fd78 落地并接消费方"
        "（CopyInteractiveWindowsAtPoint 0x77888 调用点）；dev requirement 回退（路径 B）按"
        "当时「不可达死码」判定不复刻——该判据漏 0x90108 tbz 活边（路径 B 实可达），"
        "见 §一.2 勘误段与 batches/review-errata.md §2/§3 |",
    ),
    (
        "E2-helper-getpid-site",
        HIS,
        "  caseInsensitiveCompare==NSOrderedSame；pid==getpid() → false（0x8ffd4）；",
        "  caseInsensitiveCompare==NSOrderedSame；pid==getpid() → false（活位点 0x8fe2c-0x8fe30\n"
        "  ——勘误于批次 6：原引 0x8ffd4 为 miss 段死边 b.eq，见下方路径 B 勘误段）；",
    ),
    (
        "E2-helper-pathb-note",
        HIS,
        "  否则最早到期槽（0x90344 csel 链）。\n- **openApplicationInBackground(bundle, name)**（0xf208）：",
        "  否则最早到期槽（0x90344 csel 链）。\n"
        "  【勘误于批次 6·路径 B 摘除与可达性】批次 5 整合修订将本函数定义改由 dialog-surfaces\n"
        "  批落地并接消费方（0x77888 调用点），路径 B（dev 证书串校验）按「0x8ffd4-0x8ffd8\n"
        "  与既有 b.ne（0x8fe30）矛盾→不可达死码」判定**不复刻**。批次 6 raw-byte 复核：该\n"
        "  判据只覆盖死边 b.eq 对（0x8ffd8/0x90120 永不命中——pid==self 已被 0x8fe30 排除），\n"
        "  **漏 0x90108 `tbz w25,#0`（原始字节 0x36000079）活边**：A 失败即入 0x90114 路径 B\n"
        "  块，dev 证书串校验（SecRequirementCreateWithString 0x901c4→SecCodeCheckValidity\n"
        "  0x901e0）**可达**——「不可达死码」结论与反汇编矛盾，登记待 dialog-surfaces 域复核\n"
        "  （证据 batches/review-errata.md §2）。\n"
        "- **openApplicationInBackground(bundle, name)**（0xf208）：",
    ),
    (
        "E2-helper-limit2-pathb",
        HIS,
        "2. **路径 B dev 证书串未映射 Drora**：保持官方串逐字（域说明指令）；若本仓\n"
        "   helper 最终签名证书 CN ≠ \"zcode-cua-helper-dev\"，路径 B 永不匹配（该函数当前\n"
        "   无调用方，无行为后果）。launcher 签名域定案后需回头映射并在此登记。",
        "2. **路径 B dev 证书串（勘误于批次 6）**：官方路径 B 在 3.18.2 发行物内**可达**\n"
        "   （0x90108 tbz 活边，见 §一.2 勘误段）——批次 5 整合修订以「不可达死码」判定自建\n"
        "   不复刻，判定前提与反汇编矛盾，属待复核 [I] 分歧（登记 batches/review-errata.md §2）；\n"
        "   本域 P7 已移除，函数体归属 dialog-surfaces 批。launcher 签名域定案后需回头定夺\n"
        "   是否补复刻并在此登记。",
    ),
    # ================= 勘误 3：nm 符号缺失 =================
    (
        "E3-helper-drill-99",
        HIS,
        "1. `python3 batches/helper-identity-signing.py` → `applied 9/9 patches`。",
        "1. `python3 batches/helper-identity-signing.py` → `applied 9/9 patches`（批时 P7 尚在；\n"
        "   勘误于批次 6：P7 移除后现行脚本为 8 锚，重跑应 `applied 8/8`）。",
    ),
    (
        "E3-helper-nm-symbol",
        HIS,
        "4. 符号（nm -p 产物）：`t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib`\n"
        "   （与官方符号名逐字一致）+ `T __Z26Mac_peerCodeSigningSummary…`（官方\n"
        "   PeerCodeSigningSummary 同为 T）。",
        "4. 符号（nm -p 产物）：`t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib`\n"
        "   （与官方符号名逐字一致）+ `T __Z26Mac_peerCodeSigningSummary…`（官方\n"
        "   PeerCodeSigningSummary 同为 T）。【勘误于批次 6·nm 符号缺失】上句为本批演练时点\n"
        "   （P7 尚在、`__attribute__((used))` 保符号）的状态；批次 5 整合修订移除 P7 后，现行\n"
        "   产物（build/Release/ax_native_mac_rebuilt.node，2026-11-20 21:52）nm -p 已**无**\n"
        "   IsCuaHelperGhostOverlay 符号（内联入 `t __ZL32PipCopyInteractiveWindowsAtPoint7CGPointjPyPj`\n"
        "   @0x8208）；官方仍保有 `t __ZN12_GLOBAL__N_123IsCuaHelperGhostOverlayEiiib` @0x8fd78\n"
        "   （独立函数体+独立 t 符号）。符号级差异登记见 batches/review-errata.md §3。",
    ),
    # ================= 勘误 4：基准 sha/版本全批 =================
    (
        "E4-pcr-baseline",
        PCR,
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（0.6.5 发行 bundle）",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（3.18.2 发行 bundle，sha256 a468e3b1…27cb5d——勘误于批次 6：原记 0.6.5 发行 bundle 为旧基准）",
    ),
    (
        "E4-focus-baseline",
        "focus-guard-bg-worker.md",
        "官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 b169b8dc…ceaea）；",
        "官方=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原引 b169b8dc 为批次 5 复核证伪的旧基准）；",
    ),
    (
        "E4-misc-baseline",
        "misc-review.md",
        "（sha256 b169b8dc…ceaea，3.17.2 线）。补丁=`batches/misc-review.py`（16 锚，assert→替换→写回）。",
        "（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原引 b169b8dc/3.17.2 为旧基准）。"
        "补丁=`batches/misc-review.py`（16 锚，assert→替换→写回）。",
    ),
    (
        "E4-pip-overlay-baseline",
        "pip-overlay.md",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha 对齐 3.17.2 parity 锚）",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（sha256 a468e3b1…27cb5d，3.18.2 发行物——勘误于批次 6：原记「sha 对齐 3.17.2 parity 锚」为旧基准）",
    ),
    (
        "E4-pip-frame-baseline",
        "pip-frame-stream.md",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（sha256 a468e3b1…，0.6.5 发行 bundle）",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（sha256 a468e3b1…27cb5d，3.18.2 发行 bundle——勘误于批次 6：sha 原引已对，版本原记 0.6.5 为旧基准）",
    ),
    (
        "E4-capture-details-baseline",
        "capture_details.md",
        "官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（0.6.5，arm64）",
        "官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（3.18.2 发行物，arm64——勘误于批次 6：版本原记 0.6.5 为旧基准）",
    ),
    (
        "E4-ax-batch-read-baseline",
        "ax-batch-read.md",
        "## 一、官方二进制取证（ax_native.node 0.6.5，2026-11-20 本会话）",
        "## 一、官方二进制取证（ax_native.node 3.18.2 发行物——勘误于批次 6：版本原记 0.6.5 为旧基准，2026-11-20 本会话）",
    ),
    (
        "E4-dii-baseline",
        "directed-input-injection.md",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1.1MB，0.6.5 真实现，未触碰）。",
        "- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（1.1MB，3.18.2 发行物真实现，未触碰——勘误于批次 6：版本原记 0.6.5 为旧基准）。",
    ),
    (
        "E4-residual-baseline",
        RSD,
        "官方 addon=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（0.6.5，\n"
        "sha256 b169b8dc…ceaea 线）；自建=生成器产物 `build/Release/ax_native_mac_rebuilt.node`。",
        "官方 addon=`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`"
        "（3.18.2 发行物——勘误于批次 6：版本与 sha 原记 0.6.5/b169b8dc 为旧基准，批次 5 复核证伪，\n"
        "sha256 a468e3b1…27cb5d 线）；自建=生成器产物 `build/Release/ax_native_mac_rebuilt.node`。",
    ),
    # ================= 勘误 5：队列标签分歧登记（pip-controller-runtime.md §四） =================
    (
        "E5-pcr-queue-label",
        PCR,
        "13. 首帧呈现仍为同步路径（批次3 既有形态）；后续帧经官方单槽链=无泵宿主主队列死信（官方 node idle\n"
        "    同构——sample 实证官方 idle 时 main=kevent，present 块同样积压）。",
        "13. 首帧呈现仍为同步路径（批次3 既有形态）；后续帧经官方单槽链=无泵宿主主队列死信（官方 node idle\n"
        "    同构——sample 实证官方 idle 时 main=kevent，present 块同样积压）。\n"
        "14. **monitor 泵队列标签分歧（勘误于批次 6 登记）**：自建 `dev.zcode.cua-helper.pip-monitor`\n"
        "    （生成器 8629 行 dispatch_queue_create）vs 官方 `dev.zcode.cua-helper.pip-input`（cfstring\n"
        "    0xacdcd；§一 monitor 行 sample 实测 DispatchQueue 名同此）——官方二进制字节扫描无\n"
        "    `pip-monitor` 串（0 命中；pip-frames 0xacdad / pip-input-ownership 0xacdec 各 1 处）。\n"
        "    诊断面标签 [I] 分歧未映射（无 Drora 侧对应契约），登记待定夺（batches/review-errata.md §5）。",
    ),
    # ================= 勘误 6：pip 方法计数 114→116 =================
    (
        "E6-pcr-count-20",
        PCR,
        "nm -p 双方方法差集（剥类前缀）：官方 ZcPipController 114 法 vs 打补丁前自建 87 法 → 本批后自建 138 法；",
        "nm -p 双方方法差集（剥类前缀）：官方 ZcPipController 116 法（勘误于批次 6：原记 114 为漏计——\n"
        "nm -p 剥 `_block_invoke` 后 `-`/`+` 选择子去重=116）vs 打补丁前自建 87 法 → 本批后自建 138 法；",
    ),
    (
        "E6-pcr-count-79",
        PCR,
        "| 方法差集 | `nm -p` 双方 + 剥类前缀 comm | 官方 114：**本域差集清零**；余 10 全为对方域（simulate×6/测试面板×2/badge/init） |",
        "| 方法差集 | `nm -p` 双方 + 剥类前缀 comm | 官方 116（勘误于批次 6：原记 114 为漏计）：**本域差集清零**；批时余 10 为对方域（simulate×6/测试面板×2/badge/init）——批次 6 现测双方现行产物 comm：官方独有=3（init/moveInteractionTestPanelToPoint:/showTaskCompletionBadge；simulate×6 与 startInteractionTestPanelWidth:height: 等已由 pip-test-hooks 批落地，现行自建 145 法） |",
    ),
    # ================= 勘误 7：residual-sweep 陈旧句（EpochIssueForPid 已在） =================
    (
        "E7-residual-stale-generator",
        RSD,
        "ax_native_mac_rebuilt（仅 5 条既有告警，无新告警）`。真生成器未被本批改动（仍含旧\n"
        "`g_captureLeaseByPid` 8 处，补丁由 residual-sweep.py 落地）。",
        "ax_native_mac_rebuilt（仅 5 条既有告警，无新告警）`。【勘误于批次 6·陈旧句】原句「真生成器\n"
        "未被本批改动（仍含旧 `g_captureLeaseByPid` 8 处，补丁由 residual-sweep.py 落地）」为批时\n"
        "状态；补丁现已落地真生成器——`EpochIssueForPid`/`EpochMarkDelivered`/`EpochDiscard` 已在\n"
        "（生成器 1235/1244/1269 行），`g_captureLeaseByPid` 0 命中（batches/review-errata.md §7）。",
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
    parser = argparse.ArgumentParser(description="批次 6 复核文档勘误（只改 batches/*.md）")
    parser.add_argument(
        "--root",
        default=str(Path(__file__).resolve().parent),
        help="目标 md 所在目录（默认本脚本所在 batches/；演练传 /tmp 副本目录）",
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
            print(
                f"ANCHOR-FAIL {name}: 旧文本出现 {count} 次（要求 1 次）@ {filename}",
                file=sys.stderr,
            )
            return 2
        path.write_text(src.replace(old, new, 1), encoding="utf-8")
        applied += 1
        print(f"ok {name} -> {filename}")
    print(f"applied {applied}/{len(PATCHES)} patches -> {root}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
