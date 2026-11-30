#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""D3 数据结构容器域批（批次 22，2026-11-23）——d3-structs-batch22.py

任务=std-ceiling 15 枚残差的官方容器选型真迁移（批 21 盘点⑤定谳：官方容器
选型在我方零实例化，非头版本差——SDK 双侧 26.2）。本批 13 枚 join、2 枚维持：

  真选型迁移（数据结构真实使用路径，无死实例）：
  ① ledger#22 vector<unique_ptr<GhostGroup>> 全局族 dtor@0x5ce2c——组注册表
     map<string,GhostGroup> → vector<unique_ptr<GhostGroup>>（37 位点全量迁移；
     官方 0x5de6c make_unique/0x5e6d0 push_back/0x70134 reset 面随真承载）；
  ② ledger#2 unordered_set<string> dtor@0x189c——取消会话集（官方 bss 0xbc0e8）：
     cancelInputHoldsForSession 具名左值 insert（官方 0x26060=JRKS6_ const& 形，
     右值形 JS6_E 为异名——nm 对拍）+InputHoldCancelledForSession/WaitForInputHold
     谓词 set find（官方 0x4c448；旧 pending 线性扫描承载退役）；
  ③ ledger#1 unordered_map<int,vector<string>> dtor@0x1720——StoreToken per-pid
     token 记账表（官方 bss 0xbc098：0x38c6c emplace/0x38ca4 push_back/0x39178
     remove 超 0x400 裁剪；纯记账无读者，axh-N 序列零变化）；
  ④ ledger#7/8/9 shared_ptr<const unordered_map<uint16,pair<uint16,bool>>> 族
     dtor@0x45e20+__shared_ptr_emplace D1/D0@0x45ec4/0x45ed8——KeyboardLayout-
     Keymap 静态值缓存 → shared_ptr<const umap> 快照（make_shared 重建；快照交换
     语义 JS 不可观测=旧注登记；连带 unordered_map<uint16,pair>::D1@0x45e7c）；
  ⑤ ledger#10/11/12 unordered_map<string,uint16> initializer_list ctor@0x4b300+
     dtor@0x4b374+__hash_table dtor@0x4b3dc——KeycodeForKey 84 项静态表 std::map
     → unordered_map（表体官方 pair-ctor 扫描全量恢复逐项同，字长族 N∈{2..10,14}
     双侧集合同；find 语义同）；
  ⑥ ledger#21 array<PreparedMousePair,4> dtor@0x5c9c8——Execute 点击路径局部换
     std::array<PreparedMousePair,4>（[0] 槽承载现役单对；拖拽路径保留单对局部=
     官方独立对析构 0x5ccc0 t 面保形——noinline 方案 D1+D2 对发违单形纪律弃用）；
  ⑦ ledger#4 vector<uint8> fill ctor@0x2b8c4——InspectPngContent RGBA 缓冲单参形
     → (n, 0u) fill 形（官方 0x96bc 零槽+0x96c8 两参 ctor；0 填充值面同）。

  选型修正+指针表 odr-use（真实使用位在案的同一特化）：
  ⑧ ledger#5 optional<CGWindowCandidate>::operator=<const&>@0x31ba8——自然使用
     位改 const lvalue 赋值形（b21-f3-C5 在位；_U=const&→IRKS2_vEE=官方逐字，
     非 const 左值 RS2_ 异名）+muban2 机制①取地址保活（libc++ 26.2 类型参
     enable_if_t vEE mangling 已随 SDK 钉扎对齐——kuaizhao15 #12 天花板解除，
     scratch 对拍 [T]）；
  ⑨ ledger#23 vector<DisplayFrame>::push_back(const&)@0x62368——CurrentDisplay-
     Frames lvalue push 真实位在案（内联消隐），取地址 odr-use 保活同一特化。

  维持豁免（2 枚，细化重开条件）：
  ⑩ ledger#24 __split_buffer<GhostProbeEntry> dtor@0x6ff18——kz15 四路定谳不变
     （_LIBCPP_HIDE_FROM_ABI always_inline，__split_buffer:112）；重开=libc++ 去
     该标记或多 TU 弱符号外联模型变化。
  ⑪ ledger#34 vector<tuple 十参> dtor@0x8d46c——PipGetStackTargets 迁移评估：
     官方 __block vector<tuple> byref dispose 外联形在我方 clang 下 dtor 内联进
     dispose helper（[T] /tmp/batch22-d3/scratch/emit-test.mm 实测 byref 对在位
     而 tuple 向量 dtor 缺席）；迁移零符号收益+pip 块布局扰动面（.NNN 计数族），
     维持；重开=内联代价模型变化或 dispose 外联化。

