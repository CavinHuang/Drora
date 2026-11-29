# CUA 三插件全量对齐结果（2026-11-19）

本文记录本轮 CUA 三插件对官方资产的全量对齐结果：P1 computer-use 插件 wrapper、P2 CUA 引擎还原包、P3 node-repl 宿主。全部内容取自本轮差异确认、施工（outcomes）、反查（recheck）与门禁数据，只记本轮事实，不作未取证推断。

## 0. 范围与对照基准

| 插件 | 本仓对象 | 官方对照资产 |
| --- | --- | --- |
| P1 | `apps/drora-cli/packages/zcode-cua-plugin`（wrapper） | 官方 computer-use 0.6.5 cache（`~/.zcode/cli/plugins/cache/zcode-plugins-official/computer-use/0.6.5`）；官方仓 wrapper 树 `git ls-tree fec9759`（8 文件）；sha 级甄别另用 0.5.13/0.5.14/0.6.3/0.6.4 四版 cache |
| P2 | `packages/zcode-cua`（CUA 引擎还原包） | 官方 0.6.5 切段 `upstream/zcode-cua-0.6.5.index.js`、0.6.3 切段、官方 3.18.2 host bundle `/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js`、官方仓 `fec9759`（=v3.18.2）占位树 |
| P3 | `apps/drora-cli/packages/node-repl-host`（node-repl 宿主） | 官方 node-repl-host 0.7.0 插件 bundle `~/.zcode/cli/plugins/cache/zcode-plugins-official/node-repl-host/0.7.0/dist/mcp/server.js` 与 app 内 GLM bundle server.js（字节偏移互证） |

总量：P1 差异 5 项 / 施工 6 项；P2 差异 24 项 / 施工 25 项；P3 差异 15 项 / 施工 12 项。施工项中 engineering-keep：P1×4（P1-2/3/5/6）、P2×5（P2-20/21/23/24/25）、P3×3（P3-10/11/12）。

## 1. 差异清单与处置（位置 + 官方证据 + 处置）

### 1.1 P1 `apps/drora-cli/packages/zcode-cua-plugin`

| # | 位置 | 差异摘要 | 官方证据 | 处置（施工项 · 结果） |
| --- | --- | --- | --- | --- |
| 1 | `scripts/check-version-coherence.mjs:1-491` | 同名资产深度分叉：官方以 workspace producer 单基准检查 6 个消费方 `workspace:*` 协议；我方 491 行为"依赖锁 producer"基准 + upstream.json provenance/.gitlab CI 字面量/implementation contract 自研扩展面，官方六消费方检查面缺位；本地 `--check` 实测 exit 1，与台账 43:668 登记的"verbatim 休眠、不接 CI"口径漂移 | 官方 0.6.5 `scripts/check-version-coherence.mjs:28-35`（六消费方列表）、`:36` `const workspaceProtocol = "workspace:*";`、`:79`/`:95` 契约拒绝文案、`:103` `const expected = producerPackageJson.version;`、`:115`/`:137` 门禁文案 | **P1-1**（follow-official，完成）：补 `:105-118` 消费方协议门的等价覆盖——六包 producer 依赖断言表（desktop/services=`@drora/drora-cua: workspace:*`；node-repl-host/core/adapters=`link:../../../../packages/zcode-cua`；wrapper=`@zcode/zcode-cua: catalog:`），置于 readInstalledRuntimePackage 之前，漂移打出官方同款文案并 exit 1。**P1-2**（engineering-keep，完成）：491 行逐面甄别收口，台账 43④ 与 `producer-scripts.md` 的 verbatim 口径勘误（见 §2） |
| 2 | `scripts/sync-skill-from-zcode-cua.mjs:1-115` | 官方 `sync-skill.mjs` 为 11 行单拷贝（monorepo 内 producer → wrapper）；我方改名并扩为 115 行：外部 producer 仓源解析、upstream.json provenance 写入、catalog 40 位 commit pin 校验、producer git status 干净守卫、版本回写 | 官方 0.6.5 `scripts/sync-skill.mjs` 全 11 行：`:6` 源路径 `resolve(packageRoot, "../../../../packages/zcode-cua/plugin/skills/computer-use/SKILL.md")`、`:9-10` mkdir+copyFile、`:11` 完成日志 | **P1-3**（engineering-keep，完成）：零改动维持 + 台账 43⑤ 登记。施工前 sha 级取证推翻任务前提：本仓 115 行与官方缓存 0.5.13/0.5.14/0.6.3/0.6.4 同名脚本逐字节相同（0.6.4 世代面，0.6.5 收缩为 11 行时删除），经升级裁定按"整体 verbatim + 世代精确化"登记（见 §2） |
| 3 | 包内无 `.zcode-plugin-seed.json` | 官方 cache 有该文件、我方源码包无；经 `git ls-tree fec9759` 实证该文件不在官方仓 wrapper 树内，为 zcode CLI marketplace/filesystem 安装期写入 cache 的元数据 | 官方 cache seed json 全文（hash/marketplace/plugin/pluginVersion/source/version 六字段）；`git ls-tree -r --name-only fec9759 -- apps/zcode-cli/packages/zcode-cua-plugin/` 8 文件不含该件 | **P1-4**（follow-official，完成）：维持源码包不补件（与官方源树形态一致），判定落台账 47；明令 diff 扫描不得误报缺件、禁止手工补齐；marketplace 安装形态如需对齐由发行/安装管线在安装时生成 |
| 4 | `package.json:13-24` | 4 处字段分歧：①`sync:skill` 指向改名脚本；②多 `bump:producer`/`check:baseline` 两入口；③`test` 为 node -e 空操作+中文注释（官方为 `pnpm run build && node --test tests/*.node-test.mjs`，官方 cache 内实无 tests/ 目录，同为悬空）；④`@zcode/zcode-cua` 官方 `workspace:*` vs 我方 `catalog:`（悬空休眠声明，workspace 包 `@drora/drora-cua` 替代 producer 安装 + `pnpm-workspace.yaml:15` 排除 install） | 官方 0.6.5 `package.json:13`（sync:skill）、`:18`（test）、`:22`（`"@zcode/zcode-cua": "workspace:*"`）；diff -u 实测仅 1 hunk（`@@ -10,16 +10,18 @@`）恰 4 处分歧，其余字段逐字节一致 | **P1-5**（engineering-keep，完成）：四处全部落在台账 43（ledger:668-671、:678、:684-685）已裁定范围，零代码变更维持 |
| 5 | `scripts/bump-zcode-cua-producer.mjs`、`scripts/check-cua-baseline.mjs`、`scripts/resolve-pnpm-invocation.mjs`、`docs/producer-scripts.md` | 我方多出 4 件自研维护面，官方 0.6.5 cache 与官方仓 fec9759 树双侧均无；仓内引用链活跃无悬空（package.json 两休眠入口、check-version-coherence.mjs 修复提示、脚本互引、producer-scripts.md 登记） | 官方 cache 顶层资产 10 件（排除 node_modules），scripts/ 恰 5 件（check-sdk/check-version-coherence/computer-use-client/sync-cache/sync-skill）；`git ls-tree fec9759` wrapper 树 8 文件（scripts 仅 3 件）；登记见 `specs/drora-divergence-ledger.md:664-673`（台账 43） | **P1-6**（engineering-keep，完成）：冻结确认项，零变更即验收。反查以 sha 级实测证实三件脚本与官方 0.6.4 世代底稿逐字节一致（官方 0.6.5 删除），与 engineering-keep 登记互证（见 §2/§3） |

### 1.2 P2 `packages/zcode-cua`

