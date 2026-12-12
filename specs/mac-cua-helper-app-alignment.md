# macOS CUA Helper .app 构建对齐 Spec（能力 parity 为唯一目标）

用户决策：完整对齐 ZCode 原版官方 macOS CUA 能力，最终从本仓库打出与原版
**能力完全一致**的 `ZCode Computer Use.app`。本 spec 是产物契约、构建规则、
验收口径与豁免边界的唯一权威。

**状态（第二十三轮）**：代码侧全部完成——方法面（原版 63 + paste 超集）、
发射链（token 文件/参数序/env 白名单）、安装链（embeddedBuildId）、打包形态、
CI 守卫均与原版对齐并有测试锚定；遗留仅 §七 两项（均需用户输入）。

对照基线（parity 参照物）：本机官方 **3.14.3** / buildId `pipeline-293504-ab4d5e6b`
（`packages/desktop/resources/cua-helper/` 的 staging 副本，Developer ID 8A5X4JJ39T 签名）。
第五十一轮（2026-09-26）从 3.11.2/89817f5b 升级：官方 3.14.3 发行物本机可得后全量对账——
broker 方法面零变化（strings 裸 token 差集为空，63+1 方法表仍现行）；原生 addon 纯增量
117→125 导出（新增 parentProcessPid / responsibleProcessPid / peerCodeSigningSummary /
setCpsActivationDisabled / pasteboard provided-paste 四件套，全部为官方 payload 可选守卫
消费，本仓 payload 不调用）；随包常量线 `qc="3.14.3"` / `WC="pipeline-293504-ab4d5e6b"`
（第五十一轮按本机官方 3.14.3 实测值更新，旧值 3.14.0/291084 为无产物可证的中间线）。
payload 内部演进差（zod 校验升级、captureApp 启动 settle 链、provided-paste 接线、
peer 验证原语硬门槛化）如实入档为后续还原项，方法面不受影响。

> **参照物现状（2026-11-26 勘正）**：上段 3.14.3 口径已过时——staging 副本实为
> **3.17.2** / `pipeline-326130-a2d1ba73`（二进制 sha256 `36ba7e60…cad2b`），
> `/Applications/ZCode.app` 随包 Helper 为 **4.0.0** / `pipeline-347905-3bc8a247`
> （二进制 sha256 `df1923cb…2b97`，`/Applications/ZCode.app/Contents/Resources/cua-helper/
> ZCode Computer Use.app`）。两者 JS 载荷逐模块对照只差两处（`electronPermissionHints`
> 的权限提示文案语言、内嵌版本号；2026-11-26 实测，方法见 §九），**§四.3 双 broker parity
> 的设计以 4.0.0 为行为锚**，下文官方证据的 SEA 字节偏移均指该二进制；staging 副本
> 保留作安装链与字节对账参照。

> **基线改向（2026-12-10，分歧台账 110）**：现行对照基线是官方 **4.2.0**（mac `ax_native.node`
> sha256 `724caf2b…d9f`、Helper sha256 `a7260eff…67b` / `pipeline-364708-f472766a`），参照物与重钉范围见 §十一。
> 上段与 §九 里的 4.0.0 哈希和 SEA 偏移是当时实测的记录，原文保留。

## 一、能力一致的定义（分层）

| 层                        | 一致口径                                                                                                                                                                                                                           | 依据                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 原生层（ax_native）       | **钉扎自建产物（裁定①，2026-11-09 改口）**：`native/ax_native_mac.node` 为达标换装后的自建 addon（SHA-256 钉扎于 build 脚本），构建产物 `Resources/ax_native.node` 与之字节一致；早期“复用原版二进制/字节级官方一致”口径随换装作废 | 136 导出面（自建产物对官方 3.17.2 parity，manifest 第七十二轮；历史 117→125 为官方 3.11.2/3.14.3 对账线，随裁定①换装作废）+ `check-ax-native-interface` |
| TS payload（helper 主体） | **行为一致**：`src/helper-sea-entry.ts` → helperMain 的还原实现，经双 broker 对比验收（见第四节）                                                                                                                                  | 复原清单 + 本 spec 新增 mac parity 工具  |
| App 形态                  | **结构一致**：Node SEA 单可执行 + `Resources/ax_native.node` + Info.plist 键集与原版相同（值允许按构建身份不同）                                                                                                                   | 构建脚本                                 |
| 签名身份                  | **允许不同**：dev 构建 ad-hoc；发布构建用自有 Developer ID + 公证。签名身份不同必然导致 TCC 授权主体不同，属产品决策而非能力差异                                                                                                   | —                                        |

## 二、产物契约（构建输出 `dist-cua-helper/Drora Computer Use.app`）

> **2026-09-28 身份改名（specs/drora-rename.md 修订）**：Helper 的 app 名/display/
> bundle id 自本日起 Drora 化——`Drora Computer Use.app`、`dev.drora.cua-helper`
> （dev 变体 `dev.drora.cua-helper.dev`）。下文历史条目中的 `ZCode Computer Use`/
> `dev.zcode.cua-helper` 字样凡指「我方 Helper 身份」处均按新名读；凡指「官方
> 参照副本 / launcher 门官方锚（dev.zcode.app + 8A5X4JJ39T）」处保留原名不动。
> TCC 授权主体随 bundle id 变更一次性重置（发布前执行）。

1. `Contents/MacOS/ZCode Computer Use`：以骨架（优先级：`NODE_SEA_SKELETON` env →
   仓库 staging 的原版可执行 → 本机 node）注入 SEA blob（`helper.cjs`，esbuild
   CJS/minify/target node24，external `sharp`/`koffi`/`ax_native.node`）。
   - 全新 node 骨架必须熔丝：postject 追加
     `--sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`；
     复用原版 helper 可执行作骨架时已熔丝，不得重复传参（postject 对已含
     NODE_SEA 段的骨架用 `--overwrite`）。
   - arm64 注入后必须重签（ad-hoc 兜底已存在；`CODESIGN_IDENTITY` 时深签整包）。
2. `Contents/Resources/ax_native.node`：darwin 一律取 `native/ax_native_mac.node`
   （历史 bug：脚本曾引用不存在的 `native/ax_native.node`，win32 路径不变）。
3. `Contents/Resources/node_modules`：**staging 官方 seed**（第十四轮按用户裁定
   改齐原版打包形态；此前曾裁定不装）。来源：官方 staging 副本
   （desktop/resources/cua-helper）的 Resources/node_modules（darwin sharp
   四件套，≈16MB），`ditto` 保元数据拷入；副本缺失时跳过并告警。
   功能注记（如实）：helper 内 sharp 唯一消费者是 linuxWindowCapture
   （`process.platform === "linux"` 平台门），SEA require 解析链
   （`Contents/MacOS` 向上）不含 `Contents/Resources` 子目录基，
   load-sharp 各解析基（原版 mac 4 基 / win32 0.5.13 五基，均无 Resources）
   也不可达——mac 上为非功能资产，staging 属打包形态对齐而非能力项。
   load-sharp 基差异为官方两产物线演进差（win32 0.5.13 字节在仓可证），
   helper src 保持与 win32 官方一致的 5 基形态，不回退。
4. `Contents/Info.plist`：键集与原版一致；值规则——
   - `CFBundleShortVersionString`/`CFBundleVersion`：env `CUA_HELPER_VERSION`，缺省
     `3.14.3`（parity 基线，第五十一轮随官方现行线升级）；
   - `ZCodeCUAHelperBuildId`：env `CUA_HELPER_BUILD_ID`，缺省 `local-dev`；
   - `CFBundleIdentifier` 恒 `dev.zcode.cua-helper`（校验链白名单成员，不改）；
   - `LSUIElement` true、`NSAppleEventsUsageDescription` 与原版逐字一致。
5. 失败语义：addon / 骨架缺失、SEA blob 超出骨架段容量即构建失败（不降级、不静默跳过）。

## 三、构建命令

```
pnpm --filter @drora/drora-cua-helper-runtime build:darwin-app
```

## 四、验收（全部执行、报告真实结果）

1. **溯源冒烟**：产物二进制跑 `--cua-helper-provenance-smoke`，退出码 0，输出
   arch/modules/version/bundleId 与 Info.plist 一致。
2. **原生接口**：`tools/probe-ax-native.mjs <产物>/Contents/Resources/ax_native.node`
   → `exports: 136 PROBE OK`；`tools/check-ax-native-interface.mjs` 双向无漂移
   （期望清单 `tools/ax-native-expected.txt` 第七十二轮随自建产物同步至 136 面，
   历史官方 3.14.3 线为 125 面）；构建期钉扎 SHA-256
   （`build-cua-helper-app.mjs`，裁定①后基线=自建产物而非官方字节，重跑
   generate-mac-rebuilt.py 须同步基线常量或 `CUA_NATIVE_ADDON_SHA256` 审计覆盖）。
   **原生链接完整性**（2026-11-24 增）：`tools/check-native-link-integrity.mjs <产物>`
   → 内部未定义符号数为 0。口径：`nm -m` 里标 `(dynamically looked up)` 且以 `__Z`
   开头的符号即违规——node addon 以 `-undefined dynamic_lookup` 链接，声明与定义不一致
   （参数类型不同致名修饰不同、或只有前向声明）会被静默放行，运行时调地址 0 崩溃
   （行为矩阵实测抓到 dragToPid 合法调用与后台会话 mouseUp 两条，根因与修复见
   `native/reverse/batches/link25-batch25.md`）；系统符号（CA*/Sec*/TIS* 等）属正常
   形态不计。分类器回归：`test/native-link-integrity.mjs`。
