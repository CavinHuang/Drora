# CUA 引擎（`packages/zcode-cua`）对齐 Spec

用户指令（2026-12-01 原话）：「引擎侧也要全面对齐，并且需要看一下开源版的 zcode 中这部分的实现，并且在这部分开源版的实现基础上进行补齐官方版本的实现。当你补齐了这些实现之后，你可以试着继续使用 e2e 的方式来对比你实现的方式和官方的差距这样的一个功能对比 我们的目标是让我们的 cua 插件完整的拥有官方插件的能力所有的能力都对齐，包括实现部分」。

承接 `specs/mac-cua-helper-app-alignment.md` §九续（台账 94：Helper JS 69 个自有模块 63 个逐 token 相等）。
本 spec 管引擎侧：SDK 包 `packages/zcode-cua`（Computer Use runtime、工具面、broker 客户端、Helper
安装／拉起／校验、宿主侧 helper host），目标是与官方发行版的同部分能力对齐、实现逐声明对齐。
2026-12-01 完成时对的是官方 4.0.0；2026-12-09 起对齐基线改为官方 4.2.0（用户裁定，台账 108），
R1 引擎已按 4.2.0 重对齐（§八、台账 109），R3 宿主侧已于 2026-12-10 对 4.2.0 重核并重锚（§九、台账 110）；
R2（Windows 原生插件）的重钉见 `specs/win32-cua-4.0.0-native-alignment.md` §15。

## 一、参照物

官方闭源，引擎代码分散在三件发行产物里；开源树（`a4b444514`）只有占位包。

| 代号 | 产物 | 形态 | 覆盖面 |
| --- | --- | --- | --- |
| 开源占位包 | `packages/zcode-cua`（a4b444514，31 个文件） | `@zcode/zcode-cua@0.6.6`「API-compatible placeholder package」：`package.json` exports 图、13 个入口 `.js`（恒返回 unavailable）与 `.d.ts` 契约 | **公开 API 面**（名字、签名、类型）。开源树里 `packages/services`、`packages/desktop`、`packages/ui`、CLI 各包都按这套契约 import |
| R1 | node-repl-host `dist/mcp/server.js`（4.0.0）内嵌的 `packages/zcode-cua/dist/index.js` | 未压缩 esbuild bundle（ESM，1.58MB；21 个 `__esm` 懒模块带 `src/…ts` 路径标签，其余平铺） | Computer Use runtime、工具面、session、mac 原生源、broker 客户端、Helper 安装／拉起／校验／本地开发授权、standalone 拉起、vendor-shared，以及一份服务端模块副本（与 Helper SEA 同源） |
| R2 | Helper SEA（`df1923cb…2b97`） | CJS bundle | broker/server 服务端；台账 94 已对齐 |
| R3 | `app.asar` 内 `/out/host/index.js`（Electron main，2.46MB） | **压缩**产物（标识符混淆，`i(fn, "原名")` 保留函数名） | 宿主侧模块：`CuaHelperHost`、`createProductCuaHelperHost`、生命周期、MCP server resolver、权限 broker 配置注入、orphan reaper、refresh marker |

- R1 的仓内锚：`packages/zcode-cua/upstream/zcode-cua-0.6.6.index.js`（取自 3.19.1 桌面随包 node-repl-host
  0.7.0，standalone 化三处适配见文件头）。与 4.0.0 的 R1 只差两处：`ZCODE_CUA_HELPER_BUILD_ID` 钉扎
  `pipeline-346289-60f20117` → `pipeline-347905-3bc8a247`，一处标识符改名 `digest2` → `digest`（打包噪声）。
  对照一律用仓内锚；本仓侧把 `__ZCODE_CUA_HELPER_BUILD_ID__` define 成锚里的值。
  **2026-12-09 起对照改用 `upstream/zcode-cua-0.6.6.r1-4.2.0.index.js`**（官方 4.2.0 随包 node-repl-host 0.7.2
  的同一段，三处适配同口径）；旧锚原样保留，只作历史对照与差分依据，见 §八。
- R1 里引擎自己代码之外还打进了第三方：zod v4 两份、zod v3（给 MCP SDK 用）、`@modelcontextprotocol/sdk`、
  ajv、ajv-formats、fast-uri、hono。对照时按位置段与名字排除。
- R1 末尾的服务端模块副本（`BROKER_METHODS`、`UNPORTED_NORMALIZATION_STAGES`、`ensureWindowsHelperForked`
  一段）在本仓由 Helper 包提供（台账 94 的对照范围），引擎对照时排除。

## 二、公开 API 面：以开源占位包为底

本仓包的文件骨架已经与开源占位包同名同位（`index.js`、`broker.js`、`broker-server.js`、`broker-socket-path.js`、
`broker-in-process.js`、`broker-ports.js`、`broker-helper-constants.js`、`broker-helper-health.js`、
`frame-contract.js`、`host-display-contract.js`、`request-access-contract.js`、`pip-session.js`、
`pip-session-node.js` 与各自的 `.d.ts`、`package.json` exports 图）。规则：

1. **契约名不缺**：开源 `.d.ts` 的每个导出名在本仓都要有（值或类型）。
2. **占位实现换成官方实现**：`.js` 入口的恒 unavailable 桩按 R1／R3 换成真实现；开源树里本来就是真值的
   文件（`broker-ports.js`、`broker-helper-constants.js`、`host-display-contract.js`、`broker-socket-path.js`
   的常量等）保持与开源同文。
3. **多出来的名字**：官方实现需要、开源契约没有的导出可以留（超集），但类型面要能被开源 `.d.ts` 的
   消费方原样通过 typecheck。
4. 开源包的 `test/availability.test.ts`（断言占位包恒 unavailable）与 `vitest.config.ts` 不适用于真实现，
   不随包带入；本仓以 `test/` 下的 node 测试为准。

2026-12-01 逐文件核对结果（本仓 vs a4b444514）：

- `.js` 值导出：13 个入口里 12 个是开源的超集；`broker-server` 走 `export *`，契约 33 个名字除
  `CuaProductHelperWorkspaceRegistry`（三件发行产物里都没有该类，开源 `.d.ts` 也只有类型声明；此前已按
  死面退役）外都有实现名。
