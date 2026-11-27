> 归档说明（2026-11-28）：本文件是 2026-11-27 的上游勘察报告原文存档，合并坐标与各段实测以 `specs/upstream-v4.0.0-migration.md` 第 9 节为准；文中的本机绝对路径已替换为 `<仓库根>`。

# ZCode v4.0.0 上游合并 · 勘察报告

- 增量：fec975905（v3.18.2）→ a4b444514（v4.0.0，tag v4.0.0），单提交，2209 文件
- 隔离工作区：.worktrees/upstream-v4.0.0，分支 codex/upstream-v4.0.0-integration，HEAD e11a32ef4
- 合并前基线：基线（合并前）退出码：CLI 安装 0、bootstrap 闭包 0、typecheck 0、lint 0、architecture 0

## 一、上游增量主题（定稿，子代理核对 codex 勘察后）
- [high] CUA、node_repl 与独立 CLI 进程内 broker（约 25 文件）：上游把 `packages/zcode-cua` 与 CUA 插件升到 0.6.6，新增 `./broker/in-process` 导出（`packages/zcode-cua/package.json:41`，开源实现直接抛 “Computer Use is not available in this build.”，`packages/zcode-cua/broker-in-process.js:4`）；`apps/zcode-cli/packages/node-repl-host/src/server.ts:453`、`:455` 在 `ZCODE_CUA_PERMISSION_BROKER_SOCKET` 取哨兵 `in-process` 时走进程内 broker（首次调用才启动、失败不缓存、dispose 停止），并删除 `src/no-progress-guard.ts` 及其测试；独立 CLI 在 `apps/zcode-cli/packages/cli/src/env.ts:61` 铸造该哨兵凭据；新增 SEA 脚本把 addon 预种到插件根 `native/ax_native.node`（`apps/zcode-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs:12`）。我方 main 的 `packages/zcode-cua` 是真实还原引擎（`main:packages/zcode-cua/package.json:5`，`droraCuaPlaceholder: false`），其 `./broker/socketPath` 出口只转出 `resolveBrokerSocketPath`，上游新代码要导入的 `BROKER_SOCKET_ENV`、`IN_PROCESS_BROKER_SOCKET`、`mintBrokerSocketPath` 我方不提供；`main:apps/drora-cli/packages/node-repl-host/src/server.ts:457` 的 `ZCODE_… ?? DRORA_…` 双轨行与上游同一行的改动正面相撞，且 main 的 `server.ts:40`、`:194` 仍引用上游已删除的 `createNoProgressGuard`。
- [high] CLI 引擎：动态 MCP、Skill 实时目录、项目插件信任与 Zod 4（约 628 文件）：四个核心包 628 件（core 297、adapters 152、bootstrap 129、contracts 50），新增 7 个带 `CONTRACT.md`/`contract.ts`/`module.ts` 的模块：MCP 运行期边界（`apps/zcode-cli/packages/core/src/mcp/runtime/CONTRACT.md:3`，`adapters/src/mcp/index.ts` +897/-456）、配置监听（`adapters/src/watch`）、Skill 实时目录（`core/src/skills`）、插件发现与项目目录插件声明/信任（`adapters/src/plugins/discovery`、`workspace-plugin-declaration`、`bootstrap/src/workspace-plugin-trust`，信任记录落 `security/workspace-plugin-trust-v1.json`，`apps/zcode-cli/packages/bootstrap/src/workspace-plugin-trust/CONTRACT.md:7`）、Windows CMD 只读判定（`core/src/tool/cmd-readonly`）。工具契约从 `zod ^3.24.0`+`zod-to-json-schema` 升到 `zod 4.6.5`（`apps/zcode-cli/packages/contracts/package.json:101`），Write 失败码由字符串改为数字（`apps/zcode-cli/packages/contracts/src/tools/write.ts:151`），新增工具权限名 `waitForMcpServers`（`apps/zcode-cli/packages/core/src/tool/handlers/wait-for-mcp-servers.ts:97`）。这些新模块目录在 main 上都是 0 件（三边 0/N/0），可整目录落入；但 `adapters/src/exec/shell-init-snapshot.ts:196` 等我方已改名为 `DRORA_` 键的文件要逐块回植，我方 main 的 `contracts` 仍是 `zod ^3.24.0`。
- [high] 共享协议、RPC 与会话投影（约 72 文件）：`shared` 69、`rpc` 2、`client` 1 件。V4 新增两个方法 `v4/storage/sessionData/deletionPreviewBatch`、`v4/telemetry/turn-admission`（`packages/shared/src/zcode-protocol-v4/transport.ts:398`、`:453`），旧协议新增 `session/readReplyLanguage`、`plugins/workspaceTrust`（`packages/shared/src/zcode-protocol/index.ts:4439`、`:4526`）并给 `turn.started` 加可选 `isFirstMessage`（`:1620`）；IPC 新增 4 个通道（`packages/shared/src/channels.ts:232`、`:562`、`:749`）；共享设置新增 `totalTokensReminderEnabled`、`agentAlwaysBackgroundEnabled`、`replyLanguage`（`packages/shared/src/protocol.ts:372`、`:374`、`:378`）。协议版本常量两端相同（`packages/shared/src/zcode-protocol/index.ts:140`、`:142`，`packages/shared/src/zcode-protocol-v4/core.ts:8`）。`channels.ts`、`protocol.ts` 在 main 上与旧上游 blob 不同，是已提交的双侧差异入口；`packages/rpc/src/proxy-channel.ts` 在 main 与旧上游同 blob（cddabe5b），可直接取上游。
- [high] Desktop Main、Host、Preload 与 Renderer（约 33 文件）：Main 新增凭据失败观察与全平台回退重置（`packages/desktop/src/main/index.ts:321`、`:337`）、回复语言写盘后广播给各 Host（`:1320`）、预装工具子进程（`:2424`）、renderer 崩溃对话框（`:2245`）；Host 持有回复语言应答 CLI（`packages/desktop/src/host/index.ts:3250`），把 `ServiceChannels.ClientConfig` 放进手机附件白名单（`packages/desktop/src/host/windowHostAttachmentRpcPolicy.ts:60`），侧栏手动顺序只允许 `desktop-continuous` 写入（`packages/desktop/src/host/index.ts:2811`）；Preload 增 3 个预装桥与 `setReplyLanguage`，仍以 `exposeInMainWorld("zcode")` 暴露（`packages/desktop/src/preload/index.ts:288`）。main/host/preload 的 `index.ts` 在 main 上与旧上游 blob 全部不同，Preload 的 `window.zcode` 与导入路径要落到我方已改名的文件上，Host 的手机白名单与 owner/lease 边界须逐块复核。
- [high] 凭据文件、系统密钥库与 PAT（约 11 文件）：新增显式凭据文件路径 `ZCODE_CREDENTIALS_FILE`（`packages/shared/src/credential-security/credentialFile.ts:14`）与“已绑定密钥丢失后备份并重置凭据库”的 `boundStoreReset.ts`；密钥不可用诊断改为带 `stage`/`errorCode`/`osCode` 的受控结构（`packages/shared/src/credential-security/systemCredentialCipher.ts:104`、`:133`，`contract.ts:59`、`:74`）；PAT 网络错误与超时有了独立常量（`packages/shared/src/project-access-token.ts:110`、`:111`），新增错误码 `-32033`（`packages/shared/src/zcode-protocol/index.ts:2975`）。这 11 件与“共享协议”“CLI 引擎”“服务层”主题重叠；重置逻辑会清空用户凭据库，且我方 main 的 `apps/drora-cli/packages/adapters/src/auth/shared-credentials.ts` 已带 `DRORA_` 键，须与 Main 启动顺序联审。
- [high] 预装文档工具、Windows shim 与资源发布（约 43 文件）：上游新增预装工具子进程、清单、安装事务与设置页：`packages/desktop/src/preinstalled-tools/`（17 件）、`packages/shared/src/preinstalled-tools/`（7）、`packages/ui/src/preinstalled-tools/`（6）、Windows 入口 shim 源码（2）及其构建脚本；Agent 侧由 `ZCODE_PREINSTALLED_TOOLS_AVAILABLE` 注入 PATH（`packages/shared/src/preinstalled-tools/contract.ts:7`），CDN 地址读 `ZCODE_PREINSTALLED_TOOLS_CDN_BASE_URL`（`packages/desktop/src/preinstalled-tools/catalog.ts:11`），electron-builder 在 win32 对 `zcode-preinstalled-entry-shim.exe` 做签名与断言。开源树缺一截：根 `package.json:7` 的 import map 指向 `scripts/preinstalled-tools/{libreoffice,common,python,qpdf,pandoc,poppler}`，而 `git ls-tree -r --name-only a4b444514 scripts/preinstalled-tools` 只有 `README.md` 与 `catalog.test.ts`。四个新源码目录在 main 上都是 0 件，可整目录落入，但资源生产链与带品牌的 shim 产物名要按我方形态处理。
- [high] 会话 UI、项目侧栏与 Drora 扩展（约 176 文件）：UI 包 176 件（`src/v4` 32、`src` 根 19、`lib` 10、`hooks` 8、`settings` 15、`ui/test` 17）。除 codex 原列的 Composer、后台活动、归档、草稿迁移外，还有：Git 分支切换器拆出 `GitBranchActionsHost`（`packages/ui/src/GitBranchSwitcher.tsx:93`）、CJK 裸 URL 规范化（`packages/ui/src/lib/markdownCjkBareUrl.ts:162`）、选区评论文本锚点重写（`packages/ui/src/selection-comment/textAnchor.ts` +403/-11）、快捷键“默认键让位显式覆盖”并登记为架构模块（`packages/ui/src/shortcuts/bindings.ts:363`）、设置页新增总 token 提醒与始终后台（`packages/ui/src/SettingsPage.tsx:1084`、`:1099`）、项目插件信任写入（`packages/ui/src/store/pluginManagementStore.ts:449`）。带品牌的触点有 `zcode-settings-hook-workspace-path-intent`（`packages/ui/src/lib/settingsNavigation.ts:43`）与字体族 `"ZCode Han JP"`（`packages/ui/src/styles.css:198`）。main 的 `packages/ui/src` 另有上游没有的 `drora-persona`、`mobile`、`team`、`voice` 四个目录，`v4/SessionPane.tsx`、`v4/composer/Composer.tsx` 在 main 上与旧上游 blob 不同，是自研回植面。
- [high] 服务层、远控、分享与 Windows runtime host（约 77 文件）：`services` 48、`zcode-server-cli` 12、`web` 8、`server` 4、`web-share` 1、`provider-node` 2、`scripts/windows-runtime-host` 2。归档批量预检带旧 Host 回退（`packages/services/src/window-controller/windowController.ts:130`），分享错误映射补 `rows_limit`（`packages/services/src/conversation-share/conversationShareService.ts:757`），归属错误由单一 `project.host-mismatch` 改为三个分支码（`packages/services/src/project-storage/host-mismatch.ts:7`）；Windows runtime host 原生端新增一行 JSON 退出诊断并把失败阶段名改成 snake_case（`scripts/windows-runtime-host/main.cpp:23`），Node 侧按标记解析（`packages/services/src/zcode-agent/zcodeAgentProcessManager.ts:1274`）；内置 provider 远程同步新增原因 `release-url-unchanged`（`packages/provider-node/src/zcode-builtin-remote-synchronizer.ts:186`）。原生端与 Node 端的诊断契约要成组更新；上游的 `packages/zcode-server-cli` 在 main 上对应 `packages/drora-server-cli`（`@drora/server-cli`）。
- [medium] 桌面 E2E 重组与准入（约 655 文件）：`packages/desktop/test` 614 件（E2E 579、fixtures 239）、`ui/test` 17、`docs/testing` 23、`wdio.conf.ts` 1。96 个 E2E spec 从 `manual-review/pending/` 迁到正式目录（其中 2 个变成 `test/e2e/helpers/web-remote-{terminal,unread}-scenario.ts`），另删 3 个测试文件；`wdio.conf.ts` 改了共享 staging、spec 解析与远端发行物准备，`ZCODE_E2E_MAX_INSTANCES` 的解析移到 `packages/desktop/test/e2e/helpers/e2e-spec-resolution.ts:169`。这 96 个旧路径在 main 上全部存在、新路径全部不存在，且旧路径的 blob 都与旧上游不同（抽样 1 个为纯改名 6+/6-）；合并时每个文件都要在迁移后的路径上重做改名，并对齐 case ID、fixture 与准入清单。
- [medium] 工程门禁、依赖与桌面构建发布（约 42 文件）：根版本 3.18.2→4.0.0（`package.json:3`）；`architecture-policy.yaml` +265/-6，登记 12 个新模块（`:738` 起的 `bash-cmd-readonly-policy`、`mcp-runtime`、`live-config-watch`、`skill-live-catalog`、`plugin-discovery`、`workspace-plugin-trust` 等）并撤掉 `no-progress-guard.ts` 的例外条目；`.oxlintrc.json` 新增 3 个 CLI 文件的行数豁免，`.gitattributes` 强制 Python 锁文件 LF；依赖上 `contracts` 升 zod 4，新增 `chokidar@4.0.3`、`tar@7.5.13`（desktop 与 server-cli）、`@radix-ui/react-roving-focus`，根新增 `tar-stream`、`unbzip2-stream`、`yauzl`、`zod`（`pnpm-lock.yaml` +37/-13）；desktop 侧 tsup 加 `preinstalled-tools/process` 入口，npm run-script 打 `windowsHide` 补丁；`scripts/engineering-test-files.json` +13/-1。上游开源树不含 `.github`/`.gitlab`，CI 文件在增量里无变化。
- [medium] CLI 入口、headless 浏览器状态与 SEA 构建（约 37 文件）：`apps/zcode-cli/packages/cli` 25 件、`shared-types` 1、`e2e` 9、`tools` 1、CLI 根 `package.json`（0.17.1→0.18.0）。新增参数 `--browser-state`、`--no-browser-state`（仅 headless，带 cookie 文件校验与 `chmod 600` 提示，`apps/zcode-cli/packages/cli/src/browser-state-option.ts`）、`--total-tokens-reminder`、`--agent-always-background`（`apps/zcode-cli/packages/cli/src/arguments.ts:30`、`:71`，headless 默认 true，`apps/zcode-cli/packages/cli/src/prompt-command.ts:86`）；headless 退出前的等待从“见到 workflow 活动才等”改为“等所有后台工作结束”，中断不写结果；`hooks trust` 拒绝时列出不可用条目；SEA 增加 `--darwin/--linux/--win` 平台筛选（`apps/zcode-cli/packages/cli/scripts/sea-targets.mjs:153`）并接入 CUA 运行时资产。插件宿主进程名改为 `zcode-mcp-<插件名>`（`apps/zcode-cli/packages/cli/src/process-name.ts:3`），与 main 上已带 6 处 `DRORA_` 键的 `apps/drora-cli/packages/cli/src/env.ts` 一起构成改名回植面。
- [medium] 捆绑插件：文档工具脚本、目录移动与版本号（约 215 文件）：215 件：design 89（其中审计 fixture 64）、pdf 35、documents 30、spreadsheets 23、presentations 14、site 9、android-emulator 6、ios-simulator 5、browser-use 4。四个文档类插件各新增同一份 LibreOffice 转换脚本目录（8 件，四个 tree hash 相同 `8e01d73a`，含带品牌文件名 `ZCode.xba`、`zcode_libreoffice.py`）并删除各自的 `agents/visual-judge.md`；design 插件删 `skills/design/references/output.md`；site 插件把 `scripts/{errors,stage,zcode-site}.mjs` 移到 `skills/site-deploy/scripts/`（我方 main 对应 `apps/drora-cli/packages/drora-site-plugin/scripts/drora-site.mjs`，目录移动与文件改名叠加）；ios-simulator 改为静态读取已保存 scheme，android-emulator 的 SKILL 改为“MCP 可选”。各插件版本号同步上升（如 design 0.7.2→0.8.0、documents 0.2.2→0.2.10），按“名称+版本同行”在 bootstrap/cli/adapters/services/shared/desktop 的 src 中检索无命中。
- [medium] i18n 与 Agent 回复语言（约 8 文件）：UI 五语各删 49 行，新增 57 至 153 行；CLI 英中各 +4 行；新增 `docs/i18n/agent-reply-language.md`。回复语言由设置页经 `platform.setReplyLanguage` 交给 Main 写盘（`packages/ui/src/settingsPageHelpers.tsx:821`），CLI 侧请求超时 2000 ms（`packages/shared/src/zcode-protocol/index.ts:2177`）。合并时要逐语核对真实消费键、Drora 文案与上一轮留下的多语死键。
- [low] 文档增量：设计稿、问题记录与根文档（约 275 文件）：`docs/` 220 件（`docs/issues` 65、根 38、`testing` 23、`ui` 20）、`apps/zcode-cli/docs/` 47 件，另有 `.agents/skills/feature-boundary-planner/references/zcode-feature-graph.yaml`、`third-party/inventory.json` 与 6 份根文档（`THIRD-PARTY-NOTICES.md` +172/-43）。本主题与其它主题重叠 34 件（`docs/testing` 23、`docs/preinstalled-tools` 7、`docs/cua` 3、`docs/i18n` 1），去重后本主题独占 240 件。适合采用上游文档并保留 Drora 规格与 `specs/`；根文档与特性图里的品牌字样按改名规则处理。

## 二、codex 合并提示
- 保留上游提交身份。`git merge-base main a4b444514` 返回 `fec975905a2abd4c07e35c40d51fa097a2258ec9`，`git log -1 --format='%H %P %s' a4b444514` 确认它是 v4.0.0 提交的唯一父提交，`git rev-list --left-right --count main...a4b444514` 为 `1125 1`。正式集成应让 `a4b4445141eb7d3b3e99eada9292775383bfc44e` 成为结果的祖先，改名与兼容适配落在 Drora 侧。验收可用只读 `git merge-base --is-ancestor a4b444514 <结果提交>`。
- 先确认承接的是 `main` 还是包含当前工作的快照。`HEAD=main=e11a32ef4`。只读统计发现 141 个已跟踪路径有未提交改动、318 个未跟踪路径，按已知改名映射与上游增量交叉命中 26 条。重叠包括 `node-repl-host/src/server.ts`、CUA 插件五件、`adapters/src/mcp/index.ts`、`contracts/src/interfaces/mcp.port.ts`、Desktop Main、`SessionPane.tsx` 和架构策略。证据为 `git diff --name-only HEAD`、`git ls-files --others --exclude-standard` 与上游 `--name-status -M` 的路径交集。
- 人工逐块优先级最高的是 `packages/shared/src/channels.ts`、`protocol.ts`、两代协议目录，Desktop `main/index.ts`、`host/index.ts`、`preload/index.ts`，以及 CLI `bootstrap` gateway 和服务层 Agent adapter。上述入口存在已提交双侧差异。`git diff --numstat` 的上游例为 Main 128/20、Host 45/10、Preload 27/0。统一检查角色链 `Main → 窗口 Host → CLI → 投影 → Desktop/手机`，特别是手机白名单、批量删除旧端回退和回复语言广播。
- 按 `specs/drora-rename.md:29`、`:110` 逐类处理品牌路径和豁免。上游的 `apps/zcode-cli`、`packages/zcode-server-cli`、`zcode-protocol*` 要映射到现有 Drora 路径。共享 UI 的 Vault、语音、模型能力设置和 Relay 选择是局部回植点，证据见 `specs/drora-divergence-ledger.md:51`、`:87`、`:114`、`:675`。`git ls-tree -d main:packages` 另列出 Drora 的 `zcode-cua-helper`、`relay-v2-server`、`mobile-web` 等目录。照搬上游父目录会漏掉这些树。
- 归档、Hook 和项目身份必须联审。归档批量调用、回退和 CLI 处理分别见 `packages/services/src/window-controller/windowController.ts:130`、`packages/services/src/zcode-agent/zcodeAgentService.ts:5049`、`apps/zcode-cli/packages/bootstrap/src/zcode-protocol/server.ts:780`。远端 Hook trust 使用 Host 命名空间和实际执行目录，见 `packages/shared/src/remote-workspace-identity.ts:168`。保留 Drora 的本地路径 fallback、owner/lease、远程身份与 persona 父链归属检查，相关分歧见台账 37，`specs/drora-divergence-ledger.md:543`。
- 可整目录采用的源码候选，经 `git ls-tree -r` 检查旧上游、v4 和 `main` 三边，文件数依次为 0/7/0 的 `shared/src/preinstalled-tools`、0/17/0 的 `desktop/src/preinstalled-tools`、0/6/0 的 `ui/src/preinstalled-tools`、0/2/0 的 Windows shim、0/6/0 的 `shared/src/node/windowsGitBashDiscovery`、0/4/0 的 CLI `core/src/tool/cmd-readonly`。外围包导出、架构登记、资源来源及品牌键仍要对接。`packages/rpc/src/proxy-channel.ts` 的旧端和 `main` blob 相同，可直接吸收该文件的上游改动，`rpc/src/index.ts` 需保留 Drora 已有出口。
- 测试目录根据 Git rename 和 case ID 对齐。96 个桌面 rename 全部离开 `manual-review/pending`，其中 terminal/unread 两件拆到 helpers，另有独立删除。UI 分享缓存从 `v4` 到 `conversation-share-interaction` 为 R074。证据为 `git diff -M --name-status fec975905 a4b444514`。保留 Drora 现有 engineering/drora 测试分轨和正式准入合同，见 `specs/drora-divergence-ledger.md:127`、`:262`、`docs/testing/pre-push-hook.md`。
- 根 `package.json`、`pnpm-lock.yaml`、`package-lock.json`、`.oxlintrc.json`、`architecture-policy.yaml`、`scripts/architecture/upstream-snapshot.json` 按配置或生成来源处理。上一轮根级 patch 保留、CLI workspace 拆分和工程首推基线都有独立决定，见 `specs/drora-divergence-ledger.md:94`、`:409`、`:620`。本轮的开源脚本资源缺口、根与 CLI 的 importer 映射应在生成锁文件和快照之前解决。

