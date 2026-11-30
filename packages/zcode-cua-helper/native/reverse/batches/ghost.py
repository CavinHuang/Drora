#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ghost 虚拟光标域补丁（批次3，2026-11-20 取证）。

对 generate-mac-rebuilt.py 内嵌 C++ 模板的 5g ghost 段做 15 点替换：
  1  StableSessionIndex 规则精化（大写单字母 / -_. 尾段 / 尾段单字母）
  2  全局状态 + GhostEnsureInit 族（ready/ordered/ripples/真实屏幕 frames/seed 几何）
  3  ghostState 顶层改为 default 组锚定 + 真实 frames/ordered/ripples
  4  ghostInit 状态转移
  5  ghostShow 注释补证（恒 false 无副作用，保持）
  6  ghostHide 全组隐藏
  7  ghostMove 显形态 + 首放 seed
  8  ghostMoveTarget 参数规则修正（arg2 整数≥1 / arg3 ≥0 / gen 只走 EnsureInit）
  9  ghostBeginAction 参数校验 + enabled 门控建组
  10 ghostBeginActionWithTitle 不触发 init + occl=1
  11 ghostEndAction 缺席会话建墓碑组
  12 ghostClickRipple ripples 计数
  13 ghostShowFocusRect 收敛为 EnsureInit 幂等
  14 ghostSetControllerStatus string|null 语义
  15 ghostSetRequestSession 接受 null

证据标注：[S]=strings 逐字 / [E]=双 addon 探针实测（2026-11-20，本文件
batches/ghost.md 有逐条对照）/ [I]=按证据族推断。锚文本以批次1+2 合入后的
生成器现状为准；assert 失败即非零退出。
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve()
# 目标生成器：缺省=本脚本所在 batches/ 的上一级（仓库内 generate-mac-rebuilt.py）；
# 传参可指向副本（演练用：python3 ghost.py /tmp/xxx/generate-mac-rebuilt.py），
# 防止演练误伤仓库本体。
GEN = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else (HERE.parents[1] / "generate-mac-rebuilt.py")

FAILED: list[str] = []


def apply(text: str, anchor: str, old: str, new: str) -> str:
    n = text.count(old)
    if n != 1:
        FAILED.append(f"{anchor}: 出现 {n} 次（应为 1）")
        return text
    return text.replace(old, new, 1)


src = GEN.read_text(encoding="utf-8")