2b. **ax_native 行为矩阵**（2026-11-24 批次 24–25 起作为行为级差距发现与验收口径；
   `native/reverse/parity/parity-matrix.mjs`，台账 `native/reverse/parity/parity-findings.md`）：
   - 方法：官方与我方各一个宿主进程（一进程一 addon），锁步执行同一用例；差异用例自动做
     换序复跑 + 官方-官方 / 我方-我方自噪音。判级含义：`same`；`timing` = 两侧各自确定性、
     彼此只差 dt（**是确定性节拍差，不是抖动，必须查**）；`stable` = 三重复核后仍在；
     `order-sensitive` = 换序后消失（多为首跑效应）；`noisy` = 至少一侧自噪音不为 exact。
   - 分层：A 参数电池（136 导出全位置类型突变；副作用导出走契约表 + hostile 池，只测校验面）、
     R 真实读链、B 受控注入（以自建测试靶的事件日志为观测面，证据带测试靶原始事件日志
     ——键日志只记 keyDown/keyUp，看不见修饰键事件）、C 显示面（窗口服务器视图 + 按窗口号截图）。
   - 两个状态维度：授权态，以及 `--untrusted`（两侧宿主经 lldb 启动、拿不到辅助功能信任；
     我方须用干跑沙箱构建，全局投递在链接期被拦截只记日志）。`promptTrust` /
     `requestScreenCaptureAccess` / `pasteboardBeginProvidedPaste` 不进矩阵。
   - 何时不跑：B 层用例默认要求诱饵靶在前台、部分用例会短暂激活目标，机器有人用时不开跑
     （`--min-idle N`：按 `HIDIdleTime` 等空闲，逐例再判；矩阵自己发的合成 HID 事件不计）。
     键盘层的重叠语义用死 pid 序列探针覆盖（不碰任何窗口）。
   - 每个补丁的官方证据（反汇编地址）、修前实测、复测数字在 `native/reverse/batches/*.md`。
3. **Helper 动态对照（`tools/parity-helper-wire.mjs`，2026-12-01 落地，台账 96）**：
   **状态：静态段（2026-11-30，台账 94：`tools/parity-helper-js.mjs` + 基线，runner 第 5b 段阻断）与
   动态段（runner 第 6 段阻断）都已落地**。旧 harness `tools/parity-mac-helper.mjs`（token-file 配方、
   3.11.2 行为锚，2026-11-25 实跑 4 MATCH / 96 DIFF 均为口径漂移）已删除。
   **动态段的可达边界**：官方 4.0.0 Helper SEA 的 peer 门只放行 Team `8A5X4JJ39T` 签名、且责任进程同样
   签名的对端——未签名的测试进程无法质询它，这是发行形态硬边界，不是本仓能对齐的差异。因此动态段分两段：
   - **段 A 启动门对照（两侧都跑）**：官方 Helper 与本仓产物用同一条产品发射向量拉起
     （`--socket <每实例独立>` `--version <plist>` `--expected-app-bundle-path <app>` `--exit-log <文件>`
     `--launcher-pid 1`），两侧都必须 exit 2、stderr 文案（品牌归一）与 exit-log JSONL 形态
     （timestamp／level／event／module／pid／message）一致。
   - **段 B wire 矩阵（只跑本仓 Helper）**：本仓产物须是产品分发 profile（`CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`），
     逃生旗才放行未签名进程。期望值**从官方 SEA 载荷解析**（`tools/parity-helper-js.mjs` 的切段），不是手写：
     `brokerProtocol.js` 的 `parseRequestLine` 5 条 `invalid_request` 文案、`CUA_BROKER_IPC_VERSION`（v3）、
     `brokerServer.js` 的 `version_mismatch`／`not_authorized` 文案、`broker/types.js` 的 `BROKER_METHODS`
     （43 项）。场景：D2 认证前 `broker_info`；D3 协议层（非法 JSON／标量／数组／坏 id／空 method／params 数组／
     `ping`／`clientApiVersion` 超前／未知方法）；D4 方法表（只读 31 项空参逐一应答，无一「未知方法」；
     有副作用／阻塞的 12 项不发）；D7 未认证 `controller_takeover` 被拒。
   只读安全面，不注入输入、不激活应用、不弹 TCC。本机没有官方发行包时段 A 记 SKIP、段 B 用回退期望值冒烟。
   下文「运行前提（Team 签名运行时）」一段是 2026-11-26 设计稿的原始推理，保留作历史：经 2026-12-01 实测，
   `ELECTRON_RUN_AS_NODE=1` 经 `/Applications/ZCode.app/Contents/MacOS/ZCode` 重入可行（Node 24.21），但本会话
   不在 ZCode 桌面进程树内，责任进程签名门仍拒——所以官方侧 wire 面确实不可达。
   只读安全面，不注入输入、不激活应用。两段，缺前提的段显式跳过、不计入通过：

   - **静态段（载荷模块级对照，2026-11-26 新增；2026-11-30 落地）**：官方 Helper SEA 的 JS 载荷
     未压缩可读（带 `// packages/zcode-cua/dist/<模块>.js` 模块注释，行内注释保留），工具
     `tools/parity-helper-js.mjs` 用与 `build-cua-helper-app.mjs` 相同的 esbuild 选项把我方入口
     打成非压缩 bundle，按模块做**规范化 token 对照**：两侧片段经同一 esbuild 打印器重印后切
     token；归一项只有品牌词（ZCode↔Drora）、esbuild 作用域改名序号（`error62`→`error`，仅当
     基名在全文出现）、`import_node_process.default`→`process`、数字字面量按数值。判级 `EQUAL` /
     `REORDER`（token 多重集相同、仅顺序不同）/ `DIFF` / `ONLY-IN`。第三方依赖模块
     （`node_modules/*`）只报不计。本机没有官方发行包时打印 `[SKIP]` 并以 0 退出（CI 无此前提，
     runner 记跳过、不计入通过）。
     非 `EQUAL` 模块必须登记在基线 `tools/parity-helper-js-baseline.json`（类别：
     `intentional`＝本 spec 已记的有意分歧、`win32-pending`＝Windows 专属面待 W 系列、
     `build-profile`＝构建期常量折叠差、`packaging`＝发行/开发态装配差、
     `pending-ruling`＝待用户裁定），且其差异 hunk 集指纹必须与基线一致——**上游更新或
     本仓改动带来的任何新差异都会失败并打印新 hunk**；基线条目变 `EQUAL` 也失败（提示清理）。
     基线更新走 `--update-baseline`，须人工复核新 hunk 后入库。
   - **动态段（wire 行为对照）**：两侧用**同一条产品发射向量**各拉起一个 Helper——
     `--socket <每实例独立>` `--version <plist 版本>` `--expected-app-bundle-path <app>`
     `--exit-log <文件>` `--launcher-pid <进程树里的桌面主进程>` `--ghost-cursor-overlay`
     `--pip-mode`，不带任何 local-dev 逃生参数。场景：D1 身份声明握手（`authenticate`
     变体 ×6 + `broker_info`）；D2 认证前业务方法（官方连接建立即 `authenticated:true`，
     `list_applications` 先于 `authenticate` 须放行）；D3 协议层（非法 JSON / 非对象 / 坏 id /
     空 method / params 数组 / `ping` / `clientApiVersion` 超前 / 未知方法）；D4 43 方法表
     逐方法空参（排除有副作用或阻塞的 `request_access`、`controller_takeover`、
     `controller_stop`、`paste`、`prevent_activation`、`reenable_activation`）；D5 参数校验
     矩阵；D6 controller 生命周期；D7 fail-closed（未签名对端被拒、`--launcher-pid 1` 拒启）。
     逐条要求 `MATCH`：比对 `ok` / `error.code` / `error.message` / 结果键集，归一只限
     动态字段（pid、socket、连接 id）与**构建身份**（bundle id、display name、版本、安装
     路径、签名、`authorization_subject`，spec §一「签名身份允许不同」）与临时目录。
     **TCC 态是环境前提不是代码差异**：先读两侧 `supports_accessibility` /
     `screen_capture_status`，不一致时依赖授权的方法记 `SKIP(TCC-MISMATCH)`，不判 DIFF。
   - **运行前提（Team 签名运行时）**：R10 起两侧 Helper 的 peer 门只放行 Team
     `8A5X4JJ39T` 签名、且责任进程同样签名的对端，未签名的 node 无法质询任何一侧。
     harness 发现 `/Applications/ZCode.app/Contents/MacOS/ZCode` 且自身不在其中时，以
     `ELECTRON_RUN_AS_NODE=1` 经该可执行（RunAsNode 熔丝开启＝Team 签名的 Node 运行时）
     重入自身；重入后仍被拒（不在 ZCode 桌面进程树内）则动态段跳过并打印原因。CI 无此
     前提，动态段恒跳过；静态段不依赖它。
   - **场景零（addon 溯源）**：产物 `Resources/ax_native.node` 与定版
     `native/ax_native_mac.node` 逐字节一致（与 §四.5「addon 溯源门」同口径；官方 SHA
     只作参照行打印）。
4. **安装验收**：
   - release 链（embeddedBuildId 接线后为主路径）：桌面包装层读 bundled
     Info.plist 身份 → `createCuaHelperInstaller` 装入临时 `ZCODE_HOME`，
     `verificationMode:"release"`/`releaseEligible:true`/meta 全对/幂等
     （`packages/zcode-cua/test/embedded-build-id.mjs`）。验收对象是我方构建产物
     `dist-cua-helper/Drora Computer Use.app`（与该测试的缺省一致）；官方 staging 副本
     保留官方身份，不作安装对象（2026-09-28 修订，见该测试头注释）。runner 此前一直
     误传 staging（bundle id 恒异必败），2026-11-25 勘正；
   - dev 链（`ZCODE_CUA_HELPER_ALLOW_UNSIGNED_LOCAL`）：自建 adhoc 产物走
     `local_dev_unsigned`，为无官方签名产物时的开发路径。
   - 身份变体跟随（2026-11-19 门禁修复）：`dist-cua-helper/Drora Computer
     Use.app`（gitignored 共享产物位）的身份随最后一次构建链漂移——打包链
     （prepare:cua-helper）恒 stable `dev.drora.cua-helper`；dev-desktop 链
     （ee04bea14 起）以 `CUA_HELPER_BUNDLE_ID_OVERRIDE` 产出 `.dev` 完整身份
     并覆写同一路径。embedded-build-id 验收因此不钉扎产物口味：读产物实际
     `CFBundleIdentifier`，仅接受 Drora 双身份（`HELPER_BUNDLE_ID` /
     `DEV_CUA_HELPER_BUNDLE_ID`，broker/helperConstants 单一出处），安装期望
     随实际身份构造——stable 走 production env，`.dev` 走 dev runtime env +
     `ZCODE_CUA_HELPER_BUNDLE_ID` 覆盖（`Nh()` 唯一 env 通道）。mac-launch-contract
     同理：broker_info 自报 `bundle_id` 断言改为「等于产物 plist 身份且属 Drora 双
     身份」——既容忍 `.dev` 口味，也持续锁住 ee04bea14 修复的「plist 与 SEA 常量
     三处同源」不变量（混身份产物会硬失败）。
