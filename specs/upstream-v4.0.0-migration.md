# ZCode v4.0.0 合并方案与保真合同

## 1. 范围与总方针

- 基线 `fec975905`（v3.18.2），目标 `a4b444514`（v4.0.0），集成底稿 `e11a32ef4a6ee7cc336d0cabaf3507aaaad0928e`。S0 交付工程脚本、差分和裁定，产品合并自 S1 开始。
- 按 2026-11-26 裁定跟随官方实现。还原区依据官方发行证据逐字对账，已登记的 Drora 接线按职责块保留。共享文件以变换目标为底，逐 hunk 重放接线；整机覆盖与全局 `-X theirs` 均禁用。主动删掉的产品面按现有效裁定保留删除态。
- 生成物按最终依赖图和集成树重跑，锁文件、通知、许可证清单、架构快照人工核对生成差异。工作树、暂存区和提交由当前段驱动按顺序推进。

## 2. 增量画像

单个上游整包同步提交，勘察为新增 690、修改 1404、删除 15、改名 100，共 2209 条；改名两端展开后触达 2309 路径。分类、改名源端、冲突、保护区与段规则见 [差分清单](../docs/upstream-v4.0.0-diff-2026-11-26/01-merge-inventory.md)、[差距清单](../docs/upstream-v4.0.0-diff-2026-11-26/02-gap-list.md) 和 [切段规则](../docs/upstream-v4.0.0-diff-2026-11-26/03-segment-rules.json)。勘察依据为 `out/upstream-v4/survey-report.md` §五、六、九、十。

## 3. 切段分配与缝合仲裁

采纳候选 03 的最长前缀规则，例外先于段前缀。S9 的六件 `packages/zcode-cua/` 均为 `cua-limited`，放在 S4 之前。S4 的 `sea-cua-runtime-assets.mjs` 前向导入新根脚本 `scripts/native-binary-archs.mjs`，该脚本经例外归 S4。

| 责任块 | 执行段 | 缝合仲裁 |
| --- | --- | --- |
| 官方通道与凭据库 | S1、S5 | S1 保住 `officialChannelAliases` 转发与 auto→build 投影。ClientConfig 白名单及 reset 顺序与 Main 启动联审。 |
| Design 0.8.0 清单、visual-judge 下架 | S1、S3、S4、S5 | S1 保持 Design 0.7.2 远端清单与当前 seed 一致。S3 插件升版时同步远端必需路径和 bootstrap 的 Design 定义块，S4/S5 核对 SEA 与 desktop prepare。Office 插件清单继续按段落位。design-resources 逐字留存。 |
| CUA 装配 | S9、S4、S5 | S9 满足 S4 宿主静态导入，S4 验证 SEA 使用本仓真实 addon，S5 核对桌面 staging；宿主禁止整文件覆盖，桥接键、冻结符号、精细 lint 豁免逐项对账。 |
| 治理与依赖 | S1、S4、S5、S6、S8 | 各段随模块登记对应 `architecture-policy.yaml` hunk，S8 按 id 去重。S1 同步根锁中 `packages/drora-server-cli` 的 `tar@7.5.13` importer。S4 收敛独立 CLI 锁，S5 的 desktop `tar`、S6 的 roving-focus 各自收敛并登记共享锁责任块。 |
| Drora 共享接线 | S1、S4、S5、S6、S8 | 保留自研 relay、语音、宠物、Persona、Team、插件 UI、知识引文和 Obsidian 插件接线。P7 已抽离的 Vault 本体与旧侧栏入口保持缺席。官方语音按钮及快捷键共用互斥条件，默认可见性沿台账 44。 |
| 重排与生成物 | S7、S8 | 100 对改名核两端；E2E auth-gate 先迁 14 行守卫再删旧路径。测试清单去旧路径和退役测试，停用旧清单生成器。能力图、用例目录与矩阵取并集。 |

```mermaid
flowchart LR
  S0 --> S1 --> S2 --> S3 --> S9 --> S4 --> S5 --> S6 --> S7 --> S8 --> FINAL[终段]
  S9 -.真实 broker 导出.-> S4
  S1 -.契约和通道.-> S5
  S5 -.平台桥.-> S6
```

### S0 初次预演统计

| 段 | 总数 | 取上游 | 新增 | 干净合并 | 冲突 | 删除 | 删除决策 | 保护区决策 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | 138 | 83 | 22 | 20 | 13 | 0 | 0 | 0 |
| S2 | 5 | 3 | 0 | 1 | 0 | 1 | 0 | 0 |
| S3 | 89 | 14 | 73 | 1 | 0 | 1 | 0 | 0 |
| S9 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 6 |
| S4 | 855 | 533 | 185 | 103 | 17 | 11 | 1 | 5 |
| S5 | 69 | 25 | 24 | 16 | 4 | 0 | 0 | 0 |
| S6 | 160 | 103 | 15 | 25 | 15 | 2 | 0 | 0 |
| S7 | 755 | 267 | 380 | 7 | 2 | 98 | 1 | 0 |
| S8 | 232 | 120 | 89 | 12 | 7 | 0 | 0 | 4 |
| 合计 | 2309 | 1148 | 788 | 185 | 58 | 113 | 2 | 15 |

## 4. 切段执行表与段门

