# TCC 数据库读取域 对照清单（批次：tcc_db）

- 函数范围：`Mac_readTccDbGranted`（JS 名 `readTccDbGranted`）——本域唯一函数。
- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`（1088928B）。
- 取证时间：2026-11-20；取证手段：python3 字节扫描（strings 族）、`otool -tV` 反汇编、node 直调双 addon 探针。
- 补丁脚本：`batches/tcc_db.py`（读生成器→assert 锚→替换/插入→写回；本域改 `generate-mac-rebuilt.py` 的 include 区 + `Mac_readTccDbGranted` 段，共 2 个修改点）。

## 一、二进制取证（[S] strings 逐字，偏移为官方 .node 文件内绝对偏移）

| 字面量 | 偏移 | 位置上下文 |
| --- | --- | --- |
| `CGPreflightScreenCaptureAccess` / `granted` / `denied` / `CGRequestScreenCaptureAccess` | 0xab577-0xab596 | 属于其他函数（screenCaptureStatus 族）；`ReadTccDbGranted` 内不调用任何 CG 接口（反汇编证实） |
| `/usr/lib/libsqlite3.dylib` | 0xab5da | dlopen 目标 |
| `sqlite3_open_v2` `sqlite3_prepare_v2` `sqlite3_bind_text` `sqlite3_step` `sqlite3_column_int` `sqlite3_finalize` `sqlite3_close` | 0xab5e7-0xab611 | dlsym 解析名（7 符号） |
| `HOME` | 0xab619 | getenv 参数 |
| `/Library/Application Support/com.apple.TCC/TCC.db` | 0xab61e | 双用字面量：HOME 前缀拼接的用户库后缀 + 系统库绝对路径 |
| `SELECT auth_value FROM access WHERE service=?1 AND client=?2 AND auth_value=2 LIMIT 1` | 0xab650 | 唯一 SQL |
- `kTCCServiceScreenCapture` 字面量在二进制内 0 命中 → service 名由 JS 调用方传参，native 不内置。
- `mainBundle`/`currentApplication` selector 0 命中、`SecCodeCopySelf` 等符号属 `*Verified` 族函数 → client 也由调用方传参（官方语义=JS 传 Helper 自身 bundle id [I]，域注意事项）。
- 定义符号：`__ZN12_GLOBAL__N_116ReadTccDbGrantedERKN4Napi12CallbackInfoE` @ 0x18db0。

## 二、官方反汇编形态（[E] `otool -tV` 0x18db0-0x1954c，arm64）

1. **参数校验**：`[x0+0x20](argc) < 2` → `napi_get_boolean(env,0)` 返回 false（0x18dd0）；
   `napi_typeof(argv[0])==4(napi_string)` 否则 false（0x18df0-0x18e40）；argv[1] 同样必须为 string（0x18ecc-0x18ef4）。全程无 `TypeError` 抛出路径（抛错仅 N-API 内部失败分支）。
2. **Utf8 转换**：argv[0]→service（0x18fec `Napi::String::Utf8Value`），argv[1]→client（0x19080）。
3. **sqlite 弱解析**：0xbbf18 起函数指针表逐个判空（0x19084-0x1914c），任一 NULL → false。
4. **用户库先行**：`getenv("HOME")`，NULL 时 `csel` 取空串 `""`（0x19150-0x19168）→ `std::string::append("/Library/Application Support/com.apple.TCC/TCC.db")`（0x19294）。
5. **查询**：`sqlite3_open_v2(path, &db, 1/*READONLY*/, NULL)`（0x192d0-0x192f4，`mov w2,#0x1`）→ prepare 唯一 SQL（0x1931c-0x1933c）→ `bind_text(?1=service)`（0x1934c）、`bind_text(?2=client)`（0x19388，均不检查返回值）→ `step`，`cmp w0,#0x64; cset eq` → **granted ⇔ step()==100(SQLITE_ROW)**（0x193a8-0x193bc）→ finalize → close。open/prepare 失败 → granted=false 并落入系统库分支。
6. **系统库回落**：未 granted 时 `sqlite3_open_v2("/Library/Application Support/com.apple.TCC/TCC.db")`（0x193e0-0x19400，同一字面量直接作绝对路径），同 SQL 同判定（0x19428-0x194c8）。
7. **返回**：`napi_get_boolean(env, granted)`（0x194ec-0x194f8）。
8. `sqlite3_column_int` 被 dlsym 且判空但其返回值不参与 granted 判定（判定只看 step）。