- `.d.ts`：缺 `CuaRequestAccessStatus`、`CuaRequestAccessStatusSchema`（`request-access-contract.d.ts`）与
  `CuaProductHelperWorkspaceRegistry`（`broker-server.d.ts`）；多出 `injectPermissionBrokerConfig`、
  `isAuthorizedOfficialZCodeCuaPluginServer`、`omitUnbrokeredZCodeCuaAgentMcpServers` 三个旧名与
  `BrokerAuthRejectedError`、`brokerExchange`、`brokerRuntimeDir`、`delay`、`isWindowsNamedPipePath`、
  `pruneStaleBrokerSockets`（官方实现确有的内部面）。
  - 2026-12-01 处置：两个 request-access 类型名已在 `src/request-access-contract.ts` 作为纯类型导出补齐
    （形状逐字取自开源占位包）。
  - `CuaProductHelperWorkspaceRegistry` 不补：开源占位包的 `.d.ts` 里只有声明，4.0.0 的三件发行产物里都没有
    这个类的实现（此前已按死面退役，见 `src/broker/server/index.ts` 注释）；只补一个运行时不存在声明是
    ghost 导出，比缺名更坏。本仓零消费方。
  - `CuaHelperError` 的类型声明此前抄的是开源占位包的 message-first 形态，实现一直是官方 `helperErrors.ts` 的
    `constructor(code, message?, options?)`（包内 100+ 处抛出点全是 code-first）；`broker.d.ts` 改为按官方
    签名声明。开源占位包的 `broker-in-process.js` 占位桩（台账 87，逐字相同）里那一句
    `new CuaHelperError("Computer Use is not available…")` 因此把文案落进 `code`——它不进产品链（构建期被
    onResolve 指到真装配），保持逐字相同不动。

## 三、现状测量（2026-12-01）

**本轮落地后**（`node tools/parity-engine-js.mjs`）：官方自有声明 613 个／57.3K token，本仓 605 个／57.3K token；
**EQUAL 600 / DIFF 5（全是 §四.3 的有意分歧，指纹钉在基线）/ ONLY-IN-OFFICIAL 0 / ONLY-IN-OURS 0**；另有 8 个
官方侧死代码（懒包装保住、从入口不可达，本仓 ESM 源被 tree-shake）。下面是本轮开始前的测量。

方法：把 R1（仓内锚）与本仓包根入口 `packages/zcode-cua/index.js` 的 esbuild bundle（ESM、第三方 external）
都过同一 esbuild 打印器，切成顶层声明（`__esm` 懒模块下钻到内部声明），规范化 token 后按声明名配对。

- R1 顶层声明 2,306 个／272K token；剔除第三方与 R1 末尾的服务端副本后，引擎自有约 1,011 个声明／66.6K token。
  本仓 734 个声明／61.8K token。
- 按名配对上的 678 个里：**EQUAL 369**、**DIFF 117**（改动量 o/r 1,517／1,391 token、214 个 hunk）；
  **只在官方的引擎声明 333 个／14.1K token**；**只在本仓的声明 248 个／12.3K token**。
- 差距的构成：
  1. **Helper 安装／拉起／校验整块是压缩版草稿**。本仓 `src/broker/server/{helper-installer,helper-launcher,
     helper-verifier,trust-policy,region-constants,…}.ts` 与 `refresh-marker.ts`、`orphan-reaper.ts` 是从更早
     的压缩 bundle 反混淆出来的稿子：函数名是 `JC`、`Dh`、`Mie`、`$ie` 这种压缩名，import 是
     `basename as Bre` 式别名，文件头自注「还原草稿，不参与编译」，`broker/server/index.ts` 靠映射表把
     压缩名改回契约名。R1 里同一块是带真名的未压缩代码（`buildHelperOpenArgs`、`verifyCuaHelperBundle`、
     `createCuaHelperInstaller`、`ensureStandaloneHelperLaunched`…约 70 个函数），模块边界清楚
     （`src/broker/server/{execFileHelpers,helperRuntimeTrustPolicy,macosSystemCommands,machoArchs,
     helperLaunchGuard,helperLauncher,helperVerifier,helperLocalDevAuthorization,helperInstaller}.ts`、
     `src/broker/shared/{cua-env,cua-constants,cua-version}.ts`、`src/broker/{helperErrors,helperConstants,
     socketPath}.ts`、`src/vendor-shared/*`）。这一块按名配对全部失败。
  2. **117 个配对上有差异的声明**：`AccessibilitySession`（改动 300 token）、`createComputerUseRuntime`（74）、
     `PermissionBrokerClient`（64）、`ensureStandaloneHelperLaunched`（93）、`resolveStandaloneInstallRoot`（44）、
     `launchHelperApp`（44）、`helperLogDirectory`（47）、`resolveBrokerSocketPath`（56）等。
  3. **只在官方的声明**里可确认的功能缺口：`helperLogLines`、`pruneHelperLogs`（Helper 日志按行落盘与
     7 天保留）；其余待逐条甄别（多数是第 1 项的真名版本）。
  4. **只在本仓的声明**：第 1 项的压缩名版本，以及待甄别的多出项。
- 宿主侧模块（R3，压缩）本仓已有还原（`product-helper-host.ts`、`helper-host.ts`、
  `permission-broker-config.ts`、`permission-broker-client.ts`、`windows-helper-host.ts`、
  `helper-permission-request.ts`、`refresh-marker.ts`、`orphan-reaper.ts`），R3 无法做 token 对照，验收口径见 §六.3。

## 四、方法

### 4.1 对照工具（入库）

`packages/zcode-cua/tools/parity-engine-js.mjs`：R1 仓内锚 vs 本仓包根 bundle，逐声明对照。

- 声明切分：顶层语句；`__esm` 懒模块下钻到内部声明（懒／平铺是打包形态差异，不参与配对）；跳过
  import、`__export(...)` 接线、esbuild runtime 助手、R1 的 `var X;` 前置声明与 `X_exports = {}`。
- 配对键：声明名去掉 esbuild 改名序号（懒模块标签不参与）。
- 排除段（R1 侧）：第三方（按位置段与名字族）与末尾的服务端副本。位置段以仓内锚为准固定登记。
- 归一项同 Helper 对照：品牌词（ZCode↔Drora）、esbuild 改名序号、`import_node_process.default`→`process`、
  数字字面量按数值。
- 判级 `EQUAL` / `DIFF` / `ONLY-IN-OFFICIAL` / `ONLY-IN-OURS`；非 `EQUAL` 的声明必须登记在基线
  `tools/parity-engine-js-baseline.json`（类别同 Helper：`intentional` / `pending-ruling` 等）并钉指纹；
  官方锚随上游更新时重跑。`--hunks <声明名>` 打印差异块。
- 本仓 bundle 的构建选项与宿主 `scripts/build.mjs` 一致（ESM、node、node24、`__ZCODE_CUA_HELPER_BUILD_ID__`
  define），第三方与 Helper 包 external。

### 4.2 模块重建规则（引擎自有代码）

