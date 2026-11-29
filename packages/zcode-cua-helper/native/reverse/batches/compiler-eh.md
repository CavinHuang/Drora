# 批次 8 · compiler-eh —— 编译器与 EH 形态对齐取证清单

- 域：编译器与 EH 形态对齐（binding.gyp mac target；本批**零源码改动**，生成器未触碰）
- 补丁：`batches/compiler-eh.py`（1 锚原子覆盖两处 xcode_settings 改动，assert→替换→写回）
- 官方 addon：`~/.zcode/computer-use/ZCode Computer Use.app/Contents/Resources/ax_native.node`
  （1,088,928B，sha256 `a468e3b12c9ef60c7e7452ff75253d9d80a513c4ad2c3396f0ef941b5c27cb5d`，3.18.2 发行物，本批前置门逐字校验）
- 自建基线：`build/Release/ax_native_mac_rebuilt.node`（866,920B，2026-11-21 12:23，generator --verify 逐字节通过）
- 工具链：Apple clang 17.0.0（clang-1700.6.3.2，arm64-apple-darwin25.5.0）；node v24.14.0 / node-gyp 12.4.0；双方 LC_BUILD_VERSION sdk 均 26.2（同 SDK）
- 演练：`/tmp/compiler-eh-rehearsal/`（gyp+生成器+data+src 全量副本，include 本地化后全链 configure+make）；隔离变体 `/tmp/compiler-eh-control|eh-only|minos-only`
- 行为门：`node probe-matrix-v2.mjs <addon> out.json 650`（活靶 Finder pid 650，ps 实活）

## 一、官方编译特征取证（全部本会话实跑）

### 1.1 段布局（otool -l，官方 vs 自建旧基线 vs 本批演练产物）

| section | 官方 | 自建旧 | 本批演练 | 说明 |
| --- | ---: | ---: | ---: | --- |
| `__TEXT __text` | 599,932 | 474,668 | 402,408 | 官方多出部分=Security/SCK/QC/CM/CV 等未还原域 |
| `__TEXT __gcc_except_tab` | 48,104 | 34,748 | 28,760 | EH LSDA 在场（三方言）；见 §1.3 段差归因 |
| `__TEXT __unwind_info` | 8,256 | 5,840 | 5,752 | compact unwind |
| `__TEXT __eh_frame` | 432 | 432 | 432 | 三方一致 |
| `__TEXT __stubs` | 4,344（362 项） | 4,176（348） | 4,260 | 密度同量级（官方多域符号） |
| `__TEXT __init_offsets` | — | 4 | — | minos 12.0 触发 ld 新式 init 段 |
| `__DATA_CONST __mod_init_func` | 32（4 init） | — | 8（1 init） | **minos 11.0 恢复官方段形态** |
| `__DATA_CONST __objc_arraydata/arrayobj/intobj` | 有 | 无 | 无 | NSNumber/NSArray 字面量=源码级（他域） |
| `__DWARF` 段 | **0** | **0** | — | 双方链接产物均不含调试段 → dwarf 旗标不可观测（§3.3） |

### 1.2 链接表（otool -L）

官方 16 项：Cocoa(伞)+ApplicationServices+CoreGraphics+ImageIO+**Security**+**QuartzCore**+**ScreenCaptureKit**+**CoreMedia**+**CoreVideo**+libc+++libSystem+AppKit+CoreFoundation+CoreServices+Foundation+libobjc。
自建（含本批演练，旗标改动不触碰链接表）10 项：缺 Security/QuartzCore/ScreenCaptureKit/CoreMedia/CoreVideo。
**归他域登记**：这 5 项分别对应 helper-identity-signing（Security）、pip-overlay/frame（QuartzCore）、sck-frame-stream（ScreenCaptureKit/CoreMedia/CoreVideo）域的源码落地——ImageIO 已实证无需 gyp 旗标即自动入场（自建源 include ImageIO 头 → clang autolink 注入 LC_LOAD_DYLIB，现 gyp 无 ImageIO 而链接表有），同路径在他们域源码落地时会自然涌现；本域不越权代加空框架（无符号使用的 -framework 只产生死 LC_LOAD_DYLIB，违反逐域最小改动）。

### 1.3 EH 运行时（nm -p + otool -tV，决定性证据）