| 段 | 范围及关键动作 | 段门 |
| --- | --- | --- |
| S0 | 引擎先补回归，登记三项裁定，生成变换树和差分三件套 | 双树文件数、黄金校验、2309 路径全覆盖、无漏目标的初次预演及 Node 回归硬门。 |
| S1 | shared/services/rpc/server/client/drora-server-cli/session-control/provider-node。逐块重放协议、桥和装配，随 server-cli 同步根锁。 | 以干净环境的根锁 frozen 安装验证 server-cli importer，频道键扫描块数非零且无块内重复、官方别名可达、`pnpm typecheck`、`pnpm lint`、`pnpm test:drora`、架构检查。 |
| S2 | Session Control 的导航桥与规则例外。 | session-control 包 typecheck 与 Vitest、导航 IPC 零残留。 |
| S3 | design-plugin 0.8.0 与候选规则内的扩展接线；保全逐字设计资源，同段修复两件既有 hook 可执行位漂移。 | design-plugin 包测试，Win32 用例适配复验，抽检设计资源哈希，S3 提交的两个 hook 均为 Git mode 100755。 |
| S9 | CUA SDK 六件逐案，只加 D1 契约和真实实现。 | SDK build、`tsc -p packages/zcode-cua --noEmit`、SDK test、四导出解析、包名与 Helper 五常量核对。 |
| S4 | CLI、捆绑插件与根 native-binary-archs 脚本。逐块处理 create-app、CUA 宿主、seed、锁与 0026 迁移。 | 独立 CLI 锁 frozen 复验，CLI 四包 tsc 与 CLI typecheck，`pnpm test:upstream-cli`、`pnpm test:unit:node`，台账 24 两条 skip 复测，SQLite schema 契约对账。 |
| S5 | 桌面本体与 Windows runtime-host。Main、Host、平台桥及 D2 归档资源接线。 | 根锁随段收敛、desktop 各 tsconfig、typecheck、更新器五项 smoke、导航 IPC 检查。S5 的预装 shim 与 fault-server 由 S7 入位后回验。复核台账 40#7 保持缺席。 |
| S6 | UI、i18n 和 Composer 互斥，保留自研共享接线。 | 依赖随段收敛、UI typecheck、en/zh 键差为零、ja/ko/ru D9 死键复扫、`pnpm test:drora`、Oxlint 两项 React Hooks 规则。 |
| S7 | 测试与 E2E 路径批次。三件预装测试和所需夹具同批落位。清单迁移，`prepareAgentNodeBundle.test.ts` 从两清单摘除；桌面 E2E 并发值只接受未设、空白或 1。 | 四件套定向工程测试、预装三件套通过并回填 S5、desktop `typecheck:e2e`、旧路径清零、改名两端对账。 |
| S8 | 文档、根配置、Web 和生成物，锁及架构快照重生。 | frozen install、typecheck、lint、`pnpm test:architecture`、架构检查、许可证、陈旧术语、`pnpm verify:pre-push`。 |
| 终段 | 处理终态差异并记录目标提交为第二父。 | 预演机械残留及未触碰差异（扣逐条台账白名单）归零，黄金终验并复核两个 design hook 的 Git mode。祖先记录后核 `HEAD^2` 为目标且 `HEAD^1` 到 `HEAD` 树相同；成对发行 bundle 跑字面量族差分。 |

段落地顺序为 `preview → 决策 → apply → conflicts → 人工解决与段门 → finish`。驱动读 `out/upstream-v4/run/config.env`，按当前 HEAD 隔离预演和应用报告。决策文件为 `$RUN/decisions/<段号>.json`。`preview` 与 `apply` 要求干净工作树，`conflicts` 列出 apply 的冲突路径。apply 先校验决策值、归属、齐备性；finish 阻止冲突标记及未登记段外路径，记录上游原有空白差。跨段 hunk 按本规格登记，再将精确路径写入 `$RUN/allowlists/<段号>.txt`；清单同时覆盖删除端。根 typecheck、lint 及架构门按段实测，前向断链按责任块记录。

- **S4 Responses 加密推理**：继续使用 v4 的 `store: false` 和 Option Map。当前 AI SDK 会按模型名自动请求 `reasoning.encrypted_content`，因此在 Option Map 后、请求捕获与签名前检查实际请求体。映射结果没有 `reasoning` 对象时移除这一项，保留其他 include。生成和流式请求共用这条边界。

- **S4 测试构建前置**：CLI 包自带的 Node 测试读取 `@drora/cli` 产物，SEA 闭包测试还需根工作区的 `@drora/session-control`、`@drora/model-option-map` 构建。官方 seed 测试读取 browser-use、node-repl-host、四个 Office 内容包、站点插件和 Obsidian 的构建产物。CLI 专属测试显式依赖 OpenTUI，React 版本跟随 v4 TUI 的 `19.2.5`，保证测试 renderer 和 TUI 共用同一 React peer。锁文件由 CLI 独立工作区重新生成并做 frozen 复验。

