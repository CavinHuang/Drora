# ZCode v4.2.0 合并方案与保真合同

## 1. 范围与总方针

- 基线 `a4b444514`（v4.0.0），目标 `82a618d43`（v4.2.0），集成基线 `d313c45bd6d7afc29187cc6a8b96cd65416bba43`。产品合并自 S1 开始，S0 只交付引擎修订、差分和裁定。
- 裁定沿用：2026-11-26 合并三原则（保持我方特性、尽量使用上游代码、上游 commit id 保持一致）；2026-11-27「所有冲突点以 ZCode 实现为基准，再补齐我方特性」；2026-12-09 用户裁定 CUA 对齐目标改用最新的 4.2.0，并指出上游开源已到 v4.2.0。
- 共享文件以变换目标为底，逐 hunk 重放本仓接线；整机覆盖与全局 `-X theirs` 均禁用。还原区依据官方发行证据逐字对账，已登记的 Drora 接线按职责块保留，只有规格或台账有记录的特性才补回。主动删掉的产品面保持删除态。
- 生成物按最终依赖图和集成树重跑，锁文件、通知、许可证清单、架构快照人工核对生成差异。工作树、暂存区和提交由当前段驱动按顺序推进。

## 2. 增量画像

上游是单个整包同步提交，没有 v4.1.x 的独立提交，也没有 v4.1 / v4.2 标签。勘察为新增 270、修改 1025、删除 21、改名 1 对，共触达 1316 路径。按区域：CLI 394、桌面 319、UI 254、文档 161、services 70、shared 59、scripts 20。分类、改名两端、冲突、保护区与段规则见[差分清单](../docs/upstream-v4.2.0-diff-2026-12-09/01-merge-inventory.md)、[差距清单](../docs/upstream-v4.2.0-diff-2026-12-09/02-gap-list.md)和[切段规则](../docs/upstream-v4.2.0-diff-2026-12-09/03-segment-rules.json)。

4.2.0 发布说明的主题：新增加油包购买、Google 官方接口与 Gemini 4 模型参数、MiniMax M4 与 TokenHub 聚合入口、「用本应用打开的文件加入当前会话」、子代理名称规则校验；修复面含 agent 重复输出、Windows 卸载与更新清理前校验清单、升级数据迁移可恢复、默认模式下修改记忆文件前先请求确认、工作流脚本只执行已声明命令、远程服务器升级失败显示真实状态、Z.AI 登录令牌保存等。

## 3. 切段分配与缝合仲裁

沿用 v4.0.0 轮的最长前缀规则，例外先于段前缀。本轮新增两条前缀：`packages/provider/` 归 S1、`apps/dev-docs/` 归 S8（初次预演各漏 1 件）。S3（design-plugin）与 S9（CUA SDK）本轮零变更，不执行。

| 责任块 | 执行段 | 缝合仲裁 |
| --- | --- | --- |
| 数据迁移与模型接入 | S1、S4 | `migrations.ts` 取并集、上游迁移在前，本仓自研迁移保持原有编号与顺序；`db:schema:check` 必过。模型执行、PDF 读取与 `create-app` 以上游为基准补回本仓装配。 |
| 桌面更新器与发行通道 | S5 | 上游 v4.2.0 重构更新器；发行通道（GitHub 更新源，台账既有裁定）在新结构上补回。更新器五项冒烟必须通过。 |
| CUA 装配 | S5 | `desktopCuaHelperInstaller.ts` 取上游入口结构，补回路线 A 的三项接线（数据根路由、随包构建标识、adhoc 分发 profile）。services 侧安装器随上游删除。 |
| 深链、品牌与打包 | S5 | `main/index.ts`、`desktopDeepLinkUrl.ts`、`electron-builder.config.js` 逐块取并集，上游在前。 |
| 侧栏与多语言 | S6 | 上游改了侧栏呈现；本仓多标签侧栏的自研语义在上游结构上补回。en / zh 键差为零。 |
| 测试与文档 | S7、S8 | E2E 覆盖矩阵取上游全文并保留本仓三组记录。架构策略以上游为底按 id 去重；快照由生成器重生成。 |
| 治理与依赖 | S4、S6、S8 | 各段随模块登记 `architecture-policy.yaml` hunk，S8 按 id 去重。四件逐字区生成物 keep-ours 后重跑。 |

