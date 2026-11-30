#!/usr/bin/env python3
"""批次补丁：TCC 数据库读取域——Mac_readTccDbGranted 实现化。

串行整合用（epochs/批次1+2 同款路线）：读 generate-mac-rebuilt.py → assert 旧锚存在 →
替换/插入 → 写回。任何锚缺失即非零退出并打印锚名，不做部分写入。

证据（详见 batches/tcc_db.md）：
- [S] 官方 ax_native.node strings 逐字：/usr/lib/libsqlite3.dylib、sqlite3_open_v2/
  prepare_v2/bind_text/step/column_int/finalize/close、HOME、
  /Library/Application Support/com.apple.TCC/TCC.db、
  SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2 LIMIT 1
  （偏移 0xab597-0xab6a0，python3 字节扫描 2026-11-20）。
- [E] 官方 addon node 直调探针：readTccDbGranted(service, client) 两参均须 string，
  非法参/缺参一律返回 false 不抛错；(kTCCServiceScreenCapture, dev.zcode.cua-helper)
  → true（系统库 auth_value=2 命中）；auth_value=0 的 denied 记录 → false。
- [E] 反汇编 ReadTccDbGranted（0x18db0-0x1954c）：dlsym 弱指针逐个判空（任一缺失 →
  false）→ 先查 HOME+后缀用户库、未 granted 再查系统库绝对路径 → open_v2(READONLY)
  → prepare/bind(1=service,2=client)/step → granted ⇔ step()==100(SQLITE_ROW)。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_GENERATOR = os.path.normpath(os.path.join(HERE, "..", "generate-mac-rebuilt.py"))


def load(path: str) -> bytes:
    with open(path, "rb") as f:
        return f.read()


def save(path: str, data: bytes) -> None:
    with open(path, "wb") as f:
        f.write(data)


def replace_once(text: str, old: str, new: str, anchor: str) -> str:
    n = text.count(old)
    if n != 1:
        print(f"ANCHOR FAILED: {anchor}（出现 {n} 次，应为 1）", file=sys.stderr)
        sys.exit(2)
    return text.replace(old, new, 1)


# —— 修改点 1：include 区补 dlopen/getenv 依赖（官方同款 dlopen 弱解析，无需链接库）——
INCLUDE_OLD = """#include <Carbon/Carbon.h>
#include <sys/socket.h>"""
INCLUDE_NEW = """#include <Carbon/Carbon.h>
#include <dlfcn.h>  // TCC.db 直读域：dlopen/dlsym 弱解析 libsqlite3（官方同款）[S]
#include <cstdlib>  // TCC.db 直读域：getenv("HOME") 拼用户库路径（官方 0x19150）[S]
#include <sys/socket.h>"""

# —— 修改点 2：Mac_readTccDbGranted 桩 → 官方形态完整实现 ——
STUB_OLD = """Napi::Value Mac_readTccDbGranted(const Napi::CallbackInfo &info) {
  (void)info;
  return Napi::Boolean::New(info.Env(), CGPreflightScreenCaptureAccess());  // [E] denied → false
}"""

