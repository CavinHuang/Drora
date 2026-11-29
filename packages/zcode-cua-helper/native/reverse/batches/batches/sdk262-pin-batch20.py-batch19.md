# SDK 26.2 钉扎域台账（批次 20，2026-11-22）——sdk262-pin-batch20.py-batch19.md

任务书=迁移施工 3·SDK 26.2 钉扎：binding.gyp 两处 `-isysroot` 实参（:77-78 与
:112-113）由 `<!(xcrun --sdk macosx --show-sdk-path)` 改钉 MacOSX26.2，带存在性
探测（缺席即 fail-fast 显式登记，禁静默回退）；验证链=LC_BUILD_VERSION sdk 双侧
复测对 26.2+全量 probe-matrix-v2 三重+E2E+nmdiff19（canon v2.1）整域重算（账簿
重开登记）+136 导出+生成器 --verify 双文件；byref .NNN 逼近迭代承接在本钉扎
之后。施工域=沙箱 /tmp/batch20-sdkpin（repo 仅写本 .py/.md 两文件）。

## 一、改动面清单（4 op，补丁脚本=batches/batches/sdk262-pin-batch20.py-batch19.py）

| # | 锚 id | 文件 | 改动 |
|---|---|---|---|
| 1 | sdkpin-waitstate-cflags | reverse/binding.gyp :77-78 | OTHER_CFLAGS `-isysroot` 实参：`<!(xcrun --sdk macosx --show-sdk-path)` → 钉扎探测串（下） |
| 2 | sdkpin-rebuilt-cflags | reverse/binding.gyp :112-113 | 同上（主目标编译位） |
| 3 | sdkpin-rebuilt-ldflags | reverse/binding.gyp :118 | **新增** OTHER_LDFLAGS 头位 `"-isysroot", <钉扎探测串>`（链接位——LC_BUILD_VERSION 的真实来源，见 §二机制） |
| 4 | sdkpin-sha-baseline | build-cua-helper-app.mjs :484 | 产物 SHA-256 钉扎 `8faae0a6…e77291` → `8987ccb9…1ce947`（沙箱钉扎重建终次产物）+ 本批轮注 |

钉扎探测串（三处同文；JSON 合法、shell 经 gyp `<!()` 展开实测）：

```
<!(S=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX26.2.sdk; if [ -d \"$S\" ]; then echo \"$S\"; else echo \"FATAL: batch20 SDK pin: MacOSX26.2.sdk missing at $S (no silent fallback; install Xcode 26.2 SDK or revert the pin per batches/batches/sdk262-pin-batch20.py-batch19.md)\" >&2; exit 2; fi)
```

- 探测仅在 `OS=='mac'` 条件块内展开（沿既有 xcrun 展开同位），Windows configure
  不执行该命令（ax_native_win 面不受影响）。
- fail-fast 实测：SDK 路径缺席（MacOSX26.2NOPE 替换试验）→ gyp configure 打印
  FATAL 行并以 `returned exit status 2 while in binding.gyp` 退出 RC=1（本会话
  /tmp/batch20-negtest 实录）；无任何静默回退路径。
- 生成器零触碰：generate-mac-rebuilt.py 与 src/ax_native_mac.mm、
  src/ax_native_mac_waitstate_arc.mm 全程 diff=0（沙箱 --verify 双文件绿，§五）。

## 二、机制定谳与 SDK 在位证据（本会话逐环实测）

1. **SDK 在位**：`/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/
   Developer/SDKs/MacOSX26.2.sdk` 存在（=MacOSX.sdk 符号链接目标），SDKSettings
   CanonicalName=**macosx26.2**（PlistBuddy 实测；任务书在案同值）。CLT 侧
   /Library/Developer/CommandLineTools/SDKs/ 内含 MacOSX26.5.sdk 且 MacOSX.sdk
   →26.5。
2. **混合轨机制**：`xcrun --sdk macosx --show-sdk-path` 现解析至 Xcode 26.2
   （xcode-select -p=/Applications/Xcode.app/Contents/Developer，env -i 复核同值）
   → 编译 -isysroot=26.2（生成 Makefile 实读）。但链接步 LDFLAGS 此前无
   -isysroot：`clang -v -bundle` 实拍驱动行为=`ld … -platform_version macos 26.0.0
   26.5 -syslibroot /Library/Developer/CommandLineTools/SDKs/MacOSX.sdk`——即
   clang 驱动默认链接 SDK=**CLT 26.5**，LC_BUILD_VERSION sdk 由链接轨写入=**26.5**
   （任务书"现解析至 CLT 26.5"的物理真身；基线复测产物同证，见 3）。
   最小复现（/tmp 微实验）：对象带 -isysroot 26.2 编译（对象内 LC sdk=26.2），
   无 -isysroot 链接→bundle sdk=26.5；带 -isysroot 链接→sdk=26.2。
