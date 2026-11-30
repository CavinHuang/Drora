# zcode-cua-plugin 0.6.5 → 0.6.6 官方对账（批次 11 / B3 JS 侧，2026-11-21）

> 对齐权威：官方 App 3.19.1 发行 bundle `/Applications/ZCode.app/Contents/Resources/glm/packages/zcode-cua-plugin/`。
> 辅助证据：本机官方插件缓存 `~/.zcode/cli/plugins/cache/zcode-plugins-official/computer-use/0.6.6/`。
> 两证据源 md5 逐文件比对 9/9 全同（package.json / computer-use-client.mjs / check-version-coherence.mjs / sync-cache.mjs / check-sdk.mjs / sync-skill.mjs / SKILL.md / computer-use.md / .zcode-plugin/plugin.json），对齐面唯一。

## 一、逐文件处置表

官方 0.6.6 与我方（`apps/drora-cli/packages/zcode-cua-plugin/`）全部非 node_modules 文件 byte-diff 处置：

| 文件 | 处置 | 依据 |
|---|---|---|
| `scripts/computer-use-client.mjs` | **字节对齐**（已落地，cmp 零差） | 官方 0.6.6 重构 projectToHost（options 形参 + metadataContent 文本块 + emit 开关贯通）+ unwrapEnvelope 排除元数据副本；我方 2026-09-17 has_image 修复语义被官方覆盖（判定见 §二），补丁注释随官方收缩版退役 |
| `skills/computer-use/SKILL.md` | **字节对齐**（已落地，cmp 零差） | 官方 0.6.6 命名精确性段措辞收缩（删去 `网易云音乐app` 逐字示例句，保留"不许改写标识符"规则本体） |
| `docs/computer-use.md` | **字节对齐**（已落地，cmp 零差） | 官方 0.6.6 Tool results 节改写：描述 unwrap 时忽略新增的紧凑元数据 JSON 副本（与 unwrapEnvelope 新排除逻辑配套） |
| `.zcode-plugin/plugin.json` | **字节对齐**（已落地，cmp 零差） | 官方 0.6.5→0.6.6 仅 version 一字段 |
| `package.json` | **版本字段对齐 + 自研面保留** | `version` 0.6.5→0.6.6；scripts 段保留我方休眠入口与改名（见 §四，台账 43 登记分歧） |
| `scripts/check-sdk.mjs` | **原已对齐，无动作** | 三方（我方 / 0.6.5 / 0.6.6）逐字节相同 |
| `scripts/check-version-coherence.mjs` | **保留我方** | 官方 0.6.6 == 0.6.5（md5 同，171 行 workspace 单基准形态），无新钉扎值可跟随；我方 542 行 = 官方 0.6.4 世代底稿 478/478 逐字 + 13 行自研诊断 + 未提交消费方协议门（官方 0.6.5/0.6.6 :105-118 面的等价覆盖），归属口径见 producer-scripts.md 勘误节与台账 43④ |
| `scripts/sync-cache.mjs` | **保留我方** | 官方 0.6.6 == 0.6.5，与 0.6.4 相比仅 :6 链描述注释改写（`packages/zcode-cua/plugin --sync:skill-->`）；该链路在我方拓扑 ENOENT（无 `packages/zcode-cua/plugin/`，实测），台账已裁定（engineering-keep）不照抄描述不存在链路的注释 |
| `scripts/sync-skill-from-zcode-cua.mjs` | **保留我方** | 我方 115 行 = 官方 0.6.4 世代 verbatim（sha 溯源见台账 43⑤）；官方 0.6.5 起改名 `sync-skill.mjs` 并收缩为 11 行，11 行单拷贝面在我方版内已含；官方 0.6.6 sync-skill.mjs == 0.6.5（md5 同），无新变化 |
| `scripts/bump-zcode-cua-producer.mjs` / `check-cua-baseline.mjs` / `resolve-pnpm-invocation.mjs` / `tsconfig.json` / `docs/producer-scripts.md` | **我方独有工程维护面，不动** | 官方 0.6.6 无对应物；登记见 producer-scripts.md 与台账 43①；producer-scripts.md 与 check-version-coherence.mjs 的未提交改动系并行轨在制品，按"保留无关本地改动"原则原样保留 |
| `.zcode-plugin-seed.json` | **已裁定维持无** | 官方 cache 有我方无；台账既有裁定：六字段全为安装溯源（安装器域，bootstrap seeding 链 `bundled-plugins.ts` 安装时写入），非插件包施工面。本次复核官方 0.6.6 cache 该件仍为同构安装指纹，裁定不变 |