- **S1 根锁**：将 `pnpm-lock.yaml` 加入 S1 的段外责任路径。锁更新须包含 `packages/drora-server-cli` 对 `tar@7.5.13` 的 importer 项。用干净环境执行根 `pnpm install --frozen-lockfile`，并验证 `stageArchives.ts` 的打包依赖可解析。已有 hoist 命中不能代替 frozen 安装验收。
- **S1 客户端配置**：`parseClientConfigResponse` 解析出 `snapshot` 与 `refreshIntervalMs`，配置服务继续独占缓存并通过 `getSnapshot()` 交付快照。Start Plan 桌面 Host 从 `snapshot.captcha` 读取配置，完整且启用的配置可用，缺失、不完整或关闭时归一为 `null`。验收覆盖这两类结果，并确认草稿模型迁移规则和刷新间隔能随同一响应解析。
- **S1 前向依赖**：提前落位 S5 的两条 Window Host 接线及 S6 的共享契约消费块。批量归档预检按来源分组，保持逐项结果和旧 Source 兼容。桌面侧栏只经桌面 attachment 上报顺序，手机仅从 Host 内存投影读取。保留旧摘要面板与后台工作入口的测试 ID，待 S6/S7 消费方迁完后复查并删去零引用项。Design 清单回归比较远端、bootstrap 和随包文件，S3 升版时三处同批更新。
- **S1 CLI 契约兼容**：提前补入 S4 的会话偏好缺省值。旧 Host 或无 Host 时关闭总量提醒并默认让 Agent 在后台运行，沿用 v4.0.0 契约。
- **S1 运行时偏好响应**：新版 CLI 在同一有序连接上先发送 `runtime/preferences-v2` 通知，再发原有 `session/requestRuntimePreferences` 请求。旧 Host 忽略该通知，照常应答。新版 Host 以当前 CLI 连接为能力所有者，本机和外部 authority 共用发送门控，只有收到声明才发送总量提醒及后台运行两个字段。无声明时旧 CLI 的严格 schema 继续接受响应。Persona 许可仍由独立能力判定，重连重新声明。验收覆盖两种 authority、旧版严格解析和新版非默认值透传。
- **S1 测试范围**：状态面板 E2E 保留 S0 版本，S7 直接采用上游版本。PDF CMaps 临时路径修复单独提交。

```mermaid
flowchart LR
  CLI[当前 CLI 连接] -->|先声明能力，再请求偏好| Preferences[Host 偏好发送门控]
  Authority[本机或外部偏好源] --> Preferences
  Preferences -->|按当前连接投影| CLI
  Desktop[桌面 attachment] --> Controller[窗口 Controller]
  Controller -->|按来源批量预检| Source[Local 或 Remote Source]
  Controller -->|侧栏顺序| Host[Window Host 内存投影]
  Host -->|readTree 与 state:projects| Mobile[手机 attachment]
```

- **S3 Design 清单**：升版时将 `packages/server/src/remote/droraAgentOfficialPluginAssets.ts` 和 `apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.ts` 登记为 S3 段外责任，只迁移 Design 0.8.0 所需块。运行 `packages/server/test/remoteOfficialPluginAssets.test.ts` 定向回归。
- **S3 hook mode**：两个文件在上游增量以外，将 `apps/drora-cli/packages/design-plugin/hooks/design-rules` 与 `apps/drora-cli/packages/design-plugin/hooks/run-hook.cmd` 加入 S3 的段外责任路径并在该段修正可执行位。S3 提交后及终段均用下方黄金命令硬验 Git mode，再进入下一段。
- **S6 段外责任与 S5→S7 前向断链预落**：`packages/desktop/test/bundledNpmAssets.test.ts` 原归 S7（`take-theirs`，本仓相对基线零改动），同时登记在 `scripts/drora-test-files.json` 与 `scripts/engineering-test-files.json`；S5 已更新被测脚本 `packages/desktop/scripts/bundled-npm-assets.mjs`（新增 `patchNpmRunScriptWindowsHide` 读取 `node_modules/@npmcli/run-script/lib/make-spawn-args.js`），旧测试夹具不含该文件，导致 S6 段门 `pnpm test:drora` 触发 S5→S7 前向断链（3 用例 ENOENT）。S6 逐字节预落 `theirs-transformed` 版本并登记至 `allowlists/S6.txt`，保持落位不回退（回退将令该测试在 S7 落位前持续变红；S7 对该路径重放 `take-theirs` 幂等）。同批登记的其余 S6 段外路径：`architecture-policy.yaml`（S6 UI 模块与例外 hunk）、`packages/ui/src/conversation-share-interaction/module.ts`（同步 `conversationSharePreflightCache.ts` 公开入口消除 `manifest-policy-mismatch`）、`pnpm-lock.yaml`（`@radix-ui/react-roving-focus` 根锁收敛）、`packages/ui/src/v4/RemoteConversationTimeline.tsx` 及四件消费状态面板的 Drora 自研测试（`packages/ui/test/teamSessionPaneCardRouting.test.ts`、`packages/ui/test/teamStatusPanelHalt.test.tsx`、`packages/ui/test/teamStatusPanelOpenTarget.test.ts`、`packages/mobile-web/test/remoteFrame.test.ts`，适配上游 v4.0.0 状态胶囊行 `ComposerStatusRow` / `StatusCapsule` 形态）与本规格文件。
- **S7 回验 S5**：三件测试及 fault-server helper 和夹具留在 S7。S7 同步工程测试清单，按段外责任路径登记对应清单。执行下方定向测试，将结果回填 S5。S5 收口时该组状态为待 S7 回验，S7 门须确认通过。
- **S8 架构快照**：在 S8 apply 前记录当前提交为 `S8_HEAD`。apply 后解决其余冲突，仅暂存快照以外已核对的 S8 变更，再运行下方命令，直接覆盖工作树里的快照冲突结果。生成器用 `--previous-ref "$S8_HEAD"` 从 Git 读取上一代 JSON，以暂存区作为集成结果。 `--segment-base` 为 S0 前的集成提交，只用于计算本轮新增，`--tree` 用于以指定提交树代替 index 做审计。首次运行可省略 `--write` 预演，结果核对后再显式写入，最后由 finish 暂存生成物。