5. **一键 runner**：`pnpm --filter @drora/drora-cua-helper-runtime verify:mac`
   （`--fast` 跳过重建）串行执行本节全部验收；`tools/verify-mac-alignment.mjs`
   任一段失败非零退出，官方 staging 资产缺席段自动跳过。段序（2026-11-26 修订）：
   构建 → 溯源冒烟 → 接口探针 / 双向漂移 / 链接完整性 → **addon 溯源门** → 安装链
   （embeddedBuildId，对象=我方构建产物）→ 发射契约（E2E 段靠路线 A 的同 uid 逃生口接入，
   CI 置 `MAC_LAUNCH_CONTRACT_E2E=0` 只跑离线段）→ **Helper JS 静态对照**（2026-11-30 起为第 5b
   段、阻断：`tools/parity-helper-js.mjs`，只打印汇总行；无官方发行包时记跳过）→ **双 broker
   动态段**（§四.3 的重写落地后回到阻断路径：无 Team 签名运行时前提时跳过；落地前 runner 仍
   跳过该段并打印原因）。跳过段逐条打印原因、在末行计数，不计入通过。
   - **构建 profile**（2026-11-25 勘正）：runner 的构建步骤按产品分发 profile构建——
     `CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`，与 `packages/desktop/scripts/prepare-cua-helper.mjs`
     的缺省一致（路线 A 恒折叠）。裸 `build:darwin-app` 产出的是不发布的严格 profile，发射契约
     E2E 对它必败（helper 日志 `verifyPeer: peer is not signed by an allowed Team; rejecting`，
     测试侧表现为 exchange timeout）；此前 runner 一直裸构建。
   - **addon 溯源门**：产物 `Resources/ax_native.node` 必须与定版产物
     `native/ax_native_mac.node` 逐字节一致——校验的是「构建链原样打包了已验收的定版
     addon」。旧口径「与官方 staging 副本逐字节一致」随裁定①自建换装作废（§二 原生
     层），但 runner 一直没改，自第七十二轮起恒失败；官方参照物的 SHA 只作参照行打印，
     不判。

## 五、边界与豁免

- `packages/zcode-cua-helper`、`packages/zcode-cua` 为还原权威区（见
  `specs/drora-rename.md` 豁免 2）：**行为对齐类改动允许进入 `src/`**（方法表
  重放、发射链 token 模式等，逐轮入档 manifest 第 10–21 轮），但必须以官方
  blob/asar 雕刻为底稿并注明证据坐标；纯品牌改名（ZCode→Drora）沿用
  `specs/drora-rename.md` 豁免语义。`load-sharp` 此前经审计保持 5 基形态（两产物线演进差，
  见 §二.3）；**2026-11-30 勘正**：官方 4.0.0 mac Helper SEA 的 `load-sharp` 也是 5 基，演进差已
  消失，我方解析基集合与官方相同。余下唯一差异是官方 bundle 多一行
  `var import_meta = { url: require("url").pathToFileURL(process.execPath).href }`——esbuild 任何
  版本都不生成这行（0.14–0.25 源码核对），是官方构建管线注入的垫片；我方源码写
  `import.meta.url`（SEA 下经第三基 `__filename` 落到同一文件，解析目录相同），照抄 `require`
  字面量会让 tsc 直出的 ESM dist 在模块求值时 `ReferenceError`。该项登记在基线
  `build-profile`（§九续），**仍然不得"顺手改齐"**。
- 不改 TeamID 钉扎（`8A5X4JJ39T`）、bundle id 白名单。`qc`/`WC` 常量第五十一轮解禁并
  按本机官方 3.14.3 实测值更新（此前禁改因官方 3.14 线本机不可得、无法验证；现产物
  在机，`/Applications/ZCode.app` 随包 Helper Info.plist 即为权威值源）。

## 六、embeddedBuildId 接线（第十二轮实现项）

上游语义：桌面发布构建把自己的 Helper build id **内嵌**在安装期望里，使
"bundled .app 是什么 build" 与 "安装校验期望什么 build" 恒等。开源还原版此线
断裂（三处），行为修复如下；所有权与失败语义：

- **所有者**：桌面 main 进程的 installer 包装层（desktopCuaHelperInstaller）
  是 bundled Helper 身份的唯一读取点；zcode-cua 的 `qu()` 负责把
  `embeddedBuildId`/`version` 透传进默认 plan。第五十五轮补两条：
  main 经 host env（`DRORA_CUA_HELPER_EMBEDDED_BUILD_ID/_VERSION`）把同一身份
  下发给 host 托管安装器（services readEmbeddedCuaHelperBuildIdentityFromEnv），
  host 侧不再回落 WC；`qu()` 同时透传 `allowUnsignedDistribution`（路线 A
  放行此前被静默丢弃，自第 33 轮起从未接通）。授权引导的身份四元组解析
  （resolveHelperPermissionSubjectIdentity）由恒抛桩恢复为 Info.plist 真身。
- **读取方式**：installer 创建时对 bundledAppPath 执行
  `plutil -extract <key> raw`（darwin + 打包态 + bundled 路径存在才读）；
  读取失败/键缺失 → 字段缺省 → 回退既有 `WC` 钉扎（不阻断安装，最坏退回
  现状）。不缓存、不在 renderer、不走 IPC。
- **`qu()` 透传**：默认 plan 构造补 `embeddedBuildId`/`version` 两个入参；
  显式 `plan` 注入路径不受影响。
- **`Oie()` dev 覆盖死代码修复**：`t.trim() || n` → `n || t.trim()`——
  dev runtime（`bn()` 为真）下 env 覆盖优先生效；打包态 `bn()` 恒假，
  行为与原版发行构建逐字一致（原版把 dev 常量折叠为 false，env 本就不可达）。
- **验收**：桌面包装层对官方 staging .app（3.11.2/277386）走 release 校验链
  安装到临时 `ZCODE_HOME`：`verificationMode:"release"`、`releaseEligible:true`、
  `meta.buildId === pipeline-277386-89817f5b`、幂等重装；测试落
  `packages/zcode-cua/test/embedded-build-id.mjs`。
- **不做**：TeamID 钉扎改集合、`qc="3.14.0"` 常量变更（bundled 源跳过版本
  比对，`qc` 仅影响 meta.version 展示，现由真实版本注入覆盖）。

## 七、遗留决策（已向用户报告，未获批不动）

0. **helper 安装根的家目录约定分裂（第二十九轮已按方案 A 实施并落库）**：
   - 安装侧（zcode-cua 豁免区，还原原版语义）：`ZCODE_HOME || ~/.zcode` + `computer-use`；
   - 查找侧（services standalone，Drora 改名形态）：`DRORA_HOME || ~/.drora` + `computer-use`；
   - 桥接：不存在（桌面/服务无人设 `ZCODE_HOME`，zcode-cua 不读 `DRORA_HOME`）。
     净效果：托管路径自洽（装 ~/.zcode、从 ~/.zcode 启动），但与官方 ZCode
     **同根共存**（互相覆盖/构建 ID 冲突隐患）；设置页 standalone 路径枚举
     ~/.drora 永远落空 → 静默失败退化。
     实施记录：方案 A（env 路由）——desktop main 于 fork host 进程时注入
     `ZCODE_HOME=DRORA_HOME||~/.drora`（darwin only），豁免区零改动；
     安装根 ~/.drora/computer-use 与 standalone 枚举对齐，并与官方 ZCode
     的 ~/.zcode 隔离（共存冲突隐患消除）。commit 7952bba。

0a. **无签名分发 profile（用户选定分发路线：ad-hoc + 首次放行；第三十三轮实施）**：
用户明确无 Developer ID，选定 ad-hoc + 放行脚本分发。实现三处构建期折叠
（全部 default-off，默认构建语义与原版严格链一致）：

- helper SEA：`CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1` 折叠
  `allowUnsignedLauncherLocalDev=true`（接受
  `--allow-unsigned-launcher-local-dev`，跳过 launcher 签名验证）；
- 构建签名步骤：exe 与 .app bundle 均以
  `--identifier dev.zcode.cua-helper` ad-hoc 签名——修复路径派生标识
  （`ZCode Computer Use-<hash>`）导致
  `isCuaHelperBundleId(code_signing_identifier)` 恒假的拦截；
- 桌面/host/安装器：`DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1`
  （经 dmg 的 LSEnvironment 注入，LaunchServices 发射链与子进程继承）
  → 安装器走 `allowUnsignedDistribution`（local_dev_unsigned 校验）、
  host launcher 传 `--allow-unsigned-launcher-local-dev`。
  安全姿态（如实）：helper 由 token 文件 + peer 祖先链验证守护；放弃的是
  "launcher/helper 必须官方 Developer ID 签名" 的身份链（无 ID 分发的必然代价）。
  正式签名身份到位后：移除三个 env/键即回到严格链。
  用户侧步骤：dmg 安装 → 首次打开右键放行 → 系统设置授予
  辅助功能 + 屏幕录制（ad-hoc 授权绑定 cdhash，更新后需重授）。
- **第四轮缺口收口（第五十轮）——两处路线 A 断链**：
  a. **打包接线**：发布构建此前仅在 `resources/cua-helper`（官方签名 staging
  副本，gitignored）存在时才 staging，干净检出/CI 静默产出"无 Helper 包"
  （官方发行物恒带）。新增 `prepare:cua-helper`（desktop build 链，darwin
  target 专属）：**恒**自建 `build:darwin-app` 并 ditto staging 至
  `bundled-cua-helper/`（electron-builder 源，gitignored）。官方副本只作
  parity 参照物与 node_modules 种源，**不入包**——其 launcher 门钉死
  `dev.zcode.app` + TeamID `8A5X4JJ39T`，Drora（dev.drora.app）无论
  ad-hoc 还是自有 Developer ID 都永远无法拉起它。折叠：路线 A **默认恒**
  注入 `CUA_HELPER_ALLOW_UNSIGNED_LAUNCHER=1`（自签名签名构建同属路线 A，
  §七.2 2026-09-27 部分裁定——launcher 严格门锚官方 Developer ID，自签名
  无法满足，按 `ZCODE_ENABLE_MAC_SIGN` 关折叠会让签名包 Helper 恒拒启）；
  仅 `DRORA_CUA_HELPER_STRICT_CHAIN=1`（Developer ID 落地 + §七.3 v2
  整体还原时）不折叠。buildId 取 `drora-<desktop 版本>`。
  构建失败即失败，不降级出"无 Helper 包"；构建经当前 node 直跑（pnpm
  --filter 会被 volta shim 解析到项目钉扎外 node，SEA 骨架守卫需同 ABI）。
  b. **host live 进程验证分发门**：`helper-host` 对已启动 Helper 的
  codesign 复核（`vse` requirement 构造）此前只认 dev 线
  （`allowAdHocLocalDev && bundle id === dev.zcode.cua-helper.dev`）或
  严格 TeamID 锚——adhoc 包的自建 Helper（产品 id、无证书链）在生产环境
  必被"live process identity verification failed"杀掉。补
  `adhocDistribution` 判定（`!Ps(env) && DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1`）：
  该门下 adhoc 复核放宽为 `identifier "dev.zcode.cua-helper"`（无 cert
  anchor）；dev 线与严格线语义不变。
  c. **陈旧安装副本替换**：既有安装副本（如手拷官方 Helper）与 bundled
  payload 不一致时（`Hie` 字节比对 / buildId 期望失配），安装器按
  "not usable, reinstalling" 从 bundled 自建产物重装——路由 A 包携带的
  自建 Helper 会自动覆盖历史手拷官方副本（官方副本对 ad-hoc launcher
  恒拒启，不可继续使用）。
  验收：`packages/zcode-cua/test/adhoc-distribution-profile.mjs`——vse 三分支
  requirement 单测 + 生产形态 E2E（NODE_ENV=production、无 dev env、
  `DRORA_CUA_HELPER_ADHOC_DISTRIBUTION=1`，CuaHelperHost 全链
  launch→health→live verify→permission_status，对照组严格门 fail-closed）。

