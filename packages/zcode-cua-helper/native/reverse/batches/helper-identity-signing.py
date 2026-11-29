#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Helper 身份签名族补丁（helper-identity-signing，2026-11-20 批次 5）。

域：helperMain/peerVerifier 身份门的 addon 侧对应面。取证来源
（官方 ax_native.node 1088928B，字节偏移均为文件偏移=vmaddr）：

  P1 getPeerCredentials：官方 0x5ca8——getsockopt(fd, 0, LOCAL_PEERTOKEN=6, 32B)
     → audit_token_to_euid/to_pid → {uid,pid,auditToken:Buffer32}（0xa9eb2/eb6/eba）。
     旧建 LOCAL_PEERCRED+LOCAL_PEERPID 无 auditToken 键（双 addon socketpair 实测差格）。
  P2 peerCodeSigningSummary：官方全局符号 0x27f8（lambda 0x2da0）——audit token
     Buffer→SecCodeCopySigningInformation(flags=2)→{teamIdentifier,identifier}；
     值缺失/非 CFString → 键置 null。旧建恒 null 桩。
  P3 VerifyCodeSignatureForPid：官方 0x6550 cmp #2 b.lt——pid<2 即 false
     （旧建 pid<=0，pid=1 实测差格：官方 false/旧建 true）。
  P4 verifyProcessCodeSignatureWithAuditToken：官方 0x682c 签名 (auditTokenBuffer,
     requirementString)（argv[0] napi_is_buffer 门+argv[1] string 门+32B 门+空串门→
     SecCodeCheckValidity(code,0,req)）。旧建 (pid,buffer) 形态与
     ax_native.d.ts:107-110 / helperMain.ts:883 契约不符。
  P5/P6 openApplicationInBackground(Async)：官方 0xf208/0x10010——
     [NSWorkspaceOpenConfiguration configuration]+setActivates:NO+
     setAllowsRunningApplicationSubstitution:YES+name→fullPathForApplication 回退+
     completion NSLog "[Computer Use][background-app-open] completion_error=%ld"
     （0xaada8）；Async 走 ThreadSafeFunction（async_resource_name 逐字
     "zcode-cua-background-application-open" 0xaae2a，max_queue=1）completion 后
     resolve Boolean(!(app&&err))；url 缺失同步 resolve false（ResolvedBoolPromise 0x41328）。
  P7 IsCuaHelperGhostOverlay：官方 0x8fd78（匿名 ns t 符号；官方二进制内无任何
     调用方——text 分支/数据指针引用全零取证，官方保留未接线）——SecCodeCopySelf→
     SecCodeCopyDesignatedRequirement→SecCodeCheckValidity(code,0x11,dr) 自省链+
     dev 证书 requirement 回退（cfstring 0xb61d8 逐字）+8 槽 TTL 5s 缓存
     （bss 0xbc5e8 起，deadline=now+0x12a05f200ns）+bundleId 大小写不敏感匹配+
     getpid() 本进程短路 false。

本脚本独立可执行：读生成器 → 逐点 assert 旧文本唯一 → 替换/插入 → 写回。
assert 失败非零退出并打印锚名。
"""
import sys
from pathlib import Path

GENERATOR = Path(__file__).resolve().parent.parent / "generate-mac-rebuilt.py"

PATCHES = [
    # ============================================================
    # P0 include 区：bsm/audit.h（audit_token 转换）+ unistd.h（getpid）
    # ============================================================
    (
        "P0-includes",
        """#include <sys/socket.h>
