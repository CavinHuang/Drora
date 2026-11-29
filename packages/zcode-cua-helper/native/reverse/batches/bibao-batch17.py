#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""λ 闭包形参+握手域（批次 17，2026-11-22）——bibao-batch17.py

任务=批次16 盘点 B 面逐枚清单 9 枚：λ 闭包形参 7 枚/4,216B + prepareSynthetic
握手 2 枚/168B。终局=6 枚 λ 施工收敛（→0 双侧 mangled 名 join 实测）+3 枚豁免
登记（TSF CallJS λ 1 枚=依赖版本面；prepareSynthetic 握手 2 枚=c101/c104 canon
回声复合门）。

【6 枚施工（noinline-λ 机制，buhuo15 /tmp/batch15-buhuo/flagtest/lam.mm 验证）】
官方全部为「宿主内直接 bl 调用、编译器不内联」形态（调用点实录：PipStart
0x85554/0x8556c、Pasteboard 0x230e0/0x23364/0x238e0/0x239ec、ProjectFrame
0x16188/0x161b0、Peer 0x2b4c/0x2b68、CopyPipVisible 0x76d24/0x76dac、
CopyRequested 0x31d30/0x31d7c/0x31e3c/0x31f9c）。本仓 -O3 全内联=零发射；
noinline λ=官方不内联形态的等价面（行为零改变——内联性不影响语义）。
值域/值面分歧（官方 λ 内含而本仓保持既有行为）逐枚 [E] 登记于 .md：
PipStart 0<=v<=1920/1080 整数门、CopyPipVisible CG 坐标翻转写、CopyRequested
enqueue λ 内 GetPid>=1 门+CFEqual 去重。

【3 枚豁免】
- TSF CallJS 'lambda'@0x417e8：官方=node-addon-api 旧版 CallJS 内联 λ（env|
  jsCallback==0 早退+栈上 3 指针 λ 直调 napi_call_function）；本仓=7.1.1
  （WrapVoidCallback 包装层，napi-inl.h:6106-6119 实读）。λ 在库头文件体内，
  源级无 noinline 钩子、同 TU 重定义=编译错——依赖版本面豁免（解锁=换库版本，
  影响全 napi 面，非本域权限）。
- prepareSynthetic 握手 2 枚@0x78504/0x7854c：c101/c104=Zc→Drora 类名长度
  回声（+3，bianma16 §三定谳 c<N>=ZTS strlen+1）；canon v2 不归一 c 数字、
  类回改 Zc* 禁令、canon v3=方案师权限。a 旗+o/s 门虽可经 dengdai16 ARC TU
  模式破，但 c 门恒差 →「→0」不可达，施工无 canon 净收益——复合门豁免
  （先例=bianma16 ⑥ c108/c111 移交+jiaodian15 #14 abi-tag）。

【副作用面（实测登记）】
- CopyRequested seedAttr λ（$_0clEPK10__CFString 564B，基线 ours-extra）
  always_inline 消隐=对齐官方（官方 λ#0 内联）——extra −1；
- OpenApp block-literal 族 7 枚 $_14→$_16 连带位移：block 内 λ 编号=TU 级
  计数（探针 /tmp/batch17-bibao/probe/n6/n7.mm 实证），collect/enqueue 两枚
  新 mangling λ 落 OpenApp 宿主之前所致。该族=buhuo15 台账行 28-66 移交面
  （官方 $_17/$_18 双差异：序号+NonBlockingCall 模板形），本批位移不改变其
  extra 归属（7→7 族内改名，向官方 $_17 靠近 2 步）。

用法：
  python3 bibao-batch17.py <generate-mac-rebuilt.py>          # 应用
  python3 bibao-batch17.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用（证人在位）退出 0；锚缺失/不唯一退出 2。
