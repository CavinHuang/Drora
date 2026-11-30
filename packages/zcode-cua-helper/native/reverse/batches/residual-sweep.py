#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次 residual-sweep：对照残差清扫（2026-11-20）。

上轮 v2 残差 4 格 + v1 matrix 遗留差异中仍存在的实现差，逐格归因后修复：
  P1-P4 epoch 模型重写（v2 ack_first_after_second 格 + 全套官方语义）
  P5   displays scale_factor 公式（v1 displays["x"] 残差格）
  P6   elementAtPoint 条件键 subrole/title/description（v1 elementAtPoint[1,2] 残差格）
  P7   screenCaptureProbeWindows：mask 0x11/过滤族/空名 title null/SkyLight accepts（v1 残差格）
  P8   preventActivation 门控 12 函数（v1 typeTextGlobal[""] 残差格的真根因 + 同族）
用法：python3 residual-sweep.py（读 generate-mac-rebuilt.py → 逐锚 assert → 替换 → 写回；
assert 失败非零退出并打印锚名）。证据细节见 residual-sweep.md。
"""
import os.path as osp
import sys

GEN = osp.normpath(osp.join(osp.dirname(osp.abspath(__file__)), "..", "generate-mac-rebuilt.py"))

with open(GEN, encoding="utf-8") as f:
    src = f.read()
orig = src
applied = []


def patch(name, old, new):
    global src
    n = src.count(old)
    assert n == 1, f"锚 [{name}] 命中 {n} 处（期望 1）"
    src = src.replace(old, new)
    applied.append(name)


def patch_span(name, start_marker, end_marker, new_text):
    """把 [start_marker, end_marker] 闭区间整段替换为 new_text（规避长注释锚的换行脆断）。"""
    global src
    assert src.count(start_marker) == 1, f"span 锚头 [{name}] 命中 {src.count(start_marker)} 处"
    i = src.find(start_marker)
    j = src.find(end_marker, i)
    assert j != -1 and src.find(end_marker, j + 1) == -1, f"span 锚尾 [{name}] 不唯一或缺失"
    src = src[:i] + new_text + src[j + len(end_marker):]
    applied.append(name)


# --------------------------------------------------------------------------
# P1 epoch 状态模型：旧「全局计数器 + per-pid 单租约覆盖」→ 官方「per-pid 计数器 +
# 已发窗口（末 4）+ delivered FIFO（≤32）+ 一次性 release」。
# 证据：官方符号 MarkCaptureEpochDelivered(int,ull)/DiscardCaptureEpoch(int,ull)/
# CaptureEpochGuard::Commit()；反汇编 0x30f08/0x33244/0x3a6ec；行为双 addon 探针
# epoch-semantics.mjs / epoch-semantics2.mjs（S1-S6/T1-T3）。
# --------------------------------------------------------------------------
patch_span("epoch_state", "static int32_t g_captureEpoch = 0;",
           "static std::unordered_map<int32_t, int32_t> g_captureLeaseByPid;",
"""// —— capture epoch 模型（2026-11-20 residual-sweep 批次按官方 0.6.5 反汇编+探针重写）——
// 官方结构 [S]（ax_native.node 符号表：MarkCaptureEpochDelivered(int, unsigned long long)、
// DiscardCaptureEpoch(int, unsigned long long)、CaptureEpochGuard::Commit()；反汇编
// 0x30f08 / 0x33244 / 0x3a6ec）：
//   一把 mutex；unordered_map<int32_t, vector<uint64_t>>（每 pid 已发 epoch 窗口）；
//   vector<pair<int32_t,uint64_t>>（已确认 delivered FIFO）；每 pid 独立计数器。
// 行为语义 [E]（epoch-semantics/2 双 addon 探针，2026-11-20 官方侧逐条实测）：
//   ack(pid, epoch)：epoch 在该 pid 已发窗口内 → true（幂等，重复 ack 恒 true，
//   S1 三连 ack 全 true；跨代旧 epoch 仍 true，S2/S3——v2 残差格
//   ack_first_after_second 官方=true 旧自建=false 即此）；窗口外（未发放/已裁剪）→
//   false（S6：未来值/0/-1 均 false）。
//   release(pid, epoch)：从已发窗口一次性移除；命中 true，移除后同 epoch ack 必
//   false（S4）；对旧世代 epoch 同样可 release（release(i1) 旧代 → true）。
//   Commit：发放 push 后窗口超 4 条裁为末 4 条（[S] 0x3350 cmp #0x21：字节数≥33 即
//   5 条触发；[E] T1：连发 6 个后 ack 前两代 → false）。
//   delivered FIFO 超 32 条（[S] 0x311f8 cmp #0x201 字节：33 条×16B≥513 触发）弹出
//   最旧确认并同步移出已发窗口——该路径被 4 条已发窗口先行 gating，NAPI 面不可单独
//   观测（T3 34 连发实测前 30 个 ack false 均因窗口），按反汇编照抄保形态。
//   per-pid 计数从 1 起（[E] S5：pid A 序列 10,11,12 与 pid B 序列 1,2 并行不串号；
//   T2：release 清空窗口后下一 epoch 续号 7 而非回 1——计数器独立于窗口表）。
//   死 pid capture 不消耗序号（[E]：dead-pid null 后首个 live epoch 仍为 1）。
// 修复原因：旧「单租约覆盖」模型 ack 幂等/旧代/重复确认全误报 false，且计数器全局
// 而非 per-pid（v2 残差格 ack_first_after_second 官方=true 旧自建=false 即其一面）。
static std::mutex g_epochMu;
static std::unordered_map<int32_t, std::vector<uint64_t>> g_epochIssuedByPid;
static std::unordered_map<int32_t, uint64_t> g_epochNextByPid;
static std::vector<std::pair<int32_t, uint64_t>> g_epochDelivered;
// capture 成功路径发放 epoch：per-pid 计数 +push 已发窗口 + 末 4 裁剪（=官方 Commit）。
static uint64_t EpochIssueForPid(int32_t pid) {
  std::lock_guard<std::mutex> lk(g_epochMu);
  uint64_t e = ++g_epochNextByPid[pid];  // 默认 0 → 前置自增首个为 1（[E] 官方首调=1）
  std::vector<uint64_t> &w = g_epochIssuedByPid[pid];
  w.push_back(e);
  if (w.size() * sizeof(uint64_t) >= 0x21) w.erase(w.begin(), w.end() - 4);  // [S] 0x3350
  return e;
}
// ack：确认幂等入 FIFO（=官方 MarkCaptureEpochDelivered 0x30f08）。
static bool EpochMarkDelivered(int32_t pid, uint64_t epoch) {
  std::lock_guard<std::mutex> lk(g_epochMu);
  auto it = g_epochIssuedByPid.find(pid);
  if (it == g_epochIssuedByPid.end()) return false;
  std::vector<uint64_t> &w = it->second;
  if (std::find(w.begin(), w.end(), epoch) == w.end()) return false;
  bool found = false;
  for (const auto &p : g_epochDelivered)
    if (p.first == pid && p.second == epoch) { found = true; break; }
  if (!found) g_epochDelivered.push_back({pid, epoch});
  while (g_epochDelivered.size() * 16 >= 0x201) {  // [S] 0x311f8：>32 条弹出最旧确认
    std::pair<int32_t, uint64_t> front = g_epochDelivered.front();
    g_epochDelivered.erase(g_epochDelivered.begin());
    auto it2 = g_epochIssuedByPid.find(front.first);
    if (it2 != g_epochIssuedByPid.end()) {
      auto &w2 = it2->second;
      auto pos = std::find(w2.begin(), w2.end(), front.second);
      if (pos != w2.end()) w2.erase(pos);
      if (w2.empty()) g_epochIssuedByPid.erase(it2);
    }
  }
  return true;
}
// release：已发窗口一次性移除 + delivered FIFO 同步摘除（=官方 DiscardCaptureEpoch
// 0x3a6ec：先清 Entry 元素缓存、再 epoch 表移除、末段 0x3a9ac 扫 delivered 摘同对）。
static bool EpochDiscard(int32_t pid, uint64_t epoch) {
  std::lock_guard<std::mutex> lk(g_epochMu);
  bool removed = false;
  auto it = g_epochIssuedByPid.find(pid);
  if (it != g_epochIssuedByPid.end()) {
    auto &w = it->second;
    auto pos = std::find(w.begin(), w.end(), epoch);
    if (pos != w.end()) {
      w.erase(pos);
      removed = true;
    }
    if (w.empty()) g_epochIssuedByPid.erase(it);  // [S] 0x3a970 __hash_table::remove
  }
  for (auto dit = g_epochDelivered.begin(); dit != g_epochDelivered.end(); ++dit)
    if (dit->first == pid && dit->second == epoch) { g_epochDelivered.erase(dit); break; }
  return removed;
}""")

# P2 发放点：全局 ++g_captureEpoch → per-pid 发放
patch("epoch_issue", """  r.Set("capture_epoch", Napi::Number::New(env, ++g_captureEpoch));""",
"""  const uint64_t epochVal = EpochIssueForPid(pid);
  r.Set("capture_epoch", Napi::Number::New(env, (double)epochVal));""")

# P3 旧租约登记行删除（发放已并入 EpochIssueForPid）
patch("epoch_register", """  // capture 成功路径登记租约：同 pid 新 capture 覆盖旧表项（旧 epoch 即刻过期）。
  g_captureLeaseByPid[pid] = g_captureEpoch;""",
"""  // epoch 发放已并入上方 EpochIssueForPid（旧「单租约覆盖」登记删除：官方为 per-pid
  // 已发窗口语义，见模型注释；[E] 2026-11-20 双 addon 探针勘误）。""")