## 三、本机 TCC 环境快照（2026-11-20，查询均 `file:` URI 只读）

- 系统 `/Library/Application Support/com.apple.TCC/TCC.db`：`-rw-r--r-- root:wheel`，无 sudo 可读；含全部 `kTCCServiceScreenCapture` 记录，其中 `dev.zcode.cua-helper`（即官方 Helper app 的 CFBundleIdentifier，取自其 Info.plist）auth_value=2；`com.kingsoft.wpsoffice.mac`/`com.tencent.WeWorkMac` 等 auth_value=0。
- 用户 `~/Library/Application Support/com.apple.TCC/TCC.db`：无任何 ScreenCapture 行。

## 四、逐条行为对照（[E] node 直调；official=官方 addon，rebuilt=本批 /tmp 演练产物，old=现役未打补丁产物）

| 用例 | official | rebuilt（本批） | old（对照） | 判定 |
| --- | --- | --- | --- | --- |
| `("kTCCServiceScreenCapture","dev.zcode.cua-helper")` | true | true | true* | ✅（*old 是 CGPreflight(Terminal) 的假 true，语义不同） |
| `("kTCCServiceScreenCapture","com.apple.Terminal")` | true | true | true | ✅ |
| `("kTCCServiceScreenCapture","com.kingsoft.wpsoffice.mac")`（denied auth=0） | false | false | **true** | ✅ old 假绿被修复 |
| `("kTCCServiceScreenCapture","com.tencent.WeWorkMac")`（denied auth=0） | false | false | **true** | ✅ |
| `("kTCCServiceScreenCapture","no.such.bundle")` | false | false | **true** | ✅ |
| `("junk","dev.zcode.cua-helper")`（service 不匹配） | false | false | **true** | ✅ |
| `("","")` / `("kTCCServiceScreenCapture","")` | false | false | true | ✅ |
| `("kTCCServiceMicrophone","dev.zcode.cua-helper")` | false | false | true | ✅ |
| 无参 / 单参 / `(1,2)` / `(null,null)` / `(undefined,undefined)` / `({},{})` / `(true,false)` | false（无一抛错） | false（无一抛错） | true | ✅ |
| `("kTCCServiceScreenCapture","dev.zcode.cua-helper","extra")`（多参容忍） | true | true | true | ✅ |
| 删除 `process.env.HOME` 后 granted/denied 两例（getenv→NULL→"" 分支） | true/false | true/false | — | ✅ 双方逐例相等 |

- 演练探针合计 **20 用例 0 分歧**（命令：`node /tmp/probe_parity.cjs` + `node /tmp/probe_home.cjs`，2026-11-20）。
- 用户库先查→系统库回落的顺序：本机用户库无 ScreenCapture 行，全部 granted 命中均经"用户库无行→系统库命中"路径实证；用户库直接命中的正例未实测（本机无该状态，构造需改用户 TCC.db，不做），顺序依据=反汇编 0x19294（HOME 拼接先查）与 0x193e0（!granted 才查系统库）。

## 五、实现与决策记录

