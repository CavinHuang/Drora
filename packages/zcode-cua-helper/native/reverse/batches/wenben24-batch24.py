#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""文本与拖拽对齐域批（批次 24 wenben，2026-11-23）——G9/G7 两差距收口。

任务来源：parity/parity-findings.md v2 台账 G7/G9（运行记录 /tmp/cua-parity/runs/b-v2）。

G9 typeTextToPid 字符丢失（emoji/代理对族）：
  现象：typeTextToPid(pid,"emoji 😀") 官方上屏 text="emoji 😀"（单批 keyDown+keyUp，
  ch 首四单元 [65,6D,6F,6A]）；我方 keylog=READY（零事件）、text=""。Verified/Global
  变体 emoji exact 互证（两路径不受累）。
  根因：QueueTypeTextToPid λ 的 u16→utf8 手编码器逐 UTF-16 code unit 独立编码
  （CESU-8 形）——代理对 D83D DE00 产非法 UTF-8（ED A0 BD ED B8 80 孤立代理），
  NSString stringWithUTF8String: 返 nil → units=0 → 零注入零上屏，仍返 true。
  官方取证（[S] 反汇编）：λ@0x46930 逐 unit 迭代（0x46930-0x4693c ldrh），pending 批
  push_back（0x46904），flush 直调 PostUnicodeTextToPid(int, const u16string&, uint)
  @0x474e4（0x469bc/0x46c38）——官方全程 u16 直传，无 utf8 绕行。
  修复：λ 内删除手编码器，u16 直通新核 TypeTextToPidMixedUnits（循环体逐字面保留）；
  原 TypeTextToPidMixed 转 utf8 桥形（Verified 消费面 Utf16Value→合法 UTF-8 不变，
  NSString 解码后委托同核）。

G7 dragAsync 节奏与真实性：
  现象：官方 4010ms 仍 pending + 靶零 down/dragged/up；我方 292ms resolved true +
  全 12 事件序列（down+10×dragged+up）。
  根因（[S] 反汇编 PerformGlobalDrag@0x4e59c，2,128B）：官方在 sleep 50ms 后、down
  构造前，buttonStr=="left"（0x4e728 size==4 + 0x4e738 "left" 字面比对，与 pipPrepare
  形参无关——该形参仅切换 ghost 轨迹 0x4e680 dispatch_async/直调形态）即调
  pip_prepare_synthetic_pointer_down(fromX,fromY)@0x838b4：非有限坐标前置 -1 直退
  （0x838cc-0x838ec）→ PerformGlobalDrag false 收场（0x4eae4 cmn x0,#0x1）；
  isMainThread 直调块（0x8393c→blr），非主线程 dispatch_sync(main_queue)（0x94674
  符号实证）。node 宿主主线程跑 libuv 不 drain 主 dispatch 队列 → dragAsync
  （InputWorker 线程）悬置：官方 b-v2 实测 4010ms pending + 零事件即此（单发探针
  /tmp/batch24-wenben 30s 仍 pending 实证）；同步 Drag 在 JS/主线程直调快速通过
  （矩阵 same 维持）。无运行面板块返 0（块 0x83a60 mov x0,#0）照常拖拽；token≥1
  官方置事件 field 42（0x2a）——本仓 pip C-ABI bool 形不承载 token（pip 域所有物
  不跨域补写，登记；无面板宿主面不可区分）。
  修复：PerformGlobalDrag 消费 buttonStr——"left" 时 isfinite 前置（=-1 面）后调
  已还原的 pip C-ABI（pip_window.mm @0x838b4 同构）；共享头补跨 TU 声明。
  我方 dragAsync 由此与官方同形：node 宿主 pending+零事件（矩阵对齐），主线程泵
  宿主（helper app 形态）正常拖完 12 事件序列（编舞不动：moved→50ms→down→
  10×18.044032ms dragged→WaitForCursorNear 批次10 A1 登记维持→up→moved）。

