## 核心原则

- 新增或修改行为前，先更新对应 spec；目录不存在时按需创建。先明确产品规则、状态所有者、接口和验收场景，再实现代码。
- 以当前检出的源码、`package.json` 和架构策略为准。说明中只保留当前仓库提供的功能、命令和文件；删除功能时同步清理指令和技能中的引用。
- 定位问题时，未明确要求修改代码就先调查原因。结合源码、日志和运行时证据，区分已确认原因与待验证假设。
- 保留与任务无关的本地改动，不自行恢复已移除的模块或内部依赖。

## 命令与仓库结构

开工前运行 `node scripts/check-workspace-freshness.mjs` 检查基线。Node 版本以 `mise.toml` 为准。

以下命令从仓库根目录执行：

| 用途             | 命令                                                      |
| ---------------- | --------------------------------------------------------- |
| 类型检查         | `pnpm typecheck`                                          |
| Lint             | `pnpm lint` / `pnpm lint:fix`                             |
| 格式检查         | `pnpm fmt:check`                                          |
| 桌面开发         | `pnpm dev:desktop`                                        |
| Web 开发         | `pnpm dev:web`                                            |
| 提交前检查       | `pnpm verify:pre-push`（工作区、Lint、schema 与架构检查） |
| 架构检查         | `pnpm architecture:check --changed`                       |
| 模块阅读包       | `pnpm architecture:context <module-id>`                   |
| 未使用依赖与导出 | `pnpm knip`                                               |
| 导出引用查询     | `pnpm dep:refs --list-exports <file>`                     |

App 业务单测已退役，不新增或恢复 App 业务单测 test/spec 或 `contract.test.ts`；保留 CLI、CUA、E2E、浏览器验收和工程门禁测试。工程 Vitest 为 engineering+drora 双显式清单：`pnpm test:engineering <文件>`（上游工程链，清单 `scripts/engineering-test-files.json`）与 `pnpm test:drora`（自研回归，清单 `scripts/drora-test-files.json`，串行隔离组走 `pnpm exec vitest run --project drora-fork-isolated`）；push 自动运行 `pnpm test:engineering:affected --scope push`（仅选择 engineering 项目），CLI/CUA 使用各包独立入口（node:test 保留集 `pnpm test:unit:node`、CLI 全包 `pnpm test:upstream-cli`），不默认全量。范围见 [测试规格](docs/testing/unit-test-quality.md)，推送合同见 [pre-push 说明](docs/testing/pre-push-hook.md)。

测试入口以目标包当前的 `package.json` 和实际测试文件为准，不假定存在统一的单测或 E2E 命令。

CLI 的包与根侧包同属一个 pnpm workspace（与官方一致），`apps/drora-cli/` 下保留官方的嵌套 `pnpm-workspace.yaml`。`turbo`、`vitest`、`tsx` 这类只在仓库根 `node_modules/.bin` 有入口的命令，从仓库根经 `pnpm run`、`pnpm exec` 或 `pnpm --filter` 发起（如 `pnpm --filter drora-cli... build`、`pnpm --filter @drora/core exec vitest run <文件>`、`pnpm exec pnpm --dir apps/drora-cli typecheck`）：pnpm 从 `apps/drora-cli` 目录内发起命令时把它当 workspace 根，PATH 里没有仓库根的 `.bin`，直接 `pnpm --dir apps/drora-cli …` 调用这类命令会找不到（如 `pnpm --dir apps/drora-cli exec turbo --version`）；`tsc`、`oxlint`、`oxfmt` 在它自己的 `.bin` 里，不受影响。安装只在仓库根执行，不在 `apps/drora-cli` 目录内执行 `pnpm install`（那份嵌套锁是官方的遗留物，见 `specs/drora-divergence-ledger.md` 台账 113）。

- `packages/desktop`：Electron main、host、renderer。
- `packages/web`、`packages/server`：Web 客户端与服务端。
- `packages/ui`：共享 React 组件、hooks 与 Zustand store。
- `packages/services`：业务服务；`packages/rpc`：RPC 框架。
- `packages/shared`：共享协议与类型；`packages/client`：Agent 客户端 SDK。
- `apps/drora-cli`：Agent CLI 与运行时。
- `CONTEXT.md`：插件商店领域词汇；修改相关 UI 前阅读。
- `DESIGN.md`：UI 设计规范；修改 UI 前阅读。