- 实现：`batches/tcc_db.py` 把生成器桩替换为官方形态完整实现——双 string 参数校验（非法参静默 false）→ `dlopen("/usr/lib/libsqlite3.dylib")`+dlsym 7 符号弱解析（任一缺失 false）→ 用户库（HOME 拼接，NULL→""）先行、系统库绝对路径回落 → READONLY open → 唯一 SQL（`auth_value=2` 内嵌 WHERE）→ `step()==100` 判 granted。`#include <dlfcn.h>`/`<cstdlib>` 插入 include 区（binding.gyp 无需改：dlopen/dlsym 在 libSystem，官方亦未在链接段引 libsqlite3——nm -u 无 `_sqlite3_*`，纯运行时 dlsym）。
- **不设 CGPreflight 回落**：域注意事项原建议"查询失败回落 CGPreflight [I]"，取证推翻——官方本函数反汇编内无任何 CG 调用，任何失败即 false，且"无 Helper 授权环境官方返回 false"（域注意事项自述）与回落语义矛盾。按 [E]>[I] 取官方形态。
- **不用 sqlite3 CLI 子进程**：域注意事项备选项"spawn /usr/bin/sqlite3"系取证前推测；官方实际为 dlopen+ dlsym 直调（无 posix_spawn/popen 参与本函数），且官方 1.1MB 体积来源即内嵌 sqlite3 符号族。dlopen 方案与官方逐符号一致，无子进程开销与输出解析偏差（auth_value=2 vs=0 由 SQL WHERE 区分，实测通过）。
- `sqlite3_column_int`：与官方同款 dlsym 并参与可用性判空，但结果不参与判定（官方判定仅 step==100）。
- 线程模型：函数局部 `static` 指针缓存首次成功解析；并发竞争写入同值无害（dlopen/dlsym 幂等、线程安全），失败不缓存（与官方逐调用判空语义一致）。

## 六、验证状态（本批已跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 补丁演练（生成器 /tmp 副本） | `python3 batches/tcc_db.py /tmp/tcc-gyp/a/b/c/reverse/generate-mac-rebuilt.py` | exit 0，`patched OK` |
| 生成器再生成 | `python3 generate-mac-rebuilt.py`（/tmp 副本） | `136 exports, 136 implemented, 0 placeholders` |
| 编译 | `node-gyp configure` + `make ax_native_mac_rebuilt`（/tmp 沙箱，node 24.14.0 ABI） | SOLINK 成功；3 条 warning 全部为模板既有未用函数（NotImplemented/IsArgStringNonEmpty/CgFlipBounds），非本域引入 |
| 行为对照 | `node /tmp/probe_parity.cjs`、`node /tmp/probe_home.cjs` | 20/20 用例与官方一致（见上表） |
| 补丁防重 | 对已打补丁副本二次执行 | exit 3，`ANCHOR FAILED: Mac_readTccDbGranted 新实现已存在` |
| 锚缺失失败路径 | 对删去函数桩的副本执行 | exit 2，`ANCHOR FAILED: Mac_readTccDbGranted-stub（出现 0 次，应为 1）` |
| 真生成器未动 | `grep` 真生成器仍含旧桩（:1780）；本会话所有补丁/构建均在 /tmp | ✅ |

## 七、未验证项（limitations）

1. **用户库正例命中**（`~/Library/.../TCC.db` 内存在 ScreenCapture=2 记录时优先于系统库返回）：本机用户库无 ScreenCapture 行，未实测，依据为反汇编顺序（§四末条）。
2. **sqlite 全缺环境**（dlopen 失败/符号缺失→false）：macOS 系统必带 /usr/lib/libsqlite3.dylib，无法在本机构造缺失环境；实现与官方同为逐指针判空→false。
3. **Electron ABI 产物**：演练按 node-gyp 默认（node 24 ABI）编译加载；正式换装链（`build-rebuilt.mjs`，electron 44 目标）由整合工程师串行执行时走真门禁，本批未跑 electron 头编译。
4. bind_text 失败（如超长字符串）时不影响判定的行为：官方不检查 bind 返回值，实现同款忽略，未单独构造注入用例。