3. **基线复测（本会话沙箱未改形态重建）**：产物 960,776B、LC sdk=**26.5**（与
   repo 产物 8faae0a6 同尺寸同 sdk 字段；sha=d9066471… 异=链接时间戳/adhoc 签名
   已知非确定族，第八十八轮诚实分界②先例）。
4. **钉扎后双侧复测**：官方基准（/Applications，只读）`platform 1/minos 11.0/
   sdk 26.2`；我方钉扎重建产物 `platform 1/minos 11.0/sdk 26.2`——**双侧对
   26.2 达成**。
5. **产物差定位**：钉扎产物 vs repo 基线产物（同 960,776B）cmp 全文件 825 字节位：
   load commands 区 37B（含 LC_BUILD_VERSION sdk 字段 26.5→26.2 及随 LINKEDIT
   位移的 fileoff/size 指针）+ __LINKEDIT 788B（fixups/签名派生），段布局
   __TEXT 589,824B/__LINKEDIT 638,976+321,800 双侧同值；**__text 代码字节零差**、
   `nm -p` 全符号面逐行 diff=0（编译轨恒 26.2，仅链接轨换轨——"SDK 换轨重切分
   实体集"的担忧在本符号面实测为零位移，钉扎的必要性=确定性+xcode-select 漂移
   免疫+LC 对齐官方）。

## 三、度量与账簿重开（canon v2 → v2.1）

- **v2 冻结口径复测**（/tmp/batch15-inventory/nmdiff15.mjs 逐字节拷贝直跑，官方
  只读）：official-only **151 syms/43,372B**、ours-extra **222/61,940B**——与
  台账附记 17（第八十八轮终局）逐字同，基线无漂移。
- **v2.1 口径**（本批立标 nmdiff19.mjs，/tmp/batch20-sdkpin/nmdiff19.mjs，
  9,539B，sha256 `e8817737f024532748e56c821fd55fd6a86c6b8a39f9186e2f638e9a6b929989`；
  基座=nmdiff15 冻结件逐字节，canonM/canonD/demangle/尺寸/过滤链零改，仅追加
  canonV21 后置归一）：①`__GLOBAL__sub_I_*.mm`→族键 `__GLOBAL__sub_I`（常开）；
  ②`--seqnorm` 开关：名尾 `_.<digits>`→`_.N`（双侧 nm 全量扫描 `_\.[0-9]+$`
  仅命中 byref 族：官方 6 枚带编号/我方 0 枚）+ distinct canon 键（族槽位）行。
  断链实证（任务书在案+本会话复核）：官方 ax_macos 系 4 枚（0x522c8/0x5ccfc/
  0x70b9c/0x92954）/我方 ax_native 系 1 枚（0x7233c）。
- **账簿重开登记**：v2.1 对（官方 vs repo 基线产物）= official-only **147/42,200B**、
  ours-extra **221/60,908B**。差分对账（v2→v2.1）：151−147=**4**（=族 4 枚
  568+204+172+228=1,172B）；222−221=**1**（=我方 1 枚 1,032B）。逐名 containment
  实测：exemption-ledger.tsv 151 行中 4 行 `__GLOBAL__sub_I_*`（multiTU 桶）随
  v2.1 出口径面（TSV 存档不改，multiTU 桶有效面 10→6），**其余 147 行逐名在
  missing19.txt 内、无一新增（ADDED=0）**——重开=纯口径面重基线，非产品面位移。
- **钉扎产物整域重算**：v2.1 对（官方 vs 钉扎产物）= **147/42,200B + 221/60,908B
  （与基线产物完全同值）**，faces host-other 52/host-cabi 46/std-template 32/
  napi-template 10/host-focus-input 5/lambda-clone 2——SDK 链接换轨符号面零位移
  的第二源证。
- **--seqnorm 现值（byref 逼近承接基线）**：official-only 逐条目 147 持平、
  distinct canon 键 **142**（byref 6 条收敛 copy_.N/dispose_.N 2 槽，两槽均仍
  缺席）；ours-extra 221/219 槽。逼近轮次以「槽位双侧在位」为族 join 度量，
  逐条目口径维持严格比对（两口径并行报告，nmdiff19 stdout 同帧输出）。

