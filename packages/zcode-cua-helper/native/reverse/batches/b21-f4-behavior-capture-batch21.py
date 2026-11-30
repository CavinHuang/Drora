#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""F4 行为可能面域收口批（批次 21，2026-11-23）——b21-f4-behavior-capture-batch21.py

任务=迁移施工4·F4 行为可能面域：arc 两对 4 枚+merged 数据流/签名重排 3 枚=7 枚
实名清零（账簿 arc 桶 4 行+merged 桶 3 行）。改动面=生成器（主目标已全域
-fobjc-arc——binding.gyp 本批零改动）：
  ① PB01/PA02 pip_window.mm 同步机制+块捕获/池壳：
     PipRunOnMainSync 双形态（#if DRORA_PIP_HOST_HELPER/node dispatch_async+
     group_wait 2s 超时承载）退役→官方 0x83650 同文单形态（isMainThread?直调:
     dispatch_sync(main)）——可达调用面实测恒主线程（pip C 面=JS 线程；ghost
     gu-cabi 消费面=主线程；bg worker 发布链经 dispatch_async(main) 死信/泵缝
     不落本函数；VerifiedPipStartWorker Execute 纯 CG 面不调用），离主分支=
     不可达死码（官方二进制本函数零调用点同形）。块捕获=block@32+byref@40 →
     copy ea8_32b40r@0x90b10/destroy ea8_32s40r@0x90b4c（[T] 探针
     /tmp/batch21-f4/probe/probe_b.mm 同名形复现）。ghost TU 副本经
     _integ_cabi_ghost_gate 单一真源自动同文。
     releaseVerifiedCaptureResourcesOffMain 空块→官方 0x7ff24 形：三强捕获
     （cfg/filter/win，(void) 持有至块析构=utility 队列离主释放语义承载——
     旧形主线程作用域尾释放）+空 @autoreleasepool 池壳（PoolPush→PoolPop）→
     copy/destroy ea8_32s40s48s@0x7ff38/0x7ff68（[T] probe_a.mm 同名形复现）。
  ② GS03/GC04/GG05/GB06 ghost_cursor.mm merged 三枚：
     ghost_geometry::SeedPosition@0x724e8（T，232B）签名重排（官方带 frames 参
     +双出参，我方旧形内联读全局）——顶层面 namespace 插入（匿名 ns 暂闭/复开）；
     CurrentDisplayFrames()@0x6e9a0（t，328B）值返形（官方每次现收
     CGGetActiveDisplayList+CGDisplayBounds，我方旧形全局写形）——used 防内联
     消除；BeginDirectFeedback(GhostGroup&,double,double,bool)@0x63674（t，528B）
     拆分收口（旧 GhostMotionBeginGlide 一对二承载）——used 防单调用点内联消除
     （RenewActivityLease@0x5eeb4 先例），env 形计时器位留在包装层（官方
     0x637f0/0x63810 uv_timer_start 内联位的宿主面差异）。
行为面（E2E 门见同名 md）：块捕获集/池壳释放时机/同步机制/DisplayFrame 数据流
四面全部受控 E2E 复跑（arcP1 §五门 a/c/d/e+ghostbg 门 b/c+NSZombie+arcP2 注入例
+merged3）；SessionStrokeForFill 8bit 舍入面=xuming §六.6 终裁有意不改，本批不触。
用法：
  python3 b21-f4-behavior-capture-batch21.py <generate-mac-rebuilt.py>   # 应用
  python3 b21-f4-behavior-capture-batch21.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验证记录见 batches/b21-f4-behavior-capture-batch21.md。