## 实现与验证

- 代码改动使用 `.agents/skills/architecture-governance/SKILL.md`，先运行架构检查，再读取目标模块的受控上下文。
- 避免重复状态和多条写入路径。明确唯一所有者、接口、依赖方向、事件顺序与幂等边界，不能用超时掩盖同步问题。
- App 行为改动先更新 spec，确定 E2E、浏览器验收或可重复运行时场景；交互改动先维护 E2E 再改实现。工程工具、CLI/CUA 先补其回归测试。实际执行必要验证，未执行或环境受限时如实说明。
- 修复 bug 时用中文注释说明原因和修复依据。发现设计缺陷时先与用户对齐，不不断增加兜底分支。
- PR 描述须说明背景、设计意图与修改前后行为；包含 bugfix 时逐项说明触发场景、根因证据、修复机制及回归验证，并尽量关联已有工单链接。未确认的根因或引入提交如实标注，不根据模块或时间接近推断归因。
- 涉及状态、时序、远端或异步同步的方案，用图展示所有者及事件顺序。
- 必须执行 `pnpm typecheck` 和 `pnpm lint`，报告真实结果，不将已有失败写成通过。
- 修改 React 组件或 hooks 后，必须运行 `pnpm lint`（Oxlint），检查 `react/exhaustive-deps` 和 `react/rules-of-hooks`。复核本次改动新增及相关的缺失、多余、不稳定依赖与调用位置诊断，不能因仅告警或退出码为 0 就忽略，也不机械补齐整个对象依赖或禁用规则。被根配置忽略的文件须按 [React Hooks 检查](docs/testing/react-hooks-lint.md) 补做专项扫描；渲染问题仍须运行时验证。
- 使用异步文件和网络 IO；跨包导入使用公开入口，遵守现有路径别名。
- 禁止 UI 直接调用 Repo、Service 引用 Runtime 具体实现、跨域导入实现细节及循环依赖。

## 上游对齐与模块化扩展

本仓库是官方 ZCode 的复原与改名版（改名规则与豁免区见 `specs/drora-rename.md`）。官方上游（zai-org/ZCode 与 3.14.x 发行 bundle）仍在演进，新增功能必须以"模块化、可跟踪"的方式叠加，保证后续从官方获得更新时成本可控：

- **官方实现优先**：上游已覆盖的自研功能迁到官方契约、状态所有者与执行路径，移除重复实现；仅品牌、发行或部署差异通过端口装配。尚未覆盖的需求保留独立扩展，在 spec 记录差异与替换条件。覆盖判断包括持久化、权限、取消/恢复、身份隔离及平台能力，不能只凭 UI 或功能名称替换。当前取舍见 `specs/upstream-v3.15.1-migration.md`；冻结还原资产仍遵守下述证据规则。
- **还原代码与自研代码物理隔离**：官方对齐的实现集中放在还原目录（文件头带 `还原自发行 bundle` 注释、`upstream/` 切段资产、插件 seed、`runtime/` 官方二进制），并在 `.oxlintrc.json` 的 `ignorePatterns` 登记。新增功能一律放新文件/新模块，通过 ports、服务注册或协议方法接入现有链路；禁止把新逻辑写进还原文件，禁止让还原文件 import 自研实现。
- **契约键单一出处**：跨进程/跨包的契约字面量（env 键、`_meta` 键、`Symbol.for` 注册表键、wire 协议字段、持久化键前缀）只能在 shared/contracts 的常量区定义一次，生产方与消费方引用同一常量。改名任何一侧前先全链 grep 生产与消费，避免出现"同一函数内两个命名空间"式的撕裂。
- **直接修改还原文件仅限修复还原错误**：修改时必须附原版 bundle 证据（文件 + 字节偏移 + 片段），并在对应 spec 记录；禁止顺手重构、顺手改名或把还原稿未实现的上游能力就地补写。
- **上游更新跟踪**：同步上游新版本或新提交时，先跑 `node scripts/check-bundle-key-parity.mjs <原版bundle> <本仓bundle>` 做字面量族集合差分（env 键、`_meta` 键、权限键、诊断码），再对还原目录做文件级 diff；按模块逐个消化，不做大范围混排改动。退出码非 0 即存在待甄别的原版独有字面量。
- **还原代码的验证单位是逐常量、逐字段集、逐拒绝文案、逐阈值**，而不是逐函数逻辑——还原稿的逻辑可能与原版等价但常量/键名/文案带错，必须对原版 bundle 反汇编片段二次校验。
- 与官方行为有意分歧的能力（裁剪、重构、自研替代），必须在 `specs/` 留下决策记录与对照说明，使后续审查与上游同步时能区分"缺口"与"有意分歧"。