| 符号 | 官方 | 自建旧 | 本批演练 |
| --- | --- | --- | --- |
| `___gxx_personality_v0`（U，C++ personality） | **有** | 无 | 无（见 §1.5 personality 规则） |
| `___objc_personality_v0`（U） | 无 | 有 | 有 |
| `___cxa_begin_catch`（U） | 有 | 无 | **有（涌现）** |
| `__ZSt9terminatev`（U） | 有 | 无 | **有（涌现）** |
| `___clang_call_terminate`（t） | 有 @0x80960 | 无 | **有（涌现）** |
| `__Unwind_Resume`（U，stub 调用数） | 有（2,415） | 有（1,710） | 有 |
| `_objc_begin_catch`/`_objc_end_catch`（stub） | 各 1 | 各 4 | 各 4 |
| `_objc_exception_rethrow`（stub） | 1 | 无 | 无 |
| `___cxa_atexit`/`___cxa_guard_*`/`___cxa_pure_virtual` | 有 | 有 | 有 |

关键结构性事实：

1. **官方 cxa_begin_catch 全二进制仅 1 处调用点**（0x80968，在 `___clang_call_terminate` 函数体内）——`otool -tV | grep` 全量 151,131 行实证；**0 处用户 C++ catch 块**。
2. **官方 1,732 处 `bl ThrowAsJavaScriptException` 直调**（addon 自身错误路径的 no-exceptions 编码风格）→ 证明官方与自建同为 `NAPI_DISABLE_CPP_EXCEPTIONS` 定义形态，EH 与该 define 共存（napi 头两模式兼容；本批**保留 define 不动**）。
3. 官方唯一 ObjC EH 站点：`___60-[ZcPipController schedulePendingPresentationForGeneration:]_block_invoke`（0x80654-0x8095c）内 `objc_begin_catch`(0x80934)+`objc_end_catch`(0x8091c)+`objc_exception_rethrow`(0x808e8)+`__Unwind_Resume`(0x80924)+`bl ___clang_call_terminate`(0x80928) —— clang `@try/@finally`（无 @catch）的标准展开形态。
4. 自建旧基线**无任何 EH 时也有 `__Unwind_Resume`+`__gcc_except_tab` 34,748B**：源码 4 处 `@try/@catch`（生成器 8535/8557/9361/12500 行，ObjC EH 与 C++ -fno-exceptions 正交）inline 后携 landing pad 所致。

### 1.4 personality 选择规则（/tmp/compiler-eh-probe-tu 微型 TU 实验，Apple clang 17.0.0 实证）

| TU 内容 | 产物 personality |
| --- | --- |
| C++ cleanup（析构+msgSend，无 @try） | `___gxx_personality_v0` |
| 同上 + 任意 `@try/@catch` | `___objc_personality_v0`（**整 TU 切换**） |
| `@try/@finally`（无 @catch） | `___gxx_personality_v0` + objc_begin/end_catch + objc_exception_rethrow + **cxa_begin_catch** ——**与官方 EH 符号签名逐项一致** |
| `@try/@catch` + C++ throw | `___objc_personality_v0` |

结论：官方 = **-fexceptions（C++ EH on）+ 源内仅 `@finally` 形态**；自建因 4 处 `@catch` 防御包装整 TU 落 objc personality。**跨域残留登记**：personality 切 gxx 需生成器 `@catch`→`@finally` 改写（**行为语义改变**：@catch 吞异常 vs @finally 重抛），归 4 处站点所有域（pip 短泵 8557/8535、12500 族、9361 族）定夺，本编译域不越权。配方已备：t6 实验即官方形态。

### 1.5 优化级别推断（-O3 定案，不动）

- 官方 vs 自建旧（-O3）：125 个双方 ≥64B 共享符号逐函数体积比，**中位数 1.000**（112/125 在 ±10%；离群=语义缺口非优化差：VerifiedPipStartWorker4OnOK 4.92 等）。
- 官方 vs 本批 EH 演练版：83 个共享符号中位数 **1.000**（mean 1.139，长尾=未还原域）。
- 官方为 NAPI .node（node-gyp 同链路），node-gyp Release 缺省即 -O3（`build/ax_native_mac_rebuilt.target.mk` CFLAGS_Release 首项）。
- 结论：官方 -O3，与自建同级，**无改动**。

### 1.6 RTTI / deployment target / 调试格式