"""

import json
import os
import sys

SENTINEL = "[F4B21-APPLIED]"
OPS_META = json.loads(r"""[
 {
  "id": "PB01-PipRunOnMainSync官方同文单形态",
  "old": "#if defined(DRORA_PIP_HOST_HELPER)\n  if ([NSThread isMainThread]) return block() ? true : false;\n  __block bool ok = false;\n  dispatch_sync(dispatch_get_main_queue(), ^{ ok = block(); });\n  return ok;\n#else\n  if ([NSThread isMainThread]) return block();  // 已在宿主主线程（JS 调用线程）直接执行\n  dispatch_group_t grp = dispatch_group_create();\n  dispatch_group_enter(grp);\n  __block bool ok = false;\n  dispatch_async(dispatch_get_main_queue(), ^{\n    try { ok = block(); } catch (...) { ok = false; }  // [S] b1-compiler-batch11 同 P4 配方\n    dispatch_group_leave(grp);\n  });\n  if (dispatch_group_wait(grp, dispatch_time(DISPATCH_TIME_NOW, (int64_t)2 * NSEC_PER_SEC)) != 0)\n    return false;  // 无泵宿主：主队列死信（block 迟到执行的读写竞争可容忍，结果已丢弃）\n  return ok;\n#endif",
  "new": "  // [S/F4-b21] 官方 0x83650 同形收口（isMainThread?直调:dispatch_sync(main)）：\n  // node 双形态（dispatch_async+group_wait 2s 超时承载）退役——可达调用面实测\n  // 恒主线程（pip C 面=JS 线程直调；ghost gu-cabi 消费面=主线程，bg worker 发布\n  // 链经 dispatch_async(main) 死信/泵缝不落本函数，VerifiedPipStartWorker Execute\n  // 纯 CG 面不调用），离主分支为不可达死码（官方二进制本函数零调用点同形——\n  // 仅块 helper 存留）。块捕获=block@32+byref@40：官方 copy ea8_32b40r@0x90b10/\n  // destroy ea8_32s40r@0x90b4c（[T] 探针 /tmp/batch21-f4/probe/probe_b.mm 同名形\n  // 复现）。旧 try/catch 仅在离主支——直调支异常语义两形态逐字同（受控 E2E\n  // arcP2 注入例对照）。\n  if ([NSThread isMainThread]) return block() ? true : false;\n  __block bool ok = false;\n  dispatch_sync(dispatch_get_main_queue(), ^{ ok = block(); });\n  return ok;"
 },
 {
  "id": "PB01b-双形态注释段收口",
  "old": "// 双形态以编译开关承载：-DDRORA_PIP_HOST_HELPER（需 gyp 注 -D，本批不动 gyp）\n// 编译官方 helper 形态（未来 helper 宿主迁移/形态取证）；默认编译 node 形态\n// （本仓构建零行为差）。两形态在 node 直调矩阵下行为一致：JS 调用线程=宿主\n// 主线程 → 均走直调分支（[E] probe-matrix 双 addon 对照）。",
  "new": "// [S/F4-b21] 形态收口：双编译开关退役，落地官方同文单形态（下方）——可达\n// 调用面全恒主线程（直调分支，JS 调用线程=宿主主线程，[E] probe-matrix 双\n// addon 对照）；bg worker 发布链经 dispatch_async(main) 死信/泵缝不落本函数，\n// VerifiedPipStartWorker Execute 纯 CG 面不调用（pip_window.mm 现文注释在案）。\n// 离主分支=不可达死码（官方二进制本函数零调用点同形）。"
 },
 {
  "id": "PA02-releaseVerified块捕获三强+池壳",
  "old": "  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n  });",
  "new": "  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{\n    @autoreleasepool {  // [S/F4-b21] 官方块 invoke 0x7ff24=PoolPush→PoolPop 空池壳\n      // [S/F4-b21] 三强捕获持有至块析构=官方 copy/destroy ea8_32s40s48s\n      // （0x7ff38/0x7ff68，objc_retain×3/objc_release×3——[T] 探针\n      // /tmp/batch21-f4/probe/probe_a.mm 同名形复现）：AppKit/SCK 三元离主释放\n      // 语义承载位（旧空块形=主线程作用域尾释放，官方=utility 队列块析构时\n      // 释放）。(void) 强制捕获=「持有即释放责任」形（体内零调用，invoke 仅池壳）。\n      (void)cfg; (void)filter; (void)win;\n    }\n  });"
 },
 {
  "id": "GS03-ghost_geometry::SeedPosition顶层面插入",
  "old": "static void GhostCollectFrames() {",
  "new": "}  // —— [F4-b21] 匿名 ns 暂闭：ghost_geometry 顶层面插入位（官方 0x724e8 T 形）——\nnamespace ghost_geometry {\n// [S/F4-b21] 官方 ghost_geometry::SeedPosition@0x724e8（T，232B）签名重排收口\n// （xuming-batch13 §六.6 merged「官方带 frames 参，我方读全局」登记）：帧由\n// 调用方传入（const DisplayFrame*；nullptr 容忍=官方 0x63750 负索引→无帧分支形）\n// +双出参；体内数学=旧 GhostMotionBeginGlide 内联逐字（seed=target-(140,140)+\n// frame±2 钳制，[E] 批次3 四证）。\nstruct DisplayFrame { double x, y, w, h; };\nvoid SeedPosition(double tx, double ty, const DisplayFrame *frame, double *outX, double *outY) {\n  double sx = tx - 140.0, sy = ty - 140.0;\n  if (frame != nullptr) {\n    if (sx < frame->x + 2) sx = frame->x + 2;\n    if (sy < frame->y + 2) sy = frame->y + 2;\n    if (sx > frame->x + frame->w - 2) sx = frame->x + frame->w - 2;\n    if (sy > frame->y + frame->h - 2) sy = frame->y + frame->h - 2;\n  }\n  *outX = sx;\n  *outY = sy;\n}\n}  // namespace ghost_geometry\nnamespace {  // —— [F4-b21] 匿名 ns 复开 ——\nstatic void GhostCollectFrames() {"
 },
 {
  "id": "GC04-CurrentDisplayFrames值返形+BeginDirectFeedback前置声明",
  "old": "static int GhostScreenIndexForPoint(double x, double y) {",
  "new": "__attribute__((used))  // [S/F4-b21] 官方 (anonymous namespace)::CurrentDisplayFrames()@0x6e9a0（t 328B）值返形收口（xuming §六.6「全局写形 vs 值返」登记）；used 防单调用点内联消除（RenewActivityLease@0x5eeb4 先例）\nstatic std::vector<GhostFrame> CurrentDisplayFrames() {\n  // [S] 官方数据流=每次现收（CGGetActiveDisplayList+CGDisplayBounds——官方体\n  // 0x6e9a0 实测含 push_back 外联调用 0x62368）；收集数学与 GhostCollectFrames\n  // 同源逐字，元素型 GhostFrame=既定异名承载（官方 ghost_geometry::DisplayFrame\n  // ——SeedPosition 签名面已按官方型落地，向量元素型维持异名=最小面改动）。\n  std::vector<GhostFrame> frames;\n  uint32_t ids[16] = {0};\n  uint32_t count = 0;\n  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return frames;\n  for (uint32_t i = 0; i < count; i++) {  // CGGetActiveDisplayList 首位=主屏\n    CGRect rb = CGDisplayBounds(ids[i]);\n    GhostFrame f = {rb.origin.x, rb.origin.y, rb.size.width, rb.size.height};\n    frames.push_back(f);\n  }\n  return frames;\n}\n// [S/F4-b21] 官方 BeginDirectFeedback@0x63674 前置声明（定义在 GhostMotionBeginGlide\n// 后——EnsureGhostInit 前置声明 18275 行后可见序）；env 形包装层先调用后定义。\nstatic void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple);\nstatic int GhostScreenIndexForPoint(double x, double y) {"
 },
 {
  "id": "GG05-GhostMotionBeginGlide包装化",
  "old": "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {\n  // [S] BeginDirectFeedback（0x63674）/BeginTrackedFeedback（0x6071c）共同管线：\n  // !hasPos → SeedPosition+SnapTo(seed, -3π/4)；随后 MoveTo(target, -3π/4)；\n  // StartAppKitPumpTimer。首放 seed=target-(140,140)+frame±2 钳制（[E] 批次3 四证）；\n  // -3π/4 = 官方 imm 0xC002D97C7F3321D2（仅入 baseHeading 渲染朝向，不影响位置数学）。\n  if (!g.motion.hasPos) {\n    double sx = tx - 140.0, sy = ty - 140.0;\n    const GhostFrame *f = (!g_ghostFrames.empty() && (size_t)g.screenIdx < g_ghostFrames.size())\n                              ? &g_ghostFrames[(size_t)g.screenIdx] : nullptr;\n    if (f != nullptr) {\n      if (sx < f->x + 2) sx = f->x + 2;\n      if (sy < f->y + 2) sy = f->y + 2;\n      if (sx > f->x + f->w - 2) sx = f->x + f->w - 2;\n      if (sy > f->y + f->h - 2) sy = f->y + f->h - 2;\n    }\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);\n  // [S] BeginDirectFeedback 0x637cc-0x637d4 / BeginTrackedFeedback\n  // 0x608a0-0x608a8：MoveTo 后同步 AttachGroupToScreen+UpdateGroupLayout\n  // （先于泵起；批次10 前我方延迟到首泵拍挂树）。[E] 本批：同步挂树使\n  // keyPulse 等显式动画在首拍 commit 前已在层树内——否则动画加于离树子树，\n  // 首拍 attach+commit 即被清（move(450,450)+beginAction 竞态实测，\n  // move(1000,800) 偶存＝竞态窗口）。\n  AttachGroupToScreen(g);\n  UpdateGroupLayout(g);\n  GhostStartPumpTimer(env);\n}",
  "new": "static void GhostMotionBeginGlide(Napi::Env env, GhostGroup &g, double tx, double ty) {\n  // [S/F4-b21] 官方拆分形收口（xuming §六.6「一对二」登记）：管线本体入\n  // BeginDirectFeedback(GhostGroup&,double,double,bool)@0x63674（下方定义，used\n  // 防内联消除）；本函数保留 env 形包装——GhostStartPumpTimer(env)=node 宿主\n  // 计时器位（官方 BeginDirectFeedback 0x637f0/0x63810 uv_timer_start 内联位的\n  // 宿主面差异，随包装层承载；调用面/调用序零改动：seed→SnapTo→MoveTo→\n  // Attach→Update→PumpTimer，[E] move(450,450)+beginAction 竞态实证序保持）。\n  BeginDirectFeedback(g, tx, ty, false);\n  GhostStartPumpTimer(env);\n}"
 },
 {
  "id": "GB06-BeginDirectFeedback定义插入",
  "old": "static void EnsureGhostInit() {",
  "new": "__attribute__((used))  // [S/F4-b21] 官方 (anonymous namespace)::BeginDirectFeedback(GhostGroup&,double,double,bool)@0x63674（t 528B）拆分收口；used 防单调用点内联消除（RenewActivityLease@0x5eeb4 先例）\nstatic void BeginDirectFeedback(GhostGroup &g, double tx, double ty, bool ripple) {\n  // [S] 官方管线（0x63674 逐位）：EnsureGhostInit → !hasPos：CurrentDisplayFrames()\n  // 值返现收 → 点入帧选帧 → ghost_geometry::SeedPosition(帧参) → SnapTo(-3π/4) →\n  // MoveTo(target,-3π/4) → AttachGroupToScreen+UpdateGroupLayout → ripple 尾\n  // GhostClickRippleInternal。选帧=GhostScreenIndexForPoint 同型（点入帧命中；\n  // 无命中回退首帧=本仓既定主屏 0 回退行为——官方 ScreenIndexForPoint 负值→\n  // nullptr 形为 xuming §六.6 已登记分歧，本批不捎带）。\n  EnsureGhostInit();\n  if (!g.motion.hasPos) {\n    std::vector<GhostFrame> frames = CurrentDisplayFrames();\n    const GhostFrame *f = nullptr;\n    for (size_t i = 0; i < frames.size(); i++) {\n      if (tx >= frames[i].x && tx < frames[i].x + frames[i].w &&\n          ty >= frames[i].y && ty < frames[i].y + frames[i].h) {\n        f = &frames[i];\n        break;\n      }\n    }\n    if (f == nullptr && !frames.empty()) f = &frames[0];\n    ghost_geometry::DisplayFrame df = {0, 0, 0, 0};\n    if (f != nullptr) df = ghost_geometry::DisplayFrame{f->x, f->y, f->w, f->h};\n    double sx = 0.0, sy = 0.0;\n    ghost_geometry::SeedPosition(tx, ty, f != nullptr ? &df : nullptr, &sx, &sy);\n    g.motion.SnapTo(sx, sy, -2.356194490192345);\n  }\n  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);\n  AttachGroupToScreen(g);\n  UpdateGroupLayout(g);\n  if (ripple) GhostClickRippleInternal(&g, tx, ty);\n}\nstatic void EnsureGhostInit() {"
 },
 {
  "id": "MK07-尾部APPLIED标记",
  "old": "证据链见 batches/arc-weme-batch21.md。",
  "new": "证据链见 batches/arc-weme-batch21.md。\n\n# [F4B21-APPLIED] F4 行为可能面域收口批（批次 21，2026-11-23）：arc 两对 4 枚\n# （PipRunOnMainSync 官方同文单形态→copy ea8_32b40r/destroy ea8_32s40r；\n# releaseVerifiedCaptureResourcesOffMain 三强捕获+空池壳→copy/destroy\n# ea8_32s40s48s）+merged 数据流/签名重排 3 枚（ghost_geometry::SeedPosition\n# 签名重排/CurrentDisplayFrames 值返现收/BeginDirectFeedback 拆分收口）。\n# 仅生成器改动（主目标已全域 -fobjc-arc，binding.gyp 零改动）；ghost TU\n# PipRunOnMainSync 副本经 _integ_cabi_ghost_gate 单一真源自动同文。可达调用面\n# 恒主线程（直调分支），离主分支=不可达死码；行为面四面（捕获集/池壳释放\n# 时机/同步机制/DisplayFrame 数据流）受控 E2E 复跑收口。证据链见\n# batches/b21-f4-behavior-capture-batch21.md。"
 }
]""")


def apply_or_check(path, ops, check_only, label):
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: {label} 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    n_ok = 0
    for i, op in enumerate(ops):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: {label} op {i} {op['id']} count={cnt} != 1")
            sys.exit(2)
        text = text.replace(op["old"], op["new"], 1)
        n_ok += 1
    if not check_only:
        open(path, "w", encoding="utf-8").write(text)
    return n_ok


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if not args:
        print(__doc__)
        sys.exit(2)
    gen = args[0]
    t = open(gen, encoding="utf-8").read() if os.path.isfile(gen) else ""
    if t.count(SENTINEL) >= 1:
        print(f"gen 已应用（检测到 {SENTINEL} 标记）")
        sys.exit(0 if check_only else 3)
    n1 = apply_or_check(gen, OPS_META, check_only, "gen")
    if check_only:
        print(f"check OK: gen {n1}/{len(OPS_META)} ops 按序全命中")
    else:
        print(f"applied gen {n1}/{len(OPS_META)} ops（b21-f4 行为可能面域收口）")


if __name__ == "__main__":
    main()