node_modules 差异（我方含 `@img/sharp-win32-x64` + win32 koffi，官方 bundle 为 darwin arm64 闭包）为 sync-cache stage 链的平台 vendored 闭包差异，非 JS 对账面，不动。

## 二、关键判定：has_image 修复（2026-09-17）被官方 0.6.6 语义覆盖 → 直接对齐

我方当前 `computer-use-client.mjs` 与官方 0.6.5 **逐字节相同**（md5 实测），即 0.6.5 世代官方已含我方 2026-09-17 修复及其注释块（media 分支保留投影后 `structuredContent`，丢弃原意防元素全表泄漏已由 forDisplay 承担）。官方 0.6.6 的 projectToHost（bundle `scripts/computer-use-client.mjs` :449-486）：

```js
if (media.length > 0) {
  const { structuredContent: _raw, ...rest } = result;
  sink({
    ...rest,
    content: [...media, ...metadataContent],
    ...(structured ? { structuredContent: structured } : {}),   // :471
  });
  return;
}
```

- `structured = forDisplay(raw)`（:450）投影后保留——**media 分支 structuredContent 保留语义与 0.6.5 完全一致**，has_image 不再恒 false 的修复成立且未回退；
- 0.6.6 新增面：`metadataContent`（:455，`options?.emit !== false && structured` 时把投影后元数据 JSON.stringify 为 text block 并入 content，模型读 content 也能拿到元数据）；`options.emit === false` 时 media 与 metadataContent 双抑制（:458-464），错误分支 `sink(result)` 不受开关影响（:466-478 区段）；
- emit 开关贯通三处消费点：绑定路径 `get_app_state …, { emit: false }`（:985/:997，注释"绑定时只解析身份，观察结果留在宿主通道"）、fresh state 刷新（:1085）、`call(methodName, args, options)` 签名（:901，:909 注释"展示由 SDK 的 emit 控制"）。注意 `{ emit: false }` 是 0.6.5 起就有的模型侧惯用法（:564 advisory 注释），0.6.5 的 `get_app_state` 收了 options 却没传进 call——0.6.6 补齐了这条贯通；
- `unwrapEnvelope`（:1121-1135）解封前排除与 `JSON.stringify(forDisplay(structuredContent))` 逐字相同的元数据副本，保持单载荷调用返回类型不漂移——`docs/computer-use.md` 的 0.6.6 文案即描述此行为。

结论：官方形态是我方修复的超集（保留 + 元数据文本化 + 展示开关 + 解封防漂移），按"官方版语义覆盖我方修复则直接对齐官方并退役补丁注释"执行；原 17 行补丁注释由官方一句载因注释（:454）替代，属官方自身编辑，非我方删改。`node --check` 语法通过。

## 三、版本晋升与联动

- `package.json` / `.zcode-plugin/plugin.json` version → `0.6.6`；晋升后 `grep '"0.6.5"' *.json` 零残留（producer-scripts.md 内 0.6.5 字样均为世代溯源史实，保留）。
- `package.json` test 空操作注释中"0.6.5 producer 测试面未随迁"为史实引用（测试面在 0.6.5 役次未随迁），不随版本改写。
- `sync-cache.mjs` 无版本字面量（缓存目录名由 marketplace.json 运行时解析，版本错位按其 :8-10 注释属容忍态），无联动。
- 插件目录外联动缺口（本轨铁律禁触，登记移交）：`apps/drora-cli/packages/bootstrap/src/app/official-plugin-definitions.ts:643` 仍钉 `version: "0.6.5"`（:637-642 注释明示该 version 追踪引擎 runtime 版本、由原子 producer bump 工作流维护）；引擎 `packages/zcode-cua/package.json`（`@drora/drora-cua`）仍 0.6.5。二者属引擎轨/原子 bump 役次，与本轨 wrapper 晋升合并后才完整闭合 0.6.6 链。
- 构建产物 `packages/desktop/dist/mac-arm64/...glm/packages/zcode-cua-plugin/` 携带旧 SKILL.md，随下次桌面构建刷新，不手动改。