用法：
  python3 wenben24-batch24.py <target.py>          # 应用（写入）
  python3 wenben24-batch24.py <target.py> --check  # 只验证锚与前置条件
重复应用退出 3；--check 且已应用退出 0；锚破坏/计数不符退出 2。
基线：shuru24-batch24.py 应用后的 repo 生成器（fb4110003 之后工作区态）。
"""

import sys

SENTINEL = "wenben24-batch24"  # 批次哨兵：注释标记存在即视为已应用


def die(msg):
    sys.stderr.write("wenben24-batch24: FAIL: %s\n" % msg)
    sys.exit(2)


class Ops:
    def __init__(self, text):
        self.text = text
        self.log = []

    def lit(self, name, old, new, count=1):
        n = self.text.count(old)
        if n != count:
            die("%s: anchor count %d != %d" % (name, n, count))
        self.text = self.text.replace(old, new)
        self.log.append((name, n))


def build_ops(o):
    # ============================================================ G9-1 混合核改 u16 直通形
    o.lit(
        "G9-1-mixed-head-u16",
        "static bool TypeTextToPidMixed(int32_t pid, const std::string &text, uint32_t windowId) {\n"
        "  NSString *whole = [NSString stringWithUTF8String:text.c_str()];\n"
        "  std::vector<uint16_t> units([whole length]);\n"
        "  if ([whole length] > 0) [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];\n",
        "// [wenben24-batch24 G9] u16 直通核（官方 λ@0x46930 形：入参即 UTF-16 单元序，\n"
        "// pending 批→PostUnicodeTextToPid(int,const u16string&,uint)@0x474e4 直传，无\n"
        "// utf8 绕行）。旧 TypeTextToPidMixed 的 u16→utf8 手编码器逐 code unit 独立编码\n"
        "// （CESU-8），代理对产非法 UTF-8 → NSString nil → 零单元零上屏（b-v2\n"
        "// B/typeTextToPid/emoji_ 我方 keylog=READY、text=\"\"；Verified/Global 走\n"
        "// Utf16Value 合法 UTF-8 不受累=exact 互证）——本批退役，utf8 桥形见下。\n"
        "static bool TypeTextToPidMixedUnits(int32_t pid, const std::u16string &units,\n"
        "                                    uint32_t windowId) {\n",
    )

    # ============================================================ G9-2 循环体后补 utf8 桥形
    o.lit(
        "G9-2-mixed-utf8-bridge",
        "  if (ok && !pending.empty()) {\n"
        "    // [jiaodian-batch15] 尾批同上：u16 直传单调用\n"
        "    ok = PostUnicodeTextToPid(pid, std::u16string(pending.begin(), pending.end()),\n"
        "                              windowId);\n"
        "  }\n"
        "  return ok;\n"
        "}\n",
        "  if (ok && !pending.empty()) {\n"
        "    // [jiaodian-batch15] 尾批同上：u16 直传单调用\n"
        "    ok = PostUnicodeTextToPid(pid, std::u16string(pending.begin(), pending.end()),\n"
        "                              windowId);\n"
        "  }\n"
        "  return ok;\n"
        "}\n"
        "// [wenben24-batch24 G9] utf8 桥形（Verified 消费面 TypeTextToPidMixed 原行为\n"
        "// 保留）：Verified 入口 Utf8Value() 产合法 UTF-8（代理对已合并），NSString 解码\n"
        "// UTF-16 单元后委托 u16 核（b-v2 B/typeTextToPidVerified/emoji_ exact 维持）。\n"
        "static bool TypeTextToPidMixed(int32_t pid, const std::string &text, uint32_t windowId) {\n"
        "  NSString *whole = [NSString stringWithUTF8String:text.c_str()];\n"
        "  std::vector<uint16_t> units([whole length]);\n"
        "  if ([whole length] > 0) [whole getCharacters:units.data() range:NSMakeRange(0, [whole length])];\n"
        "  return TypeTextToPidMixedUnits(pid, std::u16string(units.begin(), units.end()),\n"
        "                                  windowId);\n"
        "}\n",
    )

    # ============================================================ G9-3 λ 内手编码器退役
    o.lit(
        "G9-3-lambda-encoder-retire",
        "    std::string utf8;\n"
        "    utf8.reserve(text.size());\n"
        "    for (size_t i = 0; i < text.size(); i++) {\n"
        "      char16_t c = text[i];\n"
        "      if (c < 0x80) utf8.push_back((char)c);\n"
        "      else if (c < 0x800) {\n"
        "        utf8.push_back((char)(0xC0 | (c >> 6)));\n"
        "        utf8.push_back((char)(0x80 | (c & 0x3F)));\n"
        "      } else {\n"
        "        utf8.push_back((char)(0xE0 | (c >> 12)));\n"
        "        utf8.push_back((char)(0x80 | ((c >> 6) & 0x3F)));\n"
        "        utf8.push_back((char)(0x80 | (c & 0x3F)));\n"
        "      }\n"
        "    }\n",
        "    // [wenben24-batch24 G9] 手编码器退役（CESU-8 缺陷面，见 TypeTextToPidMixedUnits\n"
        "    // 注释）；λ 捕获的 u16 text 直通官方逐 unit 序，不再经 utf8 绕行。\n",
    )

    # ============================================================ G9-4 调用点改 u16 直通 + 旧注勘误
    o.lit(
        "G9-4-lambda-call-u16",
        "  // u16→utf8 往返（JS 串合法 Unicode 下无损，[E] é/中/😀 面历批同值）。\n"
        "    return TypeTextToPidMixed(pid, utf8, windowId);",
        "  // [wenben24-batch24 G9 勘误] 旧注「u16→utf8 往返（JS 串合法 Unicode 下无损）」\n"
        "  // 对非 BMP 代理对不成立：旧编码器 CESU-8 形产非法 UTF-8 → NSString nil →\n"
        "  // 全串丢失（含前缀 ASCII）。NP 探针只测返回值 true，测不到上屏面；b-v2\n"
        "  // keylog（emoji_ 官方 2 事件/我方 0）定谳。本批 u16 直通官方形。\n"
        "    return TypeTextToPidMixedUnits(pid, text, windowId);",
    )

    # ============================================================ G7-1 PerformGlobalDrag 消费 pip 门
    o.lit(
        "G7-1-pgd-left-pip-gate",
        "  (void)buttonStr; (void)ghostTrail; (void)pipPrepare; (void)pid; (void)windowId;\n"
        "  CGPoint from = CGPointMake(fromX, fromY);\n"
        "  CGPoint to = CGPointMake(toX, toY);\n"
        "  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);\n"
        "  if (ok) {\n"
        "    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));\n"
        "    ok = PostMouseEvent(downType, from, button, (CGEventFlags)flags);",
        "  (void)ghostTrail; (void)pipPrepare; (void)pid; (void)windowId;\n"
        "  CGPoint from = CGPointMake(fromX, fromY);\n"
        "  CGPoint to = CGPointMake(toX, toY);\n"
        "  bool ok = PostMouseEvent(kCGEventMouseMoved, from, 0);\n"
        "  if (ok) {\n"
        "    std::this_thread::sleep_for(std::chrono::nanoseconds(50000832));\n"
        "    // [wenben24-batch24 G7] 官方 0x4e710 sleep 后、down 构造（0x4e76c）前的 pip 门：\n"
        "    // buttonStr==\"left\"（0x4e728 size==4 + 0x4e738 \"left\" 字面比对；与 pipPrepare\n"
        "    // 形参无关——该形参仅切换 ghost 轨迹 dispatch_async/直调形态 0x4e680）即调\n"
        "    // pip_prepare_synthetic_pointer_down(fromX,fromY)@0x838b4（跨 TU 声明见\n"
        "    // ax_native_shared.h）。非有限坐标前置 -1（0x838cc-0x838ec 未派发直退）→\n"
        "    // 本函数 false 收场（0x4eae4 cmn x0,#0x1 → 0x4eaec w20=0）；isMainThread\n"
        "    // 直调块（0x8393c→blr），非主线程 dispatch_sync(main)（0x94674 符号实证）。\n"
        "    // 官方宿主（helper app 主 runloop 有泵）非主调用可返回；node 宿主主线程跑\n"
        "    // libuv 不 drain 主队列 → 悬置：官方 dragAsync（InputWorker 线程）b-v2 实测\n"
        "    // 4010ms pending + 靶零 down/dragged/up（G7 根因；单发探针 30s 仍 pending\n"
        "    // 实证），同步 Drag 在 JS/主线程直调快速通过（矩阵 same 维持）。无运行面板\n"
        "    // 块返 0（块 0x83a60 mov x0,#0）照常拖拽；token≥1 官方置事件 field 42（0x2a）\n"
        "    // 载荷——本仓 pip C-ABI bool 形不承载 token（pip 域所有物不跨域补写，登记；\n"
        "    // 无面板宿主面不可区分）。\n"
        "    if (buttonStr == \"left\") {\n"
        "      if (!std::isfinite(fromX) || !std::isfinite(fromY)) return false;\n"
        "      (void)pip_prepare_synthetic_pointer_down(fromX, fromY);\n"
        "    }\n"
        "    ok = PostMouseEvent(downType, from, button, (CGEventFlags)flags);",
    )

    # ============================================================ G7-2 共享头补 pip C-ABI 声明
    o.lit(
        "G7-2-header-pip-decl",
        "        'extern \"C\" void ghost_cursor_click_ripple_target_session(double x, double y,\\n'\n"
        "        \"                                                            int32_t kind, uint32_t j,\\n\"\n"
        "        \"                                                            bool trusted,\\n\"\n"
        "        \"                                                            const char *session);\\n\"\n"
        "        \"// —— 主 TU 助手外联面（bg/pip TU 消费；官方形态=各 TU 自持局部 t——\\n\"",
        "        'extern \"C\" void ghost_cursor_click_ripple_target_session(double x, double y,\\n'\n"
        "        \"                                                            int32_t kind, uint32_t j,\\n\"\n"
        "        \"                                                            bool trusted,\\n\"\n"
        "        \"                                                            const char *session);\\n\"\n"
        "        \"// —— pip TU C-ABI 面（主 TU PerformGlobalDrag down 前置门消费；官方 T 符号\\n\"\n"
        "        \"// 0x838b4 同构）——[wenben24-batch24 G7] ——\\n\"\n"
        "        'extern \"C\" bool pip_prepare_synthetic_pointer_down(double x, double y);\\n'\n"
        "        \"// —— 主 TU 助手外联面（bg/pip TU 消费；官方形态=各 TU 自持局部 t——\\n\"",
    )


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    paths = [a for a in args if not a.startswith("--")]
    if len(paths) != 1:
        sys.stderr.write("用法: python3 wenben24-batch24.py <generate-mac-rebuilt.py> [--check]\n")
        sys.exit(2)
    path = paths[0]
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    if SENTINEL in text:
        # 哨兵存在=已应用（G9-3 注释锚带批次名）
        if check_only:
            print("wenben24-batch24: 已应用（哨兵在位），--check 通过")
            sys.exit(0)
        sys.stderr.write("wenben24-batch24: 已应用，重复应用退出 3\n")
        sys.exit(3)

    o = Ops(text)
    build_ops(o)
    if check_only:
        print("wenben24-batch24: --check 通过（%d 锚全部唯一命中，未写入）" % len(o.log))
        sys.exit(0)

    with open(path, "w", encoding="utf-8") as f:
        f.write(o.text)
    print("wenben24-batch24: 应用 %d op → %s" % (len(o.log), path))
    for name, n in o.log:
        print("  - %s (count=%d)" % (name, n))


if __name__ == "__main__":
    main()