1. （第五十一轮已闭合）版本线钉扎已随本机官方 3.14.3 产物对账升级为
   `qc=3.14.3`/`WC=293504`；下载通道期望与现行官方线一致。
2. 自有 Developer ID + 公证的发布签名身份（含 TCC 重新授权成本）。
   **2026-09-27 部分裁定**：用户选定自签名证书作为桌面 app 主体的过渡发布
   身份（解 Squirrel 自动更新链 + 主 app TCC 持久化，见
   specs/update-feed-github.md「macOS 发布签名身份」）。本 spec 的严格链
   不因此恢复：CUA Helper 的 launcher 门锚定官方 Developer ID +
   TeamID `8A5X4JJ39T`，自签名证书无法满足，路线 A（§七.0a）保持不变；
   Developer ID 仍为待定终态（届时按 §七.3 整体还原 v2 五面）。
3. **官方 3.14.3 CUA 认证模型 v2 代际（第五十一/五十二轮定性，行为 delta 待
   签名身份裁定）**：官方 3.14.3 对 3.11.2 的认证/发射模型做了整体换代，五个
   面一体：
   - **token 文件链整体移除**：launcher 发射向量不再携带
     `--token-file`/`--presentation-token-file`（asar out/host 实证
     tokenFile/randomBytes(32)/writeOneShot 全为 0）；host 不再铸造 token。
   - **helper 启动门同步放宽**：官方 3.14.3 helper 无 `--token-file` 即可启动
     （3.11.2 拒启"requires a launcher-minted --token-file"）；token 门被原生
     peer 门取代。
   - **连接级 peer 收紧**：broker 对连接 peer 做原生码签名校验
     （peerCodeSigningSummary/parentProcessPid 新原语；实测
     `peer verification failed`——无签名进程即使 token 合法、位于受信 launcher
     后代链上也一律拒答）。
   - **客户端协议 v2 + 双向互验**：authenticate 恒携 `clientApiVersion:2`（无
     token）；客户端新增 `peerChecker/verifySocketPeer` 反向验证 broker peer。
   - **发射参数增删**：新增 `--permission-broker-socket`（preflight 模式引用主
     broker）；launcher 未签名放行门收为纯 dev runtime（官方产品态永不放行）。
     本仓 host/payload 保持 3.11.2 模型（token + 祖先链 + 同 UID 外部 peer 需
     dev 门）——模型内部自洽（发射契约/双轨 parity/生产 E2E 全绿锚定），且照搬
     v2 会拒掉路线 A 的 ad-hoc 桌面宿主自身（客户端进程无官方签名）。跟随换代的
     前置条件是 §七.2 签名身份落地（届时需整体还原 v2 五面，非单点）。
     已验证 3.14.3 与本仓一致的面（第五十二轮正向确认）：live 复核 requirement
     构造逐字一致；安装链结构一致（variant/meta/verificationMode/
     releaseEligible/install-lock）；getStatus 形状一致（字段/语义/idle 文案）；
     发射参数主干一致（除上述 token 两参移除与新 preflight 参数）。
     parity 影响：双 broker 行为对比锚定 3.11.2（官方最后一个可质询版本），
     3.14.3 作为形态锚（字节/版本/启动门），见 manifest 第五十一轮双轨基线。

## 八、payload 行为演进残差（第六十四轮修正；第六十三轮编目方法学错误已纠正）

> **第六十三轮勘误**：彼时 diff 的是官方 3.11.2 vs 官方 3.14.3，并假设我方
> payload=3.11.2 纯重放——错。我方还原 payload 早已吸收后续线行为（paste 超集
> 自早期轮次有档；settle 链/窗口语义/诊断通道均在源码与产物中实证存在）。
> 第六十四轮改为**我方产物 strings vs 官方 3.14.3 直接比对**，真实残差如下。

原 A/B 级五项（settle 链/窗口 onscreen+subrole/minimized/event 前台约束/
provided-paste）经逐标记验证（源码 grep + 产物 strings）**全部已在**。

**真实残差终稿（第六十五轮逐项定性完成）**：比对方法学四级递进（整行 diff →
字面量抽取 → 换行切分伪影识别 → **token 级比对**）后，此前 2147 行/212 字面量
的"残差"全部判定为比对伪影（两套 minify 产物的格式差 + strings(1) 换行切分）。
token 级逐家族核验：frame 派发守卫全变体（geometry changed/does not match
frame/live pixel owner/expired before dispatch/closed-moved-changed owner/
stable bundle identity/different live windows）两侧 1/1 齐备；输入上限校验
（UTF-16 units/key chord/click count/action_sent 语义）两侧等价；隐私提示/
覆盖窗口跳过/AX set 失败文案/win32 原生族均在。**可观测行为面零确认缺口**。

- C级不变：v2 认证（签名门控）

**A级——立即可还原（纯 payload 行为，零门控）**

1. `open_application`/`capture_app` 启动 settle 链：`settleFreshlyLaunchedTree(pid, probe)`
   （launch 后轮询 AX 树稳定再返回）、名字→bundle 解析 `resolveApplicationBundleId` +
   失败 reResolve、`[cua-captureapp-launch]` 诊断日志族（LaunchServices 解析/attach 已跑
   pid/后台 launch begin/completed）、capture_app 详版错误文案（含恢复指引）。
2. 窗口列表语义增强：`onscreen`/`subrole`/`minimized` 字段上浮、minimized 窗口
   screenshot_error、overlay 窗口跳过提示（"do not move the skipped overlay windows"）、
   `cloaked`/`minimized` 过滤。
3. `strategy=event` 前台约束详版错误（global input 仅前台生效 + action_sent 状态语义）。
4. 观测面：`diagnostic?.(paste_provided/paste_provided_failed)` 诊断通道、
   `reads_before_dispatch`/`ax_error` 字段上浮。

**B级——立即可还原（依赖 3.14.3 原生导出——已随包！125 导出含四件套，仅 payload 未调用）** 5. `paste` → provided-paste 防劫持协议：begin/awaitRead/finish/markDispatched 四阶段 +
剪贴板恢复（writeClipboardText(previous)）+ 三类新错误（interrupted=他者接管/
timed out=app 未消费/take over failed=写入失败，各带 action_sent 语义）。

**C级——签名身份门控（即 §七.3 认证模型 v2，不赘）**

win32 侧另有 29 处行为 strings（windowsScreenCaptureBrokerError 等），本机无官方
win32 产物不可验，随 win32 对齐线处理。

## 九、Helper JS 载荷模块级静态对照与还原错位修复（2026-11-26）

> **对 §八 的勘误**：§八「可观测行为面零确认缺口」用的方法是 strings 标记在场，
> 分辨不出「标记在类型默认值里、但透传链没接」的情形——窗口 `subrole`/`text_preview`
> 透传、provided-paste 的读取方身份都属这一类。本节改用 §四.3 静态段的方法（模块级
> 规范化 token 对照），结论以本节为准。

**方法与首次结果**：对照工具目前是 `/tmp/cua-parity/` 下的原型（canon.mjs 等，**尚未入库**，
入库与基线文件随 §四.3 harness 重写一起做）。官方 4.0.0 SEA 文本 vs 我方非压缩 bundle：
`packages/zcode-cua` 的 69 个模块，修前（`17491f63f`，实测重算）**EQUAL 39 / REORDER 4 /
DIFF 25 / ONLY-IN 1**，修后 **EQUAL 44 / REORDER 4 / DIFF 20 / ONLY-IN 1**
（ONLY-IN = 官方多一个 `windowsInputDispatch.js`，我方同名逻辑内联在别处）；第三方
zod 94 个模块逐个全等。

**已修（还原错位；证据为 4.0.0 二进制 `df1923cb…2b97` 的 SEA 字节偏移）**：

| #    | 模块                                    | 错位                                                                                                     | 官方证据                    | 修复                                                 |
| ---- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------- |
| J1   | `broker/server/brokerServer`            | 连接建立即 `authenticated:false` / `authRole:null`，认证前调业务方法被拒并断连                            | 85234230 / 85234257         | `true` / `"tool"`（对端签名校验是唯一门）            |
| J2   | `brokerServer` + `broker/brokerProtocol` | 业务派发没传 callId                                                                                       | 85241941 / 85210813         | 传 `<connectionId\|unclaimed>:<request.id>`；`dispatchRequest` 增 callId 形参 |
| J3   | `helperVerifier` / `peerVerifier`       | presentation 资格三件落在 `peerVerifier`；覆盖字符集 `^[A-Za-z0-9._*-]+$` ≠ 官方 `^[A-Za-z0-9.-]+$` | 85324856 / 85326144         | 归位到 `helperVerifier` 并统一字符集                 |
| J4   | `helperMain`                            | `pipCaptureBindingFromWindow` 是旧形状 `{bundleId, windowId}`                                             | 86531155                    | 官方三元组 `{sessionId, turnId, target}`             |
| J5   | `helperMain`                            | 捕获绑定缺空值保护与「未应用」告警                                                                        | 86541499 / 86541611         | 补                                                    |
| J6   | `helperMain`                            | `createElectronNativeBackend` 没传 `onDiagnostic`（backend 诊断全部丢弃）                                 | 86540554                    | 补                                                    |
| J7   | `helperMain`                            | `selectPlatformAxSource` 没传 `resolveApplicationBundleId`（按显示名透明启动失效）                        | 86537117                    | 补                                                    |
| J8   | `helperMain`                            | `createPipSessionBrokerHandlers` 没传 `pipModeRequested`                                                  | 86543041                    | 补                                                    |
| J9   | `helperMain`                            | PiP 告警去重键与 evidence 形态是旧版                                                                      | 86551047                    | 官方 `pipWarnKey` + 对象 evidence                     |
| J10  | `helperMain`                            | 关停/会话光标路径用了包装后的 native；idle 自眠挂接结构；`resolveResponsibleOrParentPid` 声明位置          | 86538145 / 86545058 / 86563196 | 随官方                                                |
| J11  | `electronPermissionHints`               | 权限指引文案是 3.17.2 staging 的中文                                                                      | 85337875（模块起点）        | 改回官方现行 4.0.0 英文原文；模块 EQUAL              |
| 形态 | 上述五模块                              | import 序、局部名、对象键序、`(params as any)?.`                                                            | —                           | 随官方，无行为变化                                    |

