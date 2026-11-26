# v4.0.0 差距清单

- 基线 `fec975905`，目标 `a4b444514`，集成基线 `e11a32ef4a6ee7cc336d0cabaf3507aaaad0928e`。
- 逐路径分类见 [01 清单](01-merge-inventory.tsv)，处理顺序见 [迁移规格](../../specs/upstream-v4.0.0-migration.md)。

## 1. 初次预演的冲突与待执行决策

共 75 件，其中 58 件冲突、15 件保护区决策、2 件删除决策。D1 至 D3 的产品裁定已登记，段执行时逐路径落位。

### S1（13 件）

- `packages/services/src/feedback/feedbackLogArchive.ts` · `conflict`（1 个冲突块）
- `packages/services/src/node.ts` · `conflict`（1 个冲突块）
- `packages/services/src/plugins/pluginManagement.ts` · `conflict`（2 个冲突块）
- `packages/services/src/plugins/pluginManagementService.ts` · `conflict`（2 个冲突块）
- `packages/services/src/drora-agent/droraAgent.ts` · `conflict`（3 个冲突块）
- `packages/services/src/drora-agent/droraAgentPluginParams.ts` · `conflict`（1 个冲突块）
- `packages/services/src/drora-agent/droraAgentService.ts` · `conflict`（4 个冲突块）
- `packages/shared/src/clientConfig.ts` · `conflict`（2 个冲突块）
- `packages/shared/src/protocol.ts` · `conflict`（1 个冲突块）
- `packages/shared/src/runtimeEnv.ts` · `conflict`（1 个冲突块）
- `packages/shared/src/validationAppSettings.ts` · `conflict`（2 个冲突块）
- `packages/shared/src/drora-protocol/index.ts` · `conflict`（1 个冲突块）
- `packages/drora-server-cli/src/packaging/stageArchives.ts` · `conflict`（1 个冲突块）

### S9（6 件）

- `packages/zcode-cua/broker-in-process.d.ts` · `zone-decision`（`cua-limited`）
- `packages/zcode-cua/broker-in-process.js` · `zone-decision`（`cua-limited`）
- `packages/zcode-cua/broker-socket-path.d.ts` · `zone-decision`（`cua-limited`）
- `packages/zcode-cua/broker-socket-path.js` · `zone-decision`（`cua-limited`）
- `packages/zcode-cua/package.json` · `zone-decision`（`cua-limited`）
- `packages/zcode-cua/test/availability.test.ts` · `zone-decision`（`cua-limited`）

### S4（23 件）

- `apps/drora-cli/packages/adapters/src/exec/shell-init-snapshot.ts` · `conflict`（2 个冲突块）
- `apps/drora-cli/packages/adapters/tests/credential-security-linux-fallback.test.ts` · `delete-decision`
- `apps/drora-cli/packages/adapters/tests/shell-init-snapshot.test.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/bootstrap/src/app/create-app.ts` · `conflict`（6 个冲突块）
- `apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.ts` · `conflict`（2 个冲突块）
- `apps/drora-cli/packages/bootstrap/src/drora-protocol-v4/product-projection.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/bootstrap/src/drora-protocol/plugins.ts` · `conflict`（2 个冲突块）
- `apps/drora-cli/packages/bootstrap/src/drora-protocol/server.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/bootstrap/tests/dynamic-workflow-run-service.test.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/bootstrap/tests/plugins.test.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/bootstrap/tests/session-persistence.test.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/cli/tests/plugin-host-entry.test.mjs` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/contracts/package.json` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/core/src/runtime/helpers/runtime-provider-request-messages.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/core/src/runtime/methods/turn-loop.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/core/tests/runtime-compact.test.ts` · `conflict`（2 个冲突块）
- `apps/drora-cli/packages/core/tests/subagent-tool-events.test.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/node-repl-host/src/server.ts` · `conflict`（1 个冲突块）
- `apps/drora-cli/packages/zcode-cua-plugin/.zcode-plugin/plugin.json` · `zone-decision`（`verbatim`）
- `apps/drora-cli/packages/zcode-cua-plugin/docs/computer-use.md` · `zone-decision`（`verbatim`）
- `apps/drora-cli/packages/zcode-cua-plugin/package.json` · `zone-decision`（`verbatim`）
- `apps/drora-cli/packages/zcode-cua-plugin/scripts/computer-use-client.mjs` · `zone-decision`（`verbatim`）
- `apps/drora-cli/packages/zcode-cua-plugin/skills/computer-use/SKILL.md` · `zone-decision`（`verbatim`）

### S5（4 件）

- `packages/desktop/src/host/index.ts` · `conflict`（1 个冲突块）
- `packages/desktop/src/main/index.ts` · `conflict`（2 个冲突块）
- `packages/desktop/tsconfig.main.json` · `conflict`（1 个冲突块）
- `packages/desktop/tsup.config.ts` · `conflict`（1 个冲突块）

### S6（15 件）