1. **以 R1 的模块布局为准**：模块名、文件位置、声明顺序随 R1 的 `src/…ts` 标签与平铺顺序。
2. **真名**：声明名、参数名、局部名一律用 R1 的原名；esbuild 的改名序号在本仓源里去掉（同模块内
   不冲突时直接用基名）。
3. **整块转写**：R1 里成模块的代码用 `tools/debundle-engine.mjs` 机械落成 ESM 源——esbuild 对懒模块的输出
   形态是「不依赖模块级状态的 function 声明被提到懒包装外面、其余顶层语句在 `__esm({ "src/…ts"() {…} })` 里、
   export 变成作用域顶部的前置声明加包装体内赋值」，工具按 21 个路径标签还原模块边界，把 require／import 头回成
   import（去掉 esbuild 改名序号）、删 `init_x()` 调用与前置声明、赋值回成 `export const`／`export class`；
   再由对照工具要求逐声明相等，不靠手抄。重跑工具必须产出与盘上一致的文件（单模块与整段两种调用都验过）。
   - Drora 在官方模块上的有意分歧不手改进生成文件，登记在工具的 `DRORA_PATCHES` 表里（§四.3），工具找不到
     补丁锚点就直接失败；只加 TypeScript 标注、不改变输出 token 的标注登记在 `TYPE_HINTS`。
   - 草稿迁移按「符号」而不是按名字：用 TypeScript 类型检查器判断每个引用是否解析到草稿文件的顶层声明或从草稿
     import 的名字，只改这些引用（压缩名只有两三个字母，按名字全局替换会误伤别处的同名局部变量——第一版就
     把 `mcp/session.ts` 的局部变量 `bh` 改成了 `HELPER_GHOST_CURSOR_OVERLAY_ARG`）。
   - 迁移后草稿里只剩 R3 独有的声明（桌面主进程那份压缩 bundle 的还原：`CuaHelperHost` 的支持函数、orphan
     reaper、refresh marker、Windows helper host、权限 broker 配置），仍是压缩名——它们不在 R1 里，没有未压缩
     的原文可对照；名字只能从 R3 的 `i(fn,"原名")` 注解恢复，本轮未做（§六.3）。
4. **R3 来的宿主侧模块**保持现稿（已按 `i(fn,"原名")` 还原到函数名级），只修与 R1 交界处的名字。
5. **类型**：公开入口（`broker-server.d.ts` 等）的类型面以开源 `.d.ts` 为准；模块内部的参数类型能保住
   就保（重建模块是 R1 原样的 JavaScript，`.ts` 里按 JS 写，`strict: false` 下可编译）。

### 4.3 有意分歧（允许不等，登记基线）

| 类别 | 内容 | 依据 |
| --- | --- | --- |
| `identity` | Helper 身份串：应用名、显示名、bundle id（`dev.zcode.cua-helper` → `dev.drora.cua-helper`，`.dev` 同理） | `specs/drora-rename.md` 豁免区 2 的 2026-09-28 修订（用户裁定 Helper 身份 Drora 化） |
| `identity` | 用户数据目录 `~/.zcode` → `~/.drora`（`resolveZcodeHome` 一类） | 台账 79（用户裁定数据一律进 `.drora`） |
| `build-profile` | `ZCODE_CUA_HELPER_BUILD_ID` 的来源：官方在 bundle 里已折叠成字面量，本仓走构建期 define | 本仓 CI 注入；对照时 define 成锚里的值即相等 |
| `layout` | 服务端模块副本不在引擎包里（本仓由 Helper 包提供） | 台账 66／87 的包划分（SDK 不反向依赖 Helper） |
| `route-a` | `resolveCuaHelperInstallPlan`（`allowUnsignedDistribution`）、`ensureStandaloneHelperLaunched`（随包分支透传 `allowUnsignedDistribution`／`DRORA_CUA_HELPER_EMBEDDED_BUILD_ID`／`_VERSION`）、`launchHelperApp`（`DRORA_CUA_HELPER_ADHOC_DISTRIBUTION === "1"` 时成对传逃生旗） | Drora 的随包 Helper 是 adhoc 签名（没有官方 TeamID）；`specs/mac-cua-helper-app-alignment.md` §七.0 路线 A。2026-12-01 全栈审查发现 `runtime.ts` 懒复活两处漏传：打包态 Helper 300s 闲置自灭后 agent 侧懒复活必败，已补齐并入基线（引擎 EQUAL 598 / DIFF 7 有意） |
| `passthrough` | `createCuaHelperInstaller` 把 `embeddedBuildId`／`version`／`allowUnsignedDistribution` 透传进默认安装计划（官方只传 env 与 bundledAppPath） | 同 spec §六：桌面包装层从随包 .app 的 Info.plist 读出的真实构建身份要进安装期望；官方靠调用方自备 `plan`，本仓的桌面侧（`desktopCuaHelperInstaller.ts`、services `node.ts`）按透传写 |
| `version` | `resolveCuaHelperRuntimeVersion`：打包态优先取显式注入的随包 Helper 版本 | 官方 Helper 版本恒等于应用版本；Drora 不一定相同（同 spec §六） |
| `build-id` | `ZCODE_CUA_HELPER_BUILD_ID` 来自构建期 define `__ZCODE_CUA_HELPER_BUILD_ID__`（dev 为空串），官方 bundle 里已折叠成字面量 | 本仓由 CI 注入；dev 态为空串才让 `resolveExpectedCuaHelperBuildId` 的 dev runtime env 覆盖可达（旧稿把字面量写死后不得不把官方的 `embeddedBuildId.trim() \|\| runtimeOverride` 翻过来，现在顺序回官方） |
| `require` | `expandVarsAndUser` 里 `createRequire(import.meta.url)("os")` 代替官方的 CJS `require("os")` | 官方源码是 CJS `require`，靠宿主 bundle 顶部注入的 `require`；本仓包的 ESM 产物要能被直接 import（测试与 `services` 直接加载） |
| `route-a`（R3） | 宿主侧 `resolveCuaHelperLiveCodeRequirement` 多 `adhocDistribution === true` 分支（产品 bundle id 以 identifier 锚复核）；`CuaHelperHost.doStart` 读 `DRORA_CUA_HELPER_ADHOC_DISTRIBUTION` **同时**决定 `allowUnsignedLauncherLocalDev`、`allowExternalBrokerClientLocalDev` 与 `adhocDistribution` | 同上路线 A：官方 4.0.0 的 `CuaHelperHost` 只认 `isUnsignedHelperLocalDevRequested(env)`（严格 TeamID 锚或隔离 dev id），随包 Helper 是 Developer ID 签名；Drora 随包 Helper 是 adhoc 签名。官方 launcher 旗与 broker-client 旗是对称的（R3：`yl(env)`／`yl(env)\|\|d0(env)`），分发标记对两旗同等生效。**2026-12-01 修复**：此前只给 launcher 旗加了分发分支，broker-client 旗漏加——adhoc 包的桌面宿主自身过不了 Team 签名门，Helper 拉起后把宿主的 health 探针当未签名对端拒掉（exit-log 200+ 条 `peer verification failed`），路线 A 的产品态 E2E 在 HEAD `1c64d2c95` 上就过不了。登记在 `tools/parity-host-r3-baseline.json` |
| `drora-owned`（R3） | `clearCuaProductHelperAgentEnvUnavailable`（pending recovery generation 显式清除；`packages/services` 的 `cuaAgentEnvironment` 消费）；`createScopedLogger`（官方 Windows 宿主用 Electron 主进程 scoped logger 工厂，不在 CUA 段，本仓以静默实现占位） | 官方 4.0.0 R3 段无这两个声明；前者是本仓自有扩展，后者是跨段依赖的占位。登记在同上基线 `ONLY-IN-OURS` |