- RTTI：双方 `__ZTI*` 引用均 **0** → 双方 -fno-rtti（common.gypi `GCC_ENABLE_CPP_RTTI: NO` 注入），**无改动**。
- LC_BUILD_VERSION：官方 `platform 1, minos 11.0, sdk 26.2`；自建旧 `minos 12.0` → **P2 改 11.0**（副作用：ld 由 `__init_offsets` 切回官方 `__mod_init_func` 段形态，§1.1）。
- 调试格式：双方产物 DWARF 段均 0（链接产物不含；-gdwarf-2 为 node-gyp 缺省、不可观测）→ **无改动，登记不可观测**。

## 二、改动清单（batches/compiler-eh.py，1 锚两处）

| # | 文件 | 改动 | 机制 |
| --- | --- | --- | --- |
| P1 | binding.gyp `ax_native_mac_rebuilt.xcode_settings` | 增 `"GCC_ENABLE_CPP_EXCEPTIONS": "YES"` | make 生成器 mac flavor 的 CFLAGS_CC **全部**来自 `xcode_emulation.GetCflagsCC`（gyp make.py:1420 实读，common.gypi 的 cflags_cc 原始列表被整体替换不进命令行）；`_Test("GCC_ENABLE_CPP_EXCEPTIONS","NO")` 为假 → 不再注入 `-fno-exceptions`（该旗标源头=node 头 common.gypi:649 xcode_settings，非 cflags_cc:515），clang++ 缺省 C++ EH 生效。**验证**：演练 configure 后 .target.mk `CFLAGS_CC_Release = -std=c++17 -stdlib=libc++ -fno-rtti`（-fno-exceptions 消失，-fno-rtti 保留） |
| P2 | 同上 | `"MACOSX_DEPLOYMENT_TARGET": "12.0"→"11.0"` | xcode_emulation 译为 CFLAGS+LDFLAGS 的 `-mmacosx-version-min=11.0`（4 处实核）；产物 LC_BUILD_VERSION minos 11.0=官方 |

不改：-O3（§1.5）、-fno-rtti（§1.6）、NAPI_DISABLE_CPP_EXCEPTIONS（§1.3.2）、-gdwarf-2（不可观测）、OTHER_LDFLAGS（链接表归他域 §1.2）。

## 三、演练全链与隔离归因（/tmp 独占目录）

### 3.1 链路

副本（gyp+生成器+data+src；include_dirs 本地化指真仓 node-addon-api，真 gyp 不动）→ `python3 generate-mac-rebuilt.py --verify`（833,165B 逐字节一致，136 exports）→ 打补丁 → **删 build/ 后 node-gyp configure** → `make ax_native_mac_rebuilt`（SOLINK 0 error）。对照 configure（未打补丁）复现真构建 .target.mk 逐旗标一致后才开始。

### 3.2 隔离变体（单变量归因，同源同 -O3）

| 变体 | file | __text | 归因 |
| --- | ---: | ---: | --- |
| control（旗标不动） | 866,824 | 474,668 | 与真构建 866,920 一致（96B=uuid 噪声） |
| eh-only（EH on，12.0） | 786,744 | 402,408 | **EH 旗标 = -72,260B __text** |
| minos-only（EH off，11.0） | 866,824 | 474,668 | **minos = 0 字节影响** |
| rehearsal（EH on + 11.0） | 786,744 | 402,408 | 落地形态 |

EH 缩 -72,260B 机制（逐函数 diff：166 缩/77 涨/548 不变）：EH on 使 libc++ 头内错误路径改走 out-of-line throw（外部化进 libc++.dylib）并全局重塑 -O3 内联决策（如 `Mac_ghostState` 11,856→6,540；`InitAll` 21,100→23,340）。**这是体积收敛方向正确的一侧**：官方 599,932 __text 也必是 EH on 形态（其 EH 符号为证），大出部分纯为未还原域功能。gcc_except_tab 34,748→28,760 同因（LSDA 编码随 codegen 重排）。

### 3.3 行为门（probe-matrix-v2，pid 650，253 叶）

| 对照 | diff 叶 | 官方自差集外新叶 |
| --- | ---: | --- |
| 官方 A vs B（自噪声） | 1 | —（`G2/captureApp` 快照时变） |
| control vs 官方 A | 2 | 1：`G2/elementAtPoint/[400,300]` |
| eh-only vs 官方 A | 2 | 同上 1（与 control **逐叶同款**） |
| rehearsal(EH+11.0) vs 官方 A | 2 | 同上 1 |
| **落地真产物 vs 官方 A**（官方 D 对照自差仍 1 叶） | 2 | 同上 1（与 control 逐叶同款） |