## 四、保留的登记分歧（package.json scripts 面）

对照官方 0.6.6 scripts 段，我方四处保留（均为台账 43 既定裁定）：

1. `sync:skill` → `sync-skill-from-zcode-cua.mjs`（改名承载 0.6.4 世代 115 行增强面）；
2. 新增休眠入口 `bump:producer` / `check:baseline`；
3. `test` 为带载因注释的空操作（包内无 tests/，官方 test 形态已由 build/typecheck 承载）；
4. `dependencies["@zcode/zcode-cua"]: "catalog:"`（wrapper 被 pnpm-workspace.yaml `!apps/drora-cli/packages/zcode-cua-plugin` 排除安装，休眠声明；官方为 `workspace:*`）。

## 五、门禁真实结果（全部实跑）

| 门禁 | 命令 | 结果 |
|---|---|---|
| build/typecheck | `node scripts/check-sdk.mjs` | **exit 0** |
| 版本一致性 | `node scripts/check-version-coherence.mjs --check` | **exit 1**（预期注册失败，非本次改动引入）：失败于 readInstalledRuntimePackage 诊断（:93-103 三条输出），本仓开源树以 workspace 包 `@drora/drora-cua` 替代 `@zcode/zcode-cua` producer 安装，走不到版本比对；与 producer-scripts.md 勘误节 2026-11-19 复测形态一致 |
| sync:skill 干跑 | `node scripts/sync-skill-from-zcode-cua.mjs` | **exit 1**（休眠链注册行为）：ENOENT 于默认外部 producer 克隆 `/Users/cavinhuang/workspace/projects/zcode-cua/plugin/skills/computer-use/SKILL.md`（:25 源读取步），未产生任何写回（无 upstream.json/版本回写，git status 复核零新增文件）；台账 43⑤ 既定的"producer 更新役次激活"休眠态 |

pnpm 未使用（三门禁均纯 node），不涉 vendored 依赖风险。

## 六、待裁定 / 移交清单

1. **[移交]** `official-plugin-definitions.ts:643` 的 `version: "0.6.5"` 及 :640-642 注释——插件目录外且语义追踪引擎版本，应随引擎 0.6.6 原子 bump 由 owning 轨闭合（本轨仅登记）。
2. **[移交]** 引擎 `packages/zcode-cua`（`@drora/drora-cua`）版本 0.6.5——引擎轨所有，本轨铁律禁触。
3. **[已裁定维持，非新待裁定]** `.zcode-plugin-seed.json` 官方有我方无——安装器域，台账既有裁定，维持。

## 七、遗留

- coherence `--check` 在本仓恒红（预期），0.6.6 链完整性需在装有依赖锁 producer 的环境或引擎轨 bump 落地后复核 definitions/engine/wrapper/manifest 四点同版。
- 运行时语义（emit 贯通后的绑定期展示变化）以官方 3.19.1 发行件为运行验证基线；本轨验证单位为字节一致 + 语法 + 门禁，未启动 CUA 真机链路。

## 八、B4 闭合记录（引擎 0.6.6 对账 + 原子晋升，2026-11-21 追记）

§三/§六移交两项与 §七遗留第 1 条已由批次 B4 闭合（完整差分报告与门禁实录见 `specs/drora-divergence-ledger.md` 台账 61）：

- 引擎差分定谳：小增量（功能面 7 处：get_app_state 紧凑元数据副本进 content、toolError2/3 与拒绝回执的 structuredContent 镜像、toolError 死参删除、delta 收尾指引改写、buildId 钉扎 346289、版本标记 ×2——后者随 server 面退役不适用），全部对齐进 `packages/zcode-cua/src`；新增对照锚 `packages/zcode-cua/upstream/zcode-cua-0.6.6.index.js`。
- 五点版本终态：引擎 package.json 0.6.6 + wrapper 两点 0.6.6（本文件 §三先行）+ definitions computer-use.version 0.6.6；producer plugin manifest 本仓无此文件（官方仓布局专属）。记录面复刻 coherence records 全数 = 0.6.6。
- wrapper 侧本项目零改动（B3 之后未再触碰本包任何文件）。
