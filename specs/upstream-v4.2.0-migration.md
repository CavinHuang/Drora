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
| S4 | `apps/drora-cli/pnpm-lock.yaml` | D9：上游开源 CLI 工作区的锁没有随 `package.json` 更新，frozen 安装报 `ERR_PNPM_OUTDATED_LOCKFILE`。非冻结安装补锁，只多 `@ai-sdk/google@3.0.152` 与 `@ai-sdk/provider-utils@4.0.69` 两条解析（+29 行）；补锁前后的 frozen 安装日志留档。 |
| S4 | `apps/drora-cli/packages/core/src/team/hub.ts`、`apps/drora-cli/packages/core/src/team/member-port.ts`、`apps/drora-cli/packages/bootstrap/src/app/drora-team/install.ts`、`apps/drora-cli/packages/core/tests/team/team-install-runtime.test.ts`、`specs/agents-team.md` | Agents Team（自研域）对上游 4.2.0 两处行为变化的适配：后台成员的欢迎回合可以在花名册激活前结束；注册表标终态先于这一轮收尾，收尾前 SendMessage 恢复被运行器拒绝。规则、时序图与先红后绿证据见该规格末章「上游 v4.2.0 合并适配」。 |
| S4 | `apps/drora-cli/packages/bootstrap/tests/plugin-discovery-session-support.test.ts` | 上游用例自带的时序抖动（v3.18.0 合并带入，上游 4.2.0 没有改动这个文件，所以不在任何段）：两次调用各取一次系统时间再深比较，跨毫秒就失败（重复 12 次失败 1 次，差异只有 `admittedAt`）。只固定系统时间，断言不变；修后重复 30 次全过。 |
| S4 | `specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md` | 本规格实施记录与台账 108，含对台账 24 归因的更正。 |
| S4 返修 | `packages/desktop/src/host/windowHostSessionsIndexObserver.ts`（S5 清单，取上游）、`docs/web-remote-control/mobile-event-push.md`（S8 清单，取上游） | 行为级跨段倾斜的提前落位：S4 合入的执行投影开始下发 `activeInputClientId`，按它跳过 ZBot 派发执行手机推送的过滤在 Host 观察器（S5）。两个文件我方相对变换基线零分叉，整件取上游 4.2.0 版本，规则见该文档 §3.3。离线探针（合成线框驱动观察器）落位前 7 个场景里 5 个不符合上游口径（返修时补了断流后的恢复快照等 2 个场景），落位后 9/9 符合；desktop host 工程类型检查只剩 `host/index.ts` 的 3 条 S5 倾斜。S5、S8 apply 时这两个文件应显示为已落位。 |
| S4 返修 | `apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.ts`、`apps/drora-cli/packages/bootstrap/src/app/agents-team-skill-gate/CONTRACT.md`、`apps/drora-cli/packages/bootstrap/src/app/agents-team-skill-gate/contract.ts`、`apps/drora-cli/packages/bootstrap/src/builtin-prompt-command.ts`、`specs/cua-engine-alignment.md` | 恢复上游的一处空行（纯格式差异，非特性）；五处实证引用去掉会话标识，只留日期与现象；`app.asar` 两处偏移的口径更正。 |
| S5 | `specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md`、`specs/update-feed-github.md`、`specs/force-update-gate-removal.md` | 本规格实施记录与台账 108；更新器冒烟夹具的通道适配与强更守卫移除面的补记（D10、D11、D12）。 |
| S5 返修 | `packages/ui/src/SettingsPage.tsx`（S6 清单，干净合并，只落一个调用块）、`packages/ui/src/browser-use/UnifiedBrowserView.tsx`、`packages/ui/src/browser-use/useBrowserDesignSourceWriter.ts`、`packages/ui/src/browser-use/useBrowserDesignMode.ts`（三件都在 S6 清单、取上游；写回钩子与设计模式我方相对变换基线零分叉）、`specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md`、`specs/force-update-gate-removal.md`、`specs/update-feed-github.md` | 两条有后果的跨段倾斜的提前落位（E1、E2），见「跨段倾斜台账」下 S5 收口一段与裁定表 D13：数据目录迁移的调用块与依赖数组换成上游写法（与上游变换树逐字对账）；写回钩子整件取上游，`useBrowserDesignMode.ts` 删去上游已删的一行实参后与上游逐字节相同，`UnifiedBrowserView.tsx` 只套用上游 18 个差异块里的 2 块、其余 16 块留给 S6。S6 apply 时后三件应显示为已落位或只剩未落位的块。规格四件是独立复核的记录更正（D14 注记、D12、通道偏好的实际效果、台账 108）。 |
| S6 | `packages/ui/src/v4/RemoteConversationTimeline.tsx`、`packages/ui/test/teamSessionPaneCardRouting.test.ts`、`packages/ui/test/v4SessionPaneComposerInsertTarget.test.ts`、`packages/ui/test/teamStatusPanelOpenTarget.test.ts`、`specs/upstream-v4.2.0-migration.md`、`specs/drora-divergence-ledger.md` | 本仓自有代码对上游契约变化的两处适配（D15）与本规格、台账 108 的记录。 |

### 跨段倾斜台账（终段必须清零）

上游是单个整包同步提交，切段后「上游改了导出，消费方的上游适配排在后面的段」是预期现象。口径：每段取完整 typecheck 报错清单（`tsc -b` 的输出，加根命令 `&&` 链后半截三条单独执行）逐条归段；本段范围与合并清单之外必须为 0，落在之后各段的条数记入下表。后续段落位后相应条数必须减少，终段全量 `pnpm typecheck` 退出码 0。

| 时点 | 合计 | S4 | S5 | S6 | S7 | 本段或清单外 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 收口 | 36 | 2 | 8 | 23 | 3 | 0 |
| S2 收口 | 36 | 2 | 8 | 23 | 3 | 0 |
| S4 收口 | 34 | 0 | 8 | 23 | 3 | 0 |
| S5 收口 | 26 | 0 | 0 | 23 | 3 | 0 |
| S5 返修后 | 26 | 0 | 0 | 23 | 3 | 0 |
| S6 收口 | 3 | 0 | 0 | 0 | 3 | 0 |
| S7 收口 | 0 | 0 | 0 | 0 | 0 | 0 |

S1 收口时的成因：S4 是 CLI bootstrap 的 `subagents.ts` 与 `contract.example.ts` 缺 S1 在 shared 新增的必填字段 `builtInModelInheritParent`。S5 是 `desktopCuaHelperInstaller.ts` 仍引用上游已删的 services 包装层（D7）、`host/index.ts` 的 `quitBlockerReporter` 改名 `worktreeActivityReporter`、两处按十语种 Record 的本地化文案缺 5 个新语种。S6 是新语种与 `google-*` 接口格式的 Record 缺键、`CONVERSATION_SELECTION_MAX_COUNT` 被上游删除（选择数量上限取消）、受管 worktree 契约拆分后的类型与服务方法面、会话分享错误码与 `source-server-release-dns-failed`。S7 是 E2E helper 的 `apiFormat` 联合类型与缺省返回。

