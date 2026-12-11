# Pre-push Hook

Husky 的 `.husky/pre-push` 使用当前 PATH 中的 Node / pnpm，执行 `pnpm verify:pre-push`。
不强制依赖 mise，也不自动安装工具、stash 工作区或跳过失败检查。

```text
Git push ref 输入 → 清理 Git local env → 工作区与目标检查
                                      → 远程目标清单一致性 → lint → 过时文档措辞 → schema → 架构工具测试 → 变更架构检查 → 受影响工程测试
```

- 已暂存、未暂存或未跟踪修改均阻止 push；忽略 Git 已忽略的文件。
- hook 每个非删除目标先解析为 commit，再与当前 HEAD 比较；附注标签可以指向 HEAD；删除 ref 可通过目标检查，多 ref 逐项校验。
- hook 继续通过 ZCODE_PRE_PUSH_STDIN 传递 ref 和 SHA，架构检查与工程测试使用真实推送基线。
- 架构基线优先级：显式参数或环境变量、CI 变量、push remote SHA、upstream merge-base、
  默认分支 merge-base、HEAD。首次推送优先 origin/staging。具体实现见 scripts/architecture/git-base.mjs。
- 无效的显式架构基线仍失败。工程测试保留 remote SHA / 首推 staging merge-base / 手动 upstream 的基线语义；无效基线不能静默跳过。
- Git local env 必须先清理，避免工程测试的临时 Git 仓库误操作当前仓库。
- 过时文档措辞检查（`pnpm docs:stale-phrases:check`，`scripts/check-stale-doc-phrases.mjs`）：规则改了以后，旧说法常留在复述这条规则的其他文档里。脚本登记已作废的说法，扫描 `docs/` 与 `apps/drora-cli/docs/` 的 Markdown，出现即失败并指向现行规则；`docs/plans/`、`docs/v4-refactor/` 是历史记录，不检查。改规则时把旧说法加进登记表。
- 远程目标清单一致性检查（`pnpm check:e2e-remote-targets`）直接比较内部队列声明与公开 JSON，不依赖 affected 的 import 图。只有私有 harness 目录不存在时跳过；有队列时清单缺失、损坏或漂移均阻止 push，且检查不改写文件。
- 任何检查失败均阻止 push；工作区检查也可独立执行 node scripts/check-push-worktree.mjs。

## 测试边界

App 单测已按 [测试规格](unit-test-quality.md) 退役；不再提供根 test、test:unit、
test:unit:affected、test:coverage 或 lint-staged 测试入口。

- 工程 Vitest：pnpm test:engineering <文件>，精确清单见 scripts/engineering-test-files.json。
- 工程增量：pnpm test:engineering:affected --base <任务起点>；--dry-run 可预览官方依赖图选中清单。
  pre-push 使用 --scope push；仅选择 engineering 项目，CLI/CUA 仍走独立入口。
  全量选择按既有规则报告跳过，不把跳过当通过；显式全量使用 pnpm test:engineering。
- Drora 保留回归工程（与 engineering 清单合为 D01 双显式清单）：pnpm test:drora，精确清单见
  scripts/drora-test-files.json；真实进程/发布类串行隔离组（vitest 工程 drora-fork-isolated）清单见
  scripts/drora-isolated-test-files.json，用 pnpm exec vitest run --project drora-fork-isolated 执行。
  双清单由 scripts/upstream/generate-drora-test-files.mjs 生成并在各段删除测试后重跑收敛。
  入口带文件参数时按归属分流（scripts/run-drora-tests.mjs）：清单内文件/目录/未知 filter 仍原样交给
  vitest run --project drora；精确命中 node:test 保留集的文件改由 node --import tsx --test 执行
  （node:test 套件按契约不在 vitest 清单内，直接给 vitest 必然 "No test files found"）。
- node:test 保留集：pnpm test:unit:node（scripts/run-node-unit-tests.mjs 发现机制，不进 Vitest 清单）；
  CLI 全包回归入口 pnpm test:upstream-cli。
- 工程执行工具回归：pnpm test:engineering-tools。
- CLI 独立 workspace 的补丁镜像：scripts/test/cli-workspace-patch-mirroring.test.mjs（node:test，随
  pnpm test:architecture 在 pre-push 执行，并在 CI 的 verify 作业（Typecheck / Lint (ubuntu)）显式登记）。规则：
  ① 根 package.json 的 pnpm.patchedDependencies 里，凡「包名@版本」出现在 apps/drora-cli/pnpm-lock.yaml 的
  已锁定版本集合中的条目，apps/drora-cli/package.json 必须声明同一条，补丁文件名相同且与根 patches/ 下的
  同名文件逐字节相同；② CLI 声明的每条补丁必须登记在 CLI 锁的 patchedDependencies 段、路径一致并且文件存在，
  登记的哈希等于补丁文件内容的 sha256（pnpm 的 patch_hash 就是补丁文件的摘要；补丁文件改了而锁没更新，或
  锁里的哈希、包键、引用一致地换成别的值，都不算通过）；
  ③ 登记必须落到包上，按真实的依赖路径核对，不按哈希出现的次数计——CLI 锁里指向目标包的每一处引用
  （importer 的 version、snapshots 里别的包的依赖值）都必须带着登记哈希且至少有一处；snapshots 段要有带这个
  哈希的包键，不能同时有同一版本不带哈希的包键（只留登记与清单、抹掉引用或包键上的 patch_hash、把哈希放进
  注释或没人引用的包键，都不算打上补丁）。
  锁文件只按缩进读 patchedDependencies、importers、packages、snapshots 四个段，只认 pnpm 写出来的行形态
  （两格是条目键；patchedDependencies 的四格只有 hash、path；importers 的四格是块名、六格是依赖名、八格是
  specifier 与 version；packages、snapshots 的四格是块名或字段，六格及更深是字段、依赖值或列表项）。整行注释、
  行尾注释、带单双引号的段名与键是合法写法，照常接受。这四个段里出现解析器不认识的形态、某处引用读不出来，
  或登记条目里出现 hash、path 以外的字段时，测试直接失败，不当通过。
  apps/drora-cli 是独立 pnpm workspace，根的补丁声明对它不生效，冻结锁文件也不会报错
  （specs/drora-divergence-ledger.md 台账 112 缺陷 3）。用例共 14 条：解析器自检 2 条、真实仓库的规则检查
  1 条、合法写法不误报 1 条，其余 10 条是在真实锁文本的改写版上做的变异检查。
- 架构及推送工具：pnpm test:architecture；schema：pnpm db:schema:check。
- Node 工程测试：按受影响文件执行 node --test。
- CUA：pnpm --filter @drora/drora-cua test；Agent CLI 按 apps/drora-cli/AGENTS.md 执行。
- 桌面与浏览器验收保留既有入口及生命周期，不由工程检查代替。

工程 Vitest 使用独立进程串行执行真实 IO 测试，避免并发 Git、构建和原生模块互相干扰。
未执行、零收集、平台跳过或环境失败均不代表测试通过。日常只运行受影响工程测试，不默认全量。