# ---------------------------------------------------------------- E1 StableSessionIndex
src = apply(src, "E1-StableSessionIndex", """static int32_t StableSessionIndex(const std::string &id) {
  // 规则层 [E]
  if (id.empty() || id == "default") return 0;
  if (id.size() == 1 && id[0] >= 'a' && id[0] <= 'z') return (id[0] - 'a') % 11;
  { // 纯数字 → n-1
    bool allDigit = !id.empty();
    for (char c : id) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
    if (allDigit) { long n = strtol(id.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
  }
  static const std::map<std::string, int32_t> kProbed = {  // [E] 实测覆盖表
@@GHOST_SESSION_PROBE_TABLE@@
  };
  auto it = kProbed.find(id);
  if (it != kProbed.end()) return it->second;
  size_t dash = id.rfind('-');
  if (dash != std::string::npos) {  // agent-N 尾数规则 [E]
    std::string tail = id.substr(dash + 1);
    bool allDigit = !tail.empty();
    for (char c : tail) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
    if (allDigit) { long n = strtol(tail.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
  }
  return (int32_t)(Fnv1a32(id) % 11);  // [I] 兜底
}""", """static int32_t StableSessionIndex(const std::string &id) {
  // 规则层 [E]（2026-11-20 r8/r9 扩充：52 键官方实测全对，含大写单字母与 -_. 尾段族）
  if (id.empty() || id == "default") return 0;
  // 单字母 a-z 与 A-Z 同序（'A'→0、'Q'→5、'Z'→3、'b'→1、'y'→2 实测）
  if (id.size() == 1 && isalpha((unsigned char)id[0]))
    return (int32_t)((tolower((unsigned char)id[0]) - 'a') % 11);
  { // 纯数字 → n-1（"0" 因 n<1 落入覆盖表/fnv，实测 idx7）
    bool allDigit = !id.empty();
    for (char c : id) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
    if (allDigit) { long n = strtol(id.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
  }
  static const std::map<std::string, int32_t> kProbed = {  // [E] 实测覆盖表
@@GHOST_SESSION_PROBE_TABLE@@
  };
  auto it = kProbed.find(id);
  if (it != kProbed.end()) return it->second;
  // 尾段规则 [E]：分隔符族 - _ .（"s-a"→0、"s_1"→0、"s.a"→0、"x-Q"→5 实测锁死）；
  // 尾段纯数 n≥1 → n-1（agent-N 族）；尾段单字母（大小写同序）→ 序号
  size_t sep = id.find_last_of("-_.");
  if (sep != std::string::npos) {
    std::string tail = id.substr(sep + 1);
    if (!tail.empty()) {
      bool allDigit = true;
      for (char c : tail) if (!isdigit((unsigned char)c)) { allDigit = false; break; }
      if (allDigit) { long n = strtol(tail.c_str(), nullptr, 10); if (n >= 1) return (int32_t)((n - 1) % 11); }
      if (tail.size() == 1 && isalpha((unsigned char)tail[0]))
        return (int32_t)((tolower((unsigned char)tail[0]) - 'a') % 11);
    }
  }
  // fnv1a 兜底：30+ 新键（z2/sub-3/e1/sessA-D/AA/会话一/agent-0…）实测与官方逐一相符
  return (int32_t)(Fnv1a32(id) % 11);  // [E] 2026-11-20 扩充验证
}""")

# ---------------------------------------------------------------- E2 全局状态 + EnsureInit 族
src = apply(src, "E2-globals+EnsureInit", """static std::map<std::string, GhostGroup> g_ghostGroups;
static bool g_ghostEnabled = false;
static bool g_ghostMultiCursor = true;
static bool g_ghostCapture = false;
static bool g_ghostController = false;
static int g_ghostGen = 1;
static void GhostEnsureDefaultShown() {
  GhostGroup &g = g_ghostGroups["default"];  // [E] move/ripple → default 组显形态
  g.multi = false; g.shown = true;
  g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
  g.pendingRipple = false; g.placed = true; g.animating = true;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g_ghostGen += 2;
}""", """static std::map<std::string, GhostGroup> g_ghostGroups;
static bool g_ghostEnabled = false;
static bool g_ghostMultiCursor = true;
static bool g_ghostCapture = false;
static bool g_ghostController = false;
static int g_ghostGen = 1;
// 批次3 新增全局（全部 [E] 2026-11-20 双 addon 探针）：ready=EnsureGhostInit 一次位、
// ordered=windowOrderedIn、ripples=涟漪计数（r6: 0→1→2 仅成功调用）、frames=真实屏幕帧。
static bool g_ghostReady = false;
static bool g_ghostOrdered = false;
static int g_ghostRipples = 0;
struct GhostFrame { double x, y, w, h; };
static std::vector<GhostFrame> g_ghostFrames;
static void GhostCollectFrames() {
  // [E] 官方 init 后 windowFrames=[[0,0,1512,982]]（本机主屏）=CGDisplayBounds 原值；
  // AppKit overlay 取位数据无 TCC 门（与 displays() 的截屏 preflight 门不同源）。
  g_ghostFrames.clear();
  uint32_t ids[16] = {0};
  uint32_t count = 0;
  if (CGGetActiveDisplayList(16, ids, &count) != kCGErrorSuccess) return;
  for (uint32_t i = 0; i < count; i++) {  // CGGetActiveDisplayList 首位=主屏
    CGRect rb = CGDisplayBounds(ids[i]);
    GhostFrame f = {rb.origin.x, rb.origin.y, rb.size.width, rb.size.height};
    g_ghostFrames.push_back(f);
  }
}
static int GhostScreenIndexForPoint(double x, double y) {
  // [I] 单显示器实测恒 0；geometry selftest 的 nearest 语义（无命中→主屏 0）
  for (size_t i = 0; i < g_ghostFrames.size(); i++) {
    const GhostFrame &f = g_ghostFrames[i];
    if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) return (int)i;
  }
  return 0;
}
static void GhostEnsureInit() {
  // [E] 幂等一次性初始化（官方 EnsureGhostInit 符号对应）：ready/ignoresMouseEvents 置位、
  // gen+1（仅此一处加）、默认组以 occl=1 形态建立、frames 收集。触发面实测：
  // init/move/ripple/moveTarget/focusRect/ctl(string|null)/beginAction(enabled)/endAction(建组)；
  // 不触发：bat(r10 ready:false)/show/srs/turnEnd/remove/setCapture/setEnabled。
  if (g_ghostReady) return;
  g_ghostReady = true;
  GhostCollectFrames();
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;  // [E] init 后默认组 occl=1 余零
  g.occlusionUncertainMisses = 0;
  g.pendingRipple = false; g.placed = false; g.animating = false;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g.hasXY = false; g.x = 0; g.y = 0;
  g_ghostGen += 1;  // [E] 1→2 一次性（后续 move/ripple/moveTarget/ctl 均不再加）
}
static void GhostPlaceDefaultShown(double tx, double ty) {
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
}""")