修后：`brokerProtocol`、`brokerServer`、`helperVerifier`、`peerVerifier`、
`electronPermissionHints` 五模块 **EQUAL**；`helperMain` 由 44 处 hunk 降到 5 处，余下两类——
①`process.env[BROKER_SOCKET_ENV]` 常量引用（契约键单一出处，有意）；②startup-claim-timeout
停机失败后的兜底退出（第五十八轮有意分歧，官方只记日志）。
**②已于 2026-12-01 按用户裁定「跟官方的一致」移除**：`.catch` 只记日志，与官方 4.0.0 SEA 逐 token
一致，`helperMain.js` 转 EQUAL；Helper JS 静态对照 EQUAL 64 / DIFF 5，macOS 侧零行为级分歧。
第五十八轮记录的僵尸进程现象（优雅停机失败时进程被原生句柄撑住）是官方同款行为，不再兜底。

**用户裁定（2026-11-26）「全部跟随官方的实现」**，据此：
- 工作区里那处**未提交**的 `createPeerVerifier({ logger })` 诊断透传（2026-11-19）已移除——
  官方 86558693 起的构造块不含 `logger`，产品态对被拒对端只打外层一句
  `peer verification failed`。
- 权限指引文案跟官方现行 4.0.0 的英文原文（J11）。
- 后续凡「保留我方还是跟官方」的分歧，默认跟随官方；只有跟随官方会丢掉我方特性时才单独请裁定。

**已甄别、未修（后续批）**：

- `electronNativeBackend`：provided-paste 的读取方身份（`readerIdentity` / `reader_pid` /
  `refused_reads` / `unverified_reads`，85541942 区；旧稿 R3.5 注记为延后项。mac addon 的
  `pasteboardBeginProvidedPaste` 只校验前两参，补第三参无行为风险）。
- `nativeBackend`：`darwin` 门缺失（`stableIdentity = darwin ? … : true`，85333593 区），非
  darwin 平台 `stable_identity` 会误报 false。
- `nativeAxSource` / `axReadOnly`：窗口 `subrole` / `text_preview` 透传缺失（85293656）；
  stale element token 文案是旧版（85275691）。
- `electronInputHandlers`：chord keys 多出 `meta` / `super` / `win`（85368410）；其余是 Windows
  前台派发旧实现（win32 线）。
- 小项：`electronNativeBackendTypes` 能力探测漏 `elementScroll`；`macosApplicationResolver`
  读 `InfoPlist.strings` 强制 utf8（UTF-16 文件解析失效）；`treeNormalization` 常量名与取值
  是旧版（85244085）。
- 有意分歧与平台专属，本批不动：`load-sharp`（§五）、`helperAddonLoader` darwin 回退（开发态
  addon 解析，跟随官方会让仓库内开发态取不到 mac addon——属「会丢我方特性」，保留）、
  `helperRuntimeTrustPolicy`（构建 profile）、`helper-sea-entry`（打包）、Windows 专属模块
  （`native/win`、`windowsSystemSurface`、`platformAxSource`、`nodeSystemSurface`，随 win32 线）。

**验证（如实）**：`packages/zcode-cua-helper` `pnpm test` rc=0；win32 `tsc --noEmit` rc=0 +
`build.mjs` rc=0 出 `dist/windows-helper.js`，Windows 专属文件零改动。**未做**：运行时行为
验证（认证前业务方法、PiP 捕获绑定、paste）——要等 §四.3 harness 动态段重写后覆盖；`verify:mac`
未跑。

**状态**：用户 2026-11-26 裁定先合并上游 4.0.0，本节工作在此暂停。§四.3 的动态段已于 2026-12-01
按「官方侧 wire 面不可质询」的实测边界落地为 `tools/parity-helper-wire.mjs`（台账 96），旧 harness 已删除。

### 九（续）2026-11-30：静态对照入库、已甄别项修复与整模块转写（台账 94）

用户指令（原话）：「继续完整的对齐 macos 的 cua 的实现，你需要完整的从 zcode 的安装包逆向还原
实现，所有的行为都完整的对齐 zcode 的 cua 插件」。承接 §九：对照工具与基线入库，§九「已甄别、
未修」各项全部处理，剩余差异逐项归类。

**工具入库**（`packages/zcode-cua-helper/`）：

- `tools/parity-helper-js.mjs`：§四.3 静态段。导出纯函数（`canonModuleName` / `splitModules` /
  `extractOfficialPayload` / `normalizeBrand` / `scanTokens` / `canonTokens` / `diffOps`）供单测与转写
  工具复用。差异显示用最长匹配块对齐（Python `difflib.SequenceMatcher` 逐行移植、autojunk 关），
  整块移动／新增聚成一个 hunk。官方 Helper 不在时 `[SKIP]` 退出 0。基线类别 `intentional` /
  `win32-pending` / `build-profile` / `packaging` / `pending-ruling`；`--update-baseline` 新登记条目
  缺省 `pending-ruling`，须人工复核改类后才通过。
- `tools/port-official-helper-module.mjs`：**整模块转写**。官方 SEA 模块头是
  `var import_x = require("…")`、跨模块引用是 bundle 作用域裸标识符，手抄 66 处 hunk 的模块
  （`electronInputHandlers`）风险太高，改为机械转写：四类 require 头各回其位（具名／默认／
  命名空间／副作用）、按官方全模块符号表补相对 import、被其它官方模块或本仓 `src` 既有 import 面
  引用的顶层声明加 `export`；正文逐字保留，只有 Helper 身份串换 Drora（`specs/drora-rename.md`
  豁免区 2 的 2026-09-28 修订；诊断文案里的裸 "ZCode" 不是身份，保持官方原文）。产出文件带
  `// @ts-nocheck`——正文是无类型官方 JS，其它模块里的类型标注只是猜出的重建稿，按它们检查
  官方调用形状只会出假错（实参数量、字面量联合），正确性由逐 token 相等与本工具的「未解析名字」
  检查保证（既不在本模块声明、也不是全局、官方全模块都没定义的名字会报错）。
- `test/parity-helper-js.node-test.mjs`（17 项，不依赖本机官方 Helper）：difflib 参照 opcodes、
  模板内嵌套花括号与正则里的 `}`、正则／除法重扫、改名序号与 `node:process` 默认导入归一、四类
  require 头、默认导入本地名冲突、符号表重名报错、消费面 export 推导、身份串替换范围。接入
  `package.json` 的 `test`；另加 `check:helper-js` 脚本。
- `tools/verify-mac-alignment.mjs` 第 5b 段：跑静态对照，只打印汇总行；失败阻断，`[SKIP]` 记跳过。

**结果**（官方 4.0.0 Helper `df1923cb…2b97`，69 个自有模块）：起点 EQUAL 45 / REORDER 4 /
DIFF 18 / ONLY-IN 3 → **EQUAL 63 / REORDER 0 / DIFF 6 / ONLY-IN 0**；第三方 zod 94 个模块逐个全等。

手工修复（各处均带「还原自官方 4.0.0 Helper SEA」注记，§九 已甄别项全部落地）：

| 模块 | 修复 |
| --- | --- |
| `nativeBackend` | 签名诊断只在 darwin 采集；其它平台不调 codesign、`stable_identity` 恒 true、warnings 为空 |
| `electronNativeBackend` | provided-paste 补读取方身份（`tryResolvePointerAppPid` → `reader_pid` / `refused_reads` / `unverified_reads` / `expected_reader_pid`） |
| `nativeAxSource` / `axReadOnly` | 窗口 `subrole` / `text_preview` 透传；`scrollElement` 直通；窗口 `actual_owner_pid` / `actual_owner_bundle_id` / `modal_blocker` / `independent_root` / `presentation_independent_root` 与响应透传字段；stale token 文案回官方；`element_press` 别名与 `dispatch_surface` 包装按官方 |
| `electronInputHandlers` | 整模块转写（chord keys 多出的 `meta` / `super` / `win` 随之消失） |
| `platformAxSource` | `captureWindowPngComposite` 按 `compositeAvailable` 条件展开 |
| `helperMain` | 启动许可检查位置、`preventActivation` 后两次检查、env 键 `process.env.ZCODE_CUA_PERMISSION_BROKER_SOCKET` 回官方字面量直写（常量 `BROKER_SOCKET_ENV` 仍由 `socketPath.js` 单一出处定义，官方同形） |
| `nodeAutomationAdapter` / `helperLifecycle` / `helperLaunchGuard` / `helperAddonLoader` / `electronNativeBackendTypes` / `controllerLease` / `socketPath` / `types` / `treeNormalization` / `macosApplicationResolver` / `helperConstants` | 常量与声明顺序、`elementScroll` 能力探测、`InfoPlist.strings` 按原始编码读、`UNPORTED_NORMALIZATION_STAGES` 取值、死代码 `invalidRequest` 删除、未用 import |

整模块转写：`electronInputHandlers`、`nodeSystemSurface`、`windowsInputDispatch`（**新增文件**——
官方 4.0.0 把 Windows 物理派发层拆成独立模块，共享的 `electronInputHandlers` 依赖它，不补进来
编译不过；`test/r8-input-guards.mjs` 的 `windowsForegroundWindowGate` 改从新模块引）。