除上述之外出现的差异一律按「还原错位」修掉，不新增兜底分支。

### 4.4 宿主侧（R3）对照方法

R3 是压缩产物，不能逐 token 对照；`tools/parity-host-r3.mjs`（`pnpm check:host-r3`）按「函数／类」粒度做结构对照：

- 参照物：官方 `app.asar` → `out/host/index.js`，经官方参照登记表解析（`tools/official-reference.mjs` 的 `macAppAsar`：
  随包位置或持久参照目录里哈希等于登记值的那一份；§九）。两道钉——整件 sha256 登记在登记表，载荷 sha256 登记在
  `tools/parity-host-r3-baseline.json` 的 `official.sha256`；`--baseline <基线.json>` 可换一份基线（测试用它验证第二道钉）。
  参照既不是登记的那一份、也不在本机时打印 `官方参照不可用` 并退出 1，不降级成跳过；确实不在本机时打 `[SKIP]` 退出 0（CI 无此前提）。
- CUA 宿主段：切片规则见 §九.1（4.0.0 时的锚是 `var SN="ZCODE_PLUGIN_ID"` … `i(Ab,"createCanonicalCuaHelperInstaller")`，
  终点在 4.2.0 里已不存在）。同名声明（如 `readJsonObject` 在 R3 里另有 MCP 配置的异步版）按段内优先配对。
- 官方侧：带 `i(fn,"Name")` 注解的顶层函数与 `static{i(this,"Name")}` 类，取注解里的官方名；本仓侧：
  `src/broker/server/` 的 11 个宿主侧还原稿逐个顶层函数／类（§九.3 删掉 `canonical-installer.ts` 之后）。
- 结构指纹＝丢弃标识符，保留关键字、运算符、属性名、数值与品牌归一后的字符串的 token 序列。压缩与 TS 形态
  归一：`!0`／`!1`→布尔；括号透明；逗号序列；`i(fn,"Name")` 包装只走被包装函数、独立注解语句与类 static 块
  跳过；类只比成员；TS 类型标注／类型实参／`as`／`!` 不记；本仓源按 TS 解析（否则 `new Promise<void>` 会被
  当成 `<`／`>` 比较）。
- 判级 `EQUAL`／`DIFF`／`ONLY-IN-*`；非 EQUAL 必须登记在 `tools/parity-host-r3-baseline.json` 且指纹一致。
- R1 已逐 token 对齐的官方模块（台账 95 的 21 个）与落在别处的声明（`broker-ports.js`、`socket-path.ts`、
  `packages/services` 的 PiP 会话服务与 standalone 状态发射）只做存在性核对（记「经 R1 锚覆盖」），不重复比结构。
- `--hunks <声明名>` 打印 LCS 多 hunk 差异。

## 五、实施计划（2026-12-01 完成情况）

1. ✅ 对照工具入库＋基线＋单测（`test/parity-engine-js.node-test.mjs` 9 项；`pnpm check:engine-js`）。
2. ✅ Helper 安装／拉起／校验整块按 R1 重建：21 个官方模块（`src/broker/shared/*`、`src/broker/{helperErrors,
   helperConstants,socketPath}`、`src/broker/server/{execFileHelpers,helperRuntimeTrustPolicy,macosSystemCommands,
   machoArchs,helperLaunchGuard,helperLauncher,helperVerifier,helperLocalDevAuthorization,helperInstaller}`、
   `src/vendor-shared/*`）；`broker/server/index.ts` 的 Helper 管理四项改成官方模块真名导出；`trust-policy.ts`
   清空后删除；`drora-helper-locations.js`、`broker-helper-constants.js`、`socket-path.ts` 改为引用官方模块；
   钉着压缩名的三个测试同步改。
3. ✅ DIFF 逐条修（`mcp/session.ts`／`client.ts`／`tools.ts`／`runtime.ts`）：`AccessibilitySession` 成员顺序与
   静态 `MAX_MODEL_VISIBLE_TREES`、`createComputerUseRuntime` 与 standalone 拉起链换成官方原文、`app_ref` 的
   0.5.x zod 对象分支（`sharedAppProperties` 等 5 个声明）删除、`SURFACE_KINDS`／`SURFACE_RELATIONS`、
   `BrokerClient`／`PermissionBrokerClient` 字段顺序、`ENSURE_BROKER_COOLDOWN_MS` 等常量；只在本仓的声明归零。
4. ✅ 公开 API 面：补 2 个类型名；`CuaHelperError` 声明改官方签名；1 个缺名按死面不补（§二）。
5. ✅ E2E 功能对比（`tools/parity-e2e.mjs`）：L1 只读 10 场景、L2 注入 4 场景全部 MATCH（§六.4）。
6. ✅ 门禁、落地、记忆（台账 95，`1c64d2c95`）：见文末「验证记录」。
7. ✅ R3 宿主侧还原稿按官方 4.0.0 对齐（2026-12-01 续，用户指令「继续完成 R3 的对齐实现」「跟官方的一致」）：
   - 216 个压缩名按 `i(fn,"原名")` 注解恢复成官方声明名（TypeScript 类型检查器按符号解析改名，15 文件 659 处；
     `broker/server/index.ts` 的「压缩名→契约名」映射层全部改成真名导出；此前 `isOfficialZCodeCuaPluginCandidate
     as isAuthorizedOfficialZCodeCuaPluginServer` 的别名是**错位**——两者在官方是不同函数，已改正）。
   - 行为对齐 4.0.0：`createCuaProductMcpServerResolver` 删掉旧版「无 CUA MCP server 且 Helper 未运行时预热拉起」
     的分支（官方 4.0.0 直接返回原列表）；`createLaunchServicesLauncher` 回官方 `throw new CuaHelperLaunchAttemptError(e)`
     （此前多一层 `instanceof` 守卫）；Windows 宿主 fork 参数末位补 `--ghost-cursor-overlay`（官方 `K7`，产品链恒开）；
     `shouldRunCuaScreenCaptureProbe` 由开源占位桩的恒 `false` 换成官方实现（`options?.includeFunctionalProbes === true
     && state === "granted"`）；Helper 版本回落字面量 `3.17.2` 改随 `ZCODE_VERSION`（官方 R3 `gm="4.0.0"` 即编译期
     `__ZCODE_VERSION__`）。
   - 清理：`helper-installer.ts` 里与 R1 `helperInstaller.ts` 重复的 `compareHelperVersions`、`helper-verifier.ts` 里官方
     R3 段无引用的 3 组死常量删除；orphan-reaper 的 `messageOf`／`helperLogLines`／`pruneHelperLogs` 按官方名恢复。
   - 工具 `tools/parity-host-r3.mjs`＋基线＋单测 4 项（`test/parity-engine-js.node-test.mjs` 共 13 项）；`pnpm check:host-r3`。