# --------------------------------------------------------------------------
# P4 ack/release NAPI 面：参数域按官方反汇编（Length≥2/双 number/pid∈(0,INT32_MAX] 整值/
# epoch∈(0,2^53-1] 整值，不满足返回 false 不抛）+ 语义改走 MarkDelivered/Discard。
# --------------------------------------------------------------------------
patch("epoch_ack_release", """Napi::Value Mac_ackCaptureEpoch(const Napi::CallbackInfo &info) {
  // capture lease 确认（2026-11-20 实现化，替换恒 false 桩）：仅当 (pid, epoch) 是该
  // pid 最新且未被确认/释放的租约时通过；通过即关闭租约（一次性确认）。
  // 参数缺失/类型不符/无租约/epoch 已被新 capture 覆盖/已 release → false。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  const int32_t epoch = info[1].As<Napi::Number>().Int32Value();
  auto it = g_captureLeaseByPid.find(pid);
  const bool ok = it != g_captureLeaseByPid.end() && it->second == epoch;
  if (ok) g_captureLeaseByPid.erase(it);
  return Napi::Boolean::New(info.Env(), ok);
}
Napi::Value Mac_releaseCaptureEpoch(const Napi::CallbackInfo &info) {
  // capture lease 显式释放（2026-11-20 实现化）：命中当前租约即移除并返回 true；
  // 无租约/不匹配（含已被新 capture 覆盖）返回 false。释放后同 epoch 的 ack 必 false。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  const int32_t epoch = info[1].As<Napi::Number>().Int32Value();
  auto it = g_captureLeaseByPid.find(pid);
  const bool ok = it != g_captureLeaseByPid.end() && it->second == epoch;
  if (ok) g_captureLeaseByPid.erase(it);
  return Napi::Boolean::New(info.Env(), ok);
}""",
"""Napi::Value Mac_ackCaptureEpoch(const Napi::CallbackInfo &info) {
  // 官方 AckCaptureEpoch 参数域 [S]（0xc548-0xc978 反汇编，2026-11-20）：Length≥2 且
  // arg0/arg1 均 napi_number 否则 false（不抛）；pid 有限、∈(0, INT32_MAX]（0x41DF_
  // FFFFFFC00000=2147483647.0）、整值（frintz==x）；epoch 有限、∈(0, 2^53-1]
  // （0x433FFFFFFFFFFFFF）、整值；fcvtzs/fcvtzu 截断后 MarkCaptureEpochDelivered。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const double pidD = info[0].As<Napi::Number>().DoubleValue();
  const double epD = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(pidD) || pidD <= 0 || pidD > 2147483647.0 || std::trunc(pidD) != pidD)
    return Napi::Boolean::New(info.Env(), false);
  if (!std::isfinite(epD) || epD <= 0 || epD > 9007199254740991.0 || std::trunc(epD) != epD)
    return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), EpochMarkDelivered((int32_t)pidD, (uint64_t)epD));
}
Napi::Value Mac_releaseCaptureEpoch(const Napi::CallbackInfo &info) {
  // 官方 ReleaseCaptureEpoch 与 ack 完全同参数域（[S] 0xca34-0xce60 同校验链常量逐同），
  // 但返回值不同：ack 透传 MarkCaptureEpochDelivered 布尔（0xc96c mov x1,x0），release
  // 调 DiscardCaptureEpoch 后恒 mov w1,#1（0xce5c）——参数合法即恒 true，无论是否
  // 真有可弃置项（[E] 无任何 capture 的进程 release(999999999,1) → true；
  // release(2147483647,1) → true；非法参数（pid 0/负/非整等）才 false）。
  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    return Napi::Boolean::New(info.Env(), false);
  }
  const double pidD = info[0].As<Napi::Number>().DoubleValue();
  const double epD = info[1].As<Napi::Number>().DoubleValue();
  if (!std::isfinite(pidD) || pidD <= 0 || pidD > 2147483647.0 || std::trunc(pidD) != pidD)
    return Napi::Boolean::New(info.Env(), false);
  if (!std::isfinite(epD) || epD <= 0 || epD > 9007199254740991.0 || std::trunc(epD) != epD)
    return Napi::Boolean::New(info.Env(), false);
  EpochDiscard((int32_t)pidD, (uint64_t)epD);  // 状态面照做（已发窗口+delivered 移除）
  return Napi::Boolean::New(info.Env(), true);  // [S]+[E] 返回面恒 true
}""")