**基线 5 项**（`tools/parity-helper-js-baseline.json`，指纹钉住差异 hunk 集；原第 6 项 `broker/server/helperMain.js` 的 `startup-claim-timeout` `.catch` 兜底已于 2026-12-01 按用户裁定「跟官方的一致」移除，现 `EQUAL 64 / DIFF 5`，Helper macOS 侧零行为级分歧）：

| 模块 | 类别 | 原因 |
| --- | --- | --- |
| `broker/server/helperAddonLoader.js` | `intentional` | darwin 开发态 addon 解析回退；跟随官方会让仓库内开发态取不到 mac addon（会丢我方特性） |
| `helper-sea-entry.js` | `packaging` | 本仓入口多 4 个 require 头、构建期常量用 `typeof < "u"` 守卫（tsc 直出的 ESM dist 与测试不经 esbuild define 也要能跑）、版本回落字面量 `3.11.2` |
| `lib/load-sharp.js` | `build-profile` | §五：官方构建管线注入的 `import_meta` 垫片，解析行为等价 |
| `broker/server/windowsSystemSurface.js` | `win32-pending` | 官方 4.0.0 已收敛为占位面，本仓仍是 0.6.5 线实现（含 `openApplication`）；mac 不加载 |
| `native/win.js` | `win32-pending` | 7898 官方 token vs 7128 本仓；mac 不加载 |

Windows 专属模块本批**不动**（用户既有口径「改共享 CUA 模块勿破 win32」，零改 Windows 专属文件），
随 win32 换装线处理；`windowsInputDispatch` 是唯一例外（共享模块的编译依赖）。`nodeSystemSurface`
转写后按官方以无参调用 `createWindowsNodeSystemSurface()`，本仓该函数形参带缺省 `{}`，不受影响。

**引擎侧（`packages/zcode-cua`）的测量——已于 2026-12-01 对齐（台账 95，规格 `specs/cua-engine-alignment.md`）**。当时的测量：官方 4.0.0 的引擎是 node-repl-host
`dist/mcp/server.js` 内嵌的 `packages/zcode-cua/dist/index.js`（1.58MB，未压缩、行内注释保留，
同版本的原始产物即仓内 `upstream/zcode-cua-0.6.6.index.js`），另带 69 个独立 dist 模块
（broker/server 等，与 Helper SEA 同源）。本仓 `src` 是从官方 index 反打包出来的重建稿，此前只做过
字符串集合对照。整流 token 对照不可用（官方把 zod 两份与 MCP SDK 打在一起，943 个 hunk 全是噪声）；
可行方法与 Helper 相同——按 index.js 里 `__esm({ "src/<路径>.ts"() {` 标签与平铺段切模块后逐模块
对照。已确认的结构漂移样例：`mcp/session.ts` 的 `app_ref` 仍是 0.5.x 的 zod 对象分支
（`sharedAppProperties` + `window_id` describe），官方 0.6.6 是 `unknown().superRefine(parseAppRef)
.transform(unwrapStringifiedObject)`；`broker/client.ts` 的 `CuaHelperError` 带缺省文案
「Computer Use Helper is unavailable.」、`BrokerError` 带缺省文案，官方 `src/broker/helperErrors.ts`
的 `CuaHelperError` 无缺省文案、且类名是 `PermissionBrokerError`。`ZCODE_CUA_HELPER_EMBEDDED_BUILD_ID`
在官方 0.6.6 里仍然存在（此前「死键」判断有误，不动）。

**验证（如实）**：见本节末「验证记录」。

**验证记录（2026-12-01，门禁环境剥离 `ZCODE_*` 与官方预装工具目录）**：

- `packages/zcode-cua-helper`：`pnpm typecheck` 0 错；`pnpm test` 通过（R3／R8／win-entry／in-process
  node 测试 fail 0／native-link-integrity，含本轮新增 17 项工具单测）；`pnpm build`（win32）出
  `dist/windows-helper.js`，Windows 专属文件零改动。
- `pnpm verify:mac`（产品分发 profile 重建 .app）：构建、溯源冒烟、接口探针 136、双向漂移、链接完整性、
  addon 溯源门、restored-smoke、embeddedBuildId、发射契约 E2E（含 LS 发射）、**5b 静态对照
  EQUAL 63 / DIFF 6** 全部 PASS；跳过 1 段（双 broker 动态段，设计稿）。
- **只读运行时冒烟**（会话内脚本，不入库；对本次产物起 broker，不注入输入、不激活应用、不弹 TCC）：
  身份认证、`broker_info`、`permission_status`（accessibility 与 screen capture 均 granted）、
  `controller_status`、`list_applications`、`application_info`（须按官方形状传 `{ app_ref }`）、
  `list_windows`（已带出新透传的 `text_preview`）、`screen_capture_probe`（637KB PNG，
  `content_evidence: decoded_visible_non_uniform`）全部返回；failures=0。
- 根／CLI／UI／桌面 E2E 四道 typecheck 0 错；lint 0 错（全量与对新文件的直接 oxlint 均 0 警告）；
  全量 `architecture:check` 与 `--changed` 0 违规；双清单 Vitest、CI CLI bundle 本地镜像全过；
  `docs-stale`、`db:schema:check` 过。
- `licenses check` 首跑失败：`packages/zcode-cua-helper/package.json` 是登记了内容哈希的第三方输入，
  改 `test` 脚本后哈希变化；重生成声明（`third-party/inventory.json`）后通过。
- CLI 全量测试相对基线：首跑 3 条「新增」——`plugins-protocol` 的 restoreBuiltinPlugin（1 条）与
  `workflow-fault-matrix.retry` 的 W4（2 条），三个文件单独重跑全过（35/35、13/13），是全量并行下
  的负载抖动；真实新增失败 0。node 单测仍是 R1.3 ×2（基线既有：
  `packages/services/test/cuaStandaloneStatusLaunchProduction.node-test.mjs` 还在用 R10 已退役的
  `writeOneShotHelperTokenFile`，与本轮无关）。
- **未做**：注入输入的真机行为验证（点击／键入／拖拽走转写后的 `electronInputHandlers`）与
  ax_native 行为矩阵没有在本次产物上复跑——addon 二进制逐字节未变，转写模块与官方逐 token 相等；
  双 broker 动态段仍是设计稿。

## 十、S1：macOS Mach-O 严格门禁与验收工具链双口径契约（2026-12-09）

1. **7 件测试双口径契约**（`packages/zcode-cua/test/{restored-smoke,mac-launch-contract,adhoc-distribution-profile,lazy-discovery-bridge}.mjs`、`packages/zcode-cua-helper/test/{r3-behavior-restoration.mjs,in-process-restoration.test.mjs}`、`packages/zcode-cua-helper/tools/parity-helper-js.mjs`）：
   - **默认模式**：禁止静默吞跳过；任何因平台、开关或参照物缺失而跳过的段必须显式打印 `SKIPPED` 与 `coverageGaps` 计数。`restored-smoke.mjs` 任一 `check()` 失败必须以非零退出码结束（移除无条件 `process.exit(0)`，非 darwin/win32 平台仅标注 `installer interface` 平台不适用）。
   - **严格模式**（`--require-full-coverage` 或环境变量 `CUA_REQUIRE_FULL_COVERAGE=1`）：遇任何 `SKIPPED` 直接以非零退出码结束。
   - `in-process-restoration.test.mjs` 新增环境变量 `CUA_OFFICIAL_SERVER_JS`（原名 `CUA_OFFICIAL_400_SERVER_JS`，§十一 改成不带版本；允许显式指向登记的那一版官方 `server.js` 参照，解绑易自动升级的 `/Applications/ZCode.app`）。
2. **macOS 工具链去假绿**：
   - `native/reverse/parity/parity-matrix.mjs` 移除恒 `exit(0)`，双挂/双超时/双错/双 pending/双 guard 判 `FAIL` 而非 `same`，修复 `userPresent(NaN)` 改为 fail-closed（返回 `true`），保留首败与复跑记录。
   - `tools/parity-helper-wire.mjs` 遇 `SKIP` 或缺 Helper 非零退出（不再打印「通过 ✓」），收紧 D4（仅探测只读方法表）与 D7 断言口径。
   - `packages/zcode-cua/tools/parity-{e2e,host-r3,engine-js}.mjs` 去除静默跳过与恒 `exit(0)`。
   - `apps/drora-cli/packages/cli/package.json` 清理 `test` 脚本中 3 个已不存在的测试文件引用。
3. **零依赖 Mach-O 严格门禁（`packages/zcode-cua-helper/tools/check-mac-macho-baseline.mjs`）**：
   - 纯 Node.js 解析 Mach-O 64-bit（arm64 / x86_64），正确区分 `LC_LOAD_DYLIB` 与 `LC_LOAD_WEAK_DYLIB`，正确解码 `LC_FUNCTION_STARTS` ULEB128 列表。
   - `--strict` 校验导出符号表可见性（拦截额外泄漏的 `_OBJC_IVAR_$_` / 内部 C++ 符号）、依赖库清单（含强/弱链接属性）、`__TEXT`/`__DATA` 节布局，以及（提供 `--official` 时）与官方 4.0.0 Mach-O 的逐项比对。
   - 提供 `--self-test` 内存变异体负向自检（篡改魔数/导出符号/弱链改强链/节清零均必红）。
4. **统一验收器改造（`packages/zcode-cua-helper/tools/verify-mac-alignment.mjs`）**：
   - 移除对 `native/ax_native_mac.node` 的自指 sha256 钉死，支持 `--static-only`（默认）/ `--live` / `--require-full-coverage` 并拒收未知 CLI 参数（退出码 2）。

## 十.1 S1 返修：Mach-O 门禁可归因化与 macOS 工具链去假绿（2026-12-09 施工，12-10 接回）

施工报告留档在 `out/cua-native-alignment/s1-rework/C-mac-tooling.md`（`out/` 不入库；报告里的行号是施工当时的位置）。可归因自检的规则（`mustFail`、`caught`／`attributed`／`baseClean`／`detailOk`／`mustPass`）只在 `tools/selftest-harness.mjs` 一份，PE 与 Mach-O 共用，说明见 `specs/win32-cua-4.0.0-native-alignment.md` §14.1。在途提交 `275e1c01c` 以 `8cfbd4d8b` 接到已合并上游 v4.2.0 的 `64c7c9f0e` 上。

