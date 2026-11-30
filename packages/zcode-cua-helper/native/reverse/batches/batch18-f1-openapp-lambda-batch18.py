#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""λ 类型参数 __func 族·OpenApp 双子族 $_17+$_18 + extra 侧同修归一（批次 18-F1，2026-11-22）

任务面=收官施工1 F1：OpenApp block-literal 双子族 missing 14 枚/1,004B
（std-template 桶 0x41b58-0x41d20：plain $_17 族 7 枚 0x41b58-0x41bb4/360B +
NonBlockingCall<TU ns T,$_18> 族 7 枚 0x41cc0-0x41d20/644B）+ extra 侧 10 行
（0x641f8 DroraBgOpenWorkItem dtor 88B / 0x64250 Function::New<$_0> 252B /
0x6434c TSF::New<String,$_1> 364B / 0x649a8-0x64a18 函数域 T $_16 族 7 枚）。
终局=missing 14→0（F2 叠栈下 join 14/14 双侧完整 mangled 名实测）+extra 8→0
+2 枚 compiler-inline-cost-model 门登记（§下）。证据链/演练=同名 .md。

【叠栈前提（关键）】$_17/$_18 编号达成依赖 F2（batch18-f2-dragasync，repo
在位）先行应用：DragAsync $_0 族 8 枚发射=符号名内 λ 闭包名 mangling 事件
+1 → OpenApp block λ 基线 $_16→$_17（F2 报告 §四 extra 差分「删 7（$_16 族）
+增 8（$_17 族 7+outlined 1）」实测在案）。F2+F1 叠栈后 block λ=$_17/$_18
=官方（本批演练 join 14/14）。单应用本批（无 F2）族落 $_16/$_17（本会话四轮
实测）——非锚失败，为叠栈序差。②档位定谳=.md §三：宿主 λ 占位四轮全 +0
（make 构建实测）——TU 级计数仅被「符号名内 λ 闭包 mangling 事件」推进
（bibao17 collect/enqueue 14→16 的真实机制），本域无合规新增源，档位由 F2
供给（过冲回退纪律=F2 若后续再增 λ 源须整栈重测）。

【三件套】
① T 参出函数域入 TU 匿名 ns（N12_GLOBAL__N_131BackgroundApplicationOpenResult）
  =$_18 族模板实参形修复+extra 0x649a8-0x64a18 族（函数域 T $_16）根因消除；
③ DroraBgOpenWorkItem（std::string 双字段非平凡 dtor=extra 0x641f8）退役 →
  官方主函数体 nothrow new=堆 Deferred{env,deferred,promise} 24B（napi.h:1481
  -1484 三字段实读；官方 0x109f4 new(nothrow) 0x18+0x10a10 napi_create_promise
  三参 0x94824 实读）+url 前置序（0x10bc8 ResolvedBoolPromise）+finalizer λ$_1=
  [d](Env){delete d;}（0x41770 Wrapper 反汇编）+λ18 官方值面（Number(pid)/
  true/false+NSLog，0x41d20-0x41ef0 定谳；旧稿「bool(ok) 单值面」系 λ17 侧
  0x41bd4 misattribution 勘误）+入队失败面 delete r（0x415f8）；
② block 双 λ（alloc 失败 λ=plain $_17 族载体+成功面 λ=$_18 族载体；双路
  汇合 tsfn.Release()=0x41600/0x41628）。

【extra 侧 2 枚不可达登记（compiler-inline-cost-model 门，第五类先例=F3 §五）】
Function::New<$_0>@0x64250 / TSF::New<String,$_1>@0x6434c：官方在 4,108B
调用体形态下全内联（官方主函数体 0x10010-0x1102c 含 napi_create_function/
napi_create_threadsafe_function 内联序列实录）；我方 -O3 同构 [S] 钉扎调用
面（TypeError 门+url+d+jsCb+tsfn 序）下外联——mini V1-V7 七档二分实测：
V1/V3/V4/V6 内联、V5（+TypeError 门）起外联（调用体超内联代价阈即外联）；
helper 承载法（V7）可解锁但 λ 脱离 OpenApp 函数域→CallbackData<$_0>/
ThreadSafeFinalize<$_1> canon 反向破坏，不可采。门=两侧编译器内联代价模型
代差（物理差），循「物理差走升级裁定先例」（四先例+F3 第五类提案），解锁面
=官方同代编译器，非本域施工权限。2 枚维持 extra（λ 名=$_0/$_1 函数内序恒稳
定），账簿行建议改注本台账（整合员终局更新权）。