# --------------------------------------------------------------------------
# P5 displays scale_factor：官方公式 CGDisplayPixelsWide(id)/bounds.width（≤0 或 NaN
# 回 1.0）。[E] 本机 Retina 3024x1964 官方实测 1（PixelsWide 返回逻辑宽），旧硬编码 2.0。
# --------------------------------------------------------------------------
patch("displays_scale", """    o.Set("scale_factor", Napi::Number::New(env, 2.0));""",
"""    // [S] 官方 0x19e2c-0x19e4c：scale = CGDisplayPixelsWide(id)/bounds.width；width≤0
    // 不除保持 1.0；结果非 >0（含 NaN/Inf）回 1.0（fcsel gt）。[E] 本机 Retina
    // 3024x1964 实测官方=1（PixelsWide 给逻辑宽 1512），旧硬编码 2.0 为 v1 残差格。
    double scale = 1.0;
    if (rb.size.width > 0) scale = (double)CGDisplayPixelsWide(ids[i]) / rb.size.width;
    if (!(scale > 0)) scale = 1.0;
    o.Set("scale_factor", Napi::Number::New(env, scale));""")

# --------------------------------------------------------------------------
# P6 elementAtPoint 条件键：官方 BuildElement subrole/title/description 均仅在
# CopyStringAttr 成功时落键（0x3d144/0x3d1c8/0x3d220），无空串兜底、无 title→description
# 回落。[E] elementAtPoint(1,2)（AXMenuBar 无 AXTitle）官方无 title 键 vs 旧出 ""。
# --------------------------------------------------------------------------
patch("elap_title", """  o.Set("role", AxStringAttr(el, kAXRoleAttribute, &s) ? Napi::String::New(env, s) : env.Null());
  o.Set("title", Napi::String::New(env, AxTitleOrDescription(el)));""",
"""  o.Set("role", AxStringAttr(el, kAXRoleAttribute, &s) ? Napi::String::New(env, s) : env.Null());
  // [S] 官方 BuildElement（0x3cf64）键序 role→subrole?→title?→description?：三键均仅
  // 属性读取成功才落键（读取失败整键省略，无空串兜底/无 description 回落）。
  // [E] v1 残差格 elementAtPoint[1,2]（AXMenuBar 无 AXTitle）：官方无 title 键，
  // 旧 AxTitleOrDescription 恒落 "" 键。AxStringAttr 与官方 CopyStringAttr 同为
  // 「存在即 true」（含空串），形态一致。
  if (AxStringAttr(el, kAXSubroleAttribute, &s)) o.Set("subrole", Napi::String::New(env, s));
  if (AxStringAttr(el, kAXTitleAttribute, &s)) o.Set("title", Napi::String::New(env, s));
  // [E] description 空值不落键（AXGroup@400,300 AXDescription 存在且为空：官方无此键；
  // [I] 机制=官方 CopyStringAttr 对 AXDescription 走 0x2d538 模拟属性解析器早退路径，
  // 空值按未支持处理；title 无此门（AXTitle 空串实测照落 ""）。
  if (AxStringAttr(el, kAXDescriptionAttribute, &s) && !s.empty())
    o.Set("description", Napi::String::New(env, s));""")