IMPL_NEW = r'''Napi::Value Mac_readTccDbGranted(const Napi::CallbackInfo &info) {
  // TCC.db 直读（2026-11-20 实现化，替换 CGPreflightScreenCaptureAccess 桩——该桩把
  // 调用方进程（如 Terminal）自身的屏录授权当结果返回，与官方"查指定 (service,client)
  // 的 TCC 记录"语义不同）。官方形态 [S]/[E]（反汇编 0x18db0-0x1954c + node 直调实测）：
  //   readTccDbGranted(service, client)：argc<2 或任一参数非 string → 不抛 TypeError、
  //   直接 false（0x18dd0 cmp #0x2 / napi_typeof==4 逐参校验，失败统一 get_boolean(0)）；
  //   [E] 实测 no-args/number/null/undefined/单参 → 全部 false，无一抛错。
  //   库解析：dlopen("/usr/lib/libsqlite3.dylib") + dlsym 七符号
  //   open_v2/prepare_v2/bind_text/step/column_int/finalize/close，任一缺失 → false
  //   （[S] strings 0xab597 起；[E] 0x19118-0x1914c 逐指针判空）。
  //   查询序：先用户库 getenv("HOME")（NULL→""，0x19150-0x19168 csel 空串兜底）+
  //   "/Library/Application Support/com.apple.TCC/TCC.db"，未 granted 再查系统库同后缀
  //   绝对路径（0x193f0 直接以该字面量为路径）；两库同跑官方 SQL
  //   "SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2
  //    LIMIT 1"，bind_text(?1=service, ?2=client)，granted ⇔ step()==100(SQLITE_ROW)
  //   （0x193b8 cmp #0x64 cset eq）；denied 记录(auth_value=0) 被 WHERE 过滤不命中 →
  //   false [E]（wpsoffice 探针）。column_int 官方虽 dlsym 但结果不参与判定。
  //   无 CGPreflight 回落——本函数反汇编无任何 CG 调用，任何失败即 false（官方在无
  //   Helper 授权环境实测返回 false）。JS 调用方语义=client 传 Helper 自身 bundle id
  //   [I]（域注意事项：官方 addon 内嵌 sqlite 即为查 Helper 自身授权）。
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
    return Napi::Boolean::New(env, false);
  }
  const std::string service = info[0].As<Napi::String>().Utf8Value();
  const std::string client = info[1].As<Napi::String>().Utf8Value();
  // [S] 官方 sqlite3 符号族（strings 逐字），dlsym 弱解析等价官方 0xbbf18 起指针表。
  // 函数局部 static 缓存：并发竞争写入同值无害（dlopen/dlsym 幂等且线程安全）。
  struct TccSqlite {
    void *lib;
    int (*open_v2)(const char *, void **, int, const char *);
    int (*prepare_v2)(void *, const char *, int, void **, const char **);
    int (*bind_text)(void *, int, const char *, int, void (*)(void *));
    int (*step)(void *);
    int (*column_int)(void *, int);
    int (*finalize)(void *);
    int (*close)(void *);
  };
  static TccSqlite s{};
  if (s.lib == nullptr) {
    TccSqlite t{};
    t.lib = dlopen("/usr/lib/libsqlite3.dylib", RTLD_LAZY | RTLD_LOCAL);
    if (t.lib != nullptr) {
      t.open_v2 = (int (*)(const char *, void **, int, const char *))dlsym(t.lib, "sqlite3_open_v2");
      t.prepare_v2 = (int (*)(void *, const char *, int, void **, const char **))dlsym(t.lib, "sqlite3_prepare_v2");
      t.bind_text = (int (*)(void *, int, const char *, int, void (*)(void *)))dlsym(t.lib, "sqlite3_bind_text");
      t.step = (int (*)(void *))dlsym(t.lib, "sqlite3_step");
      t.column_int = (int (*)(void *, int))dlsym(t.lib, "sqlite3_column_int");
      t.finalize = (int (*)(void *))dlsym(t.lib, "sqlite3_finalize");
      t.close = (int (*)(void *))dlsym(t.lib, "sqlite3_close");
    }
    if (t.lib == nullptr || t.open_v2 == nullptr || t.prepare_v2 == nullptr ||
        t.bind_text == nullptr || t.step == nullptr || t.column_int == nullptr ||
        t.finalize == nullptr || t.close == nullptr) {
      return Napi::Boolean::New(env, false);  // [E] 解析失败 → false，不回落不缓存
    }
    s = t;
  }
  // 单库查询：open 失败（含库文件缺失/不可读）→ false；prepare 失败 → false；
  // step 命中行（WHERE 已限定 auth_value=2）→ true。bind 返回值官方不检查，同款忽略。
  auto queryGranted = [&](const char *path) -> bool {
    void *db = nullptr;
    if (s.open_v2(path, &db, 1 /*SQLITE_OPEN_READONLY（官方 0x192ec mov w2,#1）*/,
                  nullptr) != 0 || db == nullptr) {
      if (db != nullptr) s.close(db);
      return false;
    }
    bool granted = false;
    void *stmt = nullptr;
    if (s.prepare_v2(db, "SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2 LIMIT 1",
                     -1, &stmt, nullptr) == 0 && stmt != nullptr) {
      s.bind_text(stmt, 1, service.c_str(), -1, nullptr);
      s.bind_text(stmt, 2, client.c_str(), -1, nullptr);
      granted = (s.step(stmt) == 100 /*SQLITE_ROW（官方 0x193b8 cmp #0x64）*/);
      s.finalize(stmt);
    }
    s.close(db);
    return granted;
  };
  const char *home = getenv("HOME");
  const std::string userDb =
      std::string(home != nullptr ? home : "") + "/Library/Application Support/com.apple.TCC/TCC.db";
  bool granted = queryGranted(userDb.c_str());
  if (!granted) granted = queryGranted("/Library/Application Support/com.apple.TCC/TCC.db");
  return Napi::Boolean::New(env, granted);
}'''


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    gen = args[0] if args else DEFAULT_GENERATOR
    raw = load(gen)
    text = raw.decode("utf-8")
    # 幂等防护：新实现已在（批次重复执行）→ 明确报错退出，避免双份插入
    if "readTccDbGranted(service, client)" in text:
        print("ANCHOR FAILED: Mac_readTccDbGranted 新实现已存在（疑似重复执行）", file=sys.stderr)
        return 3
    text = replace_once(text, INCLUDE_OLD, INCLUDE_NEW, "include-block-dlfcn-cstdlib")
    text = replace_once(text, STUB_OLD, IMPL_NEW, "Mac_readTccDbGranted-stub")
    save(gen, text.encode("utf-8"))
    print(f"patched OK: {gen}（include 区 + Mac_readTccDbGranted 实现化）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