# ---------------------------------------------------------------- E3 ghostState
src = apply(src, "E3-ghostState", """Napi::Value Mac_ghostState(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object r = Napi::Object::New(env);  // [E] 23 键
  bool anyShown = false; double idle = 0, occl = 0, fb = 0;
  for (const auto &kv : g_ghostGroups) {
    anyShown = anyShown || kv.second.shown;
    idle = std::max(idle, kv.second.idleAlpha);
    occl = std::max(occl, kv.second.occlusionAlpha);
    fb = std::max(fb, kv.second.feedbackAlpha);
  }
  r.Set("ready", Napi::Boolean::New(env, false));
  r.Set("enabled", Napi::Boolean::New(env, g_ghostEnabled));
  r.Set("shown", Napi::Boolean::New(env, anyShown));
  r.Set("tracking", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, 0));
  r.Set("ignoresMouseEvents", Napi::Boolean::New(env, false));
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, g_ghostMultiCursor));
  r.Set("displayGeneration", Napi::Number::New(env, g_ghostGen));
  r.Set("sessionCount", Napi::Number::New(env, (double)g_ghostGroups.size()));
  r.Set("idleAlpha", Napi::Number::New(env, idle));
  r.Set("occlusionAlpha", Napi::Number::New(env, occl));
  r.Set("feedbackAlpha", Napi::Number::New(env, fb));
  r.Set("occlusionUncertainMisses", Napi::Number::New(env, 0));
  r.Set("pendingRipple", Napi::Boolean::New(env, false));
  r.Set("keyPulseActive", Napi::Boolean::New(env, false));
  r.Set("cue", Napi::String::New(env, "none"));
  r.Set("x", env.Null());
  r.Set("y", env.Null());
  r.Set("controllerActive", Napi::Boolean::New(env, g_ghostController));
  r.Set("windowOrderedIn", Napi::Boolean::New(env, false));
  r.Set("windowFrames", Napi::Array::New(env, 0));
  r.Set("windowFrame", env.Null());
  Napi::Object groups = Napi::Object::New(env);
  for (const auto &kv : g_ghostGroups) groups.Set(kv.first, GhostGroupObj(env, kv.first, kv.second));
  r.Set("groups", groups);
  return r;
}""", """Napi::Value Mac_ghostState(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object r = Napi::Object::New(env);  // [E] 23 键
  // [E] 顶层 shown/idle/occl/fb/x/y 锚定 default 组（beginEn 实测：会话组 sQ shown:true
  // 而顶层 shown:false、idle:0/occl:1/fb:0=default 值），无 default 时全零/null（pre-init 实测）。
  const GhostGroup *def = nullptr;
  auto dit = g_ghostGroups.find("default");
  if (dit != g_ghostGroups.end()) def = &dit->second;
  r.Set("ready", Napi::Boolean::New(env, g_ghostReady));
  r.Set("enabled", Napi::Boolean::New(env, g_ghostEnabled));
  r.Set("shown", Napi::Boolean::New(env, def ? def->shown : false));
  r.Set("tracking", Napi::Boolean::New(env, false));
  r.Set("ripples", Napi::Number::New(env, (double)g_ghostRipples));
  r.Set("ignoresMouseEvents", Napi::Boolean::New(env, g_ghostReady));  // [E] init 前后翻转
  r.Set("multiCursorEnabled", Napi::Boolean::New(env, g_ghostMultiCursor));
  r.Set("displayGeneration", Napi::Number::New(env, g_ghostGen));
  r.Set("sessionCount", Napi::Number::New(env, (double)g_ghostGroups.size()));
  r.Set("idleAlpha", Napi::Number::New(env, def ? def->idleAlpha : 0));
  r.Set("occlusionAlpha", Napi::Number::New(env, def ? def->occlusionAlpha : 0));
  r.Set("feedbackAlpha", Napi::Number::New(env, def ? def->feedbackAlpha : 0));
  r.Set("occlusionUncertainMisses", Napi::Number::New(env, 0));
  r.Set("pendingRipple", Napi::Boolean::New(env, false));
  r.Set("keyPulseActive", Napi::Boolean::New(env, false));
  r.Set("cue", Napi::String::New(env, "none"));
  r.Set("x", def && def->hasXY ? (Napi::Value)Napi::Number::New(env, def->x) : (Napi::Value)env.Null());
  r.Set("y", def && def->hasXY ? (Napi::Value)Napi::Number::New(env, def->y) : (Napi::Value)env.Null());
  r.Set("controllerActive", Napi::Boolean::New(env, g_ghostController));
  r.Set("windowOrderedIn", Napi::Boolean::New(env, g_ghostOrdered));
  // [E] frames=EnsureInit 时收集的真实屏幕帧（[[0,0,1512,982]]），windowFrame=首帧
  Napi::Array frames = Napi::Array::New(env, (uint32_t)g_ghostFrames.size());
  for (size_t i = 0; i < g_ghostFrames.size(); i++) {
    Napi::Array f = Napi::Array::New(env, 4);
    f[(uint32_t)0] = Napi::Number::New(env, g_ghostFrames[i].x);
    f[(uint32_t)1] = Napi::Number::New(env, g_ghostFrames[i].y);
    f[(uint32_t)2] = Napi::Number::New(env, g_ghostFrames[i].w);
    f[(uint32_t)3] = Napi::Number::New(env, g_ghostFrames[i].h);
    frames[(uint32_t)i] = f;
  }
  r.Set("windowFrames", frames);
  if (g_ghostFrames.empty()) {
    r.Set("windowFrame", env.Null());
  } else {
    Napi::Array f0 = Napi::Array::New(env, 4);
    f0[(uint32_t)0] = Napi::Number::New(env, g_ghostFrames[0].x);
    f0[(uint32_t)1] = Napi::Number::New(env, g_ghostFrames[0].y);
    f0[(uint32_t)2] = Napi::Number::New(env, g_ghostFrames[0].w);
    f0[(uint32_t)3] = Napi::Number::New(env, g_ghostFrames[0].h);
    r.Set("windowFrame", f0);
  }
  Napi::Object groups = Napi::Object::New(env);
  for (const auto &kv : g_ghostGroups) groups.Set(kv.first, GhostGroupObj(env, kv.first, kv.second));
  r.Set("groups", groups);
  return r;
}""")