```mermaid
flowchart LR
  S0 --> S1 --> S2 --> S4 --> S5 --> S6 --> S7 --> S8 --> FINAL[终段]
  S4 -.真实 broker 与宿主静态导入.-> S5
  S5 -.平台桥.-> S6
```

### S0 初次预演统计

| 段 | 总数 | 取上游 | 新增 | 干净合并 | 冲突 | 删除 | 删除决策 | 保护区决策 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | 145 | 111 | 16 | 16 | 0 | 2 | 0 | 0 |
| S2 | 2 | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| S4 | 392 | 300 | 30 | 40 | 6 | 15 | 1 | 0 |
| S5 | 80 | 35 | 32 | 7 | 6 | 0 | 0 | 0 |
| S6 | 237 | 168 | 37 | 22 | 8 | 2 | 0 | 0 |
| S7 | 287 | 157 | 127 | 2 | 1 | 0 | 0 | 0 |
| S8 | 173 | 129 | 28 | 9 | 3 | 0 | 0 | 4 |
| 合计 | 1316 | 901 | 270 | 96 | 24 | 20 | 1 | 4 |

需人工处理 29 件，逐项要点见差距清单 §1。冲突块合计约 36 个，另有架构快照 279 块由生成器处理。

## 4. 切段执行表与段门

| 段 | 范围及关键动作 | 段门 |
| --- | --- | --- |
| S0 | 引擎参数化并补回归，生成变换树和差分三件套，量合并前基线 | 引擎回归 48 条；变换树 19355 / 19604 文件；1316 路径全覆盖、漏分段与映射碰撞为零；预演 stderr 零行。 |
| S1 | shared、services、rpc、server、client、drora-server-cli、session-control、provider-node、provider。逐块重放协议、桥和装配。 | 根锁 frozen 安装、`pnpm typecheck`、`pnpm lint`、`pnpm architecture:check`、`pnpm test:drora`、频道键重复检查。 |
| S2 | Session Control 的导航桥与规则例外。 | session-control 包 typecheck 与 Vitest、导航 IPC 零残留。 |
| S4 | CLI 与捆绑插件。`migrations.ts` 并集、`create-app.ts` 装配、两份上游大改的测试、删除决策。 | CLI 锁 frozen 复验、CLI typecheck、11 条前置构建、CLI 测试与 node 单测相对基线不新增失败、`pnpm db:schema:check`、根 typecheck、lint、架构检查。 |
| S5 | 桌面本体：更新器、CUA 安装器、深链、Main、打包配置。 | desktop 各 tsconfig 的 typecheck、更新器五项冒烟、Windows CUA 打包与运行时回归、Helper 运行时回归。 |
| S6 | UI、i18n、侧栏，保留自研共享接线。 | 根锁随段收敛、`pnpm --dir packages/ui typecheck`、en / zh 键差为零、`pnpm test:drora`、Oxlint 两项 React Hooks 规则专项扫描。 |
| S7 | 测试与 E2E 路径批次，清单迁移。 | 四件套定向工程测试、desktop `typecheck:e2e`、改名两端对账。 |
| S8 | 文档、根配置、Web 和生成物，锁及架构快照重生成。 | frozen install、typecheck、lint、`pnpm test:architecture`、架构检查、`node scripts/licenses.mjs check`、`pnpm docs:stale-phrases:check`、`pnpm verify:pre-push`。 |
| 终段 | 处理终态差异并记录目标提交为第二父。 | 全部门重跑；黄金终验；祖先记录后核 `HEAD^2` 为目标、`HEAD^1` 到 `HEAD` 树相同、`git merge-base --is-ancestor 82a618d43 HEAD`。 |

段落地顺序为 `preview → 决策 → apply → conflicts → 人工解决与段门 → finish`。驱动由 `UPSTREAM_RUN_CONFIG` 指定运行配置，本轮为 `out/upstream-v4.2/run/config.env`（BASE、TARGET、OURS、W、RUN、LABEL）；按当前 HEAD 隔离预演和应用报告。决策文件为 `$RUN/decisions/<段号>.json`。`preview` 与 `apply` 要求干净工作树，`conflicts` 列出 apply 的冲突路径。apply 先校验决策值、归属、齐备性；finish 阻止冲突标记及未登记段外路径。跨段 hunk 按本规格登记，再将精确路径写入 `$RUN/allowlists/<段号>.txt`。

