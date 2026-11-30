#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghost 动画引擎域补丁（2026-11-20 取证）。

对 generate-mac-rebuilt.py 内嵌 C++ 模板插入 5h ghost_motion 动画引擎并改造
5g ghost 状态机的位置写入路径（ghostMove/ghostMoveTarget/ghostClickRipple 后的
连续插值）。共 16 点：

  1   include <uv.h>（泵=uv_timer，官方同构）
  2   引擎结构块插入（GmVec2/GmCubicBezier/GmMotionParams/GmCursorMotion，
      BuildMotionBezier/SpeedAtFraction/GlideSecondsPerPoint/SnapTo/MoveTo/Tick）
  3   GhostGroup 去掉 animating 字段（改由 motion 派生）
  4   GhostGroup 去掉 hasXY/x/y 字段（改存 motion）
  5   GhostPlaceDefaultShown 整体改造：静态放置 → SnapTo(seed)+MoveTo 滑翔
  6   moveTarget 种子块 → 同管线 GhostMotionBeginGlide（shown 保持 false）
  7   ghostHide 增补 GhostStopPumpTimer（uv_timer_stop，动画冻结实测）
  8   GhostGroupObj.animating → motion.moving||motion.settling
  9   GhostGroupObj.x/y → motion.pos（null=未放置）
  10  ghostState 顶层 x/y → default 组 motion.pos
  11  EnsureInit/beginAction/beginActionWithTitle/endAction 四处 animating 赋值删除
  12  EnsureInit 位置重置 → GmCursorMotion()
  13  泵+反馈管线块插入（uv_timer 16ms / StartPumpTimer / StopPumpTimer /
      GhostMotionBeginGlide）
  14  GhostPlaceDefaultShown 两处调用点改传 env（move/ripple）
  15  文件头段注释补 5h
  16  移动路径（move/moveTarget/ripple 成功）接入 StartPumpTimer（在 5/6/13 内）

取证：官方 addon otool -tV 反汇编（ghost_motion 符号族全量）+ 双 addon 时间轴
探针（/tmp/ghost-anim-probe，含 1e-13 级逐 tick 拟合），逐条见
batches/ghost_animation.md。标注：[S]=反汇编/字节逐字；[E]=官方 addon 实测；
[I]=按证据族推断。锚文本以批次 3 合入后的生成器现状为准；assert 失败即
非零退出并打印锚名。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
# 目标生成器：缺省=本脚本所在 batches/ 的上一级（仓库内 generate-mac-rebuilt.py）；
# 显式传参时以参数为准（/tmp 演练副本用）。本脚本自身不改任何其他文件。
TARGET = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / "generate-mac-rebuilt.py"


def die(anchor: str) -> None:
    print(f"[ghost_animation] 锚未命中或计数异常: {anchor}", file=sys.stderr)
    sys.exit(1)


def apply(text: str, old: str, new: str, name: str, count: int = 1, replace_all: bool = False) -> str:
    n = text.count(old)
    want = -1 if replace_all else count
    if replace_all:
        if n == 0:
            die(name)
    elif n != count:
        die(name + f" (count={n}, want={count})")
    print(f"[ghost_animation] 锚 {name}: {n} 处替换")
    return text.replace(old, new) if replace_all else text.replace(old, new, count)


