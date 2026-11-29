#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""pasteboard 提供式粘贴域补丁（批次：pasteboard_provided，2026-11-20）。

把 generate-mac-rebuilt.py 中 pasteboard 四函数的同步 TypeError 桩/急写实现替换为
官方 0.6.5/3.17.2 的「NSPasteboardItemDataProvider 懒提供 + token 会话注册表 +
ProvidedPasteReadWorker(Napi::AsyncWorker) + finish 恢复原剪贴板」完整实现。

单修改点：域函数段整体替换（锚=旧桩块全文，出现次数必须恰为 1）。
证据分级见 batches/pasteboard_provided.md：[S]=strings 逐字 / [E]=双 addon 探针实测 /
[I]=按证据族推断。

用法（整合工程师串行执行）：python3 batches/pasteboard_provided.py
assert 失败 → 打印锚名并以非零码退出。
"""
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.join(HERE, "..", "generate-mac-rebuilt.py")

# ---------------------------------------------------------------- 旧桩块（锚）
OLD_BLOCK = r'''// —— [E] 实测修正的 async/宽容族 ——
static int32_t g_pasteToken = 0;
Napi::Value Mac_pasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (!IsArgString(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pasteboardBeginProvidedPaste(text, format) expects two strings")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [I] 生产=数据提供者注册；此处写入通用粘贴板以保真实投递语义
  NSString *text = [NSString stringWithUTF8String:info[0].As<Napi::String>().Utf8Value().c_str()];
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  [pb clearContents];
  [pb setString:text forType:NSPasteboardTypeString];
  Napi::Object o = Napi::Object::New(env);  // [E] {ok:true,error:null,token:1…}
  o.Set("ok", Napi::Boolean::New(env, true));
  o.Set("error", env.Null());
  o.Set("token", Napi::Number::New(env, ++g_pasteToken));
  return o;
}
Napi::Value Mac_pasteboardFinishProvidedPaste(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 对照）：无有效 token 同步 TypeError（合法 token 的完成流
  // 属 pasteboard 协议批次，当前探针等价恒校验失败）。
  Napi::TypeError::New(info.Env(), "pasteboardFinishProvidedPaste(token) expects a token")
      .ThrowAsJavaScriptException();
  return info.Env().Undefined();
}
Napi::Value Mac_pasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo &info) {
  // [E] 官方形态同上：同步 TypeError。
  Napi::TypeError::New(info.Env(), "pasteboardMarkProvidedPasteDispatched(token) expects a token")
      .ThrowAsJavaScriptException();
  return info.Env().Undefined();
}
Napi::Value Mac_pasteboardAwaitProvidedRead(const Napi::CallbackInfo &info) {
  // [E] 官方形态（2026-11-20 对照）：同步 TypeError（合法 token 的等待流属协议批次）。
  Napi::TypeError::New(info.Env(), "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs) expects a token")
      .ThrowAsJavaScriptException();
  return info.Env().Undefined();
}'''

# ---------------------------------------------------------------- 新实现块
NEW_BLOCK = r'''// —— 5h pasteboard 提供式粘贴（批次 pasteboard_provided，2026-11-20 实现化：替换
// 同步 TypeError 桩）。官方结构 [S] 符号（ax_native.node strings/symbol 表）：
//   ZCodeCuaPasteDataProvider(:NSObject<NSPasteboardItemDataProvider>，token 属性
//   TQ=uint64、ivar _token、实例方法 pasteboard:item:provideDataForType: 与
//   pasteboardFinishedWithDataProvider:)、ProvidedPasteSession 会话体（注册表
//   unordered_map<uint64_t,shared_ptr<ProvidedPasteSession>>，LookupProvidedPaste(uint64_t)）、
//   ProvidedPasteReadWorker(:Napi::AsyncWorker，Execute/OnOK/OnError)、
//   RestorePasteboardItems(NSPasteboard*,NSArray<NSDictionary<NSString*,NSData*>*>*)。
// 行为形态 [E] 2026-11-20 官方 node 直调探针（垃圾参 TypeError 逐字、合法 token 全流程、
// finish 后剪贴板恢复 begin 前快照——sentinel 实测）。
struct ProvidedPasteSession;  // 完整定义在下方重开的匿名 namespace 内
NSData *ProvidedPasteServeData(uint64_t token, NSString *type);
}  // —— pasteboard 域临时闭合匿名 namespace：ObjC 类与新增头文件须全局作用域，下方重开 ——
#include <atomic>
#include <memory>
#include <thread>
#include <dispatch/dispatch.h>
#include <pthread.h>
#import <AppKit/NSPasteboard.h>
#import <AppKit/NSPasteboardItem.h>

@interface ZCodeCuaPasteDataProvider : NSObject <NSPasteboardItemDataProvider>
@property (assign) uint64_t token;  // [S] 官方属性编码 TQ,N,V_token（uint64）+ _token ivar
@end
@implementation ZCodeCuaPasteDataProvider
// [S] 官方实例方法符号逐字：
// -[ZCodeCuaPasteDataProvider pasteboard:item:provideDataForType:]
- (void)pasteboard:(NSPasteboard *)pasteboard item:(NSPasteboardItem *)item
    provideDataForType:(NSPasteboardType)type {
  (void)pasteboard;
  NSData *d = ProvidedPasteServeData(self.token, (NSString *)type);
  if (d != nil) [item setData:d forType:type];
}
// [S] -[ZCodeCuaPasteDataProvider pasteboardFinishedWithDataProvider:]；
// 会话生命周期归 token 注册表管理，此处仅吞通知 [I]
- (void)pasteboardFinishedWithDataProvider:(NSPasteboard *)pasteboard { (void)pasteboard; }
@end

namespace {  // —— 重开匿名 namespace（与本文件上方无名命名空间合并）——

// 会话体：懒提供载荷 + 原剪贴板物化快照 + 读计数/派发标记。注册表只在 JS 线程读写
// （worker_threads 每隔离独立 addon 实例，无跨线程写）[I]。
struct ProvidedPasteSession {
  NSString *text = nil;              // 懒提供载荷；html 模式 string 类型亦回原文 [E]（不剥离）
  NSArray<NSString *> *types = nil;  // [E] text→[String]；html→[String,HTML]（item.types 转储顺序）
  NSArray<NSDictionary<NSString *, NSData *> *> *savedItems = nil;  // begin 前剪贴板物化快照
  ZCodeCuaPasteDataProvider *provider = nil;
  NSInteger changeCountBaseline = 0;             // 写入后 changeCount（超时分支对照 [I]）
  std::chrono::steady_clock::time_point beginAt{};
  std::atomic<uint32_t> readsTotal{0};           // provideDataForType 累计计数
  uint32_t readsBeforeDispatch = 0;              // markDispatched 时刻 readsTotal 快照 [E]
  std::atomic<bool> dispatched{false};
  std::atomic<bool> awaitedOnce{false};          // 已成功等待过的会话再 await → changed [E]
  ~ProvidedPasteSession() {  // 本文件 MRC（binding.gyp 未开 ARC）：注册表/会话持有 +1（CFRetain）
    if (text) CFRelease((CFTypeRef)text);
    if (types) CFRelease((CFTypeRef)types);
    if (savedItems) CFRelease((CFTypeRef)savedItems);
    if (provider) CFRelease((CFTypeRef)provider);
  }
};
static std::unordered_map<uint64_t, std::shared_ptr<ProvidedPasteSession>> g_providedPastes;
static uint64_t g_pasteToken = 0;  // [E] token 从 1 递增（官方进程首调 token:1，uint64 [S]）
static std::shared_ptr<ProvidedPasteSession> LookupProvidedPaste(uint64_t token) {
  // [S] 官方同名义符号 __ZN12_GLOBAL__N_119LookupProvidedPasteEy
  auto it = g_providedPastes.find(token);
  return it == g_providedPastes.end() ? nullptr : it->second;
}
NSData *ProvidedPasteServeData(uint64_t token, NSString *type) {
  // 主线程回调（剪贴板服务拉取懒数据）：计读并按请求类型回原文。
  // [E] html 模式 string 类型实测回原文（"<b>bold</b> &amp; plain" 原样返回）；
  // [I] markdown UTI 分支同原文（官方字符串 net.daringfireball.markdown 在列，但
  // item.types 转储从未出现该类型——按防御分支处理）。
  (void)type;
  auto s = LookupProvidedPaste(token);
  if (s == nullptr) return nil;
  s->readsTotal.fetch_add(1, std::memory_order_relaxed);
  return [s->text dataUsingEncoding:NSUTF8StringEncoding];
}
template <typename F> static void RunOnMainThreadSync(F &&f) {
  // [S] 官方 BeginProvidedPaste/finish 的 block_invoke 均经 RunOnMainThreadSync 走主队列；
  // 本函数只在 JS 线程调用（bare node 主线程即 JS 线程 → 内联执行，官方 begin 同样可用 [E]）。
  if (pthread_main_np()) { f(); return; }
  dispatch_sync(dispatch_get_main_queue(), ^{ f(); });
}
static bool ProbeMainPumped(double waitMs) {
  // 主队列可泵性探测（限时等待，只测可达性、不承担剪贴板读取）。pumped 宿主（Electron
  // 主进程等）→ true；bare node 主线程不泵主队列 → 恒 false。[E] 官方 bare node 探针：
  // await(400,100) 在 ~406ms settle 为 pasteboard_read_timed_out——worker 的超时判定不依赖
  // 主线程；而 pumped 宿主里读晚于 timeoutMs 到达仍成功（P1：deadline 800ms、读 1132ms、
  // holdMs 1332=读+grace）→ 官方在可观测（pumped）环境挂起墙钟超时。[I] 按两族证据推断。
  if (pthread_main_np()) return true;
  auto flag = std::make_shared<bool>(false);
  std::shared_ptr<bool> keeper = flag;  // block 捕 shared_ptr 副本：晚到执行亦安全
  dispatch_async(dispatch_get_main_queue(), ^{ *keeper = true; });
  const auto deadline = std::chrono::steady_clock::now() +
                        std::chrono::microseconds((int64_t)(waitMs * 1000.0));
  while (std::chrono::steady_clock::now() < deadline) {
    if (*flag) return true;
    std::this_thread::sleep_for(std::chrono::milliseconds(2));
  }
  return *flag;
}
static void RestorePasteboardItems(NSPasteboard *pb,
                                   NSArray<NSDictionary<NSString *, NSData *> *> *items) {
  // [S] 官方同名义符号 RestorePasteboardItems；
  // [E] finish 后实测剪贴板恢复 begin 前内容（ORIG-SENTINEL 复现验证）
  if (items == nil || items.count == 0) { [pb clearContents]; return; }
  NSMutableArray *objs = [NSMutableArray arrayWithCapacity:items.count];
  for (NSDictionary<NSString *, NSData *> *d in items) {
    NSPasteboardItem *it = [[[NSPasteboardItem alloc] init] autorelease];
    for (NSString *t in d) [it setData:d[t] forType:(NSPasteboardType)t];
    [objs addObject:it];
  }
  [pb clearContents];
  [pb writeObjects:objs];
}
// [S] 官方 __ZN12_GLOBAL__N_123ProvidedPasteReadWorker（Napi::AsyncWorker 子类：
// Execute/OnOK/OnError/Resolve block_invoke 证明主队列等待语义）
class ProvidedPasteReadWorker : public Napi::AsyncWorker {
 public:
  ProvidedPasteReadWorker(Napi::Env env, std::shared_ptr<ProvidedPasteSession> session)
      : Napi::AsyncWorker(env), deferred_(Napi::Promise::Deferred::New(env)),
        session_(std::move(session)) {}
  Napi::Promise Promise() const { return deferred_.Promise(); }
  double timeoutMs_ = 5000;  // [I] 缺省值（官方默认未证，探针均显式传参）
  double graceMs_ = 250;     // [I] 同上
  void Execute() override {
    readsBase_ = session_->readsTotal.load();
    if (session_->awaitedOnce.exchange(true)) {
      // [E] 已等待会话的复等待（2026-11-20 官方双 await 实测）：
      // {ok:false,reads:0,readsBeforeDispatch:N,holdMs:0,error:"pasteboard_changed_during_paste"}
      readsBeforeDispatch_ = session_->readsBeforeDispatch;
      error_ = "pasteboard_changed_during_paste";
      return;
    }
    bool readSeen = false;
    bool mainPumped = false;  // 一旦探测到主队列可泵即挂起墙钟超时（见 ProbeMainPumped）
    std::chrono::steady_clock::time_point lastRead{};
    uint32_t lastCount = readsBase_;
    const auto start = std::chrono::steady_clock::now();
    for (;;) {
      if (!mainPumped && ProbeMainPumped(25)) mainPumped = true;
      // changeCount 直读（NSPasteboard 线程安全）——worker 不经主队列即可观测，
      // bare node 也能在 timeoutMs 内 settle（官方 406ms 形态 [E]）
      const NSInteger cc = [NSPasteboard generalPasteboard].changeCount;
      const auto now = std::chrono::steady_clock::now();
      const double el = std::chrono::duration<double, std::milli>(now - start).count();
      const uint32_t r = session_->readsTotal.load();
      if (r > lastCount) { lastCount = r; lastRead = now; readSeen = true; }
      if (readSeen &&
          el >= std::chrono::duration<double, std::milli>(lastRead - start).count() + graceMs_) {
        // [E] 读到达且 grace 内无新读 →
        // {ok:true,reads:Δ,readsBeforeDispatch:D,holdMs:H,error:null}（键序即官方 JSON 序；
        // holdMs≈读到达+grace——官方 P1/P2/P3/P5 实测一致）
        ok_ = true;
        reads_ = lastCount - readsBase_;
        readsBeforeDispatch_ = session_->readsBeforeDispatch;
        holdMs_ = el;
        return;
      }
      if (!readSeen && !mainPumped && el >= timeoutMs_) {
        // [E] bare node（主队列不可泵）超时：~timeoutMs 即 settle（官方 406ms，不加 grace）；
        // 错误选择 [I]：changeCount 已偏离基线优先报 changed，否则 read_timed_out
        readsBeforeDispatch_ = session_->readsBeforeDispatch;
        error_ = (cc != session_->changeCountBaseline) ? "pasteboard_changed_during_paste"
                                                       : "pasteboard_read_timed_out";
        return;
      }
      std::this_thread::sleep_for(std::chrono::milliseconds(15));
    }
  }
  void OnOK() override { deferred_.Resolve(BuildResult(Env())); }
  void OnError(const Napi::Error &e) override { deferred_.Reject(e.Value()); }

 private:
  Napi::Object BuildResult(Napi::Env env) const {
    // [E] 键序=官方 JSON 序即插入序：ok, reads, readsBeforeDispatch, holdMs, error
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, ok_));
    o.Set("reads", Napi::Number::New(env, (double)reads_));
    o.Set("readsBeforeDispatch", Napi::Number::New(env, (double)readsBeforeDispatch_));
    o.Set("holdMs", Napi::Number::New(env, holdMs_));
    o.Set("error", ok_ ? env.Null() : Napi::String::New(env, error_));
    return o;
  }
  Napi::Promise::Deferred deferred_;
  std::shared_ptr<ProvidedPasteSession> session_;
  bool ok_ = false;
  uint32_t reads_ = 0, readsBeforeDispatch_ = 0, readsBase_ = 0;
  double holdMs_ = 0;
  std::string error_;
};
Napi::Value Mac_pasteboardBeginProvidedPaste(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] TypeError 文案逐字；[E] 缺参/单参/任一非串均抛同一条（含 null）
  if (!IsArgString(info, 0) || !IsArgString(info, 1)) {
    Napi::TypeError::New(env, "pasteboardBeginProvidedPaste(text, format) expects two strings")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const std::string text = info[0].As<Napi::String>().Utf8Value();
  const std::string fmt = info[1].As<Napi::String>().Utf8Value();
  // [E] 失败形态 {ok:false,error:…,token:0}（键序 ok,error,token）
  Napi::Object o = Napi::Object::New(env);
  o.Set("ok", Napi::Boolean::New(env, false));
  o.Set("error", env.Null());
  o.Set("token", Napi::Number::New(env, 0));
  NSArray<NSString *> *types = nil;
  if (fmt == "text") {
    types = @[NSPasteboardTypeString];  // [E] 官方 item.types 转储=[utf8-plain-text] 单类型
  } else if (fmt == "html") {
    // [E] 官方 item.types 转储顺序=[utf8-plain-text, public.html]
    types = @[NSPasteboardTypeString, NSPasteboardTypeHTML];
  } else {
    // [S] unsupported_format；[E] "markdown"/"xxx" 同形态；失败不触碰剪贴板
    // （begin(xxx) 后旧懒项仍在，pbpaste 仍会向原 provider 拉数据）
    o.Set("error", Napi::String::New(env, "unsupported_format"));
    return o;
  }
  auto session = std::make_shared<ProvidedPasteSession>();
  session->beginAt = std::chrono::steady_clock::now();
  const uint64_t token = ++g_pasteToken;
  bool written = false;
  RunOnMainThreadSync([&] {
    NSPasteboard *pb = [NSPasteboard generalPasteboard];
    // [E] finish 恢复原内容：先物化保存现 items（[S] savedItems 形状
    // NSArray<NSDictionary<NSString*,NSData*>*>——RestorePasteboardItems 签名）
    NSMutableArray<NSDictionary<NSString *, NSData *> *> *saved = [NSMutableArray array];
    for (NSPasteboardItem *it in pb.pasteboardItems) {
      NSMutableDictionary<NSString *, NSData *> *d = [NSMutableDictionary dictionary];
      for (NSString *t in it.types) {
        NSData *x = [it dataForType:(NSPasteboardType)t];
        if (x != nil) d[t] = x;
      }
      [saved addObject:d];
    }
    session->savedItems = saved;
    CFRetain((CFTypeRef)saved);
    session->types = types;
    CFRetain((CFTypeRef)types);
    // [S] objc_msgSend 选择器：setDataProvider:forTypes: / writeObjects（官方逐字）
    [pb clearContents];
    NSPasteboardItem *item = [[[NSPasteboardItem alloc] init] autorelease];
    ZCodeCuaPasteDataProvider *prov = [[ZCodeCuaPasteDataProvider alloc] init];
    prov.token = token;
    [item setDataProvider:prov forTypes:types];  // item 保留 provider；本会话持自己的 +1
    session->provider = prov;
    written = [pb writeObjects:@[item]];
    session->changeCountBaseline = pb.changeCount;
  });
  if (!written) {
    // [S] pasteboard_write_failed（写失败路径，未实测触发）
    o.Set("error", Napi::String::New(env, "pasteboard_write_failed"));
    return o;
  }
  session->text = [NSString stringWithUTF8String:text.c_str()];
  CFRetain((CFTypeRef)session->text);
  g_providedPastes[token] = session;
  o.Set("ok", Napi::Boolean::New(env, true));
  o.Set("token", Napi::Number::New(env, (double)token));
  return o;  // [E] {ok:true,error:null,token:N}（键序不变）
}
Napi::Value Mac_pasteboardFinishProvidedPaste(const Napi::CallbackInfo &info) {
  // [S] TypeError 文案逐字；[E] 非数字抛；任意数字恒 true——finish(999)/finish(0)/
  // finish(-1)/finish(1.7) 全 true（官方探针）；有效会话额外恢复原剪贴板并注销 token
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(info.Env(), "pasteboardFinishProvidedPaste(token) expects a token")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  auto session = LookupProvidedPaste(token);
  if (session != nullptr) {
    NSArray<NSDictionary<NSString *, NSData *> *> *saved = session->savedItems;
    RunOnMainThreadSync([&] {
      RestorePasteboardItems([NSPasteboard generalPasteboard], saved);  // [E] 恢复 begin 前内容
    });
    g_providedPastes.erase(token);  // 之后同 token 的 await/mark → unknown_paste_token/false [E]
  }
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_pasteboardMarkProvidedPasteDispatched(const Napi::CallbackInfo &info) {
  // [S] TypeError 文案逐字；[E] 非数字抛；有效 token→true（幂等，重复 mark 仍 true）；
  // 未知/已 finish 的数字 token→false（不抛）
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(info.Env(), "pasteboardMarkProvidedPasteDispatched(token) expects a token")
        .ThrowAsJavaScriptException();
    return info.Env().Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  auto session = LookupProvidedPaste(token);
  if (session == nullptr) return Napi::Boolean::New(info.Env(), false);
  // [E] readsBeforeDispatch=mark 时刻累计读数（mark 先于读 → 0；读后 mark → 读数）
  session->readsBeforeDispatch = session->readsTotal.load();
  session->dispatched.store(true);
  return Napi::Boolean::New(info.Env(), true);
}
Napi::Value Mac_pasteboardAwaitProvidedRead(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  // [S] TypeError 文案逐字；[E] 非数字 token 抛（含字符串）；数字 token 一律返回
  // Promise（resolve 不 reject——含错误态）
  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "pasteboardAwaitProvidedRead(token, timeoutMs, graceMs) expects a token")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  const uint64_t token = (uint64_t)info[0].As<Napi::Number>().Int64Value();
  double timeoutMs = 5000, graceMs = 250;  // [I] 缺省（官方默认未证，探针均显式传参）
  if (info.Length() > 1 && info[1].IsNumber()) timeoutMs = info[1].As<Napi::Number>().DoubleValue();
  if (info.Length() > 2 && info[2].IsNumber()) graceMs = info[2].As<Napi::Number>().DoubleValue();
  Napi::Promise::Deferred deferred = Napi::Promise::Deferred::New(env);
  auto session = LookupProvidedPaste(token);
  if (session == nullptr) {
    // [E] 立即 resolve（不经 worker、无需主队列——bare node 无泵亦即时返回）：
    // {ok:false,reads:0,readsBeforeDispatch:0,holdMs:0,error:"unknown_paste_token"}
    Napi::Object o = Napi::Object::New(env);
    o.Set("ok", Napi::Boolean::New(env, false));
    o.Set("reads", Napi::Number::New(env, 0));
    o.Set("readsBeforeDispatch", Napi::Number::New(env, 0));
    o.Set("holdMs", Napi::Number::New(env, 0));
    o.Set("error", Napi::String::New(env, "unknown_paste_token"));
    deferred.Resolve(o);
    return deferred.Promise();
  }
  // [S] ProvidedPasteReadWorker(Napi::AsyncWorker) 驱动等待；[E] bare node 主线程不泵
  // 主队列时与官方同样不 settle（官方 realflow 探针同环境挂起复现）
  auto *worker = new ProvidedPasteReadWorker(env, std::move(session));
  worker->timeoutMs_ = timeoutMs;
  worker->graceMs_ = graceMs;
  worker->Queue();
  return worker->Promise();
}'''


def main() -> int:
    with io.open(GEN, encoding="utf-8") as f:
        src = f.read()
    anchors = [
        ("pasteboard 域旧桩块（4 函数 + g_pasteToken）", OLD_BLOCK, NEW_BLOCK),
    ]
    out = src
    for name, old, new in anchors:
        n = out.count(old)
        if n != 1:
            print(f"[pasteboard_provided] 锚失败：{name} 出现 {n} 次（应为 1）", file=sys.stderr)
            return 1
        out = out.replace(old, new)
        print(f"[pasteboard_provided] 已替换：{name}")
    with io.open(GEN, "w", encoding="utf-8", newline="") as f:
        f.write(out)
    print("[pasteboard_provided] 生成器已更新（1 个修改点）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