- **验收口径**：CLI 测试与 node 单测按「相对合并基线 `d313c45bd` 不新增失败」验收。基线失败集在干净的 `d313c45bd` 上实测：CLI 18 个包共 6 条（adapters `builtin-mcs-search-wire` 4 条；bootstrap `bundled-plugins-resilience` 与 `workflow-fault-matrix.retry` B1 W4 各 1 条，均为已登记的负载敏感用例），差集工具与基线留档在集成工作区 `out/upstream-v4.2/gates/`（不入库）。
- **冲突裁决规则**：每个冲突点先取上游 v4.2.0 变换后的实现，再只补回本仓特性所必需的行；两边各自新增的，上游在前、我方在后；禁止整文件取 ours；纯格式、注释措辞、改名规则造成的差异跟上游。
- **S8 架构快照**：apply 前记录当前提交为 `S8_HEAD`；apply 后仅暂存快照以外已核对的 S8 变更，再运行下方命令，由 finish 暂存生成物。
- **段外责任**：各段为跨段依赖而提前落位的路径，登记在对应 `allowlists/<段号>.txt`，并在本规格实施记录里写明责任块。

### 段外路径登记

| 段 | 路径 | 责任块 |
| --- | --- | --- |
| S1 | `packages/services/test/cuaHostInstallerBuildIdentity.node-test.mjs` | D7：路线 A 回归测试是上游已删导出的消费方，随上游调用点改走 `createCuaHelperInstaller`，断言不变。 |
| S1 | `.oxlintrc.json` | 上游 `conversationSharePublicProjection.ts` 增长到有效 806 行，超过根配置 `max-lines` 800。按既有先例降为只 warn，不拆上游文件，不调上限。 |
| S1 | `specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md` | 本规格实施记录与台账 108、109。 |
| S2 | `packages/desktop/src/main/exportLogs.ts` | 行为级跨段倾斜的提前落位（S5 文件，只落上游 4.2.0 的一行）：S1 合入的 `feedbackLogArchive.ts` 只对 `contentPolicy: "model-io"` 的归档源保持严格脱敏，缺省规则会保留模型请求与回复正文；桌面上传入口的 rollout 归档源不带这个标记时，正文会进反馈上传包。本地实测：不带标记归档条目含正文，带标记不含。S1 的独立复核判为 blocking，故不等 S5。 |
| S2 | `specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md`、`specs/cua-engine-alignment.md` | 独立复核结论、事实更正与 S2 实施记录。 |

### 跨段倾斜台账（终段必须清零）

上游是单个整包同步提交，切段后「上游改了导出，消费方的上游适配排在后面的段」是预期现象。口径：每段取完整 typecheck 报错清单（`tsc -b` 的输出，加根命令 `&&` 链后半截三条单独执行）逐条归段；本段范围与合并清单之外必须为 0，落在之后各段的条数记入下表。后续段落位后相应条数必须减少，终段全量 `pnpm typecheck` 退出码 0。

| 时点 | 合计 | S4 | S5 | S6 | S7 | 本段或清单外 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 收口 | 36 | 2 | 8 | 23 | 3 | 0 |
| S2 收口 | 36 | 2 | 8 | 23 | 3 | 0 |

S1 收口时的成因：S4 是 CLI bootstrap 的 `subagents.ts` 与 `contract.example.ts` 缺 S1 在 shared 新增的必填字段 `builtInModelInheritParent`。S5 是 `desktopCuaHelperInstaller.ts` 仍引用上游已删的 services 包装层（D7）、`host/index.ts` 的 `quitBlockerReporter` 改名 `worktreeActivityReporter`、两处按十语种 Record 的本地化文案缺 5 个新语种。S6 是新语种与 `google-*` 接口格式的 Record 缺键、`CONVERSATION_SELECTION_MAX_COUNT` 被上游删除（选择数量上限取消）、受管 worktree 契约拆分后的类型与服务方法面、会话分享错误码与 `source-server-release-dns-failed`。S7 是 E2E helper 的 `apiFormat` 联合类型与缺省返回。

**typecheck 看不见的行为级倾斜**。上游改了默认行为或给已有选项加了新取值、消费方的上游适配排在后面的段，这一类不会让 typecheck 报错。S1 的独立复核查出一次（反馈归档，见「段外路径登记」的 S2 行），已提前落位。随后按三种口径把 S1 到后续各段机械排查了一遍（工具与产出在集成工作区 `out/upstream-v4.2/gates/review/`，不入库）：