# --------------------------------------------------------------------------
# P7 screenCaptureProbeWindows 整函数重写：
#  - mask 0x11（+ExcludeDesktopElements）[S] 0x8820 mov w0,#0x11
#  - 过滤族 ownerPID≥1/windowId≥1/onscreen 键 CFBoolean/alpha>0/bounds 有限且∈(0,32768]
#  - title 空名 → null（[E] win 9127 名长 0：官方 null 旧出 ""）
#  - acceptsLeftMouseDown = SkyLight SLSGetWindowEventMask bit1（[S] 0x92a38
#    CuaCopyWindowAcceptsLeftMouseDown：dlopen SkyLight + dlsym SLSMainConnectionID/
#    SLSGetWindowEventMask，err==0 取 mask bit1；[E] 程序坞 layer 20 官方 false 旧启发 true）
# --------------------------------------------------------------------------
patch_span("probe_windows",
           "Napi::Value Mac_screenCaptureProbeWindows(const Napi::CallbackInfo &info) {",
           "static bool VerifyCodeSignatureForPid(int32_t pid, const std::string &requirement) {",
"""// [S] 官方 CuaCopyWindowAcceptsLeftMouseDown（0x92a38 + 0x92b90 lambda）：
//   dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY)
//   → dlsym SLSMainConnectionID / SLSGetWindowEventMask；connID=0、符号缺失或调用
//   出错 → false；成功取返回 mask 的 bit1（kCGEventLeftMouseDown 事件位）。
//   [E] 程序坞窗（layer 20）官方 false，旧层号启发式误 true（v1 残差格）。
static bool SlWindowAcceptsLeftMouseDown(uint32_t windowId) {
  if (windowId == 0) return false;
  static const struct SlState {
    int (*MainConnectionID)(void);
    int (*GetWindowEventMask)(int, uint32_t, uint8_t *);
    int connId;
    SlState() : MainConnectionID(nullptr), GetWindowEventMask(nullptr), connId(0) {
      void *h = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", 1 /*RTLD_LAZY*/);
      if (h != nullptr) {
        MainConnectionID = (int (*)(void))dlsym(h, "SLSMainConnectionID");
        GetWindowEventMask = (int (*)(int, uint32_t, uint8_t *))dlsym(h, "SLSGetWindowEventMask");
      }
      if (MainConnectionID != nullptr) connId = MainConnectionID();
    }
  } sl;
  if (sl.connId == 0 || sl.GetWindowEventMask == nullptr) return false;
  uint8_t mask = 0;
  if (sl.GetWindowEventMask(sl.connId, windowId, &mask) != 0) return false;
  return (mask >> 1) & 1;
}
Napi::Value Mac_screenCaptureProbeWindows(const Napi::CallbackInfo &info) {
  // [S] 官方 0x87a0-0x8f00 反汇编 + [E] cgdump 同机原始 CG 表对照（2026-11-20）：
  //   枚举 mask=0x11（OnScreenOnly|ExcludeDesktopElements；0x8820 mov w0,#0x11）——旧仅
  //   0x1 多列 backstop/wallpaper 桌面元素窗（负层）。
  //   逐窗过滤：ownerPID≥1（0x8974 cmp#1）/windowId≥1（0x89f8 cmp#1）/kCGWindowIsOnscreen
  //   键存在且 CFBoolean/kCGWindowAlpha>0（0x8a7c fcmp#0.0 b.ls；[E] BetterDisplay 1x1
  //   alpha=0 窗官方排除）/bounds 键在且 CGRectMakeWithDictionaryRepresentation 成功、
  //   宽高有限且∈(0,32768]（0x8b18 #0x40e0000000000000=32768.0，分支向 [I]）。
  //   title：kCGWindowName 存在且非空才落串，否则 null（[E] win 9127 名长 0：官方
  //   null，旧实现出 ""）。
  Napi::Env env = info.Env();
  CFArrayRef list = CGWindowListCopyWindowInfo(
      kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  Napi::Array arr = Napi::Array::New(env, 0);
  uint32_t out = 0;
  if (list != nullptr) {
    CFIndex n = CFArrayGetCount(list);
    for (CFIndex i = 0; i < n; i++) {
      CFDictionaryRef w = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
      int wid = 0, ownerPid = 0, layer = 0;
      double alpha = 0;
      CFNumberRef r;
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowNumber)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &wid);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowOwnerPID)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &ownerPid);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowLayer)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberIntType, &layer);
      if ((r = (CFNumberRef)CFDictionaryGetValue(w, kCGWindowAlpha)) != nullptr &&
          CFGetTypeID(r) == CFNumberGetTypeID())
        CFNumberGetValue(r, kCFNumberDoubleType, &alpha);
      if (wid < 1 || ownerPid < 1 || !(alpha > 0.0)) continue;  // [S] 0x8974/0x89f8/0x8a7c
      CFTypeRef onscreenRef = CFDictionaryGetValue(w, kCGWindowIsOnscreen);
      if (onscreenRef == nullptr || CFGetTypeID(onscreenRef) != CFBooleanGetTypeID()) continue;
      bool onscreen = CFBooleanGetValue((CFBooleanRef)onscreenRef);
      CFDictionaryRef b = (CFDictionaryRef)CFDictionaryGetValue(w, kCGWindowBounds);
      CGRect rect = CGRectNull;
      if (b == nullptr || !CGRectMakeWithDictionaryRepresentation(b, &rect)) continue;
      double bw = CGRectGetWidth(rect), bh = CGRectGetHeight(rect);
      if (!std::isfinite(bw) || !std::isfinite(bh) || bw <= 0 || bh <= 0 ||
          bw > 32768.0 || bh > 32768.0)
        continue;  // [I] 0x8af4-0x8b3c NaN+区间检查，分支向按字节序推定
      NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:ownerPid];
      CFStringRef ownerName = (CFStringRef)CFDictionaryGetValue(w, kCGWindowOwnerName);
      CFStringRef name = (CFStringRef)CFDictionaryGetValue(w, kCGWindowName);
      Napi::Object o = Napi::Object::New(env);
      o.Set("windowId", Napi::Number::New(env, wid));
      o.Set("ownerPid", Napi::Number::New(env, ownerPid));
      o.Set("layer", Napi::Number::New(env, layer));
      o.Set("ownerBundleId", app.bundleIdentifier ? (Napi::Value)Napi::String::New(env, app.bundleIdentifier.UTF8String) : (Napi::Value)env.Null());
      o.Set("ownerName", ownerName != nullptr ? (Napi::Value)Napi::String::New(env, AxStdString(ownerName)) : (app.localizedName ? (Napi::Value)Napi::String::New(env, app.localizedName.UTF8String) : (Napi::Value)env.Null()));
      o.Set("ownerActive", Napi::Boolean::New(env, app.active));
      o.Set("title", (name != nullptr && CFGetTypeID(name) == CFStringGetTypeID() &&
                      CFStringGetLength(name) > 0)
                        ? (Napi::Value)Napi::String::New(env, AxStdString(name))
                        : (Napi::Value)env.Null());
      Napi::Object bo = Napi::Object::New(env);
      bo.Set("x", Napi::Number::New(env, rect.origin.x));
      bo.Set("y", Napi::Number::New(env, rect.origin.y));
      bo.Set("width", Napi::Number::New(env, bw));
      bo.Set("height", Napi::Number::New(env, bh));
      o.Set("bounds", bo);
      o.Set("onScreen", Napi::Boolean::New(env, onscreen));
      o.Set("acceptsLeftMouseDown", Napi::Boolean::New(env, SlWindowAcceptsLeftMouseDown((uint32_t)wid)));
      arr[out++] = o;
    }
    CFRelease(list);
  }
  return arr;
}
static bool VerifyCodeSignatureForPid(int32_t pid, const std::string &requirement) {""")