8. ✅ `verify:mac` 动态段落地（2026-12-01 续）：`tools/parity-helper-wire.mjs`——段 A 启动门两侧对照（官方与本仓 Helper 同一产品发射向量，exit 2／stderr／exit-log JSONL 一致）、段 B wire 矩阵（本仓 Helper，期望值从官方 SEA 载荷解析：IPC v3、5 条 `invalid_request` 文案、43 方法表、`version_mismatch` 文案），MATCH 15 / DIFF 0，接入 runner 第 6 段阻断；旧 harness 删除。官方 Helper 的 wire 面本身不可质询（peer 门只放行 Team `8A5X4JJ39T` 对端），是发行形态硬边界。
9. ✅ 路线 A 修复（见 §四.3 `route-a` 行）：`adhoc-distribution-profile.mjs` 的 launcher 导入源改到 R3 的 `helper-launcher.js`、过期 `handle.token` 断言换成 R10 认证模型的 `pluginAuthority`／`socketPath`、离线段 A/B 接入 `pnpm test` 链（此前是独立脚本，门禁抓不到）；产品态 E2E 段 C1/C2 本机 ALL OK。
10. ✅ 全链路只读 E2E（会话内脚本，不入库）：SEA Helper ← `CuaHelperHost`（LS 发射 → 预留 socket → health） ← 引擎 `createComputerUseRuntime` ← `createCuaProductMcpServerResolver`，13/13 PASS。
11. 勘误：台账 95 的 `parity-e2e.mjs` 有一条 `capture_app` 场景——它不是 MCP 工具（官方 14 工具面无此项）而是 broker 方法，两侧都抛 `Unknown Computer Use tool` 才被判 MATCH，并没有真的比到截图；已换成带 `include_screenshot` 的 `get_app_state` 两条。L1 重跑 10/10 MATCH。
12. 未做：Windows／Linux 实机 E2E。

## 六、验收

1. **静态**：`node tools/parity-engine-js.mjs` 通过——引擎自有声明里非 `EQUAL` 的全部在基线里且指纹一致；
   报告 EQUAL／DIFF／ONLY-IN 数字与上轮对照。
2. **API 面**：`node tools/parity-api-surface.mjs`——13 个入口的值导出与 `.d.ts` 名字集相对开源占位包无缺项
   （允许超集），列出超集项。
3. **R3 宿主侧模块**：`node tools/parity-host-r3.mjs` 通过（§四.4）——CUA 段每个带官方名注解的函数／类在本仓
   都有同名声明（经本仓还原稿或 R1 官方模块覆盖），结构指纹 EQUAL 或登记在基线；行为以 E2E 与既有 node 测试为准。
4. **E2E 功能对比**（`tools/parity-e2e.mjs`）：
   - 两侧引擎＝官方锚（standalone 可加载）与本仓包根 `index.js`，各自 `createComputerUseRuntime()`；
     **接同一个 Helper broker**（本仓 dev 产物、私有 socket），这样比出来的差异只来自引擎。
   - 场景分层：L0 不依赖 Helper 的纯函数面（schema 解析、错误分类、key chord 归一、app_ref 解析）；
     L1 只读工具（`list_apps`、`get_app_state`、`capture_app`、`application_info`）——不注入输入、
     不激活应用、不弹 TCC，用户在场可跑；L2 注入类工具（`click`、`type`、`key`、`scroll`、`drag`，
     对自建测试靶）——按 `HIDIdleTime` 空闲守卫，机器有人用时不开跑。
   - 判级：结果去掉动态字段（时间戳、base64、socket 路径、session id）后逐字段比：`MATCH` / `DIFF`（列出字段）/
     `SKIP(原因)`。两侧结果相同（含都抛同样的错）算 MATCH——错误路径也是契约；只有两侧不同且差异来自授权态
     才记 SKIP。
   - 两个执行口径（第一版在这里出过假 DIFF）：①两侧各用自己的会话键；②Helper 的快照基线缓存按 (pid, window)
     记、不分会话，两侧先后观察同一窗口时后跑的必然拿到 `no_change`，所以「首次观察」用 `disable_diffing`
     两侧强制整树来比，另比一次普通观察（两侧都是重复观察）。
   - 报告落 `out/`，结论写进本 spec「验证记录」。
5. **门禁**：`pnpm typecheck` ×4、`pnpm lint`、`architecture:check`、Helper 包与引擎包测试、CLI 全量对基线、
   `verify:pre-push`；真实结果如实回填。

## 七、决策记录

- 2026-12-01 用户指令见文首。「在开源实现基础上补齐官方实现」按 §二 的四条规则执行：文件骨架与契约跟开源
  占位包，实现跟发行产物。
- R1 用仓内 0.6.6 锚而非重新从 4.0.0 切段：两者只差 build id 钉扎与一处标识符，锚的 standalone 化适配
  （三处）是 E2E 加载官方引擎的前提。
- 宿主侧 R3 模块不做逐 token 重建（压缩产物无法可靠还原局部名），但**声明名**可以按 `i(fn,"Name")` 注解可靠恢复：
  2026-12-01 续按官方名恢复全部 216 个声明（§四.4）。局部名保持压缩形态，不做猜测性改名。

## 验证记录（2026-12-01，门禁环境剥离 `ZCODE_*` 与官方预装工具目录）

- **静态对照**：`node tools/parity-engine-js.mjs` 通过——官方自有声明 613 个，EQUAL 600 / DIFF 5（基线 `intentional`，
  指纹一致）/ ONLY-IN-OFFICIAL 0 / ONLY-IN-OURS 0 / 官方侧死代码 8。反打包工具整段与单模块两种调用重跑，21 个生成文件
  与盘上逐字节一致。