- `packages/ui/src/App.tsx` · `conflict`（1 个冲突块）
- `packages/ui/src/ToolCallBlocks/renderers/agentHelpers.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/git-graph/GitGraphPane.tsx` · `conflict`（2 个冲突块）
- `packages/ui/src/hooks/useRemoteConnectionLogs.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/i18n/locales/en-US.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/i18n/locales/zh-CN.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/lib/settingsNavigation.ts` · `conflict`（3 个冲突块）
- `packages/ui/src/settings/settingsPageConfig.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/settingsPageHelpers.tsx` · `conflict`（2 个冲突块）
- `packages/ui/src/v4/ConversationComposer.tsx` · `conflict`（3 个冲突块）
- `packages/ui/src/v4/ConversationStatusPanel.tsx` · `conflict`（9 个冲突块）
- `packages/ui/src/v4/ConversationTimeline.tsx` · `conflict`（2 个冲突块）
- `packages/ui/src/v4/SessionPane.tsx` · `conflict`（6 个冲突块）
- `packages/ui/src/v4/conversationLayout.ts` · `conflict`（1 个冲突块）
- `packages/ui/src/v4/conversationStatusPanelModel.ts` · `conflict`（1 个冲突块）

### S7（3 件）

- `docs/testing/conversation-session-e2e-coverage-matrix.md` · `conflict`（1 个冲突块）
- `packages/desktop/test/e2e/helpers/conversation-session.ts` · `conflict`（1 个冲突块）
- `packages/desktop/test/e2e/remote-control/authentication/manual-review/pending/web-remote-control-auth-gate.test.ts` · `delete-decision`

### S8（11 件）

- `.agents/skills/feature-boundary-planner/references/drora-feature-graph.yaml` · `conflict`（1 个冲突块）
- `.oxlintrc.json` · `conflict`（1 个冲突块）
- `THIRD-PARTY-NOTICES.md` · `zone-decision`（`verbatim`）
- `architecture-policy.yaml` · `conflict`（7 个冲突块）
- `docs/conversation-session-case-catalog.md` · `conflict`（1 个冲突块）
- `package-lock.json` · `zone-decision`（`verbatim`）
- `package.json` · `conflict`（2 个冲突块）
- `pnpm-lock.yaml` · `zone-decision`（`verbatim`）
- `scripts/architecture/upstream-snapshot.json` · `conflict`（165 个冲突块）
- `scripts/audit-conversation-session-case-coverage.mjs` · `conflict`（1 个冲突块）
- `third-party/inventory.json` · `zone-decision`（`verbatim`）

## 2. 改名源端的本地改动

- `packages/desktop/test/e2e/remote-control/authentication/manual-review/pending/web-remote-control-auth-gate.test.ts` → `packages/desktop/test/e2e/remote-control/authentication/web-remote-control-auth-gate.test.ts`（`R094`，源端 `DEL-KEEP`）。

S7 先把 auth-gate 的 14 行本地守卫迁到新路径再删旧路径。其余 99 对源端等于变换基线。另有一件真实删除的源端带本地修改，即 S4 的 Linux credential fallback，后续按官方新测试的 Win32 守卫证据处置。

## 3. 黄金残差初步归属

口径是 OURS 相对变换基线。既有 v3.17.1 归属规则只作盘点线索，语义归属由各段核对。

- `D-frozen` 6011
- `B-shared` 1611
- `A-feature` 603
- `E-engineering` 232
- `needs-owner-review` 178
- `E-history` 168

## 4. 改名规则缺口的修复状态

- 已补 D2 保护。`cdn-zcode.z.ai/zcode/preinstalled-tools`、`zcode-tool-resource.json`、`zcode/constraints.txt`、`zcode-python`、`zcode-soffice`、`zcode-python-ok` 和 `/__zcode_python_install__` 原样保留。
- 已补官方域名 `cdn.zcode-ai.com`、`studio.zcode-ai.com`，图标对象目录 `/zcode/official-plugin/assets/zcode-guide/`，以及内建配置 `cdn-zcode.z.ai/zcode/config/zcode-builtin.json` 的占位。转换器回归覆盖这些身份。
- 基线已有待修实现。`.env.example:14`、`packages/desktop/test/cdnPreloadScript.test.ts:43–45,118,147` 和 `packages/desktop/test/tsupChunkIsolation.test.ts:117` 使用了错误的 `cdn-zcode.z.ai/drora/electron/releases`，留待对应产品段。该差异归待修实现。

## 5. 后续段门

- S9 先恢复真实进程内 broker，S4 同步 SEA addon 资产路径、本地 CLI 锁及 `scripts/native-binary-archs.mjs` 例外。
- S7 更新 E2E 迁移后的路径与两份工程清单，移除被上游删除的 `prepareAgentNodeBundle.test.ts`，旧测试清单生成器留待工程段处理。
- 基线已有两件可执行位漂移，涉及 design-plugin 的 `hooks/design-rules` 和 `hooks/run-hook.cmd`。S0 引擎已传递 mode，产品文件由对应段修正。
- 两侧 bundle 对账留到终段。官方输入是本机 4.0.0 发行 bundle，Drora 输入取集成后构建产物。
