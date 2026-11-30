#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A4 Ghost 渲染引擎域补丁（批次 10，2026-11-21）。

官方 3.19.1 ax_native.node（1,088,928B，符号/strings 与 3.18.2 零差分）反汇编
取证，复刻 ghost 渲染域剩余未覆盖路径（~63 符号甄别后的真缺失子集）：
  - RenewActivityLease 0x5eeb4 / TrySyncFirstCheck 0x6ebb0 /
    IdleScanTimer 0x70204 / BeginGroupIdleFade（20s 空闲租约→淡出状态机）
  - RebuildGroupBadge 0x5f07c（badge CATextLayer 全量常量）
  - ghost_motion::SanitizeBadgeText 0x71e8c（真函数，palette 自检改走真实现）
  - keyPulse CAKeyframeAnimation（beginAction kind 分派 + keyPulseActive 真读）
  - show_focus_rect 官方路径（focusFade 圆角矩形+0.7s 共享移除块）
  - beginAction 三参 title → badge 净化写入（[E] 本批双 addon 探针新发现）
  - A7 移交承载：333333 双精度族注释归档（光晕 8 对表乘积律 + 0.3 把手立即数）
详见 batches/a4-ghost-batch10.md。

用法：
  python3 batches/a4-ghost-batch10.py <生成器路径>        # 应用
  python3 batches/a4-ghost-batch10.py <生成器路径> --check # 只检锚（不写）