## 四、行为等价验证（全量）

| 门 | 命令/方法（本会话实录） | 结果 |
|---|---|---|
| LC sdk 双侧 | `otool -l <bin> \| grep -A5 LC_BUILD_VERSION` | 官方 26.2 / 我方钉扎 26.2（基线未钉=26.5 在案） |
| probe-matrix-v2 三重 | `node reverse/probe-matrix-v2.mjs <bin> <out> 650`（活靶 Finder pid 650 本机现值；off/base/new × A/B 六跑同刻交替） | **D(new,base)=0 格（A/B 双侧）**；自噪 D(new,new)=D(base,base)=D(off,off)=**全 0 格**；净新增 0（严格态）；对官方差集 6 格（elements 计数/样本×3、window/title、ghostInit×2）逐格=台账附记 17 登记的先在差集，本会话三自噪集全 0 故 ⊆噪判据空转，如实以「逐格=先在差集」登记 |
| 受控 E2E | /tmp/axact-e2e 现役 e2e.mjs 矩阵（批次 9 授权形态存续：自开测试窗 axact-target2+state.log 读回；锁屏兼容通道）K1-K12 × {official(/Applications), base(repo 产物), new(钉扎产物)}+new 二跑自噪 | **ret 12/12 new≡base**；事件流（剥 DUMP 轮询行）**new≡base 12/12 且 new≡official 12/12**；K1/K8 log 差=同产物两跑自噪实证（DUMP 50ms 轮询竞争）；K4 ret {ok:false,error:null} vs 官方 {ok:true} = base 同在的**先在分歧族**（"return" chord 形，非本批引入，移交键盘域台账）；K12 双侧同形 d:false/u:false（锁屏态窗口定向鼠标拒绝面一致） |
| 136 导出 | `node tools/check-ax-native-interface.mjs /tmp/batch20-sdkpin/new/ax_native_mac.node` | 导出面 136 项（预期 136）一致；源码调用点 128 名全可解析，RC=0 |
| 生成器 --verify 双文件 | `python3 generate-mac-rebuilt.py --verify`（沙箱 reverse/） | 双文件 LF 规范化后逐字节一致（1,192,998B+46,093B，136 exports），RC=0 |
| 构建 | `node-gyp configure` + `make -C build ax_native_mac_rebuilt` | RC=0、0 error、24 warning（=第八十八轮既有样式告警数持平）、产物 960,776B |

## 五、沙箱演练（补丁脚本生命周期）

沙箱=/tmp/batch20-sdkpin（cp -R 仓库 reverse；node-addon-api 置沙箱根 node_modules/
——匹配 binding.gyp `../../../../node_modules/node-addon-api` 包含径；node 24.14.0
与 repo 产物同 ABI）。基线构建（未改形态）→ 钉扎补丁 → 重建 → 全验证族。补丁脚本
演练（对 pristine repo 两文件拷贝）：

| 步 | 命令 | 结果 |
|---|---|---|
| 1 | `python3 …sdk262-pin-batch20.py-batch19.py <binding> <buildmjs> --check` | CHECK OK 4 锚唯一，RC=0 |
| 2 | 同（无 --check） | 4 ops applied+binding.gyp JSON 合法性验，RC=0 |
| 3 | `diff` 补丁产物 vs 沙箱已构建 binding.gyp | **逐字节一致**（补丁可精确复现产出已验证产物的构建配置） |
| 4 | 二次应用 | 「已应用」RC=3（哨戒=钉扎串×3+新 sha×1） |
| 5 | 已应用态 --check | RC=0 |
| 6 | build-cua-helper-app.mjs | 新 sha×1/旧 sha×0，`node --check` 语法绿 |
| 7 | 缺省路径（脚本目录运行） | ../../binding.gyp 与 ../../../../build-cua-helper-app.mjs 解析正确，--check RC=0 |
| 8 | fail-fast 负向（MacOSX26.2NOPE 替换+configure） | FATAL 行+`returned exit status 2`，RC=1，无静默回退 |

注：mac 上全量 `node-gyp build` 会继续编 ax_native_win 目标并以 Windows SDK
包含径 shell 语法错退出（既有行为，win 面由 win 机 build-rebuilt.mjs 承担，
批次 18 沙箱同避）；mac 目标直打 `make -C build ax_native_mac_rebuilt` 为本批
命令形态。