#include <sys/un.h>""",
        """#include <sys/socket.h>
#include <sys/un.h>
#include <bsm/libbsm.h>  // Helper 身份签名族：audit_token_to_euid/to_pid 唯一声明处（官方 0x5ea8/0x5ebc）
#include <unistd.h>  // Helper 身份签名族：getpid 本进程短路（官方 IsCuaHelperGhostOverlay 0x8fe28/0x8ffd4）""",
    ),
    # ============================================================
    # P1 getPeerCredentials：LOCAL_PEERCRED → LOCAL_PEERTOKEN 路线
    # ============================================================
    (
        "P1-getpeercredentials-peertoken",
        """Napi::Value Mac_getPeerCredentials(const Napi::CallbackInfo &info) {
  // [E] 无参/非 fd → null（5b 探针形态）。生产路径 (fd)：
  // LOCAL_PEERCRED → xucred（uid/pid）；audit_token 无公开 unix-socket 途径，
  // 省略 auditToken 键 → helperMain 走 ancestry 回退（官方同为回退可用）。
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) return env.Null();
  int fd = info[0].As<Napi::Number>().Int32Value();
  if (fd < 0) return env.Null();
  struct xucred xu;
  socklen_t len = sizeof(xu);
  memset(&xu, 0, sizeof(xu));
  if (getsockopt(fd, SOL_LOCAL, LOCAL_PEERCRED, &xu, &len) != 0 ||
      xu.cr_version != XUCRED_VERSION) {
    return env.Null();
  }
#ifndef LOCAL_PEERPID
#define LOCAL_PEERPID 0x004  // macOS 12+；旧 SDK 头未导出
#endif
  pid_t peerPid = -1;
  socklen_t plen = sizeof(peerPid);
  if (getsockopt(fd, 0 /* SOL_LOCAL */, LOCAL_PEERPID, &peerPid, &plen) != 0 || peerPid <= 0) {
    return env.Null();  // 取不到 pid → 整体 null（JS 侧 fail-closed）
  }
  Napi::Object o = Napi::Object::New(env);
  o.Set("uid", Napi::Number::New(env, (double)xu.cr_uid));
  o.Set("pid", Napi::Number::New(env, (double)peerPid));
  return o;
}""",
        """Napi::Value Mac_getPeerCredentials(const Napi::CallbackInfo &info) {
  // [S] 官方 0x5ca8 GetPeerCredentials：getsockopt(fd, 0/*SOL_LOCAL*/,
  // LOCAL_PEERTOKEN=6, &tok, &len=0x20)（0x5e70 mov w8,#0x20 / mov w2,#6）——
  // audit_token_t 32 字节整体取回；调用失败或 len≤0x1f → null（0x5e8c cbnz /
  // 0x5e94 cmp #0x1f b.ls）。audit_token_to_euid/audit_token_to_pid（0x5ea8/0x5ebc）
  // 派生 uid/pid；pid≤0 → null（0x5ec0 b.le）。键序 uid(0xa9eb2)/pid(0xa9eb6)/
  // auditToken(0xa9eba)=Buffer::Copy(&tok,0x20)（0x60ac）。
  // 旧实现 LOCAL_PEERCRED+LOCAL_PEERPID 无 auditToken 键——双 addon socketpair
  // 实测官方返回 32 字节 token（probe gpc.fd），peerVerifier 契约要求 auditToken
  // （ax_native.d.ts:65-69 / peerVerifier.ts:31），v1 差格闭合。
  // [E] 无参/非数字 → null（探针形态双侧一致保持；fd<0 由 getsockopt 失败兜）。
  Napi::Env env = info.Env();
  if (!IsArgNumber(info, 0)) return env.Null();
  int fd = info[0].As<Napi::Number>().Int32Value();
#ifndef LOCAL_PEERTOKEN
#define LOCAL_PEERTOKEN 0x006  // macOS 10.11.6+；旧 SDK 头未导出
#endif
  audit_token_t tok;
  socklen_t len = sizeof(tok);  // [S] 0x20
  memset(&tok, 0, sizeof(tok));
  if (getsockopt(fd, 0 /* SOL_LOCAL */, LOCAL_PEERTOKEN, &tok, &len) != 0 || len <= 0x1f)
    return env.Null();
  uid_t peerUid = audit_token_to_euid(tok);
  pid_t peerPid = audit_token_to_pid(tok);
  if (peerPid <= 0) return env.Null();  // [S] pid≤0 → 整体 null（JS 侧 fail-closed）
  Napi::Object o = Napi::Object::New(env);
  o.Set("uid", Napi::Number::New(env, (double)peerUid));
  o.Set("pid", Napi::Number::New(env, (double)peerPid));
  o.Set("auditToken",
        Napi::Buffer<uint8_t>::Copy(env, (const uint8_t *)&tok, sizeof(tok)));
  return o;
}""",
    ),
    # ============================================================
    # P2a peerCodeSigningSummary 桩移除（实现挪至全局作用域=官方 T 符号层级）
    # ============================================================
    (
        "P2a-peer-summary-stub-remove",
        """Napi::Value Mac_peerCodeSigningSummary(const Napi::CallbackInfo &info) {
  return info.Env().Null();
}
""",
        """// peerCodeSigningSummary 实现挪至 5f 段前全局作用域（官方为 T 链接符号
// PeerCodeSigningSummary 0x27f8，非匿名 ns t——GetPeerCredentials/Verify 族才是
// 匿名 ns t 符号；层级差异 2026-11-20 nm -p 取证）。注册绑定 c_ident 名不变。
""",
    ),
    # ============================================================
    # P2b peerCodeSigningSummary 全局实现（锚：匿名 namespace 5f 段闭合注释）
    # ============================================================
    (
        "P2b-peer-summary-global-impl",
        """}  // namespace —— 5f PiP 段放匿名 namespace 外（ObjC @interface/@implementation 不能出现在 namespace 内；
// static 函数/变量在全局作用域同样内部链接，语义不变；对 namespace 内辅助 PromiseBool/IsArg* 的
// 引用经无名 namespace 的隐式 using 直达）——""",
        """}  // namespace —— 5f PiP 段放匿名 namespace 外（ObjC @interface/@implementation 不能出现在 namespace 内；
// static 函数/变量在全局作用域同样内部链接，语义不变；对 namespace 内辅助 PromiseBool/IsArg* 的
// 引用经无名 namespace 的隐式 using 直达）——

// —— Helper 身份签名族：peer 代码签名摘要（官方全局符号 PeerCodeSigningSummary
// 0x27f8 + lambda 3$_0 0x2da0；peerVerifier describePeer 消费）——
// [S] 官方链：argc≥1 且 argv[0] 为 Buffer（napi_is_buffer 0x2848——普通 Uint8Array
// 非 Buffer → null，[E] pcs.u8_32 探针官方 null）→ TypedArrayOf<uint8_t>（ElementType
// 超 uint8 → null）→ byteLength<0x20 → null（0x2a44 cmp #0x1f b.ls——audit_token_t
// 32B 门）→ CFDataCreate(data,0x20) → CFDictionaryCreate{kSecGuestAttributeAudit} →
// SecCodeCopyGuestWithAttributes(nullptr,attrs,0,&code)（0x2ae8）→
// SecCodeCopySigningInformation(code, 0x2/*kSecCSSigningInformation*/, &info)
// （0x2b00 mov w1,#2）→ JS 对象两键：kSecCodeInfoTeamIdentifier→"teamIdentifier"
// （0xa974b）、kSecCodeInfoIdentifier→"identifier"（0xa975a）；单键值经
// CFStringGetCString(buf 0x200, kCFStringEncodingUTF8)——值缺失/非 CFString/转换失败
// → 该键仍设置但置 null（0x2e3c napi_get_null + napi_set_named_property 兜底）。
// [E] 双 addon socketpair 自省实测：官方 {teamIdentifier:"HX7739G8FX",
// identifier:"node"}（本机 node 开发者签名）；31 字节垃圾 Buffer → null（pcs.b31）；
// 32 字节垃圾 Buffer → null（guest code 解析失败，pcs.b32）。旧建恒 null 桩差格闭合。
Napi::Value Mac_peerCodeSigningSummary(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBuffer()) return env.Null();
  Napi::Buffer<uint8_t> buf = info[0].As<Napi::Buffer<uint8_t>>();
  if (buf.Length() < 0x20) return env.Null();
  audit_token_t tok;
  memcpy(&tok, buf.Data(), sizeof(tok));
  CFDataRef tokData = CFDataCreate(nullptr, (const UInt8 *)&tok, sizeof(tok));
  if (tokData == nullptr) return env.Null();
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(
      nullptr, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  if (attrs == nullptr) {
    CFRelease(tokData);
    return env.Null();
  }
  CFDictionaryAddValue(attrs, kSecGuestAttributeAudit, tokData);
  SecCodeRef code = nullptr;
  if (SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) != errSecSuccess ||
      code == nullptr) {
    CFRelease(attrs);
    CFRelease(tokData);
    return env.Null();
  }
  CFDictionaryRef sigInfo = nullptr;
  Napi::Value result = env.Null();
  if (SecCodeCopySigningInformation(code, kSecCSSigningInformation, &sigInfo) == errSecSuccess &&
      sigInfo != nullptr) {
    Napi::Object o = Napi::Object::New(env);
    const struct {
      CFStringRef key;
      const char *jsKey;
    } kEntries[2] = {
        {kSecCodeInfoTeamIdentifier, "teamIdentifier"},
        {kSecCodeInfoIdentifier, "identifier"},
    };
    for (const auto &e : kEntries) {
      CFTypeRef v = CFDictionaryGetValue(sigInfo, e.key);
      char cbuf[0x200];  // [S] 0x2e00 mov w2,#0x200
      if (v != nullptr && CFGetTypeID(v) == CFStringGetTypeID() &&
          CFStringGetCString((CFStringRef)v, cbuf, sizeof(cbuf), kCFStringEncodingUTF8))
        o.Set(e.jsKey, Napi::String::New(env, cbuf));
      else
        o.Set(e.jsKey, env.Null());  // [S] 0x2e3c：值不可得 → 键置 null（不跳过）
    }
    result = o;
    CFRelease(sigInfo);
  }
  CFRelease(code);
  CFRelease(attrs);
  CFRelease(tokData);
  return result;
}""",
    ),
    # ============================================================
    # P3 VerifyCodeSignatureForPid：pid 门对齐官方 pid<2
    # ============================================================
    (
        "P3-verify-pid-lt-2",
        """static bool VerifyCodeSignatureForPid(int32_t pid, const std::string &requirement) {
  // 生产件：SecRequirement 校验（launcher 身份门 helperMain/peerVerifier 消费）
  if (pid <= 0 || requirement.empty()) return false;""",
        """static bool VerifyCodeSignatureForPid(int32_t pid, const std::string &requirement) {
  // 生产件：SecRequirement 校验（launcher 身份门 helperMain/peerVerifier 消费）。
  // [S] 官方 0x6550 cmp w8,#0x2; b.lt——pid<2 即 false（pid=1 launchd 一并拒收）；
  // 旧建 pid<=0 门在 pid=1 走真校验（vps.1anchor 双 addon 实测官方 false/旧建 true
  // 差格，2026-11-20 /tmp/cua-helper-identity 探针）。requirement 空串同官方
  // （0x656c std::string 空 → false）。
  if (pid < 2 || requirement.empty()) return false;""",
    ),
    # ============================================================
    # P4 verifyProcessCodeSignatureWithAuditToken：对齐官方 (token, requirement)
    # ============================================================
    (
        "P4-vpa-token-requirement",
        """Napi::Value Mac_verifyProcessCodeSignatureWithAuditToken(const Napi::CallbackInfo &info) {
  // [E] 全部探针形态 → false；生产 (pid, auditTokenBuffer)
  if (info.Length() < 2 || !IsArgNumber(info, 0) || !info[1].IsBuffer())
    return Napi::Boolean::New(info.Env(), false);
  Napi::Buffer<uint8_t> buf = info[1].As<Napi::Buffer<uint8_t>>();
  if (buf.Length() < sizeof(audit_token_t)) return Napi::Boolean::New(info.Env(), false);
  audit_token_t tok;
  memcpy(&tok, buf.Data(), sizeof(tok));
  CFDataRef tokData = CFDataCreate(nullptr, (const UInt8 *)&tok, sizeof(tok));
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(nullptr, 1, nullptr, nullptr);
  CFDictionaryAddValue(attrs, kSecGuestAttributeAudit, tokData);
  SecCodeRef code = nullptr;
  bool ok = SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) == errSecSuccess;
  CFRelease(attrs);
  CFRelease(tokData);
  if (ok) ok = SecCodeCheckValidity(code, kSecCSDefaultFlags, nullptr) == errSecSuccess;
  if (code != nullptr) CFRelease(code);
  return Napi::Boolean::New(info.Env(), ok);
}""",
        """Napi::Value Mac_verifyProcessCodeSignatureWithAuditToken(const Napi::CallbackInfo &info) {
  // [S] 官方 0x682c：签名 (auditTokenBuffer, requirementString) 二参——非旧建
  // (pid, buffer)。门序：argc≥2（0x685c）→ argv[0] 必须 Buffer（napi_is_buffer
  // 0x687c，cmp #1 b.ne → false——旧形态 (number,buffer) 首参非 Buffer 恒 false，
  // [E] vpa.oldform 探针官方 false）→ argv[1] 必须 string（typeof==4 0x6978）→
  // TypedArrayOf<uint8_t> byteLength<0x20 → false（0x6b44 cmp #0x20 b.lo）→
  // requirement 空串 → false（0x6b50-0x6b60 std::string 空）→ CFDataCreate(data,0x20)
  // （0x6b78）→ {kSecGuestAttributeAudit} guest code → CFStringCreateWithCString(
  // requirement, UTF8) + SecRequirementCreateWithString(reqStr, 0, &req)（0x6c2c）→
  // SecCodeCheckValidity(code, 0, req)（0x6c48——flags=0，无 IsCuaHelperGhostOverlay
  // 自省路径的 0x11）。契约对齐 ax_native.d.ts:107-110 与 helperMain.ts:883
  // nativeVerifyCodeSigWithAudit(auditToken, peerTeamRequirement) 实调形态。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsBuffer() || !info[1].IsString())
    return Napi::Boolean::New(env, false);
  Napi::Buffer<uint8_t> buf = info[0].As<Napi::Buffer<uint8_t>>();
  std::string requirement = info[1].As<Napi::String>().Utf8Value();
  if (buf.Length() < sizeof(audit_token_t) || requirement.empty())
    return Napi::Boolean::New(env, false);
  audit_token_t tok;
  memcpy(&tok, buf.Data(), sizeof(tok));
  CFDataRef tokData = CFDataCreate(nullptr, (const UInt8 *)&tok, sizeof(tok));
  if (tokData == nullptr) return Napi::Boolean::New(env, false);
  CFMutableDictionaryRef attrs = CFDictionaryCreateMutable(
      nullptr, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  if (attrs == nullptr) {
    CFRelease(tokData);
    return Napi::Boolean::New(env, false);
  }
  CFDictionaryAddValue(attrs, kSecGuestAttributeAudit, tokData);
  SecCodeRef code = nullptr;
  bool ok = SecCodeCopyGuestWithAttributes(nullptr, attrs, kSecCSDefaultFlags, &code) == errSecSuccess &&
            code != nullptr;
  CFRelease(attrs);
  if (ok) {
    CFStringRef reqStr = CFStringCreateWithCString(nullptr, requirement.c_str(), kCFStringEncodingUTF8);
    if (reqStr != nullptr) {
      SecRequirementRef req = nullptr;
      if (SecRequirementCreateWithString(reqStr, kSecCSDefaultFlags, &req) == errSecSuccess &&
          req != nullptr) {
        ok = SecCodeCheckValidity(code, kSecCSDefaultFlags, req) == errSecSuccess;
        CFRelease(req);
      } else {
        ok = false;
      }
      CFRelease(reqStr);
    } else {
      ok = false;
    }
  }
  if (code != nullptr) CFRelease(code);
  CFRelease(tokData);
  return Napi::Boolean::New(env, ok);
}""",
    ),
    # ============================================================
    # P5 openApplicationInBackground：configuration/substitution/name 回退
    # ============================================================
    (
        "P5-bg-open-sync",
        """Napi::Value Mac_openApplicationInBackground(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackground(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [bid length] > 0 ? [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid] : nil;
  if (url == nil) return Napi::Boolean::New(env, false);  // [E] 无此 bundle → false
  NSWorkspaceOpenConfiguration *cfg = [[NSWorkspaceOpenConfiguration alloc] init];  // [I] 真后台启动
  cfg.activates = NO;
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg completionHandler:nil];
  return Napi::Boolean::New(env, true);
}""",
        """Napi::Value Mac_openApplicationInBackground(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackground(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方 0xf208 sync 版三缺口闭合（2026-11-20 反汇编）：
  //   ① URLForApplicationWithBundleIdentifier 无条件调用（0xfb38，空串 LS 返回 nil）；
  //   ② url==nil 且 name 非空 → fullPathForApplication(name) 回退（0xfbd0-0xfc28：
  //     NSString→fullPathForApplication→nil 即 false→fileURLWithPath）；
  //   ③ cfg=[NSWorkspaceOpenConfiguration configuration]（0xfc34 类方法，运行时
  //     respondsToSelector 实测存在）+ setActivates:NO（0xfc48）+
  //     setAllowsRunningApplicationSubstitution:YES（0xfc54——旧建缺口）。
  // [E] 无此 bundle 且 name 无解析 → false；发起即返回 true（0xfc70，不等 completion）。
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid];
  if (url == nil && name.size() > 0) {
    NSString *full = [NSWorkspace.sharedWorkspace
        fullPathForApplication:[NSString stringWithUTF8String:name.c_str()]];
    if (full != nil) url = [NSURL fileURLWithPath:full];
  }
  if (url == nil) return Napi::Boolean::New(env, false);  // [E] 无此 bundle/name → false
  NSWorkspaceOpenConfiguration *cfg = [NSWorkspaceOpenConfiguration configuration];
  cfg.activates = NO;                    // [S] setActivates: NO
  cfg.allowsRunningApplicationSubstitution = YES;  // [S] 0xfc54
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg
      completionHandler:^(NSRunningApplication *app, NSError *err) {
    (void)app;
    // [S] block_invoke 0x412c8：err!=nil → NSLog err.code（格式串 0xaada8 逐字）
    if (err != nil)
      NSLog(@"[Computer Use][background-app-open] completion_error=%ld", (long)err.code);
  }];
  return Napi::Boolean::New(env, true);
}""",
    ),
    # ============================================================
    # P6 openApplicationInBackgroundAsync：TSF + worker 标签
    # ============================================================
    (
        "P6-bg-open-async-tsf",
        """Napi::Value Mac_openApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackgroundAsync(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [bid length] > 0 ? [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid] : nil;
  auto d = Napi::Promise::Deferred::New(env);
  if (url == nil) { d.Resolve(Napi::Boolean::New(env, false)); return d.Promise(); }
  NSWorkspaceOpenConfiguration *cfg = [[NSWorkspaceOpenConfiguration alloc] init];
  cfg.activates = NO;
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg completionHandler:nil];
  d.Resolve(Napi::Boolean::New(env, true));
  return d.Promise();
}""",
        """static Napi::Value PromiseBool(const Napi::CallbackInfo &info, bool v);  // 前向声明（定义在 5d 段之后）
Napi::Value Mac_openApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !IsArgStringOrNull(info, 0) || !IsArgStringOrNull(info, 1)) {
    Napi::TypeError::New(env,
        "openApplicationInBackgroundAsync(bundleId, name) expects strings or null")
        .ThrowAsJavaScriptException();
    return env.Undefined();
  }
  // [S] 官方 0x10010 Async 版（BackgroundApplicationOpenResult + ThreadSafeFunction）：
  //   ① url 解析同 sync 版（bundle→URLForApplicationWithBundleIdentifier 0x108f4；
  //     miss 且 name 非空 → fullPathForApplication 回退）；仍无 → 同步 resolve(false)
  //     （0x10bb0 bl ResolvedBoolPromise(env,false)——PromiseBool 同构）；
  //   ② TSF：Napi::ThreadSafeFunction::New(env, fn,
  //     "zcode-cua-background-application-open" /*0xaae2a 逐字，async_resource_name
  //     即 worker 标签*/, 1/*max_queue_size——NonBlockingCall 溢出即丢*/, 1);
  //   ③ cfg=[NSWorkspaceOpenConfiguration configuration]（0x10c18）+ setActivates:NO
  //     + setAllowsRunningApplicationSubstitution:YES（0x10c38）；
  //   ④ completion block（0x414a8）：once 标志（ctx done，已置位直接退出防重复
  //     resolve）→ 结果 NonBlockingCall 回 JS 线程 resolve → tsf.Release()；
  //     resolve 值 = Boolean(!(app!=nil && err!=nil))（0x41504-0x4150c
  //     cmp x19/app,#0; ccmp x20/err,#0,#0,ne; cset eq 字节语义）；
  //   ⑤ err!=nil → NSLog completion_error（与 sync 版共用 0xaada8 格式串）。
  // [E] 垃圾参（无 bundle/name 或不存在 bundle）→ resolve false，不发起 LS 打开
  // （bgasync.* 双 addon 探针官方 false）。旧建立即 resolve true（未等 completion）
  // ——真启动路径不可演练（安全铁律：不打开真实应用），行为面按官方形态对齐。
  std::string bundle = info[0].IsString() ? info[0].As<Napi::String>().Utf8Value() : "";
  std::string name = info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "";
  NSString *bid = [NSString stringWithUTF8String:bundle.c_str()];
  NSURL *url = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:bid];
  if (url == nil && name.size() > 0) {
    NSString *full = [NSWorkspace.sharedWorkspace
        fullPathForApplication:[NSString stringWithUTF8String:name.c_str()]];
    if (full != nil) url = [NSURL fileURLWithPath:full];
  }
  if (url == nil) return PromiseBool(info, false);  // [S] 0x10bb0 ResolvedBoolPromise(env,false)
  auto deferred = std::make_shared<Napi::Promise::Deferred>(Napi::Promise::Deferred::New(env));
  auto once = std::make_shared<std::atomic<bool>>(false);
  auto resultOk = std::make_shared<std::atomic<int>>(0);
  Napi::Function fn = Napi::Function::New(env, [deferred, resultOk](const Napi::CallbackInfo &ci) {
    // [S] 官方 $_0 CallbackData wrapper（0x41980）：JS 线程 resolve
    deferred->Resolve(Napi::Boolean::New(ci.Env(), resultOk->load() != 0));
    return ci.Env().Undefined();
  });
  auto tsf = std::make_shared<Napi::ThreadSafeFunction>();
  *tsf = Napi::ThreadSafeFunction::New(env, fn, "zcode-cua-background-application-open",
                                       1 /*max_queue_size*/, 1 /*initial_thread_count*/);
  NSWorkspaceOpenConfiguration *cfg = [NSWorkspaceOpenConfiguration configuration];
  cfg.activates = NO;                    // [S] setActivates: NO
  cfg.allowsRunningApplicationSubstitution = YES;  // [S] 0x10c38
  [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:cfg
      completionHandler:^(NSRunningApplication *app, NSError *err) {
    if (once->exchange(true)) {  // [S] 0x414dc ctx done 门：防重复 resolve
      tsf->Release();
      return;
    }
    if (err != nil)
      NSLog(@"[Computer Use][background-app-open] completion_error=%ld", (long)err.code);
    resultOk->store(!(app != nil && err != nil) ? 1 : 0);  // [S] 0x41504 ccmp 链
    tsf->NonBlockingCall([](Napi::Env, Napi::Function jsCb) {
      jsCb.Call({});  // [S] 官方 $_18 默认转发（0x41cc0 空壳 → 调 jsCallback）
    });
    tsf->Release();  // [S] 0x41604 napi_release_threadsafe_function
  }];
  return deferred->Promise();
}""",
    ),
    # ============================================================
    # P7 IsCuaHelperGhostOverlay：SecCode 自省链 + dev requirement 回退 + TTL 缓存
    # 【整合修订 2026-11-20】本补丁移除：批次 dialog-surfaces（合入序在后）已按
    # 同一官方符号 0x8fd78 落地带消费方接线的定义（CopyInteractiveWindowsAtPoint
    # 0x77888 调用点），并复核修正两处读法——①路径 B dev 证书串校验为不可达死码
    # （0x8ffd4-0x8ffd8 与既有 b.ne 矛盾，不复刻）；②bundle 双名单用官方串逐字
    # （dev.zcode.cua-helper/.dev，cfstring 0xb6198/0xb61b8），不做运行时 Drora
    # 串映射。原 P7 还把 Mac_inspectPngContent 桩原样回写（identity），移除后
    # 基线桩保留在原位——misc-review 批 inspect_png_content 的锚不受影响。
    # ============================================================
]


def main() -> int:
    src = GENERATOR.read_text(encoding="utf-8")
    applied = 0
    for name, old, new in PATCHES:
        count = src.count(old)
        if count != 1:
            print(f"ANCHOR-FAIL {name}: 旧文本出现 {count} 次（要求 1 次）", file=sys.stderr)
            return 2
        src = src.replace(old, new, 1)
        applied += 1
        print(f"ok {name}")
    GENERATOR.write_text(src, encoding="utf-8")
    print(f"applied {applied}/{len(PATCHES)} patches -> {GENERATOR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