## 三、契约变化
- 口径：行号默认取新树 a4b444514，标“旧端”的取 fec975905。集合差用 `git grep -ohE '<正则>' <提交> | sort -u` 对两端整树求差；`ZCODE_[A-Z0-9_]+` 整树 764→808 个词元，新树独有 44 个、旧树独有 0 个（codex 的“140 词元/41 新增”是 diff 增删行口径，两者不矛盾）。
- ZCODE_CREDENTIALS_FILE — 增 — packages/shared/src/credential-security/credentialFile.ts:14（常量 ZCODE_CREDENTIALS_FILE_ENV；Desktop 启动时清除，packages/desktop/src/main/desktopDataBaseDirBootstrap.ts:45）
- ZCODE_CREDENTIAL_SECRET / ZCODE_CREDENTIAL_SECRET_FILE — 改（“两键同设即不可用”的判定搬家） — 旧端 packages/shared/src/credential-security/systemCredentialCipher.ts:146 → 新端 packages/shared/src/credential-security/credentialFile.ts:118
- ZCODE_PREINSTALLED_TOOLS_AVAILABLE — 增 — packages/shared/src/preinstalled-tools/contract.ts:7；消费 apps/zcode-cli/packages/adapters/src/exec/shell-init-snapshot.ts:196；注入 packages/services/src/zcode-agent/zcodeAgentProcessManager.ts:1242
- ZCODE_PREINSTALLED_TOOLS_CDN_BASE_URL — 增 — packages/desktop/src/preinstalled-tools/catalog.ts:11
- ZCODE_PREINSTALLED_TOOLS_RECORD — 旧树无此词元，新树仅见于退役说明 — apps/zcode-cli/docs/design/v2/preinstalled-document-tools.md:5
- ZCODE_CUA_PERMISSION_BROKER_SOCKET — 改（读取改用常量，新增哨兵值 in-process） — 旧端 apps/zcode-cli/packages/node-repl-host/src/server.ts:456 → 新端 :453、:455；常量 packages/zcode-cua/broker-socket-path.d.ts:1、:2；我方 main 仍是双轨字面量 main:apps/drora-cli/packages/node-repl-host/src/server.ts:457
- ZCODE_CUA_PLUGIN_ROOT / ZCODE_CUA_HELPER_ADDON — 改（用于定位 SEA 预种 addon） — apps/zcode-cli/packages/node-repl-host/src/server.ts:478、:517
- ZCODE_PROJECT_DIR — 改（Hook 脚本解析改用常量表） — packages/shared/src/workspace-hook-config.ts:403
- ZCODE_PROCESS_LABEL — 改（预装子进程取值 preinstalled-tools） — packages/desktop/src/preinstalled-tools/mainBridge.ts:57
- ZCODE_OFFICIAL_ENDPOINT — 改（消费脚本随 site 目录迁移） — 旧端 apps/zcode-cli/packages/zcode-site-plugin/scripts/zcode-site.mjs:12 → 新端 apps/zcode-cli/packages/zcode-site-plugin/skills/site-deploy/scripts/zcode-site.mjs:12
- 测试 env 键（生产源码内读取）ZCODE_E2E_PREINSTALLED_TOOLS_CATALOG、ZCODE_E2E_PREINSTALLED_TOOLS_EXIT_BEFORE_INIT — 增 — packages/desktop/src/preinstalled-tools/catalog.ts:34、process.ts:22
- E2E 配置键 ZCODE_E2E_SHARED_STAGE、ZCODE_E2E_PYTHON_ARTIFACT、ZCODE_E2E_PREINSTALL_ARTIFACTS、ZCODE_E2E_PREINSTALL_UPGRADE_ARTIFACT、ZCODE_E2E_PREINSTALL_FIXTURE_URL — 增 — packages/desktop/wdio.conf.ts:660、:5639、:5648、:5649、:5675
- ZCODE_E2E_MAX_INSTANCES — 改（解析入口迁移） — 旧端 packages/desktop/wdio.conf.ts:4719 → 新端 packages/desktop/test/e2e/helpers/e2e-spec-resolution.ts:169
- ZCODE_E2E_REMOTE_RELEASE_DIR、ZCODE_E2E_RUN_SCOPE — 增 — packages/desktop/test/e2e/helpers/e2e-remote-release-requirement.ts:25、packages/desktop/test/e2e/reporting/e2e-reporting.ts:187
- 仅文档/测试 fixture 的键 ZCODE_E2E_CI_AUDIT_JSON、ZCODE_E2E_RESULTS_PUBLISHED_BY_SUMMARY、ZCODE_FEEDBACK_REPORT_PAGE_URL、ZCODE_E2E_RECORD_LOGOUT_GATE、ZCODE_E2E_LIBREOFFICE_ARTIFACT、ZCODE_REASONING_BASELINE_REF、ZCODE_FALLBACK_*（6 个）、ZCODE_E2E_DOCUMENT_PYTHON/SAMPLES、ZCODE_E2E_LIBREOFFICE_SYSTEM_APP/DEFAULT_PROFILE — 增 — docs/testing/conversation-session-automatic-e2e-ci.md:135、:87；docs/testing/e2e-failure-artifact-report-upload.md:88；docs/testing/desktop-auth-config-e2e-cases.md:462；docs/conversation-session-case-catalog.md:6031；packages/ui/test/browser/manual-review/pending/reasoning-render-performance.test.mjs:28；packages/desktop/test/e2e/fixtures/fs/conversation-session/conversation-session-preinstalled-tools-real-loopback/fallback_checks.py:33、:34、:38、:41、:43、:46；同用例 conversation-session-preinstalled-tools-real-loopback.test.ts:131、:132、:133、:134
- 符号常量（非 env）ZCODE_CUA_IN_PROCESS_BROKER_SOCKET="in-process"、ZCODE_REPLY_LANGUAGE_REQUEST_TIMEOUT_MS=2_000、ZCODE_PROVIDER_PROJECT_TOKEN_NETWORK_ERROR=-32033 — 增 — packages/shared/src/runtimeEnv.ts:16；packages/shared/src/zcode-protocol/index.ts:2177、:2975；编译期常量 __ZCODE_PREINSTALL_TEST_BUILD__ — 增 — packages/desktop/tsup.config.ts、packages/desktop/src/preinstalled-tools/catalog.ts:8；CMake 变量 ZCODE_SHIM_OUTPUT_DIR — 增 — packages/desktop/native/windows-preinstalled-entry-shim/CMakeLists.txt:9
- IPC 通道 zcode:preinstalled-tools:command、zcode:preinstalled-tools:get-state、zcode:preinstalled-tools:state、zcode:set-reply-language — 增 — packages/shared/src/channels.ts:232、:233、:234、:562；Host 消息 reply-language-changed — 增 — 同文件 :749；`"zcode:…"` 通道字面量整树 220→224，删 0
- 手机附件白名单 ServiceChannels.ClientConfig — 增 — packages/desktop/src/host/windowHostAttachmentRpcPolicy.ts:60
- V4 方法 v4/storage/sessionData/deletionPreviewBatch、v4/telemetry/turn-admission — 增 — packages/shared/src/zcode-protocol-v4/transport.ts:398、:453；`"v4/*/*"` 方法字面量整树 46→48，删 0
- 旧协议方法 session/readReplyLanguage、plugins/workspaceTrust — 增 — packages/shared/src/zcode-protocol/index.ts:4439、:4526；回复语言请求体 { language } — 增 — 同文件 :2182
- turn.started 的可选字段 isFirstMessage — 增 — packages/shared/src/zcode-protocol/index.ts:1620
- 协议版本 ZCODE_PROTOCOL_VERSION=1、ZCODE_PROTOCOL_V4_WIRE_VERSION=3、V4_WIRE_PROTOCOL_VERSION=3 — 未变（两端同值） — packages/shared/src/zcode-protocol/index.ts:140、:142；packages/shared/src/zcode-protocol-v4/core.ts:8
- 预装记录与状态的 schemaVersion: 1 — 增 — packages/shared/src/preinstalled-tools/contract.ts:178、:191
- 共享设置键 totalTokensReminderEnabled（默认 false）、agentAlwaysBackgroundEnabled（默认 true）、replyLanguage — 增 — packages/shared/src/protocol.ts:372、:374、:378；schema packages/shared/src/validationAppSettings.ts:587、:588、:593
- 会话历史 metadata 字段 skillsListingDelta（source=skills_listing） — 增（旧树 0 命中；shared/services 未见消费） — apps/zcode-cli/packages/core/src/agent/message-history.ts:109、apps/zcode-cli/packages/core/src/skills/listing.ts:52
- CLI 参数 --browser-state、--no-browser-state、--total-tokens-reminder、--agent-always-background — 增 — apps/zcode-cli/packages/cli/src/arguments.ts:30、:71；SEA 参数 --darwin/--linux/--win — 增 — apps/zcode-cli/packages/cli/scripts/sea-targets.mjs:153
- _meta 键（zcode.cua/*，共 4 个：app-associations-v1、official-frame-integrity-v1、request-access-status-v1、target-app-display-v1） — 未变（两端集合相同，增删 0）
- 权限键 zcode:permission-capability:official_cua — 未变（两端集合相同，增删 0）
- 工具权限名 waitForMcpServers — 增 — apps/zcode-cli/packages/core/src/tool/handlers/wait-for-mcp-servers.ts:97；`permission: "…"` 整树 24→25，删 0
- 权限提示遥测枚举 allow_once、allow_project、allow_session、allow_full_access、allow_switch_guarded、deny、workflow_refine、allow_always_other — 增 — packages/shared/src/conversation-telemetry/permissionPromptTelemetry.ts:12 至 :22
- 持久化文件 security/workspace-plugin-trust-v1.json — 增 — apps/zcode-cli/packages/bootstrap/src/workspace-plugin-trust/CONTRACT.md:7
- 诊断码 CLI_OAUTH_INVALID_FLOW_CODE=3004、plugin_load_failed、workspace_hook_script_unavailable — 增 — apps/zcode-cli/packages/adapters/src/auth/cli-oauth.ts:9；apps/zcode-cli/packages/contracts/src/plugins/index.ts:58；apps/zcode-cli/packages/contracts/src/hooks/workspace-hook-trust.ts:87
- 诊断码 project_token_network_error、project_token_timeout — 改（改为导出常量） — packages/shared/src/project-access-token.ts:110、:111
- 诊断码 CREDENTIAL_SECURE_STORAGE_UNAVAILABLE — 改（诊断体改为带 stage/errorCode/osCode 的受控结构） — 旧端 packages/shared/src/credential-security/systemCredentialCipher.ts:73 → 新端 :104、:133；contract.ts:59、:74
- 诊断码 ZCODE_CREDENTIAL_STORE_CHANGED — 继续用于凭据代际防护 — packages/shared/src/node/privateFilePersistence.ts:44
- 归属错误码 project.host-mismatch — 改（拆为 .owner、.project、.fork 三个分支码） — 旧端 packages/services/src/project-storage/project-repository.ts:123、:130、:594 → 新端 packages/services/src/project-storage/host-mismatch.ts:7、:8、:9
- MCP 传输错误分类 session_expired、stream_open_failed、other；对 -32000 的连接关闭识别 — 增 — apps/zcode-cli/packages/adapters/src/mcp/transport-errors.ts:19、:10、:30、:53；诊断出站 ConnectionClosed、CONNECT_TIMEOUT — 增 — apps/zcode-cli/packages/adapters/src/mcp/index.ts:1702、:2770
- Windows runtime host 的 destroyReason：invalid_frame、invalid_event、start_cancelled、helper_error、cleanup_complete — 增 — packages/services/src/windows-runtime-host/index.ts:139、:167、:209、:224、:298
- Windows runtime host 退出诊断行 [windows-runtime-host:exit] {json} 与失败阶段码 snake_case（create_cli、control_pipe、control_write 等，旧端为带空格英文短语） — 增/改（旧树 0 命中） — scripts/windows-runtime-host/main.cpp:23；消费 packages/services/src/zcode-agent/zcodeAgentProcessManager.ts:1274；验收 scripts/windows-runtime-host/host-acceptance.cjs:105
- 工具失败码 Write：write_file_not_read→2、write_stale_file→3，增 IS_DIRECTORY=17、NOT_REGULAR_FILE=18，删 write_partial_read、write_permission_denied、write_secret_detected、write_io_error、write_directory_not_found — 改 — 旧端 apps/zcode-cli/packages/contracts/src/tools/write.ts:149 至 :155 → 新端 :151 至 :154（新树已无旧字符串码引用）
- 工具失败码 Edit UNSUPPORTED_ENCODING=15、Read BINARY_FILE=4 与 DEVICE_FILE=9、WaitForMcpServers 41 — 增 — apps/zcode-cli/packages/contracts/src/tools/edit.ts:190；apps/zcode-cli/packages/contracts/src/tools/read-pdf.ts:16、:19；apps/zcode-cli/packages/core/src/tool/handlers/wait-for-mcp-servers.ts:22
- 工程审计码 INVALID_EXTERNAL_LIVE_CONTRACT — 增 — scripts/lib/conversation-session-formal-admission-contract.mjs:326
- UI 设置操作追踪名 toggle_total_tokens_reminder、toggle_agent_always_background — 增 — packages/ui/src/lib/userActionTraceCatalog.ts:83、:84
- DRORA_ 键 — 上游增量未触及（`git grep -l 'DRORA_' a4b444514` 为 0，diff 新增行含 drora 的为 0）；我方 main 有 216 个带引号的 DRORA_* 词元，上游新增的 ZCODE_ 键落在我方已改名的 5 个文件里：packages/shared/src/runtimeEnv.ts（53 处）、apps/drora-cli/packages/node-repl-host/src/server.ts（4）、apps/drora-cli/packages/cli/src/env.ts（6）、packages/desktop/src/main/desktopRuntimeEnv.ts（71）、apps/drora-cli/packages/adapters/src/exec/shell-init-snapshot.ts（2）

## 四、工程面与 CUA 变化
- 工程：全貌：`git diff --shortstat fec975905 a4b444514` 为 2209 files changed, 149753 insertions(+), 24801 deletions(-)；`git diff -M --name-status fec975905 a4b444514` 为 A690/M1404/D15/R100。按新路径聚合：packages/desktop 687（A/M/D/R=298/290/3/96）、apps/zcode-cli/packages/core 297、docs 220、packages/ui 176（24/150/1/1）、adapters 152、bootstrap 129、design-plugin 89、shared 69、contracts 50、services 48、apps/zcode-cli/docs 47、pdf-plugin 35、documents-plugin 30、cli 25、spreadsheets-plugin 23、scripts 16、presentations-plugin 14、zcode-server-cli 12，其余均不超过 10。`git diff -M --dirstat=files,0,cumulative` 为 apps/zcode-cli 44.3%、packages 43.9%、packages/desktop 28.4%、docs 10.3%、packages/ui 8.2%、scripts 0.7%。
- 工程：14 个主题的 fileCount 是各自 paths 的 `git diff --stat` 末行，主题之间有重叠；按“先匹配先归属”把 2209 个文件逐个归位后合计恰为 2209，无遗漏。
- 工程：根 package.json：版本 3.18.2→4.0.0（:3）；新增 imports 段（:7，#libreoffice/*、#preinstalled-common/*、#preinstalled-python/*、#preinstalled-qpdf/*、#preinstalled-pandoc/*、#preinstalled-poppler/*）；lint 追加 check-document-libreoffice.mjs 与 check-document-python.mjs（:71）；新增 test:git-invocation（:89）；新增 devDependencies tar-stream 3.1.8、unbzip2-stream 1.4.3、yauzl 3.3.0、zod 4.6.5 与 workspace 依赖 @zcode/shared。package-lock.json 只有版本号两处变化。
- 工程：各包 package.json：adapters 增 chokidar 4.0.3 与 ./skills/catalog 出口（:124）；contracts 的 zod ^3.24.0→4.6.5 并删 zod-to-json-schema（:101）；desktop 增 tar 7.5.13 与 prepare:preinstalled-entry-shim 脚本（:100）；zcode-server-cli 增 tar 7.5.13；ui 增 @radix-ui/react-roving-focus 1.1.11（:46）；shared 增 ./preinstalled-tools 与 ./preinstalled-tools/node 出口；zcode-cua 增 ./broker/in-process 出口。
- 工程：pnpm-lock.yaml +37/-13：根 importer 增 @zcode/shared、tar-stream、unbzip2-stream、yauzl、zod；adapters 增 chokidar；contracts zod 3.25.76→4.6.5 并删 zod-to-json-schema；desktop 与 zcode-server-cli 增 tar；ui 增 react-roving-focus；react-doctor 与 oxlint-plugin-react-doctor 0.9.22→0.9.23（:11554、:10998）。
- 工程：architecture-policy.yaml +265/-6：登记 12 个新模块 id（bash-cmd-readonly-policy :738、mcp-runtime、live-config-watch、skill-live-catalog、plugin-discovery、preinstalled-tools-contract :1868、desktop-preinstalled-tools、ui-preinstalled-tools、shortcuts、workspace-plugin-trust、workspace-plugin-declaration、windows-git-bash-discovery）及 opensource-cua-broker-placeholder 等例外条目；删除 node-repl-host/src/no-progress-guard.ts 的 unmanaged 例外。scripts/architecture/upstream-snapshot.json +924/-1303。
- 工程：.oxlintrc.json：max-lines 豁免新增 apps/zcode-cli/packages/core/src/runtime/agent-runtime.ts、core/src/tool/executor/call-runner.ts、core/src/runtime/methods/compact-active.ts（`**/` 与 `src/` 两处）。.gitattributes：新增 scripts/preinstalled-tools/python/locks/*.txt text eol=lf。
- 工程：scripts/ 16 件：新增 check-document-libreoffice.mjs、check-document-python.mjs 及其测试、native-binary-archs.mjs、preinstalled-tools/{README.md,catalog.test.ts}、test/{audit-conversation-session-json-out.test.mjs,git-product-invocation.test.ts}；修改 windows-runtime-host/{main.cpp,host-acceptance.cjs}、engineering-test-files.json（+13/-1，移除 packages/desktop/test/prepareAgentNodeBundle.test.ts）、lib/conversation-session-formal-admission-contract.mjs。我方 main 另有 scripts/drora-test-files.json，不在上游增量内。
- 工程：CI：上游开源树不含 .github/ 与 .gitlab（`git ls-tree -r --name-only a4b444514 | grep -c -E '^\.github/|^\.gitlab'` 为 0），pnpm-workspace.yaml、mise.toml、.nvmrc、knip.json、vitest.config.ts、.husky/pre-push 在增量里均无变化；Windows 分片、汇总与上传的变化只体现在 wdio.conf.ts、报告代码与 docs/testing 文档。我方 main 的 .github/workflows/{ci,cli-sea,deploy-website,release}.yml 不在增量内。
- 工程：资源脚本缺口：根 package.json:7 的 import map 指向 scripts/preinstalled-tools 下的六个子目录，开源树只有 README.md 与 catalog.test.ts；apps/zcode-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs:83-84 需要 packages/zcode-cua/binding.gyp 与 src/native，上游 v4 与我方 main 的 packages/zcode-cua 都没有，上游该包依赖也只有 @modelcontextprotocol/sdk（package.json:65-67）。该脚本 import 的 scripts/native-binary-archs.mjs 上游有、我方 main 无。
- 工程：版本号 bump（均只在各包 manifest 与 package.json 内）：zcode-cli 0.17.1→0.18.0、zcode-cua 与 cua-plugin 0.6.5→0.6.6、node-repl-host 0.7.0→0.7.1、design-plugin 0.7.2→0.8.0、documents/presentations/spreadsheets 0.2.2→0.2.10、pdf-plugin 0.2.3→0.2.11、android-emulator 0.1.1→0.1.3、browser-use 0.5.1→0.5.2。
- 工程：目录映射补充：任务给的映射表之外，`git ls-tree -d` 显示上游 packages/zcode-server-cli 在 main 上是 packages/drora-server-cli（@drora/server-cli）；main 另有上游没有的 packages/{mobile-web,relay-v2-server,zcode-cua-helper} 与 packages/ui/src/{drora-persona,mobile,team,voice}。
- 工程：三边核对（旧上游/v4/main，main 按 apps/zcode-cli→apps/drora-cli 映射）：packages/shared/src/preinstalled-tools 0/7/0、packages/desktop/src/preinstalled-tools 0/17/0、packages/ui/src/preinstalled-tools 0/6/0、Windows shim 0/2/0、core/src/tool/cmd-readonly 0/4/0、core/src/mcp/runtime 0/5/0、core/src/skills 0/6/0、adapters/src/plugins/discovery 0/5/0、adapters/src/plugins/workspace-plugin-declaration 0/5/0、adapters/src/watch 0/5/0、bootstrap/src/workspace-plugin-trust 0/5/0、shared/src/node/windowsGitBashDiscovery 0/6/0、scripts/preinstalled-tools 0/2/0、scripts/native-binary-archs.mjs 0/1/0；packages/ui/src/shortcuts 为 5/9/5。
- 工程：15 条 D 的路径与 96 条 E2E rename 的旧路径在我方 main 上全部存在；E2E 这 96 个旧路径在 main 上与旧上游 blob 全部不同，新路径全部不存在。
- CUA：packages/zcode-cua 6 件：版本 0.6.5→0.6.6（package.json:3）；新增 ./broker/in-process 出口（package.json:41）与 broker-in-process.{js,d.ts}，开源实现在 broker-in-process.js:4 直接抛 CuaHelperError("Computer Use is not available in this build.")；broker-socket-path.{js,d.ts} 增 BROKER_SOCKET_ENV、IN_PROCESS_BROKER_SOCKET="in-process"（broker-socket-path.d.ts:1、:2）与 mintBrokerSocketPath 转出口；test/availability.test.ts +11。上游包自述为 API 兼容占位包（package.json:68 `zcodeCuaPlaceholder: true`）。
- CUA：我方 main 的 packages/zcode-cua 是真实还原引擎：main:packages/zcode-cua/package.json:2-6 为 @drora/drora-cua 0.6.5、`droraCuaPlaceholder: false`，树里有 src/、upstream/zcode-cua-0.6.{3,5}.index.js、mcp/、broker/、drora-helper-locations.js，没有 test/availability.test.ts 与 vitest.config.ts。上游 6 件中 package.json 与 broker-socket-path.{js,d.ts} 两侧都改过（我方 broker-socket-path.js 转出自 ./broker/socket-path.js，上游转出自 ./broker.js），必冲突；其余 3 件为纯新增。main 上检索 broker/in-process、in-process、IN_PROCESS_BROKER 均无命中。
- CUA：硬断裂点：上游 apps/zcode-cli/packages/node-repl-host/src/server.ts 新增 `import { BROKER_SOCKET_ENV, IN_PROCESS_BROKER_SOCKET, mintBrokerSocketPath } from "@zcode/zcode-cua/broker/socketPath"`，而 main:packages/zcode-cua/broker-socket-path.js 只有一行 `export { resolveBrokerSocketPath } from "./broker/socket-path.js"`，这三个符号我方不提供；main:apps/drora-cli/packages/node-repl-host/src/server.ts:457 的 `env.ZCODE_CUA_PERMISSION_BROKER_SOCKET?.trim() ?? env.DRORA_CUA_PERMISSION_BROKER_SOCKET?.trim()` 与上游同一行（新端 :453-:455）的改动正面相撞。
- CUA：apps/zcode-cli/packages/zcode-cua-plugin 5 件：.zcode-plugin/plugin.json:3 与 package.json:3 升 0.6.6；computer-use-client.mjs 的 projectToHost（新端 :449）增加 options.emit，把 structuredContent 的 forDisplay 投影作为 text 副本随图输出（:455-:470），绑定、探针与刷新观察改用 `{ emit: false }`（:985、:997、:1085），解封时过滤该副本（:1124）；`_meta` 透传两行（:484）是未变的上下文行；docs/computer-use.md 与 SKILL.md 改了 unwrap 说明和 app 名示例。
- CUA：apps/zcode-cli/packages/node-repl-host 9 件：server.ts +81/-16，captureComputerUseRuntimeFromEnvironment 改用 BROKER_SOCKET_ENV 并在值为 in-process 时走 createInProcessComputerUseRuntime（:453-:455；首次调用才启动、失败不缓存、dispose 停止，:470-:512）；新增 findSeededCuaAddon（:518）与 test/in-process-cua-runtime.test.ts；删除 src/no-progress-guard.ts（-96）与 test/no-progress-guard.test.ts（-108），architecture-policy.yaml 与 .oxlintrc 相关例外同步撤掉。我方 main 仍保留这两个被删文件，且 server.ts:40、:194 仍引用 createNoProgressGuard。
- CUA：独立 CLI 的凭据铸造：packages/shared/src/runtimeEnv.ts:16 增 ZCODE_CUA_IN_PROCESS_BROKER_SOCKET="in-process"，:203 增 mintStandaloneZCodeCuaBrokerCredentials()；apps/zcode-cli/packages/cli/src/env.ts:61 的 mintStandaloneCuaCredentialsIfEligible 在非 protocol、非 plugin-host 且平台为 darwin/win32 时调用（apps/zcode-cli/packages/cli/src/main.ts:34-:38）。我方 main 的 cli/src/env.ts 已带 6 处 DRORA_ 键。
- CUA：SEA：新增 apps/zcode-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs（123 行），CUA_SEA_TARGETS 为 darwin-arm64、darwin-x64、win-arm64、win-x64，CUA_SEA_ADDON_SEED_PATH="native/ax_native.node"（:11-:12）；仅 isRealComputerUseProducerInstalled 为真时收集（:33-:34）；darwin 主机现编 addon 需 packages/zcode-cua/binding.gyp 与 src/native（:83-:84），这两者在 上游 v4 与我方 main 都不存在（`git ls-tree a4b444514:packages/zcode-cua binding.gyp src` 与 main 同查均无输出），依赖里也没有 node-gyp/node-addon-api。sea-official-plugin-assets.mjs 接入 collectCuaRuntimeFiles，注释说明只在 darwin/win SEA 内置。
- CUA：其它对 CUA 的引用变化（codex 未列）：bootstrap 把 computerUse 特性→node_repl 桥接判断从 app/runtime-config.ts 移到 mcp-config.ts（新增 `computerUse?: boolean`，`if (input.computerUse && configured.node_repl) bridgeNames.add("node_repl")`），app/dynamic-mcp-config.ts 传入 `computerUse: input.runtimeFeatures?.computerUse === true`；core/src/mcp/index.ts 把 ZCODE_CUA_CANONICAL_MODEL_PREFIX（"mcp__computer-use__"）改为导出，core/src/runtime/methods/mcp.ts 用它构造 OFFICIAL_CUA_MODEL_SERVER_PART 做 MCP server 名匹配（waitForMcpServers）。
- CUA：Helper 所有权：上游 v4 仍保留 Desktop 的 Windows Helper 准备与打包入口（packages/desktop/scripts/prepare-runtime-assets.mjs:24、packages/desktop/scripts/prepare-windows-cua-helper.mjs:26）；后者在本次增量里未改，前者的改动不涉及 CUA（只加了预装 shim 准备步骤）。scripts/native-binary-archs.mjs 的注释写明 build-cua-helper-app.mjs 不导出到开源树。我方 main 的 packages/zcode-cua-helper（@drora/drora-cua-helper-runtime 0.6.1）是上游没有的目录，上游增量不涉及它。

## 五、我方受保护区与重叠
- CUA SDK 还原区：重叠 6 文件；手工逐块，且含一处须单独裁定。上游 6 件：`broker-in-process.{js,d.ts}` 新增、`broker-socket-path.{js,d.ts}` 修改、`package.json` 修改（0.6.5→0.6.6 并新增 `./broker/in-process` 导出）、`test/availability.test.ts`（本仓无此文件，属 ours 删/theirs 改，按台账 40 #5 保持缺席）。上游占位实现里 `startInProcessComputerUseBroker` 直接抛 helper_unavailable，不能照取；而上游 `node-repl-host/src/server.ts:19–27` 已静态 import `@zcode/zcode-cua/broker/in-process` 与 `BROKER_SOCKET_ENV/IN_PROCESS_BROKER_SOCKET/mintBrokerSocketPath`，改名后落到的 `@drora/drora-cua/broker/in-process` 本仓包没有（main 的 `broker-socket-path.js` 只有一行 `export { resolveBrokerSocketPath } from './broker/socket-path.js'`）。保住 `@drora/drora-cua` 包名、Helper 身份五常量（`broker-helper-constants.js:1–5`）、已退役的 stdio 14 工具面缺席。是否按官方 v4.0.0 发行 bundle 把 in-process broker 还原进本仓，属「会丢我方特性」类，需用户裁定；裁定前不得整包取上游。证据：`git diff --stat fec975905 a4b444514 -- packages/zcode-cua`（6 files, +43/−2）；`git show a4b444514:packages/zcode-cua/broker-in-process.js`；`git grep -n 'broker/in-process' a4b444514`。（依据：specs/drora-rename.md:34–58（豁免区 2 与 Helper 身份修订）；specs/cua-3.17.2-alignment.md:37–49（R3 修订·不变项与证据规则）；specs/drora-divergence-ledger.md:135–144（台账 15/16）、630、632（台账 40 #5/#7）、689–694（stdio 14 工具面退役）。）
- CUA Helper 还原区与产品身份：重叠 0 文件；keep-ours（本次无重叠）。`git diff --name-status fec975905 a4b444514 -- packages/zcode-cua-helper` 无输出。注意工作区在该目录下有 278 个未提交文件（native/），特性分支同名 278 件，合并时不要把这些当成基线。（依据：specs/drora-rename.md:34–58；specs/cua-3.17.2-alignment.md:32–49、119–124；specs/win32-cua-0.6.5-implementation-design.md:106–161。）
- 官方 CUA 插件种子与 producer：重叠 5 文件；手工逐块。命中 manifest、包清单、使用文档、客户端脚本和 Skill。官方插件名 `@zcode/zcode-cua-plugin` 及 `.zcode-plugin` 目录保留，按官方 0.6.6 配套 SDK 与宿主契约逐项吸收。保留已有逐字 producer 脚本的参照用途及休眠验收状态。证据：`git diff --name-status fec975905 a4b444514 -- apps/zcode-cli/packages/zcode-cua-plugin` 返回上述 5 件；两侧 `package.json:3–7` 分别为 0.6.5 和 0.6.6。 这 5 件在工作区全部有未提交改动（git status M），合并分支不含这些改动，合回 main 时会再撞一次。（依据：specs/drora-rename.md:29–33、70–76；specs/drora-divergence-ledger.md:140–144、664–671、689–694。）
- CUA 宿主桥接与精细 lint 豁免：重叠 9 文件；手工逐块。`node-repl-host/src/server.ts` 上游本次改 525 行：新增 in-process CUA runtime（`createInProcessComputerUseRuntime`、`findSeededCuaAddon` 读 `<插件根>/native/ax_native.node`）、`captureComputerUseRuntimeFromEnvironment` 改读 `BROKER_SOCKET_ENV` 并对 `IN_PROCESS_BROKER_SOCKET` 分流，同时删除 no-progress-guard（上游同时删 `src/no-progress-guard.ts` 与其测试，本仓未改，随删）。R3 规则禁整文件 take-theirs：保住 `@drora/drora-cua` 导入、`zcode.node-repl.computer-use-bridge` 冻结符号（`mcp-server.test.ts` 两处）、`ZCODE_CUA_*` 桥接键与 `ZCODE_HOME` 透传；in-process 分支依赖的 SDK 导出本仓没有，按「CUA SDK 还原区」的裁定结果处理。`.oxlintrc.json` 维持子目录级豁免与 `max-lines` 单规则豁免。本仓 `server.ts` 相对 base 只多 R10 键归一 7 行（`env.ZCODE_CUA_PERMISSION_BROKER_SOCKET ?? env.DRORA_…`），而上游正好改写同一处为 `env[BROKER_SOCKET_ENV]`，是真冲突块。上游增量里有 32 件带 CUA 包名、`ZCODE_CUA_*` env 键、`zcode.node-repl.*` 桥符号或 `com.zcode/*` meta 键（改名后会变成 `@drora/zcode-cua-plugin`、`DRORA_CUA_*` 等），逐件按本仓现值回写。证据：`git diff fec975905 a4b444514 -- apps/zcode-cli/packages/node-repl-host/src/server.ts`；out/upstream-v4/divergence-verify/wirekeys.json。（依据：specs/drora-divergence-ledger.md:44–49、146–162、229；specs/upstream-v3.18.0-migration.md:77、99、253；packages/services/src/node.ts:1234–1255；.oxlintrc.json:205–210、273–278。）
- CUA 桥接的装配脚本、测试侧冻结键与 Windows staging：重叠 13 文件；手工逐块。这些是 CUA 特性落在共享文件里的接线：`node.ts`/`desktopHostProcess.ts` 之外，`services` 常量区的 ZCODE_ 键面经 `shared/runtimeEnv.ts`、`desktopRuntimeEnv.ts`、`bootstrap/mcp-config.ts` 被消费；`prepare-agent-node-bundle.mjs` 与 `prepare-runtime-assets.mjs` 负责 Windows Helper staging 与 design seed（上游改 213 行/5 行），`desktop/package.json` 的 build 序列含 `prepare:cua-helper`。上游 v4.0.0 在 `runtimeEnv.ts` 新增 `ZCODE_CUA_IN_PROCESS_BROKER_SOCKET='in-process'` 与 `mintStandalone…CuaBrokerCredentials`，属加法，可吸收，但键值须保 ZCODE_ 原名。三个测试（`cli.unit.test.ts`、`plugin-host-entry.test.mjs`、`mcp-tool-bridge.test.ts`）本仓已改为引用导出常量而非 DRORA_ 字面量，取上游版本时逐处复核。`mcp-runtime.test.ts`、`tool-executor-trace.test.ts` 本仓只多中文裁定注释，可直接取上游。证据：main 对 T(fec975905) 的 ours-only 行含 cua 关键词：mcp-config 3、desktopRuntimeEnv 20、prepare-agent-node-bundle 35、runtimeEnv 6（out/upstream-v4/divergence-verify/attribute.txt）。（依据：specs/drora-divergence-ledger.md:146–162（台账 17 桥接 env 键双轨）、246（台账 27 prepare 双脚本并集）、319–320（台账 32 ③ mcp-tool-bridge 播种键）、495–503（台账 36 CUA host ×5）；specs/cua-gap-remediation-2026-11-09.md:34–49（R1.1/R1.2）；specs/upstream-v3.15.1-migration.md:139–147（Windows CUA 唯一 staging）。）
- 自研扩展服务与平台装配：重叠 2 文件；手工逐块。三个自研目录均为 0。`node.ts` 与桌面 `main/index.ts` 命中，按官方装配结构重接仍在使用的自研端口。官方 `services/src/extensions/` 继续拥有扩展宿主职责。（依据：AGENTS.md:57–60；specs/upstream-v3.16.1-migration.md:113–119；specs/upstream-v3.18.0-migration.md:12–17；specs/drora-divergence-ledger.md:244。）
- 插件 UI 与宿主桥：重叠 2 文件；手工逐块。命中 `adapters/useMarketPluginUi.ts` 与 `WorkspaceShellLayout.tsx`（本仓在 Shell 里接了插件 UI 面板入口）。吸收官方目录与视图演进，沿本仓插件宿主桥保住管理页面、`notifyOpenWith` 动作及既有面板双向消息。上轮共享文件按方法并集落位，见迁移规格第 292 行。（依据：specs/upstream-v3.18.0-migration.md:16、292；specs/obsidian-vault-phase2-true-extraction.md:71–96；packages/ui/src/plugin-ui/CONTRACT.md:7–26。）
- 自研语音与官方 ASR 收编：重叠 26 文件；手工逐块。自研 `voice/`、`voice-input/` 服务目录为 0 命中；命中的是平台桥共享件：`desktopMainIpcPlatform.ts`（麦克风策略 IPC，本仓 +251 行，上游改 431 行）、`preload/index.ts`（+73）、`desktopPlatform.ts`、`shared/platform.ts`（IPlatformService 可选 mic 方法，本仓 +76，上游改 1415 行）、`client/globals.d.ts`、`shared/{channels,protocol,test-ids}.ts`，以及 `ensure-local-runtime-assets.mjs` 的 macOS key-tap 资产与 `desktop/package.json` 的 `prepare:macos-key-tap`。以 theirs 为底重放这些 Drora 块。官方 E2E `composer-voice-input.test.ts` 与两份 fixtures 本仓无改动（FAST-FORWARD/新增），可直接取上游，取后按台账 44 复核互斥门前提（默认 `voiceComposerEntryHidden=true` 不变）。（依据：specs/drora-divergence-ledger.md:675–687；specs/upstream-v3.18.0-migration.md:94、292；specs/voice-agent-integration.md:54（§2 契约与接缝）、484（§5.6 系统级听写/key-tap）；docs/upstream-sync/2026-10-31-v3.17.1/feature-preservation.md:33（PF08）。）
- Persona 资料域与 fork 接缝：重叠 29 文件；手工逐块。codex 原清单只有 UI 与 fork 两处；人格特性还接在 CLI 运行时与协议共享件里：`turn-loop.ts`（P0a 轮内捕获编排，本仓 +102 行，上游改 475 行）、`turn.ts`（+46）、`internal.ts`/`runtime/types.ts`/`agent-runtime.ts`（PersonaCapturePort 等端口）、`runtime-provider-request-messages.ts`（应用投影）、`drora-protocol/server.ts`（+63）、`drora-protocol-entrypoint.ts`（管理端口）、services `droraAgent.ts`（+71）与 `droraAgentService.ts`（persona +97 行，上游改 8083 行）、`shared/drora-protocol/index.ts`（persona 14 方法族）与 `drora-protocol-v4/transport.ts`（能力广告位）。以 theirs 为底逐块重放；fork 按 live 父链归属放行（台账 40 #3）。`drora-feature-graph.yaml` 上游只改 19 行，persona 节点/边按台账 30 做 union。（依据：specs/upstream-v3.17.1-migration.md:202–203；specs/upstream-v3.18.0-migration.md:16、292；specs/drora-divergence-ledger.md:545–562、628；apps/drora-cli/packages/bootstrap/src/drora-protocol/server-operations.ts:2698–2707；specs/drora-persona-system.md:118（§6 捕获、请求投影与恢复）；docs/upstream-sync/2026-10-31-v3.17.1/feature-preservation.md:34（PF09）；specs/upstream-v3.18.0-migration.md:292、316（SettingsPage 四分区重放、feature-graph union）。）
- Agents Team：重叠 38 文件；手工逐块。自研 `ui/src/team/`、`core/src/team/`、`app/drora-team/` 为 0 命中；Team 的共享触点远多于 codex 列的 9 件：`ConversationStatusPanel.tsx`（team 分区，本仓 +271 行，上游改 2288 行）、`conversationStatusPanelModel.ts`、`ConversationTimeline.tsx`（团队卡轮内挂载）、`workspaceSidePane.ts`、`AnimatedSidePanePanel.tsx`、`SidePaneTabTrigger.tsx`、`useAppPanels.ts`、`core/src/index.ts`（TeamHub 装配导出）、β 接缝 `product-projection.ts`（上游改 5404 行）与 `v4-gateway.ts`、shared v4 `delta/sessions-index/snapshot.ts` 的 team additive 字段。按 §11 的 α/β 重放方式以 theirs 为底加回；`agentsTeamEnabled` 五面全保（台账 28）。`desktopRuntimeEnv.ts` 的 `DRORA_AGENTS_TEAM_ENV` 注入一并保住。两份测试矩阵文档含 Persona/Team/voice 段，按台账 30 做 union。（依据：specs/agents-team.md:124–161、604–646；specs/upstream-v3.17.1-migration.md:202；specs/upstream-v3.18.0-migration.md:292–294；specs/drora-divergence-ledger.md:253、266；specs/agents-team.md:604–646（§11 接缝清单与上游同步重放方式：α 组装根、β v4 snapshot/delta 组装、γ 命令注册表、B 档 additive、C 档 /team 命令面）；docs/upstream-sync/2026-10-31-v3.17.1/feature-preservation.md:27–28（PF02/PF03）。）
- 桌面宠物：重叠 13 文件；手工逐块。除 codex 列的 5 件外，宠物域还接在 `preload/index.ts`（onDesktopPetOpenTask 等三 API，本仓 +73 行，上游改 1038 行）、`desktopPlatform.ts`、`shared/platform.ts`、`client/src/globals.d.ts`、`shared/{channels,protocol}.ts`（DesktopPet 契约）与 `validationAppSettings.ts`；`desktop/package.json` 的 `test:pet-parity` 等脚本随上游脚本演进并集保留。以 theirs 为底重放宠物域成员；独立宠物窗口生命周期、即时设置/语言刷新、标准宠物包与九条动画轨不变（specs/desktop-pet.md:3–14）。（依据：specs/desktop-pet.md:3–14；specs/drora-divergence-ledger.md:244、268；packages/desktop/src/main/index.ts:793–801、1246–1256、2614–2615；packages/ui/src/Root.tsx:976–978。）
- 知识引文与已抽离的本体 Vault：重叠 20 文件；手工逐块，另四处保持缺席。`packages/services/src/{knowledge,obsidian-vault}/`、`ui/src/v4/VaultView.tsx`、`ui/src/v4/vault/` 在 main 无文件（P7 已抽离，`git ls-tree -r --name-only main` 实测），上游同步不得把它们带回。仍在本体的 P7 保留面要保住：Composer/消息/轮尾的引文打开接线，`ConversationInputIntent.evidenceRefs` 兼容字段（`v4-bridge.ts`、`transcript-hydration.ts`、`product-projection.ts`），`mcp.port.ts` 的 `_meta` 键常量（specs/drora-rename.md:132–139），以及 `node.ts`、`services/index.ts`、`shared/index.ts` 的相关导出。台账 5 的旧侧栏三点已被 P7 抽离裁定取代。（依据：specs/drora-divergence-ledger.md:51–59；specs/obsidian-vault-phase2-true-extraction.md:24–48、479–509、654–655；specs/upstream-v3.18.0-migration.md:292；packages/ui/src/lib/conversationSelectionReference.ts:87–125。）
- Obsidian 独立插件：重叠 24 文件；手工逐块。插件包自身 0 命中；Obsidian 抽离后平台扩展落在共享件：`bootstrap/src/plugins.ts`（uninstallKeepData 回落，本仓 +74 行）、`adapters/src/plugins/mcp.ts`（g3 deferred 归一，+41）、`contracts/src/plugins/index.ts`（+57）、`adapters/src/config/schema.ts`（hostComponents 键放行）、services `pluginManagement{,Service}.ts`、`official-plugin-definitions.ts`（knowledge/obsidian 定义，本仓 +210 行，上游改 474 行）、`drora-protocol/plugins.ts`（hostComponents 开关与 uiSurfaces 投影）、`droraAgentPluginParams.ts`、插件设置页 `PluginsSection.tsx`/`PluginStorePage.tsx`（keepData 传参）。重放 Obsidian 注册与这些扩展，保住插件数据归属与 `obsidian-only` 验收入口；四件测试按上游重写后逐例回填本仓用例。（依据：specs/obsidian-plugin.md:326–343；specs/obsidian-vault-phase2-true-extraction.md:479–527、654–655；specs/drora-divergence-ledger.md:245；specs/obsidian-vault-plugin-extraction.md:118–132（D1a 宿主能力独立开关 hostComponents）、376、574（D6-a uninstallKeepData）；specs/obsidian-vault-phase2-true-extraction.md:114、208（g1 app 级常驻服务）、162–169（g3 manifest 工具级 deferred）；specs/upstream-v3.18.0-migration.md:211（obsidian g1 常驻服务全套保 ours）。）
- 自建 Relay V2 与三端点切换：重叠 8 文件；手工逐块。两个独立包为 0 命中；命中 `main/index.ts`、`validationAppSettings.ts`、`web/src/main.tsx`，外加 `desktopWindowLifecycle.ts`（远控启动恢复挂点，本仓 +9）与 `client/globals.d.ts`。保住官方/自建切换、`webRemoteControlRelayOrigin`、三 URL 优先级与手机页同源 `/api/v1/remote/ws2`。`web-remote-control-auth-gate.test.ts` 是上游删除/本仓改过（本仓含「自研 LAN/配对栈删除守卫」14 行，台账 29），上游把该用例从 manual-review/pending 转正到 `remote-control/authentication/web-remote-control-auth-gate.test.ts`（R094）；跟随上游的转正路径，把守卫断言块重放到新路径，不保留旧路径。（依据：specs/upstream-v3.17.1-migration.md:191、204；specs/relay-v2-server.md:481 起；specs/drora-divergence-ledger.md:87–92、110–112、244；packages/ui/src/web-remote-control/WebRemoteControlDialog.tsx:652。）
- 官方分享、手机页快照与 RPC 别名：重叠 3 文件；手工逐块。命中 `channels.ts`、Host 入口与 attachment policy。以官方协议为底，接回 `web-remote-replayable` 的 `officialChannelAliases` 转发，使官方手机页继续以 `zcode-*` 调用。保住官方分享下载锚点和逐字快照。（依据：specs/drora-divergence-ledger.md:101–112、169；packages/desktop/src/host/windowHostAttachmentRpcPolicy.ts:143、175–180；specs/upstream-v3.16.1-migration.md:132。）
- 模型能力档案、设置和运行时桥：重叠 27 文件；手工逐块。服务和设置页两个独立档案目录均为 0，重叠在列出的共享链路。吸收官方工具执行和设置结构，回接能力第三分组、`capability:` 详情分派和 testid、`capabilityPurpose` 深链，以及 Host 凭据解析与 CLI 端口。档案继续引用官方供应商卡中的凭据。（依据：specs/drora-divergence-ledger.md:114–118；specs/upstream-v3.17.2-migration.md:39–44；specs/upstream-v3.18.0-migration.md:65；specs/model-capabilities.md:350–381；packages/ui/src/settings/ModelProviderSection.tsx:309–322。）
- 双显式清单、隔离组与 E2E 配置：重叠 2 文件；手工逐块。命中 engineering 清单和 wdio 配置。跟进官方工程清单及 E2E 演进，保住 Drora 独立回归、显式补录、隔离分组和 Team 配置。push affected 按当前 AGENTS.md 只选 engineering，App 业务单测维持退役。（依据：AGENTS.md:27–31；specs/upstream-v3.17.1-migration.md:197–201；specs/upstream-v3.17.2-migration.md:91–100；specs/drora-divergence-ledger.md:127–131、266–269；vitest.config.ts:8、72–95。）
- 首次推送比较基线：重叠 0 文件；keep-ours（本次无重叠）。当前代码在 `origin/staging` 无法解析时回退 `origin/HEAD`，再取 merge-base。台账 8 的旧脚本已退役，台账 10 的 `drora/main` 与当前源码有出入。本次这组路径无上游触达。（依据：specs/drora-divergence-ledger.md:78–99；scripts/engineering-tests/scope.mjs:33–43；`git log -5 -- scripts/engineering-tests/scope.mjs` 显示最新改动为 `bf872a6c0`。）
- GitHub 更新源、签名与启动强更裁决：重叠 3 文件；手工逐块。逐块合并 `autoUpdater.ts`、主进程和打包配置。保住打包期 GitHub feed、签名与安装恢复、`autoInstallOnAppQuit=false` 及 feed 无登录 Bearer 的裁定，吸收通用更新器修复。上游树仍有四个已删除路径，本次对这四处的提交间 diff 为空，继续保持启动强更与 manifest feed 分支缺席；已有配置读取接口按第 43 行例外处理。（依据：specs/update-feed-github.md:9–30、49–74、120–151；specs/force-update-gate-removal.md:5–25、43；specs/upstream-v3.18.0-migration.md:14、93、100；specs/drora-divergence-ledger.md:242–243、632；packages/desktop/electron-builder.config.js:1272–1274。）
- CLI 清单版本线：重叠 1 文件；keep-ours（仅 version 字段）。功能性脚本和依赖按上游吸收。版本字段属于发行裁定，旧文档写死的 `0.0.1` 已与提交态不符；版本字段的最终取值列入待核实项。（依据：specs/drora-divergence-ledger.md:23–28、634；`main:apps/drora-cli/package.json:3` 为 `0.17.1`；`a4b444514:apps/zcode-cli/package.json:3` 为 `0.18.0`；`git diff 7d7ee097f 3f8f2e63b -- apps/drora-cli/package.json` 显示 `0.0.1 → 0.17.1`。）
- 任务模式投影：重叠 2 文件；keep-ours。`git show a4b444514:packages/services/src/zcode-agent/zcodeTaskServiceAdapter.ts` 第 3400–3401 行仍是 `case 'auto': return 'auto'`，main 的 `droraTaskServiceAdapter.ts:3380–3386` 把 auto 与相邻模式折叠到 `build`。按台账 2 保住任务 wire 投影行为（含 `drora-task-types-core.ts` 的 `DroraCanonicalTaskMode` 归一注释），其余映射演进随官方。（依据：specs/drora-divergence-ledger.md:30–35；`main:packages/services/src/drora-agent/droraTaskServiceAdapter.ts:3380–3386`；`a4b444514:packages/services/src/zcode-agent/zcodeTaskServiceAdapter.ts:3400–3406`。）
- 改名与外部 wire 豁免：重叠 15 文件；手工逐块。所列触点里命中：打包配置（双 scheme 注册）、根 README/README.en/DESIGN/UI_PLUGIN 的 Drora 品牌与自研叙述（README 有 CavinHuang/Drora 徽章与链接，DESIGN 有 Drora 自写的 Mobile Remote Shell 节）、`tsup.config.ts` 与 `tsupChunkIsolation.test.ts` 的官方 CDN 对象目录保留逻辑（`zcode/electron/releases`，specs/drora-rename.md:162）、`marketplace.ts` 的官方市场改名桥接（specs/drora-rename.md:20–27）。上游路径依转换器映射；`.zcode-plugin*` 与 CUA 豁免路径保留。外部 CDN 对象、OAuth 回调、appId、官方 wire header、`x-zcode-*`、`X-ZCode-Mobile-Connection-Id`、`x-zcode-bot-secret` 继续按生产消费契约保真。`auth-login.md` 属待甄别项（台账 :122），合并时核实 `clientType`/`zcode-api-key`。site 插件脚本被上游改名搬到 `skills/site-deploy/scripts/drora-site.mjs`（R097，本仓旧文件与 base 一致可随迁），待甄别 D 的裸读 env 键行位需在新路径复核。（依据：specs/drora-rename.md:6–27、70–108、110–120、141–167；specs/drora-divergence-ledger.md:61–68；scripts/upstream/transform-upstream-tree.mjs:20–92、127–147。）
- Drora 首页品牌水印：重叠 0 文件；keep-ours（本次无重叠）。继续保有双主题 D 形渐隐轮廓，`drora-mark.svg` 维持应用标识角色。若按整树导入 UI，沿品牌裁定保持 live `Z.svg` 缺席。（依据：specs/drora-rename.md:169–177；`git ls-tree -r --name-only a4b444514` 仍有 `packages/ui/src/assets/Z.svg`；本次映射差异在列出路径上为空。）
- 已撤回的皮肤中心：重叠 4 文件；keep-ours（已撤回能力不复活，共享件手工逐块）。命中四个共享外观装配触点。保持浅色、深色、跟随系统三选项及原有主题所有者，旧皮肤元数据继续作为惰性本地数据。（依据：specs/skin-center-removal.md:3–16；specs/upstream-v3.17.1-migration.md:156、206。）
- 设计资源逐字种子：重叠 0 文件；keep-ours（逐字种子；本次无重叠）。仍按上游 blob 逐字使用设计资源及相邻出处文件，CLI 路径正常改名。展开本次上游路径映射后该前缀为 0。（依据：specs/drora-rename.md:62–68；specs/upstream-v3.18.0-migration.md:90；scripts/upstream/transform-upstream-tree.mjs:94–105。）
- Visualize 资源与运行时校验钉：重叠 1 文件；手工逐块。唯一命中 `.gitattributes`。保住资产及 tweak 源文件的换行规则，使运行时 manifest 的哈希继续对应实际随包字节。（依据：specs/upstream-v3.17.1-migration.md:170–174。）
- 第三方出处与发行清单：重叠 2 文件；手工逐块（生成物重跑）。命中 `third-party/inventory.json` 和 `THIRD-PARTY-NOTICES.md`。按 Drora 实际依赖图和复制资产清单生成发行材料，原始许可、出处和哈希锚点按来源保留。CLI 独立依赖图的补扫仍是台账登记的未决项。（依据：specs/drora-rename.md:59；specs/upstream-v3.18.0-migration.md:17；specs/drora-divergence-ledger.md:281、655–658。）
- 双工作区、锁文件、补丁与 SEA 入口：重叠 4 文件；手工逐块。命中根清单、根 pnpm 锁和 `package-lock.json`。保住 CLI 分区、跨区 `link:` 和 `--dir` 入口、已回收的两件根级补丁和 CLI 安装用副本、根 SEA 七个闭包选器及 CLI 后段。锁文件服从最终依赖图。另命中 `build-sea.test.mjs`，其根图用例是台账 36 按拆分拓扑改写后的回归锚，一并保住。（依据：specs/drora-rename.md:61；specs/drora-divergence-ledger.md:279、286、409–450、626、629、656；`git show -s --format=%B 3f8f2e63b` 记录独立工作区和跨区 link 裁定。）
- 四个 Office 内容插件的种子分发：重叠 102 文件；可直接取上游（插件内容）；安装面排除 keep-ours。102 个上游触达路径中 65 个已在 main。吸收各插件的源码、资源和 producer 增量，维持四个包从 workspace 安装面排除，根 lock 不补 importer。安装与种子分发各沿现有入口。（依据：specs/drora-divergence-ledger.md:37–42；pnpm-workspace.yaml:5–16；apps/drora-cli/pnpm-workspace.yaml:1–13。）
- 架构治理与上游快照：重叠 3 文件；手工逐块。命中 policy、快照和 lint。保留 `owner:drora` 边界及精细豁免，随上游模块表演进按 ID 去重，按目标变换树生成快照。快照路径已由 `git ls-tree -r --name-only main` 确认为 `scripts/architecture/upstream-snapshot.json`。（依据：AGENTS.md:53–63；specs/upstream-v3.17.1-migration.md:188、207；specs/drora-divergence-ledger.md:264、276–278；specs/upstream-v3.18.0-migration.md:319。）
- 还原文档的格式豁免与自研段落：重叠 160 文件；手工逐块（官方文档吸收上游文本并保持格式豁免，自研段落逐段保留）。三类合计命中：`.oxfmtrc.json` 的 149 条 docs/ 规则（148 正向+1 反选）命中 156 件；台账 38 B 类 12 件命中 4 件（`conversation-session-case-catalog.md`、`conversation-session-e2e-coverage-matrix.md`、`bots.md`、`process-resource-telemetry.md`，含 Persona/Team/voice 段与「自定义指令」裁定）；A 类 53 件命中 3 件（`conversation-share-v1.md`、`desktop-ci-cd.md`、`deep-link-project-trust-boundary.md`，冻结 zcode 字面量按代码生产消费仲裁）。任何全仓 `pnpm fmt` 前先核豁免（台账 7/38）。（依据：.oxfmtrc.json:6–14、48–89；specs/drora-divergence-ledger.md:70–76、598–608、627；specs/upstream-v3.18.0-migration.md:316（docs 逐件裁定）。）
- 写入分级及已回归官方的 Plan 行为：重叠 10 文件；手工逐块。除 permission broker/service 与 `create-app.ts` 外，`core/src/mcp/index.ts`（只有宿主验证过的官方 CUA 描述符才凭只读提示进 low 档，本仓 +16 行）与四件测试也在增量里。按 11-14 裁定保住已采用的官方 Plan MCP 与 Bash 整工具规则语义；仍有效的保留面（洞 2 三层、allowedTools 命中 P0 不豁免、js/MCP P0 逐次确认、OfficialCua 豁免，台账 33）随上游测试重写逐例回填。`subagent/runner.ts`、`subagent-background.test.ts` 本仓已回退为上游顺序、只余裁定注释，可直接取上游。（依据：specs/agent-write-safety.md:3–38；specs/drora-divergence-ledger.md:352–408、643；specs/upstream-v3.18.0-migration.md:340。）
- Windows 平台修复与 E2E 焦点：重叠 33 文件；手工逐块，其中一件跟随上游删除。`credential-security-linux-fallback.test.ts` 是上游删除、本仓改过（台账 39 的 `expectedSecretFileMode` 守卫）——codex 把它写成「命中后复核」不成立；上游 v4.0.0 已无此文件，跟随删除，台账 39 该项随之失效（上游现存 `credential-security-desktop-fallback*.test.ts`，未核其是否带同样的 win32 不可观测断言）。其余命中：`shell-init-snapshot.ts`、`design-plugin.test.ts`，以及台账 32/35/36/39 登记的一批测试与产品件（`exec.test.ts`、`plugins.test.ts`、`session-persistence.test.ts`、`prepare-agent-node-bundle.mjs`、`electron-builder.config.js` 等），以及带「Windows 路径形态」载因注释的归一修复（`fs/index.ts`、`read-pdf.ts`、`context.ts`、`runtime-memory.test.ts` 等，同属台账 40 #6 的修复型分歧族）。逐处复核函数快照开销、Win32 可观测文件权限、cygpath 捕获与采集期 PATH 探针；官方给出等价修复时按台账 40 #6 以 theirs 为准。（依据：specs/drora-divergence-ledger.md:221–223、456–465、504–515、614–615、631、661；specs/drora-divergence-ledger.md:322–330（台账 32 ⑩ win32 路径形态归一清单）、456–466（台账 35 cygpath 捕获）、495–515（台账 36）、610–615（台账 39）。）
- 桌面生产构建的 scheduler 清理：重叠 2 文件；手工逐块。两件均命中。保住构建前清理 `out/scheduler` 以及对应断言，避免旧构建的 chunk 和 sourcemap 进入发行包。（依据：specs/drora-divergence-ledger.md:660。）
- 会话数据库 schema 生成形态：重叠 1 文件；手工逐块。吸收官方 schema 对象级变更并保住现有数据库身份与迁移语义。台账登记的 `drora_database_identity` 建表位置差属于生成顺序。（依据：specs/drora-divergence-ledger.md:672；specs/upstream-v3.18.0-migration.md:254、260。）
- 本地文案和五语言键：重叠 5 文件；手工逐块。五份全命中。en/zh 按「theirs 全量底 + teamMessages spread 回接 + Drora-only 追加块 + 2 处改值键」的可重放形态重建（台账 28，块头注释载管理规则），保住 Team、voice、modelCapability、desktopPet 等仍有消费方的键与「自定义指令」两处值。ja/ko/ru：上游三语仍带 D9 死键 38 键/语言，本仓不搬（台账 28/42 ②），三语文件重落后复扫。按当前消费方核对 toolGrouping 键族，重跑 `packages/ui/scripts/check-i18n-key-parity.mts`。（依据：specs/drora-divergence-ledger.md:253–255、605、647–654；specs/upstream-v3.18.0-migration.md:92、359。）
- 服务器 CLI 的改名与打包接缝：重叠 12 文件；手工逐块。旧保护清单包含这个目录，本次上游 `packages/zcode-server-cli/` 折算后命中 12 个已跟踪路径。按文件吸收官方 CLI、运行时与打包增量，保住 Drora 命名及发行装配。（依据：specs/drora-rename.md:110–118；specs/upstream-v3.16.1-migration.md:115；specs/upstream-v3.18.0-migration.md:55。）
- Start Plan 阿里云 Captcha 校验链：重叠 10 文件；手工逐块。这是按官方 3.14.x 桌面端反汇编还原的 Start Plan 模型请求人机验证链，上游开源树（base 与 v4.0.0）的 shared/desktop/ui 源码里没有 captcha 面，所以整条链都落在本仓改过的共享文件里。命中 10 件，全是 THREE-WAY：`channels.ts`（Captcha 通道）、`validation.ts`（消息对）、`clientConfig.ts`（configs.captcha 解析）、`drora-protocol/index.ts`、`node.ts`（StartPlanCaptchaResolver）、`droraAgentService.ts`（上游本次改 8083 行）、`host/index.ts`（改 4303 行）、`desktopHostProcess.ts`、`main/index.ts`、`services/index.ts`。以 theirs 为底逐块重放，保持与官方 3007 语义的分层处置不变。证据：`git grep -l -i captcha main -- packages apps` 命中 14 件，其中 9 件在增量内；`shared/drora-protocol/index.ts` 经 requestProviderRuntimeHeaders 链路命中。（依据：specs/start-plan-captcha-verification.md:17–51（官方 3.14.x 桌面端取证与 Drora 方案）、75（验收场景）、82、111（补层）；specs/upstream-v3.18.0-migration.md:182（channels.ts 重放 Captcha×3、validation.ts 重放 captcha 消息对）。分歧台账无对应条目。）
- JWT 失效广播门控与会话恢复（ui-auth-1）：重叠 1 文件；keep-ours（本仓块保留，上游改动不触及同一语义）。`useRootOAuthEffects.ts` 本仓比 base 多 69 行（三态门控：已登录走过期弹窗、已登出且恢复已落定则忽略、恢复未落定则等待），上游 v4.0.0 只改 4 行，三方合并即可保住；若上游后续在同区域给出等价修复再按官方回退。`oauthCachedSessionRestore.ts`、`oauth.ts` 不在本次增量内。（依据：specs/jwt-session-restore-gating.md:1–30（补记依据与三态门控决策）。分歧台账无对应条目。）
- CLI 入口的自研分支（plugin-hook 子进程与 SEA TUI node 别名）：重叠 3 文件；手工逐块。`main.ts` 与 `run.ts` 在解析参数前识别 plugin-hook 调用并走轻量子进程入口（`isPluginHookInvocation`/`runPluginHookCommand`），上游没有这条分支；`run.ts` 上游本次改 697 行、`main.ts` 改 37 行。以 theirs 为底把这段前置分支原样加回，位置必须在 parseArgs 之前（SEA 下 hook 子进程是本二进制自 re-exec）。`tui-command.ts`（上游改 31 行）里的 `spawnTuiInNodeAliasProcess` 前置分支同属本仓加法（SEA 下 TUI 以 node 别名进程启动，`tui-runtime-loader.ts` 为本仓自有文件），一并加回。（依据：docs/upstream-sync/2026-10-31-v3.17.1/preservation-owners.tsv LP02926（plugin-hook-command.ts）、LP02775（official-plugin-hook-runtime.test.mjs）；specs/upstream-v3.15.1-migration.md:135（Official plugin hook runtime tests 专项）；specs/sea-tui-node-alias.md:1–12（SEA TUI 的 Windows 原生模块绑定修复）。分歧台账无对应条目。）
- 包清单里的本仓加法行（scripts/exports/devDeps）：重叠 7 文件；手工逐块。`ui/package.json:37` 的 `typecheck` 行（`tsc --noEmit`）、`adapters/package.json` 的 persona worker 子路径导出、`cli/package.json` 的 `@mbears/opentui-*` devDependencies 是本仓为段门补的加法行，上游文件里没有。上游改动逐项吸收，这些行保留；`ui/package.json` 上游只改 1 行。`plugin-api/package.json:42` 的 typecheck 行本次上游未触达。（依据：specs/drora-divergence-ledger.md:256（台账 28 ui typecheck 脚本）、224（台账 24 cli 包 @mbears devDeps）、211（台账 23 adapters persona worker 导出）、206（台账 22 plugin-api typecheck 脚本，本次未触达）。）
- 未单列的本仓测试侧小修与未归类改动：重叠 23 文件；手工逐块（逐件看文件内载因注释）。这些是 THREE-WAY 里未被上面各区点名、但 main 相对 T(fec975905) 确有本仓改动的文件。两件「上游携带 skip」按台账 24/32 处置：上游自修后移除 skip（v4.0.0 是否已修未核）。其余从抽样 3 件看是测试路径归一、夹具隔离、DEV 角标之类的小修（未逐件核实），逐件决定保留或随上游；`bigmodelCodingPlanSubscriptionProvider.ts` 按 force-update-gate-removal.md:43 以最新上游为权威。证据：out/upstream-v4/divergence-verify/threeway-rank.json 与 residual.mjs 输出。（依据：specs/drora-divergence-ledger.md:225、300–301（台账 24/32：provider-builtin-tool-rounds 与 session-store-permanent-deletion 为「上游携带 skip」）、631（台账 40 #6 修复型分歧族的处置规则）；specs/force-update-gate-removal.md:43（bigmodelCodingPlanSubscriptionProvider 的 getForceUpdateConfig 读取链以最新上游为权威）。其余文件分歧台账未逐件登记。）

## 六、历次登记的「下次同步注意」
- 取证口径：本地 main=e11a32ef4，与 a4b444514 的 merge-base=fec975905（`git merge-base main a4b444514`）。`git diff --name-status -M -z fec975905 a4b444514` 得 2209 条（A690/M1404/D15/R100），改名两端计入后 2309 个唯一触达路径；按 main:scripts/upstream/transform-upstream-tree.mjs:141–147 的 mapRelPath 折算后仍 2309、映射碰撞 0。各区 overlapCount 均按这 2309 条求交，同一文件可被多区重复计入。出处：本次实跑 out/upstream-v4/divergence-verify/compute.mjs、final.mjs。
- 工作区证据：`git --no-optional-locks status --porcelain=v1 -z` 176 条（untracked=all 展开 460 条），`git diff --name-only -z main...feat/cua-ax-native-behavior-alignment` 293 条，`node scripts/check-workspace-freshness.mjs --no-fetch` 输出「基线新鲜…ahead 20 / behind 0」。出处：本次实跑。
- 台账 1：合并 apps/drora-cli/package.json 时 version 字段一律保 ours，上游 version bump 不按「对齐上游」处理；台账原文写 0.0.1，main 实为 0.17.1（见 notVerified）。specs/drora-divergence-ledger.md:28。
- 台账 2：上游投影仍是 auto→auto 时不采纳、视为已知分歧；只有上游归一函数改为向 build 折叠时才重评。specs/drora-divergence-ledger.md:35。
- 台账 3：lock 重生成后四个内容插件 importer 缺席是预期终态，不得为对齐上游把排除清单里的插件重新纳入 install；seed 插件内部依赖变更走 seed/producer 流程。specs/drora-divergence-ledger.md:42。
- 台账 4：合并 .oxlintrc.json 时上游整目录 packages/zcode-cua ignore 不采纳，维持「子目录级 ignore + src 关 max-lines」。specs/drora-divergence-ledger.md:49。
- 台账 5：上游再动 project-sidebar 时三处加法（contract.ts 槽位、Navigation 条件按钮、WorkspaceShellLayout 接线）须保留或等价回植，保真标准是未接线时与上游 DOM 零差异；P7 已抽离本体入口，按新插件边界执行。specs/drora-divergence-ledger.md:59；specs/obsidian-vault-phase2-true-extraction.md:479–509。
- 台账 6：`const BIGMODEL_APP_ID = 'zcode'` 这类常量赋值形态仍会被兜底改名，会以冲突浮出；golden-check 与冲突解决须人工甄别按 ours 保 zcode。specs/drora-divergence-ledger.md:68。
- 台账 7：升级 oxfmt 后先在副本复测 markdown 强调/转义篡改，修复后再移除豁免；新增含 _ 或 * 字面量的文档先副本实测，不得直接对其跑 `pnpm fmt`。specs/drora-divergence-ledger.md:76。
- 台账 8/10：首推比较基线——台账 8 的旧 affected 链保留作历史；上游再动 engineering-tests/scope.mjs 的基线解析时保住本仓回退，不得改回 `origin/main`（zai-org）、不得引入对 origin/* 的静默依赖。台账文字写 `drora/main`，当前源码实际回退 `origin/HEAD`（见 notVerified）。specs/drora-divergence-ledger.md:80、85、99。
- 台账 9：上游若动 webRemoteControlManager、main/index.ts 的 getEndpointUrls 装配、droraEndpoint.ts、validationAppSettings.ts、WebRemoteControlDialog 区域，须甄别是否冲掉 `webRemoteControlRelayOrigin` 的接线点；官方若实现自有 relay 切换面，评估迁移后回退本条。specs/drora-divergence-ledger.md:92。
- 台账 11：上游重构通道注册/别名机制时保持官方托管页按 `zcode-*` 可达——`officialChannelAliases` 转发是纯 Drora 差异资产，后续同步必须保留（v3.17.2 合并曾丢过一次）；官方页改用新通道名族时以最新冻结快照更新；`marketing-touch` 是否放行仍待裁。specs/drora-divergence-ledger.md:105–106；packages/desktop/src/host/windowHostAttachmentRpcPolicy.ts:174–180。
- 台账 12：分享与远控的协议/页面演进按官方实现继续吸收，不得在该范围引入品牌化改造；官方下载锚点改动视为产品行为变更，须用户确认。specs/drora-divergence-ledger.md:112。
- 台账 13：上游重写 settings 导航后回植三件事——capabilities 第三分组、`capability:` 的 Detail 分派与 testid、`capabilityPurpose` 深链。specs/drora-divergence-ledger.md:118。
- 待甄别三条：①同步 bigmodel OAuth 面前先核实 `clientType`、`zcode-api-key` 是否服务端注册值（:122；对应文档 apps/drora-cli/docs/design/v2/auth-login.md 在本次增量内）；②relay 校验工具再同步时核对 `.zcode/toolchain-env.sh` 与本仓 scripts/mise-toolchain-env.mjs（:124）；③drora-site-plugin 脚本裸读 `DRORA_OFFICIAL_ENDPOINT/_TOKEN` 是接受的偏差（:125），上游 v4.0.0 把该脚本改名搬到 skills/site-deploy/scripts/，需在新路径复核。specs/drora-divergence-ledger.md:122–125。
- 台账 14：上游测试面变更不再逐文件对账，只核 engineering 清单与 desktop E2E；Drora 清单以 1881 用例为回归底线。specs/drora-divergence-ledger.md:131。
- 台账 15/16：上游 zcode-cua 再演进时 Helper 身份五常量与包名以本仓为权威，新增 re-export/常量可并入但值域按本仓命名；license 或版本策略再变时跟随官方并补记，版本一致性脚本基线随批更新。specs/drora-divergence-ledger.md:138、144。
- 台账 17：上游切段再演进时桥接键以切段消费面实际键名为准同步，新增桥接键先进 services 常量区再引用；`ZCODE_HOME` 透传不得加进清洗表。specs/drora-divergence-ledger.md:159–162。
- 台账 18：合并引擎的 git merge-file 存在 LF×CRLF 假冲突（clean-merge 与 conflict 两分支都中过），每段 apply 后必须复扫 `<<<<<<< ours` 残留。specs/drora-divergence-ledger.md:171。
- 台账 20：段门跑批前先核 `node --version` 与 mise.toml 一致（本机 node v24.14.0 已核）。specs/drora-divergence-ledger.md:181。
- 台账 21：packages/desktop/tsconfig.main.json 的 include 并集（自研 src/drora-extensions 加上游新面）须为底稿，drora-extensions 不得丢。specs/drora-divergence-ledger.md:198。
- 台账 22：packages/plugin-api/package.json 的 `typecheck` 脚本行是本仓对上游文件的最小加法，重放时保留（本次上游未触达该文件）。specs/drora-divergence-ledger.md:206。
- 台账 23：CLI 冲突的组合裁定总纲——model-capabilities 接线、persona 块、agents-team 接缝、obsidian g1 常驻服务、drora-marketplace-compat 别名入口、file-config 别名等标记块保 ours；Hook Trust、registerSessionRuntime 等上游演进全取；create-app.ts 装配缝合是关键单文件。specs/drora-divergence-ledger.md:211–214。
- 台账 24：上游携带、本仓字节一致的两项 skip（session-store-permanent-deletion 六用例、provider-builtin-tool-rounds 的 mcp 变体），上游下版修复后移除 skip。specs/drora-divergence-ledger.md:225、300–301。
- 台账 27：preload 并集保宠物域三 API；desktopPlatform.ts 并集（宠物 2 成员加扩展通知 2 成员）；renderer/main.tsx 保 modelCapabilitiesService；mcp-apps-host-e2e 补 obsidian-only 组并保留 `DRORA_E2E_NO_SANDBOX`；prepare 双脚本里 `prepare:windows-cua-helper` 不回加、superpowers 下线注释保 ours 删除态。specs/drora-divergence-ledger.md:244–246。
- 台账 28：`agentsTeamEnabled` 开关五面全保；上游 i18n 删除集按实测 41 键执行；ja/ko/ru 上游自带 D9 死键 38 键/语言，三语文件重落需复扫、本仓不搬；en/zh 键全集按可重放形态重建；packages/ui/package.json 的 typecheck 脚本行保留。specs/drora-divergence-ledger.md:253–256。
- 台账 29：wdio.conf.ts 三方合并自动保留 Drora 双块（applyAgentsTeamEnvForWorker、appId 豁免注释），重放时保住；DEL-KEEP 的真语义件（web-remote-control-auth-gate 守卫、remote-login-v2 的 appId 断言、feedback-upload-privacy）上游路径再变时须重放；本仓独有 86 件测试 keepOurs 原位，不随上游目录重组迁移；generate-drora-test-files.mjs 的 explicit 15 件补录不能被重跑洗掉（该脚本工作区有未提交改动）。specs/drora-divergence-ledger.md:266–269。
- 台账 30：docs 与根配置逐件裁定沿用——.gitattributes 取 ours 全量规则加 theirs 三条；conversation-session-case-catalog 与 feature-graph 做 union；builtin-plugin-icons 的 computer-use 行保 `assets/drora-cua/`；settings-personalization 保「自定义指令」；web/main.tsx 的 core-js 块置顶并保 `resolveHostedRemoteRelayUrl` import；react-hooks-lint 测试的 code 前缀按本仓 oxlint 适配；architecture-policy 重放按 id 去重、快照 regenerate 不手工解；pnpm-workspace 保拆分，`provider:regression` 保 `--dir apps/drora-cli` 形态。specs/drora-divergence-ledger.md:275–279。
- 台账 32：`DRORA_KNOWN_TOOL_NAMES`（packages/shared/src/tool-identity.ts）在上游新增工具时补齐；mcp-tool-bridge 等测试的 socket/token 键必须用还原区冻结的 `ZCODE_CUA_PERMISSION_BROKER_SOCKET` 导出常量，不用 DRORA_ 字面量。specs/drora-divergence-ledger.md:317–320。
- 台账 33：11-14 裁定后仍有效的保留面——洞 2 三层、allowedTools 命中 P0 不豁免、js/MCP P0 逐次确认、OfficialCua 豁免。specs/drora-divergence-ledger.md:379–381。
- 台账 36：CUA host 五用例（cli.unit.test.ts、plugin-host-entry.test.mjs）已改用 `@drora/shared` 导出常量播种/探测，取上游测试时不得退回字面量。specs/drora-divergence-ledger.md:495–503。
- 台账 37：三个 d.ts（runtime、index、broker-server、request-access-contract）对齐官方 0.6.5 桩，`actionTitle` 是切段真字段须保留。specs/drora-divergence-ledger.md:568–587。
- 台账 38：974 件 vendored 文档已从 theirs 逐字节恢复并登记 .oxfmtrc.json 豁免；65 件内容差（A 类 53 冻结字面量待逐件仲裁、B 类 12 自研内容保 ours）不动；任何全仓 `pnpm fmt` 前先核豁免。specs/drora-divergence-ledger.md:598–608。
- 台账 40 汇总表七项：#1 根级 patches 两件与 `allowUnusedPatches: true` 常在；#2 同台账 38；#3 persona fork 沿 live 父链放行，上游重构 fork 注册链时重估；#4 `build:sea:prepare` 保七个根侧闭包选器与 `--dir apps/drora-cli build` 尾段；#5 R3 类型面维持，上游 zcode-cua 的 availability.test.ts、vitest.config.ts、tsconfig.json 三件不采纳；#6 win32 修复族上游自修时以 theirs 为准复核；#7 forceUpdate 四件与 docs 改名件的缺席是预期终态。specs/drora-divergence-ledger.md:626–632。
- 台账 41/42：core/tests/mcp-runtime.test.ts 已与 theirs 仅余中文注释；三语 D9 死键不搬；根侧生成物按本仓生产图保持（third-party/npm-overrides.json、embedded-components.json 不合入 CLI 域条目，本次上游未触达）；scheduler 清理行与 pointer-input.ts 的 show/focus 是自研适配，不跟上游。specs/drora-divergence-ledger.md:645、651–661。
- 台账 43：zcode-cua-plugin 的 5 件 producer 脚本保持官方 verbatim、休眠不接 CI，价值是下次官方同步的字面量对照；schema.baseline.sql 的 identity 建表位置差是生成顺序。specs/drora-divergence-ledger.md:668–672。
- 台账 44：官方 voice-input 的事件形状、方法签名、采集契约或权限返回值变更时更新桥接句柄（不改官方文件）；官方按钮加新渲染条件时同步 `resolveOfficialVoiceButtonVisible` 输入侧；默认 `voiceComposerEntryHidden=true` 不变。specs/drora-divergence-ledger.md:687。
- stdio 14 工具面退役（用户终裁 2026-11-18）：packages/zcode-cua 保持唯一导出面与 restored-smoke 的导出缺失断言，上游同步不得把该面带回（本次上游未触达 src/mcp/）。specs/drora-divergence-ledger.md:689–694。
- 迁移规格：上游原提交须保持为祖先——收口用保留产品树的双 parent 记录并断言 tree 不变，禁止 squash/rebase 丢祖先。specs/upstream-v3.16.1-migration.md:38、152；specs/upstream-v3.17.1-migration.md:263–269。
- 迁移规格：官方实现优先，但本仓主动删除、上游修改/重建的文件默认保持删除并查既有决策（force-update、skin）；禁止全局 `-X theirs` 与整目录覆盖。specs/upstream-v3.17.1-migration.md:154–160；specs/upstream-v3.18.0-migration.md:14、93、100。
- 迁移规格：R3 保卫——node-repl-host 的 server.ts 与 import 面禁整文件 take-theirs，zone take-theirs 曾把 Helper 身份常量覆盖回 ZCode 名。specs/upstream-v3.18.0-migration.md:77、99、149、167、253。
- 迁移规格：生成物四件（THIRD-PARTY-NOTICES.md、third-party/inventory.json、architecture 快照、pnpm-lock）重跑生成，不手工 diff。specs/upstream-v3.18.0-migration.md:17。
- 迁移规格：v3.16.1「移除自研 Relay 复刻」段已被 v3.17.1 裁定取代，packages/relay-v2-server 不是待清理模块。specs/upstream-v3.17.1-migration.md:191；specs/upstream-v3.16.1-migration.md:3–25。
- 工作区未提交、不在 main（仅供参考）：台账 61 记引擎 0.6.5→0.6.6 五点原子晋升已做（引擎、wrapper、definitions 均 0.6.6），与上游 v4.0.0 的 0.6.6 同向但内容未比对；台账 60 终结条记「用户 2026-11-26 裁定先合并上游开源 v4.0.0」。specs/drora-divergence-ledger.md 工作区版:931–937、1282。
- 工作区未提交、不在 main：CUA 对齐批的同步注意——上游 zcode-cua 再演进时先跑 check-bundle-key-parity.mjs 并复核切段行号锚；同步流程为「切段 diff→包根还原稿跟进」；包形态对照不得把 src/test/upstream 三目录、mcp/ 四件、frame-contract 单文件、drora-helper-locations.js、express/zod 依赖声明报为多余面；.zcode-plugin-seed.json 不补进源码包；node-repl-host 文案的品牌词一处保 Drora。specs/drora-divergence-ledger.md 工作区版:715、731、739、748、773、792、830。

## 七、未提交改动与上游增量的撞车（26 个）
- apps/drora-cli/docs/design/v2/tool/00-tool-change-chain.md
- apps/drora-cli/packages/adapters/src/mcp/index.ts
- apps/drora-cli/packages/adapters/tests/mcp.test.ts
- apps/drora-cli/packages/bootstrap/src/app/built-in-node-repl.ts
- apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.ts
- apps/drora-cli/packages/bootstrap/tests/plugin-runtime-features.test.ts
- apps/drora-cli/packages/browser-use-plugin/test/headless-browser.e2e.test.ts
- apps/drora-cli/packages/contracts/src/interfaces/mcp.port.ts
- apps/drora-cli/packages/node-repl-host/src/result.ts
- apps/drora-cli/packages/node-repl-host/src/server.ts
- apps/drora-cli/packages/node-repl-host/test/mcp-server.test.ts
- apps/drora-cli/packages/zcode-cua-plugin/.zcode-plugin/plugin.json
- apps/drora-cli/packages/zcode-cua-plugin/docs/computer-use.md
- apps/drora-cli/packages/zcode-cua-plugin/package.json
- apps/drora-cli/packages/zcode-cua-plugin/scripts/computer-use-client.mjs
- apps/drora-cli/packages/zcode-cua-plugin/skills/computer-use/SKILL.md
- architecture-policy.yaml
- docs/mcp-stateless-node-repl.md
- packages/desktop/electron-builder.config.js
- packages/desktop/package.json
- packages/desktop/src/main/index.ts
- packages/desktop/test/e2e/conversation-session/background/conversation-session-background-bash-output.test.ts
- packages/desktop/tsconfig.main.json
- packages/ui/src/v4/SessionPane.tsx
- packages/ui/src/v4/composer/V4ComposerToolbar.tsx
- packages/zcode-cua/package.json

## 八、官方插件比对（脚本 diff + codex 归类 + 独立复核）
| 插件 | 我方 | 上游 v4.0.0 | 官方 App | 归类 | 复核 |
| --- | --- | --- | --- | --- | --- |
| android-emulator-plugin | 0.1.1 | 0.1.3 | 0.1.3 | 版本落后 | 不成立/未完成 |
| browser-use-plugin | 0.5.1 | 0.5.2 | 0.5.2 | 版本落后 | 成立 |
| bundled-skills | 未知（notVerified，报告为 `unknown`） | 未知（notVerified，报告为 `unknown`） | 未知（notVerified，随包目录未见版本清单） | 有意分歧 | — |
| design-plugin | 0.7.2 | 0.8.0 | 0.8.0 | 版本落后 | 成立 |
| documents-plugin | 0.2.2 | 0.2.10 | 0.2.10 | 版本落后 | 成立 |
| image-search-plugin | 0.1.1 | 0.1.1 | 0.1.1 | 一致 | — |
| ios-simulator-plugin | 0.1.0 | 0.1.0 | 0.1.0 | 真实漂移 | 成立 |
| node-repl-host | 0.7.0 | 0.7.1 | 0.7.1 | 版本落后 | 成立 |
| office-runtime | 0.2.0 | 0.2.0 | 未知（notVerified，`ls -1 /Applications/ZCode.app/Contents/Resources/glm/packages/` 未列出 `office-runtime`，报告为 `unknown`） | 一致 | — |
| pdf-plugin | 0.2.3 | 0.2.11 | 0.2.11 | 版本落后 | 成立 |
| plugin-creator-plugin | 0.1.1 | 0.1.1 | 0.1.1 | 一致 | — |
| presentations-plugin | 0.2.2 | 0.2.10 | 0.2.10 | 版本落后 | 成立 |
| restore-legacy-sessions-plugin | 0.1.0 | 0.1.0 | 0.1.0 | 一致 | — |
| skill-creator-plugin | 0.1.0 | 0.1.0 | 0.1.0 | 一致 | — |
| spreadsheets-plugin | 0.2.2 | 0.2.10 | 0.2.10 | 版本落后 | 成立 |
| superpowers-plugin | 5.1.0 | 5.1.0 | 未知（notVerified，`ls -1 /Applications/ZCode.app/Contents/Resources/glm/packages/` 未列出 `superpowers-plugin`，报告为 `unknown`） | 一致 | — |
| visualize-plugin | 0.1.2 | 0.1.2 | 0.1.2 | 有意分歧 | — |
| zcode-cua-plugin | 0.6.5 | 0.6.6 | 0.6.6 | 版本落后 | 成立 |
| guide-plugin | 0.3.0 | 0.3.0 | 0.3.0 | 一致 | — |
| site-plugin | 0.5.1 | 0.5.1 | 0.5.1 | 真实漂移 | 成立 |
| obsidian-plugin | 0.4.0 | none | 未知（notVerified，`ls -1 /Applications/ZCode.app/Contents/Resources/glm/packages/` 未列出 `obsidian-plugin`，报告为 `unknown`） | 有意分歧 | — |

### android-emulator-plugin（版本落后）
- 上游技能把 MCP 预检设为首步，并优先使用 MCP 操作设备。我方允许仅列设备时直接调用 MCP 列表工具，或使用工作区外已安装的 SDK adb，将预检留作诊断。安装指引也有对应差异。证据 out/upstream-v4/plugins/report.json:25、:68。
- notVerified — 远端实时新鲜度。首次预检误触发 `git fetch origin --prune`，沙箱拒绝打开 `.git/FETCH_HEAD`。随后使用 `--no-fetch` 核对本地引用，关键输出为 `ahead 20 / behind 0`。归类采用报告所列的 `main` 和 `a4b444514` 快照。

### browser-use-plugin（版本落后）
- 上游抽取 `connectBrowserTools` 并新增通过 MCP JS 和托管 CDP 注入浏览器存储状态的端到端用例。我方快照保留内联测试接线。证据 out/upstream-v4/plugins/report.json:139，上游 `test/headless-browser.e2e.test.ts:137`、`:199`。
- 上游将 `@zcode/shared` 声明为 `workspace:*`，我方使用指向仓内 shared 包的 `link:`。证据 out/upstream-v4/plugins/report.json:261。

### bundled-skills（有意分歧）
- 我方独有 `agents-team` 团队编排技能。台账 33 明确保留该自研能力，规格登记了随包技能文件。证据 out/upstream-v4/plugins/report.json:325、specs/drora-divergence-ledger.md:352、specs/agents-team.md:647。
- 我方独有 `create-pet` 桌面宠物创建、修复与升级技能及其配套资产。README 同步记录发现、暂存和完整性检查。依据规格 §1，证据 specs/desktop-pet-creation-skill.md:5、out/upstream-v4/plugins/report.json:327、:363。
- notVerified — 三方均未找到该技能包的版本字段。证据 out/upstream-v4/plugins/report.json:313，`ls -la /Applications/ZCode.app/Contents/Resources/glm/packages/bundled-skills` 显示该目录仅包含 `README.md` 和 `skills/`。

### design-plugin（版本落后）
- 上游按演示稿、应用、页面、图像和动效拆分设计指引，并重写创建、改版、交互和交付流程。我方独有旧 `references/output.md`。证据 out/upstream-v4/plugins/report.json:394、:662、:756、:803、:847。
- 上游新增 `audit.mjs`、`audit-page.js`、`probe.js`、审计用例及 64 个夹具，检查指引接入审计脚本。证据 out/upstream-v4/plugins/report.json:403、:709。
- 上游目录生成器为 deck、app、page 生成骨架区块，并按文件限制字节数，同步更新目录测试、设计插件测试和画布适配脚本。证据 out/upstream-v4/plugins/report.json:474、:521、:568、:873。

### documents-plugin（版本落后）
- 上游新增 LibreOffice 统一启动器、隔离配置及非托管环境指引。DOCX 技能和转换、渲染路线改用该入口，按受管安装、系统安装顺序探测。证据 out/upstream-v4/plugins/report.json:959、:1019、:1258、:1280、:1318。
- 上游 macOS、Linux 和 Windows 环境脚本优先选用预装 Python 入口，同步更新检查脚本以及目录、页脚和成品校验的调用。证据 out/upstream-v4/plugins/report.json:972、:1066、:1113、:1197、:1299、:1348、:1418。
- 我方独有 `agents/visual-judge.md`，插件清单仍注册 `agents` 目录。证据 out/upstream-v4/plugins/report.json:956、:1372。

### ios-simulator-plugin（真实漂移）
- 我方项目发现会调用 `xcodebuild -list -json`。上游静态读取 shared 和 user `.xcscheme`，并可在没有 Xcode 时完成发现。证据我方 `src/providers/project.ts:57`，上游 `src/providers/project.ts:45`、`:60` 和 `test/plugin.test.ts:23`、`:59`，差异索引 out/upstream-v4/plugins/report.json:1515。
- 上游只在构建入口且未显式给出 scheme 时，对选定工程或 workspace 动态列举 scheme。README、MCP 工具说明及用例同步区分项目探查和构建。证据上游 `src/providers/build.ts:33`、`:88`，out/upstream-v4/plugins/ios-simulator-plugin/diff.tsv:2。

### node-repl-host（版本落后）
- 上游新增按特殊 socket 值选择进程内 CUA broker 的运行路径及生命周期回归用例，覆盖首次执行才启动、并发共享启动和释放。我方快照没有该分支及用例。证据 out/upstream-v4/plugins/report.json:1682、:1734，上游 `src/server.ts:455` 和 `test/in-process-cua-runtime.test.ts:35`、`:58`。
- 上游按结构化结果保留最新 CUA 帧及其完整性元数据，并在最终内容排序后映射浏览器截图索引。证据 out/upstream-v4/plugins/report.json:1687、:1781，上游 `src/result.ts:73`、`:150`、`:233`。
- 上游 0.7.1 撤销无进展提示。我方保留 `src/no-progress-guard.ts`、调用接线及测试。证据 out/upstream-v4/plugins/report.json:1678、:1734、:1899。
- 我方快照对浏览器桥额外注册官方 SDK 符号、以共享常量写入元数据，并在构建时显式将 CUA 包重定向到 0.6.5 切段。上游直接解析 workspace 包。证据 out/upstream-v4/plugins/report.json:1828、:1863、:1886。台账 55 的双读记录针对较早基线，台账 58 另记了改用包根还原稿。证据 specs/drora-divergence-ledger.md:802、:822。

### pdf-plugin（版本落后）
- 上游新增 LibreOffice 统一启动器、隔离配置及非托管环境指引。环境检查、安装脚本和 PDF 技能优先选用预装 Python，并按统一入口探测 LibreOffice。证据 out/upstream-v4/plugins/report.json:1979、:2086、:2133、:2180、:2274。
- 上游 `pdf.py` 改用临时目录生产 Office 转 PDF 的本次结果，校验 PDF 文件头后替换目标，拒绝覆盖输入并返回实际使用的 LibreOffice 来源。证据 out/upstream-v4/plugins/report.json:1992，上游 `skills/pdf/scripts/pdf.py` 中的 `_convert_office_with_runtime` 和 `OutputOverwritesInput` 分支。
- 上游同步切换目录检查、封面、海报和类型排版脚本的 Python 调用指引。我方独有 `agents/visual-judge.md` 及清单注册。证据 out/upstream-v4/plugins/report.json:1976、:2502、:2517、:2530、:2543、:2565。

### presentations-plugin（版本落后）
- 上游增加预装 Python 选择、LibreOffice 预检、统一转换入口及隔离配置，并补齐环境安装文档。我方 PPTX 技能仍直接调用 `soffice`。证据 out/upstream-v4/plugins/report.json:2669、:2683。
- 上游视觉验收改为由当前代理查看渲染结果，删除子代理注册。我方仍保留 `agents/visual-judge.md` 及清单声明。证据 out/upstream-v4/plugins/report.json:2666、:2694、:2730。

### spreadsheets-plugin（版本落后）
- 上游 `xlsx.py` 通过统一 LibreOffice 启动器和随包隔离配置重算，返回实际来源、版本和系统回退原因。我方仍在默认用户配置中维护重算宏并直接调用 `soffice`。证据 out/upstream-v4/plugins/report.json:2813、:2826，上游 `skills/xlsx/xlsx.py` 中的 `run_libreoffice` 和 `libreoffice_source`。
- 上游技能、跨平台安装脚本和质检流程改为优先预装 Python，并加入运行时预检及非托管安装指引。证据 out/upstream-v4/plugins/report.json:2873、:2967、:3014、:3061、:3144。
- 我方独有 `agents/visual-judge.md`，插件清单仍注册 `agents` 目录。证据 out/upstream-v4/plugins/report.json:2810、:3188。

### visualize-plugin（有意分歧）
- 唯一差异是 `runtime-manifest.json` 中 `visualize.html` 和 `tweak.js` 的两处 SHA-256。我方按改名后的分发字节重算，上游与官方 App 均保留原始哈希。该修复登记于迁移规格 §5.3.1。证据 out/upstream-v4/plugins/visualize-plugin/diff.tsv:2、specs/upstream-v3.17.1-migration.md:170、:174，以及官方 App 内 `visualize-plugin/skills/visualize/assets/runtime-manifest.json:7`、`:10`。

### zcode-cua-plugin（版本落后）
- 上游客户端把结构化元数据投影为宿主内容中的 JSON 文本块，并将 `emit` 选项传入投影路径，技能和 SDK 文档同步更新。我方 `main` 快照仍用旧投影。证据 out/upstream-v4/plugins/report.json:3305，上游 `scripts/computer-use-client.mjs:449`、`:470`、`:910`，以及 specs/drora-divergence-ledger.md:928。
- 我方独有五个 producer 维护脚本及说明，包清单保留对应命令。脚本链保留依据为台账 43，`sync-cache.mjs` 的链路注释依据为台账 55。证据 out/upstream-v4/plugins/report.json:3294、specs/drora-divergence-ledger.md:668、:799。
- 版本采用指定的报告快照。`git show main:apps/drora-cli/packages/zcode-cua-plugin/package.json` 输出 `0.6.5`，当前工作树的清单已显示 `0.6.6`。证据 out/upstream-v4/plugins/report.json:3279、apps/drora-cli/packages/zcode-cua-plugin/package.json:4、apps/drora-cli/packages/zcode-cua-plugin/.zcode-plugin/plugin.json:3。

### site-plugin（真实漂移）
- 上游把三个命令脚本移入 `skills/site-deploy/scripts/`，同步调整技能入口、测试导入与 lint 路径。我方仍使用插件根 `scripts/`。证据 out/upstream-v4/plugins/site-plugin/diff.tsv:2、out/upstream-v4/plugins/report.json:3550。
- 上游 `createEndpointFetch` 新增 HTTP(S) 基地址分支及对应回归用例。我方快照仅走 Unix 域套接字或 Windows 命名管道。证据上游 `skills/site-deploy/scripts/zcode-site.mjs:61`，我方 `scripts/zcode-site.mjs:58`，out/upstream-v4/plugins/report.json:3468。
- 上游更新凭据缺失、拒绝及配额提示，改为引导重新登录或新建会话，以及通过 `zcode-site usage` 查配额。证据上游 `skills/site-deploy/scripts/errors.mjs:54`、`:106`，out/upstream-v4/plugins/report.json:3550。
- 我方 Windows 打包测试使用 GNU tar `--force-local` 并调整执行位断言。台账 43 ③登记的是该测试修复。证据 out/upstream-v4/plugins/report.json:3515、specs/drora-divergence-ledger.md:673。

### obsidian-plugin（有意分歧）
- 我方独有的 Obsidian Vault 与知识库插件，含会话 hooks、技能、知识 MCP、索引与检索和侧栏面板。报告记录我方独有 151 个文件，上游为 `none`。台账 33 明确保留 Obsidian 能力，插件及拆分规格记录了能力来源、宿主装配和知识栈迁入。证据 out/upstream-v4/plugins/report.json:3581、specs/drora-divergence-ledger.md:352、specs/obsidian-plugin.md:17、:32、specs/obsidian-vault-phase2-true-extraction.md:269。

## 九、合并引擎
- 阻塞：【apply 入口不安全，补丁没修】apply-segment.mjs（main 版与 codex 补丁版相同）：`--dry` 对显式 take-theirs/delete 决策仍写盘（:98-108，scratch 目录实测 `--dry` 后文件被覆盖、被删）；未知决策值按 skip 处理（:109-111）；报告有 error 仍退出 0（:225-245）。未打补丁时在 macOS 上更严重：报告写死 `C:/Users/A/AppData/Local/Temp/dryrun/apply-<段>.json` 且不建目录，实测 `--dry` 空清单也以 ENOENT 退出 1，非 dry 模式是写完工作树后才崩（:245）。
- 阻塞：【codex 命令里不成立的参数与门】`--ours-ref` 在补丁版 merge-dryrun.mjs 与 apply-segment.mjs 里都不存在（grep 0 处），被 getArg 静默忽略；门 `(.unresolved | length) == 0` 对不存在的字段恒真（实测 exit 0）；codex 的流程「填决策后再跑一次 preview」会触发上一条的 `--dry` 写盘。我的序列已把这些换成存在的外置门。
- 阻塞：【zsh 下两条 git show 必然失败】codex 原稿的 `git show "$OURS:scripts/…"` 与 `git show "$OURS:docs/…"` 在 zsh 里把 `:s` 当成变量修饰符：我原样整块执行时管道里变成了 `commit e11a32ef4…`，node 报 SyntaxError。必须写 `"${OURS}:路径"`。
- 阻塞：【补丁与辅助脚本都不在仓库里】仓库内 scripts/upstream/*.mjs 仍是 Windows 路径与已失效的 refs/upstream-trees/*（上游树里没有 scripts/upstream/，改它不会与上游冲突）；序列依赖 out/ 下未入库的 make-patched-copies.mjs、classify-inventory.mjs、golden-compare.mjs 与 rules/03-segment-rules.json（git clean -fdX 即丢）。v3.18.0 轮的原分类器就是这样丢在仓库外的（01-merge-inventory.md:10）。
- 阻塞：【改名规则缺口】codex 只报了 `cdn-zcode.z.ai/zcode/preinstalled-tools`（我实算确认被改成 `/drora/preinstalled-tools`，补丁已修）。漏报三条既有缺口，v4.0.0 仍会误改：`cdn.zcode-ai.com`/`studio.zcode-ai.com` 被改成 `drora-ai.com`；`/zcode/official-plugin/assets/zcode-guide/` 被改成 `drora-guide`（specs/drora-rename.md:163 明文要求原样保留）；`cdn-zcode.z.ai/zcode/config/zcode-builtin.json` 被改成 `/drora/config/drora-builtin.json`。另有 main 既有违例：`.env.example:14`、`packages/desktop/test/cdnPreloadScript.test.ts:43-45,118,147`、`packages/desktop/test/tsupChunkIsolation.test.ts:117` 把官方桶目录写成 `cdn-zcode.z.ai/drora/electron/releases`（specs/drora-rename.md:162 明文禁止）；这些会留在黄金残差里，必须归为「待修实现」而不是「有意分歧」。
- 阻塞：【文件 mode 不传递】transform-upstream-tree.mjs:267-269 与 apply-segment 的落盘都不携带 mode。v4.0.0 变更集不含上游 25 个可执行文件，本轮不会新增丢失；但 main 已有 2 件漂移需在本轮修：`apps/drora-cli/packages/design-plugin/hooks/design-rules` 与 `run-hook.cmd` 上游 100755、main 100644（v3.18.0 S3 新增件）。
- 阻塞：【CUA 还原区与 S9↔S4 依赖】上游 `packages/zcode-cua/package.json:2-5` 是 0.6.6 占位包、:41-44 新增 `./broker/in-process` 导出，`broker-in-process.js:3-5` 恒抛「Computer Use is not available」；main 是有真实实现的 0.6.5 包且无该子路径；官方 S4 的 `node-repl-host/src/server.ts:18-27` 已消费它。S9 不先落（且不补真实实现），S4 的 server.ts 无法按官方代码工作；整包取上游会丢现有能力。这 6 件在预演里全是 zone-decision，需逐件裁定。
- 阻塞：【在途改动与增量同路径】主工作区有 176 个未提交路径（141 M、1 D、34 未跟踪），其中 26 个与 v4 增量同路径（THREE-WAY 15、FAST-FORWARD 11），包括 `apps/drora-cli/packages/node-repl-host/src/server.ts`、`packages/desktop/src/main/index.ts`、`architecture-policy.yaml`、`packages/ui/src/v4/SessionPane.tsx` 与五件 zcode-cua-plugin 还原区文件。集成基线是 main 的 HEAD，这些改动不在其中；它们若在集成期间提交到 main，第 1 条的基线断言会失败，必须重定 OURS 重算。
- 阻塞：【rename 的删除端】`git diff -M --name-status fec975905 a4b444514` 的 100 对 rename 里 99 对源端是 DEL-FOLLOW，1 对是 DEL-KEEP：`packages/desktop/test/e2e/remote-control/authentication/manual-review/pending/web-remote-control-auth-gate.test.ts` → 同目录上一级同名文件（R094，本地分叉 14 行）。S7 要先把本地改动迁到新路径再删旧路径。另有 3 件站点插件脚本从 `scripts/` 移到 `skills/site-deploy/scripts/`（S4 成对核对）。
- 阻塞：【收口硬门会被上游自带的空白卡住】codex 的 finish_v4_stage 把 `git diff --check`/`git diff --cached --check` 当硬门。实测 v4 的 NEW-TEXT+FAST-FORWARD 共 1942 件里 15 件整文件有空白问题；按 base→theirs 的实际改动算仍有 1 件会拦住提交：S8 的 `docs/agents/issue-tracker.md`（new blank line at EOF）。跟随官方就不该修上游字节，所以我的函数把它降为留档。
- 阻塞：【架构快照】regenerate-architecture-snapshot.mjs:228-234 的段提交仍是 v3.16.1 五个、:294 把 historicalFiles 写死为 {}；`--segment-base` 不存在。官方 v4.0.0 快照是 files 5776 / historicalFiles 5921 / introduced 2298，main 是 25774 / 0 / 2134，两侧语义不同（main 的 files 含结转条目）。新上游文件若不进 introduced 且不在 managed 模块/例外，会被 `scripts/architecture/upstream-admission.mjs:110` 判为 unmanaged-new-file。how 迁移 historicalFiles 需要裁定。
- 阻塞：【测试清单与生成器】generate-drora-test-files.mjs:122-127 仍 glob 已退役的 App 单测（docs/testing/unit-test-quality.md:13 禁止），不能直接重跑；main 的 `scripts/drora-test-files.json`（305 项）与 `scripts/engineering-test-files.json`（169 项）仍登记上游 v4.0.0 已删除的 `packages/desktop/test/prepareAgentNodeBundle.test.ts`；94 件 e2e 从 `manual-review/pending/` 上提后清单里的旧路径也要迁。
- 阻塞：【引擎缺回归】合并引擎唯一的自动化回归是 `scripts/test/upstream-apply-ledger.test.mjs`（node:test，import 了 transformContent）；merge-dryrun.mjs 与 apply-segment.mjs 没有任何测试。按 AGENTS.md「工程工具先补其回归测试」，改这些脚本前要先补测。
- 阻塞：【段门脚本的空转面】check-channel-duplicate-keys.mjs 对 CRLF 输入会输出 `0 blocks scanned` 且 exit 0（实测）；check-app-nav-residue.mjs:12-13 把所有 Git 错误吞成零残留。两者在我的收口函数里分别加了「块数非零」断言与沿用原样（后者未修）。
- 阻塞：【main 里两个误提交的空文件】根目录 `ks.indexOf(k)!`（07ca61734，2026-11-15 加入）与 `p.includes('mobile-web')`（b2346a262，2026-11-01 加入）是被 shell 重定向误提交的 0 字节文件，会一直出现在黄金残差的 DRORA-ONLY 里。是否删除由主会话裁定。
- 阻塞：【D10 bundle 键族段门无输入】目标树与 main 树都没有成对 bundle；本机只有 `packages/desktop/bundled-agents/darwin-arm64/glm/drora.cjs`，其元数据无版本来源，不能作为对账对象。
- 阻塞：【切段规则待定】候选 03 规则 = v3.18.0 规则 + 根 `UI_PLUGIN.md`/`UI_PLUGIN.en.md`（归 S8）+ 新设 S9（`packages/zcode-cua/`），规则文件 notes 自述「段归属待切段方案确认」；S9 的存在、归属与「S9 在 S4 之前」的段序都还没有裁定。
- 【第 0 条·前置改动清单，不是命令】以下五项落地前，只允许执行第 1 条（纯读仓库、产物落 out/）；第 2 条起会写隔离工作区，必须主会话授权。(1) specs/drora-rename.md 规则 0 先登记 `cdn-zcode.z.ai/zcode/preinstalled-tools`，并裁定 `zcode-ai.com`、`/zcode/official-plugin/assets/zcode-guide/`、`cdn-zcode.z.ai/zcode/config/` 三条既有缺口，之后才改 transform-upstream-tree.mjs:18-87。(2) apply-segment.mjs 的 :98-108（--dry 仍写显式决策）、:109-111（不校验决策值）、:225-245（出错仍退出 0）——第 3 条的函数用外置 jq 门绕开了这三处，但根治要改脚本并先补 scripts/test 回归。(3) merge-dryrun.mjs 补丁版没有 `--ours-ref`、apply-segment.mjs 补丁版没有 `--ours-ref` 与报告 `unresolved` 字段：不要照 codex 原稿传这些参数。(4) regenerate-architecture-snapshot.mjs 的 `--segment-base` 不存在，见第 5 条。(5) 切段方案需裁定 S9（`packages/zcode-cua/` 六件，cua-limited 区）是否独立成段及其在 S4 之前的段序——官方 S4 的 `apps/zcode-cli/packages/node-repl-host/src/server.ts:18-27` 已 import `@zcode/zcode-cua/broker/in-process`，而官方 `packages/zcode-cua/broker-in-process.js:3-5` 恒抛「Computer Use is not available in this build」，main 的 0.6.5 包（`main:packages/zcode-cua/package.json:2-6`）没有这个子路径导出。另：序列依赖 out/ 下未入库的 `out/upstream-v4/engine-check/{make-patched-copies.mjs,classify-inventory.mjs,golden-compare.mjs,rules/03-segment-rules.json}`。
- 【第 1 条·S0：基线断言 → 补丁副本 → 两棵变换树 → 黄金校验 → 01 清单 → 03 覆盖检查 → 初次预演 → 02 初稿】本轮我以 `zsh <本条脚本>` 原样整块跑通（exit 0，约 40 秒，Node v24.14.0 与 mise.toml 一致）。产物只落 out/upstream-v4/engine-check/run-*/（每个约 508MB，另瞬时占用 /tmp 约 234MB），不写任何已跟踪文件。数字断言绑定 OURS=e11a32ef4：main 前进后要重定 OURS 并重算，不能放宽断言。
set -euo pipefail
ROOT=<仓库根>
cd "$ROOT"
BASE=fec975905; TARGET=a4b444514; OURS=e11a32ef4
BRANCH=codex/upstream-v4.0.0-integration; W="$ROOT/.worktrees/upstream-v4.0.0"
PROTO="$ROOT/out/upstream-v4/engine-check"
test "$(git rev-parse main)" = "$(git rev-parse "$OURS")"
test "$(git rev-parse "$TARGET^")" = "$(git rev-parse "$BASE")"
test "$(git merge-base "$OURS" "$TARGET")" = "$(git rev-parse "$BASE")"
test "$(git -C "$W" branch --show-current)" = "$BRANCH"
test "$(git -C "$W" rev-parse HEAD)" = "$(git rev-parse "$OURS")"
test -z "$(git -C "$W" status --porcelain --untracked-files=normal)"
RUN=$(mktemp -d "$PROTO/run-XXXXXX")
mkdir -p "$RUN/patched" "$RUN/tmp" "$RUN/dryrun" "$RUN/decisions"
export TMPDIR="$RUN/tmp"
node "$PROTO/make-patched-copies.mjs" "$ROOT" "$RUN/patched" "$OURS"
cp "$PROTO/classify-inventory.mjs" "$RUN/classify-inventory.mjs"
cp "$PROTO/rules/03-segment-rules.json" "$RUN/03-segment-rules.json"
for seg in S1 S2 S3 S9 S4 S5 S6 S7 S8; do printf "{}\n" > "$RUN/decisions/$seg.json"; done
: > "$RUN/final-allowlist.txt"
printf 'RUN=%s\n' "$RUN"