| # | 位置 | 差异摘要 | 官方证据 | 处置（施工项 · 结果） |
| --- | --- | --- | --- | --- |
| 1 | `src/mcp/session.ts:304`、`:607-618`、`:764`（调用面 `:5003/:5174/:5258`） | 保留官方 0.6.5 已删除的会话粘滞显示选择面（selectedDisplayId 字段、selectDisplay/selectedDisplay/clearSelectedDisplay 三方法、clear() 复位行），与 per-call `options.displayId` 两套写入路径并存 | 切段 `:39428-39431`（字段表处仅剩孤立注释）、`:39738-39747`（clear() 无 display 复位）、全文件 rg 四符号零命中、`:38546` 唯一通道 `{ display_id: options.displayId ?? null }` | **P2-1**（follow-official，完成）：整面退役，screenshot 调用改回官方无选择形态，cursor_position 描述同步删 selected_display 子句 |
| 2 | `src/mcp/session.ts:1004` 注释 | 「SURFACE_KINDS 共 9 种」计数写错（实为 8，5+3=8；:1294 同文件正字参照「8 kind 表」） | 切段 `:40674-40683` SURFACE_KINDS 数组恰 8 项，与我方 asSurfaceKind 判定值逐一相同 | **P2-2**（follow-official，完成）：注释勘误 9→8，纯注释零行为差 |
| 3 | `src/mcp/session.ts:1959-1992` | open_application 入参 schema 三件套（OPEN_APPLICATION_APP_PROPERTIES/openApplicationAppBranch/openApplicationAppArgJSONSchema）残留为死代码面，仅互相引用+导出 | 切段 `:44887-44889` REMOVED_TOOL_GUIDANCE 仅 open_application 一项；三常量及关联文案在 0.6.5/0.6.3 切片 rg 零命中 | **P2-3**（follow-official，完成）：三件套及全部导出删除 |
| 4 | `src/mcp/session.ts:2083-2118` | target 二次收窄工厂 elementTargetArg/coordinateTargetArg（含官方不存在的拒绝文案）为多余面，服务于官方已不存在的 zoom 工具 | 切段两工厂与拒绝文案零命中；官方 targetArg/targetArgNullable 定义于 `:40168-40188`，各工具 schema 直接引用，无二次收窄工厂 | **P2-4**（follow-official，完成）：两工厂及导出删除，zoomSchema 改回官方 targetArgNullable 形态 |
| 5 | `src/mcp/session.ts:2215-2233` | zoom 视觉重匹配函数 findSameCaptureVisualMatchInRawElements 为我方多余面，唯一消费点是 zoom handler | 切段函数名与拒绝文案零命中；官方同族仅 findFingerprintMatch（`:39222-39267`）/captureFreshFingerprintMatch（`:39305-39308`） | **P2-5**（follow-official，完成）：函数与导出删除；其验收门（TS2304 悬空调用）由 P2-8 的代修收口解除 |
| 6 | `src/mcp/session.ts:3748`、`:3770` | encodeScreenshotRaw 多算并多返回 originalBytes 字段：每次 include_screenshot 观察多付一次官方没有的全图 JPEG 编码，且该字段全仓零消费 | 切段 `:41671-41707` 全函数无 originalBytes，返回集为官方六字段（agentBytes/mediaFormat/geometry/finalQuality/shrinkTrail） | **P2-6**（follow-official，完成）：删除预编码与返回字段，返回集逐字对齐官方六字段 |
| 7 | `src/mcp/session.ts:3048` 注释 | 「SDK KEYALIASES 既有行为」与官方差一个下划线字符 | 切段 `:40280-40281`「SDK KEY_ALIASES 既有行为」（0.6.5 切段与 3.18.2 server.js 同文） | **P2-7**（follow-official，完成）：注释补下划线对齐官方 |
| 8 | `src/mcp/session.ts:3813-3930`（常量 `:3785`，handler 调用链 `:4854-4884`） | open_application 的 file URL 窗口校验链（五函数+FILE_URL_WINDOW_VERIFY_ATTEMPTS=30 常量+三条拒绝文案+attempts/delay 测试注入参数+handler baseline 采集与 verify 调用）在官方三权威源全部零存在，四份 spec 无登记无 engineering-keep | 切段 `:44887-44890` REMOVED_TOOL_GUIDANCE；八符号于 0.6.5/0.6.3 切片及 3.18.2 server.js（rg -bo）零命中；官方现役观察面 `:42361-42366` `observationTools = [listAppsTool, listWindowsTool, getAppStateTool]; displayActionTools = [];` | **P2-8**（follow-official，完成）：校验链整体退役，openApplicationTool 保留 R4.3 既定裸 ToolDef 形态；spec 补记一句；施工中经 escalate 授权代修前序 zoom 退役遗留的悬空调用（:3250）方使 typecheck 通过 |
| 9 | `src/mcp/session.ts:4987-4993` | isIncrementalSnapshotResult 官方 0.6.5 已删除（delta/no_change 在 0.6.5 是合法模型输出，官方以 lacksStructuredAppState 判定取代），我方保留并导出、仓库内零消费、无 engineering-keep 登记 | 切段 `:42355-42360` lacksStructuredAppState 原文（紧接 :42361 observationTools，无残留）；rg 切片零命中 | **P2-9**（follow-official，完成）：函数、行内注释、导出行及 mcp/session.d.ts 声明删除 |
| 10 | `src/mcp/session.ts:5309` | toolError2 函数签名多出未用第三参 `_cause?: unknown`（官方为两参，非 TS 类型必需） | 切段 `:42376-42382` `function toolError2(text, details)`；3.18.2 server.js:119172 同位两参 | **P2-10**（follow-official，完成）：签名收窄为官方两参 `(text, details?)` |
| 11 | `src/mcp/session.ts:7549-7567`（四 ToolDef `:7117-7218/7439-7461/7462-7481/7482-7497`、导出 `:7904`） | keyboardRuntimeTools 为官方 8 项表的 12 项超集：多 holdKeyTool/waitTool/readClipboardTool/writeClipboardTool 四个官方零命中 ToolDef，并经 tools.ts 流入 TOOL_DEF_BY_NAME；完全同构的 mouse 三残留已按台账 45 退役，四项未随同处置 | 切段 `:44184-44197` 官方 8 项表（KEYBOARD (4)/SEMANTIC (1)/PASTE (1)/RUNTIME (2)）直入 `:44198-44202` TOOL_DEF_BY_NAME（官方 14 项）；四符号 45106 行切段全文零命中 | **P2-11**（follow-official，完成）：四 ToolDef 本体、数组注册、导出与 tools.ts 注册退役，数组恢复官方 8 项；TOOL_DEF_BY_NAME 实际 24→20 项（=官方 14 + R4.3 保留 6，验收数字勘误已落 spec :184-188）；MCP 暴露面 TOOL_NAMES 14 项不受影响 |
| 12 | `src/mcp/client.ts:1301-1313` | pip_session_context 注入被加了 `method === "capture_app"` 方法门（官方对所有方法无条件注入），且载荷缺 action_title 字段 | 切段 `:38693-38704` callBroker 首 12 行无任何方法门，注入 session_id+条件 turn_id+条件 action_title；3.18.2 server.js 字节 4519055 唯一出现处同形态 | **P2-13**（follow-official，完成，依赖 P2-12）：去方法门，恢复官方三字段条件注入形态（token 级与官方全等） |
| 13 | `src/mcp/client.ts:1067-1075` | parsePipToolRequestContext 未解析 meta.title→actionTitle（trim 后 slice(0,120)），上下文字段集缺 actionTitle；runtime.ts:64/202 类型与消费面已备 | 切段 `:38477-38486`（title 解析、非空并入返回对象）；台账 :573-575 已认定 actionTitle 为官方 0.6.5 真字段 | **P2-12**（follow-official，完成）：按官方形态补 title→actionTitle 解析，d.ts 返回类型同步 |
| 14 | `src/mcp/client.ts:1407-1429` | 目标应用证据登记门多出 open_application 方法，且为其追加官方没有的 pid 兜底 startTargetAppDisplayLookup 二次查询链（额外一次 application_info RPC） | 切段 `:38787-38795` 门为两元集 {capture_app, activate_application}，函数到 recordBrokerTargetApp(evidence) 即结束；3.18.2 server.js 交叉验证无 open_application 分支 | **P2-14**（follow-official，完成）：门收窄为官方两元集（application_info 直通保留），删 pid 兜底段 |
| 15 | `src/mcp/client.ts:1220-1229` | win32 操作上下文与结果回收对方法本身加了可选链（windowsOperationContext?. / acceptWindowsOperationResult?.）且 opts?.kind 容忍 undefined，为官方没有的防御分支（G7 双保险） | 切段 `:38620-38625` 直调形态 `session?.windowsOperationContext(params, opts.kind === "action")`；3.18.2 server.js 两直调命中、方法级可选链零命中 | **P2-15**（follow-official，完成）：去方法级可选链与 opts 容忍，回归官方直调（保留 session 级可选链）；行为变化=会话对象缺该方法时由静默跳过变 TypeError（官方形态） |
| 16 | `src/mcp/client.ts:39,64` | PermissionBrokerClient 多出官方没有的 nowMs 选项与实例字段，类内无任何读取，纯多余面 | 切段 `:37498-37530` 构造体止于 authenticateParams，无 nowMs；3.18.2 server.js rg -F 固定串 `options.nowMs ?? Date.now` 全 bundle 仅 4494160 一处（RefreshGate 构造） | **P2-16**（follow-official，完成）：删 nowMs 字段与构造赋值，时钟注入仅保留在 PermissionBrokerRefreshGate |
| 17 | `src/runtime.ts:254-255` | closeSession 自加 `if (!context) return;` 静默守卫，官方无此分支（context 缺失时官方在 sessionKeyFor 处 TypeError） | 切段 `:44983-44986` 仅有 session 存在性检查；dist server.js 字节偏移 @4790424 切片同文 | **P2-17**（follow-official，完成）：删守卫并收窄形参为必选 RuntimeContextLike；全链 grep 无 closeSession 调用方，零适配 |
| 18 | `src/runtime.ts:296-303` 与 `:377` | exit log 路径双偏差：①根解析器借用 XC（resolveCuaHelperInstallRoot 语义）而非官方 resolveStandaloneInstallRoot，三场景目录与官方不同；②launchHelperApp 调用传装配 env，官方单参缺省 process.env | 切段 `:44851-44865` resolveStandaloneInstallRoot（SAFE_VARIANT 逐字含 preview 分支）、`:44873-44875` helperLogDirectory、`:45035` 单参调用点；dist @4785647/@4792624 同文 | **P2-18**（follow-official，完成）：补还原官方 resolveStandaloneInstallRoot+helperLogDirectory，helperExitLogPathFor 改走该链、调用点回落单参；XC 本体及其两处消费保留 |
| 19 | `src/runtime.ts:315-320` | ensureStandaloneHelperLaunched 自加 `if (!socketPath) return;` 死代码守卫（装配后 socketPath 恒为非空返回），形参类型 `string \| undefined` 比官方宽 | 切段 `:45000-45005` 平台判定之外无任何 socketPath 空检查 | **P2-19**（follow-official，完成）：删守卫、形参收窄为 string；win32 腿与官方第三参 options={spawn} 按台账 16 边界维持不动 |
| 20 | `packages/zcode-cua/mcp/`（client/errors/session/tools 四件 .js+.d.ts；build 链 package.json:60） | 我方独有的 mcp/ 子目录产物面：官方包形态无任何 mcp/ 独立模块（内容系从官方单文件切段拆解还原），不在 exports 面，唯一生产消费方是根级 runtime.js，node-repl-host 运行链经 drora-cua-upstream-alias 整包替换为切段、完全不消费该目录 | `git ls-tree fec9759:packages/zcode-cua/` 29 文件全平铺无 mcp/；官方 server.js vendored 注释仅 5 条无任何 dist/mcp 引用；0.6.5 切段零相对 import | **P2-20**（engineering-keep，完成）：维持四件拆分与 tsc+esbuild 产物链不动，台账 48 登记拆分粒度豁免（见 §2） |
| 21 | `frame-contract/index.js`（单文件合并三模块）与根 `host-display-contract.js:1-6`（无 presentation/ 目录） | 官方真实 dist 以四个独立模块文件发布 frame-contract 三件与 presentation/host-display-contract.js，我方合并为单文件；三族内容已逐项在场 | 官方 server.js 字节偏移 4861607/4861786/4863116（frame-contract 三件）与 4848265（host-display-contract）vendored 注释 | **P2-21**（engineering-keep，完成）：维持不动，台账 49 登记"内容已逐常量还原、拆分粒度 engineering-keep"（见 §2）；反查 residual 见 §3/§6 |
| 22 | `package.json:65-69`（dependencies） | 三处字面差：@modelcontextprotocol/sdk `"1.29.0"` vs 官方 `"^1.27.1"`（spec 形态与版本双差）；express ^5.2.1 与 zod 4.6.5 为官方占位包声明所无 | `git show fec9759:packages/zcode-cua/package.json` dependencies 仅 SDK `^1.27.1` 一条；0.6.5 切段 `:121` express 外部 require（切段全量外部 require 仅 express×2+ajv 族）；官方切段 zod require/from 零命中（官方内联） | **P2-22**（follow-official，完成）：SDK spec 改为官方 `^1.27.1`（lockfile 仅 spec 字段更新不降级）。**P2-23**（engineering-keep，完成）：express/zod 维持并台账 50 登记（见 §2） |
| 23 | `src/`（27 件）、`test/`（8 件 .mjs）、`upstream/`（0.6.3/0.6.5 两切段） | 官方包形态（占位树）不含源码、工程测试与证据资产目录，属占位树与还原仓的结构性前提差而非缺口 | `git ls-tree fec9759:packages/zcode-cua/` 全树仅 README/package.json/tsconfig/vitest.config/test/availability.test.ts+12 对平铺出口文件（placeholder 包，zcodeCuaPlaceholder: true） | **P2-24**（engineering-keep，完成）：三目录维持不动，台账 51 登记豁免（见 §2） |
| 24 | `drora-helper-locations.js:1-36` | 官方包形态无此根级文件：我方装配适配件（DRORA_CUA_→ZCODE_CUA_ env 映射+Helper 安装根/名称解析），由根 broker-server.js 再导出并进 services node.ts 消费链 | `git ls-tree fec9759:packages/zcode-cua/` 29 文件清单无此件；登记链 LP09914（v3.17.1 preservation-owners.tsv:9915，D-frozen）+台账 17（ledger:146-162 env 键双轨机制） | **P2-25**（engineering-keep，完成）：维持现状零改动，台账 52 追加登记为已登记有意分歧（见 §2） |