# ---------------------------------------------------------------- E4 ghostInit
src = apply(src, "E4-ghostInit", """Napi::Value Mac_ghostInit(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 对照）：恒 true（初始化幂等成功）。overlay 真实渲染在
  // ghostShow（画窗批次），Init 仅状态登记。
  (void)info;
  return Napi::Boolean::New(info.Env(), true);  // [E] 探针环境全形态 false
}""", """Napi::Value Mac_ghostInit(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 noUI/r4 对照）：恒 true（垃圾参同 true）；状态转移=EnsureInit
  // （ready:true、ignoresMouseEvents:true、gen 1→2、默认组 occl=1、frames 收集）；幂等
  // （r4 init2 无变化）。真实开窗渲染由 move/ripple 触发（windowOrderedIn）。
  (void)info;
  GhostEnsureInit();
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E5 ghostShow
src = apply(src, "E5-ghostShow", """Napi::Value Mac_ghostShow(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}""", """Napi::Value Mac_ghostShow(const Napi::CallbackInfo &info) {
  // [E] 探针环境全形态 false 且零副作用（fresh/inited/shown/moveTarget 预备/enabled 五态
  // 实测，r2/r5/r10）：headless node 无 NSApp 激活上下文，官方 Show 走失败路径。真开窗
  // 路径不可观测→形态对齐到 false（见 batches/ghost.md 限制清单）。
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}""")

# ---------------------------------------------------------------- E6 ghostHide
src = apply(src, "E6-ghostHide", """Napi::Value Mac_ghostHide(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), true);  // [E] 无状态副作用
}""", """Napi::Value Mac_ghostHide(const Napi::CallbackInfo &info) {
  // [E] 恒 true（含垃圾参/fresh，r2/r7 a0）；副作用=全部组隐藏（shown/三 alpha→0，含会话组
  // ——r7 s1 组 occl 1→0）+windowOrderedIn→false；placed/animating/x/y/screenIdx/ripples/
  // 组本身保留（r6 f_after_hide）。
  (void)info;
  for (auto &kv : g_ghostGroups) {
    kv.second.shown = false;
    kv.second.idleAlpha = 0; kv.second.occlusionAlpha = 0; kv.second.feedbackAlpha = 0;
  }
  g_ghostOrdered = false;
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E7 ghostMove
src = apply(src, "E7-ghostMove", """Napi::Value Mac_ghostMove(const Napi::CallbackInfo &info) {
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) return Napi::Boolean::New(info.Env(), false);
  GhostEnsureDefaultShown();  // [E] +2 gen/sessionCount/alphas
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostMove(const Napi::CallbackInfo &info) {
  // [E] 两数字→true（含负坐标 move(-50,-50)；("x")/单参→false）；EnsureInit+显形态+
  // ordered；gen 仅在首帧 EnsureInit 时 +1（r2 后续 move gen 不变）。
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) return Napi::Boolean::New(info.Env(), false);
  double tx = info[0].As<Napi::Number>().DoubleValue();
  double ty = info[1].As<Napi::Number>().DoubleValue();
  GhostEnsureInit();
  GhostPlaceDefaultShown(tx, ty);
  g_ghostOrdered = true;  // [E] move 即开窗排入（r6 f_after_move ordered:true）
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E8 ghostMoveTarget
src = apply(src, "E8-ghostMoveTarget", """Napi::Value Mac_ghostMoveTarget(const Napi::CallbackInfo &info) {
  // [E] ≥4 数字且第三参 screenIdx≥0 → true；有效时建 default 组（placed/animating true、
  // shown:false、idle 1、occl/fb 0——与 move 的 shown 形态不同）+gen+2；(1,2,-1,1)→false 无副作用
  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||
      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))
    return Napi::Boolean::New(info.Env(), false);
  if (info[2].As<Napi::Number>().DoubleValue() < 0)
    return Napi::Boolean::New(info.Env(), false);
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = false;
  g.idleAlpha = 1; g.occlusionAlpha = 0; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = true; g.animating = true;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g_ghostGen += 2;
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostMoveTarget(const Napi::CallbackInfo &info) {
  // [E] 反汇编+实测（2026-11-20 r4/r5/r7）：≥4 参全数字；arg2 须整数值 ≥1
  // （0/-1/1.5/(400,400,0,pid)→false；1/2/3/100→true——早前批次「screenIdx≥0」结论勘误，
  // 官方 0 反而 false）；arg3 须 ≥0（-1→false，0/5/99999→true）。成功形态：EnsureInit+
  // default 组 placed/animating:true、shown:false（不置显，r5 mt2 隐藏态仍 false）、
  // idle:1/occl:0/fb:0（r4 fresh 实测）、scr=ScreenIndexForPoint、首放 seed x/y；
  // gen 仅 EnsureInit 一次性 +1（既有组再调用不变，r5 全程 gen:2）。
  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||
      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))
    return Napi::Boolean::New(info.Env(), false);
  double a2 = info[2].As<Napi::Number>().DoubleValue();
  double a3 = info[3].As<Napi::Number>().DoubleValue();
  if (!(a2 >= 1.0) || a2 != std::floor(a2)) return Napi::Boolean::New(info.Env(), false);
  if (!(a3 >= 0.0)) return Napi::Boolean::New(info.Env(), false);
  double tx = info[0].As<Napi::Number>().DoubleValue();
  double ty = info[1].As<Napi::Number>().DoubleValue();
  GhostEnsureInit();
  GhostGroup &g = g_ghostGroups["default"];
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
  }
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E9 ghostBeginAction
src = apply(src, "E9-ghostBeginAction", """Napi::Value Mac_ghostBeginAction(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}""", """Napi::Value Mac_ghostBeginAction(const Napi::CallbackInfo &info) {
  // [E] ≥2 参且 arg0 数字、arg1 字符串或数字 → true（("s")/("a","b")→false；(0,5)/(1,2,3)
  // →true，多余参忽略）；组仅在 enabled 且 arg1 为字符串时创建（数字 arg1 → true 零副作用，
  // parity 实测官方不建组；未 enabled 同样零副作用——r7/r8/r10 三态门控）。
  if (info.Length() < 2 || !IsArgNumber(info, 0) ||
      (!IsArgString(info, 1) && !IsArgNumber(info, 1)))
    return Napi::Boolean::New(info.Env(), false);
  if (g_ghostEnabled && IsArgString(info, 1)) {
    std::string session = info[1].As<Napi::String>().Utf8Value();
    bool wasReady = g_ghostReady;
    GhostEnsureInit();  // [E] r10 beginEn：init 副作用齐全（gen+1/frames/默认组）
    // [E] ordered 仅在本次触发 init 时置位（r10 beginEn fresh→true；已 init 的隐藏态
    // begin→保持 false，parity 实测；setEnabled(true) fresh 不 init 不置位——专项探针证）
    if (!wasReady) g_ghostOrdered = true;
    // [E] r8 a1/b0：会话组 shown:true、idle/occl/fb=1、placed/animating:false、badge 空、
    // 会话色（ghost 隐藏时同样 shown:true——r8 b0 e3）
    GhostGroup &g = g_ghostGroups[session];
    g.multi = true; g.shown = true;
    g.idleAlpha = 1; g.occlusionAlpha = 1; g.feedbackAlpha = 1;
    g.pendingRipple = false; g.placed = false; g.animating = false;
    g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(session);
  }
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E10 ghostBeginActionWithTitle
src = apply(src, "E10-ghostBeginActionWithTitle", """Napi::Value Mac_ghostBeginActionWithTitle(const Napi::CallbackInfo &info) {
  // [E] 生产签名 (0, sessionKey, title)：建会话组（multi/occl/badge/会话色），gen 不变
  if (info.Length() < 3 || !IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2))
    return Napi::Boolean::New(info.Env(), false);
  std::string session = info[1].As<Napi::String>().Utf8Value();
  std::string title = info[2].As<Napi::String>().Utf8Value();
  GhostGroup &g = g_ghostGroups[session];
  g.multi = true; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 0; g.feedbackAlpha = 0;  // [E] occl 官方 0/1 跨轮翻转（异步遮蔽态），取多数 0
  g.pendingRipple = false; g.placed = false; g.animating = false;
  g.screenIdx = -1; g.badgeText = title; g.fillHex = SessionFillForId(session);
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostBeginActionWithTitle(const Napi::CallbackInfo &info) {
  // [E] ≥3 参（arg0 数字/arg1,2 字符串；多余忽略——(0,"sH2","T",9)→true；(0,"sH")→false）；
  // 不触发 EnsureInit（r10 fresh bat 后 ready:false/gen:1/frames:0）；建组恒发生（无 enabled
  // 门控，与 beginAction 相异）；gen 不变。组形态 [E] r3/r6/r10：shown:false、idle:0、
  // occl:1（即时读三证；官方异步遮蔽探测可翻 0——早前批次「取多数 0」勘误为 1）、fb:0。
  if (info.Length() < 3 || !IsArgNumber(info, 0) || !IsArgString(info, 1) || !IsArgString(info, 2))
    return Napi::Boolean::New(info.Env(), false);
  std::string session = info[1].As<Napi::String>().Utf8Value();
  std::string title = info[2].As<Napi::String>().Utf8Value();
  GhostGroup &g = g_ghostGroups[session];
  g.multi = true; g.shown = false;
  g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = false; g.animating = false;
  g.screenIdx = -1; g.badgeText = title; g.fillHex = SessionFillForId(session);
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E11 ghostEndAction
src = apply(src, "E11-ghostEndAction", """Napi::Value Mac_ghostEndAction(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostEndAction(const Napi::CallbackInfo &info) {
  // [E] 无校验恒 true（()→true、("s")→true）；字符串会话缺席→EnsureInit+建墓碑组
  // （shown:false、idle:0、occl:1、fb:0、badge 空、会话色——r6 nope/sessC、r7 s1、r10 sW）；
  // 会话在场→纯 no-op（r7 b3）；非字符串参不建组 [I]。
  if (info.Length() >= 1 && IsArgString(info, 0)) {
    std::string s = info[0].As<Napi::String>().Utf8Value();
    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {
      GhostEnsureInit();
      GhostGroup &g = g_ghostGroups[s];
      g.multi = true; g.shown = false;
      g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
      g.pendingRipple = false; g.placed = false; g.animating = false;
      g.screenIdx = -1; g.badgeText = ""; g.fillHex = SessionFillForId(s);
    }
  }
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E12 ghostClickRipple
src = apply(src, "E12-ghostClickRipple", """Napi::Value Mac_ghostClickRipple(const Napi::CallbackInfo &info) {
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) return Napi::Boolean::New(info.Env(), false);
  GhostEnsureDefaultShown();  // [E] 同 move
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostClickRipple(const Napi::CallbackInfo &info) {
  // [E] 两数字→true（单参→false）；显形态同 move（r10 fresh ripple 全量对照）+
  // ripples 计数 +1（仅成功调用，r6: 0→1→2）。
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1)) return Napi::Boolean::New(info.Env(), false);
  double tx = info[0].As<Napi::Number>().DoubleValue();
  double ty = info[1].As<Napi::Number>().DoubleValue();
  GhostEnsureInit();
  GhostPlaceDefaultShown(tx, ty);
  g_ghostOrdered = true;
  g_ghostRipples += 1;
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E13 ghostShowFocusRect
src = apply(src, "E13-ghostShowFocusRect", """Napi::Value Mac_ghostShowFocusRect(const Napi::CallbackInfo &info) {
  // [E] 4 数字 → true；default 组缺席时创建（occl=1 风格）+gen+1；组已存在（如 move 后）则 no-op
  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||
      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))
    return Napi::Boolean::New(info.Env(), false);
  if (g_ghostGroups.find("default") == g_ghostGroups.end()) {
    GhostGroup &g = g_ghostGroups["default"];
    g.multi = false; g.shown = false; g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
    g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
    g_ghostGen += 1;
  }
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostShowFocusRect(const Napi::CallbackInfo &info) {
  // [E] 4 数字→true（3 参/含非数字→false，r7）；组缺席时由 EnsureInit 建默认组
  // （occl=1 形态+gen+1 一次性，即早前批次 [E] 的「创建+gen+1」——两批证据同形归一）；
  // 组在场→纯 no-op（noUI state_after_focusrect/r6 f_after_focusrect 均零变化）。
  if (info.Length() < 4 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1) ||
      !IsArgNumber(info, 2) || !IsArgNumber(info, 3))
    return Napi::Boolean::New(info.Env(), false);
  GhostEnsureInit();
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E14 ghostSetControllerStatus
src = apply(src, "E14-ghostSetControllerStatus", """Napi::Value Mac_ghostSetControllerStatus(const Napi::CallbackInfo &info) {
  // [E] 字符串 → true（default 组 occl=1 + gen+1 + controllerActive）；bool/空 → false
  if (!IsArgString(info, 0)) return Napi::Boolean::New(info.Env(), false);
  g_ghostController = true;
  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false; g.shown = false; g.idleAlpha = 0; g.occlusionAlpha = 1; g.feedbackAlpha = 0;
  g.pendingRipple = false; g.placed = false; g.animating = false;
  g.screenIdx = -1; g.badgeText = ""; g.fillHex = "#1F8CFF";
  g_ghostGen += 1;
  return Napi::Boolean::New(info.Env(), true);
}""", """Napi::Value Mac_ghostSetControllerStatus(const Napi::CallbackInfo &info) {
  // [E] string|null→true（r2 null:true；r6 "":true）；bool/缺参→false。非空串→
  // controllerActive=true；null/""→清除为 false（r6 ctl(null) 后 ctl:false、r7 d0
  // ctl("x")→true 再 ctl("")→false）。不触碰任何组形态（r6 f_after_ctl：已显组原样
  // 保留——早前批次「重置 default 组」勘误）；fresh 时 EnsureInit（gen+1/默认组，
  // 与早前批次 [E] 一致）。生产文案见 exe strings：`ZCode Computer Use · <source> v<ver> · PID <pid>`。
  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  GhostEnsureInit();
  if (info[0].IsNull()) {
    g_ghostController = false;
  } else {
    g_ghostController = !info[0].As<Napi::String>().Utf8Value().empty();
  }
  return Napi::Boolean::New(info.Env(), true);
}""")

# ---------------------------------------------------------------- E15 ghostSetRequestSession
src = apply(src, "E15-ghostSetRequestSession", """Napi::Value Mac_ghostSetRequestSession(const Napi::CallbackInfo &info) {
  if (!IsArgString(info, 0)) return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), true);  // [E] 无状态副作用
}""", """Napi::Value Mac_ghostSetRequestSession(const Napi::CallbackInfo &info) {
  // [E] string|null→true（r2 setRequestSession(null)→true——生产 finally 链
  // setRequestSession(null)；r7 f0/f1 零状态副作用）；其他形态→false。
  if (info.Length() < 1 || !(IsArgString(info, 0) || info[0].IsNull()))
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), true);
}""")

if FAILED:
    for f in FAILED:
        print("锚缺失:", f, file=sys.stderr)
    sys.exit(1)

GEN.write_text(src, encoding="utf-8")
print(f"ghost 域补丁完成：15 点替换全部命中 → {GEN}")
