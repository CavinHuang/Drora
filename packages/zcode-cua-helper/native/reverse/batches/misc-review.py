#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""批次 misc-review：杂项与复核修正（2026-11-20）。

五域合一（证据细节见 misc-review.md）：
  P1 ghostMoveTarget 从 shown=true 组发起 → 立即置 false 并全程保持
     （[E] 双 addon 隔离进程复现：即时/滑翔 6 采样/终态均 false）
  P2 全局键盘四面（typeText/pressKey/keyDown/keyUp Global）补官方 [S] 双门：
     AXIsProcessTrustedWithOptions(prompt:false) 信任门（校验后）+
     try_lock(0xbb000+0xc00) 在途门（长/和弦检查后）+ 0xe72 移入 0xbc0 锁内读。
     [E] 在途门经 216+ 采样探针在官方 JS 面不可观测（结构对齐，零行为差）。
  P3 ImageIO 编码/统计面：InspectPngContent 全量实现（CGImageSource+缩略图 64 上限+
     5-5-5 色桶+反预乘+11 键统计）；applicationIconPngAsync 换官方
     ApplicationIconWorker 路线（iconForFile+32x32 RGBA+EncodeImageData）——
     返回面修正为 base64 字符串（官方实测，旧 Buffer 为形态错误）。
  P4 AxErrName 字面量族对齐官方（parameterized_unsupported/precision；
     删 notification_registered/notification_not_registered 两用例→default failure）。
  P5 env 键：ZCODE_CUA_CURSOR_OVERLAY 预置 ghost enabled（{"1","true","on"} 忽略大小写）；
     ZCODE_CUA_LIVE_NATIVE=="1" 时增注册 16 个 PiP 测试钩子（形态已探）。
     ZCODE_CUA_GHOST_CAPTURE 无 JS 可观测消费面→仅登记（md）。

