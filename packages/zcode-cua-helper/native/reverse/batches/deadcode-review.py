#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""死码判定复核与回补（deadcode-review）批次补丁：读生成器/复核 md → assert 锚 →
替换/插入 → 写回（锚不唯一或 0 命中 → 非零退出打印锚名）。

域范围（官方 ax_native.node 3.18.2 发行物，sha256 a468e3b1…，逐地址取证见
batches/deadcode-review.md）：
  ① IsCuaHelperGhostOverlay 路径 B（dev 证书串回退校验，官方 0x90114-0x9021c）
     可达性终判=可达（0x90108 tbz w25,#0 活边；死边终版集合={0x8ffd8, 0x90120}
     两个 getpid==pid 二查 b.eq）——原「不可达死码，不复刻」判定作废，回补复刻。
  ② activateAppFrameSurface 相关不可达判定终判：
     a) 门控 focus_prevented（官方 0x12320-0x12348）可达——residual-sweep.md
        §10.4 原判前提（字段名未恢复→无法构造合法 target）已被批次 6 stray-closeup
        S5（七键 0x12174-0x12230 + 门控落地）推翻，勘正登记；
     b) 官方函数尾 0x12964-0x12ae4：0x12964=活块（稳定轮询成功汇入，已等价复刻
        activatedOk 分支）；0x12974-0x12ae4=C++ EH landing pads+析构清理链——
        函数内无正常控制流分支源（唯一前驱为 EH pads 间互跳），正常执行不可达，
        重建以 RAII 等价覆盖，维持不逐块复刻（终版依据登记 stray-closeup.md §1）。

补丁分组：
  GENERATOR_PATCHES（D1a/D1b/D2）——只改生成器 dialog-surfaces 段（路径 B 回补）
     与整合注记；不直接落地真生成器（演练于 /tmp 独占目录，真生成器由工作流按
     patchFile 合入）。
  MD_PATCHES：
     D3a/D3b/D3c helper-identity-signing.md + D4 dialog-surfaces.md ——两份当事 md
       矛盾段统一勘正为终版依据（本批实际落地）。
     D5 residual-sweep.md + D6 stray-closeup.md ——②a/②b 终版依据登记（随补丁
       脚本交付，不直接落地——非本域两份当事 md）。

用法：
  python3 batches/deadcode-review.py [--root DIR] [--only-generator] \
      [--only-mds file1.md,file2.md]
默认 root=本脚本上级目录（真 reverse/）。演练：--root /tmp/<dir>（全量）。
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_ROOT = os.path.join(HERE, "..")