# --------------------------------------------------------------------------
# P8 preventActivation 门控族。官方 0xbb000+0xe71 字节（preventActivation 置 1/
# reenableActivation 清 0/isFocusStealPrevented 直读）共 15 个读写点：
# 校验前门控（[E] gated 垃圾参 → false 不抛 TypeError）：clickAtPoint/scrollAt/drag/
# dragAsync/typeTextGlobal/pressKeyGlobal/holdKeyGlobal/holdKeyGlobalAsync/keyDownGlobal/
# keyUpGlobal；校验后门控（[E] gated activateApplication("x") 仍抛 TypeError）：
# activateApplication/activateWindow。门控命中：同步面 Boolean false；async 面
# resolved-false promise（[S] DragAsync 尾调 ResolvedBoolPromise(env,false)）。
# --------------------------------------------------------------------------
patch("gate_flag_decl", """Napi::Value Mac_clickAtPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();""",
"""// —— preventActivation 门控（residual-sweep 2026-11-20 新取证域）——
// [S] 0xbb000+0xe71 全字节读写点扫描：PreventActivation(0xefec 置1)/
// ReenableActivation(0xf0a4 清0)/IsFocusStealPrevented(0xf170 直读) +
// 12 个输入/激活函数读取点。校验前门控 [E]（gated typeTextGlobal(42)→false 不抛）：
// clickAtPoint/scrollAt/drag/dragAsync/typeTextGlobal/pressKeyGlobal/holdKeyGlobal/
// holdKeyGlobalAsync/keyDownGlobal/keyUpGlobal；校验后门控 [E]（gated
// activateApplication("x") 仍抛 TypeError、activateWindow(705,"x",158)→false）：
// activateApplication/activateWindow。同步面命中 → Boolean false；async 面 →
// resolved-false promise（[S] 0x1c624 b ResolvedBoolPromise）。v1 残差格
// typeTextGlobal[""]（A=false B=true）的真根因即本门控（官方矩阵序 preventActivation
// 先于 typeTextGlobal 生效）。标注：官方空文本非门控态为 true（fresh 探针），生成器
// 旧注释「官方 ("") → true」在该前提（未门控）下成立，保留其空串走完整 post 路径行为。
static bool g_focusStealPrevented = false;
// [S] 0xbb000+0xe72 输入 hold 取消锁存（官方 CancelPendingInputHolds 0x261e4 读+写；
// typeTextGlobal +0x33c / pressKeyGlobal +0x310 / keyDown/keyUpGlobal +0x308 校验后读取
// → 恒 false；[E] cph-probe：cancel 后 ttg("")=false，reenableActivation 不清）。
// 定义前移至此（首个消费点 Mac_typeTextGlobal 在下方，原定义行由下方锚删除）。
static bool g_inputQueueClosed = false;
Napi::Value Mac_clickAtPoint(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S]+[E] 前置于校验""")