```bash
# S3 收口后及终段，在集成工作区执行
node scripts/upstream/golden-compare.mjs --tree "$RUN/theirs-transformed" --ours-ref HEAD \
  --require-executable apps/drora-cli/packages/design-plugin/hooks/design-rules \
  --require-executable apps/drora-cli/packages/design-plugin/hooks/run-hook.cmd

# S7 回验 S5
pnpm test:engineering packages/desktop/test/preinstalledEntryShim.test.ts packages/desktop/test/preinstalledEntryShimBuild.test.ts packages/desktop/test/preinstalledToolsFaultServer.test.ts

# S8 已暂存审过的变更后重生成
node scripts/upstream/regenerate-architecture-snapshot.mjs --upstream "$TARGET" \
  --segment-base "$OURS" --previous-ref "$S8_HEAD" --write
```

快照的 introduced 结转旧条目并吸纳已入快照的本轮段新增。官方 `historicalFiles` 独立于 `files`，两表可重叠。目标快照分别有 5921 条和 5776 条，交集 3744 条。历史准入要求 mode/blob 同时匹配暂存区与工作区。迁移时以目标清单的官方历史路径为种子，核对原始 mode/blob，经改名后仅冻结精确匹配的集成内容。仍精确匹配的既有历史条目允许结转。

## 5. 裁定表

| 编号 | 2026-11-26 裁定 | 落点 |
| --- | --- | --- |
| D1 | 上游开源 CUA SDK 0.6.6 的进程内入口是不可用占位。保留本仓 CUA 包形态与真实引擎，只补 `./broker/in-process`、`BROKER_SOCKET_ENV`、`IN_PROCESS_BROKER_SOCKET`、`mintBrokerSocketPath`。官方 4.0.0 的 `/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js` 包含 `inProcessBroker.js` 与真实 `startInProcessComputerUseBroker`，首次命中的字节偏移分别为 4990334 和 4990500，不可用错误文案零命中。S9 还原时逐片段对账。 | S9 还原、S4 接线。保 Helper 五身份常量、`@drora/drora-cua` 与 `zcode.node-repl.computer-use-bridge`；`test/availability.test.ts` 和已退役 stdio 面保持缺席。**2026-11-27 收窄**：只落契约与端口，不移植引擎——`startInProcessComputerUseBroker` 落成未注册即失败关闭的引擎端口；上游的 `test/availability.test.ts`（测占位包报告不可用）继续缺席，登记为有意分歧（台账 66）。S9 提交 `88c95bfc8`。 |
| D2 | 预装 Python、LibreOffice、qpdf、pandoc、poppler 直接使用官方 CDN 归档。规则 0 钉对象路径和六类归档身份，开源树无制作链。 | S0 转换器占位，S4/S5/S8 对账消费端；归档下载与运行验收在产品段。 |
| D3 | CLI 根包版本升 `0.18.0`，沿 `b3e44cb2a` 起已跟随的官方版本线。 | S0 台账 1，S4 修改包清单。 |

## 6. 契约字面量对账框架

逐段补原文字面量、变换后字面量、生产者与消费者 file:line、命中数、字面量单一出处和处置证据。

| 族 | 示例或已知锚点 | 责任段 |
| --- | --- | --- |
| 频道与 IPC | `zcode-*` 官方别名；导航 IPC 转为 `drora:app-control-navigation`。 | S1、S2、S5 |
| env、Symbol.for、_meta | CUA 桥 `ZCODE_CUA_*`、`ZCODE_HOME`、`zcode.node-repl.computer-use-bridge` 与 `com.zcode/*` 逐键核生产消费；E2E 并发变量收紧。 | S1、S4、S5、S7 |
| 方法、权限与持久化 | remoteWorkspaceTrustIdentity、协议 v4 双出处、权限键、诊断码与迁移 `0026_dwf_run_parent_session_index`。 | S1、S2、S4 |
| CDN 与磁盘 | 规则 0 的预装对象路径及六类归档身份、studio/CDN 域名、图标与内建配置对象。 | S0、S4、S5、S8 |

## 7. 风险排序

1. S9→S4 的真实 broker 与 SEA addon 资产是前置阻塞，连同冻结桥和身份值核对。
2. S1/S4/S5/S6 共享热点可能丢 Persona、Team、语音、宠物、知识引文和远控装配，按责任块逐处核对。主检出勘察时 26 条在途同路径（15 THREE-WAY、11 FAST-FORWARD）在基线之外，合回前逐件核对；main 前进须重算 OURS。
3. 跨段锁、架构模块登记和快照可能让段门失真。两件既有 100755 漂移（design-rules、run-hook.cmd）由产品段对照修正；本轮上游增量无可执行路径改动。
4. 仅有两个删除端存在本地分叉。S4 的 Linux credential fallback 按上游续测的 Win32 守卫处置，S7 的 auth-gate 保留本仓守卫。官方桶的既有实现误改属于待修实现。