GENERATOR_PATCHES = [
    (
        "D1a-pathB-comment-final-verdict",
        "// 官方另含 getpid==pid 死分支的 dev-DR 串校验路由（0x90114 起，SecRequirement-\n"
        "// CreateWithString 0xb61d8 'certificate leaf[subject.CN] = \"zcode-cua-helper-dev\"'）\n"
        "// ——0x8ffd4-0x8ffd8 到达条件与既有 b.ne 矛盾，判定为不可达死码，不复刻 [I]。",
        "// ——【批次 deadcode-review 终判回补（2026-11-21）】官方路径 B（dev 证书串回退校验，\n"
        "// 0x90114-0x9021c）可达，原「不可达死码」判据作废：该判据只枚举了 0x8ffd8 死边\n"
        "// b.eq 前驱，漏 0x90108 `tbz w25,#0`（原始字节 0x36000079）活边——路径 A 任一步\n"
        "// 失败（SecCodeCopySelf/SecCodeCopyDesignatedRequirement/CFNumberCreate/\n"
        "// CFDictionaryCreate/SecCodeCopyGuestWithAttributes 失败或 SecCodeCheckValidity\n"
        "// (guest,0x11,dr)!=errSecSuccess，0x900c0 cset w25=0）即入路径 B 块。死边终版\n"
        "// 集合={0x8ffd8, 0x90120}（二者同为 getpid==pid 二查的 b.eq，0x8fe30 b.ne 支配\n"
        "// 矛盾——本函数到达该区已保证 pid!=getpid()，getpid 进程内不可变）。终判证据链\n"
        "// 与全前驱枚举见 batches/deadcode-review.md §2；路径 B 已按官方逐块回补（下）。",
    ),
    (
        "D1b-pathB-impl-backfill",
        "    if (self != nullptr) CFRelease(self);\n"
        "  } while (false);\n"
        "  {\n"
        "    std::lock_guard<std::mutex> lock(cacheMutex);",
        "    if (self != nullptr) CFRelease(self);\n"
        "  } while (false);\n"
        "  // ——[S+二进制] 路径 B：dev 证书串回退校验（官方 0x90114-0x9021c 逐块回补，\n"
        "  // 批次 deadcode-review 2026-11-21）。官方入口=0x90108 tbz w25,#0（路径 A 任一\n"
        "  // 失败，verdict=false）→ 0x90114 块；0x90118-0x90120 二查 getpid==pid 的\n"
        "  // b.eq 0x90200 为死边（0x8fe30 已排除 pid==self），等价实现不复刻二查。\n"
        "  // 链序：0x90134 CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType=9 /*官方\n"
        "  // 0x9013c mov w1,#0x9*/, &pid) → 0x90150-0x90184 {kSecGuestAttributePid:\n"
        "  // pidNum} CFDictionaryCreate → 0x9019c SecCodeCopyGuestWithAttributes(NULL,\n"
        "  // attrs, 0, &guest) → 0x901c4 SecRequirementCreateWithString('certificate\n"
        "  // leaf[subject.CN] = \"zcode-cua-helper-dev\"'（cfstring 0xb61d8 逐字，53B\n"
        "  // ASCII，python3 字节复核见 deadcode-review.md §2.3）, 0, &req) → 0x901e0\n"
        "  // SecCodeCheckValidity(guest, 0 /*非路径 A 的 0x11*/, req)==errSecSuccess →\n"
        "  // verdict；任一步失败 verdict 保持 false（官方 mov w25,#0 失败面）。\n"
        "  // 串映射契约：官方串逐字保留不映射 Drora（helper-identity-signing.md §四·\n"
        "  // 默认 SecRequirement——本仓 helper 签名证书 CN 不同则路径 B 不匹配，launcher\n"
        "  // 签名域定案前维持官方串）。\n"
        "  // [I] 官方静态链接 Security 框架；本仓 dlopen 补解析 SecRequirementCreateWith-\n"
        "  // String 第六符号——dlopen/dlsym 失败面与官方 CFNumberCreate/CFDictionaryCreate\n"
        "  // 失败面同构（verdict=false 落缓存）。\n"
        "  if (!verdict) {\n"
        "    do {\n"
        "      void *sec = dlopen(\"/System/Library/Frameworks/Security.framework/Security\", RTLD_LAZY);\n"
        "      if (sec == nullptr) break;\n"
        "      auto fnCopyGuest2 = (OSStatus(*)(SecCodeRef, CFDictionaryRef, uint32_t,\n"
        "                                       SecCodeRef *))dlsym(sec, \"SecCodeCopyGuestWithAttributes\");\n"
        "      auto fnCheckValidity2 = (OSStatus(*)(SecCodeRef, uint32_t,\n"
        "                                           SecRequirementRef))dlsym(sec, \"SecCodeCheckValidity\");\n"
        "      auto fnReqCreate = (OSStatus(*)(CFStringRef, uint32_t,\n"
        "                                      SecRequirementRef *))dlsym(sec, \"SecRequirementCreateWithString\");\n"
        "      auto kGuestAttrPid2 = (const void **)dlsym(sec, \"kSecGuestAttributePid\");\n"
        "      if (fnCopyGuest2 == nullptr || fnCheckValidity2 == nullptr || fnReqCreate == nullptr ||\n"
        "          kGuestAttrPid2 == nullptr || *kGuestAttrPid2 == nullptr)\n"
        "        break;\n"
        "      CFNumberRef pidNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType, &pid);\n"
        "      if (pidNum == nullptr) break;  // [S] 0x9014c cbz → 0x90200（verdict=0 落缓存）\n"
        "      CFDictionaryRef attrs2 = nullptr;\n"
        "      {\n"
        "        const void *keys2[1] = {*kGuestAttrPid2};\n"
        "        const void *vals2[1] = {pidNum};\n"
        "        attrs2 = CFDictionaryCreate(kCFAllocatorDefault, keys2, vals2, 1,\n"
        "                                    &kCFTypeDictionaryKeyCallBacks,\n"
        "                                    &kCFTypeDictionaryValueCallBacks);  // [S] 0x90180\n"
        "      }\n"
        "      if (attrs2 != nullptr) {\n"
        "        SecCodeRef guest2 = nullptr;\n"
        "        if (fnCopyGuest2(nullptr, attrs2, 0, &guest2) == 0 && guest2 != nullptr) {  // [S] 0x9019c\n"
        "          CFStringRef reqStr = CFStringCreateWithCString(\n"
        "              kCFAllocatorDefault,\n"
        "              \"certificate leaf[subject.CN] = \\\"zcode-cua-helper-dev\\\"\",  // [S] 0xb61d8 逐字\n"
        "              kCFStringEncodingUTF8);\n"
        "          if (reqStr != nullptr) {\n"
        "            SecRequirementRef req = nullptr;\n"
        "            if (fnReqCreate(reqStr, 0, &req) == 0 && req != nullptr) {  // [S] 0x901c4\n"
        "              verdict = (fnCheckValidity2(guest2, 0, req) == 0);  // [S] 0x901e0-0x901e8 cset\n"
        "              CFRelease(req);  // [S] 0x901ec\n"
        "            }\n"
        "            CFRelease(reqStr);\n"
        "          }\n"
        "          CFRelease(guest2);  // [S] 0x90214-0x9021c（成功/失败均释放）\n"
        "        }\n"
        "        CFRelease(attrs2);  // [S] 0x901f4\n"
        "      }\n"
        "      CFRelease(pidNum);  // [S] 0x9020c\n"
        "    } while (false);\n"
        "  }\n"
        "  {\n"
        "    std::lock_guard<std::mutex> lock(cacheMutex);",
    ),
    (
        "D2-integration-note-revision",
        "// 重定义编译错误。\nNapi::Value Mac_inspectPngContent",
        "// 重定义编译错误。\n"
        "// 【批次 deadcode-review 终判修订（2026-11-21）】上「①」读法已被复核推翻：路径\n"
        "// B 经 0x90108 tbz 活边可达（死边终版集合仅 0x8ffd8/0x90120 两个 getpid==pid\n"
        "// 二查 b.eq），dev 证书串回退校验已按官方 0x90114-0x9021c 逐块回补复刻（见\n"
        "// IsCuaHelperGhostOverlay 路径 B 段与 batches/deadcode-review.md §2/§3）；\n"
        "// 「②」（bundle 双名单官方串逐字）维持。\n"
        "Napi::Value Mac_inspectPngContent",
    ),
]