## 六、本面承接（byref .NNN 6 枚逼近——钉扎之后进行）

- **次序钉死**：SDK 换轨先行（本批），逼近迭代随后——SDK 轨变化重切实体集的
  风险在本批已实测归零（§二.5/§三），逼近度量自钉扎产物起算不再受轨道漂移
  （xcode-select 切换/CLT 升级不再影响构建）。
- **度量工具**：nmdiff19 `--seqnorm`（§三）——族槽位口径（copy_.N/dispose_.N）
  与逐条目严格口径同帧双报；当前槽位基线=官方 2 槽在位/我方 0（带编号 0 对、
  无编号 1 对已在位消解）。
- **纪律重申**：禁垫假块（byref-batch16 终裁维持——局造 .689 须垫 688 枚 byref=
  强造假块且掀翻全 TU 计数）；逼近=真实 λ/byref 结构发射对齐，非符号注水。
- 逼近施工批独立交付，本批不预支其战果。

## 七、回滚

- isysroot 三处改回 `<!(xcrun --sdk macosx --show-sdk-path)`（编译两处）+ 删
  OTHER_LDFLAGS 头位两行（链接处）即回混合轨：编译 26.2（xcrun 现值）/链接
  clang 驱动默认 CLT 26.5 → LC sdk=26.5 形态（§二.3 基线在案）。
- 一键回滚=`git checkout -- packages/zcode-cua-helper/native/reverse/binding.gyp
  packages/zcode-cua-helper/build-cua-helper-app.mjs`（本批仅触此两文件）+
  重建（sha 常量随回滚复原 8faae0a6…）。
- 账簿回滚=v2.1 停用、回到 nmdiff15 v2 冻结口径（151/43,372B+222/61,940B 基线
  本会话复测在案，可直接续用）。

## 八、诚实分界

1. **E2E 矩阵规模**：任务书先例"E2E 26/26（批次 9 附记 8，键盘 22+鼠标/AX 4）"
   的 26 case 工件已随 /tmp 批次 9 沙箱退场不可复跑；本会话以存续现役受控矩阵
   e2e.mjs（K1-K12：键盘 11+鼠标 1）三方×多轮承接同一授权形态（自开测试窗+
   state.log 读回），全矩阵 new≡base（ret 12/12+事件流 12/12）且事件流三方一致。
   26/26 字面未在本会话重演，如实登记。
2. **K4 先在分歧**：pressKeyToPidVerified("return") 官方 {ok:true} vs 我方
   {ok:false,error:null}——repo 基线产物（第八十八轮终版）同形，非本批引入，
   未在本批处置（键盘 chord 域移交登记）。
3. **--verify 口径**：本批 --verify=生成器双文件门（台账历轮"136 导出/--verify
   双文件绿"同款）；tools/verify-mac-alignment.mjs 全量（.app 重建+LS 发射七段）
   未在本会话运行——其输入含 repo 生产位产物与 sha 门（整合员应用本补丁+重建后
   的终验位），沙箱不可完整复现，登记为整合员终验项。
4. **sha 非确定族**：本批 OP4 钉扎值=施工沙箱终次全量重建产物 sha（8987ccb9…，
   960,776B）；同源两次构建 sha 异、同尺寸=链接时间戳/adhoc 签名已知族（第八十
   八轮诚实分界②+本会话基线复测 d9066471… 三源同证）。整合员终次重建 sha 异时
   以重建值再钉（OP4 同锚），并复跑 136 导出门。
5. **锁屏态环境**：本会话 GUI 会话处锁屏形（AX 树退化/CG 边界伪形 [0,482,500,500]），
   probe/E2E 均在该形态下同刻同靶执行（e2e.mjs 即为此设计的锁屏兼容通道）；E2E
   真窗解析按锁屏形放宽=取 pid 首个 wid≠null CG 条目（绝对坐标不比）。解锁态
   复验不阻断本批（探针三重+事件流三方一致已覆盖行为面）。
6. **未做真实注入面**：除受控测试窗（axact-target2，自开+读回）外未做任何真实
   注入；未碰剪贴板（G4 writeClipboardTextAsync 均为垃圾参 thrown 形态对照）；
   官方基准全程只读。会话内自建测试窗目标已清理（kill），/tmp/axact-e2e 工件
   原样留存供复核。