## 8. 验收标准

- S0 变换文件数为 18680/19355，映射碰撞和漏分配为零。黄金残差与旧占位版可能不同，登记实测差异。初次预演固定 OURS，完成后对照 TSV、规则和改名两端。
- apply 的 dry 只写报告，非法或欠缺的必需决策在应用前拒绝，error 报告返回非零。重复键和导航段门异常必须可见。
- 后续产品段记录保护区、段门、回归和实际发行验证。官方 bundle 可从本机 4.0.0 发行物取证，Drora 侧须由集成完成后构建。

## 9. 实施记录

| 段 | 实测及证据 |
| --- | --- |
| S0 | Node v24.14.0、pnpm 10.33.2。两棵变换树 18680/19355 文件。黄金校验 SAME 17520、DIFF 1153、UPSTREAM-ONLY 7、DRORA-ONLY 7643。比勘察占位版少 6 个 SAME，多 6 个 DIFF。黄金对照固定 OURS，含当时已提交的两个空文件。初次预演 stderr 0 行，覆盖 2309，漏分段和映射碰撞均为 0，rename 100 对。差分三件套、计数摘要与覆盖脚本留档。两棵树各 25 个 100755 文件逐一核对通过。Node 回归 35/35，Lint 退出 0，架构检查 0 违规。根 typecheck 在保留已装依赖和 CLI 导出产物的系统临时副本中退出 0，编译产物留在副本。 |
| S1 | 提交 `8d5dd3e68`（153 文件，+7051/−1304）与独立复核修复 `bd2c2e10c`；PDF 用例修复单独提交 `4d2d149e8`。13 个冲突文件 22 块逐块裁决，四块按规则定：`runtimeEnv.ts` 的 broker socket 键值保 `ZCODE_` 前缀（台账 53）、`clientConfig` 以 v4 结构为底接回 Start Plan captcha、`feedbackLogArchive` 以 v4 为准接回 Windows `isSameStatDevice`、`stageArchives` 跟 v4。15 个段外路径登记在 `allowlists/S1.txt`（bootstrap server-operations、architecture-policy、desktop host 两件、两个桌面测试、UI 五件、根锁、迁移规格）。段门：根锁 frozen 安装、`pnpm typecheck`、`pnpm lint`、架构检查、`pnpm test:drora`（303 文件 2165 用例）、官方频道别名可达性检查全部通过。独立复核（gpt-6.2-astra）提出 3 条必须修复并已在 `bd2c2e10c` 落实：Host 向旧 CLI 无条件发送两个新增偏好字段会让旧 CLI 拒收，改为 CLI 先发 `runtime/preferences-v2` 通知、Host 只向声明过的连接发送；撤回对 S7 将删测试函数的提前修改；撤出夹带的 macOS 测试修复。修复后由只读子代理再复核通过。 |
| S2 | 提交 `7736e205a`（6 文件，+93/−26）。Session Control 的导航桥与规则例外落位。段门：`pnpm --dir packages/session-control typecheck` 与 `test` 通过，导航 IPC 零残留。独立复核通过。施工与复核均由本工作流子代理完成（codex 当时撞用量上限）。 |
| S3 | 提交 `618705c3e`（93 文件，+3354/−516）。design-plugin 升 0.8.0；插件目录 465 件与上游逐字节相同，唯一不同是 `test/design-plugin.test.ts` 保留台账 39 的 Win32 适配。两个 hook（`design-rules`、`run-hook.cmd`）在本段改为 Git mode 100755，黄金命令硬验通过。段门：design-plugin 包测试（不含 `test/audit.test.ts`）通过。上游新带来的 `test/audit.test.ts`（无头 Chrome 渲染审查，45 条、单文件约 17 分钟）在并发负载下有时序抖动，不计入本地门：纯上游副本单跑 44 过 1 败（与另一套并发时的 120 秒超时伪影）、直接对同一夹具跑 `audit.mjs` 上游副本与合并副本 12/12 一致、合并树上单独运行 45/45；留 CI。独立复核通过。 |
| S9 | 提交 `88c95bfc8`（11 文件，+277/−3）与检查点追加 `d60592019`。D1 按 2026-11-27 收窄执行：只落契约与端口——`./broker/in-process` 子路径（两个接口与函数签名逐字取上游 `broker-in-process.d.ts`）、`./broker/socketPath` 再导出 `BROKER_SOCKET_ENV`/`IN_PROCESS_BROKER_SOCKET`/`mintBrokerSocketPath`、`startInProcessComputerUseBroker` 作为引擎端口（已注册透传，未注册以 `CuaHelperError("unavailable")` 失败关闭，文案取官方措辞）、版本 0.6.6、新回归 `test/in-process-broker-contract.mjs`；不移植引擎（台账 66）。段门：SDK build、`tsc -p packages/zcode-cua --noEmit`、SDK test、四个子路径导出解析、包名与 Helper 五常量核对通过。SDK 整包 `pnpm test` 在基线上就有 2 条红（`tool-surface-065` 引用已退役的 `src/mcp/server.ts`、`embedded-build-id` 需已构建的 Helper.app），不计新增。独立复核通过。 |
| S4 | 提交 `2e655698f`（867 文件，+62104/−10477）与独立复核修复 `6e0e311e1`（Agents Team 技能门补实时目录面，台账 69）。CLI 测试按「相对合并基线 `e11a32ef4` 不新增失败」验收：基线在独立工作树完整构建后实测失败集，合并后与之做差集（台账 68）。第 3 轮段门（复核修复后）：根 frozen 安装、`pnpm typecheck`、`pnpm lint`、架构检查、CLI frozen 安装、CLI typecheck、11 条前置构建、design-plugin 测试（不含 `audit.test.ts`）、`pnpm db:schema:check` 全部退出码 0；CLI 测试 18 个包里 16 个通过，adapters 4 败、core 1 败全是基线既有失败，与基线差集＝新增 0、消失 1；node 单测基线 6 败 → 1 败（新增 0、消失 5）。独立复核（gpt-6.2-astra）中途撞用量上限，它挂掉前的两条中间结论（技能门漏拦、台账记错）核实为真并已修，完整复核由只读子代理补做，遗留登记项见台账 68(n)。 |
| S5 | 提交 `16c6233cf`（70 文件）。冲突 4 件取并集、上游在前；段外责任 2 件；非上游改动 2 处（更新器冒烟夹具两处补丁、补回丢失的两个常量定义）；裁定 D5 的四个更新强推文件保持删除。段门与独立复核员实跑的门全部通过（typecheck、lint 0 错误、架构检查、`pnpm test:architecture` 62/62、desktop 三个 tsconfig）。未跑：预装 shim 与 fault-server 三件测试（留 S7 回验）、Windows 专属面、官方 CDN 归档真实下载、`pnpm test:drora` 全量、桌面 E2E、`pnpm verify:pre-push`。详见台账 70。 |
| S6 | 提交 `3136eb327`（165 文件，+8001/−4459；其中 121 件与上游变换树逐字节相同）与独立复核修复 `1a838c8d4`、`b292fa75f`。冲突 15 件；段外责任 9 件（含根锁收敛与 S7 的 `bundledNpmAssets.test.ts` 提前落位）；状态面板团队分区随上游改为胶囊；台账 44 的互斥门扩到上游新增的官方语音快捷键；i18n en/zh 键差 0、ja/ko/ru 死键 0。段门：根锁 frozen 安装、`pnpm typecheck`、`pnpm lint`、架构检查、`pnpm --dir packages/ui typecheck`、i18n 键差检查、`pnpm test:drora` 全部退出码 0；React Hooks 专项扫描无新增诊断。施工由 agy（gemini-4-neon-high）完成；独立复核第一轮（agy gemini-4-hydrogen-high）抓到手机 Web 的 node 单测断链，第二轮（子代理）要求补规格登记，终审通过。详见台账 71。 |
| S7 | 提交 `ffdfda5fd`（662 文件，+47945/−5096；codex gpt-6.2-sol 施工）与独立复核修复 `37135ade7`（工程测试清单补登记 4 个归 S8 的测试）。冲突 2 处：`conversation-session.ts` 与会话 E2E 覆盖矩阵取上游全文，并保留 Persona、Agents Team、语音三组本仓记录。96 对 E2E 改名的旧路径全部清零；远控登录门禁的 14 行 LAN／配对栈删除守卫迁入上游正式路径 `remote-control/authentication/web-remote-control-auth-gate.test.ts`，旧的 pending 路径删除。两份测试清单摘除退役的 `prepareAgentNodeBundle.test.ts`；段外责任 4 件。段门：根锁 frozen 安装、`pnpm typecheck`、`pnpm lint`、架构检查、`pnpm test:engineering`（预装三件套＋CDN 两件）、desktop `typecheck:e2e` 全部退出码 0——**S5 回验通过**：fault-server 10 项与 shim 构建 7 项通过，16 项 Windows 专属用例在 macOS 跳过。独立复核（codex gpt-6.2-astra）逐条核对段前预演的全部 755 条路径、96 对改名与 WDIO 并发解析函数，必须修复 1 条已落实。详见台账 72。 |
| S8 | 提交 `812fcf219`（237 文件，+24097/−5967；agy gemini-4-neon-high 施工）与独立复核修复 `dff354ac8`。冲突 8 件按规则裁决：`.oxlintrc.json` 保本仓精细豁免并吸收上游 3 条行数豁免；根 `package.json` 保本仓脚本入口并吸收上游 version 4.0.0、新脚本与 5 项 devDependencies；`architecture-policy.yaml` 以上游为底按 id 去重重建（149 个上游模块＋16 个本仓模块）。四件生成物 keep-ours 后重跑：根锁随依赖更新（frozen 复验通过），`THIRD-PARTY-NOTICES.md` 与 `third-party/inventory.json` 经 `node scripts/licenses.mjs notices` 重生成并通过 `licenses.mjs check`，历史遗留的 npm 锁 `package-lock.json` 同步上游版本号。架构快照由 `regenerate-architecture-snapshot.mjs --write` 以暂存区为集成结果重生成。规则 0 既有违例修回官方形态（`.env.example` 与 5 篇 docs）。`docs/model-tool-call-validation.md` 取上游全文并补回台账 68(a) 的小节。段门：frozen 安装、typecheck、lint、架构检查、`pnpm test:architecture`、`pnpm docs:stale-phrases:check` 全部退出码 0。独立复核（agy gemini-4-hydrogen-high）抓到一处高危回归：`.gitattributes` 被整文件取上游，丢了本仓 10 组 LF／字节校验规则——已恢复，检查点又补上遗漏的 1 条上游规则。施工中根依赖安装受阻一次（施工员把 `needInstall` 写成说明文字，编排脚本未识别），由主会话装好依赖后接续。详见台账 73。 |
| 终段 | 终验 15 道门，2026-11-28 首轮：根锁与 CLI 锁 frozen 安装、`pnpm typecheck`、`pnpm lint`、架构检查、`pnpm test:architecture`、`pnpm test:drora`、11 条 CLI 前置构建、CLI 测试 18 个包与基线差集、design-plugin 测试（不含 `audit.test.ts`）、node 单测与基线差集、`pnpm db:schema:check`、`pnpm docs:stale-phrases:check`、`pnpm verify:pre-push`、合并引擎回归 42 条。13 道通过；未过的两道经查都不是合并引入的回归：CLI 差集多出的 1 条是合并前基线同率的负载敏感用例，`verify:pre-push` 红在 S9 的新文件 `packages/zcode-cua/broker/in-process.js` 缺一条架构策略登记（台账 74）。终态预演：从未触碰且仍与上游不同的路径 0 条；从未触碰的机械残留 1 条，即裁定 D1 有意不落的 `packages/zcode-cua/test/availability.test.ts`，扣除逐条台账白名单后为 0。黄金校验 SAME 18196、DIFF 1152、UPSTREAM-ONLY 7、DRORA-ONLY 7659（较 S0 多 676 件与上游逐字节一致），两个 design hook 的可执行位硬验通过。检查点提交后门按新树重跑，再做零内容祖先合并与四条断言（第二父是目标提交、第一父是合并前的集成分支、合并前后树相同、目标提交是 HEAD 祖先），结果记入工作流的最终报告。 |