S4 收口时：本段范围与合并清单之外都是 0，S4 的 2 条已随段落位消失。完整清单 34 条（`tsc -b` 没有跳过任何项目，`&&` 链后半截三条单独执行都退出码 0），成因同上，落在 S5、S6、S7。S4 到后续各段的行为级排查：把 S4 新增行里出现的可选属性、参数名和字符串字面量新取值逐个看过（`parked`、`ownerProjectPath`、`verifiedProjectPath`、`pageCount`、`settledAt`、`inputSyntax` 的 `resolved` / `legacy`、`targetCwd` 延后 fork、`emitTurnFailureTelemetry`、文件变更摘要、重复循环守卫等），中间态都是新字段还没有人产生或只是不显示，没有隐私、安全或数据丢失后果。**初判有误的一项**：`activeInputClientId` 在 S4 就由 CLI 的执行投影产生，而按它跳过 ZBot 派发执行手机推送的过滤在 Window Host 的 sessions-index 观察器（S5 清单）。独立复核定为 blocking，已随 S4 返修提前落位，见「段外路径登记」的 S4 返修行；`settleTimelineCommand` 是 CLI 内部调用，没有跨段依赖。留档在集成工作区 `out/upstream-v4.2/gates/S4/cross-seam/`（不入库）。

S5 收口时：本段范围与合并清单之外都是 0，没有新增，S5 的 8 条已随段落位消失（`desktopCuaHelperInstaller.ts` 3 条、`host/index.ts` 3 条、`desktopCommandHandlers.ts` 与 `executableOpenGuard.ts` 各 1 条），完整清单 26 条落在 S6、S7。S5 到后续各段的排查（工具与产出在集成工作区 `out/upstream-v4.2/gates/S5/cross-seam/`，不入库）：

