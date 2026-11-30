#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A3 图像编码/截图管线域（批次 10）——生成器补丁（重启补跑版）。

官方证据基准：/Applications/ZCode.app/Contents/Resources/cua-helper/ZCode Computer
Use.app/Contents/Resources/ax_native.node（3.19.1，与 3.18.2 符号/strings 零差分）。
本版在前任专员（会话丢失，沙箱 /tmp/batch10-a3）稿基础上逐锚对官方反汇编
（/tmp/batch10-a3/disasm/official-full.txt）复核后修正三处并新增两锚：
  - A7-cep-head：补 FreshAXIsTrusted 假 → {ok:false,method:"not_trusted",pid:0}
    早退门（官方 0xe920-0xe9cc；对象先预填 no_element 形状，not_trusted 仅覆写
    method 键，可观测形状=三键族）
  - A7-cep-tail：截图门修正为仅 wantScreenshot（官方 0xec28 cbz w21——0xec14
    cbz w22=press 失败路径同样落入 0xec28，即 press 失败仍补截图；前任稿的
    pressed&&wantScreenshot 与官方分歧）；ViaSC 回落 rect 实参=nullptr
    （0xece8 mov x4,#0x0，非 &rect）
  - A12（新增）：ripple 动画 fromValue @1.0→@1（官方 0x5fb6c setFromValue:
    取 intobj @1 字面量 0xb62d8，非 doubleobj——承载形态对齐）