用法：
  python3 batch18-f1-openapp-lambda-batch18.py <generate-mac-rebuilt.py>          # 应用
  python3 batch18-f1-openapp-lambda-batch18.py <generate-mac-rebuilt.py> --check  # 只验锚
重复应用退出 3；--check 且已应用退出 0；锚缺失/不唯一退出 2。
"""

import sys

SENTINEL = "[BATCH18-F1-OPENAPP-APPLIED]"
OPS_META = [
    {
        "id": "F1-1-TU-NS-STRUCT-AND-RENAME",
        "old": 'Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {\n',
        "new": '// [batch18-f1] ①T 参出函数域入 TU 匿名 ns：官方 $_18 族模板实参 mangled\n// N12_GLOBAL__N_131BackgroundApplicationOpenResult（0x41cc0-0x41d20 实读）——\n// 旧稿函数域形（ZN...OpenApplicationInBackgroundAsyncERKN4Napi12CallbackInfoEE31\n// BackgroundApplicationOpenResult）=extra 0x649a8-0x64a18 族（$_16）根因。\n// ③改名联动：DroraBgOpenWorkItem（extra 0x641f8 dtor，std::string 双字段非平凡\n// 析构=官方 24B 平凡 POD 不符）退役，本 TU 级 POD 承载官方结果结构\n// {ok@0,code@8,pid@0x10}（0x41504/0x41518/0x41524 写点+new(nothrow) 0x18 实读）。\nstruct BackgroundApplicationOpenResult { bool ok; int64_t code; int32_t pid; };\n' + 'Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {\n',
    },
    {
        "id": "F1-2-OPENAPP-BODY-RESTRUCTURE",
        "old": '  // [S] micro-stray S6：官方 OpenApplicationInBackgroundAsync worker=nothrow new\n  //（U __ZnwmRKSt9nothrow_t 站点），null → ResolvedBoolPromise(false)。同步链以\n  // nothrow 工作项承载入参拷贝（失败面不可构造 [I]）。\n  struct DroraBgOpenWorkItem { std::string bundle; std::string name; } *bgWork =\n      new (std::nothrow) DroraBgOpenWorkItem{bundle, name};\n  if (bgWork == nullptr) return ResolvedBoolPromise(info.Env(), false);  // [S] 分配失败 → false\n  delete bgWork;\n  auto d = Napi::Promise::Deferred::New(env);\n  NSURL *url = nil;\n  if (!BgAppOpenResolveUrl(bundle, name, &url)) {\n    d.Resolve(Napi::Boolean::New(env, false));  // [S] 0x10bcc\n    return d.Promise();\n  }\n  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();\n  // [S] 异步面（0x10a10-0x10c8c）：promise + TSFN（资源名逐字\n  // "zcode-cua-background-application-open"，0x10b14）+ 完成块（0x414a8）：\n  // done 单次门（shared_ptr<atomic<bool>> 上的 ldaddb 语义 → CAS）→\n  // BackgroundApplicationOpenResult{ok=app!=nil&&error==nil, code=[error code]?:0,\n  // pid=[app processIdentifier]?:0} → NonBlockingCall → CallJS@0x41bb4：\n  // deferred.Resolve(bool(ok))——pid/code 不上 JS 面 → release。\n  // [S][gongren-batch14] 官方 CallbackData<$_0,void> 形（0x41980/0x419c0）：New\n  // 回调返回 void（node-addon-api Callable 重载的 void 特化）——旧稿 Value 返回\n  // 产生 CallbackData<$_0,Napi::Value> 形态差；行为面等价（wrapper 返 nullptr=\n  // undefined 同值）。\n  Napi::Function jsCb = Napi::Function::New(env, [](const Napi::CallbackInfo &) -> void {\n  });\n  struct BackgroundApplicationOpenResult { bool ok; int64_t code; int32_t pid; };\n  // [S][gongren-batch14] 官方 ThreadSafeFinalize<void,$_1> 形（0x41770）：TSFN\n  // New 带空 finalizer λ（函数域第二 λ=$1 序）——finalize 期空操作，零行为差。\n  Napi::ThreadSafeFunction tsfn = Napi::ThreadSafeFunction::New(\n      env, jsCb, Napi::String::New(env, "zcode-cua-background-application-open"),\n      0, 1, [](Napi::Env) {});\n  auto done = std::make_shared<std::atomic<bool>>(false);\n  Napi::Promise::Deferred dd = d;\n  [[NSWorkspace sharedWorkspace]\n      openApplicationAtURL:url\n              configuration:cfg\n        completionHandler:^(NSRunningApplication *app, NSError *error) {\n          bool expected = false;\n          if (!done->compare_exchange_strong(expected, true)) return;  // [S] 0x414e4 单次门\n          // [S] 结果堆分配（官方 new(nothrow) 0x18 @0x414f4）——TSFN 异步消费\n          // 期间存活，CallJS 内 delete（官方 0x415f4/0x415fc __ZdlPv 对）。\n          BackgroundApplicationOpenResult *r = new BackgroundApplicationOpenResult();\n          r->ok = app != nil && error == nil;        // [S] 0x41504-0x41510\n          r->code = error != nil ? (int64_t)[error code] : 0;  // [S] 0x41518\n          r->pid = app != nil ? app.processIdentifier : 0;     // [S] 0x41524\n          tsfn.NonBlockingCall(r, [dd](Napi::Env e, Napi::Function,\n                                       BackgroundApplicationOpenResult *res) {\n            dd.Resolve(Napi::Boolean::New(e, res->ok));  // [S] 0x41bd4 bool 面\n            delete res;\n          });\n          tsfn.Release();  // [S] 0x41600/0x41628（恰一次）\n        }];\n  return d.Promise();\n}\n',
        "new": '  // [batch18-f1] 官方主函数体序（0x10010-0x10d44 反汇编）：url 解析先于 nothrow\n  // new（0x1097c-0x109e4 → 0x109f4）；url 失败 → ResolvedBoolPromise（0x10bc8\n  // bl 0x41328 实读，非 d.Resolve）。旧稿 bgWork（extra 0x641f8 dtor 根因）退役：\n  // 官方主函数体 nothrow new = 堆 Deferred{env,deferred,promise} 24B（napi.h:1481\n  // -1484 三字段布局实读；0x109f4 new(nothrow) 0x18+0x10a04 env 存+0x10a10\n  // napi_create_promise 三参 0x94824 stub 实读），失败 → ResolvedBoolPromise\n  //（0x10bac）。\n  NSURL *url = nil;\n  if (!BgAppOpenResolveUrl(bundle, name, &url))\n    return ResolvedBoolPromise(info.Env(), false);  // [S] 0x10bc8\n  Napi::Promise::Deferred *d = new (std::nothrow) Napi::Promise::Deferred(env);\n  if (d == nullptr) return ResolvedBoolPromise(info.Env(), false);  // [S] 0x10bac\n  // [S][gongren-batch14] 官方 CallbackData<$_0,void> 形（0x41980/0x419c0）：New\n  // 回调返回 void（node-addon-api Callable 重载的 void 特化）——旧稿 Value 返回\n  // 产生 CallbackData<$_0,Napi::Value> 形态差；行为面等价（wrapper 返 nullptr=\n  // undefined 同值）。函数内序护栏（bibao17 §一.2）：$_0=jsCb、$_1=finalizer。\n  Napi::Function jsCb = Napi::Function::New(env, [](const Napi::CallbackInfo &) -> void {\n  });\n  // [S][batch18-f1] 官方 finalizer λ$_1=[d](Napi::Env){delete d;}：0x41770 Wrapper\n  // 反汇编（cbz x1 早退+ldr [data+8]→bl __ZdlPv 删 d+tail 删 data）；TSFN 终结时\n  // 释放堆 Deferred——ThreadSafeFinalize 16B {nullptr,λ$_1{d}}（0x10b04-0x10b0c\n  // stp xzr,x25 实读）。旧稿空 finalizer 零捕获形在堆 Deferred 引入后=泄漏面。\n  Napi::ThreadSafeFunction tsfn = Napi::ThreadSafeFunction::New(\n      env, jsCb, Napi::String::New(env, "zcode-cua-background-application-open"),\n      0, 1, [d](Napi::Env) { delete d; });\n  auto done = std::make_shared<std::atomic<bool>>(false);\n  NSWorkspaceOpenConfiguration *cfg = BgAppOpenMakeConfig();  // [S] 官方序：done(0x10be8)→cfg(0x10c18)\n  [[NSWorkspace sharedWorkspace]\n      openApplicationAtURL:url\n              configuration:cfg\n        completionHandler:^(NSRunningApplication *app, NSError *error) {\n          bool expected = false;\n          if (!done->compare_exchange_strong(expected, true)) return;  // [S] 0x414e4 单次门\n          // [S] 结果堆分配（官方 new(nothrow) 0x18 @0x414f4，无预清零=非值初始化）；\n          // 失败面（cbz 0x414fc）→ NonBlockingCall 单参重载（napi-inl.h:6000-6002\n          // CallbackWrapper 直构自用户 λ）=plain $_17 族（0x41b58-0x41bb4，vtable\n          // 0xb4728@0x41544 实读）——λ$_17 单指针捕获 d（0x4154c stp x8,x23），\n          // 体=napi_get_boolean(env,0)（0x41bd4）+napi_resolve_deferred(d->_env,\n          // d->_deferred)（0x41c44）→Resolve(false)。成功面 → NonBlockingCall\n          // <BackgroundApplicationOpenResult,$_18> 双参重载（napi-inl.h:6006-6011\n          // wrapper λ=TU 匿名 ns T）=$_18 族（0x41cc0-0x41d20，vtable 0xb4770@\n          // 0x415a8 实读），__func 捕获 {r,λ$_18{d}}（0x415ac/0x415b0）。\n          BackgroundApplicationOpenResult *r =\n              new (std::nothrow) BackgroundApplicationOpenResult;\n          if (r == nullptr) {\n            tsfn.NonBlockingCall([d](Napi::Env e, Napi::Function) {\n              d->Resolve(Napi::Boolean::New(e, false));  // [S] 0x41bd4/0x41c44\n            });\n          } else {\n            r->ok = app != nil && error == nil;        // [S] 0x41504-0x41510\n            r->code = error != nil ? (int64_t)[error code] : 0;  // [S] 0x41518\n            r->pid = app != nil ? app.processIdentifier : 0;     // [S] 0x41524\n            // [S] 0x41d20-0x41ef0 wrapper 内联面（官方值面定谳）：ok&&pid>=1 →\n            // Number(pid)（napi_create_double 0x41d8c，ucvtf w8 int32→double）；\n            // ok&&pid<1（b.lt 0x41d78 有符号门）→ true（napi_get_boolean(env,1)\n            // 0x41e5c）；!ok → NSLog（code!=0 门 0x41d44，格式=同步版 0xb5ad8 同\n            // 串，%ld 实参 64 位 code）+false（0x41df4）。旧稿「Resolve(bool(ok))\n            // 单值面」系把 λ17 侧 0x41bd4 误读为整体 CallJS 面——本批勘误。\n            if (tsfn.NonBlockingCall(r, [d](Napi::Env e, Napi::Function,\n                                            BackgroundApplicationOpenResult *res) {\n                  if (res->ok) {\n                    if (res->pid >= 1)\n                      d->Resolve(Napi::Number::New(e, (double)res->pid));\n                    else\n                      d->Resolve(Napi::Boolean::New(e, true));\n                  } else {\n                    if (res->code != 0)\n                      NSLog(@"[Computer Use][background-app-open] completion_error=%ld",\n                            (long)res->code);\n                    d->Resolve(Napi::Boolean::New(e, false));\n                  }\n                  delete res;  // [S] 0x41ed8（JS 线程面释放）\n                }) != napi_ok)\n              delete r;  // [S] 0x415f8 入队失败面 delete r（官方防泄漏对）\n          }\n          tsfn.Release();  // [S] 0x41600/0x41628（恰一次，双路汇合 0x41634）\n        }];\n  return d->Promise();  // [S] 0x10d10 返回对 {d->_env@0x00, d->_promise@0x10}\n}\n\n// [BATCH18-F1-OPENAPP-APPLIED]\n',
    },
]

# 证人锚（恒验——apply 前后均在位的施工前提；失配=前提变动须重验）
WITNESSES = [
    ("W1-openapp-async-host", "Napi::Value OpenApplicationInBackgroundAsync(const Napi::CallbackInfo &info) {"),
    ("W2-openapp-sync-host", "Napi::Value OpenApplicationInBackground(const Napi::CallbackInfo &info) {"),
    ("W3-bgappopen-resolveurl-premise", "static bool BgAppOpenResolveUrl(const std::string &bundle, const std::string &name,"),
    ("W4-bgappopen-makeconfig-premise", "static NSWorkspaceOpenConfiguration *BgAppOpenMakeConfig() {"),
    ("W5-dragasync-host-f2-stack-premise", "Napi::Value DragAsync(const Napi::CallbackInfo &info) {"),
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
        print("已应用（检测到 batch18-f1-openapp 标记，证人锚全在位）")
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