### 1.3 P3 `apps/drora-cli/packages/node-repl-host`

| # | 位置 | 差异摘要 | 官方证据（server.js 字节偏移） | 处置（施工项 · 结果） |
| --- | --- | --- | --- | --- |
| 1 | `src/server.ts:56` | WORKER_KIND 常量字面 `"drora-node-repl-call"`，官方 `"zcode-node-repl-call"`（进程内部 workerData kind 标记，同文件闭合，rename 规则 8 字面覆盖但台账未登记） | @4870294 `var WORKER_KIND = "zcode-node-repl-call";` | **P3-8**（follow-official，完成）：恢复官方字面，注释附证据 |
| 2 | `src/server.ts:57` | 进程标题常量 `"drora-node-repl-mcp"`，官方 `"zcode-node-repl-mcp"`（ps 可见进程标识） | @4870336 `var NODE_REPL_MCP_PROCESS_TITLE = "zcode-node-repl-mcp";` | **P3-9**（follow-official，完成）：恢复官方字面；desktop E2E multisession 测试同名断言常量成对同步；docs/mcp-stateless-node-repl.md 同字面描述同步（全链 rg 发现的第三处消费点） |
| 3 | `src/server.ts:62-65` | CUA 文档根读 env 键 `DRORA_CUA_PLUGIN_ROOT`，官方 `ZCODE_CUA_PLUGIN_ROOT`；producer（built-in-node-repl.ts:41-44）被迫双注入两名，形成官方没有的同进程双名并存面 | @4870585+ `var cuaDocumentationRoot = resolve4(process.env.ZCODE_CUA_PLUGIN_ROOT ?? pluginRoot, "docs");` | **P3-3**（follow-official，完成）：host 改读官方名 + 删 producer 侧 DRORA_ 注入，双名面归零；plugin-marketplaces.md 过时描述随勘误 |
| 4 | `src/server.ts:382` | buildRequestMeta 读顶层 MCP _meta 命名空间键 `com.drora/request-context`，官方 `com.zcode/request-context`（跨进程契约键；我方 client 写 com.drora/* 与官方键名撕裂；互操作后果：发给上游 host 时 request-context 静默丢失、会话路由退化 UNTRUSTED_SESSION_KEY） | @4879912 `const parsed = requestContextSchema.safeParse(meta4?.["com.zcode/request-context"]);` | **P3-1**（follow-official，完成）：写方（adapters）与读方成对改键，5 个测试文件 7 处断言/注入同步，official-mcp-auth.ts 注释口径更新，台账 16 补销案注记 |
| 5 | `src/server.ts:20-22,350-356,363-368`（常量定义 `packages/shared/src/browser-use/nodeReplBroker.ts:6-7`） | 浏览器 broker 上游 env 常量值 `DRORA_NODE_REPL_BROWSER_BROKER_SOCKET/TOKEN`，官方 `ZCODE_NODE_REPL_BROWSER_BROKER_SOCKET/TOKEN`；属 ZCODE_* 键族改名，不在两键豁免清单，台账未登记 | @4830240 `var NODE_REPL_BROWSER_BROKER_SOCKET_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_SOCKET"; var NODE_REPL_BROWSER_BROKER_TOKEN_ENV = "ZCODE_NODE_REPL_BROWSER_BROKER_TOKEN";` | **P3-2**（follow-official，完成）：shared 常量单点改值（生产方/消费方/测试均经同源常量引用，零字面散布）；台账 53 登记；官方取证含 0.7.0 与 0.6.0/0.6.1 跨版本同值 |
| 6 | `src/tool-contract.ts:28-30` | 模型可见文案共享段品牌词 `"the Drora agent's privileges"`，官方 `"the ZCode agent's privileges"`（该段其余文字与 60000/30000/15000/120000 阈值逐字一致；rename 规则 4 字面覆盖，台账未登记） | @4868664 `var NODE_REPL_CAPABILITY_AND_ROUTING = "The code runs unsandboxed with the ZCode agent's privileges and skips Bash's dangerous-command approval, …"` | **P3-10**（engineering-keep，完成）：品牌词维持 Drora 形态零改动，台账 54 立"模型可见文案品牌词统一裁定锚"（见 §2） |
| 7 | `src/call-ledger/browser-broker-proxy.ts:48` | win32 命名管道前缀 `drora-node-repl-browser-`，官方 `zcode-node-repl-browser-`；同表达式 unix 分支 `znrb-` 却保留官方字面量，specs 全目录零备案 | @4838729 `input3.platform === "win32" ? `\\\\.\\pipe\\zcode-node-repl-browser-${randomUUID3()}` : join13(tmpdir2(), `znrb-${randomUUID3()}.sock`)` | **P3-6**（follow-official，完成）：整条三元恢复官方原文；附带提示项（bootstrap `node-repl-browser-broker.ts` win32 `drora-node-repl-${id}`）同批恢复官方字面 |
| 8 | `src/result.ts:202` | `_meta` 内联键 `"drora/nodeReplEmittedImage"` 与官方 `"zcode/nodeReplEmittedImage"` 字面量不同（跨进程 MCP tool_result _meta wire 键，不在两键豁免清单；plugin-marketplaces.md §14 曾误登为自研新增键） | @4868284（// src/result.ts 段 toMcpRunResult 返回体）`{ "zcode/nodeReplEmittedImage": true }`；全 bundle 该字面量仅 1 处；与官方插件包 @5055153（pass28 K2-13）互证 | **P3-5**（follow-official，完成）：字面量恢复官方值（附偏移中文注释），3 处测试断言成对同步，plugin-marketplaces.md §14 移出 only-ours 并留勘误段 |
| 9 | `src/result.ts:108,206`（常量定义 `apps/drora-cli/packages/contracts/src/interfaces/mcp.port.ts:172-173`） | 截图下标 meta 键值 `"drora/browserScreenshotContentIndices"`，官方 `"zcode/browserScreenshotContentIndices"` | @4861240 `var ZCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY = "zcode/browserScreenshotContentIndices";` | **P3-4**（follow-official，完成）：四键值在 mcp.port.ts 单点恢复 zcode/ 前缀，全链消费方经同源常量自动生效；两处注释/文档连带同步 |
| 10 | `src/result.ts:116,118`（常量 mcp.port.ts:183） | CUA App 身份 meta 键值 `"drora/nodeReplCuaApp"`，官方 `"zcode/nodeReplCuaApp"` | @4861341 `var ZCODE_MCP_NODE_REPL_CUA_APP_META_KEY = "zcode/nodeReplCuaApp";` | 同上，**P3-4**（完成） |
| 11 | `src/result.ts:121,123`（常量 mcp.port.ts:194） | browser_use 会话标签 meta 键值 `"drora/nodeReplBrowserUse"`，官方 `"zcode/nodeReplBrowserUse"` | @4861408 `var ZCODE_MCP_NODE_REPL_BROWSER_USE_META_KEY = "zcode/nodeReplBrowserUse";` | 同上，**P3-4**（完成） |
| 12 | `src/result.ts:122,124`（常量 mcp.port.ts:200） | computer_use 会话标签 meta 键值 `"drora/nodeReplComputerUse"`，官方 `"zcode/nodeReplComputerUse"` | @4861483 `var ZCODE_MCP_NODE_REPL_COMPUTER_USE_META_KEY = "zcode/nodeReplComputerUse";` | 同上，**P3-4**（完成） |
| 13 | `src/cua-broker.ts:34` | win32 命名管道名前缀 `drora-node-repl-cua-`，官方 `zcode-node-repl-cua-`（本轮两文件唯一残留字面量差异；语义零影响，定性为 rename 规则 8 机械产物，但未单独立项登记） | @4848635（// src/cua-broker.ts 段）`const socketPath = input3.platform === "win32" ? `\\\\.\\pipe\\zcode-node-repl-cua-${randomUUID5()}` : join14(tmpdir3(), `znrc-${randomUUID5()}.sock`)` | **P3-7**（follow-official，完成）：自行取证后恢复官方字面，与 P3-6 成对统一收口（若维持 drora- 须两处成对登记的约束因此未触发） |
| 14 | `src/server.ts:58` | pluginRoot 读取 env 键 `DRORA_PLUGIN_ROOT`，官方 `ZCODE_PLUGIN_ROOT`（Drora CLI producer 确实注入 DRORA_ 名，链路自洽；rename spec 规则 2 明文点名，属已裁决品牌键面。反查勘误：ZCODE_PLUGIN_ROOT 全仓零生产方注入，"producer 已注入双名"不成立，单侧改读官方名即断链） | @4870393 `var pluginRoot = process.env.ZCODE_PLUGIN_ROOT ?? process.env.CLAUDE_PLUGIN_ROOT ?? process.cwd();` | **P3-11**（engineering-keep，零改动销案）：维持现状，无需新登记（outcomes 记 done:false，处置即零改动保留） |
| 15 | `src/runtime-bridge.ts:3`（配套 `src/browser-bridge.ts:65-69` 双写） | browser 桥 Symbol.for 注册表键为 `"drora.node-repl.browser-control-bridge"`，官方 `"zcode.node-repl.browser-control-bridge"`；且我方双写两个 key（drora 名常量 + zcode 名字面量），官方仅写单 key。反查证实该项已登记：台账 25（ledger:229"browser 桥符号已 drora 化而 CUA 桥属冻结面"）与 plugin-marketplaces.md §5:134-136（双挂保证市场安装的上游 client 逐字可用），判定 intentional | @4832030 `var NODE_REPL_BROWSER_BRIDGE_SYMBOL = Symbol.for("zcode.node-repl.browser-control-bridge");`；官方消费方 browser-use-plugin/scripts/browser-client.mjs:2209 同字面量 | **P3-12**（engineering-keep，零改动销案）：双挂现状维持（drora 名+官方名双 key，两端皆可达），outcomes 记 done:false，处置即零改动保留 |

## 2. 方案中的 engineering-keep 项及理由

| 施工项 | 对象 | 保留理由（本轮取证） | 登记落点 |
| --- | --- | --- | --- |
| P1-2 | `check-version-coherence.mjs` 自研扩展面（catalog/lockfile 基准族、upstream.json provenance、.gitlab CI 字面量守卫、implementation contract） | ①基准面漂移与三自研面均系本仓双轨拓扑（workspace 还原包 `@drora/drora-cua` 替代 producer 安装）所迫，官方单仓形态在本仓无对应物；②两处契约拒绝文案漂移逐字登记（官方 "workspace producer…" ↔ 我方 "installed producer…"，读安装态 producer 的拓扑性改写）；③归属甄别诚实规则：官方 producer 仓（dev.aminer.cn/codegeex/zcode-cua.git）不可达，不能对官方 0.6.5 逐字核上的面不虚构官方归属。台账 verbatim 口径勘误为实态（"官方 producer 更新一代底稿+自研扩展面、休眠且无宿主"）；施工后 sha 级实测进一步精确化：本仓 491 行与官方 0.6.4 世代 478 行底稿同源（四面勘误为官方 0.6.4 世代面），0.6.5 实测 171 行 | 台账 43④ + `producer-scripts.md` |
| P1-3 | `sync-skill-from-zcode-cua.mjs` 115 行 | 官方 11 行版源路径依赖官方单仓 vendored producer，本仓还原包无 plugin/ 目录、运行即 ENOENT，拓扑不可直用；provenance/版本回写/catalog pin 校验是 producer 更新役次的信任链材料（防 skill 与依赖锁漂移，2026-08-20 catalog/upstream 漂移载因见脚本注释）；sha 级实测：本仓文件与官方缓存 0.5.13–0.6.4 四版逐字节相同，为官方 0.6.4 世代底稿（0.6.5 收缩删除），登记为"0.6.4 verbatim + 0.6.5 收缩删除 + engineering-keep 休眠保留"；休眠实证：无 catalog 条目，运行即 throw "The canonical zcode-cua catalog entry must pin one full producer commit" | 台账 43⑤ |
| P1-5 | `package.json` 四处字段分歧 | 全部落在台账 43 已裁定范围：①②为台账 43① verbatim A 方案执行产物（休眠入口）；③系台账 43:671 裁定（0.6.5 producer 测试面未随迁、包内无 tests/）；④结构根因=workspace 包名 `@drora/drora-cua`（台账 43:669），实际形态为"workspace 包替代 producer 安装 + pnpm-workspace.yaml:15 排除 install，catalog: 系悬空休眠声明" | 台账 43（既有裁定，无需新处置） |
| P1-6 | 四件自研维护面（bump-zcode-cua-producer / check-cua-baseline / resolve-pnpm-invocation / producer-scripts.md） | 官方双侧资产（0.6.5 cache 与 fec9759 树）均无此四件；价值=下次官方 producer 同步时的字面量/行为对照参照物与 bump 役次工具链，改写即失效；归属诚实：verbatim 系对官方 producer 仓底稿的登记口径（该仓不可达），本轮实证的仅是存在性+引用链活跃性+官方双侧缺席 | 台账 43①（触发条件：动五件脚本链任一件须先同步台账与 producer-scripts.md） |
| P2-20 | `mcp/{client,errors,session,tools}` 四件拆分与 tsc+esbuild 产物链 | ①官方包形态为占位树（fec9759 29 文件无引擎源），真实运行面以单文件切段内联于 host bundle，不存在可对齐的官方源模块形态；②不在 package exports 面（12 入口与官方同构、无 mcp/），唯一生产消费者是根 runtime.js，对外契约由 dts-export-parity 动态对账守卫；③并合进单文件无行为收益，破坏增量还原与上游 diff 定位能力。替换条件：官方开源仓日后发布引擎真实源形态时按其形态重排 | 台账 48（ledger:732-738） |
| P2-21 | `frame-contract/index.js` 单文件三族合并 + 根平面 `host-display-contract.js` | 三族常量/校验文案已逐常量在场（差异仅文件拆分粒度）；官方包 exports「./frame-contract」同样指向单入口 frame-contract.js，dist/frame-contract/*.js 三件仅存于 host bundle vendored 注释——双方对外契约面一致；本仓无消费方依赖官方深路径 | 台账 49（ledger:740+） |
| P2-23 | `express ^5.2.1` / `zod 4.6.5` 依赖声明 | 官方占位包 dependencies 仅 SDK 一条，但 express 由 0.6.5 切段外部 require（切段全量外部 require 仅 express×2+ajv 族）证实为官方真实运行依赖；zod 官方切段内联打包，我方以包消费替代官方内联是 TS 源还原形态的必然结果而非多余面——两者运行必需而官方占位声明未含，属占位树结构性缺口 | 台账 50（ledger:749-756） |
| P2-24 | `src/`（27 件还原源）、`test/`（8 件回归）、`upstream/`（两切段） | 官方包形态为占位树（README 明言 placeholder、zcodeCuaPlaceholder: true、build 仅 tsc --noEmit），不含引擎源码/工程测试/证据资产；我方为还原仓，三目录是生成链源、回归与 P2/P3 官方权威锚——占位树与还原仓的结构性前提差而非缺口 | 台账 51 |
| P2-25 | `drora-helper-locations.js` | 品牌/数据根边界转换的单一边界件（:14 DRORA_CUA_→ZCODE_CUA_ 前缀映射 + Helper 安装根/名称解析），消费方在 services（node.ts:1331/:1399/:2959）；登记链完整（LP09914 D-frozen + 台账 17）。勘误：LP09914 属 preservation-owners.tsv 体系而非台账 N 体系 | 台账 52（ledger:766-772） |
| P3-10 | 模型可见文案品牌词（"the Drora agent's privileges"） | 品牌显示词域（specs/drora-rename.md 规则 4 ZCode→Drora 显示词），宿主以 Drora 名义运行、文案自称 Drora 语义为真；非契约键、不跨进程互操作；该段其余文字与全部阈值与官方逐字一致（程序化对账仅品牌词一处分歧） | 台账 54（统一裁定锚，后续同类文案词引用免复报） |
| P3-11 | host pluginRoot 读取键 `DRORA_PLUGIN_ROOT` | rename spec 规则 2 明文点名 ZCODE_PLUGIN_ROOT→DRORA_PLUGIN_ROOT（已裁决品牌键面）；plugin-marketplaces.md 已登记 fallback 链；pass28 已对照官方销案；ZCODE_PLUGIN_ROOT 全仓零生产方注入，单侧改读官方名即断链 | specs 三处在册（rename.md:12、plugin-marketplaces.md、pass28），无需新登记 |
| P3-12 | browser 桥 Symbol.for 双挂（drora 名 + 官方名） | 台账 25（"browser 桥符号已 drora 化而 CUA 桥属冻结面"）与 plugin-marketplaces.md §5 双挂专门决策记录在册：双挂保证市场安装的上游 client（读 zcode 名）逐字可用；我方市场插件 client 已同步 drora 名，两端皆可达；zcode 侧字面量与官方逐字一致，互操作无缺口 | 台账 25 + plugin-marketplaces.md §5（既有登记） |

## 3. 反查逐项结论

### 3.1 P1（identical×5、no-change×1）

| 施工项 | 结论 | 要点 |
| --- | --- | --- |
| P1-1 | identical | 六包断言表（:180-199）与施工项给定三态逐字一致并保持官方 :28-35 顺序；拒绝文案 :210 与官方 :115 字节一致、行格式同构；门置于 readInstalledRuntimePackage 之前，真实仓库 --check 运行门先静默通过、后才到已登记安装态预期失败；临时树篡改 desktop（workspace:^）与删除 adapters 声明两场景实测输出官方同款文案、EXIT=1 |
| P1-2 | identical | 官方四版实测（0.5.14/0.6.3/0.6.4 各 478 行 sha256 同 6fbfb29a0dd9375d…，0.6.5 实测 171 行非 137）与本仓 HEAD 491 行版 diff 仅 13 行 R4.2 诊断逐行吻合；台账 43④ 与 producer-scripts.md:27-37 逐面登记（契约三面保留 + 四面勘误为官方 0.6.4 世代面）全部对上；收尾新增消费方协议门（:165-213）实跑按登记预期 exit 1 且该门先通过；无未登记残留差异 |
| P1-3 | identical | 本仓 115 行 sha256=93195cc4…8655 与官方缓存 0.5.13/0.5.14/0.6.3/0.6.4 四版互同，diff 0.6.4↔本仓 exit 0 零差，git status 干净；官方 0.6.5 锚（11 行）逐条核对；台账 43⑤ sha 级勘误完成；休眠实证复现（无 plugin/skills SKILL.md、无 catalog 条目）；无未登记残留 |
| P1-4 | identical | 台账 47（ledger:725-730）判定与双侧官方证据逐项复核一致（seed json 六字段、ls-tree 8 文件、本仓无该件且 8 源文件齐备、bundled-plugins/rename.md 交叉引用、纯 append 零删除）。两处无实质瑕疵如实记录：自述尾行号 731 实为 730；台账引为一行紧凑 JSON 而实际为 2 空格缩进多行形态（字段集与值逐项相同） |
| P1-5 | no-change | diff -u 实跑仅 1 hunk（@@ -10,16 +10,18 @@）恰 4 处分歧，name/version 及其余字段逐字节一致；官方锚 :13/:18/:22 逐字确认、官方 cache 双证无 tests/ 目录；四处均落台账 43 已裁定范围（④实际登记在 :678/:685，自述行号略窄但同条目内）；pnpm-workspace.yaml 仅 :15 排除行、pnpm test 逐字实跑 exit 0、git status 干净 |
| P1-6 | identical | 三件脚本与官方底稿逐字节一致（sha256：bump≡0.6.3/0.6.4 `ad382b9f…`、check-cua-baseline≡0.5.13–0.6.4 四代 `7dad490e…`、resolve-pnpm-invocation≡0.6.3/0.6.4 `4a634660…`）；官方 0.6.5 删除三件（scripts 8→5 件）与 engineering-keep 登记互证；官方现役双侧缺席证实；台账 43 与引用链四环（package.json:14-15、check-version-coherence.mjs:399、bump:30、producer-scripts.md:12/13/15）全在位；触发条件未出现、维持零变更正确 |

### 3.2 P2（identical×23、no-change×1、residual×1）

| 施工项 | 结论 | 要点 |
| --- | --- | --- |
| P2-1 | identical | 全包 rg 四符号零命中；孤立注释后无字段逐字复现官方 :39428-39431；clear() 无 display 复位同官方；screenshot 调用改回 `deps.broker.screenshot({})`、client.ts per-call 字面同官方 :38546；cursor_position 描述已删子句。范围外观察（非本项残留，记入 §6）：session.ts 仍保留 list_displays/switch_display/cursor_position 工具族及 broker set_display/list_displays 调用，两官方锚零命中，specs 台账未见处置记录 |
| P2-2 | identical | 注释已为「共 8 种」；官方 SURFACE_KINDS 实测 8 项与 asSurfaceKind 判定值逐一相同；:1293 正字参照一致；rg 全 src 无「共 9 种」残留 |
| P2-3 | identical | 三件套及全部导出删净（全仓 rg 零命中）；REMOVED_TOOL_GUIDANCE 与官方逐字节一致且未动；剩余 openApplicationAppArg/Schema/Tool zod 面属 R4.3 已裁定保留面，不在本项范围 |
| P2-4 | identical | 两工厂及导出已删（全仓 rg 非注释零命中）；zoomSchema 已为官方 targetArgNullable 形态；双官方切片实测收窄工厂与拒绝文案零命中 |
| P2-5 | identical | 函数体、导出行、调用点分支（P2-8 代修）三处均已删；官方三权威零命中；验收门（TS2304）已随 P2-8 调用点收口解除，"两片同批合入"约束在当前工作树不再成立 |
| P2-6 | identical | encodeScreenshotRaw 无 originalBytes 面，返回集与官方六字段逐字一致（src 与编译产物双层核对）；残留仅中文退役注释与 `(opts as any)` 断言（编译产物已还原官方原文），无逐常量/字段集/文案/阈值差异 |
| P2-7 | identical | src 与编译产物注释均已是「SDK KEY_ALIASES 既有行为」，与官方切段及 server.js bundle 字面逐字一致；rg 全包无 KEYALIASES 变体残留 |
| P2-8 | identical | 八符号于本仓、官方 0.6.5/0.6.3 切片、3.18.2 server.js 三方 rg 零命中；handler 收敛为 callBroker→textResult 直行、openApplicationTool 保持 R4.3 裸 ToolDef；spec 补记一致；登记不删项（fileTarget/windowIds、electronNativeBackend.ts R10 记档注释）核实相符；typecheck、build+parity、包测试 7 脚本均独立重跑通过 |
| P2-9 | identical | 函数、注释、导出、d.ts 声明删净；lacksStructuredAppState 锚区字段集/阈值/拒绝文案逐项一致。范围外披露（记入 §6）：observationTools 我方 8 项 vs 官方 3 项（多 screenshot/zoom/list_displays/cursor_position/open_application），属观察工具面组成差异、未见台账登记 |
| P2-10 | identical | 三源比对（官方切段、server.js:119172、本仓 src）均为两参且函数体逐字段集一致；11 处调用点实参均 ≤2。如实记录：typecheck 本次未复跑 |
| P2-11 | identical | keyboardRuntimeTools 恢复官方 8 项（条目/顺序/分区注释逐字一致）；四 ToolDef 与导出已删；TOOL_DEF_BY_NAME=20＝官方 14＋R4.3 保留 6，R4.3 面未触碰；ask 验收数字「20→16」与其自身约束矛盾，实际 24→20，施工方已在 spec :184-188 勘误且与实测相符。微瑕：spec :191 waitNote/defaultSleep2「被其余工具共用」表述已过时（二者现仅剩定义+导出、无消费方） |
| P2-12 | identical | actionTitle 解析与官方 0.6.5 切段逐字面一致（trim、slice(0,120)、非空条件并入、早退校验全套）；产物同步一致；唯一差异为打包器标识符 record2 vs record22（非契约字面量） |
| P2-13 | identical | callBroker 无方法门、无条件注入三字段，与官方切段 token 级一致；产物经 diff+cmp 双重字节比对零差分；其余 capture_app 门属 recordBrokerResultTargetApp 且为官方自有 |
| P2-14 | identical | 门收窄为官方两元集、pid 兜底段整体删除，与官方切段及 server.js 切片逐分支一致；局部变量名 record2 vs record22 属本地去打包命名约定；pnpm typecheck exit 0。施工自述"server.js 门字符串命中两处"实测 1 处，系证据计数偏差非代码残留 |
| P2-15 | identical | 源码与产物均为官方直调形态（仅 session 级可选链）；server.js 三项零命中、仓内零残留；行为变化=win32 会话缺方法时由静默跳过变 TypeError（官方形态）。如实记录：typecheck/包测试/dts-parity 未在本会话重跑（只读比对） |
| P2-16 | identical | 字段表与构造体均无 nowMs；官方双锚同构；RefreshGate 时钟注入完整保留；产物 d.ts 同步；唯一构造点不传 nowMs。观察项（非残留）：authenticateParams 字段排序与官方不同，系 R10 时期既有状态 |
| P2-17 | identical | 守卫已删、形参与返回类型收窄必选，与官方切段及 dist 切片逐句一致；tsc --noEmit exit 0、restored-smoke 全过。两处字面差异语义等价（显式 undefined 传参系 TS 签名语法必然；对外接口 closeSession 仍可选形参——官方无类型对照面、仓内零消费）。如实记录：volta pnpm 版本不符致 vitest 启动错，已如实记录非本项所需 |
| P2-18 | identical | SAFE_VARIANT 正则、resolveStandaloneInstallRoot 全分支与字面量、2026-08-21 注释原文均与官方双锚零差；helperLogDirectory 逐句一致；XC 借用已拆（XC 本体及两处消费保留）；三场景行为验收全过。两处已注明形态适配：async+惰性 import 包装（工程约定）、官方第三参 now=new Date() 未还原（不在锚点集、行为等价）。如实记录：未重跑 typecheck/测试（只读比对） |
| P2-19 | identical | 守卫已删（活代码只剩官方同款平台判定）、形参收窄 string、产物同步重建；装配点恒 string 实证；体内剩余差异均为台账已登记项（win32 腿台账 16、安装器 embeddedBuildId 注入登记） |
| P2-20 | identical | 四件拆分与产物链原样维持；台账 48 完整登记；三条官方锚独立实测成立；exports 12 键与官方同构；dts-export-parity 与包级 typecheck 均 exit 0 |
| P2-21 | **residual** | 四锚吻合、两常量零差、三族逐常量/字段集/16 条拒绝文案/阈值一致、台账 49 已登记、两守卫实跑通过（Node 25.8.0）。残留（文档勘误级，记入 §6）：index.js:42/:112/:513 三处 join(", ")+带空格目标串 vs 官方 join(",")+紧凑串（语义等价字面不同，无既往裁定）；:634 可选链防御与 redact 前集合合并省略（集合等价）；台账 49:745 "REQUIRED_EXPORTS 钉 13 个"实测数组 11 项（index.js 导出面 13 个） |
| P2-22 | identical | package.json:66 已为 `^1.27.1`，与官方 git show 逐字一致；express/zod 两条属台账 50 已登记豁免，不构成残留 |
| P2-23 | identical | 依赖声明逐字维持（express ^5.2.1、zod 4.6.5），台账 50 完整登记及替换条件；官方三锚独立重测全过（占位包仅 SDK 一条、切段 express require、zod require/from 零命中），无一项失实 |
| P2-24 | no-change | 官方 fec9759 树实证为占位包；三目录现状与台账 51 登记一致；src 16 个 ZCODE_* 字面量全部命中官方资产、3 个 DRORA_CUA_* 键处置均有登记；upstream 切段对官方 3.18.2 段归一化后唯一剩余分歧为 ZCODE_CUA_HELPER_BUILD_ID 构建号（3.17.2 基线钉扎 vs 3.18.2），已就地登记；pnpm test 7 项全绿 + tsc --noEmit exit=0 |
| P2-25 | identical | 文件零改动（git status 空）+官方 29 文件清单无此件+台账 52 五段俱全且引用链逐项复验属实；全仓无未登记消费者；施工自述行号 766-774 尾溢 2 行（实为 766-772），登记本体无缺陷 |

### 3.3 P3（identical×9、no-change×2、residual×1）

| 施工项 | 结论 | 要点 |
| --- | --- | --- |
| P3-1 | identical | 官方锚逐字节复核命中；读取方键字面/schema/UNTRUSTED_SESSION_KEY 与官方一致；写入方与官方 zcode.cjs 逐字段一致；5 测试文件断言/注入全为官方键；全仓代码与测试零 com.drora/request-context 残留；本轮实跑 mcp-official-auth-stdio-meta 9/9、mcp-server 27/27、bundle-smoke 6/6、headless-browser.e2e 1/1 全过；mcp.test.ts 两个 request-context 断言过（同文件另有 12 个 OAuth/handshake 域失败，diff 仅含换键行，与本改动无关，记入 §6） |
| P3-2 | identical | 官方双锚命中（@4830220/@4830303，含源路径注释）；本仓常量值逐字节同官方、常量名未动；全仓零 DRORA_NODE_REPL_BROWSER_BROKER 残留、无散写字面量（生产/消费/测试均 import 常量）；台账 53 已登记 |
| P3-3 | identical | 源码级与官方一致：host 与 producer 均只剩官方名 ZCODE_CUA_PLUGIN_ROOT（逐字面匹配 @4870557），全仓运行时代码零 DRORA_CUA_PLUGIN_ROOT；node-repl-host 全测 83/83、bootstrap 定向 9/9 复跑通过。注意点：本地 git-ignored 旧 dist 产物（01:40 构建）仍含旧读法，打包前重建即可（记入 §6） |
| P3-4 | **residual** | 代码/wire 层零差距：官方四锚逐字符命中、四常量值已恢复 zcode/ 前缀且单一出处、生产/消费方均经常量、无手写字面量散布、指定两处注释/文档已同步；但 20-node-repl-call-ledger.md（7 处）等 6 个文件仍写 drora/ 旧值且台账未登记，属文档字面量残留（记入 §6） |
| P3-5 | identical | 官方证据本机坐实（@4868284 唯一命中、drora/ 变体 0 处）；result.ts 字面量/条件/值与官方一致且附偏移注释；3 处断言核对无混入；§14 已移出 only-ours 并留勘误；mcp-server 27/27 跑绿、typecheck 恰 2 个既有错误均在 cua-broker.ts。如实报告：browser-turn-screenshot.test.ts 本轮 4 failed/2 passed 与施工自述"全绿"不符，已证与 P3-5 无因果（3 个失败用例不含该字面量、失败路径不读该键；疑 contracts/mcp.port.ts 在制项），记入 §6 |
| P3-6 | identical | 整条三元与官方字节切片逐字面量一致（win32/管道前缀/znrb-/.sock 四字面量全同，仅去压缩改名）；官方 bundle 两前缀各仅 1 处；全仓无 drora-node-repl-browser/cua 残留；附带 bootstrap createSocketPath（zcode-node-repl-/znr-）亦与官方逐字面量一致 |
| P3-7 | identical | win32 前缀与官方 @4848635 逐字节相同（od 双侧切片）、unix 分支 znrc- 与条件字面一致；成对约束未触发（P3-6 对应面同批已恢复官方字面，无单侧 drora- 残留；仓内唯一 drora-node-repl 命中为测试临时目录名非契约键）；台账 :790 状态与实现一致 |
| P3-8 | identical | server.ts:60 已为官方字面（@4870294 逐字一致）；producer/consumer 与官方用法对应且同文件闭合；全仓无 drora- 前缀残留；台账 :790 已登记 |
| P3-9 | identical | server.ts:65 与 E2E 测试 :23 均已是官方字面（@4870336 逐字一致）；消费方闭环仅宿主+E2E 两处；desktop E2E 属浏览器验收面，按任务声明本轮未运行 |
| P3-10 | identical | 官方锚实测命中且引文逐字吻合；五常量程序化求值对账仅品牌词一处分歧（替换后逐字节一致、阈值全同）；tool-contract.ts 零改动保留 Drora 形态；台账 54 完整登记；定向测试 27/27 绿。如实记录：typecheck 未按本反查要求重跑 |
| P3-11 | no-change | 现行 fallback 链与官方 @4870393（tail -c 切片逐字复核）仅差已登记品牌改名；ZCODE_PLUGIN_ROOT 全仓源码零 setter；生产方与消费方同名闭合；无残留差异、无需改动。如实记录：typecheck 未运行（零改动只读销案） |
| P3-12 | no-change | 双挂现状独立复核无误（drora 名+官方名，与官方 server.js 及官方 browser-client.mjs:2209 逐字一致；我方 client 用 drora 名两端可达）；台账 25 与 plugin-marketplaces.md 均有决策记录；零改动零残留（施工自述引 :134-136 实际文本在 :139，行号微偏，登记不缺失）。如实记录：typecheck 未复跑 |

另：P3-11/P3-12 在 outcomes 中标记 `done:false`，其处置内容即 engineering-keep 零改动销案（维持现状），与反查 no-change 结论一致。

## 4. 门禁真实结果

### P1 资产终验：residual

14 资产终验：**5 件逐字节 identical**（`.zcode-plugin/plugin.json`、`docs/computer-use.md`、`scripts/check-sdk.mjs`、`scripts/computer-use-client.mjs`、`skills/computer-use/SKILL.md`）；**8 件 no-change**（package.json 3 组差均有台账 43①④⑤裁定；官方独有 seed.json/check-version-coherence/sync-skill 及我方 5 件 engineering-keep 脚本+producer-scripts.md+tsconfig.json——tsconfig 与官方源树 fec9759 逐字节同、seed.json 台账 47 禁补）；**唯一 residual = `scripts/sync-cache.mjs:6` 注释 1 行**：我方为官方 0.6.3/0.6.4 世代逐字节（sha `4a19a2d8…`），官方 0.6.5 改为 `packages/zcode-cua/plugin --sync:skill-->` 链描述（与源树 v3.18.2 互证 identical）；该行差在 2026-11-11 审计记 DIFF 1 后无任何台账裁定登记，且官方新文案描述的链路在我方拓扑 ENOENT（台账 43⑤ 实测），是否跟随需裁量。

### P2 门禁：全绿（gatePassed = true）

各施工项自查多数实跑通过（如 P2-8：typecheck exit 0、build+parity ✓、包测试 7 脚本 exit 0；P2-24 反查：pnpm test 7 项全绿 + tsc --noEmit exit=0）。如实记录：P2-10/P2-15/P2-18 的反查为只读比对，未重跑 typecheck/测试（P2-15 亦未重跑包测试/dts-parity）；P2-17 反查遇 volta pnpm 版本与 mise 要求不符导致 vitest 启动错，已如实记录、非本项检查所需。

### P3 门禁：全绿（gatePassed = true）

各施工项验收实跑：node-repl-host `pnpm test` 83/83（多个施工项分别复跑）、bootstrap 定向 9/9、adapters 两测试与 core 定向 107 测试全过、headless-browser.e2e 1/1。如实记录：

- 施工过程中 node-repl-host typecheck 曾报 2 处 `cua-broker.ts` 错误，各施工项经 stash/对照实验（还原改动复跑逐字相同、回滚 HEAD 复跑、临时移除 d.ts 改动复跑）证实为工作区并行在途改动的既有失败、非本项引入；不同施工项对其归因记录不一（P2-12 记为 P3 域既有未提交态、P3-3 记为 P2 在途 `@drora/drora-cua` 类型变更），共同事实是既有失败。
- `mcp.test.ts` 同文件另有 12 个 OAuth/handshake 域失败，diff 仅含换键行，与 P3-1 无关（P3-1 反查记录）。
- `browser-turn-screenshot.test.ts` 本轮 4 failed/2 passed 与施工自述"全绿"不符，经查与 P3-5 无因果（失败源自工作树 130 个在制并行改动，疑 contracts/mcp.port.ts 在制项；P3-5 反查记录）。
- desktop E2E（浏览器验收面）按任务声明本轮未运行（P3-9）。
- P3-10/P3-11/P3-12 反查未（复）跑 typecheck（只读/零改动项）。

## 5. P2 消费方清单与出口变更影响

### 5.1 出口变更影响（本轮施工记录）

本轮对 `@drora/drora-cua`（packages/zcode-cua）出口面的变更及影响：

- **删除的导出面**（施工取证时均为仓内零消费/死代码面，消费方无需随动适配）：
  - 会话粘滞显示选择三方法与 selectedDisplayId 字段（P2-1）；
  - open_application 入参 schema 三件套（P2-3）；elementTargetArg/coordinateTargetArg 两工厂（P2-4）；findSameCaptureVisualMatchInRawElements（P2-5）；file URL 窗口校验链五函数+常量共六处导出行（P2-8）；isIncrementalSnapshotResult 及 mcp/session.d.ts 声明（P2-9）；四个 ToolDef（holdKeyTool/waitTool/readClipboardTool/writeClipboardTool）本体与导出、tools.ts 注册（P2-11）；PermissionBrokerClient.nowMs 字段与 d.ts 形状（P2-16）。
  - TOOL_DEF_BY_NAME 由 24 项收敛至 20 项（=官方 14 + R4.3 保留 6）；MCP 暴露面 TOOL_NAMES 14 项不受影响（死数据清理）。
- **签名/返回面收窄或补齐**：toolError2 收窄两参（P2-10）；closeSession 形参收窄必选 RuntimeContextLike（P2-17，全链无调用方需适配；对外接口 ComputerUseRuntime.closeSession 仍为可选形参、仓内零消费）；ensureStandaloneHelperLaunched 形参收窄 string（P2-19）；encodeScreenshotRaw 返回集恢复官方六字段（P2-6）；parsePipToolRequestContext 返回补 actionTitle（P2-12，d.ts 同步）。
- **行为面**：pip_session_context 恢复官方全方法无条件注入（P2-13）；recordBrokerResultTargetApp 门收窄两元集、open_application 不再额外发 application_info RPC（P2-14）；win32 缺方法时由静默跳过变 TypeError（P2-15，官方形态）；include_screenshot 路径每次少一次全图 JPEG 编码（P2-6）。
- **依赖声明**：@modelcontextprotocol/sdk spec `1.29.0`→`^1.27.1`（实际安装若为 1.29.x 仍在 semver 范围，lockfile 仅 spec 字段更新不降级，P2-22）。
- **产物链**：mcp/ 产物随 tsc+esbuild 再生，dts-export-parity 动态对账（多处施工实跑通过）；P2-1 记录 11 个非 session .d.ts 全量再生成系同步既有 WIP src 的确定性重发，已逐项核对非手改。

### 5.2 消费方清单（本轮结果给出的 40 个文件）

- apps/drora-cli/packages/adapters（2）：`package.json`、`src/model/tool-result-media-projection.ts`
- apps/drora-cli/packages/bootstrap（1）：`tests/workflow-actor-model.test.ts`
- apps/drora-cli/packages/core（10）：`package.json`、`src/mcp/image-normalization.ts`、`src/mcp/index.ts`、`src/runtime/helpers/official-cua-media.ts`、`src/tool/executor/call-runner.ts`、`src/tool/executor/result-content-projection.ts`、`src/tool/executor/result-display.ts`、`src/tool/executor/result-serialization.ts`、`tests/frame-contract-artifact.test.ts`、`tests/mcp-tool-bridge.test.ts`
- apps/drora-cli/packages/node-repl-host（7）：`package.json`、`scripts/build.mjs`、`src/cua-broker.ts`、`src/result.ts`、`src/server.ts`、`test/cua-bridge.test.ts`、`test/mcp-server.test.ts`
- apps/drora-cli/packages/zcode-cua-plugin（2）：`docs/producer-scripts.md`、`scripts/check-version-coherence.mjs`
- 仓库根/CLI（1）：`apps/drora-cli/pnpm-lock.yaml`
- packages/desktop（15）：`bundled-agents/darwin-arm64/glm/packages/node-repl-host/package.json`、`bundled-agents/darwin-arm64/glm/packages/node-repl-host/scripts/build.mjs`、`electron-builder.config.js`、`package.json`、`scripts/computer-use-producer.mjs`、`scripts/prepare-agent-node-bundle.mjs`、`src/main/cuaAccessibilitySettings.ts`、`src/main/cuaPipFocusRouter.ts`、`src/main/desktopCuaHelperInstaller.ts`、`src/main/desktopRuntimeEnv.ts`、`test/macosReleaseAppDoctor.test.ts`、`test/placeholderProducerDetection.test.ts`、`test/sharpComputerUseRequirement.test.ts`、`test/tsupChunkIsolation.test.ts`、`tsup.config.ts`
- packages/services（2）：`package.json`、`src/cua-permission-broker/cuaHelperInstaller.ts`

## 6. 遗留事项

1. **P1 唯一 residual（需裁量）**：`scripts/sync-cache.mjs:6` 注释 1 行——我方为官方 0.6.3/0.6.4 世代逐字节（sha `4a19a2d8…`），官方 0.6.5 改为 `packages/zcode-cua/plugin --sync:skill-->` 链描述（与源树 v3.18.2 互证 identical）；该行差在 2026-11-11 审计记 DIFF 1 后无任何台账裁定登记，且官方新文案描述的链路在我方拓扑 ENOENT（台账 43⑤ 实测）；是否跟随需后续裁量。
2. **P2-21 反查 residual（文档勘误级）**：`frame-contract/index.js:42/:112/:513` 三处 `join(", ")`+带空格目标串 vs 官方 `join(",")`+紧凑串（语义等价字面不同，无既往裁定）；`:634` 可选链防御与 redact 前集合合并省略（集合等价）；台账 49:745 "REQUIRED_EXPORTS 钉 13 个"实测数组 11 项（index.js 导出面 13 个）。
3. **P3-4 反查 residual（文档字面量残留）**：`apps/drora-cli/docs/design/v2/tool/20-node-repl-call-ledger.md`（7 处）等 6 个文件仍写 drora/ 旧值（四个 node_repl _meta 键），台账未登记。
4. **观察工具族未处置（反查披露，未见台账登记）**：`src/mcp/session.ts` 仍保留 list_displays/switch_display/cursor_position 工具族及 broker set_display/list_displays 调用（:4918/:5016/:4927/:4941），两官方锚（0.6.5 切段与 3.18.2 server.js）对该族与方法名零命中；docs/cua/producer/cua-14-tool-e2e-validity.md:33-35 记录三工具在生产者 30→14 收缩中已移除；observationTools 我方 8 项 vs 官方 3 项（多 screenshot/zoom/list_displays/cursor_position/open_application 五个遗留属 R4.3 保留面）——超出各施工项声明范围，建议归入后续施工项核查/裁定。
5. **登记不删项（P2-8 记录，建议后续批次处置）**：`fileTarget`/`windowIds` 两辅助函数保留定义与导出（现仅导出引用、包内无消费者；官方切片无独立函数形态）；`electronNativeBackend.ts:283/:287` 为八符号全仓唯一代码外残留（2026-11-10 R10 退役记档注释本身，受"退役处留官方证据"纪律保护未动）。
6. **表述过时（P2-11 反查微瑕）**：spec `cua-gap-remediation-2026-11-09.md:191` 称 waitNote/defaultSleep2「被其余工具共用」已过时——删四 ToolDef 后二者仅剩定义+导出、无任何消费方。
7. **构建产物时效（打包前处理）**：本地 git-ignored 旧 node-repl-host dist 产物（01:40 构建，早于源码修复）仍含旧 DRORA_CUA_PLUGIN_ROOT 读法，打包前重建即可；bundled-agents/drora.cjs（11-17 构建）不含任何 emittedImage 键（stdio 面退役后，非残留）。
8. **与本轮无关的既有失败（如实记录，均经对照实验归因）**：node-repl-host typecheck 2 处 cua-broker.ts 错误（工作区并行在途改动既有失败，归因记录详见 §4）；mcp.test.ts 12 个 OAuth/handshake 域失败（与 P3-1 无关）；browser-turn-screenshot.test.ts 4 failed/2 passed（与 P3-5 无因果，疑 contracts/mcp.port.ts 在制项）。
9. **未运行/未复跑面**：desktop E2E 浏览器验收面本轮未运行（P3-9 任务声明）；反查只读项未复跑 typecheck/测试（P2-10/P2-15/P2-18、P3-10/P3-11/P3-12）。


## 7. 收口批（2026-11-19 晚，§6 遗留处置实录）

| §6 条目 | 处置 | 结果 |
| --- | --- | --- |
| 1（P1 sync-cache.mjs:6） | 按 P1-2/P1-3 sha 级世代口径销案：保留 0.6.4 世代原文（官方 0.6.5 新注释描述的链路在我方拓扑 ENOENT，照抄即描述不存在之物），台账 55 登记 | ✅ 登记销案 |
| 2（P2-21） | 三处 `join(", ")`+带空格串改回官方 `join(",")`+紧凑串（源文件附还原注释）；`mediaType?.startsWith?.` 双可选链与 redact 集合合并两点官方形态不可考（bundle 双形态零命中、反查判集合等价）豁免不改并登记；台账 49 计数勘误（REQUIRED_EXPORTS 实测 11 项、index.js 导出面 13 个） | ✅ 3 处字面还原+豁免登记 |
| 3（P3-4） | 活文档三件键值同步（20-node-repl-call-ledger.md 10 处、cua-tool-app-identity-summary.md 3 处、session-features-header.md 3 处）；历史记录文档四件（本报告、pass27/28 两件、2026-08-19 spec）按「改写即篡改记录」豁免并登记。R4 AUD-6 勘误补收口：§6 条目 3 的 6 文件实测构成=三活文档+session-features/CONTRACT.md+architecture-policy.yaml+2026-08-19 spec（本报告自身另计；pass27/28 四键 pattern 实测零命中、仅 nodeReplEmittedImage 域，原豁免清单误列），漏网两文件各 2 键补同步 zcode/ 官方值（依据 mcp.port.ts 四常量锚 @4861240/@4861341/@4861408/@4861483），豁免清单与勘误详见台账 55 AUD-6 补记 | ✅ 16 处同步+豁免登记 → AUD-6 后 20 处，全仓四键旧值仅剩台账登记与两历史件 |
| 4（观察工具族） | 六 ToolDef（openApplication/screenshot/zoom/listDisplays/switchDisplay/cursorPosition）连同六 schema、专用辅助（resolveCapturedDisplay/parseScreenshotCaptureWindows）、fileTarget/windowIds 孤儿、四 schema 与 waitNote/defaultSleep2（P2-11 后零消费）一并退役；observationTools 收敛官方三项（切段 :42361-42366）、displayActionTools 空数组、TOOL_DEF_BY_NAME 自动收敛 14 项＝官方；R4.3 适用范围第三批勘误；先例链台账 45→P2-11→本批。手术误伤 listAppsSchema 单行定义（夹于删除块之间）已复原 | ✅ 官方零命中同构退役 |
| 5（登记不删项） | fileTarget/windowIds 随第 4 条退役删除；electronNativeBackend.ts 退役记档注释按纪律保留 | ✅ |
| 6（表述过时） | specs/cua-gap-remediation-2026-11-09.md R4 注「共用件」句改写为收口批续裁实录 | ✅ |
| 7（dist 时效） | node-repl-host dist 已随 19:38 门禁重建，`DRORA_CUA_PLUGIN_ROOT` 旧读法 rg 零命中 | ✅ 已刷新 |
| 8（既有失败） | mcp.test.ts 复跑 9 failed/43 passed 全在 OAuth 授权域，与 P3-1 改键无因果（反查对照实验在案）；属 adapters OAuth 域既有/在途问题，非 CUA 对齐任务域，移交后续 | 📌 归因在案未修 |
| 9（未复跑面） | 收口批后 P2/P3 门禁全量复跑双 exit 0（P2 含 dts-export-parity、P3 含 83 测试） | ✅ |

台账登记：drora-divergence-ledger.md 台账 55（六 ToolDef 退役+join 还原+sync-cache 销案+docs 同步+豁免清单）。门禁：`pnpm --filter @drora/drora-cua typecheck && build && test` exit 0；`pnpm -C apps/drora-cli/packages/node-repl-host typecheck && build && test` exit 0。
