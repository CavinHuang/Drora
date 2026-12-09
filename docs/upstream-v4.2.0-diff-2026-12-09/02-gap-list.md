# v4.2.0 差距清单

- 基线 `a4b444514`（v4.0.0），目标 `82a618d43`（v4.2.0），集成基线 `d313c45bd6d7afc29187cc6a8b96cd65416bba43`。
- 逐路径分类见 [01 清单](01-merge-inventory.tsv)，切段规则见 [03](03-segment-rules.json)，处理顺序与段门见[迁移规格](../../specs/upstream-v4.2.0-migration.md)。
- 上游是单个整包同步提交，没有 v4.1.x 的独立提交与标签。分类器口径：FAST-FORWARD 902、NEW-TEXT 245、THREE-WAY 123、NEW-BINARY 25、DEL-FOLLOW 20、DEL-KEEP 1，共 1316 条（含 1 对改名的两端）。

## 1. 初次预演的冲突与待执行决策

共 29 件：24 件冲突、4 件逐字区生成物、1 件删除决策。改动量按「变换后的 v4.0.0 基线」计量，已去除品牌改名噪音。

| 段 | 结局 | 路径 | 冲突块 | 我方相对基线 +行/-行 | 上游 v4.2.0 +行/-行 |
| --- | --- | --- | ---: | ---: | ---: |
| S4 | `conflict` | `apps/drora-cli/packages/adapters/src/model/model-execution.ts` | 1 | +22/-2 | +68/-3 |
| S4 | `conflict` | `apps/drora-cli/packages/adapters/src/storage/session-store/migrations.ts` | 1 | +254/-1 | +7/-0 |
| S4 | `conflict` | `apps/drora-cli/packages/bootstrap/src/app/create-app.ts` | 1 | +89/-17 | +38/-15 |
| S4 | `conflict` | `apps/drora-cli/packages/core/src/tool/handlers/read-pdf.ts` | 1 | +14/-7 | +6/-9 |
| S4 | `conflict` | `apps/drora-cli/packages/core/tests/runtime-tool-loop.test.ts` | 1 | +31/-22 | +1384/-226 |
| S4 | `conflict` | `apps/drora-cli/packages/core/tests/subagent-background.test.ts` | 1 | +76/-0 | +226/-5 |
| S4 | `delete-decision` | `apps/drora-cli/packages/bootstrap/tests/dynamic-workflow-run-service-fixture.ts` |  | +11/-3 | +0/-0 |
| S5 | `conflict` | `packages/desktop/electron-builder.config.js` | 1 | +168/-17 | +36/-7 |
| S5 | `conflict` | `packages/desktop/scripts/auto-update-source-security-smoke.mjs` | 4 | +26/-21 | +71/-38 |
| S5 | `conflict` | `packages/desktop/src/main/autoUpdater.ts` | 4 | +11/-103 | +205/-35 |
| S5 | `conflict` | `packages/desktop/src/main/desktopCuaHelperInstaller.ts` | 1 | +18/-0 | +5/-10 |
| S5 | `conflict` | `packages/desktop/src/main/desktopDeepLinkUrl.ts` | 1 | +13/-6 | +55/-1 |
| S5 | `conflict` | `packages/desktop/src/main/index.ts` | 1 | +127/-89 | +396/-77 |
| S6 | `conflict` | `packages/ui/src/App.tsx` | 1 | +30/-1 | +3/-0 |
| S6 | `conflict` | `packages/ui/src/app-shell/AnimatedSidePanePanel.tsx` | 4 | +46/-0 | +124/-43 |
| S6 | `conflict` | `packages/ui/src/app-shell/SidePaneTabTrigger.tsx` | 1 | +25/-0 | +39/-27 |
| S6 | `conflict` | `packages/ui/src/app-shell/sidePaneTabPresentation.ts` | 4 | +12/-0 | +10/-0 |
| S6 | `conflict` | `packages/ui/src/hooks/useAppPanels.ts` | 1 | +53/-0 | +23/-8 |
| S6 | `conflict` | `packages/ui/src/i18n/locales/en-US.ts` | 1 | +6/-2 | +276/-49 |
| S6 | `conflict` | `packages/ui/src/i18n/locales/zh-CN.ts` | 1 | +6/-2 | +243/-52 |
| S6 | `conflict` | `packages/ui/src/lib/workspaceSidePane.ts` | 1 | +85/-2 | +120/-4 |
| S7 | `conflict` | `docs/testing/conversation-session-e2e-coverage-matrix.md` | 1 | +79/-0 | +438/-102 |
| S8 | `conflict` | `architecture-policy.yaml` | 1 | +378/-2 | +122/-1 |
| S8 | `conflict` | `package.json` | 2 | +11/-6 | +4/-2 |
| S8 | `conflict` | `scripts/architecture/upstream-snapshot.json` | 279 | +29533/-8689 | +584/-824 |
| S8 | `zone-decision` | `THIRD-PARTY-NOTICES.md` | verbatim | +12525/-14055 | +28/-0 |
| S8 | `zone-decision` | `package-lock.json` | verbatim | +0/-0 | +2/-2 |
| S8 | `zone-decision` | `pnpm-lock.yaml` | verbatim | +2587/-6099 | +51/-5 |

