#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""C1 符号面收敛域（批次 12，2026-11-21）——异名等价函数改官方命名形态。

任务：把我方功能在位但符号名不同的承载（Mac_* napi 包装 / Ghost*·Ax*·Drora*·Pip*Xxx
前缀异名 / 匿名↔全局命名空间形态差 / Gm* motion 引擎）改为官方 ax_native.node 的
nm 符号命名形态，使 official-only t/T 差集收敛。纯符号形态对齐，零行为改变纪律：
只改名 / 挪命名空间 / 机械形参形态（const&→值、指针→引用、int64→uint32 窄化在
值域内、NSDictionary 泛型标注），不动逻辑体语义。

官方证据（nm -n + c++filt，基准 /Applications/ZCode.app/Contents/Resources/cua-helper/
ZCode Computer Use.app/Contents/Resources/ax_native.node 3.19.1）：
  - Ghost*/Pip*/Init/Register*/ParentProcessPid/ResponsibleProcessPid/
    PeerCodeSigningSummary/CuaCopyWindowAcceptsLeftMouseDown/OptionalSessionArg
    为全局 T（helper exe 直调面）；其余 napi 包装在 (anonymous namespace)::。
  - ReadBoolAttrTri/ReadFrontmostPid/FocusGuardRestoreFrontmost/
    ReadAxFocusedApplicationPid/PressFocusDiagnostics 为双层匿名 ns 形态。
  - ghost_motion::/ghost_geometry:: 为全局具名命名空间 T。
用法：
  python3 c1-symbols-batch12.py <target.py>          # 应用（写入）
  python3 c1-symbols-batch12.py <target.py> --check  # 只验证锚与前置条件