# 删除原 2187 行的重复定义（已前移）
patch("input_queue_closed_moved", """static bool g_inputQueueClosed = false;      // [E] cancelPendingInputHolds 首调后恒关
""", """// （g_inputQueueClosed 定义已前移至 preventActivation 门控注释块——消费点上移所致）
""")

# 旧位置重复声明删除（已前移）
patch("gate_flag_old_removed", """static bool g_focusStealPrevented = false;
Napi::Value Mac_preventActivation(const Napi::CallbackInfo &info) {""",
"""Napi::Value Mac_preventActivation(const Napi::CallbackInfo &info) {""")

patch("gate_scrollAt", """Napi::Value Mac_scrollAt(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgString(info, 3)) {""",
"""Napi::Value Mac_scrollAt(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x1b5cc 前置门控
  if (!IsArgNumber(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2) ||
      !IsArgString(info, 3)) {""")

patch("gate_drag", """Napi::Value Mac_drag(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [E] 层1 元数/类型（[]/[1,2,3]/[1,2,3,4]/[1,2,3,4,42] 同文案抛）；modifiers 第6参与""",
"""Napi::Value Mac_drag(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x1bdd4 前置门控
  // [E] 层1 元数/类型（[]/[1,2,3]/[1,2,3,4]/[1,2,3,4,42] 同文案抛）；modifiers 第6参与""")

patch("gate_dragAsync", """Napi::Value Mac_dragAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 5) {  // [E] 仅元数校验同步抛；类型在 worker 侧（"x"→promise false）""",
"""Napi::Value Mac_dragAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x1c5d8 前置门控 → ResolvedBoolPromise(env,false)（[E] gated dragAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return PromiseBool(info, false);
  if (info.Length() < 5) {  // [E] 仅元数校验同步抛；类型在 worker 侧（"x"→promise false）""")

patch("gate_typeTextGlobal", """Napi::Value Mac_typeTextGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {""",
"""Napi::Value Mac_typeTextGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x21c18 前置门控
  if (!IsArgString(info, 0)) {""")