**净差 0 达成**：三变体与 control 的 diff 叶完全一致 → 旗标改动引入的行为差 = 0。官方 A/B/C 三跑 elementAtPoint 均稳定返回 AXGroup（ownerPid 69852=ZCode 本会话窗口，12:54 起）；control（**未打补丁**）与两变体同返 null → 该叶为**前置存在的跨域缺口**（elementAtPoint 窗口过滤语义，elements/dialog-surfaces 域），非本批回归；历史批次 0-diff 记录时该窗口尚不存在（环境差）。归其域复核。

napi 边界安全性：官方形态=0 用户 catch（§1.3.1）+define 保留，无新增跨 napi 边界 throw 路径；EH on 仅让既有析构/ARC landing pad 变为可达展开——与官方同风险面。

### 3.4 编译告警

control 与 rehearsal 全新 clean build 各 20 条，`diff` 逐字一致（全为已登记家族：unused-function 族/deprecated fullPathForApplication/reorder-ctor/NSWindowDelegate cast 等）。

## 四、验收与落地记录

1. 前置门：官方 sha256 = a468e3b1…（3.18.2）✓（脚本内建）。
2. 演练：apply 1/1 → configure 旗标实核 → make 0 error → EH 符号涌现（clang_call_terminate/cxa_begin_catch/ZSt9terminatev）→ minos 11.0 + mod_init_func 段 → 导出面 136=136（node 直调 diff NONE）。
3. 行为门：§3.3 净差 0。
4. 脚本失败路径：重跑（已应用）exit 2；坏锚 exit 2；baseline 不符 exit 2（本会话逐一实跑）。
5. 落地（2026-11-21 本会话实跑）：
   - `python3 batches/compiler-eh.py` → `applied 1/1 patches`（真 binding.gyp）。
   - `rm -rf build && node-gyp configure` → .target.mk `CFLAGS_CC_Release = -std=c++17 -stdlib=libc++ -fno-rtti`（-fno-exceptions 消失），`-mmacosx-version-min=11.0` ×4。
   - `make ax_native_mac_rebuilt` → **0 error**，产物 786,856B（旧 866,920B，-80KB）。
   - 真产物复核：`t ___clang_call_terminate` + `U ___cxa_begin_catch/__ZSt9terminatev` 涌现；LC_BUILD_VERSION minos 11.0；`__DATA_CONST __mod_init_func` 8B（无 __init_offsets）；otool -L 11 行不变（链接表零改动）。
   - **真产物 `__text` 与演练产物逐字节一致**（otool -s 哈希 `c87808ffb3ba22c7d7cb…`，402,408B 双方同值；余差仅 uuid/时间戳）。
   - 真产物 probe 终验（pid 650）：253 叶，官方 A/D 自差 1（captureApp 快照），真产物 diff 2 / novel 1 = 与 control 同款 `elementAtPoint[400,300]` 前置缺口（§五.5）→ **净差 0**。
   - 告警：control 与 rehearsal 全新 clean build 逐字一致（20=20）；真构建实跑 grep error=0（告警计数以演练/control 双跑为准——同源同旗标，`__text` 已证逐字节一致）。

## 五、残留与登记（如实）

1. **personality 差**（`___objc_` vs 官方 `___gxx_`）：生成器 4 处 `@catch` 所致，切 gxx 需 @catch→@finally 语义改写，归站点域（8557/8535/12500 pip 短泵族、9361 族）；配方=§1.4 t6。
2. **链接表 5 框架差**：Security/QuartzCore/SCK/CoreMedia/CoreVideo，归对应源码域（§1.2，ImageIO autolink 先例可循）。
3. **gcc_except_tab/unwind_info 绝对值差**（28,760/5,752 vs 48,104/8,256）：未还原域功能的 EH 数据自然差，随域收敛。
4. **`__objc_arraydata/arrayobj/intobj` 段缺**：官方用 NSNumber/NSArray 字面量，源码级（他域）。
5. **elementAtPoint[400,300] 前置行为缺口**：§3.3，归 elements/dialog-surfaces 复核（ZCode 自有窗口可见性语义）。
6. **调试格式不可观测**：双方产物均无 DWARF 段，-gdwarf-2 族旗标无法在产物端取证，维持 node-gyp 缺省。
