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
| D1 | 上游开源 CUA SDK 0.6.6 的进程内入口是不可用占位。保留本仓 CUA 包形态与真实引擎，只补 `./broker/in-process`、`BROKER_SOCKET_ENV`、`IN_PROCESS_BROKER_SOCKET`、`mintBrokerSocketPath`。官方 4.0.0 的 `/Applications/ZCode.app/Contents/Resources/glm/packages/node-repl-host/dist/mcp/server.js` 包含 `inProcessBroker.js` 与真实 `startInProcessComputerUseBroker`，首次命中的字节偏移分别为 4990334 和 4990500，不可用错误文案零命中。S9 还原时逐片段对账。 | S9 还原、S4 接线。保 Helper 五身份常量、`@drora/drora-cua` 与 `zcode.node-repl.computer-use-bridge`；`test/availability.test.ts` 和已退役 stdio 面保持缺席。 |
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
| S1、S2、S3、S9、S4、S5、S6、S7、S8、终段 | 待各段回填段门、责任块及提交坐标。 |

S0 独立复核修订确认了 S1 根锁责任、S3 两件 hook 的 Git mode 硬门、S7 对 S5 的回验和 S8 的段前快照来源。新增回归在旧引擎上复现了 5 个失败场景，修订后指定 Node 硬门 39/39。以实际三棵树复现 165 块快照冲突，并在临时目录完成只读预演与显式重生成。重算的 01 清单和黄金摘要与已存档版本逐字节一致，初次预演的 2309 条结局一致。S3 mode 门已确认会拒绝当前两件 100644 hook。