# 勘误旧证据注释：v1 矩阵 typeTextGlobal[""] 官方=false 并未过时——真根因二连：
# ① preventActivation 门控（矩阵序 prevent→reenable→typeText，隔 reenable 已失效）；
# ② cancelPendingInputHolds（矩阵序第 21 行，先于 typeTextGlobal）置 0xbb000+0xe72
# 输入 hold 取消锁存——typeTextGlobal +0x33c（校验后、注入前）读到 bit0 置位 → 恒
# false，reenableActivation 不清此锁存（[E] cph-probe：cancel 后 ttg=false，
# reenable 后仍 false）。未门控未锁存态空文本 → true（fresh 探针）。
patch("typeText_comment_fix", """  // [E] 官方 ("") → true（2026-11-20 双addon探针实测；v1 矩阵该样本记 false 已过时）——
  // 空文本走完整 post 路径返回 true，现实现同形态，仅补证据注释不改行为。
  std::string text = info[0].As<Napi::String>().Utf8Value();""",
"""  // [E] 勘误（residual-sweep 2026-11-20）：v1 矩阵 typeTextGlobal[""] 官方=false 并非
  // 过时样本，真根因二连：① preventActivation 门控态恒 false（官方 0x21c18 前置；
  // 矩阵序 prevent→reenable 已失效非此因）② cancelPendingInputHolds（矩阵序先于本函数）
  // 置 0xbb000+0xe72 取消锁存，本函数 +0x33c（校验后）读 bit0 → 恒 false，
  // reenableActivation 不清（cph-probe 实测）。未锁存未门控态空文本 → true
  // （[S] 0x221cc 空 length 路径 w25=1；fresh 进程实测）。
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 锁存
  std::string text = info[0].As<Napi::String>().Utf8Value();""")

patch("gate_pressKeyGlobal", """Napi::Value Mac_pressKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {""",
"""Napi::Value Mac_pressKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x2239c 前置门控
  if (!IsArgString(info, 0)) {""")

patch("gate_keyDownGlobal", """Napi::Value Mac_keyDownGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {""",
"""Napi::Value Mac_keyDownGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x262cc 前置门控
  if (!IsArgString(info, 0)) {""")

patch("gate_keyUpGlobal", """Napi::Value Mac_keyUpGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0)) {""",
"""Napi::Value Mac_keyUpGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x267b4 前置门控
  if (!IsArgString(info, 0)) {""")

patch("gate_holdKeyGlobal", """Napi::Value Mac_holdKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {""",
"""Napi::Value Mac_holdKeyGlobal(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);  // [S] 0x24f70 前置门控
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {""")

patch("gate_holdKeyGlobalAsync", """Napi::Value Mac_holdKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {""",
"""Napi::Value Mac_holdKeyGlobalAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] 0x25558 前置门控 → resolved-false promise（[E] gated holdKeyGlobalAsync([]) →
  // promise false，旧 TypeError）
  if (g_focusStealPrevented) return PromiseBool(info, false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1)) {""")

patch("gate_activateApplication", """  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil) return Napi::Boolean::New(env, false);  // [E] 0/NP → false
  [app activateWithOptions:NSApplicationActivateIgnoringOtherApps];  // [I] 真激活""",
"""  // [S] 0x110bc 校验后门控（[E] gated activateApplication("x") 仍抛 TypeError、(42)→false
  // 不激活）：命中直接 false。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil) return Napi::Boolean::New(env, false);  // [E] 0/NP → false
  [app activateWithOptions:NSApplicationActivateIgnoringOtherApps];  // [I] 真激活""")

patch("gate_activateWindow", """  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  int32_t windowId = info[2].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle) || windowId <= 0) return Napi::Boolean::New(env, false);""",
"""  // [S] 0x11698 校验后门控（[E] gated activateWindow(705,"x",158) → false 不激活）。
  if (g_focusStealPrevented) return Napi::Boolean::New(env, false);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  std::string bundle = info[1].As<Napi::String>().Utf8Value();
  int32_t windowId = info[2].As<Napi::Number>().Int32Value();
  NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  if (app == nil || !BundleMatches(pid, bundle) || windowId <= 0) return Napi::Boolean::New(env, false);""")

# —— 0xe72 取消锁存的同族读取点（官方 pressKeyGlobal +0x310 / keyDownGlobal +0x308 /
# keyUpGlobal +0x308，均在校验后）：锁存置位 → 恒 false（不再注入）。——
patch("latch_pressKeyGlobal", """  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 ("") → false（空键文本不注入直接 false；v1 矩阵同）。
  if (key.empty()) return Napi::Boolean::New(env, false);""",
"""  std::string key = info[0].As<Napi::String>().Utf8Value();
  // [E] 官方 ("") → false（空键文本不注入直接 false；v1 矩阵同）。
  if (key.empty()) return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存""")