# 两棵变换树 + 完整性校验（变换器对坏 ref 仍 exit 0，所以必须数文件）
node "$RUN/patched/transform-upstream-tree.mjs" --ref "$BASE" --out "$RUN/base-transformed"
node "$RUN/patched/transform-upstream-tree.mjs" --ref "$TARGET" --out "$RUN/theirs-transformed"
test "$(find "$RUN/base-transformed" -type f | wc -l | tr -d ' ')" = 18680
test "$(find "$RUN/theirs-transformed" -type f | wc -l | tr -d ' ')" = 19355
grep -nF 'PREINSTALLED_TOOLS_CDN_BASE_URL = "https://cdn-zcode.z.ai/zcode/preinstalled-tools";' "$RUN/theirs-transformed/packages/desktop/src/preinstalled-tools/catalog.ts"
! grep -rlF 'cdn-zcode.z.ai/drora/' "$RUN/theirs-transformed/packages" "$RUN/theirs-transformed/apps" "$RUN/theirs-transformed/scripts"
git diff -M --name-status "$BASE" "$TARGET" | awk -F'\t' '$1 ~ /^R/' > "$RUN/renames.tsv"
test "$(wc -l < "$RUN/renames.tsv" | tr -d ' ')" = 100

# 黄金校验（ours 相对变换基线的全树残差）+ 残差路径归属（注意必须写 ${OURS}："$OURS:scripts/…" 在 zsh 下会被当成 :s 修饰符）
node "$PROTO/golden-compare.mjs" --repo "$ROOT" --tree "$RUN/base-transformed" --ours-ref "$OURS" --out-tsv "$RUN/golden-residuals.tsv" | tee "$RUN/golden-summary.json"
jq -e '.SAME == 17526 and .DIFF == 1147 and .["UPSTREAM-ONLY"] == 7 and .["DRORA-ONLY"] == 7643' "$RUN/golden-summary.json" > /dev/null
awk -F '\t' 'BEGIN {print "id\tdrora_path"} {printf "LP%05d\t%s\n", NR, $3}' "$RUN/golden-residuals.tsv" > "$RUN/local-preservation.tsv"
git show "${OURS}:scripts/upstream/classify-preservation.mjs" | node --input-type=module - --tsv "$RUN/local-preservation.tsv" --out "$RUN/preservation-owners.tsv" > "$RUN/preservation-owners.json"
jq -c '.counts' "$RUN/preservation-owners.json"