用法：python3 misc-review.py（读 ../generate-mac-rebuilt.py → 逐锚 assert →
替换/插入 → 写回；assert 失败非零退出并打印锚名）。本脚本不编译；演练链见 md。
"""
import os.path as osp
import sys

GEN = osp.normpath(osp.join(osp.dirname(osp.abspath(__file__)), "..", "generate-mac-rebuilt.py"))

with open(GEN, encoding="utf-8") as f:
    src = f.read()
applied = []


def patch(name, old, new):
    global src
    n = src.count(old)
    assert n == 1, f"锚 [{name}] 命中 {n} 处（期望 1）"
    src = src.replace(old, new)
    applied.append(name)


def patch_span(name, start_marker, end_marker, new_text):
    """把 [start_marker, end_marker] 闭区间整段替换为 new_text。"""
    global src
    assert src.count(start_marker) == 1, f"span 锚头 [{name}] 命中 {src.count(start_marker)} 处"
    i = src.find(start_marker)
    j = src.find(end_marker, i)
    assert j != -1 and src.find(end_marker, j + 1) == -1, f"span 锚尾 [{name}] 不唯一或缺失"
    src = src[:i] + new_text + src[j + len(end_marker):]
    applied.append(name)


# --------------------------------------------------------------------------
# P0 includes：ImageIO（CGImageSource/CGImageDestination）显式引入。
# [S] 官方 nm -p 导入 8 函数符号 + 5 常量：CGImageSourceCreateWithData/
# CreateThumbnailAtIndex/CopyPropertiesAtIndex/GetCount/GetType +
# CGImageDestinationCreateWithData/AddImage/Finalize +
# kCGImageDestinationLossyCompressionQuality / kCGImageSourceCreateThumbnail
# FromImageAlways / ThumbnailMaxPixelSize / CreateThumbnailWithTransform /
# ShouldCacheImmediately。
# --------------------------------------------------------------------------
patch("includes_imageio",
      "#include <ApplicationServices/ApplicationServices.h>",
      "#include <ApplicationServices/ApplicationServices.h>\n"
      "#import <ImageIO/ImageIO.h>  // CGImageSource/Destination（misc-review 批 [S]）")

# --------------------------------------------------------------------------
# P1 ghostMoveTarget：shown=true 组发起 → 立即置 false 并全程保持。
# --------------------------------------------------------------------------
patch("ghost_move_target_shown",
      '''  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false;
  g.idleAlpha = 1; g.occlusionAlpha = 0; g.feedbackAlpha = 0;''',
      '''  GhostGroup &g = g_ghostGroups["default"];
  g.multi = false;
  // [E] misc-review 2026-11-20（双 addon 隔离进程复现，ghost4 同款序列）：从 shown=true
  // 组发起（move(300,300) 先行）时，moveTarget(1000,800,1,0) 即时读 groups.default.
  // shown=false、顶层 shown=false，滑翔期 6 采样点（120ms 间隔）均 false、终态 false
  // ——立即置 false 并全程保持；idle/occl/fb=1/0/0 与 fresh 态一致（既有 [E] 不变）。
  g.shown = false;
  g.idleAlpha = 1; g.occlusionAlpha = 0; g.feedbackAlpha = 0;''')

# --------------------------------------------------------------------------
# P2 全局键盘四面：mutex 声明 + AX 信任门 helper。
# --------------------------------------------------------------------------
patch("input_mutex_decl",
      "static bool g_inputQueueClosed = false;",
      '''static bool g_inputQueueClosed = false;
// —— misc-review 批（2026-11-20）全局键盘四面官方双门 [S] ——
// 共享输入 mutex（0xbb000+0xc00）与 0xe72 读取锁（0xbc0）：typeTextGlobal@0x21f04 /
// pressKeyGlobal@0x22664 / keyDownGlobal@0x26590 / keyUpGlobal@0x26a78 均
// try_lock(0xc00) 失败→false（0x21f08 cbz→0x221bc w25=0 路径），成功后在 0xbc0
// 锁内读 0xe72（0x21f0c-0x21f2c），投递完解锁（0x22200）；InputWorker::Execute@0x47ab4
// 同把 try_lock（失败→error "input_busy"），持锁跑完整投递循环（chunk 间
// this_thread::sleep_for 0x7a1200=8ms）。
// [E] 复核（2026-11-20 misc-review 探针，官方侧）：typeTextToPid(999999,'x'×1024)
// worker 实测在途 ~520ms 期间 typeTextGlobal(42) 密集采样 216+ 次恒抛 TypeError
// （无 gate-false）；holdKeyToPid(999999,'a',3s) 挂起期间同测恒 throw——该门在 JS
// 单线程可观测面内不暴露（竞态窗口仅工作线程真实持锁投递时存在，安全探针面（死 pid）
// 不可达）。本实现为结构对齐：同线程调用无竞争，行为零变化（演练探针复验）。
static std::mutex g_inputStateMutex;  // [S] 0xbc0：0xe72 读取锁（官方锁序）
static std::mutex g_inputPostMutex;   // [S] 0xc00：投递串行 try_lock 在途门
// [S] 官方四面在 string 校验后、长度/和弦检查前读
// AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt:false})，不信任→false
// （typeTextGlobal@0x21cc4-0x21d28；pressKey@0x22648 / keyDown@0x26574 /
// keyUp@0x26a5c 同构）。探针环境受信任不可观测；未信任环境（TCC 拒绝）为真实行为差。
static bool AxTrustedNoPrompt() {
  const void *keys[1] = {kAXTrustedCheckOptionPrompt};
  const void *vals[1] = {kCFBooleanFalse};
  CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, keys, vals, 1,
                                            &kCFTypeDictionaryKeyCallBacks,
                                            &kCFTypeDictionaryValueCallBacks);
  bool trusted = opts != nullptr && AXIsProcessTrustedWithOptions(opts);
  if (opts != nullptr) CFRelease(opts);
  return trusted;
}''')

# --------------------------------------------------------------------------
# P2a typeTextGlobal：AX 门 + try_lock 门 + 0xe72 锁内读。
# --------------------------------------------------------------------------
patch("ttg_ax_gate",
      '''  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 锁存
  std::string text = info[0].As<Napi::String>().Utf8Value();''',
      '''  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x21cc4 AX 信任门（misc-review 批）
  std::string text = info[0].As<Napi::String>().Utf8Value();''')
patch("ttg_posting_gate",
      '''  if (Utf16LengthOfUtf8(text) > 1024) return Napi::Boolean::New(env, false);
  bool ok = PostUnicodeText(text, true);
  if (ok) ok = PostUnicodeText(text, false);
  return Napi::Boolean::New(env, ok);
}''',
      '''  if (Utf16LengthOfUtf8(text) > 1024) return Napi::Boolean::New(env, false);
  // [S] misc-review 批：try_lock(0xc00) 在途门（0x21f04；失败→false 0x221bc）→
  // 0xbc0 锁内读 0xe72（0x21f0c-0x21f2c）→ 投递 → 解锁（0x22200）。0xe72 读取由
  // 校验后前移至此（官方序：长度→try_lock→e72；两 false 路径不可区分，观测等价）。
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;
  }
  if (ok) {
    ok = PostUnicodeText(text, true);
    if (ok) ok = PostUnicodeText(text, false);
  }
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}''')

# --------------------------------------------------------------------------
# P2b pressKeyGlobal：AX 门（空文本检查后）+ try_lock 门（投递前）。
# --------------------------------------------------------------------------
patch("pkg_ax_gate",
      '''  if (key.empty()) return Napi::Boolean::New(env, false);
  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  CGEventFlags flags = 0;''',
      '''  if (key.empty()) return Napi::Boolean::New(env, false);
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x22648 AX 信任门（misc-review 批）
  CGEventFlags flags = 0;''')
patch("pkg_posting_gate",
      '''  bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                    : PostUnicodeText(unicodeKey, true, flags);
  if (ok) ok = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                       : PostUnicodeText(unicodeKey, false, flags);
  return Napi::Boolean::New(env, ok);
}''',
      '''  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x22664 在途门（misc-review 批）
  bool ok;
  {
    std::lock_guard<std::mutex> stLock(g_inputStateMutex);
    ok = !g_inputQueueClosed;  // [S] 0xe72 校验后锁存（0xbc0 锁内读，官方锁序）
  }
  if (ok) ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                       : PostUnicodeText(unicodeKey, true, flags);
  if (ok) ok = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                       : PostUnicodeText(unicodeKey, false, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}''')

# --------------------------------------------------------------------------
# P2c keyDownGlobal / P2d keyUpGlobal：AX 门 + try_lock 门（单发投递）。
# --------------------------------------------------------------------------
patch("kdg_gates",
      '''  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  // [I] 与 pressKeyGlobal 同解析器（[S] 键名表共享）；空/未知名 → false 不注入。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env,
      kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                              : PostUnicodeText(unicodeKey, true, flags));
}''',
      '''  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26574 AX 信任门（misc-review 批）
  // [I] 与 pressKeyGlobal 同解析器（[S] 键名表共享）；空/未知名 → false 不注入。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26590 在途门
  const bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, true, flags)
                                          : PostUnicodeText(unicodeKey, true, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}''')
patch("kug_gates",
      '''  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  // [I] 与 keyDownGlobal 对称（仅 keyUp 注入）。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  return Napi::Boolean::New(env,
      kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                              : PostUnicodeText(unicodeKey, false, flags));
}''',
      '''  if (g_inputQueueClosed) return Napi::Boolean::New(env, false);  // [S] 0xe72 校验后锁存
  if (!AxTrustedNoPrompt()) return Napi::Boolean::New(env, false);  // [S] 0x26a5c AX 信任门（misc-review 批）
  // [I] 与 keyDownGlobal 对称（仅 keyUp 注入）。
  KeyResolveKind kind = ResolveKeyChord(key, &flags, &code, &unicodeKey);
  if (kind == kKeyResolveFail) return Napi::Boolean::New(env, false);
  if (!g_inputPostMutex.try_lock()) return Napi::Boolean::New(env, false);  // [S] 0x26a78 在途门
  const bool ok = kind == kKeyResolveCode ? PostKeyEvent(code, false, flags)
                                          : PostUnicodeText(unicodeKey, false, flags);
  g_inputPostMutex.unlock();
  return Napi::Boolean::New(env, ok);
}''')

# --------------------------------------------------------------------------
# P3a InspectPngContent 全量实现（替换 null 桩）。
# --------------------------------------------------------------------------
patch("inspect_png_content",
      '''Napi::Value Mac_inspectPngContent(const Napi::CallbackInfo &info) {
  return info.Env().Null();  // [E] 普通合法 PNG 亦 null（CUA 元数据面）
}''',
      '''Napi::Value Mac_inspectPngContent(const Napi::CallbackInfo &info) {
  // —— misc-review 批（2026-11-20）全量实现，替换 null 桩 ——
  // [S] 官方 InspectPngContent@0x8fe4 反汇编：TypedArray 门（napi_is_typedarray，
  // 0x903c；非 TA/缺参→null）；类型须 uint8(1)/uint16(2)（0x9218 sub#1+cmp#2+b.hs）；
  // 元素数∈[33,0x4000000]（0x9228-0x9238 负偏移窗 (len-0x4000001) vs -0x3ffffe1 无符号
  // 比较：len≤32 或 ≥0x4000001→null）→ CFDataCreate→CGImageSourceCreateWithData
  // （0x93ec，null→null）→ CGImageSourceGetType 须==public.png（0x94bc-0x94d0 CFEqual，
  // 非 PNG 图像→null）→ GetCount==1（0x94d8）→ CopyPropertiesAtIndex 取
  // kCGImagePropertyPixelWidth/Height（CopyDictionaryInt64，0x9500-0x9530；失败或
  // w/h∉[1,0x20001)→null）→ w>(0x4000000/h)→null（0x956c udiv 整除比较，像素量上限）
  // → 缩略图 options 4 键（Always=true/MaxPixelSize=64(SInt64)/WithTransform=true/
  // ShouldCacheImmediately=true，0x9588-0x9614）→ CreateThumbnailAtIndex（null→null）
  // → 缩略图 W/H∉[1,64]→null（0x9698/0x96a8 cmn 窗检查）→ RGBA8888 位图（0x4001=
  // 32Big|PremultipliedLast，bpr=W*4，0x96c0-0x96f4）+ BlendMode Copy(0x11)（0x970c）
  // + 插值 Low(1)（0x9718）直接渲染进缓冲采样。
  // 逐像素（0x9838-0x98e8）：A<16 跳过；反预乘 c'=(c*255+A/2)/A（udiv 链 0x9854-0x9868）
  // 再 min(c',255)（0x986c csel）；色桶 key=r5g5b5（(r<<7)&0x7c00|(g>>3)<<5|(b>>3)，
  // 0x98b0-0x98bc）入 unordered_map<uint16,uint32>；min/max 逐通道（初值 255/0，仅可见
  // 像素）；distinct=size、dominant=最大桶（csinc 链 0x9820-0x9828）。
  // 结果 11 键（官方 Set 顺序 0x994c-0x9adc）：width/height(double)、sampleWidth/
  // sampleHeight(double)、sampledPixelCount(double)、visiblePixelCount(uint)、
  // distinctColorBucketCount(double=size_t→f64)、dominantColorPixelCount(uint)、
  // maxChannelRange(uint；visible==0→0)、minVisibleChannel/maxVisibleChannel(double；
  // visible==0→0)。
  // [E] 2026-11-20 官方 node 直调探针（自建测试图，misc-review.md 附全量）：
  // red1x1{1,1,1,1,1,1,1,0,0,255} / transparent{visible:0,dominant:0,...0} /
  // alpha100{min:10,max:31} / alpha15（A=15<16→visible:0）/ w33 / grad64（distinct
  // 1536,dominant 4,range 252）/ two100x50（缩略 64x32）/ grad200x100（64x32）逐字段
  // 一致；jpeg/w131073/overpx/garbage32/garbage33/非 TA/uint16 非 PNG/noarg→null。
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsTypedArray()) return env.Null();  // [S] 0x901c-0x9040
  napi_typedarray_type tat = napi_int8_array;
  size_t elems = 0;
  void *data = nullptr;
  if (napi_get_typedarray_info(env, info[0], &tat, &elems, &data, nullptr, nullptr) != napi_ok)
    return env.Null();
  if (tat != napi_uint8_array && tat != napi_uint16_array) return env.Null();  // [S] 0x9218
  if (elems < 33 || elems > 0x4000000) return env.Null();  // [S] 0x9228-0x9238
  const size_t bytes = elems * (tat == napi_uint8_array ? 1 : 2);
  CFDataRef cf = CFDataCreate(kCFAllocatorDefault, (const UInt8 *)data, (CFIndex)bytes);
  if (cf == nullptr) return env.Null();
  CGImageSourceRef imgSrc = CGImageSourceCreateWithData(cf, nullptr);
  CFRelease(cf);
  if (imgSrc == nullptr) return env.Null();  // [S] 0x93ec-0x93fc
  CFStringRef srcType = CGImageSourceGetType(imgSrc);
  bool ok = srcType != nullptr &&
            CFStringCompare(srcType, CFSTR("public.png"), 0) == kCFCompareEqualTo;  // [S] 0x94bc
  if (ok) ok = CGImageSourceGetCount(imgSrc) == 1;  // [S] 0x94d8
  int64_t w = 0, h = 0;
  CFDictionaryRef props = nullptr;
  if (ok) {
    props = CGImageSourceCopyPropertiesAtIndex(imgSrc, 0, nullptr);
    ok = props != nullptr;  // [S] 0x94fc
  }
  if (ok) {
    CFNumberRef wn = (CFNumberRef)CFDictionaryGetValue(props, kCGImagePropertyPixelWidth);
    CFNumberRef hn = (CFNumberRef)CFDictionaryGetValue(props, kCGImagePropertyPixelHeight);
    ok = wn != nullptr && CFNumberGetValue(wn, kCFNumberSInt64Type, &w) &&
         hn != nullptr && CFNumberGetValue(hn, kCFNumberSInt64Type, &h);
  }
  if (ok) ok = w >= 1 && h >= 1 && w < 0x20001 && h < 0x20001 &&
               !(w > (int64_t)(0x4000000u / (uint64_t)h));  // [S] 0x9538-0x9578
  CGImageRef thumb = nullptr;
  if (ok) {
    int64_t maxPx = 64;
    CFNumberRef maxNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt64Type, &maxPx);
    const void *optKeys[4] = {kCGImageSourceCreateThumbnailFromImageAlways,
                              kCGImageSourceThumbnailMaxPixelSize,
                              kCGImageSourceCreateThumbnailWithTransform,
                              kCGImageSourceShouldCacheImmediately};
    const void *optVals[4] = {kCFBooleanTrue, maxNum, kCFBooleanTrue, kCFBooleanTrue};
    CFDictionaryRef opts = CFDictionaryCreate(kCFAllocatorDefault, optKeys, optVals, 4,
                                              &kCFTypeDictionaryKeyCallBacks,
                                              &kCFTypeDictionaryValueCallBacks);
    if (opts != nullptr) {
      thumb = CGImageSourceCreateThumbnailAtIndex(imgSrc, 0, opts);  // [S] 0x962c
      CFRelease(opts);
    }
    if (maxNum != nullptr) CFRelease(maxNum);
  }
  if (props != nullptr) CFRelease(props);
  CFRelease(imgSrc);
  if (thumb == nullptr) return env.Null();
  const size_t tw = CGImageGetWidth(thumb), thh = CGImageGetHeight(thumb);
  if (tw < 1 || tw > 64 || thh < 1 || thh > 64) {  // [S] 0x9698/0x96a8
    CFRelease(thumb);
    return env.Null();
  }
  const size_t bpr = tw * 4;
  std::vector<uint8_t> buf(bpr * thh);
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = cs != nullptr ? CGBitmapContextCreate(buf.data(), tw, thh, 8, (size_t)bpr,
                                    cs, kCGImageAlphaPremultipliedLast | kCGImageByteOrder32Big)
                                   : nullptr;  // [S] 0x4001 位图信息
  if (cs != nullptr) CGColorSpaceRelease(cs);
  if (ctx == nullptr) {
    CFRelease(thumb);
    return env.Null();
  }
  CGContextSetBlendMode(ctx, kCGBlendModeCopy);                // [S] 0x970c w1=0x11
  CGContextSetInterpolationQuality(ctx, kCGInterpolationLow);  // [S] 0x9718 w1=1
  CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)tw, (CGFloat)thh), thumb);
  CGContextRelease(ctx);
  CFRelease(thumb);
  uint32_t visible = 0, dominant = 0;
  uint8_t minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
  std::unordered_map<uint16_t, uint32_t> buckets;
  const size_t n = tw * thh;
  for (size_t i = 0; i < n; i++) {
    const uint8_t *px = buf.data() + i * 4;
    const uint8_t a = px[3];
    if (a < 16) continue;  // [S] 0x9844 cmp #0x10 b.lo
    visible++;
    const uint32_t half = (uint32_t)a >> 1;
    const auto unpre = [&](uint8_t c) -> uint8_t {
      const uint32_t v = ((uint32_t)c * 255u + half) / a;  // [S] (c*255+A/2)/A
      return v > 255 ? 255 : (uint8_t)v;                    // [S] min(c',255)
    };
    const uint8_t r = unpre(px[0]), g = unpre(px[1]), b = unpre(px[2]);
    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;
    const uint16_t key =
        (uint16_t)(((r << 7) & 0x7c00) | ((g >> 3) << 5) | (b >> 3));  // [S] r5g5b5
    uint32_t &cnt = buckets[key];
    cnt++;
    if (cnt > dominant) dominant = cnt;  // [S] csinc 最大桶
  }
  Napi::Object r = Napi::Object::New(env);
  r.Set("width", Napi::Number::New(env, (double)w));
  r.Set("height", Napi::Number::New(env, (double)h));
  r.Set("sampleWidth", Napi::Number::New(env, (double)tw));
  r.Set("sampleHeight", Napi::Number::New(env, (double)thh));
  r.Set("sampledPixelCount", Napi::Number::New(env, (double)n));
  r.Set("visiblePixelCount", Napi::Number::New(env, (double)visible));
  r.Set("distinctColorBucketCount", Napi::Number::New(env, (double)buckets.size()));
  r.Set("dominantColorPixelCount", Napi::Number::New(env, (double)dominant));
  const uint32_t range = visible == 0
      ? 0u
      : (uint32_t)std::max({(int)maxR - (int)minR, (int)maxG - (int)minG, (int)maxB - (int)minB});
  r.Set("maxChannelRange", Napi::Number::New(env, (double)range));
  r.Set("minVisibleChannel", Napi::Number::New(env,
      visible == 0 ? 0.0 : (double)std::min({(int)minR, (int)minG, (int)minB})));
  r.Set("maxVisibleChannel", Napi::Number::New(env,
      visible == 0 ? 0.0 : (double)std::max({(int)maxR, (int)maxG, (int)maxB})));
  return r;
}''')

# --------------------------------------------------------------------------
# P3b applicationIconPngAsync：官方 ApplicationIconWorker 路线 + EncodeImageData
# （返回面修正：base64 字符串，非 Buffer）。
# --------------------------------------------------------------------------
patch_span("icon_worker_route",
      '''Napi::Value Mac_applicationIconPngAsync(const Napi::CallbackInfo &info) {''',
      '''  d.Resolve(Napi::Buffer<uint8_t>::Copy(env, (const uint8_t *)png.bytes, png.length));
  return d.Promise();
}''',
      '''// —— misc-review 批（2026-11-20）：EncodeImageData/AxBase64Encode（[S] 0x2b00c 起）——
// [S] EncodeImageData(CGImage,string,double)：宽/高任一 0→空；scale=min(1920.0/
// max(w,h),1)（0x2b080 mov 0x409e000000000000=1920.0；fdiv；fminnm 1.0）→ floor 后
// max(1,·)（csinc）；与原尺寸一致→CGImageRetain 直用，否则 RGBA（0x4001，bpr=w*4）
// 位图重采样（插值 High(3)，0x2b10c）→CGBitmapContextCreateImage；格式 "jpeg"/"jpg"
// （0x2b194 逐字节 0x6765706a / 0x2b1e4 rev 比较 0x6a706700）→public.jpeg +
// kCGImageDestinationLossyCompressionQuality=quality（0x2b244-0x2b28c），否则（含
// "png"）→public.png（0xb5000+0x638/0x658 两 cfstring）；CGImageDestination
// CreateWithData→AddImage→Finalize（0x2b2a0-0x2b2d4）；长度>0xc00<<12（12MiB）→失败
// （0x2b2e4）；尾段 base64（字母表 0xa9fb1，'='=0x3d 补位，3 字节组移位 2/4/6）。
static std::string AxBase64Encode(const uint8_t *data, size_t len) {
  static const char kAlpha[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  for (size_t i = 0; i < len; i += 3) {
    uint32_t v = (uint32_t)data[i] << 16;
    if (i + 1 < len) v |= (uint32_t)data[i + 1] << 8;
    if (i + 2 < len) v |= (uint32_t)data[i + 2];
    out.push_back(kAlpha[(v >> 18) & 63]);
    out.push_back(kAlpha[(v >> 12) & 63]);
    out.push_back(i + 1 < len ? kAlpha[(v >> 6) & 63] : '=');
    out.push_back(i + 2 < len ? kAlpha[v & 63] : '=');
  }
  return out;
}
static std::string AxEncodeImageDataBase64(CGImageRef image, const std::string &format,
                                           double quality) {
  std::string result;
  if (image == nullptr) return result;
  const size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  if (w == 0 || h == 0) return result;  // [S] 0x2b06c/0x2b070
  double scale = 1920.0 / (double)(w > h ? w : h);
  if (scale > 1.0) scale = 1.0;
  const size_t sw = (size_t)std::max(1.0, std::floor(scale * (double)w));
  const size_t sh = (size_t)std::max(1.0, std::floor(scale * (double)h));
  CGImageRef enc = nullptr;
  if (sw == w && sh == h) {
    enc = CGImageRetain(image);  // [S] 0x2b148 一致尺寸直用
  } else {
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctx = cs != nullptr
        ? CGBitmapContextCreate(nullptr, sw, sh, 8, sw * 4, cs,
                                kCGImageAlphaPremultipliedLast | kCGImageByteOrder32Big)
        : nullptr;
    if (cs != nullptr) CGColorSpaceRelease(cs);
    if (ctx != nullptr) {
      CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
      CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)sw, (CGFloat)sh), image);
      enc = CGBitmapContextCreateImage(ctx);
      CGContextRelease(ctx);
    }
  }
  if (enc == nullptr) return result;
  const bool lossy = format == "jpeg" || format == "jpg";  // [S] 0x2b194/0x2b1e4
  CFMutableDataRef data = CFDataCreateMutable(kCFAllocatorDefault, 0);
  if (data != nullptr) {
    CGImageDestinationRef dest = CGImageDestinationCreateWithData(
        data, lossy ? CFSTR("public.jpeg") : CFSTR("public.png"), 1, nullptr);
    if (dest != nullptr) {
      CFDictionaryRef props = nullptr;
      if (lossy) {
        const void *k[1] = {kCGImageDestinationLossyCompressionQuality};
        const void *v[1] = {CFNumberCreate(kCFAllocatorDefault, kCFNumberDoubleType, &quality)};
        if (v[0] != nullptr) {
          props = CFDictionaryCreate(kCFAllocatorDefault, k, v, 1,
                                     &kCFTypeDictionaryKeyCallBacks,
                                     &kCFTypeDictionaryValueCallBacks);
          CFRelease((CFTypeRef)v[0]);
        }
      }
      CGImageDestinationAddImage(dest, enc, props);
      if (props != nullptr) CFRelease(props);
      if (CGImageDestinationFinalize(dest)) {
        const CFIndex len = CFDataGetLength(data);
        if (len >= 0 && len <= (CFIndex)0xc00 << 12) {  // [S] 12MiB 上限
          const UInt8 *p = CFDataGetBytePtr(data);
          result = AxBase64Encode(p, (size_t)len);
        }
      }
      CFRelease(dest);
    }
    CFRelease(data);
  }
  CGImageRelease(enc);
  return result;
}
Napi::Value Mac_applicationIconPngAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "applicationIconPngAsync(pid) expects a pid").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  auto d = Napi::Promise::Deferred::New(env);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] ApplicationIconWorker::Execute@0x29f80-0x2a118：pid→NSRunningApplication→
  // bundleURL.path（nil→null）→[NSWorkspace sharedWorkspace] iconForFile:path→
  // CGImageForProposedRect(32x32)→RGBA8888 32x32（bpr=128，0x4001）+插值 High(3)→
  // CGBitmapContextCreateImage→EncodeImageData(img,"png",1.0)。
  // [E] misc-review 2026-11-20 官方探针（返回面勘误：旧 Buffer 为形态错误）：
  // Finder(721)→string len 2508（"iVBOR…"=32x32 PNG 的 base64）；Dock(716)→2384；
  // pid 705（无 bundle）→null；0/999999→null。base64 尾段即 EncodeImageData 出口。
  NSRunningApplication *app =
      pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
  NSString *bundlePath = app.bundleURL.path;
  if (bundlePath == nil) {
    d.Resolve(env.Null());
    return d.Promise();
  }
  NSImage *icon = [[NSWorkspace sharedWorkspace] iconForFile:bundlePath];
  if (icon == nil) {
    d.Resolve(env.Null());
    return d.Promise();
  }
  CGRect proposed = CGRectMake(0, 0, 32, 32);
  CGImageRef cg = [icon CGImageForProposedRect:&proposed context:nil hints:nil];
  if (cg == nullptr) {
    d.Resolve(env.Null());
    return d.Promise();
  }
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef ctx = cs != nullptr ? CGBitmapContextCreate(nullptr, 32, 32, 8, 128, cs,
                                                           kCGImageAlphaPremultipliedLast |
                                                               kCGImageByteOrder32Big)
                                   : nullptr;
  CGImageRef scaled = nullptr;
  if (ctx != nullptr) {
    CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
    CGContextDrawImage(ctx, CGRectMake(0, 0, 32, 32), cg);
    scaled = CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
  }
  if (cs != nullptr) CGColorSpaceRelease(cs);
  const std::string b64 = scaled != nullptr ? AxEncodeImageDataBase64(scaled, "png", 1.0)
                                            : std::string();
  if (scaled != nullptr) CGImageRelease(scaled);
  if (b64.empty()) {
    d.Resolve(env.Null());
    return d.Promise();
  }
  d.Resolve(Napi::String::New(env, b64));
  return d.Promise();
}''')

# --------------------------------------------------------------------------
# P4 AxErrName 字面量族对齐官方表（strings 0xa9e35 邻域逐字）。
# --------------------------------------------------------------------------
patch("axerr_param",
      '    case kAXErrorParameterizedAttributeUnsupported: return "parameterized_attribute_unsupported";',
      '''    // [S] misc-review 批：官方表（strings 0xa9e35 邻域）逐字为 parameterized_unsupported
    case kAXErrorParameterizedAttributeUnsupported: return "parameterized_unsupported";''')
patch("axerr_precision",
      '    case kAXErrorNotEnoughPrecision: return "not_enough_precision";',
      '''    // [S] misc-review 批：官方表逐字为 precision
    case kAXErrorNotEnoughPrecision: return "precision";''')
patch("axerr_notif",
      '    case kAXErrorNotificationAlreadyRegistered: return "notification_registered";\n'
      '    case kAXErrorNotificationNotRegistered: return "notification_not_registered";\n',
      '''    // [S] misc-review 批：官方表无 notification_registered/notification_not_registered
    // 两用例（0xa9e35 邻域 13 名+failure），两错误码走 default "failure"。
''')

# --------------------------------------------------------------------------
# P5 LIVE_NATIVE 16 测试钩子 + env helper（插入 IMPL 尾部，ghost 自检三件套之后）。
# --------------------------------------------------------------------------
patch("live_native_hooks",
      '  r.Set("sanitize", sanitize);\n  return r;\n}\n\'\'\'',
      """  r.Set("sanitize", sanitize);
  return r;
}