- S1 新增的可选属性或参数名（239 个）被后续各段生产方的新增行引用（104 个名字、423 处）：逐个看过去，都是新功能的接线（受管 worktree、内置子代理模型继承、用量权益、数据目录迁移、更新校验等），中间态等于 4.0.0 的旧行为，没有隐私、安全或数据丢失后果。
- S1 给已有字段新增的字符串字面量成员（9 处）：`contentPolicy` 的 `model-io` 是唯一有隐私后果的；`update.ts` 的状态种类、`git` 的结果码、`source-server` 与 `managed-worktree-tasks` 的活动种类、server-cli 的退出码 `remote-install-failed`，中间态只是新取值还没人产生或只显示成通用失败。
- 排查的边界：只覆盖「上游新增行里出现的名字」，覆盖不到「上游删了某个保护、消费方的补偿排在后面的段」这种不引入新名字的形态；这一类靠各段独立复核的人工阅读兜底。

每段收口时对下一段重复第一种口径（把早段换成刚收口的段）。

```bash
# S8 已暂存审过的变更后重生成
node scripts/upstream/regenerate-architecture-snapshot.mjs --upstream 82a618d43 \
  --segment-base d313c45bd --previous-ref "$S8_HEAD" --write

# S3 收口后及终段，在集成工作区执行（本轮 S3 无变更，仅终段执行）
node scripts/upstream/golden-compare.mjs --tree "$RUN/theirs-transformed" --ours-ref HEAD
```

## 5. 裁定表

| 编号 | 裁定 | 落点 |
| --- | --- | --- |
| D1 | 对齐基线改为官方 4.2.0（2026-12-09 用户裁定）。已比对且代码未变的闭源发行件有四件：macOS 原生插件（37 节逐节相同）、Helper SEA（163 模块仅入口模块的版本与构建标识不同）、Windows x64 / arm64 原生插件（`.text` 与全部功能数据相同，`.rdata` 只差构建时间戳与 PDB GUID）、`windows-helper.js`（逐字节相同）；这四件的差异只有版本与构建标识。node-repl-host `dist/mcp/server.js`（0.7.1 → 0.7.2）里按横幅切出的 `packages/zcode-cua/dist/` 模块有 77 段、70 个路径，逐路径比对 67 个路径（74 段）逐字节相同；不同的 3 个路径里只有内嵌的引擎 `dist/index.js` 是 CUA 引擎自身的变化（5 处实质变化，初稿误记为「只有版本常量」，已更正），另两个（`broker/server/inProcessBroker.js`、`frame-contract/model-content.js`）差在切到段尾的 node-repl-host 产品代码（版本号、裸句柄提示、浏览器默认值 schema），不是 CUA 模块的变化；桌面宿主 bundle（`app.asar` 内）的 CUA 宿主库同样有变化。引擎的变化见 D7。 | 四件未变发行物的参照重钉、Helper 版本标识跟随由 CUA 对齐战役在合并后处理；在途的 S1 工具链停在 `wip/cua-s1-rework-400`（`275e1c01c`），合并后接回并把钉值换成 4.2.0。 |
| D2 | 上游删除 `apps/drora-cli/packages/bootstrap/tests/dynamic-workflow-run-service-fixture.ts`，本仓有 11 行分叉。 | S4：合并后无人引用即跟随删除；有引用则保留并登记。 |
| D3 | 发行通道保留 GitHub 更新源（台账既有裁定）。 | S5：以上游 v4.2.0 更新器为基准补回接线，冒烟同步。 |
| D4 | CUA 路线 A 分发 profile 与数据根路由保留。 | S5：`desktopCuaHelperInstaller.ts` 取上游入口结构，补回三项接线；services 侧 `cuaHelperInstaller.ts` 随上游删除，消费方改走上游新入口。 |
| D5 | 多标签侧栏等自研 UI 接线按台账保留。 | S6：上游侧栏结构为底补回。 |
| D6 | 四件逐字区生成物 keep-ours 后重跑；架构快照由生成器重生成。 | S8。 |
| D7 | 官方 4.2.0 把 Helper 架构名归一挪进闭源校验器 `verifyCuaHelperBundle`（新增 `canonicalizeCuaHelperArch`，架构校验由 `includes` 改为归一后比对）；上游开源随之删除等价的 services 包装层 `cua-permission-broker/cuaHelperInstaller.ts`，全部调用点改用闭源包出口 `createCuaHelperInstaller`。只跟随开源侧的删除，本仓还原稿（仍是 4.0.0 形态，校验器不归一）会让 Intel mac 的 Helper（Mach-O 读出 `x86_64`，期望 `x64`）校验失败。 | S1：消费方改走新出口（路线 A 回归测试）。S5：桌面安装器随上游去掉包装层并补回路线 A 三项接线。紧跟 S1 的缝合提交把 R1 引擎整体按官方 4.2.0 重对齐（新锚、逐声明对照 EQUAL 600 / DIFF 7 既有有意分歧 / 0 / 0，规格 `specs/cua-engine-alignment.md` §八、台账 109）；官方 4.2.0 在同一模块还有 4 处与包装层无关的实质变化（`verification_failed` 不再被 `claim` 与 `ensureBrokerForRetry` 吞掉等），一并对齐。R3 宿主库的逐声明重核与 `parity-host-r3` 重锚由 CUA 对齐战役在合并后完成。 |
| D8 | 上游 4.2.0 公开源码里的 `apps/drora-cli/packages/bootstrap/tests/cli-session-control/runtime.test.ts` 与它自己的契约矛盾：18 条用例里 17 条给 `control.createSession` 传 `cwd`，而 `packages/session-control` 的 `cliCreateSessionInputSchema` 是不含 `cwd` 的 `strictObject`（注释写明「规格 0.14：删除 cwd」），上游两版这一契约没有变化。官方 4.2.0 的 CLI 运行时（`glm/zcode.cjs`，sha256 `cef22d5b7c8fd5dcc068a6638fe1c588b07c65a1e84b75565d5b221569357c9b`）同样是不含 `cwd` 的 `strictObject`，并直接用它解析 `createSession` 的入参。这份测试对着上游自己的实现也过不了。 | S2：测试按上游原文合入，不改、不跳过、不放宽断言；登记为上游自带的失败（Vitest 17 失败 / 1 通过）。它不在任何 CI 清单里（`ci.yml` 与两份测试清单都没有它）。S4 落地后复跑一次，区分哪些失败随 bootstrap 源码落位消失、哪些仍停在 `cwd`；上游后续修正时跟随。 |