# 01 清单 + 03 覆盖检查
node "$RUN/classify-inventory.mjs" --repo "$ROOT" --base-ref "$BASE" --theirs-ref "$TARGET" --ours-ref "$OURS" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --out-tsv "$RUN/01-merge-inventory.tsv" --out-md "$RUN/01-merge-inventory.md" | tee "$RUN/inventory-summary.json" > /dev/null
jq -e '.total == 2309 and .byBucket["FAST-FORWARD"] == 1154 and .byBucket["NEW-TEXT"] == 788 and .byBucket["THREE-WAY"] == 249 and .byBucket["DEL-FOLLOW"] == 113 and .byBucket["DEL-KEEP"] == 2 and .byBucket["NEW-CUA-LIMITED"] == 2 and .byBucket["MOD-ABSENT"] == 1' "$RUN/inventory-summary.json" > /dev/null
git show "${OURS}:docs/upstream-v3.18.0-diff-2026-11-11/check-segment-coverage.mjs" | node --input-type=module - --inventory "$RUN/01-merge-inventory.tsv" --rules "$RUN/03-segment-rules.json"

# 初次预演（cwd=隔离工作区；预演的 ours 读工作树，干净树下等于 HEAD；stderr 有 791 行 fatal 噪音，落日志）
cd "$W"
mkdir -p "$RUN/dryrun/initial"
node "$RUN/patched/merge-dryrun.mjs" --base-ref "$BASE" --theirs-ref "$TARGET" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --rules "$RUN/03-segment-rules.json" --out "$RUN/dryrun/initial" 2> "$RUN/dryrun/initial/dryrun.stderr.log"
jq -e 'length == 2309 and all(.[]; .segment != "UNASSIGNED" and .outcome != "missing-in-theirs")' "$RUN/dryrun/initial/inventory.json" > /dev/null
jq -e '[group_by(.outcome)[] | {(.[0].outcome): length}] | add | .["take-theirs"] == 1148 and .new == 788 and .["clean-merge"] == 185 and .conflict == 58 and .delete == 113 and .["delete-decision"] == 2 and .["zone-decision"] == 15' "$RUN/dryrun/initial/inventory.json" > /dev/null
test -z "$(git status --porcelain --untracked-files=normal)"

