#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次补丁：窗口分类与对话框面（dialog-surfaces，批次 5）。

对官方 0.6.5 ax_native.node 本域证据的实现化补丁，共 6 处锚替换/插入：
  1  段落清单注释追加 5i（生成器头部第 73 行注释）。
  2  新增 5i 域段（插入 BuildCaptureApp 之前）：
     - AxSurfaceSnapshotData 结构（官方 0x50 字节布局：actual_window_id/presentation_
       window_id/surface_kind/relation/owner_pid/bounds[4]，0x34338-0x34398 逐字段拷贝序）
     - IsPipSurfaceContainer（0x37c58：AXRole ∈ {AXWindow,AXSheet,AXDialog,AXPopover}）
     - AxCopyPointAXValue/AxCopySizeAXValue（0x2d748/0x2d814：AXValue 三段校验）
     - CopyWindowById（0x37938：AXWindows 线性扫描）
     - CopyRequestedSurfaceById（0x31c58 + 入队 λ 0x37ad8：直查失败后 focused/main/
       AXWindows 种子 + 对话框 BFS，深度≤7/队列≤64/迭代≤63/种子≤0x400/子≤0x3ff）
     - CopyPipPresentationWindowId（0x33454：macOS 14.2 门 + 父链上行≤9 节点取
       pid==owner 的最高宿主窗口；打包返回 bit32 成功位）
     - CollectRelatedSurfaceSnapshots（0x337b0：父链锚定 10 层 + BFS 表面收集 +
       分类级联 open-panel/save-panel/AXPopover/openAndSavePanelService/AXSheet/
       AXDialog + AXDefaultButton out）
     - IsCuaHelperGhostOverlay（0x8fd78：四参门 + bundle 双名单 + 外部 pid 的
       8 槽 5s TTL 判定缓存 + SecCode DR 校验（dlopen Security，批次4 先例））
     - CopyInteractiveWindowsAtPoint（0x77780：CGWindowListCopyWindowInfo(0x11)
       前后序扫描 + Dock/WindowServer layer≥20 全屏内跳过 + ghost 光标窗特例 +
       非本域窗即停打包（ghostFront<<32|own））
  3  elsWin 级联前置 requestedWindowId 解析（官方 0x2ea9c-0x2eb18）+ window_id_
     fallback 标记（0x2eb14 w28=1 → snapshot+0xd0）。
  4  window 段接线：presentation_window_id 先经 CopyPipPresentationWindowId
     （0x2efe4-0x2f010，错误位回落 window_id）；focused 后发 window_id_fallback
     布尔键（0x301d8-0x3020c 条件键）。
  5  surfaces 真实化：假单 window 表面（旧 [E] 单表面样本近似）替换为
     CollectRelatedSurfaceSnapshots 产物，键序 actual_window_id/presentation_
     window_id/surface_kind/relation/owner_pid/bounds（0x30554-0x307b0）。
  6  Mac_captureApp/Mac_captureAppAsync 第二可选参数 requestedWindowId
     （官方 CaptureApp 0xb424-0xb69c：argc≥2 且 number → double→uint32
     fcvtzu 卫兵，NaN/越界→0）。

证据标注：[S]=strings/反汇编逐字 / [E]=双 addon 探针实测 / [I]=按证据族推断。
锚文本以批次 4 合入后的生成器现状为准（8007 行基线）；assert 失败即非零退出并打印锚名。