def main() -> None:
    src = TARGET.read_text(encoding="utf-8")
    if "GmCursorMotion" in src:
        print("[ghost_animation] 生成器已含 GmCursorMotion（疑似已打补丁），拒绝重复应用", file=sys.stderr)
        sys.exit(2)

    # ---- 1 include <uv.h> ----
    src = apply(
        src,
        "#include <napi.h>",
        "#include <napi.h>\n#include <uv.h>  // 5h ghost 泵：uv_timer 16ms 驱动 Tick（官方 PumpNSRunLoopTimer 同构）[S]",
        "A1_include_uv",
    )

    # ---- 2 引擎结构块（插在 GhostGroup 之前）----
    ENGINE = r'''// —— 5h ghost_motion 动画引擎（ghostMove/ghostMoveTarget 后的连续插值）——
// 数学与线程模型逐块复刻自官方 ax_native.node 反汇编（2026-11-20 otool -tV
// 取证；行为对照=batches/ghost_animation.md，双 addon 时间轴探针）：
//  - ghost_motion::CubicBezier（Make 0x70c48 / PointAt 0x70dd8 / TangentAt 0x70e38
//    / HeadingAt 0x70e9c / SampleAtDistance 0x70f1c：u=clamp(dist/弧长) 线性映射）
//  - BuildMotionBezier 控制点数学（MoveTo 内联 0x7135c：单位法向把手+弧幅）
//  - SpeedAtFraction 速度钟形（0x7126c：base 前半 300/后半 200、16f²(1-f)² 混入
//    vmax=900、下限 base）+ GlideSecondsPerPoint 中点 256 积分（0x712cc）
//  - 自然时长=弧长×spp；timeScale=max(natural/maxGlide,1)（maxGlide=0.8）
//    [E] glideShortNatural=0.4296859471660036 / glideLongNatural=8.593718943320074
//    与本实现 17 位零差（官方 ghostMotionSelftest 输出对照）
//  - 到达：pos=贝塞尔终点（精确目标）、settle 速度=speed(f)×0.5×(cos h,sin h)；
//    settle 弹簧 x''=-20k·x'-400k·x（k=0.72，欠阻尼 ζ≈0.424），4×1/4 子步
//    半隐式欧拉（Tick 0x71688）
//  - 泵=uv_timer 16ms（PumpNSRunLoopTimer 0x6de38，Tick dt=0.016 常量），
//    move/moveTarget/ripple 成功路径 StartAppKitPumpTimer（uv_timer_start(0,16)
//    +uv_unref），HideGroup 内 uv_timer_stop（0x62d80）→ 动画冻结
struct GmVec2 { double x = 0, y = 0; };
struct GmCubicBezier {
  GmVec2 p0, p1, p2, p3;
  double length = 0;  // [S] 布局：4×Vec2 + 0x40 弧长
  static GmCubicBezier Make(const GmVec2 &a, const GmVec2 &b, const GmVec2 &c, const GmVec2 &d) {
    GmCubicBezier r;
    r.p0 = a; r.p1 = b; r.p2 = c; r.p3 = d;
    // [S] 弧长=参数均匀 32 段折线：t=i/32（i=1..32，钳 1.0）。imm 0x3FA0…=1/32、
    // 种子 i32 对 (1,2)、+4/lane 循环 8 次=32 点（Make 0x70cac-0x70dc0）。
    // [E] move(1000,800) 拟合 L=208.345861713178 与官方曲线零差（cost 5.9e-25）。
    GmVec2 prev = a;
    for (int i = 1; i <= 32; i++) {
      double t = i * 0.03125;
      if (t > 1.0) t = 1.0;
      GmVec2 pt = r.PointAt(t);
      r.length += std::sqrt((pt.x - prev.x) * (pt.x - prev.x) + (pt.y - prev.y) * (pt.y - prev.y));
      prev = pt;
    }
    return r;
  }
  GmVec2 PointAt(double t) const {  // [S] t 钳 [0,1]，标准三次贝塞尔
    if (t > 1.0) t = 1.0;
    if (t < 0.0) t = 0.0;
    double o = 1.0 - t;
    double b0 = o * o * o, b1 = 3 * o * o * t, b2 = 3 * o * t * t, b3 = t * t * t;
    GmVec2 r;
    r.x = b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x;
    r.y = b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y;
    return r;
  }
  GmVec2 TangentAt(double t) const {  // [S] 3(1-t)²(P1-P0)+6(1-t)t(P2-P1)+3t²(P3-P2)
    if (t > 1.0) t = 1.0;
    if (t < 0.0) t = 0.0;
    double o = 1.0 - t;
    GmVec2 r;
    r.x = 3 * o * o * (p1.x - p0.x) + 6 * o * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
    r.y = 3 * o * o * (p1.y - p0.y) + 6 * o * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
    return r;
  }
  double HeadingAt(double t) const {  // [S] atan2(切向 y, 切向 x)
    GmVec2 v = TangentAt(t);
    return std::atan2(v.y, v.x);
  }
  void SampleAtDistance(double d, GmVec2 *pos, double *heading) const {
    // [S] 0x70f1c：弧长<=0 退化分支 pos=P3、heading=HeadingAt(0)；否则
    // u=clamp(d/弧长) 后 PointAt/HeadingAt（线性映射，非真实弧长重参数化）
    if (length <= 0) {
      *pos = p3;
      *heading = HeadingAt(0);
      return;
    }
    double u = d / length;
    if (u > 1.0) u = 1.0;
    if (u < 0.0) u = 0.0;
    *pos = PointAt(u);
    *heading = HeadingAt(u);
  }
};
struct GmMotionParams {  // [S] MotionParams 全局常量表 __const 0xa50a0 逐字段
  double handleA = 0.3;      // 0x00 出发侧把手分数
  double handleB = 0.3;      // 0x08 到达侧把手分数
  double curveAmount = 0.25; // 0x10 弧强度（dist×c）
  double curveBias = 0.0;    // 0x18 弧偏置 → t=(bias+1)/2，amp1=(1-0.5t)m、amp2=(0.5+0.5t)m
  double settleK = 0.72;     // 0x20 settle 弹簧系数（-20k 阻尼 / -400k 刚度）
  double vmax = 900.0;       // 0x28 钟形峰值速度 px/s
  double base1 = 300.0;      // 0x30 前半程基速
  double base2 = 200.0;      // 0x38 后半程基速
  double maxGlide = 0.8;     // 0x40 滑翔时长上限 s
};
static const GmMotionParams kGmMotionParams;
static double GmSpeedAtFraction(double f, const GmMotionParams &p) {
  // [S] 0x7126c：f 钳 [0,1]；base=f<0.5?base1:base2；v=base+(vmax-base)·16f²(1-f)²；
  // 下限 base。[E] 全滑翔曲线逐 tick 1e-6 内吻合。
  if (f > 1.0) f = 1.0;
  if (f < 0.0) f = 0.0;
  double base = f < 0.5 ? p.base1 : p.base2;
  double bell = 16.0 * f * f * (1.0 - f) * (1.0 - f);
  double v = base + (p.vmax - base) * bell;
  return v < base ? base : v;
}
static double GmGlideSecondsPerPoint(const GmMotionParams &p) {
  // [S] 0x712cc：256 段中点法 ∫₀¹ df/speed(f)（(i+0.5)/256 采样、除 256）
  // [E] 与官方自检 17 位零差（0.42968594716600361 / 8.5937189433200736）
  double s = 0;
  for (int i = 0; i < 256; i++) s += 1.0 / GmSpeedAtFraction((i + 0.5) / 256.0, p);
  return s / 256.0;
}
struct GmCursorMotion {  // [S] 布局=官方 CursorMotion（偏移注释对应官方）
  bool hasPos = false;              // +0x00
  GmVec2 pos;                       // +0x08 当前位置（ghostState x/y 源）
  double heading = 0;               // +0x18
  GmCubicBezier path;               // +0x20
  bool moving = false;              // +0x68 滑翔中
  double progress = 0;              // +0x70 已走弧长 px
  double timeScale = 1;             // +0x78 速度倍率=max(natural/maxGlide,1)
  bool settling = false;            // +0x80 到达后弹簧期
  GmVec2 springDelta;               // +0x88 弹簧位移
  GmVec2 springVel;                 // +0x98 弹簧速度
  GmVec2 springBase;                // +0xa8 弹簧锚点=到达点
  double baseHeading = 0;           // +0xb8 MoveTo 第 3 参（-3π/4）
  void SnapTo(double x, double y, double h) {
    // [S] 0x71654：pos=(x,y)、heading=h、hasPos=1、moving→0、progress=0、
    // timeScale=1（常量对 (0.0,1.0) @0xa5050）、settling=0
    pos.x = x; pos.y = y;
    heading = h;
    hasPos = true;
    moving = false;
    progress = 0;
    timeScale = 1;
    settling = false;
  }
  void MoveTo(double x, double y, double h, const GmMotionParams &p) {
    // [S] 0x7135c：从当前 pos 建贝塞尔（BuildMotionBezier 内联）：
    //  dist=max(1,|Δ|)；n=单位法向；m=dist×curveAmount；t=(bias+1)/2；
    //  P1=pos+Δ×handleA+n×(1-0.5t)m；P2=to-Δ×handleB+n×(0.5+0.5t)m；
    //  弧长=Make 折线；moving=1（保持已置位）；progress=0；
    //  timeScale=maxGlide>0 ? max(natural/maxGlide,1) : 1（fmaxnm）；
    //  settling=0；baseHeading=h。
    // [E] move(1000,800) 与微距 move(618,514) 全曲线逐 tick 复现（1e-6/1e-13）。
    double dx = x - pos.x, dy = y - pos.y;
    double dist = std::sqrt(dx * dx + dy * dy);
    if (dist < 1.0) dist = 1.0;
    double nx = -dy / dist, ny = dx / dist;
    double m = dist * p.curveAmount;
    double t = (p.curveBias + 1.0) * 0.5;
    double amp1 = (1.0 - 0.5 * t) * m;
    double amp2 = m * (1.0 - (1.0 - t) * 0.5);
    GmVec2 p1, p2, p3;
    p1.x = pos.x + dx * p.handleA + nx * amp1;
    p1.y = pos.y + dy * p.handleA + ny * amp1;
    p2.x = x - dx * p.handleB + nx * amp2;
    p2.y = y - dy * p.handleB + ny * amp2;
    p3.x = x; p3.y = y;
    path = GmCubicBezier::Make(pos, p1, p2, p3);
    moving = true;
    progress = 0;
    double natural = path.length * GmGlideSecondsPerPoint(p);
    timeScale = p.maxGlide > 0 ? std::max(natural / p.maxGlide, 1.0) : 1.0;
    settling = false;
    baseHeading = h;
  }
  void Tick(double dt, const GmMotionParams &p) {
    // [S] 0x71688：dt<0→0；moving：f=clamp(progress/L)（L=max(弧长,1)），
    //  progress+=dt×timeScale×speed(f)；到/未到各取样；到达转 settle
    //  （速度=speed(f)×0.5，d9×d8(0.5)，不含 timeScale）；settling：4×(dt/4)
    //  子步半隐式欧拉，heading:=baseHeading，阈值内回锚。
    if (dt < 0) dt = 0;
    if (moving) {
      double L = path.length;
      if (L < 1.0) L = 1.0;
      double f = progress / L;
      if (f > 1.0) f = 1.0;
      if (f < 0.0) f = 0.0;
      double speed = GmSpeedAtFraction(f, p);
      progress += dt * timeScale * speed;
      if (progress >= L) {
        GmVec2 end;
        double h;
        path.SampleAtDistance(progress, &end, &h);
        pos = end;  // [E] 到达即精确目标（move(1000,800) 904ms 后逐位 1000,800）
        heading = h;
        moving = false;
        progress = 0;
        settling = true;
        springBase = end;
        springDelta.x = 0; springDelta.y = 0;
        double v0 = speed * 0.5;
        springVel.x = v0 * std::cos(h);
        springVel.y = v0 * std::sin(h);
      } else {
        GmVec2 pt;
        double hh;
        path.SampleAtDistance(progress, &pt, &hh);
        pos = pt;
        heading = hh;
      }
    } else if (settling) {
      double q = dt * 0.25;
      double kDamp = -20.0 * p.settleK;    // [S] fmov #-20 ×0.72=-14.4
      double kStiff = -400.0 * p.settleK;  // [S] imm 0xC079000000000000=-400 ×0.72=-288
      for (int i = 0; i < 4; i++) {  // [S] 4 子步：a 先算、vel 先更、delta 用新 vel
        double ax = kDamp * springVel.x + kStiff * springDelta.x;
        double ay = kDamp * springVel.y + kStiff * springDelta.y;
        springVel.x += ax * q;
        springVel.y += ay * q;
        springDelta.x += springVel.x * q;
        springDelta.y += springVel.y * q;
      }
      pos.x = springBase.x + springDelta.x;
      pos.y = springBase.y + springDelta.y;
      heading = baseHeading;
      double vmag = std::sqrt(springVel.x * springVel.x + springVel.y * springVel.y);
      double dmag = std::sqrt(springDelta.x * springDelta.x + springDelta.y * springDelta.y);
      // [E] 终止阈值行为实测：|vel|<3.0 且 |delta|<0.3（三场景 45/56/35 步逐位复现，
      // 终止时模型 |vel|∈{2.94,2.84,2.45}、前一 tick∈{4.13,4.64,3.61}，窗口
      // (2.94,3.61]）。二进制常量 0xa5170=(2.0,0.3) 与实测不符——取行为值 3.0，
      // 详见 batches/ghost_animation.md 限制清单第 1 条。
      if (vmag < 3.0 && dmag < 0.3) {
        pos = springBase;
        settling = false;
      }
    }
  }
};
'''
    src = apply(src, "struct GhostGroup {", ENGINE + "struct GhostGroup {", "A2_engine_insert")

    # ---- 3/4 GhostGroup 字段 ----
    src = apply(
        src,
        "  bool pendingRipple = false, placed = false, animating = false;",
        "  bool pendingRipple = false, placed = false;  // animating 改由 motion 派生（官方组态=moving||settling）",
        "A3_flags",
    )
    src = apply(
        src,
        "  bool hasXY = false; double x = 0, y = 0;",
        "  GmCursorMotion motion;  // [S] 官方 GhostGroup+0x50 起内嵌 CursorMotion（x/y/animating 源）",
        "A4_xy",
    )

    # ---- 5 GhostPlaceDefaultShown 整体改造 ----
    OLD_PLACE = r'''static void GhostPlaceDefaultShown(double tx, double ty) {
  // [E] move/ripple 显形态（r6 f_after_move、r10 ripple）：shown/idle/occl/fb=1、
  // placed/animating=true、scr=ScreenIndexForPoint、windowOrderedIn=true（由调用方置位）。
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = true;
  g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
  g.pendingRipple = false; g.placed = true; g.animating = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  if (!g.hasXY) {
    // [E] 首次放置 snap=target-(140,140)（move(300,300)→(160,160)、move(1000,800)→(860,660)、
    // moveTarget(400,400,…)→(260,260)、init 后首 move(500,500)→(360,360) 四证）；
    // 越界钳 frame±2（move(-50,-50)→(2,2)）；其后调用保留旧值（官方滑翔期即时读数=旧位，
    // r7 b0 / r2 move2；收敛动画不可复刻→batches/ghost.md 限制清单）。
    double sx = tx - 140.0, sy = ty - 140.0;
    const GhostFrame *f = g_ghostFrames.empty() ? nullptr : &g_ghostFrames[(size_t)g.screenIdx];
    if (f != nullptr) {
      if (sx < f->x + 2) sx = f->x + 2;
      if (sy < f->y + 2) sy = f->y + 2;
      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;
      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;
    }
    g.hasXY = true; g.x = sx; g.y = sy;
  }
}'''
    NEW_PLACE = r'''static void GhostPlaceDefaultShown(Napi::Env env, double tx, double ty) {
  // [E] move/ripple 显形态（r6 f_after_move、r10 ripple）：shown/idle/occl/fb=1、
  // placed=true、scr=ScreenIndexForPoint、windowOrderedIn=true（由调用方置位）。
  // 位置不再静态写入：官方 BeginDirectFeedback（0x63674）为
  // !hasPos→SeedPosition+SnapTo(seed)→MoveTo(target)→StartAppKitPumpTimer，
  // 之后 x/y 由 16ms 泵 Tick 连续插值收敛至目标（animating=moving||settling）。
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = true;
  g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
  g.pendingRipple = false; g.placed = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  GhostMotionBeginGlide(env, g, tx, ty);
}'''
    src = apply(src, OLD_PLACE, NEW_PLACE, "A5_place_fn")

    # ---- 6 moveTarget 种子块 → 同管线 ----
    OLD_MT = r'''  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false;
  g.idleAlpha = 1; g.occlusionAlpha = 0; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = true; g.animating = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  if (!g.hasXY) {
    double sx = tx - 140.0, sy = ty - 140.0;  // [E] 同 move 的首放 snap（260,260 证）
    const GhostFrame *f = g_ghostFrames.empty() ? nullptr : &g_ghostFrames[(size_t)g.screenIdx];
    if (f != nullptr) {
      if (sx < f->x + 2) sx = f->x + 2;
      if (sy < f->y + 2) sy = f->y + 2;
      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;
      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;
    }
    g.hasXY = true; g.x = sx; g.y = sy;
  }'''
    NEW_MT = r'''  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false;
  g.idleAlpha = 1; g.occlusionAlpha = 0; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = true;
  g.screenIdx = GhostScreenIndexForPoint(tx, ty);
  // [E] mtg 探针：moveTarget 与 move 同管线滑翔收敛（moveTarget(1000,800,1,0) 后
  // 50ms 读数与 move(1000,800) 曲线 tick4 逐位一致、1200ms 精确 (1000,800)、
  // animating true→false；shown 保持 false——r5 mt2）。
  GhostMotionBeginGlide(info.Env(), g, tx, ty);'''
    src = apply(src, OLD_MT, NEW_MT, "A6_moveTarget")

    # ---- 7 ghostHide 停泵 ----
    src = apply(
        src,
        "  g_ghostOrdered = false;\n  return Napi::Boolean::New(info.Env(), true);",
        "  g_ghostOrdered = false;\n  GhostStopPumpTimer();  // [S] HideGroup 内 uv_timer_stop（0x62d80）：动画冻结\n"
        "  // [E] move 后 100ms hide，1200ms 读数=冻结位、animating 仍 true（hideMidGlide 探针）\n"
        "  return Napi::Boolean::New(info.Env(), true);",
        "A7_hide_stop",
    )

    # ---- 8/9 GhostGroupObj animating 与 x/y ----
    src = apply(
        src,
        '  o.Set("animating", Napi::Boolean::New(env, g.animating));',
        '  o.Set("animating", Napi::Boolean::New(env, g.motion.moving || g.motion.settling));\n'
        '  // [E] animating=moving||settling（泵条件同式）：滑翔/弹簧期 true，收敛或冻结保持当前值',
        "A8_obj_anim",
    )
    src = apply(
        src,
        '  o.Set("x", g.hasXY ? (Napi::Value)Napi::Number::New(env, g.x) : (Napi::Value)env.Null());\n'
        '  o.Set("y", g.hasXY ? (Napi::Value)Napi::Number::New(env, g.y) : (Napi::Value)env.Null());',
        '  o.Set("x", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.x) : (Napi::Value)env.Null());\n'
        '  o.Set("y", g.motion.hasPos ? (Napi::Value)Napi::Number::New(env, g.motion.pos.y) : (Napi::Value)env.Null());',
        "A9_obj_xy",
    )

    # ---- 10 ghostState 顶层 x/y ----
    src = apply(
        src,
        '  r.Set("x", def && def->hasXY ? (Napi::Value)Napi::Number::New(env, def->x) : (Napi::Value)env.Null());\n'
        '  r.Set("y", def && def->hasXY ? (Napi::Value)Napi::Number::New(env, def->y) : (Napi::Value)env.Null());',
        '  r.Set("x", def && def->motion.hasPos ? (Napi::Value)Napi::Number::New(env, def->motion.pos.x) : (Napi::Value)env.Null());\n'
        '  r.Set("y", def && def->motion.hasPos ? (Napi::Value)Napi::Number::New(env, def->motion.pos.y) : (Napi::Value)env.Null());',
        "A10_state_xy",
    )

    # ---- 11 四处 animating=false 赋值删除（EnsureInit/begin/bat/end）----
    src = apply(
        src,
        "  g.pendingRipple = false; g.placed = false; g.animating = false;",
        "  g.pendingRipple = false; g.placed = false;",
        "A11_anim_false_x4",
        replace_all=True,
    )

    # ---- 12 EnsureInit 位置重置 ----
    src = apply(
        src,
        "  g.hasXY = false; g.x = 0; g.y = 0;",
        "  g.motion = GmCursorMotion();  // 位置/滑翔态归零（hasPos=false→x/y null）",
        "A12_init_motion",
    )

    # ---- 13 泵+反馈管线块（插在 GhostEnsureInit 之前）----
    PUMP = r'''// —— 5h 泵与反馈管线 ——
// [S] 官方线程模型（非 std::thread/dispatch_source）：EnsureAppKitPump（0x5cefc）
// 在 uv_default_loop 挂 uv_prepare（NSApp 事件排空）+ 定时器；StartAppKitPumpTimer
// （0x5d0c8）uv_timer_start(cb, timeout=0, repeat=16ms) + uv_unref，已有运行位则跳过；
// PumpNSRunLoopTimer（0x6de38）= PumpNSRunLoop + 每组（moving||settling）
// CursorMotion::Tick(dt=0.016 常量) + AttachGroupToScreen/UpdateGroupLayout
// （NSWindow 渲染层——自建不建窗口，省略；ghostState 不可观测差）。
// Tick 与 NAPI 调用同在 JS 线程（uv loop 串行），无锁。
static uv_timer_t g_ghostPumpTimer;
static bool g_ghostPumpInited = false;
static bool g_ghostPumpRunning = false;
static void GhostPumpTick(uv_timer_t *) {
  for (auto &kv : g_ghostGroups) {
    GmCursorMotion &m = kv.second.motion;
    if (m.moving || m.settling) m.Tick(0.016, kGmMotionParams);
  }
}
static void GhostStartPumpTimer(Napi::Env env) {
  if (!g_ghostPumpInited) {
    uv_loop_t *loop = nullptr;
    if (napi_get_uv_event_loop(env, &loop) != napi_ok || loop == nullptr) return;
    uv_timer_init(loop, &g_ghostPumpTimer);
    uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostPumpTimer));  // [S] 官方 uv_unref（不阻进程退出）
    g_ghostPumpInited = true;
  }
  if (g_ghostPumpRunning) return;  // [S] 已运行不重启（16ms 相位保持，0x5d0d4 短路）
  uv_timer_start(&g_ghostPumpTimer, GhostPumpTick, 0, 16);
  g_ghostPumpRunning = true;
}
static void GhostStopPumpTimer() {
  if (g_ghostPumpRunning) {
    uv_timer_stop(&g_ghostPumpTimer);
    g_ghostPumpRunning = false;
  }
}
static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {
  // [S] BeginDirectFeedback（0x63674）/BeginTrackedFeedback（0x6071c）共同管线：
  // !hasPos → SeedPosition+SnapTo(seed, -3π/4)；随后 MoveTo(target, -3π/4)；
  // StartAppKitPumpTimer。首放 seed=target-(140,140)+frame±2 钳制（[E] 批次3 四证）；
  // -3π/4 = 官方 imm 0xC002D97C7F3321D2（仅入 baseHeading 渲染朝向，不影响位置数学）。
  if (!g.motion.hasPos) {
    double sx = tx - 140.0, sy = ty - 140.0;
    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())
                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;
    if (f != nullptr) {
      if (sx < f->x + 2) sx = f->x + 2;
      if (sy < f->y + 2) sy = f->y + 2;
      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;
      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;
    }
    g.motion.SnapTo(sx, sy, -2.356194490192345);
  }
  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);
  GhostStartPumpTimer(env);
}
'''
    src = apply(src, "static void GhostEnsureInit() {", PUMP + "static void GhostEnsureInit() {", "A13_pump_insert")

    # ---- 14 两处调用点传 env ----
    src = apply(
        src,
        "GhostPlaceDefaultShown(tx, ty);",
        "GhostPlaceDefaultShown(info.Env(), tx, ty);",
        "A14_callsite_env",
        replace_all=True,
    )

    # ---- 15 文件头段注释 ----
    src = apply(
        src,
        "// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / 5g ghost 状态机）。",
        "// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / 5g ghost 状态机 / 5h ghost_motion 动画引擎）。",
        "A15_header",
    )

    # ---- 16 收尾校验 ----
    if "GmCursorMotion" not in src or "GhostPumpTick" not in src:
        die("A16_final_check")
    for bad in ("g.animating", "g.hasXY", "def->hasXY", "g.x = sx"):
        if bad in src:
            die("A16_residual_" + bad)

    TARGET.write_text(src, encoding="utf-8")
    print(f"[ghost_animation] 完成：{TARGET}（16 点全部命中）")


if __name__ == "__main__":
    main()
