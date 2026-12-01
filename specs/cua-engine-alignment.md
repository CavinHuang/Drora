# CUA 引擎（`packages/zcode-cua`）对齐 Spec

用户指令（2026-12-01 原话）：「引擎侧也要全面对齐，并且需要看一下开源版的 zcode 中这部分的实现，并且在这部分开源版的实现基础上进行补齐官方版本的实现。当你补齐了这些实现之后，你可以试着继续使用 e2e 的方式来对比你实现的方式和官方的差距这样的一个功能对比 我们的目标是让我们的 cua 插件完整的拥有官方插件的能力所有的能力都对齐，包括实现部分」。

承接 `specs/mac-cua-helper-app-alignment.md` §九续（台账 94：Helper JS 69 个自有模块 63 个逐 token 相等）。
本 spec 管引擎侧：SDK 包 `packages/zcode-cua`（Computer Use runtime、工具面、broker 客户端、Helper
安装／拉起／校验、宿主侧 helper host），目标是与官方 4.0.0 发行版的同部分能力对齐、实现逐声明对齐。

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
| `route-a` | `resolveCuaHelperInstallPlan`：显式 `allowUnsignedDistribution` 让产品态走 `allowUnsignedLocalDev` 校验 | Drora 的随包 Helper 是 adhoc 签名（没有官方 TeamID）；`specs/mac-cua-helper-app-alignment.md` §七.0 路线 A。官方 4.0.0 两份发行包里都没有这个选项 |
| `passthrough` | `createCuaHelperInstaller` 把 `embeddedBuildId`／`version`／`allowUnsignedDistribution` 透传进默认安装计划（官方只传 env 与 bundledAppPath） | 同 spec §六：桌面包装层从随包 .app 的 Info.plist 读出的真实构建身份要进安装期望；官方靠调用方自备 `plan`，本仓的桌面侧（`desktopCuaHelperInstaller.ts`、services `node.ts`）按透传写 |
| `version` | `resolveCuaHelperRuntimeVersion`：打包态优先取显式注入的随包 Helper 版本 | 官方 Helper 版本恒等于应用版本；Drora 不一定相同（同 spec §六） |
| `build-id` | `ZCODE_CUA_HELPER_BUILD_ID` 来自构建期 define `__ZCODE_CUA_HELPER_BUILD_ID__`（dev 为空串），官方 bundle 里已折叠成字面量 | 本仓由 CI 注入；dev 态为空串才让 `resolveExpectedCuaHelperBuildId` 的 dev runtime env 覆盖可达（旧稿把字面量写死后不得不把官方的 `embeddedBuildId.trim() \|\| runtimeOverride` 翻过来，现在顺序回官方） |
| `require` | `expandVarsAndUser` 里 `createRequire(import.meta.url)("os")` 代替官方的 CJS `require("os")` | 官方源码是 CJS `require`，靠宿主 bundle 顶部注入的 `require`；本仓包的 ESM 产物要能被直接 import（测试与 `services` 直接加载） |

除上述之外出现的差异一律按「还原错位」修掉，不新增兜底分支。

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
6. 门禁、落地、记忆：见文末「验证记录」。
7. 未做：R3 宿主侧还原稿的函数名恢复（§六.3）。

## 六、验收

1. **静态**：`node tools/parity-engine-js.mjs` 通过——引擎自有声明里非 `EQUAL` 的全部在基线里且指纹一致；
   报告 EQUAL／DIFF／ONLY-IN 数字与上轮对照。
2. **API 面**：`node tools/parity-api-surface.mjs`——13 个入口的值导出与 `.d.ts` 名字集相对开源占位包无缺项
   （允许超集），列出超集项。
3. **R3 宿主侧模块**：函数名集与字符串字面量集相对 R3 的 CUA 段一致（`i(fn,"name")` 的名字集、报错文案、
   env 键、常量），行为以 E2E 与既有 node 测试为准。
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
- 宿主侧 R3 模块不做逐 token 重建（压缩产物无法可靠还原局部名），验收口径见 §六.3。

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
- **未做**：R3 宿主侧还原稿的函数名集与字面量集核对（§六.3）；SEA 形态与 Windows／Linux 实机的 E2E。