1. **Mach-O 门禁（`tools/check-mac-macho-baseline.mjs`）口径**：
   - 解析不出来一律抛错：名字没有终止符、符号表／函数起始表越界、load command 畸形或遍历不完整。静默截断的符号表会让「`_OBJC_IVAR_$_` 泄漏」检查假绿。
   - dylib 链接命令全部入账（强／弱／其它）。官方 4.2.0 只有强与弱两种，出现惰性／重导出／向上链接即判红，不再被静默丢弃。
   - 与官方的逐项比对（dylib 强弱集合、外部定义符号、节的序列与权限位）需要参照：`--official` 二进制，或由官方二进制导出的契约（`tools/check-mac-macho-contract.mjs`、`native/reverse/baseline/official-4.2.0-mac.contract.json`；口径同 PE 契约——有官方件时每次运行做「契约 ≡ 二进制」核对，信任锚是 `source.sha256`；`info` 里的函数起始数与头标志只登记、不比对，属 S3a）。没有参照时只做结构自检，比对项不出现（`--self-only`）。
   - `--strict` 追加三条不依赖参照的红线：不得泄漏 `_OBJC_IVAR_$_` 导出、`ScreenCaptureKit` 必须弱链接、不得有其它 dylib 链接类型。
   - `macho.function-starts` 要求函数起始表解码出的条数大于 10（主线上原本的下限）。官方件与我方件都解码出一千多条，下限只用来拦「表被截成合法的短表」——这种表以 0 收尾、解析器照常解码不抛错，只能靠这一项拦。独立复核查出在途稿（`275e1c01c`）曾把下限降到 0，没有依据也没有登记，已恢复；自检里的 `MM9b_function_starts_decimated`（截到只剩 3 条、以 0 收尾的合法短表）专门盯这一段，下限一旦低于 3 这一条就会漏过（实测：阈值改成 `> 0` 时自检 17/18、这一条未被拦下）。
   - 可归因自检（`tools/check-mac-macho-selftest.mjs`）：14 个变异体与 4 个对照。干净底件是入库 mac addon 的内存副本，把两处已知与官方不一致的形态就地改成官方形态，使三条红线在底件上通过；我方件真修好后这两个补丁自动变成空操作。
2. **覆盖口径单一出处（`native/reverse/parity/parity-coverage.mjs`、`parity-report.mjs`、`parity-attempts.mjs`）**：请求层的目录、首跑有可比证据的执行数、过滤数与逐项原因都保留，A 层目录以导出计。`coverageGaps` 统计缺口事件，一例可以同时有重置缺口与未完成复跑。
3. **矩阵与电池（`parity-matrix.mjs`、`parity-engine.mjs`、`parity-battery.mjs`、`parity-host.mjs`、`parity-cases-c.mjs`）**：
   - 入口按真实汇总与退出码结束，diff、error 非零；严格模式把 `blocked`、`skipped`、`noSig`、`notChecked`、`filtered` 与夹具缺口纳入退出条件，导出集合或注册序差异也计 diff。
   - 双侧 guard 进 `blocked`，双侧挂起或 pending 进 `unexecuted`，用例异常与超时进 `error`；原生接口按合同抛出的值仍参与比较。
   - 隔离成功清除当前 special，流式首轮失败单独保留；首跑 exact 也做换序，逐轮保存 JSON 与独立截图名；复跑中断保留首跑、已完成复跑与首跑 diff；终止测试靶的用例在下一侧前恢复靶。
   - 锚点、重置、缺契约文件与后备契约均留痕；被测侧重置失败时登记该侧缺口，移除官方代按。屏幕门未放行即登记整层阻塞与每例缺口。
   - `ArrayBuffer` 保留内容 SHA-256；`NaN`、±Infinity 保守处理；宿主 fatal 结算在途请求并以 1 退出，C 层门禁与缺测改成结构化证据。
4. **报告目录**：矩阵与 wire 缺省写进 `out/cua-native-alignment/e2e-evidence/mac/parity/<工具>/<UTC 时间戳>-<pid>/`，目录原子占用，显式 `--out` 也拒绝现存目录。
5. **Helper wire（`tools/parity-helper-wire.mjs`）**：官方表提供目录、公共 broker 导出的只读谓词提供分类——43 项里 18 项只读存在性、15 项非只读空参拒绝、10 项有副作用或尚无安全空参证据；每项保留 `ok`、`code`、`message`，空行、错 id、未登记方法、拒绝场景成功或 probed 缺数均触发 DIFF。D7 之前查独立租约是否空闲、有无其他存活的两品牌 Helper，无法确认记 SKIP，探针用独立的 `XDG_RUNTIME_DIR`。D1／D5／D6 明确标 not-implemented 并记缺口。退出码在清理结束后计算，缺产物、SKIP、0 MATCH、异常与 DIFF 均非零；两侧记录二进制路径与 SHA-256。
6. **三件引擎对照工具（`packages/zcode-cua/tools/parity-{e2e,host-r3,engine-js}.mjs`）**：一致的 SUMMARY 与双模式退出；E2E 里预期成功的双侧相同异常是 DIFF；L2 走 MCP `type`、`key`；R3 逐项报告核对源码缺失。
7. **统一验收器（`tools/verify-mac-alignment.mjs`）**：子进程不各自判严格，跳过由本器汇总后统一判定；每次运行落盘 `summary.json` 到独立目录，不覆盖上一次结果；官方参照统一经登记表解析，只有哈希等于登记值的那一份才被采用；Mach-O 门禁只要参照存在就做逐项比对，我方与官方的已知差异如实记 FAIL，不因「没给 `--official`」降级成跳过；「从源码重建 → 与定版比对」的溯源门在 macOS 侧尚不存在，如实计入 skipped（S3a）。
8. **验证状态（2026-12-10，对官方 4.2.0）**：
   - Helper JS 静态对照：mac 自有模块 EQUAL 66／REORDER 0／DIFF 3（`broker/server/helperAddonLoader.js` intentional、`helper-sea-entry.js` packaging、`lib/load-sharp.js` build-profile）／ONLY-IN 0／0，第三方 94 个全 EQUAL；Windows 基线不变（EQUAL 62／DIFF 2）。
   - Mach-O 门禁自检 18/18（变异体 14、对照 4）；Helper 包与引擎包的 S1 回归见 win32 规格 §14.1 第 8 条。
   - `verify-mac-alignment.mjs --static-only`：pass 7／fail 1／skipped 1，退出码 1。**失败段是 `macho-baseline`——我方 `native/ax_native_mac.node`（1,053,752 B）对官方 4.2.0（1,088,928 B）`--strict` 9/14**：泄漏 127 个 `_OBJC_IVAR_$_` 导出；`ScreenCaptureKit` 强链接；dylib 强弱集合不同（官方的强链 `Cocoa`／`Security`／`QuartzCore` 我方缺，我方多一条强链 `ScreenCaptureKit`，弱链缺 1）；外部定义符号 291 对 152（多 151、缺 12，类名 `Drora*` 对官方 `ZCode*`／`Zc*`）；节序列 6 处不同。官方 4.2.0 自参照 14/14。同样 5 项对官方 4.0.0、4.1.2 的件也红（同日实测），所以这是重钉之前就有的二进制表面差异，重钉不改变它，也不因重钉写成通过；登记在台账 110。
   - **未执行**：真机矩阵、wire 本体、L2 E2E（会占用本机键鼠，须用户在场）。
9. **`hidIdleSecAsync` 的用例（`parity-idle-watch.test.mjs`，2026-12-12，台账 114 返修）**：这个文件在 Helper 包的 `test` 脚本里，而那个脚本在 CI 的 Windows x64 作业里也执行。读操作可注入（`hidIdleSecAsync(run)`），「读进行期间事件循环不被堵」由一条注入可控挂起异步读的用例验证，两个平台都执行、不靠真实耗时；真读 `ioreg` 的时序用例只在 macOS 跑，其它平台用 `t.skip` 显式跳过，macOS 上 ioreg 不足 6 ms 时也显式跳过。读真实 `ioreg` 的用例在 macOS 要求读数有限且非负，没有 `ioreg` 的平台要求返回 NaN（`userPresent` 对 NaN 按用户在场处理）。
10. **ioreg 用例的第二轮返修（`parity-idle-watch.test.mjs`，2026-12-12，台账 114；第二次独立复核第 7 条）**：注入用例只证明「注入的 Promise 挂起时定时器能跑」，不覆盖默认执行器。新增一条不靠耗时的用例：断言直接比同一同步段里排队的微任务与 Promise 完成回调的先后（异步实现 `marker → settled`，调用返回时 Promise 已经落定的同步实现 `settled → marker`），默认执行器在两个平台上都执行——Windows 上走的是异步的启动失败；它覆盖到的只是「默认执行器确实被调用，并且调用返回时 Promise 还没有落定」，同步读再多包一层 `await` 仍能通过。真读时序用例改用 `setImmediate` 的次序（对次序的解释是「真实子进程在事件循环第一次走到 poll 阶段之前就结束才会反过来」；正常结束的子进程要多快才会反过来没有测到，实验与两次更正见台账 114「第二轮返修」第 10 条），去掉「第一次读不足 6 ms 就跳过」和随之而来的速度误红；仍只在 macOS 跑，其它平台显式跳过。第 9 条里「macOS 上 ioreg 不足 6 ms 时也显式跳过」自本条起作废。


## 十一、对照基线改向官方 4.2.0（2026-12-10，分歧台账 110）

规则与范围同 `specs/win32-cua-4.0.0-native-alignment.md` §15（登记表标识符与环境键不带版本、版本只在 `OFFICIAL_BASELINE` 与持久路径里、入库件与契约文件名带版本）。mac 侧的参照物与重钉点：

| 件 | sha256 | 大小 | 备注 |
| --- | --- | --- | --- |
| 官方 4.2.0 mac `ax_native.node` | `724caf2b1b143c1c8d29210105d45a7f2eb5e5fc49acdebff284977bd60d3d9f` | 1,088,928 B | 不在仓内；契约 `native/reverse/baseline/official-4.2.0-mac.contract.json` |
| 官方 4.2.0 Helper（SEA 可执行文件） | `a7260eff34597e77f29dde5986a1889485f8df0a9531096e2b27408acbd3567b` | 111,837,440 B | 版本 `4.2.0`，buildId `pipeline-364708-f472766a` |
| 官方 4.2.0 `Info.plist` | `07edacceacf92975151d540d86da773a06567e5447cfc04f84e36d92c038523a` | — | — |
| node-repl-host 0.7.2 `server.js` | `014d4e66b23230ebcaafbfc5ec4f25d1d0488b55a4e2a43997b7cb114ef078a0` | 5,081,055 B | 0.7.1 是 `5,079,446 B` |
| 官方 4.2.0 `app.asar` | `0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b` | 387,979,866 B | 引擎 R3 与请求安全版的参照 |
| 官方 4.2.0 `glm/zcode.cjs` | `cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b` | 16,107,431 B | 请求安全版还原校验的参照（登记项 `macCliBundle`，2026-12-10 返修时并入登记表） |