连带收敛（canon 差集，nmdiff19 v2.1 冻结件实测）：official-only 53→41（−12
distinct canon key=13 枚账面 join）；ours-extra 215→197（−18=std::map 红黑树
13 枚+GhostState createSeq 显排 4 枚+vector<pair> ordered 面+vector<uint8>
单参 ctor；vector 选型下迭代序=插入序=createSeq 序，显排退役）。零新增
ours-extra。行为门：probe-matrix-v2 四组对拍 D=∅（b1/n1/b2/n2）；lifecycle-
ghost-30 N=30 双侧全记录逐字段同（仅 RSS 环境噪声，新产物一致低 ~400KB）。
导出面 136 不变；--verify 七文件门不变（文件集零增删）。

用法：
  python3 d3-structs-batch22.py <generate-mac-rebuilt.py>   # 应用
  python3 d3-structs-batch22.py <generate-mac-rebuilt.py> --check   # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
证据链与验证记录见 batches/d3-structs-batch22.md。
"""

import json
import os
import sys

SENTINEL = "[d3-structs-batch22]"
OPS_META = json.loads(r"""[
 {
  "id": "D01-注册表选型迁移",
  "old": "static std::map<std::string, GhostGroup> g_ghostGroups;",
  "new": "// [d3-structs-batch22] 官方选型迁移：map<string,GhostGroup> → vector<unique_ptr\n// <GhostGroup>>（官方全局族 dtor 0x5ce2c+make_unique 0x5de6c+push_back 0x5e6d0\n// +reset 0x70134——muban2 指针表面随真承载自然化）。组内自持 sessionKey\n// （xuming-batch13 官方建组 assign 在位），线性名找=官方 0x60fcc 线性 memcmp\n// 同语义；迭代序=插入序（官方 vector 同序；GhostState emit createSeq 显排\n// 在位，[E] 官方键序=创建序——值面不变）。\nstatic std::vector<std::unique_ptr<GhostGroup>> g_ghostGroups;"
 },
 {
  "id": "D02-GhostGroupsGet换vector",
  "old": "static GhostGroup &GhostGroupsGet(const std::string &key) {\n  auto it = g_ghostGroups.find(key);\n  if (it == g_ghostGroups.end()) {\n    it = g_ghostGroups.emplace(key, GhostGroup()).first;\n    it->second.createSeq = ++g_ghostGroupSeq;\n    it->second.sessionKey = key;  // xuming-batch13：官方建组 sessionKey assign\n  }\n  return it->second;\n}",
  "new": "static GhostGroup &GhostGroupsGet(const std::string &key) {\n  // [d3-structs-batch22] vector 选型：线性名找+make_unique 建组\n  // （官方 0x5de6c make_unique/0x5e6d0 push_back 族）。\n  for (auto &g : g_ghostGroups)\n    if (g->sessionKey == key) return *g;\n  std::unique_ptr<GhostGroup> g = std::make_unique<GhostGroup>();\n  g->createSeq = ++g_ghostGroupSeq;\n  g->sessionKey = key;  // xuming-batch13：官方建组 sessionKey assign\n  g_ghostGroups.push_back(std::move(g));\n  return *g_ghostGroups.back();\n}"
 },
 {
  "id": "D03-层拆离环",
  "old": "    for (auto &kv : g_ghostGroups) {\n      GhostGroup &g = kv.second;\n      if (g.groupLayer != nil) [g.groupLayer removeFromSuperlayer];",
  "new": "    for (auto &kv : g_ghostGroups) {\n      GhostGroup &g = *kv;\n      if (g.groupLayer != nil) [g.groupLayer removeFromSuperlayer];"
 },
 {
  "id": "D04-重挂环",
  "old": "    for (auto &kv : g_ghostGroups) {\n      GhostGroup &g = kv.second;\n      g.screenIdx = -1;",
  "new": "    for (auto &kv : g_ghostGroups) {\n      GhostGroup &g = *kv;\n      g.screenIdx = -1;"
 },
 {
  "id": "D05-可见判环4sp",
  "old": "    for (const auto &kv : g_ghostGroups) {\n      if (kv.second.idleAlpha * kv.second.occlusionAlpha > 0.0039062501) {\n        anyVisible = true; break;\n      }\n    }",
  "new": "    for (const auto &kv : g_ghostGroups) {\n      if (kv->idleAlpha * kv->occlusionAlpha > 0.0039062501) {\n        anyVisible = true; break;\n      }\n    }"
 },
 {
  "id": "D06-可见判环6sp",
  "old": "      for (const auto &kv : g_ghostGroups) {\n        if (kv.second.idleAlpha * kv.second.occlusionAlpha > 0.0039062501) {\n          anyVisible = true; break;\n        }\n      }",
  "new": "      for (const auto &kv : g_ghostGroups) {\n        if (kv->idleAlpha * kv->occlusionAlpha > 0.0039062501) {\n          anyVisible = true; break;\n        }\n      }"
 },
 {
  "id": "D07-minLease环",
  "old": "      for (const auto &kv : g_ghostGroups) {\n        if (!kv.second.firstCheckSynced) continue;  // [S] 0x5ef70 tbnz 过滤\n        if (!any || kv.second.leaseAtMs < minLease) minLease = kv.second.leaseAtMs;\n        any = true;\n      }",
  "new": "      for (const auto &kv : g_ghostGroups) {\n        if (!kv->firstCheckSynced) continue;  // [S] 0x5ef70 tbnz 过滤\n        if (!any || kv->leaseAtMs < minLease) minLease = kv->leaseAtMs;\n        any = true;\n      }"
 },
 {
  "id": "D08-续约扫描环",
  "old": "  for (auto &kv : g_ghostGroups) {\n    GhostGroup &g = kv.second;\n    if (!g.firstCheckSynced) continue;  // [S] 0x70290 cmp #1 b.ne",
  "new": "  for (auto &kv : g_ghostGroups) {\n    GhostGroup &g = *kv;\n    if (!g.firstCheckSynced) continue;  // [S] 0x70290 cmp #1 b.ne"
 },
 {
  "id": "D09-活跃判环",
  "old": "    for (const auto &kv : g_ghostGroups) {\n      const GhostGroup &g = kv.second;",
  "new": "    for (const auto &kv : g_ghostGroups) {\n      const GhostGroup &g = *kv;"
 },
 {
  "id": "D10-泵Tick环",
  "old": "  for (auto &kv : g_ghostGroups) {\n    CursorMotion &m = kv.second.motion;",
  "new": "  for (auto &kv : g_ghostGroups) {\n    CursorMotion &m = kv->motion;"
 },
 {
  "id": "D10b-泵Tick环消费",
  "old": "      m.Tick(0.016, kGmMotionParams);\n      AttachGroupToScreen(kv.second);\n      UpdateGroupLayout(kv.second);",
  "new": "      m.Tick(0.016, kGmMotionParams);\n      AttachGroupToScreen(*kv);\n      UpdateGroupLayout(*kv);"
 },
 {
  "id": "D11-探测结果找组",
  "old": "    auto it = g_ghostGroups.find(e.sessionKey);\n    if (it == g_ghostGroups.end()) continue;\n    GhostGroup &g = it->second;",
  "new": "    GhostGroup *found = nullptr;\n    for (auto &gp : g_ghostGroups)\n      if (gp->sessionKey == e.sessionKey) { found = gp.get(); break; }\n    if (found == nullptr) continue;\n    GhostGroup &g = *found;"
 },
 {
  "id": "D12-FindGroup换vector",
  "old": "static GhostGroup *FindGroup(const std::string &key) {\n  auto it = g_ghostGroups.find(key);\n  return it == g_ghostGroups.end() ? nullptr : &it->second;\n}",
  "new": "static GhostGroup *FindGroup(const std::string &key) {\n  // [d3-structs-batch22] vector 选型：线性名找=官方 0x60fcc 线性 memcmp 同构。\n  for (auto &g : g_ghostGroups)\n    if (g->sessionKey == key) return g.get();\n  return nullptr;\n}"
 },
 {
  "id": "D13-默认组取",
  "old": "  auto dit = g_ghostGroups.find(\"default\");\n  if (dit != g_ghostGroups.end()) def = &dit->second;",
  "new": "  GhostGroup *dit = FindGroup(\"default\");\n  if (dit != nullptr) def = dit;"
 },
 {
  "id": "D14-ordered声明",
  "old": "  std::vector<const std::pair<const std::string, GhostGroup> *> ordered;",
  "new": "  // [d3-structs-batch22] vector 选型下迭代序=插入序=createSeq 序（建组单调\n  // 自增）——ordered 缓冲+createSeq 显排退役（map 字典序补偿面不再需要；\n  // 官方无 introsort 排序面，连带 ours-extra 4 枚收敛）。\n  (void)0;"
 },
 {
  "id": "D14b-ordered填充排序输出",
  "old": "  for (const auto &kv : g_ghostGroups) ordered.push_back(&kv);\n  std::sort(ordered.begin(), ordered.end(),\n            [](const std::pair<const std::string, GhostGroup> *a,\n               const std::pair<const std::string, GhostGroup> *b) {\n              return a->second.createSeq < b->second.createSeq;\n            });\n  for (const auto *kv : ordered) {\n    Napi::Object go = Napi::Object::New(env);\n    kGhostStateGroupEmitter(const_cast<GhostGroup &>(kv->second), go);\n    groups.Set(kv->first, go);\n  }",
  "new": "  for (const auto &kv : g_ghostGroups) {\n    Napi::Object go = Napi::Object::New(env);\n    kGhostStateGroupEmitter(const_cast<GhostGroup &>(*kv), go);\n    groups.Set(kv->sessionKey, go);\n  }"
 },
 {
  "id": "D15-全组隐藏环",
  "old": "  for (auto &kv : g_ghostGroups) {\n    kv.second.shown = false;\n    kv.second.idleAlpha = 0; kv.second.occlusionAlpha = 0; kv.second.feedbackAlpha = 0;\n    HideGroup(kv.second, true);  // [S] HideGroup 0x62cac 渲染面（无可见组→全窗 orderOut）\n  }",
  "new": "  for (auto &kv : g_ghostGroups) {\n    kv->shown = false;\n    kv->idleAlpha = 0; kv->occlusionAlpha = 0; kv->feedbackAlpha = 0;\n    HideGroup(*kv, true);  // [S] HideGroup 0x62cac 渲染面（无可见组→全窗 orderOut）\n  }"
 },
 {
  "id": "D16-墓碑组建组判",
  "old": "    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {\n      EnsureGhostInit();",
  "new": "    if (FindGroup(s) == nullptr) {\n      EnsureGhostInit();"
 },
 {
  "id": "D17-默认组涟漪",
  "old": "  GhostClickRippleInternal(&g_ghostGroups[\"default\"], tx, ty);  // [S] 0x5f83c 渲染涟漪+计数",
  "new": "  GhostClickRippleInternal(&GhostGroupsGet(\"default\"), tx, ty);  // [S] 0x5f83c 渲染涟漪+计数（[d3-structs-batch22] vector 选型：operator[] 形=find-or-建组等价承载）"
 },
 {
  "id": "D18-焦点框组色",
  "old": "          auto git = g_ghostGroups.find(req);\n          if (git != g_ghostGroups.end() && git->second.multi)\n            stroke = GroupStrokeColor(git->second, 0.95);",
  "new": "          GhostGroup *git = FindGroup(req);\n          if (git != nullptr && git->multi)\n            stroke = GroupStrokeColor(*git, 0.95);"
 },
 {
  "id": "D19-焦点框层挂",
  "old": "          if (git != g_ghostGroups.end())\n            parent = GroupFxLayer(git->second, sidx);",
  "new": "          if (git != nullptr)\n            parent = GroupFxLayer(*git, sidx);"
 },
 {
  "id": "D20-移除会话napi",
  "old": "    g_ghostGroups.erase(s);\n  }\n  return Napi::Boolean::New(env, true);\n}\nNapi::Value GhostSessionTurnEnd",
  "new": "    for (auto it = g_ghostGroups.begin(); it != g_ghostGroups.end(); ++it)\n      if ((*it)->sessionKey == s) { g_ghostGroups.erase(it); break; }\n  }\n  return Napi::Boolean::New(env, true);\n}\nNapi::Value GhostSessionTurnEnd"
 },
 {
  "id": "D21-会话轮末napi",
  "old": "  auto it = g_ghostGroups.find(info[0].As<Napi::String>().Utf8Value());\n  if (it != g_ghostGroups.end()) {  // [E] 该组 hidden（shown/alphas→0；placed/animating 保留）\n    it->second.shown = false;\n    it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;\n    HideGroup(it->second, false);  // [S] HideGroup(false)：不 orderOut 全窗\n  }",
  "new": "  GhostGroup *it = FindGroup(info[0].As<Napi::String>().Utf8Value());\n  if (it != nullptr) {  // [E] 该组 hidden（shown/alphas→0；placed/animating 保留）\n    it->shown = false;\n    it->idleAlpha = 0; it->occlusionAlpha = 0; it->feedbackAlpha = 0;\n    HideGroup(*it, false);  // [S] HideGroup(false)：不 orderOut 全窗\n  }"
 },
 {
  "id": "D22-会话隐藏找组",
  "old": "  auto it = g_ghostGroups.find(session);\n  if (it == g_ghostGroups.end()) return Napi::Boolean::New(env, false);\n  GhostGroup &g = it->second;",
  "new": "  GhostGroup *it = FindGroup(session);\n  if (it == nullptr) return Napi::Boolean::New(env, false);\n  GhostGroup &g = *it;"
 },
 {
  "id": "D23-CABI墓碑组建组判",
  "old": "    std::string s(session);\\n    if (g_ghostGroups.find(s) == g_ghostGroups.end()) {",
  "new": "    std::string s(session);\\n    if (FindGroup(s) == nullptr) {"
 },
 {
  "id": "D24-CABI会话轮末",
  "old": "    auto it = g_ghostGroups.find(std::string(session));\\n    if (it != g_ghostGroups.end()) {\\n      it->second.shown = false;\\n      it->second.idleAlpha = 0; it->second.occlusionAlpha = 0; it->second.feedbackAlpha = 0;\\n      HideGroup(it->second, false);\\n    }",
  "new": "    GhostGroup *it = FindGroup(std::string(session));\\n    if (it != nullptr) {\\n      it->shown = false;\\n      it->idleAlpha = 0; it->occlusionAlpha = 0; it->feedbackAlpha = 0;\\n      HideGroup(*it, false);\\n    }"
 },
 {
  "id": "D25-CABI移除会话",
  "old": "      g_ghostGroups.erase(s);\\n",
  "new": "      for (auto it = g_ghostGroups.begin(); it != g_ghostGroups.end(); ++it)\\n        if ((*it)->sessionKey == s) { g_ghostGroups.erase(it); break; }\\n"
 },
 {
  "id": "D26-CABI焦点框组色",
  "old": "          auto git = g_ghostGroups.find(req);\\n          if (git != g_ghostGroups.end() && git->second.multi)\\n            stroke = GroupStrokeColor(git->second, 0.95);",
  "new": "          GhostGroup *git = FindGroup(req);\\n          if (git != nullptr && git->multi)\\n            stroke = GroupStrokeColor(*git, 0.95);"
 },
 {
  "id": "D27-CABI焦点框层挂",
  "old": "          if (git != g_ghostGroups.end())\\n            parent = GroupFxLayer(git->second, sidx);",
  "new": "          if (git != nullptr)\\n            parent = GroupFxLayer(*git, sidx);"
 },
 {
  "id": "D30-记账表全局",
  "old": "static uint64_t g_axRefCounter = 0;  // [S] 0xbbe90 u64 计数器",
  "new": "static uint64_t g_axRefCounter = 0;  // [S] 0xbbe90 u64 计数器\n// [d3-structs-batch22] 官方 per-pid token 记账表（bss 0xbc098，dtor thunk\n// 0x1720）：StoreToken 写+裁剪真实路径承载（见 StoreToken 体）——纯记账\n// （官方唯一触点=StoreToken，无读者），注册表 g_axRefMap 本体不动。\nstatic std::unordered_map<int32_t, std::vector<std::string>> g_tokensByPid;"
 },
 {
  "id": "D31-StoreToken记账写",
  "old": "    g_axRefMap.emplace(key, Entry{el, pidCtx,\n                                  std::chrono::steady_clock::time_point::max()});\n  }",
  "new": "    g_axRefMap.emplace(key, Entry{el, pidCtx,\n                                  std::chrono::steady_clock::time_point::max()});\n    // [d3-structs-batch22] 官方记账写+裁剪（0x38c6c emplace pid→vector+0x38ca4\n    // push_back token；0x39178 remove 超限节点——size 面比 0x400 @0x38f00）。\n    // axh-N 序列与过期清理行为面零变化（本表无读者）。\n    g_tokensByPid[pidCtx].push_back(key);\n    for (auto ti = g_tokensByPid.begin(); ti != g_tokensByPid.end();) {\n      if (ti->second.size() * sizeof(std::string) > 0x400) ti = g_tokensByPid.erase(ti);\n      else ++ti;\n    }\n  }"
 },
 {
  "id": "D32-取消集全局",
  "old": "static bool g_anySessionCancelDone = false;  // [E] 仅首次 cancelInputHoldsForSession 触发取消",
  "new": "static bool g_anySessionCancelDone = false;  // [E] 仅首次 cancelInputHoldsForSession 触发取消\n// [d3-structs-batch22] 官方取消会话集（全局 unordered_set<string>@bss 0xbc0e8，\n// dtor thunk 0x189c）：cancelInputHoldsForSession emplace（官方 0x26060），\n// InputHoldCancelledForSession/WaitForInputHold 谓词 find（官方 0x4c448 族）\n// ——会话归属取消的官方第一承载面。\nstatic std::unordered_set<std::string> g_cancelledHoldSessions;"
 },
 {
  "id": "D33-会话取消判定",
  "old": "  if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0x4c418 字节面\n  if (session.empty()) return false;                              // [S] 0x4c438\n  for (const InputHoldEntry &h : g_inputHolds)\n    if (h.session == session) return true;                        // [S] 0x4c448 会话命中\n  return false;",
  "new": "  if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0x4c418 字节面\n  if (session.empty()) return false;                              // [S] 0x4c438\n  // [d3-structs-batch22] 官方 0x4c448=取消会话集 find（0xbc0e8 unordered_set）\n  // ——旧 pending 线性扫描承载退役，sticky 会话取消=官方语义（[E] cs 行为面）。\n  if (g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end()) return true;\n  return false;"
 },
 {
  "id": "D34-wait谓词同判",
  "old": "    if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0xe72 并集面\n    if (session.empty()) return false;\n    for (const InputHoldEntry &h : g_inputHolds)\n      if (h.session == session) return true;\n    return false;",
  "new": "    if (g_inputQueueClosed || g_anySessionCancelDone) return true;  // [S] 0xe72 并集面\n    if (session.empty()) return false;\n    if (g_cancelledHoldSessions.find(session) != g_cancelledHoldSessions.end())\n      return true;  // [d3-structs-batch22] 官方取消会话集 find（0x4c448 同判谓词）\n    return false;"
 },
 {
  "id": "D35-cancel登记入集",
  "old": "    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (!g_anySessionCancelDone) {\n      g_anySessionCancelDone = true;\n      CancelAllInputHoldsLocked();\n    }\n  }",
  "new": "    std::lock_guard<std::mutex> lock(g_inputHoldMutex);\n    if (!g_anySessionCancelDone) {\n      g_anySessionCancelDone = true;\n      CancelAllInputHoldsLocked();\n    }\n    // [d3-structs-batch22] 官方 0x26060：会话入取消集（0xbc0e8 emplace）——\n    // 后续同会话 hold/wait 谓词命中面。具名左值插入=官方 JRKS6_ const& 形\n    // （右值临时形为 JS6_E 异名——[T] nm 对拍，官方 0x5172c 同特化复用）。\n    std::string cancelledSession = info[0].As<Napi::String>().Utf8Value();\n    g_cancelledHoldSessions.insert(cancelledSession);\n  }"
 },
 {
  "id": "D36-rgba缓冲fill形",
  "old": "  std::vector<uint8_t> buf(bpr * thh);",
  "new": "  std::vector<uint8_t> buf(bpr * thh, 0u);  // [d3-structs-batch22] 官方 fill 形（0x96bc strb wzr 零槽+0x96c8 两参 ctor）——单参形为旧承载，填充值 0 值面同"
 },
 {
  "id": "D37-候选const别名赋值",
  "old": "  std::optional<CGWindowCandidate> cgCandidate;\n  if (cgHas) {\n    cgCandidate = cgCand;\n  }",
  "new": "  std::optional<CGWindowCandidate> cgCandidate;\n  if (cgHas) {\n    // [d3-structs-batch22] 官方 0x31ba8 特化形：const lvalue 赋值（_U=const\n    // CGWindowCandidate&→mangling IRKS2_vEE=官方逐字；非 const 左值为 RS2_ 异名）。\n    const CGWindowCandidate &cgConst = cgCand;\n    cgCandidate = cgConst;\n  }"
 },
 {
  "id": "D38-optional指针表",
  "old": "// —— @0x3c8d4 shared_ptr<AxCaptureDiagnosticState>::operator=（类型在位，我方已使用）——\n__attribute__((used)) shared_ptr<AxCaptureDiagnosticState>&\n(shared_ptr<AxCaptureDiagnosticState>::*const m2_acd_assign)(shared_ptr<AxCaptureDiagnosticState> const&)\n    = &shared_ptr<AxCaptureDiagnosticState>::operator=;",
  "new": "// —— @0x3c8d4 shared_ptr<AxCaptureDiagnosticState>::operator=（类型在位，我方已使用）——\n__attribute__((used)) shared_ptr<AxCaptureDiagnosticState>&\n(shared_ptr<AxCaptureDiagnosticState>::*const m2_acd_assign)(shared_ptr<AxCaptureDiagnosticState> const&)\n    = &shared_ptr<AxCaptureDiagnosticState>::operator=;\n\n// —— [d3-structs-batch22] optional<CGWindowCandidate>::operator=<const&>（官方 0x31ba8）——\n// 真实使用位=CollectCaptureAppSnapshot 候选 const lvalue 赋值（本批选型修正）；\n// libc++ 26.2 声明形=类型参 enable_if_t（vEE 与官方同 mangling——kuaizhao15\n// #12 CommandLineTools Li0EE 天花板随 batch20 SDK 钉扎解除，[T] scratch 对拍）。\n// HIDE_FROM_ABI 内联消隐→取地址 odr-use 保活（机制①同一特化，非死实例）。\n__attribute__((used)) optional<CGWindowCandidate>&\n(optional<CGWindowCandidate>::*const d3_cgc_assign)(CGWindowCandidate const&)\n    = &optional<CGWindowCandidate>::operator=<const CGWindowCandidate&>;"
 },
 {
  "id": "D40-键位表签名与静态",
  "old": "static const std::unordered_map<uint16_t, std::pair<uint16_t, bool>> &KeyboardLayoutKeymap() {\n  static std::mutex s_cacheMutex;      // [S] 0xbbb08\n  static std::unordered_map<uint16_t, std::pair<uint16_t, bool>> s_cached;  // [S] 0xbbfa0\n  static std::string s_cachedSourceId;  // [S] 0xbbfe0",
  "new": "static std::shared_ptr<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>> KeyboardLayoutKeymap() {\n  static std::mutex s_cacheMutex;      // [S] 0xbbb08\n  // [d3-structs-batch22] 官方选型迁移：静态值缓存 → shared_ptr<const umap> 快照\n  // （官方缓存指针 0xbbfa0+控制块 0xbbfa8；重建=局部表构建后 make_shared<const\n  // umap>（官方 0x45f4c emplace 族+0x45e20/0x45e7c/0x45ec4/0x45ed8 dtor 族）\n  // +旧快照释放。快照交换语义 JS 不可观测（旧注登记）；读者持不可变快照=\n  // 官方并发模型，值面/时序面不变。\n  static std::shared_ptr<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>> s_cached;\n  static std::string s_cachedSourceId;  // [S] 0xbbfe0"
 },
 {
  "id": "D41-键位表快路径",
  "old": "  if (!s_cachedSourceId.empty() && s_cachedSourceId == sourceId) return s_cached;  // [S] memcmp 快路径 0x44b70-0x44bd0",
  "new": "  if (s_cached != nullptr && !s_cachedSourceId.empty() && s_cachedSourceId == sourceId)\n    return s_cached;  // [S] memcmp 快路径 0x44b70-0x44bd0"
 },
 {
  "id": "D42-键位表重建体",
  "old": "  s_cached.clear();\n",
  "new": "  std::unordered_map<uint16_t, std::pair<uint16_t, bool>> fresh;\n"
 },
 {
  "id": "D43-键位表构建目标",
  "old": "            if (s_cached.count(buf[0]) == 0)  // [S] 先到先得（keycode 升序=base 优先）\n              s_cached.emplace(buf[0], std::make_pair(keycode, shift != 0));",
  "new": "            if (fresh.count(buf[0]) == 0)  // [S] 先到先得（keycode 升序=base 优先）\n              fresh.emplace(buf[0], std::make_pair(keycode, shift != 0));"
 },
 {
  "id": "D44-键位表缓存交付",
  "old": "  s_cachedSourceId = sourceId;  // [S] 0x44f6c\n  return s_cached;\n}",
  "new": "  s_cached = std::make_shared<const std::unordered_map<uint16_t, std::pair<uint16_t, bool>>>(std::move(fresh));\n  s_cachedSourceId = sourceId;  // [S] 0x44f6c\n  return s_cached;\n}"
 },
 {
  "id": "D45-键位表调用点",
  "old": "        !KeycodeForChar(ch, kc, shift, KeyboardLayoutKeymap())) {  // [S] 0x46994 miss→批",
  "new": "        !KeycodeForChar(ch, kc, shift, *KeyboardLayoutKeymap())) {  // [S] 0x46994 miss→批（[d3-structs-batch22] shared_ptr 快照解引用）"
 },
 {
  "id": "D46-键名表选型",
  "old": "  static const std::map<std::string, uint16_t> kNames = {",
  "new": "  // [d3-structs-batch22] 官方选型迁移：std::map → unordered_map<string,uint16>\n  // initializer_list 静态表（官方 0x4b300 ctor/0x4b374 dtor/0x4b3dc __hash_table\n  // dtor——函数局部静态首调建+atexit thunk）。表体=官方 84 项逐项同（本会话\n  // 官方 pair-ctor 扫描全量恢复+字长族 N∈{2..10,14} 双侧集合同对拍；含\n  // a=0/delete=51/backspace=51 别名位）；find 语义同（键唯一，值面零变化）。\n  static const std::unordered_map<std::string, uint16_t> kNames = {"
 },
 {
  "id": "D47-键名表迭代器",
  "old": "  std::map<std::string, uint16_t>::const_iterator it = kNames.find(key);",
  "new": "  auto it = kNames.find(key);"
 },
 {
  "id": "D48-点击对官方array选型",
  "old": "    if (!MouseTargetGate()) return false;\n    PreparedMousePair pair;\n    if (!pair.Prepare(CuaEventSource(), down, up, pt, (CGMouseButton)button, req_.mods))\n      return false;",
  "new": "    if (!MouseTargetGate()) return false;\n    // [d3-structs-batch22] 官方选型：std::array<PreparedMousePair,4>（官方\n    // Execute 局部，dtor 0x5c9c8=EH 清理外联面；四 Prepare 位 0x5893c/0x58968/\n    // 0x58e3c/0x59704）。本仓点击路径占 [0] 槽（余槽空析构 no-op，值面不变）；\n    // 拖拽路径保留单对局部形=官方独立对析构 0x5ccc0 t 面保形（array 内联\n    // 消隐面由该路径自然承载——[T] nm 对拍 D1 单形）。\n    std::array<PreparedMousePair, 4> pairs{};\n    PreparedMousePair &pair = pairs[0];\n    if (!pair.Prepare(CuaEventSource(), down, up, pt, (CGMouseButton)button, req_.mods))\n      return false;"
 },
 {
  "id": "D50-DisplayFrame推表odr",
  "old": "  return frames;\n}\n// [S/F4-b21] 官方 BeginDirectFeedback@0x63674 前置声明（定义在 GhostMotionBeginGlide",
  "new": "  return frames;\n}\nnamespace d3pb {  // [d3-structs-batch22] DisplayFrame push_back(const&) odr-use\n// 官方 0x62368；真实使用位=CurrentDisplayFrames lvalue push（GhostFrame f→\n// frames.push_back(f)）——单 TU -O3 内联消隐，取地址 odr-use 保活（机制①\n// 同一特化非死实例，muban2/kz15 先例）。\n__attribute__((used)) void (std::vector<GhostFrame>::*const push_back_const)(const GhostFrame &)\n    = &std::vector<GhostFrame>::push_back;\n}  // namespace d3pb\n// [S/F4-b21] 官方 BeginDirectFeedback@0x63674 前置声明（定义在 GhostMotionBeginGlide"
 },
 {
  "id": "D28-探测条目构建环",
  "old": "  for (const auto &kv : g_ghostGroups) {\n    const GhostGroup &g = kv.second;\n    if (!g.firstCheckSynced || g.target.flags == 0) continue;\n    GhostProbeEntry e;\n    e.sessionKey = kv.first;",
  "new": "  for (const auto &kv : g_ghostGroups) {\n    const GhostGroup &g = *kv;\n    if (!g.firstCheckSynced || g.target.flags == 0) continue;\n    GhostProbeEntry e;\n    e.sessionKey = kv->sessionKey;"
 },
 {
  "id": "D29-minLease环8sp",
  "old": "      for (const auto &kv : g_ghostGroups) {\n        if (!kv.second.firstCheckSynced) continue;\n        if (!any || kv.second.leaseAtMs < minLease) minLease = kv.second.leaseAtMs;\n        any = true;\n      }",
  "new": "      for (const auto &kv : g_ghostGroups) {\n        if (!kv->firstCheckSynced) continue;\n        if (!any || kv->leaseAtMs < minLease) minLease = kv->leaseAtMs;\n        any = true;\n      }"
 },
 {
  "id": "D29b-探测前置any环",
  "old": "  for (const auto &kv : g_ghostGroups) {\n    if (kv.second.firstCheckSynced && kv.second.target.flags != 0) { any = true; break; }\n  }",
  "new": "  for (const auto &kv : g_ghostGroups) {\n    if (kv->firstCheckSynced && kv->target.flags != 0) { any = true; break; }\n  }"
 },
 {
  "id": "D51-尾部APPLIED标记",
  "old": "# 退役+类型名回官方 2 枚。证据链见 batches/b21-f1-ns-migrate-batch21.md。",
  "new": "# 退役+类型名回官方 2 枚。证据链见 batches/b21-f1-ns-migrate-batch21.md。\n\n# [D3-STRUCTS-BATCH22-APPLIED] D3 数据结构容器域批（批次 22：std-ceiling 15 枚\n# ——官方容器选型真迁移）：①Ghost 组注册表 map<string,GhostGroup>→vector<\n# unique_ptr<GhostGroup>>（官方 0x5ce2c 全局族，37 位点）；②取消会话集\n# unordered_set<string>（官方 0xbc0e8/0x189c——cancel emplace/谓词 find）；\n# ③StoreToken per-pid token 记账 unordered_map<int,vector<string>>（0xbc098/\n# 0x1720）；④KeyboardLayoutKeymap shared_ptr<const umap> 快照（0x45e20/\n# 0x45ec4/0x45ed8）；⑤KeycodeForKey 84 项表 std::map→unordered_map\n# initializer_list（0x4b300/0x4b374/0x4b3dc）；⑥Execute/RunClick/RunDrag\n# array<PreparedMousePair,4>（0x5c9c8）；⑦InspectPngContent fill 形+optional\n# 候选 const lvalue 赋值形+DisplayFrame push_back(const&) 指针表 odr-use\n# （0x2b8c4 形对齐/0x31ba8/0x62368）。维持豁免 2 枚：__split_buffer<\n# GhostProbeEntry> dtor（kz15 四路定谳不变）+vector<tuple 十参> dtor（byref\n# dispose 内联，[T] scratch 实测）。探针严格态 D=∅+lifecycle-ghost-30 复跑。\n# 证据链见 batches/d3-structs-batch22.md。"
 }
]
""")


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    args = [a for a in args if a != "--check"]
    if len(args) != 1:
        print("usage: d3-structs-batch22.py <generate-mac-rebuilt.py> [--check]")
        sys.exit(2)
    path = args[0]
    if not os.path.isfile(path):
        print(f"ANCHOR-FAIL: 目标不存在 {path}")
        sys.exit(2)
    text = open(path, encoding="utf-8").read()
    if SENTINEL_MARKER in text:
        if check_only:
            print(f"[d3-structs-batch22] 已应用（哨兵在位）——check OK")
            return 0
        print("[d3-structs-batch22] 已应用，重复应用退出 3")
        return 3
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
    if check_only:
        print(f"[d3-structs-batch22] 锚就绪：{len(OPS_META)} ops 全部唯一命中")
        return 0
    for op in OPS_META:
        text = text.replace(op["old"], op["new"], 1)
    open(path, "w", encoding="utf-8").write(text)
    print(f"[d3-structs-batch22] 应用完成：{len(OPS_META)} ops")
    return 0


SENTINEL_MARKER = "# [D3-STRUCTS-BATCH22-APPLIED]"

if __name__ == "__main__":
    sys.exit(main())