# md 补丁防重护栏：锚 0 命中且探针串在场 → 判「已应用」跳过（防锚前缀残存导致的
# 二次重复写回——本批真实落地复核中实证过该风险并已修复）；锚非 0/1 → 非零退出。
MD_PATCHES = [
    (
        "helper-identity-signing.md",
        "D3a-s12-final-verdict",
        "取代「待复核」态】otool 全函数交叉反汇编",
        "（证据 batches/review-errata.md §2）。",
        "（证据 batches/review-errata.md §2——终判见次句）。【复核终判于批次 deadcode-review\n"
        "  （2026-11-21），取代「待复核」态】otool 全函数交叉反汇编+全前驱枚举：0x90114\n"
        "  共 2 前驱——0x8ffd8 `b.eq`（死边：0x8fe30 b.ne 支配矛盾，getpid 进程内不可变）\n"
        "  与 0x90108 `tbz w25,#0`（活边：路径 A 任一步失败即入），路径 B **确证可达**；\n"
        "  死边终版集合={0x8ffd8, 0x90120} 两个 getpid==pid 二查 b.eq。已按官方\n"
        "  0x90114-0x9021c 逐块回补复刻（生成器 dialog-surfaces 段路径 B 块，\n"
        "  batches/deadcode-review.py D1；官方串 0xb61d8 逐字保留）。终判证据链见\n"
        "  batches/deadcode-review.md §2。",
    ),
    (
        "helper-identity-signing.md",
        "D3b-p7-row-final-verdict",
        "路径 B 终判=可达（0x90108 tbz 活边；死边仅",
        "见 §一.2 勘误段与 batches/review-errata.md §2/§3 |",
        "见 §一.2 勘误段与 batches/review-errata.md §2/§3；【复核终判于批次\n"
        "  deadcode-review（2026-11-21）】路径 B 终判=可达（0x90108 tbz 活边；死边仅\n"
        "  0x8ffd8/0x90120 b.eq 对），dev 证书串回退已回补复刻（batches/deadcode-review.py\n"
        "  D1 落生成器 dialog-surfaces 段） |",
    ),
    (
        "helper-identity-signing.md",
        "D3c-limit2-backfilled",
        "属 launcher 签名域定案前的既有登记态，非复刻缺口",
        "   本域 P7 已移除，函数体归属 dialog-surfaces 批。launcher 签名域定案后需回头定夺\n"
        "   是否补复刻并在此登记。",
        "   本域 P7 已移除，函数体归属 dialog-surfaces 批。【复核终判于批次 deadcode-review\n"
        "   （2026-11-21）】路径 B 已按官方 0x90114-0x9021c 逐块回补复刻（生成器\n"
        "   dialog-surfaces 段路径 B 块，batches/deadcode-review.py D1）——官方串 0xb61d8\n"
        "   逐字保留（本表 §四·默认 SecRequirement 契约不变：本仓 helper 签名证书 CN 不同\n"
        "   则路径 B 不匹配，属 launcher 签名域定案前的既有登记态，非复刻缺口）。",
    ),
    (
        "dialog-surfaces.md",
        "D4-s7-pathb-final-verdict",
        "取代下条原判】路径 B",
        "- [I] 0x8ffd4-0x8ffd8 `b.eq 0x90114`（getpid==pid 时）与既有 0x8fe30 `b.ne` 到达集矛盾\n"
        "  ——该路由（SecRequirementCreateWithString 0xb61d8 dev-DR 串）判定不可达死码，不复刻。",
        "- 【复核终判于批次 deadcode-review（2026-11-21）——取代下条原判】路径 B\n"
        "  （0x90114-0x9021c dev DR 串回退校验）**可达**：0x90114 全前驱枚举=2——\n"
        "  ①0x8ffd8 `b.eq`（getpid==pid 二查）：死边（0x8fe30 `b.ne` 已排除 pid==self，\n"
        "  getpid 进程内不可变，支配矛盾）；②0x90108 `tbz w25,#0`（原始字节 0x36000079）：\n"
        "  活边（路径 A 任一步失败——CopySelf/CopyDR/CFNumberCreate/CFDictionaryCreate/\n"
        "  CopyGuest 失败或 CheckValidity(guest,0x11,dr)!=0——即入）。死边终版集合仅\n"
        "  {0x8ffd8, 0x90120}（二者同为 getpid==pid 二查 b.eq）；已按官方逐块回补复刻\n"
        "  （SecRequirementCreateWithString(0xb61d8 串,0)→SecCodeCheckValidity(guest,0,\n"
        "  req)，batches/deadcode-review.py D1 落本域生成器段）。原判（只覆盖 ① 死边、\n"
        "  漏 ② 活边）作废，终版证据链见 batches/deadcode-review.md §2。\n"
        "- 【原判存档·已作废】0x8ffd4-0x8ffd8 `b.eq 0x90114`（getpid==pid 时）与既有\n"
        "  0x8fe30 `b.ne` 到达集矛盾——该路由（SecRequirementCreateWithString 0xb61d8\n"
        "  dev-DR 串）判定不可达死码，不复刻。（判据缺陷：只枚举死边 b.eq 前驱，漏\n"
        "  0x90108 tbz 活边前驱——见上条终判。）",
    ),
    (
        "residual-sweep.md",
        "D5-limit4-focus-prevented-reachable",
        "（2026-11-21）：可达，原判",
        "4. **activateAppFrameSurface 门控 focus_prevented 对象形态**（[S] 0x12330 reason=\n"
        "   \"focus_prevented\"）不可达：需合法 target 字段方可过其字段校验，字段名未反汇编恢复；\n"
        "   本批未改其桩（所有可探形态双侧 invalid_target 一致）。",
        "4. **activateAppFrameSurface 门控 focus_prevented 对象形态**（[S] 0x12330 reason=\n"
        "   \"focus_prevented\"）【复核终判于批次 deadcode-review（2026-11-21）：可达，原判\n"
        "   作废】——原判前提「字段名未反汇编恢复、无法构造合法 target」已被批次 6\n"
        "   stray-closeup S5 推翻：七键（logicalPid/logicalBundleId/presentationWindowId/\n"
        "   actualOwnerPid/actualOwnerBundleId/actualWindowId/surfaceKind，官方\n"
        "   0x12174-0x12230 逐键取证）已恢复并实现解析门；0x12318-0x12348 控制流\n"
        "  （FreshAXIsTrusted 真→g_preventActivation 字节 0xbbe71==1→focus_prevented）已按\n"
        "   官方落地（生成器 S5 段）。可达构造=preventActivation() 置位后以合法七键 target\n"
        "   调用（未授权探针环境先止步 not_trusted，真机授权面方可观测——[I] 未演练，\n"
        "   安全铁律不真实抢焦点）。「本批未改其桩」为批时状态（现桩已由 stray-closeup\n"
        "   全量替换）。终版依据见 batches/deadcode-review.md §4.1。",
    ),
    (
        "stray-closeup.md",
        "D6-s1-tail-segment-final-verdict",
        "官方函数尾 0x12964-0x12ae4 终判",
        "5 键（foreground_pid_before 剔除比较，实测双侧均有）+键序逐字同。\n\n## 2. 域 ②：window-capture-sample 队列标签接线",
        "5 键（foreground_pid_before 剔除比较，实测双侧均有）+键序逐字同。\n\n"
        "**【批次 deadcode-review 复核补记（2026-11-21）——官方函数尾 0x12964-0x12ae4 终判】**\n"
        "上表流程止于 0x12960（`b 0x12578` 返回），与「官方 0x11e24-0x12ae4 全量」之间的\n"
        "尾段终判：0x12964（objc_release x26 + `mov w24,#1` → `b 0x128a8`）=**活块**——\n"
        "稳定轮询确认成功的唯一汇入点（前驱 0x12874 `b` / 0x12880 `b.eq`：CopyFocused-\n"
        "WindowId 低 32==actualWindowId，或 AXFocused 回退真），已等价复刻为 activatedOk=\n"
        "true 分支；0x12974-0x12ae4 = **C++ EH landing pads + 析构清理链**（分支岛/\n"
        "Napi::Error·TypeError 析构/_Unwind_Resume/std::string·vector operator delete）\n"
        "——函数内无任何正常控制流分支源（唯一前驱为 EH pads 间互跳 b 岛，仅经 unwinder\n"
        "按 LSDA 进入），正常执行不可达，属编译器生成异常面；重建以 RAII（std::string/\n"
        "vector 析构+CFRelease 显式管理）等价覆盖其清理语义，维持不逐块复刻。前驱枚举与\n"
        "控制流证据见 batches/deadcode-review.md §4.2。\n\n"
        "## 2. 域 ②：window-capture-sample 队列标签接线",
    ),
]