- **引擎包**（`packages/zcode-cua`）：`tsc --noEmit` 0 错；`pnpm build` 通过（含 d.ts 导出面检查）；`pnpm test` 通过
  （restored-smoke、embeddedBuildId 接线、发射契约 E2E、tool-layer smoke、tool-surface、lazy-discovery-bridge、
  dts-export-parity、工具单测 9 项）。
- **下游**：根 `pnpm typecheck` 0 错；CLI `turbo run typecheck --force` 0 错；UI 与桌面 E2E typecheck 通过；
  node-repl-host（内联引擎包根产物）构建通过、11 个文件 80 个测试通过。
- **E2E 功能对比**（`pnpm check:e2e`，本机 dev Helper、产品分发 profile）：L1 只读 10 场景 MATCH 10 / DIFF 0；
  L2 注入 4 场景（`--layer L2 --target-bundle-id com.apple.TextEdit`，靶子是后台打开的空白 TextEdit 文稿，机器空闲
  30 分钟、屏幕未锁时跑，跑完强退未保存）MATCH 4 / DIFF 0。两侧结果去掉时间戳、base64、socket 路径后逐字段相同。
- **Helper 包**（台账 94 的产物，本轮只重建不改动）：`verify:mac` 全过，5b 静态对照 EQUAL 63 / DIFF 6。
- **全套门禁**：四道 typecheck 0 错；lint 719 警告 0 错误（上一轮 801：迁移后草稿里 244 个失效 import 被清掉）；全量
  `architecture:check` 与 `--changed` 0 违规（新文件登记进既有的 `drora-cua-unmanaged-new-files` 准入）；双清单
  Vitest、CI CLI bundle 本地镜像、`docs-stale`、`db:schema:check`、第三方声明检查通过（`packages/zcode-cua/package.json`
  是登记了哈希的第三方输入，改脚本后重生成声明）。
- **基线差集**：CLI 全量测试相对基线新增失败 0；node 单测仍只 R1.3 ×2（基线既有，与本轮无关）。
- **R3 宿主侧对齐（2026-12-01 续）**：`node tools/parity-host-r3.mjs` 通过——宿主侧声明 EQUAL 144 / DIFF 2（路线 A
  有意分歧，指纹钉基线）/ 经 R1 锚覆盖 87 / ONLY-IN-OFFICIAL 0 / ONLY-IN-OURS 2（Drora 自有，钉基线）；引擎
  `parity-engine-js` 仍 EQUAL 600 / DIFF 5 有意 / 0 / 0；`packages/zcode-cua` `pnpm test` 通过（含工具单测 13 项）、
  `pnpm build`＋d.ts 重生成通过（28 个跟踪的编译产物同步改名）；根 `pnpm typecheck` 0 错。同时 Helper
  `helperMain.js` 的 `startup-claim-timeout` `.catch` 兜底按用户裁定「跟官方的一致」移除，Helper JS 静态对照转为
  EQUAL 64 / DIFF 5（macOS 侧零行为级分歧）。
- **续（2026-12-01 午）**：
  - `pnpm verify:mac` 全 PASS、**跳过 0 段**（此前一直跳过的动态段已落地：第 6 段 `helper wire parity` MATCH 15 / DIFF 0）。
  - 路线 A：`adhoc-distribution-profile.mjs` 产品态 E2E 段 C1（全链 launch → health → live 复核 → permission_status）与 C2（严格门 fail-closed）ALL OK；修复前在 HEAD 上同样 `health_timeout`（根因见 §四.3 `route-a` 行）。
  - 全链路只读 E2E 13/13 PASS；引擎 `parity-e2e` L1 10/10 MATCH（口径勘误后）。
  - ax_native 行为矩阵（`native/reverse/parity/parity-matrix.mjs`，当前定版产物 `485325d4…` 对官方 4.0.0 `ax_native.node`；测试靶 `/tmp/cua-parity/CUA-Parity-Target.app` 被 `/tmp` 清理过，先 `bash native/reverse/parity/target/build.sh` 重建）：
    **A 层**（136 导出全位置类型突变）25,012 个形态 same 25,012 / diff 0 / stable 0 / timing 0 / no-sig 20；
    **R 层**（真实读链）104 用例 same 101 / order-sensitive 3（`captureApp/pid+wid`、`captureApp/decoy`、`sweep/apps`：首跑效应，换序消失，两侧各自 exact）/ stable 0 / timing 0 / noisy 0 / blocked 0；
    **B 层**（受控注入）已完成 87 例 same 52 / noisy 23 / order-sensitive 7 / timing 5 / **stable 0 / diff 0 / crash 0**——键盘层（`pressKey`／`typeText` × `ToPid`／`ToPidVerified`／`Global` × 全部修饰键组合、方向键、功能键、分页键）全覆盖；非 same 项全是时序量化噪声（`timing-only`＝两侧各自确定性、dt 差 0–1ms；12 例两侧自噪音都 exact）。鼠标／拖拽／滚动／后台窗口段**未跑完**：04:41 矩阵的会话事件 tap 检测到用户在场（输入空闲 0.8s）后按设计收起测试靶等待，我停掉了进程；待机器再次空闲 ≥10 分钟时续跑 `--tiers B --skip-global`（非前台段）与 `--only-global`（前台段）。
    C 层（ghost／PiP 真实开窗）默认不跑。
  - `packages/zcode-cua` `pnpm test` 通过（含新增 adhoc 离线段与工具单测 13 项）；`packages/zcode-cua-helper` `pnpm test` 通过；根 `pnpm typecheck` 0 错；lint 0 错误、新文件 0 警告；`architecture:check --changed` 0 违规；`licenses check` 通过（两个 `package.json` 改脚本后重生成声明）。
- **未做**：Windows／Linux 实机的 E2E。

## 八、对齐基线改向官方 4.2.0（2026-12-09，台账 108、109）

### 8.1 起因

上游 v4.2.0 合并的 S1 段（`specs/upstream-v4.2.0-migration.md` D7）删除了 services 侧的
`cua-permission-broker/cuaHelperInstaller.ts`（`createCanonicalCuaHelperInstaller` 等 4 个导出），全部调用点改用闭源包出口
`createCuaHelperInstaller`。被删的包装层做的是 Helper 架构名归一。本仓还原稿当时仍是官方 4.0.0 形态（校验器用
`includes` 直接比对），只跟随开源侧的删除，Intel mac 的 Helper（Mach-O 读出 `x86_64`，期望 `x64`）会被判
`verification_failed`。官方 4.2.0 把归一挪进了闭源引擎，所以引擎必须同步。

### 8.2 官方事实（R1，逐行差分）