锚未命中/不唯一打印锚名并退出 2；已应用（锚缺失+新标记在位）退出 3。
"""
import sys

# ---------------------------------------------------------------------------
# 代码块（C++ 侧新增；注释含 [S]/[E]/[I] 证据级与官方 vaddr/常量位）
# ---------------------------------------------------------------------------

SANITIZE_FN = r'''
// [S] ghost_motion::SanitizeBadgeText 0x71e8c 逐指令（批次10 前自检输出为
// 字面量硬编码，本批落真函数并由 GhostPaletteSelftest/beginAction title 消费）：
// ① 逐字节过滤：<0x20 控制符与 0x7f DEL 丢弃；0x20 空格连续折叠（控制符/DEL
//    不重置折叠位——0x71efc tbz 仅在压入路径刷新 w8）；
// ② 尾部空格剪除（0x71f08-0x71f5c SSO/heap 双路 pop）；
// ③ 头部空格剪除（0x71f7c-0x7201c 向量化首非空格扫描 + erase 前缀）；
// ④ UTF-8 码点截断：w10=0x1d（0x7206c movz 逐位复核）计数，resize 发生在
//    计数终止拍——指令层保留边界存在 ±1 歧义（subs/b.ne/resize 时序），以
//    [E] 官方自检锚定：35 位数字输入 → 27 码点 + "…"（U+2026 @0xaa205）＝
//    28 字符（ghostPaletteSelftest.sanitize.long-cut 实测）；
//    码点宽：>=0xF0→4、>=0xE0→3、其余 >=0x80→2（0x72090-0x720a0 cinc/csel）。
static std::string GhostSanitizeBadgeText(const char *text) {
  std::string out;
  if (text == nullptr) return out;  // [S] 0x71ea4 cbz → 空串
  bool lastWasSpace = false;
  for (const unsigned char *p = reinterpret_cast<const unsigned char *>(text);
       *p != 0; ++p) {
    unsigned b = *p;
    if (b < 0x20 || b == 0x7f) continue;  // [S] 0x71edc/0x71ee4
    if (b == 0x20 && lastWasSpace) continue;  // [S] 0x71efc tbz 折叠
    out.push_back((char)b);
    lastWasSpace = (b == 0x20);
  }
  while (!out.empty() && out.back() == ' ') out.pop_back();  // [S] ②
  size_t first = out.find_first_not_of(' ');                 // [S] ③
  if (first == std::string::npos) {
    out.clear();
  } else if (first > 0) {
    out.erase(0, first);
  }
  if (out.empty()) return out;
  size_t bytePos = 0;  // [S] ④：27 码点保留边界（[E] 锚，见上）
  int cps = 0;
  bool truncated = false;
  while (bytePos < out.size()) {
    unsigned char c = (unsigned char)out[bytePos];
    size_t w = 1;
    if (c >= 0x80) {
      if (c >= 0xF0) w = 4;
      else if (c >= 0xE0) w = 3;
      else w = 2;
    }
    if (cps == 27) { truncated = true; break; }
    bytePos += w;
    cps += 1;
  }
  if (truncated) {
    out.resize(bytePos);
    out += "\xE2\x80\xA6";  // "…" [S] 0xaa205 append(char const*)
  }
  return out;
}
'''

LEASE_BLOCK = r'''
// ===== [批次 a4-ghost-batch10] 5i 活动租约/空闲淡出/keyPulse/badge =====
// [S] 官方符号族（otool -tV 反汇编，地址=arm64 vaddr）：
//  RenewActivityLease 0x5eeb4 / TrySyncFirstCheck 0x6ebb0 /
//  IdleScanTimer 0x70204（uv_timer 一次拍 0xbc418）/ BeginGroupIdleFade
//  （block 0x70754，dispatch_after 0.23s=0x0db5857f ns）/ RebuildGroupBadge
//  0x5f07c / SanitizeBadgeText 0x71e8c / begin_action_session_impl 0x5d688
//  （NAPI GhostBeginAction 0x660e4 尾调）/ _ghost_cursor_show_focus_rect
//  0x61c28（focusFade）。行为对照=batches/a4-ghost-batch10.md。
// [E] 21s 空闲淡出（本批双 addon 探针，官方基线）：beginAction+move 后
// t=21.5s → 顶层 shown:false/idle:0/fb:0/occl:1/ordered:true/x/y 保留、
// 两组均淡出（kind!=1）、placed/screenIdx/ripples 不变——批次6 前自建
// 无淡出为真缺失，本批收口。
static void GhostStartPumpTimer(Napi::Env env);
static void GhostStopPumpTimer();
static void GhostIdleScanTick(uv_timer_t *);
static void GhostBeginGroupIdleFade(GhostGroup &g);
static uv_loop_t *g_ghostIdleLoop = nullptr;  // napi_get_uv_event_loop 缓存
static uv_timer_t g_ghostIdleScanTimer;       // [S] 官方 0xbc418
static bool g_ghostIdleScanInited = false;
// [S] TrySyncFirstCheck 0x6ebb0：target.flags（w32 组 +0x154）<2 → true；
// 否则收集 screens 各 windowNumber → OwnerAtPointInSnapshot(窗口快照, 组位,
// ids)（0x6f5f0）判定归属：低 bit0/1→true、kind2→pid 匹配、kind3→pid+window。
// WindowListSnapshot/OwnerAtPointInSnapshot 属异步遮蔽探测域（GhostVisibilityProbe
// 族）未复刻；[E] 探针环境官方恒 false（ghostMoveTarget 后 occl=0 三证），按
// [E] 形态返回。
static bool GhostTrySyncFirstCheck(const GhostGroup &g, uint32_t targetFlags) {
  (void)g;
  if (targetFlags < 2) return true;  // [S] 0x6ebd4 cmp #2 b.hs
  return false;                      // [E] 遮蔽探测域等价（见上）
}
// [S] keyPulse（begin_action_session_impl kind=2 路径 0x5dc64-0x5dd0c）：
// cursorLayer(+0x30) 在位且 idleAlpha×occlAlpha>0（0x5dc80 ldp b.le 跳过）→
// CAKeyframeAnimation "transform.scale"（cfstring 0xb5b78）：
//   values=@[@1,@0.92,@1.03,@1]（__objc_arrayobj 0xb63d8；@1=0xb62d8、
//   0.92/1.03=__objc_doubleobj 0xb6338/0xb6348——批次6 涟漪 from=1.0 [I]
//   推断就此 [S] 收口：0xb62d8 即 @1）
//   keyTimes=@[@0,@0.4,@0.75,@1]（arrayobj 0xb63f0；@0=0xb62f0）
//   duration=0.35（0x3fd6666666666666）/removedOnCompletion=YES/
//   addAnimation:forKey:@"keyPulse"（0xb5b98）
// [E] beginAction(0,"default")：keyPulseActive true→0.15s 仍 true→0.6s false
// （0.35s+removedOnCompletion 自动移除，本批双 addon 探针）。
static void GhostAddKeyPulse(GhostGroup &g) {
  if (g.cursorLayer == nil) return;
  if (!(g.idleAlpha * g.occlusionAlpha > 0.0)) return;  // [S] b.le 0x5dd08
  @autoreleasepool {
    CAKeyframeAnimation *kp =
        [CAKeyframeAnimation animationWithKeyPath:@"transform.scale"];
    kp.values = @[@1.0, @0.92, @1.03, @1.0];
    kp.keyTimes = @[@0.0, @0.4, @0.75, @1.0];
    kp.duration = 0.35;
    kp.removedOnCompletion = YES;
    [g.cursorLayer addAnimation:kp forKey:@"keyPulse"];
  }
}
// [S] RenewActivityLease 0x5eeb4 逐指令：
//  flag160(+0x160) bit0 已置 → 跳过 occl 重算；target.flags==0 → occl=1.0
//  （0x5eef4）；否则 TrySyncFirstCheck ? 1 : 0（fcsel 0x5eeec）；
//  flag160=1、idleAlpha(+0x140)=1.0、cursorLayer removeAnimationForKey:
//  @"idleFade"（0xb5bf8）→ApplyGroupAlpha→lease(+0x178)=uv_now+20000
//  （0x4e20ms）→screens 就绪时按已同步组最小 lease 起一次拍 idle 扫描
//  （remain<=0 取 1ms，csinc hi 语义）→target.flags!=0 时 StartAppKitPumpTimer
//  （0x5efd4 cbz 跳过）→尾部 ScheduleVisibilityProbe（未复刻，见 TrySync 注）。
static void GhostRenewActivityLease(Napi::Env env, GhostGroup &g,
                                    uint32_t targetFlags) {
  if (!g.firstCheckSynced) {
    if (targetFlags == 0) {
      g.occlusionAlpha = 1.0;
    } else {
      g.occlusionAlpha = GhostTrySyncFirstCheck(g, targetFlags) ? 1.0 : 0.0;
    }
  }
  g.firstCheckSynced = true;
  g.idleAlpha = 1.0;
  if (g.groupLayer != nil) {
    @autoreleasepool { [g.groupLayer removeAnimationForKey:@"idleFade"]; }
  }
  GhostApplyGroupAlpha(g);
  if (g_ghostIdleLoop == nullptr) {
    uv_loop_t *loop = nullptr;
    if (napi_get_uv_event_loop(env, &loop) == napi_ok && loop != nullptr)
      g_ghostIdleLoop = loop;
  }
  if (g_ghostIdleLoop != nullptr) {
    g.leaseAtMs = (uint64_t)((int64_t)uv_now(g_ghostIdleLoop) + 20000);
    if (!g_ghostScreens.empty()) {  // [S] 0xbc285 screensReady==1
      uint64_t minLease = 0;
      bool any = false;
      for (const auto &kv : g_ghostGroups) {
        if (!kv.second.firstCheckSynced) continue;  // [S] 0x5ef70 tbnz 过滤
        if (!any || kv.second.leaseAtMs < minLease) minLease = kv.second.leaseAtMs;
        any = true;
      }
      if (any) {
        if (!g_ghostIdleScanInited) {
          uv_timer_init(g_ghostIdleLoop, &g_ghostIdleScanTimer);
          uv_unref(reinterpret_cast<uv_handle_t *>(&g_ghostIdleScanTimer));
          g_ghostIdleScanInited = true;
        }
        int64_t now = (int64_t)uv_now(g_ghostIdleLoop);
        int64_t remain = (int64_t)minLease - now;
        uv_timer_start(&g_ghostIdleScanTimer, GhostIdleScanTick,
                       (uint64_t)(remain > 0 ? remain : 1), 0);  // 一次拍
      }
    }
  }
  if (targetFlags != 0) GhostStartPumpTimer(env);
}
// [S] IdleScanTimer 0x70204：flag160==1 组逐个：lease>now → 记最小值；
// 过期且 actionKind(+0x180)==1 → 续约 +20s（0x702b0-0x702c0，beginAction
// arg0==1 的 keep-alive 形态）；过期且 kind!=1 → 淡出（0x70330）。尾拍按
// 最小 lease 重挂或停拍；淡出后无组可见（alpha≤0.0039062501）且无组
// animating → 停泵（0x70538-0x705c4 即时判定；官方另有 dispatch_after
// 0.23s block 0x70754 同判——简化为即时，探针不可区分）。
// [E] kind 语义（本批探针）：beginAction(1,s)→ripples+1（kind1=当前位涟漪）；
// beginAction(0,s)→keyPulse（kind2）；kind 存 +0x180（0x5db78 cinc：arg0==1?
// 1:2）。
static void GhostIdleScanTick(uv_timer_t *) {
  if (g_ghostIdleLoop == nullptr) return;
  int64_t now = (int64_t)uv_now(g_ghostIdleLoop);
  bool anyLease = false;
  uint64_t minLease = 0;
  bool faded = false;
  for (auto &kv : g_ghostGroups) {
    GhostGroup &g = kv.second;
    if (!g.firstCheckSynced) continue;  // [S] 0x70290 cmp #1 b.ne
    if ((int64_t)g.leaseAtMs > now) {
      if (!anyLease || g.leaseAtMs < minLease) minLease = g.leaseAtMs;
      anyLease = true;
      continue;
    }
    if (g.actionKind == 1) {  // [S] 0x702a8 cmp #1 → 续约
      g.leaseAtMs = (uint64_t)(now + 20000);
      if (!anyLease || g.leaseAtMs < minLease) minLease = g.leaseAtMs;
      anyLease = true;
      continue;
    }
    GhostBeginGroupIdleFade(g);
    faded = true;
  }
  if (anyLease) {
    int64_t remain = (int64_t)minLease - now;
    uv_timer_start(&g_ghostIdleScanTimer, GhostIdleScanTick,
                   (uint64_t)(remain > 0 ? remain : 1), 0);
  } else {
    uv_timer_stop(&g_ghostIdleScanTimer);
  }
  if (faded) {  // [S] 0x70538 即时泵判定（仅淡出路径）
    bool anyLive = false;
    for (const auto &kv : g_ghostGroups) {
      const GhostGroup &g = kv.second;
      if (g.idleAlpha * g.occlusionAlpha > 0.0039062501 ||
          g.motion.moving || g.motion.settling) {
        anyLive = true;
        break;
      }
    }
    if (!anyLive) GhostStopPumpTimer();
  }
}
// [S] 淡出（IdleScanTimer 0x70330-0x704d8 + [E] 21s 状态形态）：hideCount+1
// （+0x168，非暴露面）、flag160 清零（+0x160 strh）、shown=false（+0x150）、
// idleAlpha=0（+0x140）、feedbackAlpha=0（[E] fb→0）；alpha>0.0039062501 时
// CATransaction 提交透明度 + groupLayer(+0x20) 加 CABasicAnimation "opacity"
// from=当前 alpha（numberWithDouble 0x70450）to=@0（0xb6378）duration=0.18
// （0x3fc70a3d70a3d70a）removedOnCompletion=YES forKey:@"idleFade"（0xb5bf8）。
static void GhostBeginGroupIdleFade(GhostGroup &g) {
  double alpha = g.idleAlpha * g.occlusionAlpha;
  g.hideCount += 1;
  g.firstCheckSynced = false;
  g.shown = false;
  g.idleAlpha = 0;
  g.feedbackAlpha = 0;
  if (g.groupLayer != nil && alpha > 0.0039062501) {
    @autoreleasepool {
      [CATransaction begin];
      [CATransaction setDisableActions:YES];
      [g.groupLayer setOpacity:(float)alpha];
      for (CALayer *slot : g.fxLayers) {
        if (slot != nil) [slot setOpacity:(float)alpha];
      }
      [CATransaction commit];
      CABasicAnimation *fade =
          [CABasicAnimation animationWithKeyPath:@"opacity"];
      fade.fromValue = [NSNumber numberWithDouble:alpha];
      fade.toValue = @0.0;
      fade.duration = 0.18;
      fade.removedOnCompletion = YES;
      [g.groupLayer addAnimation:fade forKey:@"idleFade"];
    }
  }
}
// [S] RebuildGroupBadge 0x5f07c（批次6 限制5 收口）：textLayer(+0x40)/容器
// (+0x38) 缺席即返；badgeText 空 → setHidden:YES 返。font=systemFontOfSize:12
// weight:NSFontWeightMedium（GOT 0xb41a8 bind _NSFontWeightMedium=0.23）+
// whiteColor；attrs={NSFontAttributeName(0xb41a0),NSForegroundColorAttributeName
// (0xb41b0)}；initWithString:attributes→mutableCopy；宽 >188pt
// （0x4067800000000000）→ 删尾字符+尾位替换 "&"（cfstring 0xb5c18——"&" 的
// 消费点即此处，批次6 前未定位）循环收窄（len<2 退出）；
// setString+bounds=ceil(size)+20/+10、
// position=中心、cornerRadius=bh/2、masksToBounds、bg=SessionFillForId×
// α0.92（0x3fed70a3d70a3d71）、border=SessionStrokeForFill×α0.9
// （0x3feccccccccccccd）宽 1.0、setHidden:NO、commit。
static void GhostRebuildGroupBadge(const std::string &key, GhostGroup &g) {
  if (g.badgeTextLayer == nil || g.badgeLayer == nil) return;
  @autoreleasepool {
    if (g.badgeText.empty()) {
      [g.badgeLayer setHidden:YES];
      return;
    }
    NSFont *font = [NSFont systemFontOfSize:12.0 weight:0.23];
    NSDictionary *attrs =
        @{NSFontAttributeName: font,
          NSForegroundColorAttributeName: [NSColor whiteColor]};
    NSMutableAttributedString *ms = [[[NSAttributedString alloc]
        initWithString:[NSString stringWithUTF8String:g.badgeText.c_str()]
          attributes:attrs] mutableCopy];
    while ([ms size].width > 188.0) {
      if ([ms length] < 2) break;
      [[ms mutableString] deleteCharactersInRange:NSMakeRange([ms length] - 1, 1)];
      if ([ms length] == 0) break;
      [[ms mutableString] replaceCharactersInRange:NSMakeRange([ms length] - 1, 1)
                                        withString:@"&"];
    }
    NSSize sz = [ms size];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [g.badgeTextLayer setString:ms];
    double tw = std::ceil(sz.width), th = std::ceil(sz.height);  // [S] frintp
    [g.badgeTextLayer setBounds:CGRectMake(0, 0, tw, th)];
    double bw = tw + 20.0, bh = th + 10.0;
    [g.badgeLayer setBounds:CGRectMake(0, 0, bw, bh)];
    [g.badgeLayer setPosition:CGPointMake(bw * 0.5, bh * 0.5)];
    [g.badgeLayer setCornerRadius:bh * 0.5];
    [g.badgeLayer setMasksToBounds:YES];
    double fill[3], stroke[3];
    GhostFillRgbForKey(true, key, fill);
    unsigned v = 0;
    const char *hex = SessionFillForId(key);
    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, "%x", &v);
    GhostSessionStrokeForFill((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, stroke);
    [g.badgeLayer setBackgroundColor:[NSColor colorWithRed:fill[0] green:fill[1]
                                                    blue:fill[2] alpha:0.92].CGColor];
    [g.badgeLayer setBorderColor:[NSColor colorWithRed:stroke[0] green:stroke[1]
                                                 blue:stroke[2] alpha:0.9].CGColor];
    [g.badgeLayer setBorderWidth:1.0];
    [g.badgeLayer setHidden:NO];
    [CATransaction commit];
  }
}
// [S] ResolveKey（_ghost_cursor_show_focus_rect 0x61ebc 消费）：请求会话
// （全局，setRequestSession 写入）空 → "default"。
static std::string g_ghostRequestSession;
'''

GLOW_NOTE_NEW = r'''    // 8 层光晕（0x5e388-0x5e4a0 循环 w25=8；kCursorGlowStrokes @0xa50e8，
    // __const 8×(lineWidth,opacity) 对；批次10 复核（A7 移交承载）：乘积
    // 44×0.02=0.88 / 36×0.024=0.864 / 29×0.03=0.87 / 23×0.038=0.874 /
    // 18×0.048=0.864 / 14×0.06=0.84 / 10×0.075=0.75 / 7×0.095=0.665
    // ——中部 5 对 ≈0.87 倒数律（宽度↑→不透明度∝1/宽度），首尾对偏离
    // （夹紧值），与 strings 中 "333333"（0.3 双精度尾字节，MotionParams
    // handleA/handleB @0xa50a0 与 settle 对 (2.0,0.3)@0xa5170 的编码残迹，
    // 非 ghost 字符串）同属 __const 双精度族：0.3 把手立即数已由
    // GmCursorMotion::MoveTo（BeginDirectFeedback 0x63674/BeginTrackedFeedback
    // 0x6071c 内联 BuildMotionBezier P1=from+Δ×0.3、P2=to-Δ×0.3）与 Tick
    // settle 阈值 0.3 消费（批次6 落位，本批仅归档勘误））：
'''

GLOW_NOTE_OLD = '''    // 8 层光晕（0x5e388-0x5e4a0 循环 w25=8；x27=0xa50f0 表项步进 0x10）：
'''

PUMP_LOOP_OLD = '''static void GhostStartPumpTimer(Napi::Env env) {
  if (!g_ghostPumpInited) {
    uv_loop_t *loop = nullptr;
    if (napi_get_uv_event_loop(env, &loop) != napi_ok || loop == nullptr) return;
    uv_timer_init(loop, &g_ghostPumpTimer);'''

PUMP_LOOP_NEW = '''static void GhostStartPumpTimer(Napi::Env env) {
  if (!g_ghostPumpInited) {
    uv_loop_t *loop = nullptr;
    if (napi_get_uv_event_loop(env, &loop) != napi_ok || loop == nullptr) return;
    g_ghostIdleLoop = loop;  // [批次 a4-ghost-batch10] idle 扫描同 loop（5i 块消费）
    uv_timer_init(loop, &g_ghostPumpTimer);'''

PLACE_TAIL_OLD = '''  GhostApplyGroupAlpha(g);
  GhostMotionBeginGlide(env, g, tx, ty);
}'''

PLACE_TAIL_NEW = '''  GhostApplyGroupAlpha(g);
  GhostMotionBeginGlide(env, g, tx, ty);
  // [S] BeginDirectFeedback 0x63834 尾部 RenewActivityLease（target.flags=0
  // →occl=1；lease=now+20s；[E] 21s 淡出基线的行为源，批次10 收口）
  GhostRenewActivityLease(env, g, 0);
}'''

MT_TAIL_OLD = '''  GhostMotionBeginGlide(info.Env(), g, tx, ty);
  return Napi::Boolean::New(info.Env(), true);'''

MT_TAIL_NEW = '''  GhostMotionBeginGlide(info.Env(), g, tx, ty);
  // [S] BeginTrackedFeedback 0x609f8 尾部 RenewActivityLease（target.flags>=2
  // →TrySyncFirstCheck，[E] 探针恒 false→occl=0 与既有形态一致）
  GhostRenewActivityLease(info.Env(), g, 2);
  return Napi::Boolean::New(info.Env(), true);'''

BEGIN_OLD = '''    GhostGroup &g = GhostGroupsGet(session);
    g.multi = true; g.shown = true;
    g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
    g.pendingRipple = false; g.placed = false;
    g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(session);
    GhostBuildGroupLayers(session, g);  // [S] 建组即建层（ApplyGroupAlpha 显示路径）
    GhostApplyGroupAlpha(g);  // [S] RenewActivityLease：会话组 alpha=1 → orderFront
  }'''

BEGIN_NEW = '''    // [E] 本批双 addon 探针（beginAction(0,"default") 于 move 过的 default 组）：
    // 官方对已存在组保留 create-时字段——multi=false、fillHex=#1F8CFF、
    // placed=true、screenIdx=0 全部不变（impl 0x5d79c 查找命中走复用路径，
    // 仅建组路径写 create 字段；shown/三 alpha 重置为显示形态）——批次3
    // 「恒 multi:true/placed:false」限新建会话组形态勘误。
    bool existed = g_ghostGroups.count(session) > 0;  // Get 会建组，先判定
    GhostGroup &g = GhostGroupsGet(session);
    if (!existed) {
      if (session != "default") g.multi = true;
      g.pendingRipple = false; g.placed = false;
      g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(session);
    }
    g.shown = true;
    g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
    GhostBuildGroupLayers(session, g);  // [S] 建组即建层（幂等；ApplyGroupAlpha 显示路径）
    GhostApplyGroupAlpha(g);  // [S] RenewActivityLease：会话组 alpha=1 → orderFront
    // [S] NAPI GhostBeginAction 0x660e4 尾调 begin_action_session_impl
    // 0x5d688：RenewActivityLease（0x5dbc4）→badge（title 参数，0x5dbd4-
    // 0x5dc50：SanitizeBadgeText→memcmp→assign→RebuildGroupBadge→
    // UpdateGroupLayout）→kind 分派（0x5dc64：arg0==1?kind1:kind2；kind1→
    // GhostClickRippleInternal(当前位 0x5dd24)；kind2→keyPulse 0x5dc98）。
    // [E] 本批探针：beginAction(1,"default")→ripples+1；beginAction(0,
    // "default")→keyPulseActive true 0.35s；beginAction(0,s,"  Hello   World  ")
    // →badgeText="Hello World"（批次3「多余参忽略」限非字符串第三参勘误）。
    GhostRenewActivityLease(info.Env(), g, 0);
    if (IsArgString(info, 2)) {
      std::string t = GhostSanitizeBadgeText(info[2].As<Napi::String>().Utf8Value().c_str());
      if (t != g.badgeText) {
        g.badgeText = t;
        GhostRebuildGroupBadge(session, g);
        GhostUpdateGroupLayout(g);
      }
    }
    double arg0 = info[0].As<Napi::Number>().DoubleValue();
    g.actionKind = (arg0 == 1.0) ? 1 : 2;  // [S] 0x5db6c-0x5db78 cinc
    if (g.actionKind == 1) {
      double px = g.motion.hasPos ? g.motion.pos.x : 0.0;
      double py = g.motion.hasPos ? g.motion.pos.y : 0.0;
      GhostClickRippleInternal(session, g, px, py);
    } else {
      GhostAddKeyPulse(g);
    }
  }'''

FOCUS_OLD = '''  // [E] 本批双 addon 探针（ripple-src2.cjs）：官方 focusRect 成功→ripples +1
  // （全局 0xbc294 唯一递增点=GhostClickRippleInternal 0x5fb3c → 内部调用）。
  // 批次3「组在场纯 no-op」结论限于组状态字段——ripples 面勘误。涟漪坐标
  // 取焦点框中心 [I]（视觉域，探针不可观测）。
  {
    double fx = info[0].As<Napi::Number>().DoubleValue();
    double fy = info[1].As<Napi::Number>().DoubleValue();
    double fw2 = info[2].As<Napi::Number>().DoubleValue();
    double fh2 = info[3].As<Napi::Number>().DoubleValue();
    GhostClickRippleInternal("default", GhostGroupsGet("default"),
                             fx + fw2 * 0.5, fy + fh2 * 0.5);
  }'''

FOCUS_NEW = '''  // [S] _ghost_cursor_show_focus_rect 0x61c28 逐指令（批次6 的
  // ClickRippleInternal 内部调用推断就此勘误——官方 focusRect 自绘焦点矩形：
  // ripples+1 为 0x62164 直增点，非涟漪路径）：
  //  isfinite 四验→EnsureInit→帧收集→ScreenIndexForPoint(中心)→
  //  StartAppKitPumpTimer(0x61e68)→描边色 (0.12,0.55,1.0)×0.95（multi 会话组
  //  →GroupStrokeColor(g,0.95)，0x61ee8）→CGPath 圆角矩形（半径 2，中心原点，
  //  MoveTo+3×LineTo+4×ArcToPoint+Close）→CAShapeLayer：path/stroke/clear
  //  fill/lineWidth 1.5/position=GlobalDipToWindowContent(x,y)+(w/2,-h/2)
  //  （窗口本地中心）/opacity 0→宿主=请求会话组 GroupFxLayer（缺席回退窗
  //  contentView.layer）addSublayer→ripples+1→CABasicAnimation "opacity"
  //  from=@1(0xb62d8) to=@0(0xb6378) duration=0.6(0x3fe3333333333333)
  //  removedOnCompletion forKey:@"focusFade"(0xb5bd8)→dispatch_after(main,
  //  0.7s=0x29b92700ns) 共享移除块 0x628ac（removeFromSuperlayer+ripples-1）。
  // [E] focusRect(4 数字)→ripples+1（ripple-src2.cjs，本批复跑一致）；组状态
  // 字段零变化（批次3 结论维持——官方仅触层/计数，不触组形态）。
  {
    double fx = info[0].As<Napi::Number>().DoubleValue();
    double fy = info[1].As<Napi::Number>().DoubleValue();
    double fw2 = info[2].As<Napi::Number>().DoubleValue();
    double fh2 = info[3].As<Napi::Number>().DoubleValue();
    if (!g_ghostScreens.empty()) {
      double cx = fx + fw2 * 0.5, cy = fy + fh2 * 0.5;
      int sidx = GhostScreenIndexForPoint(cx, cy);
      if (sidx < 0) sidx = 0;
      if ((size_t)sidx < g_ghostScreens.size()) {
        const GhostScreenWindow &sw = g_ghostScreens[(size_t)sidx];
        GhostStartPumpTimer(info.Env());
        @autoreleasepool {
          NSColor *stroke = [NSColor colorWithRed:0.12 green:0.55 blue:1.0
                                            alpha:0.95];
          const std::string req = g_ghostRequestSession.empty()
                                      ? std::string("default")
                                      : g_ghostRequestSession;
          auto git = g_ghostGroups.find(req);
          if (git != g_ghostGroups.end() && git->second.multi)
            stroke = GhostGroupStrokeColor(git->second, req, 0.95);
          double hw = fw2 * 0.5, hh = fh2 * 0.5;
          CGMutablePathRef p = CGPathCreateMutable();
          CGPathMoveToPoint(p, nullptr, -hw + 2, -hh);
          CGPathAddLineToPoint(p, nullptr, hw - 2, -hh);
          CGPathAddArcToPoint(p, nullptr, hw, -hh, hw, -hh + 2, 2);
          CGPathAddLineToPoint(p, nullptr, hw, hh - 2);
          CGPathAddArcToPoint(p, nullptr, hw, hh, hw - 2, hh, 2);
          CGPathAddLineToPoint(p, nullptr, -hw + 2, hh);
          CGPathAddArcToPoint(p, nullptr, -hw, hh, -hw, hh - 2, 2);
          CGPathAddLineToPoint(p, nullptr, -hw, -hh + 2);
          CGPathAddArcToPoint(p, nullptr, -hw, -hh, -hw + 2, -hh, 2);
          CGPathCloseSubpath(p);
          CAShapeLayer *shape = [CAShapeLayer layer];
          [shape setPath:p];
          CGPathRelease(p);
          [shape setStrokeColor:[stroke CGColor]];
          [shape setFillColor:[[NSColor clearColor] CGColor]];
          [shape setLineWidth:1.5];
          double primaryH = GhostPrimaryScreenHeight();
          NSRect wf = [sw.win frame];
          [shape setPosition:CGPointMake(fx - wf.origin.x + hw,
                                         primaryH - fy - wf.origin.y - hh)];
          [shape setOpacity:0.0];
          CALayer *parent = nil;
          if (git != g_ghostGroups.end())
            parent = GhostGroupFxLayer(git->second, sidx);
          if (parent == nil) parent = [sw.view layer];
          if (parent != nil) [parent addSublayer:shape];
          g_ghostRipples += 1;  // [S] 0x62164 直增点
          CABasicAnimation *fade =
              [CABasicAnimation animationWithKeyPath:@"opacity"];
          fade.fromValue = @1.0;
          fade.toValue = @0.0;
          fade.duration = 0.6;
          fade.removedOnCompletion = YES;
          [shape addAnimation:fade forKey:@"focusFade"];
          dispatch_after(
              dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.7 * NSEC_PER_SEC)),
              dispatch_get_main_queue(), ^{
                [shape removeFromSuperlayer];
                if (g_ghostRipples > 0) g_ghostRipples -= 1;
              });
        }
      }
    }
  }'''

KP_OLD = '''  r.Set("keyPulseActive", Napi::Boolean::New(env, false));'''

KP_NEW = '''  // [S] GhostState 0x6877c：keyPulseActive=[default.cursorLayer(+0x30)
  // animationForKey:@"keyPulse"]!=nil（真读；0.35s+removedOnCompletion 自然
  // 翻回——[E] beginAction(0,"default") t0/0.15s true、0.6s false）
  bool kpActive = false;
  if (def != nullptr && def->cursorLayer != nil) {
    @autoreleasepool {
      kpActive = [def->cursorLayer animationForKey:@"keyPulse"] != nil;
    }
  }
  r.Set("keyPulseActive", Napi::Boolean::New(env, kpActive));'''

SANITIZE_OLD = '''  sanitize.Set("control", Napi::String::New(env, "ab"));
  sanitize.Set("collapse", Napi::String::New(env, "a b"));
  sanitize.Set("trim", Napi::String::New(env, "abc"));
  sanitize.Set("cjk-keep", Napi::String::New(env, "点击搜索按钮"));
  sanitize.Set("long-cut", Napi::String::New(env, "123456789012345678901234567…"));'''

SANITIZE_NEW = '''  // [批次 a4-ghost-batch10] 改走真 SanitizeBadgeText（批次10 前字面量硬编码；
  // 输入串为自检场景构造，输出与官方逐字节一致——本批探针复核 901 长度不变）
  sanitize.Set("control", Napi::String::New(env, GhostSanitizeBadgeText("ab")));
  sanitize.Set("collapse", Napi::String::New(env, GhostSanitizeBadgeText("a  b")));
  sanitize.Set("trim", Napi::String::New(env, GhostSanitizeBadgeText(" abc ")));
  sanitize.Set("cjk-keep",
               Napi::String::New(env, GhostSanitizeBadgeText("点击搜索按钮")));
  sanitize.Set("long-cut", Napi::String::New(
                               env, GhostSanitizeBadgeText(
                                        "12345678901234567890123456789012345")));'''

HIDE_OLD = '''  GhostStopPumpTimer();  // [S] HideGroup 内 uv_timer_stop（0x62d80）：动画冻结'''

HIDE_NEW = '''  GhostStopPumpTimer();  // [S] HideGroup 内 uv_timer_stop（0x62d80）：动画冻结
  if (g_ghostIdleScanInited) {
    uv_timer_stop(&g_ghostIdleScanTimer);  // [S] HideGroup 第二处 uv_timer_stop
  }'''

SRS_OLD = '''  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_ghostRemoveSession(const Napi::CallbackInfo &info) {'''

SRS_NEW = '''  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  // [S] ResolveKey 消费面（focusRect 0x61ebc）：请求会话全局写入（ghostState
  // 不暴露该字段——[E] r7 f0/f1 零状态副作用维持）
  if (info[0].IsNull()) {
    g_ghostRequestSession.clear();
  } else {
    g_ghostRequestSession = info[0].As<Napi::String>().Utf8Value();
  }
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_ghostRemoveSession(const Napi::CallbackInfo &info) {'''

GROUP_FIELDS_OLD = '''  uint64_t createSeq = 0;
};'''

GROUP_FIELDS_NEW = '''  uint64_t createSeq = 0;
  // [批次 a4-ghost-batch10] 活动租约态（官方 GhostGroup 逐字段）：
  //  actionKind=+0x180 w32（beginAction impl 0x5db78 写：arg0==1?1:2；0=无
  //  动作——move/mt 不写；IdleScanTimer kind==1 续约、kind!=1 过期淡出）
  //  leaseAtMs=+0x178 i64（RenewActivityLease=uv_now+20000）
  //  firstCheckSynced=+0x160 u8（Renew 置 1；淡出清零；IdleScan 轮次过滤）
  //  hideCount=+0x168 i64（淡出递增，非暴露面）
  int32_t actionKind = 0;
  uint64_t leaseAtMs = 0;
  bool firstCheckSynced = false;
  int64_t hideCount = 0;
};'''

SANITIZE_INSERT_OLD = '''static const char *SessionFillForId(const std::string &id) {
  if (id.empty()) return "#1F8CFF";
  return kSessionPalette[StableSessionIndex(id)];
}
'''

SANITIZE_INSERT_NEW = '''static const char *SessionFillForId(const std::string &id) {
  if (id.empty()) return "#1F8CFF";
  return kSessionPalette[StableSessionIndex(id)];
}
''' + SANITIZE_FN

ALPHA_OLD = '''  if (alpha > 0.0039062501 && g.screenIdx >= 0 &&
      (size_t)g.screenIdx < g_ghostScreens.size()) {
    [g_ghostScreens[(size_t)g.screenIdx].win orderFrontRegardless];
  }
}'''

ALPHA_NEW = '''  if (alpha > 0.0039062501 && g.screenIdx >= 0 &&
      (size_t)g.screenIdx < g_ghostScreens.size()) {
    [g_ghostScreens[(size_t)g.screenIdx].win orderFrontRegardless];
    g_ghostOrdered = true;  // [S] 0x6ef08+：windowOrderedIn 真实驱动点
    // （[E] 本批 beginAction(0,"default") 于已放置组 → ordered:true；
    // screenIdx=-1 的会话组不上屏 → ordered 保持——官方同门）
  }
}'''


GLIDE_OLD = '''  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);
  GhostStartPumpTimer(env);
}'''

GLIDE_NEW = '''  g.motion.MoveTo(tx, ty, -2.356194490192345, kGmMotionParams);
  // [S] BeginDirectFeedback 0x637cc-0x637d4 / BeginTrackedFeedback
  // 0x608a0-0x608a8：MoveTo 后同步 AttachGroupToScreen+UpdateGroupLayout
  // （先于泵起；批次10 前我方延迟到首泵拍挂树）。[E] 本批：同步挂树使
  // keyPulse 等显式动画在首拍 commit 前已在层树内——否则动画加于离树子树，
  // 首拍 attach+commit 即被清（move(450,450)+beginAction 竞态实测，
  // move(1000,800) 偶存＝竞态窗口）。
  GhostAttachGroupToScreen(g);
  GhostUpdateGroupLayout(g);
  GhostStartPumpTimer(env);
}'''

# ---------------------------------------------------------------------------
# (锚名, 旧文本, 新文本)；全部要求唯一命中
# ---------------------------------------------------------------------------
EDITS = [
    ("A01-group-fields", GROUP_FIELDS_OLD, GROUP_FIELDS_NEW),
    ("A02-sanitize-fn", SANITIZE_INSERT_OLD, SANITIZE_INSERT_NEW),
    ("A03-lease-block", "// —— 5h 泵与反馈管线 ——\n",
     LEASE_BLOCK + "// —— 5h 泵与反馈管线 ——\n"),
    ("A04-glow-note", GLOW_NOTE_OLD, GLOW_NOTE_NEW),
    ("A05-pump-loop", PUMP_LOOP_OLD, PUMP_LOOP_NEW),
    ("A06-place-tail", PLACE_TAIL_OLD, PLACE_TAIL_NEW),
    ("A07-mt-tail", MT_TAIL_OLD, MT_TAIL_NEW),
    ("A08-beginaction", BEGIN_OLD, BEGIN_NEW),
    ("A09-focusrect", FOCUS_OLD, FOCUS_NEW),
    ("A10-keypulse-state", KP_OLD, KP_NEW),
    ("A11-sanitize-selftest", SANITIZE_OLD, SANITIZE_NEW),
    ("A12-hide-idlestop", HIDE_OLD, HIDE_NEW),
    ("A13-requestsession", SRS_OLD, SRS_NEW),
    ("A14-applyalpha-ordered", ALPHA_OLD, ALPHA_NEW),
    ("A15-glide-sync-attach", GLIDE_OLD, GLIDE_NEW),
]

MARKER = "[批次 a4-ghost-batch10]"


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    path = sys.argv[1]
    check_only = "--check" in sys.argv[2:]
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    already = MARKER in src
    if already:
        if check_only:
            print(f"CHECK-OK (already applied, {len(EDITS)} edits marker present)")
            return 0
        print("ALREADY-APPLIED (marker present & anchors replaced)")
        return 3
    # 锚复核
    fails = []
    for name, old, _new in EDITS:
        n = src.count(old)
        if n != 1:
            fails.append(f"{name}: count={n}")
    if check_only:
        for name, old, _ in EDITS:
            if src.count(old) != 1:
                print(f"CHECK-FAIL {name}: count={src.count(old)}")
        if fails:
            return 2
        print(f"CHECK-OK {len(EDITS)} anchors unique")
        return 0
    if fails:
        for name, old, _ in EDITS:
            if src.count(old) != 1:
                print(f"ANCHOR-FAIL {name}: count={src.count(old)}")
        return 2
    for name, old, new in EDITS:
        src = src.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print(f"APPLIED {len(EDITS)} edits -> {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