def apply_patches(text, patches, label):
    for name, old, new in patches:
        count = text.count(old)
        if count != 1:
            print(f"ANCHOR FAIL {label}/{name}: count={count} head={old[:100]!r}",
                  file=sys.stderr)
            return None
        text = text.replace(old, new)
    return text


def main() -> int:
    args = sys.argv[1:]
    root = DEFAULT_ROOT
    only_generator = False
    mds_only = False
    only_mds = None
    i = 0
    while i < len(args):
        if args[i] == "--root":
            i += 1
            root = args[i]
        elif args[i] == "--only-generator":
            only_generator = True
        elif args[i] == "--only-mds":
            mds_only = True
            if i + 1 < len(args) and not args[i + 1].startswith("--"):
                i += 1
                only_mds = set(args[i].split(","))
        else:
            print(f"unknown arg {args[i]!r}", file=sys.stderr)
            return 2
        i += 1

    applied = 0
    if not mds_only:
        gen_path = os.path.join(root, "generate-mac-rebuilt.py")
        with open(gen_path, "r", encoding="utf-8") as f:
            src = f.read()
        out = apply_patches(src, GENERATOR_PATCHES, "generator")
        if out is None:
            return 1
        with open(gen_path, "w", encoding="utf-8") as f:
            f.write(out)
        applied += len(GENERATOR_PATCHES)
        print(f"generator: applied {len(GENERATOR_PATCHES)}/{len(GENERATOR_PATCHES)} -> {gen_path}")

    if not only_generator:
        for md_name, name, probe, old, new in MD_PATCHES:
            if only_mds is not None and md_name not in only_mds:
                continue
            md_path = os.path.join(root, "batches", md_name)
            with open(md_path, "r", encoding="utf-8") as f:
                src = f.read()
            count = src.count(old)
            if count == 1:
                with open(md_path, "w", encoding="utf-8") as f:
                    f.write(src.replace(old, new))
                applied += 1
            elif count == 0 and probe in src:
                # 防重护栏：锚 0 命中且应用探针在场 → 已应用跳过（防锚前缀残存导致
                # 二次重复写回——本批真实落地复核中实证过该风险并已修复）
                print(f"md skip (already applied): {md_name}/{name}")
            else:
                print(f"ANCHOR FAIL md/{md_name}/{name}: count={count} "
                      f"probe={'hit' if probe in src else 'miss'} head={old[:100]!r}",
                      file=sys.stderr)
                return 1
        print(f"mds: applied {applied} total patches")
    return 0


if __name__ == "__main__":
    sys.exit(main())