1. **Helper JS 基线**（`tools/parity-helper-js-baseline.json`）：`official` 换成 4.2.0 的哈希、大小、版本与 buildId；只有 `helper-sea-entry.js` 的指纹变（`2484f8dd…` → `f147ce59…`，差在模块版本字面量），其余自有模块指纹与两份登记（intentional、build-profile）不变。
2. **`in-process-restoration.test.mjs`**：两处切片行号按 0.7.2 的 `server.js` 更新（比 0.7.1 后移 18 行）——`inProcessBroker.ts` 122035–122079、`helperRuntimeLogger.ts` 122017–122032；哈希断言钉 `014d4e66…`。
3. **观察入档、本次未改**：`packages/zcode-cua-helper/src/helper-sea-entry.ts:28` 的版本回落字面量 `"3.11.2"` 是既有的装配差（packaging 类）。
4. **未对齐项**：mac 原生插件的二进制表面（§十.1 第 8 条）与从源码重建的溯源门（S3a）。

## 十二、原生裁定落账：macOS 侧回官方的五项（2026-12-10 用户裁定，分歧台账 115）

用户对 CUA 原生插件对齐矩阵里待裁定的十项答复「全部回官方」（台账 115）。涉及 macOS 的是 `D-01`、`D-04`、`D-05`、`D-06` 与 `D-10` 第 ② 项；本节只落账，代码施工在 `S3a`。施工之前这些项在门禁上仍是红（§十.1 第 8 条：`--strict` 9／14），有了裁定不等于已对齐。

1. **`D-01` ObjC 类名回官方原名，清掉多出来的外部定义符号**：
   - 6 个类恢复官方名：`DroraPipController`→`ZcPipController`、`DroraPipImageView`→`ZcPipImageView`、`DroraPipCloseButtonView`→`ZcPipCloseButtonView`、`DroraPipCompletionBadgeView`→`ZcPipCompletionBadgeView`、`DroraOneShotStreamOutput`→`ZCodeOneShotStreamOutput`、`DroraCuaPasteDataProvider`→`ZCodeCuaPasteDataProvider`（前四个与第五个的实现在 `pip_window.mm`，第五个在 `ax_native_mac_waitstate_arc.mm` 另有一份接口声明，第六个在 `ax_macos.mm`）。改名规则见 `specs/drora-rename.md` 豁免区 2「原生内部符号不改名」。
     - 连带点（2026-12-12 补）：`PIP_ASSERT_MAIN` 的签名串（如 `"void PipStackPushFront(DroraPipController *__strong)"`、`"-[DroraPipController presentFrame:]"`，共 30 处；另有 2 处的签名串不含类名——`PipStopAllPanels`、`PipStartResolvedVerifiedWindow`——不用改）是复刻官方断言三元组的字符串字面量，官方写的是 `ZcPipController`；类名回官方时这些字符串要跟着回。
   - 多出来的 139 个外部定义符号（291 对 152）分两类：127 个 `_OBJC_IVAR_$_` ivar 偏移符号，12 个非 ObjC 符号（10 个跨编译单元的 C++ 助手函数、2 个外部链接的数据符号）。ivar 偏移符号的可见性由声明形态决定——`@interface` 大括号内不加限定符或显式 `@protected` 的是 external，加 `@private` 或声明在类扩展、`@implementation` 块内的是 private external；不能用 `-fvisibility=hidden`，那会把 `_OBJC_CLASS_$_` 一起藏掉，而官方的类符号是导出的。官方源码不在参照物里，用哪种声明形态没有证据，只以结果为准：外部定义符号集合与官方相同（多 0、缺 0）。
   - 类名与官方同名之后，同一个进程里先后加载官方件与我方件时，ObjC 运行时对重名类只会用其中一份（用哪一份没有定义），对照结果不可信。`S3a` 的验收里有只读双进程探针一项，施工时逐个工具核对：凡同时用到官方件与我方件的工具，两侧必须各在一个进程里加载。
2. **`D-04` `NAPI_VERSION` 回 7**：`binding.gyp` 三个 mac 目标（`ax_native_mac_waitstate_arc`、`ax_native_mac_weme_arc`、`ax_native_mac_rebuilt`）都把 `NAPI_VERSION` 定义成 9，官方是 7。Windows 侧回 7 有导入集与源码两重依据（`specs/win32-cua-4.0.0-native-alignment.md` §16 第 1 条）；macOS 侧盘点时没有评估连带影响（node-addon-api 的头随这个宏变化），施工时先做同样的两项核对（导入的 N-API 接口集合里有没有 8／9 才有的、源码里有没有用到）再改。
3. **`D-05` `promptTrust()` 回官方的授权弹窗**：`ax_macos.mm` 的 `PromptTrust` 现在打开「系统设置→隐私与安全性→辅助功能」面板（`x-apple.systempreferences:…Privacy_Accessibility`），再返回当前信任态。改回官方的 `AXIsProcessTrustedWithOptions(@{kAXTrustedCheckOptionPrompt: @YES})`——只打开设置面板不会把当前 app 登记进 TCC 列表，首次授权要用户手工点「＋」。正式矩阵只在 `--untrusted`（无信任宿主）模式下不跑这个导出（会弹系统授权框；`native/reverse/parity/parity-matrix.mjs`）；受信任模式下会跑：通用比较器照常检查异常、结果形态、崩溃或挂起与耗时异常（`native/reverse/parity/parity-battery.mjs` 的 `compareForm`），成功返回时能比的只有信任布尔值，区分不了「弹系统授权框」与「打开设置面板」。所以证据以二进制面的对照为准（导入的选择器、不再出现设置面板的 URL 串、函数体）。
4. **`D-06` 四处偏离回官方**：
   - ① `captureAppAsync`：我方在 JS 线程里直接调 `CaptureAppWorker::Execute()` 与 `OnOK()`，官方是 `napi_queue_async_work` 排队。同步直驱期间事件循环停摆，`captureAppDiagnostic` 在采集期间也查不到条目。回官方的排队形态时，诊断条目的入表／出表时机与 TLS 的挂载位置要跟着对回官方。
   - ② `SessionStrokeForFill`（`ghost_cursor.mm`）：官方返回整化后的 `Rgba8`，我方返回 3 个 double 的连续值；回官方的量化形态，调用方随之改。
   - ③ PiP：事件 tap 回调里的 `@try`／`@catch`（官方 tap 没有 `@try`）、`PipPumpMainTick` 里的 `catch (...)`（官方全二进制唯一的异常处理站点是 `@try`／`@finally`）、零调用的带参 `showTaskCompletionBadge:`（源码里只有声明与实现，里面内联了 8 轮主线程嵌套事件泵）、失败徽章（`DroraPipCompletionBadgeView` 多出的 `_success` ivar 与 `setSuccess:`）——回官方后都不该存在。
   - ④ 主线程断言：官方 pip 域有 41 处 `NSAssert` 站点（`batches/pip25-batch25.md` 附录 B 的总表）。2026-11-24 的 PiP 批次已经把其中 32 处换成官方 `NSAssertionHandler` 的展开形（宏 `PIP_ASSERT_MAIN`，签名串、行号、文案照官方断言的三元组写；其中 `PipStackPushFront` 一处的行号实参是 1765，两份反汇编笔记（`batches/rizhi-batch14.md`、`batches/pip25-batch25.md`）记的都是 1690，对不上，施工时以官方二进制为准核对）；仍有 **9 处**是「日志代中止」——`showTaskCompletionBadge`、`PipDismissPanel`、`moveInteractionTestPanelToPoint:` 与六个 `simulate*`（`UserInputDisableReleaseRace`、`SyntheticReservationInterleaving`、`ForeignContinuationPassThrough`、`PersistentCaptureFailures`、`SyntheticAdmissionTimeoutFencing`、`TimeoutDrainRecovery`）。回官方＝这 9 处逐条换成断言形，文案按官方二进制里的字符串。（本条落账时原写「我方改成了 `PipLog` 加 `return`，`native/reverse/src` 里现在一条 `NSAssert` 都没有」，不对：2026-12-12 对照批次笔记附录 B 与 `pip_window.mm` 更正——`NSAssert` 宏本身确实一处没有，但源码里是官方断言的展开形，采用官方断言展开形的有 32 处，其中三元组与附录 B 逐项一致的是 31 处。）
5. **`D-10` 第 ② 项：风险定级上调至「高」（随台账 115 生效，治理在各自的阶段）**：`D8-8`（打包后钩子的静默路径——包内 `ax_native.node` 缺失时 afterSign 不拷回也不报错，afterPack 不查 addon 是否存在）、`D11-10`（接口检查只对自维护名单，291 对 152 仍是绿）、`D11-11`（mac 专属守卫与测试不在任何工作流）、`D11-13`（CI 不调用聚合测试入口，SEA 测试不在 CI，`cli-sea.yml` 没有 macOS 轨）、`mac-tooling #23`（`MAC_LAUNCH_CONTRACT_E2E=0`／`CUA_ADHOC_PROFILE_E2E=0` 静默通过）。这五条是盘点当时的描述，其中哪些已被 §十.1 的去假绿治到、哪些还开着，到对应阶段逐条核对；定级上调不等于已治理。
6. **验收**（施工后出具，本节不预支）：`check-mac-macho-baseline.mjs --strict` 对官方 4.2.0 的件 14／14；Helper 包与引擎包的回归在 macOS 上重跑；真机段（矩阵本体、wire 本体、L2 E2E）须用户在场。「从源码重建 → 与定版比对」的溯源门仍按 §十.1 第 7 条如实计入未执行，直到 `S3a` 建起来。
7. **不在本节范围**：`D-02`（修复 `IsCuaHelperGhostOverlay` 时 Helper bundle id 与证书锚怎么处理）、`D-03`（Helper JS 里 `.zcode` 数据目录的回退字面量）、`D-07`（macOS 发布签名终态与 Helper 随包的 Node 底座）、`D-08`（macOS x64 发布位）仍是待裁定。