# 02 差距清单初稿（机器生成；模块语义、迁移去向与受影响特性由各段补证）
{
  printf '# v4.0.0 差距清单（机器初稿，待按模块补证）\n\n'
  printf -- '- 基线 `%s`，目标 `%s`，集成基线 `%s`\n- 明细：`%s`\n\n' "$BASE" "$TARGET" "$OURS" "$RUN/01-merge-inventory.tsv"
  echo '## 1. 待裁决与冲突（初次预演结局）'; echo
  jq -r '.[] | select(.outcome | IN("conflict","zone-decision","delete-decision","theirs-modify-ours-deleted","new-collision","already-present")) | "- `\(.segment)` `\(.droraPath)` — \(.outcome)\(if .detail != "" then "（\(.detail)）" else "" end)"' "$RUN/dryrun/initial/inventory.json"
  echo; echo '## 2. rename 源端带本地改动（须迁移到上游新路径后再删旧路径）'; echo
  awk -F'\t' 'NR==FNR {b[$3]=$1; next} $1 ~ /^R/ && ($2 in b) && b[$2] != "DEL-ALREADY" && b[$2] != "DEL-FOLLOW" {printf "- `%s` → `%s`（源端桶 %s）\n", $2, $3, b[$2]}' "$RUN/01-merge-inventory.tsv" "$RUN/renames.tsv"
  echo; echo '## 3. 黄金残差路径归属计数（ours 相对变换基线；规则仍是 v3.17.1 的 PF/段号，只作盘点线索）'; echo
  jq -r '.counts | to_entries | sort_by(-.value)[] | "- \(.key)：\(.value)"' "$RUN/preservation-owners.json"
  echo; echo '## 4. 改名规则缺口（规则 0 候选，须先落 specs/drora-rename.md 再改占位表）'; echo '- 已在补丁副本修复：`cdn-zcode.z.ai/zcode/preinstalled-tools`'
  echo '- 未修（既有缺口，v4.0.0 仍会误改）：`cdn.zcode-ai.com` 等真实域名、`/zcode/official-plugin/assets/zcode-guide/`、`cdn-zcode.z.ai/zcode/config/`'
} > "$RUN/02-gap-list.md"
cd "$ROOT"
printf 'S0 完成：%s\n' "$RUN"
- 【第 2 条·【写隔离工作区】三件套与切段规则落库，作为集成分支的 S0 提交】03 规则须先经切段方案确认 S9 归属与段序；引擎脚本的手工修复一并提交（占位表 transform-upstream-tree.mjs:18-87；merge-dryrun.mjs:23-27/:34 参数化；apply-segment.mjs:98-111/:188-194/:245；regenerate-architecture-snapshot.mjs:228-243/:294）。本条我未执行；最后一条回归命令依赖工作区已装 tsx，也未执行。
cd "$W"
mkdir -p docs/upstream-v4.0.0-diff-2026-11-26
cp "$RUN/01-merge-inventory.tsv" "$RUN/01-merge-inventory.md" "$RUN/02-gap-list.md" "$RUN/03-segment-rules.json" "$RUN/renames.tsv" "$RUN/golden-summary.json" "$RUN/inventory-summary.json" docs/upstream-v4.0.0-diff-2026-11-26/
git show "${OURS}:docs/upstream-v3.18.0-diff-2026-11-11/check-segment-coverage.mjs" > docs/upstream-v4.0.0-diff-2026-11-26/check-segment-coverage.mjs
# ……此处完成第 0 条列出的引擎脚本手工修复……
node --import tsx --test scripts/test/upstream-apply-ledger.test.mjs
git add -A && git diff --cached --stat && git commit -m "feat(upstream): S0 工具链与 v4.0.0 差分三件套"
cd "$ROOT"
- 【第 3 条·分段落地函数】直接粘贴进同一会话（zsh/bash 通用；依赖 BASE/TARGET/W/RUN 已定义）。相比 codex 原稿的改动：去掉不存在的 `--ours-ref`；preview 不带 decisions；apply 前用 jq 校验「当前 HEAD 有预演 + 决策齐备 + 决策值合法且不越段」；apply 后校验 applied.json 的 errors；收口时校验冲突标记、列出段外暂存路径、把 `git diff --cached --check` 降为留档、频道检查断言块数非零、无改动不提交。我在 scratch 仓库用 10 步流程跑通（未预演/空决策/非法决策/脏树/冲突未解均按预期拒绝，合法路径提交成功）。同样文本已落盘 `out/upstream-v4/engine-verify/stage-functions.sh`。
stage_v4() {
  local seg="$1" mode="$2" head dir
  cd "$W" || return 1
  test -z "$(git status --porcelain --untracked-files=normal)" || { echo "[$seg $mode] 工作树不干净，拒绝执行"; return 1; }
  head=$(git rev-parse HEAD); dir="$RUN/dryrun/$seg/$head"; mkdir -p "$dir"
  case "$mode" in
    preview)
      node "$RUN/patched/merge-dryrun.mjs" --base-ref "$BASE" --theirs-ref "$TARGET" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --rules "$RUN/03-segment-rules.json" --out "$dir" 2> "$dir/dryrun.stderr.log" || return 1
      node "$RUN/patched/apply-segment.mjs" --segment "$seg" --inventory "$dir/inventory.json" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --dry --report "$dir/preview.json" || return 1
      jq -e '(.errors | length) == 0' "$dir/preview.json" > /dev/null || { echo "[$seg] 预演有 error，见 $dir/preview.json"; return 1; }
      echo "[$seg] 预演：$dir（stderr 噪音见 $dir/dryrun.stderr.log）"
      jq -r --arg seg "$seg" --slurpfile d "$RUN/decisions/$seg.json" '.[] | select(.segment == $seg and (.outcome | IN("zone-decision","delete-decision","theirs-modify-ours-deleted","new-collision","already-present"))) | select(($d[0][.droraPath] // "") == "") | "待裁决\t\(.outcome)\t\(.droraPath)"' "$dir/inventory.json"
      ;;
    apply)
      test -f "$dir/preview.json" || { echo "[$seg] 当前 HEAD 无预演，先执行 stage_v4 $seg preview"; return 1; }
      jq -e --arg seg "$seg" --slurpfile d "$RUN/decisions/$seg.json" '[ .[] | select(.segment == $seg and (.outcome | IN("zone-decision","delete-decision","theirs-modify-ours-deleted","new-collision","already-present"))) | select(($d[0][.droraPath] // "") == "") ] | length == 0' "$dir/inventory.json" > /dev/null || { echo "[$seg] 仍有未裁决路径，先补 $RUN/decisions/$seg.json"; return 1; }
      jq -e --arg seg "$seg" --slurpfile inv "$dir/inventory.json" 'to_entries | all(.value | IN("take-theirs","keep-ours","delete","skip")) and (([.[].key] - [$inv[0][] | select(.segment == $seg) | .droraPath]) | length == 0)' "$RUN/decisions/$seg.json" > /dev/null || { echo "[$seg] 决策文件含非法值或段外路径：$RUN/decisions/$seg.json"; return 1; }
      node "$RUN/patched/apply-segment.mjs" --segment "$seg" --inventory "$dir/inventory.json" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --decisions "$RUN/decisions/$seg.json" --report "$dir/applied.json" || return 1
      jq -e '(.errors | length) == 0' "$dir/applied.json" > /dev/null || { echo "[$seg] apply 报告有 error（工作树已部分写入，勿重跑；核对后回滚）"; return 1; }
      jq -r '.conflicts[] | sub(" \\(.*$"; "")' "$dir/applied.json" > "$dir/conflict-paths.txt"
      echo "[$seg] apply 完成；冲突 $(wc -l < "$dir/conflict-paths.txt" | tr -d ' ') 件，清单 $dir/conflict-paths.txt"
      ;;
    *) echo "用法: stage_v4 <段号> preview|apply"; return 2 ;;
  esac
}