patch("latch_keyDownGlobal", """  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  // [I] 与 pressKeyGlobal 同解析器（[S] 键名表共享）；空/未知名 → false 不注入。""",
"""  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  // [I] 与 pressKeyGlobal 同解析器（[S] 键名表共享）；空/未知名 → false 不注入。""")

patch("latch_keyUpGlobal", """  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  // [I] 与 keyDownGlobal 对称（仅 keyUp 注入）。""",
"""  std::string key = info[0].As<Napi::String>().Utf8Value();
  CGEventFlags flags = 0;
  CGKeyCode code = 0;
  std::string unicodeKey;
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  // [I] 与 keyDownGlobal 对称（仅 keyUp 注入）。""")

# P9 前置：补 include（unordered_set/errno/signal——listApplications 去重与 kill 探测）
patch("list_apps_includes", """#include <unordered_map>
#include <vector>""",
"""#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <errno.h>
#include <signal.h>""")

# --------------------------------------------------------------------------
# P9 listApplications：官方（0x6f5c 反汇编）遍历 NSWorkspace.runningApplications
# 原序输出（无 sort），逐 app 过滤：activationPolicy==Regular（0x70d4 cbnz 跳过）、
# isTerminated 跳过（0x70dc）、pid≥1（0x70ec）、kill(pid,0) 存活探测——kill==0 或
# errno==EPERM 才保留（0x70f8-0x710c：ESRCH 死进程跳过）——并以 hash_set<int> 对
# pid 去重（0x7128 __emplace_unique_key_args）。旧实现对 rows 按 pid 升序 std::sort，
# 与官方自然序不一致（[E] 同进程 6 连交替对照：官方序恒 …91805,44099,10801*，
# 自建恒升序 …10801,44099,…，v1 listApplications["x"] 残差格）。
# --------------------------------------------------------------------------
patch("list_apps_order", """Napi::Value Mac_listApplications(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  std::vector<std::tuple<int32_t, std::string, std::string, bool>> rows;
  for (NSRunningApplication *app in [NSWorkspace sharedWorkspace].runningApplications) {
    if (app.activationPolicy != NSApplicationActivationPolicyRegular) continue;
    std::string name = app.localizedName ? app.localizedName.UTF8String : "";
    std::string bundle = app.bundleIdentifier ? app.bundleIdentifier.UTF8String : "";
    rows.emplace_back(static_cast<int32_t>(app.processIdentifier), name, bundle, app.active);
  }
  std::sort(rows.begin(), rows.end(),
            [](const auto &a, const auto &b) { return std::get<0>(a) < std::get<0>(b); });
  Napi::Array arr = Napi::Array::New(env, rows.size());
  uint32_t i = 0;
  for (const auto &row : rows) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("pid", Napi::Number::New(env, std::get<0>(row)));
    o.Set("name", Napi::String::New(env, std::get<1>(row)));
    o.Set("bundle_id", Napi::String::New(env, std::get<2>(row)));
    o.Set("active", Napi::Boolean::New(env, std::get<3>(row)));
    arr[i++] = o;
  }
  return arr;
}""",
"""Napi::Value Mac_listApplications(const Napi::CallbackInfo &info) {
  // [S] 官方 0x6f5c：NSWorkspace.runningApplications 原序（无排序）逐 app 过滤——
  // activationPolicy==Regular（0x70d4）、!isTerminated（0x70dc）、pid>=1（0x70ec）、
  // kill(pid,0)==0 或 errno==EPERM（0x70f8-0x710c，ESRCH 死进程剔除）、
  // hash_set<int> pid 去重（0x7128）。旧实现按 pid 升序 sort 与官方自然序不符
  // （[E] 同进程交替 6 连对照，v1 listApplications["x"] 残差格）。
  Napi::Env env = info.Env();
  Napi::Array arr = Napi::Array::New(env, 0);
  uint32_t i = 0;
  std::unordered_set<int32_t> seenPids;
  for (NSRunningApplication *app in [NSWorkspace sharedWorkspace].runningApplications) {
    if (app.activationPolicy != NSApplicationActivationPolicyRegular) continue;
    if (app.terminated) continue;
    int32_t pid = static_cast<int32_t>(app.processIdentifier);
    if (pid < 1) continue;
    if (kill(pid, 0) != 0 && errno != EPERM) continue;  // [S] ESRCH 死进程剔除
    if (!seenPids.insert(pid).second) continue;         // [S] pid 去重
    Napi::Object o = Napi::Object::New(env);
    o.Set("pid", Napi::Number::New(env, pid));
    o.Set("name", Napi::String::New(env, app.localizedName ? app.localizedName.UTF8String : ""));
    o.Set("bundle_id", Napi::String::New(env, app.bundleIdentifier ? app.bundleIdentifier.UTF8String : ""));
    o.Set("active", Napi::Boolean::New(env, app.active));
    arr[i++] = o;
  }
  return arr;
}""")
with open(GEN, "w", encoding="utf-8") as f:
    f.write(src)
print(f"residual-sweep: {len(applied)} 补丁落地 → {GEN}")
for name in applied:
    print("  -", name)