### 逐项要点（段执行时的裁决依据）

- **S4 `migrations.ts`**：我方 +254 行是台账登记的自研迁移，上游 +7 行新增一个迁移。取并集、上游在前，`pnpm db:schema:check` 必过。
- **S4 `create-app.ts` / `model-execution.ts` / `read-pdf.ts`**：我方是自研特性的装配与守卫，上游是小幅修改。以上游为基准，按台账补回我方行。
- **S4 两份测试**（`runtime-tool-loop.test.ts`、`subagent-background.test.ts`）：上游大改（+1384 / +226），我方有几十行适配。取上游全文，逐条复核我方适配是否仍适用。
- **S4 删除决策 `dynamic-workflow-run-service-fixture.ts`**：上游删除、我方有 11 行分叉。先查上游与合并后的消费方：无人引用即跟随删除。
- **S5 `desktopCuaHelperInstaller.ts`**：上游 v4.2.0 去掉 `canonicalizeCuaHelperInstallerOptions` 与两个再导出（services 侧安装器已删除）；我方在同一函数里有路线 A 的三项接线（数据根路由 `ZCODE_HOME`、随包构建标识、adhoc 分发 profile）。取上游结构，补回三项接线，并核对上游新入口的选项类型。
- **S5 `autoUpdater.ts` / `auto-update-source-security-smoke.mjs`**：上游重构更新器（+205 / +71），我方保留发行通道（GitHub 更新源，台账既有裁定，−103）。以上游 v4.2.0 的更新器为基准补回发行通道接线，冒烟脚本同步。
- **S5 `main/index.ts` / `desktopDeepLinkUrl.ts` / `electron-builder.config.js`**：上游大改，我方是品牌、深链与打包配置。逐块以并集处理，上游在前。
- **S6 侧栏五件**（`AnimatedSidePanePanel.tsx`、`SidePaneTabTrigger.tsx`、`sidePaneTabPresentation.ts`、`useAppPanels.ts`、`workspaceSidePane.ts`）：上游改了侧栏呈现（+124 / +39 / +10 / +23 / +120），我方有多标签侧栏的自研接线。先取上游结构再补回自研标签语义；`App.tsx` 一处随动。
- **S6 `en-US.ts` / `zh-CN.ts`**：上游新增多语言与大量键；我方只有自研键。上游在前、我方键在后，en/zh 键差为零。
- **S7 `conversation-session-e2e-coverage-matrix.md`**：取上游全文并保留本仓三组记录（Persona、Agents Team、语音）。
- **S8 `architecture-policy.yaml`**：以上游为底，按 id 去重并入我方模块。
- **S8 `package.json`**：保本仓脚本入口，吸收上游版本号与新依赖。
- **S8 架构快照**：由 `regenerate-architecture-snapshot.mjs --write` 以暂存区为集成结果重生成。
- **S8 四件逐字区生成物**：`pnpm-lock.yaml`、`package-lock.json`、`THIRD-PARTY-NOTICES.md`、`third-party/inventory.json` 先 keep-ours，再按最终依赖图重跑生成并人工核对差异。

## 2. 改名源端的本地改动

增量只有 1 对改名：`packages/shared/src/feedbackPrivacy.ts` → `packages/shared/src/feedback-privacy/feedbackPrivacy.ts`（相似度 84%）。两端路径见 [renames.tsv](renames.tsv)；源端无我方分叉。

## 3. 黄金残差（合并前）

变换后的 v4.2.0 树 × `d313c45bd`：SAME 17940、DIFF 1388、UPSTREAM-ONLY 276、DRORA-ONLY 7963，等价率 65.08%。合并后的残差须全部可归入已登记的有意分歧，终段复核。

## 4. 与 CUA 的关系

上游增量里路径含 cua / computer-use 的只有 3 件（`desktopCuaHelperInstaller.ts`、services 侧 `cuaHelperInstaller.ts` 删除、一份文档）；`packages/zcode-cua` 两版树哈希相同，`packages/zcode-cua-helper` 上游没有。CUA 的 v4.2.0 增量全部在闭源发行件里，由 CUA 对齐战役另行处理（见差异台账 108 与 CUA 对齐基线记录）。