finish_v4_stage() {
  local seg="$1" head dir f
  cd "$W" || return 1
  head=$(git rev-parse HEAD); dir="$RUN/dryrun/$seg/$head"
  test -f "$dir/applied.json" || { echo "[$seg] 当前 HEAD 无 apply 报告"; return 1; }
  if [ -s "$dir/conflict-paths.txt" ]; then
    while IFS= read -r f; do
      if [ -f "$f" ] && grep -qE '^(<<<<<<< ours|>>>>>>> theirs)' "$f"; then echo "[$seg] 冲突标记残留: $f"; return 1; fi
    done < "$dir/conflict-paths.txt"
  fi
  git add -A || return 1
  jq -r --arg seg "$seg" '.[] | select(.segment == $seg) | .droraPath' "$dir/inventory.json" | sort -u > "$dir/segment-paths.txt"
  git diff --cached --name-only --no-renames | sort -u > "$dir/staged-paths.txt"
  comm -13 "$dir/segment-paths.txt" "$dir/staged-paths.txt" > "$dir/out-of-segment-staged.txt"
  echo "[$seg] 段外暂存路径 $(wc -l < "$dir/out-of-segment-staged.txt" | tr -d ' ') 件（须逐条对应 spec 责任块/桥接登记）："
  cat "$dir/out-of-segment-staged.txt"
  git diff --cached --check > "$dir/whitespace.txt" 2>&1 || true
  echo "[$seg] git diff --cached --check 报告 $(grep -c . "$dir/whitespace.txt") 行（上游自带的空白问题不修，仅留档）"
  case "$seg" in
    S1)
      node scripts/upstream/check-channel-duplicate-keys.mjs packages/shared/src/channels.ts > "$dir/channel-dup-check.txt" || { cat "$dir/channel-dup-check.txt"; return 1; }
      grep -qE '\([1-9][0-9]* blocks scanned\)' "$dir/channel-dup-check.txt" || { cat "$dir/channel-dup-check.txt"; return 1; }
      cat "$dir/channel-dup-check.txt" ;;
    S2|S5) node scripts/upstream/check-app-nav-residue.mjs || return 1 ;;
  esac
  if git diff --cached --quiet; then echo "[$seg] 无暂存改动，跳过提交"; else git commit -m "feat(upstream): $seg 段合并（v3.18.2→v4.0.0）" || return 1; fi
  test -z "$(git status --porcelain --untracked-files=normal)"
}
- 【第 4 条·【写隔离工作区】逐段执行】段序按 codex 候选 S1 → S2 → S3 → S9 → S4 → S5 → S6 → S7 → S8（S9 先于 S4 的理由与待裁定项见第 0 条第 5 项）；每段把 seg 换成段号重复下面五行，一段提交完才能开始下一段。预演按当前 HEAD 重新计算，所以前一段的责任块不会被后一段覆盖。本条我未在真实隔离工作区执行（只读约束）。
seg=S1
stage_v4 "$seg" preview
# 人工：看 "$RUN/dryrun/$seg/$(git -C "$W" rev-parse HEAD)/inventory.json"，给「待裁决」路径填 "$RUN/decisions/$seg.json"（值只允许 take-theirs|keep-ours|delete|skip；conflict/clean-merge 若要整文件取上游也写 take-theirs）。初次预演的待裁决分布：S9 六件、S4 六件（五件 zcode-cua-plugin 还原区 + `apps/drora-cli/packages/adapters/tests/credential-security-linux-fallback.test.ts`）、S7 一件（`web-remote-control-auth-gate.test.ts` 旧路径）、S8 四件（pnpm-lock.yaml、package-lock.json、THIRD-PARTY-NOTICES.md、third-party/inventory.json）；冲突 58 件 = S1 13/S4 17/S5 4/S6 15/S7 2/S8 7。
stage_v4 "$seg" apply
# 人工：解决 conflict-paths.txt 里的冲突标记；审 clean-merge 结果与还原区需要手工落位的文件（zone-decision 的写操作放在 apply 之后、收口之前，否则工作树变脏会被拒绝）；跑本段段门并如实记录，AGENTS.md 硬门至少下面两个（只报告不拦截，跨段前向断链按 spec 登记）：
( cd "$W" && pnpm typecheck && echo "typecheck exit=0" || echo "typecheck exit=$?"; pnpm lint && echo "lint exit=0" || echo "lint exit=$?" )
finish_v4_stage "$seg"
# apply 中途失败需要重来时（仅限隔离工作区，破坏性，须主会话明确授权）：git -C "$W" reset --hard HEAD && git -C "$W" clean -fd
- 【第 5 条·【写隔离工作区，且需先改脚本】S8 提交后的架构快照】第一行现行脚本就能跑（只读摘要，我在 main HEAD 上实跑 exit 0：filesEntries 25769 / introduced 2134 / upstreamPathsDropped 5 / contentDivergentFromConvertedUpstream 2300）；第二行起的 `--segment-base` 当前不存在（regenerate-architecture-snapshot.mjs 只有 `--upstream`/`--tree`/`--write`），在把它实现为「$OURS..HEAD 的 A 状态路径」并裁定 historicalFiles 迁移之前不要执行，否则会写出 introduced 不含 v4 新增面、historicalFiles 为空的快照。
cd "$W"
node scripts/upstream/regenerate-architecture-snapshot.mjs --upstream "$TARGET" --tree HEAD | tee "$RUN/architecture-snapshot-summary.json"
# ↓ 需先改脚本
node scripts/upstream/regenerate-architecture-snapshot.mjs --upstream "$TARGET" --tree HEAD --segment-base "$OURS" --write
node --test scripts/test/architecture-upstream-admission.test.mjs
git add -- scripts/architecture/upstream-snapshot.json && git diff --cached --stat && git commit -m "chore(architecture): 按 ZCode v4.0.0 转换树重生成上游准入快照"
pnpm architecture:check --changed
cd "$ROOT"
- 【第 6 条·【写隔离工作区】终验与上游祖先记录】前三段校验我已在未集成的基线上试跑过语法与语义（此时第一道 jq 按预期失败、「从未触碰却仍有差异」= 243 = 185 clean-merge + 58 conflict）。祖先记录沿用先例 ec3da788f/9b71937e8（`-s ours`，树与第一父一致），这样下一轮 `git merge-base` 直接落在 a4b444514，满足「上游 commitid 保持一致」。本条我未执行。
cd "$W"
test "$(git branch --show-current)" = "$BRANCH"
test -z "$(git status --porcelain --untracked-files=normal)"
final="$RUN/dryrun/FINAL/$(git rev-parse HEAD)"; mkdir -p "$final"
node "$RUN/patched/merge-dryrun.mjs" --base-ref "$BASE" --theirs-ref "$TARGET" --base-dir "$RUN/base-transformed" --theirs-dir "$RUN/theirs-transformed" --rules "$RUN/03-segment-rules.json" --out "$final" 2> "$final/dryrun.stderr.log"
# 残留的机械动作必须为 0（已取上游的 M 文件终态仍会报 clean-merge，所以只卡 new/take-theirs/delete 这些「还没做」的结局）
jq -e '[.[] | select(.outcome | IN("new","take-theirs","delete","delete-decision","missing-in-theirs","theirs-modify-ours-deleted","new-collision"))] | length == 0' "$final/inventory.json"
# 终态仍与上游有差异、但整个集成分支从未触碰的路径必须为 0；唯一例外是已登记分歧台账的整文件保 ours，逐条写进 $RUN/final-allowlist.txt
git diff --name-only --no-renames "$OURS" HEAD | sort -u > "$RUN/touched-paths.txt"
jq -r '.[] | select(.outcome | IN("clean-merge","conflict")) | .droraPath' "$final/inventory.json" | sort -u > "$RUN/final-divergent-paths.txt"
comm -23 "$RUN/final-divergent-paths.txt" "$RUN/touched-paths.txt" > "$RUN/final-untouched-divergent.txt"
test "$(comm -23 "$RUN/final-untouched-divergent.txt" "$RUN/final-allowlist.txt" | wc -l | tr -d ' ')" = 0
node "$PROTO/golden-compare.mjs" --repo "$W" --tree "$RUN/theirs-transformed" --ours-ref HEAD --out-tsv "$RUN/final-alignment.tsv" | tee "$RUN/final-alignment-summary.json"
git merge --no-ff -s ours "$TARGET" -m "merge: record ZCode v4.0.0 upstream ancestry"
test "$(git rev-parse "HEAD^")" = "$(git rev-parse "$TARGET")"
test -z "$(git diff --stat "HEAD^" HEAD)"
test "$(git merge-base HEAD "$TARGET")" = "$(git rev-parse "$TARGET")"
# 收口硬门（AGENTS.md，在隔离工作区如实跑并记录）：pnpm typecheck；pnpm lint；pnpm architecture:check --changed；pnpm verify:pre-push；pnpm test:engineering:affected --scope push
cd "$ROOT"
- 【第 7 条·D10 bundle 键族段门（外部条件项，未执行）】需要可核验来源的原版 v4.0.0 bundle 与由集成后的树构建的 Drora bundle；原版独有字面量会让进程退出 1。
node scripts/check-bundle-key-parity.mjs "<原版 zcode.cjs>" "<集成的 drora.cjs>" | tee "$RUN/bundle-key-parity.txt"