用法：python3 batches/dialog-surfaces.py <生成器路径> [输出路径]
"""
import pathlib
import sys

FAILURES = []


def replace_anchor(text, name, old, new, count=1):
    """断言锚存在且唯一，替换；失败记名并最终非零退出。"""
    n = text.count(old)
    if n != count:
        FAILURES.append(f"{name}（出现 {n} 次，期望 {count}）")
        return text
    return text.replace(old, new, count)


# ============================================================ 编辑 1：段清单注释
EDIT1_OLD = (
    "// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / "
    "5g ghost 状态机 / 5h ghost_motion 动画引擎）。"
)
EDIT1_NEW = (
    "// 5d 动作域+ToPid/Verified/窗口系 / 5e displays 门控 / 5f PiP 控制面 / "
    "5g ghost 状态机 / 5h ghost_motion 动画引擎 / 5i 窗口分类与对话框面）。"
)

# ============================================================ 编辑 2：5i 域段
# 插入点：BuildCaptureApp 定义之前（锚=其上方注释首行）。
SECTION5I = r'''
#include <unistd.h>   // 5i：getpid（IsCuaHelperGhostOverlay 自身 pid 比较 / CopyInteractiveWindowsAtPoint ghost 窗特例）
#include <cstdint>   // 5i：INT64_MAX（ghost overlay 判定缓存最旧槽扫描）
// —— 5i 窗口分类与对话框面（批次5，2026-11-20 官方 0.6.5 ax_native.node 反汇编取证）——
// 官方符号（nm -p 本地符号）：IsPipSurfaceContainer 0x37c58 / CopyWindowById 0x37938 /
// CopyRequestedSurfaceById 0x31c58（入队 λ 0x37ad8）/ CopyPipPresentationWindowId
// 0x33454 / CollectRelatedSurfaceSnapshots 0x337b0 / AxSurfaceSnapshotData（vector
// 拷贝/析构 0x34834/0x348ec/0x385a4）/ CopyInteractiveWindowsAtPoint 0x77780 /
// IsCuaHelperGhostOverlay 0x8fd78 / ghost_cursor_window_id 0x605c4。
// 诊断通道说明：官方上述函数经 thread_local g_active_capture_diagnostic（TLV 描述符
// 0xbbe38）写 AxCaptureDiagnosticState+0x19 的 last_ax_operation 操作码（本域函数
// 实测码位：IsPipSurfaceContainer=8 / CopyWindowById 窗遍历=0x1e=30 / CopyWindowById
// AXWindows 读=0x18=24 / CopyRequestedSurfaceById 0x16/0x17/0x18/0x1e/0x15 /
// CopyPoint=0x10=16 / CopyPipPresentationWindowId=0x1e/0x19=25）。该状态仅由
// captureAppDiagnostic（授权面，0xc350 键 last_ax_operation）暴露；本重建该导出
// 恒 null（capture 细节域 [E] 实测），写码不可观测——故复刻逻辑不建状态机，
// 码位全文记录于 batches/dialog-surfaces.md 供后续诊断域取用。
struct AxSurfaceSnapshotData {
  uint32_t actual_window_id;        // +0x00（0x33eec stp w9 首槽）
  uint32_t presentation_window_id;  // +0x04（0x33eec w11=[sp+0x1c] 锚定窗 id）
  std::string surface_kind;         // +0x08（SSO 字面 "window"/"open_panel"/... 0x33e98）
  std::string relation;             // +0x20（"presentation_root"/"ax_descendant" 0x33ec0/0x3413c）
  uint32_t owner_pid;               // +0x38（0x33ed8 [sp+0x88]）
  int32_t bounds[4];                // +0x3c x/y/w/h（fcvtzs 饱和，0x3411c-0x34124）
};
// [S+二进制] IsPipSurfaceContainer（0x37c58 全函数）：AXRole 属性读（cfstring
// 0xb55f8 逐字 "AXRole"）为 CFString 时对 4 角色 CFEqual 链——AXWindow(0xb58d8)/
// AXSheet(0xb58f8)/AXDialog(0xb5918)/AXPopover(0xb5938)，任一命中即容器。
static bool IsPipSurfaceContainer(AXUIElementRef el) {
  if (el == nullptr) return false;
  CFTypeRef roleVal = nullptr;
  if (AXUIElementCopyAttributeValue(el, CFSTR("AXRole"), &roleVal) != kAXErrorSuccess ||
      roleVal == nullptr || CFGetTypeID(roleVal) != CFStringGetTypeID()) {
    if (roleVal != nullptr) CFRelease(roleVal);
    return false;
  }
  CFStringRef role = (CFStringRef)roleVal;
  const bool isContainer = CFEqual(role, CFSTR("AXWindow")) || CFEqual(role, CFSTR("AXSheet")) ||
                           CFEqual(role, CFSTR("AXDialog")) || CFEqual(role, CFSTR("AXPopover"));
  CFRelease(roleVal);
  return isContainer;
}
// [S+二进制] CopyPoint（0x2d748）/CopySize（0x2d814）同构：AXPosition/AXSize 属性
// → AXValueGetTypeID 类型校验 → AXValueGetType==kAXValueCGPointType(1)/
// kAXValueCGSizeType(2) → AXValueGetValue 布尔化。
static bool AxCopyPointAXValue(AXUIElementRef el, CGPoint *out) {
  CFTypeRef v = nullptr;
  if (el == nullptr || out == nullptr ||
      AXUIElementCopyAttributeValue(el, kAXPositionAttribute, &v) != kAXErrorSuccess || v == nullptr) {
    if (v != nullptr) CFRelease(v);
    return false;
  }
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGPoint)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGPoint, out) != false;
  CFRelease(v);
  return ok;
}
static bool AxCopySizeAXValue(AXUIElementRef el, CGSize *out) {
  CFTypeRef v = nullptr;
  if (el == nullptr || out == nullptr ||
      AXUIElementCopyAttributeValue(el, kAXSizeAttribute, &v) != kAXErrorSuccess || v == nullptr) {
    if (v != nullptr) CFRelease(v);
    return false;
  }
  bool ok = false;
  if (CFGetTypeID(v) == AXValueGetTypeID() && AXValueGetType((AXValueRef)v) == kAXValueTypeCGSize)
    ok = AXValueGetValue((AXValueRef)v, kAXValueTypeCGSize, out) != false;
  CFRelease(v);
  return ok;
}
// [S+二进制] fcvtzs 饱和语义（官方 0x33ef0-0x33f1c/0x34084-0x340a4 双侧夹逼：
// 上界 2^31-1、下界 -2^31、NaN→0）：表面 bounds int 化。
static int32_t AxSaturateToInt32(double v) {
  if (v != v) return 0;                              // NaN → 0（官方 fmaxnm 链）
  if (v >= 2147483647.0) return 2147483647;           // +2^31-1 饱和
  if (v <= -2147483648.0) return -2147483647 - 1;     // -2^31 饱和
  return (int32_t)v;
}
// [S+二进制] CopyWindowById（0x37938）：AXWindows 线性扫描，逐元素 deadline 闸
//（0x379fc）+类型校验+_AXUIElementGetWindow==id（0x37a5c）→ CFRetain 返回。
static AXUIElementRef AxCopyWindowById(AXUIElementRef app, uint32_t windowId,
                                       const std::chrono::steady_clock::time_point &deadline) {
  if (app == nullptr || windowId == 0) return nullptr;
  if (std::chrono::steady_clock::now() >= deadline) return nullptr;
  AXUIElementRef found = nullptr;
  CFTypeRef wins = nullptr;
  if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &wins) == kAXErrorSuccess &&
      wins != nullptr && CFGetTypeID(wins) == CFArrayGetTypeID()) {
    CFArrayRef arr = (CFArrayRef)wins;
    CFIndex n = CFArrayGetCount(arr);
    for (CFIndex i = 0; i < n && found == nullptr; i++) {
      if (std::chrono::steady_clock::now() >= deadline) break;
      const void *k = CFArrayGetValueAtIndex(arr, i);
      if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
      uint32_t wid = 0;
      if (_AXUIElementGetWindow((AXUIElementRef)k, &wid) == kAXErrorSuccess && wid == windowId) {
        CFRetain((AXUIElementRef)k);
        found = (AXUIElementRef)k;
      }
    }
  }
  if (wins != nullptr) CFRelease(wins);
  return found;
}
// [S+二进制] 入队候选（官方 λ $_2cl 0x37ad8，CopyAttributeValue +1 所有权消费）：
// AXUIElement 类型 + GetPid 成功且 pid>=1 + 队列 CFEqual 去重 + 队列<64（0x37b7c
// cmp #0x40）→ push {el,depth}；否则 CFRelease 丢弃。
static void AxEnqueueSurfaceCandidate(AXUIElementRef el, int32_t depth,
                                      std::vector<std::pair<AXUIElementRef, int32_t>> *queue) {
  if (el == nullptr) return;
  if (CFGetTypeID(el) != AXUIElementGetTypeID()) { CFRelease(el); return; }
  int32_t pid = 0;
  if (AXUIElementGetPid(el, &pid) != kAXErrorSuccess || pid < 1) { CFRelease(el); return; }
  for (const auto &p : *queue) {
    if (CFEqual(p.first, el)) { CFRelease(el); return; }
  }
  if (queue->size() >= 64) { CFRelease(el); return; }
  queue->push_back({el, depth});
}
// [S+二进制] CopyRequestedSurfaceById（0x31c58）：请求窗 id 解析（对话框内窗号
// 亦可达）。四前门（0x31c94-0x31ca4）：i(请求 id)>=1 / j(pid)!=0 / app 非空 /
// 直查未命中——任一翻转即返直查结果。BFS：种子 AXFocusedWindow(0x31cd4 门 0x16)
// →AXMainWindow(0x31d34 门 0x17)→AXWindows[≤0x400]（0x31dcc cmp #0x400，逐项
// CFRetain+入队 λ depth=0）；逐队列项（迭代≤63=0x3e，0x31fc0）：_AXUIElementGetWindow
// ==i(0x31eb4) → CFRetain 返回；depth<=7 时 AXChildren（0x31ecc 门 0x15）逐子
// ≤0x3ff（0x31f3c）+逐子 deadline 闸（0x31f44）+IsPipSurfaceContainer 通道 →
// CFRetain+入队 depth+1。出口统一排空队列（0x31ff4-0x32020）。
static AXUIElementRef AxCopyRequestedSurfaceById(AXUIElementRef app, uint32_t requestedWindowId,
                                                 int32_t pidGate,
                                                 const std::chrono::steady_clock::time_point &deadline) {
  AXUIElementRef direct = AxCopyWindowById(app, requestedWindowId, deadline);
  if ((int32_t)requestedWindowId < 1 || pidGate == 0 || app == nullptr || direct != nullptr)
    return direct;
  std::vector<std::pair<AXUIElementRef, int32_t>> queue;
  auto seedAttr = [&](CFStringRef attr) {
    CFTypeRef v = nullptr;
    if (AXUIElementCopyAttributeValue(app, attr, &v) == kAXErrorSuccess && v != nullptr &&
        CFGetTypeID(v) == AXUIElementGetTypeID()) {
      CFRetain(v);  // 入队 λ 消费 +1（类型不符路径由 λ 释放）
      AxEnqueueSurfaceCandidate((AXUIElementRef)v, 0, &queue);
    } else if (v != nullptr) {
      CFRelease(v);
    }
  };
  if (std::chrono::steady_clock::now() < deadline) {
    seedAttr(kAXFocusedWindowAttribute);
    seedAttr(kAXMainWindowAttribute);
    CFTypeRef wins = nullptr;
    if (AXUIElementCopyAttributeValue(app, CFSTR("AXWindows"), &wins) == kAXErrorSuccess &&
        wins != nullptr && CFGetTypeID(wins) == CFArrayGetTypeID()) {
      CFArrayRef arr = (CFArrayRef)wins;
      CFIndex n = CFArrayGetCount(arr);
      for (CFIndex i = 0; i < n; i++) {
        if (i >= 0x400) break;  // [S] 0x31df4 cmp #0x400 b.hs
        const void *k = CFArrayGetValueAtIndex(arr, i);
        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
        CFRetain((AXUIElementRef)k);
        AxEnqueueSurfaceCandidate((AXUIElementRef)k, 0, &queue);
      }
    }
    if (wins != nullptr) CFRelease(wins);
  }
  AXUIElementRef result = nullptr;
  for (size_t idx = 0; result == nullptr && idx <= 62 && idx < queue.size(); idx++) {
    AXUIElementRef el = queue[idx].first;
    int32_t depth = queue[idx].second;
    if (std::chrono::steady_clock::now() >= deadline) break;
    uint32_t wid = 0;
    if (_AXUIElementGetWindow(el, &wid) == kAXErrorSuccess && wid == requestedWindowId) {
      CFRetain(el);
      result = el;
      break;
    }
    if (depth <= 7) {
      CFTypeRef children = nullptr;
      if (AXUIElementCopyAttributeValue(el, kAXChildrenAttribute, &children) == kAXErrorSuccess &&
          children != nullptr && CFGetTypeID(children) == CFArrayGetTypeID()) {
        CFArrayRef arr = (CFArrayRef)children;
        CFIndex n = CFArrayGetCount(arr);
        for (CFIndex j = 0; j < n; j++) {
          if (j >= 0x3ff) break;                                        // [S] 0x31f3c
          if (std::chrono::steady_clock::now() >= deadline) break;      // [S] 0x31f44
          const void *k = CFArrayGetValueAtIndex(arr, j);
          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;
          CFRetain((AXUIElementRef)k);
          AxEnqueueSurfaceCandidate((AXUIElementRef)k, depth + 1, &queue);
        }
      }
      if (children != nullptr) CFRelease(children);
    }
  }
  for (const auto &p : queue) CFRelease(p.first);
  return result;
}
// [S+二进制] CopyPipPresentationWindowId（0x33454）：macOS≥14.2（0x3480
// __isPlatformVersionAtLeast(1,14,2,0)）走父链上行——种子 + 至多 8 个父节点
//（0x3354c cmp x21,#0x8 出口），逐节点 GetPid>=1 门；pid==ownerPid 且
// _AXUIElementGetWindow 成功非零 → 记为候选（不 break，逐级向上覆盖 0x33544——
// 取最高宿主窗）；CFEqual 防环（0x335a4）+ 逐级 deadline 闸。旧系统回落对 el
// 直读 _AXUIElementGetWindow。返回打包（0x33734-0x33740）：bit32=成功位，
// 低 32=(wid&0xff)|((wid>>8)<<8)（重构即 wid 原值）。
static uint64_t AxCopyPipPresentationWindowId(AXUIElementRef el, int32_t ownerPid,
                                              const std::chrono::steady_clock::time_point &deadline) {
  bool ok = false;
  uint32_t wid = 0;
  if (@available(macOS 14.2, *)) {
    if (el != nullptr) {
      std::vector<AXUIElementRef> visited;
      CFRetain(el);
      visited.push_back(el);
      int32_t parentsPushed = 0;
      while (parentsPushed < 8) {
        if (std::chrono::steady_clock::now() >= deadline) break;
        AXUIElementRef cur = visited.back();
        int32_t curPid = 0;
        if (AXUIElementGetPid(cur, &curPid) == kAXErrorSuccess && curPid >= 1) {
          uint32_t curWid = 0;
          if (curPid == ownerPid &&
              _AXUIElementGetWindow(cur, &curWid) == kAXErrorSuccess && curWid != 0) {
            wid = curWid;   // 命中不 break：最高宿主覆盖（0x33540-0x33548）
            ok = true;
          }
        } else {
          break;  // pid 门失败即止（0x33504 b.lt 出口）
        }
        CFTypeRef pv = nullptr;
        if (AXUIElementCopyAttributeValue(cur, CFSTR("AXParent"), &pv) != kAXErrorSuccess ||
            pv == nullptr || CFGetTypeID(pv) != AXUIElementGetTypeID()) {
          if (pv != nullptr) CFRelease(pv);
          break;
        }
        AXUIElementRef parent = (AXUIElementRef)pv;
        bool looped = false;
        for (AXUIElementRef v : visited) {
          if (CFEqual(v, parent)) { looped = true; break; }
        }
        if (looped) { CFRelease(parent); break; }
        visited.push_back(parent);  // +1 由 CopyAttributeValue 持有
        parentsPushed++;
      }
      for (AXUIElementRef v : visited) CFRelease(v);
    }
  } else if (el != nullptr) {
    uint32_t w = 0;
    AXError e = _AXUIElementGetWindow(el, &w);
    if (e == kAXErrorSuccess) { ok = (w != 0); wid = ok ? w : 0; }
  }
  const uint64_t packed =
      ((uint64_t)(ok ? 1 : 0) << 32) | (uint64_t)((wid & 0xffu) | ((wid >> 8) << 8));
  return packed;
}
// [S+二进制] CollectRelatedSurfaceSnapshots（0x337b0 全函数）：窗口表面分类学。
//  前门（0x337dc-0x337e8）：i(pid)>=1 / j(锚定窗 id)!=0；
//  锚定（10 层展开 0x33818-0x33c78）：父链上行找 _AXUIElementGetWindow==j 的节点
//   作 BFS 根（游标 +1 转移）；超时/读失败/走尽 → 释放游标、CFRetain 原元素回落
//   （0x33c78-0x33c84）；
//  BFS（迭代读位≤63=0x3e 0x34064；队列≤64=0x40 0x33f5c）逐项：
//   - outDefaultButton 未填时读 AXDefaultButton（0x33cc4-0x33d28，AXUIElement
//     类型才写 *out，所有权移交调用方）；
//   - GetPid>=1 + GetWindow 非零 + seen 窗号去重（0x33dcc-0x33e04）+
//     CopyPoint 成功 + CopySize 成功且 w>0 且 h>0（0x33e0c-0x33e4c）→ 发射：
//     actual=wid / presentation=j / kind="window" / relation=(wid==j?
//     "presentation_root":"ax_descendant")（0x34128 csel）/ owner=pid / bounds
//     饱和 int；分类级联（0x3415c-0x34338）：AXIdentifier=="open-panel"→
//     "open_panel" / =="save-panel"→"save_panel" / AXRole=="AXPopover"→"popover" /
//     NSRunningApplication(pid).bundleIdentifier caseInsensitiveCompare==
//     "com.apple.appkit.xpc.openAndSavePanelService"→"open_panel" / AXRole∈
//     {AXSheet,AXDialog}→"attached_dialog"；发射后 seen 追加 wid（0x34568）；
//   - depth<=7（0x33d54）AXChildren 逐子：类型+IsPipSurfaceContainer+队列 CFEqual
//     去重 → CFRetain 入队 depth+1。
//  出口排空队列（0x34668-0x3469c）。[E] 无对话框样本（Finder/iTerm 单表面）时
//  输出=旧版单 window 表面同形——本函数为对话案权威实现，dialog/popover/open_panel/
//  save_panel/attached_dialog 形态为 [S+二进制] 构造器级实现（样本待真机对话框补 [I]）。
static std::vector<AxSurfaceSnapshotData> AxCollectRelatedSurfaceSnapshots(
    AXUIElementRef el, uint32_t pidGate, int32_t windowId,
    const std::chrono::steady_clock::time_point &deadline, AXUIElementRef *outDefaultButton) {
  std::vector<AxSurfaceSnapshotData> surfaces;
  if ((int32_t)pidGate < 1 || windowId == 0) return surfaces;
  // 锚定 + BFS 根所有权（见上注：任意出口根持 +1）
  AXUIElementRef rootEl = nullptr;
  {
    AXUIElementRef cur = el;
    CFRetain(cur);
    bool entryOwned = true;  // cur 的 +1 是否仍是入口那笔
    bool anchored = false;
    for (int level = 0; level < 10; level++) {
      if (std::chrono::steady_clock::now() >= deadline) break;
      uint32_t wid = 0;
      if (_AXUIElementGetWindow(cur, &wid) == kAXErrorSuccess && (int32_t)wid == windowId) {
        anchored = true;
        break;
      }
      AXUIElementRef parent = nullptr;
      if (AXUIElementCopyAttributeValue(cur, CFSTR("AXParent"), (CFTypeRef *)&parent) !=
              kAXErrorSuccess ||
          parent == nullptr || CFGetTypeID(parent) != AXUIElementGetTypeID()) {
        if (parent != nullptr) CFRelease(parent);
        break;
      }
      CFRelease(cur);
      entryOwned = false;
      cur = parent;
    }
    if (anchored) {
      rootEl = cur;
    } else {
      if (!entryOwned) {
        CFRelease(cur);  // 链尾释放（0x33c7c）
        CFRetain(el);    // 原元素复原 +1（0x33c84）
      }
      rootEl = el;
    }
  }
  std::vector<std::pair<AXUIElementRef, int32_t>> queue;
  queue.push_back({rootEl, 0});
  std::vector<uint32_t> seenWindowIds;
  for (size_t idx = 0; idx <= 62 && idx < queue.size(); idx++) {
    if (std::chrono::steady_clock::now() >= deadline) break;
    AXUIElementRef node = queue[idx].first;
    const int32_t depth = queue[idx].second;
    if (outDefaultButton != nullptr && *outDefaultButton == nullptr) {
      CFTypeRef btn = nullptr;
      if (AXUIElementCopyAttributeValue(node, CFSTR("AXDefaultButton"), &btn) == kAXErrorSuccess &&
          btn != nullptr && CFGetTypeID(btn) == AXUIElementGetTypeID()) {
        *outDefaultButton = (AXUIElementRef)btn;  // +1 移交调用方（官方不释放）
      } else if (btn != nullptr) {
        CFRelease(btn);
      }
    }
    int32_t nodePid = 0;
    uint32_t wid = 0;
    if (AXUIElementGetPid(node, &nodePid) == kAXErrorSuccess && nodePid >= 1 &&
        _AXUIElementGetWindow(node, &wid) == kAXErrorSuccess && wid != 0) {
      bool seen = false;
      for (uint32_t s : seenWindowIds) {
        if (s == wid) { seen = true; break; }
      }
      CGPoint pos = CGPointZero;
      CGSize size = CGSizeZero;
      if (!seen && AxCopyPointAXValue(node, &pos) && AxCopySizeAXValue(node, &size) &&
          size.width > 0 && size.height > 0) {
        std::string roleS, identS;
        const bool roleOk = AxStringAttr(node, kAXRoleAttribute, &roleS);
        const bool identOk = AxStringAttr(node, kAXIdentifierAttribute, &identS);
        (void)roleOk;
        (void)identOk;
        AxSurfaceSnapshotData d;
        d.actual_window_id = wid;
        d.presentation_window_id = (uint32_t)windowId;
        d.surface_kind = "window";
        d.relation = ((int32_t)wid == windowId) ? "presentation_root" : "ax_descendant";
        d.owner_pid = (uint32_t)nodePid;
        d.bounds[0] = AxSaturateToInt32(pos.x);
        d.bounds[1] = AxSaturateToInt32(pos.y);
        d.bounds[2] = AxSaturateToInt32(size.width);
        d.bounds[3] = AxSaturateToInt32(size.height);
        // 分类级联（键序证据：0x342ec/0x34324/0x34318/0x342f8/0x342e4/0x34300）
        if (identS == "open-panel") {
          d.surface_kind = "open_panel";
        } else if (identS == "save-panel") {
          d.surface_kind = "save_panel";
        } else if (roleS == "AXPopover") {
          d.surface_kind = "popover";
        } else {
          NSRunningApplication *app =
              [NSRunningApplication runningApplicationWithProcessIdentifier:nodePid];
          NSString *bundle = app.bundleIdentifier;
          if (bundle != nil &&
              [bundle caseInsensitiveCompare:@"com.apple.appkit.xpc.openAndSavePanelService"] ==
                  NSOrderedSame) {
            d.surface_kind = "open_panel";
          } else if (roleS == "AXSheet" || roleS == "AXDialog") {
            d.surface_kind = "attached_dialog";
          }
        }
        surfaces.push_back(std::move(d));
        seenWindowIds.push_back(wid);
      }
    }
    if (depth <= 7) {
      CFTypeRef children = nullptr;
      if (AxCopyAttr(node, kAXChildrenAttribute, &children) && children != nullptr &&
          CFGetTypeID(children) == CFArrayGetTypeID()) {
        CFArrayRef arr = (CFArrayRef)children;
        const CFIndex n = CFArrayGetCount(arr);
        for (CFIndex j = 0; j < n; j++) {
          if (queue.size() >= 64) break;  // [S] 0x33f5c cmp #0x40
          const void *k = CFArrayGetValueAtIndex(arr, j);
          if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;
          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;
          bool inQueue = false;
          for (const auto &p : queue) {
            if (CFEqual(p.first, k)) { inQueue = true; break; }
          }
          if (inQueue) continue;
          CFRetain((AXUIElementRef)k);
          queue.push_back({(AXUIElementRef)k, depth + 1});
        }
      }
      if (children != nullptr) CFRelease(children);
    }
  }
  for (const auto &p : queue) CFRelease(p.first);
  return surfaces;
}
// [S+二进制] ghost_cursor_window_id（0x605c4）：官方读全局会话表首元素 +0x4c 的
// NSWindow windowNumber。[I] 重建 5g ghost 引擎为纯逻辑态（无真实 NSWindow），
// 恒 0 等价「无 ghost 光标窗在屏」（官方 0x77bbc cbz w22 分支同形）。
[[maybe_unused]] static uint32_t AxGhostCursorWindowId() { return 0; }
// [S+二进制] IsCuaHelperGhostOverlay（0x8fd78）：四参门（pid>=1 / winId>=1000 /
// sharing==0 / fullyOnDisplay，0x8fdac-0x8fdc0）+ bundle 双名单
//（dev.zcode.cua-helper / dev.zcode.cua-helper.dev，caseInsensitiveCompare，
// 0x8fe08/0x8fe1c）+ 自身 pid 恒 false（0x8fe2c-0x8fe30）；外部 helper pid 走
// 8 槽判定缓存（互斥锁 0xbcd70；槽 {pid,verdict,expiry}，TTL=0x12A05F200ns=5s，
// 0x9022c-0x902c0 槽选择：pid 命中或过期槽），miss 时 SecCode 校验：自身 DR
//（SecCodeCopySelf→SecCodeCopyDesignatedRequirement）+ pid guest
//（SecCodeCopyGuestWithAttributes(kSecGuestAttributePid)）+ SecCodeCheckValidity
//（flags=0x11 kSecCSCheckAllArchitectures）==errSecSuccess（0x8ffcc-0x900bc）。
// 官方另含 getpid==pid 死分支的 dev-DR 串校验路由（0x90114 起，SecRequirement-
// CreateWithString 0xb61d8 'certificate leaf[subject.CN] = "zcode-cua-helper-dev"'）
// ——0x8ffd4-0x8ffd8 到达条件与既有 b.ne 矛盾，判定为不可达死码，不复刻 [I]。
// SecCode 五符号经 dlopen Security 解析（binding.gyp 未链该框架——批次4
// CoreVideo/libsqlite3 同款零构建面改动先例）；kSecGuestAttributePid 常量同 dlsym。
[[maybe_unused]] static bool IsCuaHelperGhostOverlay(int32_t pid, int32_t winId,
                                                     int32_t sharingState, bool fullyOnDisplay) {
  if (pid < 1 || winId < 1000 || sharingState != 0 || !fullyOnDisplay) return false;
  NSString *bundle = nil;
  @autoreleasepool {
    NSRunningApplication *app =
        [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
    bundle = app.bundleIdentifier;
    if (bundle == nil) return false;
    if ([bundle caseInsensitiveCompare:@"dev.zcode.cua-helper"] != NSOrderedSame &&
        [bundle caseInsensitiveCompare:@"dev.zcode.cua-helper.dev"] != NSOrderedSame)
      return false;
  }
  if (getpid() == pid) return false;  // 自身窗口非外部 ghost overlay
  struct GhostOverlayCacheSlot {
    int32_t pid;
    uint8_t verdict;
    int64_t expiryNs;
  };
  static GhostOverlayCacheSlot cache[8];  // [S] 8 槽（0x3350c-0x33708 线性扫描族）
  static std::mutex cacheMutex;
  const int64_t nowNs =
      std::chrono::duration_cast<std::chrono::nanoseconds>(
          std::chrono::steady_clock::now().time_since_epoch()).count();
  const int64_t expiry = nowNs + 5000000000LL;  // [S] 0x9022c movk 链 = 0x12A05F200
  {
    std::lock_guard<std::mutex> lock(cacheMutex);
    for (const auto &slot : cache) {
      if (slot.pid == pid && slot.expiryNs > nowNs) return slot.verdict != 0;
    }
  }
  // miss → SecCode DR 校验（dlopen Security；类型见 <Security/Security.h> 已含）
  bool verdict = false;
  do {
    void *sec = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY);
    if (sec == nullptr) break;
    auto fnCopySelf = (OSStatus(*)(uint32_t, SecCodeRef *))dlsym(sec, "SecCodeCopySelf");
    auto fnCopyDR =
        (OSStatus(*)(SecCodeRef, uint32_t, SecRequirementRef *))dlsym(
            sec, "SecCodeCopyDesignatedRequirement");
    auto fnCopyGuest = (OSStatus(*)(SecCodeRef, CFDictionaryRef, uint32_t, SecCodeRef *))dlsym(
        sec, "SecCodeCopyGuestWithAttributes");
    auto fnCheckValidity =
        (OSStatus(*)(SecCodeRef, uint32_t, SecRequirementRef))dlsym(sec, "SecCodeCheckValidity");
    auto kGuestAttrPid = (const void **)dlsym(sec, "kSecGuestAttributePid");
    if (fnCopySelf == nullptr || fnCopyDR == nullptr || fnCopyGuest == nullptr ||
        fnCheckValidity == nullptr || kGuestAttrPid == nullptr || *kGuestAttrPid == nullptr)
      break;
    SecCodeRef self = nullptr;
    SecRequirementRef dr = nullptr;
    if (fnCopySelf(0, &self) != 0 || self == nullptr) break;
    if (fnCopyDR(self, 0, &dr) != 0 || dr == nullptr) break;
    CFNumberRef pidNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &pid);
    if (pidNum == nullptr) break;
    const void *keys[1] = {*kGuestAttrPid};
    const void *vals[1] = {pidNum};
    CFDictionaryRef attrs = CFDictionaryCreate(
        kCFAllocatorDefault, keys, vals, 1, &kCFTypeDictionaryKeyCallBacks,
        &kCFTypeDictionaryValueCallBacks);
    if (attrs != nullptr) {
      SecCodeRef guest = nullptr;
      if (fnCopyGuest(nullptr, attrs, 0, &guest) == 0 && guest != nullptr) {
        verdict = (fnCheckValidity(guest, 0x11 /* kSecCSCheckAllArchitectures */, dr) == 0);
        CFRelease(guest);
      }
      CFRelease(attrs);
    }
    CFRelease(pidNum);
    if (dr != nullptr) CFRelease(dr);
    if (self != nullptr) CFRelease(self);
  } while (false);
  {
    std::lock_guard<std::mutex> lock(cacheMutex);
    // 槽选择：pid 命中 > 首个过期 > 最旧（[I] 并列最旧的精确选择序未逐槽取证）
    int slotIdx = -1;
    int64_t oldest = INT64_MAX;
    int oldestIdx = 0;
    for (int i = 0; i < 8; i++) {
      if (cache[i].pid == pid) { slotIdx = i; break; }
      if (cache[i].expiryNs <= nowNs && slotIdx < 0) slotIdx = i;
      if (cache[i].expiryNs < oldest) { oldest = cache[i].expiryNs; oldestIdx = i; }
    }
    if (slotIdx < 0) slotIdx = oldestIdx;
    cache[slotIdx] = {pid, (uint8_t)(verdict ? 1 : 0), expiry};
  }
  return verdict;
}
// [S+二进制] CopyInteractiveWindowsAtPoint（0x77780 全函数）：WindowServer 点位
// 交互窗扫描。ownWindowId==0 → 0（0x377ac）；CGWindowListCopyWindowInfo(
// kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktop=0x11, kCGNullWindowID)
//（0x377bc mov w0,#0x11）；空表/无元素 → 0。逐窗（前后序）：
//  - kCGWindowNumber int32 读 ok 且 >=1（0x3797c-0x37990）；
//  - kCGWindowBounds → CGRectMakeWithDictionaryRepresentation + 非 null/非空 +
//    CGRectContainsPoint(bounds, point)（0x37998-0x379dc）；
//  - kCGWindowAlpha float64 读 ok 且有限（0x379e0-0x37a20 的位型 isfinite 链）；
//  - ==own → 记 own=winId，continue（0x377a24-0x377a40）；
//  - kCGWindowOwnerPID/Layer/SharingState 可缺读（缺省 0/0/-1，0x778ec-0x778f4）；
//  - fullyOnDisplay：CGGetActiveDisplayList(32) 任一屏含 point 且含窗矩形
//   （0x77a90-0x77b34）；
//  - layer>=0x14(20) 且 ownerName 为 "Dock"/"Window Server"（CFStringCompare，
//    0xb6158/0xb6178）且 fullyOnDisplay → continue（系统 chrome 剔除）；
//  - 自 pid 窗且 winId==ghost_cursor_window_id() 且 sharing==0 且 layer<=999
//    （ccmp 链 0x77bc0-0x77bd4）→ 视作常规交互窗（走 overlay 判定）；
//  - IsCuaHelperGhostOverlay(ownerPid, winId, sharing, fullyOnDisplay) 为真 →
//    记入 topInteractive 跟踪（0x77894，返回值不消费）；为假（首个非覆盖真窗）
//    → 终止扫描，打包 (ownFound ? winId<<32 : 0) | (ownFound ? own : winId)
//   （0x77c28-0x77c40）。
// 返回消费方（ZcPipController copyInitialHitSurface 0x7c4a4）：低 32=own 窗在
// 点位可命中性（==入参才 hit-testable），高 32=背后首个真窗 id（windowserver_
// frontmost 诊断）。[I] 消费面（pip 交互测试面板域）未实现——本函数为权威静态件。
[[maybe_unused]] static uint64_t AxCopyInteractiveWindowsAtPoint(CGPoint point, uint32_t ownWindowId) {
  if (ownWindowId == 0) return 0;
  CFArrayRef list = CGWindowListCopyWindowInfo(0x11, kCGNullWindowID);
  if (list == nullptr) return 0;
  const CFIndex count = CFArrayGetCount(list);
  if (count < 1) {
    CFRelease(list);
    return 0;
  }
  uint32_t own = 0;
  uint32_t topInteractive = 0;  // [S] 首个命中窗跟踪（0x77894-0x778ac；返回值不消费）
  uint64_t frontPacked = 0;
  for (CFIndex i = 0; i < count; i++) {
    CFDictionaryRef dict = (CFDictionaryRef)CFArrayGetValueAtIndex(list, i);
    if (dict == nullptr || CFGetTypeID(dict) != CFDictionaryGetTypeID()) continue;
    int32_t winId = 0;
    int32_t ownerPid = 0;
    int32_t layer = 0;
    int32_t sharing = -1;
    double alpha = 1.0;
    CGRect bounds = CGRectZero;
    CFTypeRef v = CFDictionaryGetValue(dict, kCGWindowNumber);
    if (v == nullptr || !CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &winId) || winId < 1)
      continue;
    v = CFDictionaryGetValue(dict, kCGWindowBounds);
    if (v == nullptr || !CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)v, &bounds))
      continue;
    if (CGRectIsNull(bounds) || CGRectIsEmpty(bounds) || !CGRectContainsPoint(bounds, point))
      continue;
    v = CFDictionaryGetValue(dict, kCGWindowAlpha);
    if (v != nullptr) {
      if (!CFNumberGetValue((CFNumberRef)v, kCFNumberFloat64Type, &alpha) ||
          !(alpha == alpha && alpha < HUGE_VAL && alpha > -HUGE_VAL))
        continue;  // [S] isfinite 门（NaN/Inf 剔除）
    }
    if ((uint32_t)winId == ownWindowId) {
      own = (uint32_t)winId;
      continue;
    }
    v = CFDictionaryGetValue(dict, kCGWindowOwnerPID);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &ownerPid);
    v = CFDictionaryGetValue(dict, kCGWindowLayer);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &layer);
    v = CFDictionaryGetValue(dict, kCGWindowSharingState);
    if (v != nullptr) CFNumberGetValue((CFNumberRef)v, kCFNumberSInt32Type, &sharing);
    bool fullyOnDisplay = false;
    {
      uint32_t displays[32];
      uint32_t dcount = 0;
      if (CGGetActiveDisplayList(32, displays, &dcount) == kCGErrorSuccess && dcount > 0) {
        for (uint32_t d = 0; d < dcount; d++) {
          const CGRect db = CGDisplayBounds(displays[d]);
          if (CGRectContainsPoint(db, point) && CGRectContainsRect(db, bounds)) {
            fullyOnDisplay = true;
            break;
          }
        }
      }
    }
    if (layer >= 20) {
      CFTypeRef nameV = CFDictionaryGetValue(dict, kCGWindowOwnerName);
      if (nameV != nullptr && CFGetTypeID(nameV) == CFStringGetTypeID()) {
        CFStringRef name = (CFStringRef)nameV;
        if ((CFStringCompare(name, CFSTR("Dock"), 0) == kCFCompareEqualTo ||
             CFStringCompare(name, CFSTR("Window Server"), 0) == kCFCompareEqualTo) &&
            fullyOnDisplay)
          continue;
      }
    }
    // ghost 光标窗特例（0x77ba0-0x77bd4 ccmp 链）：自 pid + ghost 窗号 +
    // sharing==0 + layer<=999 → 照走 overlay 判定（非该组合亦同走 overlay 判定——
    // csel 仅在 ghost 窗+layer>999 时旁路 overlay 判定直入常规跟踪 [I] 语义边角）
    const uint32_t ghostWid = AxGhostCursorWindowId();
    const bool ghostCursorWindow =
        ghostWid != 0 && (uint32_t)winId == ghostWid && sharing == 0 && layer <= 999 &&
        ownerPid == (int32_t)getpid();
    if (ghostCursorWindow || IsCuaHelperGhostOverlay(ownerPid, winId, sharing, fullyOnDisplay)) {
      if (own == 0 && topInteractive == 0) topInteractive = (uint32_t)winId;
      continue;
    }
    // 首个非 overlay 真窗：终止并打包（0x77c28-0x77c40）
    if (own != 0) {
      frontPacked = (uint64_t)(uint32_t)winId << 32;
    } else {
      own = (uint32_t)winId;  // own 未命中时低 32 位=该真窗（csel w23,w23,w22,eq 分支）
    }
    break;
  }
  CFRelease(list);
  return frontPacked | (uint64_t)own;
}

'''

EDIT2_OLD_ANCHOR = "static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid) {"
EDIT2_NEW = SECTION5I + '''static Napi::Value BuildCaptureApp(Napi::Env env, int32_t pid, uint32_t requestedWindowId) {'''

# ============================================================ 编辑 3：elsWin 级联前置
EDIT3_OLD = """  AXUIElementRef elsWin = nullptr;
  if (focusedOk) {
    elsWin = focused;
  } else if (std::chrono::steady_clock::now() < deadline) {  // [S] 级联闸 0x320b0"""
EDIT3_NEW = """  AXUIElementRef elsWin = nullptr;
  // [S+二进制] 5i 请求窗解析前置（官方 0x2ea9c-0x2eb18）：requestedWindowId 非零
  // 先走 CopyRequestedSurfaceById（AxCopyRequestedSurfaceById，官方 0x31c58）——
  // AXWindows 直查 + focused/main/AXWindows 种子的对话框 BFS。命中即跳过下方级联
  //（0x2eab8-0x2eac0）；未命中 window_id_fallback=true（0x2eb14 mov w28,#1 →
  // snapshot+0xd0 → NAPI 布尔键 window_id_fallback）后照走级联。
  bool windowIdFallback = false;
  if (requestedWindowId != 0) {
    elsWin = AxCopyRequestedSurfaceById(axapp, requestedWindowId, pid, deadline);
    if (elsWin == nullptr) windowIdFallback = true;
  }
  if (elsWin == nullptr && focusedOk) {
    elsWin = focused;
  } else if (elsWin == nullptr && std::chrono::steady_clock::now() < deadline) {  // [S] 级联闸 0x320b0"""

# ============================================================ 编辑 4：presentation/surfaces 接线 + fallback 键
EDIT4_OLD = """  Napi::Object wobj = Napi::Object::New(env);
  bool nameOk = windowId != 0 && CgWindowNameForId(windowId, &wname, nullptr);
  wobj.Set("title", nameOk && !wname.empty() ? (Napi::Value)Napi::String::New(env, wname) : (Napi::Value)env.Null());
  wobj.Set("bounds", BoundsArray(env, b));
  if (windowId) { wobj.Set("window_id", Napi::Number::New(env, windowId)); wobj.Set("presentation_window_id", Napi::Number::New(env, windowId)); }
  else { wobj.Set("window_id", env.Null()); wobj.Set("presentation_window_id", env.Null()); }"""
EDIT4_NEW = """  // [S+二进制] 5i 对话框面接线（官方 0x2efe4-0x2f038）：presentation_window_id 先
  // 经 CopyPipPresentationWindowId（0x33454）——父链上行取 pid==app pid 的最高宿主
  // 窗（PiP 呈现窗语义）；错误位（bit32）回落 window_id（0x2f004 ldr [x8+0x80]）。
  // 随后 CollectRelatedSurfaceSnapshots（0x337b0）产真实 surfaces（AXDefaultButton
  // out 持有至函数尾释放——官方所有权移交 CollectElementSnapshot 末参，本重建
  // 元素域未消费该参数，见 batches/dialog-surfaces.md 限制 4）。
  int32_t presentationWid = windowId;
  AXUIElementRef surfaceDefaultButton = nullptr;
  std::vector<AxSurfaceSnapshotData> surfaces;
  if (elsWin != nullptr) {
    const uint64_t packed = AxCopyPipPresentationWindowId(elsWin, pid, deadline);
    if ((packed & (1ULL << 32)) != 0) presentationWid = (int32_t)(packed & 0xffffffffULL);
    surfaces = AxCollectRelatedSurfaceSnapshots(elsWin, (uint32_t)pid, presentationWid,
                                                deadline, &surfaceDefaultButton);
  }
  Napi::Object wobj = Napi::Object::New(env);
  bool nameOk = windowId != 0 && CgWindowNameForId(windowId, &wname, nullptr);
  wobj.Set("title", nameOk && !wname.empty() ? (Napi::Value)Napi::String::New(env, wname) : (Napi::Value)env.Null());
  wobj.Set("bounds", BoundsArray(env, b));
  if (windowId) { wobj.Set("window_id", Napi::Number::New(env, windowId)); wobj.Set("presentation_window_id", Napi::Number::New(env, elsWin != nullptr ? presentationWid : windowId)); }
  else { wobj.Set("window_id", env.Null()); wobj.Set("presentation_window_id", env.Null()); }"""

# focused 之后、empty_capture_reason 之前插入 window_id_fallback 键
EDIT5_OLD = """  wobj.Set("main", Napi::Boolean::New(env, mainFlag));
  wobj.Set("focused", Napi::Boolean::New(env, focusedFlag));  // [S] id 对比实义（级联1 与旧 focusedOk 同值）"""
EDIT5_NEW = """  wobj.Set("main", Napi::Boolean::New(env, mainFlag));
  wobj.Set("focused", Napi::Boolean::New(env, focusedFlag));  // [S] id 对比实义（级联1 与旧 focusedOk 同值）
  // [S+二进制] window_id_fallback 条件布尔键（官方 0x301d8-0x3020c：snapshot+0xd0
  // ==1 才发，键序在 focused 后 empty_capture_reason 前；置位条件=请求窗解析未命中
  // 走级联回落，0x2eb14）。[I] 官方 0x2eacc 侧 [x29-0xa0]==1 分支的 w28 未定义
  // （无前置写点，判定不可达死码），回落键仅由未命中路径置位。
  if (windowIdFallback) wobj.Set("window_id_fallback", Napi::Boolean::New(env, true));"""

# ============================================================ 编辑 6：surfaces 真实化
EDIT6_OLD = """  if (elsWin != nullptr && windowId != 0) {  // [E] 级联3 官方恒空表（pid 705/45219 样本）；级联2 照发（69857）
    Napi::Array surfacesArr = Napi::Array::New(env, 1);
    Napi::Object s0 = Napi::Object::New(env);
    s0.Set("actual_window_id", Napi::Number::New(env, windowId));
    s0.Set("presentation_window_id", Napi::Number::New(env, windowId));
    s0.Set("surface_kind", Napi::String::New(env, "window"));
    s0.Set("relation", Napi::String::New(env, "presentation_root"));
    s0.Set("owner_pid", Napi::Number::New(env, pid));
    s0.Set("bounds", BoundsArray(env, b));
    surfacesArr[(uint32_t)0] = s0;
    r.Set("surfaces", surfacesArr);
  } else {
    r.Set("surfaces", Napi::Array::New(env, 0));
  }"""
EDIT6_NEW = """  // [S+二进制] 5i surfaces 真实化（官方 CaptureSnapshotToNapi 0x30554-0x307b0）：
  // 键序 actual_window_id / presentation_window_id / surface_kind / relation /
  // owner_pid / bounds（array<int,4> → SnapshotBoundsToNapi）；级联3（cg-only）
  // 官方 [snap+0xb0] 恒空向量 → 空数组同形（pid 705/45219 [E] 样本）。旧版
  // 「单 window 假表面」为无对话框样本下的形态近似，勘误删除——真表面含
  // attached_dialog/popover/open_panel/save_panel 分类（AxCollect* 构造器级实现）。
  {
    Napi::Array surfacesArr = Napi::Array::New(env, (uint32_t)surfaces.size());
    for (size_t si = 0; si < surfaces.size(); si++) {
      const AxSurfaceSnapshotData &sd = surfaces[si];
      Napi::Object so = Napi::Object::New(env);
      so.Set("actual_window_id", Napi::Number::New(env, (double)sd.actual_window_id));
      so.Set("presentation_window_id", Napi::Number::New(env, (double)sd.presentation_window_id));
      so.Set("surface_kind", Napi::String::New(env, sd.surface_kind));
      so.Set("relation", Napi::String::New(env, sd.relation));
      so.Set("owner_pid", Napi::Number::New(env, (double)sd.owner_pid));
      const double sb[4] = {(double)sd.bounds[0], (double)sd.bounds[1], (double)sd.bounds[2],
                            (double)sd.bounds[3]};
      so.Set("bounds", BoundsArray(env, sb));
      surfacesArr[(uint32_t)si] = so;
    }
    r.Set("surfaces", surfacesArr);
  }"""

# ============================================================ 编辑 7：入口第二参数
EDIT7_OLD = """  return BuildCaptureApp(info.Env(), info[0].As<Napi::Number>().Int32Value());
}
Napi::Value Mac_captureAppAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  if (info.Length() < 1 || !info[0].IsNumber()) { deferred.Resolve(env.Null()); return deferred.Promise(); }
  deferred.Resolve(BuildCaptureApp(env, info[0].As<Napi::Number>().Int32Value()));
  return deferred.Promise();
}"""
EDIT7_NEW = """  // [S+二进制] 5i 第二可选参数 requestedWindowId（官方 CaptureApp 0xb424-0xb69c）：
  // argc>=2 且 typeof arg1=="number" → double→uint32（fcvtzu，NaN/负/越界(>=2^32)→0）
  //；否则 0（旧单参形态不变）。
  uint32_t reqWid = 0;
  if (info.Length() >= 2 && info[1].IsNumber()) {
    const double d = info[1].As<Napi::Number>().DoubleValue();
    if (d == d && d >= 0.0 && d < 4294967296.0) reqWid = (uint32_t)d;
  }
  return BuildCaptureApp(info.Env(), info[0].As<Napi::Number>().Int32Value(), reqWid);
}
Napi::Value Mac_captureAppAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  auto deferred = Napi::Promise::Deferred::New(env);
  if (info.Length() < 1 || !info[0].IsNumber()) { deferred.Resolve(env.Null()); return deferred.Promise(); }
  uint32_t reqWid = 0;  // [S] 0xb424-0xb69c 同步面同款卫兵
  if (info.Length() >= 2 && info[1].IsNumber()) {
    const double d = info[1].As<Napi::Number>().DoubleValue();
    if (d == d && d >= 0.0 && d < 4294967296.0) reqWid = (uint32_t)d;
  }
  deferred.Resolve(BuildCaptureApp(env, info[0].As<Napi::Number>().Int32Value(), reqWid));
  return deferred.Promise();
}"""

# ============================================================ 编辑 8：函数尾释放 defaultButton
EDIT8_OLD = """  CFRelease(axapp);  // [S] 官方单 app 元素贯穿全程、尾部单点释放（0x2f244/0x2f608）；诊断探测后方可释放
  if (root != nullptr) CFRelease(root);  // 级联3 无 root"""
EDIT8_NEW = """  CFRelease(axapp);  // [S] 官方单 app 元素贯穿全程、尾部单点释放（0x2f244/0x2f608）；诊断探测后方可释放
  if (surfaceDefaultButton != nullptr) CFRelease(surfaceDefaultButton);  // [S] 5i AXDefaultButton out 所有权（官方移交元素快照末参，本重建未消费→尾释放防漏）
  if (root != nullptr) CFRelease(root);  // 级联3 无 root"""


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    src = pathlib.Path(sys.argv[1])
    text = src.read_text(encoding="utf-8")

    text = replace_anchor(text, "EDIT1 段清单注释", EDIT1_OLD, EDIT1_NEW)
    text = replace_anchor(text, "EDIT2 BuildCaptureApp 定义+5i 段插入", EDIT2_OLD_ANCHOR, EDIT2_NEW)
    text = replace_anchor(text, "EDIT3 elsWin 级联前置", EDIT3_OLD, EDIT3_NEW)
    text = replace_anchor(text, "EDIT4 presentation 接线", EDIT4_OLD, EDIT4_NEW)
    text = replace_anchor(text, "EDIT5 window_id_fallback 键", EDIT5_OLD, EDIT5_NEW)
    text = replace_anchor(text, "EDIT6 surfaces 真实化", EDIT6_OLD, EDIT6_NEW)
    text = replace_anchor(text, "EDIT7 入口第二参数", EDIT7_OLD, EDIT7_NEW)
    text = replace_anchor(text, "EDIT8 尾释放 defaultButton", EDIT8_OLD, EDIT8_NEW)

    if FAILURES:
        for f in FAILURES:
            print(f"锚失败: {f}", file=sys.stderr)
        return 1

    out = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else src
    out.write_text(text, encoding="utf-8")
    print(f"dialog-surfaces 补丁完成：{out}（8 处锚替换全部命中）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
