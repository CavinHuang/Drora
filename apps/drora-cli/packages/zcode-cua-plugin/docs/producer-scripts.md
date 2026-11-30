# Producer 脚本链：官方仓 verbatim 移植登记（休眠态）

> 登记于 2026-11-15，`docs/upstream-v3.18.0-diff-2026-11-11/10-plugin-audit.md` §三.1 用户裁定 A 方案（保 verbatim + 登记）；台账见 `specs/drora-divergence-ledger.md` 台账 43。

## 哪些脚本

`scripts/` 下 5 件为官方仓 **verbatim 移植**（上游同步参照物，官方便携自比本仓跟踪树 `refs/upstream-trees/v3.18.2` 更新的 producer 链形态；v3.18.2 树仅含 check-sdk / computer-use-client / sync-cache 三件）。其中 `check-version-coherence.mjs` 一件 2026-11-19 归属精确化（官方 0.6.4 世代底稿 478/478 逐字 + 自研扩展面，非整件 verbatim，见文末勘误节）：

| 脚本 | 角色 |
|---|---|
| `check-version-coherence.mjs` | producer 版本一致性门（CI gate；归属勘误见文末） |
| `check-cua-baseline.mjs` | pin/provenance 快速门禁 |
| `bump-zcode-cua-producer.mjs` | 原子 producer bump 命令 |
| `sync-skill-from-zcode-cua.mjs` | 从官方 zcode-cua 仓同步 Skill/manifest 回写 wrapper |
| `resolve-pnpm-invocation.mjs` | bump 脚本的可测 pnpm 调用解析模块 |

## 为什么在本仓不可运行（休眠态，按 verbatim 豁免保真不适配）

- 断言**官方契约名** `@zcode/zcode-cua`：本仓 workspace 包名为 `@drora/drora-cua`（`packages/zcode-cua/package.json`），断言必红（如 `check-version-coherence.mjs:130` 的 `packageJson?.name !== "@zcode/zcode-cua"`，实测 exit 1；2026-11-19 复测：services node_modules 旧名 junction 删除后，`--check` 先于此失败于 readInstalledRuntimePackage 诊断 exit 1，见文末勘误节）。
- 硬编码**官方仓路径** `apps/zcode-cli/...`（如 `check-version-coherence.mjs:59`、`bump-zcode-cua-producer.mjs:250`）：本仓为 `apps/drora-cli/...` 拓扑，走到即 ENOENT（`check-cua-baseline.mjs:30` 读 `upstream.json` 实测 ENOENT exit 1）。
- 本仓以 workspace 包 `packages/zcode-cua` 替代官方 `@zcode/zcode-cua` producer 安装，`upstream.json` / catalog git pin 等 producer 链材料不存在。

## 处置

保持 verbatim 不做适配（保真优先：这些脚本的价值在于下次从官方同步时做字面量/行为对照，改写即失去参照物）；不接 CI、不进任何测试清单。消费面仅限 `package.json` 的 `sync:*` / `check:baseline` / `version:check` / `bump:producer` 休眠入口与上游同步战役的人工参照。

## 2026-11-19 归属勘误：check-version-coherence.mjs（P1-2，用户裁定以 sha 级实测为准）

完整逐面甄别与证据见 `specs/drora-divergence-ledger.md` 台账 43 ④；其余四件 verbatim 登记不变（bump / check-baseline / resolve-pnpm 见 P1-6）。本仓行号以 2026-11-19 工作区 542 行版为准（:162 之前与 HEAD 491 行版同号；其后 HEAD=工作区−51，差=未提交的消费方协议门）。

- **口径（替代本文对该件的"verbatim 移植"总述）**：官方 0.6.4 世代底稿 verbatim（478/478 逐字）+ 自研扩展面；休眠且无 CI 宿主。
- **底稿归属（sha 级实测）**：本地官方插件缓存 computer-use 0.5.14/0.6.3/0.6.4 三版本脚本逐字节相同（各 478 行，sha256 同 `6fbfb29a…`）；本仓 HEAD 491 行版与 0.6.4 diff 仅 13 行差（全部=R4.2 readInstalledRuntimePackage 诊断注释/输出，本仓 :87-103），其余逐字相同。producer 仓 `dev.aminer.cn/codegeex/zcode-cua.git` 本会话不可达（`git ls-remote` SSL 失败 exit 128），但本地缓存三版足以逐字溯源——该件不按"归属待证"登记。
- **原判自研面勘误为官方 0.6.4 世代面（官方 0.6.5 删除；本仓 engineering-keep 保留）**：catalog/lockfile 基准族（本仓 :219-449 ↔ 0.6.4 :155-385；依赖锁基准 `expected = pinValues[0]` 本仓 :449/HEAD :398 ↔ 0.6.4 :385，与官方 0.6.5 :103 workspace 单基准的漂移系世代差）、upstream.json provenance（:376/:395-410 ↔ 0.6.4 :312/:331-346）、.gitlab CI 字面量守卫（:32-36/:370-389 ↔ 0.6.4 :32-36/:306-325）、implementation contract（:42-46/:358-369/:526-539 ↔ 0.6.4 :42-46/:294-305/:462-475）；`--runtime-package-dir` 参数面亦 0.6.4 :52-56 逐字（仅诊断输出 13 行自研）。保留依据=本仓双轨拓扑（workspace 包 `@drora/drora-cua` 替代 `@zcode/zcode-cua` producer 安装；pnpm-workspace.yaml 无 catalog 条目、wrapper 被 `!apps/drora-cli/packages/zcode-cua-plugin` 排除）。
- **契约拒绝文案两处差=官方世代演进非本仓改写**：本仓 :141/:157 "installed producer is missing…" 与 0.6.4 :128/:144 逐字相同；"workspace producer…" 为官方 0.6.5 :79/:95 改写。
- **休眠且无宿主（2026-11-19 实测）**：三材料均不在树（`upstream.json` ENOENT、`.gitlab/` 整目录不存在、:57-60 硬路径 `apps/zcode-cli/…/official-plugin-definitions.ts` ENOENT——实际文件在 `apps/drora-cli/packages/bootstrap/src/app/`）；`--check` 实跑 exit 1 于 :215（HEAD :164）readInstalledRuntimePackage，输出 :93-103 三条诊断；`rg "cua-version-check"` 全仓仅脚本自注释 3 处命中（:92/:101/:375）=无 CI 宿主。
- **对账数字勘误**：官方 0.6.5 该脚本实测 171 行（非 137）；其收缩形态=workspace producer 单基准（:103）+ 六消费方 `workspace:*` 协议门（:28-36/:105-118）。
- **处置**：不删除（engineering-keep，休眠维护参照物）；工作区未提交的消费方协议门（:165-213，官方 0.6.5 :105-118 面的等价覆盖）按其载因注释保留，随其批次收口。