重复应用退出 3；--check 且已应用退出 0；锚破坏/计数不符退出 2。
"""

import re
import sys

SENTINEL = "C1SYM12"  # 批次哨兵：注释标记存在即视为已应用


def die(msg):
    sys.stderr.write("c1-symbols-batch12: FAIL: %s\n" % msg)
    sys.exit(2)


class Ops:
    """有序编辑序列：literal 锚替换 + 正则替换，均带计数断言。"""

    def __init__(self, text):
        self.text = text
        self.log = []

    def lit(self, name, old, new, count=1):
        n = self.text.count(old)
        if n != count:
            die("%s: anchor count %d != %d" % (name, n, count))
        self.text = self.text.replace(old, new)
        self.log.append((name, n))

    def re_sub(self, name, pattern, repl, expect_min, expect_max=None):
        rx = re.compile(pattern)
        n = len(rx.findall(self.text))
        hi = expect_max if expect_max is not None else expect_min
        if not (expect_min <= n <= hi):
            die("%s: match count %d not in [%d,%d]" % (name, n, expect_min, hi))
        self.text = rx.sub(repl, self.text)
        self.log.append((name, n))

    def wrap_def(self, name, header, comment):
        """在函数定义（header 已含 '{'）外包裹一层匿名 namespace（用于官方
        (anonymous namespace)::(anonymous namespace):: 双层形态）。花括号配平。"""
        i = self.text.find(header)
        if i < 0:
            die("%s: def header not found" % name)
        b = self.text.index("{", i)
        depth, j = 0, b
        while j < len(self.text):
            c = self.text[j]
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        if depth != 0:
            die("%s: unbalanced braces" % name)
        open_ns = "namespace {  // —— %s ——\n" % comment
        close_ns = "\n}  // namespace（%s）" % name
        self.text = (self.text[:i] + open_ns + self.text[i:j + 1] + close_ns + self.text[j + 1:])
        self.log.append((name, 1))


def build_ops(o):
    # ============================================================ S1 ghost/pip 导出面挪全局
    o.lit(
        "S1a-ghost-cut-open",
        "Napi::Value Mac_ghostState(const Napi::CallbackInfo &info) {",
        "}  // namespace —— C1SYM12 批：ghost/pip napi 导出面挪全局作用域（官方 T 符号形态，\n"
        "// Ghost*/Pip* 族无匿名 ns 前缀；本批前均在 5g 匿名 ns 内；GhostState 定义在\n"
        "// Mac_ghostInit 之前，故切点取 GhostState）——\n"
        "Napi::Value Mac_ghostState(const Napi::CallbackInfo &info) {",
    )
    o.lit(
        "S1b-ghost-cut-close",
        "// 【整合修订】原 Mac_projectFrameContentForTest 恒 null 桩删除：批次",
        "namespace {  // —— C1SYM12 批：重开匿名 namespace（尾段注释区）——\n"
        "// 【整合修订】原 Mac_projectFrameContentForTest 恒 null 桩删除：批次",
    )

    # ============================================================ S2 ParentProcessPid/ResponsibleProcessPid 挪全局
    o.lit(
        "S2a-parent-cut-open",
        "Napi::Value Mac_parentProcessPid(const Napi::CallbackInfo &info) {",
        "}  // namespace —— C1SYM12 批：ParentProcessPid/ResponsibleProcessPid 官方全局 T 形态 ——\n"
        "Napi::Value Mac_parentProcessPid(const Napi::CallbackInfo &info) {",
    )
    o.lit(
        "S2b-parent-cut-close",
        "Napi::Value Mac_getPeerCredentials(const Napi::CallbackInfo &info) {",
        "namespace {  // —— C1SYM12 批：重开匿名 namespace（GetPeerCredentials 官方为匿名 ns t）——\n"
        "Napi::Value Mac_getPeerCredentials(const Napi::CallbackInfo &info) {",
    )

    # ============================================================ S3 双层匿名 ns 形态（官方 (anonymous)::(anonymous)::）
    o.wrap_def(
        "S3a-ReadBoolAttrTri",
        "static int AxTriBoolAttr(AXUIElementRef el, CFStringRef attr) {",
        "C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_115ReadBoolAttrTri 双层匿名 ns 形态",
    )
    o.lit(
        "S3b-ReadFrontmostPid-decl",
        "static int32_t FocusFrontmostPid();",
        "namespace {  // —— C1SYM12：官方双层匿名 ns ——\n"
        "static int32_t FocusFrontmostPid();\n"
        "}  // namespace",
    )
    o.wrap_def(
        "S3c-ReadFrontmostPid-def",
        "static int32_t FocusFrontmostPid() {",
        "C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_116ReadFrontmostPid 双层匿名 ns 形态",
    )
    o.wrap_def(
        "S3d-FocusGuardRestoreFrontmost",
        "static void FocusGuardRestoreFrontmostEq() {",
        "C1SYM12：官方 __ZN12_GLOBAL__N_112_GLOBAL__N_126FocusGuardRestoreFrontmost 双层匿名 ns 形态",
    )

    # ============================================================ S4 ghost_motion 挪全局具名命名空间
    o.lit(
        "S4a-motion-ns-open",
        "// ghost_motion::StableSessionIndex 调色板映射：单字母/纯数/agent-N 规则实测锁定，",
        "}  // namespace —— C1SYM12 批：5h ghost_motion 引擎挪全局具名命名空间（官方 nm T 族\n"
        "// ghost_motion::CubicBezier::Make/PointAt/TangentAt/HeadingAt/SampleAtDistance、\n"
        "// CursorMotion::MoveTo/SnapTo/Tick、SpeedAtFraction/GlideSecondsPerPoint/\n"
        "// SessionFillForId/SanitizeBadgeText 均为 ghost_motion:: T 符号，无匿名 ns 前缀）——\n"
        "namespace ghost_motion {  // —— C1SYM12 批 ——\n"
        "// ghost_motion::StableSessionIndex 调色板映射：单字母/纯数/agent-N 规则实测锁定，",
    )
    o.lit(
        "S4b-motion-ns-close",
        "struct GhostGroup {",
        "// —— C1SYM12：SnapTo 类外定义（官方 ghost_motion::CursorMotion::SnapTo T 符号在位；"
        "类内 inline 在 -Os 下被全内联致符号不发射，零逻辑改动）——\n"
        "void GmCursorMotion::SnapTo(double x, double y, double h) {\n"
        "  // [S] 0x71654：pos=(x,y)、heading=h、hasPos=1、moving→0、progress=0、\n"
        "  // timeScale=1（常量对 (0.0,1.0) @0xa5050）、settling=0\n"
        "  pos.x = x; pos.y = y;\n"
        "  heading = h;\n"
        "  hasPos = true;\n"
        "  moving = false;\n"
        "  progress = 0;\n"
        "  timeScale = 1;\n"
        "  settling = false;\n"
        "}\n"
        "}  // namespace ghost_motion —— C1SYM12 批 ——\n"
        "namespace {  // —— C1SYM12 批：重开匿名 namespace（5g ghost 段，GhostGroup 官方为匿名 ns）——\n"
        "using ghost_motion::Vec2;              // C1SYM12：旧 GmVec2（官方 ghost_motion::Vec2）\n"
        "using ghost_motion::CubicBezier;       // C1SYM12：旧 GmCubicBezier\n"
        "using ghost_motion::MotionParams;      // C1SYM12：旧 GmMotionParams\n"
        "using ghost_motion::CursorMotion;      // C1SYM12：旧 GmCursorMotion\n"
        "using ghost_motion::kGmMotionParams;\n"
        "using ghost_motion::SpeedAtFraction;   // C1SYM12：旧 GmSpeedAtFraction（官方 T）\n"
        "using ghost_motion::GlideSecondsPerPoint;  // C1SYM12：旧 GmGlideSecondsPerPoint（官方 T）\n"
        "using ghost_motion::SessionFillForId;  // C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T\n"
        "using ghost_motion::SessionFillRgbForId;\n"
        "using ghost_motion::StableSessionIndex;\n"
        "using ghost_motion::SanitizeBadgeText; // C1SYM12：旧 GhostSanitizeBadgeText（官方 T）\n"
        "struct GhostGroup {",
    )

    # ghost_motion 内外部链接调整（官方 T=外部链接；static→外部）
    o.lit(
        "S4c-SanitizeBadgeText-external",
        "static std::string GhostSanitizeBadgeText(const char *text) {",
        "std::string GhostSanitizeBadgeText(const char *text) {  "
        "// C1SYM12：官方 ghost_motion::SanitizeBadgeText(char const*) 为 T 外部链接（去 static）",
    )
    o.lit(
        "S4d-SpeedAtFraction-external",
        "static double GmSpeedAtFraction(double f, const GmMotionParams &p) {",
        "double GmSpeedAtFraction(double f, const GmMotionParams &p) {  "
        "// C1SYM12：官方 ghost_motion::SpeedAtFraction T 外部链接（去 static）",
    )
    o.lit(
        "S4e-GlideSecondsPerPoint-external",
        "static double GmGlideSecondsPerPoint(const GmMotionParams &p) {",
        "double GmGlideSecondsPerPoint(const GmMotionParams &p) {  "
        "// C1SYM12：官方 ghost_motion::GlideSecondsPerPoint T 外部链接（去 static）",
    )
    # SessionFillForId：官方签名 (char const*)——形参形态对齐 + 去静态
    o.lit(
        "S4e2-SnapTo-outline-decl",
        "  void SnapTo(double x, double y, double h) {\n"
        "    // [S] 0x71654：pos=(x,y)、heading=h、hasPos=1、moving→0、progress=0、\n"
        "    // timeScale=1（常量对 (0.0,1.0) @0xa5050）、settling=0\n"
        "    pos.x = x; pos.y = y;\n"
        "    heading = h;\n"
        "    hasPos = true;\n"
        "    moving = false;\n"
        "    progress = 0;\n"
        "    timeScale = 1;\n"
        "    settling = false;\n"
        "  }",
        "  void SnapTo(double x, double y, double h);  // C1SYM12：类外定义（官方 T 符号在位）",
    )
    o.lit(
        "S4f-SessionFillForId-sig",
        "static const char *SessionFillForId(const std::string &id) {",
        "const char *SessionFillForId(const char *id) {  "
        "// C1SYM12：官方 ghost_motion::SessionFillForId(char const*) T（形参形态对齐）",
    )
    o.lit(
        "S4g-SessionFillForId-body",
        "  int rgb[3];\n  SessionFillRgbForId(id, rgb);",
        "  int rgb[3];\n  SessionFillRgbForId(std::string(id ? id : \"\"), rgb);  "
        "// C1SYM12：形参 char const* 适配（空指针按空串，与旧 std::string 空同义）",
    )
    # CubicBezier 方法类外定义（官方 T 外部链接符号在位：Make/PointAt/TangentAt/
    # HeadingAt/SampleAtDistance——类内 inline 定义在 -Os 下被全内联致符号不发射）
    o.lit(
        "S4h-CubicBezier-outline",
        "  static GmCubicBezier Make(const GmVec2 &a, const GmVec2 &b, const GmVec2 &c, const GmVec2 &d) {\n"
        "    GmCubicBezier r;\n"
        "    r.p0 = a; r.p1 = b; r.p2 = c; r.p3 = d;\n"
        "    // [S] 弧长=参数均匀 32 段折线：t=i/32（i=1..32，钳 1.0）。imm 0x3FA0…=1/32、\n"
        "    // 种子 i32 对 (1,2)、+4/lane 循环 8 次=32 点（Make 0x70cac-0x70dc0）。\n"
        "    // [E] move(1000,800) 拟合 L=208.345861713178 与官方曲线零差（cost 5.9e-25）。\n"
        "    GmVec2 prev = a;\n"
        "    for (int i = 1; i <= 32; i++) {\n"
        "      double t = i * 0.03125;\n"
        "      if (t > 1.0) t = 1.0;\n"
        "      GmVec2 pt = r.PointAt(t);\n"
        "      r.length += std::sqrt((pt.x - prev.x) * (pt.x - prev.x) + (pt.y - prev.y) * (pt.y - prev.y));\n"
        "      prev = pt;\n"
        "    }\n"
        "    return r;\n"
        "  }",
        "  static GmCubicBezier Make(GmVec2 a, GmVec2 b, GmVec2 c, GmVec2 d);  "
        "// C1SYM12：官方 Make(Vec2,Vec2,Vec2,Vec2) 按值+类外定义（T 符号）",
    )
    o.lit(
        "S4h2-PointAt-outline",
        "  GmVec2 PointAt(double t) const {  // [S] t 钳 [0,1]，标准三次贝塞尔\n"
        "    if (t > 1.0) t = 1.0;\n"
        "    if (t < 0.0) t = 0.0;\n"
        "    double o = 1.0 - t;\n"
        "    double b0 = o * o * o, b1 = 3 * o * o * t, b2 = 3 * o * t * t, b3 = t * t * t;\n"
        "    GmVec2 r;\n"
        "    r.x = b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x;\n"
        "    r.y = b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y;\n"
        "    return r;\n"
        "  }",
        "  GmVec2 PointAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）",
    )
    o.lit(
        "S4h3-TangentAt-outline",
        "  GmVec2 TangentAt(double t) const {  // [S] 3(1-t)²(P1-P0)+6(1-t)t(P2-P1)+3t²(P3-P2)\n"
        "    if (t > 1.0) t = 1.0;\n"
        "    if (t < 0.0) t = 0.0;\n"
        "    double o = 1.0 - t;\n"
        "    GmVec2 r;\n"
        "    r.x = 3 * o * o * (p1.x - p0.x) + 6 * o * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);\n"
        "    r.y = 3 * o * o * (p1.y - p0.y) + 6 * o * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);\n"
        "    return r;\n"
        "  }",
        "  GmVec2 TangentAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）",
    )
    o.lit(
        "S4h4-HeadingAt-outline",
        "  double HeadingAt(double t) const {  // [S] atan2(切向 y, 切向 x)\n"
        "    GmVec2 v = TangentAt(t);\n"
        "    return std::atan2(v.y, v.x);\n"
        "  }",
        "  double HeadingAt(double t) const;  // C1SYM12：类外定义（官方 T 符号在位）",
    )
    # 类外定义体：插在 GmCubicBezier 结构闭合后（锚=MotionParams 结构起始行）
    o.lit(
        "S4h5-CubicBezier-oodlefs",
        "struct GmMotionParams {  // [S] MotionParams 全局常量表 __const 0xa50a0 逐字段",
        "// —— C1SYM12：CubicBezier 方法类外定义（官方 T 符号 __ZN12ghost_motion…，零逻辑改动）——\n"
        "GmCubicBezier GmCubicBezier::Make(GmVec2 a, GmVec2 b, GmVec2 c, GmVec2 d) {\n"
        "  GmCubicBezier r;\n"
        "  r.p0 = a; r.p1 = b; r.p2 = c; r.p3 = d;\n"
        "  // [S] 弧长=参数均匀 32 段折线：t=i/32（i=1..32，钳 1.0）。imm 0x3FA0…=1/32、\n"
        "  // 种子 i32 对 (1,2)、+4/lane 循环 8 次=32 点（Make 0x70cac-0x70dc0）。\n"
        "  // [E] move(1000,800) 拟合 L=208.345861713178 与官方曲线零差（cost 5.9e-25）。\n"
        "  GmVec2 prev = a;\n"
        "  for (int i = 1; i <= 32; i++) {\n"
        "    double t = i * 0.03125;\n"
        "    if (t > 1.0) t = 1.0;\n"
        "    GmVec2 pt = r.PointAt(t);\n"
        "    r.length += std::sqrt((pt.x - prev.x) * (pt.x - prev.x) + (pt.y - prev.y) * (pt.y - prev.y));\n"
        "    prev = pt;\n"
        "  }\n"
        "  return r;\n"
        "}\n"
        "GmVec2 GmCubicBezier::PointAt(double t) const {  // [S] t 钳 [0,1]，标准三次贝塞尔\n"
        "  if (t > 1.0) t = 1.0;\n"
        "  if (t < 0.0) t = 0.0;\n"
        "  double o = 1.0 - t;\n"
        "  double b0 = o * o * o, b1 = 3 * o * o * t, b2 = 3 * o * t * t, b3 = t * t * t;\n"
        "  GmVec2 r;\n"
        "  r.x = b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x;\n"
        "  r.y = b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y;\n"
        "  return r;\n"
        "}\n"
        "GmVec2 GmCubicBezier::TangentAt(double t) const {  // [S] 3(1-t)²(P1-P0)+6(1-t)t(P2-P1)+3t²(P3-P2)\n"
        "  if (t > 1.0) t = 1.0;\n"
        "  if (t < 0.0) t = 0.0;\n"
        "  double o = 1.0 - t;\n"
        "  GmVec2 r;\n"
        "  r.x = 3 * o * o * (p1.x - p0.x) + 6 * o * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);\n"
        "  r.y = 3 * o * o * (p1.y - p0.y) + 6 * o * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);\n"
        "  return r;\n"
        "}\n"
        "double GmCubicBezier::HeadingAt(double t) const {  // [S] atan2(切向 y, 切向 x)\n"
        "  GmVec2 v = TangentAt(t);\n"
        "  return std::atan2(v.y, v.x);\n"
        "}\n"
        "struct GmMotionParams {  // [S] MotionParams 全局常量表 __const 0xa50a0 逐字段",
    )
    # SessionFillForId 调用点补 .c_str()（key/session/s 为 std::string 左值）
    o.re_sub(
        "S4i-SessionFillForId-calls",
        r"SessionFillForId\((key|session|s)\)",
        r"SessionFillForId(\1.c_str())",
        4, 6,
    )

    # ============================================================ S5 全局→匿名 ns 包裹（官方为匿名 t）
    o.wrap_def(
        "S5a-BoundsToJs",
        "static Napi::Array DroraRectToArray(Napi::Env env, CGRect r) {",
        "C1SYM12：官方 (anonymous namespace)::BoundsToJs(Napi::Env, CGRect) 匿名 ns 形态",
    )
    o.wrap_def(
        "S5b-PipLog",
        "static void PipLog(const char *fmt, ...) {",
        "C1SYM12：官方 (anonymous namespace)::PipLog(char const*, ...) 匿名 ns 形态",
    )
    o.wrap_def(
        "S5c-ImageHasVisiblePixels",
        "static bool ImageHasVisiblePixels(CGImageRef image) {",
        "C1SYM12：官方 (anonymous namespace)::ImageHasVisiblePixels(CGImage*) 匿名 ns 形态",
    )
    o.wrap_def(
        "S5d-ProjectFrameContentForTest",
        "Napi::Value Mac_projectFrameContentForTest(const Napi::CallbackInfo &info) {",
        "C1SYM12：官方 (anonymous namespace)::ProjectFrameContentForTest 匿名 ns 形态",
    )

    # ============================================================ S6 形参形态机械对齐
    # 6a. steady_clock::time_point const& → 按值（官方全部按值：BuildElement/
    #     CollectElementSnapshot/CollectMenuBarElements/CollectWindowTextPreview/
    #     WarmAccessibilityTree/WaitForChildrenStableUntil/BeginFocusLockedDetailed/
    #     BeginCaptureDiagnostic/CollectRelatedSurfaceSnapshots/CopyBestWindow/
    #     CopyWindowById/CopyPipPresentationWindowId/CopyRequestedSurfaceById 等）
    o.re_sub(
        "S6a-TP-byval",
        r"const std::chrono::steady_clock::time_point &",
        "std::chrono::steady_clock::time_point ",
        9, 12,
    )
    # 6b. ApplyGroupAlpha：官方 (GhostGroup&) 非 const 引用
    o.lit(
        "S6b-ApplyGroupAlpha-nonconst",
        "static void GhostApplyGroupAlpha(const GhostGroup &g) {",
        "static void GhostApplyGroupAlpha(GhostGroup &g) {  "
        "// C1SYM12：官方 ApplyGroupAlpha((anonymous namespace)::GhostGroup&) 非 const（体只读，形态对齐）",
    )
    # 6c. LowerTrim：官方按值 (STR)
    o.lit(
        "S6c-LowerTrim-byval",
        "static std::string LowerTrim(const std::string &s) {",
        "static std::string LowerTrim(std::string s) {  "
        "// C1SYM12：官方 LowerTrim(STR) 按值（体返回局部拷贝，形态对齐）",
    )
    # 6d. PromiseBool → (Napi::Env, bool)：官方 ResolvedBoolPromise(Napi::Env, bool)
    o.lit(
        "S6d-PromiseBool-decl",
        "static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v);",
        "static Napi::Value PromiseBool(Napi::Env env, bool v);  "
        "// C1SYM12：官方 (anonymous namespace)::ResolvedBoolPromise(Napi::Env, bool) 形参形态",
    )
    o.lit(
        "S6e-PromiseBool-def",
        "static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v) {\n"
        "  auto d = Napi::Promise::Deferred::New(info.Env());\n"
        "  d.Resolve(Napi::Boolean::New(info.Env(), v));",
        "static Napi::Value PromiseBool(Napi::Env env, bool v) {  "
        "// C1SYM12：形参形态对齐（info.Env() → env，零行为差）\n"
        "  auto d = Napi::Promise::Deferred::New(env);\n"
        "  d.Resolve(Napi::Boolean::New(env, v));",
    )
    o.re_sub(
        "S6f-PromiseBool-calls",
        r"PromiseBool\(info, ",
        "PromiseBool(info.Env(), ",
        50, 58,
    )
    # 6g. AxStringAttr 第三参 STR* → STR&（官方 CopyStringAttr 引用出参）
    o.lit(
        "S6g-CopyStringAttr-sig",
        "static bool AxStringAttr(AXUIElementRef el, CFStringRef attr, std::string *out) {",
        "static bool AxStringAttr(AXUIElementRef el, CFStringRef attr, std::string &out) {  "
        "// C1SYM12：官方 CopyStringAttr(..., STR&) 引用出参形态",
    )
    o.lit(
        "S6h-CopyStringAttr-body",
        "  if (out != nullptr) *out = r;\n  return true;\n}",
        "  out = r;  // C1SYM12：引用出参（旧 null 门无 nullptr 调用点，grep 证实）\n  return true;\n}",
    )
    o.re_sub(
        "S6i-CopyStringAttr-calls",
        r"AxStringAttr\((\w+), (\w+), &(\w+)\)",
        r"AxStringAttr(\1, \2, \3)",
        28, 34,
    )
    # 6j. AxCoerceValueToString CFTypeRef v, STR* → STR&
    o.lit(
        "S6j-CoerceAxValueToString-sig",
        "static bool AxCoerceValueToString(CFTypeRef v, std::string *out) {",
        "static bool AxCoerceValueToString(CFTypeRef v, std::string &out) {  "
        "// C1SYM12：官方 CoerceAxValueToString(void const*, STR&) 引用出参形态",
    )
    o.lit(
        "S6j2-Coerce-body-1",
        "    if (out != nullptr) *out = AxStdString((CFStringRef)v);",
        "    out = AxStdString((CFStringRef)v);  // C1SYM12：引用出参",
    )
    o.lit(
        "S6j3-Coerce-body-2",
        "    if (out != nullptr) *out = buf;",
        "    out = buf;  // C1SYM12：引用出参",
    )
    o.lit(
        "S6j4-Coerce-body-3",
        "    if (out != nullptr) *out = CFBooleanGetValue((CFBooleanRef)v) ? \"true\" : \"false\";",
        "    out = CFBooleanGetValue((CFBooleanRef)v) ? \"true\" : \"false\";  // C1SYM12：引用出参",
    )
    o.re_sub(
        "S6j5-Coerce-calls",
        r"AxCoerceValueToString\((\w+), &(\w+)\)",
        r"AxCoerceValueToString(\1, \2)",
        2, 4,
    )
    # 6k. FrameInfo 族 NSDictionary 泛型标注（官方 NSDictionary<NSString *, objc_object *>）
    o.lit(
        "S6k-FrameInfoRect-generic",
        "static bool DroraFrameInfoRect(NSDictionary *dict, NSString *key, CGRect *out) {",
        "static bool DroraFrameInfoRect(NSDictionary<NSString *, id> *dict, NSString *key, CGRect *out) {  "
        "// C1SYM12：官方 FrameInfoRect(NSDictionary<NSString*, objc_object*>*, ...) 泛型标注形态",
    )
    o.re_sub(
        "S6l-FrameInfoRect-local",
        r"(NSDictionary \*value = dict\[key\];)",
        r"NSDictionary<NSString *, id> *value = dict[key];  // C1SYM12：局部同泛型标注",
        1,
    )
    # 6m. ComputeFrameContentProjection u64→unsigned long（官方 m；darwin 64 位同宽）
    o.re_sub(
        "S6m-ComputeProjection-ulong",
        r"DroraComputeFrameContentProjection\(CGRect (\w+), CGRect (\w+),\n(\s+)uint64_t (\w+), uint64_t (\w+)",
        r"DroraComputeFrameContentProjection(CGRect \1, CGRect \2,\n\3unsigned long \4, unsigned long \5",
        1,
    )
    # 6n. MakeSyntheticActivationClick int64_t→uint32_t（官方 unsigned int windowId）
    o.lit(
        "S6n-MakeSyntheticActivationClick-uint",
        "static CGEventRef DroraMakeSyntheticActivationClick(bool down, int64_t windowId,\n"
        "                                                    CGRect rect, CGPoint pt) {",
        "static CGEventRef DroraMakeSyntheticActivationClick(bool down, uint32_t windowId,  "
        "// C1SYM12：官方 MakeSyntheticActivationClick(bool, unsigned int, ...) 形态（CGWindowID 值域）\n"
        "                                                    CGRect rect, CGPoint pt) {",
    )
    # 6o. PipGroupIsActiveStr：官方 PipGroupIsActive(NSString*)
    o.lit(
        "S6o-PipGroupIsActive-decl",
        "static bool PipGroupIsActiveStr(const std::string &group);",
        "static bool PipGroupIsActiveStr(NSString *group);  "
        "// C1SYM12：官方 PipGroupIsActive(NSString*) 形参形态",
    )
    o.lit(
        "S6p-PipGroupIsActive-def",
        "static bool PipGroupIsActiveStr(const std::string &group) {\n"
        "  if (group.empty() || g_pipActiveGroup.empty()) return false;\n"
        "  return caseInsensitiveEqual(group, g_pipActiveGroup);",
        "static bool PipGroupIsActiveStr(NSString *group) {  "
        "// C1SYM12：形参 NSString*（nil→false 与旧空串同义）\n"
        "  if (group == nil || g_pipActiveGroup.empty()) return false;\n"
        "  return caseInsensitiveEqual(std::string([group UTF8String] ?: \"\"), g_pipActiveGroup);",
    )
    o.lit(
        "S6q-PipGroupIsActive-call",
        "if (!PipGroupIsActiveStr(std::string([gk UTF8String] ?: \"\"))) continue;",
        "if (!PipGroupIsActiveStr(gk)) continue;  // C1SYM12：形参 NSString* 直传（转换入函数）",
    )
    # 6r. PipClearTargetDismissalsForGroupStr：官方 (NSString*)
    o.lit(
        "S6r-ClearTargetDismissals-decl",
        "static void PipClearTargetDismissalsForGroupStr(const std::string &group);",
        "static void PipClearTargetDismissalsForGroupStr(NSString *group);  "
        "// C1SYM12：官方 PipClearTargetDismissalsForGroup(NSString*) 形参形态",
    )
    o.lit(
        "S6s-ClearTargetDismissals-def",
        "static void PipClearTargetDismissalsForGroupStr(const std::string &group) {\n"
        "  std::string needle = group + \"|\";",
        "static void PipClearTargetDismissalsForGroupStr(NSString *group) {  "
        "// C1SYM12：形参 NSString*（nil → \"|\" 与官方 nil group 同构）\n"
        "  std::string needle = std::string([group UTF8String] ?: \"\") + \"|\";",
    )
    o.lit(
        "S6t-ClearTargetDismissals-call1",
        "PipClearTargetDismissalsForGroupStr(group);",
        "PipClearTargetDismissalsForGroupStr([NSString stringWithUTF8String:group.c_str()]);  "
        "// C1SYM12：形参 NSString* 适配",
    )
    o.lit(
        "S6u-ClearTargetDismissals-call2",
        "PipClearTargetDismissalsForGroupStr(std::string());  // [S] 官方 nil group 同构",
        "PipClearTargetDismissalsForGroupStr(nil);  // [S] 官方 nil group 同构（C1SYM12：NSString* 直传 nil）",
    )
    # 6v. PipFindPanelForVerifiedUnlocked：官方 PipFindPanelForVerifiedPresentation 第 3 参 NSString*
    o.lit(
        "S6v-FindPanel-def",
        "static DroraPipController *PipFindPanelForVerifiedUnlocked(uint32_t wid, int32_t pid,\n"
        "                                                           const std::string &bundle,\n"
        "                                                           const std::string &group) {",
        "static DroraPipController *PipFindPanelForVerifiedUnlocked(uint32_t wid, int32_t pid,\n"
        "                                                           NSString *bundle,  "
        "// C1SYM12：官方第 3 参 NSString* 形态\n"
        "                                                           const std::string &group) {",
    )
    o.lit(
        "S6w-FindPanel-body",
        "    if (!caseInsensitiveEqual(bundle, std::string([bid UTF8String] ?: \"\"))) continue;",
        "    if (!caseInsensitiveEqual(std::string([bundle UTF8String] ?: \"\"),\n"
        "                              std::string([bid UTF8String] ?: \"\"))) continue;  "
        "// C1SYM12：NSString* 形参适配",
    )
    o.lit(
        "S6x-FindPanel-call",
        "existing = PipFindPanelForVerifiedUnlocked(wid_, pid_, bundle_, group_);",
        "existing = PipFindPanelForVerifiedUnlocked(\n"
        "        wid_, pid_, [NSString stringWithUTF8String:bundle_.c_str()], group_);  "
        "// C1SYM12：NSString* 形参适配",
    )
    # 6y. PipIsTargetDismissedUnlocked：官方 PipIsTargetDismissed(int, unsigned int, STR)（pid 在前）
    o.lit(
        "S6y-IsTargetDismissed-def",
        "static bool PipIsTargetDismissedUnlocked(uint32_t wid, int32_t pid, const std::string &group) {",
        "static bool PipIsTargetDismissedUnlocked(int32_t pid, uint32_t wid,  "
        "// C1SYM12：官方 PipIsTargetDismissed(int, unsigned int, ...) 参数序\n"
        "                                        const std::string &group) {",
    )
    o.lit(
        "S6z-IsTargetDismissed-call1",
        "if (PipIsTargetDismissedUnlocked(presentationWid, pid, group)) return false;",
        "if (PipIsTargetDismissedUnlocked(pid, presentationWid, group)) return false;  "
        "// C1SYM12：参数序对齐",
    )
    o.lit(
        "S6z2-IsTargetDismissed-call2",
        "dismissedByTarget_ = PipIsTargetDismissedUnlocked(wid_, pid_, group_);",
        "dismissedByTarget_ = PipIsTargetDismissedUnlocked(pid_, wid_, group_);  "
        "// C1SYM12：参数序对齐",
    )
    # 6z3. PIP_SIMULATE_HOOK 宏生成名去 Mac_ 前缀 + 调用点改大写驼峰
    o.lit(
        "S6z3-simulate-hook-macro",
        "#define PIP_SIMULATE_HOOK(cname, selectors)                                        \\\n"
        "Napi::Value Mac_##cname(const Napi::CallbackInfo &info) {                          \\",
        "#define PIP_SIMULATE_HOOK(cname, selectors)                                        \\\n"
        "Napi::Value cname(const Napi::CallbackInfo &info) {"
        "  /* C1SYM12：官方全局 T PipSimulate*（去 Mac_ 前缀，cname 传大写驼峰） */\\",
    )
    o.re_sub(
        "S6z4-simulate-hook-args",
        r"PIP_SIMULATE_HOOK\(pipSimulate",
        r"PIP_SIMULATE_HOOK(PipSimulate",
        6, 6,
    )

    # ============================================================ S7 防 -Os 内联消除（官方 t 静态符号在位）
    # 官方 PipGroupIsActive/PipFindPanelForVerifiedPresentation/PipStackContains/
    # PipStackRemove/PipStackPromoteImmediately 均为 __ZL t 符号在位；我方同名
    # 改名后调用点全内联致定义被编译器丢弃——__attribute__((used)) 仅强制保留
    # 定义发射，不改变任何调用路径/行为（调用点仍按原样内联或直调）。
    for hdr, tagname in [
        ("static bool PipGroupIsActiveStr(NSString *group) {", "PipGroupIsActive"),
        ("static DroraPipController *PipFindPanelForVerifiedUnlocked(uint32_t wid, int32_t pid,\n",
         "PipFindPanelForVerifiedPresentation"),
        ("static bool PipStackContainsCtl(DroraPipController *ctl) {", "PipStackContains"),
        ("static void PipStackRemoveCtl(DroraPipController *ctl) {", "PipStackRemove"),
        ("static bool PipStackPromoteImmediatelyUnlocked(DroraPipController *ctl) {",
         "PipStackPromoteImmediately"),
    ]:
        n = o.text.count(hdr)
        # PipFindPanel 的声明与定义首行同文（count=2，两处均加属性）；其余为 1。
        if n not in (1, 2):
            die("S7-%s: anchor count %d not in (1,2)" % (tagname, n))
        o.text = o.text.replace(
            hdr,
            "__attribute__((used))  // C1SYM12：官方 __ZL t 符号 %s 在位（防 -Os 内联消除定义）\n%s" % (tagname, hdr),
        )
        o.log.append(("S7-used-%s" % tagname, n))

    # ============================================================ S8 ParseBounds ptr→ref（官方 (Napi::Value const&, CGRect&)）
    o.lit(
        "S8a-ParseBounds-def",
        "static bool DroraParseBoundsArray(const Napi::Value &v, CGRect *out) {",
        "static bool DroraParseBoundsArray(const Napi::Value &v, CGRect &out) {  "
        "// C1SYM12：官方 ParseBounds(Napi::Value const&, CGRect&) 引用出参形态",
    )
    o.lit(
        "S8b-ParseBounds-body",
        "  *out = CGRectMake((CGFloat)q[0], (CGFloat)q[1], (CGFloat)q[2], (CGFloat)q[3]);\n"
        "  return true;\n}",
        "  out = CGRectMake((CGFloat)q[0], (CGFloat)q[1], (CGFloat)q[2], (CGFloat)q[3]);  "
        "// C1SYM12：引用出参\n"
        "  return true;\n}",
    )
    o.lit(
        "S8c-ParseBounds-call",
        "return DroraParseBoundsArray(info[3], &t->expectedBounds);",
        "return DroraParseBoundsArray(info[3], t->expectedBounds);  // C1SYM12：引用出参",
    )
    o.re_sub("S8d-ParseBounds-rename", r"\bDroraParseBoundsArray\b", "ParseBounds", 1, 8)

    # ============================================================ R1 napi 包装面全局改名（Mac_x → 官方名）
    o.lit(
        "R1a-c_ident",
        "def c_ident(n):\n"
        "    # 6 批：setCpsActivationDisabled 的实现符号为 ns 外 T 级\n"
        "    # SetCpsActivationDisabled（官方 0x52784 对齐）；其余沿用 Mac_ 前缀。\n"
        "    if n == \"setCpsActivationDisabled\":\n"
        "        return \"SetCpsActivationDisabled\"\n"
        "    return \"Mac_\" + n.replace(\"$\", \"_\")",
        "def c_ident(n):\n"
        "    # C1SYM12 批（batch12）：napi 包装符号名改为官方命名形态——官方包装名=\n"
        "    # 导出名首字母大写；两个例外：pipStackCount→PipGetStackCount（官方\n"
        "    # __Z16PipGetStackCountRKN4Napi12CallbackInfoE；静态 PipStackCountv 另属\n"
        "    # 5f 栈管理）、cancelInputHoldsForSession→CancelInputHoldsForSessionNapi。\n"
        "    # setCpsActivationDisabled 沿用 6 批裁定（官方 T SetCpsActivationDisabled）。\n"
        "    if n == \"setCpsActivationDisabled\":\n"
        "        return \"SetCpsActivationDisabled\"\n"
        "    if n == \"pipStackCount\":\n"
        "        return \"PipGetStackCount\"\n"
        "    if n == \"cancelInputHoldsForSession\":\n"
        "        return \"CancelInputHoldsForSessionNapi\"\n"
        "    r = n.replace(\"$\", \"_\")\n"
        "    return r[0].upper() + r[1:]",
    )
    o.lit(
        "R1b-reg-loop",
        "    parts.append(f'    exports.Set(\"{_h}\", Napi::Function::New(env, Mac_{_h}, \"{_h}\"));')",
        "    parts.append(\n"
        "        f'    exports.Set(\"{_h}\", Napi::Function::New(env, {c_ident(_h)}, \"{_h}\"));')  "
        "# C1SYM12",
    )
    # 其余全部 Mac_<lowerCamel> 标识符 → 首字母大写（含定义/注册/注释）
    def cap_repl(m):
        n = m.group(1)
        if n == "setCpsActivationDisabled":
            return m.group(0)  # 保留 6 批裁定名（anon ns 实现名）
        if n == "pipStackCount":
            return "PipGetStackCount"
        if n == "cancelInputHoldsForSession":
            return "CancelInputHoldsForSessionNapi"
        return n[0].upper() + n[1:]

    o.re_sub(
        "R1c-Mac-wrappers",
        r"\bMac_([a-z][A-Za-z0-9_]*)\b",
        lambda m: cap_repl(m),
        120, 900,
    )
    # InitAll → Init（官方 __Z4InitN4Napi3EnvENS_6ObjectE 全局 T）
    o.re_sub("R1d-InitAll", r"\bInitAll\b", "Init", 2, 4)

    # ============================================================ R2 辅助函数官方名
    for old, new, cmin, cmax in [
        # ghost 引擎（官方匿名 ns 无 Ghost 前缀族）
        ("GhostGroupFxLayer", "GroupFxLayer", 1, 999),
        ("GhostAttachGroupToScreen", "AttachGroupToScreen", 1, 999),
        ("GhostUpdateGroupLayout", "UpdateGroupLayout", 1, 999),
        ("GhostRenewActivityLease", "RenewActivityLease", 1, 999),
        ("GhostRebuildScreenWindows", "RebuildScreenWindows", 1, 999),
        ("GhostIdleScanTick", "IdleScanTimer", 1, 999),
        ("GhostPumpTick", "PumpNSRunLoopTimer", 1, 999),
        ("GhostEnsureInit", "EnsureGhostInit", 1, 999),
        ("GhostApplyGroupAlpha", "ApplyGroupAlpha", 1, 999),
        # AX 读族
        ("AxBoolAttr", "CopyBoolAttr", 1, 999),
        ("AxStdString", "CFStringToStd", 1, 999),
        ("AxTriBoolAttr", "ReadBoolAttrTri", 1, 999),
        ("AxStringAttr", "CopyStringAttr", 1, 999),
        ("AxCoerceValueToString", "CoerceAxValueToString", 1, 999),
        ("CopyFocusedWindowIdPacked", "CopyFocusedWindowId", 1, 999),
        # 输入域
        ("PostKeyEventGlobalByName", "PostKeyEventGlobal", 1, 999),
        ("ModifiersForString", "ParseModifierFlags", 1, 999),
        ("CollectWindowTextPreviewEq", "CollectWindowTextPreview", 1, 999),
        # 焦点/世代
        ("EpochDiscard", "DiscardCaptureEpoch", 1, 999),
        ("EpochMarkDelivered", "MarkCaptureEpochDelivered", 1, 999),
        ("FocusFrontmostPid", "ReadFrontmostPid", 1, 999),
        ("FocusGuardRestoreFrontmostEq", "FocusGuardRestoreFrontmost", 1, 999),
        # PiP 栈管理/回调
        ("PipStackContainsCtl", "PipStackContains", 1, 999),
        ("PipStackRemoveCtl", "PipStackRemove", 1, 999),
        ("PipStackPromoteImmediatelyUnlocked", "PipStackPromoteImmediately", 1, 999),
        ("PipDisplayLinkCallback", "DisplayLinkCallback", 1, 999),
        ("PipInteractionEventTapCallback", "PipInteractionEventCallback", 1, 999),
        ("PipStopAllPanelsOnUI", "PipStopAllPanels", 1, 999),
        ("PipGroupIsActiveStr", "PipGroupIsActive", 1, 999),
        ("PipClearTargetDismissalsForGroupStr", "PipClearTargetDismissalsForGroup", 1, 999),
        ("PipFindPanelForVerifiedUnlocked", "PipFindPanelForVerifiedPresentation", 1, 999),
        ("PipIsTargetDismissedUnlocked", "PipIsTargetDismissed", 1, 999),
        # promise/诊断/投影族
        ("PromiseBool", "ResolvedBoolPromise", 50, 999),
        ("DroraRectToArray", "BoundsToJs", 1, 999),
        ("DroraBeginOutcomeToJs", "BeginOutcomeToJs", 1, 999),
        ("DroraEndOutcomeToJs", "EndOutcomeToJs", 1, 999),
        ("DroraEndCaptureDiagnostic", "EndCaptureDiagnostic", 1, 999),
        ("DroraFrameInfoPositiveNumber", "FrameInfoPositiveNumber", 1, 999),
        ("DroraFrameInfoRect", "FrameInfoRect", 1, 999),
        ("DroraTestProjectionRect", "TestProjectionRect", 1, 999),
        ("DroraComputeFrameContentProjection", "ComputeFrameContentProjection", 1, 999),
        ("DroraCopyBgraImageFromSampleBuffer", "CopyBgraImageFromSampleBuffer", 1, 999),
        ("DroraCompleteWindowCapture", "CompleteWindowCapture", 1, 999),
        ("DroraMakeSyntheticActivationClick", "MakeSyntheticActivationClick", 1, 999),
        ("DroraCaptureWindowImageViaSC", "CaptureWindowImageViaSC", 1, 999),
        # ghost_motion 引擎标识符（官方 ghost_motion:: 命名）
        ("GmSpeedAtFraction", "SpeedAtFraction", 1, 999),
        ("GmGlideSecondsPerPoint", "GlideSecondsPerPoint", 1, 999),
        ("GhostSanitizeBadgeText", "SanitizeBadgeText", 1, 999),
        ("MouseModifierFlags", "ModifierFlags", 1, 8),
    ]:
        o.re_sub("R2-%s" % new, r"\b%s\b" % old, new, cmin, cmax)

    # ============================================================ R3 类型官方名
    for old, new, cmin, cmax in [
        ("GmVec2", "Vec2", 1, 40),
        ("GmCubicBezier", "CubicBezier", 1, 999),
        ("GmMotionParams", "MotionParams", 1, 999),
        ("GmCursorMotion", "CursorMotion", 1, 999),
        ("DroraWindowTarget", "WindowTarget", 1, 999),
        ("DroraBeginOutcome", "BeginFocusOutcome", 1, 999),
        ("DroraEndOutcome", "EndFocusOutcome", 1, 999),
        ("DroraMissingSkyLight", "MissingSkyLightSymbols", 1, 999),
        ("DroraAxDiagState", "AxCaptureDiagnosticState", 1, 999),
        ("DroraFrameContentProjection", "FrameContentProjection", 1, 999),
        ("DroraWindowCaptureWaitState", "WindowCaptureWaitState", 1, 999),
    ]:
        o.re_sub("R3-%s" % new, r"\b%s\b" % old, new, cmin, cmax)


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if not argv:
        die("usage: c1-symbols-batch12.py <generate-mac-rebuilt.py> [--check]")
    path = argv[0]
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    if "C1SYM12" in text:
        # 已应用：--check 通过，写入拒绝
        if check:
            print("c1-symbols-batch12: already applied (check OK)")
            sys.exit(0)
        print("c1-symbols-batch12: already applied; refusing to re-apply")
        sys.exit(3)

    o = Ops(text)
    build_ops(o)

    if check:
        print("c1-symbols-batch12: check OK (%d ops)" % len(o.log))
        sys.exit(0)

    with open(path, "w", encoding="utf-8") as f:
        f.write(o.text)
    print("c1-symbols-batch12: applied %d ops" % len(o.log))
    for name, n in o.log:
        print("  %-38s x%d" % (name, n))


if __name__ == "__main__":
    main()