## UI 与平台边界

- 遵守 `DESIGN.md`，复用已有组件，兼顾桌面与手机 Web 的布局、交互、主题和国际化。
- 组件通过 `packages/ui/src/hooks/` 访问服务；平台操作通过 `IPlatformService`（`packages/shared/src/platform.ts`），不直接调用 `window.zcode`。
- 通过依赖注入处理 Desktop、Web、本地和远程环境的差异，并兼顾 Windows、macOS 和 Linux。
- Zustand 状态位于 `packages/ui/src/store/`。广播同步的主题、语言等字段需要防止回环；UI 局部状态不应被误当作服务端事实。
- hooks 中含 JSX 的文件使用 `.tsx`。

## 进程、协议与远程控制

- Desktop app 通过 stdio 与 Agent 通信。协议改动同步更新 `packages/shared/src/drora-protocol/index.ts`，提供严格类型与运行时校验。
- Main 负责窗口、原生操作、进程调度和消息转发，不承载 task/session 业务状态。
- 每个窗口使用一个 window-scoped Local Host；本地 workspace 共享该 Host。远程 workspace 由窗口内的连接注册表管理，不另建 Desktop Remote Host。
- 手机远控连接桌面已有 Host attachment，复用会话运行时；不为手机另起 Agent、Local Host 或远程会话。
- Desktop 的 `desktop-continuous` 实时链路与手机的 `web-remote-replayable` 恢复链路必须明确区分。修改 stream、snapshot、queue 或重连时，同时验证两种语义。
- 外部 relay 与 Main 只做鉴权、配对、心跳、转发及 attachment 调度，不保存任务队列、快照等业务状态。
- 已接受的 busy/running 输入由 CLI/runtime `CommandInbox` 串行 admission；Renderer 只保留未提交草稿与 pending optimistic overlay，Host owner/lease 负责路由。
- 保留 owner/lease、跨 Host 路由和 stale run 防护，不能仅根据单一路径删除边界判断。

## Workspace Identity

- `workspaceIdentity` 用于身份隔离，`workspacePath` 用于文件操作、命令 cwd、Git 和路径展示。
- 身份 key 统一为 `workspaceIdentity?.trim() || workspacePath`，适用于去重、绑定、缓存、队列、持久化和请求关联。
- 远程链路贯穿传递 `workspaceIdentity` 与 `remoteSessionId`，不得仅按路径匹配。
- 新接口保留本地路径 fallback；远程 identity 复用现有构造和解析工具，不在业务代码中手写格式。

## 日志

- UI 使用 `packages/ui/src/logger.ts`，不直接使用 `console.log` 或 `window.zcode?.log`。
- Agent/session/runtime 相关服务日志使用 `createServiceLogger(scope)`（`packages/services/src/logger/serviceLogger.ts`）。
- `debug` 用于协议原始数据、流式 chunk 和逐条工具更新等高频诊断，生产环境不落盘。
- `info` 用于进程和会话生命周期、权限结果、一次性初始化等生产可用事件。
- `warn` 用于可恢复异常；`error` 用于崩溃、握手失败、鉴权丢失等不可恢复错误。
- 不在日志、示例或提交中写入凭据、真实用户数据和内部服务地址。