"""

import sys

SENTINEL = "[BIBAO17-APPLIED]"

OPS_META = [
    {
        "id": "BB17-1-CopyPipVisible-collect-lambda",
        "old": ('__attribute__((noinline)) static PipScreenSnapshot CopyPipVisibleScreenSnapshot(NSScreen *screen) {\n'
            '  PipScreenSnapshot out{};\n'
            '  if (screen != nil) {\n'
            '    NSRect v = [screen visibleFrame];\n'
            '    if (!CGRectIsNull(v) && !CGRectIsEmpty(v)) {\n'
            '      for (NSScreen *scr in [NSScreen screens]) {\n'
            '        if (out.count >= 32) break;\n'
            '        out.bounds[out.count++] = (CGRect)[scr visibleFrame];\n'
            '      }\n'
            '    }\n'
            '  }\n'),
        "new": ('__attribute__((noinline)) static PipScreenSnapshot CopyPipVisibleScreenSnapshot(NSScreen *screen) {\n'
            '  PipScreenSnapshot out{};\n'
            '  // [bibao-batch17] 官方 λ $_0clES1_@0x8fbe4（404B 独立发射；调用点 0x76d24\n'
            '  // 入参 screen 本体/0x76dac 枚举项（==入参者跳过）——λ 体内 nil 门+计数门\n'
            '  //（[buf+0x400]>0x1f，0x8fc20）+deviceDescription/NSScreenNumber 读+frame/\n'
            '  // visibleFrame 双读+CG 坐标翻转写。本仓既有值面=裸 visibleFrame 直存（无\n'
            '  // 翻转）——行为零改变纪律下收集逻辑/写入值保持原样（[E] 值面分歧登记）；\n'
            '  // 调用形态取单点承载循环（枚举序=旧序不变：入参与其余各收一次）；noinline\n'
            '  // =官方不内联形态的等价面。\n'
            '  auto collect = [&out](NSScreen *scr) __attribute__((noinline)) {\n'
            '    if (scr == nil) return;\n'
            '    if (out.count > 31) return;  // 官方 0x8fc20 cmp #0x1f 门（>=32 等价）\n'
            '    out.bounds[out.count++] = (CGRect)[scr visibleFrame];\n'
            '  };\n'
            '  if (screen != nil) {\n'
            '    NSRect v = [screen visibleFrame];\n'
            '    if (!CGRectIsNull(v) && !CGRectIsEmpty(v)) {\n'
            '      for (NSScreen *scr in [NSScreen screens]) collect(scr);\n'
            '    }\n'
            '  }\n'),
    },
    {
        "id": "BB17-2-CopyRequested-seedAttr-always-inline",
        "old": ('    return direct;\n'
            '  std::vector<std::pair<AXUIElementRef, int32_t>> queue;\n'
            '  auto seedAttr = [&](CFStringRef attr) {\n'
            '    // [S] 杂散收口：种子属性读点 op=0x16/0x17/0x18（官方 CopyRequestedSurfaceById\n'
            '    // 0x31cd0 focused 种子=0x16；dialog-surfaces.md §8 同族码位）\n'),
        "new": ('    return direct;\n'
            '  std::vector<std::pair<AXUIElementRef, int32_t>> queue;\n'
            '  auto seedAttr = [&](CFStringRef attr) __attribute__((always_inline)) {\n'
            '    // [S] 杂散收口：种子属性读点 op=0x16/0x17/0x18（官方 CopyRequestedSurfaceById\n'
            '    // 0x31cd0 focused 种子=0x16；dialog-surfaces.md §8 同族码位）\n'),
    },
    {
        "id": "BB17-3-CopyRequested-withinDeadline+enqueue",
        "old": ('    }\n'
            '  };\n'
            '  if (std::chrono::steady_clock::now() < deadline) {\n'
            '    seedAttr(kAXFocusedWindowAttribute);\n'
            '    seedAttr(kAXMainWindowAttribute);\n'),
        "new": ('    }\n'
            '  };\n'
            '  // [bibao-batch17] 官方 λ 序=($_0 种子读/$_1 均内联消隐)/$_2 入队收集器\n'
            '  // clEPKvm@0x37ad8（384B 独立发射；调用点 0x31d30 种子/0x31d7c+0x31e3c\n'
            '  // AXWindows 逐项/0x31f9c 子项 depth+1——λ 体内 GetPid>=1 门+CFEqual 去重\n'
            '  // 0x37b28-0x37b70）。本仓既有入队语义=AxEnqueueSurfaceCandidate 直推\n'
            '  //（无 pid 门/无去重）——行为零改变纪律下 enqueue λ 透传原 helper（值面\n'
            '  // 分歧 [E] 登记）；λ#1 形态官方内联不可考，以 deadline 闸谓词占位对齐\n'
            '  // 序号（trivial 单调用点，-O3 内联=不发射，nm 验证）。种子路径官方经 λ#2\n'
            '  // 入队——本仓 seedAttr 保持直推 helper（enqueue 透传同效，行为不变）。\n'
            '  auto withinDeadline = [&deadline]() {\n'
            '    return std::chrono::steady_clock::now() < deadline;\n'
            '  };\n'
            '  auto enqueue = [&queue](const void *el, unsigned long depth)\n'
            '      __attribute__((noinline)) {\n'
            '    AxEnqueueSurfaceCandidate((AXUIElementRef)el, (int32_t)depth, &queue);\n'
            '  };\n'
            '  if (withinDeadline()) {\n'
            '    seedAttr(kAXFocusedWindowAttribute);\n'
            '    seedAttr(kAXMainWindowAttribute);\n'),
    },
    {
        "id": "BB17-4-CopyRequested-seed-guard-site",
        "old": ('        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
            '        CFRetain((AXUIElementRef)k);\n'
            '        AxEnqueueSurfaceCandidate((AXUIElementRef)k, 0, &queue);\n'
            '      }\n'
            '    }\n'),
        "new": ('        if (k == nullptr || CFGetTypeID(k) != AXUIElementGetTypeID()) continue;\n'
            '        CFRetain((AXUIElementRef)k);\n'
            '        enqueue(k, 0);  // [S] 调用点 0x31d7c/0x31e3c 族（AXWindows 逐项 depth=0）\n'
            '      }\n'
            '    }\n'),
    },
    {
        "id": "BB17-5-CopyRequested-BFS-deadline-site",
        "old": ('    AXUIElementRef el = queue[idx].first;\n'
            '    int32_t depth = queue[idx].second;\n'
            '    if (std::chrono::steady_clock::now() >= deadline) break;\n'
            '    uint32_t wid = 0;\n'
            '    if (_AXUIElementGetWindow(el, &wid) == kAXErrorSuccess && wid == requestedWindowId) {\n'),
        "new": ('    AXUIElementRef el = queue[idx].first;\n'
            '    int32_t depth = queue[idx].second;\n'
            '    if (!withinDeadline()) break;\n'
            '    uint32_t wid = 0;\n'
            '    if (_AXUIElementGetWindow(el, &wid) == kAXErrorSuccess && wid == requestedWindowId) {\n'),
    },
    {
        "id": "BB17-6-CopyRequested-children-site",
        "old": ('          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;\n'
            '          CFRetain((AXUIElementRef)k);\n'
            '          AxEnqueueSurfaceCandidate((AXUIElementRef)k, depth + 1, &queue);\n'
            '        }\n'
            '      }\n'),
        "new": ('          if (!IsPipSurfaceContainer((AXUIElementRef)k)) continue;\n'
            '          CFRetain((AXUIElementRef)k);\n'
            '          enqueue(k, (unsigned long)(depth + 1));  // [S] 调用点 0x31f9c（depth+1）\n'
            '        }\n'
            '      }\n'),
    },
    {
        "id": "BB17-7-Pasteboard-lambda-head",
        "old": ('  const std::string text = info[0].As<Napi::String>().Utf8Value();\n'
            '  const std::string fmt = info[1].As<Napi::String>().Utf8Value();\n'
            '  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）\n'
            '  Napi::Object o = Napi::Object::New(env);\n'
            '  o.Set("ok", Napi::Boolean::New(env, false));\n'
            '  o.Set("error", env.Null());\n'
            '  o.Set("token", (double)(0));\n'
            '  // [S] 0x23060-0x230c8 合法格式集三枚（std::string 逐字符立即数比对）：\n'
            '  // "text"（4 字符 0x6574/0x7478）、"html"（4 字符 0x7468/0x6c6d）、"md"\n'),
        "new": ('  const std::string text = info[0].As<Napi::String>().Utf8Value();\n'
            '  const std::string fmt = info[1].As<Napi::String>().Utf8Value();\n'
            '  // [S] 0x23060-0x230c8 合法格式集三枚（std::string 逐字符立即数比对）：\n'
            '  // "text"（4 字符 0x6574/0x7478）、"html"（4 字符 0x7468/0x6c6d）、"md"\n'),
    },
    {
        "id": "BB17-8-Pasteboard-build-tail",
        "old": ('  const bool fmtHtml = (fmt == "html");\n'
            '  const bool fmtMd = (fmt == "md");\n'
            '  if (!fmtText && !fmtHtml && !fmtMd) {\n'
            '    o.Set("error", Napi::String::New(env, "unsupported_format"));\n'
            '    return o;\n'
            '  }\n'
            '  // [S] 会话构建（官方在调用线程内联完成，0x231a8-0x2330c）：文本 →\n'
            '  // [NSString stringWithUTF8String:]（0x231cc）→ [str dataUsingEncoding:4]\n'
            '  // （=NSUTF8StringEncoding，0x231e8——A3 移交登记的 dataUsingEncoding 消费点）\n'
            '  // 一次性编码 → NSMutableDictionary（0x23204）入库 NSPasteboardTypeString\n'
            '  // （0x23224）；html 追加 NSPasteboardTypeHTML（0x3284）、md 追加\n'
            '  // net.daringfireball.markdown（0x32b8）→ types=[dict allKeys]（0x232ec-0x23304\n'
            '  // ——A3 移交登记的 allKeys 消费点）。nil 链任一失败 → pasteboard_write_failed\n'
            '  // （0x231dc/0x231f8 → 0x23350）。\n'
            '  NSString *textStr = [NSString stringWithUTF8String:text.c_str()];\n'
            '  NSData *data = textStr != nil ? [textStr dataUsingEncoding:NSUTF8StringEncoding] : nil;\n'
            '  NSMutableDictionary<NSString *, NSData *> *dataMap = nil;\n'
            '  NSArray<NSString *> *types = nil;\n'
            '  if (data != nil) {\n'
            '    dataMap = [NSMutableDictionary dictionary];  // [S] 0x23204\n'
            '    dataMap[NSPasteboardTypeString] = data;      // [S] 0x23224\n'
            '    if (fmtHtml) {\n'
            '      dataMap[NSPasteboardTypeHTML] = data;      // [S] 0x3284\n'
            '    } else if (fmtMd) {\n'
            '      dataMap[@"net.daringfireball.markdown"] = data;  // [S] 0x32b8（cfstring 0xb5b38）\n'
            '    }\n'
            '    types = [dataMap allKeys];                   // [S] 0x232ec（[E] text→[String]、\n'
            '    // html→[String,HTML] 与官方 item.types 转储同序——同键同 Foundation allKeys）\n'
            '  }\n'
            '  if (dataMap == nil) {\n'
            '    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));  // [S] 0x23350\n'
            '    return o;\n'
            '  }\n'
            '  auto session = std::make_shared<ProvidedPasteSession>();\n'
            '  session->beginAt = std::chrono::steady_clock::now();\n'
            '  const uint64_t token = ++g_pasteToken;  // [S] 0x2318c-0x231a4 计数器互斥自增\n'
            '  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）\n'
            '  CFRetain((CFTypeRef)dataMap);\n'
            '  session->types = types;\n'
            '  CFRetain((CFTypeRef)types);\n'
            '  // [S] 注册表先登记（0x23318-0x237c4）再写剪贴板（0x237d0+ 写块）——写块内\n'
            '  // 剪贴板服务首轮拉取即可命中会话；写失败回滚（注销 0x238f0+ + 恢复原内容）。\n'
            '  g_providedPastes[token] = session;\n'
            '  bool written = false;\n'
            '  RunOnMainThreadSync([&] {\n'
            '    NSPasteboard *pb = [NSPasteboard generalPasteboard];\n'
            '    // [E] finish/失败恢复原内容：先物化保存现 items（[S] savedItems 形状\n'),
        "new": ('  const bool fmtHtml = (fmt == "html");\n'
            '  const bool fmtMd = (fmt == "md");\n'
            '  // [bibao-batch17] 官方 λ 序：$_0=RunOnMainThreadSync 写块载体（先定义后调用）\n'
            '  // /$_1=结果构造 makeResult——引用捕获需名字先可见，状态变量前置声明（官方\n'
            '  // 源码形；nil/0 初值在格式门前无 API 调用=行为时点不变）。\n'
            '  NSString *textStr = nil;\n'
            '  NSData *data = nil;\n'
            '  NSMutableDictionary<NSString *, NSData *> *dataMap = nil;\n'
            '  NSArray<NSString *> *types = nil;\n'
            '  std::shared_ptr<ProvidedPasteSession> session;\n'
            '  uint64_t token = 0;\n'
            '  bool written = false;\n'
            '  // [bibao-batch17] λ $_0（RunOnMainThreadSync 载体，体=原内联块逐字，捕获 [&] 同）。\n'
            '  auto writeBlock = [&]() {\n'
            '    NSPasteboard *pb = [NSPasteboard generalPasteboard];\n'
            '    // [E] finish/失败恢复原内容：先物化保存现 items（[S] savedItems 形状\n'),
    },
    {
        "id": "BB17-9-Pasteboard-writeBlock-makeResult",
        "old": ('      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4\n'
            '    }\n'
            '  });\n'
            '  if (!written) {\n'
            '    // [S] pasteboard_write_failed：注册表注销（0x238f0+）+ 结果对象（0x238e0）\n'
            '    g_providedPastes.erase(token);\n'
            '    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));\n'
            '    return o;\n'
            '  }\n'
            '  o.Set("ok", Napi::Boolean::New(env, true));\n'
            '  o.Set("token", (double)((double)token));\n'
            '  return o;  // [E] {ok:true,error:null,token:N}（键序不变）\n'
            '}\n'
            'Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo &info) {\n'),
        "new": ('      RestorePasteboardItems(pb, saved);  // [S] 0x4f9f4\n'
            '    }\n'
            '  };\n'
            '  // [bibao-batch17] 官方 λ $_1clEbPKcy@0x4f2a0（848B 独立发射；调用点\n'
            '  // 0x230e0 (false,"unsupported_format",0)/0x23364 (false,"pasteboard_write_failed",0)/\n'
            '  // 0x238e0 (true,nullptr,token)/0x239ec (false,"pasteboard_write_failed",0)）——\n'
            '  // 键序 ok,error,token（napi_create_object+set_named_property 0x4f2d8-0x4f4f4 实录；\n'
            '  // error 三元 error?String:Null）。行为面=原内联构造逐字（键序/键值/null 形态不变）。\n'
            '  auto makeResult = [&info](bool ok, const char *error, unsigned long long token)\n'
            '      __attribute__((noinline)) -> Napi::Value {\n'
            '    Napi::Env env = info.Env();\n'
            '    Napi::Object o = Napi::Object::New(env);\n'
            '    o.Set("ok", Napi::Boolean::New(env, ok));\n'
            '    o.Set("error", error != nullptr ? (Napi::Value)Napi::String::New(env, error)\n'
            '                                    : (Napi::Value)env.Null());\n'
            '    o.Set("token", (double)token);\n'
            '    return o;\n'
            '  };\n'
            '  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）\n'
            '  if (!fmtText && !fmtHtml && !fmtMd) {\n'
            '    return makeResult(false, "unsupported_format", 0);  // [S] 调用点 0x230e0\n'
            '  }\n'
            '  // [S] 会话构建（官方在调用线程内联完成，0x231a8-0x2330c）：文本 →\n'
            '  // [NSString stringWithUTF8String:]（0x231cc）→ [str dataUsingEncoding:4]\n'
            '  // （=NSUTF8StringEncoding，0x231e8——A3 移交登记的 dataUsingEncoding 消费点）\n'
            '  // 一次性编码 → NSMutableDictionary（0x23204）入库 NSPasteboardTypeString\n'
            '  // （0x23224）；html 追加 NSPasteboardTypeHTML（0x3284）、md 追加\n'
            '  // net.daringfireball.markdown（0x32b8）→ types=[dict allKeys]（0x232ec-0x23304\n'
            '  // ——A3 移交登记的 allKeys 消费点）。nil 链任一失败 → pasteboard_write_failed\n'
            '  // （0x231dc/0x231f8 → 0x23350）。\n'
            '  textStr = [NSString stringWithUTF8String:text.c_str()];\n'
            '  data = textStr != nil ? [textStr dataUsingEncoding:NSUTF8StringEncoding] : nil;\n'
            '  if (data != nil) {\n'
            '    dataMap = [NSMutableDictionary dictionary];  // [S] 0x23204\n'
            '    dataMap[NSPasteboardTypeString] = data;      // [S] 0x23224\n'
            '    if (fmtHtml) {\n'
            '      dataMap[NSPasteboardTypeHTML] = data;      // [S] 0x3284\n'
            '    } else if (fmtMd) {\n'
            '      dataMap[@"net.daringfireball.markdown"] = data;  // [S] 0x32b8（cfstring 0xb5b38）\n'
            '    }\n'
            '    types = [dataMap allKeys];                   // [S] 0x232ec（[E] text→[String]、\n'
            '    // html→[String,HTML] 与官方 item.types 转储同序——同键同 Foundation allKeys）\n'
            '  }\n'
            '  if (dataMap == nil) {\n'
            '    return makeResult(false, "pasteboard_write_failed", 0);  // [S] 调用点 0x23364\n'
            '  }\n'
            '  session = std::make_shared<ProvidedPasteSession>();\n'
            '  session->beginAt = std::chrono::steady_clock::now();\n'
            '  token = ++g_pasteToken;  // [S] 0x2318c-0x231a4 计数器互斥自增（成功路径才烧号=原时点）\n'
            '  session->dataMap = dataMap;  // [S] 会话 +0x0 字典（storeStrong 0x232e8）\n'
            '  CFRetain((CFTypeRef)dataMap);\n'
            '  session->types = types;\n'
            '  CFRetain((CFTypeRef)types);\n'
            '  // [S] 注册表先登记（0x23318-0x237c4）再写剪贴板（0x237d0+ 写块）——写块内\n'
            '  // 剪贴板服务首轮拉取即可命中会话；写失败回滚（注销 0x238f0+ + 恢复原内容）。\n'
            '  g_providedPastes[token] = session;\n'
            '  RunOnMainThreadSync(writeBlock);  // λ $_0 载体（前置定义，块体逐字同旧）\n'
            '  if (!written) {\n'
            '    // [S] pasteboard_write_failed：注册表注销（0x238f0+）+ 结果对象（0x238e0）\n'
            '    g_providedPastes.erase(token);\n'
            '    return makeResult(false, "pasteboard_write_failed", 0);  // [S] 调用点 0x239ec\n'
            '  }\n'
            '  return makeResult(true, nullptr, (unsigned long long)token);  // [S] 调用点 0x238e0\n'
            '  // [E] {ok:true,error:null,token:N}（键序不变）\n'
            '}\n'
            'Napi::Value PasteboardFinishProvidedPaste(const Napi::CallbackInfo &info) {\n'),
    },
    {
        "id": "BB17-10-Peer-readKey",
        "old": ('  if (SecCodeCopySigningInformation(code, kSecCSSigningInformation, &sigInfo) == errSecSuccess &&\n'
            '      sigInfo != nullptr) {\n'
            '    Napi::Object o = Napi::Object::New(env);\n'
            '    const struct {\n'
            '      CFStringRef key;\n'
            '      const char *jsKey;\n'
            '    } kEntries[2] = {\n'
            '        {kSecCodeInfoTeamIdentifier, "teamIdentifier"},\n'
            '        {kSecCodeInfoIdentifier, "identifier"},\n'
            '    };\n'
            '    for (const auto &e : kEntries) {\n'
            '      CFTypeRef v = CFDictionaryGetValue(sigInfo, e.key);\n'
            '      char cbuf[0x200];  // [S] 0x2e00 mov w2,#0x200\n'
            '      if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID() &&\n'
            '          CFStringGetCString((CFStringRef)v, cbuf, sizeof(cbuf), kCFStringEncodingUTF8))\n'
            '        o.Set(e.jsKey, Napi::String::New(env, cbuf));\n'
            '      else\n'
            '        o.Set(e.jsKey, env.Null());  // [S] 0x2e3c：值不可得 → 键置 null（不跳过）\n'
            '    }\n'
            '    result = o;\n'
            '    CFRelease(sigInfo);\n'),
        "new": ('  if (SecCodeCopySigningInformation(code, kSecCSSigningInformation, &sigInfo) == errSecSuccess &&\n'
            '      sigInfo != nullptr) {\n'
            '    // [bibao-batch17] 官方 λ $_0clEPK10__CFStringPKc@0x2da0（420B 独立发射；\n'
            '    // 调用点 0x2b4c (kSecCodeInfoTeamIdentifier,"teamIdentifier")/0x2b68\n'
            '    // (kSecCodeInfoIdentifier,"identifier")——捕获 [sigInfo,o,env] 三引用，\n'
            '    // CFDictionaryGetValue+类型门+CFStringGetCString(0x200)/UTF8，失败键置 null）。\n'
            '    // 体=原 kEntries 循环体逐字；两调用序=原循环序（行为零改变）。\n'
            '    Napi::Object o = Napi::Object::New(env);\n'
            '    auto readKey = [&sigInfo, &o, &env](CFStringRef key, const char *jsKey)\n'
            '        __attribute__((noinline)) {\n'
            '      CFTypeRef v = CFDictionaryGetValue(sigInfo, key);\n'
            '      char cbuf[0x200];  // [S] 0x2e00 mov w2,#0x200\n'
            '      if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID() &&\n'
            '          CFStringGetCString((CFStringRef)v, cbuf, sizeof(cbuf), kCFStringEncodingUTF8))\n'
            '        o.Set(jsKey, Napi::String::New(env, cbuf));\n'
            '      else\n'
            '        o.Set(jsKey, env.Null());  // [S] 0x2e3c：值不可得 → 键置 null（不跳过）\n'
            '    };\n'
            '    readKey(kSecCodeInfoTeamIdentifier, "teamIdentifier");  // [S] 调用点 0x2b4c\n'
            '    readKey(kSecCodeInfoIdentifier, "identifier");          // [S] 调用点 0x2b68\n'
            '    result = o;\n'
            '    CFRelease(sigInfo);\n'),
    },
    {
        "id": "BB17-11-PipStart-readDim",
        "old": ('  double rawWid = info[0].As<Napi::Number>().DoubleValue();\n'
            '  if (rawWid <= 0 || rawWid > 4294967295.0) return Napi::Boolean::New(env, false);\n'
            '  int width = 0, height = 0;\n'
            '  if (info.Length() > 1 && info[1].IsNumber()) width = info[1].As<Napi::Number>().Int32Value();\n'
            '  if (info.Length() > 2 && info[2].IsNumber()) height = info[2].As<Napi::Number>().Int32Value();\n'
            '  std::string group;\n'
            '  if (info.Length() > 3 && info[3].IsString()) group = info[3].As<Napi::String>().Utf8Value();\n'),
        "new": ('  double rawWid = info[0].As<Napi::Number>().DoubleValue();\n'
            '  if (rawWid <= 0 || rawWid > 4294967295.0) return Napi::Boolean::New(env, false);\n'
            '  // [bibao-batch17] 官方 λ $_0clEmiPi@0x856bc（1112B 独立发射；调用点 0x85554\n'
            '  // readDim(1,1920,&width)/0x8556c readDim(2,1080,&height)——第二参=上限门实参）。\n'
            '  // 官方 λ 体内做 0<=v<=上限 的整数校验（负/非整/超限 → false 早退）；本仓既有\n'
            '  // 值域为宽松 IsNumber+Int32Value——行为零改变纪律下形参表对齐、官方值域门\n'
            '  // 不引入（值域面分歧留 [E] 登记）。noinline=官方多调用点不内联形态的等价面。\n'
            '  auto readDim = [&info](unsigned long idx, int limit, int *out)\n'
            '      __attribute__((noinline)) -> bool {\n'
            '    (void)limit;  // 形参位保留（官方上限门不启用——上行注）\n'
            '    *out = 0;\n'
            '    if (idx < info.Length() && info[idx].IsNumber())\n'
            '      *out = info[idx].As<Napi::Number>().Int32Value();\n'
            '    return true;\n'
            '  };\n'
            '  int width = 0, height = 0;\n'
            '  readDim(1, 1920, &width);\n'
            '  readDim(2, 1080, &height);\n'
            '  std::string group;\n'
            '  if (info.Length() > 3 && info[3].IsString()) group = info[3].As<Napi::String>().Utf8Value();\n'),
    },
    {
        "id": "BB17-12-BoundsToJs-noinline",
        "old": ('// [E] λ（0x4438）：CGRect → New(env,4) + set_element 0..3 = [x,y,w,h]\n'
            'namespace {  // —— C1SYM12：官方 (anonymous namespace)::BoundsToJs(Napi::Env, CGRect) 匿名 ns 形态 ——\n'
            'static Napi::Array BoundsToJs(Napi::Env env, CGRect r) {\n'
            '  Napi::Array a = Napi::Array::New(env, 4);\n'
            '  a.Set((uint32_t)0, Napi::Number::New(env, r.origin.x));\n'),
        "new": ('// [E] λ（0x4438）：CGRect → New(env,4) + set_element 0..3 = [x,y,w,h]\n'
            'namespace {  // —— C1SYM12：官方 (anonymous namespace)::BoundsToJs(Napi::Env, CGRect) 匿名 ns 形态 ——\n'
            '// [bibao-batch17] noinline 增补：rectToJs λ（ProjectFrameContentForTest 载体）成为\n'
            '// 唯一显式调用点后 -O3 将本函数内联进 λ 体致独立发射消隐（官方 0x55660 在位）\n'
            '// ——noinline 保外联发射，行为零改变（纯编译形态）。\n'
            '__attribute__((noinline)) static Napi::Array BoundsToJs(Napi::Env env, CGRect r) {\n'
            '  Napi::Array a = Napi::Array::New(env, 4);\n'
            '  a.Set((uint32_t)0, Napi::Number::New(env, r.origin.x));\n'),
    },
    {
        "id": "BB17-13-ProjectFrame-rectToJs",
        "old": ('                                          &proj))\n'
            '    return env.Null();  // [E] 0x16168\n'
            '  Napi::Object out = Napi::Object::New(env);       // [E] 0x16174\n'
            '  out.Set("crop", BoundsToJs(env, proj.crop));       // [S] "crop" 0xab1d7\n'
            '  out.Set("pointer", BoundsToJs(env, proj.pointer)); // [S] "pointer" 0xab1dc\n'
            '  return out;\n'
            '}\n'),
        "new": ('                                          &proj))\n'
            '    return env.Null();  // [E] 0x16168\n'
            '  // [bibao-batch17] 官方 λ $_0clE6CGRect@0x44388（652B 独立发射；调用点\n'
            '  // 0x16188 crop/0x161b0 pointer——napi_create_array_with_length(4)+逐元\n'
            '  // napi_create_double 实录）。体=BoundsToJs 同语义 CGRect→Array[4]；行为零改变\n'
            '  //（透传原 helper，noinline=官方两调用点不内联形态的等价面）。\n'
            '  auto rectToJs = [&env](CGRect r) __attribute__((noinline)) -> Napi::Array {\n'
            '    return BoundsToJs(env, r);\n'
            '  };\n'
            '  Napi::Object out = Napi::Object::New(env);       // [E] 0x16174\n'
            '  out.Set("crop", rectToJs(proj.crop));             // [S] "crop" 0xab1d7\n'
            '  out.Set("pointer", rectToJs(proj.pointer));       // [S] "pointer" 0xab1dc\n'
            '  return out;\n'
            '}\n'),
    },
    {
        "id": "BB17-14-tail-marker",
        "old": ('# 序号天花板（gongren §3.2 先例）。零语义改动；豁免证据链与逐枚甄别表见\n'
            '# batches/byref-batch16.md；解锁=方案师专项「ARC 迁移批」（buhuo §五.1）。\n'),
        "new": ('# 序号天花板（gongren §3.2 先例）。零语义改动；豁免证据链与逐枚甄别表见\n'
            '# batches/byref-batch16.md；解锁=方案师专项「ARC 迁移批」（buhuo §五.1）。\n'
            '\n'
            '# [BIBAO17-APPLIED] λ 闭包形参域批次17：6 枚 λ 收敛（PipStart $_0clEmiPi/\n'
            '# Pasteboard $_1clEbPKcy/ProjectFrameContentForTest $_0clE6CGRect/\n'
            '# PeerCodeSigningSummary $_0clEPK10__CFStringPKc/CopyPipVisibleScreenSnapshot\n'
            '# $_0clES1_/CopyRequestedSurfaceById $_2clEPKvm，noinline-λ 机制=buhuo15\n'
            '# /tmp/batch15-buhuo/flagtest/lam.mm 已验证）+TSF CallJS λ 与 prepareSynthetic\n'
            '# 握手 2 枚豁免登记（node-addon-api 7.1.1 版本面/c101-c104 canon 回声复合门，\n'
            '# 先例=bianma16 ⑥+jiaodian15 #14）。副作用面：seedAttr λ 内联消隐（extra −1，\n'
            '# 对齐官方内联形）+OpenApp block-literal 族 $_14→$_16 连带位移（TU 级计数，\n'
            '# buhuo15 台账行 28 族移交面）。证据链见 batches/bibao-batch17.md。\n'),
    },
]

# 证人锚（恒验——apply 前后均在位的施工前提；失配=前提变动须重验）
WITNESSES = [
    ("W1-pipstart-host", "Napi::Value PipStart(const Napi::CallbackInfo &info) {"),
    ("W2-pasteboard-host", "Napi::Value PasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {"),
    ("W3-projectframe-host", "Napi::Value ProjectFrameContentForTest(const Napi::CallbackInfo &info) {"),
    ("W4-peer-host", "Napi::Value PeerCodeSigningSummary(const Napi::CallbackInfo &info) {"),
    ("W5-copypipvisible-host", "__attribute__((noinline)) static PipScreenSnapshot CopyPipVisibleScreenSnapshot(NSScreen *screen) {"),
    ("W6-copyrequested-host", "static AXUIElementRef CopyRequestedSurfaceById(AXUIElementRef app, uint32_t requestedWindowId,"),
    ("W7-handshake-block-premise", "  std::shared_ptr<HandshakeResult> handshake = std::make_shared<HandshakeResult>();"),
]


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]
    try:
        text = open(target, encoding="utf-8").read()
    except OSError as e:
        print(f"ANCHOR-FAIL: 目标不可读 {target}: {e}")
        return 2
    applied = text.count(SENTINEL) >= 1
    for wid, pat in WITNESSES:
        cnt = text.count(pat)
        if cnt != 1:
            print(f"WITNESS-FAIL: {wid} count={cnt} != 1（施工前提变动，须重验）")
            return 2
    if applied:
        print("已应用（检测到 bibao-batch17 标记，证人锚全在位）")
        return 0 if check_only else 3
    for i, op in enumerate(OPS_META):
        cnt = text.count(op["old"])
        if cnt != 1:
            print(f"ANCHOR-FAIL: op {i} {op['id']} count={cnt} != 1")
            return 2
        if not check_only:
            text = text.replace(op["old"], op["new"], 1)
    if check_only:
        print(f"check OK: {len(OPS_META)}/{len(OPS_META)} ops + "
              f"{len(WITNESSES)}/{len(WITNESSES)} witnesses 全命中（未应用态）")
        return 0
    open(target, "w", encoding="utf-8").write(text)
    print(f"applied {len(OPS_META)}/{len(OPS_META)} ops + witnesses {len(WITNESSES)} -> {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