node-repl-host 0.7.2 的 `dist/mcp/server.js`（5,081,055 字节，sha256
`014d4e66b23230ebcaafbfc5ec4f25d1d0488b55a4e2a43997b7cb114ef078a0`）相对 0.7.1：按横幅切出的 `packages/zcode-cua/dist/` 模块有 77 段、70 个路径，逐路径比对 67 个路径（74 段）逐字节相同；不同的 3 个路径里
只有内嵌的引擎 `packages/zcode-cua/dist/index.js` 是 CUA 引擎自身的变化（共 10 个变更块、+53 / −35 行），另两个差在切到段尾的
node-repl-host 产品代码，不是 CUA 模块的变化。

| 变化 | 0.7.2 bundle 行号 | 本仓落点 |
| --- | --- | --- |
| 新增 `isCuaHelperError(value)`，即 `value instanceof CuaHelperError` | 74270 | `src/broker/helperErrors.ts` |
| 新增 `canonicalizeCuaHelperArch`：`x64` / `x86_64` / `x86_64h` / `amd64` 归 `x64`，`arm64` / `aarch64` 归 `arm64`，其余返回裁剪后的原值 | 74723 | `src/broker/server/helperVerifier.ts` |
| `verifyCuaHelperBundle` 的可执行文件架构校验由 `archs.includes(plan.arch)` 改为 `archs.some((arch) => canonicalizeCuaHelperArch(arch) === plan.arch)` | 74772 | 同上 |
| `normalizeHelperArch` 改为委托 `canonicalizeCuaHelperArch`，结果不是 `arm64` / `x64` 时照旧 `install_failed` | 75632 | `src/broker/server/helperInstaller.ts` |
| `BrokerClient.claim`：捕获到 `verification_failed` 时清掉 `claimPromise` 后重新抛出，其余失败照旧吞掉 | 102190 | `src/mcp/client.ts` |
| `BrokerClient.ensureBrokerForRetry`：同类失败把冷却时间清零后重新抛出 | 102287 | 同上 |
| `ZCODE_CUA_HELPER_BUILD_ID` 钉扎 `pipeline-347905-3bc8a247` → `pipeline-364708-f472766a` | 74405 | 反打包工具的 build-id 补丁锚、对照工具的 `ANCHOR_BUILD_ID` |
| 打包噪声：`socketPath` 模块块整体后移到 `helperErrors` 之后（原文不变）、`BrokerClient` 之前补 `init_helperErrors()`、esbuild 标识符后缀重排（`error622`） | — | 无需落位（本仓是未打包的 ESM 源） |

桌面宿主 bundle（`app.asar`，sha256 `0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b`）是同一形态：压缩后的
`canonicalizeCuaHelperArch` 的调用出现 2 处：`i(_0,"canonicalizeCuaHelperArch")` 与 `r($c,"canonicalizeCuaHelperArch")`（名称首字节偏移 318397299、320236405，调用起点 318397293、320236399，均从零起算；初稿写成了 `readExecutableArchs` 的命中位置 318397024、320236133，第一版更正又把开引号 318397298、320236404 写成了注解起点，S4 独立复核后更正为名称首字节并分别记录两处调用），校验写作
`if(!c.some(l=>_0(l)===t.arch))`；`createCanonicalCuaHelperInstaller` 出现 0 处。

### 8.3 本仓改动

1. **新锚** `upstream/zcode-cua-0.6.6.r1-4.2.0.index.js`（整文件 sha256
   `029709d1ec04cbd510d3cbb285668271f1799c393ccf0330d6ee0c40efdcfd23`）。派生口径与 0.6.6 锚逐行反推一致：正文 = runtime helper 块
   （36 行，取自同一 bundle `[:124, :1939)`，与旧锚逐行相同）+ 模块横幅 + 模块段（去掉段尾空行，express 行改
   `__require("express")`）+ `export { createComputerUseRuntime };`。两项反向验证：旧锚按此口径与 0.7.1 的段只差 4 行
   （构建标识 1 行、`digest2` → `digest` 3 行），helper 块与新 bundle 顶部逐行相同。旧锚原样保留。
2. **对照与反打包工具换锚**：`tools/parity-engine-js.mjs` 的 `ANCHOR_FILE`、`ANCHOR_BUILD_ID`；`tools/debundle-engine.mjs` 的
   build-id 补丁锚与生成文件头；`tools/parity-e2e.mjs` 的官方侧缺省路径；基线 `tools/parity-engine-js-baseline.json` 的
   `anchorSha256` 与 `ZCODE_CUA_HELPER_BUILD_ID` 一条指纹（其余 6 条有意分歧指纹不变）。
3. **源码**：反打包工具按新锚重跑整段，21 个生成文件里 18 个只变文件头的出处行，3 个带官方增量
   （`helperErrors.ts`、`helperVerifier.ts`、`helperInstaller.ts`）；`src/mcp/client.ts` 不在懒模块范围，两处按 8.2 的原文
   手工同步，逐声明对照判 EQUAL。Drora 有意分歧（补丁表 `DRORA_PATCHES`、身份串）原样保留。
4. **编译产物**：`tsc -p tsconfig.json` 的 js twin 43 个、`tsc --declaration --emitDeclarationOnly` 的 d.ts twin 47 个、esbuild 的
   `mcp` 四入口 4 个，按与 `build` 脚本相同的命令重建；改动前后各做一次可复现核对，都是逐字节相同。
5. **回归测试** `test/engine-420-delta.node-test.mjs`（11 条，接入包 `test` 脚本）：归一函数、`verifyCuaHelperBundle` 的架构
   判定、`normalizeHelperArch`、`isCuaHelperError`、`claim` 与 `ensureBrokerForRetry` 对 `verification_failed` 与其它失败的
   两种走向、成功缓存与冷却语义。

### 8.4 验证记录（2026-12-09，门禁环境剥离 `ZCODE_*` 与官方预装工具目录）

- **逐声明对照** `node tools/parity-engine-js.mjs` 通过：官方自有声明 615 个（4.0.0 时 613，新增的两个函数），EQUAL 600 /
  DIFF 7（全是既有登记的 `intentional`，指纹钉基线）/ ONLY-IN-OFFICIAL 0 / ONLY-IN-OURS 0。换锚而不改源码时工具如实报出
  7 项未登记差异（新增函数 2、DIFF 3、构建标识指纹、锚哈希），同步后才转绿。
- **反打包可复现**：工具重跑整段，21 个生成文件与盘上逐字节一致。
- **先红后绿**：同一份新测试在缝合前的引擎（HEAD 导出）上加载即失败（缺 `canonicalizeCuaHelperArch` 导出）；行为级前后对照——
  读出 `x86_64`、期望 `x64`，缝合前拒绝（`verification_failed … do not include x64`），缝合后通过。