S0 独立复核修订确认了 S1 根锁责任、S3 两件 hook 的 Git mode 硬门、S7 对 S5 的回验和 S8 的段前快照来源。新增回归在旧引擎上复现了 5 个失败场景，修订后指定 Node 硬门 39/39。以实际三棵树复现 165 块快照冲突，并在临时目录完成只读预演与显式重生成。重算的 01 清单和黄金摘要与已存档版本逐字节一致，初次预演的 2309 条结局一致。S3 mode 门已确认会拒绝当前两件 100644 hook。

**过程与遗留（2026-11-28 登记）**

- apply 之后中断的恢复（S5、S6 各发生一次）：`preview` 与 `apply` 都要求干净工作树，已应用的段不能再预演，从中断点接续——仍有冲突标记的继续解，已解的逐件对照三棵树复核后沿用；段外路径在 `finish` 前补进 `allowlists/<段号>.txt`。预演被引擎缺口中止（已落位的含 NUL 字节文件）时先修引擎并单独提交（`896c4389f`），再从预演重跑。
- 施工与复核引擎：codex 额度两次到顶。S1、S4、S7 由 codex 施工与独立复核（gpt-6.2-sol／gpt-6.2-astra）；S2、S3、S9、S5 由工作流子代理完成；S6、S8 由 agy（Gemini 4）施工，S8 的独立复核由 agy 完成，S6 的复核先 agy 后子代理；S0 没有第二模型复核。各段的段外清单与段门实测见台账 66–74。
- 编号对照：本规格第 5 节的 D1–D3 是迁移裁定编号，与勘察报告里的分组编号 D1–D10 以及其它规格的 D 编号不是同一套，引用时以规格名限定。
- 段规则有两份同内容副本：入库的 `docs/upstream-v4.0.0-diff-2026-11-26/03-segment-rules.json` 与运行时 `out/upstream-v4/run/03-segment-rules.json`，下次同步前合并为一处。
- SEA 的 CUA addon 资产沿用本仓既有形态（`apps/drora-cli/packages/cli/scripts/sea-cua-runtime-assets.mjs`，只内置 darwin-arm64 与 win-x64 的自建 addon，其余目标明确拒绝），v4.0.0 未改变这一现状。
- CLI 测试与 node 单测的验收口径是「相对合并基线不新增失败」；基线失败集、差集工具与负载敏感用例登记留档在集成工作区 `out/upstream-v4/gates/`（不入库），口径与既有失败见台账 68、74。
- 合并落地后暴露的本仓既有缺陷（官网构建）：`packages/ui/src/v4/ConversationTurnGroup.tsx` 轮级分组根节点上的 E2E 诊断属性原先直接读 `import.meta.env.VITE_DRORA_E2E_STORE_BRIDGE`，没走 `shouldExposeE2EStoreBridge()`。官网（Next/webpack）构建把 `import.meta.env` 替换成 undefined，浏览器里一渲染轮级分组就 TypeError；v4.0.0 的时间线改动后，官网首页演示图的静态渲染也会走到该组件，`Deploy website` 工作流在第一步失败。已改走单一出处并重新生成 `apps/website/src/components/mock/hero-mock.generated.html`（静态首帧现在带两轮对话）。同类写法还剩 `RewardsWebview.tsx`、`CodingPlanEmbeddedWebviewDialog.tsx` 两处（先整体取 `import.meta.env` 再读开关），它们不在官网渲染路径上，未改。
- 落地后调查（codex 只读两路，报告留档在集成工作区外的 `out/upstream-v4/post-merge-survey/`，不入库）发现并已修的两项：①「Drora 使用指南」「Drora Site」两个内置插件的图标地址被改名成 `drora-guide|drora-site`，官方 CDN 上是 404（官方对象在 `zcode-guide|zcode-site` 下，200）。根因是改名转换的规则 0 占位只保护完整对象路径，匹配不到插件声明里前缀与对象目录分开拼接的写法。已把声明与对应测试改回官方对象目录，并在改名规格、转换器与引擎回归里补上分开拼接形态的占位。②CI 的「macOS helper .app build chain」作业用 `macos-14` runner，GitHub 已不再给本仓库分配（作业一启动即被取消），改用 `macos-latest`。调查同时指出 `packages/zcode-cua/src/mcp/session.ts` 缺 `windowsOperationContext` 与 `acceptWindowsOperationResult`（源码路径在 Windows 上会 TypeError；正式宿主走 0.6.5 切段不受影响），主检出的未提交改动里已补，待其提交后复核。
- 落地后真机验收（2026-11-28）发现官网线上首页整页是 Next 的 `Application error` 错误边界，而构建、`check-website --out` 静态探针、部署三关都报成功。根因是 v4.0.0 的 `ChatPromptEditor` 在挂载 effect 里触碰服务：`fileMentionProvider` 订阅 `broadcastService.onMessage`，subagents 上下文缓存以 `subagentsService` 作 WeakMap 键，而官网 mock 的服务容器把这两项留成 `undefined`（旧前提「渲染期不调用服务」只对不跑 effect 的 `renderToStaticMarkup` 成立）。边界接管还会卸载页面正文，连带 legacy `main.js` 的 `initHeader` 取不到 `#siteHeader` 二次抛错。修法在官网自己的代码：mock 补两个 no-op 桩（上游 hook 未改）；并把 `check-website --out` 升级为真实加载每个导出路由（桌面/手机两种视口，无头 Chrome）的运行时冒烟，新模块 `scripts/website-runtime-smoke.mjs` 有回归 `scripts/test/website-runtime-smoke.test.mjs` 并登记 CI。前后对照：同一冒烟打修复前的线上首页，两个视口各报 5 条；本地构建 62 次页面加载（31 路由 × 2 视口）零问题。详见 `specs/website.md`。
- CI 的 macOS helper 作业换 `macos-latest` 后真实跑起来，红在「Native addon interface」一步。已核实是既有假红而非合并引入：`check-ax-native-interface.mjs` 在 mac addon 模式下把 24 个 Windows 家族导出名（全在 `ax-native-expected-win.txt` 内，调用点均为 `wrapOptionalNativeMethod` / `typeof` 守卫）报成未知调用；用合并前的 `e11a32ef4` 跑同一条命令，未知名字集合完全相同。主检出未提交改动里的对称豁免（批次 10）正是修这个的，待其提交后该作业转绿；本次未改该脚本。
- 落地后真机验收（macOS，2026-11-28）：①桌面插件引用 E2E（`conversation-session-plugin-reference.test.ts`）4/4，含 `@` 面板与 mention 芯片的图标地址断言；首跑一次在 `beforeEach` 的工作区就绪等待上超时（冷启动 + 机器负载，60s），重跑通过。②远控与排队 E2E 5 个文件 15 例全过（鉴权门、启动恢复链路、会话事件、busy/running 排队准入、手机编辑冻结）。其中「AUTH-CN-REMOTE」一例起初必败：重载会话后驱动的当前窗口可能落在启动期预建的语音转写指示窗（无 `window.drora`），属上游用例在本仓既有设计下的脆弱点，已改为重载后先切回工作区主窗口，连跑 5 次稳定。③CUA Helper 离线冒烟（镜像 CI macOS 作业）：构建、provenance、导出面探测、发射契约离线段通过；`check-ax-native-interface.mjs` 为上条所述假红。未覆盖：真机 CUA 调用、手机实机远控、Windows 与 SEA 实机。
- 对齐官方审查（2026-11-28，用户裁定「所有实现优先对齐官方实现」）：全树对账有 1,153 件与官方 v4.0.0 转换树不同；codex 与 agy 独立出具 955 条语义判定，另做两项确定性检查（只差格式 429 件、上游新增行缺失 18 件）。分两批对齐：429 件只差格式的文件与 41 份文档（`77d15c93e`），以及逐件复核后的代码项（死代码与重复兜底、陈旧注释、被放宽的测试、Android 远控白名单缺陷、手工改名的文档）。审查方法、保留项的补登记、待裁定项与未覆盖范围见台账 75。
- 勘察报告（归档前扫描过凭据、内部地址与本机路径）归档在 `docs/upstream-v4.0.0-diff-2026-11-26/04-survey-report.md`。