## 6. 契约字面量对账框架

逐段补原文字面量、变换后字面量、生产者与消费者 file:line、命中数、字面量单一出处和处置证据。

| 族 | 本轮已知锚点 | 责任段 |
| --- | --- | --- |
| 频道与 IPC | `zcode-*` 官方别名；导航 IPC。 | S1、S2、S5 |
| env、Symbol.for、_meta | `ZCODE_CUA_*`、`ZCODE_HOME`（S5 的 CUA 安装器接线读取它路由数据根）、工作流脚本命令白名单的声明键。 | S4、S5 |
| 协议与持久化 | 协议新增字段、`migrations.ts` 新增迁移编号、记忆文件写前确认的权限键。 | S1、S4 |
| CDN 与磁盘 | 更新源与清单校验的对象路径（Windows 卸载清理前校验清单）、深链协议。 | S5、S8 |

## 7. 风险排序

1. S5 更新器：上游 +205 行重构叠加本仓发行通道（−103），是本轮唯一「上游大改 × 我方有意分歧」的正面冲突，冒烟五项必须逐项通过。
2. S4 `migrations.ts`：本仓 254 行自研迁移与上游新增迁移的编号与顺序；`db:schema:check` 与升级迁移用例必过。
3. S6 侧栏五件：上游改了呈现结构，本仓多标签语义补回后需 UI typecheck、`test:drora` 与 Hooks 扫描三面同时过。
4. S5 `main/index.ts` 上游 +396 行，冲突只有 1 块但周边接线密集，装配顺序逐一核对。

## 8. 验收标准

- S0 变换文件数为 19355 / 19604，映射碰撞和漏分配为零。初次预演 stderr 0 行，覆盖 1316，rename 1 对。
- apply 的 dry 只写报告，非法或欠缺的必需决策在应用前拒绝。
- 各产品段记录冲突裁决、段外责任、段门与回归；每段独立复核。CLI 测试与 node 单测相对基线不新增失败。
- 终段黄金校验的残差全部可归入已登记的有意分歧；合并后 `git merge-base --is-ancestor 82a618d43 HEAD` 成立。

## 9. 实施记录