- **引擎包**：`typecheck` 0 错；`pnpm test` 退出码 0（8 个测试脚本与 2 个 `node --test` 文件：工具单测 13 条、新增 11 条）。
- **下游**：node-repl-host `build` 通过、`vitest` 11 个文件 80 条通过；根 `pnpm lint` 退出码 0，新测试文件 0 警告；
  `pnpm test:architecture` 62 / 62；`pnpm architecture:check` 0 违规；`node scripts/licenses.mjs check` 通过（包 `package.json`
  改了测试脚本，第三方声明已重生成）；根 node 单测相对合并前基线新增失败 0；全量 typecheck 的 36 条仍是上游合并的跨段倾斜，
  无新增。
- **Helper 包 `pnpm test`**：`node --test` 部分 109 条，108 通过、1 失败。失败的是 `in-process-restoration.test.mjs` 的参照钉值
  （钉 4.0.0 的 `server.js` 哈希，本机官方应用已是 4.2.0），属合并前就有的本机参照漂移。已核对它比的两段切片在 0.7.2 里逐行
  相同、只是整体后移 18 行（`helperRuntimeLogger` :122017–122032，`inProcessBroker` :122035–122079）；钉值随在途的官方参照登记表
  （`wip/cua-s1-rework-400`）重钉，本提交不动该测试，避免与停放分支冲突。

### 8.5 未做（登记当时；2026-12-10 的处理见 §九）

- R3 宿主库对 4.2.0 的逐声明重核，以及 `tools/parity-host-r3.mjs` 重锚：它的切片终点锚 `createCanonicalCuaHelperInstaller` 在
  4.2.0 的 `app.asar` 里已不存在。——**已做**（§九.1、§九.2）。
- 包内 `broker/server/canonical-installer.*`（4.0.0 时镜像开源包装层的还原稿）在官方 4.2.0 里没有对应物、现已无消费方，随 R3
  重锚一并删除。——**已做**（§九.3）。
- Helper JS 对照基线的 Helper 构建标识、`in-process-restoration` 测试钉值，随官方参照登记表重钉。——**已做**
  （`specs/mac-cua-helper-app-alignment.md` §十一）。
- 引擎 L1 功能对比（`check:e2e`）对 4.2.0 锚重跑。——**已跑**（§九.4）；Windows／Linux 实机未跑。

## 九、R3 宿主侧对 4.2.0 的重核与重锚（2026-12-10，台账 110）

### 9.1 切片规则（`tools/parity-host-r3.mjs`）

- 参照：官方 4.2.0 `app.asar`（整件 sha256 `0768f37ce7b01365d59f2d63e74f849611dffaa1cd050997d438d75dd56bdd1b`）里的 `out/host/index.js`，
  载荷 sha256 `c3aa100a7eb30902d5065eeaaf482a07cd7b3aadca82a1a3c143c29f874f33d0`（4.0.0 时是 `1786210866423edbedabd8a1961411b59dafd0a832d3cd2b7f9f934e0ea86c81`）。
- 起点：`"ZCODE_PLUGIN_ID"`（连引号的字面量）必须在格式化后的整件里恰好出现一次，出现零次或多次直接失败。
- 终点：起点之后第一条带注解 `createCuaPipSessionService` 的声明。
- 切片之后的绊线（`afterSliceProblems`，问题计入 `diff`）：切片之后、与本仓宿主侧还原稿同名的官方声明只允许豁免表里的
  三个通用名——`readString`（6 处）、`readJsonObject`（MCP 配置文件的异步读取函数；本仓同名声明是 product-helper-host 里的同步版）、
  `formatErrorMessage`（MCP 配置模块的私有函数；本仓同名声明在 `execFileHelpers`）；且切片之后的第一条声明必须仍是
  `projectSelectionId`。这两条防的是终点锚漂移后切片悄悄变短或变长。

### 9.2 重核结果（默认与严格模式都通过）

| 项 | 数 |
| --- | --- |
| `EQUAL` | 140 |
| `DIFF` | 2（`resolveCuaHelperLiveCodeRequirement`、`CuaHelperHost`；路线 A 的有意分歧，hunk 构成与 4.0.0 相同，登记在基线且指纹未变） |
| 经 R1 锚覆盖 | 88 |
| `ONLY-IN-OFFICIAL` | 0 |
| `ONLY-IN-OURS` | 2（`clearCuaProductHelperAgentEnvUnavailable`、`createScopedLogger`；已登记） |

`verifyCuaHelperBundle`、`canonicalizeCuaHelperArch` 在本仓已是 4.2.0 形态（上游缝合提交 `6b8403cae`）。

### 9.3 删除 `broker/server/canonical-installer.*`

`src/broker/server/canonical-installer.ts` 及其构建产物是 4.0.0 时镜像开源包装层的还原稿；官方 4.2.0 里没有对应物，`packages/zcode-cua` 内外都已无消费方，随重锚删除（`HOST_SIDE_FILES` 由 12 个减为 11 个）。

### 9.4 验证记录（2026-12-10，门禁环境剥离 `ZCODE_*` 与官方预装工具目录）

- 引擎包 node 测试：`official-reference` 22、`parity-engine-js` 14、`s1-tools-parity` 13，全部通过、0 跳过。新增回归覆盖切片起点
  不唯一、切片之后出现未豁免的同名声明、终点之后第一条声明变了、载荷与基线不是同一份（`--baseline` 指向改错载荷哈希的临时基线，
  期望 `官方载荷与基线不是同一份`）、`--baseline` 不存在。
- `tools/parity-host-r3.mjs` 默认与 `--require-full-coverage` 都通过。
- 引擎 L1 功能对比（`tools/parity-e2e.mjs --layer L1`，对 `upstream/zcode-cua-0.6.6.r1-4.2.0.index.js`，同一个本仓 dev Helper）：
  10 个场景 **9 MATCH／0 DIFF／1 SKIP**（留档 `out/cua-repin-420/parity-e2e-L1.{log,json}`，不入库；上一版写成「9 个场景、8 MATCH」，
  是没回读落盘日志的笔误，返修复核指出后更正）。SKIP 的是 `list_windows(不存在的 bundle)`：两侧返回同一条
  「list_windows could not read the accessibility window list (Accessibility not granted …)」文案，被 TCC 守卫按文案判成「授权态不明」，
  不计 MATCH——`coverageGaps=1`，严格模式下这一跑会失败。这是守卫按文案判别的保守结果，没有改工具去把它判成 MATCH。
- **未执行**：L2 与 Windows／Linux 实机；独立复核、CI 见台账 110。