## 十、独立评审
- 更正：【引擎核验·引擎阻塞「D10 bundle 键族段门无输入」】错在「原版侧没有 bundle」。证据：本机 /Applications/ZCode.app（`defaults read … CFBundleShortVersionString`=4.0.0）自带 /Applications/ZCode.app/Contents/Resources/glm/zcode.cjs（15,849,173 字节，2026-11-22，sha256 0de95ddd65d7…），同目录 .node-bundle-meta.json 的 source=apps/zcode-cli/packages/cli/dist/zcode.cjs。缺的只是集成后构建的 drora.cjs。该 bundle 与提交 a4b444514 的逐字节对应关系我未核。
- 更正：【上游勘察_定稿·contractChanges 首条】「codex 的 140 词元/41 新增是 diff 增删行口径，两者不矛盾」不成立。实跑 `git diff -U0 fec975905 a4b444514` 取增行：含 ZCODE_ 词元 145 个，其中 44 个不在旧树（增删行并集 146）。定稿自身的整树口径成立（我复算：base 764、v4 808、新树独有 44、旧树独有 0），codex 的 140/41 两项都对不上。
- 更正：【上游勘察_定稿·contractChanges】「ZCODE_E2E_MAX_INSTANCES 改（解析入口迁移）」低报。v4 是语义收紧：`packages/desktop/test/e2e/helpers/e2e-spec-resolution.ts:168-176` 的 resolveE2EMaxInstances 只接受未设/空白/「1」，其余抛错（桌面 E2E 仅串行）；base 是 `packages/desktop/wdio.conf.ts:4719-4720` 的 `Number(env ?? '1')`；main 的 wdio.conf.ts:4738-4739 仍是旧形态。
- 更正：【上游勘察_定稿·toolingChanges、引擎核验】`scripts/engineering-test-files.json` 实为 +15/−2（`git diff --numstat fec975905 a4b444514`），真实移除 1 条 `packages/desktop/test/prepareAgentNodeBundle.test.ts`，另一条删除行只是 stdioTap 的行尾逗号；不是 +13/−1。
- 更正：【上游勘察_codex·mergeNotes 引 remote-workspace-identity.ts:168；定稿列为未核】实质成立，证据行应更正：v4 新增 `remoteWorkspaceTrustIdentity(identity, workspacePath)`（`packages/shared/src/remote-workspace-identity.ts:161-176`，函数体 :170-176），:168 是 JSDoc 行。该文件结局 clean-merge，我方相对变换基线只多 `remote:server:` 注释 3 行。
- 更正：【受保护区·下次同步注意 台账 8/10】其 notVerified「当前源码实际回退 origin/HEAD」已核实成立：main `scripts/engineering-tests/scope.mjs:33-41` 回退 `origin/HEAD`；`git remote -v` 的 origin=CavinHuang/Drora，`git symbolic-ref refs/remotes/origin/HEAD`=refs/remotes/origin/main。main 版台账 10（:99）写的 `drora/main` 与源码不一致。上游 v4 未触达 scripts/engineering-tests/，本轮不触发。
- 更正：【上游勘察_定稿 cuaChanges、上游勘察_codex】行号更正：`droraCuaPlaceholder: false` 在 main `packages/zcode-cua/package.json:6`（定稿写 :5，:5 是 description）；抛错语句在 v4 `packages/zcode-cua/broker-in-process.js:4`（codex 写 :3，:3 是函数签名）。内容均成立。
- 更正：【引擎建议命令·第 0 条第 5 项与候选 03 规则】候选规则有前向断链：S4 的 `apps/zcode-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs:6` import `../../../../../scripts/native-binary-archs.mjs`（v4 新增），而 `scripts/` 前缀归 S8 且无例外。按现规则 S4 落位后该模块缺失。我扫描了 v4 新增的根 scripts/*.mjs 与 packages/*/scripts/*.mjs 被更早段 import 的情况，前向断链只此 1 条（另 4 条命中是四个文档插件 README 的文字引用，不是 import）。
- 更正：【上游勘察_定稿·toolingChanges、引擎阻塞「CUA 还原区与 S9↔S4 依赖」】「SEA 脚本缺 binding.gyp/src/native」的影响被低报：该脚本在本仓不会 no-op。`collectCuaRuntimeFiles` 只在 `isRealComputerUseProducerInstalled()` 为假时返回 null（sea-cua-runtime-assets.mjs:33-34）；本仓包声明 `droraCuaPlaceholder: false`，`packages/desktop/scripts/computer-use-producer.mjs:32-35` 据此返回 true；darwin 宿主随后走 buildAddon，`cp(join(cuaRoot, 'binding.gyp'), …)`（:83）在 `packages/zcode-cua/binding.gyp` 缺失时抛错。该函数由 `sea-official-plugin-assets.mjs:280` 无 addonPath 接入。
- 更正：【台账 5，main 版 specs/drora-divergence-ledger.md:59】「三处加法必须保留或等价回植」在 main 上已无对应物：`git grep -n -E 'onOpenVault|vaultActive|vault-sidebar-open' main -- packages/ui/src` 零命中。本次上游改了 `packages/ui/src/project-sidebar/contract.ts`（take-theirs）与 `app-shell/WorkspaceShellLayout.tsx`（clean-merge），不得按台账 5 回植 vault 入口。受保护区的说法（已被 P7 抽离取代）成立，main 版台账本身需补记。
- 更正：【非平凡插件差异·android-emulator-plugin】difference 方向写反（插件复核已纠正，我复核其纠正成立）：main `skills/android-dev/SKILL.md:18` 是「1. Call …android_preflight first.」，v4 同文件 :18-22 是「…MCP is optional. Use android_preflight for diagnostics when available.」。定稿主题表「SKILL 改为 MCP 可选」方向正确；归类「版本落后」成立（0.1.1 对 0.1.3）。
- 更正：【上游勘察_定稿·notVerified「96 条 E2E rename 差异性质未判定」「15 条 D 中 8 条差异未读」】已判定：按变换 + BOM/CRLF 归一化比较，100 条 rename 源端里 99 条我方等于变换基线、1 条不等（web-remote-control-auth-gate.test.ts）；15 条 D 里 14 条等于基线、1 条不等（credential-security-linux-fallback.test.ts）。即旧路径不需要重做改名或重放，只有这两件要人工处理。
- 更正：【受保护区·Windows 平台修复「未核 credential-security-desktop-fallback*.test.ts 是否带同样 win32 断言」】已核：v4 新测试 `apps/zcode-cli/packages/adapters/tests/credential-security-desktop-fallback.test.ts:130-131、:213-214` 的 0o600 断言都包在 `if (process.platform !== 'win32')` 里，`…-native.test.ts` 无权限断言。跟随上游删除 linux-fallback（连同我方 expectedSecretFileMode 守卫）成立，台账 39 该项随上游自修失效。
- 更正：【台账 1，main 版 :23-28】「恒保 0.0.1」与事实不符：main `apps/drora-cli/package.json:3` 自 b3e44cb2a（2026-11-04，v3.17.2 合并）起即 0.17.1（`git log -S` 实证），与上游 v3.18.2 同值；上游 v4 为 0.18.0。见裁定点 3。
- 遗漏：【预装文档工具资源是外部契约面】定稿与引擎核验只报了 CDN 基址一处占位缺口，漏了归档内部字面量。v4 `packages/desktop/src/preinstalled-tools/catalog.json` 含 6 类品牌字面量（出现次数）：`zcode-tool-resource.json`×15、`zcode/constraints.txt`×3、`zcode-python`×9、`zcode-soffice`×6、`zcode-python-ok`×3、`/__zcode_python_install__`×3，另有 `${INSTALL_DIR_URL}/zcode/constraints.txt`。我用 main 版 transformContent 实测：这些会被改成 `drora-tool-resource.json`、`drora/constraints.txt`、`drora-python`、`drora-soffice`、`drora-python-ok`，CDN 基址变成 `https://cdn-zcode.z.ai/drora/preinstalled-tools`。若直接下载官方归档，requiredFiles 校验与 runtimeChecks 都会对不上。开源树没有制作链：`git ls-tree -r --name-only a4b444514 scripts/preinstalled-tools` 只有 README.md 与 catalog.test.ts，而根 package.json:6-13 的 imports 段指向六个不存在的子目录（全树无任何 `#preinstalled-*` import，属悬空声明）。处置见裁定点 2。
- 遗漏：【新增数据库迁移未进契约清单】两稿 contractChanges 都没列：v4 的 `apps/zcode-cli/packages/adapters/src/storage/session-store/migrations.ts` 新增 `0026_dwf_run_parent_session_index`，`schema.baseline.sql` 新增 `CREATE INDEX dwf_run_parent_session_idx on dwf_run(parent_session_id);`。本仓该 SQL 文件结局 clean-merge（identity 建表位置差仍在），migrations.ts 为 take-theirs。段内需确认 0026 落位且 `drora_database_identity` 保留，并复核 sqlite-schema-contract 测试。
- 遗漏：【subagent 运行时大改没有成主题】两稿主题表都没有归纳：`apps/zcode-cli/packages/core/src/subagent/runner.ts` +425/−59（send-now 抢占、Agent 总在后台开关、启动期停止与 Spawned 写入时序），同目录 borrowed-mcp-port.ts 118 行、context-builder.ts 34 行、mcp-config.ts 24 行；新增测试 subagent-send-now-background（1085 行）、subagent-startup-stop（536）、subagent-cold-resume（306）、subagent-mcp-wait（207）、subagent-tool-part-identity（165）。本仓这些文件等于变换基线（runner.ts 结局 take-theirs，台账 33 反向三已回退为上游顺序），不丢自研语义；但自研 Agents Team 同住 core，其受保护区清单只列了 `core/src/index.ts`，没列 core/src/subagent/*，上游这批语义对 Team 的基座影响没有任何一路评估。
- 遗漏：【Bash 工具新行为未归纳】v4 新增 `core/tests/bash-adb-admission.test.ts`（448 行，describe「Bash adb workspace admission」）、`core/tests/bash-foreground-sleep.test.ts`（295 行，前台 sleep N≥25 在 validateInput 拦截）、`core/src/tool/handlers/bash-cmd-readonly-policy.ts`（339 行，CMD 语法保守只读判定；定稿只列了 core/src/tool/cmd-readonly 目录）。bash.ts 新注释写明「校验后固定到真实绝对路径，避免 Shell 再查找时执行项目里的 adb」「legacy-shell 只在 POSIX 回落」。本仓 `core/src/permission/service.ts`、permission-service/guarded-approval 两测试都是 clean-merge，`bash-command-rule-evaluator.ts` 未触达；写入分级区的「洞 2 三层、allowedTools P0」需对这些新分支复测。
- 遗漏：【CLI 独立锁必须本仓重生成，且上游自身没更新】`apps/drora-cli/pnpm-lock.yaml` 是本仓独有生成物，不在增量内，任何段门都没提。上游 v4 把 contracts 改成 zod 4.6.5 并删 zod-to-json-schema、给 adapters 加 chokidar 4.0.3，但 `git diff --stat fec975905 a4b444514 -- apps/zcode-cli/pnpm-lock.yaml` 无输出，v4 上游 CLI 锁的 packages/contracts importer 仍是 zod-to-json-schema 3.25.2(zod@3.25.76)（该锁 :169-176）。main 的 CLI 锁同时含 zod@3.25.76 与 zod@4.6.5（:8472-8480）。S4 之后不重生成就无法 frozen install，上游锁也不能拿来用。
- 遗漏：【各段依赖收敛点不在段门里】v4 新依赖的落点：chokidar→`adapters/src/watch/watched-source.ts`（S4，CLI 独立工作区）；tar→`packages/desktop/src/preinstalled-tools/archive.ts`（S5，desktop package.json +2）；@radix-ui/react-roving-focus→`packages/ui/src/ModelConfigSelect.tsx` 等（S6）；根 devDependencies 新增 tar-stream、unbzip2-stream、yauzl、zod、@zcode/shared（根 package.json 归 S8）。pnpm-lock.yaml 是 verbatim 区的 zone-decision，只能由 pnpm 重生成。沿 v3.18.0 先例需在 S4/S5/S6 各自段内 install 收敛，不能等到 S8。
- 遗漏：【台账 44 触发】上游 v4 给官方语音输入加了新渲染条件：`packages/ui/src/voice-input/CONTRACT.md` 增「tooltip 显示 shortcut」「blocked（Composer 禁用或被交互卡片隐藏）时 toggle 不响应、按钮禁用、快捷键不注册」，新增 `ui/useVoiceInputShortcut.ts`（快捷键 toggleVoiceInput），`voice-input/module.ts` 的 requires 加 shortcuts；该目录 6 件在增量内（5 件 take-theirs + 1 件 new）。本仓互斥门只包按钮渲染（main `packages/ui/src/v4/ConversationComposer.tsx:2773` 调 resolveOfficialVoiceButtonVisible），自研语音入口可见时官方快捷键仍会注册，需要在 ConversationComposer 冲突重放（3 块）时一并让出。
- 遗漏：【台账 24 触发】两条「上游携带 skip」的文件都被 v4 改了：`adapters/tests/provider-builtin-tool-rounds.test.ts` +211 行且 fixture 文件被删（-170），`session-store-permanent-deletion.test.ts` +207 行。两件都是 clean-merge，我方 skip 会原样留下；S4 落位后需去掉过滤复测 mcp_tool_use 变体，再决定 skip 去留（我未跑）。
- 遗漏：【官方插件清单跨段同源】v4 把 design 0.8.0 清单与 visual-judge 移除同步写在多处，按候选规则落在不同段：S1 的 `packages/server/src/remote/droraAgentOfficialPluginAssets.ts`（take-theirs）、S4 的 `bootstrap/src/app/official-plugin-definitions.ts`（conflict 2 块）与 `cli/scripts/sea-official-plugin-assets.mjs`（take-theirs）、S5 的 `desktop/scripts/prepare-agent-node-bundle.mjs`（clean-merge，本仓有自研加法）。S1 到 S4 之间是暂态不一致；已核 v4 没有 CLI 测试读取 desktop 脚本（v4 中引用 prepare-agent-node-bundle 的只有一份设计文档与 stage-agent-bundle.mjs），不构成段门失败，但应写进责任块说明。
- 遗漏：【19 条三方路径不在任何受保护区清单】独立复算发现：4 件冲突未归属——`packages/desktop/test/e2e/helpers/conversation-session.ts`、`packages/ui/src/git-graph/GitGraphPane.tsx`、`packages/ui/src/v4/conversationLayout.ts`、`scripts/audit-conversation-session-case-coverage.mjs`，我方相对变换基线是纯折行格式差（如 +46/−131、+8/−29、+1/−3、+148/−431），可整文件取上游；10 件 clean-merge 未归属——`packages/rpc/src/index.ts`（我方多导出 messagePortFlowControl）、`bootstrap/src/official-command-endpoint/endpoint.ts`（我方把头改回冻结 wire 名 X-Zcode-App-Version）、`shared/src/remote-workspace-identity.ts`、`adapters/src/model/{model-execution,provider-finish-business-error}.ts`、`adapters/tests/auth.test.ts`、`desktop/test/e2e/helpers/{e2e-spec-resolution,hook-trust-fixture,source-server-update-disconnect}.ts`、`packages/ui/src/settings/HooksList.tsx`；另 5 件 docs 属「还原文档」区的 A/B 类清单。
- 遗漏：【architecture-policy.yaml 归 S8，但新模块要段内登记】v4 在 policy 登记 12 个新模块（+265/−6），而 S4/S5/S6 都会先于 S8 落入这些模块的文件；不沿 v3.18.0 的「治理 hunk 责任块」先例在段内登记，各段 `pnpm architecture:check --changed` 会出现 unmanaged-new-file。引擎核验的 stage_v4/finish_v4_stage 里只有 S1 频道重复键检查与 S2|S5 导航残留检查，没有逐段架构检查。
- 遗漏：【集成基线只在本地】`git rev-list --left-right --count origin/main...main` 为 `0 20`，main（e11a32ef4）领先产品远端 20 个未推送提交；S0 的 OURS 断言绑定本地 HEAD，集成期间若 main 前进需重定基线重算（v3.18.0 规格 §7-9 同族风险）。在途未提交改动 176 条，与增量同路径 26 条（我复算一致，含 node-repl-host server.ts、zcode-cua-plugin 五件、packages/zcode-cua/package.json、architecture-policy.yaml）。
- 遗漏：【待甄别①仍开放】`apps/drora-cli/docs/design/v2/auth-login.md` 在增量内（take-theirs），上游 diff 只改凭据库段落，不触及 clientType / api-key 名；main 该文档 :202-204 写的是 `drora-api-key` 与 clientType drora，代码里 clientType 字面量只见 `packages/shared/src/project-access-token-client.ts:227`（drora）。是否属服务端注册值仍未核。
- 遗漏：【台账注意项触发对照（main 版台账，逐条实查）】触发且需动作：台账 1（见裁定点 3）、2（v4 `packages/services/src/zcode-agent/zcodeTaskServiceAdapter.ts:3400-3401` 仍是 auto→auto，本仓 :3380-3386 折叠到 build，保 ours）、4（.oxlintrc.json 冲突 1 块；上游 :229 仍带整目录 packages/zcode-cua ignore，main :207、:273-277 是精细豁免）、9（main/index.ts 与 validationAppSettings.ts 冲突；webRemoteControlManager、droraEndpoint、WebRemoteControlDialog 未触达）、11（windowHostAttachmentRpcPolicy.ts clean-merge，上游 :60 加 ClientConfig 白名单）、14/29（两份清单与 wdio.conf.ts；wdio clean-merge）、15/16（packages/zcode-cua 六件）、18/23/27（apply-segment.mjs 冲突分支仍不做 EOL 归一，main 版 :188-194）、21（tsconfig.main.json 冲突 1 块，并集保 drora-extensions）、24、25（mcp-server.test.ts clean-merge，:772/:797 的冻结符号须保）、27（prepare 双脚本 clean-merge）、28（en-US/zh-CN 各冲突 1 块；ja/ko/ru 需在 S6 重落后复扫死键）、30（.gitattributes clean-merge；case-catalog、coverage-matrix、feature-graph 各冲突 1 块）、40#4（根 package.json 冲突 2 块，上游未改 build:sea:prepare）、40#5（availability.test.ts 上游改、本仓无，继续不采纳）、44。未触发：台账 3（四插件 package.json 为 take-theirs，pnpm-workspace.yaml 未触达）、6（bigmodel-oauth.ts 未触达）、7（oxfmt 三端均 ^0.41.0，无升级）、10/22/42⑥/43③（scope.mjs、plugin-api、pointer-input、promote-plugin-e2e、cwd-capture、sea-runtime-tools 均未触达）、13（model-provider-section 只有 ProviderTemplatePicker.tsx 一件，导航三件事无需重放）、12（ConversationShareLandingPage.tsx 未触达）、17（runtimeEnv.ts 上游 +11/−0 纯加法，清洗表未动）、33/37（bash-command-rule-evaluator.ts 未触达；上游只改 session-fork-commit/builders.ts，未动 fork 注册链）、40#7（D5 四件未触达，golden UPSTREAM-ONLY 7 件即预期终态）、台账 16-stdio（上游无 src/mcp）。

### 需要用户裁定
- **上游把 packages/zcode-cua 升到 0.6.6 并新增 ./broker/in-process 导出，开源实现是抛「Computer Use is not available in this build.」的占位；本仓同目录是真实还原引擎（0.6.5，droraCuaPlaceholder: false），且 S4 的 node-repl-host server.ts:19-27 已静态 import 这三个新符号。S9 这 6 件怎么落？**
  - 选项 A — 保本仓包形态与引擎（package.json、broker-socket-path 两件不取上游），只补契约导出（./broker/in-process、BROKER_SOCKET_ENV、IN_PROCESS_BROKER_SOCKET、mintBrokerSocketPath），进程内 broker 实现按 R3 规则从官方 4.0.0 发行物还原 — 后果：S4 的 node-repl-host 可原样取上游，独立 CLI 的 Computer Use 与官方同形；工作量是还原 inProcessBroker 并把 SEA 资产脚本指向本仓自建 addon。
  - 选项 B — 同 A 的导出面，但进程内实现暂缺（启动即报不可用）并登记分歧 — 后果：桌面托管 Helper 走 socket 路径不受影响；独立 CLI 的 Computer Use 不可用，与官方有分歧，且属占位兜底，需用户明示接受。
  - 选项 C — 整包取上游 6 件 — 后果：真实引擎被占位包覆盖，Computer Use 整体失效，本仓独有导出面（pip-session、broker/helperConstants 等 12 个）全部丢失。
  - 推荐：推荐 A。证据：官方 4.0.0 的 /Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js 里有 `// ../../../../packages/zcode-cua/dist/broker/server/inProcessBroker.js` 与真实 startInProcessComputerUseBroker（IN_PROCESS_CONTROLLER_VARIANT=standalone，调用 loadRealNativeAddon），该文件「not available in this build」零命中；glm/zcode.cjs 里 mintStandaloneZCodeCuaBrokerCredentials 铸造 {socket:in-process, pluginAuthority:uuid}。即开源占位不是官方行为，按「全部跟随官方」应还原而不是照取占位。无论选哪项，Helper 身份五常量（main broker-helper-constants.js:1-5）、包名 @drora/drora-cua、冻结桥符号 zcode.node-repl.computer-use-bridge（cua-bridge.ts:9、mcp-server.test.ts:772/:797）不动；availability.test.ts 继续不采纳。
- **v4 的预装文档工具（Python、LibreOffice、qpdf、pandoc、poppler）资源从哪里来：直接用官方 CDN 归档，还是 Drora 自建自托管？这决定改名规则 0 是否登记官方对象路径与归档内部字面量，且必须在 S0 生成变换树之前定。**
  - 选项 A — 登记规则 0 并加 PLACEHOLDERS：`cdn-zcode.z.ai/zcode/preinstalled-tools` 与归档内 6 类身份字面量原样保留，直接下载官方归档 — 后果：预装功能本轮可用；官方资源内部名保持 zcode-（PATH 上会出现 zcode-python、zcode-soffice）；与 zcode/electron/releases 的既有先例一致。
  - 选项 B — 不登记，Drora 重打包改名并自托管 — 后果：开源树没有制作链，资源上线前功能不可用；catalog 基址要显式接到 Drora 发布根。
  - 选项 C — 本轮落代码但不启用预装功能 — 后果：与官方有分歧，需在台账登记并另立 spec。
  - 推荐：推荐 A。证据：main 版 specs/drora-rename.md:162 明文「不能仅改官方桶内的路径」，而现转换器会把基址改成 cdn-zcode.z.ai/drora/preinstalled-tools（实测）；四个文档插件的 setup/env_check 脚本已改为先找 zcode-python、LibreOffice 走 zcode_libreoffice.py，requiredFiles 校验的是归档内的 zcode-tool-resource.json 与 zcode/constraints.txt；制作转换器不在开源树。A 需在 S0 之前改占位表（否则 S4/S5/S8 的 theirs 内容要重生成）；官方 CDN 对象的公开可达性我没有实测。
- **apps/drora-cli/package.json 的 version：跟上游升到 0.18.0，还是按台账 1 字面保 0.17.1？**
  - 选项 A — 跟上游 0.18.0，并修订台账 1 — 后果：与 v3.17.2 以来的实际做法一致（main 自 b3e44cb2a 起就是上游版本线 0.17.1）；v4 树与 main 树里该字面量都只出现在各自 package.json:3，没有其他钉定。
  - 选项 B — 保 0.17.1 — 后果：首次与上游版本线分叉；台账 1 的前提（恒保 0.0.1）已不成立，需重写依据。
  - 推荐：推荐 A。这是既有裁定与现状冲突才列出的：台账 1 写「一律保 ours（0.0.1）」，但 main 实际是 0.17.1 且等于上次合并时的上游值，等于一直在跟上游。功能性 scripts/devDependencies 照常吸收。

### 切段草案
- S0 — 范围：引擎脚本修复入库、两棵变换树、清单三件套与切段规则落 docs/upstream-v4.0.0-diff-2026-11-26/（不落产品文件）— 理由：变换树内容取决于裁定点 1/2（占位表一改，S4/S5/S8 的 theirs 内容与文件名都变），所以三个裁定先于本段 — 段门：我独立复算与他路报告一致的硬断言全部成立——变换树文件数 18680/19355、黄金残差 SAME 17526/DIFF 1147/UPSTREAM-ONLY 7/DRORA-ONLY 7643、触达 2309（映射碰撞 0）、预演 take-theirs 1148/new 788/clean-merge 185/conflict 58/delete 113/delete-decision 2/zone-decision 15；另需先改 apply-segment.mjs:98-111、:188-194、:225-245 并补 scripts/test 回归。切段规则修订：把 scripts/native-binary-archs.mjs 划为 S4 例外。
- S1 — 范围：packages/{shared,services,rpc,server,client,drora-server-cli,session-control,provider-node}，138 件（take 83/new 22/clean 20/conflict 13）— 理由：契约与共享基础先行，S4–S7 全部消费 — 段门：`node scripts/upstream/check-channel-duplicate-keys.mjs packages/shared/src/channels.ts`（断言块数非零）、officialChannelAliases 转发在位、`pnpm typecheck`、`pnpm lint`、`pnpm test:drora`、`pnpm architecture:check --changed`（新模块 policy hunk 段内登记）；冲突 13 件逐块重放（droraAgentService 4、node.ts、clientConfig、validationAppSettings 2、drora-protocol/index、pluginManagement×2、droraAgent 3、droraAgentPluginParams、runtimeEnv、protocol、feedbackLogArchive、stageArchives）；凭据库重置逻辑与 Main 启动顺序联审。
- S2 — 范围：Session Control 链 5 件（take 3/clean 1/delete 1；app-control-navigation 2 件经例外归此）— 理由：依赖 S1 骨架，独立验收 — 段门：`pnpm --filter @drora/session-control typecheck` 与包内 vitest；导航 IPC 零残留检查。
- S3 — 范围：design-plugin 89 件（new 73/take 14/clean 1/delete 1）— 理由：全量吸收 0.8.0，design-resources 走 verbatim 豁免 — 段门：`pnpm --filter @drora/design-plugin test`；台账 39 的 win32 用例适配需在新测试上复核；本仓 test/design-plugin.test.ts 相对基线有 +45/−9 的 win32 适配，上游 0.8.0 未自修。
- S9 — 范围：packages/zcode-cua 6 件（全部 zone-decision）— 理由：S4 的 node-repl-host server.ts 静态依赖新导出，必须先于 S4；与上游占位包同名目录，物理隔离、只做加法 — 段门：`pnpm --filter @drora/drora-cua build`、`tsc -p packages/zcode-cua --noEmit`、`pnpm --filter @drora/drora-cua test`（restored-smoke 等）；断言四个新导出可解析、Helper 身份五常量与包名不变；处置依裁定点 1。
- S4 — 范围：apps/drora-cli 854 件（take 533/new 184/clean 103/conflict 17/delete 11/zone 5/delete-decision 1）加责任块 scripts/native-binary-archs.mjs — 理由：CLI 主体与捆绑插件；S9、S1、S3 已供齐依赖 — 段门：`pnpm --dir apps/drora-cli install --no-frozen-lockfile` 后以 `--frozen-lockfile` 复核并提交重生成的 apps/drora-cli/pnpm-lock.yaml、CLI 四包 tsc、`pnpm --dir apps/drora-cli typecheck`、`pnpm test:upstream-cli`、`pnpm test:unit:node`；人工面：create-app.ts 6 块、node-repl-host server.ts（R3 禁整写，保 ZCODE_ 桥接键与冻结符号）、official-plugin-definitions 2 块、contracts/package.json（保 link:、取 zod 4.6.5）、zcode-cua-plugin 五件（verbatim 区，其中 4 件我方等于基线可取上游字节，package.json 保 producer 脚本行）、credential-security-linux-fallback 跟随删除、SEA CUA 资产脚本按裁定点 1 适配；台账 24 两条 skip 复测；迁移 0026 落位。
- S5 — 范围：packages/desktop 本体与 scripts/windows-runtime-host，69 件（take 25/new 24/clean 16/conflict 4）— 理由：依赖 S1 的预装契约与通道；先于 UI — 段门：根 `pnpm install` 收敛（desktop 新增 tar）、desktop 各 tsconfig 的 tsc -b、`pnpm typecheck`、更新器域 smoke 五条（D5 四件保删除，grep 防复活）、预装 shim 与 fault-server 测试以 vitest 直跑（它们在 S7/S8 才登记进清单）；冲突 4 件：host/index.ts、main/index.ts 2 块、tsconfig.main.json（并集保 drora-extensions）、tsup.config.ts。
- S6 — 范围：packages/ui 160 件（take 103/new 15/clean 25/conflict 15/delete 2）— 理由：依赖 S1 契约与 S5 平台桥 — 段门：`pnpm --filter @drora/ui typecheck`、`packages/ui/scripts/check-i18n-key-parity.mts`（en↔zh 对称差 0）、ja/ko/ru 重落后复扫 D9 死键、`pnpm test:drora`、`pnpm lint`（react hooks 两规则专项）；冲突 15 件逐块重放（SessionPane 6、ConversationStatusPanel 9、ConversationComposer 3、settingsNavigation 3、GitGraphPane 2 与 conversationLayout 1 为纯格式取上游）；台账 44 快捷键互斥同批处理。
- S7 — 范围：测试重组 755 件（new 380/take 267/delete 98/clean 7/conflict 2/delete-decision 1）— 理由：排在源面全部落定之后，防止 import 断链 — 段门：四件套定向工程测试、`pnpm --filter @drora/desktop typecheck:e2e`、旧路径清零对账；人工面：96 条 E2E 迁移的旧路径直接删（95 条等于基线）、web-remote-control-auth-gate 的 14 行守卫重放到新路径、helpers/conversation-session.ts 纯格式冲突取上游、两份清单迁移（摘 prepareAgentNodeBundle.test.ts，补 v4 新增工程测试）、generate-drora-test-files.mjs 不重跑。
- S8 — 范围：文档、根配置、web 收口与生成物，232 件（take 120/new 90/clean 12/conflict 7/zone 4）— 理由：依赖 S6/S7 定案 — 段门：`pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm lint`（含 check-document-libreoffice/python）、`pnpm test:architecture`、`pnpm architecture:check --changed`、licenses check、`pnpm docs:stale-phrases:check`、`pnpm verify:pre-push`；冲突 7 件：.oxlintrc.json、package.json 2 块、architecture-policy.yaml 7 块（按 id 去重）、feature-graph 与 case-catalog 取并集、audit 脚本纯格式取上游、upstream-snapshot.json 不手工解（先改 regenerate 脚本的 SEGMENT_COMMITS 再 --write）；四件生成物重跑。
- 终段 — 范围：零内容祖先记录 — 理由：用户要求上游 commitid 保持一致，沿用先例 ec3da788f、9b71937e8（-s ours）— 段门：`git merge --no-ff -s ours a4b444514` 后断言 `git rev-parse HEAD^` = a4b444514、`git diff --stat HEAD^ HEAD` 为空、`git merge-base --is-ancestor a4b444514 HEAD`；终验复跑 dryrun 断言机械残留为 0、未触碰却有差异的路径为 0；D10 用本机官方 4.0.0 bundle 对集成后构建的 drora.cjs 跑 `node scripts/check-bundle-key-parity.mjs`。

## 十一、合并前基线输出尾部
```
typecheck 退出码 0

> drora@3.18.2 typecheck <仓库根>/.worktrees/upstream-v4.0.0
> pnpm --filter @drora/session-control typecheck && tsc -b packages/shared/tsconfig.testing.json packages/rpc packages/provider packages/provider-node packages/shared packages/design-runtime packages/services packages/client packages/server packages/drora-server-cli packages/relay-v2-server packages/relay-v2-server/tsconfig.testing.json packages/ui packages/web apps/dev-docs packages/e2e-report packages/desktop/tsconfig.main.json packages/desktop/tsconfig.host.json packages/desktop/tsconfig.renderer-services.json packages/desktop/tsconfig.e2e.json packages/desktop/tsconfig.pet.json packages/plugin-api && tsc -p packages/desktop/tsconfig.remote-main.json --noEmit && tsc -p packages/zcode-cua --noEmit && tsc -p apps/drora-cli/packages/bootstrap/tsconfig.json --noEmit


> @drora/session-control@ typecheck <仓库根>/.worktrees/upstream-v4.0.0/packages/session-control
> tsc --noEmit -p tsconfig.json



lint 退出码 0
 | |       opportunityReminder?.opportunityKey,
 775 | |       opportunityReminder?.phase,
 776 | |       dismissOpportunityReminder,
 777 | `->   ]);
 778 |     
     `----
  help: Either include it or remove the dependency array.

  ! eslint(no-unused-vars): Identifier 'resolveSeededReplayBaseUrl' is imported but never used.
    ,-[packages/desktop/test/e2e/conversation-session/remote/connection/conversation-session-ssh-remote-p0.test.ts:11:10]
 10 | } from "#e2e/helpers/custom-openai-provider";
 11 | import { resolveSeededReplayBaseUrl } from "#e2e/helpers/custom-openai-provider-store";
    :          ^^^^^^^^^^^^^|^^^^^^^^^^^^
    :                       `-- 'resolveSeededReplayBaseUrl' is imported here
 12 | import {
    `----
  help: Consider removing this import.

  ! eslint(no-unused-vars): Identifier 'isAbsolute' is imported but never used.
   ,-[packages/desktop/test/e2e/conversation-session/attachments/conversation-session-pasted-image-path-edge-cases.test.ts:2:29]
 1 | import { readdir, readFile, stat, unlink } from "node:fs/promises";
 2 | import { basename, dirname, isAbsolute, join } from "node:path";
   :                             ^^^^^|^^^^
   :                                  `-- 'isAbsolute' is imported here
 3 | import { encodeCustomModelValue } from "@drora/shared";
   `----
  help: Consider removing this import.

Found 825 warnings and 0 errors.
Finished in 368ms on 6318 files using 10 threads.
session-control: isolated core dependency checks passed


```