- 契约面：S5 的上游增量新增 8 个 IPC 通道（`GetSystemLanguageTag`、`BrowserPreviewSourceUrl`、`OpenAttachmentPaths`、`UpdateDataBaseDir`，Chrome 扩展桥 2 个，打开浏览器扩展页与目录 2 个；逐个核对过：变换基线里都不存在，上游树与当前树里都有）、2 个 Host 消息类型（`BrowserExtensionBackendsChanged`、`UpdateDataBaseDir`）与若干环境键，没有删除任何既有契约键。初判「新增通道的消费方都在 S6 的 UI，中间态是主进程已注册、界面还没有入口，没有后果」。独立复核查出其中两条有后果（`UpdateDataBaseDir`、`BrowserPreviewSourceUrl`），已随 S5 返修提前落位，见本节末与「段外路径登记」的 S5 返修行。
- 行为级一项：`installVerification`（`update-downloaded` 状态上的新字段，类型在 S1 的 `packages/shared/src/update.ts`，生产方是本段的 `autoUpdater.ts`，消费方是 S6 的更新状态弹窗，S7 有对应的 E2E）。中间态下 Windows 打包版点「重启以更新」时，安装包验签已经在安装入口做；验签失败时 IPC 明确拒绝，当前界面层把按钮恢复可点并把错误抛给调用处（`UpdateStatusDialogController.tsx` 既有逻辑），只是不显示「正在验证 / 签名无效 / 暂时无法验证」的区别与重试入口。安装始终被阻止，没有隐私、安全或数据丢失后果，不提前落位。
- 测试级一项：`windowsInstallerCompile.test.ts`（两份清单里都有）在本段落位后失败。S5 取上游的 `build/installer.nsh`，其中 `customRemoveFiles` 新增了对 `${APP_EXECUTABLE_FILENAME}` 的引用；配套的夹具与测试改动排在 S7（`installer-nsh-smoke.nsi`、`installer-preserve-files.nsi`、`windowsInstallerCompile.test.ts`）。卸载器夹具用 `-WX` 编译，`warning 6000`（未知变量）被当作错误。A/B：用合并前后的两版 `installer.nsh` 各编译一次，只有合并后的版本出这条告警；临时放入 S7 清单的上游测试与两份夹具后 1 / 1 通过，还原后仍失败。S7 落位后复验。
- 三种口径的机械排查：第一种口径 S5 新引入的 1724 个标识符里被后续各段的新增行引用 869 个，多数是通用标识符；第二种口径 S5 新增的 126 个属性 / 参数名里被后续各段引用 17 个，除 `installVerification` 一族与 `managedWorktreeService` 外都是通用词（后者是上游给远程连接的服务访问加上按 Core 握手能力开关的写法，中间态下界面照旧按服务是否存在决定显隐）；第三种口径 5 处：`exportLogs.ts` 的 `contentPolicy: "model-io"` 已随 S2 落位，其余是打包资源配置、冒烟脚本的测试数据与弹窗类型。机械排查没有发现新的有后果的倾斜。
- 独立复查找出两条有后果的倾斜，都已随 S5 返修提前落位：① 设置页的数据目录迁移。本段起桌面 Host 以 `desktopDataDirectoryManaged: true` 创建设置服务，旧 RPC `settingService.updateDataBaseDir` 直接抛 `Use the Desktop data directory migration command`；设置页改成优先走 `platform.updateDataBaseDir`（Main 的迁移命令，含准入与退出保护）的调用块在 S6。中间态下这个现有功能必然失败。② 本地 HTML 预览的两个特权操作。Main 这边已提供验签还原（`BrowserPreviewSourceUrl`），界面在 S6 才改用它：中间态下「外部打开」仍按页面地址解码后交给系统，设计写回仍按同一解码取读写路径，页面用 `history.replaceState` 改写预览地址里的源目录后可以指到预览目录之外（上游 ZP-20261117-05 修的就是这个）。两条的共同形态：**新通道的消费方排在后面的段，不等于中间态没有后果**——既有界面还在走被新代码封掉的旧路径（①），或者一个安全修复的两半分在两段（②）。排查新通道时要沿它找「被它替代的旧路径现在还有没有人在走」。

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
| D9 | 上游开源 CLI 工作区的 `pnpm-lock.yaml` 没有随 `package.json` 更新：`apps/drora-cli/packages/adapters` 已把 `@ai-sdk/google` 提到 3.0.152，锁里没有对应解析，`pnpm install --frozen-lockfile` 报 `ERR_PNPM_OUTDATED_LOCKFILE`。官方发行件不含这份锁，无法对照。 | S4：非冻结安装补锁，只多 `@ai-sdk/google@3.0.152` 与 `@ai-sdk/provider-utils@4.0.69` 两条解析（+29 行、0 删）；补锁后 frozen 安装、CLI typecheck（33 个任务、0 命中缓存）与 11 条前置构建全部通过。上游后续更新锁时以锁文件的干净合并为准。 |
| D10 | 上游 4.2.0 新增 `packages/desktop/scripts/auto-update-rollback-pending-smoke.mjs`（更新源回滚后 pending 包死循环的运行时夹具，4 个场景），按原文在本仓跑不了：夹具靠 manifest 链选项 `updateFeedSource` 把更新源指到本机服务，并传 `resolveDroraJwtToken` / `deviceMid` / `resolveEndpointOrigin`；D5 之后 `initAutoUpdater` 不接收这些选项，更新器照 `app-update.yml` 里的占位地址 `http://127.0.0.1` 去取通道文件（本机该端口上有一个真实服务，返回 404）。另外夹具只在 Windows / Linux 隔离更新缓存（`LOCALAPPDATA` / `XDG_CACHE_HOME`），macOS 的缓存根目录取 `os.homedir()`，第二个场景起会复用上一场景的缓存。 | S5：只改夹具的接法，断言一条未动——本机更新源写进夹具的 `app-update.yml`（产品照常从文件读，走 electron-updater 的内置 provider），夹具调用不传 manifest 链选项，包请求按路径判定（内置 provider 的通道文件请求带防缓存查询串，包地址相对通道文件解析）；夹具里把 macOS 的 `os.homedir()` 指到场景目录。先红后绿：只做前一半时第 1 个场景通过、第 2 个场景在阶段 A 下载 0 次（期望 1 次），加上后 4 个场景全过、不再写本机缓存目录。替换条件：上游夹具自行适配 GitHub 通道与 macOS。 |
| D11 | 上游 4.2.0 新增的 `routeOpenAttachmentPaths`（系统「用 Drora 打开文件」）带一段强制升级守卫，引用本仓已删除的 `forceUpdateMainWindowCreationBlocked` 与 `focusForceUpdateGateWindow`；同一版给 `handleSecondInstanceWorkspaceRequest` 的调用也重新传了 `focusForceUpdateGateWindow` / `forceUpdateBlocked` / `logger`。 | S5：按 `specs/force-update-gate-removal.md` 的移除面一并去掉——附件路由函数里的守卫 5 行、只服务于该分支日志的 `source` 形参与 3 处实参，以及第二实例调用里的 3 个参数（该处原有 2 行注释把原因写成「上游已移除」，改为如实表述）。附件路由的其余行为与上游相同。 |
| D12 | 台账 27 给 `auto-update-source-security-smoke.mjs` 记了四项平台修复和一处补丁：① Windows 反斜杠路径的说明符归一（`toPosixSpecifier`）；② shared 入口的显式解析（根入口与子路径）；③ `@napi-rs/keyring` 平台子包 external；④ `format=cjs` 下把 `import.meta.url` / `import.meta.dirname` 重写成 `__filename` / `__dirname`；另有 NSIS 签名检查块里重设 `updateConfigPath` 的补丁。其中 ② 的子路径部分、③、④ 在 2026-11-29 的 `4a3cab6db`（台账 76）就已随按行拆块移除（该提交对脚本 +2 / −47），台账 27 没有随之更正；`updateConfigPath` 重设随上游 4.2.0 重写验签流程而不再适用——上游不再往 `app-update.yml` 写 `publisherName`，也不再调用 `verifySignature`，验签改在真实的安装入口（`drora:quit-and-install-update`）里做。 | S5：冒烟脚本的签名检查块整块取上游。脚本里合并前后都在的只有 ① 与 ② 的根入口映射；本次删掉的只有 `updateConfigPath` 重设；② 的子路径部分、③、④ 是此前已不存在的，不是本次删除（S5 初稿写「另外三项平台修复保留」不实，S5 返修更正）。其余 D5 适配（场景全部期望 trusted、鉴权断言 8×null、夹具不传 manifest 链选项）保留。三变体 25 PASS，重复 10 次全过。 |
| D13 | 上游 4.2.0 的 ZP-20261117-05 修复分在两段：Main 的预览源文件验签（IPC `BrowserPreviewSourceUrl`，S5）与界面的消费方（`UnifiedBrowserView.tsx` 的外部打开、`useBrowserDesignSourceWriter.ts` 的设计写回及其调用处 `useBrowserDesignMode.ts`，S6）。中间态下这两个特权操作仍信任页面可控的地址。 | S5 返修：写回钩子整件取上游（我方相对变换基线零分叉）；`useBrowserDesignMode.ts` 只落上游删去的一行实参（结果与上游逐字节相同）；`UnifiedBrowserView.tsx` 只套用上游 18 个差异块里的 2 块（去掉未验签解码的导入、外部打开改走验签还原），其余 16 块留给 S6。源文件验签失败（返回空）时外部打开不执行，写回既不读也不写。前后对照探针见实施记录；安全接缝登记在台账 108；上游为这个修复写的两份 E2E 在 S7，落位后复验。 |
| D14 | `autoUpdater.ts` 里只服务于强制升级的导出面（`requestForceAutoUpdate`、`ForceAutoUpdateState`、`notifyForceAutoUpdate`、监听器与进度桶）列在 `specs/force-update-gate-removal.md` 的移除面表里，代码里却在：`3813c0637`（2026-09-23）与 `28675245f`（2026-10-08）两次删除后，v3.15.1 合并 `780721e74`（2026-10-13）把它整组带回；该轮迁移规格写明「更新器内部可复用的主动检查/下载入口不产生启动门控」而保留，移除面表没有同步。 | S5 返修：不重新删除，更正规格——启动门控（守卫、弹窗、远端配置链）维持移除，这是硬约束；更新器内的这组导出按 v3.15.1 的裁定保留为没有调用方的代码（`forceUpdatePrompt.ts` 仍缺席，`requestForceAutoUpdate` 全仓零引用，监听器从未被设置）。所以 S5 新增的验签失败路径 `if (!activeForceAutoUpdateListener) onInstallVerificationFailed?.()` 在本仓等价于无条件提示，取上游原文不改。注记落在 `specs/force-update-gate-removal.md`；要恢复「表里所列全部删除」需另行裁定。 |
| D15 | 上游 4.2.0 删掉了 `ConversationStatusPanel` 的 Git 属性（`gitSummary`、`gitDirtyFileCount`、`gitWorktreeChangeSummary`、`onRefreshGit`、`onOpenGitReview`），Git 概览并入「文件变更」胶囊（由快照的 `latestFileChanges` 加 `fileChangesContext` 驱动，一挂载就读工作区服务）；`SessionPane` 反馈单的「当前模型」改读 `draftConfig.modelSelection`。两处都被本仓自有代码碰到：自建的远控时间线适配层 `packages/ui/src/v4/RemoteConversationTimeline.tsx` 还在传这组属性（类型错误）；本仓三个自研测试对 `useDraftConfigControl` 的替身没有 `draftConfig`（10 条用例渲染期崩溃）。 | S6：远控时间线按上游契约适配——不再收这组属性、不传 `fileChangesContext`（它在工作区服务 Provider 之外渲染），补上游 `SessionPane` 同款的 `activityAvatarDismissed` 接线；代价是这个适配层不再有 Git 概览胶囊。三个测试的替身补 `draftConfig: {}`（与 `draftConfigRef.current` 同形），断言未动，补后 13 / 13 通过。远控时间线自台账 77 起没有生产消费方（手机页用官方冻结资源），是否随自建手机页一并退役另行裁定。 |
| D16 | 上游 4.2.0 新增的 E2E `packages/desktop/test/e2e/browser/settings/manual-review/pending/browser-default-browser-setting.test.ts` 过不了上游自己的守卫 `packages/desktop/test/e2eRuntimePaths.test.ts`：它把 Main 的扩展桥状态 handler 换成桩，桩返回的 `extensionDirectory` 写的是系统临时目录下的路径，而守卫禁止 Desktop E2E 源码里出现系统临时目录的绝对路径，豁免集合只收远端容器场景。守卫与这份测试都与上游变换树逐字节相同。把守卫的扫描逻辑（正则、豁免集合、扫描范围都取各树自己的守卫文件）原样搬到三棵树上重放：4.0.0 变换基线 0 个违规，4.2.0 上游变换树 1 个，合并后的本仓也是同一个文件（留档 `gates/S7/guard-upstream-repro.txt`）。守卫在两份测试清单里都有，`pnpm test:drora` 是本合并的段门，不能像 D8 那样只登记不改。 | S7：改那份新测试，守卫不动、不加豁免。桩里的值换成不含系统临时目录的占位路径，带中文注释说明原因。依据：这个值只是设置页展示用的字符串（界面原样打印），用例不断言它，也不在该路径读写；真实实现返回的是应用配置目录下的 `browser-extension`。它是 S7 的 127 个新增件里唯一与上游变换树不逐字节相同的文件。改后守卫经工程入口 8 / 8，`pnpm test:drora` 1722 条通过，`typecheck:e2e` 退出码 0，lint 逐种不变（留档 `gates/S7/fix/`）。这份 E2E 自身没有实跑（见 S7 行的「没有验证的部分」）。替换条件：上游自行修正这份测试后跟随上游。 |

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
| S4 | 2026-12-09。apply 392 条：取上游 300、新增 30、干净合并 40、删除 16（含 D2 的删除决策 1）、冲突 6。D2 的结果：`dynamic-workflow-run-service-fixture.ts` 合并后无人引用，跟随删除；原引用它的用例与上游一致，重复 30 次通过。保全核对：我方有分叉且被改动的 40 个文件，我方相对变换基线新增的 750 行里 744 行合并后在位，不在原位的 6 行是随上游形态丢弃的测试钩子（`beforeActorModelRequest`，该用例改由上游自己的确定性错误注入）；我方删除的 52 行无一被带回。6 个冲突文件按裁决规则解，逐个对变换后的上游复核，差异恰为我方保留的分歧：`migrations.ts` 并集（上游 `0027` 在前、本仓 `9001`–`9004` 在后，`0025` 保持本仓的发布 SQL）；`model-execution.ts` 上游改名在前、本仓 `normalizeOpenAiResponsesInclude` 接线在后；`create-app.ts` 导入并集，Agents Team 装配保留；`read-pdf.ts` 去掉上游已挪走的定义，保留 Windows 模型回显路径规范化 `toModelPath`（相对变换后的上游 7 块）；`runtime-tool-loop.test.ts` 保留 12 处平台化的导入、cwd 与回滚夹具（Windows 兼容改动）；`subagent-background.test.ts` 与变换后的上游逐字节相同。被删模块、夹具与改名符号没有残留引用（架构快照留 S8 重生成）。段门：根锁 frozen 安装、CLI 锁 frozen 安装（补锁后）、CLI typecheck（33 个任务、0 命中缓存）、11 条前置构建、`pnpm db:schema:check`、`pnpm architecture:check` 退出码全 0；`pnpm lint` 退出码 0，诊断集合与 S1 收口一致（规则、文案、文件相同，0 错误，`react-hooks` 与 `react` 两规则计数不变；只有两处行号因缝合提交后移一行：`parity-engine-js.mjs` 443→444、`debundle-engine.mjs` 179→180）；node 单测 480 项（合并前基线 469 项），失败集与基线逐条相同（6 条），新增失败 0；`pnpm typecheck` 退出码 2：完整清单 34 条，全部是跨段倾斜，见「跨段倾斜台账」。CLI 测试 18 个包 94 条失败：合并前基线既有 6 条，相对基线新增 88 条，全部有归属。① 76 条上游自带：同机纯上游 4.2.0 导出树（`git archive 82a618d43`，只做让工作区装得起来的适配）上同样失败。76 是两边用例名做改名归一后的同名失败数，不等于测试源码逐字是上游原文——其中一部分文件带本仓既有分歧（已登记的平台路径与夹具清理，如 `session-persistence.test.ts` 的 27 处），本次没有为了通过而改写、跳过或放宽其中任何一条断言；独立复核抽查 8 条，逐条确认失败原因在两边相同（`cwd` 严格校验 2 条、config mock 缺导出 2 条、夹具缺 `validateActivation`、迁移账本期望停在 25 项 2 条、`0027` 不幂等）。按文件是 `cli-session-control/runtime` 17（D8，S4 落地后仍停在 `cwd`）、`plugin-discovery-protocol` 12、`mcp-ui-connection-ready` 8、`attachment-resume-wire` 5、`session-store` 4、`queue-input-fidelity` / `session-persistence` / cli 的 node:test 各 3、`async-migration-startup` / `chokidar-patch` / `session-database-identity-migration` / `watched-source-real-chokidar-errors` / `product-projection-atomic-transaction` / `tool-contracts` 各 2、其余 9 个文件各 1。其中 `session-persistence` 的 3 条两边实际列表不同（上游树多一条 `context_prefix`），原因是本机存在官方应用的数据目录：上游树读到官方用户指令文件，本仓按裁定读 `.drora` 下同名文件、本机没有，不是代码差异。② 11 条 S8 倾斜：adapters `google-wire` 10 条、bootstrap `auth-login` 1 条，读的是 S8 才落位的内置模型配置，临时放入该配置后定向复跑 `google-wire` 10/10、`auth-login` 整文件 25/25 通过（配置已还原），S8 落位后复验。③ 1 条既有登记的负载敏感计时断言：dynamic-workflow `convergence` 的「projects phase copies of a helper shared by hundreds of phases」，全量负载下 11181 大于上限 10000；这个文件本次没有改动，隔离重复 6 次、整包重复 3 次里 2 次通过，台账 36 登记过同一形态（10989 大于 10000，隔离复跑 17 次全过）。这些失败所在的测试文件不在 `ci.yml`、`cli-sea.yml`、`release.yml` 与两份测试清单里；CI 显式运行的两份 core 测试与 obsidian-plugin 测试本轮通过。留档 `out/upstream-v4.2/gates/S4/`（`fail-classify-r2.txt`、`upstream-run/`、`r1/`、`r2/`）。本段的适配与有意分歧见「段外路径登记」的 S4 各行、台账 108 与 `specs/agents-team.md` 末章。 |
| S4 返修 | 2026-12-09，独立复核后的唯一一轮返修，结论见「独立复核记录」。blocking（ZBot 派发执行的手机推送过滤跨段倾斜）：观察器与规则文档提前落位，探针落位前 7 个场景里 5 个不符合上游口径、落位后 9/9 符合（返修时补了断流后的恢复快照等 2 个场景；初稿把补齐后的 9 写进了返修前记录），desktop host 工程类型检查只剩 `host/index.ts` 的 3 条 S5 倾斜。上轮复核的 minor 是 7 条（初稿写成六条，返修提交说明里也写错、无法改写，以本记录为准）：A1、C1 是事实与格式更正，H1–H5 是本表上一行与台账 108 的措辞与口径更正（段门实际状态、lint 口径、冲突记录按文件、76 条的口径、S8 倾斜复跑计数）。提示两条：⑥ 的收尾断言改为按 memberName 观察 alice；五处实证引用去掉会话标识。复验：团队运行时用例重复 40 次全过，`tests/team` 224 条、bootstrap 团队相关 21 条通过，插件时钟用例 30 次、计时断言隔离 6 次全过；逐次日志留档在 `out/upstream-v4.2/gates/S4/review-evidence/`（不入库）。 |
| S5 | 2026-12-09。apply 80 条：取上游 33、新增 32、干净合并 9、冲突 6（12 块）、删除 0、决策 0。保真核对：取上游 33 件的落盘内容与上游变换树逐字节相同（我方原稿与变换基线也逐字节相同）；新增 32 件里 31 件逐字节相同，唯一例外是按 D10 改了夹具接法的 `auto-update-rollback-pending-smoke.mjs`（初稿写成两件全同，S5 返修更正）；干净合并 9 件里 7 件的我方分歧（行增删多重集）合并前后一致，另 2 件是 S2 与 S4 返修提前落位的 `exportLogs.ts` 与 `windowHostSessionsIndexObserver.ts`：观察器相对父提交无差异；`exportLogs.ts` 在 S2 只提前落位了 `contentPolicy: "model-io"` 一行，本段合入其余共享脱敏重构（相对父提交 +5 / −409），本段落盘内容与上游变换树全等（初稿写成「相对 HEAD 无差异」，S5 返修更正）。四方向核对（取上游、干净合并、冲突共 48 件）：我方相对变换基线新增 466 行，合并后不在的 6 行；我方删除 249 行，又出现的 1 行；上游新增 2358 行，合并后不在的 8 行；上游删除 708 行，仍在的 0 行。不在与又出现的 15 行逐行有解释：冒烟夹具的导入行与 4 行不再适用的修复（D12）、第二实例调用处改写的 3 行注释（D11）、附件路由函数的守卫 5 行与形参及 3 处实参（D11）、上游新写的三元分支里碰巧同形的 `: undefined;`。冲突 6 件按裁决规则解，逐个对变换后的上游复核：`electron-builder.config.js`、`autoUpdater.ts`、`desktopDeepLinkUrl.ts` 三件（+167/−17、+11/−98、+12/−6）的我方分歧合并前后逐行一致；`desktopCuaHelperInstaller.ts` 取上游的直接调用（services 侧的包装层已随 S1 删除，架构归一在引擎安装器内完成），补回安装根路由、随包构建身份、adhoc 分发放行三项，多 2 行说明注释；`main/index.ts` 取上游「deep link 与附件都处理、不早退」的结构，去掉强更守卫的两个依赖与 `logger`，并去掉上游新函数 `routeOpenAttachmentPaths` 里的强更守卫（D11）；`auto-update-source-security-smoke.mjs` 的签名检查块整块取上游重写后的验签流程（D12）。裁决删除面在 `packages/desktop` 的代码引用零命中，范围是启动强更守卫、manifest provider、JWT 凭据链三个符号族（冒烟脚本里的注入值与既有 E2E 登录夹具除外）；`autoUpdater.ts` 里只服务于强更的导出面（`requestForceAutoUpdate` 等）不在这次核对范围内，它们合并前就在、没有调用方，处置见 D14。段门：desktop 五个工程（main、host、remote-main、renderer-services、pet）typecheck 0 错，e2e 工程 3 条是 S7 倾斜；放入一个类型错误的探针文件时 tsc 退出码 2（门禁自检）。`pnpm typecheck` 退出码 2：完整清单 26 条，全部是跨段倾斜（S6 23、S7 3），本段 0、合并清单外 0，S5 的 8 条已随段落位消失、没有新增，见「跨段倾斜台账」。`pnpm lint` 退出码 0，诊断集合与 S4 收口一致（712 条 / 515 种，新增 0、消失 0；错误 0；`exhaustive-deps` 347、`rules-of-hooks` 20 不变；本段没有改动 React 组件或 hooks）。`pnpm architecture:check` 退出码 0。node 单测与合并前基线逐条相同（失败 6 条），新增 0；`pnpm test:drora` 248 个文件 1714 条通过，既有跳过 2 个文件 9 条。Helper 包测试 109 项、108 通过、1 条是既有的本机参照漂移。runtime-host 构建测试 5 项、4 通过、1 项 Windows 原生件跳过。更新器冒烟（逐次日志留档在 `out/upstream-v4.2/gates/S5/smoke-repeat/`，不入库）：`auto-update-source-security-smoke` 三变体 25 PASS，重复 10 次全过；`auto-update-rollback-pending-smoke`（上游 4.2.0 新增，夹具按 D10 适配）4 个场景全过，重复 10 次全过；`auto-update-ca-constraints-smoke` 34 / 34、`project-token-retry-after-smoke` 6 / 6、`auto-update-install-reentry-smoke` PASS，各重复 3 次全过；`chrome-extension-bridge-smoke`（上游 4.2.0 新增）3 次都返回 ok；`test:installer-nsh-smoke` 只在 Windows 运行，本机跳过。两份清单里与本段相关的 6 个桌面测试 50 条：47 通过、2 条 Windows 专属件跳过、1 条失败——`windowsInstallerCompile.test.ts`，是 S7 倾斜（见「跨段倾斜台账」），S7 落位后复验。**既有失败（不是本段引入）**：`auto-update-network-smoke.mjs` 在 `pss-sha256` 场景失败。它的输入本段没有改动（脚本与唯一捆绑的源码文件 `desktopNetworkPolicy.ts` 相对 HEAD 零差异），不在规格列的五项冒烟里；现象是本仓的证书校验回调对这张 RSA-PSS 叶证书返回 0，随后的 HTTPS 请求却握手失败（`net_error -202`）。原因没有查实（假设：macOS 的平台证书校验环节不接受 RSA-PSS 叶证书）。按落盘的 `result.json` 复算，冒烟的断言里只有这一条不符，34 个边界里其余 33 个与期望一致（初稿写成 34 个，S5 返修更正）。留档 `out/upstream-v4.2/gates/S5/`（`r1/`、`r2/`、`smoke-repeat/`、`rollback-ab/`、`nsis-ab/`、`cross-seam/`）。 |
| S5 返修 | 2026-12-09，提交 `638a07a44`。第二轮独立复核后的唯一一轮返修，复核结论见「独立复核记录」。四条 blocking 的处理：**E1**（设置页数据目录迁移）与 **E2**（本地预览的外部打开、设计写回）是有后果的跨段倾斜，按「段外路径登记」提前落位（D13）。E2 的前后对照探针执行的是提交与工作树里的原文（Main 的 `createBrowserLocalPreview().sourceUrl`、写回钩子的合并前版与返修后版、从两版 `UnifiedBrowserView.tsx` 里切出的 `handleOpenExternal`），18 个场景全部符合期望：合并前，写回钩子对「签名主机名不变、源目录换成目录外」的预览地址 `canWrite` 为真并真的读写了目录外的 `evil.html`，外部打开把目录外的 `evil.command` 交给系统；返修后两处都不再触碰（不读、不写、不打开），合法地址照常读写、打开；Main 对签名不符、签名后源目录被换成指向目录外的符号链接、源文件是目录外文件的硬链接（`nlink` 2）都返回空。E1 只把 S6 `SettingsPage.tsx` 里的调用块与依赖数组换成上游写法（与上游变换树逐字对账）；桌面侧接线（`desktopPlatform.ts` → preload → `desktopMainIpcPlatform.ts` → Main 的 `updateDataBaseDirForWindow`）本段已在位，只做了静态核对。**D1** 查明来历后更正规格而不是重新删除（D14）。**B1** 三处纯注释与空行差异跟上游：`desktopOAuthDeepLink.ts` 第 353 行注释恢复上游的 scheme 措辞、补回上游解释 Windows 参数边界的两行注释，`electron-builder.config.js` 删掉多出的空行。minor 与提示：S4-G1、S5-G1、S5-G2 是记录更正（本表与「段外路径登记」的 S4 返修行、本表 S5 行、裁定表 D12）；S4-G2 补 `allowlists/S4.txt` 六条；S5-D2 在更新通道规格写明；S5-G3 补留档（`gates/S5/fix/`：E2 探针、两版 `installer.nsh` 的编译原始输出——合并前版 `warning 6000` 0 次、S5 版 1 次、网络冒烟两次运行的 `result.json` 与离线复算、typecheck 门禁自检——带探针退出码 2、移除后 0）。段门：desktop 六个工程与 S5 收口时相同（e2e 的 3 条是 S7 倾斜）；UI typecheck 23 条与 S5 收口清单逐条相同（全是 S6 倾斜）；完整 `pnpm typecheck` 26 条与 S5 收口逐条相同；Hooks 专项扫描 383 条 / 146 文件，相对 S5 收口的基线新增 0、消失 0，四个改动的 React 文件与 hooks 没有新诊断；`pnpm lint` 712 条 / 515 种、0 错误，与 S5 收口相比只有两条 `max-lines` 的行数文案随改动变化（`UnifiedBrowserView.tsx` 1398 → 1413 行、`SettingsPage.tsx` 2387 → 2390 行）；`pnpm architecture:check` 违规 0；node 单测相对合并前基线新增失败 0；`pnpm test:drora` 248 个文件 1714 条通过。`autoUpdater.ts`、冒烟脚本与更新通道配置在返修里没有改动，更新器冒烟没有重跑，沿用 S5 的结果。没有验证的部分：数据目录迁移与两个预览特权操作的桌面 E2E（上游为 ZP-20261117-05 写的两份 E2E 在 S7，落位后复验）；网络冒烟没有在合并前的提交上实跑，判定为既有失败的依据是被测输入逐字节未改与运行时未变。 |
| S6 | 2026-12-09。apply 237 条：取上游 165、新增 37、干净合并 25、删除 2（`project-sidebar/ManagedWorktreesDialog.tsx` 与 `useManagedWorktrees.ts`，跟随上游删除，无残留引用）、冲突 8（14 块）、决策 0。S5 返修提前落位的四件如预期：写回钩子、`useBrowserDesignMode.ts`、`UnifiedBrowserView.tsx` 落位后与上游变换树逐字节相同，`SettingsPage.tsx` 的迁移调用块只有一处。保真核对：四方向（198 个文本文件）我方新增 1060 行合并后全部在位，我方删除 76 行无一被带回，上游新增 8146 行里不在的 1 行、上游删除 2579 行里仍在的 0 行；不在的那一行是 `workspaceSidePane.ts` 联合类型的分号位置（上游把 `AttachmentPreviewSidePaneTab;` 接在 `WorkflowArtifactSidePaneTab` 之后，本仓在后面还有 Team 的两个成员，分号顺延到最后一项）。8 个冲突文件（侧栏五件、`App.tsx`、`useAppPanels.ts`、中英两份文案表）按「上游在前、我方在后」取并集；解后相对上游变换树的差异与合并前我方相对变换基线的差异逐行多重集相同（`workspaceSidePane.ts` 只差上面那一处分号）。段门：`pnpm --dir packages/ui typecheck` 0 错；en / zh 键差 0；`pnpm test:drora` 248 个文件 1714 条通过；完整 `pnpm typecheck` 3 条，全是 S7 倾斜（desktop E2E helper），本段 0、清单外 0，S6 的 23 条已随段落位消失；node 单测相对合并前基线新增失败 0；`pnpm lint` 700 条 / 504 种、0 错误，相对 S5 返修后新增 21 条、消失 33 条——新增里 9 条上游自带，10 条是 `max-lines` 的行数文案随本仓多出的特性行变化，2 条是 `SessionPane.tsx` 同一回调的同一组缺失依赖（名字相同、列举顺序不同）；Hooks 专项扫描（11 个源码目录）371 条 / 141 文件（`exhaustive-deps` 353、`rules-of-hooks` 18），相对 S5 收口新增 10 条、消失 22 条，新增的 10 条里 8 条上游自带、2 条是上面那两条，本段适配的四个文件没有 Hooks 诊断。上游新增的 5 个语种（es-ES、hi-IN、id-ID、pt-BR、tr-TR）照上游写法以 `{ ...en-US, ...该语种 }` 合并，本仓自研键只在 en / zh 两份表里，其余 8 个语种回退 en-US（与台账 28 的先例相同）。**本仓自有代码的两处适配（D15）**：第一轮段门里 UI typecheck 报 `RemoteConversationTimeline.tsx` 1 条（不在任何段，必须当场处理）、`pnpm test:drora` 3 个自研测试文件 10 条失败（都是 `draftConfig` 替身缺成员导致的渲染期崩溃），按 D15 适配后第二轮全部通过；三个测试定向复跑 13 / 13，远控时间线的既有测试 `packages/mobile-web/test/remoteFrame.test.ts`（不在两份清单里）适配前后各跑一次都通过。`pnpm architecture:check` 2 条违规是策略文件在 S8 的倾斜（`conversation-share-interaction` 的公开入口 `ConversationShareWarningGroups.tsx`、`managed-worktrees` 的 `settings-scope` 与 `resource-manager` 依赖；上游策略里都有对应条目），S8 落位后复验。S6 到后续各段的跨段排查（三种口径，留档 `out/upstream-v4.2/gates/S6/cross-seam/`）：第一种口径 S6 新引入的 16012 个标识符里被 S7、S8 的新增行引用 1459 个，这一口径太宽，只作索引不作结论；第二种口径 S6 新增的 251 个属性 / 参数名里被后续段生产代码引用的 15 个都是通用词；第三种口径 13 处字面量都是 UI 内部的枚举；没有发现有后果的倾斜。留档 `out/upstream-v4.2/gates/S6/`（`r1/`、`r2/`、`conflict-residual/`、`cross-seam/`、`remote-frame/`）。没有验证的部分：本仓自研侧栏与团队接线在浏览器里的实际交互（只有单元测试覆盖）；上游为预览验签修复写的两份 E2E 在 S7。 |
| S7 | 2026-12-09。apply 287 条：取上游 157、新增 127、干净合并 2、删除 0、冲突 1、决策 0；改动路径 254 个（未提交时 257 个，含两个未跟踪目录与一份规格）。冲突只有 E2E 覆盖矩阵 `docs/testing/conversation-session-e2e-coverage-matrix.md` 一块：上游在这一处删了一个多余空行，本仓在同一处插了「Persona v5 覆盖计划」一节；保留本仓这一节，段落前后各留一个空行，已是上游的单空行形态。保真核对：四方向（160 个文本文件）我方新增 88 行合并后全部在位，我方删除 1 行未被带回，上游新增 9108 行全部在位，上游删除 1954 行里仍在的 0 行。四方向核对不覆盖新增件，新增件另做逐字节核对：127 个里 126 个与上游变换树逐字节相同，唯一不同的是按 D16 改过的那一份。改名两端对账：上游 4.0.0→4.2.0 只有一对改名（`packages/shared/src/feedbackPrivacy.ts` → `feedback-privacy/feedbackPrivacy.ts`，S1），旧路径不在、新路径与上游变换树逐字节相同、无残留引用；上游删除的 21 个路径在当前树里都已不在。段门：`pnpm --dir packages/desktop typecheck:e2e` 退出码 0（S6 收口时的 3 条倾斜已消失）；桌面工程测试 `windowsInstallerCompile` 1 / 1（S5 收口时登记的倾斜已收敛）、`codingPlanUpgradeMockServer` 28 / 28；`cdnPreloadScript` 15 / 15 超时失败，被测脚本 `scripts/cdn-preload.sh` 排在 S8——临时放入 S8 版脚本后 15 / 15 通过，已还原，S8 落位后复验；`test:installer-nsh-smoke` 只在 Windows 运行，本机跳过。**上游自带的守卫失败与处置（D16）**：第一轮 `pnpm test:drora` 有 1 条失败——上游的 Desktop E2E 运行时路径守卫抓到上游 4.2.0 新增的 `browser-default-browser-setting.test.ts` 在源码里写了系统临时目录下的路径。守卫与这份测试都与上游变换树逐字节相同；把守卫的扫描逻辑原样搬到三棵树上重放，4.0.0 变换基线 0 个违规、4.2.0 上游变换树 1 个、合并后的本仓也是同一个文件。处置是改那份新测试的桩值，守卫不动、不加豁免。改后守卫经工程入口 8 / 8；`pnpm test:drora` 250 个文件里 248 个通过、2 个跳过（只在 Windows 运行的两份安装器测试），1731 条里 1722 条通过、9 条跳过（与 S6 收口时相同的 9 条：上面两个文件各 1 条，`upstreamReplayServer` 1 条，`powershell-command` 5 条，`e2eAtomicJsonFile` 1 条），退出码 0。完整 `pnpm typecheck` 0 条（`tsc -b` 退出码 0、被跳过的项目 0 个，session-control、remote-main、zcode-cua、CLI bootstrap 四份单独清单都退出码 0，完整报错清单 0 条；D16 改动后重跑，结果相同），S6 收口时的 3 条倾斜（都在桌面 E2E 测试里）已随本段落位。`pnpm lint` 700 条 / 504 种、0 错误，退出码 0，与 S6 收口逐种相同。Hooks 专项扫描（11 个源码目录）371 条 / 141 文件（`exhaustive-deps` 353、`rules-of-hooks` 18），与 S6 收口逐条相同（本段不改源码目录里的组件与 hooks）。node 单测：基线失败 6 条，本次失败 6 条，新增 0 条、消失 0 条。`pnpm architecture:check` 仍是 S6 登记的那 2 条违规（策略文件在 S8），S8 落位后复验。推送门的增量测试选择（`pnpm test:engineering:affected --scope push --dry-run`）要求干净工作区，S7 提交后补做，结果记在 S8。UI 浏览器验收（`packages/ui/test/browser/manual-review/pending/`，Vite 加无头 Chromium 对夹具截图并断言；上游随 4.2.0 新增或改写、可独立运行的 9 个文件逐个运行）：`composer-status-capsules` 158、`tool-summary-groups` 36、`new-task-rendering` 26、`git-action-lifecycle` 20、`start-plan-bucket-reminder` 18、`composer-menu-dismiss` 8、`new-tab-recent-grid` 1、`workspace-git-context` 1、`worktrees-settings` 1，共 269 条全部通过。**这些文件的第一条用例在「上一次运行的是别的文件」时会超时**：Vite 因配置变化重新优化依赖并重载页面，第一条用例等不到元素（3 个文件复现，各 30 多秒）；同一文件连续再跑一遍不再重新优化，全部通过（留档 `gates/S7/r1/consecutive-*`）。同目录另有 5 个文件要连桌面调试端口（`connectOverCDP` 9229），本机没有运行中的桌面包，不在本轮范围；`agent-placeholder` 不在清单里，并行负载下超时过一次，单独连续两遍都通过。清单外还有 234 条 desktop E2E（wdio）与 `wdio.conf.ts`，需要构建桌面包才能运行，本轮没有实跑，包括上游为预览验签修复写的两份和 D16 改过的那一份。留档 `out/upstream-v4.2/gates/S7/`（`r1/`、`both-sides-check.txt`、`guard-upstream-repro.txt`、`fix/`）。 |