// —— 5j env 门 + LIVE_NATIVE 测试钩子面（misc-review 批 2026-11-20）——
// [S] Init@0x41cc 与 RegisterPip@0x8e274 读 ZCODE_CUA_LIVE_NATIVE；
// GhostCursorOverlayEnabled@0x5d324 读 ZCODE_CUA_CURSOR_OVERLAY；
// RebuildScreenWindows@0x6e438 读 ZCODE_CUA_GHOST_CAPTURE（该面无 JS 可观测差，
// 登记不实现，见 batches/misc-review.md）；PipLog 读 ZCODE_CUA_PIP_DEBUG
// （pip-frame-stream 批已接）。
// [E] 官方探针（misc-review.md）：LIVE_NATIVE 值=="1"（精确；true/on/0/""/2 均 136
// 基面）→ 导出 136→152（+16 PiP 钩子）；CURSOR_OVERLAY ∈ {"1","true","on"} 忽略大小写
// （yes/2/X1/x/" 1"→false）→ ghostState().enabled 预置 true（ghostInit 前即真）。
static bool AxEnvFlag(const char *name) {
  const char *v = getenv(name);
  if (v == nullptr) return false;
  const char *kTruthies[] = {"1", "true", "on"};
  for (const char *t : kTruthies) {
    const char *a = v, *b = t;
    while (*a != '\\0' && *b != '\\0') {
      char ca = *a, cb = *b;
      if (ca >= 'A' && ca <= 'Z') ca = (char)(ca - 'A' + 'a');
      if (cb >= 'A' && cb <= 'Z') cb = (char)(cb - 'A' + 'a');
      if (ca != cb) break;
      a++; b++;
    }
    if (*a == '\\0' && *b == '\\0') return true;
  }
  return false;
}
// 【整合修订 2026-11-20】原 AxEnvIs1（"1"-精确 env 检查）删除：LIVE_NATIVE 门
// 统一走批次 pip-test-hooks 的 PipLiveNativeTestHooksEnabled()（0x8e280 cmp '1' +
// 0x8e290 len==1 官方逐字证据，语义同 "1"-精确）——单一门避免双重注册与未用
// 静态函数告警。CURSOR_OVERLAY 门保留 AxEnvFlag（{"1","true","on"} 忽略大小写）。
Napi::Value Mac_pipEvaluateDoubleClickActivation(const Napi::CallbackInfo &info) {
  // [E] 形态（官方探针）：()→false；argc>0 时 arg0/1/2 须 number、arg3 须 boolean
  // （('zz',2)→TypeError "A number was expected"；(1,true)/(1,2,true)→同；
  // (1,2,3,4)→"A boolean was expected"）；过验→false（headless 无面板）。
  // [I] 第 5 参及以后未探（校验截断在 arg3，与探针形态一致）。
  if (info.Length() == 0) return Napi::Boolean::New(info.Env(), false);
  for (size_t i = 0; i < info.Length() && i < 4; i++) {
    const bool needNum = i < 3;
    if (needNum ? !IsArgNumber(info, i) : !IsArgBool(info, i)) {
      Napi::TypeError::New(info.Env(), needNum ? "A number was expected"
                                               : "A boolean was expected")
          .ThrowAsJavaScriptException();
      return info.Env().Undefined();
    }
  }
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_pipGetLiveLegacyCaptureDiagnostics(const Napi::CallbackInfo &info) {
  // [E] 恒 {active:false,attempts:0,completions:0}（无参/垃圾/数字同形）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("active", Napi::Boolean::New(info.Env(), false));
  o.Set("attempts", Napi::Number::New(info.Env(), 0));
  o.Set("completions", Napi::Number::New(info.Env(), 0));
  return o;
}
Napi::Value Mac_pipGetStackTargets(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Array::New(info.Env(), 0);  // [E] 恒 []
}
Napi::Value Mac_pipGetWindowBounds(const Napi::CallbackInfo &info) {
  (void)info;
  return info.Env().Null();  // [E] 恒 null（任意参）
}
Napi::Value Mac_pipMoveInteractionTestPanelToPoint(const Napi::CallbackInfo &info) {
  // [E] argc<2 或 arg0/1 非数字→TypeError "… requires x,y"；(1,2)/(1,2,'x')→false。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipMoveInteractionTestPanelToPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_pipSampleInteractionOwnershipAtPoint(const Napi::CallbackInfo &info) {
  // [E] 同上形态（文案逐字）。
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !IsArgNumber(info, 1)) {
    Napi::TypeError::New(info.Env(), "pipSampleInteractionOwnershipAtPoint requires x,y")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  return Napi::Boolean::New(info.Env(), false);
}
Napi::Value Mac_pipSetLiveLegacyCaptureDelay(const Napi::CallbackInfo &info) {
  return Napi::Boolean::New(info.Env(), IsArgNumber(info, 0));  // [E] 数字→true 余 false（无抛）
}
// 【整合修订 2026-11-20】以下 7 个 simulate/panel 钩子桩删除（Mac_pipSimulate
// ForeignContinuationPassThrough/PersistentCaptureFailures/SyntheticAdmissionTimeout
// Fencing/SyntheticReservationInterleaving/TimeoutDrainRecovery/UserInputDisable
// ReleaseRace + Mac_pipStartInteractionTestPanel）：批次 pip-test-hooks 已按官方
// 0x7d0e4/0x7d3e4/0x7d8c4/0x7dbac/0x7de94/0x7e4e4/0x816e4/0x816e8 反汇编以真实现
// （fixture 面：ready 门→CGEventCreateMouseEvent 只建不发→handleInteractionEventType
// 内部分发）落地同名 Mac_*——headless 探针下 ready 门即 false，与本处「恒 false」
// 可观测等价；保留桩会构成重复定义。
Napi::Value Mac_pipVerifyInitialHitSurface(const Napi::CallbackInfo &info) {
  // [E] 恒 {panel_hit_testable:false,windowserver_frontmost:false}（任意参）。
  // [S] windowserver_frontmost 字面量 0xae64c（本函数消费，winserver 前台判定路径）。
  (void)info;
  Napi::Object o = Napi::Object::New(info.Env());
  o.Set("panel_hit_testable", Napi::Boolean::New(info.Env(), false));
  o.Set("windowserver_frontmost", Napi::Boolean::New(info.Env(), false));
  return o;
}
// 【整合修订】原 Mac_projectFrameContentForTest 恒 null 桩删除：批次
// pip-test-hooks 已按 0x15c0c + TestProjectionRect 0x43f1c + Compute
// FrameContentProjection 0x40cf0（官方行为矩阵 15 用例）落地真实现——垃圾参→
// Null 与本桩可观测等价；保留会构成重复定义。
'''""")

# --------------------------------------------------------------------------
# P5b InitAll：CURSOR_OVERLAY 预置 + LIVE_NATIVE 条件注册（python 生成段）。
# 【整合修订 2026-11-20】原锚以「NAMES 循环后紧跟 return 行」的基线形态为准，
# 但合入序要求先落批次 pip-test-hooks——其 P8 已在 NAMES 循环与 return 行之间
# 插入 PIP_TEST_HOOKS 门块，原锚 0 命中。修订为两段：
#   ① init_all_env：锚取现形态前 4 行（namespace 行→NAMES 循环行），插入
#      LIVE_NAMES（仅其余 8 个 A-M/诊断域钩子——8 个 simulate/panel/projection
#      已由 pip-test-hooks 真实现落地并在其门内注册）+ CURSOR_OVERLAY 预置；
#   ② init_all_live_extra8：在 pip-test-hooks 的 PipLiveNativeTestHooksEnabled()
#      门内（同一"1"-精确语义，0x8e280/0x8e290 官方逐字）追加 LIVE_NAMES 注册，
#      合计 16 钩子（[E] 官方 LIVE_NATIVE=1 导出面 152=136+16）。
# --------------------------------------------------------------------------
patch("init_all_env",
      'parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")\n'
      'for n in NAMES:\n'
      '    parts.append(f\'  exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));\')',
      '''# —— misc-review 批：LIVE_NATIVE 门（[E] 官方 LIVE_NATIVE=1 导出面 152=136+16；
# 其中 8 个 simulate/panel/projection 钩子已由批次 pip-test-hooks 以真实现落地并
# 在其 PipLiveNativeTestHooksEnabled() 门内注册——见下；LIVE_NAMES 仅列其余
# 8 个 A-M/诊断域钩子，实现在本批 P5a 桩）——
LIVE_NAMES = [
 "pipEvaluateDoubleClickActivation", "pipGetLiveLegacyCaptureDiagnostics",
 "pipGetStackTargets", "pipGetWindowBounds", "pipMoveInteractionTestPanelToPoint",
 "pipSampleInteractionOwnershipAtPoint", "pipSetLiveLegacyCaptureDelay",
 "pipVerifyInitialHitSurface",
]
parts.append("Napi::Object InitAll(Napi::Env env, Napi::Object exports) {")
parts.append('  // [S][E] misc-review 批：ZCODE_CUA_CURSOR_OVERLAY ∈ {"1","true","on"}（忽略大小写）')
parts.append('  // 预置 ghost enabled（GhostCursorOverlayEnabled@0x5d324 读点；官方探针')
parts.append('  // ghostInit 前 ghostState().enabled 即真）。')
parts.append('  g_ghostEnabled = AxEnvFlag("ZCODE_CUA_CURSOR_OVERLAY");')
for n in NAMES:
    parts.append(f'  exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')''')
patch("init_all_live_extra8",
      "for _h in PIP_TEST_HOOKS:\n"
      '    parts.append(f\'    exports.Set("{_h}", Napi::Function::New(env, Mac_{_h}, "{_h}"));\')\n'
      'parts.append("  }")',
      """for _h in PIP_TEST_HOOKS:
    parts.append(f'    exports.Set("{_h}", Napi::Function::New(env, Mac_{_h}, "{_h}"));')
# —— misc-review 批：同一门内追加其余 8 个 A-M/诊断域钩子（c_ident→P5a 桩实现；
# [E] 官方 LIVE_NATIVE=1 导出 136→152=136+8+8）——
for n in LIVE_NAMES:
    parts.append(f'    exports.Set("{n}", Napi::Function::New(env, {c_ident(n)}, "{n}"));')
parts.append("  }")""")

with open(GEN, "w", encoding="utf-8") as f:
    f.write(src)
print(f"misc-review: {len(applied)} 补丁落地 → {GEN}")
for name in applied:
    print("  -", name)