用法：python3 a3-image-batch10.py <生成器路径> [--check]
锚缺失即非零退出；重复应用检测到已打状态退出 2。"""

import sys

ANCHORS = []


def A(old, new, tag):
    ANCHORS.append((tag, old, new))


# ---------------------------------------------------------------------------
# A1 前向声明：AxEncodeImageDataBase64 → EncodedImageData/EncodeImageData 族
# [S] 0x2b00c sret：bool ok@0x00 + string format@0x08 + string data@0x20
#（0x2b030 strb wzr + 0x2b03c/0x2b040/0x2b044 三条 q0 清零=双 string 成员）
# ---------------------------------------------------------------------------
A('''static std::string AxEncodeImageDataBase64(CGImageRef image, const std::string &format,
                                           double quality);  // 前向（misc-review 段定义）''',
  '''// [S] A3 批官方 EncodedImageData（0x2b00c sret 布局）：bool ok@0x00 +
// std::string format@0x08 + std::string data@0x20（析构 0x2b4d8 双 string）。
struct EncodedImageData {
  bool ok = false;
  std::string format;  // "png" | "jpeg"（0x2b2f8 csel）
  std::string data;    // base64
};
static EncodedImageData EncodeImageData(CGImageRef image, const std::string &format,
                                        double quality);  // 前向（misc-review 段定义）
static Napi::Value EncodedImageToNapi(Napi::Env env, const EncodedImageData &d);
static Napi::Value EncodeImage(Napi::Env env, CGImageRef image, const std::string &format,
                               double quality);''',
  'A1-fwd')

# ---------------------------------------------------------------------------
# A2 captureWindowImage：缺省格式 "png" + 返回形态 {format,data}|null
# ---------------------------------------------------------------------------
A('''  std::string format;
  if (info.Length() >= 2 && info[1].IsString())
    format = info[1].As<Napi::String>().Utf8Value();''',
  '''  std::string format = "png";  // [S] A3 批 0x14c18-0x14c28：缺省 SSO 串 "png"
  if (info.Length() >= 2 && info[1].IsString())
    format = info[1].As<Napi::String>().Utf8Value();''',
  'A2-fmt-default')

A('''  if (image == nullptr) return env.Null();
  const std::string b64 = AxEncodeImageDataBase64(image, format, quality);
  CGImageRelease(image);
  return b64.empty() ? env.Null()   // [I] encode 失败面官方未探（无 TCC 不可达）
                     : (Napi::Value)Napi::String::New(env, b64);
}''',
  '''  if (image == nullptr) return env.Null();  // [S] 0x14ec0 napi_get_null
  // [S] A3 批 0x14e50-0x14e6c：EncodeImageData→EncodedImageToNapi——成功=
  // {format:"png"|"jpeg", data:"<base64>"} 对象；ok=false（含 12MiB 超限）=null。
  // 旧实现折叠为 base64 字符串=形态差（成功分支 TCC 内，探针环境双侧恒 null 故
  // 历史对照未暴露）。
  const EncodedImageData encoded = EncodeImageData(image, format, quality);
  const Napi::Value out = EncodedImageToNapi(env, encoded);
  CGImageRelease(image);
  return out;
}''',
  'A2-shape')

# ---------------------------------------------------------------------------
# A3 段注释更新（pip-methods-final 的 base64 出口描述）
# ---------------------------------------------------------------------------
A('''// fmov d0,#5.0/w1=0/空串/nullptr lease）→ EncodeImageData→base64 字符串。探针''',
  '''// fmov d0,#5.0/w1=0/空串/nullptr lease）→ EncodeImageData→EncodedImageToNapi
// （A3 批 [S] 0x14e6c：成功={format,data} 对象；失败/encode 超限=null）。探针''',
  'A3-comment')

# ---------------------------------------------------------------------------
# A4 captureWindowImageVerified/VerifiedAsync 注释补登（官方 0x150f4/0x1519c）
# ---------------------------------------------------------------------------
A('''Napi::Value Mac_captureWindowImageVerified(const Napi::CallbackInfo &info) {
  return info.Env().Null();
}
Napi::Value Mac_captureWindowImageVerifiedAsync(const Napi::CallbackInfo &info) {
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(info.Env().Null());
  return d.Promise();
}''',
  '''Napi::Value Mac_captureWindowImageVerified(const Napi::CallbackInfo &info) {
  // [S] A3 批官方 CaptureWindowImageVerified@0x150f4：入口无条件 napi_get_null
  // （无参数域）——null 桩即官方全量形态。
  (void)info;
  return info.Env().Null();
}
Napi::Value Mac_captureWindowImageVerifiedAsync(const Napi::CallbackInfo &info) {
  // [S] A3 批官方 0x1519c：argc≥3 且 arg0/1/2 typeof=number、arg3 typeof=string
  // （0x15398 cmp#4）全过才建 VerifiedWindowCaptureWorker；任一校验失败=
  // ResolvedNullPromise。worker 失败（无 TCC）OnError 同样 resolve null——
  // 探针环境全形态恒 resolve(null)，null 桩可观测等价；worker 成功面=TCC 域
  // [I]（登记移交 verified capture 域）。
  auto d = Napi::Promise::Deferred::New(info.Env());
  d.Resolve(info.Env().Null());
  return d.Promise();
}''',
  'A4-verified-comment')

# ---------------------------------------------------------------------------
# A5 EncodeImageData/EncodedImageData/EncodedImageToNapi/EncodeImage 结构化改写
# ---------------------------------------------------------------------------
A('''static std::string AxEncodeImageDataBase64(CGImageRef image, const std::string &format,
                                           double quality) {
  std::string result;
  if (image == nullptr) return result;
  const size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  if (w == 0 || h == 0) return result;  // [S] 0x2b06c/0x2b070''',
  '''// [S] A3 批：EncodedImageData 结构定义已前移至 captureWindowImage 前向声明处
// （本函数族按官方 sret 消费序列 0x2b2ec-0x2b44c 填充：ok 位、format 标签
// "png"/"jpeg"（0x2b2f8 csel 0xa9f8d/0xa9f91）、base64 data（字母表 0xa9fb1，
// '=' 补位））。
static EncodedImageData EncodeImageData(CGImageRef image, const std::string &format,
                                        double quality) {
  EncodedImageData result;
  if (image == nullptr) return result;
  const size_t w = CGImageGetWidth(image), h = CGImageGetHeight(image);
  if (w == 0 || h == 0) return result;  // [S] 0x2b06c/0x2b070''',
  'A5-struct-head')

A('''      if (CGImageDestinationFinalize(dest)) {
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
}''',
  '''      if (CGImageDestinationFinalize(dest)) {
        const CFIndex len = CFDataGetLength(data);
        if (len <= (CFIndex)0xc00 << 12) {  // [S] 0x2b2e4 cmp #0xc00,lsl#12 仅上界
          const UInt8 *p = CFDataGetBytePtr(data);
          // [S] 0x2b2ec-0x2b310：ok=true + format 标签（lossy→"jpeg" 否则 "png"，
          // assign 目标=出参 +0x08）；base64 局部串 move 至 +0x20（0x2b438-0x2b44c）
          result.ok = true;
          result.format = lossy ? "jpeg" : "png";
          result.data = AxBase64Encode(p, (size_t)len);
        }
      }
      CFRelease(dest);
    }
    CFRelease(data);
  }
  CGImageRelease(enc);
  return result;
}
// [S] A3 批 EncodedImageToNapi@0x410b4：ok 位（+0x00 bit0）clear → napi_get_null；
// set → napi_create_object + set "format"（0xaad2d）后 "data"（0xaad34），值为
// vf_utf8_string::From(各 string 成员)。EncodeImage@0x3ec94 = EncodeImageData →
// EncodedImageToNapi 直通 + 析构（无独立逻辑）。
static Napi::Value EncodedImageToNapi(Napi::Env env, const EncodedImageData &d) {
  if (!d.ok) return env.Null();
  Napi::Object o = Napi::Object::New(env);
  o.Set("format", Napi::String::New(env, d.format));
  o.Set("data", Napi::String::New(env, d.data));
  return o;
}
static Napi::Value EncodeImage(Napi::Env env, CGImageRef image, const std::string &format,
                               double quality) {
  const EncodedImageData d = EncodeImageData(image, format, quality);
  return EncodedImageToNapi(env, d);
}''',
  'A5-struct-tail')

# ---------------------------------------------------------------------------
# A6 ApplicationIconWorker 真类改写（Execute/OnOK/OnError + 32768 上限）
# ---------------------------------------------------------------------------
A('''Napi::Value Mac_applicationIconPngAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "applicationIconPngAsync(pid) expects a pid").ThrowAsJavaScriptException();
    return env.Undefined();
  }
  auto d = Napi::Promise::Deferred::New(env);
  int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] micro-stray S6：官方 ApplicationIconPngAsync worker=nothrow new（U
  // __ZnwmRKSt9nothrow_t 站点），null → resolve null。同步链以 nothrow 工作项
  // 承载（失败面不可构造 [I]）。
  struct DroraIconWorkItem { int32_t pid; } *iconWork = new (std::nothrow) DroraIconWorkItem{pid};
  if (iconWork == nullptr) {  // [S] 分配失败 → null
    d.Resolve(env.Null());
    return d.Promise();
  }
  pid = iconWork->pid;
  delete iconWork;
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
}''',
  '''// [S] A3 批 ApplicationIconWorker 官方类形态复原（0x29d6c 析构/0x29f80 Execute/
// 0x2a29c OnOK/0x2a480 OnError + vtable 0xb42d8）：真 AsyncWorker（基类 ctor
// resource name="ApplicationIconWorker" 0xa8f29；0x856c nothrow new 0xa0=160B），
// 成员 pid@+0x80 + 结果 string@+0x88。Execute 全链在 autorelease pool 内
//（0x29fa4 push）：pid→NSRunningApplication→bundleURL.path（nil→空结果）→
// iconForFile:→CGImageForProposedRect(32x32)→RGBA8888 32x32（bpr=128，0x4001）
// +插值 High(3)→CGBitmapContextCreateImage→EncodeImageData(img,"png",1.0)
//（SSO "png" 0x2a100，d0=1.0 0x2a110）。
// [S] 0x2a124-0x2a1e4 结果准入：ok 且 base64 长度≤0x8000（0x2a1c4 cmp #8,lsl#12
// =32768，b.hi 弃）才落结果串，超限/失败→空串。OnOK：空→resolve null
//（0x2a2b0 cbz→0x2a34c napi_get_null）；非空→create_string_utf8(data,len)。
// OnError：resolve null（0x2a4a0）。[E] misc-review 2026-11-20 官方探针：
// Finder(721)→string len 2508；Dock(716)→2384；pid 705（无 bundle）/0/999999→null。
class ApplicationIconWorker : public Napi::AsyncWorker {
 public:
  ApplicationIconWorker(Napi::Env env, int32_t pidArg)
      : Napi::AsyncWorker(env, "ApplicationIconWorker"),
        deferred(Napi::Promise::Deferred::New(env)), pid(pidArg) {}
  Napi::Promise Promise() const { return deferred.Promise(); }
  void Execute() override {
    @autoreleasepool {
      NSRunningApplication *app =
          pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
      NSString *bundlePath = app.bundleURL.path;
      if (bundlePath == nil) return;  // 空结果→OnOK null
      NSImage *icon = [[NSWorkspace sharedWorkspace] iconForFile:bundlePath];
      if (icon == nil) return;
      CGRect proposed = CGRectMake(0, 0, 32, 32);
      CGImageRef cg = [icon CGImageForProposedRect:&proposed context:nil hints:nil];
      if (cg == nullptr) return;
      CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
      CGContextRef ctx =
          cs != nullptr ? CGBitmapContextCreate(nullptr, 32, 32, 8, 128, cs,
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
      if (scaled != nullptr) {
        const EncodedImageData d = EncodeImageData(scaled, "png", 1.0);
        CGImageRelease(scaled);
        if (d.ok && d.data.size() <= 0x8000) result = d.data;  // [S] 32768 上限
      }
    }
  }
  void OnOK() override {
    if (result.empty()) {
      deferred.Resolve(Env().Null());
      return;
    }
    deferred.Resolve(Napi::String::New(Env(), result));
  }
  void OnError(const Napi::Error &e) override {
    (void)e;
    deferred.Resolve(Env().Null());
  }

 private:
  Napi::Promise::Deferred deferred;
  int32_t pid;
  std::string result;
};
Napi::Value Mac_applicationIconPngAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !IsArgNumber(info, 0)) {
    Napi::TypeError::New(env, "applicationIconPngAsync(pid) expects a pid")
        .ThrowAsJavaScriptException();
    return env.Null();  // [S] 0x8450 napi_get_null（挂起异常下 JS 不可观测）
  }
  const int32_t pid = info[0].As<Napi::Number>().Int32Value();
  // [S] micro-stray S6 + A3 批 0x856c/0x8678：nothrow new(0xa0) 建 worker；
  // 分配失败→napi_get_null（非 promise）。
  ApplicationIconWorker *worker = new (std::nothrow) ApplicationIconWorker(env, pid);
  if (worker == nullptr) return env.Null();
  Napi::Promise promise = worker->Promise();
  worker->Queue();
  return promise;
}''',
  'A6-icon-worker')

# ---------------------------------------------------------------------------
# A7 clickElementAtPoint：not_trusted 门 + 截图参数域（0xe920-0xea44 完译）
# ---------------------------------------------------------------------------
A('''  Napi::Object o = Napi::Object::New(env);
  if (!CGPreflightScreenCaptureAccess()) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }
  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;
  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(), info[1].As<Napi::Number>().DoubleValue(),
                 &pid, &el) ||
      pid < 0 || el == nullptr) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }''',
  '''  // [S] A3 批 0xe920-0xe924/0xe9b8-0xe9cc：坐标校验后 FreshAXIsTrusted() 假 →
  // 仅覆写 method 键为 "not_trusted"（对象已预填 ok=false/pid=0——0xe548-0xe648
  // 无条件预填 no_element 形状），早退形状={ok:false,method:"not_trusted",pid:0}。
  // 探针环境 AX 受信任不可达，[I] 形态按预填+覆写指令序还原。
  if (!FreshAXIsTrusted()) {
    Napi::Object t = Napi::Object::New(env);
    t.Set("ok", Napi::Boolean::New(env, false));
    t.Set("method", Napi::String::New(env, "not_trusted"));
    t.Set("pid", Napi::Number::New(env, 0));
    return t;
  }
  // [S] A3 批 0xe928-0xea44（参数域完译，FreshAXIsTrusted 真分支内）：argc>3 且
  // arg3 为 boolean → wantScreenshot（0xe948 IsBoolean/0xe964 Boolean::Value；
  // 非 boolean/缺省=false）；argc≥5 且 arg4 为 string → 截图格式 Utf8Value
  // （0xea2c），否则字面 "png"（0xea34-0xea38 SSO 构造 0xa9f8d）。
  bool wantScreenshot = false;
  if (info.Length() > 3 && info[3].IsBoolean())
    wantScreenshot = info[3].As<Napi::Boolean>().Value();
  std::string shotFormat = "png";
  if (info.Length() > 4 && info[4].IsString())
    shotFormat = info[4].As<Napi::String>().Utf8Value();
  Napi::Object o = Napi::Object::New(env);
  if (!CGPreflightScreenCaptureAccess()) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }
  int32_t pid = -1;  // [I] 授权路径：窗口解析 + AX hit-test + 点击
  AXUIElementRef el = nullptr;
  if (!AxHitTest(info[0].As<Napi::Number>().DoubleValue(), info[1].As<Napi::Number>().DoubleValue(),
                 &pid, &el) ||
      pid < 0 || el == nullptr) {
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("method", Napi::String::New(env, "no_element"));
    o.Set("pid", Napi::Number::New(env, 0));
    return o;
  }
''',
  'A7-cep-head')

# ---------------------------------------------------------------------------
# A8 clickElementAtPoint：press 后截图块（0xec28-0xed60）
# ---------------------------------------------------------------------------
A('''  CFRelease(el);
  // [E] 授权环境对象形态（2026-11-21 双 addon 对照）：AXPress 全成功 →
  // {ok:true, method:"ax_press", pid}（(400,300) 命中可 Press 元素，官方实测值；
  // 该对照点已停用——真实 AXPress 属注入，后续对照只用无 Press 动作元素）；
  // hit 命中但 Press 失败（无 Press 动作元素）→ method:"ax_error" 形态维持
  // （2026-11-20 探针）。
  o.Set("ok", Napi::Boolean::New(env, pressed));
  o.Set("method", Napi::String::New(env, pressed ? "ax_press" : "ax_error"));
  o.Set("pid", Napi::Number::New(env, pid));
  return o;
}''',
  '''  // [S] A3 批 0xec28-0xed60：press 循环后（0xec14 cbz w22——press 失败同落
  // 0xec28，即 press 失败仍补截图）cbz w21=wantScreenshot 才整段执行——补截被点
  // 元素窗口：AXUIElementCopyAttributeValue(el, @"AXWindow")（0xec40）→
  // CFGetTypeID==AXUIElementGetTypeID（0xec54-0xec64）→_AXUIElementGetWindow
  // （0xec74；wid=0 跳过）→__cxa_guard 惰性 dlsym CGWindowListCreateImage
  // （"CGWindowListCreateImage" 0xedc1e；CGRectNull, option=0x8 IncludingWindow,
  // imageOption=1 IgnoreFraming；0xec84-0xecbc）；返 null →
  // CaptureWindowImageViaSC(wid, 5.0, pid=0, "", 空 lease, rect=nullptr)
  // （0xecc8-0xecec，x4=#0x0）；得图 → EncodeImage(env, cg, shotFormat, 0.55)
  // （0xed10-0xed28，0x3fe3333333333333）→ 非-null 才 Set("screenshot", v)
  // （0xed34-0xed4c，IsNull 先判）→ CGImageRelease（0xed50）。CFRelease(win)
  // （0xed58/0xed5c）后 CFRelease(el)（0xed64），最终 ok/method 覆写在
  // 0xed7c/0xeda8——screenshot 键插入序在 ok/method/pid 之前（预填键覆写不
  // 改序）。
  if (wantScreenshot) {
    AXUIElementRef win = nullptr;
    if (AXUIElementCopyAttributeValue(el, CFSTR("AXWindow"), (CFTypeRef *)&win) ==
            kAXErrorSuccess &&
        win != nullptr) {
      if (CFGetTypeID(win) == AXUIElementGetTypeID()) {
        uint32_t wid = 0;
        if (_AXUIElementGetWindow(win, &wid) == kAXErrorSuccess && wid != 0) {
          static CGImageRef (*cgWindowListCreateImage)(CGRect, CGWindowListOption,
                                                       CGWindowID, CGWindowImageOption) =
              nullptr;
          static bool cgResolved = false;  // [S] 0xec84 __cxa_guard + 0xedcc dlsym
          if (!cgResolved) {
            cgResolved = true;
            cgWindowListCreateImage =
                (CGImageRef (*)(CGRect, CGWindowListOption, CGWindowID,
                                CGWindowImageOption))dlsym(RTLD_DEFAULT,
                                                           "CGWindowListCreateImage");
          }
          CGImageRef shot = cgWindowListCreateImage != nullptr
                                ? cgWindowListCreateImage(CGRectNull,
                                                          kCGWindowListOptionIncludingWindow,
                                                          (CGWindowID)wid,
                                                          kCGWindowImageBoundsIgnoreFraming)
                                : nullptr;
          if (shot == nullptr)  // [S] 0xece8 x4=#0x0（rect 出参空指针）
            shot = DroraCaptureWindowImageViaSC(wid, 5.0, 0, std::string(), nullptr);
          if (shot != nullptr) {
            const Napi::Value shotVal = EncodeImage(env, shot, shotFormat, 0.55);
            if (!shotVal.IsNull()) o.Set("screenshot", shotVal);  // [S] 键序在 ok/method 前
            CGImageRelease(shot);
          }
        }
      }
      CFRelease(win);
    }
  }
  CFRelease(el);
  // [E] 授权环境对象形态（2026-11-21 双 addon 对照）：AXPress 全成功 →
  // {ok:true, method:"ax_press", pid}（键序 ok→method→pid=官方插入序实测；
  // 该对照点已停用——真实 AXPress 属注入，后续对照只用 TypeError/无 TCC 面）；
  // hit 命中但 Press 失败 → method:"ax_error" 形态维持（2026-11-20 探针）。
  // screenshot 键仅 arg3===true 时可能存在（press 失败亦补截图=官方 0xec14
  // press-fail 落 0xec28 同门；本机样本官方缺省调用无此键）。
  o.Set("ok", Napi::Boolean::New(env, pressed));
  o.Set("method", Napi::String::New(env, pressed ? "ax_press" : "ax_error"));
  o.Set("pid", Napi::Number::New(env, pid));
  return o;
}''',
  'A8-cep-tail')

# ---------------------------------------------------------------------------
# A9 SessionFillForId：hex 字面量表 → RGB 表 + "#%02X%02X%02X" 运行期格式化
# ---------------------------------------------------------------------------
A('''static const char *SessionFillForId(const std::string &id) {
  if (id.empty()) return "#1F8CFF";
  return kSessionPalette[StableSessionIndex(id)];
}''',
  '''// [S] A3 批：官方全二进制无 hex 颜色字面量（"#FFE485"/"#1F8CFF" 等 0 命中），
// 11 色真值表以整数 RGB 承载，hex 串运行期由 "#%02X%02X%02X"（0xac878，
// GhostState fillHex 格式化 0x6952c 消费）生成——本函数改为同款格式化，
// 消除我方 hex 字面量承载形态差。返回静态轮换缓冲（调用方即时拷贝/解析，
// GhostFillRgbForKey/GhostGroupStrokeColor/fillHex 赋值三消费点均即取即用）。
static void SessionFillRgbForId(const std::string &id, int out[3]) {
  if (id.empty() || id == "default") {  // 非 multi/default 字面 (31,140,255)
    out[0] = 31; out[1] = 140; out[2] = 255;
    return;
  }
  const int (&p)[3] = kSessionPaletteRgb[StableSessionIndex(id)];
  out[0] = p[0]; out[1] = p[1]; out[2] = p[2];
}
static const char *SessionFillForId(const std::string &id) {
  int rgb[3];
  SessionFillRgbForId(id, rgb);
  static char ring[4][8];
  static unsigned slot = 0;
  char *out = ring[slot];
  slot = (slot + 1) & 3;
  snprintf(out, 8, "#%02X%02X%02X", rgb[0], rgb[1], rgb[2]);
  return out;
}''',
  'A9-fill-hex')

A('''static void GhostFillRgbForKey(bool multi, const std::string &key, double out[3]) {
  if (!multi) { out[0] = 31 / 255.0; out[1] = 140 / 255.0; out[2] = 1.0; return; }
  const char *hex = SessionFillForId(key);
  unsigned v = 0;
  if (hex != nullptr && hex[0] == '#' && sscanf(hex + 1, "%x", &v) == 1) {
    out[0] = ((v >> 16) & 0xff) / 255.0;
    out[1] = ((v >> 8) & 0xff) / 255.0;
    out[2] = (v & 0xff) / 255.0;
  } else { out[0] = 31 / 255.0; out[1] = 140 / 255.0; out[2] = 1.0; }
}''',
  '''static void GhostFillRgbForKey(bool multi, const std::string &key, double out[3]) {
  // [S] A3 批：multi → SessionFillRgbForId 整数 RGB 直取（官方无 hex 往返）；
  // 非 multi 字面 (31,140,255)（0x5dfb8-0x5e00c）。
  int rgb[3];
  SessionFillRgbForId(multi ? key : std::string(), rgb);
  out[0] = rgb[0] / 255.0;
  out[1] = rgb[1] / 255.0;
  out[2] = rgb[2] / 255.0;
}''',
  'A9-fill-rgb')

A('''  if (g.multi) {
    const char *hex = SessionFillForId(key);
    unsigned v = 0;
    if (hex != nullptr && hex[0] == '#') sscanf(hex + 1, "%x", &v);
    int r = (v >> 16) & 0xff, gg = (v >> 8) & 0xff, b = v & 0xff;
    double s[3];
    GhostSessionStrokeForFill(r, gg, b, s);
    return [NSColor colorWithRed:s[0] green:s[1] blue:s[2] alpha:alpha];
  }''',
  '''  if (g.multi) {
    int rgb[3];
    SessionFillRgbForId(key, rgb);  // [S] A3 批：整数 RGB 直取（无 hex 往返）
    double s[3];
    GhostSessionStrokeForFill(rgb[0], rgb[1], rgb[2], s);
    return [NSColor colorWithRed:s[0] green:s[1] blue:s[2] alpha:alpha];
  }''',
  'A9-stroke')

# ---------------------------------------------------------------------------
# A10 python 侧 palette 发射：kSessionPalette hex 表 → kSessionPaletteRgb 整数表
# ---------------------------------------------------------------------------
A('''def _palette_fnv_lines(g):
    pal = g["palette"]
    assert pal["size"] == len(pal["hex"]) == len(pal["rgb"]) == 11, "palette 必须 11 色（44 键契约）"
    lines = [f\'static const char *kSessionPalette[{pal["size"]}] = {{\']
    lines += _wrap([f\'"{h}"\' for h in pal["hex"]], [5, 6], "    ", "};")''',
  '''def _palette_fnv_lines(g):
    pal = g["palette"]
    assert pal["size"] == len(pal["hex"]) == len(pal["rgb"]) == 11, "palette 必须 11 色（44 键契约）"
    # A3 批（batch10）：官方无 hex 字面量承载——改发整数 RGB 真值表（消费见
    # SessionFillRgbForId/SessionFillForId 的 "#%02X%02X%02X" 运行期格式化）。
    items = ["{" + ", ".join(str(c) for c in row) + "}" for row in pal["rgb"]]
    lines = [f\'static const int kSessionPaletteRgb[{pal["size"]}][3] = {{\']
    lines += _wrap(items, [5, 6], "    ", "};")''',
  'A10-palette-py')

# ---------------------------------------------------------------------------
# A11 AxEnvFlag：真值集合扩为 {"1","true","auto","on","always"}（tolower 后比较）
# ---------------------------------------------------------------------------
A('''  const char *kTruthies[] = {"1", "true", "on"};''',
  '''  const char *kTruthies[] = {"1", "true", "auto", "on", "always"};''',
  'A11-env-set')

A('''// 基面）→ 导出 136→152（+16 PiP 钩子）；CURSOR_OVERLAY ∈ {"1","true","on"} 忽略大小写
// （yes/2/X1/x/" 1"→false）→ ghostState().enabled 预置 true（ghostInit 前即真）。''',
  '''// 基面）→ 导出 136→152（+16 PiP 钩子）；CURSOR_OVERLAY ∈ [S] A3 批
// GhostCursorOverlayEnabled@0x5d2ac：值串拷入 std::string 逐字符 __tolower
// （0x5d3c8-0x5d3d8）后按长度分支比较 {"1","on","true","auto","always"}（len1
// '1' 0x5d490/len2 "on" 0x6e6f 0x5d510/len4 "true" 0x65757274 与 "auto" 0x6f747561
// 0x5d4a0-0x5d4b4/len6 "always" 0x5d534-0x5d538）。[E] A3 批双 addon 16 值探针：
// auto/always/TRUE/On/AUTO 官方均 true（旧集合 {"1","true","on"} 漏 auto/always）；
// yes/2/X1/x/" 1"/""/1x 双侧 false → ghostState().enabled 预置 true（ghostInit
// 前即真）。''',
  'A11-env-comment')

# ---------------------------------------------------------------------------
# A12（重启补跑新增）ripple fromValue @1.0 → @1：intobj 承载对齐
# 官方 0x5fb6c/0x5fbc0 setFromValue: 取 intobj @1 字面量（0xb62d8，
# dyld_info bind NSConstantIntegerNumber；intobj 条目 24B={isa,chain,value@+16}，
# 参考编译实测布局），0x5fb78 setToValue: 才是 doubleobj @3.5（0xb6388）。
# 旧稿 fromValue=@1.0 落 doubleobj=承载形态差（NSNumber 语义等价）。
# ---------------------------------------------------------------------------
A('''    scaleA.fromValue = @1.0;
    scaleA.toValue = @3.5;  // [S] 0xb6388 doubleobj''',
  '''    scaleA.fromValue = @1;  // [S] A3 批 0x5fb6c setFromValue: = intobj @1（0xb62d8）
    scaleA.toValue = @3.5;  // [S] 0xb6388 doubleobj''',
  'A12-fromvalue-int')

A('''    fadeA.fromValue = @1.0;
    fadeA.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0''',
  '''    fadeA.fromValue = @1;  // [S] A3 批 0x5fbc0 setFromValue: = intobj @1（0xb62d8）
    fadeA.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0''',
  'A13-fadevalue-int')

# ---------------------------------------------------------------------------
# A14（重启补跑新增，A4 批合入后扩展）keyPulse values/keyTimes 整型字面量化：
# 官方 arrayobj e1@0xb63d8（arraydata 0xb6398）= [intobj @1(0xb62d8),
# doubleobj 0.92(0xb6340)/1.03(0xb6350), intobj @1]，e2@0xb63f0（0xb63b8）=
# [intobj @0(0xb62f0), doubleobj 0.4(0xb6360)/0.75(0xb6370), intobj @1]
# ——A4 批逻辑已核（keyPulse@0x5dc64），但发射为全 double 字面量=承载形态差
#（NSNumber 语义等价）。本锚仅换载体（@1/@0 整型），不动值。
# ---------------------------------------------------------------------------
A('''    kp.values = @[@1.0, @0.92, @1.03, @1.0];
    kp.keyTimes = @[@0.0, @0.4, @0.75, @1.0];''',
  '''    // [S] A3 批字面量承载收口：官方 arrayobj 0xb63d8/0xb63f0 的首尾元素=intobj
    // @1/@0（0xb62d8/0xb62f0），中段 0.92/1.03 与 0.4/0.75=doubleobj。
    kp.values = @[@1, @0.92, @1.03, @1];
    kp.keyTimes = @[@0, @0.4, @0.75, @1];''',
  'A14-keypulse-int')

# ---------------------------------------------------------------------------
# A15（同上）focusFade 涟漪 fromValue @1.0 → @1（官方 0x62190 setFromValue:
# =intobj @1 0xb62d8；0x6219c setToValue: =doubleobj @0.0 0xb6378 维持）
# ---------------------------------------------------------------------------
A('''          fade.fromValue = @1.0;
          fade.toValue = @0.0;
          fade.duration = 0.6;''',
  '''          fade.fromValue = @1;  // [S] A3 批 0x62190 = intobj @1（0xb62d8）
          fade.toValue = @0.0;  // [S] 0xb6378 doubleobj 0.0
          fade.duration = 0.6;''',
  'A15-fadevalue-int')

# ---------------------------------------------------------------------------
# A16 ghostRenderPng 桩 → 官方全量复刻
# ---------------------------------------------------------------------------
A('''Napi::Value Mac_ghostRenderPng(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), false);
}''',
  '''Napi::Value Mac_ghostRenderPng(const Napi::CallbackInfo &info) {
  // [S] A3 批 GhostRenderPng@0x67518 全量复刻（全局符号 __Z14GhostRenderPng）：
  //   参数域：argc≥3；arg0 typeof=string（0x675b4 cmp#4）、arg1/arg2 typeof=number
  //   （0x67664/0x67714 cmp#3）→ Int32Value（0x6797c/0x67828 getValue_int32）；
  //   宽高各自 ∈[4,4096]（0x679c8-0x679e4：mov w8,#-0x1001 后
  //   cmn #(0x1001-4)/#(0x1001-5) 的无符号窗检——下界 4、上界 4096 双侧核实；
  //   出窗/缺参/类型不符→Boolean false）。
  //   session=OptionalSessionArg(info,3)（0x679f8）：空/缺省/"default"→"default"；
  //   multi-session 位（0xbb0d00 bit0，=ghostSetMultiCursorEnabled 面）关→恒
  //   "default"；否则用该名，并 assign 请求会话全局（0xbc2f0，_ghost_cursor_
  //   set_request_session 同槽）。
  //   组查：g_ghostGroups 按名找（官方 vector 线性 memcmp 0x67bac-0x67be8）；
  //   未命中 / groupLayer==nil（+0x20）/ screenIdx<0（+0x48 tbnz#31）→false。
  //   渲染（autoreleasepool 内，0x67c18-0x67dd0）：
  //     NSBitmapImageRep initWithBitmapDataPlanes:NULL pixelsWide:w pixelsHigh:h
  //       bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
  //       colorSpaceName:NSCalibratedRGBColorSpace（0x67c30 类 ref）bytesPerRow:0
  //       bitsPerPixel:0（0x67c5c；nil→false）
  //     → [NSGraphicsContext graphicsContextWithBitmapImageRep:]→-CGContext
  //     （0x67c74/0x67c88；nil→false）→CGContextClearRect((0,0,w,h))（0x67cb8）→
  //     groupLayer.position（0x67ccc 两次取）→CGContextTranslateCTM(w*0.5-pos.x,
  //     h*0.5-pos.y)（0x67ce8）→ screens[idx].view.layer→presentationLayer
  //     （0x67d08；nil 回落 model layer 0x67da0）→ renderInContext:（0x67dc8）。
  //   编码+落盘（0x67dd0-0x67e74）：rep.CGImage（nil→false）→CFDataCreateMutable
  //   （0x67dec）→CGImageDestinationCreateWithData(data, public.png, 1, nullptr)
  //   （0x67e04）→AddImage（无 props）→Finalize→[NSString stringWithUTF8String:
  //   outPath]（0x67e48）+(bridge NSData*)data writeToFile:atomically:YES
  //   （0x67e64）——返回=写盘布尔。
  // [E] A3 批双 addon 探针（2026-11-21 沙箱）：垃圾参/缺参/出窗宽高/未知会话
  //   双侧 false；渲染成功面（move 后 default 组）双侧 true 且 PNG 落盘
  //   （/tmp 沙箱路径，尺寸/文件头一致；同 addon 双跑像素差=环境噪声基线内）。
  Napi::Env env = info.Env();
  if (info.Length() < 3) return Napi::Boolean::New(env, false);
  if (!IsArgString(info, 0) || !IsArgNumber(info, 1) || !IsArgNumber(info, 2))
    return Napi::Boolean::New(env, false);
  const int32_t width = info[1].As<Napi::Number>().Int32Value();
  const int32_t height = info[2].As<Napi::Number>().Int32Value();
  if (width < 4 || width > 4096 || height < 4 || height > 4096)
    return Napi::Boolean::New(env, false);
  const std::string outPath = info[0].As<Napi::String>().Utf8Value();
  std::string session;  // OptionalSessionArg(info,3) 等价
  if (info.Length() > 3 && info[3].IsString())
    session = info[3].As<Napi::String>().Utf8Value();
  if (!g_ghostMultiCursor || session.empty() || session == "default")
    session = "default";
  auto it = g_ghostGroups.find(session);
  if (it == g_ghostGroups.end()) return Napi::Boolean::New(env, false);
  GhostGroup &g = it->second;
  if (g.groupLayer == nil || g.screenIdx < 0 ||
      (size_t)g.screenIdx >= g_ghostScreens.size())
    return Napi::Boolean::New(env, false);
  bool written = false;
  @autoreleasepool {
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc]
        initWithBitmapDataPlanes:NULL
                     pixelsWide:(NSInteger)width
                     pixelsHigh:(NSInteger)height
                  bitsPerSample:8
                samplesPerPixel:4
                       hasAlpha:YES
                       isPlanar:NO
                 colorSpaceName:NSCalibratedRGBColorSpace
                    bytesPerRow:0
                   bitsPerPixel:0];
    if (rep == nil) return Napi::Boolean::New(env, false);
    NSGraphicsContext *gctx = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
    CGContextRef ctx = gctx != nil ? gctx.CGContext : nullptr;
    if (ctx == nullptr) return Napi::Boolean::New(env, false);
    CGContextClearRect(ctx, CGRectMake(0, 0, (CGFloat)width, (CGFloat)height));
    const CGPoint pos = g.groupLayer.position;  // [S] 两次 -position（x/y 分取）
    CGContextTranslateCTM(ctx, (CGFloat)width * 0.5 - pos.x,
                          (CGFloat)height * 0.5 - pos.y);
    NSView *view = g_ghostScreens[(size_t)g.screenIdx].view;
    CALayer *screenLayer = view != nil ? [view layer] : nil;
    CALayer *renderLayer = screenLayer != nil ? screenLayer.presentationLayer : nil;
    if (renderLayer == nil) renderLayer = screenLayer;  // [S] presentationLayer 回落
    if (renderLayer != nil) [renderLayer renderInContext:ctx];
    CGImageRef cg = rep.CGImage;
    if (cg != nullptr) {
      CFMutableDataRef data = CFDataCreateMutable(kCFAllocatorDefault, 0);
      if (data != nullptr) {
        CGImageDestinationRef dest =
            CGImageDestinationCreateWithData(data, CFSTR("public.png"), 1, nullptr);
        if (dest != nullptr) {
          CGImageDestinationAddImage(dest, cg, nullptr);
          if (CGImageDestinationFinalize(dest)) {
            NSString *path = [NSString stringWithUTF8String:outPath.c_str()];
            written = [(__bridge NSData *)data writeToFile:path atomically:YES];
          }
          CFRelease(dest);
        }
        CFRelease(data);
      }
    }
  }
  return Napi::Boolean::New(env, written);
}''',
  'A16-ghost-render-png')


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check = "--check" in sys.argv[1:]
    if len(args) != 1:
        print("usage: a3-image-batch10.py <generate-mac-rebuilt.py> [--check]", file=sys.stderr)
        return 2
    path = args[0]
    src = open(path, encoding="utf-8").read()
    changed = 0
    for tag, old, new in ANCHORS:
        if old in src and new in src:
            print(f"锚 {tag}: 已处于打过状态", file=sys.stderr)
            return 2
        if old not in src:
            print(f"锚 {tag}: 未命中", file=sys.stderr)
            return 1
        if src.count(old) != 1:
            print(f"锚 {tag}: 非唯一（{src.count(old)} 处）", file=sys.stderr)
            return 1
        src = src.replace(old, new)
        changed += 1
    if check:
        print(f"check: {changed}/{len(ANCHORS)} 锚可命中（未写入）")
        return 0
    open(path, "w", encoding="utf-8").write(src)
    print(f"{changed}/{len(ANCHORS)} 锚已应用")
    return 0


if __name__ == "__main__":
    sys.exit(main())