### 独立复核记录

| 范围 | 结论与处理 |
| --- | --- |
| S1 与缝合提交 | 2026-12-09，本机 codex（`codex/gpt-6.2-sol`，只读沙箱，约 10 分钟；结果在集成工作区 `out/upstream-v4.2/gates/review/`，不入库）。逐条核对：S1 清单里取上游 111、新增 16 与变换树逐字节一致，删除 2 确已删除；16 个干净合并文件保留我方新增 654 行与上游新增 355 行，冲突标记 0；提交路径 149 个恰为清单 145 加段外登记 4。缝合提交：独立切出两份官方引擎段得到同样的 10 个变更块（+53 / −35），7 处行号对得上；新锚按口径重建逐字节一致，整件与正文哈希与规格一致；对照工具 EQUAL 600 / DIFF 7，24 条测试通过。结论：缝合通过；S1 不通过，1 条 blocking 加 7 条 minor。blocking 是反馈归档的脱敏倾斜，已在 S2 提前落位并本地实测（落位前归档条目含正文，落位后不含）。minor 里属实的 4 处事实错误已更正：引擎模块计数、`app.asar` 两处偏移（初稿写成了 `readExecutableArchs` 的命中位置；当时更正写的 318397298 与 320236404 是开引号，名称首字节是 318397299 与 320236405，调用起点是 318397293 与 320236399，见下面对 S4 复核 A1 的记录）、语种数是十、S1 版 D1 把引擎增量算进「只有版本与构建标识差异」；D1 与台账 108 的行为结论已在缝合提交更正，缝合提交的提交说明与台账 109 初稿里的两处偏移以本记录为准。其余 3 条是已登记、待 CUA 对齐战役重钉的旧钉值（Helper JS 对照基线、`in-process-restoration` 测试钉值、R3 对照锚）。S1 的返修只有提前落位的这一行，与上游逐字一致；它的复核并入下一轮（S2 与 S4 收口后一并送审），通过前 S1 记为「返修待确认」。 |
| S1 返修、缝合提交、S2 与 S4 | 2026-12-09，本机 codex（`codex/gpt-6.2-sol`，只读沙箱，约 14 分钟；结果在集成工作区 `out/upstream-v4.2/gates/review/s4-review.json`，不入库）。S1 返修、缝合提交、S2 通过。S4 不通过：1 条 blocking 加 7 条 minor（A1、C1、H1–H5；初稿写成 6 条）、2 条提示。blocking 是 ZBot 派发执行的手机推送过滤跨段倾斜，已提前落位并复验（见「段外路径登记」S4 返修行）。minor：A1 两处偏移的口径——独立复测（读同一份 `app.asar`，sha256 与长度一致）调用起点 318397293 与 320236399、开引号 318397298 与 320236404、名称首字节 318397299 与 320236405，均从零起算；此前把开引号写成了「注解起点」「名称起点」，三处已统一为名称首字节并分别记录两处调用，缝合提交说明里的两处偏移不属实、无法改写，以本记录为准。C1：`official-plugin-definitions.ts` 一处只删空行的旧差异，已恢复。H1–H5：实施记录与台账的五处措辞与口径，已更正。提示 D1、G1 已处理。复核员同时确认：S4 清单取上游 300、新增 30 与变换树逐字节一致，删除 16 已删；40 个干净合并文件与 6 个冲突文件的差异逐块对应到登记过的本仓特性；提交路径 401 恰为清单 392 加段外登记 9，冲突标记 0；永久删除迁移的摘要独立复算一致（两棵树的 0025 只差 scheme 字面量，展开后 44 处）；抽查的 8 条上游自带失败逐条确认原因在两边相同；S4 新增行里未发现真实凭据、真实用户资料、内部服务地址或当前机器路径。复核员未能独立复算的部分：Agents Team 的重复次数、插件时钟 30 次与计时断言隔离 6 次（当时只有口述数字），已在返修里逐次留档。返修的复核并入下一轮（S5 收口后一并送审），通过前 S4 记为「返修待确认」。第二轮复核已确认 S4 返修通过。 |
| S4 返修与 S5 | 2026-12-09，本机 codex（`codex/gpt-6.2-sol`，只读沙箱，约 15 分钟；结果在集成工作区 `out/upstream-v4.2/gates/review/s5-review.json`，不入库）。S4 返修通过。S5 不通过：4 条 blocking（E1 数据目录迁移、E2 预览特权操作、D1 强更专用导出面、B1 三处注释与空行）、4 条 minor（S4-G1 探针计数与 minor 数、S4-G2 段外路径未登记、S5-G1 保真记录两处不实、S5-G2 D12 不实）、2 条提示（S5-D2 通道偏好在 GitHub 通道下的实际效果、S5-G3 留档缺口）。十条逐条独立核实，全部属实，处理见实施记录的 S5 返修行与裁定表 D13、D14。复核员同时确认：S5 清单取上游 33 件与变换树逐字节一致，新增 32 件里只有 D10 夹具不同；四方向核对按去首尾空白后的行差分独立复算为 466 / 249 / 2358 / 708，残差 6 / 1 / 8 / 0，与留档一致；6 个冲突文件与 9 个干净合并文件的差异逐块对应到登记过的本仓特性；三种口径 1724 / 869、126 / 17、5 处独立复算一致；S5 收口的段门数字从原始日志复算一致；S5 与 S4 返修的新增行和提交说明里没有凭据、真实用户数据、内部服务地址或本机路径。返修的复核并入下一轮（S6 收口后一并送审），通过前 S5 记为「返修待确认」。 |