| 段 | 实测及证据 |
| --- | --- |
| S0 | 2026-12-09。Node v24.14.0、pnpm 10.33.2。段驱动参数化：运行配置路径由 `UPSTREAM_RUN_CONFIG` 指定，提交说明的版本区间取配置里的 `LABEL`；引擎回归 48/48（架构准入 13、台账应用 10、S0 引擎 25）。两棵变换树 19355 / 19604 文件。初次预演覆盖 1316，漏分段与映射碰撞均为 0，预演 stderr 0 行。合并前黄金对照（变换后的 v4.2.0 树 × `d313c45bd`）：SAME 17940、DIFF 1388、UPSTREAM-ONLY 276、DRORA-ONLY 7963，等价率 65.08%。合并前基线：根与 CLI frozen 安装、11 条前置构建全部退出码 0；CLI 测试 18 个包 6 条既有失败（见 §4 验收口径），node 单测基线日志留档。 |
| S1 | 2026-12-09。apply 145 条：取上游 111、新增 16、干净合并 16、删除 2，冲突 0、决策 0。保全核对：我方有分叉且被改动的 16 个文件，我方相对变换基线新增的 654 行合并后全部在位；我方删除的 39 行无一被带回。段门：根锁与 CLI 锁 frozen 安装退出码 0；`pnpm lint` 退出码 0，诊断与合并前基线逐条做差（告警 711 → 712、错误 0 → 0），唯一新增是本段登记的 max-lines 降级条目，另 4 条只是既有降级文件的行数文案随上游变化，`react-hooks` 两规则无新增；`pnpm architecture:check` 退出码 0；11 条前置构建退出码全 0；`pnpm test:drora` 248 个文件 1714 条用例通过，既有跳过 2 个文件 9 条；node 单测 469 项，pass 460、fail 6、skipped 3，与合并前基线逐条相同，新增失败 0（路线 A 回归测试改走新出口后 4 条真实执行、0 跳过）。`pnpm typecheck` 退出码 2：完整清单 36 条，全部是跨段倾斜，本段范围 0、合并清单外 0，见「跨段倾斜台账」。 |
| S2 | 2026-12-09。apply 2 条：取上游 1、删除 1（我方对这两个文件相对变换基线零分叉），冲突 0、决策 0；被删的 `runtime-fixture.ts` 无残留引用。段门：session-control 包 typecheck 退出码 0、Vitest 7 个文件 103 条通过；导航 IPC 零残留；CLI bootstrap typecheck 仍是 2 条跨段倾斜。被改的 `runtime.test.ts`（bootstrap 的 Vitest）18 条里 17 条失败、1 条通过，失败点都是 `Unrecognized key "cwd"`，属 D8 的上游自带失败。本段另提前落位 S5 文件 `exportLogs.ts` 的一行，见「段外路径登记」。 |

### 独立复核记录

| 范围 | 结论与处理 |
| --- | --- |
| S1 与缝合提交 | 2026-12-09，本机 codex（`codex/gpt-6.2-sol`，只读沙箱，约 10 分钟；结果在集成工作区 `out/upstream-v4.2/gates/review/`，不入库）。逐条核对：S1 清单里取上游 111、新增 16 与变换树逐字节一致，删除 2 确已删除；16 个干净合并文件保留我方新增 654 行与上游新增 355 行，冲突标记 0；提交路径 149 个恰为清单 145 加段外登记 4。缝合提交：独立切出两份官方引擎段得到同样的 10 个变更块（+53 / −35），7 处行号对得上；新锚按口径重建逐字节一致，整件与正文哈希与规格一致；对照工具 EQUAL 600 / DIFF 7，24 条测试通过。结论：缝合通过；S1 不通过，1 条 blocking 加 7 条 minor。blocking 是反馈归档的脱敏倾斜，已在 S2 提前落位并本地实测（落位前归档条目含正文，落位后不含）。minor 里属实的 4 处事实错误已更正：引擎模块计数、`app.asar` 两处偏移（初稿写成了 `readExecutableArchs` 的命中位置，名称起点是 318397298 与 320236404）、语种数是十、S1 版 D1 把引擎增量算进「只有版本与构建标识差异」；D1 与台账 108 的行为结论已在缝合提交更正，缝合提交的提交说明与台账 109 初稿里的两处偏移以本记录为准。其余 3 条是已登记、待 CUA 对齐战役重钉的旧钉值（Helper JS 对照基线、`in-process-restoration` 测试钉值、R3 对照锚）。S1 的返修只有提前落位的这一行，与上游逐字一致；它的复核并入下一轮（S2 与 S4 收口后一并送审），通过前 S1 记为「返修待确认」。 |
